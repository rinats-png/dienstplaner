/* ==========================================================================
   SICHERUNGSSTATUS — beglaubigte Statusbereitstellung des Sicherungsjobs der Widerrufbücher
   (Stand 18.12.2026; deploy/sicherung/widerrufbuch-sicherung.sh, widerrufbuch-probe.sh, werkzeug/ablage-sicherung.mjs
   `sicherungsstatus-veroeffentlichen`, server/lib/widerrufbuchsicherung.mjs)

   Der Container darf nur die beiden Verzeichnisse data und zustand einhängen (deploy/haertung-soll.json). Der Sicherungsjob
   des Hosts legt deshalb eine MINIMALE Projektion seines Status in `<Zustand>/sicherung-status/` ab, statt dass dafür ein
   weiterer Mount nötig wäre:

     widerrufbuch-status.json          Projektion des Jobstatus (Zeitstempel, Ergebnis, Snapshot-Kennung, Zähler, Kennung des Repositorys)
     widerrufbuch-probe-status.json    Projektion des Probestatus
     widerrufbuch-letzte/<Buch>.json   Kopien der zuletzt gesicherten Widerrufbücher (nur HMAC-Kennungen)
     widerrufbuch-letzte/kopien.json   Beglaubigung der Kopien (Prüfsumme je Buch)

   Jede dieser Dateien trägt ein Siegel: HMAC-SHA256 über die kanonische Form, Schlüssel aus CENTRIC_PFEFFER abgeleitet (eigener
   Kontext, nie der Pfeffer selbst). Der Host liest den Pfeffer ohnehin aus der .env des Dienstes (die Siegelprüfung der Bücher
   im Job); die Anwendung kennt ihn aus der Umgebung.

   Was das Siegel schützt — und was nicht (ehrlich):
     schützt   Datei beschädigt, halb geschrieben, fremd (andere Umgebung, anderer Pfeffer), von Hand verändert oder durch
               einen Fehler im Dateizugriff der Anwendung überschrieben; eine ältere gültige Kopie der Bücher an Stelle der
               neuen (die Prüfsumme der Kopie steht im Siegel); ein Status der Probe an Stelle des Jobs (Art im Siegel).
     schützt nicht   Eine Anwendung, die selbst Code ausführt: sie kennt den Pfeffer und könnte siegeln (dann könnte sie
               auch die Siegel der Bücher selbst fälschen — der Schlüssel dafür ist derselbe). Ein Host, der den Job oder die
               .env verändert. Das erneute Einspielen einer älteren, gültig gesiegelten Datei: begrenzt nur durch das Alter
               (Status gilt höchstens SICHERUNG_WARNUNG_STUNDEN, die Probe PROBE_HOECHSTALTER_TAGE). Das Siegel belegt auch nicht,
               dass die Sicherung außer Haus wirklich besteht; das belegen Job und Probe auf dem Host, die dieses Siegel setzen.
     Löschen/Sperren  Die Anwendung kann die Dateien löschen: der Verlustweg schließt dann (fail-closed), nie umgekehrt.

   Siegelpflicht: außerhalb von development/test (also in der Auslieferung) gilt nur, was ein gültiges Siegel trägt; ohne Siegel,
   mit falschem Siegel oder ohne Pfeffer gilt die Datei als nicht beglaubigt. In development/test werden Dateien ohne Siegel
   angenommen (Prüfläufe), ein vorhandenes, falsches Siegel wird aber auch dort abgelehnt.
   ========================================================================== */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { ENTWICKLUNGSUMGEBUNGEN } from "./umgebung.mjs";

