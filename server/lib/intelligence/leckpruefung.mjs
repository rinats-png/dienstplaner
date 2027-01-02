/* ==========================================================================
   INTELLIGENCE — LECK-PRÜFUNG DES FAKTENPAKETS (WP-I11), FAIL CLOSED

   Letzte Schranke vor dem Modell. Das Faktenpaket ist durch Feldkatalog,
   Positivliste und Schema schon eng; diese Prüfung geht trotzdem jeden
   Schlüssel und jeden Wert durch und verwirft das ganze Paket bei Verdacht:

   - Sperrliste des Betriebs (serverseitig aus dem ROHEN Betrieb gebildet,
     nicht aus der Rollensicht — auch Namen, die die Rolle nicht sieht):
     Vor-/Nachnamen, Kürzel, Kennungen, Kontaktdaten, Personalnummern,
     Geburtsdaten, Raum, Betrieb, Namen von Einheiten, Standorten, Objekten.
     Abgleich nach Normalisierung (NFKC, Doppelgänger anderer Schriften auf
     Latein, Kleinschreibung, Umlaute ä→ae, ß→ss, Akzente weg, Trennzeichen
     weg; Buchstaben jeder Schrift bleiben): ab vier Zeichen als
     Teilzeichenfolge, kürzer als Wortanfang mit höchstens zwei angehängten
     Buchstaben. Umlautnamen stehen in beiden Schreibweisen (ae und a) in der
     Sperrliste. Ein Eintrag, der leer normalisiert, ist ein Verdacht.
   - Schrift: Text oder Kennung mit Zeichen außerhalb Latin/Latin-1 (außer
     deutscher Typografie) → SCHRIFT.
   - Muster: E-Mail, Telefon, Adressen mit Schema (http, webcal, mailto,
     tel), IBAN, Koordinaten (auch Dezimalkomma), Geburtsdatum auch als
     TT.MM.JJ(JJ), Zugangscodes/Token, Dritte mit Anrede und Namen,
     Gesundheits- und Schutzbegriffe (Krankheit, Krankenhaus, Krebs, Reha,
     AU, Diagnose, Schwangerschaft, Mutterschutz, Schwerbehinderung, GdB,
     Minderjährigkeit, Einwilligung …). Alle Muster laufen linear (kein
     quadratisches Zurückgehen bei langen Läufen).
   - Struktur: verbotene Feldnamen an jeder Stelle (vorname, email, notiz,
     grund, mutterschutz, raum, aliasKarte …), nur einfache Objekte.

   Fail closed: Fehlt die Sperrliste oder wirft die Prüfung, ist das
   Ergebnis „nicht ok". Befunde nennen Kategorie und Pfad, nie den Wert.

   Grenzen (bewusst, siehe docs/intelligence/FAKTENPAKET.md): Verfremdungen
   wie „M3yer“ oder Namen in Bildern erkennt keine Mustersuche. Deshalb ist
   die Prüfung nur die letzte von vier Schranken (Katalog, Positivliste,
   Schema, Leck-Prüfung), nicht die einzige.
   ========================================================================== */

import { ZUSTAENDE, FAKT_ARTEN, EINHEITEN, PRUEFSTATUS, FUNKTIONEN_IDS, SCHEMA_VERSION } from "./schemas.mjs";
import { FELDNAMEN } from "./felder.mjs";

export const LECK_KATEGORIEN = Object.freeze(["KLARNAME", "BEZEICHNUNG", "KENNUNG_ROH", "KONTAKT", "IBAN", "GESUNDHEIT",
  "GEO", "ZUGANG", "RAUM", "FELD_VERBOTEN", "PERSONALNUMMER", "GEBURTSDATUM", "SPERRLISTE_FEHLT", "SPERRLISTE_LUECKE",
  "SCHRIFT", "DRITTE", "STRUKTUR"]);

/* ------------------------------------------------------------------------
   NORMALISIERUNG
   ------------------------------------------------------------------------ */
/** Doppelgänger (Review F2): Zeichen anderer Schriften und lateinische
    Sonderformen, die wie ein lateinischer Buchstabe aussehen, werden vor dem
    Abgleich auf diesen gebracht („Wеberknecht“ mit kyrillischem е →
    „weberknecht“). Kleine, eingebaute Tabelle, keine Abhängigkeit; Text mit
    fremder Schrift wird zusätzlich als SCHRIFT verworfen. */
const DOPPELGAENGER = new Map(Object.entries({
  /* Kyrillisch */
  "А": "A", "а": "a", "В": "B", "Е": "E", "е": "e", "Ё": "E", "ё": "e", "К": "K", "к": "k", "М": "M", "Н": "H", "О": "O",
  "о": "o", "Р": "P", "р": "p", "С": "C", "с": "c", "Т": "T", "У": "Y", "у": "y", "Х": "X", "х": "x", "Ѕ": "S", "ѕ": "s",
  "І": "I", "і": "i", "Ї": "I", "ї": "i", "Ј": "J", "ј": "j", "Ԁ": "D", "ԁ": "d", "Һ": "H", "һ": "h", "Ԛ": "Q", "ԛ": "q",
  "Ԝ": "W", "ԝ": "w", "Ү": "Y", "ү": "y", "Ӏ": "I", "ӏ": "l",
  /* Griechisch */
  "Α": "A", "α": "a", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "ι": "i", "Κ": "K", "κ": "k", "Μ": "M", "Ν": "N",
  "ν": "v", "Ο": "O", "ο": "o", "Ρ": "P", "ρ": "p", "Τ": "T", "Υ": "Y", "υ": "u", "Χ": "X", "χ": "x", "Ϲ": "C", "ϲ": "c",
  /* Lateinische Sonderformen ohne Zerlegung */
  "ı": "i", "ł": "l", "Ł": "L", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D", "ð": "d", "Ð": "D", "ħ": "h", "Ħ": "H", "ŀ": "l",
  "Ŀ": "L", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "þ": "th", "Þ": "TH", "ſ": "s", "ɑ": "a", "ɡ": "g", "ŋ": "n",
  "ĸ": "k",
}));
const UMLAUT_LANG = { ä: "ae", ö: "oe", ü: "ue" };
const UMLAUT_KURZ = { ä: "a", ö: "o", ü: "u" };

/**
 * Kleinschreibung, Doppelgänger auf Latein, Umlaute ausgeschrieben, Akzente
 * weg, alles außer Buchstaben und Ziffern (jeder Schrift) zu Leerzeichen.
 * Zuerst NFKC (Review F3: ein in NFD gespeichertes „Müller“ ergibt sonst
 * „muller“; Vollbreite und mathematische Buchstaben werden zu Latein).
 * @param {unknown} s
 * @param {{ umlautKurz?: boolean }} [o] umlautKurz: ä → a statt ae (zweite Schreibweise der Sperrliste)
 */
