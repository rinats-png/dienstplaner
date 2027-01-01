/* ==========================================================================
   deploy-abgleich.mjs — sind die Daten nach dem Wechsel noch dieselben? (WP-31)

     node deploy-abgleich.mjs <sicherungsordner> <datenverzeichnis> [--start <ms>] [--freigaben] [--freigaben-gesperrt]

   deploy.sh sichert die Ablage, NACHDEM der alte Container angehalten ist,
   startet den neuen und ruft danach dieses Skript (im neuen Bild, ohne Netz,
   beides schreibgeschützt eingehängt). Jede Datei aus MANIFEST.json muss im
   Datenverzeichnis unverändert vorliegen (Größe und SHA-256).

   Nach dem Start darf sich etwas ändern (M2, Review WP-31): Caddy leitet
   schon vor „healthy“ Anfragen weiter, Nutzer schreiben, der Löschlauf
   läuft eine Minute nach dem Start. Mit --start <Zeitpunkt des Starts in ms>
   gilt deshalb:
     abweichend, Datei nach dem Start geändert (mtime ≥ start)  → nachStart
     fehlend, Verzeichnis nach dem Start geändert                → nachStart
     sonst abweichend/fehlend                                    → Fehler
   `nachStart` ist eine Warnung, kein Fehler. Ohne --start zählt jede
   Abweichung als Fehler.

   Ausgenommen sind die Stores, die der Dienst von selbst beschreibt:
   centric-spur (Protokoll), centric-takt (Bremse), und im Store centric
   aufraeumen:* (Vermerk des Löschlaufs). Überzählige Dateien sind kein
   Fehler — die Sicherung lässt einige Präfixe bewusst weg (Einmal-Token
   u. a.), und der neue Dienst darf Neues anlegen. Es geht um eines: Nichts,
   was vor dem Wechsel da war, ist ohne Grund verändert oder verschwunden.

   Ausgabe: eine JSON-Zeile auf stdout. Exit 0 nur ohne Fehler.

   P0-Freigaben (dynamisch, Rückfall vor #219): Wertet über dynamischen Import
   von ../server/lib/betreiber-freigaben.mjs (lesender Zugriff auf
   <datenverzeichnis>/centric/betreiber-freigaben.json, ohne Schreibzugriff und
   ohne Geheimnisse) die 13 P0-Sperren inkl. der 6 kommerziellen
   01.02.2027-Schalter, LOESCHWIRKUNG_FREIGEGEBEN und REGELREGISTER_WIRKSAM
   (Schutz-Overlay, blockiert nie) aus.
   Ohne Flag bleibt die Ausgabe für k4-bericht.mjs unverändert (nur bei
   Hashketten-/Lesefehler erfolgt eine kurze stderr-Meldung und Exit 1).
   Mit --freigaben (oder CENTRIC_ABGLEICH_FREIGABEN=1) wird zusätzlich eine
   geheimnisfreie Statuszeile auf stderr ausgegeben; mit --freigaben-gesperrt
   (oder CENTRIC_FREIGABEN_ERWARTET=gesperrt) schlägt der Lauf fehl, falls
   kommerzielle 01.02.2027-Schalter oder LOESCHWIRKUNG_FREIGEGEBEN aktiv sind.
   ========================================================================== */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const P0_KOMMERZ_SCHALTER = Object.freeze([
  "LIVE_ZAHLUNG_FREIGEGEBEN",
  "BUCHUNG_AKTIV",
  "SEPA_AUTO_EINZUG_ERLAUBT",
  "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
  "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  "AUTO_MAHNUNG_LIVE_FREIGEGEBEN",
]);
export const P0_LOESCH_SCHALTER = Object.freeze(["LOESCHWIRKUNG_FREIGEGEBEN"]);
export const P0_SCHUTZ_OVERLAY_SCHALTER = Object.freeze(["REGELREGISTER_WIRKSAM"]);
export const P0_DEPLOY_SCHALTER = Object.freeze([
  ...P0_KOMMERZ_SCHALTER,
  ...P0_LOESCH_SCHALTER,
  ...P0_SCHUTZ_OVERLAY_SCHALTER,
]);

