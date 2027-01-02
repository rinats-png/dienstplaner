// zeit-ok: Echter server.mjs-Prozess mit realem Polling-Timeout (warteAuf) und aktuellem Betriebstag
/* ==========================================================================
   P0-A Punkt 10 — Echtserver-E2E: Autostart ohne Knopfdruck & ohne Browser

   Startet echte `server.mjs`-Prozesse (0 Mocks!) gegen einen isolierten
   Temp-Store (`CENTRIC_ABLAGE=dateien`) und beweist:
   1. Einrichtung + Opt-in `kiSteuerung.planerModus.modus === "automatisch"`
      über echtes `PUT /api/bestand` abschließen → danach KEINE einzige
      Browser-/Client-Anfrage senden (`POST /api/planer-auto-ausloesen` und
      `GET /api/planer-auto-status` werden NIE gerufen) → Server plant über
      Scheduler + Rechenpool automatisch und speichert `planer-auto/entwurf-*.json`
      mit `herkunft: "centric-auto-entwurf"`, `veroeffentlicht: false`,
      `uebernommen: false`, 0 Regelverletzungen; `abweichungen`/`freigaben`/
      `angeheftet` im Rohbestand bleiben unberührt.
   2. Gegenprobe ohne Opt-in (Standard `"knopfdruck"` bzw. unzulässiger Wert
      `"vollautomatisch"` → fail-closed `"aus"`): 0 Aufgaben, 0 Entwürfe.
   3. Gegenprobe nach Server-Neustart (SIGTERM + neuer `server.mjs`-Prozess auf
      demselben Store, 0 HTTP-Anfragen): fertige Aufgabe bleibt strikt
      idempotent (`aufgabeId`, `erzeugtAm`, `aktualisiertMs` unverändert);
      eine vor dem Absturz in `laeuft` hängende Aufgabe wird durch
      `planerAutoErholen` automatisch zu Ende geplant; ein vorab angelegter
      Opt-in-Raum ohne jemals gesendetes `PUT /api/bestand` wird durch den
      periodischen `planerAutoSweep` automatisch entdeckt und geplant.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import {
  AUTO_HERKUNFT,
  AUTO_STATE_KEY,
  AUTO_ENTWURF_PRAEFIX,
  autoHorizontMonate,
} from "../server/lib/planer-auto.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HEUTE = betriebstag(new Date());
const HORIZONT = autoHorizontMonate(HEUTE.slice(0, 7), 2);
const YM = HORIZONT[1];
const ANGEHEFTET_KEY = `p1|${YM}-02`;

const RAUM_AUTO = "p0a-auto-einrichtung";
const RAUM_OHNE_OPTIN = "p0a-alt-ohne-optin";
const RAUM_UNGUELTIG = "p0a-modus-vollauto-failclosed";
const RAUM_SWEEP = "p0a-auto-sweep-seed";
const RAUM_CRASH = "p0a-auto-crash-recover";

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

async function warteAuf(fn, { timeoutMs = 25000, intervallMs = 200, beschreibung = "Bedingung" } = {}) {
  const ende = Date.now() + timeoutMs;
  let letzter = null;
  while (Date.now() < ende) {
    try {
      const res = await fn();
      if (res) return res;
    } catch (e) {
      letzter = e;
    }
    await warte(intervallMs);
  }
  throw new Error(`Timeout bei ${beschreibung}${letzter ? `: ${letzter.message}` : ""}`);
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
      "content-type": "application/json",
      origin: basis,
      "x-forwarded-for": naechsteIp(),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${JSON.stringify(r.data)}`);
  }
  return r.data.token;
}

function zufallscode() {
  return randomBytes(9).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "A").slice(0, 12);
}

function basisMandant({ id, modus = null, schalter = true, fertig = true, angeheftet = null } = {}) {
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  const personen = fertig ? [1, 2, 3, 4].map((i) => ({
    id: `p${i}`,
    vorname: `Vor${i}`,
    nachname: `Nach${i}`,
    rolle: i === 1 ? "leitung" : "mitarbeiter",
    bereich: "e1",
    eintritt: "2025-01-01",
    wochenstunden: 40,
    qualifikationen: [],
    imSchichtdienst: true,
  })) : [{
    id: "p1",
    vorname: "Vor1",
    nachname: "Nach1",
    rolle: "leitung",
    bereich: "e1",
    eintritt: "2025-01-01",
    wochenstunden: 40,
    qualifikationen: [],
    imSchichtdienst: true,
  }];
  const dienstarten = fertig ? [{
    id: "F",
    name: "Früh",
    start: "06:00",
    ende: "14:00",
    pause: 30,
    mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
  }] : [];
  return {
    id,
    name: `Betrieb ${id}`,
    bundesland: "NW",
    personen,
    einheiten: [{ id: "e1", name: "Station 1" }],
    dienstarten,
    qualifikationen: [],
    abwesenheiten: [],
    abweichungen: {},
    ...(angeheftet ? { angeheftet } : {}),
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: schalter, ...stempel },
        ...(modus ? { planerModus: { modus, ...stempel } } : {}),
      },
    },
  };
}

async function umgebungAnlegen() {
  const workDir = mkdtempSync(path.join(tmpdir(), "centric-p0a-autostart-"));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p0a</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const codes = {};

  const mitStore = async (fn) => {
    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    const altP = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = pfeffer;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return await fn(getStore({ name: "centric", consistency: "strong" }));
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
      if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
    }
  };

  await mitStore(async (store) => {
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    // 1. Raum für echte Einrichtung + Opt-in über PUT /api/bestand (startet noch leer ohne Dienstarten & ohne Modus)
    const mAutoRoh = basisMandant({ id: "b-auto", modus: null, schalter: false, fertig: false });
    await bestandSchreiben(store, RAUM_AUTO, { version: BESTAND_VERSION, mandanten: [mAutoRoh] }, { durch: "P0A-E2E" });
    codes[RAUM_AUTO] = zufallscode();
    await kontoSchreiben(store, ablageSchluessel(codes[RAUM_AUTO]), {
      name: "Leitung Auto",
      bestand: RAUM_AUTO,
      rolle: "leitung",
      person: "p1",
      betrieb: 0,
      mandantId: "b-auto",
      demo: false,
      angelegt: `${HEUTE}T06:00:00.000Z`,
    });

    // 2. Raum ohne Opt-in (Alt-Mandant: Standard "knopfdruck", startet auch unvollständig)
    const mAltRoh = basisMandant({ id: "b-alt", modus: null, schalter: true, fertig: false });
    await bestandSchreiben(store, RAUM_OHNE_OPTIN, { version: BESTAND_VERSION, mandanten: [mAltRoh] }, { durch: "P0A-E2E" });
    codes[RAUM_OHNE_OPTIN] = zufallscode();
    await kontoSchreiben(store, ablageSchluessel(codes[RAUM_OHNE_OPTIN]), {
      name: "Leitung Alt",
      bestand: RAUM_OHNE_OPTIN,
      rolle: "leitung",
      person: "p1",
      betrieb: 0,
      mandantId: "b-alt",
      demo: false,
      angelegt: `${HEUTE}T06:00:00.000Z`,
    });

    // 3. Raum mit unbekanntem Modus "vollautomatisch" → fail-closed ("aus"), 0 Auto-Planung
    const mUngueltig = basisMandant({ id: "b-ungueltig", modus: "vollautomatisch", schalter: true, fertig: true });
    await bestandSchreiben(store, RAUM_UNGUELTIG, { version: BESTAND_VERSION, mandanten: [mUngueltig] }, { durch: "P0A-E2E" });
  });

  let proc = null;
  let logs = [];
  const startServer = async () => {
    const port = await freierPort();
    const basis = `http://127.0.0.1:${port}`;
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
      CENTRIC_PLANER_AUTO_DEBOUNCE_MS: "0",
      CENTRIC_PLANER_AUTO_TAKT_MS: "250",
      CENTRIC_PLANER_AUTO_SWEEP_MS: "500",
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
    return { basis, port };
  };

  const stopServer = async () => {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* weg */ }
          res();
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(); });
      });
    }
  };

  const aufraeumen = async () => {
    await stopServer();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
  };

  return { codes, mitStore, startServer, stopServer, aufraeumen, getLogs: () => logs.join("") };
}

