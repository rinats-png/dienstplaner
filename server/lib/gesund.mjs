/* ==========================================================================
   /gesund — ZUSTAND DES DIENSTES UND ALARM (WP-05)

   Bis WP-05 sagte /gesund nur: Prozess läuft, Raumsperre frei, kein
   Schreibstopp. Eine volle Platte, eine Ablage, in die nichts mehr geht,
   eine Sicherung, die seit einer Woche fehlt — davon erfuhr niemand.

   Drei Stufen:
     ok        alles in Ordnung
     warnung   Aufmerksamkeit nötig, der Dienst arbeitet (HTTP 200)
     kritisch  Alarmstufe; HTTP 503 und unhealthy NUR, wenn Sperre oder
               Ablage kritisch sind — dann arbeitet der Dienst nicht
               verlässlich. Eine kritisch volle Platte alarmiert als
               „kritisch“, nach außen steht „warnung“ mit 200: Ein Neustart
               schafft keinen Platz, und eine Neustart-Schleife oder ein R0
               im Deploy machte es schlimmer. Alte Sicherung und gehäufte
               Fehler sind Warnungen.

   Nach außen (anmeldefrei, über Caddy) steht nur die Stufe:
     {"status":"ok"} · {"status":"warnung"} · {"status":"kritisch"}
   Keine Pfade, Raumnamen, Versionen, Zahlen oder Fehlermeldungen.
   Die Einzelheiten (?detail=1) gibt es nur für Anfragen, die direkt von
   der eigenen Maschine kommen (Gegenstelle 127.0.0.1/::1, kein
   X-Forwarded-For) — also per `docker exec` im Container oder vom Host bei
   lokal gebundenem Port. Begründung in docs/BETRIEB-UEBERWACHUNG.md.

   Prüfungen:
     sperre      Raumsperre ohne hängende Arbeit, kein Schreibstopp  → kritisch
     ablage      Probe schreiben, zurücklesen, löschen in <Daten>/.gesund
                 (keine Kundendaten, keine Raumsperre, kein Store)       → kritisch
     platz       freier Platz unter CENTRIC_DATEN — Warn-/Kritisch-Schwelle;
                 kritisch alarmiert als kritisch, nach außen aber „warnung“
     sicherung   Alter der letzten erfolgreichen Sicherung (WP-04), wenn
                 CENTRIC_SICHERUNG_STATUS auf deren Statusdatei zeigt; in
                 Produktion ohne Variable ebenfalls                     → warnung
     loeschlauf  letzter Lauf des Löschlaufs (aufraeumen:letzter)      → warnung
                 dazu Datenschutzlauf: Schutzsicherung gescheitert
                 (datenschutzlauf:letzter, art „sicherung“)            → warnung
     fehler      gleitende Fehlerzählung (gesund-zaehler.mjs)          → warnung
     kapazitaet  Bestandsgröße, Heap, Containerspeicher nahe den gemessenen
                 Grenzen (kapazitaet.mjs)                              → warnung/kritisch
     anmeldebremse  nur mit CENTRIC_ALARM_ANMELDEBREMSE=true (ABN-S2 S2-d):
                 Anmeldung oder Einlösen an der Gesamtgrenze abgewiesen → warnung
     widerrufbuch  E-M6: Buch nicht prüfbar oder Widerruf nicht im Buch
                 (widerrufbuch.mjs, widerrufbuchLage)                 → warnung
     zugangseintraege  S1: Anzahl dauerhaft nicht lesbarer Zugangseinträge
                 (fruehere-kennungen.mjs, seit dem letzten Erfassen)  → immer ok
     kontowiderrufbuch  BE-1: Konto-Widerrufbuch nicht prüfbar oder Sperre/
                 Entzug nicht im Buch (kontowiderrufbuch.mjs)          → warnung
     loeschbuch  S-4 (loeschbuch.mjs): Löschbuch nicht prüfbar, Löschung nicht im Buch (Nachtrag), mit CENTRIC_LOESCHBUCH=true
                 Raum nicht freigegeben oder nur durch eine Ausnahme frei → warnung (Alarm); aus: ok, in den
                 Einzelheiten die Vorhersage „bereit“ für das Einschalten
     verwalter   W55: Verwalterzugang läuft in höchstens 21 Tagen ab
                 (verwalter.mjs, verwalterAblaufLage)                   → warnung
     widerrufbuchsicherung  BE-3: Sicherung der Widerrufbücher gescheitert,
                 veraltet oder Rücksprung erkannt (widerrufbuchsicherung.mjs;
                 Statusdatei des Jobs) — nur Warnung, sperrt keine Anmeldung

   Ergebnisse werden CACHE_MS lang wiederverwendet — /gesund ist
   anmeldefrei, und ein Ansturm soll nicht je Anfrage eine Probe schreiben.
   ========================================================================== */

import { statfs, readFile, writeFile, mkdir, unlink, open, readdir, stat } from "node:fs/promises";
import { zustandPruefen, zustandsVerzeichnisPruefen } from "./schluesselepoche.mjs";
import { widerrufbuchLage, widerrufbuchUnklar } from "./widerrufbuch.mjs";
import { widerrufstandTorZu, widerrufstandRaeumeZahl, widerrufstandRuecksprung } from "./widerrufstand-tor.mjs";
import { zugangseintraegeLage } from "./fruehere-kennungen.mjs";
import { kontoWiderrufbuchLage, kontoWiderrufbuchUnklar } from "./kontowiderrufbuch.mjs";
import { widerrufbuchSicherungPruefen } from "./widerrufbuchsicherung.mjs";
import { op09Uebernahme, op09Zustelllage } from "./op09-zustellreferenz.mjs";
import { loeschbuchGesund } from "./loeschbuch.mjs";
import { SCHLUESSEL_PRAEFIX } from "./intelligence/quarantaene/speicher.mjs";
import { HAELT_INHALT } from "./intelligence/quarantaene/zustand.mjs";
import { UPLOAD_GRENZEN } from "./intelligence/upload/grenzen.mjs";
import { retryAfterSekunden } from "./post.mjs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { getStore, ablageWurzel } from "./ablage.mjs";
import { istProduktion } from "./umgebung.mjs";
import { sperrZustand } from "./raumsperre.mjs";
import { zaehlung, anmeldeflutZahl, einloeseflutZahl, FENSTER_MS } from "./gesund-zaehler.mjs";
import { anmeldebremseAlarmAn } from "./schalter.mjs";
import { zustellZaehlung, ZAEHL_FENSTER_MS } from "./zustellzaehler.mjs";
import { zustellKonfiguration } from "./versand.mjs";
import { pushBetrieb } from "./push-betrieb.mjs";
import { raeumeUeberSchwelle, groessterBestand } from "./bestandgroesse.mjs";
import { kapazitaetPruefen } from "./kapazitaet.mjs";
import { verwalterAblaufPruefen } from "./verwalter.mjs";
import { historieAendern, historieFuehrer, historieLesen, eskalationen, tagesuebersicht } from "./alarm-historie.mjs";
import { kanaeleSender, kundenAdressenAusStore } from "./alarm-kanaele.mjs";
import { emailKonfig } from "./email-design/konfig.mjs";
import {
  alarmAllowlistAktiv,
  pilotBetriebsKontaktePruefen,
  pilotStoerungsmeldungBewerten,
} from "./betriebs-richtlinien.mjs";

export const STUFEN = ["ok", "warnung", "kritisch"];
const rang = (s) => STUFEN.indexOf(s);
const schlimmer = (a, b) => (rang(a) >= rang(b) ? a : b);

const zahl = (name, vorgabe) => {
  const w = Number(process.env[name]);
  return Number.isFinite(w) && w >= 0 ? w : vorgabe;
};

