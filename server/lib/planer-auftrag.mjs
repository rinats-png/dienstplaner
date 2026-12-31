/* ==========================================================================
   PLANER-AUFTRÄGE (B-4 Schritt 2, Betreiberentscheidung 2026-11-29): der Planer rechnet nie im Anfragefaden.

   POST /api/planer-vorschlag und /api/planer-verbessern prüfen wie bisher (Rolle → Bremse → Freigabe → Rumpf → Betrieb → Abschluss →
   Sichtbarkeitssperre → Grenzen) und reihen erst dann einen Auftrag in den Rechenpool ein (planer-rechenpool.mjs, worker_threads):
   Antwort 202 { auftragId }. Den Stand liefert GET /api/planer-auftrag/<id>, abgebrochen wird mit POST /api/planer-auftrag/<id>/abbrechen.
   Zustände nach außen: wartet | laeuft | fertig | abgebrochen | fehlgeschlagen | veraltet.

   - Nach dem Rechnen baut der Aufrufer (planer-aktion.mjs, planer-verbessern-aktion.mjs) im Hauptfaden auf FRISCH gelesenem Stand den
     bisherigen Datensatz (Vorschlag bzw. Änderungsliste, gehalten wie bisher): weicht vorschlagBasis vom Stand beim Einreihen ab ⇒ `veraltet`
     (nichts gehalten, neu starten). Übernahme, Rücknahme und Liste bleiben synchron und prüfen weiter selbst.
   - Besitz: Raum, Betrieb und Person der Sitzung (ohne Person: die Rolle — wie die gehaltenen Vorschläge seit WP-I7). Fremd oder unbekannt:
     404 `auftrag-unbekannt` (kein Existenzorakel). Der Zustand des Pools (status()) geht an keinen Betrieb.
   - Der Faden erhält nur eine Projektion des EIGENEN Betriebs (projektionFuerFaden): Positivliste der Felder, die die Rechenkette liest,
     Personen nur mit der Positivliste PLANER_PERSONENFELDER (nie Bank-, Steuer-, Lohn-, Notiz- oder Kontaktangaben, Personalnummer),
     das eingefrorene Ist ohne `nm` (Personalnummer/Name) und `la` (IST_EINGEFROREN_OHNE), ohne Stempelereignisse und Lohnarten,
     Einstellungen ohne Modulprotokoll, Monatsabschluss, Ist-Erfassung, Abwesenheiten, Unterschreitungen, Einsprüche und Freigaben nur
     mit den gelesenen Schlüsseln (FADEN_FORMEN, Review B-3) — nie andere Betriebe, Nachrichten, Kontakt- oder Protokolldaten.
   - Alles liegt nur im Arbeitsspeicher dieses Prozesses (wie die Vorschläge). Ein Neustart verwirft Warteschlange, laufende und fertige
     Aufträge: der Abruf meldet dann `auftrag-unbekannt`, die Oberfläche bietet „neu starten“ an. Nichts wird über den Neustart gehalten.
   Grenzen freigegeben per Betreiberentscheidung E2 am 2026-12-31 (Messung auf Zielhardware, App #132/#137/#147).
   ========================================================================== */
import { rechenpoolErzeugen, rechenpoolGrenzen, speicherHoechstMb, ergebnisGroesse, RECHENPOOL_VORGABEN, RECHENPOOL_BEREICH, RECHENPOOL_CODES } from "./planer-rechenpool.mjs";
import { personenFuerPlaner, abwesenheitenFuerPlaner, einstellungenFuerPlaner, schichtmodellFeldFuerPlaner, rotationenFuerPlaner, einsatzbereicheFuerPlaner,
  vorschlagBasis, uebernahmePruefen, uebernahmeAnwenden } from "./engine/planer-uebernahme.mjs";
import { ANGEHEFTET_FELD } from "./engine/anheften.mjs";
import { TAGESWUNSCH_ARTEN } from "./engine/wunsch.mjs";
import { ABSCHLUSS_FELD } from "./monatsabschluss.mjs";
import { IST_EINGEFROREN } from "./isteinfrieren.mjs";
import { bestandLesenStreng } from "./bestand.mjs";
import { raumGroesse } from "./lesegrenze.mjs";
import { eigenerMandant } from "./rechte.mjs";
import { planerLageAnmelden } from "./gesund.mjs";
import { schichtmodellWirkungWirksam } from "./schalter.mjs";
import { wirkungsbeginnServer, wirkungsRaum } from "./schichtmodell-sperre.mjs";
import { BETRIEBSMITTEL_OHNE, ANLAGE_GRUNDLAGE_KENNUNG, betriebsmittelFuerPlaner } from "./planer-modulfelder.mjs";

/** Standardwerte im Betrieb (freigegeben per E2 am 2026-12-31). Sie passen mit zwei Fäden in das Containerlimit 2048m (SPEICHER_BUDGET, Betreiberentscheidung 2026-11-30).
    Laufzeit: gemessen 31,5 s (Median, Maximum 35,4 s) bei 160 Personen und 28–40 s ab 250 Personen, wenn das Aufwandsbudget endet
    (docs/acc45/MESSUNG-LAST-PLANER.md, Entwicklungslaptop) ⇒ 90 s mit Spielraum für Fadenstart und Bericht. Keine Wiederverwendung fertiger
    Ergebnisse (der daraus gehaltene Vorschlag kann inzwischen übernommen oder verdrängt sein); laufende gleiche Aufträge werden geteilt.
    Warteschlange 8 (wartend + laufend) bei zwei Fäden: schlimmstenfalls 3 Läufe hintereinander je Faden ≈ 4,5 min, üblich ≈ 2 min bis zum Start des
    letzten — mehr Plätze verlängern nur das Warten (C2). Zwei Fäden, weil der Container 4 vCPU hat (compose.yml): zwei Kerne für Fäden, zwei für
    Hauptprozess und Import. Heap 192 + Jung 24 je Faden: gemessen reichten 128/16 für 160 und 250 Personen (19,6 s / 37,7 s) ohne Speicherabbruch;
    die Hälfte mehr ist Spielraum für größere Betriebe, ohne eine Funktion zu begrenzen. Die Kapazität wird nach dem Deployment unter synthetischer
    Last gemessen. Rohergebnisse hält der Pool nur bis zum Abschluss (gehaltenMb = ergebnisMb = 8). */
