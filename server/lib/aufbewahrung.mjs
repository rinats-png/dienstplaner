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

/**
 * Ist m.aufbewahrung wohlgeformt? Ohne Angabe, null oder 0 heißt „Vorgabe".
 * Sonst eine ganze Zahl in FRIST_GRENZEN — keine Brüche, nichts Negatives,
 * kein Infinity. zuletztGeraeumt: fehlt oder JJJJ-MM-TT.
 * @returns {string|null} der Grund, oder null
 */
export function aufbewahrungFehler(a) {
  if (a === undefined || a === null) return null;
  if (typeof a !== "object" || Array.isArray(a)) return "Aufbewahrung: kein Objekt.";
  /* modulprotokollMonate (Frist des Modulprotokolls je Betrieb) gibt es nicht mehr (zweiter Opus-Review M1):
     ein gespeicherter Altwert wirkt nicht und fällt beim nächsten Löschlauf weg. */
  for (const f of FRIST_FELDER) {
    const w = a[f];
    if (w === undefined || w === null || w === 0 || w === "") continue;
    const n = typeof w === "number" || (typeof w === "string" && /^\d+$/.test(w)) ? Number(w) : NaN;
    if (!Number.isInteger(n) || n < FRIST_GRENZEN.min || n > FRIST_GRENZEN.max)
      return `Aufbewahrung: ${f} muss eine ganze Zahl von ${FRIST_GRENZEN.min} bis ${FRIST_GRENZEN.max} Monaten sein.`;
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
  const f = fristen(m);
  if ((k === "lohnunterlagenMonate" || k === "planhistorieMonate") && (v === null || v === undefined || v === "")) {
    /** @type {Record<string, any>} */
    const rest = { ...f };
    delete rest[String(k)];
    return { ...m, aufbewahrung: rest };
  }
  return { ...m, aufbewahrung: { ...f, [k]: fristWert(v) } };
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
  const st = gesperrteStichtage(stichtage(m, heuteIso), gesperrt);
  const personen = personenBis(m, st.stamm);
  const md = moduldatenFaellig(m, heuteIso, module, regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG);
  /* Löschlauf = kontrolliertes Löschverfahren: auch fristfällige Zuordnungen des Bereichsprotokolls (E-2-Klarstellung 2026-12-03). */
  const mp = modulprotokollFaellig(m, heuteIso, { regel: regeln.modulprotokoll || MODULPROTOKOLL_FRIST, zweck: "loeschlauf" });
  const modulprotokoll = mp.faellig;
  /* Lohnunterlagen (W9-Lohn 1): Freeze exportierter Monate und abgelegte Lohnzeilen nur mit eigenem Stichtag — nie früher
     als die Plandaten. Ohne geprüfte Regel und Frist des Betriebs: null, es bleibt alles. */
  const lohn = lohnSchutz(m, heuteIso, st.plan, regeln.lohnunterlagen || LOHNUNTERLAGEN_AUFBEWAHRUNG);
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
  const planerRueckgaengig = gesperrt.has("planerRueckgaengig") ? 0 : rueckgaengigFaellig(m, heuteIso).faellig;
  /* W198 (F31 b): Nachtragsprotokoll — Frist der Plandaten nach dem Tag der Zelle; Gründe ausgeschiedener (auch jetzt fälliger)
     Personen gehen. Nur, wenn der Betrieb das Feld trägt (sonst bytegleich: kein Zähler). */
  const nachtraege = Array.isArray(m[NACHTRAG_FELD])
    ? nachtraegeKuerzen(m[NACHTRAG_FELD], { stichtag: st.plan, anonym: new Set([...anonymeKennungen(m.personen), ...personen.map((p) => String(p.id))]) })
    : null;
  const planNachtraege = nachtraege ? nachtraege.entfernt + nachtraege.geleert : 0;
  /* W200 (A-8): Übergaben und Dienstbuch — gezählt nach dem (gesperrten) Stichtag der Plandaten; gelöscht nur mit geprüfter
     Regel, sonst zurückgehalten. Ohne fällige Einträge keine Angabe (Bericht bytegleich). */
  const ueFaellig = Object.values(uebergabenFaellig(m, st.plan)).reduce((a, l) => a + l.length, 0);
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
  /* F23 (d), W179: Mit `sperrVermerk` (nur mit CENTRIC_LOESCHWEG_KONTROLLIERT, vom Aufrufer gesetzt) steht die Sperrmenge
     dieses Laufs als Codes in `aufbewahrung.zuletztGesperrt` — das Löschbuch übernimmt sie (loeschbuch.mjs, `ohne`), damit
     das Nachspielen nach einer Wiederherstellung nicht mehr löscht als dieser Lauf. Ohne: unverändert. */
  const vermerk = sperrVermerk === true ? [...(vermerkAus || gesperrt)].filter((c) => SPERR_CODES.includes(c)).sort() : [];
  const aufb = () => ({ ...fristen(m), zuletztGeraeumt: heuteIso, ...(vermerk.length ? { zuletztGesperrt: vermerk } : {}) });
  /* regeln.lohnunterlagen: nur für Prüfungen; die Server-Wege übergeben keine (Rechtsprüfung offen). */
  const plan = vorschau(m, heuteIso, { module, regeln, gesperrt });
  /* S-8: Rückgängig-Daten nur, wenn ihre Regel bestätigt ist (loeschregeln.mjs). */
  const rueck = (/** @type {any} */ x) => (gesperrt.has("planerRueckgaengig") ? x : rueckgaengigRaeumen(x, heuteIso));
  /* Eine Frist des Modulprotokolls je Betrieb (modulprotokollMonate) gibt es nicht mehr (M1): Sie fällt hier weg. */
  /* Urlaubskonten (urlaubsfristen.mjs): Konto anonymisierter Personen entfällt, Freitexte mit der Frist der Gründe. */
  const urlaub = (/** @type {any} */ x) => urlaubskontenBereinigen(x, { grundStichtag: plan.stichtage && plan.stichtage.grund, heute: heuteIso });
  /* Anheften (WP-I7 Teil 6, Review #602 B-1/C1): Die Karte „Person|Tag“ geht mit der Plandatenfrist wie die Einteilung selbst (nur nach
     Datum; Anonymisierung lässt den Schlüssel pseudonym, wie in abweichungen). Eine unlesbare Karte bleibt liegen (nie still löschen). */
  const angeheftetRaeumen = (/** @type {any} */ x, /** @type {string} */ stPlan) => {
    if (!istObjekt(x.angeheftet)) return x;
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
  const lohn = lohnSchutz(m, heuteIso, st.plan, regeln.lohnunterlagen || LOHNUNTERLAGEN_AUFBEWAHRUNG);
  const faellig = new Set(plan.personen.map((p) => p.id));
  /* Moduldaten (Personenfelder der Branchenmodule): fällige Schlüssel entfernen (nur geprüfte Regel, nur nach Datum). */
  const md = moduldatenFaellig(m, heuteIso, module, regeln.moduldaten || MODULDATEN_AUFBEWAHRUNG);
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
