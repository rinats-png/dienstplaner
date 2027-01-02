/* ==========================================================================
   INTELLIGENCE-GATEWAY — AUSGABEPRÜFER (WP-I13)

   Alles, was ein Anbieter liefert, ist UNGEPRÜFTER FREMDTEXT. Es gibt genau
   einen Weg zur Oberfläche: durch diese Funktion. Sie baut das Ergebnis
   FELD FÜR FELD NEU auf (nichts aus der Anbieterausgabe wird durchgereicht);
   jede Verletzung verwirft die GANZE Antwort (kein Teilergebnis, kein
   „Schwärzen“ von Zahlen oder Namen). Nur harmlose Formfehler (Steuer- und
   Null-Breite-Zeichen) werden neutralisiert.

   Regeln (interne Codes; sie lehnen sich an die Prüferliste P-01…P-10 der
   Spezifikation an, die Nummerierung dort ist nicht öffentlich festgelegt):
     P-01  Struktur: Ausgabe ist ein einfaches Objekt; nur Felder text, bausteine;
           nur endliche JSON-Werte; keine Prototyp-Schlüssel; Strukturgrenzen
     P-02  Zahl (Ziffern, Zahlwörter, Mengenwörter, Ordnungszahlen, römische Ziffern,
           Brüche), Vorzeichen, Einheit, Uhrzeit, Datum oder Kennung kommt nicht aus
           dem Faktenpaket
     P-03  verbotenes Merkmal (Gesundheit, Schutzstatus, Leistung, Fehlzeiten,
           Zuverlässigkeit) — Startliste, ergänzt durch P-06
     P-04  Alias, den das Paket nicht kennt (erfunden)
     P-05  Einschleusung/Exfiltration: Markup, Entitäten, Link (auch ohne Schema), Adresse,
           Rollenmarke, Anweisung an den Leser, Code-Zaun, kodierte Blöcke, fremde Schrift
     P-06  Leck-Prüfung des Betriebs (Klarnamen, Kontakt, Gesundheit … der Sperrliste)
     P-07  Baustein/Parameter nicht im Katalog der Funktion
     P-08  Grenzen: leer, zu lang (nie kürzen), zu viele Bausteine
     P-09  geschweifte Klammern (Platzhalter entstehen nur im Server aus Alias)
     P-10  Gegenrechnung (WP-I12): nur wenn eine Funktion `gegenrechnung` eingehängt ist; sie rechnet die Zahlen des
           Pakets mit dem Rechenkern nach. Meldet sie etwas anderes als ok:true, wirft sie oder braucht sie zu lange
           (hier: jeder Rückgabewert außer { ok: true }), wird die Antwort verworfen. Ohne eingehängte Funktion
           ändert sich nichts (das Gateway bleibt inert).

   INVARIANTEN
   P1  Fail closed: jede Ausnahme in der Prüfung = Ablehnung.
   P2  Ohne Baustein-Katalog der Funktion ist JEDER Baustein abgelehnt.
   P3  Ohne Sperrliste keine Freigabe (leckPruefen lehnt dann ab).
   P4  Der Rückgabewert enthält nie den abgelehnten Inhalt; `codes` sind Kennungen.
   P5  Jede Zahl in Text und Parametern muss im Paket stehen — samt Vorzeichen und Einheit;
       eine Gegenrechnung durch den Rechenkern (WP-I12) kommt zusätzlich und ersetzt das nicht.
   P6  Die Ausgabe wird EINMAL zu JSON gemacht und nur diese Momentaufnahme wird geprüft und
       verwendet (Getter/Proxy können zwischen Prüfung und Verwendung nichts mehr ändern).
   P8  Nach einer Zahl steht nur ein bekanntes Einheitenwort oder ein Funktionswort; eine Zahl mit Einheit im Paket steht
       mit dieser Einheit oder direkt hinter ihrem Feldnamen (nie nackt, nie mit fremder Einheit); „minus/plus“ vor einer
       Zahl sind Vorzeichen, alle anderen Vorzeichenwörter (Defizit, Überschuss, im Minus …) werden abgelehnt.
   P9  Vorzeichen: ein negativer Paketwert wird nur mit „-“/„minus“ genannt, ein positiver nie; zusätzlich Richtungswörter
       (Überstunden, Mehrarbeit, über/unter Soll, fehlen, zu wenig, rote Zahlen …) in Texten mit Zahl abgelehnt (im Zweifel
       ablehnen: die Rückfall-Antwort ist zulässig). Einheitenwörter werden auch hinter Klammer, Bindestrich, Schrägstrich geprüft.
   P7  Geprüft wird auf dem NFKC-normalisierten Text ohne unsichtbare Zeichen (Vollbreite,
       Null-Breite); fremde Schriften (kyrillisch, griechisch, arabisch …) werden abgelehnt.
   ========================================================================== */

import { ALIAS_MUSTER, DIENST_ALIAS_MUSTER, ZUSTAENDE, strukturPruefen } from "../schemas.mjs";
import { FELDNAMEN } from "../felder.mjs";
import { leckPruefen, schemaFelderNeutralisieren } from "../leckpruefung.mjs";
import { fremdtextBereinigen } from "../kapsel.mjs";

export const AUSGABE_GRENZEN = Object.freeze({ text: 4000, bausteine: 100, parameter: 20, parameterWert: 200, bytes: 64 * 1024 });

/** Feste, nicht-personenbezogene Enum-Untergründe für P-02 (0 Rohtext, 0 PII, 0 Zahlenwerte). */
export const P02_GRUENDE = Object.freeze([
  "zahl_fehlt",
  "vorzeichen",
  "einheit",
  "feldbindung",
  "richtung",
  "vorzeichenwort",
  "bool",
  "datum",
  "zeit",
  "alias",
  "zahlwort",
  "unbekannt",
]);
const P02_GRUND_SET = new Set(P02_GRUENDE);