export const PLANER_POOL_STANDARD = Object.freeze({
  ...RECHENPOOL_VORGABEN,
  worker: 2, warteschlange: 8, warteschlangeMb: 32, laufzeitMs: 90000, speicherMb: 192, jungMb: 24, wiederverwendenMs: 0, haltenMs: 5 * 60 * 1000, gehalten: 100,
  ergebnisMb: 8, gehaltenMb: 8,
});
/** Umgebungsvariablen (Klasse „konfiguration“, docs/acc45/RELEASE-SCHALTER.json). Ganze Zahl im Bereich RECHENPOOL_BEREICH bzw.
    AUFTRAG_BEREICH, sonst Standard. `ergebnisseMb` gilt dem Auftragsspeicher (unten), alle übrigen dem Pool. */
export const PLANER_POOL_UMGEBUNG = Object.freeze({
  worker: "CENTRIC_PLANER_FAEDEN", warteschlange: "CENTRIC_PLANER_WARTESCHLANGE", jeRaum: "CENTRIC_PLANER_JE_RAUM", jeMandant: "CENTRIC_PLANER_JE_BETRIEB",
  jeBesitzer: "CENTRIC_PLANER_JE_PERSON", laufzeitMs: "CENTRIC_PLANER_LAUFZEIT_MS", speicherMb: "CENTRIC_PLANER_HEAP_MB", jungMb: "CENTRIC_PLANER_JUNG_MB",
  warteschlangeMb: "CENTRIC_PLANER_WARTESCHLANGE_MB", ergebnisseMb: "CENTRIC_PLANER_ERGEBNISSE_MB",
});
/** Speicherbudget des Containers (deploy/compose.yml `memory: 2048m`, Prüfung auf Gleichstand; Betreiberentscheidung 2026-11-30: Host 6 vCPU,
    7,7 GiB RAM, Container 2 GiB ohne Swap): Hauptprozess-Reserve + Bytegrenzen der Warteschlange (wartende Bestandskopien), der Rohergebnisse
    im Pool und der gehaltenen Ergebnis-Datensätze (C1: nicht im Posten der Reserve versteckt) + je Faden die wirksame Heap-Grenze
    (speicherHoechstMb) und eine Grundlast (Modulcode, Puffer außerhalb des Heaps) + Import-Parser-Kindprozesse (höchstens
    PARSER_GLEICHZEITIG_MAX = 2 gleichzeitig, je Heap KIND_HEAP_MB = 256 — server/lib/import/parser.mjs, parser-prozess.mjs; das Adressraumlimit
    1,5 GB je Kind ist virtueller Adressraum, nicht RSS) + Reserve von mindestens 20 % des Containers für Caches, Puffer außerhalb des Heaps,
    Node-Grundlast und Lastspitzen.
    Standard ohne gleichzeitige Schichtprüfung: 320 + 32 + 8 + 32 + 2 × (192 + 36 + 8 + 48) + 2 × 256 + 410 = 1882 MB ≤ 2048 (Reserve 410 MB = 20 %
    ausdrücklich, dazu 166 MB nicht verplant).
    R1 (Schichtprüfungs-Faden): `PRUEF_FADEN` (server/lib/import/schichtpruefung-faden.mjs: gleichzeitig 1, 128/16 MB ⇒ Heap 160 MiB + 48 MiB
    Grundlast = 208 MiB) ergibt bei voller Gleichzeitigkeit 1882 + 208 = 2090 MiB > 2048 MiB (+42 MiB Spitzen-Defizit; reale Restreserve ohne
    ausgewiesene Reservebuchung: 2048 − 1680 = 368 MiB = 17,97 %).
    Passt eine Einstellung in der Grundrechnung nicht ⇒ Fäden, Heap und Bytegrenzen auf den Standard (fail safe, `angepasst`). Gemessen: Prozess
    rund 68 MB Basis, Spitze ≤ 278 MB RSS beim Rechnen im Hauptfaden (⇒ Hauptprozess 320). */
const FADEN_GRUNDLAST_MB = 48;
/** Spiegel von `PRUEF_FADEN` (server/lib/import/schichtpruefung-faden.mjs: gleichzeitig 1, 128/16 MB ⇒ Heap 160 MiB + 48 MiB Grundlast = 208 MiB;
    Drift-Wächter in pruefungen/intelligence-planer-auftrag.test.js, ohne server/lib/import/* in den Startpfad von planer-auftrag.mjs zu ziehen). */
const PRUEF_FAEDEN = 1;
const PRUEF_FADEN_MB = speicherHoechstMb({ speicherMb: 128, jungMb: 16 }) + FADEN_GRUNDLAST_MB;
export const SPEICHER_BUDGET = Object.freeze({
  containerMb: 2048,
  hauptprozessMb: 320,
  fadenGrundlastMb: FADEN_GRUNDLAST_MB,
  importKinder: 2,
  importKindMb: 256,
  pruefFaeden: PRUEF_FAEDEN,
  pruefFadenMb: PRUEF_FADEN_MB,
  reserveMb: 410,
});
/** Grenzen des Auftragsspeichers (Hülle und Ergebnis-Datensatz; das Rohergebnis hält der Pool). Endzustände bleiben haltenMs abrufbar, nach dem
    ersten Abruf im Endzustand noch nachAbrufMs (eine Wiederholung des Clients bekommt dasselbe Ergebnis), höchstens ergebnisseMb geschätzte
    Größe aller Datensätze zusammen (erst abgeholte, dann älteste beendete verworfen ⇒ `auftrag-unbekannt`, die Oberfläche bietet „neu starten“). */
export const AUFTRAG_HOECHST = Object.freeze({ gesamt: 500, haltenMs: 5 * 60 * 1000, nachAbrufMs: 60 * 1000, ergebnisseMb: 32 });
export const AUFTRAG_BEREICH = Object.freeze({ ergebnisseMb: [1, 1024] });

/** Speicherbedarf (MB) einer Konfiguration nach SPEICHER_BUDGET (g: Grenzen des Pools, dazu ergebnisseMb des Auftragsspeichers).
    Ohne `mitPruefFaden` bleibt die Planer-+Import-Grundrechnung (1882 MiB ≤ 2048 MiB); mit `{ mitPruefFaden: true }` wird der gleichzeitige
    Schichtprüfungs-Faden (`PRUEF_FADEN`, 1 × 208 MiB) ehrlich mitgezählt (2090 MiB > 2048 MiB). */
export const speicherBedarfMb = (
  /** @type {any} */ g,
  ergebnisseMb = g.ergebnisseMb ?? AUFTRAG_HOECHST.ergebnisseMb,
  { mitPruefFaden = false } = {},
) => SPEICHER_BUDGET.hauptprozessMb
  + g.warteschlangeMb + g.gehaltenMb + ergebnisseMb + g.worker * (speicherHoechstMb(g) + SPEICHER_BUDGET.fadenGrundlastMb)
  + SPEICHER_BUDGET.importKinder * SPEICHER_BUDGET.importKindMb
  + (mitPruefFaden ? SPEICHER_BUDGET.pruefFaeden * SPEICHER_BUDGET.pruefFadenMb : 0)
  + SPEICHER_BUDGET.reserveMb;