/** Fassung der Projektion. */
export const PROJEKTION_FASSUNG = 1;
/** Dateien der Projektion im Ordner `<Zustand>/sicherung-status/`. */
export const JOB_DATEI = "widerrufbuch-status.json";
export const PROBE_DATEI = "widerrufbuch-probe-status.json";
export const KOPIE_ORDNER = "widerrufbuch-letzte";
export const KOPIEN_DATEI = "kopien.json";
export const PROJEKTION_ORDNER = "sicherung-status";
/** Art im Siegel je Datei. */
export const ART_JOB = "widerrufbuch";
export const ART_PROBE = "widerrufbuch-probe";
export const ART_KOPIEN = "widerrufbuch-kopien";

/** Ein Wert, den die Prüfungen als „nicht beglaubigt“ erkennen (Siegel fehlt, falsch, fremde Art, kein Pfeffer). */
export const NICHT_BEGLAUBIGT = Object.freeze({ art: "nicht-beglaubigt", ergebnis: "siegel" });

const istMap = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const istZahl = (x) => Number.isInteger(x) && x >= 0 && x < 1e9;
const text = (re) => (x) => typeof x === "string" && re.test(x);
const ZEIT = text(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const ZEIT_ODER_LEER = text(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)?$/);
const HEX_ODER_LEER = text(/^[0-9a-f]{0,64}$/);

/**
 * Erlaubte Felder der Projektion (Allowlist) mit Prüfung des Werts. Nichts darüber hinaus wird übernommen: weder Host-Kennung
 * noch Bild, Dauer, Pfade oder Prüfsummen der Bücher.
 */
const FELDER = Object.freeze({
  [ART_JOB]: { art: text(/^widerrufbuch$/), zeit: ZEIT, ergebnis: text(/^[a-z-]{1,20}$/), schritt: text(/^[a-z-]{1,40}$/),
    code: istZahl, letzte_erfolgreiche: ZEIT_ODER_LEER, snapshot_id: HEX_ODER_LEER, snapshots: istZahl, buecher: istZahl,
    fehlend: istZahl, nachweis: text(/^[a-z+-]{0,60}$/), repo: HEX_ODER_LEER, getrennt: text(/^[a-z+-]{0,30}$/) },
  [ART_PROBE]: { art: text(/^widerrufbuch-probe$/), zeit: ZEIT, ergebnis: text(/^[a-z-]{1,20}$/), schritt: text(/^[a-z-]{1,40}$/),
    code: istZahl, snapshots: istZahl, neuester: HEX_ODER_LEER, live_fehlend: istZahl, gegenprobe: text(/^[a-z-]{0,30}$/),
    gegenprobe_fehlend: istZahl, repo: HEX_ODER_LEER, getrennt: text(/^[a-z+-]{0,30}$/), check: text(/^[a-z-]{0,30}$/) },
});
export const PROJEKTIONSARTEN = Object.freeze(Object.keys(FELDER));

/** Schlüssel des Siegels: aus dem Pfeffer abgeleitet, eigener Kontext. Ohne Pfeffer: null. @param {string|undefined} pfeffer */
function schluessel(pfeffer) {
  const p = String(pfeffer ?? "").trim();
  return p === "" ? null : createHash("sha256").update(`centric-sicherungsstatus-v1:${p}`).digest();
}

/** Kanonische Form: Schlüssel rekursiv sortiert, ohne `siegel`. @param {any} o */
export function kanonisch(o) {
  const ordnen = (/** @type {any} */ v) => {
    if (Array.isArray(v)) return v.map(ordnen);
    if (istMap(v)) { /** @type {Record<string, any>} */ const a = {}; for (const k of Object.keys(v).sort()) a[k] = ordnen(v[k]); return a; }
    return v;
  };
  const rest = { ...o };
  delete rest.siegel;
  return JSON.stringify(ordnen(rest));
}

/** @param {any} o @param {string|undefined} pfeffer @returns {string|null} */
export function siegelVon(o, pfeffer) {
  const k = schluessel(pfeffer);
  return k ? createHmac("sha256", k).update(kanonisch(o)).digest("hex") : null;
}