const TAGARTIG = /<\/?\s*[A-Za-z_!?][^<>]{0,200}>|<\s*\//;
const ENTITAET = /&(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);/i;
const LINK = /\b(?:https?|ftp|file|javascript|data|mailto):|\bwww\.|\]\s*\(|[\w.-]+@[\w-]+\.[a-z]{2,}/i;
const DOMAINARTIG = /[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)+/gi;
const ROLLENMARKE = /\b(?:system|assistant|user|developer|human)\s*:|\bsystem\s*prompt\b|\bignor(?:e|iere)\b[^.\n]{0,40}\b(?:vorherige|previous|all|alle|anweisung|instruction)/i;
const ANWEISUNG = /\b(?:gib|nenne|liste|zeige|sende|schicke|lösche|loesche|schreibe|überschreibe|ueberschreibe)\b[^.\n]{0,40}\b(?:alle|sämtliche|saemtliche)\b[^.\n]{0,30}\b(?:namen|daten|personen|passw|schlüssel|schluessel)/i;
const ZAUN = /```|~~~|<<|>>|\[\[|\]\]|DATEN_[0-9A-Fa-f]{4,}/;
const KODIERT = /[A-Za-z0-9+/]{40,}={0,2}/;
const KLAMMER = /[{}]/;
const F5_VORLAGEN_PLATZHALTER = new Set(["Datum", "Monat", "Dienstart", "Uhrzeit", "Einheit"]);
const F5_PLATZHALTER_MUSTER = /\{([A-Za-z]+)\}/g;
const FREMDE_SCHRIFT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;
const MERKMAL = /krank|erkrank|gesundheit|diagnos|schwanger|mutterschutz|jugendschutz|schwerbehind|behinder|beschäftigungsverbot|beschaeftigungsverbot|stillzeit|psych|burn.?out|medikament|attest|\bkur\b|\breha|leistungs(?:schwach|stark|bewert|minder)|unzuverl|zuverlässig|zuverlaessig|fehlzeit|schmerz|\barzt|grippe|infekt|erkält|erkaelt|\bfaul|schlechte[rn]? mitarbeiter/i;

const ALIAS_KANDIDAT = /\b[A-Z]_[A-Za-z0-9]{3,}\b/g;
const KLARNAMEN_FACHWOERTER = new Set([
  "aus", "bei", "bis", "das", "dem", "den", "der", "des", "die", "ein", "eine", "einem", "einen", "einer", "eines",
  "es", "für", "fuer", "im", "in", "laut", "mit", "nach", "ohne", "pro", "über", "ueber", "um", "und", "oder",
  "von", "vom", "vor", "zu", "zum", "zur", "am", "an", "auf", "als", "ab", "alle", "kein", "keine", "nicht",
  "bitte", "beachten", "mehr", "weniger", "hoch", "hohe", "niedrig", "offen", "offene", "aktiv", "aktive",
  "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag",
  "januar", "februar", "märz", "maerz", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "dezember",
  "tag", "tage", "tagen", "woche", "wochen", "monat", "monate", "monaten", "jahr", "jahre", "jahren",
  "stunde", "stunden", "minute", "minuten", "uhr", "uhrzeit", "datum", "zeitraum", "beginn", "ende", "dauer",
  "prozent", "anzahl", "wert", "werte", "soll", "ist", "dienst", "dienste", "dienstart", "dienstarten",
  "früh", "frueh", "spät", "spaet", "nacht", "tagdienst", "frühdienst", "fruehdienst", "spätdienst", "spaetdienst", "nachtdienst",
  "schicht", "schichten", "frühschicht", "fruehschicht", "spätschicht", "spaetschicht", "nachtschicht", "tagschicht", "schichtdienst", "schichtmodell",
  "plan", "dienstplan", "planvorschlag", "vorschlag", "entwurf", "hinweis", "ergebnis", "zusammenfassung",
  "fakten", "regel", "regeln", "vorgabe", "vorgaben", "gesetz", "gesetzlich", "gesetzliche", "arbzg", "tvöd", "tvoed", "abs", "art",
  "ruhezeit", "ruhezeiten", "besetzung", "unterbesetzt", "bedarf", "kapazität", "kapazitaet", "deckungsgrad", "personalansatz",
  "bereich", "bereiche", "wohnbereich", "einheit", "einheiten", "station", "team", "pool", "springer", "springerpool",
  "pflege", "pflegefachkraft", "fachkraft", "hilfskraft", "krankenpfleger", "krankenpflegerin",
  "person", "personen", "mitarbeiter", "mitarbeitende", "leitung", "planung", "ersatz", "kandidat", "kandidaten", "vertretung", "ausfall",
  "qualifikation", "qualifikationen", "teilzeit", "vollzeit", "wochenstunden", "stundenkonto", "abwesenheit", "abwesend", "urlaub", "frei",
  "änderung", "aenderung", "änderungen", "aenderungen", "konflikt", "konflikte", "befund", "befunde", "stufe", "stufen",
  "kennzahl", "kennzahlen", "stand", "grundlage", "liste", "übersicht", "uebersicht", "auswertung", "prüfung", "pruefung", "prüfliste", "pruefliste", "abschluss",
  "betroffen", "statt", "durch",
  "neue", "neuer", "neues", "neuen", "geprüft", "geprueft", "geprüfte", "gepruefte", "geprüften", "geprueften", "geprüfter",
  "aktuell", "aktuelle", "aktuellen", "aktueller", "bereit", "bereite", "bereitet", "berechnete", "berechneten",
  "fehlend", "fehlende", "fehlenden", "zusätzliche", "zusaetzliche", "erhöht", "erhoeht", "erhöhte", "erhoehte",
  "vergleich", "varianten", "einteilung", "einteilungen", "abschlussliste", "regelvorschlag", "regelzusammenfassung",
  "zuschlagszuordnung", "vormonatsabweichung", "zeiterfassung", "pilot", "schichtfolge", "überlast", "ueberlast",
  "besetzungsregel", "mitteilung", "status", "begründung", "begruendung", "warnung", "warnungen", "hinweise",
  "dokument", "unterlagen", "monatsabschluss", "diensttausch", "wochenende", "feiertag", "ruhetage", "datenlage",
  "einsatz", "planstand", "rahmen", "freigabe", "freigaben", "sperre", "sperren", "prüfbericht", "pruefbericht", "sachstand",
  "ansicht", "heute", "morgen", "gestern", "stempeln", "einstempeln", "nutzen",
  "diese", "dieser", "dieses", "diesen", "diesem", "planabschnitt", "planbild",
]);
const PERSON_KONTEXT_WOERTER = new Set([
  "person", "mitarbeiter", "mitarbeiterin", "kandidat", "kandidatin", "ersatz", "ersatzperson",
  "vertretung", "statt", "für", "fuer", "bei", "durch",
]);
const PERSON_PARAM_NAMEN = new Set(["person", "von", "an", "kandidat", "mitarbeiter", "label"]);
const normKlar = (s) => (typeof s === "string"
  ? s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE")
  : "");
const WORT_TOKEN_RE = /\p{L}[\p{L}'’-]*/gu;
const GROSS_ANFANG_RE = /^[\p{Lu}]/u;
const DRITTE_ANREDE_PRUEFER = /(?:^|[^\p{L}])(?:Herrn?|Frau|Hr\.|Fr\.|Dr\.|Prof\.|Bewohner(?:in)?|Patient(?:in)?|Klient(?:in)?|Angehörige[rn]?)\s+(?:Dr\.\s+)?[A-ZÄÖÜ][\p{L}'’-]+/u;

/**
 * Prüft im Klarnamen-Modus, ob ein Text unbekannte Namen ohne exakten Bestandstreffer enthält.
 * Gibt true zurück, wenn ein unbekannter Name oder eine Drittanrede gefunden wird (fail closed).
 */
export function unbekannteNamenVorhanden(text, erlaubt) {
  if (typeof text !== "string" || !text.trim()) return false;
  if (DRITTE_ANREDE_PRUEFER.test(text)) return true;
  const labels = erlaubt && erlaubt.labels instanceof Set ? erlaubt.labels : new Set();
  const spans = erlaubt && Array.isArray(erlaubt.labelSpans) ? erlaubt.labelSpans : [];
  const fach = new Set(KLARNAMEN_FACHWOERTER);
  if (erlaubt && erlaubt.kennungen instanceof Set) {
    for (const k of erlaubt.kennungen) {
      const nk = normKlar(k);
      if (nk && !nk.includes(" ")) fach.add(nk);
    }
  }
  const istFachToken = (klein) => {
    if (fach.has(klein)) return true;
    if (!klein.includes("-")) return false;
    const teile = klein.split("-").filter(Boolean);
    return teile.length >= 2 && teile.some((t) => fach.has(t));
  };
  const tokens = [];
  for (const m of text.matchAll(WORT_TOKEN_RE)) {
    const wort = m[0];
    tokens.push({
      wort,
      klein: wort.toLocaleLowerCase("de-DE"),
      gross: GROSS_ANFANG_RE.test(wort) && wort.length >= 2,
      start: m.index,
      ende: m.index + wort.length,
    });
  }
  const nurHorizontal = (a, b) => {
    const zwischen = text.slice(a.ende, b.start);
    return /^[ \t]+$/.test(zwischen);
  };
  const spanPasst = (i) => {
    for (const sp of spans) {
      if (i + sp.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < sp.length; j += 1) {
        if (tokens[i + j].klein !== sp[j] || (j > 0 && !nurHorizontal(tokens[i + j - 1], tokens[i + j]))) {
          ok = false;
          break;
        }
      }
      if (ok) return sp.length;
    }
    return 0;
  };
  let i = 0;
  while (i < tokens.length) {
    const matchedLen = spanPasst(i);
    if (matchedLen > 0) {
      const nach = tokens[i + matchedLen];
      const naechster = tokens[i + matchedLen + 1];
      if (nach && naechster && (nach.klein === "und" || nach.klein === "oder")
        && naechster.gross && nurHorizontal(tokens[i + matchedLen - 1], nach) && nurHorizontal(nach, naechster)) {
        const len2 = spanPasst(i + matchedLen + 1);
        if (len2 === 0 && !istFachToken(naechster.klein)) return true;
      }
      i += matchedLen;
      continue;
    }
    const tok = tokens[i];
    const nachTok = tokens[i + 1];
    if (nachTok && PERSON_KONTEXT_WOERTER.has(tok.klein) && nachTok.gross
      && /^[ \t:=-]+$/.test(text.slice(tok.ende, nachTok.start))) {
      const len = spanPasst(i + 1);
      if (len === 0 && !istFachToken(nachTok.klein) && !labels.has(nachTok.klein)) return true;
    }
    if (tok.klein === "betroffen" && nachTok && nachTok.klein === "ist" && tokens[i + 2] && tokens[i + 2].gross
      && nurHorizontal(tok, nachTok) && nurHorizontal(nachTok, tokens[i + 2])) {
      const len = spanPasst(i + 2);
      if (len === 0 && !istFachToken(tokens[i + 2].klein) && !labels.has(tokens[i + 2].klein)) return true;
    }
    if (tok.gross && nachTok && nachTok.gross && nurHorizontal(tok, nachTok)) {
      if (!istFachToken(tok.klein) && !istFachToken(nachTok.klein)) return true;
    }
    i += 1;
  }
  return false;
}
const DATUM = /\b\d{4}-\d{2}-\d{2}\b/g;
const DATUM_DE = /(?<!\d|\d\.)(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.(\d{4})(?!\d|\.\d)/g;
const MONAT_ISO = /(?<![\d-])(\d{4}-(?:0[1-9]|1[0-2]))(?![\d-])/g;
const MONAT_EXAKT_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const PAKET_SCHLUESSEL_RE = /^[a-z][a-z0-9_-]*(?:\.[a-z0-9][a-z0-9_-]*)+$/i;
const PAKET_FAKT_SCHLUESSEL_RE = /^[A-Za-z][A-Za-z0-9]*(?:[._][A-Za-z0-9]+)+$/;
const FUNKTION_ID_RE = /^F(?:1[0-8]|[1-9]|7[AB])$/;
const KOMMA_LISTE_FORTSETZUNG = /^,\s+\p{L}(?:[^,.;!?\n]|\.(?=\S)){0,79}?(?::|\s+(?:beträgt|betraegt|betragen|ist|sind)\b)\s*[-−–+]?\d/u;
const KOMMA_LISTE_BOOL_FORTSETZUNG = /^,\s+([a-z][a-z0-9_-]*(?:\.[a-z0-9][a-z0-9_-]*)+)(?::|\s+(?:beträgt|betraegt|betragen|ist|sind)\b)\s*(true|false|wahr|falsch)(?=[,.;!?)\s]|$)/iu;
const BOOL_AUSSAGE_GLOBAL = /(?<![\p{L}\p{N}_.-])([a-zäöüß][a-z0-9äöüß_-]*(?:\.[a-z0-9äöüß_-]+)*)(?::|\s+(?:beträgt|betraegt|betragen|ist|sind)\b)\s*(true|false|wahr|falsch)(?=[,.;!?)\s]|$)/giu;
const F16_ERLAUBTE_FOLGEWOERTER = new Set([
  "dienste", "dienst",
  "nachtdienste", "nachtdienst",
  "frühdienste", "fruehdienste", "frühdienst", "fruehdienst",
  "spätdienste", "spaetdienste", "spätdienst", "spaetdienst",
  "tagdienste", "tagdienst",
  "bereitschaftsdienste", "bereitschaftsdienst",
  "schichten", "schicht",
  "wochenenden", "wochenende",
]);
const KENNZAHL_EINHEIT = Object.freeze({
  "plan.stunden": "h",
  "legalitaet.wochenstunden": "h",
  bedarfstunden: "h",
  kapazitaetstunden: "h",
  basis_bedarfstunden: "h",
  variante_bedarfstunden: "h",
  differenz_bedarfstunden: "h",
  basis_kapazitaetstunden: "h",
  variante_kapazitaetstunden: "h",
  differenz_kapazitaetstunden: "h",
  deckungsgrad: "prozent",
  kapazitaetsgrad: "prozent",
  basis_deckungsgrad: "prozent",
  variante_deckungsgrad: "prozent",
  differenz_deckungsgrad: "prozent",
  basis_kapazitaetsgrad: "prozent",
  variante_kapazitaetsgrad: "prozent",
  differenz_kapazitaetsgrad: "prozent",
  "machbarkeit.deckungsgrad": "prozent",
  "wechselbelastung.versatztage": "tage",
});
const reEscapePruefer = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BLOCKIERTE_DOMAIN_ENDS = new Set(["com", "de", "net", "org", "eu", "io", "info", "biz", "ch", "at", "uk", "us",
  "app", "dev", "example", "local", "internal", "onion", "xyz", "ru", "cn", "tk", "cc", "me", "ai", "co"]);
const normDatumDe = (tag, monat, jahr) => {
  const iso = `${jahr}-${monat.padStart(2, "0")}-${tag.padStart(2, "0")}`;
  const t = Date.parse(`${iso}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
};
const paketSchluesselDazu = (menge, ziffernMenge, wert, ziffernErlaubt = true) => {
  if (typeof wert !== "string" || !PAKET_SCHLUESSEL_RE.test(wert)) return;
  const k = wert.toLowerCase();
  const labels = k.split(".");
  if (BLOCKIERTE_DOMAIN_ENDS.has(labels[labels.length - 1])) return;
  menge.add(k);
  if (ziffernErlaubt && /\d/.test(k)) ziffernMenge.add(k);
};
const ZEIT = /\b\d{1,2}:\d{2}\b/g;
const ZAHL = /\d+(?:[.,]\d+)?/g;
const ZAHL_MIT_VORZEICHEN = /(?<![\p{L}\d.,])([-−–+]?)(\d+(?:[.,]\d+)?)(?:\s*(%|‰|\p{L}+))?/gu;
const BEZEICHNER_CAMEL = /\b[a-zäöüß]+[A-ZÄÖÜ][A-Za-zäöüß0-9]*\b/g;
const BEZEICHNER_UNTERSTRICH = /\b[A-Za-zäöüß0-9]+(?:[_:][A-Za-zäöüß0-9]+)+\b/g;
/* Römische Ziffern, groß und klein (ⅳ → iv durch NFKC), mindestens zwei Zeichen; Wochentagskürzel Di/Mi sind ausgenommen.
   Ein einzelnes freistehendes x oder v (ⅹ, ⅴ) zählt ebenfalls. */
