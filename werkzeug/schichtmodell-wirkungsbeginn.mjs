#!/usr/bin/env node
/* ==========================================================================
   VORPRÜFUNG WIRKUNGSBEGINN DER SCHICHTMODELLE (Betreiberentscheidung E-9, 2026-12-03; P2-27/P2-28 B) — nur lesend

   Vor dem Setzen von CENTRIC_SCHICHTMODELL_WIRKUNG_AB auf einer Datenkopie (Sicherung lokal entschlüsselt in ein
   Wegwerfverzeichnis, oder synthetische Kopie):

     node werkzeug/schichtmodell-wirkungsbeginn.mjs <Pfad zur Kopie> [--ab JJJJ-MM-01] [--heute JJJJ-MM-TT]

   Ohne --ab: der früheste zulässige Stichtag für den ganzen Bestand (Erster eines Monats, frühestens 2027-01-01,
   frühestens der Folgemonat von heute, nach dem spätesten abgeschlossenen, freigegebenen oder veröffentlichten Monat
   aller Betriebe). Mit --ab: ob dieser Stichtag passt; je Raum die geschützten Monate ab ihm (Konflikte) und die Zahl
   der Personen, deren Plan sich an geschützten Tagen ab dem Stichtag ändern würde (wirkungsVorpruefung).

   Der Pfad ist eine Sicherung (Ordner mit MANIFEST.json) oder die Kopie einer Ablage. Gilt NUR für Kopien, nie für
   Livedaten (eingabeBestimmen aus erkennung-gestrandete-betriebe.mjs lehnt eine benutzte Ablage und CENTRIC_DATEN ab).
   Nur lesend, kein Netz; Abdruck der Eingabe vor/nach dem Lauf. Ausgabe: je Raum ein Pseudonym (HMAC, 12 Hex,
   Laufschlüssel zufällig), Zählungen und Monate JJJJ-MM — nie Namen, Personendaten oder Kennungen.

   Zusatz D-1 (geteilte Dienste, W12): je Raum die Zahl der abgeschlossenen Monate, in deren eingefrorenem Ist Dienste mit
   zweitem Abschnitt (zweiterAbschnitt) vorkommen UND die vor Schema 3 eingefroren sind oder an einem solchen Tag kein
   `std` tragen — solche Altabschlüsse rechneten nach der Korrektur der Dauer geteilter Dienste neu. Nur Zahlen.

   Ausgang: 0 = Stichtag passt (oder nur Vorschlag), 2 = Konflikt oder unzulässiger Stichtag, 1 = Fehler.
   ========================================================================== */
import { createHmac, randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bestandLesenStreng } from "../server/lib/bestand.mjs";
import { freezeStatus, IST_EINGEFROREN, betriebsSchluessel, istTagesSchluessel } from "../server/lib/isteinfrieren.mjs";
import { laufenderTag } from "../server/lib/planfreigabe.mjs";
import { gueltigesDatum, stichtagZulaessig, wirkungsbeginn, wirkungsbeginnKonflikte, wirkungsVorpruefung, WIRKUNG_FRUEHESTENS }
  from "../server/lib/schichtzuordnung.mjs";
import { abdruck, eingabeBestimmen, ErkennungsFehler, lesendeAblage } from "./erkennung-gestrandete-betriebe.mjs";

export const AUSGANG = { PASST: 0, FEHLER: 1, KONFLIKT: 2 };
const objekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
const AUFRUF = "Aufruf: node werkzeug/schichtmodell-wirkungsbeginn.mjs <Pfad zur Kopie> [--ab JJJJ-MM-01] [--heute JJJJ-MM-TT]";

/**
 * D-1: abgeschlossene Monate mit geteilten Diensten im eingefrorenen Ist, die nach einer Korrektur der Dauer geteilter
 * Dienste neu rechnen würden — vor Schema 3 (oder Version unbekannt) bzw. ein geteilter Tag ohne `std`.
 * @returns {{ geteilt: number, vorSchema3: number, ohneStd: number, betroffen: number }}
 */
