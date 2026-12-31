/* ==========================================================================
   ALT-01 — Gemeinsames Datenmodell für den Altplanimport (§ 2)

   Reines, abhängigkeitsfreies Vertragsmodul ohne Netz-, Datei- oder
   Speicherzugriff. Dient Excel/ODS/CSV/Copy-Paste, künftigen PDF-/Bild-
   Pfaden sowie der manuellen Korrektur als einheitliche Datenbasis.

   Datenschutz-Invariante (Art. 9 DSGVO):
   - Bei `zustand === "abwesenheit"` wird ausschließlich der neutrale Text
     `"Abwesenheit (Art nicht übernommen)"` gespeichert. Originaltext, Grund,
     Diagnose oder Abwesenheitsart werden niemals übernommen.
   - Mehrfachschichten je `(personId, datum)` bleiben stets als Array erhalten
     und werden niemals als Dubletten verworfen.
   ========================================================================== */

export const ALTPLAN_MODELL_VERSION = 1;

export const ZELL_ZUSTAENDE = Object.freeze([
  "dienst",
  "leer",
  "dienstfrei",
  "abwesenheit",
  "nicht_sichtbar",
  "nicht_lesbar",
]);

export const QUELLE_STATUS = Object.freeze([
  "eindeutig",
  "unsicher",
  "unklar",
  "ausgelassen",
  "fehler",
]);

export const BLATT_KLASSEN = Object.freeze([
  "aktiv",
  "ausgeblendet",
  "historisch",
  "duplikat",
  "alternative_version",
  "leer",
]);

export const ZEILEN_ROLLEN = Object.freeze([
  "kopfzeile",
  "wiederholte_kopfzeile",
  "daten",
  "summenzeile",
  "fussnote",
  "kontrollzeile",
  "leer",
  "legende",
]);

export const ALTPLAN_FORMATE = Object.freeze([
  "xlsx",
  "xlsm",
  "xlsb",
  "xls",
  "ods",
  "csv",
  "tsv",
  "txt",
  "copy_paste",
  "pdf",
  "bild",
  "unbekannt",
]);

export const ABWESENHEIT_TEXT = "Abwesenheit (Art nicht übernommen)";

const ZUSTAND_MENGE = new Set(ZELL_ZUSTAENDE);
const STATUS_MENGE = new Set(QUELLE_STATUS);
const BLATT_KLASSE_MENGE = new Set(BLATT_KLASSEN);
const FORMAT_MENGE = new Set(ALTPLAN_FORMATE);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((el) => hatVerbotenenSchluessel(el, gesehen));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function sauberText(wert, maxLen = 500) {
  if (typeof wert !== "string") return "";
  return wert.replace(STEUERZEICHEN_RE, "").trim().slice(0, maxLen);
}

function posGanzzahlOderUndef(wert) {
  if (wert === undefined || wert === null) return undefined;
  if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert < 1) {
    throw new RangeError("Positionsangabe muss eine positive ganze Zahl sein.");
  }
  return wert;
}

function bboxPruefen(bbox) {
  if (bbox === undefined || bbox === null) return undefined;
  if (!Array.isArray(bbox) || bbox.length !== 4) {
    throw new TypeError("bbox muss ein Array [x, y, w, h] sein.");
  }
  const [x, y, w, h] = bbox;
  if (![x, y, w, h].every((v) => typeof v === "number" && Number.isFinite(v))) {
    throw new TypeError("bbox darf nur endliche Zahlen enthalten.");
  }
  if (w < 0 || h < 0) {
    throw new RangeError("bbox-Breite und -Höhe dürfen nicht negativ sein.");
  }
  return Object.freeze([x, y, w, h]);
}

/* ------------------ Konservative Zustands-Klassifikatoren ------------------
   Ausschließlich rein deterministische Marker ohne Diagnose-Speicherung.
   Gesundheits- und Schutzbegriffe sind vollständig an
   `server/lib/intelligence/leckpruefung.mjs` (GESUNDHEIT_WORT / GESUNDHEIT_STAMM)
   ausgerichtet (plus häufige Altplan-Begriffe wie grippe, migraene, diabetes,
   infekt, psych). Spezielle/besondere Kategorien werden sofort als
   `abwesenheit` mit dem neutralen Fixtext `ABWESENHEIT_TEXT` klassifiziert;
   Originaltext, Grund und Diagnose werden verworfen.                        */
