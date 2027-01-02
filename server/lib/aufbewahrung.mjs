/* ==========================================================================
   AUFBEWAHRUNG UND LÖSCHLAUF

   Die Aufbewahrungsfristen kamen mit Migration 5 → 6 in den Bestand:
   plandatenMonate, stammdatenMonate, gruendeMonate. Seitdem standen sie
   dort und taten nichts. Ein Löschkonzept, das nur aus drei Zahlen in einem
   Datensatz besteht, ist keines — Artikel 17 Absatz 1 Buchstabe a DSGVO
   verlangt die Löschung, nicht die Absicht dazu.

   Diese Datei führt sie aus. Sie ist rein: Eingabe Betrieb, Ausgabe neuer
   Betrieb plus Bericht. Kein Zugriff auf Speicher, keine Seiteneffekte,
   damit sich die Vorschau mit demselben Code rechnen lässt, der später auch
   löscht — und damit die Prüfungen sie erreichen.

   ---------------------------------------------------------------------------
   Was gelöscht wird und was nicht

   Drei Fristen, drei sehr verschiedene Eingriffe:

   Plandaten (24 Monate). Schichtzuweisungen, erfasste Zeiten, Stempelungen
   und die Änderungshistorie. Sie verschwinden vollständig. Die Untergrenze
   ist eine Produktentscheidung, angelehnt an § 16 Abs. 2 ArbZG: Dort sind
   (nur) die Aufzeichnungen über die über acht Stunden werktäglich
   hinausgehende Arbeitszeit mindestens zwei Jahre aufzubewahren — eine
   Mindestfrist für Mehrarbeitsnachweise, keine Frist für alle Plandaten
   (T-06, L-08). Weil die Anwendung diese Stunden nicht getrennt ablegt,
   gilt die Untergrenze einheitlich für Plan-, Zeit- und Stempeldaten; in
   den Branchen des § 2a SchwarzArbG trägt zusätzlich § 17 Abs. 1 MiLoG
   (siehe unten). Eine kürzere Einstellung warnt die Vorschau.

   Stammdaten (6 Monate nach Austritt). Ausgeschiedene Personen werden
   *anonymisiert*, nicht entfernt. Würde die Person verschwinden, zerfiele
   jeder vergangene Dienstplan, in dem sie steht — und genau der ist nach
   § 16 Abs. 2 ArbZG aufzubewahren. Name, Kontakt und Personalnummer gehen,
   die Kennung bleibt.

   Gründe (3 Monate). Freitexte zu Abwesenheiten sind Gesundheitsangaben
   nach Artikel 9 DSGVO und gehören am kürzesten aufbewahrt. Gelöscht wird
   nur der Text; dass jemand krank war, bleibt — sonst stimmt die
   Fehlzeitenstatistik nicht mehr.

   Nicht angefasst wird alles, was nach § 147 AO oder § 257 HGB aufzubewahren
   ist. Das betrifft in dieser Anwendung nur Rechnungen, und die liegen beim
   Betreiber, nicht im Betrieb.

   Lohnunterlagen (eigene Klasse; Betreiberentscheidung 03.12., §5 und §8;
   Abgleich A-5). Lohnzeilen abgelegter Revisionen, exportierte Revisionen,
   Korrekturfassungen und das eingefrorene Ist eines Monats mit Lohnexport
   oder Korrektur gingen bis Dezember 2026 mit der Plandatenfrist. Sie haben
   jetzt eine eigene Frist je Betrieb (lohnunterlagenMonate) ohne Vorgabe —
   welche Frist gilt, ist rechtlich offen, und die Anwendung nennt keine.
   Solange die Regel LOHNUNTERLAGEN_AUFBEWAHRUNG nicht geprüft ist, löscht
   kein Lauf daraus etwas (fail-safe); die Vorschau zählt es als
   „zurückgehalten“. Der Exportnachweis (Lohnexport, Prüfsummen, Verlauf)
   wird ohnehin nie gelöscht.

   ---------------------------------------------------------------------------
   Warum die Untergrenze zwei Jahre bleibt, obwohl zwei Vorschriften greifen

   Neben § 16 Abs. 2 ArbZG verlangt § 17 Abs. 1 MiLoG für die Branchen des
   § 2a SchwarzArbG — darunter Bewachungsgewerbe, Gaststätten, Bau, Logistik
   und Fleischwirtschaft — Beginn, Ende und Dauer der täglichen Arbeitszeit
   aufzuzeichnen und diese Aufzeichnungen nach § 17 Abs. 1 Satz 2 ebenfalls
   mindestens zwei Jahre bereitzuhalten.

   Beide Fristen sind gleich lang, deshalb ändert sich an der Untergrenze
   nichts. Sie stehen hier trotzdem beide, weil sie verschiedene Betriebe
   treffen: Ein Sicherheitsdienst unterliegt § 17 MiLoG für die gesamte
   Arbeitszeit, nicht nur für die Stunden über acht. Wer die Aufbewahrung
   kürzer stellen will, muss wissen, welche der beiden ihn bindet.
   ========================================================================== */

import { urlaubskontenBereinigen } from "./urlaubsfristen.mjs";
/* Branchenmodule (WP-19.0, Nachtrag G3): Personenfelder der Module („personId|Tag")
   und das Modulprotokoll hängen am selben Lauf — siehe moduldatenFaellig unten. */
import { NACHTRAG_FELD, nachtraegeKuerzen, anonymeKennungen } from "./plan-nachtrag-daten.mjs";
import { BRANCHENMODULE, modulprotokollFaellig, MODULPROTOKOLL_FRIST, MODULDATEN_AUFBEWAHRUNG,
  BEWACHV_FRISTTYPEN_BERECHENBAR, bewachvFristtypVon } from "./branchenmodule.mjs";
import { regelGeprueft } from "./regelstatus.mjs";
import { faelleFaellig, faelleRaeumen } from "./krankmeldung.mjs";
/* Rückgängig-Daten der Planvorschlag-Übernahme (WP-I7 Stufe 2): nach Datum (Monatsende + Nachfrist), unabhängig von den Fristen
   des Betriebs — eine Annahme, Betreiberentscheidung offen (planer-rueckgaengig.mjs). Im Bericht nur als Zahl. */
import { rueckgaengigRaeumen, rueckgaengigFaellig } from "./planer-rueckgaengig.mjs";
/* W86 (Opus-Befund 2): Nachträge nach Art. 16 zu entfernten Datensätzen gehen mit (der berichtigte Wert ist selbst ein Datum). */
import { berichtigungenBereinigen } from "./modul-berichtigung.mjs";
import {
  BETRIEB_FRIST_KLASSEN,
  LOHN_AUFBEWAHRUNGSKLASSEN,
  NICHT_LOESCHGRUENDE,
  validiereBetriebsFristen,
  fristenAufStandard,
  fristenAenderungVorschau,
  fristenHistorieAnhaengen,
} from "./betrieb-fristen.mjs";
import {
  sperreAnlegen,
  sperreAktualisieren,
  sperreAufheben,
  sperrenAktivFuerKlasse,
  sperrenWiedervorlageFaellig,
} from "./loeschsperren.mjs";

export {
  BETRIEB_FRIST_KLASSEN,
  LOHN_AUFBEWAHRUNGSKLASSEN,
  NICHT_LOESCHGRUENDE,
  validiereBetriebsFristen,
  fristenAufStandard,
  fristenAenderungVorschau,
  fristenHistorieAnhaengen,
  sperreAnlegen,
  sperreAktualisieren,
  sperreAufheben,
  sperrenAktivFuerKlasse,
  sperrenWiedervorlageFaellig,
};

/** Voreinstellungen, falls ein Betrieb sie noch nicht hat. */
export const VORGABE = {
  plandatenMonate: 24,
  stammdatenMonate: 6,
  gruendeMonate: 3,
};

/* Untergrenze der Plandatenfrist in Monaten (T-06, L-08). Angelehnt an § 16 Abs. 2 ArbZG — das ist eine
   Mindestfrist für die Nachweise der über acht Stunden werktäglich hinausgehenden Arbeitszeit, nicht für
   alle Plandaten — und, wo einschlägig, § 17 Abs. 1 MiLoG. Weil Mehrarbeitsnachweise nicht getrennt
   vorliegen, gilt sie in der Anwendung einheitlich; darunter löscht der Lauf nie (stichtage). Ob eine
   kürzere Einstellung im Einzelfall unzulässig wäre, hängt vom Betrieb ab und wird hier nicht beurteilt. */
export const PLANDATEN_MINDEST = 24;

/* Lohnunterlagen (W9-Lohn 1): eigene Aufbewahrungsklasse. Bewusst OHNE Monatszahl — kein erfundener Gesetzeswert als
   Vorgabe. Die Frist setzt der Betrieb (aufbewahrung.lohnunterlagenMonate); wirksam wird sie erst, wenn diese Regel
   geprüft ist (regelstatus.mjs: Quelle, Fundstelle, Fassung, gültig ab, Prüfzeitpunkt). Bis dahin bleibt alles liegen. */
export const LOHNUNTERLAGEN_RECHTSSTATUS = "Rechtsprüfung offen";
export const LOHNUNTERLAGEN_AUFBEWAHRUNG = Object.freeze({ regelId: "AUFB-LOHN-01", pruefstatus: "vorlaeufig",
  umfang: "Lohnzeilen abgelegter Revisionen, exportierte Revisionen, Korrekturfassungen, eingefrorenes Ist exportierter Monate",
  quelle: null, fundstelle: null, fassung: null,
  stand: `${LOHNUNTERLAGEN_RECHTSSTATUS} — Frist je Betrieb, keine Vorgabe; bis zur Bestätigung löscht kein Lauf` });
/* Übergaben und Dienstbuch (W200; Entscheidung 03.12.2026 A-8 „Übergaben eigene Aufbewahrungsregel“): eigene Regel.
   Vorschlag: Frist der Plandaten nach dem Tag des Eintrags (`datum`). Vorläufig — gerechnet, gezählt, berichtet, aber
   nichts gelöscht („Vorläufige Fristen löschen nichts“, S-8), auch im direkten Aufruf. Wirksam erst mit geprüfter Regel
   (regelstatus.mjs); eine Sperre der Plandaten hält auch sie zurück. Einträge ohne lesbaren Tag bleiben. */
export const UEBERGABEN_AUFBEWAHRUNG = Object.freeze({ regelId: "AUFB-UEBERGABE-01", pruefstatus: "vorlaeufig",
  umfang: "Schichtübergaben (uebergaben) und Dienstbuch (dienstbuch)", quelle: null, fundstelle: null, fassung: null,
  stand: "Frist zu bestätigen — Vorschlag: Frist der Plandaten nach dem Tag des Eintrags; bis zur Bestätigung löscht kein Lauf" });
const UEBERGABE_FELDER = Object.freeze(["uebergaben", "dienstbuch"]);
/** Fällige Einträge je Feld (echter Kalendertag vor dem Stichtag), ohne zu ändern. */
const uebergabenFaellig = (m, stichtag) => Object.fromEntries(UEBERGABE_FELDER.map((f) => [f, (Array.isArray(m[f]) ? m[f] : [])
  .filter((e) => {
    if (!e || typeof e !== "object") return false;
    const tag = kalenderTagAus(e.datum);
    return tag !== null && tag < stichtag;
  })]));

/** Hinweis, wenn Lohnunterlagen jenseits der Plandatenfrist liegen und deshalb zurückgehalten werden. */
/* Kurz gehalten: der Bericht steht gekürzt (400 Zeichen) im Serverprotokoll. W14 I-1: nennt die Mindestfrist. */
const LOHN_HINWEIS = `${LOHNUNTERLAGEN_RECHTSSTATUS}: Lohnunterlagen (Lohnzeilen, exportierte Revisionen, Korrekturfassungen, `
  + `eingefrorenes Ist exportierter Monate) haben eine eigene Frist, mindestens ${PLANDATEN_MINDEST} Monate (Mindestfrist der Plandaten). `
  + "Bis sie rechtlich bestätigt ist, wird daraus nichts gelöscht.";

/** Monate (JJJJ-MM), deren Unterlagen Lohnunterlagen sind: Lohnexport bestätigt, Revision abgelegt oder Korrektur. */
export function lohnMonate(m) {
  const w = m && m.monatsabschluss;
  const raus = new Set();
  if (!w || typeof w !== "object" || Array.isArray(w)) return raus;
  for (const [mon, e] of Object.entries(w)) {
    if (!e || typeof e !== "object") continue;
    if ((e.lohnexport && typeof e.lohnexport === "object") || e.lohnexportiert === true
      || (Array.isArray(e.revisionen) && e.revisionen.length) || (e.korrektur && typeof e.korrektur === "object")) raus.add(mon);
  }
  return raus;
}

/**
 * Stichtag der Lohnunterlagen, oder null (= nichts löschen). Nur mit geprüfter Regel UND einer Frist des Betriebs;
 * nie kürzer als die Untergrenze der Plandaten.
 */
export function lohnStichtag(m, heuteIso, regel = LOHNUNTERLAGEN_AUFBEWAHRUNG) {
  if (!regelGeprueft(regel, { heute: String(heuteIso).slice(0, 10) })) return null;
  const monate = fristen(m).lohnunterlagenMonate;
  if (!monate) return null;
  return minusMonate(heuteIso, Math.max(monate, PLANDATEN_MINDEST));
}

const ZWEI = (n) => String(n).padStart(2, "0");

/** Datum minus Monate, als ISO-Tag. Ohne Zeitzonenfallen — reine Rechnung. */
export function minusMonate(isoTag, monate) {
  const tag = kalenderTagAus(isoTag);
  if (!tag) throw new RangeError(`Ungültiges Datum: ${isoTag}`);
  const n = typeof monate === "number" ? monate
    : (typeof monate === "string" && /^\d+$/.test(monate) ? Number(monate) : NaN);
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`Ungültige Frist: ${monate}`);
  const [j, m, t] = tag.split("-").map(Number);
  /* Arithmetisch, nicht mit einer Schleife: Bis November 2026 stand hier
     `while (monat <= 0) monat += 12`. Mit einer Frist von Infinity endete
     das nie, mit einer sehr großen erst nach Minuten — und der tägliche
     Datenschutzlauf hätte den ganzen Server angehalten (WP-26, H1). */
  const gesamt = j * 12 + (m - 1) - n;
  if (!Number.isSafeInteger(gesamt)) throw new RangeError(`Ungültige Frist: ${monate}`);
  const jahr = Math.floor(gesamt / 12);
  const monat = gesamt - jahr * 12 + 1;
  /* Der 31. März minus einen Monat ist der 28. Februar, nicht der 3. März.
     Ohne diese Deckelung sprängen Stichtage über den Monat hinaus. */
  const letzterTag = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  const jahrText = jahr >= 0 ? String(jahr).padStart(4, "0") : String(jahr);
  return `${jahrText}-${ZWEI(monat)}-${ZWEI(Math.min(t, letzterTag))}`;
}

/* Standort-Ergebnisse (WP-20) am Stempel: Urteil, Anzeigetext und die abgeleiteten Altfelder. Sie sind
   nicht aufbewahrungspflichtig — § 16 ArbZG verlangt die Zeiten, nicht den Ort — und gehen deshalb mit der
   kurzen Frist der Gründe (gruendeMonate, Vorgabe 3 Monate). Start, Ende und Kennzeichen bleiben bis zur
   Plandatenfrist. */
export const STANDORT_FELDER = Object.freeze(["geoStart", "geoEnde", "ortStart", "ortEnde",
  "innerhalbStart", "innerhalbEnde", "geprueftStart", "geprueftEnde"]);
const standortOben = (e) => !!e && typeof e === "object" && STANDORT_FELDER.some((f) => f in e);
/* Auch am zweiten Stempelpaar eines geteilten Dienstes (W56 D-2, `abschnitt2`; Review W56 Nr. 3). */
export const hatStandort = (e) => standortOben(e) || (!!e && typeof e === "object" && standortOben(e.abschnitt2));
/** Ein Stempel ohne Standort-Ergebnisse — oben und am zweiten Stempelpaar (`abschnitt2`); Zeiten bleiben. */
export function ohneStandort(e) {
  const rest = { ...e };
  for (const f of STANDORT_FELDER) delete rest[f];
  if (rest.abschnitt2 && typeof rest.abschnitt2 === "object" && !Array.isArray(rest.abschnitt2)) {
    const a2 = { ...rest.abschnitt2 };
    for (const f of STANDORT_FELDER) delete a2[f];
    rest.abschnitt2 = a2;
  }
  return rest;
}

