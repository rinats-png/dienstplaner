/* ==========================================================================
   VERBESSERN-MODUS — ÄNDERUNGSLISTE MIT GRUND (WP-I9 PR-A, Block K, Engine-Stufe)

   Akzeptanz WP-I9 (INTELLIGENCE-ENTWICKLUNGSPLAN.md, Block K; Plan 7.4/7.6 in
   docs/intelligence/PLAN-WARNEN-VORGABEN-PLANVORSCHLAG.md): „Plan begutachten → Änderungsliste mit Grund;
   Übernahme als Entwurf; einzelne Änderungen; Entwurf wird nie veröffentlicht und überschreibt nichts;
   kein Schreibpfad ohne Mensch.“ Diese Stufe ist NUR die Begutachtung: reine Rechnung, keine Route, kein
   Schreiben, keine Oberfläche (Übernahme: PR-B; Oberfläche: PR-C; docs/acc45/WP-I9-nachweis.md).

   Änderungstypen: ERSETZEN; dazu (nur wo kein Ersetzen geht, zweiter Durchgang) TAUSCHEN und VERSCHIEBEN (Plan 7.4: „Tausche und
   Verschiebungen“). Tauschen: zwei Personen tauschen am selben Tag ihre eingetragenen Dienste. Verschieben: dieselbe Person, derselbe
   Dienst, von einem überbesetzten Tag auf eine offene Stelle an einem freien Tag derselben Kalenderwoche und desselben Monats. Beide
   verschlechtern an keinem Tag die Besetzung eines Diensts.
   ERSETZEN: Eine bestehende Einteilung (Eintrag in `abweichungen`, nicht
   angeheftet, Tag NACH dem heutigen Betriebstag `opt.heute` — heute nie, er kann begonnen/gestempelt sein —,
   Monat nicht abgeschlossen) mit einem Befund der Planprüfung (pruefen) geht an eine andere Person: `von|Tag`
   hat den Dienst und wird „-“ (frei); `nach|Tag` (leer oder „-“, Person dienstfrei) bekommt den Dienst.

   PRÜFSTAND (Betreiberentscheidung zu Review #621): Ruhezeit grundsätzlich 11 h (§ 5 Abs. 1 ArbZG). Eine
   Einstellung `einstellungen.ruhezeit` unter 11 ist KEINE belegte Ausnahme (kein Datenmodell für Grundlage,
   Voraussetzungen, Ausgleich): Alle Prüfungen dieses Modus laufen auf einem Stand mit ruhezeit =
   max(11, Einstellung). Dadurch bekommt keine Ersatzperson und kein Dritter eine Ruhe unter 11 h. Seit
   2026-11-29 rechnet jede Ruhezeitprüfung so (ruhezeitWirksam, regelwerk.mjs); der Prüfstand bleibt als
   ausdrückliche Absicherung dieses Modus.

   RECHTSSTUFE statt Schwere (A2): `stufeVon` bildet jede Befundart auf gesetz | muss | qualifikation ab:
   gesetz: Ruhezeit unter 11 h (Rechnung wie ruhezeitStufe, fachpruefung.mjs: Planprüfung des Stands mit
   ruhezeit = 11), Ersatzruhe (§ 11 Abs. 3), Sonntagsfrei verletzt (§ 11 Abs. 1; `schwere` ist hier der
   Wert `verletzt`), Abwesenheit, Sperre gesetzlich (`schwere` = verbindlichkeit().gesetzlich), Schutz,
   Nachweis, Einschränkung, Pause, unbekannte Arten (im Zweifel strenger); muss: Ruhezeit ab 11 h bis zur
   Einstellung, Folge, Nachtfolge, Sperre betrieblich, Sonntagsfrei knapp, Überlappung; qualifikation:
   Qualifikation, Fachkraftquote, vorbehaltene Aufgabe (am Dienst).

   Behalten wird eine Änderung nur, wenn ALLES gilt (fail closed):
   - Ersatzperson einsetzbar laut ersatzVorschlaege (`moeglich`; deren bewertete Reihenfolge — Stundenkonto,
     Einsprünge — wird NICHT benutzt: neutrale Reihenfolge Qualifikation, dann Kennung, Startwert rotiert);
   - nachpruefen (planer.mjs) für die neue Einteilung: dienstfrei, keine Befunde ab Achtung, Anheften,
     Vorwärtsprüfung, Planbefunde (Nachtfolge, § 11 ArbZG über alle betroffenen Monatsansichten);
   - Bestandspersonen des Tags unverändert (verdraengt);
   - entfernte Person: keine wirkende Vorgabe, die durch Entfernen verletzt werden kann (Zählregel
     außer „höchstens“ × Dienst und „mindestens“ × frei, Blockregel für Tage in `wochentage` oder bei ungültigen Parametern,
     Musterregel; Muss ⇒ keine Änderung, Soll ⇒ Soll nicht bewertet) und keine neue
     Ersatzruhe-Lücke in einer Monatsansicht um den Tag (Entfernen kann die Zuordnung verschieben);
   - Umgebung (Tag ± R, ganze Woche, alle Personen): kein Befund neu oder in höherer Stufe (auch Tagesgrenze
     über 10 h: ohne belegte § 7-Regelung nicht bewertbar ⇒ nie neu); Ist-Daten nicht bewertbar ⇒ nein;
   - der Befund des Grunds an der Einteilung ist danach im SELBEN Prüfzeitraum (Monat ab morgen) weg;
   - keine der Stufen gesetz, qualifikation, besetzung, muss wird schlechter, und der Rangvektor ist STRIKT
     besser (verbessernRangVergleich; null beendet den Vergleich ohne Vorteil). Der Rang entscheidet sonst nur
     die Wahl zwischen Kandidaten; er ist keine eigene Schutzschicht.
   Nicht bewertet und immer ausgewiesen: `ausgleichszeitraum` (§ 3 ArbZG, Durchschnitt über 6 Monate/24 Wochen)
   und `wunsch`; dazu `soll`/`verteilung`, wenn unvollständig. Nicht bewertet zählt nie als Vorteil.

   FACHKRAFTQUOTE (Grund „fachkraft“, nur an Dienstarten mit wirkender Quote: befunde.mjs fachkraftQuoteDienste). Die Quote hängt am Dienst,
   nicht an einer Person; reparieren kann sie nur, wer eine Hilfskraft des Diensts durch eine Fachkraft ersetzt. Darum, ohne eine Prüfung zu ändern:
   - Konflikt sind nur die Personen des Diensts OHNE Fachkraft-Qualifikation (eine Fachkraft zu ersetzen, hilft der Quote nie);
   - Ersetzen: nur Fachkräfte als Ersatz;
   - QUALIFIKATIONSTAUSCH (zweiter Durchgang, Typ „tauschen“, Grund „fachkraft“): die Hilfskraft tauscht am selben Tag den Dienst mit einer
     Fachkraft eines ANDEREN Diensts — gleiche Kopfzahl in beiden Diensten, keine Mehrbesetzung. Als Partner kommen nur Fachkräfte in Frage,
     deren Dienst danach seine eigene Quote und seine geforderten Qualifikationen hält (vorab aus der Besetzung des Tags gerechnet, damit kein
     Versuch und kein Budget an aussichtslose Partner geht); Dienste mit dem größten Überhang an Fachkräften zuerst. Der Tausch selbst
     durchläuft alle Prüfungen jedes Tauschs (Nachprüfung beider Einteilungen, Besetzung je Dienst und Einheit, kein neuer Befund, Rang);
   - ist die Quote des Diensts auf dem laufenden Stand schon wieder erreicht (durch eine frühere Änderung), gilt der Konflikt ohne weitere
     Rechnung als mitgelöst; fand ein Konflikt des Diensts auf demselben Stand keine Fachkraft als Ersatz, geht der nächste desselben Diensts
     und Tags ohne erneute Ersatzsuche in den zweiten Durchgang (die Ersatzsuche hängt am Dienst und Tag, nicht an der abgebenden Person).
   Die Quote bleibt Stufe „qualifikation“ der Rangfolge — vor Besetzung, Muss, Soll, Verteilung und vor jedem Wunsch.

   TAGESWÜNSCHE der Beschäftigten (`m.wuensche`, Aufbereitung und Fairnessgewicht: wunsch.mjs — dieselbe Quelle wie der Planer): ein weiches Ziel,
   nie ein Grund für eine Änderung und nie ein Vorteil im Rang. Wirkung nur als AUSWAHL unter zulässigen Möglichkeiten gleicher Eignung:
   - Ersetzen: unter den Ersatzpersonen mit gleich vielen Qualifikationen des Diensts (bei der Quote: unter den Fachkräften) kommt zuerst, wer an
     dem Tag arbeiten möchte, zuletzt, wer lieber nicht arbeitet (je nach Gewicht; bei Gleichstand die neutrale Reihenfolge);
   - Verschieben: unter den Zieltagen zuerst der, an dem die Person arbeiten möchte, zuletzt ein „lieber nicht“-Tag;
   - Tauschen ändert nicht, wer an dem Tag arbeitet — kein Einfluss.
   Gesetz, Qualifikation (mit Quote), Besetzung, Muss, Soll und Verteilung entscheiden wie vorher: jede Möglichkeit besteht dieselben Prüfungen,
   und ein besserer Rang schlägt jeden Wunsch. Keine Änderung trägt einen Hinweis auf einen Wunsch (kein Grund, kein Wert je Änderung). Im
   Ergebnis steht `tageswunsch`: nur Zählwerte über den Betrieb auf dem Stand mit allen Änderungen (erfüllt, nicht erfüllt, nicht bewertbar;
   je Wunschart), unter der Mindestgruppe (kleingruppe.mjs, k = 5) keine Zahlen — dieselbe Form wie im Erfüllungsbericht. Die Wunschvorgaben
   (Regelart `wunschregel`) bleiben hier unbewertet; `wunsch` steht darum weiter in `nichtBewertet`. Ohne Tageswunsch im Monat und ohne
   wirkende Quote rechnet der Modus genau wie vorher (gleiches Ergebnis, kein Feld, kein Aufwand).

   Wechselwirkungen: feste Reihenfolge (Tag, Dienst, Person), jede Änderung auf dem Stand mit allen früheren;
   zum Schluss verbesserungAbgleich über die ganze Liste (fail closed, ergebnis_passt_nicht).

   Aufwand: Grenzen des Planers (1 Mio Personenprüfungen; Planbefunde 40 Mio Personentage; Vorgaben
   VORGABEN_WIRKUNG_GRENZE; nichts erhöht), Arbeit vorab angemeldet, Schlussprüfung reserviert; Rest
   `ungeprueft`; über 500 Konflikte `konflikteAbgeschnitten`.

   Zwei Anmeldungen derselben Grenze. Die pauschale (jede Planprüfung mit eigenem Gesetzesstand, Vorher-Stand
   je Konflikt neu) liegt über dem Gerechneten. Sie bestimmt den Lauf, solange er damit etwas liefert: Listen
   und vollständige Läufe bleiben so. Endete er an ihr OHNE jede Änderung, rechnet er weiter und meldet an, was
   wirklich gerechnet wird (Planprüfung mit Gesetzesstand nur doppelt, wenn die Ruhezeit über 11 h liegt; ein
   schon geprüfter Stand nicht noch einmal). Die Nachrechnung am Server meldet immer das Gerechnete an.

   Datenschutz: Positivliste; Werte Zahlen, Wahrheitswerte, null, Kennungen (/^[A-Za-z0-9_.-]{1,64}$/),
   Wertelisten. Personenkennungen NUR in `vonPersonId`/`nachPersonId`. NUR für Leitung/Planung: `grund`
   (schutz, einschraenkung, sperre, nachweis, abwesend deuten auf besondere Kategorien) und die Zählwerte in
   `wirkung` sind in kleinen Einheiten personenbeziehbar — andere Sichten bekommen sie nicht (PR-B/PR-C).

   Rein: keine Uhr, kein Zufall, keine Ablage; Eingaben nie verändert; wirft nie ({ ok: false, grund }).
   Unabhängig vom Planer-Schalter (PLANER_AN, AN seit 30.11.2026): Schalter, Pause, Rechte prüft die Verdrahtung.
   ========================================================================== */
import { dim_, pad, addDays, dow, montag, maxFolgeLage, maxNachtFolgeLage } from "../regelwerk.mjs";
import { monatAbgeschlossen } from "../monatsabschluss.mjs";
import { freigegebeneMonate } from "../planfreigabe.mjs";
import { neuesVorgabenBudget } from "../vorgabenwirkung.mjs";
import { VORGABEN_WIRKUNG_GRENZE, aktiveVorgaben } from "../vorgaben.mjs";
import { imDienst, einheitAm, RUHEZEIT_GESETZ, ruhezeitWirksam } from "../fachpruefung.mjs";
import { besetzung, personTag, qualGueltig } from "./plan.mjs";
import { besetzungEinheit, bereichsEinheiten, einheitHatBedarf, einsatzEinheitAm } from "./bereich.mjs";
import { pruefen, ersatzruheBefunde, sonntagsArbeit, fachkraftQuoteDienste, fachkraftQuoteLuecke, istFachkraftQuote } from "./befunde.mjs";
import { ersatzVorschlaege, hindernisBefunde, verdraengt, planbefundAufwandHoechst, PLANBEFUND_GRENZE } from "./einsatz.mjs";
import { nachpruefen, PLANER_GRENZE, PLANER_STANDARD } from "./planer.mjs";
import { PLANER_PARTITION_SCHWELLE, einheitenPartitionPruefen, teilBetriebBauen } from "./planer-partition.mjs";
import { anheftungenLesen, anheftungSperrt } from "./anheften.mjs";
import { verteilungAufwand, verteilungVorbereiten, verteilungBewerten, nachtZaehlen, nachtAm } from "./verteilung.mjs";
import { mitTagesdatum } from "./zeit.mjs";
import { tageswunschAufwand, tageswunschVorbereiten, tageswunschAn, tageswunschReihung, tageswunschZaehlwerte } from "./wunsch.mjs";
import { kleingruppeK } from "../kleingruppe.mjs";

/** Änderungstypen (erster Wurf: nur Ersetzen). */
export const VERBESSERN_TYPEN = Object.freeze(["ersetzen", "tauschen", "verschieben"]);
/** Rangfolge des Vergleichs (kleinerer Index geht vor; Verteilung nur nachgelagert). */
export const VERBESSERN_RANGFOLGE = Object.freeze(["gesetz", "qualifikation", "besetzung", "muss", "soll", "verteilung"]);
/** Stufen, die nie schlechter werden dürfen (auch nicht für eine nachrangige Verbesserung). */
const NIE_SCHLECHTER = Object.freeze(["gesetz", "qualifikation", "besetzung", "muss"]);
/** Werteliste der Gründe: Befundarten der Planprüfung, die an einer Einteilung hängen (Gesetz zuerst). */
export const VERBESSERN_GRUENDE = Object.freeze(["abwesend", "sperre", "schutz", "nachweis", "einschraenkung", "ruhezeit", "sonntagsfrei", "ersatzruhe",
  "nachtfolge", "folge", "qualifikation", "fachkraft", "aufgabe"]);
/** Befundarten am Dienst (nicht an einer Person); Ref beginnt mit der Dienstkennung. */
const DIENST_ARTEN = Object.freeze(["qualifikation", "fachkraft", "aufgabe"]);
/** Arten, die eine Ersetzung nicht ändert bzw. die nie sperren (Regelsatz, Entgeltstatus, Angebot der Untersuchung, Urlaubsobergrenze);
    Unterbesetzung zählt über den Rang. Ist-Daten nicht bewertbar ist NICHT neutral (siehe oben). */
const NEUTRALE_ARTEN = Object.freeze(["regelsatz", "entgelt", "arbeitszeitverteilung", "vorsorge", "urlaub", "besetzung", "branche"]);
/** Rechtsstufe je Befundart (A2). Ruhezeit, Sonntagsfrei und Sperre: eigene Regel in stufeVon. Unbekannte Arten: gesetz. */
const STUFE_ART = Object.freeze({ abwesend: "gesetz", schutz: "gesetz", nachweis: "gesetz", einschraenkung: "gesetz", ersatzruhe: "gesetz", pause: "gesetz",
  folge: "muss", nachtfolge: "muss", ueberlappung: "muss", tagesgrenze: "nichtBewertbar" });
