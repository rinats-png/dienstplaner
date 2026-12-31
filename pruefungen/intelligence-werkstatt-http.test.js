/* ==========================================================================
   NACHRICHTEN-WERKSTATT (WP-I30, F5) und FRAGEN AN DATEN (WP-I31, F6) — über die echten Handler

   zeit-ok: Es gibt hier keine Uhr in der Prüfung; die Plantage liegen fest im Jahr 2099, der Server rechnet mit seinem eigenen „heute“.

   Geprüft werden /api/nachrichtenwerkstatt und /api/fragendaten (je status und Hauptweg) so, wie der Server sie bedient: Sitzung, wirksame Rolle,
   beide Schalterebenen, Mandantentrennung, Sicht der Rolle, Gesundheits- und Abwesenheitsschutz, Rumpf- und Häufigkeitsgrenzen.

   W1  Konstanten (nicht über die Umgebung schaltbar; nur der Parameter `an` der Prüfungen): Nachrichten-Werkstatt und Fragen an Daten an seit
       17.12.2026; ist eine Konstante aus oder `an` nicht genau true, 404 an beiden Wegen der Funktion, vor Sitzung und Rumpf.
   W2  Betrieb ohne Freigabe der Funktion (Hauptschalter, Pause, Frage, Schalter): status verfuegbar false, sonst 404.
   W3  Rollen: nur Leitung und Planung; alle anderen 403; ohne Sitzung 401; der Zugangscode zählt nicht, die Person im Betrieb.
   W4  F5: Entwurf, Empfänger, Stichworte, Übersetzung, Eingabewarnung, Herkunft; nichts gesendet, nichts geschrieben; nichts Gesundes oder Krankes.
   W5  F6: Antwort, Ablehnung, offene Fälle nie aufgeführt, Frage nie wiederholt, Herkunft; nichts geschrieben.
   W6  Mandantentrennung: fremder Raum und Betrieb nie sichtbar; der Rumpf trägt keinen Raum, keine Rolle, keinen Betrieb.
   W7  Grenzen: Rumpf (400), Häufigkeit (429), Methode, Herkunft; der Quelltext ruft kein Modell und kein Netz.
   W8  Zweiter Faktor und Fehlerpfad (500 ohne Daten).
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { UEBERSETZUNG_FREIGABE_HINWEIS } from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";

/* Fristen: mehrere Anfragen über die echten Handler je Test; die Frist ist eine Lastgrenze der Testumgebung (W48). */
vi.setConfig({ testTimeout: 30000 });

const FEHLER = vi.hoisted(() => ({ text: "" }));
vi.mock("../server/lib/ki-steuerung.mjs", async (original) => {
  const echt = /** @type {any} */ (await original());
  return { ...echt, kiBetriebsEntscheidung: (...a) => { if (FEHLER.text) throw new Error(FEHLER.text); return echt.kiBetriebsEntscheidung(...a); } };
});

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F5: { an: true, am: AM }, F6: { an: true, am: AM } }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const TAG = "2099-03-04";
let wurzel, laden, daten, wmod, fmod, an = true, kontoSchreiben, ablageSchluessel, B, schutz, grenzeW, grenzeF;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, herkunft = true } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.8.${Math.floor(nr / 250)}.${nr % 250}` };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { ...d, http: a.status, text };
};
const WERK = "/api/nachrichtenwerkstatt", FRAGE = "/api/fragendaten";
const werk = (token, rumpf = PLANAENDERUNG, extra) => anfrage((r) => wmod.nachrichtenwerkstattBehandeln(r, an), WERK, { token, rumpf, ...extra });
const werkStatus = (token) => anfrage((r) => wmod.nachrichtenwerkstattBehandeln(r, an), "/api/nachrichtenwerkstatt/status", { methode: "GET", token });
const frag = (token, rumpf = { frage: FREI }, extra) => anfrage((r) => fmod.fragendatenBehandeln(r, an), FRAGE, { token, rumpf, ...extra });
const fragStatus = (token) => anfrage((r) => fmod.fragendatenBehandeln(r, an), "/api/fragendaten/status", { methode: "GET", token });
const PLANAENDERUNG = { vorlage: "planaenderung", datum: TAG, einheit: "e1" };
const FREI = `Wer ist am ${TAG} frei?`;

async function sitzung(code, rolle, person, mandantId, raum = "aus", o = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${person}`, bestand: raum, rolle, person,
    betrieb: 0, mandantId, angelegt: "2026-01-01T00:00:00.000Z", ...o });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
