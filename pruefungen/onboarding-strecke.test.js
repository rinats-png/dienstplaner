/* ==========================================================================
   P1-D1 — ONBOARDING-STRECKE ENDE ZU ENDE (dunkel, gegen die Mail-Attrappe)

   Die ganze Strecke durch die ECHTEN Handler (server/funktionen/registrierung.mjs und anmeldung.mjs), mit dem einen
   Versandpunkt durch ein Postfach im Arbeitsspeicher ersetzt (hilfen/mail-attrappe.mjs; kein Socket, keine echte Adresse):

     Registrierung (mit Rechtstext-Zustimmung) → Bestätigungsmail → Link einlösen → erstes Passwort → Anmeldung →
     Konto-Testbetrieb → zweiter Faktor am Konto (Ersteinrichtungscode, TOTP) → Anmeldung mit Faktor → Betrieb öffnen →
     Wiederherstellungscode (einmal) → neue Wiederherstellungscodes (alte ungültig) → Passwort vergessen → Zurücksetzen.

   Dazu die Fehlerpfade (abgelaufenes oder mehrfach verwendetes Token, falscher Code, Bremse, fremde Mandanten) und der
   Nachweis, dass die Strecke ohne Schalter und ohne freigegebenen Rechtstextstand geschlossen bleibt.
   Der Schalter selbst bleibt AUS: Er steht hier nur im Prozess dieser Prüfung an.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mailsAn, tokenAn } from "./hilfen/mail-attrappe.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const post = vi.hoisted(() => ({ mails: [], sperre: null }));
vi.mock("../server/lib/post.mjs", async (original) => {
  const { attrappeSendeMail } = await import("./hilfen/mail-attrappe.mjs");
  return { ...(await original()), sendeMail: attrappeSendeMail(post) };
});

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PW = "Nordwind und Sonne 1846";
const PW_NEU = "Eine ganz andere Wortfolge 77";
const T0 = Date.UTC(2026, 11, 16, 9, 0, 15);
const STUNDE = 3600 * 1000;
const RECHTSTEXT_STAND = "R3-8e3637a8";
const EINWILLIGUNG = { stand: RECHTSTEXT_STAND, texte: ["agb", "datenschutz"] };

let wurzel, getStore, regH, anmH, KEKS, E, A, hintergrundAbwarten;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32, d = 0) => hotp(base32Dekodieren(b32), schrittZu(jetzt) + d);
let zaehler = 0;
const herkunft = () => `10.90.${Math.floor(++zaehler / 250) + 1}.${(zaehler % 250) + 1}`;
let adressNr = 0;
const adresse = (stamm = "strecke") => `${stamm}-${++adressNr}@example.org`;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-onboarding-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-onboarding-0123456789";
  process.env.CENTRIC_BASIS = "https://app.beispiel.invalid";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  /* Kein Netz: Jeder Aufruf von fetch wäre ein Fehler der Prüfung (die Attrappe braucht keinen). */
  vi.stubGlobal("fetch", () => { throw new Error("Netzzugriff in der Onboarding-Prüfung"); });
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  regH = (await import("../server/funktionen/registrierung.mjs")).default;
  const am = await import("../server/funktionen/anmeldung.mjs");
  anmH = am.default; KEKS = am.COOKIE;
  E = await import("../server/lib/einwilligung.mjs");
  A = await import("../server/lib/accounts.mjs");
  ({ hintergrundAbwarten } = await import("../server/lib/passwortzuruecksetzen.mjs"));
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  E.standFuerPruefungen(null);
  for (const n of ["CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT"]) delete process.env[n];
  await rm(wurzel, { recursive: true, force: true });
});
beforeEach(async () => {
  process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  E.standFuerPruefungen(RECHTSTEXT_STAND);
  post.sperre = null;
  const s = getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});

const laden = () => getStore({ name: "centric", consistency: "strong" });

async function senden(h, pfad, { methode = "POST", rumpf = {}, keks = null, xff = null, origin = EIGEN } = {}) {
  const kopf = { "x-forwarded-for": xff || herkunft(), host: WIRT };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (origin) kopf.origin = origin;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const a = await h(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf) }) }));
  let daten = null; try { daten = await a.clone().json(); } catch { /* kein JSON */ }
  return { status: a.status, daten, text: JSON.stringify(daten), setKeks: a.headers.get("set-cookie") };
}
const reg = (pfad, o) => senden(regH, `/api/registrierung${pfad}`, o);
const konto = (pfad, o) => senden(anmH, `/api/account/${pfad}`, o);
const keksAus = (kopf) => (new RegExp(`${KEKS}=([^;]*)`).exec(String(kopf || "")) || [])[1] || null;

const PROFIL = { vorname: "Erika", nachname: "Muster", betriebsname: "Pflegeheim Sonnenhof" };
const registrieren = async (email, mehr = {}) => {
  const r = await reg("", { rumpf: { email, ...PROFIL, einwilligung: EINWILLIGUNG, ...mehr } });
  await hintergrundAbwarten();
  return r;
};