/** Zeitdaten je Person und Tag mit der Plandatenfrist; istEingefroren: das eingefrorene Ist
    abgeschlossener Monate (WP-16, Review H1); entwurfAbweichungen: Entwurfszellen des Entwurfsmodells
    (WP-23 Option C, P18-3b, Review W6b I-4) — keine Entwurfsangabe über eine Person ohne Löschfrist; einsatzbereiche: Tageszuordnung
    zum Einsatzbereich (E-15), personenbezogen wie abweichungen. */
export const PLAN_FELDER = Object.freeze(["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen", "einsatzbereiche", "einsatzortAm"]);
/** Monatsfelder des Entwurfsmodells (WP-23 Option C, P18-6): Schlüssel JJJJ-MM; Version samt Verlauf (mit `von`) und Entwurf
    gehen mit der Plandatenfrist, wenn der ganze Monat aus der Frist ist. Späte Felder wie unten. */
export const MONATS_PLAN_FELDER = Object.freeze(["veroeffentlichung", "entwuerfe"]);
/** Letzter Tag eines Monatsschlüssels JJJJ-MM, sonst null (unlesbar: bleibt liegen). */
const monatsEnde = (k) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(k))) return null;
  const [j, mo] = String(k).split("-").map(Number);
  return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
};
/** Späte Felder: fehlt das Feld im Betrieb, entsteht weder ein Schlüssel im Betrieb noch eine Zeile im Bericht. */
const PLAN_FELDER_SPAET = new Set(["istEingefroren", "entwurfAbweichungen", "einsatzbereiche", "einsatzortAm"]);

/** Der Tagesanteil aus einem Schlüssel "personId|JJJJ-MM-TT". */
export const tagVon = (schluessel) => {
  const teil = String(schluessel).split("|")[1] || "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(teil)) return kalenderTagGueltig(teil) ? teil : null;
  /* Monatsschlüssel des eingefrorenen Ists ("personId|JJJJ-MM", "*|JJJJ-MM"; WP-16 Nachtrag): es zählt der
     letzte Tag des Monats — gelöscht, wenn der ganze Monat aus der Frist ist. */
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(teil)) {
    const [j, mo] = teil.split("-").map(Number);
    return new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);
  }
  return null;
};

/* Grenzen für die drei Fristen (Monate). Eine Angabe außerhalb ist kein
   Wert, sondern ein Fehler: Sie wird beim Speichern abgewiesen (gestalt.mjs,
   aufbewahrungFehler) und vom Datenschutzlauf übersprungen. */
export const FRIST_GRENZEN = Object.freeze({ min: 1, max: 600 });
/* lohnunterlagenMonate (W9-Lohn 1): dieselben Grenzen, aber ohne Vorgabe — leer heißt „nicht festgelegt“. */
/* planhistorieMonate (Betreiberauftrag 18.12.2026): Prüffrist der abgelegten historischen Pläne (planhistorie.mjs), ohne Vorgabe in
   der Betriebseinstellung — fehlt sie, gilt die vorläufige Annahme der Ablage (24 Monate). Die Frist löscht nichts selbst. */
const FRIST_FELDER = ["plandatenMonate", "stammdatenMonate", "gruendeMonate", "lohnunterlagenMonate", "planhistorieMonate"];

const SPERR_STATUS_ERLAUBT = new Set(["aktiv", "aufgehoben", "abgelaufen"]);
const SPERR_UMFANG_ERLAUBT = new Set(["betrieb", "datenklasse", "person", "vorgang"]);
const SPERR_KLASSEN_ALIASSE = Object.freeze({
  plan: Object.freeze(["plan", "plandaten", "plandatenMonate", "abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen", "einsatzbereiche", "einsatzortAm", "aenderungen", "veroeffentlichung", "entwuerfe", "planNachtraege", "angeheftet"]),
  stamm: Object.freeze(["stamm", "stammdaten", "stammdatenMonate", "personen"]),
  grund: Object.freeze(["grund", "gruende", "gruendeMonate", "abwesenheiten", "krankmeldungen", "anfragen", "abgewiesen"]),
  standort: Object.freeze(["standort", "gruende", "gruendeMonate", "einstempeln"]),
  planerRueckgaengig: Object.freeze(["planerRueckgaengig"]),
  moduldaten: Object.freeze(["moduldaten", "moduldatenMonate"]),
  modulprotokoll: Object.freeze(["modulprotokoll", "modulprotokollMonate", "bereichsprotokoll"]),
  uebergaben: Object.freeze(["uebergaben", "uebergabenMonate", "dienstbuch"]),
  lohnunterlagen: Object.freeze(["lohnunterlagen", "lohnunterlagenMonate", "monatsabschluss"]),
});
const ALLE_SPERR_CODES_ERWEITERT = Object.freeze(Object.keys(SPERR_KLASSEN_ALIASSE));

/**
 * Ist m.aufbewahrung wohlgeformt? Ohne Angabe, null oder 0 heißt „Vorgabe"
 * für die fünf Alt-/Kernfelder. Alle Block-3/4-Felder (inkl. der drei
 * Tagesfelder gegen ihre Tagesgrenzen) sowie verschachtelte `loeschsperren`
 * und `fristenHistorie` werden strukturell fail-closed geprüft.
 * zuletztGeraeumt: fehlt oder JJJJ-MM-TT.
 * @returns {string|null} der Grund, oder null
 */
export function aufbewahrungFehler(a) {
  if (a === undefined || a === null) return null;
  if (typeof a !== "object" || Array.isArray(a)) return "Aufbewahrung: kein Objekt.";
  for (const f of FRIST_FELDER) {
    const w = a[f];
    if (w === undefined || w === null || w === 0 || w === "") continue;
    const n = typeof w === "number" || (typeof w === "string" && /^\d+$/.test(w)) ? Number(w) : NaN;
    if (!Number.isInteger(n) || n < FRIST_GRENZEN.min || n > FRIST_GRENZEN.max)
      return `Aufbewahrung: ${f} muss eine ganze Zahl von ${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max} Monaten sein.`;
  }
  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    if (FRIST_FELDER.includes(k)) continue;
    if (!Object.hasOwn(a, k)) continue;
    const w = a[k];
    if (def.typ === "boolean_fix") {
      if (w !== undefined && w !== null && w !== true) {
        return `Aufbewahrung: ${k} darf nicht deaktiviert werden.`;
      }
      continue;
    }
    if (w === undefined || w === null || w === "") continue;
    const n = typeof w === "number" || (typeof w === "string" && /^\d+$/.test(w)) ? Number(w) : NaN;
    const einheit = def.einheit === "tage" ? "Tagen" : "Monaten";
    if (!Number.isInteger(n) || n < def.min || n > def.max) {
      return `Aufbewahrung: ${k} muss eine ganze Zahl von ${def.min} bis ${def.max} ${einheit} sein.`;
    }
  }
  if (Object.hasOwn(a, "loeschsperren") && a.loeschsperren !== undefined) {
    if (!Array.isArray(a.loeschsperren)) return "Aufbewahrung: loeschsperren muss eine Liste sein.";
    for (const sp of a.loeschsperren) {
      if (!istObjekt(sp)) return "Aufbewahrung: Eintrag in loeschsperren ist kein Objekt.";
      if (!SPERR_STATUS_ERLAUBT.has(sp.status)) return "Aufbewahrung: loeschsperren enthält einen ungültigen Status.";
      if (!SPERR_UMFANG_ERLAUBT.has(sp.umfang)) return "Aufbewahrung: loeschsperren enthält einen ungültigen Umfang.";
      if (!kalenderTagGueltig(sp.gueltigAb)) return "Aufbewahrung: loeschsperren enthält ein ungültiges gueltigAb-Datum.";
      if (sp.gueltigBis !== undefined && sp.gueltigBis !== null
          && (!kalenderTagGueltig(sp.gueltigBis) || sp.gueltigBis < sp.gueltigAb)) {
        return "Aufbewahrung: loeschsperren enthält ein ungültiges gueltigBis-Datum.";
      }
      if (sp.status === "abgelaufen" && !sp.gueltigBis) {
        return "Aufbewahrung: abgelaufene Löschsperre ohne gueltigBis.";
      }
      if (sp.status === "aufgehoben" && !kalenderTagGueltig(sp.aufgehobenAm)) {
        return "Aufbewahrung: aufgehobene Löschsperre ohne gültiges aufgehobenAm-Datum.";
      }
      if (sp.datenklassen !== undefined && (!Array.isArray(sp.datenklassen) || sp.datenklassen.some((x) => typeof x !== "string"))) {
        return "Aufbewahrung: loeschsperren.datenklassen muss eine Textliste sein.";
      }
      if (sp.bezugsIds !== undefined && (!Array.isArray(sp.bezugsIds) || sp.bezugsIds.some((x) => typeof x !== "string"))) {
        return "Aufbewahrung: loeschsperren.bezugsIds muss eine Textliste sein.";
      }
    }
  }
  if (Object.hasOwn(a, "fristenHistorie") && a.fristenHistorie !== undefined) {
    if (!Array.isArray(a.fristenHistorie)) return "Aufbewahrung: fristenHistorie muss eine Liste sein.";
    for (const h of a.fristenHistorie) {
      if (!istObjekt(h)) return "Aufbewahrung: Eintrag in fristenHistorie ist kein Objekt.";
      if (h.version !== undefined && (!Number.isSafeInteger(h.version) || h.version < 1)) {
        return "Aufbewahrung: fristenHistorie.version muss eine positive ganze Zahl sein.";
      }
      const zeitWert = h.zeitIso !== undefined ? h.zeitIso : h.zeitpunkt;
      if (zeitWert !== undefined && (typeof zeitWert !== "string" || !Number.isFinite(Date.parse(zeitWert)))) {
        return "Aufbewahrung: fristenHistorie enthält einen ungültigen Zeitstempel.";
      }
      if (h.aenderungen !== undefined && (!Array.isArray(h.aenderungen) || h.aenderungen.some((x) => !istObjekt(x)))) {
        return "Aufbewahrung: fristenHistorie.aenderungen muss eine Objektliste sein.";
      }
    }
  }
  if (a.zuletztGeraeumt !== undefined && a.zuletztGeraeumt !== null
      && !kalenderTagGueltig(a.zuletztGeraeumt))
    return "Aufbewahrung: zuletztGeraeumt ist kein Datum.";
  return null;
}

/** Die drei Fristen eines Betriebs, mit Voreinstellungen aufgefüllt. */
export function fristen(m) {
  const a = (m && m.aufbewahrung) || {};
  /* Nur gültige Werte zählen (ganze Zahl in FRIST_GRENZEN); ein Altwert wie
     1.5 aus der früheren Oberfläche gilt als „Vorgabe" — angezeigt und
     gerechnet. Gelöscht wird mit ihm nie: Der Lauf überspringt einen
     Betrieb mit ungültiger Angabe und meldet ihn (aufbewahrungFehler). */
  const gueltig = (w) => {
    /* Nur eine Zahl oder eine Ziffernfolge (W14 L-2): true, [24] oder „1e1“ sind keine Frist. */
    if (typeof w !== "number" && !(typeof w === "string" && /^\d+$/.test(w))) return null;
    const n = Number(w);
    return Number.isInteger(n) && n >= FRIST_GRENZEN.min && n <= FRIST_GRENZEN.max ? n : null;
  };
  return {
    plandatenMonate: gueltig(a.plandatenMonate) ?? VORGABE.plandatenMonate,
    stammdatenMonate: gueltig(a.stammdatenMonate) ?? VORGABE.stammdatenMonate,
    gruendeMonate: gueltig(a.gruendeMonate) ?? VORGABE.gruendeMonate,
    /* Lohnunterlagen: nur, wenn der Betrieb eine gültige Frist gesetzt hat — keine Vorgabe (Rechtsprüfung offen). */
    ...(gueltig(a.lohnunterlagenMonate) !== null ? { lohnunterlagenMonate: gueltig(a.lohnunterlagenMonate) } : {}),
    ...(gueltig(a.planhistorieMonate) !== null ? { planhistorieMonate: gueltig(a.planhistorieMonate) } : {}),
    zuletztGeraeumt: a.zuletztGeraeumt || null,
  };
}

/**
 * Eine Frist des Betriebs setzen (Oberfläche, Datenschutz). Die drei Fristen wie bisher auf die Grenzen gebracht;
 * lohnunterlagenMonate mit null/leer entfernt („nicht festgelegt“), sonst ebenso begrenzt.
 */
export function aufbewahrungSetzen(m, k, v) {
  const rohAufb = istObjekt(m && m.aufbewahrung) ? m.aufbewahrung : {};
  const f = fristen(m);
  const basis = { ...f, ...rohAufb };
  if ((k === "lohnunterlagenMonate" || k === "planhistorieMonate") && (v === null || v === undefined || v === "")) {
    /** @type {Record<string, any>} */
    const rest = { ...basis };
    delete rest[String(k)];
    return { ...m, aufbewahrung: rest };
  }
  const def = Object.prototype.hasOwnProperty.call(BETRIEB_FRIST_KLASSEN, String(k))
    ? /** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN)[String(k)]
    : null;
  if (def && def.einheit === "tage") {
    const n = Math.round(Number(v));
    const wert = Number.isFinite(n) ? Math.min(def.max, Math.max(def.min, n)) : def.standard;
    return { ...m, aufbewahrung: { ...basis, [k]: wert } };
  }
  return { ...m, aufbewahrung: { ...basis, [k]: fristWert(v) } };
}

/** Schalter CENTRIC_DATENSCHUTZLAUF: „aus", „vorschau" (Vorgabe) oder „an". */
export const DATENSCHUTZ_MODI = Object.freeze(["aus", "vorschau", "an"]);

/** Der Modus aus der Umgebung: Vorgabe „vorschau", unbekannte Werte ebenfalls. */
export function datenschutzModus(wert = typeof process !== "undefined" ? process.env.CENTRIC_DATENSCHUTZLAUF : undefined) {
  const w = String(wert || "").trim().toLowerCase();
  return DATENSCHUTZ_MODI.includes(w) ? w : "vorschau";
}

/** Eine Eingabe der Oberfläche als gültige Frist: ganze Monate, 1 bis 600. */
export function fristWert(v) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return FRIST_GRENZEN.min;
  return Math.min(FRIST_GRENZEN.max, Math.max(FRIST_GRENZEN.min, n));
}

/**
 * Welche Betriebe haben ihre Aufbewahrungsangabe gegenüber dem
 * gespeicherten Stand geändert (oder sind neu)? Nur diese prüft das
 * Speichern streng (gestalt.mjs) — ein ungültiger Altwert in einem anderen
 * Betrieb desselben Raums sperrt sonst das Speichern für alle (N-1).
 * @returns {(m: any) => boolean}
 */
export function aufbewahrungGeaendert(vorher) {
  if (!vorher || !Array.isArray(vorher.mandanten)) return () => true;
  const alt = new Map(vorher.mandanten.filter((m) => m && typeof m === "object")
    .map((m) => [String(m.id), JSON.stringify(m.aufbewahrung ?? null)]));
  return (m) => !alt.has(String(m && m.id)) || alt.get(String(m.id)) !== JSON.stringify(m.aufbewahrung ?? null);
}

/**
 * Ist `s` ein echter Kalendertag `JJJJ-MM-TT` (1970–2999, Schaltjahr exakt, ohne Nachsatz)?
 * @param {any} s @returns {boolean}
 */
export function kalenderTagGueltig(s) {
  if (typeof s !== "string") return false;
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!t) return false;
  const j = Number(t[1]), mo = Number(t[2]), d = Number(t[3]);
  if (j < 1970 || j > 2999) return false;
  const dt = new Date(Date.UTC(j, mo - 1, d));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/**
 * Extrahiert einen echten Kalendertag `JJJJ-MM-TT` aus einem reinen Datum oder strengem ISO-Zeitstempel
 * (`JJJJ-MM-TTTHH:MM[:SS[.s{1,9}]][Z|±HH:MM]`), sonst null. Nachsatz (z. B. `"2023-01-01abc"`, `"2023-01-01T12:00abc"`) wird abgewiesen.
 * @param {any} x @returns {string | null}
 */
