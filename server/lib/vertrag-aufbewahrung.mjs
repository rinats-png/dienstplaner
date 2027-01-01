/* ==========================================================================
   VERTRAG-AUFBEWAHRUNG — Aufbewahrungsklassen für Vertrags-, Vorfalls- und
   Supportunterlagen (OP-09, Block 5, verbindlicher Betreiberbeschluss 01.01.2027)

   Verbindet die vorläufigen Löschregeln aus `loeschregeln.mjs`:
     - AUFB-VERTRAG-KOMM-01  Vertragskommunikation (6 Jahre ab Kalenderjahresende),
                             unverbindliche Anfragen (12 Monate nach Abschluss),
                             abgeschlossene interne Erinnerungen (90 Tage nach Abschluss),
                             regulärer Support ohne Vertragsbezug (24 Monate nach Abschluss)
     - AUFB-VORFALL-INFO-01  Datenschutzvorfalls-Dokumentation (3 Jahre nach Abschluss,
                             Pflicht-Erforderlichkeitsprüfung `erforderlichkeitsPruefung: true`),
                             technische Ermittlungskopien (90 Tage nach Abschluss,
                             Marker zur frühen Personenbezugsentfernung)
     - AUFB-VERTRAG-ALARM-01 Vertragsalarm-Marker (30 Tage nach Verarbeitung
                             AUSSCHLIESSLICH bei `neuzustellungAusgeschlossen === true`)

   Strikte Abgrenzungen:
     - Rechnungen und Buchhaltungsbelege (§ 147 AO / § 257 HGB) sind strikt
       getrennt (`buchhaltung_getrennt`) und dürfen niemals — auch nicht per
       manueller Überschreibung — als Kommunikation gruppiert werden.
     - Löschsperren (Rechtsstreit, Behördenverfahren, Beweissicherung,
       gesetzliche Sperre, Betreibersperre) hemmen die Fristumsetzung.
     - Kein vollständiger Kundenbestand darf allein zur Beweissicherung
       aufbewahrt werden.
     - Betreiber-Nachweisdokumente (`s9:*`, `s9kontakt:*`,
       `vorfallinformation:*`, `vertragsalarm:*`) unterliegen allein der
       Betreibersteuerung.

   Rein: keine Ablage, keine Uhrzeitabfrage, keine automatische Löschung.
   ========================================================================== */

import { LOESCHREGELN, regelStatus } from "./loeschregeln.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";

export const VERTRAG_AUFBEWAHRUNG_BLOCK = 5;
export const BUCHHALTUNG_KLASSE = "buchhaltung_getrennt";
export const MANUELLE_PRUEFUNG_KLASSE = "manuelle_pruefung_offen";

export const VERTRAG_SPERRGRUENDE = Object.freeze([
  "rechtsstreit",
  "behoerdenverfahren",
  "beweissicherung",
  "gesetzliche_sperre",
  "betreibersperre",
]);

export const BETREIBER_NACHWEIS_KLASSEN = Object.freeze([
  "vertragskorrespondenz",
  "kuendigung",
  "exportverlaengerung",
  "vertrag_sla",
  "vorfall_dokumentation",
  "ermittlungskopie",
  "vertragsalarm_marker",
]);

const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const DURCH_RE = /^[A-Za-z0-9._:-]{1,80}$/;
// eslint-disable-next-line no-control-regex -- Steuer-, C1-, Bidi- und BOM-Zeichen müssen gezielt abgewiesen werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIM_FELDER = new Set([
  "passwort",
  "password",
  "kennwort",
  "passphrase",
  "secret",
  "geheimnis",
  "token",
]);

const TAG_MS = 86400000;

const objekt = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

function hatVerboteneStruktur(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatVerboteneStruktur(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || VERBOTENE_GEHEIM_FELDER.has(k.toLowerCase())) return true;
    if (hatVerboteneStruktur(wert[k], gesehen, tiefe + 1)) return true;
  }
  return false;
}