/** Grenzwerte — alle über die Umgebung einstellbar. */
export function grenzwerte() {
  return {
    platzWarnungProzent: zahl("CENTRIC_GESUND_PLATZ_WARNUNG_PROZENT", 15),
    platzKritischProzent: zahl("CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT", 3),
    platzKritischMb: zahl("CENTRIC_GESUND_PLATZ_KRITISCH_MB", 200),
    sicherungWarnungStunden: zahl("CENTRIC_GESUND_SICHERUNG_WARNUNG_STUNDEN", 26),
    loeschlaufWarnungStunden: zahl("CENTRIC_GESUND_LOESCHLAUF_WARNUNG_STUNDEN", 26),
    fehler5xxWarnung: zahl("CENTRIC_GESUND_5XX_WARNUNG", 10),
    fehler429Warnung: zahl("CENTRIC_GESUND_429_WARNUNG", 20),
    zustellungEndgueltigWarnung: zahl("CENTRIC_GESUND_ZUSTELLUNG_WARNUNG", 3),
    cacheMs: zahl("CENTRIC_GESUND_CACHE_MS", 10000),
    zeitgrenzeMs: zahl("CENTRIC_GESUND_ZEITGRENZE_MS", 15000),
  };
}

const START = Date.now();

/* ------------------------------------------------------------------ */

/* Die Probe liegt in <CENTRIC_DATEN>/.gesund/ — einem Punkt-Ordner, kein
   Store. Ältere und neue Fassungen von werkzeug/ablage-sicherung.mjs
   überspringen Punkt-Einträge im Wurzelverzeichnis; ein neuer Store-Ordner
   hätte die Sicherung eines älteren Bildes abbrechen lassen (Review M2).
   Je Lauf ein eigener Dateiname (schreiben, synchronisieren, zurücklesen,
   löschen): Parallele Läufe stören sich nicht (Review H1). */
const PROBE_ORDNER = () => path.join(ablageWurzel(), ".gesund");

async function ablageEinmal() {
  const marke = randomBytes(12).toString("hex");
  const datei = path.join(PROBE_ORDNER(), `probe-${marke}.json`);
  try {
    await mkdir(PROBE_ORDNER(), { recursive: true, mode: 0o700 });
    await writeFile(datei, JSON.stringify({ marke }), { mode: 0o600 });
    const h = await open(datei, "r+");
    try { await h.sync(); } finally { await h.close(); }
    const zurueck = JSON.parse(await readFile(datei, "utf8"));
    if (!zurueck || zurueck.marke !== marke) return { stufe: "kritisch", text: "Probe nicht zurückgelesen" };
    return { stufe: "ok" };
  } catch (e) {
    return { stufe: "kritisch", text: `Probe gescheitert (${String(e && /** @type {any} */ (e).code || "Fehler")})` };
  } finally {
    await unlink(datei).catch(() => {});
  }
}

/** Proben, die ein abgebrochener Lauf liegen ließ (Absturz zwischen
    Schreiben und Löschen), nach einer Stunde entfernen (WP-05b R3). */
const PROBE_ALT_MS = 60 * 60 * 1000;
async function probenAufraeumen(jetzt = Date.now()) {
  let namen;
  try { namen = await readdir(PROBE_ORDNER()); } catch { return; }
  for (const n of namen) {
    if (!/^probe-[0-9a-f]+\.json$/.test(n)) continue;
    const d = path.join(PROBE_ORDNER(), n);
    try { if (jetzt - (await stat(d)).mtimeMs > PROBE_ALT_MS) await unlink(d); } catch { /* nächstes Mal */ }
  }
}

/** Einmal wiederholen, bevor „kritisch“ gilt — ein einzelner Ausreißer soll
    nicht 10 s lang als kritisch zwischengespeichert werden. */
async function ablagePruefen() {
  await probenAufraeumen();
  const erst = await ablageEinmal();
  return erst.stufe === "ok" ? erst : ablageEinmal();
}

async function platzPruefen(g) {
  try {
    const s = await statfs(ablageWurzel());
    const frei = Number(s.bavail) * Number(s.bsize);
    const gesamt = Number(s.blocks) * Number(s.bsize);
    const prozent = gesamt > 0 ? (frei / gesamt) * 100 : 0;
    const mb = Math.floor(frei / 1048576);
    const werte = { freiMb: mb, freiProzent: Math.round(prozent * 10) / 10 };
    if (prozent < g.platzKritischProzent || mb < g.platzKritischMb) return { stufe: "kritisch", ...werte };
    if (prozent < g.platzWarnungProzent) return { stufe: "warnung", ...werte };
    return { stufe: "ok", ...werte };
  } catch {
    return { stufe: "warnung", text: "freier Platz nicht ermittelbar" };
  }
}

async function sicherungPruefen(g, jetzt) {
  const datei = (process.env.CENTRIC_SICHERUNG_STATUS || "").trim();
  if (!datei) {
    return {
      stufe: istProduktion() ? "warnung" : "ok",
      text: "nicht eingerichtet (CENTRIC_SICHERUNG_STATUS)",
    };
  }
  try {
    const st = JSON.parse(await readFile(datei, "utf8"));
    if (st && st.ok === false) return { stufe: "warnung", text: "Letzte Sicherung fehlgeschlagen" };
    const zeit = Date.parse(st && st.zeit);
    if (!Number.isFinite(zeit)) return { stufe: "warnung", text: "Statusdatei ohne Zeit" };
    const stunden = Math.round(((jetzt - zeit) / 3600000) * 10) / 10;
    return { stufe: stunden > g.sicherungWarnungStunden ? "warnung" : "ok", alterStunden: stunden };
  } catch {
    return { stufe: "warnung", text: "Statusdatei nicht lesbar" };
  }
}

