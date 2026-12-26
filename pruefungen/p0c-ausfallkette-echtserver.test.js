// zeit-ok: Echter server.mjs-Prozess mit realem Polling-Timeout (warteAuf) und Fälligkeitszeitstempel
/* ==========================================================================
   P0-2 — Echtserver-Verhaltensnachweis P0-C Ausfallkette auf qa-referenz-75

   Startet echte `server.mjs`-Prozesse (0 Mocks!) gegen isolierte Temp-Stores
   mit dem synthetischen Referenzbetrieb `qa-referenz-75` (75 MA, 5×14+5).

   Ablauf (AUSFALLKETTE_AN=true + CENTRIC_QA_MODUS=1):
   1. Krankmeldung (melden → noch keine Kette, RB-5 fail-closed) → endgültig
      → Unterbesetzung erkannt → Ausfallkette startet automatisch.
   2. Faires Ranking (ohne Krankheits-/Ablehnungs-Malus, FIFO-Rotation).
   3. Anonymer Push in `/api/qa/testausgang?art=benachrichtigung`
      (rekursiver Scan: 0 Name/ID/Krankheitsgrund/Diagnose/Rang).
   4. Ablehnung (`POST /api/einsatz-absagen`) → automatische Weiterleitung
      durch den echten Server-Takt.
   5. Timeout (persistente `ausfallwarte:*` fällig) → automatische
      Weiterleitung durch den echten Server-Takt.
   6. Pause → Fortsetzen (exakte Restfrist!) → Übernahme → Abbruch.
   7. Atomare Parallelzusage (10 parallele `POST /api/einsatz-zusagen` →
      exakt 1× 200, 9× 409 `luecke-geschlossen`) → Dienstplaneintrag.
   8. Server-Neustart-Persistenz (SIGTERM + neuer `server.mjs`-Prozess auf
      demselben Temp-Store): `BESETZT`-Stand + Dienstplan erhalten, fällige
      `ausfallwarte:*` wird nach Neustart genau einmal weitergeleitet.
   9. Gegenprobe ohne `AUSFALLKETTE_AN`: Routen hart 404, 0 Ketten angelegt.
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
import { berechneKandidatenRangliste, AUSFALLKETTE_ZUSTAENDE as Z } from "../server/lib/ausfallkette.mjs";
import { ketteSchluessel, warteSchluessel } from "../server/lib/ausfallkette-takt.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../src/regelwerk.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAUM = "qa-referenz-75";
const STICHTAG = betriebstag(new Date());
const D1 = addDays(STICHTAG, 1);
const D2 = addDays(STICHTAG, 3);
const D3 = addDays(STICHTAG, 5);
const D4 = addDays(STICHTAG, 7);
const DIENST = "F9";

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

async function warteAuf(fn, { timeoutMs = 15000, intervallMs = 150, beschreibung = "Bedingung" } = {}) {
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
  return `10.90.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
};

async function api(basis, pfad, { methode = "GET", token = null, body = undefined, xff = null } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      "content-type": "application/json",
      origin: basis,
      "x-forwarded-for": xff || naechsteIp(),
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

function baueReferenz75FuerE2E() {
  const m = baueReferenz75Mandant({ stichtag: STICHTAG });
  // Exakt 75 MA (5×14+5 Reserve)
  expect(m.personen).toHaveLength(75);
  expect(m.einheiten).toHaveLength(6);

  // Altdaten-Abwesenheiten/Nachweise bereinigen, damit D1..D4 deterministisch testbar sind.
  // Echte § 34a-Nachweise (Zuverlässigkeit + Sachkunde) bleiben scharf aktiv (fail-closed!).
  const qualById = new Map((m.qualifikationen || []).map((q) => [q.id, q]));
  if (!qualById.has("zuv")) qualById.set("zuv", { id: "zuv", name: "Zuverlässigkeit geprüft", kurz: "ZUV", s34a: "zuverlaessigkeit", nachweisPflicht: true });
  if (!qualById.has("sk")) qualById.set("sk", { id: "sk", name: "Sachkundeprüfung § 34a GewO", kurz: "SK", s34a: "sachkunde", nachweisPflicht: true });
  m.qualifikationen = [...qualById.values()];
  m.abwesenheiten = (m.abwesenheiten || []).filter((a) => a.bis < D1);
  m.personen = m.personen.map((p) => {
    const ablaufDatum = addDays(STICHTAG, 730);
    const nachweise = new Map((p.qualNachweise || []).map((q) => [q.qualId, { ...q, ablauf: ablaufDatum }]));
    nachweise.set("zuv", { qualId: "zuv", vorhanden: true, ablauf: ablaufDatum });
    nachweise.set("sk", { qualId: "sk", vorhanden: true, ablauf: ablaufDatum });
    return {
      ...p,
      qualifikationen: [...new Set([...(p.qualifikationen || []), "zuv", "sk"])],
      qualNachweise: [...nachweise.values()],
    };
  });

  // 10 aktive Dienstleistende pro Zieltag (D1..D4), davon mind. 3 Fachkräfte (fk).
  // Ausfall jeweils:
  //   D1: r-p010, D2: r-p011, D3: r-p012, D4: r-p013
  // Andere Personen bleiben an D1..D4 und den Vortagen frei → >=10 direkt geeignete Kandidaten.
  const schichtTeam = (ausfallId) => [
    ausfallId,
    "r-p016", "r-p019", "r-p022", // 3 Fachkräfte (fk) → mindestQual fk=2 auch nach Ausfall erfüllt
    "r-p020", "r-p021", "r-p023", "r-p024", "r-p025", "r-p026",
  ];
  m.abweichungen = {};
  for (const [tag, ausfall] of [[D1, "r-p010"], [D2, "r-p011"], [D3, "r-p012"], [D4, "r-p013"]]) {
    for (const pid of schichtTeam(ausfall)) m.abweichungen[`${pid}|${tag}`] = DIENST;
  }

  m.einstellungen = {
    ...m.einstellungen,
    ausfallkette: {
      an: true,
      freigabeRef: "FG-QA-REF75-E2E",
      zustellpruefungOk: true,
      zustellpruefungAm: `${STICHTAG}T09:00:00.000Z`,
      zustellpruefungRef: "ZP-QA-REF75-E2E",
      notfallParallel: true,
      notfallParallelMax: 10,
      fristNormalMin: 60,
      fristDringendMin: 30,
      fristKritischMin: 15,
    },
  };
  return m;
}

async function umgebungAnlegen({ ausfallketteAn = true } = {}) {
  const workDir = mkdtempSync(path.join(tmpdir(), "centric-p0c-e2e-"));
  const datenDir = path.join(workDir, "data");
  const zustandDir = path.join(workDir, "zustand");
  const statikDir = path.join(workDir, "statik");
  mkdirSync(datenDir, { recursive: true, mode: 0o700 });
  mkdirSync(zustandDir, { recursive: true, mode: 0o700 });
  mkdirSync(statikDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(statikDir, "index.html"), "<!doctype html><title>qa</title>", "utf8");

  const pfeffer = randomBytes(32).toString("base64");
  const admin = randomBytes(24).toString("hex");
  const mandant = baueReferenz75FuerE2E();

  const vorherDaten = process.env.CENTRIC_DATEN;
  const vorherAblage = process.env.CENTRIC_ABLAGE;
  const vorherPfeffer = process.env.CENTRIC_PFEFFER;
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = pfeffer;

  const codes = {};
  let store;
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");

    store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, RAUM, { version: BESTAND_VERSION, mandanten: [mandant] }, { durch: "P0-2 E2E" });

    // Codes für Leitung, Planer, die 4 ausfallenden Personen sowie alle potenziellen Kandidaten anlegen
    for (const p of mandant.personen) {
      const code = zufallscode();
      codes[p.id] = code;
      await kontoSchreiben(store, ablageSchluessel(code), {
        name: `QA ${p.id}`,
        bestand: RAUM,
        rolle: p.rolle,
        person: p.id,
        betrieb: 0,
        mandantId: mandant.id,
        demo: false,
        angelegt: `${STICHTAG}T06:00:00.000Z`,
      });
    }
  } finally {
    if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = vorherDaten;
    if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = vorherAblage;
    if (vorherPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
    else process.env.CENTRIC_PFEFFER = vorherPfeffer;
  }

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
      CENTRIC_QA_MODUS: "1",
      CENTRIC_AUSFALLKETTE_TAKT_MS: "250",
      ...(ausfallketteAn ? { CENTRIC_AUSFALLKETTE_AN: "true" } : {}),
    };
    if (!ausfallketteAn) {
      delete env.CENTRIC_AUSFALLKETTE_AN;
      delete env.AUSFALLKETTE_AN;
      delete env.AUSFALLKETTE_TAKT_MS;
      delete env.CENTRIC_AUSFALLKETTE_TAKT_MS;
    }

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

  const mitStore = async (fn) => {
    const altD = process.env.CENTRIC_DATEN;
    const altA = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = datenDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      return await fn(getStore({ name: "centric", consistency: "strong" }));
    } finally {
      if (altD === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altD;
      if (altA === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altA;
    }
  };

  const aufraeumen = async () => {
    await stopServer();
    try { rmSync(workDir, { recursive: true, force: true }); } catch { /* weg */ }
  };

  return { workDir, datenDir, mandant, codes, store, startServer, stopServer, mitStore, aufraeumen, getLogs: () => logs.join("") };
}

