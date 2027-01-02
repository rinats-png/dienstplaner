/* ==========================================================================
   ÄNDERUNGSÜBERSICHT (WP-I24, F15) — über die echten Handler

   zeit-ok: Date.now() dient nur dazu, das Alter des abgelegten Eintrags (60-Tage-Frist, ±Tage) relativ zur echten Uhr des Servers
   zu setzen; keine Abhängigkeit von Wochentag oder Monatsgrenze (die Plantage liegen fest im Jahr 2099). Feste Uhr ginge nicht, weil
   Sitzungen und Dateiablage echte Zeit brauchen.

   Geprüft wird /api/planaenderungen (status, Liste, gesehen) so, wie der Server ihn bedient: Sitzung, wirksame Rolle, beide
   Schalterebenen, Mandantentrennung, die Ablage des Standes je Person und die Sicht der Beschäftigten (nur eigene Änderungen).

   Zugesagt (Auftrag WP-I24, Rest):
   H1  Konstante AENDERUNGEN_AN an (seit 17.12.2026; nicht über die Umgebung schaltbar; nur der Parameter `an` der Prüfungen schaltet sie aus): dann 404 an allen drei Wegen.
   H2  Betrieb ohne Freigabe der Funktion F15 (Hauptschalter, Pause, Frage, Schalter): status verfuegbar false, sonst 404.
   H3  Rollen: Leitung und Planung die Planungssicht; Beschäftigte NUR die eigene; Schichtverantwortung, Betriebsrat, Betreiber, Kunde,
       Demo und Zugänge ohne Person 403; ohne Sitzung 401 (nie 401 für eine gültige Sitzung).
   H4  Beschäftigte sehen keine fremden Namen, Kennungen oder Dienste — auch nicht, wenn andere sich ändern oder krank sind.
   H5  Mandantentrennung: derselbe Personenschlüssel in einem anderen Raum sieht den Stand des ersten Raums nie; der Rumpf trägt
       keinen Raum, keine Rolle, keine Person.
   H6  Ablage: nur Kennung, Tag, Dienstart; ein untergeschobener Eintrag (andere Art, anderer Betrieb, abgelaufen) gilt nicht.
   H7  Häufigkeitsgrenze, Rumpfgrenzen, falsche Methode, fehlende Herkunft.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F15: { an: true, am: AM } }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const ZR = { von: "2099-03-01", bis: "2099-03-31" };
let wurzel, laden, daten, planaenderungen, modulPlan, an = true, kontoSchreiben, ablageSchluessel, B, schutz, grenze, standMod;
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
const liste = (token, rumpf = { zeitraum: ZR }, extra) => anfrage(planaenderungen, "/api/planaenderungen", { token, rumpf, ...extra });
/** „Gesehen“ so, wie die Oberfläche es tut: mit dem Abdruck der zuletzt gezeigten Liste (ohne Angabe wird sie zuerst geholt). */
const gesehen = async (token, rumpf, extra) => {
  if (rumpf === undefined) { const l = await liste(token); rumpf = { zeitraum: ZR, ...(typeof l.stand === "string" ? { stand: l.stand } : {}) }; }
  return anfrage(planaenderungen, "/api/planaenderungen/gesehen", { token, rumpf, ...extra });
};
const status = (token) => anfrage(planaenderungen, "/api/planaenderungen/status", { methode: "GET", token });

async function sitzung(code, rolle, person, mandantId, raum = "aen", o = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: `${rolle} ${person}`, bestand: raum, rolle, person,
    betrieb: 0, mandantId, angelegt: "2026-01-01T00:00:00.000Z", ...o });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, JSON.stringify(a)).toBeTruthy();
  return a.token;
}
const MARKER = { ma: "ZEBRAFINKAA", ma2: "ZEBRAFINKBB", pl: "ZEBRAFINKCC", lt: "ZEBRAFINKDD", sv: "ZEBRAFINKEE", br: "ZEBRAFINKFF" };
const person = (id, rolle) => ({ id, vorname: `V${MARKER[id] || id}`, nachname: `N${MARKER[id] || id}`, rolle, bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const DIENSTE = [{ id: "F", name: "Frueh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spaet", start: "13:30", ende: "21:30" }];
const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1" }], dienstarten: DIENSTE.map((d) => ({ ...d })),
  personen: [person("ma", "mitarbeiter"), person("ma2", "mitarbeiter"), person("pl", "planer"), person("lt", "leitung"), person("br", "betriebsrat"),
    person("sv", "subplaner"), person("ku", "kunde"), person("ma3", "mitarbeiter"), person("ma4", "mitarbeiter"), person("ma5", "mitarbeiter"), person("ma6", "mitarbeiter")],
  abweichungen: { "ma|2099-03-03": "F", "ma2|2099-03-03": "S", "pl|2099-03-04": "F", "lt|2099-03-05": "F" },
  abwesenheiten: [], nachrichten: [], notrufe: [], anfragen: [], einstellungen: { kiSteuerung: KI_AN }, ...extra });
