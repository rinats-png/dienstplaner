/* ==========================================================================
   PLANER-RECHENPOOL (B-4 Schritt 1, Betreiberentscheidung 2026-11-29)

   „Ein Planer, der bei längeren Berechnungen den gemeinsamen Anfrageprozess
   aller Betriebe blockiert, wird nicht produktiv aktiviert.“ — deshalb rechnen
   Planvorschlag und Verbessern in getrennten Fäden (node:worker_threads,
   server/lib/planer-rechenworker.mjs), nie im Anfragefaden. Kein Redis, kein
   externer Dienst: eine Warteschlange im Arbeitsspeicher dieses Prozesses
   (wie die Vorschläge selbst, planer-aktion.mjs: genau ein Prozess je Ablage).

   Bausteine:
   - Warteschlange begrenzt: gesamt (wartend + laufend), je Raum, je Mandant
     (Raum und Betrieb), je Besitzer (Raum, Betrieb, Person), dazu die geschätzte
     Größe aller wartenden Bestandskopien (warteschlangeMb, Grund „speicher“). Überlauf ⇒
     Absage `planer-ausgelastet` mit Grund (gesamt/raum/mandant/besitzer).
   - Faire Reihenfolge, zweistufig: der am längsten nicht bediente Raum
     zuerst, darin der am längsten nicht bediente Betrieb (Round-Robin statt
     FIFO; ein Raum mit vielen Betrieben oder ein Betrieb mit vielen
     Aufträgen verdrängt keinen anderen), innerhalb eines Betriebs in
     Ankunftsreihenfolge.
   - Harte Fadenobergrenze: lebende und noch sterbende Fäden (terminate()
     läuft) zählen gemeinsam gegen `worker`; ein Ersatzfaden startet erst,
     wenn der alte beendet ist.
   - Ergebnisgröße begrenzt: grobe Größenschätzung (obere Schranke) je
     Ergebnis, Überschreitung ⇒ `planer-ergebnis-zu-gross` ohne Teilergebnis;
     gehaltene Ergebnisse gesamt begrenzt (älteste zuerst verworfen).
   - Keine Mehrfachberechnung: gleicher Besitzer, gleiche Art, gleiche
     Planungsgrundlage (vorschlagBasis), gleicher Monat, Tag, gleiche
     Optionen ⇒ der laufende bzw. kürzlich fertige Auftrag wird
     wiederverwendet. Nie über Besitz- oder Mandantengrenzen hinweg.
   - Laufzeitgrenze je Auftrag (terminate, `planer-zeitueberschreitung`),
     Speichergrenze je Faden (resourceLimits, `planer-speicher`; ist sie durch
     ein prozessweites --max-old-space-size unwirksam, rechnet der Faden nicht:
     `planer-speicher-unwirksam`, fail closed), Ausfall
     (Absturz, Exit, Protokollfehler) ⇒ `planer-worker-ausfall`; der Faden
     wird ersetzt, der Pool bleibt nutzbar, kein Versprechen bleibt hängen.
     Kein Teilergebnis in all diesen Fällen.
   - Abbruch durch den Besitzer (wartend: entfernt; laufend: Faden beendet und
     ersetzt), Fortschritt (Phase, Aufwandsverbrauch; nur Anzeige).
   - Keine Uhr- oder Zeitgeberreste: Aufräumen nur bei Aufrufen; der einzige
     Zeitgeber (Laufzeitgrenze) hängt am laufenden Auftrag und wird immer
     gelöscht; schliessen() beendet alle Fäden.

   Sicherheitsgrenzen: Der Pool prüft keine Rechte — der Aufrufer (Schritt 2:
   planer-aktion.mjs, planer-verbessern-aktion.mjs) prüft wie bisher Rolle →
   Freigabe → Besitz → Mandant → Abschluss → Sichtbarkeitssperre und reiht erst
   danach ein. Jeder Abruf (auftrag, warten, abbrechen) verlangt denselben
   Besitz; ein fremder Auftrag ist „unbekannt“ (kein Existenzorakel). Ein
   Ergebnis aus dem Faden ist nur ein Vorschlag: übernommen wird nie direkt,
   sondern nur über die bestehende serverseitige Prüfung auf frisch gelesenem
   Stand (vorschlagBasis-Vergleich, uebernahmePruefen, verbesserungNachrechnen).

   Grenzen: freigegeben (E2, 2026-12-31) — B-4-Messungen auf IONOS-VPS liegen vor:
   App #123 (2026-12-26, 400 MA typisch: planeVorschlag 972 ms, planVerbessern
   307 ms, RSS 167.8 MB), App #132 (2026-12-26, 400 MA Szenario „viele“,
   Containerlimit 2048m, Faden 192/24 MB; Einzelaufgabe max RSS 134.8 MB bei
   uebernahmeAnwenden, planeVorschlag Median 2999 ms / Max 3200 ms,
   planVerbessern 303 ms, planerEinstieg 3069 ms; parallele Event-Loop-Latenz
   0/1/2 Fäden: p95 = 0.37 / 0.68 / 6.56 ms, Gesamt-RSS 82.9 / 161.6 / 216.7 MB,
   alle Läufe ok=true; Beleg LIVE-B4-1902-IONOS-APP132-2026-12-26.json) und
   App #137 (2026-12-27, 400+1000 MA typisch+viele mono+partition, 1+2 Fäden:
   fehlerGesamt=0, ok=true, maxPoolLoopDelayP95Ms=1.71 ms, maxRssGesamtMb=401.8;
   Beleg LIVE-WPI9-2001-IONOS-APP137-2026-12-27.log) sowie App #147 (2026-12-28,
   verifizierte IONOS-Messung ohne konkurrierende Last; P0-A5-Abgleich).
   Formale Betreiberfreigabe der Endwerte (BETREIBERFREIGABE_ENDWERTE / E2) erteilt am 2026-12-31.
   ========================================================================== */
import { Worker } from "node:worker_threads";
import { randomBytes, createHash } from "node:crypto";
import { vorschlagBasis } from "./engine/planer-uebernahme.mjs";
import { RECHENWORKER_MARKE } from "./planer-rechenworker.mjs";
import { fadenSlotNehmen, fadenBudgetRegistrieren, FADEN_GRUNDLAST_MB } from "./faden-budget.mjs";

/** Kennzeichen aller Grenzwerte dieses Moduls (freigegeben per Betreiberentscheidung E2 am 2026-12-31). */
export const RECHENPOOL_FREIGABE = "freigegeben (E2, 2026-12-31)";

/** Verifizierter WP-I9-/B-4-Nachweis auf Zielhardware (IONOS-VPS App #123, #132 und #137, 2026-12-26/27); E2 erteilt am 2026-12-31 (19.02 / 20.01). */
export const RECHENPOOL_WPI9_IONOS_NACHWEIS = Object.freeze({
  datum: "2026-12-26",
  umgebung: "IONOS-VPS App #132",
  personenMax: 400,
  szenario: "viele",
  containerMemory: "2048m",
  workerOldSpaceMb: 192,
  workerYoungSpaceMb: 24,
  planeVorschlagMs: 2999,
  planeVorschlagMaxMs: 3200,
  planVerbessernMs: 303,
  planerEinstiegMs: 3069,
  erfuellungsberichtMs: 226,
  uebernahmeAnwendenMs: 1322,
  nachpruefenMs: 169,
  vorschlagBasisMs: 31,
  verbesserungNachrechnenMs: 18,
  rssSpitzeMb: 216.7,
  paralleleLatenz: Object.freeze({
    faden0P95Ms: 0.37,
    faden0RssMb: 82.9,
    faden1P95Ms: 0.68,
    faden1RssMb: 161.6,
    faden2P95Ms: 6.56,
    faden2RssMb: 216.7,
  }),
  grossmandantApp137: Object.freeze({
    datum: "2026-12-27",
    umgebung: "IONOS-VPS App #137",
    groessen: Object.freeze([400, 1000]),
    szenarien: Object.freeze(["typisch", "viele"]),
    layouts: Object.freeze(["mono", "partition"]),
    poolFaeden: Object.freeze([1, 2]),
    direktBloecke: 24,
    poolMessungen: 33,
    fehlerGesamt: 0,
    ok: true,
    maxPoolLoopDelayP95Ms: 1.71,
    maxRssGesamtMb: 401.8,
  }),
  offeneKriterien: Object.freeze([]),
});

