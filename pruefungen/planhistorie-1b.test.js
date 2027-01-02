/* ==========================================================================
   1B — Historische Dienstpläne: getrennte, schreibgeschützte Ablage (server/lib/planhistorie.mjs, /api/planhistorie).
   Rollen, Mandantentrennung, keine Wirkung auf den Bestand, Vorgabe aus, Auskunft, Vollausgabe, Anonymisierung, Löschen,
   Raumlöschung. Nur synthetische Daten. Die Freigabe-Konstante wird für die Prüfung über einen Halter umgeschaltet.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mappe } from "./import-parser-hilfen.mjs";
import { PlanhistorieListe } from "../src/ansichten/import-schicht.jsx";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const frei = vi.hoisted(() => ({ an: true }));
vi.mock("../server/lib/planhistorie.mjs", async (original) => ({ ...(await original()), get PLANHISTORIE_FREIGEGEBEN() { return frei.an; } }));

const WIRT = "127.0.0.1:3000";
const HEUTE = "2026-12-13";
let wurzel, laden, H, imp, hist, daten, B, V, sitzungAnlegen, raumNr = 0, nr = 0;
const kopf = (token, extra = {}) => {
  nr += 1;
  return { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.71.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
};
const lese = async (a) => { let d = {}; try { d = await a.json(); } catch { /* leer */ } return { status: a.status, ...d }; };
const api = async (token, rumpf, extra = {}) => lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, rumpf
  ? { method: "POST", headers: kopf(token, { "content-type": "application/json", ...extra }), body: JSON.stringify(rumpf) }
  : { headers: kopf(token) }), {}));
const bestandWeg = async (token, weg) => lese(await daten(new Request(`http://${WIRT}/api/${weg}`, { headers: kopf(token) }), {}));
const bPerson = (id, rolle, mehr = {}) => ({ id, vorname: "Testperson", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr });
const bBetrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] });
async function neuerRaum() {
  const raum = `ph-${++raumNr}`;
  const m1 = bBetrieb("m1", [bPerson("l1", "leitung"), bPerson("p1", "planer"), bPerson("s1", "subplaner"), bPerson("br1", "betriebsrat"),
    bPerson("a1", "mitarbeiter", { personalnummer: "PN-1" }), bPerson("a2", "mitarbeiter", { personalnummer: "PN-2" })]);
  const m2 = bBetrieb("m2", [bPerson("l2", "leitung")]);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1, m2] }, { durch: "Prüfung" });
  const t = {};
  const anlegen = async (k, rolle, p, mandantId = "m1") => {
    t[k] = (await sitzungAnlegen({ bestand: raum, name: `Test ${k}`, rolle, person: p, betrieb: mandantId === "m1" ? 0 : 1, mandantId,
      einheit: rolle === "subplaner" ? "e1" : null }, 2 * 3600 * 1000)).token;
  };
  await anlegen("LT", "leitung", "l1"); await anlegen("PL", "planer", "p1"); await anlegen("SV", "subplaner", "s1");
  await anlegen("MA", "mitarbeiter", "a1"); await anlegen("BR", "betriebsrat", "br1"); await anlegen("L2", "leitung", "l2", "m2");
  return { raum, t };
}
const ZEILEN = [["Personalnummer", "Datum", "Dienst"], ["PN-1", "2025-03-01", "F"], ["PN-1", "2025-03-02", "krank"], ["PN-1", "2025-03-03", "-"],
  ["PN-2", "2025-03-01", "F"], ["PN-FREMD", "2025-03-01", "F"], ["PN-1", "2027-01-01", "F"]];
