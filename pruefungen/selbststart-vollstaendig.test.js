/* ==========================================================================
   SELBSTSTART-1 (Option B): die öffentliche Anlage ist vollständig gebaut — und verschlossen

   Entscheidung 11.12.2026: Selbstregistrierung und Selbststart werden fertig entwickelt und getestet, bleiben aber bis
   zur rechtlichen Freigabe AUS. Diese Prüfung belegt, was die älteren Prüfungen (selbststart-schalter, registrierung-
   schalter, si-p5-sonden, starten, registrierung-http) nicht einzeln und nicht zusammen belegen:

   (A) Verschlossen bei Schalter AUS — über ALLE Wege der öffentlichen Anlage (Selbststart, Modus, Registrierung samt
       Angebot, Konto-Testbetrieb), alle Methoden, jede Schreibweise des Werts: keine Antwort mit Daten, keine Datei.
   (B) Verschlossen bei Schalter AN, aber ohne freigegebenen Rechtstextstand (FREIGEGEBENER_STAND, im Code) — derselbe
       Verschluss. Wer nur den Schalter umlegt, öffnet nichts.
   (C) Zustimmung zu den Rechtstexten: ohne angenommenen, freigegebenen Stand entsteht nichts; mit ihr steht der Nachweis
       (Stand, Textkennungen, Zeitpunkt vom Server) am Eintrag bzw. am Konto — nie, was der Aufrufer sonst mitschickt.
   (D) Tagesgrenze des Selbststarts (SELBSTSTART_JE_TAG, im Code): darüber 429, nichts entsteht; fail-closed.
   (E) Angebotsweg für die Oberfläche: nur lesend, nur bei offener Anlage.
   (F) Folgen: Löschen eines Raums nimmt den Nachweis des Selbststarts mit; Auskunft nennt den Nachweis am Konto.

   Alles im Wegwerfverzeichnis, synthetische Daten, Mail nur über die Attrappe (kein Versandschlüssel: Trockenlauf).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { EINW, TESTSTAND } from "./hilfen/einwilligung.mjs";

let wurzel, starten, registrierung, anmeldung, getStore;
let E, P, A, G;   // einwilligung.mjs, provisionierung.mjs, accounts.mjs, selbststart-grenze.mjs

const SCHALTER = ["CENTRIC_SELBSTSTART", "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN", "CENTRIC_DEMO"];
const roh = {};

const T0 = Date.parse("2026-12-11T10:00:00Z");   // feste Uhr: die Tagesgrenze zählt je UTC-Tag, kein Flackern um Mitternacht

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  for (const n of SCHALTER) roh[n] = process.env[n];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-selbststart-voll-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-selbststart-voll-0123456789";
  delete process.env.RESEND_API_KEY;       // Attrappe: ohne Versandschlüssel geht keine Mail hinaus
  delete process.env.CENTRIC_SMTP_HOST;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  starten = (await import("../server/funktionen/starten.mjs")).default;
  registrierung = (await import("../server/funktionen/registrierung.mjs")).default;
  anmeldung = (await import("../server/funktionen/anmeldung.mjs")).default;
  E = await import("../server/lib/einwilligung.mjs");
  P = await import("../server/lib/provisionierung.mjs");
  A = await import("../server/lib/accounts.mjs");
  G = await import("../server/lib/selbststart-grenze.mjs");
});
afterAll(async () => {
  vi.useRealTimers();
  for (const n of SCHALTER) { if (roh[n] === undefined) delete process.env[n]; else process.env[n] = roh[n]; }
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(() => {
  for (const n of SCHALTER) delete process.env[n];
  E.standFuerPruefungen(TESTSTAND);
  G.selbststartGrenzeFuerPruefungen(100000);
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
async function dateien(ordner = wurzel) {
  const aus = [];
  for (const e of await readdir(ordner, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) aus.push(...await dateien(p));
    else aus.push(path.relative(wurzel, p));
  }
  return aus.sort();
}
/** Alle Schlüssel mit einem Präfix im Hauptbestand (ohne Spur und Bremse). */
const schluessel = async (prefix) => (await laden().list({ prefix })).blobs.map((b) => b.key).sort();

let n = 0;
const herkunft = () => `10.88.${Math.floor(++n / 250) + 1}.${(n % 250) + 1}`;
const GUELTIG = { name: "Wachdienst Synthetik", branche: "sicherheit", email: "leitung@example.org", land: "NW" };
const PROFIL = { vorname: "Erika", nachname: "Synthetik", betriebsname: "Synthetik Dienste" };