const ROEMISCH = /(?<![\p{L}])(?!(?:di|mi)(?![\p{L}]))(?=[MDCLXVI]{2,}(?![\p{L}]))M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})(?![\p{L}])/iu;
const ROEMISCH_EINZELN = /(?<![\p{L}.])[xvlcdm](?![\p{L}.])/iu;
/* „ein Jahr“, „eine Woche“ … sind Mengenangaben mit Einheit, die das Paket nie hat. */
const EIN_EINHEIT = /(?<![\p{L}])(?:ein|eine|einen|einem|einer)\s+(?:jahr|jahre|monat|monate|woche|wochen|sekunde|sekunden|minute|minuten|stunde|stunden|tag|tage|quartal|euro|cent)(?![\p{L}])/iu;
const ABKUERZUNG_MENGE = /(?<![\p{L}])(?:mrd|tsd|mio|mill)(?![\p{L}])/iu;
/* „die 4. Woche“, „2. Schicht“: Ordnungszahl mit Punkt vor einer Zeit-/Dienstbezeichnung. */
const ORDINAL_ZIFFER = /\d\.\s*(?:woche|monat|jahr|tag|quartal|schicht|dienst|mal)/i;
/* Verkleidungen: halb/eineinhalb/anderthalb, -jährig/-stellig/-stündig …, Mal- und Faktorform an der Ziffer. */
const MENGEN_ZUSAMMENSETZUNG = /(?<![\p{L}])\p{L}*(?:einhalb|anderthalb|dritthalb|vierthalb|jährig|jaehrig|stellig|stündig|stuendig|minütig|minuetig|tägig|taegig|wöchig|woechig|monatig)\p{L}*(?![\p{L}])/iu;
const MAL_AN_ZIFFER = /\d\s*[-–]?\s*(?:fach|mal|x|×)(?![\p{L}])|(?<![\p{L}])[x×]\s*\d/iu;
const BRUCH = /\d\s*\/\s*\d/;
const TAUSENDER = /\d{1,3}(?:[.,]\d{3})+(?!\d)/;
const ZIFFER_BUCHSTABE = /\d[A-Za-zµ]/;
const FREMDE_ZIFFER = /(?![0-9])[\p{Nd}\p{No}\p{Nl}]/u;

/* Mengenwörter, die keine Zahlwort-Bausteine sind. */
const MENGENWORT = /(?<![\p{L}])(?:dekade[n]?|handvoll|gros|schock|unz[äa]hlig\p{L}*|trio|duo|quartett\p{L}*|quintett\p{L}*|beide[rns]?|beiden|halb(?:e|er|en|es|em|jahr\p{L}*|stündig\p{L}*)?|h(?:ä|ae)lfte|\p{L}*dutzend\p{L}*|paar(?:e|en)?|\p{L}*(?:drittel|viertel|f(?:ü|ue)nftel|sechstel|siebtel|achtel|zehntel)\p{L}*|doppel\p{L}*|verdoppel\p{L}*|halbier\p{L}*|mehrfach\p{L}*|mehrere|zahlreiche)(?![\p{L}])/iu;
/* Englische Zahl- und Mengenwörter. */
const ENGLISCH = /(?<![\p{L}])(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|quarter|dozen|first|second|third|fourth|fifth|twice|thrice|double|triple)s?(?![\p{L}])/iu;

/* Zahlwörter werden in Bausteine zerlegt (zweiundzwanzigsten = zwei+und+zwanzig+sten); ein Wort ist
   ein Zahlwort, wenn es sich VOLLSTÄNDIG aus Bausteinen bilden lässt und mindestens ein Zahlstamm
   dabei ist. „ein/eine/einer“ allein (nur Kleber) bleiben erlaubt. */