/**
 * Konfiguration des Pools aus der Umgebung. Wirft nie.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ grenzen: any, ergebnisseMb: number, ungueltig: string[], angepasst: boolean, bedarfMb: number, bedarfMitPruefFadenMb: number, pruefFadenDefizitMb: number }}
 */
export function planerPoolKonfiguration(env = process.env) {
  /** @type {Record<string, number>} */
  const g = { ...PLANER_POOL_STANDARD, ergebnisseMb: AUFTRAG_HOECHST.ergebnisseMb };
  const ungueltig = [];
  for (const [k, name] of Object.entries(PLANER_POOL_UMGEBUNG)) {
    const roh = env && typeof env[name] === "string" ? String(env[name]).trim() : "";
    if (!roh) continue;
    const n = /^\d{1,9}$/.test(roh) ? Number(roh) : NaN;
    const [min, max] = RECHENPOOL_BEREICH[k] || AUFTRAG_BEREICH[k];
    if (Number.isInteger(n) && n >= min && n <= max) g[k] = n; else ungueltig.push(name);
  }
  let angepasst = false;
  if (speicherBedarfMb(g) > SPEICHER_BUDGET.containerMb) {
    g.worker = PLANER_POOL_STANDARD.worker; g.speicherMb = PLANER_POOL_STANDARD.speicherMb; g.jungMb = PLANER_POOL_STANDARD.jungMb;
    g.warteschlangeMb = PLANER_POOL_STANDARD.warteschlangeMb; g.ergebnisseMb = AUFTRAG_HOECHST.ergebnisseMb; angepasst = true;
  }
  const grenzen = rechenpoolGrenzen(g);
  const bedarfMb = speicherBedarfMb(grenzen, g.ergebnisseMb);
  const bedarfMitPruefFadenMb = speicherBedarfMb(grenzen, g.ergebnisseMb, { mitPruefFaden: true });
  const pruefFadenDefizitMb = Math.max(0, bedarfMitPruefFadenMb - SPEICHER_BUDGET.containerMb);
  return { grenzen, ergebnisseMb: g.ergebnisseMb, ungueltig, angepasst, bedarfMb, bedarfMitPruefFadenMb, pruefFadenDefizitMb };
}

/* ------------------------------ Projektion für den Faden (Review-Hinweis f) ------------------------------ */
/** Felder des Betriebs, die die Rechenkette des Fadens liest (statisch aus der Importkette von planer-rechenworker.mjs ermittelt, Lesezugriffe
    in Prüfungen aufgezeichnet; Drift: pruefungen/intelligence-planer-auftrag.test.js). Dazu jedes Feld, dessen Name „schichtmodell“ enthält
    (wie vorschlagBasis). NICHT im Faden: Name, Kontakt, Anschrift, Nachrichten, Anfragen, Änderungs- und Modulprotokoll, Krankmeldungen,
    Rechte-Tabelle, Dienstbuch, Rückgängig-Datensätze, Fahrzeiten — und jedes unbekannte Feld.
    Korrektur nach Review (PR #687, C-3): `einstempeln` (Stempelereignisse) und `lohnarten` liest kein Rechenweg des Fadens — ihre Leser im
    Importbaum (Monatsabschluss, Korrektur, Aufbewahrung, Stempelziel, Lohnausgabe/Prüfhinweis, das Einfrieren selbst) ruft die Rechenkette
    nicht auf (Proxy-Aufzeichnung und Drift-Wächter der Lesermodule in pruefungen/intelligence-planer-projektion.test.js, Abschnitt 5) ⇒ nicht mehr im Faden. Bewusst im Faden:
    `erfassung` (die Planrechnung liest die Ist-Zeit je Personentag: istdaten.mjs über engine/plan.mjs — Stundenkonto, ungeplanter Dienst,
    Befunde), `istEingefroren` (Vorschlag liest das eingefrorene Ist abgeschlossener Monate), `sichtIstDaten`/`sichtEntwuerfe` (nur als
    Vorhandensein-Wächter: planer-uebernahme/planer-verbessern weisen einen sichtprojizierten Bestand ab; der gespeicherte Bestand trägt sie nie).
    Korrektur nach Review (PR #687, B-3, generisch): `bestaetigungen` (Bestätigungsprotokoll mit Name `durch` und Freitext `grund`),
    `paketGrundlage` (Vertragsnotiz, `von`) und `paketZustimmungen` (`von`) liest kein Rechenweg des Fadens (befüllt aufgezeichnet; Leser nur
    Abrechnung/Rechnungsausgang, Protokoll, Sicht) ⇒ nicht mehr im Faden. Die übrigen Felder mit Personen- oder Freitextanteil gehen nur
    projiziert hinaus (FADEN_FORMEN unten).
    Folgepunkt C-1: Die Liste steht als feste Liste in pruefungen/intelligence-planer-projektion.test.js Abschnitt 7 — ein neues Feld macht
    die Prüfung rot. Dort ist auch gemessen, an welchen Stellen ein KÜNFTIGES Feld unverändert mitginge (durchgereichte Strukturen, Liste
    `DURCHGEREICHT` mit Begründung): wer ein Feld mit Personen- oder Freitextanteil einführt, entscheidet dort oder in FADEN_FORMEN. */
export const FADEN_FELDER = Object.freeze(["id", "branche", "bundesland", "anker", "zyklus", "personen", "abwesenheiten", "abweichungen", ANGEHEFTET_FELD,
  ABSCHLUSS_FELD, IST_EINGEFROREN, "aufgaben", "bereichsPlan", "betriebsmittel", "dienstarten", "einheiten", "einspruenge", "einstellungen",
  "erfassung", "freigaben", "funktionsbereiche", "kompetenzen", "objekte", "pakete",
  "postenPlan", "qualifikationen", "sichtEntwuerfe", "sichtIstDaten", "standorte", "unterschreitungen", "vorgaben", "zuschlaege", "belegung", "wuensche",
  /* Bedarf je Einheit (engine/planer-einheit.mjs): Der Planer rechnet, in welcher Einheit eine Person an einem Tag zählt (bereich.mjs
     einsatzZurechnungAm) — aus der Tageszuordnung `einsatzbereiche` ({ "Person|Tag": Einheit }, dieselbe Art Angabe wie `abweichungen`), der
     Rotation (nur die gerechneten Schlüssel, ohne Vermerk: rotationenFuerPlaner) und der Zugehörigkeit; Tageszuordnungen nur in ihrer Form
     (einsatzbereicheFuerPlaner). Ohne sie rechnete der Faden eine
     andere Einheit als die Bereichsansicht. */
  "einsatzbereiche", "rotationen",
  /* W11 / 4-BP Parität zu MODUL_ZUSATZFELDER (planer-modulfelder.mjs): Jedes in modulPlananteil() gehashte Feld muss in der Faden-Projektion
     stehen, sonst weicht r.basis von e.basis ab (auftragStarten Zeile 375 → HTTP 500 pruefung-fehlgeschlagen). Bereitschaft, Pflegequal und
     Funktionsplan liest die Rechenkette zudem direkt (engine/befunde.mjs, einsatz.mjs, modul-qualscore.mjs). */
  "pflegeNiveaus", "bereitschaftStufen", "bereitschaft", "funktionsPlan",
  "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"]);
