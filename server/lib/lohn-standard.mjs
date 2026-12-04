/* ==========================================================================
   STICHTAG DES LOHN-STANDARDS FESTSCHREIBEN (S7 Nr. 8, Review-Befund 3)

   CENTRIC_LOHN_FREIGABE_STANDARD_AB gilt nur, wenn der Server ihn beim ERSTEN Beobachten in der Zukunft sieht
   (mindestens im nächsten vollen Monat, Berlin). Dann schreibt er ihn fest:

     Z  <CENTRIC_ZUSTAND>/lohn-freigabe-standard.json   { ab, beobachtet }

   Der Zustand liegt außerhalb der Ablage und wird nie zurückgesichert — eine Rücksicherung macht den Wert nicht
   wieder „neu“. Danach gilt der festgeschriebene Wert; ein später geänderter (etwa rückwirkend zurückgesetzter)
   Wert in der Umgebung wirkt nicht und erzeugt einen Warnhinweis. Ein Wert, der beim ersten Beobachten schon im
   laufenden oder einem vergangenen Monat liegt, wirkt nie (Warnhinweis, nichts festgeschrieben). Rückweg: den Wert
   aus der Umgebung entfernen — dann wirkt der Standard nicht; die Datei bleibt und hält den ersten Wert fest.
   Fail-closed: Ist der Zustand nicht les- oder schreibbar, wirkt der Standard nicht (Warnhinweis).

   Beobachtet wird bei jeder Anfrage an /api (daten.mjs), aber nur, wenn ein Wert gesetzt ist; ist der Wert schon
   festgeschrieben oder abgewiesen, ohne Dateizugriff aus dem Speicher.
   ========================================================================== */
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { lohnStichtagRoh, lohnStandardFestSetzen, LOHN_FREIGABE_STANDARD_FRUEHESTENS } from "./schalter.mjs";

export const LOHN_STANDARD_DATEI = "lohn-freigabe-standard.json";
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const berlinMonat = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }).slice(0, 7);

/** Speicher: zuletzt gesehener Umgebungswert und Ergebnis (nur, wenn es sich ohne Dateizugriff nicht mehr ändert). */
let merk = /** @type {{ roh: string, ab: string | null, warnung?: string } | null} */ (null);
const gewarnt = new Set();
const warnen = (/** @type {string} */ t) => { if (!gewarnt.has(t)) { gewarnt.add(t); console.warn(`Lohn-Standard: ${t}`); } return t; };

/** Nur für Prüfungen: den Speicher vergessen (die Datei bleibt). */
export function lohnStandardZuruecksetzen() { merk = null; gewarnt.clear(); lohnStandardFestSetzen(null); }

async function dateiLesen(verz) {
  let roh;
  try { roh = await readFile(path.join(verz, LOHN_STANDARD_DATEI), "utf8"); } catch (e) {
    if (e && /** @type {any} */ (e).code === "ENOENT") return null;
    throw e;
  }
  const d = JSON.parse(roh);
  if (!d || typeof d.ab !== "string" || !MONAT.test(d.ab)) throw new Error("Datei ungültig");
  return d;
}
async function dateiSchreiben(verz, inhalt) {
  await mkdir(verz, { recursive: true, mode: 0o700 });
  const ziel = path.join(verz, LOHN_STANDARD_DATEI);
  const tmp = `${ziel}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  const fh = await open(tmp, "wx", 0o600);
  try { await fh.writeFile(JSON.stringify(inhalt)); await fh.sync(); } finally { await fh.close(); }
  try { await rename(tmp, ziel); } catch (e) { await rm(tmp, { force: true }); throw e; }
}

/**
 * Nachprüfung (Hostverlust): die Datei mit dem früher festgeschriebenen Stichtag neu anlegen — nur diese Datei, nur wenn
 * sie fehlt (nie überschreiben), nur in ein bestehendes Verzeichnis, Rechte 600. Werkzeug: werkzeug/lohn-standard-festschreiben.mjs.
 * Anders als die erste Beobachtung prüft es nicht, ob der Wert in der Zukunft liegt: Er stammt aus der Zeit vor dem Verlust.
 * @param {string} verz Zustandsverzeichnis
 * @param {string} ab JJJJ-MM (ab LOHN_FREIGABE_STANDARD_FRUEHESTENS)
 * @param {{ beobachtet?: string }} [opt] ursprünglicher Beobachtungszeitpunkt (ISO), falls bekannt
 */
export async function lohnStandardDateiAnlegen(verz, ab, opt = {}) {
  if (typeof ab !== "string" || !MONAT.test(ab) || ab < LOHN_FREIGABE_STANDARD_FRUEHESTENS)
    throw new Error(`Stichtag ungültig (JJJJ-MM, frühestens ${LOHN_FREIGABE_STANDARD_FRUEHESTENS}).`);
  const beobachtet = opt.beobachtet === undefined ? null : String(opt.beobachtet);
  if (beobachtet !== null && Number.isNaN(Date.parse(beobachtet))) throw new Error("--beobachtet ist kein Zeitpunkt (ISO).");
  const st = await stat(verz);
  if (!st.isDirectory()) throw new Error(`${verz} ist kein Verzeichnis.`);
  const datei = path.join(verz, LOHN_STANDARD_DATEI);
  let fh;
  try { fh = await open(datei, "wx", 0o600); } catch (e) {
    if (e && /** @type {any} */ (e).code === "EEXIST") throw new Error(`${datei} besteht schon — nichts geschrieben (nie überschreiben).`);
    throw e;
  }
  try {
    await fh.writeFile(JSON.stringify({ ab, ...(beobachtet !== null ? { beobachtet } : {}), wiederhergestellt: new Date().toISOString() }));
    await fh.sync();
  } finally { await fh.close(); }
  await chmod(datei, 0o600);
  return { datei, ab };
}

/**
 * Den Stichtag beobachten und, beim ersten Mal in der Zukunft, festschreiben. Setzt den wirksamen Wert in schalter.mjs.
 * @returns {Promise<{ ab: string | null, warnung?: string }>}
 */
export async function lohnStandardBeobachten() {
  const roh = lohnStichtagRoh();
  if (roh === null) { lohnStandardFestSetzen(null); return { ab: null }; }
  if (merk && merk.roh === roh) { lohnStandardFestSetzen(merk.ab); return { ab: merk.ab, ...(merk.warnung ? { warnung: merk.warnung } : {}) }; }
  let ergebnis;
  try {
    const verz = zustandsVerzeichnis();
    const d = await dateiLesen(verz);
    if (d) {
      ergebnis = d.ab === roh ? { ab: d.ab }
        : { ab: d.ab, warnung: warnen(`Stichtag ${roh} weicht vom festgeschriebenen ${d.ab} ab — es gilt ${d.ab} (festgeschrieben bei der ersten Beobachtung).`) };
    } else if (roh > berlinMonat()) {
      await dateiSchreiben(verz, { ab: roh, beobachtet: new Date().toISOString() });
      ergebnis = { ab: roh };
    } else {
      ergebnis = { ab: null, warnung: warnen(`Stichtag ${roh} liegt bei der ersten Beobachtung nicht in der Zukunft (frühestens der nächste Monat) — er wirkt nicht.`) };
    }
  } catch (e) {
    lohnStandardFestSetzen(null);
    return { ab: null, warnung: warnen(`Zustand nicht nutzbar (${e && /** @type {any} */ (e).message}) — der Standard wirkt nicht.`) };
  }
  merk = { roh, ...ergebnis };
  lohnStandardFestSetzen(ergebnis.ab);
  return ergebnis;
}
