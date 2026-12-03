/* ==========================================================================
   W5 — Zweiter Faktor am Konto: neue Wiederherstellungscodes und der Weg bei verlorenem Ersteinrichtungscode

   1. GET /api/account/sitzung meldet `zweifaktor: true`, wenn die Kontositzung mit bestandenem Faktor entstand — die
      Oberfläche bietet dann „Neue Wiederherstellungscodes“ an (vorhandener Serverweg zweifaktorAktion
      „wiederherstellung-neu“: Adresse, Passwort UND frischer Code aus der App; die Sitzung bleibt).
   2. Kein Selbstbedienungsweg zu einem neuen Ersteinrichtungscode: Er stützte sich allein auf das Passwort (eine
      frische Kontositzung entsteht vor der Einrichtung ebenfalls nur mit dem Passwort) und höbe OPT-1-F, Option A
      (Befund 1) auf. Der Weg ist das Betreiberwerkzeug werkzeug/ersteinrichtungscode-neu.mjs (ohne Netz, Server
      gestoppt): nur ohne aktiven Faktor, nur für eine aktive Leitungs-Mitgliedschaft; ein noch offener früherer Code
      des Kontos gilt danach nicht mehr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const GUT = "Nordwind und Sonne 1846";
const T0 = Date.UTC(2026, 11, 3, 10, 0, 15);
const P_AN = "/api/account/anmelden";
const P_TB = "/api/account/testbetrieb";
const P_WAHL = "/api/account/betrieb";
const P_SITZ = "/api/account/sitzung";
const CODE_MUSTER = /^ {2}([A-Z0-9]{4}(?:-[A-Z0-9]{4}){3})$/m;

let wurzel, getStore, handler, KEKS, A, P, E, W;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
let zaehler = 0;
const herkunft = () => `10.82.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-konto-faktor-sb-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w5-sb-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of ["anmelden-konto", "zweifaktor", "konto-sitzung", "starten"])
    if (schutz.GRENZEN[art]) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  E = await import("../server/lib/zugangscode-ersteinrichtung.mjs");
  W = await import("../werkzeug/ersteinrichtungscode-neu.mjs");
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(() => {
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
});

const laden = () => getStore({ name: "centric", consistency: "strong" });

async function anfrage(pfad, { methode = "POST", rumpf = {}, keks = null } = {}) {
  const kopf = { "x-forwarded-for": herkunft(), host: WIRT, origin: EIGEN };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }));
  let daten = null; try { daten = await a.clone().json(); } catch { /* */ }
  return { status: a.status, daten, text: JSON.stringify(daten), setKeks: a.headers.get("set-cookie") };
}
const keksAus = (kopf) => (new RegExp(`${KEKS}=([^;]*)`).exec(String(kopf || "")) || [])[1] || null;
async function angemeldet(email, mehr = {}) {
  const an = await anfrage(P_AN, { rumpf: { email, passwort: GUT, ...mehr } });
  expect(an.status, an.text).toBe(200);
  weiter();
  return keksAus(an.setKeks);
}

/** Selbst registriertes Konto mit Testbetrieb; mit `pflicht` samt Ersteinrichtungscode aus der Antwort. */
async function mitTestbetrieb(email, { pflicht = false } = {}) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email, status: "eingeladen", selbstbedienung: true,
    profil: { vorname: "Erika", nachname: "Muster", betriebsname: "Pflegeheim Sonnenhof" } });
  if (!e.ok) throw new Error(`Account: ${e.grund}`);
  await A.emailBestaetigen(s, e.account.id);
  await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  await A.accountAendern(s, e.account.id, { status: "aktiv" });
  if (pflicht) process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  const keks = await angemeldet(email);
  const r = await anfrage(P_TB, { keks });
  expect(r.status, r.text).toBe(201);
  return { id: e.account.id, email, keks, raum: r.daten.raum, code: r.daten.ersteinrichtung ? r.daten.ersteinrichtung.code : null };
}

async function faktorEinrichten(k, code) {
  const b = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
  expect(b.status, b.text).toBe(200);
  const f = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "bestaetigen",
    ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis) } });
  expect(f.status, f.text).toBe(200);
  weiter();
  return { geheimnis: b.daten.geheimnis, codes: f.daten.wiederherstellung };
}