async function vorgang(token) {
  const up = await lese(await imp(new Request(`http://${WIRT}/api/import/upload?art=planhistorie`, { method: "POST",
    headers: kopf(token, { "content-type": "application/octet-stream", "x-dateiname": "h.xlsx" }), body: mappe({ H: ZEILEN }) }), {}));
  const an = await imp(new Request(`http://${WIRT}/api/import/analyse`, { method: "POST",
    headers: kopf(token, { "content-type": "application/json" }), body: JSON.stringify({ vorgang: up.vorgang }) }), {});
  expect(an.status).toBe(200);
  return up.vorgang;
}
const ZEITRAUM = { von: "2025-03-01", bis: "2025-03-31" };
const speichern = async (token) => api(token, { aktion: "speichern", vorgang: await vorgang(token), ...ZEITRAUM });
const roh = async (raum) => JSON.stringify((await B.bestandLesen(laden(), raum)).bestand);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-planhistorie-"));
  Object.assign(process.env, { CENTRIC_IMPORT_AKTIV: "true", CENTRIC_IMPORT_PLANMUSTER: "true", CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien", CENTRIC_ZUSTAND: `${wurzel}-zustand`, CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  H = await import("../server/lib/planhistorie.mjs");
  imp = (await import("../server/funktionen/import.mjs")).default;
  hist = (await import("../server/funktionen/planhistorie.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_IMPORT_AKTIV; delete process.env.CENTRIC_IMPORT_PLANMUSTER;
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});
afterEach(() => { frei.an = true; V._zuruecksetzen(); });

describe("1B: historische Dienstpläne", () => {
  it("Konstante aus (Notfall-Rückbau): nichts wird gespeichert, kein Angebot an die Oberfläche", async () => {
    const echt = await vi.importActual("../server/lib/planhistorie.mjs");
    /* Betreiberauftrag 18.12.2026: Freigabe EIN (Produktion nur Demobetriebe); gespeichert wird zusätzlich nur mit den beiden
       Importschaltern (nächster Fall). Der Fall hier hält den Rückbau fest: Konstante false ⇒ alles wie vorher. */
    expect(echt.PLANHISTORIE_FREIGEGEBEN).toBe(true);
    frei.an = false;
    const { raum, t } = await neuerRaum();
    expect((await speichern(t.LT)).status).toBe(404);
    expect(await H.planhistorieLesen(laden(), raum, "m1")).toEqual([]);
    expect((await bestandWeg(t.LT, "bestand")).planhistorieArchiv).toBeUndefined();
  });

  it("freigegeben, aber ohne die Importschalter: Speichern bleibt 404, Lesen und Löschen gehen", async () => {
    const { t } = await neuerRaum();
    const { id } = await speichern(t.LT);
    const vg = await vorgang(t.LT);
    delete process.env.CENTRIC_IMPORT_PLANMUSTER;
    try {
      expect((await api(t.LT, { aktion: "speichern", vorgang: vg, ...ZEITRAUM })).status).toBe(404);
      expect((await api(t.LT)).eintraege).toHaveLength(1);
      expect(await api(t.LT, { aktion: "loeschen", id })).toMatchObject({ status: 200, entfernt: 4 });
    } finally { process.env.CENTRIC_IMPORT_PLANMUSTER = "true"; }
  });

  it("Prüffrist je Betrieb einstellbar (aufbewahrung.planhistorieMonate); ohne Angabe die vorläufige Annahme, nichts wird gelöscht", async () => {
    const { raum, t } = await neuerRaum();
    await speichern(t.LT);
    expect((await api(t.LT)).aufbewahrung).toMatchObject({ monate: 24, automatischeLoeschung: false });
    const g = (await B.bestandLesenStreng(laden(), raum));
    const b = g.bestand;
    b.mandanten[0].aufbewahrung = { planhistorieMonate: 6 };
    await B.bestandSchreiben(laden(), raum, b, { durch: "Prüfung", erwarteterStand: g.stand });
    const l = await api(t.LT);
    expect(l.aufbewahrung.monate).toBe(6);
    expect(l.eintraege[0]).toMatchObject({ pruefTermin: "2025-09-30", pruefFaellig: true });
    expect(l.eintraege).toHaveLength(1);                                   // fällig heißt gekennzeichnet, nicht gelöscht
    expect((await bestandWeg(t.MA, "auskunft")).historischeDienstplaene[0].pruefterminAufbewahrung).toBe("2025-09-30");
  });

  it("speichert nur zugeordnete vergangene Tage, ohne Zelltexte, und lässt den Bestand byte-gleich", async () => {
    const { raum, t } = await neuerRaum();
    const vorher = await roh(raum);
    const r = await speichern(t.LT);
    expect(r).toMatchObject({ status: 201, zaehler: { personen: 2, tage: 4, ohneZuordnung: 1 } });
    expect(await roh(raum)).toBe(vorher);
    const l = await api(t.LT);
    expect(l.eintraege[0]).toMatchObject({ von: "2025-03-01", pruefTermin: "2027-03-31", pruefFaellig: false });
    expect(l.eintraege[0].personen.find((p) => p.personId === "a1").tage).toEqual([["2025-03-01", "F"], ["2025-03-02", "?"], ["2025-03-03", "-"]]);
    const s = JSON.stringify(await H.planhistorieLesen(laden(), raum, "m1"));
    for (const g of ["krank", "PN-", "Testperson", "h.xlsx"]) expect(s).not.toContain(g);
    expect((await speichern(t.LT)).code).toBe("BEREITS_GESPEICHERT");
    expect((await bestandWeg(t.LT, "bestand")).planhistorieArchiv).toBe(true);
    expect((await bestandWeg(t.PL, "bestand")).planhistorieArchiv).toBeUndefined();
  });

  it("nur die Leitung des eigenen Betriebs; fremde Herkunft und fremder Vorgang werden abgewiesen", async () => {
    const { t } = await neuerRaum();
    const { id } = await speichern(t.LT);
    for (const rolle of ["PL", "SV", "MA", "BR"]) {
      expect((await api(t[rolle])).status, rolle).toBe(403);
      expect((await api(t[rolle], { aktion: "loeschen", id })).status, rolle).toBe(403);
    }
    expect((await api(null)).status).toBe(401);
    expect((await api(t.L2)).eintraege).toEqual([]);
    expect((await api(t.L2, { aktion: "loeschen", id })).status).toBe(404);
    expect((await api(t.L2, { aktion: "speichern", vorgang: await vorgang(t.LT), ...ZEITRAUM })).status).toBe(404);
    expect((await api(t.LT, { aktion: "loeschen", id }, { origin: "http://fremd.example.invalid" })).status).toBe(403);
    expect((await api(t.LT)).eintraege).toHaveLength(1);
  });

  it("Auskunft (nur eigene Tage) und Vollausgabe enthalten die Tage", async () => {
    const { raum, t } = await neuerRaum();
    await speichern(t.LT);
    const a = await bestandWeg(t.MA, "auskunft");
    expect(a.historischeDienstplaene).toHaveLength(1);
    expect(a.historischeDienstplaene[0].tage.map((x) => x.datum)).toEqual(["2025-03-01", "2025-03-02", "2025-03-03"]);
    const va = await vollausgabeFreigabeEinrichten(laden(), { raum, mandantId: "m1" });
    expect((await bestandWeg(t.LT, `vollausgabe?${va.qs}`)).planhistorie).toHaveLength(1);
  });

  it("Löschen (Person, Eintrag) wirkt auch bei ausgeschalteter Freigabe", async () => {
    const { raum, t } = await neuerRaum();
    const { id } = await speichern(t.LT);
    frei.an = false;
    expect(await api(t.LT, { aktion: "loeschen" })).toMatchObject({ status: 400 });
    expect(await api(t.LT, { aktion: "loeschen", personId: "a1" })).toMatchObject({ status: 200, entfernt: 3 });
    expect(await api(t.LT, { aktion: "loeschen", id })).toMatchObject({ status: 200, entfernt: 1 });
    expect(await laden().get(H.planhistorieSchluessel(raum, "m1"), { type: "json" })).toBeNull();
  });

  it("Anonymisierung blendet aus und entfernt; die Frist allein löscht nichts; Raumlöschung nimmt alles mit", async () => {
    const { raum, t } = await neuerRaum();
    await speichern(t.LT);
    const m = JSON.parse(await roh(raum)).mandanten[0];
    const anonym = { ...m, personen: m.personen.map((p) => (p.id === "a1" ? { ...p, anonym: true } : p)) };
    const liste = await H.planhistorieLesen(laden(), raum, "m1");
    expect(H.planhistorieSicht(liste, anonym.personen)[0].personen.map((p) => p.personId)).toEqual(["a2"]);
    expect(await H.planhistorieNachfuehren(laden(), raum, m)).toBe(false);   // niemand anonym: auch nach Fristablauf bleibt alles
    expect(await H.planhistorieNachfuehren(laden(), raum, anonym)).toBe(true);
    expect(H.planhistorieFuerPerson(await H.planhistorieLesen(laden(), raum, "m1"), "a1")).toEqual([]);
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    await raumLoeschen(laden(), getStore({ name: "centric-sitzungen", consistency: "strong" }), raum);
    expect(await laden().get(H.planhistorieSchluessel(raum, "m1"), { type: "json" })).toBeNull();
  });

  it("Löschbuch: von Hand Gelöschtes kommt mit einer zurückgespielten Serversicherung nicht wieder", async () => {
    const L = await import("../server/lib/loeschbuch.mjs");
    const { raum, t } = await neuerRaum();
    L.loeschbuchErfassungSetzen(true);
    try {
      const { id } = await speichern(t.LT);
      const zweiter = (await api(t.LT, { aktion: "speichern", vorgang: await vorgang(t.LT), von: "2025-03-01", bis: "2025-03-01" })).id;
      const dritter = (await api(t.LT, { aktion: "speichern", vorgang: await vorgang(t.LT), von: "2025-03-01", bis: "2025-03-02" })).id;
      const schluessel = H.planhistorieSchluessel(raum, "m1");
      const sicherung = await laden().get(schluessel, { type: "json" });
      const standAlt = await laden().get(L.LOESCHBUCH_STAND(raum), { type: "json" });
      expect((await api(t.LT, { aktion: "loeschen", id: zweiter })).status).toBe(200);
      expect((await api(t.LT, { aktion: "loeschen", personId: "a1" })).status).toBe(200);
      const soll = (await api(t.LT)).eintraege;
      expect(soll.map((e) => e.id)).toEqual([id, dritter]);
      /* Serversicherung zurück: Ablage samt Stand des Löschbuchs von vorher; das Buch liegt außerhalb und bleibt. */
      await laden().setJSON(schluessel, sicherung);
      if (standAlt) await laden().setJSON(L.LOESCHBUCH_STAND(raum), standAlt); else await laden().delete(L.LOESCHBUCH_STAND(raum));
      const KB = await import("../server/lib/kontowiderrufbuch.mjs");
      const WB = await import("../server/lib/widerrufbuch.mjs");
      await KB.kontobuchGeprueft(laden()); await WB.buchGeprueft(laden());
      process.env.CENTRIC_LOESCHBUCH = "true";
      expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
      expect(await H.planhistorieLesen(laden(), raum, "m1")).toEqual(soll.map((e) => expect.objectContaining({ id: e.id, personen: e.personen })));
      /* Ein neuer Import nach der Löschung bleibt (neue Kennung), auch beim erneuten Zurückspielen. */
      const b = await L.loeschbuchGeprueft(laden());
      const neu = { ...sicherung.eintraege[0], id: "neu" };
      expect(L.planhistorieBereinigen(b, raum, "m1", [neu]).entfernt).toBe(0);
      expect(JSON.stringify(b)).not.toContain(raum);
    } finally { delete process.env.CENTRIC_LOESCHBUCH; L.loeschbuchErfassungSetzen(undefined); L.loeschbuchVergessen(); }
  });

  it("Ansicht: Tage lesbar, keine Eingabefelder, Prüftermin gekennzeichnet", () => {
    const html = renderToStaticMarkup(React.createElement(PlanhistorieListe, { personen: [{ id: "a1", vorname: "Test", nachname: "Person" }],
      eintraege: [{ id: "e", von: "2023-01-01", bis: "2023-01-31", angelegtAm: "2026-12-13T10:00:00Z", pruefTermin: "2025-01-31", pruefFaellig: true,
        personen: [{ personId: "a1", tage: [["2023-01-02", "-"], ["2023-01-03", "?"]] }] }] }));
    expect(html).toContain("02.01.2023: frei");
    expect(html).toContain("nicht übernommen");
    expect(html).toContain("Prüftermin erreicht");
    expect(html).not.toMatch(/<input|<select|<textarea|Löschen<\/button>/);
    expect(H.pruefTermin("2024-02-29")).toBe("2026-02-28");
  });

  it("Unlesbare Planhistorie: BESTAND_UNLESBAR, 503 fail-closed ohne Teilausgabe und ohne falschen Erfolgs-Eintrag", async () => {
    const { raum, t } = await neuerRaum();
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spurStore = getStore({ name: "centric-spur" });
    const tag = new Date().toISOString().slice(0, 10);
    const vor = (await spurStore.list({ prefix: `${tag}/vollausgabe/` })).blobs.length;
    await laden().setJSON(H.planhistorieSchluessel(raum, "m1"), { v: 1, mandantId: "m1", eintraege: "beschaedigt" });
    await expect(H.planhistorieLesen(laden(), raum, "m1")).rejects.toMatchObject({ code: "BESTAND_UNLESBAR" });
    const ph = await api(t.LT);
    expect(ph).toMatchObject({ status: 503, code: "VORUEBERGEHEND" });
    expect(ph.eintraege).toBeUndefined();
    const vaFr = await vollausgabeFreigabeEinrichten(laden(), { raum, mandantId: "m1" });
    const va = await bestandWeg(t.LT, `vollausgabe?${vaFr.qs}`);
    expect(va).toMatchObject({ status: 503, code: "BESTAND_UNLESBAR" });
    expect(va.bestand).toBeUndefined();
    const nach = (await spurStore.list({ prefix: `${tag}/vollausgabe/` })).blobs.length;
    expect(nach).toBe(vor);
  });
});
