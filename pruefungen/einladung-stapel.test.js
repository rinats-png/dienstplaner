/* ==========================================================================
   STAPELEINLADUNG (Schalter CENTRIC_EINLADUNG_STAPEL) — Warteschlange der Leitung

   Geprüft über die echten Handler (server/funktionen/einladung-stapel.mjs, einladung.mjs, daten.mjs) und die Schlange
   (server/lib/einladung-stapel.mjs) mit Wegwerfablage — nur erfundene Testdaten, keine echte Mail (Versandweg ersetzt),
   feste Uhr (nur Date).

   Schwerpunkte: Rechte (nur Leitung, Mandantentrennung), das Budget der Bremse `einladung` (die Schlange löst sie nie
   aus und lässt der Leitung einen Platz), Wiederholbarkeit ohne Doppeleinladung, Fehlerübersicht, Abbrechen,
   Fortsetzen nach Neustart, Vorschau ohne echten Versand, Protokoll.

   Aufruf: npx vitest run pruefungen/einladung-stapel.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "stapel-probe";
const START = Date.parse("2026-12-18T09:00:00Z");
let wurzel, laden, daten, einladung, stapel, S, schutz, B, kontoSchreiben, ablageSchluessel, E;
let nr = 0;

const anfrage = async (handler, pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.31.${Math.floor(nr / 250)}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const api = (token, rumpf) => anfrage(stapel, "/api/einladung/stapel", { token, rumpf });
const einzeln = (token, rumpf) => anfrage(einladung, "/api/einladung", { token, rumpf });
const annehmen = (einl) => anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: einl } });

const person = (id, rolle, extra = {}) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const MA = Array.from({ length: 24 }, (_, i) => `m${String(i + 1).padStart(2, "0")}`);
const mitMail = (id) => person(id, "mitarbeiter", { email: `${id}@example.invalid` });
const betrieb = (id, name, personen) => ({ id, name, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen,
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [
  betrieb("m-a", "Testbetrieb A", [person("al", "leitung"), person("al2", "leitung"), person("ap", "planer"), person("ax", "mitarbeiter"),
    ...MA.map(mitMail), person("ohne", "mitarbeiter"), mitMail("hat")]),
  betrieb("m-b", "Testbetrieb B", [person("bl", "leitung"), mitMail("bm")]),
] });

async function sitzung(code, rolle, personId, { betriebNr = 0, mandantId = "m-a" } = {}) {
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Test", bestand: RAUM, rolle, person: personId,
    betrieb: betriebNr, mandantId, demo: false, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}

/** Der Stapel sendet nur an bestätigte Adressen (auch bei CENTRIC_MAILBESTAETIGUNG=aus): alle Adressen gelten als bestätigt,
    außer denen der Personen in UNBESTAETIGT (dort wird gerade das Gegenteil geprüft). */
const UNBESTAETIGT = new Set(["u1"]);
async function adressenBestaetigen() {
  const { bestaetigtSchluessel, adressWert, personAdresse } = await import("../server/lib/mailbestaetigung.mjs");
  const g = await B.bestandLesen(laden(), RAUM);
  for (const m of g.bestand.mandanten) for (const p of m.personen) {
    const an = personAdresse(p);
    if (an && !UNBESTAETIGT.has(p.id))
      await laden().setJSON(bestaetigtSchluessel(RAUM, m.id, p.id), { adresse: adressWert(an), am: new Date().toISOString() });
  }
}

/** Bestand ändern: nur der Betrieb A, nur die Personenliste. */
async function personenAendern(f) {
  const g = await B.bestandLesen(laden(), RAUM);
  const neu = structuredClone(g.bestand);
  neu.mandanten[0].personen = f(neu.mandanten[0].personen);
  await B.bestandSchreiben(laden(), RAUM, neu, { durch: "Pruefung" });
  await adressenBestaetigen();
}