export const DIENSTFREI_MARKER = Object.freeze(new Set([
  "-", "—", "–",
  "frei", "dienstfrei", "df",
  "ruhe", "ruhet", "ruhetag", "rt", "rd",
  "fza", "glz", "ausgleich", "off",
  "wo", "we",
  "feiertag", "ft",
  "f-tag", "ftag", "x-frei",
]));
export const FEIERTAG_MARKER = Object.freeze(new Set(["ft", "feiertag"]));
const ABWESENHEIT_EXAKT_RE = /^(?:k|kr|au|aub|krk|krank|krankheit|u|ur|url|urlaub|su|sonderurlaub|bu|bildungsurlaub|ez|elz|elternzeit|ms|mu|mushu|mutterschutz|reha|kur|ku|kh|gk|uk|ue|sv|bsch|kvk|ak|fb|fortbildung|schulung|pflegezeit|bv|beschaeftigungsverbot|abw|abwesend|entschuldigt|unentschuldigt|streik|kindkrank|kk|bem|gdb|chemo|hiv|aids|dement)$/i;
const BERUF_AUSNAHME_RE = /(?:kinder)?krankenpfleg(?:er|erin|erinnen|ehelfer|ehelferin|ehilfe|e)?/g;
const GESUNDHEIT_UND_ABW_WORT = new Set([
  "krank", "kranke", "kranker", "krankheit", "krankheiten", "krankmeldung", "krankgemeldet",
  "krankgeschrieben", "au", "aub", "erkrankt", "erkrankung", "diagnose", "diagnosen",
  "arzt", "aerztin", "aerztlich", "arzttermin", "arztbesuch", "attest", "kur", "bem",
  "schwanger", "schwangere", "schwangerschaft", "mutterschutz", "muschg",
  "beschaeftigungsverbot", "stillzeit", "stillend", "entbindung", "elternzeit",
  "pflegezeit", "familienpflegezeit", "schwerbehindert", "schwerbehinderte",
  "schwerbehinderung", "gdb", "behinderung", "behindert", "minderjaehrig", "minderjaehrige",
  "jugendlich", "jugendliche", "jarbschg", "einwilligung", "einwilligungen",
  "gesundheitlich", "gesundheitszustand", "gesundheitsdaten", "psychisch", "depression",
  "burnout", "infektion", "infekt", "covid", "corona", "impfung", "impfstatus", "masern",
  "masernschutz", "ifsg", "operation", "unfall", "verletzung", "sucht", "allergie",
  "wiedereingliederung", "arbeitsunfaehig", "arbeitsunfaehigkeit",
  "reha", "chemo", "hiv", "aids", "dement",
  "grippe", "migraene", "diabetes", "krebs", "urlaub", "sonderurlaub", "bildungsurlaub",
  "abwesend", "abwesenheit", "kindkrank",
  "fieber", "erkaeltet", "erkaeltung", "quarantaene", "therapie", "schmerz", "schmerzen", "krnk",
  "betriebsrat", "personalrat", "mitarbeitervertretung", "schwerbehindertenvertretung", "gewerkschaft", "mav", "sbv",
]);
const GESUNDHEIT_UND_ABW_STAMM = [
  "krankmeld", "krankgeschrieb", "krankgemeld", "krankheit", "arbeitsunfaehig", "erkrank",
  "diagnos", "schwanger", "mutterschutz", "muschg", "beschaeftigungsverbot", "schwerbehind",
  "wiedereingliederung", "minderjaehrig", "jarbschg", "sgbix", "einwilligung",
  "gesundheitszustand", "gesundheitsdaten", "gesundheitlich", "arztbesuch", "arzttermin",
  "aerztlich", "attest", "entbindung", "stillzeit", "elternzeit", "pflegezeit",
  "depression", "burnout", "impfstatus", "masernschutz", "hamburgermodell",
  "kranken", "krebs", "rehabilit", "klinik", "insulin", "chemotherap", "dialys",
  "demenz", "onkolog", "psychiatr", "psychotherap", "medikament", "tumor", "fehlgeburt",
  "grippe", "migraen", "diabet", "infekt", "psych", "covid", "corona",
  "sonderurlaub", "bildungsurlaub", "abwesenheit",
  "fieber", "erkaelt", "quarant", "therap", "schmerz", "krnk",
  "betriebsrat", "personalrat", "mitarbeitervertretung", "schwerbehindertenvertretung", "gewerkschaft",
];