const MARKE = { lt: "LTLEIT", pl: "PLPLAN", sv: "SVSCHICHT", br: "BRAT", ma: "MAEMPL", a1: "AEINS", k3: "KABWES", k4: "KOFFEN", zz: "ZFREMD" };
const P = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${MARKE[id] || id}`, nachname: `N${MARKE[id] || id}`, rolle, bereich: "e1", wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "Station Linde" }], bundesland: "HB",
  dienstarten: [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
  qualifikationen: [],
  personen: [P("lt", "leitung"), P("pl", "planer"), P("pl3", "planer"), P("pl4", "planer"), P("sv", "subplaner"), P("br", "betriebsrat"), P("ku", "kunde"),
    P("ma"), P("a1"), P("k3"), P("k4")],
  abweichungen: {},
  abwesenheiten: [{ id: "ab1", personId: "k3", von: TAG, bis: "2099-03-05", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" }],
  krankmeldungen: [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
  nachrichten: [], notrufe: [], anfragen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: KI_AN }, ...extra });
const fremd = (id) => betrieb(id, { einheiten: [{ id: "e1", name: "Station Nordweg" }],
  personen: [P("lt", "leitung"), P("zz", "mitarbeiter", { vorname: "Fremd", nachname: "Zeta" })], abwesenheiten: [], krankmeldungen: [] });
const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });
const aendern = async (raum, id, f) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand.mandanten.find((m) => m.id === id));
  f(b);
  await schreiben(raum, b);
};
const stand = async () => JSON.stringify([(await B.bestandLesen(laden(), "aus")).bestand, (await B.bestandLesen(laden(), "aus2")).bestand]);
const roh = (r) => JSON.parse(r.text);
const ids = (r) => (r.antwort.personen || []).map((p) => p.personId).sort();

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-werkstatt-i30-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenzeW = { ...schutz.GRENZEN.nachrichtenwerkstatt }; grenzeF = { ...schutz.GRENZEN.fragendaten };
  schutz.GRENZEN.nachrichtenwerkstatt = { ...grenzeW, versuche: 100000 };
  schutz.GRENZEN.fragendaten = { ...grenzeF, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  wmod = await import("../server/funktionen/nachrichtenwerkstatt.mjs");
  fmod = await import("../server/funktionen/fragendaten.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await schreiben("aus", betrieb("m-a"));
  await schreiben("aus2", fremd("m-b"));
  await schreiben("aus3", betrieb("m-c", { einstellungen: { ruhezeit: 11, maxFolge: 6 } }));   // F5/F6 nicht freigegeben
  T.lt = await sitzung("WKS1-LLLL-0001", "leitung", "lt", "m-a");
  T.pl = await sitzung("WKS2-PPPP-0002", "planer", "pl", "m-a");
  T.sv = await sitzung("WKS3-SSSS-0003", "subplaner", "sv", "m-a");
  T.br = await sitzung("WKS4-BBBB-0004", "betriebsrat", "br", "m-a");
  T.ma = await sitzung("WKS5-MMMM-0005", "mitarbeiter", "ma", "m-a");
  T.betr = await sitzung("WKS6-BTRB-0006", "betreiber", null, null);
  T.falsch = await sitzung("WKS7-FFFF-0007", "leitung", "ma", "m-a");
  T.kunde = await sitzung("WKS8-KKKK-0008", "kunde", "ku", "m-a");
  T.ohnePerson = await sitzung("WKS9-OOOO-0009", "leitung", null, "m-a");
  T.demo = await sitzung("WKSA-DDDD-0010", "leitung", "lt", "m-a", "aus", { demo: true });
  T.lt_b = await sitzung("WKSB-LLLL-0011", "leitung", "lt", "m-b", "aus2");
  T.lt_c = await sitzung("WKSC-LLLL-0012", "leitung", "lt", "m-c", "aus3");
  T.zf1 = await sitzung("WKSF-MMMM-0015", "mitarbeiter", "lt", "m-a");
  T.zf2 = await sitzung("WKSG-MMMM-0016", "mitarbeiter", "pl", "m-a");
  T.zf3 = await sitzung("WKSH-MMMM-0017", "mitarbeiter", "lt", "m-a");
  T.pl3 = await sitzung("WKSD-PPPP-0013", "planer", "pl3", "m-a");
  T.pl4 = await sitzung("WKSE-PPPP-0014", "planer", "pl4", "m-a");
}, 180000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { an = true; });
afterEach(() => { an = true; delete process.env.CENTRIC_KI_MODUS; });

const WEGE = [["Werkstatt", werk, werkStatus, "/api/nachrichtenwerkstatt"], ["Fragen", frag, fragStatus, "/api/fragendaten"]];

describe("W1 Konstanten (Werkstatt und Fragen an Daten an seit 17.12.2026)", () => {
  it("Werkstatt: Konstante true, config.aktiv an; der Standard-Handler bedient den Weg (ohne Sitzung 401, Leitung 200), die Umgebung ändert daran nichts", async () => {
    expect(wmod.NACHRICHTENWERKSTATT_AN).toBe(true);
    expect(wmod.config.aktiv()).toBe(true);
    process.env.CENTRIC_KI_MODUS = "an";
    const kopf = (token) => ({ host: WIRT, ...(token ? { authorization: `Bearer ${token}` } : {}) });
    expect((await wmod.default(new Request(`http://${WIRT}${WERK}/status`, { method: "GET", headers: kopf(null) }))).status).toBe(401);
    const mit = await wmod.default(new Request(`http://${WIRT}${WERK}/status`, { method: "GET", headers: kopf(T.lt) }));
    expect(mit.status).toBe(200);
    expect(await mit.json()).toMatchObject({ verfuegbar: true });
  });
  it("Fragen an Daten: Konstante true, config.aktiv an; der Standard-Handler bedient den Weg (ohne Sitzung 401, Leitung 200), die Umgebung ändert daran nichts", async () => {
    expect(fmod.FRAGENDATEN_AN).toBe(true);
    expect(fmod.config.aktiv()).toBe(true);
    process.env.CENTRIC_KI_MODUS = "an";
    const kopf = (token) => ({ host: WIRT, ...(token ? { authorization: `Bearer ${token}` } : {}) });
    expect((await fmod.default(new Request(`http://${WIRT}${FRAGE}/status`, { method: "GET", headers: kopf(null) }))).status).toBe(401);
    const mit = await fmod.default(new Request(`http://${WIRT}${FRAGE}/status`, { method: "GET", headers: kopf(T.lt) }));
    expect(mit.status).toBe(200);
    expect(await mit.json()).toMatchObject({ verfuegbar: true });
  });
  it("jeder Wert außer genau true schaltet nicht ein; 404 gilt auch ohne Sitzung (ohne Parameter, undefined, gilt die Konstante: beide Wege 200)", async () => {
    for (const wert of [false, null, "an", "true", 1, 0, {}]) {
      an = wert;
      for (const [, haupt, st] of WEGE) for (const t of [T.lt, T.ma, T.betr, null]) {
        expect((await st(t)).http, `status ${String(wert)}`).toBe(404);
        expect((await haupt(t)).http, `haupt ${String(wert)}`).toBe(404);
      }
    }
    an = undefined;
    expect((await werkStatus(T.lt)).http).toBe(200);
    expect((await fragStatus(T.lt)).http).toBe(200);
  });
});