/** Die gesendeten Mails: Adresse → Liste der Links. */
let post = [];
let mailAntwort = () => ({ ok: true });
const mailWeg = async (an, betreff, text) => {
  const a = mailAntwort(an);
  if (a.ok) post.push({ an, betreff, text });
  return a;
};
const linkAus = (text) => /#einladung=([A-Za-z0-9_%-]+)/.exec(text)[1];
const lauf = (extra = {}) => S.stapelLauf(laden(), { mail: mailWeg, ...extra });
const vor = (sekunden) => vi.setSystemTime(Date.now() + sekunden * 1000);
const kennungRaum = () => schutz.kennung(null, { bestand: RAUM });
const BEST = { zugangscode: "STA1-LEIT-0001" };
/** Start eines Stapels in einem frischen Fenster der Bremse (jeder Aufruf der Maske zählt wie eine Einzeleinladung). */
const starten = async (rumpf, token = T.leitung) => { vor(601); return api(token, { aktion: "start", bestaetigung: BEST, ...rumpf }); };

const T = {};
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-stapel-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  /* Alle Bremsen weit auf — außer den beiden der Einladung: An ihnen wird das Budget geprüft. */
  for (const art of Object.keys(schutz.GRENZEN)) {
    if (art === "einladung" || art === "einladung-nachweis") continue;
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  S = await import("../server/lib/einladung-stapel.mjs");
  E = await import("../server/lib/einladungen.mjs");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  S.stapelMailWeg(mailWeg, () => true);
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await adressenBestaetigen();
  T.leitung = await sitzung(BEST.zugangscode, "leitung", "al");
  T.planer = await sitzung("STA2-PLAN-0002", "planer", "ap");
  T.mitarbeiter = await sitzung("STA3-MITA-0003", "mitarbeiter", "ax");
  T.leitungB = await sitzung("STA4-LEIT-0004", "leitung", "bl", { betriebNr: 1, mandantId: "m-b" });
  T.hat = await sitzung("STA5-MITA-0005", "mitarbeiter", "hat");
});
/* Die feste Uhr springt um Minuten bis Stunden; Sitzungen laufen bei Untätigkeit ab — die Leitung meldet sich je Prüfung neu an. */
beforeEach(async () => { T.leitung = await sitzung(BEST.zugangscode, "leitung", "al"); });
afterAll(async () => { vi.useRealTimers(); S.stapelMailWeg(); await rm(wurzel, { recursive: true, force: true }); });

describe("Rechte und Mandantentrennung", () => {
  it("nur die Leitung (Rollenvergabe): Planung und Beschäftigte bekommen 403, auch beim Lesen", async () => {
    for (const t of [T.planer, T.mitarbeiter]) {
      for (const aktion of ["vorschau", "status", "start", "wiederholen", "abbrechen", "fortsetzen"]) {
        const r = await api(t, { aktion, alle: true, bestaetigung: BEST });
        expect(r.status, `${aktion}: ${r.roh}`).toBe(403);
      }
    }
  });

  it("ohne Anmeldung 401, unbekannte Aktion 400", async () => {
    expect((await api(undefined, { aktion: "vorschau" })).status).toBe(401);
    expect((await api(T.leitung, { aktion: "loeschen" })).status).toBe(400);
  });

  it("die Vorschau nennt nur Personen des eigenen Betriebs, mit Stand, ohne Adressen", async () => {
    const r = await api(T.leitung, { aktion: "vorschau" });
    expect(r.status, r.roh).toBe(200);
    const ids = r.personen.map((p) => p.id);
    expect(ids).toContain("m01");
    expect(ids).not.toContain("bm");        // anderer Betrieb // kollision-ok: Personenkennungen sind feste Testwerte, kein Zufall
    expect(ids).not.toContain("al");        // die eigene Person // kollision-ok: feste Testkennung
    expect(r.personen.find((p) => p.id === "ap").stand).toBe("hat-zugang");     // Planung mit Zugangscode
    expect(r.personen.find((p) => p.id === "ohne").stand).toBe("keine-adresse");
    expect(r.personen.find((p) => p.id === "m01").stand).toBe("einladbar");
    expect(r.roh).not.toContain("example.invalid");
    expect(r.vorschau).toBeNull();
  });

  it("die Leitung eines anderen Betriebs sieht keinen Stapel und kann keine fremden Personen einladen", async () => {
    const r = await starten({ personIds: ["m01", "bm"], bestaetigung: { zugangscode: "STA4-LEIT-0004" } }, T.leitungB);
    expect(r.status, r.roh).toBe(200);
    const s = await api(T.leitungB, { aktion: "status" });
    const fremd = s.stapel.posten.find((p) => p.person.id === "m01");
    expect(fremd).toMatchObject({ stand: "uebersprungen", grund: "person-weg" });
    /* Betrieb A hat davon nichts. */
    expect((await api(T.leitung, { aktion: "status" })).stapel).toBeNull();
    await api(T.leitungB, { aktion: "abbrechen" });
  });
});