function normalisiereFuerAbwesenheit(text) {
  return String(text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function istEinzelAbwesenheitsHinweis(s) {
  const norm = normalisiereFuerAbwesenheit(s);
  if (!norm) return false;
  if (ABWESENHEIT_EXAKT_RE.test(norm)) return true;
  if (/\bsgb\s+ix\b/.test(norm)) return true;
  const bereinigt = norm.replace(BERUF_AUSNAHME_RE, " ");
  const woerter = bereinigt.split(/\s+/).filter(Boolean);
  if (woerter.some((w) => GESUNDHEIT_UND_ABW_WORT.has(w))) return true;
  const kompakt = bereinigt.replace(/\s+/g, "");
  return GESUNDHEIT_UND_ABW_STAMM.some((st) => kompakt.includes(st));
}

/**
 * Prüft konservativ, ob ein Zelltext auf eine Abwesenheit oder Art.-9-Angabe hindeutet.
 * Liefert ausschließlich Boolean — niemals Art oder Grund.
 * @param {unknown} text
 * @returns {boolean}
 */
export function istAbwesenheitsHinweis(text) {
  const s = sauberText(typeof text === "string" ? text : "", 240);
  if (!s) return false;
  if (istEinzelAbwesenheitsHinweis(s)) return true;
  /* Kombi-Zellen (z. B. U/FT, K/F, F (K)); kein Komma-Split, damit "Nachname, Vorname" unberührt bleibt. */
  const teile = s.split(/[\r\n/;+()&]+/).map((t) => t.trim()).filter(Boolean);
  return teile.length > 1 && teile.some((t) => istEinzelAbwesenheitsHinweis(t));
}

export const QUALIFIKATION_MARKER = Object.freeze({
  FK: Object.freeze({ code: "FK", label: "Fachkraft", status: "pruefen", mehrdeutig: false, bestaetigt: false }),
  PPK: Object.freeze({ code: "PPK", label: "PPK", status: "pruefen", mehrdeutig: true, bestaetigt: false }),
  S34A: Object.freeze({ code: "S34A", label: "§ 34a", status: "pruefen", mehrdeutig: false, bestaetigt: false }),
  SL: Object.freeze({ code: "SL", label: "SL", status: "klaeren", mehrdeutig: true, bestaetigt: false }),
});

const UNSICHTBAR_MODELL_RE = /(?:\uFEFF|\u200B|\u200C|\u200D|\u2060|\u00AD)/g;
const SONDER_LEER_MODELL_RE = /[\u00A0\u2007\u202F]/g;

/**
 * Prüft konservativ, ob ein Zelltext auf einen dienstfreien Tag hindeutet.
 * `FZA` (Freizeitausgleich) gilt ausdrücklich als `dienstfrei`, nie als Schicht oder Abwesenheit.
 * @param {unknown} text
 * @returns {boolean}
 */
export function istDienstfreiHinweis(text) {
  if (typeof text !== "string") return false;
  const bereinigt = sauberText(
    text.replace(UNSICHTBAR_MODELL_RE, "").replace(SONDER_LEER_MODELL_RE, " "),
    80,
  ).toLowerCase();
  if (!bereinigt) return false;
  if (DIENSTFREI_MARKER.has(bereinigt)) return true;
  if (/[a-zäöü]/i.test(bereinigt)) {
    const ohneSatzzeichen = bereinigt.replace(/[.,;:!?]+$/g, "").trim();
    return Boolean(ohneSatzzeichen && DIENSTFREI_MARKER.has(ohneSatzzeichen));
  }
  return false;
}

const QUAL_S34A_RE = /^(?:§\s*34\s*a(?:\s+gewo)?|34\s*a(?:\s+gewo)?)$/i;
const QUAL_FK_RE = /^fk\.?$/i;
const QUAL_PPK_RE = /^ppk\.?$/i;
const QUAL_SL_RE = /^sl\.?$/i;

/**
 * Erkennt bekannte Qualifikationsmarker (`FK`, `PPK`, `§ 34a`, `SL`) strikt fail-closed.
 * Erfindet niemals Qualifikationen (`bestaetigt` ist immer `false`), verwirft Abwesenheits-
 * und Art.-9-Zusätze spurlos und gibt unbekannte Rohwerte niemals zurück.
 * @param {unknown} text
 */
export function erkenneQualifikationsMarker(text) {
  if (typeof text !== "string") {
    return Object.freeze({ marker: Object.freeze([]), abwesenheitOderSchutzEntfernt: false, unbekanntAnzahl: 0 });
  }
  const bereinigt = sauberText(
    text.replace(UNSICHTBAR_MODELL_RE, "").replace(SONDER_LEER_MODELL_RE, " "),
    240,
  );
  if (!bereinigt) {
    return Object.freeze({ marker: Object.freeze([]), abwesenheitOderSchutzEntfernt: false, unbekanntAnzahl: 0 });
  }
  const teile = bereinigt.split(/[\r\n,;/+|&()[\]]+/).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const gesehen = new Set();
  const marker = [];
  let abwesenheitOderSchutzEntfernt = false;
  let unbekanntAnzahl = 0;

  for (const teil of teile) {
    if (istAbwesenheitsHinweis(teil)) {
      abwesenheitOderSchutzEntfernt = true;
      continue;
    }
    let eintrag = null;
    if (QUAL_S34A_RE.test(teil)) eintrag = QUALIFIKATION_MARKER.S34A;
    else if (QUAL_FK_RE.test(teil)) eintrag = QUALIFIKATION_MARKER.FK;
    else if (QUAL_PPK_RE.test(teil)) eintrag = QUALIFIKATION_MARKER.PPK;
    else if (QUAL_SL_RE.test(teil)) eintrag = QUALIFIKATION_MARKER.SL;
    if (eintrag) {
      if (!gesehen.has(eintrag.code)) {
        gesehen.add(eintrag.code);
        marker.push(eintrag);
      }
    } else {
      unbekanntAnzahl += 1;
    }
  }
  return Object.freeze({
    marker: Object.freeze(marker),
    abwesenheitOderSchutzEntfernt,
    unbekanntAnzahl,
  });
}

/**
 * Gibt für Abwesenheitszellen stets den neutralen Datenschutz-Fixtext zurück.
 * @returns {string}
 */
export function neutralisiereAbwesenheitText() {
  return ABWESENHEIT_TEXT;
}

/* -------------------------- Vertrags-Konstruktoren ------------------------- */

/**
 * Validiert und normalisiert einen Quellenverweis (`quelle`).
 * Bei `optionen.abwesenheit === true` wird `originalText` strikt verworfen.
 */
export function erstelleQuelle(roh, optionen = {}) {
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    throw new TypeError("quelle muss ein gültiges Objekt ohne Prototyp-Schlüssel sein.");
  }
  const formatRoh = sauberText(roh.format, 32).toLowerCase();
  const format = FORMAT_MENGE.has(formatRoh) ? formatRoh : "unbekannt";
  const statusRoh = sauberText(roh.status, 24).toLowerCase();
  if (!STATUS_MENGE.has(statusRoh)) {
    throw new TypeError(`Ungültiger Quellenstatus: ${statusRoh || "(leer)"}.`);
  }
  const erkannteRolle = sauberText(roh.erkannteRolle, 64) || "unbekannt";
  const zuordnungsgrund = sauberText(roh.zuordnungsgrund, 160) || (optionen.abwesenheit ? "abwesenheit_neutralisiert" : "unbekannt");

  const blatt = sauberText(roh.blatt, 128) || undefined;
  const seite = posGanzzahlOderUndef(roh.seite);
  const zeile = posGanzzahlOderUndef(roh.zeile);
  const spalte = posGanzzahlOderUndef(roh.spalte);
  const zelle = sauberText(roh.zelle, 24) || undefined;
  const bbox = bboxPruefen(roh.bbox);
  const originalText = optionen.abwesenheit
    ? undefined
    : (roh.originalText !== undefined && roh.originalText !== null ? sauberText(String(roh.originalText), 500) : undefined);

  const aus = {
    format,
    ...(blatt !== undefined ? { blatt } : {}),
    ...(seite !== undefined ? { seite } : {}),
    ...(zeile !== undefined ? { zeile } : {}),
    ...(spalte !== undefined ? { spalte } : {}),
    ...(zelle !== undefined ? { zelle } : {}),
    ...(bbox !== undefined ? { bbox } : {}),
    erkannteRolle,
    zuordnungsgrund,
    status: statusRoh,
    ...(originalText !== undefined ? { originalText } : {}),
  };
  return Object.freeze(aus);
}

/**
 * Validiert und normalisiert einen einzelnen Altplan-Zelleintrag.
 * `abwesenheit` erzwingt strikt `ABWESENHEIT_TEXT` ohne Originaltext/Grund.
 */
export function erstelleZellEintrag(roh) {
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    throw new TypeError("Eintrag muss ein gültiges Objekt ohne Prototyp-Schlüssel sein.");
  }
  const zustandRoh = sauberText(roh.zustand, 32).toLowerCase();
  if (!ZUSTAND_MENGE.has(zustandRoh)) {
    throw new TypeError(`Ungültiger Zellzustand: ${zustandRoh || "(leer)"}.`);
  }
  const rohOriginal = istObjekt(roh.quelle) ? roh.quelle.originalText : undefined;
  const hatAbwesenheitText = (typeof roh.anzeigeText === "string" && istAbwesenheitsHinweis(roh.anzeigeText))
    || (typeof roh.kuerzel === "string" && istAbwesenheitsHinweis(roh.kuerzel))
    || (typeof rohOriginal === "string" && istAbwesenheitsHinweis(rohOriginal));
  const istAbwesenheit = zustandRoh === "abwesenheit" || hatAbwesenheitText;
  const zustand = istAbwesenheit ? "abwesenheit" : zustandRoh;
  const quelleEingabe = istAbwesenheit && zustandRoh !== "abwesenheit" && istObjekt(roh.quelle)
    ? { ...roh.quelle, zuordnungsgrund: "abwesenheit_neutralisiert" }
    : roh.quelle;
  const quelle = erstelleQuelle(quelleEingabe, { abwesenheit: istAbwesenheit });

  const personId = sauberText(roh.personId, 120) || undefined;
  const datum = sauberText(roh.datum, 32) || undefined;
  const beginn = istAbwesenheit ? undefined : (sauberText(roh.beginn, 16) || undefined);
  const ende = istAbwesenheit ? undefined : (sauberText(roh.ende, 16) || undefined);
  const kuerzel = istAbwesenheit ? undefined : (sauberText(roh.kuerzel, 64) || undefined);

  let dauerMinuten;
  if (!istAbwesenheit && roh.dauerMinuten !== undefined && roh.dauerMinuten !== null) {
    if (typeof roh.dauerMinuten !== "number" || !Number.isSafeInteger(roh.dauerMinuten) || roh.dauerMinuten < 0) {
      throw new RangeError("dauerMinuten muss eine nicht-negative ganze Zahl sein.");
    }
    dauerMinuten = roh.dauerMinuten;
  }

  const anzeigeText = istAbwesenheit
    ? ABWESENHEIT_TEXT
    : (roh.anzeigeText !== undefined && roh.anzeigeText !== null ? sauberText(String(roh.anzeigeText), 500) : undefined);

  const unsicherheitsgruende = Array.isArray(roh.unsicherheitsgruende)
    ? Object.freeze(
      roh.unsicherheitsgruende
        .filter((g) => typeof g === "string" && g.trim())
        .map((g) => sauberText(g, 80))
        .slice(0, 16),
    )
    : Object.freeze([]);

  const formelVorhanden = roh.formelVorhanden === true;
  const zahlenformat = !istAbwesenheit && roh.zahlenformat ? sauberText(String(roh.zahlenformat), 120) : undefined;
  const stilHinweis = !istAbwesenheit && istObjekt(roh.stilHinweis) && !hatVerbotenenSchluessel(roh.stilHinweis)
    ? Object.freeze({
      ...(typeof roh.stilHinweis.rgb === "string" ? { rgb: sauberText(roh.stilHinweis.rgb, 16) } : {}),
      ...(typeof roh.stilHinweis.theme === "number" && Number.isInteger(roh.stilHinweis.theme) ? { theme: roh.stilHinweis.theme } : {}),
      ...(typeof roh.stilHinweis.tint === "number" && Number.isFinite(roh.stilHinweis.tint) ? { tint: roh.stilHinweis.tint } : {}),
      ...(typeof roh.stilHinweis.patternType === "string" ? { patternType: sauberText(roh.stilHinweis.patternType, 32) } : {}),
    })
    : undefined;

  return Object.freeze({
    ...(personId !== undefined ? { personId } : {}),
    ...(datum !== undefined ? { datum } : {}),
    zustand,
    ...(beginn !== undefined ? { beginn } : {}),
    ...(ende !== undefined ? { ende } : {}),
    ...(dauerMinuten !== undefined ? { dauerMinuten } : {}),
    ...(kuerzel !== undefined ? { kuerzel } : {}),
    ...(anzeigeText !== undefined ? { anzeigeText } : {}),
    ...(formelVorhanden ? { formelVorhanden: true } : {}),
    ...(zahlenformat !== undefined ? { zahlenformat } : {}),
    ...(stilHinweis && Object.keys(stilHinweis).length > 0 ? { stilHinweis } : {}),
    ...(unsicherheitsgruende.length > 0 ? { unsicherheitsgruende } : {}),
    quelle,
  });
}