function tiefFrieren(wert) {
  if (!wert || typeof wert !== "object") return wert;
  if (Array.isArray(wert)) return Object.freeze(wert.map(tiefFrieren));
  /** @type {Record<string, any>} */
  const kopie = {};
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) continue;
    kopie[k] = tiefFrieren(wert[k]);
  }
  return Object.freeze(kopie);
}

function kalendertagGueltig(t) {
  if (typeof t !== "string") return false;
  const m = TAG_RE.exec(t);
  if (!m) return false;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (j < 1970 || j > 9999 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const utc = new Date(Date.UTC(j, mo - 1, d));
  return utc.getUTCFullYear() === j && utc.getUTCMonth() === mo - 1 && utc.getUTCDate() === d;
}

function tagNormalisieren(wert) {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  if (!s || STEUERZEICHEN_RE.test(s)) return null;
  if (kalendertagGueltig(s)) return s;
  const m = ISO_ZEIT_RE.exec(s);
  if (!m || !kalendertagGueltig(m[1])) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? heuteBerlin(new Date(ms)) : null;
}

/**
 * Exaktes Kalenderjahresende (31.12.) zuzüglich `jahre` Jahre.
 * Beispiel: `kalenderjahresEndePlusJahre("2027-03-15", 6)` → `"2033-12-31"`.
 * @param {string} isoTag  `JJJJ-MM-TT` oder ISO-Zeitstempel mit Zeitzone
 * @param {number} jahre   Ganze Zahl 0..100
 * @returns {string | null}
 */
export function kalenderjahresEndePlusJahre(isoTag, jahre) {
  const tag = tagNormalisieren(isoTag);
  if (!tag || !Number.isInteger(jahre) || jahre < 0 || jahre > 100) return null;
  const zielJahr = Number(tag.slice(0, 4)) + jahre;
  if (!Number.isInteger(zielJahr) || zielJahr > 9999) return null;
  return `${String(zielJahr).padStart(4, "0")}-12-31`;
}

/**
 * Addiert ganze Monate zu einem gültigen Kalendertag (begrenzt auf Monatsende).
 * @param {string} isoTag
 * @param {number} monate
 * @returns {string | null}
 */
export function plusMonate(isoTag, monate) {
  const tag = tagNormalisieren(isoTag);
  if (!tag || !Number.isInteger(monate) || monate < 0 || monate > 1200) return null;
  const jahr = Number(tag.slice(0, 4));
  const monat = Number(tag.slice(5, 7));
  const day = Number(tag.slice(8, 10));
  const gesamt = jahr * 12 + (monat - 1) + monate;
  const zielJahr = Math.floor(gesamt / 12);
  if (zielJahr > 9999) return null;
  const zielMonat = (gesamt % 12) + 1;
  const letzterTag = new Date(Date.UTC(zielJahr, zielMonat, 0)).getUTCDate();
  const zielTag = Math.min(day, letzterTag);
  return `${String(zielJahr).padStart(4, "0")}-${String(zielMonat).padStart(2, "0")}-${String(zielTag).padStart(2, "0")}`;
}

/**
 * Addiert ganze Tage zu einem gültigen Kalendertag.
 * @param {string} isoTag
 * @param {number} tage
 * @returns {string | null}
 */
export function plusTage(isoTag, tage) {
  const tag = tagNormalisieren(isoTag);
  if (!tag || !Number.isInteger(tage) || tage < 0 || tage > 36500) return null;
  const ms = Date.parse(`${tag}T00:00:00Z`) + tage * TAG_MS;
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime()) || d.getUTCFullYear() > 9999) return null;
  return d.toISOString().slice(0, 10);
}

const REGEL_KOMM = LOESCHREGELN.vertragsKommunikation;
const REGEL_VORFALL = LOESCHREGELN.vorfallErstinformation;
const REGEL_ALARM = LOESCHREGELN.vertragsAlarmStand;