const STUFE_ZAHL = Object.freeze({ nichtBewertbar: 1, muss: 1, qualifikation: 2, gesetz: 2 });
/** Was nicht bewertet ist (nie „erfüllt“, nie ein Vorteil); `ausgleichszeitraum` und `wunsch` stehen immer im Ergebnis. */
export const VERBESSERN_NICHT_BEWERTET = Object.freeze(["soll", "verteilung", "ausgleichszeitraum", "wunsch"]);
/**
 * Obergrenzen: Personentage des Monats, Stellen (Tag × Dienst), Konflikte, Änderungen, Versuche je Konflikt, Halbweite der Umgebung;
 * Aufwand und Planbefunde = Obergrenzen des Planers (unverändert: 1 Mio Personenprüfungen, 40 Mio Personentage).
 */
export const VERBESSERN_GRENZE = Object.freeze({ personenTage: 200000, stellen: 20000, konflikte: 500, aenderungen: 500, versuche: 3, umgebungTage: 31,
  aufwand: PLANER_GRENZE.aufwand, planbefund: PLANBEFUND_GRENZE });
/** Explizite DoS-Gesamtobergrenzen bei entkoppelter Einheiten-Partitionierung (analog erfuellungsbericht.mjs BERICHT_GRENZE.planbefundGesamt). */
export const VERBESSERN_AUFWAND_GESAMT = VERBESSERN_GRENZE.aufwand * 10;
export const VERBESSERN_PLANBEFUND_GESAMT = VERBESSERN_GRENZE.planbefund * 10;
export const VERBESSERN_VORGABEN_GESAMT = VORGABEN_WIRKUNG_GRENZE.aufwand * 10;
/** Arbeit einer Planprüfung je Person über die Tage hinaus (Lauf 10 Tage davor, 2 danach; Ersatzruhe je Kalendermonat ± 56 Tage). */
const PRUEF_ZUSCHLAG = 12 + 2 * (31 + 2 * 56);
/** Ersatzruhe: Reichweite, in der ein Tag eine Monatsansicht berühren kann (wie einsatz.mjs: Rand 56 + Feiertagsfrist 55). */
const ERSATZ_REICHWEITE = 56 + 55;

/** Positivliste der Schlüssel des Ergebnisses. */
export const VERBESSERN_SCHLUESSEL = Object.freeze({
  ergebnis: Object.freeze(["ok", "ym", "startwert", "monatFreigegeben", "aenderungen", "konflikte", "konflikteAbgeschnitten", "unveraendert", "mitgeloest",
    "ungeprueft", "angeheftet", "blockiert", "ohneZulaessige", "nichtBewertbar", "datenOffen", "tageOffen", "nichtBewertet", "aufwand"]),
  aenderung: Object.freeze(["typ", "datum", "dienstId", "vonPersonId", "nachPersonId", "grund", "wirkung"]),
  /* Zusätzlich je Typ (ersetzen: keine). */
  zusatz: Object.freeze({ ersetzen: Object.freeze([]), tauschen: Object.freeze(["gegenDienstId"]), verschieben: Object.freeze(["zielDatum"]) }),
  wirkung: Object.freeze(["vorher", "nachher"]),
  aufwand: Object.freeze(["grenze", "verbraucht", "ausgeschoepft", "planbefund"]),
  planbefund: Object.freeze(["grenze", "verbraucht", "ausgeschoepft"]),
  /* Wahlweise im Ergebnis (nur mit Tageswünschen im Monat bzw. bei entkoppelter Einheiten-Partitionierung). */
  wahlweise: Object.freeze(["tageswunsch", "partition"]),
  partition: Object.freeze(["art", "teile", "personen"]),
  tageswunsch: Object.freeze(["status", "grund", "personen", "kleineGruppe", "erfuellt", "nichtErfuellt", "unbekannt", "moechte", "lieberNicht"]),
  wunschart: Object.freeze(["erfuellt", "nichtErfuellt", "unbekannt"]),
});
/** Status der Zählwerte der Tageswünsche. */
const TAGESWUNSCH_STATUS = Object.freeze(["erfuellt", "verletzt", "nicht-bewertbar"]);
const ZAEHLER = Object.freeze(["konflikte", "konflikteAbgeschnitten", "unveraendert", "mitgeloest", "ungeprueft", "angeheftet", "blockiert", "ohneZulaessige",
  "nichtBewertbar"]);

const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
const istKennung = (x) => typeof x === "string" && KENNUNG.test(x);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-\d{2}$/;
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ganz = (x, min, max) => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
const zahlOderNull = (x) => x === null || (typeof x === "number" && Number.isFinite(x) && x >= 0);
/** @param {string} grund @returns {{ ok: false, grund: string }} */
const nein = (grund) => ({ ok: false, grund });
/** @param {string} pruefung @returns {{ ok: false, grund: string, pruefung: string }} */
const passtNicht = (pruefung) => ({ ok: false, grund: "ergebnis_passt_nicht", pruefung });
const monatOk = (ym) => typeof ym === "string" && MONAT.test(ym) && Number(ym.slice(5, 7)) >= 1 && Number(ym.slice(5, 7)) <= 12
  && Number(ym.slice(0, 4)) >= 2000 && Number(ym.slice(0, 4)) <= 2100;
const tagOk = (d) => typeof d === "string" && TAG.test(d) && monatOk(d.slice(0, 7)) && Number(d.slice(8, 10)) >= 1
  && Number(d.slice(8, 10)) <= dim_(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1);

/** Betrieb mit den Feldern, die Planprüfung, Besetzung und Ersatzsuche lesen; keine gefilterte Sicht (kein Betriebsstand). */
const betriebOk = (m) => istObjekt(m) && Array.isArray(m.personen) && Array.isArray(m.dienstarten) && Array.isArray(m.abwesenheiten)
  && istObjekt(m.einstellungen) && istObjekt(m.abweichungen) && Array.isArray(m.qualifikationen) && Array.isArray(m.einheiten)
  && !hat(m, "sichtEntwuerfe") && !hat(m, "sichtIstDaten")
  && m.personen.every((p) => istObjekt(p) && p.id !== undefined && p.id !== null && Array.isArray(p.qualifikationen))
  && m.dienstarten.every((d) => istObjekt(d) && d.id !== undefined && d.id !== null);

/**
 * Vergleicht zwei Rangvektoren streng in VERBESSERN_RANGFOLGE: < 0, wenn a besser ist. Eine nicht bewertete Stufe (null) auf einer
 * Seite beendet den Vergleich ohne Entscheidung (0): sie macht nichts besser, und was hinter ihr läge, zählt nicht.
 * @param {Record<string, number | null>} a @param {Record<string, number | null>} b
 */
export function verbessernRangVergleich(a, b) {
  for (const k of VERBESSERN_RANGFOLGE) {
    const x = a[k], y = b[k];
    if (x === null || y === null || x === undefined || y === undefined) return 0;
    if (x !== y) return x - y;
  }
  return 0;
}
/** Behalten-Regel: keine verbindliche Stufe schlechter UND strikt besser. */
const besserOhneVerschlechterung = (nachher, vorher) => NIE_SCHLECHTER.every((k) => typeof nachher[k] === "number" && typeof vorher[k] === "number" && nachher[k] <= vorher[k])
  && verbessernRangVergleich(nachher, vorher) < 0;

/* ---------- Prüfstand: Ruhezeit mindestens 11 h ---------- */
/* Dieselbe Grenze wie jede andere Ruhezeitprüfung (ruhezeitWirksam, regelwerk.mjs): max(11, Einstellung), fehlend oder
   ungültig (auch über 24 h) 11. */
const ruheStreng = (e) => ruhezeitWirksam(e && e.ruhezeit);
/** Prüfstand des Bestands: ruhezeit = max(11, Einstellung); sonst unverändert (eigenes Objekt). */
const pruefstand = (m) => ({ ...m, einstellungen: { ...m.einstellungen, ruhezeit: ruheStreng(m.einstellungen) } });
const gesetzStaende = new WeakMap();
/** Derselbe Stand mit ruhezeit = 11 (Grenze des Gesetzes), um Ruhezeitbefunde unter 11 h zu erkennen; ist die Einstellung 11, derselbe. */
function gesetzStand(x) {
  if (x.einstellungen.ruhezeit === RUHEZEIT_GESETZ) return x;
  let g = gesetzStaende.get(x);
  if (!g) { g = { ...x, einstellungen: { ...x.einstellungen, ruhezeit: RUHEZEIT_GESETZ } }; gesetzStaende.set(x, g); }
  return g;
}

/** Rechtsstufe eines Befunds (A2): "gesetz" | "muss" | "qualifikation" | "nichtBewertbar" | null (neutral oder nur Hinweis). */
function stufeVon(b, gesetzRuhe) {
  if (!b || NEUTRALE_ARTEN.includes(b.art) || b.art === "istdaten") return null;
  if (DIENST_ARTEN.includes(b.art)) return b.schwere === "danger" || b.schwere === "warn" ? "qualifikation" : null;
  if (b.art === "tagesgrenze") return "nichtBewertbar";
  if (b.schwere !== "danger" && b.schwere !== "warn") return null;
  if (b.art === "ruhezeit") return gesetzRuhe.has(String(b.id)) ? "gesetz" : "muss";
  if (b.art === "sonntagsfrei" || b.art === "sperre") return b.schwere === "danger" ? "gesetz" : "muss";
  return hat(STUFE_ART, b.art) ? STUFE_ART[b.art] : "gesetz";
}
/** Befunde eines Stands über [a, b] mit Rechtsstufe; dazu, ob Ist-Daten nicht bewertbar sind. */
function befundeMitStufe(x, a, b) {
  const liste = pruefen(x, a, b);
  const g = gesetzStand(x);
  const gesetzRuhe = new Set((g === x ? liste : pruefen(g, a, b)).filter((y) => y.art === "ruhezeit").map((y) => String(y.id)));
  const out = [];
  let istOffen = false;
  for (const y of liste) {
    if (y.art === "istdaten") { istOffen = true; continue; }
    const s = stufeVon(y, gesetzRuhe);
    if (s) out.push({ b: y, s });
  }
  return { liste: out, istOffen };
}
/** Vereinigt zwei Befundlisten (Umgebung und Prüfzeitraum) ohne Dubletten nach Kennung (B3: Kennungen hängen am Zeitraum). */
function vereint(x, y) {
  const k = new Map();
  for (const e of [...x.liste, ...y.liste]) { const id = String(e.b.id); if (!k.has(id) || STUFE_ZAHL[e.s] > STUFE_ZAHL[k.get(id).s]) k.set(id, e); }
  return { liste: [...k.values()], istOffen: x.istOffen || y.istOffen };
}
/** Karte Kennung → Stufenzahl. */
const befundKarte = (bs) => { const k = new Map(); for (const { b, s } of bs.liste) k.set(String(b.id), Math.max(k.get(String(b.id)) || 0, STUFE_ZAHL[s])); return k; };
/** Gibt es in `nachher` einen Befund, den es in `vorher` nicht oder nur in niedrigerer Stufe gab? */
const neuerBefund = (vorher, nachher) => { for (const [id, s] of nachher) if (!vorher.has(id) || vorher.get(id) < s) return true; return false; };
const amDienst = (b) => DIENST_ARTEN.includes(b.art);
/** Vorher-Befunde eines Konflikts (Umgebung [a, b] und Prüfzeitraum), gerechnet erst beim ersten Gebrauch: besteht keine Möglichkeit die
    Vorprüfungen oder reicht die Grenze nicht mehr, braucht sie niemand. Angemeldet (und als gerechnet vermerkt) wird unabhängig davon. */
function vorherBefunde(stand, a, b, von, bis) {
  let bs = null;
  return () => bs || (bs = vereint(befundeMitStufe(stand, a, b), befundeMitStufe(stand, von, bis)));
}
/** Passt ein Befund zur Einteilung (Person am Tag bzw. ihr Dienst am Tag)? */
const passtZu = (b, pid, d, daId) => b.datum === d && (amDienst(b) ? String(b.ref) === String(daId) || String(b.ref).startsWith(`${daId}|`) : b.personId === pid);
/** Kennungen der Befunde des Grunds an der Einteilung im Prüfzeitraum [von, bis] (B3: derselbe Zeitraum wie die Auslösung). */
const ausloeserIds = (x, von, bis, grund, pid, d, daId) => [...new Set(befundeMitStufe(x, von, bis).liste
  .filter(({ b }) => b.art === grund && passtZu(b, pid, d, daId)).map(({ b }) => String(b.id)))];

/** Umgebung einer Änderung am Tag d: d ± R (R aus maxFolge, maxNachtFolge, mindestens 7, höchstens umgebungTage), dazu die ganze Kalenderwoche. */
function umgebung(m, d) {
  const e = m.einstellungen || {};
  const mfLage = maxFolgeLage(e.maxFolge);
  const mnfLage = maxNachtFolgeLage(e.maxNachtFolge);
  const r = Math.min(VERBESSERN_GRENZE.umgebungTage, Math.max(7, (mfLage.gueltig ? /** @type {number} */ (mfLage.wert) : 0) + 1, (mnfLage.gueltig ? /** @type {number} */ (mnfLage.wert) : 0) + 1));
  const mo = montag(d);
  const a = addDays(d, -r) < mo ? addDays(d, -r) : mo;
  const b = addDays(d, r) > addDays(mo, 6) ? addDays(d, r) : addDays(mo, 6);
  return { a, b, r };
}
const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;

/** Rangvektor eines Stands über die Umgebung [a, b] mit den Vorgabenbefunden der betroffenen Einteilung (`vb`) und der Verteilung. */
function rangUmgebung(stand, bs, a, b, vb, vtSumme) {
  let gesetz = 0, qualifikation = 0, muss = 0, luecke = 0;
  for (const { s } of bs.liste) { if (s === "gesetz") gesetz++; else if (s === "qualifikation") qualifikation++; else if (s === "muss") muss++; }
  for (let t = a; t <= b; t = addDays(t, 1)) for (const e of Object.values(besetzung(stand, t))) luecke += Math.max(0, -e.diff);
  return { gesetz, qualifikation, besetzung: luecke, muss: muss + vb.muss + vb.offen, soll: vb.offen || vb.sollOffen ? null : vb.soll, verteilung: vtSumme };
}
/** Vorgabenbefunde einer Einsatzprüfung: Muss, Soll, ungeprüft. */
const vorgabenZaehlen = (bef) => ({ muss: bef.filter((x) => x.regel === "vorgabeMuss").length, soll: bef.filter((x) => x.regel === "vorgabeSoll").length,
  offen: bef.filter((x) => x.regel === "vorgabeOffen").length });

/**
 * Kann das Entfernen einer Einteilung eine Zählregel verletzen? Entfernen macht aus dem Tag der Person genau „Dienst X“ → „frei“
 * (Tagesklasse, vorgabenwirkung.mjs tagesklasse: Dienstkennung oder „frei“): die Zahl der Dienste X sinkt um 1, die Zahl der freien Tage
 * steigt um 1, alle anderen Klassen bleiben. Verletzbar sind daher „mindestens“ × Dienst und „höchstens“ × frei. Nicht verletzbar sind nur
 * „höchstens“ × ein bekannter Dienst und „mindestens“ × frei. Jede andere Kombination (unbekanntes Ereignis, unbekannte Richtung) gilt
 * als verletzbar (fail closed).
 */
function zaehlregelWirktBeimEntfernen(m, par) {
  const klein = (x) => String(x === undefined || x === null ? "" : x).trim().toLowerCase();
  const e = klein(par.ereignis);
  /* Zuerst gegen die Dienstarten (Kennung, Kürzel, Name; Review #621 C1): Eine Dienstart namens „Frei“ macht das Ereignis „frei“
     mehrdeutig (Dienst X oder freier Tag) — dann gilt die Regel als verletzbar (fail closed). */
  const dienst = e !== "" && m.dienstarten.some((da) => [da.id, da.kurz, da.name].some((x) => x !== undefined && x !== null && x !== "" && klein(x) === e));
  const frei = e === "frei";
  if (dienst && frei) return true;
  if (par.richtung === "hoechstens" && dienst) return false;
  if (par.richtung === "mindestens" && frei) return false;
  return true;
}