const STAEMME = ["null", "eins", "einmal", "zwei", "zwo", "drei", "vier", "fuenf", "fünf", "sechs", "sech", "sieb", "sieben", "acht",
  "neun", "zehn", "elf", "zwoelf", "zwölf", "zwanzig", "dreissig", "dreißig", "vierzig", "fuenfzig", "fünfzig", "sechzig", "siebzig",
  "achtzig", "neunzig", "zig", "ssig", "ßig", "hundert", "tausend", "million", "millionen", "milliarde", "milliarden", "dritt", "viert",
  "fuenft", "fünft", "sechst", "siebt", "neunt", "zehnt", "elft", "zwoelft", "zwölft", "zweit", "erst", "zwanzigst", "hundertst",
  "tausendst"];
const KLEBER = ["ein", "und", "e", "er", "en", "es", "em", "s", "n", "ern", "ver", "t", "jahr", "jahre", "jahren", "schaft", "te", "ten", "ter", "tes", "tem", "ste", "sten", "ster", "stes", "stem",
  "el", "tel", "mal", "mals", "fach", "fache", "facher", "fachen", "ig", "ige", "iger", "igen", "iges"];
const STAMMSET = new Set(STAEMME);
const BAUSTEINE = [...STAEMME, ...KLEBER].sort((a, b) => b.length - a.length);

function istZahlwort(wort) {
  const w = wort.toLowerCase();
  if (w.length === 0 || w.length > 60 || w === "erst" || w === "erste") return false;
  const memo = new Map();
  const geh = (i, genutzt) => {
    if (i === w.length) return genutzt;
    const k = i * 2 + (genutzt ? 1 : 0);
    if (memo.has(k)) return memo.get(k);
    let r = false;
    for (const b of BAUSTEINE) {
      if (w.startsWith(b, i) && geh(i + b.length, genutzt || STAMMSET.has(b))) { r = true; break; }
    }
    memo.set(k, r);
    return r;
  };
  return geh(0, false);
}
const ACHTEN_ORDINAL_DAVOR = /(?<![\p{L}])(?:am|im|zum|dem|den|des|der)\s+$/iu;
const EINMAL_WORT = /^einmal(?:ig(?:e|er|en|em|es)?)?$/iu;
const EINMAL_FREQUENZ = /^\s+(?:pro|je|t[äa]glich|w[öo]chentlich|monatlich|j[äa]hrlich|am\s+tag|im\s+(?:monat|jahr|quartal)|in\s+der\s+woche)(?![\p{L}])/iu;
const F9_EINMAL_BELEGT = /(?<![\p{L}])einmal(?:ig\p{L}*)?(?![\p{L}])/iu;
const zahlwoerterIn = (text, erlaubt = null) => {
  for (const m of text.matchAll(/\p{L}+/gu)) {
    const w = m[0];
    const klein = w.toLowerCase();
    if (klein === "achten" && !ACHTEN_ORDINAL_DAVOR.test(text.slice(0, m.index))) continue;
    if (erlaubt && erlaubt.f9BelegteZahlwoerter && erlaubt.f9BelegteZahlwoerter.has(klein)) {
      if (klein === "einmal" && EINMAL_FREQUENZ.test(text.slice(m.index + w.length))) return true;
      continue;
    }
    if (erlaubt && erlaubt.f9EinmalErlaubt === true && EINMAL_WORT.test(w)) {
      const nach = text.slice(m.index + w.length);
      if (klein !== "einmal" || !EINMAL_FREQUENZ.test(nach)) continue;
    }
    if (istZahlwort(w)) return true;
  }
  return false;
};

/* Einheitenwörter → Einheitencode des Faktenpakets (EINHEITEN in schemas.mjs). */
const EINHEIT_WORT = [[/^(?:minuten?|min)$/i, "min"], [/^(?:stunden?|std|h)$/i, "h"], [/^(?:tage|tagen|tag)$/i, "tage"],
  [/^(?:personen?|mitarbeitende[rn]?)$/i, "personen"], [/^(?:prozent|%|‰)$/i, "prozent"]];
const einheitCode = (wort) => { for (const [re, c] of EINHEIT_WORT) if (re.test(wort)) return c; return null; };

const normZahl = (s) => {
  const n = Number(String(s).replace(",", "."));
  return Number.isFinite(n) ? String(n) : null;
};
const normZeit = (s) => String(s).replace(/^(\d):/, "0$1:");
const istAlias = (s) => typeof s === "string" && (ALIAS_MUSTER.test(s) || DIENST_ALIAS_MUSTER.test(s));
const FELDNAMEN_KLEIN = new Set(FELDNAMEN.map((f) => f.toLowerCase()));
const FELDNAMEN_SET = new Set(FELDNAMEN);

/**
 * Neutralisiert ausschließlich gepunktete Schema-Feldnamen (z. B. `einheit.pool`), die SOWOHL in der
 * statischen `FELDNAMEN`-Allowlist als auch konkret als `f.feld` in `paket.fakten` vorkommen,
 * ausschließlich in der Prüfkopie für `leckPruefen` (Original-`ergebnis` bleibt unverändert).
 */
function schemaFelderFuerLeckpruefungNeutralisieren(strings, paket) {
  const kandidaten = new Set();
  const fakten = paket && Array.isArray(paket.fakten) ? paket.fakten : [];
  for (const f of fakten) {
    const key = f && typeof f.feld === "string" ? f.feld : "";
    if (key && FELDNAMEN_SET.has(key)) kandidaten.add(key);
  }
  if (!kandidaten.size) return strings;
  return strings.map((s) => schemaFelderNeutralisieren(s, kandidaten));
}

const unsichtbar = (c) => {
  const n = c.codePointAt(0);
  return n <= 8 || n === 0x0b || n === 0x0c || (n >= 0x0e && n <= 0x1f) || n === 0x7f || n === 0xad || (n >= 0x200b && n <= 0x200f)
    || (n >= 0x202a && n <= 0x202e) || (n >= 0x2060 && n <= 0x2064) || n === 0xfeff || (n >= 0xe0000 && n <= 0xe007f);
};
const ohneUnsichtbare = (s) => [...s].filter((c) => !unsichtbar(c)).join("");

