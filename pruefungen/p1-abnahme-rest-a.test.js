// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (TOTP-Zeitschritte, Account-/Arbeitssitzungen, Preis-/Vertragsdaten und Server-Start-Polling)
/* ==========================================================================
   W-OP-71 — Echtserver-Abnahmesuite Rest A:
     1. 02.03 Konto-Anmeldung E-Mail/Passwort (Z3)
     2. 02.04 Öffentliche Selbstregistrierung (Z4) — geschlossenes Gate
     3. 03.03 Konto ohne Betrieb / Betriebsauswahl
     4. 04.04 Datenraum löschen & Vertragsstatusverwaltung
     5. 05.02 Kunden-Preisgestaltung, Selbstbuchung & Vertragsannahme

   Startet einen echten `server.mjs`-Prozess (0 Mocks!) gegen einen isolierten
   Temp-Store mit ausschließlich synthetischen Testdaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { FREIGEGEBENER_STAND, freigegebenerStand, einwilligungPruefen, standFuerPruefungen } from "../server/lib/einwilligung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN } from "../server/lib/regelregister.mjs";
import { einrichtungsAufbewahrungPruefen } from "../server/funktionen/einrichtungszugriff.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { VERTRAG_ANKER_DATEI } from "../server/lib/vertragsstatus-ablage.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1219, PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-p1-rest-a";
const RAUM_FREMD = "qa-p1-rest-a-fremd";
const MANDANT_ID = "m-p1-rest-a";
const MANDANT_ALT_ID = "m-p1-altvertrag";
const BUNDESLAND = "HE";
const PASSWORT_OK = "Synthetische Testphrase 2026 sicher!";
const PASSWORT_FALSCH = "Falsche Testphrase 2026 sicher!";
const COOKIE_NAME = "__Host-centric_konto";
const EZ_ALT_ID = "ez-0123456789abcdef01234567";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
const ALT_ISO = new Date(JETZT_INIT.getTime() - 60 * 86400_000).toISOString();
const ANKER = montagDerWoche(JETZT_INIT);

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

let xffZaehler = 1;
const naechsteIp = () => {
  const n = xffZaehler++;
  return `10.93.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(
  basis,
  pfad,
  { methode = "GET", token = null, cookie = null, origin = basis, body = undefined } = {},
) {
  /** @type {Record<string, string>} */
  const headers = {
    "x-forwarded-for": naechsteIp(),
    ...(origin !== null ? { origin } : {}),
    ...(body !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(cookie ? { cookie: `${COOKIE_NAME}=${cookie}` } : {}),
  };
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

function cookieAusHeader(setCookie) {
  if (!setCookie) return null;
  const m = setCookie.match(/(?:^|,\s*)__Host-centric_konto=([^;]*)/);
  return m ? m[1] : null;
}

function naechsterTotp(konto) {
  const jetzt = schrittZu(Date.now());
  const boden = konto.letzterSchritt >= 0 ? jetzt : jetzt - 1;
  const s = Math.max(konto.letzterSchritt + 1, boden);
  konto.letzterSchritt = s;
  return hotp(base32Dekodieren(konto.geheimnis), s);
}

async function richte2FAEinUndMeldeAn(basis, konto) {
  const beg = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "beginnen" },
  });
  if (!beg.ok || !beg.data.geheimnis) {
    throw new Error(`2FA beginnen fehlgeschlagen: HTTP ${beg.status} ${beg.text}`);
  }
  konto.geheimnis = beg.data.geheimnis;
  /* Nicht in den letzten 6 s eines 30-s-TOTP-Fensters starten, sonst rutscht Schritt (jetzt - 1)
     während Bestätigen über die Fenstergrenze auf (jetzt - 2) -> HTTP 401 (RFC 6238 ±1). */
  const restMs = 30_000 - (Date.now() % 30_000);
  if (restMs < 6_000) {
    await new Promise((r) => setTimeout(r, restMs + 150));
  }
  konto.letzterSchritt = -1;

  const best = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktorAktion: "bestaetigen", zweifaktor: naechsterTotp(konto) },
  });
  if (!best.ok) {
    throw new Error(`2FA bestaetigen fehlgeschlagen: HTTP ${best.status} ${best.text}`);
  }

  const login = await api(basis, "/api/anmelden", {
    methode: "POST",
    body: { zugangscode: konto.code, zweifaktor: naechsterTotp(konto) },
  });
  if (!login.ok || !login.data.token) {
    throw new Error(`2FA login fehlgeschlagen: HTTP ${login.status} ${login.text}`);
  }
  konto.token = login.data.token;
  return konto;
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  }
  return r.data.token;
}

async function kontoAnmeldenCookie(basis, email, passwort = PASSWORT_OK) {
  const r = await api(basis, "/api/account/anmelden", {
    methode: "POST",
    body: { email, passwort },
  });
  return { ...r, keks: cookieAusHeader(r.headers.get("set-cookie")) };
}

