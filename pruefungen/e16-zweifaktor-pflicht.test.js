/* ==========================================================================
   E-16 (Betreiberentscheidung 2026-12-03): ZWEIFAKTORPFLICHT FÜR LEITUNG,
   PLANUNG UND KUNDE — EINRICHTUNG OHNE DAUERHAFTE AUSSPERRUNG

   Läuft MIT CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 (nur in diesem Prozess).
   Lücken auf dem Stand 3d1d433b (rot vor der Änderung):
     G1  Ein Konto mit Planungs- oder Kundenrolle konnte unter Pflicht den
         Faktor nie einrichten (Ersteinrichtungscode nur für die Leitung) —
         dauerhaft ausgesperrt.
     G1b Eine Kontoleitung konnte unter Pflicht nie frisch bestätigen
         (rollenFaktorFrisch kannte nur Zugangscodes): keine Einladung, kein
         Code für das Team.
     G4  Kein Gerätewechsel für den Faktor am Konto.
     G5  Absage der Betriebsauswahl ohne maschinenlesbaren Einrichtungsweg.
     D   Kein Bereitschaftsnachweis vor dem Einschalten.
   Negativfälle je Weg: ohne Code, falscher/fremder/alter Code, fremder
   Betrieb, fremdes Konto, Rolle ohne Vergaberecht, Wiederherstellungscode
   statt Code aus der App, abgebrochener Wechsel.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const GUT = "Nordwind und Sonne 1846";
const T0 = Date.UTC(2026, 10, 10, 9, 0, 15);
const P_AN = "/api/account/anmelden";
const P_WAHL = "/api/account/betrieb";
const P_FC = "/api/einladung/faktorcode";

let wurzel, getStore, handler, KEKS, einladung, A, P, REG, PROV, ZE, ZB, BZ, B;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
let zaehler = 0;
const herkunft = () => `10.76.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
const laden = () => getStore({ name: "centric", consistency: "strong" });
const arbeitAblage = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e16-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-e16-zweifaktor-pflicht-0123456789";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of ["anmelden-konto", "zweifaktor", "konto-sitzung", "einladung", "einladung-nachweis", "einladung-nachweis-person", "einladung-ausstellen", "einladung-betrieb", "schreiben", "lesen"])
    if (schutz.GRENZEN[art]) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  schutz.WEITERE["anmelden-konto"] = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN["anmelden-konto"] = { versuche: 100000, fenster: 300, gesamt: 100000 };
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  A = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  REG = await import("../server/lib/registrierung.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  ZE = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  await rm(wurzel, { recursive: true, force: true });
});

async function anfrage({ pfad = P_AN, rumpf = {}, keks = null, token = null, h = handler } = {}) {
  const kopf = { "x-forwarded-for": herkunft(), host: WIRT, origin: EIGEN, "content-type": "application/json" };
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await h(new Request(`${EIGEN}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
  const text = await a.clone().text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { antwort: a, status: a.status, daten: d, text };
}
const keksWert = (kopf) => {
  const m = new RegExp(`${KEKS.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(String(kopf || ""));
  return m ? m[1] : null;
};
async function angemeldet(email, rumpf = {}) {
  const an = await anfrage({ rumpf: { email, passwort: GUT, ...rumpf } });
  expect(an.status, an.text).toBe(200);
  weiter();
  return keksWert(an.antwort.headers.get("set-cookie"));
}
const waehlen = (keks, raum) => anfrage({ pfad: P_WAHL, rumpf: { raum }, keks });
const faktorcode = (token, personId, bestaetigung) => anfrage({ pfad: P_FC, h: einladung, token,
  rumpf: { personId, ...(bestaetigung ? { bestaetigung } : {}) } });

/** Registrierung, Passwort, Testbetrieb mit Ersteinrichtungscode (wie werkzeug/testbetrieb-anlegen.mjs). */
async function mitErsteinrichtung(was) {
  const s = laden();
  const email = `${was}-${++zaehler}@example.org`;
  const briefe = [];
  const start = await REG.registrierungStarten(s, { vorname: "Rina", nachname: "Schmitt", betriebsname: "Wachdienst Nordlicht",
    email, versand: async (an, betreff, text) => { briefe.push(String(text)); return { ok: true, trocken: true }; } });
  expect(start.ok, `Start: ${start.grund}`).toBe(true);
  const link = (/#token=([A-Za-z0-9_-]+)/.exec(briefe[briefe.length - 1]) || [])[1];
  const v = await REG.emailVerifizieren(s, { token: link });
  expect((await REG.passwortMitNachweisSetzen(s, { fortsetzung: v.fortsetzung, passwort: GUT })).ok).toBe(true);
  const e = await PROV.testbetriebFuerAccountAnlegen(s, arbeitAblage(), { accountId: v.accountId, ersteinrichtung: true });
  expect(e.ok, `Provisionierung: ${e.grund}`).toBe(true);
  const m = await A.mitgliedschaftLesen(s, v.accountId, e.raum);
  return { email, accountId: v.accountId, raum: e.raum, code: e.ersteinrichtung.code, mandantId: m.mandantId,
    person: String(m.person) };
}

async function faktorEinrichten(K, code = K.code) {
  const b = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
  expect(b.status, b.text).toBe(200);
  const f = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: code,
    zweifaktor: totp(b.daten.geheimnis) } });
  expect(f.status, f.text).toBe(200);
  weiter();
  return { geheimnis: b.daten.geheimnis, codes: f.daten.wiederherstellung };
}

async function konto(was) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email: `${was}-${++zaehler}@example.org` });
  expect(e.ok).toBe(true);
  await A.emailBestaetigen(s, e.account.id);
  const g = await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  expect(g.ok).toBe(true);
  return g.account;
}

const person = (id, rolle) => ({ id, vorname: "Kai", nachname: `Probe${id}`, rolle, status: "aktiv",
  zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }], bereich: "ALLE" });

/** Eine Person mit Rolle in den Betrieb von K schreiben und ein Konto mit aktiver Mitgliedschaft dazu anlegen. */
async function mitglied(K, personId, rolle, { mitgliedRolle = rolle } = {}) {
  const g = await B.bestandLesen(laden(), K.raum);
  const bestand = structuredClone(g.bestand);
  const m = bestand.mandanten.find((x) => x.id === K.mandantId);
  m.einheiten = Array.isArray(m.einheiten) && m.einheiten.length ? m.einheiten : [{ id: "e1", name: "Einheit 1" }];
  m.personen = [...(m.personen || []).filter((p) => p.id !== personId), person(personId, rolle)];
  const w = await B.bestandSchreiben(laden(), K.raum, bestand, { durch: "Pruefung" });
  expect(w.ok, JSON.stringify(w)).toBe(true);
  const k = await konto(`${rolle}-${personId}`);
  const ms = await A.mitgliedschaftAnlegen(laden(), { accountId: k.id, raum: K.raum, betrieb: 0, mandantId: K.mandantId,
    person: personId, rolle: mitgliedRolle, status: "aktiv" });
  expect(ms.ok, JSON.stringify(ms)).toBe(true);
  return { email: k.email, accountId: k.id, raum: K.raum, mandantId: K.mandantId, person: personId };
}