/**
 * Verbindliche Block-5-Aufbewahrungsklassen (10 Kernklassen für Vertrag, Support &
 * Datenschutzvorfall zzgl. Vertragsalarm-Marker), fest an die Regel-IDs aus
 * `loeschregeln.mjs` gekoppelt. Rechnungen/Buchhaltung (§ 147 AO / § 257 HGB)
 * sind explizit getrennt und nie Teil dieser Kommunikationsklassen.
 */
export const VERTRAG_AUFBEWAHRUNG_KLASSEN = tiefFrieren({
  vertragskorrespondenz: {
    klasse: "vertragskorrespondenz",
    label: "Vertragskorrespondenz",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "kalenderjahresende",
    jahre: 6,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vertrags- und Nachweispflichten (vorläufige Regel AUFB-VERTRAG-KOMM-01)",
  },
  preisangebot: {
    klasse: "preisangebot",
    label: "Preisangebote und Antworten",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "kalenderjahresende",
    jahre: 6,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vertrags- und Nachweispflichten (vorläufige Regel AUFB-VERTRAG-KOMM-01)",
  },
  kuendigung: {
    klasse: "kuendigung",
    label: "Kündigungen und Bestätigungen",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "kalenderjahresende",
    jahre: 6,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vertrags- und Nachweispflichten (vorläufige Regel AUFB-VERTRAG-KOMM-01)",
  },
  exportverlaengerung: {
    klasse: "exportverlaengerung",
    label: "Anträge und Entscheidungen zur Exportverlängerung",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "kalenderjahresende",
    jahre: 6,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vertrags- und Nachweispflichten (vorläufige Regel AUFB-VERTRAG-KOMM-01)",
  },
  vertrag_sla: {
    klasse: "vertrag_sla",
    label: "Vertragsbezogene SLA-Kommunikation",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "kalenderjahresende",
    jahre: 6,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vertrags- und Nachweispflichten (vorläufige Regel AUFB-VERTRAG-KOMM-01)",
  },
  unverbindliche_anfrage: {
    klasse: "unverbindliche_anfrage",
    label: "Unverbindliche Anfragen (Leads)",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "abschluss",
    jahre: null,
    monate: 12,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: false,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Vorvertragliche Kommunikation, 12 Monate nach Abschluss (vorläufig)",
  },
  interne_erinnerung: {
    klasse: "interne_erinnerung",
    label: "Abgeschlossene interne Erinnerungen",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "abschluss",
    jahre: null,
    monate: null,
    tage: 90,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Interne Wiedervorlage, 90 Tage nach Abschluss (vorläufig)",
  },
  support_allgemein: {
    klasse: "support_allgemein",
    label: "Regulärer Support ohne Vertragsbezug",
    regelKey: "vertragsKommunikation",
    regelId: REGEL_KOMM.regelId,
    fristArt: "abschluss",
    jahre: null,
    monate: 24,
    tage: null,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: true,
    betreiberNurZugriff: false,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Support-Nachweis ohne Vertragsbezug, 24 Monate nach Abschluss (vorläufig)",
  },
  vorfall_dokumentation: {
    klasse: "vorfall_dokumentation",
    label: "Datenschutzvorfalls-Dokumentation (Art. 33/34 DSGVO)",
    regelKey: "vorfallErstinformation",
    regelId: REGEL_VORFALL.regelId,
    fristArt: "abschluss",
    jahre: 3,
    monate: null,
    tage: null,
    erforderlichkeitsPruefung: true,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: false,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Art. 33 Abs. 5 / Art. 34 DSGVO Nachweispflicht (vorläufig, Pflicht-Erforderlichkeitsprüfung)",
  },
  ermittlungskopie: {
    klasse: "ermittlungskopie",
    label: "Technische Ermittlungskopien bei Vorfällen",
    regelKey: "vorfallErstinformation",
    regelId: REGEL_VORFALL.regelId,
    fristArt: "abschluss",
    jahre: null,
    monate: null,
    tage: 90,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: true,
    nurBeiNeuzustellungAusgeschlossen: false,
    alsKommunikationGruppierbar: false,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Technische Vorfallanalyse, 90 Tage nach Abschluss mit früher PII-Entfernung (vorläufig)",
  },
  vertragsalarm_marker: {
    klasse: "vertragsalarm_marker",
    label: "Vertragsalarm-Marker (Deduplizierungsstände)",
    regelKey: "vertragsAlarmStand",
    regelId: REGEL_ALARM.regelId,
    fristArt: "verarbeitung",
    jahre: null,
    monate: null,
    tage: 30,
    erforderlichkeitsPruefung: false,
    fruehePiiEntfernung: false,
    nurBeiNeuzustellungAusgeschlossen: true,
    alsKommunikationGruppierbar: false,
    betreiberNurZugriff: true,
    loeschtAutomatisch: false,
    rechtsgrundlage: "Alarm-Deduplizierung, 30 Tage nur bei ausgeschlossener Neuzustellung (vorläufig)",
  },
});

