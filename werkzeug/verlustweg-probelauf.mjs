#!/usr/bin/env node
/* ==========================================================================
   PROBELAUF VERLUSTWEG IM WEGWERFSERVER (nur lokal, Wegwerfdaten, erfundene Werte)

   Spielt die Kontowiederherstellung (Zugangscode einer Leitung verloren) gegen einen echten, frisch gestarteten Server
   (`server.mjs`, NODE_ENV=production, CENTRIC_ABLOESEBUCH=true, CENTRIC_KONTOWIEDERHERSTELLUNG=1) durch — mit der Statusbereitstellung
   aus dem Zustandsverzeichnis, wie sie in der Produktion gilt (kein Mount, gesiegelte Projektion):

     1  Zustand ohne Statusbereitstellung: der Verlustweg ist geschlossen (503, fail-closed).
     2  Status des Hosts ohne Siegel an dieselbe Stelle gelegt: weiter geschlossen.
     3  Veröffentlichung mit dem Werkzeug des Hosts (sicherungsstatus-veroeffentlichen): Vorprüfung „Verlustweg bereit“, Weg offen.
     4  Der Ablauf: melden → zwei Freigaben (Vier-Augen) → Abschlusstoken → einlösen → neue Einrichtung bestätigen → Anmeldung
        mit dem neuen Code; der alte Code gilt nicht mehr, der Fall endet.
     5  Verändertes Siegel: der Weg schließt wieder (503).

   Nichts davon berührt eine Produktion: eigener Datenordner, Zufallsschlüssel, Loopback. Aufruf (isoliert, ohne Außennetz):
     werkzeug/isoliert.sh --zeit 900 -- node werkzeug/verlustweg-probelauf.mjs
   Dauer etwa zwei Minuten (der Code aus der App gilt je Zeitschritt von 30 s nur einmal). Ausgang 0 = alle Schritte wie erwartet.
   ========================================================================== */

import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = `probelauf-${randomBytes(16).toString("hex")}`;
const RAUM = "probelauf-verlustweg";
const T = await mkdtemp(path.join(tmpdir(), "centric-probelauf-"));
const DATEN = path.join(T, "daten"), ZUSTAND = path.join(T, "zustand"), STATIK = path.join(T, "statik"), VERZ = path.join(ZUSTAND, "sicherung-status");
for (const d of [DATEN, ZUSTAND, STATIK]) await mkdir(d, { recursive: true });
await writeFile(path.join(STATIK, "index.html"), "<!doctype html><title>Probelauf</title>");
process.env.CENTRIC_DATEN = DATEN; process.env.CENTRIC_ZUSTAND = ZUSTAND; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;

const { getStore } = await import("../server/lib/ablage.mjs");
const B = await import("../server/lib/bestand.mjs");
const K = await import("../server/lib/konten.mjs");
const CODES = await import("../server/lib/codes.mjs");
const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
const store = getStore({ name: "centric", consistency: "strong" });

let fehler = 0;
const ok = (b, text) => { console.log(`${b ? "OK   " : "FEHL "} ${text}`); if (!b) fehler++; };
const warten = (ms) => new Promise((r) => setTimeout(r, ms));
const freierPort = () => new Promise((ok2, nein) => { const s = createServer(); s.once("error", nein);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok2(port)); }); });
const code = (b32, ms = Date.now()) => hotp(base32Dekodieren(b32), schrittZu(ms));
/** Warten bis der nächste Zeitschritt des Codes aus der App beginnt (derselbe Code gilt nie zweimal). */
const naechsterSchritt = async () => { const s = schrittZu(Date.now()); while (schrittZu(Date.now()) === s) await warten(500); };

/* Seed: ein Betrieb mit drei Leitungen (Träger, zwei Freigebende) — erfundene Namen. */
const EINHEIT = { tr: "e4", f1: "e1", f2: "e2" };   // die Freigebenden gehören nicht zur Einheit des Trägers und nicht zur selben Einheit
const person = (id) => ({ id, vorname: "Erika", nachname: `Probe-${id}`, rolle: "leitung", bereich: "ALLE", status: "aktiv", geburtstag: "1980-01-01",
  personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: EINHEIT[id] }] });
await B.bestandSchreiben(store, RAUM, { version: 9, mandanten: [{ id: "m1", name: "Probehaus", status: "aktiv",
  einheiten: ["e1", "e2", "e3", "e4"].map((id, i) => ({ id, name: `WB ${i + 1}`, versatzTage: 0 })), dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, personen: ["tr", "f1", "f2"].map(person),
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [] }] }, { durch: "Probelauf" });
const Z = Object.fromEntries(["tr", "f1", "f2"].map((p, i) => [p, { person: p, code: `PROB-${p.toUpperCase()}-${1000 + i}` }]));
for (const z of Object.values(Z))
  await K.kontoSchreiben(store, CODES.ablageSchluessel(z.code), { name: "Probe", bestand: RAUM, rolle: "leitung", person: z.person, betrieb: 0,
    mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });

