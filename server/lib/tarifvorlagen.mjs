/* ==========================================================================
   TARIFVORLAGEN — Versionierte Vorlagen-Gerüste (BDSW, AVR Diakonie, Basis)

   Rein, client- und serverfähig (kein node:crypto, keine Ablage, keine Uhr:
   Stichtag kommt über `heute` herein).

   Grundsätze:
     - Keine erfundenen Tarifwerte: fehlende Prozentsätze, Beträge oder
       tarifliche Kenngrößen bleiben ausdrücklich `null` (berechnungsart
       "unbekannt") und werden niemals stillschweigend gesetzt oder geschätzt.
     - Prüfstatus kommt ausschließlich über `server/lib/regelstatus.mjs`
       (Vorgabe fail-closed: "vorlaeufig").
     - ArbZG §§ 3–5 sind harte Untergrenzen: keine Vorlage darf Ruhezeit
       (< 11 h), Pausen (< 30 min ab 6 h / < 45 min ab 9 h), Tageshöchstzeit
       (> 10 h) oder Ausgleichszeitraum (> 24 Wochen) absenken.
     - Bereitschaftsstufen sind reine Schablonen und überschreiben niemals
       aktive Stufen eines Betriebs.
     - Monatsabschluss-Schutz: keine rückwirkende Anwendung in abgeschlossene
       Monate (`monatAbgeschlossen` / `monatsabschluss`).
     - Append-only `historie[]` mit SHA-256-Snapshot-Hash und Vorgängerlink.
   ========================================================================== */
import { kanonischerStatus, regelWirkung, zeitpunktIso } from "./regelstatus.mjs";
import { monatAbgeschlossen, monatVon, ABSCHLUSS_FELD } from "./monatsabschluss-stand.mjs";
import { sha256Hex } from "./monatsabschluss.mjs";
import { ZUSCHLAGSARTEN } from "./zuschlagsbasis.mjs";
import { zuschlagsregelnFehler } from "./zuschlagsregeln.mjs";
import { AKTIVE_BRANCHEN_Z5 } from "./branchenkatalog.mjs";
import { AVR_QUELLEN_STAND } from "./tarifdaten/avr-diakonie-quellen-2026-2027.mjs";
import { BDSW_RECHERCHE_STAND } from "./tarifdaten/bdsw-quellen-2026-2027.mjs";
import { BRANCHEN_REGELN_25_STAND } from "./tarifdaten/branchen-regeln-25-2026-2027.mjs";
import { PEBEM_QUELLEN_STAND } from "./tarifdaten/pflege-pebem-quellen-2026-2027.mjs";

export {
  AVR_QUELLEN_STAND,
  EPISTEMISCHE_STATUS as AVR_EPISTEMISCHE_STATUS,
  AVR_MVG_EKD_REFERENZ,
  AVR_DD_ANLAGEN_KATALOG,
  AVR_TARIFVORLAGE_ABWEICHUNGEN,
  AVR_REGIONEN,
  avrDiakonieFuerRegion,
  avrOffeneDokumente,
} from "./tarifdaten/avr-diakonie-quellen-2026-2027.mjs";

export {
  BDSW_QUELLEN_SCHEMA,
  BDSW_QUELLEN_VERSION,
  BDSW_RECHERCHE_STAND,
  BDSW_FUNKTIONS_ID,
  EPISTEMISCHE_MARKER as BDSW_EPISTEMISCHE_MARKER,
  BDSW_BUNDESLAENDER_CODES,
  BDSW_BUNDESGESETZE,
  BDSW_LAENDER_QUELLEN,
  bdswQuellenFuerLand,
  bdswOffeneDokumente,
  bdswZusammenfassungJeLand,
  bdswValidiereQuellenbestand,
} from "./tarifdaten/bdsw-quellen-2026-2027.mjs";

export {
  BRANCHEN_REGELN_25_SCHEMA,
  BRANCHEN_REGELN_25_SCHEMA_VERSION,
  BRANCHEN_REGELN_25_VERSION,
  BRANCHEN_REGELN_25_STAND,
  AKTIVE_Z5_BRANCHENPAKETE_8,
  EPISTEMISCHE_MARKER as BRANCHEN_REGELN_25_EPISTEMISCHE_MARKER,
  SECHS_FELD_META_SCHLUESSEL,
  ACHT_FELD_BETREIBERPAKET_SCHLUESSEL,
  NICHT_OEFFENTLICHE_DOKUMENTE_6FELD,
  GESETZLICHE_BASISWERTE_2026_2027,
  REGELN_BRANCHEN_AUDIT_25,
  Z5_PAKETE_AUDIT_8,
  BETREIBERPAKET_PB35_REST_8FELD,
  holeGesetzlichenWertAmStichtag,
  regelnFuerPaket,
  auditZusammenfassung,
  pruefeBranchenRegeln25Stand,
} from "./tarifdaten/branchen-regeln-25-2026-2027.mjs";

export {
  PEBEM_QUELLEN_STAND,
  PEBEM_EPISTEMISCHE_MARKER,
  PEBEM_BUNDESLAND_CODES,
  PEBEM_RECHTSQUELLEN_2026_2027,
  PEBEM_QUALIFIKATIONSSTUFEN,
  PEBEM_BUNDESANHALTSWERTE_S113C,
  PEBEM_S113C_ABSATZ_UEBERSICHT,
  PEBEM_S43B_ABGRENZUNG,
  PEBEM_AMBULANT_FN12_ABGRENZUNG,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_BUNDESVERSIONEN_2026_2027,
  PEBEM_INACCESSIBLE_DOKUMENTE,
  PEBEM_BETREIBERPAKET_OFFEN,
} from "./tarifdaten/pflege-pebem-quellen-2026-2027.mjs";

export const TARIFDATEN_QUELLEN_STAND = Object.freeze({
  avrDiakonie: AVR_QUELLEN_STAND,
  bdsw: BDSW_RECHERCHE_STAND,
  branchenRegeln25: BRANCHEN_REGELN_25_STAND,
  pebem: PEBEM_QUELLEN_STAND,
});

export { AKTIVE_BRANCHEN_Z5 };
export const TARIF_FAMILIEN = Object.freeze(["bdsw", "avr-diakonie", "tvoed", "avr-caritas", "gesetzlich"]);
export const BERECHNUNGSARTEN = Object.freeze(["prozent", "festbetrag_je_std", "unbekannt"]);
export const BEZUGSBASEN = Object.freeze(["stundenlohn", "anlage9_104pct", "anlage9_ueberstundenentgelt", "lg1_stundenlohn", "unbekannt"]);
export const GELTUNG_FELDER = Object.freeze(["bundesland", "tarifgebiet", "traeger", "anlage", "regionalverband"]);
export const GRUNDGERUEST_LABEL = "Grundgerüst (Tarifwerte kundenspezifisch / nach Verifizierung einzutragen)";
export const UNBESTIMMT_WERT_LABEL = "unbestimmt / amtliche Fassung ausstehend";
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const MAX_PRUEF_TIEFE = 16;
const MAX_PRUEF_KNOTEN = 2000;

/**
 * Ehrlicher Tarifvorlagen-Status für alle 8 aktiven Z5-Branchenpakete.
 * Unbestätigte rechtliche/tarifliche Werte bleiben überall strikt `null` (`grundgeruest: true`).
 */
export const BRANCHEN_TARIFVORLAGEN_STATUS = Object.freeze({
  sicherheit: Object.freeze({
    tarifFamilien: Object.freeze(["bdsw"]),
    geruestId: "bdsw-sicherheit-geruest",
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "BDSW-Vorlagen-Gerüst vorhanden; regionale Tarifwerte bleiben null bis zur Primärquellenfreigabe.",
  }),
  werk_objektschutz: Object.freeze({
    tarifFamilien: Object.freeze(["bdsw"]),
    geruestId: "bdsw-sicherheit-geruest",
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "BDSW-Vorlagen-Gerüst gilt als Strukturrahmen; konkrete Werkschutz-Tarifwerte bleiben null.",
  }),
  pflege: Object.freeze({
    tarifFamilien: Object.freeze(["avr-diakonie"]),
    geruestId: "avr-diakonie-geruest",
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "AVR-Diakonie-Vorlagen-Gerüst vorhanden; Regionalverband/Anlage und Werte bleiben null.",
  }),
  klinik: Object.freeze({
    tarifFamilien: Object.freeze(["avr-diakonie"]),
    geruestId: "avr-diakonie-geruest",
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "AVR-Diakonie-Vorlagen-Gerüst vorhanden; Anlagen- und Bereitschaftsfaktoren bleiben null.",
  }),
  ambulante_pflege: Object.freeze({
    tarifFamilien: Object.freeze(["avr-diakonie"]),
    geruestId: "avr-diakonie-geruest",
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "AVR-Diakonie-Vorlagen-Gerüst gilt als Strukturrahmen; ambulante Tarifwerte bleiben null.",
  }),
  industrie: Object.freeze({
    tarifFamilien: Object.freeze([]),
    geruestId: null,
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "Kein Tarifgerüst im System hinterlegt — Tarifwerte und betriebliche Grenzen bleiben vollständig null / betrieblich zu pflegen.",
  }),
  logistik: Object.freeze({
    tarifFamilien: Object.freeze([]),
    geruestId: null,
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "Kein Tarifgerüst im System hinterlegt — Tarifwerte und betriebliche Grenzen bleiben vollständig null / betrieblich zu pflegen.",
  }),
  komplexe_wechselschicht: Object.freeze({
    tarifFamilien: Object.freeze([]),
    geruestId: null,
    wertStatus: "unbestimmt_null",
    grundgeruest: true,
    hinweis: "Kein Tarifgerüst im System hinterlegt — Tarifwerte und betriebliche Grenzen bleiben vollständig null / betrieblich zu pflegen.",
  }),
});

const PFLICHT_EINSTELLUNGEN = Object.freeze(["wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtVon", "nachtBis"]);
const PROVENIENZ_FELDER = Object.freeze(["pruefstatus", "quelle", "fundstelle", "quellenUrl", "gueltigAb", "gueltigBis", "geprueftAm"]);

const NULL_HASH = "0".repeat(64);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const STAND_MUSTER = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
const ZEIT_BIS = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const voll = (s) => typeof s === "string" && s.trim().length > 0;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const standGueltig = (s) => typeof s === "string" && STAND_MUSTER.test(s) && (s.length === 7 || tagGueltig(s));
const monatOderTagGueltig = (w) => typeof w === "string" && (MONAT.test(w) || tagGueltig(w));
const urlOk = (u) => u === null || (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u));

/** Friert ein Objekt bzw. Array rekursiv ein (rein, für unveränderliche Regeldaten). */
function tiefFrieren(x) {
  if (!x || typeof x !== "object") return x;
  if (Array.isArray(x)) {
    for (const e of x) tiefFrieren(e);
  } else {
    for (const v of Object.values(x)) tiefFrieren(v);
  }
  return Object.freeze(x);
}

