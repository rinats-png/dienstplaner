/* ==========================================================================
   PB-29 — Mitbestimmungs-Workflow: HTTP-Weg GET/POST /api/mitbestimmung (server/funktionen/mitbestimmung.mjs,
   server/lib/mitbestimmung-weg.mjs). Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW: nur genau „true“; Vorgabe aus.

   R  Reiner Weg: Lebenslauf, Rollentrennung, Geltungsbereich, Hash-Drift, keine Fristfiktion, Roundtrip der Hash-Kette.
   H  Echte Handler: Schalter (404), Rechte (401/403/405), Sichtbarkeit von Entwürfen, Ablage, Protokoll, Raumlöschung.
   Synthetische Daten. Keine rechtlich oder finanziell zwingende Schranke wird berührt.
   ========================================================================== */
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  mitbestimmungAktion, akteurAusSitzung, vorgaengeSichtbar, mitbestimmungSchluessel, MITBESTIMMUNG_PRAEFIX, VORGAENGE_MAX,
} from "../server/lib/mitbestimmung-weg.mjs";
import { pruefeWorkflowVerlauf, gegenstandSnapshotHash } from "../server/lib/mitbestimmung-workflow.mjs";
import { mitbestimmungWorkflowSchalterAn } from "../server/lib/schalter.mjs";

const SCHALTER = "CENTRIC_MITBESTIMMUNG_WORKFLOW";
const WIRT = "127.0.0.1:3000";
const T0 = new Date("2026-12-10T09:00:00Z");
const an = () => { process.env[SCHALTER] = "true"; };
afterEach(() => { delete process.env[SCHALTER]; });

const LEITUNG = akteurAusSitzung({ rolle: "leitung", person: "l1", einheit: null });
const BR = akteurAusSitzung({ rolle: "betriebsrat", person: null, einheit: "ALLE" });
const BR_E1 = akteurAusSitzung({ rolle: "betriebsrat", person: null, einheit: "e1" });
const BR_UNKLAR = akteurAusSitzung({ rolle: "betriebsrat", person: null, einheit: null });
const PLANER = akteurAusSitzung({ rolle: "planer", person: "p1", einheit: null });
const SNAP = { regel: "Ruhezeit 11 h", fassung: 3 };
const ANLEGEN = { aktion: "anlegen", gegenstand: "regelwerk", titel: "Ruhezeitregel", geltungsbereich: "ALLE", snapshot: SNAP, fristBis: "2026-12-31" };
let n = 0;
const ctx = (akteur) => ({ akteur, jetzt: T0, id: `mb-test-${++n}` });
/** Eine Aktion; schlägt sie fehl, bricht der Test mit der Absage ab. */
const ok = (liste, rumpf, akteur) => {
  const r = mitbestimmungAktion(liste, rumpf, ctx(akteur));
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r;
};
const HASH = gegenstandSnapshotHash(SNAP);