/**
 * Validiert und normalisiert den Vollständigkeitsblock (fail-closed bei Widerspruch).
 */
export function erstelleVollstaendigkeit(roh = {}) {
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    throw new TypeError("vollstaendigkeit muss ein gültiges Objekt sein.");
  }
  const verarbeitet = roh.verarbeitet ?? 0;
  const gesamt = roh.gesamt ?? verarbeitet;
  if (!Number.isSafeInteger(verarbeitet) || verarbeitet < 0) {
    throw new RangeError("verarbeitet muss eine nicht-negative ganze Zahl sein.");
  }
  if (!Number.isSafeInteger(gesamt) || gesamt < 0 || verarbeitet > gesamt) {
    throw new RangeError("gesamt muss eine ganze Zahl >= verarbeitet sein.");
  }
  const abgeschnitten = roh.abgeschnitten === true;
  const kiZeitfensterAbgeschnitten = roh.kiZeitfensterAbgeschnitten === true;
  const rechnerischKomplett = verarbeitet === gesamt && !abgeschnitten && !kiZeitfensterAbgeschnitten;
  const komplett = roh.komplett === undefined ? rechnerischKomplett : Boolean(roh.komplett) && rechnerischKomplett;
  return Object.freeze({
    verarbeitet,
    gesamt,
    komplett,
    abgeschnitten,
    kiZeitfensterAbgeschnitten,
  });
}