/** Kontoleitung mit Faktor, Arbeitssitzung als Leitung. */
async function leitungMitFaktor(was) {
  const L = await mitErsteinrichtung(was);
  const F = await faktorEinrichten(L);
  const keks = await angemeldet(L.email, { zweifaktor: totp(F.geheimnis) });
  const w = await waehlen(keks, L.raum);
  expect(w.status, w.text).toBe(200);
  expect(w.daten.rolle).toBe("leitung");
  weiter();
  return { ...L, F, token: w.daten.token };
}

describe("E-16: Semantik des Schalters", () => {
  it("Die Rollen der Ersteinrichtung sind genau die Pflichtrollen; nur „1“ schaltet ein", () => {
    expect([...ZE.ERSTEINRICHTUNG_ROLLEN].sort()).toEqual([...BZ.ZWEIFAKTOR_ROLLEN].sort());
    for (const w of ["1", " 1 "]) expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: w }), w).toBe(true);
    for (const w of ["true", "0", "", "ja", "01", undefined])
      expect(BZ.rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: w }), String(w)).toBe(false);
  });
});

describe("E-16 G1/G1b/G5: Planung, Unterplanung und Kunde mit Konto richten den Faktor ein", () => {
  /** @type {any} */ let L;
  beforeAll(async () => { L = await leitungMitFaktor("leitung"); });

  it("Vorher: Planungskonto ohne Faktor — keine Arbeitssitzung, Absage nennt den Einrichtungsweg; Einrichten ohne Code geht nicht", async () => {
    const M = await mitglied(L, "p_plan0", "planer");
    const keks = await angemeldet(M.email);
    const w = await waehlen(keks, M.raum);
    expect(w.status, w.text).toBe(403);
    expect(w.daten.fehler).toBe("zweifaktor-pflicht");
    expect(w.daten.zweifaktor).toBe("einrichten");
    expect(w.daten.hinweis).toMatch(/Ersteinrichtungscode/);
    /* Nachgeführt (Koordinator 2026-12-03, betriebsauswahl M1): die Absage nennt den Weg zum Code, aber keine Rollenbezeichnung. */
    expect(w.daten.hinweis).toMatch(/Verwaltung des Betriebs/);
    expect(w.daten.hinweis).not.toMatch(/leitung/i);
    expect(w.daten.token).toBeUndefined();
    const b = await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "beginnen" } });
    expect(b.status).toBe(403);
    expect(b.daten.fehler).toBe("ersteinrichtung");
    /* Nachgeführt (Koordinator 2026-12-03): HINWEIS_ERSTEINRICHTUNG nennt den Weg, keine Rollenbezeichnung. */
    expect(b.daten.hinweis).toMatch(/Verwaltung des Betriebs/);
    expect(b.daten.hinweis).not.toMatch(/leitung/i);
    expect(b.daten.geheimnis).toBeUndefined();
  });

  /* „kunde" ist eine Rolle älterer Zugangscodes, keine Mitgliedschaftsrolle (accounts.mjs, MITGLIED_ROLLEN). */
  for (const rolle of ["planer", "subplaner"]) {
    it(`Leitung stellt für ${rolle} einen Code aus; damit richtet das Konto den Faktor ein und öffnet den Betrieb als ${rolle}`, async () => {
      const M = await mitglied(L, `p_${rolle}`, rolle);
      const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
      expect(fc.status, fc.text).toBe(200);
      expect(fc.antwort.headers.get("cache-control")).toBe("no-store");
      expect(fc.daten.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
      expect(fc.daten.rolle).toBe(rolle);
      weiter();
      /* Code allein ergibt keine Sitzung; Passwort allein keinen Faktor. */
      const ohne = await waehlen(await angemeldet(M.email), M.raum);
      expect(ohne.status).toBe(403);
      const G = await faktorEinrichten(M, fc.daten.code);
      expect(G.codes.length).toBeGreaterThan(0);
      const keks = await angemeldet(M.email, { zweifaktor: totp(G.geheimnis) });
      const w = await waehlen(keks, M.raum);
      expect(w.status, w.text).toBe(200);
      expect(w.daten.rolle).toBe(rolle);
      /* Der Code ist verbraucht: kein zweites Einrichten, keine Wiederverwendung an einem anderen Konto. */
      expect((await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "beginnen",
        ersteinrichtungscode: fc.daten.code } })).status).toBe(409);
    });
  }

  it("Negativ: ohne frische Bestätigung, mit falschem Code, mit Wiederherstellungscode statt App-Code — kein Code", async () => {
    const M = await mitglied(L, "p_neg1", "planer");
    const ohne = await faktorcode(L.token, M.person);
    expect(ohne.status).toBe(403);
    expect(ohne.daten.code).toBeUndefined();
    const falsch = await faktorcode(L.token, M.person, { zweifaktor: "000000" === totp(L.F.geheimnis) ? "111111" : "000000" });
    expect(falsch.status).toBe(403);
    expect(falsch.daten.code).toBeUndefined();
    const wh = await faktorcode(L.token, M.person, { zweifaktor: L.F.codes[0] });
    expect(wh.status).toBe(403);
    expect(wh.daten.code).toBeUndefined();
    const pw = await faktorcode(L.token, M.person, { passwort: GUT });
    expect(pw.status).toBe(403);
    expect(pw.daten.code).toBeUndefined();
  });

  it("Negativ: Person ohne Konto 404, unbekannte/fremde Person 404, Rolle ohne Faktor 409, Konto mit Faktor 409", async () => {
    const g = await B.bestandLesen(laden(), L.raum);
    const bestand = structuredClone(g.bestand);
    const m = bestand.mandanten.find((x) => x.id === L.mandantId);
    m.personen = [...m.personen, person("p_ohne", "planer"), person("p_ma", "mitarbeiter")];
    expect((await B.bestandSchreiben(laden(), L.raum, bestand, { durch: "Pruefung" })).ok).toBe(true);
    for (const [pid, status] of [["p_ohne", 404], ["gibt-es-nicht", 404], ["p_ma", 409]]) {
      const r = await faktorcode(L.token, pid, { zweifaktor: totp(L.F.geheimnis) });
      expect(r.status, `${pid}: ${r.text}`).toBe(status);
      expect(r.daten.code).toBeUndefined();
      weiter();
    }
    /* Person aus einem anderen Betrieb: wie unbekannt. */
    const X = await leitungMitFaktor("fremd");
    const XM = await mitglied(X, "p_fremd", "planer");
    const r = await faktorcode(L.token, XM.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(r.status).toBe(404);
    weiter();
    /* Konto mit aktivem Faktor: kein neuer Code (Gerätewechsel geht am Konto). */
    const M = await mitglied(L, "p_aktiv", "planer");
    const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(fc.status).toBe(200);
    weiter();
    await faktorEinrichten(M, fc.daten.code);
    const noch = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(noch.status, noch.text).toBe(409);
    expect(noch.daten.code).toBeUndefined();
    weiter();
  });

  it("Negativ: eine Leitung stellt sich keinen Code für eine zweite Leitung aus; ein Planungskonto stellt keinen für die Leitung aus", async () => {
    const L2 = await mitglied(L, "p_leit2", "leitung");
    const r = await faktorcode(L.token, L2.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(r.status, r.text).toBe(403);
    expect(r.daten.code).toBeUndefined();
    weiter();
    const M = await mitglied(L, "p_plan_ausst", "planer");
    const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    weiter();
    const G = await faktorEinrichten(M, fc.daten.code);
    const keks = await angemeldet(M.email, { zweifaktor: totp(G.geheimnis) });
    const w = await waehlen(keks, M.raum);
    expect(w.status).toBe(200);
    weiter();
    const p = await faktorcode(w.daten.token, L.person, { zweifaktor: totp(G.geheimnis) });
    expect(p.status).toBe(403);
    expect(p.daten.code).toBeUndefined();
  });

  it("Ein neuer Code widerruft den älteren; ein Code gilt nur am eigenen Konto; Herabstufung macht ihn wertlos", async () => {
    const M = await mitglied(L, "p_wid", "planer");
    const N = await mitglied(L, "p_wid2", "planer");
    const alt = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    weiter();
    const neu = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    weiter();
    expect(alt.status).toBe(200);
    expect(neu.status).toBe(200);
    expect(neu.daten.code).not.toBe(alt.daten.code);
    const mitAlt = await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: alt.daten.code } });
    expect(mitAlt.status).toBe(403);
    /* Fremdes Konto mit Ms Code: nichts. */
    const fremd = await anfrage({ rumpf: { email: N.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: neu.daten.code } });
    expect(fremd.status).toBe(403);
    expect(fremd.daten.geheimnis).toBeUndefined();
    /* Herabstufung der Mitgliedschaft (entziehen): Code gilt nicht mehr. */
    await A.mitgliedschaftEntziehen(laden(), M.accountId, M.raum);
    const nachEntzug = await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: neu.daten.code } });
    expect(nachEntzug.status).toBe(403);
  });

  it("Ein ungebundener Code für Planung entsteht gar nicht; ein Code am Zugangscode-Weg gilt nie", async () => {
    const M = await mitglied(L, "p_ungeb", "planer");
    const e = await ZE.ersteinrichtungscodeAnlegen(laden(), { raum: M.raum, mandantId: M.mandantId, betrieb: 0, person: M.person, rolle: "planer" });
    expect(e.ok).toBe(false);
    expect(e.grund).toBe("konto");
    const falsch = await ZE.ersteinrichtungscodeAnlegen(laden(), { raum: M.raum, mandantId: M.mandantId, betrieb: 0, person: M.person,
      rolle: "mitarbeiter", accountId: M.accountId });
    expect(falsch.ok).toBe(false);
    const gut = await ZE.ersteinrichtungscodeAnlegen(laden(), { raum: M.raum, mandantId: M.mandantId, betrieb: 0, person: M.person,
      rolle: "planer", accountId: M.accountId });
    expect(gut.ok).toBe(true);
    const daten = (await import("../server/funktionen/daten.mjs")).default;
    const a = await anfrage({ pfad: "/api/anmelden", h: daten, rumpf: { zugangscode: gut.code } });
    expect(a.status).toBe(401);
    expect(a.daten.token).toBeUndefined();
  });
});