const env = () => ({ ...process.env });

describe("Sitzung meldet den bestandenen Faktor", () => {
  it("ohne Faktor kein Feld; mit Faktor zweifaktor: true", async () => {
    const k = await mitTestbetrieb("sb-sitzung@example.org", { pflicht: true });
    const ohne = await anfrage(P_SITZ, { methode: "GET", keks: k.keks });
    expect(ohne.status).toBe(200);
    expect("zweifaktor" in ohne.daten).toBe(false);
    const f = await faktorEinrichten(k, k.code);
    const keks = await angemeldet(k.email, { zweifaktor: totp(f.geheimnis) });
    const mit = await anfrage(P_SITZ, { methode: "GET", keks });
    expect(mit.status).toBe(200);
    expect(mit.daten).toMatchObject({ ok: true, angemeldet: true, email: k.email, zweifaktor: true });
  });
});

describe("Neue Wiederherstellungscodes (vorhandener Weg, wie die Oberfläche ihn ruft)", () => {
  it("Passwort + frischer Code aus der App: neue Codes, alte ungültig, Sitzung bleibt", async () => {
    const k = await mitTestbetrieb("sb-neu@example.org", { pflicht: true });
    const f = await faktorEinrichten(k, k.code);
    const keks = await angemeldet(k.email, { zweifaktor: totp(f.geheimnis) });
    /* Ein Wiederherstellungscode taugt dafür nicht. */
    const wh = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: f.codes[0] } });
    expect(wh.status).toBe(401);
    const n = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: totp(f.geheimnis) } });
    expect(n.status, n.text).toBe(200);
    expect(n.daten.wiederherstellung).toHaveLength(f.codes.length);
    expect(n.daten.wiederherstellung).not.toContain(f.codes[1]);
    expect((await anfrage(P_SITZ, { methode: "GET", keks })).status).toBe(200);
    weiter();
    expect((await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktor: f.codes[1] } })).status).toBe(401);
    expect((await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktor: n.daten.wiederherstellung[0] } })).status).toBe(200);
  });
});

describe("Verlorener Ersteinrichtungscode / Schalter später eingeschaltet: Betreiberwerkzeug", () => {
  it("ohne --ja, ohne Adresse, unbekanntes Konto, ohne Pfeffer: nichts", async () => {
    expect((await W.ausfuehren(["--email", "x@example.org"], env())).ok).toBe(false);
    expect((await W.ausfuehren(["--ja"], env())).ok).toBe(false);
    expect((await W.ausfuehren(["--email", "niemand-sb@example.org", "--ja"], env())).ok).toBe(false);
    const ohnePfeffer = env(); delete ohnePfeffer.CENTRIC_PFEFFER;
    expect((await W.ausfuehren(["--email", "x@example.org", "--ja"], ohnePfeffer)).text).toMatch(/CENTRIC_PFEFFER/);
  });

  it("Schalter später an: Betrieb ohne Code bekommt einen; damit Faktor und Betrieb als Leitung", async () => {
    const k = await mitTestbetrieb("sb-spaeter@example.org");
    expect(k.code).toBe(null);
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    expect((await anfrage(P_WAHL, { rumpf: { raum: k.raum }, keks: k.keks })).status).toBe(403);
    const r = await W.ausfuehren(["--email", k.email, "--ja"], env());
    expect(r.ok, r.text).toBe(true);
    const code = (CODE_MUSTER.exec(r.text) || [])[1];
    expect(code, r.text).toBeTruthy();
    expect(r.text).toContain(k.raum);
    const f = await faktorEinrichten(k, code);
    const keks = await angemeldet(k.email, { zweifaktor: totp(f.geheimnis) });
    const w = await anfrage(P_WAHL, { rumpf: { raum: k.raum }, keks });
    expect(w.status, w.text).toBe(200);
    expect(w.daten.rolle).toBe("leitung");
  });

  it("Code verloren: neuer Code, der alte gilt nicht mehr", async () => {
    const k = await mitTestbetrieb("sb-verloren@example.org", { pflicht: true });
    expect((await E.ersteinrichtungFuerKonto(laden(), { code: k.code, accountId: k.id })).ok).toBe(true);
    const r = await W.ausfuehren(["--email", k.email, "--ja"], env());
    expect(r.ok, r.text).toBe(true);
    expect(r.text).toMatch(/1 früherer Code gilt nicht mehr/);
    const neu = CODE_MUSTER.exec(r.text)[1];
    expect(neu).not.toBe(k.code);
    expect((await E.ersteinrichtungFuerKonto(laden(), { code: k.code, accountId: k.id })).ok).toBe(false);
    const alt = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: k.code } });
    expect(alt.status).toBe(403);
    await faktorEinrichten(k, neu);
  });

  it("aktiver Faktor: kein neuer Code (dafür gibt es Wiederherstellungscodes und den Verlustweg)", async () => {
    const k = await mitTestbetrieb("sb-aktiv@example.org", { pflicht: true });
    await faktorEinrichten(k, k.code);
    const r = await W.ausfuehren(["--email", k.email, "--ja"], env());
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/schon eingerichtet/);
    expect(r.text).not.toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
  });

  it("ohne aktive Leitungs-Mitgliedschaft: nichts", async () => {
    const s = laden();
    const e = await A.accountAnlegen(s, { email: "sb-ohne@example.org", status: "eingeladen", selbstbedienung: false,
      profil: { vorname: "Ohne", nachname: "Betrieb", betriebsname: "Nichts" } });
    expect(e.ok).toBe(true);
    const r = await W.ausfuehren(["--email", "sb-ohne@example.org", "--ja"], env());
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/keine aktive Leitungs-Mitgliedschaft/);
  });
});

