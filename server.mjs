/* ==========================================================================
   SERVER — der Node-Prozess hinter Caddy

   Ein einzelner Node-Prozess im Container tut vier Dinge:

     1. die gebaute Oberfläche aus dist/ ausliefern
     2. Verweise, die keine Datei sind, auf index.html lenken (die Anwendung
        entscheidet im Browser, was sie zeigt)
     3. die sechs Funktionen aus server/funktionen/ unter genau den Pfaden
        aufrufen, die sie selbst in `export const config = { path }` nennen
     4. die Sicherheitsköpfe (SICHERHEIT, unten) auf jede Antwort setzen

   Die Funktionen bleiben unverändert: Sie bekommen ein Web-`Request` und
   geben ein Web-`Response` zurück. Diese Datei übersetzt zwischen Node und
   diesem Standard — mehr nicht.

   Umgebung
     PORT                Vorgabe 3000
     CENTRIC_DATEN       Ablage der Daten, Vorgabe /data (siehe server/lib/ablage.mjs);
                         beim Start belegt mit CENTRIC_DATEN/.prozess — ein
                         Prozess je Ablage (server/lib/prozesssperre.mjs)
     CENTRIC_STATIK      Ordner der gebauten Oberfläche, Vorgabe dist/ (nur für Prüfungen)
     CENTRIC_AUFRAEUMEN  „aus" schaltet den täglichen Löschlauf für abgelaufene
                         Testbetriebe ab (Vorgabe: an, siehe server/lib/aufraeumen.mjs)

   Start:  node server.mjs
   Prüfen: GET /gesund  ->  200 {"status":"ok"}
   ========================================================================== */

import { uebergangLauf } from "./server/lib/b3-uebergang.mjs";
import { mitSendefristSenden } from "./server/lib/sendefrist.mjs";
import { altfehlerLauf } from "./server/lib/altfehler-hinweis.mjs";
import { verfallLauf } from "./server/lib/lohnfreigabe-verfall.mjs";
import { AUSFALLKETTE_AN, ausfallketteTaktMs } from "./server/lib/ausfallkette.mjs";
import { ausfallNachfassen, ausfallStatusPlanungBenachrichtigen } from "./server/lib/ausfallkette-takt.mjs";
import { protokoll as serverProtokoll } from "./server/lib/schutz.mjs";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getStore, ablageWurzel } from "./server/lib/ablage.mjs";
import { slaTakt } from "./server/lib/sla-ablage.mjs";
import { vertragsereignisTakt } from "./server/lib/vertragsereignis-anschluss.mjs";
import { erstelleVertragsereignisS9Leser } from "./server/lib/vertragsereignis-s9-leser.mjs";
import { erstelleS9AblageQuelle } from "./server/lib/s9-ablage.mjs";
import { sitzungBekannt, sitzungsRaum } from "./server/lib/sitzungen.mjs";
import { rumpfPlatz, RUMPFGRENZE } from "./server/lib/rumpfgrenze.mjs";
import { leseAnteil, LESEN_BELEGT } from "./server/lib/lesegrenze.mjs";
import { oeffentlicheRegistrierungOffen } from "./server/lib/registrierung-schalter.mjs";
import { ablageBelegen, VERLUST_WARTEN_MS } from "./server/lib/prozesssperre.mjs";
import { betreiberSitzungenOhneFaktorBeenden } from "./server/lib/betreiber-zweifaktor.mjs";
import { ladeFreigabenSnapshot } from "./server/lib/betreiber-freigaben.mjs";
import { schreibstopp, alleFrei } from "./server/lib/raumsperre.mjs";
import { testbetriebeAufraeumen } from "./server/lib/aufraeumen.mjs";
import { datenschutzLauf, modusAusUmgebung } from "./server/lib/datenschutzlauf.mjs";
import { spurFristLauf } from "./server/lib/spurfrist.mjs";
import { eingangFristLauf } from "./server/lib/kontakt-eingang.mjs";
import { zustand, oeffentlich, detailErlaubt, detailInhalt, ueberwachungStarten, ausfallAlarmBeobachter, quarantaeneLageAnmelden, pilotBudgetAbgleichAnmelden } from "./server/lib/gesund.mjs";
import { preisErinnerungen } from "./server/lib/preiserinnerungen.mjs";
import { nachfassen, zustellungAufraeumen } from "./server/lib/versand.mjs";
import { stapelLauf } from "./server/lib/einladung-stapel.mjs";
import { planerAutoSchedulerStarten, planerAutoSchedulerStoppen } from "./server/lib/planer-auto.mjs";
import { planerAuftraegeSchliessen } from "./server/lib/planer-auftrag.mjs";
import { tarifRabattTaktStarten, tarifRabattTaktStoppen } from "./server/lib/tarif-rabatt-takt.mjs";
import { rechnungslaufTaktStarten, rechnungslaufTaktStoppen } from "./server/lib/abrechnung/rechnungslauf-planer.mjs";
import { preisversionAktivierungLauf } from "./server/lib/preisverwaltung.mjs";
import { einladungStapelAn } from "./server/lib/schalter.mjs";
import { pushBetriebBeobachten } from "./server/lib/push-betrieb.mjs";
import { ereignis } from "./server/lib/gesund-zaehler.mjs";
import { voruebergehend, VORUEBERGEHEND_CODES } from "./server/lib/bestand.mjs";
import { bindungErneuern, zustandPruefen, zustandsVerzeichnis, zustandsVerzeichnisPruefen } from "./server/lib/schluesselepoche.mjs";
import { widerrufbuchStart, buchGeprueft } from "./server/lib/widerrufbuch.mjs";
import { kontobuchStart, kontobuchGeprueft, KONTOBUCH_ANKER } from "./server/lib/kontowiderrufbuch.mjs";
import { zustandRuecksprungPruefen, KEINE_KOPIE } from "./server/lib/widerrufbuchsicherung.mjs";
import { widerrufstandBeimStart, einschraenkungenLesen, einschraenkungenNachtragen, widerrufstandRuecksprungBeimStart, widerrufstandHinweisEinordnen,
  widerrufstandRuecksprungUeberwachen } from "./server/lib/widerrufstand.mjs";
import { widerrufstandTorSchliessen, widerrufstandRaeumeSperren, widerrufstandRuecksprungSperren, widerrufstandBeiRuecksprung }
  from "./server/lib/widerrufstand-tor.mjs";
import { ENTWICKLUNGSUMGEBUNGEN, pfefferStartFehler } from "./server/lib/umgebung.mjs";
import { loeschbuchStart } from "./server/lib/loeschbuch.mjs";
import { verlustbuchPruefen, befundText } from "./server/lib/verlustbuch.mjs";
import { fruehereKennungenErfassen, vorbehaltAnwenden } from "./server/lib/fruehere-kennungen.mjs";
import { hintergrundAbwarten, HINTERGRUND_FRIST_MS } from "./server/lib/passwortzuruecksetzen.mjs";
import { kanalStarten, haltObergrenze, HALT_ORDNER } from "./server/lib/schreibhalt.mjs";
import { vertrauteListe, istVertrauterProxy, herkunftBestimmen, xffOhneVertrauenMelden, adresseFuersProtokoll } from "./server/lib/schutz.mjs";
/* IMP-6 Planwirkung: Quelle der Planrechnung = CENTRIC_SCHICHTMODELL_WIRKUNG (Vorgabe aus; je Aufruf gelesen). */
import "./server/lib/schichtmodell-wirkung.mjs";
import { imWirkungsRaum } from "./server/lib/wirkungsraum.mjs";
import { aufruferAufgelegt } from "./server/lib/aufgelegt.mjs";
import { verbindungsfehlerBeantworten } from "./server/lib/verbindungsfehler.mjs";
import { konsoleBereinigen } from "./server/lib/fehlertext.mjs";

const PORT = Number(process.env.PORT) || 3000;

/* I13: Texte und Fehler in console.error/warn tragen keinen Ausschnitt gelesener Inhalte (lib/fehlertext.mjs). */
konsoleBereinigen();

/* Früh im Start: Ein Stoppsignal beendet sofort (Exit 0; die Prozesssperre der Ablage wird beim Beenden freigegeben).
   Ohne Handler wirkt SIGTERM im Container (Prozess 1) nicht, solange der Start läuft: `docker stop` wartete die ganze
   Frist ab, beendete hart, und die Sperre blieb bestehen. Das geordnete Beenden unten ersetzt diesen Handler. */
/* Während die Prozesssperre gesetzt wird (zwischen Anlegen der Sperrdatei und Eintrag der Freigabe beim Beenden) wird das
   Signal nur vorgemerkt: sofortiges Beenden ließe die Sperre liegen. Sonst: sofort. */
let sperreWirdGesetzt = false, beendenVorgemerkt = false;
const fruehBeenden = (signal) => {
  console.log(`${signal}: Server wird beendet (Start noch nicht abgeschlossen)`);
  if (sperreWirdGesetzt) { beendenVorgemerkt = true; return; }
  process.exit(0);
};
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, fruehBeenden);

/* Wem glaubt der Server X-Forwarded-For? (B-XFF-1, docs/CADDY-UND-XFF.md)
   Eine ungültige Liste hält den Start an — lieber kein Dienst als einer,
   der still jedem oder niemandem vertraut. */
/* ABN-C1: Produktion ohne CENTRIC_PFEFFER startet nicht (vor jeder Ablage und jedem Port). */
{ const pfefferFehler = pfefferStartFehler(); if (pfefferFehler) { console.error(pfefferFehler); process.exit(1); } }
const VERTRAUT = vertrauteListe(process.env.CENTRIC_VERTRAUTE_PROXYS);
if (!VERTRAUT.anzahl)
  console.warn("Herkunft: CENTRIC_VERTRAUTE_PROXYS ist leer — X-Forwarded-For wird ignoriert, es zählt "
    + "die Adresse der Gegenstelle. Hinter Caddy MUSS das Netz des Caddy-Containers eingetragen sein.");
else console.log(`Herkunft: X-Forwarded-For wird von ${VERTRAUT.anzahl} vertrauten Einträgen angenommen.`);
const WURZEL = path.dirname(fileURLToPath(import.meta.url));
/* CENTRIC_STATIK gibt es nur, damit die Prüfung einen eigenen, kleinen
   Ordner statt dist/ unterschieben kann. Im Betrieb bleibt es bei dist/. */
const DIST = path.resolve(WURZEL, process.env.CENTRIC_STATIK || "dist");
const FUNKTIONEN = path.join(WURZEL, "server", "funktionen");

/* Sechs Megabyte — dieselbe Grenze wie in daten.mjs (RUMPF_MAX). Hier wird
   sie schon beim Einlesen durchgesetzt, damit ein zu großer Rumpf gar nicht
   erst im Speicher landet. */
const RUMPF_MAX = 6 * 1024 * 1024;
/* IMP-3: Eine Funktion darf mit `config.rumpfMax` eine eigene Grenze nennen, mit `config.rumpfMaxJeWeg`
   ({ "/pfad": Bytes }) je Weg eine eigene (der Import nimmt nur auf /api/import/upload Dateien bis 10 MB an,
   server/funktionen/import.mjs; seine JSON-Wege bleiben bei 2 MB). Obergrenze 16 MB; ohne Angabe RUMPF_MAX. */
const RUMPF_HOECHST = 16 * 1024 * 1024;

/* Die Sicherheitsköpfe der Anwendung. Sie gelten für jede Antwort, die
   nicht selbst einen gleichnamigen Kopf setzt; Caddy ergänzt davor HSTS
   und nosniff noch einmal für alles, was er ausliefert. */
const SICHERHEIT = {
  "x-frame-options": "SAMEORIGIN",
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; "
    + "frame-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
  "permissions-policy": "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

const INHALT = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".pdf": "application/pdf",
};

/* ---------------------------------------------------------------------------
   Funktionen laden — die Pfade kommen aus den Dateien selbst
   --------------------------------------------------------------------------- */

/**
 * @typedef {{ name: string, muster: string, exakt: string|null, praefix: string|null, rumpfMax: number,
 *             ohneSitzungMax: number,
 *             lesen: ((pfad: string) => boolean)|null,
 *             aktiv: ((pfad?: string) => boolean)|null,
 *             kiDispatcher: boolean,
 *             handler: ((req: Request, context: object) => Promise<Response>|Response) & { aufraeumenStarten?: () => void, aufraeumenStoppen?: () => Promise<void>|void, quarantaeneZaehlen?: (jetztMs?: number) => Promise<any>|any } }} Route
 */

