// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (TOTP-Zeitschritte, Support-Freigabe-Fristen und Server-Start-Polling)
/* ==========================================================================
   W-OP-66 — Echtserver-Abnahmesuite für 5 PRODUKTIV_AUSGELIEFERT-Funktionen:
     1. 04.03 Support-Lesezugriff (M22-NEW-S19)
     2. 06.02 Einsatzorte, Ortsmodus & einsatzortAm
     3. 11.01 Arbeitszeitverteilung je Person
     4. 23.03 Leitstand-Frühwarnungen & Bedarfsampel (RB-P217)
     5. 24.03 Urlaubsanspruch, Teilurlaub & SBV-Zusatzurlaub (§§ 3–6 BUrlG, § 208 SGB IX)

   Startet einen echten `server.mjs`-Prozess (0 Mocks!) gegen einen isolierten
   Temp-Store mit ausschließlich synthetischen Testdaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag, montagDerWoche } from "../server/lib/betriebszeit.mjs";
import { addDays, dow, dim_ } from "../src/regelwerk.js";
import { feiertag } from "../server/lib/feiertage.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { referenzOrt, einsatzortAm as leseEinsatzortAm } from "../server/lib/geo.mjs";
import { anspruchVorschlag } from "../server/lib/arbeitszeitverteilung.mjs";
import { sollTag } from "../server/lib/monatssoll.mjs";
import { besetzung, besetzungUrteil, BESETZUNG_URTEIL_TEXT, sollStunden } from "../server/lib/engine/plan.mjs";
import { urlaubsBerechnung } from "../server/lib/urlaubsanspruch.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-p1-ausgeliefert";
const MANDANT_ID = "m-p1-ausg";
const BUNDESLAND = "HE";

const JETZT_INIT = new Date();
const STICHTAG = betriebstag(JETZT_INIT);
const GESTERN = addDays(STICHTAG, -1);
const D_ORT = addDays(STICHTAG, 2);
const D_WARN = addDays(STICHTAG, 4);
const SOLL_MONAT = (() => {
  const [jBasis, mBasis] = STICHTAG.slice(0, 7).split("-").map(Number);
  for (let mOff = 1; mOff <= 12; mOff += 1) {
    const ym = new Date(Date.UTC(jBasis, mBasis - 1 + mOff, 1)).toISOString().slice(0, 7);
    let moSa = 0;
    let moFr = 0;
    for (const d of tageImMonat(ym)) {
      if (feiertag(d, BUNDESLAND)) continue;
      const wt = dow(d);
      if (wt === 0) moSa += 24;
      else if (wt === 5) moSa += 16;
      if (wt >= 0 && wt <= 4) moFr += 8;
    }
    if (moSa !== moFr) return ym;
  }
  throw new Error(`Kein abweichender Soll-Monat ab ${STICHTAG} gefunden.`);
})();
const SOLL_JAHR = Number(SOLL_MONAT.slice(0, 4));
const URLAUB_JAHR = Number(STICHTAG.slice(0, 4)) + 1;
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
  return `10.91.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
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
  return {
    id: MANDANT_ID,
    name: "Synthetischer Abnahmebetrieb",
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
      geoPruefung: true,
      geheimerWebhook: "https://geheim.example.invalid/token",
      interneNotiz: "NICHT FUER SUPPORT",
    },
    module: { klinik: { aktiv: false }, pflege: { aktiv: true } },
    standorte: [
      { id: "st-1", name: "Hauptstandort", bundesland: BUNDESLAND, lat: 50.1109, lon: 8.6821, radius: 200, adresse: "Geheimstraße 1" },
    ],
    einheiten: [
      { id: "e-1", name: "Station Nord", typ: "pflege", aktiv: true, standortId: "st-1", versatz: 0, mitglieder: ["p-leit", "p-leit-neg", "p-ma", "p-azv", "p-sbv-1", "p-sbv-2"] },
    ],
    einsatzorte: [],
    einsatzortAm: {},
    dienstarten: [
      {
        id: "d-std",
        kurz: "F",
        name: "Frühdienst",
        beginn: "06:00",
        ende: "14:00",
        pause: 30,
        aktiv: true,
        ortModus: "standort",
        mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
      },
      // Persistierter Altdienst ohne mindest (RB-P217: wird als „Bedarf nicht festgelegt“ ausgewiesen)
      {
        id: "d-alt-offen",
        kurz: "A",
        name: "Altdienst ohne Bedarf",
        beginn: "07:00",
        ende: "15:00",
        pause: 30,
        aktiv: true,
        ortModus: "standort",
      },
    ],
    schichtmodelle: [{ id: "sm-1", name: "Standard", aktiv: true }],
    qualifikationen: [],
    personen: [
      {
        id: "p-leit",
        vorname: "Erika",
        nachname: "Muster",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        eintritt: `${SOLL_JAHR - 3}-01-01`,
        wochenstunden: 40,
        email: "erika@example.invalid",
        iban: "DE89370400440532013000",
        steuerId: "12345678901",
        lohn: 4200,
        notfallkontakt: "Notfall 123",
        zugehoerigkeit: [{ ab: `${SOLL_JAHR - 3}-01-01`, einheitId: "e-1" }],
      },
      {
        id: "p-leit-neg",
        vorname: "Klara",
        nachname: "Pruef",
        rolle: "leitung",
        bereich: "ALLE",
        status: "aktiv",
        eintritt: `${SOLL_JAHR - 3}-01-01`,
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: `${SOLL_JAHR - 3}-01-01`, einheitId: "e-1" }],
      },
      {
        id: "p-ma",
        vorname: "Max",
        nachname: "Pfleger",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        eintritt: `${SOLL_JAHR - 2}-01-01`,
        wochenstunden: 40,
        krank: true,
        diagnose: "J06.9",
        gehalt: 3100,
        zugehoerigkeit: [{ ab: `${SOLL_JAHR - 2}-01-01`, einheitId: "e-1" }],
      },
      {
        id: "p-azv",
        vorname: "Alex",
        nachname: "Verwaltung",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        imSchichtdienst: false,
        eintritt: `${SOLL_JAHR - 2}-01-01`,
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: `${SOLL_JAHR - 2}-01-01`, einheitId: "e-1" }],
      },
      {
        id: "p-sbv-1",
        vorname: "Sam",
        nachname: "Eintritt",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        imSchichtdienst: false,
        eintritt: `${URLAUB_JAHR}-07-01`,
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: `${URLAUB_JAHR}-07-01`, einheitId: "e-1" }],
      },
      {
        id: "p-sbv-2",
        vorname: "Toni",
        nachname: "Vorurlaub",
        rolle: "mitarbeiter",
        bereich: "e-1",
        status: "aktiv",
        imSchichtdienst: false,
        eintritt: `${URLAUB_JAHR}-08-01`,
        wochenstunden: 24,
        zugehoerigkeit: [{ ab: `${URLAUB_JAHR}-08-01`, einheitId: "e-1" }],
      },
    ],
    krankmeldungen: [{ personId: "p-ma", diagnose: "ICD-10 J06.9", von: GESTERN }],
    abwesenheiten: [],
    abweichungen: {},
    anfragen: [],
    nachrichten: [],
    aenderungen: [],
    protokoll: [
      {
        zeit: `${GESTERN}T09:00:00.000Z`,
        art: "plan_geaendert",
        bereich: "plan",
        text: "Erika Muster hat Krankmeldung J06.9 eingetragen",
        durch: "Erika Muster",
      },
    ],
  };
}

function tageImMonat(ym) {
  const j = Number(ym.slice(0, 4));
  const mo = Number(ym.slice(5, 7));
  const n = dim_(j, mo - 1);
  return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
}

async function bestandLaden(basis, token) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === MANDANT_ID);
  expect(mandant).toBeTruthy();
  return { bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag) {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch: "W-OP-66" },
  });
}

function mitMandant(bestand, mutator) {
  const kopie = structuredClone(bestand);
  const idx = kopie.mandanten.findIndex((m) => m.id === MANDANT_ID);
  kopie.mandanten[idx] = mutator(kopie.mandanten[idx]);
  return kopie;
}

describe("W-OP-66 Echtserver-Abnahme: 5 PRODUKTIV_AUSGELIEFERT-Funktionen", () => {
  let workDir;
  let datenDir;
  let pfeffer;
  let zustandDir;
  let proc = null;
  let logs = [];
  let basis;
  let konten;
  let tMa;

  beforeAll(async () => {
    workDir = mkdtempSync(path.join(tmpdir(), "centric-p1-abnahme-"));
    datenDir = path.join(workDir, "data");
    zustandDir = path.join(workDir, "zustand");
    const statikDir = path.join(workDir, "statik");
    mkdirSync(datenDir, { recursive: true, mode: 0o700 });
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
    mkdirSync(statikDir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-abnahme</title>", "utf8");

    pfeffer = randomBytes(32).toString("base64");
    const admin = randomBytes(24).toString("hex");
    const mandant = baueSynthetischenMandanten();

    konten = {
      leitung: { code: zufallscode(), rolle: "leitung", person: "p-leit", mandantId: MANDANT_ID, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      leitungNeg: { code: zufallscode(), rolle: "leitung", person: "p-leit-neg", mandantId: MANDANT_ID, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      betreiber: { code: zufallscode(), rolle: "betreiber", person: null, mandantId: null, schluessel: "", geheimnis: "", letzterSchritt: -1, token: "" },
      ma: { code: zufallscode(), rolle: "mitarbeiter", person: "p-ma", mandantId: MANDANT_ID, schluessel: "", token: "" },
    };

    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../server/lib/codes.mjs");

      const store = getStore({ name: "centric", consistency: "strong" });
      await bestandSchreiben(store, RAUM, { version: BESTAND_VERSION, mandanten: [mandant] }, { durch: "W-OP-66 Seed" });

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
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = altP;
    }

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
      CENTRIC_LEITSTAND_HINWEISE: "true",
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
    await richte2FAEinUndMeldeAn(basis, konten.leitungNeg);
    await richte2FAEinUndMeldeAn(basis, konten.betreiber);
    tMa = await anmelden(basis, konten.ma.code);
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

  it("1. 04.03 Support-Lesezugriff (M22-NEW-S19): TOTP-Grant, Audit-Spur, Ausschluss sensibler Daten & sofortiger Widerruf", async () => {
    // Gesperrte Bereiche (Gesundheit/Lohn/Bank) werden fail-closed abgewiesen
    const abgelehnt = await api(basis, "/api/support-freigabe", {
      methode: "POST",
      token: konten.leitungNeg.token,
      body: {
        supportfallId: "SUP-P1-NEG",
        berechtigung: konten.betreiber.schluessel,
        zweck: "Prüfung der allgemeinen Schichtstruktur",
        umfang: ["gesundheitsdaten", "lohn", "bank"],
        dauerMinuten: 30,
        zweifaktor: naechsterTotp(konten.leitungNeg),
      },
    });
    expect(abgelehnt.status, abgelehnt.text).toBe(422);
    expect(abgelehnt.data.code).toBe("UMFANG_UNGUELTIG");

    // Gültige zeitbegrenzte Nur-Lesen-Freigabe mit frischem TOTP-Code
    const erstellt = await api(basis, "/api/support-freigabe", {
      methode: "POST",
      token: konten.leitung.token,
      body: {
        supportfallId: "SUP-P1-0403",
        berechtigung: konten.betreiber.schluessel,
        zweck: "Prüfung von Schichtstruktur und Einstellungen",
        umfang: ["konfiguration", "planstruktur", "protokoll_meta"],
        dauerMinuten: 60,
        zweifaktor: naechsterTotp(konten.leitung),
      },
    });
    expect(erstellt.status, erstellt.text).toBe(201);
    const grant = erstellt.data.grant;
    expect(grant.status).toBe("aktiv");
    expect(grant.supportfallId).toBe("SUP-P1-0403");
    expect(grant.umfang).toEqual(["konfiguration", "planstruktur", "protokoll_meta"]);
    expect(grant.ablaufMs - grant.beginnMs).toBe(60 * 60_000);

    // GET /api/support-freigabe liefert aktive Freigabe & Audit-Spur
    const listeAktiv = await api(basis, "/api/support-freigabe", { token: konten.leitung.token });
    expect(listeAktiv.status, listeAktiv.text).toBe(200);
    expect(listeAktiv.data.grants.some((g) => g.id === grant.id && g.status === "aktiv")).toBe(true);
    expect(listeAktiv.data.audit.some((e) => e.ereignis === "erteilt" && e.grantId === grant.id)).toBe(true);

    // Berechtigter Betreiber mit 2FA liest Nur-Lesen-Projektion ohne Gesundheits-/Lohn-/Bank-/Personendaten
    const einsicht = await api(
      basis,
      `/api/support-einsicht?raum=${RAUM}&mandantId=${MANDANT_ID}&grantId=${grant.id}`,
      { token: konten.betreiber.token },
    );
    expect(einsicht.status, einsicht.text).toBe(200);
    expect(einsicht.headers.get("cache-control")).toBe("no-store");
    expect(einsicht.data.daten.nurLesen).toBe(true);
    expect(einsicht.data.daten.konfiguration.einstellungen.zeitzone).toBe("Europe/Berlin");
    expect(einsicht.data.daten.planstruktur.anzahlEinheiten).toBe(1);
    expect(einsicht.data.daten.protokoll_meta.gesamtEintraege).toBe(1);

    const projektionText = JSON.stringify(einsicht.data.daten);
    for (const verboten of [
      "DE89370400440532013000",
      "12345678901",
      "J06.9",
      "Erika",
      "Muster",
      "Max",
      "Pfleger",
      "geheimerWebhook",
      "NICHT FUER SUPPORT",
      "Geheimstraße",
      "Notfall 123",
      "erika@example.invalid",
      "4200",
      "3100",
      "krankmeldungen",
    ]) {
      expect(projektionText, `Verbotenes Feld/Datum geleakt: ${verboten}`).not.toContain(verboten);
    }

    // Schreibmethoden auf /api/support-einsicht bleiben hart gesperrt
    const schreibVersuch = await api(basis, "/api/support-einsicht", {
      methode: "POST",
      token: konten.betreiber.token,
      body: {},
    });
    expect(schreibVersuch.status).toBe(405);

    // Sofortiger Widerruf durch Kunden-Leitung
    const widerruf = await api(basis, "/api/support-freigabe/widerrufen", {
      methode: "POST",
      token: konten.leitung.token,
      body: { grantId: grant.id },
    });
    expect(widerruf.status, widerruf.text).toBe(200);
    expect(widerruf.data.grant.status).toBe("widerrufen");
    expect(widerruf.data.grant.widerrufenAm).toBeTruthy();

    // Nach Widerruf sofortiger Zugriffsausschluss
    const nachWiderruf = await api(
      basis,
      `/api/support-einsicht?raum=${RAUM}&mandantId=${MANDANT_ID}&grantId=${grant.id}`,
      { token: konten.betreiber.token },
    );
    expect(nachWiderruf.status).toBe(403);

    // Vollständige Audit-Spur (erteilt -> zugriff -> widerrufen) in API und append-only Datei
    const listeNach = await api(basis, "/api/support-freigabe", { token: konten.leitung.token });
    expect(listeNach.status).toBe(200);
    const grantAudit = listeNach.data.audit.filter((e) => e.grantId === grant.id).map((e) => e.ereignis);
    expect(grantAudit).toContain("erteilt");
    expect(grantAudit).toContain("zugriff");
    expect(grantAudit).toContain("widerrufen");

    const auditZeilen = readFileSync(path.join(zustandDir, "supportzugriff-audit.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((z) => JSON.parse(z));
    expect(auditZeilen.length).toBeGreaterThanOrEqual(3);
    expect(auditZeilen.some((z) => z.grantId === grant.id && z.ereignis === "widerrufen")).toBe(true);
  }, 60000);

  it("2. 06.02 Einsatzorte, Ortsmodus & einsatzortAm: Roundtrip-Persistenz & Fail-Closed-Ablehnung", async () => {
    const geladen = await bestandLaden(basis, konten.leitung.token);
    const aktualisiert = mitMandant(geladen.bestand, (m) => ({
      ...m,
      einsatzorte: [
        {
          id: "eo-1",
          name: "Objekt Nord",
          art: "objekt",
          lat: 50.1155,
          lon: 8.6842,
          radius: 150,
          koordinatenQuelle: "adresse",
          koordinatenGeprueftAm: STICHTAG,
          aktiv: true,
        },
        {
          id: "eo-inaktiv",
          name: "Objekt Alt",
          art: "kunde",
          lat: 50.12,
          lon: 8.69,
          radius: 100,
          koordinatenQuelle: "manuell",
          aktiv: false,
        },
      ],
      dienstarten: [
        ...m.dienstarten,
        {
          id: "d-eo",
          kurz: "E",
          name: "Einsatzobjekt-Dienst",
          beginn: "08:00",
          ende: "16:00",
          pause: 30,
          aktiv: true,
          ortModus: "einsatzort",
          einsatzortId: "eo-1",
          mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 },
        },
      ],
      einsatzortAm: {
        [`p-ma|${D_ORT}`]: { ortModus: "einsatzort", einsatzortId: "eo-1" },
      },
    }));

    const gespeichert = await bestandSpeichern(basis, konten.leitung.token, aktualisiert, geladen.etag);
    expect(gespeichert.status, gespeichert.text).toBe(200);

    // Roundtrip-Persistenz prüfen
    const nach = await bestandLaden(basis, konten.leitung.token);
    expect(nach.mandant.einsatzorte.map((o) => o.id)).toEqual(["eo-1", "eo-inaktiv"]);
    const dEo = nach.mandant.dienstarten.find((d) => d.id === "d-eo");
    expect(dEo.ortModus).toBe("einsatzort");
    expect(dEo.einsatzortId).toBe("eo-1");
    expect(nach.mandant.einsatzortAm[`p-ma|${D_ORT}`]).toMatchObject({ ortModus: "einsatzort", einsatzortId: "eo-1" });

    // Auflösung: Tages-Override überschreibt Dienstart mit ortModus "standort"
    const pMa = nach.mandant.personen.find((p) => p.id === "p-ma");
    const dStd = nach.mandant.dienstarten.find((d) => d.id === "d-std");
    expect(leseEinsatzortAm(nach.mandant, pMa, D_ORT, "d-std")).toMatchObject({
      quelle: "zuordnung",
      ungueltig: false,
      ortModus: "einsatzort",
      einsatzortId: "eo-1",
    });
    expect(referenzOrt(nach.mandant, pMa, D_ORT, dStd)?.id).toBe("eo-1");

    // Negativproben (fail-closed, 422): unbekannter Einsatzort, inaktiver Einsatzort, Rohkoordinate, Löschen trotz Referenz
    const ungueltigFaelle = [
      ["unbekannte einsatzortId", (m) => ({ ...m, einsatzortAm: { ...m.einsatzortAm, [`p-ma|${addDays(D_ORT, 1)}`]: { ortModus: "einsatzort", einsatzortId: "eo-gibts-nicht" } } })],
      ["inaktiver Einsatzort", (m) => ({ ...m, einsatzortAm: { ...m.einsatzortAm, [`p-ma|${addDays(D_ORT, 1)}`]: { ortModus: "einsatzort", einsatzortId: "eo-inaktiv" } } })],
      ["unzulässige Rohkoordinate in einsatzortAm", (m) => ({ ...m, einsatzortAm: { ...m.einsatzortAm, [`p-ma|${addDays(D_ORT, 1)}`]: { ortModus: "einsatzort", einsatzortId: "eo-1", lat: 50.1 } } })],
      ["Löschen eines referenzierten Einsatzorts", (m) => ({ ...m, einsatzorte: m.einsatzorte.filter((o) => o.id !== "eo-1") })],
    ];
    for (const [label, fn] of ungueltigFaelle) {
      const r = await bestandSpeichern(basis, konten.leitung.token, mitMandant(nach.bestand, fn), nach.etag);
      expect(r.status, `${label}: ${r.text}`).toBe(422);
    }

    // Bestand blieb unverändert
    const unveraendert = await bestandLaden(basis, konten.leitung.token);
    expect(unveraendert.mandant.einsatzorte.map((o) => o.id)).toEqual(["eo-1", "eo-inaktiv"]);
    expect(unveraendert.mandant.einsatzortAm[`p-ma|${addDays(D_ORT, 1)}`]).toBeUndefined();
  }, 60000);

  it("3. 11.01 Arbeitszeitverteilung je Person: Persistenz, Validation & deterministische sollStunden-Auswirkung", async () => {
    const vorher = await bestandLaden(basis, konten.leitung.token);
    const pAzvVorher = vorher.mandant.personen.find((p) => p.id === "p-azv");
    const sollVorher = sollStunden(vorher.mandant, pAzvVorher, SOLL_MONAT);

    // Ungültige Verteilung (doppelter Wochentag) wird fail-closed abgelehnt
    const abgewiesen = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(vorher.bestand, (m) => ({
        ...m,
        personen: m.personen.map((p) => (p.id === "p-azv" ? { ...p, arbeitszeitverteilung: [{ ab: `${SOLL_JAHR - 1}-01-01`, tage: [0, 0] }] } : p)),
      })),
      vorher.etag,
    );
    expect(abgewiesen.status, abgewiesen.text).toBe(422);
    expect(abgewiesen.data.code).toBe("ARBEITSZEITVERTEILUNG_UNGUELTIG");

    // Gültige individuelle Verteilung: Montag 24 h, Samstag 16 h (Summe 40 h/Woche, abweichend von Mo–Fr 8 h)
    const azv = [{ ab: `${SOLL_JAHR - 1}-01-01`, tage: [0, 5], stunden: { "0": 24, "5": 16 } }];
    const gespeichert = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(vorher.bestand, (m) => ({
        ...m,
        personen: m.personen.map((p) => (p.id === "p-azv" ? { ...p, arbeitszeitverteilung: azv } : p)),
      })),
      vorher.etag,
    );
    expect(gespeichert.status, gespeichert.text).toBe(200);

    const nach = await bestandLaden(basis, konten.leitung.token);
    const pAzvNach = nach.mandant.personen.find((p) => p.id === "p-azv");
    expect(pAzvNach.arbeitszeitverteilung).toEqual(azv);

    // Erwartete Monatssumme unabhängig über alle Kalendertage des Folgemonats berechnen
    const tage = tageImMonat(SOLL_MONAT);
    let erwartetSoll = 0;
    for (const d of tage) {
      if (feiertag(d, BUNDESLAND)) continue;
      const wt = dow(d);
      if (wt === 0) erwartetSoll += 24;
      else if (wt === 5) erwartetSoll += 16;
    }
    erwartetSoll = Math.round(erwartetSoll * 100) / 100;

    const sollNachher = sollStunden(nach.mandant, pAzvNach, SOLL_MONAT);
    expect(sollNachher).toBe(erwartetSoll);
    expect(sollNachher).not.toBe(sollVorher);

    // Tagessoll-Grundlage nachweisen (Montag = verteilung/24, Dienstag = verteilung/0, Samstag = verteilung/16)
    const montag = tage.find((d) => dow(d) === 0 && !feiertag(d, BUNDESLAND));
    const dienstag = tage.find((d) => dow(d) === 1 && !feiertag(d, BUNDESLAND));
    const samstag = tage.find((d) => dow(d) === 5 && !feiertag(d, BUNDESLAND));
    expect(sollTag(nach.mandant, pAzvNach, montag)).toMatchObject({ grundlage: "verteilung", arbeitstag: true, stunden: 24 });
    expect(sollTag(nach.mandant, pAzvNach, dienstag)).toMatchObject({ grundlage: "verteilung", arbeitstag: false, stunden: 0 });
    expect(sollTag(nach.mandant, pAzvNach, samstag)).toMatchObject({ grundlage: "verteilung", arbeitstag: true, stunden: 16 });

    // Urlaubsvorbelegung nach Arbeitstagen: 2 Arbeitstage bei Referenz 30 -> 12 Tage
    expect(anspruchVorschlag(nach.mandant, pAzvNach, SOLL_JAHR)).toEqual({ tage: 2, anspruch: 12, wechsel: false });
  }, 60000);

  it("4. 23.03 Leitstand-Frühwarnungen & Bedarfsampel (RB-P217): fehlendes Soll = „Bedarf nicht festgelegt“ vs. Unterbesetzung", async () => {
    const geladen = await bestandLaden(basis, konten.leitung.token);

    // Neue Dienstart ohne mindest wird beim Schreiben fail-closed abgewiesen (422)
    const ohneMindestPut = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(geladen.bestand, (m) => ({
        ...m,
        dienstarten: [
          ...m.dienstarten,
          {
            id: "d-neu-offen",
            kurz: "N",
            name: "Neuer Dienst ohne Bedarf",
            beginn: "09:00",
            ende: "17:00",
            pause: 30,
            aktiv: true,
          },
        ],
      })),
      geladen.etag,
    );
    expect(ohneMindestPut.status, ohneMindestPut.text).toBe(422);

    // Dienstart mit realem Bedarf (3 Personen, 0 eingeteilt) speichern
    const gespeichert = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(geladen.bestand, (m) => ({
        ...m,
        dienstarten: [
          ...m.dienstarten,
          {
            id: "d-unter",
            kurz: "U",
            name: "Dienst mit Unterbesetzung",
            beginn: "14:00",
            ende: "22:00",
            pause: 30,
            aktiv: true,
            mindest: { mo_do: 3, fr: 3, sa: 3, so: 3 },
          },
        ],
      })),
      geladen.etag,
    );
    expect(gespeichert.status, gespeichert.text).toBe(200);

    const nach = await bestandLaden(basis, konten.leitung.token);
    const b = besetzung(nach.mandant, D_WARN);

    // Persistierter Altdienst ohne mindest → bedarfOffen, status "offen", „Bedarf nicht festgelegt“
    expect(b["d-alt-offen"].bedarfOffen).toBe(true);
    expect(b["d-alt-offen"].status).toBe("offen");
    expect(besetzungUrteil(b["d-alt-offen"])).toBe("ohne-grundlage");
    expect(BESETZUNG_URTEIL_TEXT[besetzungUrteil(b["d-alt-offen"])]).toBe("Bedarf nicht festgelegt");

    // Reale Unterbesetzung → diff -3, Urteil "unterbesetzung"
    expect(b["d-unter"].bedarfOffen).toBeUndefined();
    expect(b["d-unter"].diff).toBe(-3);
    expect(besetzungUrteil(b["d-unter"])).toBe("unterbesetzung");

    // Explizites 0-Soll (d-std) ist im Bestandscode ausdrücklich festgelegt (mindestTagOffen === false, „ausreichend“)
    expect(b["d-std"].bedarfOffen).toBeUndefined();
    expect(b["d-std"].diff).toBe(0);
    expect(besetzungUrteil(b["d-std"])).toBe("ausreichend");

    // Echtserver HTTP: POST /api/leitstand-hinweise meldet aktive Warnung für d-unter, aber KEINE für d-alt-offen oder d-std
    const warn = await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: konten.leitung.token,
      body: { art: "fruehwarnungen" },
    });
    expect(warn.status, warn.text).toBe(200);
    expect(warn.data.ok).toBe(true);
    expect(warn.data.ereignisse.some((e) => e.id === `unterdeckung|${D_WARN}|d-unter` && e.art === "unterdeckung" && e.anzahl === 3)).toBe(true);
    expect(warn.data.ereignisse.some((e) => e.id.endsWith("|d-alt-offen"))).toBe(false);
    expect(warn.data.ereignisse.some((e) => e.id.endsWith("|d-std"))).toBe(false);

    // Unberechtigte Rolle (mitarbeiter) → 403
    const verboten = await api(basis, "/api/leitstand-hinweise", {
      methode: "POST",
      token: tMa,
      body: { art: "fruehwarnungen" },
    });
    expect(verboten.status).toBe(403);

    // Regression (befunde.mjs:652): Alt-/Minimalbestand ohne qualifikationen darf keinen TypeError (500) auslösen
    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const ohneQualis = mitMandant(nach.bestand, (m) => {
        const kopie = { ...m };
        delete kopie.qualifikationen;
        return kopie;
      });
      await bestandSchreiben(store, RAUM, ohneQualis, { durch: "W-OP-66 Regression ohneQualis" });
      const ohneQualisWarn = await api(basis, "/api/leitstand-hinweise", {
        methode: "POST",
        token: konten.leitung.token,
        body: { art: "fruehwarnungen" },
      });
      expect(ohneQualisWarn.status, ohneQualisWarn.text).toBe(200);
      expect(ohneQualisWarn.data.ok).toBe(true);
      await bestandSchreiben(store, RAUM, nach.bestand, { durch: "W-OP-66 Restore nach ohneQualis" });
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = altP;
    }
  }, 60000);

  it("5. 24.03 Urlaubsanspruch, Teilurlaub & SBV-Zusatzurlaub (§§ 3–6 BUrlG, § 208 SGB IX): Persistenz & exakte Rechnung", async () => {
    const geladen = await bestandLaden(basis, konten.leitung.token);

    // Ungültiger SBV-Zeitraum (bis < ab) wird fail-closed mit HTTP 422 abgewiesen (daten.mjs mappt URLAUB_UNGUELTIG_CODE).
    const abgewiesen = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(geladen.bestand, (m) => ({
        ...m,
        personen: m.personen.map((p) => (
          p.id === "p-sbv-1"
            ? { ...p, zusatzurlaubSbv: { ab: `${URLAUB_JAHR}-09-01`, bis: `${URLAUB_JAHR}-08-01` } }
            : p
        )),
      })),
      geladen.etag,
    );
    expect(abgewiesen.status, abgewiesen.text).toBe(422);
    expect(abgewiesen.data.fehler).toBe("Der Bestand ist ungültig.");
    expect(abgewiesen.data.code).toBe("URLAUBSANGABE_UNGUELTIG");
    const nachAbweisung = await bestandLaden(basis, konten.leitung.token);
    expect(nachAbweisung.mandant.personen.find((p) => p.id === "p-sbv-1")?.zusatzurlaubSbv).toBeUndefined();

    // Zwei Personen mit unterjährigem Eintritt + SBV (+ Vorurlaub bei p-sbv-2) speichern
    const gespeichert = await bestandSpeichern(
      basis,
      konten.leitung.token,
      mitMandant(geladen.bestand, (m) => ({
        ...m,
        personen: m.personen.map((p) => {
          if (p.id === "p-sbv-1") {
            return {
              ...p,
              arbeitszeitverteilung: [{ ab: `${URLAUB_JAHR}-01-01`, tage: [0, 1, 2, 3, 4] }],
              zusatzurlaubSbv: { ab: `${URLAUB_JAHR}-07-01` },
            };
          }
          if (p.id === "p-sbv-2") {
            return {
              ...p,
              arbeitszeitverteilung: [{ ab: `${URLAUB_JAHR}-01-01`, tage: [0, 2, 4] }],
              zusatzurlaubSbv: { ab: `${URLAUB_JAHR - 1}-01-01` },
              urlaubVorarbeitgeber: { [String(URLAUB_JAHR)]: 10 },
            };
          }
          return p;
        }),
      })),
      geladen.etag,
    );
    expect(gespeichert.status, gespeichert.text).toBe(200);

    // Roundtrip über GET /api/bestand (Leitung sieht SBV-Felder; Mitarbeiter sieht sie NICHT)
    const nach = await bestandLaden(basis, konten.leitung.token);
    const p1 = nach.mandant.personen.find((p) => p.id === "p-sbv-1");
    const p2 = nach.mandant.personen.find((p) => p.id === "p-sbv-2");
    expect(p1.zusatzurlaubSbv).toEqual({ ab: `${URLAUB_JAHR}-07-01` });
    expect(p2.zusatzurlaubSbv).toEqual({ ab: `${URLAUB_JAHR - 1}-01-01` });
    expect(p2.urlaubVorarbeitgeber).toEqual({ [String(URLAUB_JAHR)]: 10 });

    const maSicht = await bestandLaden(basis, tMa);
    const p1Ma = maSicht.mandant.personen.find((p) => p.id === "p-sbv-1");
    expect(p1Ma?.zusatzurlaubSbv).toBeUndefined();

    // Fall 1: Eintritt 01.07., 5 Tage/Woche, SBV ab 01.07. -> 6/12 Teilurlaub: Mindest 10, SBV 2,5 -> aufgerundet 3, Gesetzlich 13, Mehrurlaub offen (null)
    const r1 = urlaubsBerechnung({
      jahr: URLAUB_JAHR,
      eintritt: p1.eintritt,
      arbeitstage: p1.arbeitszeitverteilung[0].tage.length,
      referenz: nach.mandant.einstellungen.urlaubsanspruch,
      sbv: p1.zusatzurlaubSbv,
    });
    expect(r1.fehlt).toBeNull();
    expect(r1.voll).toBe(false);
    expect(r1.monate).toBe(6);
    expect(r1.mindest).toBe(10);
    expect(r1.anrechnung).toBe(0);
    expect(r1.zusatz).toBe(3);
    expect(r1.gesetzlich).toBe(13);
    expect(r1.mehr).toBeNull();
    expect(r1.gesamt).toBeNull();

    // Fall 2: Eintritt 01.08., 3 Tage/Woche, SBV ganzjährig, Vorurlaub 10 -> 5/12: Mindest 5 - §6-Anrechnung 3 = 2, SBV 1,25 (nicht aufgerundet), Gesetzlich 3,25
    const r2 = urlaubsBerechnung({
      jahr: URLAUB_JAHR,
      eintritt: p2.eintritt,
      arbeitstage: p2.arbeitszeitverteilung[0].tage.length,
      referenz: nach.mandant.einstellungen.urlaubsanspruch,
      sbv: p2.zusatzurlaubSbv,
      vorurlaub: p2.urlaubVorarbeitgeber[String(URLAUB_JAHR)],
    });
    expect(r2.fehlt).toBeNull();
    expect(r2.voll).toBe(false);
    expect(r2.monate).toBe(5);
    expect(r2.anrechnung).toBe(3);
    expect(r2.mindest).toBe(2);
    expect(r2.zusatz).toBe(1.25);
    expect(r2.gesetzlich).toBe(3.25);
  }, 60000);
});
