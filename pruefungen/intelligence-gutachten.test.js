/* ==========================================================================
   PLAN-GUTACHTEN (WP-I34, F18; Erklärtext F13) — über den echten Handler und die Karte der Oberfläche

   zeit-ok: keine Uhr in der Prüfung; die Plantage liegen fest im Jahr 2099.

   G1  Konstanten GUTACHTEN_AN und PLANERTEXT_AN aus (Vorgabe): 404 vor Sitzung und Rumpf.
   G2  Betrieb ohne F18: nicht vorhanden. Nur Leitung und Planung (wirksame Rolle).
   G3  Nur Zählwerte und Tage: kein Name, keine Kennung, keine Abwesenheit, keine Begründung; nichts wird geschrieben.
   G4  Mandantentrennung, strenger Rumpf, kein Modell, kein Netz.
   G5  F13: Sätze nur aus Zählwerten des Berichts.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GUTACHTEN_HINWEIS, GUTACHTEN_TAGE_MAX, gutachtenText, verbesserungText } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { PLANERTEXT_AN, vorschlagText } from "../server/lib/planer-erklaerung.mjs";
import { PlanGutachten, GutachtenText, gutachtenHolen, verbesserungHolen, GUTACHTEN_UI } from "../src/ansichten/intelligence/Gutachten.jsx";

vi.setConfig({ testTimeout: 30000 });
const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F18: { an: true, am: AM } }, planerSchalter: { an: true, am: AM }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const TAG = "2099-03-04";
const VORTAG = "2099-03-03";
const YM = { ym: "2099-03" };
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
const gutachten = (token, rumpf = YM, extra) => anfrage((r) => modul.gutachtenBehandeln(r, an), "/api/gutachten", { token, rumpf, ...extra });
const status = (token) => anfrage((r) => modul.gutachtenBehandeln(r, an), "/api/gutachten/status", { methode: "GET", token });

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
const DIENSTE = [{ id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
  { id: "S", kurz: "S", name: "Spaet", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }];
const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  dienstarten: DIENSTE.map((d) => ({ ...d, mindest: { ...d.mindest } })), qualifikationen: [],
  personen: [P("lt", "leitung"), P("pl", "planer"), P("pl3", "planer"), P("pl4", "planer"), P("sv", "subplaner"), P("br", "betriebsrat"), P("ku", "kunde"), P("ma"), P("x1"), P("k1"), P("k2"), P("k3"), P("k4")],
  abweichungen: { [`x1|${TAG}`]: "F", [`k2|${VORTAG}`]: "S" },
  abwesenheiten: [{ id: "ab1", personId: "k3", von: TAG, bis: "2099-03-05", art: "krank", grund: "Grippe", anmerkung: "Diagnose J11" }],
  krankmeldungen: [{ id: "km1", personId: "k4", von: TAG, bis: TAG, status: "eingegangen", verlauf: [], notiz: "Magen-Darm" }],
  nachrichten: [], notrufe: [], anfragen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, kiSteuerung: KI_AN, planFreigabePflicht: true }, ...extra });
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
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-gutachten-i34-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;   // die Umgebung wirkt nicht (Konstante im Code)
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.gutachten };
  schutz.GRENZEN.gutachten = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/gutachten.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await schreiben("aus", betrieb("m-a"));
  await schreiben("aus2", fremd("m-b"));
  await schreiben("aus3", betrieb("m-c", { einstellungen: { ruhezeit: 11, maxFolge: 6 } }));   // F1/F2 nicht freigegeben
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
}, 180000);
afterAll(async () => { await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen(); await rm(wurzel, { recursive: true, force: true }); });
beforeEach(() => { an = true; });
afterEach(() => { an = true; delete process.env.CENTRIC_KI_MODUS; });

describe("G1 Konstante aus", () => {
  it("steht auf false; Standard-Handler 404 trotz Sitzung; jeder Wert außer true: 404", async () => {
    expect([modul.GUTACHTEN_AN, modul.config.aktiv(), PLANERTEXT_AN]).toEqual([false, false, false]);
    const a = await modul.default(new Request(`http://${WIRT}/api/gutachten/status`, { headers: { host: WIRT, authorization: `Bearer ${T.lt}` } }));
    expect(a.status).toBe(404);
    for (const wert of [undefined, false, "true", 1]) {
      const r = await modul.gutachtenBehandeln(new Request(`http://${WIRT}/api/gutachten/status`, { headers: { host: WIRT } }), wert ?? false);
      expect(r.status).toBe(404);
    }
  });
});

describe("G2 Betrieb und Rollen", () => {
  it("ohne F18: nicht verfügbar und 404", async () => {
    expect((await status(T.lt_c)).verfuegbar).toBe(false);
    expect((await gutachten(T.lt_c)).http).toBe(404);
  });
  it("Leitung und Planung ja; alle anderen 403; ohne Sitzung 401", async () => {
    for (const t of [T.lt, T.pl]) expect((await gutachten(t)).http).toBe(200);
    for (const k of ["sv", "br", "ma", "betr", "falsch", "kunde", "ohnePerson", "demo"]) {
      const r = await gutachten(T[k]);
      expect([k, r.http, r.konflikte]).toEqual([k, 403, undefined]);
    }
    expect((await gutachten(undefined)).http).toBe(401);
  });
});

describe("G3 Inhalt", () => {
  it("Konflikte nach Stufe mit Tagen, ohne Namen, Kennungen, Abwesenheiten oder Begründung; nichts geschrieben", async () => {
    await aendern("aus", "m-a", (b) => { b.abweichungen = { ...b.abweichungen, [`k2|${TAG}`]: "F", [`k3|${TAG}`]: "F" }; });
    const vorher = await stand();
    const r = await gutachten(T.lt);
    expect(r.http, r.text).toBe(200);
    expect(r.konflikte.map((k) => k.art)).toContain("ruhezeit");
    expect(r.konflikte.map((k) => k.art)).toContain("weitere");   // Dienst trotz Abwesenheit: ohne Art
    const stufen = r.konflikte.map((k) => ["kritisch", "Warnung", "Hinweis"].indexOf(k.stufe));
    expect(stufen).toEqual([...stufen].sort((a, b) => a - b));
    for (const k of r.konflikte) {
      expect(k.tage.length).toBeLessThanOrEqual(GUTACHTEN_TAGE_MAX);
      expect(Object.keys(k).sort()).toEqual(["anzahl", "art", "naechsterSchritt", "stufe", "tage", "thema", "weitereTage"]);
    }
    expect(r.eng.join(" ")).toMatch(/weniger Personen eingeteilt/);
    expect(r.hinweis).toBe(GUTACHTEN_HINWEIS);
    for (const m of [...Object.values(MARKE), "Grippe", "J11", "Magen", "krank", "abwesend", "rechtssicher"]) expect(r.text).not.toContain(m);
    expect(await stand()).toBe(vorher);
    await aendern("aus", "m-a", (b) => { delete b.abweichungen[`k2|${TAG}`]; delete b.abweichungen[`k3|${TAG}`]; });
  });
  it("Belastbarkeitsprobe: Dienst und Tage ohne Ersatz; mit freier Person gedeckt; ohne Aufwand nie als gedeckt", async () => {
    const r = await gutachten(T.lt);
    const frueh = () => r.probe.dienste.find((d) => d.dienst === "Frueh");
    expect([r.probe.geprueft, r.probe.nichtGeprueft, frueh()]).toEqual([2, 0, undefined]);   // Spät am Vortag, Früh am Tag: Ersatz ist frei
    const eng = { id: "m", dienstarten: DIENSTE, personen: [P("x1")], abweichungen: { [`x1|${TAG}`]: "F" }, abwesenheiten: [],
      einspruenge: [], qualifikationen: [], einheiten: [{ id: "e1", name: "Station" }], einstellungen: { ruhezeit: 11 } };
    const o = gutachtenText(eng, "2099-03");
    expect(o.probe.dienste).toEqual([{ dienst: "Frueh", anzahlTage: 1, tage: [TAG], weitereTage: 0 }]);
    expect(o.eng.join(" ")).toMatch(/„Frueh“: An 1 Tag .*weder/);
    const knapp = gutachtenText({ ...eng }, "2099-03", 0);
    expect([knapp.probe.geprueft, knapp.probe.nichtGeprueft, knapp.probe.dienste]).toEqual([0, 1, []]);
    expect(knapp.eng.join(" ")).toMatch(/unvollständig/);
    expect(knapp.gut.join(" ")).not.toMatch(/Ausfall/);
  });
  it("Verbessern im Gutachten: Zählauftrag im Planer-Faden, nur Zahlen, nichts geschrieben", async () => {
    await aendern("aus", "m-a", (b) => { b.abweichungen = { ...b.abweichungen, [`k2|${TAG}`]: "F" }; });
    const vorher = await stand();
    let r = await gutachten(T.lt);
    /* Läuft noch ein früherer Zählauftrag, fehlt die Zahl (volle Warteschlange): unter Last kurz erneut fragen. */
    for (let i = 0; i < 6 && !r.verbesserung; i++) { await new Promise((f) => setTimeout(f, 1500)); r = await gutachten(T.lt); }
    expect(r.verbesserung && r.verbesserung.auftragId, r.text).toMatch(/^pa-/);
    const e = await verbesserungHolen(r.verbesserung.auftragId, { warte: () => new Promise((f) => setTimeout(f, 50)),
      abfragen: async (id) => { const a = await anfrage(daten, `/api/planer-auftrag/${id}`, { methode: "GET", token: T.lt }); return { status: a.http, daten: a }; } });
    expect(e, "Auftrag nicht fertig").not.toBeNull();
    expect(e.befunde).toBe(r.konflikte.reduce((n, k) => n + k.anzahl, 0));
    expect(e.geloest + e.offen).toBe(e.befunde);
    expect(e.aenderungen).toBeGreaterThan(0);
    expect(e.saetze.join(" ").includes("alle Konflikte gelöst")).toBe(e.offen === 0 && e.neu === 0);
    for (const m of Object.values(MARKE)) expect(JSON.stringify(e)).not.toContain(m);
    expect(await stand()).toBe(vorher);
    await aendern("aus", "m-a", (b) => { delete b.abweichungen[`k2|${TAG}`]; });
  }, 40_000);
  it("„alle gelöst“ nur nachgerechnet; bleibt etwas offen, wird es genannt", () => {
    const m = { id: "m", dienstarten: DIENSTE.map((d) => ({ ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } })), personen: [P("x1"), P("k1")],
      abweichungen: { [`x1|${VORTAG}`]: "S", [`x1|${TAG}`]: "F" }, abwesenheiten: [], einspruenge: [], qualifikationen: [], einheiten: [{ id: "e1", name: "Station" }],
      einstellungen: { ruhezeit: 11 } };
    const lauf = (aenderungen) => verbesserungText(m, "2099-03", { aenderungen, ungeprueft: 0, konflikteAbgeschnitten: 0, aufwand: { ausgeschoepft: false } });
    const ohne = lauf([]);
    expect([ohne.geloest, ohne.offen]).toEqual([0, ohne.befunde]);
    expect(ohne.saetze.join(" ")).not.toMatch(/alle Konflikte/);
    const mit = lauf([{ typ: "ersetzen", datum: TAG, dienstId: "F", vonPersonId: "x1", nachPersonId: "k1" }]);
    expect(mit.geloest).toBeGreaterThan(0);
    expect(mit.saetze.join(" ").includes("alle Konflikte gelöst")).toBe(mit.offen === 0 && mit.neu === 0);
    expect(m.abweichungen[`x1|${TAG}`]).toBe("F");
  });
  it("Tage sind mit Sprungziel Knöpfe, ohne Text", () => {
    const ergebnis = { gut: [], eng: [], empfehlung: "E", hinweis: "H", konflikte: [{ stufe: "Warnung", art: "ruhezeit", anzahl: 1, thema: "T.", tage: [TAG], weitereTage: 0, naechsterSchritt: "S." }] };
    expect(renderToStaticMarkup(h(GutachtenText, { ergebnis, oeffneTag: () => {} }))).toMatch(/<button[^>]*>[^<]*März 2099/);
    expect(renderToStaticMarkup(h(GutachtenText, { ergebnis }))).not.toContain("<button");
  });
  it("leerer Monat: nichts zu begutachten, keine Stärken behauptet", async () => {
    const r = await gutachten(T.lt, { ym: "2099-07" });
    expect([r.http, r.leer, r.gut, r.konflikte]).toEqual([200, true, [], []]);
  });
});