describe("W2 Betrieb ohne Freigabe der Funktion", () => {
  it("status: verfuegbar false; Hauptweg: 404", async () => {
    for (const [, haupt, st] of WEGE) {
      expect(await st(T.lt_c)).toMatchObject({ http: 200, verfuegbar: false });
      expect((await haupt(T.lt_c)).http).toBe(404);
    }
  });
  it("Pause, Funktionsschalter aus (je Funktion getrennt), fehlende Frage und unlesbarer Stand sperren den Betrieb", async () => {
    const vorher = (await B.bestandLesen(laden(), "aus2")).bestand.mandanten[0];
    const setze = async (ki) => aendern("aus2", "m-b", (b) => { b.einstellungen = { ...b.einstellungen, kiSteuerung: ki }; });
    try {
      for (const ki of [{ ...KI_AN, leitungPause: { aktiv: true, am: AM, nr: 1, vonRolle: "leitung" } }, { ...KI_AN, betrieb: { an: false, am: AM } },
        { ...KI_AN, betriebsratFrage: undefined }, { ...KI_AN, betriebsratFrage: { antwort: "ja", am: AM } }, "kaputt"]) {
        await setze(ki);
        for (const [, haupt, st] of WEGE) {
          expect((await st(T.lt_b)).verfuegbar, JSON.stringify(ki)).toBe(false);
          expect((await haupt(T.lt_b)).http, JSON.stringify(ki)).toBe(404);
        }
      }
      await setze({ ...KI_AN, funktionen: { F5: { an: true, am: AM }, F6: { an: false, am: AM } } });
      expect((await werkStatus(T.lt_b)).verfuegbar).toBe(true);
      expect((await fragStatus(T.lt_b)).verfuegbar).toBe(false);
      await setze({ ...KI_AN, funktionen: { F3: { an: true, am: AM } } });
      expect((await werkStatus(T.lt_b)).verfuegbar).toBe(false);
    } finally { await setze(vorher.einstellungen.kiSteuerung); }
    expect((await werkStatus(T.lt_b)).verfuegbar).toBe(true);
    expect((await fragStatus(T.lt_b)).verfuegbar).toBe(true);
  });
});

