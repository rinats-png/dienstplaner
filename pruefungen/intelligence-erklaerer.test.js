/* ==========================================================================
   ERKLÄRER (WP-I22, F1 Plan-Erklärer, F2 Regel-Erklärer) — über die echten Handler und die Karten der Oberfläche

   zeit-ok: keine Uhr in der Prüfung; die Plantage liegen fest im Jahr 2099.

   E1  Konstante ERKLAERER_AN an (seit 17.12.2026, nicht über die Umgebung; nur der Parameter `an` der Prüfungen schaltet sie aus): dann 404 vor Sitzung und Rumpf.
   E2  Betrieb ohne F1/F2: status leer, sonst 404; F1 und F2 schalten einzeln.
   E3  Nur Leitung und Planung (wirksame Rolle); ohne Sitzung 401.
   E4  F1 nennt Herkunft der Planzelle, F2 erklärt einen Befund mit Stand und Vorgabe; nie Abwesenheitsart oder Grund; nichts wird geschrieben.
   E5  Mandantentrennung, strenger Rumpf.
   E6  Kein Modell, kein Netz; die Oberfläche zeigt ohne Freigabe nichts.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { befundErklaeren, erklaeren, ERKLAERER_TEXT } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { BefundErklaerung, ZellenErklaerung, Erklaerung, erklaerungHolen, ERKLAERER_TEXTE } from "../src/ansichten/intelligence/Erklaerer.jsx";

vi.setConfig({ testTimeout: 30000 });
const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T08:00:00.000Z";
const KI_AN = { betrieb: { an: true, am: AM }, funktionen: { F1: { an: true, am: AM }, F2: { an: true, am: AM } }, betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" } };
const TAG = "2099-03-04";
const VORTAG = "2099-03-03";
const ZELLE = { art: "zelle", personId: "x1", datum: TAG };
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
const erklaere = (token, rumpf = ZELLE, extra) => anfrage((r) => modul.erklaererBehandeln(r, an), "/api/erklaerer", { token, rumpf, ...extra });
const status = (token) => anfrage((r) => modul.erklaererBehandeln(r, an), "/api/erklaerer/status", { methode: "GET", token });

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
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-erklaerer-i22-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_MODUS;   // die Umgebung wirkt nicht (Konstante im Code)
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  grenze = { ...schutz.GRENZEN.erklaerer };
  schutz.GRENZEN.erklaerer = { ...grenze, versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  modul = await import("../server/funktionen/erklaerer.mjs");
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

const befund = (personId, art, datum) => ({ art: "befund", befundId: `${art}|${datum}|${personId}`, datum });
const RUHE = befund("k2", "ruhezeit", TAG);
const mitRuhe = (f) => aendern("aus", "m-a", (b) => { b.abweichungen = { ...b.abweichungen, [`k2|${TAG}`]: "F" }; }).then(f)
  .finally(() => aendern("aus", "m-a", (b) => { delete b.abweichungen[`k2|${TAG}`]; }));

describe("E1 Konstante (Sollwert an seit 17.12.2026)", () => {
  it("steht auf true; Weg eingehängt; mit dem Parameter `an` = false (Prüfung) 404, auch mit Umgebung und Sitzung", async () => {
    expect(modul.ERKLAERER_AN).toBe(true);
    expect(modul.config.aktiv()).toBe(true);
    process.env.CENTRIC_KI_MODUS = "an";
    an = false;
    const a = await status(T.lt);
    expect(a.http).toBe(404);
  });
  it("der Standard-Handler (Konstante an) bedient den Weg: ohne Sitzung 401, mit Leitung und freigegebenem Betrieb 200 verfügbar; die Umgebung ändert daran nichts", async () => {
    delete process.env.CENTRIC_KI_MODUS;
    const ohne = await modul.default(new Request(`http://${WIRT}/api/erklaerer/status`, { headers: { host: WIRT } }));
    expect(ohne.status).toBe(401);
    const mit = await modul.default(new Request(`http://${WIRT}/api/erklaerer/status`, { headers: { host: WIRT, authorization: `Bearer ${T.lt}` } }));
    expect(mit.status).toBe(200);
    expect(await mit.json()).toMatchObject({ verfuegbar: true });
  });
  it("jeder Wert außer genau true: 404 (ohne Parameter, undefined, gilt die Konstante)", async () => {
    for (const wert of [false, "true", 1, {}]) {
      an = wert;
      for (const t of [T.lt, null]) { expect((await status(t)).http).toBe(404); expect((await erklaere(t)).http).toBe(404); }
    }
    an = undefined;
    expect((await status(T.lt)).http).toBe(200);
  });
});

describe("E2 Betrieb", () => {
  it("ohne Freigabe: keine Funktion, Erklärung 404", async () => {
    expect(await status(T.lt_c)).toMatchObject({ http: 200, verfuegbar: false, funktionen: [] });
    expect((await erklaere(T.lt_c)).http).toBe(404);
  });
  it("F1 und F2 schalten einzeln; die Pause der Leitung sperrt beide", async () => {
    const vorher = (await B.bestandLesen(laden(), "aus2")).bestand.mandanten[0].einstellungen.kiSteuerung;
    const setze = (ki) => aendern("aus2", "m-b", (b) => { b.einstellungen = { ...b.einstellungen, kiSteuerung: ki }; });
    try {
      await setze({ ...KI_AN, funktionen: { F2: { an: true, am: AM } } });
      expect((await status(T.lt_b)).funktionen).toEqual(["F2"]);
      expect((await erklaere(T.lt_b)).http).toBe(404);
      await setze({ ...KI_AN, leitungPause: { aktiv: true, am: AM, nr: 1, vonRolle: "leitung" } });
      expect((await status(T.lt_b)).funktionen).toEqual([]);
    } finally { await setze(vorher); }
  });
});

describe("E3 Rollen", () => {
  it("Leitung und Planung ja; alle anderen 403 ohne Inhalt; ohne Sitzung 401", async () => {
    for (const t of [T.lt, T.pl]) expect((await erklaere(t)).http).toBe(200);
    for (const [name, t] of [["ma", T.ma], ["sv", T.sv], ["br", T.br], ["betr", T.betr], ["kunde", T.kunde], ["demo", T.demo], ["ohnePerson", T.ohnePerson], ["falsch", T.falsch]]) {
      expect((await status(t)).http, name).toBe(403);
      const r = await erklaere(t);
      expect(r.http, name).toBe(403);
      expect(r.text, name).not.toContain("Frueh");
    }
    expect((await erklaere(null)).http).toBe(401);
  });
});

describe("E4 Inhalt", () => {
  it("F1: ausdrücklich eingetragener Dienst, Schichtfolge frei, Abwesenheit ohne Art und Grund; nichts geschrieben", async () => {
    const vorher = await stand();
    const r = await erklaere(T.lt);
    expect(r).toMatchObject({ http: 200, funktion: "F1", quelle: "berechnet", zusammenfassung: { verfuegbar: false } });
    expect(r.saetze[0]).toBe("Der Dienst Frueh (06:00–14:00) wurde im Plan ausdrücklich eingetragen. Nach der Schichtfolge wäre der Tag frei.");
    const frei = await erklaere(T.lt, { art: "zelle", personId: "k1", datum: TAG });
    expect(frei.saetze[0]).toBe("Nach der Schichtfolge ist der Tag frei, und es wurde nichts anderes eingetragen.");
    const abw = await erklaere(T.lt, { art: "zelle", personId: "k3", datum: TAG });
    expect(abw.saetze[0]).toContain("Abwesenheit eingetragen");
    for (const wort of ["krank", "Krank", "Grippe", "J11"]) expect(abw.text).not.toContain(wort);
    expect(await stand()).toBe(vorher);
  });
  it("F2: Ruhezeit mit Stand und Vorgabe; unbekannter Befund 404; Befunde stehen auch an der Planzelle", async () => {
    await mitRuhe(async () => {
      const r = await erklaere(T.pl, RUHE);
      expect(r).toMatchObject({ http: 200, funktion: "F2" });
      expect(r.befunde).toHaveLength(1);
      expect(r.befunde[0]).toMatchObject({ art: "ruhezeit", stufe: "kritisch", soll: "Verlangt sind mindestens 11 Stunden." });
      expect(r.befunde[0].ist).toContain("8");
      const z = await erklaere(T.pl, { art: "zelle", personId: "k2", datum: TAG });
      expect(z.befunde.map((b) => b.art)).toContain("ruhezeit");
    });
    expect((await erklaere(T.pl, RUHE)).http).toBe(404);
  });
  it("jede Antwort trägt den Hinweis „rechtlich nicht geprüft“ (der Befundwortlaut nennt teils Vorschriften), auch ohne Befund (I4)", async () => {
    expect(ERKLAERER_TEXT).toMatch(/[Rr]echtlich nicht geprüft/);
    const zelle = await erklaere(T.lt);
    expect(zelle.zusammenfassung.text).toMatch(/[Rr]echtlich nicht geprüft/);
    await mitRuhe(async () => {
      const r = await erklaere(T.pl, RUHE);
      expect(r.zusammenfassung.text).toMatch(/[Rr]echtlich nicht geprüft/);
      expect(renderToStaticMarkup(h(Erklaerung, { ergebnis: r }))).toMatch(/[Rr]echtlich nicht geprüft/);
    });
  });
  it("Schutz-, Einschränkungs- und Abwesenheitsbefunde übernehmen nie den Wortlaut", () => {
    for (const art of ["schutz", "einschraenkung", "vorsorge", "abwesend", "ueberlappung", "nachweis", "sperre", "entgelt", "neu-und-unbekannt"]) {
      const a = befundErklaeren({ einstellungen: {} }, { art, schwere: "warn", datum: TAG, text: "GEHEIM schwanger", titel: "GEHEIM" });
      expect(JSON.stringify(a), art).not.toMatch(/GEHEIM|schwanger/);
      expect(a.was && a.naechsterSchritt).toBeTruthy();
    }
    expect(typeof pruefen).toBe("function");
  });
});

describe("E5 Mandant und Rumpf", () => {
  it("eine fremde Person ist nicht vorhanden; fremde Namen erscheinen nie", async () => {
    expect((await erklaere(T.lt, { art: "zelle", personId: "zz", datum: TAG })).http).toBe(404);
    expect((await erklaere(T.lt)).text).not.toContain("Fremd");
  });
  it("jedes weitere Feld, kaputte Werte: 400; fremde Einheit: 404", async () => {
    for (const r of [{ ...ZELLE, bestand: "aus2" }, { ...ZELLE, rolle: "leitung" }, { ...ZELLE, datum: "2099-02-30" }, { art: "x", datum: TAG },
      { art: "befund", datum: TAG }, { art: "zelle", datum: TAG }, "kaputt", []]) expect((await erklaere(T.lt, r)).http, JSON.stringify(r)).toBe(400);
    expect((await erklaere(T.lt, { ...RUHE, einheit: "nicht-da" })).http).toBe(404);
    expect((await erklaere(T.lt, ZELLE, { herkunft: "http://fremd.example" })).http).toBe(403);
  });
});

describe("E6 ohne Modell; Oberfläche", () => {
  it("Kern und Weg rufen kein Gateway, kein Netz, keine Umgebung", async () => {
    for (const f of ["../server/lib/intelligence/funktionen/erklaerer.mjs", "../server/funktionen/erklaerer.mjs"]) {
      const q = (await readFile(new URL(f, import.meta.url), "utf8")).replace(/\/\*[\s\S]*?\*\//g, "");
      expect(q).not.toMatch(/from\s+["'][^"']*gateway|fetch\s*\(|process\.env|setJSON|bestandSchreiben/);
    }
  });
  it("ohne Freigabe oder mit anderer Rolle wird nichts gerendert", () => {
    expect(renderToStaticMarkup(h(BefundErklaerung, { frei: false, befund: { id: "a", titel: "t", datum: TAG } }))).toBe("");
    for (const rolle of ["leitung", "mitarbeiter", "betriebsrat"])
      expect(renderToStaticMarkup(h(ZellenErklaerung, { rolle, personen: [], datum: TAG }))).toBe("");
    expect(renderToStaticMarkup(h(BefundErklaerung, { frei: true, befund: { id: "a", titel: "Ruhezeit", datum: TAG } }))).toContain(ERKLAERER_TEXTE.befund);
  });
  it("Antwort wird als Text gezeigt; Fehler ergeben einen Satz", async () => {
    const html = renderToStaticMarkup(h(Erklaerung, { ergebnis: { saetze: ["<b>x</b>"], befunde: [{ stufe: "Warnung", was: "W", soll: "S", naechsterSchritt: "N" }] } }));
    expect(html).toContain("&lt;b&gt;");
    expect(html).toContain("Vorgabe: S");
    expect((await erklaerungHolen({}, async () => ({ status: 429 }))).meldung).toBe(ERKLAERER_TEXTE.zuViele);
    expect((await erklaerungHolen({}, async () => { throw new Error("x"); })).meldung).toBe(ERKLAERER_TEXTE.fehler);
  });
});

describe("Begründung einer Unterschreitung", () => {
  it("der frei eingegebene Grund erscheint nicht in der Erklärung", async () => {
    const q = (await import("node:fs")).readFileSync(new URL("../server/lib/intelligence/funktionen/erklaerer.mjs", import.meta.url), "utf8");
    const muster = q.match(/b\.text\.replace\((\/.*\/), "([^"]*)"\)/);
    expect(muster).toBeTruthy();
    const re = new RegExp(muster[1].slice(1, -1));
    expect("2 von 3 — begründet: Frau Muster krank".replace(re, muster[2])).toBe("2 von 3 — Unterschreitung begründet (Wortlaut in der Prüfung)");
    expect("2 von 3 — es fehlen 1".replace(re, muster[2])).toBe("2 von 3 — es fehlen 1");
  });

  it("fremde Sitzungen (demo, nurSicherung, intelligence, platzhalter, support) rufen den KI-Dispatcher nicht auf", async () => {
    const ausfuehren = vi.fn(async () => ({ ok: true, modus: "gemini_gateway", ergebnis: { status: "fertig", ergebnis: { text: "Entwurf" }, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false } } }));
    const dispatcher = { status: () => ({ bereit: true }), ausfuehren };
    const m = {
      id: "m1",
      personen: [{ id: "x1", vorname: "Anna", nachname: "Beispiel", rolle: "mitarbeiter", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
      einheiten: [{ id: "e1", name: "Station A" }],
      abwesenheiten: [],
      abweichungen: { "x1|2026-11-04": "F" },
      einspruenge: [],
      qualifikationen: [],
      einstellungen: {},
    };
    for (const flag of ["demo", "nurSicherung", "intelligence", "platzhalter", "support"]) {
      const r = await erklaeren({
        sitzung: { rolle: "leitung", person: "x1", bestand: "r1", [flag]: true },
        anfrage: { art: "zelle", personId: "x1", datum: "2026-11-04" },
        heute: "2026-11-02",
        ladeBestand: async () => ({ mandanten: [m] }),
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F1"],
        dispatcher,
      });
      expect(r.zusammenfassung.verfuegbar, flag).toBe(false);
    }
    expect(ausfuehren).not.toHaveBeenCalled();
  });
});