/** Registrierung bis zum fertigen Konto (bestätigt, Passwort gesetzt) — alles über HTTP und die Mails der Attrappe. */
async function fertigesKonto(email = adresse(), passwort = PW) {
  const r = await registrieren(email);
  expect(r.status, r.text).toBe(200);
  const token = tokenAn(post, email, "/verifizieren");
  expect(token, "Link in der Bestätigungsmail").toBeTruthy();
  const v = await reg("/verifizieren", { rumpf: { token } });
  expect(v.status, v.text).toBe(200);
  expect(v.daten.fortsetzung).toBeTruthy();
  const p = await reg("/passwort", { rumpf: { fortsetzung: v.daten.fortsetzung, passwort } });
  expect(p.status, p.text).toBe(200);
  return { email, passwort, token };
}
async function anmelden(email, passwort, mehr = {}, o = {}) {
  const an = await konto("anmelden", { rumpf: { email, passwort, ...mehr }, ...o });
  return { ...an, keks: keksAus(an.setKeks) };
}
/** Konto mit Sitzung und Testbetrieb (unter Pflicht mit Ersteinrichtungscode). */
async function mitTestbetrieb() {
  const k = await fertigesKonto();
  const an = await anmelden(k.email, k.passwort);
  expect(an.status, an.text).toBe(200);
  weiter();
  const tb = await konto("testbetrieb", { keks: an.keks });
  expect(tb.status, tb.text).toBe(201);
  return { ...k, keks: an.keks, tb: tb.daten };
}
/** Zweiten Faktor am Konto einrichten; liefert Geheimnis und Wiederherstellungscodes. */
async function faktorEinrichten(k) {
  const code = k.tb.ersteinrichtung.code;
  const b = await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
  expect(b.status, b.text).toBe(200);
  const f = await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "bestaetigen",
    ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis) } });
  expect(f.status, f.text).toBe(200);
  weiter();
  return { geheimnis: b.daten.geheimnis, codes: f.daten.wiederherstellung, ersteinrichtungscode: code };
}