const BUCHHALTUNG_SCHLUESSELWOERTER = Object.freeze([
  "rechnung",
  "rechnungen",
  "invoice",
  "gutschrift",
  "buchhaltung",
  "buchung",
  "jahresabschluss",
  "steuerbeleg",
  "bilanz",
  "kontenauszug",
  "zahlungsbeleg",
  "handelsbrief_buchhaltung",
  "ao147",
  "hgb257",
]);

function normMerkmal(wert) {
  if (typeof wert !== "string") return "";
  if (STEUERZEICHEN_RE.test(wert)) return "";
  return wert
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
}

function istBuchhaltungsDokument(dok) {
  if (dok.buchhaltung === true || dok.steuerrelevant === true || dok.rechnung === true) return true;
  const felder = [dok.typ, dok.kategorie, dok.untertyp, dok.schluessel, dok.art];
  for (const f of felder) {
    const n = normMerkmal(f);
    if (!n) continue;
    if (BUCHHALTUNG_SCHLUESSELWOERTER.some((w) => n.includes(w))) return true;
  }
  return false;
}

function autoKlasseErkennen(dok) {
  const schluessel = normMerkmal(dok.schluessel);
  const typ = normMerkmal(dok.typ);
  const kategorie = normMerkmal(dok.kategorie);
  const untertyp = normMerkmal(dok.untertyp);
  const art = normMerkmal(dok.art);
  const alle = [schluessel, typ, kategorie, untertyp, art].filter(Boolean);

  /* Prefix-Abgleich für persistierte Nebenablagen. */
  if (schluessel.startsWith("vertragsalarm:") || alle.some((x) => x === "vertragsalarm" || x === "vertragsalarm_marker")) {
    return "vertragsalarm_marker";
  }
  if (alle.some((x) => x.includes("ermittlungskopie") || x.includes("forensik") || x.includes("untersuchungskopie"))) {
    return "ermittlungskopie";
  }
  if (schluessel.startsWith("vorfallinformation:") || alle.some((x) => x.includes("vorfall") || x.includes("datenpanne") || x.includes("breach"))) {
    return "vorfall_dokumentation";
  }
  if (schluessel.startsWith("sla:vertrag:") || alle.some((x) => x.includes("vertrag_sla") || x.includes("sla_vertrag") || x === "sla" || x.includes("sla_kommunikation"))) {
    return "vertrag_sla";
  }
  if (schluessel.startsWith("preiswiedervorlage:vertrag:") || alle.some((x) => x.includes("preisangebot") || x.includes("preiswiedervorlage") || x.includes("preis_antwort"))) {
    return "preisangebot";
  }
  if (alle.some((x) => x.includes("exportverlaengerung") || x.includes("export_verlaengerung") || x.includes("exportantrag") || x.includes("export_antrag"))) {
    return "exportverlaengerung";
  }
  if (alle.some((x) => x.includes("kuendigung") || x.includes("abkuendigung"))) {
    return "kuendigung";
  }
  if (schluessel.startsWith("s9:") || schluessel.startsWith("s9kontakt:") || schluessel.startsWith("vertragsbenachr:")) {
    return "vertragskorrespondenz";
  }
  if (alle.some((x) => x.includes("vertragskorrespondenz") || x.includes("vertrags_kommunikation") || x.includes("vertragskommunikation") || x.includes("vertrag"))) {
    return "vertragskorrespondenz";
  }
  if (alle.some((x) => x.includes("unverbindlich") || x === "lead" || x === "leads" || x === "anfrage" || x.includes("interessent"))) {
    return "unverbindliche_anfrage";
  }
  if (alle.some((x) => x.includes("erinnerung") || x.includes("wiedervorlage_intern"))) {
    return "interne_erinnerung";
  }
  if (alle.some((x) => x.includes("support") || x.includes("hilfeanfrage") || x.includes("ticket"))) {
    return "support_allgemein";
  }
  return MANUELLE_PRUEFUNG_KLASSE;
}

