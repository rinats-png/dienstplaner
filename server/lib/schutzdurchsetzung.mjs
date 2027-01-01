/* ==========================================================================
   FACHPRÜFUNG AUF DEM SERVER DURCHSETZEN (WP-11 B2/F2, Nachprüfung WP-11, WP-22)

   Der Server prüft jede Übermittlung, die Einteilungen ändern kann, mit
   derselben Prüfung wie die Oberfläche (einteilungsBefunde,
   server/lib/fachpruefung.mjs; darin die eine Schutzprüfung schutzEinsatz)
   — auf den gespeicherten Rohdaten. Für die Schichtverantwortung, die nur
   Einsatzregeln sieht, ist das gleichwertig (schutzmerkmale-sicht).

   0. Vorab (Nachprüfung WP-11, N1): Eine Dienstart, die noch verwendet wird
      (Schichtfolge oder Einteilung ab heute), lässt sich nicht löschen — für
      alle Personen gleich, die Meldung nennt Person und Tag, kein Merkmal.
   Zwei Wege führen zu einer Einteilung, beide werden geprüft:
   1. Ausdrücklich: eine neue oder geänderte Einteilung in `abweichungen`.
      Die Dienstart kommt aus dem NEUEN Stand; eine unbekannte sperrt
      (fail-closed); „-" heißt frei. Auch eine GELÖSCHTE Abweichung ab heute
      (B-H5): Am Tag gilt wieder der Dienst aus der Schichtfolge — der wird
      geprüft wie ein gesetzter. Ebenso Tage ab heute (im Horizont), die eine
      gelöschte, verkürzte oder aufgehobene Abwesenheit wieder dienstpflichtig
      macht (höchstens ABWESENHEIT_TAGE_MAX je Übermittlung). Vergangene Tage
      (Löschlauf, Aufbewahrung) nicht.
   2. Mittelbar: Ändert die Übermittlung Dienstarten, Schichtfolge (zyklus,
      anker), Einheiten (Versatz) oder Personen (Zugehörigkeit, Springer,
      Schichtdienst, Teilzeit, Eintritt, Austritt, Status) — mit Planwirkung
      (IMP-6, Vorgabe aus) auch Schichtmodelle und Zuordnungen —, rechnet der Server
      für jede Person die nächsten SCHUTZ_HORIZONT_TAGE Tage vorher und
      nachher nach — nur dort, wo sich für die Einteilung etwas geändert haben
      kann (Dienst, Dienstart, Nachbartage, Woche, Person, Betriebsvorgaben).

   Gezählt werden nur NEUE Befunde: Was es an derselben Einteilung (Person,
   Tag) vorher schon gab, blockiert nicht (Altbestand). Dazu die
   Mindestbesetzung: Fällt ein Dienst an einem Tag durch diese Übermittlung
   unter die Vorgabe (und unter den bisherigen Stand), ist das ein Befund an
   der Einteilung, die wegfiel.

   Die Stufe und ob ein Befund sperrt, steht im Befundkatalog
   (BEFUND_KATALOG). Ein neuer sperrender Befund weist ab (403). Ein neuer
   warnender verlangt eine Bestätigung im selben Speichervorgang — einen neuen
   Eintrag im Bestätigungsprotokoll zu Person und Tag, der die Regel nennt;
   fehlt er, antwortet der Server 409 mit der Befundliste (neutrale Texte
   aus dem Katalog, nie Merkmal oder Gesetz eines Schutzes).

   Laufzeit (N1, WP-22): Planrechnung je Betrieb mit Verzeichnissen (Abweichungen
   und Abwesenheiten je Person, Schichtfolge je Einheit und Tag), Datumsrechnung
   ohne Zeitzone. rechte.mjs gibt die Laufzeit jeder Nachrechnung ohne
   Personenbezug aus; Messwerte in docs/acc45/wp22-nachweis.md.

   Grenzen (dokumentiert in RECHTEMATRIX ²¹, SICHERHEIT.md und
   docs/REGELWERK-REGISTRY.md, Anhang H; Nachweis docs/acc45/wp22-nachweis.md):
   - Posten (aus einem Gruppendienst besetzt) rechnet nur die Oberfläche;
     die Mindestbesetzung ohne Feiertagsanhebung.
   - Höchstarbeitszeit nur je Dienst (über zehn Stunden), nicht der
     Durchschnitt über sechs Monate.
   - Mittelbar nur im Horizont; spätere Tage prüft die Planprüfung. Das gilt
     auch für Tage, die eine aufgehobene Abwesenheit wieder dienstpflichtig
     macht (B-H5 Stufe 2).
   - /api/wiederherstellen (nur Leitung) PRÜFT mit derselben Rechnung, sperrt
     aber nicht (P2-21, Empfehlung B der Entscheidungsliste: warnen und
     protokollieren): wiederherstellungsPruefung liefert einen Bericht (Anzahl
     neuer Befunde je Regel, ohne Person, Tag oder Merkmal) für Antwort,
     Betriebsprotokoll und Serverprotokoll. Kann die Prüfung nicht zu Ende
     rechnen (Zeitbudget, Fehler), wird nichts zurückgespielt (fail-closed,
     503). Sperren wie beim Speichern (Option C) ist Betreiberentscheidung.
   - B-H5: Tage vor heute bleiben ausgenommen. Wer die Abweichung von
     GESTERN löscht, ändert damit auch die Ruhezeit zum Dienst von heute —
     das prüft der Server nicht.
   - B-H5: Verletzt schon der Dienst aus der Schichtfolge eine Regel
     (Altbefund der Schichtfolge), geht „zurück zur Schichtfolge“ nicht
     (403). Ausweg: den Tag ausdrücklich auf „-“ oder einen anderen Dienst
     setzen.
   - Mengensperre ABWESENHEIT_TAGE_MAX (2 000 Tage), auch ohne Befund.

   Rein: keine Ablage.
   ========================================================================== */
import { schutzEinsatz, addDays, tagUTC } from "./schutzpruefung.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";
import { BEFUND_KATALOG, sperrtBefund, befundText, SERVER_REGELN, serverSetztDurch } from "./bestaetigungen.mjs";
import { REGEL_SPERRE_CODE, REGEL_SPERRE_FEHLER } from "./regelwerk.mjs";
import { S34A_REGEL, s34aAktiv, s34aFehlt } from "./s34a.mjs";
import { ABS2_ENTFAELLT_REGEL } from "./ruhezeit-ausnahme.mjs";
import { einteilungsBefunde, imDienst, mindestOhneFeiertag, einheitAm, einheitDienst, teilzeitDienst, qualGueltig,
  landFuerEinheit, planDienst, schichtmodellWirkungAktiv, schichtmodellWirkungAm, schichtmodellPlanfelder,
  imSchichtdienstAm } from "./fachpruefung.mjs";
import { hatVerbindlicheModulregeln } from "./branchenbefunde.mjs";
import { vorgabenBefunde, neuesVorgabenBudget } from "./vorgabenwirkung.mjs";
import { abwArt } from "./engine/plan.mjs";

/** Wie weit der Server mittelbare Änderungen voraus nachrechnet (Tage ab heute). */
export const SCHUTZ_HORIZONT_TAGE = 120;
/** B-H5 Stufe 2: höchstens so viele wieder dienstpflichtige Tage aus aufgehobenen Abwesenheiten je Übermittlung.
    Bewusste Mengensperre (Entscheidung Kategorie B): Sie greift auch ohne Befund — etwa Betriebsferien eines
    großen Betriebs auf einmal aufheben → 403 „in kleineren Schritten“. */
export const ABWESENHEIT_TAGE_MAX = 2000;

/* Was der Server je Einteilung durchsetzt: SERVER_REGELN steht seit ANW-T03-1 in bestaetigungen.mjs (dieselbe Liste;
   das Tagesfenster der Oberfläche liest sie dort, ohne dieses Modul zu laden). */
export { SERVER_REGELN };

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w : []).filter(istObjekt);
const gleich = (a, b) => (a === b && typeof a !== "bigint") || JSON.stringify(a) === JSON.stringify(b);
const frei = (w) => w === "-" || w === "" || w === null || w === undefined;
const hat = (o, f) => !!o && Object.prototype.hasOwnProperty.call(o, f);

/** Der Text eines Befunds in der 409-Antwort: aus dem Katalog; für die
    Schutzprüfung immer derselbe neutrale (keine Fundstelle, kein Merkmal). */
const neutralerText = (regel) => (/^schutz/.test(regel) ? BEFUND_KATALOG.schutz.text : befundText(regel));

/** „Nicht im Bestand" — dieselbe Regel wie imDienst in der Oberfläche. */
export function nichtImBestand(p, d) { return !imDienst(p, d); }

/**
 * Die sperrenden Befunde aus der Schutzprüfung und dem Beschäftigungs-
 * verhältnis — für eine Bestätigung, die das Protokoll prüft (rechte.mjs).
 * @param {any} person
 * @param {any} dienstart
 * @param {string} datum
 * @param {any} [einst] Einstellungen des Betriebs (jugendschutz.mehrschichtig)
 * @returns {{regel: string, text: string}[]}
 */