describe("E-16 G4: Gerätewechsel am Konto", () => {
  it("Wechsel: alter Code nötig, alter Faktor gilt bis zur Bestätigung, danach nur noch der neue; alte Wiederherstellungscodes ungültig", async () => {
    const L = await mitErsteinrichtung("wechsel");
    const F = await faktorEinrichten(L);
    const aktion = (zweifaktorAktion, zweifaktor) => anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion,
      ...(zweifaktor ? { zweifaktor } : {}) } });
    /* Negativ: ohne Code, mit Wiederherstellungscode, mit falschem Code, falsches Passwort. */
    expect((await aktion("wechsel-beginnen")).status).toBe(400);
    const wh = await aktion("wechsel-beginnen", F.codes[0]);
    expect(wh.status).toBe(401);
    expect(wh.daten.geheimnis).toBeUndefined();
    const pw = await anfrage({ rumpf: { email: L.email, passwort: "falsch-falsch-falsch", zweifaktorAktion: "wechsel-beginnen",
      zweifaktor: totp(F.geheimnis) } });
    expect(pw.status).toBe(401);
    expect(pw.daten.geheimnis).toBeUndefined();
    /* Ohne begonnenen Wechsel lässt sich nichts bestätigen. */
    expect((await aktion("wechsel-bestaetigen", totp(F.geheimnis))).status).toBe(409);
    weiter();
    const b = await aktion("wechsel-beginnen", totp(F.geheimnis));
    expect(b.status, b.text).toBe(200);
    expect(b.daten.geheimnis).toBeTruthy();
    expect(b.daten.geheimnis).not.toBe(F.geheimnis);
    weiter();
    /* Abgebrochen gedacht: das alte Gerät meldet weiter an. */
    const keksAlt = await angemeldet(L.email, { zweifaktor: totp(F.geheimnis) });
    expect((await waehlen(keksAlt, L.raum)).status).toBe(200);
    /* Falscher Code des neuen Geräts: nichts gewechselt. */
    { const x = await aktion("wechsel-bestaetigen", totp(F.geheimnis)); expect(x.status, x.text).toBe(401); }
    const ok = await aktion("wechsel-bestaetigen", totp(b.daten.geheimnis));
    expect(ok.status, ok.text).toBe(200);
    expect(ok.daten.wiederherstellung.length).toBeGreaterThan(0);
    expect(ok.antwort.headers.get("set-cookie")).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
    weiter();
    /* Die alte Sitzung ist beendet; das alte Gerät und die alten Codes gelten nicht mehr. */
    expect((await waehlen(keksAlt, L.raum)).status).toBe(401);
    expect((await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktor: totp(F.geheimnis) } })).status).toBe(401);
    expect((await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktor: F.codes[1] } })).status).toBe(401);
    const keksNeu = await angemeldet(L.email, { zweifaktor: totp(b.daten.geheimnis) });
    expect((await waehlen(keksNeu, L.raum)).status).toBe(200);
    expect((await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktor: ok.daten.wiederherstellung[0] } })).status).toBe(200);
  });

  it("W18-05: 2FA-Einrichtung und Gerätewechsel widerrufen eigene epochenlose und herkunftslose Kalender-Feeds, lassen fremde unberührt", async () => {
    const L = await mitErsteinrichtung("feed-revoke-2fa");
    const ms = await A.mitgliedschaftLesen(laden(), L.accountId, L.raum);
    expect(ms && ms.mandantId).toBeTruthy();
    const personId = String(ms.person);
    const index = `feedperson:${L.raum}:${ms.mandantId}:${personId}`;
    const seedFeed = async (hash, herkunft) => {
      await laden().setJSON(index, { hash });
      await laden().setJSON(`feed:${hash}`, { bestand: L.raum, mandantId: ms.mandantId, personId, ...(herkunft !== undefined ? { herkunft } : {}) });
      await laden().setJSON(`feeddaten:${hash}`, { ics: "BEGIN:VCALENDAR" });
    };
    // 1. 2FA-Ersteinrichtung widerruft eigenen epochenlosen Account-Feed
    await seedFeed("h-setup-own", { art: "account", accountId: L.accountId });
    const F = await faktorEinrichten(L);
    expect(await laden().get("feed:h-setup-own", { type: "json" })).toBeNull();
    expect(await laden().get("feeddaten:h-setup-own", { type: "json" })).toBeNull();
    expect(await laden().get(index, { type: "json" })).toBeNull();
    // 2. Gerätewechsel widerruft herkunftslosen Altfeed
    await seedFeed("h-switch-legacy", undefined);
    weiter();
    const wb = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(F.geheimnis) } });
    expect(wb.status, wb.text).toBe(200);
    const neu = wb.daten.geheimnis;
    weiter();
    const sw = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: totp(neu) } });
    expect(sw.status, sw.text).toBe(200);
    expect(await laden().get("feed:h-switch-legacy", { type: "json" })).toBeNull();
    expect(await laden().get("feeddaten:h-switch-legacy", { type: "json" })).toBeNull();
    expect(await laden().get(index, { type: "json" })).toBeNull();
    // 3. Fremder Account-Feed bleibt bei weiterem Gerätewechsel unberührt
    await seedFeed("h-foreign", { art: "account", accountId: "a_fremdes_konto" });
    weiter();
    const b2 = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(neu) } });
    expect(b2.status, b2.text).toBe(200);
    weiter();
    const sw2 = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: totp(b2.daten.geheimnis) } });
    expect(sw2.status, sw2.text).toBe(200);
    expect(await laden().get("feed:h-foreign", { type: "json" })).toBeTruthy();
    expect(await laden().get("feeddaten:h-foreign", { type: "json" })).toBeTruthy();
  });

  it("Ein Wechsel älter als 15 Minuten lässt sich nicht mehr bestätigen; der alte Faktor bleibt", async () => {
    const L = await mitErsteinrichtung("wechsel-frist");
    const F = await faktorEinrichten(L);
    const b = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(F.geheimnis) } });
    expect(b.status).toBe(200);
    weiter(15 * 60 + 1);
    const spaet = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(b.daten.geheimnis) } });
    expect(spaet.status).toBe(409);
    expect(spaet.daten.wiederherstellung).toBeUndefined();
    weiter();
    await angemeldet(L.email, { zweifaktor: totp(F.geheimnis) });
  });

  it("Konto ohne Faktor: kein Wechsel (der Weg ist die Einrichtung mit Code)", async () => {
    const L = await mitErsteinrichtung("wechsel-ohne");
    const r = await anfrage({ rumpf: { email: L.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: "123456" } });
    expect(r.status).toBe(409);
    expect(r.daten.geheimnis).toBeUndefined();
  });
});

