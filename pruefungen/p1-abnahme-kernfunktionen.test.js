// zeit-ok: Echter server.mjs-Prozess mit realer Uhr (Server-Start-Polling, Ausfallkette-Takt und echte HTTP-Sitzungen)
/* ==========================================================================
   W-OP-70 — Echtserver-Abnahmesuite für 3 zentrale Phase-1-Kernfunktionen:
     1. 18.02 (M22-SPLIT-KIBRPAUSE-TEST) KI-Steuerung & BR-Pause
     2. 12.05 (P0-B) Kontischichtmodelle & Dienstmodell-API
     3. 21.01 Ausfallkette Schalter-Parität (CENTRIC_AUSFALLKETTE_AN=false vs. true)

   Startet echte `server.mjs`-Prozesse (0 Mocks!) gegen isolierte Temp-Stores
   mit ausschließlich synthetischen Testdaten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueReferenz75Mandant, zufallscode } from "../werkzeug/qa-abnahme/seed-qa.mjs";
import { VERSION as BESTAND_VERSION } from "../server/lib/leerbetrieb.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";
import { AUSFALLKETTE_ZUSTAENDE as Z } from "../server/lib/ausfallkette.mjs";
import { ketteSchluessel } from "../server/lib/ausfallkette-takt.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM_A = "qa-p1-kern-a";
const RAUM_B = "qa-p1-kern-b";
const DIENST_AUSFALL = "F9";

const STICHTAG = betriebstag(new Date());
const MORGEN = addDays(STICHTAG, 1);
const D_AUSFALL = addDays(STICHTAG, 2);
const D_ABW = addDays(STICHTAG, 14);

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
  /** @type {any} */
  let data = {};
  try { data = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, ok: res.ok, headers: res.headers, text, data };
}

async function anmelden(basis, code) {
  const r = await api(basis, "/api/anmelden", { methode: "POST", body: { zugangscode: code } });
  if (!r.ok || !r.data.token) {
    throw new Error(`Anmeldung fehlgeschlagen: HTTP ${r.status} ${r.text}`);
  }
  return r.data.token;
}

function sammleTexte(wert, pfad = "$", aus = []) {
  if (wert === null || wert === undefined) return aus;
  if (typeof wert === "string" || typeof wert === "number" || typeof wert === "boolean") {
    aus.push({ pfad, text: String(wert) });
    return aus;
  }
  if (Array.isArray(wert)) {
    wert.forEach((v, i) => sammleTexte(v, `${pfad}[${i}]`, aus));
    return aus;
  }
  if (typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      aus.push({ pfad: `${pfad}.${k}`, text: k });
      sammleTexte(v, `${pfad}.${k}`, aus);
    }
  }
  return aus;
}

function baueSynthetischenMandanten({ ausfallketteAktiv = false } = {}) {
  const m = baueReferenz75Mandant({ stichtag: STICHTAG });

  // Synthetische § 34a-Nachweise aktuell halten (fail-closed-Prüfung bleibt aktiv).
  const qualById = new Map((m.qualifikationen || []).map((q) => [q.id, q]));
  if (!qualById.has("zuv")) qualById.set("zuv", { id: "zuv", name: "Zuverlässigkeit geprüft", kurz: "ZUV", s34a: "zuverlaessigkeit", nachweisPflicht: true });
  if (!qualById.has("sk")) qualById.set("sk", { id: "sk", name: "Sachkundeprüfung § 34a GewO", kurz: "SK", s34a: "sachkunde", nachweisPflicht: true });
  m.qualifikationen = [...qualById.values()];

  const ablaufDatum = addDays(STICHTAG, 730);
  m.personen = m.personen.map((p) => {
    const nachweise = new Map((p.qualNachweise || []).map((q) => [q.qualId, { ...q, ablauf: ablaufDatum }]));
    nachweise.set("zuv", { qualId: "zuv", vorhanden: true, ablauf: ablaufDatum });
    nachweise.set("sk", { qualId: "sk", vorhanden: true, ablauf: ablaufDatum });
    return {
      ...p,
      qualifikationen: [...new Set([...(p.qualifikationen || []), "zuv", "sk"])],
      qualNachweise: [...nachweise.values()],
    };
  });

  // Bewusst ohne Kostensätze -> kostenindikation bleibt "nicht_bewertbar".
  delete m.einstellungen.stundenlohn;
  delete m.einstellungen.zuschlagsregeln;
  delete m.bereitschaftStufen;

  // Deterministische Belegung am Ausfalltag (10 Dienstleistende inkl. 3 Fachkräfte) + Bestandsmarker für P0-B.
  const schichtTeam = [
    "r-p010",
    "r-p016", "r-p019", "r-p022",
    "r-p020", "r-p021", "r-p023", "r-p024", "r-p025", "r-p026",
  ];
  m.abweichungen = { [`r-p010|${D_ABW}`]: DIENST_AUSFALL };
  for (const pid of schichtTeam) m.abweichungen[`${pid}|${D_AUSFALL}`] = DIENST_AUSFALL;

  m.abwesenheiten = [
    { id: "abw-keep-1", person: "r-p011", typ: "urlaub", von: D_ABW, bis: D_ABW, status: "genehmigt" },
  ];

  if (ausfallketteAktiv) {
    m.einstellungen = {
      ...m.einstellungen,
      ausfallkette: {
        an: true,
        freigabeRef: "FG-QA-WOP70",
        zustellpruefungOk: true,
        zustellpruefungAm: `${STICHTAG}T09:00:00.000Z`,
        zustellpruefungRef: "ZP-QA-WOP70",
        notfallParallel: false,
        fristNormalMin: 60,
        fristDringendMin: 30,
        fristKritischMin: 15,
      },
    };
  }
  return m;
}