function baueSynthetischenMandanten(id, name, { preisversion, mitPersonen = true }) {
  const startJahr = Number(STICHTAG.slice(0, 4)) - 2;
  return {
    id,
    name,
    tarif: "basis",
    preisversion,
    branche: "pflege",
    bundesland: BUNDESLAND,
    status: "aktiv",
    aktiv: true,
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeitStunden: 11,
      urlaubsanspruch: 30,
    },
    module: { klinik: { aktiv: false }, pflege: { aktiv: true } },
    standorte: [
      { id: "st-1", name: "Hauptstandort", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 },
    ],
    einheiten: [
      {
        id: "e-1",
        name: "Station Nord",
        typ: "pflege",
        aktiv: true,
        standortId: "st-1",
        versatz: 0,
        mitglieder: mitPersonen ? ["p-leit", "p-ma"] : [],
      },
    ],
    dienstarten: [
      {
        id: "d-std",
        kurz: "F",
        name: "Frühdienst",
        beginn: "06:00",
        ende: "14:00",
        pause: 30,
        aktiv: true,
        mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 },
      },
    ],
    schichtmodelle: [{ id: "sm-1", name: "Standard", aktiv: true }],
    qualifikationen: [],
    personen: mitPersonen
      ? [
        {
          id: "p-leit",
          vorname: "Clara",
          nachname: "Leitung",
          rolle: "leitung",
          bereich: "ALLE",
          status: "aktiv",
          personalnummer: "PNR-100",
          eintritt: `${startJahr}-01-01`,
          wochenstunden: 40,
          email: "clara.leitung@example.invalid",
          angelegtAm: ALT_ISO,
          zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
        },
        {
          id: "p-ma",
          vorname: "Lukas",
          nachname: "Pflege",
          rolle: "mitarbeiter",
          bereich: "e-1",
          status: "aktiv",
          personalnummer: "PNR-200",
          eintritt: `${startJahr}-01-01`,
          wochenstunden: 40,
          email: "lukas.pflege@example.invalid",
          angelegtAm: ALT_ISO,
          zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
        },
      ]
      : [],
    erfassung: {},
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