/**
 * Automatische Klassifizierung mit optionaler, protokollierter manueller Überschreibung.
 * Rechnungen/Buchhaltungsbelege (§ 147 AO / § 257 HGB) werden strikt getrennt und dürfen
 * niemals in Kommunikationsklassen umklassifiziert werden.
 *
 * @param {Record<string, any>} dok
 */
export function klassifiziereVertragsDokument(dok) {
  if (!objekt(dok) || hatVerboteneStruktur(dok)) {
    return tiefFrieren({
      ok: false,
      code: "DOKUMENT_UNGUELTIG",
      grund: "Dokumentmetadaten fehlen oder enthalten unzulässige Strukturen.",
    });
  }

  const istBuchhaltung = istBuchhaltungsDokument(dok);
  const autoKlasse = istBuchhaltung ? BUCHHALTUNG_KLASSE : autoKlasseErkennen(dok);

  const hatOverride = dok.manuelleKlasse !== undefined && dok.manuelleKlasse !== null && dok.manuelleKlasse !== "";
  if (hatOverride) {
    if (typeof dok.manuelleKlasse !== "string" || STEUERZEICHEN_RE.test(dok.manuelleKlasse)) {
      return tiefFrieren({
        ok: false,
        code: "UNBEKANNTE_KLASSE",
        grund: "manuelleKlasse muss eine gültige Klassenkennung sein.",
      });
    }
    const zielKlasse = dok.manuelleKlasse.trim();
    if (VERBOTENE_SCHLUESSEL.has(zielKlasse)) {
      return tiefFrieren({ ok: false, code: "UNBEKANNTE_KLASSE", grund: "Unzulässige Klassenkennung." });
    }
    if (zielKlasse !== BUCHHALTUNG_KLASSE && !Object.hasOwn(VERTRAG_AUFBEWAHRUNG_KLASSEN, zielKlasse)) {
      return tiefFrieren({
        ok: false,
        code: "UNBEKANNTE_KLASSE",
        grund: "manuelleKlasse ist nicht in Block 5 definiert.",
      });
    }
    if (istBuchhaltung && zielKlasse !== BUCHHALTUNG_KLASSE) {
      return tiefFrieren({
        ok: false,
        code: "BUCHHALTUNG_NICHT_ALS_KOMMUNIKATION",
        grund: "Rechnungen und Buchhaltungsbelege (§ 147 AO / § 257 HGB) dürfen nicht als Kommunikation eingestuft werden.",
      });
    }
    const durch = typeof dok.ueberschriebenDurch === "string" ? dok.ueberschriebenDurch.trim() : "";
    const grund = typeof dok.ueberschriebenGrund === "string" ? dok.ueberschriebenGrund.trim() : "";
    if (!DURCH_RE.test(durch) || grund.length < 5 || grund.length > 300 || grund.includes("@") || STEUERZEICHEN_RE.test(grund)) {
      return tiefFrieren({
        ok: false,
        code: "UEBERSCHREIBUNG_UNVOLLSTAENDIG",
        grund: "Manuelle Überschreibung erfordert ueberschriebenDurch und ueberschriebenGrund (5–300 Zeichen, ohne Adressen).",
      });
    }
    if (zielKlasse === BUCHHALTUNG_KLASSE) {
      return tiefFrieren({
        ok: true,
        klasse: BUCHHALTUNG_KLASSE,
        urspruenglicheKlasse: autoKlasse,
        manuellUeberschrieben: true,
        ueberschriebenDurch: durch,
        ueberschriebenGrund: grund,
        regelId: null,
        regelStatus: "getrennt_gesetzlich",
        alsKommunikationGruppierbar: false,
        rechtsgrundlage: "§ 147 AO / § 257 HGB",
        betreiberNurZugriff: true,
        loeschbarAutomatisch: false,
      });
    }
    const def = VERTRAG_AUFBEWAHRUNG_KLASSEN[zielKlasse];
    return tiefFrieren({
      ok: true,
      klasse: def.klasse,
      urspruenglicheKlasse: autoKlasse,
      manuellUeberschrieben: true,
      ueberschriebenDurch: durch,
      ueberschriebenGrund: grund,
      regelId: def.regelId,
      regelStatus: regelStatus(LOESCHREGELN[def.regelKey]),
      alsKommunikationGruppierbar: def.alsKommunikationGruppierbar,
      rechtsgrundlage: def.rechtsgrundlage,
      betreiberNurZugriff: def.betreiberNurZugriff,
      loeschbarAutomatisch: false,
    });
  }

  if (autoKlasse === BUCHHALTUNG_KLASSE) {
    return tiefFrieren({
      ok: true,
      klasse: BUCHHALTUNG_KLASSE,
      urspruenglicheKlasse: BUCHHALTUNG_KLASSE,
      manuellUeberschrieben: false,
      ueberschriebenDurch: null,
      ueberschriebenGrund: null,
      regelId: null,
      regelStatus: "getrennt_gesetzlich",
      alsKommunikationGruppierbar: false,
      rechtsgrundlage: "§ 147 AO / § 257 HGB",
      betreiberNurZugriff: true,
      loeschbarAutomatisch: false,
    });
  }

  if (autoKlasse === MANUELLE_PRUEFUNG_KLASSE) {
    return tiefFrieren({
      ok: true,
      klasse: MANUELLE_PRUEFUNG_KLASSE,
      urspruenglicheKlasse: MANUELLE_PRUEFUNG_KLASSE,
      manuellUeberschrieben: false,
      ueberschriebenDurch: null,
      ueberschriebenGrund: null,
      regelId: null,
      regelStatus: "offen",
      alsKommunikationGruppierbar: false,
      rechtsgrundlage: "Manuelle Klassifizierung erforderlich (fail-closed)",
      betreiberNurZugriff: true,
      loeschbarAutomatisch: false,
    });
  }

  const def = VERTRAG_AUFBEWAHRUNG_KLASSEN[autoKlasse];
  return tiefFrieren({
    ok: true,
    klasse: def.klasse,
    urspruenglicheKlasse: def.klasse,
    manuellUeberschrieben: false,
    ueberschriebenDurch: null,
    ueberschriebenGrund: null,
    regelId: def.regelId,
    regelStatus: regelStatus(LOESCHREGELN[def.regelKey]),
    alsKommunikationGruppierbar: def.alsKommunikationGruppierbar,
    rechtsgrundlage: def.rechtsgrundlage,
    betreiberNurZugriff: def.betreiberNurZugriff,
    loeschbarAutomatisch: false,
  });
}