export function sperrendeBefunde(person, dienstart, datum, einst) {
  const aus = [];
  if (BEFUND_KATALOG.bestand.sperrt && nichtImBestand(person, datum))
    aus.push({ regel: "bestand", text: BEFUND_KATALOG.bestand.text });
  if (BEFUND_KATALOG.schutz.sperrt && schutzEinsatz(person, dienstart, datum, einst).some((b) => b.sperrt))
    aus.push({ regel: "schutz", text: BEFUND_KATALOG.schutz.text });
  return aus;
}

/** Hat die Übermittlung etwas geändert, das Einteilungen mittelbar verschiebt? */
function planStrukturGeaendert(altM, neuM) {
  const it = planStrukturSchritte(altM, neuM);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
/** Dasselbe in Häppchen (Nachtrag WP-22b, Review HOCH 2): je Person eine Gelegenheit zum Nachgeben. */
function* planStrukturSchritte(altM, neuM, zeitUm = () => false, weiter = () => {}) {
  /* IMP-6 Planwirkung (Vorgabe aus): Mit AN bestimmen auch die Modelldefinitionen und die Zuordnungen je Person den Plan
     und lösen die mittelbare Nachrechnung aus; mit AUS sind die Listen leer — wie bisher. */
  const wirkung = schichtmodellPlanfelder();
  for (const f of ["dienstarten", "zyklus", "anker", "einheiten", ...wirkung.betrieb])
    if (hat(neuM, f) && !gleich(altM[f], neuM[f])) return true;
  const alt = new Map(liste(altM.personen).map((p) => [String(p.id), p]));
  for (const p of liste(neuM.personen)) {
    if (zeitUm()) { yield; weiter(); }
    const a = alt.get(String(p.id));
    /* Review U1: Eine neu angelegte Person bekommt ihre Dienste aus der
       Schichtfolge ihrer Einheit — das ist eine Einteilung wie jede andere. */
    if (!a) return true;
    /* Review M2: auch Schutzmerkmale und Einwilligungen — wer sie ändert,
       ändert, ob bestehende Einteilungen zulässig sind. */
    for (const f of ["zugehoerigkeit", "springer", "imSchichtdienst", "schichtdienstAb", "teilzeit", "wochenstunden", "eintritt", "austritt", "status",
      "mutterschutz", "mutterschutzEinwilligungen", "geburtstag", "geburtsdatum", ...wirkung.person])
      if (!gleich(a[f], p[f])) return true;
  }
  return false;
}

/* Tagesnummern ohne Zeitzone, zwischengespeichert (N1). */
const TAGNR = new Map();
const tagNr = (s) => { let n = TAGNR.get(s); if (n === undefined) { n = Math.round(tagUTC(s) / 86400000); if (TAGNR.size > 5000) TAGNR.clear(); TAGNR.set(s, n); } return n; };

/**
 * Planrechnung eines Betriebsstands mit Verzeichnissen: Dienst je Person und
 * Tag (Abweichung, sonst Schichtfolge der Einheit mit Teilzeit; Abwesenheit
 * und außerhalb des Beschäftigungsverhältnisses frei — wie dienstAm in
 * fachpruefung.mjs), Besetzung je Tag. Ein Durchlauf über Abweichungen und
 * Abwesenheiten statt eines Schlüssels je Person und Tag (N1).
 */
function* planrechner(m, personen, zeitUm = () => false, weiter = () => {}) {
  const abw = new Map();                                                     // pid → Map(tag → wert)
  const quelle = istObjekt(m.abweichungen) ? m.abweichungen : {};
  for (const k in quelle) {
    if (zeitUm()) { yield; weiter(); }                                       // Aufbau in Häppchen (B2-Rest)
    const n = k.length - 11;
    if (n <= 0 || k.charCodeAt(n) !== 124) continue;                       // „|"
    const pid = k.slice(0, n);
    let tage = abw.get(pid);
    if (!tage) { tage = new Map(); abw.set(pid, tage); }
    tage.set(k.slice(n + 1), quelle[k]);
  }
  const fehlt = new Map();                                                   // pid → [{von, bis}]
  for (const a of liste(m.abwesenheiten)) {
    const pid = String(a.personId);
    if (!fehlt.has(pid)) fehlt.set(pid, []);
    fehlt.get(pid).push(a);
  }
  const folge = new Map();                                                   // eid → Map(tag → Dienst der Schichtfolge)
  const folgeAm = (eid, d) => {
    let je = folge.get(eid);
    if (!je) { je = new Map(); folge.set(eid, je); }
    let v = je.get(d);
    if (v === undefined) { v = einheitDienst(m, eid, d); je.set(d, v); }
    return v;
  };
  const wirkung = schichtmodellWirkungAktiv();                               // je Planrechner einmal gelesen
  const dienste = new Map();                                                 // pid → Map(tag → id|null)
  /** Der geplante Dienst ohne Blick auf Abwesenheiten (§ 34a: Bestand ist, was schon geplant war). */
  const geplant = (p, d) => {
    if (!imDienst(p, d)) return null;
    const t = abw.get(String(p.id));
    const ab = t ? t.get(d) : undefined;
    if (ab !== undefined) return frei(ab) ? null : ab;
    const eid = einheitAm(p, d);
    /* IMP-6 Planwirkung (Vorgabe aus): je Person das zugeordnete Modell (planDienst); aus wörtlich wie bisher. */
    return (wirkung && schichtmodellWirkungAm(d, m) ? planDienst(m, p, d, eid)   // vor dem Stichtag (P2-27): wie AUS
      : eid && !p.springer && imSchichtdienstAm(p, d) ? teilzeitDienst(m, p, d, folgeAm(eid, d)) : null) || null;
  };
  const am = (p, d) => {
    const pid = String(p.id);
    let je = dienste.get(pid);
    if (!je) { je = new Map(); dienste.set(pid, je); }
    let v = je.get(d);
    if (v !== undefined) return v;
    v = geplant(p, d);
    const ab2 = v ? fehlt.get(pid) : undefined;
    if (ab2 && ab2.some((a) => a.von <= d && a.bis >= d)) v = null;
    je.set(d, v);
    return v;
  };
  const besetzung = new Map();
  const tag = (d) => {
    if (!besetzung.has(d)) {
      const je = new Map();
      for (const p of personen) { const id = am(p, d); if (id) { if (!je.has(String(id))) je.set(String(id), []); je.get(String(id)).push(p); } }
      besetzung.set(d, je);
    }
    return besetzung.get(d);
  };
  const alleinOhnePartner = (p, d, daId) => !(tag(d).get(String(daId)) || [])
    .some((x) => String(x.id) !== String(p.id) && !(x.einschraenkungen && x.einschraenkungen.keinAlleindienst));
  /** Art der vorrangigen Abwesenheit am Tag (oder null) — wie abwesenheitAm in engine/plan.mjs für vorgabenBefunde. */
  const abwesendAm = (p, d) => {
    const l = fehlt.get(String(p.id));
    if (!l) return null;
    let best = null, bestRang = -1;
    for (let i = 0; i < l.length; i += 1) {
      const a = l[i];
      if (a.von <= d && a.bis >= d) {
        const r = abwArt(a.art).rang;
        if (!best || r > bestRang) { best = a; bestRang = r; }
      }
    }
    return best ? best.art : null;
  };
  /** Die Tage mit ausdrücklicher Einteilung einer Person (aufsteigend). */
  const abwTage = (p) => [...((abw.get(String(p.id)) || new Map()).keys())].sort();
  return { am, geplant, tag, alleinOhnePartner, abwTage, abwesendAm };
}

/**
 * Die zuletzt gemessene Laufzeit der Prüfung (Nachprüfung WP-11, N1) —
 * rechte.mjs und daten.mjs protokollieren sie, wenn nachgerechnet wurde.
 * Ohne Personenbezug. `blockMs`: längster Abschnitt ohne Nachgeben (B2).
 * @type {null | { ms: number, mittelbar: boolean, personen: number, geprueft: number, blockMs?: number }}
 */
export let letzteLaufzeit = null;

/** Name einer Person für eine Meldung — ohne jedes Merkmal. */
/** W173 (F27): Code der Absage „Dienstart wird noch verwendet“ und Höchstzahl der genannten Bezüge. */
export const DIENSTART_VERWENDET_CODE = "DIENSTART_VERWENDET";
export const DIENSTART_BEZUEGE_MAX = 20;
const nameVon = (p) => (p ? [p.vorname, p.nachname].filter(Boolean).join(" ") || String(p.id) : "unbekannt");

/** Längster Rechenabschnitt ohne Nachgeben an die Event-Loop (Review B2). */
export const HAEPPCHEN_MS = 1;
/** Höchstens so lange rechnet der Server an einer Übermittlung; danach 503 „bitte erneut". */
export const ZEITBUDGET_MS = 8000;

/* Bremse für Strukturänderungen je Raum (Review B2): Eine Schichtfolge im
   Wechsel hin und her darf den gemeinsamen Prozess nicht dauerhaft
   beschäftigen. Höchstens STRUKTUR_JE_MINUTE je Raum und Minute; im
   Speicher dieses Prozesses (es gibt einen). */
export const STRUKTUR_JE_MINUTE = 10;
const STRUKTUR_ZEITEN = new Map();
/** @returns {{ frei: boolean, wartet: number }} */
export function strukturBremse(schluessel, jetztMs = Date.now()) {
  const l = (STRUKTUR_ZEITEN.get(schluessel) || []).filter((t) => jetztMs - t < 60000);
  if (l.length >= STRUKTUR_JE_MINUTE) {
    STRUKTUR_ZEITEN.set(schluessel, l);
    return { frei: false, wartet: Math.max(1, Math.ceil((60000 - (jetztMs - l[0])) / 1000)) };
  }
  l.push(jetztMs);
  STRUKTUR_ZEITEN.set(schluessel, l);
  if (STRUKTUR_ZEITEN.size > 5000) for (const k of STRUKTUR_ZEITEN.keys()) { STRUKTUR_ZEITEN.delete(k); if (STRUKTUR_ZEITEN.size <= 4000) break; }
  return { frei: true, wartet: 0 };
}

/** Ist das eine Strukturänderung (mittelbare Nachrechnung über den Horizont)? */
export function strukturAenderung(altM, neuM) {
  return !!altM && istObjekt(neuM) && planStrukturGeaendert({ ...altM }, neuM);
}

/**
 * Prüft eine Übermittlung — ausdrücklich und mittelbar (siehe oben).
 * Synchron, für Prüfungen und kleine Bestände; der Server nimmt
 * fachpruefungUebermittlungAsync (gibt der Event-Loop nach).
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter, schon zusammengeführter Betrieb
 * @param {string} [heute] JJJJ-MM-TT
 * @param {{ imBereich?: (personId: any, tag: string) => boolean }} [opt]
 *   imBereich: Schreibumfang der Schichtverantwortung (Review B4)
 * @returns {null | Fachergebnis}
 */
/**
 * Antwortrumpf (403) zu einer Sperre der Fachprüfung: Mit REGEL_SPERRE nennt `fehler` die Regel, sonst (etwa die
 * Bereichsgrenze der Schichtverantwortung) bleibt es eine Berechtigungsfrage wie bisher. Der Grund steht in `text`.
 * W9-B7: mit REGEL_SPERRE auch `ziel` (Person und Tag des betroffenen Eintrags), sonst nie.
 * @param {{sperre: string, code?: string, ziel?: {personId: any, datum: string}, bezuege?: Array<object>, archivierbar?: boolean}} fach
 */
export function sperreAntwort(fach) {
  return fach.code === REGEL_SPERRE_CODE
    ? { fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: fach.sperre, ...(fach.ziel ? { ziel: fach.ziel } : {}) }
    : { fehler: "Keine Schreibberechtigung.", text: fach.sperre,
      /* W173 (F27): Code und Bezüge der Absage „Dienstart wird noch verwendet“. */
      ...(fach.code === DIENSTART_VERWENDET_CODE ? { code: fach.code, bezuege: fach.bezuege, ...(fach.archivierbar === true ? { archivierbar: true } : {}) } : {}) };
}

export function fachpruefungUebermittlung(altM, neuM, heute = heuteBerlin(), opt = {}) {
  const t0 = performance.now();
  const zaehler = { mittelbar: false, personen: 0, geprueft: 0, blockMs: 0 };
  try {
    const ausgabe = { konflikte: [] };
    const it = pruefen(altM, neuM, heute, zaehler, opt, ausgabe);
    let r = it.next();
    while (!r.done) r = it.next();
    return mitKonflikten(r.value, ausgabe);
  } finally {
    letzteLaufzeit = { ms: Math.round((performance.now() - t0) * 10) / 10, ...zaehler };
  }
}

/**
 * Dieselbe Prüfung in Häppchen (Review B2): Nach höchstens HAEPPCHEN_MS gibt
 * sie der Event-Loop nach (setImmediate), damit andere Betriebe nicht warten.
 * Nach ZEITBUDGET_MS bricht sie ab: { zeitbudget: true } — der Server
 * antwortet 503 „bitte erneut", nichts wird geschrieben.
 * @param {any} altM
 * @param {any} neuM
 * @param {string} [heute]
 * @param {{ imBereich?: (personId: any, tag: string) => boolean, budgetMs?: number, bericht?: boolean, nachtraege?: any[] }} [opt]
 * @returns {Promise<null | Fachergebnis>}
 */
export async function fachpruefungUebermittlungAsync(altM, neuM, heute = heuteBerlin(), opt = {}) {
  const t0 = performance.now();
  const budget = opt.budgetMs || ZEITBUDGET_MS;
  const zaehler = { mittelbar: false, personen: 0, geprueft: 0, blockMs: 0 };
  try {
    const ausgabe = { konflikte: [], haeppchen: true };
    const it = pruefen(altM, neuM, heute, zaehler, opt, ausgabe);
    /* Nachtrag WP-22b (Review HOCH 2): jeden Abschnitt auch von außen messen —
       auch den letzten, der ohne Nachgeben endet. */
    const schritt = () => {
      const a = performance.now();
      const x = it.next();
      zaehler.blockMs = Math.max(zaehler.blockMs, Math.round(performance.now() - a));
      return x;
    };
    let r = schritt();
    while (!r.done) {
      await new Promise((weiter) => setImmediate(weiter));
      if (performance.now() - t0 > budget) return { zeitbudget: true };
      r = schritt();
    }
    return mitKonflikten(r.value, ausgabe);
  } finally {
    letzteLaufzeit = { ms: Math.round((performance.now() - t0) * 10) / 10, ...zaehler };
  }
}

/**
 * @typedef {{ sperre?: string, code?: string, ziel?: { personId: any, datum: string }, zeitbudget?: boolean, bericht?: any,
 *   warnungen?: { personId: any, datum: string, dienstId: any, befunde: { regel: string, stufe: string, text: string }[] }[],
 *   sammelVorschlag?: { regel: string, stufe: string, text: string, einheitId: any, von: string, bis: string, anzahl: number }[],
 *   sammel?: Record<string, { anzahl: number, von: string, bis: string }>, konflikte?: { personId: any, datum: string, dienstId: any }[],
 *   sperrendeOrte?: { person: string, tag: string }[], archivierbar?: boolean }} Fachergebnis
 */

/** P2-21 (Review #419, Auflage 1): eigenes Zeitbudget der Wiederherstellung. Sie ist selten (Bremse 5 je Stunde, nur
    Leitung) und rechnet AUSSERHALB der Raumsperre (daten.mjs) in Häppchen — andere Betriebe und andere Schreiber
    desselben Raums warten nicht. Delta-Review #419 (Auflage 2): Die Antwort muss samt Wartezeit auf die Raumsperre
    (höchstens 15 s, raumsperre.mjs) und Lesen/Schreiben sicher unter der Antwortzeitgrenze des Proxys bleiben (60 s,
    Caddyfile.vorlage) — sonst 504 bei womöglich doch geschriebenem Stand. Daher:
      budgetMs     Prüfung höchstens 30 s;
      gesamtMs     ist seit Beginn der Anfrage mehr als 45 s vergangen, bricht daten.mjs unter der Sperre VOR dem
                   Schreiben ab (503, nichts geschrieben) — bleiben 15 s für das Schreiben;
      gleichzeitig höchstens so viele Wiederherstellungs-Prüfungen gleichzeitig im Prozess (sonst 503, vor der Bremse).
    Veränderlich nur für Prüfungen. Messwerte und Notweg: docs/acc45/p2-21-nachweis.md. */
export const WIEDERHERSTELLEN_GRENZEN = { budgetMs: 30000, gesamtMs: 45000, gleichzeitig: 2 };
export const WIEDERHERSTELLEN_BUDGET_MS = WIEDERHERSTELLEN_GRENZEN.budgetMs;

/**
 * P2-21: Fachprüfung einer Wiederherstellung als Bericht (Empfehlung B — warnen
 * und protokollieren, nicht sperren). Dieselbe Rechnung wie beim Speichern
 * (ausdrücklich, B-H5, mittelbar im Horizont), gezählt werden nur NEUE Befunde
 * gegenüber dem jetzigen Stand. Keine Absage an einer Stelle: Eine unbekannte
 * Dienstart wird gezählt, die Mengensperre für aufgehobene Abwesenheiten
 * begrenzt nur die Zählung (`begrenzt`). Der Bericht nennt keine Person,
 * keinen Tag und kein Merkmal — nur Regelschlüssel und Anzahlen.
 * Verändert nichts (rein): Weder der zurückgespielte Stand noch das
 * Bestätigungsprotokoll werden angefasst.
 * @param {any} altM jetziger Betrieb
 * @param {any} neuM zurückgespielter Betrieb
 * @param {string} [heute]
 * @param {{ budgetMs?: number }} [opt]
 * @returns {Promise<{ zeitbudget: true } | { bericht: Wiederherstellungsbericht, sperrendeOrte: { person: string, tag: string }[] }>}
 */
export async function wiederherstellungsPruefung(altM, neuM, heute = heuteBerlin(), opt = {}) {
  const r = await fachpruefungUebermittlungAsync(altM, neuM, heute, { budgetMs: opt.budgetMs || WIEDERHERSTELLEN_GRENZEN.budgetMs, bericht: true });
  if (r && r.zeitbudget) return { zeitbudget: true };
  const b = (r && r.bericht) || leererBericht();
  return { bericht: { ...b, konflikte: r && Array.isArray(r.konflikte) ? r.konflikte.length : 0 },
    sperrendeOrte: r && Array.isArray(r.sperrendeOrte) ? r.sperrendeOrte : [] };
}
/**
 * @typedef {{ einteilungen: number, sperrend: number, vergangen: number, befunde: Record<string, number>,
 *   dienstartUnbekannt: number, begrenzt: boolean, konflikte: number }} Wiederherstellungsbericht
 */
const leererBericht = () => ({ einteilungen: 0, sperrend: 0, vergangen: 0, befunde: {}, dienstartUnbekannt: 0, begrenzt: false, konflikte: 0 });
/** Eine Zeile für Protokolle — nur Regelschlüssel und Anzahlen. */
export function wiederherstellungsBerichtZeile(b) {
  if (!b) return "Fachprüfung: nicht durchgeführt";
  const regeln = Object.keys(b.befunde || {}).sort().map((k) => `${k} ${b.befunde[k]}`);
  const n = b.einteilungen + b.dienstartUnbekannt + b.konflikte;
  if (!n) return `Fachprüfung: keine neuen Befunde${b.begrenzt ? " (Zählung begrenzt)" : ""}`;
  return [`Fachprüfung: ${b.einteilungen} Einteilungen mit neuem Befund (sperrend ${b.sperrend}, vor heute ${b.vergangen})`,
    regeln.length ? regeln.join(", ") : null,
    b.dienstartUnbekannt ? `unbekannte Dienstart ${b.dienstartUnbekannt}` : null,
    b.konflikte ? `Schutzangaben-Konflikte ${b.konflikte}` : null,
    b.begrenzt ? "Zählung begrenzt" : null,
    "nicht gesperrt (P2-21, Empfehlung B)"].filter(Boolean).join(" · ");
}

/** Schutzangaben einer Person: ändern sie sich, wird gespeichert und nachgemeldet, nie abgewiesen (M2). */
const SCHUTZ_FELDER = ["mutterschutz", "mutterschutzEinwilligungen", "geburtstag", "geburtsdatum", "schwerbehindert", "nachtvorsorge"];
function nurSchutzGeaendert(a, b) {
  const ohne = (p) => { const x = { ...p }; for (const f of SCHUTZ_FELDER) delete x[f]; return x; };
  return gleich(ohne(a), ohne(b));
}
/** Ergebnis um die Konfliktliste ergänzen (nicht bei einer Absage). */
function mitKonflikten(r, ausgabe) {
  if (!ausgabe.konflikte.length || (r && (r.sperre || r.zeitbudget))) return r;
  return { ...(r || {}), konflikte: ausgabe.konflikte.slice(0, 200) };
}

/** P18-6 b (Review W10 L-36): Person und Tag sperrender Befunde — nur für die Antwort an die Leitung, nie im Bericht
    oder in Protokollen (der bleibt nach P2-21 ohne Person und Tag). Höchstens 50. */
function sperrendeOrte(funde) {
  const aus = [];
  for (const f of funde.values()) {
    if (aus.length >= 50) break;
    if (f.befunde.some((b) => sperrtBefund(b.regel))) aus.push({ person: String(f.personId), tag: f.datum });
  }
  return aus;
}
/** P2-21: Anzahlen aus den neuen Befunden — ohne Person, Tag oder Merkmal. */
function berichtAus(funde, heute) {
  /** @type {Record<string, number>} */
  const befunde = {};
  let sperrend = 0, vergangen = 0;
  for (const f of funde.values()) {
    /* Review #419 (H2): Regeln mit Schutzbezug (Katalogspalte `schutz`: Schutzvorschrift, keine Nacht, kein
       Alleindienst, Höchstzahl je Woche) nur zusammengefasst als „schutz" — der Schlüssel verriete sonst eine
       Einschränkung der Person. Je Einteilung höchstens einmal. */
    for (const k of new Set(f.befunde.map((b) => (BEFUND_KATALOG[b.regel] && BEFUND_KATALOG[b.regel].schutz ? "schutz" : b.regel))))
      befunde[k] = (befunde[k] || 0) + 1;
    if (f.befunde.some((b) => sperrtBefund(b.regel))) sperrend++;
    if (f.datum < heute) vergangen++;
  }
  return { einteilungen: funde.size, sperrend, vergangen, befunde, dienstartUnbekannt: 0, begrenzt: false, konflikte: 0 };
}

/** Deckt eine Sammelbestätigung (Review B1) diese Einteilung? */
function sammelDeckt(b, p, d, regel) {
  return b.art === "sammel" && typeof b.von === "string" && typeof b.bis === "string" && b.von <= d && d <= b.bis
    && liste(b.befunde).some((x) => x.regel === regel)
    && (b.einheitId === null || b.einheitId === undefined || String(einheitAm(p, d)) === String(b.einheitId));
}

/**
 * @param {any} altM
 * @param {any} neuM
 * @param {string} heute
 * @param {{ mittelbar: boolean, personen: number, geprueft: number, blockMs: number }} zaehler
 * @param {{ imBereich?: (personId: any, tag: string) => boolean, bericht?: boolean, nachtraege?: any[] }} opt
 * @returns {Generator<void, null | Fachergebnis, void>}
 */
function* pruefen(altM, neuM, heute, zaehler, opt, ausgabe = { konflikte: [] }) {
  /* Häppchen: nach HAEPPCHEN_MS nachgeben (im synchronen Lauf ohne Wirkung).
     Nachtrag WP-22b (Review HOCH 2): bei jedem Aufruf prüfen, nicht nur bei
     jedem vierten — ein Schritt (eine Person im Umfeld, eine Einteilung mit
     zwei Befundrechnungen) kostet bis zu einigen Millisekunden; vier davon
     ergaben Blöcke von 30–80 ms. performance.now() kostet dagegen Nanosekunden. */
  let abschnitt = performance.now();
  const zeitUm = () => {
    if (!ausgabe.haeppchen) return false;                                   // synchroner Lauf: keine Uhr
    const jetzt = performance.now();
    if (jetzt - abschnitt < HAEPPCHEN_MS) return false;
    zaehler.blockMs = Math.max(zaehler.blockMs, Math.round(jetzt - abschnitt));
    return true;
  };
  const weiter = () => { abschnitt = performance.now(); };

  if (!istObjekt(neuM)) return null;
  const altAbw = istObjekt(altM && altM.abweichungen) ? altM.abweichungen : {};
  const neuAbw = istObjekt(neuM.abweichungen) ? neuM.abweichungen : altAbw;
  const mAlt = { ...(altM || {}), abweichungen: altAbw };
  const mNeu = { ...(altM || {}), ...neuM, abweichungen: neuAbw };
  const personenAlt = liste(mAlt.personen), personenNeu = liste(mNeu.personen);
  const altNach = new Map(personenAlt.map((p) => [String(p.id), p]));
  const neuNach = new Map(personenNeu.map((p) => [String(p.id), p]));
  const daNeu = new Map(liste(mNeu.dienstarten).map((d) => [String(d.id), d]));
  const daAlt = new Map(liste(mAlt.dienstarten).map((d) => [String(d.id), d]));
  const hatZeiten = (da) => !!da && typeof da.start === "string" && typeof da.ende === "string";
  const imBereich = typeof opt.imBereich === "function" ? opt.imBereich : null;
  /* P2-21: Bericht statt Absage (wiederherstellungsPruefung). */
  const bericht = opt.bericht === true;
  let unbekannt = 0, begrenzt = false;

  /* 0. Eine noch verwendete Dienstart löschen (N1) — für alle Personen gleich. */
  if (!bericht && altM && hat(neuM, "dienstarten")) {                     // im Bericht zählt zelle() die unbekannte Dienstart
    const weg = new Set([...daAlt.keys()].filter((id) => !daNeu.has(id)));
    if (weg.size) {
      const name = (id) => { const d = daAlt.get(String(id)); return (d && d.name) || String(id); };
      const zyklus = mNeu.zyklus;
      const inFolge = zyklus && Array.isArray(zyklus.tage) ? zyklus.tage.find((t) => weg.has(String(t))) : undefined;
      /* W173 (Betreiberentscheidung F27): wie die Oberfläche (src/app/aktionen/plan.js loescheDienstart) zählt JEDE
         Einteilung, auch eine vergangene — sonst stünde ein historischer Dienst ohne Dienstart da und erschiene als „frei“.
         Eigener Code und die Liste der Bezüge (Schichtfolge zuerst, dann künftige Einteilungen aufsteigend, dann vergangene
         absteigend; höchstens DIENSTART_BEZUEGE_MAX). W189 (F31 a): Sind nur noch vergangene Bezüge da, verweist die Absage
         auf die Archivierung (lib/dienstart-archiv.mjs, `archivierbar`). */
      const einteilungen = [];
      for (const k in neuAbw) {
        if (zeitUm()) { yield; weiter(); }
        if (!hat(neuAbw, k) || !weg.has(String(neuAbw[k]))) continue;
        const [pid, tag] = String(k).split("|");
        if (!TAG.test(tag || "")) continue;
        einteilungen.push({ pid, tag, wert: neuAbw[k] });
      }
      /* W189 (F31 b, ohne Schalter — reine Verschärfung): Auch der ALTE Stand zählt für vergangene Tage. Wer die vergangene
         Abweichung und die Dienstart im selben Speichervorgang löscht (oder die Abweichung dabei umschreibt), hat den Bezug
         nicht beseitigt, sondern den historischen Dienst. Künftige Einteilungen dagegen dürfen im selben Schritt umgeplant
         werden (W167: „Bezug und Löschung im selben Schritt“) — dort zählt nur der neue Stand. */
      if (altAbw !== neuAbw) for (const k in altAbw) {
        if (zeitUm()) { yield; weiter(); }
        if (!hat(altAbw, k) || !weg.has(String(altAbw[k]))) continue;
        if (hat(neuAbw, k) && weg.has(String(neuAbw[k]))) continue;          // schon oben gezählt
        const [pid, tag] = String(k).split("|");
        if (!TAG.test(tag || "") || tag >= heute) continue;
        einteilungen.push({ pid, tag, wert: altAbw[k] });
      }
      /* W189 (Opus-Korrektur, Umgehung in zwei Schritten): erst die vergangene Abweichung umschreiben, dann die Dienstart
         löschen. Ein gespeicherter Stand trägt den alten Wert nur im Nachtragsprotokoll (`planNachtraege`, nur vom Server
         geschrieben, lib/plan-nachtrag.mjs; entsteht nur mit CENTRIC_PLAN_NACHTRAG). Seine Einträge zu vergangenen Tagen
         zählen als Bezug (alt und neu). Der Aufrufer reicht es aus dem GESPEICHERTEN Betrieb herein (opt.nachtraege; die
         Sicht der Rolle trägt es nicht). Ohne Schalter gibt es keinen manipulationsfesten früheren Stand im Bestand —
         dokumentiert in docs/acc45/F31-DIENSTART-ARCHIV.md. */
      const gesehen = new Set(einteilungen.map((e) => `${e.pid}|${e.tag}`));
      for (const e of liste(opt.nachtraege)) {
        if (zeitUm()) { yield; weiter(); }
        if (!istObjekt(e) || typeof e.k !== "string") continue;
        const [pid, tag] = e.k.split("|");
        if (!TAG.test(tag || "") || tag >= heute || gesehen.has(`${pid}|${tag}`)) continue;
        const wert = [e.alt, e.neu].find((w) => typeof w === "string" && weg.has(w));
        if (wert === undefined) continue;
        gesehen.add(`${pid}|${tag}`);
        einteilungen.push({ pid, tag, wert });
      }
      einteilungen.sort((a, b) => ((a.tag >= heute) !== (b.tag >= heute) ? (a.tag >= heute ? -1 : 1)
        : a.tag >= heute ? a.tag.localeCompare(b.tag) || a.pid.localeCompare(b.pid) : b.tag.localeCompare(a.tag) || a.pid.localeCompare(b.pid)));
      /* SI-08: Weitere Referenzen auf gelöschte Dienstarten prüfen (einheiten[].bedarf inkl. unveränderter Schlüssel,
         offene ausschreibungen/selbstplanung/anfragen, einsatzortAm, aufgaben[].dienstarten[], kompetenzen[].pflichtFuer[]).
         Bei aktiven Referenzen darf nie archivierbar: true gemeldet werden. */
      /** @type {Array<{ bezug: any, wert: string, text: string }>} */
      const weitere = [];
      for (const e of /** @type {any[]} */ (liste(mNeu.einheiten))) {
        if (!istObjekt(e.bedarf)) continue;
        for (const k of Object.keys(e.bedarf)) {
          if (!hat(e.bedarf, k) || !weg.has(String(k))) continue;
          weitere.push({
            bezug: { art: "einheitBedarf", einheitId: String(e.id || "") },
            wert: String(k),
            text: `Bedarf der Einheit „${e.name || e.id || "unbenannt"}"`,
          });
        }
      }
      for (const a of /** @type {any[]} */ (liste(mNeu.ausschreibungen))) {
        if (a.status !== "offen" || a.dienstId === undefined || a.dienstId === null || !weg.has(String(a.dienstId))) continue;
        const tag = typeof a.datum === "string" && a.datum ? a.datum : "";
        weitere.push({
          bezug: { art: "ausschreibung", id: String(a.id || ""), ...(tag ? { tag } : {}) },
          wert: String(a.dienstId),
          text: `offene Ausschreibung${tag ? `, ${tag}` : ""}`,
        });
      }
      for (const r of /** @type {any[]} */ (liste(mNeu.selbstplanung))) {
        if (r.status !== "offen" || !Array.isArray(r.eintraege)) continue;
        for (const e of /** @type {any[]} */ (liste(r.eintraege))) {
          if (e.dienstId === undefined || e.dienstId === null || !weg.has(String(e.dienstId))) continue;
          const tag = typeof e.datum === "string" && e.datum ? e.datum : "";
          weitere.push({
            bezug: { art: "selbstplanung", id: String(r.id || r.monat || ""), ...(tag ? { tag } : {}) },
            wert: String(e.dienstId),
            text: `offene Selbstplanung${r.monat ? ` ${r.monat}` : ""}${tag ? `, ${tag}` : ""}`,
          });
        }
      }
      for (const a of /** @type {any[]} */ (liste(mNeu.anfragen))) {
        if (a.status !== "offen" || a.dienstId === undefined || a.dienstId === null || !weg.has(String(a.dienstId))) continue;
        const tag = typeof a.von === "string" && a.von ? a.von : "";
        weitere.push({
          bezug: { art: "anfrage", id: String(a.id || ""), ...(tag ? { tag } : {}) },
          wert: String(a.dienstId),
          text: `offene Anfrage${tag ? `, ${tag}` : ""}`,
        });
      }
      if (istObjekt(mNeu.einsatzortAm)) {
        for (const k in mNeu.einsatzortAm) {
          if (zeitUm()) { yield; weiter(); }
          if (!hat(mNeu.einsatzortAm, k)) continue;
          const e = /** @type {any} */ (mNeu.einsatzortAm[k]);
          if (!istObjekt(e) || typeof e.dienstId !== "string" || !weg.has(String(e.dienstId))) continue;
          const sep = String(k).lastIndexOf("|");
          const pid = sep > 0 ? k.slice(0, sep) : "";
          const tag = sep > 0 ? k.slice(sep + 1) : "";
          weitere.push({
            bezug: { art: "einsatzortAm", ...(pid ? { personId: pid } : {}), ...(TAG.test(tag) ? { tag } : {}) },
            wert: String(e.dienstId),
            text: `Tageszuordnung Einsatzort${tag ? ` (${tag})` : ""}`,
          });
        }
      }
      for (const a of /** @type {any[]} */ (liste(mNeu.aufgaben))) {
        if (!Array.isArray(a.dienstarten)) continue;
        const treffer = a.dienstarten.find((dk) => dk !== undefined && dk !== null && weg.has(String(dk)));
        if (treffer === undefined) continue;
        weitere.push({
          bezug: { art: "aufgabe", id: String(a.id || "") },
          wert: String(treffer),
          text: `Aufgabe „${a.name || a.titel || a.id || "unbenannt"}"`,
        });
      }
      for (const k of /** @type {any[]} */ (liste(mNeu.kompetenzen))) {
        if (!Array.isArray(k.pflichtFuer)) continue;
        const treffer = k.pflichtFuer.find((dk) => dk !== undefined && dk !== null && weg.has(String(dk)));
        if (treffer === undefined) continue;
        weitere.push({
          bezug: { art: "kompetenz", id: String(k.id || "") },
          wert: String(treffer),
          text: `Kompetenz „${k.name || k.id || "unbenannt"}"`,
        });
      }
      const bezuege = [...(inFolge !== undefined ? [{ art: "schichtfolge" }] : []),
        ...einteilungen.filter((e) => e.tag >= heute).map((e) => ({ art: "einteilung", personId: e.pid, tag: e.tag })),
        ...weitere.map((w) => w.bezug),
        ...einteilungen.filter((e) => e.tag < heute).map((e) => ({ art: "einteilung", personId: e.pid, tag: e.tag }))].slice(0, DIENSTART_BEZUEGE_MAX);
      const verwendet = { code: DIENSTART_VERWENDET_CODE, bezuege };
      if (inFolge !== undefined)
        return { sperre: `Die Dienstart „${name(inFolge)}" wird noch verwendet (Schichtfolge). Erst die Schichtfolge ändern, dann löschen.`, ...verwendet };
      const erster = einteilungen[0];
      if (erster && erster.tag >= heute)
        return { sperre: `Die Dienstart „${name(erster.wert)}" wird noch verwendet (${nameVon(neuNach.get(String(erster.pid)) || altNach.get(String(erster.pid)))}, ${erster.tag}). Erst umplanen, dann löschen.`, ...verwendet };
      if (weitere.length > 0)
        return { sperre: `Die Dienstart „${name(weitere[0].wert)}" wird noch verwendet (${weitere[0].text}). Erst dort ändern oder entfernen, dann löschen.`, ...verwendet };
      if (erster)
        return { sperre: `Die Dienstart „${name(erster.wert)}" wird noch verwendet (${nameVon(neuNach.get(String(erster.pid)) || altNach.get(String(erster.pid)))}, ${erster.tag}, vergangen). Vergangene Dienste bleiben als Nachweis stehen; die Dienstart bleibt bestehen. Stattdessen archivieren: Dann wird sie für neue Einteilungen nicht mehr angeboten.`, ...verwendet, archivierbar: true };
    }
  }

  const rA = yield* planrechner(mAlt, personenAlt, zeitUm, weiter);
  const rN = yield* planrechner(mNeu, personenNeu, zeitUm, weiter);
  const hatVerbAlt = hatVerbindlicheModulregeln(mAlt);
  const hatVerbNeu = hatVerbindlicheModulregeln(mNeu);
  /* S2-19: Aktive interne Muss-Vorgaben serverseitig autoritativ mit festem Rechenbudget prüfen (bestätigungspflichtige Achtung). */
  const hatMussVorgaben = (m) => Array.isArray(m.vorgaben) && m.vorgaben.some((v) => istObjekt(v) && v.status === "aktiv" && v.staerke === "muss");
  const hatMussAlt = hatMussVorgaben(mAlt);
  const hatMussNeu = hatMussVorgaben(mNeu);
  const vorgabenBudget = hatMussAlt || hatMussNeu ? neuesVorgabenBudget() : undefined;
  const personenImDienstVon = (rechner, menge) => (tag, daId) => {
    const out = [];
    for (const px of menge) if (String(rechner.am(px, tag) || "") === String(daId)) out.push(px);
    return out;
  };
  const kA = { dienstAm: rA.am, alleinOhnePartner: rA.alleinOhnePartner, heute,
    ...(hatVerbAlt ? { branchen: { personenImDienst: personenImDienstVon(rA, personenAlt) } } : {}) };
  /* § 5 Abs. 2 ArbZG: Ob eine Einteilung einen Ausgleich nimmt, zeigt nur der Vergleich mit dem bisherigen Plan. */
  const kN = { dienstAm: rN.am, alleinOhnePartner: rN.alleinOhnePartner, heute,
    ...(hatVerbNeu ? { branchen: { personenImDienst: personenImDienstVon(rN, personenNeu) } } : {}),
    vorher: { dienstAm: (p, d) => { const pA = altNach.get(String(p.id)); return pA ? rA.am(pA, d) : null; }, art: (id) => daAlt.get(String(id)) } };

  /* Welche Einteilungen sind zu prüfen? */
  const zellen = new Map();                                                  // "pid|tag" → ausdrücklicher Wert oder undefined
  if (neuAbw !== altAbw) for (const k in neuAbw) {                           // ohne Zwischenliste (N1)
    if (zeitUm()) { yield; weiter(); }
    if (!hat(neuAbw, k)) continue;
    const wert = neuAbw[k];
    if (altAbw[k] === wert) continue;
    const [pid, tag] = String(k).split("|");
    if (!TAG.test(tag || "") || !neuNach.has(String(pid))) continue;       // darüber urteilen die Rollenprüfungen
    if (!bericht && !frei(wert) && !daNeu.has(String(wert)))
      return { sperre: `Einteilung am ${tag} nicht möglich: Die Dienstart ist nicht bekannt.` };   // fail-closed
    /* W189 (F31 a): keine neue Einteilung mit einer archivierten Dienstart — auf jedem Weg, der hier prüft (Sofortweg,
       Entwurf, Veröffentlichen, Planer-Übernahme, Voll-PUT, Teilweg). */
    if (!bericht && !frei(wert) && daNeu.get(String(wert)) && daNeu.get(String(wert)).archiviert === true)
      return { sperre: `Einteilung am ${tag} nicht möglich: Die Dienstart „${daNeu.get(String(wert)).name || wert}" ist archiviert.`, code: "DIENSTART_ARCHIVIERT" };
    zellen.set(`${pid}|${tag}`, wert);
  }
  /* B-H5 (Stufe 1): Eine GELÖSCHTE Abweichung ist ebenfalls eine geänderte
     Einteilung — am Tag gilt wieder der Dienst aus der Schichtfolge (etwa
     „+ Dienst der Schichtfolge" im Tagesblatt, Klick im Einsatzplan, Tausch).
     Geprüft wird dieser abgeleitete Dienst (undefined → rN.am) wie ein
     ausdrücklich gesetzter: nur neue Befunde, dieselben Antworten (403/409).
     Nur ab heute: Vergangene Tage (Löschlauf, Aufbewahrung) bleiben unberührt. */
  if (neuAbw !== altAbw) for (const k in altAbw) {
    if (zeitUm()) { yield; weiter(); }
    if (!hat(altAbw, k) || hat(neuAbw, k)) continue;
    const [pid, tag] = String(k).split("|");
    if (!TAG.test(tag || "") || tag < heute || !neuNach.has(String(pid))) continue;
    if (!zellen.has(`${pid}|${tag}`)) zellen.set(`${pid}|${tag}`, undefined);
  }
  /* B-H5 (Stufe 2): Eine gelöschte, verkürzte oder für einen Tag aufgehobene
     Abwesenheit macht Tage wieder dienstpflichtig (Schichtfolge oder
     Abweichung). Geprüft werden die Tage ab heute bis zum Ende des Horizonts,
     an denen sich der Dienst der Person dadurch tatsächlich ändert; spätere
     Tage zeigt die Planprüfung (wie bei mittelbaren Änderungen). Höchstens
     ABWESENHEIT_TAGE_MAX solcher Tage je Übermittlung, sonst fail-closed. */
  if (mAlt.abwesenheiten !== mNeu.abwesenheiten && Array.isArray(mAlt.abwesenheiten)) {
    const bleibt = new Set(liste(mNeu.abwesenheiten).map((a) => `${a.personId}|${a.von}|${a.bis}`));
    const bisTag = addDays(heute, SCHUTZ_HORIZONT_TAGE);
    let zusatz = 0;
    for (const a of liste(mAlt.abwesenheiten)) {
      if (zeitUm()) { yield; weiter(); }
      if (bleibt.has(`${a.personId}|${a.von}|${a.bis}`)) continue;
      if (typeof a.von !== "string" || typeof a.bis !== "string" || !TAG.test(a.von) || !TAG.test(a.bis)) continue;
      const p = neuNach.get(String(a.personId)), pA = altNach.get(String(a.personId));
      if (!p) continue;
      for (let d = a.von < heute ? heute : a.von; d <= a.bis && d <= bisTag; d = addDays(d, 1)) {
        if (zeitUm()) { yield; weiter(); }
        const k = `${p.id}|${d}`;
        if (zellen.has(k)) continue;
        const n = rN.am(p, d);
        if (!n || (pA && String(rA.am(pA, d)) === String(n))) continue;
        if (++zusatz > ABWESENHEIT_TAGE_MAX && bericht) { begrenzt = true; break; }
        if (zusatz > ABWESENHEIT_TAGE_MAX)
          return { sperre: "Diese Änderung hebt Abwesenheiten an zu vielen Tagen auf einmal auf. Bitte in kleineren Schritten speichern." };
        zellen.set(k, undefined);
      }
    }
  }
  const struktur = [];                                                     // [Person, Tag] — mittelbar zu prüfen
  const s34a = s34aAktiv(mNeu);
  const spaet = [];                                                        // § 34a: [Person, Tag] hinter dem Horizont
  const strukturell = !!altM && (yield* planStrukturSchritte(mAlt, neuM, zeitUm, weiter));
  zaehler.mittelbar = strukturell;
  const horizont = Array.from({ length: SCHUTZ_HORIZONT_TAGE + 1 }, (_, i) => addDays(heute, i));
  if (strukturell) {
    /* Nur Einteilungen, an denen sich etwas geändert haben kann: eigener
       Dienst oder Dienstart, Dienste zwei Tage davor und danach (Ruhezeit),
       die Kalenderwoche (Höchstzahl), die Person selbst, das Bundesland der
       Einheit; „kein Alleindienst" immer. Ändern sich Vorgaben des Betriebs
       (Qualifikationen, Kompetenzen, Einstellungen, Standorte), wird alles
       gerechnet. */
    const vorgabenGleich = ["qualifikationen", "kompetenzen", "betriebsmittel", "einstellungen", "standorte", "bundesland"]
      .every((f) => !hat(neuM, f) || gleich(mAlt[f], neuM[f]));
    const daGleich = new Map();
    const dienstartGleich = (id) => {
      if (id === null) return true;
      const k = String(id);
      if (!daGleich.has(k)) daGleich.set(k, gleich(daAlt.get(k), daNeu.get(k)));
      return daGleich.get(k);
    };
    const umfeld = Array.from({ length: SCHUTZ_HORIZONT_TAGE + 15 }, (_, i) => addDays(heute, i - 7));   // Woche und ±2 Tage
    for (const p of personenNeu) {
      if (zeitUm()) { yield; weiter(); }
      zaehler.personen++;
      const pA = altNach.get(String(p.id));
      const personGleich = !!pA && (pA === p || gleich(pA, p));
      const allein = !!(p.einschraenkungen && p.einschraenkungen.keinAlleindienst);
      /* § 34a: Ein Wechsel, der erst hinter dem Horizont beginnt (Eintritt, Zugehörigkeit), ist heute schon eine neue
         Einteilung — sonst würde sie mit der Zeit ungeprüft wirksam. */
      if (s34a && pA && (pA.eintritt !== p.eintritt || !gleich(pA.zugehoerigkeit, p.zugehoerigkeit)))
        for (const von of [p.eintritt, ...liste(p.zugehoerigkeit).map((z) => z.ab)])
          if (typeof von === "string" && TAG.test(von) && von > horizont[horizont.length - 1])
            for (let i = 0; i <= SCHUTZ_HORIZONT_TAGE; i++) spaet.push([p, addDays(von, i)]);
      /* je Tag des Umfelds: derselbe Dienst mit derselben Dienstart? */
      /* je Tag nachgeben können (Review HOCH 2): eine Person kostet sonst bis zu 20 ms */
      let gleichAm = null;
      if (personGleich && vorgabenGleich && !allein && !hatMussNeu) {
        gleichAm = [];
        for (const d of umfeld) {
          if (zeitUm()) { yield; weiter(); }
          const n = rN.am(p, d), a = rA.am(pA, d);
          gleichAm.push(String(n) === String(a) && dienstartGleich(n) && (!s34a || String(rN.geplant(p, d)) === String(rA.geplant(pA, d))));
        }
      }
      for (let i = 0; i < horizont.length; i++) {
        if (zeitUm()) { yield; weiter(); }
        const d = horizont[i];
        if (zellen.size && zellen.has(`${p.id}|${d}`)) continue;
        if (gleichAm) {
          const j = i + 7;
          const wt = (tagNr(d) + 3) % 7;                                     // Montag = 0 (der 1.1.1970 war ein Donnerstag)
          let ruhig = gleichAm[j - 2] && gleichAm[j - 1] && gleichAm[j] && gleichAm[j + 1] && gleichAm[j + 2];
          for (let w = j - wt; ruhig && w <= j - wt + 6; w++) ruhig = gleichAm[w];
          if (ruhig && landFuerEinheit(mAlt, einheitAm(pA, d)) === landFuerEinheit(mNeu, einheitAm(p, d))) continue;
        }
        if (!rN.am(p, d) && !(s34a && rN.geplant(p, d))) continue;           // kein Dienst: nichts zu prüfen
        struktur.push([p, d]);
      }
      /* Nachprüfung 948a4ba (A2): Ändern sich die Schutzangaben, zählt der ganze
         künftige Zeitraum — auch ausdrückliche Einteilungen jenseits des Horizonts. */
      if (pA && !personGleich && nurSchutzGeaendert(pA, p))
        for (const d of rN.abwTage(p)) if (d > horizont[horizont.length - 1] && rN.am(p, d)) struktur.push([p, d]);
    }
  }
  if (!zellen.size && !struktur.length && !spaet.length) return bericht ? { bericht: { ...berichtAus(new Map(), heute), begrenzt } } : null;

  /* Tage mit ausdrücklichen Änderungen: dort auch die Kolleginnen mit
     „kein Alleindienst" — ihnen kann der Partner weggenommen worden sein.
     Für die Schichtverantwortung nur im eigenen Bereich am Tag (Review B4);
     was außerhalb davon neu entsteht, sperrt unten ohne Kennung. */
  if (!strukturell) {
    const allein = personenNeu.filter((p) => p.einschraenkungen && p.einschraenkungen.keinAlleindienst);
    if (allein.length)
      for (const k of [...zellen.keys()]) {
        const tag = k.slice(k.lastIndexOf("|") + 1);
        for (const p of allein) if (!zellen.has(`${p.id}|${tag}`)) zellen.set(`${p.id}|${tag}`, undefined);
      }
  }

  const funde = new Map();                                                   // "pid|tag" → { personId, datum, dienstId, befunde }
  const dazu = (pid, datum, dienstId, b) => {
    const k = `${pid}|${datum}`;
    if (!funde.has(k)) funde.set(k, { personId: neuNach.get(String(pid)) ? neuNach.get(String(pid)).id : pid, datum, dienstId, befunde: [] });
    const f = funde.get(k);
    if (!f.befunde.some((x) => x.regel === b.regel)) f.befunde.push(b);
  };
  /* Was der Server durchsetzt: sperrende und bestätigungspflichtige Regeln;
     ein Hinweis (etwa ein langer Dienst) nicht. */
  const zaehlt = serverSetztDurch;                                           // dieselbe Regel wie im Tagesfenster (ANW-T03-1)

  /* § 34a GewO: Gesperrt wird nur eine NEUE Einteilung — der geplante Dienst ist ein anderer als vorher. Abwesenheiten
     zählen dabei nicht: Gesundmeldung oder Urlaubsstorno über einem alten Dienst bleiben möglich, und unter einer
     Abwesenheit entsteht kein neuer Bewachungsdienst. */
  const bewachung = (p, d, ausdruecklich) => {
    if (!s34a || bericht && !s34aAktiv(mAlt)) return;
    const g = ausdruecklich !== undefined ? (frei(ausdruecklich) ? null : ausdruecklich) : rN.geplant(p, d);
    const da = g ? daNeu.get(String(g)) : null;
    if (!da || !imDienst(p, d)) return;
    const pA = altNach.get(String(p.id));
    const vorher = pA ? rA.geplant(pA, d) : null;
    if (vorher !== null && String(vorher) === String(g)) return;
    if (s34aFehlt(mNeu, p, da, (qid) => qualGueltig(mNeu, p, qid, d)))
      dazu(String(p.id), d, g, { regel: S34A_REGEL, stufe: BEFUND_KATALOG[S34A_REGEL].stufe, text: befundText(S34A_REGEL) });
  };

  /** Eine Einteilung prüfen; zurück kommt eine Absage oder null. */
  const zaehltBefund = (b) => zaehlt(b.regel) || (hatVerbNeu && b.art === "branche" && !b.offen && b.stufe === "achtung");
  const zelle = (p, d, ausdruecklich) => {
    bewachung(p, d, ausdruecklich);
    const id = ausdruecklich !== undefined ? (frei(ausdruecklich) ? null : ausdruecklich) : rN.am(p, d);
    if (!id) return null;
    const da = daNeu.get(String(id));
    if (!da) {
      if (bericht) { unbekannt++; return null; }
      return { sperre: `Einteilung am ${d} nicht möglich: Die Dienstart ist nicht bekannt.` };
    }
    if (!hatZeiten(da)) return null;
    zaehler.geprueft++;
    const fachNeu = einteilungsBefunde(mNeu, p, da, d, kN).filter((b) => zaehltBefund(b) && b.regel !== S34A_REGEL);
    const vorgNeu = hatMussNeu
      ? vorgabenBefunde(mNeu, p, d, da, { dienstAm: rN.am, einheitAm, abwesendAm: rN.abwesendAm, budget: vorgabenBudget })
          .filter((b) => zaehltBefund(b))
      : [];
    if (!fachNeu.length && !vorgNeu.length) return null;
    const pid = String(p.id);
    const pA = altNach.get(pid);
    const idA = pA ? rA.am(pA, d) : null;
    const daA = idA ? daAlt.get(String(idA)) : null;
    const altHatDienst = !!(pA && daA && hatZeiten(daA));
    const vorher = new Set(altHatDienst ? einteilungsBefunde(mAlt, pA, daA, d, kA).map((b) => b.regel) : []);
    let vorgNeuOffen = vorgNeu;
    if (vorgNeu.length && altHatDienst && hatMussAlt) {
      const vorgVorher = new Set(vorgabenBefunde(mAlt, pA, d, daA, { dienstAm: rA.am, einheitAm, abwesendAm: rA.abwesendAm, budget: vorgabenBudget })
        .filter((b) => zaehltBefund(b))
        .map((b) => b.regelId || b.regel));
      vorgNeuOffen = vorgNeu.filter((b) => !vorgVorher.has(b.regelId || b.regel));
    }
    const neu = vorgNeuOffen.length ? [...fachNeu, ...vorgNeuOffen] : fachNeu;
    if (!neu.length) return null;
    /* Nachprüfung 9717ddf (M2, Schutzpflicht): Dieselbe Einteilung wie vorher,
       nur die Schutzangaben der Person haben sich geändert — gespeichert wird
       immer; die Einteilung kommt in die Konfliktliste (Mitteilung an Planung
       und Leitung, Befund in der Planprüfung bis umgeplant). */
    if (pA && String(idA) === String(id) && ausdruecklich === undefined && !gleich(pA, p) && nurSchutzGeaendert(pA, p)) {
      if (neu.some((b) => !vorher.has(b.regel))) ausgabe.konflikte.push({ personId: p.id, datum: d, dienstId: id });
      return null;
    }
    for (const b of neu) if (!vorher.has(b.regel)) dazu(pid, d, id, { regel: b.regel, stufe: BEFUND_KATALOG[b.regel].stufe,
      text: b.regel === ABS2_ENTFAELLT_REGEL ? b.text   // dort: welcher Ausgleich (nur Tage)
        : (b.regel === "ruhezeitGesetz" && b.quelle === "§ 13 JArbSchG" ? "gesetzliche Mindestruhezeit unterschritten" : neutralerText(b.regel))
          + ("ausgleichFehlt" in b && b.ausgleichFehlt ? ` — ${b.ausgleichFehlt}` : "") });
    /* Review M2: dieselbe Einteilung wie vorher, die Person hat sich (nicht nur im Schutz) geändert. */
    if (pA && String(idA) === String(id) && !gleich(pA, p) && funde.has(`${pid}|${d}`)) funde.get(`${pid}|${d}`).bestehend = true;
    return null;
  };
  for (const [k, ausdruecklich] of zellen) {
    if (zeitUm()) { yield; weiter(); }
    const i = k.lastIndexOf("|");
    const p = neuNach.get(k.slice(0, i));
    if (!p) continue;
    const r = zelle(p, k.slice(i + 1), ausdruecklich);
    if (r) return r;
  }
  for (const [p, d] of spaet) {
    if (zeitUm()) { yield; weiter(); }
    bewachung(p, d, undefined);
  }
  for (const [p, d] of struktur) {
    if (zeitUm()) { yield; weiter(); }
    const r = zelle(p, d, undefined);
    if (r) return r;
  }

  /* Mindestbesetzung: Fällt ein Dienst durch diese Übermittlung unter die
     Vorgabe, ist das ein Befund an der Einteilung, die wegfiel. Nur, wenn
     eine Dienstart überhaupt eine Vorgabe hat. Bei einer strukturellen
     Änderung alle Tage im Horizont (auch dort, wo jemand wegfiel). */
  const mitVorgabe = [...daNeu.values(), ...daAlt.values()].some((da) => istObjekt(da.mindest));
  const tage = !mitVorgabe ? new Set()
    : strukturell ? new Set(horizont)
      : new Set([...zellen.keys()].map((k) => k.slice(k.lastIndexOf("|") + 1)));
  for (const d of tage) {
    yield; weiter();                                                         // je Tag eine ganze Besetzung: immer nachgeben
    const alt = rA.tag(d), neu = rN.tag(d);
    for (const [id, vorher] of alt) {
      const da = daNeu.get(String(id)) || daAlt.get(String(id));
      const soll = mindestOhneFeiertag(da, d);
      const jetzt = (neu.get(String(id)) || []).length;
      if (!soll || jetzt >= soll || jetzt >= vorher.length) continue;
      const weg = vorher.filter((p) => !(neu.get(String(id)) || []).some((x) => String(x.id) === String(p.id)));
      for (const p of weg) dazu(p.id, d, id, { regel: "untergrenze", stufe: BEFUND_KATALOG.untergrenze.stufe, text: befundText("untergrenze") });
    }
  }
  if (bericht) return { bericht: { ...berichtAus(funde, heute), dienstartUnbekannt: unbekannt, begrenzt }, sperrendeOrte: sperrendeOrte(funde) };
  if (!funde.size) return null;

  /* Review B4: Die Schichtverantwortung kann nur für ihren Bereich bestätigen.
     Entsteht ein neuer Befund außerhalb davon, sperrt die Änderung — ohne
     Person, Tag, Regel oder Kennung aus dem fremden Bereich zu nennen. */
  if (imBereich)
    for (const f of funde.values())
      if (!imBereich(f.personId, f.datum))
        return { sperre: "Diese Änderung wirkt auf Einteilungen außerhalb deines Bereichs. Bitte mit der Planung klären." };

  /* Sperrend: abweisen. */
  for (const f of funde.values()) {
    const s = f.befunde.find((b) => sperrtBefund(b.regel));
    if (s) return { sperre: f.bestehend
      ? `Bestehende Einteilung am ${f.datum} widerspricht der Änderung an der Person: ${s.text}. Bitte erst umplanen, dann ändern.`
      : `Einteilung am ${f.datum} nicht möglich: ${s.text}. Sperrende Regeln lassen sich nicht bestätigen.`,
    /* Befund 5 (W1-Livelauf 2026-12-03): eine Regel, keine Rolle — eigener Code für Antwort und Oberfläche.
       W9-B7: dazu der betroffene Eintrag (Person der eigenen Änderung, Tag), damit die Oberfläche ihn markiert. */
    code: REGEL_SPERRE_CODE, ziel: { personId: f.personId, datum: f.datum } };
  }
  /* Warnend: nur mit Bestätigung im selben Speichervorgang — je Einteilung
     oder als Sammelbestätigung je Regel, Einheit und Zeitraum (Review B1). */
  const altIds = new Set(liste(altM && altM.bestaetigungen).map((b) => String(b.id)));
  const neueBest = liste(neuM.bestaetigungen).filter((b) => !altIds.has(String(b.id)));
  const sammelBest = neueBest.filter((b) => b.art === "sammel");
  const einzelBest = neueBest.filter((b) => b.art !== "sammel");
  /** @type {Record<string, { anzahl: number, von: string, bis: string }>} */
  const sammel = {};
  const bestaetigt = (f, regel) => {
    if (einzelBest.some((b) => String(b.personId) === String(f.personId) && b.datum === f.datum && liste(b.befunde).some((x) => x.regel === regel)))
      return true;
    const p = neuNach.get(String(f.personId));
    const s = p ? sammelBest.find((b) => sammelDeckt(b, p, f.datum, regel)) : null;
    if (!s) return false;
    /* Review S1: gezählt wird, was die Sammelbestätigung tatsächlich deckt —
       der gespeicherte Zeitraum schrumpft auf die betroffenen Tage. */
    const z = sammel[String(s.id)] || (sammel[String(s.id)] = { anzahl: 0, von: f.datum, bis: f.datum });
    z.anzahl++;
    if (f.datum < z.von) z.von = f.datum;
    if (f.datum > z.bis) z.bis = f.datum;
    return true;
  };
  const offen = [];
  for (const f of funde.values()) {
    const fehlt = f.befunde.filter((b) => !bestaetigt(f, b.regel));
    if (fehlt.length) offen.push({ ...f, befunde: fehlt });
  }
  if (!offen.length) return Object.keys(sammel).length ? { sammel } : null;
  /* Vorschlag für Sammelbestätigungen: je Regel und Einheit mit Zeitraum und Anzahl. */
  const gruppen = new Map();
  for (const f of offen) {
    const p = neuNach.get(String(f.personId));
    const eid = p ? einheitAm(p, f.datum) : null;
    for (const b of f.befunde) {
      /* Review S1: Schutzregeln nur einzeln bestätigen; ohne Einheit keine Sammelbestätigung. */
      if (BEFUND_KATALOG[b.regel] && BEFUND_KATALOG[b.regel].schutz) continue;
      if (eid === null || eid === undefined) continue;
      const k = `${b.regel}|${eid}`;
      const g = gruppen.get(k) || { regel: b.regel, stufe: b.stufe, text: neutralerText(b.regel), einheitId: eid, von: f.datum, bis: f.datum, anzahl: 0 };
      if (f.datum < g.von) g.von = f.datum;
      if (f.datum > g.bis) g.bis = f.datum;
      g.anzahl++;
      gruppen.set(k, g);
    }
  }
  return { warnungen: offen.slice(0, 200), sammelVorschlag: [...gruppen.values()] };
}

/** Kompatibel zu WP-11: nur der Grund einer Absage (sperrend), sonst null. */
export function abweichungenSchutzPruefen(altM, neuM, heute) {
  const r = fachpruefungUebermittlung(altM, neuM, heute);
  return r && r.sperre ? r.sperre : null;
}