describe("W3 Rollen", () => {
  it("Leitung und Planung bekommen dieselbe Antwort; status nennt Katalog und Grenzen, nie Texte oder Betriebsdaten", async () => {
    const w = await werkStatus(T.lt);
    expect(Object.keys(w).sort()).toEqual(["http", "sprachen", "stichworte", "text", "verfuegbar", "vorlagen"]);
    expect(w.vorlagen.map((v) => v.id)).toEqual(["schichtwechsel", "planaenderung", "dienstplan_veroeffentlicht", "erinnerung_dienstplan", "dienstbeginn_erinnerung", "freitext"]);
    expect(w.sprachen).toEqual(["de", "en", "pl", "tr"]);
    expect(w.stichworte).toEqual({ min: 3, max: 200 });
    expect(w.text).not.toMatch(/Guten Tag|Station|Linde/);
    const f = await fragStatus(T.pl);
    expect(Object.keys(f).sort()).toEqual(["frageMax", "http", "katalog", "text", "verfuegbar"]);
    expect(f.katalog.map((a) => a.id)).toContain("qualifikation_ablauf");
    expect((await werk(T.pl)).entwurf).toEqual((await werk(T.lt)).entwurf);
    expect((await frag(T.pl)).antwort).toEqual((await frag(T.lt)).antwort);
  });
  it("Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Zugang ohne Person, Zugangscode „leitung“ einer Beschäftigten: 403 an allen Wegen", async () => {
    for (const [, haupt, st] of WEGE) for (const [name, t] of [["ma", T.ma], ["sv", T.sv], ["br", T.br], ["betr", T.betr], ["kunde", T.kunde], ["demo", T.demo], ["ohnePerson", T.ohnePerson], ["falsch", T.falsch]]) {
      expect((await st(t)).http, `status ${name}`).toBe(403);
      const r = await haupt(t);
      expect(r.http, `haupt ${name}`).toBe(403);
      expect(r.text, name).not.toContain(MARKE.ma);
    }
  });
  it("ohne oder mit falscher Sitzung: 401; eine gültige Sitzung bekommt nie 401", async () => {
    for (const [, haupt, st] of WEGE) {
      for (const t of [null, "", "x", "erfunden-" + "a".repeat(40)]) { expect((await st(t)).http).toBe(401); expect((await haupt(t)).http).toBe(401); }
      for (const t of [T.lt, T.pl, T.ma, T.sv, T.br, T.kunde, T.ohnePerson, T.betr, T.demo, T.falsch]) for (const f of [st, haupt]) expect((await f(t)).http).not.toBe(401);
    }
  });
});

