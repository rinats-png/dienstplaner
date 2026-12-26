#!/usr/bin/env node
/* ==========================================================================
   UNLESBARE ZEILE IM WIDERRUFSTAND-PROTOKOLL — Betreiberwerkzeug ohne Netz (Stabilisierung, Entscheidung vom 15.12.2026)

   Anleitung: docs/BETRIEBSHANDBUCH.md §5.1a und §5.2a. Regeln und Lesefunktionen: server/lib/widerrufprotokoll.mjs.

   Ausgangslage: Ist eine Zeile in zustand/widerrufstand-protokoll.jsonl nicht lesbar (Abriss nach Absturz oder bei vollem
   Datenträger, Speicherfehler, Veränderung), gilt sie als „eben erst“: `entsperren` (zugang-neu-erteilen.mjs) ist dann für
   alle Zugänge gesperrt. Die Zeile wird nie übergangen. Dieses Werkzeug löst die Sperre nur, soweit sich der Zeitpunkt
   eines möglichen Laufs „ohne Widerrufstand“ nachweisen lässt — und nie durch Entfernen der Zeile.

   Liegt unter server/, damit es im Produktionsbild steht. Nur bei gestopptem Server (Prozesssperre), Aufruf im Bild:

     docker compose run --rm --no-deps centric-dp-web node server/werkzeug/widerrufprotokoll-reparieren.mjs befund
       [--kopie <Datei>]
     … reparieren (dieselben Angaben) --aktenzeichen … --bestaetigung <Abdruck aus befund>

   befund        ändert nichts: Zustand der Datei, jede unlesbare Zeile (Nummer, Art, Prüfsumme, lesbare Felder), was sich
                 nachweisen lässt, Gegenproben, Abdruck.
   reparieren    1. sichert die Datei unverändert (zustand/widerrufprotokoll-isoliert/, nur lesbar, geprüft),
                 2. prüft Vorgangsbuch und Widerrufbücher, 3. fügt je beschädigter Zeile EINEN gesiegelten Vermerk ans
                 Dateiende an (nichts wird gelöscht oder ersetzt), 4. protokolliert im Vorgangsbuch.
                 Lässt sich zu einer Zeile nichts nachweisen, geschieht nichts weiter: Die Sperre bleibt.
   --kopie       eine Kopie des Protokolls aus der Sicherung; sie muss mit allen heilen Zeilen übereinstimmen.
   --dateizeit   BE-E5 Variante A (nur lokal geprüft, nicht freigegeben; Vorgabe aus): Bei einer abgerissenen LETZTEN Zeile ohne lesbare
                 Zeit gilt die Dateizeit (mtime, vor dem Isolieren gelesen) plus 60 Sekunden als Obergrenze, nie früher als die
                 Vorzeile plus 60 Sekunden; eine unglaubhafte Dateizeit (Uhr vor, zurückgestellt, 1970) ergibt keine Grenze. Bei
                 `befund` und `reparieren` gleich anzugeben (der Abdruck enthält die Dateizeit).

   Betreibercode und Code aus der App werden abgefragt (nicht angezeigt), nie als Argument angenommen. Reparieren nur an
   einem Terminal. Ausgang: 0 = erledigt, 1 = abgelehnt oder Fehler.
   ========================================================================== */

import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { mkdir, readFile, stat } from "node:fs/promises";
import { ablageBelegen } from "../lib/prozesssperre.mjs";
import { getStore } from "../lib/ablage.mjs";
import { zustandsVerzeichnis } from "../lib/schluesselepoche.mjs";
import { betreiberNachweis, vorgangsbuchLesen, vorgangsbuchSchreiben, Abgewiesen, AKTENZEICHEN } from "../lib/betreiber-wiedererteilung.mjs";
import { alleKontenStreng } from "../lib/konten.mjs";
import { buchGeprueft } from "../lib/widerrufbuch.mjs";
import { kontobuchGeprueft } from "../lib/kontowiderrufbuch.mjs";
import { protokoll } from "../lib/schutz.mjs";
import { PROTOKOLL_DATEI, ISOLIERT_VERZ, MAX_BESCHAEDIGT, GLEICHER_LAUF_MS, protokollLesen, protokollAuswerten, kopiePruefen,
  reparaturPlanen, reparaturAbdruck, reparaturAnhaengen, isolieren } from "../lib/widerrufprotokoll.mjs";

