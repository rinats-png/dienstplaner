/* ==========================================================================
   TARIFQUELLEN-KLASSIFIKATION T1–T10 & DEDUPLIZIERUNG (2027-01-01, PB-35)

   Rein serverseitig (über `server/lib/tarifdaten/index.mjs` exportiert,
   niemals in den Browser-Hauptchunk importieren!).
   Keine `node:*`-Importe, keine Ablage, keine Systemuhr.

   Grundsätze:
     - Strikte Trennung nach Bezugsgröße (`bezugsgroesse`): Quellen-/Dokument-
       einträge, Entwurfsfelder (`TARIFVORLAGEN_REGIONAL_ENTWUERFE`), LRV-Länder,
       gesetzliche Basiswerte, 25er-Branchenregeln, Betreiberpaket-Einträge,
       AVR-Abweichungsprüfpunkte und sachliche Abgrenzungen werden niemals
       undifferenziert zusammenaddiert.
     - Keine erfundenen Tarifwerte, keine kostenpflichtige Beschaffung (0,00 €),
       keine urheberrechtlich geschützten Volltexte im Repo (D-05).
     - Keine pauschale Einstufung offener Tarifquellen als globale Blocker:
       `blockiertGlobal: false` für alle Einträge T1–T8 und T10 (`sperrt: false`).
       T9 (fehlende technische Umsetzung) steht auf 0.
     - Alle Exporte und Rückgabewerte sind tief eingefroren.
   ========================================================================== */
import { bdswOffeneDokumente } from "./bdsw-quellen-2026-2027.mjs";
import { AVR_TARIFVORLAGE_ABWEICHUNGEN, avrOffeneDokumente } from "./avr-diakonie-quellen-2026-2027.mjs";
import {
  PEBEM_BETREIBERPAKET_OFFEN,
  PEBEM_BUNDESLAENDER_LRV_STATUS,
  PEBEM_INACCESSIBLE_DOKUMENTE,
} from "./pflege-pebem-quellen-2026-2027.mjs";
import {
  AKTIVE_Z5_BRANCHENPAKETE_8,
  BETREIBERPAKET_PB35_REST_8FELD,
  EPISTEMISCHE_MARKER as BRANCHEN_25_MARKER,
  GESETZLICHE_BASISWERTE_2026_2027,
  NICHT_OEFFENTLICHE_DOKUMENTE_6FELD,
  REGELN_BRANCHEN_AUDIT_25,
} from "./branchen-regeln-25-2026-2027.mjs";
import { TARIFVORLAGEN_REGIONAL_ENTWUERFE } from "../tarifvorlagen.mjs";

export const QUELLEN_KLASSIFIKATION_STAND = "2027-01-01";

export const QUELLEN_KLASSIFIKATION_CODES = Object.freeze({
  T1: Object.freeze({
    code: "T1",
    label: "Bereits abschließend geklärt",
    beschreibung: "Im Repository bereits primärquellenverifiziert oder einvernehmlich bereinigt.",
    blockiertGlobalStandard: false,
  }),
  T2: Object.freeze({
    code: "T2",
    label: "Öffentlich eigenständig beschaffbar",
    beschreibung: "Amtliche Gesetzes-/BMAS-/G-BA-/IQTIG-/GKV-SV-Quelle ohne Paywall; keine unbewiesenen Zahlen unterstellen.",
    blockiertGlobalStandard: false,
  }),
  T3: Object.freeze({
    code: "T3",
    label: "Aus bereits vorhandenen Unterlagen übernehmbar",
    beschreibung: "Wert liegt bereits primärquellenverifiziert in einem anderen Register des Repos vor (Übernahme ggf. nach Einzelprüfung).",
    blockiertGlobalStandard: false,
  }),
  T4: Object.freeze({
    code: "T4",
    label: "Kundenspezifisch zu bestätigen",
    beschreibung: "In Selbstverwaltung / Branchen- oder Tarifeditor durch den jeweiligen Kundenbetrieb bzw. Träger zu pflegen.",
    blockiertGlobalStandard: false,
  }),
  T5: Object.freeze({
    code: "T5",
    label: "Nicht öffentlich zugänglicher Tarifbestand",
    beschreibung: "Verbands-/Mitgliederbereich, Verlagsurheberrecht oder nicht frei abrufbarer Volltext (D-05); kein globaler Blocker.",
    blockiertGlobalStandard: false,
  }),
  T6: Object.freeze({
    code: "T6",
    label: "Für den konkreten Anwendungsfall nicht einschlägig",
    beschreibung: "Sachliche Abgrenzung (z. B. FN-12 ambulante Pflege, § 43b SGB XI, PPBV/PpUGV, keine automatische Tachografenauswertung).",
    blockiertGlobalStandard: false,
  }),
  T7: Object.freeze({
    code: "T7",
    label: "Zukünftiger Tarifabschluss / Nachfolgeperiode",
    beschreibung: "Laufende Verhandlung, ausstehende AVE-Bekanntmachung oder künftige Folgerunde mit festem Wiedervorlagedatum (`wiedervorlageAm`).",
    blockiertGlobalStandard: false,
  }),
  T8: Object.freeze({
    code: "T8",
    label: "Veralteter oder widersprüchlicher Registereintrag",
    beschreibung: "Sprachlicher oder metadatenbezogener Drift zwischen Registern/Vorlagen; redaktionell zu bereinigen.",
    blockiertGlobalStandard: false,
  }),
  T9: Object.freeze({
    code: "T9",
    label: "Tatsächlich noch fehlende technische Umsetzung",
    beschreibung: "Echte Code- oder Schnittstellenlücke (in diesem Registerbestand aktuell 0).",
    blockiertGlobalStandard: true,
  }),
  T10: Object.freeze({
    code: "T10",
    label: "Tatsächlich verbleibende Fachfreigabe",
    beschreibung: "Interne Rechts-/Fachprüfung und persönliche Betreiber-Abnahme (0,00 €) vor Aufwertung auf `pruefstatus: \"geprueft\"`.",
    blockiertGlobalStandard: false,
  }),
});

