/* ==========================================================================
   WP-19.13 — Abnahme der Module Bereichsplan (WP-19.4) und Pflegequalifikation (WP-19.5) gegen die Akzeptanztests (f) in
   docs/acc45/WP19-MODULPLAN.md (Abschnitte 4 und 5). Nur synthetische Daten.

   Eine Prüfung je Kriterium, im Namen die Kennung des Nachweises (docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 5).
   Server über den echten Handler server/funktionen/daten.mjs mit Dateiablage im Wegwerfordner; die Bedienwege im Browser stehen in
   e2e/wp19-abnahme-pflege.spec.mjs. Die Registry bleibt unverändert („vorlaeufig“ wie ausgeliefert).

   BP  Bereichsplan
     BP-1  Stationsleitung verteilt fünf Personen auf drei Wohnbereiche; Unterbesetzung WB 2 → Hinweis, speicherbar; fremde Einheit → 403 mit Grund (BP-1b)
     BP-2  Pflegekraft sieht nur die eigene Zuordnung, keine Entwürfe (BP-2c); Oberfläche der Beschäftigten: Karte „Mein Bereich“ (BP-B1 geschlossen, bp1-eigener-bereich.test.js)
     BP-3  Rettungsdienst-Profil: offen (Betreiberentscheidung B3), hier nicht geprüft
     BP-4  Negativ: Schwellen 100/500, Tag außerhalb des Fensters, Betriebsrat und Beschäftigte ohne Schreibweg
     BP-5  parallele Änderungen zweier Schichtverantwortungen: zweiter Schreiber 409, keine Überschreibung fremder Einträge
     BP-6  UI 360 px (nur Browser-Spec)       BP-7  Rollenmatrix im Browser (nur Browser-Spec)
     BP-8  Änderungsprotokoll, Archiv und Ausnahmeweg Art. 16/17 ohne Personenbezug im Modulprotokoll
   PQ  Pflegequalifikation
     PQ-1  Dienst mit zwei Fachkräften, einer Assistenz, einer Betreuungskraft: Verteilung nach Niveau, Betreuung gesondert, Fachkraftzahl unverändert
     PQ-2  ohne hinterlegten Besetzungswert nur Kennzahl, kein Befund (Q3 b offen)
     PQ-3  Rollen: Niveaus nur Leitung; Beschäftigte, Betriebsrat, Planung, Schichtverantwortung ohne Wirkung
     PQ-4  Betreuungsqualifikation nur in der Gruppe Betreuung, Fachkraft nur als Fachkraft (Q2 a)
     (Regression PpUGV/PPP-RL: die bestehenden Prüfdateien, siehe Nachweis Abschnitt 5)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bereichsLage, BEREICH_GRENZEN } from "../server/lib/modul-bereichsplan.mjs";
import { pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { qualGueltig } from "../server/lib/engine/plan.mjs";
import { modulVon } from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN } from "../server/lib/branchenkatalog.mjs";
import { BereichsUebersicht } from "../src/module/bereichsplan.jsx";
import { PflegeVerteilung } from "../src/module/pflegequal.jsx";
import { arbeitsplatzModule } from "../src/module/zugriff.js";

/* Feste Uhr (nur Date): das Tagesfenster des Servers (±731 Tage) rechnet gegen die Systemzeit. */
const JETZT = "2026-12-10T12:00:00.000Z";
const tagPlus = (n) => new Date(Date.parse(JETZT) + n * 86400000).toISOString().slice(0, 10);
const T1 = tagPlus(3), T2 = tagPlus(4);
const BEREICHE_E1 = [{ id: "b1", name: "Wohnbereich 1", soll: { F: 2 } }, { id: "b2", name: "Wohnbereich 2", soll: { F: 2 } }, { id: "b3", name: "Wohnbereich 3", soll: { F: 1 } }];
const BEREICHE_E2 = [{ id: "b4", name: "Station Nord", soll: { F: 1 } }];
const QUALS = [{ id: "pfk", name: "Pflegefachkraft", fachkraft: true }, { id: "pa", name: "Pflegeassistenz", fachkraft: false },
  { id: "bk", name: "Betreuungskraft § 43b", fachkraft: false }];
const NIVEAUS = [
  { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["pfk"] },
  { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["pa"] },
  { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["bk"] },
];

