/* ==========================================================================
   BRANCHENREGELWERKE — BDSW & AVR Diakonie (strukturierte Vorlagen,
   Schema-/ArbZG-Validierung, Konflikterkennung, Regelbaukasten-Integration
   sowie sicherer JSON-Import/-Export)

   Rein, client- und serverfähig: keine Ablage, keine node:*-Importe, keine
   Systemuhr (Stichtage/Zeitstempel kommen über Parameter herein).

   Ehrlichkeitsgrundsatz:
     - Wo amtliche oder aktuelle Tarifwerte regional unterschiedlich oder im
       Repository nicht durch eine Primärquelle belegt sind, steht zwingend
       `wert: null`, `quelle: "betrieblich_zu_pflegen"` und ein verständlicher
       Hinweistext. Keine Tarifprozente, €-Sätze oder Faktoren werden erfunden.
     - Gesetzliche Unter-/Obergrenzen nach ArbZG §§ 3–5 (11 h Ruhezeit,
       8/10 h Werktag, höchstens 24 Wochen Ausgleichszeitraum, 30/45 min Pause)
       bleiben zwingende Harte-Grenzen und sind niemals abschwächbar.
     - Planprüfungen laufen über `regelsatzPruefen` / `pruefeRegel` aus
       `server/lib/regelbaukasten-erweitert.mjs` — keine zweite Prüfmaschine.
     - Beim JSON-Import gilt fail-closed: Größen-, Tiefen- und Knotengrenze,
       Schema-Version, SHA-256-Prüfsumme, Abweisung gefährlicher Schlüssel
       (`__proto__`, `constructor`, `prototype`), keine Code-Ausführung und
       Herabstufung auf `pruefstatus: "vorlaeufig"`.
   ========================================================================== */
import { sha256Hex } from "./monatsabschluss.mjs";
import { ARBZG_UNTERGRENZE } from "./tarifvorlagen.mjs";
import { S34A_ARTEN, S34A_SACHKUNDE_TAETIGKEITEN, S34A_MARKEN } from "./s34a.mjs";
import { regelsatzPruefen } from "./regelbaukasten-erweitert.mjs";
import { PEBEM_STANDARD_VERSIONEN, bewertePebemEinheit, pruefePebemFassung } from "./modul-pebem.mjs";

export const BRANCHENREGELWERK_SCHEMA = "centric.branchenregelwerk";
export const BRANCHENREGELWERK_SCHEMA_VERSION = 1;
export const QUELLE_BETRIEBLICH = "betrieblich_zu_pflegen";
export const QUELLE_GESETZ = "gesetzlich_arbzg";
/** Spiegelt `REGELREGISTER_WIRKSAM` aus `server/lib/regelregister.mjs` (ohne node:*-Import, client-tauglich). */
export const REGELREGISTER_WIRKSAM_STANDARD = false;
export const MAX_IMPORT_BYTES = 128 * 1024;
export const MAX_IMPORT_TIEFE = 12;
export const MAX_IMPORT_KNOTEN = 2000;
export const MAX_REGELWERKE_JE_MANDANT = 20;
export const BRANCHENREGELWERKE_PRAEFIX = "branchenregelwerke:";

export const FAMILIEN = Object.freeze(["bdsw", "avr-diakonie", "gesetzlich"]);

/** Die 8 aktiven Z5-Branchenpakete (spiegelt server/lib/paketstand.mjs). */
export const AKTIVE_Z5_BRANCHENPAKETE = Object.freeze([
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);

/** Ehrliche Grundgerüst-Zuordnung für alle 8 aktiven Z5-Branchenpakete (ohne erfundene Tarifwerte). */
export const Z5_BRANCHENPAKET_PROFILE = tiefFrieren({
  sicherheit: {
    id: "sicherheit",
    label: "Sicherheitsdienst",
    vorlageId: "bdsw-wach-sicherheit",
    familie: "bdsw",
    hinweis: "BDSW-Grundgerüst mit 16 Bundesländern und § 34a GewO-Verknüpfung; alle Tarifwerte bleiben null (betrieblich zu pflegen).",
  },
  werk_objektschutz: {
    id: "werk_objektschutz",
    label: "Werk- und Objektschutz",
    vorlageId: "bdsw-wach-sicherheit",
    familie: "bdsw",
    hinweis: "BDSW-Grundgerüst für Werk- und Objektschutz inkl. § 34a GewO; alle Tarifwerte bleiben null (betrieblich zu pflegen).",
  },
  pflege: {
    id: "pflege",
    label: "Pflege",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst mit Anlagen, Bereitschaftsdienststufen I–III und Rufbereitschaft; alle Tarifwerte bleiben null.",
  },
  klinik: {
    id: "klinik",
    label: "Klinik",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst für Kliniken inkl. Bereitschaftsdienst- und Rufbereitschaftsschablonen; alle Tarifwerte bleiben null.",
  },
  ambulante_pflege: {
    id: "ambulante_pflege",
    label: "Ambulante Pflege",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst für ambulante Pflegedienste; alle regionalen Tarifwerte bleiben null (betrieblich zu pflegen).",
  },
  industrie: {
    id: "industrie",
    label: "Industrie, Technik und Anlagen",
    vorlageId: null,
    familie: "gesetzlich",
    hinweis: "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst; alle tariflichen und betrieblichen Werte bleiben null.",
  },
  logistik: {
    id: "logistik",
    label: "Logistik",
    vorlageId: null,
    familie: "gesetzlich",
    hinweis: "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst; Lenk- und Ruhezeiten nach Fahrpersonalrecht gesondert prüfen.",
  },
  komplexe_wechselschicht: {
    id: "komplexe_wechselschicht",
    label: "Komplexe Wechselschicht",
    vorlageId: null,
    familie: "gesetzlich",
    hinweis: "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst für Wechselschichtmodelle; alle Tarifwerte bleiben null.",
  },
});

const ERLAUBTE_EINHEITEN = new Set([
  "prozent",
  "eur_je_stunde",
  "stunden",
  "minuten",
  "tage",
  "wochen",
  "faktor",
  "uhrzeit",
  "boolean",
]);
const ERLAUBTE_PRUEFSTATUS = new Set(["vorlaeufig", "geprueft"]);
const GELTUNG_TEXTFELDER = Object.freeze([
  "tarifgebiet",
  "sparte",
  "manteltarifvertrag",
  "entgelttarifvertrag",
  "regionalverband",
  "traeger",
  "anlage",
]);
const UHRZEIT_BIS_RE = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const ISO_ZEIT_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d))?$/;
const MAX_TEXT_KURZ = 160;
const MAX_FUNDSTELLE_LAENGE = 240;
export const VERBOTENE_SCHLUESSEL = Object.freeze(["__proto__", "constructor", "prototype"]);
const VERBOTENE_SET = new Set(VERBOTENE_SCHLUESSEL);
const hatSteuerzeichen = (s) => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c <= 0x08) || c === 0x0B || c === 0x0C || (c >= 0x0E && c <= 0x1F) || c === 0x7F) return true;
  }
  return false;
};
const SKRIPT_RE = /<\s*script\b|javascript\s*:|vbscript\s*:|\bon[a-z]+\s*=/i;
const PERSONENMERKMAL_RE = /krank|gesund|fehlzeit|leistung|zuverl|verhalten|diagnos|schwanger|behinder|disziplin/i;
const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UHRZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const ERLAUBTE_FELD_STATUS = new Set(["vorlaeufig", "geprueft", "abgelaufen", "zurueckgezogen"]);

const ARBZG_URL = (n) => `https://www.gesetze-im-internet.de/arbzg/__${n}.html`;
const PEBEM_PFLEGE_BRANCHEN = new Set(["pflege", "klinik", "ambulante_pflege"]);
const ERLAUBTE_PEBEM_VERSORGUNG = new Set(["vollstationaer", "ambulant"]);