/**
 * Kann das Entfernen einer Einteilung eine Musterregel verletzen? Entfernen macht aus einem Tag „Dienst X“ → „frei“. Nicht verletzbar, wenn
 * „frei“ in keiner Klassenliste steht, die Freiklasse die übliche ist (keine eigene) und keine Dienstart „Frei“ heißt: verbotene Folge
 * (kein neues Paar), Montag frei (weniger Auslöser, ein freier Montag erfüllt), höchstens in Folge mit höchstens EINEM freien Tag danach
 * (Blöcke werden nur kürzer; der entfernte Tag ist selbst der freie Tag nach dem linken Teil). Ab zwei freien Tagen danach kann ein Teilen
 * des Blocks einen neuen Verstoß erzeugen. Alles andere (auch unbekannte Form) gilt als verletzbar (fail closed).
 */
function musterregelWirktBeimEntfernen(m, par) {
  const istFrei = (x) => String(x === undefined || x === null ? "" : x).trim().toLowerCase() === "frei";
  const ohneFrei = (l) => Array.isArray(l) && l.length > 0 && l.every((x) => typeof x === "string" && x !== "" && !istFrei(x));
  if (m.dienstarten.some((da) => [da.id, da.kurz, da.name].some(istFrei))) return true;
  if (par.art === "verbotenFolge") return !(ohneFrei(par.von) && ohneFrei(par.dann));
  if (!(par.frei === undefined || par.frei === "" || par.frei === "frei") || !ohneFrei(par.klassen)) return true;
  if (par.art === "montagFrei") return false;
  return !(par.art === "hoechstensFolge" && [undefined, 0, 1].includes(par.danachFrei));
}

/**
 * Kann das Entfernen einer Einteilung am Tag d eine Blockregel verletzen? Eine Blockregel (regelbaukasten-erweitert.mjs) prüft
 * ausschließlich die in `wochentage` (0 = Montag … 6 = Sonntag, mindestens zwei verschiedene ganze Zahlen 0–6) genannten Wochentage
 * jeder Woche. Liegt `dow(d)` sicher nicht darin, berührt das Entfernen keinen Block (nie verletzbar). Tage innerhalb von `wochentage`
 * bleiben fail closed verletzbar (einseitiges Freisetzen kann den Block aufspalten; andere Blocktage könnten in derselben Runde geändert
 * werden), ebenso fehlende/ungültige `wochentage` oder ein ungültiger Tag.
 */
function blockregelWirktBeimEntfernen(par, d) {
  if (!tagOk(d)) return true;
  const wt = par.wochentage;
  if (!Array.isArray(wt) || wt.length < 2 || wt.some((x) => !Number.isInteger(x) || x < 0 || x > 6) || new Set(wt).size !== wt.length) return true;
  return wt.includes(dow(d));
}

/**
 * Vorgaben, die das ENTFERNEN einer Einteilung der Person p am Tag d verletzen können (A1; vorgabenwirkung meldet nur, was eine Einteilung
 * herbeiführt): Zählregel (außer „höchstens“ × Dienst und „mindestens“ × frei), Blockregel (siehe blockregelWirktBeimEntfernen),
 * Musterregel (siehe musterregelWirktBeimEntfernen). Übergangsweise fail closed: Fenster und Geltung werden nur ausgeschlossen,
 * wenn sie d bzw. p sicher nicht treffen (gültig ab/bis, Ausnahmen, Geltung Personen/Einheit); sonst gilt die Vorgabe als wirkend.
 * @returns {{ muss: boolean, soll: boolean }}
 */
export function entfernenVorgaben(m, p, d) {
  let muss = false, soll = false;
  for (const v of aktiveVorgaben(m.vorgaben)) {
    const par = istObjekt(v.parameter) ? v.parameter : {};
    if (!((v.regelart === "blockregel" && blockregelWirktBeimEntfernen(par, d))
      || (v.regelart === "musterregel" && musterregelWirktBeimEntfernen(m, par))
      || (v.regelart === "zaehlregel" && zaehlregelWirktBeimEntfernen(m, par)))) continue;
    if ((v.gueltigAb && d < v.gueltigAb) || (v.gueltigBis && d > v.gueltigBis)) continue;   // leer = unbegrenzt (vorgabenwirkung.mjs)
    const aus = istObjekt(v.ausnahmen) ? v.ausnahmen : {};
    if (Array.isArray(aus.personen) && aus.personen.map(String).includes(String(p.id))) continue;
    const g = istObjekt(v.geltung) ? v.geltung : {};
    if (g.art === "personen" && Array.isArray(g.personen) && !g.personen.map(String).includes(String(p.id))) continue;
    if (g.art === "einheit" && Array.isArray(g.einheiten) && !g.einheiten.map(String).includes(String(einheitAm(p, d)))) continue;
    if (v.staerke === "muss") muss = true; else if (v.staerke === "soll") soll = true;
  }
  return { muss, soll };
}

/** Monatsansichten, deren Ersatzruhe-Rechnung den Tag d lesen kann (wie einsatz.mjs: d ± 111 Tage). */
function monateUm(d) {
  const l = [];
  let f = `${addDays(d, -ERSATZ_REICHWEITE).slice(0, 7)}-01`;
  const ende = addDays(d, ERSATZ_REICHWEITE);
  while (f <= ende) { const [y, mo] = f.split("-").map(Number); const bis = `${f.slice(0, 7)}-${pad(dim_(y, mo - 1))}`; l.push([f, bis]); f = addDays(bis, 1); }
  return l;
}
/** B6: Entfernen der Einteilung von p darf in keiner Monatsansicht um d eine Ersatzruhe-Lücke erzeugen (Zuordnung verschiebt sich). */
export function ersatzruheEntfernenOk(vorher, nachher, p, d) {
  const aV = sonntagsArbeit(vorher, p), aN = sonntagsArbeit(nachher, p);
  for (const [f, l] of monateUm(d)) {
    const alt = new Set(ersatzruheBefunde(vorher, p, f, l, aV).map((b) => b.datum));
    if (ersatzruheBefunde(nachher, p, f, l, aN).some((b) => !alt.has(b.datum))) return false;
  }
  return true;
}

/** Was eine Änderung entfernt und was sie setzt (je { personId, datum, dienstId }); aus beidem folgen die berührten Schlüssel. */
function schritte(x) {
  const von = { personId: x.vonPersonId, datum: x.datum, dienstId: x.dienstId };
  if (x.typ === "tauschen") return { entfernt: [von, { personId: x.nachPersonId, datum: x.datum, dienstId: x.gegenDienstId }],
    setzt: [{ personId: x.nachPersonId, datum: x.datum, dienstId: x.dienstId }, { personId: x.vonPersonId, datum: x.datum, dienstId: x.gegenDienstId }] };
  return { entfernt: [von], setzt: [{ personId: x.nachPersonId, datum: x.typ === "verschieben" ? x.zielDatum : x.datum, dienstId: x.dienstId }] };
}
const schluesselVon = (e) => `${e.personId}|${e.datum}`;
/** Abweichungen nach dem Entfernen (alles Entfernte „-“) und, wenn gesetzt, nach dem Setzen; eigenes Objekt. */
const nachSchritten = (ab, entfernt, setzt = []) => ({ ...ab, ...Object.fromEntries(entfernt.map((e) => [schluesselVon(e), "-"])),
  ...Object.fromEntries(setzt.map((e) => [schluesselVon(e), e.dienstId])) });
/** Abweichungen nach allen Änderungen einer Liste (nur gerechnet, für Zählungen wie das Plan-Gutachten); die Eingabe bleibt unverändert. */
export const verbesserungAnwenden = (abweichungen, liste) => liste.reduce((ab, x) => { const s = schritte(x); return nachSchritten(ab, s.entfernt, s.setzt); }, { ...abweichungen });
/**
 * Verschieben (wie im Planer: auf eine OFFENE Stelle): am Quelltag ist der Dienst nachweislich überbesetzt (Bedarf festgelegt und größer 0,
 * mehr Personen als nötig), am Zieltag fehlt ihm jemand. Ohne festgelegten Bedarf wird nie verschoben.
 */
function verschiebbar(stand, daId, d, ziel) {
  const q = besetzung(stand, d)[daId], z = besetzung(stand, ziel)[daId];
  return !q.bedarfOffen && !z.bedarfOffen && q.soll > 0 && q.diff > 0 && z.diff < 0;
}
/** Lücke eines Diensts an einem Tag: fehlende Personen und fehlende Qualifikationen. */
const dienstLuecke = (e) => Math.max(0, -e.diff || 0) + (e.qual || []).reduce((s, q) => s + Math.max(0, q.noetig - q.ist), 0);
/** Fehlende Personen gegen den Bedarf einer Einheit; ohne hinterlegten Bedarf (soll null) keine Lücke. */
const einheitLuecke = (e) => (e.soll === null ? 0 : Math.max(0, -e.diff));
/** Ist ein Bedarf je Einheit hinterlegt (E-15), darf an keinem der Tage in einer Einheit eine Lücke wachsen: betriebsweit gleich kann in
 *  einer Einheit oder an einem Standort jemand fehlen. */
const einheitenHalten = (vorher, nachher, tage) => tage.every((d) => bereichsEinheiten(vorher).filter((e) => einheitHatBedarf(vorher, e.id)).every((e) => {
  const x = besetzungEinheit(vorher, e.id, d), y = besetzungEinheit(nachher, e.id, d);
  return Object.keys(x).every((k) => einheitLuecke(y[k]) <= einheitLuecke(x[k]));
}));
/** Kein Dienst an keinem der Tage schlechter besetzt, auch nicht je Einheit; ist der Bedarf nicht festgelegt, nicht weniger Personen (nie „egal“). */
const besetzungHaelt = (vorher, nachher, tage) => tage.every((d) => {
  const a = besetzung(vorher, d), b = besetzung(nachher, d);
  return Object.keys(a).every((k) => dienstLuecke(b[k]) <= dienstLuecke(a[k]) && !(a[k].bedarfOffen && b[k].anzahl < a[k].anzahl));
}) && einheitenHalten(vorher, nachher, tage);
/** Zieltage einer Verschiebung: dieselbe Kalenderwoche und derselbe Monat, nach heute; nächster Tag zuerst. */
function zieltage(d, heute) {
  const mo = montag(d), l = [];
  for (let i = 0; i < 7; i++) { const t = addDays(mo, i); if (t !== d && t > heute && t.slice(0, 7) === d.slice(0, 7)) l.push(t); }
  const abstand = (t) => Math.abs(tageZwischen(d, t) - 1);
  return l.sort((a, b) => abstand(a) - abstand(b) || (a < b ? -1 : 1));
}

/** Eingaben prüfen; null = gültig, sonst Kennung des Grunds. */
function eingabeFehler(m, ym, o) {
  if (!betriebOk(m)) return "betrieb_ungueltig";
  if (!monatOk(ym)) return "monat_ungueltig";
  if (!tagOk(o.heute)) return "heute_ungueltig";
  if (o.startwert !== undefined && !ganz(o.startwert, 0, 4294967295)) return "startwert_ungueltig";
  if (o.aufwand !== undefined && !ganz(o.aufwand, 0, VERBESSERN_GRENZE.aufwand)) return "aufwand_ungueltig";
  if (o.planbefundAufwand !== undefined && !ganz(o.planbefundAufwand, 0, VERBESSERN_GRENZE.planbefund)) return "aufwand_ungueltig";
  if (o.vorgabenAufwand !== undefined && !ganz(o.vorgabenAufwand, 0, VORGABEN_WIRKUNG_GRENZE.aufwand)) return "aufwand_ungueltig";
  return null;
}

/** Kosten der Schlussprüfung für n Änderungen: zwei Planprüfungen (je mit Gesetzesstand) der vereinigten Umgebung und des Prüfzeitraums,
    je Änderung Nachprüfung (P + 1 + 2 W, Bestandspersonen 2 P) und Besetzung des Tags. `staende`: Planprüfungen je Stand
    (2 = mit eigenem Gesetzesstand, auch die pauschale Anmeldung; 1 = derselbe Stand). */
const schlussKosten = (P, L, W, n, staende = 2) => 4 * staende * P * (L + PRUEF_ZUSCHLAG) + n * (4 * P + 1 + 2 * W);
/** Kosten je Planprüfung einer Umgebung mit L Tagen (mit Gesetzesstand: doppelt). */
const pruefKosten = (P, L, staende = 2) => staende * P * (L + PRUEF_ZUSCHLAG);
/** Planprüfungen je Stand, wie gesetzStand sie ausführt. */
const staendeVon = (m) => (ruheStreng(m.einstellungen) === RUHEZEIT_GESETZ ? 1 : 2);

/** Erster Tag des Monats NACH heute (heute selbst nie: Dienst kann begonnen/gestempelt sein); null, wenn keiner. */
const ersterTag = (tage, heute) => tage.find((d) => d > heute) || null;

/**
 * Zustand eines Ergebnisses für Oberfläche und Protokoll (ein Wert, beide lesen ihn):
 * `gefunden` mindestens eine Änderung; `kein-tag` kein Tag nach heute; `unvollstaendig` nicht alles untersucht oder nicht bewertbar;
 * `blockiert` Konflikte, die der Planer nicht ändern darf oder kann (angeheftet, Muss-Vorgabe); `keine-zulaessige` für jeden Konflikt
 * nachweislich niemand einsetzbar; `ohne-verbesserung` in den Suchgrenzen untersucht, keine Änderung besser (keine Optimalitätsaussage).
 * @param {any} r Ergebnis von planVerbessern (ok: true)
 */
export function ergebnisArtVon(r) {
  if (r.aenderungen.length) return "gefunden";
  if (!r.tageOffen) return "kein-tag";
  if (r.ungeprueft + r.konflikteAbgeschnitten > 0 || r.nichtBewertbar > 0 || r.datenOffen || (r.konflikte > 0 && r.aufwand.ausgeschoepft)) return "unvollstaendig";
  if (r.blockiert > 0) return "blockiert";
  return r.konflikte > 0 && r.ohneZulaessige === r.konflikte ? "keine-zulaessige" : "ohne-verbesserung";
}

/**
 * Begutachtet den Plan eines Monats und schlägt Ersetzungen mit Grund vor (Engine-Stufe). Rein, deterministisch, wirft nie.
 * Ergebnis nur für Leitung/Planung (Personenkennungen, personenbeziehbare Zählwerte und Gründe).
 * @param {any} m Betrieb (Bestand) @param {string} ym Monat JJJJ-MM
 * @param {{ heute: string, startwert?: number, aufwand?: number, planbefundAufwand?: number, vorgabenAufwand?: number }} opt
 *   `heute`: heutiger Betriebstag JJJJ-MM-TT (heute und Tage davor werden nie geändert)
 * @returns {{ ok: false, grund: string, pruefung?: string } | { ok: true, ym: string, startwert: number, monatFreigegeben: boolean,
 *   aenderungen: any[], konflikte: number, konflikteAbgeschnitten: number, unveraendert: number, mitgeloest: number, ungeprueft: number,
 *   angeheftet: number, blockiert: number, ohneZulaessige: number, nichtBewertbar: number, datenOffen: boolean, tageOffen: boolean,
 *   nichtBewertet: string[], aufwand: any, tageswunsch?: any }}
 */
