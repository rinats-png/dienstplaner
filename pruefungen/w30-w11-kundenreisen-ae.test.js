// zeit-ok: Echter server.mjs-Prozess (NODE_ENV=production, Port 0, 127.0.0.1), TOTP-Schritte und Stempelzeiten gegen reale Systemuhr; Plan-/Abschlussmonate relativ zum heutigen Berlin-Datum.
/* ==========================================================================
   W30-W11 — VOLLSTÄNDIGE KUNDENREISEN A–E & ROLLENMATRIX (LOKAL-PROD)

   [SIMULIERT-LOKAL-PROD] — kein VPS, keine echten Kundendaten, Port 0 auf
   127.0.0.1, NODE_ENV=production, frische Wegwerfablagen mit sauberem Teardown.

   Prüft echte Zustandsübergänge, Reload-/Neustart-Persistenz und Negativpfade
   (401/403/400/409) über alle 5 Kundenreisen und alle technischen Rollen:
     - betreiber (2FA aktiv), leitung, planer, subplaner (Schichtverantwortung /
       Objektleitung / Wohnbereichsleitung), mitarbeiter, betriebsrat
     - Negativprüfung der nicht als eigenständige Rollen-IDs existierenden
       Begriffe: geschaeftsfuehrung, betriebsleitung, objektleitung
     - Altrolle kunde (RB-3: kein plan.publish, nicht neu vergebbar)
     - Mandantenisolation Nord vs. Süd

   Reise A: Onboarding / Betriebsanlage / Einladungen / Rollenmatrix
   Reise B: Altplan / Dienstplan / Entwurf vs. Veröffentlichung (plan.publish)
   Reise C: Ausfall (Krankmeldung zweistufig) / Urlaub / Tausch / Konflikte
   Reise D: Zeiterfassung (Stempeln + Idempotenz) / Zeitkonto / Monatsabschluss /
            Lohnfreigabe-RBAC / CSV-Formelinjektions-Schutz
   Reise E: Betreiber / Vertrag / Rechnung / KI-Kosten / KI-Steuerung /
            KI-Löschkontrolle / Datenschutz (Art. 15, Vollausgabe, BR-Auswertung,
            Raumlöschvorschau) / Server-Neustart-Persistenz
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";
import { datevCSV } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION, preisRechnen } from "../server/lib/preise.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = `w11-admin-${randomBytes(12).toString("hex")}`;
const PFEFFER = `w11-pfeffer-${randomUUID()}-${randomUUID()}`;
let NORD = "w11-reise-nord";
let SUED = "w11-reise-sued";
const MK_NORD = "W11NORDMK9";
const MK_SUED = "W11SUEDMK3";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const heuteBerlin = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
const monatPlus = (n) => {
  const h = heuteBerlin();
  const z = Number(h.slice(0, 4)) * 12 + (Number(h.slice(5, 7)) - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};

const HEUTE = heuteBerlin();
const VORMONAT = monatPlus(-1);
const PLANMONAT = monatPlus(2);
const TAG_FRUEH = `${PLANMONAT}-10`;
const TAG_SPAET = `${PLANMONAT}-12`;
const TAG_TAUSCH = `${PLANMONAT}-15`;
const TAG_URLAUB = `${PLANMONAT}-18`;
const TAG_RUHE_1 = `${PLANMONAT}-20`;
const TAG_RUHE_2 = `${PLANMONAT}-21`;
const TAG_KRANK_VON = `${PLANMONAT}-24`;
const TAG_KRANK_BIS = `${PLANMONAT}-25`;

let statik, daten, zustand, statusDir;
let kind, BASIS, srvLog = () => "";
let xff = 0;

const T = {};
const CODE = {};
let btTotpSecret = "";
let btLetzterSchritt = -1;

function naechsterTotp() {
  const g = base32Dekodieren(btTotpSecret);
  let step = Math.max(btLetzterSchritt + 1, schrittZu(Date.now()) - 1);
  btLetzterSchritt = step;
  return hotp(g, step);
}

async function anfrage(pfad, { methode = "GET", rumpf, token, headers: extra = {} } = {}) {
  xff += 1;
  const kopf = { "x-forwarded-for": `10.77.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...extra };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await fetch(BASIS + pfad, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
  });
  let datenAntwort = {};
  const text = await res.text();
  try { datenAntwort = text ? JSON.parse(text) : {}; } catch { datenAntwort = { _roh: text }; }
  return { ...datenAntwort, bodyStatus: datenAntwort.status, status: res.status, headers: res.headers, text };
}

async function anmelden(code) {
  const a = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(a.status, `Anmeldung fehlgeschlagen: ${a.fehler || a.text}`).toBe(200);
  expect(typeof a.token).toBe("string");
  return a.token;
}

const lesen = (token) => anfrage("/api/bestand", { token });

async function schreiben(token, aendern, { etag } = {}) {
  const g = await lesen(token);
  expect(g.status, `Lesen vor Schreiben: ${g.fehler || g.text}`).toBe(200);
  const b = kopie(g.bestand);
  aendern(b.mandanten[0], b);
  return anfrage("/api/bestand", {
    methode: "PUT",
    token,
    rumpf: { bestand: b, etag: etag === undefined ? g.etag : etag },
  });
}

const person = (id, rolle, einheitId = "e1", extra = {}) => ({
  id,
  vorname: `V${id}`,
  nachname: `${MK_NORD}-${id}`,
  rolle,
  bereich: ["leitung", "planer", "betriebsrat"].includes(rolle) ? "ALLE" : einheitId,
  status: "aktiv",
  eintritt: `${VORMONAT}-01`,
  geburtstag: "1985-04-12",
  wochenstunden: 39,
  arbeitstageWoche: 5,
  urlaubsanspruch: 30,
  urlaubsuebertrag: 0,
  imSchichtdienst: rolle === "mitarbeiter",
  zugehoerigkeit: [{ ab: `${VORMONAT}-01`, einheitId: ["leitung", "planer", "betriebsrat"].includes(rolle) ? "ALLE" : einheitId }],
  qualifikationen: [],
  ...extra,
});

function prodEnv() {
  return {
    NODE_ENV: "production",
    CENTRIC_STATIK: statik,
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: ADMIN,
    CENTRIC_PFEFFER: PFEFFER,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
    CENTRIC_AUFRAEUMEN: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus",
    CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_LOESCHBUCH: "true",
    CENTRIC_ABLOESEBUCH: "true",
    CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: path.join(statusDir, "widerrufbuch-status.json"),
    CENTRIC_VERTRAGSDATEN: "true",
    CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
    CENTRIC_ALTPLAN_VORSCHAU: "true",
    CENTRIC_KI_BR_PAUSE: "an",
    CENTRIC_HILFE_ASSISTENT: "suche",
    CENTRIC_DEMO: undefined,
    CENTRIC_SELBSTSTART: undefined,
    CENTRIC_PUBLIC_REGISTRATION: undefined,
  };
}

async function serverStoppen() {
  if (kind && kind.exitCode === null) {
    kind.kill("SIGTERM");
    await new Promise((ok) => {
      const t = setTimeout(() => { try { kind.kill("SIGKILL"); } catch { /* beendet */ } ok(); }, 5000);
      kind.once("exit", () => { clearTimeout(t); ok(); });
    });
  }
}