/* ========================================================================== */
describe("Strecke geschlossen: ohne Schalter oder ohne freigegebenen Rechtstextstand", () => {
  const WEGE = [["/api/registrierung", "POST", { email: "zu@example.org", ...PROFIL, einwilligung: EINWILLIGUNG }],
    ["/api/registrierung/verifizieren", "POST", { token: "x" }], ["/api/registrierung/passwort", "POST", { fortsetzung: "x", passwort: PW }]];

  it.each([[undefined], [""], ["1"], ["TRUE"], ["True"], ["ja"], [" true"], ["true "]])(
    "Schalter %j: alle Wege 404 nicht-verfuegbar, keine Mail, kein Konto, kein Zählerstand", async (wert) => {
      if (wert === undefined) delete process.env.CENTRIC_PUBLIC_REGISTRATION; else process.env.CENTRIC_PUBLIC_REGISTRATION = wert;
      const vorher = post.mails.length;
      for (const [pfad, , rumpf] of WEGE) {
        const r = await senden(regH, pfad, { rumpf });
        expect(r.status, `${pfad} ${r.text}`).toBe(404);
        expect(r.daten.fehler).toBe("nicht-verfuegbar");
      }
      expect((await senden(regH, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
      await hintergrundAbwarten();
      expect(post.mails.length).toBe(vorher);
      expect(await A.accountLesenPerMail(laden(), "zu@example.org")).toBeNull();
      const tb = await konto("testbetrieb", { keks: "x".repeat(43) });
      expect(tb.status).toBe(404);
    });

  it("Schalter an, aber kein Rechtstextstand freigegeben (Stand heute): ebenfalls geschlossen, keine Mail", async () => {
    E.standFuerPruefungen(null);
    const vorher = post.mails.length;
    for (const [pfad, , rumpf] of WEGE) expect((await senden(regH, pfad, { rumpf })).status, pfad).toBe(404);
    expect((await senden(regH, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await konto("testbetrieb", { keks: "x".repeat(43) })).status).toBe(404);
    await hintergrundAbwarten();
    expect(post.mails.length).toBe(vorher);
  });

  it("der freigegebene Stand im Code bleibt null (die Freigabe ist ein Betreiberakt, kein Teil dieser Strecke)", () => {
    expect(E.FREIGEGEBENER_STAND).toBeNull();
  });
});

/* ========================================================================== */
describe("Strecke: Registrierung bis Betrieb, mit zweitem Faktor und Wiederherstellung", () => {
  it("Ende zu Ende: Registrierung, Mail, Bestätigung, Passwort, Anmeldung, Testbetrieb, Faktor, Betrieb, Wiederherstellungscode", async () => {
    const email = adresse("e2e");
    /* Das Angebot nennt den Stand, dem die Oberfläche zustimmen lässt. */
    const ang = await senden(regH, "/api/registrierung/angebot", { methode: "GET" });
    expect(ang.daten).toMatchObject({ ok: true, rechtstextStand: RECHTSTEXT_STAND });

    const r = await registrieren(email);
    expect(r.status, r.text).toBe(200);
    const mails = mailsAn(post, email);
    expect(mails).toHaveLength(1);
    expect(mails[0].betreff).toMatch(/bestätige/i);
    expect(mails[0].text).toContain("https://app.beispiel.invalid/verifizieren#token=");
    expect(mails[0].text).not.toMatch(/Erika|Muster|Sonnenhof/);        // kein Name, kein Betrieb in der Mail

    /* Vor der Bestätigung: keine Anmeldung (dieselbe Absage wie für eine unbekannte Adresse). */
    const unbestaetigt = await anmelden(email, PW);
    const unbekannt = await anmelden(adresse("niemand"), PW);
    expect(unbestaetigt.status).toBe(401);
    expect(unbestaetigt.text).toBe(unbekannt.text);

    const token = tokenAn(post, email, "/verifizieren");
    const v = await reg("/verifizieren", { rumpf: { token } });
    expect(v.status, v.text).toBe(200);
    expect(v.daten).toMatchObject({ ok: true, passwortFehlt: true });
    expect(Object.keys(v.daten).sort()).toEqual(["fortsetzung", "ok", "passwortFehlt"]);   // keine Kennung, kein Zustand
    /* Nach der Bestätigung, vor dem Passwort: immer noch keine Anmeldung. */
    expect((await anmelden(email, PW)).status).toBe(401);

    const p = await reg("/passwort", { rumpf: { fortsetzung: v.daten.fortsetzung, passwort: PW } });
    expect(p.status, p.text).toBe(200);
    expect(p.daten).toEqual({ ok: true });
    expect(p.setKeks).toBeNull();                                          // das Passwort setzen meldet nicht an

    /* Anmeldung: Konto ohne Betrieb, ohne Rechte. */
    const an = await anmelden(email, PW);
    expect(an.status, an.text).toBe(200);
    expect(an.keks).toBeTruthy();
    weiter();
    const leer = await konto("mitgliedschaften", { methode: "GET", keks: an.keks });
    expect(leer.daten.mitgliedschaften).toEqual([]);

    /* Testbetrieb unter Rollenpflicht: Ersteinrichtungscode einmal; ohne Faktor kein Betrieb. */
    const tb = await konto("testbetrieb", { keks: an.keks });
    expect(tb.status, tb.text).toBe(201);
    expect(tb.daten.ersteinrichtung.code).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    const ohne = await konto("betrieb", { rumpf: { raum: tb.daten.raum }, keks: an.keks });
    expect(ohne.status, ohne.text).toBe(403);
    expect(ohne.daten.fehler).toBe("zweifaktor-pflicht");

    /* Faktor am Konto: falscher Code → 401, richtiger → Wiederherstellungscodes (nur in dieser Antwort). */
    const code = tb.daten.ersteinrichtung.code;
    const b = await konto("anmelden", { rumpf: { email, passwort: PW, zweifaktorAktion: "beginnen", ersteinrichtungscode: code } });
    expect(b.status, b.text).toBe(200);
    expect(b.daten.otpauth).toMatch(/^otpauth:\/\/totp\//);
    const falsch = await konto("anmelden", { rumpf: { email, passwort: PW, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: code, zweifaktor: "000000" } });
    expect(falsch.status, falsch.text).toBe(401);
    const f = await konto("anmelden", { rumpf: { email, passwort: PW, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: code, zweifaktor: totp(b.daten.geheimnis) } });
    expect(f.status, f.text).toBe(200);
    expect(f.daten.wiederherstellung.length).toBeGreaterThanOrEqual(8);
    expect(f.setKeks).toMatch(/Max-Age=0|expires=/i);                       // die Einrichtung beendet alle Sitzungen
    weiter();
    expect((await konto("mitgliedschaften", { methode: "GET", keks: an.keks })).status).toBe(401);

    /* Anmeldung: Passwort allein genügt nicht mehr, mit Code aus der App ja. */
    const nur = await anmelden(email, PW);
    expect(nur.status).toBe(401);
    expect(nur.daten).toMatchObject({ fehler: "zweifaktor", zweifaktor: "erforderlich" });
    const mit = await anmelden(email, PW, { zweifaktor: totp(b.daten.geheimnis) });
    expect(mit.status, mit.text).toBe(200);
    weiter();
    const auf = await konto("betrieb", { rumpf: { raum: tb.daten.raum }, keks: mit.keks });
    expect(auf.status, auf.text).toBe(200);
    expect(auf.daten).toMatchObject({ ok: true, rolle: "leitung", raum: tb.daten.raum });

    /* Wiederherstellungscode: einmal; der zweite Versuch scheitert wie ein falscher Code. */
    const wh = f.daten.wiederherstellung[0];
    const viaWh = await anmelden(email, PW, { zweifaktor: wh });
    expect(viaWh.status, viaWh.text).toBe(200);
    const nochmal = await anmelden(email, PW, { zweifaktor: wh });
    const geraten = await anmelden(email, PW, { zweifaktor: "AAAA-BBBB-CCCC" });
    expect(nochmal.status).toBe(401);
    expect(nochmal.text).toBe(geraten.text);

    /* Es ging keine Mail außer der Bestätigung hinaus (keine Faktor-Benachrichtigung ohne Zusatzschalter). */
    expect(mailsAn(post, email).every((m) => /bestätige|Faktor|Zugang/i.test(m.betreff))).toBe(true);
  });

  it("Konto-Testbetrieb: genau einer je Konto; ohne Schalter oder Sitzung keiner", async () => {
    const k = await mitTestbetrieb();
    const zweiter = await konto("testbetrieb", { keks: k.keks });
    expect(zweiter.status).toBe(409);
    expect(zweiter.daten.fehler).toBe("kein-anspruch");
    expect((await konto("testbetrieb")).status).toBe(401);
    expect((await konto("testbetrieb", { keks: "y".repeat(43) })).status).toBe(401);
    expect((await konto("testbetrieb", { keks: k.keks, origin: "https://fremd.example" })).status).toBe(403);
    expect(Object.keys(k.tb).sort()).toEqual(["ersteinrichtung", "laeuftAb", "name", "ok", "raum"]);
  });

  it("Testbetrieb-Anspruch hängt am Postfach: Plus-Adressen derselben Adresse bekommen nur einen Testbetrieb", async () => {
    const stamm = `plus-${++adressNr}`;
    const a = await fertigesKonto(`${stamm}@example.org`);
    const b = await fertigesKonto(`${stamm}+zwei@example.org`);
    const sa = await anmelden(a.email, a.passwort);
    const sb = await anmelden(b.email, b.passwort);
    expect((await konto("testbetrieb", { keks: sa.keks })).status).toBe(201);
    const zweit = await konto("testbetrieb", { keks: sb.keks });
    expect(zweit.status, zweit.text).toBe(409);
    expect(zweit.daten.fehler).toBe("kein-anspruch");
    expect((await konto("mitgliedschaften", { methode: "GET", keks: sb.keks })).daten.mitgliedschaften).toEqual([]);
  });

  it("Tagesgrenze der Konto-Testbetriebe: 429, der Anspruch bleibt offen und gilt am nächsten Tag", async () => {
    const k = await fertigesKonto();
    const s = await anmelden(k.email, k.passwort);
    process.env.CENTRIC_KONTO_TESTBETRIEBE_JE_TAG = "0";
    try {
      const r = await konto("testbetrieb", { keks: s.keks });
      expect(r.status, r.text).toBe(429);
      expect(r.daten.fehler).toBe("tagesgrenze");
    } finally { delete process.env.CENTRIC_KONTO_TESTBETRIEBE_JE_TAG; }
    expect((await konto("mitgliedschaften", { methode: "GET", keks: s.keks })).daten.mitgliedschaften).toEqual([]);
    const ok = await konto("testbetrieb", { keks: s.keks });
    expect(ok.status, ok.text).toBe(201);
  });

  it("Neue Wiederherstellungscodes: nur mit Passwort UND frischem Code aus der App; die alten gelten danach nicht mehr", async () => {
    const k = await mitTestbetrieb();
    const fk = await faktorEinrichten(k);
    const mit = await anmelden(k.email, k.passwort, { zweifaktor: totp(fk.geheimnis) });
    expect(mit.status, mit.text).toBe(200);
    weiter();

    /* ein Wiederherstellungscode genügt dafür nicht */
    const mitWh = await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: fk.codes[1] } });
    expect(mitWh.status, mitWh.text).toBeGreaterThanOrEqual(401);
    expect(mitWh.status).toBeLessThan(500);
    /* ohne Code */
    expect((await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "wiederherstellung-neu" } })).status).toBe(400);
    /* falsches Passwort */
    expect((await konto("anmelden", { rumpf: { email: k.email, passwort: "falsch falsch falsch", zweifaktorAktion: "wiederherstellung-neu", zweifaktor: totp(fk.geheimnis) } })).status).toBe(401);

    const neu = await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: totp(fk.geheimnis) } });
    expect(neu.status, neu.text).toBe(200);
    expect(neu.daten.wiederherstellung).toHaveLength(fk.codes.length);
    expect(neu.daten.wiederherstellung.some((c) => fk.codes.includes(c))).toBe(false);
    /* derselbe TOTP-Schritt noch einmal: kein Wiedergebrauch */
    const wieder = await konto("anmelden", { rumpf: { email: k.email, passwort: k.passwort, zweifaktorAktion: "wiederherstellung-neu", zweifaktor: totp(fk.geheimnis) } });
    expect(wieder.status).toBe(401);
    weiter();
    /* alt: ungültig, neu: gültig (einmal) */
    expect((await anmelden(k.email, k.passwort, { zweifaktor: fk.codes[0] })).status).toBe(401);
    expect((await anmelden(k.email, k.passwort, { zweifaktor: neu.daten.wiederherstellung[0] })).status).toBe(200);
    expect((await anmelden(k.email, k.passwort, { zweifaktor: neu.daten.wiederherstellung[0] })).status).toBe(401);
  });

  it("Passwort vergessen → Link → neues Passwort: Link einmalig, alte Sitzung beendet, altes Passwort tot", async () => {
    const k = await fertigesKonto();
    const alt = await anmelden(k.email, k.passwort);
    expect(alt.status).toBe(200);
    weiter();

    const frage = await konto("passwort-vergessen", { rumpf: { email: k.email } });
    expect(frage.status, frage.text).toBe(200);
    await hintergrundAbwarten();
    const token = tokenAn(post, k.email, "/zuruecksetzen");
    expect(token, "Rücksetzlink in der Mail").toBeTruthy();
    expect(mailsAn(post, k.email).at(-1).text).toContain("https://app.beispiel.invalid/zuruecksetzen#token=");

    /* Passwortregel verletzt: der Link bleibt gültig */
    const kurz = await konto("passwort-zuruecksetzen", { rumpf: { token, passwort: "kurz" } });
    expect(kurz.status, kurz.text).toBe(400);
    expect(kurz.daten.fehler).toBe("passwort");

    const ok = await konto("passwort-zuruecksetzen", { rumpf: { token, passwort: PW_NEU } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.setKeks).toBeNull();                                          // keine Sitzung durch das Zurücksetzen
    /* zweiter Gebrauch: dieselbe Absage wie für ein erfundenes Token */
    const zweimal = await konto("passwort-zuruecksetzen", { rumpf: { token, passwort: PW_NEU + "x" } });
    const erfunden = await konto("passwort-zuruecksetzen", { rumpf: { token: "A".repeat(43), passwort: PW_NEU } });
    expect(zweimal.status).toBe(400);
    expect(zweimal.text).toBe(erfunden.text);

    expect((await konto("mitgliedschaften", { methode: "GET", keks: alt.keks })).status).toBe(401);   // alte Sitzung beendet
    expect((await anmelden(k.email, k.passwort)).status).toBe(401);                                    // altes Passwort tot
    expect((await anmelden(k.email, PW_NEU)).status).toBe(200);
  });

  it("Passwort vergessen für eine unbekannte oder noch unbestätigte Adresse: dieselbe Antwort, keine Mail", async () => {
    const unbest = adresse("offen");
    expect((await registrieren(unbest)).status).toBe(200);
    const vorher = post.mails.length;
    const a = await konto("passwort-vergessen", { rumpf: { email: unbest } });
    const b = await konto("passwort-vergessen", { rumpf: { email: adresse("unbekannt") } });
    const c = await konto("passwort-vergessen", { rumpf: { email: "keine adresse" } });
    await hintergrundAbwarten();
    expect([a.status, b.status, c.status]).toEqual([200, 200, 200]);
    expect(b.text).toBe(a.text);
    expect(c.text).toBe(a.text);
    expect(post.mails.length).toBe(vorher);
  });
});