describe("Start: frische Bestätigung wie beim Einzeln-Einladen", () => {
  it("ohne Bestätigung 403, mit falscher 403, nichts angelegt", async () => {
    vor(6 * 60);          // eine Anmeldung von vor sechs Minuten gilt nicht mehr als frische Bestätigung
    const a = await api(T.leitung, { aktion: "start", alle: true });
    expect(a.status, a.roh).toBe(403);
    const b = await api(T.leitung, { aktion: "start", alle: true, bestaetigung: { zugangscode: "FALS-CHER-CODE" } });
    expect(b.status, b.roh).toBe(403);
    expect((await api(T.leitung, { aktion: "status" })).stapel).toBeNull();
  });

  it("eine leere oder fehlerhafte Auswahl wird abgewiesen", async () => {
    expect((await api(T.leitung, { aktion: "start", personIds: [], bestaetigung: BEST })).status).toBe(400);
    expect((await api(T.leitung, { aktion: "start", personIds: [1, 2], bestaetigung: BEST })).status).toBe(400);
  });
});

describe("Ablauf: Budget, Fortschritt, Idempotenz", () => {
  let id;

  it("start mit „alle“: zählt als eine Einzeleinladung, der Stapel steht bereit", async () => {
    post = [];
    const r = await starten({ alle: true, ausgenommen: ["m24"] });
    expect(r.status, r.roh).toBe(200);
    id = r.id;
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel).toMatchObject({ id, status: "laeuft", gesamt: 24, bearbeitet: 1 });
    /* „ohne“ (keine Adresse) liegt schon mit Fehler vorn, der Rest wartet. */
    expect(s.stapel.zaehler).toMatchObject({ wartet: 23, fehler: 1 });
    expect(s.stapel.posten.find((p) => p.person.id === "ohne")).toMatchObject({ stand: "fehler", grund: "keine-adresse" });
    expect(s.stapel.restSekunden).toBeGreaterThan(0);
  });

  it("ein zweiter Stapel, solange einer läuft: 409", async () => {
    const r = await starten({ alle: true });
    expect(r.status, r.roh).toBe(409);
  });

  it("der erste Durchgang bleibt unter dem Budget und lässt der Leitung einen Platz", async () => {
    const aus = await lauf({ proStapel: 100 });
    expect(aus.fehler).toBe(0);
    /* Start zählte 1; erlaubt 10 − 1 Reserve: acht weitere. */
    expect(post).toHaveLength(8);
    const b = await schutz.bremseVorschau("einladung", kennungRaum());
    expect(b.grund).toBeUndefined();               // nicht gesperrt
    expect(b.n).toBe(9);
    expect(b.frei).toBe(true);                     // der zehnte Platz bleibt der Leitung
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.zaehler.gesendet).toBe(8);
    /* Der zehnte Platz bleibt der Leitung: Die Schlange wartet auf das nächste Fenster. */
    expect(s.stapel.naechster).toBeTruthy();
  });

  it("die Leitung lädt nebenher von Hand ein (zehnter Platz) — die Schlange wartet, ohne die Bremse auszulösen", async () => {
    const r = await einzeln(T.leitung, { personId: "m24", bestaetigung: BEST });
    expect(r.status, r.roh).toBe(200);
    expect((await lauf({ proStapel: 100 })).fehler).toBe(0);
    expect(post).toHaveLength(8);                  // nichts Neues
    const b = await schutz.bremseVorschau("einladung", kennungRaum());
    expect(b.grund).toBe(undefined);
    expect(b.frei).toBe(false);
    expect(b.wartet).toBeGreaterThan(0);
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.naechster).toBeTruthy();
    /* Die Bremse ist nicht ausgelöst: nach dem Fenster geht es von allein weiter. */
  });

  it("nach dem Fenster geht es weiter; jede Person bekommt genau eine Mail, kein Link doppelt", async () => {
    for (let i = 0; i < 6 && post.length < 23; i += 1) { vor(601); await lauf({ proStapel: 100 }); }
    expect(post).toHaveLength(23);                 // 24 Personen mit Adresse im Stapel, m24 war ausgenommen
    const an = post.map((x) => x.an);
    expect(new Set(an).size).toBe(23);
    expect(an).not.toContain("m24@example.invalid");
    expect(an).not.toContain("hat@example.invalid".replace("hat", "ohne"));
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel).toMatchObject({ status: "fertig", gesamt: 24, bearbeitet: 24 });
    expect(s.stapel.zaehler).toMatchObject({ gesendet: 23, fehler: 1, wartet: 0 });
    expect((await schutz.bremseVorschau("einladung", kennungRaum())).grund).toBeUndefined();
  });

  it("der Link in der Mail löst sich genau einmal ein; die Leitung sah das Token nie", async () => {
    const m = post.find((x) => x.an === "m01@example.invalid");
    expect(m.betreff).toContain("Testbetrieb A");
    expect(m.text).toContain("/einladung#einladung=");
    const token = decodeURIComponent(linkAus(m.text));
    const a = await annehmen(token);
    expect(a.status, a.roh).toBe(200);
    expect(a.zugangscode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect((await annehmen(token)).status).toBe(410);
    const s = await api(T.leitung, { aktion: "status" });
    expect(JSON.stringify(s)).not.toContain(token);
  });

  it("wiederholen ohne Fehler ändert nichts; mit Fehler wird nur die Person mit Fehler neu versucht", async () => {
    expect((await api(T.leitung, { aktion: "wiederholen" })).geaendert).toBe(1);   // „ohne“: Fehler → wartet
    const vorher = post.length;
    vor(601);
    await lauf();
    /* „ohne“ hat noch immer keine Adresse: wieder Fehler, keine Mail, kein Budget. */
    expect(post).toHaveLength(vorher);
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.zaehler).toMatchObject({ fehler: 1, gesendet: 23 });
    /* Adresse nachtragen, wiederholen: genau eine Mail mehr. */
    await personenAendern((l) => l.map((p) => (p.id === "ohne" ? { ...p, email: "ohne@example.invalid" } : p)));
    expect((await api(T.leitung, { aktion: "wiederholen" })).geaendert).toBe(1);
    vor(601);
    await lauf();
    expect(post).toHaveLength(vorher + 1);
    expect(post[post.length - 1].an).toBe("ohne@example.invalid");
    /* Noch einmal wiederholen: nichts mehr zu tun. */
    expect((await api(T.leitung, { aktion: "wiederholen" })).geaendert).toBe(0);
    vor(601);
    await lauf();
    expect(post).toHaveLength(vorher + 1);
  });

  it("ein neuer Stapel für alle lädt niemanden doppelt ein: Personen mit offener Einladung oder Zugang bleiben draußen", async () => {
    const v = await api(T.leitung, { aktion: "vorschau" });
    const stande = new Set(v.personen.map((p) => p.stand));
    expect(stande.has("einladbar")).toBe(false);
    const r = await starten({ alle: true });
    expect(r.status, r.roh).toBe(400);
    /* Ausdrücklich gewählt: übersprungen, nicht ausgestellt. */
    const g = await starten({ personIds: ["m02", "m01"] });
    expect(g.status, g.roh).toBe(200);
    const vorher = post.length;
    vor(601);
    await lauf();
    expect(post).toHaveLength(vorher);
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.status).toBe("fertig");
    expect(s.stapel.posten.map((p) => p.grund).sort()).toEqual(["hat-zugang", "offene-einladung"]);
  });
});