const WERTE = { "--kopie": "kopie", "--aktenzeichen": "aktenzeichen", "--bestaetigung": "bestaetigung" };
/** Angaben ohne Wert (BE-E5 Variante A): nur genau diese Schreibweise, höchstens einmal. Vorgabe: nicht angegeben. */
const MARKEN = { "--dateizeit": "dateizeit" };
const KOPIE_MAX = 16 * 1024 * 1024;
const SCHRITT = "protokoll-reparatur";

/** Argumente streng lesen: Unbekanntes wird abgewiesen (auch, damit nie ein Geheimnis als Argument stehen bleibt). */
function argumente(argv) {
  const [wort, ...rest] = argv;
  if (wort !== "befund" && wort !== "reparieren") throw new Abgewiesen("Erstes Wort: befund oder reparieren.");
  /** @type {Record<string, any>} */ const a = { befehl: wort };
  for (let i = 0; i < rest.length; i++) {
    const marke = Object.hasOwn(MARKEN, rest[i]) ? MARKEN[rest[i]] : null;
    if (marke) {
      if (a[marke] !== undefined) throw new Abgewiesen("Unbekanntes, doppeltes oder unvollständiges Argument (Stelle " + (i + 2) + ").");
      a[marke] = true;
      continue;
    }
    const name = Object.hasOwn(WERTE, rest[i]) ? WERTE[rest[i]] : null;
    if (!name || i + 1 >= rest.length || rest[i + 1].startsWith("--") || a[name] !== undefined)
      throw new Abgewiesen("Unbekanntes, doppeltes oder unvollständiges Argument (Stelle " + (i + 2) + ").");
    a[name] = rest[++i];
  }
  if (wort === "befund" && (a.aktenzeichen !== undefined || a.bestaetigung !== undefined))
    throw new Abgewiesen("--aktenzeichen und --bestaetigung gehören zu reparieren.");
  if (wort === "reparieren") {
    if (!AKTENZEICHEN.test(String(a.aktenzeichen || ""))) throw new Abgewiesen("--aktenzeichen fehlt oder hat eine ungültige Form.");
    if (!/^[0-9a-f]{16}$/.test(String(a.bestaetigung || ""))) throw new Abgewiesen("--bestaetigung fehlt: der Abdruck aus befund.");
  }
  return a;
}

/** Betreibercode und App-Code abfragen, ohne sie anzuzeigen. */
async function abfragen() {
  let stumm = false;
  const aus = new Writable({ write(teil, _k, fertig) { if (!stumm) process.stderr.write(teil); fertig(); } });
  const rl = createInterface({ input: process.stdin, output: aus, terminal: !!process.stdin.isTTY });
  const zeilen = rl[Symbol.asyncIterator]();
  const eine = async (frage) => {
    process.stderr.write(frage);
    stumm = true;
    const { value } = await zeilen.next();
    stumm = false;
    process.stderr.write("\n");
    return String(value || "");
  };
  try { return { code: await eine("Betreibercode: "), totp: await eine("Code aus der App: ") }; }
  finally { rl.close(); }
}

const buecherStandard = async (store) => { await buchGeprueft(store); await kontobuchGeprueft(store); };
const rein = (t) => String(t).replace(/\p{C}/gu, "?");
const iso = (ms) => new Date(ms).toISOString();