/* Oberfläche (src/lib/konto-api.js, src/konto.jsx). */
describe("Oberfläche", () => {
  const attrappe = (status, rumpf) => {
    const aufrufe = [];
    const f = async (url, o) => { aufrufe.push({ url, o }); return { status, json: async () => rumpf }; };
    return { f, aufrufe };
  };

  it("wiederherstellungNeu: POST /api/account/anmelden mit zweifaktorAktion, Ausweis nur im Rumpf", async () => {
    const K = await import("../src/lib/konto-api.js");
    const a = attrappe(200, { ok: true, wiederherstellung: ["W1"] });
    expect((await K.wiederherstellungNeu("e@x.example", "pw", "123456", a.f)).wiederherstellung).toEqual(["W1"]);
    expect(a.aufrufe[0].url).toBe(P_AN);
    expect(JSON.parse(a.aufrufe[0].o.body)).toEqual({ email: "e@x.example", passwort: "pw",
      zweifaktorAktion: "wiederherstellung-neu", zweifaktor: "123456" });
  });

  it("sitzung() reicht zweifaktor durch, sonst unverändert", async () => {
    const K = await import("../src/lib/konto-api.js");
    expect(await K.sitzung(attrappe(200, { ok: true, angemeldet: true, email: "a@b.example", zweifaktor: true }).f))
      .toEqual({ angemeldet: true, email: "a@b.example", zweifaktor: true });
    expect(await K.sitzung(attrappe(200, { ok: true, angemeldet: true, email: "a@b.example" }).f))
      .toEqual({ angemeldet: true, email: "a@b.example" });
  });

  it("konto.jsx: neue Codes nur mit Faktor-Sitzung; ohne Code ein Hinweis auf den Betreiber, kein Netzweg zu einem neuen Code", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../src/konto.jsx", import.meta.url), "utf8");
    expect(q).toContain("{stand.zweifaktor && <WiederherstellungNeu");
    expect(q).toContain("api.wiederherstellungNeu(email, passwort, appCode.trim())");
    const teil = q.slice(q.indexOf("export function WiederherstellungNeu"));
    expect(teil).toContain("Ich habe die neuen Wiederherstellungscodes sicher abgelegt.");
    expect(q).toContain("data-konto-faktor-betreiber");
    expect(q).toContain("HILFE_MAIL");
    const api = readFileSync(new URL("../src/lib/konto-api.js", import.meta.url), "utf8");
    expect(api).not.toMatch(/ersteinrichtungscode-neu|\/api\/account\/ersteinrichtung/);
  });
});