describe("Fehler je Person, Abbrechen, Neustart, Anhalten", () => {
  /** Einen frischen Betrieb-Stand: neue Personen ohne Einladung. */
  const neuePersonen = async (ids) => personenAendern((l) => [...l, ...ids.map(mitMail)]);

  it("dauerhaft abgewiesene Adresse: Fehler mit Grund, kein zweiter Versuch, keine zweite Einladung", async () => {
    await neuePersonen(["f1", "f2"]);
    mailAntwort = (an) => (an.startsWith("f1") ? { ok: false, klasse: "dauerhaft", ursache: "empfaenger" } : { ok: true });
    post = [];
    expect((await starten({ personIds: ["f1", "f2"] })).status).toBe(200);
    vor(601);
    await lauf();
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.posten.find((p) => p.person.id === "f1")).toMatchObject({ stand: "fehler", grund: "versand-dauerhaft" });
    expect(s.stapel.zaehler).toMatchObject({ gesendet: 1, fehler: 1 });
    expect(post.map((x) => x.an)).toEqual(["f2@example.invalid"]);
    mailAntwort = () => ({ ok: true });
  });

  it("vorübergehender Versandfehler: dasselbe Token wird später erneut gesendet, es entsteht keine zweite Einladung", async () => {
    await neuePersonen(["t1"]);
    let versuche = 0;
    mailAntwort = (an) => (an.startsWith("t1") && (versuche += 1) <= 2 ? { ok: false, klasse: "temporaer" } : { ok: true });
    post = [];
    expect((await starten({ personIds: ["t1"] })).status).toBe(200);
    const bremseVorher = (await schutz.bremseVorschau("einladung", kennungRaum())).n;
    for (let i = 0; i < 4; i += 1) { vor(95); await lauf(); }
    expect(post).toHaveLength(1);
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.zaehler.gesendet).toBe(1);
    /* Genau ein Versuch der Bremse für die Einladung selbst (die Wiederholungen des Versands zählen nicht). */
    const bremseNachher = (await schutz.bremseVorschau("einladung", kennungRaum())).n;
    expect(bremseNachher - bremseVorher).toBe(1);
    const liste = (await anfrage(einladung, "/api/einladung/liste", { token: T.leitung })).einladungen.filter((e) => e.person.id === "t1");
    expect(liste).toHaveLength(1);
    mailAntwort = () => ({ ok: true });
  });

  it("unsicherer Versandausgang nach DATA: kein Auto-Retry, Fehler versand-unsicher", async () => {
    await neuePersonen(["q1"]);
    let aufrufe = 0;
    mailAntwort = (an) => {
      if (an.startsWith("q1")) {
        aufrufe += 1;
        return { ok: false, klasse: "temporaer", unsicher: true };
      }
      return { ok: true };
    };
    post = [];
    expect((await starten({ personIds: ["q1"] })).status).toBe(200);
    vor(601);
    await lauf();
    for (let i = 0; i < 4; i += 1) { vor(95); await lauf(); }
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel.posten.find((p) => p.person.id === "q1")).toMatchObject({ stand: "fehler", grund: "versand-unsicher" });
    expect(aufrufe).toBe(1);
    mailAntwort = () => ({ ok: true });
  });

  it("nach Neustart (Arbeitsspeicher leer, Eintrag in der Ablage) geht die Arbeit weiter; liegengebliebene Posten kommen zurück", async () => {
    await neuePersonen(["r1", "r2", "r3"]);
    post = [];
    expect((await starten({ personIds: ["r1", "r2", "r3"] })).status).toBe(200);
    vor(601);
    await lauf({ proStapel: 1 });
    expect(post).toHaveLength(1);
    /* Absturz mitten in der Arbeit: ein Posten steht auf „laeuft“, der Arbeitsspeicher ist weg. */
    const { stapelSchluessel } = S;
    const g = await B.bestandLesen(laden(), RAUM);
    const schluessel = stapelSchluessel(RAUM, g.bestand.mandanten[0].id);
    const e = await laden().get(schluessel, { type: "json" });
    const offen = e.posten.find((p) => p.stand === "wartet");
    offen.stand = "laeuft"; offen.angefangen = Date.now() - 10 * 60 * 1000;
    await laden().setJSON(schluessel, e);
    S._tokenLeeren();
    vor(601);
    await lauf({ proStapel: 10 });
    expect(post).toHaveLength(3);
    expect(new Set(post.map((x) => x.an)).size).toBe(3);
    expect((await api(T.leitung, { aktion: "status" })).stapel.status).toBe("fertig");
  });

  it("abbrechen: Wartende werden nicht mehr bearbeitet, Gesendetes bleibt gesendet", async () => {
    await neuePersonen(["c1", "c2", "c3"]);
    post = [];
    expect((await starten({ personIds: ["c1", "c2", "c3"] })).status).toBe(200);
    vor(601);
    await lauf({ proStapel: 1 });
    expect(post).toHaveLength(1);
    const a = await api(T.leitung, { aktion: "abbrechen" });
    expect(a).toMatchObject({ status: 200, geaendert: 2 });
    vor(601);
    await lauf({ proStapel: 10 });
    expect(post).toHaveLength(1);
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel).toMatchObject({ status: "abgebrochen" });
    expect(s.stapel.zaehler).toMatchObject({ gesendet: 1, abgebrochen: 2 });
    /* Wiederholen eines abgebrochenen Stapels geht nicht; ein neuer geht. */
    expect((await api(T.leitung, { aktion: "wiederholen" })).status).toBe(409);
  });

  it("die startende Person ist nicht mehr aktiv: der Stapel hält an, es geht nichts mehr hinaus; fortsetzen durch eine andere Leitung", async () => {
    await neuePersonen(["h1", "h2"]);
    post = [];
    vor(601);
    const leitung2 = await sitzung("STA6-LEIT-0006", "leitung", "al2");   // frisch: Sitzungen laufen bei Untätigkeit ab
    expect((await starten({ personIds: ["h1", "h2"], bestaetigung: { zugangscode: "STA6-LEIT-0006" } }, leitung2)).status).toBe(200);
    await personenAendern((l) => l.map((p) => (p.id === "al2" ? { ...p, status: "ausgeschieden" } : p)));
    vor(601);
    await lauf();
    expect(post).toHaveLength(0);
    const g = await B.bestandLesen(laden(), RAUM);
    const e = await laden().get(S.stapelSchluessel(RAUM, g.bestand.mandanten[0].id), { type: "json" });
    expect(e).toMatchObject({ status: "angehalten", anhaltGrund: "leitung-weg" });
    T.leitung = await sitzung(BEST.zugangscode, "leitung", "al");    // die Uhr ist weit gesprungen
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel).toMatchObject({ status: "angehalten", anhalt: { grund: "leitung-weg" } });
    const f = await api(T.leitung, { aktion: "fortsetzen" });
    expect(f).toMatchObject({ status: 200, geaendert: 1 });
    vor(601);
    await lauf();
    expect(post).toHaveLength(2);
  });
});

