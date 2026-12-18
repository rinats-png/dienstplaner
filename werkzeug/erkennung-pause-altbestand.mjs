#!/usr/bin/env node
/* ==========================================================================
   ERKENNUNGSLAUF PAUSE IM ALTBESTAND (ENTSCHEIDUNGSLISTE P2-16) — nur lesend

   Zählt auf einer KOPIE (Sicherung oder Ablage-Kopie), wie viele gespeicherte Ist-Zeiten (`erfassung`) eine Pause
   tragen, die das Speichern heute abweisen würde: leer (""), negativ, kein ganzer Minutenwert 0–180 (Text, Kommazahl,
   über 180) oder nicht kürzer als die Anwesenheit. Betreiberentscheidung 25.11.2026: Altbestand wird nicht geändert
   (P2-16 A); dieser Lauf ist die Vorbedingung („Erkennungslauf vor jeder Variante“) und ändert nichts.

     node werkzeug/erkennung-pause-altbestand.mjs <Pfad zur Sicherungskopie>

   Nur lesend wie erkennung-lohnexport.mjs (lesende Ablage, Abdruck vor/nach dem Lauf, kein Netz, nie Livedaten).
   Ausgabe: je Raum ein Pseudonym (HMAC, Laufschlüssel zufällig), Zählungen und Monate JJJJ-MM — nie Namen,
   Personenkennungen oder Zeiten.  Ausgang: 0 = nichts gefunden, 2 = Fund, 1 = Fehler.
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { pauseAngabe } from "../server/lib/zeiterfassung.mjs";
import { pauseZuLang } from "../server/lib/zeitregeln.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { NICHTS: 0, FEHLER: 1, FUND: 2 };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const UHR = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
export const ARTEN = ["leer", "negativ", "ungueltig", "ueberAnwesenheit"];

/**
 * Art der auffälligen Pause einer gespeicherten Ist-Zeit oder null (keine Angabe, gültig).
 * @param {any} e Eintrag aus `erfassung`
 * @param {string} tag JJJJ-MM-TT
 */
export function pauseArt(e, tag) {
  if (!objekt(e) || e.pause === undefined || e.pause === null) return null;
  if (e.pause === "") return "leer";
  if (typeof e.pause === "number" && e.pause < 0) return "negativ";
  const p = pauseAngabe(e.pause);
  if (p === null) return "ungueltig";
  if (p !== undefined && UHR.test(String(e.start)) && UHR.test(String(e.ende)) && pauseZuLang(e.start, e.ende, p, tag, e.zweiterAbschnitt)) return "ueberAnwesenheit";
  return null;
}

/** @param {any} m ein Betrieb (Mandant) */
export function befundJeBetrieb(m) {
  const zaehl = { leer: 0, negativ: 0, ungueltig: 0, ueberAnwesenheit: 0 };
  const monate = new Set();
  const er = objekt(m) && objekt(m.erfassung) ? m.erfassung : {};
  for (const k of Object.keys(er)) {
    const tag = String(k).split("|")[1] || "";
    const art = pauseArt(er[k], tag);
    if (!art) continue;
    zaehl[/** @type {keyof typeof zaehl} */ (art)]++;
    if (/^\d{4}-\d{2}/.test(tag)) monate.add(tag.slice(0, 7));
  }
  return { ...zaehl, monate: [...monate].sort() };
}