/** Siegel setzen. Wirft ohne Pfeffer. @param {any} o @param {string|undefined} pfeffer */
export function siegeln(o, pfeffer) {
  const s = siegelVon(o, pfeffer);
  if (!s) throw new Error("CENTRIC_PFEFFER fehlt: nichts zu siegeln");
  return { ...o, siegel: s };
}

/** Stimmt das Siegel? Ohne Pfeffer oder ohne Siegel: nein. @param {any} o @param {string|undefined} pfeffer */
export function siegelGueltig(o, pfeffer) {
  if (!istMap(o) || typeof o.siegel !== "string" || !/^[0-9a-f]{64}$/.test(o.siegel)) return false;
  const soll = siegelVon(o, pfeffer);
  return !!soll && timingSafeEqual(Buffer.from(soll, "hex"), Buffer.from(o.siegel, "hex"));
}

/**
 * Siegelpflicht: in jeder Umgebung außer development/test (NODE_ENV des laufenden Prozesses).
 * @param {Record<string, string|undefined>} [env]
 */
export const siegelPflicht = (env = process.env) => !ENTWICKLUNGSUMGEBUNGEN.includes(String(env.NODE_ENV || "").trim().toLowerCase());

/**
 * Projektion eines rohen Jobstatus oder Probestatus: nur erlaubte Felder, jeder Wert geprüft, gesiegelt. Wirft bei einem Wert, der
 * nicht passt (nichts Unbekanntes wird übernommen oder abgeschnitten).
 * @param {string} art  ART_JOB | ART_PROBE
 * @param {any} roh  Inhalt der Statusdatei des Hosts
 * @param {string|undefined} pfeffer
 */
export function projizieren(art, roh, pfeffer) {
  const felder = /** @type {Record<string, (x: any) => boolean>|undefined} */ (FELDER[art]);
  if (!felder) throw new Error("unbekannte Art der Projektion");
  if (!istMap(roh) || roh.art !== art) throw new Error(`Statusdatei gehört nicht zur Art ${art}`);
  /** @type {Record<string, any>} */ const p = { projektion: PROJEKTION_FASSUNG };
  for (const [name, gueltig] of Object.entries(felder)) {
    if (!Object.hasOwn(roh, name) || !gueltig(roh[name])) throw new Error(`Feld ${name} fehlt oder hat keine zulässige Form`);
    p[name] = roh[name];
  }
  return siegeln(p, pfeffer);
}

/**
 * Beglaubigung der Kopien: Prüfsumme (sha256) je vorhandenem Buch, gesiegelt.
 * @param {Record<string, Buffer|string>} inhalte  Dateiname → Inhalt
 * @param {string|undefined} pfeffer
 */
export function kopienBeglaubigen(inhalte, pfeffer) {
  /** @type {Record<string, string>} */ const kopien = {};
  for (const n of Object.keys(inhalte).sort()) kopien[n] = createHash("sha256").update(inhalte[n]).digest("hex");
  return siegeln({ projektion: PROJEKTION_FASSUNG, art: ART_KOPIEN, kopien }, pfeffer);
}

/**
 * Eine Statusdatei lesen und beglaubigen.
 * @param {string} datei
 * @param {string} art  erwartete Art (ART_JOB | ART_PROBE)
 * @param {{env?: Record<string, string|undefined>, streng?: boolean}} [o]  streng: Siegel verlangen (Vorgabe: siegelPflicht())
 * @returns {Promise<any>} null: fehlt oder kein JSON · NICHT_BEGLAUBIGT · sonst der Inhalt ohne Siegel
 */
export async function statusLesen(datei, art, { env = process.env, streng = siegelPflicht() } = {}) {
  let o;
  try { o = JSON.parse(await readFile(datei, "utf8")); } catch { return null; }
  return beglaubigt(o, art, env, streng);
}