describe("P0-A Punkt 10 Echtserver-E2E: Autostart ohne Knopfdruck & ohne Browser", () => {
  let umg;
  let basis;
  let ersterAutoSchnappschuss;

  beforeAll(async () => {
    umg = await umgebungAnlegen();
    ({ basis } = await umg.startServer());
  }, 60000);

  afterAll(async () => {
    if (umg) await umg.aufraeumen();
  });

  it("1–2: Einrichtung abschließen → 0 weitere Browser-/Client-Anfragen → Server plant automatisch; ohne Opt-in 0 Läufe", async () => {
    // 1. Alt-Mandant ohne Opt-in schließt Einrichtung über PUT /api/bestand ab
    const tAlt = await anmelden(basis, umg.codes[RAUM_OHNE_OPTIN]);
    const gAlt = await api(basis, "/api/bestand", { token: tAlt });
    expect(gAlt.status).toBe(200);
    const mAltFertig = basisMandant({ id: "b-alt", modus: null, schalter: true, fertig: true });
    const pAlt = await api(basis, "/api/bestand", {
      methode: "PUT",
      token: tAlt,
      body: { bestand: { ...gAlt.data.bestand, mandanten: [mAltFertig] }, etag: gAlt.data.etag, durch: "Einrichtung Alt" },
    });
    expect(pAlt.status).toBe(200);

    // 2. Opt-in-Mandant schließt Einrichtung + planerModus === "automatisch" über PUT /api/bestand ab
    const tAuto = await anmelden(basis, umg.codes[RAUM_AUTO]);
    const gAuto = await api(basis, "/api/bestand", { token: tAuto });
    expect(gAuto.status).toBe(200);
    const mAutoFertig = basisMandant({
      id: "b-auto",
      modus: "automatisch",
      schalter: true,
      fertig: true,
      angeheftet: { [ANGEHEFTET_KEY]: { am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" } },
    });
    mAutoFertig.abweichungen = { [ANGEHEFTET_KEY]: "F" };
    const pAuto = await api(basis, "/api/bestand", {
      methode: "PUT",
      token: tAuto,
      body: { bestand: { ...gAuto.data.bestand, mandanten: [mAutoFertig] }, etag: gAuto.data.etag, durch: "Einrichtung Auto" },
    });
    expect(pAuto.status, JSON.stringify(pAuto.data)).toBe(200);

    // Ab hier: KEINE einzige weitere HTTP-/Browser-Anfrage! Nur noch direkte Ablageprüfung.
    const keyAuto = `${RAUM_AUTO}|b-auto|${YM}`;
    const aufgabeAuto = await warteAuf(async () => {
      const state = await umg.mitStore((s) => s.get(AUTO_STATE_KEY, { type: "json" }));
      const a = state && state.aufgaben ? state.aufgaben[keyAuto] : null;
      return a && a.zustand === "entwurf_bereit" && a.ergebnisRef ? a : null;
    }, { beschreibung: `automatischer Entwurf für ${keyAuto}` });

    expect(aufgabeAuto.aufgabeId).toMatch(/^auto-[0-9a-f]{24}$/);
    const entwurf = await umg.mitStore((s) => s.get(aufgabeAuto.ergebnisRef, { type: "json" }));
    expect(aufgabeAuto.gesetztAnzahl, JSON.stringify({ status: entwurf?.status, offen0: entwurf?.offen?.[0], voraussetzungen: entwurf?.voraussetzungen, rang: entwurf?.rang, ausgeschlossen: entwurf?.ausgeschlosseneIds, reife: entwurf?.reife })).toBeGreaterThan(0);
    expect(entwurf).toBeTruthy();
    expect(entwurf.herkunft).toBe(AUTO_HERKUNFT);
    expect(entwurf.veroeffentlicht).toBe(false);
    expect(entwurf.uebernommen).toBe(false);
    expect(entwurf.gesetzt.length).toBeGreaterThan(0);
    expect(entwurf.gesetzt.some((g) => g.personId === "p1" && g.datum === `${YM}-02`)).toBe(false);
    expect(entwurf.rang.gesetz).toBe(0);
    expect(entwurf.rang.muss).toBe(0);

    // Rohbestand (abweichungen, freigaben, angeheftet) bleibt unberührt
    const rohNach = await umg.mitStore(async (s) => {
      const { bestandLesenStreng } = await import("../server/lib/bestand.mjs");
      return (await bestandLesenStreng(s, RAUM_AUTO)).bestand.mandanten[0];
    });
    expect(rohNach.abweichungen).toEqual({ [ANGEHEFTET_KEY]: "F" });
    expect(rohNach.freigaben).toEqual({});
    expect(rohNach.angeheftet).toHaveProperty(ANGEHEFTET_KEY);

    ersterAutoSchnappschuss = {
      aufgabeId: aufgabeAuto.aufgabeId,
      erzeugtAm: entwurf.erzeugtAm,
      aktualisiertMs: aufgabeAuto.aktualisiertMs,
      ergebnisRef: aufgabeAuto.ergebnisRef,
    };

    // Gegenprobe: Alt-Mandant ohne Opt-in und "vollautomatisch" (fail-closed) → 0 Läufe, 0 Entwürfe
    await warte(1200);
    const pruefNegativ = await umg.mitStore(async (s) => {
      const state = (await s.get(AUTO_STATE_KEY, { type: "json" })) || { version: 1, aufgaben: {} };
      const keys = state && state.aufgaben ? Object.keys(state.aufgaben) : [];
      const entwuerfe = await s.list({ prefix: AUTO_ENTWURF_PRAEFIX });
      return { keys, entwurfCount: (entwuerfe.blobs || []).length };
    });
    expect(pruefNegativ.keys.some((k) => k.startsWith(`${RAUM_OHNE_OPTIN}|`))).toBe(false);
    expect(pruefNegativ.keys.some((k) => k.startsWith(`${RAUM_UNGUELTIG}|`))).toBe(false);
    expect(pruefNegativ.entwurfCount).toBe(HORIZONT.length);
  }, 60000);

  it("3: Neustart-Idempotenz, Absturz-Erholung (`laeuft` → fertig) & Sweep für vorab angelegten Opt-in-Raum (0 HTTP-Anfragen)", async () => {
    await umg.stopServer();

    await umg.mitStore(async (s) => {
      const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
      // Vorab angelegter Opt-in-Raum (nie PUT /api/bestand gesehen) → wird vom Sweep entdeckt
      await bestandSchreiben(s, RAUM_SWEEP, {
        version: BESTAND_VERSION,
        mandanten: [basisMandant({ id: "b-sweep", modus: "automatisch", schalter: true, fertig: true })],
      }, { durch: "Seed Sweep" });

      // Vor Absturz in `laeuft` hängende Aufgabe → wird von planerAutoErholen gerettet
      await bestandSchreiben(s, RAUM_CRASH, {
        version: BESTAND_VERSION,
        mandanten: [basisMandant({ id: "b-crash", modus: "automatisch", schalter: true, fertig: true })],
      }, { durch: "Seed Crash" });
      const state = (await s.get(AUTO_STATE_KEY, { type: "json" })) || { version: 1, aufgaben: {} };
      state.aufgaben[`${RAUM_CRASH}|b-crash|${YM}`] = {
        raum: RAUM_CRASH,
        mandantId: "b-crash",
        ym: YM,
        ausloeser: "aenderung",
        zustand: "laeuft",
        erstMs: Date.now() - 10_000,
        faelligAb: Date.now() - 5_000,
        versuche: 0,
        letzterFehler: null,
        aktualisiertMs: Date.now() - 5_000,
        aktualisiertAm: new Date(Date.now() - 5_000).toISOString(),
      };
      await s.setJSON(AUTO_STATE_KEY, state);
    });

    // Neuer server.mjs-Prozess auf demselben Store — 0 Client-/Browser-Anfragen!
    await umg.startServer();

    const keyAuto = `${RAUM_AUTO}|b-auto|${YM}`;
    const keySweep = `${RAUM_SWEEP}|b-sweep|${YM}`;
    const keyCrash = `${RAUM_CRASH}|b-crash|${YM}`;

    const fertig = await warteAuf(async () => {
      const state = await umg.mitStore((s) => s.get(AUTO_STATE_KEY, { type: "json" }));
      const aSweep = state && state.aufgaben ? state.aufgaben[keySweep] : null;
      const aCrash = state && state.aufgaben ? state.aufgaben[keyCrash] : null;
      if (aSweep && aSweep.zustand === "entwurf_bereit" && aSweep.ergebnisRef
        && aCrash && aCrash.zustand === "entwurf_bereit" && aCrash.ergebnisRef) {
        return { state, aSweep, aCrash };
      }
      return null;
    }, { beschreibung: "Sweep-Entwurf und Crash-Erholung nach Server-Neustart" });

    // Nachweis: Sweep-Entwurf & Crash-Erholung ohne HTTP-Anfrage fertiggestellt
    expect(fertig.aSweep.gesetztAnzahl, JSON.stringify(fertig.aSweep)).toBeGreaterThan(0);
    expect(fertig.aCrash.gesetztAnzahl, JSON.stringify(fertig.aCrash)).toBeGreaterThan(0);

    // Nachweis: Bereits geplante Aufgabe aus Lauf 1 blieb strikt idempotent (kein Neu-Rechnen, kein Überschreiben)
    await warte(1000);
    const nachPruef = await umg.mitStore(async (s) => {
      const state = (await s.get(AUTO_STATE_KEY, { type: "json" })) || { version: 1, aufgaben: {} };
      const aAuto = state.aufgaben[keyAuto];
      const entwurfAuto = await s.get(aAuto.ergebnisRef, { type: "json" });
      return { aAuto, entwurfAuto, alleKeys: Object.keys(state.aufgaben) };
    });
    expect(nachPruef.aAuto.aufgabeId).toBe(ersterAutoSchnappschuss.aufgabeId);
    expect(nachPruef.aAuto.aktualisiertMs).toBe(ersterAutoSchnappschuss.aktualisiertMs);
    expect(nachPruef.entwurfAuto.erzeugtAm).toBe(ersterAutoSchnappschuss.erzeugtAm);

    // Alt-Mandant ohne Opt-in und "vollautomatisch" bleiben weiterhin komplett unangetastet
    expect(nachPruef.alleKeys.some((k) => k.startsWith(`${RAUM_OHNE_OPTIN}|`))).toBe(false);
    expect(nachPruef.alleKeys.some((k) => k.startsWith(`${RAUM_UNGUELTIG}|`))).toBe(false);
  }, 60000);
});