/**
 * Prüft Löschsperren (Rechtsstreit, Behördenverfahren, Beweissicherung etc.).
 * Durchgesetzt wird: Kein vollständiger Kundenbestand darf allein zur
 * Beweissicherung aufbewahrt werden.
 *
 * @param {any[] | null | undefined} sperren
 * @param {{ umfang?: "einzeldokument" | "gesamtkundenbestand" }} [opt]
 */
export function aufbewahrungssperrePruefen(sperren, { umfang = "einzeldokument" } = {}) {
  const liste = Array.isArray(sperren) ? sperren : [];
  const aktive = [];
  let unzulaessigerVollbestandRueckhalt = false;
  for (const s of liste) {
    if (!objekt(s) || hatVerboteneStruktur(s)) continue;
    if (s.aktiv === false) continue;
    const grund = typeof s.grund === "string" ? normMerkmal(s.grund) : "";
    if (!VERTRAG_SPERRGRUENDE.includes(grund)) continue;
    const sUmfang = typeof s.umfang === "string" ? normMerkmal(s.umfang) : umfang;
    if (grund === "beweissicherung" && sUmfang === "gesamtkundenbestand") {
      unzulaessigerVollbestandRueckhalt = true;
      continue;
    }
    aktive.push({
      grund,
      umfang: "einzeldokument",
      gesetztAm: tagNormalisieren(s.gesetztAm) || null,
    });
  }
  return tiefFrieren({
    ok: !unzulaessigerVollbestandRueckhalt,
    gesperrt: aktive.length > 0,
    anzahlAktiv: aktive.length,
    gruende: [...new Set(aktive.map((x) => x.grund))],
    eintraege: aktive,
    gesamtkundenbestandGesperrt: false,
    nurEinzeldokumentSperren: true,
    unzulaessigerVollbestandRueckhalt,
    hinweis: unzulaessigerVollbestandRueckhalt
      ? "Unzulässig: Kein vollständiger Kundenbestand darf allein zur Beweissicherung aufbewahrt werden."
      : "Aufbewahrungssperren wirken nur dokumentbezogen; kein Vollbestand zur bloßen Beweissicherung.",
  });
}