export function normalisieren(s, o = {}) {
  /* Formatzeichen (Cf: weiches Trennzeichen U+00AD, Nullbreiten-Zeichen U+200B–U+200F, U+2060, U+FEFF …)
     sind unsichtbar und würden einen Namen zerreißen („T-U+00AD-im“): vor allem anderen entfernen. */
  const t = [...String(s).replace(/\p{Cf}+/gu, "").normalize("NFKC")].map((c) => DOPPELGAENGER.get(c) ?? c).join("").toLowerCase();
  const um = o.umlautKurz ? UMLAUT_KURZ : UMLAUT_LANG;
  return t.replace(/[äöü]/g, (c) => um[c]).replace(/ß/g, "ss")
    .normalize("NFKD").replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Zeichen außerhalb von Latin/Latin-1/Latin Extended-A (inkl. deutschem Groß-ẞ
    U+1E9E, nach NFC) — außer üblicher deutscher Typografie (Anführungen, Striche,
    Auslassung, Euro). Steuerzeichen C1 (U+0080–U+009F) zählen als fremd. Fail
    closed: kyrillische, griechische, arabische, CJK-, Vollbreiten-, mathematische
    Zeichen, BiDi-Steuerzeichen und Emoji verwerfen das Paket (Review F2). */
const TYPOGRAFIE = new Set([0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015, 0x2018, 0x2019, 0x201a, 0x201b, 0x201c, 0x201d,
  0x201e, 0x201f, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2032, 0x2033, 0x202f, 0x20ac, 0x2212]);
function fremdeSchrift(s) {
  for (const c of s.normalize("NFC")) {
    const cp = /** @type {number} */ (c.codePointAt(0));
    if (cp <= 0x7f || (cp >= 0xa0 && cp <= 0x17f) || cp === 0x1e9e || TYPOGRAFIE.has(cp)) continue;
    return true;
  }
  return false;
}
const kompakt = (n) => n.replace(/ /g, "");
const ziffern = (s) => String(s).replace(/\D+/g, "");

/* ------------------------------------------------------------------------
   SPERRLISTE AUS DEM ROHEN BETRIEB
   ------------------------------------------------------------------------ */
const MARKE = Symbol("sperrliste");
const GATTUNG = new Set(["haus", "station", "wohnbereich", "bereich", "team", "gruppe", "seniorenheim", "pflegeheim", "altenheim",
  "klinik", "klinikum", "krankenhaus", "praxis", "filiale", "abteilung", "springer", "standort", "einheit", "zentrale",
  "buero", "lager", "kueche", "verwaltung", "wohngruppe", "tagespflege", "ambulant", "ambulanter", "dienst", "pflegedienst",
  "markt", "restaurant", "betrieb", "gmbh", "ggmbh", "stiftung"]);
const NAMENSFELDER = ["vorname", "nachname", "name", "kuerzel", "kurz", "kurzname", "rufname", "geburtsname", "anzeigename"];
const KONTAKTFELDER = ["email", "emailVorher", "emailGeaendert", "telefon", "mobil", "handy", "telefonPrivat"];
const TIEFE_TEXTE = ["anschrift", "notfallkontakt", "notfall", "adresse"];
const NOTFALL_STOPPWORT = new Set(["ehefrau", "ehemann", "ehepartner", "ehepartnerin", "partner", "partnerin",
  "lebensgefaehrte", "lebensgefaehrtin", "lebensgefahrte", "lebensgefahrtin", "mutter", "vater", "eltern", "sohn",
  "tochter", "kind", "kinder", "bruder", "schwester", "geschwister", "oma", "opa", "onkel", "tante", "nachbar",
  "nachbarin", "freund", "freundin", "betreuer", "betreuerin", "vormund", "angehoerige", "angehoeriger", "angehoerigen",
  "angehorige", "angehoriger", "angehorigen", "tel", "telefon", "mobil", "handy", "privat", "arbeit", "dienstlich",
  "festnetz", "nummer", "notfall", "notfallkontakt", "kontakt", "anschrift", "adresse", "strasse", "str", "weg", "platz",
  "allee", "gasse", "ring", "damm", "ufer", "wohnung", "etage", "stock", "links", "rechts", "mitte", "nord", "sued",
  "sud", "ost", "west", "stadt", "ort", "plz", "und", "oder", "nur", "bei", "von", "aus", "mit", "fuer", "fur", "ueber",
  "uber", "unter", "nach", "vor", "bis", "seit", "abends", "morgens", "tagsueber", "tagsuber", "nachts", "immer",
  "bitte", "anrufen", "erreichen", "erreichbar", "frau", "herr", "herrn", "intern", "extern", "buro"]);
const NOTFALL_NICHT_NAME = new Set(["adresse", "anschrift", "strasse", "plz", "ort", "telefon", "mobil", "handy",
  "telefonprivat", "email", "mail"]);
const NUMMERNFELDER = ["personalnummer", "steuerId", "sozialversicherung", "iban"];
const DATUMSFELDER = ["geburtsdatum", "geburtstag"];
const liste = (w) => (Array.isArray(w) ? w : []);

function texteIn(w, aus, tiefe = 0) {
  if (tiefe > 4 || w === null || w === undefined) return;
  if (typeof w === "string" || typeof w === "number") { aus.push(String(w)); return; }
  if (Array.isArray(w)) { for (const x of w) texteIn(x, aus, tiefe + 1); return; }
  if (typeof w === "object") for (const v of Object.values(w)) texteIn(v, aus, tiefe + 1);
}

function notfallNamenTexte(w, aus, tiefe = 0) {
  if (tiefe > 4 || w === null || w === undefined) return;
  if (typeof w === "string") { aus.push(w); return; }
  if (Array.isArray(w)) { for (const x of w) notfallNamenTexte(x, aus, tiefe + 1); return; }
  if (typeof w === "object") {
    for (const [k, v] of Object.entries(w)) {
      if (!NOTFALL_NICHT_NAME.has(k.toLowerCase())) notfallNamenTexte(v, aus, tiefe + 1);
    }
  }
}

/**
 * Die Sperrliste eines Betriebs — aus dem gespeicherten (rohen) Betrieb,
 * nicht aus der Sicht. Bleibt im Server; enthält Klartext und geht nie in
 * ein Paket, ein Protokoll oder eine Antwort.
 * @param {any} betrieb roher Betrieb (mandanten[i])
 * @param {{ raum: string }} o
 */
export function sperrlisteBilden(betrieb, { raum }) {
  const namen = new Set();          // normalisiert, ein Eintrag je Namensteil und je Vollname
  const eigenePersonenNamen = new Set(); // ausschließlich eigene Betriebspersonen (NAMENSFELDER + Vollname)
  const notfallKandidaten = new Set();
  const bezeichnungen = new Set();  // Einheiten, Standorte, Objekte
  const raumTexte = new Set();      // Raum, Betrieb
  const kontakte = new Set();       // normalisiert-kompakt (E-Mail, Anschrift)
  const telefone = new Set();       // nur Ziffern
  const nummern = new Set();        // Personalnummer u. a. (Ziffern/kompakt)
  const daten = new Set();          // Geburtsdaten (JJJJ-MM-TT)
  const personIds = new Set();
  const sonstIds = new Set();
  const gesundheitsDienste = new Set(); // Dienstart-IDs/-Kürzel, die Krankheit/Schutz verraten
  /* Ein Eintrag, der nach der Normalisierung leer ist (nur Zeichen ohne
     Buchstabe/Ziffer), kann nichts schützen: Verdacht statt Lücke (Review F2). */
  let luecke = false;
  const leerVerdacht = (s, n) => { if (!n && String(s).trim()) luecke = true; };
  /* Beide Schreibweisen der Umlaute (Review F3): „Schäfer“ sperrt
     „schaefer“ und „schafer“. */
  const nameDazu = (s, istEigenPerson = false) => {
    const varianten = [normalisieren(s), normalisieren(s, { umlautKurz: true })];
    leerVerdacht(s, varianten[0]);
    for (const n of varianten) {
      if (!n) continue;
      namen.add(n);
      if (istEigenPerson) eigenePersonenNamen.add(n);
      for (const t of n.split(" ")) if (t) {
        namen.add(t);
        if (istEigenPerson) eigenePersonenNamen.add(t);
      }
    }
  };
  for (const p of liste(betrieb && betrieb.personen)) {
    if (!p || typeof p !== "object") continue;
    for (const f of NAMENSFELDER) if (typeof p[f] === "string") nameDazu(p[f], true);
    if (typeof p.vorname === "string" && typeof p.nachname === "string") nameDazu(`${p.vorname} ${p.nachname}`, true);
    for (const f of KONTAKTFELDER) {
      if (typeof p[f] !== "string" || !p[f]) continue;
      if (p[f].includes("@")) {
        kontakte.add(kompakt(normalisieren(p[f])));
        for (const t of normalisieren(p[f].split("@")[0]).split(" ")) if (t.length >= 4) namen.add(t);
      } else if (ziffern(p[f]).length >= 6) telefone.add(ziffern(p[f]));
    }
    for (const f of TIEFE_TEXTE) {
      const t = [];
      texteIn(p[f], t);
      for (const x of t) {
        const n = normalisieren(x);
        if (n.length >= 4) kontakte.add(kompakt(n));
        const ohneKlammer = normalisieren(String(x).replace(/\([^)]*\)/g, " "));
        if (ohneKlammer.length >= 4) kontakte.add(kompakt(ohneKlammer));
        if (ziffern(x).length >= 6) telefone.add(ziffern(x));
      }
      if (f === "notfallkontakt" || f === "notfall") {
        const nt = [];
        notfallNamenTexte(p[f], nt);
        for (const x of nt) {
          for (const n of [normalisieren(x), normalisieren(x, { umlautKurz: true })]) {
            for (const w of n.split(" ")) {
              if (w.length >= 3 && !/\d/.test(w) && !GATTUNG.has(w) && !NOTFALL_STOPPWORT.has(w)) {
                namen.add(w);
                notfallKandidaten.add(w);
              }
            }
          }
        }
      }
    }
    for (const f of NUMMERNFELDER) if (p[f] !== undefined && p[f] !== null && String(p[f]).trim()) {
      const z = kompakt(normalisieren(p[f]));
      if (z.length >= 3) nummern.add(z);
    }
    for (const f of DATUMSFELDER) if (typeof p[f] === "string" && /^\d{4}-\d{2}-\d{2}/.test(p[f])) daten.add(p[f].slice(0, 10));
    if (p.id !== undefined && p.id !== null && String(p.id)) personIds.add(normalisieren(p.id));
  }
  const dritteNamen = new Set();
  for (const w of notfallKandidaten) {
    if (!eigenePersonenNamen.has(w)) dritteNamen.add(w);
  }
  for (const d of liste(betrieb && betrieb.dienstarten)) {
    if (!d || typeof d !== "object") continue;
    const dName = typeof d.name === "string" ? d.name : "";
    const trifft = (d.id !== undefined && d.id !== null && istKrankheitsDienstartKuerzel(d.id, null, dName))
      || (typeof d.kurz === "string" && istKrankheitsDienstartKuerzel(d.kurz, null, dName));
    if (trifft) {
      if (d.id !== undefined && d.id !== null) {
        const nid = normalisieren(d.id);
        if (nid) gesundheitsDienste.add(nid);
      }
      if (typeof d.kurz === "string") {
        const nkurz = normalisieren(d.kurz);
        if (nkurz) gesundheitsDienste.add(nkurz);
      }
    }
  }
  /* Bezeichnungen: der ganze Name und jedes markante Wort daraus („Lindenhof"
     aus „Wohnbereich Lindenhof"); Gattungswörter wie „Haus" oder „Station"
     allein sind kein Hinweis auf einen bestimmten Ort. */
  const bezeichnungDazu = (menge, s) => {
    const varianten = [normalisieren(s), normalisieren(s, { umlautKurz: true })];
    leerVerdacht(s, varianten[0]);
    for (const n of varianten) {
      if (n.length < 2) continue;
      menge.add(n);
      for (const t of n.split(" ")) if (t.length >= 5 && !GATTUNG.has(t) && !/^\d+$/.test(t)) menge.add(t);
    }
  };
  for (const feld of ["einheiten", "standorte", "objekte", "einsatzorte"]) {
    for (const e of liste(betrieb && betrieb[feld])) {
      if (!e || typeof e !== "object") continue;
      if (typeof e.name === "string") bezeichnungDazu(bezeichnungen, e.name);
      if (e.id !== undefined && e.id !== null && normalisieren(e.id).length >= 3) sonstIds.add(normalisieren(e.id));
    }
  }
  for (const s of [raum, betrieb && betrieb.id, betrieb && betrieb.name, betrieb && betrieb.kontaktName, betrieb && betrieb.raum]) {
    if (typeof s === "string") bezeichnungDazu(raumTexte, s);
  }
  const t = [];
  texteIn(betrieb && betrieb.anschrift, t);
  for (const x of t) if (normalisieren(x).length >= 4) kontakte.add(kompakt(normalisieren(x)));
  const mitKompakt = (menge) => Object.freeze([...menge].filter(Boolean).map((e) => Object.freeze([e, kompakt(e)])));
  return Object.freeze({ [MARKE]: true, luecke, namen, bezeichnungen, raumTexte, kontakte, telefone, nummern, daten, personIds, sonstIds,
    gesundheitsDienste,
    namenK: mitKompakt(namen), bezeichnungenK: mitKompakt(bezeichnungen), raumTexteK: mitKompakt(raumTexte),
    dritteNamenK: mitKompakt(dritteNamen) });
}