/**
 * Vorgabewerte des Moduls (freigegeben per E2 am 2026-12-31; Betriebswerte in planer-auftrag.mjs PLANER_POOL_STANDARD). Referenz Entwicklungslaptop (docs/acc45/MESSUNG-LAST-PLANER.md): Planer synchron 7,9 s bei
 * 100, 15,9 s bei 120, 31,5 s bei 160 Personen; Aufwandsgrenze 1 Mio Einheiten ≈ 20–30 s; Speicher je Lauf ≤ 300 MB RSS.
 */
export const RECHENPOOL_VORGABEN = Object.freeze({
  worker: 1,                 // Fäden gleichzeitig (ein Kern bleibt den Anfragen)
  warteschlange: 20,         // Aufträge gesamt, wartend + laufend
  warteschlangeMb: 128,      // geschätzte Größe aller WARTENDEN Bestandskopien höchstens (Hauptprozess; laufende liegen im Faden)
  jeRaum: 10,                // je Raum (alle Betriebe darin), wartend + laufend
  jeMandant: 3,              // je Raum und Betrieb, wartend + laufend
  jeBesitzer: 2,             // je Besitzer, wartend + laufend
  laufzeitMs: 60000,         // je Auftrag ab Start im Faden (Empfehlung MESSUNG-LAST-PLANER.md; gemessen 31,5 s bei 160 Personen)
  speicherMb: 512,           // maxOldGenerationSizeMb je Faden (gemessen ≤ 300 MB RSS je Lauf, ganzer Prozess)
  jungMb: 64,                // maxYoungGenerationSizeMb je Faden
  wiederverwendenMs: 120000, // fertiges Ergebnis bei gleicher Grundlage wiederverwenden
  haltenMs: 600000,          // beendete Aufträge abrufbar
  gehalten: 200,             // beendete Aufträge höchstens
  ergebnisMb: 32,            // geschätzte Größe je Ergebnis höchstens (obere Schranke, Zeichen ×2)
  gehaltenMb: 256,           // geschätzte Größe aller gehaltenen Ergebnisse höchstens (älteste zuerst verworfen)
  terminateMs: 5000,         // Frist für terminate(); danach gilt der Platz als frei (Review-Hinweis a, Schritt 2)
});
/* Schritt 2: Die Werte für den Betrieb (Containerlimit 2048m) setzt server/lib/planer-auftrag.mjs (PLANER_POOL_STANDARD, die Planer-Pool-Variablen der Umgebung);
   diese Vorgaben bleiben die Werte des Moduls für sich (Prüfungen, Werkzeuge).
   Hinweis R4 (SPEICHER_BUDGET-Rechnung ohne PRUEF_FADEN): 320 (Hauptprozess) + 128 (warteschlangeMb) + 256 (gehaltenMb) + 32 (ergebnisseMb)
   + 1 × (616 Heap + 48 Grundlast) + 2 × 256 (Import-Parser) + 410 (Reserve) = 2322 MiB > 2048 MiB (+274 MiB); erst PLANER_POOL_STANDARD
   (worker: 2, 192/24, 32, 8) passt mit 1882 MiB in den 2048-MiB-Container.
   Hinweis R7: `jeRaum` (10) liegt im Modul-Default unter `warteschlange` (20); übernimmt ein Aufrufer eine kleinere `warteschlange` (Betrieb: 8),
   kappt `rechenpoolGrenzen()` `jeRaum` automatisch auf `warteschlange` (und meldet `"jeRaum"` in `gekappt`). */

/** Zulässiger Bereich je Grenze [min, max]; außerhalb oder keine ganze Zahl ⇒ Vorgabewert. */
export const RECHENPOOL_BEREICH = Object.freeze({
  worker: [1, 8], warteschlange: [1, 1000], warteschlangeMb: [1, 4096], jeRaum: [1, 1000], jeMandant: [1, 100], jeBesitzer: [1, 20], laufzeitMs: [50, 900000], speicherMb: [16, 4096],
  jungMb: [4, 512], wiederverwendenMs: [0, 3600000], haltenMs: [0, 86400000], gehalten: [0, 10000], ergebnisMb: [1, 1024], gehaltenMb: [1, 8192],
  terminateMs: [10, 60000],
});
/* Schritt 1 liest keine Umgebungsvariablen für die Grenzen: sie kommen nur als Parameter (`grenzen`). Eine Betreiberkonfiguration
   (Namen, Klassifizierung in docs/acc45/RELEASE-SCHALTER.json, .env.example) gehört zu Schritt 2 (Verdrahtung). */

/** Kennungen nach außen (Schritt 2 bildet sie auf Status und Text ab). */
export const RECHENPOOL_CODES = Object.freeze({
  ausgelastet: "planer-ausgelastet", zeit: "planer-zeitueberschreitung", speicher: "planer-speicher", ausfall: "planer-worker-ausfall", zuGross: "planer-ergebnis-zu-gross",
  speicherUnwirksam: "planer-speicher-unwirksam", abgebrochen: "planer-abgebrochen", geschlossen: "planer-geschlossen", rechenfehler: "planer-rechenfehler", ungueltig: "planer-auftrag-ungueltig",
  unbekannt: "auftrag-unbekannt", beendet: "auftrag-beendet",
});
const C = RECHENPOOL_CODES;
const FADEN_CODES = new Set([C.rechenfehler, C.ungueltig, C.speicherUnwirksam]);
/** Höchste Heap-Grenze eines Fadens in MB, die als wirksame Speichergrenze gilt (V8: Old Space + 1,5 × Young, dazu Spielraum). */
export const speicherHoechstMb = (/** @type {{ speicherMb: number, jungMb: number }} */ g) => g.speicherMb + 1.5 * g.jungMb + 8;

/** Erlaubte Optionen je Art (Werte boolean, ganze Zahl oder für `gewichte` ein geprüftes Gewichtsobjekt; alles andere: ungültig). */
export const RECHENARTEN = Object.freeze({
  vorschlag: Object.freeze(["freigabe", "bericht", "berichtWunsch", "startwert", "zuege", "aufwand", "maxProPerson", "sollOrientiert", "vorgabenAufwand", "planbefundAufwand", "aggregate", "bloecke", "knopf", "teilplan", "alternativen", "gewichte"]),
  verbessern: Object.freeze(["startwert", "aufwand", "planbefundAufwand", "vorgabenAufwand"]),
  "uebernahme-pruefen": Object.freeze([]),
  "uebernahme-anwenden": Object.freeze([]),
});
const UEBERNAHME_ARTEN = new Set(["uebernahme-pruefen", "uebernahme-anwenden"]);
const UEBERNAHME_EINGABE_KEYS = new Set(["vorschlag", "auswahl", "kontext"]);
const GEWICHT_KEYS = Object.freeze(["besetzung", "sollTreue", "fairness", "wunsch", "stabilitaet", "mehrarbeitScheu"]);