const FELD = new Set(FADEN_FELDER);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/**
 * Einträge des eingefrorenen Ist (`istEingefroren`), die NICHT an den Faden gehen: `nm` = [Personalnummer, Nachname, Vorname] je Person und
 * Monat und `la` = die beim Abschluss wirksamen Lohnarten im Betriebseintrag „*|JJJJ-MM“ (isteinfrieren.mjs istEinfrieren) — beide nur für
 * Lohnausgabe/DATEV (datevAusFreeze, datevHinweise) und Aufbewahrung; kein Rechenweg des Fadens liest sie (tiefe Proxy-Aufzeichnung in
 * pruefungen/intelligence-planer-projektion.test.js). Korrektur nach Review (PR #687, B-2): vorher erreichte die Personalnummer den Faden über
 * `nm` (Betreibervorgabe: nie die Personalnummer); `la` folgt C-3 (Lohnarten nicht im Faden).
 */
export const IST_EINGEFROREN_OHNE = Object.freeze(["nm", "la"]);
/** `istEingefroren` ohne die Einträge von IST_EINGEFROREN_OHNE (je Schlüssel; alles andere unverändert; Unlesbares bleibt). Rein. */
function istEingefrorenFuerFaden(v) {
  if (!istObjekt(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([s, e]) => [s, istObjekt(e) && IST_EINGEFROREN_OHNE.some((f) => f in e)
    ? Object.fromEntries(Object.entries(e).filter(([f]) => !IST_EINGEFROREN_OHNE.includes(f))) : e]));
}

/**
 * Schlüssel je Monat des Monatsabschlusses (`monatsabschluss`), die an den Faden gehen — genau die, die die Rechenkette liest
 * (monatAbgeschlossen: `abgeschlossen`; freezeStatus über engine/plan.mjs: `schema` und nur das VORHANDENSEIN von `lohnexport`, daher als
 * leeres Objekt). Tiefe Proxy-Aufzeichnung aller Faden-Einstiege (Vorschlag mit Bericht, mit Aggregaten, Verbessern) über abgeschlossene,
 * exportierte und in Korrektur befindliche Monate: pruefungen/intelligence-planer-projektion.test.js, Abschnitt 6.
 * Korrektur nach Review (PR #687, B-3): vorher ging der Abschluss unprojiziert an den Faden — mit `revisionen[*].zeilen`
 * ([Personalnummer, Lohnart, Stunden]) und `bez` nach bestätigtem Lohnexport und Korrekturbeginn, `verlauf[].grund` (Freitext),
 * `wer.name` (Namen Handelnder), `abgewiesen` (Stempel mit Person und Tag), Prüfsummen und Stände. Nichts davon liest ein Rechenweg.
 */
export const ABSCHLUSS_FADEN_FELDER = Object.freeze(["abgeschlossen", "schema", "lohnexport"]);
/** `monatsabschluss` je Monat nur mit ABSCHLUSS_FADEN_FELDER (`lohnexport` als `{}`, wenn vorhanden und ein Objekt). Unlesbares bleibt. Rein. */
function abschlussFuerFaden(v) {
  if (!istObjekt(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([mon, e]) => [mon, istObjekt(e)
    ? Object.fromEntries(ABSCHLUSS_FADEN_FELDER.filter((f) => Object.prototype.hasOwnProperty.call(e, f) && (f !== "lohnexport" || istObjekt(e[f])))
      .map((f) => [f, f === "lohnexport" ? {} : e[f]]))
    : e]));
}

/** Kennungen am Anfang von `erfassung[].grund`, nach denen die Ist-Rechnung fragt (istdaten.mjs zurPruefung, ohnePlanDauerNull,
    nurKorrekturGrund: nur `startsWith`; Drift geprüft). Der Rest des Grundes ist Freitext und geht nicht an den Faden. */
export const ERFASSUNG_GRUND_KENNUNGEN = Object.freeze(["LANGER_DIENST", "OFFLINE_PRUEFEN", "DAUER_NULL", "ZEITUMSTELLUNG", "PAUSE_ZU_LANG", "GETEILT_PRUEFEN"]);
/** Schlüssel je Ist-Erfassung, die an den Faden gehen (wie die Bereichssicht der Schichtverantwortung, sicht.mjs schichtErfassung), dazu
    `grund` NUR als Kennung (ERFASSUNG_GRUND_KENNUNGEN). Nicht: Freitext-Grund, `selbstauskunft` (Namen, Begründungen), `korrigiert`. */
export const ERFASSUNG_FADEN_FELDER = Object.freeze(["start", "ende", "bestaetigt", "pause", "ungeplant"]);
const nurFelder = (e, felder) => Object.fromEntries(felder.filter((f) => Object.prototype.hasOwnProperty.call(e, f)).map((f) => [f, e[f]]));
const jeEintrag = (f) => (v) => (Array.isArray(v) ? v.map((e) => (istObjekt(e) ? f(e) : e)) : v);
const jeSchluessel = (f) => (v) => (istObjekt(v) ? Object.fromEntries(Object.entries(v).map(([k, e]) => [k, istObjekt(e) ? f(e) : e])) : v);
function erfassungFuerFaden(e) {
  const aus = nurFelder(e, ERFASSUNG_FADEN_FELDER);
  /* Der Schlüssel bleibt, wenn er da ist (gelesen wird `typeof grund === "string" && grund.startsWith(…)`): Text mit Kennung ⇒ die Kennung,
     anderer Text ⇒ "", kein Text ⇒ null — für jede Abfrage der Ist-Rechnung gleichwertig, ohne den Freitext. */
  if (Object.prototype.hasOwnProperty.call(e, "grund"))
    aus.grund = typeof e.grund === "string" ? ERFASSUNG_GRUND_KENNUNGEN.find((k) => e.grund.startsWith(k)) || "" : null;
  return aus;
}
/** Schlüssel je Betriebsmittel, die nicht an den Faden gehen: `personId` (wer Schlüssel/Fahrzeug/Gerät trägt — die Sicht zeigt das nur
    der eigenen Person bzw. dem Bereich, sicht.mjs betriebsmittelEigen) und `kennung` (Schlüssel-/Kennzeichen-/Seriennummer). Kein Rechenweg
    liest sie (tiefe Proxy-Aufzeichnung mit wirksamer Geräteeinweisung: gelesen werden `id`, `name`; Abschnitt 7 der Projektionsprüfung). */