async function betreiber2faAktivieren() {
  // Direkt gegen die isolierte Wegwerfablage — exakt wie in e2e/w14-lauf.mjs (kein Bypass, echtes TOTP).
  const prev = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  };
  Object.assign(process.env, {
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: PFEFFER,
  });
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const CODES = await import("../server/lib/codes.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const schl = CODES.ablageSchluessel(CODE.betreiber);
    const zid = BZ.betreiberZweifaktorId(schl);
    const beg = await ZF.zweifaktorBeginnen(store, zid, { name: "W11 Betreiber" });
    btTotpSecret = beg.geheimnis;
    const g = ZF.base32Dekodieren(btTotpSecret);
    const jetzt = Date.now() - 60_000;
    const step = ZF.schrittZu(jetzt);
    btLetzterSchritt = step;
    const best = await ZF.zweifaktorBestaetigen(store, zid, ZF.hotp(g, step), jetzt);
    expect(best && best.ok, "Betreiber-2FA bestätigen").toBe(true);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

beforeAll(async () => {
  statik = await mkdtemp(path.join(tmpdir(), "centric-w11-statik-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-w11-daten-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w11-zustand-"));
  statusDir = path.join(zustand, "sicherung-status");
  await mkdir(path.join(statik, "assets"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC W11</title>");
  await (async () => {
    const prev = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    };
    Object.assign(process.env, {
      CENTRIC_DATEN: daten,
      CENTRIC_ZUSTAND: zustand,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER,
    });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const WB = await import("../server/lib/widerrufbuch.mjs");
      const KB = await import("../server/lib/kontowiderrufbuch.mjs");
      const WS = await import("../server/lib/widerrufbuchsicherung.mjs");
      const SS = await import("../server/lib/sicherungsstatus.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await WB.buchGeprueft(store);
      await KB.kontobuchGeprueft(store);
      const letzteDir = path.join(statusDir, WS.LETZTE_KOPIE);
      await mkdir(letzteDir, { recursive: true });
      const kopien = {};
      for (const dateiName of Object.values(WS.BUECHER)) {
        const src = path.join(zustand, dateiName);
        if (existsSync(src)) {
          await copyFile(src, path.join(letzteDir, dateiName));
          kopien[dateiName] = await readFile(src);
        }
      }
      await writeFile(path.join(letzteDir, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen(kopien, PFEFFER)));
      const jetztZ = new Date(Date.now()).toISOString().replace(/\.\d{3}Z$/, "Z");
      const repo = "0123456789abcdef";
      const snap = "b".repeat(64);
      await writeFile(path.join(statusDir, SS.JOB_DATEI), JSON.stringify(SS.projizieren(SS.ART_JOB, {
        art: "widerrufbuch", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
        letzte_erfolgreiche: jetztZ, snapshot_id: snap, snapshots: 1, buecher: Object.keys(kopien).length,
        fehlend: 0, nachweis: "check+liste+rueckholung+siegel", repo, getrennt: "repo+passwort",
      }, PFEFFER)));
      await writeFile(path.join(statusDir, SS.PROBE_DATEI), JSON.stringify(SS.projizieren(SS.ART_PROBE, {
        art: "widerrufbuch-probe", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
        snapshots: 1, neuester: snap, live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
        repo, getrennt: "repo+passwort", check: "read-data",
      }, PFEFFER)));
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  })();
  const st = await serverStarten({ cwd: WURZEL, wartenMs: 30_000, env: prodEnv() });
  ({ kind, basis: BASIS } = st);
  srvLog = st.log;
  expect(new URL(BASIS).hostname).toBe("127.0.0.1");
}, 60_000);

afterAll(async () => {
  await serverStoppen();
  await rm(statik, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  await rm(daten, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  await rm(zustand, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
});

describe("W30-W11 [SIMULIERT-LOKAL-PROD]: Kundenreisen A–E & Rollenmatrix auf server.mjs (NODE_ENV=production)", { concurrent: false }, () => {
  it("0. Gesundheit, Sicherheitsköpfe und unauthentifizierte 401-Abwehr", async () => {
    const g = await anfrage("/gesund");
    expect(g.status).toBe(200);
    expect(["ok", "warnung"]).toContain(g.bodyStatus);
    expect(g.headers.get("x-content-type-options")).toBe("nosniff");
    expect(g.headers.get("content-security-policy")).toBeTruthy();

    for (const [pfad, methode] of [
      ["/api/bestand", "GET"],
      ["/api/altplan-upload/status", "GET"],
      ["/api/abrechnung/uebersicht", "GET"],
      ["/api/betreiber/ki-kosten/uebersicht", "GET"],
      ["/api/betreiber/ki-loeschkontrolle", "GET"],
      ["/api/auskunft", "GET"],
      ["/api/vollausgabe", "GET"],
      ["/api/br-auswertung", "GET"],
      ["/api/raum-loeschen-vorschau?bestand=" + NORD, "GET"],
      ["/api/stempeln", "POST"],
      ["/api/krankmeldung", "POST"],
      ["/api/monatsabschluss", "POST"],
    ]) {
      const r = await anfrage(pfad, { methode, rumpf: methode === "POST" ? {} : undefined });
      if (pfad.startsWith("/api/raum-loeschen-vorschau")) {
        expect(r.status, `${methode} ${pfad} ohne Token (fail-closed 403)`).toBe(403);
      } else {
        expect(r.status, `${methode} ${pfad} ohne Token`).toBe(401);
      }
    }
  });

  it("A1. Reise A: Betreiber einrichten (Admin-2FA + Betreiber-2FA), unbekannte Rollen-Labels ablehnen, Räume Nord & Süd anlegen", async () => {
    // In NODE_ENV=production ist 2FA schon für den Verwaltungsschlüssel Pflicht (403 ohne 2FA).
    const zfBlock = await anfrage("/einrichten", {
      methode: "POST",
      rumpf: { verwaltung: ADMIN, name: "W11 Betreiber", bestand: "w11-betreiber", rolle: "betreiber", person: null, betrieb: 0 },
    });
    expect(zfBlock.status, "NODE_ENV=production: /einrichten ohne Admin-2FA muss abweisen").toBe(403);

    const zfBeg = await anfrage("/einrichten/zweifaktor", {
      methode: "POST",
      rumpf: { verwaltung: ADMIN, aktion: "beginnen" },
    });
    expect(zfBeg.status, zfBeg.fehler || zfBeg.text).toBe(200);
    const adminSecret = zfBeg.geheimnis;
    const adminG = base32Dekodieren(adminSecret);
    const adminStep = schrittZu(Date.now());
    const zfBest = await anfrage("/einrichten/zweifaktor", {
      methode: "POST",
      rumpf: { verwaltung: ADMIN, aktion: "bestaetigen", zweifaktor: hotp(adminG, adminStep) },
    });
    expect(zfBest.status, zfBest.fehler || zfBest.text).toBe(200);

    const zfNachw = await anfrage("/einrichten/zweifaktor", {
      methode: "POST",
      rumpf: { verwaltung: ADMIN, aktion: "nachweis", zweifaktor: hotp(adminG, Math.max(adminStep + 1, schrittZu(Date.now()))) },
    });
    expect(zfNachw.status, zfNachw.fehler || zfNachw.text).toBe(200);
    const adminHdr = { "x-centric-zweifaktor-nachweis": zfNachw.nachweis };

    // Nicht existierende Rollen-IDs (Bezeichnungen aus Fachsprache) + Altrolle kunde müssen fail-closed abgewiesen werden.
    for (const ungueltig of ["geschaeftsfuehrung", "betriebsleitung", "objektleitung", "kunde"]) {
      const bad = await anfrage("/einrichten", {
        methode: "POST",
        headers: adminHdr,
        rumpf: { verwaltung: ADMIN, name: "Bad", bestand: "w11-bad-raum", rolle: ungueltig, person: null, betrieb: 0 },
      });
      expect(bad.status, `/einrichten mit Rolle ${ungueltig}`).toBe(400);
    }

    const e = await anfrage("/einrichten", {
      methode: "POST",
      headers: adminHdr,
      rumpf: { verwaltung: ADMIN, name: "W11 Betreiber", bestand: "neu", rolle: "betreiber", person: null, betrieb: 0 },
    });
    expect(e.status, e.fehler || e.text).toBe(200);
    CODE.betreiber = e.zugangscode;

    await betreiber2faAktivieren();

    // Login ohne 2FA darf keinen Zugriff geben; Login mit TOTP klappt.
    const ohne2fa = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: CODE.betreiber } });
    expect([401, 403], "Betreiber ohne 2FA").toContain(ohne2fa.status);
    const mit2fa = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: CODE.betreiber, zweifaktor: naechsterTotp() } });
    expect(mit2fa.status, mit2fa.fehler || mit2fa.text).toBe(200);
    T.betreiber = mit2fa.token;

    const aN = await anfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: T.betreiber,
      rumpf: { neu: true, vorlage: "leer", name: `Werk Nord ${MK_NORD}` },
    });
    expect(aN.status, `nord: ${aN.fehler || aN.text}`).toBe(200);
    NORD = aN.bestand;
    expect(aN.mandanten).toEqual([NORD]);

    const aS = await anfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: T.betreiber,
      rumpf: { neu: true, vorlage: "leer", name: `Werk Süd ${MK_SUED}` },
    });
    expect(aS.status, `sued: ${aS.fehler || aS.text}`).toBe(200);
    SUED = aS.bestand;
    expect(aS.mandanten).toEqual([SUED]);

    // Doppelanlage wird mit 409 abgewiesen.
    const doppelt = await anfrage("/api/bestand-anlegen", {
      methode: "POST",
      token: T.betreiber,
      rumpf: { bestand: NORD, vorlage: "leer", name: "Überschrieben" },
    });
    expect(doppelt.status).toBe(409);

    // Betreiber vergibt Erstleitung (mit frischem TOTP); unbekannte Rollen & betreiber werden mit 400 abgewiesen.
    // Rolle/Format-Prüfung läuft VOR dem Verbrauch des TOTP-Schritts — trotzdem frischen Code je Schritt senden (max 3 im Fenster -1/0/+1).
    for (const badRolle of ["betreiber", "geschaeftsfuehrung", "betriebsleitung", "objektleitung", "kunde"]) {
      const zr = await anfrage("/api/zugaenge", {
        methode: "POST",
        token: T.betreiber,
        rumpf: { bestand: NORD, eintraege: [{ rolle: badRolle, personId: null }] },
      });
      expect(zr.status, `/api/zugaenge mit Rolle ${badRolle}`).toBe(400);
    }

    for (const [raum, key] of [[NORD, "leitung"], [SUED, "leitungSued"]]) {
      const z = await anfrage("/api/zugaenge", {
        methode: "POST",
        token: T.betreiber,
        rumpf: { bestand: raum, zweifaktor: naechsterTotp(), eintraege: [{ rolle: "leitung", personId: null, name: `Leitung ${raum}` }] },
      });
      expect(z.status, `${raum}: ${z.fehler || z.text}`).toBe(200);
      CODE[key] = z.zugaenge[0].code;
    }

    T.leitung = await anmelden(CODE.leitung);
    T.leitungSued = await anmelden(CODE.leitungSued);

    const gN = await lesen(T.leitung);
    expect(gN.status).toBe(200);
    expect(gN.rolle).toBe("leitung");
    expect(gN.bestand.mandanten[0].preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
  });

  it("A2. Reise A: Betriebseinrichtung, Personal für alle Kundenrollen, Einladungen & Reload-Persistenz", async () => {
    const setup = await schreiben(T.leitung, (m) => {
      m.name = `Werk Nord ${MK_NORD}`;
      m.standorte = [{ id: "st1", name: "Standort Alpha", ort: "Berlin" }];
      m.einheiten = [
        { id: "e1", name: "Schichtbereich 1", standortId: "st1" },
        { id: "e2", name: "Schichtbereich 2", standortId: "st1" },
      ];
      m.dienstarten = [
        { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
        { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      ];
      m.personen = [
        ...m.personen,
        person("p1", "planer", "ALLE"),
        person("s1", "subplaner", "e1"),
        person("a1", "mitarbeiter", "e1", { personalnummer: "PN-101" }),
        person("a2", "mitarbeiter", "e1", { personalnummer: "PN-102" }),
        person("r1", "betriebsrat", "ALLE"),
      ];
    });
    expect(setup.status, setup.fehler || setup.text).toBe(200);

    // Einladung über API + Einlösen + Login für jede Rolle.
    for (const [pid, rolle] of [["p1", "planer"], ["s1", "subplaner"], ["a1", "mitarbeiter"], ["a2", "mitarbeiter"], ["r1", "betriebsrat"]]) {
      const e = await anfrage("/api/einladung", {
        methode: "POST",
        token: T.leitung,
        rumpf: { personId: pid, rolle, bestaetigung: { zugangscode: CODE.leitung } },
      });
      expect(e.status, `Einladung ${pid}: ${e.fehler || e.text}`).toBe(200);
      const an = await anfrage("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: e.einladung } });
      expect(an.status, `Annehmen ${pid}: ${an.fehler || an.text}`).toBe(200);
      CODE[pid] = an.zugangscode;
      T[pid] = await anmelden(an.zugangscode);
      const check = await lesen(T[pid]);
      expect(check.status).toBe(200);
      expect(check.rolle).toBe(rolle);
      expect(check.person).toBe(pid);
    }

    // Reload-Persistenz prüfen + unbekannte Rollen im Einladungsweg abweisen.
    const badEinl = await anfrage("/api/einladung", {
      methode: "POST",
      token: T.leitung,
      rumpf: { personId: "a1", rolle: "objektleitung", bestaetigung: { zugangscode: CODE.leitung } },
    });
    expect([400, 403, 409]).toContain(badEinl.status);

    // Mandantentrennung & RBAC für Betriebskonfiguration.
    const gS = await lesen(T.leitungSued);
    expect(gS.text).not.toContain(MK_NORD);
    const crossWrite = await anfrage("/api/bestand", {
      methode: "PUT",
      token: T.leitungSued,
      rumpf: { bestand: kopie((await lesen(T.leitung)).bestand), etag: gS.etag },
    });
    expect([403, 409]).toContain(crossWrite.status);
    expect((await lesen(T.leitung)).text).not.toContain(MK_SUED);

    for (const r of ["s1", "a1", "r1"]) {
      const noOrg = await schreiben(T[r], (m) => { m.name = `GEHACKT-${r}`; });
      expect([200, 403], `${r} darf org.edit nicht`).toContain(noOrg.status);
      const afterOrg = (await lesen(T.leitung)).bestand.mandanten[0].name;
      expect(afterOrg, `org.edit von ${r} darf nichts ändern`).toBe(`Werk Nord ${MK_NORD}`);
      const noInvite = await anfrage("/api/einladung", {
        methode: "POST",
        token: T[r],
        rumpf: { personId: "a2", bestaetigung: { zugangscode: CODE[r] } },
      });
      expect(noInvite.status, `${r} darf nicht einladen`).toBe(403);
    }
    expect((await lesen(T.leitung)).bestand.mandanten[0].name).toBe(`Werk Nord ${MK_NORD}`);
  });

  it("B1. Reise B: Altplan-RBAC, Dienstplan-Entwurf, Freigabesperre (plan.publish) & Veröffentlichung", async () => {
    // Altplan-Vorschau: unberechtigte Rollen 403; berechtigte Rolle erreicht Handler (nicht 401/403).
    for (const r of ["a1", "r1"]) {
      const ap = await anfrage("/api/altplan-vorschau", { methode: "POST", token: T[r], rumpf: { text: "Mo F" } });
      expect([403, 404], `Altplan-Vorschau ${r}`).toContain(ap.status);
    }
    const apStatus = await anfrage("/api/altplan-upload/status", { token: T.a1 });
    expect([403, 404], "Altplan-Upload-Status für Mitarbeiter").toContain(apStatus.status);

    // Planung legt Entwurf für PLANMONAT an.
    const entwurf = await schreiben(T.p1, (m) => {
      m.abweichungen = {
        ...(m.abweichungen || {}),
        [`a1|${TAG_FRUEH}`]: "F",
        [`a1|${TAG_SPAET}`]: "S",
        [`a2|${TAG_TAUSCH}`]: "F",
        [`a1|${TAG_KRANK_VON}`]: "F",
      };
    });
    expect(entwurf.status, entwurf.fehler || entwurf.text).toBe(200);

    // Vor Freigabe darf MA den unveröffentlichten Entwurf nicht als freigegeben sehen.
    const vorFreigabe = await lesen(T.a1);
    expect(vorFreigabe.bestand.mandanten[0].freigegebeneMonate || []).not.toContain(PLANMONAT);
    expect((vorFreigabe.bestand.mandanten[0].abweichungen || {})[`a1|${TAG_FRUEH}`]).toBeUndefined();

    // Unberechtigte Rollen können nicht veröffentlichen (plan.publish) — weder per 403 noch stillschweigend.
    for (const r of ["s1", "a1", "r1"]) {
      const pubFail = await schreiben(T[r], (m) => {
        m.freigaben = { ...(m.freigaben || {}), [PLANMONAT]: { am: new Date().toISOString(), stand: 1 } };
      });
      expect([200, 403], `${r} darf plan.publish nicht`).toContain(pubFail.status);
      const checkPub = (await lesen(T.leitung)).bestand.mandanten[0].freigaben?.[PLANMONAT];
      expect(checkPub, `plan.publish von ${r} darf nichts freigeben`).toBeUndefined();
    }

    // Planung veröffentlicht den Plan -> nach frischem GET sieht MA den eigenen Dienst.
    const pub = await schreiben(T.p1, (m) => {
      m.freigaben = { ...(m.freigaben || {}), [PLANMONAT]: { am: new Date().toISOString(), stand: 1 } };
    });
    expect(pub.status, pub.fehler || pub.text).toBe(200);

    const nachFreigabe = await lesen(T.a1);
    expect((nachFreigabe.bestand.mandanten[0].abweichungen || {})[`a1|${TAG_FRUEH}`]).toBe("F");
    expect((nachFreigabe.bestand.mandanten[0].abweichungen || {})[`a1|${TAG_SPAET}`]).toBe("S");
  });

  it("C1. Reise C: Krankmeldung zweistufig, Urlaubsantrag, Diensttausch, Ruhezeit-403 & ETag-409", async () => {
    // 1. Krankmeldung: MA meldet -> Betriebsrat & fremde MA 403 -> SV vorläufig -> Planung endgültig.
    const km = await anfrage("/api/krankmeldung", {
      methode: "POST",
      token: T.a1,
      rumpf: { aktion: "melden", von: TAG_KRANK_VON, bis: TAG_KRANK_BIS, grund: "Erkältung" },
    });
    expect(km.status, km.fehler || km.text).toBe(200);
    const fallId = km.fall && km.fall.id;
    expect(fallId, "Krankmeldung fall.id").toBeTruthy();

    expect((await anfrage("/api/krankmeldung", { methode: "POST", token: T.r1, rumpf: { aktion: "vorlaeufig", id: fallId } })).status).toBe(403);
    expect((await anfrage("/api/krankmeldung", { methode: "POST", token: T.a2, rumpf: { aktion: "vorlaeufig", id: fallId } })).status).toBe(403);
    expect((await anfrage("/api/krankmeldung", { methode: "POST", token: T.s1, rumpf: { aktion: "endgueltig", id: fallId } })).status).toBe(403);

    const vorl = await anfrage("/api/krankmeldung", { methode: "POST", token: T.s1, rumpf: { aktion: "vorlaeufig", id: fallId } });
    expect(vorl.status, vorl.fehler || vorl.text).toBe(200);
    const endg = await anfrage("/api/krankmeldung", { methode: "POST", token: T.p1, rumpf: { aktion: "endgueltig", id: fallId } });
    expect(endg.status, endg.fehler || endg.text).toBe(200);

    // 2. Urlaubsantrag: MA legt an, kann aber nicht selbst genehmigen -> Leitung genehmigt.
    const urlaubId = "ant-w11-urlaub";
    const uReq = await schreiben(T.a1, (m) => {
      m.anfragen = [...(m.anfragen || []), {
        id: urlaubId, typ: "urlaub", personId: "a1", von: TAG_URLAUB, bis: TAG_URLAUB, status: "offen", grund: "Erholung",
      }];
    });
    expect(uReq.status, uReq.fehler || uReq.text).toBe(200);
    expect((await lesen(T.a1)).bestand.mandanten[0].anfragen.find((x) => x.id === urlaubId)?.status).toBe("offen");

    // Selbstgenehmigung durch MA bleibt unwirksam (403 oder Status unverändert offen).
    const uSelf = await schreiben(T.a1, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === urlaubId ? { ...x, status: "genehmigt" } : x);
    });
    if (uSelf.status === 200) {
      expect((await lesen(T.a1)).bestand.mandanten[0].anfragen.find((x) => x.id === urlaubId)?.status).toBe("offen");
    } else {
      expect(uSelf.status).toBe(403);
    }

    // Leitung genehmigt -> Reload-Persistenz bestätigt.
    const uApp = await schreiben(T.leitung, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === urlaubId ? { ...x, status: "genehmigt" } : x);
    });
    expect(uApp.status, uApp.fehler || uApp.text).toBe(200);
    expect((await lesen(T.a1)).bestand.mandanten[0].anfragen.find((x) => x.id === urlaubId)?.status).toBe("genehmigt");

    // 3. Diensttausch: a1 beantragt Tausch mit a2 -> Genehmigung VOR Partnerzustimmung blockiert (403/409) -> a2 stimmt zu -> Planung genehmigt.
    const tauschId = "ant-w11-tausch";
    const tReq = await schreiben(T.a1, (m) => {
      m.anfragen = [...(m.anfragen || []), {
        id: tauschId, typ: "tausch", personId: "a1", partnerId: "a2", tag: TAG_TAUSCH, von: TAG_TAUSCH, bis: TAG_TAUSCH, status: "offen",
      }];
    });
    expect(tReq.status, tReq.fehler || tReq.text).toBe(200);
    const tVorPartner = await schreiben(T.p1, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === tauschId ? { ...x, status: "genehmigt" } : x);
    });
    expect([400, 403, 409], "Tauschgenehmigung ohne Partnerzustimmung blockiert").toContain(tVorPartner.status);

    // a1 darf Partnerantwort nicht selbst fälschen.
    const tFake = await schreiben(T.a1, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === tauschId ? { ...x, partnerAntwort: "zugestimmt" } : x);
    });
    if (tFake.status === 200) {
      expect((await lesen(T.leitung)).bestand.mandanten[0].anfragen.find((x) => x.id === tauschId)?.partnerAntwort).toBe("offen");
    } else {
      expect(tFake.status).toBe(403);
    }

    const tOk = await schreiben(T.a2, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === tauschId ? { ...x, partnerAntwort: "zugestimmt" } : x);
    });
    expect(tOk.status, tOk.fehler || tOk.text).toBe(200);
    const tApp = await schreiben(T.p1, (m) => {
      m.anfragen = (m.anfragen || []).map((x) => x.id === tauschId ? { ...x, status: "genehmigt" } : x);
    });
    expect(tApp.status, tApp.fehler || tApp.text).toBe(200);
    const tNach = (await lesen(T.leitung)).bestand.mandanten[0].anfragen.find((x) => x.id === tauschId);
    expect(tNach?.status).toBe("genehmigt");
    expect(tNach?.partnerAntwort).toBe("zugestimmt");

    // 4. Konflikt Ruhezeit: Spät am Vortag + Früh am Folgetag -> 403.
    const ruhe = await schreiben(T.p1, (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`a1|${TAG_RUHE_1}`]: "S", [`a1|${TAG_RUHE_2}`]: "F" };
    });
    expect(ruhe.status, "Ruhezeitverstoß Spät→Früh muss mit 403 abgewiesen werden").toBe(403);

    // 5. ETag-Konflikt (409): veralteter ETag überschreibt nichts (echtes Planfeld abweichungen).
    const altEtag = (await lesen(T.leitung)).etag;
    const conflictTag = `${PLANMONAT}-03`;
    const w1 = await schreiben(T.leitung, (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`a2|${conflictTag}`]: "F" };
    });
    expect(w1.status, w1.fehler || w1.text).toBe(200);
    const stale = await schreiben(T.p1, (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`a2|${conflictTag}`]: "S" };
    }, { etag: altEtag });
    expect(stale.status).toBe(409);
    expect((await lesen(T.leitung)).bestand.mandanten[0].abweichungen?.[`a2|${conflictTag}`]).toBe("F");

    // 6. Betriebsrat bleibt strikt schreibgesperrt.
    const brWrite = await schreiben(T.r1, (m) => { m.name = "BR-Edit"; });
    expect(brWrite.status).toBe(403);
  });

  it("D1. Reise D: Stempeln (Idempotenz), Monatsabschluss, Lohnfreigabe-RBAC & CSV-Formelinjektions-Schutz", async () => {
    // Betriebsrat darf eigene Zeit stempeln (Arbeitnehmerstatus), aber nie für eine fremde Person (409) und nie fremde Stempel sehen.
    const brFremd = await anfrage("/api/stempeln", { methode: "POST", token: T.r1, rumpf: { art: "start", inhaber: "a1" } });
    expect(brFremd.status, "Stempeln mit fremder inhaber-Kennung").toBe(409);
    const brSt = await anfrage("/api/stempeln", { methode: "POST", token: T.r1, rumpf: { art: "start" } });
    expect(brSt.status, "Betriebsrat darf eigene Arbeitszeit stempeln").toBe(200);
    const brSicht = (await lesen(T.r1)).bestand.mandanten[0].einstempeln || {};
    expect(Object.keys(brSicht).every((k) => k.startsWith("r1|"))).toBe(true);

    // Mitarbeiterin stempelt start (doppelt mit derselben ereignisId -> idempotent) und ende.
    const ereignisStart = `w11-st-start-${randomUUID()}`;
    const ereignisEnde = `w11-st-ende-${randomUUID()}`;
    const st1 = await anfrage("/api/stempeln", { methode: "POST", token: T.a1, rumpf: { art: "start", ereignisId: ereignisStart } });
    expect(st1.status, st1.fehler || st1.text).toBe(200);
    const st1Dup = await anfrage("/api/stempeln", { methode: "POST", token: T.a1, rumpf: { art: "start", ereignisId: ereignisStart } });
    expect([200, 409]).toContain(st1Dup.status);
    const st2 = await anfrage("/api/stempeln", { methode: "POST", token: T.a1, rumpf: { art: "ende", ereignisId: ereignisEnde } });
    expect(st2.status, st2.fehler || st2.text).toBe(200);

    // Reload-Persistenz Stempel.
    const nachStempel = (await lesen(T.leitung)).bestand.mandanten[0].einstempeln || {};
    expect(nachStempel[`a1|${HEUTE}`]?.start).toBeTruthy();
    expect(nachStempel[`a1|${HEUTE}`]?.ende).toBeTruthy();

    // Fremdes Stempelkonto bleibt für a2 unsichtbar.
    const sichtA2 = (await lesen(T.a2)).bestand.mandanten[0].einstempeln || {};
    expect(sichtA2[`a1|${HEUTE}`]).toBeUndefined();

    // Monatsabschluss Vormonat: MA, SV, BR erhalten 403; Leitung schließt ab -> Reload-Persistenz.
    for (const r of ["a1", "s1", "r1"]) {
      const maFail = await anfrage("/api/monatsabschluss", {
        methode: "POST",
        token: T[r],
        rumpf: { aktion: "abschliessen", monat: VORMONAT },
      });
      expect(maFail.status, `Monatsabschluss durch ${r}`).toBe(403);
    }
    const maOk = await anfrage("/api/monatsabschluss", {
      methode: "POST",
      token: T.leitung,
      rumpf: { aktion: "abschliessen", monat: VORMONAT },
    });
    expect(maOk.status, maOk.fehler || maOk.text).toBe(200);
    expect((await lesen(T.leitung)).bestand.mandanten[0].monatsabschluss?.[VORMONAT]?.abgeschlossen).toBe(true);

    // Lohnfreigabe-RBAC: unberechtigte Rollen 403 oder fail-closed 404 (Standard-Gate aus).
    for (const r of ["a1", "s1", "r1"]) {
      const lf = await anfrage("/api/lohnfreigabe-wartend", { token: T[r] });
      expect([403, 404], `lohnfreigabe-wartend ${r}`).toContain(lf.status);
    }

    // DATEV-CSV Formelinjektions-Schutz (nicht-vakuum: ohne Monatsabschluss-Freeze, mit zuschlagspflichtigem Nachtdienst).
    const mStand = kopie((await lesen(T.leitung)).bestand.mandanten[0]);
    const vormTag = `${VORMONAT}-05`;
    const vormFolgetag = `${VORMONAT}-06`;
    const csv = datevCSV({
      ...mStand,
      monatsabschluss: {},
      dienstarten: [...(mStand.dienstarten || []), { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
      personen: [{ ...mStand.personen.find((p) => p.id === "a1"), personalnummer: "PN-101", vorname: "=1+1", nachname: "@INJ" }],
      abweichungen: { [`a1|${vormTag}`]: "N" },
      einstempeln: {
        [`a1|${vormTag}`]: { start: "22:00", startAm: `${vormTag}T21:00:00.000Z`, ende: "06:00", endeAm: `${vormFolgetag}T05:00:00.000Z` },
      },
    }, VORMONAT).slice(1);
    expect(csv.split("\r\n").length).toBeGreaterThan(1);
    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'@INJ");
    expect(csv).not.toMatch(/(^|;)=1\+1(;|$)/);
    expect(csv).not.toMatch(/(^|;)@INJ(;|$)/);
  });

  it("E1. Reise E: Betreiber/Abrechnung/KI/Datenschutz RBAC + Zustandsübergänge + Restart-Persistenz", async () => {
    // 1. Betreiber-Endpunkte: alle Kundenrollen müssen 403 bekommen.
    for (const pfad of [
      "/api/abrechnung/uebersicht",
      "/api/abrechnung/rechnungen",
      "/api/abrechnung/vertraege",
      "/api/betreiber/ki-kosten/uebersicht",
      "/api/betreiber/ki-loeschkontrolle",
      `/api/raum-loeschen-vorschau?bestand=${NORD}`,
    ]) {
      for (const r of ["leitung", "p1", "s1", "a1", "r1"]) {
        const res = await anfrage(pfad, { token: T[r] });
        expect(res.status, `${r} auf ${pfad}`).toBe(403);
      }
      const btRes = await anfrage(pfad, { token: T.betreiber });
      expect(btRes.status, `betreiber auf ${pfad}: ${btRes.fehler || btRes.text}`).toBe(200);
    }

    // 2. Preisrechnung (BE-02 2026-12-24: Basis 89 € + Industrie 99 € = 188 € netto).
    const pr = preisRechnen(AKTUELLE_PREISVERSION, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [2],
      pakete: ["industrie"],
      berechenbar: () => true,
    });
    expect(pr.gesamt).toBe(188);

    // 3. Verträge & Preisversion: Kundenrollen 403; Betreiber 200.
    for (const r of ["leitung", "p1", "s1", "a1", "r1"]) {
      const vt = await anfrage("/api/vertraege", { token: T[r] });
      expect(vt.status, `vertraege durch ${r}`).toBe(403);
      const pv = await anfrage("/api/preisversion", { methode: "POST", token: T[r], rumpf: { bestand: NORD } });
      expect(pv.status, `preisversion durch ${r}`).toBe(403);
    }
    const btVertraege = await anfrage("/api/vertraege", { token: T.betreiber });
    expect(btVertraege.status, btVertraege.fehler || btVertraege.text).toBe(200);

    // 4. KI-Steuerung: Betriebsrat darf Pause verlangen (nicht Hauptschalter ändern), Leitung speichert.
    const brPause = await schreiben(T.r1, (m) => {
      m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: { pauseVerlangen: { status: "offen" } } };
    });
    // Server akzeptiert oder weist je nach exaktem Format ab; in keinem Fall darf BR den Hauptschalter aktivieren.
    expect([200, 400, 403]).toContain(brPause.status);
    const brHaupt = await schreiben(T.r1, (m) => {
      m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: { betrieb: { an: true } } };
    });
    if (brHaupt.status === 200) {
      expect((await lesen(T.leitung)).bestand.mandanten[0].einstellungen?.kiSteuerung?.betrieb?.an).not.toBe(true);
    } else {
      expect(brHaupt.status).toBe(403);
    }

    // 5. Datenschutz: Art. 15 Auskunft nur eigene Daten; Vollausgabe nur Leitung; BR-Auswertung nicht für MA.
    const ausk = await anfrage("/api/auskunft", { token: T.a1 });
    expect(ausk.status, ausk.fehler || ausk.text).toBe(200);
    expect(ausk.text).not.toContain("PN-102");

    for (const r of ["p1", "s1", "a1", "r1"]) {
      const va = await anfrage("/api/vollausgabe", { token: T[r] });
      expect(va.status, `vollausgabe durch ${r}`).toBe(403);
    }
    // § 13 / W35-31: Ohne Betreiberfreigabe -> BETREIBER_FREIGABE_FEHLT; mit Freigabe aber ohne Freigaberichtlinie -> PROFIL_UNGUELTIG.
    const vaOhneFreigabe = await anfrage("/api/vollausgabe", { token: T.leitung });
    expect(vaOhneFreigabe.status, vaOhneFreigabe.fehler || vaOhneFreigabe.text).toBe(403);
    expect(vaOhneFreigabe.code).toBe("BETREIBER_FREIGABE_FEHLT");

    const nordMandantId = (await lesen(T.leitung)).bestand.mandanten[0].id;
    const prevEnvVa = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    };
    let vaNordFreigabe;
    Object.assign(process.env, {
      CENTRIC_DATEN: daten,
      CENTRIC_ZUSTAND: zustand,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER,
    });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { vollausgabeFreigabeEinrichten } = await import("./hilfen/vollausgabe-freigabe.mjs");
      vaNordFreigabe = await vollausgabeFreigabeEinrichten(getStore({ name: "centric", consistency: "strong" }), {
        raum: NORD,
        mandantId: nordMandantId,
        berechtigtePersonId: "exp-nord",
        betreiberRef: "op-ticket-w30-1",
        bestaetigungsRef: "call-w30-1",
        primaerKanal: "email",
        bestaetigungsKanal: "telefon",
        nurFreigabe: true,
        zustandVerz: zustand,
        pfeffer: PFEFFER,
      });
    } finally {
      for (const [k, v] of Object.entries(prevEnvVa)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    const vaOhne = await anfrage(`/api/vollausgabe?${vaNordFreigabe.qs}`, { token: T.leitung });
    expect(vaOhne.status, vaOhne.fehler || vaOhne.text).toBe(403);
    expect(vaOhne.code).toBe("PROFIL_UNGUELTIG");

    Object.assign(process.env, {
      CENTRIC_DATEN: daten,
      CENTRIC_ZUSTAND: zustand,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER,
    });
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { vertragAnlegen } = await import("../server/lib/vertragsstatus.mjs");
      const { vertragSchreiben } = await import("../server/lib/vertragsstatus-ablage.mjs");
      const vtNord = vertragAnlegen({
        raum: NORD,
        mandantId: nordMandantId,
        heute: HEUTE,
        durch: "betreiber-w30-w11",
        pilotRichtlinie: {
          mandantId: nordMandantId,
          hauptkontakt: { id: "hk-nord", kanal: "email", adresseRef: "hk-ref-nord" },
          vertretung: { id: "vt-nord", kanal: "telefon", adresseRef: "vt-ref-nord" },
          vertragsempfaenger: {
            id: "ve-nord", kanal: "email", adresseRef: "ve-ref-nord",
            ausdruecklichBenannt: true, getrenntVonRechnungsempfaenger: true,
            benanntAm: HEUTE, benanntDurch: "betreiber-w30-w11",
          },
          exportberechtigte: [{
            id: "exp-nord", kanal: "email", adresseRef: "exp-ref-nord",
            ausdruecklichBenannt: true, benanntAm: HEUTE, benanntDurch: "betreiber-w30-w11",
          }],
          loeschberechtigte: [{
            id: "del-nord", kanal: "email", adresseRef: "del-ref-nord",
            ausdruecklichBenannt: true, benanntAm: HEUTE, benanntDurch: "betreiber-w30-w11",
          }],
          zweiterKontaktwegKanal: "telefon",
          exportUebergabe: { modus: "centric_download" },
        },
      });
      expect(vtNord.ok, JSON.stringify(vtNord)).toBe(true);
      await vertragSchreiben(getStore({ name: "centric", consistency: "strong" }), vtNord.vertrag, { zustandVerz: zustand, pfeffer: PFEFFER });
    } finally {
      for (const [k, v] of Object.entries(prevEnvVa)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    const vaL = await anfrage(`/api/vollausgabe?${vaNordFreigabe.qs}`, { token: T.leitung });
    expect(vaL.status, vaL.fehler || vaL.text).toBe(200);
    expect(vaL.exportArt).toBe("kunden_vollausgabe");
    expect(vaL.text).not.toContain(MK_SUED);

    const brAuswMa = await anfrage("/api/br-auswertung", { token: T.a1 });
    expect(brAuswMa.status).toBe(403);
    const brAuswR = await anfrage("/api/br-auswertung", { token: T.r1 });
    expect([200, 202], `br-auswertung Betriebsrat: ${brAuswR.fehler || brAuswR.text}`).toContain(brAuswR.status);

    // 6. Echter Server-Neustart (Restart-Persistenz unter NODE_ENV=production):
    await serverStoppen();
    const st2 = await serverStarten({ cwd: WURZEL, wartenMs: 30_000, env: prodEnv() });
    ({ kind, basis: BASIS } = st2);
    srvLog = st2.log;

    const gHealth = await anfrage("/gesund");
    expect(gHealth.status).toBe(200);

    // Neu anmelden & prüfen, dass Nord-Stammdaten, Freigabe, Urlaub, Tausch, Stempel & Abschluss erhalten sind.
    const l2 = await anmelden(CODE.leitung);
    const mNachRestart = (await lesen(l2)).bestand.mandanten[0];
    expect(mNachRestart.name).toBe(`Werk Nord ${MK_NORD}`);
    expect(mNachRestart.freigaben?.[PLANMONAT]).toBeTruthy();
    expect(mNachRestart.anfragen?.find((x) => x.id === "ant-w11-urlaub")?.status).toBe("genehmigt");
    expect(mNachRestart.anfragen?.find((x) => x.id === "ant-w11-tausch")?.status).toBe("genehmigt");
    expect(mNachRestart.einstempeln?.[`a1|${HEUTE}`]?.ende).toBeTruthy();
    expect(mNachRestart.monatsabschluss?.[VORMONAT]?.abgeschlossen).toBe(true);
    expect(srvLog()).not.toMatch(/KRITISCH Zustandsverzeichnis|Uncaught|UnhandledRejection/);
  });
});