function kalenderTagAus(x) {
  if (typeof x !== "string") return null;
  const t = /^(\d{4}-\d{2}-\d{2})(?:$|T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)$/.exec(x);
  return t && kalenderTagGueltig(t[1]) ? t[1] : null;
}

/**
 * A32 (nur Vorschau, ohne Löschwirkung): Der Tag, ab dem ein Eintrag des Bestätigungsprotokolls (`m.bestaetigungen`) aus
 * der Frist laufen könnte: der späteste gültige Kalendertag, den er trägt (Zeit der Bestätigung, Einsatztag, Ende/Beginn
 * des Zeitraums). Ohne erkennbaren Tag null — solche Einträge zählen nicht (lieber mitschleppen als still löschen).
 * @param {any} e @returns {string | null}
 */
export function bestaetigungTag(e) {
  if (!e || typeof e !== "object") return null;
  const tage = [e.zeit, e.datum, e.bis, e.von].map(kalenderTagAus).filter((x) => x !== null);
  return tage.length ? tage.sort().at(-1) ?? null : null;
}

/**
 * A32 (nur Zählen): Wie viele Einträge des Bestätigungsprotokolls lägen vor dem Plandaten-Stichtag? Rein lesend und
 * bewusst NICHT Teil von `vorschau().gesamt`, `raeumen` oder des Berichtstexts: Die Frist des Protokolls (§ 16 Abs. 2 ArbZG
 * nennt zwei Jahre für Arbeitszeitnachweise) ist vom Betreiber/Recht noch nicht freigegeben; es wird nichts gelöscht.
 * Ungültiges `heuteIso` liefert fail-closed 0 (kein RangeError in `minusMonate`).
 * @param {any} m @param {string} heuteIso @returns {number}
 */
export function bestaetigungenFaellig(m, heuteIso) {
  if (!m || !Array.isArray(m.bestaetigungen)) return 0;
  const heute = kalenderTagAus(heuteIso);
  if (!heute) return 0;
  const grenze = stichtage(m, heute).plan;
  return m.bestaetigungen.filter((e) => { const tag = bestaetigungTag(e); return tag !== null && tag < grenze; }).length;
}

/** Die drei Stichtage, ab denen rückwärts gelöscht wird. */
export function stichtage(m, heuteIso) {
  const f = fristen(m);
  return {
    /* Harte Untergrenze (WP-26, H2): Plan-, Zeit- und Stempeldaten werden nie
       vor PLANDATEN_MINDEST Monaten gelöscht — § 16 Abs. 2 ArbZG, § 17 Abs. 1
       MiLoG. Eine kürzere Einstellung warnt in der Vorschau (s. unten), aber
       sie löscht nicht mehr: Vorher genügte eine Planerin mit Frist 1, und der
       Löschlauf nahm Ist-Zeiten und Stempel des Vormonats mit. */
    plan: minusMonate(heuteIso, Math.max(f.plandatenMonate, PLANDATEN_MINDEST)),
    stamm: minusMonate(heuteIso, f.stammdatenMonate),
    grund: minusMonate(heuteIso, f.gruendeMonate),
    /* Standort-Ergebnisse: wie die Gründe (WP-20). */
    standort: minusMonate(heuteIso, f.gruendeMonate),
    fristen: f,
  };
}

/**
 * Moduldaten mit Personenbezug (Registry: `personenfelder`, Schlüssel
 * „personId|JJJJ-MM-TT"), die fällig sind — wie die übrigen Plandaten NUR nach
 * Datum (zweiter Opus-Review M2): Eine Anonymisierung entfernt keine
 * Zuordnungen; danach ist der Schlüssel pseudonym, wie in abweichungen. Und
 * nur nach einer GEPRÜFTEN Aufbewahrungsregel (Betreiber-Ergänzung A3,
 * MODULDATEN_AUFBEWAHRUNG, regelstatus.mjs): Ist sie ungeprüft, abgelaufen
 * oder zurückgezogen, wird nichts gelöscht — die Vorschau zählt es als
 * „zurückgehalten" und verlangt Prüfung/Freigabe. Die Frist ist nie kürzer
 * als die Plandatenfrist (PLANDATEN_MINDEST). Gilt unabhängig vom Schalter.
 *
 * Bewachungsgewerbe (T-08, L-10): Personenfelder von Modulen mit `bewachvFrist` (Wachbuch, Objektbericht)
 * bleiben auch bei geprüfter Regel liegen, solange die Regel keinen berechenbaren BewachV-Fristtyp nennt — heute
 * ist keiner berechenbar (M1: § 21 BewachV knüpft am Kalenderjahresschluss an, nicht am Eintragstag)
 * (`bewachvFristtyp`, BEWACHV_FRISTTYPEN in branchenmodule.mjs). Sie zählen dann als zurückgehalten
 * (`bewachvZurueckgehalten`). Andere Moduldaten sind davon nicht berührt.
 * @returns {{ anzahl: number, zurueckgehalten: number, bewachvZurueckgehalten: number, felder: Record<string, Set<string>> }}
 */
function moduldatenFaellig(m, heuteIso, module, regel) {
  const felder = [...new Set((module || []).flatMap((x) => (x && Array.isArray(x.personenfelder) ? x.personenfelder : [])))];
  const monate = Math.max(Number.isInteger(Number(regel && regel.monate)) ? Number(regel.monate) : PLANDATEN_MINDEST,
    PLANDATEN_MINDEST, fristen(m).plandatenMonate);
  const stichtag = minusMonate(heuteIso, monate);
  const geprueft = regelGeprueft(regel, { heute: String(heuteIso).slice(0, 10) });
  const bewachvFelder = new Set((module || []).flatMap((x) => (x && x.bewachvFrist === true && Array.isArray(x.personenfelder) ? x.personenfelder : [])));
  /* Vorerst nie wahr (BEWACHV_FRISTTYPEN_BERECHENBAR leer, M1): Stichtag Jahresende + N erst nach fachlicher Festlegung. */
  const bewachvLoeschbar = (f) => BEWACHV_FRISTTYPEN_BERECHENBAR.includes(bewachvFristtypVon(regel, f));
  /** @type {Record<string, Set<string>>} */
  const raus = Object.create(null);
  let anzahl = 0;
  let bewachvZurueck = 0;
  for (const f of felder) {
    const inhalt = m[f];
    if (!inhalt || typeof inhalt !== "object" || Array.isArray(inhalt)) continue;
    for (const k of Object.keys(inhalt)) {
      /* Rotationen („Kennung|von“): maßgeblich ist das Ende (bis), nicht der Beginn im Schlüssel — ein laufender oder
         offener Eintrag (Zugehörigkeit ohne Ende, Ziel) wird nie gelöscht. */
      const wert = inhalt[k];
      const tag = f === "rotationen" && istObjekt(wert) ? kalenderTagAus(wert.bis) : tagVon(k);
      if (!tag || tag >= stichtag) continue;                    // unerwartete Form oder in der Frist: bleibt liegen
      if (bewachvFelder.has(f) && !bewachvLoeschbar(f)) { bewachvZurueck++; continue; } // ohne BewachV-Fristtyp: bleibt (T-08)
      (raus[f] = raus[f] || new Set()).add(k);
      anzahl++;
    }
  }
  return geprueft ? { anzahl, zurueckgehalten: bewachvZurueck, bewachvZurueckgehalten: bewachvZurueck, felder: raus }
    /* Ungeprüfte Regel: alles zurückgehalten — der Grund ist dann die Regel, nicht der Fristtyp. */
    : { anzahl: 0, zurueckgehalten: anzahl + bewachvZurueck, bewachvZurueckgehalten: 0, felder: {} };
}

/** Hinweis, wenn eine Aufbewahrungsregel ungeprüft ist und deshalb nichts gelöscht wurde. */
const PRUEFHINWEIS = "Prüfung/Freigabe erforderlich: Die Aufbewahrungsregel für Branchenmodul-Daten bzw. das Modulprotokoll "
  + "ist nicht geprüft (FN-32). Bis dahin wird daraus nichts gelöscht.";
/** Hinweis, wenn Wachbuch-/Objektberichtsfelder mangels BewachV-Fristtyp zurückgehalten sind (T-08). */
const BEWACHV_HINWEIS = "Prüfung/Freigabe erforderlich: Für Wachbuch- und Objektberichtsdaten ist kein BewachV-Fristtyp "
  + "(Anknüpfung an Ereignis, Vertrags- oder Beschäftigungsende) hinterlegt. Bis dahin wird daraus nichts gelöscht.";
/** Hinweis, wenn Übergaben/Dienstbuch wegen vorläufiger Regel AUFB-UEBERGABE-01 zurückgehalten sind (W200, A-8). */
const UEBERGABEN_HINWEIS = "Prüfung/Freigabe erforderlich: Die Aufbewahrungsregel für Übergaben und Dienstbuch "
  + "(AUFB-UEBERGABE-01) ist vorläufig. Bis zur Bestätigung wird daraus nichts gelöscht.";
/** Mindestens ein nichtleerer Freitext (notiz oder grund); vermeidet, dass Leerzeichen in notiz grund verdecken. */
const hatAbwesenheitsText = (a) => !!(a && (String(a.notiz || "").trim() || String(a.grund || "").trim()));

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const eigenSetzen = (o, k, v) => {
  if (k === "__proto__") Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
  else o[k] = v;
};

/**
 * Personenbezug am Abschluss räumen (Review M2): abgewiesene Stempel und
 * Zähler von Personen, die anonymisiert oder nicht mehr im Betrieb sind,
 * und — mit `grundStichtag` (Frist der Gründe) — alle,
 * deren Tag davor liegt. Unverändert: dasselbe Objekt.
 * @param {any} w  m.monatsabschluss
 * @param {{personen?: any[], grundStichtag?: string|null, lohnStichtag?: string|null}} o
 * @returns {{wert: any, entfernt: number}}
 */
export function abschlussPersonenRaeumen(w, { personen, grundStichtag = null, lohnStichtag = null } = {}) {
  if (!istObjekt(w)) return { wert: w, entfernt: 0 };
  /* Abgelegte Revisionen (WP-16c) tragen die ausgegebenen Lohnzeilen je Personalnummer — personenbezogene Stunden.
     Sie sind Lohnunterlagen (W9-Lohn 1) und gehen nur mit einem Stichtag der Lohnunterlagen (lohnStichtag; ohne
     geprüfte Regel null — dann nie). Kennung, Prüfsumme, Zeitpunkt und Berechtigte bleiben immer. */
  let revisionenGeraeumt = 0;
  if (lohnStichtag) {
    const neu = {};
    for (const [mon, e] of Object.entries(w)) {
      const abgelaufen = /^\d{4}-(0[1-9]|1[0-2])$/.test(mon) && `${mon}-31` < lohnStichtag;
      if (!abgelaufen || !istObjekt(e) || !Array.isArray(e.revisionen) || !e.revisionen.some((r) => istObjekt(r) && Array.isArray(r.zeilen))) { eigenSetzen(neu, mon, e); continue; }
      revisionenGeraeumt += e.revisionen.filter((r) => istObjekt(r) && Array.isArray(r.zeilen)).length;
      eigenSetzen(neu, mon, { ...e, revisionen: e.revisionen.map((r) => { if (!istObjekt(r) || !Array.isArray(r.zeilen)) return r;
        const { zeilen: _z, bez: _b, ...rest } = r; void _z; void _b; return { ...rest, zeilenGeloescht: true }; }) });
    }
    if (revisionenGeraeumt) { const inner = abschlussPersonenRaeumen(neu, { personen, grundStichtag }); return { wert: inner.wert, entfernt: inner.entfernt + revisionenGeraeumt }; }
  }
  const aktiv = Array.isArray(personen)
    ? new Set(personen.filter((p) => p && typeof p === "object" && p.anonym !== true).map((p) => String(p.id))) : null;
  const bleibt = (pid) => !aktiv || aktiv.has(String(pid));
  let entfernt = 0;
  const aus = {};
  for (const [mon, e] of Object.entries(w)) {
    if (!istObjekt(e) || (!Array.isArray(e.abgewiesen) && !istObjekt(e.abgewiesenGezaehlt))) { eigenSetzen(aus, mon, e); continue; }
    const abgelaufen = (tag) => !!grundStichtag && String(tag) < grundStichtag;
    const liste = (Array.isArray(e.abgewiesen) ? e.abgewiesen : []).filter((x) => istObjekt(x) && bleibt(x.personId) && !abgelaufen(x.datum));
    const vorher = Array.isArray(e.abgewiesen) ? e.abgewiesen.length : 0;
    /* Zähler hängen am Monat: abgelaufen, wenn der letzte Tag des Monats vor dem Stichtag liegt. */
    const monatAbgelaufen = !!grundStichtag && /^\d{4}-(0[1-9]|1[0-2])$/.test(mon) && `${mon}-31` < grundStichtag;
    const z = istObjekt(e.abgewiesenGezaehlt) ? e.abgewiesenGezaehlt : {};
    const zNeu = monatAbgelaufen ? {} : Object.fromEntries(Object.entries(z).filter(([pid]) => bleibt(pid)));
    const weg = vorher - liste.length + Object.keys(z).length - Object.keys(zNeu).length;
    if (!weg) { eigenSetzen(aus, mon, e); continue; }
    entfernt += weg;
    const { abgewiesen: _a, abgewiesenGezaehlt: _z, ...rest } = e;
    void _a; void _z;
    eigenSetzen(aus, mon, { ...rest, ...(liste.length ? { abgewiesen: liste } : {}), ...(Object.keys(zNeu).length ? { abgewiesenGezaehlt: zNeu } : {}) });
  }
  return entfernt ? { wert: aus, entfernt } : { wert: w, entfernt: 0 };
}

/**
 * Schutz der Lohnunterlagen für einen Lauf (W9-Lohn 1). stichtag: der frühere von Lohn- und Plandatenstichtag, oder null.
 * bleibt(k, tag): ein Freeze-Schlüssel eines Lohnmonats, der nicht vor dem Stichtag liegt (ohne Stichtag: immer).
 * revisionenZurueck(w): abgelegte Revisionen mit Lohnzeilen, die nach der Plandatenfrist fällig wären, aber bleiben.
 */
function lohnSchutz(m, heuteIso, planStichtag, regel) {
  const monate = lohnMonate(m);
  const eigen = lohnStichtag(m, heuteIso, regel);
  const stichtag = eigen ? (eigen < planStichtag ? eigen : planStichtag) : null;
  const monatVon = (k) => String(String(k).split("|")[1] || "").slice(0, 7);
  return {
    stichtag,
    bleibt: (k, tag) => monate.has(monatVon(k)) && !(stichtag && tag < stichtag),
    revisionenZurueck: (w) => {
      if (!istObjekt(w)) return 0;
      let n = 0;
      for (const [mon, e] of Object.entries(w)) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mon) || !(`${mon}-31` < planStichtag)) continue;
        if (stichtag && `${mon}-31` < stichtag) continue;
        if (istObjekt(e) && Array.isArray(e.revisionen)) n += e.revisionen.filter((r) => istObjekt(r) && Array.isArray(r.zeilen)).length;
      }
      return n;
    },
  };
}

/* --------------------------------------------------------------------------
   Vorschau
   -------------------------------------------------------------------------- */

/* S-8 (Betreiberentscheidung Datensicherung 2026-12-03): „Vorläufige Fristen löschen nichts.“ Der Datenschutzlauf und das
   Zurückspielen geben die Arten mit vorläufiger Regel als `gesperrt` mit (loeschregeln.mjs, gesperrteArten): Ihr Stichtag
   wird so früh gesetzt, dass nichts davor liegt — nichts fällig, nichts gelöscht. Ohne Angabe (Oberfläche, Löschlauf der
   Leitung) wie bisher. Moduldaten und Modulprotokoll sperren sich weiter selbst nach ihrem Regelstatus. */