/** Prüft fail-closed, ob `m` im Monat `ym` samt Umgebung für planVerbessern / Abgleich / Nachrechnung entkoppelt nach Einheiten zerlegbar ist. */
function verbessernPartitionPruefen(m, ym, tage, aufwandOpt) {
  if (!istObjekt(m) || !istObjekt(m.einstellungen) || !Array.isArray(m.dienstarten) || !Array.isArray(m.personen)) return null;
  const uStart = umgebung(m, tage[0]).a;
  const uEnde = umgebung(m, tage[tage.length - 1]).b;
  const archiviert = new Set();
  for (const d of m.dienstarten) {
    if (!d || d.archiviert !== true) continue;
    archiviert.add(String(d.id));
    if (istObjekt(d.mindest) && Object.values(d.mindest).some((w) => typeof w === "number" && w > 0)) return null;
    if (istObjekt(d.mindestQual) && Object.values(d.mindestQual).some((w) => typeof w === "number" && w > 0)) return null;
  }
  if (archiviert.size && istObjekt(m.abweichungen)) {
    for (const [k, v] of Object.entries(m.abweichungen)) {
      if (k.length < 11) continue;
      const tag = k.slice(-10);
      if (tag >= uStart && tag <= uEnde && archiviert.has(String(v))) return null;
    }
  }
  for (const p of m.personen) {
    if (!p || !Array.isArray(p.zugehoerigkeit)) continue;
    for (const z of p.zugehoerigkeit) {
      if (!istObjekt(z)) return null;
      if (typeof z.ab === "string" && z.ab > uStart && z.ab <= uEnde) return null;
    }
  }
  const angeboten = m.dienstarten.filter((d) => !(d && d.archiviert === true));
  const opt = { ...(aufwandOpt !== undefined ? { aufwand: aufwandOpt } : {}), einsatzFenster: { von: uStart, bis: uEnde } };
  const part = einheitenPartitionPruefen(m, ym, tage, opt, angeboten, PLANER_STANDARD.aufwand);
  if (!part) return null;
  /* Fail-closed: keine Person (z. B. in einer Einheit ausschließlich mit imSchichtdienst === false) darf aus der Partition fallen. */
  const personenInTeilen = part.teile.reduce((s, t) => s + t.personen.length, 0);
  if (personenInTeilen !== m.personen.length) return null;
  return part;
}

/** Ordnet Personenkennungen eindeutig ihrem Teilbetrieb zu; null bei Dubletten. */
function personZuTeilMap(part) {
  const map = new Map();
  for (let i = 0; i < part.teile.length; i++) {
    for (const p of part.teile[i].personen) {
      const pid = String(p.id);
      if (map.has(pid)) return null;
      map.set(pid, i);
    }
  }
  return map;
}

/** Monatstage JJJJ-MM-TT. */
function monatsTage(ym) {
  const j = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const nTage = dim_(j, mo - 1);
  const tage = [];
  for (let t = 1; t <= nTage; t++) tage.push(`${ym}-${pad(t)}`);
  return tage;
}

/** Aggregiert Tageswunsch-Zählwerte über disjunkte Teilbetriebe ohne Kleingruppen-Zahlen zu enthüllen. */
function tageswunschZusammenfassen(liste, m) {
  if (!liste.length) return null;
  let personen = 0, erfuellt = 0, nichtErfuellt = 0, unbekannt = 0;
  const moechte = { erfuellt: 0, nichtErfuellt: 0, unbekannt: 0 };
  const lieberNicht = { erfuellt: 0, nichtErfuellt: 0, unbekannt: 0 };
  for (const t of liste) {
    personen += t.personen;
    if (!hat(t, "erfuellt")) return { status: "nicht-bewertbar", ...(t.grund ? { grund: t.grund } : {}), personen: liste.reduce((s, x) => s + x.personen, 0) };
    if (t.kleineGruppe === true) return { status: "nicht-bewertbar", grund: "kleine_gruppe", personen: liste.reduce((s, x) => s + x.personen, 0) };
    erfuellt += t.erfuellt; nichtErfuellt += t.nichtErfuellt; unbekannt += t.unbekannt;
    moechte.erfuellt += t.moechte.erfuellt; moechte.nichtErfuellt += t.moechte.nichtErfuellt; moechte.unbekannt += t.moechte.unbekannt;
    lieberNicht.erfuellt += t.lieberNicht.erfuellt; lieberNicht.nichtErfuellt += t.lieberNicht.nichtErfuellt; lieberNicht.unbekannt += t.lieberNicht.unbekannt;
  }
  const klein = personen < kleingruppeK(m);
  const z = (x) => (klein ? null : x);
  const art = (a) => ({ erfuellt: z(a.erfuellt), nichtErfuellt: z(a.nichtErfuellt), unbekannt: z(a.unbekannt) });
  return {
    status: nichtErfuellt > 0 ? "verletzt" : !unbekannt && erfuellt > 0 ? "erfuellt" : "nicht-bewertbar",
    personen,
    ...(klein ? { kleineGruppe: true } : {}),
    erfuellt: z(erfuellt), nichtErfuellt: z(nichtErfuellt), unbekannt: z(unbekannt),
    moechte: art(moechte), lieberNicht: art(lieberNicht),
  };
}

export function planVerbessern(m, ym, opt) {
  try {
    const o = istObjekt(opt) ? opt : {};
    const f = eingabeFehler(m, ym, o);
    if (f) return nein(f);
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen_unlesbar");
    if (monatAbgeschlossen(m, ym)) return nein("monat_abgeschlossen");
    return mitTagesdatum(o.heute, () => {
      const tage = monatsTage(ym);
      const part = verbessernPartitionPruefen(m, ym, tage, o.aufwand);
      if (part) return verbessernPartitioniertRechnen(m, ym, o, anh, part, tage);
      return verbessernRechnen(m, ym, o, anh);
    });
  } catch {
    return nein("fehler");
  }
}

/**
 * Führt planVerbessern deterministisch über entkoppelte Einheiten (P0-A) aus und prüft das Gesamtergebnis
 * fail-closed via abgleichRechnen. Keine Einträge werden still abgeschnitten; globale DoS-Grenzen bleiben wirksam.
 */
function verbessernPartitioniertRechnen(m, ym, o, anh, part, tage) {
  const nTage = tage.length;
  const P = Math.max(1, m.personen.length);
  if (P * nTage > VERBESSERN_GRENZE.personenTage || m.dienstarten.length * nTage > VERBESSERN_GRENZE.stellen) return nein("aufwand");
  const startwert = o.startwert === undefined ? PLANER_STANDARD.startwert : o.startwert;
  const grenzeJeTeil = o.aufwand === undefined ? PLANER_STANDARD.aufwand : o.aufwand;
  const pbGrenzeJeTeil = o.planbefundAufwand === undefined ? PLANBEFUND_GRENZE : o.planbefundAufwand;
  const vorgabenAufwand = o.vorgabenAufwand === undefined ? VORGABEN_WIRKUNG_GRENZE.aufwand : o.vorgabenAufwand;
  const nTeile = part.teile.length;
  const grenzeGesamt = Math.min(nTeile * grenzeJeTeil, VERBESSERN_AUFWAND_GESAMT);
  const pbGrenzeGesamt = Math.min(nTeile * pbGrenzeJeTeil, VERBESSERN_PLANBEFUND_GESAMT);
  /* vorgabenAufwand gilt je entkoppeltem Teilbetrieb und ist über alle Partitionen hart auf VERBESSERN_VORGABEN_GESAMT begrenzt. */
  const teilVorgabenAufwand = Math.min(vorgabenAufwand, Math.floor(VERBESSERN_VORGABEN_GESAMT / nTeile));
  const von = ersterTag(tage, o.heute);
  const freigegeben = freigegebeneMonate(m).has(ym);
  if (!von) {
    return {
      ok: true, ym, startwert, monatFreigegeben: freigegeben, aenderungen: [],
      konflikte: 0, konflikteAbgeschnitten: 0, unveraendert: 0, mitgeloest: 0,
      ungeprueft: 0, angeheftet: 0, blockiert: 0, ohneZulaessige: 0, nichtBewertbar: 0,
      datenOffen: false, tageOffen: false, nichtBewertet: ["ausgleichszeitraum", "wunsch"],
      aufwand: { grenze: grenzeGesamt, verbraucht: 0, ausgeschoepft: false, planbefund: { grenze: pbGrenzeGesamt, verbraucht: 0, ausgeschoepft: false } },
      partition: { art: "einheiten", teile: nTeile, personen: m.personen.length },
    };
  }
  const aenderungen = [];
  const twListe = [];
  let twVorhanden = false, twPersonen = 0;
  const nbSet = new Set(["ausgleichszeitraum", "wunsch"]);
  let konflikte = 0, konflikteAbgeschnitten = 0, unveraendert = 0, mitgeloest = 0, ungeprueft = 0;
  let angeheftet = 0, blockiert = 0, ohneZulaessige = 0, nichtBewertbar = 0;
  let datenOffen = false, ausgeschoepft = false, pbAusgeschoepft = false;
  let verbrauchtGes = 0, pbVerbrauchtGes = 0;
  let gekappt = false;
  for (let i = 0; i < nTeile; i++) {
    const mTeil = teilBetriebBauen(m, part, i);
    const restAufwand = Math.min(grenzeJeTeil, grenzeGesamt - verbrauchtGes);
    const restPb = Math.min(pbGrenzeJeTeil, pbGrenzeGesamt - pbVerbrauchtGes);
    const r = verbessernRechnen(mTeil, ym, { ...o, aufwand: restAufwand, planbefundAufwand: restPb, vorgabenAufwand: teilVorgabenAufwand }, anh, true);
    if (!r || !r.ok) {
      if (r && r.grund === "aufwand") {
        const globalErschoepft = restAufwand < grenzeJeTeil;
        const gesamtBasis = Number.isInteger(r.basisAufwand) && globalErschoepft ? verbrauchtGes + r.basisAufwand : null;
        return {
          ...nein("aufwand"),
          grundDetail: globalErschoepft ? "aufwand_basis_ueber_grenze" : "teilbetrieb_ueber_grenze",
          ...(gesamtBasis !== null ? { basisAufwand: gesamtBasis } : {}),
          aufwand: {
            grenze: grenzeGesamt, verbraucht: verbrauchtGes, ausgeschoepft: true,
            planbefund: { grenze: pbGrenzeGesamt, verbraucht: pbVerbrauchtGes, ausgeschoepft: pbAusgeschoepft || Boolean(r.aufwand?.planbefund?.ausgeschoepft) },
          },
        };
      }
      return r || nein("fehler");
    }
    verbrauchtGes += r.aufwand.verbraucht;
    pbVerbrauchtGes += r.aufwand.planbefund.verbraucht;
    if (r.aufwand.ausgeschoepft) ausgeschoepft = true;
    if (r.aufwand.planbefund.ausgeschoepft) pbAusgeschoepft = true;
    if (r.datenOffen) datenOffen = true;
    for (const k of r.nichtBewertet) nbSet.add(k);
    if (r.tageswunsch) { twVorhanden = true; twPersonen += r.tageswunsch.personen; }
    konflikte += r.konflikte;
    konflikteAbgeschnitten += r.konflikteAbgeschnitten;
    if (!gekappt && aenderungen.length + r.aenderungen.length <= VERBESSERN_GRENZE.aenderungen) {
      aenderungen.push(...r.aenderungen);
      if (r.tageswunsch) twListe.push(r.tageswunsch);
      angeheftet += r.angeheftet;
      blockiert += r.blockiert;
      unveraendert += r.unveraendert;
      mitgeloest += r.mitgeloest;
      ungeprueft += r.ungeprueft;
      ohneZulaessige += r.ohneZulaessige;
      nichtBewertbar += r.nichtBewertbar;
    } else {
      gekappt = true;
      ausgeschoepft = true;
      /* r.nichtBewertbar ist bereits Teilmenge von r.unveraendert und wird hier nicht doppelt gezählt. */
      ungeprueft += r.aenderungen.length + r.ungeprueft + r.unveraendert + r.mitgeloest;
    }
  }
  const tw = gekappt
    ? (twVorhanden ? { status: "nicht-bewertbar", grund: "aufwand", personen: twPersonen } : null)
    : tageswunschZusammenfassen(twListe, m);
  const ergebnis = {
    ok: true, ym, startwert, monatFreigegeben: freigegeben, aenderungen,
    konflikte, konflikteAbgeschnitten, unveraendert, mitgeloest, ungeprueft, angeheftet, blockiert,
    ohneZulaessige, nichtBewertbar, datenOffen, tageOffen: true,
    nichtBewertet: VERBESSERN_NICHT_BEWERTET.filter((k) => nbSet.has(k)),
    aufwand: {
      grenze: grenzeGesamt, verbraucht: verbrauchtGes, ausgeschoepft: ausgeschoepft || pbAusgeschoepft,
      planbefund: { grenze: pbGrenzeGesamt, verbraucht: pbVerbrauchtGes, ausgeschoepft: pbAusgeschoepft },
    },
    partition: { art: "einheiten", teile: nTeile, personen: m.personen.length },
    ...(tw ? { tageswunsch: tw } : {}),
  };
  const g = abgleichRechnen(m, ym, ergebnis, o.heute, anh, teilVorgabenAufwand);
  if (!g.ok) return g;
  return ergebnis;
}

/** Neutrale Reihenfolge der Ersatzpersonen (B7): mehr Qualifikationen des Dienstes zuerst, dann Kennung; innerhalb gleicher Zahl um den
    Startwert rotiert (deterministisch, ohne Stundenkonto, Einsprünge, Nächte, Teilzeit, Springer). `wunsch` (wahlweise, Kopf „TAGESWÜNSCHE“):
    ordnet NUR innerhalb gleicher Zahl (stabil) nach dem Tageswunsch des Tags — die Eignung für den Dienst geht immer vor. */
function neutralOrdnen(liste, da, startwert, wunsch = null) {
  const quals = Object.keys(istObjekt(da.mindestQual) ? da.mindestQual : {});
  const zahl = (p) => quals.filter((q) => (p.qualifikationen || []).includes(q)).length;
  const gruppen = new Map();
  for (const p of liste) { const z = zahl(p); if (!gruppen.has(z)) gruppen.set(z, []); gruppen.get(z).push(p); }
  const out = [];
  for (const z of [...gruppen.keys()].sort((a, b) => b - a)) {
    const g = gruppen.get(z).sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
    const s = startwert % g.length;
    const r = [...g.slice(s), ...g.slice(0, s)];
    out.push(...(wunsch ? wunsch(r) : r));
  }
  return out;
}