let nr = 0;
async function starten(env) {
  const port = await freierPort(); const basis = `http://127.0.0.1:${port}`; let log = "";
  const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1",
    PORT: String(port), CENTRIC_STATIK: STATIK, CENTRIC_ADMIN: `probelauf-${randomBytes(8).toString("hex")}`, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
    NODE_ENV: "production", NODE_OPTIONS: "", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_GESUND_CACHE_MS: "0",
    CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: "", CENTRIC_ABLOESEBUCH: "", CENTRIC_KONTOWIEDERHERSTELLUNG: "", ...env } });
  p.stdout.on("data", (d) => { log += d; }); p.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 300; i++) { if (await fetch(`${basis}/gesund`).then(() => true, () => false)) break; if (p.exitCode !== null) throw new Error(`Server beendet:\n${log}`); await warten(100); }
  const stoppen = () => new Promise((fertig) => { if (p.exitCode !== null) return fertig(); const n = setTimeout(() => p.kill("SIGKILL"), 5000); p.once("exit", () => { clearTimeout(n); fertig(); }); p.kill("SIGTERM"); });
  const anmelden = async (rumpf) => {
    nr += 1;
    const a = await fetch(`${basis}/api/anmelden`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${nr % 250}` }, body: JSON.stringify(rumpf) });
    const roh = await a.text(); let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
    return { status: a.status, ...d };
  };
  return { basis, stoppen, anmelden, log: () => log };
}

/* Voraussetzung: je Leitung ein zweiter Faktor (Einrichtung wie in der App), mit eigenem Geheimnis. */
const F = {};
let s = await starten({});
try {
  for (const [n, z] of Object.entries(Z)) {
    const b = await s.anmelden({ zugangscode: z.code, zweifaktorAktion: "beginnen" });
    const f = await s.anmelden({ zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: code(b.geheimnis) });
    if (f.status !== 200) throw new Error(`Einrichtung ${n}: ${f.status}`);
    F[n] = { geheimnis: b.geheimnis };
  }
} finally { await s.stoppen(); }
console.log("Vorbereitung: Betrieb mit drei Leitungen, je zweiter Faktor eingerichtet (Wegwerfserver, Wegwerfdaten).");

const FLAGS = { CENTRIC_ABLOESEBUCH: "true", CENTRIC_KONTOWIEDERHERSTELLUNG: "1" };
const STATUS = path.join(VERZ, "widerrufbuch-status.json");
const melden = (srv) => srv.anmelden({ zugangscode: Z.tr.code, zweifaktorAktion: "verlust-melden" });

/* 1 + 2: ohne Bereitstellung, dann mit dem ungesiegelten Status des Hosts. */
s = await starten({ ...FLAGS, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: STATUS });
try { const r = await melden(s); ok(r.status === 503, `1  ohne Statusbereitstellung: Verlustweg geschlossen (HTTP ${r.status}, erwartet 503)`); } finally { await s.stoppen(); }

const jetzt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const rohJob = { art: "widerrufbuch", zeit: jetzt, ergebnis: "ok", schritt: "fertig", code: 0, host: "centric", letzte_erfolgreiche: jetzt, snapshot_id: "a".repeat(64),
  snapshots: 3, buecher: 3, eintraege_codes: 0, eintraege_konten: 0, fehlend: 0, nachweis: "check+liste+rueckholung+siegel", dauer_s: 1, bild: "sha256:probelauf",
  repo: "0123456789abcdef", getrennt: "repo+passwort" };
const rohProbe = { art: "widerrufbuch-probe", zeit: jetzt, ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 3, neuester: "a".repeat(64), vergleich: "", live_fehlend: 0,
  gegenprobe: "erkannt", gegenprobe_fehlend: 1, pruefsummen: "", dauer_s: 1, bild: "sha256:probelauf", repo: "0123456789abcdef", getrennt: "repo+passwort", check: "read-data" };
await mkdir(VERZ, { recursive: true });
await writeFile(STATUS, JSON.stringify(rohJob)); await writeFile(path.join(VERZ, "widerrufbuch-probe-status.json"), JSON.stringify(rohProbe));
s = await starten({ ...FLAGS, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: STATUS });
try { const r = await melden(s); ok(r.status === 503, `2  Status des Hosts ohne Siegel im Zustand: weiter geschlossen (HTTP ${r.status}, erwartet 503)`); } finally { await s.stoppen(); }

/* 3: Veröffentlichung mit dem Werkzeug des Hosts (im Bild des Hosts läuft dasselbe Werkzeug). */
const werkzeug = (args) => spawnSync(process.execPath, [path.join(WURZEL, "werkzeug", "ablage-sicherung.mjs"), ...args], { cwd: WURZEL, encoding: "utf8",
  env: { ...process.env, NODE_OPTIONS: "", CENTRIC_PFEFFER: PFEFFER } });
await writeFile(path.join(T, "job.json"), JSON.stringify(rohJob)); await writeFile(path.join(T, "probe.json"), JSON.stringify(rohProbe));
await rm(VERZ, { recursive: true, force: true });
const v1 = werkzeug(["sicherungsstatus-veroeffentlichen", "--art", "widerrufbuch", "--eingabe", path.join(T, "job.json"), "--ziel", VERZ, "--kopien", ZUSTAND]);
const v2 = werkzeug(["sicherungsstatus-veroeffentlichen", "--art", "widerrufbuch-probe", "--eingabe", path.join(T, "probe.json"), "--ziel", VERZ]);
ok(v1.status === 0 && v2.status === 0, `3a Werkzeug des Hosts: ${(v1.stdout + v2.stdout).replace(/\n/g, " | ").trim()}`);
const vorpruefung = spawnSync(process.execPath, [path.join(WURZEL, "werkzeug", "abloesebuch-vorpruefung.mjs")], { cwd: WURZEL, encoding: "utf8",
  env: { ...process.env, NODE_OPTIONS: "", NODE_ENV: "production", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: STATUS, ...FLAGS } });
ok(vorpruefung.status === 0, `3b Vorprüfung: Ausgang ${vorpruefung.status} (0 = Ablösebuch und Verlustweg bereit)`);
console.log(vorpruefung.stdout.split("\n").map((z) => `       ${z}`).join("\n").trimEnd());

/* 4: der Ablauf. */
s = await starten({ ...FLAGS, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: STATUS });
let neuesGeheimnis;
try {
  const g = await (await fetch(`${s.basis}/gesund?detail=1`)).json();
  ok(g.pruefungen.widerrufbuchsicherung.stufe === "ok", `4  /gesund: widerrufbuchsicherung ${g.pruefungen.widerrufbuchsicherung.stufe}`);
  await naechsterSchritt();   // die Einrichtungen oben haben ihre Zeitschritte verbraucht
  const m = await melden(s);
  ok(m.status === 200 && /^F-[A-Z2-9]{16}$/.test(m.fall || ""), `4a Fall eröffnet (HTTP ${m.status}); Sitzungen des Trägers enden`);
  const fr = (n, extra) => s.anmelden({ zugangscode: Z[n].code, zweifaktorAktion: "verlust-freigeben", zweifaktor: code(F[n].geheimnis), fall: m.fall,
    verfahren: "persoenlich", personalnummer: "PN-tr", ...extra });
  const a = await fr("f1");
  ok(a.status === 200 && a.stand === "teilfreigegeben", `4b erste Freigabe durch Leitung 1: ${a.stand} (HTTP ${a.status})`);
  const b = await fr("f2", { verfahren: "rueckruf", aktenzeichen: "AZ-2026/17" });
  ok(b.status === 200 && b.stand === "freigegeben" && /^[A-Za-z0-9_-]{43}$/.test(b.freigabe || ""), `4c zweite Freigabe durch Leitung 2: ${b.stand} (HTTP ${b.status}), Abschlusstoken einmal`);
  const e = await s.anmelden({ zugangscode: Z.tr.code, zweifaktorAktion: "verlust-einloesen", freigabe: b.freigabe });
  ok(e.status === 200 && !!e.geheimnis && !e.token, `4d Token eingelöst: neue ausstehende Einrichtung (HTTP ${e.status}), keine Sitzung`);
  neuesGeheimnis = e.geheimnis;
  const nur = await s.anmelden({ zugangscode: Z.tr.code });
  ok(nur.status === 403 && !nur.token, `4e Zugangscode allein ergibt keine Sitzung (HTTP ${nur.status})`);
  const best = await s.anmelden({ zugangscode: Z.tr.code, zweifaktorAktion: "bestaetigen", zweifaktor: code(neuesGeheimnis) });
  ok(best.status === 200 && Array.isArray(best.wiederherstellung) && best.wiederherstellung.length === 10, `4f neue Einrichtung bestätigt, 10 neue Wiederherstellungscodes (HTTP ${best.status})`);
  await naechsterSchritt();
  const neu = await s.anmelden({ zugangscode: Z.tr.code, zweifaktor: code(neuesGeheimnis) });
  ok(neu.status === 200 && !!neu.token, `4g Anmeldung mit dem Code der neuen App: Sitzung (HTTP ${neu.status})`);
  const alt = await s.anmelden({ zugangscode: Z.tr.code, zweifaktor: code(F.tr.geheimnis) });
  ok(!alt.token, `4h Code der alten App gilt nicht mehr (HTTP ${alt.status})`);
} finally { await s.stoppen(); }

/* 5: Siegel verändert → geschlossen. */
const gut = await readFile(STATUS, "utf8");
await writeFile(STATUS, gut.replace(/"snapshots":\d+/, '"snapshots":9'));
s = await starten({ ...FLAGS, CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: STATUS });
try { const r = await melden(s); ok(r.status === 503, `5  verändertes Siegel: Verlustweg wieder geschlossen (HTTP ${r.status}, erwartet 503)`); } finally { await s.stoppen(); }

await rm(T, { recursive: true, force: true });
console.log(fehler === 0 ? "\nPROBELAUF BESTANDEN" : `\nPROBELAUF: ${fehler} Schritt(e) abweichend`);
process.exit(fehler === 0 ? 0 : 1);