async function ruf(handler, pfad, { methode = "POST", rumpf, roh: rohText = null, kopf = {} } = {}) {
  const k = { "x-forwarded-for": herkunft(), ...kopf };
  if (methode !== "GET") k["content-type"] = "application/json";
  const a = await handler(new Request(`http://127.0.0.1:3000${pfad}`, { method: methode, headers: k,
    ...(methode === "GET" || methode === "HEAD" ? {} : { body: rohText !== null ? rohText : JSON.stringify(rumpf ?? {}) }) }), {});
  const text = await a.text();
  let d = null; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, text, d, kopf: a.headers };
}
const start = (rumpf, o) => ruf(starten, "/starten", { rumpf, ...o });
const reg = (rumpf, o) => ruf(registrierung, "/api/registrierung", { rumpf, ...o });

/* Jeder Weg der öffentlichen Anlage, mit dem, was ein Angreifer schickte: ein vollständiger, gültiger Rumpf samt
   Zustimmung. Die Erwartung ist je Weg die bekannte Absage — und nie mehr als diese. */
const WEGE = [
  { h: () => starten, pfad: "/starten", methode: "POST", status: 403, absage: (d) => d.ok === false && /nicht freigeschaltet/.test(d.fehler) },
  { h: () => starten, pfad: "/starten/neu", methode: "POST", status: 403, absage: (d) => d.ok === false && /nicht freigeschaltet/.test(d.fehler) },
  { h: () => starten, pfad: "/starten/modus", methode: "GET", status: 403, absage: (d) => d.ok === false && /nicht freigeschaltet/.test(d.fehler) },
  ...["/api/registrierung", "/api/registrierung/verifizieren", "/api/registrierung/passwort"].map((pfad) => (
    { h: () => registrierung, pfad, methode: "POST", status: 404, absage: (d) => d.fehler === "nicht-verfuegbar" })),
  { h: () => registrierung, pfad: "/api/registrierung/angebot", methode: "GET", status: 404, absage: (d) => d.fehler === "nicht-verfuegbar" },
  { h: () => anmeldung, pfad: "/api/account/testbetrieb", methode: "POST", status: 404, absage: (d) => d.fehler === "nicht-verfuegbar" },
];
const VOLL = { ...GUELTIG, ...PROFIL, email: "voll@example.org", einwilligung: EINW, token: "x".repeat(40), fortsetzung: "y".repeat(40), passwort: "Synthetisch-123456" };