/* ------------------------------------------------------------------------
   MUSTER
   ------------------------------------------------------------------------ */
const GESUNDHEIT_WORT = new Set(["krank", "kranke", "kranker", "krankheit", "krankheiten", "krankmeldung", "krankgemeldet",
  "krankgeschrieben", "au", "aub", "erkrankt", "erkrankung", "diagnose", "diagnosen", "arzt", "aerztin", "aerztlich",
  "arzttermin", "arztbesuch", "attest", "kur", "bem", "schwanger", "schwangere", "schwangerschaft", "mutterschutz",
  "muschg", "beschaeftigungsverbot", "stillzeit", "stillend", "entbindung", "elternzeit", "pflegezeit",
  "familienpflegezeit", "schwerbehindert", "schwerbehinderte", "schwerbehinderung", "gdb", "behinderung", "behindert",
  "minderjaehrig", "minderjaehrige", "jugendlich", "jugendliche", "jarbschg", "einwilligung", "einwilligungen",
  "gesundheitlich", "gesundheitszustand", "gesundheitsdaten", "psychisch", "depression", "burnout", "infektion",
  "covid", "corona", "impfung", "impfstatus", "masern", "masernschutz", "ifsg", "operation", "unfall", "verletzung",
  "sucht", "allergie", "wiedereingliederung", "arbeitsunfaehig", "arbeitsunfaehigkeit"]);
