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
import { PEBEM_BUNDESLAENDER_LRV_STATUS, PEBEM_PFLEGEGRADE, PEBEM_STANDARD_VERSIONEN, bewertePebemEinheit, pruefePebemFassung } from "./modul-pebem.mjs";

export const BRANCHENREGELWERK_SCHEMA = "centric.branchenregelwerk";
export const BRANCHENREGELWERK_SCHEMA_VERSION = 1;
export const QUELLE_BETRIEBLICH = "betrieblich_zu_pflegen";
export const QUELLE_GESETZ = "gesetzlich_arbzg";
/**
 * Client-sicherer Fail-Closed-Standardwert für `REGELREGISTER_WIRKSAM` (ohne node:*-Importe).
 * Die maßgebliche Laufzeitauswertung erfolgt zentral über `regelregisterWirksam()` /
 * `regelregisterFreigabeStatus()` in `server/lib/regelregister.mjs` (inkl. Not-Aus).
 */
export const REGELREGISTER_WIRKSAM_STANDARD = false;
const REGELREGISTER_FREIGABE_SCHLUESSEL = "REGELREGISTER_WIRKSAM";
const BETREIBER_FREIGABEN_SNAPSHOT_GLOBAL = "__CENTRIC_BETREIBER_FREIGABEN__";
const BETREIBER_FREIGABEN_NOTAUS_ENV = "CENTRIC_BETREIBER_FREIGABEN_NOTAUS";

/**
 * Spiegelt den Laufzeitstatus von `REGELREGISTER_WIRKSAM` client- und serverfähig aus dem
 * kanonischen Betreiber-Freigaben-Snapshot (`globalThis.__CENTRIC_BETREIBER_FREIGABEN__`)
 * — ohne node:*-Importe und ohne parallele Env-Schalterlogik für die Aktivierung.
 * Not-Aus (Snapshot, defekte Hashkette oder `CENTRIC_BETREIBER_FREIGABEN_NOTAUS === "true"`)
 * erzwingt jederzeit fail-closed `wirksam: false`.
 * @returns {{ wirksam: boolean, notAus: boolean, quelle: "notaus" | "snapshot" | "default" }}
 */