async function loeschlaufPruefen(g, jetzt) {
  if ((process.env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() === "aus")
    return { stufe: "ok", text: "abgeschaltet" };
  let v;
  try { v = await getStore({ name: "centric", consistency: "strong" }).get("aufraeumen:letzter", { type: "json" }); }
  catch { return { stufe: "warnung", text: "Vermerk nicht lesbar" }; }
  /* Datenschutzlauf (Review #586 B-2): Ließ sich vor dem Löschen eines Raums die Schutzsicherung nicht anlegen,
     unterblieb dort die fristgebundene Löschung — Warnung. Gezählt werden nur Einträge mit art „sicherung“
     (datenschutzlauf.mjs); Fristfehler und andere Einträge alarmieren hier wie bisher nicht. Nur die Anzahl. */
  let sicherungFehler = 0;
  /** @type {string[]} */
  const sicherungWarnungen = [];
  try {
    const d = await getStore({ name: "centric", consistency: "strong" }).get("datenschutzlauf:letzter", { type: "json" });
    if (d && Array.isArray(d.fehler)) sicherungFehler = d.fehler.filter((f) => f && f.art === "sicherung").length;
    if (d && typeof d === "object") {
      if (d.sicherungsplanAuswahl && d.sicherungsplanAuswahl.ungueltig === true) {
        sicherungWarnungen.push("staffel_ungueltig");
      }
      if (d.sicherungenAlterWarnung === true) {
        sicherungWarnungen.push("alter_warnung");
      }
      if (typeof d.sicherungenLetzteGeschuetzt === "number" && d.sicherungenLetzteGeschuetzt > 0) {
        sicherungWarnungen.push("letzte_geschuetzt");
      }
      if (typeof d.sicherungenOhneAlter === "number" && d.sicherungenOhneAlter > 0) {
        sicherungWarnungen.push("ohne_alter");
      }
      if (d.s9ErstfreigabeHinweis && d.s9ErstfreigabeHinweis.letzteVerwendbareGesichert === false) {
        sicherungWarnungen.push("letzte_verwendbare_fehlt");
      }
    }
  } catch { return { stufe: "warnung", text: "Vermerk nicht lesbar" }; }
  const ursachen = [...new Set([
    ...(sicherungFehler > 0 ? ["sicherung_fehler"] : []),
    ...sicherungWarnungen,
  ])].sort();
  const warnDetails = {
    ...(sicherungFehler ? { sicherungFehler } : {}),
    ...(sicherungWarnungen.length ? { sicherungWarnungen } : {}),
    ...(ursachen.length ? { ursachen } : {}),
  };
  const zeit = v && Date.parse(v.zeit);
  /* Der erste Lauf kommt eine Minute nach dem Start; vorher ist „keiner“
     kein Befund. */
  if (!Number.isFinite(zeit)) {
    const laeuftStunden = (jetzt - START) / 3600000;
    return { stufe: laeuftStunden > g.loeschlaufWarnungStunden || sicherungFehler > 0 || sicherungWarnungen.length > 0 ? "warnung" : "ok",
      text: "noch kein Lauf", ...warnDetails };
  }
  const stunden = Math.round(((jetzt - zeit) / 3600000) * 10) / 10;
  const fehler = Array.isArray(v.fehler) ? v.fehler.length : 0;
  return { stufe: stunden > g.loeschlaufWarnungStunden || fehler > 0 || sicherungFehler > 0 || sicherungWarnungen.length > 0 ? "warnung" : "ok",
    alterStunden: stunden, fehler, ...warnDetails };
}

/** E-26: passive Zählung überfälliger Quarantäne-Bereinigungen (nur Zähler, ohne Schreibzugriff). */
async function quarantaenePruefen(jetzt) {
  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    if (!store || typeof store.list !== "function") return { stufe: "ok", ueberfaelligeBereinigungen: 0 };
    const res = await store.list({ prefix: SCHLUESSEL_PRAEFIX });
    const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
    let ueberfaelligeBereinigungen = 0;
    for (const b of blobs) {
      if (!b || typeof b.key !== "string" || !b.key.startsWith(SCHLUESSEL_PRAEFIX)) continue;
      const r = await store.get(b.key, { type: "json" });
      if (!r || typeof r !== "object" || Array.isArray(r)) continue;
      const hatBytes = (r.bytes !== null && r.bytes !== undefined) || (r.ocrErgebnis !== null && r.ocrErgebnis !== undefined);
      if (HAELT_INHALT.includes(r.zustand)) {
        const ablauf = typeof r.ablauf === "number" && Number.isFinite(r.ablauf) ? r.ablauf : NaN;
        const effektivAblauf = (typeof r.angelegt === "number" && Number.isFinite(r.angelegt) && Number.isFinite(ablauf))
          ? Math.min(ablauf, r.angelegt + UPLOAD_GRENZEN.originalFristMaxMs)
          : ablauf;
        if (hatBytes && (!Number.isFinite(effektivAblauf) || jetzt >= effektivAblauf)) {
          ueberfaelligeBereinigungen += 1;
        }
      } else if (r.zustand === "verworfen") {
        if (hatBytes || !Number.isFinite(r.ende) || jetzt >= r.ende + UPLOAD_GRENZEN.nachweisFristMaxMs) {
          ueberfaelligeBereinigungen += 1;
        }
      }
    }
    return ueberfaelligeBereinigungen > 0
      ? { stufe: "warnung", ueberfaelligeBereinigungen, ursachen: ["e26_bereinigung_ueberfaellig"] }
      : { stufe: "ok", ueberfaelligeBereinigungen: 0 };
  } catch {
    return { stufe: "warnung", text: "Quarantäne nicht prüfbar" };
  }
}

function fehlerPruefen(g, jetzt) {
  const z = zaehlung(jetzt);
  /* W174 (F24): die Ursachen der Warnung (nur Zählernamen) — der Alarm unterscheidet danach (alarmGeber, kennungen). */
  const ursachen = [z["5xx"] >= g.fehler5xxWarnung && "5xx", z["429-last"] >= g.fehler429Warnung && "429-last",
    z["bremse-ausfall"] > 0 && "bremse-ausfall", z.journal > 0 && "journal", z.unlesbar > 0 && "unlesbar"].filter(Boolean).sort();
  return { stufe: ursachen.length ? "warnung" : "ok", fensterMinuten: FENSTER_MS / 60000, ...z, ursachen };
}

/* ABN-S2 S2-d: Warnung, solange in den letzten FENSTER_MS eine Anmeldung an der Gesamtgrenze abgewiesen wurde. Nur
   die Anzahl — keine Herkunft, kein Code. Nie kritisch, nie eine Sperre. */
function anmeldebremsePruefen(jetzt) {
  const n = anmeldeflutZahl(jetzt);
  /* ABN-S2-de: auch eine Einlöseflut an der Gesamtgrenze von `einladung-annehmen` (ABN-S2-b). */
  const e = einloeseflutZahl(jetzt);
  return { stufe: n > 0 || e > 0 ? "warnung" : "ok", fensterMinuten: FENSTER_MS / 60000, abweisungenGesamt: n,
    abweisungenEinloesenGesamt: e };
}

/** Mail und Push (WP-30). Nur Ja/Nein und Zähler — nie ein Wert, nie ein
    Empfänger, nie ein Text. „warnung“, wenn ein Kanal dauerhaft scheitert:
    mindestens die Schwelle endgültig fehlgeschlagen und mehr Fehlschläge als
    Zustellungen im Fenster, oder der Anbieter lehnt Schlüssel/Absender ab. */
function zustellungPruefen(g, jetzt) {
  const z = zustellZaehlung(jetzt);
  const k = zustellKonfiguration();
  let warn = false;
  for (const kanal of ["mail", "push"]) {
    const c = z[kanal];
    if (c.konfiguration > 0) warn = true;
    if (c.endgueltig >= g.zustellungEndgueltigWarnung && c.endgueltig > c.zugestellt) warn = true;
  }
  /* PUSH-1: Betriebszustand von Web Push (normal | eingeschraenkt | sicherheitsabschaltung), nur im Betreiberdetail; die Stufe
     bleibt unberührt (eine gewollte Sperre ist keine Störung und löst keinen Alarm aus), nie ein Wert der Umgebung. */
  return { stufe: warn ? "warnung" : "ok", konfiguriert: k, pushBetrieb: pushBetrieb().zustand, fensterMinuten: ZAEHL_FENSTER_MS / 60000, ...z };
}

function bestandGroessePruefen() {
  const z = raeumeUeberSchwelle();
  return { stufe: z.raeume > 0 ? "warnung" : "ok", ...z };
}

/* ------------------------------------------------------------------ */

let letzte = null;
/* B-4 Schritt 2 (C4): Lage des Planer-Rechenpools — nur der Zähler `terminateFrist` (Fäden, deren terminate() die Frist überschritt: der Platz
   gilt als frei, der Faden lebt womöglich weiter und belegt Speicher). Warnung, nie kritisch. Keine Betriebe, Personen, Kennungen. Der Pool
   meldet sich selbst an (planer-auftrag.mjs), damit /gesund die Engine nicht lädt; ohne Pool „ok“. */
let planerLageGeber = /** @type {null | (() => any)} */ (null);
export function planerLageAnmelden(/** @type {any} */ f) { planerLageGeber = typeof f === "function" ? f : null; }
function planerLage() {
  try {
    const z = planerLageGeber ? planerLageGeber() : null;
    const n = z && Number.isInteger(z.terminateFrist) ? z.terminateFrist : 0;
    return n > 0 ? { stufe: "warnung", terminateFrist: n } : { stufe: "ok", terminateFrist: 0 };
  } catch { return { stufe: "warnung", text: "nicht prüfbar" }; }
}

/** Die gerade laufende Prüfung — alle gleichzeitigen Aufrufer teilen sie
    (single-flight, Review H1), auch die mit frisch = true. */
