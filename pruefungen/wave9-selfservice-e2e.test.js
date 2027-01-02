/* ==========================================================================
   SELBSTBEDIENUNGS-KETTE E2E (isoliert, lokal, Synthetik)

   Prüft die vollständige Selbstbedienungs-Kette gegen die echten Servermodule
   und HTTP-Handler mit Wegwerf-Dateiablage (CENTRIC_ABLAGE="dateien"),
   0 Live-Mails (Mail-Attrappe auf server/lib/post.mjs) und 0 geöffneten
   Produktions-Sperren im Quellcode:

     0. Produktions-Sperren im Code bleiben geschlossen (fail-closed)
     1. 02.04 Selbstregistrierung (/api/registrierung/angebot, /api/registrierung,
        /api/registrierung/verifizieren, /api/registrierung/passwort)
        inkl. Herkunft, JSON/Größe, Einwilligung, RFC-5321, Re-Registrierung,
        Token-Entwertung, Einmaligkeit, Passwortregel ohne Tokenverbrauch
     2. 02.03 E-Mail+Passwort-Anmeldung + 2FA-Einrichtung & Login
        (/api/account/anmelden, /sitzung, /abmelden, /mitgliedschaften, /betrieb)
     3. 02.05 / 03.03 Selbststart Testbetrieb anlegen (/api/account/testbetrieb
        mit Ersteinrichtungscode + echtem TOTP, Einmalanspruch, Postfach-Alias-
        Sperre, Rollback bei Teilausfall, Wiederaufnahme, Nachfassliste, sowie
        direktes /starten inkl. personengebundenem Modus & Rollback)
     4. 05.02 Selbstbuchung / Paket (/api/selbstbuchung — nur per prozessinternem
        Vitest-Helfer selbstbuchungFuerPruefungen): fail-closed auf Testbetrieb,
        2FA-Pflicht, Preisprüfung, KI-Datenschutz-Zustimmung, Paket buchen /
        Idempotenz / abbestellen, Tarifwechsel, Intelligence, Credits (fail-closed
        bei fehlendem API-Budget), Historie-Hashkette & Rollback bei
        bestandSchreiben-Konflikt, manipulierte Historie (503), Mandantentrennung
     5. Abschluss-Prüfung: 0 Live-Mails, keine Geheimnisse/Codes in Mails oder
        Nachfassliste

   Aufruf: npx vitest run pruefungen/wave9-selfservice-e2e.test.js --maxWorkers=1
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

const storeHook = vi.hoisted(() => ({ intercept: null }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const mod = await original();
  return {
    ...mod,
    getStore: (opts) => {
      const store = mod.getStore(opts);
      if (!opts || opts.name !== "centric") return store;
      return new Proxy(store, {
        get(target, prop) {
          const fn = target[prop];
          if (typeof fn !== "function") return fn;
          return (...args) => {
            if (typeof storeHook.intercept === "function") {
              const res = storeHook.intercept(String(prop), args, target);
              if (res !== undefined) return res;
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
const PFEFFER = ["pfeffer", "selfservice", "e2e", "selfservice", "synth", "9876543210"].join("-");
const TESTSTAND = "R9-sbcsynth";
const EINW = Object.freeze({ stand: TESTSTAND, texte: ["agb", "datenschutz"] });
const PW = "Bergluft und Kiefer 2026";
const T0 = Date.UTC(2026, 11, 29, 10, 0, 15);
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_BASIS", "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_SELBSTSTART",
  "CENTRIC_SELBSTSTART_PERSONENGEBUNDEN", "CENTRIC_DEMO_REGISTRIERUNG",
  "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "CENTRIC_VERTRAGSDATEN",
  "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_SELBSTBUCHUNG_FREIGABE",
  "RESEND_API_KEY", "CENTRIC_MAIL_WEG", "REDIS_REST_URL", "REDIS_REST_TOKEN",
  "NODE_ENV",
];
const envBackup = {};

let wurzel, zustand, laden, sitzStore;
let E, RS, SB, VA_MOD, PS, ZB, PR, PROV, KONTEN, B, VS, VA, hintergrundAbwarten;
let regH, anmH, startH, datenH, KEKS, sitzungAnlegen, AKTUELLE_PREISVERSION, preisversion;
let KI_DS_VERSION;
let jetzt = T0;
let ipZaehler = 0;

const uhr = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const vor = (s) => uhr(jetzt + s * 1000);
const nextIp = () => `10.189.${Math.floor(++ipZaehler / 250) % 250}.${(ipZaehler % 250) + 1}`;
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const keksAus = (setKeks) => (setKeks ? (new RegExp(`${KEKS}=([^;]*)`).exec(setKeks) || [])[1] || "" : "");

async function http(handler, pfad, {
  methode = "POST", rumpf = {}, token = null, keks = null, ip = null, origin = EIGEN, rawBody = null, extraArgs = [],
} = {}) {
  const kopf = { host: WIRT, "x-forwarded-for": ip || nextIp() };
  if (origin !== null) kopf.origin = origin;
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = `${KEKS}=${keks}`;
  const hatRumpf = methode !== "GET" && methode !== "HEAD";
  if (hatRumpf) kopf["content-type"] = "application/json";
  const req = new Request(`${EIGEN}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(hatRumpf ? { body: rawBody !== null ? rawBody : JSON.stringify(rumpf) } : {}),
  });
  const res = await handler(req, ...extraArgs);
  const text = await res.text();
  let daten = null;
  try { daten = text ? JSON.parse(text) : null; } catch { daten = null; }
  return { status: res.status, daten, text, setKeks: res.headers.get("set-cookie"), headers: res.headers };
}

async function kontoEinrichten(email, { vorname = "Clara", nachname = "Muster", betriebsname = "Pflegehaus Nordwind" } = {}) {
  const rStart = await http(regH, "/api/registrierung", {
    rumpf: { email, vorname, nachname, betriebsname, einwilligung: EINW },
  });
  expect(rStart.status).toBe(200);
  await hintergrundAbwarten();
  const tok = tokenAn(post, email, "/verifizieren", 1);
  expect(tok).toBeTruthy();
  const rVer = await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: tok } });
  expect(rVer.status).toBe(200);
  expect(rVer.daten.fortsetzung).toBeTruthy();
  const rPw = await http(regH, "/api/registrierung/passwort", {
    rumpf: { fortsetzung: rVer.daten.fortsetzung, passwort: PW },
  });
  expect(rPw.status).toBe(200);
  return { email, passwort: PW };
}

async function anmeldenKeks(email, passwort = PW, zweifaktor = undefined) {
  const r = await http(anmH, "/api/account/anmelden", {
    rumpf: { email, passwort, ...(zweifaktor !== undefined ? { zweifaktor } : {}) },
  });
  return { ...r, keks: keksAus(r.setKeks) };
}

async function faktorAktivieren(email, passwort, ersteinrichtungscode) {
  const beg = await http(anmH, "/api/account/anmelden", {
    rumpf: { email, passwort, zweifaktorAktion: "beginnen", ersteinrichtungscode },
  });
  expect(beg.status).toBe(200);
  expect(beg.daten.geheimnis).toBeTruthy();
  expect(beg.daten.otpauth).toContain("otpauth://");
  const code = totp(beg.daten.geheimnis);
  const best = await http(anmH, "/api/account/anmelden", {
    rumpf: { email, passwort, zweifaktorAktion: "bestaetigen", ersteinrichtungscode, zweifaktor: code },
  });
  expect(best.status).toBe(200);
  expect(best.daten.aktiv).toBe(true);
  expect(Array.isArray(best.daten.wiederherstellung)).toBe(true);
  expect(best.daten.wiederherstellung.length).toBeGreaterThanOrEqual(8);
  return { geheimnis: beg.daten.geheimnis, letzterCode: code, wiederherstellung: best.daten.wiederherstellung };
}

beforeAll(async () => {
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-sb-e2e-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-sb-e2e-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_BASIS = EIGEN;
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_SELBSTBUCHUNG_FREIGABE;

  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);

  const ablage = await import("../server/lib/ablage.mjs");
  laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
  sitzStore = ablage.getStore({ name: "centric-sitzungen", consistency: "strong" });

  E = await import("../server/lib/einwilligung.mjs");
  RS = await import("../server/lib/registrierung-schalter.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  VA_MOD = await import("../server/lib/vertragsannahme.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  ZB = await import("../server/lib/zahlungsadapter.mjs");
  PR = await import("../server/lib/preise.mjs");
  AKTUELLE_PREISVERSION = PR.AKTUELLE_PREISVERSION;
  preisversion = PR.preisversion;
  KI_DS_VERSION = SB.KI_DATENSCHUTZ_HINWEIS_VERSION;
  PROV = await import("../server/lib/provisionierung.mjs");
  KONTEN = await import("../server/lib/accounts.mjs");
  B = await import("../server/lib/bestand.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  ({ hintergrundAbwarten } = await import("../server/lib/passwortzuruecksetzen.mjs"));
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  regH = (await import("../server/funktionen/registrierung.mjs")).default;
  const anmMod = await import("../server/funktionen/anmeldung.mjs");
  anmH = anmMod.default;
  KEKS = anmMod.COOKIE;
  startH = (await import("../server/funktionen/starten.mjs")).default;
  datenH = (await import("../server/funktionen/daten.mjs")).default;
});

beforeEach(() => {
  storeHook.intercept = null;
});

afterAll(async () => {
  storeHook.intercept = null;
  if (E) E.standFuerPruefungen(null);
  if (VA_MOD) VA_MOD.unterlagenFuerPruefungen(null);
  if (SB) SB.selbstbuchungFuerPruefungen(false);
  vi.useRealTimers();
  await hintergrundAbwarten?.();
  for (const k of ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k];
    else process.env[k] = envBackup[k];
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("Selbstbedienungs-Kette E2E (02.04 -> 02.03 -> 02.05/03.03 -> 05.02)", () => {
  it("0. Produktions-Sperren sind im Quellcode fest geschlossen (fail-closed)", async () => {
    E.standFuerPruefungen(null);
    expect(E.FREIGEGEBENER_STAND).toBeNull();
    expect(E.freigegebenerStand()).toBeNull();
    expect(VA_MOD.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(ZB.BUCHUNG_AKTIV).toBe(false);
    expect(ZB.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SB.selbstbuchungFreigegeben()).toBe(false);
    expect(PS.SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(RS.oeffentlicheRegistrierungOffen()).toBe(false);

    // Selbst mit gesetzten Env-Schaltern bleiben alle Wege ohne Code-Freigabe geschlossen
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    expect((await http(regH, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await http(regH, "/api/registrierung", { rumpf: { email: "zu@example.test" } })).status).toBe(404);
    expect((await http(anmH, "/api/account/testbetrieb", { rumpf: {} })).status).toBe(404);
    expect((await http(startH, "/starten/modus", { methode: "GET" })).status).toBe(403);
    expect((await http(startH, "/starten", { rumpf: { name: "Zu Test" } })).status).toBe(403);
    // Unangemeldet: fail-closed 401 auf /api/selbstbuchung (verrät Schalterzustand nicht)
    expect((await http(datenH, "/api/selbstbuchung", { methode: "GET", extraArgs: [{}] })).status).toBe(401);
    expect((await http(datenH, "/api/selbstbuchung", { rumpf: {}, extraArgs: [{}] })).status).toBe(401);

    // Demo-Schalter öffnet /starten NICHT und ist niemals ein rechtlich freigegebener Stand
    process.env.CENTRIC_DEMO_REGISTRIERUNG = "true";
    expect(E.freigegebenerStand()).toBeNull();
    expect(E.demoStandAktiv()).toBe(true);
    const demoAng = await http(regH, "/api/registrierung/angebot", { methode: "GET" });
    expect(demoAng.status).toBe(200);
    expect(demoAng.daten.demo).toBe(true);
    expect((await http(startH, "/starten/modus", { methode: "GET" })).status).toBe(403);
    delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
    delete process.env.CENTRIC_VERTRAGSDATEN;
  });

  it("1-4. Vollständige Kette: 02.04 -> 02.03 (mit 2FA) -> 02.05/03.03 -> 05.02 inkl. Validierung, Idempotenz & Rollback", async () => {
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    E.standFuerPruefungen(TESTSTAND);

    // ---------- 02.04 SELBSTREGISTRIERUNG ----------
    const ang = await http(regH, "/api/registrierung/angebot", { methode: "GET" });
    expect(ang.status).toBe(200);
    expect(ang.daten.rechtstextStand).toBe(TESTSTAND);
    expect(ang.daten.rechtstexte).toEqual(["agb", "datenschutz"]);

    // Fehlerpfade vor jeder Anlage
    expect((await http(regH, "/api/registrierung", { origin: "https://evil.example", rumpf: {} })).status).toBe(403);
    expect((await http(regH, "/api/registrierung", { origin: "null", rumpf: {} })).status).toBe(403);
    expect((await http(regH, "/api/registrierung", { rawBody: "{kaputt" })).status).toBe(400);
    expect((await http(regH, "/api/registrierung", { rawBody: "x".repeat(17 * 1024) })).status).toBe(413);
    expect((await http(regH, "/api/registrierung", {
      rumpf: { email: "neu1@example.test", vorname: "Eva", nachname: "Test", betriebsname: "Pflege Eins" },
    })).status).toBe(400);
    expect((await http(regH, "/api/registrierung", {
      rumpf: {
        email: "neu1@example.test", vorname: "Eva", nachname: "Test", betriebsname: "Pflege Eins",
        einwilligung: { stand: "ALT-0000", texte: ["agb", "datenschutz"] },
      },
    })).status).toBe(409);
    expect((await http(regH, "/api/registrierung", {
      rumpf: {
        email: "a".repeat(245) + "@example.test", vorname: "Eva", nachname: "Test", betriebsname: "Pflege Eins",
        einwilligung: EINW,
      },
    })).status).toBe(400);
    expect((await http(regH, "/api/registrierung", {
      rumpf: { email: "neu1@example.test", vorname: "Eva", nachname: "Test", betriebsname: "AB", einwilligung: EINW },
    })).status).toBe(400);
    expect(post.mails).toHaveLength(0);

    // Erfolgreicher Start (02.04)
    const email1 = "clara.leitung@example.test";
    const s1 = await http(regH, "/api/registrierung", {
      rumpf: { email: email1, vorname: "Clara", nachname: "Leitung", betriebsname: "Pflegehaus Nordwind", einwilligung: EINW },
    });
    expect(s1.status).toBe(200);
    expect(s1.daten.ok).toBe(true);
    expect(s1.daten).not.toHaveProperty("accountId");
    expect(s1.daten).not.toHaveProperty("protokoll");
    expect(s1.daten).not.toHaveProperty("token");
    await hintergrundAbwarten();
    const tokAlt = tokenAn(post, email1, "/verifizieren", 1);
    expect(tokAlt).toBeTruthy();

    // Erneute Registrierung wartendes Konto -> identische 200-Antwort, neuer Link entwertet alten
    const s1b = await http(regH, "/api/registrierung", {
      rumpf: { email: email1, vorname: "Anders", nachname: "Name", betriebsname: "Anderer Betrieb", einwilligung: EINW },
    });
    expect(s1b.status).toBe(200);
    expect(s1b.daten).toEqual(s1.daten);
    await hintergrundAbwarten();
    const tokNeu = tokenAn(post, email1, "/verifizieren", 2);
    expect(tokNeu).toBeTruthy();
    expect(tokNeu).not.toBe(tokAlt);

    // Alter Link abgewiesen, neuer Link erfolgreich
    const vAlt = await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: tokAlt } });
    expect(vAlt.status).toBe(400);
    expect(vAlt.daten.fehler).toBe("ungueltiger-oder-abgelaufener-link");

    const vNeu = await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: tokNeu } });
    expect(vNeu.status).toBe(200);
    expect(vNeu.daten.ok).toBe(true);
    expect(vNeu.daten.passwortFehlt).toBe(true);
    const forts = vNeu.daten.fortsetzung;
    expect(forts).toBeTruthy();

    // Replay des Bestätigungslinks -> 400
    expect((await http(regH, "/api/registrierung/verifizieren", { rumpf: { token: tokNeu } })).status).toBe(400);

    // Vor Passwortsetzung kein Login möglich (gleiche generische Absage wie unbekannt)
    const loginVorPw = await anmeldenKeks(email1, PW);
    const loginUnbek = await anmeldenKeks("niemand@example.test", PW);
    expect(loginVorPw.status).toBe(401);
    expect(loginUnbek.status).toBe(401);
    expect(loginVorPw.daten.fehler).toBe("zugangsdaten");
    expect(loginUnbek.daten.fehler).toBe("zugangsdaten");

    // Schwaches Passwort -> 400 passwort, Fortsetzungsnachweis bleibt gültig
    const pwKurz = await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: forts, passwort: "kurz" } });
    expect(pwKurz.status).toBe(400);
    expect(pwKurz.daten.fehler).toBe("passwort");

    const pwOk = await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: forts, passwort: PW } });
    expect(pwOk.status).toBe(200);
    expect(pwOk.daten).toEqual({ ok: true });
    expect(pwOk.setKeks).toBeNull();

    // Replay Fortsetzungsnachweis -> 400
    expect((await http(regH, "/api/registrierung/passwort", { rumpf: { fortsetzung: forts, passwort: "Anderes Langes Passwort 99" } })).status).toBe(400);

    // Aktive Adresse erneut registrieren -> identische 200-Antwort, KEINE zusätzliche Mail
    const mailsVor = mailsAn(post, email1).length;
    const s1c = await http(regH, "/api/registrierung", {
      rumpf: { email: email1, vorname: "Clara", nachname: "Leitung", betriebsname: "Pflegehaus Nordwind", einwilligung: EINW },
    });
    expect(s1c.status).toBe(200);
    expect(s1c.daten).toEqual(s1.daten);
    await hintergrundAbwarten();
    expect(mailsAn(post, email1).length).toBe(mailsVor);

    // ---------- 02.03 LOGIN (vor 2FA-Einrichtung) & 02.05 KONTO OHNE BETRIEB ----------
    const falschPw = await anmeldenKeks(email1, "Falsch Passwort 12345");
    expect(falschPw.status).toBe(401);
    expect(falschPw.keks).toBe("");

    const login1 = await anmeldenKeks(email1, PW);
    expect(login1.status).toBe(200);
    expect(login1.keks).toBeTruthy();
    expect(login1.setKeks).toMatch(/HttpOnly/i);
    expect(login1.setKeks).toMatch(/SameSite=/i);

    const sitz1 = await http(anmH, "/api/account/sitzung", { methode: "GET", keks: login1.keks });
    expect(sitz1.status).toBe(200);
    expect(sitz1.daten.angemeldet).toBe(true);
    expect(sitz1.daten.email).toBe(email1);
    expect(sitz1.daten.zweifaktor).toBeUndefined();
    expect(sitz1.daten).not.toHaveProperty("accountId");

    // 02.05: noch keine Mitgliedschaft, fremder Raum abgewiesen
    const mit0 = await http(anmH, "/api/account/mitgliedschaften", { methode: "GET", keks: login1.keks });
    expect(mit0.status).toBe(200);
    expect(mit0.daten.mitgliedschaften).toEqual([]);
    const fremd = await http(anmH, "/api/account/betrieb", { keks: login1.keks, rumpf: { raum: "t-fremder-raum-000" } });
    expect(fremd.status).toBe(403);
    expect(fremd.daten.fehler).toBe("kein-zugang");

    // Abmelden widerruft Sitzung
    const abm = await http(anmH, "/api/account/abmelden", { keks: login1.keks });
    expect(abm.status).toBe(200);
    expect((await http(anmH, "/api/account/sitzung", { methode: "GET", keks: login1.keks })).status).toBe(401);

    // Neu anmelden für Testbetrieb-Anlage
    const login2 = await anmeldenKeks(email1, PW);
    expect(login2.status).toBe(200);

    // ---------- 03.03 SELBSTSTART TESTBETRIEB ÜBER KONTO ----------
    expect((await http(anmH, "/api/account/testbetrieb", { rumpf: { branche: "pflege" } })).status).toBe(401);

    const tb = await http(anmH, "/api/account/testbetrieb", {
      keks: login2.keks,
      rumpf: { branche: "pflege" },
    });
    expect(tb.status).toBe(201);
    expect(tb.daten.ok).toBe(true);
    expect(tb.daten.raum).toMatch(/^t-/);
    expect(tb.daten.name).toBe("Pflegehaus Nordwind");
    expect(tb.daten.ersteinrichtung?.code).toBeTruthy();
    const raum1 = tb.daten.raum;
    const ecCode = tb.daten.ersteinrichtung.code;

    // Zweiter Versuch -> 409 kein-anspruch (Einmaligkeit)
    const tb2 = await http(anmH, "/api/account/testbetrieb", { keks: login2.keks, rumpf: { branche: "pflege" } });
    expect(tb2.status).toBe(409);
    expect(tb2.daten.fehler).toBe("kein-anspruch");

    // Postfach-Alias (+tag) -> ebenfalls kein zweiter Testbetrieb
    const aliasKonto = await kontoEinrichten("clara.leitung+zweiter@example.test", { betriebsname: "Alias Pflege" });
    const aliasLogin = await anmeldenKeks(aliasKonto.email, aliasKonto.passwort);
    expect(aliasLogin.status).toBe(200);
    const aliasTb = await http(anmH, "/api/account/testbetrieb", { keks: aliasLogin.keks, rumpf: { branche: "pflege" } });
    expect(aliasTb.status).toBe(409);
    expect(aliasTb.daten.fehler).toBe("kein-anspruch");

    // Angelegter Raum im Bestand prüfen: status=test, selbstAngelegt=true, KEIN Paket still zugebucht
    const bestand1 = await B.bestandLesen(laden(), raum1);
    const mandant1 = bestand1.bestand.mandanten[0];
    expect(mandant1.status).toBe("test");
    expect(mandant1.selbstAngelegt).toBe(true);
    expect(mandant1.branche).toBe("pflege");
    expect(mandant1.einstellungen.kontobeginn).toBeTruthy();
    expect(Array.isArray(mandant1.pakete) ? mandant1.pakete : []).toEqual([]);
    expect(mandant1.personen).toHaveLength(1);
    expect(mandant1.personen[0].rolle).toBe("leitung");

    // Nachfassliste enthält Eintrag ohne Zugangs-/Ersteinrichtungscode und ohne E-Mail
    const liste = await laden().get("selbststarts", { type: "json" });
    const eintrag1 = liste.find((x) => x.raum === raum1);
    expect(eintrag1).toBeTruthy();
    expect(eintrag1.email).toBeNull();
    expect(JSON.stringify(eintrag1)).not.toContain(ecCode);

    // 2FA-Pflicht: Passwort-Sitzung darf Betrieb mit Leitung nicht öffnen
    const vorFaktor = await http(anmH, "/api/account/betrieb", { keks: login2.keks, rumpf: { raum: raum1 } });
    expect(vorFaktor.status).toBe(403);
    expect(vorFaktor.daten.fehler).toBe("zweifaktor-pflicht");

    // 2FA-Einrichtung ohne / mit falschem Ersteinrichtungscode -> 403
    expect((await http(anmH, "/api/account/anmelden", {
      rumpf: { email: email1, passwort: PW, zweifaktorAktion: "beginnen" },
    })).status).toBe(403);
    expect((await http(anmH, "/api/account/anmelden", {
      rumpf: { email: email1, passwort: PW, zweifaktorAktion: "beginnen", ersteinrichtungscode: "XXXX-XXXX-XXXX" },
    })).status).toBe(403);

    // Echte 2FA-Einrichtung mit Ersteinrichtungscode & TOTP
    const beg = await http(anmH, "/api/account/anmelden", {
      rumpf: { email: email1, passwort: PW, zweifaktorAktion: "beginnen", ersteinrichtungscode: ecCode },
    });
    expect(beg.status).toBe(200);
    // Falscher TOTP-Code -> 401 zweifaktor-falsch, Einrichtung bleibt offen
    const falschTotp = await http(anmH, "/api/account/anmelden", {
      rumpf: { email: email1, passwort: PW, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: ecCode, zweifaktor: "000000" },
    });
    expect(falschTotp.status).toBe(401);
    expect(falschTotp.daten.zweifaktor).toBe("zweifaktor-falsch");

    const code1 = totp(beg.daten.geheimnis);
    const best = await http(anmH, "/api/account/anmelden", {
      rumpf: { email: email1, passwort: PW, zweifaktorAktion: "bestaetigen", ersteinrichtungscode: ecCode, zweifaktor: code1 },
    });
    expect(best.status).toBe(200);
    expect(best.daten.aktiv).toBe(true);
    await hintergrundAbwarten();

    // Alte Passwort-only-Sitzung ist sofort ungültig
    const altNach2fa = await http(anmH, "/api/account/sitzung", { methode: "GET", keks: login2.keks });
    expect([401, 403]).toContain(altNach2fa.status);

    // Login nur mit Passwort -> 401 zweifaktor erforderlich
    const ohneTotp = await anmeldenKeks(email1, PW);
    expect(ohneTotp.status).toBe(401);
    expect(ohneTotp.daten.zweifaktor).toBe("erforderlich");

    // Replay desselben TOTP-Codes -> 401
    const replayTotp = await anmeldenKeks(email1, PW, code1);
    expect(replayTotp.status).toBe(401);
    expect(replayTotp.daten.zweifaktor).toBe("falsch");

    // Frischer TOTP-Schritt -> 200 mit zweifaktor: true
    vor(35);
    const code2 = totp(beg.daten.geheimnis);
    const login2fa = await anmeldenKeks(email1, PW, code2);
    expect(login2fa.status).toBe(200);
    expect(login2fa.keks).toBeTruthy();

    const sitz2fa = await http(anmH, "/api/account/sitzung", { methode: "GET", keks: login2fa.keks });
    expect(sitz2fa.status).toBe(200);
    expect(sitz2fa.daten.zweifaktor).toBe(true);

    // Mitgliedschaften zeigen Raum & Name ohne Rolle/Personenkennung
    const mit1 = await http(anmH, "/api/account/mitgliedschaften", { methode: "GET", keks: login2fa.keks });
    expect(mit1.status).toBe(200);
    expect(mit1.daten.mitgliedschaften).toEqual([{ raum: raum1, name: "Pflegehaus Nordwind" }]);

    // Betrieb öffnen -> Arbeitssitzung für Leitung mit 2FA
    const bet1 = await http(anmH, "/api/account/betrieb", { keks: login2fa.keks, rumpf: { raum: raum1 } });
    expect(bet1.status).toBe(200);
    expect(bet1.daten.ok).toBe(true);
    expect(bet1.daten.raum).toBe(raum1);
    expect(bet1.daten.rolle).toBe("leitung");
    const workTok1 = bet1.daten.token;
    expect(workTok1).toBeTruthy();

    // ---------- 05.02 SELBSTBUCHUNG (nur prozessintern via Vitest-Helfer) ----------
    // Angemeldet, aber Code-Sperre SELBSTBUCHUNG_FREIGEGEBEN=false -> 404 (auch mit CENTRIC_VERTRAGSDATEN=true)
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    expect((await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] })).status).toBe(404);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: 158, zugestimmt: true },
    })).status).toBe(404);

    SB.selbstbuchungFuerPruefungen(true);

    // 4a. Fail-closed auf Testbetrieb (status="test", kein Betreibervertrag)
    const sbTestGet = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] });
    expect(sbTestGet.status).toBe(409);
    expect(sbTestGet.daten.code).toBe("KEIN_LAUFENDER_VERTRAG");
    const sbTestPost = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: 158, zugestimmt: true },
    });
    expect(sbTestPost.status).toBe(409);
    expect(sbTestPost.daten.code).toBe("KEIN_LAUFENDER_VERTRAG");

    // 4b. Betreibervertrag anlegen + Betrieb aktivieren
    const heuteTag = "2026-12-29";
    let v = VS.vertragAnlegen({ raum: raum1, mandantId: mandant1.id, heute: heuteTag, durch: "betreiber-synth" }).vertrag;
    v = VS.statusWechseln(v, {
      nach: "aktiv", am: heuteTag, heute: heuteTag, durch: "betreiber-synth", vertragsbeginn: heuteTag,
    }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    const FREI_W9 = { fassung: "W9-SB-1", dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }] };
    VA_MOD.unterlagenFuerPruefungen(FREI_W9);
    const { annahmeSchreibenVerankert } = await import("../server/lib/vertragsannahme-anker.mjs");
    const aKW9 = VA_MOD.annehmen([], { person: mandant1.personen[0].id, am: new Date().toISOString(), fassung: FREI_W9.fassung, dokumente: FREI_W9.dokumente, vertretungsberechtigt: true });
    if (!aKW9.ok) throw new Error(`Annahme-Seed fehlgeschlagen: ${aKW9.code}`);
    await annahmeSchreibenVerankert(laden(), raum1, mandant1.id, aKW9.kette, { mitAnker: true });
    const { pilot: _beendeterPilot, ...pgOhnePilot } = mandant1.preisgestaltung || {};
    await B.bestandSchreiben(
      laden(),
      raum1,
      { ...bestand1.bestand, mandanten: [{ ...mandant1, status: "aktiv", preisgestaltung: pgOhnePilot }] },
      { erwarteterStand: bestand1.stand, durch: "betreiber-synth" },
    );

    // 2FA-Pflicht auf /api/selbstbuchung:
    // (a) unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 weist bereits die Sitzungsprüfung ab (401)
    const ohne2faTok = (await sitzungAnlegen({
      bestand: raum1, name: "Clara Leitung", rolle: "leitung", person: mandant1.personen[0].id,
      betrieb: 0, mandantId: mandant1.id, einheit: null, konto: "k-ohne-2fa",
    }, 3600000)).token;
    expect((await http(datenH, "/api/selbstbuchung", { methode: "GET", token: ohne2faTok, extraArgs: [{}] })).status).toBe(401);
    // (b) auch ohne globale Rollenpflicht sperrt /api/selbstbuchung selbst ohne zweifaktor (403)
    const ohne2faTok2 = (await sitzungAnlegen({
      bestand: raum1, name: "Clara Leitung", rolle: "leitung", person: mandant1.personen[0].id,
      betrieb: 0, mandantId: mandant1.id, einheit: null, konto: "k-ohne-2fa-2",
    }, 3600000)).token;
    delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
    const ohne2faRes = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: ohne2faTok2, extraArgs: [{}] });
    process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
    expect(ohne2faRes.status).toBe(403);

    // Ohne CENTRIC_TARIFWECHSEL_ZUSTIMMUNG keine Tarifoptionen
    const angOhneTw = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] });
    expect(angOhneTw.status).toBe(200);
    expect(angOhneTw.daten.optionen.some((o) => o.bereich === "tarif")).toBe(false);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: 249, zugestimmt: true },
    })).status).toBe(422);

    // Mit CENTRIC_TARIFWECHSEL_ZUSTIMMUNG Tarifoptionen sichtbar
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const angMitTw = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] });
    expect(angMitTw.status).toBe(200);
    expect(angMitTw.daten.historie).toEqual([]);
    const optPflege = angMitTw.daten.optionen.find((o) => o.bereich === "paket" && o.zu === "pflege" && o.aktion === "buchen");
    const optPro = angMitTw.daten.optionen.find((o) => o.bereich === "tarif" && o.zu === "pro");
    const optIntel = angMitTw.daten.optionen.find((o) => o.bereich === "intelligence" && o.preisNeu !== undefined);
    expect(optPflege?.preisNeu).toBeGreaterThan(optPflege?.preisAlt ?? 0);
    expect(optPro?.preisNeu).toBeGreaterThan(optPro?.preisAlt ?? 0);
    expect(optIntel?.zu).toBeTruthy();

    // Validierungs- & Fehlerpfade
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}], rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", extra: 1 },
    })).status).toBe(400);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}], rumpf: { bereich: "paket", zu: "pflege", aktion: "falsch" },
    })).status).toBe(400);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: optPflege.preisNeu, zugestimmt: true, kiDatenschutzZustimmung: { zugestimmt: true, version: KI_DS_VERSION } },
    })).status).toBe(400);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: optPflege.preisNeu, zugestimmt: false },
    })).status).toBe(422);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: optPflege.preisNeu + 1, zugestimmt: true },
    })).status).toBe(409);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "intelligence", zu: optIntel.zu, gesamtpreis: optIntel.preisNeu, zugestimmt: true },
    })).status).toBe(422);
    expect((await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "unbekannt_xyz", aktion: "buchen", gesamtpreis: 0, zugestimmt: true },
    })).status).toBe(422);

    // Paket buchen (Erfolg)
    const buchPaket = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: optPflege.preisNeu, zugestimmt: true },
    });
    expect(buchPaket.status).toBe(200);
    expect(buchPaket.daten.ok).toBe(true);
    expect(buchPaket.daten.stand.pakete).toContain("pflege");
    expect(buchPaket.daten.historie).toHaveLength(1);

    // Idempotenz: Paket erneut buchen -> 422 UNVERAENDERT, Historie unverändert
    const doppeltPaket = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: optPflege.preisNeu, zugestimmt: true },
    });
    expect(doppeltPaket.status).toBe(422);
    expect(doppeltPaket.daten.code).toBe("UNVERAENDERT");
    expect((await SB.historieLesen(laden(), raum1, mandant1.id)).kette).toHaveLength(1);

    // Rollback-Test (a): Schreibfehler VOR dem WAL-Journal rollt Historie sauber zurück (409), Wiederholung gelingt
    const optProNachPaket = buchPaket.daten.optionen.find((o) => o.bereich === "tarif" && o.zu === "pro");
    expect(optProNachPaket?.preisNeu).toBeDefined();
    storeHook.intercept = (prop, args) => {
      if ((prop === "setJSON" || prop === "set") && String(args[0]) === `journal:${raum1}`) {
        return Promise.reject(Object.assign(new Error("synth-journal-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    const rollbackRes = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optProNachPaket.preisNeu, zugestimmt: true },
    });
    storeHook.intercept = null;
    expect(rollbackRes.status, JSON.stringify(rollbackRes.daten)).toBe(409);
    const histNachRb = await SB.historieLesen(laden(), raum1, mandant1.id);
    expect(histNachRb.ok).toBe(true);
    expect(histNachRb.kette).toHaveLength(1);

    // Rollback-Schutz (b): Schreibfehler NACH angelegtem WAL-Journal (kern-Write) darf Historie NICHT zurückrollen (kein Split-Brain!)
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    storeHook.intercept = (prop, args) => {
      if ((prop === "setJSON" || prop === "set") && String(args[0]).startsWith(`kern:${raum1}`)) {
        return Promise.reject(Object.assign(new Error("synth-kern-fail"), { code: "EIO" }));
      }
      return undefined;
    };
    const walRes = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optProNachPaket.preisNeu, zugestimmt: true },
    });
    storeHook.intercept = null;
    errSpy.mockRestore();
    expect(walRes.status, JSON.stringify(walRes.daten)).toBe(503);
    expect(walRes.daten.code).toBe("SPEICHER_UNKLAR");
    const histNachWal = await SB.historieLesen(laden(), raum1, mandant1.id);
    expect(histNachWal.ok).toBe(true);
    expect(histNachWal.kette).toHaveLength(2);
    expect(SB.historieGueltig(histNachWal.kette)).toBe(true);

    // Nächster Lesezugriff spielt das offene WAL-Journal vorwärts ein: Bestand & Historie sind konsistent
    const buchTarif = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] });
    expect(buchTarif.status, JSON.stringify(buchTarif.daten)).toBe(200);
    expect(buchTarif.daten.historie).toHaveLength(2);
    expect(buchTarif.daten.historie[1].art).toBe("tarif");
    expect(buchTarif.daten.historie[1].zu).toBe("pro");
    // Wiederholtes Buchen von „pro“ ist jetzt gesperrt (nach Sofort-Upgrade bereits aktiv)
    const doppelTarif = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "tarif", zu: "pro", gesamtpreis: optProNachPaket.preisNeu, zugestimmt: true },
    });
    expect(doppelTarif.status).toBe(422);
    expect(doppelTarif.daten.code).toBe("TARIF_UNVERAENDERT");

    // Intelligence buchen mit gültiger KI-Datenschutz-Zustimmung
    const optIntel2 = buchTarif.daten.optionen.find((o) => o.bereich === "intelligence" && o.zu === optIntel.zu);
    const buchIntel = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: {
        bereich: "intelligence", zu: optIntel.zu, gesamtpreis: optIntel2.preisNeu, zugestimmt: true,
        kiDatenschutzZustimmung: { version: KI_DS_VERSION, zugestimmt: true },
      },
    });
    expect(buchIntel.status).toBe(200);
    expect(buchIntel.daten.historie).toHaveLength(3);

    // Paket abbestellen (Kündigungsvormerkung ab Folgemonat)
    const optAbbest = buchIntel.daten.optionen.find((o) => o.bereich === "paket" && o.zu === "pflege" && o.aktion === "abbestellen");
    expect(optAbbest?.preisNeu).toBeDefined();
    const abbRes = await http(datenH, "/api/selbstbuchung", {
      token: workTok1, extraArgs: [{}],
      rumpf: { bereich: "paket", zu: "pflege", aktion: "abbestellen", gesamtpreis: optAbbest.preisNeu, zugestimmt: true },
    });
    expect(abbRes.status).toBe(200);
    expect(abbRes.daten.historie).toHaveLength(4);
    expect(abbRes.daten.stand.paketKuendigungen?.pflege).toBeTruthy();

    // Credits-Buchung prüfen (entsprechend API-Budget in aktueller Preisversion)
    const vAkt = preisversion(AKTUELLE_PREISVERSION);
    const czHatBudget = vAkt.creditZusatzpaket && Number.isFinite(vAkt.creditZusatzpaket.apiBudgetErhoehung) && vAkt.creditZusatzpaket.apiBudgetErhoehung > 0;
    const creditCheck = SB.buchungRechnen(
      { ...(await B.bestandLesen(laden(), raum1)).bestand.mandanten[0], preisgestaltung: { intelligence: { tarif: optIntel.zu, ab: "2026-12", zustimmung: { von: "Clara", datum: heuteTag } } } },
      { bereich: "credits" },
      { heute: heuteTag, von: "Clara", tarifwechsel: true },
    );
    if (czHatBudget) {
      expect(creditCheck.ok).toBe(true);
    } else {
      expect(creditCheck.ok).toBe(false);
      expect(creditCheck.code).toBe("BETREIBERFREIGABE");
    }

    // Hashkette der Historie ist vollständig gültig
    const histFinal = await SB.historieLesen(laden(), raum1, mandant1.id);
    expect(histFinal.ok).toBe(true);
    expect(SB.historieGueltig(histFinal.kette)).toBe(true);

    // Manipulierte Historie -> fail-closed 503 VERTRAG_UNGUELTIG
    const sbKey = `selbstbuchung:${raum1}:${mandant1.id}`;
    const origHist = await laden().get(sbKey, { type: "json" });
    await laden().setJSON(sbKey, {
      eintraege: origHist.eintraege.map((e, i) => (i === 0 ? { ...e, preisNeu: 999999 } : e)),
    });
    const manip = await http(datenH, "/api/selbstbuchung", { methode: "GET", token: workTok1, extraArgs: [{}] });
    expect(manip.status).toBe(503);
    expect(manip.daten.code).toBe("VERTRAG_UNGUELTIG");
    await laden().setJSON(sbKey, origHist);

    // Mandantentrennung: zweites Konto kann fremden Betrieb weder öffnen noch buchen
    const konto2 = await kontoEinrichten("bruno.fremd@example.test", { vorname: "Bruno", nachname: "Fremd", betriebsname: "Klinik Sued" });
    const loginBruno = await anmeldenKeks(konto2.email, konto2.passwort);
    const tbBruno = await http(anmH, "/api/account/testbetrieb", { keks: loginBruno.keks, rumpf: { branche: "klinik" } });
    expect(tbBruno.status).toBe(201);
    const faktorBruno = await faktorAktivieren(konto2.email, konto2.passwort, tbBruno.daten.ersteinrichtung.code);
    vor(35);
    const loginBruno2fa = await anmeldenKeks(konto2.email, konto2.passwort, totp(faktorBruno.geheimnis));
    expect((await http(anmH, "/api/account/betrieb", { keks: loginBruno2fa.keks, rumpf: { raum: raum1 } })).status).toBe(403);
    expect((await http(anmH, "/api/account/mitgliedschaften", { methode: "GET", keks: loginBruno2fa.keks })).daten.mitgliedschaften)
      .toEqual([{ raum: tbBruno.daten.raum, name: "Klinik Sued" }]);

    // 0 Geheimnisse / Passwörter / Ersteinrichtungscodes in versendeten Attrappen-Mails
    for (const m of post.mails) {
      expect(m.text).not.toContain(PW);
      expect(m.text).not.toContain(ecCode);
      expect(m.text).not.toContain(tbBruno.daten.ersteinrichtung.code);
    }
    expect(process.env.RESEND_API_KEY).toBeUndefined();
    expect(process.env.CENTRIC_MAIL_WEG).toBeUndefined();
  });

  it("5. Direktes /starten (personengebunden) + Rollback bei Teilausfall in provisionierung.mjs", async () => {
    process.env.CENTRIC_SELBSTSTART = "true";
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    E.standFuerPruefungen(TESTSTAND);

    const modus = await http(startH, "/starten/modus", { methode: "GET" });
    expect(modus.status).toBe(200);
    expect(modus.daten).toEqual({ personengebunden: true, rechtstextStand: TESTSTAND });

    // Falsche Preisversion -> 422
    const pvFalsch = await http(startH, "/starten", {
      rumpf: { name: "Direkt Test", branche: "sicherheit", land: "HE", preisversion: "1999-01-01", einwilligung: EINW },
    });
    expect(pvFalsch.status).toBe(422);

    // Ohne Einwilligung -> 400
    expect((await http(startH, "/starten", {
      rumpf: { name: "Direkt Test", branche: "sicherheit", land: "HE" },
    })).status).toBe(400);

    // Erfolgreiches direktes /starten
    const st = await http(startH, "/starten", {
      rumpf: { name: "Wachdienst Aurora", branche: "sicherheit", land: "BY", einwilligung: EINW },
    });
    expect(st.status).toBe(200);
    expect(st.daten.ok).toBe(true);
    expect(st.daten.einladen).toBe(true);
    expect(st.daten.zugaenge).toHaveLength(1);
    expect(st.daten.zugaenge[0].rolle).toBe("leitung");
    const liste = await laden().get("selbststarts", { type: "json" });
    const entry = liste.find((x) => x.raum === st.daten.raum);
    expect(entry?.einwilligung?.stand).toBe(TESTSTAND);
    expect(JSON.stringify(entry)).not.toContain(st.daten.zugaenge[0].code);

    // Rollback in testbetriebFuerAccountAnlegen bei Fehler im letzten Schritt (Verbrauch)
    const kontoRb = await kontoEinrichten("rollback.test@example.test", { vorname: "Rita", nachname: "Roll", betriebsname: "Rollback Test GmbH" });
    const kRec = await KONTEN.accountLesenPerMail(laden(), kontoRb.email);
    let schonGestoert = false;
    storeHook.intercept = (prop, args) => {
      if (!schonGestoert && prop === "setJSON" && String(args[0]).startsWith("account:") && args[1]?.testbetriebVerbrauchtAm) {
        schonGestoert = true;
        return Promise.reject(Object.assign(new Error("verbrauch-stoerung"), { code: "EIO" }));
      }
      return undefined;
    };
    const rbErg = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore, {
      accountId: kRec.id, ersteinrichtung: true, branche: "pflege",
    });
    storeHook.intercept = null;
    expect(rbErg.ok).toBe(false);
    expect(rbErg.grund).toMatch(/^verbrauch:/);
    // Anspruch bleibt offen, Vermerk geräumt
    const kNachRb = await KONTEN.accountLesenPerId(laden(), kRec.id);
    expect(kNachRb.testbetriebVerbrauchtAm).toBeFalsy();
    expect(kNachRb.testbetriebRaum).toBeNull();
    // Wiederholung gelingt sauber
    const retryErg = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore, {
      accountId: kRec.id, ersteinrichtung: true, branche: "pflege",
    });
    expect(retryErg.ok).toBe(true);
    expect(retryErg.raum).toMatch(/^t-/);
    expect(retryErg.ersteinrichtung?.code).toBeTruthy();

    // Wiederholung nach Verbrauch abgelehnt
    const nachVerbr = await PROV.testbetriebFuerAccountAnlegen(laden(), sitzStore, {
      accountId: kRec.id, ersteinrichtung: true, branche: "pflege",
    });
    expect(nachVerbr.ok).toBe(false);
    expect(nachVerbr.grund).toBe("verbraucht");
  });
});
