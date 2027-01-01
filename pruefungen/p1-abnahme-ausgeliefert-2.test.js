// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (TOTP-Zeitschritte, Mailbestaetigungs-Frist, Nachweis-Zeitpunkte und Server-Start-Polling)
/* ==========================================================================
   W-OP-68 — Echtserver-Abnahmesuite für die 6 verbleibenden PRODUKTIV_AUSGELIEFERT-Funktionen:
     1. 03.01 Bestätigung der E-Mail-Adresse (Z19)
     2. 04.01 Betreiberkonsole Mandanten & Neuanlage (Z15)
     3. 05.04 Verwalterschlüssel, Umgebungsbericht & Betriebslage (Z12/Z13/B9/B10)
     4. 08.04 Einzelrecht Lohnfreigabe & Identitätsklärung (S7/R9)
     5. 20.03 Rechenkern-Gegenrechnung, Leitstand-Hinweise & Einsatzauswertung
     6. 22.02 Verfügbarkeit & Einsatz-Nachweise

   Startet einen echten `server.mjs`-Prozess (0 Mocks!) gegen einen isolierten
   Temp-Store mit ausschließlich synthetischen Testdaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";
import { hotp, base32Dekodieren, schrittZu, verschluesseln } from "../server/lib/zweifaktor.mjs";
import { rollenZweifaktorId } from "../server/lib/betreiber-zweifaktor.mjs";
import { bestaetigtSchluessel, codeSchluessel } from "../server/lib/mailbestaetigung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-p1-ausgeliefert-2";
const MANDANT_ID = "m-p1-ausg-2";
const BUNDESLAND = "HE";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
const VORGESTERN = addDays(STICHTAG, -2);
const MORGEN = addDays(STICHTAG, 1);
const MONAT_GESTERN = GESTERN.slice(0, 7);
const ALT_ISO = new Date(JETZT_INIT.getTime() - 60 * 86400_000).toISOString();
const HEUTE_ISO = JETZT_INIT.toISOString();
const ANKER = montagDerWoche(JETZT_INIT);
const D_ALTPLAN = addDays(STICHTAG, 3);
const D_ALTPLAN_DE = `${D_ALTPLAN.slice(8, 10)}.${D_ALTPLAN.slice(5, 7)}.${D_ALTPLAN.slice(0, 4)}`;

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
  return `10.92.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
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

function baueSynthetischenMandanten() {
  const startJahr = Number(STICHTAG.slice(0, 4)) - 2;
  return {
    id: MANDANT_ID,
    name: "Synthetischer Abnahmebetrieb II",
    tarif: "pro",
    branche: "pflege",
    bundesland: BUNDESLAND,
    aktiv: true,
    anker: ANKER,
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    einstellungen: {
      zeitzone: "Europe/Berlin",
      wochenbeginn: "montag",
      ruhezeitStunden: 11,
      urlaubsanspruch: 30,
      ...einsatzOptInEinstellungen({ von: "p-leit" }),
    },
    module: { klinik: { aktiv: false }, pflege: { aktiv: true } },
    standorte: [
      { id: "st-1", name: "Hauptstandort", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200 },
    ],
    einheiten: [
      {
        id: "e-1",
        name: "Station Sued",
        typ: "pflege",
        aktiv: true,
        standortId: "st-1",
        versatz: 0,
        mitglieder: ["p-leit", "p-zweit", "p-plan-alt", "p-plan-jung", "p-ma", "p-ohne-mail"],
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
    personen: [
      {
        id: "p-leit",
        vorname: "Erika",
        nachname: "Leitung",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        personalnummer: "PNR-100",
        eintritt: `${startJahr}-01-01`,
        wochenstunden: 40,
        email: "erika.leitung@example.invalid",
        angelegtAm: ALT_ISO,
        zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
      },
      // Zweitidentität derselben Person (gleiche normalisierte Personalnummer wie p-leit)
      {
        id: "p-zweit",
        vorname: "Erika",
        nachname: "Zweitkonto",
        rolle: "planer",
        bereich: "ALLE",
        status: "aktiv",
        personalnummer: " pnr-100 ",
        eintritt: `${startJahr}-01-01`,
        wochenstunden: 40,
        email: "erika.zweit@example.invalid",
        angelegtAm: ALT_ISO,
        zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
      },
      // Berechtigte Planungskraft (>= 30 Tage angelegt, Zugang & 2FA >= 30 Tage alt)
      {
        id: "p-plan-alt",
        vorname: "Petra",
        nachname: "Planung",
        rolle: "planer",
        bereich: "ALLE",
        status: "aktiv",
        personalnummer: "PNR-200",
        eintritt: `${startJahr}-01-01`,
        wochenstunden: 40,
        email: "petra.planung@example.invalid",
        angelegtAm: ALT_ISO,
        zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
      },
      // Zu junge Planungskraft (< 30 Tage angelegt)
      {
        id: "p-plan-jung",
        vorname: "Jonas",
        nachname: "Neuplanung",
        rolle: "planer",
        bereich: "ALLE",
        status: "aktiv",
        personalnummer: "PNR-201",
        eintritt: STICHTAG,
        wochenstunden: 40,
        email: "jonas.neu@example.invalid",
        angelegtAm: HEUTE_ISO,
        zugehoerigkeit: [{ ab: STICHTAG, einheitId: "e-1" }],
      },
      {
        id: "p-ma",
        vorname: "Max",
        nachname: "Pfleger",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        personalnummer: "PNR-300",
        eintritt: `${startJahr}-01-01`,
        wochenstunden: 40,
        email: "max.abnahme@example.invalid",
        angelegtAm: ALT_ISO,
        zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
      },
      {
        id: "p-ohne-mail",
        vorname: "Ohne",
        nachname: "Adresse",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        personalnummer: "PNR-301",
        eintritt: `${startJahr}-01-01`,
        wochenstunden: 40,
        email: null,
        angelegtAm: ALT_ISO,
        zugehoerigkeit: [{ ab: `${startJahr}-01-01`, einheitId: "e-1" }],
      },
    ],
    erfassung: {
      [`p-ma|${GESTERN}`]: { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true },
    },
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [],
  };
}

describe("W-OP-68 Echtserver-Abnahme: 6 verbleibende PRODUKTIV_AUSGELIEFERT-Funktionen", () => {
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
  let tOhneMail;
  let tPlaner;
  let lohnfreigabeKennung = "";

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
    workDir = mkdtempSync(path.join(tmpdir(), "centric-p1-abnahme-2-"));
    datenDir = path.join(workDir, "data");
    zustandDir = path.join(workDir, "zustand");
    const statikDir = path.join(workDir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-abnahme-2</title>", "utf8");

    pfeffer = randomBytes(32).toString("base64");
    admin = randomBytes(24).toString("hex");
    const mandant = baueSynthetischenMandanten();

    konten = {
      leitung: { code: zufallscode(), rolle: "leitung", person: "p-leit", mandantId: MANDANT_ID, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      planerAlt: { code: zufallscode(), rolle: "planer", person: "p-plan-alt", mandantId: MANDANT_ID, schluessel: "", token: "" },
      ma: { code: zufallscode(), rolle: "mitarbeiter", person: "p-ma", mandantId: MANDANT_ID, schluessel: "", token: "" },
      ohneMail: { code: zufallscode(), rolle: "mitarbeiter", person: "p-ohne-mail", mandantId: MANDANT_ID, schluessel: "", token: "" },
    };

    await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");

      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, RAUM, { version: BESTAND_VERSION, mandanten: [mandant] }, { durch: "W-OP-68 Seed" });

      for (const [key, k] of Object.entries(konten)) {
        k.schluessel = ablageSchluessel(k.code);
        await kontoSchreiben(store, k.schluessel, {
          name: `QA ${k.rolle} ${k.person || "betreiber"}`,
          bestand: RAUM,
          rolle: k.rolle,
          person: k.person,
          betrieb: 0,
          mandantId: k.mandantId,
          demo: false,
          angelegt: key === "planerAlt" ? ALT_ISO : `${GESTERN}T06:00:00.000Z`,
        });
      }

      // Für p-plan-alt (08.04): Zweiter Faktor seit >= 30 Tagen aktiv, damit personHatAltenZugang() erfüllt ist.
      const fid = rollenZweifaktorId(konten.planerAlt.schluessel);
      await store.setJSON(`zweifaktor:${fid}`, {
        stand: "aktiv",
        geheimnis: verschluesseln(Buffer.from(`qa-secret-${fid.slice(0, 12)}`), fid),
        generation: 1,
        aktiviert: ALT_ISO,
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
      CENTRIC_MAILBESTAETIGUNG: "angebot",
      CENTRIC_LOHN_FREIGABE_PERSON: "true",
      CENTRIC_LEITSTAND_HINWEISE: "true",
      CENTRIC_EINSATZ_AUSWERTUNG: "true",
      CENTRIC_ALTPLAN_VORSCHAU: "true",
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
    await richte2FAEinUndMeldeAn(basis, konten.betreiber);
    tMa = await anmelden(basis, konten.ma.code);
    tOhneMail = await anmelden(basis, konten.ohneMail.code);

    // Für planerAlt liegt der 2FA-Blob direkt mit Dummy-Geheimnis vor — Anmeldung mit gültigem TOTP wird in 20.03 per echtem Login nachgeholt.
    // Deshalb erstellen wir für 20.03 eine frische Planer-Sitzung über ein separates Konto ohne vorab hinterlegtes Dummy-Geheimnis.
    const planerLogin = zufallscode();
    await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");
      await kontoSchreiben(getStore({ name: "centric", consistency: "strong" }), ablageSchluessel(planerLogin), {
        name: "QA planer jung",
        bestand: RAUM,
        rolle: "planer",
        person: "p-plan-jung",
        betrieb: 0,
        mandantId: MANDANT_ID,
        demo: false,
        angelegt: `${GESTERN}T06:00:00.000Z`,
      });
    });
    tPlaner = await anmelden(basis, planerLogin);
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

  it("1. 03.01 Bestätigung der E-Mail-Adresse (Z19): Token-Lebenszyklus, Cooldown, Fail-Closed & Auth-Guard", async () => {
    // Unangemeldet: fail-closed 401 auf allen drei Endpunkten
    expect((await api(basis, "/zustellung/mailbestaetigung")).status).toBe(401);
    expect((await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", body: {} })).status).toBe(401);
    expect((await api(basis, "/zustellung/mailbestaetigung/bestaetigen", { methode: "POST", body: { code: "ABCD-EFGH-JKLM" } })).status).toBe(401);

    // Betreiber ohne Personenbezug -> 400
    expect((await api(basis, "/zustellung/mailbestaetigung", { token: konten.betreiber.token })).status).toBe(400);
    expect((await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: konten.betreiber.token, body: {} })).status).toBe(400);

    // Person ohne E-Mail-Adresse -> adresse: false, anfordern 400 (keineAdresse)
    const standOhne = await api(basis, "/zustellung/mailbestaetigung", { token: tOhneMail });
    expect(standOhne.status, standOhne.text).toBe(200);
    expect(standOhne.data).toMatchObject({ modus: "angebot", adresse: false, bestaetigt: false, ausstehend: false });
    const anfOhne = await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: tOhneMail, body: {} });
    expect(anfOhne.status).toBe(400);
    expect(anfOhne.data.grund).toBe("keineAdresse");

    // Anfangsstand Mitarbeiter (unbestätigt) und Leitung (inkl. Betriebsquote)
    const standMa = await api(basis, "/zustellung/mailbestaetigung", { token: tMa });
    expect(standMa.status, standMa.text).toBe(200);
    expect(standMa.data).toMatchObject({ modus: "angebot", adresse: true, bestaetigt: false, ausstehend: false });
    expect(standMa.data.quote).toBeUndefined();

    const standLeitung = await api(basis, "/zustellung/mailbestaetigung", { token: konten.leitung.token });
    expect(standLeitung.status, standLeitung.text).toBe(200);
    expect(standLeitung.data.quote.mitAdresse).toBeGreaterThanOrEqual(5);
    expect(standLeitung.data.quote.unbestaetigt).toBe(standLeitung.data.quote.mitAdresse);

    // Code anfordern (Trockenlauf ohne Mailserver): 200, niemals Klartext-Code in Antwort
    const anf = await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: tMa, body: {} });
    expect(anf.status, anf.text).toBe(200);
    expect(anf.data).toEqual({ ok: true });

    // Cooldown: sofortige zweite Anforderung -> 429 (warten)
    const anfCooldown = await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: tMa, body: {} });
    expect(anfCooldown.status).toBe(429);
    expect(anfCooldown.data.grund).toBe("warten");

    // Prüfen, dass ein gehashter Code in der Ablage liegt (kein Klartext)
    const ck = codeSchluessel(RAUM, MANDANT_ID, "p-ma");
    const bk = bestaetigtSchluessel(RAUM, MANDANT_ID, "p-ma");
    const gespeicherterCode = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return getStore({ name: "centric", consistency: "strong" }).get(ck, { type: "json" });
    });
    expect(gespeicherterCode).toBeTruthy();
    expect(gespeicherterCode.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(gespeicherterCode.fehlversuche).toBe(0);
    expect(Date.parse(gespeicherterCode.ablauf)).toBeGreaterThan(Date.now());

    // Ungültiges Token -> 400 & Fehlversuch wird gezählt
    const falsch = await api(basis, "/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      token: tMa,
      body: { code: "ZZZZ-ZZZZ-ZZZZ" },
    });
    expect(falsch.status).toBe(400);
    const nachFehl = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return getStore({ name: "centric", consistency: "strong" }).get(ck, { type: "json" });
    });
    expect(nachFehl.fehlversuche).toBe(1);

    // Ohne SMTP/Resend liefert der Trockenlauf keinen Klartext-Code.
    // Wir ersetzen deshalb im isolierten Temp-Store nur den Hash des serverseitig erzeugten Eintrags durch den Hash eines bekannten Testcodes
    // (alle übrigen Serverfelder wie adresse/ablauf/angefordert bleiben unverändert).
    const testCode = "ABCDEFGHJKLM";
    const testCodeAnzeige = "ABCD-EFGH-JKLM";
    const testHash = createHmac("sha256", pfeffer).update(`mailbest|${RAUM}|${MANDANT_ID}|p-ma|${testCode}`).digest("hex");
    await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      await getStore({ name: "centric", consistency: "strong" }).setJSON(ck, { ...nachFehl, hash: testHash, hashArt: "hmac-v1" });
    });

    // Stand zeigt jetzt ausstehend: true
    const standAusstehend = await api(basis, "/zustellung/mailbestaetigung", { token: tMa });
    expect(standAusstehend.status).toBe(200);
    expect(standAusstehend.data).toMatchObject({ adresse: true, bestaetigt: false, ausstehend: true });

    // Code ist an die Person gebunden: Leitung kann den Code von p-ma nicht einlösen
    const fremdEinloesen = await api(basis, "/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      token: konten.leitung.token,
      body: { code: testCodeAnzeige },
    });
    expect(fremdEinloesen.status).toBe(400);

    // Korrektes Einlösen durch p-ma -> 200
    const ok = await api(basis, "/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      token: tMa,
      body: { code: testCodeAnzeige },
    });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.data).toEqual({ ok: true });

    // Wiederverwendung desselben Codes -> fail-closed 400; Code-Eintrag gelöscht, Bestätigung gesetzt
    const replay = await api(basis, "/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      token: tMa,
      body: { code: testCodeAnzeige },
    });
    expect(replay.status).toBe(400);

    const standBestaetigt = await api(basis, "/zustellung/mailbestaetigung", { token: tMa });
    expect(standBestaetigt.status).toBe(200);
    expect(standBestaetigt.data).toMatchObject({ modus: "angebot", adresse: true, bestaetigt: true, ausstehend: false });

    // Erneute Anforderung bei bereits bestätigter Adresse -> 409 (bestaetigt)
    const nochmal = await api(basis, "/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: tMa, body: {} });
    expect(nochmal.status).toBe(409);
    expect(nochmal.data.grund).toBe("bestaetigt");

    const { codeRest, bestEintrag } = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      return {
        codeRest: await store.get(ck, { type: "json" }),
        bestEintrag: await store.get(bk, { type: "json" }),
      };
    });
    expect(codeRest).toBeNull();
    expect(bestEintrag).toBeTruthy();
    expect(typeof bestEintrag.am).toBe("string");
    expect(JSON.stringify(bestEintrag)).not.toContain("max.abnahme@example.invalid");
  }, 60000);

  it("2. 04.01 Betreiberkonsole Mandanten & Neuanlage (Z15): 2FA-Betreiber, bestand-anlegen, GET/PUT bestand & 403", async () => {
    // Nicht-Betreiber-Rollen sind fail-closed ausgesperrt (403)
    const leitAnlage = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.leitung.token,
      body: { vorlage: "leer", neu: true, name: "Nicht erlaubt", branche: "pflege" },
    });
    expect(leitAnlage.status).toBe(403);
    const maAnlage = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: tMa,
      body: { vorlage: "leer", neu: true, name: "Nicht erlaubt MA", branche: "pflege" },
    });
    expect(maAnlage.status).toBe(403);

    // Ungültige / doppelte Raumanlagen fail-closed
    const konflikt = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.betreiber.token,
      body: { bestand: RAUM, vorlage: "leer", name: "Schon da", branche: "pflege" },
    });
    expect(konflikt.status).toBe(409);
    const widerspruch = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.betreiber.token,
      body: { neu: true, bestand: "r-doppelt-test", vorlage: "leer", name: "Doppelt", branche: "pflege" },
    });
    expect(widerspruch.status).toBe(400);

    // Echte Mandanten-Neuanlage mit zufälliger technischer Kennung durch 2FA-Betreiber
    const neu = await api(basis, "/api/bestand-anlegen", {
      methode: "POST",
      token: konten.betreiber.token,
      body: { vorlage: "leer", neu: true, name: "Neuer Abnahmebetrieb W-OP-68", branche: "pflege" },
    });
    expect(neu.status, neu.text).toBe(200);
    expect(neu.data.ok).toBe(true);
    expect(neu.data.bestand).toMatch(/^r-/);
    expect(neu.data.vorlage).toBe("leer");
    expect(Array.isArray(neu.data.mandanten)).toBe(true);
    expect(neu.data.mandanten.length).toBe(1);

    // GET /api/bestand und PUT /api/bestand als 2FA-Betreiber (Mandant bearbeiten)
    const gelesen = await api(basis, "/api/bestand", { token: konten.betreiber.token });
    expect(gelesen.status, gelesen.text).toBe(200);
    const kopie = structuredClone(gelesen.data.bestand);
    const idx = kopie.mandanten.findIndex((m) => m.id === MANDANT_ID);
    expect(idx).toBeGreaterThanOrEqual(0);
    const bearbeiteterName = "Synthetischer Abnahmebetrieb II (bearbeitet)";
    kopie.mandanten[idx].name = bearbeiteterName;

    const gespeichert = await api(basis, "/api/bestand", {
      methode: "PUT",
      token: konten.betreiber.token,
      body: { bestand: kopie, etag: gelesen.data.etag, durch: "W-OP-68 Betreiber" },
    });
    expect(gespeichert.status, gespeichert.text).toBe(200);

    const nachher = await api(basis, "/api/bestand", { token: konten.betreiber.token });
    expect(nachher.status, nachher.text).toBe(200);
    expect(nachher.data.bestand.mandanten.find((m) => m.id === MANDANT_ID).name).toBe(bearbeiteterName);
  }, 60000);

  it("3. 05.04 Verwalterschlüssel, Umgebungsbericht & Betriebslage (Z12/Z13/B9/B10): CRUD, Audit-Spur & Schwärzung", async () => {
    // Falscher Verwaltungsschlüssel -> 401
    expect((await api(basis, "/einrichten/verwalter", { token: "falscher-schluessel" })).status).toBe(401);

    // Liste vor Anlage
    const listeVor = await api(basis, "/einrichten/verwalter", { token: admin });
    expect(listeVor.status, listeVor.text).toBe(200);
    expect(Array.isArray(listeVor.data.verwalter)).toBe(true);

    // Zu kurzer Name -> 400
    const kurz = await api(basis, "/einrichten/verwalter", {
      methode: "POST",
      token: admin,
      body: { neuerName: "A" },
    });
    expect(kurz.status).toBe(400);

    // Benanntes Verwalterkonto anlegen
    const angelegt = await api(basis, "/einrichten/verwalter", {
      methode: "POST",
      token: admin,
      body: { neuerName: "Pruef Verwalter W-OP-68", tage: 30 },
    });
    expect(angelegt.status, angelegt.text).toBe(200);
    expect(angelegt.data.ok).toBe(true);
    expect(typeof angelegt.data.schluessel).toBe("string");
    expect(angelegt.data.kennung).toMatch(/^[0-9a-f]{8,}$/i);

    // Neuer benannter Schlüssel darf Umgebungsbericht lesen (nur Booleans, niemals Geheimwerte!)
    const umgebung = await api(basis, "/einrichten/umgebung", { token: angelegt.data.schluessel });
    expect(umgebung.status, umgebung.text).toBe(200);
    expect(umgebung.data.umgebung.pfeffer).toBe(true);
    expect(umgebung.data.umgebung.ursprungsschluessel).toBe(true);
    expect(Array.isArray(umgebung.data.warnungen)).toBe(true);
    expect(typeof umgebung.data.inOrdnung).toBe("boolean");
    expect(umgebung.text).not.toContain(pfeffer);
    expect(umgebung.text).not.toContain(admin);
    expect(umgebung.text).not.toContain(angelegt.data.schluessel);

    // Selbstsperre des eigenen Verwalterschlüssels ist blockiert (400)
    const selbstSperre = await api(basis, "/einrichten/verwalter", {
      methode: "DELETE",
      token: angelegt.data.schluessel,
      body: { kennung: angelegt.data.kennung },
    });
    expect(selbstSperre.status).toBe(400);

    // Admin sperrt den benannten Verwalterschlüssel -> sofort widerrufen (401)
    const gesperrt = await api(basis, "/einrichten/verwalter", {
      methode: "DELETE",
      token: admin,
      body: { kennung: angelegt.data.kennung },
    });
    expect(gesperrt.status, gesperrt.text).toBe(200);
    expect(gesperrt.data.ok).toBe(true);
    expect(gesperrt.data.gesperrt).toBe(1);
    expect((await api(basis, "/einrichten/umgebung", { token: angelegt.data.schluessel })).status).toBe(401);

    // Synthetische Audit-Zeile mit PII/Tag/Uhrzeit/Schutzhinweis sowie eine „lesen“-Zeile in den Spur-Store legen
    const utcTag = new Date().toISOString().slice(0, 10);
    const piiZeile = {
      zeit: new Date().toISOString(),
      art: "schreiben",
      kennung: "k-abnahme-redaktion",
      ausgang: "erfolg",
      person: "p-geheim-person-wop68",
      tag: GESTERN,
      zusatz: `stempeln start ${GESTERN} 07:42 MUTTERSCHUTZ p-geheim|${GESTERN}`,
    };
    const { rohSpur, geschwaerzt } = await mitTempUmgebung(async () => {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { spurLesen, spurFuerBetreiber } = await import("../server/lib/schutz.mjs");
      const spurStore = getStore({ name: "centric-spur" });
      await spurStore.setJSON(`${utcTag}/schreiben/abnahme-redaktion`, piiZeile);
      await spurStore.setJSON(`${utcTag}/lesen/abnahme-lesen`, {
        zeit: new Date().toISOString(),
        art: "lesen",
        kennung: "k-abnahme-lesen",
        ausgang: "erfolg",
        zusatz: "verdeckt-lesen-marker-wop68",
      });
      return { rohSpur: await spurLesen(2), geschwaerzt: spurFuerBetreiber(piiZeile) };
    });

    expect(rohSpur.some((z) => z.art === "verwalter" && z.ausgang === "angelegt")).toBe(true);
    expect(rohSpur.some((z) => z.art === "verwalter" && z.ausgang === "gesperrt")).toBe(true);
    expect(rohSpur.some((z) => z.art === "zustellen" && z.ausgang === "mailbestaetigung-bestaetigt")).toBe(true);
    expect(rohSpur.some((z) => z.person === "p-geheim-person-wop68")).toBe(true);
    // W170 / F18: „lesen“ darf nie in spurLesen() auftauchen
    expect(rohSpur.some((z) => z.zusatz === "verdeckt-lesen-marker-wop68")).toBe(false);

    expect(geschwaerzt.person).toBeUndefined();
    expect(geschwaerzt.tag).toBeUndefined();
    expect(geschwaerzt.zusatz).not.toContain(GESTERN);
    expect(geschwaerzt.zusatz).not.toContain("07:42");
    expect(geschwaerzt.zusatz).not.toContain("MUTTERSCHUTZ");
    expect(geschwaerzt.zusatz).not.toContain("p-geheim|");
    expect(geschwaerzt.zusatz).toContain("Schutzhinweis");

    // GET /lage: Auth-Guard (401/403) und echte Betreiber-Lage mit geschwärzter Spur
    expect((await api(basis, "/lage")).status).toBe(401);
    expect((await api(basis, "/lage", { token: konten.leitung.token })).status).toBe(403);
    expect((await api(basis, "/lage", { token: tMa })).status).toBe(403);

    const lage = await api(basis, "/lage?tage=2", { token: konten.betreiber.token });
    expect(lage.status, lage.text).toBe(200);
    expect(Array.isArray(lage.data.letzte)).toBe(true);
    expect(Array.isArray(lage.data.lohnfreigabe)).toBe(true);
    expect(lage.data.letzte.some((z) => z.art === "verwalter" && z.ausgang === "angelegt")).toBe(true);
    expect(lage.data.letzte.some((z) => z.art === "verwalter" && z.ausgang === "gesperrt")).toBe(true);
    expect(lage.data.letzte.some((z) => z.kennung === "k-abnahme-redaktion")).toBe(true);

    expect(lage.text).not.toContain("p-geheim-person-wop68");
    expect(lage.text).not.toContain("MUTTERSCHUTZ");
    expect(lage.text).not.toContain("p-geheim|");
    expect(lage.text).not.toContain("07:42");
    expect(lage.text).not.toContain("verdeckt-lesen-marker-wop68");
    expect(lage.text).not.toContain(pfeffer);
    expect(lage.text).not.toContain(admin);
    expect(lage.text).not.toContain(angelegt.data.schluessel);
    const redaktionsZeile = lage.data.letzte.find((z) => z.kennung === "k-abnahme-redaktion");
    expect(redaktionsZeile.person).toBeUndefined();
    expect(redaktionsZeile.tag).toBeUndefined();
    expect(redaktionsZeile.zusatz).not.toContain(GESTERN);
    expect(redaktionsZeile.zusatz).toContain("Schutzhinweis");
  }, 60000);

  it("4. 08.04 Einzelrecht Lohnfreigabe & Identitätsklärung (S7/R9): Selbstfreigabe-/Zweitidentitäts-Sperre, Warteliste & Freigabeansicht", async () => {
    // Unberechtigte Rollen -> 403
    expect((await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: tMa,
      body: { personId: "p-plan-alt", erteilen: true },
    })).status).toBe(403);
    expect((await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: tPlaner,
      body: { personId: "p-plan-alt", erteilen: true },
    })).status).toBe(403);
    expect((await api(basis, "/api/lohnfreigabe-wartend", { token: konten.leitung.token })).status).toBe(403);
    expect((await api(basis, "/api/identitaetsklaerungen", { token: konten.leitung.token })).status).toBe(403);

    // Selbstfreigabe-Sperre (Leitung an sich selbst) -> 409 EINZELRECHT_ZIEL
    const selbst = await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { personId: "p-leit", erteilen: true },
    });
    expect(selbst.status, selbst.text).toBe(409);
    expect(selbst.data.code).toBe("EINZELRECHT_ZIEL");

    // Zweitidentitäts-Sperre (gleiche normalisierte Personalnummer wie p-leit) -> 409 EINZELRECHT_ZIEL
    const zweit = await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { personId: "p-zweit", erteilen: true },
    });
    expect(zweit.status, zweit.text).toBe(409);
    expect(zweit.data.code).toBe("EINZELRECHT_ZIEL");

    // Zu junge Planungskraft (< 30 Tage angelegt) -> 409 EINZELRECHT_ZU_FRUEH
    const jung = await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { personId: "p-plan-jung", erteilen: true },
    });
    expect(jung.status, jung.text).toBe(409);
    expect(jung.data.code).toBe("EINZELRECHT_ZU_FRUEH");

    // Berechtigte Planungskraft (>= 30 Tage angelegt + Zugang/2FA >= 30 Tage) -> 200, wartet auf Betreiberfreigabe (nur 1 Leitung)
    const erteilt = await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { personId: "p-plan-alt", erteilen: true },
    });
    expect(erteilt.status, erteilt.text).toBe(200);
    expect(erteilt.data.ok).toBe(true);
    expect(erteilt.data.ereignis.aktion).toBe("erteilt");
    expect(erteilt.data.ereignis.betreiberFreigabe).toBe("ausstehend");
    expect(erteilt.data.ereignis.kennung).toMatch(/^lf-[0-9a-f]{24}$/);
    lohnfreigabeKennung = erteilt.data.ereignis.kennung;

    // GET /api/lohnfreigabe-wartend: Betreiber sieht Kennung, aber KEINEN Namen und KEINE Personenkennung
    const wartend = await api(basis, "/api/lohnfreigabe-wartend", { token: konten.betreiber.token });
    expect(wartend.status, wartend.text).toBe(200);
    const eintrag = wartend.data.vergaben.find((v) => v.kennung === lohnfreigabeKennung);
    expect(eintrag).toMatchObject({ mandantId: MANDANT_ID, kennung: lohnfreigabeKennung, stand: "wartet" });
    expect(wartend.text).not.toContain("Petra");
    expect(wartend.text).not.toContain("p-plan-alt");

    // POST /api/lohnfreigabe-freigabeansicht: ohne Betreiberrolle 403, falscher TOTP 401, frischer TOTP 200
    expect((await api(basis, "/api/lohnfreigabe-freigabeansicht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { mandantId: MANDANT_ID, kennung: lohnfreigabeKennung, zweifaktor: naechsterTotp(konten.leitung) },
    })).status).toBe(403);

    expect((await api(basis, "/api/lohnfreigabe-freigabeansicht", {
      methode: "POST",
      token: konten.betreiber.token,
      body: { mandantId: MANDANT_ID, kennung: lohnfreigabeKennung, zweifaktor: "000000" },
    })).status).toBe(401);

    const ansicht = await api(basis, "/api/lohnfreigabe-freigabeansicht", {
      methode: "POST",
      token: konten.betreiber.token,
      body: { mandantId: MANDANT_ID, kennung: lohnfreigabeKennung, zweifaktor: naechsterTotp(konten.betreiber) },
    });
    expect(ansicht.status, ansicht.text).toBe(200);
    expect(ansicht.data.ok).toBe(true);
    expect(ansicht.data.kennung).toBe(lohnfreigabeKennung);
    expect(ansicht.data.person.name).toBe("Petra Planung");
    expect(Array.isArray(ansicht.data.kontakte)).toBe(true);

    // GET /api/identitaetsklaerungen: Betreiber mit 2FA erhält Liste (keine Klarnamen in der Übersicht)
    const klaer = await api(basis, "/api/identitaetsklaerungen", { token: konten.betreiber.token });
    expect(klaer.status, klaer.text).toBe(200);
    expect(Array.isArray(klaer.data.betriebe)).toBe(true);
    expect(klaer.data.arten).toBeTruthy();

    // Entzug durch Leitung -> 200 und Eintrag verschwindet sofort aus wartend
    const entzug = await api(basis, "/api/lohnfreigabe-recht", {
      methode: "POST",
      token: konten.leitung.token,
      body: { personId: "p-plan-alt", erteilen: false },
    });
    expect(entzug.status, entzug.text).toBe(200);
    expect(entzug.data.ereignis.aktion).toBe("entzogen");

    const wartendNach = await api(basis, "/api/lohnfreigabe-wartend", { token: konten.betreiber.token });
    expect(wartendNach.status).toBe(200);
    expect(wartendNach.data.vergaben.some((v) => v.kennung === lohnfreigabeKennung)).toBe(false);

    // Betriebslage weist Lohnfreigabe-Spur ohne Personenkennung aus
    const lage = await api(basis, "/lage?tage=2", { token: konten.betreiber.token });
    expect(lage.status).toBe(200);
    expect(lage.data.lohnfreigabe.some((z) => z.art === "lohnfreigabe" && z.ausgang === "erfolg")).toBe(true);
    expect(JSON.stringify(lage.data.lohnfreigabe)).not.toContain("p-plan-alt");
  }, 60000);

  it("5. 20.03 Rechenkern-Gegenrechnung, Leitstand-Hinweise & Einsatzauswertung: echte 200-Antworten & Rollen-403", async () => {
    // Leitstand-Hinweise: Leitung darf alle drei Arten, Planung nur fruehwarnungen/abschluss, Mitarbeiter 403
    const fw = await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: konten.leitung.token,
      body: { art: "fruehwarnungen" },
    });
    expect(fw.status, fw.text).toBe(200);
    expect(fw.data.ok).toBe(true);
    expect(fw.data.art).toBe("fruehwarnungen");

    const briefing = await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: konten.leitung.token,
      body: { art: "briefing" },
    });
    expect(briefing.status, briefing.text).toBe(200);
    expect(briefing.data.ok).toBe(true);
    expect(briefing.data.art).toBe("briefing");

    const abschluss = await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: konten.leitung.token,
      body: { art: "abschluss", ym: MONAT_GESTERN },
    });
    expect(abschluss.status, abschluss.text).toBe(200);
    expect(abschluss.data.ok).toBe(true);

    expect((await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: tPlaner,
      body: { art: "fruehwarnungen" },
    })).status).toBe(200);
    expect((await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: tPlaner,
      body: { art: "briefing" },
    })).status).toBe(403);
    expect((await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: tMa,
      body: { art: "fruehwarnungen" },
    })).status).toBe(403);

    // Einsatzauswertung (GET): echte Gegenrechnung aus bestätigter Erfassung (GESTERN 06:00–14:30, 30 Min Pause = 480 Min netto)
    const ea = await api(basis, `/api/einsatzauswertung?person=p-ma&monat=${MONAT_GESTERN}`, { token: konten.leitung.token });
    expect(ea.status, ea.text).toBe(200);
    expect(ea.data.person).toBe("p-ma");
    expect(ea.data.monat).toBe(MONAT_GESTERN);
    const einsatzGestern = ea.data.einsaetze.find((e) => e.tag === GESTERN);
    expect(einsatzGestern).toBeTruthy();
    expect(einsatzGestern.quelle).toBe("erfassung");
    expect(einsatzGestern.bestaetigt).toBe(true);
    expect(einsatzGestern.auswertung.anwesenheitMin).toBe(510);
    expect(einsatzGestern.auswertung.pauseMin).toBe(30);
    expect(einsatzGestern.auswertung.arbeitMin).toBe(480);

    expect((await api(basis, `/api/einsatzauswertung?person=p-ma&monat=ungueltig`, { token: konten.leitung.token })).status).toBe(400);
    expect((await api(basis, `/api/einsatzauswertung?person=unbekannt&monat=${MONAT_GESTERN}`, { token: konten.leitung.token })).status).toBe(404);
    expect((await api(basis, `/api/einsatzauswertung?person=p-ma&monat=${MONAT_GESTERN}`, { token: tMa })).status).toBe(403);
    expect((await api(basis, `/api/einsatzauswertung?person=p-ma&monat=${MONAT_GESTERN}`, { token: tPlaner })).status).toBe(403);

    // Altplan-Vorschau (POST): echte Liste -> 200, nicht erkannte Tabelle ohne Zellinhalt, Rollen-403
    const altplanOk = await api(basis, "/api/altplan-vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        tabelle: [
          ["Personalnummer", "Datum", "Dienst"],
          ["PNR-300", D_ALTPLAN_DE, "F"],
        ],
      },
    });
    expect(altplanOk.status, altplanOk.text).toBe(200);
    expect(altplanOk.data.status).toBe("ok");
    expect(altplanOk.data.aufbau).toBe("liste");
    expect(altplanOk.data.vorschau).toBeTruthy();

    const altplanLeer = await api(basis, "/api/altplan-vorschau", {
      methode: "POST",
      token: konten.leitung.token,
      body: { tabelle: [["GEHEIMZELLE-NICHT-AUSGEBEN"]] },
    });
    expect(altplanLeer.status, altplanLeer.text).toBe(200);
    expect(altplanLeer.data.status).toBe("nicht_erkannt");
    expect(altplanLeer.text).not.toContain("GEHEIMZELLE-NICHT-AUSGEBEN");

    expect((await api(basis, "/api/altplan-vorschau", {
      methode: "POST",
      token: tMa,
      body: { tabelle: [["Personalnummer", "Datum", "Dienst"], ["PNR-300", D_ALTPLAN_DE, "F"]] },
    })).status).toBe(403);
    expect((await api(basis, "/api/altplan-vorschau", {
      methode: "POST",
      token: tPlaner,
      body: { tabelle: [["Personalnummer", "Datum", "Dienst"], ["PNR-300", D_ALTPLAN_DE, "F"]] },
    })).status).toBe(403);
  }, 60000);

  it("6. 22.02 Verfügbarkeit & Einsatz-Nachweise: Roundtrip-Persistenz, Fail-Closed-Validierung & Vier-Augen/Selbstbestätigung", async () => {
    // Fremde Person erfassen -> fail-closed 403
    const fremd = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-plan-alt",
        beginn: `${GESTERN}T06:00`,
        ende: `${GESTERN}T16:00`,
        pauseMin: 30,
        anlass: "notlage",
        begruendung: "Unberechtigte Fremderfassung im Test",
      },
    });
    expect(fremd.status).toBe(403);
    expect(fremd.data.code).toBe("NICHT_BERECHTIGT");

    // Fail-Closed-Validierung: Zukunft, Ende <= Beginn, kurzer Grund, unbekannter Anlass
    const zukunft = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${MORGEN}T06:00`,
        ende: `${MORGEN}T14:00`,
        pauseMin: 30,
        anlass: "notlage",
        begruendung: "Zukuenftiger Einsatz ist nicht beendet",
      },
    });
    expect(zukunft.status).toBe(422);
    expect(zukunft.data.code).toBe("ZEIT");

    const umgedreht = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${GESTERN}T14:00`,
        ende: `${GESTERN}T06:00`,
        pauseMin: 0,
        anlass: "notlage",
        begruendung: "Ende liegt vor Beginn im Testfall",
      },
    });
    expect(umgedreht.status).toBe(422);
    expect(umgedreht.data.code).toBe("ZEIT");

    const kurzGrund = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${GESTERN}T06:00`,
        ende: `${GESTERN}T15:00`,
        pauseMin: 30,
        anlass: "notlage",
        begruendung: "kurz",
      },
    });
    expect(kurzGrund.status).toBe(422);
    expect(kurzGrund.data.code).toBe("BEGRUENDUNG");

    const anlass = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${GESTERN}T06:00`,
        ende: `${GESTERN}T15:00`,
        pauseMin: 30,
        anlass: "unbekannt",
        begruendung: "Ungueltiger Anlass im Testfall",
      },
    });
    expect(anlass.status).toBe(422);
    expect(anlass.data.code).toBe("ANLASS");

    // Gültiger Roundtrip: Mitarbeiter erfasst eigenen beendeten Einsatz
    const erfasstMa = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${GESTERN}T06:00`,
        ende: `${GESTERN}T16:30`,
        pauseMin: 30,
        anlass: "notlage",
        begruendung: "Einsatz wegen Ausfall verlaengert",
      },
    });
    expect(erfasstMa.status, erfasstMa.text).toBe(200);
    expect(erfasstMa.data.ok).toBe(true);
    expect(erfasstMa.data.nachweis.status).toBe("erfasst");
    const maNachweisId = erfasstMa.data.nachweis.id;

    // Überschneidung -> fail-closed 409
    const ueberschneidung = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: {
        aktion: "erfassen",
        person: "p-ma",
        beginn: `${GESTERN}T10:00`,
        ende: `${GESTERN}T17:00`,
        pauseMin: 30,
        anlass: "notlage",
        begruendung: "Doppelter Zeitraum muss scheitern",
      },
    });
    expect(ueberschneidung.status).toBe(409);
    expect(ueberschneidung.data.code).toBe("UEBERSCHNEIDUNG");

    // Mitarbeiter darf nicht entscheiden (403)
    const maEntscheid = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: tMa,
      body: { aktion: "entscheiden", id: maNachweisId, entscheidung: "bestaetigen" },
    });
    expect(maEntscheid.status).toBe(403);

    // GET /api/einsatzauswertung?nachweise=1: Persistenz und unabhängiger Entscheidungsweg für Leitung
    const listeLeit = await api(basis, "/api/einsatzauswertung?nachweise=1", { token: konten.leitung.token });
    expect(listeLeit.status, listeLeit.text).toBe(200);
    const eintragMa = listeLeit.data.nachweise.find((e) => e.id === maNachweisId);
    expect(eintragMa).toMatchObject({ personId: "p-ma", status: "erfasst", weg: "unabhaengig" });

    // Leitung bestätigt den Nachweis von p-ma -> 200; zweite Entscheidung -> 409 ENTSCHIEDEN
    const entschieden = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        aktion: "entscheiden",
        id: maNachweisId,
        entscheidung: "bestaetigen",
        begruendung: "Geprueft und sachlich nachvollzogen",
      },
    });
    expect(entschieden.status, entschieden.text).toBe(200);
    expect(entschieden.data.nachweis.status).toBe("bestaetigt");
    expect(entschieden.data.nachweis.entschiedenVon).toBe("p-leit");

    const doppelt = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: konten.leitung.token,
      body: { aktion: "entscheiden", id: maNachweisId, entscheidung: "ablehnen", begruendung: "Nachtraeglich nicht aenderbar" },
    });
    expect(doppelt.status).toBe(409);
    expect(doppelt.data.code).toBe("ENTSCHIEDEN");

    // Einzige aktive Leitung erfasst eigenen Nachweis: ohne ausdrückliche Erklärung 409, mit Flag & Grund 200
    const erfasstLeit = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        aktion: "erfassen",
        person: "p-leit",
        beginn: `${VORGESTERN}T06:00`,
        ende: `${VORGESTERN}T16:00`,
        pauseMin: 30,
        anlass: "sonstiges",
        begruendung: "Eigener Einsatz der einzigen Leitung",
      },
    });
    expect(erfasstLeit.status, erfasstLeit.text).toBe(200);
    const leitNachweisId = erfasstLeit.data.nachweis.id;

    const ohneFlag = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        aktion: "entscheiden",
        id: leitNachweisId,
        entscheidung: "bestaetigen",
        begruendung: "Ohne Selbstbestaetigungsflag gesperrt",
      },
    });
    expect(ohneFlag.status).toBe(409);
    expect(ohneFlag.data.code).toBe("SELBSTBESTAETIGUNG");

    const mitFlag = await api(basis, "/api/einsatzauswertung", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        aktion: "entscheiden",
        id: leitNachweisId,
        entscheidung: "bestaetigen",
        selbstbestaetigung: true,
        begruendung: "Einzige aktive Leitung bestaetigt dokumentiert",
      },
    });
    expect(mitFlag.status, mitFlag.text).toBe(200);
    expect(mitFlag.data.nachweis.status).toBe("bestaetigt");
    expect(mitFlag.data.nachweis.selbstbestaetigt).toBe(true);

    // Sichtbarkeitstrennung: Mitarbeiter sieht nur eigene Nachweise, nie den der Leitung
    const listeMa = await api(basis, "/api/einsatzauswertung?nachweise=1", { token: tMa });
    expect(listeMa.status).toBe(200);
    expect(listeMa.data.nachweise.some((e) => e.id === maNachweisId && e.status === "bestaetigt")).toBe(true);
    expect(listeMa.data.nachweise.some((e) => e.id === leitNachweisId)).toBe(false);
  }, 60000);
});