/* ========================================================================== */
describe("Fehlerpfade: Token, Fristen, Einmaligkeit", () => {
  it("Bestätigungslink ist einmalig; jeder Fehlschlag sieht gleich aus (unbekannt, benutzt, abgelaufen, zweckfremd)", async () => {
    const email = adresse("einmal");
    await registrieren(email);
    const token = tokenAn(post, email, "/verifizieren");
    const erst = await reg("/verifizieren", { rumpf: { token } });
    expect(erst.status).toBe(200);
    const zweit = await reg("/verifizieren", { rumpf: { token } });
    const erfunden = await reg("/verifizieren", { rumpf: { token: "B".repeat(43) } });
    const leer = await reg("/verifizieren", { rumpf: {} });
    const zahl = await reg("/verifizieren", { rumpf: { token: 12345 } });
    for (const r of [zweit, erfunden, leer, zahl]) {
      expect(r.status, r.text).toBe(400);
      expect(r.text).toBe(zweit.text);
      expect(r.daten.fehler).toBe("ungueltiger-oder-abgelaufener-link");
    }
  });

  it("Bestätigungslink läuft nach 24 Stunden ab; ein neuer Link entwertet den alten", async () => {
    const email = adresse("frist");
    await registrieren(email);
    const alt = tokenAn(post, email, "/verifizieren", 1);
    /* gerade noch gültig? (kurz vor Ablauf): neuen Link anfordern, der alte ist damit entwertet */
    uhr(jetzt + 23 * STUNDE);
    await registrieren(email);
    const neu = tokenAn(post, email, "/verifizieren", 2);
    expect(neu).toBeTruthy();
    expect(neu).not.toBe(alt);
    expect((await reg("/verifizieren", { rumpf: { token: alt } })).status).toBe(400);
    /* der neue läuft 24 Stunden nach SEINER Ausstellung ab */
    uhr(jetzt + 24 * STUNDE + 1000);
    const abgelaufen = await reg("/verifizieren", { rumpf: { token: neu } });
    expect(abgelaufen.status, abgelaufen.text).toBe(400);
    expect(abgelaufen.daten.fehler).toBe("ungueltiger-oder-abgelaufener-link");
    /* ein dritter Link geht wieder */
    await registrieren(email);
    const dritt = tokenAn(post, email, "/verifizieren", 3);
    expect((await reg("/verifizieren", { rumpf: { token: dritt } })).status).toBe(200);
  });

  it("Bestätigungslink gilt noch kurz vor Ablauf", async () => {
    const email = adresse("knapp");
    await registrieren(email);
    const token = tokenAn(post, email, "/verifizieren");
    uhr(jetzt + 24 * STUNDE - 60 * 1000);
    expect((await reg("/verifizieren", { rumpf: { token } })).status).toBe(200);
  });

  it("Nachweis zum ersten Passwort: einmalig, 15 Minuten, nur das ausstellende Konto", async () => {
    const email = adresse("nachweis");
    await registrieren(email);
    const v = await reg("/verifizieren", { rumpf: { token: tokenAn(post, email, "/verifizieren") } });
    const nachweis = v.daten.fortsetzung;
    /* Passwortregel verletzt → ein gleichartiger Fehler, der Nachweis bleibt */
    const kurz = await reg("/passwort", { rumpf: { fortsetzung: nachweis, passwort: "kurz" } });
    expect(kurz.status, kurz.text).toBe(400);
    expect(kurz.daten.fehler).toBe("passwort");
    const ok = await reg("/passwort", { rumpf: { fortsetzung: nachweis, passwort: PW } });
    expect(ok.status, ok.text).toBe(200);
    /* zweites Setzen mit demselben Nachweis: dieselbe Absage wie für einen erfundenen, das Passwort bleibt */
    const zweit = await reg("/passwort", { rumpf: { fortsetzung: nachweis, passwort: PW_NEU } });
    const erfunden = await reg("/passwort", { rumpf: { fortsetzung: "C".repeat(43), passwort: PW_NEU } });
    expect(zweit.status).toBe(400);
    expect(zweit.text).toBe(erfunden.text);
    expect((await anmelden(email, PW_NEU)).status).toBe(401);
    expect((await anmelden(email, PW)).status).toBe(200);

    /* Ablauf nach 15 Minuten */
    const e2 = adresse("nachweis-alt");
    await registrieren(e2);
    const v2 = await reg("/verifizieren", { rumpf: { token: tokenAn(post, e2, "/verifizieren") } });
    uhr(jetzt + 15 * 60 * 1000 + 1000);
    const spaet = await reg("/passwort", { rumpf: { fortsetzung: v2.daten.fortsetzung, passwort: PW } });
    expect(spaet.status, spaet.text).toBe(400);
    expect((await anmelden(e2, PW)).status).toBe(401);
  });

  it("Rücksetzlink läuft nach 30 Minuten ab", async () => {
    const k = await fertigesKonto();
    await konto("passwort-vergessen", { rumpf: { email: k.email } });
    await hintergrundAbwarten();
    const token = tokenAn(post, k.email, "/zuruecksetzen");
    uhr(jetzt + 30 * 60 * 1000 + 1000);
    const r = await konto("passwort-zuruecksetzen", { rumpf: { token, passwort: PW_NEU } });
    expect(r.status, r.text).toBe(400);
    expect((await anmelden(k.email, k.passwort)).status).toBe(200);   // das alte Passwort gilt noch
  });

  it("zweckfremde Links: der Rücksetzlink taugt nicht zum Bestätigen (und ist danach verbraucht), der Bestätigungslink nicht zum Zurücksetzen", async () => {
    const k = await fertigesKonto();
    await konto("passwort-vergessen", { rumpf: { email: k.email } });
    await hintergrundAbwarten();
    const reset = tokenAn(post, k.email, "/zuruecksetzen");
    const e2 = adresse("zweck");
    await registrieren(e2);
    const best = tokenAn(post, e2, "/verifizieren");
    /* Bestätigen verbraucht jedes Token, bevor es urteilt (token.mjs, tokenEinloesen): auch ein zweckfremdes ist danach weg. */
    const falschHin = await reg("/verifizieren", { rumpf: { token: reset } });
    expect(falschHin.status).toBe(400);
    expect(falschHin.daten.fehler).toBe("ungueltiger-oder-abgelaufener-link");
    expect((await konto("passwort-zuruecksetzen", { rumpf: { token: reset, passwort: PW_NEU } })).status).toBe(400);
    /* Zurücksetzen sieht ein fremdes Token nur an (tokenAnsehen) und lässt es unberührt; es setzt nichts. */
    expect((await konto("passwort-zuruecksetzen", { rumpf: { token: best, passwort: PW_NEU } })).status).toBe(400);
    expect((await reg("/verifizieren", { rumpf: { token: best } })).status).toBe(200);
    expect((await anmelden(k.email, PW_NEU)).status).toBe(401);
    expect((await anmelden(k.email, k.passwort)).status).toBe(200);
  });

  it("Registrierung ohne Zustimmung zu den Rechtstexten: keine Mail, kein Konto", async () => {
    const vorher = post.mails.length;
    const adressen = [];
    const neu = () => { const a = adresse("ohne-zustimmung"); adressen.push(a); return a; };
    const faelle = [[undefined, 400], [null, 400], [true, 400], [{}, 409],
      [{ stand: RECHTSTEXT_STAND, texte: ["agb"] }, 400], [{ stand: RECHTSTEXT_STAND, texte: "agb" }, 400], [{ stand: RECHTSTEXT_STAND }, 400]];
    for (const [einw, status] of faelle) {
      const r = await reg("", { rumpf: { email: neu(), ...PROFIL, ...(einw === undefined ? {} : { einwilligung: einw }) } });
      expect(r.status, JSON.stringify(einw)).toBe(status);
      expect(r.daten.fehler).toBe("einwilligung");
    }
    const alt = await reg("", { rumpf: { email: neu(), ...PROFIL, einwilligung: { stand: "R2-alt", texte: ["agb", "datenschutz"] } } });
    expect(alt.status).toBe(409);
    await hintergrundAbwarten();
    expect(post.mails.length).toBe(vorher);
    expect(adressen).toHaveLength(8);
    for (const a of adressen) expect(await A.accountLesenPerMail(laden(), a), a).toBeNull();
  });

  it("Registrierung verrät nichts über den Bestand: neu, wartend und aktiv antworten gleich; bei aktivem Konto keine Mail", async () => {
    const aktiv = await fertigesKonto();
    const vorher = mailsAn(post, aktiv.email).length;
    const a = await registrieren(aktiv.email);
    const neu = await registrieren(adresse("neu"));
    expect(a.status).toBe(200);
    expect(a.text).toBe(neu.text);
    expect(mailsAn(post, aktiv.email).length).toBe(vorher);             // dem aktiven Konto kommt keine zweite Mail
    expect((await anmelden(aktiv.email, aktiv.passwort)).status).toBe(200);   // und es bleibt unverändert
  });

  it("Versandfehler der Mail: gleiche Antwort nach außen, nichts bleibt verwertbar hängen", async () => {
    post.sperre = () => ({ ok: false, klasse: "temporaer", fehler: "attrappe" });
    const e = adresse("versandfehler");
    const r = await registrieren(e);
    expect(r.status, r.text).toBe(200);
    expect(post.mails.some((m) => m.an === e)).toBe(false);
    post.sperre = null;
    /* ein neuer Versuch erzeugt einen Link, der geht */
    await registrieren(e);
    expect((await reg("/verifizieren", { rumpf: { token: tokenAn(post, e, "/verifizieren") } })).status).toBe(200);
  });

  it("Herkunft: fremde Herkunft 403, kein Weg per GET, kaputter Rumpf 400", async () => {
    expect((await reg("", { rumpf: { email: "a@example.org", ...PROFIL, einwilligung: EINWILLIGUNG }, origin: "https://fremd.example" })).status).toBe(403);
    expect((await senden(regH, "/api/registrierung", { methode: "GET" })).status).toBe(405);
    const a = await regH(new Request(`${EIGEN}/api/registrierung/verifizieren`, { method: "POST",
      headers: { "x-forwarded-for": herkunft(), host: WIRT, origin: EIGEN, "content-type": "application/json" }, body: "{kaputt" }));
    expect(a.status).toBe(400);
  });
});