export function geteilteAltabschluesse(m) {
  const z = { geteilt: 0, vorSchema3: 0, ohneStd: 0, betroffen: 0 };
  if (!objekt(m) || !objekt(m.monatsabschluss)) return z;
  const w = objekt(m[IST_EINGEFROREN]) ? m[IST_EINGEFROREN] : {};
  const jetzt = new Map((Array.isArray(m.dienstarten) ? m.dienstarten : []).filter(objekt).map((x) => [x.id, x]));
  /** @type {Map<string, string[]>} */ const tageJeMonat = new Map();
  for (const k of Object.keys(w)) if (istTagesSchluessel(k)) {
    const mon = k.split("|")[1].slice(0, 7);
    if (!tageJeMonat.has(mon)) tageJeMonat.set(mon, []);
    /** @type {string[]} */ (tageJeMonat.get(mon)).push(k);
  }
  for (const mon of Object.keys(m.monatsabschluss)) {
    const st = freezeStatus(m, mon);
    if (!st) continue;                                                     // offen oder kein echter Abschluss
    const b = w[betriebsSchluessel(mon)];
    const verz = objekt(b) && objekt(b.da) ? b.da : {};
    let geteilt = false, ohneStd = false;
    for (const k of tageJeMonat.get(mon) || []) {
      const t = w[k];
      if (!objekt(t)) continue;
      /* Schema ≥ 2: Verweis ins Verzeichnis; Schema 1: volle Kopie am Tag; sonst (nur zur Sicherheit) die heutige Dienstart. */
      const da = t.d !== undefined && objekt(verz[t.d]) ? verz[t.d] : objekt(t.da) ? t.da : typeof t.dienstId === "string" ? jetzt.get(t.dienstId) : null;
      if (!objekt(da) || !da.zweiterAbschnitt) continue;
      geteilt = true;
      if (!(t.std !== null && t.std !== undefined && Number.isFinite(Number(t.std)))) ohneStd = true;
    }
    if (!geteilt) continue;
    z.geteilt++;
    const alt = !(st.schema >= 3);
    if (alt) z.vorSchema3++;
    if (ohneStd) z.ohneStd++;
    if (alt || ohneStd) z.betroffen++;
  }
  return z;
}

/** @param {string[]} argv */
function argumente(argv) {
  /** @type {{ pfad: string | null, ab: string | null, heute: string | null }} */ const a = { pfad: null, ab: null, heute: null };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === "--ab" || x === "--heute") {
      const v = argv[++i];
      if (v === undefined || !gueltigesDatum(v)) throw new ErkennungsFehler(`${x}: Kalendertag JJJJ-MM-TT erwartet. ${AUFRUF}`, AUSGANG.FEHLER);
      a[x === "--ab" ? "ab" : "heute"] = v;
    } else if (x.startsWith("--") || a.pfad !== null) throw new ErkennungsFehler(AUFRUF, AUSGANG.FEHLER);
    else a.pfad = x;
  }
  if (a.pfad === null) throw new ErkennungsFehler(AUFRUF, AUSGANG.FEHLER);
  return a;
}

/**
 * @param {string} wurzel
 * @param {Buffer} laufschluessel
 * @param {{ heute: string, ab: string | null }} opt
 */
export async function pruefen(wurzel, laufschluessel, { heute, ab }) {
  const store = lesendeAblage(path.join(wurzel, "centric"));
  const alle = (await store.list({})).blobs.map((/** @type {{key: string}} */ b) => b.key);
  const raeume = [...new Set(alle.filter((k) => k.startsWith("kern:") || k.startsWith("bestand:")).map((k) => k.slice(k.indexOf(":") + 1)))]
    .filter(Boolean).sort();
  const zuRaum = (/** @type {string} */ k) => raeume.some((r) => k === `journal:${r}` || k.startsWith(`scherbe:${r}:`) || k.startsWith(`stand:${r}:`));
  const fremd = alle.filter((k) => /^(journal|scherbe|stand):/.test(k) && !zuRaum(k)).length;
  if (fremd > 0)
    throw new ErkennungsFehler(`Unvollständiger Bestand: ${fremd} Schlüssel (Journal/Scherbe/Stand) ohne Kern oder Bestand — nicht ausgewertet.`, AUSGANG.FEHLER);
  let vorschlag = `${WIRKUNG_FRUEHESTENS}`, betriebe = 0;
  /** @type {any[]} */ const zeilen = [];
  for (const raum of raeume) {
    let gelesen;
    try { gelesen = await bestandLesenStreng(store, raum); }
    catch { throw new ErkennungsFehler("Lesefehler: Bestand eines Raums nicht lesbar (Kern, Scherbe oder Journal).", AUSGANG.FEHLER); }
    const mandanten = gelesen && objekt(gelesen.bestand) && Array.isArray(gelesen.bestand.mandanten) ? gelesen.bestand.mandanten : null;
    if (!mandanten) throw new ErkennungsFehler("Lesefehler: Bestand eines Raums ohne Betriebsliste.", AUSGANG.FEHLER);
    const zeile = { raum: createHmac("sha256", laufschluessel).update(`raum\0${raum}`).digest("hex").slice(0, 12),
      betriebe: 0, beginn: WIRKUNG_FRUEHESTENS, konflikte: /** @type {string[]} */ ([]), personen: 0, begrenzt: false,
      d1: { geteilt: 0, vorSchema3: 0, ohneStd: 0, betroffen: 0 } };
    for (const m of mandanten) {
      if (!objekt(m)) continue;
      zeile.betriebe++; betriebe++;
      const b = wirkungsbeginn(m, heute);
      if (b > zeile.beginn) zeile.beginn = b;
      if (b > vorschlag) vorschlag = b;
      const g = geteilteAltabschluesse(m);
      for (const k of /** @type {const} */ (["geteilt", "vorSchema3", "ohneStd", "betroffen"])) zeile.d1[k] += g[k];
      if (ab !== null) {
        for (const k of wirkungsbeginnKonflikte(m, ab)) zeile.konflikte.push(`${k.monat} (${k.arten.join("+")})`);
        const v = wirkungsVorpruefung(m, heute, { ab });
        zeile.personen += v.personen.length;
        if (v.begrenzt) zeile.begrenzt = true;
      }
    }
    zeile.konflikte = [...new Set(zeile.konflikte)].sort();
    zeilen.push(zeile);
  }
  const konflikt = ab !== null && (ab < vorschlag || zeilen.some((z) => z.konflikte.length > 0));
  return { raeume: zeilen.length, betriebe, vorschlag, zeilen, ausgang: konflikt ? AUSGANG.KONFLIKT : AUSGANG.PASST };
}