const schreiben = (raum, b) => B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [b] }, { durch: "Pruefung" });
const aendern = async (raum, id, f) => {
  const g = await B.bestandLesen(laden(), raum);
  const b = structuredClone(g.bestand.mandanten.find((m) => m.id === id));
  f(b);
  await schreiben(raum, b);
};
const speicherSchluessel = async () => { const { blobs } = await laden().list({ prefix: "aenderungsstand:" }); return blobs.map((b) => decodeURIComponent(b.key)).sort(); };
const alleDateien = async (dir) => {
  const aus = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) aus.push(...await alleDateien(p));
    else aus.push({ pfad: p, text: (await readFile(p)).toString("utf8") });
  }
  return aus;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-aen-i24-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;   // die Umgebung wirkt nicht (Konstante im Code)
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.planaenderungen };
  schutz.GRENZEN.planaenderungen = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modulPlan = await import("../server/funktionen/planaenderungen.mjs");
  planaenderungen = (req) => modulPlan.planaenderungenBehandeln(req, an);
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  standMod = await import("../server/lib/aenderungsstand.mjs");
  await schreiben("aen", betrieb("m-a"));
  await schreiben("aen2", betrieb("m-b"));
  await schreiben("aen3", betrieb("m-c", { einstellungen: {} }));                       // F15 nicht freigegeben
  await schreiben("aen4", betrieb("m-d", { einstellungen: { planFreigabePflicht: true, kiSteuerung: KI_AN }, freigaben: {} }));   // Entwurfsmodell
  T.ma = await sitzung("AEN1-MMMM-0001", "mitarbeiter", "ma", "m-a");
  T.ma2 = await sitzung("AEN2-MMMM-0002", "mitarbeiter", "ma2", "m-a");
  T.pl = await sitzung("AEN3-PPPP-0003", "planer", "pl", "m-a");
  T.lt = await sitzung("AEN4-LLLL-0004", "leitung", "lt", "m-a");
  T.br = await sitzung("AEN5-BBBB-0005", "betriebsrat", "br", "m-a");
  T.sv = await sitzung("AEN6-SSSS-0006", "subplaner", "sv", "m-a");
  T.betr = await sitzung("AEN7-BTRB-0007", "betreiber", null, null);
  /* Zugangscode „leitung“ für eine Person, die im Betrieb Beschäftigte ist: wirksam gilt die Person. */
  T.falsch = await sitzung("AEN8-FFFF-0008", "leitung", "ma", "m-a");
  T.kunde = await sitzung("AEN9-KKKK-0009", "kunde", "ku", "m-a");                    // „ku“ steht nicht im Betrieb: wirksam bleibt kunde
  T.ohnePerson = await sitzung("AENA-OOOO-0010", "leitung", null, "m-a");
  T.demo = await sitzung("AENB-DDDD-0011", "leitung", "lt", "m-a", "aen", { demo: true });
  T.lt_b = await sitzung("AENC-LLLL-0012", "leitung", "lt", "m-b", "aen2");
  T.ma3 = await sitzung("AENH-MMMM-0017", "mitarbeiter", "ma3", "m-a");
  T.ma4 = await sitzung("AENI-MMMM-0018", "mitarbeiter", "ma4", "m-a");
  T.ma5 = await sitzung("AENJ-MMMM-0019", "mitarbeiter", "ma5", "m-a");
  T.ma6 = await sitzung("AENK-MMMM-0020", "mitarbeiter", "ma6", "m-a");
  T.ma_b = await sitzung("AEND-MMMM-0013", "mitarbeiter", "ma", "m-b", "aen2");
  T.lt_c = await sitzung("AENE-LLLL-0014", "leitung", "lt", "m-c", "aen3");
  T.ma_d = await sitzung("AENF-MMMM-0015", "mitarbeiter", "ma", "m-d", "aen4");
  T.lt_d = await sitzung("AENG-LLLL-0016", "leitung", "lt", "m-d", "aen4");
  /* H8: Sitzungen ohne zweiten Faktor, als Beschäftigte angelegt, deren Person im Betrieb Leitung oder Planung ist (wirksame Rolle). Je Probe eine, sie wird beendet. */
  T.zf1 = await sitzung("AENL-MMMM-0021", "mitarbeiter", "lt", "m-a");
  T.zf2 = await sitzung("AENM-MMMM-0022", "mitarbeiter", "pl", "m-a");
  T.zf3 = await sitzung("AENN-MMMM-0023", "mitarbeiter", "lt", "m-a");
}, 180000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { an = true; process.env.CENTRIC_KI_MODUS = "an"; });
afterEach(() => { an = true; delete process.env.CENTRIC_KI_MODUS; });

