/* ==========================================================================
   AUSFALL-VORSCHLAG (WP-I20 Rest, F3) — über die echten Handler

   zeit-ok: Es gibt hier keine Uhr in der Prüfung; die Plantage liegen fest im Jahr 2099, der Server rechnet mit seinem eigenen „heute“.

   Geprüft wird /api/ausfallvorschlag (status, Liste) so, wie der Server ihn bedient: Sitzung, wirksame Rolle, beide Schalterebenen,
   Mandantentrennung, Sicht der Rolle, Ausschluss offener Krankmeldungsfälle, Rumpf- und Häufigkeitsgrenzen.

   Zugesagt (Auftrag WP-I20 Rest):
   A1  Konstante AUSFALL_AN an (seit 17.12.2026; nicht über die Umgebung schaltbar; nur der Parameter `an` der Prüfungen schaltet sie aus): dann 404 an beiden Wegen,
       vor Sitzung und Rumpf.
   A2  Betrieb ohne Freigabe der Funktion F3 (Hauptschalter, Pause, Frage, Schalter): status verfuegbar false, sonst 404.
   A3  Rollen: nur Leitung und Planung; Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Zugänge ohne Person 403;
       ohne Sitzung 401 (nie 401 für eine gültige Sitzung); der Zugangscode zählt nicht, die Person im Betrieb.
   A4  Antwort: nur Kandidaten, die die Engine zulässt; Personen mit offenem Fall, mit Abwesenheit und Betriebsrat kommen nicht vor; nichts
       über Art, Grund, Notiz oder Fall; nichts wird geschrieben.
   A5  Mandantentrennung: fremder Raum und fremder Betrieb sind nie sichtbar; der Rumpf trägt keinen Raum, keine Rolle, keinen Betrieb.
   A6  Grenzen: Rumpf (400), Häufigkeit (429), Methode, Herkunft; der Quelltext ruft kein Modell und kein Netz.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/* Fristen: ein Test setzt bis zu sechs Anfragen über die echten Handler ab (allein ≈3,4 s, unter Last mit sechs Workern mehr als die
   Vorgabe von 5 s). Die Frist ist eine Lastgrenze der Testumgebung; geprüft wird unverändert dasselbe (W48: Tests setzen ihre Fristen selbst). */
vi.setConfig({ testTimeout: 30000 });

/* Erzwungener Fehler für den 500-Pfad (A7): die Entscheidung über die Betriebsfreigabe wirft, solange `FEHLER.text` gesetzt ist; sonst unverändert. */
const FEHLER = vi.hoisted(() => ({ text: "" }));
vi.mock("../server/lib/ki-steuerung.mjs", async (original) => {
  const echt = /** @type {any} */ (await original());
  return { ...echt, kiBetriebsEntscheidung: (...a) => { if (FEHLER.text) throw new Error(FEHLER.text); return echt.kiBetriebsEntscheidung(...a); } };
});

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F3: { an: true, am: AM } }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const TAG = "2099-03-04";
const VORTAG = "2099-03-03";
const AUSFALL = { ausfaelle: [{ personId: "x1", von: TAG }] };
let wurzel, laden, daten, modul, an = true, kontoSchreiben, ablageSchluessel, B, schutz, grenze;
let nr = 0;
const T = {};

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token, herkunft = true } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, "x-forwarded-for": `10.9.${Math.floor(nr / 250)}.${nr % 250}` };
  if (herkunft) kopf.origin = typeof herkunft === "string" ? herkunft : `http://${WIRT}`;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf ?? {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { ...d, http: a.status, text };
};
const ausfall = (token, rumpf = AUSFALL, extra) => anfrage((r) => modul.ausfallvorschlagBehandeln(r, an), "/api/ausfallvorschlag", { token, rumpf, ...extra });
const status = (token) => anfrage((r) => modul.ausfallvorschlagBehandeln(r, an), "/api/ausfallvorschlag/status", { methode: "GET", token });
const ids = (r, art = "direkt") => r.ergebnisse[0][art].map((k) => k.personId).sort();