const GESUNDHEIT_STAMM = ["krankmeld", "krankgeschrieb", "krankgemeld", "krankheit", "arbeitsunfaehig", "erkrank", "diagnos",
  "schwanger", "mutterschutz", "muschg", "beschaeftigungsverbot", "schwerbehind", "wiedereingliederung", "minderjaehrig",
  "jarbschg", "sgbix", "einwilligung", "gesundheitszustand", "gesundheitsdaten", "gesundheitlich", "arztbesuch",
  "arzttermin", "aerztlich", "attest", "entbindung", "stillzeit", "elternzeit", "pflegezeit", "depression", "burnout",
  "impfstatus", "masernschutz", "hamburgermodell",
  /* Nachtrag Review F7 */
  "kranken", "krebs", "rehabilit", "klinik", "insulin", "chemotherap", "dialys", "demenz", "onkolog", "psychiatr",
  "psychotherap", "medikament", "tumor", "fehlgeburt"];
/* Zusätzliche Wörter (Review F7) — nur als ganzes Wort, weil zu kurz für einen Wortstamm. */
for (const w of ["reha", "kur", "chemo", "hiv", "aids", "dement"]) GESUNDHEIT_WORT.add(w);
/* Berufsbezeichnungen mit „kranken…“ sind keine Gesundheitsangabe über eine
   Person (Qualifikation „Gesundheits- und Krankenpfleger“). Sie werden vor
   dem Stammvergleich aus dem kompakten Text genommen — nur sie. */
const BERUF_AUSNAHME = /(?:kinder)?krankenpfleg(?:er|erin|erinnen|ehelfer|ehelferin|ehilfe|e)?/g;

/** Dienstart-Kürzel, die im Klarnamen-Modus Krankheit, Arbeitsunfähigkeit oder
    Schutzmerkmale verraten (KN-1). Werden weder übermittelt noch durchgelassen. */
export const KRANKHEITS_DIENSTART_KUERZEL = Object.freeze(new Set([
  "K", "KK", "KG", "KR", "KRK", "KZH", "KKIND", "KINDK", "KGG",
  "AU", "AUB", "BV", "MS", "MU", "MUSCHG", "MUTT",
  "REHA", "KUR", "BEM", "ATT", "WIED", "WIEDER",
  "KRANK", "KRANKHEIT", "KRANKMELDUNG", "SCHWANGER", "SCHWANGERSCHAFT",
  "MUTTERSCHUTZ", "BESCHAEFTIGUNGSVERBOT", "ARBEITSUNFAEHIG", "ARBEITSUNFAEHIGKEIT",
  "UNFALL", "BG", "SB", "GDB", "SGBIX",
]));
const DIENST_GESUNDHEIT_KONTEXT = /(?<![\p{L}])(?:dienst|schicht|dienstart|k[üu]rzel)\s*[:=-]?\s*(?:k|kk|kg|kr|krk|kzh|kkind|kindk|kgg|au|aub|bv|ms|mu|muschg|reha|kur|bem|att|wied)\b/iu;
const DIENST_FELDER_WERT = new Set(["schicht.dienst", "zyklus.tag"]);
const DIENST_FELDER_REF = new Set(["dienstart.beginn", "dienstart.ende", "dienstart.dauer", "besetzung.ist", "besetzung.soll",
  "aenderung.art", "kandidat.zulaessig", "kandidat.spielraum", "kandidat.hinderung", "ruhezeit.ist"]);

function textHatGesundheit(s) {
  const n = normalisieren(s);
  const k = kompakt(n);
  const woerter = n ? n.split(" ") : [];
  const kGesundheit = k.replace(BERUF_AUSNAHME, " ");
  return woerter.some((w) => GESUNDHEIT_WORT.has(w))
    || GESUNDHEIT_STAMM.some((st) => kGesundheit.includes(st))
    || /\bsgb\s+ix\b/.test(n);
}

/**
 * Prüft fail closed, ob eine Dienstart-Kennung, ein Kürzel oder eine
 * Dienstart-Bezeichnung Krankheit, Arbeitsunfähigkeit oder Schutzmerkmale verrät.
 * @param {unknown} wert
 * @param {Set<string> | null} [gesundheitsDienste]
 * @param {string} [dienstartName]
 */
export function istKrankheitsDienstartKuerzel(wert, gesundheitsDienste = null, dienstartName = "") {
  const roh = String(wert ?? "").replace(/\p{Cf}+/gu, "").trim();
  if (roh) {
    const norm = normalisieren(roh);
    if (KRANKHEITS_DIENSTART_KUERZEL.has(roh.toUpperCase()) || (norm && KRANKHEITS_DIENSTART_KUERZEL.has(norm.toUpperCase()))) {
      return true;
    }
    if (gesundheitsDienste instanceof Set && norm && gesundheitsDienste.has(norm)) {
      return true;
    }
    if (roh.length >= 4 && textHatGesundheit(roh)) return true;
  }
  if (typeof dienstartName === "string" && dienstartName.trim() && textHatGesundheit(dienstartName)) {
    return true;
  }
  return false;
}

/* E-Mail (Review F9): vorher /[^\s@]+@[^\s@]+\.[a-z]{2,}/ — quadratische
   Laufzeit bei langen Läufen ohne Leerzeichen vor und nach „@“. Jetzt wird
   die Eingabe vorab zerlegt (Leerraum, dann „@“): gleiche Bedeutung — vor dem
   „@“ mindestens ein Zeichen, dahinter ein Punkt mit zwei Buchstaben —, linear. */