describe("H1 Konstante (Sollwert an seit 17.12.2026)", () => {
  it("die Konstante steht im Code auf true; der Weg ist eingehängt (config.aktiv); mit dem Parameter `an` = false (Prüfung) antworten alle drei Wege 404, auch mit Umgebung und Sitzung", async () => {
    expect(modulPlan.AENDERUNGEN_AN).toBe(true);
    expect(modulPlan.config.aktiv()).toBe(true);
    process.env.CENTRIC_KI_MODUS = "an";
    for (const [pfad, methode] of [["/api/planaenderungen/status", "GET"], ["/api/planaenderungen", "POST"], ["/api/planaenderungen/gesehen", "POST"]]) {
      const a = await modulPlan.planaenderungenBehandeln(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: { host: WIRT, origin: `http://${WIRT}`, authorization: `Bearer ${T.lt}`, "content-type": "application/json" },
        ...(methode === "GET" ? {} : { body: JSON.stringify({ zeitraum: ZR }) }) }), false);
      expect(a.status, pfad).toBe(404);
    }
    expect(await speicherSchluessel()).toEqual([]);
  });
  it("der Standard-Handler (Konstante an) bedient den Weg: ohne Sitzung 401, mit Leitung und freigegebenem Betrieb 200 verfügbar; nichts wird geschrieben", async () => {
    const ohne = await modulPlan.default(new Request(`http://${WIRT}/api/planaenderungen/status`, { method: "GET", headers: { host: WIRT } }));
    expect(ohne.status).toBe(401);
    const mit = await modulPlan.default(new Request(`http://${WIRT}/api/planaenderungen/status`, { method: "GET", headers: { host: WIRT, authorization: `Bearer ${T.lt}` } }));
    expect(mit.status).toBe(200);
    expect(await mit.json()).toMatchObject({ verfuegbar: true });
    expect(await speicherSchluessel()).toEqual([]);
  });
  it("jeder Wert außer genau true schaltet nicht ein (Parameter der Prüfungen)", async () => {
    for (const wert of [false, null, "an", "true", 1, 0, {}]) {   // `undefined` greift auf die Konstante zurück (jetzt true): eigener Fall unten
      an = wert;
      for (const t of [T.lt, T.ma, null]) {
        expect((await status(t)).http, `status ${String(wert)}`).toBe(404);
        expect((await liste(t)).http, `liste ${String(wert)}`).toBe(404);
        expect((await gesehen(t)).http, `gesehen ${String(wert)}`).toBe(404);
      }
    }
    expect(await speicherSchluessel()).toEqual([]);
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

describe("H2 Betrieb ohne Freigabe der Funktion", () => {
  it("status: verfuegbar false; Liste und gesehen: 404; nichts wird abgelegt", async () => {
    expect(await status(T.lt_c)).toMatchObject({ http: 200, verfuegbar: false, art: null });
    expect((await liste(T.lt_c)).http).toBe(404);
    expect((await gesehen(T.lt_c)).http).toBe(404);
    expect(await speicherSchluessel()).toEqual([]);
  });
  it("Pause, ausgeschalteter Funktionsschalter, fehlende Frage und unlesbarer Stand sperren den Betrieb", async () => {
    const vorher = (await B.bestandLesen(laden(), "aen2")).bestand.mandanten[0];
    const setze = async (ki) => aendern("aen2", "m-b", (b) => { b.einstellungen = { kiSteuerung: ki }; });
    try {
      for (const ki of [{ ...KI_AN, leitungPause: { aktiv: true, am: AM, nr: 1, vonRolle: "leitung" } },
        { ...KI_AN, funktionen: { F15: { an: false, am: AM } } }, { ...KI_AN, betrieb: { an: false, am: AM } },
        { ...KI_AN, betriebsratFrage: undefined }, { ...KI_AN, betriebsratFrage: { antwort: "ja", am: AM } }, { ...KI_AN, pause: "kaputt" }, "kaputt"]) {
        await setze(ki);
        expect((await status(T.ma_b)).verfuegbar, JSON.stringify(ki)).toBe(false);
        expect((await liste(T.lt_b)).http, JSON.stringify(ki)).toBe(404);
      }
    } finally { await setze(vorher.einstellungen.kiSteuerung); }
    expect((await status(T.ma_b)).verfuegbar).toBe(true);
  });
});

describe("H3 Rollen", () => {
  it("Leitung und Planung: Planungssicht; Beschäftigte: eigene; status nennt die Art", async () => {
    expect(await status(T.lt)).toMatchObject({ http: 200, verfuegbar: true, art: "planung" });
    expect(await status(T.pl)).toMatchObject({ verfuegbar: true, art: "planung" });
    expect(await status(T.ma)).toMatchObject({ verfuegbar: true, art: "eigene" });
    for (const t of [T.lt, T.pl, T.ma]) {
      const r = await liste(t);
      expect(r.http).toBe(200);
      expect(r).toMatchObject({ funktion: "F15", status: "kein_vergleich", ereignisse: [] });
    }
  });
  it("Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Zugang ohne Person: 403 an allen Wegen", async () => {
    for (const [name, t] of [["sv", T.sv], ["br", T.br], ["betr", T.betr], ["kunde", T.kunde], ["demo", T.demo], ["ohnePerson", T.ohnePerson]]) {
      expect((await status(t)).http, `status ${name}`).toBe(403);
      expect((await liste(t)).http, `liste ${name}`).toBe(403);
      expect((await gesehen(t)).http, `gesehen ${name}`).toBe(403);
    }
    expect(await speicherSchluessel()).toEqual([]);
  });
  it("ohne oder mit falscher Sitzung: 401; eine gültige Sitzung bekommt nie 401", async () => {
    for (const t of [null, "", "x", "erfunden-" + "a".repeat(40)]) {
      expect((await status(t)).http).toBe(401);
      expect((await liste(t)).http).toBe(401);
      expect((await gesehen(t)).http).toBe(401);
    }
    for (const t of [T.lt, T.pl, T.ma, T.sv, T.br, T.kunde, T.ohnePerson]) {
      for (const f of [status, liste]) expect((await f(t)).http).not.toBe(401);
    }
    for (const t of [T.sv, T.br, T.kunde, T.ohnePerson]) expect((await gesehen(t)).http).not.toBe(401);
  });
  it("Zugangscode „leitung“ für eine Person, die Beschäftigte ist: wirksam gilt die Person — nur eigene Änderungen", async () => {
    expect(await status(T.falsch)).toMatchObject({ art: "eigene" });
    await gesehen(T.falsch);
    await aendern("aen", "m-a", (b) => { b.abweichungen["ma|2099-03-03"] = "S"; b.abweichungen["ma2|2099-03-03"] = "F"; });
    const r = await liste(T.falsch);
    expect(r.ereignisse.map((e) => e.personId)).toEqual(["ma"]);
    expect(r.text).not.toContain(MARKER.ma2);
    await aendern("aen", "m-a", (b) => { b.abweichungen["ma|2099-03-03"] = "F"; b.abweichungen["ma2|2099-03-03"] = "S"; });
  });
});

describe("H4/H6 Stand ablegen, vergleichen, nur eigene Änderungen", () => {
  it("Planung: gesehen → Änderung → Liste mit allen Änderungen in ihrer Sicht; die Beschäftigte nur ihre; Abwesenheiten nie", async () => {
    expect((await gesehen(T.lt)).http).toBe(200);
    expect((await gesehen(T.ma)).http).toBe(200);
    expect((await gesehen(T.ma2)).http).toBe(200);
    await aendern("aen", "m-a", (b) => {
      b.abweichungen["ma|2099-03-03"] = "S";            // geändert (eigene)
      b.abweichungen["ma|2099-03-10"] = "F";            // neu (eigene)
      b.abweichungen["ma2|2099-03-03"] = "-";           // entfernt (fremde)
      b.abweichungen["pl|2099-03-04"] = "S";            // geändert (fremde)
      b.abwesenheiten.push({ id: "k1", personId: "ma2", von: "2099-03-20", bis: "2099-03-25", art: "krank", grund: "Bandscheibenvorfall", anmerkung: "Diagnose" });
    });
    const planung = await liste(T.lt);
    expect(planung.http).toBe(200);
    expect(planung.zaehler).toEqual({ neu: 1, geaendert: 2, entfernt: 1 });
    expect(planung.ereignisse.map((e) => e.personId).sort()).toEqual(["ma", "ma", "ma2", "pl"]);
    expect(planung.text).not.toMatch(/Bandscheibe|Diagnose|krank|grund/i);
    const eigene = await liste(T.ma);
    expect(eigene.ereignisse.map((e) => [e.personId, e.datum, e.art])).toEqual([["ma", "2099-03-03", "geaendert"], ["ma", "2099-03-10", "neu"]]);
    expect(eigene.zaehler).toEqual({ neu: 1, geaendert: 1, entfernt: 0 });
    for (const m of [MARKER.ma2, MARKER.pl, MARKER.lt, MARKER.sv, MARKER.br, "ma2", "Bandscheibe", "krank"]) expect(eigene.text, m).not.toContain(m);
    const e2 = await liste(T.ma2);
    expect(e2.ereignisse.map((e) => e.personId)).toEqual(["ma2"]);
    expect(e2.text).not.toContain(MARKER.ma);
    /* Die Planerin hat noch keinen eigenen Stand (er liegt je Person): kein Vergleich, nie der Stand der Leitung. */
    expect(await liste(T.pl)).toMatchObject({ http: 200, status: "kein_vergleich" });
  });
  it("die Ablage trägt je Person nur Kennung, Tag und Dienstart — keine Namen, keine Abwesenheit, keine Marker", async () => {
    const schl = await speicherSchluessel();
    expect(schl).toEqual(["aenderungsstand:aen:lt", "aenderungsstand:aen:ma", "aenderungsstand:aen:ma2"].sort());
    const dateien = (await alleDateien(path.join(wurzel))).filter((d) => decodeURIComponent(d.pfad).includes("aenderungsstand"));
    expect(dateien.length).toBe(3);
    for (const d of dateien) {
      for (const m of [...Object.values(MARKER), "Bandscheibe", "krank", "Diagnose", "Betrieb m-a"]) expect(d.text, `${d.pfad} ${m}`).not.toContain(m);
    }
    const ma = dateien.find((d) => /aenderungsstand(%3A|:)aen(%3A|:)ma\.json$/.test(d.pfad));
    const doc = JSON.parse(ma.text).daten;
    expect(doc).toMatchObject({ v: 1, raum: "aen", person: "ma", betrieb: "m-a", art: "eigen" });
    expect(doc.zellen.personen).toEqual(["ma"]);
  });
  it("Eigene Sicht: Entwurfstage (Monat nicht freigegeben) erscheinen für Beschäftigte nie, für die Planung als Entwurf", async () => {
    expect((await gesehen(T.lt_d)).http).toBe(200);
    expect((await gesehen(T.ma_d)).http).toBe(200);
    await aendern("aen4", "m-d", (b) => { b.abweichungen["ma|2099-03-03"] = "S"; b.abweichungen["ma|2099-03-10"] = "F"; });
    const eigene = await liste(T.ma_d);
    expect(eigene).toMatchObject({ status: "ok", ereignisse: [], zaehler: { neu: 0, geaendert: 0, entfernt: 0 } });
    const planung = await liste(T.lt_d);
    expect(planung.ereignisse.length).toBe(2);
    expect(planung.ereignisse.every((e) => e.entwurf === true)).toBe(true);
    /* Mit Freigabe des Monats wird es für die Beschäftigte zur Änderung. */
    await aendern("aen4", "m-d", (b) => { b.freigaben = { "2099-03": true }; });
    const frei = await liste(T.ma_d);
    expect(frei.ereignisse.map((e) => e.datum)).toEqual(["2099-03-03", "2099-03-10"]);
    expect(frei.ereignisse.every((e) => e.entwurf === false)).toBe(true);
  });
});

describe("H5 Mandantentrennung", () => {
  it("dieselben Personenschlüssel in einem anderen Raum sehen den Stand des ersten Raums nicht; Stände liegen je Raum", async () => {
    expect(await speicherSchluessel()).not.toContain("aenderungsstand:aen2:lt");
    expect((await liste(T.lt_b))).toMatchObject({ status: "kein_vergleich" });
    expect((await liste(T.ma_b))).toMatchObject({ status: "kein_vergleich" });
    expect((await gesehen(T.lt_b)).http).toBe(200);
    expect(await speicherSchluessel()).toContain("aenderungsstand:aen2:lt");
    await aendern("aen2", "m-b", (b) => { b.abweichungen["ma|2099-03-03"] = "S"; });
    const b = await liste(T.lt_b);
    expect(b.zaehler.geaendert).toBe(1);
    /* Der erste Raum bleibt unberührt: sein Eintrag und seine Liste ändern sich durch Raum B nicht. */
    const a = await liste(T.lt);
    expect(a.ereignisse.some((e) => e.datum === "2099-03-03" && e.personId === "ma" && e.nach.id === "S" && e.von.id === "F")).toBe(true);
    expect(b.text).not.toContain("Betrieb m-a");
    expect(a.text).not.toContain("Betrieb m-b");
  });
  it("der Rumpf trägt keinen Raum, keine Rolle, keine Person, keinen Betrieb: jedes weitere Feld ist 400", async () => {
    for (const extra of [{ bestand: "aen2" }, { raum: "aen2" }, { rolle: "leitung" }, { person: "lt" }, { betrieb: 1 }, { personId: "ma2" }, { art: "voll" }]) {
      expect((await liste(T.ma, { zeitraum: ZR, ...extra })).http, JSON.stringify(extra)).toBe(400);
      expect((await gesehen(T.ma, { zeitraum: ZR, ...extra })).http, "gesehen " + JSON.stringify(extra)).toBe(400);
    }
    expect((await liste(T.ma, { zeitraum: { ...ZR, personId: "ma2" } })).http).toBe(400);
    expect((await liste(T.ma, { zeitraum: { von: "2099-01-01", bis: "2099-12-31" } })).http).toBe(400);
    expect((await liste(T.ma, { zeitraum: { von: "2099-03-31", bis: "2099-03-01" } })).http).toBe(400);
    for (const rumpf of ["{kaputt", "[]", "null", "5", "{}", JSON.stringify({ zeitraum: "x" })]) expect((await liste(T.ma, rumpf)).http, rumpf).toBe(400);
  });
  it("ein untergeschobener Eintrag (andere Art, anderer Betrieb, anderer Raum, abgelaufen) gilt nicht", async () => {
    await gesehen(T.pl);
    const schluessel = standMod.standSchluessel("aen", "pl");
    const echt = await laden().get(schluessel, { type: "json" });
    expect(echt).toMatchObject({ art: "voll", person: "pl" });
    /* Seit dem „Gesehen“ der Planerin ändert sich genau eine Zelle: pl am 2099-03-04 (vorher S, siehe oben) wird F. */
    await aendern("aen", "m-a", (b) => { b.abweichungen["pl|2099-03-04"] = "F"; });
    const schlecht = [{ ...echt, art: "eigen" }, { ...echt, betrieb: "m-b" }, { ...echt, raum: "aen2" }, { ...echt, person: "lt" },
      { ...echt, am: new Date(Date.now() - 61 * 86400_000).toISOString() }, { ...echt, am: new Date(Date.now() + 5 * 86400_000).toISOString() }, { ...echt, v: 2 }];
    for (const doc of schlecht) {
      await laden().setJSON(schluessel, doc);
      expect(await liste(T.pl), JSON.stringify(doc).slice(0, 80)).toMatchObject({ status: "kein_vergleich" });
    }
    await laden().setJSON(schluessel, echt);
    const mitStand = await liste(T.pl);
    expect(mitStand.status).toBe("ok");
    expect(mitStand.ereignisse.map((e) => [e.personId, e.datum, e.art, e.von && e.von.id, e.nach && e.nach.id])).toEqual([["pl", "2099-03-04", "geaendert", "S", "F"]]);
    expect(mitStand.zaehler).toEqual({ neu: 0, geaendert: 1, entfernt: 0 });
    /* Ein Eintrag der Leitung unter dem Schlüssel einer Beschäftigten (Art voll) wird für sie nie verwendet. */
    const lt = await laden().get(standMod.standSchluessel("aen", "lt"), { type: "json" });
    await laden().setJSON(standMod.standSchluessel("aen", "ma2"), { ...lt, person: "ma2", art: "voll" });
    const e2 = await liste(T.ma2);
    expect(e2).toMatchObject({ status: "kein_vergleich" });
    expect(e2.text).not.toContain(MARKER.pl);
  });
  it("Zeitraum außerhalb des gemerkten Stands: kein Vergleich; ein Teil davon: nur dieser Teil", async () => {
    const r = await liste(T.lt, { zeitraum: { von: "2099-06-01", bis: "2099-06-30" } });
    expect(r).toMatchObject({ status: "kein_vergleich" });
    const teil = await liste(T.lt, { zeitraum: { von: "2099-03-20", bis: "2099-04-10" } });
    expect(teil.vergleichZeitraum).toEqual({ von: "2099-03-20", bis: "2099-03-31" });
  });
});

describe("M3 „Gesehen“ nur für die gezeigte Liste", () => {
  it("die Liste trägt einen Abdruck (32 Hexzeichen); er ist stabil, solange der Plan gleich bleibt, und ändert sich mit dem Plan", async () => {
    const a = await liste(T.ma3), b = await liste(T.ma3);
    expect(a.stand).toMatch(/^[0-9a-f]{32}$/);
    expect(b.stand).toBe(a.stand);
    await aendern("aen", "m-a", (x) => { x.abweichungen["ma3|2099-03-12"] = "F"; });
    const c = await liste(T.ma3);
    expect(c.stand).not.toBe(a.stand);
    /* Der Abdruck der Beschäftigten hängt nur von ihrer eigenen Sicht ab: die Änderung an einer anderen Person ändert ihn nicht. */
    const vorher = (await liste(T.ma4)).stand;
    await aendern("aen", "m-a", (x) => { x.abweichungen["ma|2099-03-13"] = "F"; });
    expect((await liste(T.ma4)).stand).toBe(vorher);
  });
  it("ohne oder mit ungültigem Abdruck: 400; mit falschem: 409 und nichts abgelegt; mit richtigem: 200", async () => {
    const vorher = await speicherSchluessel();
    for (const stand of [undefined, "", "x", "A".repeat(32), "0".repeat(31), "0".repeat(33), 5, null, {}])
      expect((await gesehen(T.ma4, { zeitraum: ZR, ...(stand === undefined ? {} : { stand }) })).http, JSON.stringify(stand)).toBe(400);
    expect(await speicherSchluessel()).toEqual(vorher);
    const falsch = await gesehen(T.ma4, { zeitraum: ZR, stand: "0".repeat(32) });
    expect(falsch.http).toBe(409);
    expect(falsch.text).not.toMatch(/ma4|\bF\b|2099/);
    expect(await speicherSchluessel()).toEqual(vorher);
    expect((await gesehen(T.ma4)).http).toBe(200);
    expect(await speicherSchluessel()).toContain("aenderungsstand:aen:ma4");
  });
  it("ändert sich der Plan zwischen Liste und „Gesehen“: 409, der alte Stand bleibt; erst nach dem Neuladen wird abgelegt", async () => {
    const l = await liste(T.ma4);
    const alt = await laden().get(standMod.standSchluessel("aen", "ma4"), { type: "json" });
    await aendern("aen", "m-a", (x) => { x.abweichungen["ma4|2099-03-14"] = "S"; });
    const r = await gesehen(T.ma4, { zeitraum: ZR, stand: l.stand });
    expect(r.http).toBe(409);
    expect(await laden().get(standMod.standSchluessel("aen", "ma4"), { type: "json" })).toEqual(alt);
    const neu = await liste(T.ma4);
    expect(neu.ereignisse.map((e) => e.datum)).toEqual(["2099-03-14"]);
    expect((await gesehen(T.ma4, { zeitraum: ZR, stand: neu.stand })).http).toBe(200);
    expect((await liste(T.ma4)).ereignisse).toEqual([]);
  });
  it("ein Abdruck einer anderen Person oder eines anderen Raums passt nicht", async () => {
    const lt = await liste(T.lt);
    expect((await gesehen(T.ma4, { zeitraum: ZR, stand: lt.stand })).http).toBe(409);
    const fremd = await liste(T.lt_b);
    expect((await gesehen(T.lt, { zeitraum: ZR, stand: fremd.stand })).http).toBe(409);
  });
  it("„stand“ ist an der Liste kein erlaubtes Feld", async () => {
    expect((await liste(T.ma4, { zeitraum: ZR, stand: "0".repeat(32) })).http).toBe(400);
  });
});

describe("H7 Grenzen", () => {
  it("falsche Methode 405, fehlende Herkunft 403, unbekannter Unterweg 404, zu tiefer Rumpf 400", async () => {
    expect((await anfrage(planaenderungen, "/api/planaenderungen", { methode: "GET", token: T.lt })).http).toBe(405);
    expect((await anfrage(planaenderungen, "/api/planaenderungen/status", { methode: "POST", token: T.lt, rumpf: {} })).http).toBe(405);
    expect((await liste(T.lt, { zeitraum: ZR }, { herkunft: "http://boese.example" })).http).toBe(403);
    expect((await gesehen(T.lt, { zeitraum: ZR }, { herkunft: "http://boese.example" })).http).toBe(403);
    expect((await liste(T.lt, { zeitraum: ZR }, { herkunft: false })).http).toBe(200);   // ohne Origin: kein Browserblatt (herkunftErlaubt)
    expect((await anfrage(planaenderungen, "/api/planaenderungen/anderes", { token: T.lt })).http).toBe(404);
    const tief = "[".repeat(70) + "]".repeat(70);
    const tiefAntwort = await liste(T.lt, tief);
    expect(tiefAntwort.http).toBe(400);
    expect(tiefAntwort.fehler).toMatch(/zu tief verschachtelt/);
    expect((await liste(T.lt, "[".repeat(5000) + "]".repeat(5000))).http).toBe(413);
  });
  it("Häufigkeitsgrenze je Person: danach 429, andere Personen bleiben frei", async () => {
    schutz.GRENZEN.planaenderungen = { versuche: 3, fenster: 60, sperre: 60 };
    try {
      const codes = [];
      for (let i = 0; i < 5; i++) codes.push((await liste(T.ma5)).http);
      expect(codes.slice(0, 3)).toEqual([200, 200, 200]);
      expect(codes.slice(3)).toEqual([429, 429]);
      expect((await liste(T.ma6)).http).toBe(200);
    } finally { schutz.GRENZEN.planaenderungen = { ...grenze, versuche: 100000 }; }
    expect(grenze).toMatchObject({ versuche: 30, fenster: 60 });
  });
  it("Quelltext des Wegs: kein Modell, kein Gateway, kein Netz; die Antwort sagt nichts von KI", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../server/funktionen/planaenderungen.mjs", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/intelligence\/gateway|anbieter|attrappe|fetch\(|node:(http|https|net)|process\.env/i);
    const r = await liste(T.lt);
    expect(r.text).not.toMatch(/\bKI\b|Intelligence|künstlich|Sprachmodell/i);
    expect(r.zusammenfassung).toMatchObject({ verfuegbar: false });
  });
});

describe("H8 Zweiter Faktor (Pflicht an)", () => {
  const PFLICHT = "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT";
  const mitPflicht = async (f) => { process.env[PFLICHT] = "1"; try { return await f(); } finally { delete process.env[PFLICHT]; } };
  it("Leitung oder Planung ohne zweiten Faktor (wirksame Rolle) bekommen 401 mit zweifaktor neu-anmelden, ohne Daten; die Sitzung ist danach beendet", async () => {
    /* Kontrolle: ohne Pflicht gelten dieselben Sitzungen mit der wirksamen Rolle. */
    expect((await status(T.zf1)).art).toBe("planung");
    expect((await liste(T.zf2)).http).toBe(200);
    for (const [name, t, f] of [["status", T.zf1, status], ["liste", T.zf2, liste], ["gesehen", T.zf3, (x) => gesehen(x, { zeitraum: ZR, stand: "a".repeat(32) })]]) {
      const r = await mitPflicht(() => f(t));
      expect(r.http, `${name}: ${r.text}`).toBe(401);
      expect(r.zweifaktor, name).toBe("neu-anmelden");
      expect(r.ereignisse, name).toBeUndefined();
      expect(r.verfuegbar, name).toBeUndefined();
      expect(r.text, name).not.toContain(MARKER.ma);
      /* Beendet, nicht nur abgewiesen: auch ohne Pflicht gilt die Sitzung nicht mehr. */
      expect((await f(t)).http, `${name} danach`).toBe(401);
    }
    expect(await speicherSchluessel()).not.toContain("aenderungsstand:aen:zf");
    /* Beschäftigte sind von der Pflicht nicht betroffen. */
    expect((await mitPflicht(() => liste(T.ma))).http).toBe(200);
  });
});