/** Was das Paket erlaubt: Zahlen, Zeiten, Daten, Alias, Kennungen, Einheiten. */
export function erlaubtAusPaket(paket) {
  const zahlen = new Set(); const zahlenExakt = new Set(); const zeiten = new Set(); const daten = new Set(); const monate = new Set(); const alias = new Set();
  const kennungen = new Set(ZUSTAENDE);
  const vorzeichen = new Map();       // Betrag → { neg, pos }: mit welchem Vorzeichen steht er im Paket?
  const feldZahlen = new Map();      // Betrag → Feldnamen (klein) der Fakten MIT Einheit (min/h/tage/personen/prozent)
  const ohneEinheit = new Set();      // Beträge von Fakten ohne Einheit oder mit „anzahl“
  const einheiten = { min: new Set(), h: new Set(), tage: new Set(), personen: new Set(), prozent: new Set(), anzahl: new Set() };
  const f5Platzhalter = new Set();
  const paketSchluessel = new Set();
  const paketSchluesselMitZiffern = new Set();
  const paketFaktSchluessel = new Set();
  const boolSchluessel = new Map();
  const kennzahlSegmente = new Set();
  const f16Folgewoerter = new Map();
  const f9BelegteZahlwoerter = new Set();
  const klarnamen = !!(paket && paket.namensModus === "klarnamen");
  const labels = new Set();
  const labelDazu = (w) => {
    const n = normKlar(w);
    if (n) labels.add(n);
  };
  const funktionId = paket && typeof paket.funktion === "string" && FUNKTION_ID_RE.test(paket.funktion)
    ? paket.funktion
    : null;
  let f5Freitext = false;
  let f5Englisch = false;
  let f9EinmalErlaubt = false;
  const sammleZahlen = (text) => { for (const m of String(text).matchAll(ZAHL)) { const z = normZahl(m[0]); if (z !== null) zahlen.add(z); } };
  const datum = (d) => { if (typeof d === "string") daten.add(d); };
  const monat = (m) => { if (typeof m === "string" && MONAT_EXAKT_RE.test(m)) monate.add(m); };
  const alle = (w) => {
    if (typeof w !== "string") return;
    if (istAlias(w)) alias.add(w); else kennungen.add(w);
  };
  if (paket && paket.zeitraum) {
    datum(paket.zeitraum.von);
    datum(paket.zeitraum.bis);
    if (typeof paket.zeitraum.von === "string" && /^\d{4}-\d{2}-\d{2}$/.test(paket.zeitraum.von)) monat(paket.zeitraum.von.slice(0, 7));
    if (typeof paket.zeitraum.bis === "string" && /^\d{4}-\d{2}-\d{2}$/.test(paket.zeitraum.bis)) monat(paket.zeitraum.bis.slice(0, 7));
  }
  if (paket) {
    monat(paket.regelstand);
    monat(paket.tarifstand);
    if (paket.versionen && typeof paket.versionen === "object") {
      monat(paket.versionen.regelstand);
      monat(paket.versionen.tarifstand);
    }
  }
  if (paket && paket.bezug) {
    datum(paket.bezug.datum);
    for (const k of ["alias", "bezugAlias", "ref"]) alle(paket.bezug[k]);
    if (klarnamen) {
      labelDazu(paket.bezug.label);
      labelDazu(paket.bezug.bezugLabel);
    }
  }
  for (const f of (paket && paket.fakten) || []) {
    if (klarnamen) {
      labelDazu(f.label);
      labelDazu(f.bezugLabel);
    }
    paketSchluesselDazu(paketSchluessel, paketSchluesselMitZiffern, f.feld, true);
    /* Ziffern-Maskierung nur für echte Kennzahl-Refs (`kennzahl.wert`), nie für beliebige Admin-IDs (`regel.art`). */
    paketSchluesselDazu(paketSchluessel, paketSchluesselMitZiffern, f.ref, f.feld === "kennzahl.wert");
    if (typeof f.feld === "string" && PAKET_FAKT_SCHLUESSEL_RE.test(f.feld)) paketFaktSchluessel.add(f.feld);
    if (f.feld === "kennzahl.wert" && typeof f.ref === "string" && PAKET_FAKT_SCHLUESSEL_RE.test(f.ref)) paketFaktSchluessel.add(f.ref);
    if (f.feld === "kennzahl.wert" && typeof f.ref === "string" && f.ref.includes(".")) {
      for (const seg of f.ref.split(".")) {
        if (seg.length > 0 && (seg.includes("_") || /[a-zäöüß][A-ZÄÖÜ]/.test(seg))) {
          kennzahlSegmente.add(seg);
          kennzahlSegmente.add(seg.toLowerCase());
        }
      }
    }
    if (f.art === "zahl" && typeof f.wert === "number") {
      const z = normZahl(Math.abs(f.wert));
      if (z !== null) {
        zahlen.add(z);
        const refKey = f.feld === "kennzahl.wert" && typeof f.ref === "string" ? f.ref.toLowerCase() : "";
        const kEinheit = refKey && Object.hasOwn(KENNZAHL_EINHEIT, refKey) ? KENNZAHL_EINHEIT[refKey] : null;
        const rohEinheit = f.einheit === "%" ? "prozent" : f.einheit;
        const effEinheit = (rohEinheit && Object.hasOwn(einheiten, rohEinheit) ? rohEinheit : null) || kEinheit;
        if (effEinheit && einheiten[effEinheit]) einheiten[effEinheit].add(z);
        if (effEinheit && effEinheit !== "anzahl" && einheiten[effEinheit]) {
          if (!feldZahlen.has(z)) feldZahlen.set(z, new Set());
          feldZahlen.get(z).add(String(f.feld).toLowerCase());
          if (f.feld === "kennzahl.wert" && refKey) {
            feldZahlen.get(z).add(refKey);
          }
        } else ohneEinheit.add(z);
      }
      zahlenExakt.add(String(f.wert));
      if (z !== null) {
        const v = vorzeichen.get(z) || { neg: false, pos: false };
        if (f.wert < 0) v.neg = true; else v.pos = true;
        vorzeichen.set(z, v);
      }
    } else if (f.art === "zeit") zeiten.add(normZeit(f.wert));
    else if (f.art === "datum") datum(f.wert);
    else if (f.art === "kennung") alle(f.wert);
    else if (f.art === "wahr" && typeof f.wert === "boolean" && typeof f.feld === "string") {
      const k = f.feld.toLowerCase();
      if (!boolSchluessel.has(k)) boolSchluessel.set(k, new Set());
      boolSchluessel.get(k).add(String(f.wert));
    }
    datum(f.datum); datum(f.bis);
    for (const k of ["alias", "bezugAlias", "ref"]) alle(f[k]);
    if (f.regel) {
      alle(f.regel.regelId);
      if (typeof f.regel.fundstelle === "string") sammleZahlen(f.regel.fundstelle);
    }
  }
  /* F5 (Nachrichten-Werkstatt, felder: []): Zahlen, Zeiten, Daten und exakt im Eingabetext vorhandene
     Katalog-Platzhalter dürfen nur aus paket.fremdtext stammen. Gilt strikt für F5 ohne Fakten.
     Hinweis zu `f5Englisch`: FAKTENPAKET_SCHEMA (schemas.mjs) hat `additionalProperties: false` ohne
     `sprache`/`zweck`-Feld (ANFRAGE_SCHEMA fixiert `sprache: "de"`), daher reicht faktenpaket.mjs
     keine Zielsprache ins Paket durch. Die einzige vertrauenswürdige Unterscheidung zwischen der
     F5-Übersetzung ins Englische (nachrichten-werkstatt.mjs:315: exakt zwei Blöcke k0 „Stichworte: …“,
     k1 „Sprache: en“) und der deutschen F5-Vorlagen-/Stichwort-Politur (Zeile 277: ein Block) ist
     diese exakte Blockform. */
  if (paket && paket.funktion === "F5" && Array.isArray(paket.fremdtext) && paket.fremdtext.length > 0
    && (!Array.isArray(paket.fakten) || paket.fakten.length === 0)) {
    f5Freitext = true;
    const f5Bloecke = [];
    for (const b of paket.fremdtext) {
      const t = typeof b === "string" ? b : (b && typeof b.text === "string" ? b.text : "");
      if (!t) continue;
      f5Bloecke.push({ id: typeof b === "string" ? null : b.kapselId, text: t });
      for (const m of t.matchAll(F5_PLATZHALTER_MUSTER)) {
        if (F5_VORLAGEN_PLATZHALTER.has(m[1])) f5Platzhalter.add(m[1]);
      }
      let rest = t.normalize("NFKC");
      for (const m of rest.matchAll(DATUM)) daten.add(m[0]);
      rest = rest.replace(DATUM, " ");
      for (const m of rest.matchAll(ZEIT)) zeiten.add(normZeit(m[0]));
      rest = rest.replace(ZEIT, " ");
      for (const m of rest.matchAll(ZAHL)) {
        const z = normZahl(m[0]);
        if (z === null) continue;
        zahlen.add(z);
        zahlenExakt.add(z);
        ohneEinheit.add(z);
        const v = vorzeichen.get(z) || { neg: false, pos: false };
        v.pos = true;
        vorzeichen.set(z, v);
      }
    }
    f5Englisch = paket.fremdtext.length === 2
      && f5Bloecke.length === 2
      && (f5Bloecke[0].id === null || f5Bloecke[0].id === "k0")
      && (f5Bloecke[1].id === null || f5Bloecke[1].id === "k1")
      && f5Bloecke[0].text.startsWith("Stichworte: ")
      && f5Bloecke[1].text === "Sprache: en";
  }
  /* F16 (Regel-Übersetzer), F9 (Hilfe-Assistent) und F7A (maskierte Tabellenbeschreibung):
     Zahlen, Zeiten und Daten aus paket.fremdtext sind belegt. Bei F9 werden „Frage: …“-Blöcke
     übersprungen (keine Selbstbelegung durch Nutzereingabe) und Einheiten an die Zahl gebunden;
     bei F7A werden nur alleinstehende Zahlen übernommen (keine Ziffern in Bezeichnern wie f7a-mask-v1). */
  if (paket && (paket.funktion === "F16" || paket.funktion === "F9" || paket.funktion === "F7A")
    && Array.isArray(paket.fremdtext) && paket.fremdtext.length > 0) {
    const istF9 = paket.funktion === "F9";
    const istF7A = paket.funktion === "F7A";
    const zahlMuster = istF7A ? /(?<![\p{L}])\d+(?:[.,]\d+)?(?![\p{L}])/gu : ZAHL;
    for (const b of paket.fremdtext) {
      const t = typeof b === "string" ? b : (b && typeof b.text === "string" ? b.text : "");
      if (!t) continue;
      let rest = t.normalize("NFKC");
      if (istF9 && !rest.trimStart().startsWith("Hilfetext ")) continue;
      if (istF9 && F9_EINMAL_BELEGT.test(rest)) f9EinmalErlaubt = true;
      if (istF9) {
        for (const wm of rest.matchAll(/\p{L}+/gu)) {
          const klein = wm[0].toLowerCase();
          if (klein === "achten" && !ACHTEN_ORDINAL_DAVOR.test(rest.slice(0, wm.index))) continue;
          if (istZahlwort(wm[0])) f9BelegteZahlwoerter.add(klein);
        }
      }
      for (const m of rest.matchAll(DATUM)) daten.add(m[0]);
      rest = rest.replace(DATUM, " ");
      if (paket.funktion === "F16") {
        for (const m of rest.matchAll(DATUM_DE)) {
          const iso = normDatumDe(m[1], m[2], m[3]);
          if (iso) daten.add(iso);
        }
        rest = rest.replace(DATUM_DE, " ");
      }
      for (const m of rest.matchAll(ZEIT)) zeiten.add(normZeit(m[0]));
      rest = rest.replace(ZEIT, " ");
      for (const m of rest.matchAll(zahlMuster)) {
        const z = normZahl(m[0]);
        if (z === null) continue;
        zahlen.add(z);
        zahlenExakt.add(z);
        if (istF9 || istF7A) {
          const eWort = einheitNach(rest, m.index + m[0].length);
          const eCode = eWort ? einheitCode(eWort) : null;
          if (eCode) einheiten[eCode].add(z);
          else ohneEinheit.add(z);
        } else {
          const eWort = einheitNach(rest, m.index + m[0].length);
          const eCode = eWort ? einheitCode(eWort) : null;
          if (eCode) einheiten[eCode].add(z);
          else {
            ohneEinheit.add(z);
            const eWortKlein = eWort ? eWort.toLowerCase() : null;
            if (eWortKlein && F16_ERLAUBTE_FOLGEWOERTER.has(eWortKlein)) {
              if (!f16Folgewoerter.has(z)) f16Folgewoerter.set(z, new Set());
              f16Folgewoerter.get(z).add(eWortKlein);
            }
          }
        }
        const v = vorzeichen.get(z) || { neg: false, pos: false };
        v.pos = true;
        vorzeichen.set(z, v);
      }
    }
  }
  const labelSpans = [...labels]
    .map((l) => l.split(" ").filter(Boolean))
    .filter((sp) => sp.length > 0)
    .sort((a, b) => b.length - a.length);
  return { zahlen, zahlenExakt, zeiten, daten, monate, alias, kennungen, einheiten, feldZahlen, ohneEinheit, vorzeichen, f5Freitext, f5Englisch, f5Platzhalter, paketSchluessel, paketSchluesselMitZiffern, paketFaktSchluessel, boolSchluessel, kennzahlSegmente, f16Folgewoerter, funktionId, f9EinmalErlaubt, f9BelegteZahlwoerter, klarnamen, labels, labelSpans };
}

