#!/usr/bin/env node
/* ==========================================================================
   ERKENNUNGSLAUF MODULDATEN JE RAUM (MODINERT-L3) — nur lesend, auf einer KOPIE

   Die Produktion hat keinen Modulcode; neue Moduldaten entstehen dort nicht. Dieses Werkzeug zählt auf einer Sicherung oder
   Ablage-KOPIE (Staging, Testdaten), ob im Altbestand Einträge der Branchenmodule liegen:
   - Moduldaten: die Betriebsfelder aller Module (Registry BRANCHENMODULE, `datenfelder`), die Bereiche der Einheiten
     (`einheiten[].bereiche`) und geteilte Dienste (`dienstarten[].zweiterAbschnitt`);
   - Altmodul-Teile: die Moduleinstellungen (`einstellungen.branchenmodule`, `.regelwerte`, `.modulprotokoll`,
     `.moduldatenLoeschvermerke`, `.bereichsArchivAntrag`, MODULEINSTELLUNGEN_FELDER).
   Ausgegeben werden nur Zahlen je Raum (Pseudonym) und Feldname; nie Namen, Personenkennungen, Zeiten oder Feldwerte.
   Ändert nichts, löscht nichts: Bei Treffern ist ein Löschen nach der Testdaten-Vorgabe nur mit Betreiberentscheidung möglich.

     node werkzeug/erkennung-moduldaten.mjs <Pfad zur Sicherungskopie oder Ablage-Kopie>

   Nur lesend wie erkennung-zeitmodell-kollision.mjs (lesende Ablage, Abdruck vor/nach dem Lauf, kein Netz, nie Livedaten,
   nie ohne Kopie). Läuft nie gegen die Produktion ohne Freigabe.
   Ausgang: 0 = „0 Moduldaten je Raum“, 2 = Treffer, 1 = Fehler (Lesefehler, unvollständiger Bestand, ungültige Eingabe).
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { BRANCHENMODULE, MODULEINSTELLUNGEN_FELDER } from "../server/lib/branchenmodule.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { NICHTS: 0, FEHLER: 1, TREFFER: 2 };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Betriebsfelder der Module aus der Registry (nicht fest verdrahtet: ein neues Modul-Datenfeld wird mitgezählt). */
export const MODULDATENFELDER = Object.freeze([...new Set(BRANCHENMODULE.flatMap((/** @type {any} */ x) => (Array.isArray(x.datenfelder) ? x.datenfelder : [])))].sort());

/** Anzahl der Einträge eines Feldes: Objekt = Schlüssel, Liste = Länge, anderer nicht leerer Wert = 1, sonst 0. @param {any} v */
export function eintraege(v) {
  if (v === undefined || v === null || v === "" || v === false) return 0;
  if (Array.isArray(v)) return v.length;
  if (objekt(v)) return Object.keys(v).length;
  return 1;
}

/** @param {any} m ein Betrieb (Mandant) @returns {{moduldaten: Record<string, number>, altmodul: Record<string, number>}} */
export function zaehlenJeBetrieb(m) {
  /** @type {Record<string, number>} */ const moduldaten = {};
  /** @type {Record<string, number>} */ const altmodul = {};
  if (!objekt(m)) return { moduldaten, altmodul };
  for (const f of MODULDATENFELDER) { const n = eintraege(m[f]); if (n > 0) moduldaten[f] = n; }
  const bereiche = (Array.isArray(m.einheiten) ? m.einheiten : []).reduce((/** @type {number} */ a, /** @type {any} */ e) => a + (objekt(e) ? eintraege(e.bereiche) : 0), 0);
  if (bereiche > 0) moduldaten["einheiten[].bereiche"] = bereiche;
  const geteilt = (Array.isArray(m.dienstarten) ? m.dienstarten : []).filter((/** @type {any} */ d) => objekt(d) && eintraege(d.zweiterAbschnitt) > 0).length;
  if (geteilt > 0) moduldaten["dienstarten[].zweiterAbschnitt"] = geteilt;
  const ein = objekt(m.einstellungen) ? m.einstellungen : {};
  for (const f of MODULEINSTELLUNGEN_FELDER) { const n = eintraege(ein[f]); if (n > 0) altmodul[`einstellungen.${f}`] = n; }
  return { moduldaten, altmodul };
}

const addieren = (/** @type {Record<string, number>} */ a, /** @type {Record<string, number>} */ b) => { for (const [k, n] of Object.entries(b)) a[k] = (a[k] || 0) + n; };
const summe = (/** @type {Record<string, number>} */ o) => Object.values(o).reduce((a, n) => a + n, 0);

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
  /** @type {Array<{raum: string, betriebe: number, moduldaten: Record<string, number>, altmodul: Record<string, number>}>} */ const zeilen = [];
  for (const raum of raeume) {
    let gelesen;
    try { gelesen = await bestandLesenStreng(store, raum); }
    catch { throw new ErkennungsFehler("Lesefehler: Bestand eines Raums nicht lesbar (Kern, Scherbe oder Journal).", AUSGANG.FEHLER); }
    const mandanten = gelesen && objekt(gelesen.bestand) && Array.isArray(gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : null;
    if (!mandanten) throw new ErkennungsFehler("Lesefehler: Bestand eines Raums ohne Betriebsliste.", AUSGANG.FEHLER);
    const z = { raum: createHmac("sha256", laufschluessel).update(`raum\0${raum}`).digest("hex").slice(0, 12), betriebe: mandanten.length,
      moduldaten: /** @type {Record<string, number>} */ ({}), altmodul: /** @type {Record<string, number>} */ ({}) };
    for (const m of mandanten) { const b = zaehlenJeBetrieb(m); addieren(z.moduldaten, b.moduldaten); addieren(z.altmodul, b.altmodul); }
    zeilen.push(z);
  }
  const treffer = zeilen.filter((z) => summe(z.moduldaten) + summe(z.altmodul) > 0);
  return { raeume: zeilen.length, treffer, ausgang: treffer.length ? AUSGANG.TREFFER : AUSGANG.NICHTS };
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    if (argv.length !== 1 || argv[0].startsWith("--")) throw new ErkennungsFehler("Aufruf: node werkzeug/erkennung-moduldaten.mjs <Pfad zur Sicherungskopie oder Ablage-Kopie>", AUSGANG.FEHLER);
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
    aus(`Erkennungslauf Moduldaten (${ein.art}): ${erg.raeume} Räume, ${erg.treffer.length} Räume mit Treffern.\n`);
    for (const r of erg.treffer) {
      const teil = (/** @type {Record<string, number>} */ o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join(", ");
      aus(`  Raum ${r.raum} (${r.betriebe} Betriebe): Moduldaten ${summe(r.moduldaten)}${summe(r.moduldaten) ? ` (${teil(r.moduldaten)})` : ""}; `
        + `Altmodul-Teile ${summe(r.altmodul)}${summe(r.altmodul) ? ` (${teil(r.altmodul)})` : ""}\n`);
    }
    aus(erg.treffer.length
      ? "TREFFER: Einträge der Branchenmodule im Altbestand (nur gezählt, nichts geändert). Löschen nur nach der Testdaten-Vorgabe und mit Betreiberentscheidung.\n"
      : "0 Moduldaten je Raum: kein Eintrag in den Modul-Datenfeldern und keine Altmodul-Teile.\n");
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