/**
 * Betreiber-exklusive Steuerung von CENTRIC-Nachweisdokumenten.
 * @param {{ akteurRolle?: string, klasse?: string, istNachweisDok?: boolean }} eingabe
 */
export function betreiberNachweisZugriffPruefen({ akteurRolle, klasse, istNachweisDok = false } = {}) {
  const rolle = typeof akteurRolle === "string" ? akteurRolle.trim().toLowerCase() : "";
  const geschuetzt = istNachweisDok === true || BETREIBER_NACHWEIS_KLASSEN.includes(String(klasse || ""));
  if (geschuetzt && rolle !== "betreiber") {
    return tiefFrieren({
      ok: false,
      code: "NUR_BETREIBER_STEUERUNG",
      erlaubt: false,
      grund: "CENTRIC-Nachweisdokumente unterliegen ausschließlich der Betreibersteuerung.",
    });
  }
  return tiefFrieren({
    ok: true,
    code: null,
    erlaubt: true,
    grund: null,
  });
}

/**
 * Berechnet Aufbewahrungsfrist, Erforderlichkeits-/PII-Marker und Sperrstatus
 * eines Dokuments. Führt niemals automatische Löschungen aus.
 *
 * @param {Record<string, any>} dok
 * @param {{ heute?: string }} [opt]
 */