const ART = {
  abgerissen: (z, a) => `abgerissen${z.nr === a.zeilen[a.zeilen.length - 1].nr && !z.ende ? " am Dateiende (kein Zeilenende; typisch: Abbruch beim Schreiben, etwa Absturz oder voller Datenträger)" : ""}`,
  ungueltig: () => "ungültig (kein Anfangsstück eines Eintrags: Speicherfehler oder Veränderung möglich)",
  kodierung: () => "ungültige Zeichenfolge (kein UTF-8: Speicherfehler oder Veränderung möglich)",
  form: () => "kein Eintrag (kein JSON-Objekt)",
  zeit: () => "Lauf „ohne“ mit unlesbarer Zeit",
  verklebt: () => "abgerissen und mit der nächsten Zeile verklebt (fehlendes Zeilenende nach einem früheren Abriss)",
  siegel: () => "Reparaturvermerk mit falschem Siegel (Veränderung nicht ausgeschlossen)",
};
const GRUND = { kopie: "Kopie aus der Sicherung (alle heilen Zeilen stimmen überein)",
  zeilenanfang: "Zeilenanfang (lesbares Anfangsstück der Zeile)",
  dateizeit: "Dateizeit der Protokolldatei (BE-E5 Variante A: letzte Zeile abgerissen, kein späterer Schreiber; Obergrenze aus mtime, vor dem Isolieren gelesen)",
  folgezeile: "Folgezeile (die Datei wird nur angehängt; Obergrenze)" };

/** Nur Zeit, Weg und Befehl der beschädigten Zeile: nie ihr Inhalt. */
function lesbar(z) {
  const f = z.art === "verklebt" ? z.verklebt.kopf.felder : (z.teil ? z.teil.felder : {});
  const teile = [];
  if (f.zeit && Number.isFinite(Date.parse(f.zeit))) teile.push(`Zeit ${rein(f.zeit).slice(0, 30)}`);
  if (f.befehl && /^[a-z-]{1,30}$/.test(f.befehl)) teile.push(`Befehl ${f.befehl}`);
  if (f.weg && /^[a-z-]{1,30}$/.test(f.weg)) teile.push(`Weg ${f.weg}`);
  return teile.length ? teile.join(", ") : "nichts";
}

function wirkungText(e) {
  if (e.ohneAm === null) return `keine Wirkung (die Zeile nennt keinen Lauf ohne Widerrufstand). Grundlage: ${GRUND[e.grundlage]}`;
  return `als Lauf ohne Widerrufstand um ${iso(e.ohneAm)} behandeln${e.vorsorglich ? " (vorsorglich, Obergrenze)" : ""}. Grundlage: ${GRUND[e.grundlage]}`
    + (e.grundlage === "dateizeit" ? `; Dateizeit ${iso(e.dateizeit)} (gegen Betriebsprotokolle prüfen: eine zurückgelaufene Uhr würde die Grenze zu früh setzen)` : "");
}

/** Zeiten der Kennzeichen „ohne Widerrufstand“ an den Zugängen (Gegenprobe; nur lesend). */
async function kennzeichenZeiten(store) {
  const zeiten = new Set();
  const merken = (w) => { const n = Date.parse(String(w || "")); if (w && Number.isFinite(n)) zeiten.add(n); };
  try {
    for (const k of Object.values(await alleKontenStreng(store))) merken(k && k.ohneWiderrufstand);
    for (const b of (await store.list({ prefix: "mitglied:" })).blobs) {
      const m = await store.get(b.key, { type: "json" });
      merken(m && m.ohneWiderrufstand);
    }
  } catch { return null; }
  return [...zeiten].sort((x, y) => x - y);
}

async function kopieLesen(pfad) {
  let roh;
  try {
    if ((await stat(pfad)).size > KOPIE_MAX) throw new Abgewiesen("Die Kopie ist zu groß.");
    roh = await readFile(pfad);
  } catch (e) {
    if (e instanceof Abgewiesen) throw e;
    throw new Abgewiesen("Die Kopie ließ sich nicht lesen. Nichts geschehen.");
  }
  return protokollAuswerten(roh);
}