describe("G4 Mandant, Rumpf, ohne Modell", () => {
  it("der fremde Betrieb liefert sein eigenes Gutachten; Felder wie bestand oder betrieb: 400", async () => {
    const r = await gutachten(T.lt_b);
    expect(r.http).toBe(200);
    expect(r.text).not.toMatch(/Fremd|Zeta/);
    for (const rumpf of [{}, { ym: "2099-13" }, { ym: "2099-03", betrieb: 1 }, { ym: "2099-03", bestand: "aus2" }, "[]", "x"]) {
      expect((await gutachten(T.lt, rumpf)).http, JSON.stringify(rumpf)).toBe(400);
    }
  });
  it("Kern und Weg rufen kein Gateway, kein Netz, keine Umgebung, schreiben nichts in den Bestand", async () => {
    for (const d of ["server/lib/intelligence/funktionen/gutachten.mjs", "server/funktionen/gutachten.mjs", "server/lib/planer-erklaerung.mjs"]) {
      const q = await readFile(path.resolve(d), "utf8");
      expect(q, d).not.toMatch(/from "[^"]*gateway|fetch\(|process\.env|bestandSchreiben/);
    }
  });
});

describe("G5 F13 Erklärtext und Oberfläche", () => {
  it("Sätze nur aus Zählwerten; ohne Bericht keine", () => {
    expect(vorschlagText(null)).toEqual([]);
    const s = vorschlagText({ zusammenfassung: { eigeneEinteilungen: 3, stellen: { gesamt: 30, voll: 28 }, konflikte: { gesamt: 2 } },
      kategorien: [{ kategorie: "gesetz", status: "erfuellt", umfang: "vorschlag" }, { kategorie: "besetzung", status: "offen" }, { kategorie: "fremd", status: "offen" }] });
    expect(s).toContain("Mit dem Vorschlag sind 28 von 30 Stellen voll besetzt.");
    expect(s).toContain("Gesetzliche Regeln: erfüllt (geprüft nur in den vorgeschlagenen Einteilungen).");
    expect(s.join(" ")).not.toMatch(/fremd|rechtssicher/);
  });
  it("ohne Freigabe oder mit anderer Rolle wird nichts gerendert; Antwort als Text; Fehler als Satz", async () => {
    for (const rolle of ["leitung", "mitarbeiter"]) expect(renderToStaticMarkup(h(PlanGutachten, { ym: "2099-03", sitz: { person: { rolle } } }))).toBe("");
    const r = await gutachtenHolen("2099-03", async () => ({ status: 200, daten: { gut: ["<b>x</b>"], eng: [], empfehlung: "E", hinweis: "H",
      konflikte: [{ stufe: "Warnung", art: "ruhezeit", anzahl: 1, thema: "T.", tage: [TAG], weitereTage: 0, naechsterSchritt: "S." }] } }));
    const html = renderToStaticMarkup(h(GutachtenText, { ergebnis: r.ergebnis }));
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("März 2099");
    expect((await gutachtenHolen("2099-03", async () => ({ status: 500, daten: {} }))).meldung).toBe(GUTACHTEN_UI.fehler);
  });
});
