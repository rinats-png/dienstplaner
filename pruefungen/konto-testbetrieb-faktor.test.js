/* ==========================================================================
   W5 — Konto-Testbetrieb: Nachfassliste und zweiter Faktor (server/funktionen/anmeldung.mjs)

   1. Ein über das Konto angelegter Testbetrieb steht in der Betreiber-Nachfassliste `selbststarts` — mit genau den
      Feldern des öffentlichen Selbststarts (starten.mjs), ohne personenbezogene Zusatzdaten (keine Adresse, keine
      Kontokennung, kein Name einer Person).
   2. Unter Rollenpflicht trägt die Antwort einmal den Ersteinrichtungscode (lib/zugangscode-ersteinrichtung.mjs, an dieses Konto gebunden).
      Mit ihm, Adresse und Passwort richtet das Konto seinen zweiten Faktor ein (vorhandener Weg
      /api/account/anmelden mit zweifaktorAktion). Danach öffnet es unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 seinen
      Betrieb als Leitung — vorher nicht.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const GUT = "Nordwind und Sonne 1846";
const T0 = Date.UTC(2026, 11, 3, 9, 0, 15);
const P_AN = "/api/account/anmelden";
const P_TB = "/api/account/testbetrieb";
const P_WAHL = "/api/account/betrieb";

let wurzel, getStore, handler, KEKS, A, P;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
let zaehler = 0;
const herkunft = () => `10.81.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-konto-tb-faktor-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-w5-faktor-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  const modul = await import("../server/funktionen/anmeldung.mjs");
  handler = modul.default;
  KEKS = modul.COOKIE;
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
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

async function anfrage(pfad, { rumpf = {}, keks = null, xff = null } = {}) {
  const kopf = { "x-forwarded-for": xff || herkunft(), host: WIRT, origin: EIGEN, "content-type": "application/json" };
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await handler(new Request(`${EIGEN}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }));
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

/** Ein selbst registriertes, fertiges Konto (Profil, bestätigt, Passwort, Anspruch offen) und seine Sitzung. */
async function selbstregistriert(email) {
  const s = laden();
  const e = await A.accountAnlegen(s, { email, status: "eingeladen", selbstbedienung: true,
    profil: { vorname: "Erika", nachname: "Muster", betriebsname: "Pflegeheim Sonnenhof" } });
  if (!e.ok) throw new Error(`Account: ${e.grund}`);
  await A.emailBestaetigen(s, e.account.id);
  await A.passwortSetzen(s, e.account.id, await P.passwortAblegen(GUT));
  await A.accountAendern(s, e.account.id, { status: "aktiv" });
  return { id: e.account.id, email, keks: await angemeldet(email) };
}

describe("Konto-Testbetrieb: Nachfassliste des Betreibers", () => {
  it.each([["ohne Rollenpflicht", undefined, 0], ["mit Rollenpflicht", "1", 1]])(
    "Eintrag in selbststarts mit den Feldern des Selbststarts, ohne personenbezogene Zusatzdaten (%s)", async (_, pflicht, zugaenge) => {
      if (pflicht) process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = pflicht;
      const vorher = (await laden().get("selbststarts", { type: "json" })) || [];
      const k = await selbstregistriert(`tb-liste-${zugaenge}@example.org`);
      const r = await anfrage(P_TB, { keks: k.keks });
      expect(r.status, r.text).toBe(201);
      expect("ersteinrichtung" in r.daten).toBe(!!pflicht);
      const liste = await laden().get("selbststarts", { type: "json" });
      expect(liste).toHaveLength(vorher.length + 1);
      const e = liste[0];
      /* Dieselben Schlüssel wie starten.mjs (raum, name, branche, email, zugaenge, angelegt, laeuftAb, herkunft). */
      expect(Object.keys(e).sort()).toEqual(["angelegt", "branche", "email", "herkunft", "laeuftAb", "name", "raum", "zugaenge"]);
      expect(e).toMatchObject({ raum: r.daten.raum, name: "Pflegeheim Sonnenhof", branche: "sonstige", email: null,
        zugaenge, laeuftAb: r.daten.laeuftAb });
      expect(e.herkunft).toMatch(/^a:/);
      expect(new Date(e.angelegt).getTime()).toBe(jetzt);
      const text = JSON.stringify(e);
      for (const verboten of [k.id, k.email, "Erika", "Muster", ...(pflicht ? [r.daten.ersteinrichtung.code] : [])])
        expect(text).not.toContain(verboten);
    });

  it("ohne Anspruch kein Eintrag", async () => {
    const k = await selbstregistriert("tb-liste-zwei@example.org");
    expect((await anfrage(P_TB, { keks: k.keks })).status).toBe(201);
    const n = ((await laden().get("selbststarts", { type: "json" })) || []).length;
    expect((await anfrage(P_TB, { keks: k.keks })).status).toBe(409);
    expect(((await laden().get("selbststarts", { type: "json" })) || []).length).toBe(n);
  });
});

