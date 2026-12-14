#!/usr/bin/env node
/* ==========================================================================
   ERKENNUNGSLAUF ZEITMODELL-FELDER IM ALTBESTAND (ZEIT-B Schritt 3, Plan § 3.6) — nur lesend

   Zählt auf einer KOPIE (Sicherung oder Ablage-Kopie), wie viele gespeicherte Stempel (`einstempeln`, auch das zweite
   Paar `abschnitt2`) Felder mit den Namen der Zeitmodell-Signatur tragen (zeitmodell, zeitzone, zeitzonenVersion,
   startKalendertag, endeKalendertag, zeitStart, zeitEnde) — je Feldname, und wie sie einzuordnen wären:
   Modell 2 vollständig, Modell 2 unvollständig (N3), unbekanntes Modell mit/ohne vollständige Signatur.
   Vorbedingung für den Merge von Schritt 3 (Kollisionsscan) und Beleg für die Rückfallregel. Ändert nichts.

     node werkzeug/erkennung-zeitmodell-kollision.mjs <Pfad zur Sicherungskopie>

   Nur lesend wie erkennung-pause-altbestand.mjs (lesende Ablage, Abdruck vor/nach dem Lauf, kein Netz, nie Livedaten).
   Ausgabe: je Raum ein Pseudonym (HMAC, Laufschlüssel zufällig), Zählungen je Feldname und je Einordnung, Monate
   JJJJ-MM — nie Namen, Personenkennungen, Zeiten oder Feldwerte.  Ausgang: 0 = nichts gefunden, 2 = Fund, 1 = Fehler.
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { KOLLISIONSFELDER, kollisionsfelderVon, zeitmodellVon, signaturVollstaendig, UNBEKANNT } from "../server/lib/zeitmodell.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { NICHTS: 0, FEHLER: 1, FUND: 2 };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
export const EINORDNUNGEN = ["modell2Vollstaendig", "modell2Unvollstaendig", "unbekanntMitSignatur", "unbekanntOhneSignatur", "modell1MitFeld"];

/**
 * Einordnung eines Stempels mit mindestens einem Kollisionsfeld, sonst null.
 * @param {any} e
 * @returns {string|null}
 */
export function einordnung(e) {
  if (kollisionsfelderVon(e).length === 0) return null;
  const m = zeitmodellVon(e), sig = signaturVollstaendig(e);
  if (m === 2) return sig ? "modell2Vollstaendig" : "modell2Unvollstaendig";
  if (m === UNBEKANNT) return sig ? "unbekanntMitSignatur" : "unbekanntOhneSignatur";
  return "modell1MitFeld";
}

/** @param {any} m ein Betrieb (Mandant) */
export function befundJeBetrieb(m) {
  const felder = Object.fromEntries(KOLLISIONSFELDER.map((f) => [f, 0]));
  const ein = Object.fromEntries(EINORDNUNGEN.map((f) => [f, 0]));
  const monate = new Set();
  let stempel = 0;
  const st = objekt(m) && objekt(m.einstempeln) ? m.einstempeln : {};
  for (const k of Object.keys(st)) {
    const tag = String(k).split("|")[1] || "";
    /* Der Stempel selbst und sein zweites Paar (geteilter Dienst) — beide sind Stempeldatensätze. */
    for (const e of [st[k], objekt(st[k]) ? st[k].abschnitt2 : undefined]) {
      if (!objekt(e)) continue;
      stempel++;
      const art = einordnung(e);
      if (!art) continue;
      ein[art]++;
      for (const f of kollisionsfelderVon(e)) felder[f]++;
      if (/^\d{4}-\d{2}/.test(tag)) monate.add(tag.slice(0, 7));
    }
  }
  return { stempel, felder, ein, monate: [...monate].sort() };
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
      stempel: 0, felder: Object.fromEntries(KOLLISIONSFELDER.map((f) => [f, 0])), ein: Object.fromEntries(EINORDNUNGEN.map((f) => [f, 0])),
      monate: /** @type {string[]} */ ([...new Set(b.flatMap((x) => x.monate))].sort()) };
    for (const x of b) {
      z.stempel += x.stempel;
      for (const f of KOLLISIONSFELDER) /** @type {any} */ (z.felder)[f] += /** @type {any} */ (x.felder)[f];
      for (const a of EINORDNUNGEN) /** @type {any} */ (z.ein)[a] += /** @type {any} */ (x.ein)[a];
    }
    zeilen.push(z);
  }
  const fund = zeilen.filter((z) => EINORDNUNGEN.some((a) => /** @type {any} */ (z.ein)[a] > 0));
  return { raeume: zeilen.length, stempel: zeilen.reduce((a, z) => a + z.stempel, 0), fund, ausgang: fund.length ? AUSGANG.FUND : AUSGANG.NICHTS };
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    if (argv.length !== 1 || argv[0].startsWith("--")) throw new ErkennungsFehler("Aufruf: node werkzeug/erkennung-zeitmodell-kollision.mjs <Pfad zur Sicherungskopie>", AUSGANG.FEHLER);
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
    aus(`Erkennungslauf Zeitmodell-Felder im Altbestand (${ein.art}): ${erg.raeume} Räume, ${erg.stempel} Stempel, ${erg.fund.length} Räume mit Fund.\n`);
    for (const r of erg.fund) {
      aus(`  Raum ${r.raum}: Felder ${KOLLISIONSFELDER.filter((f) => r.felder[f] > 0).map((f) => `${f} ${r.felder[f]}`).join(", ")}; `
        + `Einordnung ${EINORDNUNGEN.filter((a) => r.ein[a] > 0).map((a) => `${a} ${r.ein[a]}`).join(", ")}; Monate ${r.monate.join(", ")}\n`);
    }
    aus(erg.fund.length
      ? "FUND: Stempel mit Zeitmodell-Feldnamen (nur gezählt, nichts geändert) — Herkunft klären, Rückfallregel prüfen (ZEIT-B Plan 3.6, 6.2).\n"
      : "Nichts gefunden: kein Stempel trägt ein Feld der Zeitmodell-Signatur.\n");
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
