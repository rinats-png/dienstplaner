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

export const BRANCHENREGELWERK_SCHEMA = "centric.branchenregelwerk";
export const BRANCHENREGELWERK_SCHEMA_VERSION = 1;
export const QUELLE_BETRIEBLICH = "betrieblich_zu_pflegen";
export const QUELLE_GESETZ = "gesetzlich_arbzg";
export const MAX_IMPORT_BYTES = 128 * 1024;
export const MAX_IMPORT_TIEFE = 12;
export const MAX_IMPORT_KNOTEN = 2000;
export const MAX_REGELWERKE_JE_MANDANT = 20;
export const BRANCHENREGELWERKE_PRAEFIX = "branchenregelwerke:";

export const FAMILIEN = Object.freeze(["bdsw", "avr-diakonie"]);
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

const ARBZG_URL = (n) => `https://www.gesetze-im-internet.de/arbzg/__${n}.html`;
const HTTPS_URL_RE = /^https:\/\/[^\s]+$/;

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

function pruefeFeldMetadaten(feld, pfad, fehler, { maxZahl = 10000, minZahl = 0 } = {}) {
  if (!istObjekt(feld)) {
    fehler.push(`${pfad}: Feld muss ein Objekt sein.`);
    return;
  }
  if (!vollText(feld.quelle)) fehler.push(`${pfad}.quelle fehlt.`);
  if (!vollText(feld.hinweis)) fehler.push(`${pfad}.hinweis fehlt (Ehrlichkeits- und Herkunftshinweis erforderlich).`);
  if (feld.quellenUrl !== null && feld.quellenUrl !== undefined && (typeof feld.quellenUrl !== "string" || !HTTPS_URL_RE.test(feld.quellenUrl))) {
    fehler.push(`${pfad}.quellenUrl muss eine https://-URL oder null sein.`);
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
    if (feld.quelle !== QUELLE_BETRIEBLICH && feld.quelle !== QUELLE_GESETZ) {
      fehler.push(`${pfad}: Ein offener Wert (null) muss quelle „${QUELLE_BETRIEBLICH}“ tragen.`);
    }
    if (feld.aktiv === true) {
      fehler.push(`${pfad}: Darf mit wert: null nicht aktiviert sein.`);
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
  }

  if (Array.isArray(regelwerk.regionalStruktur)) {
    for (let i = 0; i < regelwerk.regionalStruktur.length; i++) {
      const r = regelwerk.regionalStruktur[i];
      if (!istObjekt(r) || !BUNDESLAND_CODES.has(r.code)) {
        fehler.push(`regionalStruktur[${i}]: ungültiges Bundesland-Kürzel.`);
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
    }
  }

  /* Schichtkorridore + harte ArbZG § 3 Grenzen */
  const sk = regelwerk.schichtKorridore;
  if (!istObjekt(sk)) {
    fehler.push("schichtKorridore muss ein Objekt sein.");
  } else {
    pruefeFeldMetadaten(sk.gesetzlichMaxTagOhneAusgleichStunden, "schichtKorridore.gesetzlichMaxTagOhneAusgleichStunden", fehler, { minZahl: 0, maxZahl: 24 });
    pruefeFeldMetadaten(sk.gesetzlichMaxTagMitAusgleichStunden, "schichtKorridore.gesetzlichMaxTagMitAusgleichStunden", fehler, { minZahl: 0, maxZahl: 24 });
    pruefeFeldMetadaten(sk.gesetzlichAusgleichWochenMax, "schichtKorridore.gesetzlichAusgleichWochenMax", fehler, { minZahl: 1, maxZahl: 104 });
    pruefeFeldMetadaten(sk.betrieblichMaxSchichtStunden, "schichtKorridore.betrieblichMaxSchichtStunden", fehler, { minZahl: 0.25, maxZahl: 24 });
    pruefeFeldMetadaten(sk.minSchichtStunden, "schichtKorridore.minSchichtStunden", fehler, { minZahl: 0.25, maxZahl: 24 });
    pruefeFeldMetadaten(sk.maxNachtschichtenFolge, "schichtKorridore.maxNachtschichtenFolge", fehler, { minZahl: 1, maxZahl: 31 });
    pruefeFeldMetadaten(sk.nachtfensterVon, "schichtKorridore.nachtfensterVon", fehler);
    pruefeFeldMetadaten(sk.nachtfensterBis, "schichtKorridore.nachtfensterBis", fehler);
    pruefeFeldMetadaten(sk.wochenstunden, "schichtKorridore.wochenstunden", fehler, { minZahl: 1, maxZahl: 60 });

    if (sk.gesetzlichMaxTagOhneAusgleichStunden?.wert === null || (typeof sk.gesetzlichMaxTagOhneAusgleichStunden?.wert === "number" && sk.gesetzlichMaxTagOhneAusgleichStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden)) {
      arbzgVerstoesse.push(`Gesetzliche tägliche Arbeitszeit ohne Ausgleich darf ${ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden} h nicht überschreiten (§ 3 Satz 1 ArbZG).`);
    }
    if (sk.gesetzlichMaxTagMitAusgleichStunden?.wert === null || (typeof sk.gesetzlichMaxTagMitAusgleichStunden?.wert === "number" && sk.gesetzlichMaxTagMitAusgleichStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden)) {
      arbzgVerstoesse.push(`Gesetzliche Höchstarbeitszeit je Werktag darf ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h nicht überschreiten (§ 3 Satz 2 ArbZG).`);
    }
    if (sk.gesetzlichAusgleichWochenMax?.wert === null || (typeof sk.gesetzlichAusgleichWochenMax?.wert === "number" && sk.gesetzlichAusgleichWochenMax.wert > ARBZG_HARTE_GRENZEN.ausgleichWochenMax)) {
      arbzgVerstoesse.push(`Gesetzlicher Ausgleichszeitraum darf ${ARBZG_HARTE_GRENZEN.ausgleichWochenMax} Wochen nicht überschreiten (§ 3 Satz 2 ArbZG).`);
    }
    if (typeof sk.betrieblichMaxSchichtStunden?.wert === "number" && sk.betrieblichMaxSchichtStunden.wert > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
      arbzgVerstoesse.push(`Betriebliche Schichtobergrenze (${sk.betrieblichMaxSchichtStunden.wert} h) überschreitet ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h (§ 3 Satz 2 ArbZG).`);
    }
    if (sk.optOutMaxWochenstunden !== undefined) {
      pruefeFeldMetadaten(sk.optOutMaxWochenstunden, "schichtKorridore.optOutMaxWochenstunden", fehler, { minZahl: 1, maxZahl: 60 });
    }
  }

  /* Pausen & Ruhezeit + harte ArbZG §§ 4–5 Grenzen */
  const pr = regelwerk.pausenUndRuhezeit;
  if (!istObjekt(pr)) {
    fehler.push("pausenUndRuhezeit muss ein Objekt sein.");
  } else {
    pruefeFeldMetadaten(pr.pauseAb6hMinuten, "pausenUndRuhezeit.pauseAb6hMinuten", fehler, { minZahl: 0, maxZahl: 240 });
    pruefeFeldMetadaten(pr.pauseAb9hMinuten, "pausenUndRuhezeit.pauseAb9hMinuten", fehler, { minZahl: 0, maxZahl: 240 });
    pruefeFeldMetadaten(pr.ruhezeitMinStunden, "pausenUndRuhezeit.ruhezeitMinStunden", fehler, { minZahl: 0, maxZahl: 48 });
    pruefeFeldMetadaten(pr.betrieblichePauseAb6hMinuten, "pausenUndRuhezeit.betrieblichePauseAb6hMinuten", fehler, { minZahl: 0, maxZahl: 240 });
    pruefeFeldMetadaten(pr.betrieblichePauseAb9hMinuten, "pausenUndRuhezeit.betrieblichePauseAb9hMinuten", fehler, { minZahl: 0, maxZahl: 240 });
    pruefeFeldMetadaten(pr.betrieblicheRuhezeitStunden, "pausenUndRuhezeit.betrieblicheRuhezeitStunden", fehler, { minZahl: 0, maxZahl: 48 });

    if (pr.ruhezeitMinStunden?.wert === null || (typeof pr.ruhezeitMinStunden?.wert === "number" && pr.ruhezeitMinStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden)) {
      arbzgVerstoesse.push(`Gesetzliche Ruhezeit (${String(pr.ruhezeitMinStunden?.wert)} h) unterschreitet ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
    }
    if (typeof pr.betrieblicheRuhezeitStunden?.wert === "number" && pr.betrieblicheRuhezeitStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      arbzgVerstoesse.push(`Betriebliche Ruhezeit (${pr.betrieblicheRuhezeitStunden.wert} h) unterschreitet die gesetzliche Untergrenze von ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
    }
    if (pr.pauseAb6hMinuten?.wert === null || (typeof pr.pauseAb6hMinuten?.wert === "number" && pr.pauseAb6hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten)) {
      arbzgVerstoesse.push(`Gesetzliche Pause ab 6 h (${String(pr.pauseAb6hMinuten?.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (typeof pr.betrieblichePauseAb6hMinuten?.wert === "number" && pr.betrieblichePauseAb6hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten) {
      arbzgVerstoesse.push(`Betriebliche Pause ab 6 h (${pr.betrieblichePauseAb6hMinuten.wert} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (pr.pauseAb9hMinuten?.wert === null || (typeof pr.pauseAb9hMinuten?.wert === "number" && pr.pauseAb9hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten)) {
      arbzgVerstoesse.push(`Gesetzliche Pause ab 9 h (${String(pr.pauseAb9hMinuten?.wert)} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
    }
    if (typeof pr.betrieblichePauseAb9hMinuten?.wert === "number" && pr.betrieblichePauseAb9hMinuten.wert < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten) {
      arbzgVerstoesse.push(`Betriebliche Pause ab 9 h (${pr.betrieblichePauseAb9hMinuten.wert} min) unterschreitet ${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min (§ 4 Satz 1 ArbZG).`);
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
      pruefeFeldMetadaten(s.einsatzanteilVonProzent, `bereitschaftsdienstStufen.${s.stufe}.einsatzanteilVonProzent`, fehler, { minZahl: 0, maxZahl: 100 });
      pruefeFeldMetadaten(s.einsatzanteilBisProzent, `bereitschaftsdienstStufen.${s.stufe}.einsatzanteilBisProzent`, fehler, { minZahl: 0, maxZahl: 100 });
      pruefeFeldMetadaten(s.bewertungsFaktor, `bereitschaftsdienstStufen.${s.stufe}.bewertungsFaktor`, fehler, { minZahl: 0, maxZahl: 1 });
    }
  }

  /* Rufbereitschaft */
  if (regelwerk.rufbereitschaft !== null && regelwerk.rufbereitschaft !== undefined) {
    const rb = regelwerk.rufbereitschaft;
    if (!istObjekt(rb)) {
      fehler.push("rufbereitschaft muss ein Objekt oder null sein.");
    } else {
      pruefeFeldMetadaten(rb.pauschaleWerktagFaktor, "rufbereitschaft.pauschaleWerktagFaktor", fehler, { minZahl: 0, maxZahl: 5 });
      pruefeFeldMetadaten(rb.pauschaleWochenendeFaktor, "rufbereitschaft.pauschaleWochenendeFaktor", fehler, { minZahl: 0, maxZahl: 5 });
      pruefeFeldMetadaten(rb.inanspruchnahmeMindestMinuten, "rufbereitschaft.inanspruchnahmeMindestMinuten", fehler, { minZahl: 0, maxZahl: 480 });
      pruefeFeldMetadaten(rb.wegezeitAnrechnung, "rufbereitschaft.wegezeitAnrechnung", fehler);
      pruefeFeldMetadaten(rb.ruhezeitNachEinsatzStunden, "rufbereitschaft.ruhezeitNachEinsatzStunden", fehler, { minZahl: 0, maxZahl: 48 });
      if (typeof rb.ruhezeitNachEinsatzStunden?.wert === "number" && rb.ruhezeitNachEinsatzStunden.wert < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
        arbzgVerstoesse.push(`Ruhezeit nach Rufbereitschaftseinsatz (${rb.ruhezeitNachEinsatzStunden.wert} h) unterschreitet ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h (§ 5 Abs. 1 ArbZG).`);
      }
    }
  }

  /* Ausgleich & Ersatzruhetage */
  if (!istObjekt(regelwerk.ausgleich)) {
    fehler.push("ausgleich muss ein Objekt sein.");
  } else {
    for (const [k, f] of Object.entries(regelwerk.ausgleich)) {
      const maxZahl = istObjekt(f) && f.einheit === "faktor" ? 10 : 366;
      pruefeFeldMetadaten(f, `ausgleich.${k}`, fehler, { minZahl: 0, maxZahl });
    }
    const so = regelwerk.ausgleich.ersatzruhetagSonntagTage?.wert;
    if (so === null || (typeof so === "number" && so > ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage)) {
      arbzgVerstoesse.push(`Ersatzruhetag für Sonntagsarbeit darf ${ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage} Tage nicht überschreiten (§ 11 Abs. 3 ArbZG).`);
    }
    const ft = regelwerk.ausgleich.ersatzruhetagFeiertagWochen?.wert;
    if (ft === null || (typeof ft === "number" && ft > ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen)) {
      arbzgVerstoesse.push(`Ersatzruhetag für Feiertagsarbeit darf ${ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen} Wochen nicht überschreiten (§ 11 Abs. 3 ArbZG).`);
    }
    if (Object.prototype.hasOwnProperty.call(regelwerk.ausgleich, "mindestSonntageFreiImJahr")) {
      const soFrei = regelwerk.ausgleich.mindestSonntageFreiImJahr?.wert;
      if (soFrei === null || (typeof soFrei === "number" && soFrei < ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr)) {
        arbzgVerstoesse.push(`Mindestzahl beschäftigungsfreier Sonntage im Jahr darf ${ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr} nicht unterschreiten (§ 11 Abs. 1 ArbZG).`);
      }
    }
  }

  /* Konflikte ebenfalls als Warnungen/Fehler berücksichtigen */
  const konflikte = erkenneRegelwerkKonflikte(regelwerk);
  for (const k of konflikte) {
    if (k.schwere === "fehler") fehler.push(k.text);
    else warnungen.push(k.text);
  }

  const offenePflegefelder = offenePflegefelderZaehlen(regelwerk);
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
  if (typeof nVon === "string" && typeof nBis === "string" && nVon === nBis) {
    konflikte.push({
      code: "NACHTFENSTER_LEER",
      schwere: "fehler",
      pfad: "schichtKorridore.nachtfensterVon",
      text: `Nachtfenster-Beginn und -Ende sind identisch (${nVon}).`,
    });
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

/**
 * Erzeugt Regelobjekte kompatibel zu `server/lib/regelbaukasten-erweitert.mjs`.
 * Gesetzliche ArbZG-Grenzen sind immer aktiv (`verified`, `recht`); betriebliche
 * Zusatzwerte sind vorläufig (`provisional`, höchstens `hinweis`).
 * @param {any} regelwerk
 */
export function erzeugeBaukastenRegeln(regelwerk) {
  const rw = istObjekt(regelwerk) ? regelwerk : {};
  const sk = istObjekt(rw.schichtKorridore) ? rw.schichtKorridore : {};
  const pr = istObjekt(rw.pausenUndRuhezeit) ? rw.pausenUndRuhezeit : {};
  const idPraefix = vollText(rw.id) ? rw.id.toUpperCase() : "BRANCHE";

  const minRuhe = Math.max(
    ARBZG_HARTE_GRENZEN.ruhezeitMinStunden,
    typeof pr.betrieblicheRuhezeitStunden?.wert === "number" ? pr.betrieblicheRuhezeitStunden.wert : 0,
  );
  const maxSchicht = Math.min(
    ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden,
    typeof sk.betrieblichMaxSchichtStunden?.wert === "number" ? sk.betrieblichMaxSchichtStunden.wert : ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden,
  );
  const minPause6h = Math.max(
    ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten,
    typeof pr.betrieblichePauseAb6hMinuten?.wert === "number" ? pr.betrieblichePauseAb6hMinuten.wert : 0,
  );
  const minPause9h = Math.max(
    ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten,
    typeof pr.betrieblichePauseAb9hMinuten?.wert === "number" ? pr.betrieblichePauseAb9hMinuten.wert : 0,
  );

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
      parameter: { groesse: "Ruhezeit in Stunden", mindestens: minRuhe },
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
      parameter: { groesse: "Schichtdauer in Stunden", hoechstens: maxSchicht },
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
      parameter: { groesse: "Pause ab 6 h in Minuten", mindestens: minPause6h },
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
      parameter: { groesse: "Pause ab 9 h in Minuten", mindestens: minPause9h },
    },
  ];

  if (typeof sk.maxNachtschichtenFolge?.wert === "number" && Number.isInteger(sk.maxNachtschichtenFolge.wert) && sk.maxNachtschichtenFolge.wert >= 1) {
    regeln.push({
      id: `${idPraefix}-NACHTFOLGE`,
      bezeichnung: "Höchstzahl aufeinanderfolgender Nachtschichten",
      typ: "musterregel",
      ebene: "betrieb",
      quelle: sk.maxNachtschichtenFolge.quelle || QUELLE_BETRIEBLICH,
      fundstelle: sk.maxNachtschichtenFolge.fundstelle || null,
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
 * Prüft einen Plan-Ausschnitt über `regelsatzPruefen()` aus `regelbaukasten-erweitert.mjs`.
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
 *   mandant?: any,
 * }} [kontext]
 */
export function pruefePlanMitBranchenregelwerk(regelwerk, kontext = {}) {
  const validierung = validiereBranchenregelwerk(regelwerk);
  const k = istObjekt(kontext) ? kontext : {};
  const konflikte = erkenneRegelwerkKonflikte(regelwerk, k.mandant || null);
  const regeln = erzeugeBaukastenRegeln(regelwerk);
  const idPraefix = vollText(regelwerk?.id) ? regelwerk.id.toUpperCase() : "BRANCHE";

  const schichtStunden = typeof k.schichtStunden === "number" && Number.isFinite(k.schichtStunden) ? k.schichtStunden : undefined;
  const pausenMin = typeof k.pausenMinuten === "number" && Number.isFinite(k.pausenMinuten) ? k.pausenMinuten : undefined;
  const datum = typeof k.stichtag === "string" ? k.stichtag : undefined;

  const regelKontexte = {
    [`${idPraefix}-ARBZG-RUHEZEIT`]: { wert: k.ruhezeitStunden, datum },
    [`${idPraefix}-ARBZG-SCHICHTDAUER`]: { wert: schichtStunden, datum },
    [`${idPraefix}-ARBZG-PAUSE-6H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 6 ? pausenMin : (schichtStunden !== undefined ? ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten : undefined),
      datum,
    },
    [`${idPraefix}-ARBZG-PAUSE-9H`]: {
      wert: schichtStunden !== undefined && schichtStunden > 9 ? pausenMin : (schichtStunden !== undefined ? ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten : undefined),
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

  const lauf = regelsatzPruefen(angepassteRegeln, regelKontexte);
  const befunde = lauf.befunde.map((b) => {
    const istArbzg = b.regelId && b.regelId.includes("-ARBZG-") && b.stufe === "recht";
    return {
      ...b,
      regel: "branche",
      art: istArbzg ? "arbzg" : "branche",
      sperrt: istArbzg === true,
      offen: lauf.offene.includes(b.regelId),
    };
  });

  return {
    ok: validierung.ok && lauf.status !== "verletzt",
    regelwerkId: regelwerk?.id || null,
    familie: regelwerk?.familie || null,
    status: validierung.arbzgVerstoesse.length > 0 ? "verletzt" : lauf.status,
    ergebnisse: lauf.ergebnisse,
    befunde,
    verletzte: lauf.verletzte,
    offene: lauf.offene,
    validierung,
    konflikte,
    offenePflegefelder: validierung.offenePflegefelder,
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
 * Importiert ein JSON-Exportpaket streng fail-closed:
 * Größenlimit, Tiefen-/Knotenlimit, Verbot gefährlicher Schlüssel (`__proto__`,
 * `constructor`, `prototype`), Schema-Version, exakte SHA-256-Prüfsumme,
 * vollständige Validierung inkl. ArbZG-Härte und erzwungenes `pruefstatus: "vorlaeufig"`.
 * @param {string|object} eingabe
 * @param {{ maxBytes?: number }} [opt]
 */
export function importiereBranchenregelwerk(eingabe, { maxBytes = MAX_IMPORT_BYTES } = {}) {
  let roh;
  if (typeof eingabe === "string") {
    if (utf8Bytes(eingabe) > maxBytes) {
      return { ok: false, code: "IMPORT_ZU_GROSS", fehler: [`Import überschreitet das Größenlimit von ${maxBytes} Bytes.`] };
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
    if (utf8Bytes(serialisiert) > maxBytes) {
      return { ok: false, code: "IMPORT_ZU_GROSS", fehler: [`Import überschreitet das Größenlimit von ${maxBytes} Bytes.`] };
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

  /* Fail-closed: Ein Import darf niemals selbst einen freigegebenen Prüfstatus einschleusen. */
  const bereinigt = tiefKlonen(roh.regelwerk);
  bereinigt.pruefstatus = "vorlaeufig";
  const pruefsumme = berechneRegelwerkPruefsumme(bereinigt);
  return {
    ok: true,
    regelwerk: bereinigt,
    pruefsumme,
    validierung: validiereBranchenregelwerk(bereinigt),
  };
}

/** Kompakte, personenfreie Zusammenfassung eines Branchenregelwerks. */
export function regelwerkZusammenfassung(regelwerk) {
  const offene = offenePflegefelderZaehlen(regelwerk);
  return {
    id: regelwerk?.id || null,
    familie: regelwerk?.familie || null,
    name: regelwerk?.name || null,
    pruefstatus: regelwerk?.pruefstatus || "vorlaeufig",
    bundesland: regelwerk?.geltung?.bundesland || null,
    regionalverband: regelwerk?.geltung?.regionalverband || null,
    offenePflegefelderAnzahl: offene.anzahl,
    pruefsumme: istObjekt(regelwerk) ? berechneRegelwerkPruefsumme(regelwerk) : null,
  };
}