export function regelregisterSpiegelStatus() {
  const envNotAus = typeof process !== "undefined"
    && Boolean(process && process.env && process.env[BETREIBER_FREIGABEN_NOTAUS_ENV] === "true");
  const rohSnap = typeof globalThis !== "undefined"
    ? globalThis[BETREIBER_FREIGABEN_SNAPSHOT_GLOBAL]
    : null;
  const snap = rohSnap && typeof rohSnap === "object" && !Array.isArray(rohSnap) ? rohSnap : null;
  const snapNotAus = Boolean(snap && (snap.notAus === true || snap.integritaetOk === false));
  if (envNotAus || snapNotAus) {
    return Object.freeze({ wirksam: false, notAus: true, quelle: "notaus" });
  }
  if (snap) {
    let vorhanden = false;
    let eintrag = null;
    if (snap.eintraege && typeof snap.eintraege === "object" && !Array.isArray(snap.eintraege)
      && Object.prototype.hasOwnProperty.call(snap.eintraege, REGELREGISTER_FREIGABE_SCHLUESSEL)) {
      vorhanden = true;
      eintrag = snap.eintraege[REGELREGISTER_FREIGABE_SCHLUESSEL];
    } else if (snap.schalter && typeof snap.schalter === "object" && !Array.isArray(snap.schalter)
      && Object.prototype.hasOwnProperty.call(snap.schalter, REGELREGISTER_FREIGABE_SCHLUESSEL)) {
      vorhanden = true;
      eintrag = snap.schalter[REGELREGISTER_FREIGABE_SCHLUESSEL];
    }
    if (vorhanden) {
      const rohWert = eintrag !== null && typeof eintrag === "object" && !Array.isArray(eintrag)
        && Object.prototype.hasOwnProperty.call(eintrag, "wert")
        ? eintrag.wert
        : eintrag;
      return Object.freeze({
        wirksam: rohWert === true,
        notAus: false,
        quelle: "snapshot",
      });
    }
  }
  return Object.freeze({
    wirksam: REGELREGISTER_WIRKSAM_STANDARD,
    notAus: false,
    quelle: "default",
  });
}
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
    hinweis: "BDSW-Grundgerüst mit 16 Bundesländern und § 34a GewO-Verknüpfung; alle Tarifwerte bleiben offen (betrieblich zu pflegen).",
  },
  werk_objektschutz: {
    id: "werk_objektschutz",
    label: "Werk- und Objektschutz",
    vorlageId: "bdsw-wach-sicherheit",
    familie: "bdsw",
    hinweis: "BDSW-Grundgerüst für Werk- und Objektschutz inkl. § 34a GewO; alle Tarifwerte bleiben offen (betrieblich zu pflegen).",
  },
  pflege: {
    id: "pflege",
    label: "Pflege",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst mit Anlagen, Bereitschaftsdienststufen I–III und Rufbereitschaft; alle Tarifwerte bleiben offen (noch zu pflegen).",
  },
  klinik: {
    id: "klinik",
    label: "Klinik",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst für Kliniken inkl. Bereitschaftsdienst- und Rufbereitschaftsschablonen; alle Tarifwerte bleiben offen (noch zu pflegen).",
  },
  ambulante_pflege: {
    id: "ambulante_pflege",
    label: "Ambulante Pflege",
    vorlageId: "avr-diakonie-rahmen",
    familie: "avr-diakonie",
    hinweis: "AVR-Diakonie-Grundgerüst für ambulante Pflegedienste; alle regionalen Tarifwerte bleiben offen (betrieblich zu pflegen).",
  },
  industrie: {
    id: "industrie",
    label: "Industrie, Technik und Anlagen",
    vorlageId: null,
    familie: "gesetzlich",
    hinweis: "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst; alle tariflichen und betrieblichen Werte bleiben offen (noch zu pflegen).",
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
    hinweis: "Kein Branchentarifvertrag eingebettet: gesetzliches ArbZG-Grundgerüst für Wechselschichtmodelle; alle Tarifwerte bleiben offen (noch zu pflegen).",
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
export const ERLAUBTE_PRUEFSTATUS = new Set(["vorlaeufig", "geprueft"]);
export const TARIF_PARAMETER_STATUS = Object.freeze({
  ZENTRAL_GEPRUEFT: "zentral_geprueft",
  BETRIEBLICH_BESTAETIGT: "betrieblich_bestaetigt",
  NICHT_ANWENDBAR: "nicht_anwendbar",
  NOCH_UNGEKLAERT: "noch_ungeklaert",
  ABGELAUFEN: "abgelaufen",
  BEWUSST_NICHT_VEREINBART: "bewusst_nicht_vereinbart",
});
export const TARIF_PARAMETER_STATUS_LABEL = Object.freeze({
  [TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT]: "Zentral geprüft",
  [TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT]: "Betrieblich bestätigt",
  [TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR]: "Nicht anwendbar",
  [TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT]: "Noch ungeklärt",
  [TARIF_PARAMETER_STATUS.ABGELAUFEN]: "Abgelaufen",
  [TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART]: "Bewusst nicht vereinbart",
});
export const REGELGRUPPEN = Object.freeze([
  "zuschlaege",
  "schichtKorridore",
  "pausenUndRuhezeit",
  "bereitschaftsdienstStufen",
  "rufbereitschaft",
  "ausgleich",
  "qualifikationS34a",
  "pflegePersonalbemessungS113c",
]);
export const AUSLAUF_HINWEIS_TAGE = 60;
const ERLAUBTE_PARAMETER_STATUS = new Set(Object.values(TARIF_PARAMETER_STATUS));
const REGELGRUPPEN_SET = new Set(REGELGRUPPEN);
const ERLAUBTE_BESTAETIGT_ROLLEN = new Set(["leitung", "planer", "betriebsrat", "system", "tarifredaktion"]);
const ERLAUBTE_MITBESTIMMUNG_STATUS = new Set(["nicht_erforderlich", "offen", "angehoert", "vereinbart", "dokumentiert"]);
const ERLAUBTE_MITBESTIMMUNG_KEYS = new Set(["status", "grundlage", "fundstelle", "datum", "hinweis", "gremium"]);
const ERLAUBTE_TARIFGRUNDLAGE_DOKU_KEYS = new Set(["gebunden", "art", "bezeichnung", "fundstelle", "gueltigVon", "gueltigBis", "tarifgebiet"]);
const ERLAUBTE_TARIFGRUNDLAGE_DOKU_ARTEN = new Set(["verbandstarif", "haustarif"]);
const ERLAUBTE_HISTORIE_KEYS = new Set(["zeitpunkt", "aktion", "feld", "gruppe", "alterStatus", "neuerStatus", "rolle", "begruendung", "grundlage", "regelVersion"]);
const MAX_BEGRUENDUNG_LAENGE = 500;
const MAX_GRUNDLAGE_LAENGE = 240;
const MAX_BESTAETIGT_DURCH_LAENGE = 80;
const MAX_REGEL_VERSION_LAENGE = 64;
const MAX_MANDANT_GELTUNG_LAENGE = 80;
const MAX_AENDERUNGSHISTORIE = 50;
const BESTAETIGT_DURCH_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const MANDANT_GELTUNG_RE = /^[A-Za-z0-9._:*,-]{1,80}$/;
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
const PERSONENMERKMAL_RE = /krank|gesund|fehlzeit|leistung|zuverl|verhalten|diagnos|schwanger|behinder|disziplin|arbeitsunf/i;
const PERSONENMERKMAL_CS_RE = /\bAU\b/;
const ZULAESSIGE_FACHBEGRIFFE_RE = /\b(?:krankenh(?:a|ä)us(?:er|ern)?|krankenpflege(?:kraft|kräfte|kraefte|einrichtung|einrichtungen|dienst|dienste|heim|heime|schule|schulen|r|rin|rinnen)?|(?:sicherheits|pflege|betreuungs|service|objekt|wach)?dienstleistung(?:en)?|pflegeleistung(?:en)?)\b/gi;
export const enthaeltPersonenmerkmal = (text) => {
  if (typeof text !== "string") return false;
  const bereinigt = text.replace(ZULAESSIGE_FACHBEGRIFFE_RE, " ");
  return PERSONENMERKMAL_RE.test(bereinigt) || PERSONENMERKMAL_CS_RE.test(bereinigt);
};
const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const UHRZEIT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const ERLAUBTE_FELD_STATUS = new Set(["vorlaeufig", "geprueft", "abgelaufen", "zurueckgezogen"]);

const ARBZG_URL = (n) => `https://www.gesetze-im-internet.de/arbzg/__${n}.html`;
const PEBEM_PFLEGE_BRANCHEN = new Set(["pflege", "klinik", "ambulante_pflege"]);
const ERLAUBTE_PEBEM_VERSORGUNG = new Set(["vollstationaer", "ambulant"]);
const ERLAUBTE_ROLLEN_BR = new Set(["leitung", "planer", "betriebsrat"]);
const ERLAUBTE_REGELWERK_KEYS = new Set([
  "schema", "schemaVersion", "id", "familie", "name", "branchen", "tarifvorlageRef",
  "pruefstatus", "grundgeruest", "version", "vorgaengerId", "vorgaengerVersion",
  "gueltigAb", "gueltigVon", "gueltigBis", "geltung", "regionalStruktur",
  "anlagenStruktur", "zuschlaege", "schichtKorridore", "pausenUndRuhezeit",
  "bereitschaftsdienstStufen", "rufbereitschaft", "ausgleich", "qualifikationS34a",
  "pflegePersonalbemessungS113c", "hinweise", "offeneFreigaben",
  "betrieblichAktiviert", "aktivierteGruppen", "mitbestimmungsgrundlage",
  "anwendbarkeitBestaetigt", "tarifGrundlageDoku", "aenderungsHistorie",
]);
const ERLAUBTE_GELTUNG_KEYS = new Set([
  "bundesland", "tarifgebiet", "sparte", "manteltarifvertrag",
  "entgelttarifvertrag", "regionalverband", "traeger", "anlage",
]);
const ERLAUBTE_REGION_KEYS = new Set(["code", "name", "tarifgebiet", "quelle", "hinweis"]);
const ERLAUBTE_ANLAGE_KEYS = new Set(["schluessel", "bezeichnung", "anlagenBezug", "quelle", "hinweis"]);
const ERLAUBTE_FELD_KEYS = new Set([
  "wert", "einheit", "quelle", "hinweis", "fundstelle", "quellenUrl",
  "hart", "abschwaechbar", "gueltigAb", "gueltigBis", "pruefstatus",
  "bezeichnung", "aktiv", "zeitraumVon", "zeitraumBis", "kumulativMitNacht",
  "parameterStatus", "begruendung", "grundlage", "bestaetigtDurch",
  "bestaetigtRolle", "bestaetigtAm", "regelVersion", "mandantGeltung",
  "aenderungsHistorie",
]);
const ERLAUBTE_ZUSCHLAG_KEYS = new Set([
  "nacht", "sonntag", "feiertag", "heiligabend_silvester", "samstag",
  "mehrarbeit", "grundlohn_referenz", "feiertag_werktag", "feiertag_sonntag",
  "bereitschaftsdienst_nacht", "ueberstunden", "referenz_entgelt",
]);
const ERLAUBTE_SCHICHT_KEYS = new Set([
  "gesetzlichMaxTagOhneAusgleichStunden", "gesetzlichMaxTagMitAusgleichStunden",
  "gesetzlichAusgleichWochenMax", "betrieblichMaxSchichtStunden",
  "minSchichtStunden", "maxNachtschichtenFolge", "nachtfensterVon",
  "nachtfensterBis", "wochenstunden", "optOutMaxWochenstunden",
]);
const ERLAUBTE_PAUSEN_KEYS = new Set([
  "pauseAb6hMinuten", "pauseAb9hMinuten", "ruhezeitMinStunden",
  "betrieblichePauseAb6hMinuten", "betrieblichePauseAb9hMinuten",
  "betrieblicheRuhezeitStunden",
]);
const ERLAUBTE_BEREITSCHAFT_KEYS = new Set([
  "stufe", "bezeichnung", "einsatzanteilVonProzent", "einsatzanteilBisProzent",
  "bewertungsFaktor", "hinweis",
]);
const ERLAUBTE_RUFBEREITSCHAFT_KEYS = new Set([
  "pauschaleWerktagFaktor", "pauschaleWochenendeFaktor",
  "inanspruchnahmeMindestMinuten", "wegezeitAnrechnung", "ruhezeitNachEinsatzStunden",
]);
const ERLAUBTE_AUSGLEICH_KEYS = new Set([
  "ersatzruhetagSonntagTage", "ersatzruhetagFeiertagWochen", "mindestSonntageFreiImJahr",
  "feiertagsausgleichTage", "wochenendausgleichMindestFreiImMonat",
  "freizeitausgleichVorVerguetung", "ueberstundenFaktor", "urlaubstageBasis",
  "zusatzurlaubWechselschichtTage",
]);
const ERLAUBTE_S34A_SCHLUESSEL = new Set([
  "pruefungAktivieren", "arten", "sachkundeTaetigkeiten", "marken", "zusatzQualifikationen",
]);
const ERLAUBTE_S34A_ARTEN_SCHLUESSEL = new Set(Object.keys(S34A_ARTEN));
const ERLAUBTE_PEBEM_KEYS = new Set([
  "pebemVersion", "versorgungsform", "anwendbar", "anhaltswerte",
  "fachkraftAnteilZiel", "quelle", "quellenUrl", "fundstelle", "stand",
  "gueltigVon", "gueltigBis", "geprueftAm", "pruefstatus", "sperrt", "hinweis",
]);
const ERLAUBTE_PEBEM_ANHALTSWERTE_SCHLUESSEL = new Set(PEBEM_PFLEGEGRADE);
const S34A_MARKEN_SET = new Set(S34A_MARKEN);

function pruefeErlaubteSchluessel(obj, erlaubtSet, pfad, fehler) {
  if (!istObjekt(obj)) return;
  for (const k of Object.keys(obj)) {
    if (!erlaubtSet.has(k)) {
      fehler.push(`${pfad}: Unbekannter Schlüssel „${k}“ ist nicht erlaubt.`);
    }
  }
}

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

const BUNDESLAND_CODES = /** @type {Set<string>} */ (new Set(BUNDESLAENDER.map((b) => b.code)));

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const vollText = (x) => typeof x === "string" && x.trim().length > 0;
const tagGueltig = (t) => {
  if (typeof t !== "string" || !TAG_RE.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t;
};
const isoZeitGueltig = (ts) => (
  typeof ts === "string"
  && ts.length <= 40
  && ISO_ZEIT_RE.test(ts)
  && tagGueltig(ts.slice(0, 10))
  && Number.isFinite(Date.parse(ts))
);
const tagPlusEins = (t) => {
  if (!tagGueltig(t)) return null;
  const ms = Date.parse(`${t}T00:00:00Z`) + 86400000;
  return new Date(ms).toISOString().slice(0, 10);
};
const differenzTage = (vonTag, bisTag) => {
  if (!tagGueltig(vonTag) || !tagGueltig(bisTag)) return null;
  return Math.round((Date.parse(`${bisTag}T00:00:00Z`) - Date.parse(`${vonTag}T00:00:00Z`)) / 86400000);
};
const istExplizitParameterWert = (wert) => (
  (typeof wert === "number" && Number.isFinite(wert))
  || typeof wert === "boolean"
  || (typeof wert === "string" && wert.trim().length > 0)
);
const hatGueltigeBegruendung = (text) => (
  vollText(text)
  && text.length <= MAX_BEGRUENDUNG_LAENGE
  && !hatSteuerzeichen(text)
  && !SKRIPT_RE.test(text)
  && !enthaeltPersonenmerkmal(text)
);
const feldHatNachweis = (feld) => (
  istObjekt(feld) && (vollText(feld.fundstelle) || vollText(feld.grundlage))
);
const mitbestimmungsgrundlageErfuellt = (mb) => {
  if (!istObjekt(mb) || !ERLAUBTE_MITBESTIMMUNG_STATUS.has(mb.status)) return false;
  if (mb.status === "offen") return false;
  for (const k of ["grundlage", "fundstelle", "gremium", "hinweis"]) {
    if (typeof mb[k] === "string" && enthaeltPersonenmerkmal(mb[k])) return false;
  }
  if (mb.status === "nicht_erforderlich") {
    return vollText(mb.grundlage) || vollText(mb.hinweis);
  }
  return vollText(mb.grundlage) || vollText(mb.fundstelle);
};
const betrieblicheAktivierungVoraussetzungen = (rw) => (
  istObjekt(rw)
  && rw.betrieblichAktiviert === true
  && rw.anwendbarkeitBestaetigt === true
  && mitbestimmungsgrundlageErfuellt(rw.mitbestimmungsgrundlage)
);

/**
 * Ermittelt den kanonischen 6-Zustands-Parameterstatus eines Regelwerksfelds.
 * - Expliziter Zahlenwert `0` gilt als gesetzter Wert (nicht als fehlend).
 * - `undefined`/`null`/fehlend ohne gültigen Ausschlussstatus bleibt strikt `noch_ungeklaert`.
 * - `nicht_anwendbar` und `bewusst_nicht_vereinbart` erfordern dokumentierte `begruendung`
 *   und sind für gesetzliche ArbZG-Grenzen ausgeschlossen.
 * - `abgelaufen` greift für neue Zeiträume (`gueltigBis < stichtag`), niemals auf
 *   historischen/abgeschlossenen Zeiträumen (`stichtag <= gueltigBis`).
 * @param {any} feld
 * @param {{ stichtag?: string | null }} [opt]
 * @returns {"zentral_geprueft"|"betrieblich_bestaetigt"|"nicht_anwendbar"|"noch_ungeklaert"|"abgelaufen"|"bewusst_nicht_vereinbart"}
 */
export function ermittleParameterStatus(feld, { stichtag = null } = {}) {
  if (!istObjekt(feld)) return TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  const gueltigerStichtag = typeof stichtag === "string" && tagGueltig(stichtag) ? stichtag : null;

  /* Gesetzliche ArbZG-Grenzen können weder ablaufen noch als nicht anwendbar markiert werden. */
  if (feld.quelle === QUELLE_GESETZ) {
    return istExplizitParameterWert(feld.wert)
      ? TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT
      : TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  }

  const rawParamStatus = typeof feld.parameterStatus === "string" && ERLAUBTE_PARAMETER_STATUS.has(feld.parameterStatus)
    ? feld.parameterStatus
    : null;
  const hatGueltigBis = tagGueltig(feld.gueltigBis);

  if (hatGueltigBis && gueltigerStichtag && feld.gueltigBis < gueltigerStichtag) {
    return TARIF_PARAMETER_STATUS.ABGELAUFEN;
  }
  if (!gueltigerStichtag && (rawParamStatus === TARIF_PARAMETER_STATUS.ABGELAUFEN || feld.pruefstatus === "abgelaufen")) {
    return TARIF_PARAMETER_STATUS.ABGELAUFEN;
  }
  if (gueltigerStichtag && !hatGueltigBis && (rawParamStatus === TARIF_PARAMETER_STATUS.ABGELAUFEN || feld.pruefstatus === "abgelaufen")) {
    return TARIF_PARAMETER_STATUS.ABGELAUFEN;
  }
  if (feld.pruefstatus === "zurueckgezogen") {
    return TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  }

  const hatWert = istExplizitParameterWert(feld.wert);
  if (rawParamStatus === TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR) {
    return !hatWert && (feld.wert === null || feld.wert === undefined) && hatGueltigeBegruendung(feld.begruendung)
      ? TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR
      : TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  }
  if (rawParamStatus === TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART) {
    return !hatWert && (feld.wert === null || feld.wert === undefined) && hatGueltigeBegruendung(feld.begruendung)
      ? TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART
      : TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  }

  if (!hatWert) {
    return TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
  }
  if (rawParamStatus === TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT && feld.pruefstatus === "geprueft") {
    return TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT;
  }
  if (rawParamStatus === TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT) {
    return TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT;
  }
  if (rawParamStatus === null && feld.pruefstatus === "geprueft") {
    return TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT;
  }
  return TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
}
const regelwerkGueltigAb = (rw) => {
  if (!istObjekt(rw)) return null;
  const hatAb = rw.gueltigAb !== undefined;
  const hatVon = rw.gueltigVon !== undefined;
  if (hatAb && hatVon && rw.gueltigAb !== rw.gueltigVon) return null;
  const v = hatAb ? rw.gueltigAb : (hatVon ? rw.gueltigVon : null);
  return tagGueltig(v) ? v : null;
};
const regelwerkGueltigBis = (rw) => (istObjekt(rw) && tagGueltig(rw.gueltigBis) ? rw.gueltigBis : null);
const effektiverZeitraum = (rw, feld) => {
  const rwAb = regelwerkGueltigAb(rw);
  const rwBis = regelwerkGueltigBis(rw);
  const fAb = istObjekt(feld) && tagGueltig(feld.gueltigAb) ? feld.gueltigAb : null;
  const fBis = istObjekt(feld) && tagGueltig(feld.gueltigBis) ? feld.gueltigBis : null;
  const gueltigAb = rwAb && fAb ? (rwAb > fAb ? rwAb : fAb) : (rwAb || fAb || null);
  const gueltigBis = rwBis && fBis ? (rwBis < fBis ? rwBis : fBis) : (rwBis || fBis || null);
  return { gueltigAb, gueltigBis };
};
const PAKET_ALIAS_ZU_Z5 = Object.freeze({
  pflegeeinrichtungen: "pflege",
  krankenhaus: "klinik",
  produktion: "industrie",
});
const normPaketId = (p) => {
  if (typeof p !== "string") return "";
  const k = p.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PAKET_ALIAS_ZU_Z5, k) ? PAKET_ALIAS_ZU_Z5[k] : k;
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
      hinweis: "§ 113c SGB XI (PeBeM) gilt ausschließlich für vollstationäre Pflegeeinrichtungen; Anhaltswerte und Fachkraft-Zielanteil bleiben strikt offen (noch zu pflegen, extern aus Landesrahmenvertrag zu prüfen, niemals eine Besetzungssperre).",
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
    if (paketId === "pflege" && klon.pflegePersonalbemessungS113c) {
      klon.pflegePersonalbemessungS113c.versorgungsform = "vollstationaer";
    }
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

const pebemAnhaltswerteOffen = (wert) => (
  wert === null
  || wert === undefined
  || (istObjekt(wert) && Object.keys(wert).length === 0)
);

/**
 * Prüft fail-closed, ob ein Branchenregelwerk noch ein Grundgerüst ist.
 * Liefert `true`, sobald `grundgeruest !== false`, `pruefstatus !== "geprueft"`,
 * noch ungeklärte Pflegefelder (`noch_ungeklaert`) existieren oder ein eingetragener
 * betrieblicher Zuschlag ohne Fundstelle/Grundlage vorliegt.
 * Gültige `nicht_anwendbar`- und `bewusst_nicht_vereinbart`-Felder mit Begründung
 * (nicht gesetzlich) zählen nicht als offene Lücke.
 * @param {any} regelwerk
 * @param {{ stichtag?: string | null, heute?: string | null }} [opt]
 */
export function istRegelwerkGrundgeruest(regelwerk, opt = {}) {
  if (!istObjekt(regelwerk)) return true;
  if (regelwerk.grundgeruest === true) return true;
  if (regelwerk.grundgeruest !== undefined && typeof regelwerk.grundgeruest !== "boolean") return true;
  if (regelwerk.pruefstatus !== "geprueft") return true;
  if (Array.isArray(regelwerk.offeneFreigaben) && regelwerk.offeneFreigaben.length > 0) return true;
  if (offenePflegefelderZaehlen(regelwerk, opt).anzahl > 0) return true;
  const datum = istObjekt(opt) && typeof opt.stichtag === "string"
    ? opt.stichtag
    : (istObjekt(opt) && typeof opt.heute === "string" ? opt.heute : null);
  if (istObjekt(regelwerk.zuschlaege)) {
    for (const z of Object.values(regelwerk.zuschlaege)) {
      if (!istObjekt(z)) return true;
      const pStatus = ermittleParameterStatus(z, { stichtag: datum });
      if (pStatus === TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR || pStatus === TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART) {
        continue;
      }
      if (z.wert === null || (z.quelle === QUELLE_BETRIEBLICH && !feldHatNachweis(z))) return true;
    }
  }
  const pb = regelwerk.pflegePersonalbemessungS113c;
  if (istObjekt(pb) && pb.anwendbar !== false && pb.versorgungsform !== "ambulant") {
    if (pebemAnhaltswerteOffen(pb.anhaltswerte) || pb.fachkraftAnteilZiel === null || pb.pruefstatus !== "geprueft") return true;
  }
  return false;
}

function leereStatusZaehler() {
  return {
    [TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT]: 0,
    [TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT]: 0,
    [TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR]: 0,
    [TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT]: 0,
    [TARIF_PARAMETER_STATUS.ABGELAUFEN]: 0,
    [TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART]: 0,
  };
}

function leereGruppenBilanz(gruppe, vorhanden, anwendbar) {
  return {
    gruppe,
    vorhanden,
    anwendbar,
    gesamtFelder: 0,
    gesetzlicheFelder: 0,
    bestaetigteFelder: 0,
    offen: 0,
    offeneFelder: [],
    nichtAnwendbar: 0,
    bewusstNichtVereinbart: 0,
    abgelaufen: 0,
    auslaufHinweise: [],
    unbestaetigteWerte: [],
    felderOhneFundstelle: [],
    kopplungsFehler: [],
    aktivierbar: false,
    status: !vorhanden || !anwendbar ? "nicht_anwendbar" : "gesperrt",
    blockierer: [],
  };
}

/**
 * Zählt und kategorisiert alle Parameterfelder nach dem 6-Zustands-Modell sowie
 * unabhängig je Regelgruppe (`REGELGRUPPEN`). Rückwärtskompatibel: `.anzahl` und
 * `.felder` liefern weiterhin alle offenen (`noch_ungeklaert`, `wert: null`) Felder.
 * Gültige `nicht_anwendbar`-/`bewusst_nicht_vereinbart`-Einträge (mit Begründung,
 * nicht gesetzlich) sowie expliziter Zahlenwert `0` zählen nicht als offene Lücke.
 * @param {any} regelwerk
 * @param {{ stichtag?: string | null, heute?: string | null }} [opt]
 */
export function offenePflegefelderZaehlen(regelwerk, opt = {}) {
  const offen = [];
  const nichtAnwendbar = [];
  const bewusstNichtVereinbart = [];
  const abgelaufeneFelder = [];
  const auslaufHinweise = [];
  const nachStatus = leereStatusZaehler();
  const gruppenStatus = {};
  for (const g of REGELGRUPPEN) {
    gruppenStatus[g] = leereGruppenBilanz(g, false, false);
  }
  if (!istObjekt(regelwerk)) {
    return {
      anzahl: 0,
      felder: offen,
      nichtAnwendbar,
      nichtAnwendbarAnzahl: 0,
      bewusstNichtVereinbart,
      bewusstNichtVereinbartAnzahl: 0,
      abgelaufeneFelder,
      abgelaufeneAnzahl: 0,
      auslaufHinweise,
      auslaufHinweiseAnzahl: 0,
      nachStatus,
      gruppenStatus,
      aktivierbareGruppen: [],
      gesperrteGruppen: [],
      teilfreigabeMoeglich: false,
    };
  }
  const rohDatum = istObjekt(opt) && typeof opt.stichtag === "string"
    ? opt.stichtag
    : (istObjekt(opt) && typeof opt.heute === "string" ? opt.heute : null);
  const datum = rohDatum && tagGueltig(rohDatum) ? rohDatum : null;

  const pruefeAblaufHinweis = (pfad, schluessel, gruppe, gueltigBis, bilanz) => {
    if (!datum || !tagGueltig(gueltigBis)) return;
    const restTage = differenzTage(datum, gueltigBis);
    if (restTage !== null && restTage >= 0 && restTage <= AUSLAUF_HINWEIS_TAGE) {
      const hinweisObj = { pfad, schluessel, gruppe, gueltigBis, stichtag: datum, restTage };
      auslaufHinweise.push(hinweisObj);
      if (bilanz) bilanz.auslaufHinweise.push(hinweisObj);
    }
  };

  const erfasseFeld = (gruppenName, pfadPraefix, k, f) => {
    if (!istObjekt(f) || !("wert" in f) || !("quelle" in f)) return;
    const bilanz = gruppenStatus[gruppenName];
    const pfad = `${pfadPraefix}.${k}`;
    const pStatus = ermittleParameterStatus(f, { stichtag: datum });
    nachStatus[pStatus] += 1;
    bilanz.gesamtFelder += 1;
    if (f.quelle === QUELLE_GESETZ) {
      bilanz.gesetzlicheFelder += 1;
      if (pStatus === TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT) {
        bilanz.bestaetigteFelder += 1;
      } else {
        bilanz.kopplungsFehler.push(`${pfad}: Gesetzliche ArbZG-Grenze ist unvollständig oder ungültig.`);
      }
      return;
    }
    if (pStatus === TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT || pStatus === TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT) {
      bilanz.bestaetigteFelder += 1;
      if (f.quelle === QUELLE_BETRIEBLICH && !feldHatNachweis(f)) {
        bilanz.felderOhneFundstelle.push(pfad);
      }
      pruefeAblaufHinweis(pfad, k, gruppenName, f.gueltigBis, bilanz);
      return;
    }
    if (pStatus === TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR) {
      bilanz.nichtAnwendbar += 1;
      nichtAnwendbar.push({ pfad, schluessel: k, gruppe: gruppenName, einheit: f.einheit || null, begruendung: f.begruendung });
      pruefeAblaufHinweis(pfad, k, gruppenName, f.gueltigBis, bilanz);
      return;
    }
    if (pStatus === TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART) {
      bilanz.bewusstNichtVereinbart += 1;
      bewusstNichtVereinbart.push({ pfad, schluessel: k, gruppe: gruppenName, einheit: f.einheit || null, begruendung: f.begruendung });
      pruefeAblaufHinweis(pfad, k, gruppenName, f.gueltigBis, bilanz);
      return;
    }
    if (pStatus === TARIF_PARAMETER_STATUS.ABGELAUFEN) {
      const tageAbgelaufen = datum && tagGueltig(f.gueltigBis) ? differenzTage(f.gueltigBis, datum) : null;
      bilanz.abgelaufen += 1;
      abgelaufeneFelder.push({ pfad, schluessel: k, gruppe: gruppenName, gueltigBis: tagGueltig(f.gueltigBis) ? f.gueltigBis : null, stichtag: datum, tageAbgelaufen });
      return;
    }
    /* NOCH_UNGEKLAERT */
    if (!istExplizitParameterWert(f.wert)) {
      if (f.quelle === QUELLE_BETRIEBLICH || f.wert === null || f.wert === undefined) {
        const eintrag = { pfad, schluessel: k, gruppe: gruppenName, einheit: f.einheit || null, hinweis: f.hinweis || "", parameterStatus: TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT };
        offen.push(eintrag);
        bilanz.offen += 1;
        bilanz.offeneFelder.push(pfad);
      }
    } else {
      bilanz.unbestaetigteWerte.push(pfad);
      if (f.quelle === QUELLE_BETRIEBLICH && !feldHatNachweis(f)) {
        bilanz.felderOhneFundstelle.push(pfad);
      }
      pruefeAblaufHinweis(pfad, k, gruppenName, f.gueltigBis, bilanz);
    }
  };

  const pruefeGruppe = (gruppenName, pfadPraefix, gruppe) => {
    if (!istObjekt(gruppe)) return;
    const keys = Object.keys(gruppe);
    if (keys.length > 0) {
      gruppenStatus[gruppenName].vorhanden = true;
      gruppenStatus[gruppenName].anwendbar = true;
    }
    for (const [k, f] of Object.entries(gruppe)) {
      erfasseFeld(gruppenName, pfadPraefix, k, f);
    }
  };

  pruefeGruppe("zuschlaege", "zuschlaege", regelwerk.zuschlaege);
  pruefeGruppe("schichtKorridore", "schichtKorridore", regelwerk.schichtKorridore);
  pruefeGruppe("pausenUndRuhezeit", "pausenUndRuhezeit", regelwerk.pausenUndRuhezeit);
  pruefeGruppe("rufbereitschaft", "rufbereitschaft", regelwerk.rufbereitschaft);
  pruefeGruppe("ausgleich", "ausgleich", regelwerk.ausgleich);

  if (Array.isArray(regelwerk.bereitschaftsdienstStufen) && regelwerk.bereitschaftsdienstStufen.length > 0) {
    gruppenStatus.bereitschaftsdienstStufen.vorhanden = true;
    gruppenStatus.bereitschaftsdienstStufen.anwendbar = true;
    const bereiche = [];
    let vorherFaktor = null;
    for (const s of regelwerk.bereitschaftsdienstStufen) {
      if (!istObjekt(s)) continue;
      const praefix = `bereitschaftsdienstStufen.${String(s.stufe || "?")}`;
      for (const [k, f] of Object.entries(s)) {
        erfasseFeld("bereitschaftsdienstStufen", praefix, k, f);
      }
      const von = s.einsatzanteilVonProzent?.wert;
      const bis = s.einsatzanteilBisProzent?.wert;
      const fak = s.bewertungsFaktor?.wert;
      const hatVon = typeof von === "number" && Number.isFinite(von);
      const hatBis = typeof bis === "number" && Number.isFinite(bis);
      if (hatVon !== hatBis) {
        gruppenStatus.bereitschaftsdienstStufen.kopplungsFehler.push(`${praefix}: Einsatzanteil-Unter- und Obergrenze müssen gemeinsam gepflegt werden.`);
      } else if (hatVon && hatBis) {
        if (von > bis) {
          gruppenStatus.bereitschaftsdienstStufen.kopplungsFehler.push(`${praefix}: Einsatzanteil-Untergrenze (${von} %) überschreitet Obergrenze (${bis} %).`);
        }
        for (const b of bereiche) {
          if (von < b.bis && b.von < bis) {
            gruppenStatus.bereitschaftsdienstStufen.kopplungsFehler.push(`${praefix}: Überlappung mit Stufe ${b.stufe}.`);
          }
        }
        bereiche.push({ stufe: s.stufe, von, bis });
      }
      if (typeof fak === "number" && Number.isFinite(fak)) {
        if (vorherFaktor !== null && fak < vorherFaktor) {
          gruppenStatus.bereitschaftsdienstStufen.kopplungsFehler.push(`${praefix}: Bewertungsfaktor (${fak}) liegt unter der vorherigen Stufe (${vorherFaktor}).`);
        }
        vorherFaktor = fak;
      }
    }
  }

  if (istObjekt(regelwerk.qualifikationS34a) && istObjekt(regelwerk.qualifikationS34a.pruefungAktivieren)) {
    gruppenStatus.qualifikationS34a.vorhanden = true;
    gruppenStatus.qualifikationS34a.anwendbar = true;
    erfasseFeld("qualifikationS34a", "qualifikationS34a", "pruefungAktivieren", regelwerk.qualifikationS34a.pruefungAktivieren);
  }

  const pb = regelwerk.pflegePersonalbemessungS113c;
  if (istObjekt(pb)) {
    const pbBilanz = gruppenStatus.pflegePersonalbemessungS113c;
    pbBilanz.vorhanden = true;
    const pbAnwendbar = pb.anwendbar !== false && pb.versorgungsform !== "ambulant";
    pbBilanz.anwendbar = pbAnwendbar;
    if (pbAnwendbar) {
      const pbAbgelaufen = datum && tagGueltig(pb.gueltigBis) && pb.gueltigBis < datum;
      if (pbAbgelaufen) {
        const tageAbgelaufen = differenzTage(pb.gueltigBis, datum);
        pbBilanz.abgelaufen += 1;
        nachStatus[TARIF_PARAMETER_STATUS.ABGELAUFEN] += 1;
        abgelaufeneFelder.push({
          pfad: "pflegePersonalbemessungS113c",
          schluessel: "pflegePersonalbemessungS113c",
          gruppe: "pflegePersonalbemessungS113c",
          gueltigBis: pb.gueltigBis,
          stichtag: datum,
          tageAbgelaufen,
        });
      } else {
        pruefeAblaufHinweis("pflegePersonalbemessungS113c", "pflegePersonalbemessungS113c", "pflegePersonalbemessungS113c", pb.gueltigBis, pbBilanz);
      }
      pbBilanz.gesamtFelder += 2;
      const anhaltsOffen = pebemAnhaltswerteOffen(pb.anhaltswerte);
      if (anhaltsOffen) {
        offen.push({ pfad: "pflegePersonalbemessungS113c.anhaltswerte", schluessel: "anhaltswerte", gruppe: "pflegePersonalbemessungS113c", einheit: "faktor", hinweis: pb.hinweis || "", parameterStatus: TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT });
        pbBilanz.offen += 1;
        pbBilanz.offeneFelder.push("pflegePersonalbemessungS113c.anhaltswerte");
        nachStatus[TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT] += 1;
      } else if (pb.pruefstatus === "geprueft") {
        pbBilanz.bestaetigteFelder += 1;
        if (!pbAbgelaufen) nachStatus[TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT] += 1;
      } else {
        pbBilanz.unbestaetigteWerte.push("pflegePersonalbemessungS113c.anhaltswerte");
        nachStatus[TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT] += 1;
      }
      if (pb.fachkraftAnteilZiel === null || pb.fachkraftAnteilZiel === undefined) {
        offen.push({ pfad: "pflegePersonalbemessungS113c.fachkraftAnteilZiel", schluessel: "fachkraftAnteilZiel", gruppe: "pflegePersonalbemessungS113c", einheit: "faktor", hinweis: pb.hinweis || "", parameterStatus: TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT });
        pbBilanz.offen += 1;
        pbBilanz.offeneFelder.push("pflegePersonalbemessungS113c.fachkraftAnteilZiel");
        nachStatus[TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT] += 1;
      } else if (typeof pb.fachkraftAnteilZiel === "number" && Number.isFinite(pb.fachkraftAnteilZiel) && pb.pruefstatus === "geprueft") {
        pbBilanz.bestaetigteFelder += 1;
        if (!pbAbgelaufen) nachStatus[TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT] += 1;
      } else {
        pbBilanz.unbestaetigteWerte.push("pflegePersonalbemessungS113c.fachkraftAnteilZiel");
        nachStatus[TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT] += 1;
      }
      if ((!anhaltsOffen || (typeof pb.fachkraftAnteilZiel === "number" && Number.isFinite(pb.fachkraftAnteilZiel)))
        && (!pb.versorgungsform || pb.versorgungsform === "vollstationaer")) {
        if (!vollText(pb.fundstelle) || pb.fundstelle === PEBEM_STANDARD_VERSIONEN[0].fundstelle) {
          pbBilanz.felderOhneFundstelle.push("pflegePersonalbemessungS113c.fundstelle");
        }
        if (!tagGueltig(pb.stand)) {
          pbBilanz.felderOhneFundstelle.push("pflegePersonalbemessungS113c.stand");
        }
      }
    }
  }

  /* Gekoppelte Pflichtabhängigkeiten innerhalb jeder Gruppe (keine gruppenübergreifende Sperre!) */
  if (istObjekt(regelwerk.zuschlaege)) {
    const zBilanz = gruppenStatus.zuschlaege;
    for (const [k, z] of Object.entries(regelwerk.zuschlaege)) {
      if (!istObjekt(z)) continue;
      const hatVon = typeof z.zeitraumVon === "string";
      const hatBis = typeof z.zeitraumBis === "string";
      if (hatVon !== hatBis) {
        zBilanz.kopplungsFehler.push(`zuschlaege.${k}: zeitraumVon und zeitraumBis müssen gemeinsam gesetzt sein.`);
      } else if (hatVon && z.zeitraumVon === z.zeitraumBis) {
        zBilanz.kopplungsFehler.push(`zuschlaege.${k}: zeitraumVon und zeitraumBis dürfen nicht identisch sein.`);
      }
      if (z.aktiv === true && !istExplizitParameterWert(z.wert)) {
        zBilanz.kopplungsFehler.push(`zuschlaege.${k}: Darf ohne Wert nicht aktiviert sein.`);
      }
    }
  }
  if (istObjekt(regelwerk.schichtKorridore)) {
    const sk = regelwerk.schichtKorridore;
    const skBilanz = gruppenStatus.schichtKorridore;
    const nVon = sk.nachtfensterVon?.wert;
    const nBis = sk.nachtfensterBis?.wert;
    const hatNVon = typeof nVon === "string" && nVon.trim().length > 0;
    const hatNBis = typeof nBis === "string" && nBis.trim().length > 0;
    if (hatNVon !== hatNBis) {
      skBilanz.kopplungsFehler.push("schichtKorridore: nachtfensterVon und nachtfensterBis müssen gemeinsam gepflegt sein.");
    } else if (hatNVon && hatNBis && nVon === nBis) {
      skBilanz.kopplungsFehler.push("schichtKorridore: nachtfensterVon und nachtfensterBis dürfen nicht identisch sein.");
    }
    const minS = sk.minSchichtStunden?.wert;
    const maxS = sk.betrieblichMaxSchichtStunden?.wert;
    if (typeof minS === "number" && typeof maxS === "number" && minS > maxS) {
      skBilanz.kopplungsFehler.push(`schichtKorridore: minSchichtStunden (${minS} h) überschreitet betrieblichMaxSchichtStunden (${maxS} h).`);
    }
    if (typeof maxS === "number" && maxS > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
      skBilanz.kopplungsFehler.push(`schichtKorridore: betrieblichMaxSchichtStunden (${maxS} h) überschreitet ArbZG § 3 (${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h).`);
    }
    if (typeof minS === "number" && minS > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
      skBilanz.kopplungsFehler.push(`schichtKorridore: minSchichtStunden (${minS} h) überschreitet ArbZG § 3 (${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h).`);
    }
  }
  if (istObjekt(regelwerk.pausenUndRuhezeit)) {
    const pr = regelwerk.pausenUndRuhezeit;
    const prBilanz = gruppenStatus.pausenUndRuhezeit;
    const bp6 = pr.betrieblichePauseAb6hMinuten?.wert;
    const bp9 = pr.betrieblichePauseAb9hMinuten?.wert;
    const bRuhe = pr.betrieblicheRuhezeitStunden?.wert;
    if (typeof bp6 === "number" && bp6 < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten) {
      prBilanz.kopplungsFehler.push(`pausenUndRuhezeit: betrieblichePauseAb6hMinuten (${bp6} min) unterschreitet ArbZG § 4.`);
    }
    if (typeof bp9 === "number" && bp9 < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten) {
      prBilanz.kopplungsFehler.push(`pausenUndRuhezeit: betrieblichePauseAb9hMinuten (${bp9} min) unterschreitet ArbZG § 4.`);
    }
    if (typeof bp6 === "number" && typeof bp9 === "number" && bp9 < bp6) {
      prBilanz.kopplungsFehler.push(`pausenUndRuhezeit: Pause ab 9 h (${bp9} min) ist kürzer als Pause ab 6 h (${bp6} min).`);
    }
    if (typeof bRuhe === "number" && bRuhe < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      prBilanz.kopplungsFehler.push(`pausenUndRuhezeit: betrieblicheRuhezeitStunden (${bRuhe} h) unterschreitet ArbZG § 5.`);
    }
  }
  if (istObjekt(regelwerk.rufbereitschaft)) {
    const rbRuhe = regelwerk.rufbereitschaft.ruhezeitNachEinsatzStunden?.wert;
    if (typeof rbRuhe === "number" && rbRuhe < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      gruppenStatus.rufbereitschaft.kopplungsFehler.push(`rufbereitschaft: ruhezeitNachEinsatzStunden (${rbRuhe} h) unterschreitet ArbZG § 5.`);
    }
  }

  /* Regelwerk-Gesamt-Ablaufhinweis (≤ 60 Tage vor Stichtag) */
  pruefeAblaufHinweis("gueltigBis", "gueltigBis", null, regelwerkGueltigBis(regelwerk), null);

  const aktivierbareGruppen = [];
  const gesperrteGruppen = [];
  for (const g of REGELGRUPPEN) {
    const b = gruppenStatus[g];
    if (!b.vorhanden || !b.anwendbar) {
      b.status = "nicht_anwendbar";
      b.aktivierbar = false;
      continue;
    }
    if (b.offen > 0) b.blockierer.push(`${b.offen} ungeklärte(s) Feld(er)`);
    if (b.abgelaufen > 0) b.blockierer.push(`${b.abgelaufen} abgelaufene(s) Feld(er)`);
    if (b.unbestaetigteWerte.length > 0) b.blockierer.push(`${b.unbestaetigteWerte.length} Wert(e) ohne Bestätigung`);
    if (b.felderOhneFundstelle.length > 0) b.blockierer.push(`${b.felderOhneFundstelle.length} Wert(e) ohne Fundstelle/Grundlage`);
    for (const kf of b.kopplungsFehler) b.blockierer.push(kf);

    if (b.blockierer.length > 0) {
      b.status = "gesperrt";
      b.aktivierbar = false;
      gesperrteGruppen.push(g);
    } else if (b.bestaetigteFelder > 0) {
      b.status = "aktivierbar";
      b.aktivierbar = true;
      aktivierbareGruppen.push(g);
    } else {
      b.status = "nicht_anwendbar";
      b.aktivierbar = false;
    }
  }

  return {
    anzahl: offen.length,
    felder: offen,
    nichtAnwendbar,
    nichtAnwendbarAnzahl: nichtAnwendbar.length,
    bewusstNichtVereinbart,
    bewusstNichtVereinbartAnzahl: bewusstNichtVereinbart.length,
    abgelaufeneFelder,
    abgelaufeneAnzahl: abgelaufeneFelder.length,
    auslaufHinweise,
    auslaufHinweiseAnzahl: auslaufHinweise.length,
    nachStatus,
    gruppenStatus,
    aktivierbareGruppen,
    gesperrteGruppen,
    teilfreigabeMoeglich: aktivierbareGruppen.length > 0 && gesperrteGruppen.length > 0,
  };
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
  pruefeErlaubteSchluessel(feld, ERLAUBTE_FELD_KEYS, pfad, fehler);
  if (!vollText(feld.quelle)) fehler.push(`${pfad}.quelle fehlt.`);
  else if (!gesetzErlaubt && feld.quelle === QUELLE_GESETZ) {
    fehler.push(`${pfad}: Nicht-gesetzliches Feld darf nicht quelle „${QUELLE_GESETZ}“ tragen.`);
  } else if (enthaeltPersonenmerkmal(feld.quelle)) {
    fehler.push(`${pfad}.quelle darf kein Personenmerkmal nennen.`);
  }
  if (!vollText(feld.hinweis)) fehler.push(`${pfad}.hinweis fehlt (Ehrlichkeits- und Herkunftshinweis erforderlich).`);
  else if (enthaeltPersonenmerkmal(feld.hinweis)) {
    fehler.push(`${pfad}.hinweis darf kein Personenmerkmal nennen.`);
  }
  if (feld.quellenUrl !== null && feld.quellenUrl !== undefined && (!httpsUrlGueltig(feld.quellenUrl) || enthaeltPersonenmerkmal(feld.quellenUrl))) {
    fehler.push(`${pfad}.quellenUrl muss eine gültige https://-URL (ohne Zugangsdaten/Leerzeichen/Personenmerkmale) oder null sein.`);
  }
  if (!ERLAUBTE_EINHEITEN.has(feld.einheit)) {
    fehler.push(`${pfad}.einheit „${String(feld.einheit)}“ fehlt oder ist nicht erlaubt.`);
  }
  if (feld.bezeichnung !== undefined && feld.bezeichnung !== null) {
    if (typeof feld.bezeichnung !== "string" || feld.bezeichnung.length > 120) {
      fehler.push(`${pfad}.bezeichnung muss Text bis 120 Zeichen sein.`);
    } else if (enthaeltPersonenmerkmal(feld.bezeichnung)) {
      fehler.push(`${pfad}.bezeichnung nennt ein unzulässiges Personenmerkmal.`);
    }
  }
  if (erwarteteEinheit && feld.einheit !== erwarteteEinheit) {
    fehler.push(`${pfad}.einheit muss „${erwarteteEinheit}“ sein.`);
  }
  if (feld.fundstelle !== null && feld.fundstelle !== undefined) {
    if (typeof feld.fundstelle !== "string" || feld.fundstelle.length > MAX_FUNDSTELLE_LAENGE) {
      fehler.push(`${pfad}.fundstelle muss Text bis ${MAX_FUNDSTELLE_LAENGE} Zeichen oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.fundstelle)) {
      fehler.push(`${pfad}.fundstelle darf kein Personenmerkmal nennen.`);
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
  if (feld.parameterStatus !== undefined && feld.parameterStatus !== null) {
    if (!ERLAUBTE_PARAMETER_STATUS.has(feld.parameterStatus)) {
      fehler.push(`${pfad}.parameterStatus „${String(feld.parameterStatus)}“ ist ungültig.`);
    } else if (gesetzErlaubt && feld.quelle === QUELLE_GESETZ && feld.parameterStatus !== TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT) {
      fehler.push(`${pfad}: Gesetzliche ArbZG-Grenze darf nicht parameterStatus „${feld.parameterStatus}“ tragen.`);
    } else if (feld.parameterStatus === TARIF_PARAMETER_STATUS.NICHT_ANWENDBAR || feld.parameterStatus === TARIF_PARAMETER_STATUS.BEWUSST_NICHT_VEREINBART) {
      if (feld.quelle === QUELLE_GESETZ || feld.hart === true || feld.abschwaechbar === false) {
        fehler.push(`${pfad}: Gesetzliche Pflichtregel darf nicht als „${feld.parameterStatus}“ eingestuft werden.`);
      }
      if (!hatGueltigeBegruendung(feld.begruendung)) {
        fehler.push(`${pfad}: Für parameterStatus „${feld.parameterStatus}“ ist eine dokumentierte begruendung (ohne Steuerzeichen/Skript/Personenmerkmale) Pflicht.`);
      }
      if (feld.wert !== null && feld.wert !== undefined) {
        fehler.push(`${pfad}: Feld mit parameterStatus „${feld.parameterStatus}“ darf keinen gesetzten wert tragen.`);
      }
      if (feld.aktiv === true) {
        fehler.push(`${pfad}: Feld mit parameterStatus „${feld.parameterStatus}“ darf nicht aktiviert sein.`);
      }
    } else if (feld.parameterStatus === TARIF_PARAMETER_STATUS.BETRIEBLICH_BESTAETIGT) {
      if (!istExplizitParameterWert(feld.wert)) {
        fehler.push(`${pfad}: parameterStatus „betrieblich_bestaetigt“ erfordert einen expliziten wert (auch 0 ist zulässig, null nicht).`);
      }
    } else if (feld.parameterStatus === TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT && !gesetzErlaubt) {
      if (!istExplizitParameterWert(feld.wert)) {
        fehler.push(`${pfad}: parameterStatus „zentral_geprueft“ erfordert einen expliziten wert.`);
      } else if (feld.pruefstatus !== "geprueft") {
        fehler.push(`${pfad}: parameterStatus „zentral_geprueft“ erfordert pruefstatus „geprueft“.`);
      }
    }
  }
  if (feld.begruendung !== undefined && feld.begruendung !== null) {
    if (typeof feld.begruendung !== "string" || feld.begruendung.length > MAX_BEGRUENDUNG_LAENGE) {
      fehler.push(`${pfad}.begruendung muss Text bis ${MAX_BEGRUENDUNG_LAENGE} Zeichen oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.begruendung)) {
      fehler.push(`${pfad}.begruendung darf kein Personenmerkmal nennen.`);
    }
  }
  if (feld.grundlage !== undefined && feld.grundlage !== null) {
    if (typeof feld.grundlage !== "string" || feld.grundlage.length > MAX_GRUNDLAGE_LAENGE) {
      fehler.push(`${pfad}.grundlage muss Text bis ${MAX_GRUNDLAGE_LAENGE} Zeichen oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.grundlage)) {
      fehler.push(`${pfad}.grundlage darf kein Personenmerkmal nennen.`);
    }
  }
  if (feld.bestaetigtDurch !== undefined && feld.bestaetigtDurch !== null) {
    if (typeof feld.bestaetigtDurch !== "string" || feld.bestaetigtDurch.length > MAX_BESTAETIGT_DURCH_LAENGE || !BESTAETIGT_DURCH_RE.test(feld.bestaetigtDurch)) {
      fehler.push(`${pfad}.bestaetigtDurch muss eine technische Kennung (1–${MAX_BESTAETIGT_DURCH_LAENGE} Zeichen ohne Leerzeichen) oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.bestaetigtDurch)) {
      fehler.push(`${pfad}.bestaetigtDurch darf kein Personenmerkmal nennen.`);
    }
  }
  if (feld.bestaetigtRolle !== undefined && feld.bestaetigtRolle !== null) {
    if (typeof feld.bestaetigtRolle !== "string" || !ERLAUBTE_BESTAETIGT_ROLLEN.has(feld.bestaetigtRolle)) {
      fehler.push(`${pfad}.bestaetigtRolle ist ungültig.`);
    }
  }
  if (feld.bestaetigtAm !== undefined && feld.bestaetigtAm !== null && !tagGueltig(feld.bestaetigtAm) && !isoZeitGueltig(feld.bestaetigtAm)) {
    fehler.push(`${pfad}.bestaetigtAm muss ein gültiges Datum (JJJJ-MM-TT) oder ISO-Zeitstempel sein.`);
  }
  if (feld.regelVersion !== undefined && feld.regelVersion !== null) {
    if (!vollText(feld.regelVersion) || feld.regelVersion.trim().length > MAX_REGEL_VERSION_LAENGE) {
      fehler.push(`${pfad}.regelVersion muss eine nicht-leere Zeichenkette bis ${MAX_REGEL_VERSION_LAENGE} Zeichen oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.regelVersion)) {
      fehler.push(`${pfad}.regelVersion darf kein Personenmerkmal nennen.`);
    }
  }
  if (feld.mandantGeltung !== undefined && feld.mandantGeltung !== null) {
    if (typeof feld.mandantGeltung !== "string" || feld.mandantGeltung.length > MAX_MANDANT_GELTUNG_LAENGE || !MANDANT_GELTUNG_RE.test(feld.mandantGeltung)) {
      fehler.push(`${pfad}.mandantGeltung muss eine gültige Geltungskennung (1–${MAX_MANDANT_GELTUNG_LAENGE} Zeichen ohne Leerzeichen) oder null sein.`);
    } else if (enthaeltPersonenmerkmal(feld.mandantGeltung)) {
      fehler.push(`${pfad}.mandantGeltung darf kein Personenmerkmal nennen.`);
    }
  }
  if (feld.aenderungsHistorie !== undefined && feld.aenderungsHistorie !== null) {
    pruefeAenderungsHistorie(feld.aenderungsHistorie, `${pfad}.aenderungsHistorie`, fehler);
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

function pruefeAenderungsHistorie(historie, pfad, fehler) {
  if (!Array.isArray(historie)) {
    fehler.push(`${pfad} muss eine Liste sein.`);
    return;
  }
  if (historie.length > MAX_AENDERUNGSHISTORIE) {
    fehler.push(`${pfad} darf höchstens ${MAX_AENDERUNGSHISTORIE} Einträge enthalten.`);
    return;
  }
  for (let i = 0; i < historie.length; i++) {
    const h = historie[i];
    const hp = `${pfad}[${i}]`;
    if (!istObjekt(h)) {
      fehler.push(`${hp} muss ein Objekt sein.`);
      continue;
    }
    pruefeErlaubteSchluessel(h, ERLAUBTE_HISTORIE_KEYS, hp, fehler);
    if (h.zeitpunkt !== undefined && h.zeitpunkt !== null && !tagGueltig(h.zeitpunkt) && !isoZeitGueltig(h.zeitpunkt)) {
      fehler.push(`${hp}.zeitpunkt muss ein gültiges Datum oder ISO-Zeitstempel sein.`);
    }
    if (!vollText(h.aktion) || h.aktion.trim().length > 64 || enthaeltPersonenmerkmal(h.aktion)) {
      fehler.push(`${hp}.aktion fehlt, ist zu lang oder nennt ein Personenmerkmal.`);
    }
    if (h.feld !== undefined && h.feld !== null && (typeof h.feld !== "string" || h.feld.length > 120 || enthaeltPersonenmerkmal(h.feld))) {
      fehler.push(`${hp}.feld ist ungültig oder nennt ein Personenmerkmal.`);
    }
    if (h.gruppe !== undefined && h.gruppe !== null && (typeof h.gruppe !== "string" || !REGELGRUPPEN_SET.has(h.gruppe))) {
      fehler.push(`${hp}.gruppe ist ungültig.`);
    }
    if (h.alterStatus !== undefined && h.alterStatus !== null && !ERLAUBTE_PARAMETER_STATUS.has(h.alterStatus)) {
      fehler.push(`${hp}.alterStatus ist ungültig.`);
    }
    if (h.neuerStatus !== undefined && h.neuerStatus !== null && !ERLAUBTE_PARAMETER_STATUS.has(h.neuerStatus)) {
      fehler.push(`${hp}.neuerStatus ist ungültig.`);
    }
    if (h.rolle !== undefined && h.rolle !== null && (typeof h.rolle !== "string" || !ERLAUBTE_BESTAETIGT_ROLLEN.has(h.rolle))) {
      fehler.push(`${hp}.rolle ist ungültig.`);
    }
    if (h.begruendung !== undefined && h.begruendung !== null && (typeof h.begruendung !== "string" || h.begruendung.length > MAX_BEGRUENDUNG_LAENGE || enthaeltPersonenmerkmal(h.begruendung))) {
      fehler.push(`${hp}.begruendung ist zu lang oder nennt ein Personenmerkmal.`);
    }
    if (h.grundlage !== undefined && h.grundlage !== null && (typeof h.grundlage !== "string" || h.grundlage.length > MAX_GRUNDLAGE_LAENGE || enthaeltPersonenmerkmal(h.grundlage))) {
      fehler.push(`${hp}.grundlage ist zu lang oder nennt ein Personenmerkmal.`);
    }
    if (h.regelVersion !== undefined && h.regelVersion !== null && (!vollText(h.regelVersion) || h.regelVersion.trim().length > MAX_REGEL_VERSION_LAENGE || enthaeltPersonenmerkmal(h.regelVersion))) {
      fehler.push(`${hp}.regelVersion ist ungültig oder nennt ein Personenmerkmal.`);
    }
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
  if (feld.parameterStatus !== undefined && feld.parameterStatus !== null && feld.parameterStatus !== TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT) {
    arbzgVerstoesse.push(`${pfad}: Gesetzliche ArbZG-Grenze darf nicht auf „${String(feld.parameterStatus)}“ abgeschwächt oder deaktiviert werden.`);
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
  pruefeErlaubteSchluessel(regelwerk, ERLAUBTE_REGELWERK_KEYS, "regelwerk", fehler);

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
  if (regelwerk.version !== undefined && regelwerk.version !== null) {
    if (!vollText(regelwerk.version) || regelwerk.version.trim().length > 64) {
      fehler.push("version muss eine nicht-leere Zeichenkette bis 64 Zeichen oder null sein.");
    } else if (enthaeltPersonenmerkmal(regelwerk.version)) {
      fehler.push("version darf kein Personenmerkmal nennen.");
    }
  }
  if (regelwerk.tarifvorlageRef !== undefined && regelwerk.tarifvorlageRef !== null) {
    if (!vollText(regelwerk.tarifvorlageRef) || !ID_RE.test(regelwerk.tarifvorlageRef) || enthaeltPersonenmerkmal(regelwerk.tarifvorlageRef)) {
      fehler.push("tarifvorlageRef muss eine gültige Vorlagenkennung oder null sein.");
    }
  }
  if (regelwerk.vorgaengerId !== undefined && regelwerk.vorgaengerId !== null) {
    if (!vollText(regelwerk.vorgaengerId) || !ID_RE.test(regelwerk.vorgaengerId) || enthaeltPersonenmerkmal(regelwerk.vorgaengerId)) {
      fehler.push("vorgaengerId muss eine gültige Regelwerkskennung oder null sein.");
    }
  }
  if (regelwerk.vorgaengerVersion !== undefined && regelwerk.vorgaengerVersion !== null) {
    if (!vollText(regelwerk.vorgaengerVersion) || regelwerk.vorgaengerVersion.trim().length > 64) {
      fehler.push("vorgaengerVersion muss eine nicht-leere Zeichenkette bis 64 Zeichen oder null sein.");
    } else if (enthaeltPersonenmerkmal(regelwerk.vorgaengerVersion)) {
      fehler.push("vorgaengerVersion darf kein Personenmerkmal nennen.");
    }
  }
  const hatTopAb = regelwerk.gueltigAb !== undefined && regelwerk.gueltigAb !== null;
  const hatTopVon = regelwerk.gueltigVon !== undefined && regelwerk.gueltigVon !== null;
  if (hatTopAb && !tagGueltig(regelwerk.gueltigAb)) {
    fehler.push("gueltigAb ist kein gültiges Datum (JJJJ-MM-TT).");
  }
  if (hatTopVon && !tagGueltig(regelwerk.gueltigVon)) {
    fehler.push("gueltigVon ist kein gültiges Datum (JJJJ-MM-TT).");
  }
  if (hatTopAb && hatTopVon && regelwerk.gueltigAb !== regelwerk.gueltigVon) {
    fehler.push("gueltigAb und gueltigVon widersprechen sich.");
  }
  if (regelwerk.gueltigBis !== undefined && regelwerk.gueltigBis !== null && !tagGueltig(regelwerk.gueltigBis)) {
    fehler.push("gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).");
  }
  const topAb = regelwerkGueltigAb(regelwerk);
  const topBis = regelwerkGueltigBis(regelwerk);
  if (topAb && topBis && topBis < topAb) {
    fehler.push("gueltigBis liegt vor gueltigAb.");
  }
  if (!Array.isArray(regelwerk.branchen) || !regelwerk.branchen.length || regelwerk.branchen.some((b) => !vollText(b))) {
    fehler.push("branchen muss eine nicht-leere Liste von Zeichenketten sein.");
  } else {
    const gesehenBranche = new Set();
    for (const b of regelwerk.branchen) {
      const nb = b.trim();
      if (nb.length > 64) {
        fehler.push(`branchen: Eintrag „${nb.slice(0, 32)}“ ist länger als 64 Zeichen.`);
      } else if (enthaeltPersonenmerkmal(nb)) {
        fehler.push("branchen darf kein Personenmerkmal nennen.");
      }
      if (gesehenBranche.has(nb)) {
        fehler.push(`branchen: doppelter Eintrag „${nb}“.`);
      }
      gesehenBranche.add(nb);
    }
  }

  if (vollText(regelwerk.name) && enthaeltPersonenmerkmal(regelwerk.name)) {
    fehler.push("name darf kein Personenmerkmal (Gesundheit, Leistung, Fehlzeit, Verhalten) nennen.");
  }

  if (!istObjekt(regelwerk.geltung)) {
    fehler.push("geltung muss ein Objekt sein.");
  } else {
    pruefeErlaubteSchluessel(regelwerk.geltung, ERLAUBTE_GELTUNG_KEYS, "geltung", fehler);
    const bl = regelwerk.geltung.bundesland;
    if (bl !== null && bl !== undefined && !BUNDESLAND_CODES.has(bl)) {
      fehler.push(`geltung.bundesland „${String(bl)}“ ist kein gültiges Bundesland-Kürzel.`);
    }
    for (const k of GELTUNG_TEXTFELDER) {
      const gv = regelwerk.geltung[k];
      if (gv === null || gv === undefined) continue;
      if (typeof gv !== "string" || gv.trim().length > MAX_TEXT_KURZ) {
        fehler.push(`geltung.${k} muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
      } else if (enthaeltPersonenmerkmal(gv)) {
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
        pruefeErlaubteSchluessel(r, ERLAUBTE_REGION_KEYS, `regionalStruktur[${i}]`, fehler);
        if (gesehenRegion.has(r.code)) {
          fehler.push(`regionalStruktur: doppeltes Bundesland-Kürzel „${r.code}“.`);
        }
        gesehenRegion.add(r.code);
        if (r.tarifgebiet === null && r.quelle !== undefined && r.quelle !== QUELLE_BETRIEBLICH) {
          fehler.push(`regionalStruktur[${i}]: offenes Tarifgebiet muss quelle „${QUELLE_BETRIEBLICH}“ tragen.`);
        }
        if (r.name !== undefined && r.name !== null) {
          if (typeof r.name !== "string" || r.name.trim().length > MAX_TEXT_KURZ) {
            fehler.push(`regionalStruktur[${i}].name muss Text bis ${MAX_TEXT_KURZ} Zeichen sein.`);
          } else if (enthaeltPersonenmerkmal(r.name)) {
            fehler.push(`regionalStruktur[${i}].name nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (r.quelle !== undefined && r.quelle !== null) {
          if (!vollText(r.quelle) || r.quelle.trim().length > MAX_TEXT_KURZ || enthaeltPersonenmerkmal(r.quelle)) {
            fehler.push(`regionalStruktur[${i}].quelle ist ungültig oder nennt ein Personenmerkmal.`);
          }
        }
        if (r.tarifgebiet !== null && r.tarifgebiet !== undefined) {
          if (typeof r.tarifgebiet !== "string" || r.tarifgebiet.trim().length > MAX_TEXT_KURZ) {
            fehler.push(`regionalStruktur[${i}].tarifgebiet muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
          } else if (enthaeltPersonenmerkmal(r.tarifgebiet)) {
            fehler.push(`regionalStruktur[${i}].tarifgebiet nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (r.hinweis !== undefined) {
          if (typeof r.hinweis !== "string") {
            fehler.push(`regionalStruktur[${i}].hinweis muss Text sein.`);
          } else if (enthaeltPersonenmerkmal(r.hinweis)) {
            fehler.push(`regionalStruktur[${i}].hinweis nennt ein unzulässiges Personenmerkmal.`);
          }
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
        pruefeErlaubteSchluessel(a, ERLAUBTE_ANLAGE_KEYS, `anlagenStruktur[${i}]`, fehler);
        if (gesehenAnlage.has(a.schluessel)) {
          fehler.push(`anlagenStruktur: doppelter Schlüssel „${a.schluessel}“.`);
        }
        gesehenAnlage.add(a.schluessel);
        if (enthaeltPersonenmerkmal(a.schluessel) || a.schluessel.trim().length > 64) {
          fehler.push(`anlagenStruktur[${i}].schluessel ist ungültig oder nennt ein Personenmerkmal.`);
        }
        if (enthaeltPersonenmerkmal(a.bezeichnung)) {
          fehler.push(`anlagenStruktur[${i}].bezeichnung nennt ein unzulässiges Personenmerkmal.`);
        }
        if (a.anlagenBezug !== null && a.anlagenBezug !== undefined) {
          if (typeof a.anlagenBezug !== "string" || a.anlagenBezug.trim().length > MAX_TEXT_KURZ) {
            fehler.push(`anlagenStruktur[${i}].anlagenBezug muss Text bis ${MAX_TEXT_KURZ} Zeichen oder null sein.`);
          } else if (enthaeltPersonenmerkmal(a.anlagenBezug)) {
            fehler.push(`anlagenStruktur[${i}].anlagenBezug nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (a.hinweis !== undefined) {
          if (typeof a.hinweis !== "string") {
            fehler.push(`anlagenStruktur[${i}].hinweis muss Text sein.`);
          } else if (enthaeltPersonenmerkmal(a.hinweis)) {
            fehler.push(`anlagenStruktur[${i}].hinweis nennt ein unzulässiges Personenmerkmal.`);
          }
        }
        if (a.quelle !== undefined && (!vollText(a.quelle) || a.quelle.trim().length > MAX_TEXT_KURZ || enthaeltPersonenmerkmal(a.quelle))) {
          fehler.push(`anlagenStruktur[${i}].quelle fehlt oder nennt ein Personenmerkmal.`);
        }
      }
    }
  }

  /* Zuschläge: Ehrlichkeit + Bereichsgrenzen */
  if (!istObjekt(regelwerk.zuschlaege)) {
    fehler.push("zuschlaege muss ein Objekt sein.");
  } else {
    pruefeErlaubteSchluessel(regelwerk.zuschlaege, ERLAUBTE_ZUSCHLAG_KEYS, "zuschlaege", fehler);
    for (const [k, z] of Object.entries(regelwerk.zuschlaege)) {
      const maxZahl = istObjekt(z) && z.einheit === "eur_je_stunde" ? 1000 : istObjekt(z) && z.einheit === "faktor" ? 10 : 500;
      pruefeFeldMetadaten(z, `zuschlaege.${k}`, fehler, { minZahl: 0, maxZahl });
      if (istObjekt(z) && z.wert !== null && z.quelle === QUELLE_BETRIEBLICH && !vollText(z.fundstelle)) {
        warnungen.push(`zuschlaege.${k}: Wert gepflegt ohne Fundstelle — bitte Tarifvertrag/Beschluss dokumentieren.`);
      }
      if (istObjekt(z) && z.quelle === QUELLE_GESETZ) {
        fehler.push(`zuschlaege.${k}: Tarifzuschläge dürfen nicht als „${QUELLE_GESETZ}“ gekennzeichnet werden.`);
      }
      if (istObjekt(z) && typeof z.bezeichnung === "string" && enthaeltPersonenmerkmal(z.bezeichnung)) {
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
    pruefeErlaubteSchluessel(sk, ERLAUBTE_SCHICHT_KEYS, "schichtKorridore", fehler);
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
    pruefeErlaubteSchluessel(pr, ERLAUBTE_PAUSEN_KEYS, "pausenUndRuhezeit", fehler);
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
      pruefeErlaubteSchluessel(s, ERLAUBTE_BEREITSCHAFT_KEYS, `bereitschaftsdienstStufen[${i}]`, fehler);
      if (s.stufe.trim().length > 40 || enthaeltPersonenmerkmal(s.stufe)) {
        fehler.push(`bereitschaftsdienstStufen[${i}].stufe ist ungültig oder nennt ein Personenmerkmal.`);
      }
      if (gesehen.has(s.stufe)) fehler.push(`bereitschaftsdienstStufen: doppelte Stufe „${s.stufe}“.`);
      gesehen.add(s.stufe);
      if (s.bezeichnung !== undefined) {
        if (typeof s.bezeichnung !== "string" || s.bezeichnung.length > 120) {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.bezeichnung muss Text bis 120 Zeichen sein.`);
        } else if (enthaeltPersonenmerkmal(s.bezeichnung)) {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.bezeichnung nennt ein unzulässiges Personenmerkmal.`);
        }
      }
      if (s.hinweis !== undefined) {
        if (typeof s.hinweis !== "string") {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.hinweis muss Text sein.`);
        } else if (enthaeltPersonenmerkmal(s.hinweis)) {
          fehler.push(`bereitschaftsdienstStufen.${s.stufe}.hinweis nennt ein unzulässiges Personenmerkmal.`);
        }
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
      pruefeErlaubteSchluessel(rb, ERLAUBTE_RUFBEREITSCHAFT_KEYS, "rufbereitschaft", fehler);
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
    pruefeErlaubteSchluessel(regelwerk.ausgleich, ERLAUBTE_AUSGLEICH_KEYS, "ausgleich", fehler);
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
      pruefeErlaubteSchluessel(q, ERLAUBTE_S34A_SCHLUESSEL, "qualifikationS34a", fehler);
      if (q.arten !== undefined) {
        if (!istObjekt(q.arten)) fehler.push("qualifikationS34a.arten muss ein Objekt sein.");
        else {
          pruefeErlaubteSchluessel(q.arten, ERLAUBTE_S34A_ARTEN_SCHLUESSEL, "qualifikationS34a.arten", fehler);
          for (const [ak, av] of Object.entries(q.arten)) {
            if (typeof av !== "string" || av.length > MAX_TEXT_KURZ || enthaeltPersonenmerkmal(av)) {
              fehler.push(`qualifikationS34a.arten.${ak} muss Text ohne Personenmerkmale bis ${MAX_TEXT_KURZ} Zeichen sein.`);
            }
          }
        }
      }
      pruefeFeldMetadaten(q.pruefungAktivieren, "qualifikationS34a.pruefungAktivieren", fehler, { erwarteteEinheit: "boolean" });
      if (q.sachkundeTaetigkeiten !== undefined) {
        if (!Array.isArray(q.sachkundeTaetigkeiten) || q.sachkundeTaetigkeiten.some((t) => !vollText(t) || t.length > 240 || enthaeltPersonenmerkmal(t))) {
          fehler.push("qualifikationS34a.sachkundeTaetigkeiten muss eine Liste von Texten ohne Personenmerkmale sein.");
        }
      }
      if (q.marken !== undefined) {
        if (!Array.isArray(q.marken) || q.marken.some((m) => typeof m !== "string" || !S34A_MARKEN_SET.has(m))) {
          fehler.push("qualifikationS34a.marken darf nur zugelassene § 34a-Marken enthalten.");
        }
      }
      if (q.zusatzQualifikationen !== undefined) {
        if (!Array.isArray(q.zusatzQualifikationen) || q.zusatzQualifikationen.some((z) => !vollText(z) || z.length > MAX_TEXT_KURZ || enthaeltPersonenmerkmal(z))) {
          fehler.push("qualifikationS34a.zusatzQualifikationen muss eine Liste von Texten ohne Personenmerkmale sein.");
        }
      }
    }
  }

  /* § 113c SGB XI (PeBeM) Personalbemessungs-Metadaten */
  if (regelwerk.pflegePersonalbemessungS113c !== null && regelwerk.pflegePersonalbemessungS113c !== undefined) {
    const pb = regelwerk.pflegePersonalbemessungS113c;
    if (!istObjekt(pb)) {
      fehler.push("pflegePersonalbemessungS113c muss ein Objekt oder null sein.");
    } else {
      pruefeErlaubteSchluessel(pb, ERLAUBTE_PEBEM_KEYS, "pflegePersonalbemessungS113c", fehler);
      if (typeof pb.fundstelle === "string" && enthaeltPersonenmerkmal(pb.fundstelle)) {
        fehler.push("pflegePersonalbemessungS113c.fundstelle darf kein Personenmerkmal nennen.");
      }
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
      } else if (enthaeltPersonenmerkmal(pb.quelle)) {
        fehler.push("pflegePersonalbemessungS113c.quelle darf kein Personenmerkmal nennen.");
      }
      if (!vollText(pb.hinweis)) {
        fehler.push("pflegePersonalbemessungS113c.hinweis fehlt.");
      } else if (enthaeltPersonenmerkmal(pb.hinweis)) {
        fehler.push("pflegePersonalbemessungS113c.hinweis darf kein Personenmerkmal nennen.");
      }
      if (pb.quellenUrl !== null && pb.quellenUrl !== undefined && (!httpsUrlGueltig(pb.quellenUrl) || enthaeltPersonenmerkmal(pb.quellenUrl))) {
        fehler.push("pflegePersonalbemessungS113c.quellenUrl muss eine gültige https://-URL ohne Personenmerkmale oder null sein.");
      }
      if (pb.stand !== null && pb.stand !== undefined && !tagGueltig(pb.stand)) {
        fehler.push("pflegePersonalbemessungS113c.stand muss JJJJ-MM-TT oder null sein.");
      }
      if (pb.anhaltswerte !== null && pb.anhaltswerte !== undefined) {
        if (!istObjekt(pb.anhaltswerte)) {
          fehler.push("pflegePersonalbemessungS113c.anhaltswerte muss null oder ein Objekt mit Pflegegrad-Werten sein.");
        } else {
          pruefeErlaubteSchluessel(pb.anhaltswerte, ERLAUBTE_PEBEM_ANHALTSWERTE_SCHLUESSEL, "pflegePersonalbemessungS113c.anhaltswerte", fehler);
        }
      }
      if (pb.pruefstatus === "geprueft" && (pebemAnhaltswerteOffen(pb.anhaltswerte) || pb.fachkraftAnteilZiel === null)) {
        fehler.push("pflegePersonalbemessungS113c darf nicht „geprueft“ sein, solange anhaltswerte oder fachkraftAnteilZiel null oder leer sind.");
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

  if (regelwerk.hinweise !== undefined) {
    if (!Array.isArray(regelwerk.hinweise) || regelwerk.hinweise.some((t) => typeof t !== "string")) {
      fehler.push("hinweise muss eine Liste von Texten sein.");
    } else if (regelwerk.hinweise.some((t) => enthaeltPersonenmerkmal(t))) {
      fehler.push("hinweise darf kein Personenmerkmal (Gesundheit, Leistung, Fehlzeit, Verhalten) nennen.");
    }
  }
  if (regelwerk.offeneFreigaben !== undefined) {
    if (!Array.isArray(regelwerk.offeneFreigaben) || regelwerk.offeneFreigaben.some((t) => typeof t !== "string")) {
      fehler.push("offeneFreigaben muss eine Liste von Texten sein.");
    } else if (regelwerk.offeneFreigaben.some((t) => enthaeltPersonenmerkmal(t))) {
      fehler.push("offeneFreigaben darf kein Personenmerkmal (Gesundheit, Leistung, Fehlzeit, Verhalten) nennen.");
    }
  }

  /* Kundenseitige Selbstverwaltung (ohne persönliche Betreiberfreigabe je Kunde) */
  if (regelwerk.betrieblichAktiviert !== undefined && typeof regelwerk.betrieblichAktiviert !== "boolean") {
    fehler.push("betrieblichAktiviert muss boolean oder undefined sein.");
  }
  if (regelwerk.anwendbarkeitBestaetigt !== undefined && typeof regelwerk.anwendbarkeitBestaetigt !== "boolean") {
    fehler.push("anwendbarkeitBestaetigt muss boolean oder undefined sein.");
  }
  if (regelwerk.aktivierteGruppen !== undefined && regelwerk.aktivierteGruppen !== null) {
    if (!Array.isArray(regelwerk.aktivierteGruppen)) {
      fehler.push("aktivierteGruppen muss eine Liste sein.");
    } else {
      const gesehenGruppe = new Set();
      for (const g of regelwerk.aktivierteGruppen) {
        if (typeof g !== "string" || !REGELGRUPPEN_SET.has(g)) {
          fehler.push(`aktivierteGruppen: unbekannte Regelgruppe „${String(g)}“.`);
        } else if (gesehenGruppe.has(g)) {
          fehler.push(`aktivierteGruppen: doppelter Eintrag „${g}“.`);
        }
        gesehenGruppe.add(g);
      }
    }
  }
  if (regelwerk.mitbestimmungsgrundlage !== undefined && regelwerk.mitbestimmungsgrundlage !== null) {
    const mb = regelwerk.mitbestimmungsgrundlage;
    if (!istObjekt(mb)) {
      fehler.push("mitbestimmungsgrundlage muss ein Objekt oder null sein.");
    } else {
      pruefeErlaubteSchluessel(mb, ERLAUBTE_MITBESTIMMUNG_KEYS, "mitbestimmungsgrundlage", fehler);
      if (!ERLAUBTE_MITBESTIMMUNG_STATUS.has(mb.status)) {
        fehler.push("mitbestimmungsgrundlage.status ist ungültig.");
      }
      for (const mk of ["grundlage", "fundstelle", "gremium"]) {
        if (mb[mk] !== undefined && mb[mk] !== null && (typeof mb[mk] !== "string" || mb[mk].length > MAX_GRUNDLAGE_LAENGE || enthaeltPersonenmerkmal(mb[mk]))) {
          fehler.push(`mitbestimmungsgrundlage.${mk} ist zu lang oder nennt ein Personenmerkmal.`);
        }
      }
      if (mb.hinweis !== undefined && mb.hinweis !== null && (typeof mb.hinweis !== "string" || mb.hinweis.length > MAX_BEGRUENDUNG_LAENGE || enthaeltPersonenmerkmal(mb.hinweis))) {
        fehler.push(`mitbestimmungsgrundlage.hinweis ist zu lang oder nennt ein Personenmerkmal.`);
      }
      if (mb.datum !== undefined && mb.datum !== null && !tagGueltig(mb.datum)) {
        fehler.push("mitbestimmungsgrundlage.datum muss JJJJ-MM-TT oder null sein.");
      }
    }
  }
  if (regelwerk.tarifGrundlageDoku !== undefined && regelwerk.tarifGrundlageDoku !== null) {
    const tb = regelwerk.tarifGrundlageDoku;
    if (!istObjekt(tb)) {
      fehler.push("tarifGrundlageDoku muss ein Objekt oder null sein.");
    } else {
      pruefeErlaubteSchluessel(tb, ERLAUBTE_TARIFGRUNDLAGE_DOKU_KEYS, "tarifGrundlageDoku", fehler);
      if (typeof tb.gebunden !== "boolean") {
        fehler.push("tarifGrundlageDoku.gebunden muss boolean sein.");
      } else if (!tb.gebunden) {
        for (const tk of ["art", "bezeichnung", "fundstelle", "gueltigVon", "gueltigBis", "tarifgebiet"]) {
          if (tb[tk] !== undefined && tb[tk] !== null) {
            fehler.push(`tarifGrundlageDoku.${tk} ist ohne Bindung nicht vorgesehen.`);
          }
        }
      } else {
        if (typeof tb.art !== "string" || !ERLAUBTE_TARIFGRUNDLAGE_DOKU_ARTEN.has(tb.art)) {
          fehler.push("tarifGrundlageDoku.art muss „verbandstarif“ oder „haustarif“ sein.");
        }
        for (const tk of ["bezeichnung", "fundstelle"]) {
          if (!vollText(tb[tk]) || tb[tk].trim().length < 3 || tb[tk].length > 200 || enthaeltPersonenmerkmal(tb[tk])) {
            fehler.push(`tarifGrundlageDoku.${tk} fehlt (mindestens 3 Zeichen, höchstens 200 Zeichen, ohne Personenmerkmale).`);
          }
        }
        if (tb.tarifgebiet !== undefined && tb.tarifgebiet !== null && (typeof tb.tarifgebiet !== "string" || tb.tarifgebiet.length > MAX_TEXT_KURZ || enthaeltPersonenmerkmal(tb.tarifgebiet))) {
          fehler.push(`tarifGrundlageDoku.tarifgebiet ist zu lang oder nennt ein Personenmerkmal.`);
        }
        if (!tagGueltig(tb.gueltigVon)) {
          fehler.push("tarifGrundlageDoku.gueltigVon muss JJJJ-MM-TT sein.");
        }
        if (tb.gueltigBis !== undefined && tb.gueltigBis !== null) {
          if (!tagGueltig(tb.gueltigBis)) {
            fehler.push("tarifGrundlageDoku.gueltigBis muss JJJJ-MM-TT oder null sein.");
          } else if (tagGueltig(tb.gueltigVon) && tb.gueltigBis < tb.gueltigVon) {
            fehler.push("tarifGrundlageDoku.gueltigBis liegt vor gueltigVon.");
          }
        }
      }
    }
  }
  if (regelwerk.aenderungsHistorie !== undefined && regelwerk.aenderungsHistorie !== null) {
    pruefeAenderungsHistorie(regelwerk.aenderungsHistorie, "aenderungsHistorie", fehler);
  }
  if (regelwerk.betrieblichAktiviert === true) {
    if (regelwerk.anwendbarkeitBestaetigt !== true) {
      fehler.push("betrieblichAktiviert erfordert anwendbarkeitBestaetigt: true.");
    }
    if (!mitbestimmungsgrundlageErfuellt(regelwerk.mitbestimmungsgrundlage)) {
      fehler.push("betrieblichAktiviert erfordert eine dokumentierte mitbestimmungsgrundlage (oder begründet „nicht_erforderlich“).");
    }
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
 * Bewertet den Geltungszeitraum (`gueltigAb`/`gueltigBis`) eines Regelwerks am Stichtag.
 * Gesetzliche ArbZG-Untergrenzen gelten unabhängig von diesem Zeitraum immer fort.
 * @param {any} regelwerk
 * @param {string | null} [stichtag]
 */
export function regelwerkGeltungAmStichtag(regelwerk, stichtag = null) {
  const gueltigAb = regelwerkGueltigAb(regelwerk);
  const gueltigBis = regelwerkGueltigBis(regelwerk);
  if (!istObjekt(regelwerk)) {
    return {
      stichtag: null,
      gueltigAb: null,
      gueltigBis: null,
      status: "ungueltig",
      gueltig: false,
      grund: "Regelwerk fehlt oder ist kein Objekt.",
    };
  }
  if (stichtag !== null && stichtag !== undefined && !tagGueltig(stichtag)) {
    return {
      stichtag: String(stichtag),
      gueltigAb,
      gueltigBis,
      status: "stichtag_ungueltig",
      gueltig: false,
      grund: "Stichtag ist kein gültiges Kalenderdatum (JJJJ-MM-TT).",
    };
  }
  if (gueltigAb && gueltigBis && gueltigBis < gueltigAb) {
    return {
      stichtag: stichtag ?? null,
      gueltigAb,
      gueltigBis,
      status: "ungueltig",
      gueltig: false,
      grund: `Ungültiger Geltungszeitraum: gueltigBis (${gueltigBis}) liegt vor gueltigAb (${gueltigAb}).`,
    };
  }
  if (!stichtag) {
    return {
      stichtag: null,
      gueltigAb,
      gueltigBis,
      status: gueltigAb || gueltigBis ? "befristet" : "unbefristet",
      gueltig: true,
      grund: gueltigAb || gueltigBis
        ? `Befristetes Regelwerk (${gueltigAb || "offen"} bis ${gueltigBis || "offen"}); ohne Stichtag wird nur die Struktur geprüft.`
        : "Unbefristetes Regelwerk.",
    };
  }
  if (gueltigAb && stichtag < gueltigAb) {
    return {
      stichtag,
      gueltigAb,
      gueltigBis,
      status: "noch_nicht_gueltig",
      gueltig: false,
      grund: `Regelwerk gilt erst ab ${gueltigAb} (Stichtag ${stichtag}); bis dahin gelten nur gesetzliche ArbZG-Grenzen.`,
    };
  }
  if (gueltigBis && stichtag > gueltigBis) {
    return {
      stichtag,
      gueltigAb,
      gueltigBis,
      status: "abgelaufen",
      gueltig: false,
      grund: `Regelwerk ist zum ${gueltigBis} abgelaufen (Stichtag ${stichtag}); ohne gültige Nachfolgefassung gelten nur gesetzliche ArbZG-Grenzen.`,
    };
  }
  return {
    stichtag,
    gueltigAb,
    gueltigBis,
    status: gueltigAb || gueltigBis ? "aktiv" : "unbefristet",
    gueltig: true,
    grund: gueltigAb || gueltigBis
      ? `Regelwerk ist am Stichtag ${stichtag} im Geltungszeitraum (${gueltigAb || "offen"} bis ${gueltigBis || "offen"}).`
      : `Unbefristetes Regelwerk am Stichtag ${stichtag}.`,
  };
}

function extrahiereRegelwerkEintrag(eintrag) {
  if (!istObjekt(eintrag)) return null;
  if (istObjekt(eintrag.regelwerk)) return eintrag.regelwerk;
  return eintrag;
}

function versionsGruppenSchluessel(rw) {
  const familie = vollText(rw?.familie) ? rw.familie.trim().toLowerCase() : "";
  const branchen = Array.isArray(rw?.branchen)
    ? [...new Set(rw.branchen.map(normPaketId).filter(Boolean))].sort()
    : [];
  const rawBl = typeof rw?.geltung?.bundesland === "string" ? rw.geltung.bundesland.trim().toUpperCase() : "";
  const bundesland = rawBl && BUNDESLAND_CODES.has(rawBl) ? rawBl : null;
  return {
    schluessel: bundesland
      ? `${familie}::${branchen.join(",")}::${bundesland}`
      : `${familie}::${branchen.join(",")}`,
    familie: familie || null,
    branchen,
    bundesland,
  };
}

function filtereRegelwerkKandidaten(liste, filter = {}) {
  const f = istObjekt(filter) ? filter : {};
  const fFam = vollText(f.familie) ? f.familie.trim().toLowerCase() : null;
  const fBranche = vollText(f.branche) ? normPaketId(f.branche) : null;
  const fId = vollText(f.id) ? f.id.trim() : null;
  const fBlRaw = typeof f.bundesland === "string" ? f.bundesland.trim().toUpperCase() : null;
  const fBl = fBlRaw && BUNDESLAND_CODES.has(fBlRaw) ? fBlRaw : null;
  const hatFilter = Boolean(fFam || fBranche || fId || fBl);
  const kandidaten = (Array.isArray(liste) ? liste : [])
    .map(extrahiereRegelwerkEintrag)
    .filter((rw) => {
      if (!istObjekt(rw)) return false;
      if (fFam && String(rw.familie || "").toLowerCase() !== fFam) return false;
      if (fId && rw.id !== fId) return false;
      if (fBl && String(rw.geltung?.bundesland || "").trim().toUpperCase() !== fBl) return false;
      if (fBranche && (!Array.isArray(rw.branchen) || !rw.branchen.some((b) => normPaketId(b) === fBranche))) return false;
      return true;
    });
  return { kandidaten, hatFilter };
}

/**
 * Wählt aus einer Liste versionierter Regelwerke deterministisch die am `stichtag`
 * gültige Fassung (z. B. beim Jahreswechsel 2026 → 2027).
 * Fail-closed bei Überlappung innerhalb derselben Branchen-/Familiengruppe (keine stille Auswahl)
 * und bei abgelaufener Fassung ohne Nachfolger (Rückfall ausschließlich auf gesetzliche ArbZG-Grenzen).
 * Unabhängige Gruppen ohne Filter liefern `MEHRERE_GRUPPEN` statt einer falschen Überlappung.
 * @param {readonly any[]} liste
 * @param {string} stichtag
 * @param {{ familie?: string | null, branche?: string | null, id?: string | null }} [filter]
 */
export function waehleRegelwerkFuerStichtag(liste, stichtag, filter = {}) {
  if (!tagGueltig(stichtag)) {
    return {
      ok: false,
      code: "STICHTAG_UNGUELTIG",
      stichtag: stichtag ?? null,
      aktiv: null,
      treffer: [],
      anzahlTreffer: 0,
      gesetzlicherRueckfall: true,
      vorherigeFassung: null,
      naechsteFassung: null,
      hinweis: "Stichtag fehlt oder ist kein gültiges Datum (JJJJ-MM-TT).",
    };
  }
  const { kandidaten, hatFilter } = filtereRegelwerkKandidaten(liste, filter);

  const treffer = [];
  const vorherige = [];
  const naechste = [];

  for (const rw of kandidaten) {
    const g = regelwerkGeltungAmStichtag(rw, stichtag);
    if (g.gueltig) treffer.push(rw);
    else if (g.status === "abgelaufen") vorherige.push(rw);
    else if (g.status === "noch_nicht_gueltig") naechste.push(rw);
  }

  vorherige.sort((a, b) => String(regelwerkGueltigBis(b) || "").localeCompare(String(regelwerkGueltigBis(a) || "")));
  naechste.sort((a, b) => String(regelwerkGueltigAb(a) || "").localeCompare(String(regelwerkGueltigAb(b) || "")));
  const vorherigeFassung = vorherige[0] || null;
  const naechsteFassung = naechste[0] || null;

  if (treffer.length === 1) {
    return {
      ok: true,
      code: "AKTIV",
      stichtag,
      aktiv: treffer[0],
      treffer,
      anzahlTreffer: 1,
      gesetzlicherRueckfall: false,
      vorherigeFassung,
      naechsteFassung,
      hinweis: `Fassung „${treffer[0].name || treffer[0].id}“ gilt am Stichtag ${stichtag}.`,
    };
  }
  if (treffer.length > 1) {
    const gruppenMap = new Map();
    for (const rw of treffer) {
      const meta = versionsGruppenSchluessel(rw);
      const akt = gruppenMap.get(meta.schluessel) || { ...meta, treffer: [] };
      akt.treffer.push(rw);
      gruppenMap.set(meta.schluessel, akt);
    }
    const hatGruppenUeberlappung = [...gruppenMap.values()].some((g) => g.treffer.length > 1);
    if (!hatFilter && gruppenMap.size > 1 && !hatGruppenUeberlappung) {
      const gruppenAuswahl = [...gruppenMap.values()].map((g) => ({
        schluessel: g.schluessel,
        familie: g.familie,
        branchen: g.branchen,
        aktiv: g.treffer[0],
      }));
      return {
        ok: true,
        code: "MEHRERE_GRUPPEN",
        stichtag,
        aktiv: null,
        treffer,
        anzahlTreffer: treffer.length,
        gesetzlicherRueckfall: false,
        vorherigeFassung,
        naechsteFassung,
        gruppenAuswahl,
        hinweis: `${gruppenAuswahl.length} unabhängige Branchen-/Familiengruppen sind am Stichtag ${stichtag} aktiv — für eine eindeutige Auswahl nach Branche oder Familie filtern.`,
      };
    }
    return {
      ok: false,
      code: "UEBERLAPPUNG",
      stichtag,
      aktiv: null,
      treffer,
      anzahlTreffer: treffer.length,
      gesetzlicherRueckfall: true,
      vorherigeFassung,
      naechsteFassung,
      hinweis: `${treffer.length} Regelwerksfassungen überlappen am Stichtag ${stichtag} — keine stillschweigende Auswahl; es gelten nur gesetzliche ArbZG-Grenzen.`,
    };
  }
  if (vorherigeFassung) {
    return {
      ok: true,
      code: "ABGELAUFEN",
      stichtag,
      aktiv: null,
      treffer: [],
      anzahlTreffer: 0,
      gesetzlicherRueckfall: true,
      vorherigeFassung,
      naechsteFassung,
      hinweis: `Keine am Stichtag ${stichtag} gültige Fassung (zuletzt gültig bis ${regelwerkGueltigBis(vorherigeFassung)})${naechsteFassung ? `; nächste Fassung ab ${regelwerkGueltigAb(naechsteFassung)}` : ""} — es gelten nur gesetzliche ArbZG-Grenzen.`,
    };
  }
  if (naechsteFassung) {
    return {
      ok: true,
      code: "NOCH_NICHT_GUELTIG",
      stichtag,
      aktiv: null,
      treffer: [],
      anzahlTreffer: 0,
      gesetzlicherRueckfall: true,
      vorherigeFassung: null,
      naechsteFassung,
      hinweis: `Nächste Fassung gilt erst ab ${regelwerkGueltigAb(naechsteFassung)} (Stichtag ${stichtag}) — bis dahin gelten nur gesetzliche ArbZG-Grenzen.`,
    };
  }
  return {
    ok: true,
    code: "KEINE_FASSUNG",
    stichtag,
    aktiv: null,
    treffer: [],
    anzahlTreffer: 0,
    gesetzlicherRueckfall: true,
    vorherigeFassung: null,
    naechsteFassung: null,
    hinweis: `Keine passende Regelwerksfassung für Stichtag ${stichtag} hinterlegt — es gelten gesetzliche ArbZG-Grenzen.`,
  };
}

/**
 * Prüft eine Versionskette von Branchenregelwerken gruppiert nach `(familie, sortierte branchen)`
 * auf gültige Zeiträume, Überlappungen und Lücken (z. B. nahtloser Übergang 2026-12-31 → 2027-01-01).
 * Unabhängige Branchen-/Familiengruppen erzeugen keine falsche Überlappung.
 * @param {readonly any[]} liste
 * @param {{ stichtag?: string | null, familie?: string | null, branche?: string | null, id?: string | null, bundesland?: string | null }} [opt]
 */
export function pruefeVersionsKette(liste, { stichtag = null, familie = null, branche = null, id = null, bundesland = null } = {}) {
  const fehler = [];
  const ueberlappungen = [];
  const luecken = [];
  const filter = { familie, branche, id, bundesland };
  const { kandidaten: roh } = filtereRegelwerkKandidaten(liste, filter);

  const fassungen = roh.map((rw) => ({
    id: rw.id || null,
    version: rw.version ?? null,
    familie: rw.familie || null,
    branchen: Array.isArray(rw.branchen) ? [...rw.branchen] : [],
    gueltigAb: regelwerkGueltigAb(rw),
    gueltigBis: regelwerkGueltigBis(rw),
  }));

  for (const rw of roh) {
    const ab = rw.gueltigAb ?? rw.gueltigVon ?? null;
    const bis = rw.gueltigBis ?? null;
    if (ab !== null && !tagGueltig(ab)) fehler.push(`Regelwerk „${rw.id}“: ungültiges gueltigAb.`);
    if (bis !== null && !tagGueltig(bis)) fehler.push(`Regelwerk „${rw.id}“: ungültiges gueltigBis.`);
    if (tagGueltig(ab) && tagGueltig(bis) && bis < ab) {
      fehler.push(`Regelwerk „${rw.id}“: gueltigBis (${bis}) liegt vor gueltigAb (${ab}).`);
    }
  }

  const sortierFassungen = (arr) => [...arr].sort((a, b) => (
    String(a.gueltigAb || "0000-01-01").localeCompare(String(b.gueltigAb || "0000-01-01"))
    || String(a.gueltigBis || "9999-12-31").localeCompare(String(b.gueltigBis || "9999-12-31"))
    || String(a.id || "").localeCompare(String(b.id || ""))
  ));

  const gruppenMap = new Map();
  for (const rw of roh) {
    const meta = versionsGruppenSchluessel(rw);
    const gruppe = gruppenMap.get(meta.schluessel) || { ...meta, eintraege: [] };
    gruppe.eintraege.push(rw);
    gruppenMap.set(meta.schluessel, gruppe);
  }

  const gruppen = [];
  for (const gruppe of [...gruppenMap.values()].sort((a, b) => a.schluessel.localeCompare(b.schluessel))) {
    const gFassungen = sortierFassungen(gruppe.eintraege.map((rw) => ({
      id: rw.id || null,
      version: rw.version ?? null,
      familie: rw.familie || null,
      branchen: Array.isArray(rw.branchen) ? [...rw.branchen] : [],
      gueltigAb: regelwerkGueltigAb(rw),
      gueltigBis: regelwerkGueltigBis(rw),
    })));
    const gUeberlappungen = [];
    const gLuecken = [];
    const gFehler = [];
    let maxBisEintrag = gFassungen[0] || null;
    for (let i = 1; i < gFassungen.length; i++) {
      const a = maxBisEintrag;
      const b = gFassungen[i];
      const aBis = a.gueltigBis;
      const bAb = b.gueltigAb;
      if (aBis === null || bAb === null || aBis >= bAb) {
        const text = `Überlappung zwischen „${a.id}“ (${a.gueltigAb || "offen"}..${aBis || "offen"}) und „${b.id}“ (${bAb || "offen"}..${b.gueltigBis || "offen"}).`;
        const u = { vonId: a.id, bisId: b.id, gruppe: gruppe.schluessel, text };
        gUeberlappungen.push(u);
        ueberlappungen.push(u);
        gFehler.push(text);
        fehler.push(text);
      } else {
        const naechsterTag = tagPlusEins(aBis);
        if (naechsterTag && naechsterTag < bAb) {
          const l = {
            vorherId: a.id,
            nachherId: b.id,
            gruppe: gruppe.schluessel,
            lueckeVon: naechsterTag,
            lueckeBis: bAb,
            text: `Geltungslücke zwischen „${a.id}“ (endet ${aBis}) und „${b.id}“ (beginnt ${bAb}) — ab ${naechsterTag} gelten vorübergehend nur gesetzliche ArbZG-Grenzen.`,
          };
          gLuecken.push(l);
          luecken.push(l);
        }
      }
      if (maxBisEintrag.gueltigBis !== null && (b.gueltigBis === null || b.gueltigBis > maxBisEintrag.gueltigBis)) {
        maxBisEintrag = b;
      }
    }
    const gAktiv = stichtag ? waehleRegelwerkFuerStichtag(gruppe.eintraege, stichtag) : null;
    if (gAktiv && !gAktiv.ok) gFehler.push(gAktiv.hinweis);
    gruppen.push({
      schluessel: gruppe.schluessel,
      familie: gruppe.familie,
      branchen: gruppe.branchen,
      bundesland: gruppe.bundesland,
      ok: gFehler.length === 0,
      nahtlos: gFehler.length === 0 && gLuecken.length === 0,
      fassungen: gFassungen,
      ueberlappungen: gUeberlappungen,
      luecken: gLuecken,
      fehler: gFehler,
      aktivAmStichtag: gAktiv,
    });
  }

  const sortiert = sortierFassungen(fassungen);
  const aktivAmStichtag = stichtag ? waehleRegelwerkFuerStichtag(roh, stichtag, filter) : null;
  if (aktivAmStichtag && !aktivAmStichtag.ok) fehler.push(aktivAmStichtag.hinweis);

  return {
    ok: fehler.length === 0,
    nahtlos: fehler.length === 0 && luecken.length === 0,
    fassungen: sortiert,
    gruppen,
    ueberlappungen,
    luecken,
    fehler,
    aktivAmStichtag,
  };
}

/**
 * Erkennt interne Regelwerk-Konflikte sowie Abweichungen gegenüber einem optionalen
 * Betriebsobjekt (`mandant`) inklusive Ebenen- und Vorrang-Erklärung (Gesetz > Tarif > Betrieb),
 * ohne bestehende Betriebsdaten zu überschreiben.
 * @param {any} regelwerk
 * @param {any} [mandant]
 * @param {{ stichtag?: string | null }} [opt]
 * @returns {Array<{ code: string, schwere: "fehler"|"hinweis", pfad: string, text: string, ebenen: string[], vorrang: string, rechtsgrundlage: string | null, erklaerung: string }>}
 */
export function erkenneRegelwerkKonflikte(regelwerk, mandant = null, opt = {}) {
  /** @type {Array<{ code: string, schwere: "fehler"|"hinweis", pfad: string, text: string, ebenen: string[], vorrang: string, rechtsgrundlage: string | null, erklaerung: string }>} */
  const konflikte = [];
  if (!istObjekt(regelwerk)) return konflikte;

  const rwEbene = regelwerk.familie === "gesetzlich" ? "betrieblich" : "tariflich";
  const add = ({ code, schwere, pfad, text, ebenen, vorrang, rechtsgrundlage = null, erklaerung }) => {
    konflikte.push({ code, schwere, pfad, text, ebenen, vorrang, rechtsgrundlage, erklaerung });
  };

  const sk = istObjekt(regelwerk.schichtKorridore) ? regelwerk.schichtKorridore : {};
  const minS = sk.minSchichtStunden?.wert;
  const maxS = sk.betrieblichMaxSchichtStunden?.wert;
  if (typeof minS === "number" && typeof maxS === "number" && minS > maxS) {
    add({
      code: "SCHICHT_KORRIDOR_KONFLIKT",
      schwere: "fehler",
      pfad: "schichtKorridore",
      text: `Mindestschichtdauer (${minS} h) liegt über der betrieblichen Höchstschichtdauer (${maxS} h).`,
      ebenen: [rwEbene, "betrieblich"],
      vorrang: "pruefung_erforderlich",
      rechtsgrundlage: "ArbZG § 3",
      erklaerung: "Mindest- und Höchstschichtdauer widersprechen sich; der Schichtkorridor muss widerspruchsfrei innerhalb von höchstens 10 h liegen.",
    });
  }
  const nVon = sk.nachtfensterVon?.wert;
  const nBis = sk.nachtfensterBis?.wert;
  const hatNVon = typeof nVon === "string";
  const hatNBis = typeof nBis === "string";
  if (hatNVon !== hatNBis) {
    add({
      code: "NACHTFENSTER_UNVOLLSTAENDIG",
      schwere: "fehler",
      pfad: "schichtKorridore.nachtfensterVon",
      text: "Nachtfenster-Beginn und -Ende müssen gemeinsam gepflegt oder beide null sein.",
      ebenen: [rwEbene],
      vorrang: "pruefung_erforderlich",
      rechtsgrundlage: "ArbZG § 2 Abs. 3",
      erklaerung: "Ohne vollständiges Nachtfenster gilt der gesetzliche Rahmen (23:00–06:00 Uhr nach § 2 Abs. 3 ArbZG).",
    });
  } else if (hatNVon && hatNBis && nVon === nBis) {
    add({
      code: "NACHTFENSTER_LEER",
      schwere: "fehler",
      pfad: "schichtKorridore.nachtfensterVon",
      text: `Nachtfenster-Beginn und -Ende sind identisch (${nVon}).`,
      ebenen: [rwEbene],
      vorrang: "pruefung_erforderlich",
      rechtsgrundlage: "ArbZG § 2 Abs. 3",
      erklaerung: "Ein leeres Nachtfenster ist ungültig; es gilt weiterhin der gesetzliche Rahmen nach § 2 Abs. 3 ArbZG.",
    });
  }
  if (typeof maxS === "number" && maxS > ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden && maxS <= ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
    add({
      code: "SCHICHT_AUSGLEICH_HINWEIS",
      schwere: "hinweis",
      pfad: "schichtKorridore.betrieblichMaxSchichtStunden",
      text: `Bei mehr als ${ARBZG_HARTE_GRENZEN.maxWerktagOhneAusgleichStunden} h je Werktag ist der Ausgleich auf 8 h im Durchschnitt innerhalb von 6 Kalendermonaten bzw. 24 Wochen sicherzustellen (§ 3 Satz 2 ArbZG).`,
      ebenen: ["gesetzlich", rwEbene],
      vorrang: "gesetzlich",
      rechtsgrundlage: "ArbZG § 3 Satz 2",
      erklaerung: "Verlängerung über 8 h bis 10 h täglich ist nur zusammen mit dem zwingenden gesetzlichen Durchschnittsausgleich zulässig.",
    });
  }
  const optOut = sk.optOutMaxWochenstunden?.wert;
  if (typeof optOut === "number" && optOut > 48) {
    add({
      code: "OPTOUT_EINWILLIGUNG_HINWEIS",
      schwere: "hinweis",
      pfad: "schichtKorridore.optOutMaxWochenstunden",
      text: `Eine Opt-out-Obergrenze über 48 h/Woche (${optOut} h) erfordert eine tarifliche Grundlage und schriftliche Einwilligung (§ 7 Abs. 2a ArbZG).`,
      ebenen: ["gesetzlich", rwEbene],
      vorrang: "gesetzlich",
      rechtsgrundlage: "ArbZG § 7 Abs. 2a",
      erklaerung: "Ohne wirksame Tariföffnung und schriftliche Einzel-Einwilligung sperrt die gesetzliche 48-Stunden-Grenze (§ 7 Abs. 8 ArbZG).",
    });
  }

  if (istObjekt(regelwerk.zuschlaege)) {
    for (const [k, z] of Object.entries(regelwerk.zuschlaege)) {
      if (!istObjekt(z)) continue;
      const zVon = z.zeitraumVon;
      const zBis = z.zeitraumBis;
      if (typeof zVon === "string" && typeof zBis === "string" && zVon === zBis) {
        add({
          code: "ZUSCHLAG_ZEITRAUM_LEER",
          schwere: "fehler",
          pfad: `zuschlaege.${k}`,
          text: `Zuschlag „${k}“: Zeitraum-Beginn und -Ende sind identisch (${zVon}).`,
          ebenen: [rwEbene],
          vorrang: "pruefung_erforderlich",
          rechtsgrundlage: z.fundstelle || null,
          erklaerung: "Ein Zuschlagszeitraum mit identischem Beginn und Ende deckt keine Zeitspanne ab und muss korrigiert werden.",
        });
      } else if ((typeof zVon === "string") !== (typeof zBis === "string")) {
        add({
          code: "ZUSCHLAG_ZEITRAUM_UNVOLLSTAENDIG",
          schwere: "hinweis",
          pfad: `zuschlaege.${k}`,
          text: `Zuschlag „${k}“: Bitte Beginn und Ende des Zeitraums vollständig angeben.`,
          ebenen: [rwEbene],
          vorrang: "pruefung_erforderlich",
          rechtsgrundlage: z.fundstelle || null,
          erklaerung: "Unvollständige Zuschlagsfenster werden nicht aktiv angewendet, bis Beginn und Ende gepflegt sind.",
        });
      }
    }
  }

  const pr = istObjekt(regelwerk.pausenUndRuhezeit) ? regelwerk.pausenUndRuhezeit : {};
  const bp6 = pr.betrieblichePauseAb6hMinuten?.wert;
  const bp9 = pr.betrieblichePauseAb9hMinuten?.wert;
  if (typeof bp6 === "number" && typeof bp9 === "number" && bp9 < bp6) {
    add({
      code: "PAUSEN_REIHENFOLGE",
      schwere: "fehler",
      pfad: "pausenUndRuhezeit",
      text: `Betriebliche Pause ab 9 h (${bp9} min) ist kürzer als die Pause ab 6 h (${bp6} min).`,
      ebenen: ["gesetzlich", "betrieblich"],
      vorrang: "gesetzlich",
      rechtsgrundlage: "ArbZG § 4 Satz 1",
      erklaerung: "Die Pause ab 9 Stunden darf weder die gesetzliche Mindestpause (45 min) noch die Pause ab 6 Stunden unterschreiten.",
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
        add({
          code: "BEREITSCHAFT_BAND_UNGUELTIG",
          schwere: "fehler",
          pfad: `bereitschaftsdienstStufen.${s.stufe}`,
          text: `Stufe ${s.stufe}: Einsatzanteil-Untergrenze (${von} %) ist größer als Obergrenze (${bis} %).`,
          ebenen: [rwEbene],
          vorrang: "pruefung_erforderlich",
          rechtsgrundlage: "Tarifliche Bereitschaftsdienst-Anlage",
          erklaerung: "Die Einsatzanteil-Grenzen einer Bereitschaftsdienststufe müssen aufsteigend geordnet sein.",
        });
      }
      for (const b of bereiche) {
        if (von < b.bis && b.von < bis) {
          add({
            code: "BEREITSCHAFT_UEBERLAPPUNG",
            schwere: "fehler",
            pfad: `bereitschaftsdienstStufen.${s.stufe}`,
            text: `Einsatzanteil-Bereich der Stufe ${s.stufe} überlappt mit Stufe ${b.stufe}.`,
            ebenen: [rwEbene],
            vorrang: "pruefung_erforderlich",
            rechtsgrundlage: "Tarifliche Bereitschaftsdienst-Anlage",
            erklaerung: "Überlappende Stufen lassen keine eindeutige Zuordnung zu; bestehende Betriebsstufen bleiben unverändert.",
          });
        }
      }
      bereiche.push({ stufe: s.stufe, von, bis });
    } else if ((typeof von === "number") !== (typeof bis === "number")) {
      add({
        code: "BEREITSCHAFT_BAND_UNVOLLSTAENDIG",
        schwere: "hinweis",
        pfad: `bereitschaftsdienstStufen.${s.stufe}`,
        text: `Stufe ${s.stufe}: Bitte Unter- und Obergrenze des Einsatzanteils gemeinsam pflegen.`,
        ebenen: [rwEbene],
        vorrang: "pruefung_erforderlich",
        rechtsgrundlage: "Tarifliche Bereitschaftsdienst-Anlage",
        erklaerung: "Unvollständige Stufenbänder bleiben reine Schablone und wirken nicht.",
      });
    }
    if (typeof fak === "number") {
      if (vorherFaktor !== null && fak < vorherFaktor) {
        add({
          code: "BEREITSCHAFT_FAKTOR_REIHENFOLGE",
          schwere: "fehler",
          pfad: `bereitschaftsdienstStufen.${s.stufe}.bewertungsFaktor`,
          text: `Bewertungsfaktor der Stufe ${s.stufe} (${fak}) ist kleiner als der der vorherigen Stufe (${vorherFaktor}).`,
          ebenen: [rwEbene],
          vorrang: "pruefung_erforderlich",
          rechtsgrundlage: "Tarifliche Bereitschaftsdienst-Anlage",
          erklaerung: "Höhere Bereitschaftsdienststufen dürfen keinen niedrigeren Anrechnungsfaktor als niedrigere Stufen tragen.",
        });
      }
      vorherFaktor = fak;
    }
  }

  /* Feld-Geltungszeitraum vs. Regelwerk-Geltungszeitraum */
  const rwAb = regelwerkGueltigAb(regelwerk);
  const rwBis = regelwerkGueltigBis(regelwerk);
  if (rwAb || rwBis) {
    const pruefeFeldGeltung = (pfadPraefix, gruppe) => {
      if (!istObjekt(gruppe)) return;
      for (const [k, f] of Object.entries(gruppe)) {
        if (!istObjekt(f) || f.quelle === QUELLE_GESETZ) continue;
        const fAb = tagGueltig(f.gueltigAb) ? f.gueltigAb : null;
        const fBis = tagGueltig(f.gueltigBis) ? f.gueltigBis : null;
        if (!fAb && !fBis) continue;
        const { gueltigAb: effAb, gueltigBis: effBis } = effektiverZeitraum(regelwerk, f);
        if (effAb && effBis && effAb > effBis) {
          add({
            code: "FELD_GELTUNG_AUSSERHALB_REGELWERK",
            schwere: "hinweis",
            pfad: `${pfadPraefix}.${k}`,
            text: `Feld „${pfadPraefix}.${k}“ (${fAb || "offen"}..${fBis || "offen"}) überschneidet sich nicht mit dem Regelwerk-Zeitraum (${rwAb || "offen"}..${rwBis || "offen"}).`,
            ebenen: [rwEbene, "betrieblich"],
            vorrang: "gesetzlich",
            rechtsgrundlage: "Stichtagsgeltung",
            erklaerung: "Da die Geltungszeiträume disjunkt sind, kommt das Feld nicht zur Anwendung; es gelten die gesetzlichen ArbZG-Grenzen.",
          });
        }
      }
    };
    pruefeFeldGeltung("zuschlaege", regelwerk.zuschlaege);
    pruefeFeldGeltung("schichtKorridore", regelwerk.schichtKorridore);
    pruefeFeldGeltung("pausenUndRuhezeit", regelwerk.pausenUndRuhezeit);
    pruefeFeldGeltung("rufbereitschaft", regelwerk.rufbereitschaft);
    pruefeFeldGeltung("ausgleich", regelwerk.ausgleich);
    if (Array.isArray(regelwerk.bereitschaftsdienstStufen)) {
      for (const s of regelwerk.bereitschaftsdienstStufen) {
        if (!istObjekt(s)) continue;
        pruefeFeldGeltung(`bereitschaftsdienstStufen.${String(s.stufe || "?")}`, s);
      }
    }
    if (istObjekt(regelwerk.qualifikationS34a) && istObjekt(regelwerk.qualifikationS34a.pruefungAktivieren)) {
      pruefeFeldGeltung("qualifikationS34a", { pruefungAktivieren: regelwerk.qualifikationS34a.pruefungAktivieren });
    }
  }

  /* Stichtagsprüfung (z. B. Jahreswechsel 2026 -> 2027) */
  const stichtag = istObjekt(opt) && typeof opt.stichtag === "string" ? opt.stichtag : null;
  if (stichtag && tagGueltig(stichtag)) {
    const g = regelwerkGeltungAmStichtag(regelwerk, stichtag);
    if (g.status === "abgelaufen") {
      add({
        code: "REGELWERK_STICHTAG_ABGELAUFEN",
        schwere: "hinweis",
        pfad: "gueltigBis",
        text: g.grund,
        ebenen: ["gesetzlich", rwEbene],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG §§ 3–5, § 11",
        erklaerung: "Abgelaufene Tarif- oder Betriebsregelwerke werden nicht stillschweigend verlängert; zwingende gesetzliche ArbZG-Grenzen gelten unbefristet fort.",
      });
    } else if (g.status === "noch_nicht_gueltig") {
      add({
        code: "REGELWERK_STICHTAG_ZUKUNFT",
        schwere: "hinweis",
        pfad: "gueltigAb",
        text: g.grund,
        ebenen: ["gesetzlich", rwEbene],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG §§ 3–5, § 11",
        erklaerung: "Zukünftige Fassungen wirken erst ab ihrem Gültig-ab-Datum; vorher gelten nur die gesetzlichen ArbZG-Grenzen bzw. eine laufende Vorgängerfassung.",
      });
    }
  }

  /* Konfliktabgleich mit bestehendem Betrieb (nur lesend, nie überschreibend). */
  if (istObjekt(mandant)) {
    const einst = istObjekt(mandant.einstellungen) ? mandant.einstellungen : {};
    const pausenM = istObjekt(einst.pausen) ? einst.pausen : {};

    if (typeof einst.ruhezeit === "number" && einst.ruhezeit < ARBZG_HARTE_GRENZEN.ruhezeitMinStunden) {
      add({
        code: "MANDANT_RUHEZEIT_UNTER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.ruhezeit",
        text: `Gespeicherte Betriebsruhezeit (${einst.ruhezeit} h) unterschreitet § 5 Abs. 1 ArbZG (${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h).`,
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG § 5 Abs. 1",
        erklaerung: `Zwingendes Gesetz hat Vorrang: wirksam sind mindestens ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h Ruhezeit — die niedrigere Betriebseinstellung (${einst.ruhezeit} h) wird durch ArbZG überlagert.`,
      });
    }
    if (typeof einst.maxTagesstunden === "number" && einst.maxTagesstunden > ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden) {
      add({
        code: "MANDANT_MAX_TAG_UEBER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.maxTagesstunden",
        text: `Gespeicherte tägliche Höchstarbeitszeit (${einst.maxTagesstunden} h) überschreitet § 3 Satz 2 ArbZG (${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h).`,
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG § 3 Satz 2",
        erklaerung: `Zwingendes Gesetz hat Vorrang: höchstens ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h werktäglich (mit Ausgleich) — die höhere Betriebseinstellung ist nicht wirksam.`,
      });
    }
    if (typeof pausenM.ab6h === "number" && pausenM.ab6h < ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten) {
      add({
        code: "MANDANT_PAUSE_6H_UNTER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.pausen.ab6h",
        text: `Gespeicherte Betriebspause ab 6 h (${pausenM.ab6h} min) unterschreitet § 4 Satz 1 ArbZG (${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min).`,
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG § 4 Satz 1",
        erklaerung: `Zwingendes Gesetz hat Vorrang: mindestens ${ARBZG_HARTE_GRENZEN.pauseAb6hMinMinuten} min Pause ab 6 Stunden Arbeitszeit.`,
      });
    }
    if (typeof pausenM.ab9h === "number" && pausenM.ab9h < ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten) {
      add({
        code: "MANDANT_PAUSE_9H_UNTER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.pausen.ab9h",
        text: `Gespeicherte Betriebspause ab 9 h (${pausenM.ab9h} min) unterschreitet § 4 Satz 1 ArbZG (${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min).`,
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG § 4 Satz 1",
        erklaerung: `Zwingendes Gesetz hat Vorrang: mindestens ${ARBZG_HARTE_GRENZEN.pauseAb9hMinMinuten} min Pause ab 9 Stunden Arbeitszeit.`,
      });
    }
    if (typeof einst.ausgleichWochen === "number" && einst.ausgleichWochen > ARBZG_HARTE_GRENZEN.ausgleichWochenMax) {
      add({
        code: "MANDANT_AUSGLEICH_UEBER_GESETZ",
        schwere: "fehler",
        pfad: "mandant.einstellungen.ausgleichWochen",
        text: `Gespeicherter Ausgleichszeitraum (${einst.ausgleichWochen} Wochen) überschreitet § 3 Satz 2 ArbZG (${ARBZG_HARTE_GRENZEN.ausgleichWochenMax} Wochen).`,
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "gesetzlich",
        rechtsgrundlage: "ArbZG § 3 Satz 2",
        erklaerung: `Zwingendes Gesetz hat Vorrang: höchstens ${ARBZG_HARTE_GRENZEN.ausgleichWochenMax} Wochen (bzw. 6 Kalendermonate) Ausgleichszeitraum.`,
      });
    }

    /* Tarif-/Regelwerk vs. bestehende Betriebseinstellungen (Günstigkeitsprinzip / kein stilles Überschreiben) */
    const rwRuhe = pr.betrieblicheRuhezeitStunden?.wert;
    if (typeof rwRuhe === "number" && typeof einst.ruhezeit === "number" && einst.ruhezeit >= ARBZG_HARTE_GRENZEN.ruhezeitMinStunden && rwRuhe !== einst.ruhezeit) {
      const strenger = rwRuhe > einst.ruhezeit ? `Regelwerk (${rwRuhe} h)` : `Betriebseinstellung (${einst.ruhezeit} h)`;
      add({
        code: "MANDANT_RUHEZEIT_ABWEICHUNG",
        schwere: "hinweis",
        pfad: "pausenUndRuhezeit.betrieblicheRuhezeitStunden",
        text: `Ruhezeit im Regelwerk (${rwRuhe} h) weicht von der Betriebseinstellung (${einst.ruhezeit} h) ab.`,
        ebenen: [rwEbene, "betrieblich"],
        vorrang: "strengere_regel",
        rechtsgrundlage: "Günstigkeitsprinzip (§ 4 Abs. 3 TVG / ArbZG § 5)",
        erklaerung: `Schutzstärker ist ${strenger}. Die bestehende Betriebseinstellung wird nicht automatisch überschrieben; gesetzliche Untergrenze bleibt ${ARBZG_HARTE_GRENZEN.ruhezeitMinStunden} h.`,
      });
    }
    if (typeof maxS === "number" && typeof einst.maxTagesstunden === "number" && einst.maxTagesstunden <= ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden && maxS !== einst.maxTagesstunden) {
      const strenger = maxS < einst.maxTagesstunden ? `Regelwerk (${maxS} h)` : `Betriebseinstellung (${einst.maxTagesstunden} h)`;
      add({
        code: "MANDANT_SCHICHTDAUER_ABWEICHUNG",
        schwere: "hinweis",
        pfad: "schichtKorridore.betrieblichMaxSchichtStunden",
        text: `Höchstschichtdauer im Regelwerk (${maxS} h) weicht von der Betriebseinstellung (${einst.maxTagesstunden} h) ab.`,
        ebenen: [rwEbene, "betrieblich"],
        vorrang: "strengere_regel",
        rechtsgrundlage: "Günstigkeitsprinzip / ArbZG § 3",
        erklaerung: `Strenger ist ${strenger}. Bestehende Betriebseinstellungen werden niemals still überschrieben; gesetzliche Obergrenze bleibt ${ARBZG_HARTE_GRENZEN.maxWerktagMitAusgleichStunden} h.`,
      });
    }
    const rwWoche = sk.wochenstunden?.wert;
    if (typeof rwWoche === "number" && typeof einst.wochenstunden === "number" && rwWoche !== einst.wochenstunden) {
      add({
        code: "MANDANT_WOCHENSTUNDEN_ABWEICHUNG",
        schwere: "hinweis",
        pfad: "schichtKorridore.wochenstunden",
        text: `Wochenarbeitszeit im Regelwerk (${rwWoche} h) weicht von der Betriebseinstellung (${einst.wochenstunden} h) ab.`,
        ebenen: [rwEbene, "betrieblich"],
        vorrang: "bestand_geschuetzt",
        rechtsgrundlage: "Tarifvertrag / Betriebsvereinbarung",
        erklaerung: "Die im Betrieb gespeicherte Wochenarbeitszeit bleibt unberührt, bis die Leitung sie bewusst anpasst.",
      });
    }
    if (typeof nVon === "string" && typeof nBis === "string" && typeof einst.nachtVon === "string" && typeof einst.nachtBis === "string"
      && (nVon !== einst.nachtVon || nBis !== einst.nachtBis)) {
      add({
        code: "MANDANT_NACHTFENSTER_ABWEICHUNG",
        schwere: "hinweis",
        pfad: "schichtKorridore.nachtfensterVon",
        text: `Nachtfenster im Regelwerk (${nVon}–${nBis}) weicht von der Betriebseinstellung (${einst.nachtVon}–${einst.nachtBis}) ab.`,
        ebenen: [rwEbene, "betrieblich"],
        vorrang: "bestand_geschuetzt",
        rechtsgrundlage: "Tarifvertrag / ArbZG § 2 Abs. 3",
        erklaerung: "Abweichende tarifliche Nachtfenster überschreiben das gespeicherte Betriebsnachtfenster nicht automatisch; gesetzlicher Mindestrahmen ist 23:00–06:00 Uhr.",
      });
    }
    const rwNachtFolge = sk.maxNachtschichtenFolge?.wert;
    if (typeof rwNachtFolge === "number" && typeof einst.maxNachtFolge === "number" && einst.maxNachtFolge > 0 && rwNachtFolge !== einst.maxNachtFolge) {
      const strenger = rwNachtFolge < einst.maxNachtFolge ? `Regelwerk (${rwNachtFolge})` : `Betriebseinstellung (${einst.maxNachtFolge})`;
      add({
        code: "MANDANT_NACHTFOLGE_ABWEICHUNG",
        schwere: "hinweis",
        pfad: "schichtKorridore.maxNachtschichtenFolge",
        text: `Max. Nachtschichtfolge im Regelwerk (${rwNachtFolge}) weicht von der Betriebseinstellung (${einst.maxNachtFolge}) ab.`,
        ebenen: [rwEbene, "betrieblich"],
        vorrang: "strengere_regel",
        rechtsgrundlage: "ArbZG § 6 Abs. 1 / Betriebsvereinbarung",
        erklaerung: `Strenger ist ${strenger}; die bestehende Betriebseinstellung wird nicht automatisch überschrieben.`,
      });
    }
    if (Array.isArray(mandant.pakete) && mandant.pakete.length > 0 && Array.isArray(regelwerk.branchen) && regelwerk.branchen.length > 0) {
      const gebuchteZ5 = new Set(mandant.pakete.map(normPaketId).filter((p) => AKTIVE_Z5_BRANCHENPAKETE.includes(p)));
      const rwBranchen = regelwerk.branchen.map(normPaketId);
      if (gebuchteZ5.size > 0 && !rwBranchen.some((b) => gebuchteZ5.has(b))) {
        add({
          code: "REGELWERK_BRANCHE_ABWEICHUNG",
          schwere: "hinweis",
          pfad: "branchen",
          text: `Branchenzuordnung des Regelwerks (${regelwerk.branchen.join(", ")}) weicht von den gebuchten Betriebspaketen (${[...gebuchteZ5].join(", ")}) ab.`,
          ebenen: [rwEbene, "betrieblich"],
          vorrang: "bestand_geschuetzt",
          rechtsgrundlage: "Branchenpaket-Isolation",
          erklaerung: "Fremde Branchenregelwerke greifen nicht automatisch auf anders gebuchte Betriebspakete über; bitte Zuordnung prüfen.",
        });
      }
    }
    if (regelwerk.familie === "bdsw" && regelwerk.qualifikationS34a?.pruefungAktivieren?.wert === true && einst.s34a?.aktiv !== true) {
      add({
        code: "MANDANT_S34A_INAKTIV",
        schwere: "hinweis",
        pfad: "mandant.einstellungen.s34a.aktiv",
        text: "Im Regelwerk ist die § 34a GewO-Prüfung vorgesehen, im Betrieb aber noch nicht aktiviert.",
        ebenen: ["gesetzlich", "betrieblich"],
        vorrang: "pruefung_erforderlich",
        rechtsgrundlage: "§ 34a GewO",
        erklaerung: "Das Regelwerk aktiviert die betriebliche § 34a-Prüfung nicht stillschweigend; die Leitung schaltet sie gesondert im Betrieb frei.",
      });
    }
    if (regelwerk.familie === "avr-diakonie" && Array.isArray(mandant.bereitschaftStufen) && mandant.bereitschaftStufen.length > 0) {
      add({
        code: "MANDANT_BEREITSCHAFT_SCHABLONE",
        schwere: "hinweis",
        pfad: "mandant.bereitschaftStufen",
        text: "Der Betrieb führt bereits aktive Bereitschaftsstufen — die AVR-Schablone überschreibt diese niemals.",
        ebenen: ["tariflich", "betrieblich"],
        vorrang: "bestand_geschuetzt",
        rechtsgrundlage: "AVR Diakonie (Schablonenschutz)",
        erklaerung: "Aktive Bereitschaftsstufen eines Betriebs genießen Bestandsschutz und werden durch Regelwerksvorlagen niemals überschrieben.",
      });
    }
  }
  return konflikte;
}

/**
 * Erzeugt eine vollständige, personenfreie Konflikterklärung zwischen gesetzlichen
 * (ArbZG), tariflichen (BDSW/AVR Diakonie) und betrieblichen Regeln (Mandant).
 * @param {any} regelwerk
 * @param {any} [mandant]
 * @param {{ stichtag?: string | null }} [opt]
 */
export function erklaereRegelwerkKonflikte(regelwerk, mandant = null, { stichtag = null } = {}) {
  const val = validiereBranchenregelwerk(regelwerk);
  const geltung = regelwerkGeltungAmStichtag(regelwerk, stichtag);
  const basisKonflikte = erkenneRegelwerkKonflikte(regelwerk, mandant, { stichtag });
  const rwEbene = istObjekt(regelwerk) && regelwerk.familie === "gesetzlich" ? "betrieblich" : "tariflich";

  const arbzgKonflikte = val.arbzgVerstoesse.map((text, idx) => ({
    code: `ARBZG_GRENZE_VERLETZT_${idx + 1}`,
    schwere: /** @type {"fehler"} */ ("fehler"),
    pfad: "arbzg",
    text,
    ebenen: ["gesetzlich", rwEbene],
    vorrang: "gesetzlich",
    rechtsgrundlage: "ArbZG §§ 3–5, § 11",
    erklaerung: "Zwingendes Bundesrecht (ArbZG) hat absoluten Vorrang und kann weder durch Tarifvorlagen noch durch betriebliche Regelungen abgeschwächt werden.",
  }));

  const alle = [...arbzgKonflikte, ...basisKonflikte];
  const kritisch = alle.filter((k) => k.schwere === "fehler").length;
  const hinweise = alle.length - kritisch;
  /** @type {Record<string, number>} */
  const nachVorrang = {};
  for (const k of alle) {
    nachVorrang[k.vorrang] = (nachVorrang[k.vorrang] || 0) + 1;
  }
  const zusammenfassung = alle.length === 0
    ? "Keine Konflikte zwischen gesetzlichen (ArbZG), tariflichen und betrieblichen Vorgaben erkannt."
    : `${alle.length} Konflikt(e) erkannt (${kritisch} kritisch, ${hinweise} Hinweis(e)). Rangfolge: Gesetz (ArbZG, nicht abschwächbar) vor Tarif und betrieblicher Festlegung.`;

  return {
    rangfolge: Object.freeze(["gesetzlich", "tariflich", "betrieblich"]),
    stichtag: stichtag ?? null,
    geltung,
    gesamt: alle.length,
    kritisch,
    hinweise,
    nachVorrang,
    konflikte: alle,
    zusammenfassung,
  };
}

const istGesetzOderArbzgQuelle = (q) => typeof q === "string" && (q === QUELLE_GESETZ || /\barbzg\b/i.test(q));
const betrieblicheQuelle = (feld) => (vollText(feld?.quelle) && !istGesetzOderArbzgQuelle(feld.quelle) ? feld.quelle.trim() : QUELLE_BETRIEBLICH);
const betrieblicheFundstelle = (feld) => (vollText(feld?.fundstelle) ? feld.fundstelle.trim() : null);

/**
 * Erzeugt Regelobjekte kompatibel zu `server/lib/regelbaukasten-erweitert.mjs`.
 * Gesetzliche ArbZG-Grenzen (§§ 3–5 und § 11) sind immer aktiv (`verified`, `recht`);
 * betriebliche Zusatzwerte sind vorläufig (`provisional`, höchstens `hinweis`) und dürfen
 * niemals in die sperrenden `-ARBZG-*`-Regeln eingerechnet werden.
 * Hinweis: Die kalenderübergreifende Vollprüfung nach § 11 ArbZG (Ersatzruhetage,
 * Jahres-Sonntagsbilanz) erfolgt über `server/lib/regelwerk.mjs` (`ersatzruhetage`,
 * `FREIE_SONNTAGE_MIN`, `ERSATZ_TAGE_SONNTAG`, `ERSATZ_TAGE_FEIERTAG`).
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
    {
      id: `${idPraefix}-ARBZG-ERSATZRUHETAG-SONNTAG`,
      bezeichnung: "Ersatzruhetag für Sonntagsbeschäftigung",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 3 Satz 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Ersatzruhetag Sonntag in Tagen", hoechstens: ARBZG_HARTE_GRENZEN.ersatzruhetagSonntagTage },
    },
    {
      id: `${idPraefix}-ARBZG-ERSATZRUHETAG-FEIERTAG`,
      bezeichnung: "Ersatzruhetag für Feiertagsbeschäftigung",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 3 Satz 2",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Ersatzruhetag Feiertag in Wochen", hoechstens: ARBZG_HARTE_GRENZEN.ersatzruhetagFeiertagWochen },
    },
    {
      id: `${idPraefix}-ARBZG-SONNTAGE-FREI`,
      bezeichnung: "Beschäftigungsfreie Sonntage im Jahr",
      typ: "grenzregel",
      ebene: "bund",
      quelle: "ArbZG",
      fundstelle: "§ 11 Abs. 1",
      gueltigAb: null,
      gueltigBis: null,
      pruefstatus: "verified",
      hoechsteStufe: "recht",
      folge: "bestaetigung",
      parameter: { groesse: "Beschäftigungsfreie Sonntage im Jahr", mindestens: ARBZG_HARTE_GRENZEN.mindestSonntageFreiImJahr },
    },
  ];

  const betrRuhe = pr.betrieblicheRuhezeitStunden?.wert;
  if (typeof betrRuhe === "number" && Number.isFinite(betrRuhe) && betrRuhe > arbzgRuhe) {
    const z = effektiverZeitraum(rw, pr.betrieblicheRuhezeitStunden);
    regeln.push({
      id: `${idPraefix}-BETRIEB-RUHEZEIT`,
      bezeichnung: "Betriebliche Mindestruhezeit nach Schichtende",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblicheRuhezeitStunden),
      fundstelle: betrieblicheFundstelle(pr.betrieblicheRuhezeitStunden),
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Ruhezeit in Stunden", mindestens: betrRuhe },
    });
  }

  const betrMaxSchicht = sk.betrieblichMaxSchichtStunden?.wert;
  if (typeof betrMaxSchicht === "number" && Number.isFinite(betrMaxSchicht) && betrMaxSchicht > 0 && betrMaxSchicht < arbzgMaxSchicht) {
    const z = effektiverZeitraum(rw, sk.betrieblichMaxSchichtStunden);
    regeln.push({
      id: `${idPraefix}-BETRIEB-SCHICHTDAUER`,
      bezeichnung: "Betriebliche Höchstarbeitszeit je Schicht",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(sk.betrieblichMaxSchichtStunden),
      fundstelle: betrieblicheFundstelle(sk.betrieblichMaxSchichtStunden),
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Schichtdauer in Stunden", hoechstens: betrMaxSchicht },
    });
  }

  const betrPause6h = pr.betrieblichePauseAb6hMinuten?.wert;
  if (typeof betrPause6h === "number" && Number.isFinite(betrPause6h) && betrPause6h > arbzgPause6h) {
    const z = effektiverZeitraum(rw, pr.betrieblichePauseAb6hMinuten);
    regeln.push({
      id: `${idPraefix}-BETRIEB-PAUSE-6H`,
      bezeichnung: "Betriebliche Mindestpause bei mehr als 6 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblichePauseAb6hMinuten),
      fundstelle: betrieblicheFundstelle(pr.betrieblichePauseAb6hMinuten),
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Pause ab 6 h in Minuten", mindestens: betrPause6h },
    });
  }

  const betrPause9h = pr.betrieblichePauseAb9hMinuten?.wert;
  if (typeof betrPause9h === "number" && Number.isFinite(betrPause9h) && betrPause9h > arbzgPause9h) {
    const z = effektiverZeitraum(rw, pr.betrieblichePauseAb9hMinuten);
    regeln.push({
      id: `${idPraefix}-BETRIEB-PAUSE-9H`,
      bezeichnung: "Betriebliche Mindestpause bei mehr als 9 Stunden Arbeitszeit",
      typ: "grenzregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(pr.betrieblichePauseAb9hMinuten),
      fundstelle: betrieblicheFundstelle(pr.betrieblichePauseAb9hMinuten),
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { groesse: "Pause ab 9 h in Minuten", mindestens: betrPause9h },
    });
  }

  if (typeof sk.maxNachtschichtenFolge?.wert === "number" && Number.isInteger(sk.maxNachtschichtenFolge.wert) && sk.maxNachtschichtenFolge.wert >= 1) {
    const z = effektiverZeitraum(rw, sk.maxNachtschichtenFolge);
    regeln.push({
      id: `${idPraefix}-NACHTFOLGE`,
      bezeichnung: "Höchstzahl aufeinanderfolgender Nachtschichten",
      typ: "musterregel",
      ebene: "betrieb",
      quelle: betrieblicheQuelle(sk.maxNachtschichtenFolge),
      fundstelle: betrieblicheFundstelle(sk.maxNachtschichtenFolge),
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { art: "hoechstensFolge", klassen: ["N"], max: sk.maxNachtschichtenFolge.wert, danachFrei: 0, frei: "frei" },
    });
  }

  if (rw.familie === "bdsw" && rw.qualifikationS34a?.pruefungAktivieren?.wert === true) {
    const z = effektiverZeitraum(rw, rw.qualifikationS34a.pruefungAktivieren);
    regeln.push({
      id: `${idPraefix}-S34A-NACHWEIS`,
      bezeichnung: "Nachweis für bewachungspflichtige Einsätze nach § 34a GewO",
      typ: "besetzungsregel",
      ebene: "bund",
      quelle: "GewO",
      fundstelle: "§ 34a",
      gueltigAb: z.gueltigAb,
      gueltigBis: z.gueltigBis,
      pruefstatus: "provisional",
      hoechsteStufe: "hinweis",
      folge: "keine",
      parameter: { anforderungen: [{ art: "anzahlMit", merkmal: "s34a_nachweis", min: 1 }] },
    });
  }

  return regeln;
}

/**
 * Ermittelt alle gepflegten betrieblichen Felder (wert !== null, quelle === QUELLE_BETRIEBLICH)
 * ohne Fundstelle sowie offene LRV-Nachweise bei gesetzten § 113c-Richtwerten.
 * @param {any} regelwerk
 * @returns {string[]}
 */
export function felderOhneFundstelleAuflisten(regelwerk) {
  const fehlend = [];
  if (!istObjekt(regelwerk)) return fehlend;
  const pruefeGruppe = (pfadPraefix, gruppe) => {
    if (!istObjekt(gruppe)) return;
    for (const [k, f] of Object.entries(gruppe)) {
      if (istObjekt(f) && "wert" in f && "quelle" in f && f.quelle === QUELLE_BETRIEBLICH && f.wert !== null && !feldHatNachweis(f)) {
        fehlend.push(`${pfadPraefix}.${k}`);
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
    if (f.quelle === QUELLE_BETRIEBLICH && f.wert !== null && !feldHatNachweis(f)) {
      fehlend.push("qualifikationS34a.pruefungAktivieren");
    }
  }
  const pb = regelwerk.pflegePersonalbemessungS113c;
  if (istObjekt(pb) && pb.anwendbar !== false && (!pb.versorgungsform || pb.versorgungsform === "vollstationaer")) {
    const hatKundenWert = !pebemAnhaltswerteOffen(pb.anhaltswerte) || pb.fachkraftAnteilZiel !== null;
    if (hatKundenWert && (!vollText(pb.fundstelle) || pb.fundstelle === PEBEM_STANDARD_VERSIONEN[0].fundstelle)) {
      fehlend.push("pflegePersonalbemessungS113c.fundstelle");
    }
    if (hatKundenWert && !tagGueltig(pb.stand)) {
      fehlend.push("pflegePersonalbemessungS113c.stand");
    }
  }
  return fehlend;
}

/**
 * Technische Bereitschaftsprüfung für die dynamische Freigabe von `REGELREGISTER_WIRKSAM`
 * sowie die kundenseitige Selbstaktivierung je Regelgruppe (ohne persönliche Betreiberfreigabe
 * je Kunde). Fail-closed: Ohne `regelregisterWirksam`, bei aktivem Not-Aus, ohne
 * `ankerVorhanden === true`, bei Validierungsfehlern oder ungültigem Stichtagszeitraum bleibt
 * `bereitZurAktivierung === false`. Keine node:*-Importe (client- und serverfähig).
 * @param {any} regelwerk
 * @param {{ regelregisterWirksam?: boolean, notAus?: boolean, ankerVorhanden?: boolean, stichtag?: string | null, heute?: string | null }} [opt]
 */
export function regelwerkFreigabeBereitschaft(regelwerk, {
  regelregisterWirksam = undefined,
  notAus = undefined,
  ankerVorhanden = false,
  stichtag = null,
  heute = null,
} = {}) {
  const spiegel = regelregisterSpiegelStatus();
  const notAusAktiv = notAus === true || spiegel.notAus === true;
  const wirksam = notAusAktiv
    ? false
    : (regelregisterWirksam !== undefined ? regelregisterWirksam === true : spiegel.wirksam);
  const freigabeQuelle = notAusAktiv
    ? "notaus"
    : (regelregisterWirksam !== undefined ? "explizit" : spiegel.quelle);
  const anker = ankerVorhanden === true;
  const datum = typeof stichtag === "string" ? stichtag : (typeof heute === "string" ? heute : null);
  const offeneInfo = offenePflegefelderZaehlen(regelwerk, { stichtag: datum });
  const wirkung = regelwerkWirkungStatus(regelwerk, { regelregisterWirksam: wirksam, notAus: notAusAktiv, stichtag, heute });
  const val = validiereBranchenregelwerk(regelwerk);
  const felderOhneFundstelle = felderOhneFundstelleAuflisten(regelwerk);
  const betrieblichAktivAngefordert = istObjekt(regelwerk) && regelwerk.betrieblichAktiviert === true;
  const betrieblicheAktivierungOk = betrieblicheAktivierungVoraussetzungen(regelwerk);
  const angeforderteGruppen = betrieblichAktivAngefordert && Array.isArray(regelwerk.aktivierteGruppen) && regelwerk.aktivierteGruppen.length > 0
    ? regelwerk.aktivierteGruppen
    : offeneInfo.aktivierbareGruppen;
  const nichtAktivierteAngeforderteGruppen = betrieblichAktivAngefordert && Array.isArray(regelwerk.aktivierteGruppen)
    ? regelwerk.aktivierteGruppen.filter((g) => !offeneInfo.aktivierbareGruppen.includes(g))
    : [];
  const blockierer = [];
  if (notAusAktiv) {
    blockierer.push("Zentrale Übernahme der Tarif- und Branchenregeln ist durch den aktiven Not-Aus gesperrt (noch nicht freigegeben).");
  } else if (!wirksam) {
    blockierer.push("Zentrale Übernahme der Tarif- und Branchenregeln ist derzeit noch nicht freigegeben.");
  }
  if (!anker) blockierer.push("Unabhängige Prüfsicherung (Hash-Anker) des Regelregisters ist noch nicht eingerichtet.");
  if (!val.ok) blockierer.push(`Validierungsfehler vorhanden (${val.fehler.length}).`);
  if (wirkung.geltungStatus === "abgelaufen" || wirkung.geltungStatus === "noch_nicht_gueltig" || wirkung.geltungStatus === "ungueltig" || wirkung.geltungStatus === "stichtag_ungueltig") {
    blockierer.push(`Geltungszeitraum am Stichtag nicht aktiv (${wirkung.geltungStatus}).`);
  }
  if (betrieblicheAktivierungOk) {
    const wirksame = angeforderteGruppen.filter((g) => offeneInfo.aktivierbareGruppen.includes(g));
    if (wirksame.length === 0) {
      blockierer.push(nichtAktivierteAngeforderteGruppen.length > 0
        ? `Angeforderte Regelgruppe(n) noch nicht aktivierbar (${nichtAktivierteAngeforderteGruppen.join(", ")}).`
        : "Keine aktivierbare Regelgruppe vorhanden.");
    }
  } else {
    if (betrieblichAktivAngefordert) {
      if (regelwerk.anwendbarkeitBestaetigt !== true) {
        blockierer.push("Anwendbarkeit des Regelwerks ist noch nicht betrieblich bestätigt.");
      }
      if (!mitbestimmungsgrundlageErfuellt(regelwerk.mitbestimmungsgrundlage)) {
        blockierer.push("Mitbestimmungsgrundlage (BR/MAV oder begründet nicht erforderlich) ist noch nicht dokumentiert.");
      }
    }
    if (wirkung.offeneFelder > 0) blockierer.push(`${wirkung.offeneFelder} Pflegefeld(er) stehen noch offen („noch zu pflegen“).`);
    if (felderOhneFundstelle.length > 0) blockierer.push(`${felderOhneFundstelle.length} gepflegter Wert(e) ohne Fundstelle oder Stand-Datum.`);
    if (regelwerk?.pruefstatus !== "geprueft" || wirkung.grundgeruest) {
      blockierer.push("Regelwerk ist noch als vorläufiges Grundgerüst eingestuft.");
    }
  }
  return {
    bereitZurAktivierung: blockierer.length === 0,
    regelregisterWirksam: wirksam,
    notAusAktiv,
    freigabeQuelle,
    compileTimeSperre: !wirksam,
    ankerVorhanden: anker,
    validierungOk: val.ok,
    geltungStatus: wirkung.geltungStatus,
    grundgeruest: wirkung.grundgeruest,
    offeneFelderAnzahl: wirkung.offeneFelder,
    nichtAnwendbarAnzahl: offeneInfo.nichtAnwendbarAnzahl,
    bewusstNichtVereinbartAnzahl: offeneInfo.bewusstNichtVereinbartAnzahl,
    abgelaufeneAnzahl: offeneInfo.abgelaufeneAnzahl,
    auslaufHinweise: offeneInfo.auslaufHinweise,
    auslaufHinweiseAnzahl: offeneInfo.auslaufHinweiseAnzahl,
    gruppenStatus: offeneInfo.gruppenStatus,
    aktivierbareGruppen: offeneInfo.aktivierbareGruppen,
    gesperrteGruppen: offeneInfo.gesperrteGruppen,
    nichtAktivierteAngeforderteGruppen,
    wirksameGruppen: wirkung.wirksameGruppen,
    teilfreigabeMoeglich: offeneInfo.teilfreigabeMoeglich,
    teilfreigabeAktiv: wirkung.teilfreigabeAktiv,
    betrieblicheAktivierung: betrieblicheAktivierungOk,
    felderOhneFundstelle,
    gesetzlicheWirkung: "hart_arbzg",
    blockierer,
  };
}

/**
 * Bewertet die ehrliche Wirksamkeit eines Branchenregelwerks unter dynamischer
 * Spiegelung des Regelregister-Freigabestatus (Fail-Closed-Standard `false`, Not-Aus
 * erzwingt `false`), des Grundgerüst-Status, der kundenseitigen Selbstaktivierung
 * je Regelgruppe (`betrieblichAktiviert` + `anwendbarkeitBestaetigt` +
 * `mitbestimmungsgrundlage`), der Stichtagsgeltung und offener `noch_ungeklaert`-Felder.
 * Ein fehlender Parameter in einer Regelgruppe oder einem anderen Bundesland blockiert
 * niemals andere aktivierbare Gruppen.
 * @param {any} regelwerk
 * @param {{ regelregisterWirksam?: boolean, notAus?: boolean, stichtag?: string | null, heute?: string | null }} [opt]
 */
export function regelwerkWirkungStatus(regelwerk, {
  regelregisterWirksam = undefined,
  notAus = undefined,
  stichtag = null,
  heute = null,
} = {}) {
  const spiegel = regelregisterSpiegelStatus();
  const notAusAktiv = notAus === true || spiegel.notAus === true;
  const wirksam = notAusAktiv
    ? false
    : (regelregisterWirksam !== undefined ? regelregisterWirksam === true : spiegel.wirksam);
  const freigabeQuelle = notAusAktiv
    ? "notaus"
    : (regelregisterWirksam !== undefined ? "explizit" : spiegel.quelle);
  const datum = typeof stichtag === "string" ? stichtag : (typeof heute === "string" ? heute : null);
  const geltung = regelwerkGeltungAmStichtag(regelwerk, datum);
  const offeneInfo = offenePflegefelderZaehlen(regelwerk, { stichtag: datum });
  const grundgeruest = istRegelwerkGrundgeruest(regelwerk, { stichtag: datum });
  const offene = offeneInfo.anzahl;
  const val = validiereBranchenregelwerk(regelwerk);
  const vollFreigegeben = !grundgeruest && offene === 0 && regelwerk?.pruefstatus === "geprueft";
  const betrieblicheAktivierungOk = betrieblicheAktivierungVoraussetzungen(regelwerk);
  const zielGruppen = betrieblicheAktivierungOk && Array.isArray(regelwerk.aktivierteGruppen) && regelwerk.aktivierteGruppen.length > 0
    ? regelwerk.aktivierteGruppen
    : offeneInfo.aktivierbareGruppen;
  const angeforderteAktivGruppen = betrieblicheAktivierungOk
    ? zielGruppen.filter((g) => offeneInfo.aktivierbareGruppen.includes(g))
    : [];
  const teilAktivierungMoeglich = betrieblicheAktivierungOk && angeforderteAktivGruppen.length > 0;
  const darfProduktivAktivieren = wirksam && geltung.gueltig && val.ok && (vollFreigegeben || teilAktivierungMoeglich);
  const wirksameGruppen = darfProduktivAktivieren
    ? (vollFreigegeben && !betrieblicheAktivierungOk ? offeneInfo.aktivierbareGruppen : angeforderteAktivGruppen)
    : [];
  const teilfreigabeAktiv = darfProduktivAktivieren && (
    offeneInfo.gesperrteGruppen.length > 0
    || (Array.isArray(regelwerk?.aktivierteGruppen) && regelwerk.aktivierteGruppen.some((g) => !wirksameGruppen.includes(g)))
  );
  const tarifWirkung = darfProduktivAktivieren ? "hinweis" : "keine";
  const grund = notAusAktiv
    ? "Der Not-Aus für zentrale Freigaben ist aktiv: Es gelten ausschließlich gesetzliche ArbZG-Unter- und Obergrenzen; alle Tarifwerte bleiben unverändert unwirksam."
    : !wirksam
      ? "Die zentrale Regelprüfung für Tarif- und Branchenwerte ist derzeit noch nicht freigegeben: Es gelten ausschließlich gesetzliche ArbZG-Unter- und Obergrenzen; alle Tarifwerte bleiben unverändert unwirksam."
      : !geltung.gueltig
        ? geltung.grund
        : !val.ok
          ? "Das Regelwerk enthält Validierungsfehler und bleibt nicht produktiv wirksam."
          : darfProduktivAktivieren
            ? (teilfreigabeAktiv
              ? `Teilfreigabe aktiv: ${wirksameGruppen.length} Regelgruppe(n) wirken rein hinweisgebend (${offeneInfo.gesperrteGruppen.length} Gruppe(n) bleiben gesperrt bzw. offen).`
              : (betrieblicheAktivierungOk && !vollFreigegeben
                ? `Betrieblich aktiviert: ${wirksameGruppen.length} Regelgruppe(n) wirken rein hinweisgebend (ohne persönliche Betreiberfreigabe je Kunde).`
                : "Das Regelwerk ist vollständig gepflegt; tarifliche Regeln wirken rein hinweisgebend."))
            : (betrieblicheAktivierungOk
              ? "Keine der angeforderten Regelgruppen ist am Stichtag vollständig und gültig gepflegt; es gelten nur gesetzliche ArbZG-Grenzen."
              : (grundgeruest || offene > 0
                ? `Das Regelwerk ist ein unvollständiges Grundgerüst (${offene} offene Pflegefelder) und bleibt nicht produktiv wirksam.`
                : "Das Regelwerk ist noch nicht produktiv freigegeben; es gelten ausschließlich gesetzliche ArbZG-Grenzen."));
  return {
    regelregisterWirksam: wirksam,
    notAusAktiv,
    freigabeQuelle,
    grundgeruest,
    offeneFelder: offene,
    nichtAnwendbar: offeneInfo.nichtAnwendbarAnzahl,
    bewusstNichtVereinbart: offeneInfo.bewusstNichtVereinbartAnzahl,
    abgelaufeneFelder: offeneInfo.abgelaufeneAnzahl,
    auslaufHinweise: offeneInfo.auslaufHinweise,
    auslaufHinweiseAnzahl: offeneInfo.auslaufHinweiseAnzahl,
    gruppenStatus: offeneInfo.gruppenStatus,
    aktivierbareGruppen: offeneInfo.aktivierbareGruppen,
    gesperrteGruppen: offeneInfo.gesperrteGruppen,
    wirksameGruppen,
    teilfreigabeMoeglich: offeneInfo.teilfreigabeMoeglich,
    teilfreigabeAktiv,
    betrieblicheAktivierung: betrieblicheAktivierungOk,
    geltungStatus: geltung.status,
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
  const istAmbulantPaket = branchen.some((b) => normPaketId(b) === "ambulante_pflege") || pb?.versorgungsform === "ambulant" || pb?.anwendbar === false;
  const istPflegeKontext = rw.familie === "avr-diakonie" || pb !== null || branchen.some((b) => PEBEM_PFLEGE_BRANCHEN.has(normPaketId(b)));

  const einheitBasis = istObjekt(k.einheit) ? { ...k.einheit } : {};
  const einheitForm = einheitBasis.versorgungsform;
  const versorgungsMismatch = istAmbulantPaket
    && einheitForm !== undefined
    && einheitForm !== null
    && einheitForm !== "ambulant";
  if ((einheitForm === undefined || einheitForm === null) && istAmbulantPaket) {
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
  const heute = typeof k.stichtag === "string" ? k.stichtag : (typeof k.heute === "string" ? k.heute : undefined);

  const bewertung = versorgungsMismatch
    ? (() => {
      const fPr = pruefePebemFassung(fassung, { heute });
      const grund = "FN-12: Dieses Regelwerk gilt für ambulante bzw. nicht § 113c-fähige Versorgung — eine vollstationäre oder gemischte Einheit darf nicht gegen dieses Regelwerk bewertet werden.";
      const warnungen = fPr.warnungen.filter((w) => !/Anhaltswerte|Fachkraft-Zielanteil/.test(w));
      warnungen.push(grund);
      return {
        pebemVersion: istObjekt(fassung) && vollText(fassung.version) ? fassung.version.trim() : null,
        stand: istObjekt(fassung) && tagGueltig(fassung.stand) ? fassung.stand : null,
        quelle: istObjekt(fassung) && vollText(fassung.quelle) ? fassung.quelle.trim() : null,
        fundstelle: istObjekt(fassung) && vollText(fassung.fundstelle) ? fassung.fundstelle.trim() : null,
        quellenUrl: istObjekt(fassung) && typeof fassung.quellenUrl === "string" && httpsUrlGueltig(fassung.quellenUrl) ? fassung.quellenUrl : null,
        gueltigVon: istObjekt(fassung) && tagGueltig(fassung.gueltigVon) ? fassung.gueltigVon : null,
        gueltigBis: istObjekt(fassung) && tagGueltig(fassung.gueltigBis) ? fassung.gueltigBis : null,
        geprueftAm: istObjekt(fassung) && isoZeitGueltig(fassung.geprueftAm) ? fassung.geprueftAm : null,
        veraltet: fPr.veraltet,
        pruefstatus: fPr.pruefstatus,
        wirkung: fPr.wirkung,
        sperrt: false,
        ok: fPr.ok,
        zustand: "nicht_anwendbar",
        stufe: "hinweis",
        versorgungsform: typeof einheitForm === "string" ? einheitForm : null,
        grund,
        fehler: fPr.ok ? [] : [...fPr.fehler],
        warnungen,
        kennzahlen: null,
      };
    })()
    : bewertePebemEinheit(einheitBasis, {
      fassung,
      qualifikationen,
      pflegeNiveaus,
      heute,
    });
  const rohLand = typeof fassung?.bundesland === "string" ? fassung.bundesland.trim().toUpperCase() : null;
  const bundesland = rohLand && Object.prototype.hasOwnProperty.call(PEBEM_BUNDESLAENDER_LRV_STATUS, rohLand)
    ? rohLand
    : null;
  const landesrahmenvertrag = bewertung.zustand !== "nicht_anwendbar" && bundesland
    ? PEBEM_BUNDESLAENDER_LRV_STATUS[bundesland]
    : null;
  const hatKundenLrvEingabe = Boolean(
    pb
    && bewertung.zustand !== "nicht_anwendbar"
    && (
      !pebemAnhaltswerteOffen(pb.anhaltswerte)
      || pb.fachkraftAnteilZiel !== null
      || tagGueltig(pb.stand)
      || (vollText(pb.fundstelle) && pb.fundstelle !== PEBEM_STANDARD_VERSIONEN[0].fundstelle)
    ),
  );
  const kundenLrvEingabe = hatKundenLrvEingabe
    ? {
      bundesland,
      quelle: pb.quelle || QUELLE_BETRIEBLICH,
      anhaltswerte: istObjekt(pb.anhaltswerte) ? { ...pb.anhaltswerte } : null,
      fachkraftAnteilZiel: typeof pb.fachkraftAnteilZiel === "number" ? pb.fachkraftAnteilZiel : null,
      fundstelle: vollText(pb.fundstelle) && pb.fundstelle !== PEBEM_STANDARD_VERSIONEN[0].fundstelle ? pb.fundstelle : null,
      stand: tagGueltig(pb.stand) ? pb.stand : null,
      quellenUrl: typeof pb.quellenUrl === "string" && httpsUrlGueltig(pb.quellenUrl) ? pb.quellenUrl : null,
      gueltigVon: tagGueltig(pb.gueltigVon) ? pb.gueltigVon : null,
      gueltigBis: tagGueltig(pb.gueltigBis) ? pb.gueltigBis : null,
      pruefstatus: "vorlaeufig",
      sperrt: false,
    }
    : null;

  return {
    ...bewertung,
    bundesland,
    landesrahmenvertrag,
    kundenLrvEingabe,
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
 *   ersatzruhetagSonntagTage?: number | null,
 *   ersatzruhetagFeiertagWochen?: number | null,
 *   mindestSonntageFreiImJahr?: number | null,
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
  const hatS11Sonntag = Object.prototype.hasOwnProperty.call(k, "ersatzruhetagSonntagTage") && k.ersatzruhetagSonntagTage !== undefined;
  const hatS11Feiertag = Object.prototype.hasOwnProperty.call(k, "ersatzruhetagFeiertagWochen") && k.ersatzruhetagFeiertagWochen !== undefined;
  const hatS11SonntageFrei = Object.prototype.hasOwnProperty.call(k, "mindestSonntageFreiImJahr") && k.mindestSonntageFreiImJahr !== undefined;
  const ersatzruhetagSonntagTage = hatS11Sonntag ? leseZahl("ersatzruhetagSonntagTage", k.ersatzruhetagSonntagTage) : undefined;
  const ersatzruhetagFeiertagWochen = hatS11Feiertag ? leseZahl("ersatzruhetagFeiertagWochen", k.ersatzruhetagFeiertagWochen) : undefined;
  const mindestSonntageFreiImJahr = hatS11SonntageFrei ? leseZahl("mindestSonntageFreiImJahr", k.mindestSonntageFreiImJahr) : undefined;
  const rohDatum = k.stichtag !== undefined && k.stichtag !== null ? k.stichtag : (k.heute !== undefined && k.heute !== null ? k.heute : undefined);
  let datum;
  if (rohDatum !== undefined) {
    if (typeof rohDatum !== "string" || !tagGueltig(rohDatum)) {
      eingabeFehler.push(`stichtag muss ein gültiges Datum (JJJJ-MM-TT) sein (erhalten: ${String(rohDatum)}).`);
      datum = undefined;
    } else {
      datum = rohDatum;
    }
  }
  const konflikteMitDatum = erkenneRegelwerkKonflikte(regelwerk, k.mandant || null, { stichtag: datum ?? null });
  const geltungAmStichtag = regelwerkGeltungAmStichtag(regelwerk, datum ?? null);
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
    [`${idPraefix}-ARBZG-ERSATZRUHETAG-SONNTAG`]: { wert: ersatzruhetagSonntagTage, datum },
    [`${idPraefix}-ARBZG-ERSATZRUHETAG-FEIERTAG`]: { wert: ersatzruhetagFeiertagWochen, datum },
    [`${idPraefix}-ARBZG-SONNTAGE-FREI`]: { wert: mindestSonntageFreiImJahr, datum },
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

  /* § 11 ArbZG-Regeln (Mehrwochen-/Jahreszeitraum) werden hier nur geprüft,
     wenn die entsprechenden Zeitraum-Kennzahlen im Kontext übergeben wurden;
     andernfalls übernimmt server/lib/regelwerk.mjs die kalenderübergreifende Prüfung.
     Bei gesetzten nachtKlassen/frei wird die Musterregel auf den Kontext zugeschnitten. */
  const s11Aktiv = new Map([
    [`${idPraefix}-ARBZG-ERSATZRUHETAG-SONNTAG`, hatS11Sonntag],
    [`${idPraefix}-ARBZG-ERSATZRUHETAG-FEIERTAG`, hatS11Feiertag],
    [`${idPraefix}-ARBZG-SONNTAGE-FREI`, hatS11SonntageFrei],
  ]);
  const angepassteRegeln = regeln
    .filter((r) => !s11Aktiv.has(r.id) || s11Aktiv.get(r.id) === true)
    .map((r) => {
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
    `${idPraefix}-ARBZG-ERSATZRUHETAG-SONNTAG`,
    `${idPraefix}-ARBZG-ERSATZRUHETAG-FEIERTAG`,
    `${idPraefix}-ARBZG-SONNTAGE-FREI`,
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
  const pebemDatum = datum ?? rohDatum;
  const pebemPruefung = pflegeEinheit
    ? pruefePflegePersonalquoteS113c(regelwerk, {
      einheit: pflegeEinheit,
      pebemFassung: k.pebemFassung,
      qualifikationen: k.qualifikationen,
      pflegeNiveaus: k.pflegeNiveaus,
      mandant: k.mandant,
      heute: pebemDatum,
      stichtag: pebemDatum,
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

  const wirkung = regelwerkWirkungStatus(regelwerk, { regelregisterWirksam: k.regelregisterWirksam, stichtag: datum ?? null });
  const pebemFehler = pebemPruefung !== null && !pebemPruefung.ok;
  const hatFehler = !validierung.ok || eingabeFehler.length > 0 || pebemFehler;
  void konflikte;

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
    konflikte: konflikteMitDatum,
    konfliktErklaerung: erklaereRegelwerkKonflikte(regelwerk, k.mandant || null, { stichtag: datum ?? null }),
    geltungAmStichtag,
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
  if (exportiertAm !== null && exportiertAm !== undefined && !isoZeitGueltig(exportiertAm)) {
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
 * Gesetzliche ArbZG-Felder (`quelle === "gesetzlich_arbzg"`) sowie unveränderliche
 * `aenderungsHistorie`-Einträge bleiben unberührt.
 * Im Standardmodus (`bewahreBetriebsStatus: false`, u. a. beim JSON-Import) werden
 * zudem nicht-gesetzliche `parameterStatus`-Werte (außer `abgelaufen`),
 * Bestätigungsmetadaten sowie `betrieblichAktiviert`, `aktivierteGruppen` und
 * `anwendbarkeitBestaetigt` fail-closed zurückgesetzt.
 * Mit `{ bewahreBetriebsStatus: true }` bleiben dokumentierte betriebliche Status
 * und Aktivierungsangaben erhalten; `zentral_geprueft` wird auf nicht-gesetzlichen
 * Feldern dennoch auf `noch_ungeklaert` herabgestuft.
 * @param {any} regelwerk
 * @param {{ bewahreBetriebsStatus?: boolean }} [opt]
 */
export function bereinigeBranchenregelwerkVorlaeufig(regelwerk, { bewahreBetriebsStatus = false } = {}) {
  const bereinigt = tiefKlonen(regelwerk);
  const feldStatusHerabstufen = (node) => {
    if (!istObjekt(node)) return;
    if ("wert" in node && "quelle" in node) {
      if (node.quelle !== QUELLE_GESETZ) {
        if ("pruefstatus" in node) node.pruefstatus = "vorlaeufig";
        if ("parameterStatus" in node) {
          if (!bewahreBetriebsStatus) {
            if (node.parameterStatus !== TARIF_PARAMETER_STATUS.ABGELAUFEN) {
              node.parameterStatus = TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
            }
          } else if (node.parameterStatus === TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT) {
            node.parameterStatus = TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
          }
        }
        if (!bewahreBetriebsStatus) {
          if ("bestaetigtDurch" in node) node.bestaetigtDurch = null;
          if ("bestaetigtRolle" in node) node.bestaetigtRolle = null;
          if ("bestaetigtAm" in node) node.bestaetigtAm = null;
        }
      }
      return;
    }
    if ("pruefstatus" in node && node.quelle !== QUELLE_GESETZ) {
      node.pruefstatus = "vorlaeufig";
    }
    for (const [key, v] of Object.entries(node)) {
      if (key === "aenderungsHistorie") continue;
      if (Array.isArray(v)) for (const e of v) feldStatusHerabstufen(e);
      else if (istObjekt(v)) feldStatusHerabstufen(v);
    }
  };
  feldStatusHerabstufen(bereinigt);
  bereinigt.pruefstatus = "vorlaeufig";
  bereinigt.grundgeruest = true;
  if (!bewahreBetriebsStatus) {
    if ("betrieblichAktiviert" in bereinigt) bereinigt.betrieblichAktiviert = false;
    if ("aktivierteGruppen" in bereinigt) bereinigt.aktivierteGruppen = [];
    if ("anwendbarkeitBestaetigt" in bereinigt) bereinigt.anwendbarkeitBestaetigt = false;
  }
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
  if (roh.exportiertAm !== null && roh.exportiertAm !== undefined && !isoZeitGueltig(roh.exportiertAm)) {
    return { ok: false, code: "ZEITSTEMPEL_UNGUELTIG", fehler: ["exportiertAm muss ein gültiger ISO-Zeitstempel oder null sein."] };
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

function bereinigeHistorieFuerBetriebsrat(historie) {
  if (!Array.isArray(historie)) return [];
  return historie.filter(istObjekt).slice(-MAX_AENDERUNGSHISTORIE).map((h) => {
    const hAus = {};
    for (const hk of ERLAUBTE_HISTORIE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(h, hk)) continue;
      const hv = h[hk];
      if (hk === "zeitpunkt") {
        const monat = typeof hv === "string" ? hv.slice(0, 7) : "";
        hAus.zeitpunkt = MONAT_RE.test(monat) ? monat : null;
      } else if (hk === "aktion") {
        hAus.aktion = typeof hv === "string" && hv.trim().length > 0 && hv.length <= 64 && !enthaeltPersonenmerkmal(hv) ? hv : null;
      } else if (hk === "feld") {
        hAus.feld = typeof hv === "string" && hv.length <= 120 && !enthaeltPersonenmerkmal(hv) ? hv : null;
      } else if (hk === "gruppe") {
        hAus.gruppe = typeof hv === "string" && REGELGRUPPEN_SET.has(hv) ? hv : null;
      } else if (hk === "alterStatus" || hk === "neuerStatus") {
        hAus[hk] = typeof hv === "string" && /** @type {Set<string>} */ (ERLAUBTE_PARAMETER_STATUS).has(hv) ? hv : null;
      } else if (hk === "rolle") {
        hAus.rolle = typeof hv === "string" && ERLAUBTE_ROLLEN_BR.has(hv) ? hv : null;
      } else if (hk === "begruendung") {
        hAus.begruendung = typeof hv === "string" && hv.length <= MAX_BEGRUENDUNG_LAENGE && !enthaeltPersonenmerkmal(hv) ? hv : null;
      } else if (hk === "grundlage") {
        hAus.grundlage = typeof hv === "string" && hv.length <= MAX_GRUNDLAGE_LAENGE && !enthaeltPersonenmerkmal(hv) ? hv : null;
      } else if (hk === "regelVersion") {
        hAus.regelVersion = typeof hv === "string" && hv.length <= MAX_REGEL_VERSION_LAENGE && !enthaeltPersonenmerkmal(hv) ? hv : null;
      }
    }
    return hAus;
  });
}

function bereinigeFeldFuerBetriebsrat(feld) {
  if (!istObjekt(feld)) return null;
  const aus = {};
  const einheit = typeof feld.einheit === "string" && ERLAUBTE_EINHEITEN.has(feld.einheit) ? feld.einheit : null;
  for (const k of ERLAUBTE_FELD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(feld, k)) continue;
    const v = feld[k];
    if (k === "wert") {
      if (v === null) aus.wert = null;
      else if (typeof v === "boolean") aus.wert = einheit === "boolean" || einheit === null ? v : null;
      else if (typeof v === "number") aus.wert = Number.isFinite(v) ? v : null;
      else if (typeof v === "string") aus.wert = einheit === "uhrzeit" && UHRZEIT_RE.test(v) ? v : null;
      else aus.wert = null;
    } else if (k === "einheit") {
      aus.einheit = einheit;
    } else if (k === "quelle") {
      aus.quelle = typeof v === "string" && v.length <= MAX_TEXT_KURZ && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "quellenUrl") {
      aus.quellenUrl = typeof v === "string" && httpsUrlGueltig(v) && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "fundstelle" || k === "bezeichnung" || k === "hinweis") {
      aus[k] = typeof v === "string" && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "zeitraumVon") {
      aus.zeitraumVon = typeof v === "string" && UHRZEIT_RE.test(v) ? v : null;
    } else if (k === "zeitraumBis") {
      aus.zeitraumBis = typeof v === "string" && UHRZEIT_BIS_RE.test(v) ? v : null;
    } else if (k === "gueltigAb" || k === "gueltigBis") {
      aus[k] = tagGueltig(v) ? v : null;
    } else if (k === "hart" || k === "abschwaechbar" || k === "aktiv" || k === "kumulativMitNacht") {
      aus[k] = typeof v === "boolean" ? v : null;
    } else if (k === "pruefstatus") {
      aus.pruefstatus = feld.quelle === QUELLE_GESETZ && ERLAUBTE_FELD_STATUS.has(v) ? v : "vorlaeufig";
    } else if (k === "parameterStatus") {
      if (feld.quelle === QUELLE_GESETZ) {
        aus.parameterStatus = TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT;
      } else if (typeof v === "string" && /** @type {Set<string>} */ (ERLAUBTE_PARAMETER_STATUS).has(v) && v !== TARIF_PARAMETER_STATUS.ZENTRAL_GEPRUEFT) {
        aus.parameterStatus = v;
      } else {
        aus.parameterStatus = TARIF_PARAMETER_STATUS.NOCH_UNGEKLAERT;
      }
    } else if (k === "begruendung") {
      aus.begruendung = typeof v === "string" && v.length <= MAX_BEGRUENDUNG_LAENGE && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "grundlage") {
      aus.grundlage = typeof v === "string" && v.length <= MAX_GRUNDLAGE_LAENGE && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "bestaetigtDurch") {
      /* PII-Schutz: Keine Personen-/Nutzerkennung in der Betriebsratsansicht. */
      aus.bestaetigtDurch = null;
    } else if (k === "bestaetigtRolle") {
      aus.bestaetigtRolle = typeof v === "string" && ERLAUBTE_ROLLEN_BR.has(v) ? v : null;
    } else if (k === "bestaetigtAm") {
      const monat = typeof v === "string" ? v.slice(0, 7) : "";
      aus.bestaetigtAm = MONAT_RE.test(monat) ? monat : null;
    } else if (k === "regelVersion") {
      aus.regelVersion = typeof v === "string" && v.length <= MAX_REGEL_VERSION_LAENGE && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "mandantGeltung") {
      aus.mandantGeltung = typeof v === "string" && MANDANT_GELTUNG_RE.test(v) && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "aenderungsHistorie") {
      aus.aenderungsHistorie = bereinigeHistorieFuerBetriebsrat(v);
    }
  }
  if (aus.quelle !== QUELLE_GESETZ && "pruefstatus" in aus) {
    aus.pruefstatus = "vorlaeufig";
  }
  return aus;
}

function bereinigeFeldGruppeFuerBetriebsrat(gruppe, erlaubteKeys) {
  if (!istObjekt(gruppe)) return {};
  const aus = {};
  for (const k of Object.keys(gruppe)) {
    if (!erlaubteKeys.has(k)) continue;
    const bereinigt = bereinigeFeldFuerBetriebsrat(gruppe[k]);
    if (bereinigt) aus[k] = bereinigt;
  }
  return aus;
}

function bereinigeInneresRegelwerkFuerBetriebsrat(rw) {
  const aus = {};
  for (const k of ERLAUBTE_REGELWERK_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rw, k)) continue;
    const v = rw[k];
    if (k === "schema") {
      aus.schema = v === BRANCHENREGELWERK_SCHEMA ? v : null;
    } else if (k === "schemaVersion") {
      aus.schemaVersion = v === BRANCHENREGELWERK_SCHEMA_VERSION ? v : null;
    } else if (k === "id" || k === "tarifvorlageRef" || k === "vorgaengerId") {
      aus[k] = typeof v === "string" && ID_RE.test(v) && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "familie") {
      aus.familie = typeof v === "string" && FAMILIEN.includes(v) ? v : null;
    } else if (k === "pruefstatus") {
      aus.pruefstatus = "vorlaeufig";
    } else if (k === "grundgeruest") {
      aus.grundgeruest = true;
    } else if (k === "gueltigAb" || k === "gueltigVon" || k === "gueltigBis") {
      aus[k] = tagGueltig(v) ? v : null;
    } else if (k === "geltung") {
      const gAus = {};
      if (istObjekt(v)) {
        for (const gk of ERLAUBTE_GELTUNG_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(v, gk)) continue;
          const gv = v[gk];
          gAus[gk] = gk === "bundesland"
            ? (typeof gv === "string" && BUNDESLAND_CODES.has(gv) ? gv : null)
            : (typeof gv === "string" && gv.length <= MAX_TEXT_KURZ && !enthaeltPersonenmerkmal(gv) ? gv : null);
        }
      }
      aus.geltung = gAus;
    } else if (k === "regionalStruktur") {
      aus.regionalStruktur = Array.isArray(v)
        ? v.filter(istObjekt).map((r) => {
          const rAus = {};
          for (const rk of ERLAUBTE_REGION_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(r, rk)) continue;
            const rv = r[rk];
            if (rk === "code") rAus.code = typeof rv === "string" && BUNDESLAND_CODES.has(rv) ? rv : null;
            else rAus[rk] = typeof rv === "string" && !enthaeltPersonenmerkmal(rv) ? rv : null;
          }
          return rAus;
        })
        : [];
    } else if (k === "anlagenStruktur") {
      aus.anlagenStruktur = Array.isArray(v)
        ? v.filter(istObjekt).map((a) => {
          const aAus = {};
          for (const ak of ERLAUBTE_ANLAGE_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(a, ak)) continue;
            const av = a[ak];
            aAus[ak] = typeof av === "string" && !enthaeltPersonenmerkmal(av) ? av : null;
          }
          return aAus;
        })
        : [];
    } else if (k === "zuschlaege") {
      aus.zuschlaege = bereinigeFeldGruppeFuerBetriebsrat(v, ERLAUBTE_ZUSCHLAG_KEYS);
    } else if (k === "schichtKorridore") {
      aus.schichtKorridore = bereinigeFeldGruppeFuerBetriebsrat(v, ERLAUBTE_SCHICHT_KEYS);
    } else if (k === "pausenUndRuhezeit") {
      aus.pausenUndRuhezeit = bereinigeFeldGruppeFuerBetriebsrat(v, ERLAUBTE_PAUSEN_KEYS);
    } else if (k === "rufbereitschaft") {
      aus.rufbereitschaft = istObjekt(v) ? bereinigeFeldGruppeFuerBetriebsrat(v, ERLAUBTE_RUFBEREITSCHAFT_KEYS) : null;
    } else if (k === "ausgleich") {
      aus.ausgleich = bereinigeFeldGruppeFuerBetriebsrat(v, ERLAUBTE_AUSGLEICH_KEYS);
    } else if (k === "bereitschaftsdienstStufen") {
      aus.bereitschaftsdienstStufen = Array.isArray(v)
        ? v.filter(istObjekt).map((s) => {
          const sAus = {};
          for (const sk of ERLAUBTE_BEREITSCHAFT_KEYS) {
            if (!Object.prototype.hasOwnProperty.call(s, sk)) continue;
            if (sk === "einsatzanteilVonProzent" || sk === "einsatzanteilBisProzent" || sk === "bewertungsFaktor") {
              sAus[sk] = bereinigeFeldFuerBetriebsrat(s[sk]);
            } else {
              sAus[sk] = typeof s[sk] === "string" && !enthaeltPersonenmerkmal(s[sk]) ? s[sk] : null;
            }
          }
          return sAus;
        })
        : [];
    } else if (k === "qualifikationS34a") {
      if (istObjekt(v)) {
        const qAus = {};
        for (const qk of ERLAUBTE_S34A_SCHLUESSEL) {
          if (!Object.prototype.hasOwnProperty.call(v, qk)) continue;
          if (qk === "pruefungAktivieren") {
            qAus[qk] = bereinigeFeldFuerBetriebsrat(v[qk]);
          } else if (qk === "arten" && istObjekt(v.arten)) {
            const artAus = {};
            for (const ak of ERLAUBTE_S34A_ARTEN_SCHLUESSEL) {
              if (!Object.prototype.hasOwnProperty.call(v.arten, ak)) continue;
              const av = v.arten[ak];
              artAus[ak] = typeof av === "string" && av.length <= MAX_TEXT_KURZ && !enthaeltPersonenmerkmal(av) ? av : null;
            }
            qAus.arten = artAus;
          } else if (qk === "marken" && Array.isArray(v.marken)) {
            qAus.marken = v.marken.filter((t) => typeof t === "string" && S34A_MARKEN_SET.has(t));
          } else if ((qk === "sachkundeTaetigkeiten" || qk === "zusatzQualifikationen") && Array.isArray(v[qk])) {
            qAus[qk] = v[qk].filter((t) => typeof t === "string" && !enthaeltPersonenmerkmal(t));
          }
        }
        aus.qualifikationS34a = qAus;
      } else {
        aus.qualifikationS34a = null;
      }
    } else if (k === "pflegePersonalbemessungS113c") {
      if (istObjekt(v)) {
        const pbAus = {};
        for (const pk of ERLAUBTE_PEBEM_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(v, pk)) continue;
          const pv = v[pk];
          if (pk === "anhaltswerte") {
            if (istObjekt(pv)) {
              const ahAus = {};
              for (const ak of ERLAUBTE_PEBEM_ANHALTSWERTE_SCHLUESSEL) {
                if (Object.prototype.hasOwnProperty.call(pv, ak) && typeof pv[ak] === "number" && Number.isFinite(pv[ak]) && pv[ak] >= 0) {
                  ahAus[ak] = pv[ak];
                }
              }
              pbAus.anhaltswerte = Object.keys(ahAus).length > 0 ? ahAus : null;
            } else {
              pbAus.anhaltswerte = null;
            }
          } else if (pk === "fachkraftAnteilZiel") {
            pbAus.fachkraftAnteilZiel = typeof pv === "number" && Number.isFinite(pv) && pv >= 0 && pv <= 1 ? pv : null;
          } else if (pk === "versorgungsform") {
            pbAus.versorgungsform = typeof pv === "string" && ERLAUBTE_PEBEM_VERSORGUNG.has(pv) ? pv : null;
          } else if (pk === "anwendbar") {
            pbAus.anwendbar = typeof pv === "boolean" ? pv : null;
          } else if (pk === "sperrt") {
            pbAus.sperrt = false;
          } else if (pk === "pruefstatus") {
            pbAus.pruefstatus = "vorlaeufig";
          } else if (pk === "quellenUrl") {
            pbAus.quellenUrl = typeof pv === "string" && httpsUrlGueltig(pv) && !enthaeltPersonenmerkmal(pv) ? pv : null;
          } else if (pk === "stand" || pk === "gueltigVon" || pk === "gueltigBis") {
            pbAus[pk] = tagGueltig(pv) ? pv : null;
          } else if (pk === "geprueftAm") {
            pbAus.geprueftAm = tagGueltig(pv) || isoZeitGueltig(pv) ? pv : null;
          } else if (pk === "pebemVersion" || pk === "quelle" || pk === "fundstelle" || pk === "hinweis") {
            pbAus[pk] = typeof pv === "string" && !enthaeltPersonenmerkmal(pv) ? pv : null;
          }
        }
        pbAus.pruefstatus = "vorlaeufig";
        aus.pflegePersonalbemessungS113c = pbAus;
      } else {
        aus.pflegePersonalbemessungS113c = null;
      }
    } else if (k === "hinweise" || k === "offeneFreigaben") {
      aus[k] = Array.isArray(v)
        ? v.filter((t) => typeof t === "string" && !enthaeltPersonenmerkmal(t))
        : [];
    } else if (k === "name" || k === "version" || k === "vorgaengerVersion") {
      aus[k] = typeof v === "string" && !enthaeltPersonenmerkmal(v) ? v : null;
    } else if (k === "branchen") {
      aus.branchen = Array.isArray(v)
        ? v.filter((t) => typeof t === "string" && !enthaeltPersonenmerkmal(t))
        : [];
    } else if (k === "betrieblichAktiviert" || k === "anwendbarkeitBestaetigt") {
      aus[k] = typeof v === "boolean" ? v : false;
    } else if (k === "aktivierteGruppen") {
      aus.aktivierteGruppen = Array.isArray(v)
        ? [...new Set(v.filter((g) => typeof g === "string" && REGELGRUPPEN_SET.has(g)))]
        : [];
    } else if (k === "mitbestimmungsgrundlage") {
      if (istObjekt(v)) {
        const mbAus = {};
        for (const mk of ERLAUBTE_MITBESTIMMUNG_KEYS) {
          if (!Object.prototype.hasOwnProperty.call(v, mk)) continue;
          const mv = v[mk];
          if (mk === "status") {
            mbAus.status = typeof mv === "string" && ERLAUBTE_MITBESTIMMUNG_STATUS.has(mv) ? mv : "offen";
          } else if (mk === "datum") {
            mbAus.datum = tagGueltig(mv) ? mv : null;
          } else if (mk === "hinweis") {
            mbAus.hinweis = typeof mv === "string" && mv.length <= MAX_BEGRUENDUNG_LAENGE && !enthaeltPersonenmerkmal(mv) ? mv : null;
          } else {
            mbAus[mk] = typeof mv === "string" && mv.length <= MAX_GRUNDLAGE_LAENGE && !enthaeltPersonenmerkmal(mv) ? mv : null;
          }
        }
        aus.mitbestimmungsgrundlage = mbAus;
      } else {
        aus.mitbestimmungsgrundlage = null;
      }
    } else if (k === "tarifGrundlageDoku") {
      if (istObjekt(v) && typeof v.gebunden === "boolean") {
        const tbAus = { gebunden: v.gebunden };
        if (v.gebunden) {
          if (Object.prototype.hasOwnProperty.call(v, "art")) {
            tbAus.art = typeof v.art === "string" && ERLAUBTE_TARIFGRUNDLAGE_DOKU_ARTEN.has(v.art) ? v.art : null;
          }
          for (const tk of ["bezeichnung", "fundstelle"]) {
            if (Object.prototype.hasOwnProperty.call(v, tk)) {
              tbAus[tk] = typeof v[tk] === "string" && v[tk].length <= 200 && !enthaeltPersonenmerkmal(v[tk]) ? v[tk] : null;
            }
          }
          if (Object.prototype.hasOwnProperty.call(v, "tarifgebiet")) {
            tbAus.tarifgebiet = typeof v.tarifgebiet === "string" && v.tarifgebiet.length <= MAX_TEXT_KURZ && !enthaeltPersonenmerkmal(v.tarifgebiet) ? v.tarifgebiet : null;
          }
          if (Object.prototype.hasOwnProperty.call(v, "gueltigVon")) {
            tbAus.gueltigVon = tagGueltig(v.gueltigVon) ? v.gueltigVon : null;
          }
          if (Object.prototype.hasOwnProperty.call(v, "gueltigBis")) {
            tbAus.gueltigBis = tagGueltig(v.gueltigBis) ? v.gueltigBis : null;
          }
        }
        aus.tarifGrundlageDoku = tbAus;
      } else {
        aus.tarifGrundlageDoku = null;
      }
    } else if (k === "aenderungsHistorie") {
      aus.aenderungsHistorie = bereinigeHistorieFuerBetriebsrat(v);
    }
  }
  return bereinigeBranchenregelwerkVorlaeufig(aus, { bewahreBetriebsStatus: true });
}

/**
 * Strenge, personenfreie Positivliste eines gespeicherten Regelwerk-Eintrags
 * für die Betriebsratsansicht (entfernt unbekannte Schlüssel auf allen Ebenen
 * sowie eventuelle Fremd-/Personenmetadaten).
 * @param {any} eintrag
 */
export function bereinigeBranchenregelwerkFuerBetriebsrat(eintrag) {
  if (!istObjekt(eintrag)) return null;
  const rw = istObjekt(eintrag.regelwerk) ? eintrag.regelwerk : null;
  if (!rw) return null;
  const bereinigtRw = bereinigeInneresRegelwerkFuerBetriebsrat(rw);
  const rolleClean = typeof eintrag.geaendertDurchRolle === "string" && ERLAUBTE_ROLLEN_BR.has(eintrag.geaendertDurchRolle)
    ? eintrag.geaendertDurchRolle
    : null;
  const idClean = typeof eintrag.id === "string" && ID_RE.test(eintrag.id) && !enthaeltPersonenmerkmal(eintrag.id)
    ? eintrag.id
    : (typeof bereinigtRw.id === "string" ? bereinigtRw.id : null);
  const familieClean = typeof eintrag.familie === "string" && FAMILIEN.includes(eintrag.familie)
    ? eintrag.familie
    : (typeof bereinigtRw.familie === "string" ? bereinigtRw.familie : null);
  const monatRaw = typeof eintrag.gespeichertAm === "string" ? eintrag.gespeichertAm.slice(0, 7) : "";
  const gespeichertAmClean = MONAT_RE.test(monatRaw) ? monatRaw : null;
  const nameRaw = typeof eintrag.name === "string" ? eintrag.name : bereinigtRw.name;
  return {
    id: idClean,
    familie: familieClean,
    name: typeof nameRaw === "string" && !enthaeltPersonenmerkmal(nameRaw) ? nameRaw : null,
    version: typeof bereinigtRw.version === "string" ? bereinigtRw.version : null,
    gueltigAb: regelwerkGueltigAb(bereinigtRw),
    gueltigBis: regelwerkGueltigBis(bereinigtRw),
    pruefstatus: "vorlaeufig",
    pruefsumme: berechneRegelwerkPruefsumme(bereinigtRw),
    gespeichertAm: gespeichertAmClean,
    geaendertDurchRolle: rolleClean,
    regelwerk: bereinigtRw,
  };
}

/** Kompakte, personenfreie Zusammenfassung eines Branchenregelwerks. */
export function regelwerkZusammenfassung(regelwerk, opt = {}) {
  const offene = offenePflegefelderZaehlen(regelwerk, opt);
  const grundgeruest = istRegelwerkGrundgeruest(regelwerk, opt);
  const wirkung = regelwerkWirkungStatus(regelwerk, opt);
  const rawStatus = regelwerk?.pruefstatus;
  const pruefstatus = ERLAUBTE_PRUEFSTATUS.has(rawStatus) && !grundgeruest ? rawStatus : "vorlaeufig";
  return {
    id: regelwerk?.id || null,
    familie: regelwerk?.familie || null,
    name: regelwerk?.name || null,
    version: typeof regelwerk?.version === "string" ? regelwerk.version : null,
    gueltigAb: regelwerkGueltigAb(regelwerk),
    gueltigBis: regelwerkGueltigBis(regelwerk),
    geltungStatus: wirkung.geltungStatus,
    pruefstatus,
    grundgeruest,
    regelregisterWirksam: wirkung.regelregisterWirksam,
    tarifWirkung: wirkung.tarifWirkung,
    darfProduktivAktivieren: wirkung.darfProduktivAktivieren,
    betrieblichAktiviert: regelwerk?.betrieblichAktiviert === true,
    betrieblicheAktivierung: wirkung.betrieblicheAktivierung,
    wirksameGruppen: wirkung.wirksameGruppen,
    aktivierbareGruppen: offene.aktivierbareGruppen,
    gesperrteGruppen: offene.gesperrteGruppen,
    teilfreigabeMoeglich: offene.teilfreigabeMoeglich,
    teilfreigabeAktiv: wirkung.teilfreigabeAktiv,
    bundesland: regelwerk?.geltung?.bundesland || null,
    regionalverband: regelwerk?.geltung?.regionalverband || null,
    offenePflegefelderAnzahl: offene.anzahl,
    nichtAnwendbarAnzahl: offene.nichtAnwendbarAnzahl,
    bewusstNichtVereinbartAnzahl: offene.bewusstNichtVereinbartAnzahl,
    abgelaufeneAnzahl: offene.abgelaufeneAnzahl,
    auslaufHinweiseAnzahl: offene.auslaufHinweiseAnzahl,
    pruefsumme: istObjekt(regelwerk) ? berechneRegelwerkPruefsumme(regelwerk) : null,
  };
}