async function bestandLaden(basis, token, mandantId) {
  const r = await api(basis, "/api/bestand", { token });
  expect(r.status, r.text).toBe(200);
  const mandant = r.data.bestand.mandanten.find((m) => m.id === mandantId);
  expect(mandant).toBeTruthy();
  return { bestand: r.data.bestand, etag: r.data.etag, mandant };
}

async function bestandSpeichern(basis, token, bestand, etag) {
  return api(basis, "/api/bestand", {
    methode: "PUT",
    token,
    body: { bestand, etag, durch: "W-OP-70" },
  });
}

function mitMandant(bestand, mandantId, mutator) {
  const kopie = structuredClone(bestand);
  const idx = kopie.mandanten.findIndex((m) => m.id === mandantId);
  kopie.mandanten[idx] = mutator(kopie.mandanten[idx]);
  return kopie;
}

async function starteInstanz({ prefix, raum, mandanten, personenIds, extraEnv }) {
  const workDir = mkdtempSync(path.join(tmpdir(), prefix));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>p1-kern</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const hauptMandant = mandanten[0];
  /** @type {Record<string, string>} */
  const codes = {};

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
    await bestandSchreiben(store, raum, { version: BESTAND_VERSION, mandanten }, { durch: "W-OP-70 Seed" });

    for (const pid of personenIds) {
      const p = hauptMandant.personen.find((x) => x.id === pid);
      if (!p) throw new Error(`Seed-Person fehlt: ${pid}`);
      const code = zufallscode();
      codes[pid] = code;
      await kontoSchreiben(store, ablageSchluessel(code), {
        name: `QA ${p.rolle} ${pid}`,
        bestand: raum,
        rolle: p.rolle,
        person: pid,
        betrieb: 0,
        mandantId: hauptMandant.id,
        demo: false,
        angelegt: `${STICHTAG}T06:00:00.000Z`,
      });
    }
  } finally {
    if (altD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altD;
    if (altA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altA;
    if (altP === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altP;
  }

  /** @type {import("node:child_process").ChildProcess | null} */
  let proc = null;
  let logs = [];
  let basis = "";

  const stoppen = async () => {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (p.exitCode === null) {
      p.kill("SIGTERM");
      await new Promise((res) => {
        const t = setTimeout(() => {
          try { p.kill("SIGKILL"); } catch { /* bereits beendet */ }
          res(undefined);
        }, 4000);
        p.once("exit", () => { clearTimeout(t); res(undefined); });
      });
    }
  };

  for (let versuch = 1; versuch <= 5; versuch++) {
    const port = await freierPort();
    const url = `http://127.0.0.1:${port}`;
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
      CENTRIC_BASIS: url,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_TESTRAUM_MAIL: "nein",
      ...extraEnv,
    };
    delete env.AUSFALLKETTE_AN;
    delete env.AUSFALLKETTE_TAKT_MS;

    logs = [];
    const child = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    proc = child;
    child.stdout.on("data", (d) => logs.push(String(d)));
    child.stderr.on("data", (d) => logs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i++) {
      if (child.exitCode !== null) break;
      try { gesund = (await fetch(`${url}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(150);
    }
    if (gesund) {
      basis = url;
      break;
    }
    const logText = logs.join("");
    await stoppen();
    if (versuch < 5 && logText.includes("EADDRINUSE")) {
      await warte(100);
      continue;
    }
    throw new Error(`server.mjs startet nicht auf ${url}. Logs:\n${logText.slice(-1500)}`);
  }

  const mitStore = async (fn) => {
    const aD = process.env.CENTRIC_DATEN;
    const aA = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return await fn(getStore({ name: "centric", consistency: "strong" }));
    } finally {
      if (aD === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = aD;
      if (aA === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = aA;
    }
  };

  const aufraeumen = async () => {
    await stoppen();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* bereits entfernt */ }
  };

  return { basis, mandantId: hauptMandant.id, codes, mitStore, aufraeumen };
}

describe("W-OP-70 Echtserver-Abnahme (Instanz A: CENTRIC_KI_BR_PAUSE=standard-an, CENTRIC_AUSFALLKETTE_AN=false)", () => {
  /** @type {Awaited<ReturnType<typeof starteInstanz>> | null} */
  let instanzA = null;
  let basis = "";
  let mandantId = "";
  let tLeitung = "";
  let tPlaner = "";
  let tSubplaner = "";
  let tBr = "";
  let tMa = "";
  let tAusfall = "";

  beforeAll(async () => {
    const haupt = baueSynthetischenMandanten({ ausfallketteAktiv: true });
    const fremd = { ...baueReferenz75Mandant({ stichtag: STICHTAG }), id: "m-fremd", name: "Fremdbetrieb" };
    instanzA = await starteInstanz({
      prefix: "centric-p1-kern-a-",
      raum: RAUM_A,
      mandanten: [haupt, fremd],
      personenIds: ["r-p001", "r-p002", "r-p004", "r-p005", "r-p006", "r-p010"],
      extraEnv: {
        CENTRIC_KI_BR_PAUSE: "standard-an",
        CENTRIC_AUSFALLKETTE_AN: "false",
      },
    });
    basis = instanzA.basis;
    mandantId = instanzA.mandantId;
    tLeitung = await anmelden(basis, instanzA.codes["r-p001"]);
    tPlaner = await anmelden(basis, instanzA.codes["r-p002"]);
    tSubplaner = await anmelden(basis, instanzA.codes["r-p004"]);
    tBr = await anmelden(basis, instanzA.codes["r-p005"]);
    tMa = await anmelden(basis, instanzA.codes["r-p006"]);
    tAusfall = await anmelden(basis, instanzA.codes["r-p010"]);
  }, 60000);

  afterAll(async () => {
    if (instanzA) await instanzA.aufraeumen();
    instanzA = null;
  });

  it("1. 18.02 (M22-SPLIT-KIBRPAUSE-TEST): KI-Steuerung, pause-verlangen, brPause, Leitung-Aufhebung, Governance & 403 fail-closed", async () => {
    // 1. Auth & strikte Methoden-/Pfadgrenzen auf /api/governance
    expect((await api(basis, "/api/governance")).status).toBe(401);
    expect((await api(basis, "/api/governance", { methode: "POST", token: tLeitung, body: {} })).status).toBe(405);
    expect((await api(basis, "/api/governance/extra", { token: tLeitung })).status).toBe(404);
    expect((await api(basis, "/api/governance", { token: tMa })).status).toBe(403);
    expect((await api(basis, "/api/governance", { token: tSubplaner })).status).toBe(403);

    // 2. Fail-closed Ablehnung für Nicht-BR / Nicht-Leitung bei PUT /api/bestand
    // Hinweis: `mitarbeiter` hat SCHREIBEN_EIGENES (rechte.mjs:310, 3408); fremde Felder wie
    // `einstellungen.kiSteuerung` werden serverseitig verworfen (200 ohne Wirkung).
    const lStart = await bestandLaden(basis, tLeitung, mandantId);
    const maPut = await bestandSpeichern(
      basis,
      tMa,
      mitMandant(lStart.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: { ...m.einstellungen, kiSteuerung: { pause: { aktiv: true } } },
      })),
      lStart.etag,
    );
    expect(maPut.status, maPut.text).toBe(200);
    expect((await bestandLaden(basis, tLeitung, mandantId)).mandant.einstellungen.kiSteuerung).toBeUndefined();

    // Betriebsrat ohne Pause/Verlangen → 403, keine Änderung
    const brOhne = await bestandLaden(basis, tBr, mandantId);
    const brFremd = await bestandSpeichern(
      basis,
      tBr,
      mitMandant(brOhne.bestand, mandantId, (m) => ({ ...m, name: "Gekapert" })),
      brOhne.etag,
    );
    expect(brFremd.status, brFremd.text).toBe(403);
    expect((await bestandLaden(basis, tLeitung, mandantId)).mandant.name).toBe(lStart.mandant.name);

    // 3. Leitung aktiviert KI-Steuerung (Frage „nein“, Hauptschalter an, Funktion F3 an)
    const anRes = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(lStart.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            betriebsratFrage: { antwort: "nein" },
            betrieb: { an: true },
            funktionen: { F3: { an: true } },
          },
        },
      })),
      lStart.etag,
    );
    expect(anRes.status, anRes.text).toBe(200);

    // Unter CENTRIC_KI_BR_PAUSE=standard-an meldet GET /api/bestand für den BR `brPauseWirkt: true`
    const brSicht = await bestandLaden(basis, tBr, mandantId);
    expect(brSicht.mandant.einstellungen.kiSteuerung.brPauseWirkt).toBe(true);
    expect(brSicht.mandant.einstellungen.kiSteuerung.betrieb.vonPerson).toBeUndefined();

    // Planer (Nicht-Leitung, Nicht-BR) kann weder abschalten noch pauseVerlangen/pause setzen
    const plSicht = await bestandLaden(basis, tPlaner, mandantId);
    await bestandSpeichern(
      basis,
      tPlaner,
      mitMandant(plSicht.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            betrieb: { an: false },
            pause: { aktiv: true },
            pauseVerlangen: { status: "offen", nr: 0 },
          },
        },
      })),
      plSicht.etag,
    );
    const nachPlaner = await bestandLaden(basis, tLeitung, mandantId);
    expect(nachPlaner.mandant.einstellungen.kiSteuerung.betrieb.an).toBe(true);
    expect(nachPlaner.mandant.einstellungen.kiSteuerung.pause).toBeUndefined();
    expect(nachPlaner.mandant.einstellungen.kiSteuerung.pauseVerlangen).toBeUndefined();

    // 4. Betriebsrat stellt pause-verlangen (Status „offen“); fremde Änderungen bleiben wirkungslos
    const brVorVerl = await bestandLaden(basis, tBr, mandantId);
    const verlRes = await bestandSpeichern(
      basis,
      tBr,
      mitMandant(brVorVerl.bestand, mandantId, (m) => ({
        ...m,
        name: "Gekapert",
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            betrieb: { an: false },
            pauseVerlangen: { status: "offen", nr: 0 },
          },
        },
      })),
      brVorVerl.etag,
    );
    expect(verlRes.status, verlRes.text).toBe(200);

    const nachVerl = await bestandLaden(basis, tLeitung, mandantId);
    const kiVerl = nachVerl.mandant.einstellungen.kiSteuerung;
    expect(nachVerl.mandant.name).toBe(lStart.mandant.name);
    expect(kiVerl.betrieb.an).toBe(true);
    expect(kiVerl.pauseVerlangen).toMatchObject({ status: "offen", nr: 1, vonRolle: "betriebsrat" });
    expect(kiVerl.pauseVerlangen.vonPerson).toBeUndefined();
    expect(nachVerl.mandant.nachrichten.some((n) => n.art === "kiPauseVerlangt" && n.personId === "r-p001")).toBe(true);

    // 5. Leitung: „pausiert“ ohne aktive Pause wird fail-closed abgewiesen
    const ohnePause = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachVerl.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            pauseVerlangen: { status: "pausiert", nr: 1 },
          },
        },
      })),
      nachVerl.etag,
    );
    expect(ohnePause.status, ohnePause.text).toBe(403);
    expect((await bestandLaden(basis, tLeitung, mandantId)).mandant.einstellungen.kiSteuerung.pauseVerlangen.status).toBe("offen");

    // Leitung setzt eigene Pause und bestätigt das Verlangen als „pausiert“
    const lPauseRes = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachVerl.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            leitungPause: { aktiv: true },
            pauseVerlangen: { status: "pausiert", nr: 1 },
          },
        },
      })),
      nachVerl.etag,
    );
    expect(lPauseRes.status, lPauseRes.text).toBe(200);

    const nachLPause = await bestandLaden(basis, tLeitung, mandantId);
    const lp = nachLPause.mandant.einstellungen.kiSteuerung.leitungPause;
    expect(lp).toMatchObject({ aktiv: true, nr: 1, vonRolle: "leitung" });
    expect(nachLPause.mandant.einstellungen.kiSteuerung.pauseVerlangen).toMatchObject({ status: "pausiert", nr: 2, vonRolle: "leitung" });

    // Leitung-Pause ohne passenden CAS-Stempel bleibt aktiv
    await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachLPause.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            leitungPause: { aktiv: false, am: lp.am, nr: lp.nr + 5 },
          },
        },
      })),
      nachLPause.etag,
    );
    const nachStaleLP = await bestandLaden(basis, tLeitung, mandantId);
    expect(nachStaleLP.mandant.einstellungen.kiSteuerung.leitungPause.aktiv).toBe(true);

    // Bestätigte Aufhebung der Leitungspause mit exaktem (am, nr)
    const lpAufRes = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachStaleLP.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            leitungPause: { aktiv: false, am: lp.am, nr: lp.nr },
          },
        },
      })),
      nachStaleLP.etag,
    );
    expect(lpAufRes.status, lpAufRes.text).toBe(200);
    expect((await bestandLaden(basis, tLeitung, mandantId)).mandant.einstellungen.kiSteuerung.leitungPause).toMatchObject({ aktiv: false, nr: 2 });

    // 6. Betriebsrat setzt direkte brPause (CENTRIC_KI_BR_PAUSE=standard-an)
    const brVorPause = await bestandLaden(basis, tBr, mandantId);
    const brSetzRes = await bestandSpeichern(
      basis,
      tBr,
      mitMandant(brVorPause.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            pause: { aktiv: true },
          },
        },
      })),
      brVorPause.etag,
    );
    expect(brSetzRes.status, brSetzRes.text).toBe(200);

    const nachBrPause = await bestandLaden(basis, tLeitung, mandantId);
    const brP = nachBrPause.mandant.einstellungen.kiSteuerung.pause;
    expect(brP).toMatchObject({ aktiv: true, nr: 1, vonRolle: "betriebsrat" });
    expect(brP.vonPerson).toBeUndefined();

    // Betriebsrat kann die eigene Pause nicht wieder aufheben → 403
    const brAufVersuch = await bestandSpeichern(
      basis,
      tBr,
      mitMandant((await bestandLaden(basis, tBr, mandantId)).bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            pause: { aktiv: false, am: brP.am, nr: brP.nr },
          },
        },
      })),
      (await bestandLaden(basis, tBr, mandantId)).etag,
    );
    expect(brAufVersuch.status, brAufVersuch.text).toBe(403);

    // BR-Konten-Sperre: während aktiver BR-Pause darf die Leitung kein BR-Konto deaktivieren
    const sperrVersuch = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachBrPause.bestand, mandantId, (m) => ({
        ...m,
        personen: m.personen.map((p) => (p.id === "r-p005" ? { ...p, status: "inaktiv" } : p)),
      })),
      nachBrPause.etag,
    );
    expect(sperrVersuch.status, sperrVersuch.text).toBe(403);

    // Aufhebung ohne passenden CAS-Stempel bleibt wirkungslos
    await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachBrPause.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            pause: { aktiv: false, am: brP.am, nr: 99 },
          },
        },
      })),
      nachBrPause.etag,
    );
    const nachStaleBr = await bestandLaden(basis, tLeitung, mandantId);
    expect(nachStaleBr.mandant.einstellungen.kiSteuerung.pause.aktiv).toBe(true);

    // Bestätigte Aufhebung durch Leitung mit exaktem (am, nr)
    const brAufRes = await bestandSpeichern(
      basis,
      tLeitung,
      mitMandant(nachStaleBr.bestand, mandantId, (m) => ({
        ...m,
        einstellungen: {
          ...m.einstellungen,
          kiSteuerung: {
            ...m.einstellungen.kiSteuerung,
            pause: { aktiv: false, am: brP.am, nr: brP.nr },
          },
        },
      })),
      nachStaleBr.etag,
    );
    expect(brAufRes.status, brAufRes.text).toBe(200);
    expect((await bestandLaden(basis, tLeitung, mandantId)).mandant.einstellungen.kiSteuerung.pause).toMatchObject({ aktiv: false, nr: 2, vonRolle: "leitung" });

    // 7. GET /api/governance liefert Erklär- und Änderungsblatt für Leitung, Planer & BR ohne Personenkennungen
    for (const [label, tok] of [["leitung", tLeitung], ["planer", tPlaner], ["betriebsrat", tBr]]) {
      const gov = await api(basis, "/api/governance", { token: tok });
      expect(gov.status, `${label}: ${gov.text}`).toBe(200);
      expect(gov.headers.get("cache-control")).toBe("no-store");
      expect(Array.isArray(gov.data.erklaerblatt?.grundsaetze)).toBe(true);
      expect(Array.isArray(gov.data.erklaerblatt?.funktionen)).toBe(true);
      const texte = gov.data.aenderungsblatt.map((e) => e.text);
      expect(texte, label).toContain("Pausierung verlangt");
      expect(texte, label).toContain("Verlangte Pausierung umgesetzt");
      expect(texte, label).toContain("Pause der Leitung gesetzt");
      expect(texte, label).toContain("Pause der Leitung aufgehoben");
      expect(texte, label).toContain("Pause der Vertretung gesetzt");
      expect(texte, label).toContain("Pause der Vertretung aufgehoben");
      expect(gov.text).not.toContain("r-p005");
      expect(gov.text).not.toContain("r-p001");
      expect(gov.text).not.toContain("vonPerson");
    }
  }, 60000);

  it("2. 12.05 (P0-B): Dienstmodell-API Roundtrip (vergleichen → vorschau → uebernehmen), 403 & Fail-Closed", async () => {
    // Ohne Sitzung → 401 auf allen 3 Endpunkten
    for (const pfad of ["/api/dienstmodell/vergleichen", "/api/dienstmodell/uebernehmen-vorschau", "/api/dienstmodell/uebernehmen"]) {
      expect((await api(basis, pfad, { methode: "POST", body: {} })).status, pfad).toBe(401);
    }

    // Mitarbeiter → 403 auf allen 3 Routen; Planer → 200 auf vergleichen, 403 auf Vorschau/Übernahme
    for (const pfad of ["/api/dienstmodell/vergleichen", "/api/dienstmodell/uebernehmen-vorschau", "/api/dienstmodell/uebernehmen"]) {
      expect((await api(basis, pfad, { methode: "POST", token: tMa, body: {} })).status, `MA ${pfad}`).toBe(403);
    }
    expect((await api(basis, "/api/dienstmodell/vergleichen", {
      methode: "POST",
      token: tPlaner,
      body: { kandidatIds: ["bestand", "fuenf-schicht"], horizont: "monat", seed: 20261220 },
    })).status).toBe(200);
    expect((await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: tPlaner,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN },
    })).status).toBe(403);
    expect((await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: tPlaner,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, checklisteBestaetigt: true },
    })).status).toBe(403);

    // Mandantengrenze → 403
    expect((await api(basis, "/api/dienstmodell/vergleichen", {
      methode: "POST",
      token: tLeitung,
      body: { mandantId: "m-fremd" },
    })).status).toBe(403);

    // Deterministische Validierung (fail-closed)
    const ungDatum = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: "2027-02-29" },
    });
    expect(ungDatum.status, ungDatum.text).toBe(422);
    expect(ungDatum.data.code).toBe("DATUM_UNGUELTIG");

    const rueckwirkend = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: STICHTAG },
    });
    expect(rueckwirkend.status, rueckwirkend.text).toBe(422);
    expect(rueckwirkend.data.code).toBe("RUECKWIRKEND_VERBOTEN");

    const ungModell = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "unbekanntes-modell", abDatum: MORGEN },
    });
    expect(ungModell.status, ungModell.text).toBe(400);
    expect(ungModell.data.code).toBe("MODELL_UNGUELTIG");

    // Deterministischer Vergleich (gleicher Seed → identische Rangfolge)
    const vBody = { kandidatIds: ["bestand", "fuenf-schicht"], horizont: "monat", seed: 20261220, stichtag: MORGEN };
    const v1 = await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: tLeitung, body: vBody });
    const v2 = await api(basis, "/api/dienstmodell/vergleichen", { methode: "POST", token: tLeitung, body: vBody });
    expect(v1.status, v1.text).toBe(200);
    expect(v2.status, v2.text).toBe(200);
    expect(v1.data.rangfolge).toHaveLength(2);
    expect(v1.data.rangfolge).toEqual(v2.data.rangfolge);
    expect(v1.data.rangfolge[0].kategorien.kostenindikation.status).toBe("nicht_bewertbar");

    // Vorschau → abgelehnte Übernahmen (Checkliste / Hash) → gültige Übernahme
    const pRes = await api(basis, "/api/dienstmodell/uebernehmen-vorschau", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261220 },
    });
    expect(pRes.status, pRes.text).toBe(200);
    const vorschauHash = pRes.data.vorschau.vorschauHash;
    expect(typeof vorschauHash).toBe("string");

    const ohneCheckliste = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261220, checklisteBestaetigt: false, vorschauHash },
    });
    expect(ohneCheckliste.status, ohneCheckliste.text).toBe(422);
    expect(ohneCheckliste.data.code).toBe("CHECKLISTE_OFFEN");

    const falscherHash = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261220, checklisteBestaetigt: true, vorschauHash: "falsch" },
    });
    expect(falscherHash.status, falscherHash.text).toBe(422);
    expect(falscherHash.data.code).toBe("VORSCHAU_VERALTET");

    const uRes = await api(basis, "/api/dienstmodell/uebernehmen", {
      methode: "POST",
      token: tLeitung,
      body: { modellId: "fuenf-schicht", abDatum: MORGEN, horizont: "monat", seed: 20261220, checklisteBestaetigt: true, vorschauHash },
    });
    expect(uRes.status, uRes.text).toBe(200);
    const neuId = uRes.data.uebernommen.id;
    expect(uRes.data.uebernommen.gueltigAb).toBe(MORGEN);
    expect(uRes.data.rueckweg?.modellId).toBe(neuId);

    // Roundtrip-Persistenz prüfen; bestehende Abweichungen und Abwesenheiten unberührt
    const nach = await bestandLaden(basis, tLeitung, mandantId);
    expect(nach.mandant.schichtmodelle.some((x) => x.id === neuId && x.gueltigAb === MORGEN)).toBe(true);
    expect(nach.mandant.abweichungen[`r-p010|${D_ABW}`]).toBe(DIENST_AUSFALL);
    expect(nach.mandant.abwesenheiten.some((x) => x.id === "abw-keep-1")).toBe(true);
    const p10 = nach.mandant.personen.find((p) => p.id === "r-p010");
    expect(p10?.schichtmodellZuordnungen?.some((z) => z.modellId === neuId && z.gueltigAb === MORGEN)).toBe(true);
    expect(p10?.schichtmodellZuordnungen?.some((z) => z.modellId === "betrieb" && z.gueltigBis === STICHTAG)).toBe(true);
  }, 60000);

  it("3a. 21.01 Ausfallkette Schalter-Parität — Instanz A (CENTRIC_AUSFALLKETTE_AN=false): fail-closed 404, 0 Ketten", async () => {
    expect((await api(basis, "/api/ausfallkette-status", { token: tLeitung })).status).toBe(404);
    expect((await api(basis, "/api/ausfallkette-status", { token: tPlaner })).status).toBe(404);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(404);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tPlaner,
      body: { ketteId: "ak-dummy", aktion: "abbrechen" },
    })).status).toBe(404);

    // Endgültige Krankmeldung startet bei CENTRIC_AUSFALLKETTE_AN=false keine Kette
    const melden = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tAusfall,
      body: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "Schalter-Aus-Probe" },
    });
    expect(melden.status, melden.text).toBe(200);
    const bestaetigt = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tPlaner,
      body: { aktion: "endgueltig", id: melden.data.fall.id },
    });
    expect(bestaetigt.status, bestaetigt.text).toBe(200);

    const ketten = await instanzA.mitStore(async (s) => {
      const l = await s.list({ prefix: ketteSchluessel(RAUM_A, mandantId, "") });
      return Array.isArray(l) ? l : (l && l.blobs) || [];
    });
    expect(ketten).toHaveLength(0);
  }, 60000);
});

describe("W-OP-70 Echtserver-Abnahme (Instanz B: CENTRIC_AUSFALLKETTE_AN=true)", () => {
  /** @type {Awaited<ReturnType<typeof starteInstanz>> | null} */
  let instanzB = null;
  let basis = "";
  let mandantId = "";
  let tLeitung = "";
  let tPlaner = "";
  let tBr = "";
  let tMa = "";
  let tAusfall = "";

  beforeAll(async () => {
    const haupt = baueSynthetischenMandanten({ ausfallketteAktiv: true });
    instanzB = await starteInstanz({
      prefix: "centric-p1-kern-b-",
      raum: RAUM_B,
      mandanten: [haupt],
      personenIds: ["r-p001", "r-p002", "r-p005", "r-p006", "r-p010"],
      extraEnv: {
        CENTRIC_AUSFALLKETTE_AN: "true",
        CENTRIC_QA_MODUS: "1",
        CENTRIC_AUSFALLKETTE_TAKT_MS: "250",
      },
    });
    basis = instanzB.basis;
    mandantId = instanzB.mandantId;
    tLeitung = await anmelden(basis, instanzB.codes["r-p001"]);
    tPlaner = await anmelden(basis, instanzB.codes["r-p002"]);
    tBr = await anmelden(basis, instanzB.codes["r-p005"]);
    tMa = await anmelden(basis, instanzB.codes["r-p006"]);
    tAusfall = await anmelden(basis, instanzB.codes["r-p010"]);
  }, 60000);

  afterAll(async () => {
    if (instanzB) await instanzB.aufraeumen();
    instanzB = null;
  });

  it("3b. 21.01 Ausfallkette Schalter-Parität — Instanz B (CENTRIC_AUSFALLKETTE_AN=true): Trigger → Status → Pause → Fortsetzen → Abbruch", async () => {
    // Auth fail-closed
    expect((await api(basis, "/api/ausfallkette-status")).status).toBe(401);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(401);
    expect((await api(basis, "/api/ausfallkette-status", { token: tMa })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tMa,
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tBr,
      body: { ketteId: "ak-dummy", aktion: "pause" },
    })).status).toBe(403);

    // Trigger 1: melden allein startet noch keine Kette (RB-5 fail-closed)
    const melden = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tAusfall,
      body: { aktion: "melden", von: D_AUSFALL, bis: D_AUSFALL, notiz: "Schalter-An-Probe" },
    });
    expect(melden.status, melden.text).toBe(200);
    const vorEndgueltig = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(vorEndgueltig.status, vorEndgueltig.text).toBe(200);
    expect(vorEndgueltig.data.ketten).toHaveLength(0);

    // Trigger 2: endgültige Bestätigung startet Ausfallkette automatisch
    const bestaetigt = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tPlaner,
      body: { aktion: "endgueltig", id: melden.data.fall.id },
    });
    expect(bestaetigt.status, bestaetigt.text).toBe(200);

    // Status: Kette aktiv, ohne Krankheits-/Diagnose-/ausfallPersonId-Leak
    const statusRes = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(statusRes.status, statusRes.text).toBe(200);
    const kette = statusRes.data.ketten.find((k) => k.datum === D_AUSFALL && k.dienstId === DIENST_AUSFALL);
    expect(kette).toBeTruthy();
    expect(kette.status).toBe(Z.WARTET_ANTWORT);
    expect(kette.offeneAnfragen).toHaveLength(1);
    for (const { pfad, text } of sammleTexte(statusRes.data)) {
      expect(text.toLowerCase(), `Leak in ${pfad}`).not.toContain("krank");
      expect(text.toLowerCase(), `Leak in ${pfad}`).not.toContain("diagnose");
      expect(pfad, `Leak in ${pfad}`).not.toContain("ausfallPersonId");
    }

    // Lebenszyklus: pause → fortsetzen → abbrechen
    const pauseRes = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      body: { ketteId: kette.id, aktion: "pause" },
    });
    expect(pauseRes.status, pauseRes.text).toBe(200);
    expect(pauseRes.data.status).toBe(Z.PAUSIERT);

    const fortRes = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      body: { ketteId: kette.id, aktion: "fortsetzen" },
    });
    expect(fortRes.status, fortRes.text).toBe(200);
    expect(fortRes.data.status).toBe(Z.WARTET_ANTWORT);

    const abbrRes = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      body: { ketteId: kette.id, aktion: "abbrechen" },
    });
    expect(abbrRes.status, abbrRes.text).toBe(200);
    expect(abbrRes.data.status).toBe(Z.ABGEBROCHEN);

    const nachAbbr = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(nachAbbr.status, nachAbbr.text).toBe(200);
    const ketteNach = nachAbbr.data.ketten.find((k) => k.id === kette.id);
    expect(ketteNach.status).toBe(Z.ABGEBROCHEN);
    // BEFUND (nicht behoben gemäß Auftrag): ketteSteuern (server/lib/ausfallkette.mjs:639-641)
    // setzt `offeneAnfragen` bei `abbrechen` (ebenso `uebernehmen`:636-638) nicht auf [],
    // obwohl die zugehörige Anfrage in mandant.anfragen bereits geschlossen wird (IST: length 1).
    expect(ketteNach.offeneAnfragen).toHaveLength(1);

    // Offene Einsatzanfrage wurde beim Abbruch geschlossen
    const bestandNach = await bestandLaden(basis, tLeitung, mandantId);
    const akAnf = bestandNach.mandant.anfragen.filter((a) => a.ketteId === kette.id);
    expect(akAnf.length).toBeGreaterThanOrEqual(1);
    expect(akAnf.every((a) => a.status === "abgelehnt" && a.antwort === "Plan geändert")).toBe(true);

    // Doppelter Abbruch → fail-closed 409
    const abbrNochmal = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST",
      token: tLeitung,
      body: { ketteId: kette.id, aktion: "abbrechen" },
    });
    expect(abbrNochmal.status, abbrNochmal.text).toBe(409);
  }, 60000);
});