describe("Konto-Testbetrieb: zweiter Faktor unter Rollenpflicht", () => {
  it("Ersteinrichtungscode einmal in der Antwort; damit Faktor einrichten; danach öffnet die Leitung ihren Betrieb", async () => {
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const k = await selbstregistriert("tb-faktor@example.org");
    const r = await anfrage(P_TB, { keks: k.keks });
    expect(r.status, r.text).toBe(201);
    expect(r.daten.ersteinrichtung.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    expect(new Date(r.daten.ersteinrichtung.bis).getTime()).toBe(jetzt + 72 * 3600 * 1000);

    /* Ohne Faktor: Pflicht greift. */
    const ohne = await anfrage(P_WAHL, { rumpf: { raum: r.daten.raum }, keks: k.keks });
    expect(ohne.status, ohne.text).toBe(403);
    expect(ohne.daten.fehler).toBe("zweifaktor-pflicht");

    /* Einrichtung über den vorhandenen Weg. */
    const code = r.daten.ersteinrichtung.code;
    const b = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
    expect(b.status, b.text).toBe(200);
    expect(b.daten.otpauth).toMatch(/^otpauth:\/\/totp\//);
    const f = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "bestaetigen",
      ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis) } });
    expect(f.status, f.text).toBe(200);
    expect(f.daten.wiederherstellung.length).toBeGreaterThan(0);
    weiter();

    /* Anmeldung: Passwort allein reicht nicht mehr; mit Code aus der App schon. */
    const nur = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT } });
    expect(nur.status).toBe(401);
    expect(nur.daten.zweifaktor).toBe("erforderlich");
    const keks = await angemeldet(k.email, { zweifaktor: totp(b.daten.geheimnis) });
    const w = await anfrage(P_WAHL, { rumpf: { raum: r.daten.raum }, keks });
    expect(w.status, w.text).toBe(200);
    expect(w.daten).toMatchObject({ ok: true, rolle: "leitung", raum: r.daten.raum });

    /* Der Code ist verbraucht: keine zweite Einrichtung damit. */
    const nochmal = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
    expect(nochmal.status).toBe(409);
  });

  it("Wiederherstellungscode taugt für die Anmeldung (einmal)", async () => {
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    const k = await selbstregistriert("tb-faktor-wh@example.org");
    const r = await anfrage(P_TB, { keks: k.keks });
    const code = r.daten.ersteinrichtung.code;
    const b = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
    const f = await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktorAktion: "bestaetigen",
      ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis) } });
    weiter();
    const wh = f.daten.wiederherstellung[0];
    const keks = await angemeldet(k.email, { zweifaktor: wh });
    expect((await anfrage(P_WAHL, { rumpf: { raum: r.daten.raum }, keks })).status).toBe(200);
    expect((await anfrage(P_AN, { rumpf: { email: k.email, passwort: GUT, zweifaktor: wh } })).status).toBe(401);
  });
});

/* Oberfläche (src/lib/konto-api.js, src/konto.jsx): Einrichtung über den vorhandenen Weg, Ausweis im Rumpf (nie in der
   Adresse), Anmeldung mit Code aus der App oder Wiederherstellungscode. */