/** @param {any} m @param {string} ym @param {any} o @param {any} anh @param {boolean} [istTeilbetrieb] @returns {any} */
function verbessernRechnen(m, ym, o, anh, istTeilbetrieb = false) {
  const j = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const nTage = dim_(j, mo - 1);
  const P = Math.max(1, m.personen.length);
  if (P * nTage > VERBESSERN_GRENZE.personenTage || m.dienstarten.length * nTage > VERBESSERN_GRENZE.stellen) return nein("aufwand");
  const startwert = o.startwert === undefined ? PLANER_STANDARD.startwert : o.startwert;
  const grenze = o.aufwand === undefined ? PLANER_STANDARD.aufwand : o.aufwand;
  const pbGrenze = o.planbefundAufwand === undefined ? PLANBEFUND_GRENZE : o.planbefundAufwand;
  const vorgabenAufwand = o.vorgabenAufwand === undefined ? VORGABEN_WIRKUNG_GRENZE.aufwand : o.vorgabenAufwand;
  const tage = []; for (let t = 1; t <= nTage; t++) tage.push(`${ym}-${pad(t)}`);
  const von = ersterTag(tage, o.heute), bis = tage[nTage - 1];
  const freigegeben = freigegebeneMonate(m).has(ym);

  const mfLage = maxFolgeLage(m.einstellungen.maxFolge);
  const W = mfLage.gueltig ? /** @type {number} */ (mfLage.wert) : 0;
  const { r: R } = umgebung(m, `${ym}-01`);
  const Lmax = nTage + 2 * (R + 7);
  const st = staendeVon(m);
  const aenderungen = [];
  /* A: pauschale Anmeldung. G: angemeldet, was gerechnet wird; `gilt`, sobald die pauschale ohne jede Änderung enden würde. */
  const A = { rest: grenze, ausgeschoepft: false };
  const G = { rest: grenze, gilt: false };
  /* Schon geprüfte Umgebungen je Stand (pruefen hält das Ergebnis am Stand). */
  const geprueft = new WeakMap();
  const merken = (stand, a, b) => { const s = geprueft.get(stand); if (s) s.add(`${a}|${b}`); else geprueft.set(stand, new Set([`${a}|${b}`])); };
  const schonGeprueft = (stand, a, b) => geprueft.get(stand)?.has(`${a}|${b}`) === true;
  /** `pauschal`/`genau`: Kosten des Schritts je Anmeldung; `n`: Änderungen der pauschalen Reserve; `gesucht`: in n noch nicht
      enthaltene Änderung dieses Schritts (die genaue Reserve hält sie vorab, weil die Grenze dort knapp wird); `gefunden`: für
      diesen Konflikt steht schon eine Änderung fest (dann liefert die pauschale Anmeldung etwas und bestimmt das Ende). */
  const leisten = (pauschal, genau, n, gesucht, gefunden = false) => {
    if (!G.gilt) {
      if (A.rest - pauschal >= schlussKosten(P, Lmax, W, n)) { A.rest -= pauschal; G.rest -= genau; return true; }
      if (aenderungen.length || gefunden) { A.ausgeschoepft = true; return false; }
      G.gilt = true;
    }
    if (G.rest - genau < schlussKosten(P, Lmax, W, n + gesucht, st)) { A.ausgeschoepft = true; return false; }
    G.rest -= genau; return true;
  };
  const pbHoechst = planbefundAufwandHoechst(m, j);
  const PB = { rest: pbGrenze, ausgeschoepft: false };
  /* `n`: Änderungen, für die die Schlussprüfung reserviert bleibt — die gerade gesuchte eingeschlossen. */
  const pbLeisten = (k, n) => { if (PB.rest - k < 2 * n * pbHoechst) { PB.ausgeschoepft = true; return false; } PB.rest -= k; return true; };
  const aufwandAus = () => ({ grenze, verbraucht: grenze - (G.gilt ? G.rest : A.rest), ausgeschoepft: A.ausgeschoepft || PB.ausgeschoepft,
    planbefund: { grenze: pbGrenze, verbraucht: pbGrenze - PB.rest, ausgeschoepft: PB.ausgeschoepft } });
  if (!von) return { ok: true, ym, startwert, monatFreigegeben: freigegeben, aenderungen: [], konflikte: 0, konflikteAbgeschnitten: 0, unveraendert: 0, mitgeloest: 0,
    ungeprueft: 0, angeheftet: 0, blockiert: 0, ohneZulaessige: 0, nichtBewertbar: 0, datenOffen: false, tageOffen: false,
    nichtBewertet: ["ausgleichszeitraum", "wunsch"], aufwand: aufwandAus() };

  const nPruef = tageZwischen(von, bis);
  if (!leisten(pruefKosten(P, nPruef), pruefKosten(P, nPruef, st), 0, 0)) {
    return {
      ...nein("aufwand"),
      grundDetail: istTeilbetrieb ? "teilbetrieb_ueber_grenze" : (m.personen.length >= PLANER_PARTITION_SCHWELLE ? "monolithisch_nicht_partitionierbar" : "aufwand_basis_ueber_grenze"),
      basisAufwand: pruefKosten(P, nPruef, st) + schlussKosten(P, Lmax, W, 0, st),
      aufwand: aufwandAus(),
    };
  }
  /* Vorher-Stand eines Konflikts (Prüfzeitraum und Umgebung). Der Prüfzeitraum jedes Stands S ist schon gerechnet (S0 oben, sonst
     beim Kandidaten, der S wurde); die Umgebung vielleicht auch. */
  const vorherPauschal = (L) => pruefKosten(P, nPruef) + pruefKosten(P, L);
  const vorherGenau = (stand, a, b, L) => (schonGeprueft(stand, a, b) ? 0 : pruefKosten(P, L, st));
  const dIndex = new Map(m.dienstarten.map((d, i) => [d.id, i]));
  const dienstVon = new Map(m.dienstarten.map((d) => [d.id, d]));
  const dienstVonStr = new Map(m.dienstarten.map((d) => [String(d.id), d]));
  const personVon = new Map(m.personen.map((p) => [p.id, p]));
  const basis = m.abweichungen;
  const S0 = { ...pruefstand(m), abweichungen: { ...basis } };
  const quoteInfo = fachkraftQuoteDienste(S0);
  const kandidaten = new Map();         // Schlüssel → { p, d, da, grund, rangGrund }
  const grundRang = (s, art) => (s === "gesetz" || s === "qualifikation" ? 0 : 1) * VERBESSERN_GRUENDE.length + VERBESSERN_GRUENDE.indexOf(art);
  const vormerken = (p, d, b, s) => {
    const k = `${p.id}|${d}`;
    const w = basis[k];
    const da = dienstVon.get(w);
    if (!da || w === "-") return;
    const t = personTag(S0, p, d);
    /* Einteilung aus `abweichungen` (nicht Schichtfolge, nicht Posten-Ersatz); abwesend: Eintrag steht, zählt aber nicht. */
    if (t.quelle !== "abweichung" || !(t.dienstId === w || (t.abwesenheit && t.dienstId === null))) return;
    const g = grundRang(s, b.art);
    const alt = kandidaten.get(k);
    if (!alt || g < alt.rangGrund) kandidaten.set(k, { p, d, da, grund: b.art, rangGrund: g });
  };
  const erste = befundeMitStufe(S0, von, bis);
  for (const { b, s } of erste.liste) {
    if (s === "nichtBewertbar" || !VERBESSERN_GRUENDE.includes(b.art) || typeof b.datum !== "string" || b.datum < von || b.datum > bis) continue;
    if (amDienst(b)) {
      const daId = String(b.ref).split("|")[0];
      const da = dienstVonStr.get(daId);
      if (!da) continue;
      /* Quote: Konflikt sind nur die Personen ohne Fachkraft-Qualifikation (Kopf „FACHKRAFTQUOTE“). */
      const qi = b.art === "fachkraft" ? quoteInfo.get(da.id) : undefined;
      for (const p of besetzung(S0, b.datum)[da.id].personen) if (!qi || !istFachkraftQuote(S0, p, qi)) vormerken(p, b.datum, b, s);
    } else {
      const p = personVon.get(b.personId);
      if (p && imDienst(p, b.datum)) vormerken(p, b.datum, b, s);
    }
  }
  const alleK = [...kandidaten.values()].sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0) || dIndex.get(x.da.id) - dIndex.get(y.da.id)
    || (String(x.p.id) < String(y.p.id) ? -1 : String(x.p.id) > String(y.p.id) ? 1 : 0));
  const liste = alleK.slice(0, VERBESSERN_GRENZE.konflikte);
  const konflikteAbgeschnitten = alleK.length - liste.length;

  /* Ersatzsuche nur für `moeglich` (Einsatzprüfung); Kontext OHNE Stundenkonten, Einsprünge, Nächte (B7). */
  const ctx = { konten: new Map(), einspruenge: {}, nachtAnzahl: new Map(), median: 0, mittelEinspruenge: 0, nachtMittel: 0,
    vorgabenBudget: neuesVorgabenBudget(vorgabenAufwand), vorgabenAutomatisch: true };
  const pruefOpt = { vorgabenBudget: ctx.vorgabenBudget, vorgabenAutomatisch: true };
  const nachBudget = neuesVorgabenBudget(vorgabenAufwand);
  const vAufwand = verteilungAufwand(m, tage);
  /* Die Verteilung beendet die pauschale Anmeldung nicht: Passt sie nicht, bleibt sie nur unbewertet. */
  const vtPasst = () => (G.gilt ? G.rest - vAufwand >= schlussKosten(P, Lmax, W, 1, st) : A.rest - vAufwand >= schlussKosten(P, Lmax, W, 0));
  let vt = null;
  if (vAufwand && vtPasst()) { if (!G.gilt) A.rest -= vAufwand; G.rest -= vAufwand; vt = verteilungVorbereiten(m, tage, true); }
  else if (vAufwand) A.ausgeschoepft = true;
  const zaehlStand = new WeakMap();
  const vtSumme = (stand, vorStand, d) => {
    if (!vt) return null;
    let z = zaehlStand.get(stand);
    if (!z) {
      const zv = vorStand ? zaehlStand.get(vorStand) : null;
      if (zv) { z = new Map(zv); nachtAm(vorStand, vt, d, z, -1); nachtAm(stand, vt, d, z, 1); } else z = nachtZaehlen(stand, vt);
      zaehlStand.set(stand, z);
    }
    const e = verteilungBewerten(vt, z);
    return e.bewertet ? e.summe : null;
  };

  /* Tageswünsche (Kopf „TAGESWÜNSCHE“): Aufwand vorab wie die Verteilung; reicht er nicht, wirken sie nicht und stehen als „nicht bewertbar“
     im Ergebnis. Ohne Tageswunsch im Monat: nichts (kein Aufwand, kein Feld). Das Gewicht je Person verlässt diese Rechnung nicht. */
  const twAufwand = tageswunschAufwand(m, tage);
  let tw0 = null;
  if (twAufwand) {
    const passt = G.gilt ? G.rest - twAufwand >= schlussKosten(P, Lmax, W, 1, st) : A.rest - twAufwand >= schlussKosten(P, Lmax, W, 0);
    if (passt) { if (!G.gilt) A.rest -= twAufwand; G.rest -= twAufwand; }
    tw0 = tageswunschVorbereiten(m, tage, passt);
  }
  const tw = tw0 && !tw0.status ? tw0 : null;
  /** Reihung von Personen nach dem Tageswunsch des Tags d (nur mit wirkenden Wünschen; sonst null = keine Reihung). */
  const wunschPersonen = (d) => (tw ? (l) => tageswunschReihung(tw, d, l, (q) => q.id) : null);
  /** Reihung der Zieltage einer Verschiebung nach den Tageswünschen der Person (stabil: bei Gleichstand der nächste Tag zuerst). */
  const wunschZieltage = (p, l) => {
    if (!tw || l.length < 2) return l;
    const k = (t) => { const w = tageswunschAn(tw, p.id, t); return !w ? 0 : w.art === "moechte" ? -w.gewicht : w.gewicht; };
    return l.map((t, i) => ({ t, i, k: k(t) })).sort((x, y) => (x.k - y.k) || (x.i - y.i)).map((e) => e.t);
  };
  /* Fachkraftquote (Kopf „FACHKRAFTQUOTE“): Dienstarten mit wirkender Quote; leer = alles wie vorher. */
  const quoteK = (K) => K.grund === "fachkraft" && quoteInfo.has(K.da.id);
  const quoteFehlt = (stand, d, daId) => fachkraftQuoteLuecke(stand, besetzung(stand, d)[daId], quoteInfo.get(daId));
  /** Hält der Dienst w am Tag d seine Quote und seine geforderten Qualifikationen, wenn die Fachkraft q ihn verlässt und p dafür kommt? */
  const tauschHaelt = (stand, d, q, w, p) => {
    const e = besetzung(stand, d)[w];
    if (!e) return false;
    const qi = quoteInfo.get(w);
    if (qi && e.personen.filter((x) => x.id !== q.id && istFachkraftQuote(S0, x, qi)).length + (istFachkraftQuote(S0, p, qi) ? 1 : 0) < Math.ceil(e.anzahl * qi.quote)) return false;
    return (e.qual || []).every((x) => !(qualGueltig(stand, q, x.qid, d) && !qualGueltig(stand, p, x.qid, d) && x.ist - 1 < x.noetig));
  };
  /** Überhang an Fachkräften des Diensts w am Tag d über seine Quote (ohne Quote: unbegrenzt). */
  const fkUeberhang = (stand, d, w) => {
    const qi = quoteInfo.get(w), e = besetzung(stand, d)[w];
    return qi && e ? e.personen.filter((x) => istFachkraftQuote(S0, x, qi)).length - Math.ceil(e.anzahl * qi.quote) : Infinity;
  };
  /** Tag|Dienst → Stand, auf dem die Ersatzsuche für die Quote keine Fachkraft fand. */
  const ohneFkErsatz = new Map();

  let S = S0;
  if (vt) zaehlStand.set(S, nachtZaehlen(S, vt));
  const benutzt = new Set();
  let unveraendert = 0, mitgeloest = 0, ungeprueft = 0, angeheftet = 0, nichtBewertetSoll = false, nichtBewertetVt = !vt;
  const vorgabenLeer = () => ctx.vorgabenBudget.ausgeschoepft || nachBudget.ausgeschoepft;
  const ohneErsatz = [];                // Konflikte ohne Ersetzung: zweiter Durchgang (Tauschen, Verschieben)
  /* Warum ein Konflikt ohne Änderung blieb (Teilmengen von `unveraendert`, nur für die Rückmeldung): `blockiert` angeheftet oder
     Muss-Vorgabe; `nichtBewertbar` eine Möglichkeit ließ sich mangels Ist-Daten nicht bewerten; `ohneZulaessige` nachweislich keine
     Person, kein Tauschpartner und kein Zieltag einsetzbar. */
  let blockiert = 0;
  const keinKandidat = new Set(), keinPartner = new Set(), unbewertbar = new Set();
  let abgebrochen = false;
  for (let i = 0; i < liste.length; i++) {
    const K = liste[i];
    const p = K.p, d = K.d, da = K.da, kp = `${p.id}|${d}`;
    if (anheftungSperrt(anh, p.id, d)) { angeheftet++; blockiert++; unveraendert++; continue; }
    if (!istKennung(p.id) || !istKennung(da.id) || benutzt.has(kp) || S.abweichungen[kp] !== da.id) { unveraendert++; continue; }
    /* A1: wirkende Muss-Vorgabe, die das Entfernen verletzen kann ⇒ keine Änderung; Soll ⇒ Soll nicht bewertet. */
    const ev = entfernenVorgaben(m, p, d);
    if (ev.muss) { blockiert++; unveraendert++; continue; }
    const qK = quoteK(K), qSchl = `${d}|${da.id}`;
    /* Quote schon wieder erreicht (frühere Änderung desselben Diensts): wie ein Konflikt ohne Auslöser, ohne weitere Rechnung. */
    if (qK && quoteFehlt(S, d, da.id) === 0) { if (aenderungen.length) mitgeloest++; else unveraendert++; continue; }
    /* Quote: auf diesem Stand fand der Dienst an dem Tag schon keine Fachkraft als Ersatz ⇒ zweiter Durchgang (Qualifikationstausch). */
    if (qK && ohneFkErsatz.get(qSchl) === S) { unveraendert++; ohneErsatz.push(K); continue; }
    const { a, b } = umgebung(m, d);
    const L = tageZwischen(a, b);
    /* Vorher: Auslöser im Prüfzeitraum, Umgebung, Einsatzprüfung der bestehenden Einteilung, Ersatzsuche, Ersatzruhe von p (B6). */
    const such = P * L + 3 * P + 1;
    if (!leisten(vorherPauschal(L) + such, vorherGenau(S, a, b, L) + such, aenderungen.length, 1) || !pbLeisten(pbHoechst, aenderungen.length + 1)) { ungeprueft = liste.length - i; abgebrochen = true; break; }
    const ausloeser = ausloeserIds(S, von, bis, K.grund, p.id, d, da.id);
    /* B3: nicht auffindbar ohne frühere Änderung ⇒ unveraendert (nie mitgelöst); mit früherer Änderung im selben Zeitraum weg ⇒ mitgelöst. */
    if (!ausloeser.length) { if (aenderungen.length) mitgeloest++; else unveraendert++; continue; }
    const vorBs = vorherBefunde(S, a, b, von, bis);
    merken(S, a, b);
    const ohne = { ...S, abweichungen: { ...S.abweichungen, [kp]: "-" } };
    if (!ersatzruheEntfernenOk(S, ohne, p, d)) { unveraendert++; continue; }
    const vbP = { ...vorgabenZaehlen(hindernisBefunde(ohne, p, d, da, pruefOpt)), sollOffen: ev.soll };
    let vorKarte = null, vorher = null;
    /* E-15: Öffnet das Abgeben in der Einheit der Person eine Lücke, kommt nur Ersatz aus derselben Einheit in Frage (vor den Versuchen). */
    const eP = einsatzEinheitAm(S, p, d);
    const nurEinheit = eP !== null && einheitLuecke(besetzungEinheit(ohne, eP, d)[da.id]) > einheitLuecke(besetzungEinheit(S, eP, d)[da.id]);
    const kand = neutralOrdnen(ersatzVorschlaege(ohne, d, da.id, ctx).filter((x) => x.moeglich && x.person.id !== p.id && istKennung(x.person.id)
      && (!nurEinheit || einsatzEinheitAm(S, x.person, d) === eP)
      && (!qK || istFachkraftQuote(S0, x.person, quoteInfo.get(da.id)))
      && !benutzt.has(`${x.person.id}|${d}`) && !anheftungSperrt(anh, x.person.id, d)
      && (!hat(S.abweichungen, `${x.person.id}|${d}`) || S.abweichungen[`${x.person.id}|${d}`] === "-")).map((x) => x.person), da, startwert, wunschPersonen(d));
    if (!kand.length) { keinKandidat.add(K); if (qK) ohneFkErsatz.set(qSchl, S); }
    let beste = null, versuche = 0, abbruch = false;
    for (const q of kand) {
      if (versuche >= VERBESSERN_GRENZE.versuche) break;
      versuche++;
      const kq = `${q.id}|${d}`;
      const nach = P * L + 3 * P + 1 + 2 * W;
      if (!leisten(pruefKosten(P, nPruef) + pruefKosten(P, L) + nach, pruefKosten(P, nPruef, st) + pruefKosten(P, L, st) + nach, aenderungen.length, 1, !!beste)
        || !pbLeisten(pbHoechst, aenderungen.length + 1)) { abbruch = true; break; }
      const S1 = { ...ohne, abweichungen: { ...ohne.abweichungen, [kq]: da.id } };
      const np = nachpruefen(ohne, S1, [{ personId: q.id, datum: d, dienstId: da.id }], nachBudget, { verdraengungGeprueft: true });
      if (!np.durch) continue;
      if (verdraengt(S, S1, d, new Set([kp, kq]))) continue;
      const nachMon = befundeMitStufe(S1, von, bis);
      const nachBs = vereint(befundeMitStufe(S1, a, b), nachMon);
      merken(S1, a, b);
      if (nachBs.istOffen) { unbewertbar.add(K); continue; }                     // Ist-Daten nicht bewertbar: nichts behaupten
      if (!vorher) { vorKarte = befundKarte(vorBs()); vorher = rangUmgebung(S, vorBs(), a, b, vbP, vtSumme(S, null, d)); }
      if (neuerBefund(vorKarte, befundKarte(nachBs))) continue;
      const nachAus = new Set(nachMon.liste.map(({ b: x }) => String(x.id)));
      if (ausloeser.every((id) => nachAus.has(id))) continue;                   // mindestens ein Befund des Grunds im Prüfzeitraum weg
      const nachher = rangUmgebung(S1, nachBs, a, b, { muss: np.muss, soll: np.soll, offen: np.offenV, sollOffen: ev.soll }, vtSumme(S1, S, d));
      if (vorher.soll === null || nachher.soll === null) nichtBewertetSoll = true;
      if (vorher.verteilung === null || nachher.verteilung === null) nichtBewertetVt = true;
      if (!besserOhneVerschlechterung(nachher, vorher)) continue;
      /* Wahl zwischen Kandidaten: bester Rang; Gleichstand: der erste der neutralen Reihenfolge. */
      if (!beste || verbessernRangVergleich(nachher, beste.nachher) < 0) beste = { q, S1, nachher };
    }
    if (!beste) {
      if (abbruch || vorgabenLeer()) { A.ausgeschoepft = true; ungeprueft = liste.length - i; abgebrochen = true; break; }
      unveraendert++; ohneErsatz.push(K); continue;
    }
    S = beste.S1;
    benutzt.add(kp); benutzt.add(`${beste.q.id}|${d}`);
    aenderungen.push({ typ: "ersetzen", datum: d, dienstId: da.id, vonPersonId: p.id, nachPersonId: beste.q.id, grund: K.grund,
      wirkung: { vorher: { ...vorher }, nachher: { ...beste.nachher } } });
    if (abbruch || vorgabenLeer()) { A.ausgeschoepft = true; ungeprueft = liste.length - i - 1; abgebrochen = true; break; }
  }
  /* Zweiter Durchgang (Tauschen, Verschieben): erst nach allen Ersetzungen, damit er ihnen nie das Budget nimmt. Ein Konflikt, der hier
     nicht (mehr) untersucht wird, bleibt „unveraendert“. */
  let neue = aenderungen.length;        // neu gesetzte Einteilungen (Tausch: zwei), für die Reserve der Schlussprüfung
  const untersucht = new Set();         // Konflikte ohne Ersetzung, die auch hier zu Ende untersucht sind
  for (let i = 0; !abgebrochen && i < ohneErsatz.length; i++) {
    const K = ohneErsatz[i], p = K.p, d = K.d, da = K.da, kp = `${p.id}|${d}`;
    if (benutzt.has(kp) || S.abweichungen[kp] !== da.id) continue;
    const qK = quoteK(K);
    /* Quote schon wieder erreicht: mitgelöst, ohne weitere Rechnung (wie ein Konflikt ohne Auslöser). */
    if (qK && quoteFehlt(S, d, da.id) === 0) { unveraendert--; mitgeloest++; untersucht.add(K); continue; }
    const { a, b } = umgebung(m, d);
    const L = tageZwischen(a, b);
    const such = P * L + P;
    if (!leisten(vorherPauschal(L) + such, vorherGenau(S, a, b, L) + such, neue, 1) || !pbLeisten(pbHoechst, neue)) break;
    const ausloeser = ausloeserIds(S, von, bis, K.grund, p.id, d, da.id);
    if (!ausloeser.length) { unveraendert--; mitgeloest++; untersucht.add(K); continue; }
    const vorBs = vorherBefunde(S, a, b, von, bis);
    merken(S, a, b);
    let vorKarte = null;
    const partnerNeutral = neutralOrdnen(m.personen.filter((q) => {
      const w = S.abweichungen[`${q.id}|${d}`];
      return q.id !== p.id && istKennung(q.id) && !benutzt.has(`${q.id}|${d}`) && !anheftungSperrt(anh, q.id, d)
        && w !== da.id && dienstVon.has(w) && istKennung(w) && personTag(S, q, d).dienstId === w
        /* Qualifikationstausch: nur Fachkräfte, deren Dienst danach Quote und geforderte Qualifikationen hält. */
        && (!qK || (istFachkraftQuote(S0, q, quoteInfo.get(da.id)) && tauschHaelt(S, d, q, w, p)));
    }), da, startwert);
    /* Qualifikationstausch: Dienste mit dem größten Überhang an Fachkräften zuerst (stabil: sonst die neutrale Reihenfolge). */
    const partner = !qK ? partnerNeutral : partnerNeutral.map((q, i2) => ({ q, i2, u: fkUeberhang(S, d, S.abweichungen[`${q.id}|${d}`]) }))
      .sort((x, y) => (x.u === y.u ? x.i2 - y.i2 : y.u - x.u)).map((e) => e.q);
    const moegliche = [
      ...partner.map((q) => ({ typ: "tauschen", datum: d, dienstId: da.id, vonPersonId: p.id, nachPersonId: q.id, grund: K.grund, gegenDienstId: S.abweichungen[`${q.id}|${d}`] })),
      ...wunschZieltage(p, zieltage(d, o.heute)).filter((t) => {
        if (personTag(S, p, d).dienstId !== da.id || !verschiebbar(S, da.id, d, t)) return false;   // abwesend: nichts zu verschieben
        const k = `${p.id}|${t}`;
        return !benutzt.has(k) && !anheftungSperrt(anh, p.id, t) && (!hat(S.abweichungen, k) || S.abweichungen[k] === "-") && imDienst(p, t) && !personTag(S, p, t).dienstId;
      }).map((t) => ({ typ: "verschieben", datum: d, dienstId: da.id, vonPersonId: p.id, nachPersonId: p.id, grund: K.grund, zielDatum: t })),
    ];
    if (!moegliche.length) keinPartner.add(K);
    let beste = null, mittendrin = false;
    const versuche = { tauschen: 0, verschieben: 0 };
    for (const x of moegliche) {
      if (versuche[x.typ] >= VERBESSERN_GRENZE.versuche) continue;
      const { entfernt, setzt } = schritte(x);
      if (entfernt.some((e) => entfernenVorgaben(m, personVon.get(e.personId), e.datum).muss)) continue;
      versuche[x.typ]++;
      const n = setzt.length;
      const nach = P * L + n * (3 * P + 1 + 2 * W);
      if (!leisten(pruefKosten(P, nPruef) + pruefKosten(P, L) + nach, pruefKosten(P, nPruef, st) + pruefKosten(P, L, st) + nach, neue + n, 0, !!beste)
        || !pbLeisten(n * pbHoechst, neue + n)) { abgebrochen = mittendrin = true; break; }
      const ohne = { ...S, abweichungen: nachSchritten(S.abweichungen, entfernt) };
      const S1 = { ...ohne, abweichungen: nachSchritten(S.abweichungen, entfernt, setzt) };
      const beruehrt = new Set([...entfernt, ...setzt].map(schluesselVon));
      const tageX = [...new Set([...entfernt, ...setzt].map((e) => e.datum))];
      const np = nachpruefen(ohne, S1, setzt, nachBudget, { verdraengungGeprueft: true });
      if (!np.durch || tageX.some((t) => verdraengt(S, S1, t, beruehrt)) || !besetzungHaelt(S, S1, tageX)) continue;
      /* Die Nachrechnung prüft jede dieser Änderungen auch für sich allein gegen den Ausgangsstand: eine, die nur dank einer früheren besteht,
         ließe die ganze Liste scheitern. */
      if (aenderungen.length && !besetzungHaelt(S0, { ...S0, abweichungen: nachSchritten(S0.abweichungen, entfernt, setzt) }, tageX)) continue;
      if (entfernt.some((e) => !ersatzruheEntfernenOk(S, S1, personVon.get(e.personId), e.datum))) continue;
      const nachMon = befundeMitStufe(S1, von, bis);
      const nachBs = vereint(befundeMitStufe(S1, a, b), nachMon);
      merken(S1, a, b);
      if (nachBs.istOffen) { unbewertbar.add(K); continue; }
      if (!vorKarte) vorKarte = befundKarte(vorBs());
      if (neuerBefund(vorKarte, befundKarte(nachBs))) continue;
      const nachAus = new Set(nachMon.liste.map(({ b: y }) => String(y.id)));
      if (ausloeser.every((id) => nachAus.has(id))) continue;
      const vb = { muss: 0, soll: 0, offen: 0, sollOffen: false };
      for (const e of entfernt) {
        const pe = personVon.get(e.personId);
        const z = vorgabenZaehlen(hindernisBefunde(ohne, pe, e.datum, dienstVon.get(e.dienstId), pruefOpt));
        vb.muss += z.muss; vb.soll += z.soll; vb.offen += z.offen;
        if (entfernenVorgaben(m, pe, e.datum).soll) vb.sollOffen = true;
      }
      const vorher = rangUmgebung(S, vorBs(), a, b, vb, vtSumme(S, null, d));
      /* Zwei Tage (Verschieben): Verteilung ganz zählen, sonst nur der eine geänderte Tag. */
      const nachher = rangUmgebung(S1, nachBs, a, b, { muss: np.muss, soll: np.soll, offen: np.offenV, sollOffen: vb.sollOffen },
        vtSumme(S1, tageX.length === 1 ? S : null, d));
      if (vorher.soll === null || nachher.soll === null) nichtBewertetSoll = true;
      if (vorher.verteilung === null || nachher.verteilung === null) nichtBewertetVt = true;
      if (!besserOhneVerschlechterung(nachher, vorher)) continue;
      if (!beste || verbessernRangVergleich(nachher, beste.wirkung.nachher) < 0) beste = { x, S1, beruehrt, n, wirkung: { vorher: { ...vorher }, nachher: { ...nachher } } };
    }
    if (beste) {
      S = beste.S1;
      for (const k of beste.beruehrt) benutzt.add(k);
      neue += beste.n;
      unveraendert--;
      aenderungen.push({ ...beste.x, wirkung: beste.wirkung });
    }
    if (vorgabenLeer()) abgebrochen = true;
    if (abgebrochen) A.ausgeschoepft = true;
    if (!mittendrin && !vorgabenLeer()) untersucht.add(K);
  }
  /* Was der zweite Durchgang nicht zu Ende untersucht hat (nie begonnen oder mittendrin beendet), ist nicht geprüft. */
  let ohneZulaessige = 0, nichtBewertbar = 0;
  for (const K of ohneErsatz) {
    const kp = `${K.p.id}|${K.d}`;
    if (benutzt.has(kp) || S.abweichungen[kp] !== K.da.id) continue;
    if (!untersucht.has(K)) { unveraendert--; ungeprueft++; }
    else if (unbewertbar.has(K)) nichtBewertbar++;
    else if (keinKandidat.has(K) && keinPartner.has(K) && !aenderungen.length) ohneZulaessige++;
  }
  const nichtBewertet = [...(nichtBewertetSoll ? ["soll"] : []), ...(nichtBewertetVt ? ["verteilung"] : []), "ausgleichszeitraum", "wunsch"];
  /* Bei 0 Konflikten und 0 Änderungen entfällt die Schlussprüfung (abgleichRechnen kehrt sofort zurück). */
  if (alleK.length > 0 || neue > 0) {
    A.rest -= schlussKosten(P, Lmax, W, neue);
    G.rest -= schlussKosten(P, Lmax, W, neue, st);
    PB.rest -= 2 * neue * pbHoechst;
  }
  /* Die pauschale Reserve hält die gerade gesuchte Änderung nicht vor; reicht sie am Ende nicht, zählt das Gerechnete. Passt auch das
     nicht, ist es ein Abbruch an der Grenze, kein unstimmiges Ergebnis. */
  if (A.rest < 0) G.gilt = true;
  if (G.gilt && G.rest < 0) return nein("aufwand");
  const ergebnis = { ok: true, ym, startwert, monatFreigegeben: freigegeben, aenderungen, konflikte: alleK.length, konflikteAbgeschnitten, unveraendert, mitgeloest,
    ungeprueft, angeheftet, blockiert, ohneZulaessige, nichtBewertbar, datenOffen: erste.istOffen, tageOffen: true, nichtBewertet, aufwand: aufwandAus(),
    /* Tageswünsche: nur Zählwerte über den Betrieb auf dem Stand mit allen Änderungen (Kopf „TAGESWÜNSCHE“); ohne Tageswunsch kein Feld. */
    ...(tw0 ? { tageswunsch: tageswunschZaehlwerte(tw0, S, kleingruppeK(m)) } : {}) };
  /* Gemeinsame Schlussprüfung (reserviert): passt die Liste nicht zum Bestand, gibt es keine (fail closed). */
  const g = abgleichRechnen(m, ym, ergebnis, o.heute, anh, vorgabenAufwand);
  if (!g.ok) return g;
  return ergebnis;
}