/** @param {string[]} argv */
export async function main(argv, { aus = (/** @type {string} */ s) => process.stdout.write(s), fehler = (/** @type {string} */ s) => process.stderr.write(s + "\n"), env = process.env } = {}) {
  try {
    const a = argumente(argv);
    const heute = a.heute || laufenderTag();
    if (a.ab !== null && !stichtagZulaessig(a.ab)) {
      aus(`Stichtag ${a.ab} nicht zulässig: nur der Erste eines Monats, frühestens ${WIRKUNG_FRUEHESTENS} (Betreiberentscheidung E-9).\n`);
      return AUSGANG.KONFLIKT;
    }
    if (a.ab !== null && a.ab <= heute) {
      aus(`Stichtag ${a.ab} nicht zulässig: er liegt nicht nach heute (${heute}); die Wirkung gilt nur zukünftig (E-9).\n`);
      return AUSGANG.KONFLIKT;
    }
    const istSicherung = await stat(path.join(path.resolve(a.pfad), "MANIFEST.json")).then(() => true, () => false);
    let ein;
    try { ein = await eingabeBestimmen(istSicherung ? { sicherung: a.pfad, env } : { daten: a.pfad, kopie: true, env }); }
    catch (e) { throw e instanceof ErkennungsFehler ? new ErkennungsFehler(e.message, AUSGANG.FEHLER) : e; }
    const vorher = await abdruck(ein.eingabe);
    const erg = await pruefen(ein.wurzel, randomBytes(32), { heute, ab: a.ab });
    if ((await abdruck(ein.eingabe)) !== vorher)
      throw new ErkennungsFehler("Die Eingabe hat sich während des Laufs verändert — Ergebnis verworfen.", AUSGANG.FEHLER);
    aus(`Vorprüfung Wirkungsbeginn (${ein.art}, heute ${heute}): ${erg.raeume} Räume, ${erg.betriebe} Betriebe.\n`);
    aus(`Frühester zulässiger Stichtag: ${erg.vorschlag}\n`);
    /* D-1 (W12): nur Zahlen je Raum. */
    const d1 = (/** @type {"geteilt"|"vorSchema3"|"ohneStd"|"betroffen"} */ k) => erg.zeilen.reduce((n, z) => n + z.d1[k], 0);
    aus(`D-1 geteilte Dienste: abgeschlossene Monate mit geteilten Diensten ${d1("geteilt")}, davon vor Schema 3 ${d1("vorSchema3")},`
      + ` mit Tag ohne std ${d1("ohneStd")}; würden neu rechnen: ${d1("betroffen")}\n`);
    for (const z of erg.zeilen)
      if (z.d1.geteilt)
        aus(`  D-1 Raum ${z.raum}: geteilt ${z.d1.geteilt}, vor Schema 3 ${z.d1.vorSchema3}, ohne std ${z.d1.ohneStd}, würden neu rechnen ${z.d1.betroffen}\n`);
    if (a.ab !== null) {
      for (const z of erg.zeilen)
        if (z.konflikte.length || z.personen)
          aus(`  Raum ${z.raum}: ${z.betriebe} Betriebe, frühestens ${z.beginn}; geschützte Monate ab Stichtag: ${z.konflikte.join(", ") || "keine"};`
            + ` Personen mit Änderung an geschützten Tagen: ${z.personen}${z.begrenzt ? " (begrenzt)" : ""}\n`);
      aus(erg.ausgang === AUSGANG.KONFLIKT
        ? `KONFLIKT: Stichtag ${a.ab} liegt vor dem frühesten zulässigen (${erg.vorschlag}) — so nicht setzen.\n`
        : `Stichtag ${a.ab} passt: kein abgeschlossener, freigegebener oder veröffentlichter Monat ab ihm.\n`);
    }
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