/** @type {null | (() => any)} */
let dispatcherQuelle = null;
/** @type {null | ((raum: string) => Promise<any>)} */
let kiBereinigenQuelle = null;
/** @type {null | ((opt?: { abbruch?: () => boolean }) => Promise<{ geprueft: number, vollstaendig: number, offen: number, fehler: number }>)} */
let kiLoeschungNachholenQuelle = null;
/** @type {null | ((opt?: { abbruch?: () => boolean }) => Promise<{ aufraeumen: { modus: string, geprueft: number, faellig: number, geloescht: number, fehler: number }, nachholen: { geprueft: number, vollstaendig: number, offen: number, fehler: number } }>)} */
let kiDatenschutzlaufQuelle = null;
/** @type {null | ((store: any) => { kundenLadenFn: (monat: string, ctx: any) => Promise<any>|any, rechnungErstellenFn: (kunde: any, ctx: any) => Promise<any>|any })} */
let rechnungslaufAdapterQuelle = null;
/** @type {null | ((store: any, opt?: { prozessStartMs?: number }) => Promise<any>)} */
let pilotBudgetStartbereinigungQuelle = null;
/** @type {null | ((store: any, gestopptFn: () => boolean) => Promise<void>)} */
let pilotBudgetAbgleichQuelle = null;

/** @returns {Promise<Route[]>} */
async function funktionenLaden() {
  const routen = [];
  const dateien = (await readdir(FUNKTIONEN)).filter((d) => d.endsWith(".mjs")).sort();
  for (const datei of dateien) {
    const modul = await import(pathToFileURL(path.join(FUNKTIONEN, datei)).href);
    if (typeof modul.kiDispatcherHolen === "function") dispatcherQuelle = modul.kiDispatcherHolen;
    if (typeof modul.kiRaumBereinigenHaken === "function") kiBereinigenQuelle = modul.kiRaumBereinigenHaken;
    if (typeof modul.kiLoeschungNachholenHaken === "function") kiLoeschungNachholenQuelle = modul.kiLoeschungNachholenHaken;
    if (typeof modul.kiDatenschutzlaufHaken === "function") kiDatenschutzlaufQuelle = modul.kiDatenschutzlaufHaken;
    if (typeof modul.rechnungslaufAdapterHaken === "function") rechnungslaufAdapterQuelle = modul.rechnungslaufAdapterHaken;
    if (typeof modul.pilotBudgetStartbereinigungHaken === "function") pilotBudgetStartbereinigungQuelle = modul.pilotBudgetStartbereinigungHaken;
    if (typeof modul.pilotBudgetAbgleichHaken === "function") pilotBudgetAbgleichQuelle = modul.pilotBudgetAbgleichHaken;
    const pfade = [].concat(modul.config && modul.config.path ? modul.config.path : []);
    if (typeof modul.default !== "function" || !pfade.length) {
      console.warn(`Funktion ${datei}: kein Handler oder kein Pfad — übersprungen`);
      continue;
    }
    for (const muster of pfade) {
      if (typeof muster !== "string" || !muster.startsWith("/"))
        throw new Error(`Funktion ${datei}: unerwartetes Pfadmuster ${JSON.stringify(muster)}`);
      routen.push({
        name: datei.replace(/\.mjs$/, ""),
        muster,
        exakt: muster.endsWith("/*") ? null : muster,
        praefix: muster.endsWith("/*") ? muster.slice(0, -1) : null,   // "/api/*" -> "/api/"
        handler: modul.default,
        /* Abschaltbarer Weg (z. B. Import, CENTRIC_IMPORT_AKTIV): `config.aktiv()` wird je Anfrage gefragt;
           falsch → 404, bevor ein Rumpf gelesen oder die Funktion aufgerufen wird. */
        aktiv: typeof modul.config.aktiv === "function" ? modul.config.aktiv : null,
        /* Ohne bekannte Sitzung wird je Anfrage höchstens so viel eingelesen; `config.ohneSitzungMax` ändert den Wert. */
        ohneSitzungMax: Number.isInteger(modul.config.ohneSitzungMax) ? modul.config.ohneSitzungMax : 64 * 1024,
        /* `config.lesegrenze`: Der Handler liest den Raum der Sitzung; server.mjs belegt dafür einen Anteil der
           Lesegrenze (lib/lesegrenze.mjs). `true` oder eine Funktion (Pfad) → ja/nein. */
        lesen: typeof modul.config.lesegrenze === "function" ? modul.config.lesegrenze
          : modul.config.lesegrenze === true ? () => true : null,
        /* `config.kiDispatcher`: Die Route erhält optional `kontext.dispatcher` aus der geladenen Dispatcher-Quelle (fail-closed null). */
        kiDispatcher: modul.config.kiDispatcher === true,
        rumpfMax: (() => {   // IMP-3: Grenze je Weg, sonst der Wert der Funktion, sonst RUMPF_MAX
          const je = modul.config.rumpfMaxJeWeg && modul.config.rumpfMaxJeWeg[muster];
          const g = Number.isInteger(je) && je > 0 ? je : modul.config.rumpfMax;
          return Number.isInteger(g) && g > 0 ? Math.min(g, RUMPF_HOECHST) : RUMPF_MAX;
        })(),
      });
    }
  }
  return routen;
}

/**
 * @param {Route[]} routen
 * @param {string} pfad
 */
function routeFuer(routen, pfad) {
  /* Erst alle genauen Pfade, dann das längste passende Präfix.

     Vorher entschied die Reihenfolge der Dateien: `daten.mjs` beansprucht
     `/api/*` und wird alphabetisch vor `ki-kosten.mjs` (`/api/betreiber/ki-kosten/*`)
     und anderen späteren Funktionen geladen. Genaue Pfade wurden bereits vorgezogen;
     bei Präfixrouten gewinnt jetzt das längste Präfix (spezifischer vor allgemeiner),
     sodass kein verschachteltes Modul von `/api/*` abgefangen wird. */
  for (const r of routen) if (r.exakt !== null && pfad === r.exakt) return r;
  let bester = null;
  for (const r of routen) {
    if (r.praefix !== null && pfad.startsWith(r.praefix) && (!bester || r.praefix.length > bester.praefix.length)) {
      bester = r;
    }
  }
  return bester;
}

/* ---------------------------------------------------------------------------
   Node -> Web Request
   --------------------------------------------------------------------------- */

/**
 * Liest den Rumpf ganz ein, bricht aber ab, sobald die Grenze reißt. Endet immer: auch wenn der Aufrufer auflegt —
 * vor oder während des Lesens.
 * @param {import("node:http").IncomingMessage} req
 * @param {number} [grenze]
 * @param {null | ((n: number) => boolean)} [platz]  großer Rumpf (lib/rumpfgrenze.mjs): je Stück, falsch = kein Platz;
 *   dann gilt auch die längste Pause RUMPFGRENZE.stilleMs
 * @returns {Promise<Buffer|null|"voll"|"weg">}  null = zu groß
 */
function rumpfEinlesen(req, grenze = RUMPF_MAX, platz = null) {
  return new Promise((erfuellt, verworfen) => {
    if (req.destroyed) { erfuellt("weg"); return; }
    const teile = [];
    let groesse = 0;
    let uhr = null;
    /* Nicht weiter behalten, nur noch verwerfen. */
    const lassen = (ergebnis) => {
      clearTimeout(uhr);
      req.off("data", beiDaten);
      req.on("data", () => {});
      teile.length = 0;
      erfuellt(ergebnis);
    };
    const warten = () => {
      if (!platz) return;
      clearTimeout(uhr);
      uhr = setTimeout(() => lassen("voll"), RUMPFGRENZE.stilleMs);
    };
    const beiDaten = (stueck) => {
      groesse += stueck.length;
      const zuviel = groesse > grenze;
      if (zuviel || (platz && !platz(stueck.length))) {
        /* Ab hier wird nichts mehr behalten, aber weiter gelesen und
           verworfen. Nur so bleibt der HTTP-Parser bis zum Ende der
           Nachricht im Takt, und dieselbe Verbindung kann danach die nächste
           Anfrage tragen. Ein Anhalten (pause) ließe den Rest liegen — die
           Verbindung wäre für den Aufrufer bis zum Zeitablauf verloren. */
        lassen(zuviel ? null : "voll");
        return;
      }
      warten();
      teile.push(stueck);
    };
    warten();
    req.on("data", beiDaten);
    req.on("end", () => { clearTimeout(uhr); erfuellt(Buffer.concat(teile)); });
    req.on("error", verworfen);
    /* Nach „end" ohne Wirkung; ohne „end" hat der Aufrufer aufgelegt. */
    req.on("close", () => { clearTimeout(uhr); erfuellt("weg"); });
  });
}

/**
 * 413 senden, ohne die Verbindung zu kappen: Ein Client, der noch sendet,
 * bekommt so die Antwort zu sehen statt einer abgerissenen Leitung. Den Rest
 * des Rumpfs liest Node zu Ende und verwirft ihn (bei bekannter Länge von
 * selbst, sonst über den Verwerfer in rumpfEinlesen). Endlose Uploads
 * beendet requestTimeout; die harte Grenze davor setzt der Reverse Proxy.
 * @param {import("node:http").ServerResponse} res
 */
function zuGross(res) {
  json(res, 413, { fehler: "Anfrage zu groß." });
}

/* Was ein Host-Kopf enthalten darf: Name oder Adresse, wahlweise mit Port.
   Alles andere — Leerzeichen, Steuerzeichen, Pfade — ist keine Adresse und
   führt sonst tief in `new Request()` zu einer Ausnahme statt zu einer 400. */
const HOST_FORM = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,252}))(?::\d{1,5})?$/;

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {URL} url   bereits zerlegter Pfad samt Query
 * @param {Buffer|undefined} rumpf
 * @returns {Request|null}   null = Host unbrauchbar
 */
function webRequest(req, url, rumpf) {
  const kopf = new Headers();
  for (const [name, wert] of Object.entries(req.headers)) {
    if (wert === undefined) continue;
    if (Array.isArray(wert)) for (const w of wert) kopf.append(name, w);
    else kopf.set(name, wert);
  }
  /* Die Herkunft bestimmt der Server, nicht der Client (B-XFF-1). Ein
     mitgeschicktes x-forwarded-for zählt nur, wenn die Gegenstelle in
     CENTRIC_VERTRAUTE_PROXYS steht, und dann von rechts gelesen. Danach
     steht im Kopf genau eine Adresse — die, die Bremse und Protokoll
     (schutz.mjs, herkunft()) verwenden. */
  const xff = kopf.get("x-forwarded-for");
  if (xff && !VERTRAUT.anzahl) xffOhneVertrauenMelden();
  kopf.set("x-forwarded-for", herkunftBestimmen(req.socket.remoteAddress, xff, VERTRAUT));

  /* x-forwarded-proto und x-forwarded-host zählen ebenfalls nur von einer
     vertrauten Gegenstelle (CENTRIC_VERTRAUTE_PROXYS); sonst werden sie
     verworfen, damit ein Client weder Schema noch Wirt fälschen kann. */
  const proxyVertraut = istVertrauterProxy(req.socket.remoteAddress, VERTRAUT);
  if (!proxyVertraut) {
    kopf.delete("x-forwarded-proto");
    kopf.delete("x-forwarded-host");
  }
  const proto = proxyVertraut
    ? String(kopf.get("x-forwarded-proto") || "http").split(",")[0].trim()
    : "http";
  const xfh = proxyVertraut
    ? String(kopf.get("x-forwarded-host") || "").split(",")[0].trim()
    : "";
  const host = xfh || String(kopf.get("host") || `localhost:${PORT}`).split(",")[0].trim();
  if (!HOST_FORM.test(host) || (proto !== "http" && proto !== "https")) return null;

  /* Pfad und Query aus der bereits zerlegten Adresse — nicht aus req.url.
     So landet ein Ziel in absoluter Form (GET http://x/pfad) oder eines,
     das mit // beginnt, genau dort, wo auch das Routing es gesehen hat. */
  return new Request(`${proto}://${host}${url.pathname}${url.search}`, {
    method: req.method,
    headers: kopf,
    body: rumpf && rumpf.length ? /** @type {any} */ (rumpf) : undefined,
  });
}

/**
 * @param {Response} antwort
 * @param {import("node:http").ServerResponse} res
 * @param {boolean} nurKopf
 */