describe("W4 Nachrichten-Werkstatt", () => {
  it("Entwurf: Betreff, Text, Empfänger = Beschäftigte des Betriebs ohne Absender, Leitung, Planung, Betriebsrat, Kunde; gesendet false; Herkunft systemgestützt", async () => {
    const r = await werk(T.lt);
    expect(r.http).toBe(200);
    expect(r).toMatchObject({ funktion: "F5", status: "ok", gesendet: false, modell: { status: "nicht_verfuegbar" },
      entwurf: { betreff: "Planänderung am Mittwoch, 4. März 2099", text: expect.stringContaining("für den Bereich Station Linde gibt es eine Änderung") },
      herkunft: { herkunft: "systemgestuetzt", bearbeitet: false, text: "Systemgestützt erstellt" } });
    expect(r.empfaenger.map((e) => e.personId).sort()).toEqual(["a1", "k3", "k4", "ma", "sv"]);
    expect(Object.keys(r).sort()).toEqual(["empfaenger", "entwurf", "funktion", "gekuerzt", "gesendet", "herkunft", "http", "modell", "quelle", "status", "text", "vorlage"]);
  });
  it("Abwesenheit, Krankmeldung und Klärung ändern die Empfängerliste nie und tauchen nirgends auf", async () => {
    const r = await werk(T.lt);
    const s = r.text.toLowerCase();
    for (const v of ["grippe", "diagnose", "j11", "magen", "krank", "km1", "ab1", "notiz", "anmerkung", "grund", "abwesen", "klaerung", "verlauf", "betrat", "ltleit", "plplan"]) expect(s, v).not.toContain(v);
    await aendern("aus", "m-a", (b) => { b.abwesenheiten = []; b.krankmeldungen = []; });
    try { expect((await werk(T.lt)).empfaenger.map((e) => e.personId).sort()).toEqual(["a1", "k3", "k4", "ma", "sv"]); }
    finally { await aendern("aus", "m-a", (b) => { b.abwesenheiten = betrieb("m-a").abwesenheiten; b.krankmeldungen = betrieb("m-a").krankmeldungen; }); }
  });
  it("Stichworte: fester Rahmen; Eingabewarnung weist Gesundheit, Namen, Kontaktdaten ab, ohne den Text zu wiederholen; Herkunft nur bei Erfolg", async () => {
    const ok = await werk(T.lt, { vorlage: "freitext", stichworte: "Teamsitzung am Freitag um 15 Uhr" });
    expect(ok).toMatchObject({ status: "ok", entwurf: { betreff: "Hinweis der Planung", text: "Guten Tag, ein Hinweis der Planung: Teamsitzung am Freitag um 15 Uhr. Vielen Dank." }, herkunft: { herkunft: "systemgestuetzt" } });
    for (const s of ["VAEINS ist krank", "Attest liegt vor ZEBRA-4711", "Anruf 0421 1234567", "info@sonnenhof.example"]) {
      const r = await werk(T.lt, { vorlage: "freitext", stichworte: s });
      expect(r, s).toMatchObject({ http: 200, status: "abgelehnt", grund: "eingabe_gesperrt" });
      expect(r.herkunft).toBeUndefined(); expect(r.entwurf).toBeUndefined(); expect(r.empfaenger).toBeUndefined();
      expect(r.text).not.toMatch(/ZEBRA|VAEINS|0421|sonnenhof/);
    }
  });
  it("Übersetzung: vorformuliert, Option-A-Freigabe ohne muttersprachliche Zertifizierung, mit deutscher Fassung daneben", async () => {
    const r = await werk(T.lt, { ...PLANAENDERUNG, sprache: "en" });
    expect(r).toMatchObject({ status: "ok", sprache: "en", uebersetzung: { status: "vorformuliert", geprueft: true, muttersprachlichFreigegeben: false, hinweis: UEBERSETZUNG_FREIGABE_HINWEIS }, entwurf: { betreff: "Schedule change on Wednesday, 4 March 2099" },
      original: { betreff: "Planänderung am Mittwoch, 4. März 2099" } });
  });
  it("Entwurfsregel: ein Tag in einem nicht freigegebenen Monat wird abgelehnt (ohne Entwurf, ohne Herkunft)", async () => {
    await aendern("aus", "m-a", (b) => { b.einstellungen = { ...b.einstellungen, planFreigabePflicht: true }; b.freigaben = {}; });
    try {
      const r = await werk(T.lt);
      expect(r).toMatchObject({ status: "abgelehnt", grund: "entwurf" });
      expect(r.entwurf).toBeUndefined(); expect(r.herkunft).toBeUndefined();
    } finally { await aendern("aus", "m-a", (b) => { b.einstellungen = betrieb("m-a").einstellungen; delete b.freigaben; }); }
  });
  it("der Weg schreibt nichts: der Bestand ist vorher und nachher byteweise gleich", async () => {
    const vorher = await stand();
    await werk(T.lt); await werk(T.pl, { vorlage: "freitext", stichworte: "Hinweis zur Parkordnung" }); await werk(T.lt, { ...PLANAENDERUNG, sprache: "tr" });
    expect(await stand()).toEqual(vorher);
  });
});