const CODE_LISTE = Object.freeze(Object.keys(QUELLEN_KLASSIFIKATION_CODES));
const BDSW_PAKETE = Object.freeze(["sicherheit", "werk_objektschutz"]);
const PFLEGE_STATIONAER_PAKETE = Object.freeze(["pflege", "klinik"]);
const PFLEGE_ALLE_PAKETE = Object.freeze(["pflege", "klinik", "ambulante_pflege"]);
const ALLE_PAKETE = Object.freeze([...AKTIVE_Z5_BRANCHENPAKETE_8]);

const BEZUGSGROESSEN_URSACHEN_SET = new Set([
  "bdsw_quelle_offen",
  "avr_dokument_offen",
  "pebem_dokument_offen",
  "branchen_25_dokument_6feld",
  "betreiberpaket_eintrag",
  "sachliche_abgrenzung",
]);

function tiefFrieren(x, gesehen = new WeakSet()) {
  if (!x || typeof x !== "object") return x;
  if (gesehen.has(x)) return x;
  gesehen.add(x);
  if (Array.isArray(x)) for (const e of x) tiefFrieren(e, gesehen);
  else for (const v of Object.values(x)) tiefFrieren(v, gesehen);
  return Object.freeze(x);
}

function leerCodeZaehler() {
  const obj = {};
  for (const c of CODE_LISTE) obj[c] = 0;
  return obj;
}

function eintrag({
  id,
  ursacheId,
  bezugsgroesse,
  quelleRegister,
  referenzId,
  klassifikation,
  titel,
  pakete,
  istDuplikatVerweis = false,
  dedupliziertMit = null,
  quellEintraege = null,
  wiedervorlageAm = null,
  zielort = null,
  hinweis = null,
}) {
  return {
    id,
    ursacheId,
    bezugsgroesse,
    quelleRegister,
    referenzId,
    klassifikation,
    titel,
    pakete: Object.freeze([...pakete]),
    istDuplikatVerweis,
    dedupliziertMit,
    quellEintraege: quellEintraege ? Object.freeze([...quellEintraege]) : Object.freeze([referenzId]),
    blockiertGlobal: false,
    sperrt: false,
    wiedervorlageAm,
    zielort,
    hinweis,
  };
}

/* --- Deduplizierungsregeln für geteilte BDSW-Ländertarifverträge (BE/BB, RP/SL) --- */
const BDSW_SHARED_MAP = Object.freeze({
  "BE:eg1_bis_eg4.stundenloehne": "bdsw:BE+BB:eg1_bis_eg4.stundenloehne",
  "BB:eg1_bis_eg4.stundenloehne": "bdsw:BE+BB:eg1_bis_eg4.stundenloehne",
  "BE:zuschlag.sonder_24_31_samstag_mtv": "bdsw:BE+BB:zuschlag.sonder_24_31_samstag_mtv",
  "BB:zuschlag.sonder_24_31_samstag_mtv": "bdsw:BE+BB:zuschlag.sonder_24_31_samstag_mtv",
  "RP:eg.stundenloehne_2026_2027": "bdsw:RP+SL:eg.stundenloehne_2026_2027",
  "SL:eg.stundenloehne_2026_2027": "bdsw:RP+SL:eg.stundenloehne_2026_2027",
  "RP:mtv.sonder_arbeitszeit_urlaub": "bdsw:RP+SL:mtv.sonder_arbeitszeit_urlaub",
  "SL:mtv.sonder_arbeitszeit_urlaub": "bdsw:RP+SL:mtv.sonder_arbeitszeit_urlaub",
});

const BDSW_T7_META = Object.freeze({
  "BY:ltv.anschluss_2027": Object.freeze({
    wiedervorlageAm: "2027-01-15",
    hinweis: "LTV Nr. 39 Bayern zum 31.12.2026 gekündigt (Nachwirkung ab 2027-01-01); 5. Verhandlungstermin am 15.01.2027.",
  }),
  "NW:ltv2027.ave_und_volltext": Object.freeze({
    wiedervorlageAm: "2027-04-01",
    hinweis: "Tarifabschluss NRW 2027 (20.10.2026) liegt vor; vollständige Entgelttabelle und AVE-Bekanntmachung im BAnz AT stehen noch aus.",
  }),
  "SH:eg.objektschutz_und_zulagen": Object.freeze({
    wiedervorlageAm: "2027-04-01",
    hinweis: "LTV SH 2027 (ver.di-Einigung Nov. 2026) ohne AVE; Objektschutz-/GSSK-/NSL-Sätze im Wortlaut und AVE-Bekanntmachung offen.",
  }),
});

const AVR_KLASSIFIKATION_MAP = Object.freeze({
  "avr-bayern": Object.freeze({ code: "T7", wiedervorlageAm: "2027-07-01", hinweis: "Folgetabelle Anlage 3a Ärzte nach 01.06.2026 sowie Entgeltrunde ab 01.01.2028 offen." }),
  "avr-mitteldeutschland": Object.freeze({ code: "T5", wiedervorlageAm: null, hinweis: "Konsolidierter Volltext unterliegt Verlagsurheberrecht (Hüthig Jehle Rehm GmbH); kein globaler Blocker." }),
  "avr-hn-hessen": Object.freeze({ code: "T7", wiedervorlageAm: "2027-07-01", hinweis: "Folge-Entgelttabellen und Drs. 19/2026 Pflege frühestens ab 01.07.2027." }),
  "avr-kw-hessen": Object.freeze({ code: "T7", wiedervorlageAm: "2027-07-01", hinweis: "Folge-Entgelttabellen nach Mindestlaufzeit 30.06.2027 noch nicht beschlossen." }),
  "avr-dwbo": Object.freeze({ code: "T7", wiedervorlageAm: "2027-07-01", hinweis: "Anlage-9-Eurotabellen ab 01.07.2027 außerhalb Stand 2026-09-07." }),
  "bat-kf-rwl": Object.freeze({ code: "T7", wiedervorlageAm: "2027-04-01", hinweis: "Folgetabellen nach 31.03.2027 bzw. TV-Ärzte-KF nach 31.07.2027 offen." }),
  "avr-baden": Object.freeze({ code: "T5", wiedervorlageAm: null, hinweis: "Kein öffentliches badisches Einwendungsregister und keine konsolidierte Gesamtausgabe; kein globaler Blocker." }),
  "avr-wuerttemberg": Object.freeze({ code: "T7", wiedervorlageAm: "2027-04-01", hinweis: "Dynamisierung nach 31.12.2026 / Folgerunde nach 31.03.2027 offen (§ 5 ArbZG gilt mangels eigener Ruhezeitabweichung)." }),
  "ktd-nord": Object.freeze({ code: "T7", wiedervorlageAm: "2027-10-01", hinweis: "Folgerunde nach 31.12.2027 offen (§ 5 ArbZG 11 h gilt)." }),
  "tv-dn-niedersachsen": Object.freeze({ code: "T7", wiedervorlageAm: "2027-10-01", hinweis: "12. ÄTV ist öffentlich verifiziert; nur künftige 13. ÄTV nach Laufzeitende 31.12.2027 offen." }),
});