let laufend = null;

/**
 * Alle Prüfungen. Ergebnis: { stufe, pruefungen: { name: {stufe, …} } }.
 * Zwischengespeichert für cacheMs (frisch = true erzwingt eine neue Prüfung,
 * teilt aber eine schon laufende).
 */
export async function zustand({ jetzt = Date.now(), frisch = false } = {}) {
  const g = grenzwerte();
  if (!frisch && letzte && jetzt - letzte.zeit < g.cacheMs) return letzte.ergebnis;
  if (laufend) return laufend;
  laufend = mitZeitgrenze(g, jetzt).finally(() => { laufend = null; });
  return laufend;
}

/* Zeitgrenze (WP-05b R2): Hängt das Dateisystem, hinge sonst jede Prüfung —
   und mit ihr der Alarmtakt, der gerade dann alarmieren soll. Nach
   zeitgrenzeMs gilt die Ablage als kritisch („Zeitgrenze“); das geteilte
   Promise ist danach frei. Die hängende Prüfung selbst läuft im Hintergrund
   weiter; solange sie hängt, wird keine zweite gestartet (kein Aufstauen),
   jede weitere Anfrage bekommt nach der Zeitgrenze dieselbe Antwort. */
/** @type {Promise<any>|null} */
let innen = null;
/** Nur für Prüfungen: wird vor den Prüfungen abgewartet. */
export const pruefHaken = { vorher: /** @type {null|(() => Promise<void>)} */ (null) };

function zeitgrenzeErgebnis(jetzt) {
  return { stufe: "kritisch", zeit: new Date(jetzt).toISOString(),
    pruefungen: { ablage: { stufe: "kritisch", text: "Zeitgrenze" } } };
}

function mitZeitgrenze(g, jetzt) {
  if (!innen) {
    innen = (async () => {
      if (pruefHaken.vorher) await pruefHaken.vorher();
      return pruefenAlle(g, jetzt);
    })().finally(() => { innen = null; });
  }
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let uhr;
  const grenze = new Promise((fertig) => {
    uhr = setTimeout(() => fertig(zeitgrenzeErgebnis(jetzt)), g.zeitgrenzeMs);
  });
  return Promise.race([innen, grenze]).finally(() => clearTimeout(uhr));
}

/**
 * BL-K1-15 (Erfolgskontrolle der Auslieferung): Ist die Zugangssperre geschlossen? Eine feste, maschinenlesbare Antwort
 * statt einer Textsuche in den Prüftexten. Nur im Detail (?detail=1, nur von der eigenen Maschine, immer der aktuelle
 * Stand, nicht der zwischengespeicherte); nach außen und für die Alarmstufen ändert sich nichts (das Feld liegt neben
 * „pruefungen“, nicht darin, und nicht im zwischengespeicherten Ergebnis). „Hinweis ohne Sperre“ (Höchststand der
 * Ablage fehlte beim Start) und „Nachtrag offen“ sind KEINE geschlossene Sperre.
 *   arten: ruecksprung (Rücksprung des Widerrufstands erkannt/festgehalten), tor (Widerrufstand beim Start nicht angewandt),
 *          raeume (einzelne Räume nicht abgeglichen), codebuch / kontobuch (Buch nicht prüfbar: kein Zugangscode bzw. kein Konto-Zugang)
 * @returns {{geschlossen: boolean, arten: string[], raeume: number}}
 */
export function zugangssperreLage() {
  /** @type {string[]} */
  const arten = [];
  if (widerrufstandRuecksprung()) arten.push("ruecksprung");
  else if (widerrufstandTorZu()) arten.push("tor");
  const raeume = widerrufstandRaeumeZahl();
  if (raeume > 0) arten.push("raeume");
  if (widerrufbuchUnklar()) arten.push("codebuch");
  if (kontoWiderrufbuchUnklar()) arten.push("kontobuch");
  return { geschlossen: arten.length > 0, arten, raeume };
}

/** Inhalt von /gesund?detail=1: das Prüfergebnis plus der aktuelle Stand der Zugangssperre (BL-K1-15). */
export function detailInhalt(/** @type {object} */ ergebnis) {
  return { ...ergebnis, zugangssperre: zugangssperreLage() };
}

async function pruefenAlle(g, jetzt) {
  const sp = sperrZustand();
  const pruefungen = {
    sperre: sp.gesund ? { stufe: "ok" }
      : { stufe: "kritisch", haengend: sp.haengend.length, schreibstopp: !!sp.gestoppt },
    ablage: await ablagePruefen(),
    platz: await platzPruefen(g),
    sicherung: await sicherungPruefen(g, jetzt),
    loeschlauf: await loeschlaufPruefen(g, jetzt),
    quarantaene: await quarantaenePruefen(jetzt),
    fehler: fehlerPruefen(g, jetzt),
    ...(anmeldebremseAlarmAn() ? { anmeldebremse: anmeldebremsePruefen(jetzt) } : {}),
    planer: planerLage(),
    zustellung: zustellungPruefen(g, jetzt),
    ...op09Zustelllage(),
    /* WP-48: Räume ab 4,5 MB (nur Zahl und Höchstwert, keine Raumnamen) — Warnung, nie eine Sperre. */
    bestandgroesse: bestandGroessePruefen(),
    /* Nr. 50: Warnschwellen aus den Lasttests (lib/kapazitaet.mjs) — nur Zahlen, nie eine Sperre. */
    kapazitaet: kapazitaetPruefen(groessterBestand()),
    /* Wiederherstellungsschutz der Sicherungsschlüssel: Warnung (nicht kritisch), wenn CENTRIC_ZUSTAND nicht nutzbar
       ist; dann gilt kein Sicherungsschlüssel, der übrige Dienst ist nicht gestört. */
    schluessel: await zustandPruefen().catch(() => ({ stufe: "warnung", text: "nicht prüfbar" })),
    /* Befund 2026-12-03: Das Zustandsverzeichnis selbst (nicht schreibbar, fehlt und nicht anlegbar, in der Ablage) ist
       kritisch und stört den Dienst — dort liegen die Widerrufbücher; ohne sie gilt kein Zugang (fail-closed). */
    zustand: await zustandsVerzeichnisPruefen().catch(() => ({ stufe: "kritisch", text: "nicht prüfbar" })),
    /* E-M6 (widerrufbuch.mjs): Buch nicht prüfbar (kein Zugangscode gilt) oder ein Widerruf noch nicht im Buch. */
    widerrufbuch: widerrufbuchLage(),
    /* S1: dauerhaft unlesbare Zugangseinträge (fruehere-kennungen.mjs) — nur die Anzahl. */
    zugangseintraege: zugangseintraegeLage(),
    /* BE-1 (kontowiderrufbuch.mjs): Buch nicht prüfbar (kein Konto-Zugang) oder eine Sperre/ein Entzug nicht im Buch. */
    kontowiderrufbuch: kontoWiderrufbuchLage(),
    /* BE-3 (widerrufbuchsicherung.mjs): Sicherung der Bücher gescheitert, veraltet oder Rücksprung erkannt — Warnung,
       nie eine Sperre (fail-closed bleibt Sache der Bücher selbst).
       W13 B1/B2: mit CENTRIC_ABLOESEBUCH=true „kritisch“ (Alarm), wenn die Rücksprungprüfung nicht möglich ist; nach
       außen weiter 200 (nicht in STOERT_DIENST: ein Neustart/R0 behebt eine fehlende Variable nicht). */
    widerrufbuchsicherung: await widerrufbuchSicherungPruefen({ jetzt }).catch(() => ({
      stufe: process.env.CENTRIC_ABLOESEBUCH === "true" ? "kritisch" : "warnung", text: "nicht prüfbar" })),
    /* S-4: Löschbuch — Eintragen (immer) und, mit CENTRIC_LOESCHBUCH=true, Freigabe der Räume. Nur Warnung, nie eine Sperre: die
       Sperre ist die Sache der Freigabe selbst (503 je Raum, INCIDENT-RUNBOOK.md §17); die Warnung macht sie dem Betreiber sichtbar. */
    loeschbuch: await loeschbuchGesund(getStore({ name: "centric", consistency: "strong" }))
      .catch(() => ({ stufe: "warnung", text: "nicht prüfbar" })),
    /* W13 Info: NODE_ENV=development/test auf einer produktiven Ablage (Anker des Konto-Widerrufbuchs vorhanden) —
       Ablösebuch und Schlüsselepoche wären nicht gebunden. Warnung, nie eine Sperre. */
    umgebung: await umgebungPruefen().catch(() => ({ stufe: "ok", text: "nicht prüfbar" })),
    /* W55: Der Verwalterzugang läuft in höchstens 21 Tagen ab (verwalter.mjs, verwalterAblaufLage) — Warnung, nie eine
       Sperre; nur Stufe und Zahlen, keine Kennung. */
    verwalter: await verwalterAblaufPruefen(getStore({ name: "centric", consistency: "strong" }), { jetzt })
      .catch(() => ({ stufe: "warnung", text: "nicht prüfbar" })),
  };
  const stufe = Object.values(pruefungen).reduce((a, p) => schlimmer(a, p.stufe), "ok");
  const ergebnis = { stufe, pruefungen, zeit: new Date(jetzt).toISOString() };
  letzte = { zeit: jetzt, ergebnis };
  return ergebnis;
}