async function antwortSenden(antwort, res, nurKopf) {
  /** @type {import("node:http").OutgoingHttpHeaders} */
  const kopf = {};
  for (const [name, wert] of antwort.headers) {
    if (name === "set-cookie") continue;
    kopf[name] = wert;
  }
  const kekse = typeof antwort.headers.getSetCookie === "function" ? antwort.headers.getSetCookie() : [];
  if (kekse.length) kopf["set-cookie"] = kekse;
  for (const [name, wert] of Object.entries(SICHERHEIT)) if (!(name in kopf)) kopf[name] = wert;

  res.writeHead(antwort.status, kopf);
  if (nurKopf || !antwort.body) { antwort.body?.cancel().catch(() => {}); res.end(); return; }
  /* Mit Sendefrist: Wer nicht liest, hält die Antwort nicht für immer im Speicher (lib/sendefrist.mjs). Geht der
     Aufrufer vorher, wird der Quellstrom geschlossen. */
  await mitSendefristSenden(Readable.fromWeb(/** @type {any} */ (antwort.body)), res);
}

/**
 * @param {import("node:http").ServerResponse} res
 * @param {number} status
 * @param {object} inhalt
 * @param {Record<string, string>} [koepfe]
 */
function json(res, status, inhalt, koepfe = {}) {
  const text = JSON.stringify(inhalt);
  res.writeHead(status, {
    ...SICHERHEIT,
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(text),
    "cache-control": "no-store",
    ...koepfe,
  });
  res.end(text);
}

/* Ausgelastet (lib/rumpfgrenze.mjs, lib/lesegrenze.mjs): Es wurde nichts gelesen und nichts geschrieben. Den Rest
   eines Rumpfs verwerfen, damit der Aufrufer die Antwort sieht. */
function ausgelastet(req, res, wartet = 2 + Math.floor(Math.random() * 3)) {
  req.resume();
  const lesend = req.method === "GET" || req.method === "HEAD";
  json(res, 503, { fehler: "Gerade sind sehr viele Anfragen unterwegs.",
    text: lesend ? "Bitte in einigen Sekunden noch einmal versuchen."
      : "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.",
    code: lesend ? LESEN_BELEGT : "SPEICHERN_BELEGT" }, { "retry-after": String(wartet) });
}

/* ---------------------------------------------------------------------------
   Statische Dateien und der Rückfall auf index.html
   --------------------------------------------------------------------------- */

/* Für diese Endungen legt der Bau Brotli-Zwillinge an (werkzeug/br-vorkomprimieren.mjs).
   API-Antworten laufen nie hier durch und werden nicht komprimiert. */
const VORKOMPRIMIERT = new Set([".js", ".css", ".svg", ".html"]);

/** Nennt `Accept-Encoding` br mit einem Gewicht über null? @param {string|string[]|undefined} kopf */
function nimmtBr(kopf) {
  return String(kopf || "").toLowerCase().split(",").some((teil) => {
    const [name, ...angaben] = teil.split(";").map((t) => t.trim());
    const q = angaben.find((a) => a.startsWith("q="));
    return name === "br" && (!q || Number(q.slice(2)) > 0);
  });
}

/** @param {string} rel  Pfad relativ zu dist/, beginnt mit "/" */
function zwischenspeicher(rel) {
  if (rel === "/index.html" || rel === "/sw.js" || rel === "/manifest.webmanifest") return "no-cache";
  if (rel.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  if (/^\/icon-[^/]*\.png$/.test(rel)) return "public, max-age=31536000, immutable";   // Symbole ändern sich nie
  return "public, max-age=0, must-revalidate";
}

/** @type {{ datei: string, size: number, mtimeMs: number, buf: Buffer } | null} */
let regMetaCache = null;

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {string} pfad   URL-Pfad ohne Query
 */
async function statisch(req, res, pfad) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SICHERHEIT, allow: "GET, HEAD" });
    res.end();
    return;
  }
  let rel;
  try { rel = decodeURIComponent(pfad); } catch { json(res, 400, { fehler: "Ungültiger Pfad." }); return; }
  if (rel.includes("\0")) { json(res, 400, { fehler: "Ungültiger Pfad." }); return; }

  let datei = path.normalize(path.join(DIST, rel));
  if (datei !== DIST && !datei.startsWith(DIST + path.sep)) { json(res, 404, { fehler: "Nicht gefunden." }); return; }
  /* Die Zwillinge sind keine eigenen Adressen. */
  if (datei.toLowerCase().endsWith(".br")) { json(res, 404, { fehler: "Nicht gefunden." }); return; }

  let info = await stat(datei).catch(() => null);
  if (info && info.isDirectory()) { datei = path.join(datei, "index.html"); info = await stat(datei).catch(() => null); }

  if (!info) {
    /* Kein Dateiname mit Endung -> eine Adresse der Anwendung -> index.html.
       Mit Endung -> eine Datei, die es nicht gibt -> 404, keine HTML-Seite
       an Stelle eines fehlenden Skripts. */
    if (path.extname(rel)) { json(res, 404, { fehler: "Nicht gefunden." }); return; }
    datei = path.join(DIST, "index.html");
    info = await stat(datei).catch(() => null);
    if (!info) { json(res, 404, { fehler: "Nicht gefunden." }); return; }
    rel = "/index.html";
  } else if (datei.endsWith(`${path.sep}index.html`)) {
    rel = "/index.html";
  }

  /* W-CRYSTAL-B: Ist die öffentliche Registrierung offen, setzt index.html ein Meta-Kennzeichen, damit die
     Anmeldeseite /api/registrierung/angebot bei ausgeschaltetem Schalter nicht blind abfragt (keine 404 in der Konsole).
     Bei ausgeschaltetem Schalter bleiben Bytes, Brotli-Zwilling und ETag unverändert. */
  const regMeta = rel === "/index.html" && oeffentlicheRegistrierungOffen();
  if (rel === "/index.html" && !regMeta) regMetaCache = null;
  /* Brotli-Zwilling: nur eine Datei, die nicht älter ist als ihr Original. Bei Range bleibt es beim
     Original — Teilbereiche einer kodierten Antwort meinen andere Bytes. */
  const zwilling = !regMeta && VORKOMPRIMIERT.has(path.extname(datei).toLowerCase())
    ? await stat(`${datei}.br`).catch(() => null) : null;
  const hatBr = !!zwilling && zwilling.isFile() && zwilling.mtimeMs >= info.mtimeMs;
  const alsBr = hatBr && !req.headers.range && nimmtBr(req.headers["accept-encoding"]);

  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}${alsBr ? "-br" : ""}${regMeta ? "-reg" : ""}"`;
  /** @type {import("node:http").OutgoingHttpHeaders} */
  const kopf = {
    ...SICHERHEIT,
    "content-type": INHALT[path.extname(datei).toLowerCase()] || "application/octet-stream",
    "cache-control": zwischenspeicher(rel),
    "last-modified": info.mtime.toUTCString(),
    etag,
  };
  /* Beide Fassungen tragen Vary, sonst gäbe ein Zwischenspeicher die eine für die andere aus. */
  if (hatBr) kopf.vary = "Accept-Encoding";
  /* WP-18 (B4): Die Einlöseseite einer Einladung gibt ihre Adresse nirgends weiter. Das Token steht im Fragment
     (nie im Referrer), die Seite wird es sofort los — und ein Referrer wird hier gar nicht erst gesendet. Caddy
     ergänzt nur fehlende Köpfe (`?Referrer-Policy`), dieser bleibt. */
  if (pfad === "/einladung" || pfad === "/einladung/") kopf["referrer-policy"] = "no-referrer";
  const gesehen = String(req.headers["if-none-match"] || "").split(",").map((e) => e.trim());
  if (gesehen.includes(etag) || gesehen.includes("*")) { res.writeHead(304, kopf); res.end(); return; }
  if (regMeta) {
    if (!regMetaCache || regMetaCache.datei !== datei || regMetaCache.size !== info.size || regMetaCache.mtimeMs !== info.mtimeMs) {
      const roh = await readFile(datei, "utf8").catch(() => null);
      if (roh === null) { json(res, 404, { fehler: "Nicht gefunden." }); return; }
      const html = roh.includes('name="centric-registrierung"')
        ? roh
        : roh.replace("</head>", '<meta name="centric-registrierung" content="1"></head>');
      regMetaCache = { datei, size: info.size, mtimeMs: info.mtimeMs, buf: Buffer.from(html, "utf8") };
    }
    const regBuf = regMetaCache.buf;
    kopf["content-length"] = regBuf.length;
    res.writeHead(200, kopf);
    if (req.method === "HEAD") { res.end(); return; }
    res.end(regBuf);
    return;
  }
  if (alsBr) kopf["content-encoding"] = "br";
  kopf["content-length"] = alsBr ? zwilling.size : info.size;
  res.writeHead(200, kopf);
  if (req.method === "HEAD") { res.end(); return; }
  await new Promise((erfuellt, verworfen) => {
    const strom = createReadStream(alsBr ? `${datei}.br` : datei);
    strom.on("error", verworfen);
    res.on("close", () => { strom.destroy(); erfuellt(); });
    strom.pipe(res);
  });
}

/* ---------------------------------------------------------------------------
   Zusammenbau
   --------------------------------------------------------------------------- */

/* Erst die Ablage belegen, dann alles andere (server/lib/prozesssperre.mjs).
   Die Sperre je Raum, die verlorene Änderungen verhindert, gilt nur in
   diesem Prozess — ein zweiter auf derselben Ablage höbe sie wieder auf.
   Hält ein lebender Prozess die Ablage, startet dieser hier nicht: kein
   Port, kein Löschlauf, kein einziger Schreibvorgang. Geht die Sperre im
   Betrieb verloren (übernommen, weil der Puls ausblieb), beendet sich der
   Prozess lieber, als neben einem zweiten weiterzuschreiben.

   Aber nicht mitten in einem Schreibvorgang: Ein sofortiges process.exit
   zwischen Kern und Standzeiger hinterließ einen halben Stand. Deshalb in
   drei Schritten — keine neuen Schreibvorgänge mehr (503, raumsperre.mjs
   schreibstopp), die laufenden höchstens VERLUST_WARTEN_MS lang zu Ende
   kommen lassen, dann beenden. Die Prozesssperre selbst wartet ohnehin
   drei Fehlschläge ab, bevor sie „verloren" meldet (prozesssperre.mjs). */
sperreWirdGesetzt = true;
const ablagesperre = await ablageBelegen(ablageWurzel(), {
  verloren: async (grund) => {
    console.error(`Ablagesperre verloren (${grund}) — keine neuen Schreibvorgänge, `
      + "laufende werden abgewartet, dann wird der Prozess beendet.");
    schreibstopp(`Ablagesperre verloren: ${grund}`);
    const frei = await alleFrei(VERLUST_WARTEN_MS);
    if (!frei) console.error(`Nach ${VERLUST_WARTEN_MS} ms noch Schreibvorgänge offen — Beenden trotzdem.`);
    process.exit(1);
  },
});
if (!ablagesperre.ok) {
  console.error(`${ablagesperre.grund} Start verweigert — es darf nur ein Prozess je Ablage laufen.`);
  process.exit(1);
}
if (ablagesperre.uebernommen) console.log("Ablagesperre: veraltete Sperre eines beendeten Prozesses übernommen");
process.on("exit", () => ablagesperre.freigebenSofort());
sperreWirdGesetzt = false;
if (beendenVorgemerkt) process.exit(0);

/* Schreib-Halt für die Sicherung unter Last (server/lib/schreibhalt.mjs, WP-28c): ein kleiner Dateikanal im
   Zustandsverzeichnis (außerhalb der Ablage, kein Netz). Erst nach der Ablagesperre: nur der Prozess, der die Ablage
   hält, darf halten. Ohne Kanal läuft alles wie bisher; die Sicherung fällt dann auf ihre Ruhezeit zurück. */
try {
  const k = await kanalStarten({ verzeichnis: path.join(zustandsVerzeichnis(), HALT_ORDNER) });
  if (k.ok) console.log(`Schreibhalt: Kanal bereit (höchstens ${haltObergrenze()} ms je Halt)`);
  else console.log(`Schreibhalt: kein Kanal — ${k.grund}. Sicherung unter Last nur mit Ruhezeit.`);
} catch (e) {
  console.error("Schreibhalt: kein Kanal —", e && e.message ? e.message : e, "Sicherung unter Last nur mit Ruhezeit.");
}

/* WP-32d: Betreibersitzungen ohne zweiten Faktor enden beim Start der Auslieferung. */
try {
  const r = await betreiberSitzungenOhneFaktorBeenden(getStore({ name: "centric", consistency: "strong" }));
  if (r.beendet || r.fehler) console.log(`Betreibersitzungen ohne zweiten Faktor: ${r.beendet} beendet, ${r.fehler} Fehler`);
} catch (e) { console.error("Betreibersitzungen ohne zweiten Faktor ließen sich nicht prüfen:", e && e.message); }

