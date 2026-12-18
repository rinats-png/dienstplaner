/* wh-server-phase.mjs — läuft NUR innerhalb von werkzeug/isoliert.sh (eigener Netz-Namensraum, nur Loopback).
   Eingabe:  tar-Strom auf stdin mit den Ordnern daten/ und zustand/ (wiederhergestellter Stand), Parameter in CENTRIC_WH_PARAM.
   Ablauf:   entpacken -> echten Server (node server.mjs) starten -> /gesund -> Proben je Zugangsart -> Server beenden.
   Ausgabe:  eine Zeile "WH-ERGEBNIS <json>" (nur Statuscodes, Zeiten, Logzeilen ohne Geheimnisse).
   Synthetisch: alle Codes/Adressen stammen aus wh-seed.mjs. */
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";

const P = JSON.parse(process.env.CENTRIC_WH_PARAM || "{}");
const WURZEL = P.repo;
const { serverStarten } = await import(path.join(WURZEL, "pruefungen/hilfen/port.mjs"));
const t0 = Date.now();
const dauer = {};
const messen = async (name, f) => { const s = Date.now(); try { return await f(); } finally { dauer[name] = Date.now() - s; } };

const ARBEIT = path.join(os.tmpdir(), "wh-arbeit");   // im isolierten Namensraum (eigenes tmpfs), nicht im Arbeitsordner der Probe
mkdirSync(ARBEIT, { recursive: true });
await messen("entpacken", async () => {
  const r = spawnSync("tar", ["-x", "-C", ARBEIT], { stdio: ["inherit", "inherit", "inherit"] });
  if (r.status !== 0) throw new Error(`tar -x Status ${r.status}`);
});
const daten = path.join(ARBEIT, "daten"), zustand = path.join(ARBEIT, "zustand");
mkdirSync(zustand, { recursive: true });

async function ruf(s, pfad, { rumpf = null, token = null, keks = null } = {}) {
  const kopf = {};
  if (rumpf) Object.assign(kopf, { "content-type": "application/json", origin: s.basis });
  if (token) kopf.authorization = `Bearer ${token}`;
  if (keks) kopf.cookie = keks;
  const r = await fetch(`${s.basis}${pfad}`, { method: rumpf ? "POST" : "GET", headers: kopf, ...(rumpf ? { body: JSON.stringify(rumpf) } : {}) });
  const text = await r.text();
  let d = null;
  try { d = JSON.parse(text); } catch { /* Feed ist kein JSON */ }
  return { status: r.status, daten: d, keks: String(r.headers.get("set-cookie") || "").split(";")[0] };
}

const F = P.fixture;
const proben = {
  code: async (s) => (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: F.widerrufen } })).status,
  sitzung: async (s) => (await ruf(s, "/api/bestand", { token: F.sitzung })).status,
  konto: async (s) => {
    const a = await ruf(s, "/api/account/anmelden", { rumpf: { email: F.email, passwort: F.passwort } });
    if (a.status !== 200) return a.status;
    return (await ruf(s, "/api/account/betrieb", { rumpf: { raum: F.raum }, keks: a.keks })).status;
  },
  person: async (s) => {
    const a = await ruf(s, "/api/anmelden", { rumpf: { zugangscode: F.ausgeschieden } });
    const st = a.status !== 200 ? a.status : (await ruf(s, "/api/bestand", { token: a.daten.token })).status;
    return st === 401 ? 403 : st;           // zu ist zu, ob schon die Anmeldung (403) oder erst der Zugriff (401) abweist
  },
  spaet: async (s) => (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: F.spaet } })).status,
  feed: async (s) => (await ruf(s, `/kalender/feed/${F.feed}.ics`)).status,
  einladung: async (s) => (await ruf(s, "/api/einladung/annehmen", { rumpf: { einladung: F.einladung } })).status, // zuletzt: Einlösen verbraucht
};
const kontrollen = {                          // nie widerrufen: müssen gehen
  leitung: async (s) => (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: F.leitung } })).status,
  leitungB: async (s) => (await ruf(s, "/api/anmelden", { rumpf: { zugangscode: F.leitungB } })).status,
};

let ergebnis = { ok: false };
const umgebung = { CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_PFEFFER: P.pfeffer, NODE_ENV: "production",
  CENTRIC_ADMIN: "wh-synth-admin-nur-probe", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus",
  CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: undefined, ...(P.env || {}) };
const s = await messen("start_bis_gesund", () => serverStarten({ cwd: WURZEL, wartenMs: 90000, env: umgebung }));
try {
  const aussen = await messen("gesund", () => ruf(s, "/gesund"));
  const detail = (await ruf(s, "/gesund?detail=1")).daten?.pruefungen || {};
  const p = {};
  await messen("proben", async () => {
    for (const [n, f] of Object.entries(kontrollen)) p[n] = await f(s);
    for (const [n, f] of Object.entries(proben)) p[n] = await f(s);
  });
  const log = s.log();
  const wichtig = [...new Set(log.split("\n").filter((z) => !/^Funktionen:/.test(z) && /WARNUNG|FEHLER|KRITISCH|ALARM|Widerruf|Rücksprung|gesperrt/i.test(z))
    .map((z) => z.replace(/\s+/g, " ").slice(0, 220)))].slice(0, 25);
  ergebnis = {
    ok: true, gesundHttp: aussen.status, gesund: aussen.daten?.status,
    pruefungen: Object.fromEntries(["widerrufbuch", "kontowiderrufbuch", "widerrufbuchsicherung"].map((k) => [k, detail[k]?.stufe])),
    proben: p, logHinweise: wichtig, dauerMs: dauer, gesamtMs: Date.now() - t0,
    dateien: { daten: readdirSync(daten).length, zustand: readdirSync(zustand).sort() },
  };
} catch (e) {
  ergebnis = { ok: false, fehler: String(e && e.message || e), log: s.log().slice(-1500), dauerMs: dauer };
} finally {
  const aus = new Promise((ok) => (s.kind.exitCode !== null ? ok(undefined) : s.kind.once("exit", ok)));
  s.kind.kill("SIGTERM");
  await aus;
}
process.stdout.write(`WH-ERGEBNIS ${JSON.stringify(ergebnis)}\n`);
process.exit(0);