/** W13 Info: Entwicklungsumgebung auf produktiver Ablage? */
export async function umgebungPruefen(env = process.env) {
  const { ENTWICKLUNGSUMGEBUNGEN } = await import("./umgebung.mjs");
  const ne = String(env.NODE_ENV || "").trim().toLowerCase();
  if (!ENTWICKLUNGSUMGEBUNGEN.includes(ne)) return { stufe: "ok" };
  const { getStore } = await import("./ablage.mjs");
  const { KONTOBUCH_ANKER } = await import("./kontowiderrufbuch.mjs");
  const a = await getStore({ name: "centric", consistency: "strong" }).get(KONTOBUCH_ANKER, { type: "json" }).catch(() => null);
  return a ? { stufe: "warnung", text: `NODE_ENV=${ne} auf einer produktiven Ablage — Ablösebuch und Schlüsselepoche nicht gebunden` }
    : { stufe: "ok" };
}

/** Nur für Prüfungen. */
export function zustandVergessen() { letzte = null; }

/** Prüfungen, deren „kritisch“ den Dienst wirklich stört — nur sie machen
    /gesund 503 und den Container unhealthy (Review N1). Eine kritisch volle
    Platte alarmiert als „kritisch“, nach außen aber „warnung“ mit 200: ein
    Neustart schafft keinen Platz, und ein R0 im Deploy wäre die falsche
    Antwort darauf. Das Zustandsverzeichnis gehört dazu (2026-12-03): Ohne
    es gilt kein Zugang, und ein falscher Mount ist mit Neustart/R0 behebbar. */
const STOERT_DIENST = ["sperre", "ablage", "zustand"];

/** Was nach außen geht: nur die Stufe. HTTP 503 nur bei kritischer Sperre, Ablage oder Zustandsverzeichnis.
 *  Probecontainer (Review W14 M-1, werkzeug/mailprobe-funktionen.py): nur mit CENTRIC_PROBECONTAINER=ja zusätzlich
 *  `probecontainer: true` — die Mailprobe läuft nur gegen einen Server, der das meldet, nie gegen die Produktion. */
export function oeffentlich(ergebnis, env = process.env) {
  const p = ergebnis.pruefungen || {};
  const probe = env && env.CENTRIC_PROBECONTAINER === "ja" ? { probecontainer: true } : {};
  const dienstKritisch = STOERT_DIENST.some((n) => p[n] && p[n].stufe === "kritisch");
  if (dienstKritisch) return { status: 503, inhalt: { status: "kritisch", ...probe } };
  return { status: 200, inhalt: { status: ergebnis.stufe === "ok" ? "ok" : "warnung", ...probe } };
}