/** Fachliche Identität eines Befunds über gleiche Prüfbereiche vorher/nachher: Art, Person bzw. Bezug, Bezugstag (bei Ruhezeit/Folge der spätere
    Dienst), Regel/Bezug — nicht allein das Datum. Ersatzruhe: Art, Person, Tag (auch aus der Monatsrechnung, damit nichts doppelt zählt). */
const identitaet = (x) => (x.art === "ersatzruhe" ? `ersatzruhe|${x.personId}|${x.datum}` : `${x.art}|${x.personId === undefined || x.personId === null ? "" : x.personId}|${x.datum}|${x.ref}`);
/** Arten, die nur Darstellung/Statistik sind (nie Konflikt). */
const NIE_KONFLIKT = Object.freeze(["regelsatz", "entgelt", "arbeitszeitverteilung", "vorsorge"]);
/** Kostengrenze der Warnung (Delta-Review #623 C1): höchstens so viele Paare und Personentage je Prüfung; darüber gar nicht bewertbar (null). */
export const WARNUNG_GRENZE = Object.freeze({ paare: 50, personenTage: 20000 });
const SCHWERE_RANG = Object.freeze({ warn: 1, danger: 2 });

/**
 * Warnung nach einer Rücknahme (WP-I9 PR-B; Delta-Review #623 und Betreiberauftrag 2026-11-28 zu B1): die TATSÄCHLICH NEU entstandenen
 * Befunde, wenn `nachher` (Stand mit der Rücknahme) gegen `vorher` (jetziger Stand) steht. Prüfbereich je wiederhergestellter Ersetzung:
 * (1) die Umgebung des Tags wie im Lauf (Tag ± R, R aus maxFolge/maxNachtFolge, mindestens 7, ganze Woche — Folgetage, Monats- und
 * Jahreswechsel eingeschlossen) für ALLE Personen (die beiden betroffenen und Dritte am selben Dienst/Tag über Besetzung, Qualifikation,
 * Fachkraftquote); (2) die Ersatzruhe beider Personen in jeder Monatsansicht, die den Tag lesen kann (± 111 Tage, wie planbefundeNeu);
 * (3) die Vorgaben: die wiederhergestellte Einteilung (Muss-/ungeprüfte Vorgabenbefunde wie hindernisBefunde) und das Freiwerden der
 * Ersatzperson (Zähl-, Block-, Musterregel, die Entfernen verletzen kann: nur pauschal bewertbar ⇒ nicht bewertbar).
 * Vergleich über die fachliche Identität (identitaet), jede Identität höchstens einmal; gezählt nur neu oder in höherer Stufe.
 * Stufen: gesetz | qualifikation | muss | sonstige (Konflikt ohne Rechtsstufe, z. B. Besetzung, Urlaubsobergrenze) | nichtBewertbar
 * (Tagesgrenze ohne belegte § 7-Regelung, Ist-Daten offen, Vorgaben nur pauschal, Budget erschöpft). Nur Zahlen. null = gar nicht bewertbar.
 * Was nie bewertet ist (Ausgleichszeitraum, Wunsch), steht in der Warnung der Aktion; die Warnung behauptet daher nie „unbedenklich“.
 * @param {any} vorher @param {any} nachher
 * @param {{ datum: string, dienstId: any, wiederPersonId: any, freiPersonId: any, freiDatum?: string }[]} paare wiederhergestellte Einteilung (wieder) und frei werdende Ersatzperson (frei;
 *   `freiDatum`, wenn sie an einem anderen Tag frei wird: Verschieben)
 * @param {{ heute: string }} opt
 * @returns {{ gesetz: number, qualifikation: number, muss: number, sonstige: number, nichtBewertbar: number } | null}
 */