describe("E-16 D: Bereitschaftsnachweis", () => {
  /* Erst hier geladen: auf dem Stand vor E-16 fehlt das Modul — dann sind nur diese Prüfungen rot, nicht die ganze Datei. */
  beforeAll(async () => { ZB = await import("../server/lib/zweifaktor-bereitschaft.mjs"); });
  it("Leitungskonto ohne Faktor und ohne Code sperrt das Einschalten; mit Code, Planung mit Leitung mit Faktor nicht", async () => {
    const vorher = await ZB.zweifaktorBereitschaft(laden());
    expect(vorher.unklar).toBe(0);
    /* Eine Leitung mit Faktor und eine Planung ohne Faktor: Weg über die Leitung. */
    const L = await leitungMitFaktor("bereit");
    await mitglied(L, "p_bereit", "planer");
    const a = await ZB.zweifaktorBereitschaft(laden());
    expect(a.konten.wegDurchLeitung).toBe(vorher.konten.wegDurchLeitung + 1);
    /* Eine Leitung (Konto) ohne Faktor und ohne Code: ohne Weg → nicht einschaltbar. */
    const L2 = await mitglied(L, "p_bereit_l2", "leitung");
    const b = await ZB.zweifaktorBereitschaft(laden());
    expect(b.konten.ohneWeg.leitungOhneCode).toBe(a.konten.ohneWeg.leitungOhneCode + 1);
    expect(b.einschaltbar).toBe(false);
    /* Der Betreiber stellt ihr einen Code aus (wie werkzeug/ersteinrichtungscode-neu.mjs): Weg vorhanden. */
    const ec = await ZE.ersteinrichtungscodeAnlegen(laden(), { raum: L2.raum, mandantId: L2.mandantId, betrieb: 0,
      person: L2.person, accountId: L2.accountId });
    expect(ec.ok).toBe(true);
    const c = await ZB.zweifaktorBereitschaft(laden());
    expect(c.konten.ohneWeg.leitungOhneCode).toBe(a.konten.ohneWeg.leitungOhneCode);
    expect(c.konten.wegOffenerCode).toBe(b.konten.wegOffenerCode + 1);
    /* Die Ausgabe enthält keine Adressen, Codes oder Personenkennungen. */
    const text = JSON.stringify(c);
    for (const geheim of [ec.code, L2.email, L2.person, L2.accountId, L.email]) expect(text).not.toContain(geheim);
  });

  it("Mitgliedschaft Mitarbeiter, Person Planung (wirksam): zählt als ohne Weg; Faktorcode wird mit klarer Absage verweigert", async () => {
    const L = await leitungMitFaktor("abweichend");
    const vorher = await ZB.zweifaktorBereitschaft(laden());
    const M = await mitglied(L, "p_abw", "planer", { mitgliedRolle: "mitarbeiter" });
    const nach = await ZB.zweifaktorBereitschaft(laden());
    expect(nach.konten.ohneWeg.rolleAbweichend).toBe(vorher.konten.ohneWeg.rolleAbweichend + 1);
    const r = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(r.status, r.text).toBe(409);
    expect(r.daten.fehler).toMatch(/weicht/);
    expect(r.daten.code).toBeUndefined();
  });

  it("W45: Lesefehler am Bestand erhöht unklar und setzt einschaltbar auf false (kein stiller Fallback auf null)", async () => {
    const L = await leitungMitFaktor("lesefehler");
    const M = await mitglied(L, "p_lesefehler", "planer");
    const real = laden();
    const fehlerStore = new Proxy(real, {
      get(ziel, prop) {
        if (prop === "get") {
          return async (schluessel, opt) => {
            if (typeof schluessel === "string" && schluessel.includes(M.raum) && !schluessel.startsWith("mitglied:")) {
              throw new Error("Lesefehler Bestand");
            }
            return ziel.get(schluessel, opt);
          };
        }
        const v = ziel[prop];
        return typeof v === "function" ? v.bind(ziel) : v;
      },
    });
    const erg = await ZB.zweifaktorBereitschaft(fehlerStore);
    expect(erg.unklar).toBeGreaterThan(0);
    expect(erg.einschaltbar).toBe(false);
  });
});

/* --------------------------------------------------------------------------
   Review W10 zu 9e5b3c36: M-7, L-13, L-14 (rot vor der Behebung)
   -------------------------------------------------------------------------- */