const PEBEM_DOK_MAP = Object.freeze({
  "dok-gkv-empf-113c": Object.freeze({ code: "T2", wiedervorlageAm: null, hinweis: "Öffentlich beim GKV-Spitzenverband abrufbar; PDF-Volltextabgleich ohne Erfindung von Zahlenwerten ausstehend." }),
  "dok-gkv-bk-rl-53b": Object.freeze({ code: "T2", wiedervorlageAm: null, hinweis: "Öffentlich beim GKV-Spitzenverband abrufbar; Wortlautprüfung § 53b-RL ausstehend." }),
  "dok-rothgang-pebem-2020": Object.freeze({ code: "T2", wiedervorlageAm: null, hinweis: "Öffentlicher Abschlussbericht (gs-qsa-pflege.de); wissenschaftliche Methodikquelle." }),
  "dok-banz-zielwerte-113c-abs8": Object.freeze({ code: "T7", wiedervorlageAm: "2027-02-01", hinweis: "Zweijährige Bekanntmachung/Bericht nach § 113c Abs. 8 SGB XI (Bericht Stichtag 01.11.2026 / fällig 31.12.2026)." }),
  "dok-bgbl-2025-259-371": Object.freeze({ code: "T2", wiedervorlageAm: null, hinweis: "Amtliche Bundesgesetzblätter (PflFAssG BGBl. 2025 I Nr. 259, PflegeBefEG BGBl. 2025 I Nr. 371)." }),
  "dok-lrv-16-laender": Object.freeze({ code: "T4", wiedervorlageAm: null, hinweis: "Landes- und einrichtungsspezifische Rahmenverträge (§ 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI); im Kundenbetrieb zu hinterlegen." }),
});