export function aufbewahrungsfristBerechnen(dok, { heute } = {}) {
  const kl = klassifiziereVertragsDokument(dok);
  if (!kl.ok) return kl;

  const sperrPruefung = aufbewahrungssperrePruefen(dok.sperren, {
    umfang: dok.umfang === "gesamtkundenbestand" ? "gesamtkundenbestand" : "einzeldokument",
  });
  const heuteTag = heute === undefined ? null : tagNormalisieren(heute);

  if (kl.klasse === BUCHHALTUNG_KLASSE) {
    return tiefFrieren({
      ok: true,
      klassifizierung: kl,
      fristEnde: null,
      faellig: null,
      sperre: sperrPruefung,
      erforderlichkeitsPruefung: false,
      fruehePiiEntfernung: false,
      loeschbarNachFrist: false,
      darfAutomatischLoeschen: false,
      status: "buchhaltung_getrennt_pruefen",
      hinweis: "Getrennte gesetzliche Buchhaltungsaufbewahrung (§ 147 AO / § 257 HGB).",
    });
  }

  if (kl.klasse === MANUELLE_PRUEFUNG_KLASSE) {
    return tiefFrieren({
      ok: true,
      klassifizierung: kl,
      fristEnde: null,
      faellig: null,
      sperre: sperrPruefung,
      erforderlichkeitsPruefung: false,
      fruehePiiEntfernung: false,
      loeschbarNachFrist: false,
      darfAutomatischLoeschen: false,
      status: "manuelle_pruefung_offen",
      hinweis: "Unbekannte Dokumentklasse wird fail-closed zurückgehalten.",
    });
  }

  const def = VERTRAG_AUFBEWAHRUNG_KLASSEN[kl.klasse];
  let fristEnde = null;
  let hinweis = null;

  if (def.nurBeiNeuzustellungAusgeschlossen) {
    if (dok.neuzustellungAusgeschlossen !== true) {
      return tiefFrieren({
        ok: true,
        klassifizierung: kl,
        fristEnde: null,
        faellig: false,
        sperre: sperrPruefung,
        erforderlichkeitsPruefung: false,
        fruehePiiEntfernung: false,
        neuzustellungAusgeschlossen: false,
        loeschbarNachFrist: false,
        darfAutomatischLoeschen: false,
        status: "NEUZUSTELLUNG_NICHT_AUSGESCHLOSSEN",
        hinweis: "Vertragsalarm-Marker werden erst 30 Tage nach Verarbeitung gelöscht, wenn Neuzustellung ausgeschlossen ist.",
      });
    }
    const verarbTag = tagNormalisieren(dok.verarbeitetAm);
    fristEnde = verarbTag ? plusTage(verarbTag, def.tage) : null;
  } else if (def.fristArt === "kalenderjahresende") {
    const basisTag = tagNormalisieren(dok.erstelltAm ?? dok.ereignisAm ?? dok.datum);
    fristEnde = basisTag ? kalenderjahresEndePlusJahre(basisTag, def.jahre) : null;
  } else if (def.fristArt === "abschluss") {
    const abschlussTag = tagNormalisieren(dok.abgeschlossenAm ?? dok.geschlossenAm);
    if (!abschlussTag) {
      hinweis = "Abschlussdatum fehlt; Fristbeginn noch nicht gestartet.";
    } else if (def.jahre !== null) {
      fristEnde = plusMonate(abschlussTag, def.jahre * 12);
    } else if (def.monate !== null) {
      fristEnde = plusMonate(abschlussTag, def.monate);
    } else if (def.tage !== null) {
      fristEnde = plusTage(abschlussTag, def.tage);
    }
  }

  const abgelaufen = fristEnde !== null && heuteTag !== null ? heuteTag > fristEnde : null;
  const gesperrt = sperrPruefung.gesperrt || sperrPruefung.unzulaessigerVollbestandRueckhalt;
  const regelIstVorlaeufig = kl.regelStatus !== "bestaetigt";

  return tiefFrieren({
    ok: true,
    klassifizierung: kl,
    fristEnde,
    faellig: gesperrt ? false : abgelaufen,
    sperre: sperrPruefung,
    erforderlichkeitsPruefung: def.erforderlichkeitsPruefung,
    erforderlichkeitsPruefungFaellig: def.erforderlichkeitsPruefung && abgelaufen === true,
    fruehePiiEntfernung: def.fruehePiiEntfernung,
    ...(def.fruehePiiEntfernung ? { piiEntfernungEmpfohlen: true } : {}),
    ...(def.nurBeiNeuzustellungAusgeschlossen ? { neuzustellungAusgeschlossen: true } : {}),
    loeschbarNachFrist: !gesperrt && !regelIstVorlaeufig && abgelaufen === true,
    darfAutomatischLoeschen: false,
    status: gesperrt
      ? "gesperrt"
      : fristEnde === null
        ? "fristbeginn_offen"
        : regelIstVorlaeufig
          ? "regel_vorlaeufig"
          : abgelaufen
            ? "pruefbereit"
            : "frist_laeuft",
    hinweis: hinweis || (regelIstVorlaeufig
      ? "Regel ist vorläufig — keine automatische Löschung vor Bestätigung im Regelregister."
      : null),
  });
}