/** @param {string} wurzel @param {Buffer} laufschluessel */
export async function erkennen(wurzel, laufschluessel) {
  const store = lesendeAblage(path.join(wurzel, "centric"));
  const alle = (await store.list({})).blobs.map((/** @type {{key: string}} */ b) => b.key);
  const raeume = [...new Set(alle.filter((k) => k.startsWith("kern:") || k.startsWith("bestand:")).map((k) => k.slice(k.indexOf(":") + 1)))]
    .filter(Boolean).sort();
  const zuRaum = (/** @type {string} */ k) => raeume.some((r) => k === `journal:${r}` || k.startsWith(`scherbe:${r}:`) || k.startsWith(`stand:${r}:`));
  const fremd = alle.filter((k) => /^(journal|scherbe|stand):/.test(k) && !zuRaum(k)).length;
  if (fremd > 0)
    throw new ErkennungsFehler(`Unvollständiger Bestand: ${fremd} Schlüssel (Journal/Scherbe/Stand) ohne Kern oder Bestand — nicht ausgewertet.`, AUSGANG.FEHLER);
  /** @type {any[]} */ const zeilen = [];
  for (const raum of raeume) {
    let gelesen;
    try { gelesen = await bestandLesenStreng(store, raum); }
    catch { throw new ErkennungsFehler("Lesefehler: Bestand eines Raums nicht lesbar (Kern, Scherbe oder Journal).", AUSGANG.FEHLER); }
    const mandanten = gelesen && objekt(gelesen.bestand) && Array.isArray(gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : null;
    if (!mandanten) throw new ErkennungsFehler("Lesefehler: Bestand eines Raums ohne Betriebsliste.", AUSGANG.FEHLER);
    const b = mandanten.map(befundJeBetrieb);
    const z = { raum: createHmac("sha256", laufschluessel).update(`raum\0${raum}`).digest("hex").slice(0, 12), betriebe: mandanten.length,
      leer: 0, negativ: 0, ungueltig: 0, ueberAnwesenheit: 0, monate: /** @type {string[]} */ ([...new Set(b.flatMap((x) => x.monate))].sort()) };
    for (const x of b) for (const a of ARTEN) /** @type {any} */ (z)[a] += /** @type {any} */ (x)[a];
    zeilen.push(z);
  }
  const fund = zeilen.filter((z) => ARTEN.some((a) => z[a] > 0));
  return { raeume: zeilen.length, fund, ausgang: fund.length ? AUSGANG.FUND : AUSGANG.NICHTS };
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    if (argv.length !== 1 || argv[0].startsWith("--")) throw new ErkennungsFehler("Aufruf: node werkzeug/erkennung-pause-altbestand.mjs <Pfad zur Sicherungskopie>", AUSGANG.FEHLER);
    const istSicherung = await import("node:fs/promises").then((f) => f.stat(path.join(path.resolve(argv[0]), "MANIFEST.json")).then(() => true, () => false));
    let ein;
    try { ein = await eingabeBestimmen(istSicherung ? { sicherung: argv[0], env } : { daten: argv[0], kopie: true, env }); }
    catch (e) { throw e instanceof ErkennungsFehler ? new ErkennungsFehler(e.message, AUSGANG.FEHLER) : e; }
    const vorher = await abdruck(ein.eingabe);
    const schluesselText = env.ERKENNUNG_LAUFSCHLUESSEL || undefined;
    if (schluesselText !== undefined && !/^[0-9a-fA-F]{32,128}$/.test(schluesselText))
      throw new ErkennungsFehler("ERKENNUNG_LAUFSCHLUESSEL: 32 bis 128 Hex-Zeichen erwartet.", AUSGANG.FEHLER);
    const erg = await erkennen(ein.wurzel, schluesselText ? Buffer.from(schluesselText, "hex") : randomBytes(32));
    if ((await abdruck(ein.eingabe)) !== vorher)
      throw new ErkennungsFehler("Die Eingabe hat sich während des Laufs verändert — Ergebnis verworfen.", AUSGANG.FEHLER);
    aus(`Erkennungslauf Pause im Altbestand (${ein.art}): ${erg.raeume} Räume, ${erg.fund.length} mit Fund.\n`);
    for (const r of erg.fund) aus(`  Raum ${r.raum}: leer ${r.leer}, negativ ${r.negativ}, ungültig ${r.ungueltig}, nicht kürzer als die Anwesenheit ${r.ueberAnwesenheit}; Monate ${r.monate.join(", ")}\n`);
    aus(erg.fund.length ? "FUND: Gespeicherte Ist-Zeiten mit auffälliger Pause (nur gezählt, nichts geändert) — dem Betreiber melden (P2-16).\n" : "Nichts gefunden.\n");
    return erg.ausgang;
  } catch (e) {
    if (e instanceof ErkennungsFehler) { fehler(`FEHLER: ${e.message}`); return AUSGANG.FEHLER; }
    fehler(`FEHLER: unerwarteter Fehler (${/** @type {any} */ (e)?.name || "Error"}). Lauf abgebrochen, nichts geschrieben.`);
    return AUSGANG.FEHLER;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = await main(process.argv.slice(2));
}