/**
 * Kennzeichnet einen ausgelassenen Bereich mit explizitem Grund (ohne stillen Verlust).
 */
export function markiereAusgelassenenBereich(roh) {
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    throw new TypeError("Ausgelassener Bereich muss ein gültiges Objekt sein.");
  }
  const grund = sauberText(roh.grund, 80);
  if (!grund) throw new TypeError("grund ist für ausgelassene Bereiche Pflicht.");
  const quelle = erstelleQuelle(roh.quelle || {
    format: "unbekannt",
    erkannteRolle: "ausgelassen",
    zuordnungsgrund: grund,
    status: "ausgelassen",
  }, { abwesenheit: roh.abwesenheit === true });

  const aus = {
    grund,
    ...(roh.beschreibung ? { beschreibung: sauberText(String(roh.beschreibung), 300) } : {}),
    ...(Number.isSafeInteger(roh.zeilenAnzahl) && roh.zeilenAnzahl >= 0 ? { zeilenAnzahl: roh.zeilenAnzahl } : {}),
    ...(Number.isSafeInteger(roh.spaltenAnzahl) && roh.spaltenAnzahl >= 0 ? { spaltenAnzahl: roh.spaltenAnzahl } : {}),
    ...(Number.isSafeInteger(roh.zellenAnzahl) && roh.zellenAnzahl >= 0 ? { zellenAnzahl: roh.zellenAnzahl } : {}),
    quelle,
  };
  return Object.freeze(aus);
}