/** Darf diese Anfrage die Einzelheiten sehen? Nur direkt von der eigenen Maschine. */
export function detailErlaubt(gegenstelle, koepfe) {
  if (koepfe && (koepfe["x-forwarded-for"] || koepfe["forwarded"])) return false;
  const a = String(gegenstelle || "");
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

/* --------------------------------------------------------------------------
   ALARM

   Vorgabe AUS. Ein Kanal wird erst mit CENTRIC_ALARM_WEBHOOK (https-URL)
   aktiv; welcher Dienst dahinter steht (Mail-Brücke, Chat, Pager), ist
   Entscheidung des Betreibers (WP-30/WP-04). Gesendet wird JSON:
     {"dienst":"CENTRIC","stufe":"warnung","betroffen":["platz"],
      "zeit":"…","art":"alarm"|"entwarnung"}
   Keine personenbezogenen Daten, keine Raumnamen, keine Fehlertexte.

   Entprellung: Eine Stufe über „ok“ muss ENTPRELLUNG_MS lang anhalten, bevor
   alarmiert wird; ebenso die Rückkehr zu „ok“ vor der Entwarnung. Eine
   Verschärfung (warnung → kritisch) alarmiert nach derselben Frist erneut.
   Bleibt es schlecht, wird nach WIEDERHOLUNG_MS erinnert.
   Mit Takt 60 s und Entprellung 120 s liegt ein Alarm höchstens ~3 min
   nach Eintritt beim Kanal — unter den geforderten 5 Minuten.
   -------------------------------------------------------------------------- */

export function alarmEinstellungen() {
  return {
    webhook: (process.env.CENTRIC_ALARM_WEBHOOK || "").trim(),
    entprellungMs: zahl("CENTRIC_ALARM_ENTPRELLUNG_S", 120) * 1000,
    wiederholungMs: zahl("CENTRIC_ALARM_WIEDERHOLUNG_S", 6 * 3600) * 1000,
    taktMs: zahl("CENTRIC_GESUND_TAKT_S", 60) * 1000,
  };
}

/**
 * Zustandsmaschine des Alarms — rein, ohne Netz. `senden` wird mit der
 * Nachricht aufgerufen, wenn alarmiert werden soll.
 */
export function alarmGeber({ entprellungMs, wiederholungMs, senden, pilotProfil = undefined }) {
  const hatPilotRichtlinie = pilotProfil !== undefined && pilotProfil !== null;
  const pilotGeprueft = hatPilotRichtlinie ? pilotBetriebsKontaktePruefen(pilotProfil) : null;
  const pilotKontakte = pilotGeprueft && pilotGeprueft.ok
    ? { hauptkontakt: pilotGeprueft.profil.hauptkontakt, vertretung: pilotGeprueft.profil.vertretung }
    : null;
  /* Entprellt wird „ok“ gegen „nicht ok“, nicht die genaue Stufe — sonst
     gäbe ein Pendeln warnung ↔ kritisch nie einen Alarm (Review M1).
     Gemeldet wird die schlimmste Stufe der laufenden Störung.

     Hysterese (WP-05b R1): Eine Störung beginnt mit der ersten schlechten
     Messung und endet erst, wenn „ok“ entprellungMs lang ununterbrochen
     anhält. Ein kurzes „ok“ setzt die Entprellung also nicht zurück —
     sonst gäbe ein Pendeln ok ↔ kritisch nie einen Alarm. Alarmiert wird,
     wenn die Störung entprellungMs alt ist UND die aktuelle Messung schlecht
     ist; ein einzelner Ausreißer, auf den nur noch „ok“ folgt, alarmiert
     nicht. */
  let gemeldet = "ok";          // zuletzt gesendete Stufe
  let gemeldetUm = 0;
  let stoerungSeit = null;      // Beginn der laufenden Störung (oder null)
  let okSeit = null;            // seit wann ununterbrochen „ok“ (in einer Störung)
  let schlimmste = "ok";        // schlimmste Stufe seit Beginn der Störung
  let erstinfoGesendet = false;
  let pilotAktiveKlasse = "fortdauernd";
  /** @type {Set<string>} */
  let betroffenAlle = new Set();
  /* W174 (Betreiberentscheidung F24): Identität einer Warnung = Prüfung, Stufe und (wo die Prüfung sie nennt) Ursache.
     Vorher alarmierte während einer laufenden Störung nur eine SCHLIMMERE Stufe: Eine Dauerwarnung (etwa eine beschädigte
     Scherbe, fehler/unlesbar) verdeckte jede neue Warnung derselben Stufe bis zur Erinnerung nach wiederholungMs. Jetzt
     löst jede in dieser Störung neue Identität sofort aus; dieselben Identitäten wiederholen sich nicht (nur die Erinnerung). */
  /** @type {Set<string>} */
  let gesehen = new Set();
  /** @type {Set<string>} */
  let gemeldeteKennungen = new Set();
  const kennungen = (/** @type {Record<string, any>} */ pruefungen) => {
    const aus = [];
    for (const [n, p] of Object.entries(pruefungen || {})) {
      if (!p || p.stufe === "ok") continue;
      const u = Array.isArray(p.ursachen) && p.ursachen.length ? p.ursachen : [""];
      for (const x of u) aus.push(`${n}:${p.stufe}:${x}`);
    }
    return aus;
  };

  return {
    /** @param {{stufe: string, pruefungen: Record<string, {stufe: string, ursachen?: string[]}>, behebungGeprueft?: boolean, geprueftAm?: string, geprueftDurch?: string}} e */
    async beobachten(e, jetzt = Date.now()) {
      if (hatPilotRichtlinie && (!pilotGeprueft || !pilotGeprueft.ok || !pilotKontakte)) {
        console.error(`Alarm: Pilot-Richtlinie ungültig (${(pilotGeprueft && pilotGeprueft.code) || "PROFIL_UNGUELTIG"})`);
        return null;
      }
      const schlecht = e.stufe !== "ok";
      if (schlecht) {
        if (stoerungSeit === null) {
          stoerungSeit = jetzt; schlimmste = "ok";
          if (!hatPilotRichtlinie || gemeldet === "ok") {
            erstinfoGesendet = false; pilotAktiveKlasse = "fortdauernd"; gemeldeteKennungen = new Set();
          }
          betroffenAlle = new Set(); gesehen = new Set();
        }
        okSeit = null;
        schlimmste = schlimmer(schlimmste, e.stufe);
        if (hatPilotRichtlinie && schlimmste === "kritisch") pilotAktiveKlasse = "akut_blockade";
        for (const [n, p] of Object.entries(e.pruefungen || {})) if (p.stufe !== "ok") betroffenAlle.add(n);
        for (const k of kennungen(e.pruefungen)) gesehen.add(k);
      } else if (stoerungSeit !== null) {
        if (okSeit === null) okSeit = jetzt;
        if (jetzt - okSeit >= entprellungMs) stoerungSeit = null;   // erholt
      }
      const nachricht = (art, stufe, pilotMeldung = undefined) => ({ dienst: "CENTRIC", art, stufe,
        betroffen: art === "entwarnung" ? [] : [...betroffenAlle].sort(), zeit: new Date(jetzt).toISOString(),
        ...(pilotMeldung ? { pilotMeldung } : {}) });
      const dauerMinuten = stoerungSeit !== null ? Math.max(0, (jetzt - stoerungSeit) / 60000) : 0;
      const gestoert = stoerungSeit !== null && jetzt - stoerungSeit >= entprellungMs && schlecht;
      const neueUrsache = [...gesehen].some((k) => !gemeldeteKennungen.has(k));
      if (hatPilotRichtlinie) {
        const klasse = schlimmste === "kritisch" ? "akut_blockade" : pilotAktiveKlasse;
        if (schlecht && !erstinfoGesendet) {
          const bew = pilotStoerungsmeldungBewerten({
            stoerungKlasse: klasse,
            dauerMinuten,
            meldungArt: "erstinformation",
            kontakte: pilotKontakte,
          });
          if (!bew.ok) return null;
          gemeldet = schlimmer(gemeldet, schlimmste); gemeldetUm = jetzt; gemeldeteKennungen = new Set(gesehen);
          erstinfoGesendet = true; pilotAktiveKlasse = klasse;
          await senden(nachricht("alarm", schlimmste, {
            meldungArt: "erstinformation",
            stoerungKlasse: klasse,
            dauerMinuten,
            schwelleMinuten: bew.schwelleMinuten,
            empfaenger: bew.empfaenger,
            gleichzeitig: bew.gleichzeitig,
            mandantId: pilotGeprueft.profil.mandantId,
            kontakte: pilotKontakte,
            autoVersand: false,
          }));
          return "alarm";
        }
        if (schlecht && erstinfoGesendet && (rang(schlimmste) > rang(gemeldet) || neueUrsache)) {
          const grund = `Stufe ${schlimmste}; betroffen: ${[...betroffenAlle].sort().join(", ")}`;
          const bew = pilotStoerungsmeldungBewerten({
            stoerungKlasse: klasse,
            dauerMinuten,
            meldungArt: "zwischenmeldung",
            kontakte: pilotKontakte,
            wesentlicheAenderung: true,
            aenderungsgrund: grund,
          });
          if (!bew.ok) return null;
          gemeldet = schlimmer(gemeldet, schlimmste); gemeldetUm = jetzt; gemeldeteKennungen = new Set(gesehen);
          pilotAktiveKlasse = klasse;
          await senden(nachricht("alarm", schlimmste, {
            meldungArt: "zwischenmeldung",
            stoerungKlasse: klasse,
            dauerMinuten,
            schwelleMinuten: bew.schwelleMinuten,
            empfaenger: bew.empfaenger,
            gleichzeitig: bew.gleichzeitig,
            wesentlicheAenderung: true,
            aenderungsgrund: bew.aenderungsgrund,
            mandantId: pilotGeprueft.profil.mandantId,
            kontakte: pilotKontakte,
            autoVersand: false,
          }));
          return "alarm";
        }
        if (stoerungSeit === null && gemeldet !== "ok") {
          const bew = pilotStoerungsmeldungBewerten({
            stoerungKlasse: pilotAktiveKlasse,
            dauerMinuten: Math.max(0, (jetzt - gemeldetUm) / 60000),
            meldungArt: "entwarnung",
            erstinfoGesendet,
            kontakte: pilotKontakte,
            behebungGeprueft: e.behebungGeprueft === true,
            geprueftAm: e.geprueftAm,
            geprueftDurch: e.geprueftDurch,
          });
          if (!bew.ok) return null;
          gemeldet = "ok"; gemeldetUm = jetzt; erstinfoGesendet = false; pilotAktiveKlasse = "fortdauernd";
          await senden(nachricht("entwarnung", "ok", {
            meldungArt: "entwarnung",
            stoerungKlasse: bew.stoerungKlasse,
            dauerMinuten: bew.dauerMinuten,
            schwelleMinuten: bew.schwelleMinuten,
            empfaenger: bew.empfaenger,
            gleichzeitig: bew.gleichzeitig,
            erstinfoGesendet: true,
            behebungGeprueft: true,
            geprueftAm: bew.geprueftAm,
            geprueftDurch: bew.geprueftDurch,
            mandantId: pilotGeprueft.profil.mandantId,
            kontakte: pilotKontakte,
            autoVersand: false,
          }));
          return "entwarnung";
        }
        return null;
      }
      if (gestoert && (rang(schlimmste) > rang(gemeldet) || neueUrsache)) {
        gemeldet = schlimmer(gemeldet, schlimmste); gemeldetUm = jetzt; gemeldeteKennungen = new Set(gesehen);
        await senden(nachricht("alarm", schlimmste));
        return "alarm";
      }
      if (stoerungSeit === null && gemeldet !== "ok") {
        gemeldet = "ok"; gemeldetUm = jetzt;
        await senden(nachricht("entwarnung", "ok"));
        return "entwarnung";
      }
      if (gestoert && gemeldet !== "ok" && jetzt - gemeldetUm >= wiederholungMs) {
        gemeldetUm = jetzt;
        await senden(nachricht("erinnerung", gemeldet));
        return "erinnerung";
      }
      return null;
    },
  };
}

function alarmIstGesperrteIpv4(a, b, c, d) {
  if ([a, b, c, d].some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  return a >= 224;
}

function alarmIpv6Glieder(host) {
  let norm = host;
  const emb = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(norm);
  if (emb) {
    const okt = emb.slice(2).map(Number);
    if (okt.some((x) => x > 255)) return null;
    norm = `${emb[1]}${((okt[0] << 8) | okt[1]).toString(16)}:${((okt[2] << 8) | okt[3]).toString(16)}`;
  }
  const dop = norm.split("::");
  if (dop.length > 2) return null;
  let teile;
  if (dop.length === 2) {
    const links = dop[0] ? dop[0].split(":") : [];
    const rechts = dop[1] ? dop[1].split(":") : [];
    const fehl = 8 - links.length - rechts.length;
    if (fehl < 1) return null;
    teile = [...links, ...Array(fehl).fill("0"), ...rechts];
  } else {
    teile = norm.split(":");
  }
  if (teile.length !== 8) return null;
  const out = [];
  for (const t of teile) {
    if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
    out.push(parseInt(t, 16));
  }
  return out;
}

function alarmIstPrivatesZiel(hostRoh) {
  const host = String(hostRoh || "").replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes("%")) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) return alarmIstGesperrteIpv4(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]));
  if (host.includes(":")) {
    const g = alarmIpv6Glieder(host);
    if (!g) return true;
    if (g.slice(0, 6).every((x) => x === 0)) return true;
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return alarmIstGesperrteIpv4(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) return alarmIstGesperrteIpv4(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    if (g[0] === 0x0064 && g[1] === 0xff9b) return g[2] === 0x0001 || (g.slice(2, 6).every((x) => x === 0) && alarmIstGesperrteIpv4(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff));
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    if (g[0] === 0x2001 && (g[1] === 0x0000 || (g[1] === 0x0002 && g[2] === 0x0000) || g[1] === 0x0db8)) return true;
    if (g[0] === 0x2002) return alarmIstGesperrteIpv4(g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff);
    if ((g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xff00) === 0xff00) return true;
  }
  return false;
}