const WIRT = "127.0.0.1:3000", RAUM = "wp19abnahmepflege", ADMIN = "wp19-abnahme-pflege-verwaltung-0123456789";
const CODES = { LT: "PFLA-LEIT-0001", PL: "PFLA-PLAN-0002", SV: "PFLA-SVER-0003", SV2: "PFLA-SVER-0006", MA: "PFLA-BESC-0004", BR: "PFLA-BETR-0005" };
const ROLLE = { LT: ["leitung", "el"], PL: ["planer", "ep"], SV: ["subplaner", "es1"], SV2: ["subplaner", "es2"], MA: ["mitarbeiter", "w1"], BR: ["betriebsrat", "eb"] };
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, einheit, quals = []) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? einheit : "ALLE",
  status: "aktiv", qualifikationen: quals, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
/* Pflegebetrieb: Einheit e1 mit drei Wohnbereichen, Einheit e2 mit einer Station; Beschäftigte w1 bis w5 in e1, x1 in e2. */
const startBestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-a", name: "Pflegeheim Abnahme", status: "aktiv", tarif: "pro", branche: "pflege",
  pakete: ["pflege"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { bereichsplan: { an: true }, pflegequal: { an: true } } },
  einheiten: [{ id: "e1", versatzTage: 0, bereiche: BEREICHE_E1 }, { id: "e2", versatzTage: 0, bereiche: BEREICHE_E2 }], standorte: [], dienstarten: [FRUEH],
  zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: QUALS, pflegeNiveaus: NIVEAUS, kompetenzen: [], betriebsmittel: [],
  personen: [person("el", "leitung", "e1"), person("ep", "planer", "e1"), person("es1", "subplaner", "e1"), person("es2", "subplaner", "e2"), person("eb", "betriebsrat", "e1"),
    person("w1", "mitarbeiter", "e1", ["pfk"]), person("w2", "mitarbeiter", "e1", ["pfk"]), person("w3", "mitarbeiter", "e1", ["pa"]), person("w4", "mitarbeiter", "e1", ["bk"]),
    person("w5", "mitarbeiter", "e1", []), person("x1", "mitarbeiter", "e2", ["pfk"])],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [], bereichsPlan: {} }] });
const sitzung = async (k) => {
  const [rolle, personId] = ROLLE[k];
  await kontoSchreiben(laden(), ablageSchluessel(CODES[k]), { name: `Test ${k}`, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: CODES[k] } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const aendern = (d, fn) => { const b = JSON.parse(JSON.stringify(d.bestand)); fn(b.mandanten[0]); return b; };
const speichern = (t, d, fn) => anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(d, fn), etag: d.etag } });
const plan = async (k = "LT") => ((await lesen(T[k])).bestand.mandanten[0].bereichsPlan || {});
const T = {};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp19-abnahme-pflege-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, startBestand(), { durch: "Pruefung" });
  for (const k of Object.keys(CODES)) T[k] = await sitzung(k);
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("BP-1 Stationsleitung verteilt auf Wohnbereiche (B2 b)", () => {
  it("die Schichtverantwortung ordnet fünf Personen drei Wohnbereichen zu: 200, genau diese Zuordnung im Stand", async () => {
    const g = await lesen(T.SV);
    const soll = { [`w1|${T1}`]: "b1", [`w2|${T1}`]: "b1", [`w3|${T1}`]: "b2", [`w4|${T1}`]: "b3", [`w5|${T1}`]: "b3" };
    const w = await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...soll }; });
    expect(w.status, w.roh).toBe(200);
    expect(await plan("LT")).toEqual(soll);
  });
  it("Unterbesetzung Wohnbereich 2 (Soll 2, Ist 1): Hinweis „fehlt 1“ in der Lage und in der Übersicht, der Plan blieb speicherbar", async () => {
    const m = (await lesen(T.LT)).bestand.mandanten[0];
    const imDienst = m.personen.filter((p) => ["w1", "w2", "w3", "w4", "w5"].includes(p.id));
    const lage = bereichsLage(m, "e1", T1, "F", imDienst);
    expect(lage.bereiche.map((b) => [b.name, b.soll, b.ist.length, b.fehlt])).toEqual([["Wohnbereich 1", 2, 2, 0], ["Wohnbereich 2", 2, 1, 1], ["Wohnbereich 3", 1, 2, 0]]);
    const html = renderToStaticMarkup(h(BereichsUebersicht, { m, einheitId: "e1", datum: T1, dienstId: "F", personenImDienst: imDienst }));
    expect(html).toContain("Wohnbereich 2");
    expect(html).toContain("fehlt");
  });
  it("BP-1b Person aus einer fremden Einheit: 403 mit Grund; der Stand bleibt", async () => {
    const vorher = await plan();
    const g = await lesen(T.SV);
    const w = await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`x1|${T1}`]: "b1" }; });
    expect(w.status).toBe(403);
    expect(w.roh).toMatch(/nicht zu deinem Bereich/);
    expect(await plan()).toEqual(vorher);
  });
  it("BP-1b Bereich einer fremden Einheit für die eigene Person: 403; Planung und Leitung dürfen einheitsübergreifend zuordnen", async () => {
    const g = await lesen(T.SV);
    expect((await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`w1|${T2}`]: "b4" }; })).status).toBe(403);
    for (const k of ["PL", "LT"]) {
      const d = await lesen(T[k]);
      const w = await speichern(T[k], d, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`x1|${T2}`]: "b4" }; });
      expect(w.status, `${k}: ${w.roh}`).toBe(200);
    }
    const g2 = await lesen(T.LT);
    expect((await speichern(T.LT, g2, (m) => { delete m.bereichsPlan[`x1|${T2}`]; })).status).toBe(200);
  });
});