export { BETRIEBSMITTEL_OHNE, ANLAGE_GRUNDLAGE_KENNUNG };
/**
 * Formen der Faden-Felder mit Personen- oder Freitextanteil (Korrektur nach Review PR #687, B-3 — systemisch statt Einzelloch; drittes Leck
 * nach `nm` und `istEingefroren`). Je Feld bleibt genau, was die Rechenkette liest (tiefe Proxy-Aufzeichnung aller Faden-Einstiege auf einem
 * MAXIMAL befüllten Betrieb, Ergebnisgleichheit, generischer Nie-Wächter: pruefungen/intelligence-planer-projektion.test.js, Abschnitt 6):
 *   personen          Positivliste PLANER_PERSONENFELDER, verschachtelte Einträge ohne Namen Handelnder/Freitext (wie vorschlagBasis)
 *   abwesenheiten     ohne Art.-9-Freitexte/Nachweise (PLANER_ABWESENHEIT_OHNE; wie vorschlagBasis)
 *   einstellungen     ohne Modulprotokoll; Mitbestimmungsgrundlage der Branchenmodule nur als Kennung (einstellungenFuerPlaner, Review C-3)
 *   betriebsmittel    ohne BETRIEBSMITTEL_OHNE (Review C-3)
 *   istEingefroren    ohne `nm` (Personalnummer, Name) und `la` (Review B-2)
 *   monatsabschluss   je Monat nur ABSCHLUSS_FADEN_FELDER (Review B-3)
 *   erfassung         je Personentag nur ERFASSUNG_FADEN_FELDER und die Grund-KENNUNG
 *   unterschreitungen nur `datum`, `dienstId`, `grund` — der Grund steht im Befundtext der Ausgabe („begründet: …“, engine/befunde.mjs) und
 *                     bleibt darum; ohne Namen `durch` und Zeitpunkt
 *   einspruenge       nur `personId` (gezählt je Person, engine/planer.mjs, einsatz.mjs)
 *   freigaben         je Monat nur das Vorhandensein (`{}`; engine/planungsreife.mjs fragt nur danach) — ohne Namen `durch`
 *   wuensche          Tageswünsche der Beschäftigten (engine/wunsch.mjs, weiches Ziel des Planers): je Eintrag nur WUENSCHE_FADEN_FELDER
 *                     (`personId`, `datum`, `art`) — Positivliste, kein Freitext, keine Kennung des Eintrags; Unlesbares geht nicht mit.
 *                     Nicht im Fingerabdruck vorschlagBasis: ein Wunsch ändert nie, was zulässig ist (die Übernahme prüft jede Einteilung
 *                     neu); ein nach dem Vorschlag eingetragener Wunsch verbraucht den Vorschlag darum nicht.
 */
export const WUENSCHE_FADEN_FELDER = Object.freeze(["personId", "datum", "art"]);
/** Nur Einträge in der Form, die der Planer liest: Personenkennung, Tag JJJJ-MM-TT, bekannte Wunschart — nie ein Text an Stelle eines Werts. */
const wunschLesbar = (e) => istObjekt(e) && (typeof e.personId === "string" || typeof e.personId === "number")
  && typeof e.datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.datum) && TAGESWUNSCH_ARTEN.includes(e.art);
export const FADEN_FORMEN = Object.freeze({
  personen: (v) => personenFuerPlaner(v),
  abwesenheiten: abwesenheitenFuerPlaner,
  rotationen: rotationenFuerPlaner,
  einsatzbereiche: einsatzbereicheFuerPlaner,
  einstellungen: einstellungenFuerPlaner,
  betriebsmittel: betriebsmittelFuerPlaner,
  [IST_EINGEFROREN]: istEingefrorenFuerFaden,
  [ABSCHLUSS_FELD]: abschlussFuerFaden,
  erfassung: jeSchluessel(erfassungFuerFaden),
  unterschreitungen: jeEintrag((e) => nurFelder(e, ["datum", "dienstId", "grund"])),
  einspruenge: jeEintrag((e) => nurFelder(e, ["personId"])),
  freigaben: (v) => (istObjekt(v) ? Object.fromEntries(Object.entries(v).map(([k, e]) => [k, e ? {} : e])) : v),
  wuensche: (v) => (Array.isArray(v) ? v.filter(wunschLesbar).map((e) => nurFelder(e, WUENSCHE_FADEN_FELDER)) : []),
});

/**
 * Minimierte Projektion des eigenen Betriebs für den Faden (flach; der Pool kopiert beim Einreihen). vorschlagBasis bleibt gleich (geprüft).
 * @param {any} m @returns {any}
 */
export function projektionFuerFaden(m) {
  if (!istObjekt(m)) return m;
  /** @type {Record<string, any>} */
  const aus = {};
  for (const k of Object.keys(m)) {
    if (!FELD.has(k) && !schichtmodellFeldFuerPlaner(k)) continue;   // ohne Nachweis des Wirkungsbeginns (wie vorschlagBasis)
    const v = m[k];
    aus[k] = Object.prototype.hasOwnProperty.call(FADEN_FORMEN, k) ? FADEN_FORMEN[k](v) : v;
  }
  return aus;
}

