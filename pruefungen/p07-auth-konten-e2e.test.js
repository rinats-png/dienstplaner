/* ==========================================================================
   P07 — AUTH, KONTEN, SELBSTSTART & EINLADUNGEN ENDE ZU ENDE (Synthetik)

   Ziel-IDs: 02.03, 02.04, 02.05, 03.01, 03.03, 03.07

   Prüft den gesamten Lebenszyklus gegen eine Wegwerf-Dateiablage
   (CENTRIC_ABLAGE="dateien") mit den echten Handlern und ohne 2FA-Umgehung:

     1. FREIGEGEBENER_STAND === null hält Registrierung, /starten und
        /api/account/testbetrieb strikt geschlossen (fail-closed 404/403).
     2. Synthetischer Override (nur unter Vitest via standFuerPruefungen):
        - 02.04 Registrierung -> Mail-Attrappe -> Link einlösen -> Passwort
        - 02.03 Anmeldung -> sicheres Cookie -> Sitzungsprüfung
        - 02.05 Konto ohne Betrieb (leere Mitgliedschaftsliste, fremder Raum 403)
        - 03.03 Konto-Testbetrieb (mit Ersteinrichtungscode + echtem TOTP,
                kein 2FA-Bypass) + direkter Selbststart (/starten) +
                Wiederaufnahme in provisionierung.mjs (laeuftAb/branche)
     3. 03.01 E-Mail-Bestätigung im Modus „pflicht“ (CENTRIC_MAILBESTAETIGUNG=pflicht):
        unbestätigte Adresse in versand.mjs mit „unbestaetigt“ übersprungen,
        bestätigte Adresse zugestellt, Adressänderung entwertet Bestätigung,
        NODE_ENV=production ohne CENTRIC_PFEFFER fail-closed.
     4. 03.07 Einzeleinladung + Stapeleinladung (CENTRIC_EINLADUNG_STAPEL=true):
        Vorschau trennt bestätigte und unbestätigte Adressen, Versand nur an
        bestätigte, Nachbestätigung -> Wiederholen ohne Doppeleinladung,
        Einmaligkeit + Replay 410 + Mandantentrennung.
     5. ABN-S2-b fail-closed: eigene Bremsart `einladung-annehmen`, Trennung von
        `anmelden`, Herkunftsgrenze [8×410, 429], sowie Teilausfall von
        `centric-takt` -> 503 ohne Tokenverbrauch (und 503 auf start / starten /
        registrierung; Warteschlange pausiert).

   Aufruf: npx vitest run pruefungen/p07-auth-konten-e2e.test.js
   ========================================================================== */
import "./hilfen/ohne-produktschalter.mjs";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mailsAn, tokenAn } from "./hilfen/mail-attrappe.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 120000, hookTimeout: 60000 });

const post = vi.hoisted(() => ({ mails: [], sperre: null }));
vi.mock("../server/lib/post.mjs", async (original) => {
  const { attrappeSendeMail } = await import("./hilfen/mail-attrappe.mjs");
  return { ...(await original()), sendeMail: attrappeSendeMail(post) };
});

const taktStoerung = vi.hoisted(() => ({ wirft: null }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const mod = await original();
  return {
    ...mod,
    getStore: (opts) => {
      const store = mod.getStore(opts);
      if (!opts || opts.name !== "centric-takt") return store;
      return new Proxy(store, {
        get(target, prop) {
          const fn = target[prop];
          if (typeof fn !== "function") return fn;
          return (...args) => {
            if (typeof taktStoerung.wirft === "function" && taktStoerung.wirft(String(prop), String(args[0] ?? ""))) {
              return Promise.reject(Object.assign(new Error("takt-ablage-stoerung"), { code: "EIO" }));
            }
            return fn.apply(target, args);
          };
        },
      });
    },
  };
});

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const PFEFFER = ["pfeffer", "p07", "auth", "konten", "synth", "0123456789"].join("-");
const TESTSTAND = "R9-p07synth";
const EINW = Object.freeze({ stand: TESTSTAND, texte: ["agb", "datenschutz"] });
const PW = "Nordwind und Sonne 1846";
const T0 = Date.UTC(2026, 11, 27, 10, 0, 15);
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_BASIS", "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_SELBSTSTART",
  "CENTRIC_DEMO_REGISTRIERUNG", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
  "CENTRIC_MAILBESTAETIGUNG", "CENTRIC_EINLADUNG_STAPEL",
  "CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT", "CENTRIC_TESTRAUM_MAIL",
  "CENTRIC_KONTAKTFORMULAR", "CENTRIC_KONTAKT_POSTFACH",
  "REDIS_REST_URL", "REDIS_REST_TOKEN", "RESEND_API_KEY", "CENTRIC_MAIL_WEG",
  "NODE_ENV",
];
const envBackup = {};

let wurzel, zustand, getStore, laden, taktStore, sitzStore;
let E, A, B, MB, VERS, SCH, SCHA, STAPEL_LIB, PROV, KONTEN, CODES, hintergrundAbwarten;
let regH, anmH, startH, datenH, zustH, einlH, stapelMod, stapelH, kontaktH, KT, KEKS;
let jetzt = T0;
let ipZaehler = 0;