async function sitzung(code, rolle, person, mandantId, raum = "aus", o = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${person}`, bestand: raum, rolle, person,
    betrieb: 0, mandantId, angelegt: "2026-01-01T00:00:00.000Z", ...o });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
/* Namen mit eindeutigen Marken, damit jedes Durchsickern im Text auffällt. */
const MARKE = { x1: "XAUSFALL", k1: "KDIREKT", k2: "KNAHE", k3: "KAUSZEIT", k4: "KOFFEN", ab: "ABGELEGEN", br: "BRAT", lt: "LTLEIT", pl: "PLPLAN", sv: "SVSCHICHT", ma: "MAEMPL", zz: "ZFREMD" };
const P = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${MARKE[id] || id}`, nachname: `N${MARKE[id] || id}`, rolle, bereich: "e1", wochenstunden: 38,
  imSchichtdienst: rolle === "mitarbeiter", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const DIENSTE = [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
  { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }];
const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  dienstarten: DIENSTE.map((d) => ({ ...d, mindest: { ...d.mindest } })), qualifikationen: [],
  personen: [P("lt", "leitung"), P("pl", "planer"), P("pl3", "planer"), P("pl4", "planer"), P("sv", "subplaner"), P("br", "betriebsrat"), P("ku", "kunde"), P("ma"), P("x1"), P("k1"), P("k2"), P("k3"), P("k4")],
  abweichungen: { [`x1|${TAG}`]: "F", [`k2|${VORTAG}`]: "S" },
  abwesenheiten: [{ id: "ab1", personId: "k3", von: TAG, bis: "2099-03-05", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" }],
  krankmeldungen: [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
  nachrichten: [], notrufe: [], anfragen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: KI_AN }, ...extra });
/* Ein fremder Betrieb mit eigenen Namen: nichts davon darf je in einer Antwort an Raum „aus“ stehen und umgekehrt. */
const FN = (id, vn, nn) => P(id, "mitarbeiter", { vorname: vn, nachname: nn });
const fremd = (id) => betrieb(id, { personen: [P("lt", "leitung"), FN("x1", "Fremd", "Ausfallb"), FN("zz", "Fremd", "Zeta"), FN("k1", "Fremd", "Direktb")], abwesenheiten: [], krankmeldungen: [], abweichungen: { [`x1|${TAG}`]: "F" } });
const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });
const aendern = async (raum, id, f) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand.mandanten.find((m) => m.id === id));
  f(b);
  await schreiben(raum, b);
};
const alleDateien = async (dir) => {
  const aus = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) aus.push(...await alleDateien(p));
    else aus.push({ pfad: p, text: (await readFile(p)).toString("utf8") });
  }
  return aus;
};
const stand = async () => JSON.stringify([(await B.bestandLesen(laden(), "aus")).bestand, (await B.bestandLesen(laden(), "aus2")).bestand]);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ausfall-i20-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;   // die Umgebung wirkt nicht (Konstante im Code)
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.ausfallvorschlag };
  schutz.GRENZEN.ausfallvorschlag = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/ausfallvorschlag.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await schreiben("aus", betrieb("m-a"));
  await schreiben("aus2", fremd("m-b"));
  await schreiben("aus3", betrieb("m-c", { einstellungen: { ruhezeit: 11, maxFolge: 6 } }));   // F3 nicht freigegeben
  T.lt = await sitzung("AUS1-LLLL-0001", "leitung", "lt", "m-a");
  T.pl = await sitzung("AUS2-PPPP-0002", "planer", "pl", "m-a");
  T.sv = await sitzung("AUS3-SSSS-0003", "subplaner", "sv", "m-a");
  T.br = await sitzung("AUS4-BBBB-0004", "betriebsrat", "br", "m-a");
  T.ma = await sitzung("AUS5-MMMM-0005", "mitarbeiter", "ma", "m-a");
  T.betr = await sitzung("AUS6-BTRB-0006", "betreiber", null, null);
  T.falsch = await sitzung("AUS7-FFFF-0007", "leitung", "ma", "m-a");                  // Zugangscode „leitung“, im Betrieb Beschäftigte
  T.kunde = await sitzung("AUS8-KKKK-0008", "kunde", "ku", "m-a");
  T.ohnePerson = await sitzung("AUS9-OOOO-0009", "leitung", null, "m-a");
  T.demo = await sitzung("AUSA-DDDD-0010", "leitung", "lt", "m-a", "aus", { demo: true });
  T.lt_b = await sitzung("AUSB-LLLL-0011", "leitung", "lt", "m-b", "aus2");
  T.lt_c = await sitzung("AUSC-LLLL-0012", "leitung", "lt", "m-c", "aus3");
  /* A7: Sitzungen ohne zweiten Faktor, als Beschäftigte angelegt, deren Person im Betrieb Leitung oder Planung ist (wirksame Rolle). Je Probe eine, sie wird beendet. */
  T.zf1 = await sitzung("AUSF-MMMM-0015", "mitarbeiter", "lt", "m-a");
  T.zf2 = await sitzung("AUSG-MMMM-0016", "mitarbeiter", "pl", "m-a");
  T.zf3 = await sitzung("AUSH-MMMM-0017", "mitarbeiter", "lt", "m-a");
  T.zf4 = await sitzung("AUSI-LLLL-0018", "leitung", "lt", "m-a");                     // als Leitung angelegt: die Sitzungsprüfung weist sie unter Pflicht schon vorher ab
  T.pl4 = await sitzung("AUSE-PPPP-0014", "planer", "pl4", "m-a");
  T.pl3 = await sitzung("AUSD-PPPP-0013", "planer", "pl3", "m-a");                     // eigene Person für die Häufigkeitsprobe
}, 180000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { an = true; });
afterEach(() => { an = true; delete process.env.CENTRIC_KI_MODUS; });