/* P0-Sperren (Bereich H): Zentralen Freigaben-Snapshot mit Hashkettenprüfung vor Annahme der ersten Anfrage laden. */
try {
  const fg = await ladeFreigabenSnapshot(getStore({ name: "centric", consistency: "strong" }));
  if (!fg.ok) console.error(`KRITISCH Betreiber-Freigaben: ${fg.fehler} — alle 13 Schalter fail-closed gesperrt (Not-Aus).`);
  else if (fg.notAus) console.log("Betreiber-Freigaben: Not-Aus ist aktiv — alle 13 Schalter gesperrt.");
  else if (fg.vorhanden) console.log(`Betreiber-Freigaben: Snapshot geladen (${fg.historie.length} Einträge, Hashkette ok).`);
} catch (e) { console.error("KRITISCH Betreiber-Freigaben ließen sich nicht laden (fail-closed):", e && e.message); }

/* P0 (server/lib/widerrufstand.mjs, Betreiberentscheidung 3 vom 15.12.2026): Rücksprung des Widerrufstands. VOR dem Start
   der Bücher (die sammeln aus der Ablage nach und verdeckten den Befund). Erkannt oder festgehalten: kein Zugang außer dem
   Betreiberzugang (503), auch nach Neustart, bis `ablage-sicherung.mjs widerrufstand-freigeben`. Die Zeile „ALARM
   Widerrufstand“ ist der Anknüpfungspunkt für die Alarmierung (nur Quelle und Anzahlen). */
widerrufstandBeiRuecksprung((r) => {
  console.error(`ALARM Widerrufstand: Rücksprung erkannt oder nicht ausgeschlossen (Quelle ${r.quelle}, ${r.fehlend} Einträge fehlen`
    + `${r.buecher.length ? ` in ${r.buecher.join(", ")}` : ""}). Kein Zugang außer dem Betreiberzugang (503), auch nach Neustart. `
    + "Server stoppen, widerrufbuch-vereinen mit der jüngsten Kopie bzw. der festgehaltenen Referenz, dann "
    + "ablage-sicherung.mjs widerrufstand-freigeben (BETRIEBSHANDBUCH.md §5.2a).");
});
/* Hinweis ohne Sperre (fehlender Ablage-Höchststand) wird erst nach dem Start der Bücher eingeordnet (Review R3). */
let ruecksprungStart = /** @type {{hinweisArt?: string}} */ ({});
let ausAblageEingesammelt = 0;
try {
  const r = await widerrufstandRuecksprungBeimStart(getStore({ name: "centric", consistency: "strong" }));
  ruecksprungStart = r;
  if (r.gesperrt && r.quelle === "festgehalten")
    console.error("ALARM Widerrufstand: Sperre nach Rücksprung besteht fort (festgehalten, nicht freigegeben). Kein Zugang außer dem "
      + "Betreiberzugang (503). Freigabe: ablage-sicherung.mjs widerrufstand-freigeben (BETRIEBSHANDBUCH.md §5.2a).");
} catch (e) {
  /* Nicht feststellbar (Zustandsverzeichnis unklar, Sperre nicht lesbar): fail-closed. */
  widerrufstandRuecksprungSperren({ quelle: "nicht-pruefbar", buecher: [], fehlend: 0 });
  console.error(`FEHLER Widerrufstand: Rücksprungprüfung beim Start gescheitert (${e && e.message ? e.message : e}).`);
}

/* E-M6 (server/lib/widerrufbuch.mjs): Widerrufene und ersetzte Zugangsdaten bleiben nach jedem Rücksprung ungültig. Beim
   Start: Stand des Widerrufbuchs feststellen, was die Ablage gesperrt kennt einsammeln, und jeden Zugang und Verwalter-
   schlüssel, der im Buch steht, in der Ablage sperren (auch für ein älteres Bild, das das Buch nicht kennt); fehlende
   Marken abgeschlossener Ersteinrichtungen anlegen. Vor dem ersten Anfrageweg. Scheitert das, sagt die Warnung genau,
   was gilt (Review E-M6, Befund 4) — zwei Fälle:
     Buch nicht prüfbar (fehlt bei vorhandenem Anker, beschädigt, fremd, falsches Siegel): kein Zugangscode gilt
       (Anmeldung, laufende Code-Sitzungen und Kalenderfeeds aus Codes 503), kein benannter Verwalterschlüssel.
     Buch prüfbar, aber Ablage nicht lesbar oder nicht nachziehbar: Was im Buch steht, bleibt abgewiesen; die Ablage
       ist aber nicht nachgezogen — ein älteres Bild auf diesen Daten nähme dort ungesperrte Codes an. */
try {
  const r = await widerrufbuchStart(getStore({ name: "centric", consistency: "strong" }));
  ausAblageEingesammelt += Number(r.eingesammelt) || 0;
  console.log(`Widerrufbuch: ${r.eintraege} Einträge, ${r.eingesammelt} aus der Ablage eingesammelt, ${r.nachgezogen} in der Ablage nachgezogen, ${r.marken} Marken, ${r.regime} Regime-Marken angelegt`);
} catch (e) {
  const grund = e && e.message ? e.message : String(e);
  const pruefbar = await buchGeprueft(getStore({ name: "centric", consistency: "strong" })).then(() => true, () => false);
  console.error(pruefbar
    ? `WARNUNG Widerrufbuch: ${grund} Das Buch ist prüfbar: Was darin steht, bleibt abgewiesen. Die Ablage ist aber NICHT `
      + "nachgezogen — vor einem Rücksprung auf ein älteres Bild beheben und neu starten (BEREITSTELLUNG.md §5.4)."
    : `WARNUNG Widerrufbuch: ${grund} Bis zur Klärung gilt kein Zugangscode und kein benannter Verwalterschlüssel `
      + "(Anmeldung, Code-Sitzungen, Kalenderfeeds aus Codes: 503; BEREITSTELLUNG.md §5.4).");
}

/* BE-1 (server/lib/kontowiderrufbuch.mjs): Kontosperren und entzogene Mitgliedschaften bleiben nach jedem Rücksprung
   wirksam. Beim Start: Stand des Konto-Widerrufbuchs feststellen, aus der Ablage einsammeln (holt auch einen Eintrag
   nach, dessen Schreiben zwischen Ablage und Buch abbrach) und das Buch in die Ablage nachziehen (Konto gesperrt, Lauf
   angehoben, Mitgliedschaft entzogen — Felder, die auch ein älteres Bild kennt). Getrennt vom Buch der Zugangscodes:
   Scheitert das hier, gilt kein Konto-Zugang (Anmeldung mit Passwort, Betriebsauswahl, Konto-Arbeitssitzungen, Feeds
   aus Konten: 503). Zugangscodes hängen am eigenen Buch; ist aber der Widerrufstand (unten) beim Start nicht
   anwendbar, warten auch sie (widerrufstand-tor.mjs). */
/* W13 (b): Rücksprung des Zustands gegen die letzte Buchsicherung (widerrufbuchsicherung.mjs). Fehlt etwas: fail-closed
   für Ablösebuch und Löschbuch (503), /gesund warnt, bis widerrufbuch-vereinen die Kopie zurückgeführt hat. */
try {
  const rs = await zustandRuecksprungPruefen();
  if (rs.fehlend > 0) {
    console.error(`FEHLER Rücksprung des Zustands: ${rs.fehlend} Einträge der letzten Buchsicherung fehlen (${rs.buecher.join(", ")}). `
      + "Server stoppen, widerrufbuch-vereinen mit der letzten Kopie (BEREITSTELLUNG.md §5.4). Bis dahin: Ablösebuch und Löschbuch 503.");
    /* P0: Codes und Konten bleiben dabei nicht offen. */
    widerrufstandRuecksprungSperren({ quelle: "letzte-kopie", buecher: rs.buecher, fehlend: rs.fehlend });
  }
  /* B1/B2: Mit CENTRIC_ABLOESEBUCH=true ist jeder Befund ein Fehler (Ablösebuch 503); sonst nur echte Befunde. */
  else if (rs.fehler && process.env.CENTRIC_ABLOESEBUCH === "true")
    console.error(`FEHLER Rücksprungprüfung des Zustands: ${rs.fehler} — Ablösebuch antwortet 503 (BEREITSTELLUNG.md, Pflichten).`);
  else if (rs.fehler && rs.fehler !== KEINE_KOPIE && !/fehlt$/.test(rs.fehler))
    console.error(`WARNUNG Rücksprungprüfung des Zustands: ${rs.fehler}`);
} catch (e) { console.error(`WARNUNG Rücksprungprüfung des Zustands: ${e && e.message ? e.message : e}`); }
/* W13 Info: development/test auf einer Ablage, die schon Bücher trägt (also produktiv lief) — Ablösebuch und
   Schlüsselepoche sind dann nicht gebunden. */
if (ENTWICKLUNGSUMGEBUNGEN.includes(String(process.env.NODE_ENV || "").trim().toLowerCase())) {
  try {
    const st = getStore({ name: "centric", consistency: "strong" });
    if (await st.get(KONTOBUCH_ANKER, { type: "json" }).catch(() => null))
      console.error(`WARNUNG NODE_ENV=${process.env.NODE_ENV} auf einer produktiven Ablage (Anker des Konto-Widerrufbuchs vorhanden): `
        + "Ablösebuch und Schlüsselepoche sind nicht gebunden. Im Betrieb NODE_ENV=production setzen.");
  } catch { /* nur Hinweis */ }
}
try {
  const r = await kontobuchStart(getStore({ name: "centric", consistency: "strong" }));
  ausAblageEingesammelt += Number(r.eingesammelt) || 0;
  console.log(`Konto-Widerrufbuch: ${r.konten} gesperrte Konten, ${r.mitglieder} entzogene Beziehungen, ${r.eingesammelt} aus der Ablage eingesammelt, ${r.nachgezogen} in der Ablage nachgezogen, ${r.laeufe} Läufe angehoben`
    /* BE-2 A1: Pflicht-Faktoren und verbrauchte Wiederherstellungscodes (nur Anzahlen). */
    + `; Faktoren: ${r.faktorpflicht} Pflicht, ${r.faktorGesperrt} nach Rücksprung gesperrt, ${r.whverbraucht} verbrauchte Wiederherstellungscodes, ${r.whNachgezogen} Faktoren nachgezogen`
    /* BE-1 Rest: abgelöste Passwörter (nur Anzahlen). */
    + `; Passwörter: ${r.passwoerterImBuch} abgelöste im Buch, ${r.passwoerterZurueckgesetzt} in der Ablage zurückgesetzt`);
  if (r.passwoerterZurueckgesetzt)
    console.error(`WARNUNG Konto-Widerrufbuch: ${r.passwoerterZurueckgesetzt} Konto/Konten trugen ein abgelöstes Passwort (Rücksprung) — `
      + "Passwort zurückgesetzt, die Personen setzen es neu (BETRIEBSHANDBUCH.md, Wiederherstellung; ABNAHME-V4-BE1 §8).");
  if (r.faktorGesperrt)
    console.error(`WARNUNG Konto-Widerrufbuch: ${r.faktorGesperrt} Konto/Konten mit Pflicht-Faktor ohne Faktor in der Ablage — Anmeldung `
      + "gesperrt (403), bis der Betreiber den Fall klärt (BETRIEBSHANDBUCH.md, Wiederherstellung; ABNAHME-V4-BE2-A1).");
} catch (e) {
  const grund = e && e.message ? e.message : String(e);
  const pruefbar = await kontobuchGeprueft(getStore({ name: "centric", consistency: "strong" })).then(() => true, () => false);
  console.error(pruefbar
    ? `WARNUNG Konto-Widerrufbuch: ${grund} Das Buch ist prüfbar: Was darin steht, bleibt abgewiesen. Die Ablage ist aber `
      + "NICHT nachgezogen — vor einem Rücksprung auf ein älteres Bild beheben und neu starten (BEREITSTELLUNG.md §5.4)."
    : `WARNUNG Konto-Widerrufbuch: ${grund} Bis zur Klärung gilt kein Konto-Zugang (Anmeldung mit Passwort, `
      + "Betriebsauswahl, Konto-Arbeitssitzungen, Kalenderfeeds aus Konten: 503; BEREITSTELLUNG.md §5.4).");
}

/* S1 (server/lib/widerrufstand.mjs): Ruhe und Austritt je Person aus dem Konto-Widerrufbuch auf die Ablage anwenden (auch
   nach einem Rücksprung ohne Werkzeug), danach die Einschränkungen der Ablage ins Buch nachtragen. Vor dem ersten
   Anfrageweg; nur Anzahlen im Protokoll. Fehler werden begrenzt wiederholt (widerrufstandBeimStart). */
