/* ==========================================================================
   HILFE-SUCHE (WP-I23, F9) — deterministisch, ohne Netz, ohne Modell

   BM25 über den Hilfekorpus (korpus.mjs). Kein Embedding-Dienst, kein
   Zufall, keine Uhr: dieselbe Frage über denselben Korpus gibt immer dieselbe
   Reihenfolge (Gleichstand: nach Kennung). Der Korpus wird VOR dem Suchen auf
   die Rolle gefiltert; die Kennzahlen (Dokumentlängen, Häufigkeiten) stammen
   nur aus den Texten, die die Rolle sehen darf — ein Planung-Text beeinflusst
   die Ergebnisse einer Beschäftigten nicht einmal über die Gewichtung.

   Die Frage ist Eingabe einer Person und kann Personendaten tragen. Dieses
   Modul speichert sie nicht, protokolliert sie nicht und gibt sie nirgends hin;
   `frageBereinigen` entfernt offensichtliche Kontaktdaten und Kontonummern, bevor
   die Frage irgendwo weiterverwendet wird (auch vor dem Gateway).
   ========================================================================== */

import { fremdtextBereinigen } from "../kapsel.mjs";
import { sperrlisteBilden, textPruefen } from "../leckpruefung.mjs";
import { SYNONYM_GRUPPEN } from "./synonyme.mjs";

/** Grenzen der Frage in Zeichen (nach dem Bereinigen gemessen wird die Roheingabe). */
export const FRAGE_MIN = 3;
export const FRAGE_MAX = 300;
/** So viele Texte höchstens als Treffer, und ab welchem Wert überhaupt. */
export const TREFFER_MAX = 3;
const MINDEST_ANTEIL = 0.35;
const K1 = 1.2;
const B = 0.75;
const GEWICHT_TITEL = 3;
const GEWICHT_SCHLAGWORTE = 2;

const STOPP = new Set(`aber alle als am an auch auf aus bei bin bis bitte da dann das dass dem den der des die dies diese
  dieser doch du ein eine einem einen einer eines er es fuer hab habe haben hat ich ihr im in ist ja kann kein keine man mein
  meine mich mir mit muss nach nicht noch nur oder ob sich sie sind so um und uns unter von vor was wann war wie wir wird wo
  wollen wuerde zu zum zur ueber`.split(/\s+/));