const KEINE_SPERRE = new Set();
/** F23 (d): Codes, die eine Sperrmenge enthalten kann (gesperrteStichtage, raeumen, Löschbuch `ohne`). */
export const SPERR_CODES = Object.freeze(["plan", "stamm", "grund", "standort", "planerRueckgaengig"]);
const NIE = "0000-01-01";
function gesperrteStichtage(st, gesperrt) {
  if (!gesperrt || !gesperrt.size) return st;
  return { ...st,
    ...(gesperrt.has("plan") ? { plan: NIE } : {}),
    ...(gesperrt.has("stamm") ? { stamm: NIE } : {}),
    ...(gesperrt.has("grund") ? { grund: NIE, standort: NIE } : {}),
    /* F23 (c), W179: Standort-Ergebnisse allein sperrbar (Teilausführung, loeschlauf-sperre.mjs loeschlaufTeilplan). */
    ...(gesperrt.has("standort") ? { standort: NIE } : {}) };
}

/* RECHT-1: Die „Anmerkung" eines Abwesenheitsantrags ist derselbe Freitext wie der Grund der Abwesenheit (antragUmsetzen
   kopiert sie dorthin). Sie folgt deshalb derselben Frist; ein Antrag ohne `typ` ist ein Abwesenheitsantrag. */
const antragsTextFaellig = (a, grundStichtag) => {
  if (!a || (a.typ || "abwesenheit") !== "abwesenheit" || !String(a.text || "").trim()) return false;
  const ende = kalenderTagAus(a.bis || a.von);
  return ende !== null && ende < grundStichtag;
};

const istAnonymNm = (nm, pid) => Array.isArray(nm) && nm.length === 3
  && String(nm[0]) === pid
  && (nm[1] === null || nm[1] === "" || nm[1] === `Ausgeschieden ${pid.slice(-4)}`)
  && (nm[2] === null || nm[2] === "");

/* Nur gezieltes Nachschlagen je Abschlussmonat („pid|mon“), kein Durchlauf über istEingefroren. */
function hatRestIstNm(istEingefroren, abschlussMonate, pid) {
  if (!abschlussMonate.length || !istObjekt(istEingefroren)) return false;
  for (const mon of abschlussMonate) {
    const schluessel = `${pid}|${mon}`;
    if (!Object.hasOwn(istEingefroren, schluessel)) continue;
    const e = istEingefroren[schluessel];
    if (istObjekt(e) && Array.isArray(e.nm) && !istAnonymNm(e.nm, pid)) return true;
  }
  return false;
}

/* Die Auswahl der Personen an einem Stichtag der Stammdaten — eine Regel für vorschau() und faelligePersonen(). */
function personenBis(m, stamm) {
  const abschlussMonate = istObjekt(m.monatsabschluss) && istObjekt(m.istEingefroren)
    ? Object.keys(m.monatsabschluss)
    : [];
  return (m.personen || []).filter((p) => {
    /* W248: Anonym mit Resten früherer Personalnummern (über das Speichern anonymisiert) ist nach Fristablauf noch fällig —
       der Löschlauf anonymisiert dann vollständig. Ebenso mit verbliebenen Klartext-Personalangaben (`nm`) im Freeze. */
    if (!p || !p.austritt || (p.anonym && !p.frueherePersonalnummern?.length && !hatRestIstNm(m.istEingefroren, abschlussMonate, String(p.id)))) return false;
    const austritt = kalenderTagAus(p.austritt);
    return austritt !== null && austritt <= stamm;
  });
}

/** Nur die zur Anonymisierung fälligen Personen — gleich vorschau(m, heuteIso).personen (ohne Sperren), aber ohne die
    Zählung der Plandaten, die mit der Größe des Betriebs wächst. @param {any} m @param {string} heuteIso @returns {any[]} */
export function faelligePersonen(m, heuteIso) {
  return personenBis(m, stichtage(m, heuteIso).stamm);
}

/**
 * Was wäre heute fällig? Verändert nichts.
 *
 * personen   zur Anonymisierung fällige Personen
 * plandaten  Anzahl je Feld
 * gruende    Freitexte, die entfallen
 * abgewiesen abgewiesene Stempel/Zähler am Monatsabschluss nach der Frist der Gründe (WP-16)
 * moduldaten Einträge in Modul-Personenfeldern hinter der Frist (nur mit geprüfter Regel)
 * modulprotokoll  Einträge im Modulprotokoll nach dessen Frist (nur mit geprüfter Regel)
 * moduldatenZurueckgehalten, modulprotokollZurueckgehalten  wären fällig, Regel ungeprüft — nicht gelöscht
 * bereichsprotokoll  davon Zuordnungseinträge des Bereichsprotokolls (nur die Zahl)
 * bewachvZurueckgehalten  davon Wachbuch-/Objektberichtsfelder ohne BewachV-Fristtyp (T-08)
 * pruefhinweis  „Prüfung/Freigabe erforderlich", wenn etwas zurückgehalten ist
 * gesamt     Summe aller Eingriffe
 * lohnunterlagenZurueckgehalten  Lohnunterlagen jenseits der Plandatenfrist, die bleiben (eigene Klasse, Rechtsprüfung offen)
 * lohnStichtag  Stichtag der Lohnunterlagen, oder null (keine geprüfte Regel oder keine Frist des Betriebs: nichts löschen)
 *
 * @param {any} m
 * @param {string} heuteIso
 * @param {{ module?: readonly any[], regeln?: { moduldaten?: any, modulprotokoll?: any, lohnunterlagen?: any, uebergaben?: any }, gesperrt?: Set<string> }} [o]
 * @returns {{stichtage: object, personen: Array<object>, plandaten: object, lohnunterlagenZurueckgehalten: number, lohnStichtag: (string|null),
 *   planSumme: number, aenderungen: number, gruende: number, standort: number, abgewiesen: number, krankmeldungen: number, planerRueckgaengig: number, uebergaben?: number, uebergabenZurueckgehalten?: number,
 *   moduldaten: number, modulprotokoll: number, moduldatenZurueckgehalten: number,
 *   modulprotokollZurueckgehalten: number, bereichsprotokoll: number, bewachvZurueckgehalten: number, pruefhinweis: (string|null), gesamt: number,
 *   warnung: (string|null)}}
 */
export function vorschau(m, heuteIso, { module = BRANCHENMODULE, regeln = {}, gesperrt = KEINE_SPERRE } = {}) {
  const halteCodes = aufbewahrungSperrenCodes(m, heuteIso);
  const effektivGesperrt = halteCodes.size ? new Set([...gesperrt, ...halteCodes]) : gesperrt;
  const st = gesperrteStichtage(stichtage(m, heuteIso), effektivGesperrt);
  const personen = personenBis(m, st.stamm);
  const md = halteCodes.has("moduldaten")
    ? { anzahl: 0, zurueckgehalten: 0, bewachvZurueckgehalten: 0, felder: {} }
    : moduldatenFaellig(m, heuteIso, module, regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG);
  /* Löschlauf = kontrolliertes Löschverfahren: auch fristfällige Zuordnungen des Bereichsprotokolls (E-2-Klarstellung 2026-12-03). */
  const mp = halteCodes.has("modulprotokoll")
    ? { faellig: 0, zurueckgehalten: 0, bereichsprotokoll: 0, rest: [] }
    : modulprotokollFaellig(m, heuteIso, { regel: regeln.modulprotokoll || MODULPROTOKOLL_FRIST, zweck: "loeschlauf" });
  const modulprotokoll = mp.faellig;
  /* Lohnunterlagen (W9-Lohn 1): Freeze exportierter Monate und abgelegte Lohnzeilen nur mit eigenem Stichtag — nie früher
     als die Plandaten. Ohne geprüfte Regel und Frist des Betriebs: null, es bleibt alles. */
  const lohnBasis = lohnSchutz(m, heuteIso, st.plan, regeln.lohnunterlagen || LOHNUNTERLAGEN_AUFBEWAHRUNG);
  const lohn = halteCodes.has("lohnunterlagen")
    ? { ...lohnBasis, stichtag: null, bleibt: () => true }
    : lohnBasis;
  let lohnZurueck = 0;

  const plandaten = {};
  let planSumme = 0;
  /* istEingefroren (WP-16, Review H1): das eingefrorene Ist abgeschlossener Monate — Zeitdaten wie die Erfassung. */
  for (const feld of PLAN_FELDER) {
    /* Der Bericht zählt istEingefroren wie bisher immer; Entwurfszellen nur, wenn der Betrieb das Feld trägt (Bericht wie heute). */
    if ((feld === "entwurfAbweichungen" || feld === "einsatzbereiche" || feld === "einsatzortAm") && !(feld in m)) continue;
    const inhalt = m[feld];
    let n = 0;
    if (inhalt && typeof inhalt === "object") {
      for (const k of Object.keys(inhalt)) {
        const tag = tagVon(k);
        if (!(tag && tag < st.plan)) continue;
        if (feld === "istEingefroren" && lohn.bleibt(k, tag)) { lohnZurueck++; continue; }
        n++;
      }
    }
    plandaten[feld] = n;
    planSumme += n;
  }
  for (const feld of MONATS_PLAN_FELDER) {
    if (!(feld in m)) continue;
    const inhalt = m[feld];
    let n = 0;
    if (inhalt && typeof inhalt === "object") for (const k of Object.keys(inhalt)) { const e = monatsEnde(k); if (e && e < st.plan) n++; }
    plandaten[feld] = n;
    planSumme += n;
  }

  /* Standort-Ergebnisse an Stempeln, die älter als die kurze Frist, aber noch nicht als Ganzes fällig sind. */
  let standort = 0;
  if (m.einstempeln && typeof m.einstempeln === "object") {
    for (const [k, e] of Object.entries(m.einstempeln)) {
      const tag = tagVon(k);
      if (tag && tag >= st.plan && tag < st.standort && hatStandort(e)) standort++;
    }
  }

  const aenderungen = (m.aenderungen || [])
    .filter((c) => { const tag = c && kalenderTagAus(c.datum); return tag !== null && tag < st.plan; }).length;

  /* Ein Grund zählt nur, wenn es ihn gibt und die Abwesenheit vorbei ist. */
  const gruende = (m.abwesenheiten || []).filter((a) => {
    if (!hatAbwesenheitsText(a)) return false;
    const ende = kalenderTagAus(a.bis || a.von);
    return ende !== null && ende < st.grund;
  }).length + (Array.isArray(m.anfragen) ? m.anfragen.filter((a) => antragsTextFaellig(a, st.grund)).length : 0);

  /* Fälle der zweistufigen Krankmeldung (RB-2, Review M2): mit der Frist der Gründe — Anmerkung leeren,
     nicht wirksame Fälle entfernen (server/lib/krankmeldung.mjs). */
  const km = faelleFaellig(m.krankmeldungen, st.grund);
  const krankmeldungen = km.entfernen + km.leeren;

  /* Abgewiesene Stempel am Monatsabschluss (WP-16, Review M2): Person, Tag, Uhrzeit — mit der Frist der Gründe. */
  const abgewiesen = abschlussPersonenRaeumen(m.monatsabschluss, { grundStichtag: st.grund, lohnStichtag: lohn.stichtag }).entfernt;
  lohnZurueck += lohn.revisionenZurueck(m.monatsabschluss);
  /* Rückgängig-Daten der Planvorschlag-Übernahme (WP-I7 Stufe 2): fällig nach Datum (Monatsende + Nachfrist, planer-rueckgaengig.mjs). */
  const planerRueckgaengig = effektivGesperrt.has("planerRueckgaengig") ? 0 : rueckgaengigFaellig(m, heuteIso).faellig;
  /* W198 (F31 b): Nachtragsprotokoll — Frist der Plandaten nach dem Tag der Zelle; Gründe ausgeschiedener (auch jetzt fälliger)
     Personen gehen. Nur, wenn der Betrieb das Feld trägt (sonst bytegleich: kein Zähler). */
  const nachtraege = Array.isArray(m[NACHTRAG_FELD])
    ? nachtraegeKuerzen(m[NACHTRAG_FELD], { stichtag: st.plan, anonym: new Set([...anonymeKennungen(m.personen), ...personen.map((p) => String(p.id))]) })
    : null;
  const planNachtraege = nachtraege ? nachtraege.entfernt + nachtraege.geleert : 0;
  /* W200 (A-8): Übergaben und Dienstbuch — gezählt nach dem (gesperrten) Stichtag der Plandaten; gelöscht nur mit geprüfter
     Regel, sonst zurückgehalten. Ohne fällige Einträge keine Angabe (Bericht bytegleich). */
  const ueFaellig = halteCodes.has("uebergaben") ? 0 : Object.values(uebergabenFaellig(m, st.plan)).reduce((a, l) => a + l.length, 0);
  const ueGeprueft = regelGeprueft(regeln.uebergaben || UEBERGABEN_AUFBEWAHRUNG, { heute: String(heuteIso).slice(0, 10) });
  const uebergaben = ueGeprueft ? ueFaellig : 0;

  const warnung = st.fristen.plandatenMonate < PLANDATEN_MINDEST
    ? `Die Frist für Plandaten steht auf ${st.fristen.plandatenMonate} Monaten. `
      + "§ 16 Abs. 2 Arbeitszeitgesetz verlangt eine Mindestaufbewahrung von zwei Jahren "
      + "für die Aufzeichnungen der über acht Stunden werktäglich hinausgehenden Arbeitszeit "
      + "(Mehrarbeitsnachweise) — nicht für alle Plandaten. Weil diese Nachweise in der "
      + "Anwendung nicht getrennt vorliegen, löscht der Lauf Plan-, Zeit- und Stempeldaten "
      + "trotzdem nie vor 24 Monaten. "
      + "In den Branchen des § 2a Schwarzarbeitsbekämpfungsgesetz — darunter "
      + "das Bewachungsgewerbe — kommt § 17 Abs. 1 Mindestlohngesetz hinzu: "
      + "dort sind Beginn, Ende und Dauer der gesamten täglichen Arbeitszeit "
      + "aufzuzeichnen und ebenfalls zwei Jahre bereitzuhalten."
    : null;

  return {
    stichtage: st,
    personen,
    plandaten,
    planSumme,
    aenderungen,
    gruende,
    standort,
    abgewiesen,
    krankmeldungen,
    planerRueckgaengig,
    ...(nachtraege ? { planNachtraege } : {}),
    moduldaten: md.anzahl,
    modulprotokoll,
    moduldatenZurueckgehalten: md.zurueckgehalten,
    modulprotokollZurueckgehalten: mp.zurueckgehalten,
    /* Davon Zuordnungseinträge des Bereichsprotokolls (Person, Tag, Bereich) — nur die Zahl, für den Bericht. */
    bereichsprotokoll: mp.bereichsprotokoll,
    bewachvZurueckgehalten: md.bewachvZurueckgehalten,
    lohnunterlagenZurueckgehalten: lohnZurueck,
    lohnStichtag: lohn.stichtag,
    ...(ueFaellig ? (ueGeprueft ? { uebergaben } : { uebergaben: 0, uebergabenZurueckgehalten: ueFaellig }) : {}),
    pruefhinweis: [(md.zurueckgehalten > md.bewachvZurueckgehalten) || mp.zurueckgehalten ? PRUEFHINWEIS : null,
      md.bewachvZurueckgehalten ? BEWACHV_HINWEIS : null, lohnZurueck ? LOHN_HINWEIS : null,
      ueFaellig && !ueGeprueft ? UEBERGABEN_HINWEIS : null].filter(Boolean).join(" ") || null,
    gesamt: personen.length + planSumme + aenderungen + gruende + standort + abgewiesen + krankmeldungen + md.anzahl + modulprotokoll + planerRueckgaengig
      + planNachtraege + uebergaben,
    warnung,
  };
}

/* --------------------------------------------------------------------------
   Ausführen
   -------------------------------------------------------------------------- */

/* Personenfelder, die beim Anonymisieren vollständig entfernt werden
   (Art.-9-/Schutzangaben, Kontakt-, Lohn-ID- und Geheimnisfelder sowie
   bereits bisher gelöschte Alt-/Schutzfelder). */
export const ANONYM_ENTFERNEN = [
  "mutterschutz", "mutterschutzEinwilligungen", "schwerbehindert", "nachtvorsorge",
  "mobil", "geburtsdatum", "emailVorher", "emailGeaendert", "notfallkontakt", "notfall", "notizen",
  "iban", "steuerId", "sozialversicherung",
  "pushSchluessel", "kalenderVerweis", "kalenderGeheim", "kalenderStand", "zustellung",
  "frueherePersonalnummern", "schutz", "zusatzurlaubSbv", "urlaubVorarbeitgeber", "anonymSeit",
];