describe("W5 Fragen an Daten", () => {
  it("Antwort: berechnet; Herkunft getrennt (Rechnung systemgestützt, kein Modelltext); offene Fälle, Abwesende, Betriebsrat nie aufgeführt", async () => {
    const r = await frag(T.lt);
    expect(r).toMatchObject({ http: 200, funktion: "F6", status: "ok", abfrage: { id: "frei_am_tag" }, modell: { status: "nicht_verfuegbar" },
      herkunft: { antwort: { herkunft: "systemgestuetzt", text: "Systemgestützt erstellt" }, modellText: null } });
    const i = ids(r);
    expect(i).toEqual(expect.arrayContaining(["a1", "ma"]));
    for (const nie of ["k3", "k4", "br"]) expect(i, nie).not.toContain(nie);
    for (const v of ["grippe", "diagnose", "j11", "magen", "krank", "klaerung", "ab1", "km1"]) expect(r.text.toLowerCase(), v).not.toContain(v);
  });
  it("ohne den offenen Fall ist k4 aufgeführt (Gegenprobe: der Ausschluss kommt vom Weg)", async () => {
    await aendern("aus", "m-a", (b) => { b.krankmeldungen = []; });
    try { expect(ids(await frag(T.lt))).toContain("k4"); }
    finally { await aendern("aus", "m-a", (b) => { b.krankmeldungen = betrieb("m-a").krankmeldungen; }); }
  });
  it("Fragen nach Gesundheit und Gründen: abgelehnt; keine passende Abfrage: Liste der Abfragen; die Frage wird nie wiederholt", async () => {
    const a = await frag(T.lt, { frage: "Warum ist VKABWES krank? ZEBRA-4711" });
    expect(a.status).toBe("abgelehnt"); expect(roh(a).text).toBe("Diese Frage wird nicht beantwortet.");
    expect(a.herkunft).toBeUndefined();
    const k = await frag(T.lt, { frage: "Wie wird das Wetter morgen? ZEBRA-4711" });
    expect(k.status).toBe("keine_passende_abfrage");
    expect(k.verfuegbareAbfragen.map((x) => x.id)).toContain("urlaub_uebersicht");
    for (const r of [a, k, await frag(T.lt, { frage: `${FREI} ZEBRA-4711` })]) expect(r.text).not.toMatch(/ZEBRA|VKABWES/);
  });
  it("Besetzung und eigene Dienste: Leitung bekommt den Betrieb; „eigene Dienste“ nur die eigenen (hier keine)", async () => {
    expect((await frag(T.lt, { frage: `Wie ist die Besetzung am ${TAG}?` })).abfrage.id).toBe("besetzung_tag");
    const e = await frag(T.lt, { frage: "Wann sind meine nächsten Dienste?" });
    expect(e.abfrage.id).toBe("eigene_dienste"); expect(e.geltung).toBe("eigene");
  });
  it("der Weg schreibt nichts", async () => {
    const vorher = await stand();
    await frag(T.lt); await frag(T.pl, { frage: "Wer hat im Dezember Urlaub?" });
    expect(await stand()).toEqual(vorher);
  });
});