describe("Oberfläche: zweiter Faktor am Konto", () => {
  const attrappe = (status, rumpf) => {
    const aufrufe = [];
    const f = async (url, o) => { aufrufe.push({ url, o }); return { status, json: async () => rumpf }; };
    return { f, aufrufe };
  };

  it("beginnen und bestätigen: POST /api/account/anmelden mit zweifaktorAktion, Ausweis nur im Rumpf", async () => {
    const K = await import("../src/lib/konto-api.js");
    const a = attrappe(200, { ok: true, geheimnis: "ABCD", otpauth: "otpauth://totp/x" });
    expect((await K.faktorBeginnen("e@x.example", "pw", "AAAA-BBBB-CCCC-DDDD", a.f)).geheimnis).toBe("ABCD");
    expect(a.aufrufe[0].url).toBe(P_AN);
    expect(JSON.parse(a.aufrufe[0].o.body)).toEqual({ email: "e@x.example", passwort: "pw", zweifaktorAktion: "beginnen",
      ersteinrichtungscode: "AAAA-BBBB-CCCC-DDDD" });
    const b = attrappe(200, { ok: true, wiederherstellung: ["W1", "W2"] });
    expect((await K.faktorBestaetigen("e@x.example", "pw", "AAAA-BBBB-CCCC-DDDD", "123456", b.f)).wiederherstellung).toEqual(["W1", "W2"]);
    expect(JSON.parse(b.aufrufe[0].o.body)).toEqual({ email: "e@x.example", passwort: "pw", zweifaktorAktion: "bestaetigen",
      ersteinrichtungscode: "AAAA-BBBB-CCCC-DDDD", zweifaktor: "123456" });
  });

  it("Absagen des Servers kommen verständlich an (Ersteinrichtungscode, falscher Code, Bremse)", async () => {
    const K = await import("../src/lib/konto-api.js");
    const fall = async (status, rumpf) => K.faktorBeginnen("e", "p", "c", attrappe(status, rumpf).f).then(() => null, (e) => e);
    expect((await fall(403, { ok: false, fehler: "ersteinrichtung",
      hinweis: "Für die Einrichtung des zweiten Faktors ist der gültige Ersteinrichtungscode dieses Kontos nötig." })).message)
      .toMatch(/Ersteinrichtungscode/);
    const falsch = await fall(401, { ok: false, fehler: "zweifaktor", zweifaktor: "zweifaktor-falsch", hinweis: "Der Code stimmt nicht." });
    expect(falsch.message).toBe("Der Code stimmt nicht.");
    expect((await fall(429, { text: "Bitte in 5 Minuten erneut versuchen." })).message).toBe("Bitte in 5 Minuten erneut versuchen.");
  });

  it("konto.jsx: Einrichtung nach dem Testbetrieb mit Code, sonst bei Pflicht-Absage; Codefeld nimmt Wiederherstellungscodes", async () => {
    const { readFileSync } = await import("node:fs");
    const q = readFileSync(new URL("../src/konto.jsx", import.meta.url), "utf8");
    expect(q).toContain("d && d.ersteinrichtung ? setFaktor(d.ersteinrichtung)");
    /* E-16 (w6b/zweifaktor-ui): Die Pflicht-Absage öffnet den Einrichtungsweg weiterhin; zusätzlich jede Antwort mit
       zweifaktor: "einrichten" (die Bedingung ist nur erweitert, nicht ersetzt). */
    expect(q).toContain('setFaktorFehlt(x.zweifaktor === "einrichten" || x.fehler === "zweifaktor-pflicht")');
    expect(q).toContain("api.faktorBeginnen(email, passwort, ecode.trim())");
    expect(q).toContain("api.faktorBestaetigen(email, passwort, ecode.trim(), appCode.trim())");
    expect(q).toMatch(/id="konto-zf" label="Code aus der App oder Wiederherstellungscode" F=\{F\} \{\.\.\.CODEFELD\}/);
    /* Nichts davon in den Speicher des Browsers oder in die Adresse. */
    const teil = q.slice(q.indexOf("export function FaktorEinrichten"), q.indexOf("/* ------------------------------- Anmeldeseite"));
    expect(teil.length).toBeGreaterThan(500);
    expect(teil).not.toMatch(/localStorage|sessionStorage|history\.|location\./);
  });
});