function hatEigeneProvenienz(obj) {
  return istObjekt(obj) && PROVENIENZ_FELDER.some((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function vorlageGueltigAb(vorlage) {
  if (!istObjekt(vorlage)) return null;
  const hatVon = vorlage.gueltigVon !== undefined;
  const hatAb = vorlage.gueltigAb !== undefined;
  if (hatVon && hatAb && vorlage.gueltigVon !== vorlage.gueltigAb) return null;
  return hatVon ? (vorlage.gueltigVon ?? null) : (vorlage.gueltigAb ?? null);
}

function effektiverVorlagenStatus(vorlage, heute) {
  if (!istObjekt(vorlage)) return "vorlaeufig";
  if (heute !== undefined && heute !== null && !tagGueltig(heute)) return "vorlaeufig";
  return kanonischerStatus({
    pruefstatus: vorlage.pruefstatus,
    quelle: vorlage.quelle,
    fundstelle: vorlage.fundstelle,
    version: vorlage.version,
    gueltigAb: vorlageGueltigAb(vorlage),
    gueltigBis: vorlage.gueltigBis,
    geprueftAm: vorlage.geprueftAm,
  }, { herkunft: "kanonisch", heute });
}

function effektiverTeilStatus(teil, vorlage, heute) {
  if (heute !== undefined && heute !== null && !tagGueltig(heute)) return "vorlaeufig";
  if (hatEigeneProvenienz(teil)) {
    const fassung = teil.version !== undefined
      ? teil.version
      : (teil.fassung !== undefined ? teil.fassung : vorlage?.version);
    return kanonischerStatus({
      pruefstatus: teil.pruefstatus,
      quelle: teil.quelle,
      fundstelle: teil.fundstelle,
      version: fassung,
      gueltigAb: teil.gueltigAb !== undefined ? teil.gueltigAb : teil.gueltigVon,
      gueltigBis: teil.gueltigBis,
      geprueftAm: teil.geprueftAm,
    }, { herkunft: "kanonisch", heute });
  }
  return effektiverVorlagenStatus(vorlage, heute);
}

function hatGefaehrlichenSchluessel(wurzel) {
  let knoten = 0;
  const gesehen = new WeakSet();
  const lauf = (node, tiefe) => {
    if (!node || typeof node !== "object") return null;
    if (gesehen.has(node)) return "Zyklische Objektstruktur ist nicht zulässig.";
    knoten += 1;
    if (knoten > MAX_PRUEF_KNOTEN) return `Vorlage überschreitet ${MAX_PRUEF_KNOTEN} Knoten.`;
    if (tiefe > MAX_PRUEF_TIEFE) return `Vorlage überschreitet die Schachtelungstiefe ${MAX_PRUEF_TIEFE}.`;
    gesehen.add(node);
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const f = lauf(node[i], tiefe + 1);
        if (f) return f;
      }
      return null;
    }
    for (const key of Object.getOwnPropertyNames(node)) {
      if (VERBOTENE_SCHLUESSEL.has(key)) return `Verbotener Schlüssel „${key}“ erkannt.`;
      const f = lauf(node[key], tiefe + 1);
      if (f) return f;
    }
    return null;
  };
  return lauf(wurzel, 0);
}

/**
 * Ist die Vorlage ein unvollständiges bzw. noch vorläufiges Grundgerüst?
 * Liefert fail-closed `true`, sobald mindestens eine Bedingung zutrifft:
 *   - explizit `grundgeruest: true` oder Wurzel-`pruefstatus !== "geprueft"`
 *   - fehlende Pflicht-`geltung` (BDSW: bundesland/tarifgebiet; AVR Diakonie: regionalverband/anlage)
 *   - offene `null`/`undefined`-Pflichtwerte in `einstellungenVorlage`, `pausenVorlage`,
 *     `zuschlagssaetze[].wert` oder `bereitschaftsVorlage[].faktor`
 *   - mindestens eine Teilregel (`zuschlagssaetze`, `bereitschaftsVorlage`, `einstellungsProvenienz`,
 *     `entgeltrunde`, `arbeitszeitOeffnung`) besitzt keinen kanonischen Status `"geprueft"` am Stichtag.
 * @param {any} vorlage
 * @param {{ heute?: string }} [opt]
 */
export function istGrundgeruest(vorlage, { heute } = {}) {
  if (!istObjekt(vorlage)) return true;
  if (vorlage.grundgeruest === true) return true;
  if (vorlage.grundgeruest !== undefined && typeof vorlage.grundgeruest !== "boolean") return true;
  if (effektiverVorlagenStatus(vorlage, heute) !== "geprueft") return true;
  if (!istObjekt(vorlage.geltung)) return true;
  if (vorlage.familie === "bdsw" && (!voll(vorlage.geltung.bundesland) || !voll(vorlage.geltung.tarifgebiet))) return true;
  if (vorlage.familie === "avr-diakonie" && (!voll(vorlage.geltung.regionalverband) || !voll(vorlage.geltung.anlage))) return true;
  const ev = istObjekt(vorlage.einstellungenVorlage) ? vorlage.einstellungenVorlage : {};
  for (const k of PFLICHT_EINSTELLUNGEN) {
    const val = ev[k];
    if (val === null || val === undefined) return true;
    if (k === "nachtVon" || k === "nachtBis") {
      if (typeof val !== "string" || !ZEIT.test(val)) return true;
    } else if (typeof val !== "number" || !Number.isFinite(val)) {
      return true;
    }
  }
  if (typeof ev.nachtVon === "string" && typeof ev.nachtBis === "string") {
    if (ev.nachtVon === ev.nachtBis) return true;
  } else {
    return true;
  }
  const pv = istObjekt(vorlage.pausenVorlage) ? vorlage.pausenVorlage : {};
  if (typeof pv.ab6h !== "number" || !Number.isFinite(pv.ab6h) || typeof pv.ab9h !== "number" || !Number.isFinite(pv.ab9h)) return true;
  if (!Array.isArray(vorlage.zuschlagssaetze)) return true;
  if (vorlage.zuschlagssaetze.some((z) => {
    if (!istObjekt(z) || z.berechnungsart === "unbekannt" || typeof z.wert !== "number" || !Number.isFinite(z.wert) || effektiverTeilStatus(z, vorlage, heute) !== "geprueft") return true;
    const hatVon = z.zeitraumVon !== undefined && z.zeitraumVon !== null;
    const hatBis = z.zeitraumBis !== undefined && z.zeitraumBis !== null;
    if (hatVon !== hatBis) return true;
    if (hatVon && z.zeitraumVon === z.zeitraumBis) return true;
    return false;
  })) return true;
  if (!Array.isArray(vorlage.bereitschaftsVorlage)) return true;
  if (vorlage.bereitschaftsVorlage.some((b) => !istObjekt(b) || typeof b.faktor !== "number" || !Number.isFinite(b.faktor) || effektiverTeilStatus(b, vorlage, heute) !== "geprueft")) return true;
  if (istObjekt(vorlage.einstellungsProvenienz) && Object.values(vorlage.einstellungsProvenienz).some((p) => !istObjekt(p) || effektiverTeilStatus(p, vorlage, heute) !== "geprueft")) return true;
  if (istObjekt(vorlage.entgeltrunde) && effektiverTeilStatus(vorlage.entgeltrunde, vorlage, heute) !== "geprueft") return true;
  if (istObjekt(vorlage.arbeitszeitOeffnung) && effektiverTeilStatus(vorlage.arbeitszeitOeffnung, vorlage, heute) !== "geprueft") return true;
  if (Array.isArray(vorlage.offeneFreigaben) && vorlage.offeneFreigaben.length > 0) return true;
  return false;
}

/** Gesetzliche Schranken nach ArbZG §§ 3–5 (nicht unterschreitbar durch Vorlagen). */
export const ARBZG_UNTERGRENZE = Object.freeze({
  ruhezeitMinStunden: 11,
  maxTagesstundenOhneAusgleich: 8,
  maxTagesstundenMitAusgleich: 10,
  ausgleichWochenMax: 24,
  pauseAb6hMin: 30,
  pauseAb9hMin: 45,
});

/** Amtliche Paragrafen-Quellen zu den bundesgesetzlichen Schranken in ARBZG_UNTERGRENZE. */
export const ARBZG_UNTERGRENZE_QUELLEN = tiefFrieren({
  ruhezeitMinStunden: { wert: ARBZG_UNTERGRENZE.ruhezeitMinStunden, einheit: "stunden", fundstelle: "ArbZG § 5 Abs. 1", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__5.html" },
  maxTagesstundenOhneAusgleich: { wert: ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich, einheit: "stunden", fundstelle: "ArbZG § 3 Satz 1", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__3.html" },
  maxTagesstundenMitAusgleich: { wert: ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich, einheit: "stunden", fundstelle: "ArbZG § 3 Satz 2", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__3.html" },
  ausgleichWochenMax: { wert: ARBZG_UNTERGRENZE.ausgleichWochenMax, einheit: "wochen", fundstelle: "ArbZG § 3 Satz 2", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__3.html" },
  pauseAb6hMin: { wert: ARBZG_UNTERGRENZE.pauseAb6hMin, einheit: "minuten", fundstelle: "ArbZG § 4 Satz 1", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__4.html" },
  pauseAb9hMin: { wert: ARBZG_UNTERGRENZE.pauseAb9hMin, einheit: "minuten", fundstelle: "ArbZG § 4 Satz 1", quellenUrl: "https://www.gesetze-im-internet.de/arbzg/__4.html" },
});

/** Kanonische Serialisierung (Schlüssel sortiert) für deterministische SHA-256-Hashes. */
function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

/** SHA-256-Prüfsumme eines Objekts in kanonischer Form (rein, client- & serverfähig). */
export function tarifvorlageSnapshotHash(vorlage) {
  return sha256Hex(kanonisch(vorlage));
}

/**
 * Konfigurierbare Vorlagen-Gerüste für BDSW (Sicherheitsdienst) und AVR Diakonie.
 * Bewusst ohne erfundene Zahlenwerte: alle unbestätigten Tarifgrößen sind `null`,
 * `pruefstatus` steht fail-closed auf `"vorlaeufig"`, offene Freigaben sind gelistet.
 */
export const TARIFVORLAGEN_GERUESTE = Object.freeze([
  Object.freeze({
    id: "bdsw-sicherheit-geruest",
    familie: "bdsw",
    name: "BDSW Sicherheitsdienst (Vorlagen-Gerüst)",
    branchen: Object.freeze(["sicherheit", "werk_objektschutz"]),
    geltung: Object.freeze({
      bundesland: null,
      tarifgebiet: null,
      traeger: null,
      anlage: null,
      regionalverband: null,
    }),
    version: "2026-geruest-1",
    gueltigVon: null,
    gueltigBis: null,
    stand: null,
    quelle: "BDSW-Tarifverträge (Landes-/Tarifgebietsebene, Primärquelle offen)",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: Object.freeze({
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: null,
      nachtBis: null,
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    }),
    zuschlagssaetze: Object.freeze([
      Object.freeze({ name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Sonntagsarbeit", art: "sonntag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Feiertagsarbeit", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Samstagsarbeit", art: "samstag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
    ]),
    pausenVorlage: Object.freeze({ ab6h: null, ab9h: null }),
    bereitschaftsVorlage: Object.freeze([]),
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige tarifliche Sonderregeln nach § 7 ArbZG sind gesondert zu prüfen und freizugeben.",
    hinweise: Object.freeze([
      "Dieses Gerüst enthält bewusst keine BDSW-Zahlenwerte — Sätze, Zuschläge und Arbeitszeiten unterscheiden sich je Bundesland und Tarifgebiet.",
      "Werte dürfen erst nach Prüfung des einschlägigen Landes-/Entgelttarifvertrags bzw. Manteltarifvertrags und dokumentierter Freigabe eingetragen werden.",
      "Bestehende Bereitschaftsstufen werden nie überschrieben.",
    ]),
    offeneFreigaben: Object.freeze([
      "Bundesland und Tarifgebiet eindeutig zuordnen",
      "Gültige Fassung von Manteltarifvertrag und Lohntarifvertrag (inkl. Gültig-von/bis und Fundstelle) belegen",
      "Zuschlagsarten, Berechnungsart (prozent oder festbetrag_je_std) und Werte je Tarifgebiet fachlich freigeben",
      "Nachtzeitfenster und eventuelle § 7 ArbZG-Öffnungsklauseln arbeitsrechtlich prüfen",
      "Urlaubsanspruch, Wochenarbeitszeit und Ausgleichszeitraum je Tarifgebiet hinterlegen",
    ]),
  }),
  Object.freeze({
    id: "avr-diakonie-geruest",
    familie: "avr-diakonie",
    name: "AVR Diakonie (Vorlagen-Gerüst)",
    branchen: Object.freeze(["pflege", "klinik", "ambulante_pflege"]),
    geltung: Object.freeze({
      bundesland: null,
      tarifgebiet: null,
      traeger: null,
      anlage: null,
      regionalverband: null,
    }),
    version: "2026-geruest-1",
    gueltigVon: null,
    gueltigBis: null,
    stand: null,
    quelle: "AVR Diakonie (Träger-/Regionalverband-/Anlagenstruktur, Primärquelle offen)",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: Object.freeze({
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: null,
      nachtBis: null,
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    }),
    zuschlagssaetze: Object.freeze([
      Object.freeze({ name: "Nachtarbeit", art: "nacht", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Sonntagsarbeit", art: "sonntag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Feiertagsarbeit", art: "feiertag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
      Object.freeze({ name: "Samstagsarbeit", art: "samstag", berechnungsart: "unbekannt", wert: null, aktiv: false }),
    ]),
    pausenVorlage: Object.freeze({ ab6h: null, ab9h: null }),
    bereitschaftsVorlage: Object.freeze([
      Object.freeze({ stufe: "schablone-a", bezeichnung: "Bereitschaftsdienst-Schablone (Stufe/Faktor offen)", faktor: null }),
    ]),
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige kirchlich-arbeitsrechtliche Anlagen und § 7 ArbZG-Regeln sind gesondert zu prüfen.",
    hinweise: Object.freeze([
      "Dieses Gerüst bildet die Struktur Träger, Regionalverband und Anlage ab und enthält bewusst keine AVR-Diakonie-Zahlenwerte.",
      "Die konkreten Werte richten sich nach dem jeweiligen Regionalverband, Träger und den geltenden Anlagenbeschlüssen.",
      "Bereitschaftsstufen dienen nur als Schablone — aktive Stufen des Betriebs werden niemals überschrieben.",
    ]),
    offeneFreigaben: Object.freeze([
      "Träger, Regionalverband und zutreffende Anlage eindeutig festlegen",
      "Arbeitsrechtskommissionsbeschluss, Fassung, Stand und Quellen-URL belegen",
      "Wochenarbeitszeit, Urlaubsanspruch und ggf. Zusatzurlaub je Regionalverband prüfen",
      "Zeitzuschläge (prozent vs. festbetrag_je_std) und Nachtfenster freigeben",
      "Bereitschaftsdienst-Stufenbewertung fachlich prüfen (Schablone ohne Faktor)",
      "Beteiligung der Mitarbeitervertretung dokumentieren",
    ]),
  }),
]);

/** Leere Provenienz für noch offene Teilregeln (fail-closed `vorlaeufig`). */
const OFFENE_PROVENIENZ = Object.freeze({
  quelle: null,
  fundstelle: null,
  quellenUrl: null,
  gueltigAb: null,
  gueltigBis: null,
  geprueftAm: null,
  pruefstatus: "vorlaeufig",
});

/**
 * Regionale BDSW- & AVR-DD-Teil-Entwürfe auf Basis öffentlicher Primärquellen-Abgleiche
 * (Stand 2026-12-22). Bewusst getrennt von `TARIFVORLAGEN_GERUESTE`, vollständig tief gefroren,
 * durchgängig `pruefstatus: "vorlaeufig"` und `grundgeruest: true`, solange direkte PDF-Fundstellen,
 * `quellenUrl`, `geprueftAm` sowie offene `null`-Felder nicht vollständig belegt und freigegeben sind.
 *
 * Nicht enthaltene / ausdrücklich offen (`wert: null`) gelassene Bereiche:
 *   - BDSW Bayern Sonntagszuschlag (Tag/Nacht): in Primärquelle nicht belegt → strikt `wert: null`
 *   - BDSW Samstagszuschläge (alle 4 Regionen): nicht belegt → strikt `wert: null`
 *   - 36 BDSW- und 9 AVR-DD-Arbeitszeit-/Urlaubs-/Pausenfelder: strikt `null`
 *   - 11 weitere Bundesländer (NI, HB, HH, SH, MV, SN, ST, TH, HE, RP, SL) sowie Sparten-Tarifverträge
 */
export const TARIFVORLAGEN_REGIONAL_ENTWUERFE = tiefFrieren([
  {
    id: "bdsw-be-bb-2026",
    familie: "bdsw",
    name: "BDSW Berlin & Brandenburg (Regional-Entwurf, vorläufig)",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "BE/BB",
      tarifgebiet: "Berlin/Brandenburg",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2026-entwurf-1",
    gueltigVon: "2026-01-01",
    gueltigBis: null,
    stand: "2026-12-22",
    quelle: "BDSW / ver.di ETV BBB (Abschluss 2025-11-18) & MTV BBB (ab 2009-11-01), öffentliche Registerabfrage 2026-12-22",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: {
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "22:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    einstellungsProvenienz: {
      nachtfenster: {
        quelle: "BDSW / ver.di ETV BBB & MTV BBB (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      arbeitszeit: { ...OFFENE_PROVENIENZ },
      urlaub: { ...OFFENE_PROVENIENZ },
      pausen: { ...OFFENE_PROVENIENZ },
    },
    arbeitszeitOeffnung: null,
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit (22:00–06:00 Uhr)",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 15,
        aktiv: true,
        zeitraumVon: "22:00",
        zeitraumBis: "06:00",
        bedingung: null,
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di ETV BBB (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "sonntag",
        name: "Sonntagsarbeit (00:00–24:00 Uhr)",
        art: "sonntag",
        berechnungsart: "prozent",
        wert: 25,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: null,
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di ETV BBB (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag",
        name: "Feiertagsarbeit (inkl. 24.12./31.12. ab 14:00 Uhr)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 50,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Gesetzliche Feiertage, Oster-/Pfingstsonntag 00:00–24:00 Uhr; 24.12. & 31.12. ab 14:00 Uhr",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di ETV BBB (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "samstag",
        name: "Samstagsarbeit",
        art: "samstag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: null,
        zeitraumBis: null,
        bedingung: "Nicht in Primärquelle belegt — offen bis PDF-Prüfung ETV/MTV BBB",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
      {
        id: "ausnahme-veranstaltung-eg2",
        name: "Ausnahme Veranstaltung EG 2 (Nacht, Sonntag, Feiertag)",
        art: "ausnahme",
        berechnungsart: "prozent",
        wert: 10,
        aktiv: true,
        zeitraumVon: null,
        zeitraumBis: null,
        bedingung: "Ausnahmesatz Veranstaltung EG 2 (Nacht, Sonntag, Feiertag) — gesonderte Zuordnung im ETV BBB prüfen",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        quelle: "BDSW / ver.di ETV BBB (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
    ],
    pausenVorlage: { ab6h: null, ab9h: null },
    bereitschaftsVorlage: [],
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige § 7 ArbZG-Öffnungsklauseln erfordern dokumentierten Tarif- und Ausgleichsnachweis.",
    hinweise: [
      "Entwurfsdaten (vorläufig): Steuerfreie Grenzen nach § 3b EStG sind strikt vom arbeitsrechtlichen Tarifanspruch zu trennen.",
      "Nachtzuschlag wird regulär zusätzlich zu Sonn- und Feiertagszuschlägen gezahlt (kumulativ); besondere Anhänge (z. B. militärische Liegenschaften, kerntechnische Anlagen) im ETV beachten.",
      "Ausnahme Veranstaltung EG 2 (10 %) ist als eigener Eintrag geführt und darf Regelsätze nicht automatisch überschreiben.",
      "11 weitere Bundesländer (NI, HB, HH, SH, MV, SN, ST, TH, HE, RP, SL) sowie Sparten-Sondertarifverträge sind noch vollständig offen.",
    ],
    offeneFreigaben: [
      "Direkte PDF-Fundstelle, https://-quellenUrl und geprueftAm für ETV BBB (ab 2026-01-01) & MTV BBB (ab 2009-11-01) hinterlegen",
      "Laufzeitende (gueltigBis) des ETV BBB anhand Volltext bestätigen",
      "Samstagszuschlag sowie Bezugsbasis je Zuschlagssatz fachlich prüfen",
      "Arbeitszeit-, Urlaubs- und Pausenfelder (9 offene null-Felder) und eventuelle § 7 ArbZG-Öffnungsklauseln belegen",
      "Passwortgeschützte Verbands-PDFs niemals ins öffentliche Repo einchecken (D-05)",
    ],
  },
  {
    id: "bdsw-bw-2026",
    familie: "bdsw",
    name: "BDSW Baden-Württemberg (Regional-Entwurf, vorläufig)",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "BW",
      tarifgebiet: "Baden-Württemberg",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2026-entwurf-1",
    gueltigVon: "2026-01-01",
    gueltigBis: "2027-12-31",
    stand: "2026-12-22",
    quelle: "BDSW / ver.di LTV/GTV BW (2026-01-01 bis 2027-12-31), MTV gewerblich ab 2006-04-01 & Angestellte ab 2002-01-01, öffentliche Registerabfrage 2026-12-22",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: {
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "20:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    einstellungsProvenienz: {
      nachtfenster: {
        quelle: "BDSW / ver.di LTV/GTV BW & MTV BW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      arbeitszeit: { ...OFFENE_PROVENIENZ },
      urlaub: { ...OFFENE_PROVENIENZ },
      pausen: { ...OFFENE_PROVENIENZ },
    },
    arbeitszeitOeffnung: null,
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit (20:00–06:00 Uhr)",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 15,
        aktiv: true,
        zeitraumVon: "20:00",
        zeitraumBis: "06:00",
        bedingung: null,
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV/GTV BW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "sonntag",
        name: "Sonntagsarbeit (00:00–24:00 Uhr)",
        art: "sonntag",
        berechnungsart: "prozent",
        wert: 35,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Bei Nacht + Sonntag + Feiertag entfällt der Sonntagszuschlag (nur Nacht + Feiertag)",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV/GTV BW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag",
        name: "Feiertagsarbeit (inkl. 24.12./31.12. ab 12:00 Uhr)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 100,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Gesetzliche Feiertage 00:00–24:00 Uhr; 24.12. & 31.12. ab 12:00 Uhr ebenfalls 100 %",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV/GTV BW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2026-01-01",
        gueltigBis: "2027-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "samstag",
        name: "Samstagsarbeit",
        art: "samstag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: null,
        zeitraumBis: null,
        bedingung: "Nicht in Primärquelle belegt — offen bis PDF-Prüfung LTV/MTV BW",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
    ],
    pausenVorlage: { ab6h: null, ab9h: null },
    bereitschaftsVorlage: [],
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige § 7 ArbZG-Öffnungsklauseln erfordern dokumentierten Tarif- und Ausgleichsnachweis.",
    hinweise: [
      "Entwurfsdaten (vorläufig): Steuerfreie Grenzen nach § 3b EStG sind strikt vom arbeitsrechtlichen Tarifanspruch zu trennen.",
      "Nacht + Sonntag bzw. Nacht + Feiertag werden nebeneinander gezahlt; bei Nacht + Sonntag + Feiertag entfällt der Sonntagszuschlag.",
      "MTV gewerblich (ab 2006-04-01) ist zum 2024-12-31 kündbar — Nachwirkung/Fortschreibung je Volltext prüfen.",
    ],
    offeneFreigaben: [
      "Direkte PDF-Fundstelle, https://-quellenUrl und geprueftAm für LTV/GTV BW & MTV BW hinterlegen",
      "Fortschreibung/Nachwirkung MTV gewerblich (kündbar zum 2024-12-31) prüfen",
      "Samstagszuschlag sowie Bezugsbasis je Zuschlagssatz fachlich prüfen",
      "Arbeitszeit-, Urlaubs- und Pausenfelder (9 offene null-Felder) und eventuelle § 7 ArbZG-Öffnungsklauseln belegen",
      "Passwortgeschützte Verbands-PDFs niemals ins öffentliche Repo einchecken (D-05)",
    ],
  },
  {
    id: "bdsw-nw-2025",
    familie: "bdsw",
    name: "BDSW Nordrhein-Westfalen (Regional-Entwurf, vorläufig)",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "NW",
      tarifgebiet: "Nordrhein-Westfalen",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2025-entwurf-1",
    gueltigVon: "2025-04-01",
    gueltigBis: "2026-12-31",
    stand: "2026-12-22",
    quelle: "BDSW / ver.di LTV NRW (2025-04-01 bis 2026-12-31, Stufen 2025-04-01 & 2026-02-01), öffentliche Registerabfrage 2026-12-22",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: {
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "22:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    einstellungsProvenienz: {
      nachtfenster: {
        quelle: "BDSW / ver.di LTV NRW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-04-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      arbeitszeit: { ...OFFENE_PROVENIENZ },
      urlaub: { ...OFFENE_PROVENIENZ },
      pausen: { ...OFFENE_PROVENIENZ },
    },
    arbeitszeitOeffnung: null,
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit (22:00–06:00 Uhr)",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 10,
        aktiv: true,
        zeitraumVon: "22:00",
        zeitraumBis: "06:00",
        bedingung: "Bezugsbasis Stundengrundlohn Lohngruppe 1; etwaige Bindung an ArbZG-Nachtarbeitnehmer lt. Quellenregister prüfen",
        bezugsbasis: "lg1_stundenlohn",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV NRW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-04-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "sonntag",
        name: "Sonntagsarbeit (00:00–24:00 Uhr)",
        art: "sonntag",
        berechnungsart: "prozent",
        wert: 50,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Grundsatz höchster Zuschlag; Ausnahme: Nacht- und Mehrarbeitszuschläge bleiben kumulierbar",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV NRW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-04-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag",
        name: "Feiertagsarbeit (inkl. 24.12./31.12. ab 14:00 Uhr)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 100,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Gesetzliche Feiertage inkl. auf Sonntagen, Oster-/Pfingstsonntag; 24.12. & 31.12. ab 14:00 Uhr",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV NRW (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-04-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "samstag",
        name: "Samstagsarbeit",
        art: "samstag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: null,
        zeitraumBis: null,
        bedingung: "Nicht in Primärquelle belegt — offen bis PDF-Prüfung LTV/MTV NRW",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
    ],
    pausenVorlage: { ab6h: null, ab9h: null },
    bereitschaftsVorlage: [],
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige § 7 ArbZG-Öffnungsklauseln erfordern dokumentierten Tarif- und Ausgleichsnachweis.",
    hinweise: [
      "Entwurfsdaten (vorläufig): Steuerfreie Grenzen nach § 3b EStG sind strikt vom arbeitsrechtlichen Tarifanspruch zu trennen.",
      "LTV NRW läuft am 2026-12-31 aus; Folgetarifabschluss für 2027 (ab 2027-01-01) bei Aktivierung zuordnen.",
      "Konkurrenzregel: Grundsatz höchster Zuschlag, Nacht- und Mehrarbeitszuschläge bleiben kumulierbar.",
    ],
    offeneFreigaben: [
      "Direkte PDF-Fundstelle, https://-quellenUrl und geprueftAm für LTV NRW & Anschluss-LTV ab 2027-01-01 hinterlegen",
      "Bindung des Nachtzuschlags an ArbZG-Nachtarbeitnehmer-Eigenschaft im Volltext prüfen",
      "Samstagszuschlag sowie Bezugsbasis für Sonn-/Feiertagszuschlag fachlich prüfen",
      "Arbeitszeit-, Urlaubs- und Pausenfelder (9 offene null-Felder) und eventuelle § 7 ArbZG-Öffnungsklauseln belegen",
      "Passwortgeschützte Verbands-PDFs niemals ins öffentliche Repo einchecken (D-05)",
    ],
  },
  {
    id: "bdsw-by-2025",
    familie: "bdsw",
    name: "BDSW Bayern (Regional-Entwurf, vorläufig)",
    branchen: ["sicherheit"],
    geltung: {
      bundesland: "BY",
      tarifgebiet: "Bayern",
      traeger: null,
      anlage: null,
      regionalverband: null,
    },
    version: "2025-entwurf-1",
    gueltigVon: "2025-01-01",
    gueltigBis: "2026-12-31",
    stand: "2026-12-22",
    quelle: "BDSW / ver.di LTV Nr. 39 Bayern (2025-01-01 bis 2026-12-31), MTV Nr. 10 gewerblich / Nr. 6 Angestellte (ab 2006-08-01), öffentliche Registerabfrage 2026-12-22",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    einstellungenVorlage: {
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "20:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    einstellungsProvenienz: {
      nachtfenster: {
        quelle: "BDSW / ver.di LTV Nr. 39 Bayern & MTV Nr. 10/Nr. 6 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-01-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      arbeitszeit: { ...OFFENE_PROVENIENZ },
      urlaub: { ...OFFENE_PROVENIENZ },
      pausen: { ...OFFENE_PROVENIENZ },
    },
    arbeitszeitOeffnung: null,
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit (20:00–06:00 Uhr)",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 23,
        aktiv: true,
        zeitraumVon: "20:00",
        zeitraumBis: "06:00",
        bedingung: "Zum tatsächlichen Stundenlohn; immer kumulativ (on-top) neben Sonn-/Feiertagszuschlag",
        bezugsbasis: "stundenlohn",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV Nr. 39 Bayern (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-01-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "sonntag-tag",
        name: "Sonntagsarbeit Tag (06:00–20:00 Uhr)",
        art: "sonntag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: "06:00",
        zeitraumBis: "20:00",
        bedingung: "Unbestätigt — in öffentlichen Primärquellen nicht belegt; offen bis Volltextprüfung LTV Nr. 39 Bayern",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
      {
        id: "sonntag-nacht",
        name: "Sonntagsarbeit Nacht (20:00–06:00 Uhr)",
        art: "sonntag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: "20:00",
        zeitraumBis: "06:00",
        bedingung: "Unbestätigt — in öffentlichen Primärquellen nicht belegt; offen bis Volltextprüfung LTV Nr. 39 Bayern",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
      {
        id: "feiertag-tag",
        name: "Feiertagsarbeit Tag (06:00–20:00 Uhr)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 100,
        aktiv: true,
        zeitraumVon: "06:00",
        zeitraumBis: "20:00",
        bedingung: null,
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV Nr. 39 Bayern (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-01-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag-nacht",
        name: "Feiertagsarbeit Nacht (20:00–06:00 Uhr)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 77,
        aktiv: true,
        zeitraumVon: "20:00",
        zeitraumBis: "06:00",
        bedingung: "zzgl. 23 % Nachtzuschlag = 100 % gesamt",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: true,
        quelle: "BDSW / ver.di LTV Nr. 39 Bayern (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: "2025-01-01",
        gueltigBis: "2026-12-31",
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "samstag",
        name: "Samstagsarbeit",
        art: "samstag",
        berechnungsart: "unbekannt",
        wert: null,
        aktiv: false,
        zeitraumVon: null,
        zeitraumBis: null,
        bedingung: "Nicht in Primärquelle belegt — offen bis PDF-Prüfung LTV Nr. 39 Bayern",
        bezugsbasis: "unbekannt",
        kumulativMitNacht: null,
        ...OFFENE_PROVENIENZ,
      },
    ],
    pausenVorlage: { ab6h: null, ab9h: null },
    bereitschaftsVorlage: [],
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige § 7 ArbZG-Öffnungsklauseln erfordern dokumentierten Tarif- und Ausgleichsnachweis.",
    hinweise: [
      "Entwurfsdaten (vorläufig): Steuerfreie Grenzen nach § 3b EStG sind strikt vom arbeitsrechtlichen Tarifanspruch zu trennen.",
      "Nachtzuschlag (23 %) wird immer kumulativ (on-top) gezahlt; Feiertag Nacht (77 %) + Nacht (23 %) ergeben 100 % gesamt.",
      "Sonntagszuschläge Tag/Nacht bleiben ausdrücklich null, da sie in öffentlichen Primärquellen nicht bestätigt sind (Sekundärquellen werden ausgeschlossen).",
      "LTV Nr. 39 Bayern läuft am 2026-12-31 aus; Neuverhandlung für 2027 läuft lt. ver.di.",
    ],
    offeneFreigaben: [
      "Direkte PDF-Fundstelle, https://-quellenUrl und geprueftAm für LTV Nr. 39 Bayern & Folge-LTV 2027 hinterlegen",
      "Sonntagszuschläge Tag (06:00–20:00 Uhr) und Nacht (20:00–06:00 Uhr) anhand LTV Nr. 39 Bayern verifizieren (derzeit strikt null)",
      "Samstagszuschlag sowie Bezugsbasis für Feiertagszuschläge fachlich prüfen",
      "Arbeitszeit-, Urlaubs- und Pausenfelder (9 offene null-Felder) und eventuelle § 7 ArbZG-Öffnungsklauseln belegen",
      "Passwortgeschützte Verbands-PDFs niemals ins öffentliche Repo einchecken (D-05)",
    ],
  },
  {
    id: "avr-dd-bundesrahmen-2026",
    familie: "avr-diakonie",
    name: "AVR Diakonie Deutschland — Bundesrahmen (Entwurf, vorläufig)",
    branchen: ["pflege", "klinik"],
    geltung: {
      bundesland: null,
      tarifgebiet: "Bundesrahmen",
      traeger: null,
      anlage: "§ 20a / Anlage 8 / Anlage 9",
      regionalverband: null,
    },
    version: "2026-entwurf-1",
    gueltigVon: null,
    gueltigBis: null,
    stand: "2026-12-22",
    quelle: "ARK.DD / AVR.DD Bundesrahmen (§ 20a, Anlage 8, Anlage 9), öffentliche Registerabfrage 2026-12-22",
    fundstelle: null,
    quellenUrl: null,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    entgeltrunde: {
      bezeichnung: "Tabellenentgelt-Dynamisierung (Anlagen 2 & 5 -> Anlage 9)",
      prozent: 3.0,
      wirksamAb: "2026-09-01",
      hinweis: "Wirkt auf Euro-Beträge in Anlage 9 (nicht für reine Prozent-Stundenzählung).",
      quelle: "ARK.DD / Diakonie RWL (öffentliche Registerabfrage 2026-12-22)",
      fundstelle: null,
      quellenUrl: null,
      gueltigAb: "2026-09-01",
      gueltigBis: null,
      geprueftAm: null,
      pruefstatus: "vorlaeufig",
    },
    einstellungenVorlage: {
      wochenstunden: null,
      urlaubsanspruch: null,
      ruhezeit: null,
      maxTagesstunden: null,
      ausgleichWochen: null,
      nachtVon: "21:00",
      nachtBis: "06:00",
      nachtschichtAbStunden: null,
      zusatzurlaub: null,
    },
    einstellungsProvenienz: {
      nachtfenster: {
        quelle: "ARK.DD / AVR.DD § 20a i. V. m. § 9e Abs. 4 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      arbeitszeit: { ...OFFENE_PROVENIENZ },
      urlaub: { ...OFFENE_PROVENIENZ },
      pausen: { ...OFFENE_PROVENIENZ },
    },
    arbeitszeitOeffnung: null,
    zuschlagssaetze: [
      {
        id: "nacht",
        name: "Nachtarbeit (§ 20a i. V. m. § 9e Abs. 4 AVR.DD, 21:00–06:00 Uhr)",
        art: "nacht",
        berechnungsart: "prozent",
        wert: 25,
        aktiv: true,
        zeitraumVon: "21:00",
        zeitraumBis: "06:00",
        bedingung: "Basis: festes Stundenentgelt nach Anlage 9 (104 % Basisstufe der jeweiligen EG); § 20a Abs. 2 Unterabs. 1: Nachtarbeit e) steht nicht in der Ausschlussliste b)/c)/f)",
        bezugsbasis: "anlage9_104pct",
        kumulativMitNacht: true,
        quelle: "ARK.DD / AVR.DD § 20a Abs. 1 Satz 2 Buchst. e & Abs. 2 i. V. m. § 9e Abs. 4 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "sonntag",
        name: "Sonntagsarbeit (§ 20a AVR.DD)",
        art: "sonntag",
        berechnungsart: "prozent",
        wert: 35,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "Basis: Anlage 9 (104 % Basisstufe); § 20a Abs. 2 Unterabs. 1: nur b) Sonntag, c) Feiertag und f) Samstag schließen sich gegenseitig aus (höchster Zuschlag); Nachtarbeit e) und Überstunden a) stehen nicht in dieser Ausschlussliste",
        bezugsbasis: "anlage9_104pct",
        kumulativMitNacht: true,
        quelle: "ARK.DD / AVR.DD § 20a Abs. 1 Satz 2 Buchst. b & Abs. 2 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag-werktag",
        name: "Feiertagsarbeit werktags (§ 20a AVR.DD)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 35,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "werktags; im AVR.DD Bundesrahmen (§ 20a Buchst. d gestrichen) kein genereller eigener Zeitzuschlag für 24.12. & 31.12. — regionale Werke (z. B. AVR DWBO, BAT-KF, AVR-Wü, AVR.KW, AR-AVR Baden) sehen dagegen eigene Zuschläge vor",
        bezugsbasis: "anlage9_104pct",
        kumulativMitNacht: true,
        quelle: "ARK.DD / AVR.DD § 20a Abs. 1 Satz 2 Buchst. c aa & Abs. 2 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "feiertag-sonntag",
        name: "Feiertagsarbeit am Sonntag (§ 20a AVR.DD)",
        art: "feiertag",
        berechnungsart: "prozent",
        wert: 50,
        aktiv: true,
        zeitraumVon: "00:00",
        zeitraumBis: "24:00",
        bedingung: "am Sonntag; Basis: Anlage 9 (104 % Basisstufe); § 20a Abs. 2 Unterabs. 1: nur b)/c)/f) schließen sich gegenseitig aus, Nachtarbeit e) nicht",
        bezugsbasis: "anlage9_104pct",
        kumulativMitNacht: true,
        quelle: "ARK.DD / AVR.DD § 20a Abs. 1 Satz 2 Buchst. c bb & Abs. 2 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "samstag",
        name: "Samstagsarbeit (§ 20a AVR.DD, 13:00–21:00 Uhr)",
        art: "samstag",
        berechnungsart: "prozent",
        wert: 15,
        aktiv: true,
        zeitraumVon: "13:00",
        zeitraumBis: "21:00",
        bedingung: "Samstagsarbeit 13:00–21:00 Uhr gemäß § 20a Abs. 1 Satz 2 Buchst. f AVR.DD — ohne Schicht-/Wechselschicht-Ausschluss",
        bezugsbasis: "anlage9_104pct",
        kumulativMitNacht: true,
        quelle: "ARK.DD / AVR.DD § 20a Abs. 1 Satz 2 Buchst. f & Abs. 2 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        id: "bereitschaftsdienst-nacht",
        name: "Bereitschaftsdienst-Nachtzuschlag Krankenhaus (§ 28b Abs. 6 AVR.DD, 21:00–06:00 Uhr)",
        art: "bereitschaftsdienst_nacht",
        berechnungsart: "prozent",
        wert: 15,
        aktiv: true,
        zeitraumVon: "21:00",
        zeitraumBis: "06:00",
        bedingung: "Nicht-ärztliche Mitarbeitende in Krankenhäusern: 15 v. H. des Überstundenentgelts gemäß Anlage 9 AVR, nicht in Freizeit abgeltbar (§ 28b Abs. 6 AVR.DD)",
        bezugsbasis: "anlage9_ueberstundenentgelt",
        kumulativMitNacht: null,
        quelle: "ARK.DD / AVR.DD § 28b Abs. 6 i. V. m. Anlage 9 (Primärquellenregister 2026-12-27)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
    ],
    pausenVorlage: { ab6h: null, ab9h: null },
    bereitschaftsVorlage: [
      {
        stufe: "A",
        bezeichnung: "Stufe A (0–10 % Arbeitsleistung, Anlage 8 AVR.DD)",
        faktor: 0.15,
        abProzent: 0,
        bisProzent: 10,
        quelle: "ARK.DD / AVR.DD Anlage 8 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        stufe: "B",
        bezeichnung: "Stufe B (>10–25 % Arbeitsleistung, Anlage 8 AVR.DD)",
        faktor: 0.25,
        abProzent: 10,
        bisProzent: 25,
        quelle: "ARK.DD / AVR.DD Anlage 8 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        stufe: "C",
        bezeichnung: "Stufe C (>25–40 % Arbeitsleistung, Anlage 8 AVR.DD)",
        faktor: 0.40,
        abProzent: 25,
        bisProzent: 40,
        quelle: "ARK.DD / AVR.DD Anlage 8 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
      {
        stufe: "D",
        bezeichnung: "Stufe D (>40–49 % Arbeitsleistung, Anlage 8 AVR.DD)",
        faktor: 0.55,
        abProzent: 40,
        bisProzent: 49,
        quelle: "ARK.DD / AVR.DD Anlage 8 (öffentliche Registerabfrage 2026-12-22)",
        fundstelle: null,
        quellenUrl: null,
        gueltigAb: null,
        gueltigBis: null,
        geprueftAm: null,
        pruefstatus: "vorlaeufig",
      },
    ],
    ruhezeitHinweis: "Gesetzliche Mindestruhezeit nach § 5 ArbZG (11 h) darf durch keine Vorlage unterschritten werden. Etwaige kirchlich-arbeitsrechtliche Anlagen und § 7 ArbZG-Regeln sind gesondert zu prüfen.",
    hinweise: [
      "Bundesrahmen der ARK.DD (vorläufig): Regionale Arbeitsrechtliche Kommissionen (z. B. Mitteldeutschland, DWBO, Diakonie RWL, ARK.DH, Norddeutschland) weichen teils ab.",
      "Bereitschaftsstufen (Anlage 8) dienen ausschließlich als Schablone — aktive Stufen des Betriebs werden niemals überschrieben.",
      "Tabellenentgelt-Dynamisierung (+3,0 % ab 2026-09-01) wirkt nur auf Euro-Beträge in Anlage 9; konkrete Euro-Beträge und EG-abhängige Überstundenzuschläge werden bewusst nicht pauschaliert.",
      "MAV-Beteiligung (MVG.EKD) vor Aktivierung beim jeweiligen Mandanten dokumentieren.",
      "Zurückgestellt (HOLD Item 5): einstellungenVorlage (wochenstunden, urlaubsanspruch, ruhezeit, maxTagesstunden, ausgleichWochen) bleibt bewusst null — insbesondere darf der tarifliche Ausgleichszeitraum (1 Kalenderjahr / 52 Wochen nach § 9 Abs. 1 Satz 3 AVR.DD) nicht blind gegen die ArbZG-§ 3-Schranke (24 Wochen) übernommen werden.",
    ],
    offeneFreigaben: [
      "Regionalverband (ARK), Träger und exakte Bereichsanlage eindeutig festlegen (regionale Abweichungen offen)",
      "Direkte Beschluss-/Fundstelle, https://-quellenUrl, gueltigAb/gueltigBis und geprueftAm belegen",
      "Arbeitszeit-, Urlaubs- und Pausenfelder (9 offene null-Felder) je regionaler ARK prüfen",
      "Bereitschaftsdienst-Sonderbereiche (z. B. Anlage 8a / Ärztinnen und Ärzte) und Monatsdienst-Staffelungen prüfen",
      "Beteiligung der Mitarbeitervertretung (MVG.EKD) dokumentieren",
    ],
  },
]);

/**
 * Filtert Vorlagen nach Familie, Branche, Bundesland, Tarifgebiet, Träger oder Anlage.
 * Ein leerer Filterwert lässt alles passieren; gesetzte Filter verlangen exakten Treffer (ohne Groß-/Kleinschreibung).
 * @param {readonly any[]} vorlagen
 * @param {{ familie?: string, branche?: string, bundesland?: string, tarifgebiet?: string, traeger?: string, anlage?: string, regionalverband?: string }} [filter]
 */
export function tarifvorlagenFiltern(vorlagen, filter = {}) {
  const liste = Array.isArray(vorlagen) ? vorlagen : [];
  if (!istObjekt(filter)) return [...liste];
  const norm = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");
  const fFam = norm(filter.familie);
  const fBranche = norm(filter.branche);
  const feldFilter = GELTUNG_FELDER.map((k) => [k, norm(filter[k])]).filter(([, v]) => !!v);
  return liste.filter((v) => {
    if (!istObjekt(v)) return false;
    if (fFam && norm(v.familie) !== fFam) return false;
    if (fBranche && (!Array.isArray(v.branchen) || !v.branchen.some((b) => norm(b) === fBranche))) return false;
    const g = istObjekt(v.geltung) ? v.geltung : {};
    for (const [k, soll] of feldFilter) {
      if (!Object.prototype.hasOwnProperty.call(g, k) || norm(g[k]) !== soll) return false;
    }
    return true;
  });
}

/**
 * Prüft eine Tarifvorlage gegen Schema, Prüfstatus (fail-closed) und ArbZG §§ 3–5.
 * @param {any} vorlage
 * @param {{ heute?: string }} [opt]
 * @returns {{ ok: boolean, fehler: string[], warnungen: string[], arbzgVerstoesse: string[], pruefstatus: "geprueft"|"vorlaeufig"|"abgelaufen"|"zurueckgezogen", wirkung: string, grundgeruest: boolean, grundgeruestHinweis: string | null }}
 */
export function pruefeTarifvorlage(vorlage, { heute } = {}) {
  const fehler = [];
  const warnungen = [];
  const arbzgVerstoesse = [];

  if (!istObjekt(vorlage)) {
    return { ok: false, fehler: ["Tarifvorlage muss ein Objekt sein."], warnungen, arbzgVerstoesse, pruefstatus: "vorlaeufig", wirkung: "hinweis", grundgeruest: true, grundgeruestHinweis: GRUNDGERUEST_LABEL };
  }

  const strukturFehler = hatGefaehrlichenSchluessel(vorlage);
  if (strukturFehler) {
    return { ok: false, fehler: [strukturFehler], warnungen, arbzgVerstoesse, pruefstatus: "vorlaeufig", wirkung: "hinweis", grundgeruest: true, grundgeruestHinweis: GRUNDGERUEST_LABEL };
  }

  if (!voll(vorlage.id) || steuerzeichen(vorlage.id)) fehler.push("Kennung (id) fehlt.");
  if (!TARIF_FAMILIEN.includes(vorlage.familie)) fehler.push(`Unbekannte Familie (erwartet: ${TARIF_FAMILIEN.join(", ")}).`);
  if (!voll(vorlage.name) || steuerzeichen(vorlage.name)) fehler.push("Name fehlt.");
  if (!Array.isArray(vorlage.branchen) || vorlage.branchen.length === 0 || vorlage.branchen.some((b) => !voll(b) || steuerzeichen(b))) fehler.push("branchen muss eine nicht-leere Liste sauberer Zeichenketten sein.");
  if (!voll(vorlage.version) || steuerzeichen(vorlage.version)) fehler.push("version fehlt.");

  if (!istObjekt(vorlage.geltung)) {
    fehler.push("geltung muss ein Objekt sein.");
  } else {
    for (const k of GELTUNG_FELDER) {
      const val = vorlage.geltung[k];
      if (val !== null && val !== undefined && (typeof val !== "string" || steuerzeichen(val))) fehler.push(`geltung.${k} muss Zeichenkette ohne Steuerzeichen oder null sein.`);
    }
  }

  if (heute !== undefined && heute !== null && !tagGueltig(heute))
    fehler.push("heute ist kein gültiges Datum (JJJJ-MM-TT).");
  const gueltigKonflikt = vorlage.gueltigVon !== undefined && vorlage.gueltigAb !== undefined
    && vorlage.gueltigVon !== vorlage.gueltigAb;
  if (gueltigKonflikt)
    fehler.push("gueltigVon und gueltigAb widersprechen sich.");
  const gueltigAbWert = vorlageGueltigAb(vorlage);
  if (vorlage.gueltigVon !== null && vorlage.gueltigVon !== undefined && !tagGueltig(vorlage.gueltigVon))
    fehler.push("gueltigVon ist kein gültiges Datum (JJJJ-MM-TT).");
  if (vorlage.gueltigAb !== null && vorlage.gueltigAb !== undefined && !tagGueltig(vorlage.gueltigAb))
    fehler.push("gueltigAb ist kein gültiges Datum (JJJJ-MM-TT).");
  if (vorlage.gueltigBis !== null && vorlage.gueltigBis !== undefined && !tagGueltig(vorlage.gueltigBis))
    fehler.push("gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).");
  if (tagGueltig(gueltigAbWert) && tagGueltig(vorlage.gueltigBis) && vorlage.gueltigBis < gueltigAbWert)
    fehler.push("gueltigBis liegt vor gueltigVon.");
  if (vorlage.stand !== null && vorlage.stand !== undefined && !standGueltig(vorlage.stand))
    fehler.push("stand muss gültiges JJJJ-MM, JJJJ-MM-TT oder null sein.");
  if (vorlage.quelle !== null && vorlage.quelle !== undefined && (typeof vorlage.quelle !== "string" || steuerzeichen(vorlage.quelle)))
    fehler.push("quelle muss Zeichenkette ohne Steuerzeichen oder null sein.");
  if (vorlage.fundstelle !== null && vorlage.fundstelle !== undefined && (typeof vorlage.fundstelle !== "string" || steuerzeichen(vorlage.fundstelle)))
    fehler.push("fundstelle muss Zeichenkette ohne Steuerzeichen oder null sein.");
  if (!urlOk(vorlage.quellenUrl ?? null))
    fehler.push("quellenUrl muss eine https://-URL oder null sein.");
  if (vorlage.geprueftAm !== null && vorlage.geprueftAm !== undefined && zeitpunktIso(vorlage.geprueftAm) === null) {
    fehler.push("geprueftAm ist kein gültiges Datum (JJJJ-MM-TT oder ISO-Zeitstempel).");
  } else if (tagGueltig(heute) && vorlage.geprueftAm !== null && vorlage.geprueftAm !== undefined) {
    const geprueftTag = zeitpunktIso(vorlage.geprueftAm)?.slice(0, 10);
    if (geprueftTag && geprueftTag > heute) fehler.push("geprueftAm darf nicht in der Zukunft liegen.");
  }
  if (vorlage.grundgeruest !== undefined && typeof vorlage.grundgeruest !== "boolean")
    fehler.push("grundgeruest muss boolean oder undefined sein.");

  // Kanonischer Prüfstatus (fail-closed über regelstatus.mjs)
  const heuteOk = heute === undefined || heute === null || tagGueltig(heute);
  const statusEingabe = {
    pruefstatus: vorlage.pruefstatus,
    quelle: vorlage.quelle,
    fundstelle: vorlage.fundstelle,
    version: vorlage.version,
    gueltigAb: gueltigAbWert,
    gueltigBis: vorlage.gueltigBis,
    geprueftAm: vorlage.geprueftAm,
  };
  const pruefstatus = heuteOk ? kanonischerStatus(statusEingabe, { herkunft: "kanonisch", heute }) : "vorlaeufig";
  const wirkung = regelWirkung(pruefstatus);
  if (vorlage.pruefstatus === "geprueft" && pruefstatus !== "geprueft") {
    warnungen.push(pruefstatus === "abgelaufen"
      ? "Vorlage ist abgelaufen (gueltigBis überschritten) — wirkt höchstens als Hinweis."
      : "Vorlage als „geprueft“ markiert, Metadaten unvollständig — fail-closed als „vorlaeufig“ eingestuft.");
  }
  if (pruefstatus === "vorlaeufig") warnungen.push("Prüfstatus vorläufig — vor produktiver Anwendung fachliche Freigabe erforderlich.");
  if (pruefstatus === "abgelaufen") warnungen.push("Prüfstatus abgelaufen — bitte aktuelle Fassung prüfen.");
  if (pruefstatus === "zurueckgezogen") warnungen.push("Prüfstatus zurückgezogen — Vorlage wirkt nicht.");

  // Einstellungen + ArbZG §§ 3–5 Schranken
  const ev = vorlage.einstellungenVorlage;
  if (!istObjekt(ev)) {
    fehler.push("einstellungenVorlage muss ein Objekt sein.");
  } else {
    for (const k of ["wochenstunden", "urlaubsanspruch", "ruhezeit", "maxTagesstunden", "ausgleichWochen", "nachtschichtAbStunden", "zusatzurlaub"]) {
      const val = ev[k];
      if (val === null || val === undefined) continue;
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0) fehler.push(`einstellungenVorlage.${k} muss eine nicht-negative Zahl oder null sein.`);
    }
    if (ev.nachtVon !== null && ev.nachtVon !== undefined && !ZEIT.test(ev.nachtVon)) fehler.push("einstellungenVorlage.nachtVon muss HH:MM oder null sein.");
    if (ev.nachtBis !== null && ev.nachtBis !== undefined && !ZEIT.test(ev.nachtBis)) fehler.push("einstellungenVorlage.nachtBis muss HH:MM oder null sein.");
    const hatNachtVon = ev.nachtVon !== null && ev.nachtVon !== undefined;
    const hatNachtBis = ev.nachtBis !== null && ev.nachtBis !== undefined;
    if (hatNachtVon !== hatNachtBis) {
      warnungen.push("einstellungenVorlage.nachtVon und nachtBis sind unvollständig — schrittweise Pflege zulässig, Freigabe bis zur Vervollständigung gesperrt.");
    } else if (hatNachtVon && ZEIT.test(ev.nachtVon) && ZEIT.test(ev.nachtBis) && ev.nachtVon === ev.nachtBis) {
      fehler.push("einstellungenVorlage.nachtVon und nachtBis dürfen nicht identisch sein.");
    }
    if (typeof ev.ruhezeit === "number" && Number.isFinite(ev.ruhezeit) && ev.ruhezeit < ARBZG_UNTERGRENZE.ruhezeitMinStunden) {
      arbzgVerstoesse.push(`Ruhezeit (${ev.ruhezeit} h) unterschreitet die gesetzliche Mindestgrenze nach § 5 ArbZG (${ARBZG_UNTERGRENZE.ruhezeitMinStunden} h).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden) && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich) {
      arbzgVerstoesse.push(`Höchstarbeitszeit je Tag (${ev.maxTagesstunden} h) überschreitet die gesetzliche Grenze nach § 3 ArbZG (${ARBZG_UNTERGRENZE.maxTagesstundenMitAusgleich} h).`);
    }
    if (typeof ev.ausgleichWochen === "number" && Number.isFinite(ev.ausgleichWochen) && ev.ausgleichWochen > ARBZG_UNTERGRENZE.ausgleichWochenMax) {
      arbzgVerstoesse.push(`Ausgleichszeitraum (${ev.ausgleichWochen} Wochen) überschreitet die gesetzliche Grenze nach § 3 ArbZG (${ARBZG_UNTERGRENZE.ausgleichWochenMax} Wochen).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden)
      && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich
      && typeof ev.ausgleichWochen === "number" && Number.isFinite(ev.ausgleichWochen) && ev.ausgleichWochen < 1) {
      arbzgVerstoesse.push(`Verlängerte Tageshöchstzeit (${ev.maxTagesstunden} h > ${ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich} h) erfordert nach § 3 ArbZG einen Ausgleichszeitraum (mindestens 1 Woche, höchstens ${ARBZG_UNTERGRENZE.ausgleichWochenMax} Wochen).`);
    }
    if (typeof ev.maxTagesstunden === "number" && Number.isFinite(ev.maxTagesstunden)
      && ev.maxTagesstunden > ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich
      && (ev.ausgleichWochen === null || ev.ausgleichWochen === undefined)) {
      warnungen.push(`Tageshöchstzeit (${ev.maxTagesstunden} h > ${ARBZG_UNTERGRENZE.maxTagesstundenOhneAusgleich} h) ohne angegebenen Ausgleichszeitraum — § 3 ArbZG prüfen.`);
    }
  }

  // Pausen + ArbZG § 4
  const pv = vorlage.pausenVorlage;
  if (!istObjekt(pv)) {
    fehler.push("pausenVorlage muss ein Objekt sein.");
  } else {
    /** @type {Array<[string, number]>} */
    const pausenRegeln = [["ab6h", ARBZG_UNTERGRENZE.pauseAb6hMin], ["ab9h", ARBZG_UNTERGRENZE.pauseAb9hMin]];
    for (const [k, min] of pausenRegeln) {
      const val = pv[k];
      if (val === null || val === undefined) continue;
      if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
        fehler.push(`pausenVorlage.${k} muss eine nicht-negative Zahl oder null sein.`);
      } else if (val < min) {
        arbzgVerstoesse.push(`Pause ${k} (${val} min) unterschreitet die gesetzliche Mindestgrenze nach § 4 ArbZG (${min} min).`);
      }
    }
  }

  const pruefeTeilProvenienz = (obj, wo) => {
    if (!istObjekt(obj)) { fehler.push(`${wo} muss ein Objekt sein.`); return; }
    if (obj.quelle !== null && obj.quelle !== undefined && typeof obj.quelle !== "string")
      fehler.push(`${wo}.quelle muss Zeichenkette oder null sein.`);
    if (obj.fundstelle !== null && obj.fundstelle !== undefined && typeof obj.fundstelle !== "string")
      fehler.push(`${wo}.fundstelle muss Zeichenkette oder null sein.`);
    if (!urlOk(obj.quellenUrl ?? null))
      fehler.push(`${wo}.quellenUrl muss eine https://-URL oder null sein.`);
    const ab = obj.gueltigAb !== undefined ? obj.gueltigAb : obj.gueltigVon;
    if (ab !== null && ab !== undefined && !tagGueltig(ab))
      fehler.push(`${wo}.gueltigAb ist kein gültiges Datum (JJJJ-MM-TT).`);
    if (obj.gueltigBis !== null && obj.gueltigBis !== undefined && !tagGueltig(obj.gueltigBis))
      fehler.push(`${wo}.gueltigBis ist kein gültiges Datum (JJJJ-MM-TT).`);
    if (tagGueltig(ab) && tagGueltig(obj.gueltigBis) && obj.gueltigBis < ab)
      fehler.push(`${wo}.gueltigBis liegt vor gueltigAb.`);
    if (obj.geprueftAm !== null && obj.geprueftAm !== undefined && zeitpunktIso(obj.geprueftAm) === null) {
      fehler.push(`${wo}.geprueftAm ist kein gültiges Datum (JJJJ-MM-TT oder ISO-Zeitstempel).`);
    } else if (tagGueltig(heute) && obj.geprueftAm !== null && obj.geprueftAm !== undefined) {
      const geprueftTag = zeitpunktIso(obj.geprueftAm)?.slice(0, 10);
      if (geprueftTag && geprueftTag > heute) fehler.push(`${wo}.geprueftAm darf nicht in der Zukunft liegen.`);
    }
    if (hatEigeneProvenienz(obj) && obj.pruefstatus === "geprueft" && effektiverTeilStatus(obj, vorlage, heute) !== "geprueft") {
      warnungen.push(`${wo}: als „geprueft“ markiert, Metadaten unvollständig oder abgelaufen — fail-closed nicht freigegeben.`);
    }
  };

  // Optionale Provenienz-Blöcke auf Einstellungsebene, § 7 ArbZG-Öffnung und Entgeltrunde
  if (vorlage.einstellungsProvenienz !== undefined && vorlage.einstellungsProvenienz !== null) {
    if (!istObjekt(vorlage.einstellungsProvenienz)) {
      fehler.push("einstellungsProvenienz muss ein Objekt oder null sein.");
    } else {
      for (const [k, p] of Object.entries(vorlage.einstellungsProvenienz)) {
        pruefeTeilProvenienz(p, `einstellungsProvenienz.${k}`);
      }
    }
  }
  if (vorlage.arbeitszeitOeffnung !== undefined && vorlage.arbeitszeitOeffnung !== null) {
    pruefeTeilProvenienz(vorlage.arbeitszeitOeffnung, "arbeitszeitOeffnung");
  }
  if (vorlage.entgeltrunde !== undefined && vorlage.entgeltrunde !== null) {
    pruefeTeilProvenienz(vorlage.entgeltrunde, "entgeltrunde");
    if (istObjekt(vorlage.entgeltrunde)) {
      if (vorlage.entgeltrunde.prozent !== null && vorlage.entgeltrunde.prozent !== undefined
        && (typeof vorlage.entgeltrunde.prozent !== "number" || !Number.isFinite(vorlage.entgeltrunde.prozent) || vorlage.entgeltrunde.prozent < 0)) {
        fehler.push("entgeltrunde.prozent muss eine nicht-negative Zahl oder null sein.");
      }
      if (vorlage.entgeltrunde.wirksamAb !== null && vorlage.entgeltrunde.wirksamAb !== undefined && !tagGueltig(vorlage.entgeltrunde.wirksamAb)) {
        fehler.push("entgeltrunde.wirksamAb ist kein gültiges Datum (JJJJ-MM-TT).");
      }
    }
  }

  // Zuschlagssätze: keine erfundenen Werte zulassen, unbekannt + Wert widersprüchlich abweisen
  if (!Array.isArray(vorlage.zuschlagssaetze)) {
    fehler.push("zuschlagssaetze muss eine Liste sein.");
  } else {
    const geseheneIds = new Set();
    const geseheneDiffKeys = new Set();
    vorlage.zuschlagssaetze.forEach((z, idx) => {
      const wo = `zuschlagssaetze[${idx}]`;
      if (!istObjekt(z)) { fehler.push(`${wo} muss ein Objekt sein.`); return; }
      if (z.id !== undefined) {
        if (!voll(z.id) || steuerzeichen(z.id)) fehler.push(`${wo}.id muss eine nicht-leere Zeichenkette ohne Steuerzeichen sein.`);
        else if (geseheneIds.has(z.id.trim())) fehler.push(`${wo}.id „${z.id.trim()}“ ist doppelt vergeben.`);
        else geseheneIds.add(z.id.trim());
      }
      if (!voll(z.name) || steuerzeichen(z.name)) fehler.push(`${wo}.name fehlt.`);
      if (!voll(z.art) || steuerzeichen(z.art)) fehler.push(`${wo}.art fehlt.`);
      const diffKey = voll(z.id) ? z.id.trim() : (voll(z.art) ? z.art.trim() : null);
      if (diffKey) {
        if (geseheneDiffKeys.has(diffKey)) fehler.push(`${wo}: doppelter Diff-Schlüssel „zuschlag.${diffKey}“ (bitte eindeutige id vergeben).`);
        else geseheneDiffKeys.add(diffKey);
      }
      if (!BERECHNUNGSARTEN.includes(z.berechnungsart)) {
        fehler.push(`${wo}.berechnungsart ungültig (erwartet: ${BERECHNUNGSARTEN.join(", ")}).`);
      }
      if (typeof z.aktiv !== "boolean") {
        fehler.push(`${wo}.aktiv muss boolean sein.`);
      }
      if (z.wert !== null && (typeof z.wert !== "number" || !Number.isFinite(z.wert) || z.wert < 0)) {
        fehler.push(`${wo}.wert muss eine nicht-negative Zahl oder null sein.`);
      }
      if (z.berechnungsart === "prozent" && typeof z.wert === "number" && Number.isFinite(z.wert) && z.wert > 1000) {
        fehler.push(`${wo}.wert darf bei berechnungsart „prozent“ höchstens 1000 sein.`);
      }
      if (z.berechnungsart === "unbekannt" && z.wert !== null) {
        fehler.push(`${wo}: berechnungsart „unbekannt“ darf keinen numerischen wert tragen.`);
      }
      if (z.wert === null && z.aktiv === true) {
        fehler.push(`${wo} (${z.name}): aktiv ohne festgelegten Wert (null) ist nicht zulässig — bitte erst nach Verifizierung aktivieren.`);
      }
      if (z.zeitraumVon !== undefined && z.zeitraumVon !== null && !ZEIT.test(z.zeitraumVon)) {
        fehler.push(`${wo}.zeitraumVon muss HH:MM oder null sein.`);
      }
      if (z.zeitraumBis !== undefined && z.zeitraumBis !== null && !ZEIT_BIS.test(z.zeitraumBis)) {
        fehler.push(`${wo}.zeitraumBis muss HH:MM (inkl. 24:00) oder null sein.`);
      }
      const hatZeitVon = z.zeitraumVon !== undefined && z.zeitraumVon !== null;
      const hatZeitBis = z.zeitraumBis !== undefined && z.zeitraumBis !== null;
      if (hatZeitVon !== hatZeitBis) {
        warnungen.push(`${wo}: zeitraumVon und zeitraumBis sind unvollständig — Freigabe bis zur Vervollständigung gesperrt.`);
      } else if (hatZeitVon && ZEIT.test(z.zeitraumVon) && ZEIT_BIS.test(z.zeitraumBis) && z.zeitraumVon === z.zeitraumBis) {
        fehler.push(`${wo}: zeitraumVon und zeitraumBis dürfen nicht identisch sein.`);
      }
      if (z.bedingung !== undefined && z.bedingung !== null && typeof z.bedingung !== "string") {
        fehler.push(`${wo}.bedingung muss Zeichenkette oder null sein.`);
      }
      if (z.bezugsbasis !== undefined && z.bezugsbasis !== null && !BEZUGSBASEN.includes(z.bezugsbasis)) {
        fehler.push(`${wo}.bezugsbasis ungültig (erwartet: ${BEZUGSBASEN.join(", ")}).`);
      }
      if (z.kumulativMitNacht !== undefined && z.kumulativMitNacht !== null && typeof z.kumulativMitNacht !== "boolean") {
        fehler.push(`${wo}.kumulativMitNacht muss boolean oder null sein.`);
      }
      if (hatEigeneProvenienz(z)) pruefeTeilProvenienz(z, wo);
      if (z.wert === null) {
        warnungen.push(`${wo} (${z.name}): Wert ist ${UNBESTIMMT_WERT_LABEL} (null).`);
      }
    });
  }

  // Bereitschaftsvorlage (Schablone)
  if (!Array.isArray(vorlage.bereitschaftsVorlage)) {
    fehler.push("bereitschaftsVorlage muss eine Liste sein.");
  } else {
    const geseheneStufen = new Set();
    vorlage.bereitschaftsVorlage.forEach((b, idx) => {
      const wo = `bereitschaftsVorlage[${idx}]`;
      if (!istObjekt(b)) { fehler.push(`${wo} muss ein Objekt sein.`); return; }
      if (!voll(b.stufe) || steuerzeichen(b.stufe) || !voll(b.bezeichnung) || steuerzeichen(b.bezeichnung)) fehler.push(`${wo}: stufe und bezeichnung sind Pflicht.`);
      else if (geseheneStufen.has(b.stufe.trim())) fehler.push(`${wo}.stufe „${b.stufe.trim()}“ ist doppelt vergeben.`);
      else geseheneStufen.add(b.stufe.trim());
      if (b.faktor !== null && (typeof b.faktor !== "number" || !Number.isFinite(b.faktor) || b.faktor < 0 || b.faktor > 1)) {
        fehler.push(`${wo}.faktor muss zwischen 0 und 1 liegen oder null sein.`);
      }
      if (b.abProzent !== undefined && b.abProzent !== null && (typeof b.abProzent !== "number" || !Number.isFinite(b.abProzent) || b.abProzent < 0 || b.abProzent > 100)) {
        fehler.push(`${wo}.abProzent muss zwischen 0 und 100 liegen oder null sein.`);
      }
      if (b.bisProzent !== undefined && b.bisProzent !== null && (typeof b.bisProzent !== "number" || !Number.isFinite(b.bisProzent) || b.bisProzent < 0 || b.bisProzent > 100)) {
        fehler.push(`${wo}.bisProzent muss zwischen 0 und 100 liegen oder null sein.`);
      }
      if (typeof b.abProzent === "number" && Number.isFinite(b.abProzent) && typeof b.bisProzent === "number" && Number.isFinite(b.bisProzent) && b.abProzent > b.bisProzent) {
        fehler.push(`${wo}: abProzent darf nicht größer als bisProzent sein.`);
      }
      if (hatEigeneProvenienz(b)) pruefeTeilProvenienz(b, wo);
    });
  }

  if (vorlage.ruhezeitHinweis !== null && vorlage.ruhezeitHinweis !== undefined && typeof vorlage.ruhezeitHinweis !== "string")
    fehler.push("ruhezeitHinweis muss Zeichenkette oder null sein.");
  if (!Array.isArray(vorlage.hinweise) || vorlage.hinweise.some((h) => typeof h !== "string"))
    fehler.push("hinweise muss eine Liste von Zeichenketten sein.");
  if (!Array.isArray(vorlage.offeneFreigaben) || vorlage.offeneFreigaben.some((h) => typeof h !== "string"))
    fehler.push("offeneFreigaben muss eine Liste von Zeichenketten sein.");
  if (Array.isArray(vorlage.offeneFreigaben) && vorlage.offeneFreigaben.length > 0) {
    warnungen.push(`${vorlage.offeneFreigaben.length} offene Freigabepunkt(e) vorhanden.`);
  }

  const grundgeruest = istGrundgeruest(vorlage, { heute });
  const grundgeruestHinweis = grundgeruest ? GRUNDGERUEST_LABEL : null;
  if (grundgeruest) warnungen.push(GRUNDGERUEST_LABEL);
  const wirkungEffektiv = grundgeruest && wirkung === "voll" ? "hinweis" : wirkung;

  fehler.push(...arbzgVerstoesse);
  return { ok: fehler.length === 0, fehler, warnungen, arbzgVerstoesse, pruefstatus, wirkung: wirkungEffektiv, grundgeruest, grundgeruestHinweis };
}

/** Liste aller abgeschlossenen Monate (JJJJ-MM) am Betrieb. */
function abgeschlosseneMonateVon(mandant) {
  const ma = istObjekt(mandant) && istObjekt(mandant[ABSCHLUSS_FELD]) ? mandant[ABSCHLUSS_FELD] : {};
  return Object.keys(ma).filter((ym) => monatAbgeschlossen(mandant, ym)).sort();
}

/**
 * Erzeugt eine unveränderliche Vorschau (Alt → Neu Diff) für die Anwendung einer Tarifvorlage.
 * Verweigert fail-closed bei:
 *   - Schemaverstoß oder ArbZG §§ 3–5 Unterschreitung (`ARBZG_UNTERGRENZE` / `VORLAGE_UNGUELTIG`)
 *   - Rückwirkung in abgeschlossene Monate (`MONAT_ABGESCHLOSSEN`)
 * Überschreibt niemals `null`-Felder oder aktive Bereitschaftsstufen.
 * @param {any} mandant
 * @param {any} vorlage
 * @param {{ wirksamAb?: string, heute?: string }} [opt]
 */
export function tarifvorlageAnwendenVorschau(mandant, vorlage, { wirksamAb, heute } = {}) {
  if (heute !== undefined && heute !== null && !tagGueltig(heute)) {
    return {
      ok: false,
      code: "DATUM_UNGUELTIG",
      grund: "heute ist kein gültiges Kalenderdatum (JJJJ-MM-TT).",
      fehler: ["heute ungültig."],
      arbzgVerstoesse: [],
      warnungen: [],
      pruefstatus: "vorlaeufig",
      wirkung: "hinweis",
      grundgeruest: true,
      grundgeruestHinweis: GRUNDGERUEST_LABEL,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  if (wirksamAb !== undefined && wirksamAb !== null && !monatOderTagGueltig(wirksamAb)) {
    return {
      ok: false,
      code: "DATUM_UNGUELTIG",
      grund: "wirksamAb ist kein gültiges Kalenderdatum (JJJJ-MM oder JJJJ-MM-TT).",
      fehler: ["wirksamAb ungültig."],
      arbzgVerstoesse: [],
      warnungen: [],
      pruefstatus: "vorlaeufig",
      wirkung: "hinweis",
      grundgeruest: true,
      grundgeruestHinweis: GRUNDGERUEST_LABEL,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  const pr = pruefeTarifvorlage(vorlage, { heute });
  if (pr.arbzgVerstoesse.length > 0) {
    return {
      ok: false,
      code: "ARBZG_UNTERGRENZE",
      grund: pr.arbzgVerstoesse[0],
      fehler: pr.fehler,
      arbzgVerstoesse: pr.arbzgVerstoesse,
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  if (!pr.ok) {
    return {
      ok: false,
      code: "VORLAGE_UNGUELTIG",
      grund: pr.fehler[0] || "Tarifvorlage ungültig.",
      fehler: pr.fehler,
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }

  // Monatsabschluss-Schutz: fehlender Stichtag fail-closed abweisen!
  const zielRoh = wirksamAb ?? vorlageGueltigAb(vorlage) ?? heute ?? null;
  const zielMonat = zielRoh && monatOderTagGueltig(zielRoh) ? monatVon(zielRoh) : null;
  if (!zielMonat) {
    return {
      ok: false,
      code: "DATUM_FEHLT",
      grund: "Stichtag fehlt (wirksamAb, gueltigVon oder heute erforderlich) — Monatsabschluss-Schutz kann nicht übersprungen werden.",
      fehler: ["Stichtag fehlt."],
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }
  const gesperrt = abgeschlosseneMonateVon(mandant).filter((ym) => ym >= zielMonat);
  if (monatAbgeschlossen(mandant, zielMonat) || gesperrt.length > 0) {
    const betroffen = gesperrt.length ? gesperrt : [zielMonat];
    return {
      ok: false,
      code: "MONAT_ABGESCHLOSSEN",
      grund: `Rückwirkende Änderung nicht erlaubt: abgeschlossene(r) Monat(e) betroffen (${betroffen.join(", ")}).`,
      fehler: [`Abgeschlossener Monat betroffen: ${betroffen.join(", ")}.`],
      betroffeneMonate: betroffen,
      arbzgVerstoesse: [],
      warnungen: pr.warnungen,
      pruefstatus: pr.pruefstatus,
      wirkung: pr.wirkung,
      grundgeruest: pr.grundgeruest,
      grundgeruestHinweis: pr.grundgeruestHinweis,
      diff: [],
      ueberschreibtAktiveStufen: false,
      snapshotHash: tarifvorlageSnapshotHash(vorlage),
    };
  }

  const m = istObjekt(mandant) ? mandant : {};
  const altE = istObjekt(m.einstellungen) ? m.einstellungen : {};
  const altP = istObjekt(altE.pausen) ? altE.pausen : {};
  const diff = [];

  for (const [k, nach] of Object.entries(vorlage.einstellungenVorlage)) {
    const von = Object.prototype.hasOwnProperty.call(altE, k) ? altE[k] : null;
    if (nach === null || nach === undefined) {
      diff.push({ bereich: "einstellungen", feld: k, von, nach: null, aktion: "uebersprungen_null" });
    } else if (kanonisch(von) !== kanonisch(nach)) {
      diff.push({ bereich: "einstellungen", feld: k, von, nach, aktion: "aendern" });
    } else {
      diff.push({ bereich: "einstellungen", feld: k, von, nach, aktion: "unveraendert" });
    }
  }

  for (const k of ["ab6h", "ab9h"]) {
    const von = Object.prototype.hasOwnProperty.call(altP, k) ? altP[k] : null;
    const nach = vorlage.pausenVorlage[k];
    if (nach === null || nach === undefined) {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach: null, aktion: "uebersprungen_null" });
    } else if (von !== nach) {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach, aktion: "aendern" });
    } else {
      diff.push({ bereich: "pausen", feld: `pausen.${k}`, von, nach, aktion: "unveraendert" });
    }
  }

  const altZ = Array.isArray(m.zuschlaege) ? m.zuschlaege : [];
  const artAnzahl = new Map();
  for (const z of vorlage.zuschlagssaetze) {
    const artKey = z.art.trim();
    artAnzahl.set(artKey, (artAnzahl.get(artKey) || 0) + 1);
  }
  for (const z of vorlage.zuschlagssaetze) {
    const zId = voll(z.id) ? z.id.trim() : null;
    const zArt = z.art.trim();
    const feldKey = `zuschlag.${zId || zArt}`;
    const teilStatus = effektiverTeilStatus(z, vorlage, heute);
    const teilNurHinweis = teilStatus !== "geprueft" || pr.pruefstatus !== "geprueft" || pr.grundgeruest;
    const bisher = (zId ? altZ.find((x) => istObjekt(x) && typeof x.id === "string" && x.id.trim() === zId) : null)
      || (artAnzahl.get(zArt) === 1 ? altZ.find((x) => istObjekt(x) && x.art === zArt) : null)
      || null;
    if (z.wert === null) {
      diff.push({ bereich: "zuschlagssaetze", feld: feldKey, von: bisher, nach: { ...z }, aktion: "uebersprungen_null", pruefstatus: teilStatus, nurHinweis: teilNurHinweis });
    } else if (!bisher || kanonisch(bisher) !== kanonisch({ ...bisher, name: z.name, art: z.art, berechnungsart: z.berechnungsart, wert: z.wert, aktiv: z.aktiv })) {
      diff.push({ bereich: "zuschlagssaetze", feld: feldKey, von: bisher, nach: { ...z }, aktion: "aendern", pruefstatus: teilStatus, nurHinweis: teilNurHinweis });
    } else {
      diff.push({ bereich: "zuschlagssaetze", feld: feldKey, von: bisher, nach: { ...z }, aktion: "unveraendert", pruefstatus: teilStatus, nurHinweis: teilNurHinweis });
    }
  }

  // Bereitschaftsvorlage: nur als Schablone, niemals Überschreiben aktiver Stufen!
  const aktiveStufen = Array.isArray(m.bereitschaftStufen) ? m.bereitschaftStufen : [];
  if (vorlage.bereitschaftsVorlage.length > 0) {
    diff.push({
      bereich: "bereitschaftsVorlage",
      feld: "bereitschaftStufen",
      von: `${aktiveStufen.length} aktive Stufe(n)`,
      nach: `${vorlage.bereitschaftsVorlage.length} Schablone(n) — keine Überschreibung`,
      aktion: "schablone",
    });
  }

  const gueltigAbZiel = vorlageGueltigAb(vorlage);
  const zielTag = typeof zielRoh === "string" && tagGueltig(zielRoh) ? zielRoh : `${zielMonat}-01`;
  const ausserhalbGueltigkeit = (tagGueltig(gueltigAbZiel) && zielTag < gueltigAbZiel)
    || (tagGueltig(vorlage.gueltigBis) && zielTag > vorlage.gueltigBis);
  const warnungen = [...pr.warnungen];
  if (ausserhalbGueltigkeit) {
    warnungen.push(`Zielstichtag (${zielTag}) liegt außerhalb des Gültigkeitszeitraums (${gueltigAbZiel || "offen"} bis ${vorlage.gueltigBis || "offen"}) — nicht direkt anwendbar.`);
  }
  const geaendert = diff.filter((d) => d.aktion === "aendern");
  const snapshotHash = tarifvorlageSnapshotHash(vorlage);
  const vorherHash = sha256Hex(kanonisch({
    einstellungen: altE,
    zuschlaege: altZ,
    bereitschaftStufen: aktiveStufen,
  }));
  const freigabeOffen = pr.pruefstatus !== "geprueft" || vorlage.offeneFreigaben.length > 0 || ausserhalbGueltigkeit;

  return {
    ok: true,
    vorlageId: vorlage.id,
    version: vorlage.version,
    wirksamAb: zielMonat,
    pruefstatus: pr.pruefstatus,
    wirkung: ausserhalbGueltigkeit ? "hinweis" : pr.wirkung,
    grundgeruest: pr.grundgeruest,
    grundgeruestHinweis: pr.grundgeruestHinweis,
    freigabeOffen,
    anwendbar: !freigabeOffen && !pr.grundgeruest && pr.pruefstatus === "geprueft",
    nurHinweis: pr.pruefstatus !== "geprueft" || pr.grundgeruest || ausserhalbGueltigkeit,
    warnungen,
    fehler: [],
    arbzgVerstoesse: [],
    offeneFreigaben: [...vorlage.offeneFreigaben],
    hinweise: [...vorlage.hinweise],
    ruhezeitHinweis: vorlage.ruhezeitHinweis ?? null,
    bereitschaftsSchablone: vorlage.bereitschaftsVorlage.map((b) => ({ ...b })),
    bereitschaftsHinweis: "Bereitschaftsstufen werden nur als Schablone bereitgestellt — aktive Stufen bleiben unverändert.",
    ueberschreibtAktiveStufen: false,
    diff,
    geaendertAnzahl: geaendert.length,
    snapshotHash,
    vorherHash,
  };
}

const hashHistorienEintrag = (e) => {
  const { hash: _h, ...rest } = e;
  void _h;
  return sha256Hex(kanonisch(rest));
};

/**
 * Hängt einen unveränderlichen Historieneintrag (append-only, SHA-256-verkettet) an.
 * Verweigert bei defekter bestehender Kette (fail-closed).
 * @param {readonly any[]} historie
 * @param {{ vorlage: any, wirksamAb?: string|null, am: string, durch: string, aktion?: string, diff?: any[], heute?: string }} angaben
 */
export function tarifvorlageHistorieAnhaengen(historie, angaben) {
  if (!Array.isArray(historie)) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: "Historie muss eine Liste sein." };
  const pr = pruefeTarifvorlagenHistorie(historie);
  if (pr.ok === false) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: pr.grund };
  if (!angaben || !istObjekt(angaben.vorlage)) return { ok: false, code: "VORLAGE_FEHLT", grund: "Vorlage fehlt." };
  if (!voll(angaben.am) || !voll(angaben.durch)) return { ok: false, code: "HERKUNFT_FEHLT", grund: "Zeitpunkt (am) und Person/Stelle (durch) sind Pflicht." };
  if (angaben.heute !== undefined && angaben.heute !== null && !tagGueltig(angaben.heute)) {
    return { ok: false, code: "DATUM_UNGUELTIG", grund: "heute ist kein gültiges Datum (JJJJ-MM-TT)." };
  }
  if (angaben.wirksamAb !== undefined && angaben.wirksamAb !== null && !monatOderTagGueltig(angaben.wirksamAb)) {
    return { ok: false, code: "DATUM_UNGUELTIG", grund: "wirksamAb ist kein gültiges Datum (JJJJ-MM oder JJJJ-MM-TT)." };
  }

  const v = angaben.vorlage;
  if (!voll(v.id) || !TARIF_FAMILIEN.includes(v.familie) || !voll(v.version)) {
    return { ok: false, code: "VORLAGE_UNGUELTIG", grund: "Vorlage benötigt gültige id, familie und version." };
  }
  const status = effektiverVorlagenStatus(v, angaben.heute);

  const vorher = historie.length ? historie[historie.length - 1].hash : NULL_HASH;
  const kern = {
    nr: historie.length + 1,
    aktion: voll(angaben.aktion) ? angaben.aktion.trim() : "vorschau",
    vorlageId: v.id,
    familie: v.familie,
    version: v.version,
    pruefstatus: status,
    stand: v.stand ?? null,
    quelle: v.quelle ?? null,
    wirksamAb: angaben.wirksamAb ?? null,
    am: angaben.am.trim(),
    durch: angaben.durch.trim(),
    snapshotHash: tarifvorlageSnapshotHash(v),
    diffAnzahl: Array.isArray(angaben.diff) ? angaben.diff.filter((d) => d && d.aktion === "aendern").length : 0,
    vorher,
  };
  const eintrag = Object.freeze({ ...kern, hash: hashHistorienEintrag(kern) });
  return { ok: true, historie: Object.freeze([...historie, eintrag]), eintrag };
}

const PARAMETER_BEREICHE = Object.freeze(["zuschlagssaetze", "einstellungenVorlage", "pausenVorlage", "geltung", "bereitschaftsVorlage", "einstellungsProvenienz", "entgeltrunde", "arbeitszeitOeffnung"]);
const PAUSEN_FELDER = Object.freeze(["ab6h", "ab9h"]);
const steuerzeichen = (w) => /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(w);
const textFeldOk = (w, max = 500) => typeof w === "string" && !steuerzeichen(w) && w.trim().length > 0 && w.trim().length <= max;

/** Welche Werte ein Belegblock (einstellungsProvenienz) bestätigt — erst wenn sie gesetzt sind, ist eine Bestätigung zulässig. */
const PROVENIENZ_ABHAENGIGKEIT = Object.freeze({
  nachtfenster: Object.freeze([["einstellungenVorlage", "nachtVon"], ["einstellungenVorlage", "nachtBis"]]),
  arbeitszeit: Object.freeze([["einstellungenVorlage", "wochenstunden"], ["einstellungenVorlage", "ruhezeit"], ["einstellungenVorlage", "maxTagesstunden"], ["einstellungenVorlage", "ausgleichWochen"]]),
  urlaub: Object.freeze([["einstellungenVorlage", "urlaubsanspruch"]]),
  pausen: Object.freeze([["pausenVorlage", "ab6h"], ["pausenVorlage", "ab9h"]]),
});
const feldGesetzt = (vorlage, bereich, feld) => istObjekt(vorlage[bereich]) && typeof vorlage[bereich][feld] === "number" && Number.isFinite(vorlage[bereich][feld])
  || (istObjekt(vorlage[bereich]) && typeof vorlage[bereich][feld] === "string" && vorlage[bereich][feld].length > 0);

/** Gemeinsame Vorprüfung aller Änderungswege: Vorlage, Historie (Kette + Bezug zur Vorlage) und Stichtag. */
function vorpruefungAenderung(vorlage, historie, heute) {
  if (!istObjekt(vorlage)) return { ok: false, code: "VORLAGE_UNGUELTIG", grund: "Vorlage muss ein Objekt sein." };
  if (!Array.isArray(historie)) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: "Historie muss eine Liste sein." };
  const hPr = pruefeTarifvorlagenHistorie(historie);
  if (hPr.ok === false) return { ok: false, code: "HISTORIE_UNGUELTIG", grund: hPr.grund };
  if (historie.length > 0) {
    const letzter = historie[historie.length - 1];
    if (letzter.vorlageId !== vorlage.id || letzter.snapshotHash !== tarifvorlageSnapshotHash(vorlage)) {
      return { ok: false, code: "HISTORIE_UNGUELTIG", grund: "Historie passt nicht zur Ausgangsvorlage (vorlageId oder letzter snapshotHash weicht ab)." };
    }
  }
  if (!tagGueltig(heute)) return { ok: false, code: "DATUM_UNGUELTIG", grund: "heute ist Pflicht (JJJJ-MM-TT)." };
  return null;
}

/** Gemeinsame Prüfung von Herkunft (durch/am), Begründung und Provenienz-Angaben. Liefert `{ fehler }` oder die normalisierten Werte. */
function herkunftUndProvenienz(angaben, heute, { geprueftPflicht = false } = {}) {
  if (!textFeldOk(angaben.durch, 500) || !textFeldOk(angaben.am, 100)) {
    return { fehler: { code: "HERKUNFT_FEHLT", grund: "Zeitpunkt (am) und Person/Stelle (durch, höchstens 500 Zeichen, ohne Steuerzeichen) sind Pflicht." } };
  }
  if (typeof angaben.begruendung !== "string" || steuerzeichen(angaben.begruendung)
    || angaben.begruendung.trim().length < 10 || angaben.begruendung.trim().length > 500) {
    return { fehler: { code: "BEGRUENDUNG_UNGUELTIG", grund: "Begründung ist Pflicht (10 bis 500 Zeichen, ohne Steuerzeichen)." } };
  }
  if (!textFeldOk(angaben.quelle, 500) || !textFeldOk(angaben.fundstelle, 500)) {
    return { fehler: { code: "PROVENIENZ_FEHLT", grund: "Quelle und Fundstelle sind Pflicht (höchstens 500 Zeichen, ohne Steuerzeichen)." } };
  }
  const quellenUrl = angaben.quellenUrl === undefined ? null : angaben.quellenUrl;
  if (!urlOk(quellenUrl)) return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "quellenUrl muss eine https://-URL oder null sein." } };
  if (!tagGueltig(angaben.gueltigAb)) {
    return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "gueltigAb ist Pflicht (JJJJ-MM-TT)." } };
  }
  const gueltigBis = angaben.gueltigBis === undefined ? null : angaben.gueltigBis;
  if (gueltigBis !== null && !tagGueltig(gueltigBis)) {
    return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "gueltigBis muss JJJJ-MM-TT oder null sein." } };
  }
  if (gueltigBis !== null && gueltigBis < angaben.gueltigAb) {
    return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "gueltigBis liegt vor gueltigAb." } };
  }
  const geprueftAm = angaben.geprueftAm === undefined ? null : angaben.geprueftAm;
  if (geprueftAm === null && geprueftPflicht) {
    return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist für die Freigabe Pflicht." } };
  }
  if (geprueftAm !== null) {
    const iso = zeitpunktIso(geprueftAm);
    if (!iso) return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist kein gültiges Datum (JJJJ-MM-TT oder ISO-Zeitstempel)." } };
    if (iso.slice(0, 10) > heute) {
      return { fehler: { code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm darf nicht in der Zukunft liegen." } };
    }
  }
  return { quellenUrl, gueltigBis, geprueftAm };
}

/**
 * Validierter, unveränderlicher Konfigurations- und Audit-Weg zum Eintragen eines offenen
 * Tarifparameters (`wert: null`, Einstellungen, Pausen oder Geltungsbereich) in eine Vorlage.
 * Verweigert fail-closed ohne vollständige Provenienz, gültige Begründung, ArbZG-Konformität
 * oder bei defekter Historie; bewahrt `pruefstatus: "vorlaeufig"` und `grundgeruest: true`,
 * solange irgendein anderes Pflicht- oder Zuschlagsfeld noch offen ist.
 *
 * @param {any} vorlage
 * @param {readonly any[]} historie
 * @param {{
 *   bereich: string,
 *   schluessel: string,
 *   wert?: any,
 *   berechnungsart?: string,
 *   aktiv?: boolean,
 *   quelle: string,
 *   fundstelle: string,
 *   quellenUrl?: string | null,
 *   gueltigAb: string,
 *   gueltigBis?: string | null,
 *   geprueftAm?: string | null,
 *   begruendung: string,
 *   durch: string,
 *   am: string,
 * }} angaben
 * @param {{ heute?: string }} [opt]
 */
export function tarifvorlageParameterEintragen(vorlage, historie, angaben, { heute } = {}) {
  const vor = vorpruefungAenderung(vorlage, historie, heute);
  if (vor) return vor;
  if (!istObjekt(angaben)) return { ok: false, code: "ANGABEN_UNGUELTIG", grund: "Angaben fehlen." };
  if (!PARAMETER_BEREICHE.includes(angaben.bereich)) {
    return { ok: false, code: "BEREICH_UNGUELTIG", grund: `Unbekannter Bereich (erwartet: ${PARAMETER_BEREICHE.join(", ")}).` };
  }
  if (!voll(angaben.schluessel)) return { ok: false, code: "SCHLUESSEL_FEHLT", grund: "schluessel fehlt." };
  const prov = herkunftUndProvenienz(angaben, heute);
  if (prov.fehler) return { ok: false, ...prov.fehler };
  const { quellenUrl, gueltigBis, geprueftAm } = prov;

  const schluessel = angaben.schluessel.trim();
  const baueTeilProv = (istNullWert) => ({
    quelle: angaben.quelle.trim(),
    fundstelle: angaben.fundstelle.trim(),
    quellenUrl,
    gueltigAb: angaben.gueltigAb,
    gueltigBis,
    geprueftAm,
    pruefstatus: istNullWert ? "vorlaeufig" : kanonischerStatus({
      pruefstatus: geprueftAm !== null ? "geprueft" : "vorlaeufig",
      quelle: angaben.quelle.trim(),
      fundstelle: angaben.fundstelle.trim(),
      version: vorlage.version,
      gueltigAb: angaben.gueltigAb,
      gueltigBis,
      geprueftAm,
    }, { herkunft: "kanonisch", heute }),
  });

  let kandidat = null;
  let altWert = null;
  let neuWert = null;

  if (angaben.bereich === "zuschlagssaetze") {
    if (!Array.isArray(vorlage.zuschlagssaetze)) {
      return { ok: false, code: "VORLAGE_UNGUELTIG", grund: "zuschlagssaetze muss eine Liste sein." };
    }
    const perId = vorlage.zuschlagssaetze.findIndex((z) => istObjekt(z) && voll(z.id) && z.id.trim() === schluessel);
    const artTreffer = vorlage.zuschlagssaetze
      .map((z, i) => (istObjekt(z) && voll(z.art) && z.art.trim() === schluessel ? i : -1))
      .filter((i) => i >= 0);
    const idx = perId >= 0 ? perId : (artTreffer.length === 1 ? artTreffer[0] : -1);
    if (idx < 0) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Zuschlagssatz „${schluessel}“ nicht eindeutig gefunden.` };
    }
    const alt = vorlage.zuschlagssaetze[idx];
    const berechnungsart = angaben.berechnungsart !== undefined ? angaben.berechnungsart : alt.berechnungsart;
    const wert = angaben.wert !== undefined ? angaben.wert : alt.wert;
    const aktiv = angaben.aktiv !== undefined ? angaben.aktiv : alt.aktiv;
    if (wert === null && geprueftAm !== null) {
      return { ok: false, code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist bei wert: null nicht zulässig — offene Werte bleiben vorlaeufig." };
    }
    const neuEintrag = { ...alt, berechnungsart, wert, aktiv, ...baueTeilProv(wert === null) };
    altWert = alt;
    neuWert = neuEintrag;
    kandidat = {
      ...vorlage,
      zuschlagssaetze: vorlage.zuschlagssaetze.map((z, i) => (i === idx ? neuEintrag : z)),
    };
  } else if (angaben.bereich === "einstellungenVorlage") {
    if (!istObjekt(vorlage.einstellungenVorlage) || !Object.prototype.hasOwnProperty.call(vorlage.einstellungenVorlage, schluessel)) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Einstellungsfeld „${schluessel}“ existiert nicht.` };
    }
    if (angaben.wert === undefined) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: `einstellungenVorlage.${schluessel}: wert darf nicht undefined sein.` };
    }
    if (angaben.wert === null && geprueftAm !== null) {
      return { ok: false, code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist bei wert: null nicht zulässig — offene Werte bleiben vorlaeufig." };
    }
    altWert = vorlage.einstellungenVorlage[schluessel];
    neuWert = angaben.wert;
    kandidat = {
      ...vorlage,
      einstellungenVorlage: { ...vorlage.einstellungenVorlage, [schluessel]: angaben.wert },
      einstellungsProvenienz: {
        ...(istObjekt(vorlage.einstellungsProvenienz) ? vorlage.einstellungsProvenienz : {}),
        [schluessel]: baueTeilProv(angaben.wert === null),
      },
    };
  } else if (angaben.bereich === "pausenVorlage") {
    if (!PAUSEN_FELDER.includes(schluessel) || !istObjekt(vorlage.pausenVorlage)) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Pausenfeld „${schluessel}“ existiert nicht.` };
    }
    if (angaben.wert === undefined) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: `pausenVorlage.${schluessel}: wert darf nicht undefined sein.` };
    }
    if (angaben.wert === null && geprueftAm !== null) {
      return { ok: false, code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist bei wert: null nicht zulässig — offene Werte bleiben vorlaeufig." };
    }
    altWert = vorlage.pausenVorlage[schluessel];
    neuWert = angaben.wert;
    kandidat = {
      ...vorlage,
      pausenVorlage: { ...vorlage.pausenVorlage, [schluessel]: angaben.wert },
      einstellungsProvenienz: {
        ...(istObjekt(vorlage.einstellungsProvenienz) ? vorlage.einstellungsProvenienz : {}),
        [`pausen.${schluessel}`]: baueTeilProv(angaben.wert === null),
      },
    };
  } else if (angaben.bereich === "bereitschaftsVorlage") {
    if (!Array.isArray(vorlage.bereitschaftsVorlage)) {
      return { ok: false, code: "VORLAGE_UNGUELTIG", grund: "bereitschaftsVorlage muss eine Liste sein." };
    }
    const idx = vorlage.bereitschaftsVorlage.findIndex((b) => istObjekt(b) && voll(b.stufe) && b.stufe.trim() === schluessel);
    if (idx < 0) return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Bereitschaftsstufe „${schluessel}“ nicht gefunden.` };
    if (angaben.wert === undefined) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: `bereitschaftsVorlage.${schluessel}: wert (Faktor) darf nicht undefined sein.` };
    }
    if (angaben.wert !== null && (typeof angaben.wert !== "number" || !Number.isFinite(angaben.wert) || angaben.wert < 0 || angaben.wert > 1)) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: `bereitschaftsVorlage.${schluessel}: Faktor muss zwischen 0 und 1 liegen oder null sein.` };
    }
    if (angaben.wert === null && geprueftAm !== null) {
      return { ok: false, code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist bei wert: null nicht zulässig — offene Werte bleiben vorlaeufig." };
    }
    const alt = vorlage.bereitschaftsVorlage[idx];
    altWert = alt;
    neuWert = { ...alt, faktor: angaben.wert, ...baueTeilProv(angaben.wert === null) };
    kandidat = {
      ...vorlage,
      bereitschaftsVorlage: vorlage.bereitschaftsVorlage.map((b, i) => (i === idx ? neuWert : b)),
    };
  } else if (angaben.bereich === "einstellungsProvenienz") {
    const bloecke = istObjekt(vorlage.einstellungsProvenienz) ? vorlage.einstellungsProvenienz : null;
    if (!bloecke || !Object.prototype.hasOwnProperty.call(bloecke, schluessel)) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Belegblock „${schluessel}“ existiert nicht.` };
    }
    if (angaben.wert !== undefined && angaben.wert !== null) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: "Ein Belegblock bestätigt nur Quelle und Fundstelle — Werte über den jeweiligen Bereich eintragen." };
    }
    if (geprueftAm !== null) {
      const offen = (PROVENIENZ_ABHAENGIGKEIT[schluessel] || [])
        .filter(([bereich, feld]) => !feldGesetzt(vorlage, bereich, feld)).map(([bereich, feld]) => `${bereich}.${feld}`);
      if (offen.length > 0) {
        return { ok: false, code: "WERT_OFFEN", grund: `Beleg „${schluessel}“ kann erst bestätigt werden, wenn die zugehörigen Werte eingetragen sind (offen: ${offen.join(", ")}).`, offen };
      }
    }
    altWert = bloecke[schluessel];
    neuWert = { ...(istObjekt(altWert) ? altWert : {}), ...baueTeilProv(false) };
    kandidat = { ...vorlage, einstellungsProvenienz: { ...bloecke, [schluessel]: neuWert } };
  } else if (angaben.bereich === "entgeltrunde" || angaben.bereich === "arbeitszeitOeffnung") {
    const block = vorlage[angaben.bereich];
    const erlaubt = angaben.bereich === "entgeltrunde" ? ["prozent", "wirksamAb", "beleg"] : ["beleg"];
    if (!istObjekt(block) || !erlaubt.includes(schluessel)) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `${angaben.bereich}.${schluessel} existiert nicht (erwartet: ${erlaubt.join(", ")}).` };
    }
    const istBeleg = schluessel === "beleg";
    if (istBeleg ? (angaben.wert !== undefined && angaben.wert !== null) : angaben.wert === undefined) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: istBeleg ? "Ein Beleg trägt keinen Wert." : `${angaben.bereich}.${schluessel}: wert darf nicht undefined sein.` };
    }
    if (schluessel === "prozent" && angaben.wert !== null && (typeof angaben.wert !== "number" || !Number.isFinite(angaben.wert) || angaben.wert < 0 || angaben.wert > 1000)) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: "entgeltrunde.prozent muss eine Zahl von 0 bis 1000 oder null sein." };
    }
    if (schluessel === "wirksamAb" && angaben.wert !== null && !tagGueltig(angaben.wert)) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: "entgeltrunde.wirksamAb muss JJJJ-MM-TT oder null sein." };
    }
    const nullWert = !istBeleg && angaben.wert === null;
    if (nullWert && geprueftAm !== null) {
      return { ok: false, code: "PROVENIENZ_UNGUELTIG", grund: "geprueftAm ist bei wert: null nicht zulässig — offene Werte bleiben vorlaeufig." };
    }
    const mitWert = istBeleg ? block : { ...block, [schluessel]: angaben.wert };
    if (geprueftAm !== null && angaben.bereich === "entgeltrunde"
      && (typeof mitWert.prozent !== "number" || !tagGueltig(mitWert.wirksamAb))) {
      return { ok: false, code: "WERT_OFFEN", grund: "Entgeltrunde kann erst bestätigt werden, wenn Prozentsatz und Wirksamkeitsdatum eingetragen sind.", offen: ["entgeltrunde.prozent", "entgeltrunde.wirksamAb"] };
    }
    altWert = istBeleg ? block : block[schluessel];
    neuWert = { ...mitWert, ...baueTeilProv(nullWert) };
    kandidat = { ...vorlage, [angaben.bereich]: neuWert };
  } else {
    if (!GELTUNG_FELDER.includes(schluessel) || !istObjekt(vorlage.geltung)) {
      return { ok: false, code: "SCHLUESSEL_UNBEKANNT", grund: `Geltungsfeld „${schluessel}“ existiert nicht.` };
    }
    if (angaben.wert !== null && !voll(angaben.wert)) {
      return { ok: false, code: "WERT_UNGUELTIG", grund: `geltung.${schluessel} muss eine nicht-leere Zeichenkette oder null sein.` };
    }
    altWert = vorlage.geltung[schluessel];
    neuWert = angaben.wert === null ? null : angaben.wert.trim();
    kandidat = {
      ...vorlage,
      geltung: { ...vorlage.geltung, [schluessel]: neuWert },
    };
  }

  const pr = pruefeTarifvorlage(kandidat, { heute });
  if (pr.arbzgVerstoesse.length > 0) {
    return { ok: false, code: "ARBZG_UNTERGRENZE", grund: pr.arbzgVerstoesse[0], fehler: pr.fehler, arbzgVerstoesse: pr.arbzgVerstoesse };
  }
  if (!pr.ok) {
    return { ok: false, code: "VORLAGE_UNGUELTIG", grund: pr.fehler[0] || "Änderung ergibt keine gültige Tarifvorlage.", fehler: pr.fehler };
  }

  // Fail-closed: bleibt vorlaeufig + grundgeruest, solange noch irgendein Feld/Teilstatus offen ist.
  const offen = istGrundgeruest(kandidat, { heute });
  const endVorlage = tiefFrieren({
    ...kandidat,
    pruefstatus: offen ? "vorlaeufig" : pr.pruefstatus,
    grundgeruest: offen,
    grundgeruestHinweis: offen ? GRUNDGERUEST_LABEL : null,
  });

  const hist = tarifvorlageHistorieAnhaengen(historie, {
    vorlage: endVorlage,
    wirksamAb: angaben.gueltigAb,
    am: angaben.am,
    durch: angaben.durch,
    aktion: "parameter-eingetragen",
    diff: [{ bereich: angaben.bereich, feld: schluessel, von: altWert, nach: neuWert, aktion: "aendern" }],
    heute,
  });
  if (hist.ok === false) return hist;
  return { ok: true, vorlage: endVorlage, historie: hist.historie, eintrag: hist.eintrag, pruefung: pr };
}

const ERLAUBTE_HISTORIE_STATUS = Object.freeze(["geprueft", "vorlaeufig", "abgelaufen", "zurueckgezogen"]);

/**
 * Prüft Integrität der append-only Tarifvorlagen-Historie (Reihenfolge, Vorgängerlink, SHA-256).
 * @param {any} historie
 * @returns {{ ok: true } | { ok: false, grund: string }}
 */
export function pruefeTarifvorlagenHistorie(historie) {
  if (!Array.isArray(historie)) return { ok: false, grund: "Historie muss eine Liste sein." };
  let vorher = NULL_HASH;
  for (let i = 0; i < historie.length; i++) {
    const e = historie[i];
    if (!istObjekt(e)) return { ok: false, grund: `Eintrag ${i + 1} ist kein Objekt.` };
    if (e.nr !== i + 1) return { ok: false, grund: `Eintrag ${i + 1}: unerwartete Nummer ${String(e.nr)}.` };
    if (e.vorher !== vorher) return { ok: false, grund: `Eintrag ${i + 1}: Vorgänger-Hash stimmt nicht.` };
    if (!voll(e.aktion) || !voll(e.vorlageId) || !voll(e.version) || !voll(e.am) || !voll(e.durch)) {
      return { ok: false, grund: `Eintrag ${i + 1}: Pflichtfelder fehlen (aktion, vorlageId, version, am, durch).` };
    }
    if (!TARIF_FAMILIEN.includes(e.familie)) {
      return { ok: false, grund: `Eintrag ${i + 1}: unbekannte Familie.` };
    }
    if (!ERLAUBTE_HISTORIE_STATUS.includes(e.pruefstatus)) {
      return { ok: false, grund: `Eintrag ${i + 1}: ungültiger pruefstatus.` };
    }
    if (e.wirksamAb !== null && e.wirksamAb !== undefined && !monatOderTagGueltig(e.wirksamAb)) {
      return { ok: false, grund: `Eintrag ${i + 1}: wirksamAb ungültig.` };
    }
    if (!Number.isInteger(e.diffAnzahl) || e.diffAnzahl < 0) {
      return { ok: false, grund: `Eintrag ${i + 1}: diffAnzahl ungültig.` };
    }
    if (typeof e.snapshotHash !== "string" || !/^[0-9a-f]{64}$/.test(e.snapshotHash)) {
      return { ok: false, grund: `Eintrag ${i + 1}: snapshotHash ungültig.` };
    }
    if (typeof e.hash !== "string" || e.hash !== hashHistorienEintrag(e)) {
      return { ok: false, grund: `Eintrag ${i + 1}: Prüfsumme (hash) weicht ab.` };
    }
    vorher = e.hash;
  }
  return { ok: true };
}

/* ==========================================================================
   OFFENE PUNKTE, FREIGABE UND NEUE FASSUNG
   ========================================================================== */

/**
 * Listet alle Punkte, die eine Vorlage noch als Grundgerüst halten (Spiegel von `istGrundgeruest`).
 * Jeder Punkt nennt den Aufruf von `tarifvorlageParameterEintragen` (`korrektur`), der ihn schließt;
 * `freigabe` schließt `tarifvorlageFreigeben`. Eine leere Liste bedeutet: `istGrundgeruest` ist `false`.
 * @param {any} vorlage
 * @param {{ heute?: string }} [opt]
 * @returns {Array<{ bereich: string, schluessel: string, grund: "wert_offen"|"beleg_offen"|"freigabe_offen"|"vorlage_ungueltig", text: string, korrektur: { bereich: string, schluessel: string } }>}
 */
export function tarifvorlageOffenePunkte(vorlage, { heute } = {}) {
  const punkte = [];
  const add = (bereich, schluessel, grund, text, korrektur = { bereich, schluessel }) => punkte.push({ bereich, schluessel, grund, text, korrektur });
  if (!istObjekt(vorlage)) {
    add("vorlage", "vorlage", "vorlage_ungueltig", "Vorlage ist kein Objekt.", { bereich: "vorlage", schluessel: "vorlage" });
    return punkte;
  }
  const geltung = istObjekt(vorlage.geltung) ? vorlage.geltung : null;
  const geltungPflicht = vorlage.familie === "bdsw" ? ["bundesland", "tarifgebiet"]
    : (vorlage.familie === "avr-diakonie" ? ["regionalverband", "anlage"] : []);
  if (!geltung) add("geltung", "geltung", "wert_offen", "Geltungsbereich fehlt.");
  else for (const k of geltungPflicht) if (!voll(geltung[k])) add("geltung", k, "wert_offen", `Geltungsbereich: ${k} fehlt.`);

  const ev = istObjekt(vorlage.einstellungenVorlage) ? vorlage.einstellungenVorlage : {};
  for (const k of PFLICHT_EINSTELLUNGEN) {
    const val = ev[k];
    const ok = k === "nachtVon" || k === "nachtBis" ? typeof val === "string" && ZEIT.test(val) : typeof val === "number" && Number.isFinite(val);
    if (!ok) add("einstellungenVorlage", k, "wert_offen", `Einstellung ${k} ist offen.`);
  }
  const pv = istObjekt(vorlage.pausenVorlage) ? vorlage.pausenVorlage : {};
  for (const k of PAUSEN_FELDER) {
    if (typeof pv[k] !== "number" || !Number.isFinite(pv[k])) add("pausenVorlage", k, "wert_offen", `Pause ${k} ist offen.`);
  }
  if (!Array.isArray(vorlage.zuschlagssaetze)) add("zuschlagssaetze", "zuschlagssaetze", "wert_offen", "Zuschlagssätze fehlen.");
  else {
    vorlage.zuschlagssaetze.forEach((z, i) => {
      const key = istObjekt(z) ? (voll(z.id) ? z.id.trim() : (voll(z.art) ? z.art.trim() : `#${i + 1}`)) : `#${i + 1}`;
      if (!istObjekt(z) || z.berechnungsart === "unbekannt" || typeof z.wert !== "number" || !Number.isFinite(z.wert)) {
        add("zuschlagssaetze", key, "wert_offen", `Zuschlagssatz ${key}: Berechnungsart und Wert sind offen.`);
      } else if (effektiverTeilStatus(z, vorlage, heute) !== "geprueft") {
        add("zuschlagssaetze", key, "beleg_offen", `Zuschlagssatz ${key}: Quelle, Fundstelle und Prüfdatum fehlen.`);
      }
    });
  }
  if (!Array.isArray(vorlage.bereitschaftsVorlage)) add("bereitschaftsVorlage", "bereitschaftsVorlage", "wert_offen", "Bereitschaftsstufen fehlen.");
  else {
    vorlage.bereitschaftsVorlage.forEach((b, i) => {
      const key = istObjekt(b) && voll(b.stufe) ? b.stufe.trim() : `#${i + 1}`;
      if (!istObjekt(b) || typeof b.faktor !== "number" || !Number.isFinite(b.faktor)) {
        add("bereitschaftsVorlage", key, "wert_offen", `Bereitschaftsstufe ${key}: Faktor ist offen.`);
      } else if (effektiverTeilStatus(b, vorlage, heute) !== "geprueft") {
        add("bereitschaftsVorlage", key, "beleg_offen", `Bereitschaftsstufe ${key}: Beleg fehlt.`);
      }
    });
  }
  if (istObjekt(vorlage.einstellungsProvenienz)) {
    for (const [k, p] of Object.entries(vorlage.einstellungsProvenienz)) {
      if (istObjekt(p) && effektiverTeilStatus(p, vorlage, heute) === "geprueft") continue;
      let korrektur = { bereich: "einstellungsProvenienz", schluessel: k };
      if (Object.prototype.hasOwnProperty.call(ev, k)) korrektur = { bereich: "einstellungenVorlage", schluessel: k };
      else if (k.startsWith("pausen.") && PAUSEN_FELDER.includes(k.slice(7))) korrektur = { bereich: "pausenVorlage", schluessel: k.slice(7) };
      add("einstellungsProvenienz", k, "beleg_offen", `Beleg „${k}“: Quelle, Fundstelle und Prüfdatum fehlen.`, korrektur);
    }
  }
  for (const bereich of ["entgeltrunde", "arbeitszeitOeffnung"]) {
    const block = vorlage[bereich];
    if (!istObjekt(block) || effektiverTeilStatus(block, vorlage, heute) === "geprueft") continue;
    const wertOffen = bereich === "entgeltrunde" && (typeof block.prozent !== "number" || !tagGueltig(block.wirksamAb));
    add(bereich, "beleg", wertOffen ? "wert_offen" : "beleg_offen", `${bereich}: Beleg fehlt.`, { bereich, schluessel: !wertOffen ? "beleg" : (typeof block.prozent !== "number" ? "prozent" : "wirksamAb") });
  }
  if (effektiverVorlagenStatus(vorlage, heute) !== "geprueft" || vorlage.grundgeruest === true
    || (vorlage.grundgeruest !== undefined && typeof vorlage.grundgeruest !== "boolean")) {
    add("freigabe", "vorlage", "freigabe_offen", "Freigabe der Vorlage (Quelle, Fundstelle, Prüfdatum) steht aus.", { bereich: "freigabe", schluessel: "vorlage" });
  }
  return punkte;
}

/**
 * Gibt eine vollständig befüllte Vorlage frei (Leitung): setzt Quelle, Fundstelle, Gültigkeit und Prüfdatum der
 * Vorlage, bestätigt alle offenen Freigabepunkte und hebt `grundgeruest` auf. Fail-closed: bleibt irgendein Wert
 * oder Beleg offen, ein Freigabepunkt unbestätigt oder verletzt die Vorlage ArbZG §§ 3–5, geschieht nichts.
 *
 * @param {any} vorlage
 * @param {readonly any[]} historie
 * @param {{ quelle: string, fundstelle: string, quellenUrl?: string|null, gueltigAb: string, gueltigBis?: string|null,
 *   geprueftAm: string, erledigteFreigaben: string[], begruendung: string, durch: string, am: string }} angaben
 * @param {{ heute?: string }} [opt]
 */
export function tarifvorlageFreigeben(vorlage, historie, angaben, { heute } = {}) {
  const vor = vorpruefungAenderung(vorlage, historie, heute);
  if (vor) return vor;
  if (!istObjekt(angaben)) return { ok: false, code: "ANGABEN_UNGUELTIG", grund: "Angaben fehlen." };
  const prov = herkunftUndProvenienz(angaben, heute, { geprueftPflicht: true });
  if (prov.fehler) return { ok: false, ...prov.fehler };
  const { quellenUrl, gueltigBis, geprueftAm } = prov;
  const erledigt = Array.isArray(angaben.erledigteFreigaben) ? angaben.erledigteFreigaben.filter((t) => typeof t === "string").map((t) => t.trim()) : [];
  const offeneFreigaben = Array.isArray(vorlage.offeneFreigaben) ? vorlage.offeneFreigaben : [];
  const unbestaetigt = offeneFreigaben.filter((t) => !erledigt.includes(String(t).trim()));
  if (unbestaetigt.length > 0) {
    return { ok: false, code: "FREIGABEPUNKTE_OFFEN", grund: `${unbestaetigt.length} Freigabepunkt(e) sind nicht bestätigt.`, offen: unbestaetigt };
  }
  const gueltigFeld = {};
  if (vorlage.gueltigVon !== undefined) gueltigFeld.gueltigVon = angaben.gueltigAb;
  if (vorlage.gueltigAb !== undefined || vorlage.gueltigVon === undefined) gueltigFeld.gueltigAb = angaben.gueltigAb;
  const kandidat = {
    ...vorlage,
    ...gueltigFeld,
    gueltigBis,
    quelle: angaben.quelle.trim(),
    fundstelle: angaben.fundstelle.trim(),
    quellenUrl,
    geprueftAm,
    pruefstatus: "geprueft",
    offeneFreigaben: [],
    grundgeruest: false,
    grundgeruestHinweis: null,
  };
  const pr = pruefeTarifvorlage(kandidat, { heute });
  if (pr.arbzgVerstoesse.length > 0) {
    return { ok: false, code: "ARBZG_UNTERGRENZE", grund: pr.arbzgVerstoesse[0], fehler: pr.fehler, arbzgVerstoesse: pr.arbzgVerstoesse };
  }
  if (!pr.ok) return { ok: false, code: "VORLAGE_UNGUELTIG", grund: pr.fehler[0] || "Freigabe ergibt keine gültige Tarifvorlage.", fehler: pr.fehler };
  const offen = tarifvorlageOffenePunkte(kandidat, { heute });
  if (offen.length > 0 || pr.grundgeruest || pr.pruefstatus !== "geprueft") {
    return { ok: false, code: "VORLAGE_UNVOLLSTAENDIG", grund: `Freigabe nicht möglich: ${offen.length} Punkt(e) sind noch offen.`, offenePunkte: offen };
  }
  const endVorlage = tiefFrieren(kandidat);
  const hist = tarifvorlageHistorieAnhaengen(historie, {
    vorlage: endVorlage,
    wirksamAb: angaben.gueltigAb,
    am: angaben.am,
    durch: angaben.durch,
    aktion: "freigegeben",
    diff: [{ bereich: "freigabe", feld: "vorlage", von: vorlage.pruefstatus ?? null, nach: "geprueft", aktion: "aendern" }],
    heute,
  });
  if (hist.ok === false) return hist;
  return { ok: true, vorlage: endVorlage, historie: hist.historie, eintrag: hist.eintrag, pruefung: pr };
}

/** Setzt die Prüfung eines Teilblocks mit eigener Provenienz zurück (Werte und Quellenangaben bleiben als Vorbelegung erhalten). */
const teilZuruecksetzen = (t) => (hatEigeneProvenienz(t) ? { ...t, pruefstatus: "vorlaeufig", geprueftAm: null } : t);

/**
 * Legt eine neue Fassung einer Vorlage an (Versionierung): neue `version`, Vorlage wieder `vorlaeufig` und
 * Grundgerüst, alle Teilbelege auf „nicht geprüft“ (Werte und Quellen bleiben als Vorbelegung). Eine zusätzliche
 * Freigabeaufgabe verlangt die erneute Prüfung. Die bisherige Fassung bleibt in der Historie nachvollziehbar.
 *
 * @param {any} vorlage
 * @param {readonly any[]} historie
 * @param {{ version: string, begruendung: string, durch: string, am: string }} angaben
 * @param {{ heute?: string }} [opt]
 */
export function tarifvorlageNeueVersion(vorlage, historie, angaben, { heute } = {}) {
  const vor = vorpruefungAenderung(vorlage, historie, heute);
  if (vor) return vor;
  if (!istObjekt(angaben)) return { ok: false, code: "ANGABEN_UNGUELTIG", grund: "Angaben fehlen." };
  if (!textFeldOk(angaben.durch, 500) || !textFeldOk(angaben.am, 100)) {
    return { ok: false, code: "HERKUNFT_FEHLT", grund: "Zeitpunkt (am) und Person/Stelle (durch, höchstens 500 Zeichen, ohne Steuerzeichen) sind Pflicht." };
  }
  if (typeof angaben.begruendung !== "string" || steuerzeichen(angaben.begruendung)
    || angaben.begruendung.trim().length < 10 || angaben.begruendung.trim().length > 500) {
    return { ok: false, code: "BEGRUENDUNG_UNGUELTIG", grund: "Begründung ist Pflicht (10 bis 500 Zeichen, ohne Steuerzeichen)." };
  }
  if (!textFeldOk(angaben.version, 64)) return { ok: false, code: "VERSION_UNGUELTIG", grund: "version ist Pflicht (höchstens 64 Zeichen, ohne Steuerzeichen)." };
  const version = angaben.version.trim();
  if (version === vorlage.version || historie.some((e) => e.vorlageId === vorlage.id && e.version === version)) {
    return { ok: false, code: "VERSION_VERGEBEN", grund: `Die Fassung „${version}“ gibt es für diese Vorlage bereits.` };
  }
  const hinweis = `Neue Fassung ${version}: alle Werte und Belege erneut gegen die Quelle prüfen`;
  const kandidat = {
    ...vorlage,
    version,
    pruefstatus: "vorlaeufig",
    geprueftAm: null,
    grundgeruest: true,
    grundgeruestHinweis: GRUNDGERUEST_LABEL,
    zuschlagssaetze: Array.isArray(vorlage.zuschlagssaetze) ? vorlage.zuschlagssaetze.map(teilZuruecksetzen) : vorlage.zuschlagssaetze,
    bereitschaftsVorlage: Array.isArray(vorlage.bereitschaftsVorlage) ? vorlage.bereitschaftsVorlage.map(teilZuruecksetzen) : vorlage.bereitschaftsVorlage,
    ...(istObjekt(vorlage.einstellungsProvenienz)
      ? { einstellungsProvenienz: Object.fromEntries(Object.entries(vorlage.einstellungsProvenienz).map(([k, p]) => [k, teilZuruecksetzen(p)])) }
      : {}),
    ...(istObjekt(vorlage.entgeltrunde) ? { entgeltrunde: teilZuruecksetzen(vorlage.entgeltrunde) } : {}),
    ...(istObjekt(vorlage.arbeitszeitOeffnung) ? { arbeitszeitOeffnung: teilZuruecksetzen(vorlage.arbeitszeitOeffnung) } : {}),
    offeneFreigaben: [...(Array.isArray(vorlage.offeneFreigaben) ? vorlage.offeneFreigaben : []), hinweis],
  };
  const pr = pruefeTarifvorlage(kandidat, { heute });
  if (!pr.ok) return { ok: false, code: "VORLAGE_UNGUELTIG", grund: pr.fehler[0] || "Neue Fassung ergibt keine gültige Tarifvorlage.", fehler: pr.fehler };
  const endVorlage = tiefFrieren(kandidat);
  const hist = tarifvorlageHistorieAnhaengen(historie, {
    vorlage: endVorlage,
    wirksamAb: null,
    am: angaben.am,
    durch: angaben.durch,
    aktion: "neue-version",
    diff: [{ bereich: "vorlage", feld: "version", von: vorlage.version, nach: version, aktion: "aendern" }],
    heute,
  });
  if (hist.ok === false) return hist;
  return { ok: true, vorlage: endVorlage, historie: hist.historie, eintrag: hist.eintrag, pruefung: pr };
}

/* ==========================================================================
   TARIFEDITOR JE MANDANT: Arbeitskopien, Freigabe und Aktivierung
   Zustand (am Betrieb unter `tarifvorlagen`, nur Leitung):
     { version: 1,
       vorlagen: { [id]: { vorlage, historie } },     // Arbeitskopien je Betrieb, jede mit eigener Hash-Kette
       aktiv: null | { vorlageId, version, snapshotHash, wirksamAb, am, durch, vorlage },
       aktivierungen: [] }                             // append-only Hash-Kette aller Aktivierungen
   Alle Funktionen sind rein, liefern frische (nicht eingefrorene) Kopien und verweigern fail-closed.
   ========================================================================== */
export const TARIF_MANDANT_MAX_VORLAGEN = 50;
export const TARIF_MANDANT_MAX_BYTES = 1_500_000;
const MANDANT_VORLAGE_ID = /^[a-z0-9][a-z0-9._-]{1,62}$/;
const istGueltigeMandantId = (id) => typeof id === "string" && MANDANT_VORLAGE_ID.test(id) && !VERBOTENE_SCHLUESSEL.has(id);
const klon = (x) => JSON.parse(JSON.stringify(x));

/** Leerer Zustand eines Betriebs. */
export function tarifMandantZustandNeu() {
  return { version: 1, vorlagen: {}, aktiv: null, aktivierungen: [] };
}

/**
 * Prüft die Wertform des Zustands (Server-Wertform beim Speichern und Vorbedingung aller Zustandsfunktionen):
 * Ketten lückenlos, Prüfsummen stimmig, jede Vorlage schema- und ArbZG-konform, eine als freigegeben geführte
 * Vorlage und die aktive Vorlage vollständig (kein offener Punkt). `null`/`undefined` ist „nicht vorhanden“ und gültig.
 * @param {any} zustand
 * @returns {string | null} Grund der Ablehnung oder null
 */
export function tarifMandantZustandFehler(zustand) {
  if (zustand === undefined || zustand === null) return null;
  if (!istObjekt(zustand) || zustand.version !== 1) return "Tarifvorlagen: unbekannte Form oder Version.";
  if (!istObjekt(zustand.vorlagen)) return "Tarifvorlagen: vorlagen muss ein Objekt sein.";
  if (!Array.isArray(zustand.aktivierungen)) return "Tarifvorlagen: aktivierungen muss eine Liste sein.";
  let groesse = 0;
  try { groesse = JSON.stringify(zustand).length; } catch { return "Tarifvorlagen: nicht serialisierbar."; }
  if (groesse > TARIF_MANDANT_MAX_BYTES) return "Tarifvorlagen: zu umfangreich.";
  const ids = Object.keys(zustand.vorlagen);
  if (ids.length > TARIF_MANDANT_MAX_VORLAGEN) return `Tarifvorlagen: höchstens ${TARIF_MANDANT_MAX_VORLAGEN} Arbeitskopien je Betrieb.`;
  for (const id of ids) {
    const e = zustand.vorlagen[id];
    if (!istGueltigeMandantId(id)) return `Tarifvorlage „${id.slice(0, 40)}“: ungültige Kennung.`;
    if (!istObjekt(e) || !istObjekt(e.vorlage) || !Array.isArray(e.historie) || e.historie.length === 0) return `Tarifvorlage „${id}“: Aufbau ungültig.`;
    if (e.vorlage.id !== id) return `Tarifvorlage „${id}“: Kennung stimmt nicht mit dem Schlüssel überein.`;
    const pr = pruefeTarifvorlage(e.vorlage);
    if (!pr.ok) return `Tarifvorlage „${id}“: ${pr.fehler[0]}`;
    const h = pruefeTarifvorlagenHistorie(e.historie);
    if (h.ok === false) return `Tarifvorlage „${id}“: Historie: ${h.grund}`;
    const letzter = e.historie[e.historie.length - 1];
    if (letzter.vorlageId !== id || letzter.snapshotHash !== tarifvorlageSnapshotHash(e.vorlage)) return `Tarifvorlage „${id}“: Historie passt nicht zum Stand der Vorlage.`;
    if (e.vorlage.grundgeruest === false && istGrundgeruest(e.vorlage)) return `Tarifvorlage „${id}“: als freigegeben geführt, aber nicht vollständig.`;
  }
  const hk = pruefeTarifvorlagenHistorie(zustand.aktivierungen);
  if (hk.ok === false) return `Tarifvorlagen: Aktivierungen: ${hk.grund}`;
  if (zustand.aktiv === null || zustand.aktiv === undefined) return zustand.aktivierungen.length === 0 ? null : "Tarifvorlagen: Aktivierungen ohne aktive Vorlage.";
  const a = zustand.aktiv;
  if (!istObjekt(a) || !istObjekt(a.vorlage)) return "Tarifvorlagen: aktive Vorlage ungültig.";
  if (a.vorlageId !== a.vorlage.id || a.version !== a.vorlage.version) return "Tarifvorlagen: aktive Vorlage passt nicht zu Kennung oder Fassung.";
  if (a.snapshotHash !== tarifvorlageSnapshotHash(a.vorlage)) return "Tarifvorlagen: Prüfsumme der aktiven Vorlage weicht ab.";
  const pa = pruefeTarifvorlage(a.vorlage);
  if (!pa.ok) return `Tarifvorlagen: aktive Vorlage: ${pa.fehler[0]}`;
  if (istGrundgeruest(a.vorlage)) return "Tarifvorlagen: aktive Vorlage ist nicht vollständig geprüft.";
  const lAkt = zustand.aktivierungen[zustand.aktivierungen.length - 1];
  if (!lAkt || lAkt.snapshotHash !== a.snapshotHash || lAkt.vorlageId !== a.vorlageId) return "Tarifvorlagen: Aktivierungsverlauf passt nicht zur aktiven Vorlage.";
  return null;
}

const zustandAblehnung = (zustand) => {
  const f = tarifMandantZustandFehler(zustand === undefined || zustand === null ? tarifMandantZustandNeu() : zustand);
  return f ? { ok: false, code: "ZUSTAND_UNGUELTIG", grund: f } : null;
};
const zustandKopie = (zustand) => (istObjekt(zustand) ? klon(zustand) : tarifMandantZustandNeu());

/**
 * Legt aus einem Gerüst oder regionalen Entwurf eine Arbeitskopie für den Betrieb an.
 * @param {any} zustand
 * @param {any} basis Vorlage aus `TARIFVORLAGEN_GERUESTE` / `TARIFVORLAGEN_REGIONAL_ENTWUERFE` oder eigene Vorlage
 * @param {{ id?: string, durch: string, am: string }} angaben
 * @param {{ heute?: string }} [opt]
 */
export function tarifMandantEntwurfAnlegen(zustand, basis, angaben, { heute } = {}) {
  const ab = zustandAblehnung(zustand);
  if (ab) return ab;
  if (!tagGueltig(heute)) return { ok: false, code: "DATUM_UNGUELTIG", grund: "heute ist Pflicht (JJJJ-MM-TT)." };
  if (!istObjekt(basis) || !istObjekt(angaben)) return { ok: false, code: "VORLAGE_UNGUELTIG", grund: "Basisvorlage und Angaben sind Pflicht." };
  const id = voll(angaben.id) ? angaben.id.trim() : basis.id;
  if (!istGueltigeMandantId(id)) {
    return { ok: false, code: "ID_UNGUELTIG", grund: "Kennung: 2–63 Zeichen aus a–z, 0–9, Punkt, Minus und Unterstrich (Beginn mit Buchstabe oder Ziffer)." };
  }
  const z = zustandKopie(zustand);
  if (Object.prototype.hasOwnProperty.call(z.vorlagen, id)) return { ok: false, code: "ID_VERGEBEN", grund: `Die Kennung „${id}“ ist in diesem Betrieb bereits vergeben.` };
  if (Object.keys(z.vorlagen).length >= TARIF_MANDANT_MAX_VORLAGEN) {
    return { ok: false, code: "ZU_VIELE_VORLAGEN", grund: `Höchstens ${TARIF_MANDANT_MAX_VORLAGEN} Arbeitskopien je Betrieb.` };
  }
  // Vor klon() prüfen, damit NaN/Infinity nicht still zu null umgewandelt werden.
  const basisPruefung = pruefeTarifvorlage({ ...basis, id }, { heute });
  if (!basisPruefung.ok) {
    return {
      ok: false,
      code: basisPruefung.arbzgVerstoesse.length ? "ARBZG_UNTERGRENZE" : "VORLAGE_UNGUELTIG",
      grund: basisPruefung.fehler[0],
      fehler: basisPruefung.fehler,
    };
  }
  const kopie = klon({ ...basis, id });
  const pr = pruefeTarifvorlage(kopie, { heute });
  if (!pr.ok) return { ok: false, code: pr.arbzgVerstoesse.length ? "ARBZG_UNTERGRENZE" : "VORLAGE_UNGUELTIG", grund: pr.fehler[0], fehler: pr.fehler };
  const hist = tarifvorlageHistorieAnhaengen([], { vorlage: kopie, am: angaben.am, durch: angaben.durch, aktion: "entwurf-angelegt", heute });
  if (hist.ok === false) return hist;
  z.vorlagen[id] = { vorlage: kopie, historie: klon(hist.historie) };
  return { ok: true, zustand: z, vorlage: klon(kopie), eintrag: klon(hist.eintrag), offenePunkte: tarifvorlageOffenePunkte(kopie, { heute }) };
}

/** Verwirft eine nicht aktive Arbeitskopie. */
export function tarifMandantEntwurfVerwerfen(zustand, id) {
  const ab = zustandAblehnung(zustand);
  if (ab) return ab;
  const z = zustandKopie(zustand);
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(z.vorlagen, id)) return { ok: false, code: "VORLAGE_UNBEKANNT", grund: "Arbeitskopie nicht gefunden." };
  if (z.aktiv && z.aktiv.vorlageId === id) return { ok: false, code: "VORLAGE_AKTIV", grund: "Die aktive Vorlage lässt sich nicht verwerfen — erst eine andere aktivieren." };
  delete z.vorlagen[id];
  return { ok: true, zustand: z };
}

const BEARBEITUNGEN = Object.freeze({
  parameter: tarifvorlageParameterEintragen,
  freigeben: tarifvorlageFreigeben,
  neueVersion: tarifvorlageNeueVersion,
});

/**
 * Bearbeitet eine Arbeitskopie über den validierten Weg.
 * @param {any} zustand
 * @param {string} id
 * @param {"parameter"|"freigeben"|"neueVersion"} aktion
 * @param {any} angaben Angaben der jeweiligen Funktion (`tarifvorlageParameterEintragen` / `Freigeben` / `NeueVersion`)
 * @param {{ heute?: string }} [opt]
 */
export function tarifMandantBearbeiten(zustand, id, aktion, angaben, { heute } = {}) {
  const ab = zustandAblehnung(zustand);
  if (ab) return ab;
  if (!Object.prototype.hasOwnProperty.call(BEARBEITUNGEN, aktion)) return { ok: false, code: "AKTION_UNBEKANNT", grund: "Unbekannte Aktion (erwartet: parameter, freigeben, neueVersion)." };
  const z = zustandKopie(zustand);
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(z.vorlagen, id)) return { ok: false, code: "VORLAGE_UNBEKANNT", grund: "Arbeitskopie nicht gefunden." };
  const e = z.vorlagen[id];
  const erg = BEARBEITUNGEN[aktion](e.vorlage, e.historie, angaben, { heute });
  if (!erg.ok) return erg;
  z.vorlagen[id] = { vorlage: klon(erg.vorlage), historie: klon(erg.historie) };
  return { ok: true, zustand: z, vorlage: klon(erg.vorlage), eintrag: klon(erg.eintrag), pruefung: erg.pruefung, offenePunkte: tarifvorlageOffenePunkte(erg.vorlage, { heute }) };
}

/**
 * Bildet die Zuschlagssätze einer vollständigen Vorlage auf die Zuschlagsregeln des Betriebs ab (nur Prozentsätze je
 * Anlass nacht/sonntag/feiertag/samstag). Festbeträge je Stunde, weitere Anlässe und mehrfach vorkommende Anlässe werden
 * NICHT übernommen und ausdrücklich benannt (keine stille Näherung).
 * @param {any} vorlage
 */
export function tarifvorlageZuschlagsregeln(vorlage) {
  const liste = istObjekt(vorlage) && Array.isArray(vorlage.zuschlagssaetze) ? vorlage.zuschlagssaetze : [];
  const anzahl = new Map();
  for (const z of liste) if (istObjekt(z) && z.berechnungsart === "prozent") anzahl.set(z.art, (anzahl.get(z.art) || 0) + 1);
  const regeln = [];
  const nichtUebernommen = [];
  for (const z of liste) {
    const bez = istObjekt(z) ? String(z.name ?? z.art ?? "?") : "?";
    let grund = null;
    if (!istObjekt(z) || z.berechnungsart !== "prozent") grund = "Berechnungsart ist kein Prozentsatz (Festbetrag je Stunde ist im Betriebsmodell nicht abbildbar)";
    else if (typeof z.wert !== "number" || !Number.isFinite(z.wert) || z.wert < 0 || z.wert > 1000) grund = "Wert ist unbestimmt (null) oder ungültig (0–1000 % erwartet) und wird nicht übernommen";
    else if (!ZUSCHLAGSARTEN.includes(z.art)) grund = "Anlass ist im Betriebsmodell nicht vorgesehen";
    else if ((anzahl.get(z.art) || 0) > 1) grund = "Der Anlass kommt mehrfach vor (zeit- oder bedingungsabhängige Regeln sind nicht abbildbar)";
    if (grund) { nichtUebernommen.push({ art: istObjekt(z) ? (z.art ?? null) : null, name: bez, grund }); continue; }
    const quelle = voll(z.quelle) ? z.quelle : vorlage.quelle;
    const ab = tagGueltig(z.gueltigAb) ? z.gueltigAb : vorlageGueltigAb(vorlage);
    regeln.push({
      id: `z${regeln.length + 1}`,
      art: z.art,
      name: bez.trim().slice(0, 80),
      prozent: z.wert,
      aktiv: z.aktiv === true,
      ...(voll(quelle) ? { quelle: quelle.trim().slice(0, 200) } : {}),
      ...(tagGueltig(ab) ? { gueltigAb: ab } : {}),
    });
  }
  return { regeln, nichtUebernommen };
}

/**
 * Aktiviert eine vollständig geprüfte Arbeitskopie für den Betrieb: Vorschau (Monatsabschluss-Schutz, ArbZG,
 * Gültigkeitszeitraum) muss `anwendbar` sein, sonst geschieht nichts. Setzt Arbeitszeit-, Urlaubs-, Nacht- und Pausenwerte
 * und die Zuschlagsregeln (ersetzt die bisherigen; Nicht-Abbildbares wird benannt), vermerkt `tarifwerk` und hängt die
 * Aktivierung an die Hash-Kette. Bereitschaftsstufen des Betriebs bleiben unberührt.
 * @param {any} zustand
 * @param {any} mandant
 * @param {string} id
 * @param {{ wirksamAb?: string, durch: string, am: string }} angaben
 * @param {{ heute?: string }} [opt]
 */
export function tarifMandantAktivieren(zustand, mandant, id, angaben, { heute } = {}) {
  const ab = zustandAblehnung(zustand);
  if (ab) return ab;
  if (!tagGueltig(heute)) return { ok: false, code: "DATUM_UNGUELTIG", grund: "heute ist Pflicht (JJJJ-MM-TT)." };
  if (!istObjekt(mandant)) return { ok: false, code: "MANDANT_UNGUELTIG", grund: "Betrieb fehlt." };
  if (!istObjekt(angaben)) return { ok: false, code: "ANGABEN_UNGUELTIG", grund: "Angaben fehlen." };
  const z = zustandKopie(zustand);
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(z.vorlagen, id)) return { ok: false, code: "VORLAGE_UNBEKANNT", grund: "Arbeitskopie nicht gefunden." };
  const { vorlage } = z.vorlagen[id];
  const vorschau = tarifvorlageAnwendenVorschau(mandant, vorlage, { wirksamAb: angaben.wirksamAb, heute });
  if (!vorschau.ok) return { ok: false, code: vorschau.code, grund: vorschau.grund, vorschau };
  const offen = tarifvorlageOffenePunkte(vorlage, { heute });
  if (!vorschau.anwendbar || offen.length > 0) {
    const grund = offen.length > 0 ? `Noch ${offen.length} offene(r) Punkt(e) — erst vollständig befüllen, belegen und freigeben.`
      : (vorschau.pruefstatus !== "geprueft" ? "Vorlage ist nicht geprüft."
        : (vorschau.offeneFreigaben.length > 0 ? "Es gibt unbestätigte Freigabepunkte."
          : "Der Zielstichtag liegt außerhalb des Gültigkeitszeitraums der Vorlage."));
    return { ok: false, code: "NICHT_ANWENDBAR", grund, offenePunkte: offen, vorschau };
  }
  const { regeln, nichtUebernommen } = tarifvorlageZuschlagsregeln(vorlage);
  const fehlerRegeln = zuschlagsregelnFehler(regeln);
  if (fehlerRegeln) return { ok: false, code: "ZUSCHLAG_UNGUELTIG", grund: fehlerRegeln, vorschau };

  const altE = istObjekt(mandant.einstellungen) ? mandant.einstellungen : {};
  const einstellungen = { ...altE };
  for (const d of vorschau.diff) {
    if (d.aktion !== "aendern") continue;
    if (d.bereich === "einstellungen") {
      einstellungen[d.feld] = d.nach;
      if (d.feld === "wochenstunden") einstellungen.sollWochenstunden = d.nach;
    } else if (d.bereich === "pausen") {
      einstellungen.pausen = { ...(istObjekt(einstellungen.pausen) ? einstellungen.pausen : {}), [d.feld.replace(/^pausen\./, "")]: d.nach };
    }
  }
  const wirksamAb = vorschau.wirksamAb;
  const neuerMandant = {
    ...mandant,
    einstellungen,
    zuschlaege: regeln,
    tarifwerk: {
      id: vorlage.id,
      name: String(vorlage.name).slice(0, 120),
      stand: vorlage.stand ?? vorschau.wirksamAb,
      quelle: voll(vorlage.quellenUrl) ? vorlage.quellenUrl : null,
      angewendet: heute,
    },
  };
  const kopie = klon(vorlage);
  const hist = tarifvorlageHistorieAnhaengen(z.aktivierungen, {
    vorlage: kopie, wirksamAb, am: angaben.am, durch: angaben.durch, aktion: "aktiviert", diff: vorschau.diff, heute,
  });
  if (hist.ok === false) return hist;
  z.aktivierungen = klon(hist.historie);
  z.aktiv = { vorlageId: kopie.id, version: kopie.version, snapshotHash: hist.eintrag.snapshotHash, wirksamAb, am: hist.eintrag.am, durch: hist.eintrag.durch, vorlage: kopie };
  return { ok: true, zustand: z, mandant: neuerMandant, vorschau, nichtUebernommen, ersetzteZuschlagsregeln: Array.isArray(mandant.zuschlaege) ? mandant.zuschlaege.length : 0, eintrag: klon(hist.eintrag) };
}

/**
 * Wertform-Prüfung für den Schreibweg (wie `arbeitszeitverteilungWertFehler`): jeder übermittelte Betrieb mit
 * `tarifvorlagen` muss gültig sein; ein unverändert zurückgeschriebener Altwert blockiert das Speichern anderer Daten nicht.
 * @param {any} alt gespeicherter Bestand @param {any} neu übermittelter Bestand
 * @returns {string | null}
 */
export function tarifvorlagenWertFehler(alt, neu) {
  const liste = (x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    if (!Object.prototype.hasOwnProperty.call(m, "tarifvorlagen")) continue;
    const f = tarifMandantZustandFehler(m.tarifvorlagen);
    if (!f) continue;
    const wert = JSON.stringify(m.tarifvorlagen);
    const unveraendert = liste(alt).some((a) => a.id === m.id && JSON.stringify(a.tarifvorlagen) === wert);
    if (!unveraendert) return f;
  }
  return null;
}