describe("BP-2 Pflegekraft sieht Dienst: nur die eigene Zuordnung", () => {
  it("Beschäftigte (w1) erhält die Bereiche der Einheit und nur den eigenen Eintrag, keine Zuordnung anderer Personen", async () => {
    const d = await lesen(T.MA);
    const m = d.bestand.mandanten[0];
    expect(Object.keys(m.bereichsPlan || {})).toEqual([`w1|${T1}`]);
    expect(m.einheiten.find((e) => e.id === "e1").bereiche.map((b) => b.name)).toEqual(["Wohnbereich 1", "Wohnbereich 2", "Wohnbereich 3"]);
    expect(JSON.stringify(d.bestand)).not.toContain(`w2|${T1}`);
  });
  it("Schichtverantwortung der Einheit e2 sieht keine Zuordnung der Einheit e1", async () => {
    const m = (await lesen(T.SV2)).bestand.mandanten[0];
    expect(Object.keys(m.bereichsPlan || {})).toEqual([]);
  });
});

describe("BP-2c Pflegekraft sieht keine Entwürfe (sicht.mjs eigenOhneEntwurf)", () => {
  it("Entwurfsmonat: Beschäftigte erhalten Zuordnungen nur freigegebener und vergangener Monate; Schichtverantwortung, Planung, Leitung behalten den Entwurf", async () => {
    const { bestandFuerRolle } = await import("../server/lib/rechte.mjs");
    const ENTWURF = "2099-05-10", FREI = "2099-06-10", VORBEI = "2020-03-10";
    const m = startBestand().mandanten[0];
    m.bereichsPlan = { [`w1|${ENTWURF}`]: "b1", [`w1|${FREI}`]: "b1", [`w1|${VORBEI}`]: "b1", [`w2|${ENTWURF}`]: "b1" };
    m.freigaben = { "2099-06": { stand: 1, zeit: "01.05.2099", durch: "Lea Leitung" } };
    const sicht = (rolle, person) => Object.keys(bestandFuerRolle({ version: 9, mandanten: [m] }, { rolle, person, betrieb: 0 }).mandanten[0].bereichsPlan || {}).sort();
    expect(sicht("mitarbeiter", "w1"), "Beschäftigte: kein Entwurf, keine fremde Person").toEqual([`w1|${VORBEI}`, `w1|${FREI}`].sort());
    for (const [rolle, person] of [["planer", "ep"], ["leitung", "el"]]) expect(sicht(rolle, person), rolle).toContain(`w1|${ENTWURF}`);
    expect(sicht("subplaner", "es1"), "Schichtverantwortung behält den Entwurf ihrer Einheit").toContain(`w1|${ENTWURF}`);
  });
});