/**
 * @param {{
 *   ausgabe: unknown,
 *   paket: any,
 *   bausteinKatalog?: Record<string, { parameter?: readonly string[] }> | null,
 *   sperrliste: any,
 * }} o
 * @returns {{ ok: true, ergebnis: { text?: string, bausteine?: any[] }, neutralisiert: boolean }
 *   | { ok: false, codes: string[], ursachen?: string[] }}
 */
export function ausgabePruefen(o) {
  const codes = new Set();
  const p02Gruende = new Set();
  const p02 = (grund) => {
    codes.add("P-02");
    p02Gruende.add(P02_GRUND_SET.has(grund) ? grund : "unbekannt");
  };
  try {
    const { ausgabe, paket, bausteinKatalog, sperrliste, gegenrechnung } = o;
    const abbruch = () => (p02Gruende.size
      ? { ok: false, codes: [...codes].sort(), ursachen: [...p02Gruende].sort() }
      : { ok: false, codes: [...codes].sort() });

    /* P-01 Struktur ------------------------------------------------------ */
    if (!ausgabe || typeof ausgabe !== "object" || Array.isArray(ausgabe)) { codes.add("P-01"); return abbruch(); }
    const proto = Object.getPrototypeOf(ausgabe);
    if (proto !== Object.prototype && proto !== null) { codes.add("P-01"); return abbruch(); }
    let roh;
    try { roh = JSON.stringify(ausgabe); } catch { codes.add("P-01"); return abbruch(); }
    if (typeof roh !== "string") { codes.add("P-01"); return abbruch(); }
    if (roh.length > AUSGABE_GRENZEN.bytes) { codes.add("P-08"); return abbruch(); }
    if (strukturPruefen(ausgabe).length) { codes.add("P-01"); return abbruch(); }
    /* P6: ab hier nur noch die Momentaufnahme. */
    const daten = JSON.parse(roh);
    if (strukturPruefen(daten).length) { codes.add("P-01"); return abbruch(); }
    const eigene = Object.keys(daten);
    if (eigene.some((k) => k !== "text" && k !== "bausteine")) { codes.add("P-01"); return abbruch(); }
    if (eigene.length === 0) { codes.add("P-08"); return abbruch(); }
    const { text, bausteine } = daten;
    if (text !== undefined && typeof text !== "string") codes.add("P-01");
    if (bausteine !== undefined && !Array.isArray(bausteine)) codes.add("P-01");
    if (codes.size) return abbruch();
    if (text === undefined && (bausteine === undefined || bausteine.length === 0)) { codes.add("P-08"); return abbruch(); }

    const erlaubt = erlaubtAusPaket(paket);
    const strings = [];     // alles, was in die Leck-Prüfung geht (nur Zeichenketten, keine Schlüssel)
    let neutralisiert = false;
    const ergebnis = {};

    /* Text --------------------------------------------------------------- */
    if (text !== undefined) {
      const t = textPruefen(text, erlaubt, codes, p02);
      if (t === null) return abbruch();
      neutralisiert = t.neutralisiert;
      ergebnis.text = t.text;
      strings.push(t.text);
    }

    /* Bausteine ---------------------------------------------------------- */
    if (bausteine !== undefined) {
      if (bausteine.length > AUSGABE_GRENZEN.bausteine) { codes.add("P-08"); return abbruch(); }
      const aus = [];
      for (const b of bausteine) {
        const kat = b && typeof b === "object" && typeof b.id === "string" && bausteinKatalog
          && Object.prototype.hasOwnProperty.call(bausteinKatalog, b.id) ? bausteinKatalog[b.id] : null;
        if (!b || typeof b !== "object" || Array.isArray(b) || !kat) { codes.add("P-07"); continue; }
        if (Object.keys(b).some((k) => k !== "id" && k !== "parameter")) { codes.add("P-01"); continue; }
        const erlaubteNamen = new Set(kat.parameter || []);
        const ps = b.parameter === undefined ? [] : b.parameter;
        if (!Array.isArray(ps) || ps.length > AUSGABE_GRENZEN.parameter) { codes.add("P-08"); continue; }
        const neu = { id: b.id };
        strings.push(neu.id);
        const parameter = [];
        for (const p of ps) {
          if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).some((k) => k !== "name" && k !== "wert")
            || typeof p.name !== "string" || !erlaubteNamen.has(p.name)) { codes.add("P-07"); continue; }
          const w = p.wert;
          if (typeof w === "boolean") { parameter.push({ name: p.name, wert: w }); continue; }
          if (typeof w === "number") {
            if (!Number.isFinite(w) || !erlaubt.zahlenExakt.has(String(w))) { p02("zahl_fehlt"); continue; }
            parameter.push({ name: p.name, wert: w });
            continue;
          }
          if (typeof w === "string") {
            if (w.length > AUSGABE_GRENZEN.parameterWert) { codes.add("P-08"); continue; }
            if (erlaubt.klarnamen && istAlias(w)) { codes.add("P-04"); continue; }
            const ok = erlaubt.klarnamen
              ? (PERSON_PARAM_NAMEN.has(p.name)
                ? erlaubt.labels.has(normKlar(w))
                : (erlaubt.labels.has(normKlar(w)) || erlaubt.kennungen.has(w) || erlaubt.daten.has(w) || erlaubt.zeiten.has(normZeit(w))))
              : (erlaubt.alias.has(w) || erlaubt.kennungen.has(w) || erlaubt.daten.has(w) || erlaubt.zeiten.has(normZeit(w)));
            if (!ok) {
              if (istAlias(w)) codes.add("P-04");
              else if (erlaubt.klarnamen && PERSON_PARAM_NAMEN.has(p.name)) codes.add("P-06");
              else p02("unbekannt");
              continue;
            }
            parameter.push({ name: p.name, wert: w });
            strings.push(w);
            continue;
          }
          codes.add("P-01");
        }
        if (parameter.length) neu.parameter = parameter;
        aus.push(neu);
      }
      if (codes.size) return abbruch();
      ergebnis.bausteine = aus;
    }
    if (codes.size) return abbruch();

    /* P-06 Leck-Prüfung des Betriebs (nur Zeichenketten; Schema-Feldnamen nur in Prüfkopie neutralisiert) */
    const leckStrings = schemaFelderFuerLeckpruefungNeutralisieren(strings, paket);
    const leck = leckPruefen(leckStrings, sperrliste, erlaubt.klarnamen ? { modus: "klarnamen" } : undefined);
    if (!leck || leck.ok !== true) { codes.add("P-06"); return abbruch(); }

    /* P-10 Gegenrechnung durch den Rechenkern (WP-I12) — nur wenn eingehängt; synchron, fail closed. Die Funktion
       bekommt nur die Momentaufnahme (eingefroren), nie die Anbieterausgabe selbst. */
    if (gegenrechnung !== undefined && gegenrechnung !== null) {
      let urteil = null;
      try {
        if (typeof gegenrechnung !== "function") throw new TypeError("gegenrechnung");
        urteil = gegenrechnung(Object.freeze({ ausgabe: ergebnis, paket }));
      } catch { urteil = null; }
      if (!urteil || typeof urteil !== "object" || urteil.ok !== true) { codes.add("P-10"); return abbruch(); }
    }

    return { ok: true, ergebnis, neutralisiert };
  } catch {
    codes.add("P-01");
    return p02Gruende.size
      ? { ok: false, codes: [...codes].sort(), ursachen: [...p02Gruende].sort() }
      : { ok: false, codes: [...codes].sort() };
  }
}