try {
  const st = getStore({ name: "centric", consistency: "strong" });
  const n = await widerrufstandBeimStart(st);
  if (n.ruht || n.beendet) console.warn(`Widerrufstand: ${n.ruht} Zugänge ruhend gesetzt, ${n.beendet} Personen mit Austritt beendet`);
  if (n.gesperrt.length) {
    /* Nur diese Räume, bis zum nächsten Start (widerrufstand-tor.mjs). Nur die Anzahl ins Protokoll. */
    widerrufstandRaeumeSperren(n.gesperrt);
    console.error(`FEHLER Widerrufstand: ${n.gesperrt.length} Raum/Räume nicht abgeglichen (${n.unlesbar} nicht lesbar) und gesperrt `
      + `(Zugänge dort: 503). ${n.ursache} Ursache beheben und neu starten (BETRIEBSHANDBUCH.md §5.2a).`);
  }
  try { await einschraenkungenNachtragen(st, await einschraenkungenLesen(st)); }
  catch (e) { console.error(`WARNUNG Widerrufstand: ${e && e.message ? e.message : e} Einschränkungen der Ablage sind nicht ins Buch nachgetragen.`); }
} catch (e) {
  /* Nicht anwendbar (Buch unlesbar oder fehlend, Raumliste nicht lesbar, auch nach Wiederholung): Eine ältere Ablage
     belebte sonst Ruhende und Ausgeschiedene — bis zum nächsten Start gilt nur der Betreiberzugang
     (widerrufstand-tor.mjs). Vorübergehend: Die Sperre widerruft nichts. */
  widerrufstandTorSchliessen();
  console.error(`FEHLER Widerrufstand: ${e && e.message ? e.message : e} Ruhe und Austritte aus dem Buch sind nicht angewandt. `
    + "Bis zur Behebung und einem Neustart gilt nur der Betreiberzugang (Konto, Zugangscode, Sitzungen, Kalenderfeeds: 503; "
    + "BETRIEBSHANDBUCH.md §5.2a).");
}

/* P0: laufende Rücksprungprüfung der Bücher (Takt, widerrufstand.mjs); setzt den Höchststand in der Ablage. */
try {
  const h = await widerrufstandHinweisEinordnen(ruecksprungStart, { eingesammelt: ausAblageEingesammelt });
  if (h) console.error(`ALARM Widerrufstand (Hinweis, keine Sperre): ${h}`);
} catch (e) { console.error(`WARNUNG Widerrufstand: Hinweis nicht eingeordnet (${e && e.message ? e.message : e})`); }
widerrufstandRuecksprungUeberwachen(getStore({ name: "centric", consistency: "strong" }));

/* S-4 (server/lib/loeschbuch.mjs, Schalter CENTRIC_LOESCHBUCH): Start mit einer älteren Ablage — alle dokumentierten
   Löschungen anwenden, BEVOR ein Raum ausgeliefert wird. Nicht anwendbar (Buch fehlt, beschädigt, Rücksprung): der Raum
   bleibt gesperrt (503), der Dienst startet trotzdem. Aus: nichts. Nur Anzahlen im Protokoll. */
try {
  const lb = await loeschbuchStart(getStore({ name: "centric", consistency: "strong" }));
  if (lb.an) {
    if (lb.marken && lb.marken.entfernt !== undefined) console.log(`Löschbuch: ${lb.marken.entfernt} Stand-Marken einmalig neu aufgebaut`);
    if (lb.marken && lb.marken.grund) console.error(`WARNUNG Löschbuch: Stand-Marken nicht neu aufgebaut (${lb.marken.grund}) — werkzeug/loeschbuch-marken.mjs --pruefen`);
    console.log(`Löschbuch: ${lb.raeume} Räume geprüft, ${lb.angewandt} Löschungen nach Wiederherstellung angewandt`);
    if (lb.gesperrt) console.error(`FEHLER Löschbuch: ${lb.gesperrt} Raum/Räume nicht freigegeben (Buch nicht prüfbar) — `
      + "BETRIEBSHANDBUCH.md, CENTRIC_LOESCHBUCH; Ausnahme nur werkzeug/loeschbuch-ausnahme.mjs.");
  }
} catch (e) { console.error(`FEHLER Löschbuch beim Start: ${e && e.message ? e.message : e}`); }

/* S1: früher vergebene Personenkennungen aus den vorhandenen Zugängen erfassen, bevor Anfragen kommen — das Anlegen einer
   Person liest dann nur das Verzeichnis ihres Raums. Scheitert es, holt der erste Schreibvorgang mit neuer Person es nach. */
try {
  /* Zuerst: während eines Lesefehlers vorgemerkte, jetzt lesbare Zugangseinträge beenden. */
  const vb = await vorbehaltAnwenden(getStore({ name: "centric", consistency: "strong" }));
  if (vb.beendet) console.warn(`Zugangsvorbehalt: ${vb.beendet} wieder lesbare Zugangseinträge beendet (die Person war inzwischen zurückgekehrt)`);
  const fk = await fruehereKennungenErfassen(getStore({ name: "centric", consistency: "strong" }));
  if (fk.unlesbar) console.error(`WARNUNG Frühere Kennungen: ${fk.unlesbar} Einträge nicht lesbar; bis dahin laufen neue Personen wie Rückkehrer`);
  if (fk.beschaedigt.length) console.error(`WARNUNG Zugangseinträge dauerhaft nicht lesbar: ${fk.beschaedigt.length} `
    + `(${fk.beschaedigt.slice(0, 5).map((k) => `${k.slice(0, k.indexOf(":") + 13)}…`).join(", ")}) — BETRIEBSHANDBUCH.md, „Unlesbarer Zugangseintrag“`);
} catch (e) { console.error(`FEHLER Frühere Kennungen beim Start: ${e && e.message ? e.message : e}`); }

const routen = await funktionenLaden();
const quarantaeneHandler = routen.find((r) => r.name === "altplan-upload")?.handler;
if (typeof quarantaeneHandler?.quarantaeneZaehlen === "function") {
  quarantaeneLageAnmelden((jetzt) => quarantaeneHandler.quarantaeneZaehlen(jetzt));
}
console.log("Funktionen: " + routen.map((r) => `${r.name} ${r.muster}`).join(", "));

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://x");
    const pfad = url.pathname;

    /* /gesund (WP-05, server/lib/gesund.mjs): Stufen ok/warnung/kritisch.
       Nach außen nur die Stufe; 503 nur bei kritisch (Raumsperre hängt,
       Schreibstopp, Ablage nicht beschreibbar, Platz kritisch). Die
       Einzelheiten (?detail=1) nur direkt von der eigenen Maschine. */
    if (pfad === "/gesund") {
      const e = await zustand();
      if (url.searchParams.get("detail") === "1" && detailErlaubt(req.socket.remoteAddress, req.headers)) {
        json(res, oeffentlich(e).status, detailInhalt(e));
        return;
      }
      const o = oeffentlich(e);
      json(res, o.status, o.inhalt);
      return;
    }

    const route = routeFuer(routen, pfad);
    if (route) {
      /* W-P0A-F7B: server/funktionen/altplan-upload.mjs wird über funktionenLaden() eingehängt; `pfad` erlaubt selektives Gate (Status vs. Upload). */
      if (route.aktiv && !route.aktiv(pfad)) {
        /* Ausgeschalteter Weg: den Rumpf nicht behalten, nur verwerfen (die Verbindung bleibt im Takt). */
        req.resume();
        json(res, 404, { fehler: "Gibt es nicht." });
        return;
      }
      /** @type {Awaited<ReturnType<typeof rumpfPlatz>>} */
      let platz = null;
      /** @type {null | ReturnType<typeof leseAnteil>} */
      let lesen = null;
      let antwort;
      /* Legt der Aufrufer auf, endet jedes Warten. Vor dem ersten await angemeldet, sonst ginge das Ereignis verloren. */
      const weg = new AbortController();
      res.once("close", () => weg.abort());
      try {
        let rumpf;
        if (req.method !== "GET" && req.method !== "HEAD") {
          const laenge = Number(req.headers["content-length"] || 0);
          if (laenge > route.rumpfMax) { zuGross(res); return; }
          /* Größer (oder ohne Längenangabe) nur mit bekannter Sitzung; sonst dieselbe Absage wie ohne Anmeldung, ohne den
             Rumpf zu behalten. */
          let grenze = route.rumpfMax;
          if (route.ohneSitzungMax && !(laenge > 0 && laenge <= route.ohneSitzungMax)) {
            let bekannt;
            try { bekannt = await sitzungBekannt(req.headers); } catch { ausgelastet(req, res); return; }   // nicht lesbar: nicht 401
            if (!bekannt) grenze = Math.min(grenze, route.ohneSitzungMax);
          }
          /* Ohne Längenangabe (nie die Oberfläche) lässt sich nur sagen: zu groß. */
          const abweisen = () => {
            if (grenze === route.rumpfMax || !laenge) { zuGross(res); return; }
            req.resume();
            json(res, 401, { fehler: "Nicht angemeldet." });
          };
          if (laenge > grenze) { abweisen(); return; }
          /* Große Rümpfe (angekündigt oder ohne Längenangabe gestückelt; leere Anfragen nie): nur mit gültiger Sitzung
             und nur mit Platz (lib/rumpfgrenze.mjs). Ist die Sitzung gerade nicht lesbar: 503, nicht 401. */
          const gross = laenge > RUMPFGRENZE.schwelle
            || (req.headers["transfer-encoding"] !== undefined && grenze > RUMPFGRENZE.schwelle);
          if (gross) {
            let wer;
            try { wer = await sitzungsRaum(req.headers); } catch { ausgelastet(req, res); return; }
            if (res.destroyed || req.destroyed) return;
            if (wer) platz = rumpfPlatz({ betrieb: wer.betrieb, abbruch: weg.signal });
            else if (route.ohneSitzungMax) {
              grenze = Math.min(grenze, route.ohneSitzungMax);
              if (laenge > grenze) { abweisen(); return; }
            }
          }
          rumpf = await rumpfEinlesen(req, grenze, platz && platz.empfangen);
          if (rumpf === "weg") return;
          if (rumpf === "voll") { ausgelastet(req, res); return; }
          if (rumpf === null) { abweisen(); return; }
          if (platz && !await platz.verarbeiten()) { ausgelastet(req, res); return; }
        }
        /* Lesegrenze für Handler, die den Raum lesen und selbst keinen Anteil belegen (config.lesegrenze). */
        if (route.lesen && route.lesen(pfad)) {
          let wer;
          try { wer = await sitzungsRaum(req.headers); } catch { ausgelastet(req, res); return; }
          if (wer && wer.raum) {
            lesen = leseAnteil(getStore({ name: "centric", consistency: "strong" }));
            try {
              await lesen.belegen(wer.raum, { schreibend: req.method !== "GET" && req.method !== "HEAD",
                sitzung: wer.sitzung, betrieb: wer.betrieb });
            } catch (e) {
              if (e.code !== LESEN_BELEGT) throw e;
              ausgelastet(req, res, e.wartet);
              return;
            }
          }
        }
        const anfrage = webRequest(req, url, rumpf);
        if (!anfrage) { json(res, 400, { fehler: "Ungültiger Host." }); return; }
        const kontext = route.kiDispatcher
          ? { ip: anfrage.headers.get("x-forwarded-for"), dispatcher: dispatcherQuelle ? dispatcherQuelle() : null }
          : { ip: anfrage.headers.get("x-forwarded-for") };
        antwort = await imWirkungsRaum(null, () => route.handler(anfrage, kontext));   // W71: Raum der Anfrage für die Planwirkung
        if (!(antwort instanceof Response)) throw new Error(`Funktion ${route.name}: keine Response`);
        if (antwort.status >= 500) ereignis("5xx");
      } finally {
        /* Die Anteile gelten bis zur fertigen Antwort, nicht für das Senden. */
        lesen?.frei();
        platz?.frei();
      }
      await antwortSenden(antwort, res, req.method === "HEAD");
      return;
    }

    await statisch(req, res, pfad);
  } catch (e) {
    /* Hat der Aufrufer selbst aufgelegt, gibt es niemanden mehr, dem eine
       Antwort oder ein Protokolleintrag nützen würde. Nicht req.destroyed:
       das ist nach jedem gelesenen Rumpf wahr (server/lib/aufgelegt.mjs). */
    if (aufruferAufgelegt(req, res)) return;
    ereignis("5xx");
    /* Nie die rohe Adresse: Der Pfad eines Kalender-Feeds trägt dessen Geheimnis (WP-24, Befund 9). */
    console.error(`${new Date().toISOString()} ${req.method} ${adresseFuersProtokoll(req.url)}:`, e && e.stack ? e.stack : e);
    /* Vorübergehend nicht lesbar oder gerade gesperrt (lib/bestand.mjs,
       voruebergehend): 503 mit Wiederholungshinweis, nicht 500 — und erst
       recht nicht „gibt es nicht". Für alle Funktionen, die solche Fehler
       nicht selbst beantworten (Kalender, Zustellung, Anmeldung …). */
    if (!res.headersSent && voruebergehend(e)) {
      const sicherCode = typeof e?.code === "string" && VORUEBERGEHEND_CODES.includes(e.code)
        ? e.code
        : "VORUEBERGEHEND";
      json(res, 503, { fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen.",
        code: sicherCode });
      return;
    }
    if (!res.headersSent) json(res, 500, { fehler: "Interner Fehler." });
    else res.destroy();
  }
});