export function verbessernNeueBefunde(vorher, nachher, paare, opt) {
  try {
    if (!betriebOk(vorher) || !betriebOk(nachher) || !Array.isArray(paare) || !paare.length || !istObjekt(opt) || !tagOk(opt.heute)) return null;
    if (!paare.every((x) => istObjekt(x) && tagOk(x.datum) && (x.freiDatum === undefined || tagOk(x.freiDatum)))) return null;
    if (paare.length > WARNUNG_GRENZE.paare) return null;   // fail closed: nicht bewertbar statt unbegrenzter Rechnung unter der Sperre
    return mitTagesdatum(opt.heute, () => {
      const V = pruefstand(vorher), N = pruefstand(nachher);
      const z = { gesetz: 0, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 };
      const gezaehlt = new Set();
      const zaehle = (id, s) => { if (gezaehlt.has(id)) return; gezaehlt.add(id); z[s] += 1; };
      /* (1) Umgebung, alle Personen. */
      let a = null, b = null;
      for (const x of paare) for (const t of [x.datum, x.freiDatum || x.datum]) { const u = umgebung(nachher, t); if (a === null || u.a < a) a = u.a; if (b === null || u.b > b) b = u.b; }
      if (Math.max(1, nachher.personen.length) * tageZwischen(a, b) > WARNUNG_GRENZE.personenTage) return null;
      /* Aufwandsbudget wie Lauf und Nachrechnung: zwei Stände (vorher, nachher), je mit ihrem Gesetzesstand. */
      if (2 * pruefKosten(Math.max(1, nachher.personen.length), tageZwischen(a, b), staendeVon(nachher)) > VERBESSERN_GRENZE.aufwand) return null;
      const vB = befundeMitStufe(V, a, b), nB = befundeMitStufe(N, a, b);
      if (nB.istOffen && !vB.istOffen) zaehle("istdaten", "nichtBewertbar");
      else if (nB.istOffen) z.nichtBewertbar += 1;
      const alt = new Map();
      for (const { b: x, s } of vB.liste) { const id = identitaet(x); alt.set(id, Math.max(alt.get(id) || 0, STUFE_ZAHL[s])); }
      for (const { b: x, s } of nB.liste) { const id = identitaet(x); if (!alt.has(id) || alt.get(id) < STUFE_ZAHL[s]) zaehle(id, s); }
      /* Sonstige Konflikte (ohne Rechtsstufe), neu: Achtung/Warnung, nicht reine Darstellung. */
      const konflikt = (x) => (x.schwere === "danger" || x.schwere === "warn") && !NIE_KONFLIKT.includes(x.art) && x.art !== "istdaten";
      /* Mit Schwere: steigt nur die Schwere (z. B. Unterbesetzung warn → danger), ist das neu (Delta-Review #623 D1). */
      const altRoh = new Map();
      for (const x of pruefen(V, a, b).filter(konflikt)) { const id = identitaet(x); altRoh.set(id, Math.max(altRoh.get(id) || 0, SCHWERE_RANG[x.schwere])); }
      for (const x of pruefen(N, a, b).filter(konflikt)) { const id = identitaet(x); if ((!altRoh.has(id) || altRoh.get(id) < SCHWERE_RANG[x.schwere]) && !gezaehlt.has(id)) zaehle(id, "sonstige"); }
      /* (2) Ersatzruhe beider Personen, ± 111 Tage je Monatsansicht. */
      const pv = new Map(vorher.personen.map((p) => [String(p.id), p])), pn = new Map(nachher.personen.map((p) => [String(p.id), p]));
      /* Stände und Personen sind für jedes Paar dieselben: je Person und Monatsansicht nur EINMAL rechnen (Laufzeit unter der Sperre). */
      const gerechnet = new Set();
      for (const x of paare) for (const pid of [x.wiederPersonId, x.freiPersonId]) {
        const p0 = pv.get(String(pid)), p1 = pn.get(String(pid));
        if (!p0 || !p1) { z.nichtBewertbar += 1; continue; }
        const monate = [...monateUm(x.datum), ...(x.freiDatum ? monateUm(x.freiDatum) : [])].filter(([f, l]) => !gerechnet.has(`${pid}|${f}|${l}`));
        if (!monate.length) continue;
        const aV = sonntagsArbeit(V, p0), aN = sonntagsArbeit(N, p1);
        for (const [f, l] of monate) {
          if (gerechnet.has(`${pid}|${f}|${l}`)) continue;
          gerechnet.add(`${pid}|${f}|${l}`);
          const altE = new Set(ersatzruheBefunde(V, p0, f, l, aV).map((y) => identitaet({ ...y, art: "ersatzruhe", personId: p0.id })));
          for (const y of ersatzruheBefunde(N, p1, f, l, aN)) { const id = identitaet({ ...y, art: "ersatzruhe", personId: p1.id }); if (!altE.has(id)) zaehle(id, "gesetz"); }
        }
      }
      /* (3) Vorgaben. */
      const budget = neuesVorgabenBudget();
      for (const x of paare) {
        const p = pn.get(String(x.wiederPersonId)), q = pn.get(String(x.freiPersonId));
        const da = nachher.dienstarten.find((d) => String(d.id) === String(x.dienstId));
        if (!p || !q || !da) { z.nichtBewertbar += 1; continue; }
        const k = `${p.id}|${x.datum}`;
        const ohne = { ...N, abweichungen: { ...N.abweichungen, [k]: "-" } };
        const vb = vorgabenZaehlen(hindernisBefunde(ohne, p, x.datum, da, { vorgabenBudget: budget, vorgabenAutomatisch: true }));
        for (let i = 0; i < vb.muss; i++) zaehle(`vorgabe-muss|${k}|${i}`, "muss");
        for (let i = 0; i < vb.offen; i++) zaehle(`vorgabe-offen|${k}|${i}`, "nichtBewertbar");
        const fd = x.freiDatum || x.datum;
        const ev = entfernenVorgaben(nachher, q, fd);
        if (ev.muss || ev.soll) zaehle(`vorgabe-entfernen|${q.id}|${fd}`, "nichtBewertbar");
      }
      if (budget.ausgeschoepft) z.nichtBewertbar += 1;
      return z;
    });
  } catch {
    return null;
  }
}

/**
 * Gleicht eine Änderungsliste gegen den Bestand ab (fail closed; Schlussprüfung hier und spätere Übernahme, PR-B). Form: genaue
 * Positivliste (Schlüssel und Typen, auch `startwert`, `aufwand`, `nichtBewertet` ohne Dubletten), Kennungen, Wertelisten, Zahlen.
 * Bestand: je Änderung genau ein vorhandener Schlüssel `von|Tag` mit dem behaupteten Dienst; `nach|Tag` leer oder „-“ und die Person
 * dienstfrei; keine Dubletten; Personen und Dienste bekannt; nichts angeheftet; Tag nach `heute`; Monat nicht abgeschlossen; keine
 * Vorgabe, die das Entfernen verletzen kann (Muss); keine neue Ersatzruhe-Lücke der entfernten Person. Gemeinsam (Prüfstand 11 h):
 * Bestandspersonen jedes Tags unverändert, jede neue Einteilung besteht nachpruefen, in der vereinigten Umgebung kein neuer oder
 * höher eingestufter Befund und Ist-Daten bewertbar, je Änderung im Prüfzeitraum mindestens ein Befund des Grunds weg. Behauptete
 * Wirkung: keine verbindliche Stufe schlechter, strikt besser (der Rang selbst wird nicht nachgerechnet, nur seine Form).
 * @param {any} m @param {string} ym @param {any} ergebnis @param {{ heute: string, vorgabenAufwand?: number }} opt
 * @returns {{ ok: true } | { ok: false, grund: string, pruefung?: string }}
 */
export function verbesserungAbgleich(m, ym, ergebnis, opt) {
  try {
    const o = istObjekt(opt) ? opt : {};
    const f = eingabeFehler(m, ym, o);
    if (f) return nein(f);
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen_unlesbar");
    if (monatAbgeschlossen(m, ym)) return nein("monat_abgeschlossen");
    const vorgabenAufwand = o.vorgabenAufwand === undefined ? VORGABEN_WIRKUNG_GRENZE.aufwand : o.vorgabenAufwand;
    return mitTagesdatum(o.heute, () => abgleichRechnen(m, ym, ergebnis, o.heute, anh, vorgabenAufwand));
  } catch {
    return nein("fehler");
  }
}

/** Form eines Rangvektors: genau die Schlüssel der Rangfolge, Zahlen ≥ 0 oder null. */
const rangForm = (r) => istObjekt(r) && Object.keys(r).length === VERBESSERN_RANGFOLGE.length && VERBESSERN_RANGFOLGE.every((k) => hat(r, k) && zahlOderNull(r[k]));
const genauSchluessel = (x, erlaubt) => istObjekt(x) && Object.keys(x).length === erlaubt.length && erlaubt.every((k) => hat(x, k));
/**
 * Form der Aufwandsangabe.
 * @param {any} a
 * @param {number} [grenzeMax]
 * @param {number} [pbMax]
 */
const aufwandForm = (a, grenzeMax = VERBESSERN_GRENZE.aufwand, pbMax = VERBESSERN_GRENZE.planbefund) =>
  genauSchluessel(a, VERBESSERN_SCHLUESSEL.aufwand) && ganz(a.grenze, 0, grenzeMax) && ganz(a.verbraucht, 0, a.grenze)
  && typeof a.ausgeschoepft === "boolean" && genauSchluessel(a.planbefund, VERBESSERN_SCHLUESSEL.planbefund)
  && ganz(a.planbefund.grenze, 0, pbMax) && ganz(a.planbefund.verbraucht, 0, a.planbefund.grenze) && typeof a.planbefund.ausgeschoepft === "boolean";

/** @param {any} m @param {string} ym @param {any} e @param {string} heute @param {any} anh @param {number} vorgabenAufwand @returns {any} */
/** Form der Zählwerte der Tageswünsche (wunsch.mjs tageswunschZaehlwerte): nur bekannte Schlüssel, Zahlen ≥ 0 oder null, feste Statuswerte. */
function tageswunschForm(t) {
  const S_ = VERBESSERN_SCHLUESSEL;
  const zn = (x) => x === null || ganz(x, 0, 1e9);
  const art = (a) => genauSchluessel(a, S_.wunschart) && S_.wunschart.every((k) => zn(a[k]));
  if (!istObjekt(t) || !Object.keys(t).every((k) => S_.tageswunsch.includes(k)) || !TAGESWUNSCH_STATUS.includes(t.status) || !ganz(t.personen, 0, 1e9)) return false;
  if (hat(t, "grund") && !istKennung(t.grund)) return false;
  if (hat(t, "kleineGruppe") && t.kleineGruppe !== true) return false;
  if (t.status === "nicht-bewertbar" && !hat(t, "erfuellt")) return Object.keys(t).every((k) => ["status", "grund", "personen"].includes(k));
  return ["erfuellt", "nichtErfuellt", "unbekannt"].every((k) => hat(t, k) && zn(t[k])) && art(t.moechte) && art(t.lieberNicht);
}

function abgleichRechnen(m, ym, e, heute, anh, vorgabenAufwand) {
  const S_ = VERBESSERN_SCHLUESSEL;
  /* `tageswunsch` und `partition` sind wahlweise; alle anderen Schlüssel genau. */
  if (istObjekt(e) && hat(e, "tageswunsch")) {
    if (!tageswunschForm(e.tageswunsch)) return passtNicht("form");
    const { tageswunsch: _t, ...ohne } = e; // eslint-disable-line no-unused-vars
    e = ohne;
  }
  let part = null;
  if (istObjekt(e) && hat(e, "partition")) {
    if (!genauSchluessel(e.partition, S_.partition) || e.partition.art !== "einheiten"
      || !ganz(e.partition.teile, 2, 10000) || !ganz(e.partition.personen, PLANER_PARTITION_SCHWELLE, Math.floor(VERBESSERN_GRENZE.personenTage / 28))) return passtNicht("form");
    part = verbessernPartitionPruefen(m, ym, monatsTage(ym), undefined);
    if (!part || part.teile.length !== e.partition.teile || m.personen.length !== e.partition.personen) return passtNicht("bestand");
    const { partition: _p, ...ohne } = e; // eslint-disable-line no-unused-vars
    e = ohne;
  }
  const grenzeMax = part ? Math.min(part.teile.length * VERBESSERN_GRENZE.aufwand, VERBESSERN_AUFWAND_GESAMT) : VERBESSERN_GRENZE.aufwand;
  const pbMax = part ? Math.min(part.teile.length * VERBESSERN_GRENZE.planbefund, VERBESSERN_PLANBEFUND_GESAMT) : VERBESSERN_GRENZE.planbefund;
  if (!genauSchluessel(e, S_.ergebnis) || e.ok !== true || e.ym !== ym || !Array.isArray(e.aenderungen)) return passtNicht("form");
  if (!ganz(e.startwert, 0, 4294967295) || typeof e.monatFreigegeben !== "boolean" || !aufwandForm(e.aufwand, grenzeMax, pbMax)) return passtNicht("form");
  if (!ZAEHLER.every((k) => ganz(e[k], 0, 1e9)) || typeof e.datenOffen !== "boolean" || typeof e.tageOffen !== "boolean") return passtNicht("form");
  if (!Array.isArray(e.nichtBewertet) || new Set(e.nichtBewertet).size !== e.nichtBewertet.length || !e.nichtBewertet.every((x) => VERBESSERN_NICHT_BEWERTET.includes(x))
    || !e.nichtBewertet.includes("ausgleichszeitraum") || !e.nichtBewertet.includes("wunsch")) return passtNicht("form");
  return bestandAbgleich(m, ym, e.aenderungen, heute, anh, vorgabenAufwand, false, part);
}

/** Schlüssel einer Änderung OHNE Wirkung (Nachrechnung am Server: die Wirkung kommt nie von außen). */
const AENDERUNG_OHNE_WIRKUNG = Object.freeze(VERBESSERN_SCHLUESSEL.aenderung.filter((k) => k !== "wirkung"));