describe("Review W10: M-7 kein Selbst-Code, Benachrichtigung; L-13 kein Abmelden ohne Code; L-14 ein Code", () => {
  /** @type {any} */ let L;
  /** @type {any[]} */ let briefe;
  let KB;
  beforeAll(async () => {
    KB = await import("../server/lib/kontofaktor-benachrichtigung.mjs");
    briefe = [];
    KB.kontofaktorMailWeg(async (an, betreff, text) => { briefe.push({ an, betreff, text }); return { ok: true, trocken: true }; });
    L = await leitungMitFaktor("w10");
  });
  afterAll(() => { if (KB) KB.kontofaktorMailWeg(undefined); });
  const an = (email) => briefe.filter((b) => b.an === email);

  it("M-7: die Leitung stellt sich selbst keinen Code aus (auch mit gültigem App-Code)", async () => {
    const r = await faktorcode(L.token, L.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(r.status, r.text).toBe(403);
    expect(r.daten.code).toBeUndefined();
    expect(r.daten.fehler).toMatch(/Betreiber/);
    weiter();
  });

  it("M-7: Benachrichtigung an die bestätigte Adresse bei Code, Einrichtung und Gerätewechsel — ohne Code und Geheimnis", async () => {
    const M = await mitglied(L, "p_w10_post", "planer");
    const fc = await faktorcode(L.token, M.person, { zweifaktor: totp(L.F.geheimnis) });
    expect(fc.status).toBe(200);
    weiter();
    await vi.waitFor(() => expect(an(M.email).length).toBe(1));
    const G = await faktorEinrichten(M, fc.daten.code);
    await vi.waitFor(() => expect(an(M.email).length).toBe(2));
    const b = await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(G.geheimnis) } });
    expect(b.status).toBe(200);
    weiter();
    const ok = await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(b.daten.geheimnis) } });
    expect(ok.status).toBe(200);
    await vi.waitFor(() => expect(an(M.email).length).toBe(3));
    const texte = an(M.email).map((x) => `${x.betreff}\n${x.text}`);
    expect(texte[0]).toMatch(/Code zur Einrichtung/);
    expect(texte[1]).toMatch(/eingerichtet/);
    expect(texte[2]).toMatch(/gewechselt/);
    for (const t of texte) {
      for (const geheim of [fc.daten.code, G.geheimnis, b.daten.geheimnis, ...G.codes, ...ok.daten.wiederherstellung])
        expect(t).not.toContain(geheim);
      expect(t).not.toMatch(/https?:\/\//);
    }
    /* Eine falsche Wechselbestätigung benachrichtigt nicht. */
    weiter();
    await anfrage({ rumpf: { email: M.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: "000000" } });
    expect(an(M.email).length).toBe(3);
  });

  it("L-13: wechsel-bestaetigen ohne offenen Wechsel oder mit falschem Code beendet keine Sitzung", async () => {
    const K = await mitErsteinrichtung("w10-l13");
    const F = await faktorEinrichten(K);
    const keks = await angemeldet(K.email, { zweifaktor: totp(F.geheimnis) });
    expect((await waehlen(keks, K.raum)).status).toBe(200);
    const ohne = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: "123456" } });
    expect(ohne.status).toBe(409);
    expect((await waehlen(keks, K.raum)).status, "nach Bestätigung ohne Wechsel").toBe(200);
    const b = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(F.geheimnis) } });
    expect(b.status).toBe(200);
    weiter();
    const falsch = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(F.geheimnis) } });
    expect(falsch.status).toBe(401);
    expect((await waehlen(keks, K.raum)).status, "nach falschem Code").toBe(200);
  });

  it("L-14: zwei gleichzeitige Ausstellungen für dasselbe Konto ergeben genau einen gültigen Code", async () => {
    const E = await import("../server/lib/einladungen.mjs");
    const M = await mitglied(L, "p_w10_rennen", "planer");
    const g = await B.bestandLesen(laden(), L.raum);
    const s = { rolle: "leitung", person: L.person, mandantId: L.mandantId, bestand: L.raum, betrieb: 0 };
    const [a, b] = await Promise.all([E.faktorcodeAusstellen(laden(), { sitzung: s, bestand: g.bestand, personId: M.person }),
      E.faktorcodeAusstellen(laden(), { sitzung: s, bestand: g.bestand, personId: M.person })]);
    expect(a.ok && b.ok, JSON.stringify([a, b])).toBe(true);
    const gueltig = [];
    for (const c of [a.code, b.code])
      if ((await ZE.ersteinrichtungFuerKonto(laden(), { code: c, accountId: M.accountId })).ok) gueltig.push(c);
    expect(gueltig.length).toBe(1);
  });
});

/* --------------------------------------------------------------------------
   Entscheidung (4), Option A (Koordination 2026-12-03): Offline-Übergabe eines neuen Kontofaktors
   (werkzeug/kontofaktor-uebergeben.mjs). BE-2 A1 bleibt unberührt: Der Faktor ist danach AKTIV (neue Generation,
   neue Codes), aber „übergeben“ — bis zum Gerätewechsel gibt es keine Sitzung, nur den Wechselweg.
   -------------------------------------------------------------------------- */