/* Fehler an der Verbindung selbst (Reset, kaputte Kopfzeilen) sind kein
   Grund, den Prozess zu verlieren — Node beantwortet kaputte Anfragen mit
   400; Zeitüberschreitungen siehe server/lib/verbindungsfehler.mjs. */
server.on("clientError", verbindungsfehlerBeantworten);

server.requestTimeout = 60_000;
server.headersTimeout = 20_000;
server.keepAliveTimeout = 65_000;

/* W247: Die Vorgabe bleibt 0.0.0.0 (Containerbetrieb hinter dem Proxy). Alle lokalen Prüfwege setzen 127.0.0.1
   (pruefungen/w247-pruef-isolation.test.js). */
const LAUSCHADRESSE = process.env.CENTRIC_LAUSCHADRESSE || "0.0.0.0";
server.listen(PORT, LAUSCHADRESSE, () => {
  // Bereits gespeicherte Originale behalten ihre Frist auch bei abgeschaltetem Upload.
  if (!beendet) quarantaeneHandler?.aufraeumenStarten?.();
  console.log(`CENTRIC läuft auf Port ${PORT}, Daten: ${process.env.CENTRIC_DATEN || "/data"}`);
});

/* Wiederherstellungsschutz der Sicherungsschlüssel (server/lib/schluesselepoche.mjs): Beim Start, jede Minute und beim
   Beenden wird die Bindung zwischen Ablage und Zustandsverzeichnis erneuert. Eine Kopie der Ablage, die älter ist als
   die letzte Erneuerung, passt danach nicht mehr: Es beginnt eine neue Epoche, und alle früheren Schlüssel werden sofort
   widerrufen. Nur wenn es schon eine Epoche oder Bindung gibt. Ein Fehler betrifft allein die Sicherungsschlüssel
   (sie gelten dann nicht), nie den übrigen Betrieb. */
let beendet = false;
let bindungFehlerGemeldet = false;
let BINDUNG_INTERVALL_TIMER = null;
/** @type {Set<Promise<unknown>>} */
const laufendeJobs = new Set();
const jobVerfolgen = (p) => {
  if (p && typeof p.finally === "function") {
    laufendeJobs.add(p);
    p.finally(() => laufendeJobs.delete(p)).catch(() => {});
  }
  return p;
};
const bindungTakt = () => {
  if (beendet) return;
  return jobVerfolgen(bindungErneuern({ nurWennVorhanden: true }).then(() => { bindungFehlerGemeldet = false; }, (e) => {
    if (!bindungFehlerGemeldet) console.error("Sicherungsschlüssel: Schlüsselepoche nicht prüfbar, Schlüssel gelten nicht:", e && e.message ? e.message : e);
    bindungFehlerGemeldet = true;
  }));
};
/* Befund 2026-12-03: Ohne nutzbares Zustandsverzeichnis gilt auch kein Zugang (Widerrufbücher fail-closed) und kein
   Bestätigungslink — /gesund meldet dann 503 (Prüfung „zustand“), die Registrierung nimmt nichts an. */
zustandsVerzeichnisPruefen().then((z) => {
  if (z.stufe !== "ok") console.error(`KRITISCH Zustandsverzeichnis: ${z.text} (CENTRIC_ZUSTAND). Kein Zugang, keine Registrierung, /gesund 503 — Mount prüfen (BEREITSTELLUNG.md §5.4).`);
}, () => {});
zustandPruefen().then((z) => {
  if (z.stufe !== "ok") console.error(`WARNUNG Sicherungsschlüssel: ${z.text} (CENTRIC_ZUSTAND). Bis zur Behebung gilt kein Sicherungsschlüssel.`);
  else console.log(`Sicherungsschlüssel: Zustandsverzeichnis nutzbar${z.text ? ` (${z.text})` : ""}`);
}, () => {});
bindungTakt();
BINDUNG_INTERVALL_TIMER = setInterval(bindungTakt, 60_000);
BINDUNG_INTERVALL_TIMER.unref();

/* O1 (W6-Review, server/lib/verlustbuch.mjs): Nach einer Wiederherstellung kann ein eingelöster Verlustfall in der
   Ablage fehlen — und der damals ersetzte zweite Faktor wieder gelten. Beim Start prüfen und MELDEN; nichts wird
   zurückgesetzt (Rückweg: docs/RESTORE-ANLEITUNG.md, werkzeug/verlustfaelle-pruefen.mjs). */
verlustbuchPruefen(getStore({ name: "centric", consistency: "strong" })).then((p) => {
  if (p.befunde.length) {
    console.error(`WARNUNG Verlustbuch: ${p.befunde.length} eingelöste Verlustfälle fehlen nach einer Wiederherstellung, `
      + "der ersetzte zweite Faktor gilt wieder.");
    for (const b of p.befunde) console.error(`WARNUNG Verlustbuch: ${befundText(b)}`);
  } else if (p.geprueft || p.kaputt) {
    console.log(`Verlustbuch: ${p.geprueft} eingelöste Fälle geprüft, kein Befund${p.kaputt ? `, ${p.kaputt} unlesbare Zeilen` : ""}`);
  }
}, (e) => console.error("WARNUNG Verlustbuch: nicht prüfbar:", e && e.message ? e.message : e));

/* WP-I14: Nach Neustart vorgemerkte KI-Raumlöschungen (ki:loeschung:*) nicht-blockierend nachholen.
   Nur Anzahlen im Protokoll (keine Raumkennungen, keine Schlüssel, keine Fehlertexte). */
if (kiLoeschungNachholenQuelle && !beendet) {
  jobVerfolgen(kiLoeschungNachholenQuelle({ abbruch: () => beendet }).then((n) => {
    if (n && (n.geprueft || n.fehler)) {
      console.log(`KI-Löschung nachholen: ${n.geprueft} geprüft, ${n.vollstaendig} vollständig, ${n.offen} offen, ${n.fehler} Fehler`);
    }
  }, () => console.error("WARNUNG KI-Löschung nachholen: fehlgeschlagen")));
}

/* BE-24 (BUG-21): Verwaiste Pilotbudget-Reservierungen vor Prozessstart konservativ bereinigen
   und periodischen Abgleich über den Funktions-Haken in gesund.mjs anmelden (nicht-blockierend). */
if (pilotBudgetAbgleichQuelle) {
  pilotBudgetAbgleichAnmelden((store, gestopptFn) => pilotBudgetAbgleichQuelle(store, gestopptFn));
}
if (pilotBudgetStartbereinigungQuelle && !beendet) {
  const prozessStartMs = Date.now();
  jobVerfolgen(
    Promise.resolve()
      .then(() => pilotBudgetStartbereinigungQuelle(
        getStore({ name: "centric", consistency: "strong" }),
        { prozessStartMs },
      ))
      .then((erg) => {
        const fehlerAnzahl = erg
          ? (Array.isArray(erg.fehler) ? erg.fehler.length : Number(erg.fehler) || 0)
          : 0;
        if (erg && (erg.bereinigt || fehlerAnzahl)) {
          console.log(`Pilotbudget-Startbereinigung: ${erg.bereinigt || 0} bereinigt, ${fehlerAnzahl} Fehler`);
        }
      })
      .catch(() => console.error("WARNUNG Pilotbudget-Startbereinigung: fehlgeschlagen")),
  );
}

/* Regelmäßige Zustandsprüfung mit Alarm (WP-05). Vorgabe: prüfen und im Log
   vermerken; ein Alarmkanal erst mit CENTRIC_ALARM_WEBHOOK. */
const ueberwachungStoppen = (process.env.CENTRIC_UEBERWACHUNG || "an").trim().toLowerCase() !== "aus"
  ? ueberwachungStarten()
  : () => Promise.resolve();

/* ---------------------------------------------------------------------------
   Täglicher Löschlauf für abgelaufene Testbetriebe

   Kein Cron, kein zweiter Container: Der Prozess, der die Daten hält, räumt
   sie auch auf. Erster Lauf eine Minute nach dem Start — damit läuft er nach
   jedem Neustart erneut und holt nach, was ein Ausfall ausgelassen hat —,
   danach alle vierundzwanzig Stunden. Der Lauf selbst wirft nie; hier wird
   trotzdem noch einmal abgefangen, damit ein Fehler im Aufräumen unter
   keinen Umständen den Server mitnimmt. Was geschah, steht im Protokoll und
   im Vermerk aufraeumen:letzter.
   --------------------------------------------------------------------------- */