/**
 * Validiert eine Liste von Einträgen und trennt gültige Einträge sauber von Fehlern.
 */
export function normalisiereAltplanEintraege(rohListe) {
  if (!Array.isArray(rohListe)) {
    return {
      eintraege: Object.freeze([]),
      fehler: Object.freeze([{ index: -1, meldung: "Einträge müssen ein Array sein." }]),
      abgewiesen: 1,
    };
  }
  const eintraege = [];
  const fehler = [];
  for (let i = 0; i < rohListe.length; i++) {
    try {
      eintraege.push(erstelleZellEintrag(rohListe[i]));
    } catch (e) {
      fehler.push({ index: i, meldung: String(e && e.message ? e.message : "Ungültiger Eintrag.") });
    }
  }
  return {
    eintraege: Object.freeze(eintraege),
    fehler: Object.freeze(fehler),
    abgewiesen: fehler.length,
  };
}

/**
 * Gruppiert Einträge nach `(personId, datum)` als Map.
 * Legitime Mehrfachschichten (z. B. Früh + Bereitschaft oder geteilte Dienste)
 * bleiben stets als Array erhalten.
 */
export function gruppiereNachPersonDatum(eintraege) {
  const gruppen = new Map();
  if (!Array.isArray(eintraege)) return gruppen;
  for (const e of eintraege) {
    if (!e || typeof e !== "object") continue;
    if (!e.personId || !e.datum) continue;
    const schluessel = `${e.personId}\0${e.datum}`;
    let liste = gruppen.get(schluessel);
    if (!liste) {
      liste = [];
      gruppen.set(schluessel, liste);
    }
    liste.push(e);
  }
  return gruppen;
}