describe("Offline-Übergabe eines Kontofaktors (Entscheidung 4, Option A)", () => {
  /** @type {any} */ let W;
  beforeAll(async () => { W = await import("../werkzeug/kontofaktor-uebergeben.mjs"); });
  const env = () => ({ ...process.env });
  const lauf = (argv) => W.ausfuehren(argv, env());
  const buchDatei = async () => {
    const { zustandsVerzeichnis } = await import("../server/lib/schluesselepoche.mjs");
    const { KONTOBUCH_DATEI } = await import("../server/lib/kontowiderrufbuch.mjs");
    const { readFile } = await import("node:fs/promises");
    return readFile(path.join(zustandsVerzeichnis(), KONTOBUCH_DATEI)).then((b) => b.toString("base64"), () => null);
  };
  const ausText = (text, re) => (re.exec(text) || [])[1];
  /** @type {any} */ let KFM;
  const fKey = async (accountId) => { KFM = KFM || await import("../server/lib/kontofaktor.mjs"); return `zweifaktor:${KFM.kontoFaktorId(accountId)}`; };

  it("ohne --ja, ohne Adresse, unbekanntes Konto, Konto ohne Faktor: nichts", async () => {
    const K = await mitErsteinrichtung("ue-nein");
    expect((await lauf(["--email", K.email])).ok).toBe(false);
    expect((await lauf(["--ja"])).ok).toBe(false);
    expect((await lauf(["--email", "niemand-ue@example.org", "--ja"])).text).toMatch(/kein Konto/);
    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Ersteinrichtungscode/);
    const KF = await import("../server/lib/kontofaktor.mjs");
    expect((await KF.kontoFaktorStand(laden(), K.accountId)).aktiv).toBe(false);
  });

  it("schreibt einen aktiven Faktor (neue Generation), beendet alle Sitzungen; Anmeldung nur zum Wechsel; danach normal; Buch unverändert", async () => {
    const K = await mitErsteinrichtung("ue-voll");
    const F = await faktorEinrichten(K);
    const keks = await angemeldet(K.email, { zweifaktor: totp(F.geheimnis) });
    expect((await waehlen(keks, K.raum)).status).toBe(200);
    const vorEintrag = await laden().get(await fKey(K.accountId), { type: "json" });
    const buchVor = await buchDatei();
    expect(buchVor).not.toBe(null);

    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok, r.text).toBe(true);
    const geheimnis = ausText(r.text, /^ {2}([A-Z2-7]{16,})$/m);
    expect(geheimnis).toBeTruthy();
    expect(r.text).toMatch(/otpauth:\/\/totp\//);
    const codes = r.text.match(/^ {2}[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}$/mg) || [];
    expect(codes.length).toBe(10);
    expect(r.text).toMatch(/nur hier|nur jetzt/i);
    expect(r.text).toMatch(/persönlich/);
    expect(r.text).not.toContain(K.email);

    const nach = await laden().get(await fKey(K.accountId), { type: "json" });
    expect(nach.stand).toBe("aktiv");
    expect(typeof nach.uebergeben).toBe("string");
    expect(nach.generation).toBeTruthy();
    expect(nach.generation).not.toBe(vorEintrag.generation);
    expect(nach.ruecksprungSperre).toBeUndefined();
    expect(await buchDatei(), "Konto-Widerrufbuch unverändert").toBe(buchVor);

    /* Sitzungen beendet; das alte Gerät gilt nicht mehr. */
    expect((await waehlen(keks, K.raum)).status).toBe(401);
    weiter();
    expect((await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktor: totp(F.geheimnis) } })).status).toBe(401);
    /* Mit dem übergebenen Faktor: keine Sitzung, nur der Wechselweg. */
    weiter();
    const an = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktor: totp(geheimnis) } });
    expect(an.status, an.text).toBe(403);
    expect(an.daten.zweifaktor).toBe("wechseln");
    expect(keksWert(an.antwort.headers.get("set-cookie")) || "").toBe("");
    weiter();
    const wc = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktor: codes[0].trim() } });
    expect(wc.status).toBe(403);
    expect(wc.daten.zweifaktor).toBe("wechseln");
    weiter();
    const wh = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu",
      zweifaktor: totp(geheimnis) } });
    expect(wh.status).toBe(403);
    weiter();
    const b = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(geheimnis) } });
    expect(b.status, b.text).toBe(200);
    weiter();
    const ok = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen",
      zweifaktor: totp(b.daten.geheimnis) } });
    expect(ok.status, ok.text).toBe(200);
    const fertig = await laden().get(await fKey(K.accountId), { type: "json" });
    expect(fertig.uebergeben).toBeUndefined();
    /* Danach normal: Anmeldung mit dem neuen Gerät, Betrieb öffnet; der übergebene Seed gilt nicht mehr. */
    weiter();
    expect((await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktor: totp(geheimnis) } })).status).toBe(401);
    weiter();
    const k2 = await angemeldet(K.email, { zweifaktor: totp(b.daten.geheimnis) });
    expect((await waehlen(k2, K.raum)).status).toBe(200);
    expect(await buchDatei(), "Konto-Widerrufbuch nach dem Wechsel nur durch den Wechsel berührt").not.toBe(null);
  });

  it("auch über den gesperrten Platzhalter nach einem Rücksprung (Pflicht im Buch bleibt)", async () => {
    const K = await mitErsteinrichtung("ue-platz");
    await faktorEinrichten(K);
    const { sperrFaktor } = await import("../server/lib/kontowiderrufbuch.mjs");
    await laden().setJSON(await fKey(K.accountId), sperrFaktor(new Date().toISOString()));
    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok, r.text).toBe(true);
    const e = await laden().get(await fKey(K.accountId), { type: "json" });
    expect([e.stand, !!e.uebergeben, e.ruecksprungSperre]).toEqual(["aktiv", true, undefined]);
  });

  it("eine Protokollzeile ohne Geheimnis und ohne Adresse; das Werkzeug schreibt keine Datei", async () => {
    const K = await mitErsteinrichtung("ue-spur");
    await faktorEinrichten(K);
    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok).toBe(true);
    /* Die Zeile liegt unter der Art „anmelden-konto“ wie die übrigen Konto-Faktor-Zeilen. */
    const spur = getStore({ name: "centric-spur" });
    const { blobs } = await spur.list({ prefix: `${new Date().toISOString().slice(0, 10)}/anmelden-konto/` });
    const zeilen = JSON.stringify(await Promise.all(blobs.map((b) => spur.get(b.key, { type: "json" }))));
    expect(zeilen).toMatch(/Konto-Faktor · offline übergeben/);
    const geheimnis = ausText(r.text, /^ {2}([A-Z2-7]{16,})$/m);
    expect(zeilen).not.toContain(geheimnis);
    expect(zeilen).not.toContain(K.email);
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../werkzeug/kontofaktor-uebergeben.mjs", import.meta.url), "utf8");
    expect(q).not.toMatch(/writeFile|appendFile|createWriteStream|console\.log/);
    expect(q).toContain("ablageBelegen");
  });
});

/* --------------------------------------------------------------------------
   Review W14 zu 06d9d44d (Koordination 2026-12-03):
     M-1  `gewechselt: true` nur, wenn der Wechsel wirklich galt. Scheitert das Beenden der Sitzungen VOR dem Wechsel,
          ist nichts gewechselt — die Antwort darf es nicht behaupten (sonst meldet die Oberfläche „Gerät gewechselt“).
     L-5  Die Doku zeigt keinen Pfeffer inline (Shell-History); Werte kommen aus der .env (`node --env-file=…`).
     L-6  Werkzeug: gesperrter Platzhalter ohne Pflicht im Buch → verweigern; aktiver Faktor ohne Pflicht → die Pflicht
          VOR dem Schreiben nachtragen (sonst nichts geändert).
     L-7  Werkzeug: scheitert die Protokollzeile, geht das Geheimnis nicht verloren (Warnung, Ausgabe bleibt).
   -------------------------------------------------------------------------- */