/** Eine Person anonymisieren — Kennung bleibt, damit der Plan hält. */
export function anonymisiere(p) {
  const aus = {
    ...p,
    vorname: "",
    /* Ein lesbarer Platzhalter statt einer leeren Zeile: In alten Plänen
       muss noch erkennbar sein, dass dort jemand stand. */
    nachname: `Ausgeschieden ${String(p.id).slice(-4)}`,
    email: "",
    telefon: "",
    personalnummer: "",
    geburtstag: null,
    anschrift: "",
    notiz: "",
    /* Schutzangaben sind besonders schützenswert und für einen
       ausgeschiedenen Menschen ohne jeden Zweck. */
    einschraenkungen: {},
    /* Buchungen im Stundenkonto bleiben (Saldo), ihr Freitext nicht. */
    ...(Array.isArray(p.kontobuchungen) ? { kontobuchungen: p.kontobuchungen.map((b) => ({ ...b, grund: "" })) } : {}),
    anonym: true,
  };
  for (const k of ANONYM_ENTFERNEN) delete aus[k];
  return aus;
}

/**
 * Führt den Löschlauf aus.
 *
 * Der Bericht hat dieselbe Gestalt wie die Vorschau, damit die Oberfläche
 * beides gleich darstellt.
 *
 * F23 (a), W183: Den kontrollierten Standort-Schritt (`standortKontrolliert`) rechnet standortloeschung.mjs (`raeumen`
 * dort; ein Import von monatsabschluss.mjs hier wäre ein Importzyklus). Wer ihn hier verlangt, bekommt einen Fehler
 * statt einer stillen Standortlöschung. `vermerkAus`: Sperrmenge für den Vermerk, wenn sie von der gerechneten abweicht
 * (Standort intern zurückgehalten, aber nicht als zurückgehalten vermerkt).
 *
 * @param {any} m
 * @param {string} heuteIso
 * @param {{ module?: readonly any[], regeln?: { moduldaten?: any, modulprotokoll?: any, lohnunterlagen?: any, uebergaben?: any }, gesperrt?: Set<string>,
 *   sperrVermerk?: boolean, standortKontrolliert?: boolean, vermerkAus?: Set<string> }} [o]
 * @returns {{mandant: object, bericht: any}}
 */
export function raeumen(m, heuteIso, o = {}) {
  if (o.standortKontrolliert === true) throw new Error("raeumen: standortKontrolliert nur über standortloeschung.mjs");
  return raeumenKern(m, heuteIso, o);
}

/** Der Löschlauf ohne kontrollierten Standort-Schritt (siehe raeumen).
 * @param {any} m @param {string} heuteIso
 * @param {{ module?: readonly any[], regeln?: { moduldaten?: any, modulprotokoll?: any, lohnunterlagen?: any, uebergaben?: any }, gesperrt?: Set<string>,
 *   sperrVermerk?: boolean, standortKontrolliert?: boolean, vermerkAus?: Set<string> }} [o]
 * @returns {{mandant: object, bericht: any}}
 */
function raeumenKern(m, heuteIso, { module = BRANCHENMODULE, regeln = {}, gesperrt = KEINE_SPERRE, sperrVermerk = false, vermerkAus = undefined } = {}) {
  /* S-9: Aktive Löschsperren (Top-Level `m.loeschsperren` und verschachtelt `m.aufbewahrung.loeschsperren`)
     sperren betroffene Klassen bzw. den gesamten Betrieb fail-closed. */
  const halteCodes = aufbewahrungSperrenCodes(m, heuteIso);
  const effektivGesperrt = halteCodes.size ? new Set([...gesperrt, ...halteCodes]) : gesperrt;
  /* F23 (d), W179: Mit `sperrVermerk` (nur mit CENTRIC_LOESCHWEG_KONTROLLIERT, vom Aufrufer gesetzt) steht die Sperrmenge
     dieses Laufs als Codes in `aufbewahrung.zuletztGesperrt` — das Löschbuch übernimmt sie (loeschbuch.mjs, `ohne`), damit
     das Nachspielen nach einer Wiederherstellung nicht mehr löscht als dieser Lauf. Ohne: unverändert. */
  const vermerk = sperrVermerk === true
    ? [...new Set([...(vermerkAus || gesperrt), ...halteCodes])].filter((c) => SPERR_CODES.includes(c)).sort()
    : [];
  /* S-9: Alle erweiterten, verschachtelten und individuellen Einträge in `m.aufbewahrung`
     (Block 3/4, Historie, Sperren, Altentscheidungen) bleiben beim Räumen vollständig erhalten;
     nur `zuletztGeraeumt` und ggf. `zuletztGesperrt` werden fortgeschrieben. */
  const rohAufb = istObjekt(m && m.aufbewahrung) ? m.aufbewahrung : {};
  const aufb = () => {
    const aus = { ...fristen(m), ...rohAufb, zuletztGeraeumt: heuteIso };
    if (vermerk.length) aus.zuletztGesperrt = vermerk;
    else delete aus.zuletztGesperrt;
    return aus;
  };
  /* regeln.lohnunterlagen: nur für Prüfungen; die Server-Wege übergeben keine (Rechtsprüfung offen). */
  const plan = vorschau(m, heuteIso, { module, regeln, gesperrt: effektivGesperrt });
  /* S-8: Rückgängig-Daten nur, wenn ihre Regel bestätigt ist (loeschregeln.mjs). */
  const rueck = (/** @type {any} */ x) => (effektivGesperrt.has("planerRueckgaengig") ? x : rueckgaengigRaeumen(x, heuteIso));
  /* Gespeicherte erweiterte/individuelle Fristen (einschl. modulprotokollMonate) bleiben erhalten;
     branchenmodule.mjs wertet modulprotokollMonate bis zur FN-32-Klärung weiterhin nicht aus. */
  /* Urlaubskonten (urlaubsfristen.mjs): Konto anonymisierter Personen entfällt, Freitexte mit der Frist der Gründe. */
  const urlaub = (/** @type {any} */ x) => urlaubskontenBereinigen(x, {
    grundStichtag: effektivGesperrt.has("grund") ? null : (plan.stichtage && plan.stichtage.grund),
    heute: heuteIso,
  });
  /* Anheften (WP-I7 Teil 6, Review #602 B-1/C1): Die Karte „Person|Tag“ geht mit der Plandatenfrist wie die Einteilung selbst (nur nach
     Datum; Anonymisierung lässt den Schlüssel pseudonym, wie in abweichungen). Eine unlesbare Karte bleibt liegen (nie still löschen). */
  const angeheftetRaeumen = (/** @type {any} */ x, /** @type {string} */ stPlan) => {
    if (effektivGesperrt.has("plan") || !istObjekt(x.angeheftet)) return x;
    let geaendert = false;
    const neuA = {};
    for (const [k, v] of Object.entries(x.angeheftet)) {
      const tag = tagVon(k);
      if (tag && tag < stPlan) { geaendert = true; continue; }
      eigenSetzen(neuA, k, v);
    }
    return geaendert ? { ...x, angeheftet: neuA } : x;
  };
  if (plan.gesamt === 0) {
    return {
      mandant: urlaub(berichtigungenBereinigen(angeheftetRaeumen({ ...rueck(m), aufbewahrung: aufb() }, plan.stichtage.plan))),
      bericht: { ...plan, ausgefuehrt: true },
    };
  }
  const st = plan.stichtage;
  const lohnBasis = lohnSchutz(m, heuteIso, st.plan, regeln.lohnunterlagen || LOHNUNTERLAGEN_AUFBEWAHRUNG);
  const lohn = halteCodes.has("lohnunterlagen")
    ? { ...lohnBasis, stichtag: null, bleibt: () => true }
    : lohnBasis;
  const faellig = new Set(plan.personen.map((p) => p.id));
  /* Moduldaten (Personenfelder der Branchenmodule): fällige Schlüssel entfernen (nur geprüfte Regel, nur nach Datum). */
  const md = halteCodes.has("moduldaten")
    ? { anzahl: 0, zurueckgehalten: 0, bewachvZurueckgehalten: 0, felder: {} }
    : moduldatenFaellig(m, heuteIso, module, regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG);
  const moduldatenGeraeumt = Object.fromEntries(Object.entries(md.felder)
    .map(([f, raus]) => [f, Object.fromEntries(Object.entries(m[f]).filter(([k]) => !raus.has(k)))]));

  const gekuerzt = {};
  for (const feld of PLAN_FELDER) {
    const inhalt = m[feld];
    if (PLAN_FELDER_SPAET.has(feld) && !(feld in m)) continue;
    if (!inhalt || typeof inhalt !== "object") { gekuerzt[feld] = inhalt; continue; }
    const neu = {};
    for (const [k, v] of Object.entries(inhalt)) {
      const tag = tagVon(k);
      /* Ein Schlüssel ohne erkennbares Datum bleibt liegen. Lieber eine
         unerwartete Form mitschleppen als sie stillschweigend löschen.
         Freeze exportierter Monate: Lohnunterlage, eigene Frist (W9-Lohn 1). */
      if (tag && tag < st.plan && !(feld === "istEingefroren" && lohn.bleibt(k, tag))) continue;
      /* Standort-Ergebnisse gehen früher als der Stempel selbst (WP-20); die Zeiten bleiben. */
      if (feld === "einstempeln" && tag && tag < st.standort && hatStandort(v)) {
        eigenSetzen(neu, k, ohneStandort(v));
        continue;
      }
      eigenSetzen(neu, k, v);
    }
    gekuerzt[feld] = neu;
  }
  for (const feld of MONATS_PLAN_FELDER) {
    if (!(feld in m)) continue;
    const inhalt = m[feld];
    if (!inhalt || typeof inhalt !== "object" || Array.isArray(inhalt)) { gekuerzt[feld] = inhalt; continue; }
    gekuerzt[feld] = Object.fromEntries(Object.entries(inhalt).filter(([k]) => { const e = monatsEnde(k); return !(e && e < st.plan); }));
  }
  if (istObjekt(m.angeheftet))
    gekuerzt.angeheftet = angeheftetRaeumen(m, st.plan).angeheftet;
  const personenNeu = (m.personen || []).map((p) => (faellig.has(p.id)
    ? { ...anonymisiere(p), anonymSeit: (p.anonym && p.anonymSeit) || heuteIso } : p));
  /* W198 (F31 b): Nachtragsprotokoll mit der Plandatenfrist und der Anonymisierung (siehe vorschau). */
  if (Array.isArray(m[NACHTRAG_FELD]))
    gekuerzt[NACHTRAG_FELD] = nachtraegeKuerzen(m[NACHTRAG_FELD], { stichtag: st.plan, anonym: anonymeKennungen(personenNeu) }).liste;
  /* W200 (A-8): Übergaben und Dienstbuch nur mit geprüfter Regel (vorschau zählt sie dann in `uebergaben`). */
  if (plan.uebergaben) {
    const raus = uebergabenFaellig(m, st.plan);
    for (const f of UEBERGABE_FELDER) if (raus[f].length) gekuerzt[f] = m[f].filter((e) => !raus[f].includes(e));
  }
  /* Personalangaben im Freeze (WP-16, Nachtrag dritter Review H-1: `nm` je Person und Monat für die Lohnausgabe)
     gehen mit der Anonymisierung — wie im Personalstamm. */
  if (istObjekt(gekuerzt.istEingefroren) && faellig.size) {
    const anonym = new Map(personenNeu.filter((p) => faellig.has(p.id)).map((p) => [String(p.id), p]));
    const neu = {};
    for (const [k, v] of Object.entries(gekuerzt.istEingefroren)) {
      const a = anonym.get(String(k).split("|")[0]);
      eigenSetzen(neu, k, a && istObjekt(v) && Array.isArray(v.nm) ? { ...v, nm: [a.personalnummer || a.id, a.nachname ?? null, a.vorname ?? null] } : v);
    }
    gekuerzt.istEingefroren = neu;
  }
  /* Abgewiesene Stempel (WP-16, Review M2): nach der Frist der Gründe und mit der Anonymisierung der Person. */
  if (istObjekt(m.monatsabschluss))
    gekuerzt.monatsabschluss = abschlussPersonenRaeumen(m.monatsabschluss, { personen: personenNeu, grundStichtag: st.grund, lohnStichtag: lohn.stichtag }).wert;

  return {
    mandant: urlaub(berichtigungenBereinigen({
      ...rueck(m),
      ...gekuerzt,
      personen: personenNeu,
      aenderungen: (m.aenderungen || [])
        .filter((c) => { const tag = c && kalenderTagAus(c.datum); return !(tag !== null && tag < st.plan); }),
      abwesenheiten: (m.abwesenheiten || []).map((a) => {
        if (!a) return a;
        const ende = kalenderTagAus(a.bis || a.von);
        if (ende === null || ende >= st.grund) return a;
        if (!hatAbwesenheitsText(a)) return a;
        /* Nur der Text geht. Art und Zeitraum bleiben — ohne sie stimmt
           keine Fehlzeitenstatistik mehr. */
        return { ...a, notiz: "", grund: "", grundGeloescht: heuteIso };
      }),
      /* RECHT-1: ebenso der Freitext am Abwesenheitsantrag; der Antrag selbst bleibt. */
      ...(Array.isArray(m.anfragen) ? { anfragen: m.anfragen.map((a) => (antragsTextFaellig(a, st.grund)
        ? { ...a, text: "", grundGeloescht: heuteIso } : a)) } : {}),
      /* RB-2 (Review M2): Fälle der Krankmeldung mit der Frist der Gründe — nicht wirksame entfernen,
         wirksamen die Anmerkung nehmen. */
      ...(Array.isArray(m.krankmeldungen) ? { krankmeldungen: faelleRaeumen(m.krankmeldungen, st.grund, heuteIso) } : {}),
      ...moduldatenGeraeumt,
      ...(plan.modulprotokoll ? { einstellungen: { ...m.einstellungen,
        modulprotokoll: modulprotokollFaellig(m, heuteIso, { regel: regeln.modulprotokoll || MODULPROTOKOLL_FRIST, zweck: "loeschlauf" }).rest } } : {}),
      aufbewahrung: aufb(),
    })),
    bericht: { ...plan, ausgefuehrt: true },
  };
}

/** „1 Person" statt „1 Personen" — Zahlen im Text sind kein Formular. */
const zahlwort = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

/** Ein Satz für die Oberfläche und fürs Protokoll. */
export function berichtstext(b, { faellig = false } = {}) {
  /* Vorschau und Rückfrage: Es ist noch nichts geschehen — „zu löschen“ statt „gelöscht“. */
  const tat = (getan, offen) => (faellig ? offen : getan);
  if (!b) return "Nichts fällig — alle Fristen eingehalten.";
  if (b.gesamt === 0) return b.pruefhinweis || "Nichts fällig — alle Fristen eingehalten.";
  const teile = [];
  if (b.personen.length)
    teile.push(`${zahlwort(b.personen.length, "Person", "Personen")} ${tat("anonymisiert", "zu anonymisieren")}`);
  if (b.planSumme)
    teile.push(`${zahlwort(b.planSumme, "Plan- oder Zeiteintrag", "Plan- und Zeiteinträge")} ${tat("gelöscht", "zu löschen")}`);
  if (b.aenderungen)
    teile.push(`${zahlwort(b.aenderungen, "Änderungsvermerk", "Änderungsvermerke")} ${tat("gelöscht", "zu löschen")}`);
  if (b.planNachtraege)
    teile.push(`${zahlwort(b.planNachtraege, "Eintrag", "Einträge")} im Nachtragsprotokoll ${tat("gelöscht oder geleert", "zu löschen oder zu leeren")}`);
  /* FN:S3 / M22-SPLIT-S3-UX: STEMPEL_UNVERAENDERLICH wird in der Datenschutz-Ansicht (datenschutz.jsx / LoeschKategorien) mit dem kontrollierten Server-Löschschritt abgeglichen. */
  if (b.standort)
    teile.push(`${zahlwort(b.standort, "Standort-Ergebnis", "Standort-Ergebnisse")} ${tat("entfernt", "zu entfernen")}`);
  if (b.gruende)
    teile.push(`${zahlwort(b.gruende, "Abwesenheitsgrund", "Abwesenheitsgründe")} ${tat("entfernt", "zu entfernen")}`);
  if (b.krankmeldungen)
    teile.push(`${zahlwort(b.krankmeldungen, "Krankmeldungsfall", "Krankmeldungsfälle")} ${tat("bereinigt", "zu bereinigen")}`);
  if (b.abgewiesen)
    teile.push(`${zahlwort(b.abgewiesen, "abgewiesener Stempel", "abgewiesene Stempel")} am Monatsabschluss ${tat("entfernt", "zu entfernen")}`);
  if (b.moduldaten)
    teile.push(`${zahlwort(b.moduldaten, "Modulzuordnung", "Modulzuordnungen")} ${tat("entfernt", "zu entfernen")}`);
  if (b.uebergaben)
    teile.push(`${zahlwort(b.uebergaben, "Übergabe- oder Dienstbucheintrag", "Übergabe- und Dienstbucheinträge")} ${tat("gelöscht", "zu löschen")}`);
  if (b.planerRueckgaengig)
    teile.push(`${zahlwort(b.planerRueckgaengig, "Rückgängig-Datensatz", "Rückgängig-Datensätze")} der Planvorschlag- und Verbessern-Übernahme ${tat("entfernt", "zu entfernen")}`);
  if (b.modulprotokoll)
    teile.push(`${zahlwort(b.modulprotokoll, "Eintrag", "Einträge")} im Modulprotokoll ${tat("entfernt", "zu entfernen")}`
      + (b.bereichsprotokoll ? ` (davon ${zahlwort(b.bereichsprotokoll, "Eintrag", "Einträge")} des Bereichsprotokolls)` : ""));
  if (!teile.length) return b.pruefhinweis || "Nichts fällig — alle Fristen eingehalten.";
  return `${teile.join(", ")}.${b.pruefhinweis ? ` ${b.pruefhinweis}` : ""}`;
}