describe("W6 Mandantentrennung", () => {
  it("ein Raum sieht nie Namen oder Kennungen des anderen", async () => {
    const w = await werk(T.lt_b, { vorlage: "planaenderung", datum: TAG, einheit: "e1" });
    expect(w.empfaenger).toEqual([{ personId: "zz", name: "Fremd Zeta" }]);
    expect(w.entwurf.text).toContain("Station Nordweg");
    for (const m of [MARKE.a1, MARKE.ma, "Station Linde", "Betrieb m-a"]) expect(w.text, m).not.toContain(m);
    const a = await werk(T.lt);
    for (const m of ["Fremd", "Zeta", "Station Nordweg"]) expect(a.text, m).not.toContain(m);
    const f = await frag(T.lt_b);
    expect(ids(f)).toEqual(["lt", "zz"].filter((x) => ids(f).includes(x)));
    for (const m of [MARKE.a1, MARKE.ma, MARKE.k4]) expect(f.text, m).not.toContain(m);
  });
  it("der Rumpf trägt keinen Raum, keine Rolle, keine Person, keinen Betrieb: jedes weitere Feld ist 400", async () => {
    for (const extra of [{ bestand: "aus2" }, { raum: "aus2" }, { rolle: "leitung" }, { person: "lt" }, { betrieb: 1 }, { mandantId: "m-b" }, { empfaenger: ["a1"] }, { text: "x" }, { heute: "2099-01-01" }]) {
      expect((await werk(T.lt, { ...PLANAENDERUNG, ...extra })).http, JSON.stringify(extra)).toBe(400);
      expect((await frag(T.lt, { frage: FREI, ...extra })).http, JSON.stringify(extra)).toBe(400);
    }
  });
});