/** Lauf-Zeit nach der Reparatur: der späteste Lauf „ohne“ aus heilen Zeilen, Vermerken und Plan. */
function seitNachReparatur(a, plan) {
  let seit = null;
  const mehr = (w) => { if (w !== null && w !== undefined) seit = seit === null ? w : Math.max(seit, w); };
  for (const z of a.zeilen) if (z.art === null) mehr(z.ohneAm);
  for (const g of a.gebunden) mehr(g.vermerk.ohneAm);
  for (const e of plan.eintraege) mehr(e.ohneAm);
  return seit;
}

/**
 * Das Werkzeug als Funktion (für die Prüfung).
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env  die Ablage liest CENTRIC_* aus process.env — beides muss übereinstimmen
 * @param {{eingabe: () => Promise<{code: string, totp: string}>, terminal: boolean, jetzt?: Date,
 *   buecherPruefen?: (store: any) => Promise<void>}} o
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function ausfuehren(argv, env, { eingabe, terminal, jetzt = new Date(), buecherPruefen = buecherStandard }) {
  const nein = (text) => ({ ok: false, text: `FEHLER: ${text}\n` });
  let sperre = null;
  try {
    const a = argumente(argv);
    if (!env.CENTRIC_DATEN || !env.CENTRIC_ZUSTAND || !env.CENTRIC_PFEFFER)
      return nein("CENTRIC_DATEN, CENTRIC_ZUSTAND und CENTRIC_PFEFFER müssen gesetzt sein.");
    if (a.befehl === "reparieren" && !terminal) return nein("Reparieren nur an einem Terminal. Nichts geschehen.");
    const geheim = await eingabe();
    /* Vor jedem Lesen und Schreiben: Die Ablage gehört diesem Prozess, oder nichts geschieht. */
    const s = await ablageBelegen(env.CENTRIC_DATEN, { wartenMs: 0 });
    if (!s.ok) return nein(`${s.grund} Den Server zuerst stoppen.`);
    sperre = s;
    const store = getStore({ name: "centric", consistency: "strong" });
    const betreiber = await betreiberNachweis(store, geheim);
    const verz = zustandsVerzeichnis();

    const ist = await protokollLesen(verz);
    const kopie = a.kopie ? await kopieLesen(path.resolve(a.kopie)) : null;
    if (kopie) {
      const fehler = kopiePruefen(ist, kopie);
      if (fehler) return nein(`${fehler} Nichts geschehen.`);
    }
    /* BE-E5 Variante A: nur auf ausdrückliche Angabe `--dateizeit` (Vorgabe: aus). Die Dateizeit wurde in protokollLesen vor dem
       Isolieren genommen; sie steht im Abdruck, `reparieren` verlangt also dieselbe Angabe wie `befund`. */
    const plan = reparaturPlanen(ist, { kopie, jetzt, dateizeit: a.dateizeit ? ist.mtimeMs : null });
    const abdruck = reparaturAbdruck({ dateiSha256: ist.dateiSha256, kopieSha256: kopie ? kopie.dateiSha256 : null, plan });
    const machbar = !plan.unreparierbar.length && !plan.zuViele;

    if (a.befehl === "befund") {
      const zeilen = ["BEFUND — nichts geändert.",
        ist.fehlt ? `Die Datei ${PROTOKOLL_DATEI} fehlt.`
          : `Datei ${PROTOKOLL_DATEI}: ${ist.bytes} Bytes, ${ist.zeilen.length} Zeilen, SHA-256 ${ist.dateiSha256}`];
      if (!ist.offen.length) {
        zeilen.push("Es ist keine unlesbare Zeile offen."
          + (ist.gebunden.length ? ` ${ist.gebunden.length} beschädigte Zeile(n) tragen einen gültigen Reparaturvermerk.` : ""));
        zeilen.push(`Letzter Lauf ohne Widerrufstand: ${ist.seit === null ? "keiner vermerkt" : iso(ist.seit)}.`);
        return { ok: true, text: `${zeilen.join("\n")}\n` };
      }
      zeilen.push(`Unlesbare Zeilen offen: ${ist.offen.length}${ist.gebunden.length ? ` (mit gültigem Vermerk: ${ist.gebunden.length})` : ""}. `
        + "Bis zur Reparatur gilt jede als „eben erst“: „entsperren“ ist für alle Zugänge gesperrt. Die Zeile wird nicht übergangen.");
      for (const z of ist.offen) {
        zeilen.push(`  Zeile ${z.nr}: ${ART[z.art](z, ist)} · ${z.bytes} Bytes · SHA-256 ${z.sha256}`, `    lesbar: ${lesbar(z)}`);
        const e = plan.eintraege.find((x) => x.nr === z.nr);
        if (e) zeilen.push(`    Vorgesehen: ${wirkungText(e)}`);
        else if (plan.unreparierbar.some((x) => x.nr === z.nr))
          zeilen.push("    Siegel falsch: Veränderung nicht ausgeschlossen. Kein Weg dieses Werkzeugs; Ursache klären. Die Sperre bleibt.");
        else if (plan.ohneNachweis.some((x) => x.nr === z.nr))
          zeilen.push("    kein Nachweis: weder lesbarer Anfang noch Folgezeile noch Kopie. Die Sperre bleibt. Möglich: --kopie <Protokoll aus der "
            + "Sicherung>.");
      }
      /* Zeit in der Zukunft: nur Anzeige. Eine solche Zeit (etwa gekippte Jahreszahl) sperrt entsprechend lange; dieses Werkzeug
         bietet dafür keinen Weg (gesonderte Entscheidung, siehe Handbuch). */
      const grenze = jetzt.getTime() + 86_400_000;
      const zukunft = [];
      for (const z of ist.zeilen) {
        const zt = z.art === null ? (z.ohneAm ?? z.zeit) : Date.parse(String((z.teil && z.teil.felder.zeit) || (z.verklebt && z.verklebt.kopf.felder.zeit) || ""));
        if (Number.isFinite(zt) && zt > grenze) zukunft.push(`Zeile ${z.nr}: ${iso(zt)}`);
      }
      if (zukunft.length)
        zeilen.push(`Zeit in der Zukunft: ${zukunft.join("; ")}. Das sperrt „entsperren“ für Zugänge bis dahin; dieses Werkzeug bietet dafür `
          + "keinen Weg (gesonderte Entscheidung nötig).");
      if (plan.zuViele)
        zeilen.push(`Mehr als ${MAX_BESCHAEDIGT} beschädigte Zeilen ohne Kopie: Datenträger und Verlauf prüfen, eine Kopie aus der Sicherung `
          + "einbringen (--kopie). Kein selbsttätiger Weg.");
      /* Gegenproben */
      let buecher = "prüfbar";
      try { await buecherPruefen(store); } catch (e) { buecher = `NICHT prüfbar (${rein(/** @type {any} */ (e).message || "Fehler").slice(0, 80)})`; }
      let buch = "lesbar und verkettet";
      try { buch = `${buch} (${(await vorgangsbuchLesen(verz)).length} Einträge)`; } catch (e) { buch = `NICHT lesbar (${rein(/** @type {any} */ (e).message).slice(0, 80)})`; }
      zeilen.push("Gegenproben:", `  Widerrufbücher: ${buecher}`, `  Vorgangsbuch: ${buch}`,
        `  Zeiten der heilen Zeilen: ${ist.geordnet ? "geordnet" : "NICHT geordnet (keine Obergrenze aus der Folgezeile)"}`);
      const marken = await kennzeichenZeiten(store);
      if (marken === null) zeilen.push("  Kennzeichen „ohne Widerrufstand“ an Zugängen: nicht lesbar");
      else {
        const gedeckt = [...ist.zeilen.filter((z) => z.art === null && z.ohneAm !== null).map((z) => z.ohneAm),
          ...ist.gebunden.map((g) => g.vermerk.ohneAm).filter((w) => w !== null)];
        const lose = marken.filter((m) => !gedeckt.some((g) => Math.abs(g - m) <= GLEICHER_LAUF_MS));
        zeilen.push(`  Kennzeichen „ohne Widerrufstand“ an Zugängen: ${marken.length} Zeitpunkt(e)`
          + (lose.length ? `; ohne Protokollzeile (heil oder durch Vermerk gedeckt): ${lose.map(iso).join(", ")} — eine beschädigte Zeile kann sie decken`
            : "; alle durch Protokollzeilen gedeckt"));
      }
      if (machbar && !plan.ohneNachweis.length) {
        const seit = seitNachReparatur(ist, plan);
        zeilen.push(`Nach der Reparatur gilt der Lauf ohne Widerrufstand ab ${seit === null ? "keinem (keiner vermerkt)" : iso(seit)}; `
          + "Zugänge, die danach angelegt wurden, sind wieder entsperrbar.");
      } else if (machbar) zeilen.push("Reparatur: Es wird nichts angefügt, solange eine Zeile ohne Nachweis ist. Die Sperre bleibt.");
      if (machbar) zeilen.push("", `Abdruck für --bestaetigung: ${abdruck}`);
      return { ok: true, text: `${zeilen.join("\n")}\n` };
    }

    /* ---- reparieren ---- */
    if (!ist.offen.length) return nein("Nichts zu reparieren: Es ist keine unlesbare Zeile offen.");
    await mkdir(verz, { recursive: true, mode: 0o700 });
    /* 1. Unverändert sichern — vor allem anderen. */
    const kopieName = await isolieren(verz, ist.buf, jetzt);
    const buch = await vorgangsbuchLesen(verz);
    if (buch.some((x) => x.aktenzeichen === a.aktenzeichen && String(x.schritt).startsWith(SCHRITT)))
      return nein("Dieses Aktenzeichen wurde schon verwendet. Ein neues Aktenzeichen je Reparatur.");
    const beginn = { schritt: `${SCHRITT}-beginn`, aktenzeichen: a.aktenzeichen, abdruck, betreiber, dateiSha256: ist.dateiSha256,
      bytes: ist.bytes, isoliert: `${ISOLIERT_VERZ}/${kopieName}`,
      ...(kopie ? { kopieSha256: kopie.dateiSha256 } : {}),
      zeilen: ist.offen.map((z) => ({ nr: z.nr, art: z.art, sha256: z.sha256 })),
      vorgesehen: plan.eintraege.map((e) => ({ nr: e.nr, grundlage: e.grundlage, ohneAm: e.ohneAm === null ? null : iso(e.ohneAm) })) };
    await vorgangsbuchSchreiben(verz, beginn);
    const ab = async (grund) => {
      await vorgangsbuchSchreiben(verz, { schritt: `${SCHRITT}-abgewiesen`, aktenzeichen: a.aktenzeichen, betreiber, grund });
      return nein(`${grund} Die Sperre bleibt; die Datei ist unverändert. Isolierte Kopie: ${ISOLIERT_VERZ}/${kopieName}.`);
    };
    try { await buecherPruefen(store); }
    catch { return await ab("Die Widerrufbücher lassen sich nicht prüfen: kein gemeinsamer Vertrauenszustand."); }
    if (plan.unreparierbar.length)
      return await ab("Ein Reparaturvermerk hat ein falsches Siegel: Veränderung nicht ausgeschlossen, Ursache zu klären.");
    if (plan.zuViele) return await ab(`Mehr als ${MAX_BESCHAEDIGT} beschädigte Zeilen ohne Kopie: Datenträger und Verlauf prüfen.`);
    if (a.bestaetigung !== abdruck)
      return await ab("Der Stand entspricht nicht (mehr) der bestätigten Vorschau. Erneut befund aufrufen.");
    if (plan.ohneNachweis.length)
      return await ab(`Zu Zeile ${plan.ohneNachweis.map((x) => x.nr).join(", ")} gibt es keinen Nachweis (kein lesbarer Anfang, `
        + "keine Folgezeile, keine Kopie). Möglich: --kopie <Protokoll aus der Sicherung>.");

    /* 2. Vermerke anfügen; die Datei wird nur ergänzt. */
    let r;
    try { r = await reparaturAnhaengen(verz, ist.dateiSha256, plan.eintraege, { betreiber, aktenzeichen: a.aktenzeichen, jetzt }); }
    catch (e) { return await ab(`Angefügt wurde nichts (${rein(/** @type {any} */ (e).message || "Fehler").slice(0, 100)}).`); }
    const nachher = await protokollLesen(verz);
    const geblieben = nachher.buf.subarray(0, ist.buf.length).equals(ist.buf);
    const geloest = plan.eintraege.every((e) => nachher.gebunden.some((g) => g.zeile.nr === e.nr && g.zeile.sha256 === e.sha256));
    if (!geblieben || !geloest) {
      await vorgangsbuchSchreiben(verz, { schritt: `${SCHRITT}-fehlgeschlagen`, aktenzeichen: a.aktenzeichen, betreiber, neueSha256: r.neueSha });
      return nein("Die Prüfung nach dem Anfügen schlug fehl. Die isolierte Kopie liegt unter "
        + `${ISOLIERT_VERZ}/${kopieName}; nichts wurde gelöscht. Befund erneut aufrufen und den Vorgang klären.`);
    }
    await vorgangsbuchSchreiben(verz, { schritt: `${SCHRITT}-fertig`, aktenzeichen: a.aktenzeichen, betreiber, neueSha256: r.neueSha,
      angefuegt: r.angefuegt, seit: nachher.seit === null ? null : iso(/** @type {number} */ (nachher.seit)) });
    try {
      await protokoll("einrichten", "betreiberwerkzeug", "erfolg",
        `Widerrufstand-Protokoll repariert (${r.angefuegt} Zeile(n) vermerkt) · Aktenzeichen ${a.aktenzeichen}`, { weg: "werkzeug" });
    } catch { /* das Vorgangsbuch ist vollständig */ }
    return { ok: true, text: ["REPARIERT.", `Aktenzeichen ${a.aktenzeichen}`,
      `Isolierte Kopie der beschädigten Datei: ${ISOLIERT_VERZ}/${kopieName} (unverändert, nur lesbar)`,
      ...plan.eintraege.map((e) => `  Zeile ${e.nr}: ${wirkungText(e)}`),
      `Letzter Lauf ohne Widerrufstand gilt ab: ${nachher.seit === null ? "keinem" : iso(/** @type {number} */ (nachher.seit))}`,
      "", "Danach: Server starten.", ""].join("\n") };
  } catch (e) {
    if (e instanceof Abgewiesen) return nein(e.message);
    /* Keine Einzelheiten aus tieferen Schichten: Sie könnten Werte enthalten. */
    return nein(`Abgebrochen (${/** @type {any} */ (e).code || /** @type {any} */ (e).name || "Fehler"}). Vor einem neuen Versuch befund aufrufen.`);
  } finally {
    if (sperre) await sperre.freigeben();
  }
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  ausfuehren(process.argv.slice(2), process.env, { eingabe: abfragen, terminal: !!process.stdout.isTTY }).then((r) => {
    (r.ok ? process.stdout : process.stderr).write(r.text, () => process.exit(r.ok ? 0 : 1));
  });
}