describe("Review W14 zu 06d9d44d: M-1, L-5, L-6, L-7", () => {
  /** @type {any} */ let W;
  /** @type {any} */ let KA;
  beforeAll(async () => {
    W = await import("../werkzeug/kontofaktor-uebergeben.mjs");
    KA = await import("../server/lib/accountanmeldung.mjs");
  });
  const lauf = (argv, o) => W.ausfuehren(argv, { ...process.env }, o);
  const fKey = async (accountId) => `zweifaktor:${(await import("../server/lib/kontofaktor.mjs")).kontoFaktorId(accountId)}`;
  const wechselBegonnen = async (K, F) => {
    weiter();
    const b = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-beginnen", zweifaktor: totp(F.geheimnis) } });
    expect(b.status, b.text).toBe(200);
    weiter();
    return b.daten.geheimnis;
  };
  /** Ablage der Kontositzungen, deren `list` beim n-ten Aufruf (und danach) scheitert. */
  const ablageScheitertAb = (n) => {
    let aufrufe = 0;
    return { list: async () => { if (++aufrufe >= n) throw new Error("Ablage nicht lesbar"); return { blobs: [] }; },
      get: async () => null, delete: async () => {}, setJSON: async () => {} };
  };

  it("M-1 (Handler): Sitzungen VOR dem Wechsel nicht beendbar → 503 ohne `gewechselt`; der alte Faktor gilt, der Wechsel bleibt offen", async () => {
    const K = await mitErsteinrichtung("m1-handler");
    const F = await faktorEinrichten(K);
    const neu = await wechselBegonnen(K, F);
    const { rename, writeFile, rm: entfernen } = await import("node:fs/promises");
    const ordner = path.join(wurzel, "centric-accountsitzungen");
    await rename(ordner, `${ordner}.weg`).catch(() => {});
    await writeFile(ordner, "kein Ordner");   // readdir scheitert (ENOTDIR): ueberallAbmelden meldet fehler
    let r;
    try {
      r = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: totp(neu) } });
    } finally {
      await entfernen(ordner, { force: true });
      await rename(`${ordner}.weg`, ordner).catch(() => {});
    }
    expect(r.status, r.text).toBe(503);
    expect(r.daten.gewechselt).toBeUndefined();
    expect(r.daten.wiederherstellung).toBeUndefined();
    /* Nichts gewechselt: das alte Gerät meldet an, und der offene Wechsel lässt sich danach regulär bestätigen. */
    weiter();
    await angemeldet(K.email, { zweifaktor: totp(F.geheimnis) });
    weiter();
    const ok = await anfrage({ rumpf: { email: K.email, passwort: GUT, zweifaktorAktion: "wechsel-bestaetigen", zweifaktor: totp(neu) } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.daten.gewechselt).toBe(true);
  });

  it("M-1 (Bibliothek): `gewechselt` nur nach dem Wechsel; davor dieselbe Absage ohne die Marke", async () => {
    const K = await mitErsteinrichtung("m1-lib");
    const F = await faktorEinrichten(K);
    const neu = await wechselBegonnen(K, F);
    const vorher = await KA.kontoFaktorAktion(laden(), { email: K.email, passwort: GUT, aktion: "wechsel-bestaetigen",
      zweifaktor: totp(neu), sitzungsAblage: ablageScheitertAb(1) });
    expect([vorher.ok, vorher.grund, vorher.gewechselt]).toEqual([false, "sitzungen", undefined]);
    weiter();
    const danach = await KA.kontoFaktorAktion(laden(), { email: K.email, passwort: GUT, aktion: "wechsel-bestaetigen",
      zweifaktor: totp(neu), sitzungsAblage: ablageScheitertAb(2) });
    expect([danach.ok, danach.grund, danach.gewechselt]).toEqual([false, "sitzungen", true]);
    const s = readFileSync(new URL("../server/funktionen/anmeldung.mjs", import.meta.url), "utf8");
    expect(s).toContain("...(e.gewechselt === true ? { gewechselt: true } : {})");
    expect(s).not.toContain('zweifaktorAktion === "wechsel-bestaetigen" ? { gewechselt: true }');
  });

  it("L-6: gesperrter Platzhalter OHNE Pflicht im Buch → verweigert, nichts geändert", async () => {
    const K = await mitErsteinrichtung("l6-sperre");   // kein Faktor eingerichtet: keine Pflicht im Buch
    const { sperrFaktor } = await import("../server/lib/kontowiderrufbuch.mjs");
    const platz = sperrFaktor(new Date().toISOString());
    await laden().setJSON(await fKey(K.accountId), platz);
    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Platzhalter/);
    expect(r.text).toMatch(/Nichts geändert/);
    expect(await laden().get(await fKey(K.accountId), { type: "json" })).toEqual(platz);
  });

  it("L-6: aktiver Faktor ohne Pflicht im Buch → Pflicht zuerst nachgetragen, dann übergeben", async () => {
    const Q = await mitErsteinrichtung("l6-quelle");
    await faktorEinrichten(Q);
    const K = await mitErsteinrichtung("l6-ziel");     // ohne Pflicht im Buch
    const B = await import("../server/lib/kontowiderrufbuch.mjs");
    const KF = await import("../server/lib/kontofaktor.mjs");
    await laden().setJSON(await fKey(K.accountId), await laden().get(await fKey(Q.accountId), { type: "json" }));
    expect((await KF.kontoFaktorStand(laden(), K.accountId)).aktiv).toBe(true);
    expect(await B.kontoFaktorPflichtImBuch(laden(), K.accountId)).toBe(false);
    const r = await lauf(["--email", K.email, "--ja"]);
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/Faktorpflicht im Konto-Widerrufbuch nachgetragen/);
    expect(await B.kontoFaktorPflichtImBuch(laden(), K.accountId)).toBe(true);
  });

  it("L-7: scheitert die Protokollzeile, bleibt die Ausgabe (Geheimnis, Codes) mit klarer Warnung", async () => {
    const K = await mitErsteinrichtung("l7");
    await faktorEinrichten(K);
    const r = await lauf(["--email", K.email, "--ja"], { protokoll: async () => { throw new Error("Spur nicht schreibbar"); } });
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/^ {2}[A-Z2-7]{16,}$/m);
    expect((r.text.match(/^ {2}[A-Z0-9]{4}(?:-[A-Z0-9]{4}){3}$/mg) || []).length).toBe(10);
    expect(r.text).toMatch(/WARNUNG: Protokollzeile nicht geschrieben/);
    expect(r.text).not.toContain("Spur nicht schreibbar");
  });

  it("L-5: kein Pfeffer inline in Doku und Werkzeugköpfen; Werte aus der .env", () => {
    const dateien = ["docs/BETRIEBSHANDBUCH.md", "docs/acc45/wp32d-nachweis.md", "werkzeug/kontofaktor-uebergeben.mjs",
      "werkzeug/testbetrieb-anlegen.mjs", "werkzeug/ersteinrichtungscode-neu.mjs", "werkzeug/betreiber-2fa-zuruecksetzen.mjs",
      "deploy/migrationsprobe-lokal.mjs"];
    for (const d of dateien) {
      const q = readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
      expect(q, d).not.toMatch(/CENTRIC_PFEFFER=(\.\.\.|<|…)/);
      expect(q, d).toMatch(/--env-file=/);
    }
  });
});

/* --------------------------------------------------------------------------
   Review W13 zu 4fbf9fb2 (Koordination 2026-12-03), Notfallweg:
     L-1  Die vier Betreiberwerkzeuge prüfen den Pfeffer VOR dem ersten Schreiben gegen die vorhandenen gepfefferten
          Faktor-Kapseln (GCM-Merkmal, server/lib/pfeffer-pruefen.mjs); passt er nicht: „Pfeffer passt nicht zum Betrieb“,
          nichts geschrieben. Doku: kein `set -a; . ./.env` (führt die .env als Shellcode aus); Pfeffer ohne $ und
          Leerzeichen, einheitlich gequotet; Node ≥ 20.6; das CENTRIC_DATEN-Präfix ist Pflicht.
     L-2  ENTWICKLUNG.md: begründet ausgenommen — dort steht nur der feste, öffentliche Entwicklungswert „dev“.
     I-1  Bricht die Übergabe nach dem Pflichtnachtrag ab, nennt die Meldung den schon geschriebenen Nachtrag.
   -------------------------------------------------------------------------- */