describe("W7 Grenzen", () => {
  it("falsche Methode 405, fehlende Herkunft 403, unbekannter Unterweg 404, zu tiefer Rumpf 400", async () => {
    for (const [mod, behandeln, pfad, haupt] of [["w", (r) => wmod.nachrichtenwerkstattBehandeln(r, an), WERK, werk], ["f", (r) => fmod.fragendatenBehandeln(r, an), FRAGE, frag]]) {
      expect((await anfrage(behandeln, pfad, { methode: "GET", token: T.lt })).http, mod).toBe(405);
      expect((await anfrage(behandeln, `${pfad}/status`, { methode: "POST", token: T.lt, rumpf: {} })).http, mod).toBe(405);
      expect((await haupt(T.lt, undefined, { herkunft: "http://boese.example" })).http, mod).toBe(403);
      expect((await anfrage(behandeln, `${pfad}/anderes`, { token: T.lt })).http, mod).toBe(404);
      const tiefAntwort = await haupt(T.lt, "[".repeat(70) + "]".repeat(70));
      expect(tiefAntwort.http, mod).toBe(400);
      expect(tiefAntwort.fehler, mod).toMatch(/zu tief verschachtelt/);
      expect((await haupt(T.lt, "[".repeat(5000) + "]".repeat(5000))).http, mod).toBe(413);
    }
  });
  it("Rumpfform: Nicht-Objekt, Liste, kaputtes JSON, falsche Typen, zu lange Frage: 400, ohne den Inhalt zu nennen", async () => {
    for (const r of ["{kaputt", "[]", "null", "5", JSON.stringify("x")]) { expect((await werk(T.lt, r)).http, r).toBe(400); expect((await frag(T.lt, r)).http, r).toBe(400); }
    for (const r of [{ frage: 5 }, { frage: ["x"] }, {}, { frage: "ab" }, { frage: "x".repeat(301) }]) expect((await frag(T.lt, r)).http, JSON.stringify(r)).toBe(400);
    for (const r of [{ vorlage: "frei" }, { vorlage: "freitext" }, { vorlage: "freitext", stichworte: "ab" }, { ...PLANAENDERUNG, sprache: "fr" }, { ...PLANAENDERUNG, einheit: "GEHEIM-KENNUNG" }])
      { const a = await werk(T.lt, r); expect(a.http, JSON.stringify(r)).toBe(400); expect(a.text).not.toMatch(/GEHEIM|frei\b/); }
  });
  it("Häufigkeitsgrenze je Person: danach 429, andere Personen bleiben frei", async () => {
    schutz.GRENZEN.nachrichtenwerkstatt = { versuche: 3, fenster: 60, sperre: 60 };
    schutz.GRENZEN.fragendaten = { versuche: 3, fenster: 60, sperre: 60 };
    try {
      for (const [haupt, t, anderer] of [[werk, T.pl3, T.pl4], [frag, T.pl3, T.pl4]]) {
        const codes = []; for (let i = 0; i < 5; i++) codes.push((await haupt(t)).http);
        expect(codes).toEqual([200, 200, 200, 429, 429]);
        expect((await haupt(anderer)).http).toBe(200);
      }
    } finally { schutz.GRENZEN.nachrichtenwerkstatt = { ...grenzeW, versuche: 100000 }; schutz.GRENZEN.fragendaten = { ...grenzeF, versuche: 100000 }; }
    expect(grenzeW).toMatchObject({ versuche: 20, fenster: 60 }); expect(grenzeF).toMatchObject({ versuche: 20, fenster: 60 });
  });
  it("Quelltext der Wege: kein Modell, kein Gateway, kein Netz, keine Umgebung; keine Protokollierung von Eingaben", () => {
    for (const f of ["nachrichtenwerkstatt", "fragendaten"]) {
      const q = readFileSync(new URL(`../server/funktionen/${f}.mjs`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q, f).not.toMatch(/intelligence\/gateway|anbieter|attrappe|fetch\(|node:(http|https|net)|process\.env|gateway\s*:/i);
      expect(q, f).not.toMatch(/protokoll\([^)]*(rumpf|frage|stichworte)/i);
    }
  });
});

describe("W8 Zweiter Faktor und Fehlerpfad", () => {
  const PFLICHT = "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT";
  const mitPflicht = async (f) => { process.env[PFLICHT] = "1"; try { return await f(); } finally { delete process.env[PFLICHT]; } };
  it("Pflicht an: Leitung und Planung ohne zweiten Faktor bekommen 401 mit zweifaktor neu-anmelden, ohne Daten; die Sitzung ist danach beendet", async () => {
    expect((await werkStatus(T.zf1)).http).toBe(200);
    for (const [name, t, f] of [["werk status", T.zf1, werkStatus], ["werk", T.zf2, werk], ["frage", T.zf3, frag]]) {
      const r = await mitPflicht(() => f(t));
      expect(r.http, `${name}: ${r.text}`).toBe(401);
      expect(r.zweifaktor, name).toBe("neu-anmelden");
      expect(r.verfuegbar, name).toBeUndefined(); expect(r.entwurf, name).toBeUndefined(); expect(r.antwort, name).toBeUndefined();
      expect((await f(t)).http, `${name} danach`).toBe(401);
    }
  });
  it("erzwungener Fehler (500): allgemeiner Text, keine Daten, keine Ausnahme; danach läuft der Weg wieder", async () => {
    FEHLER.text = "GEHEIM-AUSNAHME VAEINS Grippe Betrieb m-a Diagnose ZEBRA-4711";
    try {
      for (const f of [() => werk(T.lt), () => werkStatus(T.lt), () => frag(T.lt, { frage: `${FREI} ZEBRA-4711` }), () => fragStatus(T.lt)]) {
        const r = await f();
        expect(r.http).toBe(500);
        expect(r).toMatchObject({ fehler: "Serverfehler" });
        expect(Object.keys(r).sort()).toEqual(["fehler", "http", "text"]);
        expect(r.text).not.toMatch(/GEHEIM|Grippe|Diagnose|Betrieb m-a|VAEINS|AUSNAHME|Error|ZEBRA/);
      }
    } finally { FEHLER.text = ""; }
    expect((await werk(T.lt)).http).toBe(200);
    expect((await frag(T.lt)).http).toBe(200);
  });
});