const DOMAIN_ENDE = /.\.[a-z]{2}/i;
const DOMAIN_TOKEN = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?)*\.[a-z]{2,24}$/iu;
const LOKAL_ZEICHEN = /[\p{L}\p{N}]/u;
const KLAMMER_RAND = new Set([..."()<>[]{}\"',;:!?."]);
function istDomainToken(tok) {
  if (tok.length > 260) return false;
  let a = 0, b = tok.length;
  while (a < b && KLAMMER_RAND.has(tok[a]) && tok[a] !== ".") a++;
  while (b > a && KLAMMER_RAND.has(tok[b - 1])) b--;
  const rein = tok.slice(a, b);
  return rein.length >= 4 && rein.length <= 253 && DOMAIN_TOKEN.test(rein);
}
function hatEmail(s) {
  if (!s.includes("@")) return false;
  const teileWs = s.trim().split(/\s+/);
  for (let k = 0; k < teileWs.length; k++) {
    const t = teileWs[k];
    if (!t.includes("@")) continue;
    const teile = t.split("@");
    for (let i = 0; i + 1 < teile.length; i++) if (teile[i].length && DOMAIN_ENDE.test(teile[i + 1])) return true;
    if (t === "@" && k > 0 && k + 1 < teileWs.length && LOKAL_ZEICHEN.test(teileWs[k - 1]) && istDomainToken(teileWs[k + 1])) return true;
    if (t.length > 1 && t.endsWith("@") && k + 1 < teileWs.length && LOKAL_ZEICHEN.test(t.slice(0, -1)) && istDomainToken(teileWs[k + 1])) return true;
    if (t.length > 1 && t.startsWith("@") && k > 0 && LOKAL_ZEICHEN.test(teileWs[k - 1]) && istDomainToken(t.slice(1))) return true;
  }
  return false;
}
/* Datum TT.MM.JJ(JJ) oder TT/MM/JJJJ (Review F7) — gegen die Geburtsdaten der Sperrliste. */
const DATUM_DE = /\b(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})\b/g;
/* Dritte mit Anrede und Namen (Review F7) — Bewohnerinnen, Angehörige, Ärzte. */
const DRITTE = /(?:^|[^\p{L}])(?:Herrn?|Frau|Hr\.|Fr\.|Dr\.|Prof\.|Bewohner(?:in)?|Patient(?:in)?|Klient(?:in)?|Angehörige[rn]?)\s+(?:Dr\.\s+)?[A-ZÄÖÜ][\p{L}'’-]+/u;
const AT_ERSATZ = /[([{]\s*(at|ät)\s*[)\]}]/i;
const SCHEMA_ADRESSE = /\b(https?|webcal|mailto|tel|ftp):|www\./i;
const DATUM_ODER_ZEIT = /(?<!\d)[12]\d{3}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:T[0-2]\d:[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-][0-2]\d:?[0-5]\d)?)?(?!\d)|(?<![:\d])\d{1,3}:[0-5]\d(?::[0-5]\d)?(?![:\d])/g;
const DATUM_DE_KALENDER = /(?<!\d|\d\.|\d[-/])(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.([12]\d{3})(?!\d|\.\d|[-/]\d)/g;
const GEBURTSDATUM_KONTEXT = /(?<![\p{L}])(?:geb\.?|geboren(?:e[rnms]?)?|geburtsdatum|geburtstag|jahrgang|dob)(?![\p{L}])[\s:.,-]{0,12}(?:(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?:[12]\d{3}|\d{2})|[12]\d{3}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))/iu;
const istGueltigesKalenderdatum = (t, m, j) => {
  const iso = `${j}-${m.padStart(2, "0")}-${t.padStart(2, "0")}`;
  const ts = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(ts) && new Date(ts).toISOString().slice(0, 10) === iso;
};
const TELEFON = /(?:\+|\b00)?\d(?:[\s/().:-]?\d){6,}/;
/* Auch mit Dezimalkomma („53,07516 / 8,80777“, Review F7) — disjunkte Trenner-Alternativen ohne ReDoS. */
const GEO_PAAR = /-?\d{1,3}[.,]\d{3,}(?:\s*[,;/]\s*|\s+)-?\d{1,3}[.,]\d{3,}/;
/* \d{1,3} statt \d+: sonst quadratisch auf langen Ziffernläufen (Review F9, Nachmessung). */
const GRAD = /\d{1,3}\s*°/;
const JWT = /eyJ[\w-]{5,}\.[\w-]{5,}/;
const HEX = /\b[0-9a-f]{32,}\b/i;
const SCHLUESSEL_BLOCK = /-----BEGIN|\bbearer\s+\S|\b(sk|pk|rk)[-_][A-Za-z0-9_-]{10,}|\bgh[pousr]_[A-Za-z0-9]{10,}|\bxox[abprs]-/i;
const LAUF = /[A-Za-z0-9+/_=-]{20,}/g;
const IBAN_START = /(?<![A-Za-z0-9])([A-Za-z]{2})(\d{2})([A-Za-z0-9]*)/g;
const IBAN_FOLGE = /^(?:\s*[:./-]\s*|\s+)([A-Za-z0-9]+)(?![A-Za-z0-9])/;
function ziffernAnzahl(t) {
  let n = 0;
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) >= 48 && t.charCodeAt(i) <= 57) n++;
  return n;
}
function hatIban(s) {
  IBAN_START.lastIndex = 0;
  let m;
  while ((m = IBAN_START.exec(s)) !== null) {
    const istGross = m[1] === m[1].toUpperCase();
    const istKlein = m[1] === m[1].toLowerCase();
    if (!istGross && !istKlein) continue;
    const rest0 = m[3];
    if (rest0 && (istGross ? rest0 !== rest0.toUpperCase() : rest0 !== rest0.toLowerCase())) continue;
    let len = 4 + rest0.length;
    let ziff = 2 + ziffernAnzahl(rest0);
    if (len >= 15 && len <= 34 && ziff >= 10) return true;
    if (len > 34) continue;
    let pos = m.index + m[0].length;
    while (len < 34 && pos < s.length) {
      const fm = IBAN_FOLGE.exec(s.slice(pos, pos + 48));
      if (!fm) break;
      const seg = fm[1];
      const segZiff = ziffernAnzahl(seg);
      if (seg.length > 30) break;
      if (istGross ? seg !== seg.toUpperCase() : seg !== seg.toLowerCase()) break;
      if (segZiff === 0 && seg.length > 4) break;
      len += seg.length;
      ziff += segZiff;
      if (len >= 15 && len <= 34 && ziff >= 10) return true;
      pos += fm[0].length;
    }
  }
  return false;
}
const STRASSE_HAUSNR = /(?<![\p{L}\d])(?:[\p{L}][\p{L}-]{1,40}(?:straße|strasse|str\.|gasse|allee|chaussee)|[A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}-]{2,30}[ \t]+(?:Straße|Strasse|Str\.|Allee|Gasse|Chaussee))[ \t]+\d{1,4}[a-zA-Z]?(?![\p{L}\d])/u;
const PLZ_ORT_VORAB = /(?<![\p{L}\d])\d{5}[ \t]+[A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}-]{1,40}(?![\p{L}\d])/u;
const ADRESSE_MIT_PLZ = /(?<![\p{L}\d])([A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}.-]{1,40}(?:[ \t]+[\p{L}.-]{1,30}){0,3})[ \t]+\d{1,4}[a-zA-Z]?(?:[ \t]*[-/][ \t]*\d{1,4}[a-zA-Z]?)?(?:[ \t]*[,;/][ \t]*|[ \t]+)\d{5}[ \t]+([A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}-]{1,40})(?![\p{L}\d])/gu;
const PLZ_VOR_ADRESSE = /(?<![\p{L}\d])\d{5}[ \t]+([A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}-]{1,40})[ \t]*[,;/][ \t]*([A-ZÄÖÜĄĆĘŁŃŚŹŻÇĞİŞ][\p{L}.-]{1,40}(?:[ \t]+[\p{L}.-]{1,30}){0,3})[ \t]+\d{1,4}[a-zA-Z]?(?![\p{L}\d])/gu;
const KEIN_ORT = new Set(["stunden", "minuten", "sekunden", "tage", "tagen", "wochen", "monate", "monaten", "jahre",
  "jahren", "euro", "cent", "prozent", "punkte", "punkten", "dienste", "diensten", "schichten", "personen",
  "mitarbeiter", "stellen", "einheiten", "zeichen", "bytes", "tokens", "credits", "schritte", "zeilen"]);