/* ------------------------------------------ Pool und Aufträge ------------------------------------------ */
let POOL = null;
/** Bytegrenze der gehaltenen Ergebnis-Datensätze (aus der Umgebung beim Anlegen des Pools). */
let ERGEBNISSE_BYTE = AUFTRAG_HOECHST.ergebnisseMb * 1048576;
/** Nur für Prüfungen: Bytegrenze der Datensätze in Byte statt aus der Umgebung (die Umgebung kennt nur ganze MB). */
export const _pruefhaken = Object.seal({ ergebnisseByte: /** @type {number | null} */ (null) });
const ergebnisseByte = () => (Number.isInteger(_pruefhaken.ergebnisseByte) ? /** @type {number} */ (_pruefhaken.ergebnisseByte) : ERGEBNISSE_BYTE);
/** @type {Map<string, any>} */
const AUFTRAEGE = new Map();
const C = RECHENPOOL_CODES;
const AUFTRAG_ID = /^pa-[0-9a-f]{32}$/;
export const AUFTRAG_ZUSTAENDE = Object.freeze(["wartet", "laeuft", "fertig", "abgebrochen", "fehlgeschlagen", "veraltet"]);
/** Kennungen nach außen bei `fehlgeschlagen` aus dem Pool (feste Liste; sonst `planer-rechenfehler`). */
const POOL_FEHLER = new Set([C.zeit, C.speicher, C.speicherUnwirksam, C.ausfall, C.zuGross, C.rechenfehler, C.geschlossen, C.ungueltig]);
/** Allgemeiner Text (keine internen Einzelheiten); die Oberfläche setzt ihre Texte je Kennung. */
const TEXT = Object.freeze({
  fehlgeschlagen: "Die Berechnung ist fehlgeschlagen. Es wurde nichts verändert. Bitte später neu starten.",
  veraltet: "Der Plan hat sich während der Berechnung geändert. Es wurde nichts gehalten. Bitte neu starten.",
  abgebrochen: "Die Berechnung wurde abgebrochen. Es wurde nichts verändert.",
});
/** Genauere Meldungen für terminale Fach-/Zustandsfehler statt generischem Wiederholungs-Hinweis. */
const FEHLER_TEXT_NACH_CODE = Object.freeze({
  "nicht-planungsreif": "Dieser Monat ist noch nicht planungsreif; es entsteht kein Vorschlag. Bitte die offenen Voraussetzungen prüfen.",
  "planer-im-betrieb-aus": "Der Planer ist in diesem Betrieb ausgeschaltet, oder eine Voraussetzung fehlt (siehe Einstellungen). Es wurde nichts verändert.",
});

/* C4: nur der Zähler terminateFrist an /gesund (Betreiber), nie der Zustand des Pools. */
planerLageAnmelden(() => (POOL ? { terminateFrist: POOL.status().zaehler.terminateFrist } : null));

/** Der Pool dieses Prozesses (lazy; Grenzen aus der Umgebung beim ersten Gebrauch). */
function pool() {
  if (!POOL) { const k = planerPoolKonfiguration(); ERGEBNISSE_BYTE = k.ergebnisseMb * 1048576; POOL = rechenpoolErzeugen({ grenzen: k.grenzen }); }
  return POOL;
}

/** Besitz aus der Sitzung, nie aus dem Rumpf: Raum, Betrieb, Person (ohne Person die Rolle). */
export function auftragBesitz(sitzung, mandantId) {
  return Object.freeze({ raum: String(sitzung.bestand), mandantId: String(mandantId),
    wer: sitzung.person !== null && sitzung.person !== undefined ? `p:${sitzung.person}` : `r:${sitzung.rolle}` });
}
/**
 * Gehört der Auftrag der Sitzung? Raum und Person (ohne Person: die Rolle) aus der Sitzung; dazu der BETRIEB, unabhängig von der Sitzungsform
 * (Code- und Konto-Sitzungen tragen nur `betrieb`, gebundene zusätzlich `mandantId`): er wird auf FRISCH gelesenem Bestand genau so aufgelöst
 * wie beim Start und bei der Übernahme (eigenerMandant) und muss der Betrieb des Auftrags sein. Trägt die Sitzung `mandantId`, muss auch sie
 * passen. Nicht lesbar ⇒ wirft (fail closed, 503 wie jeder Weg). Kosten: ein Lesen des Raums je Abruf (wie die übrigen Planer-Wege).
 */
async function gehoert(a, sitzung, store) {
  if (!istObjekt(sitzung)) return false;
  const b = auftragBesitz(sitzung, a.besitz.mandantId);
  if (b.raum !== a.besitz.raum || b.wer !== a.besitz.wer) return false;
  if (sitzung.mandantId !== undefined && sitzung.mandantId !== null && String(sitzung.mandantId) !== a.besitz.mandantId) return false;
  const mit = await bestandLesenStreng(store, sitzung.bestand);
  const m = mit && mit.bestand ? eigenerMandant(mit.bestand, sitzung) : null;
  return istObjekt(m) && (typeof m.id === "string" || typeof m.id === "number") && String(m.id) === a.besitz.mandantId;
}

function aufraeumen(jetztMs = Date.now()) {
  for (const [id, a] of AUFTRAEGE) {
    if (a.endeMs === null) continue;
    if (jetztMs - a.endeMs > AUFTRAG_HOECHST.haltenMs || (a.abgeholtMs !== null && jetztMs - a.abgeholtMs > AUFTRAG_HOECHST.nachAbrufMs)) AUFTRAEGE.delete(id);
  }
  /* C1: Bytegrenze aller gehaltenen Datensätze: erst schon abgeholte, dann die ältesten beendeten verwerfen (Einfügereihenfolge = Anlegen). */
  let summe = 0;
  for (const a of AUFTRAEGE.values()) summe += a.byte;
  for (const nurAbgeholt of [true, false])
    for (const [id, a] of AUFTRAEGE) {
      if (summe <= ergebnisseByte()) break;
      if (a.endeMs === null || !a.byte || (nurAbgeholt && a.abgeholtMs === null)) continue;
      AUFTRAEGE.delete(id); summe -= a.byte;
    }
  if (AUFTRAEGE.size <= AUFTRAG_HOECHST.gesamt) return;
  for (const [id, a] of AUFTRAEGE) { if (AUFTRAEGE.size <= AUFTRAG_HOECHST.gesamt) break; if (a.endeMs !== null) AUFTRAEGE.delete(id); }
}
setInterval(() => aufraeumen(), AUFTRAG_HOECHST.nachAbrufMs).unref();

function ende(a, zustand, code, status = null, daten = null) {
  if (a.endeMs !== null) return;
  /* C1: geschätzte Größe des Datensatzes (obere Schranke). Größer als die ganze Bytegrenze ⇒ nicht halten (fehlgeschlagen, kein Ergebnis). */
  const byte = daten === null ? 0 : ergebnisGroesse(daten, ergebnisseByte());
  if (byte === Infinity) { zustand = "fehlgeschlagen"; code = C.zuGross; status = null; daten = null; }
  a.zustand = zustand; a.code = code; a.ergebnisStatus = status; a.ergebnis = daten; a.endeMs = Date.now(); a.byte = byte === Infinity ? 0 : byte;
  /* Ausgang fürs Protokoll, genau einmal je Auftrag; ein Fehler dort ändert am Ergebnis nichts. */
  try { a.amEnde?.({ zustand, code, daten }); } catch { /* nur Protokoll */ }
  aufraeumen();
}