describe("Vorschau (kein Versandweg, Demo- und Testräume)", () => {
  it("ohne eingerichteten Versandweg wird nichts ausgestellt oder gesendet; die Vorschau zeigt verkürzte Adressen", async () => {
    S.stapelMailWeg(mailWeg, () => false);
    await personenAendern((l) => [...l, ...["v1", "v2"].map(mitMail)]);
    post = [];
    const vorherListe = (await anfrage(einladung, "/api/einladung/liste", { token: T.leitung })).einladungen.length;
    expect((await starten({ personIds: ["v1", "v2"] })).status).toBe(200);
    await lauf();
    const s = await api(T.leitung, { aktion: "status" });
    expect(s.stapel).toMatchObject({ status: "fertig", modus: { art: "vorschau", grund: "mail-nicht-eingerichtet" } });
    expect(s.stapel.zaehler).toMatchObject({ vorschau: 2, gesendet: 0 });
    expect(s.stapel.posten[0].an).toMatch(/^v\*\*\*@e\*\*\*\.invalid$/);
    expect(post).toHaveLength(0);
    expect((await anfrage(einladung, "/api/einladung/liste", { token: T.leitung })).einladungen).toHaveLength(vorherListe);
    S.stapelMailWeg(mailWeg, () => true);
  });

  it("Demo- und Testräume verschicken nur mit Freigabe CENTRIC_TESTRAUM_MAIL=ja", () => {
    expect(S.vorschauGrund("demo-x", {})).toBe("demo");
    expect(S.vorschauGrund("t-abc", {})).toBe("demo");
    expect(S.vorschauGrund(RAUM, { selbstAngelegt: true })).toBe("demo");
    expect(S.vorschauGrund(RAUM, {})).toBeNull();
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    try { expect(S.vorschauGrund("demo-x", {})).toBeNull(); } finally { delete process.env.CENTRIC_TESTRAUM_MAIL; }
  });
});

