#!/usr/bin/env node
/* ==========================================================================
   ERKENNUNGSLAUF LOHNEXPORT (V4.0-Schnitt C1, docs/acc45/wp16c-nachweis.md) — nur lesend

   Stand 2026-11-29: Lohnexport und Korrekturrevisionen sind aktiv (LOHNEXPORT_AN=true); die frühere Festfahr-Sorge des
   V4.0-Schnitts (Altbestand mit Exportmarke oder laufender Korrektur ohne Korrekturweg) entfällt. Der Lauf bleibt als
   Altbestand-Prüfung: Er zählt Monate mit Exportmarke, laufender Korrektur und gespeicherten Revisionen VOR dem
   Produktions-Release auf einer Kopie, damit die Leitung weiß, welche Monate nur noch über den Korrekturweg geändert werden:

     node werkzeug/erkennung-lohnexport.mjs <Pfad zur Sicherungskopie>

   Der Pfad ist eine Sicherung (Ordner mit MANIFEST.json) oder die Kopie einer Ablage (Ordner mit Räumen, Scherben,
   Journal). Gilt NUR für Kopien, nie für Livedaten (die Prüfungen von erkennung-gestrandete-betriebe.mjs lehnen eine
   benutzte Ablage und CENTRIC_DATEN ab). Ergebnis dem Betreiber melden.

   Nur lesend: keine Schreibzugriffe (die Ablage wird mit der lesenden Ablage und bestandLesenStreng gelesen), kein
   Netz; Abdruck der Eingabe vor/nach dem Lauf. Ausgabe: je Raum ein Pseudonym (HMAC, 12 Hex, Laufschlüssel zufällig),
   Zählungen und Monate JJJJ-MM — nie Namen, Personendaten oder Kennungen.

   Ausgang: 0 = nichts gefunden, 2 = Fund, 1 = Fehler (Lesefehler, abgelehnte Eingabe, Eingabe verändert).
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { ABSCHLUSS_FELD, MONAT, laufendeKorrekturMonate } from "../server/lib/monatsabschluss.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { NICHTS: 0, FEHLER: 1, FUND: 2 };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Zählt je Betrieb eines Bestands: Monate mit Exportmarke, laufende Korrekturen, gespeicherte Revisionen.
 * @param {any} m  ein Betrieb (Mandant)
 */
export function befundJeBetrieb(m) {
  const a = objekt(m) && objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : {};
  const monate = Object.keys(a).filter((k) => MONAT.test(k) && objekt(a[k])).sort();
  const marke = monate.filter((k) => objekt(a[k].lohnexport) || a[k].lohnexportiert === true);
  const revisionen = monate.filter((k) => Array.isArray(a[k].revisionen) && a[k].revisionen.length > 0);
  const korrektur = laufendeKorrekturMonate(m).filter((k) => MONAT.test(k));
  return { marke, korrektur, revisionen };
}

/** @param {string} wurzel @param {Buffer} laufschluessel */
export async function erkennen(wurzel, laufschluessel) {
  const store = lesendeAblage(path.join(wurzel, "centric"));
  const alle = (await store.list({})).blobs.map((/** @type {{key: string}} */ b) => b.key);
  const raeume = [...new Set(alle.filter((k) => k.startsWith("kern:") || k.startsWith("bestand:")).map((k) => k.slice(k.indexOf(":") + 1)))]
    .filter(Boolean).sort();
  /* Schlüssel von Journal, Scherben oder Standzeiger, die zu keinem Raum mit Kern/Bestand gehören: der Bestand ist
     unvollständig und wird nicht ausgewertet — lieber Fehler als „0 Räume“ (False Negative). */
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
    const uniq = (/** @type {string[][]} */ l) => [...new Set(l.flat())].sort();
    zeilen.push({ raum: createHmac("sha256", laufschluessel).update(`raum\0${raum}`).digest("hex").slice(0, 12),
      betriebe: mandanten.length,
      marke: b.reduce((n, x) => n + x.marke.length, 0), korrektur: b.reduce((n, x) => n + x.korrektur.length, 0),
      revisionen: b.reduce((n, x) => n + x.revisionen.length, 0),
      monate: uniq(b.map((x) => [...x.marke, ...x.korrektur, ...x.revisionen])) });
  }
  const fund = zeilen.filter((z) => z.marke + z.korrektur + z.revisionen > 0);
  return { raeume: zeilen.length, fund, ausgang: fund.length ? AUSGANG.FUND : AUSGANG.NICHTS };
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    if (argv.length !== 1 || argv[0].startsWith("--")) throw new ErkennungsFehler("Aufruf: node werkzeug/erkennung-lohnexport.mjs <Pfad zur Sicherungskopie>", AUSGANG.FEHLER);
    const istSicherung = await import("node:fs/promises").then((f) => f.stat(path.join(path.resolve(argv[0]), "MANIFEST.json")).then(() => true, () => false));
    let ein;
    try { ein = await eingabeBestimmen(istSicherung ? { sicherung: argv[0], env } : { daten: argv[0], kopie: true, env }); }
    catch (e) { throw e instanceof ErkennungsFehler ? new ErkennungsFehler(e.message, AUSGANG.FEHLER) : e; }
    const vorher = await abdruck(ein.eingabe);
    const schluesselText = env.ERKENNUNG_LAUFSCHLUESSEL || undefined;   // wie beim Schwesterwerkzeug: gleiche Pseudonyme je Raum
    if (schluesselText !== undefined && !/^[0-9a-fA-F]{32,128}$/.test(schluesselText))
      throw new ErkennungsFehler("ERKENNUNG_LAUFSCHLUESSEL: 32 bis 128 Hex-Zeichen erwartet.", AUSGANG.FEHLER);
    const erg = await erkennen(ein.wurzel, schluesselText ? Buffer.from(schluesselText, "hex") : randomBytes(32));
    if ((await abdruck(ein.eingabe)) !== vorher)
      throw new ErkennungsFehler("Die Eingabe hat sich während des Laufs verändert — Ergebnis verworfen.", AUSGANG.FEHLER);
    const z = (/** @type {string} */ k) => erg.fund.reduce((n, r) => n + r[k], 0);
    aus(`Erkennungslauf Lohnexport (${ein.art}): ${erg.raeume} Räume, ${erg.fund.length} mit Fund.\n`);
    for (const r of erg.fund) aus(`  Raum ${r.raum}: Exportmarke ${r.marke}, laufende Korrektur ${r.korrektur}, Revisionen ${r.revisionen}; Monate ${r.monate.join(", ")}\n`);
    aus(erg.fund.length ? `FUND: Exportmarken ${z("marke")}, laufende Korrekturen ${z("korrektur")}, Revisionen ${z("revisionen")} — dem Betreiber melden.\n`
      : "Nichts gefunden.\n");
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