describe("W-OP-71 Echtserver-Abnahme Rest A: 02.03, 02.04, 03.03, 04.04, 05.02", () => {
  let workDir;
  let datenDir;
  let zustandDir;
  let pfeffer;
  let admin;
  let proc = null;
  let logs = [];
  let basis;
  let konten;
  let tMa;
  let accounts;

  async function mitTempUmgebung(fn) {
    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    const altZ = process.env.CENTRIC_ZUSTAND;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    process.env.CENTRIC_ZUSTAND = zustandDir;
    try {
      return await fn();
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = altP;
      if (altZ === undefined) delete process.env.CENTRIC_ZUSTAND;
      else process.env.CENTRIC_ZUSTAND = altZ;
    }
  }

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "centric-p1-rest-a-"));
    datenDir = path.join(workDir, "data");
    zustandDir = path.join(workDir, "zustand");
    const statikDir = path.join(workDir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-rest-a</title>", "utf8");

    pfeffer = randomBytes(32).toString("base64");
    admin = randomBytes(24).toString("hex");

    const mandant = baueSynthetischenMandanten(MANDANT_ID, "Synthetischer Abnahmebetrieb Rest A", {
      preisversion: PREISVERSION_2027,
      mitPersonen: true,
    });
    const mandantAlt = baueSynthetischenMandanten(MANDANT_ALT_ID, "Synthetischer Altvertrag Rest A", {
      preisversion: PREISVERSION_1219,
      mitPersonen: false,
    });
    const mandantFremd = baueSynthetischenMandanten("m-p1-fremd", "Fremdbetrieb Rest A", {
      preisversion: PREISVERSION_2027,
      mitPersonen: false,
    });

    // Getrennte Betreiberkonten mit eigenem TOTP-Geheimnis (FENSTER = 1: je 2FA-Konto 1 frischer Schreibschritt pro 30s-Takt).
    konten = {
      leitung: { code: zufallscode(), rolle: "leitung", person: "p-leit", mandantId: MANDANT_ID, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      ma: { code: zufallscode(), rolle: "mitarbeiter", person: "p-ma", mandantId: MANDANT_ID, schluessel: "", token: "" },
      betreiber1: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber2: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber3: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber4: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber5: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
    };

    accounts = {
      aktiv: { email: "konto.aktiv@example.invalid", id: "" },
      unbestaetigt: { email: "konto.unbestaetigt@example.invalid", id: "" },
      gesperrt: { email: "konto.gesperrt@example.invalid", id: "" },
      ohneBetrieb: { email: "konto.ohnebetrieb@example.invalid", id: "" },
      mitBetrieb: { email: "konto.mitbetrieb@example.invalid", id: "" },
    };

    await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      const { passwortAblegen } = await import("../server/lib/passwoerter.mjs");
      const { accountAnlegen, mitgliedschaftAnlegen } = await import("../server/lib/accounts.mjs");

      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, RAUM, { version: BESTAND_VERSION, mandanten: [mandant, mandantAlt] }, { durch: "W-OP-71 Seed" });
      await bestandSchreiben(store, RAUM_FREMD, { version: BESTAND_VERSION, mandanten: [mandantFremd] }, { durch: "W-OP-71 Seed Fremd" });

      for (const k of Object.values(konten)) {
        k.schluessel = ablageSchluessel(k.code);
        await kontoSchreiben(store, k.schluessel, {
          name: `QA ${k.rolle} ${k.person || "betreiber"}`,
          bestand: RAUM,
          rolle: k.rolle,
          person: k.person,
          betrieb: 0,
          mandantId: k.mandantId,
          demo: false,
          angelegt: `${GESTERN}T06:00:00.000Z`,
        });
      }

      const passwortHash = await passwortAblegen(PASSWORT_OK);
      const aAktiv = await accountAnlegen(store, {
        email: accounts.aktiv.email,
        status: "aktiv",
        passwort: passwortHash,
        emailVerifiziertAm: ALT_ISO,
      });
      if (!aAktiv.ok) throw new Error(`Seed account aktiv fehlgeschlagen: ${aAktiv.grund}`);
      accounts.aktiv.id = aAktiv.account.id;

      const aUnbest = await accountAnlegen(store, {
        email: accounts.unbestaetigt.email,
        status: "eingeladen",
        passwort: passwortHash,
        emailVerifiziertAm: null,
      });
      if (!aUnbest.ok) throw new Error(`Seed account unbestaetigt fehlgeschlagen: ${aUnbest.grund}`);
      accounts.unbestaetigt.id = aUnbest.account.id;

      const aGesp = await accountAnlegen(store, {
        email: accounts.gesperrt.email,
        status: "gesperrt",
        passwort: passwortHash,
        emailVerifiziertAm: ALT_ISO,
      });
      if (!aGesp.ok) throw new Error(`Seed account gesperrt fehlgeschlagen: ${aGesp.grund}`);
      accounts.gesperrt.id = aGesp.account.id;

      const aOhne = await accountAnlegen(store, {
        email: accounts.ohneBetrieb.email,
        status: "aktiv",
        passwort: passwortHash,
        emailVerifiziertAm: ALT_ISO,
      });
      if (!aOhne.ok) throw new Error(`Seed account ohneBetrieb fehlgeschlagen: ${aOhne.grund}`);
      accounts.ohneBetrieb.id = aOhne.account.id;

      const aMit = await accountAnlegen(store, {
        email: accounts.mitBetrieb.email,
        status: "aktiv",
        passwort: passwortHash,
        emailVerifiziertAm: ALT_ISO,
      });
      if (!aMit.ok) throw new Error(`Seed account mitBetrieb fehlgeschlagen: ${aMit.grund}`);
      accounts.mitBetrieb.id = aMit.account.id;

      const m = await mitgliedschaftAnlegen(store, {
        accountId: accounts.mitBetrieb.id,
        raum: RAUM,
        betrieb: 0,
        mandantId: MANDANT_ID,
        person: "p-ma",
        rolle: "mitarbeiter",
        status: "aktiv",
      });
      if (!m.ok) throw new Error(`Seed mitgliedschaft fehlgeschlagen: ${m.grund}`);

      // Synthetischer beendeter Einrichtungsvorgang (> 30 Tage alt) zur Prüfung des LOESCHWIRKUNG_FREIGEGEBEN=false-Schutzes.
      await store.setJSON("einrichtungszugriff:index", [EZ_ALT_ID]);
      await store.setJSON(`einrichtungszugriff:${EZ_ALT_ID}`, {
        id: EZ_ALT_ID,
        raum: RAUM,
        mandantId: MANDANT_ID,
        status: "widerrufen",
        zugriffAktiv: false,
        beendetAm: ALT_ISO,
        personalEntwurf: [{ vorname: "Test", nachname: "Alt" }],
      });
    });

    const port = await freierPort();
    basis = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: statikDir,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BASIS: basis,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_TESTRAUM_MAIL: "nein",
      // Trotz gesetztem ENV-Schalter bleibt das Code-Gate FREIGEGEBENER_STAND=null fail-closed.
      CENTRIC_PUBLIC_REGISTRATION: "true",
      CENTRIC_VERTRAGSDATEN: "true",
      CENTRIC_REGELREGISTER_SCHREIBEN: "true",
    };

    logs = [];
    proc = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    proc.stdout.on("data", (d) => logs.push(String(d)));
    proc.stderr.on("data", (d) => logs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i++) {
      try { gesund = (await fetch(`${basis}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(150);
    }
    if (!gesund) {
      throw new Error(`server.mjs startet nicht auf ${basis}. Logs:\n${logs.join("").slice(-1500)}`);
    }

    await richte2FAEinUndMeldeAn(basis, konten.leitung);
    tMa = await anmelden(basis, konten.ma.code);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber1);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber2);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber3);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber4);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber5);
  }, 60000);

  afterAll(async () => {
    if (proc && proc.exitCode === null) {
      const p = proc;
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* weg */ }
          res();
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(); });
      });
    }
    proc = null;
    if (workDir) {
      try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
    }
  });

  it("1. 02.03 Konto-Anmeldung E-Mail/Passwort (Z3): Login, 401 fail-closed, Cookie-Sitzung & Logout", async () => {
    // Unauthentifiziert & fremde Herkunft / falsche Methode fail-closed
    expect((await api(basis, "/api/account/sitzung")).status).toBe(401);
    expect((await api(basis, "/api/account/anmelden", { methode: "GET" })).status).toBe(405);
    expect((await api(basis, "/api/account/anmelden", {
      methode: "POST",
      origin: "https://fremd.example.invalid",
      body: { email: accounts.aktiv.email, passwort: PASSWORT_OK },
    })).status).toBe(403);
    expect((await api(basis, "/api/account/anmelden", {
      methode: "POST",
      origin: null,
      body: { email: accounts.aktiv.email, passwort: PASSWORT_OK },
    })).status).toBe(403);

    // Falsches Passwort, unbekannte Adresse, unbestätigtes & gesperrtes Konto -> einheitliche 401-Absage
    const falsch = await kontoAnmeldenCookie(basis, accounts.aktiv.email, PASSWORT_FALSCH);
    const unbekannt = await kontoAnmeldenCookie(basis, "gibt.es.nicht@example.invalid", PASSWORT_OK);
    const unbest = await kontoAnmeldenCookie(basis, accounts.unbestaetigt.email, PASSWORT_OK);
    const gesperrt = await kontoAnmeldenCookie(basis, accounts.gesperrt.email, PASSWORT_OK);
    for (const r of [falsch, unbekannt, unbest, gesperrt]) {
      expect(r.status).toBe(401);
      expect(r.data.ok).toBe(false);
      expect(r.data.fehler).toBe("zugangsdaten");
      expect(r.keks).toBe("");
    }
    expect(falsch.data.hinweis).toBe(unbekannt.data.hinweis);
    expect(falsch.data.hinweis).toBe(unbest.data.hinweis);
    expect(falsch.data.hinweis).toBe(gesperrt.data.hinweis);

    // Gültiger Login (mit Groß-/Kleinschreibung und Randleerzeichen bei der E-Mail)
    const login = await kontoAnmeldenCookie(basis, `  ${accounts.aktiv.email.toUpperCase()}  `, PASSWORT_OK);
    expect(login.status, login.text).toBe(200);
    expect(login.data).toEqual({ ok: true, angemeldet: true });
    expect(login.data.token).toBeUndefined();

    const setCookie = login.headers.get("set-cookie") || "";
    expect(setCookie).toContain(`${COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
    expect(setCookie.toLowerCase()).not.toContain("domain=");
    expect(login.keks).toBeTruthy();
    expect(login.keks.length).toBeGreaterThanOrEqual(32);

    // Sitzungsprüfung gibt nur Identitätsauskunft, keine Rechte/Kennungen
    const sitzung = await api(basis, "/api/account/sitzung", { cookie: login.keks });
    expect(sitzung.status, sitzung.text).toBe(200);
    expect(sitzung.data.ok).toBe(true);
    expect(sitzung.data.angemeldet).toBe(true);
    expect(sitzung.data.email).toBe(accounts.aktiv.email);
    expect(typeof sitzung.data.bis).toBe("number");
    expect(sitzung.data.id).toBeUndefined();
    expect(sitzung.data.epoche).toBeUndefined();
    expect(sitzung.data.rolle).toBeUndefined();
    expect(sitzung.data.mandantId).toBeUndefined();

    // Account-Cookie allein öffnet keinen Bestand (strikte Trennung Identität vs. Arbeitssitzung)
    expect((await api(basis, "/api/bestand", { cookie: login.keks })).status).toBe(401);

    // Logout widerruft Sitzung serverseitig und löscht Cookie
    const logout = await api(basis, "/api/account/abmelden", { methode: "POST", cookie: login.keks });
    expect(logout.status, logout.text).toBe(200);
    expect(logout.data).toEqual({ ok: true, angemeldet: false });
    expect(logout.headers.get("set-cookie") || "").toContain("Max-Age=0");

    // Wiederverwendung des alten Cookies -> fail-closed 401
    expect((await api(basis, "/api/account/sitzung", { cookie: login.keks })).status).toBe(401);
  }, 60000);

  it("2. 02.04 Öffentliche Selbstregistrierung (Z4): fail-closed solange FREIGEGEBENER_STAND null ist", async () => {
    // pruefungen/rechte.mjs (setupFiles) setzt unter vitest "R3-test"; hier gezielt gegen den realen Produktivwert null prüfen.
    expect(FREIGEGEBENER_STAND).toBeNull();
    const altStand = freigegebenerStand();
    standFuerPruefungen(FREIGEGEBENER_STAND);
    try {
      expect(freigegebenerStand()).toBeNull();
      expect(einwilligungPruefen({ stand: "R1-test", texte: ["agb", "datenschutz"] })).toEqual({
        ok: false,
        grund: "geschlossen",
      });
    } finally {
      standFuerPruefungen(altStand);
    }

    // Auch bei CENTRIC_PUBLIC_REGISTRATION=true bleiben alle Registrierungsendpunkte 404 (Code-Gate).
    const probeMail = "selbstreg.gesperrt@example.invalid";
    const angebot = await api(basis, "/api/registrierung/angebot");
    expect(angebot.status).toBe(404);
    expect(angebot.data.fehler).toBe("nicht-verfuegbar");

    const start = await api(basis, "/api/registrierung", {
      methode: "POST",
      body: {
        email: probeMail,
        vorname: "Test",
        nachname: "Gesperrt",
        betriebsname: "Gesperrter Betrieb",
        einwilligung: { stand: "R1-test", texte: ["agb", "datenschutz"] },
      },
    });
    expect(start.status).toBe(404);
    expect(start.data.fehler).toBe("nicht-verfuegbar");

    const verif = await api(basis, "/api/registrierung/verifizieren", {
      methode: "POST",
      body: { token: "ungueltiges-token" },
    });
    expect(verif.status).toBe(404);
    expect(verif.data.fehler).toBe("nicht-verfuegbar");

    const pw = await api(basis, "/api/registrierung/passwort", {
      methode: "POST",
      body: { fortsetzung: "ungueltig", passwort: PASSWORT_OK },
    });
    expect(pw.status).toBe(404);
    expect(pw.data.fehler).toBe("nicht-verfuegbar");

    const testbetrieb = await api(basis, "/api/account/testbetrieb", { methode: "POST", body: {} });
    expect(testbetrieb.status).toBe(404);
    expect(testbetrieb.data.fehler).toBe("nicht-verfuegbar");

    // Verifizieren, dass kein Konto in der Ablage entstanden ist
    const angelegt = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { accountLesenPerMail } = await import("../server/lib/accounts.mjs");
      return accountLesenPerMail(getStore({ name: "centric", consistency: "strong" }), probeMail);
    });
    expect(angelegt).toBeNull();
  }, 60000);

  it("3. 03.03 Konto ohne Betrieb & Betriebsauswahl: leere Liste, Fremdbetrieb/Unauth fail-closed & Arbeitssitzung", async () => {
    // Unauthentifiziert fail-closed
    expect((await api(basis, "/api/account/mitgliedschaften")).status).toBe(401);
    expect((await api(basis, "/api/account/betrieb", { methode: "POST", body: { raum: RAUM } })).status).toBe(401);
    expect((await api(basis, "/api/account/testbetrieb", { methode: "POST", body: {} })).status).toBe(404);

    // Konto ohne Betrieb
    const loginOhne = await kontoAnmeldenCookie(basis, accounts.ohneBetrieb.email);
    expect(loginOhne.status, loginOhne.text).toBe(200);
    expect(loginOhne.keks).toBeTruthy();

    const leer = await api(basis, "/api/account/mitgliedschaften", { cookie: loginOhne.keks });
    expect(leer.status, leer.text).toBe(200);
    expect(leer.data).toEqual({ ok: true, mitgliedschaften: [] });

    expect((await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { raum: "   " },
    })).status).toBe(400);

    const ohneZugang = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { raum: RAUM },
    });
    const ohneFremd = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { raum: RAUM_FREMD },
    });
    const ohneNichtDa = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { raum: "nicht-vorhanden-wop71" },
    });
    const ohneDemo = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { raum: "demo-testraum" },
    });
    for (const r of [ohneZugang, ohneFremd, ohneNichtDa, ohneDemo]) {
      expect(r.status).toBe(403);
      expect(r.data.fehler).toBe("kein-zugang");
    }
    expect(ohneZugang.data.hinweis).toBe(ohneNichtDa.data.hinweis);

    // Testbetrieb-Anlage bleibt bei geschlossenem FREIGEGEBENER_STAND auch angemeldet fail-closed 404
    const tb = await api(basis, "/api/account/testbetrieb", {
      methode: "POST",
      cookie: loginOhne.keks,
      body: { branche: "pflege" },
    });
    expect(tb.status).toBe(404);
    expect(tb.data.fehler).toBe("nicht-verfuegbar");

    // Konto mit aktiver Mitgliedschaft in RAUM (nicht in RAUM_FREMD)
    const loginMit = await kontoAnmeldenCookie(basis, accounts.mitBetrieb.email);
    expect(loginMit.status, loginMit.text).toBe(200);
    expect(loginMit.keks).toBeTruthy();

    const liste = await api(basis, "/api/account/mitgliedschaften", { cookie: loginMit.keks });
    expect(liste.status, liste.text).toBe(200);
    expect(liste.data.mitgliedschaften).toEqual([
      { raum: RAUM, name: "Synthetischer Abnahmebetrieb Rest A" },
    ]);
    expect(liste.data.mitgliedschaften[0].rolle).toBeUndefined();
    expect(liste.data.mitgliedschaften[0].person).toBeUndefined();
    expect(liste.data.mitgliedschaften[0].mandantId).toBeUndefined();

    // Fremder Betrieb -> fail-closed 403
    const fremdWahl = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginMit.keks,
      body: { raum: RAUM_FREMD },
    });
    expect(fremdWahl.status).toBe(403);
    expect(fremdWahl.data.fehler).toBe("kein-zugang");

    // Eigener Betrieb mit untergeschobenen Rolle/Person-Feldern -> Server nutzt ausschließlich gespeicherte Mitgliedschaft
    const wahl = await api(basis, "/api/account/betrieb", {
      methode: "POST",
      cookie: loginMit.keks,
      body: { raum: RAUM, rolle: "betreiber", person: "p-leit" },
    });
    expect(wahl.status, wahl.text).toBe(200);
    expect(wahl.data).toMatchObject({
      ok: true,
      raum: RAUM,
      rolle: "mitarbeiter",
      person: "p-ma",
      betrieb: 0,
    });
    expect(typeof wahl.data.token).toBe("string");

    // Arbeitssitzung öffnet eigenen Bestand, aber keine Betreiberrouten
    expect((await api(basis, "/api/bestand", { token: wahl.data.token })).status).toBe(200);
    expect((await api(basis, "/api/vertraege", { token: wahl.data.token })).status).toBe(403);

    // Account-Logout entzieht Account-Sitzung und die daran gebundene Arbeitssitzung
    expect((await api(basis, "/api/account/abmelden", { methode: "POST", cookie: loginMit.keks })).status).toBe(200);
    expect((await api(basis, "/api/account/sitzung", { cookie: loginMit.keks })).status).toBe(401);
    expect((await api(basis, "/api/bestand", { token: wahl.data.token })).status).toBe(401);
  }, 60000);

  it("4. 04.04 Datenraum löschen & Vertragsstatusverwaltung: 2FA-Betreiber, LOESCHWIRKUNG_FREIGEGEBEN=false & Nicht-Betreiber 403", async () => {
    // LOESCHWIRKUNG_FREIGEGEBEN bleibt geschlossen: Regelregister & Aufbewahrungslauf löschen nichts
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    const aufb = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const erg = await einrichtungsAufbewahrungPruefen(store, { ms: Date.now(), fristTage: 30 });
      const nochDa = await store.get(`einrichtungszugriff:${EZ_ALT_ID}`, { type: "json" });
      return { erg, nochDa };
    });
    expect(aufb.erg.modus).toBe("vorschau");
    expect(aufb.erg.loeschwirkungFreigegeben).toBe(false);
    expect(aufb.erg.geloescht).toBe(0);
    expect(aufb.erg.kandidaten).toContain(EZ_ALT_ID);
    expect(aufb.nochDa).toBeTruthy();

    // Unauthentifiziert & Nicht-Betreiber fail-closed
    expect((await api(basis, "/api/vertraege")).status).toBe(401);
    expect((await api(basis, "/api/regelregister")).status).toBe(401);
    expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM_FREMD}`)).status).toBe(403);
    expect((await api(basis, "/api/raum-loeschen", { methode: "POST", body: { bestand: RAUM_FREMD } })).status).toBe(403);

    for (const [label, tok] of [["leitung", konten.leitung.token], ["mitarbeiter", tMa]]) {
      expect((await api(basis, "/api/vertraege", { token: tok })).status, label).toBe(403);
      expect((await api(basis, "/api/vertrag-aendern", {
        methode: "POST",
        token: tok,
        body: { aktion: "anlegen", raum: RAUM, mandantId: MANDANT_ID },
      })).status, label).toBe(403);
      expect((await api(basis, "/api/regelregister", { token: tok })).status, label).toBe(403);
      expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM_FREMD}`, { token: tok })).status, label).toBe(403);
      expect((await api(basis, "/api/raum-loeschen", {
        methode: "POST",
        token: tok,
        body: { bestand: RAUM_FREMD, bestaetigung: `KUNDENRAUM ${RAUM_FREMD}` },
      })).status, label).toBe(403);
    }

    // Live-Regelregister weist LOESCHWIRKUNG_FREIGEGEBEN=false aus
    const reg = await api(basis, "/api/regelregister", { token: konten.betreiber1.token });
    expect(reg.status, reg.text).toBe(200);
    expect(reg.data.loeschwirkung).toEqual({ freigegeben: false });

    // Vertragsstatus-Roundtrip mit echtem 2FA-Betreiber
    const falschTotp = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { aktion: "anlegen", raum: RAUM, mandantId: MANDANT_ID, zweifaktor: "000000" },
    });
    expect(falschTotp.status).toBe(401);

    const angelegt = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { aktion: "anlegen", raum: RAUM, mandantId: MANDANT_ID, zweifaktor: naechsterTotp(konten.betreiber1) },
    });
    expect(angelegt.status, angelegt.text).toBe(200);
    expect(angelegt.data.ok).toBe(true);
    expect(angelegt.data.vertrag.status).toBe("testbetrieb");
    expect(angelegt.data.folge.loeschung).toBe(false);
    expect(angelegt.data.abrechnung.ok).toBe(false);
    expect(existsSync(path.join(zustandDir, VERTRAG_ANKER_DATEI))).toBe(true);
    // Live-Tagesdatum aus dem Servereintrag (Europe/Berlin), damit ein Überlauf über 00:00 CET zwischen Laden und Testlauf nicht 422 DATUM auslöst.
    const vertragTag = angelegt.data.vertrag.historie.at(-1).am;

    // Doppeltes Anlegen & unerlaubter Übergang fail-closed (ohne TOTP-Verbrauch)
    const doppelt = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber2.token,
      body: { aktion: "anlegen", raum: RAUM, mandantId: MANDANT_ID, zweifaktor: "000000" },
    });
    expect(doppelt.status).toBe(409);
    expect(doppelt.data.code).toBe("VERTRAG_VORHANDEN");

    const unerlaubt = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber2.token,
      body: {
        aktion: "wechseln",
        raum: RAUM,
        mandantId: MANDANT_ID,
        nach: "abgeschlossen",
        am: vertragTag,
        vermerk: "Unerlaubter Direktwechsel im Test",
        zweifaktor: "000000",
      },
    });
    expect(unerlaubt.status).toBe(409);
    expect(unerlaubt.data.code).toBe("UEBERGANG");

    // testbetrieb -> aktiv
    const aktiv = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber2.token,
      body: {
        aktion: "wechseln",
        raum: RAUM,
        mandantId: MANDANT_ID,
        nach: "aktiv",
        am: vertragTag,
        vertragsbeginn: vertragTag,
        vermerk: "Vertragsaktivierung im Abnahmetest",
        zweifaktor: naechsterTotp(konten.betreiber2),
      },
    });
    expect(aktiv.status, aktiv.text).toBe(200);
    expect(aktiv.data.vertrag.status).toBe("aktiv");
    expect(aktiv.data.abrechnung.ok).toBe(true);

    // aktiv -> gekuendigt
    const gekuendigt = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber3.token,
      body: {
        aktion: "wechseln",
        raum: RAUM,
        mandantId: MANDANT_ID,
        nach: "gekuendigt",
        am: vertragTag,
        vertragsendeAm: vertragTag,
        vermerk: "Kuendigung zum Stichtag im Test",
        zweifaktor: naechsterTotp(konten.betreiber3),
      },
    });
    expect(gekuendigt.status, gekuendigt.text).toBe(200);
    expect(gekuendigt.data.vertrag.status).toBe("gekuendigt");
    expect(gekuendigt.data.folge.loeschung).toBe(false);

    // gekuendigt -> vertragsende (löst KEINE Löschung aus!)
    const ende = await api(basis, "/api/vertrag-aendern", {
      methode: "POST",
      token: konten.betreiber4.token,
      body: {
        aktion: "wechseln",
        raum: RAUM,
        mandantId: MANDANT_ID,
        nach: "vertragsende",
        am: vertragTag,
        vermerk: "Vertragsende dokumentiert ohne Loeschung",
        zweifaktor: naechsterTotp(konten.betreiber4),
      },
    });
    expect(ende.status, ende.text).toBe(200);
    expect(ende.data.vertrag.status).toBe("vertragsende");
    expect(ende.data.folge.loeschung).toBe(false);

    // Übersicht & Einzelansicht zeigen vollständige Hashkette; Datenraum besteht weiterhin
    const listeV = await api(basis, "/api/vertraege", { token: konten.betreiber1.token });
    expect(listeV.status, listeV.text).toBe(200);
    expect(listeV.data.unlesbar).toBe(0);
    expect(listeV.data.folge.loeschung).toBe(false);
    expect(listeV.data.vertraege).toContainEqual({ raum: RAUM, mandantId: MANDANT_ID, status: "vertragsende" });

    const einzelV = await api(basis, `/api/vertraege?raum=${RAUM}&mandantId=${MANDANT_ID}`, { token: konten.betreiber1.token });
    expect(einzelV.status, einzelV.text).toBe(200);
    expect(einzelV.data.vertrag.historie).toHaveLength(4);
    expect(einzelV.data.folge.loeschung).toBe(false);
    expect((await api(basis, "/api/bestand", { token: konten.betreiber1.token })).status).toBe(200);

    // Datenraum löschen: Eigener Raum gesperrt, Wegwerf-Raum über Vorschau + Kundenraum-Bestätigung
    expect((await api(basis, `/api/raum-loeschen-vorschau?bestand=${RAUM}`, { token: konten.betreiber1.token })).status).toBe(400);

    const wegwerf = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { vorlage: "leer", neu: true, name: "Wegwerfraum W-OP-71", branche: "pflege" },
    });
    expect(wegwerf.status, wegwerf.text).toBe(200);
    const wegwerfRaum = wegwerf.data.bestand;

    const vorschau = await api(basis, `/api/raum-loeschen-vorschau?bestand=${wegwerfRaum}`, { token: konten.betreiber1.token });
    expect(vorschau.status, vorschau.text).toBe(200);
    expect(vorschau.data.echterKundenraum).toBe(true);
    expect(vorschau.data.bestaetigung).toBe(`KUNDENRAUM ${wegwerfRaum}`);
    expect(vorschau.data.stand).toMatch(/^[0-9a-f]{64}$/);

    const ohneVorschau = await api(basis, "/api/raum-loeschen", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { bestand: wegwerfRaum, bestaetigung: `KUNDENRAUM ${wegwerfRaum}` },
    });
    expect(ohneVorschau.status).toBe(409);
    expect(ohneVorschau.data.code).toBe("vorschau_noetig");

    const falscheBest = await api(basis, "/api/raum-loeschen", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { bestand: wegwerfRaum, bestaetigung: wegwerfRaum, vorschau: vorschau.data.stand },
    });
    expect(falscheBest.status).toBe(400);

    const veraltet = await api(basis, "/api/raum-loeschen", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { bestand: wegwerfRaum, bestaetigung: `KUNDENRAUM ${wegwerfRaum}`, vorschau: "0".repeat(64) },
    });
    expect(veraltet.status).toBe(409);
    expect(veraltet.data.code).toBe("vorschau_veraltet");

    const geloescht = await api(basis, "/api/raum-loeschen", {
      methode: "POST",
      token: konten.betreiber1.token,
      body: { bestand: wegwerfRaum, bestaetigung: vorschau.data.bestaetigung, vorschau: vorschau.data.stand },
    });
    expect(geloescht.status, geloescht.text).toBe(200);
    expect(geloescht.data).toMatchObject({ ok: true, raum: wegwerfRaum });

    const nachher = await api(basis, `/api/raum-loeschen-vorschau?bestand=${wegwerfRaum}`, { token: konten.betreiber1.token });
    expect(nachher.status).toBe(200);
    expect(nachher.data.umfang.betriebe).toBe(0);
  }, 60000);

  it("5. 05.02 Kunden-Preisgestaltung, Selbstbuchung & Vertragsannahme: geschlossene Gates, Override-Roundtrip & Versionserhalt", async () => {
    // Geschlossene Code-Gates bleiben auch bei CENTRIC_VERTRAGSDATEN=true fail-closed 404
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect((await api(basis, "/api/selbstbuchung", { token: konten.leitung.token })).status).toBe(404);
    expect((await api(basis, "/api/selbstbuchung", {
      methode: "POST",
      token: konten.leitung.token,
      body: { bereich: "tarif", zu: "pro", gesamtpreis: 249, zugestimmt: true },
    })).status).toBe(404);
    expect((await api(basis, "/api/vertragsunterlagen", { token: konten.leitung.token })).status).toBe(404);
    expect((await api(basis, "/api/vertragsunterlagen", {
      methode: "POST",
      token: konten.leitung.token,
      body: { art: "annahme" },
    })).status).toBe(404);

    // Öffentlicher Snapshot & Betreiber-Übersicht melden buchungAktiv=false
    const snap = await api(basis, "/api/preisverwaltung/snapshot");
    expect(snap.status, snap.text).toBe(200);
    expect(snap.data.buchungAktiv).toBe(false);
    expect(snap.data.snapshot.buchungAktiv).toBe(false);

    expect((await api(basis, "/api/preisverwaltung/uebersicht")).status).toBe(401);
    expect((await api(basis, "/api/preisverwaltung/uebersicht", { token: konten.leitung.token })).status).toBe(403);
    expect((await api(basis, "/api/preisverwaltung/uebersicht", { token: tMa })).status).toBe(403);

    const uebersicht = await api(basis, "/api/preisverwaltung/uebersicht", { token: konten.betreiber5.token });
    expect(uebersicht.status, uebersicht.text).toBe(200);
    expect(uebersicht.data.buchungAktiv).toBe(false);
    expect(uebersicht.data.rechtssperren).toMatchObject({
      selbstbuchung: false,
      zahlungsabwicklung: false,
      prioritySupportAktiv: false,
    });
    expect(uebersicht.data.zielVersion2027).toBe(PREISVERSION_2027);
    expect(uebersicht.data.aktiveCodeVersion).toBe(AKTUELLE_PREISVERSION);

    // Betreiber-preisgestaltung-Roundtrip über PUT/GET /api/bestand
    const gelesen = await api(basis, "/api/bestand", { token: konten.betreiber5.token });
    expect(gelesen.status, gelesen.text).toBe(200);

    const kaputtKopie = structuredClone(gelesen.data.bestand);
    const idxMain = kaputtKopie.mandanten.findIndex((m) => m.id === MANDANT_ID);
    kaputtKopie.mandanten[idxMain].preisgestaltung = { jahresvorauszahlung: { ab: "kein-datum" } };
    const abgelehnt = await api(basis, "/api/bestand", {
      methode: "PUT",
      token: konten.betreiber5.token,
      body: { bestand: kaputtKopie, etag: gelesen.data.etag, durch: "W-OP-71 Ungueltig" },
    });
    expect(abgelehnt.status).toBe(400);
    expect(abgelehnt.data.code).toBe("PREISGESTALTUNG_UNGUELTIG");

    const okKopie = structuredClone(gelesen.data.bestand);
    okKopie.mandanten[idxMain].preisgestaltung = { jahresvorauszahlung: { ab: STICHTAG } };
    const gespeichert = await api(basis, "/api/bestand", {
      methode: "PUT",
      token: konten.betreiber5.token,
      body: { bestand: okKopie, etag: gelesen.data.etag, durch: "W-OP-71 Preisgestaltung" },
    });
    expect(gespeichert.status, gespeichert.text).toBe(200);

    const nachBestand = await api(basis, "/api/bestand", { token: konten.betreiber5.token });
    expect(nachBestand.status, nachBestand.text).toBe(200);
    const mainNach = nachBestand.data.bestand.mandanten.find((m) => m.id === MANDANT_ID);
    const altNach = nachBestand.data.bestand.mandanten.find((m) => m.id === MANDANT_ALT_ID);
    expect(mainNach.preisgestaltung).toMatchObject({ jahresvorauszahlung: { ab: STICHTAG } });
    expect(mainNach.preisversion).toBe(PREISVERSION_2027);
    expect(altNach.preisversion).toBe(PREISVERSION_1219);

    // Kunden-Override-Roundtrip (2FA-Betreiber; Leitung nur eigener Mandant lesend)
    expect((await api(basis, "/api/preisverwaltung/overrides", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        raum: RAUM,
        mandantId: MANDANT_ALT_ID,
        override: { grundpreis: 149, maxMitarbeiter: 120, begruendung: "Unberechtigt" },
      },
    })).status).toBe(403);

    const ohneBegr = await api(basis, "/api/preisverwaltung/overrides", {
      methode: "POST",
      token: konten.betreiber5.token,
      body: {
        raum: RAUM,
        mandantId: MANDANT_ALT_ID,
        override: { grundpreis: 149 },
      },
    });
    expect(ohneBegr.status).toBe(422);
    expect(ohneBegr.data.code).toBe("BEGRUENDUNG_PFLICHT");

    const ovSave = await api(basis, "/api/preisverwaltung/overrides", {
      methode: "POST",
      token: konten.betreiber5.token,
      body: {
        raum: RAUM,
        mandantId: MANDANT_ALT_ID,
        override: { grundpreis: 149, maxMitarbeiter: 120, begruendung: "Bestandsschutz Altvertrag W-OP-71" },
        zweifaktor: naechsterTotp(konten.betreiber5),
      },
    });
    expect(ovSave.status, ovSave.text).toBe(200);
    expect(ovSave.data.ok).toBe(true);
    expect(ovSave.data.vertrag.aktuell).toMatchObject({ grundpreis: 149, maxMitarbeiter: 120 });

    const ovBetr = await api(basis, `/api/preisverwaltung/overrides?raum=${RAUM}&mandantId=${MANDANT_ALT_ID}`, {
      token: konten.betreiber5.token,
    });
    expect(ovBetr.status, ovBetr.text).toBe(200);
    expect(ovBetr.data.vertrag.aktuell).toMatchObject({ grundpreis: 149, maxMitarbeiter: 120 });

    // Leitung darf fremden Mandanten nicht lesen, eigenen schon
    expect((await api(basis, `/api/preisverwaltung/overrides?raum=${RAUM}&mandantId=${MANDANT_ALT_ID}`, {
      token: konten.leitung.token,
    })).status).toBe(403);
    expect((await api(basis, `/api/preisverwaltung/overrides?raum=${RAUM}&mandantId=${MANDANT_ID}`, {
      token: konten.leitung.token,
    })).status).toBe(200);

    // Neuer Raum startet unter PREISVERSION_2027, Altvertrag behält PREISVERSION_1219
    const neuRaum = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.betreiber5.token,
      body: { vorlage: "leer", neu: true, name: "Neukunde Preisversion 2027", branche: "pflege" },
    });
    expect(neuRaum.status, neuRaum.text).toBe(200);
    const neuRaumBestand = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandLesen } = await import("../server/lib/bestand.mjs");
      return bestandLesen(getStore({ name: "centric", consistency: "strong" }), neuRaum.data.bestand);
    });
    expect(neuRaumBestand.bestand.mandanten[0].preisversion).toBe(AKTUELLE_PREISVERSION);

    // Auswirkungsübersicht & Trockenlauf verändern keinen Altvertrag und sind idempotent
    const ausw = await api(basis, "/api/preisverwaltung/versionen/auswirkung", {
      methode: "POST",
      token: konten.betreiber5.token,
      body: { versionId: PREISVERSION_2027 },
    });
    expect(ausw.status, ausw.text).toBe(200);

    const lauf1 = migrationTrockenlauf(nachBestand.data.bestand, { zielVersion: PREISVERSION_2027, heute: STICHTAG });
    const lauf2 = migrationTrockenlauf(nachBestand.data.bestand, { zielVersion: PREISVERSION_2027, heute: STICHTAG });
    expect(lauf1.idempotent).toBe(true);
    expect(lauf1.bestandHash).toBe(lauf2.bestandHash);
    expect(lauf1.aenderungen).toEqual([]);
    expect(lauf1.altvertraegeUnveraendert).toContainEqual({
      mandantId: MANDANT_ALT_ID,
      tarif: "basis",
      preisversion: PREISVERSION_1219,
      unveraendert: true,
    });
    expect(lauf1.rechtsverlustRisiken.some((r) =>
      r.mandantId === MANDANT_ALT_ID
      && r.alteGrenze === 100
      && r.neueGrenze === 50
      && r.bestandsschutzErforderlich === true
      && r.rechteVerloren === false)).toBe(true);

    const finalBestand = await api(basis, "/api/bestand", { token: konten.betreiber5.token });
    expect(finalBestand.status, finalBestand.text).toBe(200);
    expect(finalBestand.data.bestand.mandanten.find((m) => m.id === MANDANT_ALT_ID).preisversion).toBe(PREISVERSION_1219);
    expect(finalBestand.data.bestand.mandanten.find((m) => m.id === MANDANT_ID).preisversion).toBe(PREISVERSION_2027);
  }, 60000);
});