/** Schalter, die die Engine-Importkette des Fadens liest und die der Faden je Auftrag erhält — sonst nichts (keine Geheimnisse; Drift-Prüfung). */
export const UMGEBUNG_ERLAUBT = Object.freeze(["CENTRIC_KETTE_AUS", "CENTRIC_DATENSCHUTZLAUF", "CENTRIC_NOTRUF_JE_STUNDE"]);

export const RECHENWORKER_DATEI = new URL("./planer-rechenworker.mjs", import.meta.url);

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const ZUSTAENDE = Object.freeze({ wartet: "wartet", laeuft: "laeuft", fertig: "fertig", fehler: "fehler", abgebrochen: "abgebrochen" });
const istObjekt = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const textOk = (x) => typeof x === "string" && x.length > 0 && x.length <= 200;
/** W71: Planwirkung ohne Angabe = AUS. */
export const PLANWIRKUNG_AUS = Object.freeze({ an: false, raum: null, betrieb: null, stichtag: null });
/** W71: Form der mitgegebenen Planwirkung { an, raum, betrieb, stichtag } (Daten, kein Schalter); fehlt sie: AUS; falsche Form: null. */
export function planwirkungForm(/** @type {any} */ w) {
  if (w === undefined) return PLANWIRKUNG_AUS;
  if (!istObjekt(w) || typeof w.an !== "boolean") return null;
  const raum = w.raum ?? null, betrieb = w.betrieb ?? null, stichtag = w.stichtag ?? null;
  if (!(raum === null || textOk(raum)) || !(betrieb === null || textOk(betrieb))
    || !(stichtag === null || stichtag === false || (typeof stichtag === "string" && TAG.test(stichtag)))) return null;
  return Object.freeze({ an: w.an, raum, betrieb, stichtag });
}

/**
 * Grenzen aus Rohwerten: je Schlüssel eine ganze Zahl im Bereich, sonst der Vorgabewert. Unbekannte Schlüssel zählen nicht.
 * @param {Record<string, any>} [roh] @returns {typeof RECHENPOOL_VORGABEN}
 */
export function rechenpoolGrenzen(roh = {}) {
  /** @type {Record<string, number>} */
  const g = {};
  for (const [k, v] of Object.entries(RECHENPOOL_VORGABEN)) {
    const w = istObjekt(roh) ? roh[k] : undefined, [min, max] = RECHENPOOL_BEREICH[k];
    g[k] = Number.isInteger(w) && w >= min && w <= max ? w : v;
  }
  if (g.wiederverwendenMs > g.haltenMs) g.wiederverwendenMs = g.haltenMs;
  if (g.ergebnisMb > g.gehaltenMb) g.ergebnisMb = g.gehaltenMb;
  if (g.jeRaum > g.warteschlange) g.jeRaum = g.warteschlange;
  return /** @type {any} */ (Object.freeze(g));
}

/* Referenzwerte des 2048-MiB-Containers (Spiegel von `SPEICHER_BUDGET` in `server/lib/planer-auftrag.mjs`, ohne Zyklusimport). */
const REF_CONTAINER_MB = 2048;
const REF_HAUPTPROZESS_MB = 320;
const REF_ERGEBNISSE_MB = 32;
const REF_FADEN_GRUNDLAST_MB = 48;
const REF_IMPORT_KINDER_MB = 2 * 256;
const REF_RESERVE_MB = 410;

/**
 * Speicherbedarf der unveränderten Modul-Vorgaben `RECHENPOOL_VORGABEN` im 2048-MiB-Container-Referenzbudget (ohne `PRUEF_FADEN`, R4):
 * 320 + 128 + 256 + 32 + 1 × (616 + 48) + 512 + 410 = 2322 MiB (+274 MiB über 2048 MiB).
 */
export const RECHENPOOL_MODUL_VORGABEN_BUDGET_MB = REF_HAUPTPROZESS_MB
  + RECHENPOOL_VORGABEN.warteschlangeMb
  + RECHENPOOL_VORGABEN.gehaltenMb
  + REF_ERGEBNISSE_MB
  + RECHENPOOL_VORGABEN.worker * (speicherHoechstMb(RECHENPOOL_VORGABEN) + REF_FADEN_GRUNDLAST_MB)
  + REF_IMPORT_KINDER_MB
  + REF_RESERVE_MB;

/**
 * Spiegel von `AUFTRAG_ABFRAGE.fristMs` (`src/lib/planer-aktionen.js`): Client-Wartezeit ohne Fortschritt/Positionswechsel (240 s).
 */
export const CLIENT_FRIST_OHNE_FORTSCHRITT_MS = 240_000;

/**
 * Worst-Case-Wartezeit bis zum Start des letzten Platzes einer vollen, hängenden Warteschlange (ms, R5):
 * `floor((warteschlange - 1) / worker) * (laufzeitMs + terminateMs)`.
 * Bei den Betriebswerten (8 Plätze, 2 Fäden, 90 s + 5 s terminate) sind das 3 × 95 s = 285 s > 240 s Client-Frist;
 * im Betrieb mildert der Frist-Reset bei jedem Positionswechsel dies auf höchstens eine Runde (95 s <= 240 s) ab.
 * @param {{ worker: number, warteschlange: number, laufzeitMs: number, terminateMs: number }} g
 */
export const maxWartezeitMs = (g) => {
  const vorlauf = Math.max(0, Math.floor((g.warteschlange - 1) / Math.max(1, g.worker)));
  return vorlauf * (g.laufzeitMs + g.terminateMs);
};

/**
 * Realistisches kumuliertes Faden-Heap-Budget im 2048-MiB-Container (Referenz: `SPEICHER_BUDGET` in
 * `server/lib/planer-auftrag.mjs`): 2048 − 320 (Hauptprozess) − 32 (Warteschlange) − 8 (Gehalten)
 * − 32 (Ergebnisse) − 2 × 256 (Import-Parser) − 410 (20-%-Reserve) = 734 MiB für Planer-Fäden
 * inkl. 2 × 48 MiB Grundlast ⇒ 638 MiB Heap-Obergrenze.
 * Hinweis R1: ein gleichzeitiger `PRUEF_FADEN` (208 MiB inkl. Grundlast) ist darin noch nicht abgezogen
 * (mit ihm sinkt der reale Rest auf 430 MiB < 472 MiB der zwei Standardfäden).
 */
export const RECHENPOOL_FADEN_BUDGET_MAX_MB = 638;

/**
 * Reine Vorprüfung der Rechenpool-Grenzen ohne Änderung von `RECHENPOOL_FREIGABE`
 * oder `RECHENPOOL_VORGABEN` (19.02). Bewertet Bereichsverstöße, Kappungen (inkl. `jeRaum > warteschlange`, R7),
 * das kumulierte Faden-Heap-Budget (Referenz: `RECHENPOOL_FADEN_BUDGET_MAX_MB` = 638 MiB im
 * 2048-MiB-Container ohne gleichzeitigen `PRUEF_FADEN`), die Worst-Case-Wartezeit ohne Fortschritt (R5,
 * nicht blockierender Hinweis) sowie offene Zielsystem-Messung und Betreiberfreigabe.
 * @param {Record<string, any>} [roh]
 * @param {{ messungVorhanden?: boolean, betreiberFreigabe?: boolean, fadenBudgetMaxMb?: number }} [opt]
 */