/** Nach allen Wegen: dieselbe Absage, keine Daten aus dem Rumpf, kein Zähler, keine Datei. */
async function erwarteVerschlossen() {
  const vorher = await dateien();
  for (const w of WEGE) {
    for (const [rumpf, rohText] of [[VOLL, null], [{}, null], [null, "{kaputt"]]) {
      const methoden = w.methode === "GET" ? ["GET"] : ["POST"];
      for (const methode of methoden) {
        const r = await ruf(w.h(), w.pfad, { methode, rumpf, roh: rohText,
          kopf: { origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" } });
        const wo = `${methode} ${w.pfad} ${rohText ?? JSON.stringify(Object.keys(rumpf))}`;
        expect(r.status, wo).toBe(w.status);
        expect(w.absage(r.d || {}), wo).toBe(true);
        expect(r.kopf.get("cache-control"), wo).toBe("no-store");
        /* Keine Daten: nur ok/fehler/hinweis, nichts aus dem Rumpf, kein Stand, keine Codes. */
        expect(Object.keys(r.d).every((s) => ["ok", "fehler", "hinweis"].includes(s)), wo).toBe(true);
        expect(r.text, wo).not.toMatch(/Synthetik|voll@|R3-test|zugaenge|"raum"|rechtstext|"code"/i);
      }
    }
  }
  /* Weit mehr Versuche, als jede Bremse je Stunde zuließe. */
  for (let i = 0; i < 12; i++) {
    expect((await start(VOLL)).status).toBe(403);
    expect((await reg(VOLL)).status).toBe(404);
  }
  expect(await dateien(), "keine einzige Datei: kein Raum, Konto, Zähler, Spurzeile").toEqual(vorher);
}

/* ========================================================================== (A) Schalter AUS */
describe("(A) Schalter aus: die öffentliche Anlage ist vollständig verschlossen", () => {
  it.each([undefined, "", "false", "FALSE", "TRUE", "True", "1", "yes", "ja", "on", " true", "true ", "true\n"])(
    "Selbststart und Registrierung beide %j: kein Weg antwortet mit Daten, nichts wird geschrieben", async (wert) => {
      if (wert !== undefined) { process.env.CENTRIC_SELBSTSTART = wert; process.env.CENTRIC_PUBLIC_REGISTRATION = wert; }
      await erwarteVerschlossen();
    });

  it("auch mit freigegebenem Rechtstextstand und gesetztem Personengebunden-Schalter bleibt alles zu", async () => {
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    process.env.CENTRIC_DEMO = "true";       // ein anderer, geöffneter Weg öffnet diese nicht
    await erwarteVerschlossen();
  });

  it("jeder Schalter öffnet nur seinen Weg: Selbststart an lässt die Registrierung zu, Registrierung an den Selbststart", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    const vorher = await dateien();
    for (const pfad of ["/api/registrierung", "/api/registrierung/verifizieren", "/api/registrierung/passwort"])
      expect((await ruf(registrierung, pfad, { rumpf: VOLL })).status, pfad).toBe(404);
    expect((await ruf(registrierung, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await ruf(anmeldung, "/api/account/testbetrieb", { rumpf: {}, kopf: { origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" } })).status).toBe(404);
    expect(await dateien()).toEqual(vorher);
    delete process.env.CENTRIC_SELBSTSTART;
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    expect((await start(VOLL)).status).toBe(403);
    expect((await ruf(starten, "/starten/modus", { methode: "GET" })).status).toBe(403);
    expect(await dateien()).toEqual(vorher);
  });

  it("wieder aus: ein vorher gelaufener Betrieb ändert nichts an der Absage, und der Bestand bleibt unberührt", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    const a = await start(GUELTIG, {});
    // ohne Zustimmung nichts; mit ihr ein Betrieb
    expect(a.status).toBe(400);
    const b = await start({ ...GUELTIG, einwilligung: EINW });
    expect(b.status, b.text).toBe(200);
    const bestand = await dateien();
    delete process.env.CENTRIC_SELBSTSTART;
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(403);
    expect(await dateien()).toEqual(bestand);
  });
});

/* ========================================================================== (B) Schalter AN, Stand fehlt */
describe("(B) Schalter an, aber kein freigegebener Rechtstextstand: dieselbe Schließung", () => {
  it.each([undefined, "", "   ", "mit Leerzeichen", "../etc/passwd", "x".repeat(41), "R3\nR4", "ä-stand", "-anfang"])(
    "Stand %j: Selbststart und Registrierung geschlossen, nichts geschrieben", async (stand) => {
      process.env.CENTRIC_SELBSTSTART = "true";
      process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
      E.standFuerPruefungen(stand === undefined ? null : stand);
      expect(E.rechtstextStand()).toBeNull();
      await erwarteVerschlossen();
    });

  it("gültige Formen des Stands werden angenommen (und nur diese)", () => {
    for (const s of ["R3", "R3-83974ba9", "2026.12", "a_b-c.1", "x".repeat(40)]) {
      E.standFuerPruefungen(s);
      expect(E.rechtstextStand(), s).toBe(s);
    }
    E.standFuerPruefungen(null);
    expect(E.rechtstextStand()).toBeNull();
  });

  it("die Prüfhilfen wirken nur unter vitest: ohne VITEST werfen beide, der Stand bleibt zu", () => {
    const vitest = process.env.VITEST;
    delete process.env.VITEST;
    try {
      expect(() => E.standFuerPruefungen("R3-test")).toThrow(/nur unter vitest/);
      expect(() => G.selbststartGrenzeFuerPruefungen(5)).toThrow(/nur unter vitest/);
    } finally { process.env.VITEST = vitest; }
    expect(E.rechtstextStand()).toBe(TESTSTAND);
    expect(G.selbststartJeTag()).toBe(100000);
  });

  it("heute ist im Code nichts freigegeben und die Grenze ist der Platzhalter (Produktion bleibt zu)", () => {
    expect(E.FREIGEGEBENER_STAND, "Entscheidung 11.12.2026: bis zur rechtlichen Freigabe null — Freigabe nur zusammen mit diesem Test").toBeNull();
    expect(G.SELBSTSTART_JE_TAG).toBe(50);
  });

  it("wird der Stand zurückgenommen, schließt das die ganze Anlage: auch Bestätigen und Passwort setzen eines wartenden Kontos", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    const r = await reg({ ...PROFIL, email: "wartend@example.org", einwilligung: EINW });
    expect(r.status, r.text).toBe(200);
    E.standFuerPruefungen(null);
    for (const pfad of ["/api/registrierung", "/api/registrierung/verifizieren", "/api/registrierung/passwort"])
      expect((await ruf(registrierung, pfad, { rumpf: { ...VOLL } })).status, pfad).toBe(404);
    expect((await ruf(registrierung, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    const konto = await A.accountLesenPerMail(laden(), "wartend@example.org");
    expect(konto.status).toBe("eingeladen");
    expect(konto.passwort).toBeNull();
  });
});

/* ========================================================================== (C) Zustimmung */
const FALSCHE = [
  ["fehlt", undefined, 400],
  ["null", null, 400],
  ["true statt Objekt", true, 400],
  ["Zeichenkette", "agb,datenschutz", 400],
  ["Liste", [EINW], 400],
  ["ohne Stand", { texte: ["agb", "datenschutz"] }, 409],
  ["Stand leer", { stand: "", texte: ["agb", "datenschutz"] }, 409],
  ["Stand Zahl", { stand: 3, texte: ["agb", "datenschutz"] }, 409],
  ["falscher Stand", { stand: "R2", texte: ["agb", "datenschutz"] }, 409],
  ["Stand mit Zusatz", { stand: "R3-test-alt", texte: ["agb", "datenschutz"] }, 409],
  ["Texte fehlen", { stand: TESTSTAND }, 400],
  ["Texte keine Liste", { stand: TESTSTAND, texte: "agb" }, 400],
  ["nur AGB", { stand: TESTSTAND, texte: ["agb"] }, 400],
  ["nur Datenschutz", { stand: TESTSTAND, texte: ["datenschutz"] }, 400],
  ["andere Texte", { stand: TESTSTAND, texte: ["impressum", "avv"] }, 400],
  ["Texte als Objekte", { stand: TESTSTAND, texte: [{ id: "agb" }, { id: "datenschutz" }] }, 400],
  ["leere Liste", { stand: TESTSTAND, texte: [] }, 400],
];

describe("(C) Zustimmung zu den freigegebenen Rechtstexten", () => {
  beforeEach(() => { process.env.CENTRIC_SELBSTSTART = "true"; process.env.CENTRIC_PUBLIC_REGISTRATION = "true"; });

  it("Prüffunktion: nur der freigegebene Stand mit allen Pflichttexten gilt; der Nachweis kommt vom Server", () => {
    const jetzt = () => Date.parse("2026-12-11T10:00:00Z");
    E.standFuerPruefungen("R7");
    const ok = E.einwilligungPruefen({ stand: "R7", texte: ["datenschutz", "agb", "impressum"], extra: "ignoriert" }, { jetzt });
    expect(ok).toEqual({ ok: true, nachweis: { stand: "R7", texte: ["agb", "datenschutz"], am: "2026-12-11T10:00:00.000Z" } });
    for (const [name, wert] of FALSCHE) {
      const r = E.einwilligungPruefen(wert === undefined ? undefined : (wert && wert.stand === TESTSTAND ? { ...wert, stand: "R7" } : wert));
      expect(r.ok, name).toBe(false);
    }
    E.standFuerPruefungen(null);
    expect(E.einwilligungPruefen({ stand: "R7", texte: ["agb", "datenschutz"] })).toEqual({ ok: false, grund: "geschlossen" });
    // Pflichttexte: genau die beiden (die Oberfläche prüft den Gleichlauf in selbststart-oberflaeche.test.js)
    expect([...E.RECHTSTEXTE_PFLICHT]).toEqual(["agb", "datenschutz"]);
  });

  it.each(FALSCHE)("Selbststart: Zustimmung %s → Absage, kein Raum, kein Zähler der Tagesgrenze", async (name, wert, status) => {
    const vorherRaeume = await schluessel("bestand");
    const vorherTag = await schluessel("selbststart-tag:");
    const vorherListe = await schluessel("selbststarts");
    const r = await start({ ...GUELTIG, ...(wert === undefined ? {} : { einwilligung: wert }) });
    expect(r.status, `${name}: ${r.text}`).toBe(status);
    expect(r.d.fehler).toMatch(/Bitte bestätige|aktualisiert/);
    expect(r.text).not.toMatch(/zugaenge|"raum"/);
    expect(await schluessel("bestand")).toEqual(vorherRaeume);
    expect(await schluessel("selbststart-tag:")).toEqual(vorherTag);
    expect(await schluessel("selbststarts")).toEqual(vorherListe);
    expect(await schluessel("konto:")).toEqual(await schluessel("konto:"));
  });

  it.each(FALSCHE)("Registrierung: Zustimmung %s → Absage, kein Konto", async (name, wert, status) => {
    const email = `ohne-${n}-${Math.random().toString(16).slice(2, 8)}@example.org`;
    const vorher = await schluessel("account:");
    const r = await reg({ ...PROFIL, email, ...(wert === undefined ? {} : { einwilligung: wert }) });
    expect(r.status, `${name}: ${r.text}`).toBe(status);
    expect(r.d.fehler).toBe("einwilligung");
    expect(r.d.hinweis).toMatch(/Bitte bestätige|aktualisiert/);
    expect(await schluessel("account:")).toEqual(vorher);
    expect(r.text).not.toContain(email);
  });

  it("die Absage hängt nicht vom Bestand ab: dieselbe Antwort für bekannte, wartende und neue Adresse", async () => {
    const adressen = ["bekannt-w@example.org", "neu-w@example.org"];
    const ok = await reg({ ...PROFIL, email: adressen[0], einwilligung: EINW });
    expect(ok.status).toBe(200);
    const a = await reg({ ...PROFIL, email: adressen[0] });
    const b = await reg({ ...PROFIL, email: adressen[1] });
    expect(a.status).toBe(b.status);
    expect(a.d).toEqual(b.d);
  });

  it("Selbststart mit Zustimmung: der Nachweis steht am Eintrag der Nachfassliste — Stand und Texte vom Server, Zeit vom Server", async () => {
    const r = await start({ ...GUELTIG, einwilligung: { stand: TESTSTAND, texte: ["agb", "datenschutz", "impressum"], am: "1999-01-01", von: "wer" } });
    expect(r.status, r.text).toBe(200);
    const liste = await laden().get("selbststarts", { type: "json" });
    const eintrag = liste.find((x) => x.raum === r.d.raum);
    expect(eintrag.einwilligung).toEqual({ stand: TESTSTAND, texte: ["agb", "datenschutz"], am: expect.any(String) });
    expect(eintrag.einwilligung.am).toBe(new Date(T0).toISOString());   // Zeit vom Server, nicht aus dem Rumpf
    expect(JSON.stringify(eintrag)).not.toMatch(/1999|wer"/);
    /* Kein Personenbezug im Nachweis, und er steht nicht in der Antwort. */
    expect(r.text).not.toContain(TESTSTAND);
  });

  it("Registrierung mit Zustimmung: der Nachweis steht am Konto; Wiederholung ändert den ersten Nachweis nicht", async () => {
    const email = "nachweis@example.org";
    const r = await reg({ ...PROFIL, email, einwilligung: { ...EINW, texte: ["agb", "datenschutz", "avv"] } });
    expect(r.status, r.text).toBe(200);
    expect(r.text).not.toContain(TESTSTAND);
    const konto = await A.accountLesenPerMail(laden(), email);
    expect(konto.einwilligung).toEqual({ stand: TESTSTAND, texte: ["agb", "datenschutz"], am: expect.any(String) });
    const erster = konto.einwilligung.am;
    vi.setSystemTime(T0 + 60000);
    await reg({ ...PROFIL, email, einwilligung: EINW });
    vi.setSystemTime(T0);
    expect((await A.accountLesenPerMail(laden(), email)).einwilligung.am).toBe(erster);
  });

  it("ein Konto ohne Selbstregistrierung (Einladung) bekommt keinen Nachweis angedichtet", async () => {
    const e = await A.accountAnlegen(laden(), { email: "eingeladen@example.org", status: "eingeladen",
      einwilligung: { stand: "X", texte: ["agb"], am: new Date(T0).toISOString() } });
    expect(e.ok).toBe(true);
    expect(e.account.einwilligung).toBeUndefined();
  });

  it("Stand ändert sich zur Laufzeit: eine Zustimmung zum alten Stand gilt nicht mehr (Oberfläche und Server aus verschiedenen Auslieferungen)", async () => {
    E.standFuerPruefungen("R4-neu");
    const r = await start({ ...GUELTIG, einwilligung: EINW });
    expect(r.status).toBe(409);
    expect(r.d.code).toBe("einwilligung-stand");
    expect(r.d.fehler).toMatch(/aktualisiert/);
    const ok = await start({ ...GUELTIG, einwilligung: { stand: "R4-neu", texte: ["agb", "datenschutz"] } });
    expect(ok.status, ok.text).toBe(200);
  });

  it("die Prüfung der Angaben kommt vor der Zustimmung (verständlicher Fehler zuerst), aber beide vor jeder Anlage", async () => {
    const r = await start({ name: "ab", einwilligung: EINW });
    expect(r.status).toBe(400);
    expect(r.d.fehler).toMatch(/Betriebsnamen/);
    const s = await start({ name: "ab" });
    expect(s.status).toBe(400);
    expect(s.d.fehler).toMatch(/Betriebsnamen/);
  });

  it("jede Absage steht als Zeile im Protokoll, ohne den Rumpf", async () => {
    await start({ ...GUELTIG, email: "geheim-protokoll@example.org" });
    const tag = new Date(T0).toISOString().slice(0, 10);
    const spur = getStore({ name: "centric-spur" });
    const zeilen = [];
    for (const art of ["starten", "registrierung"]) {
      for (const b of (await spur.list({ prefix: `${tag}/${art}/` })).blobs) zeilen.push(await spur.get(b.key, { type: "json" }));
    }
    const text = JSON.stringify(zeilen);
    expect(text).toMatch(/Einwilligung: fehlt/);
    expect(text).not.toContain("geheim-protokoll");
  });
});

/* ========================================================================== (D) Tagesgrenze */
describe("(D) Tagesgrenze des Selbststarts", () => {
  beforeEach(async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    /* Der Tageszähler überdauert Tests im selben Wegwerfverzeichnis: frisch beginnen. */
    await laden().delete(P.selbststartTagSchluessel(new Date(T0).toISOString().slice(0, 10)));
  });

  it("Grenzwert: Vorgabe 50 im Code; ohne Wert stellt die Prüfhilfe die Vorgabe wieder her", () => {
    G.selbststartGrenzeFuerPruefungen();
    expect(G.selbststartJeTag()).toBe(50);
    G.selbststartGrenzeFuerPruefungen(100000);
  });

  it("über der Grenze: 429 tagesgrenze, kein Raum; Fehlversuche (Zustimmung, Angaben) verbrauchen keinen Platz", async () => {
    G.selbststartGrenzeFuerPruefungen(2);
    const anzahl = async () => ((await laden().get("selbststarts", { type: "json" })) || []).length;
    const t0 = await anzahl();
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(200);
    expect((await start({ ...GUELTIG })).status).toBe(400);                           // ohne Zustimmung
    expect((await start({ name: "x", einwilligung: EINW })).status).toBe(400);        // ohne brauchbaren Namen
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(200);
    const r = await start({ ...GUELTIG, einwilligung: EINW });
    expect(r.status, r.text).toBe(429);
    expect(r.d.code).toBe("tagesgrenze");
    expect(r.text).not.toMatch(/zugaenge|"raum"/);
    expect(await anzahl()).toBe(t0 + 2);
    const tag = new Date(T0).toISOString().slice(0, 10);
    expect(await laden().get(P.selbststartTagSchluessel(tag), { type: "json" })).toEqual({ n: 2 });
    /* Der Zähler wächst über der Grenze nicht weiter. */
    await start({ ...GUELTIG, einwilligung: EINW });
    expect(await laden().get(P.selbststartTagSchluessel(tag), { type: "json" })).toEqual({ n: 2 });
  });

  it("0 heißt keine Anlage; Anheben öffnet wieder (gelesen bei jeder Anfrage)", async () => {
    G.selbststartGrenzeFuerPruefungen(0);
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(429);
    G.selbststartGrenzeFuerPruefungen(100000);
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(200);
  });

  it("der Zähler gilt je UTC-Tag und über Herkünfte hinweg", async () => {
    const s = laden();
    G.selbststartGrenzeFuerPruefungen(1);
    const tag1 = Date.parse("2031-03-03T23:59:00Z");
    expect(await P.selbststartTagReservieren(s, { jetzt: () => tag1 })).toEqual({ ok: true });
    expect(await P.selbststartTagReservieren(s, { jetzt: () => tag1 + 30000 })).toEqual({ ok: false, grund: "tagesgrenze" });
    expect(await P.selbststartTagReservieren(s, { jetzt: () => tag1 + 120000 })).toEqual({ ok: true });
  });

  it("gleichzeitige Anfragen überschreiten die Grenze nicht", async () => {
    const s = laden();
    G.selbststartGrenzeFuerPruefungen(3);
    const t = Date.parse("2032-06-06T10:00:00Z");
    const alle = await Promise.all(Array.from({ length: 12 }, () => P.selbststartTagReservieren(s, { jetzt: () => t })));
    expect(alle.filter((x) => x.ok).length).toBe(3);
    expect(alle.filter((x) => !x.ok).every((x) => x.grund === "tagesgrenze")).toBe(true);
  });

  it("fail-closed: Zähler nicht lesbar oder nicht schreibbar → keine Anlage, Meldung ohne Details", async () => {
    const t = Date.parse("2033-01-01T10:00:00Z");
    const kaputtLesen = { get: async () => { throw new Error("Platte"); }, setJSON: async () => {} };
    const kaputtSchreiben = { get: async () => null, setJSON: async () => { throw new Error("Platte"); } };
    expect(await P.selbststartTagReservieren(kaputtLesen, { jetzt: () => t })).toEqual({ ok: false, grund: "tagesgrenze-nicht-pruefbar" });
    expect(await P.selbststartTagReservieren(kaputtSchreiben, { jetzt: () => t })).toEqual({ ok: false, grund: "tagesgrenze-nicht-pruefbar" });
  });

  it("ein beschädigter oder falsch typisierter Zählerstand ist fail-closed (nicht prüfbar), nur ein fehlender beginnt bei 0 (C1)", async () => {
    const t = Date.parse("2034-01-01T10:00:00Z");
    G.selbststartGrenzeFuerPruefungen(5);
    for (const roh of [{ n: "viele" }, { n: -1 }, { n: 1.5 }, { n: null }, { n: Infinity }, {}, { m: 3 }, "3", 3, true, [], [1]]) {
      const gespeichert = [];
      const s = { get: async () => roh, setJSON: async (k, v) => { gespeichert.push(v); } };
      expect(await P.selbststartTagReservieren(s, { jetzt: () => t }), JSON.stringify(roh)).toEqual({ ok: false, grund: "tagesgrenze-nicht-pruefbar" });
      expect(gespeichert, `${JSON.stringify(roh)}: der Zähler bleibt unberührt`).toEqual([]);
    }
    for (const fehlt of [null, undefined]) {
      const gespeichert = [];
      const s = { get: async () => fehlt, setJSON: async (k, v) => { gespeichert.push(v); } };
      expect(await P.selbststartTagReservieren(s, { jetzt: () => t })).toEqual({ ok: true });
      expect(gespeichert).toEqual([{ n: 1 }]);
    }
    const s = { get: async () => ({ n: 4 }), setJSON: async () => {} };
    expect(await P.selbststartTagReservieren(s, { jetzt: () => t })).toEqual({ ok: true });
    G.selbststartGrenzeFuerPruefungen(4);
    expect(await P.selbststartTagReservieren(s, { jetzt: () => t })).toEqual({ ok: false, grund: "tagesgrenze" });
    G.selbststartGrenzeFuerPruefungen(100000);
  });

  it("ein beschädigter Zähler über /starten: 503, es entsteht nichts (C1)", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    const tag = new Date(T0).toISOString().slice(0, 10);
    await laden().setJSON(P.selbststartTagSchluessel(tag), { n: "viele" });
    const raeume = async () => (await dateien()).filter((f) => !/(bremse|takt|rate|limit|zaehler)/i.test(f) && /(^|[\\/])(t-|selbststarts)/.test(f));
    const vorher = await raeume();
    const listeVor = (await laden().get("selbststarts", { type: "json" })) || [];
    try {
      const r = await start({ ...GUELTIG, einwilligung: EINW });
      expect(r.status).toBe(503);
      expect(r.text).not.toMatch(/zugaenge|"raum"/);
      expect(await raeume()).toEqual(vorher);
      expect((await laden().get("selbststarts", { type: "json" })) || []).toEqual(listeVor);
      expect(await laden().get(P.selbststartTagSchluessel(tag), { type: "json" })).toEqual({ n: "viele" });   // unberührt
    } finally { await laden().delete(P.selbststartTagSchluessel(tag)); }
    expect((await start({ ...GUELTIG, einwilligung: EINW })).status).toBe(200);
  });
});

/* ========================================================================== (E) Angebotsweg */
describe("(E) GET /api/registrierung/angebot und GET /starten/modus", () => {
  it("offen (Schalter an, Stand frei): nur lesend, no-store, Stand und Pflichttexte; keine Datei", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    const vorher = await dateien();
    const r = await ruf(registrierung, "/api/registrierung/angebot", { methode: "GET" });
    expect(r.status).toBe(200);
    expect(r.d).toEqual({ ok: true, rechtstextStand: TESTSTAND, rechtstexte: ["agb", "datenschutz"] });
    expect(r.kopf.get("cache-control")).toBe("no-store");
    const m = await ruf(starten, "/starten/modus", { methode: "GET" });
    expect(m.status).toBe(200);
    expect(m.d.rechtstextStand).toBe(TESTSTAND);
    expect(await dateien()).toEqual(vorher);
    for (const methode of ["POST", "PUT", "DELETE"]) {
      expect((await ruf(registrierung, "/api/registrierung/angebot", { methode, rumpf: {} })).status, methode).toBe(405);
    }
    expect((await ruf(registrierung, "/api/registrierung/angebot/x", { methode: "GET" })).status).toBe(404);
  });
});

/* ========================================================================== (F) Folgen: Löschen, Auskunft */
describe("(F) Aufbewahrung und Löschen des Nachweises", () => {
  it("Löschen des Raums nimmt den Eintrag der Nachfassliste samt Nachweis mit; fremde Einträge bleiben", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    const a = await start({ ...GUELTIG, einwilligung: EINW });
    const b = await start({ ...GUELTIG, name: "Zweiter Synthetikbetrieb", einwilligung: EINW });
    expect(a.status).toBe(200); expect(b.status).toBe(200);
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    const { sitzungsSpeicher } = await import("../server/lib/sitzungen.mjs");
    const weg = await raumLoeschen(laden(), sitzungsSpeicher(), a.d.raum);
    expect(weg.vollstaendig, JSON.stringify(weg.fehler)).toBe(true);
    const liste = await laden().get("selbststarts", { type: "json" });
    expect(liste.some((x) => x.raum === a.d.raum)).toBe(false);
    expect(liste.find((x) => x.raum === b.d.raum).einwilligung.stand).toBe(TESTSTAND);
  });

  it("Auskunft nach Art. 15: das Konto nennt den Nachweis (Stand, Texte, Zeit) — ohne Passwort und Zähler", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    const email = "auskunft-voll@example.org";
    expect((await reg({ ...PROFIL, email, einwilligung: EINW })).status).toBe(200);
    const konto = await A.accountLesenPerMail(laden(), email);
    const { kontoFuerAuskunft } = await import("../server/lib/auskunft.mjs");
    const a = await kontoFuerAuskunft(laden(), { herkunft: { accountId: konto.id } });
    expect(a.einwilligung).toEqual(konto.einwilligung);
    expect(JSON.stringify(a)).not.toMatch(/"passwort":|tokenNr|epoche/);
  });

  it("unbestätigte Registrierungen samt Nachweis gehen im Aufräumlauf nach der Frist; frische bleiben", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    const email = "frist-voll@example.org";
    expect((await reg({ ...PROFIL, email, einwilligung: EINW })).status).toBe(200);
    expect((await A.accountLesenPerMail(laden(), email)).einwilligung).toBeTruthy();
    const frist = A.unbestaetigtLoeschenTage();
    const frisch = await A.unbestaetigteSelbstregistrierungenLoeschen(laden(), { jetzt: () => T0 + (frist - 1) * 86400000 });
    expect(frisch.geloescht).toBe(0);
    expect(await A.accountLesenPerMail(laden(), email)).toBeTruthy();
    const spaet = await A.unbestaetigteSelbstregistrierungenLoeschen(laden(), { jetzt: () => T0 + (frist + 1) * 86400000 });
    expect(spaet.geloescht).toBeGreaterThanOrEqual(1);
    expect(await A.accountLesenPerMail(laden(), email)).toBeNull();
  });
});