/**
 * W71 [S]: der wirksame Zustand der Planwirkung für diesen Betrieb, ermittelt im Hauptprozess unter dem Raum der Anfrage — als Daten für
 * den Faden (der weder Schalter noch Raum kennt). Schalter aus: AUS. An: der Stichtag des Betriebs (wirkungsbeginnServer: Raum UND
 * Betrieb freigegeben, festgeschrieben) — nur, wenn der Raum der Anfrage der Raum des Auftrags ist; sonst gesperrt (false).
 * @param {any} m @param {any} raum @returns {Readonly<{ an: boolean, raum: string | null, betrieb: string | null, stichtag: string | false | null }>}
 */
export function planwirkungFuerFaden(m, raum) {
  if (!schichtmodellWirkungWirksam()) return Object.freeze({ an: false, raum: null, betrieb: null, stichtag: null });
  const r = typeof raum === "string" && raum ? raum : null;
  const betrieb = m && typeof m === "object" && typeof m.id === "string" ? m.id : null;
  let stichtag = /** @type {string | false} */ (false);
  try {
    const st = r !== null && r === wirkungsRaum() ? wirkungsbeginnServer(m) : false;
    stichtag = typeof st === "string" ? st : false;
  } catch { stichtag = false; }
  return Object.freeze({ an: true, raum: r, betrieb, stichtag });
}

/** Größter Raumbestand (Bytes auf der Platte), für den ein Planer-Auftrag aufgebaut wird. Die Grenze liegt am geprüften
    Bestand, ohne Spielraum darüber. Nur für Prüfungen verstellbar. */
export const AUFTRAG_BESTAND = { maxBytes: 34_000_000 };
/** VOR dem ersten Lesen des Bestands aufrufen: nur Dateigrößen (lib/lesegrenze.mjs). Unbekannte Größe sperrt nicht.
    @param {any} store @param {any} raum @returns {Promise<boolean>} */
export async function bestandZuGrossFuerAuftrag(store, raum) {
  const bytes = await raumGroesse(store, String(raum));
  return bytes !== null && bytes > AUFTRAG_BESTAND.maxBytes;
}

/**
 * Auftrag einreihen. Rechte, Freigabe, Besitz, Mandant, Abschluss und Sichtbarkeit hat der Aufrufer VORHER geprüft.
 * `abschluss(ergebnis)` baut nach dem Rechnen im Hauptfaden den Datensatz: { zustand: "fertig"|"fehlgeschlagen"|"veraltet", code?, status, daten }.
 * @param {{ art: "vorschlag" | "verbessern", besitz: any, m: any, ym: string, heute: string, basis: string, optionen?: Record<string, any>,
 *   prioritaet?: "interaktiv" | "auto",
 *   abschluss: (ergebnis: any) => Promise<{ zustand: string, code?: string | null, status: number, daten: any }>,
 *   amEnde?: (ausgang: { zustand: string, code: string | null, daten: any }) => void }} e
 * @returns {{ ok: boolean, auftragId?: string, zustand?: string, code?: string, grund?: string }}
 */
export function auftragStarten(e) {
  aufraeumen();
  const aktiv = [...AUFTRAEGE.values()].filter((a) => a.endeMs === null).length;
  if (aktiv >= AUFTRAG_HOECHST.gesamt) return { ok: false, code: "planer-ausgelastet", grund: "gesamt" };
  const p = pool();
  const r = p.einreihen({ art: e.art, besitz: e.besitz, bestand: projektionFuerFaden(e.m), ym: e.ym, heute: e.heute, optionen: e.optionen,
    prioritaet: e.prioritaet === "auto" ? "auto" : "interaktiv",
    wirkung: planwirkungFuerFaden(e.m, e.besitz && e.besitz.raum) });
  if (!r.ok) return { ok: false, code: r.code === C.ausgelastet ? "planer-ausgelastet" : r.code === C.geschlossen ? "planer-geschlossen" : "pruefung-fehlgeschlagen",
    ...(r.code === C.ausgelastet && r.grund ? { grund: r.grund } : {}) };
  /* Die Projektion muss dieselbe Planungsgrundlage haben wie der volle Betrieb — sonst fail closed (nichts rechnen). */
  if (r.basis !== e.basis) { p.abbrechen(r.auftragId, e.besitz); return { ok: false, code: "pruefung-fehlgeschlagen" }; }
  const vorhanden = AUFTRAEGE.get(r.auftragId);
  if (vorhanden) return { ok: true, auftragId: r.auftragId, zustand: zustandVon(vorhanden).zustand };   // derselbe laufende Auftrag (Mehrfachklick)
  const a = { id: r.auftragId, art: e.art, ym: e.ym, besitz: e.besitz, angelegtMs: Date.now(), endeMs: null, zustand: null, code: null, ergebnis: null,
    ergebnisStatus: null, abschlussLaeuft: false, byte: 0, abgeholtMs: null, amEnde: e.amEnde || null };
  AUFTRAEGE.set(a.id, a);
  p.warten(a.id, e.besitz).then(async (bild) => {
    if (!bild) return ende(a, "fehlgeschlagen", C.unbekannt);
    if (bild.zustand === "abgebrochen") return ende(a, "abgebrochen", C.abgebrochen);
    if (bild.zustand !== "fertig") return ende(a, "fehlgeschlagen", POOL_FEHLER.has(bild.code) ? bild.code : C.rechenfehler);
    a.abschlussLaeuft = true;
    try {
      const x = await e.abschluss(bild.ergebnis);
      ende(a, x.zustand, x.code || null, x.status, x.daten);
    } catch {
      ende(a, "fehlgeschlagen", "pruefung-fehlgeschlagen");
    }
  }).catch(() => ende(a, "fehlgeschlagen", C.rechenfehler));
  return { ok: true, auftragId: a.id, zustand: "wartet" };
}

/** Kennungen, bei denen `uebernahmeImPoolRechnen` strikt auf den synchronen Direktaufruf zurückfällt (Pool deaktiviert/ausgelastet/geschlossen
    oder prozessweites Heap-Limit macht die Fadengrenze unwirksam). Zeit-/Speicher-/Rechenfehler im Faden bleiben fail-closed. */
const UEBERNAHME_FALLBACK_CODES = new Set([C.ausgelastet, C.geschlossen, C.speicherUnwirksam]);