/**
 * Nachrechnung einer gewählten Teilmenge am Server (WP-I9 PR-B, Pflicht Delta C4): dieselben Prüfungen wie verbesserungAbgleich auf dem
 * übergebenen (frisch gelesenen) Bestand, gemeinsam für ALLE gewählten Änderungen (Wechselwirkungen), und dazu der Rang NEU gerechnet —
 * nie aus einer behaupteten Wirkung. Die Änderungen tragen KEINE `wirkung` (genau typ, datum, dienstId, vonPersonId, nachPersonId,
 * grund). Rang: dieselbe Abbildung wie im Lauf (stufeVon, rangUmgebung) über die vereinigte Umgebung aller gewählten Tage, vorher
 * (Bestand) gegen nachher (Bestand mit allen gewählten Änderungen); keine der Stufen gesetz, qualifikation, besetzung, muss schlechter
 * und strikt besser, sonst `ergebnis_passt_nicht` (pruefung „wirkung“). Vorgaben-Budget erschöpft ⇒ `aufwand` (fail closed).
 * Rein, wirft nie.
 * @param {any} m Betrieb (Rohstand) @param {string} ym @param {any[]} aenderungen @param {{ heute: string, vorgabenAufwand?: number }} opt
 * @returns {{ ok: true, wirkung: { vorher: Record<string, number | null>, nachher: Record<string, number | null> }, nichtBewertet: string[] }
 *   | { ok: false, grund: string, pruefung?: string }}
 */
export function verbesserungNachrechnen(m, ym, aenderungen, opt) {
  try {
    const o = istObjekt(opt) ? opt : {};
    const f = eingabeFehler(m, ym, o);
    if (f) return nein(f);
    if (!Array.isArray(aenderungen) || !aenderungen.length) return passtNicht("form");
    const anh = anheftungenLesen(m);
    if (!anh.ok) return nein("anheftungen_unlesbar");
    if (monatAbgeschlossen(m, ym)) return nein("monat_abgeschlossen");
    const vorgabenAufwand = o.vorgabenAufwand === undefined ? VORGABEN_WIRKUNG_GRENZE.aufwand : o.vorgabenAufwand;
    return mitTagesdatum(o.heute, () => bestandAbgleich(m, ym, aenderungen, o.heute, anh, vorgabenAufwand, true));
  } catch {
    return nein("fehler");
  }
}

/**
 * Gemeinsamer Bestandsabgleich (Schlussprüfung, verbesserungAbgleich, verbesserungNachrechnen). `nachrechnen`: Änderungen ohne Wirkung,
 * Rang am Ende neu gerechnet (doppelte Kosten angemeldet).
 * @param {any} m @param {string} ym @param {any[]} liste @param {string} heute @param {any} anh @param {number} vorgabenAufwand @param {boolean} nachrechnen
 * @returns {any}
 */
function bestandAbgleich(m, ym, liste, heute, anh, vorgabenAufwand, nachrechnen, partOpt = undefined) {
  const S_ = VERBESSERN_SCHLUESSEL;
  if (liste.length > VERBESSERN_GRENZE.aenderungen) return nein("aufwand");
  const j = Number(ym.slice(0, 4));
  const P = Math.max(1, m.personen.length);
  const n = liste.reduce((s, x) => s + (x && x.typ === "tauschen" ? 2 : 1), 0);   // neu gesetzte Einteilungen
  const mfLage = maxFolgeLage(m.einstellungen.maxFolge);
  const W = mfLage.gueltig ? /** @type {number} */ (mfLage.wert) : 0;
  const nTage = dim_(j, Number(ym.slice(5, 7)) - 1);
  const { r: R } = umgebung(m, `${ym}-01`);
  /* Angemeldet, was gerechnet wird: vier Planprüfungen je Stand (der Rang nutzt dieselben Ergebnisse); die Verteilung der
     Nachrechnung kommt unten dazu. */
  const kosten = schlussKosten(P, nTage + 2 * (R + 7), W, n, staendeVon(m));
  if (partOpt !== null && (P * nTage > VERBESSERN_GRENZE.personenTage || m.dienstarten.length * nTage > VERBESSERN_GRENZE.stellen)) return nein("aufwand");
  const ueberGrenze = P * nTage > VERBESSERN_GRENZE.personenTage || kosten > VERBESSERN_GRENZE.aufwand
    || 2 * n * planbefundAufwandHoechst(m, j) > VERBESSERN_GRENZE.planbefund;
  /* Entkoppelte Einheiten-Partitionierung: geprüfte partOpt aus abgleichRechnen immer nutzen; bei Nachrechnung dieselbe
     Partitionsbedingung wie planVerbessern; null erzwingt monolithischen Fail-Closed-Abgleich (kein Rekursionszyklus). */
  const part = partOpt === null
    ? null
    : (partOpt || ((ueberGrenze || nachrechnen) ? verbessernPartitionPruefen(m, ym, monatsTage(ym), undefined) : null));
  if (part || ueberGrenze) {
    if (!part) return nein("aufwand");
    if (!liste.length) return { ok: true };
    const pMap = personZuTeilMap(part);
    if (!pMap) return nein("aufwand");
    const gruppen = part.teile.map(() => []);
    for (const x of liste) {
      if (!istObjekt(x) || !VERBESSERN_TYPEN.includes(x.typ)) return passtNicht(istObjekt(x) ? "kennung" : "form");
      if (!istKennung(x.vonPersonId) || !istKennung(x.nachPersonId)) return passtNicht("kennung");
      const iv = pMap.get(String(x.vonPersonId));
      const in_ = pMap.get(String(x.nachPersonId));
      if (iv === undefined || in_ === undefined || iv !== in_) return passtNicht("bestand");
      gruppen[iv].push(x);
    }
    /* vorgabenAufwand gilt je aktivem Teilbetrieb und ist über alle Partitionen hart auf VERBESSERN_VORGABEN_GESAMT begrenzt. */
    const aktiveGruppen = gruppen.filter((gr) => gr.length > 0).length;
    const teilVorgabenAufwand = aktiveGruppen ? Math.min(vorgabenAufwand, Math.floor(VERBESSERN_VORGABEN_GESAMT / aktiveGruppen)) : vorgabenAufwand;
    let kostenSum = 0, pbSum = 0;
    const vorher = { gesetz: 0, qualifikation: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0 };
    const nachher = { gesetz: 0, qualifikation: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0 };
    const nbSet = new Set(["ausgleichszeitraum", "wunsch"]);
    for (let i = 0; i < gruppen.length; i++) {
      if (!gruppen[i].length) continue;
      const mTeil = teilBetriebBauen(m, part, i);
      const pTeil = Math.max(1, mTeil.personen.length);
      const nTeil = gruppen[i].reduce((s, x) => s + (x && x.typ === "tauschen" ? 2 : 1), 0);
      const kTeil = schlussKosten(pTeil, nTage + 2 * (R + 7), W, nTeil, staendeVon(mTeil));
      const pbTeil = 2 * nTeil * planbefundAufwandHoechst(mTeil, j);
      if (kostenSum + kTeil > VERBESSERN_AUFWAND_GESAMT || pbSum + pbTeil > VERBESSERN_PLANBEFUND_GESAMT) return nein("aufwand");
      const rt = bestandAbgleich(mTeil, ym, gruppen[i], heute, anh, teilVorgabenAufwand, nachrechnen, null);
      if (!rt.ok) return rt;
      kostenSum += kTeil;
      pbSum += pbTeil;
      if (nachrechnen) {
        for (const k of rt.nichtBewertet) nbSet.add(k);
        for (const stufe of VERBESSERN_RANGFOLGE) {
          if (vorher[stufe] === null || rt.wirkung.vorher[stufe] === null) vorher[stufe] = null;
          else vorher[stufe] += rt.wirkung.vorher[stufe];
          if (nachher[stufe] === null || rt.wirkung.nachher[stufe] === null) nachher[stufe] = null;
          else nachher[stufe] += rt.wirkung.nachher[stufe];
        }
      }
    }
    if (!nachrechnen) return { ok: true };
    return {
      ok: true,
      wirkung: { vorher, nachher },
      nichtBewertet: VERBESSERN_NICHT_BEWERTET.filter((k) => nbSet.has(k)),
    };
  }
  const personVon = new Map(m.personen.map((p) => [p.id, p]));
  const dienstVon = new Map(m.dienstarten.map((d) => [d.id, d]));
  const basis = m.abweichungen;
  const schl = new Set();
  const neu = { ...basis }, ohneAlle = { ...basis };
  const tageSet = new Set();
  for (const x of liste) {
    if (!istObjekt(x) || !VERBESSERN_TYPEN.includes(x.typ)) return passtNicht(istObjekt(x) ? "kennung" : "form");
    if (!genauSchluessel(x, [...(nachrechnen ? AENDERUNG_OHNE_WIRKUNG : S_.aenderung), ...S_.zusatz[x.typ]])) return passtNicht("form");
    if (!VERBESSERN_GRUENDE.includes(x.grund)) return passtNicht("kennung");
    if (!istKennung(x.vonPersonId) || !istKennung(x.nachPersonId) || !istKennung(x.dienstId)) return passtNicht("kennung");
    if ((x.typ === "verschieben") !== (x.vonPersonId === x.nachPersonId)) return passtNicht("kennung");
    if (x.typ === "tauschen" && (!istKennung(x.gegenDienstId) || x.gegenDienstId === x.dienstId)) return passtNicht("kennung");
    if (!tagOk(x.datum) || x.datum.slice(0, 7) !== ym || x.datum <= heute) return passtNicht("tag");
    if (x.typ === "verschieben" && !zieltage(x.datum, heute).includes(x.zielDatum)) return passtNicht("tag");
    if (!nachrechnen) {
      if (!genauSchluessel(x.wirkung, S_.wirkung) || !rangForm(x.wirkung.vorher) || !rangForm(x.wirkung.nachher)) return passtNicht("form");
      if (!besserOhneVerschlechterung(x.wirkung.nachher, x.wirkung.vorher)) return passtNicht("wirkung");
    }
    const { entfernt, setzt } = schritte(x);
    if ([...entfernt, ...setzt].some((e) => !personVon.has(e.personId) || !dienstVon.has(e.dienstId))) return passtNicht("bestand");
    const beruehrt = new Set([...entfernt, ...setzt].map(schluesselVon));
    for (const k of beruehrt) { if (schl.has(k)) return passtNicht("dublette"); schl.add(k); }
    const weg = new Set(entfernt.map(schluesselVon));
    for (const e of entfernt) if (!hat(basis, schluesselVon(e)) || basis[schluesselVon(e)] !== e.dienstId) return passtNicht("vorwert");
    for (const e of setzt) {
      const k = schluesselVon(e), q = personVon.get(e.personId);
      if (q.imSchichtdienst === false) return passtNicht("nachwert");   // Befund 8
      if (weg.has(k)) continue;                                        // Tausch: der Vorwert ist der abgegebene Dienst
      if (hat(basis, k) && basis[k] !== "-") return passtNicht("nachwert");
      if (personTag(m, q, e.datum).dienstId || !imDienst(q, e.datum)) return passtNicht("nachwert");
    }
    for (const e of [...entfernt, ...setzt]) if (anheftungSperrt(anh, e.personId, e.datum)) return passtNicht("angeheftet");
    if (entfernt.some((e) => entfernenVorgaben(m, personVon.get(e.personId), e.datum).muss)) return passtNicht("vorgabe");
    for (const e of entfernt) { neu[schluesselVon(e)] = "-"; ohneAlle[schluesselVon(e)] = "-"; }
    for (const e of setzt) neu[schluesselVon(e)] = e.dienstId;
    for (const e of [...entfernt, ...setzt]) tageSet.add(e.datum);
  }
  if (!n) return { ok: true };
  const pm = pruefstand(m);
  const M = { ...pm, abweichungen: { ...basis } }, S = { ...pm, abweichungen: neu }, ohne = { ...pm, abweichungen: ohneAlle };
  for (const d of tageSet) if (verdraengt(M, S, d, schl)) return passtNicht("verdraengt");
  /* Alle Änderungen gemeinsam, auch Ersetzungen: in keiner Einheit fehlt danach jemand mehr als vorher (E-15). */
  if (!einheitenHalten(M, S, [...tageSet])) return passtNicht("verdraengt");
  /* Tauschen und Verschieben: je Änderung kein Dienst schlechter besetzt. */
  for (const x of liste) {
    if (x.typ === "ersetzen") continue;
    const { entfernt, setzt } = schritte(x);
    const nur = { ...M, abweichungen: nachSchritten(basis, entfernt, setzt) };
    if (x.typ === "verschieben" && (personTag(M, personVon.get(x.vonPersonId), x.datum).dienstId !== x.dienstId || !verschiebbar(M, x.dienstId, x.datum, x.zielDatum)))
      return passtNicht("verdraengt");
    if (!besetzungHaelt(M, nur, [...new Set([...entfernt, ...setzt].map((e) => e.datum))])) return passtNicht("verdraengt");
  }
  const npBudget = neuesVorgabenBudget(vorgabenAufwand);
  const alleEntfernt = liste.flatMap((x) => schritte(x).entfernt);
  const np = nachpruefen(ohne, S, liste.flatMap((x) => schritte(x).setzt), npBudget, { verdraengungGeprueft: true });
  if (!np.durch) return passtNicht("nachpruefung");
  for (const e of alleEntfernt) if (!ersatzruheEntfernenOk(M, S, personVon.get(e.personId), e.datum)) return passtNicht("ersatzruhe");
  let a = null, b = null;
  for (const d of tageSet) { const u = umgebung(m, d); if (a === null || u.a < a) a = u.a; if (b === null || u.b > b) b = u.b; }
  const tage = []; for (let t = 1; t <= nTage; t++) tage.push(`${ym}-${pad(t)}`);
  const von = ersterTag(tage, heute), bis = tage[nTage - 1];
  if (!von) return passtNicht("tag");
  const nachMon = befundeMitStufe(S, von, bis);
  const nachBs = vereint(befundeMitStufe(S, a, b), nachMon);
  if (nachBs.istOffen) return passtNicht("istdaten");
  const vorBs = vereint(befundeMitStufe(M, a, b), befundeMitStufe(M, von, bis));
  if (neuerBefund(befundKarte(vorBs), befundKarte(nachBs))) return passtNicht("neuer_befund");
  const nachAus = new Set(nachMon.liste.map(({ b: y }) => String(y.id)));
  for (const x of liste) {
    const ids = ausloeserIds(M, von, bis, x.grund, personVon.get(x.vonPersonId).id, x.datum, x.dienstId);
    if (!ids.length || ids.every((id) => nachAus.has(id))) return passtNicht("ausloeser");
  }
  if (!nachrechnen) return { ok: true };

  /* Rang NEU (Pflicht PR-B): dieselbe Abbildung wie im Lauf; vorher die Vorgabenbefunde der bestehenden Einteilungen (auf dem Stand ohne
     alle entfernten), nachher die der gemeinsamen Nachprüfung. Soll nicht bewertet, wenn eine wirkende Soll-Vorgabe beim Entfernen greift. */
  const vbBudget = neuesVorgabenBudget(vorgabenAufwand);
  const vb = { muss: 0, soll: 0, offen: 0, sollOffen: false };
  for (const e of alleEntfernt) {
    const p = personVon.get(e.personId);
    if (entfernenVorgaben(m, p, e.datum).soll) vb.sollOffen = true;
    const z = vorgabenZaehlen(hindernisBefunde(ohne, p, e.datum, dienstVon.get(e.dienstId), { vorgabenBudget: vbBudget, vorgabenAutomatisch: true }));
    vb.muss += z.muss; vb.soll += z.soll; vb.offen += z.offen;
  }
  if (vbBudget.ausgeschoepft || npBudget.ausgeschoepft) return nein("aufwand");
  const vAufwand = verteilungAufwand(m, tage);
  const vt = vAufwand && kosten + vAufwand <= VERBESSERN_GRENZE.aufwand ? verteilungVorbereiten(m, tage, true) : null;
  const vtSumme = (x) => { if (!vt) return null; const r = verteilungBewerten(vt, nachtZaehlen(x, vt)); return r.bewertet ? r.summe : null; };
  const vorher = rangUmgebung(M, vorBs, a, b, vb, vtSumme(M));
  const nachher = rangUmgebung(S, nachBs, a, b, { muss: np.muss, soll: np.soll, offen: np.offenV, sollOffen: vb.sollOffen }, vtSumme(S));
  if (!besserOhneVerschlechterung(nachher, vorher)) return passtNicht("wirkung");
  const nichtBewertet = [...(vorher.soll === null || nachher.soll === null ? ["soll"] : []), ...(vorher.verteilung === null || nachher.verteilung === null ? ["verteilung"] : []),
    "ausgleichszeitraum", "wunsch"];
  return { ok: true, wirkung: { vorher: { ...vorher }, nachher: { ...nachher } }, nichtBewertet };
}