const P0_KOMMERZ_SET = new Set(P0_KOMMERZ_SCHALTER);
const P0_LOESCH_SET = new Set(P0_LOESCH_SCHALTER);
const P0_SCHUTZ_SET = new Set(P0_SCHUTZ_OVERLAY_SCHALTER);
const ERLAUBTE_QUELLEN = new Set(["snapshot", "env", "notaus", "default"]);
const ERLAUBTE_NOTAUS_QUELLEN = new Set(["env", "snapshot", "integritaet"]);

function schluesselZuDateiname(schluessel) {
  let aus = "";
  for (const byte of Buffer.from(String(schluessel), "utf8")) {
    const z = String.fromCharCode(byte);
    aus += /[A-Za-z0-9_-]/.test(z) ? z : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return aus + ".json";
}

function readOnlyFreigabenStore(datenVerz, standardSchluessel) {
  return {
    async get(schluessel) {
      const name = typeof schluessel === "string" && schluessel.length > 0 && schluessel.length <= 120
        ? schluessel
        : standardSchluessel;
      const datei = path.join(datenVerz, "centric", schluesselZuDateiname(name));
      let text;
      try {
        text = await readFile(datei, "utf8");
      } catch (e) {
        if (e && e.code === "ENOENT") return null;
        throw e;
      }
      const umschlag = JSON.parse(text);
      if (!umschlag || typeof umschlag !== "object" || umschlag.fassung !== 1 || !Object.hasOwn(umschlag, "daten")) {
        throw new Error("Ablage-Umschlag ungueltig");
      }
      return umschlag.typ === "text" && typeof umschlag.daten === "string"
        ? JSON.parse(umschlag.daten)
        : umschlag.daten;
    },
  };
}

function betreiberFreigabenKandidaten() {
  const liste = [];
  if (import.meta.url.startsWith("file:")) {
    const modulPfad = fileURLToPath(import.meta.url);
    if (!/\[(?:eval\d*|stdin)\]$/.test(modulPfad)) {
      liste.push(new URL("../server/lib/betreiber-freigaben.mjs", import.meta.url).href);
    }
  }
  liste.push(pathToFileURL(path.resolve(process.cwd(), "server/lib/betreiber-freigaben.mjs")).href);
  return [...new Set(liste)];
}

function istModulFehlend(err) {
  const code = err && typeof err === "object" ? err.code : "";
  return code === "ERR_MODULE_NOT_FOUND" || code === "ENOENT" || code === "ERR_UNSUPPORTED_DIR_IMPORT";
}

function schalterGruppe(name) {
  if (P0_KOMMERZ_SET.has(name)) return "kommerziell";
  if (P0_LOESCH_SET.has(name)) return "loeschwirkung";
  if (P0_SCHUTZ_SET.has(name)) return "schutz-overlay";
  return "weitere";
}

async function ladeFreigabenModul() {
  for (const url of betreiberFreigabenKandidaten()) {
    try {
      const mod = await import(/* @vite-ignore */ url);
      return { ok: true, mod };
    } catch (err) {
      if (istModulFehlend(err) && (!err || !err.url || err.url === url)) continue;
      return { ok: false, fehlerCode: "MODUL_LADEFEHLER" };
    }
  }
  return { ok: false, fehlerCode: "MODUL_NICHT_VORHANDEN" };
}

/** Formatiert das Prüfergebnis kompakt und frei von Geheimnissen oder Freitext. */
export function freigabenZeileFormatieren(ergebnis) {
  if (!ergebnis || !ergebnis.modulVorhanden) {
    if (ergebnis && ergebnis.quelle === "fehler") {
      return `Fehler (${ergebnis.fehlerCode || "MODUL_LADEFEHLER"})`;
    }
    return "statisch-fallback (betreiber-freigaben.mjs vor #219 nicht vorhanden); kommerziell=0/6 loeschwirkung=aus regelregister=aus";
  }
  if (!ergebnis.integritaetOk) {
    return `Not-Aus (${ergebnis.fehlerCode || "HASHKETTE_UNGUELTIG"}) — alle Schalter fail-closed gesperrt`;
  }
  const notAusTeil = ergebnis.notAus ? `notAus=an(${ergebnis.notAusQuelle || "aktiv"}) ` : "";
  const kommerzTeil = ergebnis.kommerziellAktiv.length
    ? `${ergebnis.kommerziellAktiv.length}/6(${ergebnis.kommerziellAktiv.join(",")})`
    : "0/6";
  const loeschTeil = ergebnis.loeschwirkungAktiv ? "an" : "aus";
  const regelTeil = ergebnis.regelregisterWirksam ? "an(schutz-overlay)" : "aus";
  const basis = `${notAusTeil}dynamisch aktiv=${ergebnis.anzahlAktiv}/${ergebnis.gesamt} kommerziell=${kommerzTeil} loeschwirkung=${loeschTeil} regelregister=${regelTeil}`;
  return ergebnis.blocker.length ? `${basis}; gesperrt-erwartet: ${ergebnis.blocker.join(",")}` : basis;
}

/**
 * Wertet die 13 P0-Sperren (inkl. 6 kommerzieller 01.02.2027-Schalter,
 * LOESCHWIRKUNG_FREIGEGEBEN und REGELREGISTER_WIRKSAM) dynamisch über
 * ../server/lib/betreiber-freigaben.mjs aus. Fällt vor Merge #219 sauber
 * auf eine statische Meldung zurück. REGELREGISTER_WIRKSAM=true blockiert nie.
 * Gibt niemals Geheimnisse, Rohwerte oder Freitext zurück.
 */
export async function pruefeBetreiberFreigaben(optionen = {}) {
  const datenVerz = optionen && typeof optionen.datenVerz === "string" && optionen.datenVerz
    ? optionen.datenVerz
    : null;
  const erwarteGesperrt = Boolean(optionen && optionen.erwarteGesperrt);

  const geladen = await ladeFreigabenModul();
  if (!geladen.ok) {
    if (geladen.fehlerCode === "MODUL_NICHT_VORHANDEN") {
      const schalter = {};
      for (const name of P0_DEPLOY_SCHALTER) {
        schalter[name] = { name, gruppe: schalterGruppe(name), aktiv: false, quelle: "statisch-fallback" };
      }
      const ergebnis = {
        ok: true,
        modulVorhanden: false,
        quelle: "statisch-fallback",
        fehlerCode: null,
        snapshotGeladen: false,
        integritaetOk: null,
        notAus: false,
        notAusQuelle: null,
        gesamt: P0_DEPLOY_SCHALTER.length,
        anzahlAktiv: 0,
        anzahlGesperrt: P0_DEPLOY_SCHALTER.length,
        kommerziellAktiv: [],
        loeschwirkungAktiv: false,
        regelregisterWirksam: false,
        schutzOverlayAktiv: [],
        blocker: [],
        hinweis: "",
        schalter,
      };
      ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
      return ergebnis;
    }
    const ergebnis = {
      ok: false,
      modulVorhanden: false,
      quelle: "fehler",
      fehlerCode: "MODUL_LADEFEHLER",
      snapshotGeladen: false,
      integritaetOk: false,
      notAus: true,
      notAusQuelle: "integritaet",
      gesamt: 0,
      anzahlAktiv: 0,
      anzahlGesperrt: 0,
      kommerziellAktiv: [],
      loeschwirkungAktiv: false,
      regelregisterWirksam: false,
      schutzOverlayAktiv: [],
      blocker: ["MODUL_LADEFEHLER"],
      hinweis: "",
      schalter: {},
    };
    ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
    return ergebnis;
  }

  const mod = geladen.mod;
  if (!mod || typeof mod.freigabenStatus !== "function" || typeof mod.istFreigegeben !== "function") {
    const ergebnis = {
      ok: false,
      modulVorhanden: false,
      quelle: "fehler",
      fehlerCode: "MODUL_LADEFEHLER",
      snapshotGeladen: false,
      integritaetOk: false,
      notAus: true,
      notAusQuelle: "integritaet",
      gesamt: 0,
      anzahlAktiv: 0,
      anzahlGesperrt: 0,
      kommerziellAktiv: [],
      loeschwirkungAktiv: false,
      regelregisterWirksam: false,
      schutzOverlayAktiv: [],
      blocker: ["MODUL_LADEFEHLER"],
      hinweis: "",
      schalter: {},
    };
    ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
    return ergebnis;
  }

  const storeSchluessel = typeof mod.FREIGABEN_STORE_SCHLUESSEL === "string" && mod.FREIGABEN_STORE_SCHLUESSEL
    ? mod.FREIGABEN_STORE_SCHLUESSEL
    : "betreiber-freigaben";
  const snapshotKey = typeof mod.FREIGABEN_SNAPSHOT_GLOBAL === "string" && mod.FREIGABEN_SNAPSHOT_GLOBAL
    ? mod.FREIGABEN_SNAPSHOT_GLOBAL
    : "__CENTRIC_BETREIBER_FREIGABEN__";
  const sollLaden = Boolean(datenVerz && typeof mod.ladeFreigabenSnapshot === "function");
  const hatteSnapshot = Object.hasOwn(globalThis, snapshotKey);
  const vorherSnapshot = globalThis[snapshotKey];

  let speicherStand = null;
  let status;
  const schalter = {};
  const alleNamen = Array.isArray(mod.FREIGABEN_NAMEN) && mod.FREIGABEN_NAMEN.length
    ? mod.FREIGABEN_NAMEN
    : P0_DEPLOY_SCHALTER;

  try {
    if (sollLaden) {
      speicherStand = await mod.ladeFreigabenSnapshot(readOnlyFreigabenStore(datenVerz, storeSchluessel));
    }
    status = mod.freigabenStatus();
    for (const name of alleNamen) {
      const rohQuelle = status && status.schalter && status.schalter[name] ? status.schalter[name].quelle : "default";
      const quelle = ERLAUBTE_QUELLEN.has(rohQuelle) ? rohQuelle : "unbekannt";
      schalter[name] = {
        name,
        gruppe: schalterGruppe(name),
        aktiv: mod.istFreigegeben(name) === true,
        quelle,
      };
    }
  } finally {
    if (sollLaden) {
      if (hatteSnapshot) globalThis[snapshotKey] = vorherSnapshot;
      else delete globalThis[snapshotKey];
    }
  }

  const integritaetOk = status.integritaetOk !== false && (!speicherStand || speicherStand.ok !== false);
  const notAus = status.notAus === true || !integritaetOk;
  const notAusQuelle = status.notAusQuelle && ERLAUBTE_NOTAUS_QUELLEN.has(status.notAusQuelle)
    ? status.notAusQuelle
    : (!integritaetOk ? "integritaet" : null);

  let fehlerCode = null;
  const blocker = [];
  if (!integritaetOk) {
    fehlerCode = speicherStand && speicherStand.fehler === "HASHKETTE_UNGUELTIG"
      ? "HASHKETTE_UNGUELTIG"
      : (speicherStand && speicherStand.ok === false ? "STORE_LESEFEHLER" : "HASHKETTE_UNGUELTIG");
    blocker.push(fehlerCode);
  }

  const kommerziellAktiv = P0_KOMMERZ_SCHALTER.filter((name) => schalter[name] && schalter[name].aktiv);
  const loeschwirkungAktiv = Boolean(schalter.LOESCHWIRKUNG_FREIGEGEBEN && schalter.LOESCHWIRKUNG_FREIGEGEBEN.aktiv);
  const regelregisterWirksam = Boolean(schalter.REGELREGISTER_WIRKSAM && schalter.REGELREGISTER_WIRKSAM.aktiv);
  const schutzOverlayAktiv = P0_SCHUTZ_OVERLAY_SCHALTER.filter((name) => schalter[name] && schalter[name].aktiv);
  const anzahlAktiv = alleNamen.reduce((summe, name) => summe + (schalter[name] && schalter[name].aktiv ? 1 : 0), 0);

  if (integritaetOk && erwarteGesperrt) {
    if (kommerziellAktiv.length) {
      fehlerCode = "KOMMERZ_SCHALTER_AKTIV";
      blocker.push(...kommerziellAktiv);
    }
    if (loeschwirkungAktiv) {
      if (!fehlerCode) fehlerCode = "LOESCHWIRKUNG_AKTIV";
      blocker.push("LOESCHWIRKUNG_FREIGEGEBEN");
    }
  }

  const ergebnis = {
    ok: blocker.length === 0,
    modulVorhanden: true,
    quelle: "betreiber-freigaben",
    fehlerCode,
    snapshotGeladen: status.snapshotGeladen === true,
    integritaetOk,
    notAus,
    notAusQuelle,
    gesamt: alleNamen.length,
    anzahlAktiv,
    anzahlGesperrt: alleNamen.length - anzahlAktiv,
    kommerziellAktiv,
    loeschwirkungAktiv,
    regelregisterWirksam,
    schutzOverlayAktiv,
    blocker,
    hinweis: "",
    schalter,
  };
  ergebnis.hinweis = freigabenZeileFormatieren(ergebnis);
  return ergebnis;
}

function istDirektaufruf() {
  if (!import.meta.url.startsWith("file:")) return false;
  if (!process.argv[1]) return false;
  const modulPfad = fileURLToPath(import.meta.url);
  const argPfad = path.resolve(process.argv[1]);
  if (argPfad === modulPfad) return true;
  try { return realpathSync(argPfad) === realpathSync(modulPfad); } catch { return false; }
}

const AUSGENOMMEN = new Set(["centric-spur", "centric-takt"]);
/* Schlüssel im Store centric, die der Dienst selbst fortschreibt: der Vermerk
   des täglichen Löschlaufs (eine Minute nach dem Start). */
const SELBST = ["aufraeumen%3A"];

if (istDirektaufruf()) {
  const argumente = process.argv.slice(2);
  let start = null;
  let hatFreigabenFlag = false;
  let hatGesperrtFlag = false;
  const positionen = [];
  for (let idx = 0; idx < argumente.length; idx++) {
    const arg = argumente[idx];
    if (arg === "--start") {
      start = Number(argumente[++idx]);
      if (!Number.isFinite(start) || start <= 0) {
        console.error("--start braucht einen Zeitpunkt in Millisekunden");
        process.exit(2);
      }
    } else if (arg === "--freigaben") {
      hatFreigabenFlag = true;
    } else if (arg === "--freigaben-gesperrt") {
      hatFreigabenFlag = true;
      hatGesperrtFlag = true;
    } else {
      positionen.push(arg);
    }
  }
  const [sicherung, daten] = positionen;
  if (!sicherung || !daten) {
    console.error("Aufruf: node deploy-abgleich.mjs <sicherungsordner> <datenverzeichnis> [--start <ms>] [--freigaben] [--freigaben-gesperrt]");
    process.exit(2);
  }
  const freigabenGesperrt = hatGesperrtFlag || process.env.CENTRIC_FREIGABEN_ERWARTET === "gesperrt";
  const freigabenAusgabe = hatFreigabenFlag || freigabenGesperrt || process.env.CENTRIC_ABGLEICH_FREIGABEN === "1";

  const manifest = JSON.parse(await readFile(path.join(sicherung, "MANIFEST.json"), "utf8"));
  const sha256 = (b) => createHash("sha256").update(b).digest("hex");
  const nachDemStart = async (p) => {
    if (start === null) return false;
    try { return (await stat(p)).mtimeMs >= start; } catch { return false; }
  };

  let gleich = 0, abweichend = 0, fehlend = 0, ausgelassen = 0, nachStart = 0;
  for (const d of manifest.dateien || []) {
    const store = String(d.pfad).split("/")[0];
    const datei = String(d.pfad).slice(store.length + 1);
    if (AUSGENOMMEN.has(store) || (store === "centric" && SELBST.some((v) => datei.startsWith(v)))) {
      ausgelassen++; continue;
    }
    const ort = path.join(daten, d.pfad);
    let inhalt;
    try { inhalt = await readFile(ort); }
    catch {
      if (await nachDemStart(path.dirname(ort))) { nachStart++; console.error(`nach dem Start entfernt: ${d.pfad}`); }
      else { fehlend++; console.error(`fehlend: ${d.pfad}`); }
      continue;
    }
    if (inhalt.length === d.bytes && sha256(inhalt) === d.sha256) gleich++;
    else if (await nachDemStart(ort)) { nachStart++; console.error(`nach dem Start geändert: ${d.pfad}`); }
    else { abweichend++; console.error(`abweichend: ${d.pfad}`); }
  }

  const freigaben = await pruefeBetreiberFreigaben({ datenVerz: daten, erwarteGesperrt: freigabenGesperrt });
  if (!freigaben.ok) console.error(`FEHLER  P0-Freigaben: ${freigaben.hinweis}`);
  else if (freigabenAusgabe) console.error(`info    P0-Freigaben: ${freigaben.hinweis}`);

  const ok = abweichend === 0 && fehlend === 0 && gleich + nachStart > 0 && freigaben.ok;
  console.log(JSON.stringify({ gleich, abweichend, fehlend, nachStart, ausgelassen, ok }));
  process.exitCode = ok ? 0 : 1;
}