/**
 * Rechnet `uebernahmePruefen` oder `uebernahmeAnwenden` im bestehenden Planer-Rechenpool (gleiche Grenzen und Fäden wie Vorschlag/Verbessern,
 * ohne zusätzlichen Faden oder Speicher) mit bytegleicher Parität zum Direktaufruf. Fällt strikt auf den synchronen Direktaufruf zurück,
 * wenn der Pool deaktiviert (`poolAktiv: false`), ausgelastet (`planer-ausgelastet`), geschlossen (`planer-geschlossen`) oder durch ein
 * prozessweites Heap-Limit unwirksam (`planer-speicher-unwirksam`) ist.
 * @param {{ art: "uebernahme-pruefen" | "uebernahme-anwenden", besitz: any, m: any, ym: string, heute: string,
 *   vorschlag: any, auswahl: any, kontext: any, poolAktiv?: boolean }} e
 * @returns {Promise<{ ok: boolean, [k: string]: any }>}
 */
export async function uebernahmeImPoolRechnen(e) {
  const istAnwenden = e.art === "uebernahme-anwenden";
  const direkt = () => (istAnwenden
    ? uebernahmeAnwenden(e.m, e.ym, e.vorschlag, e.auswahl, e.kontext)
    : uebernahmePruefen(e.m, e.ym, e.vorschlag, e.auswahl, e.kontext));
  const fehl = () => ({ ok: false, grund: istAnwenden ? "anwendung-fehlgeschlagen" : "pruefung-fehlgeschlagen" });
  if (e.art !== "uebernahme-pruefen" && e.art !== "uebernahme-anwenden") return fehl();
  if (e.poolAktiv === false) return direkt();
  const basis = vorschlagBasis(e.m, e.ym);
  if (!istObjekt(e.m) || basis === null) return direkt();
  let p;
  try { p = pool(); } catch { return direkt(); }
  const r = p.einreihen({
    art: e.art,
    besitz: e.besitz,
    bestand: projektionFuerFaden(e.m),
    ym: e.ym,
    heute: e.heute,
    eingabe: { vorschlag: e.vorschlag, auswahl: e.auswahl, kontext: e.kontext },
    wirkung: planwirkungFuerFaden(e.m, e.besitz && e.besitz.raum),
  });
  if (!r.ok) {
    if (UEBERNAHME_FALLBACK_CODES.has(r.code)) return direkt();
    return fehl();
  }
  if (r.basis !== basis) {
    p.abbrechen(r.auftragId, e.besitz);
    return fehl();
  }
  const bild = await p.warten(r.auftragId, e.besitz);
  if (!bild) return fehl();
  if (bild.zustand !== "fertig") {
    if (UEBERNAHME_FALLBACK_CODES.has(bild.code)) return direkt();
    return fehl();
  }
  if (!istObjekt(bild.ergebnis) || !istObjekt(bild.ergebnis.uebernahme)) return fehl();
  return bild.ergebnis.uebernahme;
}

/** Zustand nach außen (Hülle ohne Kennungen anderer, ohne Personen). */
function zustandVon(a) {
  if (a.endeMs !== null) return { zustand: a.zustand, position: null, fortschritt: null };
  const bild = pool().auftrag(a.id, a.besitz);
  if (!bild) return { zustand: "laeuft", position: null, fortschritt: null };
  if (bild.zustand === "wartet") return { zustand: "wartet", position: bild.position, fortschritt: null };
  const f = bild.fortschritt;
  const phase = a.abschlussLaeuft || bild.zustand === "fertig" ? "pruefen" : f && /^[a-z_-]{1,40}$/.test(f.phase) ? f.phase : "gestartet";
  const anteil = f && f.gesamt > 0 ? Math.round((20 * f.erledigt) / f.gesamt) / 20 : 0;
  return { zustand: "laeuft", position: null, fortschritt: { phase, anteil } };
}

/**
 * GET /api/planer-auftrag/<id>: Stand des eigenen Auftrags. Fremd, unbekannt oder verworfen (Neustart): 404 `auftrag-unbekannt`.
 * @param {string} id @param {any} sitzung @param {any} store @returns {Promise<{ status: number, daten: any }>}
 */
export async function auftragAbrufen(id, sitzung, store) {
  aufraeumen();
  const a = typeof id === "string" && AUFTRAG_ID.test(id) ? AUFTRAEGE.get(id) : undefined;
  if (!a || !(await gehoert(a, sitzung, store))) return { status: 404, daten: { ok: false, code: C.unbekannt, fehler: C.unbekannt } };
  const z = zustandVon(a);
  if (a.endeMs !== null && a.abgeholtMs === null) a.abgeholtMs = Date.now();   // danach noch nachAbrufMs abrufbar (Wiederholung des Clients)
  const text = a.endeMs !== null && Object.hasOwn(FEHLER_TEXT_NACH_CODE, a.code)
    ? FEHLER_TEXT_NACH_CODE[a.code]
    : TEXT[z.zustand];
  return { status: 200, daten: { ok: true, auftragId: a.id, art: a.art, ym: a.ym, zustand: z.zustand, position: z.position, fortschritt: z.fortschritt,
    code: a.endeMs !== null ? a.code : null, ...(text ? { fehler: text } : {}),
    ergebnis: a.endeMs !== null ? a.ergebnis : null, ergebnisStatus: a.endeMs !== null ? a.ergebnisStatus : null } };
}

/**
 * POST /api/planer-auftrag/<id>/abbrechen: wartend entfernt, laufend Faden beendet (Platz frei). Schon beendet: 409 `auftrag-beendet`.
 * @param {string} id @param {any} sitzung @param {any} store @returns {Promise<{ status: number, daten: any }>}
 */
export async function auftragAbbrechen(id, sitzung, store) {
  const a = typeof id === "string" && AUFTRAG_ID.test(id) ? AUFTRAEGE.get(id) : undefined;
  if (!a || !(await gehoert(a, sitzung, store))) return { status: 404, daten: { ok: false, code: C.unbekannt, fehler: C.unbekannt } };
  if (a.endeMs !== null || a.abschlussLaeuft) return { status: 409, daten: { ok: false, code: C.beendet, fehler: C.beendet } };
  const r = pool().abbrechen(a.id, a.besitz);
  if (!r.ok) return { status: 409, daten: { ok: false, code: C.beendet, fehler: C.beendet } };
  ende(a, "abgebrochen", C.abgebrochen);
  return { status: 200, daten: { ok: true, auftragId: a.id, zustand: "abgebrochen" } };
}

/** Herunterfahren (und Prüfungen): alle Fäden beenden, Aufträge verwerfen. Danach entsteht beim nächsten Gebrauch ein neuer Pool. */
export async function planerAuftraegeSchliessen() {
  const p = POOL;
  POOL = null;
  AUFTRAEGE.clear();
  if (p) await p.schliessen();
}

/** Nur für Diagnose durch den Betreiber und Prüfungen — nie an Betriebe (Review-Hinweis d). */
export function planerPoolStatus() {
  return POOL ? POOL.status() : null;
}