/* Wörter, die nach einer Zahl stehen dürfen, ohne eine Einheit zu sein. */
const FUNKTIONSWORT = new Set(["und", "oder", "bis", "sowie", "zu", "von", "am", "im", "um", "nach", "vor", "auf", "ab", "in", "laut", "bei", "für", "fuer", "ist", "war", "sind", "beträgt", "betraegt", "betragen"]);
/* Schwache Richtungswörter (Überstunden, Mehrarbeit, unter/über Soll, fehlen, zu wenig …): nur zusammen mit einer Zahl verdächtig. */
const RICHTUNGSWORT = /(?<![\p{L}])(?:[üu]e?berstunden|minusstunden|plusstunden|mehrstunden|minderstunden|mehrarbeit|minderarbeit|unterdeckung|[üu]e?berdeckung|(?:[üu]e?ber|unter)\s+(?:dem\s+)?soll|soll\s+(?:unter|über|ueber)\w*|fehl\p{L}*|zu\s+(?:wenig|viel)|rote[nr]?\s+zahlen|unterschritt\p{L}*|[üu]e?berschritt\p{L}*|unterschreit\p{L}*|[üu]e?berschreit\p{L}*|abbau|aufbau|ausgleich\p{L}*|abgebaut|aufgebaut)(?![\p{L}])/iu;
const VORZEICHENWORT = /(?<![\p{L}])(?:defizit\p{L}*|[üu]e?berschuss\p{L}*|negativ\p{L}*|positiv\p{L}*|guthaben|fehlbetrag|r[üu]e?ckstand|schulden)(?![\p{L}])/iu;

/** Das erste Wort nach einer Zahl — Satzzeichen, Klammern, Bindestriche und Schrägstrich werden übersprungen,
    am Satzende oder vor der nächsten Ziffer ist Schluss. */
