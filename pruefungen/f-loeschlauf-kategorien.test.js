/* ==========================================================================
   F23, Betreiberauftrag 18.12.2026: Löschlauf je Kategorie (POST /api/loeschlauf mit `kategorien`) und der vollständige
   Demoablauf — Löschvorschau, Lauf je Kategorie, Bestätigung, Protokoll, Wiederherstellung nach der Löschung mit Löschbuch,
   Rückweg (Schalter aus). Nur synthetische Daten (Demobetrieb in einer Wegwerfablage), feste Uhr (nur Date gefälscht).
   Die Schalter stehen so wie in der Produktion plus CENTRIC_LOESCHWEG_KONTROLLIERT (hier nur in der Wegwerfablage).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const SCHALTER = "CENTRIC_LOESCHWEG_KONTROLLIERT";
const P = "pfeffer-nur-zum-pruefen-f23kat-0123456789";
let wurzel, zustand, laden, daten, B, G, LB, sitzungAnlegen, tag, HEUTE;
let nr = 0, raumNr = 0;

const person = (id, rolle, mehr = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], telefon: "0", email: `${id}@example.org`, ...mehr });
/** Demobetrieb: alte Plandaten (24+ Monate), eine lange ausgeschiedene Person (Stammdaten), ein alter Abwesenheitsgrund. */
const bestand = () => ({ version: 9, stand: 1, mandanten: [{ id: "m1", name: "Demo-Haus", branche: "pflege", bundesland: "BE", status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], versatzTageVon: {}, einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [person("a1", "mitarbeiter"), person("l1", "leitung", { bereich: "ALLE" }), person("a2", "mitarbeiter", { austritt: tag(-3000) })],
  abweichungen: { [`a1|${tag(20)}`]: "F", [`a1|${tag(-1000)}`]: "F", [`a1|${tag(-900)}`]: "F" }, erfassung: {}, einstempeln: {},
  wuensche: [], anfragen: [], nachrichten: [],
  abwesenheiten: [{ id: "ab1", personId: "a1", von: tag(-400), bis: tag(-398), art: "krank", grund: "Synthetischer Grund" }],
  aufbewahrung: {}, aenderungen: [], freigaben: {}, bestaetigungen: [], protokoll: [] }] });