const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const vor = (s) => uhr(jetzt + s * 1000);
const nextIp = () => `10.177.${Math.floor(++ipZaehler / 250) % 250}.${(ipZaehler % 250) + 1}`;
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const keksAus = (setKeks) => (setKeks ? (new RegExp(`${KEKS}=([^;]*)`).exec(setKeks) || [])[1] || "" : "");
const codeAusMail = (an) => {
  const m = [...mailsAn(post, an)].reverse().find((x) => /Bestätigungscode:\s*([A-Z0-9-]+)/.test(x.text));
  return m ? /Bestätigungscode:\s*([A-Z0-9-]+)/.exec(m.text)[1] : null;
};
const einladungsTokenAusMail = (an) => {
  const m = [...mailsAn(post, an)].reverse().find((x) => /#einladung=([A-Za-z0-9_%-]+)/.test(x.text));
  return m ? decodeURIComponent(/#einladung=([A-Za-z0-9_%-]+)/.exec(m.text)[1]) : null;
};

async function http(handler, pfad, { methode = "POST", rumpf = {}, token = null, keks = null, ip = null, origin = EIGEN } = {}) {
  const kopf = { host: WIRT, "x-forwarded-for": ip || nextIp() };
  if (origin !== null) kopf.origin = origin;
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const hatRumpf = methode !== "GET" && methode !== "HEAD";
  if (hatRumpf) kopf["content-type"] = "application/json";
  const res = await handler(new Request(`${EIGEN}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(hatRumpf ? { body: JSON.stringify(rumpf) } : {}),
  }));
  const text = await res.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch { daten = null; }
  return { status: res.status, daten, text, headers: res.headers, setKeks: res.headers.get("set-cookie") };
}

async function taktLeeren() {
  const t = taktStore();
  for (const b of (await t.list({})).blobs) await t.delete(b.key).catch(() => {});
}

function person(id, rolle, extra = {}) {
  return {
    id,
    vorname: `Vor${id}`,
    nachname: `Nach${id}`,
    rolle,
    bereich: "e1",
    status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    ...extra,
  };
}

async function betriebRaumAnlegen(raum, mandanten) {
  await B.bestandSchreiben(laden(), raum, { version: 9, stand: 1, session: null, mandanten }, { durch: "P07-Test" });
}

async function codeSitzung(raum, code, rolle, personId, mandantId, betriebNr = 0) {
  await KONTEN.kontoSchreiben(laden(), CODES.ablageSchluessel(code), {
    name: "P07 Synthetik",
    bestand: raum,
    rolle,
    person: personId,
    betrieb: betriebNr,
    mandantId,
    demo: false,
    angelegt: new Date(jetzt).toISOString(),
  });
  const a = await http(datenH, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.status, a.text).toBe(200);
  expect(typeof a.daten?.token).toBe("string");
  return a.daten.token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p07-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-p07-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = EIGEN;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  vi.stubGlobal("fetch", () => { throw new Error("Netzzugriff im P07-Synthetiktest verboten"); });

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  laden = () => getStore({ name: "centric", consistency: "strong" });
  taktStore = () => getStore({ name: "centric-takt", consistency: "strong" });
  sitzStore = () => getStore({ name: "centric-sitzungen", consistency: "strong" });

  E = await import("../server/lib/einwilligung.mjs");
  A = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  VERS = await import("../server/lib/versand.mjs");
  SCH = await import("../server/lib/schutz.mjs");
  SCHA = await import("../server/lib/schalter.mjs");
  STAPEL_LIB = await import("../server/lib/einladung-stapel.mjs");
  PROV = await import("../server/lib/provisionierung.mjs");
  KONTEN = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  ({ hintergrundAbwarten } = await import("../server/lib/passwortzuruecksetzen.mjs"));

  regH = (await import("../server/funktionen/registrierung.mjs")).default;
  const am = await import("../server/funktionen/anmeldung.mjs");
  anmH = am.default;
  KEKS = am.COOKIE;
  startH = (await import("../server/funktionen/starten.mjs")).default;
  datenH = (await import("../server/funktionen/daten.mjs")).default;
  zustH = (await import("../server/funktionen/zustellung.mjs")).default;
  einlH = (await import("../server/funktionen/einladung.mjs")).default;
  stapelMod = await import("../server/funktionen/einladung-stapel.mjs");
  stapelH = stapelMod.default;
  KT = await import("../server/lib/kontakt.mjs");
  kontaktH = (await import("../server/funktionen/kontakt.mjs")).kontaktHandler({
    senden: async (an, betreff, text) => {
      post.mails.push({ an: an.toLowerCase(), betreff, text, opt: {} });
      return { ok: true, id: "p07-w4-kontakt" };
    },
  });
});

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  taktStoerung.wirft = null;
  E.standFuerPruefungen(null);
  STAPEL_LIB.stapelMailWeg(null, null);
  STAPEL_LIB._tokenLeeren();
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k];
    else process.env[k] = envBackup[k];
  }
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

beforeEach(async () => {
  taktStoerung.wirft = null;
  post.mails.length = 0;
  post.sperre = null;
  MB.quoteVergessen();
  STAPEL_LIB._tokenLeeren();
  E.standFuerPruefungen(null);
  for (const k of [
    "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_SELBSTSTART", "CENTRIC_DEMO_REGISTRIERUNG",
    "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "CENTRIC_MAILBESTAETIGUNG", "CENTRIC_EINLADUNG_STAPEL",
    "CENTRIC_EINLADUNG_NACHWEIS_OHNE_GESAMT", "CENTRIC_TESTRAUM_MAIL",
    "CENTRIC_KONTAKTFORMULAR", "CENTRIC_KONTAKT_POSTFACH",
  ]) delete process.env[k];
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.NODE_ENV = "test";
  await taktLeeren();
});

describe("P07 Auth, Konten, Selbststart & Einladungen (E2E)", () => {
  it("hält öffentliche Anlage bei FREIGEGEBENER_STAND = null strikt geschlossen (fail-closed)", async () => {
    expect(E.FREIGEGEBENER_STAND).toBeNull();
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    expect(stapelMod.config.aktiv()).toBe(false);

    const kerneVorher = (await laden().list({ prefix: "kern:" })).blobs.length;
    const kontenVorher = (await laden().list({ prefix: "account:" })).blobs.length;

    expect((await http(regH, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await http(regH, "/api/registrierung", { rumpf: { email: "zu@example.invalid", vorname: "A", nachname: "B", betriebsname: "Testbetrieb", einwilligung: EINW } })).status).toBe(404);
    expect((await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: "ungueltig" } })).status).toBe(404);
    expect((await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: "ungueltig", passwort: PW } })).status).toBe(404);
    expect((await http(startH, "/starten/modus", { methode: "GET" })).status).toBe(403);
    expect((await http(startH, "/starten", { rumpf: { name: "Gesperrter Betrieb", branche: "pflege", einwilligung: EINW } })).status).toBe(403);
    expect((await http(anmH, "/api/account/testbetrieb", { rumpf: {} })).status).toBe(404);

    expect((await laden().list({ prefix: "kern:" })).blobs.length).toBe(kerneVorher);
    expect((await laden().list({ prefix: "account:" })).blobs.length).toBe(kontenVorher);
  });

  it("durchläuft 02.04 -> 02.03 -> 02.05 -> 03.03 inkl. echtem 2FA-TOTP und direktem Selbststart", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    E.standFuerPruefungen(TESTSTAND);

    const email = "p07-e2e-owner@example.invalid";
    const angebot = await http(regH, "/api/registrierung/angebot", { methode: "GET" });
    expect(angebot.status).toBe(200);
    expect(angebot.daten.rechtstextStand).toBe(TESTSTAND);

    // 02.04 Registrierung -> Verifizierungsmail -> Link einlösen -> Passwort setzen
    const reg = await http(regH, "/api/registrierung", {
      rumpf: { email, vorname: "Mara", nachname: "Synthetik", betriebsname: "P07 Pflegebetrieb", einwilligung: EINW },
    });
    expect(reg.status, reg.text).toBe(200);
    expect(reg.daten.ok).toBe(true);
    await hintergrundAbwarten();

    const verTok = tokenAn(post, email, "/verifizieren");
    expect(verTok).toBeTruthy();

    const ver = await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: verTok } });
    expect(ver.status, ver.text).toBe(200);
    expect(ver.daten.passwortFehlt).toBe(true);
    expect(typeof ver.daten.fortsetzung).toBe("string");

    // Link ist einmalig
    expect((await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: verTok } })).status).toBe(400);

    // Schwaches Passwort wird abgewiesen, ohne den Nachweis zu verbrennen
    const schwach = await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: ver.daten.fortsetzung, passwort: "kurz" } });
    expect(schwach.status).toBe(400);
    expect(schwach.daten.fehler).toBe("passwort");

    const pwRes = await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: ver.daten.fortsetzung, passwort: PW } });
    expect(pwRes.status, pwRes.text).toBe(200);
    expect(pwRes.daten.ok).toBe(true);

    // 02.03 Anmeldung + Cookie-Attribute + Sitzungsprüfung
    const login = await http(anmH, "/api/account/anmelden", { rumpf: { email, passwort: PW } });
    expect(login.status, login.text).toBe(200);
    expect(login.setKeks).toContain("HttpOnly");
    expect(login.setKeks).toContain("Secure");
    expect(login.setKeks).toContain("SameSite=Strict");
    const cookie1 = keksAus(login.setKeks);
    expect(cookie1.length).toBeGreaterThan(20);

    const sitz = await http(anmH, "/api/account/sitzung", { methode: "GET", keks: cookie1 });
    expect(sitz.status, sitz.text).toBe(200);
    expect(sitz.daten.angemeldet).toBe(true);

    // 02.05 Konto ohne Betrieb
    const ohne = await http(anmH, "/api/account/mitgliedschaften", { methode: "GET", keks: cookie1 });
    expect(ohne.status, ohne.text).toBe(200);
    expect(ohne.daten.mitgliedschaften).toEqual([]);
    expect((await http(anmH, "/api/account/betrieb", { keks: cookie1, rumpf: { raum: "fremd-raum-000" } })).status).toBe(403);

    // 03.03 Konto-Testbetrieb mit Ersteinrichtungscode (kein 2FA-Bypass)
    const tb = await http(anmH, "/api/account/testbetrieb", { keks: cookie1, rumpf: { branche: "pflege" } });
    expect(tb.status, tb.text).toBe(201);
    expect(typeof tb.daten.raum).toBe("string");
    expect(typeof tb.daten.laeuftAb).toBe("string");
    expect(typeof tb.daten.ersteinrichtung?.code).toBe("string");

    // Anspruch ist einmalig verbraucht
    expect((await http(anmH, "/api/account/testbetrieb", { keks: cookie1, rumpf: {} })).status).toBe(409);

    // Mitgliedschaft vorhanden, Öffnen ohne 2FA unter Rollenpflicht wird abgewiesen (403 zweifaktor-pflicht)
    const mit = await http(anmH, "/api/account/mitgliedschaften", { methode: "GET", keks: cookie1 });
    expect(mit.status).toBe(200);
    expect(mit.daten.mitgliedschaften.map((m) => m.raum)).toEqual([tb.daten.raum]);
    const oeffnenOhne2fa = await http(anmH, "/api/account/betrieb", { keks: cookie1, rumpf: { raum: tb.daten.raum } });
    expect(oeffnenOhne2fa.status).toBe(403);
    expect(oeffnenOhne2fa.daten.fehler).toBe("zweifaktor-pflicht");

    // Echte TOTP-Einrichtung am Konto
    const beg = await http(anmH, "/api/account/anmelden", {
      rumpf: { email, passwort: PW, zweifaktorAktion: "beginnen", ersteinrichtungscode: tb.daten.ersteinrichtung.code },
    });
    expect(beg.status, beg.text).toBe(200);
    const geheimnis = beg.daten.geheimnis;
    const best = await http(anmH, "/api/account/anmelden", {
      rumpf: { email, passwort: PW, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: tb.daten.ersteinrichtung.code, zweifaktor: totp(geheimnis) },
    });
    expect(best.status, best.text).toBe(200);
    expect(best.daten.aktiv).toBe(true);

    // Alte Sitzung ohne Faktor ist entwertet (Epoche erhöht → 401)
    expect((await http(anmH, "/api/account/sitzung", { methode: "GET", keks: cookie1 })).status).toBe(401);

    // Neu anmelden mit echtem TOTP-Code (nächster Zeitschritt) und Betrieb öffnen
    vor(30);
    const login2 = await http(anmH, "/api/account/anmelden", { rumpf: { email, passwort: PW, zweifaktor: totp(geheimnis) } });
    expect(login2.status, login2.text).toBe(200);
    const cookie2 = keksAus(login2.setKeks);
    const oeffnen = await http(anmH, "/api/account/betrieb", { keks: cookie2, rumpf: { raum: tb.daten.raum } });
    expect(oeffnen.status, oeffnen.text).toBe(200);
    expect(oeffnen.daten.raum).toBe(tb.daten.raum);
    expect(oeffnen.daten.rolle).toBe("leitung");
    expect(typeof oeffnen.daten.token).toBe("string");

    // Direkter Selbststart (/starten) mit synthetischer Zustimmung
    const dir = await http(startH, "/starten", {
      rumpf: { name: "P07 Direktselbststart", branche: "sicherheit", land: "BE", einwilligung: EINW },
    });
    expect(dir.status, dir.text).toBe(200);
    expect(dir.daten.ok).toBe(true);
    expect(dir.daten.zugaenge.length).toBeGreaterThanOrEqual(2);
    expect(typeof dir.daten.laeuftAb).toBe("string");

    // Wiederaufnahme in provisionierung.mjs erhält laeuftAb und branche
    const emailWieder = "p07-wieder@example.invalid";
    const kontoW = await A.accountAnlegen(laden(), {
      email: emailWieder,
      status: "eingeladen",
      selbstbedienung: true,
      profil: { vorname: "W", nachname: "Resume", betriebsname: "P07 Resume GmbH" },
      einwilligung: { ...EINW, am: new Date(jetzt).toISOString() },
    });
    expect(kontoW.ok).toBe(true);
    await A.emailBestaetigen(laden(), kontoW.account.id);
    const { passwortAblegen } = await import("../server/lib/passwoerter.mjs");
    await A.passwortSetzen(laden(), kontoW.account.id, await passwortAblegen(PW));
    const erster = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore(), { accountId: kontoW.account.id, branche: "logistik" });
    expect(erster.ok).toBe(true);
    // Simuliere Abbruch unmittelbar vor testbetriebVerbrauchen (Offen-Zeitstempel noch gesetzt)
    const ch = await A.accountAendern(laden(), kontoW.account.id, {
      testbetriebOffenSeit: new Date(jetzt).toISOString(),
      testbetriebVerbrauchtAm: null,
      testbetriebRaum: erster.raum,
    });
    expect(ch.ok).toBe(true);
    const wieder = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore(), { accountId: kontoW.account.id, branche: "logistik" });
    expect(wieder.ok).toBe(true);
    expect(wieder.wiederaufgenommen).toBe(true);
    expect(wieder.laeuftAb).toBe(erster.laeuftAb);
    expect(wieder.branche).toBe("logistik");
  });

  it("durchläuft 03.01 (pflicht) + 03.07 (Einzel- und Stapeleinladung inkl. Nachbestätigung & Mandantentrennung)", async () => {
    process.env.CENTRIC_MAILBESTAETIGUNG = "pflicht";
    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
    expect(stapelMod.config.aktiv()).toBe(true);
    expect(MB.mailbestaetigungModus()).toBe("pflicht");

    const mailEingerichtet = () => true;
    const sendeStapel = async (an, betreff, text, opt) => {
      post.mails.push({ an: an.toLowerCase(), betreff, text, opt });
      return { ok: true, trocken: true };
    };
    STAPEL_LIB.stapelMailWeg(sendeStapel, mailEingerichtet);

    const raum = "p07-betrieb-a";
    const leitCode = "P07A-LEIT-0001";
    const confMail = "p07-conf@example.invalid";
    const unconfMail = "p07-unconf@example.invalid";
    const singleMail = "p07-single@example.invalid";
    const batchConfMail = "p07-bconf@example.invalid";
    const batchUnconfMail = "p07-bunconf@example.invalid";
    await betriebRaumAnlegen(raum, [
      {
        id: "m-a",
        name: "P07 Betrieb A",
        status: "aktiv",
        tarif: "basis",
        einheiten: [{ id: "e1" }],
        standorte: [],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [
          person("l1", "leitung"),
          person("p-conf", "mitarbeiter", { email: confMail }),
          person("p-unconf", "mitarbeiter", { email: unconfMail }),
          person("p-single", "mitarbeiter", { email: singleMail }),
          person("p-bconf", "mitarbeiter", { email: batchConfMail }),
          person("p-bunconf", "mitarbeiter", { email: batchUnconfMail }),
        ],
        abweichungen: {},
        anfragen: [],
        notrufe: [],
        nachrichten: [
          { id: "n-conf", personId: "p-conf", art: "antragEntschieden", text: "Testnachricht bestätigt", erstellt: new Date(jetzt).toISOString() },
          { id: "n-conf-2", personId: "p-conf", art: "antragEntschieden", text: "Testnachricht nach Bestätigung", erstellt: new Date(jetzt).toISOString() },
          { id: "n-unconf", personId: "p-unconf", art: "antragEntschieden", text: "Testnachricht unbestätigt", erstellt: new Date(jetzt).toISOString() },
        ],
        dienstbuch: [],
        abwesenheiten: [],
      },
      {
        id: "m-b",
        name: "P07 Betrieb B",
        status: "aktiv",
        tarif: "basis",
        einheiten: [{ id: "e1" }],
        standorte: [],
        dienstarten: [{ id: "F", name: "Früh" }],
        personen: [person("b-l1", "leitung"), person("b-ma", "mitarbeiter", { email: "b-ma@example.invalid" })],
        abweichungen: {},
        anfragen: [],
        notrufe: [],
        nachrichten: [],
        dienstbuch: [],
        abwesenheiten: [],
      },
    ]);

    const tLeitA = await codeSitzung(raum, leitCode, "leitung", "l1", "m-a", 0);
    const tLeitB = await codeSitzung(raum, "P07B-LEIT-0001", "leitung", "b-l1", "m-b", 1);
    const tConf = await codeSitzung(raum, "P07A-CONF-0001", "mitarbeiter", "p-conf", "m-a", 0);

    // 03.01 pflicht: vor Bestätigung wird Mail in versand.mjs als „unbestaetigt“ übersprungen
    const g0 = await B.bestandLesen(laden(), raum);
    await VERS.zustellen(laden(), { raum, bestand: g0.bestand, m: g0.bestand.mandanten[0], ids: ["n-conf", "n-unconf"], jetzt });
    expect((await laden().get(VERS.statusSchluessel(raum, "m-a", "n-conf", "mail"), { type: "json" }))?.grund).toBe("unbestaetigt");
    expect((await laden().get(VERS.statusSchluessel(raum, "m-a", "n-unconf", "mail"), { type: "json" }))?.grund).toBe("unbestaetigt");

    // p-conf bestätigt ihre Adresse über den echten Handler
    const standVor = await http(zustH, "/zustellung/mailbestaetigung", { methode: "GET", token: tConf });
    expect(standVor.status, standVor.text).toBe(200);
    expect(standVor.daten).toMatchObject({ modus: "pflicht", adresse: true, bestaetigt: false });

    const anfConf = await http(zustH, "/zustellung/mailbestaetigung/anfordern", { token: tConf });
    expect(anfConf.status, anfConf.text).toBe(200);
    expect(anfConf.text).not.toContain(codeAusMail(confMail));
    const codeConf = codeAusMail(confMail);
    expect(codeConf).toBeTruthy();

    const bestConf = await http(zustH, "/zustellung/mailbestaetigung/bestaetigen", { token: tConf, rumpf: { code: codeConf } });
    expect(bestConf.status, bestConf.text).toBe(200);
    expect((await http(zustH, "/zustellung/mailbestaetigung", { methode: "GET", token: tConf })).daten.bestaetigt).toBe(true);

    // Adressänderung entwertet Bestätigung automatisch (HMAC-Bindung)
    expect(await MB.adresseBestaetigt(laden(), raum, "m-a", "p-conf", confMail)).toBe(true);
    expect(await MB.adresseBestaetigt(laden(), raum, "m-a", "p-conf", "geaendert@example.invalid")).toBe(false);

    // 03.01 pflicht: nach Bestätigung wird eine neue Mail an p-conf gesendet (nicht als „unbestaetigt“ übersprungen)
    await VERS.zustellen(laden(), { raum, bestand: g0.bestand, m: g0.bestand.mandanten[0], ids: ["n-conf-2"], jetzt });
    expect((await laden().get(VERS.statusSchluessel(raum, "m-a", "n-conf-2", "mail"), { type: "json" }))?.status).toBe("gesendet");

    // 03.07 Einzeleinladung: Mandantentrennung, Einmaligkeit & Replay 410
    expect((await http(einlH, "/api/einladung", { token: tLeitA, rumpf: { personId: "b-ma", bestaetigung: { zugangscode: leitCode } } })).status).toBe(404);
    const eSingle = await http(einlH, "/api/einladung", { token: tLeitA, rumpf: { personId: "p-single", bestaetigung: { zugangscode: leitCode } } });
    expect(eSingle.status, eSingle.text).toBe(200);
    const ann1 = await http(einlH, "/api/einladung/annehmen", { rumpf: { einladung: eSingle.daten.einladung } });
    expect(ann1.status, ann1.text).toBe(200);
    expect(typeof ann1.daten.zugangscode).toBe("string");
    expect((await http(einlH, "/api/einladung/annehmen", { rumpf: { einladung: eSingle.daten.einladung } })).status).toBe(410);
    expect((await http(einlH, "/api/einladung/liste", { token: tLeitB, rumpf: {} })).daten.einladungen).toEqual([]);

    // 03.07 Stapeleinladung: p-conf hat schon Zugang; für Personen ohne Zugang trennt Vorschau bestätigt/unbestätigt
    await laden().setJSON(MB.bestaetigtSchluessel(raum, "m-a", "p-bconf"), {
      adresse: MB.adressWert(batchConfMail),
      am: new Date(jetzt).toISOString(),
    });
    const vorSchau = await http(stapelH, "/api/einladung/stapel", { token: tLeitA, rumpf: { aktion: "vorschau" } });
    expect(vorSchau.status, vorSchau.text).toBe(200);
    expect(vorSchau.daten.personen.find((p) => p.id === "p-conf")?.stand).toBe("hat-zugang");
    expect(vorSchau.daten.personen.find((p) => p.id === "p-bconf")?.stand).toBe("einladbar");
    expect(vorSchau.daten.personen.find((p) => p.id === "p-bunconf")?.stand).toBe("adresse-unbestaetigt");

    // Mandantentrennung auf /api/einladung/stapel: Betrieb B sieht weder Personen noch Stapel von Betrieb A
    const vorSchauB = await http(stapelH, "/api/einladung/stapel", { token: tLeitB, rumpf: { aktion: "vorschau" } });
    expect(vorSchauB.status, vorSchauB.text).toBe(200);
    expect(vorSchauB.daten.personen.some((p) => p.id === "p-bconf" || p.id === "p-bunconf")).toBe(false);
    expect((await http(stapelH, "/api/einladung/stapel", { token: tLeitB, rumpf: { aktion: "status" } })).daten.stapel).toBeNull();
    const fremdStartB = await http(stapelH, "/api/einladung/stapel", {
      token: tLeitB,
      rumpf: { aktion: "start", personIds: ["p-bconf"], bestaetigung: { zugangscode: "P07B-LEIT-0001" } },
    });
    expect(fremdStartB.status, fremdStartB.text).toBe(200);
    const fremdStatusB = await http(stapelH, "/api/einladung/stapel", { token: tLeitB, rumpf: { aktion: "status" } });
    expect(fremdStatusB.daten.stapel.zaehler.uebersprungen).toBe(1);
    expect(fremdStatusB.daten.stapel.zaehler.gesendet).toBe(0);
    expect(fremdStatusB.daten.stapel.posten[0].grund).toBe("person-weg");

    const start = await http(stapelH, "/api/einladung/stapel", {
      token: tLeitA,
      rumpf: { aktion: "start", personIds: ["p-bconf", "p-bunconf"], bestaetigung: { zugangscode: leitCode } },
    });
    expect(start.status, start.text).toBe(200);
    await STAPEL_LIB.stapelLauf(laden(), { mail: sendeStapel });

    const st1 = await http(stapelH, "/api/einladung/stapel", { token: tLeitA, rumpf: { aktion: "status" } });
    expect(st1.daten.stapel.zaehler.gesendet).toBe(1);
    expect(st1.daten.stapel.zaehler.fehler).toBe(1);
    expect(einladungsTokenAusMail(batchConfMail)).toBeTruthy();
    expect(einladungsTokenAusMail(batchUnconfMail)).toBeNull();

    // Nachbestätigung von p-bunconf -> wiederholen lädt nur p-bunconf nach (keine Doppelmail an p-bconf)
    await laden().setJSON(MB.bestaetigtSchluessel(raum, "m-a", "p-bunconf"), {
      adresse: MB.adressWert(batchUnconfMail),
      am: new Date(jetzt).toISOString(),
    });
    const bconfMailsVorher = mailsAn(post, batchConfMail).length;
    const wdh = await http(stapelH, "/api/einladung/stapel", { token: tLeitA, rumpf: { aktion: "wiederholen" } });
    expect(wdh.status, wdh.text).toBe(200);
    expect(wdh.daten.geaendert).toBe(1);
    await STAPEL_LIB.stapelLauf(laden(), { mail: sendeStapel });

    expect(mailsAn(post, batchConfMail).length).toBe(bconfMailsVorher);
    const tokBunconf = einladungsTokenAusMail(batchUnconfMail);
    expect(tokBunconf).toBeTruthy();
    const annBunconf = await http(einlH, "/api/einladung/annehmen", { rumpf: { einladung: tokBunconf } });
    expect(annBunconf.status, annBunconf.text).toBe(200);

    // 03.01 Fail-closed in NODE_ENV=production ohne CENTRIC_PFEFFER
    process.env.NODE_ENV = "production";
    delete process.env.CENTRIC_PFEFFER;
    expect(MB.mailbestaetigungOhnePfeffer()).toBe(true);
    expect(MB.adressWert(confMail)).toBeNull();
    expect(MB.mailbestaetigungModus()).toBe("angebot");
    expect(MB.mailbestaetigungWarnung()).toMatch(/CENTRIC_PFEFFER/);
  });

  it("erzwingt ABN-S2-b Isolation und fail-closed bei Teilausfall der Takt-Ablage", async () => {
    expect(SCH.GRENZEN["einladung-annehmen"]).not.toBe(SCH.GRENZEN.anmelden);
    expect(SCH.GRENZEN["einladung-annehmen"].failClosed).toBe(true);
    expect(SCH.EINLADUNG_ANNEHMEN_GESAMT).toEqual({ versuche: 200, fenster: 300 });
    expect(SCHA.einladungNachweisOhneGesamt()).toBe(false);

    process.env.CENTRIC_EINLADUNG_STAPEL = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    E.standFuerPruefungen(TESTSTAND);

    const raum = "p07-abn-s2b";
    const leitCode = "P07S-LEIT-0001";
    await betriebRaumAnlegen(raum, [{
      id: "m-s2b",
      name: "P07 S2b",
      status: "aktiv",
      tarif: "basis",
      einheiten: [{ id: "e1" }],
      standorte: [],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [person("l1", "leitung"), person("p1", "mitarbeiter", { email: "p1-s2b@example.invalid" })],
      abweichungen: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
      abwesenheiten: [],
    }]);
    const tLeit = await codeSitzung(raum, leitCode, "leitung", "l1", "m-s2b", 0);
    const e1 = await http(einlH, "/api/einladung", { token: tLeit, rumpf: { personId: "p1", bestaetigung: { zugangscode: leitCode } } });
    expect(e1.status, e1.text).toBe(200);
    const gueltigesToken = e1.daten.einladung;

    // 1. Echter Teilausfall: list + gesamt/ziel-Write gelingen, erst v:<art>:a:* / v:<art>:s:* wirft EIO
    const teilausfallNurHerkunft = (prop, key) => prop === "setJSON" && /^v:[^:]+:(?:a|s):/.test(key);
    taktStoerung.wirft = teilausfallNurHerkunft;

    const ipAnnahme = "10.177.88.1";
    for (let i = 0; i < SCH.GRENZEN["einladung-annehmen"].versuche + 1; i++) {
      const r = await http(einlH, "/api/einladung/annehmen", { ip: ipAnnahme, rumpf: { einladung: gueltigesToken } });
      expect(r.status, `annehmen Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }
    const ipStarten = "10.177.88.2";
    for (let i = 0; i < SCH.GRENZEN.starten.versuche + 1; i++) {
      const r = await http(startH, "/starten", {
        ip: ipStarten,
        rumpf: { name: "S2b Ausfallbetrieb", branche: "pflege", land: "HE", einwilligung: EINW },
      });
      expect(r.status, `starten Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }
    const ipReg = "10.177.88.3";
    for (let i = 0; i < SCH.GRENZEN.registrierung.versuche + 1; i++) {
      const r = await http(regH, "/api/registrierung", {
        ip: ipReg,
        rumpf: { email: "p07-ausfall@example.invalid", vorname: "A", nachname: "B", betriebsname: "Ausfall Betrieb", einwilligung: EINW },
      });
      expect(r.status, `registrierung Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }
    const ausfallStapel = await http(stapelH, "/api/einladung/stapel", {
      token: tLeit,
      rumpf: { aktion: "start", personIds: ["p1"], bestaetigung: { zugangscode: leitCode } },
    });
    expect(ausfallStapel.status, ausfallStapel.text).toBe(503);

    // Rollback-Nachweis: keine verwaisten gesamt-/ziel-Vermerke in centric-takt zurückgeblieben
    taktStoerung.wirft = null;
    for (const praefix of [
      "v:einladung-annehmen:gesamt:",
      "v:starten:gesamt:",
      "v:registrierung:gesamt:",
      "v:registrierung:ziel:",
    ]) {
      expect((await taktStore().list({ prefix: praefix })).blobs, praefix).toEqual([]);
    }

    // 2. Kein falsches 429-Lockout nach g.versuche+1 Teilausfällen: sofortiger Erfolg derselben IPs nach Erholung
    const nachErholungStarten = await http(startH, "/starten", {
      ip: ipStarten,
      rumpf: { name: "S2b Erholt Betrieb", branche: "pflege", land: "HE", einwilligung: EINW },
    });
    expect(nachErholungStarten.status, nachErholungStarten.text).toBe(200);
    const nachErholungReg = await http(regH, "/api/registrierung", {
      ip: ipReg,
      rumpf: { email: "p07-ausfall@example.invalid", vorname: "A", nachname: "B", betriebsname: "Ausfall Betrieb", einwilligung: EINW },
    });
    expect(nachErholungReg.status, nachErholungReg.text).toBe(200);
    await hintergrundAbwarten();

    // 3. Lesefehler auf sperre:* liefert 503 (nicht 429 / 1800 s)
    taktStoerung.wirft = (prop, key) => prop === "get" && key.startsWith("sperre:");
    expect((await http(einlH, "/api/einladung/annehmen", { ip: ipAnnahme, rumpf: { einladung: gueltigesToken } })).status).toBe(503);
    expect((await http(startH, "/starten", { rumpf: { name: "Sperre EIO", branche: "pflege", land: "HE", einwilligung: EINW } })).status).toBe(503);
    expect((await http(regH, "/api/registrierung", { rumpf: { email: "p07-sperre@example.invalid", vorname: "A", nachname: "B", betriebsname: "Sperre Betrieb", einwilligung: EINW } })).status).toBe(503);
    expect((await http(stapelH, "/api/einladung/stapel", { token: tLeit, rumpf: { aktion: "start", personIds: ["p1"], bestaetigung: { zugangscode: leitCode } } })).status).toBe(503);

    // 4. Testraum (t-...) mit Testraum-Mailfreigabe, >= 2 Posten & stapelweitem Backoff (kopf.naechster)
    taktStoerung.wirft = null;
    process.env.CENTRIC_TESTRAUM_MAIL = "ja";
    const testRaum = "t-p07-backoff";
    const testLeitCode = "P07T-LEIT-0001";
    const tp1Mail = "tp1-backoff@example.invalid";
    const tp2Mail = "tp2-backoff@example.invalid";
    await betriebRaumAnlegen(testRaum, [{
      id: "m-t",
      name: "P07 Testraum",
      status: "aktiv",
      tarif: "basis",
      einheiten: [{ id: "e1" }],
      standorte: [],
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [
        person("tl1", "leitung"),
        person("tp1", "mitarbeiter", { email: tp1Mail }),
        person("tp2", "mitarbeiter", { email: tp2Mail }),
      ],
      abweichungen: {},
      anfragen: [],
      notrufe: [],
      nachrichten: [],
      dienstbuch: [],
      abwesenheiten: [],
    }]);
    await laden().setJSON(MB.bestaetigtSchluessel(testRaum, "m-t", "tp1"), { adresse: MB.adressWert(tp1Mail), am: new Date(jetzt).toISOString() });
    await laden().setJSON(MB.bestaetigtSchluessel(testRaum, "m-t", "tp2"), { adresse: MB.adressWert(tp2Mail), am: new Date(jetzt).toISOString() });
    const tTestLeit = await codeSitzung(testRaum, testLeitCode, "leitung", "tl1", "m-t", 0);
    STAPEL_LIB.stapelMailWeg(async () => ({ ok: true, trocken: true }), () => true);
    const startTest = await http(stapelH, "/api/einladung/stapel", {
      token: tTestLeit,
      rumpf: { aktion: "start", personIds: ["tp1", "tp2"], bestaetigung: { zugangscode: testLeitCode } },
    });
    expect(startTest.status, startTest.text).toBe(200);

    let stapelMails = 0;
    const sendeTest = async (an) => { stapelMails += 1; return { ok: true, an }; };
    // Teilausfall in bremse("einladung", k): Posten 1 wartet, Batch-Kopf erhält naechster (+60 s)
    taktStoerung.wirft = (prop, key) => prop === "setJSON" && key.startsWith("v:einladung:s:");
    await STAPEL_LIB.stapelLauf(laden(), { mail: sendeTest });
    expect(stapelMails).toBe(0);
    const rohStapel = await laden().get(STAPEL_LIB.stapelSchluessel(testRaum, "m-t"), { type: "json" });
    expect(rohStapel.naechster).toBeGreaterThan(jetzt);
    expect(rohStapel.posten.every((p) => p.stand === "wartet")).toBe(true);

    // Auch nach Erholung respektiert stapelLauf den stapelweiten Backoff (kein Durchlauf vor +60 s)
    taktStoerung.wirft = null;
    vor(10);
    await STAPEL_LIB.stapelLauf(laden(), { mail: sendeTest });
    expect(stapelMails).toBe(0);

    // Nach Ablauf des Backoffs werden beide Posten im Testraum (innerhalb der Quote) zugestellt
    vor(60);
    await STAPEL_LIB.stapelLauf(laden(), { mail: sendeTest });
    expect(stapelMails).toBe(2);
    const testStatus = await http(stapelH, "/api/einladung/stapel", { token: tTestLeit, rumpf: { aktion: "status" } });
    expect(testStatus.daten.stapel.zaehler.gesendet).toBe(2);

    // 5. Normale ABN-S2-b Herkunftsgrenze + unverbrauchtes Token löst sofort ein (kein falsches 429 auf ipAnnahme)
    const ipLimit = "10.177.99.10";
    const limitSt = [];
    for (let i = 0; i < 9; i++) {
      limitSt.push((await http(einlH, "/api/einladung/annehmen", { ip: ipLimit, rumpf: { einladung: "ungueltig-token-0123456789abcdef" } })).status);
    }
    expect(limitSt).toEqual([410, 410, 410, 410, 410, 410, 410, 410, 429]);

    const nachAusfall = await http(einlH, "/api/einladung/annehmen", { ip: ipAnnahme, rumpf: { einladung: gueltigesToken } });
    expect(nachAusfall.status, nachAusfall.text).toBe(200);
    expect(typeof nachAusfall.daten.zugangscode).toBe("string");
  });

  it("W4 (01.03/02.03/03.03): b.fehler vor !b.frei und vollständiger Rollback auf anmeldung.mjs & kontakt.mjs", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_KONTAKTFORMULAR = "true";
    process.env.CENTRIC_KONTAKT_POSTFACH = "kontakt-w4@example.invalid";
    E.standFuerPruefungen(TESTSTAND);

    const { passwortAblegen } = await import("../server/lib/passwoerter.mjs");
    const email = "w4-batch2@example.invalid";
    const acc = await A.accountAnlegen(laden(), {
      email,
      status: "eingeladen",
      selbstbedienung: true,
      profil: { vorname: "W4", nachname: "Batch2", betriebsname: "W4 Testbetrieb" },
      einwilligung: { ...EINW, am: new Date(jetzt).toISOString() },
    });
    expect(acc.ok).toBe(true);
    await A.emailBestaetigen(laden(), acc.account.id);
    await A.passwortSetzen(laden(), acc.account.id, await passwortAblegen(PW));

    const teilausfall = (prop, key) => prop === "setJSON" && /^v:[^:]+:(?:a|s):/.test(key);
    taktStoerung.wirft = teilausfall;

    // 03.03 testbetriebAnlegen: g.versuche+1 Teilausfälle -> 503, Rollback inkl. lokal & gesamt
    const ipTb = "10.177.77.1";
    for (let i = 0; i < SCH.GRENZEN.starten.versuche + 1; i++) {
      const r = await http(anmH, "/api/account/testbetrieb", { ip: ipTb, rumpf: {} });
      expect(r.status, `testbetrieb Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }

    // 02.03 vergessen & zuruecksetzen: g.versuche+1 Teilausfälle -> 503, Rollback inkl. ziel/gesamt/lokal
    const ipVg = "10.177.77.2";
    for (let i = 0; i < SCH.GRENZEN["passwort-vergessen"].versuche + 1; i++) {
      const r = await http(anmH, "/api/account/passwort-vergessen", { ip: ipVg, rumpf: { email } });
      expect(r.status, `vergessen Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }
    const ipZr = "10.177.77.3";
    for (let i = 0; i < SCH.GRENZEN["passwort-zuruecksetzen"].versuche + 1; i++) {
      const r = await http(anmH, "/api/account/passwort-zuruecksetzen", { ip: ipZr, rumpf: { token: "0".repeat(32), passwort: PW } });
      expect(r.status, `zuruecksetzen Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }

    // 01.03 kontakt-quittung & kontakt: g.versuche+1 Teilausfälle -> 503, kein falsches 429
    const WEB_ORIGIN = "https://centric-dienstplanung.de";
    const ipKq = "10.177.77.4";
    for (let i = 0; i < SCH.GRENZEN["kontakt-quittung"].versuche + 1; i++) {
      const r = await http(kontaktH, "/api/kontakt/quittung", { ip: ipKq, origin: WEB_ORIGIN, rumpf: { quittung: "0".repeat(32) } });
      expect(r.status, `kontakt-quittung Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }
    const ipKt = "10.177.77.5";
    for (let i = 0; i < SCH.GRENZEN.kontakt.versuche + 1; i++) {
      const r = await http(kontaktH, "/api/kontakt", { ip: ipKt, origin: WEB_ORIGIN, rumpf: { name: "Test" } });
      expect(r.status, `kontakt Teilausfall #${i + 1}: ${r.text}`).toBe(503);
    }

    taktStoerung.wirft = null;
    for (const praefix of [
      "v:starten:gesamt:",
      "v:passwort-vergessen:ziel:",
      "v:passwort-vergessen:gesamt:",
      "v:passwort-zuruecksetzen:a:",
      "v:kontakt-quittung:a:",
      "v:kontakt:a:",
    ]) {
      expect((await taktStore().list({ prefix: praefix })).blobs, praefix).toEqual([]);
    }

    // Erholung ohne falsches 429 auf denselben IPs
    expect((await http(anmH, "/api/account/testbetrieb", { ip: ipTb, rumpf: {} })).status).toBe(401);
    expect((await http(anmH, "/api/account/passwort-vergessen", { ip: ipVg, rumpf: { email } })).status).toBe(200);
    await hintergrundAbwarten();
    expect((await http(anmH, "/api/account/passwort-zuruecksetzen", { ip: ipZr, rumpf: { token: "0".repeat(32), passwort: PW } })).status).toBe(400);
    const qt = KT.quittungAusstellen("kontakt", "zugestellt");
    expect((await http(kontaktH, "/api/kontakt/quittung", { ip: ipKq, origin: WEB_ORIGIN, rumpf: { quittung: qt } })).status).toBe(200);
    const marke = KT.markeAusstellen(jetzt);
    vor(5);
    expect((await http(kontaktH, "/api/kontakt", {
      ip: ipKt,
      origin: WEB_ORIGIN,
      rumpf: { anliegen: "kontakt", name: "Mara Synthetik", mail: "mara-w4@example.invalid", nachricht: "Synthetischer W4-Testtext.", einwilligung: true, marke },
    })).status).toBe(200);

    // sperre:*-Lesefehler liefert überall 503 (nicht 429) inkl. faktorTor (02.03)
    const { kontoFaktorBeginnen, kontoFaktorBestaetigen } = await import("../server/lib/kontofaktor.mjs");
    const beg = await kontoFaktorBeginnen(laden(), acc.account.id);
    expect(beg.ok).toBe(true);
    expect((await kontoFaktorBestaetigen(laden(), acc.account.id, totp(beg.geheimnis))).ok).toBe(true);
    vor(30);

    taktStoerung.wirft = (prop, key) => prop === "get" && key.startsWith("sperre:");
    expect((await http(anmH, "/api/account/testbetrieb", { rumpf: {} })).status).toBe(503);
    expect((await http(anmH, "/api/account/passwort-vergessen", { rumpf: { email } })).status).toBe(503);
    expect((await http(anmH, "/api/account/passwort-zuruecksetzen", { rumpf: { token: "0".repeat(32), passwort: PW } })).status).toBe(503);
    expect((await http(kontaktH, "/api/kontakt/quittung", { origin: WEB_ORIGIN, rumpf: { quittung: "0".repeat(32) } })).status).toBe(503);
    expect((await http(kontaktH, "/api/kontakt", { origin: WEB_ORIGIN, rumpf: { name: "Test" } })).status).toBe(503);

    taktStoerung.wirft = (prop, key) => prop === "get" && key.startsWith("sperre:zweifaktor:");
    const faktorEio = await http(anmH, "/api/account/anmelden", { rumpf: { email, passwort: PW, zweifaktor: totp(beg.geheimnis) } });
    expect(faktorEio.status, faktorEio.text).toBe(503);
    expect(faktorEio.daten?.zweifaktor).toBe("nicht-pruefbar");

    // P2-Regression faktorTor: v:zweifaktor:ka:* gelingt, v:zweifaktor:a:* wirft EIO across versuche+1 (6) Aufrufe -> 503,
    // ka:-Vermerk wird sauber zurückgerollt, anschließende TOTP-Anmeldung gelingt mit 200 (kein falsches 429)
    taktStoerung.wirft = (prop, key) => prop === "setJSON" && key.startsWith("v:zweifaktor:a:");
    const ipFaktor = "10.177.77.6";
    for (let i = 0; i < SCH.GRENZEN.zweifaktor.versuche + 1; i++) {
      const r = await http(anmH, "/api/account/anmelden", { ip: ipFaktor, rumpf: { email, passwort: PW, zweifaktor: totp(beg.geheimnis) } });
      expect(r.status, `faktorTor Teilausfall #${i + 1}: ${r.text}`).toBe(503);
      expect(r.daten?.zweifaktor).toBe("nicht-pruefbar");
    }
    taktStoerung.wirft = null;
    expect((await taktStore().list({ prefix: "v:zweifaktor:ka:" })).blobs).toEqual([]);
    const nachErholungFaktor = await http(anmH, "/api/account/anmelden", { ip: ipFaktor, rumpf: { email, passwort: PW, zweifaktor: totp(beg.geheimnis) } });
    expect(nachErholungFaktor.status, nachErholungFaktor.text).toBe(200);
    expect(nachErholungFaktor.setKeks).toContain("HttpOnly");
  });
});