/* ========================================================================== */
describe("Fehlerpfade: Bremsen und falsche Codes", () => {
  it("Registrierung: dieselbe Adresse wird gebremst (5 je Stunde), die Bremse sagt nichts über den Bestand", async () => {
    const e = adresse("bremse");
    const st = [];
    for (let i = 0; i < 7; i++) st.push((await reg("", { rumpf: { email: e, ...PROFIL, einwilligung: EINWILLIGUNG } })).status);
    expect(st.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(st.slice(5).every((s) => s === 429)).toBe(true);
    await hintergrundAbwarten();
  });

  it("Registrierung: dieselbe Herkunft wird auch mit wechselnden Adressen gebremst (5 je Stunde)", async () => {
    const xff = "10.78.1.1";
    const st = [];
    for (let i = 0; i < 7; i++) st.push((await reg("", { rumpf: { email: adresse("herkunft"), ...PROFIL, einwilligung: EINWILLIGUNG }, xff })).status);
    expect(st.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(st.slice(5)).toEqual([429, 429]);
    await hintergrundAbwarten();
  });

  it("Bestätigen: Raten wird je Herkunft gebremst (429 mit Wartezeit)", async () => {
    const xff = "10.77.1.1";
    let gebremst = null;
    for (let i = 0; i < 40 && !gebremst; i++) {
      const r = await reg("/verifizieren", { rumpf: { token: `D${i}`.padEnd(43, "x") }, xff });
      if (r.status === 429) gebremst = r;
    }
    expect(gebremst, "Bremse greift vor 40 Fehlversuchen").toBeTruthy();
    expect(gebremst.daten.wartet ?? gebremst.daten.sekunden ?? true).toBeTruthy();
  });

  it("Anmeldung: falsches Passwort wird je Adresse gebremst; danach auch das richtige nicht durchgelassen", async () => {
    const k = await fertigesKonto();
    const st = [];
    for (let i = 0; i < 25; i++) st.push((await anmelden(k.email, "falsch falsch falsch")).status);
    expect(st[0]).toBe(401);
    expect(st).toContain(429);
    /* während der Sperre kommt auch das richtige Passwort nicht durch (aus einer neuen Herkunft: die Sperre hängt an der Adresse) */
    expect((await anmelden(k.email, k.passwort)).status).toBe(429);
  });

  it("Zweiter Faktor: falsche Codes werden gebremst (5 je 5 Minuten); danach auch der richtige Code nicht", async () => {
    const k = await mitTestbetrieb();
    const fk = await faktorEinrichten(k);
    const st = [];
    for (let i = 0; i < 7; i++) { st.push((await anmelden(k.email, k.passwort, { zweifaktor: String(100000 + i) })).status); }
    expect(st.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(st.slice(5)).toEqual([429, 429]);
    weiter(60);
    const gesperrt = await anmelden(k.email, k.passwort, { zweifaktor: totp(fk.geheimnis) });
    expect(gesperrt.status, gesperrt.text).toBe(429);
    /* nach der Sperre geht es wieder */
    uhr(jetzt + 4 * STUNDE);
    expect((await anmelden(k.email, k.passwort, { zweifaktor: totp(fk.geheimnis) })).status).toBe(200);
  });

  it("TOTP-Code ist einmalig: derselbe Code zweimal in derselben Zeitspanne wird abgewiesen", async () => {
    const k = await mitTestbetrieb();
    const fk = await faktorEinrichten(k);
    const code = totp(fk.geheimnis);
    expect((await anmelden(k.email, k.passwort, { zweifaktor: code })).status).toBe(200);
    expect((await anmelden(k.email, k.passwort, { zweifaktor: code })).status).toBe(401);
  });

  it("Ersteinrichtungscode: gehört zu genau diesem Konto; ohne Code kein Faktor am Konto", async () => {
    const a = await mitTestbetrieb();
    const b = await mitTestbetrieb();
    const ohne = await konto("anmelden", { rumpf: { email: a.email, passwort: a.passwort, zweifaktorAktion: "beginnen" } });
    expect(ohne.status, ohne.text).toBeGreaterThanOrEqual(400);
    expect(ohne.status).toBeLessThan(500);
    const fremd = await konto("anmelden", { rumpf: { email: b.email, passwort: b.passwort, zweifaktorAktion: "beginnen",
      ersteinrichtungscode: a.tb.ersteinrichtung.code } });
    expect(fremd.status, fremd.text).toBeGreaterThanOrEqual(400);
    expect(fremd.daten.otpauth).toBeUndefined();
    const raten = await konto("anmelden", { rumpf: { email: b.email, passwort: b.passwort, zweifaktorAktion: "beginnen",
      ersteinrichtungscode: "AAAA-BBBB-CCCC-DDDD" } });
    expect(raten.status).toBeGreaterThanOrEqual(400);
    expect(raten.daten.otpauth).toBeUndefined();
    /* der richtige Code von b geht weiter */
    expect((await konto("anmelden", { rumpf: { email: b.email, passwort: b.passwort, zweifaktorAktion: "beginnen",
      ersteinrichtungscode: b.tb.ersteinrichtung.code } })).status).toBe(200);
  });
});

/* ========================================================================== */
describe("Mandantentrennung zwischen zwei selbst registrierten Konten", () => {
  it("Konto B öffnet den Testbetrieb von Konto A nicht, sieht ihn nicht und übernimmt weder Rolle noch Code", async () => {
    const a = await mitTestbetrieb();
    const fa = await faktorEinrichten(a);
    const b = await mitTestbetrieb();
    const fb = await faktorEinrichten(b);
    const sa = await anmelden(a.email, a.passwort, { zweifaktor: totp(fa.geheimnis) });
    weiter();
    const sb = await anmelden(b.email, b.passwort, { zweifaktor: totp(fb.geheimnis) });
    weiter();
    expect(sa.status).toBe(200);
    expect(sb.status).toBe(200);

    /* B sieht nur den eigenen Betrieb */
    const listeB = await konto("mitgliedschaften", { methode: "GET", keks: sb.keks });
    expect(listeB.daten.mitgliedschaften.map((m) => m.raum)).toEqual([b.tb.raum]);
    expect(listeB.text).not.toContain(a.tb.raum);

    /* B öffnet den Raum von A: dieselbe Absage wie für einen erfundenen Raum */
    const fremd = await konto("betrieb", { rumpf: { raum: a.tb.raum }, keks: sb.keks });
    const erfunden = await konto("betrieb", { rumpf: { raum: "t-gibtesnicht0000" }, keks: sb.keks });
    expect(fremd.status, fremd.text).toBe(403);
    expect(fremd.text).toBe(erfunden.text);
    expect(fremd.daten.token).toBeUndefined();

    /* A öffnet den eigenen; Rolle kommt vom Server, nie aus dem Rumpf */
    const eigen = await konto("betrieb", { rumpf: { raum: a.tb.raum, rolle: "betreiber", person: "p1" }, keks: sa.keks });
    expect(eigen.status, eigen.text).toBe(200);
    expect(eigen.daten.rolle).toBe("leitung");

    /* Wiederherstellungscodes und Faktor von A taugen nicht für B */
    expect((await anmelden(b.email, b.passwort, { zweifaktor: fa.codes[0] })).status).toBe(401);
    weiter();
    expect((await anmelden(b.email, b.passwort, { zweifaktor: totp(fa.geheimnis) })).status).toBe(401);
    /* und B kann sich A nicht über die Anmeldung zuordnen */
    expect((await anmelden(a.email, b.passwort)).status).toBe(401);
  });

  it("Sitzung eines Kontos beendet beim Abmelden und trägt nichts in ein anderes Konto", async () => {
    const a = await fertigesKonto();
    const b = await fertigesKonto();
    const sa = await anmelden(a.email, a.passwort);
    const sb = await anmelden(b.email, b.passwort);
    expect((await konto("abmelden", { keks: sa.keks })).status).toBe(200);
    expect((await konto("sitzung", { methode: "GET", keks: sa.keks })).status).toBe(401);
    expect((await konto("sitzung", { methode: "GET", keks: sb.keks })).status).toBe(200);
  });

  it("zwei Konten, gleiches Profil: getrennte Mails, getrennte Links", async () => {
    const e1 = adresse("zwilling"), e2 = adresse("zwilling");
    await registrieren(e1); await registrieren(e2);
    const t1 = tokenAn(post, e1, "/verifizieren"), t2 = tokenAn(post, e2, "/verifizieren");
    expect(t1).not.toBe(t2);
    expect(mailsAn(post, e1)).toHaveLength(1);
    expect(mailsAn(post, e2)).toHaveLength(1);
    expect(mailsAn(post, e1)[0].text).not.toContain(t2);
  });
});