/** @param {any} o @param {string} art @param {Record<string, string|undefined>} env @param {boolean} streng */
function beglaubigt(o, art, env, streng) {
  if (!istMap(o)) return o;
  const hatSiegel = Object.hasOwn(o, "siegel");
  if (!hatSiegel) return streng ? NICHT_BEGLAUBIGT : o;
  if (!siegelGueltig(o, env.CENTRIC_PFEFFER) || o.projektion !== PROJEKTION_FASSUNG || o.art !== art) return NICHT_BEGLAUBIGT;
  const { siegel, ...rest } = o;
  void siegel;
  return rest;
}

/**
 * Kopien der Bücher gegen ihre Beglaubigung prüfen (die Bücher selbst prüft der Leser mit ihrem eigenen Siegel).
 * @param {string} ordner  `<Statusordner>/widerrufbuch-letzte`
 * @param {string[]} namen  Dateinamen der Bücher
 * @param {{env?: Record<string, string|undefined>, streng?: boolean}} [o]
 * @returns {Promise<{fehler: string|null, vorhanden: string[]}>}  fehler: Grund ohne Pfad; vorhanden: Bücher, deren Kopie da und beglaubigt ist
 */
export async function kopienPruefen(ordner, namen, { env = process.env, streng = siegelPflicht() } = {}) {
  /** @type {Record<string, Buffer>} */ const da = {};
  for (const n of namen) { try { da[n] = await readFile(path.join(ordner, n)); } catch { /* fehlt */ } }
  let m = null, mDa = true;
  try { m = JSON.parse(await readFile(path.join(ordner, KOPIEN_DATEI), "utf8")); } catch (e) { mDa = (/** @type {any} */ (e)).code !== "ENOENT"; }
  const pflicht = streng;
  if (!m) {
    if (!mDa && Object.keys(da).length === 0) return { fehler: null, vorhanden: [] };
    /* Kopien ohne lesbare Beglaubigung: in der Auslieferung nicht beglaubigt; sonst (Prüfläufe) wie bisher. */
    return pflicht || mDa ? { fehler: "Beglaubigung der Kopien fehlt oder ist unlesbar", vorhanden: [] } : { fehler: null, vorhanden: Object.keys(da) };
  }
  if (!siegelGueltig(m, env.CENTRIC_PFEFFER) || m.projektion !== PROJEKTION_FASSUNG || m.art !== ART_KOPIEN || !istMap(m.kopien))
    return { fehler: "Beglaubigung der Kopien ungültig", vorhanden: [] };
  for (const n of Object.keys(m.kopien)) {
    if (!namen.includes(n) || typeof m.kopien[n] !== "string") return { fehler: "Beglaubigung der Kopien ungültig", vorhanden: [] };
    if (!da[n]) return { fehler: `Kopie ${n} fehlt`, vorhanden: [] };
    const h = createHash("sha256").update(da[n]).digest("hex");
    if (h !== m.kopien[n]) return { fehler: `Kopie ${n} weicht von der Beglaubigung ab`, vorhanden: [] };
  }
  for (const n of Object.keys(da)) if (!Object.hasOwn(m.kopien, n)) return { fehler: `Kopie ${n} ist nicht beglaubigt`, vorhanden: [] };
  return { fehler: null, vorhanden: Object.keys(da) };
}

/* --------------------------------------------------------------------------
   Hostseite (werkzeug/ablage-sicherung.mjs sicherungsstatus-veroeffentlichen / -pruefen; läuft im Bild des Hosts, nicht im
   Dienst): Projektion schreiben, danach so lesen wie der Dienst.
   -------------------------------------------------------------------------- */

/** Atomar schreiben: temporäre Datei im Ordner, auf den Datenträger, dann umbenennen. @param {string} ziel @param {string|Buffer} inhalt */
async function atomar(ziel, inhalt) {
  const tmp = path.join(path.dirname(ziel), `.${path.basename(ziel)}.neu`);
  const fh = await open(tmp, "w", 0o600);
  try { await fh.writeFile(inhalt); await fh.sync(); } finally { await fh.close(); }
  try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
}

