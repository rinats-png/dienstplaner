/* ==========================================================================
   SPEICHERSCHICHT
   Ersetzt window.storage durch den Server. Die Anwendung merkt davon nichts —
   sie ruft weiterhin get und set auf.

   Drei Dinge kommen hinzu, die es lokal nicht gab:
     Anmeldung      — ein Zugangscode je Betrieb
     Konfliktschutz — wer gegen einen veralteten Stand schreibt, wird gestoppt
     Verzögertes Schreiben — nicht jeder Tastendruck geht ins Netz
   ========================================================================== */

/* Zwei Speicherorte mit unterschiedlicher Lebensdauer:

   sessionStorage hält den Zugang nur, solange der Reiter offen ist. Wer die
   Anwendung schließt und neu öffnet, landet wieder bei der Anmeldung — so
   ist es an einem geteilten Rechner im Betrieb richtig.

   localStorage überdauert das Schließen. Das gilt nur, wenn jemand
   ausdrücklich „Zugang merken" gewählt hat — auf dem eigenen Telefon
   sinnvoll, am Stationsrechner nicht. */
import * as PUF from "./stempelpuffer.js";
import { ANMELDEWEG_SCHLUESSEL } from "./lib/konto-api.js";
import { brGeltungServerSetzen } from "./lib/br-geltung.js";
import { zeitPlausibilitaetSetzen, zeitPlausibilitaetAbgemeldet, zeitHinweiseZuruecksetzen, kontaktMerken, kontaktHinweise } from "./lib/zeit-hinweise.js";
import { mitEinmaligerAngabe } from "./module/ausnahmeweg.js";
import { teilwegStart } from "./app/teilkonflikt.js";
import { schichtmodellPflegeSetzen } from "./lib/schichtmodell-schalter.js";
import { auswertungSchalterSetzen } from "./lib/auswertung-schalter.js";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { lohnSchalterSetzen } from "./lib/lohn-schalter.js";
import { RUHEZEIT_UNGUELTIG_CODE, REGEL_SPERRE_CODE, eintragFestFehler, MODUL_WIRKT_NICHT_CODE } from "./regelwerk.js";
import { schichtmodellWirkungSetzen, schichtmodellStichtagSetzen, stichtagGueltig, schichtfolgeServerSetzen, schichtfolgeServerAktiv } from "../server/lib/fachpruefung.mjs";
import { sollServerSetzen } from "../server/lib/monatssoll.mjs";
import { heute as heuteBerlin } from "../server/lib/engine/zeit.mjs";
import { teilSpeichern, teilEntscheiden, sicherungInhalt, sitzungsAbdruck, ruhig as teilRuhig, vollAbgleichen, bestandMitBetrieb } from "./app/teilweg-steuerung.js";
import { mandantAus } from "./app/teilkonflikt.js";
import { vollUeberFenster } from "./app/lesefenster.js";
import { istNachtragAbsage, nachtragLage, nachtragGruende, NACHTRAG_ZELLEN_MAX } from "./lib/plan-nachtrag.js";
import { satzBei503, satzDerZugangsabsage, grundUndHinweis, LAST_CODES, MONAT_ABGESCHLOSSEN_CODE } from "./lib/fehlertext.js";

const SCHLUESSEL = "centric:token";
const GEMERKT = "centric:gemerkt";
const WARTE = 1200;          // Millisekunden, bis nach der letzten Änderung geschrieben wird

let token = null;
let etag = null;
/* Der Stand, den die Oberfläche zuletzt gelesen oder gespeichert hat: Das Konfliktfenster unterscheidet damit eigene
   Änderungen von denen anderer (app/uebernahme.js). Nur Anzeige, nie Grundlage eines Schreibens. */
let gelesen = null, gelesenNeu = null;
export const gelesenerStand = () => gelesen;
/** Review 13.12. (B): ETag des zuletzt gelesenen, noch nicht übernommenen Stands (undefined = keiner). */
let gelesenerEtag = undefined;
let offen = null;            // ausstehender Schreibvorgang
let uhr = null;
let unterwegs = 0;           // Zahl der abgeschickten PUTs, deren Antwort aussteht (beim Schließen kann es mehr als einer sein)
/* N14-REST: Mit keepalive nimmt der Browser zusammen höchstens 64 KiB an — ein größerer Rumpf wird sofort abgelehnt
   (TypeError, nichts geht hinaus): Ein bloßer Reiterwechsel meldete dann „Keine Verbindung" und speicherte nicht.
   Größere Rümpfe gehen deshalb ohne keepalive hinaus (beim echten Schließen fragt beforeunload nach). */
export const KEEPALIVE_MAX = 60 * 1024;
/** Fünfter Review B-2: Ein PUT, der nicht antwortet, bricht nach dieser Zeit ab (Fehlerart „netz“, Wiederholen möglich). */
export const SCHREIBEN_ZEITGRENZE = 45000;

/* WP-48.5 Teil 2: Teilspeicherung (docs/acc45/WP48-TEILSPEICHERUNG.md 2.4, 7.6). Nur wenn das GET die Fähigkeit
   `teile` meldet (Schalter CENTRIC_TEILSPEICHERUNG an); sonst bleiben teil und teilRoh null, und alles läuft wie
   bisher über den Voll-PUT. teilRoh ist die zuletzt übernommene GET-Antwort; der Zustand entsteht daraus beim ersten
   Speichern (dann ist der Betrieb der Sitzung bekannt). */
let teil = null;
/** Nach einem Rückfall auf den Voll-PUT: Basis (zuletzt gesendeter Betrieb), Epoche, Rolle und Anmeldung für den Abgleich vor dem nächsten Voll-PUT
    (vollAbgleichen). null = nicht nach einem Rückfall; gilt nur für die Anmeldung, in der es entstand. */
let nachRueckfall = null;
let teilRoh = null;
let teilLaeuft = false;
/** Nach der Sicherung als Datei bis zum Neuladen: nichts mehr senden (teilwegVerwerfen). */
let neuLadenSperre = false;
/** Review #348 H1: nach einem 409 des Voll-PUT (Sitzung mit Teilweg) kein Voll-PUT, bis neu gelesen ist. */
let vollSperre = false;
/** War der Teilweg in dieser Sitzung aktiv? Dann bietet das Konfliktfenster des Voll-PUT kein blindes Übernehmen an. */
let teilGenutzt = false;
/** Konfliktsperre (Folgepaket #365, ohne Teilweg): nach einem 409 „Gleichzeitig bearbeitet" bis zur Entscheidung
    (konfliktLoesen) { etag, daten } der Absage — solange geht kein Voll-PUT hinaus. Sonst null. */
let konfliktSperre = null;
/** Rückrufe des letzten Auftrags auf dem Teilweg (Senden nach einer Entscheidung im Konfliktfenster). */
let teilAuftrag = null;
/** Der jüngste lokale Stand, der zum Speichern übergeben wurde. */
let letzterBestand = null;
/** Steht auf dem Teilweg etwas aus, das nicht von selbst hinausgeht (Frage offen, unklar, „neu laden")? */
const teilOffen = () => !!teil && !teilRuhig(teil);

/** Wartet ein Schreibvorgang oder ist einer unterwegs? Dann ist der lokale
    Stand nicht der gespeicherte. */
export const schreibenAusstehend = () => !!offen || unterwegs > 0 || teilOffen() || !!konfliktSperre;
/* W3 (M-UI-1): ein Beobachter jedes gelungenen Speicherns (zusätzlich zu onGespeichert des Auftrags), mit dem gesendeten
   Bestand. Genau einer; ein neuer ersetzt den alten (src/app/modulstand.js). Fehler des Beobachters ändern nichts am Speichern. */
let gespeichertBeobachter = null;
/** @param {null | ((bestand: any) => void)} fn */
export function beiGespeichert(fn) { gespeichertBeobachter = typeof fn === "function" ? fn : null; }
const gespeichertMelden = (b) => { bestaetigt(b); if (gespeichertBeobachter) { try { gespeichertBeobachter(b); } catch { /* egal */ } } };

/* Auf die Bestätigung einer einzelnen Eingabe warten (Antrag): `erkennt` sagt, ob ein Bestand sie enthält. */
const erwartet = new Set();
/**
 * @param {(bestand: any) => boolean} erkennt
 * @param {() => void} gespeichert  einmal, sobald der Server einen Bestand mit der Eingabe angenommen hat (auch später)
 * @param {() => void} offenGeblieben  nach jedem Sendeversuch mit der Eingabe, der nicht gespeichert hat
 */
export function bestaetigungErwarten(erkennt, gespeichert, offenGeblieben) { erwartet.add({ erkennt, gespeichert, offenGeblieben }); }
const betroffen = (b) => [...erwartet].filter((w) => { try { return !!w.erkennt(b); } catch { return false; } });
function bestaetigt(b) { for (const w of betroffen(b)) { erwartet.delete(w); try { w.gespeichert(); } catch { /* Anzeige */ } } }
function unbestaetigt(b) { for (const w of betroffen(b)) { try { w.offenGeblieben(); } catch { /* Anzeige */ } } }
/* W188 X1: Der Server hat beim Speichern Plandaten jenseits der Plandatenfrist nicht übernommen (200 mit `fristVerworfen` und
   `hinweis`). Genau ein Beobachter (src/app/modulstand.js): Meldung zeigen und den gespeicherten Stand nachladen. */
let speicherhinweisBeobachter = null;
/** @param {null | ((h: { fristVerworfen: number, hinweis: string, saetze?: string[] }) => void)} fn */
export function beiSpeicherhinweis(fn) { speicherhinweisBeobachter = typeof fn === "function" ? fn : null; }
/** @param {any} daten Antwortrumpf eines gelungenen Speicherns */
const speicherhinweisMelden = (daten, saetze) => {
  const n = daten && typeof daten.fristVerworfen === "number" && daten.fristVerworfen > 0 ? daten.fristVerworfen : 0;
  /* E-K1: Sätze zu Anträgen, bei denen der Stand des Servers gilt (die eigene Änderung daran wurde nicht gespeichert). */
  const liste = Array.isArray(saetze) ? saetze.filter((x) => typeof x === "string" && x) : [];
  if ((!n && !liste.length) || !speicherhinweisBeobachter) return;
  try { speicherhinweisBeobachter({ fristVerworfen: n, hinweis: n && typeof daten.hinweis === "string" ? daten.hinweis : "", ...(liste.length ? { saetze: liste } : {}) }); } catch { /* Anzeige */ }
};
let name = null;
let zugang = null;         // Rolle, Person und Betrieb aus dem Zugangscode

try {
  /* Erst die Sitzung dieses Reiters, dann der gemerkte Zugang. */
  token = sessionStorage.getItem(SCHLUESSEL);
  if (!token && localStorage.getItem(GEMERKT) === "ja")
    token = localStorage.getItem(SCHLUESSEL);
} catch { /* privater Modus */ }
/* Keine Sitzung, aber noch ein Offline-Bestand im Speicher des Dienstarbeiters
   (Reiter geschlossen statt abgemeldet, etwa am Stationsrechner): Er gehört
   niemandem mehr und wird sofort geräumt (SI-07, interne Prüfung 2026-11).
   Die Funktion fängt jeden Fehler selbst ab. */
if (!token) offlineCacheLeeren();

const kopf = () => ({ "content-type": "application/json",
  ...(token ? { authorization: `Bearer ${token}` } : {}) });

/** Aktuelles Sitzungsmerkmal (Speicherpuffer oder Web Storage; ohne direkten Speicherzugriff in Ansichten/Karten). */
export function sitzungsToken() {
  if (token) return token;
  try {
    const t = sessionStorage.getItem(SCHLUESSEL);
    if (t) return t;
    if (localStorage.getItem(GEMERKT) === "ja") return localStorage.getItem(SCHLUESSEL);
  } catch { /* privater Modus */ }
  return null;
}

/** JSON-Anfragekopf inkl. Bearer-Token, falls vorhanden. */
export function sitzungsKopf(extra = null) {
  const t = sitzungsToken();
  return {
    "content-type": "application/json",
    ...(t ? { authorization: `Bearer ${t}` } : {}),
    ...(extra || {}),
  };
}

/* Befund B-L4 (lokale E2E-Abnahme 2026-11-19): Bei 401 räumte ruf() das Merkmal (abmelden(true)), sagte der Oberfläche
   aber nichts — nach dem Neuladen blieb die Seite auf dem Ladegerüst stehen. Jetzt erfahren angemeldete Hörer
   (src/app/sitzungsende.js) vom Ende der Sitzung; nur wenn bis dahin ein Merkmal galt, damit kein Kreislauf entsteht. */
const sitzungsendeHoerer = new Set();
/** @param {() => void} fn @returns {() => void} hebt das Anmelden des Hörers wieder auf */
export function beiSitzungsende(fn) {
  sitzungsendeHoerer.add(fn);
  return () => { sitzungsendeHoerer.delete(fn); };
}
/* Befund B-L4c (lokale E2E-Abnahme 2026-11-19): abmelden(true) räumt auch den ETag. Endete die Sitzung bei offener Seite
   mit ungesendeter Eingabe, ging „Anmelden und senden" (nochmalSchreiben) ohne Versionsangabe hinaus; der Server
   antwortete 409 „ohne Versionsangabe nicht überschreibbar", das Konfliktfenster erschien, obwohl niemand sonst schrieb.
   Jetzt merkt sich NUR der Sitzungsende-Pfad den ETag zusammen mit dem Inhaber der Sitzung (Prüfsumme aus Raum, Betrieb
   und Person, vom Server beim Lesen gemeldet). Der Merker wirkt erst, wenn nach einer neuen Anmeldung ein frisches GET
   (kein Speicher des Dienstarbeiters) denselben Inhaber meldet: dann geht der Auftrag MIT dem alten ETag hinaus — der
   Server entscheidet (passt → gespeichert, veraltet → gewöhnlicher 409 mit Abgleich). Meldet er einen anderen Inhaber
   (andere Person, anderer Betrieb, anderer Datenraum), wird ALLES der vorherigen Sitzung verworfen (ETag, Eingabe,
   Konfliktsperre) und nichts gesendet. Bis dahin geht nichts der vorherigen Sitzung hinaus. Absichtliches Abmelden
   (abmelden) löscht den Merker. Am Räumen von abmelden(true) selbst ändert sich nichts.
   Review #381 (1): Die Prüfung gilt nur für das Merkmal, mit dem das GET hinausging (`fuer`). Wechselt die Anmeldung
   währenddessen oder bis zum PUT, geht nichts hinaus; die nächste Anmeldung wird neu geprüft. Der Merker fällt erst,
   wenn ein PUT mit dem geprüften Merkmal beantwortet ist.
   Bewusste Grenze (Review #381 (4)): Der Inhaber ist die Prüfsumme aus Raum, Betrieb und Person, ohne Rolle und
   Einheit — dieselbe Person mit anderer Rolle gilt als gleich (die Rechte prüft ohnehin der Server). Sitzungen ohne
   Person (Betreiber, Kunde) melden keinen Inhaber: dann kein Merker, es bleibt beim bisherigen Verhalten (fail-safe). */
/** @type {{ etag: any, inhaber: string, fuer: string|null } | null} */
let vorSitzungsende = null;
/** Hat die Prüfung nach einer neuen Anmeldung die Eingaben einer anderen Sitzung verworfen? (für nochmalSchreiben) */
let vorgaengerVerworfen = false;
/** Delta-Review #381 (10): Nach dem Verwerfen bis zum Neuladen keine neuen Aufträge (die Anzeige zeigt noch den Stand
    der vorherigen Sitzung). Nur das Neuladen hebt sie auf (neue Modulinstanz). */
let fremdSperre = false;

/** @param {string|null} gesendet  das Merkmal, mit dem die abgewiesene Anfrage hinausging */
function sitzungEndet(gesendet) {
  /* Review #378 A1: Eine verspätete 401 einer Anfrage mit einem älteren Merkmal (inzwischen neu angemeldet) räumt das
     neue Merkmal nicht. Ohne Merkmal (gesendet null) bleibt es beim bisherigen Räumen, gemeldet wird dann nichts. */
  if (gesendet !== token) return;
  /* B-L4c: Ein noch ungeprüfter Merker bleibt (auch über eine weitere 401 hinweg, etwa wenn die neue Sitzung vor der
     Prüfung endet); sonst ETag und Inhaber dieser Sitzung — nur mit bekanntem Inhaber. */
  const merker = vorSitzungsende
    || (gesendet && zugang && typeof zugang.inhaber === "string" && zugang.inhaber ? { etag, inhaber: zugang.inhaber, fuer: null } : null);
  abmelden(true);
  vorSitzungsende = merker;
  if (!gesendet) return;
  for (const fn of [...sitzungsendeHoerer]) { try { fn(); } catch { /* ein Hörer hält die anderen nicht auf */ } }
}

/** Kennzeichen beim Schreiben: Die Oberfläche rechnet mit dem Dienst des Servers (Teilrollen, IMP-6). Ohne: keiner. */
const schichtfolgeKopf = () => (schichtfolgeServerAktiv() ? { "x-centric-schichtfolge": "server" } : {});

/* WP-40: Den Rumpf auch einer Absage lesen. Ungelesen hält der Browser die Anfrage offen (dunkle Schalter antworten
   403/404), die Seite kommt nie zur Ruhe. */
const rumpfVerwerfen = (a) => a.text?.().catch(() => {});

export function slaRuf(query, daten = null) {
  return ruf("sla-wartung?" + new URLSearchParams(query), daten
    ? { method: "POST", body: JSON.stringify(daten), faktorBleibtOffen: true }
    : { cache: "no-store" });
}

async function ruf(pfad, opt = {}) {
  const { faktorBleibtOffen = false, ...fetchOpt } = opt;
  const gesendet = token;
  if (fetchOpt.keepalive && typeof fetchOpt.body === "string" && new TextEncoder().encode(fetchOpt.body).length > KEEPALIVE_MAX)
    fetchOpt.keepalive = false;
  const a = await fetch(`/api/${pfad}`, { ...fetchOpt, headers: { ...kopf(), ...(fetchOpt.headers || {}) } });
  kontaktMerken(a);
  let d = null;
  try { d = await a.json(); } catch { /* leere Antwort */ }
  if (a.status === 401 && !(faktorBleibtOffen && d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch"))) {
    sitzungEndet(gesendet); throw new Error("nicht-angemeldet");
  }
  /* Der Dienstarbeiter kennzeichnet eine Antwort, die aus seinem Speicher
     kommt. Ohne dieses Kennzeichen sähe ein drei Tage alter Plan aus wie
     der aktuelle — und das wäre schlimmer als gar keiner. */
  const ausSpeicher = a.headers.get("x-centric-offline") === "ja";
  return { status: a.status, daten: d, ausSpeicher,
    geholt: a.headers.get("x-centric-geholt") || null, retryAfter: a.headers.get("retry-after") };
}

/* Lesezugriffe begrenzt (Server: 503 LESEN_BELEGT mit Retry-After): Das Lesen des Bestands wird höchstens
   LESEN_WIEDERHOLUNGEN-mal nach der verlangten Wartezeit (höchstens 15 s, 0–20 % Streuung) wiederholt; danach gilt der
   bisherige Fehlerweg (Ladefehler mit „Neu laden“). Keine Abmeldung, nichts wird verworfen.
   Löschbuch (B5, Schalter CENTRIC_LOESCHBUCH am Server): Hat der Server eben erst Löschungen auf den Raum angewandt, antwortet
   die Anfrage einmal mit 503 `LOESCHBUCH` und Retry-After 2; der zweite Versuch gelingt. Genau diese kurze Wartezeit
   (höchstens LOESCHBUCH_KURZ_S) wird höchstens LOESCHBUCH_WIEDERHOLUNGEN-mal wiederholt. Ist der Raum gesperrt (Retry-After
   300, Buch nicht prüfbar, Raum gelöscht), wird NICHT wiederholt: sofort der bisherige Fehlerweg mit dem Satz des Servers —
   Wiederholen hebt eine Sperre nie auf und belastete den Server nur. */
export const LESEN_WIEDERHOLUNGEN = 3;
export const LOESCHBUCH_WIEDERHOLUNGEN = 2;
export const LOESCHBUCH_KURZ_S = 15;
export async function lesenMitWiederholung(holen, { warten = (ms) => new Promise((r) => setTimeout(r, ms)), zufall = Math.random } = {}) {
  let belegt = 0, loeschbuch = 0;
  for (;;) {
    const r = await holen();
    if (!r || r.status !== 503 || !r.daten) return r;
    const s = Number(r.retryAfter);
    const z = Math.min(1, Math.max(0, Number(zufall()) || 0));
    if (r.daten.code === "LESEN_BELEGT") {
      if (belegt++ >= LESEN_WIEDERHOLUNGEN) return r;
      await warten(Math.round(Math.min(15, Math.max(1, Number.isFinite(s) && s > 0 ? s : 3)) * 1000 * (1 + 0.2 * z)));
    } else if (r.daten.code === "LOESCHBUCH") {
      if (!(Number.isFinite(s) && s > 0 && s <= LOESCHBUCH_KURZ_S) || loeschbuch++ >= LOESCHBUCH_WIEDERHOLUNGEN) return r;
      await warten(Math.round(Math.max(1, s) * 1000 * (1 + 0.2 * z)));
    } else return r;
  }
}

/* ------------------------------ Anmeldung -------------------------------- */
export const angemeldet = () => !!token;
export const betriebsname = () => name;
export const zugangsdaten = () => zugang;

/** Legt den Zugang ab — je nach Wunsch nur für diesen Reiter oder dauerhaft. */
function tokenAblegen(t, merken) {
  try {
    sessionStorage.setItem(SCHLUESSEL, t);
    sessionStorage.removeItem(ANMELDEWEG_SCHLUESSEL);   // Code oder Demo; der Kontoweg setzt ihn wieder
    if (merken) { localStorage.setItem(SCHLUESSEL, t); localStorage.setItem(GEMERKT, "ja"); }
    else { localStorage.removeItem(SCHLUESSEL); localStorage.removeItem(GEMERKT); }
  } catch { /* privater Modus — dann gilt nur der laufende Reiter */ }
}

export const wirdGemerkt = () => {
  try { return localStorage.getItem(GEMERKT) === "ja"; } catch { return false; }
};

/* SI-P4: Leitung, Planung und Kunde dürfen „Zugang merken“ nur mit aktivem zweiten Faktor, der Betreiber nie.
   Entscheidend ist die Angabe des Servers (`merkenErlaubt`); fehlt sie, wird nicht gemerkt (fail-closed).
   Ein schon gemerkter Zugang, für den sie nicht (mehr) gilt, wird beim Laden aus dem dauerhaften Speicher
   genommen — die Sitzung dieses Reiters bleibt. */
export const ROLLEN_OHNE_MERKEN = Object.freeze(["betreiber", "leitung", "planer", "subplaner", "kunde"]);
/** @param {any} antwort  Antwort von /api/anmelden oder /api/bestand */
export const merkenErlaubtLaut = (antwort) => !!antwort && antwort.merkenErlaubt === true;
function gemerktZuruecknehmen() {
  try { localStorage.removeItem(SCHLUESSEL); localStorage.removeItem(GEMERKT); } catch { /* egal */ }
}

/* Folgepaket #381 (3): Anmeldung im selben Reiter, ohne dass vorher ein Sitzungsende gemerkt wurde (direkte Anmeldung
   über eine noch gültige Sitzung) oder ohne bekannten Inhaber (Sitzungen ohne Person, z. B. Betreiber, Kunde). Liegt
   noch etwas der bisherigen Anmeldung aus (Auftrag, Konfliktfrage, Teilweg-Zustand mit unklaren Schlüsseln, gelesene
   Teilweg-Basis), darf es nicht ungeprüft unter dem neuen Merkmal wirken:
   - Inhaber bekannt: wie nach einem Sitzungsende ein Merker — vor dem nächsten Senden prüft ein frisches GET den Inhaber
     (gleich: Teilweg-Zustand und ETag bleiben; anders: alles verworfen, B-L4c).
   - Inhaber unbekannt: Teilweg-Zustand und Basis zurücksetzen und den ETag räumen (wie abmelden) — nichts Ausstehendes
     geht mit Versionsangabe der bisherigen Anmeldung hinaus; der Server antwortet dann 409 ohne Versionsangabe.
   Ein schon gemerktes Sitzungsende (vorSitzungsende) wird ohnehin vor dem Senden geprüft. Synchron vor dem Setzen des
   neuen Merkmals aufrufen. */
function anmeldungWechselt() {
  if (vorSitzungsende) return;
  /* Review #382 A1: auch ein laufender Schreibvorgang (Voll-PUT oder Teilweg) gehört zur bisherigen Anmeldung. */
  if (!(offen || gescheitert || konfliktSperre || teil || teilRoh || unterwegs > 0 || teilLaeuft || laufend)) return;
  if (zugang && typeof zugang.inhaber === "string" && zugang.inhaber) {
    vorSitzungsende = { etag, inhaber: zugang.inhaber, fuer: null };
    return;
  }
  teil = null; teilRoh = null; teilAuftrag = null;
  etag = null; gelesenerEtag = undefined; gelesen = gelesenNeu = null;
  /* Review #382 A2: Die offene Konfliktfrage bleibt (nichts geht ohne Entscheidung hinaus), aber weder ihr ETag (ETags
     sind Zähler, derselbe Stand in einem anderen Raum ist möglich) noch die Absage mit dem Stand der bisherigen
     Anmeldung wirken weiter. Nach der Entscheidung geht der Auftrag ohne Versionsangabe hinaus (Server: 409). */
  if (konfliktSperre) konfliktSperre = { etag: null, daten: null };
}

/* Weg ins Konto (Einladung, Code, Demo): immer eine verständliche Meldung — auch ohne Netz, bei einer Antwort ohne JSON
   (Proxy, Neustart) und bei 429 (mit der Wartezeit). `offen`: Text, wenn keine verwertbare Antwort ankam. */
const KEIN_NETZ = "Keine Verbindung zum Server. Bitte prüfe die Verbindung und versuche es erneut.";
async function zugangAntwort(anfrage, vorgabe, offen = KEIN_NETZ) {
  const fehler = (text, status) => Object.assign(new Error(text), { status });
  let a;
  try { a = await anfrage; } catch { throw fehler(offen, 0); }
  let d = null;
  try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
  if (a.ok && d) return d;
  if (a.status === 429)
    throw fehler(`Zu viele Versuche. ${(d && d.text) || "Bitte warte einen Moment und versuche es erneut."}`, 429);
  if (!d && (a.ok || a.status >= 500)) throw fehler(offen, a.status);
  /* Stabilisierung 15.12.: Bei 403 (Zugang ruht, zurückgezogen), 409 und 503 (Sperre, Last) gehört der Hinweis des Servers
     („Bitte wende dich an die Organisationsleitung.“) dazu — vorher ging er verloren. */
  const satz = satzDerZugangsabsage(a.status, d);
  const f = fehler(satz || vorgabe, a.status);
  /* 503 mit Satz des Servers: Der Server hat geantwortet und nennt den Grund — kein unklarer Ausgang (die Einladung wird dabei nicht
     verbraucht, ausgenommen NEU_EINLADEN, das der Satz selbst sagt). */
  if (a.status === 503 && satz) /** @type {any} */ (f).erklaert503 = true;
  /* WP-32b: Betreibercode mit zweitem Faktor — die Maske fragt dann nach dem Code. */
  if (d && d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
  throw f;
}

export async function anmelden(zugangscode, merken, zweifaktor) {
  const d = await zugangAntwort(fetch("/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(zweifaktor ? { zugangscode, zweifaktor } : { zugangscode }) }), "Anmeldung fehlgeschlagen.");
  await offlineCacheLeeren();   // Rollenwechsel: nichts von der vorherigen Person bleibt liegen (WP-37)
  anmeldungWechselt();
  token = d.token; name = d.name;
  zugang = { rolle: d.rolle, person: d.person, betrieb: d.betrieb, name: d.name, hinweis: d.hinweis, demo: d.demo === true };
  tokenAblegen(token, merken && merkenErlaubtLaut(d));
  return d;
}

/**
 * Anmeldung per Zugangscode nach dem Sitzungsende mit Rückfrage vor dem Verwerfen ungespeicherter Änderungen:
 * Wie kontoSitzungUebernehmen prüft ein frisches GET /api/bestand zuerst den Inhaber der neuen Sitzung.
 * Bei anderem Inhaber wird `bestaetigeWechsel()` abgefragt; ohne Bestätigung wird die neue Sitzung beendet und
 * nichts der vorherigen Sitzung verworfen oder gesendet.
 * @param {string} zugangscode
 * @param {boolean} merken
 * @param {string|undefined} zweifaktor
 * @param {() => (boolean|Promise<boolean>)} [bestaetigeWechsel]
 * @returns {Promise<"ok"|"fremd"|"abgebrochen"|"unklar">}
 */
export async function codeSitzungUebernehmen(zugangscode, merken, zweifaktor, bestaetigeWechsel) {
  const d = await zugangAntwort(fetch("/api/anmelden", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(zweifaktor ? { zugangscode, zweifaktor } : { zugangscode }) }), "Anmeldung fehlgeschlagen.");
  const vor = vorSitzungsende;
  if (!vor) {
    await offlineCacheLeeren();
    anmeldungWechselt();
    token = d.token; name = d.name;
    zugang = { rolle: d.rolle, person: d.person, betrieb: d.betrieb, name: d.name, hinweis: d.hinweis, demo: d.demo === true };
    tokenAblegen(token, merken && merkenErlaubtLaut(d));
    return "ok";
  }
  const kopfNeu = { "content-type": "application/json", authorization: `Bearer ${d.token}` };
  const beenden = () => fetch("/api/abmelden", { method: "POST", headers: kopfNeu, body: "{}" }).then(rumpfVerwerfen, () => {});
  let daten = null;
  try {
    const a = await fetch("/api/bestand", { headers: kopfNeu });
    if (a.status === 200 && a.headers.get("x-centric-offline") !== "ja") daten = await a.json();
    else await rumpfVerwerfen(a);
  } catch { /* unten */ }
  if (!vor || vorSitzungsende !== vor || !daten || typeof daten.inhaber !== "string" || !daten.inhaber) {
    await beenden();
    return "unklar";
  }
  const uebernehmen = () => {
    token = d.token; name = daten.name ?? d.name;
    zugang = { rolle: daten.rolle ?? d.rolle, person: daten.person ?? d.person, betrieb: daten.betrieb ?? d.betrieb,
      name: daten.name ?? d.name, hinweis: d.hinweis, demo: daten.demo === true,
      schreiben: daten.schreiben || "voll", inhaber: daten.inhaber };
    tokenAblegen(token, merken && merkenErlaubtLaut(d));
  };
  if (daten.inhaber === vor.inhaber) {
    await offlineCacheLeeren();
    if (vorSitzungsende !== vor) { await beenden(); return "unklar"; }
    uebernehmen();
    return "ok";
  }
  const wechseln = typeof bestaetigeWechsel === "function" ? await bestaetigeWechsel() : false;
  if (vorSitzungsende !== vor) { await beenden(); return "unklar"; }
  if (!wechseln) {
    await beenden();
    return "abgebrochen";
  }
  await offlineCacheLeeren();
  vorSitzungsende = null;
  vorgaengerVerwerfen();
  uebernehmen();
  return "fremd";
}

/**
 * N14-REST: Nach dem Sitzungsende die Arbeitssitzung eines Kontos (/api/account/betrieb) übernehmen — nur wenn ein
 * frisches GET mit ihr denselben Inhaber (Raum, Betrieb, Person) meldet wie die beendete Sitzung. Sonst wird die neue
 * Sitzung gleich wieder beendet, nichts gesendet und nichts verworfen. Danach gilt der Weg wie nach der Code-Anmeldung
 * (sitzungsendeKlaeren, nochmalSchreiben).
 * @param {string} merkmal
 * @returns {Promise<"ok"|"fremd"|"unklar">}
 */
export async function kontoSitzungUebernehmen(merkmal) {
  const vor = vorSitzungsende;
  const kopfNeu = { "content-type": "application/json", authorization: `Bearer ${merkmal}` };
  const beenden = () => fetch("/api/abmelden", { method: "POST", headers: kopfNeu, body: "{}" }).then(rumpfVerwerfen, () => {});
  let daten = null;
  try {
    const a = await fetch("/api/bestand", { headers: kopfNeu });
    if (a.status === 200 && a.headers.get("x-centric-offline") !== "ja") daten = await a.json();
    else await rumpfVerwerfen(a);
  } catch { /* unten */ }
  if (!vor || vorSitzungsende !== vor || !daten || typeof daten.inhaber !== "string" || !daten.inhaber) { await beenden(); return "unklar"; }
  if (daten.inhaber !== vor.inhaber) { await beenden(); return "fremd"; }
  await offlineCacheLeeren();
  token = merkmal; name = daten.name;
  zugang = { rolle: daten.rolle, person: daten.person, betrieb: daten.betrieb, name: daten.name, demo: daten.demo === true,
    schreiben: daten.schreiben || "voll", inhaber: daten.inhaber };
  tokenAblegen(token, false);
  try { sessionStorage.setItem(ANMELDEWEG_SCHLUESSEL, "konto"); } catch { /* privater Modus */ }
  return "ok";
}

/** Wie `demos`, aber für die Betreiberansicht: ein Ladefehler ist keine leere Liste; nie aus dem Browser-Cache (nach Zurückziehen sofort aktuell). */
export async function demosStreng() {
  let d = null;
  try { const a = await fetch("/api/demos", { cache: "no-store" }); if (a.ok) d = await a.json(); else await rumpfVerwerfen(a); } catch { /* unten */ }
  if (!Array.isArray(d?.demos)) throw new Error("Die Demozugänge ließen sich nicht laden.");
  return d.demos;
}

let demosBremse = null;
/** Zuletzt gemeldete Ratenbegrenzung beim Abruf der Demoliste (HTTP 429 + Retry-After), sonst null. */
export const demosWartezeit = () => demosBremse;

/** Verständlicher Wartezeit-Hinweis, wenn GET /api/demos unter geteilter IP in HTTP 429 läuft (W15 P2-1). */
export function demosWarteHinweis(sekunden, serverText = "") {
  const s = Number.isFinite(Number(sekunden)) && Number(sekunden) > 0 ? Math.ceil(Number(sekunden)) : 60;
  const dauer = s > 60 ? `${Math.ceil(s / 60)} Minuten (${s} Sekunden)` : `${s} ${s === 1 ? "Sekunde" : "Sekunden"}`;
  const nachsatz = typeof serverText === "string" && serverText.trim()
    ? serverText.trim()
    : `Bitte in ${dauer} erneut versuchen.`;
  return `Die Beispielbetriebe sind wegen vieler gleichzeitiger Abrufe kurzzeitig pausiert (Wartezeit: ${dauer}). ${nachsatz} Mit Zugangscode kannst du dich direkt anmelden.`;
}

/** Liste der Demozugänge — ohne Anmeldung abrufbar. Bei HTTP 429 rückwärtskompatibel leeres Array mit { status: 429, retryAfter, text, hinweis }. */
export async function demos() {
  demosBremse = null;
  try {
    const a = await fetch("/api/demos");
    if (a.status === 429) {
      let d = null;
      try { d = await a.json(); } catch { await rumpfVerwerfen(a); }
      const kopfSek = Number(a.headers && typeof a.headers.get === "function" ? a.headers.get("retry-after") : NaN);
      const rumpfSek = Number(d && d.wartet);
      const retryAfter = Number.isFinite(kopfSek) && kopfSek > 0
        ? Math.ceil(kopfSek)
        : (Number.isFinite(rumpfSek) && rumpfSek > 0 ? Math.ceil(rumpfSek) : 60);
      const text = d && typeof d.text === "string" ? d.text.trim() : "";
      const hinweis = demosWarteHinweis(retryAfter, text);
      demosBremse = Object.freeze({ status: 429, retryAfter, text, hinweis });
      return Object.assign([], demosBremse);
    }
    if (!a.ok) { await rumpfVerwerfen(a); return []; }
    return (await a.json()).demos || [];
  } catch { return []; }
}

/** Öffnet einen Demozugang ohne Code. */
export async function demoOeffnen(id, merken) {
  const d = await zugangAntwort(fetch("/api/demo", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }), "Demozugang nicht verfügbar.");
  await offlineCacheLeeren();   // Rollenwechsel (WP-37)
  anmeldungWechselt();
  token = d.token; name = d.name;
  zugang = { rolle: d.rolle, person: d.person, betrieb: d.betrieb, name: d.name, demo: true };
  /* Eine Betreibersitzung wird nie über das Schließen des Browsers hinaus
     gemerkt. Wer Datenräume anlegen und Zugänge sperren kann, soll das
     Häkchen gar nicht erst wirksam setzen können — ein liegen gelassener
     Rechner wäre sonst ein offener Betreiberzugang. */
  /* SI-P4: Demozugänge haben keinen zweiten Faktor — Leitung, Planung und Kunde werden auch hier nicht gemerkt. */
  tokenAblegen(token, merken && !ROLLEN_OHNE_MERKEN.includes(d.rolle));
  return d;
}

/* Wege der Betreiberkonsole unter Störung: Erfolg nur mit passendem Inhalt. Ohne Antwort, bei 2xx ohne diesen Inhalt
   und bei 5xx ohne Erklärung ist der Ausgang OFFEN (`offen`: der Server kann schon geschrieben haben) — dann steht der
   Text des Weges da, nie der rohe Browserfehler. Eine Absage trägt den Satz des Servers. */
async function betreiberSenden(pfad, init, { gueltig, offen, vorgabe }) {
  const unklar = (status) => Object.assign(new Error(offen), { status, offen: true });
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a, d = null;
  try {
    a = await fetch(pfad, { ...init, headers: kopf(), signal: abbruch.signal });
    try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
  } catch { throw unklar(0); } finally { clearTimeout(zeitgeber); }
  kontaktMerken(a);
  /* 401 mit `zweifaktor` „erforderlich“/„falsch“ ist die Absage des frischen Codes (betreiberFaktorFrisch), nicht das Ende
     der Sitzung: Die Konsole bleibt angemeldet und zeigt den Satz des Servers. */
  if (a.status === 401 && !(d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch"))) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Deine Sitzung ist beendet — es wurde nichts ausgeführt. Bitte erneut anmelden."), { status: 401 });
  }
  if (a.ok && d && gueltig(d)) return d;
  if (a.ok || (a.status >= 500 && !(d && (d.text || (a.status !== 500 && d.fehler))))) throw unklar(a.status);
  /* 429: Der Text nennt nur die Wartezeit („Bitte in 30 Minuten …“) — ohne den Grund davor ist er unverständlich. */
  const satz = satzBei503(a.status, d) || (d && (d.text || d.fehler)) || vorgabe;
  const f = Object.assign(new Error(a.status === 429 && d && d.text ? `Zu viele Versuche. ${d.text}` : satz), { status: a.status, offen: false });
  for (const k of ["code", "grund", "zweifaktor"]) if (d && d[k]) /** @type {any} */ (f)[k] = d[k];
  if (d && Array.isArray(d.hinweise)) /** @type {any} */ (f).hinweise = d.hinweise;
  /* Sperre wirksam, aber nicht vollständig festgehalten (503 „Widerruf wirksam, Widerrufbuch nicht beschrieben“): Die Maske
     muss wissen, dass der Zugang trotz der Fehlermeldung gesperrt ist. */
  if (d && d.widerrufWirksam === true) /** @type {any} */ (f).widerrufWirksam = true;
  throw f;
}

/**
 * Rein lesender Aktivierungs- und Integritätsstatus der WR-4-Zweitfreigabe (ID 68).
 * Gibt keine Geheimnisse, Kennungen oder Token zurück.
 */
export async function wr4StatusLesen() {
  return betreiberSenden("/api/betreiber/wr4/status", { method: "GET" },
    { gueltig: (d) => typeof d.stand === "string" && typeof d.schalterAn === "boolean" && typeof d.aktiv === "boolean",
      vorgabe: "WR-4-Status ließ sich nicht laden.", offen: "WR-4-Status ließ sich nicht prüfen (fail-closed)." });
}

/**
 * Zentrale Betreiber-Freigaben (P0-Sperren, Bereich H): liest Status aller
 * 13 Schalter samt Not-Aus, Integritätsprüfung und hashkettengeprüfter Historie.
 */
export async function betreiberFreigabenLesen() {
  return betreiberSenden("/api/betreiber/freigaben", { method: "GET" },
    { gueltig: (d) => d && typeof d.notAus === "boolean" && d.schalter && typeof d.schalter === "object",
      vorgabe: "Freigabeschalter ließen sich nicht laden.", offen: "Freigabeschalter konnten nicht geprüft werden (fail-closed)." });
}

/**
 * Ändert einen der 13 zentralen Freigabeschalter (2FA-Code, frische Sitzung und Begründung Pflicht).
 * @param {{ aktion: "setzen" | "zuruecknehmen" | "notaus", schalter?: string, wert?: any, aktiv?: boolean, begruendung: string, referenz?: string | null, code: string }} eingabe
 */
export async function betreiberFreigabeSenden(eingabe) {
  return betreiberSenden("/api/betreiber/freigaben", { method: "POST", body: JSON.stringify(eingabe || {}) },
    { gueltig: (d) => d && d.ok === true && typeof d.notAus === "boolean" && d.schalter && typeof d.schalter === "object",
      vorgabe: "Änderung des Freigabeschalters fehlgeschlagen.",
      offen: "Ob die Freigabeänderung gespeichert wurde, ist offen. Bitte den Status neu laden." });
}

/**
 * Was die Löschung eines Datenraums mitnähme (W14): Art (demo | test | kunde), Umfang, die verlangte Eingabe und
 * `stand`, an den die Löschung gebunden ist. Liest nur.
 */
export async function raumLoeschVorschau(raum) {
  return betreiberSenden(`/api/raum-loeschen-vorschau?bestand=${encodeURIComponent(raum)}`, { method: "GET" },
    { gueltig: (d) => d.raum === raum && !!d.stand && !!d.bestaetigung && !!d.umfang,
      vorgabe: "Die Vorschau ließ sich nicht laden.", offen: "Die Vorschau ließ sich nicht laden. Es wurde nichts gelöscht." });
}

const RAUM_LOESCHEN_GEHEIM_FELDER = new Set([
  "passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token",
]);

function hatRaumLoeschenGeheimFeld(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatRaumLoeschenGeheimFeld(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (RAUM_LOESCHEN_GEHEIM_FELDER.has(k.toLowerCase()) || hatRaumLoeschenGeheimFeld(wert[k], gesehen, tiefe + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Einen Datenraum endgültig löschen — Betreiber, mit frischer Anmeldung.
 * `bestaetigung` ist die Eingabe des Menschen, `vorschau` der `stand` der gezeigten Vorschau; beides prüft der Server.
 * Optional (`opt`): `pilotFreigabe` bzw. `pilotFreigabeJeMandant` für Räume mit hinterlegter Pilot-Richtlinie (#30).
 */
export async function raumLoeschen(raum, bestaetigung, vorschau, opt = undefined) {
  const zusatz = {};
  if (opt !== undefined && opt !== null) {
    if (typeof opt !== "object" || Array.isArray(opt)) {
      throw Object.assign(new Error("Ungültige Angaben zur Pilot-Löschfreigabe."), { status: 422, code: "ANTRAG_UNGUELTIG" });
    }
    if (hatRaumLoeschenGeheimFeld(opt)) {
      throw Object.assign(new Error("Passwörter oder Geheimnisse dürfen nicht in der Löschfreigabe stehen."), {
        status: 422,
        code: "KLARTEXT_PASSWORT_VERBOTEN",
      });
    }
    const hatWrapper = Object.prototype.hasOwnProperty.call(opt, "pilotFreigabe")
      || Object.prototype.hasOwnProperty.call(opt, "pilotFreigabeJeMandant");
    if (hatWrapper) {
      if (opt.pilotFreigabe !== undefined && opt.pilotFreigabe !== null) zusatz.pilotFreigabe = opt.pilotFreigabe;
      if (opt.pilotFreigabeJeMandant !== undefined && opt.pilotFreigabeJeMandant !== null) {
        zusatz.pilotFreigabeJeMandant = opt.pilotFreigabeJeMandant;
      }
    } else if (Object.keys(opt).length > 0) {
      zusatz.pilotFreigabe = opt;
    }
  }
  return betreiberSenden("/api/raum-loeschen", { method: "POST",
    body: JSON.stringify({ bestand: raum, bestaetigung, vorschau, ...zusatz }) },
  { gueltig: (d) => d.ok === true && Number.isFinite(d.geloescht), vorgabe: "Löschen fehlgeschlagen.",
    offen: `Ob der Datenraum „${raum}“ gelöscht wurde, ist offen. Bitte die Löschung erneut ausführen — sie ist gefahrlos wiederholbar.` });
}

/**
 * Die Push-Anmeldung DIESES Geräts für den Server (E-9): `{endpoint}`, `null`
 * (dieses Gerät hat keine) oder `undefined` (unbekannt — der Server entfernt
 * dann wie bisher die Anmeldung der Person). Höchstens ~1,5 s.
 * @returns {Promise<{endpoint: string}|null|undefined>}
 */
async function diesesGeraet() {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)
      || typeof window === "undefined" || !("PushManager" in window)) return null;
    const suche = (async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      const s = reg && await reg.pushManager.getSubscription();
      return s && typeof s.endpoint === "string" ? { endpoint: s.endpoint } : null;
    })();
    const frist = new Promise((ja) => { setTimeout(() => ja(undefined), 1500); });
    return await Promise.race([suche, frist]);
  } catch { return undefined; }
}
/** Rumpf für Abmelden: ohne bekannte Angabe kein Feld `geraet` (bisheriges Verhalten). */
const geraetRumpf = (g) => JSON.stringify(g === undefined ? {} : { geraet: g });

/* Review-Auflage M1: Beim Abmelden lädt die Anwendung sofort neu
   (app/abmelden.js). Die Anfrage muss deshalb SYNCHRON starten — der Endpunkt
   dieses Geräts wird vorher gemerkt (beim Einschalten, Ausschalten und beim
   Start, pushGeraetAuffrischen), nicht erst beim Abmelden erfragt. Der Merker
   gehört zum Gerät (Browser), nicht zur Person; er ist kein Geheimnis des
   Servers (der Endpunkt steht ohnehin im Browser). */
const PUSHGERAET = "centric:pushgeraet";
function geraetEintrag() {
  try {
    const w = localStorage.getItem(PUSHGERAET);
    if (!w || w === "keins") return null;
    const g = JSON.parse(w);
    if (!g || typeof g.endpoint !== "string" || !g.endpoint) return null;
    return { endpoint: g.endpoint, zeit: typeof g.zeit === "string" ? g.zeit : null };
  } catch { return null; }
}
function geraetMerken(endpoint, zeit) {
  try {
    if (!endpoint) { localStorage.setItem(PUSHGERAET, "keins"); return; }
    localStorage.setItem(PUSHGERAET, JSON.stringify(zeit ? { endpoint, zeit } : { endpoint }));
  } catch { /* egal */ }
}
/** Der gemerkte Endpunkt oder null (nichts oder „keins“ gemerkt). */
const gemerkterEndpunkt = () => (geraetEintrag() || {}).endpoint || null;

/** Vergleicht die applicationServerKey-Bytes einer Browser-Anmeldung mit dem aktuellen VAPID-Schlüssel. */
function pushSchluesselGleich(sub, erwartet) {
  try {
    const roh = sub && sub.options && sub.options.applicationServerKey;
    if (!roh) return false;
    const ist = roh instanceof Uint8Array
      ? roh
      : ArrayBuffer.isView(roh)
        ? new Uint8Array(roh.buffer, roh.byteOffset, roh.byteLength)
        : roh instanceof ArrayBuffer
          ? new Uint8Array(roh)
          : null;
    if (!ist || ist.length !== erwartet.length) return false;
    for (let i = 0; i < ist.length; i += 1) if (ist[i] !== erwartet[i]) return false;
    return true;
  } catch { return false; }
}

/** Räumt den lokalen Push-Merker, wenn der Server eine 404/410-Löschung („erloschen“) meldet. */
function pushErloschenAbgleichen(standListe) {
  const eintrag = geraetEintrag();
  if (!eintrag || !Array.isArray(standListe)) return;
  const gemerktMs = eintrag.zeit ? Date.parse(eintrag.zeit) : NaN;
  const erloschen = standListe.some((x) => {
    if (!x || x.kanal !== "push" || x.stand !== "uebersprungen" || x.grund !== "erloschen") return false;
    if (!Number.isFinite(gemerktMs)) return true;
    const xMs = x.zeit ? Date.parse(x.zeit) : NaN;
    return Number.isFinite(xMs) && xMs >= gemerktMs;
  });
  if (erloschen) geraetMerken(null);
}
/**
 * Synchron: `{endpoint}`, `null` (keine Anmeldung möglich oder bekannt keine) oder `undefined` (unbekannt).
 * Review-Folgepunkt L1: Ein gemerkter Endpunkt wird auch ohne Erlaubnis gesendet. Wer die Erlaubnis
 * auf einem geteilten Gerät widerruft, hat beim Server womöglich noch eine Anmeldung — sie muss beim
 * Abmelden der Person verschwinden, sonst kämen ihre Mitteilungen nach einem erneuten Erlauben an.
 * Ein veralteter Endpunkt schadet nicht: Der Server entfernt nur die Anmeldung mit genau diesem Endpunkt.
 */
export function geraetGemerkt() {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)
      || typeof window === "undefined" || !("PushManager" in window)) return null;
    const e = gemerkterEndpunkt();
    if (e) return { endpoint: e };
    if (typeof Notification !== "undefined" && Notification.permission !== "granted") return null;
    if (localStorage.getItem(PUSHGERAET) === "keins") return null;
  } catch { /* unbekannt */ }
  return undefined;
}
/**
 * Den Merker aus dem Browser nachziehen (beim Start, ohne Warten).
 * Review-Folgepunkte L1/L2: Der Server kennt genau den Endpunkt, den dieses Gerät beim Einschalten
 * gemeldet hat (pushEinschalten setzt den Merker vor der Meldung). Meldet der Browser später keinen
 * oder einen anderen Endpunkt (Erlaubnis widerrufen, Abonnement vom Browser gewechselt — es gibt
 * bewusst keinen pushsubscriptionchange-Handler, der Dienstarbeiter kennt keine Sitzung), bleibt der
 * gemerkte Endpunkt stehen: Nur mit ihm entfernt das Abmelden die Anmeldung beim Server. Ohne
 * gemerkten Endpunkt (z. B. Anmeldung aus der Zeit vor E-9) gilt der des Browsers.
 */
export async function pushGeraetAuffrischen() {
  const g = await diesesGeraet();
  if (g === undefined) return;
  const alt = gemerkterEndpunkt();
  /* PROD-33: Angemeldet gegen den Server abgleichen (deaktiviertes Push, rotierter VAPID-Schlüssel, 404/410-Status).
     Ohne Sitzung bleibt die E-9-Regel (L1/L2) unverändert. */
  if (token) {
    try {
      const a = await fetch("/zustellung/schluessel", { headers: kopf() });
      if (a.status === 410) { geraetMerken(null); return; }
      if (a.ok) {
        const d = await a.json();
        if (d && !d.vapid) {
          geraetMerken(null);
          return;
        }
        if (d && typeof d.vapid === "string" && g && g.endpoint) {
          try {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = reg && await reg.pushManager.getSubscription();
            if (sub && !pushSchluesselGleich(sub, b64(d.vapid))) {
              try { await sub.unsubscribe(); } catch { /* egal */ }
              geraetMerken(null);
              return;
            }
          } catch { /* Browserprüfung fehlgeschlagen: lokalen Stand nicht blind leeren */ }
        }
      } else {
        await rumpfVerwerfen(a);
      }
    } catch { /* Netzproblem: lokalen Stand behalten */ }
    if (alt) {
      try { await zustellStatusLaden(); } catch { /* Zusatzinformation */ }
      if (!gemerkterEndpunkt()) return;
    }
  }
  if (alt) return;
  geraetMerken(g && g.endpoint);
}

export function abmelden(still = false) {
  /* „Abmelden" heißt auch: vom Konto (E-Mail und Passwort) abmelden — sonst steht an einem geteilten Gerät der
     Arbeitsbereich ohne Passwort wieder offen. Ohne Kontositzung tut der Server nichts. Nicht beim stillen Sitzungsende. */
  if (!still) {
    try {
      fetch("/api/account/abmelden", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}", keepalive: true })
        .catch(() => {});
    } catch { /* ohne Netz: die Kontositzung läuft nach ihrer Ruhezeit ab */ }
  }
  if (!still && token) {
    /* Synchron gestartet (M1): kein await vor fetch — ein sofortiges Neuladen
       bricht die Anfrage dank keepalive nicht ab. */
    try {
      fetch("/api/abmelden", { method: "POST", headers: kopf(), body: geraetRumpf(geraetGemerkt()), keepalive: true })
        .catch(() => {});
    } catch { /* ohne Netz: die Sitzung läuft serverseitig ab */ }
  }
  /* Der zuletzt geladene Bestand liegt im Speicher des Dienstarbeiters. Er
     gehört nicht dem nächsten Menschen an diesem Gerät. */
  offlineDatenLoeschen(stempelInhaber());
  gelesenerEtag = undefined;   // Review 13.12. (B): kein gelesener ETag über das Abmelden hinaus
  token = null; etag = null; name = null; zugang = null;
  /* B-L4c: Der Merker des Sitzungsendes gilt nie über ein Abmelden hinaus (sitzungEndet setzt ihn danach neu). */
  vorSitzungsende = null; vorgaengerVerworfen = false;
  zeitHinweiseZuruecksetzen(); gelesen = gelesenNeu = null;
  /* Der Stempelpuffer bleibt auf dem Gerät (WP-07) — wartende Stempel gehen
     nicht verloren. Ohne Inhaber wird aber nichts mehr gesendet und nichts
     mehr angezeigt; eine andere Person, die sich hier anmeldet, sieht ihn
     nicht und sendet ihn nicht. */
  if (pufferUhr) { clearTimeout(pufferUhr); pufferUhr = null; }
  stempelPufferMelden().catch(() => {});
  try {
    sessionStorage.removeItem(SCHLUESSEL);
    localStorage.removeItem(SCHLUESSEL);
    localStorage.removeItem(GEMERKT);
  } catch { /* egal */ }
}

/**
 * 03.03 / Z21: Beendet ausschließlich die aktuelle Arbeitssitzung (POST /api/abmelden) und räumt
 * lokale Bestands-/Offlinedaten, ohne die Kontositzung (__Host-centric_konto) abzumelden.
 */
export function arbeitsbereichVerlassen() {
  if (token) {
    try {
      fetch("/api/abmelden", { method: "POST", headers: kopf(), body: geraetRumpf(geraetGemerkt()), keepalive: true })
        .catch(() => {});
    } catch { /* ohne Netz: die Arbeitssitzung läuft serverseitig ab */ }
  }
  offlineDatenLoeschen(stempelInhaber());
  gelesenerEtag = undefined;
  token = null; etag = null; name = null; zugang = null;
  vorSitzungsende = null; vorgaengerVerworfen = false;
  zeitHinweiseZuruecksetzen(); gelesen = gelesenNeu = null;
  if (pufferUhr) { clearTimeout(pufferUhr); pufferUhr = null; }
  stempelPufferMelden().catch(() => {});
  try {
    sessionStorage.removeItem(SCHLUESSEL);
    localStorage.removeItem(SCHLUESSEL);
    localStorage.removeItem(GEMERKT);
    sessionStorage.setItem(ANMELDEWEG_SCHLUESSEL, "konto");
  } catch { /* egal */ }
}

/* ------------------------------- Lesen ----------------------------------- */
/* WP-48.8 Lesefenster (src/app/lesefenster.js): Nur wenn eine frische Antwort des Servers das Fenster angeboten hat
   (`fensterAngebot`, Schalter CENTRIC_BESTAND_FENSTER), liest lies() über das Fenster und lädt den Rest nach — die
   Anwendung bekommt immer die volle Sicht. Ohne Angebot (Vorgabe) bleibt die Anfrage GET /api/bestand unverändert.
   Das Angebot liegt als bloßes Kennzeichen im localStorage (kein Inhalt, keine Person). */
const FENSTER_MERKER = "centric.lesefenster";
const fensterGemerkt = () => { try { return localStorage.getItem(FENSTER_MERKER) === "1"; } catch { return false; } };
function fensterMerken(an) {
  /* Ohne Angebot und ohne Merker (Vorgabe): kein Zugriff auf den Speicher. */
  if (an === fensterGemerkt()) return;
  try { if (an) localStorage.setItem(FENSTER_MERKER, "1"); else localStorage.removeItem(FENSTER_MERKER); } catch { /* egal */ }
}
let fensterBeobachter = null;
/** Fortschritt des Nachladens für den Ladeschirm: { schritt, von, wartet? } oder null (fertig). */
export function beiLesefenster(fn) { fensterBeobachter = typeof fn === "function" ? fn : null; }
const fensterMelden = (lage) => { if (fensterBeobachter) { try { fensterBeobachter(lage); } catch { /* Anzeige */ } } };
const istGemerkt = () => { try { return localStorage.getItem(GEMERKT) === "ja"; } catch { return false; } };
const bestandOfflineKopf = () => ({ headers: { "x-centric-offline-erlaubt": istGemerkt() ? "ja" : "nein" } });
const bestandAbruf = () => (fensterGemerkt()
  /* Auch bei einem Fehler (Netz, Abmeldung) endet die Anzeige des Nachladens. */
  ? vollUeberFenster({ holen: (q) => lesenMitWiederholung(() => ruf(q ? `bestand?${q}` : "bestand", bestandOfflineKopf())), heute: heuteBerlin(), melden: fensterMelden })
    .finally(() => fensterMelden(null))
  : lesenMitWiederholung(() => ruf("bestand", bestandOfflineKopf())));

/* WP-48.8 (7.14, Review 13.12. C; Fix ID 74): Der Dienstarbeiter legt Fensterabrufe nie ab; ohne Auffrischen fehlte
   der Offline-Stand bei aktivem CENTRIC_BESTAND_FENSTER dauerhaft (Erstlade-Abruf umgeht noch den SW, Folgeladungen nutzen
   ?von=&bis=). Bei ausdrücklich erlaubtem und gewähltem „Zugang merken“ (SI-P4/SI-P9: istGemerkt() && merkenErlaubtLaut(daten))
   legt die zusammengesetzte Vollsicht den Offline-Stand auch dann an, wenn noch kein Eintrag für diese Sitzung liegt (aus
   centric-schale-* abgeleiteter centric-daten-*-Speicher), und ersetzt einen eigenen — fremde Sitzungen bleiben unberührt. */
async function offlineStandAuffrischen(daten, merkmal) {
  if (!istGemerkt() || !merkenErlaubtLaut(daten)) return;
  try {
    if (!merkmal || typeof caches === "undefined") return;
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`Bearer ${merkmal}`));
    const marke = [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, "0")).join("");
    const namen = await caches.keys();
    const datenNamen = namen.filter((n) => n.startsWith("centric-daten-"));
    if (!datenNamen.length) {
      const schale = namen.find((n) => n.startsWith("centric-schale-"));
      const fassung = schale ? schale.slice("centric-schale-".length).trim() : "";
      if (fassung) datenNamen.push(`centric-daten-${fassung}`);
    }
    for (const n of datenNamen) {
      const c = await caches.open(n);
      const alt = await c.match("bestand");
      if ((alt && alt.headers.get("x-centric-sitzung") !== marke) || token !== merkmal || !istGemerkt()) continue;
      await c.put("bestand", new Response(JSON.stringify(daten), { status: 200, headers: {
        "content-type": "application/json", "x-centric-geholt": new Date().toISOString(), "x-centric-sitzung": marke } }));
      /* Währenddessen abgemeldet: nur den eigenen Eintrag löschen, keinen einer neuen Sitzung. */
      if (token !== merkmal || !istGemerkt()) {
        const aktuell = await c.match("bestand");
        if (!aktuell || aktuell.headers.get("x-centric-sitzung") === marke) await c.delete("bestand");
      }
    }
  } catch { /* ohne Speicher bleibt der bisherige Offline-Stand */ }
}

export async function lies() {
  const gelesenFuer = token;
  const { status, daten, ausSpeicher, geholt, ueberFenster } = await bestandAbruf();
  /* Das Angebot gilt nur aus einer frischen, vollständigen Antwort der aktuellen Anmeldung. */
  if (token === gelesenFuer && status === 200 && daten && !ausSpeicher) fensterMerken(daten.fensterAngebot === true);
  /* Folgepaket #381 (1): Die Antwort gehört zur Anmeldung, mit der gelesen wurde. Gilt inzwischen eine andere, wird
     nichts übernommen (weder ETag noch Zugang noch Bestand) — wie beim PUT. Still wie eine abgewiesene Sitzung
     (App.jsx zeigt für „nicht-angemeldet" keine Fehlerseite); die neue Anmeldung liest selbst. */
  if (token !== gelesenFuer) {
    const f = new Error("nicht-angemeldet");
    /** @type {any} */ (f).gewechselt = true;
    throw f;
  }
  /* W144: 200 ohne lesbaren Rumpf (Verbindung mitten im Strom getrennt, ruf liefert dann daten null) ist ein Fehler
     wie jeder andere — nichts wird übernommen, auch kein ETag. */
  if (status !== 200 || !daten) throw new Error(satzBei503(status, daten) || daten?.fehler || "Laden fehlgeschlagen.");
  /* Review 13.12. (B): Der ETag gehört zum Bestand. Ein Nachlesen, dessen Stand die Oberfläche nicht übernimmt (lokale
     Änderungen, App.jsx serverstandNachladen/stempelUebernehmen), schreibt ihn nicht fort — sonst nähme der Server den
     nächsten Voll-PUT (alter Stand + eigene Änderung) ohne Abgleich an und überschriebe fremde Änderungen. Gilt erst mit
     teilwegUebernehmen (dort übernimmt die Oberfläche den Stand). Ohne bisherigen ETag (erstes Lesen) wie bisher sofort. */
  gelesenerEtag = daten.etag; gelesenNeu = daten.bestand;
  if (etag === null || etag === undefined) { etag = daten.etag; gelesen = daten.bestand; }
  /* IMP-6/P2-24 B: Pflege der Schichtmodelle nur, wenn der Server den Schalter meldet (fehlt die Angabe: aus). */
  schichtmodellPflegeSetzen(daten.schichtmodellPflege === true);
  /* W205 (§ 13 JArbSchG, dunkel): Hinweis nur, wenn eine frische Antwort des Servers den Schalter meldet (fehlt die Angabe: aus). */
  if (!ausSpeicher) jugendfreizeitSetzen(daten.jugendFreizeitHinweis === true);
  /* Nur eine frische Antwort der aktuellen Sitzung darf die Auswertungskarten
     freischalten. Beim nächsten Online-Lesen gelten die Servermerker wieder. */
  if (ausSpeicher) {
    auswertungSchalterSetzen({
      ...daten,
      einsatzAuswertung: false,
      einsatzAuswertungSchalter: false,
      einsatzNachweis: false,
      leitstandHinweise: false,
      slaWartung: false,
      preiswiedervorlage: false,
    });
  } else {
    auswertungSchalterSetzen(daten);
  }
  /* W9-Lohn: Lohnschalter nur, wenn der Server sie meldet (fehlt die Angabe: alle aus). */
  lohnSchalterSetzen(daten.lohn);
  /* IMP-6 Planwirkung (Vorgabe aus): Die Planrechnung der Oberfläche folgt den Schichtmodellen nur, wenn der Server es
     meldet — er meldet es nur Rollen, die alle Zuordnungen sehen. Fehlt die Angabe: aus (bisheriger Stand).
     Teilrollen (Vorbedingung 1 vor AN): der vom Server gerechnete Dienst (fehlt die Angabe: keiner, bisheriger Stand).
     Vorbedingung 5 (Befund 5, Review #431): beides nur aus einer echten Antwort, nie aus dem Speicher des
     Dienstarbeiters — sonst rechnete ein offline gestarteter Client nach dem Abschalten weiter mit den Modellen. Eine
     gemerkte Antwort ändert nichts; es gilt, was der Server zuletzt frisch gemeldet hat (Kaltstart: aus). Ohne
     Serverdienst schickt die Oberfläche das Kennzeichen (schichtfolgeKopf) nicht, der Server nimmt dann die
     Betriebsfolge als gesehenen Plan (abweichungenTeilrollen) — nichts wird still umgedeutet
     (pruefungen/imp6-offline-merker.test.js). */
  /* ZEIT-D: Hinweise zur Gerätezeit nur, wenn eine frische Antwort die Prüfung meldet (fehlt die Angabe: aus). */
  if (!ausSpeicher) zeitPlausibilitaetSetzen(daten.zeitPlausibilitaet === true);
  /* F32: Hinweis zur begrenzten Sicht eines Betriebsratszugangs ohne Person nur, wenn eine frische Antwort den Zuschnitt meldet. */
  if (!ausSpeicher) brGeltungServerSetzen(daten.brGeltungServer === true);
  if (!ausSpeicher) {
    /* P2-27 (Variante B): Wirkung nur mit gültigem Stichtag des Servers; vor ihm rechnet die Oberfläche wie bei AUS.
       Fehlt er, bleibt die Wirkung aus (fail-closed, wie am Server). */
    const ab = stichtagGueltig(daten.schichtmodellWirkungAb) ? daten.schichtmodellWirkungAb : null;
    schichtmodellStichtagSetzen(ab);
    schichtmodellWirkungSetzen(daten.schichtmodellWirkung === true && ab !== null);
    schichtfolgeServerSetzen(daten.schichtfolgeServer);
    sollServerSetzen(daten.sollServer);                 // Teilrolle: das eigene Soll nach dem Modell (fehlt die Angabe: wie bisher)
  }
  /* Delta-Review #381 (9): frisch gelesen mit dem geprüften Merkmal — der Merker des Sitzungsendes ist erledigt. */
  if (!ausSpeicher && vorSitzungsende && gelesenFuer && token === gelesenFuer && vorSitzungsende.fuer === gelesenFuer)
    vorSitzungsende = null;
  /* schreiben: "voll" | "eigenes" | "nein" — der Server sagt, was diese
     Rolle darf. Die Oberfläche darf weniger anbieten, niemals mehr. */
  /* SI-P4: Nur eine echte Antwort des Servers (nicht aus dem Speicher des Dienstarbeiters) entscheidet. */
  if (!ausSpeicher && !merkenErlaubtLaut(daten)) {
    if (istGemerkt()) offlineCacheLeeren();
    gemerktZuruecknehmen();
  }
  if (ueberFenster && !ausSpeicher) {
    await offlineStandAuffrischen(daten, gelesenFuer);
    // Während des Cache-Schreibens kann die Anmeldung gewechselt haben.
    if (token !== gelesenFuer) throw Object.assign(new Error("nicht-angemeldet"), { gewechselt: true });
  }
  zugang = { rolle: daten.rolle, person: daten.person, betrieb: daten.betrieb,
    ...(typeof daten.einheit === "string" && daten.einheit.trim() ? { einheit: daten.einheit } : {}),
    name: daten.name, demo: daten.demo === true, schreiben: daten.schreiben || "voll",
    ...(typeof daten.zweifaktor === "boolean" ? { zweifaktor: daten.zweifaktor } : {}),
    /* WP-07: wem die Offline-Warteschlange gehört (Raum, Betrieb, Person der
       Sitzung als Prüfsumme). Auch aus dem Speicher des Dienstarbeiters — der
       gehört immer der aktuellen Anmeldung, denn Abmelden löscht ihn. */
    inhaber: typeof daten.inhaber === "string" ? daten.inhaber : null,
    /* A-3 (Delta-Review e8b9b93d, Punkt 3): Gilt für den Betrieb das strenge Regime? Nur der Server weiß es
       (server/lib/erstleitung.mjs); fehlt die Angabe, bleibt die Oberfläche beim bisherigen Ablauf
       (src/app/zugangssitzung.js). Rechte bestimmt ohnehin allein der Server. */
    erstleitungStreng: daten.erstleitungStreng === true,
    /* WP-48: Frühwarnung vor der Speichergrenze — nur Leitung/Planer/Betreiber bekommen sie vom Server. */
    bestandGroesse: daten.bestandGroesse && typeof daten.bestandGroesse.prozent === "number"
      ? { prozent: daten.bestandGroesse.prozent, warnung: daten.bestandGroesse.warnung === true } : null };
  stempelPufferMelden().catch(() => {});
  /* Jetzt ist der Inhaber bekannt: Wartendes senden — beim Start der
     Anwendung der Weg, auf dem ein offline erfasster Stempel nach einem
     Neustart hinausgeht. */
  /* Aus dem Speicher des Dienstarbeiters: nicht sofort senden, aber den Zeitgeber stellen — sonst wartete der Stempel
     auf online oder focus, auch wenn der Server längst wieder antwortet. */
  if (quittungsAbnehmer) {
    if (!ausSpeicher) stempelSenden().catch(() => {});
    else stempelPufferMelden().then(pufferPlanen).catch(() => {});
  }
  return { bestand: daten.bestand, zugang, geaendert: daten.geaendert, durch: daten.durch,
    ausSpeicher: !!ausSpeicher, geholt,
    /* WP-48.5: Fähigkeit `teile` (nur mit Schalter, nie aus dem Speicher des Dienstarbeiters). Übernommen wird sie
       erst mit teilwegUebernehmen — dort, wo die Oberfläche diesen Stand als lokalen Stand übernimmt. */
    teilAntwort: !ausSpeicher && daten.teile ? { bestand: daten.bestand, etag: daten.etag, teile: daten.teile } : null };
}

/**
 * WP-I16: Liest den Stand des Servers NUR zum Vergleichen (Bestätigung einer Änderung). Setzt weder ETag noch Zugang noch
 * Teilweg-Basis: Der ETag rückt nie vor, ohne dass der lokale Bestand den Serverstand mitbekommt (sonst würde ein späterer
 * Voll-PUT mit altem Bestand eine fremde Änderung still überschreiben, statt mit 409 abgewiesen zu werden).
 * Wirft bei jedem Fehler und wenn die Antwort aus dem Speicher des Dienstarbeiters stammt (nie eine Bestätigung).
 * @returns {Promise<any>} der Bestand in der Sicht der Rolle
 */
export async function liesZumVergleich() {
  const gelesenFuer = token;
  const { status, daten, ausSpeicher } = await ruf("bestand");
  if (token !== gelesenFuer) throw new Error("nicht-angemeldet");
  if (status !== 200 || ausSpeicher || !daten || !daten.bestand) throw new Error("Lesen fehlgeschlagen.");
  return daten.bestand;
}

/**
 * WP-48.5: Den eben gelesenen Stand als Basis des Teilwegs übernehmen — nur dort aufrufen, wo die Oberfläche ihn
 * als lokalen Stand übernimmt. Ohne Fähigkeit `teile` (Schalter aus) wird der Teilweg ausgeschaltet: Voll-PUT wie
 * bisher. Steht auf dem Teilweg noch etwas aus (Frage, unklar, „neu laden"), bleibt der Zustand (false).
 * @param {any} teilAntwort  `teilAntwort` aus lies() oder null
 */
export function teilwegUebernehmen(teilAntwort) {
  /* Review 13.12. (B): Jetzt übernimmt die Oberfläche den gelesenen Stand — erst jetzt gilt sein ETag. */
  if (gelesenerEtag !== undefined) { etag = gelesenerEtag; gelesenerEtag = undefined; gelesen = gelesenNeu; }
  if (teilOffen()) return false;
  teil = null;
  nachRueckfall = null;   // ein gelesener Stand ersetzt die Basis des Abgleichs
  teilRoh = teilAntwort && teilAntwort.teile ? teilAntwort : null;
  vollSperre = false;   // frisch gelesener Stand: ETag und lokaler Stand gehören wieder zusammen
  return true;
}

/** WP-48.5: Zustand des Teilwegs für das Konfliktfenster (null = Teilweg aus). */
export const teilwegLage = () => teil;
/** WP-48.5: War der Teilweg in dieser Sitzung aktiv? */
export const teilwegGenutzt = () => teilGenutzt;
/** WP-48.5: Bietet der Server den Teilweg an (Fähigkeit `teile` übernommen)? */
export const teilwegAktiv = () => !!teil || !!teilRoh;
/** PR #809 Review P1: Nach einem einmaligen Größen-/Ausnahme-Rückfall (413) ist der Teilweg aus (teilwegAktiv() false), soll aber beim
    nächsten sauberen GET wieder aufgenommen werden. Für den Löschlauf (Art. 17) zählt das wie ein aktiver Teilweg: sonst nähme das
    nächste Speichern den Teilweg (Delta ohne Stempel/eingefrorenes Ist/Monatsabschluss) wieder auf und die Löschung ginge verloren. */
export const teilwegWiederaufnahmeAusstehend = () => !teil && !teilRoh && !!nachRueckfall && nachRueckfall.wiederaufnehmen === true;
/** Teilweg aktiv ODER nach einem Rückfall wieder aufnehmbar — nur für die Wahl des Löschlauf-Wegs (src/app/aktionen/ausgaben.js). */
export const teilwegFuerLoeschlauf = () => teilwegAktiv() || teilwegWiederaufnahmeAusstehend();

/**
 * WP-48.5: Die Fragen des Konfliktfensters entscheiden („fremd" | „meins" je Frage). Gibt den neuen lokalen
 * Bestand zurück (die Oberfläche übernimmt ihn) und sendet den Rest sofort — oder null, solange eine Frage offen ist.
 * @param {Record<string, "fremd"|"meins">} wahl
 */
export function teilEntscheidungAnwenden(wahl) {
  if (neuLadenPflicht || !letzterBestand) return null;
  const r = teilEntscheiden(teil, wahl, letzterBestand);
  if (!r) return null;
  teil = r.teil;
  letzterBestand = r.bestand;
  if (uhr) { clearTimeout(uhr); uhr = null; }
  offen = { ...(teilAuftrag || {}), bestand: r.bestand, ausnahme: null, ...vorgabenAus(teilAuftrag, offen) };
  jetztSchreiben().catch(() => {});
  return r.bestand;
}

/** WP-48.5: Inhalt der Sicherung als Datei (Ausstehendes und eigener Betrieb), ohne Netz. */
export const teilSicherung = () => sicherungInhalt(teil, letzterBestand, new Date().toISOString());

/**
 * WP-48.5 (3): Löschlauf der Leitung über den eigenen Weg POST /api/loeschlauf (WP-48.4) — `{ vorschau: true }` oder
 * `{ bestaetigt: <Kennung> }`. Nur aufrufen, wenn der Teilweg aktiv ist (teilwegAktiv): ohne Schalter gibt es den Weg
 * nicht (404), dann bleibt der Löschlauf beim Speichern.
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function loeschlaufServer(rumpf) {
  const { status, daten } = await ruf("loeschlauf", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}

/**
 * WP-19.4 (E7 b): Änderungsprotokoll der Zuordnungen archivieren — POST /api/bereichsprotokoll-archivieren (nur Leitung, nur mit
 * bestätigtem Export: Anzahl, Bytes, Prüfsumme, exportGespeichert, optional Aktenzeichen). Der Server entfernt die Einträge und
 * schreibt den Vermerk in einem Schreiben. Fail-closed: alles außer einer ausdrücklichen Erfolgsantwort (200, ok, Anzahl) wirft;
 * ein Fehlschlag ist nie „archiviert“. Die Oberfläche (bereichsplan-archiv.js) ruft das erst, wenn der Betreiber den Schritt freigibt.
 * @param {{ anzahl: number, bytes: number, pruefsumme: string, exportGespeichert: boolean, aktenzeichen?: string }} angabe
 * @returns {Promise<{ ok: true, archiviert: number, vermerk: any }>}
 */
export async function bereichsprotokollArchivierenSenden(angabe) {
  const { status, daten } = await ruf("bereichsprotokoll-archivieren", { method: "POST", body: JSON.stringify(angabe) });
  if (status !== 200 || !daten || daten.ok !== true || !Number.isInteger(daten.archiviert))
    throw new Error((daten && (daten.text || daten.fehler)) || "Das Änderungsprotokoll wurde nicht archiviert.");
  return daten;
}

/** E-2 (vorbereitet, dunkel): ein Schritt des Vier-Augen-Ablaufs (antrag | bestaetigung | zurueckziehen) — derselbe Weg; der Server
 *  antwortet ohne Freigabe 423. Wirft bei jeder Antwort außer 200 mit ok. */
export async function bereichsArchivSchrittSenden(angabe) {
  const { status, daten } = await ruf("bereichsprotokoll-archivieren", { method: "POST", body: JSON.stringify(angabe) });
  if (status !== 200 || !daten || daten.ok !== true) throw new Error((daten && (daten.text || daten.fehler)) || "Der Schritt wurde nicht ausgeführt.");
  return daten;
}

/**
 * WB-1: genau einen Wachbucheintrag anhängen — POST /api/wachbuch ({ id?, datum, uhrzeit, objektId, art, text, nachtragZu? }).
 * Verfasser und Erfassungszeit setzt der Server; die Antwort trägt den gespeicherten Eintrag und seinen Schlüssel. Die Oberfläche
 * übernimmt GENAU diesen Eintrag (nie einen selbst gebauten), damit das nächste Speichern ihn byte-gleich mitschickt. Den etag der
 * Antwort übernimmt sie nicht (sonst überschriebe das nächste Speichern fremde Änderungen, die sie nicht kennt). Fail-closed: alles
 * außer 200 mit Eintrag wirft; der Fehler trägt den Absagecode des Servers (`code`).
 * @param {{ id?: string, datum: string, uhrzeit: string, objektId: string, art: string, text: string, nachtragZu?: string }} angabe
 * @returns {Promise<{ ok: true, eintrag: any, schluessel: string, wiederholt?: boolean }>}
 */
export async function wachbuchEintragen(angabe) {
  /* Zeitgrenze wie beim Speichern: ohne Antwort bliebe „Wird gespeichert …“ stehen und der Knopf gesperrt. */
  const abbruch = new AbortController();
  const uhr_ = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  const { status, daten } = await ruf("wachbuch", { method: "POST", body: JSON.stringify(angabe || {}), signal: abbruch.signal })
    .finally(() => clearTimeout(uhr_));
  if (status !== 200 || !daten || daten.ok !== true || !daten.eintrag || typeof daten.schluessel !== "string") {
    const f = /** @type {Error & { code?: string }} */ (new Error((daten && (daten.text || daten.fehler)) || "Der Wachbucheintrag wurde nicht gespeichert."));
    f.code = daten && typeof daten.code === "string" ? daten.code : undefined;
    throw f;
  }
  return daten;
}

/** Rück-Navigation in einer Importadresse: ein „..“-Segment, auch als %2e-Schreibweise (nur /api/import/…, nie darüber hinaus). */
const RUECKWAERTS = /(?:^|\/)(?:\.|%2e){2}(?=\/|\?|#|$)/i;
/** Zeichen, die der Browser vor der Auflösung umdeutet: Backslash gilt wie „/“, Tabulator und Zeilenumbruch werden entfernt; Steuerzeichen sind nie Teil eines Weges. */
const UMGEDEUTET = { test: (/** @type {string} */ s) => s.includes("\\") || [...s].some((c) => c.charCodeAt(0) <= 0x1f || c.charCodeAt(0) === 0x7f) };
/** Wohin die Adresse wirklich führt: dieselbe Auflösung wie bei fetch (WHATWG-URL, gleicher Ursprung). null, wenn sie /api/import/ verlässt. */
function importAufgeloest(pfad) {
  try {
    /* Basis ist die echte Herkunft der Seite (so löst fetch relative Adressen auf); fehlt sie oder ist sie "null"/leer, wirft new URL und der catch lehnt ab (fail-closed). */
    const basis = globalThis.location && globalThis.location.origin;
    const u = new URL(pfad, basis);
    if (u.origin !== basis || !u.pathname.startsWith("/api/import/")) return null;
    return u.pathname.split("/").some((s) => s === "." || s === "..") ? null : u.pathname;
  } catch { return null; }
}
/**
 * Dateiimport (/api/import/*): die Anfrage trägt den Anmeldekopf der Sitzung (Bearer), wie jeder Weg hier. Ohne ihn antwortet der Server
 * mit 401 — die Oberfläche des Dateiimports konnte so nie hochladen (Befund der Browser-Abnahme e2e/import-datei.spec.mjs). Gibt die
 * Antwort unverändert zurück; Status und Text deutet src/lib/import-schnittstelle.js. Der Kopf der Anfrage (Inhaltstyp, Dateiname-Hinweis)
 * gewinnt über die Vorgabe. Nur Adressen unter /api/import/; 401 beendet die Sitzung wie überall.
 * @param {string} pfad @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export async function importAnfrage(pfad, init = {}) {
  if (typeof pfad !== "string" || !pfad.startsWith("/api/import/") || RUECKWAERTS.test(pfad)
    || UMGEDEUTET.test(pfad) || importAufgeloest(pfad) === null) throw new Error("Unbekannter Weg.");
  const gesendet = token;
  const a = await fetch(pfad, { ...init, headers: { ...kopf(), ...(init.headers || {}) } });
  if (a.status === 401) sitzungEndet(gesendet);
  return a;
}

/** WP-I7 Stufe 3 und WP-I9 PR-C: die Wege der Planvorschlag-Übernahme (server/lib/planer-aktion.mjs PLANER_WEGE) und des Verbesserns
    (server/lib/planer-verbessern-aktion.mjs VERBESSERN_WEGE). Nur diese neun, nie ein freier Pfad. */
const PLANER_WEGE_CLIENT = Object.freeze(["planer-vorschlag", "planer-uebernahme", "planer-rueckgaengig", "planer-rueckgaengig-liste",
  "planer-verbessern", "planer-verbessern-uebernahme", "planer-verbessern-rueckgaengig", "planer-verbessern-ablehnen", "planer-verbessern-rueckgaengig-liste"]);
/**
 * Ein Weg der Planvorschlag-Übernahme (POST, Rumpf nur Kennungen, Indizes, Monat und die ausdrückliche Bestätigung — nie Personen
 * oder Namen in Adresse oder Rumpf). Gibt Status und Antwort unverändert zurück; die Deutung (Texte je Kennung) steht in
 * src/lib/planer-aktionen.js. Ohne Anmeldung (401) wirft es wie jeder Weg hier.
 * @param {string} weg @param {Record<string, any>} rumpf
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function planerWegSenden(weg, rumpf) {
  if (!PLANER_WEGE_CLIENT.includes(weg)) throw new Error("Unbekannter Weg.");
  const { status, daten } = await ruf(weg, { method: "POST", body: JSON.stringify(rumpf || {}) });
  return { status, daten: daten || {} };
}
/**
 * P18-9a (WP-23 Option C): Sofortänderung — POST /api/plan-sofort (Rumpf: Monat, Basisversion, Zellen, neue Bestätigungen;
 * nur Kennungen). Status und Antwort unverändert; die Deutung steht in src/lib/sofortweg.js. Ohne Anmeldung (401) wirft es.
 * Nur im aktivierten Betrieb erreichbar (ENTWURFSMODELL_AN, Marke).
 * @param {{ ym: string, basisVersion: number, zellen: Array<{person: string, tag: string, wert: any}>, bestaetigungen?: any[] }} rumpf
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function planSofortSenden(rumpf) {
  const { status, daten } = await ruf("plan-sofort", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}
/**
 * E-13: Eine vorläufige Planänderung bestätigen (verbindliche Mitteilung an die Person) oder nur die Mitteilung verwerfen —
 * POST /api/plan-mitteilung-bestaetigen. Nur die Kennung der Aufgabe und die Entscheidung; Status und Antwort unverändert.
 * @param {string} id @param {"bestaetigen"|"verwerfen"} entscheidung
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function planMitteilungEntscheiden(id, entscheidung) {
  const { status, daten } = await ruf("plan-mitteilung-bestaetigen", { method: "POST", body: JSON.stringify({ id, entscheidung }) });
  return { status, daten: daten || {} };
}
/**
 * Entwurfsmodell je Betrieb (A-4, P18-11): Mitbestimmungsnachweis, Aktivierung, Migration und Rückweg — nur die Leitung mit zweitem Faktor und
 * frischer Anmeldung, der Server entscheidet alles. Positivliste der Wege (src/lib/entwurfsmodell-steuerung.js); Deutung der Antwort dort.
 * Ohne Anmeldung (401) wirft es wie jeder Weg hier.
 * @param {"mitbestimmungsnachweis"|"entwurfsmodell-aktivierung"|"entwurfsmodell-migration"|"entwurfsmodell-migration-rueckweg"} weg
 * @param {Record<string, any>} rumpf @returns {Promise<{ status: number, daten: any }>}
 */
const ENTWURFSMODELL_WEGE_CLIENT = ["mitbestimmungsnachweis", "entwurfsmodell-aktivierung", "entwurfsmodell-migration", "entwurfsmodell-migration-rueckweg"];
export async function entwurfsmodellWegSenden(weg, rumpf) {
  if (!ENTWURFSMODELL_WEGE_CLIENT.includes(weg)) throw new Error("Unbekannter Weg.");
  const { status, daten } = await ruf(weg, { method: "POST", body: JSON.stringify(rumpf || {}) });
  return { status, daten: daten || {} };
}
/** POST /api/einsatz-zusagen (Review W10 M-12 (a)): Zusage auf ein Einsatzangebot der Planung. */
export async function einsatzZusagen(rumpf) {
  const { status, daten } = await ruf("einsatz-zusagen", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}

/** POST /api/einsatz-absagen (Review W10 M-12 (a)): Absage auf ein Einsatzangebot der Planung. */
export async function einsatzAbsagen(rumpf) {
  const { status, daten } = await ruf("einsatz-absagen", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}

/**
 * P18-9b-2: Entwurfszellen schreiben (POST /api/plan-entwurf, P18-7) — Rumpf { ym, basisVersion, marke, zellen }.
 * @param {any} rumpf @returns {Promise<{ status: number, daten: any }>}
 */
export async function planEntwurfSenden(rumpf) {
  const { status, daten } = await ruf("plan-entwurf", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}
/**
 * P18-10 b: Plan veröffentlichen (POST /api/plan-veroeffentlichen, P18-4) — Rumpf { ym, basisVersion, entwurf, bestaetigt?,
 * bestaetigungen? }; ohne `bestaetigt` nur der Prüfmodus. Die Deutung steht in src/lib/entwurfsansicht.js.
 * @param {any} rumpf @returns {Promise<{ status: number, daten: any }>}
 */
export async function planVeroeffentlichenSenden(rumpf) {
  const { status, daten } = await ruf("plan-veroeffentlichen", { method: "POST", body: JSON.stringify(rumpf) });
  return { status, daten: daten || {} };
}
/**
 * B-4 Schritt 2: Stand eines Planer-Auftrags abfragen (GET /api/planer-auftrag/<id>) oder ihn abbrechen (POST …/abbrechen). Nur die Kennung des
 * Servers (pa-…) in der Adresse, nie Personen oder Namen; sonst wie planerWegSenden.
 * @param {string} auftragId @param {{ abbrechen?: boolean }} [o]
 * @returns {Promise<{ status: number, daten: any }>}
 */
export async function planerAuftragSenden(auftragId, o = {}) {
  if (typeof auftragId !== "string" || !/^pa-[0-9a-f]{32}$/.test(auftragId)) throw new Error("Unbekannter Auftrag.");
  const { status, daten } = await ruf(`planer-auftrag/${auftragId}${o.abbrechen ? "/abbrechen" : ""}`, o.abbrechen ? { method: "POST", body: "{}" } : {});
  return { status, daten: daten || {} };
}

/** WP-48.5 (3): Der nächste Schreibvorgang geht als Voll-PUT (Löschlauf per Speichern bei aktivem Teilweg, Kundenrolle):
    Stempel stehen nie im Delta, ihr Löschen braucht den ganzen Bestand. Ohne Teilweg wirkungslos. Die Vorgabe geht
    beim nächsten schreib() an DIESEN Auftrag über (Review #350 M2: nicht global — ein älterer Auftrag, der noch auf sein
    frisches GET wartet, verbraucht sie nicht) und bleibt an ihm, auch beim Wiederholen. */
let vollEinmal = false;
let loeschlaufEinmal = false;
/** @param {{ loeschlauf?: boolean }} [o]  loeschlauf: dieser Auftrag ist ein Löschlauf per Speichern (danach neu laden) */
export function naechstesSpeichernVoll({ loeschlauf = false } = {}) {
  if (!teil && !teilRoh && !teilwegWiederaufnahmeAusstehend()) return;
  vollEinmal = true;
  if (loeschlauf) loeschlaufEinmal = true;
}
/** Vorgaben „voll" und „Löschlauf per Speichern" der genannten Aufträge vereinen (Review #350 M2: am Auftrag, nicht
    global; ein neuerer Auftrag übernimmt sie von einem wartenden, laufenden oder gescheiterten). */
function vorgabenAus(...auftraege) {
  const aus = {};
  for (const a of auftraege) {
    if (a && a.vollGewuenscht) aus.vollGewuenscht = true;
    if (a && a.loeschlaufSpeichern) aus.loeschlaufSpeichern = true;
  }
  return aus;
}

/* ---------------- Review #350: Merkmal „neu laden Pflicht" nach einem Löschlauf ----------------
   Sobald die Bestätigung eines Löschlaufs hinausgegangen ist (ausgeführt oder Ausgang unklar) bzw. der Löschlauf per
   Speichern (Kundenrolle) gesendet wurde, geht aus dieser Seite nichts mehr hinaus: kein „Noch einmal senden", keine
   neue Eingabe, kein wartender, gescheiterter oder beim Schließen gesendeter Auftrag. Jeder dieser Stände kann noch
   enthalten, was der Löschlauf gelöscht hat (Art. 17). Die Leiste bietet nur „Als Datei sichern" und „Seite neu laden".
   Das Merkmal liegt nur im Arbeitsspeicher und endet mit dem Neuladen der Seite. Ohne Teilweg wird es nie gesetzt. */
let neuLadenPflicht = false;
/** jüngster lokaler Stand nach Eintritt der Pflicht (für die Datei-Sicherung) */
let pflichtZuletzt = null;
/** Rückruf der Leiste „nicht gespeichert" aus dem letzten Auftrag */
let letzteOnFehler = null;
const pflichtLage = () => ({ art: "neuLadenPflicht", status: null, zeit: new Date().toISOString(),
  text: "Nach dem Löschlauf wird nichts mehr gesendet — bitte die Seite neu laden." });
function pflichtMelden() {
  const f = (gescheitert && gescheitert.auftrag && gescheitert.auftrag.onFehler) || letzteOnFehler;
  if (f) { try { f(gescheitert ? gescheitert.lage : pflichtLage()); } catch { /* Anzeige */ } }
}
/** Einen Auftrag unter der Pflicht aufnehmen: nicht senden, nur zum Sichern als Datei halten. */
function pflichtAufnehmen(auftrag) {
  if (auftrag && auftrag.bestand) { letzterBestand = auftrag.bestand; pflichtZuletzt = auftrag.bestand; }
  /* Ein schon gescheiterter Auftrag bleibt (sein Bestand ginge sonst für die Sicherung verloren, P4). */
  /* Neue Eingabe nach der Datei-Sicherung: wieder ungesichert (beforeunload fragt). */
  gescheitert = gescheitert ? { ...gescheitert, gesperrt: true, lage: pflichtLage(), ...(auftrag ? { gesichert: false } : {}) }
    : (auftrag ? { auftrag, gesperrt: true, lage: pflichtLage() } : null);
  pflichtMelden();
}
/** Merkmal setzen (nach der Bestätigung eines Löschlaufs, auch bei unklarem Ausgang). */
export function neuLadenPflichtSetzen() {
  neuLadenPflicht = true;
  if (uhr) { clearTimeout(uhr); uhr = null; }
  const a = offen; offen = null;
  if (a || gescheitert) pflichtAufnehmen(a);
  else pflichtMelden();
  speicherRuhePruefen();
}
/** Ist die Seite nach einem Löschlauf neu zu laden? */
export const neuLadenNoetig = () => neuLadenPflicht;
/** Die Leiste hat den ausstehenden Bestand als Datei gesichert (beforeunload fragt dann nicht mehr). */
export function ausstehendGesichert() { if (gescheitert) gescheitert = { ...gescheitert, gesichert: true }; }

/** WP-48.5: Nach der Sicherung als Datei neu laden — der Teilweg verwirft seinen Zustand (kein Senden, keine Rückfrage). */
export function teilwegVerwerfen() {
  /* Bis zum Neuladen geht nichts mehr hinaus — auch kein Voll-PUT des alten Stands über einen neu aufgesetzten. */
  neuLadenSperre = true;
  teil = null; teilRoh = null; offen = null; gescheitert = null;
  if (uhr) { clearTimeout(uhr); uhr = null; }
  speicherRuhePruefen();
}

/* ----------------------- Offline-Stempeln (WP-07) ------------------------
   Jedes Stempeln wird zuerst im Stempelpuffer des Geräts abgelegt
   (stempelpuffer.js: IndexedDB, sonst localStorage) und dann gesendet. Was
   nicht durchkommt, bleibt liegen, bis der Server quittiert — über Neustart
   und Abmelden hinweg. Gesendet wird nur, was der angemeldeten Person
   gehört (Inhaber), und nur mit ihrer Sitzung; Ereignisse einer anderen
   Person bleiben unberührt und unsichtbar.

   Wann gesendet wird: sofort beim Stempeln, beim Start der Anwendung, wenn
   das Netz zurückkommt (online), wenn die Anwendung wieder in den
   Vordergrund kommt (focus, visibilitychange) und solange etwas wartet nach
   der Wartezeit (2 s, 4 s … 5 min; bei 429/503 nach Retry-After). Die
   Hintergrundsynchronisation des Dienstarbeiters (Background Sync) wird
   bewusst nicht genutzt: Safari/iOS kennt sie nicht, und der Dienstarbeiter
   müsste dafür den Zugang selbst halten. Der Pflichtweg ist deshalb die
   geöffnete Anwendung. */
let pufferSpeicherP = null;
const pufferSpeicher = () => { if (!pufferSpeicherP) pufferSpeicherP = PUF.speicherWaehlen(); return pufferSpeicherP; };
const pufferBeobachter = new Set();
let pufferKette = Promise.resolve();
let pufferUhr = null;
let quittungsAbnehmer = null;
let fremdAbnehmer = null;
/* Von diesem Reiter selbst quittiert: kommt über quittungsAbnehmer in den Bestand (FIFO-Obergrenze). */
const SELBST_BESTAETIGT_MAX = 1000;
const selbstBestaetigt = new Set();
const merkeSelbstBestaetigt = (id) => {
  if (selbstBestaetigt.size >= SELBST_BESTAETIGT_MAX) selbstBestaetigt.delete(selbstBestaetigt.values().next().value);
  selbstBestaetigt.add(id);
};

/** Der Inhaber der angemeldeten Sitzung — oder null (abgemeldet, ohne Person, alter Server). */
export const stempelInhaber = () => (zugang && zugang.inhaber) || null;

/** Die eigenen Ereignisse (wartend, bestätigt, abgelehnt), in Erfassungsreihenfolge. */
export async function stempelEreignisse() {
  const inhaber = stempelInhaber();
  if (!inhaber) return [];
  try {
    const liste = await PUF.ereignisseVon(await pufferSpeicher(), inhaber);
    return inhaber === stempelInhaber() ? liste : [];
  } catch { return []; }
}

/** Wie viele eigene Stempel warten noch auf das Netz? (Hinweis beim Abmelden) */
export const stempelWartendAnzahl = () => PUF.vorlaeufige().filter((e) => e && e.zustand === "wartet").length;

/** Wird der Puffer dauerhaft gespeichert (IndexedDB/localStorage)? Sonst ginge er beim Neustart verloren. */
export async function stempelPufferDauerhaft() {
  try { return (await pufferSpeicher()).dauerhaft; } catch { return false; }
}

/** Bei jeder Änderung des Puffers benachrichtigt werden. Gibt die Abmeldung zurück. */
export function stempelBeobachten(fn) {
  pufferBeobachter.add(fn);
  return () => pufferBeobachter.delete(fn);
}

async function stempelPufferMelden() {
  const inhaber = stempelInhaber();
  const liste = inhaber ? await stempelEreignisse() : [];
  // Eine alte IndexedDB-Antwort darf weder die Anzeige noch den Timer
  // des inzwischen angemeldeten Inhabers ersetzen.
  if (inhaber !== stempelInhaber()) return null;
  PUF.vorlaeufigeSetzen(liste);
  for (const f of pufferBeobachter) { try { f(liste); } catch { /* Anzeige */ } }
  return liste;
}

async function ereignisSenden(ev) {
  if (!token) return { status: 401, daten: null };
  /* Mandanten-/Sitzungswechsel im selben Reiter: Niemals ein Ereignis eines
     früheren Inhabers (inkl. Zeit/Koordinaten) unter fremder Sitzung absenden. */
  const aktuell = stempelInhaber();
  if (!aktuell || (ev && ev.inhaber && ev.inhaber !== aktuell)) {
    return { status: 409, daten: { code: "STEMPEL_FREMDE_SITZUNG" } };
  }
  const gesendet = token;
  /* Höchstens 20 Sekunden je Versuch: In einem schwachen Netz hängt eine
     Anfrage sonst minutenlang, und die Reihe dahinter wartet mit. Ein
     abgebrochener Versuch ist ein vorübergehender Fehler — dieselbe Kennung
     kommt wieder, der Server macht trotzdem nur einen Stempel daraus. */
  const ab = typeof AbortController !== "undefined" ? new AbortController() : null;
  const uhr = ab ? setTimeout(() => ab.abort(), 20000) : null;
  let a;
  let d = null;
  try {
    a = await fetch("/api/stempeln", { method: "POST", headers: kopf(),
      body: JSON.stringify(PUF.rumpfFuer(ev, new Date(), { mitHinweisen: !zeitPlausibilitaetAbgemeldet() })),
      ...(ab ? { signal: ab.signal } : {}) });
    kontaktMerken(a);
    /* Die Grenze gilt auch für den Rumpf: Bliebe er aus, stünde die Reihe bis zum Neuladen. */
    try { d = await a.json(); } catch (e) { if (ab && ab.signal.aborted) throw e; /* leere Antwort */ }
  } finally { if (uhr) clearTimeout(uhr); }
  /* 401 beendet die Sitzung wie bei jedem Aufruf — nur, wenn der Puffer das Neuladen überlebt. */
  if (a.status === 401 && (await pufferSpeicher()).dauerhaft) sitzungEndet(gesendet);
  return { status: a.status, daten: d, warteMs: PUF.retryAfterMs(a.headers.get("retry-after")) };
}

/** Nächsten Versuch planen, solange etwas wartet. */
function pufferPlanen(liste) {
  if (!liste) return;
  if (pufferUhr) { clearTimeout(pufferUhr); pufferUhr = null; }
  const wartend = liste.filter((e) => e.zustand === "wartet");
  if (!wartend.length || !stempelInhaber()) return;
  const naechst = Math.min(...wartend.map((e) => e.naechsterVersuchAm || 0));
  const in_ = Math.max(1000, Math.min(PUF.WARTEN_MAX_MS, naechst - Date.now()));
  pufferUhr = setTimeout(() => { stempelSenden().catch(() => {}); }, in_);
}

/**
 * Die eigenen wartenden Stempel senden. Läufe in diesem Reiter stehen
 * hintereinander; zwischen Reitern trennt die Web-Locks-Schnittstelle, wo
 * es sie gibt — und wo nicht, sorgt der Server dafür, dass dasselbe
 * Ereignis nur einen Stempel ergibt. `sofort`: Wartezeiten aufheben (die
 * Person hat gerade gestempelt, oder das Netz ist zurück).
 */
export function stempelSenden({ sofort = false } = {}) {
  const lauf = pufferKette.then(async () => {
    const inhaber = stempelInhaber();
    if (!inhaber) return { ergebnisse: {}, angehalten: "ohne-inhaber" };
    const sp = await pufferSpeicher();
    const wartetHier = new Set(PUF.vorlaeufige().filter((e) => e && e.zustand === "wartet").map((e) => e.id));
    /* Quittungen eines Laufs gesammelt an die Oberfläche — ein Nachladen
       statt eines je Stempel (Review L6). */
    const quittungen = [];
    const arbeit = async () => {
      if (sofort)
        for (const e of await PUF.ereignisseVon(sp, inhaber))
          if (e.zustand === "wartet" && e.naechsterVersuchAm) await sp.setzen({ ...e, naechsterVersuchAm: 0 });
      return PUF.abarbeiten(sp, inhaber, ereignisSenden,
        { beiQuittung: (ev, daten) => { merkeSelbstBestaetigt(ev.id); quittungen.push({ ev, daten }); } });
    };
    const locks = typeof navigator !== "undefined" && navigator.locks;
    const erg = locks && typeof locks.request === "function"
      ? await locks.request("centric-stempelpuffer", arbeit) : await arbeit();
    const liste = await stempelPufferMelden();
    if (!liste || stempelInhaber() !== inhaber) return erg;
    /* Abgemeldet ohne dauerhaften Puffer: kein Zeitgeber (sonst 401 im Sekundentakt); nach der Anmeldung sendet lies(). */
    if (sp.dauerhaft || erg.angehalten !== "abgemeldet") pufferPlanen(liste);
    if (quittungen.length && quittungsAbnehmer && stempelInhaber() === inhaber) { try { quittungsAbnehmer(quittungen); } catch { /* Anzeige */ } }
    /* Von einem anderen Reiter bestätigt: keine eigene Quittung, der eigene Bestand kennt den Stempel womöglich nicht.
       Gemeldet im Vordergrund/bei Netz (sofort) oder wenn er hier eben noch wartete — nie aus dem Lauf nach lies(),
       sonst könnten sich Nachladen und Senden im Kreis rufen. */
    const fremd = stempelInhaber() === inhaber
      ? liste.filter((e) => e.zustand === "bestaetigt" && !selbstBestaetigt.has(e.id) && (sofort || wartetHier.has(e.id)))
      : [];
    if (fremd.length && fremdAbnehmer) { try { fremdAbnehmer(fremd); } catch { /* Anzeige */ } }
    return erg;
  });
  pufferKette = lauf.catch(() => {});
  return lauf;
}

/**
 * Ein Stempeln ablegen. Gibt das Ereignis zurück — oder null, wenn der
 * Inhaber unbekannt ist (dann stempelt die Oberfläche wie bisher direkt).
 */
export async function stempelErfassen(datum, art, koord, pause = null) {
  const inhaber = stempelInhaber();
  if (!inhaber) return null;
  /* Nicht unter der Sendesperre: Ein hängender Sendeversuch darf das
     Ablegen eines neuen Stempels nicht aufhalten. Jedes Ereignis liegt unter
     eigenem Schlüssel (IndexedDB; im Rückfall je Ereignis ein
     localStorage-Feld), zwei Reiter überschreiben sich also nichts. */
  const ev = await PUF.erfassen(await pufferSpeicher(), { art, datum, koord, positionGrund: koord && koord.grund, inhaber, pause,
    offline: typeof navigator !== "undefined" && navigator.onLine === false, kontakt: kontaktHinweise() });
  await stempelPufferMelden();
  return ev;
}

/** Ein abgelehntes Ereignis erneut senden — auf ausdrücklichen Wunsch. */
export async function stempelErneut(id) {
  const ok = await PUF.erneutSenden(await pufferSpeicher(), id, stempelInhaber());
  if (ok) await stempelSenden({ sofort: true });
  return ok;
}

/** Ein abgelehntes oder bestätigtes Ereignis zur Kenntnis nehmen. Wartende bleiben. */
export async function stempelVerwerfen(id) {
  const ok = await PUF.verwerfen(await pufferSpeicher(), id, stempelInhaber());
  await stempelPufferMelden();
  return ok;
}

/**
 * Senden bei Start, Netz und Vordergrund einrichten. `beiQuittung(liste)`
 * bekommt je Sendelauf die bestätigten Stempel ([{ ev, daten }]) — auch die
 * im Hintergrund gesendeten. `beiFremd(ereignisse)` bekommt die von einem anderen Reiter bestätigten.
 * Gibt eine Funktion zum Abbauen zurück.
 */
export function stempelSyncEinrichten(beiQuittung, beiFremd) {
  quittungsAbnehmer = beiQuittung || null;
  fremdAbnehmer = beiFremd || null;
  if (typeof window === "undefined") return () => {};
  const los = () => { stempelSenden({ sofort: true }).catch(() => {}); };
  const sichtbar = () => { if (document.visibilityState === "visible") los(); };
  window.addEventListener("online", los);
  window.addEventListener("focus", los);
  document.addEventListener("visibilitychange", sichtbar);
  los();
  return () => {
    window.removeEventListener("online", los);
    window.removeEventListener("focus", los);
    document.removeEventListener("visibilitychange", sichtbar);
    if (quittungsAbnehmer === beiQuittung) quittungsAbnehmer = null;
    if (fremdAbnehmer === beiFremd) fremdAbnehmer = null;
    if (pufferUhr) { clearTimeout(pufferUhr); pufferUhr = null; }
  };
}

/* ------------------------------ Schreiben -------------------------------- */
/**
 * Schreibt verzögert. Mehrere Änderungen kurz hintereinander werden zu einem
 * einzigen Aufruf zusammengefasst — sonst ginge bei jedem Tastendruck ein
 * Netzaufruf hinaus.
 *
 * onKonflikt wird gerufen, wenn jemand anderes inzwischen gespeichert hat;
 * onFachbefunde, wenn der Server warnende Befunde bestätigt haben will (WP-22).
 * Die Anwendung entscheidet dann, was geschieht — stillschweigend überschreiben
 * wäre die schlechteste aller Möglichkeiten.
 */
export function schreib(bestand, { durch, onKonflikt, onFehler, onGespeichert, onFachbefunde, onServerstand, sofort,
  onTeilLage, onTeilLokal, onNachtrag } = {}) {
  /* onNachtrag(lage): W196 — der Server verlangt für vergangene Zellen einen Plan-Nachtrag (409 ABWEICHUNG_VERGANGEN, nur mit
     CENTRIC_PLAN_NACHTRAG); die Oberfläche fragt je Zelle nach dem Grund und ruft nachtragSenden. Kein Konflikt. */
  /* onTeilLage(zustand): Konfliktfrage oder „neu laden" auf dem Teilweg (WP-48.5); onTeilLokal(bestand): der Teilweg
     hat den lokalen Stand neu aufgesetzt, die Oberfläche übernimmt ihn. Ohne Teilweg werden beide nie gerufen. */
  if (neuLadenSperre) { unbestaetigt(bestand); return Promise.resolve(); }   // WP-48.5: nach Sicherung als Datei, vor dem Neuladen
  if (onFehler) letzteOnFehler = onFehler;
  /* Delta-Review #381 (10): nach dem Verwerfen einer fremden Sitzung nichts mehr annehmen, bis neu geladen ist. */
  if (fremdSperre) {
    unbestaetigt(bestand);
    if (onFehler) { try { onFehler(FREMD_LAGE()); } catch { /* Anzeige */ } }
    return Promise.resolve({ ok: false, gesperrt: true });
  }
  /* Review #350: nach einem Löschlauf nichts mehr senden (ohne Teilweg nie gesetzt). */
  if (neuLadenPflicht) {
    unbestaetigt(bestand);
    pflichtAufnehmen({ bestand, durch, onKonflikt, onFehler, onGespeichert, onFachbefunde, onServerstand, onTeilLage, onTeilLokal, onNachtrag });
    return Promise.resolve({ ok: false, gesperrt: true });
  }
  /* Review #350 M2: die Vorgabe „voll“ hängt am Auftrag; ein neuerer Auftrag, der einen wartenden ersetzt, übernimmt sie.
     Wartende Sofortaufträge (z. B. Steuerung/Planer-Bestätigung) verlieren weder ihre Rückrufe noch ihren Sofortstatus,
     wenn ein verzögertes Auto-Speichern `offen` unmittelbar danach ersetzt. */
  const vorOffen = offen;
  const kette = (a, b) => (a && b && a !== b ? (...x) => { try { a(...x); } catch { /* egal */ } return b(...x); } : (b || a));
  const erhalteSofort = !!(vorOffen && vorOffen.sofort);
  const sofortJetzt = !!(sofort || erhalteSofort);
  const vorgaben = vorgabenAus(vorOffen, gescheitert && gescheitert.auftrag,
    { vollGewuenscht: vollEinmal, loeschlaufSpeichern: loeschlaufEinmal });
  vollEinmal = false; loeschlaufEinmal = false;
  offen = {
    bestand, durch,
    onKonflikt: erhalteSofort ? kette(vorOffen.onKonflikt, onKonflikt) : (onKonflikt || (vorOffen && vorOffen.onKonflikt)),
    onFehler: erhalteSofort ? kette(vorOffen.onFehler, onFehler) : (onFehler || (vorOffen && vorOffen.onFehler)),
    onGespeichert: kette(vorOffen && vorOffen.onGespeichert, onGespeichert),
    onFachbefunde: onFachbefunde || (vorOffen && vorOffen.onFachbefunde),
    onServerstand: onServerstand || (vorOffen && vorOffen.onServerstand),
    onTeilLage: erhalteSofort ? kette(vorOffen.onTeilLage, onTeilLage) : (onTeilLage || (vorOffen && vorOffen.onTeilLage)),
    onTeilLokal: onTeilLokal || (vorOffen && vorOffen.onTeilLokal),
    onNachtrag: onNachtrag || (vorOffen && vorOffen.onNachtrag),
    sofort: sofortJetzt,
    ...vorgaben,
  };
  letzterBestand = bestand;
  if (uhr) clearTimeout(uhr);
  if (sofortJetzt) return jetztSchreiben();
  uhr = setTimeout(jetztSchreiben, WARTE);
  return Promise.resolve();
}

/* Ausnahmeweg Art. 16/17/18 (WP-19.0, zweiter Opus-Review): Die Angabe geht mit jedem Schreibvorgang
   hinaus, dessen Bestand die Änderung enthält (erkennt), und hängt am Auftrag (auftrag.ausnahme) — eine
   Wiederholung nach Netz-, Server- oder Sitzungsfehler (nochmalSchreiben) schickt sie erneut mit.
   Verworfen wird sie erst, wenn der Server annimmt (200), oder wenn er abweist (403, 409): Dann wird die
   lokale Änderung zurückgenommen — die Lage „ausnahmeZurueck" verlangt Neuladen (dritter Review F2;
   vorher war sie schon vor dem Senden verbraucht, und jeder Fehlschlag endete in „nur lesbar").
   Im lokalen Stand steht sie nie (sonst ginge sie mit jedem späteren Speichern wieder mit, H1). */
let einmalig = null;
/* Vierter Review N-2: Angaben, die gerade in einem Auftrag unterwegs sind bzw. schon angenommen wurden. */
const angabenUnterwegs = new WeakSet();
const angenommeneAngaben = new WeakSet();
/** @param {any} mandantId @param {any} angabe @param {(m: any) => boolean} erkennt */
export function ausnahmeMitschicken(mandantId, angabe, erkennt) { einmalig = { mandantId, angabe, erkennt }; }

/* Der letzte Schreibversuch, der nicht durchkam.

   Vorher wurde er weggeworfen: Bei einer abgelaufenen Sitzung kehrte
   jetztSchreiben() wortlos zurück, und die Arbeit war fort. Das trifft
   nicht selten — eine Sitzung endet nach dreißig Minuten Untätigkeit. Wer
   den Monatsplan offen stehen lässt, telefoniert, dann eine Schicht
   umträgt, hatte ohne diesen Zwischenspeicher nichts mehr davon.

   Er liegt im Arbeitsspeicher, nicht im Browser-Speicher. Ein Bestand kann
   mehrere Megabyte groß sein, und localStorage ist auf fünf begrenzt —
   ein halb geschriebener Bestand dort wäre schlimmer als keiner. */
let gescheitert = null;

/** Gibt es Arbeit, die nicht durchkam? */
export const ausstehend = () => (gescheitert ? { ...gescheitert.lage } : null);

/** Was nach einem gelungenen Speichern von der Leiste „Nicht gespeichert“ bleibt. Eine Regelsperre ist damit korrigiert
    (W9-B7). Eine Netz- oder Serverstörung ist erledigt, sobald nichts mehr aussteht — auch wenn das erneute Senden nicht
    aus der Leiste kam (Antrag im Blatt). Das gilt auch für „sperre“ (503 mit Erklärung: vorübergehend). Andere Lagen bleiben. */
export const lageNachSpeichern = (lage) => (lage && (lage.art === "regel"
  || (["netz", "server", "unbekannt", "abgewiesen", "zuViel", "zuGross", "sperre"].includes(lage.art) && !gescheitert)) ? null : lage);

let nochmalLauf = null;
/** Nimmt den letzten gescheiterten Versuch noch einmal auf. */
export async function nochmalSchreiben() {
  /* Parallele Aufrufe teilen sich denselben Wiederholungslauf, damit weder doppelt gesendet noch vorschnell `nichts: true` gemeldet wird. */
  if (nochmalLauf) return nochmalLauf;
  const lauf = (async () => {
    /* Läuft schon ein neuerer Schreibvorgang, zuerst auf dessen Ende warten — sonst ginge der ältere gescheiterte Auftrag
       dahinter hinaus (zwei PUTs, der ältere Stand überschriebe den neueren). */
    while (laufend) await laufend.catch(() => {});
    if (vorgaengerVerworfen && !gescheitert) { vorgaengerVerworfen = false; return { ok: false, fremd: true }; }
    if (!gescheitert) return { ok: true, nichts: true };
    /* Review #350 H1: Ein Auftrag von vor einem Löschlauf geht nie mehr hinaus (er enthielte Gelöschtes). */
    if (neuLadenPflicht || gescheitert.gesperrt) return { ok: false, gesperrt: true };
    const a = gescheitert;
    gescheitert = null;
    /* Ein neuerer wartender Auftrag (offen) enthält die gescheiterte Änderung bereits — nie durch den älteren ersetzen. */
    if (offen) {
      Object.assign(offen, vorgabenAus(offen, a.auftrag));
      if (uhr) { clearTimeout(uhr); uhr = null; }
    } else offen = a.auftrag;
    vorgaengerVerworfen = false;
    await jetztSchreiben();
    /* B-L4c: Angemeldet hat sich eine andere Sitzung (anderer Inhaber) — die Eingaben der vorherigen sind verworfen. */
    if (vorgaengerVerworfen) { vorgaengerVerworfen = false; return { ok: false, fremd: true }; }
    return { ok: !gescheitert };
  })();
  nochmalLauf = lauf;
  try {
    return await lauf;
  } finally {
    if (nochmalLauf === lauf) nochmalLauf = null;
  }
}

/* W196 (F31 b, Oberfläche): Gründe des Plan-Nachtrags je Zelle („<person>|<tag>“ → Grund). Gesetzt nur über nachtragSenden,
   nach einer Absage 409 ABWEICHUNG_VERGANGEN (die es nur mit CENTRIC_PLAN_NACHTRAG gibt) — sonst null, und kein Rumpf trägt
   `nachtrag` (Voll-PUT und Teilweg wie bisher). Geht mit jedem Schreibvorgang hinaus, bis der Server annimmt (200), und
   wird beim Verwerfen mit verworfen. Im Arbeitsspeicher, nie im Bestand. */
let planNachtrag = null;

/** W196: Absage ABWEICHUNG_VERGANGEN (Voll-PUT und Teilweg): Auftrag ausstehend halten, Lage melden (onNachtrag, sonst onFehler). */
function nachtragAbgewiesen(auftrag, daten) {
  gescheitert = { auftrag, lage: nachtragLage(daten) };
  const lage = { ...gescheitert.lage };
  try { if (auftrag.onNachtrag) auftrag.onNachtrag(lage); else if (auftrag.onFehler) auftrag.onFehler(lage); } catch { /* Anzeige */ }
}

/**
 * W196: Den abgewiesenen Auftrag mit Plan-Nachtrag erneut senden. `eingabe`: Grund je Zelle der Absage (Pflicht für jede
 * Zelle; getrimmt, auf 200 Zeichen gekürzt). Fehlt einer, geht nichts hinaus ({ ok: false, unvollstaendig: true }).
 * @param {Record<string, unknown>} eingabe
 */
export async function nachtragSenden(eingabe) {
  if (!gescheitert || !gescheitert.lage || gescheitert.lage.art !== "nachtrag") return { ok: false, nichts: true };
  const g = nachtragGruende(gescheitert.lage.zellen, eingabe);
  if (!g) return { ok: false, unvollstaendig: true };
  const zusammen = { ...(planNachtrag || {}), ...g };
  planNachtrag = Object.fromEntries(Object.entries(zusammen).slice(-NACHTRAG_ZELLEN_MAX));
  return nochmalSchreiben();
}

/** Der ausstehende Bestand, um ihn notfalls als Datei zu sichern. */
export const ausstehenderBestand = () => {
  if (!gescheitert) return null;
  if (!neuLadenPflicht) return gescheitert.auftrag.bestand;
  /* Review #350: nach einem Löschlauf mit Hinweis — und mit dem jüngsten Stand, falls danach noch eingegeben wurde. */
  return { hinweis: "Enthält den Stand von VOR dem Löschlauf. Gelöschtes bitte nicht wieder einspielen.",
    ausstehend: gescheitert.auftrag.bestand,
    ...(pflichtZuletzt && pflichtZuletzt !== gescheitert.auftrag.bestand ? { zuletzt: pflichtZuletzt } : {}) };
};

/** Verwirft ihn — nur auf ausdrückliche Ansage. */
export const ausstehendVerwerfen = () => { gescheitert = null; planNachtrag = null; regelMelden(); };
/** Review #354 (Auflage 3): Verwerfen vor dem Neuladen — den gescheiterten UND den wartenden Auftrag. Sonst schickte
    beforeunload eine Eingabe aus der Wartezeit noch per keepalive hinaus und der Browser fragte „Seite verlassen?",
    obwohl verworfen wurde. Ein schon laufender Vorgang bleibt unberührt. Nur auf ausdrückliche Ansage. */
export function allesAusstehendeVerwerfen() {
  gescheitert = null;
  planNachtrag = null;
  offen = null;
  if (uhr) { clearTimeout(uhr); uhr = null; }
  regelMelden();
  speicherRuhePruefen();
}

/* Konfliktsperre (Folgepaket aus dem Review von #365, docs/acc45/WP-48-GB-ANALYSE.md §6 Restrisiko 2). Vorher übernahm
   speicher.js nach einem 409 sofort den ETag der Absage. Jede danach gesendete Eingabe (wartend im Zeitgeber, in der
   Schreibkette hinter dem abgewiesenen Auftrag, „Noch einmal senden", eine Eingabe bei offenem oder mit „Später
   entscheiden" geschlossenem Dialog, das Senden beim Schließen) ging mit diesem ETag hinaus. Der Server schreibt bei
   aktuellem ETag ohne Abgleich (server/lib/bestand.mjs) — die fremde Änderung war still weg.
   Jetzt hält speicher.js nach dem 409 an: Nichts geht hinaus, der jüngste Auftrag bleibt ausstehend (Lage
   „konfliktOffen", als Datei zu sichern), bis die Oberfläche entscheidet. Mit Teilweg in der Sitzung gilt weiter
   vollSperre (Review #348), diese Sperre wird dort nie gesetzt. */
const konfliktLageText = () => ({ art: "konfliktOffen", text: "Gleichzeitig bearbeitet — erst entscheiden.", status: 409,
  zeit: new Date().toISOString() });
/** Die Absage (409) des ungelösten Konflikts für das Konfliktfenster, sonst null. */
export const konfliktLage = () => (konfliktSperre ? konfliktSperre.daten : null);
/** Review #382 A-a: Konfliktsperre ohne gültige Absage (nach einer Anmeldung ohne bekannten Inhaber verworfen) — dann
    gibt es nichts zu entscheiden; der Ausweg ist sichern und verwerfen/neu laden. */
export const konfliktOhneAbsage = () => !!konfliktSperre && !konfliktSperre.daten;
/**
 * Den Konflikt entscheiden. „meins": der Stand der Oberfläche soll den Stand des Servers ersetzen (danach schickt die
 * Oberfläche ihn mit schreib). „server": die Oberfläche hat den Stand aus der Absage übernommen (automatische Lösung,
 * WP-48-GB). In beiden Fällen gehört ab jetzt der ETag der Absage zum lokalen Stand; der ausstehende Auftrag ist überholt.
 * Gibt false zurück, wenn kein Konflikt offen ist.
 * @param {"meins"|"server"} _wahl
 */
export function konfliktLoesen(_wahl) {
  if (!konfliktSperre) return false;
  if (konfliktSperre.etag !== undefined && konfliktSperre.etag !== null) etag = konfliktSperre.etag;
  if (konfliktSperre.daten && konfliktSperre.daten.bestand) gelesen = konfliktSperre.daten.bestand;
  konfliktSperre = null;
  gescheitert = null;
  return true;
}
/** Während der Konfliktsperre: den Auftrag nicht senden, sondern als ausstehend halten und melden. */
function konfliktHalten(auftrag) {
  gescheitert = { auftrag, lage: konfliktLageText() };
  if (auftrag.onFehler) { try { auftrag.onFehler(gescheitert.lage); } catch { /* Anzeige */ } }
}

/* P2-12 (Folgepunkt (1) Review #344): 422 UNGUELTIGER_KALENDERTAG des Servers (gestalt.kalendertagFehler). Gespeichert
   wurde nichts. Die Lage nennt den Bereich (aus `feld`, z. B. „mandanten[0].erfassung") und den Text des Servers
   („Den Kalendertag 2026-02-30 gibt es nicht. Es wurde nichts geändert.").
   Bewusst KEIN Zurücknehmen genau dieses einen Eintrags im lokalen Stand: `feld` nennt bei erfassung/abweichungen den
   Schlüssel nicht, und der Index bei Listen zählt in der Liste NACH der Rechtezusammenführung des Servers (für
   Beschäftigte und Schichtverantwortung eine andere als die lokale). Den gespeicherten Wert eines geänderten Alteintrags
   kennt der Client nicht sicher — ein Zurücknehmen könnte einen gespeicherten Eintrag löschen (neuer Datenverlustweg).
   Der Ausweg ist der bestehende: als Datei sichern, dann verwerfen und neu laden (alle ausstehenden Änderungen). */
const KALENDERTAG_CODE = "UNGUELTIGER_KALENDERTAG";
const KALENDERTAG_BEREICHE = Object.freeze({ erfassung: "Zeiterfassung (Ist-Zeiten)", abweichungen: "Dienstplan (Einteilungen)",
  abwesenheiten: "Abwesenheiten", anfragen: "Anträge", ausschreibungen: "Ausschreibungen", krankmeldungen: "Krankmeldungen" });
/** Feld und Text der Absage an den Fehler hängen (nur Zeichenketten, gekürzt). @param {any} f @param {any} d */
function kalendertagAngaben(f, d) {
  if (d && typeof d.feld === "string") f.feld = d.feld.slice(0, 200);
  if (d && typeof d.text === "string") f.text = d.text.slice(0, 500);
}
/* IMP-6 Oberfläche: Absagen zu Schichtmodellen und Zuordnungen, erkannt nur am stabilen Code des Servers — nie am Text.
   422 MODELL_VERKUERZT_VERSATZ trägt Code, Feld und Text; die inhaltlichen 403 aus der Rechtekette (Überschneidung,
   rückwirkend, Modell noch verwendet, Dienstart noch im Modell …) tragen SCHICHTMODELL_<Prüfcode>
   (Serverbibliothek der Schichtzuordnung: SCHICHTMODELL_CODE_PRAEFIX, schichtmodellAbsageCode). Eine 403 ohne diesen Code
   (älterer Server) bleibt wie bisher „keinRecht“ mit der Begründung (fail-safe). Kein Rollenproblem, und „Noch einmal
   senden“ hülfe nicht (derselbe Stand). */
const SCHICHTMODELL_CODE = "MODELL_VERKUERZT_VERSATZ";
const SCHICHTMODELL_PRAEFIX = "SCHICHTMODELL_";
/** Ist der Code einer 403 eine inhaltliche Absage zu Schichtmodellen? @param {unknown} code */
export const istSchichtmodellCode = (code) => typeof code === "string" && code.length <= 60
  && code.startsWith(SCHICHTMODELL_PRAEFIX) && /^[A-Z_]+$/.test(code);

/** Bereich zu einem Feld des Servers („mandanten[0].abwesenheiten[2].bis" → „Abwesenheiten"), sonst null. */
export function kalendertagBereich(feld) {
  const m = typeof feld === "string" ? /^mandanten\[\d+\]\.([a-z]+)/.exec(feld) : null;
  return m && Object.prototype.hasOwnProperty.call(KALENDERTAG_BEREICHE, m[1]) ? KALENDERTAG_BEREICHE[m[1]] : null;
}

/** Woran lag es? Danach richtet sich, was zu tun ist. */
function fehlerart(e, status) {
  if (e && e.message === "nicht-angemeldet") return "abgemeldet";
  /* Ein Stempel ist ein Beleg (WP-06): Die Kopie widerspricht dem gespeicherten Stand — kein Rollenproblem,
     sondern ein veralteter Bestand. Der Rat ist „neu laden", nicht „Rolle prüfen". */
  if (status === 403 && e && e.code === "STEMPEL_UNVERAENDERLICH") return "stempelStand";
  if (status === 403 && e && istSchichtmodellCode(e.code)) return "schichtmodell";
  /* Befund 5 (W1-Livelauf 2026-12-03): Eine sperrende Regel (Ruhezeit, Schutz …) ist kein Rollenproblem. Erkannt nur am
     Code; ohne ihn (älterer Server) bleibt es „keinRecht“ mit Begründung. */
  if (status === 403 && e && e.code === REGEL_SPERRE_CODE) return "regel";
  /* W78 F4 (Opus 3d): die eigene Ist-Zeit im Stapel (403 SELBSTKORREKTUR) oder die Zeit von Leitung/Planung durch eine zu neue
     Person (403 ENTSCHEIDENDE_NEU) — keine Rollenfrage; der Grund des Servers („Eigene Zeit: bitte Korrektur beantragen …“)
     steht in der Leiste. Gespeichert wurde nichts, auch keine andere Zeile. */
  if (status === 403 && e && (e.code === "SELBSTKORREKTUR" || e.code === "ENTSCHEIDENDE_NEU")) return "regel";
  /* W1-Livelauf: abgeschlossene Übergabe (E-11) oder Dienstbuch (M-8) — der Eintrag ist fest, nicht die Rolle fehlt. */
  if (status === 403 && e && eintragFestFehler(e.code)) return "eintragFest";
  if (status === 403 && e && e.code === MODUL_WIRKT_NICHT_CODE) return "modulAus";
  /* Stabilisierung 15.12.: Ein abgeschlossener Monat ist keine Rollenfrage — erst nach dem Wiederöffnen durch die Leitung. */
  if (status === 403 && e && e.code === MONAT_ABGESCHLOSSEN_CODE) return "monatAbgeschlossen";
  if (status === 403) return "keinRecht";
  if (status === 413) return "zuGross";
  /* P2-12 (Folgepunkt (1) Review #344): Ein Eintrag mit einem Kalendertag, den es nicht gibt (2026-02-30) — keine
     unbekannte Störung, und „Noch einmal senden" hülfe nicht (derselbe Stand, dasselbe 422). */
  if (status === 422 && e && e.code === KALENDERTAG_CODE) return "kalendertag";
  if (status === 422 && e && e.code === SCHICHTMODELL_CODE) return "schichtmodell";
  /* WP-22 (Review B zu #631): geänderte Mindestruhezeit außerhalb 11–24 h — derselbe Stand scheiterte wieder. */
  if (status === 422 && e && e.code === RUHEZEIT_UNGUELTIG_CODE) return "ruhezeit";
  /* Stabilisierung 15.12.: 503 mit Erklärung des Servers. Last (Wartehinweis): gleich wie 429, nichts ist geschrieben. Sperre
     des Widerrufstands, zu großer Betrieb, nicht lesbarer Bestand u. a.: „Der Server hat die Änderung nicht angenommen“ mit
     dem Grund — nicht „ein Fehler auf der Gegenseite, ein zweiter Versuch hilft oft“. Ohne Erklärung (Proxy, Neustart) bleibt „server“. */
  if (status === 503 && e && LAST_CODES.includes(e.code)) return "zuViel";
  if (status === 503 && e && (e.code || e.erklaert503)) return "sperre";
  if (status && status >= 500) return "server";
  /* N14-REST: jede weitere Absage zum Inhalt (Personalnummer, Startsaldo, ungültiger Wert) trägt den Grund des Servers;
     429 geht später noch einmal. Ein 409 mit fremdem Stand kommt hier nie an (Konfliktweg). */
  if (status === 429) return "zuViel";
  if (status === 400 || status === 409 || status === 422) return "abgewiesen";
  if (e && (e.name === "AbortError" || e.name === "TimeoutError")) return "netz";   // Zeitgrenze (B-2)
  if (e && e.teilNetz) return "netz";   // WP-48.5: Teilweg ohne Antwort (Ausgang unklar)
  if (e && (e.name === "TypeError" || /fetch|network|Failed to fetch/i.test(String(e.message))))
    return "netz";
  return "unbekannt";
}

/** E1 (Review #397), B-P3-Paket: Begründung einer 403 (`text` der Absage, etwa „Einteilung am … nicht möglich:
    Ruhezeit …"). Nur was der Server dieser Sitzung ohnehin sendet (er hält Fremdes dort schon neutral), nur als
    Zeichenkette, gekürzt; angezeigt als Text. Gilt für Voll-PUT, Teilweg und Ausnahmeweg. Sonst null. */
function grund403(status, daten) {
  if (status !== 403 || !daten || typeof daten.text !== "string" || !daten.text.trim()) return null;
  return daten.text.trim().slice(0, 500);
}

/* W9-B7: Eine Regelsperre (403 REGEL_SPERRE) nennt den betroffenen Eintrag (`ziel`: Person der eigenen Änderung und
   Tag). Nur in gültiger Form übernommen (Tag JJJJ-MM-TT, Personenkennung kurz), sonst null — die Leiste zeigt den
   Grund dann ohne Markierung. Erkannt nur am Code, nie am Text: eine 403 ohne Code bleibt „keinRecht“. */
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
/** @param {any} daten @returns {{ personId: string, datum: string } | null} */
export function regelZiel(daten) {
  const z = daten && daten.ziel;
  if (!z || typeof z !== "object" || typeof z.datum !== "string" || !TAG_FORM.test(z.datum)) return null;
  if (!(typeof z.personId === "string" || typeof z.personId === "number")) return null;
  const pid = String(z.personId);
  return pid && pid.length <= 80 ? { personId: pid, datum: z.datum } : null;
}

/* W9-B7: Die gerade offene Regelsperre (Grund und betroffener Eintrag) für die Ansichten, die den Eintrag zeigen
   (Personaleinsatz). Sie gilt, solange der abgewiesene Auftrag aussteht: Nach dem nächsten gelungenen Speichern oder dem
   Verwerfen ist sie weg. Speichermodell Variante 2 (PUT und Teilweg atomar): nichts gespeichert, die Eingaben bleiben
   erhalten und lassen sich korrigieren — das nächste Speichern nimmt alle mit. */
const regelBeobachter = new Set();
let regelAbbild = { lage: null, wert: null };
let regelGemeldet = null;
/** @returns {{ text: string, ziel: { personId: string, datum: string } | null } | null} */
export function regelSperre() {
  const l = gescheitert && gescheitert.lage && gescheitert.lage.art === "regel" ? gescheitert.lage : null;
  if (regelAbbild.lage !== l) regelAbbild = { lage: l, wert: l ? { text: l.text, ziel: l.ziel || null } : null };
  return regelAbbild.wert;
}
/** @param {() => void} fn @returns {() => void} Abmelden */
export function regelSperreBeobachten(fn) {
  regelBeobachter.add(fn);
  return () => { regelBeobachter.delete(fn); };
}
function regelMelden() {
  const jetzt = regelSperre();
  if (jetzt === regelGemeldet) return;
  regelGemeldet = jetzt;
  for (const fn of [...regelBeobachter]) { try { fn(); } catch { /* Anzeige */ } }
}

/* Der laufende Schreibvorgang und passive Warter auf das Ende ausstehender Autosaves (speicherFertig). */
let laufend = null;
let schliessenLaeuft = 0;
const speicherWarter = new Set();
const speicherRuhig = () => !offen && !uhr && !laufend && !schliessenLaeuft;
function speicherRuhePruefen() {
  if (speicherRuhig() && speicherWarter.size) {
    const warter = [...speicherWarter];
    speicherWarter.clear();
    for (const fn of warter) { try { fn(); } catch { /* egal */ } }
  }
}
function jetztSchreiben(beimSchliessen) {
  if (!offen && uhr) { clearTimeout(uhr); uhr = null; }
  /* Vierter Review N-2: Schreibvorgänge laufen nacheinander. Ein zweiter, der mit dem alten ETag und
     derselben noch nicht verbrauchten Ausnahmeangabe losginge, bekäme einen 409 und löste einen
     falschen Alarm aus (die eigene Änderung würde verworfen). Er wartet auf den ersten und nimmt
     dann den neuen ETag; was er schreibt, holt er erst dann aus `offen`. */
  const vorher = laufend;
  const ausfuehren = (schliessen) => {
    const a = offen, ergebnis = schreibenAusfuehren(schliessen);
    return erwartet.size && a ? ergebnis.finally(() => { if (!offen) unbestaetigt(a.bestand); }) : ergebnis;
  };
  /* Fünfter Review B-3: Beim Schließen (beforeunload/visibilitychange) wartet nichts auf einen laufenden
     Request — der Seitentod käme vor dessen Antwort. Es geht sofort hinaus (keepalive); eine Ausnahmeangabe,
     die schon unterwegs ist, hängt dank angabenUnterwegs/angenommeneAngaben nicht doppelt an. */
  if (beimSchliessen && vorher) {
    schliessenLaeuft += 1;
    let sofort;
    try {
      sofort = ausfuehren(true);
    } catch (e) {
      schliessenLaeuft -= 1;
      speicherRuhePruefen();
      throw e;
    }
    sofort.finally(() => { schliessenLaeuft -= 1; speicherRuhePruefen(); }).catch(() => {});
    return sofort;
  }
  const lauf = vorher ? vorher.catch(() => {}).then(() => ausfuehren(beimSchliessen)) : ausfuehren(beimSchliessen);
  laufend = lauf;
  lauf.finally(() => { if (laufend === lauf) laufend = null; speicherRuhePruefen(); }).catch(() => {});
  return lauf;
}

/**
 * Wartet passiv, bis kein ausstehender oder laufender Autosave mehr offen ist (Timer, Warteschlange, Request,
 * inklusive parallelem keepalive-Schreibvorgang beim Schließen).
 * Erzwingt keinen vorzeitigen PUT, wirft nie und löst auch bei Fehler oder Konfliktsperre sauber auf.
 */
export function speicherFertig() {
  if (speicherRuhig()) return Promise.resolve();
  return new Promise((ok) => { speicherWarter.add(ok); });
}

/**
 * Schreibt, was noch aussteht, sofort — und wartet auf einen laufenden
 * Vorgang. Vor dem Stempeln: Der Server ändert den Bestand dabei selbst;
 * wartete noch eine eigene Änderung mit dem alten ETag, liefe sie danach
 * in einen 409. Scheitert sie, bleibt sie wie jeder gescheiterte Versuch
 * erhalten (ausstehend, nochmalSchreiben) — das Stempeln hängt nicht davon ab.
 */
export async function schreibenAbschliessen() {
  if (laufend) await laufend.catch(() => {});
  if (offen) {
    if (uhr) { clearTimeout(uhr); uhr = null; }
    await jetztSchreiben().catch(() => {});
  }
}

/**
 * Felder, die nur der Server schreibt (WP-16, Nachtrag H-neu-1): der Monatsabschluss und das eingefrorene
 * Ist abgeschlossener Monate. Der Server übernimmt sie beim Speichern nie (abschlussAusGespeichert) und
 * behandelt „nicht mitgeschickt" als unverändert. Mitgeschickt blähten sie jeden Speichervorgang auf —
 * das eingefrorene Ist wächst mit jedem abgeschlossenen Monat, der Server nimmt höchstens 6 MB an.
 */
export const SERVER_FELDER = Object.freeze(["istEingefroren", "monatsabschluss"]);
export function ohneServerFelder(bestand) {
  if (!bestand || typeof bestand !== "object" || !Array.isArray(bestand.mandanten)) return bestand;
  return { ...bestand, mandanten: bestand.mandanten.map((m) => {
    if (!m || typeof m !== "object") return m;
    const aus = { ...m };
    for (const f of SERVER_FELDER) delete aus[f];
    return aus;
  }) };
}

/* N14-REST: Kennung dieser Seite und laufende Nummer des Voll-PUT — damit erkennt der Server nach einer verlorenen
   Antwort den eigenen Vorgänger (server/lib/put-vermerk.mjs). Nur im Arbeitsspeicher: ein doppelter Reiter hat eine eigene. */
let seite = null;
let folge = 0;
const vorgangKopf = () => ({ "x-centric-vorgang": `${seite || (seite = anfrageKennung())}.${++folge}` });

/** Zufällige Anfragekennung für den Wiederholschutz des Teilwegs ([A-Za-z0-9_-], 24 Zeichen). */
const KENNUNG_ZEICHEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function anfrageKennung() {
  const b = new Uint8Array(24);
  const c = typeof globalThis !== "undefined" ? globalThis.crypto : null;
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => KENNUNG_ZEICHEN[x & 63]).join("");
}

/**
 * WP-48.5 Teil 2: ein Auftrag über den Teilweg (src/app/teilweg-steuerung.js). Rückgabe: `weiter` = mit dem Voll-PUT
 * fortfahren; `fehler` = wie ein gescheiterter Voll-PUT behandeln (NichtGespeichert, Wiederholen möglich).
 * @returns {Promise<{ weiter: boolean, status: number|null, fehler?: any }>}
 */
async function teilwegSchreiben(auftrag, beimSchliessen, vollGewuenscht, abbruch) {
  /* Läuft schon ein Teilweg-Auftrag (Schließen wartet nicht auf ihn): nicht dazwischen senden — der Zustand gehört
     dem laufenden. Der Auftrag bleibt ausstehend. */
  if (teilLaeuft) { if (!offen) offen = auftrag; return { weiter: false, status: null }; }
  teilLaeuft = true;
  /* Delta-Review #381 (8): Alle Runden des Teilwegs gehören zu der Anmeldung, mit der er begann. Wechselt sie, geht
     nichts mehr hinaus (wie abgewiesen), und eine Antwort für die alte Anmeldung wird nicht übernommen. */
  const fuerTeil = token;
  const andereAnmeldung = () => token !== fuerTeil;
  let r;
  try {
    r = await teilSpeichern(teil, {
      bestand: auftrag.bestand, neuester: () => letzterBestand, durch: auftrag.durch, sitzung: sitzungsAbdruck(token),
      neueKennung: anfrageKennung, beimSchliessen: !!beimSchliessen, vollGewuenscht, nachtrag: planNachtrag,   // W196
      senden: async (rumpf) => {
        /* Review #350: nach einem Löschlauf geht auch aus einem laufenden Auftrag nichts mehr hinaus (wie ohne Netz). */
        if (neuLadenPflicht) return { status: null, netz: true };
        if (andereAnmeldung()) return { status: 401, daten: {} };
        try {
          const a = await ruf("bestand/teile", { method: "POST", ...(beimSchliessen ? { keepalive: true } : {}),
            ...(abbruch ? { signal: abbruch.signal } : {}), headers: schichtfolgeKopf(), body: JSON.stringify(rumpf) });
          /* Für die jetzige Anmeldung ist der Ausgang unklar (gesendet wurde unter der vorherigen). */
          if (andereAnmeldung()) return { status: null, netz: true };
          return { status: a.status, daten: a.daten || {} };
        } catch (e) {
          /* 401: abgewiesen, bevor etwas geschrieben wurde. Sonst ist der Ausgang unklar (Netz, Zeitgrenze). */
          if (e && e.message === "nicht-angemeldet") return { status: 401, daten: {} };
          return { status: null, netz: true };
        }
      },
      holen: async () => {
        if (neuLadenPflicht) return { status: null, netz: true };
        if (andereAnmeldung()) return { status: 401, daten: {} };
        try {
          const a = await ruf("bestand", abbruch ? { signal: abbruch.signal } : {});
          if (andereAnmeldung()) return { status: 401, daten: {} };
          return { status: a.status, daten: a.daten, ausSpeicher: a.ausSpeicher };
        } catch (e) {
          if (e && e.message === "nicht-angemeldet") return { status: 401, daten: {} };
          return { status: null, netz: true };
        }
      },
      /* Neu aufgesetzt: frische Sicht plus eigene ausstehende Segmente. Sofort übernehmen (vor dem Senden), damit
         spätere Eingaben auf dem neuen Stand aufbauen; ein wartender älterer Auftrag ist darin enthalten. */
      uebernehmen: (b, e) => {
        letzterBestand = b;
        /* Nur nach einem frischen GET (mit ETag) gehören ETag und lokaler Stand wieder zusammen. Eine Zusammenführung nach
           409 (B-TW1, ohne ETag) ist kein gelesener Stand: die Sperre des Voll-PUT bleibt, wie sie ist. */
        if (e !== undefined) { vollSperre = false; if (e !== null) etag = e; }
        if (offen) {
          /* Review #350 M2: Der wartende Auftrag geht in diesem auf — seine Vorgabe „voll“ auch. */
          Object.assign(auftrag, vorgabenAus(offen));
          offen = null; if (uhr) { clearTimeout(uhr); uhr = null; }
        }
        if (auftrag.onTeilLokal) { try { auftrag.onTeilLokal(b); } catch { /* Anzeige */ } }
      },
    });
  } finally { teilLaeuft = false; }
  /* Review #382 A1: Gilt inzwischen eine andere Anmeldung, kehrt der Teilweg-Zustand der bisherigen nicht zurück (er
     wurde beim Anmelden geräumt oder wird dort geprüft) — der Auftrag bleibt ausstehend wie nach einer 401. */
  /* Nebenwirkung (Delta-Review #382): Das gilt auch, wenn die neue Anmeldung später als „gleich“ bestätigt wird — der
     Teilweg-Zustand ist dann trotzdem weg. Der nächste Schreibvorgang geht als Voll-PUT mit dem ETag des Merkers
     hinaus; hat sich inzwischen etwas geändert, folgt 409 → vollSperre → „neu laden“ (sicher, aber ohne Frage je Zelle). */
  if (token !== fuerTeil) {
    teil = null; teilAuftrag = null;
    return { weiter: false, status: null, fehler: new Error("nicht-angemeldet") };
  }
  teil = r.teil;
  teilAuftrag = auftrag;
  /* E-K1: Anträge, bei denen der Server gewonnen hat — eine Meldung, gleich welches Ende der Vorgang nimmt. */
  if (Array.isArray(r.hinweise) && r.hinweise.length) speicherhinweisMelden(null, r.hinweise);
  /* `neu`: eine neue Frage bzw. „neu laden" (Fenster öffnen); sonst nur die Lage auffrischen (Frage schon offen). */
  const lage = () => { if (auftrag.onTeilLage && teil) { try { auftrag.onTeilLage(teil, { neu: r.ergebnis !== "gesperrt" }); } catch { /* Anzeige */ } } };
  switch (r.ergebnis) {
    case "gespeichert": {
      gescheitert = null;
      planNachtrag = null;   // W196: angenommen — der Nachtrag ist verbraucht
      /* Delta-Review #381 (9): gespeichert mit dem geprüften Merkmal — Merker erledigt. */
      if (vorSitzungsende && fuerTeil && token === fuerTeil && vorSitzungsende.fuer === fuerTeil) vorSitzungsende = null;
      /* W14-A (Teilspeicherung + Wiederherstellen): Ging genau ein eigener Schritt ohne Zwischenschreibvorgang durch
         (neuer Stand = alter Stand + 1, nicht zusammengeführt, keine verworfenen Hinweise, selbe Epoche), hat diese
         Sitzung den neuen Stand vollständig gesehen — ETag nachziehen, sonst meldet „Zurückspielen“ danach einen
         Scheinkonflikt (409). Bei fremdem Zwischenstand springt der Serverstand um >= 2; ETag bleibt dann unberührt. */
      const td = r.antwort && r.antwort.daten;
      const altN = /^\d+$/.test(String(etag ?? "")) ? Number(etag) : NaN;
      const neuN = td && /^\d+$/.test(String(td.etag ?? "")) ? Number(td.etag) : NaN;
      if (td && td.ok === true && td.zusammengefuehrt === false && !td.wiederholt && !td.fristVerworfen
        && !(Array.isArray(r.hinweise) && r.hinweise.length)
        && Number.isSafeInteger(altN) && Number.isSafeInteger(neuN) && neuN === altN + 1
        && (!r.teil || !td.epoche || td.epoche === r.teil.epoche)) {
        etag = typeof etag === "number" ? neuN : String(td.etag);
      }
      if (auftrag.onGespeichert) { try { auftrag.onGespeichert(r.gesendet || auftrag.bestand); } catch { /* egal */ } }
      gespeichertMelden(r.gesendet || auftrag.bestand);
      speicherhinweisMelden(r.antwort && r.antwort.daten);
      return { weiter: false, status: 200 };
    }
    case "nichts":
      if (typeof r.grund === "string" && r.grund.endsWith("-beim-schliessen")) { if (!offen) offen = auftrag; }
      else gescheitert = null;
      return { weiter: false, status: null };
    case "konflikt": case "neuLaden": case "gesperrt":
      lage();
      return { weiter: false, status: 409 };
    case "voll": case "aus":
      if (r.bestand) auftrag.bestand = r.bestand;
      auftrag.teilRueckfall = true;
      auftrag.teilRueckfallGrund = r.ergebnis === "aus" ? "aus" : r.grund || "voll";
      if (r.ergebnis === "aus") teil = null;
      return { weiter: true, status: null };
    default: break;
  }
  /* fehler: wie ein gescheiterter Voll-PUT (gleiche Lagen in NichtGespeichert). */
  const a = r.antwort || { status: null, netz: true };
  const d = a.daten || {};
  if (a.netz) {
    const f = new Error(r.meldung || "Keine Verbindung.");
    /** @type {any} */ (f).teilNetz = true;
    return { weiter: false, status: null, fehler: f };
  }
  if (a.status === 401) return { weiter: false, status: 401, fehler: new Error("nicht-angemeldet") };
  if (a.status === 409 && Array.isArray(d.fachbefunde)) {
    /* WP-22: warnende Befunde — wie beim Voll-PUT nachfragen; die Bestätigung geht mit dem nächsten Delta hinaus
       (Kernfeld `bestaetigungen`). Den ETag dieser Antwort übernimmt der Teilweg nicht. */
    gescheitert = { auftrag, lage: { art: "bestaetigung", text: String(d.fehler || "Bestätigung nötig."), status: 409,
      zeit: new Date().toISOString() } };
    if (auftrag.onFachbefunde) auftrag.onFachbefunde(d);
    else if (auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
    return { weiter: false, status: 409 };
  }
  /* W196: Plan-Nachtrag fehlt (409 ABWEICHUNG_VERGANGEN) — wie beim Voll-PUT: kein Konflikt, Auftrag bleibt ausstehend. */
  if (istNachtragAbsage(a.status, d)) { nachtragAbgewiesen(auftrag, d); return { weiter: false, status: 409 }; }
  const satz503 = satzBei503(a.status, d);
  const f = new Error(String((d.code === "PERSONALNUMMER_DOPPELT" || d.code === "STARTSALDO_ABGEWIESEN" ? d.text : null) || satz503 || d.fehler || r.meldung
    || "Speichern fehlgeschlagen."));
  if (satz503) /** @type {any} */ (f).erklaert503 = true;
  if (typeof d.code === "string") /** @type {any} */ (f).code = d.code;
  if (a.status === 422 && (d.code === KALENDERTAG_CODE || d.code === SCHICHTMODELL_CODE || d.code === RUHEZEIT_UNGUELTIG_CODE)) kalendertagAngaben(f, d);
  /* E1/B-P3: Begründung einer 403 auch auf dem Teilweg (wie beim Voll-PUT). */
  if (a.status === 403 && d.code === REGEL_SPERRE_CODE) /** @type {any} */ (f).ziel = regelZiel(d);   // W9-B7
  if (!(/** @type {any} */ (f).text) && typeof d.text === "string") /** @type {any} */ (f).text = d.text.slice(0, 500);
  const g = grund403(a.status, d);
  if (g) /** @type {any} */ (f).grund = g;
  return { weiter: false, status: a.status, fehler: f };
}

/**
 * B-L4c: Gehört die neue Anmeldung zum Inhaber der beendeten Sitzung? Ein frisches GET (nie aus dem Speicher des
 * Dienstarbeiters) meldet den Inhaber; übernommen wird daraus NUR dieser Vergleich — weder Bestand noch ETag.
 * "gleich": der alte ETag gilt wieder. "fremd": alles der vorherigen Sitzung verworfen. "unklar": Merker bleibt.
 * Eine 401 wirft „nicht-angemeldet" (der Merker bleibt, sitzungEndet).
 * @returns {Promise<"gleich"|"fremd"|"unklar">}
 */
async function sitzungsendeKlaeren() {
  const vor = vorSitzungsende;
  const gesendet = token;
  const { status, daten, ausSpeicher } = await ruf("bestand");
  if (!vor || vorSitzungsende !== vor) return "unklar";   // inzwischen abgemeldet oder neu gemerkt
  /* Review #381 (1): Die Antwort gehört zu dem Merkmal, mit dem das GET hinausging — inzwischen anders angemeldet,
     sagt sie über die jetzige Anmeldung nichts. */
  if (!gesendet || token !== gesendet) return "unklar";
  if (status !== 200 || ausSpeicher || !daten || typeof daten.inhaber !== "string" || !daten.inhaber) return "unklar";
  if (daten.inhaber === vor.inhaber) {
    vor.fuer = gesendet;
    etag = vor.etag;
    /* Review #381 (3): wie lies() — ein weiteres Sitzungsende kann ETag und Inhaber wieder merken. */
    if (zugang) zugang.inhaber = daten.inhaber;
    return "gleich";
  }
  vorSitzungsende = null;
  vorgaengerVerwerfen();
  return "fremd";
}

/** B-L4c: Alles, was zur vorherigen Sitzung gehört und noch hinausgehen oder angezeigt werden könnte, verwerfen. */
function vorgaengerVerwerfen() {
  etag = null; gelesen = gelesenNeu = null;
  gescheitert = null;
  planNachtrag = null;
  offen = null;
  if (uhr) { clearTimeout(uhr); uhr = null; }
  konfliktSperre = null;
  teil = null; teilRoh = null; teilAuftrag = null;
  einmalig = null;
  letzterBestand = null;
  vorgaengerVerworfen = true;
  fremdSperre = true;
  speicherRuhePruefen();
}

/** B-L4c: Steht die Prüfung für das jetzige Merkmal aus? (Ohne Merkmal: bisheriger Weg, die 401 hält den Auftrag.) */
const sitzungsendeUngeprueft = () => !!vorSitzungsende && !!token && vorSitzungsende.fuer !== token;
/** B-L4c: Auftrag nicht senden, ausstehend halten und melden (Prüfung offen oder gescheitert). */
function pruefungHalten(auftrag, fehler) {
  gescheitert = { auftrag, lage: { art: fehler ? fehlerart(fehler, null) : "netz",
    text: String(fehler && fehler.message || "Die Anmeldung ließ sich nicht prüfen."), status: null,
    zeit: new Date().toISOString() } };
  if (auftrag.onFehler) { try { auftrag.onFehler({ ...gescheitert.lage, ...(fehler ? { fehler } : {}) }); } catch { /* Anzeige */ } }
}
/** Lage nach dem Verwerfen (Review #381 (2)): die Oberfläche meldet sie und lädt neu. */
const FREMD_LAGE = () => ({ art: "fremd", status: null, zeit: new Date().toISOString(),
  text: "Mit einem anderen Zugang angemeldet — die nicht gespeicherten Eingaben der vorherigen Sitzung sind verworfen." });

async function schreibenAusfuehren(beimSchliessen) {
  if (!offen) return;
  /* Review #350: nach einem Löschlauf geht kein wartender Auftrag mehr hinaus (auch nicht beim Schließen). */
  if (neuLadenPflicht) { const a = offen; offen = null; uhr = null; pflichtAufnehmen(a); return; }
  const auftrag = offen; offen = null; uhr = null;
  /* B-L4c: Nach einem Sitzungsende und neuer Anmeldung erst den Inhaber prüfen — vor der Konfliktsperre, damit auch eine
     offene Konfliktfrage der vorherigen Sitzung bei einem anderen Inhaber verworfen wird. Beim Schließen keine Prüfung
     möglich: dann nichts senden, der Auftrag bleibt ausstehend. */
  if (sitzungsendeUngeprueft()) {
    let klar = "unklar", fehler = null;
    unterwegs += 1;
    try { if (!beimSchliessen) klar = await sitzungsendeKlaeren(); }
    catch (e) { fehler = e; }
    finally { unterwegs -= 1; }
    /* Review #381 (2): auch ohne „Noch einmal senden" (Zeitgeber) erfährt die Oberfläche vom Verwerfen. */
    if (klar === "fremd") { if (auftrag.onFehler) { try { auftrag.onFehler(FREMD_LAGE()); } catch { /* Anzeige */ } } return; }
    if (klar !== "gleich" || sitzungsendeUngeprueft()) { pruefungHalten(auftrag, fehler); return; }
  }
  /* Konfliktsperre: bis zur Entscheidung nichts senden, auch nicht beim Schließen (ohne Teilweg nie gesetzt). */
  if (konfliktSperre) { konfliktHalten(auftrag); return; }
  let status = null;
  unterwegs += 1;
  /* Fünfter Review B-2: Ohne Zeitgrenze hielte ein hängender Request die Schreibkette (jetztSchreiben) dauerhaft. */
  const abbruch = typeof AbortController !== "undefined" ? new AbortController() : null;
  const zeitgeber = abbruch ? setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE) : null;
  try {
    /* WP-48.5 Teil 2: Teilweg, nur mit Fähigkeit `teile`. Ohne sie sind teil und teilRoh null — dieser Block wird
       übersprungen, und der Voll-PUT darunter läuft unverändert. Liefert der Teilweg „voll" (nicht darstellbar,
       nichts unklar) oder bietet der Server ihn nicht mehr an, geht es unten mit dem Voll-PUT weiter. */
    if (!teil && teilRoh) {
      const mid = auftrag.bestand && auftrag.bestand.session && auftrag.bestand.session.mandantId;
      if (mid) {
        teil = teilwegStart(teilRoh, mid, zugang && zugang.rolle);
        teilRoh = null;
        if (teil) teilGenutzt = true;
      }
    }
    if (teil) {
      const vollGewuenscht = !!(auftrag.ausnahme || (einmalig && !angabenUnterwegs.has(einmalig)) || auftrag.vollGewuenscht);
      const t = await teilwegSchreiben(auftrag, beimSchliessen, vollGewuenscht, abbruch);
      status = t.status;
      if (t.fehler) throw t.fehler;
      if (!t.weiter) return;
      /* Review #350: Merkmal während des Teilwegs gesetzt — kein Voll-PUT mehr, Auftrag nur zum Sichern halten. */
      if (neuLadenPflicht) { pflichtAufnehmen(auftrag); return; }
    }
    /* keepalive lässt die Anfrage das Schließen des Reiters überleben.
       Ohne das bricht der Browser sie ab, und die letzte Änderung ist
       verloren — genau in dem Moment, in dem niemand mehr hinsieht. */
    /* Die eigene Sitzung bleibt hier. Sie ist kein Betriebswissen, sondern
       der Zustand eines Browsers: wer gerade angemeldet ist. Mitgeschickt
       landete sie im gemeinsamen Bestand und galt beim nächsten Öffnen für
       jeden — samt der Kennung einer echten Person. Beim nächsten Laden
       entsteht sie ohnehin neu aus dem Zugangscode. */
    /* Eine Angabe, die schon in einem anderen Auftrag unterwegs ist, hängt nicht an einen zweiten.
       Serverfelder (Monatsabschluss, eingefrorenes Ist — WP-16) gehen nicht mit hinaus. */
    /* Nach einem Rückfall auf den Voll-PUT: erst den Serverstand frisch lesen und abgleichen (vollAbgleichen). Nur wenn alles glatt geht,
       gehen die zusammengeführten Stände und der frische ETag hinaus; bei jedem Zweifel (Fehler, Frage, Fenster, andere Epoche, Angabe
       mit Ausnahme) bleibt es beim bisherigen Weg — der Server weist einen veralteten Stand mit 409 ab. */
    let frischTeil = null;
    if (nachRueckfall && nachRueckfall.token === token && !teil && !teilRoh && !beimSchliessen && !vollSperre && !auftrag.ausnahme
        && !(einmalig && !angabenUnterwegs.has(einmalig))) {
      try {
        const g = await ruf("bestand", abbruch ? { signal: abbruch.signal } : {});
        if (nachRueckfall && token === nachRueckfall.token && g.status === 200 && !g.ausSpeicher && g.daten) {
          const lokalM = mandantAus(auftrag.bestand, nachRueckfall.mandantId);
          const v = vollAbgleichen(nachRueckfall, lokalM, g.daten, etag);
          if (v.ergebnis === "abgeglichen") {
            const merged = bestandMitBetrieb(auftrag.bestand, nachRueckfall.mandantId, v.mandant);
            auftrag.bestand = merged; letzterBestand = merged; etag = v.etag;
            if (auftrag.onTeilLokal) { try { auftrag.onTeilLokal(merged); } catch { /* Anzeige */ } }
          }
          /* P1: Nach einem einmaligen Größen-/Ausnahme-Rückfall (nie bei „aus“ oder unversioniertem Feld) den Teilweg
             beim nächsten sauberen Lesevorgang mit derselben Epoche und Fähigkeit `teile` wieder aufnehmen.
             Review P2: onTeilLokal läuft synchron und kann einen gelesenen Stand übernehmen (teilwegUebernehmen → nachRueckfall = null)
             oder die Anmeldung kann gewechselt haben — deshalb hier erneut prüfen. Nie bei einem Löschlauf per Speichern. */
          if (nachRueckfall && token === nachRueckfall.token
              && nachRueckfall.wiederaufnehmen && !auftrag.vollGewuenscht && !auftrag.loeschlaufSpeichern
              && (v.ergebnis === "abgeglichen" || v.ergebnis === "unveraendert")
              && g.daten.teile && g.daten.teile.epoche === nachRueckfall.epoche
              && !g.daten.fenster && !String(g.daten.etag).endsWith("-fenster")) {
            frischTeil = teilwegStart(g.daten, nachRueckfall.mandantId, zugang && zugang.rolle);
          } else if (nachRueckfall && token === nachRueckfall.token && nachRueckfall.wiederaufnehmen && v.ergebnis === "zurueck" && v.grund === "ohne-faehigkeit") {
            nachRueckfall = { ...nachRueckfall, wiederaufnehmen: false };
          }
        }
      } catch { /* der bisherige Weg */ }
    }
    if (frischTeil) {
      teil = frischTeil;
      nachRueckfall = null;
      const t = await teilwegSchreiben(auftrag, beimSchliessen, false, abbruch);
      status = t.status;
      if (t.fehler) throw t.fehler;
      if (!t.weiter) return;
      if (neuLadenPflicht) { pflichtAufnehmen(auftrag); return; }
    }
    const angabe = auftrag.ausnahme || (einmalig && !angabenUnterwegs.has(einmalig) ? einmalig : null);
    const mit = mitEinmaligerAngabe(ohneServerFelder({ ...auftrag.bestand, session: null }), angabe);
    if (mit.verbraucht) { auftrag.ausnahme = angabe; angabenUnterwegs.add(angabe); }
    const hinaus = mit.bestand;
    /* Review #348 H1/P4: Nach einem 409 des Voll-PUT in einer Sitzung mit Teilweg geht kein Voll-PUT mehr hinaus, bis neu
       gelesen ist (frisches GET über den Teilweg oder Neuladen) — sonst überginge er die fremde Änderung ohne Abgleich.
       Ohne Teilweg ist vollSperre nie gesetzt. */
    if (vollSperre) {
      gescheitert = { auftrag, lage: { art: "vollGesperrt", text: "Gleichzeitig bearbeitet — erst neu laden.", status: 409,
        zeit: new Date().toISOString() } };
      if (auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
      return;
    }
    /* Abgewiesen (403/409): Angabe verwerfen, lokale Änderung zurücknehmen — Neuladen (F2). */
    const ausnahmeAbgewiesen = (text, grund = null) => {
      if (einmalig === auftrag.ausnahme) einmalig = null;
      auftrag.ausnahme = null;
      gescheitert = { auftrag, lage: { art: "ausnahmeZurueck", text, status, zeit: new Date().toISOString(),
        ...(grund ? { grund } : {}) } };
      if (auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
    };
    /* Review #381 (1): unmittelbar vor dem PUT (synchron bis zum fetch in ruf) — inzwischen anders angemeldet und
       ungeprüft: nichts senden. */
    if (sitzungsendeUngeprueft()) { pruefungHalten(auftrag, null); return; }
    const geprueftFuer = vorSitzungsende ? vorSitzungsende.fuer : null;
    const putFuer = token;
    auftrag.putGesendet = true;
    const antwort = await ruf("bestand", { method: "PUT",
      ...(beimSchliessen ? { keepalive: true } : {}),
      ...(abbruch ? { signal: abbruch.signal } : {}), headers: { ...schichtfolgeKopf(), ...vorgangKopf() },
      /* W196: `nachtrag` nur nach einer Absage ABWEICHUNG_VERGANGEN mit erfragten Gründen; sonst der Rumpf unverändert. */
      ...(planNachtrag ? { body: JSON.stringify({ bestand: hinaus, etag, durch: auftrag.durch, nachtrag: planNachtrag }) }
        : { body: JSON.stringify({ bestand: hinaus, etag, durch: auftrag.durch }) }) });
    status = antwort.status;
    /* Delta-Review #381 (7): Die Antwort gehört zur Anmeldung, mit der der PUT hinausging. Gilt inzwischen eine andere,
       wird nichts daraus übernommen (kein ETag, Merker bleibt); der Auftrag bleibt ausstehend wie nach einer 401, und
       die jetzige Anmeldung wird vor jedem Senden neu geprüft. */
    if (token !== putFuer) throw new Error("nicht-angemeldet");
    /* B-L4c: Der Server hat den PUT mit dem geprüften Merkmal beantwortet — ab hier gilt der ETag-Weg wie immer. */
    if (geprueftFuer && vorSitzungsende && vorSitzungsende.fuer === geprueftFuer) vorSitzungsende = null;
    const daten = antwort.daten;
    if (status === 409 && daten && Array.isArray(daten.fachbefunde)) {
      /* WP-22: kein Konflikt mit einem fremden Stand, sondern warnende
         Befunde, die der Server bestätigt haben will. Der Auftrag bleibt
         liegen; die Anwendung fragt nach und speichert mit Bestätigung neu. */
      /* Review #348 H1: In einer Sitzung mit Teilweg wird kein ETag aus einer Absage übernommen. */
      if (daten.etag && !teilGenutzt) etag = daten.etag;
      gescheitert = { auftrag, lage: { art: "bestaetigung", text: String(daten.fehler || "Bestätigung nötig."), status,
        zeit: new Date().toISOString() } };
      if (auftrag.onFachbefunde) auftrag.onFachbefunde(daten);
      else if (auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
      return;
    }
    /* W196 (F31 b): Plan-Nachtrag fehlt (409 ABWEICHUNG_VERGANGEN, nur mit CENTRIC_PLAN_NACHTRAG) — kein Versionskonflikt: kein
       Konfliktfenster, keine Konfliktsperre, kein ETag aus der Absage (sie bringt keinen Bestand). */
    if (istNachtragAbsage(status, daten)) { nachtragAbgewiesen(auftrag, daten); return; }
    /* Auflage C (Datenreview PR #130): Personalnummer schon vergeben — kein Versionskonflikt (kein Konfliktfenster),
       sondern eine Absage mit dem Text des Servers. Der ETag wird NICHT aus der Antwort übernommen
       (Review d6c92e0, Befund 1): Die Absage bringt keinen Bestand mit. Bliebe ein neuerer Stand hängen, schriebe
       das nächste Speichern den eigenen veralteten Bestand ohne Konflikt über eine zwischenzeitliche fremde
       Änderung. Der ETag bleibt der Stand, gegen den dieser Client geschrieben hat. */
    if (status === 409 && daten && daten.code === "PERSONALNUMMER_DOPPELT") {
      const f = new Error(String(daten.text || daten.fehler || "Personalnummer schon vergeben."));
      f.code = daten.code;
      throw f;
    }
    /* B-N3: fachliche Ablehnung des Startsaldos (409 STARTSALDO_ABGEWIESEN) — wie die Personalnummer eine Absage ohne Bestand:
       kein Konfliktfenster, keine Konfliktsperre, kein ETag aus der Antwort; der Text des Servers ist die Meldung. */
    if (status === 409 && daten && daten.code === "STARTSALDO_ABGEWIESEN") {
      const f = new Error(String(daten.text || daten.fehler || "Der Startsaldo wurde nicht gespeichert."));
      f.code = daten.code;
      throw f;
    }
    if (status === 409) {
      /* Review #348 H1/P4: Mit Teilweg in der Sitzung bleibt der ETag der eigene; weitere Voll-PUTs sind gesperrt, bis
         neu gelesen ist (die Wahl im Konfliktfenster ist nur „Neu laden“ bzw. Datei sichern). Ohne Teilweg wie bisher. */
      /* Ohne Teilweg (Folgepaket #365): den ETag der Absage erst mit der Entscheidung übernehmen (konfliktLoesen) —
         bis dahin geht nichts hinaus, und der abgewiesene Auftrag bleibt ausstehend. */
      if (teilGenutzt) vollSperre = true;
      else konfliktSperre = { etag: daten ? daten.etag : undefined, daten };
      /* Wurde dieselbe Angabe inzwischen angenommen, ist der 409 ein gewöhnlicher Konflikt (kein Alarm). */
      if (auftrag.ausnahme && angenommeneAngaben.has(auftrag.ausnahme)) auftrag.ausnahme = null;
      if (auftrag.ausnahme) { ausnahmeAbgewiesen(String(daten?.text || daten?.fehler || "Der Bestand hat sich geändert.")); return; }
      if (konfliktSperre) gescheitert = { auftrag, lage: konfliktLageText() };
      /* N14-REST: Ohne Teilweg-Zustand (Rückfall ohne Fähigkeit) holt nichts die Eingabe nach — sie bleibt ausstehend und
         sichtbar, auch wenn das Konfliktfenster mit „Später entscheiden" zugeht. */
      const bleibtLiegen = vollSperre && !teil && !teilRoh;
      if (bleibtLiegen) gescheitert = { auftrag, lage: { art: "vollGesperrt", text: "Gleichzeitig bearbeitet — erst neu laden.",
        status: 409, zeit: new Date().toISOString() } };
      if (bleibtLiegen && auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
      if (auftrag.onKonflikt) auftrag.onKonflikt(daten);
      /* Ohne Konfliktfenster (z. B. der zweite Versuch nach „Meinen Stand übernehmen"): wenigstens die Leiste. */
      else if (konfliktSperre && auftrag.onFehler) auftrag.onFehler(gescheitert.lage);
      return;
    }
    /* E1/B-P3: auch auf dem Ausnahmeweg die Begründung einer 403 mitgeben. */
    if (status === 403 && auftrag.ausnahme) { ausnahmeAbgewiesen(String(daten?.fehler || "Abgewiesen."), grund403(status, daten)); return; }
    if (status !== 200) {
      const f = new Error(daten?.fehler || "Speichern fehlgeschlagen.");
      /* Stabilisierung 15.12.: 503 mit Erklärung — Grund und Hinweis des Servers zusammen. */
      const satz503 = satzBei503(status, daten);
      if (satz503) { f.message = satz503; f.erklaert503 = true; }
      if (daten && typeof daten.code === "string") f.code = daten.code;
      if (status === 422 && (f.code === KALENDERTAG_CODE || f.code === SCHICHTMODELL_CODE || f.code === RUHEZEIT_UNGUELTIG_CODE)) kalendertagAngaben(f, daten);
      /* E1 (Review #397): Die Begründung einer 403 (`text`, etwa „Einteilung am … nicht möglich: Ruhezeit …") geht mit
         in die Lage (grund403). */
      const g = grund403(status, daten);
      if (g) f.grund = g;
      if (!f.text && typeof daten?.text === "string") f.text = daten.text.slice(0, 500);
      if (status === 403 && f.code === REGEL_SPERRE_CODE) f.ziel = regelZiel(daten);   // W9-B7: betroffener Eintrag
      throw f;
    }
    etag = daten.etag; gelesen = auftrag.bestand;
    gescheitert = null;
    planNachtrag = null;   // W196: angenommen — der Nachtrag ist verbraucht
    /* WP-48.5: Rückfall vom Teilweg auf den Voll-PUT gelungen — dessen Basis und Versionen sind damit veraltet. Für den
       Rest der Sitzung bleibt es beim Voll-PUT, bis die Oberfläche wieder einen gelesenen Stand übernimmt. */
    if (auftrag.teilRueckfall) {
      /* Basis für den Abgleich vor dem nächsten Voll-PUT (vollAbgleichen): was jetzt auf dem Server steht, ist das, was gesendet wurde.
         Ein einmaliger Größen- („zu-gross“ / 413) oder Ausnahme-Rückfall darf sich nach dem nächsten sauberen GET wieder erholen;
         „aus“ (Server ohne Fähigkeit / anderer Betrieb) und nicht darstellbare Felder bleiben bis teilwegUebernehmen beim Voll-PUT. */
      const wiederaufnehmen = (auftrag.teilRueckfallGrund === "zu-gross" || auftrag.teilRueckfallGrund === "ausnahme")
        && !auftrag.loeschlaufSpeichern;
      nachRueckfall = teil && teil.epoche ? { mandantId: teil.mandantId, epoche: teil.epoche, basis: mandantAus(auftrag.bestand, teil.mandantId),
        rolle: zugang && zugang.rolle, token, ...(wiederaufnehmen ? { wiederaufnehmen: true } : {}) } : null;
      teil = null; teilRoh = null;
    } else if (nachRueckfall && nachRueckfall.token === token) {
      /* Ein Löschlauf per Speichern (Voll-PUT) beendet jede Wiederaufnahme: danach gilt ohnehin „neu laden“. */
      nachRueckfall = { ...nachRueckfall, basis: mandantAus(auftrag.bestand, nachRueckfall.mandantId),
        ...(auftrag.loeschlaufSpeichern ? { wiederaufnehmen: false } : {}) };
    }
    /* Angenommen: erst jetzt ist die Angabe verbraucht. */
    if (auftrag.ausnahme) angenommeneAngaben.add(auftrag.ausnahme);
    if (auftrag.ausnahme && einmalig === auftrag.ausnahme) einmalig = null;
    /* Der Betreiber bekommt den gespeicherten Vertragsstand der Pakete zurück (Servertag, Pilot, Historie). */
    if (auftrag.onServerstand && daten.vertragsstand) { try { auftrag.onServerstand(daten.vertragsstand); } catch { /* egal */ } }
    if (auftrag.onGespeichert) { try { auftrag.onGespeichert(auftrag.bestand); } catch { /* egal */ } }
    gespeichertMelden(auftrag.bestand);
    speicherhinweisMelden(daten);
  } catch (e) {
    const art = fehlerart(e, status);
    /* Der Auftrag bleibt liegen, damit er sich wiederholen lässt. */
    gescheitert = { auftrag, lage: art === "kalendertag"
      /* Folgepunkt (1): Text des Servers (welcher Tag), Feld und Bereich — sonst wie bisher. */
      ? { art, text: String(e.text || e.message), status, zeit: new Date().toISOString(),
        feld: typeof e.feld === "string" ? e.feld : null, bereich: kalendertagBereich(e.feld) }
      /* IMP-6 Oberfläche: Text des Servers (422 mit Feld, 403 als Begründung), Bereich „Schichtmodelle“. */
      : art === "schichtmodell"
        ? { art, text: String(e.text || e.grund || e.message), status, zeit: new Date().toISOString(),
          feld: typeof e.feld === "string" ? e.feld : null, bereich: "Schichtmodelle" }
      /* Befund 5: Regelsperre — der Grund des Servers ist der Text der Leiste (speicherlage.jsx „regel“). */
      : art === "regel" || art === "eintragFest" || art === "modulAus" || art === "monatAbgeschlossen"
        ? { art, text: String(e.grund || e.message), status, zeit: new Date().toISOString(), ziel: e.ziel || null }
      /* WP-22 (Review B zu #631): Einstellung Ruhezeit abgewiesen (422 RUHEZEIT_EINSTELLUNG_UNGUELTIG). Die Leiste
         (speicherlage.jsx, V4-3b-Schnitt eingefroren) kennt die Lage noch nicht und zeigt die allgemeine; der
         verständliche Grund des Servers steht als „Begründung“ darunter (nie der Code). Eigene Leiste: offener Punkt. */
      : art === "abgewiesen"
        ? { art, text: String(e.text || e.message), status, zeit: new Date().toISOString() }
      : art === "zuViel"
        ? { art, text: String((status === 429 && e.text) || e.message), status, zeit: new Date().toISOString() }
      /* Stabilisierung 15.12.: Der Satz des Servers (Grund und Hinweis) steht als Begründung in der Leiste; die Kennung klein daneben. */
      : art === "sperre"
        ? { art, text: String(e.code || e.message), grund: String(e.message).slice(0, 500), status, zeit: new Date().toISOString() }
      : art === "ruhezeit"
        ? { art, text: String(e.message), grund: String(e.text || e.message).slice(0, 500), status, zeit: new Date().toISOString(),
          feld: typeof e.feld === "string" ? e.feld : null }
      : { art, text: String(e && e.message || e), status, zeit: new Date().toISOString(),
        ...(e && typeof e.grund === "string" ? { grund: e.grund } : {}) } };
    if (auftrag.onFehler) auftrag.onFehler({ ...gescheitert.lage, fehler: e });
  } finally {
    /* Review #350: Löschlauf per Speichern (Kundenrolle) gesendet und nicht sicher abgewiesen → neu laden Pflicht. */
    if (auftrag.loeschlaufSpeichern && auftrag.putGesendet && !(status && status >= 400 && status < 500) && !neuLadenPflicht) {
      neuLadenPflicht = true;
      if (!gescheitert) pflichtMelden();
    }
    /* Was während der Pflicht noch scheiterte (vorher gesendet, später gescheitert), wird nie wiederholt. */
    if (neuLadenPflicht && gescheitert && !gescheitert.gesperrt) { gescheitert = { ...gescheitert, gesperrt: true, lage: pflichtLage() }; pflichtMelden(); }
    if (auftrag.ausnahme) angabenUnterwegs.delete(auftrag.ausnahme);
    if (zeitgeber) clearTimeout(zeitgeber);
    unterwegs -= 1;
    regelMelden();   // W9-B7: Regelsperre neu oder erledigt
  }
}

/* ------------------------ Sicherung außer Haus --------------------------- */

/** Den vollständigen Bestand als eine Datei holen. */
/**
 * Auskunft nach Art. 15 (GET /api/auskunft, server/lib/auskunft.mjs): ohne Angabe die eigene Person der Sitzung, mit
 * Personenkennung nur für Leitung und Kunde (eigener Betrieb). Fail-closed: alles außer 200 wirft mit dem Grund des Servers.
 * @param {string} [person]
 */
export async function auskunft(person) {
  const q = person === undefined || person === null || person === "" ? "" : `?person=${encodeURIComponent(person)}`;
  const { status, daten } = await ruf(`auskunft${q}`);
  if (status !== 200 || !daten || typeof daten !== "object")
    throw new Error([daten?.fehler, daten?.text].filter(Boolean).join(" ") || "Die Auskunft wurde nicht erstellt.");
  return daten;
}

/**
 * S3-11: Rein protokollierendes Audit-Ereignis nach erfolgreichem clientseitigem CSV-Download.
 * Sendet ausschließlich typisierte Metadaten (keine Nutzdaten, keine Dateinamen, keine Personenkennungen)
 * und blockiert den lokalen Download weder offline noch bei Netzfehlern.
 * @param {{ art: string, zeitraum?: string|null, layout?: string|null, tabelle?: string|null, zeilen?: number|null, dateien?: number|null, vorlaeufig?: boolean }} ereignis
 * @returns {Promise<boolean>}
 */
export async function csvExportAudit(ereignis) {
  if (!token || (zugang && (zugang.demo === true || zugang.rolle === "betriebsrat"))) return false;
  if (!ereignis || typeof ereignis !== "object" || Array.isArray(ereignis) || typeof ereignis.art !== "string") return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  try {
    const a = await fetch("/api/csv-export-audit", {
      method: "POST",
      keepalive: true,
      headers: { ...kopf(), "content-type": "application/json" },
      body: JSON.stringify(ereignis),
    });
    void rumpfVerwerfen(a);
    return a.status === 200;
  } catch {
    /* Offline- oder Netzfehler blockiert niemals den bereits erfolgten CSV-Download. */
    return false;
  }
}

const VOLLAUSGABE_GEHEIM_SCHLUESSEL = new Set([
  "passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token",
]);
const VOLLAUSGABE_MODI = new Set(["centric_download", "verschluesseltes_archiv"]);
const VOLLAUSGABE_ARCHIV = new Set(["aes-256", "7z-aes-256", "zip-aes-256", "age", "gpg"]);
const VOLLAUSGABE_KANAELE = new Set([
  "email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich", "centric_in_app",
]);
const VOLLAUSGABE_ZWEITKANAELE = new Set([
  "email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich",
]);
const VOLLAUSGABE_BOOL_OPTIONEN = new Set([
  "passwortGetrennterWeg", "betreiberAbwicklung", "zweiterKontaktwegBestaetigt",
]);
const VOLLAUSGABE_TEXT_OPTIONEN = new Set([
  "betreiberRef", "berechtigtePersonId", "bestaetigtAm", "bestaetigungsRef",
]);
const VOLLAUSGABE_OPTIONEN = new Set([
  "uebergabeModus",
  "verschluesselung",
  "archivUebermittlungsKanal",
  "passwortUebermittlungsKanal",
  "bestaetigungsKanal",
  "primaerKanal",
  ...VOLLAUSGABE_BOOL_OPTIONEN,
  ...VOLLAUSGABE_TEXT_OPTIONEN,
]);
// eslint-disable-next-line no-control-regex -- Steuerzeichen in Query-Optionen gezielt abweisen
const VOLLAUSGABE_STEUERZEICHEN = /[\u0000-\u001f\u007f-\u009f]/;

function vollausgabeAbfrage(opt) {
  if (opt === undefined || opt === null) return "";
  if (typeof opt !== "object" || Array.isArray(opt)) {
    throw Object.assign(new Error("Ungültige Übergabeangaben."), { status: 422, code: "UEBERGABE_UNGUELTIG" });
  }
  const keys = Object.keys(opt);
  for (const k of keys) {
    if (VOLLAUSGABE_GEHEIM_SCHLUESSEL.has(k.toLowerCase())) {
      throw Object.assign(
        new Error("Passwörter oder Geheimnisse dürfen nicht an die Vollausgabe übergeben werden."),
        { status: 422, code: "KLARTEXT_PASSWORT_VERBOTEN" },
      );
    }
  }
  const params = new URLSearchParams();
  for (const k of keys) {
    if (!VOLLAUSGABE_OPTIONEN.has(k)) {
      throw Object.assign(new Error("Unbekannte Übergabeoption."), { status: 422, code: "UEBERGABE_UNGUELTIG" });
    }
    const roh = opt[k];
    if (roh === undefined || roh === null || roh === "") continue;
    if (VOLLAUSGABE_BOOL_OPTIONEN.has(k)) {
      if (typeof roh !== "boolean") {
        throw Object.assign(new Error(`Ungültiger Schalterwert für ${k}.`), { status: 422, code: "UEBERGABE_UNGUELTIG" });
      }
      params.set(k, roh ? "true" : "false");
      continue;
    }
    if (typeof roh !== "string" || VOLLAUSGABE_STEUERZEICHEN.test(roh)) {
      throw Object.assign(new Error(`Ungültiger Wert für ${k}.`), { status: 422, code: "UEBERGABE_UNGUELTIG" });
    }
    const wert = roh.trim();
    if (!wert) continue;
    if (k === "uebergabeModus") {
      const norm = wert.toLowerCase();
      if (!VOLLAUSGABE_MODI.has(norm)) {
        throw Object.assign(new Error("Ungültiger Übergabemodus."), { status: 422, code: "UEBERGABE_MODUS_UNGUELTIG" });
      }
      params.set(k, norm);
    } else if (k === "verschluesselung") {
      const norm = wert.toLowerCase();
      if (!VOLLAUSGABE_ARCHIV.has(norm)) {
        throw Object.assign(new Error("Ungültiges Archiv-Verschlüsselungsverfahren."), { status: 422, code: "UEBERGABE_UNGUELTIG" });
      }
      params.set(k, norm);
    } else if (k === "bestaetigungsKanal") {
      const norm = wert.toLowerCase();
      if (!VOLLAUSGABE_ZWEITKANAELE.has(norm)) {
        throw Object.assign(new Error("Ungültiger zweiter Bestätigungskanal."), { status: 422, code: "UEBERGABE_UNGUELTIG" });
      }
      params.set(k, norm);
    } else if (k === "primaerKanal" || k === "archivUebermittlungsKanal" || k === "passwortUebermittlungsKanal") {
      const norm = wert.toLowerCase();
      if (!VOLLAUSGABE_KANAELE.has(norm)) {
        throw Object.assign(new Error(`Ungültiger Kanal für ${k}.`), { status: 422, code: "UEBERGABE_UNGUELTIG" });
      }
      params.set(k, norm);
    } else if (VOLLAUSGABE_TEXT_OPTIONEN.has(k)) {
      if (wert.length > 160) {
        throw Object.assign(new Error(`Wert für ${k} ist zu lang.`), { status: 422, code: "UEBERGABE_UNGUELTIG" });
      }
      params.set(k, wert);
    }
  }
  return params.toString();
}

export async function vollausgabe(opt) {
  const qs = vollausgabeAbfrage(opt);
  const { status, daten } = await ruf(qs ? `vollausgabe?${qs}` : "vollausgabe");
  if (status !== 200) {
    const f = new Error(satzBei503(status, daten) || daten?.fehler || "Ausgabe fehlgeschlagen.");
    f.status = status;
    if (daten && typeof daten === "object") {
      if (daten.code !== undefined) f.code = daten.code;
      if (daten.grund !== undefined) f.grund = daten.grund;
      f.daten = daten;
    }
    throw f;
  }
  /* Eine leere Antwort ist keine Vollausgabe — sonst läge eine leere Datei als „Sicherung“ außer Haus. */
  if (daten?.centric !== "vollausgabe" || !daten.bestand) throw new Error("Die Antwort des Servers ist unvollständig — es wurde keine Datei erzeugt. Bitte erneut versuchen.");
  return daten;
}

/** Einen Sicherungsschlüssel anlegen. Er erscheint genau einmal. Ohne `angaben` entsteht er serverseitig im Umfang
 *  „betrieb“. `zweifaktor` ist der Code aus der App (nur Umfang „personal“); der Fehler trägt das Feld der Antwort.
 * @param {number} tage
 * @param {{ umfang?: string, zweck?: string, anmerkung?: string, zweifaktor?: string }} [angaben]
 */
export async function schluesselAnlegen(tage, angaben = {}) {
  const offen = "Ob ein Sicherungsschlüssel angelegt wurde, ist offen. Bitte in der Liste nachsehen und einen Schlüssel, "
    + "dessen Wert du nicht notiert hast, widerrufen.";
  let r;
  try { r = await ruf("sicherungsschluessel", { method: "POST", body: JSON.stringify({ tage, ...angaben }) }); }
  catch (e) { throw e && e.message === "nicht-angemeldet" ? e : new Error(offen); }
  const { status, daten } = r;
  if (status === 200 && daten?.schluessel && typeof daten.gueltigBis === "string") return daten;
  if (status === 200 || (status >= 500 && !daten?.fehler)) throw new Error(offen);
  const f = new Error([daten?.fehler, daten?.text].filter(Boolean).join(" ") || "Anlegen fehlgeschlagen.");
  if (daten?.zweifaktor) /** @type {any} */ (f).zweifaktor = daten.zweifaktor;
  throw f;
}

/** Alles zur Übersicht der Sicherungsschlüssel: aktive, widerrufene (mit Grund), Zahl, Grenze und die Warnung zum Passwort. */
export async function schluesselUebersicht() {
  const { status, daten } = await ruf("sicherungsschluessel");
  if (status !== 200) throw new Error(satzBei503(status, daten) || daten?.fehler || "Abruf fehlgeschlagen.");
  return { schluessel: daten.schluessel || [], widerrufen: daten.widerrufen || [],
    aktiv: Number(daten.aktiv) || 0, grenze: Number(daten.grenze) || 5,
    standardTage: Number(daten.standardTage) || 90, warnung: String(daten.warnung || ""),
    zwecke: Array.isArray(daten.zwecke) ? daten.zwecke : [] };
}

export async function schluesselListe() {
  const { status, daten } = await ruf("sicherungsschluessel");
  if (status !== 200) throw new Error(satzBei503(status, daten) || daten?.fehler || "Abruf fehlgeschlagen.");
  return daten.schluessel || [];
}

export async function schluesselWiderrufen(kennung) {
  const { status, daten } = await ruf("sicherungsschluessel",
    { method: "DELETE", body: JSON.stringify({ kennung }) });
  /* 503: „Der Schlüssel gilt weiter“ steht im Hinweis — ohne ihn sähe der Widerruf nach einem bloßen Fehler aus. */
  if (status !== 200) throw new Error(satzBei503(status, daten) || daten?.fehler || "Widerruf fehlgeschlagen.");
  if (daten?.ok !== true) throw new Error("Ob der Schlüssel widerrufen wurde, ist offen. Bitte die Liste prüfen.");
  return daten;
}

/** Vor dem Schließen des Fensters noch Ausstehendes wegschreiben. */
if (typeof window !== "undefined") {
  if (typeof window.addEventListener === "function") {
    window.addEventListener("beforeunload", (e) => {
      /* WP-48.5: Auf dem Teilweg kann Ungespeichertes auch ohne wartenden Auftrag liegen (offene Frage, unklarer
         Ausgang, „neu laden") — dann nichts senden, aber nachfragen. Ohne Teilweg ist teilOffen() immer falsch. */
      /* N14-REST: auch nach jedem gescheiterten Speichern (Netz, Server, Sitzung, Absage, Konflikt, Löschlauf) und solange
         eine Anfrage unterwegs ist, bis die Eingaben als Datei gesichert sind — sonst gingen sie beim Schließen ohne Frage verloren. */
      const ungesichert = !!gescheitert && !gescheitert.gesichert;
      if (!offen && !teilOffen() && !ungesichert && !unterwegs) return;
      if (offen && !neuLadenPflicht) jetztSchreiben(true);
      /* Zusätzlich nachfragen: keepalive ist zuverlässig, aber nicht
         garantiert. Bei einem Monatsplan wiegt eine Rückfrage leichter als
         eine verlorene Stunde Arbeit. */
      e.preventDefault();
      e.returnValue = "";
    });
  }
  /* Der verlässlichere Zeitpunkt auf dem Telefon: Wegwischen der Anwendung
     löst kein beforeunload aus, wohl aber visibilitychange. */
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && offen) jetztSchreiben(true);
    });
  }
}

/* --------------------------- Sicherungskopien ---------------------------- */
const SICHERUNG_OFFEN = "Keine Antwort vom Server — ob die Sicherung angelegt wurde, ist offen. Bitte vor einem neuen Versuch "
  + "in der Liste „Sicherungen“ nachsehen.";
/* Doppelklick: Solange eine Sicherung läuft, hängt sich jeder weitere Aufruf an sie. */
let sicherungLaeuft = null;
export function sicherung() {
  if (!sicherungLaeuft) sicherungLaeuft = sicherungSenden().finally(() => { sicherungLaeuft = null; });
  return sicherungLaeuft;
}
async function sicherungSenden() {
  /* Eine noch wartende Eingabe gehört in die Kopie des „heutigen Standes“. */
  try { await schreibenAbschliessen(); } catch { /* bleibt ausstehend und wird gemeldet */ }
  /* Zeitgrenze wie beim Speichern: ohne Antwort bliebe „Wird gesichert …“ stehen, und jeder weitere Aufruf hinge an
     dieser Anfrage. Der Abbruch sagt nichts über den Server — der Ausgang ist offen. */
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let r;
  try { r = await ruf("sicherung", { method: "POST", signal: abbruch.signal }); }
  catch (e) {
    throw new Error(e && e.message === "nicht-angemeldet"
      ? "Deine Sitzung ist beendet — es wurde keine Sicherung angelegt. Bitte erneut anmelden." : SICHERUNG_OFFEN);
  } finally { clearTimeout(zeitgeber); }
  const { status, daten } = r;
  /* 5xx ohne die ausdrückliche Absage kann nach dem Anlegen gekommen sein; 200 ohne ok bestätigt nichts. */
  if ((status >= 500 && daten?.code !== "SICHERUNG_FEHLGESCHLAGEN") || (status === 200 && daten?.ok !== true)) throw new Error(SICHERUNG_OFFEN);
  /* Eine Absage ist keine angelegte Sicherung — vorher meldete die
     Oberfläche „Sicherung angelegt“, gleich was der Server sagte. */
  if (status !== 200) throw new Error(daten?.fehler || "Die Sicherung wurde nicht angelegt.");
  return daten;
}
export async function sicherungen() {
  const { status, daten } = await ruf("sicherungen");
  /* Eine Absage ist keine leere Liste (WP-25). */
  if (status !== 200 || !Array.isArray(daten?.sicherungen))
    throw new Error(daten?.text || daten?.fehler || "Die Sicherungen ließen sich nicht laden.");
  return daten.sicherungen;
}

/**
 * Den eigenen Betrieb aus einer Sicherung zurückspielen (WP-25). Vorher wird
 * Ausstehendes geschrieben — der Server spielt nur auf den Stand zurück, den
 * diese Sitzung zuletzt gesehen hat (ETag). Gibt { status, daten } zurück,
 * auch bei einer Absage; die Deutung steht in sicherungen-ui.js.
 */
export async function wiederherstellen(marke) {
  try { await schreibenAbschliessen(); } catch { /* der Server prüft den Stand ohnehin */ }
  if (konfliktSperre)
    return { status: 0, daten: { fehler: "Gleichzeitig bearbeitet — erst entscheiden (neu laden oder deinen Stand übernehmen), dann zurückspielen." } };
  if (schreibenAusstehend())
    return { status: 0, daten: { fehler: "Es wird noch gespeichert. Bitte kurz warten und erneut versuchen." } };
  if (gescheitert)
    return { status: 0, daten: { fehler: "Eine Änderung ist noch nicht gespeichert. Erst speichern oder verwerfen, dann zurückspielen." } };
  /* Review #382 (13): wie vor jedem Senden — nach einem Sitzungsende oder Anmeldungswechsel erst den Inhaber prüfen. */
  if (sitzungsendeUngeprueft()) {
    const klar = await sitzungsendeKlaeren();
    if (klar !== "gleich" || sitzungsendeUngeprueft())
      return { status: 0, daten: { fehler: klar === "fremd"
        ? "Mit einem anderen Zugang angemeldet — bitte die Seite neu laden."
        : "Die Anmeldung ließ sich nicht prüfen. Bitte erneut versuchen." } };
  }
  const { status, daten } = await ruf("wiederherstellen", { method: "POST", body: JSON.stringify({ marke, etag }) });
  if (status === 200 && daten && daten.etag !== undefined) etag = daten.etag;
  return { status, daten };
}

/* ==========================================================================
   ZUSTELLUNG
   E-Mail und Push. Beides scheitert lautlos, wenn es nicht eingerichtet ist —
   das Postfach in der Anwendung trägt die Mitteilung ohnehin.
   ========================================================================== */

/* --------------------------- Hilfe-Assistent (WP-I23) --------------------------- */

/** Was die Hilfe-Frage zeigen darf: { modus: "aus"|"suche"|"an" }. Jeder Fehler heißt aus. */
export async function hilfeStatus() {
  try {
    const r = await ruf("hilfe/status");
    return r.status === 200 && r.daten && typeof r.daten.modus === "string" ? r.daten : { modus: "aus" };
  } catch { return { modus: "aus" }; }
}

/** Eine Frage zur Bedienung. Die Frage steht nur im Rumpf dieser Anfrage und wird nicht gemerkt. */
export async function hilfeFrage(frage) {
  const r = await ruf("hilfe/frage", { method: "POST", body: JSON.stringify({ frage }) });
  return { status: r.status, daten: r.daten };
}

/* Rückmeldungen und Supportanfragen (Beschlüsse 106/107). Ohne Pilot, 403/404 oder bei verfuegbar=false: nicht verfügbar;
   Netz-, Zeitüberschreitungs- und Serverfehler (z. B. 5xx, 429, ungültiges 200-JSON) werden geworfen. */
export async function rueckmeldungenHolen() {
  const r = await ruf("rueckmeldungen");
  if (r.status === 403 || r.status === 404) return { verfuegbar: false };
  if (r.status === 200 && r.daten && typeof r.daten === "object") {
    return r.daten.verfuegbar === true ? r.daten : { verfuegbar: false };
  }
  throw new Error(`rueckmeldungen-ladefehler-${r.status}`);
}
export async function rueckmeldungSenden(rumpf) {
  const r = await ruf("rueckmeldungen", { method: "POST", body: JSON.stringify(rumpf), faktorBleibtOffen: true });
  return { status: r.status, daten: r.daten };
}

/* Änderungsübersicht (WP-I24): was die Oberfläche zeigen darf, die Liste seit dem letzten Besuch und „gesehen“.
   Der Server entscheidet alles (Schalter, Betrieb, Rolle); jeder Fehler heißt „nicht verfügbar“. */
export async function aenderungenStatus() {
  try {
    const r = await ruf("planaenderungen/status");
    return r.status === 200 && r.daten && typeof r.daten.verfuegbar === "boolean" ? { verfuegbar: r.daten.verfuegbar, art: r.daten.art || null } : { verfuegbar: false, art: null };
  } catch { return { verfuegbar: false, art: null }; }
}
export async function aenderungenLaden(zeitraum) {
  const r = await ruf("planaenderungen", { method: "POST", body: JSON.stringify({ zeitraum }) });
  return { status: r.status, daten: r.daten };
}
export async function aenderungenGesehen(zeitraum, stand) {
  const r = await ruf("planaenderungen/gesehen", { method: "POST", body: JSON.stringify({ zeitraum, stand }) });
  return { status: r.status, daten: r.daten };
}

/* Erklärer (WP-I22, F1 Planzelle, F2 Befund): nur Lesen; der Server entscheidet alles (Schalter, Betrieb, Rolle). */
export async function erklaererStatus() {
  try {
    const r = await ruf("erklaerer/status");
    return r.status === 200 && r.daten && Array.isArray(r.daten.funktionen) ? { funktionen: r.daten.funktionen } : { funktionen: [] };
  } catch { return { funktionen: [] }; }
}
export async function erklaererLaden(anfrage) {
  const r = await ruf("erklaerer", { method: "POST", body: JSON.stringify(anfrage) });
  return { status: r.status, daten: r.daten };
}

/* Plan-Gutachten (WP-I34, F18): nur Lesen; der Server entscheidet alles (Schalter, Betrieb, Rolle). */
export async function gutachtenStatus() {
  try {
    const r = await ruf("gutachten/status");
    return r.status === 200 && !!(r.daten && r.daten.verfuegbar === true);
  } catch { return false; }
}
export async function gutachtenLaden(ym, opt = null) {
  const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
    && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
    ? opt.creditsFreigabe
    : undefined;
  const body = freigabe !== undefined ? { ym, creditsFreigabe: freigabe } : { ym };
  const r = await ruf("gutachten", { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, daten: r.daten };
}

/* Erklär- und Änderungsblatt (WP-I36): nur Lesen; ohne Freigabe des Servers (oder bei jedem Fehler) gibt es nichts anzuzeigen. */
export async function governanceLaden() {
  try {
    const r = await ruf("governance");
    return r.status === 200 && r.daten && r.daten.erklaerblatt ? r.daten : null;
  } catch { return null; }
}

/* Ausfall-Vorschlag (WP-I20): was die Oberfläche zeigen darf und die Kandidaten für genannte Ausfälle. Nur Lesen und Rechnen auf dem Server;
   er entscheidet alles (Schalter, Betrieb, Rolle); jeder Fehler heißt „nicht verfügbar“. */
export async function ausfallStatus() {
  try {
    const r = await ruf("ausfallvorschlag/status");
    return r.status === 200 && r.daten && typeof r.daten.verfuegbar === "boolean" ? { verfuegbar: r.daten.verfuegbar } : { verfuegbar: false };
  } catch { return { verfuegbar: false }; }
}
export async function ausfallLaden(anfrage, opt = null) {
  const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
    && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
    ? opt.creditsFreigabe
    : (anfrage && typeof anfrage === "object" && Number.isInteger(anfrage.creditsFreigabe)
      && anfrage.creditsFreigabe >= 0 && anfrage.creditsFreigabe <= 40
      ? anfrage.creditsFreigabe
      : undefined);
  const body = freigabe !== undefined && anfrage && typeof anfrage === "object"
    ? { ...anfrage, creditsFreigabe: freigabe }
    : anfrage;
  const r = await ruf("ausfallvorschlag", { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, daten: r.daten };
}

/* Personalansatz (F10) / Was wäre, wenn (F14), Planvorschlag-Erklärung (F13), Regel-Übersetzer (F16) und Regel-Konflikte (F17):
   Der Server entscheidet alle Schalter, Rollen, Tarife und Credits fail-closed. */
export async function personalansatzLaden(anfrage) {
  const r = await ruf("personalansatz", { method: "POST", body: JSON.stringify(anfrage) });
  return { status: r.status, daten: r.daten };
}
export async function planvorschlagErklaerungLaden(anfrage, opt = null) {
  const freigabe = opt && typeof opt === "object" && Number.isInteger(opt.creditsFreigabe)
    && opt.creditsFreigabe >= 0 && opt.creditsFreigabe <= 40
    ? opt.creditsFreigabe
    : (anfrage && typeof anfrage === "object" && Number.isInteger(anfrage.creditsFreigabe)
      && anfrage.creditsFreigabe >= 0 && anfrage.creditsFreigabe <= 40
      ? anfrage.creditsFreigabe
      : undefined);
  const body = freigabe !== undefined && anfrage && typeof anfrage === "object"
    ? { ...anfrage, creditsFreigabe: freigabe }
    : anfrage;
  const r = await ruf("planvorschlag-erklaerung", { method: "POST", body: JSON.stringify(body) });
  return { status: r.status, daten: r.daten };
}
export async function regelUebersetzenLaden(anfrage) {
  const r = await ruf("regel-uebersetzen", { method: "POST", body: JSON.stringify(anfrage) });
  return { status: r.status, daten: r.daten };
}
export async function regelKonflikteLaden() {
  const r = await ruf("regel-konflikte", { method: "POST", body: JSON.stringify({}) });
  return { status: r.status, daten: r.daten };
}

/* Nachrichten-Werkstatt (WP-I30) und Fragen an Daten (WP-I31): was die Oberfläche zeigen darf, Entwurf und Antwort. Der Server entscheidet alles
   (Schalter, Betrieb, Rolle); jeder Fehler heißt „nicht verfügbar“. Es wird nichts gesendet oder geschrieben. */
export async function werkstattStatus() {
  try {
    const r = await ruf("nachrichtenwerkstatt/status");
    return r.status === 200 && r.daten && typeof r.daten.verfuegbar === "boolean" ? r.daten : { verfuegbar: false };
  } catch { return { verfuegbar: false }; }
}
export async function werkstattLaden(anfrage) {
  const r = await ruf("nachrichtenwerkstatt", { method: "POST", body: JSON.stringify(anfrage) });
  return { status: r.status, daten: r.daten };
}
export async function fragenStatus() {
  try {
    const r = await ruf("fragendaten/status");
    return r.status === 200 && r.daten && typeof r.daten.verfuegbar === "boolean" ? r.daten : { verfuegbar: false };
  } catch { return { verfuegbar: false }; }
}
export async function fragenLaden(anfrage) {
  const r = await ruf("fragendaten", { method: "POST", body: JSON.stringify(anfrage) });
  return { status: r.status, daten: r.daten };
}

/** Was steht zur Verfügung? Push braucht einen Schlüssel, Mail einen Dienst. */
/* Befund W1-L2 (2026-12-03): mit Sitzung — der Server beantwortet /zustellung/schluessel nur angemeldet (401 sonst). */
export async function zustellwerte() {
  try {
    /* W5 P-1: Seit Nachtrag B7 verlangt der Server hier eine Sitzung — ohne Kopf kam immer 401, also nie ein Schlüssel. */
    const a = await fetch("/zustellung/schluessel", { headers: kopf() });
    if (!a.ok) {
      if (a.status === 410) geraetMerken(null);
      await rumpfVerwerfen(a);
      return { vapid: null, mail: false, mailbestaetigung: false };
    }
    const d = await a.json();
    /* PROD-33: Ist Push auf dem Server deaktiviert (kein VAPID), darf ein alter Merker nicht „aktiv“ vortäuschen. */
    if (d && !d.vapid) geraetMerken(null);
    return d;
  } catch { return { vapid: null, mail: false, mailbestaetigung: false }; }
}

/** Zustellstatus der eigenen Mitteilungen (GET /zustellung/status): je Mitteilung und Kanal Stand, Versuche, Zeit, Grund — ohne Inhalt
    und ohne Adresse. Ohne Sitzung, ohne Person oder bei einer Störung: leere Liste (der Status ist Zusatz, nie Voraussetzung). */
/** @returns {Promise<Array<{nachricht: string, kanal: string, stand: string, versuche: number, zeit: string|null, grund?: string}>>} */
export async function zustellStatusLaden() {
  if (!token) return [];
  /* Demo- und Kontozugänge ohne Person erhalten vom Server 400 (GET /zustellung/status verlangt s.person). */
  if (zugang && (zugang.person === null || zugang.person === undefined)) return [];
  try {
    const a = await fetch("/zustellung/status", { headers: kopf() });
    if (!a.ok) {
      if (a.status === 404 || a.status === 410) geraetMerken(null);
      await rumpfVerwerfen(a);
      return [];
    }
    const d = await a.json();
    const stand = Array.isArray(d && d.stand) ? d.stand : [];
    pushErloschenAbgleichen(stand);
    return stand;
  } catch { return []; }
}

/* E-9: Bestätigung der eigenen E-Mail-Adresse (Server: lib/mailbestaetigung.mjs).
   Ohne Schalter antwortet der Server 404 — dann zeigt die Oberfläche nichts.
   Befund W1-L2 (2026-12-03): Gefragt wird nur, wenn /zustellung/schluessel „mailbestaetigung: true“ meldet; ein 404
   stünde sonst in jeder Sitzung als Konsolenfehler (der Browser meldet ihn, gleich wie das Skript ihn behandelt). */
/** @returns {Promise<{modus: string, adresse: boolean, bestaetigt: boolean, ausstehend: boolean}|null>} */
export async function mailBestaetigungStand() {
  /* Demo-Sitzungen fragen keine Mailbestätigung ab (kein Versand im Demoraum, kein 400-Konsolenfehler bei Demo ohne Person). */
  if (zugang && zugang.demo === true) return null;
  if ((await zustellwerte()).mailbestaetigung !== true) return null;
  try {
    const a = await fetch("/zustellung/mailbestaetigung", { headers: kopf() });
    if (!a.ok) { await rumpfVerwerfen(a); return null; }
    return await a.json();
  } catch { return null; }
}
/** @returns {Promise<{ok: boolean, text?: string}>} */
async function mailBestaetigungRuf(weg, rumpf) {
  try {
    const a = await fetch(`/zustellung/mailbestaetigung/${weg}`, { method: "POST", headers: kopf(), body: JSON.stringify(rumpf || {}) });
    let d = null;
    try { d = await a.json(); } catch { /* leer */ }
    return a.ok ? { ok: true } : { ok: false, text: satzBei503(a.status, d) || (d && (d.fehler || d.text)) || "Das hat nicht geklappt." };
  } catch { return { ok: false, text: "Keine Verbindung. Bitte später erneut versuchen." }; }
}
/** Lagen, deren `text` der Satz des Servers ist (nicht eine Rohmeldung des Browsers). */
const SATZ_DES_SERVERS_ARTEN = ["regel", "eintragFest", "modulAus", "monatAbgeschlossen", "abgewiesen", "kalendertag", "schichtmodell"];
/* Z19: Der Server sendet den Code nur an die GESPEICHERTE Adresse. Die Eingabe wird verzögert gespeichert (WARTE): Wer die
   Adresse ändert und gleich „Code senden“ drückt, bekäme den Code sonst an die alte Adresse und die Meldung „verschickt“.
   Darum zuerst abschließen, was aussteht; gelingt das nicht, wird nichts angefordert. */
export async function mailBestaetigungAnfordern() {
  await schreibenAbschliessen();
  if (schreibenAusstehend() || ausstehend()) {
    /* Stabilisierung 15.12.: Woran das Speichern scheiterte, sagt die Leiste; hier steht es auch (Satz des Servers, wenn die Lage
       einen trägt — bei Netz und Serverfehler nur die Leiste, ihr Rohtext ist nichts für diese Zeile). */
    const l = ausstehend();
    const satz = l && (typeof l.grund === "string" && l.grund ? l.grund
      : SATZ_DES_SERVERS_ARTEN.includes(l.art) && typeof l.text === "string" ? l.text : "");
    return { ok: false, text: `Die Adresse ist noch nicht gespeichert.${satz ? ` ${satz}` : ""} Bitte die Meldung zum Speichern beachten und danach erneut versuchen.` };
  }
  return mailBestaetigungRuf("anfordern");
}
export const mailBestaetigen = (code) => mailBestaetigungRuf("bestaetigen", { code: String(code || "").slice(0, 40) });

/** Zustellung gespeicherter Mitteilungen anstoßen — nur ihre Kennungen
    (Commit 4). Empfänger, Wege und Texte bestimmt der Server. Fehler werden
    gemeldet, nicht geworfen. */
export async function zustellen(nachrichten) {
  if (!nachrichten || !nachrichten.length) return { ergebnis: [] };
  try {
    const a = await fetch("/zustellung/senden", { method: "POST", headers: kopf(),
      body: JSON.stringify({ nachrichten }) });
    if (!a.ok) { await rumpfVerwerfen(a); return { ergebnis: [], fehler: `Status ${a.status}` }; }
    return await a.json();
  } catch (e) { return { ergebnis: [], fehler: String(e.message) }; }
}

const b64 = (s) => {
  const p = "=".repeat((4 - (s.length % 4)) % 4);
  const roh = atob((s + p).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...roh].map((c) => c.charCodeAt(0)));
};

const PUSH_ANMELDUNG_GESPERRT_TEXT = "Mitteilungen auf dem Gerät lassen sich derzeit nicht neu einschalten. "
  + "Deine Mitteilungen findest du weiterhin in CENTRIC. Bitte später noch einmal versuchen.";

/**
 * Push einschalten. Fragt den Browser um Erlaubnis — das muss aus einer
 * Nutzerhandlung heraus geschehen, sonst lehnen die Browser ab.
 */
export async function pushEinschalten(personId) {
  if (!pushMoeglich())
    throw new Error("Dieses Gerät unterstützt keine Mitteilungen im Browser. Auf dem iPhone oder iPad: Teilen → „Zum Home-Bildschirm“ wählen und CENTRIC von dort öffnen.");
  const { vapid, pushAnmeldung } = await zustellwerte();
  if (!vapid) throw new Error("Mitteilungen sind für diesen Betrieb noch nicht eingerichtet.");
  /* PUSH-1: Sind neue Anmeldungen serverseitig gesperrt (oder kein VAPID eingerichtet), haben die Servermeldungen
     bewusst Vorrang vor dem Browserstatus „denied“ — die Person soll nicht unnötig Browsereinstellungen ändern. */
  if (pushAnmeldung === false) throw new Error(PUSH_ANMELDUNG_GESPERRT_TEXT);
  if (pushBlockiert())
    throw new Error("Mitteilungen sind in den Browser- oder App-Einstellungen blockiert. Erlaube sie dort, um sie hier einzuschalten.");

  const erlaubnis = await Notification.requestPermission();
  if (erlaubnis !== "granted") throw new Error("Du hast Mitteilungen abgelehnt. "
    + "Das lässt sich in den Browsereinstellungen wieder ändern.");

  const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  const zielSchluessel = b64(vapid);
  const vorhanden = await reg.pushManager.getSubscription();
  /* PROD-33: Nur wiederverwenden, wenn der applicationServerKey zum aktuellen Server-VAPID-Schlüssel passt. */
  const passt = vorhanden && pushSchluesselGleich(vorhanden, zielSchluessel);
  if (vorhanden && !passt) {
    try { await vorhanden.unsubscribe(); } catch { /* trotzdem neu anmelden */ }
    geraetMerken(null);
  }
  const anmeldung = passt ? vorhanden : await reg.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: zielSchluessel });
  const vorherGeraet = geraetEintrag();
  geraetMerken(anmeldung.endpoint, new Date().toISOString());      // M1: fürs synchrone Abmelden + Zeitstempel für 404/410-Abgleich

  /* Die Person kommt aus der Sitzung des Servers, nicht von hier — sonst
     ließe sich die Anmeldung einer Kollegin überschreiben. */
  const a = await fetch("/zustellung/anmelden", { method: "POST", headers: kopf(),
    body: JSON.stringify({ anmeldung: anmeldung.toJSON() }) });
  if (!a.ok) {
    /* PUSH-1: Der Server sperrt neue Anmeldungen (423, grund push-anmeldung-gesperrt): verständlicher Hinweis, die
       Browser-Anmeldung dieses Geräts wird zurückgenommen, damit sie nicht ohne Eintrag im Server stehen bleibt. */
    let d = null;
    try { d = await a.json(); } catch { /* leer */ }
    if (d && d.grund === "push-anmeldung-gesperrt") {
      if (!passt) { try { await anmeldung.unsubscribe(); geraetMerken(null); } catch { /* egal */ } }
      else geraetMerken(vorherGeraet && vorherGeraet.endpoint, vorherGeraet && vorherGeraet.zeit);
      throw new Error(PUSH_ANMELDUNG_GESPERRT_TEXT);
    }
    if (a.status === 404 || a.status === 410) {
      try { await anmeldung.unsubscribe(); } catch { /* egal */ }
      geraetMerken(null);
      throw new Error("Mitteilungen auf diesem Gerät sind auf dem Server nicht mehr verfügbar.");
    }
    if (!passt) { try { await anmeldung.unsubscribe(); geraetMerken(null); } catch { /* egal */ } }
    else geraetMerken(vorherGeraet && vorherGeraet.endpoint, vorherGeraet && vorherGeraet.zeit);
    throw new Error("Die Anmeldung konnte nicht gespeichert werden.");
  }
  return anmeldung.toJSON();
}

export async function pushAusschalten() {
  /* E-9: Der Server entfernt nur die Anmeldung dieses Geräts — der Endpunkt
     wird vor dem Abbestellen gelesen. */
  const da = await diesesGeraet();
  /* L1: Hat der Browser keine Anmeldung mehr (Erlaubnis widerrufen), gilt der gemerkte Endpunkt. */
  const e = da === null ? gemerkterEndpunkt() : null;
  const g = e ? { endpoint: e } : da;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const s = reg && await reg.pushManager.getSubscription();
    if (s) await s.unsubscribe();
    geraetMerken(null);
  } catch { /* egal */ }
  try {
    await fetch("/zustellung/abmelden", { method: "POST", headers: kopf(), body: geraetRumpf(g) });
  } catch { /* egal */ }
}

/* --------------------------------------------------------------------------
   OFFLINEBETRIEB

   Der Dienstarbeiter wurde bisher nur registriert, wenn jemand
   Benachrichtigungen einschaltete. Ohne Netz zeigte die Anwendung die
   Fehlerseite des Browsers — im Kellergeschoss, im Parkhaus, im Funkloch.

   Er wird deshalb jetzt immer eingerichtet, still und ohne Nachfrage. Er
   fragt nichts ab und zeigt nichts an; er sorgt nur dafür, dass die
   Anwendung startet und der letzte Stand lesbar bleibt.
   -------------------------------------------------------------------------- */
export const SW_UPDATE_EREIGNIS = "centric:sw-update";
const SW_UPDATE_ABSTAND_MS = 60 * 60 * 1000;
let swUpdateUeberwacht = false;
let swLetztePruefung = 0;
let swWartenderArbeiter = null;

/** Liefert einen bereits wartenden Dienstarbeiter, falls das Ereignis vor dem Mount eintraf. */
export function swUpdateWartend() {
  return swWartenderArbeiter;
}

function swUpdateMelden(waiting) {
  swWartenderArbeiter = waiting || null;
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") return;
  try { window.dispatchEvent(new CustomEvent(SW_UPDATE_EREIGNIS, { detail: { waiting: swWartenderArbeiter } })); }
  catch { /* ohne Event-Ziel ignorieren */ }
}

function swUpdateUeberwachen(reg) {
  if (!reg || swUpdateUeberwacht) return;
  swUpdateUeberwacht = true;
  swLetztePruefung = Date.now();
  try {
    if (reg.waiting && navigator.serviceWorker.controller) swUpdateMelden(reg.waiting);
    if (typeof reg.addEventListener === "function") {
      reg.addEventListener("updatefound", () => {
        const neu = reg.installing;
        if (!neu || typeof neu.addEventListener !== "function") return;
        neu.addEventListener("statechange", () => {
          if (neu.state === "installed" && navigator.serviceWorker.controller)
            swUpdateMelden(reg.waiting || neu);
        });
      });
    }
    const pruefeUpdate = () => {
      const jetzt = Date.now();
      /* Uhr-Rücksprung-Schutz: fällt jetzt unter swLetztePruefung, wird erneut geprüft statt dauerhaft zu drosseln. */
      if (jetzt >= swLetztePruefung && jetzt - swLetztePruefung < SW_UPDATE_ABSTAND_MS) return;
      swLetztePruefung = jetzt;
      if (typeof reg.update === "function") reg.update().catch(() => {});
    };
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        pruefeUpdate();
      });
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("online", pruefeUpdate);
    }
  } catch { /* Updates dürfen die App nie stören */ }
}

export async function offlineEinrichten() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    swUpdateUeberwachen(reg);
    pushGeraetAuffrischen().catch(() => {});   // E-9/M1: Merker für das synchrone Abmelden
    return true;
  } catch { return false; }
}

/** Beim Abmelden: den gespeicherten Bestand wegräumen. */
export async function offlineDatenLoeschen(inhaber = stempelInhaber()) {
  /* Sofort starten: IndexedDB (Stempelpuffer) kann beim Neuladen nach dem Abmelden noch hängen;
     Personaldaten im Dienstarbeiter-Speicher dürfen nicht darauf warten. */
  const cacheLoeschen = offlineCacheLeeren();
  /* Der Stempelpuffer gehört dazu (Review A2): Bestätigtes der Person wird
     entfernt, Wartendes und Abgelehntes bleiben (kein stiller Verlust), ohne
     Standort, sobald quittiert oder abgelehnt. */
  if (inhaber) {
    try { await PUF.abmeldenAufraeumen(await pufferSpeicher(), inhaber); } catch { /* weiter */ }
    stempelPufferMelden().catch(() => {});
  }
  await cacheLoeschen;
}

/** Den gespeicherten Bestand wegräumen — beim Abmelden und bei jeder
    Anmeldung (Rollenwechsel, WP-37): Ein Gerät, das ohne Abmelden an eine
    andere Person ging, darf deren Bestand nicht offline zeigen. Beide Wege
    laufen unabhängig voneinander; fehlt der Dienstarbeiter, wird trotzdem
    gelöscht. */
export async function offlineCacheLeeren() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const ziel = (reg && (reg.active || reg.waiting)) || navigator.serviceWorker.controller;
    if (ziel) ziel.postMessage({ art: "daten-loeschen" });
  } catch { /* kein Dienstarbeiter — weiter mit dem unmittelbaren Löschen */ }
  /* Unmittelbar — der Dienstarbeiter kann gerade neu starten, und
     Personaldaten sollen dabei nicht liegen bleiben. */
  try {
    if (typeof caches !== "undefined")
      for (const n of await caches.keys()) if (n.startsWith("centric-daten-")) await caches.delete(n);
  } catch { /* egal */ }
}

export const pushMoeglich = () =>
  typeof window !== "undefined" && typeof navigator !== "undefined"
  && "serviceWorker" in navigator && "PushManager" in window
  && typeof Notification !== "undefined" && typeof Notification.requestPermission === "function";
export const pushBlockiert = () =>
  typeof Notification !== "undefined" && Notification.permission === "denied";
export const pushErlaubt = () =>
  typeof Notification !== "undefined" && Notification.permission === "granted";
/** W5 P-2: Ist DIESES Gerät angemeldet? Erlaubnis allein reicht nicht (sie bleibt nach dem Ausschalten bestehen und
    kann ohne je eine Anmeldung erteilt sein). Maßgeblich ist der Merker der Anmeldung (geraetMerken). */
export const pushAktiv = () => pushErlaubt() && !!gemerkterEndpunkt();

/* --------------------------------------------------------------------------
   BETREIBER
   Zugänge erzeugen und einen leeren Betrieb anlegen. Beides nur mit
   Betreiber-Sitzung; der Server prüft das noch einmal.
   -------------------------------------------------------------------------- */

/* `zweifaktor`: der aktuelle Code aus der Authenticator-App (SI-P6). Der Server verlangt ihn, sobald für den
   Betreibercode ein zweiter Faktor eingerichtet ist (in der Auslieferung immer); ein Code gilt nur einmal. */
export async function zugaengeErzeugen(bestand, eintraege, zweifaktor = "", vorgang) {
  const d = await betreiberSenden("/api/zugaenge", { method: "POST",
    body: JSON.stringify({ bestand, eintraege, ...(zweifaktor ? { zweifaktor } : {}), ...(vorgang ? { vorgang } : {}) }) },
  { gueltig: (x) => Array.isArray(x.zugaenge) && x.zugaenge.length === eintraege.length && x.zugaenge.every((z) => z && z.code),
    vorgabe: "Zugänge konnten nicht erzeugt werden.",
    offen: `Ob für den Raum „${bestand}“ Zugänge erzeugt wurden, ist offen; etwaige Codes sind nicht angekommen. `
      + (vorgang ? "Ein erneuter Versuch zeigt, ob sie entstanden sind, ohne zusätzliche zu erzeugen."
        : "Ein neuer Versuch erzeugt zusätzliche Codes — die früheren bleiben bestehen, bis sie gesperrt werden.") });
  return d.zugaenge;
}

/**
 * Ein- oder ausstempeln.
 *
 * Hinaus geht höchstens eine Messung (Breite, Länge, Genauigkeit) — und nur,
 * wenn die Geo-Prüfung im Betrieb eingeschaltet ist (sonst koord = null).
 * Standort, Radius, Uhrzeit und das Urteil liegen auf dem Server — im
 * Browser wäre alles davon manipulierbar, und eine Zeiterfassung, die sich
 * manipulieren lässt, belegt nichts.
 */
export async function stempeln(datum, art, koord, pause = null) {
  /* Ohne Position kann koord nur den Grund als Code tragen ({ grund }: keine_freigabe, timeout, nicht_verfuegbar);
     der Server prüft ihn gegen die Liste. Eine Koordinate geht nie zusammen mit einem Grund hinaus. */
  const ort = koord && typeof koord.lat === "number" && typeof koord.lon === "number" ? koord : null;
  /* Keine Zahl (etwa „abc" im Pausenfeld): keine Angabe senden — nicht NaN, das als null ankäme (Review WP-16). */
  const pauseZahl = pause !== null && pause !== undefined && pause !== "" ? Number(pause) : NaN;
  const body = JSON.stringify({ datum, art,
    ...(art === "ende" && Number.isFinite(pauseZahl) ? { pause: pauseZahl } : {}),
    lat: ort ? ort.lat : null, lon: ort ? ort.lon : null,
    accuracy: ort && typeof ort.accuracy === "number" ? ort.accuracy : null,
    ...(!ort && koord && typeof koord.grund === "string" ? { positionGrund: koord.grund } : {}) });
  /* 429 (WP-47): Der Server hat die Lastgrenze erreicht und NICHTS gespeichert.
     Das ist kein Fehler des Stempels, sondern eine Spitze (Schichtwechsel). Die
     Anfrage wird mit Retry-After höchstens zweimal wiederholt (je bis zu 15 s
     plus 0–20 % Streuung); die Stempelzeit ist die des Servers beim
     erfolgreichen Eintreffen, also höchstens ≈ 36 s später als das Tippen.
     Die Sperre je Person auf dem Server dauert 15 s (schutz.mjs) — eine
     Wiederholung kommt also nach ihrem Ende an. Bleibt es dabei, sagt die
     Meldung ehrlich, dass der Stempel noch NICHT erfasst ist. */
  let wiederholt = 0;
  for (;;) {
    const a = await fetch("/api/stempeln", { method: "POST", headers: kopf(), body });
    if (a.status === 429 && wiederholt < STEMPEL_429_WIEDERHOLUNGEN) {
      wiederholt += 1;
      await new Promise((r) => setTimeout(r, wartezeitMitStreuung(a)));
      continue;
    }
    let d = {};
    try { d = await a.json(); } catch { /* keine Antwort */ }
    if (a.status === 429)
      throw new Error("Gerade stempeln sehr viele gleichzeitig. Dein Stempel ist noch NICHT erfasst — bitte in einigen Sekunden noch einmal tippen.");
    if (!a.ok) throw new Error(satzBei503(a.status, d) || d.text || d.fehler || "Das Stempeln hat nicht geklappt.");
    return d;
  }
}

/** Wiederholungen bei 429 (Lastgrenze) und die Wartezeit nach Retry-After, höchstens 15 s. */
export const STEMPEL_429_WIEDERHOLUNGEN = 2;
export function wartezeit429(antwort) {
  const s = Number(antwort && antwort.headers && antwort.headers.get && antwort.headers.get("retry-after"));
  return Math.min(15, Math.max(1, Number.isFinite(s) && s > 0 ? s : 5)) * 1000;
}

/** Streuung auf die Wartezeit (Review-Auflage M4): 0 bis 20 % länger, nie kürzer
    als Retry-After. Ohne Streuung kämen alle Geräte, die dieselbe Sperre traf,
    im selben Augenblick wieder — und liefen gemeinsam in die nächste. */
export const STEMPEL_429_STREUUNG = 0.2;
export function wartezeitMitStreuung(antwort, zufall = Math.random) {
  const z = Math.min(1, Math.max(0, Number(zufall()) || 0));
  return Math.round(wartezeit429(antwort) * (1 + STEMPEL_429_STREUUNG * z));
}

/**
 * Die eigene Zeit für einen vergangenen Diensttag bestätigen — „wie geplant"
 * (start und ende null) oder abweichend. Der Server prüft und antwortet
 * ausdrücklich; eine verworfene Angabe kommt als Fehler mit Grund zurück,
 * statt im allgemeinen Speichern still zu verschwinden. Geteilter Dienst (GD2): `zweiterAbschnitt` { start, ende } oder
 * null (nicht gearbeitet) gehört zu einer abweichenden Zeit; undefined schickt das Feld nicht mit.
 */
export async function zeitBestaetigen(datum, start, ende, grund, pause, zweiterAbschnitt) {
  const body = JSON.stringify({ datum, start: start || null, ende: ende || null, grund: grund || "",
    ...(pause === undefined || pause === null || pause === "" ? {} : { pause: Number(pause) }),
    ...(zweiterAbschnitt === undefined ? {} : { zweiterAbschnitt }) });
  return meldungSenden(`zeit|${body}`, "Die Zeit ließ sich nicht bestätigen.",
    (signal) => fetch("/api/zeit-bestaetigen", { method: "POST", headers: kopf(), signal, body }));
}

/* Die eigenen Meldewege (Zeit, Korrekturantrag, Krankmeldung) bei Störungen: Wartezeit begrenzt wie beim Speichern; ohne
   lesbare Antwort eine verständliche Meldung statt „Failed to fetch“ oder eines scheinbaren Erfolgs; dieselbe Angabe
   ist nie zweimal gleichzeitig unterwegs (Doppelklick) — beide Aufrufer erhalten dieselbe Antwort. */
const OHNE_ANTWORT = "Keine Antwort vom Server — ob gespeichert wurde, ist offen. Bitte erneut senden; doppelt angelegt wird nichts.";
const meldungenUnterwegs = new Map();
/** @param {string} angabe @param {string} ersatz @param {(signal: AbortSignal) => Promise<Response>} anfrage @returns {Promise<any>} */
function meldungSenden(angabe, ersatz, anfrage) {
  const schluessel = `${token}|${angabe}`;
  const laeuft = meldungenUnterwegs.get(schluessel);
  if (laeuft) return laeuft;
  const gesendet = token;
  const lauf = (async () => {
    const abbruch = new AbortController();
    const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
    let a, d = {};
    try {
      a = await anfrage(abbruch.signal);
      try { d = await a.json(); } catch (e) { if (a.ok || abbruch.signal.aborted) throw e; }
    } catch { throw new Error(OHNE_ANTWORT); } finally { clearTimeout(zeitgeber); }
    /* Wie in ruf(): Die Sitzung endet, die Oberfläche führt zur Anmeldung (app/sitzungsende.js). */
    if (a.status === 401) { sitzungEndet(gesendet); throw new Error("Deine Sitzung ist beendet — nichts gespeichert. Bitte melde dich erneut an."); }
    if (!a.ok) throw new Error(satzBei503(a.status, d) || d.text || d.fehler || ersatz);
    return d;
  })().finally(() => meldungenUnterwegs.delete(schluessel));
  meldungenUnterwegs.set(schluessel, lauf);
  return lauf;
}

/**
 * Die Ist-Zeit eines gestempelten Tages korrigieren (WP-06) — nur Leitung und
 * Planung. Der Stempel bleibt unverändert; die Korrektur wird mit Grund als
 * Ereignis angehängt. Antwort: der gespeicherte Stempel (eintrag) und die
 * abgeleitete Ist-Zeit (erfassung).
 */
/**
 * Krankmeldung in zwei Stufen (RB-2): aktion "melden" ({ personId, von, bis, notiz }), "vorlaeufig" oder
 * "endgueltig" ({ id }). Der Server prüft Rolle, Bereich und Status; die Antwort nennt Kennung und Status.
 */
export async function krankmeldung(aktion, angaben) {
  const body = JSON.stringify({ ...(angaben || {}), aktion });
  return meldungSenden(`krank|${body}`, "Die Krankmeldung ließ sich nicht speichern.",
    (signal) => fetch("/api/krankmeldung", { method: "POST", headers: kopf(), signal, body }));
}

/**
 * Urlaubskonto und Fristen (POST /api/urlaubskonto). angaben: { personId, ereignis }, { einstellung } oder { jahr }
 * (Jahreswechsel). Rechte, Zeitpunkt, Person und Kennung des Ereignisses setzt und prüft der Server.
 */
export async function urlaubskontoSenden(aktion, angaben) {
  const body = JSON.stringify({ aktion, ...angaben });
  return meldungSenden(`urlaubskonto|${body}`, "Der Eintrag ließ sich nicht speichern.",
    (signal) => fetch("/api/urlaubskonto", { method: "POST", headers: kopf(), signal, body }));
}

/** Wiedereintritt (POST /api/wiedereintritt): neuer Beschäftigungszeitraum derselben Person. Nur Leitung. */
export async function wiedereintrittSenden(angaben) {
  const body = JSON.stringify(angaben);
  return meldungSenden(`wiedereintritt|${body}`, "Der Wiedereintritt ließ sich nicht eintragen.",
    (signal) => fetch("/api/wiedereintritt", { method: "POST", headers: kopf(), signal, body }));
}

/** GET /api/zweiter-abschnitt-offen (nur lesend). Ohne Anmeldung oder bei Absage: keine Fälle. */
export async function zweiterAbschnittOffen() {
  if (!token) return [];
  const { status, daten } = await ruf("zweiter-abschnitt-offen");
  return status === 200 && daten && Array.isArray(daten.faelle) ? daten.faelle : [];
}

/* W56 D-2: `zweiterAbschnitt` (geteilter Dienst) — { start, ende } ersetzt, null entfernt, undefined lässt ihn, wie er ist. */
export async function stempelKorrektur(personId, datum, start, ende, grund, pause, zweiterAbschnitt) {
  return entscheidungSenden("stempel-korrektur", "Die Korrektur ließ sich nicht speichern.",
    { personId, datum, start, ende, grund: grund || "",
      ...(pause === undefined || pause === null || pause === "" ? {} : { pause: Number(pause) }),
      ...(zweiterAbschnitt === undefined ? {} : { zweiterAbschnitt }) });
}

/**
 * Einen Korrekturantrag stellen (WP-14): für den eigenen Stempel eines der letzten Tage
 * gewünschter Beginn, gewünschtes Ende, Pause (optional) und Grund.
 */
export async function korrekturAntrag(datum, start, ende, pause, grund) {
  const body = JSON.stringify({ datum, start, ende, grund: grund || "",
    ...(pause === undefined || pause === null || pause === "" ? {} : { pause: Number(pause) }) });
  return meldungSenden(`korrektur|${body}`, "Der Antrag ließ sich nicht stellen.",
    (signal) => fetch("/api/korrektur-antrag", { method: "POST", headers: kopf(), signal, body }));
}

/* Entscheidungen der Leitung und Planung (Korrektur, Antrag, Monatsabschluss) über den Weg der Meldungen: begrenzte
   Wartezeit, 2xx ohne lesbare Antwort ist kein Erfolg, Doppelklick sendet nur einmal. Der Fehler trägt die Angaben der Absage. */
async function entscheidungSenden(weg, ersatz, rumpf) {
  const body = JSON.stringify(rumpf);
  let absage = null;
  try {
    return await meldungSenden(`${weg}|${body}`, ersatz, async (signal) => {
      const a = await fetch(`/api/${weg}`, { method: "POST", headers: kopf(), signal, body });
      if (a.ok) return a;
      const d = await a.json().catch(() => ({}));
      absage = d;
      return /** @type {any} */ ({ ok: false, status: a.status, json: async () => d });
    });
  } catch (e) {
    if (e.message === OHNE_ANTWORT)
      throw new Error("Keine Antwort vom Server — ob gespeichert wurde, ist offen. Bitte die Seite neu laden und den Stand prüfen.");
    const f = e, d = absage;
    /* Der Monatsabschluss trägt wie bisher immer alle vier Angaben, die übrigen nur die vorhandenen. */
    if (d && weg === "monatsabschluss") { f.code = d.code || null; f.offen = d.offen || null; f.vormonate = d.vormonate || null; f.differenz = d.differenz || null; }
    else if (d) for (const k of ["code", "offen", "vormonate", "differenz"]) if (d[k]) f[k] = d[k];
    throw f;
  }
}

/**
 * Monatsabschluss (WP-16): "abschliessen" (Leitung, Planung; bei offenen Prüffällen nur mit trotzPrueffaellen)
 * oder "wiederoeffnen" (nur Leitung, mit Grund). Antwort: der Eintrag des Monats und das Ereignis im Verlauf.
 * Ein Fehler trägt code und offen (Zahlen der offenen Punkte), damit die Oberfläche nachfragen kann, beim Lohnexport
 * dazu vormonate ({ offen, geaendert }: VORMONAT_OFFEN / VORMONAT_GEAENDERT, WP-16 Nachtrag vierter Review A-1).
 * trotzVormonat: { kategorie, grund } — die ausdrückliche Überstimmung offener oder geänderter Vormonate.
 */
export async function monatsabschluss(aktion, monat, { grund = "", trotzPrueffaellen = false, exportStand = null, trotzVormonat = null,
  anlass = "", differenz = null, ohneZweiteFreigabe = null, exportform = "", ergebnis = "" } = {}) {
  /* Lohnexport bestätigen (WP-16, Nachtrag dritter Review H-2): der Stand der ausgegebenen Datei. */
  const stand = exportStand && typeof exportStand === "object"
    ? { abdruck: exportStand.abdruck, stand: exportStand.stand, revision: exportStand.revision, zeilen: exportStand.zeilen } : {};
  const trotz = trotzVormonat && typeof trotzVormonat === "object"
    ? { trotzVormonat: true, vormonatKategorie: trotzVormonat.kategorie, vormonatGrund: trotzVormonat.grund } : {};
  return entscheidungSenden("monatsabschluss", "Der Monatsabschluss ließ sich nicht speichern.",
    { aktion, monat, grund: grund || "", ...(trotzPrueffaellen ? { trotzPrueffaellen: true } : {}), ...stand, ...trotz,
      /* Korrekturrevision (WP-16c): Anlass und die gesehene Differenz (Prüfsumme). */
      ...(anlass ? { anlass } : {}), ...(differenz ? { differenz } : {}),
      /* W9-Lohn 6: Exportform der Korrektur (nur mit Schalter; der Server prüft). */
      ...(exportform ? { exportform } : {}),
      /* W9-Lohn 8: Ergebnis beim Schließen eines Klärungsvorgangs (nur mit Schalter; der Server prüft). */
      ...(ergebnis ? { ergebnis } : {}),
      /* W9-Lohn 5 Nachtrag: Ausnahmeweg der einzigen freigabeberechtigten Person (der Server zählt selbst). */
      ...(ohneZweiteFreigabe && typeof ohneZweiteFreigabe.grund === "string"
        ? { ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: ohneZweiteFreigabe.grund } : {}) });
}

/**
 * Lohnarten des Betriebs setzen (W9-Lohn 2, nur mit Schalter CENTRIC_LOHNARTEN_EDITOR). Antwort: die gespeicherten
 * Lohnarten samt Verlauf (den schreibt nur der Server).
 */
export async function lohnartenSetzen(lohnarten) {
  const a = await fetch("/api/lohnarten", { method: "POST", headers: kopf(), body: JSON.stringify({ lohnarten }) });
  let d = {};
  try { d = await a.json(); } catch { /* keine Antwort */ }
  if (!a.ok) throw new Error(d.text || d.fehler || "Die Lohnarten ließen sich nicht speichern.");
  return d;
}

/** Variante C: Vier-Augen-Prinzip der Lohnabrechnung (GET/POST /api/lohnfreigabe-vieraugen). 401 beendet die Sitzung
 *  (neu anmelden, wie bei anderen Einstellungen); 409/403 tragen Ursache, Lösung und Ziel des Servers. */
export async function vierAugenLaden() {
  const r = await ruf("lohnfreigabe-vieraugen");
  if (r.status !== 200 || !r.daten) throw new Error((r.daten && (r.daten.text || r.daten.fehler)) || "Die Einstellung ließ sich nicht laden.");
  return r.daten;
}
export async function vierAugenSetzen(rumpf) {
  const r = await ruf("lohnfreigabe-vieraugen", { method: "POST", body: JSON.stringify(rumpf) });
  if (r.status < 200 || r.status >= 300) {
    const d = r.daten || {};
    const e = new Error(d.text || d.fehler || "Die Änderung ließ sich nicht speichern.");
    /** @type {any} */ (e).status = r.status;
    if (d.code) /** @type {any} */ (e).code = d.code;
    const vs = d.voraussetzungen || (d.ansicht && d.ansicht.voraussetzungen);
    if (vs) /** @type {any} */ (e).voraussetzungen = vs;
    if (d.ansicht) /** @type {any} */ (e).ansicht = d.ansicht;
    if (d.loesung) /** @type {any} */ (e).loesung = d.loesung;
    throw e;
  }
  return r.daten;
}

/** W71 S6: Zuschlagsregeln mit Quelle und gültig ab (POST /api/zuschlagsregeln, nur mit CENTRIC_LOHNARTEN_EDITOR). */
export async function zuschlagsregelnSetzen(zuschlaege) {
  const a = await fetch("/api/zuschlagsregeln", { method: "POST", headers: kopf(), body: JSON.stringify({ zuschlaege }) });
  let d = {};
  try { d = await a.json(); } catch { /* keine Antwort */ }
  if (!a.ok) throw new Error(d.text || d.fehler || "Die Zuschlagsregeln ließen sich nicht speichern.");
  return d;
}

/** W9-Lohn 4: Zuschlagsbasis je Zuschlagsart (POST /api/zuschlagsbasis, nur mit Schalter). */
export async function zuschlagsbasisSetzen(zuschlagsbasis) {
  const a = await fetch("/api/zuschlagsbasis", { method: "POST", headers: kopf(), body: JSON.stringify({ zuschlagsbasis }) });
  let d = {};
  try { d = await a.json(); } catch { /* keine Antwort */ }
  if (!a.ok) throw new Error(d.text || d.fehler || "Die Zuschlagsbasis ließ sich nicht speichern.");
  return d;
}

/**
 * Einen Korrekturantrag entscheiden (WP-14): "genehmigt" und "abgelehnt" (Leitung, Planung;
 * Ablehnung mit Begründung) oder "zurueckgezogen" (die antragstellende Person).
 * W193 (F12 C): `nachklaerung` — Begründung des nachträglichen Klärungswegs nach Ende der Klärungsfrist (nur dann
 * gesendet); der Fehler trägt `code` (z. B. KLAERUNGSFRIST_ABGELAUFEN), damit die Oberfläche den Weg anbietet.
 */
export async function korrekturEntscheiden(personId, datum, antragId, entscheidung, begruendung, nachklaerung) {
  return entscheidungSenden("korrektur-entscheiden", "Die Entscheidung ließ sich nicht speichern.",
    { personId, datum, antragId, entscheidung, begruendung: begruendung || "", ...(nachklaerung ? { nachklaerung } : {}) });
}

/**
 * Eine Selbstauskunft (Antrag, WP-15) entscheiden: "genehmigt" oder "abgelehnt" (Leitung, Planung; Ablehnung
 * mit Begründung) oder "zurueckgezogen" (die Person selbst). Antwort: antrag, eintrag (neuer Stand von
 * erfassung[Person|Tag]) und bei der Freigabe die Regelhinweise.
 */
export async function selbstauskunftEntscheiden(personId, datum, antragId, entscheidung, begruendung, nachklaerung) {
  return entscheidungSenden("selbstauskunft-entscheiden", "Die Entscheidung ließ sich nicht speichern.",
    { personId, datum, antragId, entscheidung, begruendung: begruendung || "", ...(nachklaerung ? { nachklaerung } : {}) });
}

/**
 * Einen Zugang zurückziehen. Bis zu dieser Fassung gab es dafür keinen Weg:
 * Codes ließen sich anlegen, aber nie wieder abschalten.
 *
 * Entweder den Code selbst übergeben, seine Prüfsumme, die öffentliche
 * Demo-Kennung (id aus /api/demos), die gekürzte Kennung aus der
 * Verwalterübersicht, oder mit alleDesBetriebs sämtliche Zugänge des
 * Betriebs auf einmal — der eigene bleibt dabei bestehen.
 */
export async function zugangSperren({ code, pruefsumme, id, kennung, alleDesBetriebs, einladung, eigenenSperren } = {}) {
  /* `text` trägt den Satz, der weiterhilft — etwa, dass die Anmeldung jünger als zwanzig Minuten sein muss. */
  return betreiberSenden("/api/zugang-sperren", { method: "POST",
    body: JSON.stringify({ code, pruefsumme, id, kennung, alleDesBetriebs: !!alleDesBetriebs, einladung, eigenenSperren }) },
  { gueltig: (d) => d.ok === true && Number.isFinite(d.gesperrt), vorgabe: "Der Zugang konnte nicht gesperrt werden.",
    offen: "Ob der Zugang gesperrt wurde, ist offen. Bitte die Liste neu laden und prüfen, bevor du dich darauf verlässt." });
}

/**
 * Die Zugänge eines Raums — Betreiber, über die Sitzung. Ohne Codes, ohne
 * Prüfsummen; die gekürzte Kennung genügt zum Sperren, der eigene Zugang
 * ist als `eigen` markiert.
 */
export async function zugaengeUebersicht(raum) {
  /* Ohne Raum nimmt der Server den Raum der Sitzung — den Demoraum. */
  const { status, daten } = await ruf(`zugaenge-uebersicht${raum ? `?bestand=${encodeURIComponent(raum)}` : ""}`);
  if (status === 429 && daten?.text) throw new Error(`Zu viele Abrufe. ${daten.text}`);
  if (status !== 200 || !Array.isArray(daten?.zugaenge))
    throw new Error(daten?.text || daten?.fehler || "Die Übersicht konnte nicht geladen werden.");
  return daten;
}

/** Zufällige Kennung eines Betreibervorgangs: dieselbe bei jedem neuen Versuch, damit der Server nichts doppelt anlegt. */
export const vorgangKennung = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/* S-7: `{ neu: true }` lässt den Server eine zufällige Raumkennung ohne Namen vergeben; sie steht in `bestand` der
   Antwort. */
export async function bestandAnlegen(bestand, inhalt, vorlage, { neu = false, vorgang } = {}) {
  return betreiberSenden("/api/bestand-anlegen", { method: "POST",
    body: JSON.stringify({ ...(neu ? { neu: true, inhalt, vorlage } : { bestand, inhalt, vorlage }), ...(vorgang ? { vorgang } : {}) }) },
  { gueltig: (d) => d.ok === true && typeof d.bestand === "string" && !!d.bestand,
    vorgabe: "Der Betrieb konnte nicht angelegt werden.",
    offen: "Ob der Betrieb angelegt wurde, ist offen. " + (vorgang
      ? "Bitte mit unveränderten Angaben erneut versuchen — dann entsteht kein zweiter Datenraum. "
      : "Ein neuer Versuch kann einen weiteren, zweiten Datenraum anlegen; ")
      + "Zugänge wurden noch nicht erzeugt." });
}

/* --------------------------------------------------------------------------
   KALENDER-FEED
   Der Verweis trägt ein eigenes Geheimnis, nicht die Sitzung — ein Kalender
   kann sich nicht anmelden.
   -------------------------------------------------------------------------- */

export async function kalenderEinrichten(personId, alt) {
  const a = await fetch("/kalender/einrichten", { method: "POST", headers: kopf(),
    body: JSON.stringify({ personId, alt: alt || null }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok || !d || d.ok !== true || !d.verweis || !d.geheim)
    throw new Error((d && (d.text || d.fehler)) || "Der Kalender konnte nicht eingerichtet werden.");
  return d;
}

/* Kompatibilitätsweg vor WP-24: POST /kalender/daten prüft die Eingabe und
   antwortet mit { ok: true, termine, live: true }; gespeichert wird nichts, da
   der Feed live aus dem Bestand rechnet (server/funktionen/kalender.mjs). */
export async function kalenderDaten(geheim, name, betrieb, termine) {
  const a = await fetch("/kalender/daten", { method: "POST", headers: kopf(),
    body: JSON.stringify({ geheim, name, betrieb, termine }) });
  let d = {};
  try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
  if (!a.ok) throw new Error(d.fehler || "Die Termine konnten nicht übertragen werden.");
  return d;
}

/**
 * W80 F6: Stand der Umstellung der Kalender-Altfeeds (nur mit CENTRIC_KALENDER_UMSTELLUNG; sonst und bei jedem Fehler null —
 * dann zeigt die Oberfläche keinen Hinweis). { stichtag, fruehestens, gesperrt, eigeneAltLinks, neuerLink, betriebAltLinks? }
 */
/** W81 F9: Berichtigung nach Art. 16 DSGVO als Nachtrag (POST /api/modul-berichtigung, nur mit CENTRIC_BERICHTIGUNG_NACHTRAG).
    Rückgabe: { ok: true, … } oder { ok: false, fehler }. */
export async function modulBerichtigung(rumpf) {
  try {
    const a = await fetch("/api/modul-berichtigung", { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) });
    let d = {};
    try { d = await a.json(); } catch { /* keine Antwort */ }
    if (a.ok && d && d.ok === true) return { ...d, ok: true };
    /* 2xx ohne Bestätigung ist kein Erfolg. */
    if (a.ok) return { ok: false, fehler: "Der Server hat die Berichtigung nicht bestätigt. Bitte neu laden und prüfen." };
    return { ok: false, fehler: (d && (d.text || d.fehler)) || "Die Berichtigung ließ sich nicht speichern." };
  } catch { return { ok: false, fehler: "Keine Verbindung zum Server. Bitte erneut versuchen." }; }
}

export async function kalenderUmstellung() {
  try {
    const a = await fetch("/kalender/umstellung", { headers: kopf() });
    if (!a.ok) { await rumpfVerwerfen(a); return null; }
    const d = await a.json();
    return d && typeof d === "object" && typeof d.fruehestens === "string" ? d : null;
  } catch { return null; }
}

export async function kalenderLoeschen(geheim) {
  const a = await fetch("/kalender/loeschen", { method: "POST", headers: kopf(),
    body: JSON.stringify({ geheim }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok || !d || d.ok !== true)
    throw new Error((d && (d.text || d.fehler)) || "Der Kalender konnte nicht abgeschaltet werden.");
  return d;
}

/** Auswertung für den Betriebsrat (WP-27): { status: "fertig", auswertung } oder { status: "berechnet", retryNachMs }. */
export async function brAuswertung() {
  const a = await fetch("/api/br-auswertung", { headers: kopf() });
  const d = await a.json().catch(() => ({}));
  if (!a.ok && a.status !== 202) throw new Error(d.fehler || "Die Auswertung konnte nicht geladen werden.");
  return d;
}

/* W72: Betreiberfreigabe des Lohnfreigaberechts (dunkel hinter CENTRIC_LOHN_FREIGABE_PERSON; ohne Schalter 404 → null).
   Die Liste kommt ohne Namen; Name und Kontakte nur aus der Freigabeansicht (frischer Code, nur „wartet“). */
const lohnfreigabeAntwort = async (a, gesendet = token) => {
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    if (a.status === 401 && !(d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch"))) {
      sitzungEndet(gesendet);
    }
    const nachricht = satzBei503(a.status, d)
      || (a.status === 429 && d && typeof d.text === "string" && d.text.trim() ? `Zu viele Versuche. ${d.text.trim()}` : null)
      || (d && d.neuAnmelden === true && typeof d.text === "string" && d.text.trim()
        ? `${d.fehler ? `${d.fehler} ` : ""}${d.text.trim()}`
        : null)
      || (d && d.fehler)
      || (d && d.text)
      || "Das hat nicht geklappt.";
    const e = new Error(nachricht);
    /** @type {any} */ (e).status = a.status;
    if (d.code) /** @type {any} */ (e).code = d.code;
    if (d.vertretung) /** @type {any} */ (e).vertretung = d.vertretung;
    if (d.zweifaktor) /** @type {any} */ (e).zweifaktor = d.zweifaktor;
    if (d.neuAnmelden === true) /** @type {any} */ (e).neuAnmelden = true;
    throw e;
  }
  return d;
};
const lohnfreigabeRuf = async (pfad, opt = null) => {
  const gesendet = token;
  let a;
  try { a = await fetch(pfad, opt ? { ...opt, headers: kopf() } : { headers: kopf() }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  return lohnfreigabeAntwort(a, gesendet);
};
export async function lohnfreigabeWartend() {
  const gesendet = token;
  let a;
  try { a = await fetch("/api/lohnfreigabe-wartend", { headers: kopf() }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  if (a.status === 404) { await rumpfVerwerfen(a); return null; }
  return lohnfreigabeAntwort(a, gesendet);
}
export async function lohnfreigabeAnsicht(mandantId, kennung, zweifaktor) {
  return lohnfreigabeRuf("/api/lohnfreigabe-freigabeansicht", { method: "POST",
    body: JSON.stringify({ mandantId, kennung, zweifaktor }) });
}
export async function lohnfreigabeEntscheiden(rumpf) {
  return lohnfreigabeRuf("/api/lohnfreigabe-betreiberfreigabe", { method: "POST",
    body: JSON.stringify(rumpf) });
}
/** Einzelrecht „Lohnfreigabe“ erteilen oder entziehen (nur Leitung persönlich mit 2FA und frischer Anmeldung; ohne Schalter 404). */
export async function lohnfreigabeRecht({ personId, erteilen }) {
  return lohnfreigabeRuf("/api/lohnfreigabe-recht", { method: "POST",
    body: JSON.stringify({ personId, erteilen }) });
}
/** Dokumentierter Datenrettungsauftrag der Leitung an einem offenen Klärungsfall (ohne Schalter 404). */
export async function korrekturDatenrettungsauftrag({ art = "antrag", personId, datum, antragId, grund }) {
  const a = await fetch("/api/korrektur-datenrettungsauftrag", { method: "POST", headers: kopf(),
    body: JSON.stringify({ art, personId, datum, antragId, grund }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const e = new Error(satzBei503(a.status, d) || d.text || d.fehler || "Der Datenrettungsauftrag ließ sich nicht speichern.");
    /** @type {any} */ (e).status = a.status;
    if (d.code) /** @type {any} */ (e).code = d.code;
    throw e;
  }
  return d;
}

/* Identitätsklärung der Leitungspersonen (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag: Variante A): Liste je Betrieb und
   Bestätigen/Zurücknehmen mit frischem Code. Nur der Betreiber mit zweitem Faktor; der Server prüft alles. */
export async function identitaetsklaerungen() {
  return lohnfreigabeAntwort(await fetch("/api/identitaetsklaerungen", { headers: kopf() }));
}
/* Öffnen EINES Betriebs mit frischem Code: erst dann Namen, Stände und Verknüpfungen (die Liste bleibt ohne Namen). */
export async function identitaetOeffnen(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/identitaetsklaerung-oeffnen", { method: "POST", headers: kopf(),
    body: JSON.stringify(rumpf) }));
}
export async function identitaetKlaeren(rumpf) {
  return betreiberSenden("/api/identitaetsklaerung", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true, vorgabe: "Die Klärung ließ sich nicht speichern.",
      offen: "Ob die Klärung gespeichert wurde, ist offen. Bitte die Liste neu laden und prüfen, bevor du erneut sendest." });
}
/* Trennung verknüpfter Einträge (Variante A): nur Betreiber mit frischem Code; der Server prüft alles. */
export async function personenTrennen(rumpf) {
  return betreiberSenden("/api/personentrennung", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true, vorgabe: "Die Trennung ließ sich nicht speichern.",
      offen: "Ob die Trennung gespeichert wurde, ist offen. Bitte die Liste neu laden und prüfen, bevor du erneut sendest." });
}
/* BE-25 / BE-22: Pilot-Dublettenprüfung (nur Betreiber mit 2FA, Liste ohne personenbezogene Daten). */
export async function pilotDubletten() {
  return lohnfreigabeAntwort(await fetch("/api/pilot-dubletten", { headers: kopf(), cache: "no-store" }));
}
export async function pilotDubletteOeffnen(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/pilot-dubletten-oeffnen", { method: "POST", headers: kopf(),
    body: JSON.stringify(rumpf), cache: "no-store" }));
}
export async function pilotDubletteEntscheiden(rumpf) {
  return betreiberSenden("/api/pilot-dubletten-entscheiden", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true, vorgabe: "Die Entscheidung ließ sich nicht speichern.",
      offen: "Ob die Entscheidung gespeichert wurde, ist offen. Bitte die Liste neu laden und prüfen, bevor du erneut sendest." });
}

/* W89 (F2, dunkel hinter CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): Tarifwechsel über den eigenen Weg — { mandantId, zu, zustimmung, ab,
   zweifaktor }; der Server prüft alles (Zustimmung, Folgemonat, Code). Fehler mit status und code wie bei der Lohnfreigabe. */
export async function tarifwechsel(rumpf) {
  return betreiberSenden("/api/tarifwechsel", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true && !!d.tarif && !!d.ab, vorgabe: "Das hat nicht geklappt.",
      offen: "Ob der Tarifwechsel erfasst wurde, ist offen. Bitte die Seite neu laden und prüfen, bevor du erneut sendest." });
}

/* FB6-10: Preisversion eines Betriebs auf die aktuelle Version wechseln — { mandantId, von };
   Datum setzt der Server, wirkt ab dem Folgemonat (keine rückwirkende Rechnungsänderung). */
export async function preisversionWechseln(rumpf) {
  return betreiberSenden("/api/preisversion", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true && typeof d.preisversion === "string" && Array.isArray(d.preisversionZustimmungen),
      vorgabe: "Die Preisversion ließ sich nicht wechseln.",
      offen: "Ob die Preisversion gewechselt wurde, ist offen. Bitte die Seite neu laden und prüfen, bevor du erneut sendest." });
}

/* Variante C (01.01.2027): Wiederherstellung des Vier-Augen-Prinzips nach Hostverlust aus signierter Quittung —
   { mandantId, wiederherstellen: Quittung, bestaetigt?, zweifaktor }. Einführen/Zurücknehmen läuft über POST /api/lohnfreigabe-vieraugen. */
export async function lohnfreigabeStandard(rumpf) {
  return betreiberSenden("/api/lohnfreigabe-standard", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true && !!d.ereignis && typeof d.ereignis.aktion === "string" && typeof d.ereignis.ab === "string",
      vorgabe: "Der Lohn-Standard ließ sich nicht aktualisieren.",
      offen: "Ob die Änderung am Lohn-Standard gespeichert wurde, ist offen. Bitte die Seite neu laden und prüfen, bevor du erneut sendest." });
}

/** Betriebslage und Selbststarts — nur für den Betreiber. */
export async function lage(tage) {
  const a = await fetch(`/lage?tage=${tage || 30}`, { headers: kopf() });
  const d = await a.json();
  if (!a.ok) throw new Error(d.fehler || "Die Lage konnte nicht geladen werden.");
  return d;
}

/** Protokoll-Einsicht der Betreiberkonsole: Zeitraum in Tagen, optional nach Art und Ausgang gefiltert (der Server filtert vor der Kürzung). */
export async function lageProtokoll({ tage = 7, art = "", ausgang = "", zeilen = 100 } = {}) {
  const q = new URLSearchParams({ tage: String(tage), zeilen: String(zeilen) });
  if (art) q.set("art", art);
  if (ausgang) q.set("ausgang", ausgang);
  const a = await fetch(`/lage?${q}`, { headers: kopf() });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) throw new Error(d.fehler || "Das Protokoll konnte nicht geladen werden.");
  return d;
}

/* Nr. 32/33: Handlungen an den Meldungen der Überwachung (quittieren, Datenschutzvorfall, Push) — nur Betreiber. */
export async function lageHandlung(rumpf) {
  return betreiberSenden("/lage", { method: "POST", body: JSON.stringify(rumpf) },
    { gueltig: (d) => d.ok === true, vorgabe: "Das hat nicht geklappt.",
      offen: "Ob die Änderung gespeichert wurde, ist offen. Bitte die Seite neu laden." });
}

/** Push der Betreiberalarme auf diesem Gerät einschalten; der öffentliche VAPID-Schlüssel kommt aus /lage. */
export async function betreiberPushEinschalten(vapid, zweifaktor = undefined) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    throw new Error("Dieses Gerät unterstützt keine Mitteilungen.");
  if (!vapid) throw new Error("Push ist auf dem Server noch nicht eingerichtet.");
  if (await Notification.requestPermission() !== "granted")
    throw new Error("Du hast Mitteilungen abgelehnt. Das lässt sich in den Browsereinstellungen wieder ändern.");
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  const zielSchluessel = b64(vapid);
  const vorhanden = await reg.pushManager.getSubscription();
  const passt = vorhanden && pushSchluesselGleich(vorhanden, zielSchluessel);
  if (vorhanden && !passt) {
    try { await vorhanden.unsubscribe(); } catch { /* trotzdem neu anmelden */ }
  }
  const anmeldung = passt ? vorhanden : await reg.pushManager.subscribe({
    userVisibleOnly: true, applicationServerKey: zielSchluessel });
  return lageHandlung({ aktion: "push-anmelden", anmeldung: anmeldung.toJSON(), ...(zweifaktor ? { zweifaktor } : {}) });
}

/* WP-18: Einladungen. Die Leitung stellt für eine Person ihres Betriebs eine Einladung aus (mit Sitzung); die Person
   löst sie ohne Sitzung ein und bekommt dabei einmal ihren persönlichen Zugangscode. Geprüft wird serverseitig
   (server/lib/einladungen.mjs). */
/* Wege der Leitung unter Störung: Wartezeit begrenzt; ohne lesbare Antwort gilt nichts als gelungen (sonst stünde
   eine leere Einladung da) und `offen` sagt der Maske, dass der Server schon geschrieben haben kann. */
async function leitungSenden(anfrage, vorgabe, offenText) {
  const offen = (text, status) => Object.assign(new Error(text), { status, offen: true, bestaetigung: null });
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a, d = null;
  try {
    a = await anfrage(abbruch.signal);
    try { d = await a.json(); } catch { /* keine JSON-Antwort */ }
  } catch { throw offen(offenText, 0); } finally { clearTimeout(zeitgeber); }
  if (a.status === 401) sitzungEndet(gesendet);
  if (a.ok && d) return d;
  if (!d && (a.ok || a.status >= 500)) throw offen(offenText, a.status);
  if (a.status === 429)
    throw Object.assign(new Error(`Zu viele Versuche. ${(d && d.text) || "Bitte warte einen Moment."}`), { status: 429 });
  /* B1: 403 mit `bestaetigung` heißt „frische Bestätigung nötig" — die Ansicht fragt danach. */
  const satz = satzBei503(a.status, d) || (a.status === 409 ? grundUndHinweis(d) : null);
  throw Object.assign(new Error(satz || (d && d.fehler) || vorgabe),
    { status: a.status, offen: a.status === 500, bestaetigung: (d && d.bestaetigung) || null,
      zweiteLeitung: (d && d.zweiteLeitung) || null });
}

/* `zweiteLeitung`: Zustimmung einer weiteren Leitung, nur wenn der Server sie verlangt (403 mit `zweiteLeitung`). */
export async function einladungAusstellen(personId, bestaetigung, zweiteLeitung) {
  return leitungSenden((signal) => fetch("/api/einladung", { method: "POST", headers: kopf(), signal,
    body: JSON.stringify({ personId, ...(bestaetigung ? { bestaetigung } : {}), ...(zweiteLeitung ? { zweiteLeitung } : {}) }) }),
  "Die Einladung konnte nicht ausgestellt werden.",
  "Keine Antwort vom Server — ob eine Einladung ausgestellt wurde, ist offen. Bitte erneut ausstellen: "
    + "Eine neue Einladung macht eine frühere ungültig.");
}

/* Stapeleinladung (Schalter CENTRIC_EINLADUNG_STAPEL, server/lib/einladung-stapel.mjs): vorschau, start, status, wiederholen,
   abbrechen, fortsetzen über einen Weg. Der Start trägt die frische Bestätigung (B1) wie die Einzeleinladung. Ist der Weg
   abgeschaltet, antwortet der Server 404 — die Maske zeigt die Karte dann nicht. */
export async function einladungStapel(rumpf) {
  const lesend = rumpf && (rumpf.aktion === "vorschau" || rumpf.aktion === "status");
  return leitungSenden((signal) => fetch("/api/einladung/stapel", { method: "POST", headers: kopf(), signal, body: JSON.stringify(rumpf || {}) }),
    lesend ? "Der Stand der Stapeleinladung konnte nicht geladen werden." : "Die Stapeleinladung konnte nicht ausgeführt werden.",
    lesend ? "Keine Antwort vom Server. Bitte erneut versuchen."
      : "Keine Antwort vom Server — ob der Stapel gestartet wurde, ist offen. Bitte den Stand der Stapeleinladung ansehen, bevor du erneut startest.");
}

/* E-16: Ersteinrichtungscode für den zweiten Faktor am Konto einer Person des Betriebs (nie für sich selbst; der
   Server entscheidet). Frische Bestätigung wie beim Einladen (B1). Der Code erscheint nur in dieser Antwort. */
export async function faktorcodeAusstellen(personId, bestaetigung) {
  return leitungSenden((signal) => fetch("/api/einladung/faktorcode", { method: "POST", headers: kopf(), signal,
    body: JSON.stringify({ personId, ...(bestaetigung ? { bestaetigung } : {}) }) }),
  "Der Code konnte nicht ausgestellt werden.",
  "Keine Antwort vom Server — ob ein Code ausgestellt wurde, ist offen. Bitte erneut ausstellen: "
    + "Ein neuer Code macht einen früheren ungültig.");
}

/* B3-2 (Entscheidung 04.12.2026 11:00 Nr. 4): gemeinsame Zugangscodes des eigenen Betriebs — nur lesend, nur die Leitung.
   Antwort { codes: [{ kennung, rolle, art, person?, seit }], uebergang: { tag, frist, faellig, faelligAb } | null }. */
export async function gemeinsameZugaenge() {
  const a = await fetch("/api/zugaenge-gemeinsam", { headers: kopf() });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Die gemeinsamen Zugangscodes konnten nicht geladen werden."); f.status = a.status; throw f; }
  return d;
}

/* W198 (F32): Geltungsbereich eines Betriebsratszugangs ohne Person festlegen (nur mit CENTRIC_BR_GELTUNG_SERVER; der Server prüft). */
export async function brEinheitSetzen({ kennung, einheit }) {
  const a = await fetch("/api/zugang-br-einheit", { method: "POST", headers: kopf(), body: JSON.stringify({ kennung, einheit }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.text || d.fehler || "Der Geltungsbereich konnte nicht festgelegt werden."); f.status = a.status; throw f; }
  return d;
}

/* N-04 b: Zuständigkeit eines Betriebsratszugangs ohne Person vorbereiten; `einheit` null entfernt (nur mit
   CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG; der Server prüft). `text` erklärt etwa die nötige frische Anmeldung. */
export async function brZustaendigkeitSetzen({ kennung, einheit }) {
  const a = await fetch("/api/zugang-br-zustaendigkeit", { method: "POST", headers: kopf(), body: JSON.stringify({ kennung, einheit }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.text || d.fehler || "Die Zuständigkeit konnte nicht gespeichert werden."); f.status = a.status; throw f; }
  return d;
}

/* E7W-LISTE: Benennungen der Vertretung im eigenen Betrieb — nur lesend (POST /api/vertretung/liste, nur mit
   CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG; der Server prüft Rolle und Betrieb). Antwort { benennungen: [{ id, stand,
   benannt, wirksamFruehestens, widersprochen, vonMir }] }, ohne Code und ohne Personenkennung. */
export async function vertretungListe() {
  const a = await fetch("/api/vertretung/liste", { method: "POST", headers: kopf(), body: "{}" });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Die Benennungen konnten nicht geladen werden."); f.status = a.status; throw f; }
  return d;
}

/* E7-W: Benennen, Widersprechen, Gegenzeichnen (dieselben Schalter; Rechte, Betrieb und Fachregeln prüft allein der Server).
   Antworten und Fehler wie bei den Wegen der Leitung oben (`bestaetigung`: frische Bestätigung nötig, `offen`: Ausgang unbekannt). */
const vertretungSenden = (weg, rumpf, vorgabe, offenText) => leitungSenden((signal) =>
  fetch(`/api/vertretung/${weg}`, { method: "POST", headers: kopf(), signal, body: JSON.stringify(rumpf) }), vorgabe, offenText);
export const vertretungBenennen = (bestaetigung) => vertretungSenden("benennen", bestaetigung ? { bestaetigung } : {},
  "Die Vertretung konnte nicht benannt werden.",
  "Keine Antwort vom Server — ob eine Benennung angelegt wurde, ist offen. Bitte die Liste prüfen; einer Benennung, "
    + "deren Zugangscode du nicht gesehen hast, widersprechen.");
export const vertretungWidersprechen = (id) => vertretungSenden("widersprechen", { id },
  "Der Widerspruch konnte nicht gespeichert werden.", "Keine Antwort vom Server — ob der Widerspruch gilt, ist offen. Bitte erneut widersprechen.");
export const vertretungGegenzeichnen = (id, bestaetigung) => vertretungSenden("gegenzeichnen", { id, ...(bestaetigung ? { bestaetigung } : {}) },
  "Die Gegenzeichnung konnte nicht gespeichert werden.", "Keine Antwort vom Server — ob die Gegenzeichnung gilt, ist offen. Bitte die Liste prüfen.");

export const vertretungWegBestaetigen = (id, bestaetigung) => vertretungSenden("rueckrufweg-bestaetigen", { id, ...(bestaetigung ? { bestaetigung } : {}) },
  "Der Rückrufweg konnte nicht bestätigt werden.", "Keine Antwort vom Server — ob der Rückrufweg bestätigt ist, ist offen. Bitte erneut bestätigen.");

/* W8-B: Betreiber-Notwege (Rückrufweg hinterlegen, verifizierten Rückruf vermerken, Notweg Datenrettung).
   Über lohnfreigabeAntwort, damit 401 bei falschem/fehlendem frischem 2FA-Code die Sitzung nicht beendet. */
export async function vertretungRueckrufwegHinterlegen({ bestand, mandantId, bezug, person, zweifaktor }) {
  return lohnfreigabeRuf("/api/vertretung/rueckrufweg-hinterlegen", { method: "POST",
    body: JSON.stringify({ bestand, mandantId, bezug, person, zweifaktor }) });
}
export async function vertretungRueckrufVermerken({ id, rueckrufweg, zweifaktor }) {
  return lohnfreigabeRuf("/api/vertretung/rueckruf-vermerken", { method: "POST",
    body: JSON.stringify({ id, rueckrufweg, zweifaktor }) });
}
export async function korrekturBetreiberfreigabe(rumpf) {
  return lohnfreigabeRuf("/api/korrektur-betreiberfreigabe", { method: "POST",
    body: JSON.stringify(rumpf) });
}

/* WP-I4: Plan-Probelauf einer gespeicherten Vorgabe — nur lesend (nur mit CENTRIC_VORGABEN_PROBELAUF; der Server prüft). */
export async function vorgabenProbelauf({ id, ym }) {
  const a = await fetch("/api/vorgaben-probelauf", { method: "POST", headers: kopf(), body: JSON.stringify({ id, ym }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Der Probelauf ist gerade nicht möglich."); f.status = a.status; f.code = d.code; throw f; }
  return d;
}

/* 1B: historische Dienstpläne — ohne Rumpf lesen, mit Rumpf speichern oder löschen (nur Leitung; der Server prüft). */
export async function planhistorie(rumpf) {
  const gesendet = token;
  let a;
  try { a = await fetch("/api/planhistorie", rumpf ? { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) } : { headers: kopf() }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const f = new Error(satzBei503(a.status, d) || (a.status === 409 ? grundUndHinweis(d) : null) || d.fehler || "Die historischen Pläne sind gerade nicht verfügbar.");
    f.status = a.status; f.code = d.code; throw f;
  }
  return d;
}

/* WP-I19: Altplan-Vorschau — nur lesend, nichts gespeichert (nur mit CENTRIC_ALTPLAN_VORSCHAU; der Server prüft). */
export async function altplanVorschau({ tabelle, jahr, standortId, vorlageId }) {
  const koerper = {
    tabelle,
    ...(jahr ? { jahr } : {}),
    ...(standortId && vorlageId ? { standortId, vorlageId } : {}),
  };
  const a = await fetch("/api/altplan-vorschau", { method: "POST", headers: kopf(), body: JSON.stringify(koerper) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const f = new Error(d.text || d.fehler || "Die Vorschau ist gerade nicht möglich.");
    f.status = a.status;
    if (d && d.code !== undefined) f.code = d.code;
    if (d && d.grund !== undefined) f.grund = d.grund;
    f.daten = d;
    throw f;
  }
  return d;
}

/* ALT-06 § 5: Bestätigte, widerrufbare Altplan-Zuordnungen je Standort und Vorlage (fail-closed über Server-RBAC). */
export async function altplanZuordnungenLaden({ standortId, vorlageId }) {
  const params = new URLSearchParams({ standortId: String(standortId || ""), vorlageId: String(vorlageId || "") });
  const a = await fetch(`/api/altplan/zuordnungen?${params.toString()}`, { method: "GET", headers: kopf() });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Zuordnungen konnten nicht geladen werden."); f.status = a.status; f.code = d.code; throw f; }
  return d;
}

export async function altplanZuordnungSpeichern({ id, standortId, vorlageId, typ = "kuerzel", rohCode, ziel, legendeHash }) {
  const koerper = {
    standortId,
    vorlageId,
    ...(id ? { id } : { typ, rohCode }),
    ziel,
    ...(legendeHash !== undefined ? { legendeHash } : {}),
  };
  const a = await fetch("/api/altplan/zuordnungen", { method: "POST", headers: kopf(), body: JSON.stringify(koerper) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Zuordnung konnte nicht gespeichert werden."); f.status = a.status; f.code = d.code; throw f; }
  return d;
}

export async function altplanZuordnungWiderrufen({ id, standortId, vorlageId }) {
  const a = await fetch(`/api/altplan/zuordnungen/${encodeURIComponent(String(id || ""))}/widerrufen`, {
    method: "POST",
    headers: kopf(),
    body: JSON.stringify({ standortId, vorlageId }),
  });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.fehler || "Zuordnung konnte nicht widerrufen werden."); f.status = a.status; f.code = d.code; throw f; }
  return d;
}

/* F7B/58: Explizite Freigabe (geprueft -> freigegeben) und bestätigte Übernahme (freigegeben -> verworfen).
   Strikt fail-closed: 0 Netzanfragen im Demo-Modus, ohne freigegebenen Serverstatus oder bei ungültiger Kennung. */
const ALTPLAN_UPLOAD_ID_MUSTER = /^[A-Za-z0-9_-]{16,64}$/;

/** @param {Record<string, any> | null | undefined} status */
function altplanUploadStatusErlaubt(status) {
  return !!status && typeof status === "object" && !Array.isArray(status)
    && status.aktiviert === true
    && status.notschalterAktiv !== true
    && (status.lokalBereit === true || status.bereit === true);
}

/**
 * @param {string} id
 * @param {"freigeben" | "uebernommen"} aktion
 * @param {Record<string, any> | null | undefined} status
 */
async function altplanUploadAktion(id, aktion, status) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const sauberId = typeof id === "string" ? id.trim() : "";
  if (!ALTPLAN_UPLOAD_ID_MUSTER.test(sauberId)) {
    throw Object.assign(new Error("Ungültige Kennung."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/altplan-upload/${encodeURIComponent(sauberId)}/${aktion}`, {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json" }),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : (aktion === "freigeben" ? "Die Freigabe ist derzeit nicht möglich." : "Die Übernahme konnte nicht bestätigt werden.");
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.id !== "string" || !d.id) {
    throw Object.assign(new Error("Die Serverantwort konnte nicht verarbeitet werden."), { status: a.status, code: "UPLOAD_FEHLER" });
  }
  return d;
}

/** @param {string} id @param {Record<string, any> | null | undefined} status */
export function altplanUploadFreigeben(id, status) {
  return altplanUploadAktion(id, "freigeben", status);
}

/** @param {string} id @param {Record<string, any> | null | undefined} status */
export function altplanUploadUebernommen(id, status) {
  return altplanUploadAktion(id, "uebernommen", status);
}

/**
 * E26: Listet offene, nicht abgelaufene Quarantäne-Uploads des eigenen Mandanten
 * zur Wiederaufnahme nach Seitenreload oder Unterbrechung (ohne Dateibytes).
 * @param {Record<string, any> | null | undefined} status
 */
export async function altplanUploadsOffen(status) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch("/api/altplan-upload", {
      method: "GET",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json" }),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ" });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Offene Uploads konnten nicht geladen werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  return d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.uploads) ? d.uploads : [];
}

/**
 * E26: Lädt Metadaten und geschwärzte lokale Auswertung eines offenen Uploads
 * (nur eigener Mandant, niemals rohe Dateibytes).
 * @param {string} id
 * @param {Record<string, any> | null | undefined} status
 */
export async function altplanUploadLaden(id, status) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const sauberId = typeof id === "string" ? id.trim() : "";
  if (!ALTPLAN_UPLOAD_ID_MUSTER.test(sauberId)) {
    throw Object.assign(new Error("Ungültige Kennung."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/altplan-upload/${encodeURIComponent(sauberId)}`, {
      method: "GET",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json" }),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ" });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Der Upload-Status konnte nicht geladen werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.id !== "string" || !d.id) {
    throw Object.assign(new Error("Die Serverantwort konnte nicht verarbeitet werden."), { status: a.status, code: "UPLOAD_FEHLER" });
  }
  return d;
}

/**
 * E26: Holt nach bestätigter Entwurfsspeicherung ausschließlich die Löschung der
 * Originaldatei nach (`nurBereinigungNachSpeicherung: true`, kein zweiter Import).
 * @param {string} id
 * @param {Record<string, any> | null | undefined} status
 */
export async function altplanUploadBereinigungNachholen(id, status) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const sauberId = typeof id === "string" ? id.trim() : "";
  if (!ALTPLAN_UPLOAD_ID_MUSTER.test(sauberId)) {
    throw Object.assign(new Error("Ungültige Kennung."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/altplan-upload/${encodeURIComponent(sauberId)}/uebernommen`, {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json", "content-type": "application/json" }),
      body: JSON.stringify({ nurBereinigungNachSpeicherung: true }),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ", unklar: true });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Die Löschung der Originaldatei konnte nicht bestätigt werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.id !== "string" || !d.id) {
    throw Object.assign(new Error("Die Serverantwort konnte nicht verarbeitet werden."), { status: a.status, code: "UPLOAD_FEHLER" });
  }
  return d;
}

/**
 * E26-D/E: Fordert eine serverseitige, reproduzierbare Tagesplan-Entwurfsvorschau
 * für einen freigegebenen Altplan-Upload an (keine Klarnamen, keine Rekonstruktion
 * aus gekürzter Vorschau).
 * @param {string} id
 * @param {Record<string, any> | null | undefined} status
 * @param {{ monat?: string | null, ueberschneidungModus?: string, personZuordnungen?: Record<string, string>, dienstZuordnungen?: Record<string, string>, konfliktPauschal?: string | null, zellEntscheidungen?: Record<string, string> }} [opt]
 */
export async function altplanUploadEntwurfVorschau(id, status, opt = {}) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const sauberId = typeof id === "string" ? id.trim() : "";
  if (!ALTPLAN_UPLOAD_ID_MUSTER.test(sauberId)) {
    throw Object.assign(new Error("Ungültige Kennung."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const o = opt && typeof opt === "object" && !Array.isArray(opt) ? opt : {};
  const rumpf = {};
  if (typeof o.monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(o.monat)) rumpf.monat = o.monat;
  if (typeof o.ueberschneidungModus === "string" && o.ueberschneidungModus) {
    rumpf.ueberschneidungModus = o.ueberschneidungModus === "schuetzen" ? "ergaenzen" : o.ueberschneidungModus;
  }
  if (o.personZuordnungen && typeof o.personZuordnungen === "object" && !Array.isArray(o.personZuordnungen)) {
    rumpf.personZuordnungen = o.personZuordnungen;
  }
  if (o.dienstZuordnungen && typeof o.dienstZuordnungen === "object" && !Array.isArray(o.dienstZuordnungen)
    && Object.keys(o.dienstZuordnungen).length > 0) {
    rumpf.dienstZuordnungen = o.dienstZuordnungen;
  }
  if (o.konfliktPauschal === "alle_uebernehmen" || o.konfliktPauschal === "vorhandene_behalten") {
    rumpf.konfliktPauschal = o.konfliktPauschal;
  }
  if (o.zellEntscheidungen && typeof o.zellEntscheidungen === "object" && !Array.isArray(o.zellEntscheidungen)) {
    rumpf.zellEntscheidungen = o.zellEntscheidungen;
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/altplan-upload/${encodeURIComponent(sauberId)}/entwurf-vorschau`, {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json", "content-type": "application/json" }),
      body: JSON.stringify(rumpf),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ", unklar: true });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Die Entwurfsvorschau konnte nicht geladen werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  if (!d || typeof d !== "object" || Array.isArray(d) || typeof d.bestaetigung !== "string") {
    throw Object.assign(new Error("Die Serverantwort konnte nicht verarbeitet werden."), { status: a.status, code: "UPLOAD_FEHLER" });
  }
  return d;
}

/**
 * E26-D/E: Speichert bestätigte Tagesplan-Entwurfsänderungen atomar über den Serverweg.
 * Bewahrt `entwurfGespeichert: true` ausdrücklich auch bei fehlgeschlagener Originalbereinigung,
 * damit die Oberfläche ausschließlich die Bereinigung nachholt (kein Doppelimport).
 * @param {string} id
 * @param {Record<string, any> | null | undefined} status
 * @param {Record<string, any>} payload
 */
export async function altplanUploadEntwurfUebernehmen(id, status, payload = {}) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (!altplanUploadStatusErlaubt(status)) {
    throw Object.assign(new Error("Der Altplan-Upload ist derzeit deaktiviert."), { status: 404, code: "UPLOAD_AUS" });
  }
  const sauberId = typeof id === "string" ? id.trim() : "";
  if (!ALTPLAN_UPLOAD_ID_MUSTER.test(sauberId)) {
    throw Object.assign(new Error("Ungültige Kennung."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const p = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const rumpf = {
    entwurfSpeichern: true,
    bestaetigung: typeof p.bestaetigung === "string" ? p.bestaetigung : "",
    planRevision: typeof p.planRevision === "string" ? p.planRevision : "",
    monate: Array.isArray(p.monate) ? p.monate : [],
    ueberschneidungModus: p.ueberschneidungModus === "schuetzen" ? "ergaenzen" : (p.ueberschneidungModus || "ergaenzen"),
    personZuordnungen: p.personZuordnungen && typeof p.personZuordnungen === "object" && !Array.isArray(p.personZuordnungen) ? p.personZuordnungen : {},
    ...(p.dienstZuordnungen && typeof p.dienstZuordnungen === "object" && !Array.isArray(p.dienstZuordnungen) && Object.keys(p.dienstZuordnungen).length > 0
      ? { dienstZuordnungen: p.dienstZuordnungen }
      : {}),
    ...(p.konfliktPauschal === "alle_uebernehmen" || p.konfliktPauschal === "vorhandene_behalten"
      ? { konfliktPauschal: p.konfliktPauschal }
      : {}),
    zellEntscheidungen: p.zellEntscheidungen && typeof p.zellEntscheidungen === "object" && !Array.isArray(p.zellEntscheidungen) ? p.zellEntscheidungen : {},
    hinweiseBestaetigt: p.hinweiseBestaetigt === true,
  };
  if (typeof p.monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p.monat)) rumpf.monat = p.monat;
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/altplan-upload/${encodeURIComponent(sauberId)}/uebernommen`, {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json", "content-type": "application/json" }),
      body: JSON.stringify(rumpf),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ", unklar: true });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Der Tagesplan-Entwurf konnte nicht gespeichert werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), {
      status: a.status,
      code,
      entwurfGespeichert: okObj && d.entwurfGespeichert === true,
      bereinigungOffen: okObj && d.bereinigungOffen === true,
      stand: okObj && d.stand !== undefined ? d.stand : null,
      monate: okObj && Array.isArray(d.monate) ? d.monate : [],
      zellen: okObj && Number.isInteger(d.zellen) ? d.zellen : 0,
      blocker: okObj && Array.isArray(d.blocker) ? d.blocker : [],
    });
  }
  if (!d || typeof d !== "object" || Array.isArray(d) || d.entwurfGespeichert !== true) {
    throw Object.assign(new Error("Die Serverantwort zur Entwurfsspeicherung ist unvollständig."), {
      status: a.status,
      code: "UPLOAD_FEHLER",
      unklar: true,
    });
  }
  return d;
}

/**
 * E26-B (Variante C): Betriebsleitung aktiviert oder deaktiviert die lokale
 * Dokumentenverarbeitung für den eigenen Betrieb persistent.
 * Exakte Feld-Allowlist passend zu `server/funktionen/altplan-upload.mjs`:
 * `{ aktiviert: boolean, grund?: string | null }`.
 * @param {boolean} aktiviert
 * @param {{ grund?: string | null }} [opt]
 */
export async function altplanBetriebEinstellungSetzen(aktiviert, opt = undefined) {
  if (zugang && zugang.demo === true) {
    throw Object.assign(new Error("Im Demo-Modus nicht verfügbar."), { status: 403, code: "UPLOAD_AUS" });
  }
  if (typeof aktiviert !== "boolean") {
    throw Object.assign(new Error("Ungültige Einstellung (boolean erwartet)."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  const rumpf = { aktiviert };
  if (opt && typeof opt === "object" && !Array.isArray(opt) && typeof opt.grund === "string" && opt.grund.trim()) {
    rumpf.grund = opt.grund.trim().slice(0, 300);
  }
  const gesendet = token;
  let a;
  try {
    a = await fetch("/api/altplan-upload/betrieb-einstellung", {
      method: "POST",
      credentials: "same-origin",
      headers: sitzungsKopf({ accept: "application/json" }),
      body: JSON.stringify(rumpf),
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, code: "UPLOAD_NETZ" });
  }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const okObj = !!d && typeof d === "object" && !Array.isArray(d);
    const nachricht = okObj && typeof d.fehler === "string" && d.fehler.trim()
      ? d.fehler.trim()
      : "Die Betriebseinstellung konnte nicht gespeichert werden.";
    const code = okObj && typeof d.code === "string" && d.code.trim() ? d.code.trim() : "UPLOAD_FEHLER";
    throw Object.assign(new Error(nachricht), { status: a.status, code });
  }
  if (!d || typeof d !== "object" || Array.isArray(d)
    || (typeof d.betriebAktiviert !== "boolean" && typeof d.betriebAktiv !== "boolean" && typeof d.aktiv !== "boolean" && d.ok !== true)) {
    throw Object.assign(new Error("Die Serverantwort konnte nicht verarbeitet werden."), { status: a.status, code: "UPLOAD_FEHLER" });
  }
  return d;
}

/**
 * E-26 §7: Betreiberstatus der Dokumentenverarbeitung (ohne Dokumentinhalte,
 * Dateinamen, OCR-Text oder personenbezogene Daten).
 */
export async function betreiberDokStatusLesen() {
  return betreiberSenden("/api/betreiber/dokumentenverarbeitung", { method: "GET" },
    { gueltig: (d) => !!d && typeof d === "object" && !Array.isArray(d),
      vorgabe: "Status der Dokumentenverarbeitung ließ sich nicht laden.",
      offen: "Status der Dokumentenverarbeitung konnte nicht geprüft werden (fail-closed)." });
}

/**
 * E-26 §7: Globaler Notschalter oder betriebsspezifische Sperr-/Freigabesteuerung
 * der Dokumentenverarbeitung (frischer 2FA-Code Pflicht; strenge Feld-Allowlist
 * passend zu `server/funktionen/betreiber-dok.mjs`).
 * @param {{ globalGesperrt?: boolean, mandantId?: string, bestand?: string, gesperrt?: boolean, grund?: string | null, code?: string, zweifaktor?: string }} eingabe
 */
export async function betreiberDokNotschalterSetzen(eingabe) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    throw Object.assign(new Error("Ungültige Notschalter-Anfrage."), { status: 400, code: "UPLOAD_EINGABE" });
  }
  return betreiberSenden("/api/betreiber/dokumentenverarbeitung/notschalter", {
    method: "POST",
    body: JSON.stringify(eingabe),
  }, {
    gueltig: (d) => !!d && typeof d === "object" && !Array.isArray(d) && d.ok === true,
    vorgabe: "Änderung am Notschalter der Dokumentenverarbeitung fehlgeschlagen.",
    offen: "Ob die Notschalter-Änderung gespeichert wurde, ist offen. Bitte den Status neu laden.",
  });
}

/* WP-I29: Frühwarnungen, Abschluss-Prüfliste, Wochenbriefing ohne KI — nur lesend (nur mit CENTRIC_LEITSTAND_HINWEISE;
   der Server prüft). `ym` nur für die Abschluss-Prüfliste. */
export async function leitstandHinweise({ art, ym }) {
  const a = await fetch("/api/leitstand-hinweise", { method: "POST", headers: kopf(), body: JSON.stringify({ art, ...(ym ? { ym } : {}) }) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const f = new Error(d.fehler || "Die Hinweise sind gerade nicht verfügbar.");
    f.status = a.status;
    f.code = d.code;
    if (d && d.grund !== undefined) f.grund = d.grund;
    f.daten = d;
    throw f;
  }
  return d;
}

/* 54-F12 (und F4/F11): gespeicherte KI-Nachtlauf-Entwürfe (`ki:nacht:erg:*`) — nur lesend, fail-closed am Server. */
export async function leitstandNachtlauf({ funktion = "F12", tag, einheit } = {}) {
  const params = new URLSearchParams();
  if (funktion !== undefined) params.set("funktion", String(funktion));
  if (tag !== undefined && tag !== "") params.set("tag", String(tag));
  if (einheit !== undefined && einheit !== "") params.set("einheit", String(einheit));
  const a = await fetch(`/api/leitstand-hinweise?${params.toString()}`, { headers: kopf(), cache: "no-store" });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const f = new Error(d.fehler || "Der gespeicherte KI-Entwurf ist derzeit nicht verfügbar.");
    f.status = a.status;
    f.code = d.code;
    if (d && d.grund !== undefined) f.grund = d.grund;
    f.daten = d;
    throw f;
  }
  return d;
}

/* N08C: Einsätze einer Person je Monat — nur lesend, jeder Abruf wird protokolliert (nur mit
   CENTRIC_EINSATZ_AUSWERTUNG; der Server prüft Rolle und Betrieb). */
export async function einsatzAuswertung({ person, monat }) {
  const a = await fetch(`/api/einsatzauswertung?${new URLSearchParams({ person: String(person), monat })}`, { headers: kopf() });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.text || d.fehler || "Die Auswertung ist gerade nicht verfügbar."); f.status = a.status; throw f; }
  return d;
}

/* N08C: Nachweise verlängerter Einsätze (selber Schalter; Berechtigung und Vier-Augen-Regel prüft der Server). Ohne
   `rumpf` die Liste, sonst Erfassen oder Entscheiden. */
export async function einsatzNachweis(rumpf = null) {
  const a = await fetch(rumpf ? "/api/einsatzauswertung" : "/api/einsatzauswertung?nachweise=1",
    { headers: kopf(), ...(rumpf ? { method: "POST", body: JSON.stringify(rumpf) } : {}) });
  const d = await a.json().catch(() => ({}));
  if (!a.ok) { const f = new Error(d.text || d.fehler || "Die Nachweise sind gerade nicht verfügbar."); f.status = a.status; f.code = d.code; throw f; }
  return d;
}

/* E7.3: PB-37-analoge Aktivierung/Deaktivierung der Einsatzauswertung & Nachweise je Betrieb (2FA, frisch). */
export async function einsatzAuswertungAktivierungSenden(rumpf) {
  const { status, daten } = await ruf("einsatzauswertung-aktivierung", { method: "POST", body: JSON.stringify(rumpf || {}) });
  return { status, daten: daten || {} };
}

/* WP-18 (B2): Liste der Einladungen des eigenen Betriebs — nur Metadaten, nie das Token. */
export async function einladungenListe() {
  const gesendet = token;
  let a;
  try { a = await fetch("/api/einladung/liste", { method: "POST", headers: kopf(), body: "{}" }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => ({}));
  if (!a.ok) throw Object.assign(new Error(satzBei503(a.status, d) || (a.status === 409 ? grundUndHinweis(d) : null) || d.fehler || "Die Einladungen konnten nicht geladen werden."), { status: a.status });
  return d;
}

/* Entscheidung 12.12.2026 19:00 Nr. 6: Zugangsliste des eigenen Betriebs — aktive, gesperrte und ausstehende Zugänge
   mit Rolle und Person, ohne Codes, Prüfwerte oder Adressen. Der Server entscheidet, wer sie sieht. */
export async function zugangsliste() {
  const gesendet = token;
  let a;
  try { a = await fetch("/api/einladung/zugaenge", { method: "POST", headers: kopf(), body: "{}" }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  if (a.status === 401) sitzungEndet(gesendet);
  const d = await a.json().catch(() => ({}));
  if (!a.ok) throw Object.assign(new Error(satzBei503(a.status, d) || (a.status === 409 ? grundUndHinweis(d) : null) || d.fehler || "Die Zugangsliste konnte nicht geladen werden."), { status: a.status });
  return d;
}

export async function einladungWiderrufen(id) {
  return leitungSenden((signal) => fetch("/api/einladung/widerrufen", { method: "POST", headers: kopf(), signal, body: JSON.stringify({ id }) }),
    "Die Einladung konnte nicht widerrufen werden.",
    "Keine Antwort vom Server — ob widerrufen wurde, ist offen. Steht die Einladung in der Liste noch auf „offen“, "
      + "bitte erneut widerrufen.");
}

/* Kommt die Antwort nicht an, kann die Einladung schon eingelöst sein — der Code ließe sich nicht noch einmal zeigen. */
const EINLADUNG_OHNE_ANTWORT = "Die Antwort vom Server ist nicht angekommen. Bitte prüfe die Verbindung und löse die "
  + "Einladung noch einmal ein. Heißt es dann, sie sei schon verwendet, sag deiner Organisationsleitung, dass bei dir "
  + "kein Code angekommen ist: Vor einer neuen Einladung muss der entstandene Zugang gesperrt werden.";

export async function einladungAnnehmen(einladung) {
  /* B4: kein Referrer — die Einlöseseite gibt ihre Adresse nirgends weiter (das Token stand ohnehin nur im Fragment). */
  return zugangAntwort(fetch("/api/einladung/annehmen", { method: "POST", headers: { "content-type": "application/json" },
    referrerPolicy: "no-referrer", body: JSON.stringify({ einladung }) }),
    "Die Einladung konnte nicht eingelöst werden.", EINLADUNG_OHNE_ANTWORT);
}

/* W223 (N-05 a): Klärungsbericht der Lohnbuchhaltung (CENTRIC_KLAERUNGSBERICHT; Angebot kommt über GET /api/bestand).
   Rechte prüft allein der Server. */
/** @param {string} monat JJJJ-MM @param {string|null} [abdruck] Exportstand, den die Oberfläche zeigt (anderer: 409) */
export async function klaerungsberichtLesen(monat, abdruck) {
  const q = `monat=${encodeURIComponent(monat)}${abdruck ? `&abdruck=${encodeURIComponent(abdruck)}` : ""}`;
  return (await lohnfreigabeRuf(`/api/klaerungsbericht?${q}`)).bericht;
}

/* W215: Vertragsdaten und Aufbewahrungsregister in der Betreiberkonsole (beide dunkel; ohne Schalter 404 → null). */
const dunkelLesen = async (pfad) => {
  const gesendet = token;
  let a;
  try { a = await fetch(pfad, { headers: kopf() }); }
  catch { throw Object.assign(new Error(KEIN_NETZ), { status: 0 }); }
  if (a.status === 404) { await rumpfVerwerfen(a); return null; }
  return lohnfreigabeAntwort(a, gesendet);
};
export const vertraegeLesen = () => dunkelLesen("/api/vertraege");
export const vertragLesenEinzeln = (raum, mandantId) => dunkelLesen(`/api/vertraege?raum=${encodeURIComponent(raum)}&mandantId=${encodeURIComponent(mandantId)}`);
export async function vertragAendern(rumpf) {
  return lohnfreigabeRuf("/api/vertrag-aendern", { method: "POST", body: JSON.stringify(rumpf) });
}
/* Nr. 75: Vertragsunterlagen der Leitung; aus: null. */
export const vertragsunterlagenLesen = () => dunkelLesen("/api/vertragsunterlagen");
export async function vertragsunterlagenSenden(rumpf) {
  return lohnfreigabeRuf("/api/vertragsunterlagen", { method: "POST", body: JSON.stringify(rumpf) });
}
/* Nr. 67 / WP-I35: Selbstbuchung der Leitung; aus: null. */
export const selbstbuchungLesen = () => dunkelLesen("/api/selbstbuchung");
export async function selbstbuchungSenden(rumpf) {
  return lohnfreigabeRuf("/api/selbstbuchung", { method: "POST", body: JSON.stringify(rumpf) });
}
export const regelregisterLesen = () => dunkelLesen("/api/regelregister");
export async function regelregisterAendern(rumpf) {
  return lohnfreigabeRuf("/api/regelregister-aendern", { method: "POST", body: JSON.stringify(rumpf) });
}

/* W62: Großkundenverwaltung, Preisliste, Angebotsrechner, Angebote & Wiedervorlagen (nur Betreiber). */
async function grosskundenRuf(pfad, opt = {}) {
  const gesendet = token;
  let a;
  try {
    a = await fetch(pfad, { ...opt, headers: { ...kopf(), ...(opt.headers || {}) } });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  if (a.status === 401) {
    const d401 = await a.json().catch(() => ({}));
    if (d401 && (d401.zweifaktor === "erforderlich" || d401.zweifaktor === "falsch")) {
      throw Object.assign(new Error(d401.fehler || "Zweiter Faktor erforderlich."), {
        status: 401,
        zweifaktor: d401.zweifaktor,
        code: d401.code,
      });
    }
    sitzungEndet(gesendet);
    throw Object.assign(new Error(d401.fehler || "Nicht angemeldet."), { status: 401 });
  }
  const d = await a.json().catch(() => ({}));
  if (!a.ok) {
    const f = new Error(satzBei503(a.status, d) || d.fehler || "Anfrage fehlgeschlagen.");
    f.status = a.status;
    f.code = d.code;
    if (d && d.zweifaktor) f.zweifaktor = d.zweifaktor;
    throw f;
  }
  return d;
}
export const grosskundenUebersicht = () => grosskundenRuf("/api/grosskunden");
export const grosskundenStatusSetzen = (rumpf) =>
  grosskundenRuf("/api/grosskunden/status", { method: "POST", body: JSON.stringify(rumpf) });
export const grosskundenPreislisteLesen = () => grosskundenRuf("/api/grosskunden/preisliste");
export const grosskundenPreislisteAnlegen = (rumpf) =>
  grosskundenRuf("/api/grosskunden/preisliste", { method: "POST", body: JSON.stringify(rumpf) });
export const grosskundenPreislisteAktualisieren = (rumpf) =>
  grosskundenRuf("/api/grosskunden/preisliste", { method: "PUT", body: JSON.stringify(rumpf) });
export const grosskundenPreislisteLoeschen = (id, zweifaktor = undefined) =>
  grosskundenRuf(`/api/grosskunden/preisliste?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    ...(zweifaktor ? { body: JSON.stringify({ id, zweifaktor }) } : {}),
  });
export const grosskundenRechner = (rumpf) =>
  grosskundenRuf("/api/grosskunden/rechner", { method: "POST", body: JSON.stringify(rumpf) });
export const grosskundenAngeboteLesen = () => grosskundenRuf("/api/grosskunden/angebote");
export const grosskundenAngebotAnlegen = (rumpf) =>
  grosskundenRuf("/api/grosskunden/angebote", { method: "POST", body: JSON.stringify(rumpf) });
export const grosskundenAngebotAktualisieren = (rumpf) =>
  grosskundenRuf("/api/grosskunden/angebote", { method: "PUT", body: JSON.stringify(rumpf) });
export const grosskundenAngebotStatus = (id, status, notiz = "", zweifaktor = undefined) =>
  grosskundenRuf("/api/grosskunden/angebote", { method: "PUT", body: JSON.stringify({ id, aktion: "status", status, notiz, ...(zweifaktor ? { zweifaktor } : {}) }) });
export const grosskundenAngebotDuplizieren = (id, zweifaktor = undefined) =>
  grosskundenRuf("/api/grosskunden/angebote", { method: "PUT", body: JSON.stringify({ id, aktion: "duplizieren", ...(zweifaktor ? { zweifaktor } : {}) }) });
export const grosskundenAngebotUebernehmen = (id, zweifaktor) =>
  grosskundenRuf("/api/grosskunden/angebote/uebernehmen", { method: "POST", body: JSON.stringify({ id, zweifaktor }) });
export async function grosskundenAngebotPdfBlob(id) {
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/grosskunden/angebote/pdf?id=${encodeURIComponent(id)}`, { headers: kopf() });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  if (a.status === 401) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Nicht angemeldet."), { status: 401 });
  }
  if (!a.ok) {
    const d = await a.json().catch(() => ({}));
    throw Object.assign(new Error(d.fehler || "PDF konnte nicht erstellt werden."), { status: a.status });
  }
  return a.blob();
}
export async function grosskundenAngebotDruckHtml(id) {
  const gesendet = token;
  let a;
  try {
    a = await fetch(`/api/grosskunden/angebote/druck?id=${encodeURIComponent(id)}`, { headers: kopf() });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  if (a.status === 401) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Nicht angemeldet."), { status: 401 });
  }
  if (!a.ok) {
    const d = await a.json().catch(() => ({}));
    throw Object.assign(new Error(d.fehler || "Druckvorschau konnte nicht geladen werden."), { status: a.status });
  }
  return a.text();
}
export const grosskundenWiedervorlagenLesen = () => grosskundenRuf("/api/grosskunden/wiedervorlagen");
export const grosskundenWiedervorlageAnlegen = (rumpf) =>
  grosskundenRuf("/api/grosskunden/wiedervorlagen", { method: "POST", body: JSON.stringify(rumpf) });
export const grosskundenWiedervorlageAktualisieren = (rumpf) =>
  grosskundenRuf("/api/grosskunden/wiedervorlagen", { method: "PUT", body: JSON.stringify(rumpf) });
export const grosskundenWiedervorlageLoeschen = (id, zweifaktor = undefined) =>
  grosskundenRuf(`/api/grosskunden/wiedervorlagen?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    ...(zweifaktor ? { body: JSON.stringify({ id, zweifaktor }) } : {}),
  });

/* P27-2: Zentrale Preisverwaltung, 7-Zustände-Workflow, Overrides, Individual-Staffeln (nur Betreiber) & Wachstumsschutz. */
export const preisverwaltungUebersicht = () => grosskundenRuf("/api/preisverwaltung/uebersicht");
export const preisverwaltungEntwurfErstellen = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/versionen", { method: "POST", body: JSON.stringify(rumpf) });
export const preisverwaltungEntwurfAktualisieren = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/versionen", { method: "PUT", body: JSON.stringify(rumpf) });
export const preisverwaltungStatusSetzen = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/versionen/status", { method: "POST", body: JSON.stringify(rumpf) });
export const preisverwaltungAuswirkung = (versionId) =>
  grosskundenRuf("/api/preisverwaltung/versionen/auswirkung", { method: "POST", body: JSON.stringify({ versionId }) });
export const preisverwaltungVeroeffentlichen = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/versionen/veroeffentlichen", { method: "POST", body: JSON.stringify(rumpf) });
export const preisverwaltungOverrideLesen = (raum, mandantId) =>
  grosskundenRuf(`/api/preisverwaltung/overrides?raum=${encodeURIComponent(raum || "")}&mandantId=${encodeURIComponent(mandantId || "")}`);
export const preisverwaltungOverrideSpeichern = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/overrides", { method: "POST", body: JSON.stringify(rumpf) });
export const preisverwaltungIndividualStaffelnLesen = (aktiveMitarbeiter = null) => {
  const q = aktiveMitarbeiter !== null && aktiveMitarbeiter !== "" ? `?aktiveMitarbeiter=${encodeURIComponent(aktiveMitarbeiter)}` : "";
  return grosskundenRuf(`/api/preisverwaltung/staffeln${q}`);
};
export const preisverwaltungIndividualStaffelnSpeichern = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/staffeln", { method: "POST", body: JSON.stringify(rumpf) });
export const preisverwaltungWachstumsschutzLesen = (raum = "", mandantId = "") => {
  const params = new URLSearchParams();
  if (raum) params.set("raum", raum);
  if (mandantId) params.set("mandantId", mandantId);
  const q = params.toString() ? `?${params.toString()}` : "";
  return grosskundenRuf(`/api/preisverwaltung/wachstumsschutz${q}`);
};
export const preisverwaltungWachstumsschutzOverride = (rumpf) =>
  grosskundenRuf("/api/preisverwaltung/wachstumsschutz/override", { method: "POST", body: JSON.stringify(rumpf) });

/* W62-RABATTE-AKTIONEN: Individuelle Rabattverwaltung, Aktionen, KI-Guthaben & Ablaufbenachrichtigungen. */
export async function rabatteLesen(mandantId) {
  const q = mandantId ? `?mandantId=${encodeURIComponent(mandantId)}` : "";
  return lohnfreigabeAntwort(await fetch(`/api/rabatte${q}`, { headers: kopf() }));
}
export async function kundenKonditionenLesen() {
  const a = await fetch("/api/rabatte", { headers: kopf() });
  if (a.status === 404 || a.status === 403) { await rumpfVerwerfen(a); return null; }
  return lohnfreigabeAntwort(a);
}
export async function kundenWachstumsschutzLesen() {
  let a;
  try {
    a = await fetch("/api/preisverwaltung/wachstumsschutz", { headers: kopf() });
  } catch {
    return null;
  }
  if (a.status === 401 || a.status === 403 || a.status === 404) { await rumpfVerwerfen(a); return null; }
  if (!a.ok) { await rumpfVerwerfen(a); return null; }
  return a.json().catch(() => null);
}
export async function rabattAnlegen(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/rabatte", { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }));
}
export async function rabattAendern(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/rabatte", { method: "PATCH", headers: kopf(), body: JSON.stringify(rumpf) }));
}
export async function rabattBeenden(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/rabatte/beenden", { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }));
}
export async function rabattKiVerbrauch(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/rabatte/ki-verbrauch", { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }));
}
export async function rabatteAblaufPruefen(eingabe) {
  const rumpf = eingabe && typeof eingabe === "object"
    ? {
      ...(eingabe.jetztIso ? { jetztIso: eingabe.jetztIso } : {}),
      ...(typeof eingabe.zweifaktor === "string" && eingabe.zweifaktor.trim() ? { zweifaktor: eingabe.zweifaktor.trim() } : {}),
    }
    : (eingabe ? { jetztIso: eingabe } : {});
  return lohnfreigabeAntwort(await fetch("/api/rabatte/ablauf-pruefen", {
    method: "POST", headers: kopf(), body: JSON.stringify(rumpf),
  }));
}
export async function rabatteVorschau(rumpf) {
  return lohnfreigabeAntwort(await fetch("/api/rabatte/vorschau", { method: "POST", headers: kopf(), body: JSON.stringify(rumpf) }));
}

/* W62: Kundengenehmigter Einrichtungszugriff (16-Schritte-Ablauf). */
async function ezAnfrage(pfad, init = {}) {
  const gesendet = token;
  const headers = { ...kopf(), ...(init.headers || {}) };
  if (init.body && !headers["content-type"]) headers["content-type"] = "application/json";
  const a = await fetch(`/api/einrichtungszugriff/${pfad}`, { ...init, headers });
  let daten = {};
  try { daten = await a.json(); } catch { daten = {}; }
  if (a.status === 401 && !(daten && (daten.zweifaktor === "erforderlich" || daten.zweifaktor === "falsch"))) {
    sitzungEndet(gesendet);
  }
  if (!a.ok) {
    const err = new Error(daten.fehler || `Fehler ${a.status}`);
    err.status = a.status;
    err.code = daten.code;
    if (daten && daten.zweifaktor) err.zweifaktor = daten.zweifaktor;
    err.daten = daten;
    throw err;
  }
  return daten;
}
export const einrichtungszugriffListe = () => ezAnfrage("liste");
export const einrichtungszugriffDetail = (id) => ezAnfrage(`detail?id=${encodeURIComponent(id)}`);
export const einrichtungszugriffPreise = (id) => ezAnfrage(`preise?id=${encodeURIComponent(id)}`);
export const einrichtungszugriffAudit = (id) => ezAnfrage(`audit?id=${encodeURIComponent(id)}`);
export const einrichtungszugriffAnfragen = (rumpf) => ezAnfrage("anfragen", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffEntscheiden = (rumpf) => ezAnfrage("entscheiden", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffPersonalUpload = (rumpf) => ezAnfrage("personal", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffSchichtplanUpload = (rumpf) => ezAnfrage("schichtplan", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffRollen = (rumpf) => ezAnfrage("rollen", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffUebergeben = (id, zweifaktor = undefined) =>
  ezAnfrage("uebergeben", { method: "POST", body: JSON.stringify({ id, ...(zweifaktor ? { zweifaktor } : {}) }) });
export const einrichtungszugriffBearbeiten = (rumpf) => ezAnfrage("bearbeiten", { method: "POST", body: JSON.stringify(rumpf) });
export const einrichtungszugriffUebernehmen = (id, hashes = {}) => ezAnfrage("uebernehmen", { method: "POST", body: JSON.stringify({ id, ...(hashes && typeof hashes === "object" ? hashes : {}) }) });
export const einrichtungszugriffWiderrufen = (id, grund) => ezAnfrage("widerrufen", { method: "POST", body: JSON.stringify({ id, grund }) });

/* FB3-11: Serverseitiger Objektbericht (GET /api/objektbericht, M-OB1).
   Nur lesend; bei Offline/Netzabbruch oder Service-Worker-Cache-Antwort (`x-centric-offline: ja`)
   wird `offline: true, status: 0` geworfen, damit der Aufrufer kontrolliert lokal zurückfallen kann.
   HTTP-Absagen (401/403/400/404/422/429/5xx) tragen keinen `offline`-Merker und werden nie umgangen. */
export async function objektberichtLesen({ objektId, von, bis, format = "json" }) {
  const gesendet = token;
  const q = new URLSearchParams({ objekt: String(objektId ?? ""), von: String(von ?? ""), bis: String(bis ?? "") });
  if (format === "csv") q.set("format", "csv");
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a;
  try {
    a = await fetch(`/api/objektbericht?${q.toString()}`, { method: "GET", headers: kopf(), signal: abbruch.signal });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  } finally {
    clearTimeout(zeitgeber);
  }
  kontaktMerken(a);
  if (a.status === 401) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Deine Sitzung ist abgelaufen. Bitte melde dich erneut an."), { status: 401 });
  }
  const ausSpeicher = a.headers && typeof a.headers.get === "function" && a.headers.get("x-centric-offline") === "ja";
  if (ausSpeicher) {
    await rumpfVerwerfen(a);
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  }
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    throw Object.assign(
      new Error(satzBei503(a.status, d) || (d && (d.text || d.fehler)) || "Der Objektbericht konnte nicht geladen werden."),
      { status: a.status, ...(d && d.code ? { code: d.code } : {}) },
    );
  }
  if (!d || typeof d !== "object") {
    throw Object.assign(new Error("Unvollständige Serverantwort für den Objektbericht."), { status: a.status });
  }
  return d;
}

function rumpfMitZweifaktor(rumpf, extra = null) {
  const quelle = rumpf && typeof rumpf === "object" ? rumpf : {};
  const { zweifaktor, ...rest } = quelle;
  const code = typeof zweifaktor === "string" ? zweifaktor.trim() : "";
  return { ...rest, ...(extra || {}), ...(code ? { zweifaktor: code } : {}) };
}

/* W63 / W-B19: Zahlungsstatus-Schreibwege mit frischem 2FA-Code (ohne Sitzungsende bei fehlendem/falschem Code). */
async function zahlungsstatusRuf(pfad, opt = {}) {
  const { headers: extraHeaders = null, ...rest } = opt;
  const gesendet = token;
  let a;
  try {
    a = await fetch(pfad, {
      ...rest,
      headers: sitzungsKopf(extraHeaders),
      credentials: "same-origin",
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  const d = await a.json().catch(() => ({}));
  if (a.status === 401) {
    if (!(d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch"))) {
      sitzungEndet(gesendet);
    }
    const f = new Error(d.fehler || "Nicht angemeldet.");
    /** @type {any} */ (f).status = 401;
    if (d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
    if (d.code) /** @type {any} */ (f).code = d.code;
    throw f;
  }
  if (!a.ok) {
    const f = new Error(satzBei503(a.status, d) || d.fehler || "Anfrage fehlgeschlagen.");
    /** @type {any} */ (f).status = a.status;
    if (d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
    if (d.code) /** @type {any} */ (f).code = d.code;
    throw f;
  }
  return d;
}
/** @param {Record<string, any>} rumpf @param {Record<string, string>|null} [headers] */
export function zahlungsstatusAnlegen(rumpf, headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor(rumpf, { aktion: "anlegen" })),
  });
}
/** @param {Record<string, any>} rumpf @param {Record<string, string>|null} [headers] */
export function zahlungsstatusStatusSetzen(rumpf, headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor(rumpf, { aktion: "status" })),
  });
}
/** @param {Record<string, any>} daten @param {string} [zweifaktor] @param {Record<string, string>|null} [headers] */
export function zahlungsstatusBetreiberdatenSpeichern(daten, zweifaktor = "", headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor({ aktion: "betreiberdaten", daten, zweifaktor })),
  });
}
/** @param {Record<string, any>} rumpf @param {Record<string, string>|null} [headers] */
export function zahlungsstatusKulanzSetzen(rumpf, headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor(rumpf, { aktion: "kulanz" })),
  });
}
/** @param {string} [zweifaktor] @param {Record<string, string>|null} [headers] */
export function zahlungsstatusVerzugPruefen(zweifaktor = "", headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor({ aktion: "verzug_pruefen", zweifaktor })),
  });
}
/** @param {Record<string, any>} rumpf @param {Record<string, string>|null} [headers] */
export function zahlungsstatusRuecklastschrift(rumpf, headers = null) {
  return zahlungsstatusRuf("/api/zahlungsstatus/ruecklastschrift", {
    method: "POST",
    headers,
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
}

/* W-OP-57: Betreiber-API für KI-Löschkontrolle (5 Nur-Betreiber-Routen mit unbedingter 2FA-Pflicht). */
async function kiLoeschkontrolleRuf(pfad, opt = {}) {
  const gesendet = token;
  let a;
  try {
    a = await fetch(pfad, { ...opt, headers: { ...kopf(), ...(opt.headers || {}) } });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  if (a.status === 401) {
    const d401 = await a.json().catch(() => ({}));
    if (!(d401 && (d401.zweifaktor === "erforderlich" || d401.zweifaktor === "falsch"))) {
      sitzungEndet(gesendet);
    }
    const f = new Error(d401.fehler || "Nicht angemeldet.");
    /** @type {any} */ (f).status = 401;
    if (d401.zweifaktor) /** @type {any} */ (f).zweifaktor = d401.zweifaktor;
    if (d401.code) /** @type {any} */ (f).code = d401.code;
    throw f;
  }
  return a;
}

/** @param {{ filter?: string, raumRef?: string, betriebHash?: string, format?: string }} [eingabe] */
function kiLoeschkontrolleQuery(eingabe = {}) {
  const q = new URLSearchParams();
  if (eingabe.format !== undefined && eingabe.format !== null && eingabe.format !== "") q.set("format", String(eingabe.format));
  if (eingabe.filter !== undefined && eingabe.filter !== null && eingabe.filter !== "") q.set("filter", String(eingabe.filter));
  if (eingabe.raumRef !== undefined && eingabe.raumRef !== null && eingabe.raumRef !== "") q.set("raumRef", String(eingabe.raumRef));
  if (eingabe.betriebHash !== undefined && eingabe.betriebHash !== null && eingabe.betriebHash !== "") q.set("betriebHash", String(eingabe.betriebHash));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** @param {{ filter?: string, raumRef?: string, betriebHash?: string }} [eingabe] */
export async function kiLoeschkontrolleUebersicht(eingabe = {}) {
  const a = await kiLoeschkontrolleRuf(`/api/betreiber/ki-loeschkontrolle${kiLoeschkontrolleQuery(eingabe)}`);
  return lohnfreigabeAntwort(a);
}
/** @param {{ vorgangId: string, erwarteteNr: number, notizCode?: string, zweifaktor?: string }} rumpf */
export async function kiLoeschkontrolleAnfrage(rumpf) {
  const a = await kiLoeschkontrolleRuf("/api/betreiber/ki-loeschkontrolle/anfrage-dokumentieren", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return lohnfreigabeAntwort(a);
}
/** @param {{ vorgangId: string, erwarteteNr: number, ergebnis: "geprueft_ok" | "abgelehnt", nachweisRef?: string, notizCode?: string, dsbEskalieren?: boolean, zweifaktor?: string }} rumpf */
export async function kiLoeschkontrolleNachweis(rumpf) {
  const a = await kiLoeschkontrolleRuf("/api/betreiber/ki-loeschkontrolle/nachweis-pruefen", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return lohnfreigabeAntwort(a);
}
/** @param {{ scopeHash?: string, raumRef?: string, betriebHash?: string, erwarteteNr: number, nachweisRef: string, bestaetigt: true, zweifaktor?: string }} rumpf */
export async function kiLoeschkontrolleWiederfreigabe(rumpf) {
  const a = await kiLoeschkontrolleRuf("/api/betreiber/ki-loeschkontrolle/wiederfreigabe", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return lohnfreigabeAntwort(a);
}
/** @param {{ format?: string, raumRef?: string, betriebHash?: string }} [eingabe] */
export async function kiLoeschkontrolleExport(eingabe = {}) {
  const format = eingabe && eingabe.format !== undefined ? eingabe.format : "json";
  const fallbackFormat = format === "csv" ? "csv" : "json";
  const a = await kiLoeschkontrolleRuf(`/api/betreiber/ki-loeschkontrolle/export${kiLoeschkontrolleQuery({ ...eingabe, format })}`, { cache: "no-store" });
  if (!a.ok) return lohnfreigabeAntwort(a);
  const cd = a.headers && typeof a.headers.get === "function" ? a.headers.get("content-disposition") || "" : "";
  const m = /filename="([^"]+)"/.exec(cd);
  const fallbackName = `ki-loeschkontrolle-protokoll.${fallbackFormat}`;
  const dateinameRoh = m ? m[1] : fallbackName;
  const bereinigt = dateinameRoh.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, "-").replace(/^[.-]+/, "");
  const dateiname = bereinigt && bereinigt !== "." ? bereinigt : fallbackName;
  const contentType = (a.headers && typeof a.headers.get === "function" && a.headers.get("content-type"))
    || (fallbackFormat === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8");
  const blob = await a.blob();
  return { blob, dateiname, contentType };
}

/* PB-29: Mitbestimmungs-Workflow (GET/POST /api/mitbestimmung, dunkler Schalter CENTRIC_MITBESTIMMUNG_WORKFLOW).
   Ist der Schalter aus (404), liefert mitbestimmungLesen() fail-closed { aktiv: false, vorgaenge: [] } ohne Fehler;
   mitbestimmungAktion() wirft bei jeder Antwort außer 200 mit ok: true und vorgang. */
export async function mitbestimmungLesen() {
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a;
  try {
    a = await fetch("/api/mitbestimmung", {
      method: "GET",
      credentials: "same-origin",
      headers: kopf(),
      cache: "no-store",
      signal: abbruch.signal,
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  } finally {
    clearTimeout(zeitgeber);
  }
  kontaktMerken(a);
  if (a.status === 401) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Deine Sitzung ist abgelaufen. Bitte melde dich erneut an."), { status: 401 });
  }
  if (a.status === 404) {
    await rumpfVerwerfen(a);
    return { aktiv: false, vorgaenge: [] };
  }
  const ausSpeicher = a.headers && typeof a.headers.get === "function" && a.headers.get("x-centric-offline") === "ja";
  if (ausSpeicher) {
    await rumpfVerwerfen(a);
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  }
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    throw Object.assign(
      new Error(satzBei503(a.status, d) || (d && (d.text || d.fehler)) || "Die Freigabevorgänge konnten nicht geladen werden."),
      { status: a.status, ...(d && d.code ? { code: d.code } : {}) },
    );
  }
  if (!d || typeof d !== "object" || !Array.isArray(d.vorgaenge)) {
    throw Object.assign(new Error("Unvollständige Serverantwort für die Freigabevorgänge."), { status: a.status });
  }
  return { aktiv: true, vorgaenge: d.vorgaenge };
}

/** @param {Record<string, any>} rumpf */
export async function mitbestimmungAktion(rumpf) {
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) {
    throw Object.assign(new Error("Ungültige Angabe."), { status: 400, code: "ANGABEN" });
  }
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a;
  try {
    a = await fetch("/api/mitbestimmung", {
      method: "POST",
      credentials: "same-origin",
      headers: kopf(),
      body: JSON.stringify(rumpf),
      signal: abbruch.signal,
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  } finally {
    clearTimeout(zeitgeber);
  }
  kontaktMerken(a);
  if (a.status === 401) {
    sitzungEndet(gesendet);
    throw Object.assign(new Error("Deine Sitzung ist abgelaufen. Bitte melde dich erneut an."), { status: 401 });
  }
  const d = await a.json().catch(() => null);
  if (a.status === 404) {
    throw Object.assign(
      new Error((d && (d.text || d.fehler)) || "Der Mitbestimmungs-Workflow ist nicht aktiviert."),
      { status: 404, ...(d && d.code ? { code: d.code } : {}) },
    );
  }
  if (!a.ok || !d || d.ok !== true || !d.vorgang || typeof d.vorgang !== "object" || Array.isArray(d.vorgang)) {
    throw Object.assign(
      new Error(satzBei503(a.status, d) || (d && (d.text || d.fehler)) || "Die Aktion konnte nicht gespeichert werden."),
      { status: a.status, ...(d && d.code ? { code: d.code } : {}) },
    );
  }
  return d;
}

/* BE-24: KI-Pilotbudget — Betreiber-API (/api/betreiber/ki-kosten/pilot/*, frische 2FA für POST)
   und Kunden-Nachbewilligungsanfrage (POST /api/governance). */
async function kiPilotRuf(pfad, opt = {}) {
  const gesendet = token;
  let a;
  try {
    a = await fetch(pfad, {
      credentials: "same-origin",
      ...opt,
      headers: { ...kopf(), ...(opt.headers || {}) },
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0 });
  }
  kontaktMerken(a);
  if (a.status === 401) {
    const d401 = await a.json().catch(() => ({}));
    if (!(d401 && (d401.zweifaktor === "erforderlich" || d401.zweifaktor === "falsch"))) {
      sitzungEndet(gesendet);
    }
    const f = new Error(d401.fehler || "Nicht angemeldet.");
    /** @type {any} */ (f).status = 401;
    if (d401.zweifaktor) /** @type {any} */ (f).zweifaktor = d401.zweifaktor;
    if (d401.code) /** @type {any} */ (f).code = d401.code;
    throw f;
  }
  return a;
}

async function kiPilotAntwort(a) {
  const d = await a.json().catch(() => null);
  if (!a.ok) {
    const f = new Error(
      satzBei503(a.status, d)
        || (d && (d.fehler || d.text || d.message))
        || `Anfrage fehlgeschlagen (HTTP ${a.status}).`,
    );
    /** @type {any} */ (f).status = a.status;
    if (d && d.code) /** @type {any} */ (f).code = d.code;
    if (d && d.grund) /** @type {any} */ (f).grund = d.grund;
    if (d && d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
    throw f;
  }
  if (!d || typeof d !== "object") {
    throw Object.assign(new Error("Unvollständige Serverantwort für das Pilotbudget."), { status: a.status });
  }
  return d;
}

export async function kiPilotUebersicht() {
  const a = await kiPilotRuf("/api/betreiber/ki-kosten/pilot/uebersicht", { method: "GET", cache: "no-store" });
  return kiPilotAntwort(a);
}

/** @param {string} mandantId @param {string} [raum] */
export async function kiPilotDetail(mandantId, raum = "") {
  const q = raum ? `?raum=${encodeURIComponent(raum)}` : "";
  const a = await kiPilotRuf(`/api/betreiber/ki-kosten/pilot/${encodeURIComponent(mandantId)}${q}`, {
    method: "GET",
    cache: "no-store",
  });
  return kiPilotAntwort(a);
}

/** @param {"json"|"csv"} [format] */
export async function kiPilotExport(format = "json") {
  const fallbackFormat = format === "csv" ? "csv" : "json";
  const a = await kiPilotRuf(`/api/betreiber/ki-kosten/pilot/export?format=${fallbackFormat}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!a.ok) return kiPilotAntwort(a);
  const cd = a.headers && typeof a.headers.get === "function" ? a.headers.get("content-disposition") || "" : "";
  const m = /filename="([^"]+)"/.exec(cd);
  const fallbackName = `ki-pilotbudget.${fallbackFormat}`;
  const dateinameRoh = m ? m[1] : fallbackName;
  const bereinigt = dateinameRoh.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, "-").replace(/^[.-]+/, "");
  const dateiname = bereinigt && bereinigt !== "." ? bereinigt : fallbackName;
  const contentType = (a.headers && typeof a.headers.get === "function" && a.headers.get("content-type"))
    || (fallbackFormat === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8");
  const blob = await a.blob();
  return { blob, dateiname, contentType };
}

/** @param {Record<string, any>} rumpf */
export async function kiPilotKonfigSpeichern(rumpf) {
  const a = await kiPilotRuf("/api/betreiber/ki-kosten/pilot/konfig", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return kiPilotAntwort(a);
}

/** @param {Record<string, any>} rumpf */
export async function kiPilotAktion(rumpf) {
  const a = await kiPilotRuf("/api/betreiber/ki-kosten/pilot/aktion", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return kiPilotAntwort(a);
}

/** @param {Record<string, any>} rumpf */
export async function kiPilotAnfrageEntscheiden(rumpf) {
  const a = await kiPilotRuf("/api/betreiber/ki-kosten/pilot/anfrage-entscheiden", {
    method: "POST",
    body: JSON.stringify(rumpfMitZweifaktor(rumpf)),
  });
  return kiPilotAntwort(a);
}

/** @param {{ begruendung: string, gewuenschteCredits?: number|null }} rumpf */
export async function kiPilotNachbewilligungAnfragen(rumpf) {
  const quelle = rumpf && typeof rumpf === "object" ? rumpf : {};
  const payload = {
    aktion: "pilot-nachbewilligung",
    begruendung: typeof quelle.begruendung === "string" ? quelle.begruendung.trim() : "",
    ...(quelle.gewuenschteCredits !== undefined && quelle.gewuenschteCredits !== null
      ? { gewuenschteCredits: quelle.gewuenschteCredits }
      : {}),
  };
  const a = await kiPilotRuf("/api/governance/pilot-nachbewilligung", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return kiPilotAntwort(a);
}

/* Branchen- und Tarif-Selbstverwaltung: geschützte Schreibaktionen gegen POST /api/branchenregelwerke.
   401 mit `zweifaktor` („erforderlich“/„falsch“) beendet die Sitzung nicht, damit ein frischer Code erneut
   eingegeben werden kann (entspricht dem Muster von betreiberSenden / kiPilotRuf). */
async function branchenregelwerkPost(aktion, payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw Object.assign(new Error("Ungültige Angaben für die Branchenregelwerk-Aktion."), { status: 400, code: "ANGABEN" });
  }
  const basis = rumpfMitZweifaktor(payload);
  const rohCode = typeof payload.code === "string" ? payload.code.trim() : undefined;
  const rumpf = {
    ...basis,
    ...(rohCode !== undefined ? { code: rohCode } : {}),
    aktion,
  };
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a;
  try {
    a = await fetch("/api/branchenregelwerke", {
      method: "POST",
      credentials: "same-origin",
      headers: kopf(),
      body: JSON.stringify(rumpf),
      signal: abbruch.signal,
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  } finally {
    clearTimeout(zeitgeber);
  }
  kontaktMerken(a);
  const d = await a.json().catch(() => null);
  if (a.status === 401) {
    if (!(d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch"))) {
      sitzungEndet(gesendet);
    }
    const f = new Error((d && (d.fehler || d.text)) || "Deine Sitzung ist beendet. Bitte melde dich erneut an.");
    /** @type {any} */ (f).status = 401;
    if (d && d.code) /** @type {any} */ (f).code = d.code;
    if (d && d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
    if (d && d.abhilfe) /** @type {any} */ (f).abhilfe = d.abhilfe;
    throw f;
  }
  if (!a.ok || !d || d.ok !== true) {
    const vorgabe = aktion === "aktivieren"
      ? "Die Aktivierung wurde abgewiesen."
      : aktion === "deaktivieren"
        ? "Die Deaktivierung wurde abgewiesen."
        : "Die Parameteränderung konnte nicht gespeichert werden.";
    const meldung = satzBei503(a.status, d)
      || (d && (d.fehler || d.text || d.validierung?.arbzgVerstoesse?.[0] || d.validierung?.fehler?.[0]))
      || vorgabe;
    const f = new Error(meldung);
    /** @type {any} */ (f).status = a.status;
    if (d && typeof d === "object") {
      if (d.code) /** @type {any} */ (f).code = d.code;
      if (d.grund) /** @type {any} */ (f).grund = d.grund;
      if (d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
      if (d.abhilfe) /** @type {any} */ (f).abhilfe = d.abhilfe;
      if (d.validierung) /** @type {any} */ (f).validierung = d.validierung;
      if (d.konflikte) /** @type {any} */ (f).konflikte = d.konflikte;
      /** @type {any} */ (f).daten = d;
    }
    throw f;
  }
  return d;
}

/** @param {Record<string, any>} payload */
export function branchenregelwerkParameterAktualisieren(payload) {
  return branchenregelwerkPost("parameter_aktualisieren", payload);
}

/** @param {Record<string, any>} payload */
export function branchenregelwerkAktivieren(payload) {
  return branchenregelwerkPost("aktivieren", payload);
}

/** @param {Record<string, any>} payload */
export function branchenregelwerkDeaktivieren(payload) {
  return branchenregelwerkPost("deaktivieren", payload);
}

/* S-9: Aufbewahrungs-Selbstverwaltung (Mandanten-Leitung, org.edit) &
   konsolidierte §11-Erstfreigabe-Vorlage (Betreiber, 2FA + frische Sitzung). */
async function aufbewahrungVerwaltungRuf(opt = {}) {
  const gesendet = token;
  const abbruch = new AbortController();
  const zeitgeber = setTimeout(() => abbruch.abort(), SCHREIBEN_ZEITGRENZE);
  let a;
  try {
    a = await fetch("/api/aufbewahrung-verwaltung", {
      credentials: "same-origin",
      cache: "no-store",
      ...opt,
      headers: { ...kopf(), ...(opt.headers || {}) },
      signal: abbruch.signal,
    });
  } catch {
    throw Object.assign(new Error(KEIN_NETZ), { status: 0, offline: true });
  } finally {
    clearTimeout(zeitgeber);
  }
  kontaktMerken(a);
  const d = await a.json().catch(() => null);
  if (a.status === 401) {
    if (!(d && (d.zweifaktor === "erforderlich" || d.zweifaktor === "falsch" || d.zweifaktor === "code"))) {
      sitzungEndet(gesendet);
    }
    const f = new Error((d && (d.fehler || d.text)) || "Deine Sitzung ist beendet. Bitte melde dich erneut an.");
    /** @type {any} */ (f).status = 401;
    if (d && d.code) /** @type {any} */ (f).code = d.code;
    if (d && d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
    throw f;
  }
  if (!a.ok || !d || d.ok !== true) {
    const f = new Error(
      satzBei503(a.status, d)
        || (d && (d.fehler || d.text))
        || `Anfrage fehlgeschlagen (HTTP ${a.status}).`,
    );
    /** @type {any} */ (f).status = a.status;
    if (d && typeof d === "object") {
      if (d.code) /** @type {any} */ (f).code = d.code;
      if (d.zweifaktor) /** @type {any} */ (f).zweifaktor = d.zweifaktor;
      /** @type {any} */ (f).daten = d;
    }
    throw f;
  }
  return d;
}

/** Lädt den Katalog, aktive Fristen, Löschsperren, Verlauf und Zähler des eigenen Betriebs. */
export function aufbewahrungVerwaltungLaden() {
  return aufbewahrungVerwaltungRuf({ method: "GET" });
}

/**
 * Sendet eine Aktion an POST /api/aufbewahrung-verwaltung (`vorschau` rein lesend ohne 2FA-Verbrauch;
 * wirksame Änderungen mit frischem 2FA-Code).
 * @param {Record<string, any>} payload
 */
export function aufbewahrungVerwaltungSenden(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw Object.assign(new Error("Ungültige Anfrage zur Aufbewahrungsverwaltung."), { status: 400, code: "ANGABEN" });
  }
  const basis = rumpfMitZweifaktor(payload);
  const rohCode = typeof payload.code === "string" ? payload.code.trim() : undefined;
  const rumpf = {
    ...basis,
    ...(rohCode !== undefined ? { code: rohCode } : {}),
  };
  return aufbewahrungVerwaltungRuf({
    method: "POST",
    body: JSON.stringify(rumpf),
  });
}

/** Lädt die rein lesende §11-Erstfreigabe-Vorlage für den regulären Betreiber (2FA + frische Sitzung). */
export async function s9ErstfreigabeVorlageLaden() {
  return betreiberSenden("/api/betreiber/s9-erstfreigabe-vorlage", { method: "GET" }, {
    gueltig: (d) => !!d && typeof d === "object" && !Array.isArray(d) && d.ok === true,
    vorgabe: "Die S-9-Erstfreigabe-Vorlage ließ sich nicht laden.",
    offen: "Die S-9-Erstfreigabe-Vorlage konnte nicht geprüft werden (fail-closed).",
  });
}