async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.177.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const lauf = (token, rumpf) => anfrage("/api/loeschlauf", { methode: "POST", token, rumpf });
async function raumMit() {
  const raum = `f23k-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = (await sitzungAnlegen({ bestand: raum, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m1", einheit: null }, 4 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
const sicherung = () => `${wurzel}-sicherung`;
async function sichern() { await rm(sicherung(), { recursive: true, force: true }); await cp(wurzel, sicherung(), { recursive: true }); }
async function zurueckspielen() {
  await rm(wurzel, { recursive: true, force: true });
  await cp(sicherung(), wurzel, { recursive: true });
  const st = await LB.loeschbuchStart(laden());
  expect(st).toMatchObject({ an: true, gesperrt: 0 });
}
const plandaten = (m) => Object.keys(m.abweichungen).sort();
const anonym = (m, id) => m.personen.find((x) => x.id === id).anonym === true;
const grundDa = (m) => !!(m.abwesenheiten[0] && (m.abwesenheiten[0].grund || m.abwesenheiten[0].notiz));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T09:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f23k-"));
  zustand = `${wurzel}-zustand`;
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: P,
    CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_LOESCHBUCH: "true" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  LB = await import("../server/lib/loeschbuch.mjs");
  LB.loeschbuchErfassungSetzen(true);
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  const Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
}, 120000);
afterEach(() => { delete process.env[SCHALTER]; });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_LOESCHBUCH; delete process.env.CENTRIC_TEILSPEICHERUNG;
  LB.loeschbuchErfassungSetzen(undefined); LB.loeschbuchVergessen();
  for (const d of [wurzel, zustand, sicherung()]) if (d) await rm(d, { recursive: true, force: true });
});

describe("Löschlauf je Kategorie: Form und Schalter", { timeout: 120000 }, () => {
  it("ohne den Schalter: die Auswahl wird abgewiesen (422), nichts gelöscht; der Lauf ohne Auswahl bleibt wie bisher", async () => {
    const { raum, token } = await raumMit();
    const v = await lauf(token, { vorschau: true, kategorien: ["plan"] });
    expect(v).toMatchObject({ status: 422, code: "LOESCHLAUF_UNGUELTIG" });
    expect((await gespeichert(raum)).abweichungen).toHaveProperty([`a1|${tag(-1000)}`]);
    expect((await lauf(token, { vorschau: true })).status).toBe(200);
    expect((await anfrage("/api/bestand", { token })).loeschlaufKategorien).toBeUndefined();
  });

  it("mit dem Schalter: nur bekannte, nicht leere, nicht doppelte Kategorien; das Angebot erscheint nur der Leitung", async () => {
    process.env[SCHALTER] = "true";
    const { token } = await raumMit();
    for (const k of [[], ["alles"], ["plan", "plan"], "plan", [1], ["standort"]])
      expect((await lauf(token, { vorschau: true, kategorien: k })).status, JSON.stringify(k)).toBe(422);
    expect((await anfrage("/api/bestand", { token })).loeschlaufKategorien).toBe(true);
  });
});

describe("Löschlauf je Kategorie: Vorschau, Lauf, Protokoll, Wiederherstellung, Rückweg", { timeout: 180000 }, () => {
  it("Vorschau je Kategorie zählt nur die Auswahl; die Kennung bindet die Auswahl", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    const alle = await lauf(token, { vorschau: true });
    const plan = await lauf(token, { vorschau: true, kategorien: ["plan"] });
    const stamm = await lauf(token, { vorschau: true, kategorien: ["stamm"] });
    const grund = await lauf(token, { vorschau: true, kategorien: ["grund"] });
    for (const v of [alle, plan, stamm, grund]) expect(v, JSON.stringify(v).slice(0, 200)).toMatchObject({ status: 200, faellig: true, ausgefuehrt: false });
    expect(plan.gewaehlt).toEqual(["plan"]);
    expect(plan.zahlen.planSumme).toBe(2);
    expect(plan.zahlen.gruende).toBe(0);
    expect(plan.zahlen.personen).toBe(0);
    expect(stamm.zahlen).toMatchObject({ planSumme: 0, personen: 1, gruende: 0 });
    expect(grund.zahlen).toMatchObject({ planSumme: 0, personen: 0, gruende: 1 });
    expect(alle.zahlen).toMatchObject({ planSumme: 2, personen: 1, gruende: 1 });
    expect(new Set([plan.kennung, stamm.kennung, grund.kennung, alle.kennung]).size).toBe(4);
    /* Eine Bestätigung mit anderer Auswahl als die Vorschau löscht nichts. */
    const falsch = await lauf(token, { bestaetigt: plan.kennung, kategorien: ["stamm"] });
    expect(falsch).toMatchObject({ status: 409, code: "LOESCHLAUF_VORSCHAU_VERALTET" });
    const ohneWahl = await lauf(token, { bestaetigt: plan.kennung });
    expect(ohneWahl.status).toBe(409);
    const m = await gespeichert(raum);
    expect(plandaten(m)).toHaveLength(3);
    expect(anonym(m, "a2")).toBe(false);
    expect(grundDa(m)).toBe(true);
  });

  it("jede Kategorie einzeln ausführen; die übrigen bleiben; Betriebsprotokoll nennt die Auswahl; Wiederherstellung wendet das Buch an", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    await sichern();
    const schritt = async (kategorien) => {
      const v = await lauf(token, { vorschau: true, kategorien });
      expect(v.status).toBe(200);
      const a = await lauf(token, { bestaetigt: v.kennung, kategorien });
      expect(a, JSON.stringify(a).slice(0, 300)).toMatchObject({ status: 200, ausgefuehrt: true, gewaehlt: kategorien });
      return gespeichert(raum);
    };
    let m = await schritt(["plan"]);
    expect(plandaten(m)).toEqual([`a1|${tag(20)}`]);
    expect(anonym(m, "a2")).toBe(false);
    expect(grundDa(m)).toBe(true);
    expect(m.protokoll[0].text).toContain("Nur gewählt: plan.");
    m = await schritt(["stamm"]);
    expect(anonym(m, "a2")).toBe(true);
    expect(grundDa(m)).toBe(true);
    m = await schritt(["grund"]);
    expect(grundDa(m)).toBe(false);
    expect(plandaten(m)).toEqual([`a1|${tag(20)}`]);
    /* Nichts mehr fällig: eine weitere Vorschau meldet es. */
    expect(await lauf(token, { vorschau: true, kategorien: ["plan", "stamm", "grund"] })).toMatchObject({ status: 200, faellig: false });
    const nach = JSON.stringify({ a: m.abweichungen, p: m.personen.map((x) => [x.id, x.anonym === true]), ab: m.abwesenheiten });
    /* Löschbuch: drei Läufe am selben Tag mit je eigener Sperrmenge. */
    const buch = (await import("node:fs/promises")).readFile;
    expect(await buch(path.join(zustand, LB.LOESCHBUCH_DATEI), "utf8")).toBeTruthy();
    /* Wiederherstellung: Ablage von vor den Löschungen zurück, Löschbuch bleibt, Start wendet es an (zweimal, idempotent). */
    for (const runde of [1, 2]) {
      await zurueckspielen();
      const r = await gespeichert(raum);
      expect(JSON.stringify({ a: r.abweichungen, p: r.personen.map((x) => [x.id, x.anonym === true]), ab: r.abwesenheiten }), `Restore ${runde}`).toBe(nach);
    }
  });

  it("L-02: Löschbuch je Kategorie — Vorschau schreibt nichts; bestätigter Lauf trägt Art, Tag und Umfang ohne Personendaten", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    const buch = async () => (await LB.loeschbuchLesen(zustand, { pfeffer: P })) || { eintraege: [] };
    const vorher = JSON.stringify((await buch()).eintraege);
    const stand0 = (await buch()).eintraege.length;
    for (const k of [["plan"], ["stamm"], ["grund"], ["plan", "stamm", "grund"]]) await lauf(token, { vorschau: true, kategorien: k });
    expect(JSON.stringify((await buch()).eintraege), "Vorschau schreibt keinen Eintrag ins Löschbuch").toBe(vorher);
    expect((await buch()).eintraege).toHaveLength(stand0);
    expect(plandaten(await gespeichert(raum))).toHaveLength(3);

    const schritt = async (kategorien) => {
      const v = await lauf(token, { vorschau: true, kategorien });
      const a = await lauf(token, { bestaetigt: v.kennung, kategorien });
      expect(a).toMatchObject({ status: 200, ausgefuehrt: true });
      return LB.eintraegeDesRaums(await buch(), raum, P);
    };
    /* Je Eintrag: Art, Tag und Sperrmenge `ohne` (die NICHT gewählten Kategorien = Umfang des Laufs). */
    const kurz = (l) => l.map((e) => [e.art, e.tag ?? null, e.ohne ?? null]);
    const heute = HEUTE;
    const e1 = await schritt(["plan"]);
    expect(kurz(e1)).toEqual([["loeschlauf", heute, ["grund", "stamm"]]]);
    const e2 = await schritt(["stamm"]);
    expect(kurz(e2)).toEqual([...kurz(e1), ["person", null, null], ["loeschlauf", heute, ["grund", "plan"]]]);
    const e3 = await schritt(["grund"]);
    expect(kurz(e3)).toEqual([...kurz(e2), ["loeschlauf", heute, ["plan", "stamm"]]]);
    /* Zeit: jeder Eintrag trägt den Tag des Laufs (Tag, kein Zeitstempel); die Kette ist lückenlos und geprüft (loeschbuchLesen wirft sonst). */
    expect(e3.every((e) => e.am === heute)).toBe(true);
    const kette = (await buch()).eintraege;   // das Buch gehört allen Räumen dieser Datei: die Kette läuft über alle
    for (let i = 1; i < kette.length; i++) expect(kette[i].vor).toBe(kette[i - 1].mac);
    /* Ohne Personendaten: nur Prüfsummen, keine Kennung, kein Name, kein Grundtext. */
    const text = JSON.stringify(e3);
    for (const klar of ["a1", "a2", "l1", "m1", "Demo-Haus", "Synthetischer Grund", raum]) expect(text, `kein Klartext ${klar}`).not.toContain(`"${klar}"`);
    for (const e of e3) for (const f of ["raum", "mandant", "ziel", "mac"]) expect(e[f]).toMatch(/^[0-9a-f]{64}$/);
    /* Ein wiederholter Lauf ohne Fälliges ergänzt nichts. */
    expect((await lauf(token, { vorschau: true, kategorien: ["plan", "stamm", "grund"] })).faellig).toBe(false);
    expect(LB.eintraegeDesRaums(await buch(), raum, P)).toHaveLength(4);
  });

  it("Auswahl nur „plan“ am Tag, dann Wiederherstellung: Personen und Gründe kommen NICHT gelöscht zurück, wo sie nie gelöscht waren", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    await sichern();
    const v = await lauf(token, { vorschau: true, kategorien: ["plan"] });
    expect((await lauf(token, { bestaetigt: v.kennung, kategorien: ["plan"] })).status).toBe(200);
    await zurueckspielen();
    const r = await gespeichert(raum);
    expect(plandaten(r)).toEqual([`a1|${tag(20)}`]);          // das Gebuchte wird angewandt
    expect(anonym(r, "a2")).toBe(false);                       // nie mehr als der ursprüngliche Lauf
    expect(grundDa(r)).toBe(true);
  });

  it("Rückweg: Schalter aus — ohne Auswahl läuft der Löschlauf wie vorher, mit Auswahl 422; Geschriebenes bleibt gültig", async () => {
    process.env[SCHALTER] = "true";
    const { raum, token } = await raumMit();
    const v = await lauf(token, { vorschau: true, kategorien: ["plan"] });
    expect((await lauf(token, { bestaetigt: v.kennung, kategorien: ["plan"] })).status).toBe(200);
    delete process.env[SCHALTER];
    expect((await lauf(token, { vorschau: true, kategorien: ["plan"] })).status).toBe(422);
    const alt = await lauf(token, { vorschau: true });
    expect(alt).toMatchObject({ status: 200, faellig: true });
    expect(alt.zahlen).toMatchObject({ planSumme: 0, personen: 1, gruende: 1 });
    expect(plandaten(await gespeichert(raum))).toEqual([`a1|${tag(20)}`]);
  });
});