const AUFRAEUMEN_START_MS = 60_000;
const AUFRAEUMEN_TAKT_MS = 24 * 60 * 60 * 1000;
let AUFRAEUMEN_START_TIMER = null;
let AUFRAEUMEN_INTERVALL_TIMER = null;
let aufraeumenLaeuft = false;
if ((process.env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() !== "aus") {
  const lauf = () => {
    if (aufraeumenLaeuft || beendet) return;
    aufraeumenLaeuft = true;
    return jobVerfolgen((async () => {
    try {
      try {
        const v = await testbetriebeAufraeumen(
          getStore({ name: "centric", consistency: "strong" }),
          getStore({ name: "centric-sitzungen", consistency: "strong" }),
          {
            abbruch: () => beendet,
            ...(kiBereinigenQuelle ? { kiBereinigen: kiBereinigenQuelle } : {}),
          });
        if (v.uebersprungen) console.log("Löschlauf: übersprungen, ein anderer läuft noch");
        else console.log(`Löschlauf: ${v.geprueft} Testräume geprüft, ${v.geloescht.length} gelöscht, `
          + `${v.fehler.length} Fehler`);
      } catch (e) {
        console.error("Löschlauf fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* Datenschutzlauf (WP-26, server/lib/datenschutzlauf.mjs): Aufbewahrungs-
         fristen jedes Betriebs, In-App-Sicherungen nach festem Plan, Spur nach
         30 Tagen — auf dem Server, nicht erst, wenn jemand in der Oberfläche
         den Löschlauf anstößt. */
      try {
        /* Schalter CENTRIC_DATENSCHUTZLAUF: aus | vorschau (Vorgabe) | an. In
           der Vorschau wird nur berichtet — gelöscht wird erst nach bewusster
           Aktivierung (.env.example). */
        const modus = modusAusUmgebung();
        const d = await datenschutzLauf(getStore({ name: "centric", consistency: "strong" }), { modus, abbruch: () => beendet });
        if (d.abgebrochen) { console.log("Datenschutzlauf: wegen Beenden abgebrochen"); return; }
        if (d.uebersprungen) console.log(`Datenschutzlauf: ${modus === "aus" ? "abgeschaltet" : "übersprungen, ein anderer läuft noch"}`);
        else {
          const hoechstalterTage = d.sicherungsplanAuswahl && d.sicherungsplanAuswahl.gewahlterPlan
            && Number.isFinite(d.sicherungsplanAuswahl.gewahlterPlan.hoechstalterTage)
            ? d.sicherungsplanAuswahl.gewahlterPlan.hoechstalterTage
            : 90;
          console.log(`Datenschutzlauf (${modus}): ${d.raeume} Räume, ${d.geaendert.length} Betriebe bereinigt, `
            + `${d.faellig.length} fällig (Vorschau), ${d.sicherungenGeloescht} Sicherungen entfernt, `
            + `${d.sicherungenFaellig} Sicherungen fällig (Vorschau), ${d.sicherungenAelterHoechstalter} Sicherungen älter als ${hoechstalterTage} Tage `
            + `(${d.sicherungenAelterHoechstalterBehalten} davon behalten), `
            + `${d.feeddatenGeloescht} alte Kalender-Termine entfernt (${d.feeddatenFaellig} fällig), ${d.fehler.length} Fehler`);
        }
        /* W200 (A-8): der Nachweis nennt die Regel — welche heute vorläufig sind (Kennungen im Vermerk `regelnStand`). Eigene
           Zeile: die Zeile davor endet auf „N Fehler“ (Migrationsprobe W-8, deploy/sicherung/ci/migrationsprobe-staging.mjs). */
        if (!d.uebersprungen) console.log(`Datenschutzlauf: Regeln vorläufig: ${d.regelnVorlaeufig.join(", ") || "keine"}`);
      } catch (e) {
        console.error("Datenschutzlauf fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* RECHT-1 R-06: Spur und Herkunftskürzel im Vermerk der Nachfassliste nach 30 Tagen — täglich, unabhängig vom
         Modus des Datenschutzlaufs. Gelöscht wird nur bei bestätigter Löschregel (AUFB-SPUR-01,
         AUFB-SELBSTSTART-HERKUNFT-01, loeschregeln.mjs); sonst nur gezählt (lib/spurfrist.mjs). */
      try {
        const f = await spurFristLauf(getStore({ name: "centric", consistency: "strong" }), { abbruch: () => beendet });
        if (f.abgebrochen) { console.log("Spurfrist: wegen Beenden abgebrochen"); return; }
        console.log(`Spurfrist: Spur ${f.spur.loescht ? `${f.spur.geloescht} gelöscht` : `${f.spur.faellig} fällig (Regel vorläufig)`}, `
          + `Herkunft ${f.herkunft.loescht ? `${f.herkunft.entfernt} entfernt` : `${f.herkunft.faellig} fällig (Regel vorläufig)`}`
          + `${f.spur.fehler || f.herkunft.fehler ? `, Fehler: ${f.spur.fehler || f.herkunft.fehler}` : ""}`);
      } catch (e) {
        console.error("Spurfrist fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* B2 (18.12.2026): Anfragen des Kontaktformulars ohne Mailzustellung liegen höchstens 30 Tage in der Ablage des
         Betreibers (lib/kontakt-eingang.mjs); der Lauf entfernt, was darüber liegt. Ohne Eintrag schreibt er nichts. */
      try {
        const k = await eingangFristLauf(getStore({ name: "centric", consistency: "strong" }), { abbruch: () => beendet });
        if (k.abgebrochen) { console.log("Kontakt-Eingang: wegen Beenden abgebrochen"); return; }
        if (k.entfernt || k.fehler) console.log(`Kontakt-Eingang: ${k.entfernt} entfernt${k.fehler ? `, Fehler: ${k.fehler}` : ""}`);
      } catch (e) {
        console.error("Kontakt-Eingang fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* B-3 (b): ab Tag 61 nach der Aktivierung je Betrieb ein Hinweis an die Leitung (nur App), kein Entzug
         (lib/b3-uebergang.mjs). Ohne aktivierten Betrieb (Entwurfsmodell aus) schreibt der Lauf nichts. */
      try {
        const u = await uebergangLauf(getStore({ name: "centric", consistency: "strong" }), { abbruch: () => beendet });
        if (u.abgebrochen) { console.log("B-3 Übergang: wegen Beenden abgebrochen"); return; }
        if (u.gemeldet || u.fehler) console.log(`B-3 Übergang: ${u.gemeldet} Hinweise, ${u.fehler} Fehler`);
      } catch (e) {
        console.error("B-3 Übergang fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* Variante C, C4 (F22 1b): Altfehler in früheren Monaten an die Leitung des Betriebs melden (lib/altfehler-hinweis.mjs).
         Ändert und sperrt nichts. Ohne CENTRIC_TEILPUT_INKREMENTELL liest und schreibt der Lauf nichts. */
      try {
        const a = await altfehlerLauf(getStore({ name: "centric", consistency: "strong" }), { abbruch: () => beendet });
        if (a.abgebrochen) { console.log("Hinweislauf Altfehler: wegen Beenden abgebrochen"); return; }
        /* Mit Schalter an immer eine Zeile (Kontrolle nach dem Einschalten); aus: `raeume` ist 0, keine Zeile. */
        if (a.raeume || a.gemeldet || a.fehler) console.log(`Hinweislauf Altfehler: ${a.raeume} Räume geprüft, ${a.gemeldet} Betriebe gemeldet, ${a.fehler} Fehler`);
      } catch (e) {
        console.error("Hinweislauf Altfehler fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* W62: wartende Vergaben des Lohnfreigaberechts verfallen nach 30 Tagen ohne Betreiberfreigabe; Hinweis an Leitung und
         Person nur in der App (lib/lohnfreigabe-verfall.mjs). Ohne CENTRIC_LOHN_FREIGABE_PERSON schreibt der Lauf nichts. */
      try {
        const v = await verfallLauf(getStore({ name: "centric", consistency: "strong" }), { abbruch: () => beendet });
        if (v.abgebrochen) { console.log("Lohnfreigaberecht Verfall: wegen Beenden abgebrochen"); return; }
        if (v.verfallen || v.fehler) console.log(`Lohnfreigaberecht Verfall: ${v.verfallen} verfallen, ${v.fehler} Fehler`);
      } catch (e) {
        console.error("Lohnfreigaberecht Verfall fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* Zustellprotokoll, Kontingentplätze, verwaiste Push-Anmeldungen (WP-30).
         Gleicher Schalter wie der Datenschutzlauf: aus | vorschau | an. Frist:
         CENTRIC_ZUSTELLPROTOKOLL_TAGE (Vorgabe 30, höchstens 365). */
      try {
        const modus = modusAusUmgebung();
        if (modus !== "aus") {
          const t = Number(process.env.CENTRIC_ZUSTELLPROTOKOLL_TAGE);
          const tage = Number.isInteger(t) && t >= 1 && t <= 365 ? t : 30;
          const z = await zustellungAufraeumen(getStore({ name: "centric", consistency: "strong" }),
            { tage, trocken: modus !== "an",
              abbruch: () => beendet,
              /* Betreiberschalter nach einem Konfigurationsfix (Absender, Domain):
                 alle Adresssperren aufheben (docs/MAIL-PUSH-EINRICHTUNG.md). */
              sperrenAufheben: (process.env.CENTRIC_ZUSTELL_SPERREN_AUFHEBEN || "").trim().toLowerCase() === "ja" });
          console.log(`Zustellaufräumen (${modus}): ${z.protokoll} Protokolleinträge, ${z.kontingent} Kontingentplätze, `
            + `${z.waisen} verwaiste Anmeldungen, ${z.sperren} Adresssperren aufgehoben, ${z.fehler} Fehler`);
        }
      } catch (e) {
        console.error("Zustellaufräumen fehlgeschlagen:", e && e.message ? e.message : e);
      }
      if (beendet) return;
      /* WP-I14: KI-Datenschutzlauf (abgelaufene ki:erg:/ki:ktx: nach E7 unabhängig von CENTRIC_DATENSCHUTZLAUF,
         danach vorgemerkte ki:loeschung:* nachholen). Nur Anzahlen im Protokoll; Fehler stoppen den Server nie. */
      if (kiDatenschutzlaufQuelle) {
        try {
          const ki = await kiDatenschutzlaufQuelle({ abbruch: () => beendet });
          const a = ki && ki.aufraeumen;
          const n = ki && ki.nachholen;
          if ((a && (a.geprueft || a.fehler)) || (n && (n.geprueft || n.fehler))) {
            console.log(`KI-Datenschutzlauf (${a ? a.modus : "?"}): `
              + `${a ? a.geprueft : 0} geprüft, ${a ? a.faellig : 0} fällig, ${a ? a.geloescht : 0} gelöscht, ${a ? a.fehler : 0} Fehler; `
              + `Nachholen: ${n ? n.geprueft : 0} geprüft, ${n ? n.vollstaendig : 0} vollständig, ${n ? n.offen : 0} offen, ${n ? n.fehler : 0} Fehler`);
          }
        } catch {
          console.error("KI-Datenschutzlauf fehlgeschlagen");
        }
      }
    } finally {
      aufraeumenLaeuft = false;
    }
    })());
  };
  AUFRAEUMEN_START_TIMER = setTimeout(() => { AUFRAEUMEN_START_TIMER = null; lauf(); }, AUFRAEUMEN_START_MS);
  AUFRAEUMEN_START_TIMER.unref();
  AUFRAEUMEN_INTERVALL_TIMER = setInterval(lauf, AUFRAEUMEN_TAKT_MS);
  AUFRAEUMEN_INTERVALL_TIMER.unref();
} else {
  console.log("Löschlauf: abgeschaltet (CENTRIC_AUFRAEUMEN=aus)");
}

/* ---------------------------------------------------------------------------
   Zustell-Warteschlange (WP-30): Wiederholungen nach einem Fehler holt der
   Server selbst ab, nicht erst, wenn eine Oberfläche nachfragt. Alle 60
   Sekunden, höchstens ein Lauf zugleich; ein Fehler nimmt den Server nicht mit.
   Schalter CENTRIC_ZUSTELL_TAKT=aus (nur für Wartung).
   --------------------------------------------------------------------------- */
/* PUSH-1: Betriebszustand von Web Push beim Start vermerken (nur wenn nicht Normalbetrieb; lib/push-betrieb.mjs). */
pushBetriebBeobachten();
let ZUSTELL_INTERVALL_TIMER = null;
if ((process.env.CENTRIC_ZUSTELL_TAKT || "an").trim().toLowerCase() !== "aus") {
  let nachfassenLaeuft = false;
  let slaLaeuft = false;
  let vertragLaeuft = false;
  const takt = () => {
    if (!beendet && !vertragLaeuft) {
      vertragLaeuft = true;
      const s9Store = getStore({ name: "centric", consistency: "strong" });
      const s9Leser = erstelleVertragsereignisS9Leser(s9Store, { quelle: erstelleS9AblageQuelle(s9Store) });
      jobVerfolgen(vertragsereignisTakt(s9Store, s9Leser)
        .catch(() => console.error("Vertragsereignisse zurückgestellt."))
        .finally(() => { vertragLaeuft = false; }));
    }
    if (!beendet && !slaLaeuft) {
      slaLaeuft = true;
      jobVerfolgen(slaTakt(getStore({ name: "centric", consistency: "strong" }), () => beendet)
        .catch(() => console.error("Wartungsversand nicht verfügbar."))
        .finally(() => { slaLaeuft = false; }));
    }
    if (nachfassenLaeuft || beendet) return;
    nachfassenLaeuft = true;
    /* Nachtrag 2 (F2): Ein Durchgang beginnt nach 50 s keinen Satz mehr; Mail
       und Push haben eigene Fristen. Der Merker fällt in jedem Fall (finally). */
    return jobVerfolgen((async () => {
      try {
        const bis = Date.now() + 50_000;
        const abbruch = () => beendet;
        await nachfassen(getStore({ name: "centric", consistency: "strong" }), { bis: bis, abbruch });
        await preisErinnerungen(getStore({ name: "centric", consistency: "strong" }), { bis, abbruch });
      }
      catch (e) { console.error("Zustell-Warteschlange fehlgeschlagen:", e && e.message ? e.message : e); }
      finally { nachfassenLaeuft = false; }
    })());
  };
  ZUSTELL_INTERVALL_TIMER = setInterval(takt, 60_000);
  ZUSTELL_INTERVALL_TIMER.unref();
}

/* ---------------------------------------------------------------------------
   Stapeleinladung (lib/einladung-stapel.mjs): Die Warteschlange der Leitung arbeitet im Takt ab und setzt nach einem
   Neustart von selbst fort (der Zustand liegt in der Ablage). Der Schalter wird je Durchgang gelesen
   (CENTRIC_EINLADUNG_STAPEL, nur genau true); aus: ein Durchgang tut nichts. Höchstens ein Durchgang zugleich.
   --------------------------------------------------------------------------- */
let STAPEL_INTERVALL_TIMER = null;
{
  let stapelLaeuft = false;
  const stapelTakt = () => {
    if (stapelLaeuft || beendet || !einladungStapelAn()) return;
    stapelLaeuft = true;
    return jobVerfolgen((async () => {
      try { await stapelLauf(getStore({ name: "centric", consistency: "strong" }), { bis: Date.now() + 25_000, abbruch: () => beendet }); }
      catch (e) { console.error("Stapeleinladung fehlgeschlagen:", e && e.message ? e.message : e); }
      finally { stapelLaeuft = false; }
    })());
  };
  STAPEL_INTERVALL_TIMER = setInterval(stapelTakt, 10_000);
  STAPEL_INTERVALL_TIMER.unref();
}

/* ---------------------------------------------------------------------------
   Autonome Dienstplanung (lib/planer-auto.mjs, P0-A): restart-fester
   Hintergrund-Scheduler ohne offenen Browser. Pro Betrieb bleibt
   `planerModus === "automatisch"` striktes Opt-in (Standard: `"knopfdruck"`).
   --------------------------------------------------------------------------- */
planerAutoSchedulerStarten(getStore({ name: "centric", consistency: "strong" }));

/* ---------------------------------------------------------------------------
   Tarif- & Rabatt-Takt (FB2-15, lib/tarif-rabatt-takt.mjs): Idempotenter,
   stoppbarer Stundentakt für Rabatte-Ablaufhinweise (nur App, kein E-Mail-
   Versand) und Tarifwechsel-Stichtagsprüfung (nur solange
   CENTRIC_TARIFWECHSEL_ZUSTIMMUNG aus ist). Gekoppelt an CENTRIC_AUFRAEUMEN.
   --------------------------------------------------------------------------- */
tarifRabattTaktStarten(getStore({ name: "centric", consistency: "strong" }));

/* ---------------------------------------------------------------------------
   Rechnungslauf-Takt (W-R09, lib/abrechnung/rechnungslauf-planer.mjs):
   Idempotenter, stoppbarer Stundentakt mit produktionsgleichem Kunden-/
   Rechnungs-Adapter (aus `server/funktionen/abrechnung.mjs` via Hook).
   Fail-closed hinter der harten Livesperre
   AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false (protokolliert nur den
   Sperrzustand, erzeugt keine Live-Rechnungen). Gekoppelt an
   CENTRIC_AUFRAEUMEN.
   --------------------------------------------------------------------------- */
rechnungslaufTaktStarten(getStore({ name: "centric", consistency: "strong" }), rechnungslaufAdapterQuelle ? rechnungslaufAdapterQuelle(getStore({ name: "centric", consistency: "strong" })) : {});

/* ---------------------------------------------------------------------------
   Preisversions-Scheduler (P27-5 / L-P1-03): täglicher, idempotenter Lauf zum
   Aktivieren fälliger "geplant"-Preisversionen ab `gueltigAb` (mit Audit, kein
   doppeltes Aktivieren). Gekoppelt an CENTRIC_AUFRAEUMEN.
   --------------------------------------------------------------------------- */
let PREISVERSION_START_TIMER = null;
let PREISVERSION_INTERVALL_TIMER = null;
let preisversionLaeuft = false;
const preisversionTaktStoppen = () => {
  if (PREISVERSION_START_TIMER) { clearTimeout(PREISVERSION_START_TIMER); PREISVERSION_START_TIMER = null; }
  if (PREISVERSION_INTERVALL_TIMER) { clearInterval(PREISVERSION_INTERVALL_TIMER); PREISVERSION_INTERVALL_TIMER = null; }
};
if ((process.env.CENTRIC_AUFRAEUMEN || "an").trim().toLowerCase() !== "aus") {
  const pvTakt = () => {
    if (preisversionLaeuft || beendet) return;
    preisversionLaeuft = true;
    return jobVerfolgen((async () => {
      try {
        const r = await preisversionAktivierungLauf(getStore({ name: "centric", consistency: "strong" }));
        if (!r.ok) console.error("Preisversions-Aktivierung fehlgeschlagen:", r.fehler);
        else if (Array.isArray(r.aktiviert) && r.aktiviert.length) {
          console.log(`Preisversionen aktiviert (${r.heute}): ${r.aktiviert.map((a) => a.versionId).join(", ")}`);
        }
      } catch (e) {
        console.error("Preisversions-Aktivierung fehlgeschlagen:", e && e.message ? e.message : e);
      } finally {
        preisversionLaeuft = false;
      }
    })());
  };
  PREISVERSION_START_TIMER = setTimeout(() => { PREISVERSION_START_TIMER = null; pvTakt(); }, 60_000);
  PREISVERSION_START_TIMER.unref();
  PREISVERSION_INTERVALL_TIMER = setInterval(pvTakt, 24 * 60 * 60 * 1000);
  PREISVERSION_INTERVALL_TIMER.unref();
}

/* ---------------------------------------------------------------------------
   KI-Batch-Nachtlauf-Takt (P33-W01, F4/F11/F12, lib/intelligence/transport/batch-nachtlauf-takt.mjs):
   Idempotenter, stoppbarer Takt — strikt fail-closed und verzögert geladen.
   Nur aktiv, wenn CENTRIC_KI_NACHTLAUF_AN === "1" und `kiNachtlaufGateOffen(process.env)`
   true liefert (Prozessmodus aktiv und BE-02-Live-Gate offen). Sonst kein Import,
   kein Timer, kein Lesen der Betriebsliste und null Netzaufrufe.
   --------------------------------------------------------------------------- */
/** @type {null | (() => void)} */
let batchNachtlaufTaktStoppen = null;
/** @type {null | (() => Promise<void>)} */
let batchNachtlaufTaktDrain = null;
if (process.env.CENTRIC_KI_NACHTLAUF_AN === "1") {
  import(pathToFileURL(path.join(WURZEL, "server/lib/intelligence/transport/batch-nachtlauf-takt.mjs")).href)
    .then((m) => {
      if (beendet) return;
      if (m.kiNachtlaufGateOffen(process.env)) {
        batchNachtlaufTaktStoppen = m.batchNachtlaufTaktStoppen;
        m.batchNachtlaufTaktStarten({ env: process.env });
        batchNachtlaufTaktDrain = m.batchNachtlaufTaktDrain;
      }
    })
    .catch((e) => console.error("KI-Nachtlauf-Takt nicht ladbar:", e && e.message ? e.message : e));
}

/* ---------------------------------------------------------------------------
   Ausfallkette-Takt (P0-C, lib/ausfallkette-takt.mjs): Holt fällige persistente
   `ausfallwarte:*` ab und setzt nach einem Neustart exakt dort fort (keine
   RAM-Timer für Fachfristen). Dunkel, solange AUSFALLKETTE_AN (CENTRIC_AUSFALLKETTE_AN) === false ist.
   --------------------------------------------------------------------------- */
let AUSFALL_START_TIMER = null;
let AUSFALL_INTERVALL_TIMER = null;
{
  let ausfallLaeuft = false;
  const ausfallAlarm = ausfallAlarmBeobachter();
  const ausfallTakt = () => {
    if (ausfallLaeuft || beendet || /** @type {boolean} */ (AUSFALLKETTE_AN) !== true) return;
    ausfallLaeuft = true;
    return jobVerfolgen((async () => {
      try {
        const store = getStore({ name: "centric", consistency: "strong" });
        const frist = Date.now() + 25_000;
        const maxLaeufe = 50;
        const ergebnis = await ausfallNachfassen(store, {
          bis: frist,
          maxLaeufe,
          abbruch: () => beendet,
          opt: {
            versandAktiv: true,
            beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
              raum: kette.raum,
              mandantId: kette.mandantId,
              kette,
              jetzt: new Date(),
              masterAn: AUSFALLKETTE_AN,
              versandAktiv: true,
            }),
            protokoll: (zeile) => serverProtokoll("schreiben", "takt:ausfallkette", "ausfallkette", zeile, { rolle: "system" }),
          },
        });
        if (!beendet && (ergebnis.ausgesetzt > 0 || (ergebnis.bearbeitet < maxLaeufe && Date.now() < frist))) {
          await ausfallAlarm(ergebnis).catch((e) =>
            console.error(`Ausfallkette-Alarm fehlgeschlagen (${e && e.name || "Fehler"})`));
        }
      }
      catch (e) { console.error("Ausfallkette-Takt fehlgeschlagen:", e && e.message ? e.message : e); }
      finally { ausfallLaeuft = false; }
    })());
  };
  const ausfallTaktMs = ausfallketteTaktMs(process.env);
  if (process.env.CENTRIC_QA_MODUS === "1") {
    AUSFALL_START_TIMER = setTimeout(() => { AUSFALL_START_TIMER = null; ausfallTakt(); }, ausfallTaktMs);
    AUSFALL_START_TIMER.unref();
  }
  AUSFALL_INTERVALL_TIMER = setInterval(ausfallTakt, ausfallTaktMs);
  AUSFALL_INTERVALL_TIMER.unref();
}

/* Sauber aufhören: keine neuen Verbindungen, laufende zu Ende, dann Schluss.
   Docker schickt SIGTERM und wartet zehn Sekunden — wir sind früher fertig. */
function beenden(signal) {
  if (beendet) return;
  beendet = true;
  jobVerfolgen(quarantaeneHandler?.aufraeumenStoppen?.());
  if (BINDUNG_INTERVALL_TIMER) { clearInterval(BINDUNG_INTERVALL_TIMER); BINDUNG_INTERVALL_TIMER = null; }
  if (AUFRAEUMEN_START_TIMER) { clearTimeout(AUFRAEUMEN_START_TIMER); AUFRAEUMEN_START_TIMER = null; }
  if (AUFRAEUMEN_INTERVALL_TIMER) { clearInterval(AUFRAEUMEN_INTERVALL_TIMER); AUFRAEUMEN_INTERVALL_TIMER = null; }
  if (ZUSTELL_INTERVALL_TIMER) { clearInterval(ZUSTELL_INTERVALL_TIMER); ZUSTELL_INTERVALL_TIMER = null; }
  if (STAPEL_INTERVALL_TIMER) { clearInterval(STAPEL_INTERVALL_TIMER); STAPEL_INTERVALL_TIMER = null; }
  if (AUSFALL_START_TIMER) { clearTimeout(AUSFALL_START_TIMER); AUSFALL_START_TIMER = null; }
  if (AUSFALL_INTERVALL_TIMER) { clearInterval(AUSFALL_INTERVALL_TIMER); AUSFALL_INTERVALL_TIMER = null; }
  const ueberwachungDrain = ueberwachungStoppen();
  const planerDrain = planerAutoSchedulerStoppen();
  const planerPoolDrain = Promise.resolve(planerDrain)
    .catch(() => {})
    .then(() => planerAuftraegeSchliessen())
    .catch((e) => console.error("Planer-Rechenpool beim Beenden nicht geschlossen:", e && e.message ? e.message : e));
  const tarifRabattDrain = tarifRabattTaktStoppen();
  const rechnungslaufDrain = rechnungslaufTaktStoppen();
  if (batchNachtlaufTaktStoppen) batchNachtlaufTaktStoppen();
  const nachtlaufDrain = batchNachtlaufTaktDrain ? batchNachtlaufTaktDrain() : Promise.resolve();
  preisversionTaktStoppen();
  console.log(`${signal}: Server wird beendet`);
  /* Wiederherstellungsschutz: Bindung noch einmal erneuern, damit eine Kopie aus diesem Lauf nach dem Zurückspielen
     erkannt wird. Bei SIGKILL oder Absturz fehlt dieser Schritt; dann bleibt der Minutentakt. */
  const bindungFertig = bindungErneuern({ nurWennVorhanden: true }).catch((e) =>
    console.error("Sicherungsschlüssel: Bindung beim Beenden nicht erneuert:", e && e.message ? e.message : e));
  /* Arbeit nach der Antwort (Passwort vergessen/zurücksetzen: Ablage, Mail) zu Ende kommen lassen — höchstens
     HINTERGRUND_FRIST_MS, unter dem erzwungenen Ende unten. */
  const hintergrund = hintergrundAbwarten({ frist: HINTERGRUND_FRIST_MS }).then((h) => {
    if (h.fertig) console.log("Hintergrund: alle Arbeiten abgeschlossen");
    else console.warn(`Hintergrund: nach ${HINTERGRUND_FRIST_MS} ms noch ${h.offen} offen — Beenden trotzdem`);
  }, () => {});
  const jobsFertig = Promise.race([
    Promise.allSettled([
      Promise.allSettled([...laufendeJobs]),
      ueberwachungDrain,
      planerDrain,
      planerPoolDrain,
      tarifRabattDrain,
      rechnungslaufDrain,
      nachtlaufDrain,
    ]),
    new Promise((r) => setTimeout(r, HINTERGRUND_FRIST_MS).unref()),
  ]);
  server.close(() => { Promise.allSettled([bindungFertig, hintergrund, jobsFertig]).then(() => process.exit(0)); });
  if (typeof server.closeIdleConnections === "function") server.closeIdleConnections();
  setTimeout(() => { console.warn("Beenden erzwungen"); process.exit(0); }, 8_000).unref();
}
for (const signal of ["SIGTERM", "SIGINT"]) process.off(signal, fruehBeenden);
process.on("SIGTERM", () => beenden("SIGTERM"));
process.on("SIGINT", () => beenden("SIGINT"));