const KEINE_STRASSE = new Set(["variante", "gruppe", "stufe", "option", "zeile", "spalte", "phase", "runde", "woche",
  "monat", "tag", "block", "teil", "fall", "punkt", "regel", "faktor", "saldo", "konto", "wert", "soll", "ist"]);
function hatStrassenadresse(s) {
  if (STRASSE_HAUSNR.test(s)) return true;
  if (!PLZ_ORT_VORAB.test(s)) return false;
  for (const m of s.matchAll(ADRESSE_MIT_PLZ)) {
    if (!KEIN_ORT.has(m[2].toLowerCase()) && !KEINE_STRASSE.has(m[1].trim().toLowerCase())) return true;
  }
  for (const m of s.matchAll(PLZ_VOR_ADRESSE)) {
    if (!KEIN_ORT.has(m[1].toLowerCase()) && !KEINE_STRASSE.has(m[2].trim().toLowerCase())) return true;
  }
  return false;
}

const VERBOTENE_SCHLUESSEL = new Set(["vorname", "nachname", "name", "kuerzel", "email", "mail", "telefon", "mobil", "handy",
  "anschrift", "adresse", "strasse", "plz", "geburtstag", "geburtsdatum", "personalnummer", "iban", "bic", "steuerid",
  "sozialversicherung", "notiz", "notizen", "bemerkung", "anmerkung", "kommentar", "grund", "begruendung", "diagnose",
  "mutterschutz", "schwerbehindert", "zusatzurlaubsbv", "urlaubvorarbeitgeber", "einwilligungen", "mutterschutzeinwilligungen", "einschraenkungen",
  "planungsregeln", "pushschluessel", "kalendergeheim", "kalenderverweis", "zustellung", "token", "passwort", "code",
  "lat", "lng", "lon", "latitude", "longitude", "koordinaten", "radius", "raum", "betrieb", "mandant", "mandanten",
  "aliaskarte", "karte", "eintraege", "personid", "person", "sitzung", "session", "schluessel"]);

/** Werte, die unser eigenes Vokabular sind (Feldnamen, Arten, Zustände …) — kein Name. */
const VOKABULAR = new Set([...ZUSTAENDE, ...FAKT_ARTEN, ...EINHEITEN, ...PRUEFSTATUS, ...FELDNAMEN, ...FUNKTIONEN_IDS,
  SCHEMA_VERSION]);

function textBefunde(s, sp, befunde, pfad, opt = {}) {
  const add = (k) => { if (!befunde.some((b) => b.kategorie === k && b.pfad === pfad)) befunde.push({ kategorie: k, pfad }); };
  const roh = s.replace(/\p{Cf}+/gu, "");
  const n = normalisieren(s);
  const k = kompakt(n);
  const woerter = n ? n.split(" ") : [];
  const wortSet = new Set(woerter);

  /* Kontakt, Zugang, Geo, IBAN — auf dem von Formatzeichen (\p{Cf}, z. B. U+00AD) bereinigten Rohtext. */
  if (hatEmail(roh) || AT_ERSATZ.test(roh) || SCHEMA_ADRESSE.test(roh) || hatStrassenadresse(roh)) add("KONTAKT");
  const ohneDatum = roh.replace(DATUM_ODER_ZEIT, " ")
    .replace(DATUM_DE_KALENDER, (treffer, tt, mm, jj) => (istGueltigesKalenderdatum(tt, mm, jj) ? " " : treffer));
  if (TELEFON.test(ohneDatum)) add("KONTAKT");
  if (hatIban(ohneDatum)) add("IBAN");
  if (GEO_PAAR.test(roh) || GRAD.test(roh)) add("GEO");
  if (JWT.test(roh) || HEX.test(roh) || SCHLUESSEL_BLOCK.test(roh)) add("ZUGANG");
  for (const lauf of roh.match(LAUF) || []) {
    const z = (lauf.match(/\d/g) || []).length;
    const b = (lauf.match(/[A-Za-z]/g) || []).length;
    if (z >= 3 && b >= 3) { add("ZUGANG"); break; }
  }

  /* Fremde Schrift (Review F2): auf dem ungefilterten Text s prüfen (damit z. B. \u200B weiter SCHRIFT meldet). */
  if (fremdeSchrift(s)) add("SCHRIFT");
  /* Dritte mit Anrede und Namen (Review F7) — Großschreibung zählt, weiche Trennzeichen vorher entfernt. */
  if (DRITTE.test(roh)) add("DRITTE");

  /* Gesundheit und Schutzmerkmale (inkl. Krankheits-Dienstartkürzel-Kontext im Klarnamen-Modus). */
  const kGesundheit = k.replace(BERUF_AUSNAHME, " ");
  if (woerter.some((w) => GESUNDHEIT_WORT.has(w)) || GESUNDHEIT_STAMM.some((st) => kGesundheit.includes(st))
    || /\bsgb\s+ix\b/.test(n) || (opt.klarnamen === true && DIENST_GESUNDHEIT_KONTEXT.test(roh))) add("GESUNDHEIT");

  if (VOKABULAR.has(s)) return;
  /* Sperrliste. */
  /* Ab vier Zeichen als Teilzeichenfolge (auch über Trennzeichen hinweg),
     kürzer als Wortanfang mit höchstens zwei angehängten Buchstaben
     („Tims“, „TimF“ — Review F6). */
  /* Beide Schreibweisen der Umlaute auch im Text (ä → ae und ä → a), wie in der Sperrliste. */
  const alt = normalisieren(s, { umlautKurz: true });
  const sichten = [{ n, k, woerter, wortSet }];
  if (alt !== n) { const w2 = alt ? alt.split(" ") : []; sichten.push({ n: alt, k: kompakt(alt), woerter: w2, wortSet: new Set(w2) }); }
  const treffer = (eintraege, kategorie) => {
    for (const [e, ek] of eintraege) {
      for (const sicht of sichten) {
        if (ek.length >= 4) { if (sicht.k.includes(ek) || sicht.n.includes(e)) { add(kategorie); return; } }
        else if (ek.length >= 2 && (sicht.wortSet.has(e) || sicht.n === e
          || (!e.includes(" ") && sicht.woerter.some((w) => w.length <= e.length + 2 && w.startsWith(e) && /^\p{L}*$/u.test(w.slice(e.length))))))
        { add(kategorie); return; }
      }
    }
  };
  if (opt.klarnamen === true) {
    /* KN-1: Eigene Betriebspersonen/-bezeichnungen sind im Klarnamen-Modus zulässig;
       Dritte (inkl. Notfallkontakte), Raum, Kontakt, IBAN, Geburtsdatum, Personalnummer,
       Zugang, Geo, Gesundheit und rohe Kennungen bleiben ausnahmslos gesperrt. */
    if (sp.dritteNamenK && sp.dritteNamenK.length > 0) treffer(sp.dritteNamenK, "DRITTE");
  } else {
    treffer(sp.namenK, "KLARNAME");
    treffer(sp.bezeichnungenK, "BEZEICHNUNG");
  }
  treffer(sp.raumTexteK, "RAUM");
  for (const c of sp.kontakte) if (c.length >= 4 && k.includes(c)) { add("KONTAKT"); break; }
  const zf = ziffern(s);
  for (const t of sp.telefone) if (t.length >= 6 && zf.includes(t)) { add("KONTAKT"); break; }
  for (const nr of sp.nummern) {
    if ((/^\d+$/.test(nr) && nr.length >= 4 && zf.includes(nr)) || (!/^\d+$/.test(nr) && k.includes(nr))
      || wortSet.has(nr)) { add("PERSONALNUMMER"); break; }
  }
  for (const d of sp.daten) if (roh.includes(d)) { add("GEBURTSDATUM"); break; }
  if (GEBURTSDATUM_KONTEXT.test(roh)) add("GEBURTSDATUM");
  if (sp.daten.size) {
    for (const m of roh.matchAll(DATUM_DE)) {
      const tag = m[1].padStart(2, "0"); const monat = m[2].padStart(2, "0");
      const jahre = m[3].length === 4 ? [m[3]] : [`19${m[3]}`, `20${m[3]}`];
      if (jahre.some((j) => sp.daten.has(`${j}-${monat}-${tag}`))) { add("GEBURTSDATUM"); break; }
    }
  }
  /* Rohe Kennungen: als ganze Wortfolge („p 4711" in „morgen p 4711 frei"). */
  const gerahmt = ` ${n} `;
  const f5SpracheCode = opt.istF5SpracheHeader === true && F5_SPRACHE_HEADER_WERTE.has(s)
    ? s.slice("Sprache: ".length)
    : null;
  for (const id of sp.personIds) {
    if (f5SpracheCode && id === f5SpracheCode) continue;
    if (gerahmt.includes(` ${id} `) || (kompakt(id).length >= 3 && k === kompakt(id))) { add("KENNUNG_ROH"); break; }
  }
  for (const id of sp.sonstIds) if (gerahmt.includes(` ${id} `)) { add("KENNUNG_ROH"); break; }
}