describe("S Schalter", () => {
  it("nur genau „true“ schaltet ein", () => {
    for (const w of [undefined, "", "false", "1", "TRUE", " true", "true ", "an", "ja"]) {
      if (w === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = w;
      expect(mitbestimmungWorkflowSchalterAn(), String(w)).toBe(false);
    }
    an();
    expect(mitbestimmungWorkflowSchalterAn()).toBe(true);
  });
  it("die Konstante des Fachkerns bleibt aus: der Schalter kommt nur aus der Umgebung", async () => {
    const k = await import("../server/lib/mitbestimmung-workflow.mjs");
    expect(k.CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
    expect(k.GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
  });
});

describe("R Reiner Weg", () => {
  beforeEach(an);
  it("Lebenslauf bis „wirksam“; die Hash-Kette bleibt nach dem JSON-Roundtrip der Ablage gültig", () => {
    let liste = ok([], ANLEGEN, LEITUNG).liste;
    const id = liste[0].id;
    const schritt = (akteur, rumpf) => {
      liste = JSON.parse(JSON.stringify(ok(liste, { aktion: "uebergang", id, aktuellerSnapshotHash: HASH, ...rumpf }, akteur).liste));
    };
    schritt(LEITUNG, { zielStatus: "vorgelegt" });
    schritt(BR, { zielStatus: "stellungnahme" });
    schritt(BR, { zielStatus: "zugestimmt", begruendung: "Einverstanden" });
    schritt(BR, { zielStatus: "wirksam" });
    expect(liste[0].status).toBe("wirksam");
    expect(liste[0].verlauf).toHaveLength(5);
    expect(pruefeWorkflowVerlauf(liste[0]).ok).toBe(true);
    expect(vorgaengeSichtbar(liste, BR, "2026-12-11")[0].verlaufGueltig).toBe(true);
  });

  it("Auflagen: wirksam erst nach dokumentierter Erfüllung, nur durch die Vertretung bestätigt", () => {
    let liste = ok([], ANLEGEN, LEITUNG).liste;
    const id = liste[0].id;
    const u = (akteur, rumpf) => mitbestimmungAktion(liste, { aktion: "uebergang", id, aktuellerSnapshotHash: HASH, ...rumpf }, ctx(akteur));
    for (const [a, z] of [[LEITUNG, "vorgelegt"], [BR, "stellungnahme"]]) liste = u(a, { zielStatus: z }).liste;
    liste = u(BR, { zielStatus: "mit_auflagen", auflagen: [{ id: "A1", text: "Dienstplan 14 Tage vorher aushängen" }] }).liste;
    const zuFrueh = u(BR, { zielStatus: "wirksam" });
    expect([zuFrueh.ok, zuFrueh.code, zuFrueh.status]).toEqual([false, "AUFLAGEN_OFFEN", 409]);
    liste = ok(liste, { aktion: "auflage", id, auflageId: "A1", nachweis: "Aushang vom 10.12.", aktuellerSnapshotHash: HASH }, LEITUNG).liste;
    const leitungWirksam = u(LEITUNG, { zielStatus: "wirksam" });
    expect([leitungWirksam.ok, leitungWirksam.code]).toEqual([false, "ROLLENTRENNUNG"]);
    liste = u(BR, { zielStatus: "wirksam" }).liste;
    expect(liste[0].status).toBe("wirksam");
  });

  it("Rollentrennung: Leitung stimmt nie zu, die Vertretung legt nie an; Planung schreibt nichts (fail-closed)", () => {
    expect(mitbestimmungAktion([], ANLEGEN, ctx(BR))).toMatchObject({ ok: false, code: "ROLLENTRENNUNG", status: 403 });
    expect(mitbestimmungAktion([], ANLEGEN, ctx(PLANER))).toMatchObject({ ok: false, code: "GELTUNGSBEREICH_UNKLAR", status: 403 });
    let liste = ok([], ANLEGEN, LEITUNG).liste;
    const id = liste[0].id;
    liste = ok(liste, { aktion: "uebergang", id, zielStatus: "vorgelegt" }, LEITUNG).liste;
    liste = ok(liste, { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH }, BR).liste;
    for (const ziel of ["zugestimmt", "abgelehnt"]) {
      const r = mitbestimmungAktion(liste, { aktion: "uebergang", id, zielStatus: ziel, aktuellerSnapshotHash: HASH }, ctx(LEITUNG));
      expect([r.ok, r.code, r.status], ziel).toEqual([false, "ROLLENTRENNUNG", 403]);
    }
  });

  it("Geltungsbereich: eine Einheit sieht und entscheidet nur ihre eigenen Vorgänge, „ALLE“ sieht alle, eine unklare Einheit nichts", () => {
    let liste = ok([], { ...ANLEGEN, geltungsbereich: "einheit:e2" }, LEITUNG).liste;
    liste = ok(liste, { ...ANLEGEN, titel: "Für E1", geltungsbereich: "einheit:e1" }, LEITUNG).liste;
    const [fremd, eigen] = liste;
    for (const v of [fremd, eigen]) liste = ok(liste, { aktion: "uebergang", id: v.id, zielStatus: "vorgelegt" }, LEITUNG).liste;
    expect(vorgaengeSichtbar(liste, BR_E1, "2026-12-11").map((v) => v.titel)).toEqual(["Für E1"]);
    expect(vorgaengeSichtbar(liste, BR, "2026-12-11")).toHaveLength(2);
    expect(vorgaengeSichtbar(liste, BR_UNKLAR, "2026-12-11")).toEqual([]);
    const r = mitbestimmungAktion(liste, { aktion: "uebergang", id: fremd.id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH }, ctx(BR_E1));
    expect([r.ok, r.code, r.status]).toEqual([false, "VORGANG_UNBEKANNT", 404]);
  });

  it("Entwürfe sieht die Vertretung nicht; Hash-Drift erzwingt einen neuen Vorgang", () => {
    let liste = ok([], ANLEGEN, LEITUNG).liste;
    const id = liste[0].id;
    expect(vorgaengeSichtbar(liste, BR, "2026-12-11")).toEqual([]);
    expect(vorgaengeSichtbar(liste, LEITUNG, "2026-12-11")).toHaveLength(1);
    const unbekannt = mitbestimmungAktion(liste, { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH }, ctx(BR));
    expect(unbekannt).toMatchObject({ ok: false, status: 404 });
    liste = ok(liste, { aktion: "uebergang", id, zielStatus: "vorgelegt" }, LEITUNG).liste;
    const drift = mitbestimmungAktion(liste, { aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: "0".repeat(64) }, ctx(BR));
    expect(drift).toMatchObject({ ok: false, code: "HASH_DRIFT", status: 409 });
  });

  it("Frist ohne Fiktion: nach Ablauf bleibt der Status; es wird nichts still zugestimmt", () => {
    let liste = ok([], ANLEGEN, LEITUNG).liste;
    liste = ok(liste, { aktion: "uebergang", id: liste[0].id, zielStatus: "vorgelegt" }, LEITUNG).liste;
    const sicht = vorgaengeSichtbar(liste, LEITUNG, "2027-03-01")[0];
    expect(sicht.frist).toMatchObject({ fristUeberschritten: true, genehmigtDurchZeitablauf: false, automatischWirksam: false });
    expect(sicht.status).toBe("vorgelegt");
  });

  it("Grenzen und Eingaben: Limit, Titel, Schnappschuss, unbekannte Aktion", () => {
    const voll = Array.from({ length: VORGAENGE_MAX }, (_, i) => ({ id: `v${i}` }));
    expect(mitbestimmungAktion(voll, ANLEGEN, ctx(LEITUNG))).toMatchObject({ ok: false, code: "LIMIT", status: 422 });
    expect(mitbestimmungAktion([], { ...ANLEGEN, titel: " " }, ctx(LEITUNG))).toMatchObject({ ok: false, code: "ANGABEN" });
    expect(mitbestimmungAktion([], { ...ANLEGEN, snapshot: { x: "a".repeat(9000) } }, ctx(LEITUNG))).toMatchObject({ ok: false, code: "SNAPSHOT_ZU_GROSS" });
    expect(mitbestimmungAktion([], { aktion: "loeschen" }, ctx(LEITUNG))).toMatchObject({ ok: false, code: "AKTION", status: 422 });
    expect(mitbestimmungAktion([], { ...ANLEGEN, snapshot: undefined }, ctx(LEITUNG))).toMatchObject({ ok: false, code: "SNAPSHOT_FEHLT" });
    expect(mitbestimmungAktion([], null, ctx(LEITUNG))).toMatchObject({ ok: false, status: 400 });
  });

  it("die Eingabeliste wird nie verändert; der Ablageschlüssel trägt den Raum und nur einen Hash der Betriebskennung", () => {
    const liste = [];
    const r = ok(liste, ANLEGEN, LEITUNG);
    expect(liste).toEqual([]);
    expect(r.liste).toHaveLength(1);
    const k = mitbestimmungSchluessel("raum-x", "mandant-geheim-42");
    expect(k.startsWith(`${MITBESTIMMUNG_PRAEFIX}raum-x:`)).toBe(true);
    expect(k).toMatch(/^mitbestimmung:raum-x:[0-9a-f]{64}$/);
    expect(k).not.toContain("mandant-geheim-42");
  });
});

describe("H Echte Handler", () => {
  let wurzel, zustand, laden, handler, sitzungAnlegen, B, G, raumNr = 0, nr = 0;
  const anfrage = async (pfad, { methode = "GET", rumpf, token, mod = handler } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.93.${Math.floor(nr / 250) % 250}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await mod(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    const roh = await a.text();
    let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
    return { ...d, status: a.status, roh, kopf: a.headers };
  };
  const person = (id, rolle) => ({ id, rolle, vorname: `V${id}`, nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
    personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] });
  const mandant = () => ({ id: "m1", name: "Haus m1", branche: "pflege", bundesland: "BE", status: "aktiv",
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: ["F", "-"], anker: "2026-01-05", einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [],
    personen: [person("l1", "leitung"), person("a1", "mitarbeiter")],
    abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstempeln: {}, protokoll: [] });
  const neuerRaum = async () => {
    const raum = `mbweg-${++raumNr}`;
    await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [mandant()] })), { durch: "Pruefung" });
    const s = async (rolle, personId, einheit = null) => (await sitzungAnlegen({ bestand: raum, name: `V ${rolle}`, rolle, person: personId, betrieb: 0,
      mandantId: "m1", einheit }, 3600 * 1000)).token;
    return { raum, l1: await s("leitung", "l1"), br: await s("betriebsrat", null, "ALLE"), a1: await s("mitarbeiter", "a1"),
      betreiber: await s("betreiber", null) };
  };
  const liste = async (raum) => (await laden().get(mitbestimmungSchluessel(raum, "m1"), { type: "json" }))?.vorgaenge ?? [];

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-mbweg-"));
    zustand = `${wurzel}-zustand`;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustand;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    expect(schutz.GRENZEN.mitbestimmung, "eigene Bremse").toBeTruthy();
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    handler = (await import("../server/funktionen/mitbestimmung.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    G = await import("../server/lib/gestalt.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  }, 120000);
  afterAll(async () => {
    for (const d of [wurzel, zustand]) if (d) await rm(d, { recursive: true, force: true });
    delete process.env.CENTRIC_ZUSTAND;
  });

  it("Schalter aus (Vorgabe und jeder andere Wert): 404 wie ein unbekannter Weg, nichts wird gelesen oder geschrieben", async () => {
    const mod = await import("../server/funktionen/mitbestimmung.mjs");
    const x = await neuerRaum();
    for (const w of [undefined, "", "1", "TRUE", " true", "an"]) {
      if (w === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = w;
      expect(mod.config.aktiv(), String(w)).toBe(false);
      const g = await anfrage("/api/mitbestimmung", { token: x.l1 });
      expect([g.status, g.fehler], String(w)).toEqual([404, "Gibt es nicht."]);
      const p = await anfrage("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: ANLEGEN });
      expect(p.status, String(w)).toBe(404);
    }
    expect(await liste(x.raum)).toEqual([]);
    an();
    expect(mod.config.aktiv()).toBe(true);
    expect(mod.config.path).toBe("/api/mitbestimmung");
  }, 60000);

  it("Rechte: ohne Sitzung 401; Beschäftigte, Betreiber 403; falsche Methode 405; fremder Pfad 404", async () => {
    an();
    const x = await neuerRaum();
    expect((await anfrage("/api/mitbestimmung")).status).toBe(401);
    expect((await anfrage("/api/mitbestimmung", { token: x.a1 })).status).toBe(403);
    expect((await anfrage("/api/mitbestimmung", { methode: "POST", token: x.a1, rumpf: ANLEGEN })).status).toBe(403);
    expect((await anfrage("/api/mitbestimmung", { token: x.betreiber })).status).toBe(403);
    expect((await anfrage("/api/mitbestimmung", { methode: "PUT", token: x.l1 })).status).toBe(405);
    expect((await anfrage("/api/mitbestimmung/x", { token: x.l1 })).status).toBe(404);
    expect(await liste(x.raum)).toEqual([]);
  }, 60000);

  it("Lebenslauf über HTTP: Entwurf bleibt der Vertretung verborgen; Entscheidung nur durch die Vertretung; Ablage und Protokoll", async () => {
    an();
    const x = await neuerRaum();
    const rumpf = (r) => ({ methode: "POST", rumpf: r });
    const neu = await anfrage("/api/mitbestimmung", { ...rumpf(ANLEGEN), token: x.l1 });
    expect(neu.status, neu.roh).toBe(200);
    expect(neu.kopf.get("cache-control")).toBe("no-store");
    const id = neu.vorgang.id;
    expect(id).toMatch(/^mb-/);
    expect(neu.vorgang.status).toBe("entwurf");

    expect((await anfrage("/api/mitbestimmung", { token: x.br })).vorgaenge).toEqual([]);
    expect((await anfrage("/api/mitbestimmung", { token: x.l1 })).vorgaenge).toHaveLength(1);
    const unsichtbar = await anfrage("/api/mitbestimmung", { ...rumpf({ aktion: "uebergang", id, zielStatus: "stellungnahme", aktuellerSnapshotHash: HASH }), token: x.br });
    expect(unsichtbar.status).toBe(404);

    const vorgelegt = await anfrage("/api/mitbestimmung", { ...rumpf({ aktion: "uebergang", id, zielStatus: "vorgelegt" }), token: x.l1 });
    expect(vorgelegt.status, vorgelegt.roh).toBe(200);
    expect((await anfrage("/api/mitbestimmung", { token: x.br })).vorgaenge.map((v) => v.id)).toEqual([id]);

    const stell = { aktion: "uebergang", id, aktuellerSnapshotHash: HASH };
    expect((await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, zielStatus: "stellungnahme" }), token: x.l1 })).status).toBe(403);
    expect((await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, zielStatus: "stellungnahme" }), token: x.br })).status).toBe(200);
    const drift = await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, aktuellerSnapshotHash: "f".repeat(64), zielStatus: "zugestimmt" }), token: x.br });
    expect([drift.status, drift.code]).toEqual([409, "HASH_DRIFT"]);
    const leitungStimmt = await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, zielStatus: "zugestimmt" }), token: x.l1 });
    expect([leitungStimmt.status, leitungStimmt.code]).toEqual([403, "ROLLENTRENNUNG"]);
    expect((await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, zielStatus: "zugestimmt" }), token: x.br })).vorgang.status).toBe("zugestimmt");
    expect((await anfrage("/api/mitbestimmung", { ...rumpf({ ...stell, zielStatus: "wirksam" }), token: x.br })).vorgang.status).toBe("wirksam");

    const abgelegt = await liste(x.raum);
    expect(abgelegt).toHaveLength(1);
    expect(abgelegt[0].verlauf).toHaveLength(5);
    expect(pruefeWorkflowVerlauf(abgelegt[0]).ok).toBe(true);
    const gesehen = (await anfrage("/api/mitbestimmung", { token: x.br })).vorgaenge[0];
    expect([gesehen.status, gesehen.verlaufGueltig, gesehen.frist.automatischWirksam]).toEqual(["wirksam", true, false]);
  }, 120000);

  it("fehlerhafte Rümpfe: 400 (kein JSON, Liste), 422 (unbekannte Aktion); ein zu großer Rumpf wird nicht angenommen", async () => {
    an();
    const x = await neuerRaum();
    const roh = (text) => handler(new Request(`http://${WIRT}/api/mitbestimmung`, { method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${x.l1}`, "x-forwarded-for": "10.94.0.1" }, body: text }), {});
    expect((await roh("{kaputt")).status).toBe(400);
    expect((await roh("[]")).status).toBe(400);
    expect((await roh(JSON.stringify({ x: "a".repeat(17000) }))).status).toBe(400);
    expect((await anfrage("/api/mitbestimmung", { methode: "POST", token: x.l1, rumpf: { aktion: "loeschen" } })).status).toBe(422);
    expect(await liste(x.raum)).toEqual([]);
  }, 60000);
});

describe("Z Einbindung", () => {
  const lies = (rel) => readFile(new URL(`../${rel}`, import.meta.url), "utf8");
  it("Raumlöschung räumt den Schlüssel auf; Bremse ist eingetragen; Weg ist nicht tarifgebunden", async () => {
    expect(await lies("server/lib/raumloeschung.mjs")).toContain("praefixWeg(`mitbestimmung:${raum}:`)");
    expect(await lies("server/lib/schutz.mjs")).toMatch(/mitbestimmung: \{ versuche: 30, fenster: 60, sperre: 60 \}/);
    const weg = (await lies("server/funktionen/mitbestimmung.mjs")).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(weg).not.toMatch(/tarifWegPruefen|tarifzugriff/);
  });
});