describe("Review W13 zu 4fbf9fb2: L-1, L-2, I-1", () => {
  const FALSCH = "pfeffer-der-nicht-passt-9876543210";
  const fKey = async (accountId) => `zweifaktor:${(await import("../server/lib/kontofaktor.mjs")).kontoFaktorId(accountId)}`;
  /** Alle Schlüssel und Werte der Ablage „centric“ (für „nichts geschrieben“). */
  const abbild = async () => {
    const s = laden();
    const { blobs } = await s.list({ prefix: "" });
    const aus = {};
    for (const b of blobs) aus[b.key] = await s.get(b.key, { type: "json" }).catch(() => "unlesbar");
    return JSON.stringify(aus);
  };

  it("L-1: Prüfhilfe — passender Pfeffer öffnet eine Kapsel, falscher keine; ohne Kapseln „nicht prüfbar“", async () => {
    const K = await mitErsteinrichtung("l1-hilfe");
    await faktorEinrichten(K);
    const { pfefferGegenpruefen } = await import("../server/lib/pfeffer-pruefen.mjs");
    expect(await pfefferGegenpruefen(laden(), process.env.CENTRIC_PFEFFER)).toEqual({ ok: true, pruefbar: true });
    const f = await pfefferGegenpruefen(laden(), FALSCH);
    expect(f.ok).toBe(false);
    expect(f.text).toMatch(/Pfeffer passt nicht zum Betrieb/);
    expect(f.text).not.toContain(FALSCH);
    const leer = { list: async () => ({ blobs: [] }), get: async () => null };
    expect(await pfefferGegenpruefen(leer, FALSCH)).toEqual({ ok: true, pruefbar: false });
  });

  it("L-1: kontofaktor-uebergeben, ersteinrichtungscode-neu, testbetrieb-anlegen mit falschem Pfeffer → Abbruch, nichts geschrieben", async () => {
    const K = await mitErsteinrichtung("l1-werk");
    await faktorEinrichten(K);
    const L = await mitErsteinrichtung("l1-ohne");      // Leitung ohne Faktor (Ziel für einen neuen Ersteinrichtungscode)
    const env = { ...process.env, CENTRIC_PFEFFER: FALSCH };
    const vorher = await abbild();
    const laeufe = [
      [await import("../werkzeug/kontofaktor-uebergeben.mjs"), ["--email", K.email, "--ja"]],
      [await import("../werkzeug/ersteinrichtungscode-neu.mjs"), ["--email", L.email, "--ja"]],
      [await import("../werkzeug/testbetrieb-anlegen.mjs"), ["--email", "niemand-l1@example.org", "--ersteinrichtung", "--ja"]],
    ];
    for (const [W, argv] of laeufe) {
      const r = await W.ausfuehren(argv, env);
      expect(r.ok, r.text).toBe(false);
      expect(r.text).toMatch(/Pfeffer passt nicht zum Betrieb/);
      expect(r.text).toMatch(/Nichts geändert/);
    }
    expect(await abbild(), "Ablage unverändert").toBe(vorher);
    /* Mit dem richtigen Pfeffer läuft derselbe Weg (Gegenprobe). */
    const r = await (await import("../werkzeug/ersteinrichtungscode-neu.mjs")).ausfuehren(["--email", L.email, "--ja"], { ...process.env });
    expect(r.ok, r.text).toBe(true);
  });

  it("L-1: betreiber-2fa-zuruecksetzen mit falschem Pfeffer → Ausgang 1, „Pfeffer passt nicht“, nichts geschrieben", async () => {
    const K = await mitErsteinrichtung("l1-betreiber");
    await faktorEinrichten(K);
    const vorher = await abbild();
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, [new URL("../werkzeug/betreiber-2fa-zuruecksetzen.mjs", import.meta.url).pathname, "--ja"],
      { input: "BETREIBER-CODE-L1\n", env: { ...process.env, CENTRIC_PFEFFER: FALSCH }, encoding: "utf8", timeout: 60000 });
    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toMatch(/Pfeffer passt nicht zum Betrieb/);
    expect(r.stderr).not.toContain(FALSCH);
    expect(await abbild(), "Ablage unverändert").toBe(vorher);
  });

  it("I-1: Abbruch nach dem Pflichtnachtrag nennt den schon geschriebenen Nachtrag", async () => {
    const Q = await mitErsteinrichtung("i1-quelle");
    await faktorEinrichten(Q);
    const K = await mitErsteinrichtung("i1-ziel");
    const B = await import("../server/lib/kontowiderrufbuch.mjs");
    await laden().setJSON(await fKey(K.accountId), await laden().get(await fKey(Q.accountId), { type: "json" }));
    const { rename, writeFile, rm: entfernen } = await import("node:fs/promises");
    const ordner = path.join(wurzel, "centric-accountsitzungen");
    await rename(ordner, `${ordner}.weg`).catch(() => {});
    await writeFile(ordner, "kein Ordner");   // ueberallAbmelden scheitert NACH dem Nachtrag
    let r;
    try {
      r = await (await import("../werkzeug/kontofaktor-uebergeben.mjs")).ausfuehren(["--email", K.email, "--ja"], { ...process.env });
    } finally {
      await entfernen(ordner, { force: true });
      await rename(`${ordner}.weg`, ordner).catch(() => {});
    }
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Nichts am Faktor geändert/);
    expect(r.text).toMatch(/Faktorpflicht .*bereits nachgetragen/);
    expect(await B.kontoFaktorPflichtImBuch(laden(), K.accountId)).toBe(true);
  });

  it("L-1/L-2 Doku: kein `set -a`, Quoting, Node ≥ 20.6, CENTRIC_DATEN Pflicht; ENTWICKLUNG.md nur mit dem Entwicklungswert", () => {
    const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
    for (const d of ["docs/BETRIEBSHANDBUCH.md", "werkzeug/kontofaktor-uebergeben.mjs", "werkzeug/testbetrieb-anlegen.mjs",
      "werkzeug/ersteinrichtungscode-neu.mjs", "werkzeug/betreiber-2fa-zuruecksetzen.mjs", "docs/acc45/wp32d-nachweis.md",
      "deploy/migrationsprobe-lokal.mjs"])
      expect(lies(d), d).not.toMatch(/set -a/);
    const h = lies("docs/BETRIEBSHANDBUCH.md");
    expect(h).toMatch(/Node ≥ 20\.6/);
    expect(h).toMatch(/ohne `\$` und ohne Leerzeichen/);
    expect(h).toMatch(/einheitlich gequotet/);
    expect(h).toMatch(/CENTRIC_DATEN.{0,40}Pflicht/);
    expect(h).toMatch(/Pfeffer passt nicht zum Betrieb/);
    /* L-2: ENTWICKLUNG.md zeigt den Pfeffer inline, aber nur den festen, öffentlichen Entwicklungswert „dev“ für
       ./daten-dev — kein Betriebsgeheimnis, nichts für die Shell-History zu schützen. Jeder andere Wert dort fällt auf. */
    const e = lies("ENTWICKLUNG.md");
    const werte = [...e.matchAll(/CENTRIC_PFEFFER=(\S+)/g)].map((m) => m[1]);
    expect(werte.length).toBeGreaterThan(0);
    expect(werte.every((w) => w === "dev")).toBe(true);
  });
});