function eintragQuellSignatur(e) {
  const q = e.quelle || {};
  return JSON.stringify([
    q.format || "",
    q.blatt || "",
    q.seite || 0,
    q.zeile || 0,
    q.spalte || 0,
    q.zelle || "",
    e.personId || "",
    e.datum || "",
    e.zustand || "",
    e.kuerzel || "",
    e.beginn || "",
    e.ende || "",
    e.zustand === "abwesenheit" ? ABWESENHEIT_TEXT : (e.anzeigeText || ""),
  ]);
}

function kanonischJson(wert) {
  if (wert === null || typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischJson).join(",")}]`;
  const keys = Object.keys(wert).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`).join(",")}}`;
}

/**
 * Führt mehrere Teilergebnisse verlustfrei zusammen:
 * - Summiert `verarbeitet` und `gesamt`, OR-verknüpft Abbruchflags.
 * - Dedupliziert ausschließlich exakt identische Quell-Einträge (gleiches Blatt/
 *   Seite/Zeile/Spalte/Zelle + identischer Inhalt).
 * - Legitime Mehrfachschichten je `(personId, datum)` aus verschiedenen Zellen
 *   oder Zeilen bleiben vollständig erhalten.
 */
export function fuehreTeilergebnisseZusammen(ergebnisse) {
  if (!Array.isArray(ergebnisse)) {
    throw new TypeError("ergebnisse muss ein Array sein.");
  }
  const gesehenEintraege = new Set();
  const eintraege = [];
  const ausgelasseneBereiche = [];
  const gesehenAusgelassen = new Set();
  const hinweise = [];
  const gesehenHinweise = new Set();
  const blaetter = [];
  const gesehenBlaetter = new Set();
  let verarbeitet = 0;
  let gesamt = 0;
  let abgeschnitten = false;
  let kiZeitfensterAbgeschnitten = false;
  let ok = ergebnisse.length > 0;
  let teileKomplett = ergebnisse.length > 0;
  const chunkFehler = [];

  for (let teilIdx = 0; teilIdx < ergebnisse.length; teilIdx++) {
    const teil = ergebnisse[teilIdx];
    if (!istObjekt(teil)) {
      ok = false;
      teileKomplett = false;
      chunkFehler.push(Object.freeze({ chunkIndex: teilIdx, code: "CHUNK_UNGUELTIG", meldung: "Teilergebnis ist kein gültiges Objekt." }));
      continue;
    }
    if (teil.ok !== undefined && teil.ok !== true) {
      ok = false;
      teileKomplett = false;
      chunkFehler.push(Object.freeze({
        chunkIndex: teilIdx,
        code: typeof teil.code === "string" && /^[A-Z0-9_]{2,48}$/i.test(teil.code) ? teil.code : "CHUNK_FEHLER",
        meldung: `Teilblock ${teilIdx} wurde nicht erfolgreich verarbeitet.`,
      }));
    }
    if (Array.isArray(teil.blaetter)) {
      for (const b of teil.blaetter) {
        if (!istObjekt(b) || hatVerbotenenSchluessel(b)) {
          ok = false;
          teileKomplett = false;
          chunkFehler.push(Object.freeze({ chunkIndex: teilIdx, code: "CHUNK_BLATT_UNGUELTIG", meldung: `Ungültige Blatt-Metadaten in Teilblock ${teilIdx}.` }));
          continue;
        }
        const sig = kanonischJson(b);
        if (gesehenBlaetter.has(sig)) continue;
        gesehenBlaetter.add(sig);
        blaetter.push(b);
      }
    }
    if (Array.isArray(teil.eintraege)) {
      for (const roh of teil.eintraege) {
        const e = erstelleZellEintrag(roh);
        const sig = eintragQuellSignatur(e);
        if (gesehenEintraege.has(sig)) continue;
        gesehenEintraege.add(sig);
        eintraege.push(e);
      }
    }
    if (Array.isArray(teil.ausgelasseneBereiche)) {
      for (const roh of teil.ausgelasseneBereiche) {
        const a = markiereAusgelassenenBereich(roh);
        const sig = JSON.stringify([a.grund, a.quelle.format, a.quelle.blatt || "", a.quelle.seite || 0, a.quelle.zeile || 0, a.quelle.spalte || 0, a.quelle.zelle || ""]);
        if (gesehenAusgelassen.has(sig)) continue;
        gesehenAusgelassen.add(sig);
        ausgelasseneBereiche.push(a);
      }
    }
    if (Array.isArray(teil.hinweise)) {
      for (const h of teil.hinweise) {
        const sig = JSON.stringify(h);
        if (gesehenHinweise.has(sig)) continue;
        gesehenHinweise.add(sig);
        hinweise.push(h);
      }
    }
    if (istObjekt(teil.vollstaendigkeit)) {
      const v = erstelleVollstaendigkeit(teil.vollstaendigkeit);
      verarbeitet += v.verarbeitet;
      gesamt += v.gesamt;
      abgeschnitten = abgeschnitten || v.abgeschnitten;
      kiZeitfensterAbgeschnitten = kiZeitfensterAbgeschnitten || v.kiZeitfensterAbgeschnitten;
      teileKomplett = teileKomplett && v.komplett;
    } else if (Array.isArray(teil.eintraege)) {
      verarbeitet += teil.eintraege.length;
      gesamt += teil.eintraege.length;
    } else {
      teileKomplett = false;
      chunkFehler.push(Object.freeze({ chunkIndex: teilIdx, code: "CHUNK_METADATEN_FEHLEN", meldung: `Teilblock ${teilIdx} enthält weder Vollständigkeitsangaben noch Einträge.` }));
    }
  }

  return Object.freeze({
    modellVersion: ALTPLAN_MODELL_VERSION,
    ok,
    blaetter: Object.freeze(blaetter),
    eintraege: Object.freeze(eintraege),
    ausgelasseneBereiche: Object.freeze(ausgelasseneBereiche),
    hinweise: Object.freeze(hinweise),
    chunkFehler: Object.freeze(chunkFehler),
    vollstaendigkeit: erstelleVollstaendigkeit({
      verarbeitet,
      gesamt,
      komplett: teileKomplett,
      abgeschnitten,
      kiZeitfensterAbgeschnitten,
    }),
  });
}

/**
 * Erstellt ein validiertes Altplan-Gesamtergebnis gemäß gemeinsamem Vertrag.
 */
export function erstelleAltplanErgebnis(roh) {
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    throw new TypeError("Altplan-Ergebnis muss ein gültiges Objekt ohne Prototyp-Schlüssel sein.");
  }
  const formatRoh = sauberText(roh.format, 32).toLowerCase();
  const format = FORMAT_MENGE.has(formatRoh) ? formatRoh : "unbekannt";
  const blaetter = Array.isArray(roh.blaetter)
    ? roh.blaetter.map((b) => {
      if (!istObjekt(b)) throw new TypeError("Blatt muss ein Objekt sein.");
      const klasse = BLATT_KLASSE_MENGE.has(b.klassifikation) ? b.klassifikation : "aktiv";
      return { ...b, klassifikation: klasse };
    })
    : [];
  const norm = normalisiereAltplanEintraege(Array.isArray(roh.eintraege) ? roh.eintraege : []);
  if (norm.abgewiesen > 0) {
    throw new TypeError(`Ungültige Altplan-Einträge: ${norm.fehler[0].meldung}`);
  }
  const ausgelasseneBereiche = Array.isArray(roh.ausgelasseneBereiche)
    ? roh.ausgelasseneBereiche.map((a) => markiereAusgelassenenBereich(a))
    : [];
  const hinweise = Array.isArray(roh.hinweise) ? roh.hinweise : [];
  const vollstaendigkeit = erstelleVollstaendigkeit(roh.vollstaendigkeit || {
    verarbeitet: norm.eintraege.length,
    gesamt: norm.eintraege.length,
    abgeschnitten: false,
    kiZeitfensterAbgeschnitten: false,
  });

  const aktiveBlaetter = blaetter.filter((b) => b.klassifikation === "aktiv").map((b) => b.name);
  const primaeresBlatt = aktiveBlaetter.length > 0 ? aktiveBlaetter[0] : (blaetter[0]?.name ?? null);

  return {
    modellVersion: ALTPLAN_MODELL_VERSION,
    ok: roh.ok !== false,
    format,
    ...(roh.datumssystem ? { datumssystem: roh.datumssystem } : {}),
    ...(roh.datumssystemQuelle ? { datumssystemQuelle: roh.datumssystemQuelle } : {}),
    ...(roh.kodierung ? { kodierung: roh.kodierung } : {}),
    ...(roh.trenner ? { trenner: roh.trenner } : {}),
    blaetter,
    aktiveBlaetter,
    primaeresBlatt,
    eintraege: [...norm.eintraege],
    ausgelasseneBereiche,
    hinweise,
    vollstaendigkeit,
  };
}