export function rechenpoolVorpruefung(roh = {}, {
  messungVorhanden = false,
  betreiberFreigabe = false,
  fadenBudgetMaxMb = RECHENPOOL_FADEN_BUDGET_MAX_MB,
} = {}) {
  const g = rechenpoolGrenzen(roh);
  const abgelehnt = [];
  if (istObjekt(roh)) {
    for (const [k, w] of Object.entries(roh)) {
      if (!Object.prototype.hasOwnProperty.call(RECHENPOOL_BEREICH, k)) {
        abgelehnt.push(k);
        continue;
      }
      const [min, max] = RECHENPOOL_BEREICH[k];
      if (!Number.isInteger(w) || w < min || w > max) abgelehnt.push(k);
    }
  }
  const gekappt = [];
  if (istObjekt(roh)) {
    const rawW = Number.isInteger(roh.wiederverwendenMs) ? roh.wiederverwendenMs : RECHENPOOL_VORGABEN.wiederverwendenMs;
    const rawH = Number.isInteger(roh.haltenMs) ? roh.haltenMs : RECHENPOOL_VORGABEN.haltenMs;
    if (rawW > rawH && RECHENPOOL_BEREICH.wiederverwendenMs[0] <= rawW && rawW <= RECHENPOOL_BEREICH.wiederverwendenMs[1]) {
      gekappt.push("wiederverwendenMs");
    }
    const rawE = Number.isInteger(roh.ergebnisMb) ? roh.ergebnisMb : RECHENPOOL_VORGABEN.ergebnisMb;
    const rawG = Number.isInteger(roh.gehaltenMb) ? roh.gehaltenMb : RECHENPOOL_VORGABEN.gehaltenMb;
    if (rawE > rawG && RECHENPOOL_BEREICH.ergebnisMb[0] <= rawE && rawE <= RECHENPOOL_BEREICH.ergebnisMb[1]) {
      gekappt.push("ergebnisMb");
    }
    const rawJ = Number.isInteger(roh.jeRaum) ? roh.jeRaum : RECHENPOOL_VORGABEN.jeRaum;
    if (rawJ > g.warteschlange && RECHENPOOL_BEREICH.jeRaum[0] <= rawJ && rawJ <= RECHENPOOL_BEREICH.jeRaum[1]) {
      gekappt.push("jeRaum");
    }
  }
  const fadenHeapHoechstMb = speicherHoechstMb(g);
  const gesamtFadenHeapMb = g.worker * fadenHeapHoechstMb;
  const budgetMax = Number.isFinite(fadenBudgetMaxMb) && fadenBudgetMaxMb > 0 ? fadenBudgetMaxMb : RECHENPOOL_FADEN_BUDGET_MAX_MB;
  const maxWarteMs = maxWartezeitMs(g);
  const hinweise = [];
  if (maxWarteMs > CLIENT_FRIST_OHNE_FORTSCHRITT_MS) hinweise.push("WARTEZEIT_UEBER_CLIENT_FRIST");
  const fehlend = [];
  if (abgelehnt.length > 0) fehlend.push("GRENZEN_UNGUELTIG");
  if (gesamtFadenHeapMb > budgetMax) fehlend.push("SPEICHER_LIMIT_RISIKO");
  if (messungVorhanden !== true) fehlend.push("MESSUNG_ZIELSYSTEM_OFFEN");
  if (betreiberFreigabe !== true) fehlend.push("BETREIBERFREIGABE_FEHLT");
  return Object.freeze({
    bereit: fehlend.length === 0,
    freigabe: RECHENPOOL_FREIGABE,
    grenzen: g,
    fadenHeapHoechstMb,
    gesamtFadenHeapMb,
    maxWarteMs,
    abgelehnt: Object.freeze(abgelehnt),
    gekappt: Object.freeze(gekappt),
    fehlend: Object.freeze(fehlend),
    hinweise: Object.freeze(hinweise),
  });
}

/**
 * Detaillierter Fail-Closed-Freigabebericht für 19.02 / B-4 anhand des gemessenen
 * IONOS-Nachweises (RECHENPOOL_WPI9_IONOS_NACHWEIS: App #132 400 MA „viele“ 0/1/2 Fäden
 * sowie App #137 400+1000 MA) und der explizit übergebenen Nachweis-/Freigabe-Flags.
 * Vergleicht Speicher artgleich (R4): Einzelfaden-Heap gegen 1-Faden-RSS (App #132: 161.6 MiB),
 * kumulierten Faden-Heap bei >= 2 Fäden gegen Gesamt-RSS (App #137: 401.8 MiB).
 * Bleibt ohne explizit gesetzte Nachweis-/Freigabe-Flags strikt fail-closed;
 * `RECHENPOOL_FREIGABE` steht seit E2 (2026-12-31) auf „freigegeben (E2, 2026-12-31)“.
 * @param {Record<string, any>} [roh]
 * @param {{ szenarioVieleFaden2048m?: boolean, paralleleAnfragelatenz?: boolean, betreiberFreigabe?: boolean, fadenBudgetMaxMb?: number }} [opt]
 */
export function rechenpoolFreigabeBericht(roh = {}, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const vieleOk = o.szenarioVieleFaden2048m === true;
  const latenzOk = o.paralleleAnfragelatenz === true;
  const betreiberOk = o.betreiberFreigabe === true;
  const vorpruefung = rechenpoolVorpruefung(roh, {
    messungVorhanden: vieleOk && latenzOk,
    betreiberFreigabe: betreiberOk,
    fadenBudgetMaxMb: o.fadenBudgetMaxMb,
  });
  const faden1RssMb = RECHENPOOL_WPI9_IONOS_NACHWEIS.paralleleLatenz.faden1RssMb;
  const app132GesamtRssMb = RECHENPOOL_WPI9_IONOS_NACHWEIS.rssSpitzeMb;
  const app137GesamtRssMb = RECHENPOOL_WPI9_IONOS_NACHWEIS.grossmandantApp137.maxRssGesamtMb;
  const speicherVergleich = Object.freeze({
    fadenHeapHoechstMb: vorpruefung.fadenHeapHoechstMb,
    faden1RssMb,
    faden1PufferMb: Number((vorpruefung.fadenHeapHoechstMb - faden1RssMb).toFixed(1)),
    gesamtFadenHeapMb: vorpruefung.gesamtFadenHeapMb,
    app132GesamtRssMb,
    app137GesamtRssMb,
    gesamtApp137PufferMb: Number((vorpruefung.gesamtFadenHeapMb - app137GesamtRssMb).toFixed(1)),
    modulVorgabenBudgetMb: RECHENPOOL_MODUL_VORGABEN_BUDGET_MB,
    modulVorgabenUeberContainerMb: Math.max(0, RECHENPOOL_MODUL_VORGABEN_BUDGET_MB - REF_CONTAINER_MB),
  });
  const restNachweise = [];
  if (vorpruefung.abgelehnt.length > 0) restNachweise.push("GRENZEN_UNGUELTIG");
  if (vorpruefung.fehlend.includes("SPEICHER_LIMIT_RISIKO")) restNachweise.push("SPEICHER_LIMIT_RISIKO");
  if (vorpruefung.grenzen.laufzeitMs <= RECHENPOOL_WPI9_IONOS_NACHWEIS.planerEinstiegMs) {
    restNachweise.push("LAUFZEIT_UNTER_WPI9_MESSWERT");
  }
  if (vorpruefung.fadenHeapHoechstMb <= faden1RssMb) {
    restNachweise.push("FADEN_HEAP_UNTER_WPI9_RSS");
  }
  if (vorpruefung.grenzen.worker >= 2 && vorpruefung.gesamtFadenHeapMb <= app137GesamtRssMb) {
    restNachweise.push("GESAMT_HEAP_UNTER_APP137_RSS");
  }
  if (!vieleOk) restNachweise.push("SZENARIO_VIELE_UND_FADENLIMIT_2048M");
  if (!latenzOk) restNachweise.push("PARALLELE_ANFRAGELATENZ_0_1_2_FAEDEN");
  if (!betreiberOk) restNachweise.push("BETREIBERFREIGABE_ENDWERTE");
  return Object.freeze({
    freigabe: RECHENPOOL_FREIGABE,
    freigabeOffen: !RECHENPOOL_FREIGABE.startsWith("freigegeben"),
    bereitFuerFreigabe: restNachweise.length === 0,
    nachweis: RECHENPOOL_WPI9_IONOS_NACHWEIS,
    vorpruefung,
    speicherVergleich,
    restNachweise: Object.freeze(restNachweise),
  });
}