describe("A1 Konstante (Sollwert an seit 17.12.2026)", () => {
  it("die Konstante steht im Code auf true; der Weg ist eingehängt (config.aktiv); mit dem Parameter `an` = false (Prüfung) antworten beide Wege 404, auch mit Umgebung und Sitzung", async () => {
    expect(modul.AUSFALL_AN).toBe(true);
    expect(modul.config.aktiv()).toBe(true);
    process.env.CENTRIC_KI_MODUS = "an";
    for (const [pfad, methode] of [["/api/ausfallvorschlag/status", "GET"], ["/api/ausfallvorschlag", "POST"]]) {
      const a = await modul.ausfallvorschlagBehandeln(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${T.lt}`, "content-type": "application/json" },
        ...(methode === "GET" ? {} : { body: JSON.stringify(AUSFALL) }) }), false);
      expect(a.status, pfad).toBe(404);
    }
  });
  it("der Standard-Handler (Konstante an) bedient den Weg: ohne Sitzung 401, mit Leitung und freigegebenem Betrieb 200 verfügbar; die Umgebung ändert daran nichts", async () => {
    delete process.env.CENTRIC_KI_MODUS;
    const ohne = await modul.default(new Request(`http://${WIRT}/api/ausfallvorschlag/status`, { method: "GET", headers: { host: WIRT } }));
    expect(ohne.status).toBe(401);
    const mit = await modul.default(new Request(`http://${WIRT}/api/ausfallvorschlag/status`, { method: "GET", headers: { host: WIRT, authorization: `Bearer ${T.lt}` } }));
    expect(mit.status).toBe(200);
    expect(await mit.json()).toMatchObject({ verfuegbar: true });
  });
  it("jeder Wert außer genau true schaltet nicht ein; 404 gilt auch ohne Sitzung (vor jeder Prüfung)", async () => {
    for (const wert of [false, null, "an", "true", 1, 0, {}]) {   // `undefined` greift auf die Konstante zurück (jetzt true): eigener Fall unten
      an = wert;
      for (const t of [T.lt, T.ma, T.betr, null]) {
        expect((await status(t)).http, `status ${String(wert)}`).toBe(404);
        expect((await ausfall(t)).http, `ausfall ${String(wert)}`).toBe(404);
      }
    }
  });
  it("an (nur in der Prüfung): Weg bedient; Betriebsstand und Sitzung zählen weiter; ohne Parameter (undefined) gilt die Konstante (true)", async () => {
    expect((await status(T.lt)).http).toBe(200);
    an = undefined;
    expect((await status(T.lt)).http).toBe(200);
    an = true;
    an = false;
    expect((await status(T.lt)).http).toBe(404);
  });
});

describe("A2 Betrieb ohne Freigabe der Funktion", () => {
  it("status: verfuegbar false; Liste: 404", async () => {
    expect(await status(T.lt_c)).toMatchObject({ http: 200, verfuegbar: false });
    expect((await ausfall(T.lt_c)).http).toBe(404);
  });
  it("Pause, ausgeschalteter Funktionsschalter, fehlende Frage und unlesbarer Stand sperren den Betrieb", async () => {
    const vorher = (await B.bestandLesen(laden(), "aus2")).bestand.mandanten[0];
    const setze = async (ki) => aendern("aus2", "m-b", (b) => { b.einstellungen = { ...b.einstellungen, kiSteuerung: ki }; });
    try {
      for (const ki of [{ ...KI_AN, leitungPause: { aktiv: true, am: AM, nr: 1, vonRolle: "leitung" } },
        { ...KI_AN, funktionen: { F3: { an: false, am: AM } } }, { ...KI_AN, funktionen: { F15: { an: true, am: AM } } }, { ...KI_AN, betrieb: { an: false, am: AM } },
        { ...KI_AN, betriebsratFrage: undefined }, { ...KI_AN, betriebsratFrage: { antwort: "ja", am: AM } }, { ...KI_AN, pause: "kaputt" }, "kaputt"]) {
        await setze(ki);
        expect((await status(T.lt_b)).verfuegbar, JSON.stringify(ki)).toBe(false);
        expect((await ausfall(T.lt_b)).http, JSON.stringify(ki)).toBe(404);
      }
    } finally { await setze(vorher.einstellungen.kiSteuerung); }
    expect((await status(T.lt_b)).verfuegbar).toBe(true);
  });
});

describe("A3 Rollen", () => {
  it("Leitung und Planung bekommen die Kandidaten (gleiche Antwort); status nennt nur verfuegbar", async () => {
    expect(await status(T.lt)).toMatchObject({ http: 200, verfuegbar: true });
    expect(Object.keys(await status(T.lt)).sort()).toEqual(["http", "text", "verfuegbar"]);
    const a = await ausfall(T.lt), b = await ausfall(T.pl);
    expect(a.http).toBe(200);
    expect(a).toMatchObject({ funktion: "F3", quelle: "berechnet", zusammenfassung: { verfuegbar: false } });
    expect(b.ergebnisse).toEqual(a.ergebnisse);
  });
  it("Beschäftigte, Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Zugang ohne Person: 403 an beiden Wegen", async () => {
    for (const [name, t] of [["ma", T.ma], ["sv", T.sv], ["br", T.br], ["betr", T.betr], ["kunde", T.kunde], ["demo", T.demo], ["ohnePerson", T.ohnePerson]]) {
      expect((await status(t)).http, `status ${name}`).toBe(403);
      const r = await ausfall(t);
      expect(r.http, `ausfall ${name}`).toBe(403);
      expect(r.text, name).not.toContain(MARKE.k1);
    }
  });
  it("Zugangscode „leitung“ für eine Person, die im Betrieb Beschäftigte ist: wirksam gilt die Person, also 403", async () => {
    expect((await status(T.falsch)).http).toBe(403);
    expect((await ausfall(T.falsch)).http).toBe(403);
  });
  it("ohne oder mit falscher Sitzung: 401; eine gültige Sitzung bekommt nie 401", async () => {
    for (const t of [null, "", "x", "erfunden-" + "a".repeat(40)]) {
      expect((await status(t)).http).toBe(401);
      expect((await ausfall(t)).http).toBe(401);
    }
    for (const t of [T.lt, T.pl, T.ma, T.sv, T.br, T.kunde, T.ohnePerson, T.betr, T.demo, T.falsch]) {
      for (const f of [status, ausfall]) expect((await f(t)).http).not.toBe(401);
    }
  });
});

describe("A4 Antwort: nur Zulässiges, nichts Gesundes oder Krankes", () => {
  it("genau die Kandidaten der Engine: direkt k1, nahe k2; nicht der Ausfall selbst, nicht k3 (Abwesenheit), nicht k4 (offener Fall), nicht Leitung, Planung, Betriebsrat", async () => {
    const r = await ausfall(T.lt);
    expect(r.http).toBe(200);
    expect(r.ergebnisse).toHaveLength(1);
    expect(r.ergebnisse[0]).toMatchObject({ personId: "x1", datum: TAG, status: "ok", dienst: { id: "F", beginn: "06:00", ende: "14:00" } });
    expect(ids(r)).toEqual(["k1", "ma"]);   // „ma“ ist eine gewöhnliche Beschäftigte ohne Hindernis
    expect(ids(r, "nahe")).toEqual(["k2"]);
    expect(r.ergebnisse[0].nahe[0]).toMatchObject({ hinderung: "ruhezeitGesetz" });
  });
  it("Ausschluss offener Fälle kommt vom Weg: ohne offenen Fall ist k4 Kandidat, mit offenem Fall nie (auch nicht als nahe)", async () => {
    await aendern("aus", "m-a", (b) => { b.krankmeldungen = []; });
    try {
      const frei = await ausfall(T.lt);
      expect(ids(frei)).toEqual(["k1", "k4", "ma"]);
    } finally { await aendern("aus", "m-a", (b) => { b.krankmeldungen = [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }]; }); }
    const mit = await ausfall(T.lt);
    expect(ids(mit)).toEqual(["k1", "ma"]);
    expect([...ids(mit), ...ids(mit, "nahe")]).not.toContain("k4"); // kollision-ok: genauer Listeneintrag (Kennung), kein Textvergleich
    /* Ein anderer Tag: der Fall gilt nur an seinem Tag; am Folgetag ist k4 wieder Kandidat, die Abwesende k3 (bis 05.03.) nie. */
    await aendern("aus", "m-a", (b) => { b.abweichungen["x1|2099-03-05"] = "F"; });
    try {
      const anders = await ausfall(T.lt, { ausfaelle: [{ personId: "x1", von: "2099-03-05" }] });
      expect(anders.http).toBe(200);
      expect(anders.ergebnisse[0]).toMatchObject({ datum: "2099-03-05", status: "ok" });
      expect(ids(anders)).toContain("k4");
      expect([...ids(anders), ...ids(anders, "nahe")]).not.toContain("k3"); // kollision-ok: genauer Listeneintrag (Kennung), kein Textvergleich
      expect(anders.text).not.toMatch(/Grippe|Magen|krank/i);
    } finally { await aendern("aus", "m-a", (b) => { delete b.abweichungen["x1|2099-03-05"]; }); }
  });
  it("die Antwort nennt keine Abwesenheitsart, keinen Grund, keine Notiz, keinen Fall und nur die erlaubten Felder", async () => {
    const r = await ausfall(T.lt);
    const s = r.text.toLowerCase();
    for (const v of ["grippe", "diagnose", "j11", "magen", "krank", "km1", "ab1", "notiz", "anmerkung", "grund", "abwesen", "klaerung", "verlauf", MARKE.k3.toLowerCase(), MARKE.k4.toLowerCase(),
      MARKE.br.toLowerCase(), MARKE.lt.toLowerCase(), MARKE.pl.toLowerCase(), MARKE.sv.toLowerCase()])
      expect(s, v).not.toContain(v);
    expect(Object.keys(r).sort()).toEqual(["ergebnisse", "funktion", "http", "quelle", "text", "zusammenfassung"]);
    expect(Object.keys(r.ergebnisse[0]).sort()).toEqual(["abweichung", "datum", "dienst", "direkt", "hinweis", "nahe", "name", "personId", "status", "wege"]);
    for (const k of r.ergebnisse[0].direkt) expect(Object.keys(k).sort()).toEqual(["name", "personId", "punkte", "ruheIstMin"]);
    for (const k of r.ergebnisse[0].nahe) expect(Object.keys(k).sort()).toEqual(["hinderung", "name", "personId", "punkte", "ruheIstMin", "spielraumMin"]);
  });
  it("auch wer krank ist, wird nicht über den Ausfall-Weg bestätigt: die Antwort zur kranken Person selbst nennt nur ihren Dienst, nie den Grund", async () => {
    const r = await ausfall(T.lt, { ausfaelle: [{ personId: "k3", von: TAG }] });
    expect(r.http).toBe(200);
    expect(r.text.toLowerCase()).not.toMatch(/grippe|diagnose|j11|krank|abwesen/);
    expect(r.ergebnisse[0].status).toBe("kein_dienst");
  });
  it("der Weg schreibt nichts: der Bestand ist vorher und nachher byteweise gleich", async () => {
    const vorher = await stand();
    expect(vorher).toContain("Betrieb m-a");
    await ausfall(T.lt); await ausfall(T.pl); await ausfall(T.lt, { ausfaelle: [{ personId: "k1", von: TAG, bis: "2099-03-06" }] });
    expect(await stand()).toEqual(vorher);
  });
});

describe("A5 Mandantentrennung", () => {
  it("ein Raum sieht nie Namen oder Kennungen des anderen, auch nicht über denselben Personenschlüssel", async () => {
    const a = await ausfall(T.lt);
    const b = await ausfall(T.lt_b);
    expect(b.http).toBe(200);
    expect(b.ergebnisse[0]).toMatchObject({ personId: "x1", name: "Fremd Ausfallb" });
    expect(b.ergebnisse[0].direkt.map((k) => [k.personId, k.name])).toEqual([["k1", "Fremd Direktb"], ["zz", "Fremd Zeta"]]);
    expect(ids(b)).toEqual(["k1", "zz"]);
    for (const m of [MARKE.k1, MARKE.k2, MARKE.x1, "Betrieb m-a"]) expect(b.text, m).not.toContain(m);
    for (const m of ["Fremd", "Zeta", "Betrieb m-b"]) expect(a.text, m).not.toContain(m);
  });
  it("eine Person, die nur im anderen Raum existiert, ist „unbekannt“, ohne Namen und ohne Kandidaten", async () => {
    const r = await ausfall(T.lt, { ausfaelle: [{ personId: "zz", von: TAG }] });
    expect(r.http).toBe(200);
    expect(r.ergebnisse[0]).toMatchObject({ personId: "zz", status: "unbekannt", name: null, dienst: null, direkt: [], nahe: [], wege: [], abweichung: null });
    expect(r.text).not.toContain("Zeta");
  });
  it("der Rumpf trägt keinen Raum, keine Rolle, keine Person, keinen Betrieb, keine Gründe: jedes weitere Feld ist 400", async () => {
    for (const extra of [{ bestand: "aus2" }, { raum: "aus2" }, { rolle: "leitung" }, { person: "lt" }, { betrieb: 1 }, { mandantId: "m-b" }, { art: "krank" }, { grund: "krank" }, { heute: "2099-01-01" }, { ausgeschlossenAm: [] }]) {
      expect((await ausfall(T.lt, { ...AUSFALL, ...extra })).http, JSON.stringify(extra)).toBe(400);
    }
    for (const extra of [{ raum: "aus2" }, { art: "krank" }, { grund: "x" }, { rolle: "leitung" }, { betrieb: 1 }, { notiz: "x" }])
      expect((await ausfall(T.lt, { ausfaelle: [{ personId: "x1", von: TAG, ...extra }] })).http, JSON.stringify(extra)).toBe(400);
  });
});

describe("A6 Grenzen", () => {
  it("falsche Methode 405, fehlende Herkunft 403, unbekannter Unterweg 404, zu tiefer Rumpf 400", async () => {
    expect((await anfrage((r) => modul.ausfallvorschlagBehandeln(r, an), "/api/ausfallvorschlag", { methode: "GET", token: T.lt })).http).toBe(405);
    expect((await anfrage((r) => modul.ausfallvorschlagBehandeln(r, an), "/api/ausfallvorschlag/status", { methode: "POST", token: T.lt, rumpf: {} })).http).toBe(405);
    expect((await ausfall(T.lt, AUSFALL, { herkunft: "http://boese.example" })).http).toBe(403);
    expect((await ausfall(T.lt, AUSFALL, { herkunft: false })).http).toBe(200);   // ohne Origin: kein Browserblatt (herkunftErlaubt)
    expect((await anfrage((r) => modul.ausfallvorschlagBehandeln(r, an), "/api/ausfallvorschlag/anderes", { token: T.lt })).http).toBe(404);
    const tiefAntwort = await ausfall(T.lt, "[".repeat(70) + "]".repeat(70));
    expect(tiefAntwort.http).toBe(400);
    expect(tiefAntwort.fehler).toMatch(/zu tief verschachtelt/);
    expect((await ausfall(T.lt, "[".repeat(5000) + "]".repeat(5000))).http).toBe(413);
  });
  it("Rumpfgrenzen: Form, Anzahl, Tage, Datum, Kennung; kaputte Rümpfe", async () => {
    const e = (a) => ({ ausfaelle: a });
    const z = (n) => Array.from({ length: n }, (_, i) => ({ personId: "x1", von: `2099-03-${String(i + 1).padStart(2, "0")}` }));
    const schlecht = [e([]), e(z(31)), e("x"), e([null]), e([{ von: TAG }]), e([{ personId: "", von: TAG }]), e([{ personId: "x".repeat(65), von: TAG }]), e([{ personId: 5, von: TAG }]),
      e([{ personId: "x1", von: "2099-02-30" }]), e([{ personId: "x1", von: TAG, bis: "2099-03-03" }]), e([{ personId: "x1", von: "2099-03-01", bis: "2099-03-15" }]),
      e([...Array.from({ length: 7 }, () => ({ personId: "x1", von: "2099-03-01", bis: "2099-03-14" })), { personId: "k1", von: "2099-03-20", bis: "2099-03-22" }]),
      e([{ personId: "x1", von: "04.03.2099" }]), {}, { ausfaelle: undefined }];
    for (const r of schlecht) expect((await ausfall(T.lt, r)).http, JSON.stringify(r).slice(0, 80)).toBe(400);
    for (const r of ["{kaputt", "[]", "null", "5", JSON.stringify("x")]) expect((await ausfall(T.lt, r)).http, r).toBe(400);
    expect((await ausfall(T.lt, e(z(5)))).http).toBe(200);
    expect((await ausfall(T.lt, e(z(30)))).http).toBe(200);
    expect((await ausfall(T.lt, e([{ personId: "x1", von: "2099-03-01", bis: "2099-03-14" }, { personId: "x1", von: "2099-03-10", bis: "2099-03-23" }]))).http).toBe(200);
    const gross = await ausfall(T.lt, { ausfaelle: [{ personId: "x1", von: TAG, notiz: "x".repeat(5000) }] });
    expect([400, 413]).toContain(gross.http);
  });
  it("Fehlertexte nennen weder Plandaten noch die Anfrage", async () => {
    const r = await ausfall(T.lt, { ausfaelle: [{ personId: "GEHEIM-KENNUNG", von: "kein-datum" }] });
    expect(r.http).toBe(400);
    expect(r.text).not.toMatch(/GEHEIM-KENNUNG|kein-datum/);
  });
  it("Häufigkeitsgrenze je Person: danach 429, andere Personen bleiben frei", async () => {
    schutz.GRENZEN.ausfallvorschlag = { versuche: 3, fenster: 60, sperre: 60 };
    try {
      const codes = [];
      for (let i = 0; i < 5; i++) codes.push((await ausfall(T.pl3)).http);
      expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
      expect(codes.slice(3)).toEqual([429, 429]);
      expect((await ausfall(T.pl4)).http).toBe(200);
    } finally { schutz.GRENZEN.ausfallvorschlag = { ...grenze, versuche: 100000 }; }
    expect(grenze).toMatchObject({ versuche: 20, fenster: 60 });
  });
  it("Quelltext des Wegs: kein Modell, kein Gateway, kein Netz, keine Umgebung; die Antwort sagt nichts von KI", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../server/funktionen/ausfallvorschlag.mjs", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/intelligence\/gateway|anbieter|attrappe|fetch\(|node:(http|https|net)|process\.env/i);
    expect(q).toMatch(/ausgeschlossenAm/);
    const r = await ausfall(T.lt);
    expect(r.text).not.toMatch(/\bKI\b|Intelligence|künstlich|Sprachmodell/i);
    expect(r.ergebnisse[0].hinweis).toBe("Vorschlag, noch keine Änderung");
  });
});