function httpsUrlGueltig(url) {
  if (typeof url !== "string" || !url.startsWith("https://") || url.length <= 8 || url[8] === "/") return false;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    if (c <= 0x20 || c === 0x7F) return false;
  }
  if (/\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/** Zwingende gesetzliche ArbZG-Grenzen (nie durch Vorlagen oder Import abschwächbar). */
export const ARBZG_HARTE_GRENZEN = Object.freeze({
  ruhezeitMinStunden: ARBZG_UNTERGRENZE.ruhezeitMinStunden,
  maxWerktagOhneAusgleichStunden: ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich,
  maxWerktagMitAusgleichStunden: ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich,
  ausgleichWochenMax: ARBZG_UNTERGRENZE.ausgleichWochenMax,
  pauseAb6hMinMinuten: ARBZG_UNTERGRENZE.pauseAb6hMin,
  pauseAb9hMinMinuten: ARBZG_UNTERGRENZE.pauseAb9hMin,
  ersatzruhetagSonntagTage: 14,
  ersatzruhetagFeiertagWochen: 8,
  mindestSonntageFreiImJahr: 15,
});

/** Die 16 amtlichen Bundesländer-Kürzel für die BDSW-Regionalstruktur (ohne Tarifwerte). */
export const BUNDESLAENDER = Object.freeze([
  Object.freeze({ code: "BW", name: "Baden-Württemberg" }),
  Object.freeze({ code: "BY", name: "Bayern" }),
  Object.freeze({ code: "BE", name: "Berlin" }),
  Object.freeze({ code: "BB", name: "Brandenburg" }),
  Object.freeze({ code: "HB", name: "Bremen" }),
  Object.freeze({ code: "HH", name: "Hamburg" }),
  Object.freeze({ code: "HE", name: "Hessen" }),
  Object.freeze({ code: "MV", name: "Mecklenburg-Vorpommern" }),
  Object.freeze({ code: "NI", name: "Niedersachsen" }),
  Object.freeze({ code: "NW", name: "Nordrhein-Westfalen" }),
  Object.freeze({ code: "RP", name: "Rheinland-Pfalz" }),
  Object.freeze({ code: "SL", name: "Saarland" }),
  Object.freeze({ code: "SN", name: "Sachsen" }),
  Object.freeze({ code: "ST", name: "Sachsen-Anhalt" }),
  Object.freeze({ code: "SH", name: "Schleswig-Holstein" }),
  Object.freeze({ code: "TH", name: "Thüringen" }),
]);

const BUNDESLAND_CODES = new Set(BUNDESLAENDER.map((b) => b.code));

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const vollText = (x) => typeof x === "string" && x.trim().length > 0;
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const utf8Bytes = (s) => new TextEncoder().encode(s).length;

function tiefFrieren(x) {
  if (!x || typeof x !== "object") return x;
  if (Array.isArray(x)) for (const e of x) tiefFrieren(e);
  else for (const v of Object.values(x)) tiefFrieren(v);
  return Object.freeze(x);
}

function tiefKlonen(x) {
  return JSON.parse(JSON.stringify(x));
}

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  const keys = Object.keys(x).filter((k) => x[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/** Erzeugt ein ehrliches, betrieblich zu pflegendes Feld (strikt `wert: null`). */
const offenesFeld = (einheit, hinweis, extra = {}) => ({
  wert: null,
  einheit,
  quelle: QUELLE_BETRIEBLICH,
  hinweis,
  fundstelle: null,
  gueltigAb: null,
  gueltigBis: null,
  pruefstatus: "vorlaeufig",
  ...extra,
});

/** Erzeugt eine gesetzliche, nicht abschwächbare ArbZG-Unter-/Obergrenze. */
const gesetzFeld = (wert, einheit, fundstelle, hinweis, quellenUrl = null) => ({
  wert,
  einheit,
  quelle: QUELLE_GESETZ,
  fundstelle,
  quellenUrl,
  hart: true,
  abschwaechbar: false,
  hinweis,
  gueltigAb: null,
  gueltigBis: null,
  pruefstatus: "geprueft",
});

/** Mandantenisolierter Ablageschlüssel für gespeicherte Branchenregelwerke. */
export function branchenregelwerkeSchluessel(raum, mandantId) {
  return `${BRANCHENREGELWERKE_PRAEFIX}${String(raum)}:${sha256Hex(String(mandantId))}`;
}

/** Gemeinsamer gesetzlicher ArbZG-Block für alle Vorlagen. */
function arbzgBasisPausenUndRuhezeit() {
  return {
    pauseAb6hMinuten: gesetzFeld(
      ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten,
      "minuten",
      "ArbZG § 4 Satz 1",
      "Gesetzliche Mindestpause von 30 Minuten bei mehr als 6 bis 9 Stunden Arbeitszeit (nicht abschwächbar).",
      ARBZG_URL(4),
    ),
    pauseAb9hMinuten: gesetzFeld(
      ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten,
      "minuten",
      "ArbZG § 4 Satz 1",
      "Gesetzliche Mindestpause von 45 Minuten bei mehr als 9 Stunden Arbeitszeit (nicht abschwächbar).",
      ARBZG_URL(4),
    ),
    ruhezeitMinStunden: gesetzFeld(
      ARBZG_HARTE_GRENZEN.ruhezeitMinStunden,
      "stunden",
      "ArbZG § 5 Abs. 1",
      "Gesetzliche Mindestruhezeit von 11 Stunden nach Ende der täglichen Arbeitszeit (nicht abschwächbar).",
      ARBZG_URL(5),
    ),
    betrieblichePauseAb6hMinuten: offenesFeld(
      "minuten",
      "Optional strengere tarifliche oder betriebliche Pause ab 6 Stunden; darf 30 Minuten nicht unterschreiten.",
    ),
    betrieblichePauseAb9hMinuten: offenesFeld(
      "minuten",
      "Optional strengere tarifliche oder betriebliche Pause ab 9 Stunden; darf 45 Minuten nicht unterschreiten.",
    ),
    betrieblicheRuhezeitStunden: offenesFeld(
      "stunden",
      "Optional strengere tarifliche oder betriebliche Ruhezeit; darf 11 Stunden nicht unterschreiten.",
    ),
  };
}

function arbzgBasisSchichtKorridore(zusatz = {}) {
  return {
    gesetzlichMaxTagOhneAusgleichStunden: gesetzFeld(
      ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden,
      "stunden",
      "ArbZG § 3 Satz 1",
      "Gesetzliche werktägliche Arbeitszeit von höchstens 8 Stunden ohne Ausgleich (nicht abschwächbar).",
      ARBZG_URL(3),
    ),
    gesetzlichMaxTagMitAusgleichStunden: gesetzFeld(
      ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden,
      "stunden",
      "ArbZG § 3 Satz 2",
      "Gesetzliche Höchstarbeitszeit von 10 Stunden täglich bei Ausgleich auf 8 Stunden im Schnitt (nicht abschwächbar).",
      ARBZG_URL(3),
    ),
    gesetzlichAusgleichWochenMax: gesetzFeld(
      ARBZG_HARTE_GRENZEN.ausgleichWochenMax,
      "wochen",
      "ArbZG § 3 Satz 2",
      "Gesetzlicher Ausgleichszeitraum von höchstens 6 Kalendermonaten bzw. 24 Wochen (nicht abschwächbar).",
      ARBZG_URL(3),
    ),
    betrieblichMaxSchichtStunden: offenesFeld(
      "stunden",
      "Betriebliche oder tarifliche Obergrenze je Schicht; darf 10 Stunden nicht überschreiten (Sonderregelungen nach § 7 ArbZG erfordern gesonderte Rechtsprüfung).",
    ),
    minSchichtStunden: offenesFeld(
      "stunden",
      "Mindestschichtdauer gemäß geltendem Tarifvertrag oder Betriebsvereinbarung pflegen.",
    ),
    maxNachtschichtenFolge: offenesFeld(
      "tage",
      "Betriebliche Obergrenze aufeinanderfolgender Nachtschichten (§ 6 Abs. 1 ArbZG nennt keine feste Zahl).",
    ),
    nachtfensterVon: offenesFeld(
      "uhrzeit",
      "Tariflicher Beginn des Nachtfensters (HH:MM). Gesetzlicher Rahmen nach § 2 Abs. 3 ArbZG: 23:00 bis 06:00 Uhr.",
    ),
    nachtfensterBis: offenesFeld(
      "uhrzeit",
      "Tarifliches Ende des Nachtfensters (HH:MM). Regional unterschiedlich im jeweiligen Tarifvertrag.",
    ),
    wochenstunden: offenesFeld(
      "stunden",
      "Vertragliche bzw. tarifliche Wochenarbeitszeit je Tarifgebiet oder Regionalverband pflegen.",
    ),
    ...zusatz,
  };
}

/** Die zwei vollständigen, ehrlichen Branchenvorlagen (alle nicht-gesetzlichen Werte strikt `null`). */
export const BRANCHENREGELWERK_VORLAGEN = tiefFrieren([
  {
    schema: BRANCHENREGELWERK_SCHEMA,
    schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
    id: "bdsw-wach-sicherheit",
    familie: "bdsw",
    name: "BDSW Wach- und Sicherheitsgewerbe",
    branchen: ["sicherheit", "werk_objektschutz"],
    tarifvorlageRef: "bdsw-sicherheit-geruest",
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    geltung: {
      bundesland: null,
      tarifgebiet: null,
      sparte: null,
      manteltarifvertrag: null,
      entgelttarifvertrag: null,
      regionalverband: null,
      traeger: null,
      anlage: null,
    },
    regionalStruktur: BUNDESLAENDER.map((b) => ({
      code: b.code,
      name: b.name,
      tarifgebiet: null,
      quelle: QUELLE_BETRIEBLICH,
      hinweis: `Regionaler BDSW-Tarifvertrag für ${b.name} ist nicht als Primärquelle im System hinterlegt und muss betrieblich gepflegt werden.`,
    })),
    anlagenStruktur: [],
    zuschlaege: {
      nacht: offenesFeld(
        "prozent",
        "Nachtzuschlag weicht je Bundesland und Manteltarifvertrag ab — bitte aus gültiger Primärquelle eintragen.",
        { bezeichnung: "Nachtzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      sonntag: offenesFeld(
        "prozent",
        "Sonntagszuschlag ist regional unterschiedlich geregelt — bitte betrieblich nach gültigem Tarifvertrag pflegen.",
        { bezeichnung: "Sonntagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      feiertag: offenesFeld(
        "prozent",
        "Feiertagszuschlag ist je Bundesland und Sparte verschieden — bitte anhand der aktuellen Fassung eintragen.",
        { bezeichnung: "Feiertagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      heiligabend_silvester: offenesFeld(
        "prozent",
        "Sonderzuschlag für 24.12. und 31.12. (inkl. Uhrzeitbeginn) weicht regional ab — bitte betrieblich pflegen.",
        { bezeichnung: "24.12. / 31.12. Sonderzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      samstag: offenesFeld(
        "prozent",
        "Samstagszuschlag (falls im regionalen Tarif vorgesehen) bitte mit Uhrzeitfenster und Fundstelle pflegen.",
        { bezeichnung: "Samstagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      mehrarbeit: offenesFeld(
        "prozent",
        "Mehrarbeits- bzw. Überstundenzuschlag hängt vom jeweiligen Landes- oder Spartentarif ab — bitte betrieblich pflegen.",
        { bezeichnung: "Mehrarbeitszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      grundlohn_referenz: offenesFeld(
        "eur_je_stunde",
        "Entgeltgruppe / Referenz-Stundensatz in Euro darf nicht geschätzt werden — bitte aus dem gültigen Entgelttarifvertrag pflegen.",
        { bezeichnung: "Referenz-Stundensatz", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
    },
    schichtKorridore: arbzgBasisSchichtKorridore(),
    pausenUndRuhezeit: arbzgBasisPausenUndRuhezeit(),
    bereitschaftsdienstStufen: [],
    rufbereitschaft: null,
    ausgleich: {
      ersatzruhetagSonntagTage: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage,
        "tage",
        "ArbZG § 11 Abs. 3 Satz 1",
        "Ersatzruhetag für Sonntagsbeschäftigung innerhalb von zwei Wochen (14 Kalendertagen).",
        ARBZG_URL(11),
      ),
      ersatzruhetagFeiertagWochen: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen,
        "wochen",
        "ArbZG § 11 Abs. 3 Satz 2",
        "Ersatzruhetag für auf einen Werktag fallende Feiertagsarbeit innerhalb von acht Wochen.",
        ARBZG_URL(11),
      ),
      mindestSonntageFreiImJahr: gesetzFeld(
        ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr,
        "tage",
        "ArbZG § 11 Abs. 1",
        "Mindestens 15 Sonntage im Jahr müssen beschäftigungsfrei bleiben (gesetzliche Untergrenze, nicht abschwächbar).",
        ARBZG_URL(11),
      ),
      feiertagsausgleichTage: offenesFeld(
        "tage",
        "Optionaler weitergehender tariflicher Feiertagsausgleich — bitte betrieblich pflegen.",
      ),
      wochenendausgleichMindestFreiImMonat: offenesFeld(
        "tage",
        "Optional vereinbarte Mindestzahl freier Wochenenden je Monat — betrieblich zu pflegen (gesetzlich gilt § 11 Abs. 1 ArbZG).",
      ),
      ueberstundenFaktor: offenesFeld(
        "faktor",
        "Faktor für Überstundenvergütung oder Zeitkonto-Gutschrift — bitte aus gültigem Tarifvertrag eintragen.",
      ),
      urlaubstageBasis: offenesFeld(
        "tage",
        "Tariflicher Jahresurlaubsanspruch weicht je Bundesland und Beschäftigungsdauer ab — bitte betrieblich pflegen.",
      ),
    },
    qualifikationS34a: {
      pruefungAktivieren: offenesFeld(
        "boolean",
        "Legt fest, ob die tätigkeitsbezogene § 34a GewO-Prüfung (Unterrichtung/Sachkunde/behördliche Bestätigung) als Prüfprofil vorgesehen ist.",
      ),
      arten: { ...S34A_ARTEN },
      sachkundeTaetigkeiten: [...S34A_SACHKUNDE_TAETIGKEITEN],
      marken: [...S34A_MARKEN],
      zusatzQualifikationen: [],
    },
    pflegePersonalbemessungS113c: null,
    hinweise: [
      "Alle regionalen BDSW-Tarifwerte stehen bewusst auf null (betrieblich zu pflegen), weil keine verbindliche regionale Primärquelle im System eingebettet ist.",
      "Gesetzliche Unter- und Obergrenzen nach ArbZG §§ 3–5 und § 11 Abs. 3 bleiben unverrückbare harte Schranken.",
      "Steuerliche Grenzen (z. B. § 3b EStG) sind getrennt von arbeitsrechtlichen Tarifansprüchen durch die Lohnstelle zu prüfen.",
      "Die Einordnung bewachungspflichtiger Tätigkeiten nach § 34a GewO erfolgt im Betrieb anhand des Gesetzestexts und behördlicher Nachweise.",
    ],
    offeneFreigaben: [
      "Bundesland, Tarifgebiet und ggf. Sparte eindeutig zuordnen",
      "Aktuelle Fassung von Mantel- und Entgelttarifvertrag inkl. Fundstelle und Gültigkeitszeitraum hinterlegen",
      "Alle benötigten Zuschlagsprozente bzw. Stundensätze betrieblich eintragen und fachlich freigeben",
      "Nachtfenster, Schichtkorridore und etwaige § 34a GewO-Einordnungen der Dienstarten prüfen",
    ],
  },
  {
    schema: BRANCHENREGELWERK_SCHEMA,
    schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
    id: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    name: "AVR Diakonie",
    branchen: ["pflege", "klinik", "ambulante_pflege"],
    tarifvorlageRef: "avr-diakonie-geruest",
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    geltung: {
      bundesland: null,
      tarifgebiet: null,
      sparte: null,
      manteltarifvertrag: null,
      entgelttarifvertrag: null,
      regionalverband: null,
      traeger: null,
      anlage: null,
    },
    regionalStruktur: [],
    anlagenStruktur: [
      {
        schluessel: "arbeitszeit",
        bezeichnung: "Allgemeine Arbeitszeit und Pausen",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Zutreffende Anlage bzw. Paragrafenfassung der regionalen Arbeitsrechtlichen Kommission betrieblich benennen.",
      },
      {
        schluessel: "zeitzuschlaege",
        bezeichnung: "Zeitzuschläge (Nacht, Sonntag, Feiertag, Samstag, Überstunden)",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Anlagen- und Beschlussstand für Zeitzuschläge sowie Bezugsentgelt je Regionalverband eintragen.",
      },
      {
        schluessel: "bereitschaftsdienst",
        bezeichnung: "Bereitschaftsdienststufen I bis III",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Konkrete Stufenabgrenzung und Bewertungssätze je Träger und Regionalverband betrieblich hinterlegen.",
      },
      {
        schluessel: "rufbereitschaft",
        bezeichnung: "Rufbereitschaft und Inanspruchnahme",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Regelungen zu Pauschalen, Wegezeiten und Einsatzanrechnung nach gültigem Beschluss pflegen.",
      },
      {
        schluessel: "sonderbereiche",
        bezeichnung: "Sonderregelungen Klinik / Pflege / Schichtdienst",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Etwaige Bereichsanlagen (z. B. stationäre Pflege, Krankenhaus, ambulanter Dienst) betrieblich ergänzen.",
      },
      {
        schluessel: "urlaub_ausgleich",
        bezeichnung: "Urlaub, Zusatzurlaub und Freizeitausgleich",
        anlagenBezug: null,
        quelle: QUELLE_BETRIEBLICH,
        hinweis: "Anspruchstage und Ausgleichsfristen gemäß geltendem Regionalbeschluss eintragen.",
      },
    ],
    zuschlaege: {
      nacht: offenesFeld(
        "prozent",
        "Nachtzuschlag weicht je Regionalverband und Anlage ab — bitte aus gültigem Beschluss eintragen.",
        { bezeichnung: "Nachtzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      sonntag: offenesFeld(
        "prozent",
        "Sonntagszuschlag betrieblich nach geltender Anlage und Bezugsbasis pflegen.",
        { bezeichnung: "Sonntagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      feiertag_werktag: offenesFeld(
        "prozent",
        "Feiertagszuschlag an Werktagen (inkl. Frage zum Freizeitausgleich) bitte betrieblich eintragen.",
        { bezeichnung: "Feiertagszuschlag (werktags)", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      feiertag_sonntag: offenesFeld(
        "prozent",
        "Feiertagszuschlag an Sonntagen bitte betrieblich nach gültigem Beschluss pflegen.",
        { bezeichnung: "Feiertagszuschlag (Sonntag)", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      samstag: offenesFeld(
        "prozent",
        "Samstagszuschlag (inkl. Uhrzeitkorridor und Schichtdienst-Abgrenzung) betrieblich pflegen.",
        { bezeichnung: "Samstagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      bereitschaftsdienst_nacht: offenesFeld(
        "prozent",
        "Zusätzlicher Nachtzuschlag im Bereitschaftsdienst — bitte aus geltender Anlage eintragen.",
        { bezeichnung: "Bereitschaftsdienst-Nachtzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      ueberstunden: offenesFeld(
        "prozent",
        "Überstundenzuschlag hängt von Entgeltgruppe und Regionalverband ab — bitte betrieblich pflegen.",
        { bezeichnung: "Überstundenzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      referenz_entgelt: offenesFeld(
        "eur_je_stunde",
        "Euro-Stundenbasis darf nicht pauschal vorgegeben werden — bitte aus dem gültigen Tabellenstand pflegen.",
        { bezeichnung: "Referenz-Stundenentgelt", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
    },
    schichtKorridore: arbzgBasisSchichtKorridore({
      optOutMaxWochenstunden: offenesFeld(
        "stunden",
        "Optionaler Hinweiswert für individuelle Opt-out-Einwilligungen nach § 7 Abs. 2a ArbZG (höchstens 60 h; schriftliche Einwilligung zwingend erforderlich).",
      ),
    }),
    pausenUndRuhezeit: arbzgBasisPausenUndRuhezeit(),
    bereitschaftsdienstStufen: [
      {
        stufe: "I",
        bezeichnung: "Bereitschaftsdienststufe I",
        einsatzanteilVonProzent: offenesFeld("prozent", "Untergrenze des erwarteten Einsatzanteils für Stufe I betrieblich pflegen."),
        einsatzanteilBisProzent: offenesFeld("prozent", "Obergrenze des erwarteten Einsatzanteils für Stufe I betrieblich pflegen."),
        bewertungsFaktor: offenesFeld("faktor", "Arbeitszeit-/Entgelt-Anrechnungsfaktor (0 bis 1) für Stufe I betrieblich aus der gültigen Anlage eintragen."),
        hinweis: "Schablone für Stufe I — aktive Bereitschaftsstufen eines Betriebs werden niemals automatisch überschrieben.",
      },
      {
        stufe: "II",
        bezeichnung: "Bereitschaftsdienststufe II",
        einsatzanteilVonProzent: offenesFeld("prozent", "Untergrenze des erwarteten Einsatzanteils für Stufe II betrieblich pflegen."),
        einsatzanteilBisProzent: offenesFeld("prozent", "Obergrenze des erwarteten Einsatzanteils für Stufe II betrieblich pflegen."),
        bewertungsFaktor: offenesFeld("faktor", "Arbeitszeit-/Entgelt-Anrechnungsfaktor (0 bis 1) für Stufe II betrieblich aus der gültigen Anlage eintragen."),
        hinweis: "Schablone für Stufe II — aktive Bereitschaftsstufen eines Betriebs werden niemals automatisch überschrieben.",
      },
      {
        stufe: "III",
        bezeichnung: "Bereitschaftsdienststufe III",
        einsatzanteilVonProzent: offenesFeld("prozent", "Untergrenze des erwarteten Einsatzanteils für Stufe III betrieblich pflegen."),
        einsatzanteilBisProzent: offenesFeld("prozent", "Obergrenze des erwarteten Einsatzanteils für Stufe III betrieblich pflegen."),
        bewertungsFaktor: offenesFeld("faktor", "Arbeitszeit-/Entgelt-Anrechnungsfaktor (0 bis 1) für Stufe III betrieblich aus der gültigen Anlage eintragen."),
        hinweis: "Schablone für Stufe III — aktive Bereitschaftsstufen eines Betriebs werden niemals automatisch überschrieben.",
      },
    ],
    rufbereitschaft: {
      pauschaleWerktagFaktor: offenesFeld(
        "faktor",
        "Bewertungsfaktor für Rufbereitschaft an Werktagen bitte aus der geltenden Anlage eintragen.",
      ),
      pauschaleWochenendeFaktor: offenesFeld(
        "faktor",
        "Bewertungsfaktor für Rufbereitschaft an Wochenenden/Feiertagen bitte betrieblich pflegen.",
      ),
      inanspruchnahmeMindestMinuten: offenesFeld(
        "minuten",
        "Etwaige Mindestanrechnungsdauer je Einsatz in der Rufbereitschaft betrieblich eintragen.",
      ),
      wegezeitAnrechnung: offenesFeld(
        "boolean",
        "Legt fest, ob Wegezeiten im Einsatz angerechnet werden — gemäß geltender Anlage eintragen.",
      ),
      ruhezeitNachEinsatzStunden: offenesFeld(
        "stunden",
        "Erforderliche Ruhezeit nach Ende einer Inanspruchnahme (gesetzliche Mindestruhezeit nach § 5 ArbZG: 11 Stunden).",
      ),
    },
    ausgleich: {
      ersatzruhetagSonntagTage: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage,
        "tage",
        "ArbZG § 11 Abs. 3 Satz 1",
        "Ersatzruhetag für Sonntagsbeschäftigung innerhalb von zwei Wochen (14 Kalendertagen).",
        ARBZG_URL(11),
      ),
      ersatzruhetagFeiertagWochen: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen,
        "wochen",
        "ArbZG § 11 Abs. 3 Satz 2",
        "Ersatzruhetag für auf einen Werktag fallende Feiertagsarbeit innerhalb von acht Wochen.",
        ARBZG_URL(11),
      ),
      mindestSonntageFreiImJahr: gesetzFeld(
        ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr,
        "tage",
        "ArbZG § 11 Abs. 1",
        "Mindestens 15 Sonntage im Jahr müssen beschäftigungsfrei bleiben (gesetzliche Untergrenze, nicht abschwächbar).",
        ARBZG_URL(11),
      ),
      feiertagsausgleichTage: offenesFeld(
        "tage",
        "Tariflicher Ausgleichszeitraum für Feiertagsarbeit bitte gemäß regionalem Beschluss pflegen.",
      ),
      wochenendausgleichMindestFreiImMonat: offenesFeld(
        "tage",
        "Mindestzahl freier Wochenenden je Monat bzw. Ausgleichszeitraum betrieblich pflegen.",
      ),
      freizeitausgleichVorVerguetung: offenesFeld(
        "boolean",
        "Ob Freizeitausgleich Vorrang vor Auszahlung hat, je Regionalverband und Dienstvereinbarung pflegen.",
      ),
      ueberstundenFaktor: offenesFeld(
        "faktor",
        "Überstunden-Faktor (für Zeitkonto oder Auszahlung) bitte nach geltender Anlage pflegen.",
      ),
      urlaubstageBasis: offenesFeld(
        "tage",
        "Regelurlaubstage je Kalenderjahr bitte gemäß geltender Anlage eintragen.",
      ),
      zusatzurlaubWechselschichtTage: offenesFeld(
        "tage",
        "Zusatzurlaub für Schicht- bzw. Wechselschichtarbeit betrieblich nach geltender Anlage pflegen.",
      ),
    },
    qualifikationS34a: null,
    pflegePersonalbemessungS113c: {
      pebemVersion: PEBEM_STANDARD_VERSIONEN[0].version,
      versorgungsform: null,
      anwendbar: null,
      anhaltswerte: null,
      fachkraftAnteilZiel: null,
      quelle: QUELLE_BETRIEBLICH,
      quellenUrl: PEBEM_STANDARD_VERSIONEN[0].quellenUrl,
      fundstelle: PEBEM_STANDARD_VERSIONEN[0].fundstelle,
      stand: null,
      gueltigVon: null,
      gueltigBis: null,
      geprueftAm: null,
      pruefstatus: "vorlaeufig",
      sperrt: false,
      hinweis: "§ 113c SGB XI (PeBeM) gilt ausschließlich für vollstationäre Pflegeeinrichtungen; Anhaltswerte und Fachkraft-Zielanteil bleiben strikt null (extern aus Landesrahmenvertrag zu prüfen, niemals eine Besetzungssperre).",
    },
    hinweise: [
      "Alle AVR-Diakonie-Tarifwerte, Bereitschaftsstufen-Faktoren, Rufbereitschafts- und Überstunden-Faktoren stehen bewusst auf null (betrieblich zu pflegen).",
      "Regionale Arbeitsrechtliche Kommissionen, Träger und Anlagen unterscheiden sich — konkrete Werte erst nach Prüfung des geltenden Beschlusses eintragen.",
      "Gesetzliche Unter- und Obergrenzen nach ArbZG §§ 3–5 und § 11 Abs. 3 bleiben unverrückbare harte Schranken.",
      "Die Beteiligung der Mitarbeitervertretung (MVG.EKD bzw. regionales Mitarbeitervertretungsrecht) ist vor Aktivierung betrieblich zu dokumentieren.",
    ],
    offeneFreigaben: [
      "Träger, Regionalverband und zutreffende Bereichsanlage eindeutig zuordnen",
      "Beschluss, Fundstelle und Gültigkeitszeitraum belegen",
      "Zeitzuschläge, Bereitschaftsdienststufen I–III und Rufbereitschaft betrieblich pflegen",
      "Feiertags-/Wochenendausgleich, Überstunden-Faktor und Urlaubsregelungen eintragen",
      "Beteiligung der Mitarbeitervertretung dokumentieren",
    ],
  },
]);

/** Gibt eine tiefe, editierbare Kopie einer Vorlage zurück (oder null). */
export function vorlageKlonen(vorlageId) {
  const treffer = BRANCHENREGELWERK_VORLAGEN.find((v) => v.id === vorlageId);
  return treffer ? tiefKlonen(treffer) : null;
}

/**
 * Erzeugt ein ehrliches, editierbares Grundgerüst für eines der 8 aktiven Z5-Branchenpakete.
 * Alle rechtlich oder tariflich unbestätigten Felder bleiben strikt `wert: null` mit
 * `quelle: "betrieblich_zu_pflegen"`, `grundgeruest: true` und `pruefstatus: "vorlaeufig"`.
 * @param {string} paketId
 */
export function vorlageFuerBranchenpaket(paketId) {
  if (typeof paketId !== "string" || !Object.prototype.hasOwnProperty.call(Z5_BRANCHENPAKET_PROFILE, paketId)) {
    return null;
  }
  const profil = Z5_BRANCHENPAKET_PROFILE[paketId];
  const rwId = `paket-${paketId.replace(/_/g, "-")}`;
  if (profil.vorlageId) {
    const klon = vorlageKlonen(profil.vorlageId);
    if (!klon) return null;
    klon.id = rwId;
    klon.name = `${profil.label} (${profil.familie === "bdsw" ? "BDSW" : "AVR Diakonie"}-Grundgerüst)`;
    klon.branchen = [paketId];
    klon.pruefstatus = "vorlaeufig";
    klon.grundgeruest = true;
    if (paketId === "ambulante_pflege" && klon.pflegePersonalbemessungS113c) {
      klon.pflegePersonalbemessungS113c.versorgungsform = "ambulant";
      klon.pflegePersonalbemessungS113c.anwendbar = false;
      klon.pflegePersonalbemessungS113c.hinweis = "Ambulante Pflege ist strikt von § 113c SGB XI (vollstationäre PeBeM) getrennt — maßgeblich ist der jeweilige Landesrahmenvertrag (FN-12).";
    }
    return klon;
  }
  const zusatzHinweise = paketId === "logistik"
    ? ["Zusätzliche Lenk-, Fahrtunterbrechungs- und Ruhezeiten nach Fahrpersonalrecht (VO (EG) Nr. 561/2006 / FPersG) sind gesondert zu prüfen."]
    : paketId === "komplexe_wechselschicht"
      ? ["Schichtfolgen, Nachtwechsel und Ausgleichsregeln für komplexe Wechselschichtmodelle sind tariflich bzw. per Betriebsvereinbarung zu pflegen."]
      : ["Tarifliche Regelungen für Industrie, Technik und Anlagen weichen nach Branche und Tarifgebiet ab und werden nicht pauschal vorgegeben."];
  return {
    schema: BRANCHENREGELWERK_SCHEMA,
    schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
    id: rwId,
    familie: "gesetzlich",
    name: `${profil.label} (ArbZG-Grundgerüst)`,
    branchen: [paketId],
    tarifvorlageRef: null,
    pruefstatus: "vorlaeufig",
    grundgeruest: true,
    geltung: {
      bundesland: null,
      tarifgebiet: null,
      sparte: null,
      manteltarifvertrag: null,
      entgelttarifvertrag: null,
      regionalverband: null,
      traeger: null,
      anlage: null,
    },
    regionalStruktur: [],
    anlagenStruktur: [],
    zuschlaege: {
      nacht: offenesFeld(
        "prozent",
        "Nachtzuschlag je Tarifvertrag oder Betriebsvereinbarung aus gültiger Primärquelle eintragen.",
        { bezeichnung: "Nachtzuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      sonntag: offenesFeld(
        "prozent",
        "Sonntagszuschlag betrieblich nach geltendem Tarifvertrag oder Betriebsvereinbarung pflegen.",
        { bezeichnung: "Sonntagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      feiertag: offenesFeld(
        "prozent",
        "Feiertagszuschlag betrieblich anhand gültiger Primärquelle eintragen.",
        { bezeichnung: "Feiertagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      samstag: offenesFeld(
        "prozent",
        "Samstagszuschlag (falls vereinbart) mit Uhrzeitfenster und Fundstelle pflegen.",
        { bezeichnung: "Samstagszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      mehrarbeit: offenesFeld(
        "prozent",
        "Mehrarbeits- bzw. Überstundenzuschlag hängt vom geltenden Tarif- oder Arbeitsvertrag ab — betrieblich pflegen.",
        { bezeichnung: "Mehrarbeitszuschlag", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
      grundlohn_referenz: offenesFeld(
        "eur_je_stunde",
        "Referenz-Stundensatz in Euro darf nicht geschätzt werden — bitte aus gültiger Entgeltbasis pflegen.",
        { bezeichnung: "Referenz-Stundensatz", aktiv: false, zeitraumVon: null, zeitraumBis: null, kumulativMitNacht: null },
      ),
    },
    schichtKorridore: arbzgBasisSchichtKorridore(),
    pausenUndRuhezeit: arbzgBasisPausenUndRuhezeit(),
    bereitschaftsdienstStufen: [],
    rufbereitschaft: null,
    ausgleich: {
      ersatzruhetagSonntagTage: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage,
        "tage",
        "ArbZG § 11 Abs. 3 Satz 1",
        "Ersatzruhetag für Sonntagsbeschäftigung innerhalb von zwei Wochen (14 Kalendertagen).",
        ARBZG_URL(11),
      ),
      ersatzruhetagFeiertagWochen: gesetzFeld(
        ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen,
        "wochen",
        "ArbZG § 11 Abs. 3 Satz 2",
        "Ersatzruhetag für auf einen Werktag fallende Feiertagsarbeit innerhalb von acht Wochen.",
        ARBZG_URL(11),
      ),
      mindestSonntageFreiImJahr: gesetzFeld(
        ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr,
        "tage",
        "ArbZG § 11 Abs. 1",
        "Mindestens 15 Sonntage im Jahr müssen beschäftigungsfrei bleiben (gesetzliche Untergrenze, nicht abschwächbar).",
        ARBZG_URL(11),
      ),
      feiertagsausgleichTage: offenesFeld(
        "tage",
        "Optionaler weitergehender tariflicher Feiertagsausgleich — betrieblich pflegen.",
      ),
      wochenendausgleichMindestFreiImMonat: offenesFeld(
        "tage",
        "Optional vereinbarte Mindestzahl freier Wochenenden je Monat — betrieblich zu pflegen (gesetzlich gilt § 11 Abs. 1 ArbZG).",
      ),
      ueberstundenFaktor: offenesFeld(
        "faktor",
        "Faktor für Überstundenvergütung oder Zeitkonto-Gutschrift — aus gültiger Primärquelle eintragen.",
      ),
      urlaubstageBasis: offenesFeld(
        "tage",
        "Tariflicher bzw. vertraglicher Jahresurlaubsanspruch — betrieblich pflegen.",
      ),
    },
    qualifikationS34a: null,
    pflegePersonalbemessungS113c: null,
    hinweise: [
      `Für das Branchenpaket „${profil.label}“ ist kein spezifischer Tarifvertrag im System eingebettet; alle nicht-gesetzlichen Werte stehen bewusst auf null.`,
      "Gesetzliche Unter- und Obergrenzen nach ArbZG §§ 3–5 und § 11 Abs. 3 bleiben unverrückbare harte Schranken.",
      ...zusatzHinweise,
    ],
    offeneFreigaben: [
      "Zutreffenden Tarifvertrag oder Betriebsvereinbarung inkl. Fundstelle und Gültigkeitszeitraum hinterlegen",
      "Benötigte Zuschlagsprozente, Schichtkorridore und Ausgleichsregeln betrieblich eintragen und fachlich freigeben",
      "Mitbestimmungspflichtige Schicht- und Zeitregelungen dokumentiert abstimmen",
    ],
  };
}

/**
 * Prüft fail-closed, ob ein Branchenregelwerk noch ein Grundgerüst ist.
 * Liefert `true`, sobald `grundgeruest !== false`, `pruefstatus !== "geprueft"`,
 * noch offene Pflegefelder (`wert: null`) existieren oder ein eingetragener
 * betrieblicher Zuschlag keine Fundstelle nennt.
 * @param {any} regelwerk
 */
export function istRegelwerkGrundgeruest(regelwerk) {
  if (!istObjekt(regelwerk)) return true;
  if (regelwerk.grundgeruest === true) return true;
  if (regelwerk.grundgeruest !== undefined && typeof regelwerk.grundgeruest !== "boolean") return true;
  if (regelwerk.pruefstatus !== "geprueft") return true;
  if (Array.isArray(regelwerk.offeneFreigaben) && regelwerk.offeneFreigaben.length > 0) return true;
  if (offenePflegefelderZaehlen(regelwerk).anzahl > 0) return true;
  if (istObjekt(regelwerk.zuschlaege)) {
    for (const z of Object.values(regelwerk.zuschlaege)) {
      if (!istObjekt(z)) return true;
      if (z.wert === null || (z.quelle === QUELLE_BETRIEBLICH && !vollText(z.fundstelle))) return true;
    }
  }
  const pb = regelwerk.pflegePersonalbemessungS113c;
  if (istObjekt(pb) && pb.anwendbar !== false && pb.versorgungsform !== "ambulant") {
    if (pb.anhaltswerte === null || pb.fachkraftAnteilZiel === null || pb.pruefstatus !== "geprueft") return true;
  }
  return false;
}

/** Zählt und listet alle Felder mit `wert === null && quelle === "betrieblich_zu_pflegen"`. */
export function offenePflegefelderZaehlen(regelwerk) {
  const offen = [];
  if (!istObjekt(regelwerk)) return { anzahl: 0, felder: offen };
  const pruefeGruppe = (pfadPraefix, gruppe) => {
    if (!istObjekt(gruppe)) return;
    for (const [k, f] of Object.entries(gruppe)) {
      if (istObjekt(f) && "wert" in f && "quelle" in f && f.wert === null && f.quelle === QUELLE_BETRIEBLICH) {
        offen.push({ pfad: `${pfadPraefix}.${k}`, schluessel: k, einheit: f.einheit || null, hinweis: f.hinweis || "" });
      }
    }
  };
  pruefeGruppe("zuschlaege", regelwerk.zuschlaege);
  pruefeGruppe("schichtKorridore", regelwerk.schichtKorridore);
  pruefeGruppe("pausenUndRuhezeit", regelwerk.pausenUndRuhezeit);
  pruefeGruppe("rufbereitschaft", regelwerk.rufbereitschaft);
  pruefeGruppe("ausgleich", regelwerk.ausgleich);
  if (Array.isArray(regelwerk.bereitschaftsdienstStufen)) {
    for (const s of regelwerk.bereitschaftsdienstStufen) {
      if (!istObjekt(s)) continue;
      pruefeGruppe(`bereitschaftsdienstStufen.${String(s.stufe || "?")}`, s);
    }
  }
  if (istObjekt(regelwerk.qualifikationS34a) && istObjekt(regelwerk.qualifikationS34a.pruefungAktivieren)) {
    const f = regelwerk.qualifikationS34a.pruefungAktivieren;
    if (f.wert === null && f.quelle === QUELLE_BETRIEBLICH) {
      offen.push({ pfad: "qualifikationS34a.pruefungAktivieren", schluessel: "pruefungAktivieren", einheit: f.einheit || "boolean", hinweis: f.hinweis || "" });
    }
  }
  const pb = regelwerk.pflegePersonalbemessungS113c;
  if (istObjekt(pb) && pb.anwendbar !== false && pb.versorgungsform !== "ambulant") {
    if (pb.anhaltswerte === null) {
      offen.push({ pfad: "pflegePersonalbemessungS113c.anhaltswerte", schluessel: "anhaltswerte", einheit: "faktor", hinweis: pb.hinweis || "" });
    }
    if (pb.fachkraftAnteilZiel === null) {
      offen.push({ pfad: "pflegePersonalbemessungS113c.fachkraftAnteilZiel", schluessel: "fachkraftAnteilZiel", einheit: "faktor", hinweis: pb.hinweis || "" });
    }
  }
  return { anzahl: offen.length, felder: offen };
}

/** Prüft rekursiv auf verbotene Schlüssel, maximale Tiefe und Knotenzahl (Schutz gegen Schad-JSON). */
function strukturPruefen(wert, { maxTiefe = MAX_IMPORT_TIEFE, maxKnoten = MAX_IMPORT_KNOTEN } = {}) {
  let knoten = 0;
  const lauf = (node, tiefe, pfad) => {
    knoten += 1;
    if (knoten > maxKnoten) return { ok: false, code: "ZU_VIELE_KNOTEN", fehler: `Die Struktur überschreitet ${maxKnoten} Knoten.` };
    if (tiefe > maxTiefe) return { ok: false, code: "ZU_TIEF", fehler: `Die Schachtelungstiefe überschreitet ${maxTiefe} Ebenen.` };
    if (node === null || typeof node !== "object") {
      if (typeof node === "function" || typeof node === "symbol" || typeof node === "bigint") {
        return { ok: false, code: "UNGUELTIGER_TYP", fehler: `Unzulässiger Werttyp an ${pfad}.` };
      }
      if (typeof node === "number" && !Number.isFinite(node)) {
        return { ok: false, code: "UNGUELTIGER_TYP", fehler: `Unzulässiger Zahlenwert an ${pfad}.` };
      }
      if (typeof node === "string") {
        if (hatSteuerzeichen(node)) return { ok: false, code: "STEUERZEICHEN", fehler: `Unzulässige Steuerzeichen in ${pfad}.` };
        if (SKRIPT_RE.test(node)) return { ok: false, code: "SKRIPT_VERBOTEN", fehler: `Unzulässiger Skript- oder Ereignisinhalt in ${pfad}.` };
      }
      return { ok: true };
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const erg = lauf(node[i], tiefe + 1, `${pfad}[${i}]`);
        if (!erg.ok) return erg;
      }
      return { ok: true };
    }
    for (const key of Object.getOwnPropertyNames(node)) {
      if (VERBOTENE_SET.has(key)) {
        return { ok: false, code: "GEFAEHRLICHER_SCHLUESSEL", fehler: `Verbotener Schlüssel „${key}“ erkannt.` };
      }
      const erg = lauf(node[key], tiefe + 1, `${pfad}.${key}`);
      if (!erg.ok) return erg;
    }
    return { ok: true };
  };
  return lauf(wert, 0, "$");
}

function pruefeFeldMetadaten(feld, pfad, fehler, { maxZahl = 10000, minZahl = 0, erwarteteEinheit = null, ganzzahl = false, gesetzErlaubt = false } = {}) {
  if (!istObjekt(feld)) {
    fehler.push(`${pfad}: Feld muss ein Objekt sein.`);
    return;
  }
  if (!vollText(feld.quelle)) fehler.push(`${pfad}.quelle fehlt.`);
  else if (!gesetzErlaubt && feld.quelle === QUELLE_GESETZ) {
    fehler.push(`${pfad}: Nicht-gesetzliches Feld darf nicht quelle „${QUELLE_GESETZ}“ tragen.`);
  }
  if (!vollText(feld.hinweis)) fehler.push(`${pfad}.hinweis fehlt (Ehrlichkeits- und Herkunftshinweis erforderlich).`);
  if (feld.quellenUrl !== null && feld.quellenUrl !== undefined && !httpsUrlGueltig(feld.quellenUrl)) {
    fehler.push(`${pfad}.quellenUrl muss eine gültige https://-URL (ohne Zugangsdaten/Leerzeichen) oder null sein.`);
  }
  if (!ERLAUBTE_EINHEITEN.has(feld.einheit)) {
    fehler.push(`${pfad}.einheit „${String(feld.einheit)}“ fehlt oder ist nicht erlaubt.`);
  }
  if (feld.bezeichnung !== undefined && feld.bezeichnung !== null) {
    if (typeof feld.bezeichnung !== "string" || feld.bezeichnung.length > 120) {
      fehler.push(`${pfad}.bezeichnung muss Text bis 120 Zeichen sein.`);
    } else if (PERSONENMERKMAL_RE.test(feld.bezeichnung)) {
      fehler.push(`${pfad}.bezeichnung nennt ein unzulässiges Personenmerkmal.`);
    }
  }
  if (erwarteteEinheit && feld.einheit !== erwarteteEinheit) {
    fehler.push(`${pfad}.einheit muss „${erwarteteEinheit}“ sein.`);
  }
  if (feld.fundstelle !== null && feld.fundstelle !== undefined) {
    if (typeof feld.fundstelle !== "string" || feld.fundstelle.length > MAX_FUNDSTELLE_LAENGE) {
      fehler.push(`${pfad}.fundstelle muss Text bis ${MAX_FUNDSTELLE_LAENGE} Zeichen oder null sein.`);
    }
  }
  if (feld.aktiv !== undefined && typeof feld.aktiv !== "boolean") {
    fehler.push(`${pfad}.aktiv muss boolean sein.`);
  }
  if (feld.zeitraumVon !== null && feld.zeitraumVon !== undefined && (typeof feld.zeitraumVon !== "string" || !UHRZEIT_RE.test(feld.zeitraumVon))) {
    fehler.push(`${pfad}.zeitraumVon muss HH:MM oder null sein.`);
  }
  if (feld.zeitraumBis !== null && feld.zeitraumBis !== undefined && (typeof feld.zeitraumBis !== "string" || !UHRZEIT_BIS_RE.test(feld.zeitraumBis))) {
    fehler.push(`${pfad}.zeitraumBis muss HH:MM (oder 24:00) oder null sein.`);
  }
  if (feld.kumulativMitNacht !== null && feld.kumulativMitNacht !== undefined && typeof feld.kumulativMitNacht !== "boolean") {
    fehler.push(`${pfad}.kumulativMitNacht muss boolean oder null sein.`);
  }
  if (feld.pruefstatus !== undefined && feld.pruefstatus !== null && !ERLAUBTE_FELD_STATUS.has(feld.pruefstatus)) {
    fehler.push(`${pfad}.pruefstatus ist ungültig.`);
  }
  if (feld.gueltigAb !== null && feld.gueltigAb !== undefined && !tagGueltig(feld.gueltigAb)) {
    fehler.push(`${pfad}.gueltigAb ist kein gültiges Datum (JJJJ-MM-TT).`);
  }
  if (feld.gueltigBis !== null && feld.gueltigBis !== undefined && !tagGueltig(feld.gueltigBis)) {
    fehler.push(`${pfad}.gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).`);
  }
  if (tagGueltig(feld.gueltigAb) && tagGueltig(feld.gueltigBis) && feld.gueltigBis < feld.gueltigAb) {
    fehler.push(`${pfad}.gueltigBis liegt vor gueltigAb.`);
  }
  if (feld.wert === null) {
    if (feld.quelle !== QUELLE_BETRIEBLICH) {
      fehler.push(`${pfad}: Ein offener Wert (null) muss quelle „${QUELLE_BETRIEBLICH}“ tragen.`);
    }
    if (feld.aktiv === true) {
      fehler.push(`${pfad}: Darf mit wert: null nicht aktiviert sein.`);
    }
    if (feld.pruefstatus === "geprueft") {
      fehler.push(`${pfad}: Ein offener Wert (null) darf nicht pruefstatus „geprueft“ tragen.`);
    }
    return;
  }
  if (feld.einheit === "uhrzeit") {
    if (typeof feld.wert !== "string" || !UHRZEIT_RE.test(feld.wert)) {
      fehler.push(`${pfad}.wert muss HH:MM oder null sein.`);
    }
    return;
  }
  if (feld.einheit === "boolean") {
    if (typeof feld.wert !== "boolean") fehler.push(`${pfad}.wert muss boolean oder null sein.`);
    return;
  }
  if (typeof feld.wert !== "number" || !Number.isFinite(feld.wert) || feld.wert < minZahl || feld.wert > maxZahl) {
    fehler.push(`${pfad}.wert muss eine Zahl zwischen ${minZahl} und ${maxZahl} oder null sein.`);
  } else if (ganzzahl && !Number.isInteger(feld.wert)) {
    fehler.push(`${pfad}.wert muss eine ganze Zahl zwischen ${minZahl} und ${maxZahl} oder null sein.`);
  }
}

function pruefeGesetzFeldUnveraendert(feld, pfad, arbzgVerstoesse) {
  if (!istObjekt(feld)) return;
  if (feld.quelle !== QUELLE_GESETZ) {
    arbzgVerstoesse.push(`${pfad}: Gesetzliche ArbZG-Grenze muss quelle „${QUELLE_GESETZ}“ tragen.`);
  }
  if (feld.hart !== true || feld.abschwaechbar !== false) {
    arbzgVerstoesse.push(`${pfad}: Gesetzliche ArbZG-Grenze muss hart: true und abschwaechbar: false tragen.`);
  }
}

/**
 * Validiert ein Branchenregelwerk vollständig (Schema, Sicherheit, Ehrlichkeit,
 * ArbZG-Härte und Personenbewertungs-Verbot).
 * @param {any} regelwerk
 * @returns {{ ok: boolean, fehler: string[], warnungen: string[], arbzgVerstoesse: string[], offenePflegefelder: { anzahl: number, felder: any[] } }}
 */
export function validiereBranchenregelwerk(regelwerk) {
  const fehler = [];
  const warnungen = [];
  const arbzgVerstoesse = [];

  if (!istObjekt(regelwerk)) {
    return { ok: false, fehler: ["Branchenregelwerk muss ein Objekt sein."], warnungen, arbzgVerstoesse, offenePflegefelder: { anzahl: 0, felder: [] } };
  }

  const struktur = strukturPruefen(regelwerk);
  if (!struktur.ok) {
    return { ok: false, fehler: [struktur.fehler], warnungen, arbzgVerstoesse, offenePflegefelder: { anzahl: 0, felder: [] } };
  }

  if (regelwerk.schema !== BRANCHENREGELWERK_SCHEMA) {
    fehler.push(`schema muss „${BRANCHENREGELWERK_SCHEMA}“ sein.`);
  }
  if (regelwerk.schemaVersion !== BRANCHENREGELWERK_SCHEMA_VERSION) {
    fehler.push(`schemaVersion muss ${BRANCHENREGELWERK_SCHEMA_VERSION} sein.`);
  }
  if (!vollText(regelwerk.id) || !ID_RE.test(regelwerk.id)) {
    fehler.push("id muss 2–63 Zeichen (a–z, 0–9, Punkt, Minus, Unterstrich) enthalten.");
  }
  if (!FAMILIEN.includes(regelwerk.familie)) {
    fehler.push(`familie ungültig (erwartet: ${FAMILIEN.join(", ")}).`);
  }
  if (!vollText(regelwerk.name) || regelwerk.name.trim().length > 120) {
    fehler.push("name fehlt oder ist länger als 120 Zeichen.");
  }
  if (regelwerk.pruefstatus !== undefined && !ERLAUBTE_PRUEFSTATUS.has(regelwerk.pruefstatus)) {
    fehler.push("pruefstatus muss „vorlaeufig“ oder „geprueft“ sein.");
  }
  if (regelwerk.grundgeruest !== undefined && typeof regelwerk.grundgeruest !== "boolean") {
    fehler.push("grundgeruest muss boolean oder undefined sein.");
  }
  if (!Array.isArray(regelwerk.branchen) || !regelwerk.branchen.length || regelwerk.branchen.some((b) => !vollText(b))) {
    fehler.push("branchen muss eine nicht-leere Liste von Zeichenketten sein.");
  }

  if (vollText(regelwerk.name) && PERSONENMERKMAL_RE.test(regelwerk.name)) {
    fehler.push("name darf kein Personenmerkmal (Gesundheit, Leistung, Fehlzeit, Verhalten) nennen.");
  }

  if (!istObjekt(regelwerk.geltung)) {
    fehler.push("geltung muss ein Objekt sein.");
  } else {
    const bl = regelwerk.geltung.bundesland;
    if (bl !== null && bl !== undefined && !BUNDESLAND_CODES.has(bl)) {
      fehler.push(`geltung.bundesland „${String(bl)}“ ist kein gültiges Bundesland-Kürzel.`);
    }
    for (const k of GELTUNG_TEXTFELDER) {
      const gv = regelwerk.geltung[k];
      if (gv === null || gv === undefined) continue;
      if (typeof gv !== "string" || gv.trim().length > MAX_TEXT_KURZ) {
        fehler.push(`geltung.${k} muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
      } else if (PERSONENMERKMAL_RE.test(gv)) {
        fehler.push(`geltung.${k} darf kein Personenmerkmal nennen.`);
      }
    }
  }

  if (regelwerk.regionalStruktur !== undefined) {
    if (!Array.isArray(regelwerk.regionalStruktur)) {
      fehler.push("regionalStruktur muss eine Liste sein.");
    } else {
      const gesehenRegion = new Set();
      for (let i = 0; i < regelwerk.regionalStruktur.length; i++) {
        const r = regelwerk.regionalStruktur[i];
        if (!istObjekt(r) || !BUNDESLAND_CODES.has(r.code)) {
          fehler.push(`regionalStruktur[${i}]: ungültiges Bundesland-Kürzel.`);
          continue;
        }
        if (gesehenRegion.has(r.code)) {
          fehler.push(`regionalStruktur: doppeltes Bundesland-Kürzel „${r.code}“.`);
        }
        gesehenRegion.add(r.code);
        if (r.tarifgebiet === null && r.quelle !== undefined && r.quelle !== QUELLE_BETRIEBLICH) {
          fehler.push(`regionalStruktur[${i}]: offenes Tarifgebiet muss quelle „${QUELLE_BETRIEBLICH}“ tragen.`);
        }
        if (r.tarifgebiet !== null && r.tarifgebiet !== undefined) {
          if (typeof r.tarifgebiet !== "string" || r.tarifgebiet.trim().length > MAX_TEXT_KURZ) {
            fehler.push(`regionalStruktur[${i}].tarifgebiet muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
          } else if (PERSONENMERKMAL_RE.test(r.tarifgebiet)) {
            fehler.push(`regionalStruktur[${i}].tarifgebiet nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (r.hinweis !== undefined && typeof r.hinweis !== "string") {
          fehler.push(`regionalStruktur[${i}].hinweis muss Text sein.`);
        }
      }
    }
  }

  if (regelwerk.anlagenStruktur !== undefined) {
    if (!Array.isArray(regelwerk.anlagenStruktur)) {
      fehler.push("anlagenStruktur muss eine Liste sein.");
    } else {
      const gesehenAnlage = new Set();
      for (let i = 0; i < regelwerk.anlagenStruktur.length; i++) {
        const a = regelwerk.anlagenStruktur[i];
        if (!istObjekt(a) || !vollText(a.schluessel) || !vollText(a.bezeichnung)) {
          fehler.push(`anlagenStruktur[${i}]: schluessel und bezeichnung sind erforderlich.`);
          continue;
        }
        if (gesehenAnlage.has(a.schluessel)) {
          fehler.push(`anlagenStruktur: doppelter Schlüssel „${a.schluessel}“.`);
        }
        gesehenAnlage.add(a.schluessel);
        if (PERSONENMERKMAL_RE.test(a.bezeichnung)) {
          fehler.push(`anlagenStruktur[${i}].bezeichnung nennt ein unzulässiges Personenmerkmal.`);
        }
        if (a.anlagenBezug !== null && a.anlagenBezug !== undefined) {
          if (typeof a.anlagenBezug !== "string" || a.anlagenBezug.trim().length > MAX_TEXT_KURZ) {
            fehler.push(`anlagenStruktur[${i}].anlagenBezug muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
          } else if (PERSONENMERKMAL_RE.test(a.anlagenBezug)) {
            fehler.push(`anlagenStruktur[${i}].anlagenBezug nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (a.hinweis !== undefined && typeof a.hinweis !== "string") {
          fehler.push(`anlagenStruktur[${i}].hinweis muss Text sein.`);
        }
        if (a.quelle !== undefined && !vollText(a.quelle)) {
          fehler.push(`anlagenStruktur[${i}].quelle fehlt.`);
        }
      }
    }
  }

  /* Zuschläge: Ehrlichkeit + Bereichsgrenzen */
  if (!istObjekt(regelwerk.zuschlaege)) {
    fehler.push("zuschlaege muss ein Objekt sein.");
  } else {
    for (const [k, z] of Object.entries(regelwerk.zuschlaege)) {
      const maxZahl = istObjekt(z) && z.einheit === "eur_je_stunde" ? 1000 : istObjekt(z) && z.einheit === "faktor" ? 10 : 500;
      pruefeFeldMetadaten(z, `zuschlaege.${k}`, fehler, { minZahl: 0, maxZahl });
      if (istObjekt(z) && z.wert !== null && z.quelle === QUELLE_BETRIEBLICH && !vollText(z.fundstelle)) {
        warnungen.push(`zuschlaege.${k}: Wert gepflegt ohne Fundstelle — bitte Tarifvertrag/Beschluss dokumentieren.`);
      }
      if (istObjekt(z) && z.quelle === QUELLE_GESETZ) {
        fehler.push(`zuschlaege.${k}: Tarifzuschläge dürfen nicht als „${QUELLE_GESETZ}“ gekennzeichnet werden.`);
      }
      if (istObjekt(z) && typeof z.bezeichnung === "string" && PERSONENMERKMAL_RE.test(z.bezeichnung)) {
        fehler.push(`zuschlaege.${k}.bezeichnung nennt ein unzulässiges Personenmerkmal.`);
      }
      if (istObjekt(z)) {
        const hatVon = z.zeitraumVon !== undefined && z.zeitraumVon !== null;
        const hatBis = z.zeitraumBis !== undefined && z.zeitraumBis !== null;
        if (hatVon !== hatBis) {
          fehler.push(`zuschlaege.${k}: zeitraumVon und zeitraumBis müssen gemeinsam gesetzt oder beide null sein.`);
        } else if (hatVon && z.zeitraumVon === z.zeitraumBis) {
          fehler.push(`zuschlaege.${k}: zeitraumVon und zeitraumBis dürfen nicht identisch sein.`);
        }
      }
    }
  }

  /* Schichtkorridore + harte ArbZG § 3 Grenzen */
  const sk = regelwerk.schichtKorridore;
  if (!istObjekt(sk)) {
    fehler.push("schichtKorridore muss ein Objekt sein.");
  } else {
    pruefeFeldMetadaten(sk.gesetzlichMaxTagOhneAusgleichStunden, "schichtKorridore.gesetzlichMaxTagOhneAusgleichStunden", fehler, { minZahl: 0, maxZahl: 24, erwarteteEinheit: "stunden", gesetzErlaubt: true });
    pruefeFeldMetadaten(sk.gesetzlichMaxTagMitAusgleichStunden, "schichtKorridore.gesetzlichMaxTagMitAusgleichStunden", fehler, { minZahl: 0, maxZahl: 24, erwarteteEinheit: "stunden", gesetzErlaubt: true });
    pruefeFeldMetadaten(sk.gesetzlichAusgleichWochenMax, "schichtKorridore.gesetzlichAusgleichWochenMax", fehler, { minZahl: 1, maxZahl: 104, erwarteteEinheit: "wochen", ganzzahl: true, gesetzErlaubt: true });
    pruefeFeldMetadaten(sk.betrieblichMaxSchichtStunden, "schichtKorridore.betrieblichMaxSchichtStunden", fehler, { minZahl: 0.25, maxZahl: 24, erwarteteEinheit: "stunden" });
    pruefeFeldMetadaten(sk.minSchichtStunden, "schichtKorridore.minSchichtStunden", fehler, { minZahl: 0.25, maxZahl: 24, erwarteteEinheit: "stunden" });
    pruefeFeldMetadaten(sk.maxNachtschichtenFolge, "schichtKorridore.maxNachtschichtenFolge", fehler, { minZahl: 1, maxZahl: 31, erwarteteEinheit: "tage", ganzzahl: true });
    pruefeFeldMetadaten(sk.nachtfensterVon, "schichtKorridore.nachtfensterVon", fehler, { erwarteteEinheit: "uhrzeit" });
    pruefeFeldMetadaten(sk.nachtfensterBis, "schichtKorridore.nachtfensterBis", fehler, { erwarteteEinheit: "uhrzeit" });
    pruefeFeldMetadaten(sk.wochenstunden, "schichtKorridore.wochenstunden", fehler, { minZahl: 1, maxZahl: 60, erwarteteEinheit: "stunden" });

    pruefeGesetzFeldUnveraendert(sk.gesetzlichMaxTagOhneAusgleichStunden, "schichtKorridore.gesetzlichMaxTagOhneAusgleichStunden", arbzgVerstoesse);
    pruefeGesetzFeldUnveraendert(sk.gesetzlichMaxTagMitAusgleichStunden, "schichtKorridore.gesetzlichMaxTagMitAusgleichStunden", arbzgVerstoesse);
    pruefeGesetzFeldUnveraendert(sk.gesetzlichAusgleichWochenMax, "schichtKorridore.gesetzlichAusgleichWochenMax", arbzgVerstoesse);

    if (typeof sk.gesetzlichMaxTagOhneAusgleichStunden?.wert !== "number" || !Number.isFinite(sk.gesetzlichMaxTagOhneAusgleichStunden.wert) || sk.gesetzlichMaxTagOhneAusgleichStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden) {
      arbzgVerstoesse.push(`Gesetzliche tägliche Arbeitszeit ohne Ausgleich darf ${ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden} h nicht überschreiten (§ 3 Satz 1 ArbZG).`);
    }
    if (typeof sk.gesetzlichMaxTagMitAusgleichStunden?.wert !== "number" || !Number.isFinite(sk.gesetzlichMaxTagMitAusgleichStunden.wert) || sk.gesetzlichMaxTagMitAusgleichStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
      arbzgVerstoesse.push(`Gesetzliche Höchstarbeitszeit je Werktag darf ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h nicht überschreiten (§ 3 Satz 2 ArbZG).`);
    }
    if (typeof sk.gesetzlichAusgleichWochenMax?.wert !== "number" || !Number.isFinite(sk.gesetzlichAusgleichWochenMax.wert) || sk.gesetzlichAusgleichWochenMax.wert > ARBZG_HARTE_GRENZEN.ausgleichWochenMax) {
      arbzgVerstoesse.push(`Gesetzlicher Ausgleichszeitraum darf ${ARBZG_HARTE_GRENZEN.ausgleichWochenMax} Wochen nicht überschreiten (§ 3 Satz 2 ArbZG).`);
    }
    if (sk.betrieblichMaxSchichtStunden?.wert !== null && sk.betrieblichMaxSchichtStunden?.wert !== undefined && (typeof sk.betrieblichMaxSchichtStunden.wert !== "number" || !Number.isFinite(sk.betrieblichMaxSchichtStunden.wert) || sk.betrieblichMaxSchichtStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden)) {
      arbzgVerstoesse.push(`Betriebliche Schichtobergrenze (${String(sk.betrieblichMaxSchichtStunden.wert)} h) überschreitet ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h (§ 3 Satz 2 ArbZG).`);
    }
    if (sk.minSchichtStunden?.wert !== null && sk.minSchichtStunden?.wert !== undefined && (typeof sk.minSchichtStunden.wert !== "number" || !Number.isFinite(sk.minSchichtStunden.wert) || sk.minSchichtStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden)) {
      arbzgVerstoesse.push(`Mindestschichtdauer (${String(sk.minSchichtStunden.wert)} h) überschreitet die gesetzliche Höchstarbeitszeit von ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h (§ 3 Satz 2 ArbZG).`);
    }
    if (sk.optOutMaxWochenstunden !== undefined) {
      pruefeFeldMetadaten(sk.optOutMaxWochenstunden, "schichtKorridore.optOutMaxWochenstunden", fehler, { minZahl: 1, maxZahl: 60, erwarteteEinheit: "stunden" });
    }
  }

  /* Pausen & Ruhezeit + harte ArbZG §§ 4–5 Grenzen */
  const pr = regelwerk.pausenUndRuhezeit;
  if (!istObjekt(pr)) {
    fehler.push("pausenUndRuhezeit muss ein Objekt sein.");
  } else {
    pruefeFeldMetadaten(pr.pauseAb6hMinuten, "pausenUndRuhezeit.pauseAb6hMinuten", fehler, { minZahl: 0, maxZahl: 240, erwarteteEinheit: "minuten", gesetzErlaubt: true });
    pruefeFeldMetadaten(pr.pauseAb9hMinuten, "pausenUndRuhezeit.pauseAb9hMinuten", fehler, { minZahl: 0, maxZahl: 240, erwarteteEinheit: "minuten", gesetzErlaubt: true });
    pruefeFeldMetadaten(pr.ruhezeitMinStunden, "pausenUndRuhezeit.ruhezeitMinStunden", fehler, { minZahl: 0, maxZahl: 48, erwarteteEinheit: "stunden", gesetzErlaubt: true });
    pruefeFeldMetadaten(pr.betrieblichePauseAb6hMinuten, "pausenUndRuhezeit.betrieblichePauseAb6hMinuten", fehler, { minZahl: 0, maxZahl: 240, erwarteteEinheit: "minuten" });
    pruefeFeldMetadaten(pr.betrieblichePauseAb9hMinuten, "pausenUndRuhezeit.betrieblichePauseAb9hMinuten", fehler, { minZahl: 0, maxZahl: 240, erwarteteEinheit: "minuten" });
    pruefeFeldMetadaten(pr.betrieblicheRuhezeitStunden, "pausenUndRuhezeit.betrieblicheRuhezeitStunden", fehler, { minZahl: 0, maxZahl: 48, erwarteteEinheit: "stunden" });

    pruefeGesetzFeldUnveraendert(pr.pauseAb6hMinuten, "pausenUndRuhezeit.pauseAb6hMinuten", arbzgVerstoesse);
    pruefeGesetzFeldUnveraendert(pr.pauseAb9hMinuten, "pausenUndRuhezeit.pauseAb9hMinuten", arbzgVerstoesse);
    pruefeGesetzFeldUnveraendert(pr.ruhezeitMinStunden, "pausenUndRuhezeit.ruhezeitMinStunden", arbzgVerstoesse);

    if (typeof pr.ruhezeitMinStunden?.wert !== "number" || !Number.isFinite(pr.ruhezeitMinStunden.wert) || pr.ruhezeitMinStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      arbzgVerstoesse.push(`Gesetzliche Ruhezeit (${String(pr.ruhezeitMinStunden?.wert)} h) unterschreitet ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
    }
    if (pr.betrieblicheRuhezeitStunden?.wert !== null && pr.betrieblicheRuhezeitStunden?.wert !== undefined && (typeof pr.betrieblicheRuhezeitStunden.wert !== "number" || !Number.isFinite(pr.betrieblicheRuhezeitStunden.wert) || pr.betrieblicheRuhezeitStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden)) {
      arbzgVerstoesse.push(`Betriebliche Ruhezeit (${String(pr.betrieblicheRuhezeitStunden.wert)} h) unterschreitet die gesetzliche Untergrenze von ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
    }
    if (typeof pr.pauseAb6hMinuten?.wert !== "number" || !Number.isFinite(pr.pauseAb6hMinuten.wert) || pr.pauseAb6hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten) {
      arbzgVerstoesse.push(`Gesetzliche Pause ab 6 h (${String(pr.pauseAb6hMinuten?.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (pr.betrieblichePauseAb6hMinuten?.wert !== null && pr.betrieblichePauseAb6hMinuten?.wert !== undefined && (typeof pr.betrieblichePauseAb6hMinuten.wert !== "number" || !Number.isFinite(pr.betrieblichePauseAb6hMinuten.wert) || pr.betrieblichePauseAb6hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten)) {
      arbzgVerstoesse.push(`Betriebliche Pause ab 6 h (${String(pr.betrieblichePauseAb6hMinuten.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (typeof pr.pauseAb9hMinuten?.wert !== "number" || !Number.isFinite(pr.pauseAb9hMinuten.wert) || pr.pauseAb9hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten) {
      arbzgVerstoesse.push(`Gesetzliche Pause ab 9 h (${String(pr.pauseAb9hMinuten?.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (pr.betrieblichePauseAb9hMinuten?.wert !== null && pr.betrieblichePauseAb9hMinuten?.wert !== undefined && (typeof pr.betrieblichePauseAb9hMinuten.wert !== "number" || !Number.isFinite(pr.betrieblichePauseAb9hMinuten.wert) || pr.betrieblichePauseAb9hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten)) {
      arbzgVerstoesse.push(`Betriebliche Pause ab 9 h (${String(pr.betrieblichePauseAb9hMinuten.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
  }

  /* Bereitschaftsdienststufen (AVR Diakonie: I–III) */
  if (!Array.isArray(regelwerk.bereitschaftsdienstStufen)) {
    fehler.push("bereitschaftsdienstStufen muss eine Liste sein.");
  } else {
    const gesehen = new Set();
    for (let i = 0; i < regelwerk.bereitschaftsdienstStufen.length; i++) {
      const s = regelwerk.bereitschaftsdienstStufen[i];
      if (!istObjekt(s) || !vollText(s.stufe)) {
        fehler.push(`bereitschaftsdienstStufen[${i}]: stufe fehlt.`);
        continue;
      }
      if (gesehen.has(s.stufe)) fehler.push(`bereitschaftsdienstStufen: doppelte Stufe „${s.stufe}“.`);
      gesehen.add(s.stufe);
      if (s.bezeichnung !== undefined) {
        if (typeof s.bezeichnung !== "string" || s.bezeichnung.length > 120) {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.bezeichnung muss Text bis 120 Zeichen sein.`);
        } else if (PERSONENMERKMAL_RE.test(s.bezeichnung)) {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.bezeichnung nennt ein unzulässiges Personenmerkmal.`);
        }
      }
      if (s.hinweis !== undefined && typeof s.hinweis !== "string") {
        fehler.push(`bereitschaftsdienstStufen.${s.stufe}.hinweis muss Text sein.`);
      }
      pruefeFeldMetadaten(s.einsatzanteilVonProzent, `bereitschaftsdienstStufen.${s.stufe}.einsatzanteilVonProzent`, fehler, { minZahl: 0, maxZahl: 100, erwarteteEinheit: "prozent" });
      pruefeFeldMetadaten(s.einsatzanteilBisProzent, `bereitschaftsdienstStufen.${s.stufe}.einsatzanteilBisProzent`, fehler, { minZahl: 0, maxZahl: 100, erwarteteEinheit: "prozent" });
      pruefeFeldMetadaten(s.bewertungsFaktor, `bereitschaftsdienstStufen.${s.stufe}.bewertungsFaktor`, fehler, { minZahl: 0, maxZahl: 1, erwarteteEinheit: "faktor" });
    }
  }

  /* Rufbereitschaft */
  if (regelwerk.rufbereitschaft !== null && regelwerk.rufbereitschaft !== undefined) {
    const rb = regelwerk.rufbereitschaft;
    if (!istObjekt(rb)) {
      fehler.push("rufbereitschaft muss ein Objekt oder null sein.");
    } else {
      pruefeFeldMetadaten(rb.pauschaleWerktagFaktor, "rufbereitschaft.pauschaleWerktagFaktor", fehler, { minZahl: 0, maxZahl: 5, erwarteteEinheit: "faktor" });
      pruefeFeldMetadaten(rb.pauschaleWochenendeFaktor, "rufbereitschaft.pauschaleWochenendeFaktor", fehler, { minZahl: 0, maxZahl: 5, erwarteteEinheit: "faktor" });
      pruefeFeldMetadaten(rb.inanspruchnahmeMindestMinuten, "rufbereitschaft.inanspruchnahmeMindestMinuten", fehler, { minZahl: 0, maxZahl: 480, erwarteteEinheit: "minuten" });
      pruefeFeldMetadaten(rb.wegezeitAnrechnung, "rufbereitschaft.wegezeitAnrechnung", fehler, { erwarteteEinheit: "boolean" });
      pruefeFeldMetadaten(rb.ruhezeitNachEinsatzStunden, "rufbereitschaft.ruhezeitNachEinsatzStunden", fehler, { minZahl: 0, maxZahl: 48, erwarteteEinheit: "stunden" });
      if (rb.ruhezeitNachEinsatzStunden?.wert !== null && rb.ruhezeitNachEinsatzStunden?.wert !== undefined && (typeof rb.ruhezeitNachEinsatzStunden.wert !== "number" || !Number.isFinite(rb.ruhezeitNachEinsatzStunden.wert) || rb.ruhezeitNachEinsatzStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden)) {
        arbzgVerstoesse.push(`Ruhezeit nach Rufbereitschaftseinsatz (${String(rb.ruhezeitNachEinsatzStunden.wert)} h) unterschreitet ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
      }
    }
  }

  /* Ausgleich & Ersatzruhetage */
  if (!istObjekt(regelwerk.ausgleich)) {
    fehler.push("ausgleich muss ein Objekt sein.");
  } else {
    for (const [k, f] of Object.entries(regelwerk.ausgleich)) {
      const maxZahl = istObjekt(f) && f.einheit === "faktor" ? 10 : 366;
      const istGesetzAusgleich = k === "ersatzruhetagSonntagTage" || k === "ersatzruhetagFeiertagWochen" || k === "mindestSonntageFreiImJahr";
      const minZahl = istGesetzAusgleich ? 1 : 0;
      const erwarteteEinheit = k === "ersatzruhetagSonntagTage" || k === "mindestSonntageFreiImJahr"
        ? "tage"
        : k === "ersatzruhetagFeiertagWochen"
          ? "wochen"
          : null;
      pruefeFeldMetadaten(f, `ausgleich.${k}`, fehler, { minZahl, maxZahl, erwarteteEinheit, ganzzahl: istGesetzAusgleich, gesetzErlaubt: istGesetzAusgleich });
    }
    pruefeGesetzFeldUnveraendert(regelwerk.ausgleich.ersatzruhetagSonntagTage, "ausgleich.ersatzruhetagSonntagTage", arbzgVerstoesse);
    pruefeGesetzFeldUnveraendert(regelwerk.ausgleich.ersatzruhetagFeiertagWochen, "ausgleich.ersatzruhetagFeiertagWochen", arbzgVerstoesse);
    const so = regelwerk.ausgleich.ersatzruhetagSonntagTage?.wert;
    if (typeof so !== "number" || !Number.isFinite(so) || so < 1 || so > ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage) {
      arbzgVerstoesse.push(`Ersatzruhetag für Sonntagsarbeit muss zwischen 1 und ${ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage} Tagen liegen (§ 11 Abs. 3 ArbZG).`);
    }
    const ft = regelwerk.ausgleich.ersatzruhetagFeiertagWochen?.wert;
    if (typeof ft !== "number" || !Number.isFinite(ft) || ft < 1 || ft > ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen) {
      arbzgVerstoesse.push(`Ersatzruhetag für Feiertagsarbeit muss zwischen 1 und ${ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen} Wochen liegen (§ 11 Abs. 3 ArbZG).`);
    }
    if (Object.prototype.hasOwnProperty.call(regelwerk.ausgleich, "mindestSonntageFreiImJahr")) {
      pruefeGesetzFeldUnveraendert(regelwerk.ausgleich.mindestSonntageFreiImJahr, "ausgleich.mindestSonntageFreiImJahr", arbzgVerstoesse);
      const soFrei = regelwerk.ausgleich.mindestSonntageFreiImJahr?.wert;
      if (typeof soFrei !== "number" || !Number.isFinite(soFrei) || soFrei < ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr) {
        arbzgVerstoesse.push(`Mindestzahl beschäftigungsfreier Sonntage im Jahr darf ${ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr} nicht unterschreiten (§ 11 Abs. 1 ArbZG).`);
      }
    }
  }

  /* § 34a GewO-Qualifikationsverknüpfung */
  if (regelwerk.qualifikationS34a !== null && regelwerk.qualifikationS34a !== undefined) {
    const q = regelwerk.qualifikationS34a;
    if (!istObjekt(q)) {
      fehler.push("qualifikationS34a muss ein Objekt oder null sein.");
    } else {
      pruefeFeldMetadaten(q.pruefungAktivieren, "qualifikationS34a.pruefungAktivieren", fehler, { erwarteteEinheit: "boolean" });
      if (q.sachkundeTaetigkeiten !== undefined && (!Array.isArray(q.sachkundeTaetigkeiten) || q.sachkundeTaetigkeiten.some((t) => !vollText(t)))) {
        fehler.push("qualifikationS34a.sachkundeTaetigkeiten muss eine Liste von Texten sein.");
      }
      if (q.marken !== undefined && (!Array.isArray(q.marken) || q.marken.some((m) => !vollText(m)))) {
        fehler.push("qualifikationS34a.marken muss eine Liste von Texten sein.");
      }
      if (q.zusatzQualifikationen !== undefined && (!Array.isArray(q.zusatzQualifikationen) || q.zusatzQualifikationen.some((z) => !vollText(z)))) {
        fehler.push("qualifikationS34a.zusatzQualifikationen muss eine Liste von Texten sein.");
      }
    }
  }

  /* § 113c SGB XI (PeBeM) Personalbemessungs-Metadaten */
  if (regelwerk.pflegePersonalbemessungS113c !== null && regelwerk.pflegePersonalbemessungS113c !== undefined) {
    const pb = regelwerk.pflegePersonalbemessungS113c;
    if (!istObjekt(pb)) {
      fehler.push("pflegePersonalbemessungS113c muss ein Objekt oder null sein.");
    } else {
      if (pb.sperrt !== false) {
        fehler.push("pflegePersonalbemessungS113c.sperrt muss false sein (§ 113c SGB XI erzeugt niemals eine harte Sperre).");
      }
      if (pb.versorgungsform !== null && pb.versorgungsform !== undefined && !ERLAUBTE_PEBEM_VERSORGUNG.has(pb.versorgungsform)) {
        fehler.push("pflegePersonalbemessungS113c.versorgungsform muss „vollstationaer“, „ambulant“ oder null sein.");
      }
      if (pb.anwendbar !== null && pb.anwendbar !== undefined && typeof pb.anwendbar !== "boolean") {
        fehler.push("pflegePersonalbemessungS113c.anwendbar muss boolean oder null sein.");
      }
      if (pb.versorgungsform === "ambulant" && pb.anwendbar === true) {
        fehler.push("pflegePersonalbemessungS113c: Ambulante Versorgung ist von § 113c SGB XI getrennt (anwendbar darf nicht true sein).");
      }
      if (!vollText(pb.quelle)) {
        fehler.push("pflegePersonalbemessungS113c.quelle fehlt.");
      }
      if (!vollText(pb.hinweis)) {
        fehler.push("pflegePersonalbemessungS113c.hinweis fehlt.");
      }
      if (pb.quellenUrl !== null && pb.quellenUrl !== undefined && !httpsUrlGueltig(pb.quellenUrl)) {
        fehler.push("pflegePersonalbemessungS113c.quellenUrl muss eine gültige https://-URL oder null sein.");
      }
      if (pb.pruefstatus === "geprueft" && (pb.anhaltswerte === null || pb.fachkraftAnteilZiel === null)) {
        fehler.push("pflegePersonalbemessungS113c darf nicht „geprueft“ sein, solange anhaltswerte oder fachkraftAnteilZiel null sind.");
      }
      const fPr = pruefePebemFassung({
        version: pb.pebemVersion,
        gueltigVon: pb.gueltigVon ?? null,
        gueltigBis: pb.gueltigBis ?? null,
        bundesland: regelwerk.geltung?.bundesland ?? null,
        quelle: pb.quelle ?? null,
        fundstelle: pb.fundstelle ?? null,
        quellenUrl: pb.quellenUrl ?? null,
        stand: pb.stand ?? null,
        pruefstatus: pb.pruefstatus ?? "vorlaeufig",
        geprueftAm: pb.geprueftAm ?? null,
        mappingNiveaus: {},
        anhaltswerte: pb.anhaltswerte ?? null,
        fachkraftAnteilZiel: pb.fachkraftAnteilZiel ?? null,
      });
      if (!fPr.ok) {
        for (const f of fPr.fehler) fehler.push(`pflegePersonalbemessungS113c: ${f}`);
      }
    }
  }

  if (regelwerk.hinweise !== undefined && (!Array.isArray(regelwerk.hinweise) || regelwerk.hinweise.some((t) => typeof t !== "string"))) {
    fehler.push("hinweise muss eine Liste von Texten sein.");
  }
  if (regelwerk.offeneFreigaben !== undefined && (!Array.isArray(regelwerk.offeneFreigaben) || regelwerk.offeneFreigaben.some((t) => typeof t !== "string"))) {
    fehler.push("offeneFreigaben muss eine Liste von Texten sein.");
  }

  /* Konflikte ebenfalls als Warnungen/Fehler berücksichtigen */
  const konflikte = erkenneRegelwerkKonflikte(regelwerk);
  for (const k of konflikte) {
    if (k.schwere === "fehler") fehler.push(k.text);
    else warnungen.push(k.text);
  }

  const offenePflegefelder = offenePflegefelderZaehlen(regelwerk);
  const hatOffeneFreigaben = Array.isArray(regelwerk.offeneFreigaben) && regelwerk.offeneFreigaben.length > 0;
  if (regelwerk.grundgeruest === false && (offenePflegefelder.anzahl > 0 || hatOffeneFreigaben || regelwerk.pruefstatus !== "geprueft")) {
    fehler.push("grundgeruest darf nicht false sein, solange offene Pflegefelder oder offene Freigaben bestehen oder pruefstatus nicht „geprueft“ ist.");
  }
  if (offenePflegefelder.anzahl > 0) {
    warnungen.push(`${offenePflegefelder.anzahl} Feld(er) stehen auf null („betrieblich zu pflegen“).`);
  }

  const alleFehler = [...fehler, ...arbzgVerstoesse];
  return {
    ok: alleFehler.length === 0,
    fehler: alleFehler,
    warnungen,
    arbzgVerstoesse,
    offenePflegefelder,
  };
}

/**
 * Erkennt interne Regelwerk-Konflikte sowie Abweichungen gegenüber einem optionalen
 * Betriebsobjekt (`mandant`), ohne bestehende Betriebsdaten zu überschreiben.
 * @param {any} regelwerk
 * @param {any} [mandant]
 * @returns {Array<{ code: string, schwere: "fehler"|"hinweis", pfad: string, text: string }>}
 */
export function erkenneRegelwerkKonflikte(regelwerk, mandant = null) {
  /** @type {Array<{ code: string, schwere: "fehler"|"hinweis", pfad: string, text: string }>} */
  const konflikte = [];
  if (!istObjekt(regelwerk)) return konflikte;

  const sk = istObjekt(regelwerk.schichtKorridore) ? regelwerk.schichtKorridore : {};
  const minS = sk.minSchichtStunden?.wert;
  const maxS = sk.betrieblichMaxSchichtStunden?.wert;
  if (typeof minS === "number" && typeof maxS === "number" && minS > maxS) {
    konflikte.push({
      code: "SCHICHT_KORRIDOR_KONFLIKT",
      schwere: "fehler",
      pfad: "schichtKorridore",
      text: `Mindestschichtdauer (${minS} h) liegt über der betrieblichen Höchstschichtdauer (${maxS} h).`,
    });
  }
  const nVon = sk.nachtfensterVon?.wert;
  const nBis = sk.nachtfensterBis?.wert;
  const hatNVon = typeof nVon === "string";
  const hatNBis = typeof nBis === "string";
  if (hatNVon !== hatNBis) {
    konflikte.push({
      code: "NACHTFENSTER_UNVOLLSTAENDIG",
      schwere: "fehler",
      pfad: "schichtKorridore.nachtfensterVon",
      text: "Nachtfenster-Beginn und -Ende müssen gemeinsam gepflegt oder beide null sein.",
    });
  } else if (hatNVon && hatNBis && nVon === nBis) {
    konflikte.push({
      code: "NACHTFENSTER_LEER",
      schwere: "fehler",
      pfad: "schichtKorridore.nachtfensterVon",
      text: `Nachtfenster-Beginn und -Ende sind identisch (${nVon}).`,
    });
  }
  if (typeof maxS === "number" && maxS > ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden && maxS <= ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
    konflikte.push({
      code: "SCHICHT_AUSGLEICH_HINWEIS",
      schwere: "hinweis",
      pfad: "schichtKorridore.betrieblichMaxSchichtStunden",
      text: `Bei mehr als ${ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden} h je Werktag ist der Ausgleich auf 8 h im Durchschnitt innerhalb von 6 Kalendermonaten bzw. 24 Wochen sicherzustellen (§ 3 Satz 2 ArbZG).`,
    });
  }
  const optOut = sk.optOutMaxWochenstunden?.wert;
  if (typeof optOut === "number" && optOut > 48) {
    konflikte.push({
      code: "OPTOUT_EINWILLIGUNG_HINWEIS",
      schwere: "hinweis",
      pfad: "schichtKorridore.optOutMaxWochenstunden",
      text: `Eine Opt-out-Obergrenze über 48 h/Woche (${optOut} h) erfordert eine tarifliche Grundlage und schriftliche Einwilligung (§ 7 Abs. 2a ArbZG).`,
    });
  }

  if (istObjekt(regelwerk.zuschlaege)) {
    for (const [k, z] of Object.entries(regelwerk.zuschlaege)) {
      if (!istObjekt(z)) continue;
      const zVon = z.zeitraumVon;
      const zBis = z.zeitraumBis;
      if (typeof zVon === "string" && typeof zBis === "string" && zVon === zBis) {
        konflikte.push({
          code: "ZUSCHLAG_ZEITRAUM_LEER",
          schwere: "fehler",
          pfad: `zuschlaege.${k}`,
          text: `Zuschlag „${k}“: Zeitraum-Beginn und -Ende sind identisch (${zVon}).`,
        });
      } else if ((typeof zVon === "string") !== (typeof zBis === "string")) {
        konflikte.push({
          code: "ZUSCHLAG_ZEITRAUM_UNVOLLSTAENDIG",
          schwere: "hinweis",
          pfad: `zuschlaege.${k}`,
          text: `Zuschlag „${k}“: Bitte Beginn und Ende des Zeitraums vollständig angeben.`,
        });
      }
    }
  }

  const pr = istObjekt(regelwerk.pausenUndRuhezeit) ? regelwerk.pausenUndRuhezeit : {};
  const bp6 = pr.betrieblichePauseAb6hMinuten?.wert;
  const bp9 = pr.betrieblichePauseAb9hMinuten?.wert;
  if (typeof bp6 === "number" && typeof bp9 === "number" && bp9 < bp6) {
    konflikte.push({
      code: "PAUSEN_REIHENFOLGE",
      schwere: "fehler",
      pfad: "pausenUndRuhezeit",
      text: `Betriebliche Pause ab 9 h (${bp9} min) ist kürzer als die Pause ab 6 h (${bp6} min).`,
    });
  }

  const stufen = Array.isArray(regelwerk.bereitschaftsdienstStufen) ? regelwerk.bereitschaftsdienstStufen : [];
  const bereiche = [];
  let vorherFaktor = null;
  for (const s of stufen) {
    if (!istObjekt(s)) continue;
    const von = s.einsatzanteilVonProzent?.wert;
    const bis = s.einsatzanteilBisProzent?.wert;
    const fak = s.bewertungsFaktor?.wert;
    if (typeof von === "number" && typeof bis === "number") {
      if (von > bis) {
        konflikte.push({
          code: "BEREITSCHAFT_BAND_UNGUELTIG",
          schwere: "fehler",
          pfad: `bereitschaftsdienstStufen.${s.stufe}`,
          text: `Stufe ${s.stufe}: Einsatzanteil-Untergrenze (${von} %) ist größer als Obergrenze (${bis} %).`,
        });
      }
      for (const b of bereiche) {
        if (von < b.bis && b.von < bis) {
          konflikte.push({
            code: "BEREITSCHAFT_UEBERLAPPUNG",
            schwere: "fehler",
            pfad: `bereitschaftsdienstStufen.${s.stufe}`,
            text: `Einsatzanteil-Bereich der Stufe ${s.stufe} überlappt mit Stufe ${b.stufe}.`,
          });
        }
      }
      bereiche.push({ stufe: s.stufe, von, bis });
    } else if ((typeof von === "number") !== (typeof bis === "number")) {
      konflikte.push({
        code: "BEREITSCHAFT_BAND_UNVOLLSTAENDIG",
        schwere: "hinweis",
        pfad: `bereitschaftsdienstStufen.${s.stufe}`,
        text: `Stufe ${s.stufe}: Bitte Unter- und Obergrenze des Einsatzanteils gemeinsam pflegen.`,
      });
    }
    if (typeof fak === "number") {
      if (vorherFaktor !== null && fak < vorherFaktor) {
        konflikte.push({
          code: "BEREITSCHAFT_FAKTOR_REIHENFOLGE",
          schwere: "fehler",
          pfad: `bereitschaftsdienstStufen.${s.stufe}.bewertungsFaktor`,
          text: `Bewertungsfaktor der Stufe ${s.stufe} (${fak}) ist kleiner als der der vorherigen Stufe (${vorherFaktor}).`,
        });
      }
      vorherFaktor = fak;
    }
  }

  /* Konfliktabgleich mit bestehendem Betrieb (nur lesend, nie überschreibend). */
  if (istObjekt(mandant)) {
    const einst = istObjekt(mandant.einstellungen) ? mandant.einstellungen : {};
    if (typeof einst.ruhezeit === "number" && einst.ruhezeit < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      konflikte.push({
        code: "MANDANT_RUHEZEIT_UNTER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.ruhezeit",
        text: `Gespeicherte Betriebsruhezeit (${einst.ruhezeit} h) unterschreitet § 5 Abs. 1 ArbZG (${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h).`,
      });
    }
    if (regelwerk.familie === "bdsw" && regelwerk.qualifikationS34a?.pruefungAktivieren?.wert === true && einst.s34a?.aktiv !== true) {
      konflikte.push({
        code: "MANDANT_S34A_INAKTIV",
        schwere: "hinweis",
        pfad: "mandant.einstellungen.s34a.aktiv",
        text: "Im Regelwerk ist die § 34a GewO-Prüfung vorgesehen, im Betrieb aber noch nicht aktiviert.",
      });
    }
    if (regelwerk.familie === "avr-diakonie" && Array.isArray(mandant.bereitschaftStufen) && mandant.bereitschaftStufen.length > 0) {
      konflikte.push({
        code: "MANDANT_BEREITSCHAFT_SCHABLONE",
        schwere: "hinweis",
        pfad: "mandant.bereitschaftStufen",
        text: "Der Betrieb führt bereits aktive Bereitschaftsstufen — die AVR-Schablone überschreibt diese niemals.",
      });
    }
  }
  return konflikte;
}

const istGesetzOderArbzgQuelle = (q) => typeof q === "string" && (q === QUELLE_GESETZ || /\barbzg\b/i.test(q));
const betrieblicheQuelle = (feld) => (vollText(feld?.quelle) && !istGesetzOderArbzgQuelle(feld.quelle) ? feld.quelle.trim() : QUELLE_BETRIEBLICH);
const betrieblicheFundstelle = (feld) => (vollText(feld?.fundstelle) ? feld.fundstelle.trim() : null);

/**
 * Erzeugt Regelobjekte kompatibel zu `server/lib/regelbaukasten-erweitert.mjs`.
 * Gesetzliche ArbZG-Grenzen sind immer aktiv (`verified`, `recht`); betriebliche
 * Zusatzwerte sind vorläufig (`provisional`, höchstens `hinweis`) und dürfen
 * niemals in die sperrenden `-ARBZG-*`-Regeln eingerechnet werden.
 * @param {any} regelwerk
 */
export function erzeugeBaukastenRegeln(regelwerk) {
  const rw = istObjekt(regelwerk) ? regelwerk : {};
  const sk = istObjekt(rw.schichtKorridore) ? rw.schichtKorridore : {};
  const pr = istObjekt(rw.pausenUndRuhezeit) ? rw.pausenUndRuhezeit : {};
  const idPraefix = vollText(rw.id) ? rw.id.toUpperCase() : "BRANCHE";

  const arbzgRuhe = ARBZG_HARTE_GRENZEN.ruhezeitMinStunden;
  const arbzgMaxSchicht = ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden;
  const arbzgPause6h = ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten;
  const arbzgPause9h = ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten;

  /** @type {Array<Record<string, any>>} */
  const regeln = [
    {
      id: `${idPraefix}-ARBZG-RUHEZEIT`,
      bezeichnung: "Mindestruhezeit nach Schichtende",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 5 Abs. 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Ruhezeit in Stunden", mindestens: arbzgRuhe },
    },
    {
      id: `${idPraefix}-ARBZG-SCHICHTDAUER`,
      bezeichnung: "Höchstarbeitszeit je Schicht",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 3",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Schichtdauer in Stunden", hoechstens: arbzgMaxSchicht },
    },
    {
      id: `${idPraefix}-ARBZG-PAUSE-6H`,
      bezeichnung: "Mindestpause bei mehr als 6 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 4 Satz 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Pause ab 6 h in Minuten", mindestens: arbzgPause6h },
    },
    {
      id: `${idPraefix}-ARBZG-PAUSE-9H`,
      bezeichnung: "Mindestpause bei mehr als 9 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 4 Satz 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Pause ab 9 h in Minuten", mindestens: arbzgPause9h },
    },
  ];

  const betrRuhe = pr.betrieblicheRuhezeitStunden?.wert;
  if (typeof betrRuhe === "number" && Number.isFinite(betrRuhe) && betrRuhe > arbzgRuhe) {
    regeln.push({
      id: `${idPraefix}-BETRIEB-RUHEZEIT`,
      bezeichnung: "Betriebliche Mindestruhezeit nach Schichtende",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblicheRuhezeitStunden),
      fundstelle: betrieblicheFundstelle(pr.betrieblicheRuhezeitStunden),
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Ruhezeit in Stunden", mindestens: betrRuhe },
    });
  }

  const betrMaxSchicht = sk.betrieblichMaxSchichtStunden?.wert;
  if (typeof betrMaxSchicht === "number" && Number.isFinite(betrMaxSchicht) && betrMaxSchicht > 0 && betrMaxSchicht < arbzgMaxSchicht) {
    regeln.push({
      id: `${idPraefix}-BETRIEB-SCHICHTDAUER`,
      bezeichnung: "Betriebliche Höchstarbeitszeit je Schicht",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(sk.betrieblichMaxSchichtStunden),
      fundstelle: betrieblicheFundstelle(sk.betrieblichMaxSchichtStunden),
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Schichtdauer in Stunden", hoechstens: betrMaxSchicht },
    });
  }

  const betrPause6h = pr.betrieblichePauseAb6hMinuten?.wert;
  if (typeof betrPause6h === "number" && Number.isFinite(betrPause6h) && betrPause6h > arbzgPause6h) {
    regeln.push({
      id: `${idPraefix}-BETRIEB-PAUSE-6H`,
      bezeichnung: "Betriebliche Mindestpause bei mehr als 6 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblichePauseAb6hMinuten),
      fundstelle: betrieblicheFundstelle(pr.betrieblichePauseAb6hMinuten),
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Pause ab 6 h in Minuten", mindestens: betrPause6h },
    });
  }

  const betrPause9h = pr.betrieblichePauseAb9hMinuten?.wert;
  if (typeof betrPause9h === "number" && Number.isFinite(betrPause9h) && betrPause9h > arbzgPause9h) {
    regeln.push({
      id: `${idPraefix}-BETRIEB-PAUSE-9H`,
      bezeichnung: "Betriebliche Mindestpause bei mehr als 9 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblichePauseAb9hMinuten),
      fundstelle: betrieblicheFundstelle(pr.betrieblichePauseAb9hMinuten),
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Pause ab 9 h in Minuten", mindestens: betrPause9h },
    });
  }

  if (typeof sk.maxNachtschichtenFolge?.wert === "number" && Number.isInteger(sk.maxNachtschichtenFolge.wert) && sk.maxNachtschichtenFolge.wert >= 1) {
    regeln.push({
      id: `${idPraefix}-NACHTFOLGE`,
      bezeichnung: "Höchstzahl aufeinanderfolgender Nachtschichten",
      typ: "musterregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(sk.maxNachtschichtenFolge),
      fundstelle: betrieblicheFundstelle(sk.maxNachtschichtenFolge),
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { art: "hoechstensFolge", klassen: ["N"], max: sk.maxNachtschichtenFolge.wert, danachFrei: 0, frei: "frei" },
    });
  }

  if (rw.familie === "bdsw" && rw.qualifikationS34a?.pruefungAktivieren?.wert === true) {
    regeln.push({
      id: `${idPraefix}-S34A-NACHWEIS`,
      bezeichnung: "Nachweis für bewachungspflichtige Einsätze nach § 34a GewO",
      typ: "besetzungsregel",
      ebene: "bund",
      quelle: "GewO",
      fundstelle: "§ 34a",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "s34a_nachweis", min: 1 }] },
    });
  }

  return regeln;
}

/**
 * Bewertet die ehrliche Wirksamkeit eines Branchenregelwerks unter Berücksichtigung
 * des Regelregister-Schalters (`REGELREGISTER_WIRKSAM_STANDARD = false`),
 * des Grundgerüst-Status und offener `wert: null`-Felder.
 * @param {any} regelwerk
 * @param {{ regelregisterWirksam?: boolean }} [opt]
 */
export function regelwerkWirkungStatus(regelwerk, { regelregisterWirksam = REGELREGISTER_WIRKSAM_STANDARD } = {}) {
  const wirksam = regelregisterWirksam === true;
  const grundgeruest = istRegelwerkGrundgeruest(regelwerk);
  const offene = offenePflegefelderZaehlen(regelwerk).anzahl;
  const val = validiereBranchenregelwerk(regelwerk);
  const darfProduktivAktivieren = wirksam && !grundgeruest && offene === 0 && val.ok && regelwerk?.pruefstatus === "geprueft";
  const tarifWirkung = darfProduktivAktivieren ? "hinweis" : "keine";
  const grund = !wirksam
    ? "Die Regelregister-Überlagerung ist derzeit nicht aktiv: Es gelten ausschließlich gesetzliche ArbZG-Unter- und Obergrenzen; alle Tarifwerte bleiben unwirksam."
    : grundgeruest || offene > 0
      ? `Das Regelwerk ist ein unvollständiges Grundgerüst (${offene} offene Pflegefelder) und bleibt nicht produktiv wirksam.`
      : !val.ok
        ? "Das Regelwerk enthält Validierungsfehler und bleibt nicht produktiv wirksam."
        : "Das Regelwerk ist vollständig gepflegt; tarifliche Regeln wirken rein hinweisgebend.";
  return {
    regelregisterWirksam: wirksam,
    grundgeruest,
    offeneFelder: offene,
    tarifWirkung,
    darfProduktivAktivieren,
    gesetzlicheWirkung: "hart_arbzg",
    grund,
  };
}

/**
 * Verdrahtet die § 113c SGB XI (PeBeM) Personalbemessung aus `server/lib/modul-pebem.mjs`
 * ohne erfundene Anhaltswerte/Zielquoten und immer mit `sperrt: false`.
 * @param {any} regelwerk
 * @param {{
 *   einheit?: any,
 *   pebemFassung?: any,
 *   qualifikationen?: any[],
 *   pflegeNiveaus?: any[],
 *   mandant?: any,
 *   heute?: string,
 *   stichtag?: string,
 * }} [kontext]
 */
export function pruefePflegePersonalquoteS113c(regelwerk, kontext = {}) {
  const k = istObjekt(kontext) ? kontext : {};
  const rw = istObjekt(regelwerk) ? regelwerk : {};
  const pb = istObjekt(rw.pflegePersonalbemessungS113c) ? rw.pflegePersonalbemessungS113c : null;
  const branchen = Array.isArray(rw.branchen) ? rw.branchen : [];
  const istAmbulantPaket = branchen.includes("ambulante_pflege") || pb?.versorgungsform === "ambulant" || pb?.anwendbar === false;
  const istPflegeKontext = rw.familie === "avr-diakonie" || pb !== null || branchen.some((b) => PEBEM_PFLEGE_BRANCHEN.has(b));

  const einheitBasis = istObjekt(k.einheit) ? { ...k.einheit } : {};
  if ((einheitBasis.versorgungsform === undefined || einheitBasis.versorgungsform === null) && istAmbulantPaket) {
    einheitBasis.versorgungsform = "ambulant";
  }

  const fassung = istObjekt(k.pebemFassung)
    ? k.pebemFassung
    : pb
      ? {
        version: pb.pebemVersion || PEBEM_STANDARD_VERSIONEN[0].version,
        gueltigVon: pb.gueltigVon ?? null,
        gueltigBis: pb.gueltigBis ?? null,
        bundesland: rw.geltung?.bundesland ?? null,
        quelle: pb.quelle || PEBEM_STANDARD_VERSIONEN[0].quelle,
        fundstelle: pb.fundstelle || PEBEM_STANDARD_VERSIONEN[0].fundstelle,
        quellenUrl: pb.quellenUrl ?? PEBEM_STANDARD_VERSIONEN[0].quellenUrl,
        stand: pb.stand ?? null,
        pruefstatus: pb.pruefstatus || "vorlaeufig",
        geprueftAm: pb.geprueftAm ?? null,
        mappingNiveaus: {},
        anhaltswerte: pb.anhaltswerte ?? null,
        fachkraftAnteilZiel: pb.fachkraftAnteilZiel ?? null,
      }
      : PEBEM_STANDARD_VERSIONEN[0];

  const mandant = istObjekt(k.mandant) ? k.mandant : {};
  const qualifikationen = Array.isArray(k.qualifikationen)
    ? k.qualifikationen
    : (Array.isArray(mandant.qualifikationen) ? mandant.qualifikationen : []);
  const pflegeNiveaus = Array.isArray(k.pflegeNiveaus)
    ? k.pflegeNiveaus
    : (Array.isArray(mandant.pflegeNiveaus) ? mandant.pflegeNiveaus : []);
  const heute = typeof k.heute === "string" ? k.heute : (typeof k.stichtag === "string" ? k.stichtag : undefined);

  const bewertung = bewertePebemEinheit(einheitBasis, {
    fassung,
    qualifikationen,
    pflegeNiveaus,
    heute,
  });

  return {
    ...bewertung,
    istPflegeKontext,
    anwendbar: bewertung.zustand !== "nicht_anwendbar",
    sperrt: false,
  };
}

/**
 * Prüft einen Plan-Ausschnitt über `regelsatzPruefen()` aus `regelbaukasten-erweitert.mjs`
 * sowie optional die § 113c SGB XI Personalquote über `modul-pebem.mjs`.
 * Liefert Befunde kompatibel zu `regelbaukasten-erweitert.mjs` und `alsEinteilungsBefund`.
 * @param {any} regelwerk
 * @param {{
 *   ruhezeitStunden?: number,
 *   schichtStunden?: number,
 *   pausenMinuten?: number,
 *   tage?: Record<string, string>,
 *   von?: string,
 *   bis?: string,
 *   nachtKlassen?: string[],
 *   frei?: string,
 *   personen?: Array<{ id?: string, merkmale?: string[] }>,
 *   stichtag?: string,
 *   heute?: string,
 *   mandant?: any,
 *   pebem?: any,
 *   pflegeEinheit?: any,
 *   pebemFassung?: any,
 *   qualifikationen?: any[],
 *   pflegeNiveaus?: any[],
 *   regelregisterWirksam?: boolean,
 * }} [kontext]
 */
export function pruefePlanMitBranchenregelwerk(regelwerk, kontext = {}) {
  const validierung = validiereBranchenregelwerk(regelwerk);
  const k = istObjekt(kontext) ? kontext : {};
  const konflikte = erkenneRegelwerkKonflikte(regelwerk, k.mandant || null);
  const regeln = erzeugeBaukastenRegeln(regelwerk);
  const idPraefix = vollText(regelwerk?.id) ? regelwerk.id.toUpperCase() : "BRANCHE";

  const eingabeFehler = [];
  const leseZahl = (feldName, roh) => {
    if (roh === undefined || roh === null) return undefined;
    if (typeof roh !== "number" || !Number.isFinite(roh) || roh < 0) {
      eingabeFehler.push(`${feldName} muss eine nicht-negative endliche Zahl sein (erhalten: ${String(roh)}).`);
      return undefined;
    }
    return roh;
  };
  const ruhezeitStunden = leseZahl("ruhezeitStunden", k.ruhezeitStunden);
  const schichtStunden = leseZahl("schichtStunden", k.schichtStunden);
  const pausenMin = leseZahl("pausenMinuten", k.pausenMinuten);
  const datum = typeof k.stichtag === "string" ? k.stichtag : (typeof k.heute === "string" ? k.heute : undefined);
  const minPause6h = regeln.find((r) => r.id === `${idPraefix}-ARBZG-PAUSE-6H`)?.parameter?.mindestens ?? ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten;
  const minPause9h = regeln.find((r) => r.id === `${idPraefix}-ARBZG-PAUSE-9H`)?.parameter?.mindestens ?? ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten;
  const betrPause6h = regeln.find((r) => r.id === `${idPraefix}-BETRIEB-PAUSE-6H`)?.parameter?.mindestens ?? minPause6h;
  const betrPause9h = regeln.find((r) => r.id === `${idPraefix}-BETRIEB-PAUSE-9H`)?.parameter?.mindestens ?? minPause9h;

  const regelKontexte = {
    [`${idPraefix}-ARBZG-RUHEZEIT`]: { wert: ruhezeitStunden, datum },
    [`${idPraefix}-ARBZG-SCHICHTDAUER`]: { wert: schichtStunden, datum },
    [`${idPraefix}-ARBZG-PAUSE-6H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 6 ? pausenMin : (schichtStunden !== undefined ? minPause6h : undefined),
      datum,
    },
    [`${idPraefix}-ARBZG-PAUSE-9H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 9 ? pausenMin : (schichtStunden !== undefined ? minPause9h : undefined),
      datum,
    },
    [`${idPraefix}-BETRIEB-RUHEZEIT`]: { wert: ruhezeitStunden, datum },
    [`${idPraefix}-BETRIEB-SCHICHTDAUER`]: { wert: schichtStunden, datum },
    [`${idPraefix}-BETRIEB-PAUSE-6H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 6 ? pausenMin : (schichtStunden !== undefined ? betrPause6h : undefined),
      datum,
    },
    [`${idPraefix}-BETRIEB-PAUSE-9H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 9 ? pausenMin : (schichtStunden !== undefined ? betrPause9h : undefined),
      datum,
    },
    [`${idPraefix}-NACHTFOLGE`]: {
      tage: k.tage,
      von: k.von,
      bis: k.bis,
      stichtag: datum,
    },
    [`${idPraefix}-S34A-NACHWEIS`]: {
      personen: k.personen,
      datum,
    },
  };

  /* Bei gesetzten nachtKlassen/frei die Musterregel exakt auf den Kontext zuschneiden. */
  const angepassteRegeln = regeln.map((r) => {
    if (r.id === `${idPraefix}-NACHTFOLGE` && (Array.isArray(k.nachtKlassen) || typeof k.frei === "string")) {
      return {
        ...r,
        parameter: {
          ...r.parameter,
          ...(Array.isArray(k.nachtKlassen) && k.nachtKlassen.length ? { klassen: k.nachtKlassen } : {}),
          ...(typeof k.frei === "string" && k.frei ? { frei: k.frei } : {}),
        },
      };
    }
    return r;
  });

  const arbzgRegelIds = new Set([
    `${idPraefix}-ARBZG-RUHEZEIT`,
    `${idPraefix}-ARBZG-SCHICHTDAUER`,
    `${idPraefix}-ARBZG-PAUSE-6H`,
    `${idPraefix}-ARBZG-PAUSE-9H`,
  ]);

  const lauf = regelsatzPruefen(angepassteRegeln, regelKontexte);
  const befunde = lauf.befunde.map((b) => {
    const istOffen = lauf.offene.includes(b.regelId);
    const istArbzg = !istOffen && Boolean(b.regelId && arbzgRegelIds.has(b.regelId) && b.stufe === "recht");
    return {
      ...b,
      regel: "branche",
      art: istArbzg ? "arbzg" : "branche",
      sperrt: istArbzg,
      offen: istOffen,
    };
  });

  for (const ef of eingabeFehler) {
    befunde.push({
      regelId: `${idPraefix}-EINGABE`,
      bezeichnung: "Ungültige Prüfeingabe",
      stufe: "achtung",
      text: ef,
      regel: "branche",
      art: "eingabe",
      sperrt: false,
      offen: false,
    });
  }

  const pflegeEinheit = istObjekt(k.pebem) ? k.pebem : (istObjekt(k.pflegeEinheit) ? k.pflegeEinheit : null);
  const pebemPruefung = pflegeEinheit
    ? pruefePflegePersonalquoteS113c(regelwerk, {
      einheit: pflegeEinheit,
      pebemFassung: k.pebemFassung,
      qualifikationen: k.qualifikationen,
      pflegeNiveaus: k.pflegeNiveaus,
      mandant: k.mandant,
      heute: k.heute,
      stichtag: k.stichtag,
    })
    : null;

  if (pebemPruefung) {
    if (!pebemPruefung.ok) {
      befunde.push({
        regelId: `${idPraefix}-PEBEM-113C`,
        bezeichnung: "Pflege-Personalbemessung (§ 113c SGB XI)",
        stufe: "achtung",
        text: pebemPruefung.fehler.join(" ") || "Ungültige Angaben für § 113c SGB XI.",
        regel: "branche",
        art: "pebem_113c",
        sperrt: false,
        offen: false,
      });
    } else if (pebemPruefung.zustand === "nicht_anwendbar") {
      befunde.push({
        regelId: `${idPraefix}-PEBEM-113C`,
        bezeichnung: "Pflege-Personalbemessung (§ 113c SGB XI)",
        stufe: "hinweis",
        text: ("grund" in pebemPruefung && pebemPruefung.grund) || "§ 113c SGB XI ist für diese Versorgungsform nicht anwendbar (Landesrahmenvertrag prüfen).",
        regel: "branche",
        art: "pebem_113c",
        sperrt: false,
        offen: false,
      });
    } else if (pebemPruefung.kennzahlen?.zielErreicht === false) {
      befunde.push({
        regelId: `${idPraefix}-PEBEM-113C`,
        bezeichnung: "Pflege-Personalbemessung (§ 113c SGB XI)",
        stufe: "achtung",
        text: "Fachkraft-Istanteil liegt unter dem hinterlegten Zielanteil (nur Hinweis, keine Sperre).",
        regel: "branche",
        art: "pebem_113c",
        sperrt: false,
        offen: false,
      });
    }
  }

  const wirkung = regelwerkWirkungStatus(regelwerk, { regelregisterWirksam: k.regelregisterWirksam });
  const pebemFehler = pebemPruefung !== null && !pebemPruefung.ok;
  const hatFehler = !validierung.ok || eingabeFehler.length > 0 || pebemFehler;

  return {
    ok: !hatFehler && lauf.status !== "verletzt",
    regelwerkId: regelwerk?.id || null,
    familie: regelwerk?.familie || null,
    status: !validierung.ok || eingabeFehler.length > 0 ? "verletzt" : lauf.status,
    sperrt: befunde.some((b) => b.sperrt === true),
    ergebnisse: lauf.ergebnisse,
    befunde,
    verletzte: lauf.verletzte,
    offene: lauf.offene,
    validierung,
    konflikte,
    offenePflegefelder: validierung.offenePflegefelder,
    pebemPruefung,
    wirkung,
  };
}

/** SHA-256-Prüfsumme über den kanonischen Inhalt eines Branchenregelwerks. */
export function berechneRegelwerkPruefsumme(regelwerk) {
  return sha256Hex(kanonisch(regelwerk));
}

/**
 * Exportiert ein validiertes Branchenregelwerk als deterministisches JSON-Paket
 * mit Schema-Version und SHA-256-Prüfsumme (ohne Code-Ausführung).
 * @param {any} regelwerk
 * @param {{ exportiertAm?: string | null }} [opt]
 * @returns {{ ok: true, json: string, pruefsumme: string, paket: object } | { ok: false, code: string, fehler: string[] }}
 */
export function exportiereBranchenregelwerk(regelwerk, { exportiertAm = null } = {}) {
  if (exportiertAm !== null && exportiertAm !== undefined && (typeof exportiertAm !== "string" || exportiertAm.length > 40 || !ISO_ZEIT_RE.test(exportiertAm))) {
    return { ok: false, code: "ZEITSTEMPEL_UNGUELTIG", fehler: ["exportiertAm muss ein gültiger ISO-Zeitstempel oder null sein."] };
  }
  const val = validiereBranchenregelwerk(regelwerk);
  if (!val.ok) {
    return { ok: false, code: val.arbzgVerstoesse.length ? "ARBZG_VERLETZUNG" : "SCHEMA_UNGUELTIG", fehler: val.fehler };
  }
  const kopie = tiefKlonen(regelwerk);
  const pruefsumme = berechneRegelwerkPruefsumme(kopie);
  const paket = {
    schema: BRANCHENREGELWERK_SCHEMA,
    schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
    exportiertAm: typeof exportiertAm === "string" ? exportiertAm : null,
    pruefsumme,
    regelwerk: kopie,
  };
  const json = JSON.stringify(paket, null, 2);
  if (utf8Bytes(json) > MAX_IMPORT_BYTES) {
    return { ok: false, code: "EXPORT_ZU_GROSS", fehler: [`Export überschreitet die Grenze von ${MAX_IMPORT_BYTES} Bytes.`] };
  }
  return { ok: true, json, pruefsumme, paket };
}

/**
 * Fail-closed-Herabstufung für Import und HTTP-Speicherung:
 * Klont das Regelwerk tief, setzt alle nicht-gesetzlichen `pruefstatus`-Felder
 * sowie Wurzel-`pruefstatus` auf `"vorlaeufig"` und `grundgeruest` auf `true`.
 * Gesetzliche ArbZG-Felder (`quelle === "gesetzlich_arbzg"`) bleiben unverändert.
 * @param {any} regelwerk
 */
export function bereinigeBranchenregelwerkVorlaeufig(regelwerk) {
  const bereinigt = tiefKlonen(regelwerk);
  const feldStatusHerabstufen = (node) => {
    if (!istObjekt(node)) return;
    if ("wert" in node && "quelle" in node) {
      if (node.quelle !== QUELLE_GESETZ && "pruefstatus" in node) {
        node.pruefstatus = "vorlaeufig";
      }
      return;
    }
    if ("pruefstatus" in node && node.quelle !== QUELLE_GESETZ) {
      node.pruefstatus = "vorlaeufig";
    }
    for (const v of Object.values(node)) {
      if (Array.isArray(v)) for (const e of v) feldStatusHerabstufen(e);
      else if (istObjekt(v)) feldStatusHerabstufen(v);
    }
  };
  feldStatusHerabstufen(bereinigt);
  bereinigt.pruefstatus = "vorlaeufig";
  bereinigt.grundgeruest = true;
  return bereinigt;
}

/**
 * Importiert ein JSON-Exportpaket streng fail-closed:
 * Größenlimit, Tiefen-/Knotenlimit, Verbot gefährlicher Schlüssel (`__proto__`,
 * `constructor`, `prototype`), Schema-Version, exakte SHA-256-Prüfsumme,
 * vollständige Validierung inkl. ArbZG-Härte und erzwungenes `pruefstatus: "vorlaeufig"`.
 * @param {string|object} eingabe
 * @param {{ maxBytes?: number }} [opt]
 */
export function importiereBranchenregelwerk(eingabe, { maxBytes = MAX_IMPORT_BYTES } = {}) {
  const limitBytes = typeof maxBytes === "number" && Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : MAX_IMPORT_BYTES;
  let roh;
  if (typeof eingabe === "string") {
    if (utf8Bytes(eingabe) > limitBytes) {
      return { ok: false, code: "IMPORT_ZU_GROSS", fehler: [`Import überschreitet das Größenlimit von ${limitBytes} Bytes.`] };
    }
    try {
      roh = JSON.parse(eingabe);
    } catch {
      return { ok: false, code: "UNGUELTIGES_JSON", fehler: ["Der Importtext ist kein gültiges JSON."] };
    }
  } else if (istObjekt(eingabe)) {
    let serialisiert;
    try {
      serialisiert = JSON.stringify(eingabe);
    } catch {
      return { ok: false, code: "UNGUELTIGES_JSON", fehler: ["Das Importobjekt ist nicht serialisierbar."] };
    }
    if (utf8Bytes(serialisiert) > limitBytes) {
      return { ok: false, code: "IMPORT_ZU_GROSS", fehler: [`Import überschreitet das Größenlimit von ${limitBytes} Bytes.`] };
    }
    roh = eingabe;
  } else {
    return { ok: false, code: "UNGUELTIGES_JSON", fehler: ["Erwartet wird ein JSON-String oder -Objekt."] };
  }

  const struktur = strukturPruefen(roh);
  if (!struktur.ok) {
    return { ok: false, code: struktur.code, fehler: [struktur.fehler] };
  }

  if (!istObjekt(roh)) {
    return { ok: false, code: "SCHEMA_UNGUELTIG", fehler: ["Importpaket muss ein JSON-Objekt sein."] };
  }
  if (roh.schema !== BRANCHENREGELWERK_SCHEMA) {
    return { ok: false, code: "SCHEMA_UNGUELTIG", fehler: [`Unbekanntes Schema (erwartet: ${BRANCHENREGELWERK_SCHEMA}).`] };
  }
  if (roh.schemaVersion !== BRANCHENREGELWERK_SCHEMA_VERSION) {
    return { ok: false, code: "SCHEMA_VERSION_UNGUELTIG", fehler: [`Nicht unterstützte Schema-Version (erwartet: ${BRANCHENREGELWERK_SCHEMA_VERSION}).`] };
  }
  if (typeof roh.pruefsumme !== "string" || !HEX64_RE.test(roh.pruefsumme)) {
    return { ok: false, code: "PRUEFSUMME_UNGUELTIG", fehler: ["Prüfsumme fehlt oder hat ein ungültiges Format (64 Hex-Zeichen erwartet)."] };
  }
  if (!istObjekt(roh.regelwerk)) {
    return { ok: false, code: "SCHEMA_UNGUELTIG", fehler: ["Im Importpaket fehlt das Feld regelwerk."] };
  }

  const erwarteteSumme = berechneRegelwerkPruefsumme(roh.regelwerk);
  if (roh.pruefsumme !== erwarteteSumme) {
    return { ok: false, code: "PRUEFSUMME_UNGUELTIG", fehler: ["Prüfsumme stimmt nicht mit dem Inhalt überein (Datei verändert oder beschädigt)."] };
  }

  const val = validiereBranchenregelwerk(roh.regelwerk);
  if (!val.ok) {
    return {
      ok: false,
      code: val.arbzgVerstoesse.length > 0 ? "ARBZG_VERLETZUNG" : "SCHEMA_UNGUELTIG",
      fehler: val.fehler,
      arbzgVerstoesse: val.arbzgVerstoesse,
      warnungen: val.warnungen,
    };
  }

  /* Fail-closed: Ein Import darf niemals selbst einen freigegebenen Prüfstatus einschleusen
     (weder auf Wurzel- noch auf verschachtelter Betriebsfeld-Ebene). */
  const bereinigt = bereinigeBranchenregelwerkVorlaeufig(roh.regelwerk);
  const pruefsumme = berechneRegelwerkPruefsumme(bereinigt);
  return {
    ok: true,
    regelwerk: bereinigt,
    pruefsumme,
    validierung: validiereBranchenregelwerk(bereinigt),
  };
}

/** Kompakte, personenfreie Zusammenfassung eines Branchenregelwerks. */
export function regelwerkZusammenfassung(regelwerk, opt = {}) {
  const offene = offenePflegefelderZaehlen(regelwerk);
  const grundgeruest = istRegelwerkGrundgeruest(regelwerk);
  const wirkung = regelwerkWirkungStatus(regelwerk, opt);
  const rawStatus = regelwerk?.pruefstatus;
  const pruefstatus = ERLAUBTE_PRUEFSTATUS.has(rawStatus) && !grundgeruest ? rawStatus : "vorlaeufig";
  return {
    id: regelwerk?.id || null,
    familie: regelwerk?.familie || null,
    name: regelwerk?.name || null,
    pruefstatus,
    grundgeruest,
    regelregisterWirksam: wirkung.regelregisterWirksam,
    tarifWirkung: wirkung.tarifWirkung,
    darfProduktivAktivieren: wirkung.darfProduktivAktivieren,
    bundesland: regelwerk?.geltung?.bundesland || null,
    regionalverband: regelwerk?.geltung?.regionalverband || null,
    offenePflegefelderAnzahl: offene.anzahl,
    pruefsumme: istObjekt(regelwerk) ? berechneRegelwerkPruefsumme(regelwerk) : null,
  };
}