describe("Protokoll, Adressen, Grenzen", () => {
  it("das Protokoll nennt Start und Einladungen des Stapels, nie Namen, Adressen oder Token", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const spur = getStore({ name: "centric-spur" });
    const tag = new Date().toISOString().slice(0, 10);
    const zeilen = [];
    for (const tagX of [tag, new Date(Date.now() - 86400000).toISOString().slice(0, 10)]) {
      const { blobs } = await spur.list({ prefix: `${tagX}/einladung/` });
      for (const b of blobs) zeilen.push(await spur.get(b.key, { type: "json" }));
    }
    const text = JSON.stringify(zeilen);
    expect(zeilen.some((z) => z.ausgang === "erfolg" && /stapel gestartet · \S+ · \d+ Personen/.test(z.zusatz || ""))).toBe(true);
    expect(zeilen.some((z) => z.ausgang === "erfolg" && /ausgestellt \(mitarbeiter\) · \S+ · Stapel/.test(z.zusatz || ""))).toBe(true);
    expect(zeilen.some((z) => /stapel abgebrochen/.test(z.zusatz || ""))).toBe(true);
    expect(text).not.toContain("example.invalid");
    expect(text).not.toMatch(/einladung#/);
    expect(text).not.toContain("Testm");
  });

  it.each(["aus", "angebot", "pflicht"])("ein Link geht nur an eine bestätigte Adresse, auch bei CENTRIC_MAILBESTAETIGUNG=%s", async (modus) => {
    process.env.CENTRIC_MAILBESTAETIGUNG = modus;
    try {
      await personenAendern((l) => [...l.filter((x) => x.id !== "u1"), mitMail("u1")]);
      post = [];
      const v = await api(T.leitung, { aktion: "vorschau" });
      expect(v.personen.find((p) => p.id === "u1").stand).toBe("adresse-unbestaetigt");
      expect((await starten({ personIds: ["u1"] })).status).toBe(200);
      vor(601);
      await lauf();
      const s = await api(T.leitung, { aktion: "status" });
      expect(s.stapel.posten[0]).toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });
      expect(post).toHaveLength(0);
    } finally { delete process.env.CENTRIC_MAILBESTAETIGUNG; }
  });

  it("der Eintrag der Ablage trägt keine Namen, Adressen oder Token", async () => {
    const g = await B.bestandLesen(laden(), RAUM);
    const e = await laden().get(S.stapelSchluessel(RAUM, g.bestand.mandanten[0].id), { type: "json" });
    const text = JSON.stringify(e);
    expect(text).not.toContain("example.invalid");
    expect(text).not.toContain("Person");
    expect(text).not.toMatch(/[A-Za-z0-9_-]{40,}/);
  });

  it("Schalter aus: der Takt ist ein No-op für server.mjs (einladungStapelAn nur bei genau true)", async () => {
    const { einladungStapelAn } = await import("../server/lib/schalter.mjs");
    expect(einladungStapelAn()).toBe(true);
    for (const w of ["1", "TRUE", "yes", "", "ja"]) {
      process.env.CENTRIC_EINLADUNG_STAPEL = w;
      expect(einladungStapelAn(), w).toBe(false);
    }
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
  });

  it("die Bremse der Einzeleinladung ist unverändert: dieselben Zahlen", async () => {
    expect(schutz.GRENZEN.einladung).toMatchObject({ versuche: 10, fenster: 600, sperre: 1800, steigend: true, failClosed: true });
    expect(E.FRISCH_MS).toBe(5 * 60 * 1000);
  });
});