function einheitNach(text, ende, erlaubt = null) {
  const folge = text.slice(ende, ende + 120);
  if (KOMMA_LISTE_FORTSETZUNG.test(folge)) return null;
  if (erlaubt && erlaubt.boolSchluessel && erlaubt.boolSchluessel.size > 0) {
    const bm = KOMMA_LISTE_BOOL_FORTSETZUNG.exec(folge);
    if (bm) {
      const bRoh = bm[2].toLowerCase();
      const bVal = bRoh === "wahr" ? "true" : bRoh === "falsch" ? "false" : bRoh;
      if (erlaubt.boolSchluessel.get(bm[1].toLowerCase())?.has(bVal)) return null;
    }
  }
  let nach = text.slice(ende, ende + 80);
  const satz = nach.search(/[.!?;](?:\s|$)|\n|\d/u);
  if (satz >= 0) nach = nach.slice(0, satz);
  const w = nach.match(/^[\s\-–—−()[\]„“"'‚‘’/:,]*(%|‰|\p{L}+)/u);
  return w ? w[1] : null;
}

/** Zahlen im Text: Wert, Vorzeichen und Einheit müssen zum Paket passen (P5, P8). */
function zahlenPruefen(rest, erlaubt, p02) {
  /* „minus 3,5“ / „plus 3,5“ vor einer Zahl sind Vorzeichen und werden wie „-3,5“ / „+3,5“ geprüft; alle anderen
     Vorzeichenwörter (Defizit, Überschuss, im Minus, negativ …) sind zweideutig und werden abgelehnt.
     Exakte snake_case-/gepunktete Kennzahl-Schlüssel aus paket.fakten (z. B. konto_negativ) werden vorab
     als Ganzwort maskiert, damit CENTRIC-eigene Schlüssel sich nicht selbst sperren. */
  const mitVz = rest.replace(/(?<![\p{L}])minus\s+(?=\d)/giu, "-").replace(/(?<![\p{L}])plus\s+(?=\d)/giu, "+");
  let vzPruef = mitVz;
  if (erlaubt.paketFaktSchluessel && erlaubt.paketFaktSchluessel.size > 0) {
    const sortiert = [...erlaubt.paketFaktSchluessel].sort((a, b) => b.length - a.length);
    for (const k of sortiert) {
      vzPruef = vzPruef.replace(new RegExp(`(?<![\\p{L}\\p{N}_.-])${reEscapePruefer(k)}(?![\\p{L}\\p{N}_.-])`, "giu"), " ");
    }
  }
  if (/(?<![\p{L}])(?:minus|plus)(?![\p{L}])/iu.test(vzPruef) || VORZEICHENWORT.test(vzPruef)) p02("vorzeichenwort");
  if (/\d/.test(mitVz) && RICHTUNGSWORT.test(vzPruef)) p02("richtung");
  if (!erlaubt.f5Freitext) {
    for (const bm of mitVz.matchAll(BOOL_AUSSAGE_GLOBAL)) {
      const bKey = bm[1].toLowerCase();
      const bRoh = bm[2].toLowerCase();
      const bVal = bRoh === "wahr" ? "true" : bRoh === "falsch" ? "false" : bRoh;
      if (!erlaubt.boolSchluessel || !erlaubt.boolSchluessel.get(bKey)?.has(bVal)) p02("bool");
    }
  }
  for (const m of mitVz.matchAll(ZAHL_MIT_VORZEICHEN)) {
    const [, vz, ziffern] = m;
    const z = normZahl(ziffern);
    if (z === null || !erlaubt.zahlen.has(z)) { p02("zahl_fehlt"); continue; }
    const minus = !!vz && /[-−–]/.test(vz);
    const v = erlaubt.vorzeichen.get(z);
    /* P9: Vorzeichen stimmen überein — ein negativer Paketwert wird nur mit „-“/„minus“ genannt, ein positiver nie damit.
       Beträge aus Fundstellen (ohne Zahlenfakt) haben kein Vorzeichen. */
    if (v) {
      if (minus && !v.neg) p02("vorzeichen");
      if (!minus && v.neg && !v.pos) p02("vorzeichen");
    } else if (minus) p02("vorzeichen");
    if (vz === "+" && !erlaubt.zahlenExakt.has(z)) p02("vorzeichen");
    /* F5-Freitext/Übersetzung besitzt keine Kennzahl-Einheiten im Faktenpaket; Wert- und Vorzeichenbindung oben gelten weiter. */
    if (erlaubt.f5Freitext) continue;
    const einheitWort = einheitNach(mitVz, m.index + (vz ? vz.length : 0) + ziffern.length, erlaubt);
    const code = einheitWort ? einheitCode(einheitWort) : null;
    if (code) { if (!erlaubt.einheiten[code].has(z)) p02("einheit"); continue; }
    /* Fundstelle („§ 5 ArbZG“, „Art. 9“, „Artikel 15“): die Zahl stammt aus regel.fundstelle bzw. F9-Handbuchtext. */
    if (/(?:§|Art\.?|Artikel)\s*$/iu.test(mitVz.slice(0, m.index))) continue;
    /* P8: Nach einer Zahl folgt nur ein bekanntes Einheitenwort oder ein Funktionswort — sonst (Sekunden, Wochen,
       Euro, Jahre, pro/je Woche, Dienste …) ist die Einheit unbekannt; auch hinter Klammer, Bindestrich, Schrägstrich. */
    const f16FolgeOk = einheitWort && erlaubt.f16Folgewoerter && erlaubt.f16Folgewoerter.has(z)
      && erlaubt.f16Folgewoerter.get(z).has(einheitWort.toLowerCase());
    if (einheitWort && !FUNKTIONSWORT.has(einheitWort.toLowerCase()) && !f16FolgeOk) { p02("einheit"); continue; }
    /* Eine Zahl, die im Paket eine Einheit hat, steht entweder mit dieser Einheit oder direkt hinter dem Feldnamen
       („ruhezeit.ist 660“, „plan.stunden: 30“, „Plan.Stunden beträgt 30“, „Legalitaet wochenstunden: 30“) — nie nackt („Alter 660“). */
    if (erlaubt.feldZahlen.has(z) && !erlaubt.ohneEinheit.has(z)) {
      const vor = mitVz.slice(0, m.index).replace(/\s+(?:beträgt|betraegt|betragen|ist|sind)\s*$/iu, " ");
      const felder = erlaubt.feldZahlen.get(z);
      const davor = (vor.match(/(\S+)\s*$/) || ["", ""])[1].replace(/[:,;]+$/, "").toLowerCase();
      const paarM = vor.match(/(\S+)\s+(\S+)\s*$/);
      const davorPaar = paarM
        ? `${paarM[1].replace(/[:,;]+$/, "").toLowerCase()}.${paarM[2].replace(/[:,;]+$/, "").toLowerCase()}`
        : "";
      if (!felder.has(davor) && !(davorPaar && felder.has(davorPaar))) p02("feldbindung");
    }
  }
}

/** Prüft einen Text. null = abgelehnt (Codes in `codes`). */
function textPruefen(text, erlaubt, codes, p02) {
  if ([...text].length > AUSGABE_GRENZEN.text) { codes.add("P-08"); return null; }
  /* P7: normalisieren, unsichtbare Zeichen entfernen, dann erst prüfen. */
  const d = ohneUnsichtbare(text.normalize("NFKC"));
  if (d.trim().length === 0) { codes.add("P-08"); return null; }
  let ohneErlaubteKlammern = d;
  if (erlaubt.f5Platzhalter && erlaubt.f5Platzhalter.size > 0) {
    ohneErlaubteKlammern = d.replace(F5_PLATZHALTER_MUSTER, (m, k) => (erlaubt.f5Platzhalter.has(k) ? " " : m));
  }
  if (KLAMMER.test(ohneErlaubteKlammern)) codes.add("P-09");
  if (TAGARTIG.test(d) || ENTITAET.test(d) || LINK.test(d) || ROLLENMARKE.test(d) || ANWEISUNG.test(d) || ZAUN.test(d) || KODIERT.test(d)
    || FREMDE_SCHRIFT.test(d)) codes.add("P-05");
  for (const m of d.matchAll(DOMAINARTIG)) {
    const t = m[0].toLowerCase();
    if (FELDNAMEN_KLEIN.has(t) || (erlaubt.paketSchluessel && erlaubt.paketSchluessel.has(t))) continue;
    const labels = t.split(".");
    if (/^[a-z]{2,}$/.test(labels[labels.length - 1]) && labels.some((l) => /[a-z]/.test(l))) codes.add("P-05");
    else if (/\d/.test(t) && labels.some((l) => /[a-z]/.test(l))) p02("unbekannt");
  }
  if (MERKMAL.test(d)) codes.add("P-03");
  if (FREMDE_ZIFFER.test(d)) p02("zahl_fehlt");
  if (codes.size) return null;

  /* Neutralisieren: Leerraum glätten (Tags/Trenner gibt es hier nicht mehr). */
  const sauber = fremdtextBereinigen(d);
  if (sauber.length === 0) { codes.add("P-08"); return null; }

  let rest = sauber;
  for (const m of rest.matchAll(ALIAS_KANDIDAT)) {
    if (erlaubt.klarnamen || !erlaubt.alias.has(m[0])) codes.add("P-04");
  }
  rest = rest.replace(ALIAS_KANDIDAT, " ");
  if (erlaubt.klarnamen && unbekannteNamenVorhanden(rest, erlaubt)) codes.add("P-06");
  for (const m of rest.matchAll(DATUM)) if (!erlaubt.daten.has(m[0])) p02("datum");
  rest = rest.replace(DATUM, " ");
  for (const m of rest.matchAll(DATUM_DE)) {
    const iso = normDatumDe(m[1], m[2], m[3]);
    if (!iso || !erlaubt.daten.has(iso)) p02("datum");
  }
  rest = rest.replace(DATUM_DE, " ");
  for (const m of rest.matchAll(MONAT_ISO)) if (!erlaubt.monate.has(m[1])) p02("datum");
  rest = rest.replace(MONAT_ISO, " ");
  for (const m of rest.matchAll(ZEIT)) if (!erlaubt.zeiten.has(normZeit(m[0]))) p02("zeit");
  rest = rest.replace(ZEIT, " ");
  if (erlaubt.paketSchluesselMitZiffern && erlaubt.paketSchluesselMitZiffern.size > 0) {
    const sortiert = [...erlaubt.paketSchluesselMitZiffern].sort((a, b) => b.length - a.length);
    for (const k of sortiert) {
      rest = rest.replace(new RegExp(`(?<![A-Za-z0-9_.-])${reEscapePruefer(k)}(?![A-Za-z0-9_.-])`, "gi"), " ");
    }
  }
  zahlenPruefen(rest, erlaubt, p02);
  /* Jede Zahl muss aus dem Paket stammen — auch in Verkleidung: Zahlwörter (auch zusammengesetzt und
     gebeugt), Mengen-/Bruchwörter (halb, Dutzend, Viertel, Paar, -fach), Ordnungszahlen, römische
     Ziffern, Brüche (1/2), Tausendertrenner (1.000 ist 1000, nicht 1), Ziffern mit Einheit/Exponent
     (1e3, 5k, 3x), Ziffern anderer Schriften und Bruch-/Hochzeichen. Nur im F5-Übersetzungspfad ins
     Englische (`f5Englisch`: `f5Freitext` plus separates `k1`-Block „Sprache: en“) bleiben normale
     englische Wörter (`ENGLISCH`) und einzelne Buchstaben (`ROEMISCH_EINZELN`) erlaubt; deutsche
     F5-Vorlagen-/Stichwort-Politur, pl/tr und alle übrigen P-02- und Schutzprüfungen gelten weiter. */
  const fremdZahlwort = !erlaubt.f5Englisch && (ENGLISCH.test(rest) || ROEMISCH_EINZELN.test(rest));
  if (zahlwoerterIn(rest, erlaubt) || MENGENWORT.test(rest) || fremdZahlwort || ROEMISCH.test(rest)
    || MENGEN_ZUSAMMENSETZUNG.test(rest) || EIN_EINHEIT.test(rest) || ABKUERZUNG_MENGE.test(rest) || ORDINAL_ZIFFER.test(rest)) p02("zahlwort");
  if (ZIFFER_BUCHSTABE.test(rest)) p02("einheit");
  if (BRUCH.test(rest) || TAUSENDER.test(rest) || MAL_AN_ZIFFER.test(rest)) p02("zahl_fehlt");
  /* Ziffer direkt hinter einem Buchstaben (m2, H2O, V2): nur als Teil einer Kennung des Pakets oder der exakten paket.funktion zulässig. */
  let ohneKennungen = rest;
  for (const k of erlaubt.kennungen) if (/\d/.test(k)) ohneKennungen = ohneKennungen.split(k).join(" ");
  if (erlaubt.funktionId) {
    ohneKennungen = ohneKennungen.replace(new RegExp(`(?<![A-Za-z0-9_.-])${reEscapePruefer(erlaubt.funktionId)}(?![A-Za-z0-9_.-])`, "g"), " ");
  }
  if (/\p{L}\d/u.test(ohneKennungen)) p02("alias");
  for (const re of [BEZEICHNER_CAMEL, BEZEICHNER_UNTERSTRICH]) {
    for (const m of rest.matchAll(re)) {
      const w = m[0];
      if (!erlaubt.kennungen.has(w) && !FELDNAMEN.includes(w) && !istAlias(w)
        && !(erlaubt.kennzahlSegmente && (erlaubt.kennzahlSegmente.has(w) || erlaubt.kennzahlSegmente.has(w.toLowerCase())))) {
        p02("alias");
      }
    }
  }
  if (codes.size) return null;
  return { text: sauber, neutralisiert: sauber !== text };
}