describe("P0-2 Echtserver-E2E: P0-C Ausfallkette auf qa-referenz-75 (75 MA, 5×14+5)", () => {
  let envAn;
  let basis;
  let tLeitung;
  let tPlaner;
  let d1KetteId;
  let d3KetteId;
  let d3WinnerId;
  let d4KetteId;

  beforeAll(async () => {
    envAn = await umgebungAnlegen({ ausfallketteAn: true });
    ({ basis } = await envAn.startServer());
    tLeitung = await anmelden(basis, envAn.codes["r-p001"]);
    tPlaner = await anmelden(basis, envAn.codes["r-p002"]);
  }, 60000);

  afterAll(async () => {
    if (envAn) await envAn.aufraeumen();
  });

  it("1–5: Krankmeldung → Unterbesetzung → faires Ranking → anonymer Push (/api/qa/testausgang) → Ablehnung → Weiterleitung → Timeout", async () => {
    const tKrank = await anmelden(basis, envAn.codes["r-p010"]);
    const krankePerson = envAn.mandant.personen.find((p) => p.id === "r-p010");

    // 1. Krankmeldung melden (noch unbestätigt → RB-5: keine Kette!)
    const meld = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tKrank,
      body: { aktion: "melden", von: D1, bis: D1, notiz: "BandscheibenvorfallDiagnoseE2E AkutKrankE2E" },
    });
    expect(meld.status).toBe(200);
    const fallId = meld.data.fall.id;

    const statusVor = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(statusVor.status).toBe(200);
    expect(statusVor.data.ketten).toHaveLength(0);

    // 2. Endgültige Bestätigung durch Planer → Unterbesetzung F9 (9/10) → Kette startet automatisch!
    const bestaet = await api(basis, "/api/krankmeldung", {
      methode: "POST",
      token: tPlaner,
      body: { aktion: "endgueltig", id: fallId },
    });
    expect(bestaet.status).toBe(200);

    const statusNach = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(statusNach.status).toBe(200);
    const k1 = statusNach.data.ketten.find((k) => k.datum === D1 && k.dienstId === DIENST);
    expect(k1).toBeTruthy();
    d1KetteId = k1.id;
    expect(k1.status).toBe(Z.WARTET_ANTWORT);
    expect(k1.fehlt).toBe(1);
    expect(k1.soll).toBe(10);
    expect(k1.offeneAnfragen).toHaveLength(1);
    expect(k1.ausfallPersonId).toBeUndefined(); // darf über Status-API niemals ausgeliefert werden

    // 3. Faires Ranking: ohne Krankheits-/Ablehnungs-Malus, deterministisch & FIFO-fair
    const bestandRes = await api(basis, "/api/bestand", { token: tLeitung });
    expect(bestandRes.status).toBe(200);
    const mLive = bestandRes.data.bestand.mandanten[0];
    expect(mLive.personen).toHaveLength(75);
    const rang1 = berechneKandidatenRangliste(mLive, D1, DIENST, { heute: STICHTAG, ausfallPersonId: "r-p010" });
    expect(rang1.length).toBeGreaterThanOrEqual(3);
    expect(rang1.some((x) => x.personId === "r-p010")).toBe(false);
    // Gegenprobe: reversed personen-Reihenfolge ergibt identisches Ranking
    const mRev = { ...mLive, personen: [...mLive.personen].reverse() };
    const rangRev = berechneKandidatenRangliste(mRev, D1, DIENST, { heute: STICHTAG, ausfallPersonId: "r-p010" });
    expect(rangRev.map((x) => x.personId)).toEqual(rang1.map((x) => x.personId));
    // Gegenprobe: frühere Krankheit eines Kandidaten verursacht 0 Abwertung
    const [erstCand, zweitCand] = rang1.slice(0, 2);
    const mMitAltKrank = {
      ...mLive,
      abwesenheiten: [...(mLive.abwesenheiten || []), { id: "ab-alt-fair", personId: erstCand.personId, art: "krank", von: addDays(STICHTAG, -80), bis: addDays(STICHTAG, -76) }],
    };
    const rangAltKrank = berechneKandidatenRangliste(mMitAltKrank, D1, DIENST, { heute: STICHTAG, ausfallPersonId: "r-p010" });
    expect(rangAltKrank[0].personId).toBe(erstCand.personId);
    // Gegenprobe: FIFO stellt bei gleichen Punkten den länger nicht angefragten Kandidaten voran
    const mGleich = {
      ...mLive,
      personen: mLive.personen.map((p) => (
        p.id === erstCand.personId || p.id === zweitCand.personId
          ? { ...p, stundenuebertrag: -20, springer: true }
          : p
      )),
    };
    const rangFifo = berechneKandidatenRangliste(mGleich, D1, DIENST, {
      heute: STICHTAG,
      ausfallPersonId: "r-p010",
      letzteAnfrageJePerson: new Map([[erstCand.personId, `${addDays(STICHTAG, -1)}T08:00:00.000Z`], [zweitCand.personId, `${addDays(STICHTAG, -50)}T08:00:00.000Z`]]),
    });
    const idxZweit = rangFifo.findIndex((x) => x.personId === zweitCand.personId);
    const idxErst = rangFifo.findIndex((x) => x.personId === erstCand.personId);
    expect(idxZweit).toBeGreaterThanOrEqual(0);
    expect(idxErst).toBeGreaterThanOrEqual(0);
    expect(idxZweit).toBeLessThan(idxErst);

    // 4. Anonymer Push an /api/qa/testausgang (kein Name/ID/Krankheitsgrund/Diagnose/Rang!)
    const oa1 = k1.offeneAnfragen[0];
    const qaPush = await api(basis, "/api/qa/testausgang?art=benachrichtigung", { token: tLeitung });
    expect(qaPush.status).toBe(200);
    const pushEintrag1 = qaPush.data.eintraege.find((e) => e.daten && e.daten.anfrageId === oa1.anfrageId);
    expect(pushEintrag1).toBeTruthy();
    expect(pushEintrag1.betreff).toBe("Dringende Anfrage");
    expect(pushEintrag1.daten.text).toBe("Bitte in CENTRIC öffnen.");
    const verboten = [
      krankePerson.vorname.toLowerCase(),
      krankePerson.nachname.toLowerCase(),
      "r-p010",
      "bandscheibenvorfalldiagnosee2e",
      "akutkranke2e",
      "krank",
      "diagnose",
      "rangliste",
      "kandidatenanzahl",
      "ausfallpersonid",
    ];
    for (const item of sammleTexte(pushEintrag1)) {
      const low = item.text.toLowerCase();
      for (const wort of verboten) {
        expect(low, `Datenschutz-Leck in QA-Push (${item.pfad}): "${wort}"`).not.toContain(wort);
      }
    }

    // 5. Ablehnung durch Kandidat #1 → echte Weiterleitung durch Server-Takt zu Runde 2
    const tC1 = await anmelden(basis, envAn.codes[oa1.personId]);
    const abs = await api(basis, "/api/einsatz-absagen", {
      methode: "POST",
      token: tC1,
      body: { anfrage: oa1.anfrageId },
    });
    expect(abs.status).toBe(200);

    const kRunde2 = await warteAuf(async () => {
      const r = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
      const k = r.data.ketten.find((x) => x.id === d1KetteId);
      return k && k.runden.length >= 2 && k.offeneAnfragen.length === 1 ? k : null;
    }, { beschreibung: "Weiterleitung nach Ablehnung (Runde 2)" });
    const oa2 = kRunde2.offeneAnfragen[0];
    expect(oa2.personId).not.toBe(oa1.personId);

    // 6. Timeout: persistente ausfallwarte:* ablaufen lassen → echte Weiterleitung zu Runde 3
    await envAn.mitStore(async (s) => {
      const wKey = warteSchluessel(RAUM, RAUM, d1KetteId);
      const w = await s.get(wKey, { type: "json" });
      expect(w).toBeTruthy();
      await s.setJSON(wKey, { ...w, faelligAt: new Date(Date.now() - 5000).toISOString() });
    });

    const kRunde3 = await warteAuf(async () => {
      const r = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
      const k = r.data.ketten.find((x) => x.id === d1KetteId);
      return k && k.runden.length >= 3 && k.offeneAnfragen.length === 1 ? k : null;
    }, { beschreibung: "Weiterleitung nach Timeout (Runde 3)" });
    const oa3 = kRunde3.offeneAnfragen[0];
    expect(oa3.personId).not.toBe(oa1.personId);
    expect(oa3.personId).not.toBe(oa2.personId);
    const bestandR3 = (await api(basis, "/api/bestand", { token: tLeitung })).data.bestand.mandanten[0];
    expect(bestandR3.anfragen.find((a) => a.id === oa2.anfrageId)?.antwort).toBe("Frist abgelaufen");
  }, 60000);

  it("6: Pause → Fortsetzen (Restfrist erhalten) → Übernahme & Abbruch", async () => {
    const fristVorher = (await api(basis, "/api/ausfallkette-status", { token: tLeitung }))
      .data.ketten.find((k) => k.id === d1KetteId).fristBis;

    // Pause
    const rPause = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tPlaner, body: { ketteId: d1KetteId, aktion: "pause" },
    });
    expect(rPause.status).toBe(200);
    expect(rPause.data.status).toBe(Z.PAUSIERT);
    const wPause = await envAn.mitStore((s) => s.get(warteSchluessel(RAUM, RAUM, d1KetteId), { type: "json" }));
    expect(wPause).toBeNull();

    // Fortsetzen (exakte Restfrist!)
    const rFort = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tPlaner, body: { ketteId: d1KetteId, aktion: "fortsetzen" },
    });
    expect(rFort.status).toBe(200);
    expect(rFort.data.status).toBe(Z.WARTET_ANTWORT);
    const wFort = await envAn.mitStore((s) => s.get(warteSchluessel(RAUM, RAUM, d1KetteId), { type: "json" }));
    expect(wFort.faelligAt).toBe(fristVorher);

    // Übernahme
    const rUeb = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tPlaner, body: { ketteId: d1KetteId, aktion: "uebernehmen" },
    });
    expect(rUeb.status).toBe(200);
    expect(rUeb.data.status).toBe(Z.UEBERNOMMEN);

    // Abbruch auf zweiter Kette (D2)
    const tK2 = await anmelden(basis, envAn.codes["r-p011"]);
    const m2 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tK2, body: { aktion: "melden", von: D2, bis: D2, notiz: "Kurzer Ausfall" },
    });
    expect(m2.status).toBe(200);
    const b2 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tPlaner, body: { aktion: "endgueltig", id: m2.data.fall.id },
    });
    expect(b2.status).toBe(200);
    const k2 = (await api(basis, "/api/ausfallkette-status", { token: tLeitung }))
      .data.ketten.find((k) => k.datum === D2 && k.dienstId === DIENST);
    expect(k2).toBeTruthy();

    const rAbb = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tPlaner, body: { ketteId: k2.id, aktion: "abbrechen" },
    });
    expect(rAbb.status).toBe(200);
    expect(rAbb.data.status).toBe(Z.ABGEBROCHEN);
    const mNachAbb = (await api(basis, "/api/bestand", { token: tLeitung })).data.bestand.mandanten[0];
    expect(mNachAbb.anfragen.find((a) => a.ketteId === k2.id)?.antwort).toBe("Plan geändert");
  }, 60000);

  it("7: Atomare Parallelzusage (1× 200, parallel 9× 409) → Dienstplaneintrag", async () => {
    const tK3 = await anmelden(basis, envAn.codes["r-p012"]);
    const m3 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tK3, body: { aktion: "melden", von: D3, bis: D3, notiz: "Notfall parallel E2E" },
    });
    expect(m3.status).toBe(200);
    const b3 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tPlaner, body: { aktion: "endgueltig", id: m3.data.fall.id, notfallParallel: true },
    });
    expect(b3.status).toBe(200);

    const k3 = (await api(basis, "/api/ausfallkette-status", { token: tLeitung }))
      .data.ketten.find((k) => k.datum === D3 && k.dienstId === DIENST);
    expect(k3).toBeTruthy();
    d3KetteId = k3.id;
    expect(k3.modus).toBe("notfall_parallel");
    expect(k3.offeneAnfragen).toHaveLength(10);

    // Alle 10 Kandidaten-Tokens vorab holen, dann exakt zeitgleich zusagen
    const tokens = await Promise.all(k3.offeneAnfragen.map((oa) => anmelden(basis, envAn.codes[oa.personId])));
    const antworten = await Promise.all(
      k3.offeneAnfragen.map((oa, idx) => api(basis, "/api/einsatz-zusagen", {
        methode: "POST",
        token: tokens[idx],
        body: { anfrage: oa.anfrageId },
      })),
    );
    const gewinner = antworten.filter((r) => r.status === 200);
    const verlierer = antworten.filter((r) => r.status === 409 && r.data.code === "luecke-geschlossen");
    expect(gewinner).toHaveLength(1);
    expect(verlierer).toHaveLength(9);

    const k3Nach = (await api(basis, "/api/ausfallkette-status", { token: tLeitung }))
      .data.ketten.find((k) => k.id === d3KetteId);
    expect(k3Nach.status).toBe(Z.BESETZT);
    d3WinnerId = k3Nach.besetztDurch;
    expect(d3WinnerId).toBeTruthy();

    const mNach = (await api(basis, "/api/bestand", { token: tLeitung })).data.bestand.mandanten[0];
    expect(mNach.abweichungen[`${d3WinnerId}|${D3}`]).toBe(DIENST);
    expect(besetzung(mNach, D3)[DIENST].diff).toBe(0);
    const akAnf = mNach.anfragen.filter((a) => a.ketteId === d3KetteId);
    expect(akAnf.filter((a) => a.status === "genehmigt")).toHaveLength(1);
    expect(akAnf.filter((a) => a.status === "abgelehnt" && a.antwort === "anderweitig besetzt")).toHaveLength(9);
  }, 60000);

  it("8: Server-Neustart-Persistenz (BESETZT + Dienstplan erhalten, offene Frist wird nach Neustart weitergeleitet)", async () => {
    // Laufende Kette auf D4 erzeugen und fälligen Warteauftrag setzen
    const tK4 = await anmelden(basis, envAn.codes["r-p013"]);
    const m4 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tK4, body: { aktion: "melden", von: D4, bis: D4, notiz: "Neustart E2E" },
    });
    expect(m4.status).toBe(200);
    const b4 = await api(basis, "/api/krankmeldung", {
      methode: "POST", token: tPlaner, body: { aktion: "endgueltig", id: m4.data.fall.id },
    });
    expect(b4.status).toBe(200);
    const k4 = (await api(basis, "/api/ausfallkette-status", { token: tLeitung }))
      .data.ketten.find((k) => k.datum === D4 && k.dienstId === DIENST);
    expect(k4).toBeTruthy();
    d4KetteId = k4.id;
    const ersterPersonId = k4.offeneAnfragen[0].personId;

    // Server hart stoppen, Frist ablaufen lassen, neuen server.mjs-Prozess auf demselben Store starten
    await envAn.stopServer();
    await envAn.mitStore(async (s) => {
      const wKey = warteSchluessel(RAUM, RAUM, d4KetteId);
      const w = await s.get(wKey, { type: "json" });
      await s.setJSON(wKey, { ...w, faelligAt: new Date(Date.now() - 5000).toISOString() });
    });

    ({ basis } = await envAn.startServer());
    tLeitung = await anmelden(basis, envAn.codes["r-p001"]);

    // D3 BESETZT + Dienstplaneintrag vollständig erhalten
    const statusNeu = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(statusNeu.status).toBe(200);
    const k3Neu = statusNeu.data.ketten.find((k) => k.id === d3KetteId);
    expect(k3Neu.status).toBe(Z.BESETZT);
    expect(k3Neu.besetztDurch).toBe(d3WinnerId);
    const mNeu = (await api(basis, "/api/bestand", { token: tLeitung })).data.bestand.mandanten[0];
    expect(mNeu.abweichungen[`${d3WinnerId}|${D3}`]).toBe(DIENST);

    // D4 wurde vom NEUEN server.mjs-Prozess exakt einmal auf Runde 2 weitergeleitet
    const k4Neu = await warteAuf(async () => {
      const r = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
      const k = r.data.ketten.find((x) => x.id === d4KetteId);
      return k && k.runden.length >= 2 ? k : null;
    }, { beschreibung: "Neustart-Weiterleitung D4" });
    expect(k4Neu.runden).toHaveLength(2);
    expect(k4Neu.offeneAnfragen).toHaveLength(1);
    expect(k4Neu.offeneAnfragen[0].personId).not.toBe(ersterPersonId);
  }, 60000);

  it("9: Gegenprobe ohne AUSFALLKETTE_AN → Routen hart 404, keine Kette gestartet", async () => {
    const envAus = await umgebungAnlegen({ ausfallketteAn: false });
    try {
      const { basis: basisAus } = await envAus.startServer();
      const tP = await anmelden(basisAus, envAus.codes["r-p002"]);
      const tK = await anmelden(basisAus, envAus.codes["r-p010"]);

      const rStatus = await api(basisAus, "/api/ausfallkette-status", { token: tP });
      expect(rStatus.status).toBe(404);
      const rSteuern = await api(basisAus, "/api/ausfallkette-steuern", {
        methode: "POST", token: tP, body: { ketteId: "ak-dummy", aktion: "pause" },
      });
      expect(rSteuern.status).toBe(404);

      const m = await api(basisAus, "/api/krankmeldung", {
        methode: "POST", token: tK, body: { aktion: "melden", von: D1, bis: D1 },
      });
      expect(m.status).toBe(200);
      const b = await api(basisAus, "/api/krankmeldung", {
        methode: "POST", token: tP, body: { aktion: "endgueltig", id: m.data.fall.id },
      });
      expect(b.status).toBe(200);

      const ketten = await envAus.mitStore(async (s) => {
        const l = await s.list({ prefix: ketteSchluessel(RAUM, RAUM, "") });
        return Array.isArray(l) ? l : (l && l.blobs) || [];
      });
      expect(ketten).toHaveLength(0);
    } finally {
      await envAus.aufraeumen();
    }
  }, 60000);

  it("10: § 11 Echtserver-Auth (401/403) & Datenschutz-Scan über HTTP auf /api/ausfallkette-*", async () => {
    // 1. Ohne Sitzung → 401 auf Status & Steuern
    const rStatus401 = await api(basis, "/api/ausfallkette-status");
    expect(rStatus401.status).toBe(401);
    const rSteuern401 = await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", body: { ketteId: d4KetteId, aktion: "pause" },
    });
    expect(rSteuern401.status).toBe(401);

    // 2. Unberechtigte Rollen (mitarbeiter, betriebsrat) → 403
    const tMa = await anmelden(basis, envAn.codes["r-p006"]);
    const tBr = await anmelden(basis, envAn.codes["r-p005"]);
    expect((await api(basis, "/api/ausfallkette-status", { token: tMa })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tMa, body: { ketteId: d4KetteId, aktion: "pause" },
    })).status).toBe(403);
    expect((await api(basis, "/api/ausfallkette-steuern", {
      methode: "POST", token: tBr, body: { ketteId: d4KetteId, aktion: "pause" },
    })).status).toBe(403);

    // 3. Berechtigte Leitung → 200 & kein Diagnose-/Krankheits-/ausfallPersonId-Leak über HTTP
    const rStatusOk = await api(basis, "/api/ausfallkette-status", { token: tLeitung });
    expect(rStatusOk.status).toBe(200);
    expect(Array.isArray(rStatusOk.data.ketten)).toBe(true);
    expect(rStatusOk.data.ketten.length).toBeGreaterThanOrEqual(1);
    const texte = sammleTexte(rStatusOk.data);
    for (const { pfad, text } of texte) {
      expect(text.toLowerCase(), `Leak in ${pfad}`).not.toContain("krank");
      expect(text.toLowerCase(), `Leak in ${pfad}`).not.toContain("diagnose");
      expect(pfad, `Leak in ${pfad}`).not.toContain("ausfallPersonId");
    }
  }, 60000);
});