/** Umlaute und ß falten (ä → ae, wie die Schreibweise ohne Umlaut; „Lücke“ und „luecke“ sind dasselbe Wort), klein schreiben, nur Buchstaben und Ziffern. */
function falten(s) {
  return String(s).normalize("NFC").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

/** Grobe Stammbildung für deutsche Beugung und Zusammensetzung: eine Endung weg (wenn mindestens vier Buchstaben
    bleiben), dann höchstens die ersten fünf Buchstaben — so treffen „stemple“ und „stempeln“, „freigeben“ und
    „Freigabe“, „Antrag“ und „Anträge“ aufeinander. Ungenau, aber stabil und ohne Wörterbuch. */
function stamm(w) {
  for (const e of ["ungen", "ung", "ern", "en", "er", "es", "e", "n", "s"])
    if (w.length - e.length >= 4 && w.endsWith(e)) { w = w.slice(0, -e.length); break; }
  return w.slice(0, 5);
}

/** @returns {string[]} Wortstämme ohne Füllwörter. */
export function woerter(text) {
  const aus = [];
  for (const w of falten(text).split(" ")) {
    if (!w || w.length < 2 || STOPP.has(w)) continue;
    aus.push(stamm(w));
  }
  return aus;
}

/** Die Gruppen als Stämme, einmal gefaltet. */
const GRUPPEN_STAEMME = SYNONYM_GRUPPEN.map((g) => [...new Set(g.flatMap((w) => woerter(w)))]);

/** Gewicht eines Worts, das nur über die Gleichbedeutungsgruppen dazukommt (die Wörter der Frage selbst zählen 1). */
export const GEWICHT_SYNONYM = 0.35;

/**
 * Die Suchwörter einer Frage mit Gewicht: ihre Stämme (Gewicht 1) und, je getroffener Gruppe, die Stämme der
 * gleichbedeutenden Wörter (synonyme.mjs, Gewicht GEWICHT_SYNONYM). Fest und ohne Zufall. Die erweiterten Wörter
 * stützen einen Treffer, verdrängen aber nie die Wörter der Frage selbst.
 * @param {string} frage
 * @returns {Map<string, number>}
 */
export function suchwoerter(frage) {
  const q = new Set(woerter(frage));
  const aus = new Map([...q].map((w) => [w, 1]));
  for (const g of GRUPPEN_STAEMME) if (g.some((w) => q.has(w))) for (const w of g) if (!aus.has(w)) aus.set(w, GEWICHT_SYNONYM);
  return aus;
}

/* --- Frage bereinigen ----------------------------------------------------- */
const MAIL = /[^\s@<>]{1,64}@[^\s@<>]{1,200}\.[A-Za-z]{2,24}/g;
/* Verschleierte Adressen: "max (at) beispiel (punkt) de", "max[at]beispiel.de", "max at beispiel dot de". */
const MAIL_VERSCHLEIERT = /[^\s@<>()[\]{}]{1,64}\s*[([{]\s*(?:at|ät)\s*[)\]}]\s*[^\s@<>]{1,60}?(?:\s*[([{]\s*(?:punkt|dot)\s*[)\]}]\s*|\.)[A-Za-z]{2,24}/gi;
const MAIL_WORTE = /[^\s@<>()[\]{}]{1,64}\s+at\s+[^\s@<>]{1,60}?\s+(?:punkt|dot)\s+[A-Za-z]{2,24}/gi;
const IBAN = /\b[A-Za-z]{2}\d{2}(?:[ ]?[A-Za-z0-9]{4}){3,7}(?:[ ]?[A-Za-z0-9]{1,4})?\b/g;
const TELEFON = /(?:\+|00)?\d[\d ()/.-]{5,24}\d/g;
export const ENTFERNT = "[entfernt]";

/**
 * Entfernt Steuerzeichen, E-Mail-Adressen, IBAN und Telefonnummern.
 * @param {string} roh
 * @returns {{ text: string, entfernt: boolean }}
 */
export function frageBereinigen(roh) {
  /* Steuerzeichen, Tag- und Trennerfolgen raus (derselbe Weg wie für jeden Fremdtext, kapsel.mjs). */
  /* NFKC zuerst: Ziffern, Klammern und @ in Vollbreite werden zu ASCII, bevor die Muster greifen. */
  let t = fremdtextBereinigen(String(roh).normalize("NFKC"));
  const vorher = t;
  t = t.replace(MAIL, ENTFERNT).replace(MAIL_VERSCHLEIERT, ENTFERNT).replace(MAIL_WORTE, ENTFERNT).replace(IBAN, ENTFERNT);
  /* Telefon: nur, was nach einer Nummer aussieht (mindestens neun Ziffern, oder mit +/00 und sieben) —
     ein Datum wie 01.12.2026 oder ein Zeitraum bleibt stehen. */
  t = t.replace(TELEFON, (m) => {
    const ziffern = m.replace(/\D/g, "").length;
    return ziffern >= 9 || (/^(\+|00)/.test(m) && ziffern >= 7) ? ENTFERNT : m;
  });
  return { text: t.replace(/\s+/g, " ").trim(), entfernt: t !== vorher };
}

/* --- Suche ---------------------------------------------------------------- */
/**
 * @param {string} frage        bereits bereinigt
 * @param {readonly { id: string, titel: string, text: string, schlagworte: string }[]} korpus   bereits auf die Rolle gefiltert
 * @param {number} [max]
 * @returns {{ id: string, punkte: number }[]}   absteigend nach Punkten, bei Gleichstand nach Kennung
 */
export function suchen(frage, korpus, max = TREFFER_MAX) {
  const q = suchwoerter(frage);
  if (!q.size || !korpus.length) return [];
  const dokumente = korpus.map((t) => {
    const w = [];
    for (let i = 0; i < GEWICHT_TITEL; i++) w.push(...woerter(t.titel));
    for (let i = 0; i < GEWICHT_SCHLAGWORTE; i++) w.push(...woerter(t.schlagworte));
    w.push(...woerter(t.text));
    const h = new Map();
    for (const x of w) h.set(x, (h.get(x) || 0) + 1);
    return { id: t.id, laenge: w.length, h };
  });
  const mittel = dokumente.reduce((a, d) => a + d.laenge, 0) / dokumente.length || 1;
  const n = dokumente.length;
  const ergebnis = [];
  for (const d of dokumente) {
    let punkte = 0;
    for (const [wort, gewicht] of q) {
      const f = d.h.get(wort) || 0;
      if (!f) continue;
      const df = dokumente.filter((x) => x.h.has(wort)).length;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      punkte += gewicht * idf * ((f * (K1 + 1)) / (f + K1 * (1 - B + B * (d.laenge / mittel))));
    }
    if (punkte > 0) ergebnis.push({ id: d.id, punkte: Math.round(punkte * 1e6) / 1e6 });
  }
  ergebnis.sort((a, b) => b.punkte - a.punkte || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const grenze = ergebnis.length ? ergebnis[0].punkte * MINDEST_ANTEIL : 0;
  return ergebnis.filter((e) => e.punkte >= grenze).slice(0, max);
}

/* --- Gesundheitsangaben in der Frage ------------------------------------- */
/** Zusätzlich zur Wortliste der Leck-Prüfung (leckpruefung.mjs, Kategorie GESUNDHEIT) einige häufige Krankheitswörter. */
const GESUNDHEIT_PLUS = ["diabet", "epilep", "asthma", "migraen", "rheuma", "blutdruck", "grippe", "erkaeltung", "fieber", "schmerz", "therapie"];
let leereSperrliste = null;
/**
 * Berührt die Frage ein Gesundheitsthema? Dann geht sie nie an ein Modell (die Hilfetexte werden trotzdem gezeigt).
 * Nutzt dieselbe Wortliste wie die Leck-Prüfung des Gateways; im Zweifel (Fehler) gilt: ja.
 * @param {string} text
 */
export function frageGesundheit(text) {
  try {
    if (!leereSperrliste) leereSperrliste = sperrlisteBilden({ id: "hilfe", name: "", personen: [], einheiten: [], dienstarten: [] }, { raum: "hilfe" });
    if (textPruefen(text, leereSperrliste).befunde.some((b) => b.kategorie === "GESUNDHEIT")) return true;
    const f = falten(text).replace(/ /g, "");
    return GESUNDHEIT_PLUS.some((s) => f.includes(s));
  } catch { return true; }
}