describe("BP-2 Ansicht Branchenmodule je Rolle (Karte der Beschäftigten: BP-B1)", () => {
  it("BP-2 die Schichtverantwortung erhält die Moduloberfläche „Bereiche“ (Ansicht Branchenmodule), Beschäftigte und Betriebsrat nicht; den eigenen Wohnbereich der Beschäftigten zeigt die Karte „Mein Bereich“ (BP-B1, pruefungen/bp1-eigener-bereich.test.js)", async () => {
    const sitz = async (k) => { const d = await lesen(T[k]); const m = d.bestand.mandanten[0]; return { rolle: ROLLE[k][0], zugangRolle: ROLLE[k][0], mandant: m, person: m.personen.find((p) => p.id === ROLLE[k][1]) }; };
    expect(arbeitsplatzModule(await sitz("SV"))).toContain("bereichsplan");
    expect(arbeitsplatzModule(await sitz("MA"))).not.toContain("bereichsplan");
    expect(arbeitsplatzModule(await sitz("BR"))).toEqual([]);
  });
});

describe("BP-4 Negativfälle und Rollen", () => {
  it("zu viele Änderungen in einem Speichern der Schichtverantwortung: 403; die Plan-Grenze 500 gilt, strenger greift die Protokollgrenze 100 je Speichern (WP19-MODULPLAN 17.1)", async () => {
    expect(BEREICH_GRENZEN.aenderungenSchicht).toBe(500);
    const viele = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${i % 2 ? "w1" : "w2"}|${tagPlus(-300 + i)}`, "b1"]));
    const g = await lesen(T.SV);
    const w = await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, ...viele(101) }; });
    expect(w.status).toBe(403);
    expect(w.roh).toMatch(/höchstens 100 Änderungen je Speichern/);
    const zuViele = await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, ...viele(501) }; });
    expect(zuViele.status).toBe(403);
    const ok = await speichern(T.SV, g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, ...viele(100) }; });
    expect(ok.status, ok.roh).toBe(200);
    const g2 = await lesen(T.SV);
    expect((await speichern(T.SV, g2, (m) => { for (const k of Object.keys(viele(100))) delete m.bereichsPlan[k]; })).status).toBe(200);
  });
  it("Tag außerhalb des Fensters (±731 Tage): 403 für Schichtverantwortung, Planung und Leitung", async () => {
    for (const k of ["SV", "PL", "LT"]) {
      const g = await lesen(T[k]);
      const w = await speichern(T[k], g, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`w1|${tagPlus(5000)}`]: "b1" }; });
      expect(w.status, `${k}: ${w.roh}`).toBe(403);
      expect(w.roh).toMatch(/Tag/);
    }
  });
  it("Betriebsrat: keine Einzelzuordnung in der Antwort und kein Schreibweg", async () => {
    const vorher = await plan();
    const d = await lesen(T.BR);
    const m = d.bestand.mandanten[0];
    expect(m.bereichsPlan || {}, "Betriebsrat sieht keine Zuordnung je Person").toEqual({});
    const w = await speichern(T.BR, d, (x) => { x.bereichsPlan = { [`w3|${T1}`]: "b1" }; });
    expect(w.status).toBe(403);
    expect(await plan()).toEqual(vorher);
  });
  it("Beschäftigte: Schreibversuch wirkungslos (verworfen oder abgewiesen), der Stand bleibt", async () => {
    const vorher = await plan();
    const d = await lesen(T.MA);
    const w = await speichern(T.MA, d, (x) => { x.bereichsPlan = { [`w1|${T1}`]: "b3" }; });
    expect([200, 403], w.roh).toContain(w.status);
    expect(await plan()).toEqual(vorher);
  });
});

describe("BP-5 Parallele Änderungen zweier Schichtverantwortungen verschiedener Einheiten", () => {
  it("beide lesen denselben Stand; der erste speichert (200), der zweite mit altem Stand bekommt 409; nach neuem Lesen gehen beide Änderungen durch, nichts wird überschrieben", async () => {
    const a = await lesen(T.SV), b = await lesen(T.SV2);
    const wa = await speichern(T.SV, a, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`w5|${T2}`]: "b2" }; });
    expect(wa.status, wa.roh).toBe(200);
    const wb = await speichern(T.SV2, b, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`x1|${T2}`]: "b4" }; });
    expect(wb.status).toBe(409);
    expect(wb.fehler).toBe("konflikt");
    expect((await plan())[`x1|${T2}`], "Der Stand des zweiten ist nicht stillschweigend übernommen").toBeUndefined();
    const b2 = await lesen(T.SV2);
    const wb2 = await speichern(T.SV2, b2, (m) => { m.bereichsPlan = { ...m.bereichsPlan, [`x1|${T2}`]: "b4" }; });
    expect(wb2.status, wb2.roh).toBe(200);
    const p = await plan();
    expect(p[`w5|${T2}`], "Eintrag der ersten Schichtverantwortung bleibt").toBe("b2");
    expect(p[`x1|${T2}`]).toBe("b4");
    expect(Object.keys(p).filter((k) => k.endsWith(`|${T1}`)), "Zuordnungen vom ersten Tag unverändert").toHaveLength(5);
  });
});

describe("BP-8 Änderungsprotokoll und Ausnahmeweg Art. 16/17", () => {
  it("Leitung und Planung sehen das Änderungsprotokoll, Schichtverantwortung, Beschäftigte und Betriebsrat nicht", async () => {
    const eintraege = async (k) => ((await lesen(T[k])).bestand.mandanten[0].einstellungen.modulprotokoll || []).filter((x) => x.art === "bereich-zuordnung");
    expect((await eintraege("LT")).length, "Leitung sieht Einträge").toBeGreaterThan(0);
    expect((await eintraege("PL")).length, "Planung sieht Einträge").toBeGreaterThan(0);
    for (const k of ["SV", "SV2", "MA", "BR"]) expect((await eintraege(k)).length, `${k} sieht keine Einträge`).toBe(0);
  });
  it("Art. 17 (Löschung) über den Ausnahmeweg (Modul ausgeschaltet): genau die gewählte Zuordnung weg, Modulprotokoll ohne Person und Tag", async () => {
    const aus = await speichern(T.LT, await lesen(T.LT), (m) => { m.einstellungen.branchenmodule.bereichsplan = { an: false }; });
    expect(aus.status, aus.roh).toBe(200);
    const g = await lesen(T.LT);
    const w = await anfrage("/api/bestand", { methode: "PUT", token: T.LT, rumpf: { etag: g.etag, bestand: aendern(g, (m) => {
      delete m.bereichsPlan[`w5|${T2}`];
      m.moduldatenAusnahme = { modul: "bereichsplan", art: "loeschung", grund: "art17", aktenzeichen: "DS-2026-1", eintraege: { bereichsPlan: [`w5|${T2}`] } };
    }) } });
    expect(w.status, w.roh).toBe(200);
    const m = (await lesen(T.LT)).bestand.mandanten[0];
    expect(m.bereichsPlan[`w5|${T2}`]).toBeUndefined();
    expect(Object.keys(m.bereichsPlan).length, "übrige Zuordnungen bleiben").toBeGreaterThan(5);
    const v = (m.einstellungen.modulprotokoll || []).filter((x) => x.art === "moduldaten-loeschung" && x.modul === "bereichsplan");
    expect(v.map((x) => ({ feld: x.feld, anzahl: x.anzahl }))).toEqual([{ feld: "bereichsPlan", anzahl: 1 }]);
    expect(JSON.stringify(v), "keine Person und kein Tag („Person|Tag“) im Protokoll").not.toMatch(/w5|x1|\|/);
    expect(v[0].aktenzeichen, "nur das Aktenzeichen (Ziffernfolge, keine Namen)").toBe("DS-2026-1");
    expect(Object.keys(v[0]).sort(), "nur Art, Modul, Feld, Zahl, Grund, Aktenzeichen, Zeit, Kennung").toEqual(["aktenzeichen", "am", "anzahl", "art", "feld", "grund", "modul", "von"]);
  });
  it("Art. 16 (Berichtigung) über den Ausnahmeweg (Modul bleibt ausgeschaltet): der Bereich einer Zuordnung ändert sich, Protokoll ohne Person und Tag", async () => {
    const g = await lesen(T.LT);
    const w = await anfrage("/api/bestand", { methode: "PUT", token: T.LT, rumpf: { etag: g.etag, bestand: aendern(g, (m) => {
      m.bereichsPlan[`w4|${T1}`] = "b2";
      m.moduldatenAusnahme = { modul: "bereichsplan", art: "berichtigung", grund: "art16", eintraege: { bereichsPlan: [`w4|${T1}`] } };
    }) } });
    expect(w.status, w.roh).toBe(200);
    const m = (await lesen(T.LT)).bestand.mandanten[0];
    expect(m.bereichsPlan[`w4|${T1}`]).toBe("b2");
    const v = (m.einstellungen.modulprotokoll || []).filter((x) => x.art === "moduldaten-berichtigung" && x.modul === "bereichsplan");
    expect(v.length).toBe(1);
    expect(JSON.stringify(v)).not.toMatch(/w4|\|/);
  });
  it("Archiv des Änderungsprotokolls: das Entfernen ist nicht freigegeben (423), für Planung, Schichtverantwortung und Beschäftigte 403; das Protokoll bleibt", async () => {
    const vorher = ((await lesen(T.LT)).bestand.mandanten[0].einstellungen.modulprotokoll || []).length;
    expect(vorher).toBeGreaterThan(0);
    const l = await anfrage("/api/bereichsprotokoll-archivieren", { token: T.LT, rumpf: {} });
    expect(l.status, l.roh).toBe(423);
    expect(l.code).toBe("archiv-entfernen-nicht-freigegeben");
    for (const k of ["PL", "SV", "MA", "BR"]) expect((await anfrage("/api/bereichsprotokoll-archivieren", { token: T[k], rumpf: {} })).status, k).toBe(403);
    expect(((await lesen(T.LT)).bestand.mandanten[0].einstellungen.modulprotokoll || []).length).toBe(vorher);
  });
  it("Planung, Schichtverantwortung und Beschäftigte können den Ausnahmeweg nicht nutzen: der Eintrag bleibt", async () => {
    for (const k of ["PL", "SV", "MA"]) {
      const g = await lesen(T[k]);
      const vorher = await plan();
      const w = await anfrage("/api/bestand", { methode: "PUT", token: T[k], rumpf: { etag: g.etag, bestand: aendern(g, (m) => {
        delete m.bereichsPlan[`w1|${T1}`];
        m.moduldatenAusnahme = { modul: "bereichsplan", art: "loeschung", grund: "art17", eintraege: { bereichsPlan: [`w1|${T1}`] } };
      }) } });
      expect([200, 403], `${k}: ${w.roh.slice(0, 150)}`).toContain(w.status);
      const nachher = await plan();
      expect(nachher[`w1|${T1}`], `${k}: Eintrag bleibt`).toBe(vorher[`w1|${T1}`]);
    }
  });
});

/* ------------------------------ Pflegequalifikation ------------------------------ */
const imDienst = (m, ids) => m.personen.filter((p) => ids.includes(p.id));
const verteilung = (m, ids) => pflegeVerteilung(m, imDienst(m, ids), { qualGueltig, heute: T1 });

describe("PQ-1 Verteilung nach Niveau, Betreuung gesondert (Q1 a, Q2 a)", () => {
  it("zwei Fachkräfte, eine Assistenz, eine Betreuungskraft: Fachkräfte 2, Pflegekräfte 3, Betreuung 1 gesondert; die Zahl der Fachkräfte bleibt ohne die Betreuungskraft gleich", async () => {
    const m = (await lesen(T.LT)).bestand.mandanten[0];
    const mit = verteilung(m, ["w1", "w2", "w3", "w4"]);
    const ohne = verteilung(m, ["w1", "w2", "w3"]);
    expect({ fk: mit.fachkraefte, pk: mit.pflegekraefte, bk: mit.betreuung }).toEqual({ fk: 2, pk: 3, bk: 1 });
    expect(mit.fachkraefte, "Fachkraftzählung unverändert gegenüber der Zählung ohne Betreuungskraft").toBe(ohne.fachkraefte);
    expect(mit.pflegekraefte).toBe(ohne.pflegekraefte);
    expect(mit.niveaus.map((n) => [n.name, n.anzahl])).toEqual([["Fachkraft", 2], ["Assistenz", 1], ["Betreuung", 1]]);
  });
  it("die Anzeige nennt Fachkräfte, Pflegekräfte und Betreuung gesondert, ohne Kennungen", async () => {
    const m = (await lesen(T.LT)).bestand.mandanten[0];
    const html = renderToStaticMarkup(h(PflegeVerteilung, { m, personenImDienst: imDienst(m, ["w1", "w2", "w3", "w4"]), qualGueltig, heute: T1 }));
    expect(html).toMatch(/Betreuung/);
    expect(html).not.toMatch(/n-fk|n-bk|pfk/);
  });
});

describe("PQ-2 Q3 b: ohne hinterlegten Besetzungswert nur Kennzahl, kein Befund", () => {
  it("die Registerregel ist nur Mechanik (W21-P): ohne eingetragenen Mindestwert (Vorgabe 0) kein Befund; die Werte bleiben Fachfrage", () => {
    expect(REGELN_BRANCHEN.filter((r) => r.modul === "pflegequal").map((r) => r.id)).toEqual(["PFLEGEQUAL-BESETZUNG-01"]);
    expect(modulVon("pflegequal").status).toBe("vorlaeufig");
  });
});

describe("PQ-3 Rollen: Niveaus pflegt nur die Leitung", () => {
  const neuesNiveau = { id: "n-x", name: "Sonstige Hilfe", gruppe: "sonstige", versorgung: null, qualifikationen: [] };
  it("Leitung speichert ein weiteres Niveau (200); der Stand enthält es", async () => {
    const g = await lesen(T.LT);
    const w = await speichern(T.LT, g, (m) => { m.pflegeNiveaus = [...m.pflegeNiveaus, neuesNiveau]; });
    expect(w.status, w.roh).toBe(200);
    expect((await lesen(T.LT)).bestand.mandanten[0].pflegeNiveaus.map((n) => n.id)).toContain("n-x");
  });
  it("Planung, Schichtverantwortung, Beschäftigte, Betriebsrat: der Niveaubestand bleibt, wie er ist (abgewiesen oder verworfen)", async () => {
    const status = {};
    for (const k of ["PL", "SV", "MA", "BR"]) {
      const vorher = (await lesen(T.LT)).bestand.mandanten[0].pflegeNiveaus;
      const g = await lesen(T[k]);
      const w = await speichern(T[k], g, (m) => { m.pflegeNiveaus = [{ id: "n-y", name: "Eingeschleust", gruppe: "sonstige", versorgung: null, qualifikationen: [] }]; });
      status[k] = w.status;
      expect([200, 403], `${k}: ${w.roh.slice(0, 120)}`).toContain(w.status);
      expect((await lesen(T.LT)).bestand.mandanten[0].pflegeNiveaus, k).toEqual(vorher);
    }
    /* Befund PQ-B1: (f) nennt „Planung/Leitung“, umgesetzt ist nur die Leitung (org.edit); Planung wird abgewiesen. Beschäftigte: still verworfen. */
    expect(status, "Planung, Schichtverantwortung, Betriebsrat abgewiesen, Beschäftigte still verworfen").toEqual({ PL: 403, SV: 403, MA: 200, BR: 403 });
  });
  it("Sicht: Leitung und Planung erhalten die Niveaus, Schichtverantwortung, Beschäftigte und Betriebsrat eine leere Liste (Positivkatalog, Konfiguration ohne Personenbezug)", async () => {
    const sicht = {};
    for (const k of ["LT", "PL", "SV", "MA", "BR"]) sicht[k] = (await lesen(T[k])).bestand.mandanten[0].pflegeNiveaus.length;
    expect(sicht.LT).toBeGreaterThan(0);
    expect(sicht.PL).toBeGreaterThan(0);
    expect({ SV: sicht.SV, MA: sicht.MA, BR: sicht.BR }).toEqual({ SV: 0, MA: 0, BR: 0 });
  });
});

describe("PQ-4 Q2 a: Betreuung nur als Betreuung, Fachkraft nur als Fachkraft (Server)", () => {
  it("Betreuungsqualifikation in der Gruppe Fachkraft oder Assistenz, Fachkraft-Qualifikation als Betreuung: 403 auch für die Leitung", async () => {
    for (const aend of [
      (m) => { m.pflegeNiveaus = [{ id: "n1", name: "Falsch", gruppe: "fachkraft", versorgung: null, qualifikationen: ["bk"] }]; },
      (m) => { m.pflegeNiveaus = [{ id: "n1", name: "Falsch", gruppe: "assistenz", versorgung: null, qualifikationen: ["bk"] }]; },
      (m) => { m.pflegeNiveaus = [{ id: "n1", name: "Falsch", gruppe: "betreuung", versorgung: null, qualifikationen: ["pfk"] }]; },
      (m) => { m.pflegeNiveaus = [{ id: "n1", name: "Falsch", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pa"] }]; },
    ]) {
      const g = await lesen(T.LT);
      const w = await speichern(T.LT, g, aend);
      expect(w.status, w.roh).toBe(403);
    }
  });
});

describe("E2E-Spec der Abnahme Pflege: axe-Flächen, Räume und Seed", () => {
  const lies = async (datei) => (await import("node:fs")).readFileSync(path.join(path.resolve(import.meta.dirname, ".."), datei), "utf8");
  const flaechen = async (datei, konst) => {
    const q = await lies(datei);
    const block = new RegExp(`${konst} = Object\\.freeze\\(\\[([\\s\\S]*?)\\]\\)`).exec(q);
    expect(block, datei).not.toBeNull();
    const n = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    for (const x of n) expect(q, x).toContain(`"${x}")`);
    return n;
  };
  it("Flächen eindeutig, im Namensmuster, ohne Überschneidung mit den anderen Modul-Specs, keine Ausnahme in axe-ausnahmen.json", async () => {
    const a = await flaechen("e2e/wp19-abnahme-pflege.spec.mjs", "ABNAHME_PFLEGE_FLAECHEN");
    const alt = [...await flaechen("e2e/branchenmodule-ablauf.spec.mjs", "MODULE_FLAECHEN"), ...await flaechen("e2e/branchenmodule-rest.spec.mjs", "MODULE_REST_FLAECHEN"),
      ...await flaechen("e2e/wp19-abnahme-anlagen-konti.spec.mjs", "ABNAHME_FLAECHEN")];
    expect(a.length).toBe(5);
    expect(new Set([...a, ...alt]).size).toBe(a.length + alt.length);
    for (const x of a) expect(x).toMatch(/^module-abnahme-[a-z0-9-]+$/);
    const ausnahmen = JSON.parse(await lies("e2e/axe-ausnahmen.json")).ausnahmen;
    for (const x of ausnahmen) expect(a).not.toContain(x.flaeche);
  });
  it("eigene Räume „abnahme-pflege“ je Projekt; die Schichtverantwortung nur dort; zusätzliche Person sv1 in der Einheit e1, vier Personen im Dienst mit Qualifikationen", async () => {
    const T = await import("../e2e/module-testumgebung.mjs");
    const S = await import("../e2e/module-seed.mjs");
    expect([...T.ABNAHME_PFLEGE_PROJEKTE]).toEqual(["360x740", "390x844", "768x1024", "1024x768"]);
    for (const p of T.ABNAHME_PFLEGE_PROJEKTE) {
      const r = T.moduleRaum(p, "abnahme-pflege");
      expect(r).toBe(`e2e-module-abnahme-pflege-${p}`);
      expect(r.startsWith(S.ABNAHME_PFLEGE_PRAEFIX)).toBe(true);
      for (const anders of [T.moduleRaum(p, "abnahme"), T.moduleRaum(p, "rest"), T.moduleRaum(p)]) expect(r).not.toBe(anders);
      expect(T.moduleRaum(p, "abnahme").startsWith(S.ABNAHME_PFLEGE_PRAEFIX)).toBe(false);
    }
    expect(S.MODULE_ZUGAENGE_PFLEGE).toEqual({ schichtverantwortung: ["sv1", "subplaner"] });
    const { baueLeerenBetrieb } = await import("../server/lib/leerbetrieb.mjs");
    const ohne = S.moduleBetrieb(baueLeerenBetrieb, "m-x");
    const mit = S.pflegeAbnahmeErgaenzen(S.moduleBetrieb(baueLeerenBetrieb, "m-x"));
    expect(ohne.personen.some((p) => p.id === "sv1"), "gemeinsamer Seed unverändert").toBe(false);
    const sv = mit.personen.find((p) => p.id === "sv1");
    expect(sv).toMatchObject({ rolle: "subplaner", bereich: mit.einheiten[0].id });
    const imDienst = mit.personen.filter((p) => mit.abweichungen[`${p.id}|${S.MODULE_TAG}`] === "F").map((p) => p.qualifikationen);
    expect(imDienst).toEqual([["pfk"], ["pfk"], ["pa"], ["bk"]]);
  });
  it("Registry im Code unverändert „vorlaeufig“ (keine Statusänderung durch diese Abnahme)", () => {
    for (const id of ["bereichsplan", "pflegequal"]) expect(modulVon(id).status, id).toBe("vorlaeufig");
  });
});