const DOK_6FELD_MAP = Object.freeze({
  "DOK-TVOED-VOLLTEXT": Object.freeze({
    code: "T5",
    pakete: ["klinik", "pflege", "ambulante_pflege", "industrie", "komplexe_wechselschicht"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: "2027-04-01",
    zielort: "Tarifeditor (Kundeneingabe)",
    hinweis: "Durchgeschriebener TVöD-Volltext nicht im Repo; Anschlussrunde nach Laufzeitende 31.03.2027 auf Wiedervorlage.",
  }),
  "DOK-TVL-VOLLTEXT": Object.freeze({
    code: "T5",
    pakete: ["klinik", "pflege", "industrie", "komplexe_wechselschicht"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    zielort: "Tarifeditor (Kundeneingabe)",
    hinweis: "Durchgeschriebener TV-L-Volltext inkl. Wochenstunden je Bundesland nicht im Repo.",
  }),
  "DOK-BDSW-LANDESTARIFE": Object.freeze({
    code: "T5",
    pakete: BDSW_PAKETE,
    istDuplikatVerweis: true,
    dedupliziertMit: "bdsw_quelle_offen",
    wiedervorlageAm: null,
    zielort: "Tarifeditor (Kundeneingabe)",
    hinweis: "Sammelverweis auf die 35 Roh- bzw. 31 deduplizierten offenen BDSW-Landesdokumente (keine Doppelzählung).",
  }),
  "DOK-AVR-DD-REGIONAL": Object.freeze({
    code: "T5",
    pakete: PFLEGE_ALLE_PAKETE,
    istDuplikatVerweis: true,
    dedupliziertMit: "avr_dokument_offen",
    wiedervorlageAm: null,
    zielort: "Tarifeditor (Kundeneingabe)",
    hinweis: "Sammelverweis auf die 10 offenen AVR-/ARK-Dokumente (keine Doppelzählung).",
  }),
  "DOK-LRV-SGBXI-LAND": Object.freeze({
    code: "T4",
    pakete: PFLEGE_ALLE_PAKETE,
    istDuplikatVerweis: true,
    dedupliziertMit: "pebem:dok-lrv-16-laender",
    wiedervorlageAm: null,
    zielort: "Branchenregelwerk-Editor (Kundeneingabe)",
    hinweis: "Sammelverweis auf die 16 Landesrahmenverträge § 75 SGB XI (bereits unter pebem:dok-lrv-16-laender erfasst).",
  }),
  "DOK-GBA-PPPRL-SPEZ-2026": Object.freeze({
    code: "T2",
    pakete: ["klinik"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: "2027-02-01",
    zielort: "Fachprüfung Klinik (PPP-RL / IQTIG)",
    hinweis: "Öffentliche G-BA-/IQTIG-Spezifikation EJ 2026 V07 / EJ 2027 V01; BAnz-Veröffentlichung G-BA-Beschluss 17.12.2026 beobachten.",
  }),
  "DOK-INDUSTRIE-LOGISTIK-MTV": Object.freeze({
    code: "T4",
    pakete: ["industrie", "logistik", "komplexe_wechselschicht"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    zielort: "Tarifeditor / Betriebsvereinbarung (Kundeneingabe)",
    hinweis: "Kundenspezifischer Haus-/Branchentarifvertrag oder Betriebsvereinbarung; kein allgemeiner Branchentarifvertrag im Repo.",
  }),
  "DOK-BETRIEB-GBU-BV": Object.freeze({
    code: "T4",
    pakete: ALLE_PAKETE,
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    zielort: "Branchenregelwerk-Editor (Kundeneingabe)",
    hinweis: "Standortbezogene Gefährdungsbeurteilung (§ 5 ArbSchG), Dienstanweisungen und BV (§ 87 Abs. 1 Nr. 6 BetrVG).",
  }),
  "DOK-RECHTSGUTACHTEN-FN": Object.freeze({
    code: "T10",
    pakete: ALLE_PAKETE,
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    zielort: "Interne Rechts- & Betreiber-Abnahme (0,00 €)",
    hinweis: "Offene interne Prüfung zu FN-01, FN-02, FN-04, FN-06, FN-18, FN-22, FN-32 vor Aufwertung auf `geprueft`.",
  }),
});

const BETREIBERPAKET_MAP = Object.freeze({
  "BP-PB35-REST-01": Object.freeze({
    code: "T1",
    pakete: ["ambulante_pflege"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    hinweis: "Scope-Konflikt Website/Roadmap für `ambulante_pflege` bereits bereinigt (ohne Patienten-Klardaten; FN-12 strikt getrennt).",
  }),
  "BP-PB35-REST-02": Object.freeze({
    code: "T8",
    pakete: ["logistik"],
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    hinweis: "Sprachlicher Drift zwischen Pakettext (`logistik` ohne automatische Tachografenauswertung) und Branchenvorlagenname (`Logistik und Fahrpersonal`); kein Entwicklungsdefizit.",
  }),
  "BP-PB35-REST-03": Object.freeze({
    code: "T5",
    pakete: ALLE_PAKETE,
    istDuplikatVerweis: true,
    dedupliziertMit: "bdsw_quelle_offen+avr_dokument_offen+branchen25:DOK-TVOED-VOLLTEXT+branchen25:DOK-TVL-VOLLTEXT",
    wiedervorlageAm: null,
    hinweis: "Sammel-Betreiberpaket für nicht-öffentliche Tarif-Volltexte (kein Code-Defizit, kein globaler Blocker für Hinweisbetrieb).",
  }),
  "BP-PB35-REST-04": Object.freeze({
    code: "T10",
    pakete: ALLE_PAKETE,
    istDuplikatVerweis: true,
    dedupliziertMit: "branchen25:DOK-RECHTSGUTACHTEN-FN",
    wiedervorlageAm: null,
    hinweis: "Bündelt interne FN-Prüfung und historische Z5-Matrix-Nachführung (0,00 €).",
  }),
  "BP-PB35-REST-05": Object.freeze({
    code: "T7",
    pakete: ALLE_PAKETE,
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: "2027-04-01",
    hinweis: "Quartals-Monitoring des Referentenentwurfs zur ArbZG-Wochenarbeitszeit (JArbSchG § 13 bereits hart umgesetzt).",
  }),
  "BP-PB35-PEBEM-01": Object.freeze({
    code: "T10",
    pakete: PFLEGE_STATIONAER_PAKETE,
    istDuplikatVerweis: false,
    dedupliziertMit: null,
    wiedervorlageAm: null,
    hinweis: "Fachfreigabe LRV (§ 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI) und PflFAssG-Einordnung ab 01.01.2027 durch Betreiber/PDL.",
  }),
});

const AVR_ENTWURF_FELD_MAP = Object.freeze({
  "einstellungenVorlage.wochenstunden": Object.freeze({ code: "T3", hinweis: "39 h/Woche (§ 9 Abs. 1 AVR.DD) im AVR-Quellenregister primärverifiziert; Übernahme zurückgestellt (HOLD Item 5)." }),
  "einstellungenVorlage.urlaubsanspruch": Object.freeze({ code: "T3", hinweis: "31 AT (§ 28a Abs. 1 AVR.DD) im AVR-Quellenregister primärverifiziert; Übernahme zurückgestellt (HOLD Item 5)." }),
  "einstellungenVorlage.ruhezeit": Object.freeze({ code: "T3", hinweis: "11 h (§ 9a Abs. 3 Satz 1 AVR.DD) im AVR-Quellenregister primärverifiziert; Übernahme zurückgestellt (HOLD Item 5)." }),
  "einstellungenVorlage.maxTagesstunden": Object.freeze({ code: "T3", hinweis: "8 h / 10 h (§ 9 Abs. 3 AVR.DD) im AVR-Quellenregister primärverifiziert; Übernahme zurückgestellt (HOLD Item 5)." }),
  "einstellungenVorlage.ausgleichWochen": Object.freeze({ code: "T10", hinweis: "Fach-/Rechtsfreigabe HOLD Item 5: § 9 Abs. 1 Satz 3 AVR.DD (1 Kalenderjahr / 52 Wochen) vs. ArbZG-§ 3-Schranke (24 Wochen)." }),
  "einstellungenVorlage.nachtschichtAbStunden": Object.freeze({ code: "T4", hinweis: "Abhängig von Schicht-/Wechselschicht-Zuordnung und regionaler ARK." }),
  "einstellungenVorlage.zusatzurlaub": Object.freeze({ code: "T3", hinweis: "Staffel 1–5 Tage (§ 28b Abs. 1–5 AVR.DD) im AVR-Quellenregister verifiziert; Skalar-Abbildung offen (HOLD Item 5)." }),
  "pausenVorlage.ab6h": Object.freeze({ code: "T2", hinweis: "§ 9a Abs. 1 AVR.DD verweist auf § 4 ArbZG (30 min ab > 6 h, amtlich verifiziert)." }),
  "pausenVorlage.ab9h": Object.freeze({ code: "T2", hinweis: "§ 9a Abs. 1 AVR.DD verweist auf § 4 ArbZG (45 min ab > 9 h, amtlich verifiziert)." }),
});

function baueKlassifizierteEintraege() {
  const liste = [];

  // 1) Offene BDSW-Quelleneinträge (35 Roh-Einträge -> 31 eindeutige Ursachen)
  const bdswGruppen = new Map();
  for (const d of bdswOffeneDokumente()) {
    const rohKey = `${d.land}:${d.schluessel}`;
    const ursacheId = Object.prototype.hasOwnProperty.call(BDSW_SHARED_MAP, rohKey)
      ? BDSW_SHARED_MAP[rohKey]
      : `bdsw:${rohKey}`;
    if (!bdswGruppen.has(ursacheId)) bdswGruppen.set(ursacheId, []);
    bdswGruppen.get(ursacheId).push({ rohKey, daten: d });
  }
  for (const [ursacheId, gruppe] of bdswGruppen.entries()) {
    const erster = gruppe[0];
    const t7 = Object.prototype.hasOwnProperty.call(BDSW_T7_META, erster.rohKey) ? BDSW_T7_META[erster.rohKey] : null;
    liste.push(eintrag({
      id: ursacheId,
      ursacheId,
      bezugsgroesse: "bdsw_quelle_offen",
      quelleRegister: "bdsw-quellen-2026-2027",
      referenzId: erster.rohKey,
      klassifikation: t7 ? "T7" : "T5",
      titel: erster.daten.bezeichnung,
      pakete: BDSW_PAKETE,
      quellEintraege: gruppe.map((g) => g.rohKey),
      wiedervorlageAm: t7 ? t7.wiedervorlageAm : null,
      zielort: "Tarifeditor (Kundeneingabe / Verbands-Volltext)",
      hinweis: t7 ? t7.hinweis : erster.daten.fehlende_info,
    }));
  }

  // 2) Offene AVR-Dokumenteneinträge (10 Roh-Einträge -> 10 eindeutige Ursachen)
  for (const d of avrOffeneDokumente()) {
    const meta = AVR_KLASSIFIKATION_MAP[d.region] || { code: "T5", wiedervorlageAm: null, hinweis: d.hinweis };
    liste.push(eintrag({
      id: `avr:${d.region}`,
      ursacheId: `avr:${d.region}`,
      bezugsgroesse: "avr_dokument_offen",
      quelleRegister: "avr-diakonie-quellen-2026-2027",
      referenzId: d.region,
      klassifikation: meta.code,
      titel: d.dokument,
      pakete: PFLEGE_ALLE_PAKETE,
      wiedervorlageAm: meta.wiedervorlageAm,
      zielort: meta.code === "T7" ? "Tarifquellen-Wiedervorlage" : "Tarifeditor (Kundeneingabe / Träger-Volltext)",
      hinweis: meta.hinweis,
    }));
  }

  // 3) Offene PeBeM-Dokumente (6 Roh-Einträge -> 6 eindeutige Ursachen)
  for (const d of PEBEM_INACCESSIBLE_DOKUMENTE) {
    const meta = PEBEM_DOK_MAP[d.id] || { code: "T2", wiedervorlageAm: null, hinweis: d.grund };
    liste.push(eintrag({
      id: `pebem:${d.id}`,
      ursacheId: `pebem:${d.id}`,
      bezugsgroesse: "pebem_dokument_offen",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: d.id,
      klassifikation: meta.code,
      titel: d.titel,
      pakete: PFLEGE_STATIONAER_PAKETE,
      wiedervorlageAm: meta.wiedervorlageAm,
      zielort: meta.code === "T4" ? "Branchenregelwerk-Editor (Landesrahmenvertrag)" : "Quellenprüfung § 113c SGB XI",
      hinweis: meta.hinweis,
    }));
  }

  // 4) PeBeM Landesrahmenverträge (16 Länder — eigene Bezugsgröße, dedupliziert auf pebem:dok-lrv-16-laender)
  for (const [code, lrv] of Object.entries(PEBEM_BUNDESLAENDER_LRV_STATUS)) {
    liste.push(eintrag({
      id: `pebem-lrv:${code}`,
      ursacheId: "pebem:dok-lrv-16-laender",
      bezugsgroesse: "pebem_lrv_land",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: `LRV:${code}`,
      klassifikation: "T4",
      titel: `Landesrahmenvertrag § 75 Abs. 1 i. V. m. § 113c Abs. 5 SGB XI (${code})`,
      pakete: PFLEGE_STATIONAER_PAKETE,
      istDuplikatVerweis: true,
      dedupliziertMit: "pebem:dok-lrv-16-laender",
      zielort: "Branchenregelwerk-Editor (Landesrahmenvertrag)",
      hinweis: lrv.hinweis,
    }));
  }

  // 5) 25er-Regeln: 9 nicht-öffentliche 6-Feld-Dokumente
  for (const d of NICHT_OEFFENTLICHE_DOKUMENTE_6FELD) {
    const meta = DOK_6FELD_MAP[d.id];
    liste.push(eintrag({
      id: `branchen25:${d.id}`,
      ursacheId: meta.istDuplikatVerweis ? meta.dedupliziertMit : `branchen25:${d.id}`,
      bezugsgroesse: "branchen_25_dokument_6feld",
      quelleRegister: "branchen-regeln-25-2026-2027",
      referenzId: d.id,
      klassifikation: meta.code,
      titel: d.dokumentName,
      pakete: meta.pakete,
      istDuplikatVerweis: meta.istDuplikatVerweis,
      dedupliziertMit: meta.dedupliziertMit,
      wiedervorlageAm: meta.wiedervorlageAm,
      zielort: meta.zielort,
      hinweis: meta.hinweis,
    }));
  }

  // 6) Betreiberpaket-Einträge (5 aus branchen-regeln-25 + 1 aus PeBeM)
  for (const bp of BETREIBERPAKET_PB35_REST_8FELD) {
    const meta = BETREIBERPAKET_MAP[bp.id];
    liste.push(eintrag({
      id: `bp:${bp.id}`,
      ursacheId: meta.istDuplikatVerweis ? meta.dedupliziertMit : `bp:${bp.id}`,
      bezugsgroesse: "betreiberpaket_eintrag",
      quelleRegister: "branchen-regeln-25-2026-2027",
      referenzId: bp.id,
      klassifikation: meta.code,
      titel: bp.titel,
      pakete: meta.pakete,
      istDuplikatVerweis: meta.istDuplikatVerweis,
      dedupliziertMit: meta.dedupliziertMit,
      wiedervorlageAm: meta.wiedervorlageAm,
      zielort: "Betreiberpaket / Interne Prüfung (0,00 €)",
      hinweis: meta.hinweis,
    }));
  }
  for (const bp of PEBEM_BETREIBERPAKET_OFFEN) {
    const meta = BETREIBERPAKET_MAP[bp.id];
    liste.push(eintrag({
      id: `bp:${bp.id}`,
      ursacheId: `bp:${bp.id}`,
      bezugsgroesse: "betreiberpaket_eintrag",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: bp.id,
      klassifikation: meta.code,
      titel: `${bp.bereich} — ${bp.art}`,
      pakete: meta.pakete,
      zielort: "Betreiberpaket / PDL (0,00 €)",
      hinweis: meta.hinweis,
    }));
  }

  // 7) Gesetzliche Basiswerte (43 Einträge — eigene Bezugsgröße)
  for (const b of GESETZLICHE_BASISWERTE_2026_2027) {
    let code = "T1";
    let dedupliziertMit = null;
    let wiedervorlageAm = null;
    let hinweis = b.rollover2027 || null;
    if (b.id === "TVOED-BASIS-2026-2027") {
      code = "T7";
      dedupliziertMit = "branchen25:DOK-TVOED-VOLLTEXT";
      wiedervorlageAm = "2027-04-01";
    } else if (b.id === "TVL-BASIS-2026-2027") {
      code = "T5";
      dedupliziertMit = "branchen25:DOK-TVL-VOLLTEXT";
    } else if (b.id === "KLINIK-PPUGV-PPPRL-VERWEIS") {
      code = "T2";
      dedupliziertMit = "branchen25:DOK-GBA-PPPRL-SPEZ-2026";
      wiedervorlageAm = "2027-02-01";
    } else if (b.epistemischerMarker === BRANCHEN_25_MARKER.UNBESTAETIGT_NULL) {
      code = "T4";
      dedupliziertMit = b.id === "SGBXI-113C-PEBEM-RAHMEN" ? "pebem:dok-lrv-16-laender" : null;
      if (b.id === "SGBXI-113C-PEBEM-RAHMEN") {
        hinweis = "15 Bundesobergrenzen bereits T1 in PEBEM_BUNDESANHALTSWERTE_S113C; LRV-Mindestwerte T4 (ambulant strikt T6 FN-12).";
      }
    }
    liste.push(eintrag({
      id: `basis:${b.id}`,
      ursacheId: dedupliziertMit || `basis:${b.id}`,
      bezugsgroesse: "gesetzlicher_basiswert",
      quelleRegister: "branchen-regeln-25-2026-2027",
      referenzId: b.id,
      klassifikation: code,
      titel: b.bezeichnung,
      pakete: b.pakete,
      istDuplikatVerweis: dedupliziertMit !== null,
      dedupliziertMit,
      wiedervorlageAm,
      zielort: code === "T4" ? "Selbstverwaltung / Editor" : "Gesetzliche Referenzbasis",
      hinweis,
    }));
  }

  // 8) Alle 25 Branchenregeln (eigene Bezugsgröße)
  for (const r of REGELN_BRANCHEN_AUDIT_25) {
    const istGeklaert = r.loesungsStatus === "aufgeloest_gesetzlich";
    liste.push(eintrag({
      id: `regel25:${r.id}`,
      ursacheId: `regel25:${r.id}`,
      bezugsgroesse: "branchenregel_25",
      quelleRegister: "branchen-regeln-25-2026-2027",
      referenzId: r.id,
      klassifikation: istGeklaert ? "T1" : "T4",
      titel: `${r.id} (${r.modul})`,
      pakete: r.paketeZ5,
      zielort: istGeklaert ? "Gesetzliche Referenzbasis" : "Branchenregelwerk-Editor (Kundeneingabe)",
      hinweis: r.rollover2027,
    }));
  }

  // 9) Offene Entwurfsfelder der 5 regionalen Entwürfe (TARIFVORLAGEN_REGIONAL_ENTWUERFE)
  for (const entwurf of TARIFVORLAGEN_REGIONAL_ENTWUERFE) {
    const istBdsw = entwurf.familie === "bdsw";
    const istAbgelaufen2026 = entwurf.gueltigBis === "2026-12-31";
    const ablaufWiedervorlage = entwurf.id === "bdsw-by-2025"
      ? "2027-01-15"
      : (entwurf.id === "bdsw-nw-2025" ? "2027-04-01" : null);
    const pakete = istBdsw ? BDSW_PAKETE : PFLEGE_STATIONAER_PAKETE;

    for (const [k, v] of Object.entries(entwurf.einstellungenVorlage)) {
      if (v !== null) continue;
      const pfad = `einstellungenVorlage.${k}`;
      if (istBdsw) {
        liste.push(eintrag({
          id: `entwurf:${entwurf.id}:${pfad}`,
          ursacheId: `bdsw-entwurf-rahmen:${entwurf.id}`,
          bezugsgroesse: "entwurfsfeld_bdsw_rahmen",
          quelleRegister: "tarifvorlagen",
          referenzId: `${entwurf.id}:${pfad}`,
          klassifikation: "T5",
          titel: `${entwurf.name} — ${pfad}`,
          pakete,
          istDuplikatVerweis: true,
          dedupliziertMit: "bdsw_quelle_offen",
          wiedervorlageAm: istAbgelaufen2026 ? ablaufWiedervorlage : null,
          zielort: "Tarifeditor (Kundeneingabe / MTV)",
          hinweis: istAbgelaufen2026
            ? `Entwurf gueltigBis 2026-12-31 abgelaufen am Stichtag ${QUELLEN_KLASSIFIKATION_STAND}; Nachfolge-Fassung/Wiedervorlage beachten.`
            : "Tariflicher MTV-Wert nicht öffentlich verifiziert (gesetzliche Untergrenzen bleiben unverändert).",
        }));
      } else {
        const meta = AVR_ENTWURF_FELD_MAP[pfad] || { code: "T4", hinweis: "Regional/trägerspezifisch prüfen." };
        liste.push(eintrag({
          id: `entwurf:${entwurf.id}:${pfad}`,
          ursacheId: `entwurf:${entwurf.id}:${pfad}`,
          bezugsgroesse: "entwurfsfeld_avr_rahmen",
          quelleRegister: "tarifvorlagen",
          referenzId: `${entwurf.id}:${pfad}`,
          klassifikation: meta.code,
          titel: `${entwurf.name} — ${pfad}`,
          pakete,
          zielort: meta.code === "T10" ? "Fach-/Rechtsfreigabe HOLD Item 5" : "Tarifeditor (AVR.DD-Übernahme)",
          hinweis: meta.hinweis,
        }));
      }
    }
    for (const [k, v] of Object.entries(entwurf.pausenVorlage)) {
      if (v !== null) continue;
      const pfad = `pausenVorlage.${k}`;
      if (istBdsw) {
        liste.push(eintrag({
          id: `entwurf:${entwurf.id}:${pfad}`,
          ursacheId: `bdsw-entwurf-rahmen:${entwurf.id}`,
          bezugsgroesse: "entwurfsfeld_bdsw_rahmen",
          quelleRegister: "tarifvorlagen",
          referenzId: `${entwurf.id}:${pfad}`,
          klassifikation: "T5",
          titel: `${entwurf.name} — ${pfad}`,
          pakete,
          istDuplikatVerweis: true,
          dedupliziertMit: "bdsw_quelle_offen",
          wiedervorlageAm: istAbgelaufen2026 ? ablaufWiedervorlage : null,
          zielort: "Tarifeditor (Kundeneingabe / MTV)",
          hinweis: "Tarifliche Pausenregelung im MTV offen; gesetzliche Mindestpause nach § 4 ArbZG (30/45 min) gilt unverändert.",
        }));
      } else {
        const meta = AVR_ENTWURF_FELD_MAP[pfad];
        liste.push(eintrag({
          id: `entwurf:${entwurf.id}:${pfad}`,
          ursacheId: `entwurf:${entwurf.id}:${pfad}`,
          bezugsgroesse: "entwurfsfeld_avr_rahmen",
          quelleRegister: "tarifvorlagen",
          referenzId: `${entwurf.id}:${pfad}`,
          klassifikation: meta.code,
          titel: `${entwurf.name} — ${pfad}`,
          pakete,
          zielort: "Tarifeditor (gesetzlicher ArbZG-§ 4-Verweis)",
          hinweis: meta.hinweis,
        }));
      }
    }
    for (const z of entwurf.zuschlagssaetze) {
      if (z.wert !== null) continue;
      liste.push(eintrag({
        id: `entwurf:${entwurf.id}:zuschlag:${z.id}`,
        ursacheId: `bdsw-entwurf-zuschlag:${entwurf.id}:${z.id}`,
        bezugsgroesse: "entwurfsfeld_bdsw_zuschlag",
        quelleRegister: "tarifvorlagen",
        referenzId: `${entwurf.id}:${z.id}`,
        klassifikation: "T5",
        titel: `${entwurf.name} — Zuschlag ${z.name}`,
        pakete,
        istDuplikatVerweis: true,
        dedupliziertMit: "bdsw_quelle_offen",
        wiedervorlageAm: istAbgelaufen2026 ? ablaufWiedervorlage : null,
        zielort: "Tarifeditor (Kundeneingabe / Volltextprüfung)",
        hinweis: z.bedingung || "Nicht aus Primärvolltext belegt; konservativ null.",
      }));
    }
  }

  // 10) AVR_TARIFVORLAGE_ABWEICHUNGEN (5 Prüfpunkte — 4x T1, 1x T10 HOLD Item 5)
  AVR_TARIFVORLAGE_ABWEICHUNGEN.forEach((abw, idx) => {
    const istHold5 = /HOLD Item 5/.test(abw.entwurfInTarifvorlagen);
    liste.push(eintrag({
      id: `avr-abw:${idx + 1}`,
      ursacheId: istHold5 ? "entwurf:avr-dd-bundesrahmen-2026:einstellungenVorlage.ausgleichWochen" : `avr-abw:${idx + 1}`,
      bezugsgroesse: "avr_abweichung_pruefpunkt",
      quelleRegister: "avr-diakonie-quellen-2026-2027",
      referenzId: abw.feld,
      klassifikation: istHold5 ? "T10" : "T1",
      titel: `AVR.DD-Abgleich: ${abw.feld}`,
      pakete: PFLEGE_STATIONAER_PAKETE,
      istDuplikatVerweis: istHold5,
      dedupliziertMit: istHold5 ? "entwurf:avr-dd-bundesrahmen-2026:einstellungenVorlage.ausgleichWochen" : null,
      zielort: istHold5 ? "Fach-/Rechtsfreigabe HOLD Item 5" : "Bereits angeglichen",
      hinweis: abw.entwurfInTarifvorlagen,
    }));
  });

  // 11) Explizite sachliche Nicht-Anwendbarkeiten (T6)
  liste.push(
    eintrag({
      id: "abgrenzung:fn12-ambulant-pebem",
      ursacheId: "abgrenzung:fn12-ambulant-pebem",
      bezugsgroesse: "sachliche_abgrenzung",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: "FN-12",
      klassifikation: "T6",
      titel: "Ambulante Pflege: keine Übertragung vollstationärer § 113c-PeBeM-Werte (FN-12)",
      pakete: ["ambulante_pflege"],
      zielort: "Nicht anwendbar (anwendbar: false)",
      hinweis: "§ 113c SGB XI gilt ausschließlich vollstationär; ambulante Versorgung nutzt nur LRV § 75 SGB XI & 7. PflegeArbbV.",
    }),
    eintrag({
      id: "abgrenzung:s43b-betreuung",
      ursacheId: "abgrenzung:s43b-betreuung",
      bezugsgroesse: "sachliche_abgrenzung",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: "SGBXI-43B",
      klassifikation: "T6",
      titel: "Zusätzliche Betreuungskräfte (§ 43b / § 53b SGB XI) nicht in § 113c / Fachkraftquote",
      pakete: PFLEGE_ALLE_PAKETE,
      zielort: "Getrennt ausgewiesen",
      hinweis: "Gesonderte Finanzierung nach § 84 Abs. 8 / § 85 Abs. 8 SGB XI; niemals als Pflege- oder Fachkraft zählbar.",
    }),
    eintrag({
      id: "abgrenzung:ppbv-ppugv-pflege",
      ursacheId: "abgrenzung:ppbv-ppugv-pflege",
      bezugsgroesse: "sachliche_abgrenzung",
      quelleRegister: "pflege-pebem-quellen-2026-2027",
      referenzId: "SGBV-PPBV-PPUGV",
      klassifikation: "T6",
      titel: "Krankenhaus-Personalvorgaben (PPBV aufgehoben 2026-07-30, PpUGV SGB V) nicht für Pflege SGB XI",
      pakete: ["pflege", "ambulante_pflege"],
      zielort: "Nur Krankenhaus (SGB V)",
      hinweis: "Rein faktischer Abgrenzungsverweis ohne Rechenwirkung in § 113c SGB XI.",
    }),
    eintrag({
      id: "abgrenzung:logistik-tachograf-auto",
      ursacheId: "abgrenzung:logistik-tachograf-auto",
      bezugsgroesse: "sachliche_abgrenzung",
      quelleRegister: "branchen-regeln-25-2026-2027",
      referenzId: "BP-PB35-REST-02",
      klassifikation: "T6",
      titel: "Logistik: keine automatische Tachografenauswertung oder > 2,5 t-Geltungsbereichsprüfung",
      pakete: ["logistik"],
      zielort: "Manuelle Prüfung (zurückgestelltes Paket transport_verkehr)",
      hinweis: "Paket `logistik` deckt Lager-/Verladewellenplanung plus manuelle Tachograf-Prüfung ab; keine automatische Auswertung zugesagt.",
    }),
  );

  return tiefFrieren(liste);
}

export const TARIFQUELLEN_DEDUPLIZIERT_2027 = baueKlassifizierteEintraege();

function baueZusammenfassung(eintraege) {
  const gruppen = {};
  const rohBdsw = bdswOffeneDokumente().length;
  const eindeutigeUrsachenCodes = leerCodeZaehler();
  let eindeutigeUrsachenGesamt = 0;

  for (const e of eintraege) {
    if (!gruppen[e.bezugsgroesse]) {
      gruppen[e.bezugsgroesse] = {
        bezugsgroesse: e.bezugsgroesse,
        gesamt: 0,
        eindeutigOhneDuplikatVerweis: 0,
        nachCode: leerCodeZaehler(),
        blockiertGlobalAnzahl: 0,
      };
    }
    const g = gruppen[e.bezugsgroesse];
    g.gesamt += 1;
    if (!e.istDuplikatVerweis) g.eindeutigOhneDuplikatVerweis += 1;
    g.nachCode[e.klassifikation] += 1;
    if (e.blockiertGlobal) g.blockiertGlobalAnzahl += 1;

    if (!e.istDuplikatVerweis && BEZUGSGROESSEN_URSACHEN_SET.has(e.bezugsgroesse)) {
      eindeutigeUrsachenGesamt += 1;
      eindeutigeUrsachenCodes[e.klassifikation] += 1;
    }
  }

  const wiedervorlagen = eintraege
    .filter((e) => e.klassifikation === "T7" && !e.istDuplikatVerweis && e.wiedervorlageAm !== null)
    .map((e) => ({
      id: e.id,
      bezugsgroesse: e.bezugsgroesse,
      wiedervorlageAm: e.wiedervorlageAm,
      titel: e.titel,
      pakete: e.pakete,
    }))
    .sort((a, b) => (a.wiedervorlageAm < b.wiedervorlageAm ? -1 : (a.wiedervorlageAm > b.wiedervorlageAm ? 1 : a.id.localeCompare(b.id))));

  return tiefFrieren({
    stand: QUELLEN_KLASSIFIKATION_STAND,
    hinweisBezugsgroessen: "Unterschiedliche Bezugsgrößen (Quellen, Entwurfsfelder, LRV-Länder, gesetzliche Basiswerte, 25er-Regeln, Betreiberpaket, Abgrenzungen) werden strikt getrennt gezählt und nicht vermischt.",
    keinePauschalBlockerFuerT4BisT7: true,
    globalBlockierendAnzahl: eintraege.filter((e) => e.blockiertGlobal).length,
    bdswRohZuEindeutig: {
      rohEintraege: rohBdsw,
      eindeutigeUrsachen: gruppen.bdsw_quelle_offen ? gruppen.bdsw_quelle_offen.eindeutigOhneDuplikatVerweis : 0,
      zusammengefuehrteDuplikate: gruppen.bdsw_quelle_offen
        ? rohBdsw - gruppen.bdsw_quelle_offen.eindeutigOhneDuplikatVerweis
        : 0,
    },
    eindeutigeUrsachen: {
      gesamt: eindeutigeUrsachenGesamt,
      nachCode: eindeutigeUrsachenCodes,
      enthaeltBezugsgroessen: [...BEZUGSGROESSEN_URSACHEN_SET],
    },
    nachBezugsgroesse: gruppen,
    wiedervorlagenT7: wiedervorlagen,
  });
}

const ZUSAMMENFASSUNG_GESAMT = baueZusammenfassung(TARIFQUELLEN_DEDUPLIZIERT_2027);

/**
 * Liefert die kompakte, tief gefrorene Gesamtzusammenfassung der T1–T10-Klassifikation,
 * strikt getrennt nach Bezugsgröße (`nachBezugsgroesse` vs. `eindeutigeUrsachen`).
 */
export function tarifquellenZusammenfassung2027() {
  return ZUSAMMENFASSUNG_GESAMT;
}

/**
 * Liefert alle T1–T10-Klassifikationseinträge und eine bezugsgrößen-getrennte
 * Zusammenfassung für genau eines der 8 aktiven Z5-Branchenpakete (fail-closed: `null`).
 * @param {string} paketId
 */
export function tarifquellenFuerPaket2027(paketId) {
  if (typeof paketId !== "string" || !AKTIVE_Z5_BRANCHENPAKETE_8.includes(paketId)) {
    return null;
  }
  const eintraege = TARIFQUELLEN_DEDUPLIZIERT_2027.filter((e) => e.pakete.includes(paketId));
  return tiefFrieren({
    paketId,
    stand: QUELLEN_KLASSIFIKATION_STAND,
    sperrt: false,
    blockiertGlobal: false,
    zusammenfassung: baueZusammenfassung(eintraege),
    eintraege,
  });
}