/**
 * Grobe Größe eines Ergebnisses in Byte (obere Schranke: Zeichen ×2, je Wert/Schlüssel/Objekt fester Aufschlag), ohne Kopie und
 * ohne JSON-Text. Bricht ab, sobald `grenze` überschritten ist (dann Infinity) — die Schätzung selbst kostet höchstens O(Grenze).
 * @param {any} wert @param {number} grenze @returns {number}
 */
export function ergebnisGroesse(wert, grenze) {
  /* B-4 Schritt 2 (Review-Hinweis b): robuste Obergrenze auch für nicht JSON-artige Werte. Jede Länge (Feld, auch dünn besetzt) zählt VOR dem
     Durchlaufen; die Zahl der Knoten ist begrenzt (je Knoten mindestens 8 Byte, also höchstens grenze/8 Knoten); BigInt nach Stellen;
     Map/Set nach Größe vor dem Durchlaufen; gezählt wird nur Eigenes (for…in mit hasOwn, Abbruch mitten im Objekt). */
  let summe = 0, knoten = 0;
  const knotenMax = Math.max(1, Math.floor(grenze / 8));
  const stapel = [wert], gesehen = new Set();
  const zuViel = () => summe > grenze || knoten > knotenMax;
  while (stapel.length) {
    const x = stapel.pop();
    knoten++;
    if (typeof x === "string") summe += 16 + 2 * x.length;
    else if (typeof x === "bigint") summe += 16 + Math.ceil((x < 0n ? -x : x).toString(16).length / 2);
    else if (x === null || typeof x !== "object") summe += 8;
    else if (!gesehen.has(x)) {
      gesehen.add(x);
      summe += 32;
      if (ArrayBuffer.isView(x)) summe += x.byteLength;
      else if (x instanceof ArrayBuffer) summe += x.byteLength;
      else if (x instanceof Map || x instanceof Set) {
        summe += 16 * x.size;
        if (zuViel()) return Infinity;
        if (x instanceof Map) for (const [k, v] of x) { stapel.push(k, v); if (stapel.length > knotenMax) return Infinity; }
        else for (const v of x) { stapel.push(v); if (stapel.length > knotenMax) return Infinity; }
      } else if (Array.isArray(x)) {
        summe += 8 * x.length;   // dünn besetzt zählt die volle Länge
        if (zuViel() || x.length > knotenMax) return Infinity;
        for (let i = 0; i < x.length; i++) stapel.push(x[i]);
      } else {
        for (const k in x) {
          if (!Object.prototype.hasOwnProperty.call(x, k)) continue;
          summe += 16 + 2 * k.length;
          stapel.push(x[k]);
          if (zuViel() || stapel.length > knotenMax) return Infinity;
        }
      }
    }
    if (zuViel()) return Infinity;
  }
  return summe;
}

/** Erlaubte Schalter aus der Umgebung (Momentaufnahme beim Einreihen). */
export function umgebungFuerFaden(env = process.env) {
  /** @type {Record<string, string>} */
  const u = {};
  for (const k of UMGEBUNG_ERLAUBT) if (typeof env[k] === "string") u[k] = env[k];
  return u;
}

/** Stabile Textform (Schlüssel sortiert) für den Fingerprint. */
function stabil(x) {
  if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
  if (istObjekt(x)) return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  return JSON.stringify(x);
}

function tiefEinfrieren(wert) {
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (x === null || typeof x !== "object" || Object.isFrozen(x)) continue;
    Object.freeze(x);
    for (const k of Object.keys(x)) stapel.push(x[k]);
  }
  return wert;
}

/** Optionen prüfen: nur erlaubte Schlüssel, Werte boolean oder ganze Zahl. null = ungültig. */
function optionenPruefen(art, roh, arten) {
  if (roh === undefined) return {};
  if (!istObjekt(roh)) return null;
  const erlaubt = arten[art];
  /** @type {Record<string, any>} */
  const o = {};
  for (const [k, v] of Object.entries(roh)) {
    if (!erlaubt.includes(k)) return null;
    if (k === "gewichte") {
      if (!istObjekt(v)) return null;
      /** @type {Record<string, number>} */
      const gw = {};
      for (const [gk, gv] of Object.entries(v)) {
        if (!GEWICHT_KEYS.includes(gk)) return null;
        if (!Number.isSafeInteger(gv) || gv < (gk === "besetzung" ? 1 : 0) || gv > 100) return null;
        gw[gk] = gv;
      }
      o[k] = gw;
      continue;
    }
    if (typeof v !== "boolean" && !Number.isSafeInteger(v)) return null;
    o[k] = v;
  }
  return o;
}

/** Eingabe für Übernahme-Aufträge: nur Plain-Object mit { vorschlag, auswahl, kontext }; andere Arten erlauben kein `eingabe`. */
function eingabePruefen(art, roh) {
  if (!UEBERNAHME_ARTEN.has(art)) return roh === undefined ? { ok: true, wert: undefined } : { ok: false };
  if (!istObjekt(roh)) return { ok: false };
  for (const k of Object.keys(roh)) if (!UEBERNAHME_EINGABE_KEYS.has(k)) return { ok: false };
  return { ok: true, wert: roh };
}

/** Stabiler Hash über die Übernahme-Eingabe für die Deduplizierung; null = nicht JSON-serialisierbar (Deduplizierung aus). */
function eingabeFingerprint(wert) {
  try { return createHash("sha256").update(stabil(wert)).digest("hex"); } catch { return null; }
}

/**
 * Pool erzeugen.
 * @param {{ grenzen?: Record<string, any>, workerDatei?: URL | string, uhr?: () => number, arten?: Record<string, readonly string[]>,
 *   umgebung?: () => Record<string, string> }} [einst]
 *   `workerDatei`, `arten`, `uhr`, `umgebung` nur für Prüfungen (Testfaden, feste Uhr).
 */