/** Systemerzeugte Block-Kennungen (`k0`..`k19`) aus `fremdtextBloecke` sind reine
    Strukturindizes (FAKTENPAKET_SCHEMA), kein Nutztext. Sie dürfen nie global ins
    VOKABULAR (sonst gingen rohe Personen-IDs wie „k1“ im Text durch), werden aber
    als reines `kapselId`-Datenfeld eines strengen Fremdtext-Blocks nicht gegen die
    Sperrliste geprüft; `text` selbst bleibt vollständig geschützt. */
const KAPSEL_ID_MUSTER = /^k(?:[0-9]|1[0-9])$/;
const KAPSEL_BLOCK_PFAD = /^\$(?:\.fremdtext)?\[(?:[0-9]|1[0-9])\]$/;
const F5_SPRACHE_HEADER_WERTE = new Set(["Sprache: en", "Sprache: pl", "Sprache: tr"]);
function datenWert(obj, key) {
  if (!Object.hasOwn(obj, key)) return { ok: false, value: undefined };
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  return desc && "value" in desc ? { ok: true, value: desc.value } : { ok: false, value: undefined };
}
function istF5SpracheTransportPaket(wert) {
  if (!wert || typeof wert !== "object" || Array.isArray(wert)) return false;
  const proto = Object.getPrototypeOf(wert);
  if (proto !== Object.prototype && proto !== null) return false;
  const fn = datenWert(wert, "funktion");
  const fk = datenWert(wert, "fakten");
  const ft = datenWert(wert, "fremdtext");
  if (!fn.ok || fn.value !== "F5") return false;
  if (!fk.ok || !Array.isArray(fk.value) || fk.value.length !== 0) return false;
  if (!ft.ok || !Array.isArray(ft.value) || ft.value.length !== 2) return false;
  const e0 = datenWert(ft.value, "0");
  const e1 = datenWert(ft.value, "1");
  if (!e0.ok || !e1.ok) return false;
  const b0 = e0.value;
  const b1 = e1.value;
  if (!b0 || typeof b0 !== "object" || Array.isArray(b0) || !b1 || typeof b1 !== "object" || Array.isArray(b1)) return false;
  if (!istFremdtextKapselBlock(b0, "$.fremdtext[0]") || !istFremdtextKapselBlock(b1, "$.fremdtext[1]")) return false;
  return b0.kapselId === "k0" && b0.text.startsWith("Stichworte: ")
    && b1.kapselId === "k1" && F5_SPRACHE_HEADER_WERTE.has(b1.text);
}
function istFremdtextKapselBlock(w, pfad) {
  if (!KAPSEL_BLOCK_PFAD.test(pfad)) return false;
  const schluessel = Object.keys(w);
  if (schluessel.length !== 2 || !Object.hasOwn(w, "kapselId") || !Object.hasOwn(w, "text")) return false;
  const idDesc = Object.getOwnPropertyDescriptor(w, "kapselId");
  const textDesc = Object.getOwnPropertyDescriptor(w, "text");
  return !!idDesc && "value" in idDesc && typeof idDesc.value === "string" && KAPSEL_ID_MUSTER.test(idDesc.value)
    && !!textDesc && "value" in textDesc && typeof textDesc.value === "string";
}

/**
 * Prüft ein (fertiges) Faktenpaket oder jeden anderen Wert, der Richtung
 * Modell gehen soll. Fail closed.
 * @param {unknown} wert
 * @param {any} sperrliste aus sperrlisteBilden()
 * @param {{ modus?: "alias" | "klarnamen" }} [opt]
 * @returns {{ ok: boolean, befunde: { kategorie: string, pfad: string }[] }}
 */