/** Prüft eine ausgehende Alarm-Webhook-URL autark (ohne Modulgrenzen-Überschreitung) gegen Nicht-HTTPS, Zugangsdaten und SSRF-Ziele (W19-P3-02). */
export function alarmWebhookUrlPruefen(roh) {
  if (typeof roh !== "string" || !roh.trim()) return { ok: false, grund: "URL_LEER" };
  const text = roh.trim();
  const rawHost = /^https:\/\/([^/?#:]+)(?::\d*)?(?:[/?#]|$)/i.exec(text)?.[1]?.toLowerCase() || "";
  if (/^(?:0x[0-9a-f]+|\d+|0[0-7]+\.[0-9.]+|\d+\.\d+)$/.test(rawHost)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  let parsed;
  try { parsed = new URL(text); } catch { return { ok: false, grund: "URL_UNGUELTIG" }; }
  if (parsed.protocol !== "https:") return { ok: false, grund: "NUR_HTTPS" };
  if (parsed.username || parsed.password || /^https:\/\/[^/?#]*@/i.test(text)) return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  if (parsed.search || parsed.hash || text.includes("?") || text.includes("#")) return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  if (alarmIstPrivatesZiel(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

const WEBHOOK_MAX_VERSUCHE = 3;
const WEBHOOK_WARTEZEITEN_MS = [250, 1000];
const WEBHOOK_RETRY_AFTER_MAX_MS = 5000;

const istRedirectFehler = (e) => {
  const msg = String((e && e.message) || "");
  const causeMsg = String((e && e.cause && e.cause.message) || "");
  return /redirect/i.test(msg) || /redirect/i.test(causeMsg);
};

/** Webhook-Sender: POST JSON, 10 s Zeitgrenze, begrenzte Wiederholung bei 429/5xx/Netzfehlern (nie bei 3xx/4xx/Redirect). */
export function webhookSender(url, {
  urlPruefen = alarmWebhookUrlPruefen,
  maxVersuche = WEBHOOK_MAX_VERSUCHE,
  wartezeitenMs = WEBHOOK_WARTEZEITEN_MS,
  warten = (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); t.unref?.(); }),
} = {}) {
  const pruef = typeof urlPruefen === "function" ? urlPruefen(url) : alarmWebhookUrlPruefen(url);
  const versucheMax = Number.isInteger(maxVersuche) ? Math.min(Math.max(1, maxVersuche), 5) : WEBHOOK_MAX_VERSUCHE;
  const pausen = Array.isArray(wartezeitenMs) && wartezeitenMs.length ? wartezeitenMs : WEBHOOK_WARTEZEITEN_MS;
  return async (nachricht) => {
    if (!pruef || !pruef.ok) {
      console.error(`Alarm: Webhook-URL abgewiesen (${(pruef && "grund" in pruef && pruef.grund) || "UNGUELTIG"})`);
      return { ok: false, versuche: 0, fehler: "url" };
    }
    const rumpf = JSON.stringify(nachricht);
    for (let versuch = 1; versuch <= versucheMax; versuch += 1) {
      let warteMs = 0;
      try {
        /* redirect: "error" (Review N2) — ein Alarm folgt keiner Umleitung zu
           einem anderen Ziel. */
        const r = await fetch(pruef.url, { method: "POST", headers: { "content-type": "application/json" },
          body: rumpf, redirect: "error", signal: AbortSignal.timeout(10000) });
        const retryAfter = (r.status === 429 || r.status === 503)
          ? (retryAfterSekunden(r.headers?.get?.("retry-after"), WEBHOOK_RETRY_AFTER_MAX_MS / 1000) ?? 0) * 1000
          : 0;
        try { await r.body?.cancel?.(); } catch { /* Best-Effort */ }
        if (r.ok) return { ok: true, versuche: versuch, status: r.status };
        console.error(`Alarm: Webhook antwortete ${r.status}`);
        const wiederholen = r.status === 429 || (r.status >= 500 && r.status <= 599);
        if (!wiederholen || versuch >= versucheMax) return { ok: false, versuche: versuch, status: r.status };
        warteMs = Math.max(Number(pausen[Math.min(versuch - 1, pausen.length - 1)]) || 0, retryAfter);
      } catch (e) {
        const name = (e && /** @type {any} */ (e).name) || "Fehler";
        console.error(`Alarm: Webhook nicht erreichbar (${name})`);
        if (istRedirectFehler(e) || versuch >= versucheMax) return { ok: false, versuche: versuch, fehler: name };
        warteMs = Math.max(0, Number(pausen[Math.min(versuch - 1, pausen.length - 1)]) || 0);
      }
      if (warteMs > 0) await warten(Math.min(warteMs, WEBHOOK_RETRY_AFTER_MAX_MS));
    }
    return { ok: false, versuche: versucheMax, fehler: "unbekannt" };
  };
}

/** Abstand, nach dem eine unbestätigte kritische Meldung erneut gesendet wird. */
export const ESKALATION_MS = 30 * 60 * 1000;

/**
 * Ein Takt nach der Prüfung: Ereignishistorie führen, Eskalationen und Tagesübersicht senden (Nr. 32/33,
 * lib/alarm-historie.mjs). Gesendet wird erst, nachdem der Stand geschrieben ist.
 */
export function historienTakt({ store, fuehren, senden, eskalationMs }) {
  return async (ergebnis, jetzt = Date.now()) => {
    const faellig = await historieAendern(store, (h) => {
      fuehren(h, ergebnis, jetzt);
      const aus = eskalationen(h, jetzt, { nachMs: eskalationMs });
      const u = tagesuebersicht(h, jetzt);
      return u ? [...aus, u] : aus;
    });
    for (const n of faellig) await senden(n);
  };
}

/**
 * Baut den gemeinsamen Alarmkanal-Sender (Webhook/Mail/Push) anhand der aktuellen Umgebung.
 * @param {{ store?: any, warnen?: boolean, kundenAdressen?: Iterable<unknown>, nurAndroidPush?: boolean }} [o]
 */
export function alarmSenderErstellen({ store = undefined, warnen = false, kundenAdressen = undefined, nurAndroidPush = undefined } = {}) {
  const a = alarmEinstellungen();
  const webhookCheck = a.webhook ? alarmWebhookUrlPruefen(a.webhook) : { ok: false, grund: "URL_LEER" };
  const kanalAn = webhookCheck.ok === true;
  if (warnen && a.webhook && !kanalAn) {
    const grund = "grund" in webhookCheck ? webhookCheck.grund : "UNGUELTIG";
    const hinweis = grund === "NUR_HTTPS"
      ? "muss mit https:// beginnen"
      : `ungültiges Ziel (${grund})`;
    console.error(`Alarm: CENTRIC_ALARM_WEBHOOK ${hinweis} — Kanal aus.`);
  }
  const s = store || getStore({ name: "centric", consistency: "strong" });
  const aktivAllowlist = alarmAllowlistAktiv(emailKonfig(process.env), process.env);
  return {
    einstellungen: a,
    kanalAn,
    senden: kanaeleSender({
      store: s,
      webhook: kanalAn && "url" in webhookCheck ? webhookSender(webhookCheck.url) : null,
      kundenAdressen: kundenAdressen ?? [],
      kundenAdressenLaden: kundenAdressen === undefined ? () => kundenAdressenAusStore(s) : null,
      nurAndroidPush: nurAndroidPush === undefined ? aktivAllowlist : nurAndroidPush,
    }),
  };
}

/**
 * Beobachter für ausgesetzte `ausfallNachfassen`-Warteaufträge (P0-C / ID 83):
 * bindet `{ ausgesetzt }` ohne personenbezogene Daten an `alarmGeber`.
 * @param {{ store?: any, senden?: (n: any) => Promise<void>, wiederholungMs?: number }} [o]
 */
export function ausfallAlarmBeobachter({ store = undefined, senden = undefined, wiederholungMs = undefined } = {}) {
  /** @type {ReturnType<typeof alarmGeber> | null} */
  let geber = null;
  return (ergebnis, jetzt = Date.now()) => {
    const ausgesetzt = Number(ergebnis && ergebnis.ausgesetzt) || 0;
    if (!geber) {
      if (ausgesetzt <= 0) return Promise.resolve(null);
      if (senden) {
        const wMs = typeof wiederholungMs === "number" ? wiederholungMs : alarmEinstellungen().wiederholungMs;
        geber = alarmGeber({ entprellungMs: 0, wiederholungMs: wMs, senden });
      } else {
        const k = alarmSenderErstellen({ store });
        geber = alarmGeber({
          entprellungMs: 0,
          wiederholungMs: typeof wiederholungMs === "number" ? wiederholungMs : k.einstellungen.wiederholungMs,
          senden: k.senden,
        });
      }
    }
    return geber.beobachten(
      ausgesetzt > 0
        ? { stufe: "warnung", pruefungen: { ausfallkette: { stufe: "warnung", ursachen: ["ausgesetzt"] } } }
        : { stufe: "ok", pruefungen: { ausfallkette: { stufe: "ok" } } },
      jetzt,
    );
  };
}

/**
 * Startet die regelmäßige Prüfung mit Alarm (server.mjs). Kanäle: lib/alarm-kanaele.mjs; ohne eingerichteten Kanal
 * bleiben Konsole (Historie) und Logzeile.
 */
export function ueberwachungStarten() {
  op09Uebernahme();
  const store = getStore({ name: "centric", consistency: "strong" });
  const { einstellungen: a, kanalAn, senden } = alarmSenderErstellen({ store, warnen: true });
  const geber = alarmGeber({ entprellungMs: a.entprellungMs, wiederholungMs: a.wiederholungMs, senden });
  const historie = historienTakt({ store, fuehren: historieFuehrer({ entprellungMs: a.entprellungMs }), senden, eskalationMs: ESKALATION_MS });
  let laeuft = false;
  let gestoppt = false;
  /** @type {Promise<void> | null} */
  let laufend = null;
  /** @type {Promise<void> | null} */
  let warnlauf = null;
  const takt = () => {
    if (laeuft || gestoppt) return laufend || Promise.resolve();
    laeuft = true;
    const p = (async () => {
      try {
        const e = await zustand({ frisch: true });
        if (gestoppt) return;
        /* Die Historie darf den Alarm nicht aufhalten — auch dann nicht, wenn die Ablage gerade nicht schreibt. */
        await geber.beobachten(e);
        if (gestoppt) return;
        /* Offene, unbestätigte BE-24-Warnungen im Ereignissatz aktiv halten, damit
           historieFuehrer sie nicht nach entprellungMs schließt und die 30-Minuten-Eskalation greift. */
        let eHistorie = e;
        const hStand = await historieLesen(store).catch(() => null);
        const offenPilot = hStand && Array.isArray(hStand.ereignisse)
          ? hStand.ereignisse.filter((ev) => ev && !ev.ende && !ev.quittiert
            && typeof ev.kennung === "string" && ev.kennung.startsWith("ki-pilotbudget:"))
          : [];
        if (offenPilot.length) {
          const ursachen = offenPilot.map((ev) => ev.kennung.slice("ki-pilotbudget:".length)).filter(Boolean);
          const stufe = offenPilot.some((ev) => ev.stufe === "kritisch") ? "kritisch" : "warnung";
          eHistorie = {
            ...e,
            pruefungen: {
              ...(e.pruefungen || {}),
              "ki-pilotbudget": { stufe, ursachen },
            },
          };
        }
        await historie(eHistorie);
        if (!gestoppt && !warnlauf) {
          warnlauf = import("../funktionen/ki-kosten.mjs")
            .then(({ pilotWarnTakt }) => pilotWarnTakt(store, () => gestoppt))
            .catch(() => { console.error("[BE24] Übernahme der Budgetwarnungen zurückgestellt."); })
            .finally(() => { warnlauf = null; });
        }
      } catch (e) { console.error("Zustandsprüfung fehlgeschlagen:", e && /** @type {any} */ (e).message || e); }
      finally {
        laeuft = false;
        if (laufend === p) laufend = null;
      }
    })();
    laufend = p;
    return p;
  };
  const t = setInterval(takt, a.taktMs);
  t.unref();
  console.log(`Überwachung: Prüfung alle ${a.taktMs / 1000} s, Alarmkanal ${kanalAn ? "Webhook" : "aus"}`);
  return async () => {
    gestoppt = true;
    clearInterval(t);
    await Promise.all([laufend, warnlauf]);
  };
}