export function rechenpoolErzeugen(einst = {}) {
  const G = rechenpoolGrenzen(einst.grenzen || {});
  const datei = einst.workerDatei || RECHENWORKER_DATEI;
  const uhr = typeof einst.uhr === "function" ? einst.uhr : () => Date.now();
  const arten = einst.arten || RECHENARTEN;
  const umgebung = typeof einst.umgebung === "function" ? einst.umgebung : () => umgebungFuerFaden();

  /** @type {Map<string, any>} alle bekannten Aufträge (aktiv und beendet), Einfügereihenfolge = Anlegen */
  const auftraege = new Map();
  /** @type {any[]} wartende Aufträge in Ankunftsreihenfolge */
  const wartend = [];
  /** @type {Map<string, number>} Mandant → Nummer der letzten Bedienung (Fairness); geleert, sobald nichts mehr aktiv ist */
  const bedient = new Map();
  /** @type {Map<string, number>} Raum → Nummer der letzten Bedienung (erste Fairness-Stufe); geleert wie `bedient` */
  const bedientRaum = new Map();
  /** @type {Map<string, any>} Fingerprint → aktiver Auftrag */
  const aktivNach = new Map();
  /** @type {Map<string, any>} Fingerprint → fertiger Auftrag (wiederverwendbar) */
  const fertigNach = new Map();
  /** @type {Set<any>} Fäden: { worker, auftrag, fehlerCode, weg, releaseBudget } */
  const faeden = new Set();
  /** @type {Set<Promise<any>>} laufende terminate() */
  const beendend = new Set();
  const planerFadenMb = speicherHoechstMb(G) + FADEN_GRUNDLAST_MB;
  let geschlossen = false, bedienNr = 0, startNr = 0;
  const unregisterBudget = fadenBudgetRegistrieren({
    onFrei: () => { if (!geschlossen) verteilen(); },
    evictIdle: () => { for (const f of [...faeden]) if (!f.auftrag && !f.weg) fadenWeg(f); },
  });
  const zaehler = { angenommen: 0, wiederverwendet: 0, abgelehnt: 0, fertig: 0, fehler: 0, zeit: 0, speicher: 0, ausfall: 0, abgebrochen: 0, zuGross: 0,
    faedenGestartet: 0, faedenHoechst: 0, verworfenSpeicher: 0, terminateFrist: 0, abgelehntSpeicher: 0 };
  /** Geschätzte Byte der wartenden Bestandskopien (Summe; laufende sind an den Faden übergeben und zählen nicht). */
  const warteByte = () => wartend.reduce((s, a) => s + (a.bestand ? a.bestandByte : 0), 0);

  const besitzKey = (b) => `${b.raum}\u0000${b.mandantId}\u0000${b.wer}`;
  const mandantKey = (b) => `${b.raum}\u0000${b.mandantId}`;
  const aktive = () => [...auftraege.values()].filter((a) => a.zustand === ZUSTAENDE.wartet || a.zustand === ZUSTAENDE.laeuft);

  /** Beendete Aufträge nach Frist, Höchstzahl und Gesamtgröße der Ergebnisse entfernen (nur bei Aufrufen; kein Zeitgeber). */
  function aufraeumen() {
    const jetzt = uhr();
    for (const [k, a] of fertigNach) if (jetzt - a.endeMs > G.wiederverwendenMs) fertigNach.delete(k);
    const beendet = [...auftraege.values()].filter((a) => a.endeMs !== null);
    for (const a of beendet) if (jetzt - a.endeMs > G.haltenMs) auftraege.delete(a.id);
    const rest = beendet.filter((a) => auftraege.has(a.id));
    for (const a of rest.slice(0, Math.max(0, rest.length - G.gehalten))) auftraege.delete(a.id);
    /* Gesamtgröße: älteste zuerst verwerfen (Einfügereihenfolge = Anlegen), bis die Summe passt. */
    const grenze = G.gehaltenMb * 1048576;
    let summe = 0;
    for (const a of auftraege.values()) if (a.endeMs !== null) summe += a.groesse;
    for (const a of [...auftraege.values()]) {
      if (summe <= grenze) break;
      if (a.endeMs === null || !a.groesse) continue;
      auftraege.delete(a.id); summe -= a.groesse; zaehler.verworfenSpeicher++;
    }
    for (const [k, a] of fertigNach) if (!auftraege.has(a.id)) fertigNach.delete(k);
  }

  /** Index des Eintrags mit dem kleinsten Rang (nie bedient = -1) unter `schluessel`; bei Gleichstand der frühere. */
  function aeltester(liste, schluessel, nr) {
    let best = -1, bestRang = Infinity;
    for (let i = 0; i < liste.length; i++) {
      const rang = nr.has(schluessel(liste[i])) ? nr.get(schluessel(liste[i])) : -1;
      if (rang < bestRang) { best = i; bestRang = rang; }
    }
    return best;
  }

  /** Nächster wartender Auftrag: interaktive vor autonomen Hintergrund-Aufträgen, dann Raum/Betrieb mit ältester Bedienung, dann Ankunft. */
  function naechsterIndex(liste, nrRaum, nr) {
    if (!liste.length) return -1;
    const hatInteraktiv = liste.some((a) => a.prioritaet !== "auto");
    const berechtigt = [];
    for (let i = 0; i < liste.length; i++) if (!hatInteraktiv || liste[i].prioritaet !== "auto") berechtigt.push(i);
    const raum = liste[berechtigt[aeltester(berechtigt.map((i) => liste[i]), (a) => a.raumKey, nrRaum)]].raumKey;
    const imRaum = berechtigt.filter((i) => liste[i].raumKey === raum);
    return imRaum[aeltester(imRaum.map((i) => liste[i]), (a) => a.mandantKey, nr)];
  }

  /** Position (1 = als Nächstes) eines wartenden Auftrags nach derselben Regel. */
  function position(auftrag) {
    const liste = [...wartend], nrRaum = new Map(bedientRaum), nr = new Map(bedient);
    let n = 0, p = bedienNr;
    while (liste.length) {
      const i = naechsterIndex(liste, nrRaum, nr);
      const a = liste.splice(i, 1)[0];
      n++;
      if (a === auftrag) return n;
      nrRaum.set(a.raumKey, p); nr.set(a.mandantKey, p++);
    }
    return null;
  }

  /** Abbild für den Besitzer. */
  function abbild(a) {
    return {
      auftragId: a.id, art: a.art, ym: a.ym, zustand: a.zustand, code: a.code, basis: a.basis,
      position: a.zustand === ZUSTAENDE.wartet ? position(a) : null, startNr: a.startNr,
      fortschritt: a.fortschritt, ergebnis: a.zustand === ZUSTAENDE.fertig ? a.ergebnis : null,
    };
  }

  /** Auftrag beenden (genau einmal): Zustand, Zähler, Zeitgeber, wartende Abrufe. */
  function beenden(a, zustand, code, ergebnis, groesse = 0) {
    if (a.endeMs !== null) return;
    a.zustand = zustand; a.code = code; a.ergebnis = ergebnis === undefined ? null : ergebnis; a.endeMs = uhr(); a.groesse = a.ergebnis === null ? 0 : groesse;
    if (a.zeitgeber) { clearTimeout(a.zeitgeber); a.zeitgeber = null; }
    a.bestand = null;
    a.eingabe = null;
    const i = wartend.indexOf(a);
    if (i >= 0) wartend.splice(i, 1);
    if (aktivNach.get(a.schluessel) === a) aktivNach.delete(a.schluessel);
    if (zustand === ZUSTAENDE.fertig) { fertigNach.set(a.schluessel, a); zaehler.fertig++; }
    else if (zustand === ZUSTAENDE.abgebrochen) zaehler.abgebrochen++;
    else {
      zaehler.fehler++;
      if (code === C.zeit) zaehler.zeit++; else if (code === C.speicher || code === C.speicherUnwirksam) zaehler.speicher++; else if (code === C.ausfall) zaehler.ausfall++;
      else if (code === C.zuGross) zaehler.zuGross++;
    }
    if (!aktive().length) { bedient.clear(); bedientRaum.clear(); }
    const w = a.wartende; a.wartende = [];
    const bild = abbild(a);
    for (const f of w) f(bild);
    if (zustand === ZUSTAENDE.fertig) aufraeumen();   // Gesamtgröße der gehaltenen Ergebnisse sofort einhalten
  }

  /** Reservierten Speicherbudget-Platz eines Fadens genau einmal freigeben. */
  function budgetFreiVon(f) {
    if (!f.releaseBudget) return;
    const r = f.releaseBudget;
    f.releaseBudget = null;
    r();
  }

  /** Faden aus dem Pool nehmen und beenden (Zeitüberschreitung, Abbruch, Ausfall, Schließen). Er zählt gegen `worker`, bis terminate() fertig ist. */
  function fadenWeg(f) {
    if (f.weg) return;
    f.weg = true;
    faeden.delete(f);
    /* Review-Hinweis a (Schritt 2): terminate() mit harter Frist. Endet es nicht rechtzeitig (Faden hängt in nativem Code), wird der Platz
       trotzdem frei (Zähler `terminateFrist`) — sonst blockierte ein hängender Faden den Pool für immer. */
    let zeit = null, frei = false;
    const freigeben = () => { if (frei) return; frei = true; if (zeit) clearTimeout(zeit); beendend.delete(p); budgetFreiVon(f); verteilen(); };
    const p = Promise.race([f.worker.terminate().catch(() => {}),
      new Promise((res) => { zeit = setTimeout(() => { zaehler.terminateFrist++; res(undefined); }, G.terminateMs); zeit.unref(); })]).finally(freigeben);
    beendend.add(p);
  }

  /** @param {(() => void) | null} releaseBudget */
  function fadenStarten(releaseBudget) {
    const f = { worker: /** @type {any} */ (null), auftrag: /** @type {any} */ (null), fehlerCode: /** @type {string | null} */ (null), weg: false, releaseBudget };
    f.worker = new Worker(datei, {
      workerData: { marke: RECHENWORKER_MARKE }, env: {}, execArgv: [], argv: [],
      resourceLimits: { maxOldGenerationSizeMb: G.speicherMb, maxYoungGenerationSizeMb: G.jungMb },
    });
    zaehler.faedenGestartet++;
    zaehler.faedenHoechst = Math.max(zaehler.faedenHoechst, faeden.size + 1 + beendend.size);
    f.worker.unref();
    f.worker.on("message", (n) => nachricht(f, n));
    f.worker.on("error", (e) => { f.fehlerCode = e && /** @type {any} */ (e).code === "ERR_WORKER_OUT_OF_MEMORY" ? C.speicher : C.ausfall; });
    f.worker.on("messageerror", () => { f.fehlerCode = C.ausfall; const a = f.auftrag; f.auftrag = null; if (a) beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); verteilen(); });
    f.worker.on("exit", () => {
      const a = f.auftrag; f.auftrag = null;
      f.weg = true; faeden.delete(f);
      if (a) beenden(a, ZUSTAENDE.fehler, f.fehlerCode || C.ausfall);
      budgetFreiVon(f);
      verteilen();
    });
    faeden.add(f);
    return f;
  }

  function nachricht(f, n) {
    const a = f.auftrag;
    if (!a || f.weg) return;
    if (!istObjekt(n) || n.id !== a.id) { f.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); verteilen(); return; }
    if (n.typ === "fortschritt") {
      const erledigt = Number(n.erledigt), gesamt = Number(n.gesamt);
      if (typeof n.phase === "string" && n.phase.length <= 40 && Number.isFinite(erledigt) && Number.isFinite(gesamt) && gesamt > 0 && erledigt >= 0)
        a.fortschritt = Object.freeze({ phase: n.phase, erledigt: Math.min(erledigt, gesamt), gesamt });
      return;
    }
    f.auftrag = null;
    f.worker.unref();
    if (n.typ === "fertig") {
      const groesse = istObjekt(n.ergebnis) ? ergebnisGroesse(n.ergebnis, G.ergebnisMb * 1048576) : Infinity;
      if (groesse === Infinity) beenden(a, ZUSTAENDE.fehler, istObjekt(n.ergebnis) ? C.zuGross : C.rechenfehler);   // kein Teilergebnis
      else beenden(a, ZUSTAENDE.fertig, null, tiefEinfrieren(n.ergebnis), groesse);
    }
    else if (n.typ === "fehler") beenden(a, ZUSTAENDE.fehler, FADEN_CODES.has(n.code) ? n.code : C.rechenfehler);
    else { beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); }
    verteilen();
  }

  /** Freie Fäden mit wartenden Aufträgen belegen (fair). */
  function verteilen() {
    while (!geschlossen && wartend.length) {
      let f = [...faeden].find((x) => !x.auftrag && !x.weg);
      if (!f && faeden.size + beendend.size >= G.worker) return;   // sterbende Fäden zählen mit (harte Obergrenze)
      let releaseBudget = null;
      if (!f) {
        releaseBudget = fadenSlotNehmen("planer", planerFadenMb);
        if (!releaseBudget) return;   // gemeinsames Budget voll; Auftrag bleibt in wartend, onFrei ruft verteilen()
      }
      const i = naechsterIndex(wartend, bedientRaum, bedient);
      const a = wartend.splice(i, 1)[0];
      bedientRaum.set(a.raumKey, bedienNr); bedient.set(a.mandantKey, bedienNr++);
      try { if (!f) f = fadenStarten(releaseBudget); } catch { beenden(a, ZUSTAENDE.fehler, C.ausfall); releaseBudget?.(); continue; }
      a.zustand = ZUSTAENDE.laeuft; a.startNr = ++startNr;
      f.auftrag = a; f.fehlerCode = null;
      f.worker.ref();
      const fz = f;
      a.zeitgeber = setTimeout(() => { if (fz.auftrag === a) { fz.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.zeit); fadenWeg(fz); verteilen(); } }, G.laufzeitMs);
      a.zeitgeber.unref();
      try {
        f.worker.postMessage({ typ: "rechnen", id: a.id, art: a.art, bestand: a.bestand, ym: a.ym, heute: a.heute, optionen: a.optionen,
          ...(a.eingabe !== undefined ? { eingabe: a.eingabe } : {}), umgebung: a.umgebung, wirkung: a.wirkung,
          speicherHoechstMb: speicherHoechstMb(G) });
      } catch {
        f.auftrag = null; beenden(a, ZUSTAENDE.fehler, C.ausfall); fadenWeg(f); continue;
      }
      a.bestand = null;
      a.eingabe = null;
    }
  }

  const holen = (id, besitz) => {
    if (typeof id !== "string" || !istObjekt(besitz)) return null;
    const a = auftraege.get(id);
    return a && a.besitzKey === besitzKey(besitz) ? a : null;
  };

  return Object.freeze({
    grenzen: G,
    /**
     * Auftrag einreihen. Rechte prüft der Aufrufer vorher. Der Bestand wird sofort kopiert (spätere Änderungen wirken nicht).
     * @param {{ art: string, besitz: { raum: string, mandantId: string, wer: string }, bestand: any, ym: string, heute: string, optionen?: Record<string, any>,
     *   eingabe?: { vorschlag?: any, auswahl?: any, kontext?: any }, wirkung?: any, prioritaet?: string }} e  wirkung: W71, Planwirkung als Daten (planwirkungForm); fehlt sie: AUS
     * @returns {{ ok: true, auftragId: string, basis: string, wiederverwendet: null | "laufend" | "fertig" } | { ok: false, code: string, grund?: string }}
     */
    einreihen(e) {
      if (geschlossen) return { ok: false, code: C.geschlossen };
      const b = istObjekt(e) ? e.besitz : null;
      if (!istObjekt(e) || !Object.prototype.hasOwnProperty.call(arten, e.art) || !istObjekt(b) || !textOk(b.raum) || !textOk(b.mandantId) || !textOk(b.wer)
        || typeof e.ym !== "string" || !MONAT.test(e.ym) || typeof e.heute !== "string" || !TAG.test(e.heute) || !istObjekt(e.bestand))
        return { ok: false, code: C.ungueltig };
      const optionen = optionenPruefen(e.art, e.optionen, arten);
      if (!optionen) return { ok: false, code: C.ungueltig, grund: "optionen" };
      const eingabeCheck = eingabePruefen(e.art, e.eingabe);
      if (!eingabeCheck.ok) return { ok: false, code: C.ungueltig, grund: "eingabe" };
      const wirkung = planwirkungForm(e.wirkung);
      if (!wirkung) return { ok: false, code: C.ungueltig, grund: "wirkung" };
      aufraeumen();
      /* C1: Größe der Kopie VOR dem Kopieren schätzen (obere Schranke, höchstens O(Grenze)). Ein einzelner Bestand über der ganzen
         Bytegrenze wird sofort vor structuredClone/vorschlagBasis abgewiesen (DoS-/Speicherschutz); kumulatives Überlaufen erst nach
         Wiederverwendung laufender gleicher Aufträge. */
      const bestandGrenze = G.warteschlangeMb * 1048576;
      const rohBestandByte = ergebnisGroesse(e.bestand, bestandGrenze);
      const eingabeByte = eingabeCheck.wert !== undefined ? ergebnisGroesse(eingabeCheck.wert, bestandGrenze) : 0;
      if (rohBestandByte === Infinity || eingabeByte === Infinity || rohBestandByte + eingabeByte > bestandGrenze) {
        zaehler.abgelehnt++; zaehler.abgelehntSpeicher++; return { ok: false, code: C.ausgelastet, grund: "speicher" };
      }
      const bestandByte = rohBestandByte + eingabeByte;
      let kopie;
      try { kopie = structuredClone(e.bestand); } catch { return { ok: false, code: C.ungueltig, grund: "bestand" }; }
      let eingabeKopie;
      if (eingabeCheck.wert !== undefined) {
        try { eingabeKopie = structuredClone(eingabeCheck.wert); } catch { return { ok: false, code: C.ungueltig, grund: "eingabe" }; }
      }
      const basis = vorschlagBasis(kopie, e.ym);
      if (!basis) return { ok: false, code: C.ungueltig, grund: "basis" };
      const besitz = Object.freeze({ raum: b.raum, mandantId: b.mandantId, wer: b.wer });
      const u = umgebung();
      const eFp = eingabeKopie !== undefined ? eingabeFingerprint(eingabeKopie) : undefined;
      const fp = eFp === null
        ? randomBytes(16).toString("hex")
        : createHash("sha256").update(stabil({ art: e.art, ym: e.ym, heute: e.heute, basis, optionen, ...(eFp !== undefined ? { eingabe: eFp } : {}), umgebung: u, wirkung })).digest("hex");
      const schluessel = `${besitzKey(besitz)}\u0000${fp}`;
      const laufend = aktivNach.get(schluessel);
      if (laufend) { zaehler.wiederverwendet++; return { ok: true, auftragId: laufend.id, basis, wiederverwendet: "laufend" }; }
      const fertig = fertigNach.get(schluessel);
      /* wiederverwendenMs 0 = nie (auch nicht in derselben Millisekunde, etwa mit fester Uhr). */
      if (fertig && G.wiederverwendenMs > 0 && uhr() - fertig.endeMs <= G.wiederverwendenMs) { zaehler.wiederverwendet++; return { ok: true, auftragId: fertig.id, basis, wiederverwendet: "fertig" }; }
      const akt = aktive();
      const rk = besitz.raum, mk = mandantKey(besitz), bk = besitzKey(besitz);
      const grund = akt.length >= G.warteschlange ? "gesamt" : akt.filter((a) => a.raumKey === rk).length >= G.jeRaum ? "raum"
        : akt.filter((a) => a.mandantKey === mk).length >= G.jeMandant ? "mandant"
          : akt.filter((a) => a.besitzKey === bk).length >= G.jeBesitzer ? "besitzer"
            : warteByte() + bestandByte > G.warteschlangeMb * 1048576 ? "speicher" : null;
      if (grund) { zaehler.abgelehnt++; if (grund === "speicher") zaehler.abgelehntSpeicher++; return { ok: false, code: C.ausgelastet, grund }; }
      const prioritaet = e.prioritaet === "auto" ? "auto" : "interaktiv";
      const a = {
        id: `pa-${randomBytes(16).toString("hex")}`, art: e.art, besitzKey: bk, mandantKey: mk, raumKey: rk, schluessel, ym: e.ym, heute: e.heute, optionen, eingabe: eingabeKopie, umgebung: u, wirkung, prioritaet,
        basis, bestand: kopie, bestandByte, zustand: ZUSTAENDE.wartet, code: null, ergebnis: null, groesse: 0, fortschritt: null, startNr: null, endeMs: null, zeitgeber: null,
        /** @type {((x: any) => void)[]} */ wartende: [],
      };
      auftraege.set(a.id, a);
      aktivNach.set(schluessel, a);
      wartend.push(a);
      zaehler.angenommen++;
      verteilen();
      return { ok: true, auftragId: a.id, basis, wiederverwendet: null };
    },
    /** Stand eines Auftrags (nur für denselben Besitz), sonst null. */
    auftrag(id, besitz) { aufraeumen(); const a = holen(id, besitz); return a ? abbild(a) : null; },
    /** Wartet auf das Ende (löst immer auf, nie Ablehnung); fremd oder unbekannt: null. */
    warten(id, besitz) {
      const a = holen(id, besitz);
      if (!a) return Promise.resolve(null);
      if (a.endeMs !== null) return Promise.resolve(abbild(a));
      return new Promise((res) => { a.wartende.push(res); });
    },
    /** Abbruch durch den Besitzer: wartend ⇒ entfernt, laufend ⇒ Faden beendet und ersetzt. */
    abbrechen(id, besitz) {
      const a = holen(id, besitz);
      if (!a) return { ok: false, code: C.unbekannt };
      if (a.endeMs !== null) return { ok: false, code: C.beendet, zustand: a.zustand };
      const f = [...faeden].find((x) => x.auftrag === a);
      if (f) f.auftrag = null;
      beenden(a, ZUSTAENDE.abgebrochen, C.abgebrochen);
      if (f) fadenWeg(f);
      verteilen();
      return { ok: true, zustand: ZUSTAENDE.abgebrochen };
    },
    /** Zustand des Pools (keine Kennungen, keine Personen): Warteschlange, Laufende, Fäden, Zähler, Grenzen. Über ALLE Betriebe — nie an Betriebe
        oder Beschäftigte ausliefern (Review-Hinweis d); kein Weg in server/funktionen liest ihn (geprüft in intelligence-planer-auftrag.test.js). */
    status() {
      aufraeumen();
      const akt = aktive();
      return {
        geschlossen, freigabe: RECHENPOOL_FREIGABE, grenzen: G,
        warteschlange: wartend.length, warteschlangeByte: warteByte(), laufend: akt.filter((a) => a.zustand === ZUSTAENDE.laeuft).length,
        mandantenAktiv: new Set(akt.map((a) => a.mandantKey)).size,
        faeden: { gesamt: faeden.size, belegt: [...faeden].filter((f) => f.auftrag).length }, faedenBeendend: beendend.size,
        gehalten: [...auftraege.values()].filter((a) => a.endeMs !== null).length,
        gehaltenByte: [...auftraege.values()].reduce((s, a) => s + (a.endeMs !== null ? a.groesse : 0), 0),
        zaehler: { ...zaehler },
      };
    },
    /** Herunterfahren: alle wartenden und laufenden Aufträge mit `planer-geschlossen` beenden, alle Fäden beenden. Mehrfach aufrufbar. */
    async schliessen() {
      geschlossen = true;
      unregisterBudget();
      for (const a of aktive()) beenden(a, ZUSTAENDE.fehler, C.geschlossen);
      for (const f of [...faeden]) { f.auftrag = null; fadenWeg(f); }
      await Promise.all([...beendend]);
    },
  });
}