export function leckPruefen(wert, sperrliste, opt = undefined) {
  const befunde = [];
  try {
    if (opt !== undefined && opt !== null && (typeof opt !== "object" || Array.isArray(opt)
      || (opt.modus !== undefined && opt.modus !== "alias" && opt.modus !== "klarnamen"))) {
      befunde.push({ kategorie: "STRUKTUR", pfad: "$" });
      return { ok: false, befunde };
    }
    const klarnamen = !!(opt && opt.modus === "klarnamen");
    if (!sperrliste || sperrliste[MARKE] !== true) {
      befunde.push({ kategorie: "SPERRLISTE_FEHLT", pfad: "$" });
      return { ok: false, befunde };
    }
    /* Ein Name, der nach der Normalisierung leer ist, steht ungeschützt im
       Betrieb — das Paket gilt als verdächtig (Review F2). */
    if (sperrliste.luecke !== false) befunde.push({ kategorie: "SPERRLISTE_LUECKE", pfad: "$" });
    /* Gleiche Zeichenketten (Feldnamen, Alias, Dienstarten) kommen vielfach
       vor: einmal prüfen, das Ergebnis je Pfad übernehmen. */
    const gemerkt = new Map();
    const f5SpracheHeader = istF5SpracheTransportPaket(wert);
    const lauf = (w, pfad, tiefe) => {
      if (tiefe > 12) { befunde.push({ kategorie: "STRUKTUR", pfad }); return; }
      if (w === null || w === undefined || typeof w === "boolean") return;
      if (typeof w === "string") {
        if (f5SpracheHeader && pfad === "$.fremdtext[1].text") {
          const eigene = [];
          textBefunde(w, sperrliste, eigene, "", { istF5SpracheHeader: true, klarnamen });
          for (const b of eigene) befunde.push({ kategorie: b.kategorie, pfad });
          return;
        }
        if (!gemerkt.has(w)) {
          const eigene = [];
          textBefunde(w, sperrliste, eigene, "", { klarnamen });
          gemerkt.set(w, eigene.map((b) => b.kategorie));
        }
        for (const kategorie of gemerkt.get(w)) befunde.push({ kategorie, pfad });
        return;
      }
      if (typeof w === "number") {
        if (!Number.isFinite(w)) { befunde.push({ kategorie: "STRUKTUR", pfad }); return; }
        const z = String(Math.abs(w)).replace(/\D/g, "");
        if (z.length >= 4 && [...sperrliste.nummern].some((nr) => nr === z || (/^\d+$/.test(nr) && nr.replace(/^0+/, "") === z)))
          befunde.push({ kategorie: "PERSONALNUMMER", pfad });
        if (z.length >= 6 && [...sperrliste.telefone].some((t) => t === z || t.replace(/^0+/, "") === z))
          befunde.push({ kategorie: "KONTAKT", pfad });
        return;
      }
      if (typeof w !== "object") { befunde.push({ kategorie: "STRUKTUR", pfad }); return; }
      if (Array.isArray(w)) { w.forEach((x, i) => lauf(x, `${pfad}[${i}]`, tiefe + 1)); return; }
      const proto = Object.getPrototypeOf(w);
      if (proto !== Object.prototype && proto !== null) { befunde.push({ kategorie: "STRUKTUR", pfad }); return; }
      if (klarnamen) {
        const gDienste = sperrliste.gesundheitsDienste instanceof Set ? sperrliste.gesundheitsDienste : null;
        if (typeof w.feld === "string") {
          if (DIENST_FELDER_WERT.has(w.feld) && typeof w.wert === "string"
            && istKrankheitsDienstartKuerzel(w.wert, gDienste)) {
            befunde.push({ kategorie: "GESUNDHEIT", pfad: `${pfad}.wert` });
          }
          if (DIENST_FELDER_REF.has(w.feld) && typeof w.ref === "string"
            && istKrankheitsDienstartKuerzel(w.ref, gDienste)) {
            befunde.push({ kategorie: "GESUNDHEIT", pfad: `${pfad}.ref` });
          }
        }
        if (pfad === "$.bezug" && typeof w.ref === "string"
          && istKrankheitsDienstartKuerzel(w.ref, gDienste)) {
          befunde.push({ kategorie: "GESUNDHEIT", pfad: `${pfad}.ref` });
        }
      }
      const kapselBlock = istFremdtextKapselBlock(w, pfad);
      for (const k of Object.keys(w)) {
        if (VERBOTENE_SCHLUESSEL.has(k.toLowerCase())) befunde.push({ kategorie: "FELD_VERBOTEN", pfad: `${pfad}.${k}` });
        if (kapselBlock && k === "kapselId") continue;
        lauf(w[k], `${pfad}.${k}`, tiefe + 1);
      }
    };
    lauf(wert, "$", 0);
  } catch {
    befunde.push({ kategorie: "STRUKTUR", pfad: "$" });
  }
  return { ok: befunde.length === 0, befunde };
}

/** Prüft einen einzelnen Text (Fremdtext vor der Kapselung). */
export function textPruefen(text, sperrliste, opt = undefined) {
  return leckPruefen({ text: String(text) }, sperrliste, opt);
}

const ALIAS_PLATZHALTER_MUSTER = /(?<![\p{L}\p{N}_])\{\{(person|einheit|objekt|dienst):([A-Za-z0-9_.:-]+)\}\}(?![\p{L}\p{N}_])/gu;
const PLATZHALTER_SAMMLUNGEN = Object.freeze({
  person: "personen",
  einheit: "einheiten",
  objekt: "objekte",
  dienst: "dienstarten",
});

/**
 * Entfernt aus einem Modelltext ausschließlich Alias-Platzhalter `{{typ:id}}`,
 * deren `id` tatsächlich in der passenden Sammlung des Betriebs existiert
 * (`personen`, `einheiten`, `objekte`, `dienstarten`). Unbekannte oder
 * gefälschte Platzhalter (z. B. `{{person:Anna_Weberknecht}}`) bleiben stehen,
 * damit `leckPruefen` sie erkennt.
 * @param {string} text
 * @param {any} betrieb
 */
export function bekannteAliasPlatzhalterEntfernen(text, betrieb) {
  if (typeof text !== "string") return "";
  if (!betrieb || typeof betrieb !== "object") return text;
  /** @type {Record<string, Set<string>>} */
  const ids = {};
  for (const [typ, feld] of Object.entries(PLATZHALTER_SAMMLUNGEN)) {
    const menge = new Set();
    for (const eintrag of liste(betrieb[feld])) {
      if (eintrag && typeof eintrag === "object" && eintrag.id !== undefined && eintrag.id !== null) {
        const id = String(eintrag.id);
        if (id) menge.add(id);
      }
    }
    ids[typ] = menge;
  }
  return text.replace(ALIAS_PLATZHALTER_MUSTER, (treffer, typ, id) => (ids[typ].has(id) ? " " : treffer));
}

const SCHEMA_FELD_PUNKT_RE = /^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9._]*$/;
const escapeRegExp = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Neutralisiert ausschließlich gepunktete Schema-Feldnamen (z. B. `einheit.pool`),
 * die in `erlaubteFelder` enthalten sind, NUR in einer Kopie des Textes (Wörter ohne Punkt
 * werden nie berührt). Unicode-Wortgrenzen verhindern Teilwort-Treffer inkl. Umlauten.
 * Bei Nicht-String oder leerer Feldliste wird `text` unverändert zurückgegeben.
 * @param {string} text
 * @param {Iterable<string>} erlaubteFelder
 */
export function schemaFelderNeutralisieren(text, erlaubteFelder) {
  if (typeof text !== "string" || !erlaubteFelder) return text;
  const kandidaten = new Set();
  for (const eintrag of erlaubteFelder) {
    if (typeof eintrag === "string" && SCHEMA_FELD_PUNKT_RE.test(eintrag)) {
      kandidaten.add(eintrag);
    }
  }
  if (!kandidaten.size) return text;
  const sortiert = [...kandidaten].sort((a, b) => b.length - a.length);
  const muster = new RegExp(`(?<![\\p{L}\\p{N}_.-])(?:${sortiert.map(escapeRegExp).join("|")})(?!(?:[\\p{L}\\p{N}_-]|\\.(?=[\\p{L}\\p{N}_])))`, "gu");
  return text.replace(muster, " ");
}