describe("A7 Zweiter Faktor und Fehlerpfad", () => {
  const PFLICHT = "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT";
  const mitPflicht = async (f) => { process.env[PFLICHT] = "1"; try { return await f(); } finally { delete process.env[PFLICHT]; } };
  it("Pflicht an: Leitung und Planung ohne zweiten Faktor bekommen 401 mit zweifaktor neu-anmelden, ohne Daten; die Sitzung ist danach beendet", async () => {
    /* Kontrolle: dieselben Sitzungen gelten ohne Pflicht mit der wirksamen Rolle (sonst wäre das 401 unten nichts wert). */
    expect((await status(T.zf1)).http).toBe(200);
    expect((await ausfall(T.zf2)).http).toBe(200);
    for (const [name, t, f] of [["leitung status", T.zf1, status], ["planer liste", T.zf2, ausfall], ["leitung liste", T.zf3, ausfall]]) {
      const r = await mitPflicht(() => f(t));
      expect(r.http, `${name}: ${r.text}`).toBe(401);
      expect(r.zweifaktor, name).toBe("neu-anmelden");
      expect(r.verfuegbar, name).toBeUndefined();
      expect(r.ergebnisse, name).toBeUndefined();
      expect(r.text, name).not.toContain(MARKE.k1);
      /* Beendet, nicht nur abgewiesen: auch ohne Pflicht gilt die Sitzung nicht mehr. */
      expect((await f(t)).http, `${name} danach`).toBe(401);
    }
    /* Eine als Leitung angelegte Sitzung ohne Faktor weist schon die Sitzungsprüfung ab (kein Weg an der Pflicht vorbei). */
    expect((await mitPflicht(() => ausfall(T.zf4))).http).toBe(401);
    /* Die Pflicht trifft nur Rollen mit Pflicht: Beschäftigte bleiben bei 403, der Betreiber hat seine eigene Prüfung. */
    expect((await mitPflicht(() => ausfall(T.ma))).http).toBe(403);
    expect((await ausfall(T.lt)).http).toBe(200);
  });
  it("erzwungener Fehler (500): allgemeiner Text, keine Daten, keine Ausnahme in der Antwort; danach läuft der Weg wieder", async () => {
    FEHLER.text = "GEHEIM-AUSNAHME x1 Grippe Betrieb m-a Diagnose";
    try {
      for (const f of [ausfall, status]) {
        const r = await f(T.lt);
        expect(r.http).toBe(500);
        expect(r).toMatchObject({ fehler: "Serverfehler" });
        expect(Object.keys(r).sort()).toEqual(["fehler", "http", "text"]);
        expect(r.text).not.toMatch(/GEHEIM|Grippe|Diagnose|Betrieb m-a|x1|Xaver|AUSNAHME|Error/);
      }
    } finally { FEHLER.text = ""; }
    expect((await ausfall(T.lt)).http).toBe(200);
  });
});