/**
 * Projektion des Jobs oder der Probe in den Statusordner schreiben; mit `kopien` zuerst die Kopien der Bücher und deren
 * Beglaubigung, zuletzt die Statusdatei (der Dienst sieht nie einen Status, dessen Kopien noch fehlen). Nichts wird
 * geschrieben, wenn die Eingabe nicht zur Art passt oder ein Feld nicht zulässig ist.
 * @param {{art: string, eingabe: string, ziel: string, kopien?: string|null, buecher?: string[], pfeffer: string|undefined}} o
 * @returns {Promise<{datei: string, kopien: number}>}
 */
export async function veroeffentlichen({ art, eingabe, ziel, kopien = null, buecher = [], pfeffer }) {
  /** @type {any} */ let roh;
  try { roh = JSON.parse(await readFile(eingabe, "utf8")); } catch { throw new Error("Statusdatei des Hosts nicht lesbar"); }
  const projektion = projizieren(art, roh, pfeffer);
  /** @type {Record<string, Buffer>} */ const neu = {};
  if (kopien) {
    for (const b of buecher) {
      let st; try { st = await lstat(path.join(kopien, b)); } catch { continue; }
      if (st.isFile()) neu[b] = await readFile(path.join(kopien, b));
    }
    if (Object.keys(neu).length === 0) throw new Error("Kein Widerrufbuch zum Ablegen gefunden");
  }
  await mkdir(ziel, { recursive: true, mode: 0o700 });
  let n = 0;
  if (kopien) {
    const ordner = path.join(ziel, KOPIE_ORDNER);
    await mkdir(ordner, { recursive: true, mode: 0o700 });
    for (const [b, inhalt] of Object.entries(neu)) await atomar(path.join(ordner, b), inhalt);
    /* Ein Buch, das diesmal nicht gesichert wurde, bleibt als ältere gültige Kopie liegen (ein älterer Stand ist nie ein
       falscher Befund, nur ein schwächerer) und wird mit seiner Prüfsumme beglaubigt. */
    /** @type {Record<string, Buffer>} */ const alle = {};
    for (const b of buecher) { try { alle[b] = await readFile(path.join(ordner, b)); } catch { /* fehlt */ } }
    await atomar(path.join(ordner, KOPIEN_DATEI), JSON.stringify(kopienBeglaubigen(alle, pfeffer)) + "\n");
    n = Object.keys(alle).length;
  }
  const datei = art === ART_PROBE ? PROBE_DATEI : JOB_DATEI;
  await atomar(path.join(ziel, datei), JSON.stringify(projektion) + "\n");
  return { datei, kopien: n };
}

/**
 * So lesen, wie der Dienst es in der Auslieferung tut (Siegel Pflicht): Befund je Datei, ohne Pfade.
 * @param {{ziel: string, buecher: string[], env?: Record<string, string|undefined>}} o
 * @returns {Promise<{job: string, probe: string, kopien: string, ok: boolean}>}
 */
export async function veroeffentlichtPruefen({ ziel, buecher, env = process.env }) {
  const bewerten = (/** @type {any} */ x) => (x === null ? "fehlt" : x === NICHT_BEGLAUBIGT || !istMap(x) ? "nicht-beglaubigt" : "ok");
  const job = bewerten(await statusLesen(path.join(ziel, JOB_DATEI), ART_JOB, { env, streng: true }));
  const probe = bewerten(await statusLesen(path.join(ziel, PROBE_DATEI), ART_PROBE, { env, streng: true }));
  const k = await kopienPruefen(path.join(ziel, KOPIE_ORDNER), buecher, { env, streng: true });
  const kopien = k.fehler ? "nicht-beglaubigt" : k.vorhanden.length ? "ok" : "fehlt";
  return { job, probe, kopien, ok: job === "ok" && kopien === "ok" && probe !== "nicht-beglaubigt" };
}