/* ==========================================================================
   ERWEITERTE FRISTEN, BLOCK-3-KOMMUNIKATION UND BLOCK-4-BRANCHEN/QUALI/LOHN
   (S-9 Blöcke 1, 3, 4 & §7 — rein lesende Zähl- und Vorschauhelfer)

   Alle Helfer unten sind streng seiteneffektfrei, mutieren den Betrieb nie
   und löschen selbst nichts — auch nicht bei `modus === "an"`.
   Eine Löschfreigabe (`loeschbar: true`) wird nur angezeigt, wenn die
   jeweilige Regel bestätigt, keine aktive Löschsperre wirksam und
   `modus === "an"` gesetzt ist.
   ========================================================================== */

function minusTage(isoTag, tage) {
  const tag = kalenderTagAus(isoTag);
  if (!tag) throw new RangeError(`Ungültiges Datum: ${isoTag}`);
  const n = typeof tage === "number" ? tage
    : (typeof tage === "string" && /^\d+$/.test(tage) ? Number(tage) : NaN);
  if (!Number.isSafeInteger(n) || n < 0 || n > 36500) throw new RangeError(`Ungültige Tagesfrist: ${tage}`);
  const [j, mo, t] = tag.split("-").map(Number);
  const dt = new Date(Date.UTC(j, mo - 1, t - n));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${ZWEI(dt.getUTCMonth() + 1)}-${ZWEI(dt.getUTCDate())}`;
}

function modusNormal(wert) {
  const w = String(wert || "vorschau").trim().toLowerCase();
  return DATENSCHUTZ_MODI.includes(w) ? w : "vorschau";
}

function ersterGueltigerTag(e, felder) {
  if (!istObjekt(e)) return null;
  for (const f of felder) {
    const t = kalenderTagAus(e[f]);
    if (t) return t;
  }
  return null;
}

/** Erkennt Wachbuch- oder Objektberichtseinträge, damit sie nie als normale Nachricht gelten. */
function istBewachvEintrag(e) {
  if (!istObjekt(e)) return false;
  const art = String(e.art || e.typ || e.kategorie || e.quelle || "").trim().toLowerCase();
  return art === "wachbuch" || art === "objektbericht" || art === "objektberichte"
    || e.bewachv === true || e.bewachvFrist === true;
}

function kombinierteSperren(m, zusatz = undefined) {
  const teile = [];
  if (Array.isArray(zusatz)) teile.push(...zusatz);
  if (istObjekt(m)) {
    if (Array.isArray(m.loeschsperren)) teile.push(...m.loeschsperren);
    if (istObjekt(m.aufbewahrung) && Array.isArray(m.aufbewahrung.loeschsperren)) {
      teile.push(...m.aufbewahrung.loeschsperren);
    }
  }
  if (!teile.length) return [];
  const gesehen = new Set();
  const raus = [];
  for (const s of teile) {
    if (!istObjekt(s)) continue;
    const key = s.id !== undefined ? `${String(s.mandantId ?? "")}|${String(s.id)}|${String(s.status ?? "")}` : null;
    if (key !== null && gesehen.has(key)) continue;
    if (key !== null) gesehen.add(key);
    raus.push(s);
  }
  return raus;
}

/**
 * Liefert alle Klassen-Codes, die durch aktive Löschsperren (Top-Level
 * `m.loeschsperren` oder verschachtelt `m.aufbewahrung.loeschsperren`) am
 * Stichtag blockiert sind. Bei strukturell ungültiger Sperrenliste werden
 * fail-closed sämtliche Klassen gesperrt.
 * @param {any} m
 * @param {string} heuteIso
 * @returns {Set<string>}
 */
export function aufbewahrungSperrenCodes(m, heuteIso) {
  if (!istObjekt(m)) return new Set();
  const direktUngueltig = Object.hasOwn(m, "loeschsperren") && m.loeschsperren !== undefined && !Array.isArray(m.loeschsperren);
  const nestUngueltig = istObjekt(m.aufbewahrung)
    && Object.hasOwn(m.aufbewahrung, "loeschsperren")
    && m.aufbewahrung.loeschsperren !== undefined
    && !Array.isArray(m.aufbewahrung.loeschsperren);
  if (direktUngueltig || nestUngueltig) return new Set(ALLE_SPERR_CODES_ERWEITERT);
  const sperren = kombinierteSperren(m);
  if (!sperren.length) return new Set();
  const mandantId = m.id !== undefined ? String(m.id) : null;
  const aus = new Set();
  for (const [code, aliase] of Object.entries(SPERR_KLASSEN_ALIASSE)) {
    if (sperrenFuer(sperren, aliase, heuteIso, { mandantId }).length > 0) aus.add(code);
  }
  return aus;
}

function sperrenFuer(sperren, aliase, heute, { mandantId = null, personId = null, vorgangId = null } = {}) {
  if (!Array.isArray(sperren) || !sperren.length) return [];
  const gesehen = new Set();
  const raus = [];
  for (const alias of aliase) {
    for (const s of sperrenAktivFuerKlasse(sperren, alias, heute, { mandantId, personId, vorgangId })) {
      const k = s && s.id !== undefined ? String(s.id) : s;
      if (gesehen.has(k)) continue;
      gesehen.add(k);
      raus.push(s);
    }
  }
  return raus;
}

/**
 * Alle Block-1/3/4/§7-Fristen eines Betriebs mit Vorgaben aufgefüllt und
 * gegen Minima/Obergrenzen abgesichert (ohne `fristen(m)` zu verändern).
 * `lohnunterlagenMonate` bleibt `null`, solange nicht gesetzt („Rechtsprüfung offen“).
 * @param {any} m
 */
export function erweiterteFristen(m) {
  const a = istObjekt(m && m.aufbewahrung) ? m.aufbewahrung : {};
  /** @type {Record<string, any>} */
  const aus = {};
  for (const [k, def] of Object.entries(/** @type {Record<string, any>} */ (BETRIEB_FRIST_KLASSEN))) {
    if (def.typ === "boolean_fix") {
      aus[k] = true;
      continue;
    }
    const roh = Object.prototype.hasOwnProperty.call(a, k) ? a[k] : undefined;
    if (roh === undefined || roh === null || roh === "") {
      aus[k] = def.standard;
      continue;
    }
    const n = typeof roh === "number" ? roh
      : (typeof roh === "string" && /^\d+$/.test(roh) ? Number(roh) : NaN);
    if (!Number.isSafeInteger(n)) {
      aus[k] = def.standard;
    } else if (n < def.min) {
      aus[k] = def.min;
    } else if (n > def.max) {
      aus[k] = def.max;
    } else {
      aus[k] = n;
    }
  }
  aus.zuletztGeraeumt = a.zuletztGeraeumt || null;
  return aus;
}

function effektiverMandantFuerFristen(m, fristenOverride) {
  if (!fristenOverride) return { ok: true, mandant: m, fehler: [] };
  const pr = validiereBetriebsFristen(fristenOverride, { bisher: m.aufbewahrung, mandant: m });
  if (!pr.ok || !pr.werte) return { ok: false, mandant: m, fehler: pr.fehler };
  const altAufb = istObjekt(m.aufbewahrung) ? m.aufbewahrung : {};
  return { ok: true, mandant: { ...m, aufbewahrung: { ...altAufb, ...pr.werte } }, fehler: [] };
}

/**
 * Rein lesende Zähl- und Vorschaufunktion für alle 10 betrieblichen
 * Kommunikationsklassen (S-9 Block 3).
 *
 * Schutzregeln:
 * - Offene/laufende Vorgänge und unbestätigte Notrufe sind geschützt.
 * - Aktive Löschsperren halten betroffene Einträge zurück.
 * - Verknüpfte Stamm-, Vertrags-, Plan- und Abrechnungsdaten bleiben unberührt.
 * - Gesundheits-Freitexte an Abwesenheitsanträgen werden gesondert auf der
 *   kürzeren Frist `gruendeMonate` ausgewiesen.
 * - Wachbuch- und Objektberichtseinträge werden niemals als gewöhnliche
 *   Nachrichten gezählt oder gelöscht.
 *
 * @param {any} m
 * @param {string} heuteIso
 * @param {{ fristen?: any, loeschsperren?: any[], regeln?: Record<string, any>, modus?: string }} [opts]
 */
export function kommunikationFaellig(m, heuteIso, opts = {}) {
  const modus = modusNormal(opts && opts.modus);
  const heute = kalenderTagAus(heuteIso);
  if (!istObjekt(m) || !heute) {
    return {
      ok: false,
      nurVorschau: true,
      modus,
      stichtagHeute: heute,
      fehler: [!istObjekt(m) ? "Mandant muss ein Objekt sein." : `Ungültiges Datum: ${String(heuteIso)}`],
      klassen: {},
      gesamtFaellig: 0,
      gesamtZurueckgehalten: 0,
      gesamtGesperrt: 0,
      gesamtOffen: 0,
      freitexteGruendeFrist: 0,
      verknuepfteDatenGeschuetzt: true,
      hinweise: [],
    };
  }
  const eff = effektiverMandantFuerFristen(m, opts && opts.fristen);
  if (!eff.ok) {
    return {
      ok: false,
      nurVorschau: true,
      modus,
      stichtagHeute: heute,
      fehler: eff.fehler,
      klassen: {},
      gesamtFaellig: 0,
      gesamtZurueckgehalten: 0,
      gesamtGesperrt: 0,
      gesamtOffen: 0,
      freitexteGruendeFrist: 0,
      verknuepfteDatenGeschuetzt: true,
      hinweise: [],
    };
  }

  const f = erweiterteFristen(eff.mandant);
  const grundStichtag = minusMonate(heute, f.gruendeMonate);
  const regeln = istObjekt(opts && opts.regeln) ? opts.regeln : {};
  const sperren = kombinierteSperren(m, opts && opts.loeschsperren);
  const mandantId = m.id !== undefined ? String(m.id) : null;
  const listeVon = (feld) => (Array.isArray(m[feld]) ? m[feld] : []);
  const regelOk = (name, standardRegel = null) => {
    const r = Object.prototype.hasOwnProperty.call(regeln, name) ? regeln[name] : standardRegel;
    return r ? regelGeprueft(r, { heute }) : false;
  };

  /**
   * Baut das einheitliche Ergebnis je Klasse (fail-closed: vorläufige Regeln
   * zählen unter `zurueckgehalten`, nicht unter `faellig`).
   */
  const bewerteListe = ({ klasse, frist, einheit, stichtag, aliase, eintraege, regelBestaetigt, pruef }) => {
    let faellig = 0;
    let zurueckgehalten = 0;
    let gesperrtDurchSperre = 0;
    let geschuetztOffen = 0;
    let geschuetztBewachv = 0;
    let gesamt = 0;

    for (const e of eintraege) {
      if (!istObjekt(e)) continue;
      gesamt++;
      const urteil = pruef(e);
      if (urteil === "ignoriert") { gesamt--; continue; }
      if (urteil === "bewachv") { geschuetztBewachv++; continue; }
      if (urteil === "offen") { geschuetztOffen++; continue; }
      if (urteil !== "alt") continue;

      const aktive = sperrenFuer(sperren, aliase, heute, {
        mandantId,
        personId: e.personId !== undefined ? e.personId : null,
        vorgangId: e.id !== undefined ? e.id : null,
      });
      if (aktive.length > 0) {
        gesperrtDurchSperre++;
      } else if (!regelBestaetigt) {
        zurueckgehalten++;
      } else {
        faellig++;
      }
    }

    return {
      klasse,
      frist,
      einheit,
      stichtag,
      gesamt,
      faellig,
      zurueckgehalten,
      gesperrtDurchSperre,
      geschuetztOffen,
      geschuetztBewachv,
      kandidatenGesamt: faellig + zurueckgehalten,
      regelBestaetigt,
      loeschbar: modus === "an" && regelBestaetigt && faellig > 0,
    };
  };

  const stMitteilungen = minusMonate(heute, f.mitteilungenMonate);
  const stAushaengAblauf = minusTage(heute, f.aushaengeTageNachAblauf);
  const stAushaengOhne = minusMonate(heute, f.aushaengeOhneAblaufMonate);
  const stWuensche = minusMonate(heute, f.wuenscheMonate);
  const stTausch = minusMonate(heute, f.schichttauschMonate);
  const stZurueck = minusMonate(heute, f.antraegeZurueckgezogenMonate);
  const stAbwAntrag = minusMonate(heute, f.abwesenheitsantraegeMonate);
  const stUebergaben = minusMonate(heute, Math.max(f.uebergabenMonate, PLANDATEN_MINDEST));
  const stNotrufe = minusTage(heute, f.notrufeTageNachAbschluss);
  const stSysBenachr = minusTage(heute, f.systembenachrichtigungenTage);

  const freitexteGruendeFrist = listeVon("anfragen").filter((a) => antragsTextFaellig(a, grundStichtag)).length;

  const klassen = {
    mitteilungen: bewerteListe({
      klasse: "mitteilungen",
      frist: f.mitteilungenMonate,
      einheit: "monate",
      stichtag: stMitteilungen,
      aliase: ["mitteilungen", "mitteilungenMonate", "nachrichten"],
      eintraege: [...listeVon("nachrichten"), ...listeVon("mitteilungen")],
      regelBestaetigt: regelOk("mitteilungen"),
      pruef: (e) => {
        if (istBewachvEintrag(e)) return "bewachv";
        const tag = ersterGueltigerTag(e, ["zeit", "erstelltAm", "datum"]);
        return tag && tag < stMitteilungen ? "alt" : "inFrist";
      },
    }),
    aushaengeAbgelaufen: bewerteListe({
      klasse: "aushaengeAbgelaufen",
      frist: f.aushaengeTageNachAblauf,
      einheit: "tage",
      stichtag: stAushaengAblauf,
      aliase: ["aushaenge", "aushaengeAbgelaufen", "aushaengeTageNachAblauf"],
      eintraege: listeVon("aushaenge"),
      regelBestaetigt: regelOk("aushaengeAbgelaufen"),
      pruef: (e) => {
        if (istBewachvEintrag(e)) return "bewachv";
        const ablauf = ersterGueltigerTag(e, ["gueltigBis", "ablauf", "ablaufAm"]);
        if (!ablauf) return "ignoriert";
        if (ablauf >= heute) return "offen";
        return ablauf < stAushaengAblauf ? "alt" : "inFrist";
      },
    }),
    aushaengeOhneAblauf: bewerteListe({
      klasse: "aushaengeOhneAblauf",
      frist: f.aushaengeOhneAblaufMonate,
      einheit: "monate",
      stichtag: stAushaengOhne,
      aliase: ["aushaenge", "aushaengeOhneAblauf", "aushaengeOhneAblaufMonate"],
      eintraege: listeVon("aushaenge"),
      regelBestaetigt: regelOk("aushaengeOhneAblauf"),
      pruef: (e) => {
        if (istBewachvEintrag(e)) return "bewachv";
        if (ersterGueltigerTag(e, ["gueltigBis", "ablauf", "ablaufAm"])) return "ignoriert";
        const start = ersterGueltigerTag(e, ["veroeffentlichtAm", "erstelltAm", "zeit", "datum", "von"]);
        return start && start < stAushaengOhne ? "alt" : "inFrist";
      },
    }),
    wuensche: bewerteListe({
      klasse: "wuensche",
      frist: f.wuenscheMonate,
      einheit: "monate",
      stichtag: stWuensche,
      aliase: ["wuensche", "wuenscheMonate"],
      eintraege: listeVon("wuensche"),
      regelBestaetigt: regelOk("wuensche"),
      pruef: (e) => {
        if (e.status === "offen" || e.offen === true) return "offen";
        const tag = ersterGueltigerTag(e, ["bis", "datum", "zeit", "von"])
          || (e.monat ? monatsEnde(e.monat) : null);
        return tag && tag < stWuensche ? "alt" : "inFrist";
      },
    }),
    schichttausch: bewerteListe({
      klasse: "schichttausch",
      frist: f.schichttauschMonate,
      einheit: "monate",
      stichtag: stTausch,
      aliase: ["schichttausch", "schichttauschMonate", "tausch"],
      eintraege: [
        ...listeVon("tausch"),
        ...listeVon("anfragen").filter((a) => istObjekt(a) && a.typ === "tausch"),
      ],
      regelBestaetigt: regelOk("schichttausch"),
      pruef: (e) => {
        if (!e.status || e.status === "offen" || e.status === "ausstehend" || e.offen === true) return "offen";
        const tag = ersterGueltigerTag(e, ["entschiedenAm", "abgeschlossenAm", "bis", "datum", "zeit", "von"]);
        return tag && tag < stTausch ? "alt" : "inFrist";
      },
    }),
    antraegeZurueckgezogen: bewerteListe({
      klasse: "antraegeZurueckgezogen",
      frist: f.antraegeZurueckgezogenMonate,
      einheit: "monate",
      stichtag: stZurueck,
      aliase: ["antraegeZurueckgezogen", "antraegeZurueckgezogenMonate", "anfragen"],
      eintraege: listeVon("anfragen"),
      regelBestaetigt: regelOk("antraegeZurueckgezogen"),
      pruef: (e) => {
        if (e.status !== "zurueckgezogen" && e.status !== "abgelehnt" && e.status !== "storniert") return "ignoriert";
        const tag = ersterGueltigerTag(e, ["zurueckgezogenAm", "abgelehntAm", "entschiedenAm", "zeit", "bis", "von"]);
        return tag && tag < stZurueck ? "alt" : "inFrist";
      },
    }),
    abwesenheitsantraege: {
      ...bewerteListe({
        klasse: "abwesenheitsantraege",
        frist: f.abwesenheitsantraegeMonate,
        einheit: "monate",
        stichtag: stAbwAntrag,
        aliase: ["abwesenheitsantraege", "abwesenheitsantraegeMonate", "anfragen"],
        eintraege: listeVon("anfragen"),
        regelBestaetigt: regelOk("abwesenheitsantraege"),
        pruef: (e) => {
          if ((e.typ || "abwesenheit") !== "abwesenheit") return "ignoriert";
          if (e.status === "zurueckgezogen" || e.status === "abgelehnt" || e.status === "storniert") return "ignoriert";
          if (!e.status || e.status === "offen" || e.status === "ausstehend" || e.offen === true) return "offen";
          const tag = ersterGueltigerTag(e, ["bis", "von"]);
          return tag && tag < stAbwAntrag ? "alt" : "inFrist";
        },
      }),
      freitexteNachGruendeFrist: freitexteGruendeFrist,
      gruendeStichtag: grundStichtag,
    },
    uebergaben: bewerteListe({
      klasse: "uebergaben",
      frist: Math.max(f.uebergabenMonate, PLANDATEN_MINDEST),
      einheit: "monate",
      stichtag: stUebergaben,
      aliase: ["uebergaben", "uebergabenMonate", "dienstbuch"],
      eintraege: [...listeVon("uebergaben"), ...listeVon("dienstbuch")],
      regelBestaetigt: regelOk("uebergaben", UEBERGABEN_AUFBEWAHRUNG),
      pruef: (e) => {
        if (istBewachvEintrag(e)) return "bewachv";
        if (e.offen === true || e.status === "offen") return "offen";
        const tag = ersterGueltigerTag(e, ["datum", "zeit"]);
        return tag && tag < stUebergaben ? "alt" : "inFrist";
      },
    }),
    notrufe: bewerteListe({
      klasse: "notrufe",
      frist: f.notrufeTageNachAbschluss,
      einheit: "tage",
      stichtag: stNotrufe,
      aliase: ["notrufe", "notrufeTageNachAbschluss"],
      eintraege: listeVon("notrufe"),
      regelBestaetigt: regelOk("notrufe"),
      pruef: (e) => {
        const abschluss = ersterGueltigerTag(e, ["bestaetigt"]);
        if (!abschluss || e.offen === true || e.status === "offen" || e.sperre === true) return "offen";
        return abschluss < stNotrufe ? "alt" : "inFrist";
      },
    }),
    systembenachrichtigungen: bewerteListe({
      klasse: "systembenachrichtigungen",
      frist: f.systembenachrichtigungenTage,
      einheit: "tage",
      stichtag: stSysBenachr,
      aliase: ["systembenachrichtigungen", "systembenachrichtigungenTage", "benachrichtigungen"],
      eintraege: [...listeVon("benachrichtigungen"), ...listeVon("systembenachrichtigungen")],
      regelBestaetigt: regelOk("systembenachrichtigungen"),
      pruef: (e) => {
        if (istBewachvEintrag(e)) return "bewachv";
        const tag = ersterGueltigerTag(e, ["zeit", "erstelltAm", "datum"]);
        return tag && tag < stSysBenachr ? "alt" : "inFrist";
      },
    }),
  };

  const werte = Object.values(klassen);
  const gesamtFaellig = werte.reduce((s, x) => s + x.faellig, 0);
  const gesamtZurueckgehalten = werte.reduce((s, x) => s + x.zurueckgehalten, 0);
  const gesamtGesperrt = werte.reduce((s, x) => s + x.gesperrtDurchSperre, 0);
  const gesamtOffen = werte.reduce((s, x) => s + x.geschuetztOffen, 0);
  const bewachvGeschuetzt = werte.reduce((s, x) => s + x.geschuetztBewachv, 0);

  const hinweise = [];
  if (gesamtZurueckgehalten > 0) {
    hinweise.push("Vorläufige Kommunikationsregeln halten fällige Einträge bis zur Bestätigung zurück.");
  }
  if (gesamtGesperrt > 0) {
    hinweise.push("Aktive Löschsperren blockieren betroffene Einträge unabhängig von der Frist.");
  }
  if (freitexteGruendeFrist > 0) {
    hinweise.push("Gesundheits-Freitexte an Abwesenheitsanträgen richten sich nach der kürzeren Frist gruendeMonate (Art. 9 DSGVO).");
  }
  if (bewachvGeschuetzt > 0) {
    hinweise.push("Wachbuch- und Objektberichtseinträge sind aus den gewöhnlichen Nachrichtenklassen ausgeschlossen (§ 21 BewachV).");
  }

  return {
    ok: true,
    nurVorschau: true,
    modus,
    stichtagHeute: heute,
    klassen,
    gesamtFaellig,
    gesamtZurueckgehalten,
    gesamtGesperrt,
    gesamtOffen,
    freitexteGruendeFrist,
    verknuepfteDatenGeschuetzt: true,
    hinweise,
  };
}

/**
 * Rein lesende Zähl- und Vorschaufunktion für alle 10 Branchen-,
 * Qualifikations- und Lohnklassen (S-9 Block 4, vereinheitlicht mit FN-32).
 *
 * Schutzregeln:
 * - Gültige Qualifikationen und aktive schriftliche Beauftragungen werden nie gezählt.
 * - Schulungs-/Unterweisungsnachweise und Beauftragungen bleiben strikt getrennt.
 * - Ein Tarif- oder Branchenwechsel löscht nichts.
 * - Lohnunterlagen werden nach ihrer tatsächlichen Rechtsklasse getrennt
 *   (`LOHN_AUFBEWAHRUNGSKLASSEN`); bei unklarer Grundlage wird nur die
 *   betroffene Klasse zurückgehalten.
 * - Korrekturabrechnungen folgen stets ihrer verknüpften Lohnklasse.
 *
 * @param {any} m
 * @param {string} heuteIso
 * @param {{ module?: readonly any[], regeln?: Record<string, any>, loeschsperren?: any[], fristen?: any, modus?: string }} [opts]
 */
export function branchenUndQualiFaellig(m, heuteIso, opts = {}) {
  const modus = modusNormal(opts && opts.modus);
  const heute = kalenderTagAus(heuteIso);
  if (!istObjekt(m) || !heute) {
    return {
      ok: false,
      nurVorschau: true,
      modus,
      stichtagHeute: heute,
      wechselLoeschtNichts: true,
      fehler: [!istObjekt(m) ? "Mandant muss ein Objekt sein." : `Ungültiges Datum: ${String(heuteIso)}`],
      klassen: {},
      lohnNachRechtsklasse: {},
      gesamtFaellig: 0,
      gesamtZurueckgehalten: 0,
      gesamtGesperrt: 0,
      gesamtGeschuetzt: 0,
      hinweise: [],
    };
  }
  const eff = effektiverMandantFuerFristen(m, opts && opts.fristen);
  if (!eff.ok) {
    return {
      ok: false,
      nurVorschau: true,
      modus,
      stichtagHeute: heute,
      wechselLoeschtNichts: true,
      fehler: eff.fehler,
      klassen: {},
      lohnNachRechtsklasse: {},
      gesamtFaellig: 0,
      gesamtZurueckgehalten: 0,
      gesamtGesperrt: 0,
      gesamtGeschuetzt: 0,
      hinweise: [],
    };
  }

  const f = erweiterteFristen(eff.mandant);
  const module = Array.isArray(opts && opts.module) ? opts.module : BRANCHENMODULE;
  const regeln = istObjekt(opts && opts.regeln) ? opts.regeln : {};
  const sperren = kombinierteSperren(m, opts && opts.loeschsperren);
  const mandantId = m.id !== undefined ? String(m.id) : null;
  const listeVon = (feld) => (Array.isArray(m[feld]) ? m[feld] : []);
  const hatSperre = (aliase, e = null) => sperrenFuer(sperren, aliase, heute, {
    mandantId,
    personId: e && e.personId !== undefined ? e.personId : null,
    vorgangId: e && e.id !== undefined ? e.id : null,
  }).length > 0;

  /* 1. Branchenmodul-Daten (ohne BewachV-Module, die getrennt unter 6/7 laufen). */
  const normalModule = module.filter((x) => x && x.bewachvFrist !== true);
  const mdRegelBasis = regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG;
  const mdRegel = { ...mdRegelBasis, monate: Math.max(f.moduldatenMonate, PLANDATEN_MINDEST) };
  const mdRoh = moduldatenFaellig(eff.mandant, heute, normalModule, mdRegel);
  const mdGeprueft = regelGeprueft(mdRegelBasis, { heute });
  const mdFelder = normalModule.flatMap((x) => (Array.isArray(x.personenfelder) ? x.personenfelder : []));
  const mdSperre = hatSperre(["moduldaten", "moduldatenMonate", ...mdFelder]);
  const mdFaellig = mdSperre ? 0 : mdRoh.anzahl;
  const mdZurueck = mdSperre ? 0 : mdRoh.zurueckgehalten;
  const mdGesperrt = mdSperre ? mdRoh.anzahl + mdRoh.zurueckgehalten : 0;

  /* 2. Modulprotokoll / Bereichsprotokoll (FN-32). */
  const mpRegelBasis = regeln.modulprotokoll || MODULPROTOKOLL_FRIST;
  const mpRegel = { ...mpRegelBasis, monate: f.modulprotokollMonate };
  const mpRoh = modulprotokollFaellig(eff.mandant, heute, { regel: mpRegel, zweck: "loeschlauf" });
  const mpGeprueft = regelGeprueft(mpRegelBasis, { heute });
  const mpSperre = hatSperre(["modulprotokoll", "modulprotokollMonate", "bereichsprotokoll"]);
  const mpFaellig = mpSperre ? 0 : mpRoh.faellig;
  const mpZurueck = mpSperre ? 0 : mpRoh.zurueckgehalten;
  const mpGesperrt = mpSperre ? mpRoh.faellig + mpRoh.zurueckgehalten : 0;

  const zaehleSammlung = ({ klasse, frist, stichtag, aliase, eintraege, regelBestaetigt, pruef }) => {
    let faellig = 0;
    let zurueckgehalten = 0;
    let gesperrtDurchSperre = 0;
    let geschuetzt = 0;
    let gesamt = 0;
    for (const e of eintraege) {
      if (!istObjekt(e)) continue;
      gesamt++;
      const status = pruef(e);
      if (status === "geschuetzt") { geschuetzt++; continue; }
      if (status !== "alt") continue;
      if (hatSperre(aliase, e)) gesperrtDurchSperre++;
      else if (!regelBestaetigt) zurueckgehalten++;
      else faellig++;
    }
    return {
      klasse,
      frist,
      einheit: "monate",
      stichtag,
      gesamt,
      faellig,
      zurueckgehalten,
      gesperrtDurchSperre,
      geschuetzt,
      kandidatenGesamt: faellig + zurueckgehalten,
      regelBestaetigt,
      loeschbar: modus === "an" && regelBestaetigt && faellig > 0,
    };
  };

  /* 3. Abgelaufene Qualifikationsnachweise (gültige Qualifikationen NIE fällig). */
  const stQuali = minusMonate(heute, f.qualifikationenAbgelaufenMonate);
  const qualiEintraege = [
    ...listeVon("qualifikationsnachweise"),
    ...listeVon("personen").flatMap((p) => (istObjekt(p)
      ? [
          ...(Array.isArray(p.qualifikationsnachweise) ? p.qualifikationsnachweise.map((x) => (istObjekt(x) ? { ...x, personId: x.personId ?? p.id } : x)) : []),
          ...(Array.isArray(p.nachweise) ? p.nachweise.map((x) => (istObjekt(x) ? { ...x, personId: x.personId ?? p.id } : x)) : []),
        ]
      : [])),
  ];
  const qualiRegelOk = Boolean(regeln.qualifikationenAbgelaufen && regelGeprueft(regeln.qualifikationenAbgelaufen, { heute }));
  const qualifikationenAbgelaufen = zaehleSammlung({
    klasse: "qualifikationenAbgelaufen",
    frist: f.qualifikationenAbgelaufenMonate,
    stichtag: stQuali,
    aliase: ["qualifikationenAbgelaufen", "qualifikationenAbgelaufenMonate", "qualifikationsnachweise", "qualifikationen"],
    eintraege: qualiEintraege,
    regelBestaetigt: qualiRegelOk,
    pruef: (e) => {
      const ablauf = ersterGueltigerTag(e, ["ablauf", "gueltigBis"]);
      if (!ablauf || ablauf >= heute) return "geschuetzt";
      return ablauf < stQuali ? "alt" : "inFrist";
    },
  });

  /* 4. Unterweisungen (strikt getrennt von Schulungsnachweisen und schriftlichen Beauftragungen). */
  const stUnterw = minusMonate(heute, f.unterweisungenMonate);
  const unterwEintraege = [
    ...listeVon("unterweisungen"),
    ...listeVon("personen").flatMap((p) => (istObjekt(p) && Array.isArray(p.unterweisungen)
      ? p.unterweisungen.map((x) => (istObjekt(x) ? { ...x, personId: x.personId ?? p.id } : x))
      : [])),
  ];
  const unterwRegelOk = Boolean(regeln.unterweisungen && regelGeprueft(regeln.unterweisungen, { heute }));
  const unterweisungen = {
    ...zaehleSammlung({
      klasse: "unterweisungen",
      frist: f.unterweisungenMonate,
      stichtag: stUnterw,
      aliase: ["unterweisungen", "unterweisungenMonate"],
      eintraege: unterwEintraege,
      regelBestaetigt: unterwRegelOk,
      pruef: (e) => {
        const gueltigBis = ersterGueltigerTag(e, ["gueltigBis", "ablauf"]);
        if (e.status === "aktiv" || e.status === "offen" || (gueltigBis && gueltigBis >= heute)) return "geschuetzt";
        const tag = gueltigBis || ersterGueltigerTag(e, ["abgeloestAm", "datum", "durchgefuehrtAm"]);
        return tag && tag < stUnterw ? "alt" : "inFrist";
      },
    }),
    getrenntVonBeauftragung: true,
  };

  /* 5. Schriftliche Beauftragungen (strikt getrennt von wiederkehrenden Unterweisungen). */
  const stBeauf = minusMonate(heute, f.beauftragungenMonate);
  const beaufEintraege = [
    ...listeVon("beauftragungen"),
    ...listeVon("personen").flatMap((p) => (istObjekt(p) && Array.isArray(p.beauftragungen)
      ? p.beauftragungen.map((x) => (istObjekt(x) ? { ...x, personId: x.personId ?? p.id } : x))
      : [])),
  ];
  const beaufRegelOk = Boolean(regeln.beauftragungen && regelGeprueft(regeln.beauftragungen, { heute }));
  const beauftragungen = {
    ...zaehleSammlung({
      klasse: "beauftragungen",
      frist: f.beauftragungenMonate,
      stichtag: stBeauf,
      aliase: ["beauftragungen", "beauftragungenMonate"],
      eintraege: beaufEintraege,
      regelBestaetigt: beaufRegelOk,
      pruef: (e) => {
        const ende = ersterGueltigerTag(e, ["widerrufenAm", "beendetAm", "ende", "gueltigBis"]);
        if (!ende || ende >= heute || e.status === "aktiv") return "geschuetzt";
        return ende < stBeauf ? "alt" : "inFrist";
      },
    }),
    getrenntVonUnterweisung: true,
  };

  /* 6. Wachbuch (§ 21 BewachV Sonderregeln). */
  const stWach = minusMonate(heute, Math.max(f.wachbuchMonate, PLANDATEN_MINDEST));
  const wachRegel = regeln.wachbuch || regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG;
  const wachOk = regelGeprueft(wachRegel, { heute })
    && BEWACHV_FRISTTYPEN_BERECHENBAR.includes(bewachvFristtypVon(wachRegel, "wachbuch"));
  const sammlungAusFeld = (wert) => {
    if (Array.isArray(wert)) return wert.filter(istObjekt).map((e) => ({ e, tag: ersterGueltigerTag(e, ["datum", "zeit"]) }));
    if (istObjekt(wert)) {
      return Object.entries(wert).map(([k, v]) => ({
        e: istObjekt(v) ? v : { id: k },
        tag: (istObjekt(v) ? ersterGueltigerTag(v, ["datum", "zeit"]) : null) || tagVon(k),
      }));
    }
    return [];
  };
  const wachListe = sammlungAusFeld(m.wachbuch);
  let wachFaellig = 0; let wachZurueck = 0; let wachGesperrt = 0;
  for (const { e, tag } of wachListe) {
    if (!tag || tag >= stWach) continue;
    if (hatSperre(["wachbuch", "wachbuchMonate"], e)) wachGesperrt++;
    else if (!wachOk) wachZurueck++;
    else wachFaellig++;
  }

  /* 7. Objektberichte und sonstige BewachV-Felder (§ 21 BewachV Sonderregeln). */
  const stObj = minusMonate(heute, Math.max(f.objektberichteMonate, PLANDATEN_MINDEST));
  const objRegel = regeln.objektberichte || regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG;
  const sonstigeBewachvFelder = [...new Set(
    module.filter((x) => x && x.bewachvFrist === true)
      .flatMap((x) => (Array.isArray(x.personenfelder) ? x.personenfelder : []))
      .filter((feld) => feld !== "wachbuch"),
  )];
  const objFelder = [...new Set(["objektberichte", "objektbericht", ...sonstigeBewachvFelder])];
  const objOk = regelGeprueft(objRegel, { heute })
    && objFelder.every((feld) => BEWACHV_FRISTTYPEN_BERECHENBAR.includes(bewachvFristtypVon(objRegel, feld)));
  const objListe = objFelder.flatMap((feld) => sammlungAusFeld(m[feld]));
  let objFaellig = 0; let objZurueck = 0; let objGesperrt = 0;
  for (const { e, tag } of objListe) {
    if (!tag || tag >= stObj) continue;
    if (hatSperre(["objektberichte", "objektberichteMonate", ...objFelder], e)) objGesperrt++;
    else if (!objOk) objZurueck++;
    else objFaellig++;
  }

  /* 8. Tarifversionen (Tarif-/Branchenwechsel löscht NIE). */
  const stTarif = minusMonate(heute, Math.max(f.tarifversionenMonate, PLANDATEN_MINDEST));
  const tarifRegelOk = Boolean(regeln.tarifversionen && regelGeprueft(regeln.tarifversionen, { heute }));
  const tarifversionen = {
    ...zaehleSammlung({
      klasse: "tarifversionen",
      frist: Math.max(f.tarifversionenMonate, PLANDATEN_MINDEST),
      stichtag: stTarif,
      aliase: ["tarifversionen", "tarifversionenMonate", "tarifVerlauf"],
      eintraege: [...listeVon("tarifVerlauf"), ...listeVon("tarifversionen")],
      regelBestaetigt: tarifRegelOk,
      pruef: (e) => {
        const ende = ersterGueltigerTag(e, ["gueltigBis", "abgeloestAm", "ende"]);
        if (!ende || ende >= heute || e.aktiv === true) return "geschuetzt";
        return ende < stTarif ? "alt" : "inFrist";
      },
    }),
    wechselLoeschtNichts: true,
  };

  /* 9. Lohnunterlagen (strikt getrennt nach LOHN_AUFBEWAHRUNGSKLASSEN; unklare Basis hält nur diese Klasse zurück). */
  const lohnRegel = regeln.lohnunterlagen || LOHNUNTERLAGEN_AUFBEWAHRUNG;
  const lohnBasisGeprueft = regelGeprueft(lohnRegel, { heute }) && typeof f.lohnunterlagenMonate === "number";
  /** @type {Record<string, { klasse: string, mindestMonate: number | null, faellig: number, zurueckgehalten: number, gesperrtDurchSperre: number }>} */
  const lohnNachRechtsklasse = {
    unklar: { klasse: "unklar", mindestMonate: null, faellig: 0, zurueckgehalten: 0, gesperrtDurchSperre: 0 },
  };
  for (const [rkId, rkDef] of Object.entries(LOHN_AUFBEWAHRUNGSKLASSEN)) {
    lohnNachRechtsklasse[rkId] = {
      klasse: rkId,
      mindestMonate: rkDef.mindestMonate,
      faellig: 0,
      zurueckgehalten: 0,
      gesperrtDurchSperre: 0,
    };
  }
  const bewerteLohnEintrag = (rkRoh, tag, refObj, zielBucket) => {
    const rk = typeof rkRoh === "string" && Object.prototype.hasOwnProperty.call(LOHN_AUFBEWAHRUNGSKLASSEN, rkRoh)
      ? rkRoh
      : "unklar";
    const bucket = lohnNachRechtsklasse[rk];
    if (hatSperre(["lohnunterlagen", "lohnunterlagenMonate", rk, "monatsabschluss"], refObj)) {
      bucket.gesperrtDurchSperre++;
      zielBucket.gesperrtDurchSperre++;
      return;
    }
    if (rk === "unklar" || !lohnBasisGeprueft) {
      if (tag && tag < minusMonate(heute, PLANDATEN_MINDEST)) {
        bucket.zurueckgehalten++;
        zielBucket.zurueckgehalten++;
      }
      return;
    }
    const minMon = Math.max(f.lohnunterlagenMonate, LOHN_AUFBEWAHRUNGSKLASSEN[rk].mindestMonate, PLANDATEN_MINDEST);
    if (tag && tag < minusMonate(heute, minMon)) {
      bucket.faellig++;
      zielBucket.faellig++;
    }
  };

  const lohnStat = { faellig: 0, zurueckgehalten: 0, gesperrtDurchSperre: 0 };
  const lohnMonSet = lohnMonate(m);
  if (istObjekt(m.monatsabschluss)) {
    for (const [mon, e] of Object.entries(m.monatsabschluss)) {
      if (!istObjekt(e) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mon)) continue;
      const monEnd = monatsEnde(mon);
      if (Array.isArray(e.revisionen)) {
        for (const rev of e.revisionen) {
          if (!istObjekt(rev) || !Array.isArray(rev.zeilen)) continue;
          const rk = rev.rechtsklasse || e.rechtsklasse || null;
          bewerteLohnEintrag(rk, monEnd, rev, lohnStat);
        }
      }
    }
  }
  if (istObjekt(m.istEingefroren)) {
    for (const [k, v] of Object.entries(m.istEingefroren)) {
      const mon = String(String(k).split("|")[1] || "").slice(0, 7);
      if (!lohnMonSet.has(mon)) continue;
      const tag = tagVon(k);
      const rk = istObjekt(v) ? (v.rechtsklasse || null) : null;
      bewerteLohnEintrag(rk, tag, istObjekt(v) ? v : null, lohnStat);
    }
  }

  /* 10. Korrekturabrechnungen (folgen stets der verknüpften Lohnaufbewahrungsklasse). */
  const korrStat = { faellig: 0, zurueckgehalten: 0, gesperrtDurchSperre: 0 };
  const korrKandidaten = [
    ...listeVon("korrekturen"),
    ...listeVon("korrekturabrechnungen"),
  ];
  for (const e of korrKandidaten) {
    if (!istObjekt(e)) continue;
    const tag = ersterGueltigerTag(e, ["datum", "monatEnde", "zeit"]) || (e.monat ? monatsEnde(e.monat) : null);
    bewerteLohnEintrag(e.rechtsklasse || null, tag, e, korrStat);
  }
  if (istObjekt(m.monatsabschluss)) {
    for (const [mon, e] of Object.entries(m.monatsabschluss)) {
      if (!istObjekt(e) || !istObjekt(e.korrektur) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mon)) continue;
      const rk = e.korrektur.rechtsklasse || e.rechtsklasse || null;
      bewerteLohnEintrag(rk, monatsEnde(mon), e.korrektur, korrStat);
    }
  }

  const mdEffMonate = Math.max(f.moduldatenMonate, PLANDATEN_MINDEST, fristen(eff.mandant).plandatenMonate);
  const klassen = {
    moduldaten: {
      klasse: "moduldaten",
      frist: mdEffMonate,
      einheit: "monate",
      stichtag: minusMonate(heute, mdEffMonate),
      faellig: mdFaellig,
      zurueckgehalten: mdZurueck,
      gesperrtDurchSperre: mdGesperrt,
      geschuetzt: 0,
      kandidatenGesamt: mdFaellig + mdZurueck,
      regelBestaetigt: mdGeprueft,
      loeschbar: modus === "an" && mdGeprueft && mdFaellig > 0,
    },
    modulprotokoll: {
      klasse: "modulprotokoll",
      frist: f.modulprotokollMonate,
      einheit: "monate",
      stichtag: minusMonate(heute, f.modulprotokollMonate),
      faellig: mpFaellig,
      zurueckgehalten: mpZurueck,
      gesperrtDurchSperre: mpGesperrt,
      geschuetzt: 0,
      bereichsprotokoll: mpRoh.bereichsprotokoll,
      kandidatenGesamt: mpFaellig + mpZurueck,
      regelBestaetigt: mpGeprueft,
      loeschbar: modus === "an" && mpGeprueft && mpFaellig > 0,
    },
    qualifikationenAbgelaufen,
    unterweisungen,
    beauftragungen,
    wachbuch: {
      klasse: "wachbuch",
      frist: Math.max(f.wachbuchMonate, PLANDATEN_MINDEST),
      einheit: "monate",
      stichtag: stWach,
      gesamt: wachListe.length,
      faellig: wachFaellig,
      zurueckgehalten: wachZurueck,
      gesperrtDurchSperre: wachGesperrt,
      geschuetzt: 0,
      kandidatenGesamt: wachFaellig + wachZurueck,
      bewachvSonderregel: true,
      regelBestaetigt: wachOk,
      loeschbar: modus === "an" && wachOk && wachFaellig > 0,
    },
    objektberichte: {
      klasse: "objektberichte",
      frist: Math.max(f.objektberichteMonate, PLANDATEN_MINDEST),
      einheit: "monate",
      stichtag: stObj,
      gesamt: objListe.length,
      faellig: objFaellig,
      zurueckgehalten: objZurueck,
      gesperrtDurchSperre: objGesperrt,
      geschuetzt: 0,
      kandidatenGesamt: objFaellig + objZurueck,
      bewachvSonderregel: true,
      regelBestaetigt: objOk,
      loeschbar: modus === "an" && objOk && objFaellig > 0,
    },
    tarifversionen,
    lohnunterlagen: {
      klasse: "lohnunterlagen",
      frist: f.lohnunterlagenMonate,
      einheit: "monate",
      stichtag: lohnBasisGeprueft ? minusMonate(heute, Math.max(f.lohnunterlagenMonate, PLANDATEN_MINDEST)) : null,
      faellig: lohnStat.faellig,
      zurueckgehalten: lohnStat.zurueckgehalten,
      gesperrtDurchSperre: lohnStat.gesperrtDurchSperre,
      geschuetzt: 0,
      kandidatenGesamt: lohnStat.faellig + lohnStat.zurueckgehalten,
      regelBestaetigt: lohnBasisGeprueft,
      loeschbar: modus === "an" && lohnBasisGeprueft && lohnStat.faellig > 0,
    },
    korrekturabrechnungen: {
      klasse: "korrekturabrechnungen",
      frist: f.lohnunterlagenMonate,
      einheit: "monate",
      stichtag: lohnBasisGeprueft ? minusMonate(heute, Math.max(f.lohnunterlagenMonate, PLANDATEN_MINDEST)) : null,
      folgtLohnklasse: true,
      faellig: korrStat.faellig,
      zurueckgehalten: korrStat.zurueckgehalten,
      gesperrtDurchSperre: korrStat.gesperrtDurchSperre,
      geschuetzt: 0,
      kandidatenGesamt: korrStat.faellig + korrStat.zurueckgehalten,
      regelBestaetigt: lohnBasisGeprueft,
      loeschbar: modus === "an" && lohnBasisGeprueft && korrStat.faellig > 0,
    },
  };

  const werte = Object.values(klassen);
  const gesamtFaellig = werte.reduce((s, x) => s + x.faellig, 0);
  const gesamtZurueckgehalten = werte.reduce((s, x) => s + x.zurueckgehalten, 0);
  const gesamtGesperrt = werte.reduce((s, x) => s + x.gesperrtDurchSperre, 0);
  const gesamtGeschuetzt = werte.reduce((s, x) => s + x.geschuetzt, 0);

  const hinweise = [];
  if (wachZurueck > 0 || objZurueck > 0) hinweise.push(BEWACHV_HINWEIS);
  if (mdZurueck > 0 || mpZurueck > 0) hinweise.push(PRUEFHINWEIS);
  if (lohnNachRechtsklasse.unklar.zurueckgehalten > 0) {
    hinweise.push("Lohnunterlagen ohne eindeutige Rechtsklasse werden isoliert zurückgehalten (nur die betroffene Klasse).");
  }
  if (!lohnBasisGeprueft && (lohnStat.zurueckgehalten > 0 || korrStat.zurueckgehalten > 0)) {
    hinweise.push(LOHN_HINWEIS);
  }
  if (gesamtGesperrt > 0) {
    hinweise.push("Aktive Löschsperren blockieren betroffene Branchen-, Qualifikations- oder Lohnunterlagen.");
  }

  return {
    ok: true,
    nurVorschau: true,
    modus,
    stichtagHeute: heute,
    wechselLoeschtNichts: true,
    klassen,
    lohnNachRechtsklasse,
    gesamtFaellig,
    gesamtZurueckgehalten,
    gesamtGesperrt,
    gesamtGeschuetzt,
    hinweise,
  };
}