describe("WP-I16: Betreiber-Notschalter CENTRIC_KI_NOTSCHALTER sperrt nur (alle oder einzelne Betriebe)", () => {
  afterEach(() => { delete process.env.CENTRIC_KI_NOTSCHALTER; });

  it("frei bei unbelegt, leer, false; ein Listeneintrag trifft genau diesen Betrieb; jede andere Angabe sperrt alle", async () => {
    const { kiNotschalterGreift } = await import("../server/lib/schalter.mjs");
    const greift = (wert) => { process.env.CENTRIC_KI_NOTSCHALTER = wert; return [kiNotschalterGreift("aus", "m-a"), kiNotschalterGreift("aus2", "m-b")]; };
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    expect(kiNotschalterGreift("aus", "m-a")).toBe(false);
    for (const w of ["", "  ", "false"]) expect(greift(w), w).toEqual([false, false]);
    expect(greift("aus/m-a")).toEqual([true, false]);
    expect(greift("aus/m-a, aus2/m-b")).toEqual([true, true]);
    expect(greift("aus/m-b")).toEqual([false, false]);
    for (const w of ["true", "TRUE", "alle", "1", "False", ",", "aus/m-b true", "aus/m-b=1", "aus/"]) expect(greift(w), w).toEqual([true, true]);
  });

  it("gesperrter Betrieb: Status nicht verfügbar, Aufruf 404; der andere Betrieb bleibt; wirkt je Anfrage", async () => {
    process.env.CENTRIC_KI_NOTSCHALTER = "aus/m-a";
    expect(await status(T.lt)).toMatchObject({ http: 200, verfuegbar: false });
    expect((await ausfall(T.lt)).http).toBe(404);
    expect(await status(T.lt_b)).toMatchObject({ http: 200, verfuegbar: true });
    process.env.CENTRIC_KI_NOTSCHALTER = "true";
    expect(await status(T.lt_b)).toMatchObject({ http: 200, verfuegbar: false });
    delete process.env.CENTRIC_KI_NOTSCHALTER;
    expect(await status(T.lt)).toMatchObject({ http: 200, verfuegbar: true });
  });

  it("jeder Weg mit Betriebsfreigabe einer Funktion prüft den Notschalter", async () => {
    const dir = new URL("../server/funktionen/", import.meta.url);
    let wege = 0;
    for (const f of await readdir(dir)) {
      const q = await readFile(new URL(f, dir), "utf8");
      for (const z of q.split("\n").filter((x) => x.includes("kiBetriebsEntscheidung(mandant"))) {
        wege++;
        expect(z, f).toContain("!kiNotschalterGreift(s.bestand, mandant.id)");
      }
    }
    expect(wege).toBe(10);   // 13.12.: +erklaerer.mjs (F1/F2), +gutachten.mjs (F18); 23.12.: +schichtmodell-analyse.mjs (54-F8); 24.12.: +regel-erklaerer.mjs (54-F16/F17); 26.12.: +personalansatz.mjs (54-F10/F14); 27.12.: +planvorschlag-erklaerung.mjs (54-F13)
  });
});
