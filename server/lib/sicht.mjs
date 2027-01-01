/* ==========================================================================
   SICHT — was Beschäftigte und Betriebsrat über GET /api/bestand bekommen

   Bis Oktober 2026 arbeitete die Leseschicht für diese beiden Rollen nach
   dem Prinzip „alles, außer was ausdrücklich entfernt wird". Jedes neue Feld
   ging damit ungefragt hinaus — so sind Mutterschutz und Schwerbehinderung,
   die Planungsnotiz zur Person, die frühere Anmeldeadresse, die Anmerkung
   einer Krankmeldung, fremde Anträge, Stempelzeiten mit Ortsurteil und die
   Schichtübergaben samt Bewohnerangaben an jede Pflegekraft gegangen. Die
   Oberfläche zeigte davon wenig; die Antwort enthielt alles.

   Jetzt umgekehrt: Ein Katalog entscheidet für jedes Feld des Betriebs und
   jedes Feld einer Person, was die Rolle bekommt. Was nicht im Katalog
   steht, geht nicht hinaus. pruefungen/sicht.test.js schlägt fehl, sobald
   im Quelltext ein Feld auftaucht, für das hier keine Entscheidung steht.

   Für den Schreibweg ändert sich nichts. zusammenfuehren (rechte.mjs) baut
   für beide Rollen immer auf dem gespeicherten Stand auf — der Betriebsrat
   schreibt gar nicht, Beschäftigte nur ihre eigenen Einträge. Was hier
   gekürzt wird, kann beim Zurückschreiben deshalb nicht verloren gehen.
   ========================================================================== */

import { einheitenOhneBedarf, einheitenBedarfNurEigene } from "./einheitsbedarf.mjs";
import { einsatzbereicheSchichtSicht } from "./einsatzbereiche.mjs";
import { HERKUNFT_TAUSCH } from "./aenderungsherkunft.mjs";
import { istPartner } from "./tausch-gegenseite.mjs";
import { planungsregelnAbleiten } from "./planungsregeln.mjs";
import { SBV_FELD, VORURLAUB_FELD } from "./urlaubsanspruch.mjs";
import { meldendePerson } from "./krankmeldung.mjs";
import { RUNDENKOPF, nichtUebernommenNormal } from "./selbstplanung.mjs";
import { BEFUND_KATALOG } from "./bestaetigungen.mjs";
import { istEntwurfstag, laufenderTag, entwurfVerbergenFuer, entwurfstagPruefer } from "./planfreigabe.mjs";
import { betrifftEntwurf } from "./entwurfsmitteilung.mjs";
import { moduleinstellungenSicht } from "./branchenmodule.mjs";
import { vorgabenBetriebsratSicht, VORGABEN_BETRIEBSRAT_LESEN } from "./vorgaben.mjs";
import { kiSteuerungSicht, kiSteuerungSichtVoll } from "./ki-steuerung.mjs";
import { ausfallketteSicht } from "./ausfallkette.mjs";
import { einsatzAuswertungFreigegeben } from "./einsatzauswertung-freigabe.mjs";
import { pilotModusVon } from "./paketstand.mjs";
/* A-6, Koordinator 03.12.: nur der Wahrheitswert „wirkt die Pause des Betriebsrats“ geht in dessen Sicht (kiSteuerungSicht). */
import { kiBetriebsratPauseAn, tarifwechselAn, brGeltungServerAn, vertretungAggregiertAn, lohnfreigabePersonAn, lohnRegeln, lohnRegelJetzt } from "./schalter.mjs";
import { abschlussStatus } from "./monatsabschluss.mjs";
import { urlaubskontoEigenes, urlaubskontenSichtVoll } from "./urlaubskonto.mjs";
import { abschlussEintrag } from "./monatsabschluss-stand.mjs";
import { RUECKBLICK_TAGE, geplanterDienst, stempelZiel } from "./zeiterfassung.mjs";
import { einsatzortAm, einsatzortAmSchluessel } from "./geo.mjs";
import { istBetriebsSchluessel, istMonatsSchluessel } from "./isteinfrieren.mjs";
import { anheftungenLesen } from "./engine/anheften.mjs";
import { kalendertagEcht } from "./betriebszeit.mjs";
import { postenIdsVon } from "./modul-posten.mjs";
import { rotationWirksam } from "./modul-rotation.mjs";
import { EINSATZ_UEBER, abschnitteUeberlagern, betriebMitEinsatz } from "./einsatz-ueberlagerung.mjs";
import { KLEINGRUPPE_K, kleingruppeK } from "./kleingruppe.mjs";
import { ENTWURFSMODELL_AN, betriebMarkiert } from "./entwurfsmodell.mjs";
import { entwurfMarke } from "./entwurfsmarke.mjs";
import { istFest, festMerken } from "./fest.mjs";
import { istTiefGefroren, tiefGefrorenMerken } from "./nachgeben.mjs";

/* Die vier Entscheidungen. Reduziert heißt: Die Regel ist eine Funktion. */
export const VOLL = "voll";
export const NUR_EIGENE = "nurEigene";
export const WEG = "weg";
export const REDUZIERT = "reduziert";

const gleich = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined
  && String(a) === String(b);
const ohnePersonWert = (/** @type {any} */ p) => p === null || p === undefined || (typeof p === "string" && p.trim() === "");
const eigen = (e, ich) => !!e && gleich(e.personId, ich);
const eigenerSchluessel = (k, ich) => gleich(String(k).split("|")[0], ich);
const liste = (w) => (Array.isArray(w) ? w : []);
/* Die eigenen Einträge einer Sammlung „Person|…“ (Regel NUR_EIGENE): dasselbe Ergebnis wie
   Object.fromEntries(Object.entries(w).filter(([k]) => eigenerSchluessel(k, ich))) — gleiche Einträge, gleiche Folge —,
   ohne für jeden fremden Schlüssel ein Paar anzulegen und ihn zu zerlegen. Der erste Abschnitt eines Schlüssels ist genau
   dann die Person, wenn der Schlüssel die Person ist oder mit „Person|“ beginnt und die Person kein „|“ enthält.
   Für einen festen Wert (lib/fest.mjs: geteilter Stand, ändert sich nie) wird einmal vermerkt, welche Schlüssel zu
   welchem ersten Abschnitt gehören; danach kostet die Auswahl nur die eigenen Einträge. */
const SCHLUESSEL_JE_PERSON = new WeakMap();
function schluesselJePerson(w) {
  let je = SCHLUESSEL_JE_PERSON.get(w);
  if (!je) {
    je = new Map();
    for (const k of Object.keys(w)) {
      const i = k.indexOf("|");
      const p = i < 0 ? k : k.slice(0, i);
      const l = je.get(p);
      if (l) l.push(k); else je.set(p, [k]);
    }
    SCHLUESSEL_JE_PERSON.set(w, je);
  }
  return je;
}
function eigeneEintraege(w, ich) {
  if (ich === null || ich === undefined) return {};
  const ichS = String(ich);
  if (ichS.includes("|")) return {};
  const vorn = `${ichS}|`;
  const eigene = istFest(w) ? (schluesselJePerson(w).get(ichS) || []) : Object.keys(w).filter((k) => k === ichS || k.startsWith(vorn));
  return Object.fromEntries(eigene.map((k) => [k, w[k]]));
}
/* Das Verzeichnis des Betriebs („*|JJJJ-MM") für Beschäftigte und Schichtverantwortung — Positivkatalog (WP-16,
   Nachtrag dritter Review M-2): Schema, Dienstarten, Zuschlagsregeln (wie `zuschlaege`, für diese Rollen ohnehin
   sichtbar) und Rechenstand. Die Lohnarten (`la`) nicht — `lohnarten` ist für Beschäftigte und Betriebsrat WEG —,
   ebenso wenig, was künftig dazukommt. */
export const VERZEICHNIS_FELDER_EINGESCHRAENKT = Object.freeze(["v", "da", "zs", "rv"]);
const verzeichnisEingeschraenkt = (v) => nimm(v, VERZEICHNIS_FELDER_EINGESCHRAENKT);
/* Monatseintrag einer anderen Person im Bereich der Schichtverantwortung: Soll, Zuschläge, Nachtdienste,
   Zugehörigkeit, Einheit — wie vor Schema 3; zh: Herkunft der Zuschläge (5B, wie z); az: Arbeitstage zum Abschluss (wie arbeitszeitverteilung in BEREICH_PERSON). */
export const MONAT_FELDER_BEREICH = Object.freeze(["s", "z", "zh", "nn", "i", "u", "az"]);
/* Eingefrorenes Ist für Beschäftigte: eigene Einträge und das Verzeichnis des Betriebs („*|JJJJ-MM", gekürzt). */
function eigenesIstEingefroren(w, ctx) {
  if (!w || typeof w !== "object" || Array.isArray(w)) return {};
  const aus = {};
  for (const [k, v] of Object.entries(w)) {
    if (istBetriebsSchluessel(k)) aus[k] = verzeichnisEingeschraenkt(v);
    else if (eigenerSchluessel(k, ctx.ich)) aus[k] = v;
  }
  return aus;
}
const nimm = (o, felder) => {
  const aus = {};
  for (const f of felder) if (o && Object.prototype.hasOwnProperty.call(o, f)) aus[f] = o[f];
  return aus;
};

/* Sammlungen, die als Objekt geführt werden ("personId|datum" und ähnlich).
   Wird eine davon weggelassen, bleibt ein leeres Objekt stehen — die
   Oberfläche greift an vielen Stellen ungeprüft zu. */
const OBJEKT_SAMMLUNGEN = new Set(["erfassung", "einstempeln", "fahrzeiten", "checks",
  "notizen", "tagesnotizen", "belegung", "therapie", "planstaende", "freigaben",
  "abweichungen", "postenPlan", "bereichsPlan", "einsatzbereiche",
  "tourenPlan", "wellenPlan", "revierPlan", "wechselPlan"]);

/* ------------------------------------------------------------------------
   PERSONEN
   ------------------------------------------------------------------------ */

/* Was der Plan-Rechenkern an jeder Person braucht: personTag, imDienst,
   einheitAm, teilzeitDienst, Besetzung und Qualifikationsprüfung. Ohne
   diese Felder ist weder der Monatsplan noch die Tauschbörse lesbar. */
const PLAN = ["id", "vorname", "nachname", "funktion", "rolle", "zugehoerigkeit",
  "eintritt", "austritt", "unterbrechungen", "status", "imSchichtdienst", "schichtdienstAb", "springer", "teilzeit",
  "wochenstunden", "qualifikationen", "anonym"];

/* Nachweise einer fremden Person: nur Qualifikation und Ablaufdatum. Keine
   Datei, kein `vorhanden` — und Nachweise, die nur einen Status tragen
   (Masernschutz nach § 20 IfSG, Zuverlässigkeit nach § 34a GewO), gar
   nicht. Dieselben Qualifikationen fallen auch aus `qualifikationen`
   heraus, sonst verriete die Zuordnung, was der Nachweis verschweigt. */
function nachweiseFremd(p, ctx) {
  return liste(p.qualNachweise)
    .filter((n) => n && !ctx.nurStatus.has(n.qualId))
    .map((n) => nimm(n, ["qualId", "ablauf"]));
}
function qualifikationenFremd(p, ctx) {
  return liste(p.qualifikationen).filter((q) => !ctx.nurStatus.has(q));
}

/* Die eigene Person: was die Oberfläche der Beschäftigten an ihr liest —
   Plan, Stunden- und Urlaubskonto, die eigenen Prüfungen bei Bewerbung und
   Selbstplanung, die selbst gepflegten Angaben (SELBST_FELDER) und die
   Einstellungen der Anwendung. Nicht dabei: die Notiz der Leitung („nicht
   für die Person selbst"), die frühere Anmeldeadresse und die Rohfelder zu
   Mutterschutz und Schwerbehinderung, die keine Ansicht der Person braucht. */
const EIGENE_PERSON = [...PLAN, "bereich", "qualNachweise", "kompetenzNachweise",
  "einschraenkungen", "verfuegbarkeit", "wunschfrei", "stundenuebertrag", "startsaldo", "kontobuchungen",
  "urlaubsanspruch", "urlaubsanspruchJahr", "urlaubsuebertrag", "urlaubFrueher", "arbeitszeitverteilung", "email", "telefon", "mobil", "anschrift",
  "notfallkontakt", "zustellung", "pushSchluessel", "kalenderVerweis",
  "kalenderGeheim", "kalenderStand", "weckzeit", "benachrichtigung",
  "kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour", "einfuehrung",
  "handbuch", "startansicht", "wenigerBewegung",
  /* Beschäftigungsmodell und Monatsstundengrenze (Kette A; WP-10 d.2,
     RECHTEMATRIX.md ²³): die eigene Person sieht sie, ändern kann sie sie
     nicht (rechte.mjs, SELBST_FELDER). Fremd nur Planung und Leitung. */
  "beschaeftigungsmodell", "stundenGrenzeMonat",
  /* Einwilligungen nach dem Mutterschutzgesetz (Nutzerentscheidung, WP-11): die
     eigene Person sieht ihre eigenen, ändern kann sie sie nicht (nicht in
     SELBST_FELDER); fremd nur Planung, Leitung und Kundenrolle wie die
     Schutzmerkmale. */
  "mutterschutzEinwilligungen",
  /* Opt-out-Einwilligung für Bereitschaftsdienst (§ 7 Abs. 2a, Abs. 7 ArbZG):
     freitextfrei, eigene Person sieht sie lesend (nicht in SELBST_FELDER),
     fremd nur Planung, Leitung und Kundenrolle wie die Schutzmerkmale. */
  "bereitschaftOptOut"];

/* Der Katalog der Personenfelder. Jedes Feld, das irgendwo an einer Person
   geschrieben wird, braucht hier eine Entscheidung — für die eigene Person
   (EIGENE_PERSON) und für fremde Personen je Rolle. */
/** @type {Record<string, string | ((p: any, ctx: any) => any)>} */
const FREMD_MITARBEITER = Object.fromEntries(PLAN.map((f) => [f, VOLL]));
FREMD_MITARBEITER.qualifikationen = qualifikationenFremd;
FREMD_MITARBEITER.qualNachweise = nachweiseFremd;

/* Der Betriebsrat sieht, was Personal, Qualifikationsmatrix, Nachweise und
   Kompetenzen zeigen — dieselben Nachweise wie Beschäftigte, dazu die
   Freigaben je Gerät. */
const FREMD_BETRIEBSRAT = { ...FREMD_MITARBEITER, kompetenzNachweise: VOLL };
const FREMD_MITARBEITER_EINTRAEGE = Object.entries(FREMD_MITARBEITER);
const FREMD_BETRIEBSRAT_EINTRAEGE = Object.entries(FREMD_BETRIEBSRAT);

/** Alle bekannten Personenfelder — für die Katalogprüfung. Was hier steht
    und weder in EIGENE_PERSON noch in den Fremd-Listen, geht an niemanden
    dieser beiden Rollen. */
export const PERSONENFELDER = [...new Set([...EIGENE_PERSON, "mutterschutz",
  "schwerbehindert", "notiz", "notizen", "emailVorher", "emailGeaendert",
  "nachtvorsorge", "rolleSeit", "rolleVerlauf", "urlaubshinweis", "geburtstag",
  "geburtsdatum", "personalnummer", "frueherePersonalnummern", "iban", "steuerId", "sozialversicherung",
  "notfall", "lohn", "gehalt", "zuschlaege", "einarbeitung", "nachweise",
  "neuerZugang", "anonymSeit", "schutz", "sichtbereich", "s34aRuht",
  /* Mehrere Schichtmodelle je Person (IMP-6 Teil 2, schichtzuordnung.mjs): vollständig nur Planung, Leitung und
     Kundenrolle. Die eigene Person (Beschäftigte, Schichtverantwortung) sieht seit IMP-6 Q4 ihre eigenen Zuordnungen
     ohne Stempel (eigeneZuordnungen unten) — nicht über EIGENE_PERSON, weil Wann/Wer/Version nicht mitgehen. Fremde
     Personen und der Betriebsrat (auch an der eigenen Person): nichts. Planrechnung unverändert. */
  "schichtmodellZuordnungen"])];

/* ------------------------------------------------------------------------
   DAS EIGENE SCHICHTMODELL (IMP-6 Q4, Betreiberentscheidung 2026-11-14)

   „Beschäftigte sehen ihr eigenes Modell; keine neuen Leserechte für den
   Betriebsrat.“ Umgesetzt als Positivliste:
   - an der eigenen Person die eigenen Zuordnungen, je Eintrag nur Kennung,
     Modell, Gültigkeit und Versatz — ohne Wann/Wer/Version (die nennen die
     Person, die geändert hat);
   - im Betrieb nur die Modelle, die eine eigene Zuordnung nennt, je Modell
     nur Kennung, Name und Zyklustage — ohne Stempel. Das Betriebsmodell
     („betrieb“) ist die Schichtfolge `zyklus`, die ohnehin sichtbar ist.
   Gilt für Beschäftigte und die Schichtverantwortung an der eigenen Person;
   der Betriebsrat bekommt nichts, auch nicht an der eigenen Person (Q4,
   Rückfrage P2-19). Kein Zeitfenster: Eine gefilterte Liste änderte die
   Bedeutung (fehlende oder leere Liste = Betriebsmodell unbefristet);
   eigene Angaben sind auch sonst ungefenstert (P2-19).
   Schreiben unverändert: Beschäftigte wirkungslos (zusammenfuehren nimmt
   nur SELBST_FELDER), Schichtverantwortung: unverändert zurückgeschickt
   bleibt der gespeicherte Stand, geändert 403 wie jedes Leitungsfeld
   (personenRueckfuellen/schichtRueckfuellen rechnen mit dieser Sicht).
   Folge (Review #372 M1, P2-19 (e)): Eine ältere Kopie der Schichtver-
   antwortung ohne diese Felder gilt dort als Löschung — 403 statt 200,
   Bestand unverändert; Neuladen löst es.
   Modellnamen sind Freitext der Planung (betriebliche Bezeichnung, keine
   Personendaten); ein Name eines Modells, das auch andere nutzen, geht mit.
   ------------------------------------------------------------------------ */
const ZUORDNUNG_FELD = "schichtmodellZuordnungen";
/** Was an einer eigenen Zuordnung hinausgeht (keine Stempel). */
export const ZUORDNUNG_FELDER_EIGEN = Object.freeze(["id", "modellId", "gueltigAb", "gueltigBis", "versatz"]);
/** Was an einem zugeordneten Modell hinausgeht (keine Stempel). */
export const MODELL_FELDER_EIGEN = Object.freeze(["id", "name", "tage"]);
const istEintrag = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Die eigenen Zuordnungen ohne Stempel — undefined, wenn die Person keine Liste trägt (Feld fehlt in der Sicht). */
export function eigeneZuordnungen(p) {
  if (!istEintrag(p) || !Object.prototype.hasOwnProperty.call(p, ZUORDNUNG_FELD) || !Array.isArray(p[ZUORDNUNG_FELD])) return undefined;
  return p[ZUORDNUNG_FELD].filter(istEintrag).map((z) => nimm(z, ZUORDNUNG_FELDER_EIGEN));
}
/** Die eigene Person mit den eigenen Zuordnungen (sofern sie welche trägt). */
function mitEigenenZuordnungen(aus, p) {
  const z = eigeneZuordnungen(p);
  return z === undefined ? aus : { ...aus, [ZUORDNUNG_FELD]: z };
}
/** Die Modelle, die eine eigene Zuordnung nennt — ohne Stempel. Ohne Person oder ohne Zuordnung: leere Liste. */
function schichtmodelleEigene(w, ctx) {
  const ich = liste(ctx && ctx.betrieb && ctx.betrieb.personen).find((p) => istEintrag(p) && gleich(p.id, ctx.ich));
  const ids = new Set((eigeneZuordnungen(ich) || []).map((z) => z.modellId)
    .filter((id) => (typeof id === "string" || typeof id === "number") && String(id) !== "betrieb").map(String));
  return liste(w).filter((x) => istEintrag(x) && ids.has(String(x.id))).map((x) => nimm(x, MODELL_FELDER_EIGEN));
}

/* ------------------------------------------------------------------------
   KATALOG DER ART.-9-NAHEN FELDER (T-11, L-16, R-03)

   Nur ein Verzeichnis — es entscheidet nichts. Die Sicht entscheiden die
   Positivlisten oben und unten; pruefungen/art9-katalog.test.js prüft gegen
   diesen Katalog, dass keines der Felder einer FREMDEN Person bei
   Beschäftigten, Betriebsrat, Betreiber oder Schichtverantwortung (ohne
   Bereich) ankommt. Die eigene Person sieht ihre eigenen Angaben (Art. 15).

   kategorie: gesundheit | schwangerschaft | freitext (kann alles enthalten)
   ------------------------------------------------------------------------ */
export const ART9_FELDER = Object.freeze({
  /** Felder an der Person; Punkt = Unterfeld. */
  person: Object.freeze([
    Object.freeze({ feld: "mutterschutz", kategorie: "schwangerschaft" }),
    Object.freeze({ feld: "mutterschutzEinwilligungen", kategorie: "schwangerschaft" }),
    Object.freeze({ feld: "schwerbehindert", kategorie: "gesundheit" }),
    /* Zeitraum der Schwerbehinderung für den Zusatzurlaub (§ 208 SGB IX): nur die Leitung (NUR_LEITUNG_FELDER). */
    Object.freeze({ feld: "zusatzurlaubSbv", kategorie: "gesundheit" }),
    Object.freeze({ feld: "nachtvorsorge", kategorie: "gesundheit" }),
    Object.freeze({ feld: "einschraenkungen.wiedereingliederung", kategorie: "gesundheit" }),
    /* „keine Nacht“ kann eine Erkrankung verraten; hinaus geht es nur als neutrale Einsatzregel. */
    Object.freeze({ feld: "einschraenkungen.keineNacht", kategorie: "gesundheit" }),
    Object.freeze({ feld: "notiz", kategorie: "freitext" }),
    Object.freeze({ feld: "notizen", kategorie: "freitext" }),
  ]),
  /** Felder einer Abwesenheit (Freitexte und Nachweise). */
  abwesenheit: Object.freeze([
    Object.freeze({ feld: "notiz", kategorie: "freitext" }),
    Object.freeze({ feld: "grund", kategorie: "freitext" }),
    Object.freeze({ feld: "anmerkung", kategorie: "freitext" }),
    Object.freeze({ feld: "nachweis", kategorie: "gesundheit" }),
  ]),
  /** Nachweise nach § 20 IfSG (Masernschutz): Qualifikationen mit `nurStatus` (branchen.mjs, MASERN) — als
      Eintrag in `qualNachweise` und `qualifikationen` einer Person. Fremd: gar nicht (nachweiseFremd). */
  nurStatusNachweise: Object.freeze([
    Object.freeze({ feld: "qualNachweise[nurStatus]", kategorie: "gesundheit", grundlage: "§ 20 IfSG" }),
    Object.freeze({ feld: "qualifikationen[nurStatus]", kategorie: "gesundheit", grundlage: "§ 20 IfSG" }),
  ]),
  /** Freitext-Wege im Betrieb, die nicht an einer Person hängen, aber Art.-9-Angaben tragen können. */
  freitextWege: Object.freeze([
    /* Hinweis einer Ausschreibung: schreibt die Planung für alle — geht an Beschäftigte und Betriebsrat. */
    Object.freeze({ feld: "ausschreibungen[].hinweis", kategorie: "freitext" }),
    /* Planänderungen: Zusatzfelder außerhalb von AENDERUNG gehen an niemanden außer Planung/Leitung. */
    Object.freeze({ feld: "aenderungen[]", kategorie: "freitext" }),
  ]),
  /** Abwesenheitsarten, deren bloße Art eine Gesundheits- oder Schwangerschaftsangabe ist. */
  abwesenheitsarten: Object.freeze([
    Object.freeze({ art: "krank", kategorie: "gesundheit" }),
    Object.freeze({ art: "mutterschutz", kategorie: "schwangerschaft" }),
    /* Pflege- und Verhinderungsarten verraten die Gesundheit Angehöriger. */
    Object.freeze({ art: "pflegezeit", kategorie: "gesundheit" }),
    Object.freeze({ art: "familienpflegezeit", kategorie: "gesundheit" }),
    Object.freeze({ art: "arbeitsverhinderung", kategorie: "gesundheit" }),
  ]),
  /** Bewusste, dokumentierte Ausnahme (RECHTEMATRIX ⁴, ABWESENHEITSARTEN_SV): Die Schichtverantwortung sieht
      im EIGENEN Bereich die Kategorie „krank“ (ohne Anmerkung) — für die Ersatzsuche. Sonst nichts davon. */
  ausnahmeSchichtBereich: Object.freeze(["krank"]),
  /** Zweite dokumentierte Ausnahme: Im EIGENEN Bereich sieht die Schichtverantwortung an Nur-Status-Nachweisen
      (Masernschutz) nur `qualId`, `ablauf` und `vorhanden` — für das Einsatz-Gate (nachweiseBereich). */
  ausnahmeSchichtBereichNachweis: Object.freeze(["qualId", "ablauf", "vorhanden"]),
});

/* ------------------------------------------------------------------------
   PERSONEN IN DER SICHT DER SCHICHTVERANTWORTUNG

   Bis Oktober 2026 bekam die Schichtverantwortung jede Person des Betriebs
   vollständig: Anschrift, Notfallkontakt, Lohnfelder, die Notiz der Leitung,
   Geheimnisse von Kalender und Push — auch aus fremden Bereichen. Jetzt
   drei Stufen, jede eine Positivliste (was fehlt, geht nicht hinaus):

   - die eigene Person wie bei Beschäftigten (EIGENE_PERSON);
   - Personen des eigenen Bereichs: was Planung, Ersatzsuche, Konten und die
     Schutzprüfung brauchen, dazu Telefon und Mobilnummer für Ausfälle;
   - der Springer-Pool: dasselbe ohne Konten und Wünsche;
   - alle übrigen wie für Beschäftigte (FREMD_MITARBEITER).

   Zum Bereich gehört, wer im Sichtfenster (SICHTFENSTER) irgendwann dort
   zugeordnet ist — Versetzungen im Planungszeitraum bleiben so sichtbar.
   Jede Person trägt `sichtbereich`, damit die Oberfläche weiß, wofür die
   Daten reichen; geschrieben wird das Feld nie (rechte.mjs füllt zurück).

   Schutzmerkmale (Commit S1): Mutterschutz, Schwerbehinderung, Geburtsdatum,
   das Datum der arbeitsmedizinischen Vorsorge und eine Wiedereingliederung
   gehen nicht mehr hinaus. Stattdessen trägt jede Person aus Bereich und
   Pool `planungsregeln` — Einsatzregeln ohne Grund, bei jedem Lesen aus dem
   gespeicherten Datensatz abgeleitet (server/lib/planungsregeln.mjs), nie
   gespeichert. Ein leeres Feld heißt: geprüft, keine Regel.

   Dienstbuch und Übergaben (Commit C2) sowie die Tagesnotizen (Commit C3)
   tragen eine einheitId und gehen nur für die eigene Einheit hinaus.
   ------------------------------------------------------------------------ */

/** Wie weit um heute die Zugehörigkeit zum Bereich zählt. Zentral, damit
    spätere Ansichten oder Branchen ein anderes Fenster wählen können. */
export const SICHTFENSTER = { vorTage: 60, nachTage: 90 };

const BEREICH_PERSON = [...PLAN, "bereich", "kompetenzNachweise", "einschraenkungen",
  "verfuegbarkeit", "wunschfrei", "stundenuebertrag", "startsaldo", "kontobuchungen", "urlaubsanspruch", "urlaubsanspruchJahr", "urlaubsuebertrag", "urlaubFrueher", "arbeitszeitverteilung",
  "einarbeitung", "telefon", "mobil"];
const POOL_PERSON = [...PLAN, "bereich", "kompetenzNachweise", "einschraenkungen",
  "verfuegbarkeit", "telefon", "mobil"];
/* Einschränkungen: die operativen Regeln (keine Nacht, kein Alleindienst,
   Dienste je Woche) bleiben; die Wiedereingliederung verrät eine Erkrankung
   und geht nur als neutrale Wochenstundengrenze in planungsregeln hinaus. */
/* Nachprüfung 9717ddf (M1-Rest): „keine Nacht“ geht nur noch als Einsatzregel
   nachtNichtZulaessig hinaus (planungsregeln) — wie jede andere Ursache. */
const EINSCHRAENKUNGEN_SCHICHT = ["keinAlleindienst", "maxDiensteWoche"];
/* Nachweise im eigenen Bereich: Qualifikation, Ablauf und — für die
   Status-Nachweise, an denen das Einsatz-Gate hängt — ob er vorliegt.
   Keine Datei. */
const nachweiseBereich = (p) => liste(p.qualNachweise).map((n) => nimm(n, ["qualId", "ablauf", "vorhanden"]));

const tagPlus = (s, n) => new Date(new Date(`${s}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);

/** Die Zugehörigkeit als lückenlose Abschnitte {von, bis, einheitId} — oder
    null, wenn die Person keine trägt (dann zählt `bereich`). Vor dem ersten
    Abschnitt gehört die Person keiner Einheit an. Lesesicht (imFenster) und
    Schreibweg (einheitAm in rechte.mjs) rechnen mit denselben Abschnitten. */
export function zugehoerigkeitsAbschnitte(p) {
  const z = liste(p && p.zugehoerigkeit).filter((x) => x && x.einheitId !== undefined)
    .map((x) => ({ ab: typeof x.ab === "string" && x.ab ? x.ab : "0000-01-01", einheitId: String(x.einheitId) }))
    .sort((a, b) => a.ab.localeCompare(b.ab));
  const basis = z.length ? z.map((x, i) => ({ von: x.ab, bis: z[i + 1] ? tagPlus(z[i + 1].ab, -1) : "9999-12-31", einheitId: x.einheitId })) : null;
  /* Rotation (WP-19.9, einsatz-ueberlagerung.mjs): Einsatz und bestätigter Wechsel überlagern die Zugehörigkeit am Tag — nur an
     einer Kopie im Speicher (Symbol), nie an der gespeicherten Person. */
  const ueber = p && typeof p === "object" ? /** @type {any} */ (p)[EINSATZ_UEBER] : undefined;
  return ueber ? abschnitteUeberlagern(basis, p.bereich, ueber) : basis;
}

/** War die Person im Fenster [von, bis] irgendwann einer dieser Einheiten zugeordnet? */
function imFenster(p, einheiten, von, bis) {
  const z = zugehoerigkeitsAbschnitte(p);
  if (!z) return p.bereich !== undefined && p.bereich !== null && einheiten.has(String(p.bereich));
  return z.some((x) => x.von <= bis && x.bis >= von && einheiten.has(x.einheitId));
}

/** Der Kontext der Personensicht: eigener Bereich (aus rechte.mjs), Pool, Fenster. */
export function schichtKontext(m, sitzung, eigene, heute, fenster = SICHTFENSTER) {
  const pool = new Set(liste(m && m.einheiten).filter((e) => e && e.pool).map((e) => String(e.id)));
  const eigeneId = (typeof eigene === "string" || typeof eigene === "number")
    && (typeof eigene !== "number" || Number.isFinite(eigene))
    && String(eigene).trim() !== "" && String(eigene) !== BR_BETRIEBSWEIT
    && !pool.has(String(eigene)) ? String(eigene) : null;
  return {
    rolle: "subplaner", ich: sitzung && typeof sitzung === "object" ? sitzung.person : null, eigene: eigeneId,
    pool,
    von: tagPlus(heute, -fenster.vorTage), bis: tagPlus(heute, fenster.nachTage), heute,
    nurStatus: new Set(liste(m && m.qualifikationen).filter((q) => q && q.nurStatus).map((q) => q.id)),
  };
}

/** eigen, bereich, pool oder fremd — für die Person selbst und für ihre Einträge. */
export function umfangVon(p, ctx) {
  if (!p || typeof p !== "object" || !ctx || ohnePersonWert(ctx.ich)) return "fremd";
  if (gleich(p.id, ctx.ich)) return "eigen";
  /* Ohne eigenen Bereich gibt es weder Bereich noch Pool — alles fremd. */
  if (!ctx.eigene) return "fremd";
  if (imFenster(p, new Set([ctx.eigene]), ctx.von, ctx.bis)) return "bereich";
  if (imFenster(p, ctx.pool, ctx.von, ctx.bis) || p.springer === true) return "pool";
  return "fremd";
}

/** Eine Person in der Sicht der Schichtverantwortung. */
export function schichtPersonSicht(p, ctx) {
  if (!p || typeof p !== "object") return p;
  const umfang = umfangVon(p, ctx);
  /* IMP-6 Q4: die eigenen Zuordnungen ohne Stempel (siehe eigeneZuordnungen). */
  if (umfang === "eigen") return { ...mitEigenenZuordnungen(nimm(p, EIGENE_PERSON), p), sichtbereich: "eigen" };
  if (umfang === "fremd") return { ...personSicht(p, { ...ctx, rolle: "mitarbeiter" }), sichtbereich: "fremd" };
  const aus = nimm(p, umfang === "bereich" ? BEREICH_PERSON : POOL_PERSON);
  if (Object.prototype.hasOwnProperty.call(p, "qualNachweise")) aus.qualNachweise = nachweiseBereich(p);
  if (aus.einschraenkungen && typeof aus.einschraenkungen === "object" && !Array.isArray(aus.einschraenkungen))
    aus.einschraenkungen = nimm(aus.einschraenkungen, EINSCHRAENKUNGEN_SCHICHT);
  /* Buchungen im Stundenkonto (Nr. 97): für den Saldo nötig, der Grund nicht. */
  if (aus.kontobuchungen !== undefined) aus.kontobuchungen = buchungenOhneGrund(aus.kontobuchungen);
  aus.planungsregeln = planungsregelnAbleiten(p, { von: ctx.von, heute: ctx.heute });
  aus.sichtbereich = umfang;
  return aus;
}

function personSicht(p, ctx) {
  if (!p || typeof p !== "object") return p;
  /* IMP-6 Q4: Beschäftigte sehen ihre eigenen Zuordnungen ohne Stempel; der Betriebsrat nicht (keine neuen Leserechte). */
  if (!ohnePersonWert(ctx.ich) && gleich(p.id, ctx.ich))
    return ctx.rolle === "mitarbeiter" ? mitEigenenZuordnungen(nimm(p, EIGENE_PERSON), p) : nimm(p, EIGENE_PERSON);
  const eintraege = ctx.rolle === "betriebsrat" ? FREMD_BETRIEBSRAT_EINTRAEGE : FREMD_MITARBEITER_EINTRAEGE;
  const aus = {};
  for (let i = 0; i < eintraege.length; i++) {
    const [feld, regel] = eintraege[i];
    if (!Object.prototype.hasOwnProperty.call(p, feld)) continue;
    aus[feld] = typeof regel === "function" ? regel(p, ctx) : p[feld];
  }
  return aus;
}

/* ------------------------------------------------------------------------
   EINZELNE SAMMLUNGEN
   ------------------------------------------------------------------------ */

/* Eine fremde Abwesenheit bleibt sichtbar — sonst stimmt die Besetzung
   nicht. Mehr als Zeitraum und Kategorie geht nicht hinaus: kein Grund,
   keine Anmerkung (dort steht die Anmerkung einer Krankmeldung), kein
   Nachweis. Dass jemand fehlt, ist Betriebswissen; warum, ist eine
   Gesundheitsangabe nach Art. 9 DSGVO. */
/* RB-2: Fälle der zweistufigen Krankmeldung (server/lib/krankmeldung.mjs). Eigene: Zeitraum, Anmerkung,
   Status. Der Verlauf (wer hat wann bestätigt) bleibt bei Planung und Leitung. */
const KRANK_FALL_EIGEN = ["id", "personId", "von", "bis", "notiz", "status"];
const KRANK_FALL_BEREICH = ["id", "personId", "von", "bis", "status"];
/* Abgeleitet (nie gespeichert — das Feld kommt beim Speichern immer aus dem gespeicherten Stand): ob die
   lesende Person den Fall selbst gemeldet hat; nur dann bietet die Oberfläche „Zurückziehen“ an (Review M1). */
const mitMelder = (aus, f, ctx) => (gleich(meldendePerson(f), ctx.ich) ? { ...aus, gemeldetVonMir: true } : aus);
function krankmeldungenEigene(w, ctx) {
  return liste(w).filter((f) => f && eigen(f, ctx.ich)).map((f) => mitMelder(nimm(f, KRANK_FALL_EIGEN), f, ctx));
}

function abwesenheiten(w, ctx) {
  return liste(w).map((a) => {
    if (!a || eigen(a, ctx.ich)) return a;
    const rein = nimm(a, ["id", "personId", "von", "bis"]);
    rein.art = a.art === "urlaub" || a.art === "frei" ? a.art : "abwesend";
    return rein;
  });
}

/* Anträge: die eigenen ganz. Von fremden nur offene Tauschgesuche ohne
   festen Partner — die Tauschbörse lebt davon, und den Text schreibt die
   Person ausdrücklich für alle. Wer sich gemeldet hat, bleibt verborgen;
   die Börse braucht nur die Zahl und ob die eigene Meldung darunter ist.
   Urlaubs- und Abwesenheitsanträge anderer, ihre Begründungen und die
   Antworten der Leitung gehen nicht hinaus. */
function anfragen(w, ctx) {
  const aus = [];
  for (const a of liste(w)) {
    if (!a) continue;
    if (eigen(a, ctx.ich)) { aus.push(a); continue; }
    /* Die gewählte Gegenseite eines Tauschs sieht den Antrag, um zu- oder abzusagen (tausch-gegenseite.mjs) — im Gerüst:
       ohne Antwort der Leitung, ohne Freigaben, ohne Meldungen. */
    if (istPartner(a, ctx.ich)) {
      aus.push({ ...nimm(a, ["id", "typ", "status", "personId", "partnerId", "von", "bis", "text", "erstellt", "partnerAntwort"]),
        interessenten: [] });
      continue;
    }
    if (a.typ !== "tausch" || a.status !== "offen" || a.partnerId) continue;
    const rein = nimm(a, ["id", "typ", "status", "personId", "von", "bis", "text", "erstellt"]);
    rein.partnerId = null;
    rein.interessenten = liste(a.interessenten).map((x, i) =>
      (gleich(x, ctx.ich) ? x : `verborgen-${i}`));
    aus.push(rein);
  }
  return aus;
}

/* Offene Schichten: die Ausschreibung für alle, die Meldungen nur die
   eigene. Namen, Zeitpunkte und Texte der anderen — und daraus abgeleitet
   ihr Stundenkonto und ihre Wünsche in der Rangfolge — gehören der Planung. */
function ausschreibungen(w, ctx) {
  return liste(w).map((a) => {
    if (!a || typeof a !== "object") return a;
    /* Wer die Schicht bekam (und wann), gehört der Planung — für Beschäftigte nur, wenn sie es selbst waren
       (WP-23b, M1: sonst verriet „vergeben an“ die Einteilung eines Entwurfstags, die abweichungen verbergen). */
    const rein = { ...a, bewerbungen: liste(a.bewerbungen).filter((b) => eigen(b, ctx.ich)) };
    /* WP-23 Option C: An einem Entwurfstag auch die eigene Vergabe nicht (sie ist eine Einteilung, die abweichungen verbergen). */
    if (!gleich(a.vergebenAn, ctx.ich) || vergabeEntwurf(a, ctx)) {
      if (Object.prototype.hasOwnProperty.call(a, "vergebenAn")) rein.vergebenAn = null;
      if (Object.prototype.hasOwnProperty.call(a, "vergebenZeit")) rein.vergebenZeit = null;
    }
    return rein;
  });
}
/* Ist die Vergabe einer Ausschreibung eine Einteilung an einem Entwurfstag? (nur wo der Entwurfsfilter für die Rolle gilt) */
const vergabeEntwurf = (a, ctx) => !!ctx.entwurfVerbergen && istEntwurfstag(ctx.betrieb, a && a.datum, ctx.laufenderTag);
function ausschreibungenOhneMeldungen(w, ctx) {
  return liste(w).map((a) => {
    if (!a || typeof a !== "object") return a;
    const rein = { ...a, bewerbungen: [] };
    if (vergabeEntwurf(a, ctx)) {
      if (Object.prototype.hasOwnProperty.call(a, "vergebenAn")) rein.vergebenAn = null;
      if (Object.prototype.hasOwnProperty.call(a, "vergebenZeit")) rein.vergebenZeit = null;
    }
    return rein;
  });
}

/* Jahresurlaubsrunde: Kopf für alle, Wünsche nur die eigenen. */
function urlaubsrunde(w, ctx) {
  if (!w || typeof w !== "object") return w;
  const rein = { ...w, wuensche: liste(w.wuensche).filter((x) => eigen(x, ctx.ich)) };
  if (Array.isArray(w.vorjahrZurueck))
    rein.vorjahrZurueck = w.vorjahrZurueck.filter((x) => gleich(x && x.personId !== undefined ? x.personId : x, ctx.ich));
  return rein;
}

/* Selbstplanung: Die Runde für alle. Fremde Einträge ohne Person und Zeit —
   die Deckelung zählt sie je Tag und Dienst, wer es war, braucht sie nicht. */
/* Selbstplanung (Review K1): Der Rundenkopf geht nur per Positivliste
   hinaus (RUNDENKOPF) — bis dahin per {...r}, samt „nicht übernommen" mit
   dem Befundtext Dritter. Einträge: eigene ganz, fremde nur Tag und Dienst.
   nichtUebernommen: nur die eigenen, als Kennung (selbstplanung.mjs). */
const SELBST_EINTRAG = ["personId", "datum", "dienstId", "zeit", "hinweise"];
function rundeSicht(r, eintragSichtbar, nichtSichtbar) {
  if (!r || typeof r !== "object") return r;
  return { ...nimm(r, RUNDENKOPF),
    eintraege: liste(r.eintraege).filter((e) => e && typeof e === "object")
      .map((e) => (eintragSichtbar(e) ? nimm(e, SELBST_EINTRAG) : nimm(e, ["datum", "dienstId"]))),
    ...(Array.isArray(r.nichtUebernommen)
      ? { nichtUebernommen: nichtUebernommenNormal(r.nichtUebernommen.filter((e) => e && nichtSichtbar(e))) } : {}) };
}
function selbstplanung(w, ctx) {
  return liste(w).map((r) => rundeSicht(r, (e) => eigen(e, ctx.ich), (e) => eigen(e, ctx.ich)));
}

/* Kompetenzen: der Katalog für alle, die Zuordnung `zugedacht` nur, soweit
   sie die eigene Person betrifft. */
function kompetenzenMitarbeiter(w, ctx) {
  return liste(w).map((k) => (k && Array.isArray(k.zugedacht)
    ? { ...k, zugedacht: k.zugedacht.filter((x) => gleich(x, ctx.ich)) } : k));
}

/* Einarbeitung: wer eingearbeitet wird oder begleitet. */
function einarbeitungEigen(w, ctx) {
  return liste(w).filter((e) => e && (gleich(e.personId, ctx.ich) || gleich(e.mentorId, ctx.ich)));
}

/* Betriebsmittel (B-A2, Betreiberentscheidung): Beschäftigte und Schichtverantwortung bekommen je Eintrag nur die Felder der
   Positivliste — bei einer Anlage (art „anlage“, WP-19) also Kennung, Art, Name, Kennzeichen sowie die Zuweisung (Person, Datum),
   das, was Kompetenzanzeigen über `betriebsmittelId` und die Auskunft nach Art. 15 brauchen. Anlagenfelder (Mindestbesetzung,
   Laufzeit, Grundlage) und alles Unbekannte gehen nicht hinaus, auch nicht an einem Eintrag anderer Art. Planung und Leitung
   (VOLL_BETRIEB) und der Betriebsrat (WEG) bleiben unberührt. Dieselbe Liste gilt beim Rückschreiben gekürzter Betriebsmittel
   (betriebsmittelGekuerzt). */
export const BETRIEBSMITTEL_FELDER_SICHT = Object.freeze(["id", "art", "name", "kennung", "personId", "seit"]);
export const betriebsmittelSicht = (b) => nimm(b, BETRIEBSMITTEL_FELDER_SICHT);
/** Rückschreiben gekürzter Betriebsmittel: An mitgeschickten Einträgen, deren Kennung gespeichert ist, zählt nur, was die Sicht
    zeigt; alles andere verwirft der Server vor der Rückfüllung (die Antwort hängt nicht von verworfenen Werten ab). Stimmt die
    Sicht des Mitgeschickten mit der Sicht des Gespeicherten überein (auch eine ältere Kopie, auch bei anderer Schlüsselreihenfolge),
    gilt der gespeicherte Eintrag. */
export function betriebsmittelGekuerzt(gespeichert, geschickt) {
  if (!Array.isArray(gespeichert) || !Array.isArray(geschickt)) return geschickt;
  const hatId = (b) => istObj(b) && (typeof b.id === "string" || (typeof b.id === "number" && Number.isFinite(b.id))) && String(b.id) !== "";
  const bekannt = new Map(gespeichert.filter(hatId).map((b) => [String(b.id), b]));
  return geschickt.map((e) => {
    if (!hatId(e) || !bekannt.has(String(e.id))) return e;
    const alt = bekannt.get(String(e.id)), kurz = betriebsmittelSicht(e);
    return JSON.stringify(kurz) === JSON.stringify(betriebsmittelSicht(alt)) ? alt : kurz;
  });
}

/* Betriebsmittel: was man selbst hat und was frei ist — nicht, wer welchen
   Schlüssel oder welches Fahrzeug trägt. B-A2: Felder nach Positivliste (betriebsmittelSicht).
   Ohne Person (fail-closed): nichts. */
function betriebsmittelEigen(w, ctx) {
  if (!ctx || ohnePersonWert(ctx.ich)) return [];
  return liste(w).filter((b) => istObj(b) && (b.personId === null || b.personId === undefined
    || b.personId === "" || gleich(b.personId, ctx.ich))).map(betriebsmittelSicht);
}

/* Sondereinsätze: nur die, denen man zugeteilt ist; ohne Auftraggeber und
   Kostenstelle. */
function sondereinsaetzeEigen(w, ctx) {
  return liste(w)
    /* WP-23 Option C: Die Zuteilung zu einem Sondereinsatz an einem Entwurfstag ist eine Einteilung des Entwurfs. */
    .filter((s) => !(s && typeof s === "object" && typeof s.datum === "string" && ctx.entwurfVerbergen && istEntwurfstag(ctx.betrieb, s.datum, ctx.laufenderTag)))
    .filter((s) => s && liste(s.zugeteilt).some((x) => gleich(x && x.personId !== undefined ? x.personId : x, ctx.ich)))
    /* zugeteilt: nur die eigene Person (WP-23b, N1): die übrigen Zugeteilten sind fremde Einteilungen. */
    .map((s) => { const r = { ...s }; delete r.auftraggeber; delete r.kostenstelle;
      r.zugeteilt = liste(s.zugeteilt).filter((x) => gleich(x && x.personId !== undefined ? x.personId : x, ctx.ich)); return r; });
}

/* Dokumentierte Unterdeckung (WP-23b, N3): Datum, Dienst und ein freier Grund (kann Namen enthalten). Für
   Beschäftigte fehlen die Einträge der Entwurfstage — sie verrieten die Planung eines Entwurfs. */
function unterschreitungenOhneEntwurf(w, ctx) {
  if (!ctx.entwurfVerbergen) return w;
  return liste(w).filter((u) => !(u && typeof u === "object") || !istEntwurfstag(ctx.betrieb, u.datum, ctx.laufenderTag));
}

/* Standorte: Name und Land (Feiertage), keine Koordinaten und kein Radius.
   Ob ein Stempel am Einsatzort liegt, entscheidet der Server. */
function standorte(w) {
  return liste(w).map((s) => nimm(s, ["id", "name", "land", "bundesland"]));
}

/* BESTÄTIGUNGSPROTOKOLL (Warnen statt sperren, Kette A; WP-10 d.1).
   Wer eine Einteilung trotz Befund bestätigt, hinterlässt hier einen
   Eintrag: Person, Tag, Dienst, Stufe, Befunde, freiwilliger Grund, wer
   bestätigt hat, Regelstand. Beschäftigte sehen das Protokoll nicht — es
   nennt fremde Personen und Gründe. Der Betriebsrat sieht es je Regel und
   Tag ohne Namen (Muster-BV, Anlage 5): keine Person, kein Name der
   bestätigenden Person (nur ihre Rolle), kein Freitext zum Grund (nur die
   Art) — ein Freitext kann Namen tragen. Befunde aus individuellen Schutz-
   oder Einsatzregeln werden neutral („individuelle Schutz- oder Einsatzregel
   betroffen"): Zusammen mit Tag und Dienst ließe sich in einem kleinen Team
   sonst auf das Merkmal schließen. Positivliste — was nicht hier steht, geht
   nicht hinaus. */
export const BESTAETIGUNG_FELDER = ["id", "personId", "datum", "dienstId", "aktion", "stufe", "befunde", "regelIds",
  "grundArt", "grund", "ohneGrund", "gelesen", "durch", "durchId", "rolle", "zeit", "regelstand", "behoben"];
/* Review WP-10, M1: Der Betriebsrat sieht abweichungen (den Plan)
   vollständig. Mit Tag und Dienst einer Bestätigung ließe sich die Person
   wiederfinden. Deshalb nur Regel, Stufe und Monat — kein Tag, kein Dienst,
   keine Bestätigungszeit (aenderungen tragen eine Zeit), kein Freitext,
   kein Name. Befunde nur als Kennung aus dem Befundkatalog; alle Schutz-
   und Einschränkungsbefunde heißen „schutz" (ohne Gesetz, ohne Merkmal);
   Altbestand mit Text wird nie im Wortlaut gezeigt. Fachlich offen: Reicht
   dem Betriebsrat der Monat? */
export const SCHUTZ_NEUTRAL = "schutz";
const schutzText = (b) => /Schutz|Einsatzregel|Einsatzeinschränkung|MuSchG|JArbSchG|SGB IX|Wiedereingliederung/i
  .test(`${b && b.quelle || ""} ${b && b.text || ""}`);
function regelFuerBetriebsrat(x) {
  const k = BEFUND_KATALOG[x.regel];
  /* WP-I5: Befunde interner Vorgaben bleiben dem Betriebsrat verborgen (Entscheidung 2026-11-25, 1.2: keine Sicht, Schalter AUS). */
  if (k && k.vorgabe) return "sonstiges";
  if (k) return k.schutz ? SCHUTZ_NEUTRAL : x.regel;
  /* Altbestand ohne Kennung: nie der Wortlaut. */
  if (schutzText(x)) return SCHUTZ_NEUTRAL;
  if (/^abwesend\b/i.test(String(x.text || "")) || x.quelle === "Abwesenheit") return "abwesend";
  return "sonstiges";
}
/* Nachprüfung WP-10 (M1-Rest): Auch einzelne Einträge ohne Tag ließen sich
   über Monat, Aktion, Rolle und Reihenfolge noch einer Person zuordnen. Der
   Betriebsrat bekommt deshalb nur Zählwerte je Monat, Regel und Stufe —
   keine Einträge, keine Kennungen, keine Aktion, keine Rolle, keine
   Reihenfolge der Bestätigungen (sortiert nach Monat, Regel, Stufe). Unter
   der Mindestgruppe steht „<k" statt der Zahl. k: die zentrale Mindestgruppe
   (kleingruppe.mjs, Betreiberentscheidung 2026-11-29: 5, je Betrieb nur
   erhöhbar; bis dahin hier eine eigene Konstante 3). Offen (Hinweis,
   KONZEPT-KLEINGRUPPEN.md E-B3): Die Zähler werden live gezählt — zwei
   Abrufe vor und nach einer Bestätigung ergeben deren Differenz. */
/** Untergrenze der Mindestgruppe (kleingruppe.mjs); der Name bleibt für bestehende Aufrufer. */
export const BR_MINDESTGRUPPE = KLEINGRUPPE_K;
/** @param {any} w Bestätigungsprotokoll @param {{ betrieb?: any }} [ctx] Sichtkontext (der Betrieb, für eine erhöhte Mindestgruppe) */
export function bestaetigungenBetriebsrat(w, ctx) {
  const mindest = kleingruppeK(ctx && ctx.betrieb);
  const zaehler = new Map();
  const schutz = zaehlerDifferenzschutz(ctx);
  if (!schutz) return [];   // G1 (Opus W211): ohne Betrieb und Tag fail-closed, nie live zählen
  for (const b of liste(w)) {
    if (!b || typeof b !== "object" || typeof b.datum !== "string") continue;
    const monat = b.datum.slice(0, 7);
    if (!schutz(monat, b.zeit)) continue;
    for (const regel of new Set(liste(b.befunde).filter((x) => x && typeof x === "object").map(regelFuerBetriebsrat))) {
      const stufe = typeof b.stufe === "string" ? b.stufe : null;
      const k = `${monat}|${regel}|${stufe}`;
      /* Eine Sammelbestätigung (Review B1) zählt so viele Einteilungen, wie sie deckt. */
      const zahl = b.art === "sammel" ? (Number.isInteger(b.anzahl) && b.anzahl >= 0 ? b.anzahl : 1) : 1;
      zaehler.set(k, { monat, regel, stufe, n: ((zaehler.get(k) || {}).n || 0) + zahl });
    }
  }
  const zeilen = [...zaehler.values()]
    .sort((a, b) => a.monat.localeCompare(b.monat) || a.regel.localeCompare(b.regel) || String(a.stufe).localeCompare(String(b.stufe)))
    .map(({ monat, regel, stufe, n }) => ({ monat, regel, stufe, anzahl: n < mindest ? `<${mindest}` : n }));
  /* Komplementärunterdrückung (W211, N-09 b): Ist in einer Gruppe (Monat, Regel) genau eine Zelle unter k, wird auch die kleinste
     Zahl der Gruppe verborgen — sonst ließe sich die kleine Zelle aus einer anderswo bekannten Summe der Gruppe zurückrechnen. */
  const gruppen = new Map();
  for (const z of zeilen) gruppen.set(`${z.monat}|${z.regel}`, [...(gruppen.get(`${z.monat}|${z.regel}`) || []), z]);
  for (const g of gruppen.values()) {
    if (g.filter((z) => typeof z.anzahl === "string").length !== 1) continue;
    const zahlen = g.filter((z) => typeof z.anzahl === "number").sort((a, b) => a.anzahl - b.anzahl);
    if (zahlen.length) zahlen[0].anzahl = BR_ZAEHLER_UNTERDRUECKT;
  }
  return zeilen;
}

/** Wert einer Zelle, die als Komplement einer kleinen Zelle verborgen wird (W211). */
export const BR_ZAEHLER_UNTERDRUECKT = "unterdrückt";

/**
 * Differenzschutz der Bestätigungszähler (W211, N-09 b/c; Rückschlussprüfung: docs/acc45/N09-RUECKSCHLUSS.md).
 * Nur im Sichtkontext mit Betrieb UND laufendem Tag (die Sicht setzt beides); sonst null, und der Zähler gibt fail-closed [] aus (G1).
 * Ein Monat zählt erst, wenn er abschließend ist: abgeschlossen, die Nachbestätigungsfrist (RUECKBLICK_TAGE) nach dem Monatsende
 * vorbei, und nie wiedergeöffnet oder per Korrekturrevision geändert. Alles andere ergibt keine Zeile, auch keine neue Zelle —
 * eine Bestätigung ändert die Ausgabe dann nicht (keine Differenz), ohne Zustand und ohne Abfragebudget.
 * Einträge mit Serverzeit nach dem Fristende zählen nicht mehr (M1): der einmal ausgegebene Wert eines Monats bleibt stehen.
 * @returns {null | ((monat: string, zeit?: string) => boolean)}
 */
function zaehlerDifferenzschutz(ctx) {
  const tag = ctx && ctx.laufenderTag;
  if (!ctx || !ctx.betrieb || typeof tag !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) return null;
  return (monat, zeit) => {
    const e = abschlussEintrag(ctx.betrieb, monat);
    if (!e || e.abgeschlossen !== true) return false;
    if (liste(e.verlauf).some((x) => x && x.art === "wiederoeffnung") || liste(e.revisionen).length) return false;
    const [j, mo] = monat.split("-").map(Number);
    const ende = new Date(Date.UTC(j, mo, 0) + RUECKBLICK_TAGE * 86400000).toISOString().slice(0, 10);
    /* M1 (Opus W211): Der Server setzt `zeit` an jedem neuen Eintrag, bestehende sind unveränderlich. Ein Eintrag nach dem Fristende
       zählt nicht — der veröffentlichte Wert ist damit eingefroren. Altbestand ohne `zeit` zählt weiter. */
    if (typeof zeit === "string" && /^\d{4}-\d{2}-\d{2}/.test(zeit) && zeit.slice(0, 10) > ende) return false;
    return tag > ende;
  };
}


/* ------------------------------------------------------------------------
   DER KATALOG DER BETRIEBSFELDER
   Je Feld: [mitarbeiter, betriebsrat].
   ------------------------------------------------------------------------ */
const R = (fn) => ({ art: REDUZIERT, fn });

/* ENTWÜRFE (WP-23). Ein Monatsplan ist ein Entwurf, bis die Planung ihn
   freigibt (m.freigaben[JJJJ-MM]). Bis hierher bekamen Beschäftigte die
   Einteilungen (`abweichungen`) aller Monate — auch die, an denen die
   Planung noch arbeitet: Ein Dienst, den es morgen vielleicht nicht mehr
   gibt, stand auf dem Telefon. Jetzt fehlen die Einteilungen eines nicht
   freigegebenen Monats in der Antwort an Beschäftigte.

   - Was gilt als sichtbar: die Einteilungen eines freigegebenen Monats und
     jeder Tag bis einschließlich heute (Berliner Zeit). Was heute oder
     früher liegt, ist in Kraft und kein Entwurf mehr: Die Ansicht „Mein
     Dienst heute“ und das Einstempeln brauchen den heutigen Dienst, die
     Ist-Ansichten die vergangenen. Ein Entwurf ist, was nach heute liegt und
     zu einem nicht freigegebenen Monat gehört. Nichts anderes.
   - Ein Eintrag ohne gültigen Tag im Schlüssel („Person|JJJJ-MM-TT") ist
     kein Plan und geht nicht hinaus (fail-closed).
   - Nur Beschäftigte. Der Betriebsrat behält den ganzen Plan: Die
     Mitbestimmung bei Beginn, Ende und Verteilung der Arbeitszeit setzt
     voraus, dass er den Entwurf vor der Freigabe prüfen kann. Planung,
     Leitung und Schichtverantwortung planen selbst und sehen den Entwurf.
   - Gespeichert wird nichts anders: Beschäftigte schreiben `abweichungen`
     nicht (eigenesZusammen), der gespeicherte Plan bleibt beim Speichern
     unberührt.
   - Übergang: Der Filter wirkt nur, wenn der Betrieb die Freigabe benutzt
     (mindestens ein freigegebener Monat) oder `einstellungen.planFreigabePflicht`
     eingeschaltet ist (planfreigabe.mjs). Sonst bliebe nach dem Ausrollen kein
     Einsatz mehr sichtbar. */
export { laufenderTag, freigegebeneMonate } from "./planfreigabe.mjs";
/* Die Regel je Tag wird einmal je Aufruf aufbereitet (planfreigabe.mjs entwurfstagPruefer), nicht je Eintrag. Für einen
   festen Plan (lib/fest.mjs) hängt das Ergebnis nur an ihm und an der Kennung der Regel (Freigabe, freigegebene Monate,
   heute) — nicht an der Person: einmal gerechnet, für alle Beschäftigten dasselbe (eingefrorene, feste) Ergebnis. */
const PLAN_OHNE_ENTWURF = new WeakMap();
function planOhneEntwurf(w, ctx) {
  if (!istObj(w)) return {};
  if (!ctx.entwurfVerbergen) return w;
  /* Eine Entscheidung für Server und Oberfläche: planfreigabe.mjs (istEntwurfstag).
     Ein Eintrag ohne gültigen Tag gilt dort als Entwurf und fällt weg. */
  const regel = entwurfstagPruefer(ctx.betrieb, ctx.laufenderTag);
  const kennung = istFest(w) ? regel.kennung() : null;
  if (kennung !== null) {
    const g = PLAN_OHNE_ENTWURF.get(w);
    if (g && g.kennung === kennung) return g.erg;
  }
  /* P2027-W2: Ohne Zwischen-Arrays (Object.entries/filter/fromEntries) und mit kleinem Tages-Cache,
     da viele Einträge dasselbe Datum teilen (100 % ergebnisgleich). */
  const tagCache = new Map();
  const erg = {};
  for (const k in w) {
    if (!Object.prototype.hasOwnProperty.call(w, k)) continue;
    const t = schluesselTag(k);
    let istE = tagCache.get(t);
    if (istE === undefined) {
      istE = regel.istEntwurf(t);
      tagCache.set(t, istE);
    }
    if (!istE) erg[k] = w[k];
  }
  if (kennung !== null) PLAN_OHNE_ENTWURF.set(w, { kennung, erg: festMerken(Object.freeze(erg)) });
  return erg;
}

/* Objekte (WP-19, modul-posten.mjs), Sicht der Beschäftigten (Nutzerentscheidung W3 offen, bis dahin
   konservativ): nur Objekte, auf deren Posten die Person selbst eingeteilt ist. */
const objekteMitPosten = (objekte, postenIds) => liste(objekte)
  .filter((o) => o && typeof o === "object" && liste(o.posten).some((p) => p && postenIds.has(p.id)));
/* Planänderungen (aenderungen, `datum`) und Mitteilungen: ohne die Einträge eines Entwurfstags (WP-23 Option C). */
const ohneEntwurfstage = (w, ctx, tagVon) => (ctx.entwurfVerbergen
  ? liste(w).filter((e) => !(e && typeof e === "object") || !istEntwurfstag(ctx.betrieb, tagVon(e), ctx.laufenderTag)) : liste(w));
/* Eigene Mitteilungen: die zu einem Entwurf gehören nicht in die Sicht — dieselbe Regel wie die Zustellung (zustellregeln.mjs). */
function nachrichtenEigeneOhneEntwurf(w, ctx) {
  const eigene = liste(w).filter((e) => eigen(e, ctx.ich));
  if (!ctx.entwurfVerbergen) return eigene;
  return eigene.filter((n) => !(n && typeof n === "object") || !betrifftEntwurf(ctx.betrieb, n, { rolle: ctx.rolle }, ctx.laufenderTag));
}
/* Betriebsrat: der Plan wie er ist, solange der Entwurfsfilter für ihn nicht gilt (BR_ENTWURF_VERBERGEN, planfreigabe.mjs). */
const brPlanOhneEntwurf = (w, ctx) => (ctx.entwurfVerbergen ? planOhneEntwurf(w, ctx) : w);

/* Posten- und Bereichsplan („Person|Tag“) für Beschäftigte: nur die eigenen Einteilungen, und Entwurfsmonate
   gehen wie bei den Abweichungen nicht hinaus (WP-23, Review M1). */
function eigenOhneEntwurf(w, ctx) {
  const eigen = istObj(w) ? eigeneEintraege(w, ctx.ich) : {};
  return planOhneEntwurf(eigen, ctx);
}
function objekteEigene(w, ctx) {
  const roh = ctx.betrieb && typeof ctx.betrieb.postenPlan === "object" && ctx.betrieb.postenPlan ? ctx.betrieb.postenPlan : {};
  /* Die Objekte leiten sich aus dem Posten-Plan ab: Ohne denselben Filter verriete ein Objekt die Entwurfsplanung. */
  const plan = planOhneEntwurf(roh, ctx);
  const ids = new Set(Object.entries(plan).filter(([k]) => eigenerSchluessel(k, ctx.ich)).flatMap(([, v]) => postenIdsVon(v)));
  return objekteMitPosten(w, ids);
}

/* Wachbuch (modul-wachbuch.mjs): Einträge der Form { "Kennung|Tag": Eintrag } nach Verfasser. */
export const wachbuchEigene = (w, ctx) => objektFilter(w, (k, v) => (istObj(v) && gleich(v.vonId, ctx.ich) ? v : undefined));
/* Rotation (modul-rotation.mjs): Einträge { "Kennung|von": Eintrag } der eigenen Person. */
const rotationEigene = (w, ctx) => objektFilter(w, (k, v) => (istObj(v) && gleich(v.personId, ctx.ich) ? v : undefined));
/* Rotation in der Sicht der Schichtverantwortung (RO-3): eigene Einträge unverändert; fremde Personen nur als wirksamer
   (bei Wechsel: bestätigter) Eintrag „einsatz“ oder „zugehoerigkeit“ für die eigene, nutzbare Einheit am Tag `ctx.heute`
   ohne `vermerk`, `pflicht` oder unbekannte Felder (Positivliste; fail-closed ohne Einheit, Person oder gültigen Tag). */
const ROTATION_FELDER_EINSATZ_SV = Object.freeze(["id", "personId", "art", "einheitId", "von", "bis"]);
const ROTATION_FELDER_WECHSEL_SV = Object.freeze(["id", "personId", "art", "einheitId", "von", "bis", "bestaetigt"]);
function rotationSchichtEintrag(v) {
  if (v.art === "einsatz") return nimm(v, ROTATION_FELDER_EINSATZ_SV);
  if (v.art === "zugehoerigkeit") return nimm(v, ROTATION_FELDER_WECHSEL_SV);
  return undefined;
}
function rotationSchichtKontextOk(ctx) {
  if (!ctx || ohnePersonWert(ctx.ich)) return null;
  const pool = ctx.pool instanceof Set ? ctx.pool : new Set();
  const hatEigene = ((typeof ctx.eigene === "string" && ctx.eigene.trim() !== "" && ctx.eigene !== BR_BETRIEBSWEIT)
    || (typeof ctx.eigene === "number" && Number.isFinite(ctx.eigene)))
    && eigeneEinheitNutzbar(ctx.eigene, pool);
  const heute = typeof ctx.heute === "string" && kalendertagEcht(ctx.heute) ? ctx.heute : null;
  if (!hatEigene || !heute || !(ctx.personen instanceof Map)) return null;
  return { heute };
}
function rotationSchicht(w, ctx) {
  if (!istObj(w) || !ctx || ohnePersonWert(ctx.ich)) return {};
  const kOk = rotationSchichtKontextOk(ctx);
  return objektFilter(w, (k, v) => {
    if (!istObj(v)) return undefined;
    if (gleich(v.personId, ctx.ich)) return v;
    if (!kOk) return undefined;
    if (!rotationWirksam(v) || !eintragDerEinheit(v, ctx.eigene)) return undefined;
    if (!ctx.personen.has(String(v.personId))) return undefined;
    if (typeof v.von !== "string" || !kalendertagEcht(v.von)) return undefined;
    if (v.bis !== undefined && v.bis !== null && (typeof v.bis !== "string" || !kalendertagEcht(v.bis))) return undefined;
    if (v.von > kOk.heute || (v.bis !== undefined && v.bis !== null && v.bis < kOk.heute)) return undefined;
    return rotationSchichtEintrag(v);
  });
}
/** Rückschreiben gekürzter Rotationseinträge (analog betriebsmittelGekuerzt, z. B. Tageswechsel nach Mitternacht):
    nur für fremde, wirksame Einträge der eigenen Einheit mit gültigem `von <= heute` wird eine exakt der
    Positivlisten-Projektion entsprechende Kopie auf den gespeicherten Stand (inkl. `vermerk`) zurückgeführt. */
export function rotationSchichtGekuerzt(gespeichert, geschickt, ctx) {
  if (!istObj(gespeichert) || !istObj(geschickt)) return geschickt;
  const kOk = rotationSchichtKontextOk(ctx);
  if (!kOk) return geschickt;
  const aus = {};
  for (const [k, neu] of Object.entries(geschickt)) {
    if (!Object.prototype.hasOwnProperty.call(gespeichert, k)) { aus[k] = neu; continue; }
    const alt = gespeichert[k];
    if (!istObj(alt) || !istObj(neu) || gleich(alt.personId, ctx.ich)) { aus[k] = neu; continue; }
    if (!rotationWirksam(alt) || !eintragDerEinheit(alt, ctx.eigene) || !ctx.personen.has(String(alt.personId))) { aus[k] = neu; continue; }
    if (typeof alt.von !== "string" || !kalendertagEcht(alt.von) || alt.von > kOk.heute) { aus[k] = neu; continue; }
    if (alt.bis !== undefined && alt.bis !== null && (typeof alt.bis !== "string" || !kalendertagEcht(alt.bis))) { aus[k] = neu; continue; }
    const proj = rotationSchichtEintrag(alt);
    if (!proj) { aus[k] = neu; continue; }
    const projKeys = Object.keys(proj).sort();
    const neuKeys = Object.keys(neu).sort();
    if (projKeys.length === neuKeys.length && projKeys.every((f, i) => f === neuKeys[i] && neu[f] === proj[f])) {
      aus[k] = alt;
    } else {
      aus[k] = neu;
    }
  }
  return aus;
}

/* Positivliste für m.einstellungen (MA, Schichtverantwortung, Betriebsrat — fail-closed): nur Felder, die
   Oberfläche und gemeinsame Prüfregeln lesen; unbekannte Schlüssel, Entgelt-/Lohnfelder und *Von/*Am-Vermerke
   gehen nicht hinaus. branchenmodule/regelwerte/modulprotokoll, kiSteuerung und ausfallkette filtern ihre
   eigenen Teil-Sichten anschließend weiter. */
const EINSTELLUNGEN_ERLAUBT_BASIS = Object.freeze([
  "geoPruefung", "geoModus",
  "planFreigabePflicht", "brEntwurfVerbergen",
  "wochenstunden", "sollWochenstunden",
  "maxUrlaubJeEinheit", "urlaubsanspruch", "urlaubsfristen", "resturlaubHinweise",
  "ausgleichGrenze", "ausgleichFristMonate", "ausgleichWochen",
  "ruhezeit", "ruhezeitAusnahmeAbs2",
  "maxFolge", "maxNachtFolge", "maxTagesstunden", "maxVerschiebungMin",
  "pausen", "nachtVon", "nachtBis", "nachtschichtAbStunden", "zusatzurlaub",
  "quote", "pakete", "reihenfolge", "kontobeginn",
  "stundenkontoUebertrag", "feiertagsregel", "kontoGrenzeHart",
  "jugendschutz", "s34a",
  "vertretungArt", "kleingruppeK",
  "branchenmodule", "regelwerte", "modulprotokoll", "kiSteuerung", "ausfallkette",
]);
const EINSTELLUNGEN_ERLAUBT_SET = new Set(EINSTELLUNGEN_ERLAUBT_BASIS);
const MITBESTIMMUNGSNACHWEIS_BR_FELDER = Object.freeze(["stand", "vertretung", "keineVertretungGrund", "am"]);
const MITBESTIMMUNGSNACHWEIS_VEREINBARUNG_FELDER = Object.freeze(["art", "bezeichnung", "abgeschlossenAm", "gegenstand", "fundstelle"]);
const MITBESTIMMUNGSNACHWEIS_VERLAUF_FELDER = Object.freeze(["stand", "am", "vertretung", "vereinbarungenHash"]);
function mitbestimmungsnachweisBR(mn) {
  if (!istObj(mn)) return undefined;
  const aus = nimm(mn, MITBESTIMMUNGSNACHWEIS_BR_FELDER);
  if (Array.isArray(mn.vereinbarungen)) {
    aus.vereinbarungen = mn.vereinbarungen.filter(istObj).map((v) => nimm(v, MITBESTIMMUNGSNACHWEIS_VEREINBARUNG_FELDER));
  }
  if (Array.isArray(mn.verlauf)) {
    aus.verlauf = mn.verlauf.filter(istObj).map((e) => nimm(e, MITBESTIMMUNGSNACHWEIS_VERLAUF_FELDER));
  }
  return aus;
}
function einstellungenPositiv(w, rolle) {
  if (!istObj(w)) return w;
  const aus = {};
  for (const [k, v] of Object.entries(w)) {
    if (EINSTELLUNGEN_ERLAUBT_SET.has(k)) { aus[k] = v; continue; }
    if (k === "entwurfsmodell") {
      /* Nur `aktiv` geht hinaus (betriebMarkiert liest ausschließlich e.aktiv === true);
         von, am, nachweisStand, rechtsgrundlage, verlauf, migration und uebergangGemeldet bleiben intern. */
      if (istObj(v)) aus.entwurfsmodell = { aktiv: v.aktiv === true };
      continue;
    }
    if (k === "mitbestimmungsnachweis") {
      if (rolle === "betriebsrat") {
        const proj = mitbestimmungsnachweisBR(v);
        if (proj !== undefined) aus.mitbestimmungsnachweis = proj;
      } else if (istObj(v) && typeof v.vertretung === "string") aus.mitbestimmungsnachweis = { vertretung: v.vertretung };
      continue;
    }
    if (k === "einsatzAuswertung") {
      /* Nur `aktiv` (bzw. Betriebsrat zusätzlich `vertretungsModus`); von, am, nachweisStand, dokumentationRef, rechtsgrundlage und verlauf bleiben intern.
         L-10: `aktiv` spiegelt die wirksame Freigabe (einsatzAuswertungFreigegeben), damit eine automatische Sperrung nach Erhöhung von mitbestimmungsnachweis.stand sofort als inaktiv erscheint. */
      if (istObj(v)) {
        const aktiv = einsatzAuswertungFreigegeben({ einstellungen: w }, true);
        aus.einsatzAuswertung = rolle === "betriebsrat"
          ? { aktiv, ...(typeof v.vertretungsModus === "string" ? { vertretungsModus: v.vertretungsModus } : {}) }
          : { aktiv };
      }
    }
  }
  return aus;
}
function einstellungenSicht(w, ctx) {
  const gefiltert = einstellungenPositiv(w, ctx.rolle);
  return ausfallketteSicht(
    kiSteuerungSicht(
      moduleinstellungenSicht(gefiltert, ctx.rolle, ctx.vorgabenBetriebsrat),
      ctx.rolle,
      { brPauseWirkt: kiBetriebsratPauseAn() },
    ),
    ctx.rolle,
  );
}

export const BETRIEB = {
  /* Stammdaten und Regelwerk — ohne sie rechnet kein Plan. */
  id: [VOLL, VOLL], name: [VOLL, VOLL], branche: [VOLL, VOLL],
  bundesland: [VOLL, VOLL], einheitLabel: [VOLL, VOLL],
  /* Bedarf je Einheit (E-15): Beschäftigte sehen keinen (keine Lage), der Betriebsrat alles, die Schichtverantwortung nur
     den der eigenen Einheit (SCHICHT unten). */
  einheiten: [R(einheitenOhneBedarf), VOLL],
  dienstarten: [VOLL, VOLL], zyklus: [VOLL, VOLL], anker: [VOLL, VOLL],
  zyklusLaenge: [VOLL, VOLL], gruppen: [VOLL, VOLL], versatzTageVon: [VOLL, VOLL],
  zuschlaege: [VOLL, VOLL], rollennamen: [VOLL, VOLL],
  /* Einstellungen: Positivliste (fail-closed) für Beschäftigte, Schichtverantwortung und Betriebsrat;
     zusätzlich Teil-Sichten für Branchenmodule (WP-19.0, RECHTEMATRIX ²⁹), kiSteuerung und ausfallkette. */
  einstellungen: [R(einstellungenSicht), R(einstellungenSicht)],
  /* Die Oberfläche richtet Navigation und Knöpfe danach (darf → m.matrix). */
  matrix: [VOLL, VOLL],
  briefing: [VOLL, VOLL], aufgaben: [VOLL, VOLL], qualifikationen: [VOLL, VOLL],
  genehmigungsstufen: [VOLL, VOLL], tarifwerk: [VOLL, VOLL],
  /* Kein Bestandsfeld (Commit D1c) — rechte.mjs entfernt es zusätzlich für jede Rolle. */
  session: [WEG, WEG],
  version: [VOLL, VOLL], stand: [VOLL, VOLL],
  /* Gebuchte Pakete steuern, welche Ansichten es gibt (kann()). */
  pakete: [VOLL, VOLL],
  /* Die Leiste „Testphase endet" sehen alle. */
  status: [VOLL, VOLL], stichtag: [VOLL, VOLL], laeuftAb: [VOLL, VOLL],

  /* Der Plan selbst. */
  abweichungen: [R(planOhneEntwurf), R(brPlanOhneEntwurf)], planstaende: [VOLL, VOLL], freigaben: [VOLL, VOLL],
  /* Patientenbelegung und Therapieminuten (S2-21): Beschäftigte erhalten keine Stationsbelegung;
     die Schichtverantwortung sieht nur die eigene, nutzbare Einheit (SCHICHT unten); der Betriebsrat
     behält die betriebliche Aggregatsicht ohne Personenbezug (BR_GELTUNG_REGELN). */
  unterschreitungen: [R(unterschreitungenOhneEntwurf), R(unterschreitungenOhneEntwurf)], belegung: [WEG, VOLL], therapie: [WEG, VOLL],
  aushang: [VOLL, VOLL],
  standorte: [R(standorte), R(standorte)],
  /* Einsatzorte (WP-20): Koordinaten und Umkreis gehen nur an Planung und Leitung; ob ein Stempel am
     Einsatzort liegt, entscheidet der Server. */
  einsatzorte: [WEG, WEG],
  /* Tageszuordnungen (Geo P2, ISSUE:12): Beschäftigte (und Schichtverantwortung) nur die eigenen ohne
     Änderungsvermerk; der Betriebsrat sieht keine Einsatzorte einzelner Personen. */
  einsatzortAm: [R(einsatzortAmEigen), WEG],
  /* Wann/Wer der letzten Änderung (WP-20, M1/N7): wie die Orte selbst nur für Planung und Leitung. */
  einsatzorteGeaendertAm: [WEG, WEG], einsatzorteGeaendertVon: [WEG, WEG],

  /* Personen und personenbezogene Sammlungen. */
  personen: [R((w, ctx) => liste(w).map((p) => personSicht(p, ctx))),
    R((w, ctx) => liste(w).map((p) => personSicht(p, ctx)))],
  abwesenheiten: [R(abwesenheiten), R(abwesenheiten)],
  /* Zweistufige Krankmeldung (RB-2): Beschäftigte nur die eigenen Fälle, der Betriebsrat keine
     (Gesundheitsangabe; wirksame Krankheit sieht er wie bisher als „abwesend“). */
  krankmeldungen: [R(krankmeldungenEigene), WEG],
  anfragen: [R(anfragen), WEG],
  wuensche: [NUR_EIGENE, WEG],
  einspruenge: [NUR_EIGENE, WEG],
  ausschreibungen: [R(ausschreibungen), R(ausschreibungenOhneMeldungen)],
  urlaubsrunde: [R(urlaubsrunde), WEG],
  selbstplanung: [R(selbstplanung), WEG],
  nachrichten: [R(nachrichtenEigeneOhneEntwurf), R(nachrichtenEigeneOhneEntwurf)],
  notrufe: [NUR_EIGENE, NUR_EIGENE],
  /* Ist-Zeiten und Stempelereignisse sind personenbezogen (E1): Beschäftigte
     nur die eigenen, der Betriebsrat keine — die Mitbestimmung betrifft das
     Verfahren, nicht die Zeiten einzelner Personen. Eine aggregierte
     Auswertung für den Betriebsrat ist ein eigenes Thema. Bis E1 bekam der
     Betriebsrat die Zeiten aller Personen ohne Korrekturgrund.
     Die eigenen Stempelereignisse bekommt er wie jede Beschäftigte: Wer im
     Schichtdienst steht, stempelt (/api/stempeln nimmt nur die eigene
     Person an) — und muss den eigenen offenen Beginn sehen, sonst bietet
     die Oberfläche erneut „Einstempeln" an. Fremde Stempel und jede
     Ist-Erfassung, auch die eigene, bleiben weg (sichtIstDaten „keine").
     Fachlich bestätigt am 2026-11-02; dokumentiert in RECHTEMATRIX.md ¹⁴.
     Klarstellung WP-14b (N4): Der eigene Stempel trägt seine Korrekturen
     (vorher/nachher) und Anträge (ist, vorschlag) — Zeiten der eigenen
     Person, damit der Betriebsrat den eigenen Antrag stellen und verfolgen
     kann. Keine Ist-Erfassung (erfassung), keine fremden Zeiten. */
  erfassung: [NUR_EIGENE, WEG],
  einstempeln: [NUR_EIGENE, NUR_EIGENE],
  /* Monatsabschluss (WP-16): Beschäftigte, Betriebsrat und — über diese Spalte — die Schichtverantwortung
     sehen nur, welche Monate abgeschlossen sind; Wer, Wann, Grund, Verlauf, Prüfsumme und die abgewiesenen
     Stempel (mit Person und Tag) nur Planung und Leitung (RECHTEMATRIX ²⁹). */
  monatsabschluss: [R(abschlussStatus), R(abschlussStatus)],
  /* Urlaubskonten (urlaubskonto.mjs): Beschäftigte nur das eigene, der Betriebsrat nichts. */
  urlaubskonten: [R((w, ctx) => urlaubskontoEigenes(w, ctx.ich)), WEG],
  /* Eingefrorenes Ist abgeschlossener Monate (WP-16, Review H1; isteinfrieren.mjs): wie die Erfassung —
     Beschäftigte die eigenen Tage, Betriebsrat nichts (er rechnet kein Ist einzelner Personen).
     Dazu das Verzeichnis des Betriebs je Monat („*|JJJJ-MM": Dienstarten, Lohnarten, Zuschlagsregeln — ohne
     Personenbezug; WP-16 Nachtrag H-neu-1), auf das die eigenen Tage verweisen. */
  istEingefroren: [R(eigenesIstEingefroren), WEG],
  fahrzeiten: [NUR_EIGENE, WEG],
  checks: [NUR_EIGENE, WEG],
  ansichten: [NUR_EIGENE, NUR_EIGENE],
  kompetenzen: [R(kompetenzenMitarbeiter), VOLL],
  einarbeitung: [R(einarbeitungEigen), VOLL],
  /* Posten (WP-19, modul-posten.mjs): Objekte mit Posten enthalten keine Personendaten; Beschäftigte und die
     Schichtverantwortung sehen nur Objekte mit Einteilung (W3 offen), der Betriebsrat keine. Die Einteilung auf Posten (`postenPlan`, „Person|Tag“) sieht die Person nur für sich selbst, die
     Schichtverantwortung im eigenen Bereich am Tag, der Betriebsrat nicht. */
  objekte: [R(objekteEigene), WEG],
  postenPlan: [R(eigenOhneEntwurf), WEG],
  /* Bereichsplan (WP-19, modul-bereichsplan.mjs): wie postenPlan. Die Bereiche selbst stehen an der Einheit (einheiten). */
  bereichsPlan: [R(eigenOhneEntwurf), WEG],
  /* Tageszuordnung zum Einsatzbereich (E-15, einsatzbereiche.mjs): Beschäftigte die eigenen, der Betriebsrat wie den Plan
     (abweichungen), die Schichtverantwortung die Einträge ihrer Einheit (SCHICHT). Außerhalb des Entwurfsmodells (P18). */
  einsatzbereiche: [R(eigenOhneEntwurf), R(brPlanOhneEntwurf)],
  /* Wachbuch (WP-19, modul-wachbuch.mjs, W4 a+b): Beschäftigte nur die selbst verfassten Einträge (keine Namen Dritter),
     die Schichtverantwortung nur Einträge der eigenen Einheit (SCHICHT unten), der Betriebsrat nichts; Planung und Leitung alles. */
  wachbuch: [R(wachbuchEigene), WEG],
  /* Bereitschaftsdienst (WP-19, modul-bereitschaftsdienst.mjs): Dienste je Person und Tag nur für die Person selbst
     (vorläufig, Betreiberentscheidung nötig); die Stufen (Faktoren, Sachfeld) nur Planung und Leitung. */
  bereitschaftStufen: [WEG, WEG],
  bereitschaft: [R(eigenOhneEntwurf), WEG],
  /* Funktionsdienst (WP-19, modul-funktionsdienst.mjs): Einteilung wie bereichsPlan (Plan: „Sicht wie bereichsPlan“); die
     Bereiche selbst (Sachfeld) nur Planung und Leitung (vorläufig). */
  funktionsbereiche: [WEG, WEG],
  funktionsPlan: [R(eigenOhneEntwurf), WEG],
  /* Rotation (WP-19, modul-rotation.mjs): Einsätze und Zugehörigkeitswechsel je Person, Form „Kennung|von“ — Beschäftigte
     nur die eigenen Einträge, Schichtverantwortung zusätzlich wirksame (bestätigte) Einträge der eigenen Einheit am Tag
     ohne Vermerk/Freitext (SCHICHT unten, RO-3), Betriebsrat nichts. */
  rotationen: [R(rotationEigene), WEG],
  /* Pflegequalifikation (WP-19, modul-pflegequal.mjs): Niveaus je Betrieb (Konfiguration, keine Personendaten). Fail-closed. */
  pflegeNiveaus: [WEG, WEG],
  /* BE-12 P0.2 (4 neue aktive Branchenpakete, Zustand 3): Sachfelder fail-closed (WEG),
     Personenfelder nur eigene Einträge außerhalb Entwurf (wie postenPlan/bereichsPlan/funktionsPlan), Betriebsrat WEG. */
  touren: [WEG, WEG],
  tourenPlan: [R(eigenOhneEntwurf), WEG],
  lagerbereiche: [WEG, WEG],
  wellenPlan: [R(eigenOhneEntwurf), WEG],
  reviere: [WEG, WEG],
  revierPlan: [R(eigenOhneEntwurf), WEG],
  wechselgruppen: [WEG, WEG],
  wechselPlan: [R(eigenOhneEntwurf), WEG],
  /* Interne Vorgaben (WP-I4, vorgaben.mjs): Beschäftigte und Schichtverantwortung nichts. Planung und Leitung lesen den eigenen
     Betrieb (Betreiberentscheidung 2026-11-25, 1.1); ändern darf nur org.edit (Leitung, Kundenrolle). Betriebsrat: vorläufig nichts
     (Mitbestimmung nach § 87 BetrVG, rechtliche Rückmeldung offen); die Lesesicht ohne Personenbezug steht hinter
     VORGABEN_BETRIEBSRAT_LESEN (AUS, 1.2), das Protokoll der Vorgaben ebenso (moduleinstellungenSicht). */
  vorgaben: [WEG, R((w, ctx) => vorgabenBetriebsratSicht(w, ctx.vorgabenBetriebsrat))],
  /* Anheften (WP-I7 Teil 6, anheften.mjs): Karte „Person|Tag“ → Stempel. Planung und Leitung (Vollsicht) lesen sie; Beschäftigte,
     Schichtverantwortung und Betriebsrat nicht. Beschäftigte bekommen seit Teil 7 (Betreiberentscheidung 27.11.) nur den abgeleiteten
     Hinweis `festEingeplant` an eigenen Einteilungen (bestandSicht), nie die Karte. */
  angeheftet: [WEG, WEG],
  /* Mehrere Schichtmodelle je Betrieb (IMP-6 Teil 2, schichtzuordnung.mjs): vollständig nur Planung, Leitung und
     Kundenrolle; sie wirken noch nicht auf die Planrechnung. Beschäftigte und Schichtverantwortung (SCHICHT übernimmt die
     Spalte) seit IMP-6 Q4 nur die Modelle ihrer eigenen Zuordnungen ohne Stempel; der Betriebsrat nichts. */
  schichtmodelle: [R(schichtmodelleEigene), WEG],
  /* W83 P6 (4): Fassungen der Schichtmodelle mit Gültigkeitsbeginn (Betriebsebene) — nur Planung, Leitung und Kundenrolle
     (vorläufig; Beschäftigte und Schichtverantwortung sehen die Fassungen ihrer Modelle nicht, der Betriebsrat nichts). */
  schichtmodellFassungen: [WEG, WEG],
  /* Anlagen (WP-19) sind Betriebsmittel der Art „anlage“ mit mindestBesetzung, laufzeit und grundlage — keine Personendaten.
     Beschäftigte und Schichtverantwortung: nur die Positivfelder (betriebsmittelSicht, B-A2); Betriebsrat nichts. */
  betriebsmittel: [R(betriebsmittelEigen), WEG],
  sondereinsaetze: [R(sondereinsaetzeEigen), WEG],
  /* Freigabeleiste und Verteilung zeigen Planänderungen mit Vorlauf. Betriebsrat: nur die Felder, die jeder
     Schreiber setzt (AENDERUNG, wie die Schichtverantwortung) — Zusatzfelder (Freitexte) gingen vorher VOLL hinaus
     (T-11, Opus-Review N1). */
  aenderungen: [WEG, R((w, ctx) => ohneEntwurfstage(w, ctx, (e) => e.datum).map((e) => (e && typeof e === "object" ? aenderungFelder(e) : e)))],
  /* Bestätigungsprotokoll (WP-10 d.1): Beschäftigte nicht, Betriebsrat ohne Namen. */
  bestaetigungen: [WEG, R(bestaetigungenBetriebsrat)],

  /* Inhalte ohne belegten Bedarf dieser Rollen. Übergaben und Dienstbuch
     tragen Bewohner- und Vorfallsangaben ohne Bereichsbezug; das
     Betriebsprotokoll hat für den Betriebsrat (noch) keine Ansicht. */
  dienstbuch: [WEG, WEG], uebergaben: [WEG, WEG], protokoll: [WEG, WEG],
  notizen: [WEG, WEG], tagesnotizen: [WEG, WEG],
  /* Gehört dem Betreiber, nicht dem Betrieb: alte und neue Anmeldeadressen. */
  adressAenderungen: [WEG, WEG],

  /* Kaufmännisches und Vertragliches. */
  tarif: [WEG, WEG], seit: [WEG, WEG], bis: [WEG, WEG], testTage: [WEG, WEG],
  selbstAngelegt: [WEG, WEG], preisgestaltung: [WEG, WEG], rabattGrund: [WEG, WEG],
  preisversion: [WEG, WEG], preisversionZustimmungen: [WEG, WEG],
  kontakt: [WEG, WEG], kontaktName: [WEG, WEG], anschrift: [WEG, WEG],
  ustId: [WEG, WEG], notiz: [WEG, WEG], raum: [WEG, WEG], lohnarten: [WEG, WEG],
  aufbewahrung: [WEG, WEG],
  /* W9-Lohn 4 (W10 M-14): Zuschlagsbasis je Art — Leitung und Planung sehen sie (Vorschau, Editor, Export rechnen mit
     der gespeicherten Basis wie der Abschluss); Beschäftigte und Betriebsrat nicht. */
  zuschlagsbasis: [WEG, WEG],
  /* W71 S6: Verlauf der Zuschlagsregeln (wer, wann, alt → neu) — für Leitung und Planung (VOLL_BETRIEB), nicht für
     Beschäftigte, Betriebsrat und Schichtverantwortung. */
  zuschlaegeVerlauf: [WEG, WEG],
  /* W8-A (S7): Verlauf der Lohnfreigabe-Rechte — nur Leitung über betriebSichtVoll (hinter CENTRIC_LOHN_FREIGABE_PERSON). */
  lohnfreigabeVerlauf: [WEG, WEG],

  /* Altnamen aus früheren Fassungen, von keiner Ansicht gelesen. */
  aushaenge: [WEG, WEG], checklisten: [WEG, WEG], listeneintraege: [WEG, WEG],
};

/* Ganz oben im Bestand: nur Zähler, Sitzungsmarke und der eigene Betrieb. */
const OBEN = ["version", "stand", "session"];

/* ------------------------------------------------------------------------
   ANWENDEN
   ------------------------------------------------------------------------ */

function leerFuer(feld, wert) {
  if (Array.isArray(wert)) return [];
  if (OBJEKT_SAMMLUNGEN.has(feld)) return {};
  return undefined;
}

/** Der Betrieb in der Sicht der Rolle. Unbekannte Felder fallen weg. */
/** @param {any} m @param {any} sitzung @param {{ vorgabenBetriebsrat?: boolean, betriebsratEntwurfVerbergen?: boolean }} [optionen] nur für Tests: den Schalter der Betriebsrat-Sicht der Vorgaben und BR_ENTWURF_VERBERGEN setzen */
export function betriebSicht(m, sitzung, optionen) {
  if (!m || typeof m !== "object") return m;
  if (!sitzung || typeof sitzung !== "object") return {};
  const rolle = sitzung.rolle;
  const spalte = rolle === "betriebsrat" ? 1 : 0;
  const ctx = {
    rolle, ich: sitzung.person,
    entwurfVerbergen: entwurfVerbergenFuer(m, rolle, optionen && typeof optionen.betriebsratEntwurfVerbergen === "boolean" ? optionen.betriebsratEntwurfVerbergen : undefined), betrieb: m, laufenderTag: laufenderTag(),
    nurStatus: new Set(liste(m.qualifikationen).filter((q) => q && q.nurStatus).map((q) => q.id)),
    vorgabenBetriebsrat: optionen && typeof optionen.vorgabenBetriebsrat === "boolean" ? optionen.vorgabenBetriebsrat : VORGABEN_BETRIEBSRAT_LESEN,
  };
  const aus = {};
  for (const [feld, wert] of Object.entries(m)) {
    const eintrag = BETRIEB[feld];
    if (!eintrag) continue;                                // unbekannt: geht nicht hinaus
    const regel = eintrag[spalte];
    let neu;
    if (regel === VOLL) neu = wert;
    else if (regel === WEG) neu = leerFuer(feld, wert);
    else if (regel === NUR_EIGENE) {
      if (Array.isArray(wert)) neu = wert.filter((e) => eigen(e, ctx.ich));
      else if (wert && typeof wert === "object") neu = eigeneEintraege(wert, ctx.ich);
      else neu = leerFuer(feld, wert);
    } else neu = regel.fn(wert, ctx);
    if (neu !== undefined) aus[feld] = neu;
  }
  return aus;
}

/** Der Bestand in der Sicht der Rolle: oben nur das Nötigste, darunter der
    eigene Betrieb. */
export function bestandSicht(bestand, sitzung, eigener, optionen) {
  const aus = nimm(bestand, OBEN);
  if (eigener) {
    aus.mandanten = [betriebSicht(eigener, sitzung, optionen)];
    /* Der Oberfläche sagen, dass Ist-Daten aus Datenschutzgründen fehlen (E1):
       Sonst hielte sie eine fehlende Erfassung für „nicht erfasst" und rechnete
       mit der Planzeit, als wäre sie die tatsächliche (src/istdaten.js). Das
       Feld entsteht nur in der Antwort; ein gespeichertes zählt nie (es steht
       in keinem Katalog). */
    const ich = sitzung && sitzung.person;
    aus.mandanten[0].sichtIstDaten = sitzung && sitzung.rolle === "mitarbeiter" && ich !== null && ich !== undefined
      ? { umfang: "eigene", person: ich } : { umfang: "keine" };
    /* Entwürfe (WP-23): Der Oberfläche sagen, dass die Einteilungen nicht freigegebener
       Monate nach `heute` fehlen. Sonst rechnete personTag für diese Tage die Schichtfolge und
       zeigte einen Regeldienst, den die Planung vielleicht längst geändert hat. Das Feld entsteht
       nur in der Antwort (wie sichtIstDaten), ein gespeichertes zählt nie. */
    if (sitzung && entwurfVerbergenFuer(eigener, sitzung.rolle, optionen && typeof optionen.betriebsratEntwurfVerbergen === "boolean" ? optionen.betriebsratEntwurfVerbergen : undefined))
      aus.mandanten[0].sichtEntwuerfe = { heute: laufenderTag() };
    /* F26 (W171): Geltungsbereich eines Betriebsratszugangs ohne Personenbindung (brGeltung unten). Nur in der Antwort. */
    if (sitzung && sitzung.rolle === "betriebsrat" && ohnePerson(sitzung)) {
      const geltung = brGeltung(eigener, sitzung);
      /* F32 (W186): serverseitig auf den Geltungsbereich begrenzt (brGeltungFiltern); betriebsweit („ALLE“) wie bisher.
         Nur mit CENTRIC_BR_GELTUNG_SERVER (Vorgabe aus) — ohne Schalter wie vor W186 (Einschaltvoraussetzung F32-BR-GELTUNG.md). */
      if (brGeltungServerAn() && geltung.einheit !== BR_BETRIEBSWEIT) aus.mandanten[0] = brGeltungFiltern(aus.mandanten[0], eigener, geltung.einheit);
      aus.mandanten[0].sichtGeltung = geltung;
    }
    /* W211 (N-09 a): Standardsicht der Vertretung — Auswertungen aggregiert, operative Einzelinformationen nach den eingeräumten
       Rechten. Nur Kennzeichen in der Antwort, nie gespeichert; hinter CENTRIC_VERTRETUNG_AGGREGIERT (Vorgabe aus).
       Erst nach brGeltungFiltern setzen, damit der fail-closed-Filter das Objekt nicht zu {} leert. */
    if (sitzung && sitzung.rolle === "betriebsrat" && vertretungAggregiertAn()) aus.mandanten[0].sichtStandard = { auswertung: "aggregiert", operativ: "nach-rechten" };
    /* Anheften (WP-I7 Teil 7, Betreiberentscheidung 27.11.): Beschäftigte sehen an ihren EIGENEN Einteilungen den Hinweis „Fest
       eingeplant“ — nur ein Kennzeichen je eigenem Person|Tag, ohne Wann/Wer, ohne fremde Anheftungen, ohne Protokoll; die Karte
       selbst bleibt WEG. Nie gespeichert (rechte.mjs abgeleiteteEntfernen, teilweg.mjs NUR_SERVER), keine Rechte daraus. */
    if (sitzung && sitzung.rolle === "mitarbeiter") {
      const fest = festEingeplantEigene(eigener, aus.mandanten[0], sitzung.person);
      if (Object.keys(fest).length) aus.mandanten[0].festEingeplant = fest;
    }
    /* Neutrale Bezeichnung eigener Einsatzorte (Geo P2, ISSUE:12): nur id, name, art (und aktiv: false) —
       nie Koordinate, Umkreis, Quelle oder Prüfdatum; nie für Betriebsrat oder Betreiber; nie gespeichert. */
    if (sitzung && (sitzung.rolle === "mitarbeiter" || sitzung.rolle === "subplaner")) {
      eigeneOrteAnzeigen(eigener, aus.mandanten[0], sitzung.person);
    }
  }
  return aus;
}

/**
 * F26 (W171, Betreiberentscheidung 2026-12-05): Geltungsbereich eines Betriebsratszugangs OHNE Personenbindung — allein
 * aus dem, was der Zugang einräumt: die Einheit der Sitzung (Code `gruppe`, einrichten.mjs; Sitzung `einheit`,
 * daten.mjs Code-Anmeldung, betriebsauswahl.mjs). Eindeutig nur, wenn sie genau eine Einheit DIESES Betriebs nennt.
 * Sonst `einheit: null` — nie der ganze Betrieb („ALLE“ ist keine Einräumung), nie eine Einheit eines fremden Betriebs.
 * Öffnet keine Daten: Die Sicht bleibt die des Betriebsrats; das Feld sagt der Oberfläche nur, welche Einheit sie zeigt.
 * @param {any} m gespeicherter eigener Betrieb @param {any} sitzung
 * @returns {{ einheit: string | null }}
 */
/** Hat der Betrieb eine Einheit mit der Kennung „ALLE“? Dann ist „ALLE“ mehrdeutig (wie br-einheit.mjs / br-inventur.mjs, fail-closed). @param {any} m */
const alleAlsEinheit = (m) => liste(m && m.einheiten).some((x) => x && typeof x === "object" && String(x.id) === BR_BETRIEBSWEIT);

export function brGeltung(m, sitzung) {
  const e = sitzung ? sitzung.einheit : null;
  /* W197 (F32-Wortlaut, Betreiber): ausdrücklich betriebsweit eingeräumt („ALLE“) ist nicht „unklar“. Die Daten sind dieselben
     wie bisher (ungefiltert, siehe oben); das Feld sagt der Oberfläche nur, dass alle Einheiten gezeigt werden dürfen.
     Trägt zugleich eine Einheit die Kennung „ALLE“, bleibt die Einräumung mehrdeutig (keine Einzelpersonendaten). */
  if (e === BR_BETRIEBSWEIT) return { einheit: alleAlsEinheit(m) ? null : BR_BETRIEBSWEIT };
  if ((typeof e !== "string" && typeof e !== "number") || (typeof e === "number" && !Number.isFinite(e)) || String(e).trim() === "") return { einheit: null };
  const treffer = liste(m && m.einheiten).filter((x) => x && typeof x === "object" && x.id !== undefined && x.id !== null && String(x.id) === String(e));
  return { einheit: treffer.length === 1 ? String(e) : null };
}

/** F32 (W186): ausdrücklich betriebsweit eingeräumter Zugang (Sitzungseinheit genau „ALLE“) — Daten wie bisher. */
export const BR_BETRIEBSWEIT = "ALLE";
const GANZE_ZEIT = ["0000-01-01", "9999-12-31"];
const ohnePerson = (/** @type {any} */ s) => !s || ohnePersonWert(s.person);

/**
 * Prüfer des Geltungsbereichs (F32): Gehört die Person `pid` im Zeitraum `von`…`bis` der Einheit an? Ohne lesbaren Tag: je.
 * Keine Person des Betriebs: kein Personenbezug (true), außer bei unklarem Geltungsbereich (fail-closed: false).
 * Nicht eindeutige Einheit: keine Person (false). Gemeinsam für die Antwort
 * (brGeltungFiltern) und den vom Server gerechneten Dienst (brGeltungTagFuer).
 * @param {any} roh gespeicherter Betrieb @param {string | null} einheit
 */
function geltungPruefer(roh, einheit) {
  const nurE = new Set(einheit === null || einheit === undefined ? [] : [String(einheit)]);
  const personen = new Map(liste(roh && roh.personen).filter((p) => p && typeof p === "object" && p.id !== undefined && p.id !== null)
    .map((p) => [String(p.id), p]));
  const istPerson = (/** @type {any} */ pid) => (typeof pid === "string" || typeof pid === "number") && personen.has(String(pid));
  const drin = (/** @type {any} */ pid, /** @type {any} */ von, /** @type {any} */ bis) => {
    if (!nurE.size) return false;
    const p = personen.get(String(pid));
    if (!p) return true;
    const [a, b] = gueltigerTag(von) ? [von, gueltigerTag(bis) && bis >= von ? bis : von] : GANZE_ZEIT;
    return imFenster(p, nurE, a, b);
  };
  return { personen, istPerson, hatEinheit: nurE.size === 1, drin };
}

/**
 * F32 (W186, Korrektur b): Tages-Prädikat für schichtfolgeServer — `(pid, tag) => boolean` nur für einen Betriebsrat ohne Person,
 * nicht betriebsweit, mit CENTRIC_BR_GELTUNG_SERVER; sonst null (keine Begrenzung, wie bisher).
 * @param {any} roh gespeicherter eigener Betrieb @param {any} sitzung
 * @returns {((pid: any, tag: string) => boolean) | null}
 */
export function brGeltungTagFuer(roh, sitzung) {
  if (!brGeltungServerAn() || !sitzung || sitzung.rolle !== "betriebsrat" || !ohnePerson(sitzung)) return null;
  const geltung = brGeltung(roh, sitzung);
  if (geltung.einheit === BR_BETRIEBSWEIT) return null;
  const { drin } = geltungPruefer(roh, geltung.einheit);
  return (pid, tag) => drin(pid, tag, tag);
}

/* ---- Positivliste (W186, Korrektur a): jedes Feld, das der Katalog BETRIEB dem Betriebsrat gibt, hat hier eine ausdrückliche
   Regel. Ein Feld ohne Regel geht nicht hinaus (leer) — ein neues Feld mit Personenkennungen geht also nicht von selbst durch.
   Der Wachhund in pruefungen/w186-br-geltung-korrektur.test.js vergleicht die Liste mit dem Katalog. ---- */
/** @typedef {{ drin: (pid: any, von?: any, bis?: any) => boolean, istPerson: (pid: any) => boolean, hatEinheit: boolean }} GeltungPruefer */
/** @type {(w: any) => any} Ohne Personenkennung (Stammdaten, Regelwerk, Konfiguration) oder Aggregat: unverändert. */
const G_UNVERAENDERT = (w) => w;
/** Sammlung „Person|Tag…“ → Wert: nur Schlüssel der Person an Tagen im Geltungsbereich; Schlüssel ohne Person bleiben nur mit eindeutiger Einheit. */
const gSchluessel = (/** @type {any} */ w, /** @type {GeltungPruefer} */ g) => {
  if (!istObj(w)) return w;
  return Object.fromEntries(Object.entries(w).filter(([k]) => {
    const i = k.indexOf("|");
    if (i < 0) return g.drin(k);
    const tag = k.slice(i + 1, i + 11);
    return g.drin(k.slice(0, i), tag, tag);
  }));
};
/** Liste von Einträgen mit `personId` und Zeitraum (`von`/`bis` oder `datum`): nur Einträge im Geltungsbereich. */
const gPersonListe = (/** @type {any} */ w, /** @type {GeltungPruefer} */ g) => liste(w).filter((x) => {
  if (!istObj(x) || x.personId === undefined || x.personId === null) return true;
  return g.drin(x.personId, x.von ?? x.datum, x.bis ?? x.datum);
});
/** Kennung einer Person außerhalb (oder ohne eindeutigen Geltungsbereich): neutralisiert (null). @param {any} pid @param {GeltungPruefer} g @param {any} [von] @param {any} [bis] */
const gNeutral = (pid, g, von, bis) => (pid === undefined || pid === null ? pid : (g.hatEinheit && (!g.istPerson(pid) || g.drin(pid, von, bis)) ? pid : null));
/** @type {Record<string, (w: any, g: GeltungPruefer) => any>} */
export const BR_GELTUNG_REGELN = {
  /* Stammdaten, Regelwerk, Konfiguration — ohne Personenkennung. */
  id: G_UNVERAENDERT, name: G_UNVERAENDERT, branche: G_UNVERAENDERT, bundesland: G_UNVERAENDERT, einheitLabel: G_UNVERAENDERT,
  einheiten: G_UNVERAENDERT, dienstarten: G_UNVERAENDERT, zyklus: G_UNVERAENDERT, anker: G_UNVERAENDERT, zyklusLaenge: G_UNVERAENDERT,
  gruppen: G_UNVERAENDERT, versatzTageVon: G_UNVERAENDERT, zuschlaege: G_UNVERAENDERT, rollennamen: G_UNVERAENDERT,
  einstellungen: G_UNVERAENDERT, matrix: G_UNVERAENDERT, briefing: G_UNVERAENDERT, aufgaben: G_UNVERAENDERT,
  qualifikationen: G_UNVERAENDERT, genehmigungsstufen: G_UNVERAENDERT, tarifwerk: G_UNVERAENDERT, version: G_UNVERAENDERT,
  stand: G_UNVERAENDERT, pakete: G_UNVERAENDERT, status: G_UNVERAENDERT, stichtag: G_UNVERAENDERT, laeuftAb: G_UNVERAENDERT,
  standorte: G_UNVERAENDERT, vorgaben: G_UNVERAENDERT,
  /* Je Einheit/Tag/Schicht bzw. Einheit/Woche (Belegung, Therapieminuten), Monatsstatus — keine Person. */
  belegung: G_UNVERAENDERT, therapie: G_UNVERAENDERT, monatsabschluss: G_UNVERAENDERT,
  /* Handeln der Planung/Leitung je Monat bzw. Tag und Dienst und das Schwarze Brett für alle: `durch`/`von` ist der Name der
     handelnden Person als Text, keine Kennung einer Person im Plan (F32-BR-GELTUNG.md, Positivliste). */
  freigaben: G_UNVERAENDERT, aushang: G_UNVERAENDERT,
  /* W198 (F32-Restpunkt): Eine dokumentierte Unterdeckung trägt keine Einheit (Datum, Dienst, durch, freier Grund). Ob sie im
     Geltungsbereich liegt, lässt sich nicht feststellen; der Grund kann Personen nennen. Datum, Dienst und `durch` bleiben
     (Information über die Unterdeckung), der Grund geht nicht hinaus (`grundVerborgen`). Betriebsweit („ALLE“) unverändert. */
  unterschreitungen: (w) => liste(w).map((x) => (istObj(x) && typeof x.grund === "string" && x.grund
    ? { ...x, grund: "", grundVerborgen: true } : x)),
  /* Aggregat mit Kleingruppenschutz (bestaetigungenBetriebsrat) — Informationsrecht des Betriebsrats, bleibt. */
  bestaetigungen: G_UNVERAENDERT,
  /* Personenbezogen. */
  personen: G_UNVERAENDERT,                                  // eigene Regel in brGeltungFiltern
  abweichungen: gSchluessel, einsatzbereiche: gSchluessel,
  planstaende: (w, g) => (istObj(w) ? Object.fromEntries(Object.entries(w).map(([mon, abbild]) => [mon, gSchluessel(abbild, g)])) : w),
  abwesenheiten: gPersonListe, aenderungen: gPersonListe,
  kompetenzen: (w, g) => gPersonListe(w, g).map((x) => {
    if (!istObj(x)) return x;
    let neu = x;
    if (Array.isArray(x.personIds)) neu = { ...neu, personIds: x.personIds.filter((/** @type {any} */ pid) => g.drin(pid)) };
    if (Array.isArray(x.zugedacht)) neu = { ...neu, zugedacht: neu.zugedacht.filter((/** @type {any} */ pid) => g.drin(pid)) };
    return neu;
  }),
  einarbeitung: (w, g) => gPersonListe(w, g).map((x) => (istObj(x) && Object.prototype.hasOwnProperty.call(x, "mentorId")
    ? { ...x, mentorId: gNeutral(x.mentorId, g, x.von, x.bis) } : x)),
  ausschreibungen: (w, g) => liste(w).map((x) => {
    if (!istObj(x)) return x;
    const aus = { ...x, bewerbungen: gPersonListe(x.bewerbungen, g).filter((b) => !istObj(b) || b.personId === undefined || b.personId === null
      || g.drin(b.personId, x.datum, x.datum)) };
    const an = gNeutral(x.vergebenAn, g, x.datum, x.datum);
    if (an !== x.vergebenAn) { aus.vergebenAn = null; aus.vergebenZeit = null; }
    return aus;
  }),
  /* Eigene Sammlungen des Zugangs (NUR_EIGENE): Ein Zugang ohne Person hat keine. */
  nachrichten: () => [], notrufe: () => [], einstempeln: () => ({}), ansichten: () => [],
  /* Nur in der Antwort (bestandSicht): ohne Personenbezug. */
  sichtIstDaten: G_UNVERAENDERT,
  sichtEntwuerfe: G_UNVERAENDERT,
};

/**
 * F32 (W186, Betreiberentscheidung 2026-12-05 11:00; Korrekturen nach Opus-Prüfung): Der Server begrenzt die Daten eines
 * Betriebsrats OHNE Personenbindung auf seinen Geltungsbereich — nur in der Antwort, gespeichert wird nichts, nur mit
 * CENTRIC_BR_GELTUNG_SERVER (der Aufrufer prüft den Schalter).
 * - Eindeutige Einheit E (brGeltung): Personen, die je der Einheit E angehörten (Zugehörigkeit, sonst `bereich`), dazu die
 *   Mitglieder des Betriebsrats (nur ihr Personeneintrag); Einträge einer Person nur für Tage in E (tagesgenau, WP-43).
 * - Nicht eindeutig: keine Einzelpersonendaten (minimal). Betriebsweit („ALLE“): der Aufrufer filtert nicht.
 * - Positivliste BR_GELTUNG_REGELN: jedes Feld mit ausdrücklicher Regel; ohne Regel geht ein Feld nicht hinaus.
 * Rein.
 * @param {any} sicht Betrieb in der Sicht des Betriebsrats @param {any} roh gespeicherter Betrieb @param {string | null} einheit
 */
export function brGeltungFiltern(sicht, roh, einheit) {
  if (!istObj(sicht)) return sicht;
  const g = geltungPruefer(roh, einheit === BR_BETRIEBSWEIT ? null : einheit);
  /** @type {Record<string, any>} */
  const aus = {};
  for (const [feld, wert] of Object.entries(sicht)) {
    /* Mitglieder des Betriebsrats bleiben in `personen` (nur ihr Personeneintrag, nicht ihre Tage außerhalb): Die Oberfläche
       führt die Sitzung ohne Person als erste aktive Person der Rolle (src/app/zugangssitzung.js). */
    if (feld === "personen") {
      aus[feld] = liste(wert).filter((p) => istObj(p) && (g.drin(p.id) || (g.personen.get(String(p.id)) || {}).rolle === "betriebsrat"));
      continue;
    }
    const regel = Object.prototype.hasOwnProperty.call(BR_GELTUNG_REGELN, feld) ? BR_GELTUNG_REGELN[feld] : null;
    if (regel) aus[feld] = regel(wert, g);
    else if (Array.isArray(wert)) aus[feld] = [];          // ohne Regel: geht nicht hinaus (fail-closed)
    else if (istObj(wert)) aus[feld] = {};
  }
  return aus;
}

/**
 * „Fest eingeplant“ für die eigene Person: { "<ich>|<JJJJ-MM-TT>": true } für jede aktive Anheftung einer eigenen Einteilung, die in
 * der Sicht der Person steht (eine verborgene Entwurfseinteilung verrät der Hinweis nicht). Unlesbare Karte: kein Hinweis (nie eine
 * Aussage, die nicht sicher ist). Rein.
 * @param {any} roh gespeicherter Betrieb @param {any} sichtBetrieb Betrieb in der Sicht der Person @param {any} ich
 */
/**
 * Eigene Tageszuordnungen in m.einsatzortAm (Geo P2, ISSUE:12) — nur eigene Schlüssel, ohne Wann/Wer.
 * @param {any} w @param {any} ctx
 */
function einsatzortAmEigen(w, ctx) {
  if (!istObj(w) || ohnePersonWert(ctx.ich)) return {};
  const aus = {};
  const praefix = String(ctx.ich) + "|";
  const regel = entwurfstagPruefer(ctx.betrieb, ctx.laufenderTag || ctx.heute);
  for (const [k, v] of Object.entries(w)) {
    if (!k.startsWith(praefix)) continue;
    const schluessel = einsatzortAmSchluessel(k);
    if (!schluessel || !gleich(schluessel.pid, ctx.ich) || !istObj(v)) continue;
    if (regel.istEntwurf(schluessel.tag)) continue;
    const eintrag = {};
    for (const feld of ["ortModus", "einsatzortId", "dienstId"]) {
      if (typeof v[feld] === "string") eintrag[feld] = v[feld];
    }
    Object.defineProperty(aus, k, { value: eintrag, enumerable: true, writable: true, configurable: true });
  }
  return aus;
}

/* WEG liefert bei Listen ein leeres Array. Der Client würde es für den vollständigen
   Ortskatalog halten und den eigenen neutralen Namen nie lesen. */
function eigeneOrteAnzeigen(roh, sicht, ich) {
  delete sicht.einsatzorte;
  if (ohnePersonWert(ich)) return;
  const person = liste(roh.personen).find((p) => p && gleich(p.id, ich));
  if (!person || person.anonym) return;
  const eigene = eigeneEinsatzorteSicht(roh, sicht, person);
  if (Object.keys(eigene).length) sicht.eigeneEinsatzorte = eigene;
}

/**
 * Neutrale Projektion eigener Tageszuordnungen und der aktuell wirksamen Dienstorte (Geo P2, ISSUE:12):
 * nur `{ id, name, art }` (und `aktiv: false`, falls inaktiv) — nie Koordinaten, Umkreis, Quelle oder Prüfdatum,
 * und nie unzugeordnete Einsatzorte des Betriebs (WP-20-Handler-Test: Beschäftigte bekommen keine fremden Einsatzorte).
 * @param {any} roh @param {any} sichtBetrieb @param {any} [person]
 */
export function eigeneEinsatzorteSicht(roh, sichtBetrieb, person = null) {
  const aus = {};
  const orte = liste(roh && roh.einsatzorte).filter(istObj);
  if (!orte.length) return aus;
  const ids = new Set();
  const ea = sichtBetrieb && istObj(sichtBetrieb.einsatzortAm) ? sichtBetrieb.einsatzortAm : {};
  for (const e of Object.values(ea)) {
    if (istObj(e) && e.ortModus === "einsatzort" && typeof e.einsatzortId === "string" && e.einsatzortId) ids.add(e.einsatzortId);
  }
  // Nur der eigene Dienst von heute, andernfalls der nächste veröffentlichte
  // Dienst der Heute-Karte. Das zuordenbare Nachtende zählt zusätzlich.
  if (person) {
    const jetzt = new Date();
    const heute = laufenderTag(jetzt);
    const regel = entwurfstagPruefer(roh, heute);
    const dienste = liste(roh.dienstarten);
    const eigenerDienst = (tag) => {
      if (regel.istEntwurf(tag)) return false;
      const id = geplanterDienst(roh, person, tag);
      const da = id && dienste.find((d) => d && d.id === id);
      if (!da) return false;
      if (da.ortModus === "einsatzort" && typeof da.einsatzortId === "string" && da.einsatzortId
        && !einsatzortAm(roh, person, tag, String(id))) ids.add(da.einsatzortId);
      return true;
    };
    if (dienste.some((d) => d?.ortModus === "einsatzort")) {
      try {
        const ende = stempelZiel(roh, person, "ende", jetzt);
        if (ende.datum === tagPlus(heute, -1)) eigenerDienst(ende.datum);
        for (let i = 0; i <= 14; i += 1) {
          if (eigenerDienst(tagPlus(heute, i))) break;
        }
      } catch { /* Bei unlesbarer Planung keine weiteren Ortsnamen ergänzen. */ }
    }
  }
  for (const o of orte) {
    if (typeof o.id !== "string" || !ids.has(o.id)) continue;
    const eintrag = { id: o.id, name: typeof o.name === "string" ? o.name : o.id, art: typeof o.art === "string" ? o.art : "sonstiger",
      ...(o.aktiv === false ? { aktiv: false } : {}) };
    Object.defineProperty(aus, o.id, { value: eintrag, enumerable: true, writable: true, configurable: true });
  }
  return aus;
}

export function festEingeplantEigene(roh, sichtBetrieb, ich) {
  const aus = {};
  if (ich === null || ich === undefined || ich === "") return aus;
  const l = anheftungenLesen(roh);
  if (!l.ok) return aus;
  const abw = sichtBetrieb && sichtBetrieb.abweichungen && typeof sichtBetrieb.abweichungen === "object" ? sichtBetrieb.abweichungen : {};
  /* Eigene Eigenschaften (Review #605 C-2: kein Schlüssel wie „__proto__“ geht still verloren). */
  for (const k of l.aktiv) if (eigenerSchluessel(k, ich) && Object.prototype.hasOwnProperty.call(abw, k)) Object.defineProperty(aus, k, { value: true, enumerable: true, writable: true, configurable: true });
  return aus;
}

/* ------------------------------------------------------------------------
   DIE SAMMLUNGEN IN DER SICHT DER SCHICHTVERANTWORTUNG (Commit 1e.2)

   Je Eintrag entscheidet die Person, zu der er gehört (umfangVon): eigen,
   eigener Bereich, Springer-Pool, fremd. Bereinigt wird über Positivlisten
   (nimm), damit ein neues Feld nicht von selbst hinausgeht. Was nicht im
   Katalog SCHICHT steht, geht nicht hinaus.

   Dienstbuch und Übergaben (C2) und die Tagesnotizen (in `notizen` unter
   „tag|…", C3): nur die eigene Einheit (siehe nurEigeneEinheit,
   schichtNotizen). Die
   Ausschreibungen tragen seit Commit C1 die verantwortende Einheit
   (siehe schichtAusschreibungen).
   ------------------------------------------------------------------------ */
const umfangDer = (ctx, pid) => (gleich(pid, ctx.ich) ? "eigen" : (ctx.umfang.get(String(pid)) || "fremd"));
const imScope = (ctx, pid, erlaubt) => erlaubt.includes(umfangDer(ctx, pid));
const schluesselPerson = (k) => {
  const s = String(k);
  const i = s.indexOf("|");
  return i < 0 ? s : s.slice(0, i);
};
const schluesselTag = (k) => {
  const s = String(k);
  const i = s.indexOf("|");
  if (i < 0) return undefined;
  const j = s.indexOf("|", i + 1);
  return j < 0 ? s.slice(i + 1) : s.slice(i + 1, j);
};

/* TAGESGENAU (WP-43). Das Sichtfenster entscheidet, welche Personen die
   Schichtverantwortung überhaupt im Bereich führt (Personenliste, Telefon,
   Konten). Für Einträge, die an einem Tag oder Zeitraum hängen — Ist-Zeiten,
   Fahrzeiten, Wünsche, Einsprünge, Anträge, Abwesenheiten, Notrufe,
   Planänderungen, Selbstplanung, Urlaubsrunde —, reicht das nicht: Nach einer
   Versetzung von e1 nach e2 sah die Schichtverantwortung von e1 bis zu 60 Tage
   lang auch die Zeiten, die die Person schon in e2 gearbeitet hatte.

   Jetzt zählt für solche Einträge zusätzlich die Zugehörigkeit an genau
   diesem Tag (bei Zeiträumen: an mindestens einem Tag darin). Der Umfang
   eines Eintrags ist der kleinere aus Personenumfang und Tagesumfang
   (fremd < pool < bereich) — tagesgenau schränkt nur ein, es öffnet nie
   etwas, das das Sichtfenster verschließt (etwa Zeiten aus e1 von vor zwei
   Jahren). Ohne gültigen Tag ist der Eintrag fremd (fail-closed). Zum Pool
   gehört an einem Tag, wer dann einer Pool-Einheit zugeordnet ist oder
   Springer ist. Die Rückfüllung (rechte.mjs, schichtRueckfuellen) rechnet mit
   derselben Sicht — was hier verborgen bleibt, kommt beim Speichern aus dem
   gespeicherten Stand. */
const TAG_FORM = /^\d{4}-\d{2}-\d{2}$/;
const RANG = { fremd: 0, pool: 1, bereich: 2 };
const gueltigerTag = (t) => typeof t === "string" && TAG_FORM.test(t);
/** Umfang der Person pid für einen Eintrag vom Tag von bis zum Tag bis — eigen, bereich, pool oder fremd. */
export function umfangImZeitraum(ctx, pid, von, bis = von) {
  const basis = umfangDer(ctx, pid);
  if (basis === "eigen" || basis === "fremd") return basis;
  const p = ctx.personen && ctx.personen.get(String(pid));
  if (!p || !gueltigerTag(von) || !gueltigerTag(bis) || bis < von) return "fremd";
  const amTag = imFenster(p, new Set([ctx.eigene]), von, bis) ? "bereich"
    : (imFenster(p, ctx.pool, von, bis) || p.springer === true) ? "pool" : "fremd";
  return RANG[amTag] < RANG[basis] ? amTag : basis;
}
const imScopeAm = (ctx, pid, von, bis, erlaubt) => erlaubt.includes(umfangImZeitraum(ctx, pid, von, bis));
const objektFilter = (w, fn) => Object.fromEntries(Object.entries(w && typeof w === "object" ? w : {})
  .map(([k, v]) => [k, fn(k, v)]).filter(([, v]) => v !== undefined));

/* Abwesenheiten: eigene ganz; im Bereich Zeitraum und Kategorie, keine
   Anmerkung; sonst wie für Beschäftigte („abwesend"). */
/* Welche Abwesenheitsarten die Schichtverantwortung im eigenen Bereich im
   Klartext sieht (RECHTEMATRIX ⁴): genau die Arten, die es vor Kette A
   (Regelregister, #6) gab. Die neuen Arten aus src/abwesenheitsarten.js —
   Mutterschutz/Beschäftigungsverbot, Elternzeit, Pflegezeit,
   Familienpflegezeit, Arbeitsverhinderung, Berufsschule u. a. — verraten
   Gesundheit, Schwangerschaft, Familie oder Alter; sie gehen nur als
   „abwesend" hinaus (Review WP-11, F1). Neue Arten sind damit verborgen,
   bis jemand sie hier ausdrücklich freigibt. */
export const ABWESENHEITSARTEN_SV = Object.freeze(["urlaub", "krank", "schulung", "frei", "sonst", "ausgleich"]);
const artFuerSV = (art) => (ABWESENHEITSARTEN_SV.includes(art) ? art : "abwesend");
/* Hinweistexte aus der Oberfläche nennen eine Abwesenheit mit ihrer Art
   („abwesend (Pflegezeit)"); für die Schichtverantwortung ohne Art. */
export const hinweisOhneArt = (h) => (typeof h === "string" ? h.replace(/abwesend \([^)]*\)/g, "abwesend") : h);
const schichtAbwesenheiten = (w, ctx) => liste(w).map((a) => {
  if (!a) return a;
  const u = umfangImZeitraum(ctx, a.personId, a.von, a.bis);
  if (u === "eigen") return a;
  if (u === "bereich") { const r = nimm(a, ["id", "personId", "art", "von", "bis"]); r.art = artFuerSV(a.art); return r; }
  return abwesenheiten([a], { ...ctx, ich: undefined })[0];
});
const schichtKrankmeldungen = (w, ctx) => liste(w).filter(Boolean).map((f) => {
  const u = umfangImZeitraum(ctx, f.personId, f.von, f.bis);
  if (u === "eigen") return mitMelder(nimm(f, KRANK_FALL_EIGEN), f, ctx);
  if (u === "bereich") return mitMelder(nimm(f, KRANK_FALL_BEREICH), f, ctx);
  return null;
}).filter(Boolean);
/* Anträge: eigene und aus dem Bereich ganz (sie entscheidet sie), sonst
   wie für Beschäftigte (nur offene Tauschgesuche, Meldungen verborgen).
   „Aus dem Bereich" heißt: am ersten Tag des Antrags — an demselben Tag
   hängt auch das Entscheiden (einheitZusammen in rechte.mjs). */
const schichtAnfragen = (w, ctx) => {
  const eigeneOderBereich = (a) => imScopeAm(ctx, a.personId, a.von, a.von, ["eigen", "bereich"]);
  const rest = new Map(anfragen(liste(w).filter((a) => a && !eigeneOderBereich(a)), ctx).map((a) => [a.id, a]));
  return liste(w).filter((a) => a && (eigeneOderBereich(a) || rest.has(a.id)))
    .map((a) => (eigeneOderBereich(a) ? a : rest.get(a.id)));
};
/* Zeiterfassung: eigene ganz; im Bereich — an genau diesem Tag — die Zeiten
   ohne freien Grund. */
const schichtErfassung = (w, ctx) => objektFilter(w, (k, v) => {
  const u = umfangImZeitraum(ctx, schluesselPerson(k), schluesselTag(k));
  if (u === "eigen") return v;
  /* W56 D-2: der zweite Abschnitt eines geteilten Dienstes sind Zeiten wie Beginn und Ende (kein Freitext). */
  if (u === "bereich") return nimm(v, ["start", "ende", "bestaetigt", "pause", "ungeplant", "zweiterAbschnitt", "pruefstand"]);
  return undefined;
});
/* Eingefrorenes Ist (WP-16, Review H1): wie die Erfassung — eigene Tage ganz, im Bereich an genau diesem Tag;
   die Abwesenheitsart im Bereich nur wie bei den Abwesenheiten (artFuerSV: sensible Arten als „abwesend"). */
const schichtIstEingefroren = (w, ctx) => objektFilter(w, (k, v) => {
  /* Verzeichnis des Betriebs (ohne Personenbezug, WP-16 Nachtrag H-neu-1): die Tage verweisen darauf. */
  if (istBetriebsSchluessel(k)) return verzeichnisEingeschraenkt(v);       // ohne Lohnarten (Nachtrag dritter Review M-2)
  /* Monatseintrag einer Person (Soll, Zuschläge, Zugehörigkeit): nur eigen oder an jedem Tag des Monats im Bereich
     — sonst enthielte er Stunden aus Tagen außerhalb des Bereichs. Für andere nur der Positivkatalog
     (MONAT_FELDER_BEREICH): kein Konto, Übertrag, keine Ist-Summen über das Jahr, keine Personalnummer. */
  if (istMonatsSchluessel(k)) {
    const pid = schluesselPerson(k), mon = schluesselTag(k);
    if (umfangDer(ctx, pid) === "eigen") return v;
    const [j, mo] = mon.split("-").map(Number);
    const n = new Date(Date.UTC(j, mo, 0)).getUTCDate();
    for (let i = 1; i <= n; i++) {
      const u = umfangImZeitraum(ctx, pid, `${mon}-${String(i).padStart(2, "0")}`);
      if (u !== "eigen" && u !== "bereich") return undefined;
    }
    return nimm(v, MONAT_FELDER_BEREICH);
  }
  const u = umfangImZeitraum(ctx, schluesselPerson(k), schluesselTag(k));
  if (u === "eigen") return v;
  if (u === "bereich") return v && Array.isArray(v.a) ? { ...v, a: v.a.map(artFuerSV) } : v;
  return undefined;
});
const schichtSchluessel = (erlaubt) => (w, ctx) => objektFilter(w, (k, v) =>
  (imScopeAm(ctx, schluesselPerson(k), schluesselTag(k), schluesselTag(k), erlaubt) ? v : undefined));
const schichtEintraege = (erlaubt, felder) => (w, ctx) => liste(w)
  .filter((e) => e && imScopeAm(ctx, e.personId, e.datum, e.datum, erlaubt))
  .map((e) => (gleich(e.personId, ctx.ich) ? e : nimm(e, felder)));
/* Änderungen: zu Personen im Bereich oder Pool, und die ohne Person
   (Anfragen der Planung je Tag und Dienst). Nur die bekannten Felder. */
const AENDERUNG = ["id", "personId", "datum", "von", "nach", "zeit", "regelstand", "vorlauf"];
const schichtAenderungen = (w, ctx) => liste(w)
  .filter((e) => e && (e.personId === null || e.personId === undefined
    || imScopeAm(ctx, e.personId, e.datum, e.datum, ["eigen", "bereich", "pool"])))
  .map(aenderungFelder);
/** Die Felder eines Eintrags; die Herkunft nur beim freiwilligen Tausch, damit die Kennzahlen überall gleich rechnen. */
function aenderungFelder(e) { return e.quelle === HERKUNFT_TAUSCH ? { ...nimm(e, AENDERUNG), quelle: HERKUNFT_TAUSCH } : nimm(e, AENDERUNG); }
/* Notrufe: eigene, an sie gerichtete, aus dem eigenen Bereich (am Tag des Notrufs). */
const schichtNotrufe = (w, ctx) => liste(w).filter((n) => n && (imScopeAm(ctx, n.personId, n.datum, n.datum, ["eigen", "bereich"])
  || liste(n.empfaenger).some((x) => gleich(x, ctx.ich))));
/* Selbstplanung: Einträge aus dem Bereich mit Person, sonst wie für Beschäftigte. */
const schichtSelbstplanung = (w, ctx) => {
  const sichtbar = (e) => imScopeAm(ctx, e.personId, e.datum, e.datum, ["eigen", "bereich"]);
  return liste(w).map((r) => rundeSicht(r, sichtbar, sichtbar)).map((r) => (r && Array.isArray(r.eintraege) ? { ...r,
    eintraege: r.eintraege.map((e) => (e && !gleich(e.personId, ctx.ich) && Array.isArray(e.hinweise)
      ? { ...e, hinweise: e.hinweise.map(hinweisOhneArt) } : e)) } : r));
};
/* Urlaubsrunde: Kopf, Wünsche aus dem Bereich und die eigenen
   (Überschneidungen im Bereich), ohne andere Bereiche. */
const schichtUrlaubsrunde = (w, ctx) => {
  if (!w || typeof w !== "object") return w;
  const rein = { ...w, wuensche: liste(w.wuensche).filter((x) => x && imScopeAm(ctx, x.personId, x.von, x.bis, ["eigen", "bereich"])) };
  if (Array.isArray(w.vorjahrZurueck))
    rein.vorjahrZurueck = w.vorjahrZurueck.filter((x) => imScope(ctx, x && x.personId !== undefined ? x.personId : x, ["eigen", "bereich"]));
  return rein;
};
const schichtKompetenzen = (w, ctx) => liste(w).map((k) => (k && Array.isArray(k.zugedacht)
  ? { ...k, zugedacht: k.zugedacht.filter((x) => imScope(ctx, x, ["eigen", "bereich", "pool"])) } : k));
const schichtEinarbeitung = (w, ctx) => liste(w).filter((e) => e
  && (imScope(ctx, e.personId, ["eigen", "bereich"]) || gleich(e.mentorId, ctx.ich)));
const schichtBetriebsmittel = (w, ctx) => {
  if (!ctx || ohnePersonWert(ctx.ich)) return [];
  return liste(w).filter((b) => istObj(b) && (b.personId === null
    || b.personId === undefined || b.personId === "" || imScope(ctx, b.personId, ["eigen", "bereich"]))).map(betriebsmittelSicht);
};
/* Sondereinsätze: sichtbar, wenn sie selbst oder eine Person ihres Bereichs
   zugeteilt ist — tagesgenau am Tag des Einsatzes (WP-43); ohne gültigen Tag
   nur der eigene. */
const schichtSondereinsaetze = (w, ctx) => liste(w).filter((s) => s && liste(s.zugeteilt)
  .some((x) => imScopeAm(ctx, x && x.personId !== undefined ? x.personId : x, s.datum, s.datum, ["eigen", "bereich"])));
/* Ausschreibungen (Commit C1): fachlich betriebsweit, der Kopf ist für alle
   sichtbar wie bei Beschäftigten. `einheitId` ist allein die verantwortende
   Einheit. Nur bei einer Ausschreibung der eigenen Einheit gehen alle
   Bewerbungen hinaus — auch die von Pool- oder fremden Personen, damit die
   Schichtverantwortung den Bewerbungsstand sieht. Vergeben darf sie jedoch
   nur an Personen des eigenen Bereichs (oder sich selbst); Pool- und fremde
   Personen vergibt die Planung (rechte.mjs). Sonst (fremde Einheit, null,
   Altbestand ohne einheitId) nur die eigene Bewerbung; nicht etwa die von
   Personen des eigenen Bereichs. Der Pool ist kein eigener Bereich. */
export const ausschreibungDerEinheit = (a, eigene) => !!a && eigene !== null && eigene !== undefined
  && a.einheitId !== undefined && a.einheitId !== null && String(a.einheitId) === String(eigene);
const schichtAusschreibungen = (w, ctx) => liste(w).map((a) => {
  if (!a || typeof a !== "object") return a;
  return ausschreibungDerEinheit(a, ctx.eigene) ? a
    : { ...a, bewerbungen: liste(a.bewerbungen).filter((b) => eigen(b, ctx.ich)) };
});
/* Dienstbuch und Übergaben (Commit C2): nur Einträge mit einheitId der
   eigenen Einheit. Fremde Einheit, Pool-Einheit, null (betriebsweit, Sache
   der Planung) und Altbestand ohne einheitId gehen nicht hinaus — es wird
   nichts abgeleitet (fail-closed). Ist die eigene Einheit selbst eine
   Pool-Einheit, gilt nichts als eigen. */
export const eigeneEinheitNutzbar = (eigene, pool) => eigene !== null && eigene !== undefined && !pool.has(String(eigene));
export const eintragDerEinheit = (e, eigene) => !!e && typeof e === "object" && e.einheitId !== undefined
  && e.einheitId !== null && String(e.einheitId) === String(eigene);
const nurEigeneEinheit = (w, ctx) => (eigeneEinheitNutzbar(ctx.eigene, ctx.pool)
  ? liste(w).filter((e) => eintragDerEinheit(e, ctx.eigene)) : []);
/* notizen: „tag|…" sind die Tagesnotizen — seit Commit C3 nur die Einträge
   der eigenen Einheit (wie Dienstbuch und Übergaben; fremde, Pool, null und
   Altbestand ohne einheitId nicht). Ein Tag ohne sichtbaren Eintrag fällt
   ganz weg. „person|…" sind Notizen zu einzelnen Personen — weg. */
const schichtNotizen = (w, ctx) => objektFilter(w, (k, v) => {
  if (!String(k).startsWith("tag|")) return undefined;
  const sichtbar = nurEigeneEinheit(v, ctx);
  return sichtbar.length ? sichtbar : undefined;
});

/* Schlüsselformat „einheitId|…“ (belegung, therapie): nur die eigene, nutzbare Einheit (nie Pool, nie fremd, nie ohne Einheit). */
const schichtEigeneEinheitSchluessel = (w, ctx) => (
  istObj(w) && eigeneEinheitNutzbar(ctx.eigene, ctx.pool)
    ? objektFilter(w, (k, v) => (String(k).split("|")[0] === String(ctx.eigene) ? v : undefined))
    : {}
);

/** Je Betriebsfeld die Regel für die Schichtverantwortung. Ausgangspunkt
    ist die Spalte der Beschäftigten, wo sie Vollständiges oder nichts
    vorsieht; personenbezogene Sammlungen haben eigene Regeln. */
export const SCHICHT = Object.fromEntries(Object.entries(BETRIEB).map(([feld, [ma]]) => [feld, ma]));
Object.assign(SCHICHT, {
  personen: "personen",
  belegung: R(schichtEigeneEinheitSchluessel),
  therapie: R(schichtEigeneEinheitSchluessel),
  einheiten: R((w, c) => einheitenBedarfNurEigene(w, c.eigene)),
  /* Fall B (Koordinatorentscheidung): Marker für den eigenen Bereich und für Springer/Pool am Tag. */
  einsatzbereiche: R((w, c) => einsatzbereicheSchichtSicht(w, { eigene: c.eigene, ich: c.ich,
    zeigeAnders: (pid, tag) => ["bereich", "pool"].includes(umfangImZeitraum(c, pid, tag)) })),
  abwesenheiten: R(schichtAbwesenheiten),
  /* RB-2: eigene Fälle wie Beschäftigte; Fälle von Personen ihres Bereichs (an den Tagen der Meldung) nur
     Zeitraum und Status — keine Anmerkung, kein Verlauf; alle anderen nicht. Das ist genau, was sie zum
     Entgegennehmen und vorläufigen Bestätigen braucht. */
  krankmeldungen: R(schichtKrankmeldungen),
  anfragen: R(schichtAnfragen),
  erfassung: R(schichtErfassung),
  istEingefroren: R(schichtIstEingefroren),
  einstempeln: NUR_EIGENE,
  wuensche: R(schichtEintraege(["eigen", "bereich"], ["id", "personId", "datum", "art"])),
  einspruenge: R(schichtEintraege(["eigen", "bereich", "pool"], ["id", "personId", "datum", "dienstId", "zeit"])),
  fahrzeiten: R(schichtSchluessel(["eigen", "bereich", "pool"])),
  checks: NUR_EIGENE,
  ansichten: NUR_EIGENE,
  nachrichten: NUR_EIGENE,
  notrufe: R(schichtNotrufe),
  aenderungen: R(schichtAenderungen),
  /* Bestätigungsprotokoll (WP-10 d.1): Einträge zu Personen, die am Tag des
     Eintrags zum eigenen Bereich gehören (oder sie selbst sind) — dieselben,
     für die sie Abweichungen bestätigen darf (einheitZusammen). Fremde,
     Pool und Einträge ohne gültigen Tag nicht. Nur die bekannten Felder. */
  bestaetigungen: R((w, ctx) => liste(w)
    .filter((e) => e && typeof e === "object" && imScopeAm(ctx, e.personId, e.datum, e.datum, ["eigen", "bereich"]))
    .map((e) => nimm(e, BESTAETIGUNG_FELDER))),
  selbstplanung: R(schichtSelbstplanung),
  ausschreibungen: R(schichtAusschreibungen),
  urlaubsrunde: R(schichtUrlaubsrunde),
  kompetenzen: R(schichtKompetenzen),
  einarbeitung: R(schichtEinarbeitung),
  betriebsmittel: R(schichtBetriebsmittel),
  postenPlan: R(schichtSchluessel(["eigen", "bereich"])),
  /* Objekte: nur die mit Einteilung der eigenen Person oder einer Person des eigenen Bereichs am Tag der Einteilung. */
  objekte: R((w, ctx) => {
    const plan = ctx.betrieb && typeof ctx.betrieb.postenPlan === "object" && ctx.betrieb.postenPlan ? ctx.betrieb.postenPlan : {};
    const ids = new Set(Object.entries(plan)
      .filter(([k]) => imScopeAm(ctx, schluesselPerson(k), schluesselTag(k), schluesselTag(k), ["eigen", "bereich"])).flatMap(([, v]) => postenIdsVon(v)));
    return objekteMitPosten(w, ids);
  }),
  bereichsPlan: R(schichtSchluessel(["eigen", "bereich"])),
  /* Funktionsdienst (WP-19): wie bereichsPlan. */
  funktionsPlan: R(schichtSchluessel(["eigen", "bereich"])),
  tourenPlan: R(schichtSchluessel(["eigen", "bereich"])),
  wellenPlan: R(schichtSchluessel(["eigen", "bereich"])),
  revierPlan: R(schichtSchluessel(["eigen", "bereich"])),
  wechselPlan: R(schichtSchluessel(["eigen", "bereich"])),
  /* Wachbuch (WP-19, W4 a+b): nur Einträge der eigenen Einheit (nie Pool, nie ohne Einheit). */
  wachbuch: R((w, ctx) => objektFilter(w, (k, v) => (istObj(v) && eigeneEinheitNutzbar(ctx.eigene, ctx.pool) && eintragDerEinheit(v, ctx.eigene) ? v : undefined))),
  /* Rotation (WP-19, RO-3): eigene Einträge unverändert; fremde Personen nur wirksame Einträge der eigenen Einheit am Tag. */
  rotationen: R(rotationSchicht),
  sondereinsaetze: R(schichtSondereinsaetze),
  dienstbuch: R(nurEigeneEinheit), uebergaben: R(nurEigeneEinheit),
  /* Totes Feld (keine Ansicht liest oder schreibt es) — nicht ausliefern (C3). */
  tagesnotizen: WEG,
  notizen: R(schichtNotizen),
});

/* Der Kontext je Betrieb für die Regeln der Schichtverantwortung (Umfang je Person, Personen nach Kennung). */
const schichtRegelKontext = (m, ctx) => ({ ...ctx, betrieb: m,
  umfang: new Map(liste(m.personen).filter(Boolean).map((p) => [String(p.id), umfangVon(p, ctx)])),
  personen: new Map(liste(m.personen).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p])) });

/** Der Betrieb in der Sicht der Schichtverantwortung. ctx aus schichtKontext. */
export function betriebSichtSchicht(m, ctx) {
  if (!m || typeof m !== "object") return m;
  m = betriebMitEinsatz(m);                                  // Rotation: Einsatz und bestätigter Wechsel am Tag (WP-19.9)
  const c = schichtRegelKontext(m, ctx);
  const aus = {};
  for (const [feld, wert] of Object.entries(m)) {
    const regel = SCHICHT[feld];
    if (!regel) continue;                                  // unbekannt: geht nicht hinaus
    let neu;
    if (regel === "personen") neu = liste(wert).map((p) => schichtPersonSicht(p, c));
    else if (regel === VOLL) neu = wert;
    else if (regel === WEG) neu = leerFuer(feld, wert);
    else if (regel === NUR_EIGENE) {
      if (Array.isArray(wert)) neu = wert.filter((e) => eigen(e, c.ich));
      else if (wert && typeof wert === "object")
        neu = eigeneEintraege(wert, c.ich);
      else neu = leerFuer(feld, wert);
    } else neu = /** @type {any} */ (regel).fn(wert, c);
    if (neu !== undefined) aus[feld] = neu;
  }
  /* Ist-Zeiten bekommt die Schichtverantwortung nur für sich und den eigenen
     Bereich (schichtErfassung). Für alle anderen fehlt die Erfassung aus
     Datenschutzgründen — die Oberfläche darf dort nicht die Planzeit als
     Ist-Zeit rechnen (E1, src/istdaten.js). Nur in der Antwort.
     Tagesgenau (WP-43): Gehörte eine Person des Bereichs zeitweise einer
     anderen Einheit an, sieht die Schichtverantwortung ihre Erfassung nur an
     den Tagen im eigenen Bereich. Für diese Personen steht in `zeitraeume`,
     an welchen Tagen die Ist-Daten zugänglich sind ({von, bis}, genau die
     Abschnitte, die schichtErfassung durchlässt); an allen anderen Tagen
     und für Auswertungen über Zeiträume sind sie „nicht verfügbar". */
  const personen = liste(m.personen).filter(Boolean).map((p) => String(p.id))
    .filter((id) => ["eigen", "bereich"].includes(umfangDer(c, id)));
  const zeitraeume = {};
  for (const id of personen) {
    if (umfangDer(c, id) !== "bereich") continue;
    const z = zugehoerigkeitsAbschnitte(c.personen.get(id));
    if (!z || z.every((x) => x.einheitId === String(c.eigene))) continue;
    zeitraeume[id] = z.filter((x) => x.einheitId === String(c.eigene) && x.von <= x.bis).map((x) => ({ von: x.von, bis: x.bis }));
  }
  aus.sichtIstDaten = { umfang: "personen", personen, ...(Object.keys(zeitraeume).length ? { zeitraeume } : {}) };
  if (c.rolle === "subplaner") eigeneOrteAnzeigen(m, aus, c.ich);
  return aus;
}

/** Ganz oben im Bestand: nur Zähler, Sitzungsmarke und der eigene Betrieb. */
export const OBEN_FELDER = OBEN;

/* ------------------------------------------------------------------------
   DIE SICHT DES BETREIBERS (Commit D1)

   Bis Commit D1 bekam der Betreiber den ganzen Raum ungefiltert: Gesundheits-
   und Schutzmerkmale, Krankmeldungen mit Notiz, Bank-, Steuer- und
   Lohndaten, Notfallkontakte, Namen und Kontaktdaten, Notizen der Leitung,
   Kalender- und Push-Geheimnisse, Pläne, Zeiten, Anträge, Nachrichten,
   Notrufe, Dienstbuch und Übergaben aller Betriebe — und jedes neue Feld.
   Seine Konsole zeigt davon nichts; sie rechnet Preise, Zuschläge und
   Rechnungen aus wenigen Angaben. Wer Software verkauft, führt den Betrieb
   nicht (§ 3 AV-Vertrag).

   Jetzt eine Positivliste, Objekt für Objekt neu gebaut — was nicht darin
   steht, geht nicht hinaus, auch kein neues Feld:
   - oben die eigenen Felder des Betreibers (BETREIBER_OBEN);
   - je Betrieb das Kaufmännische, Einheiten, Standorte, die Zahl der
     Dienstarten, der Zeitpunkt der letzten Änderung und die
     Adressänderungen (nur Person, Zeit, alte und neue Adresse) — Letztere
     als funktionale Ausnahme: Die Konsole erkennt daran Kontoübernahmen;
     eine allgemeine Personalberechtigung folgt daraus nicht;
   - je Person nur das Gerüst für die Abrechnung: Rolle (auch im Verlauf),
     Status, Ein- und Austritt, Zugehörigkeit — ohne Namen, Kontakt-,
     Gesundheits- oder Lohndaten.
   Schreiben nimmt der Server vom Betreiber ohnehin nur das Kaufmännische
   an (rechte.mjs, zusammenfuehren) — die gekürzte Sicht überschreibt nichts.
   ------------------------------------------------------------------------ */
/* session (D1a): Gespeichert wird sie nie absichtlich — die Oberfläche
   schickt null und setzt ihre eigene Sitzung aus der Antwort des Servers
   (Betreiber: { rolle: "betreiber" }). Ältere Bestände trugen hier aber eine
   Sitzung mit echter Personenkennung, und PUT nimmt das Feld weiterhin an.
   Für den Betreiber deshalb immer null — der Inhalt geht nicht hinaus. */
const BETREIBER_OBEN = ["version", "stand", "betreiber", "tarife", "rechnungen", "protokoll",
  "pakete", "adressaenderungen", "selbststarts"];
/* notiz (D1a) fehlt mit Absicht: Keine Oberfläche liest oder schreibt die
   Betriebsnotiz; ihr Inhalt ist nicht sicher kaufmännisch (vor 1e.2a konnte
   die Leitung sie per API setzen). Schreiben bleibt dem Betreiber möglich
   (KAUFMAENNISCHE_FELDER), ausgeliefert wird sie nicht. */
const BETREIBER_BETRIEB = ["id", "raum", "selbstAngelegt", "name", "branche", "status", "tarif", "seit", "bis",
  "stichtag", "testTage", "rabattGrund", "preisgestaltung", "preisversion", "preisversionZustimmungen", "istNeukunde", "pakete", "paketZustimmungen", "paketGrundlage", "kontakt", "kontaktName", "anschrift",
  "ustId", "einheitLabel", "rollennamen"];
/* Adressänderungen (D1a): genau die Felder, die die Konsole für die
   Erkennung von Kontoübernahmen zeigt — wer (über die Rolle der Person),
   wann, von welcher zu welcher Anmeldeadresse. Nichts sonst. */
const BETREIBER_ADRESSAENDERUNG = ["personId", "zeit", "von", "nach"];
const BETREIBER_PERSON = ["id", "rolle", "rolleSeit", "status", "eintritt", "austritt"];
const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Eine Person in der Sicht des Betreibers: nur das Gerüst für die Abrechnung. */
export function betreiberPersonSicht(p) {
  if (!istObj(p)) return null;
  const aus = nimm(p, BETREIBER_PERSON);
  aus.zugehoerigkeit = liste(p.zugehoerigkeit).filter(istObj).map((z) => nimm(z, ["ab", "einheitId"]));
  if (Array.isArray(p.rolleVerlauf)) aus.rolleVerlauf = p.rolleVerlauf.filter(istObj).map((z) => nimm(z, ["ab", "rolle"]));
  return aus;
}

/** Ein Betrieb in der Sicht des Betreibers. */
export function betriebSichtBetreiber(m) {
  if (!istObj(m)) return null;
  const aus = nimm(m, BETREIBER_BETRIEB);
  /* W85 F2 (dunkel, CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): der Tarifverlauf, nur lesend — Rechnungen der Konsole rechnen den Tarif
     des Monats daraus. Schreiben nur über POST /api/tarifwechsel (der Betreiber-PUT übernimmt das Feld nicht). */
  /* W89: mit Schalter immer eine Liste (auch leer) — daran erkennt die Konsole den eigenen Weg und zeigt das Formular statt der
     Tarifauswahl; ohne Schalter fehlt das Feld (Konsole wie bisher). */
  if (tarifwechselAn()) aus.tarifVerlauf = Array.isArray(m.tarifVerlauf) ? m.tarifVerlauf.filter(istObj).map((e) => ({ ...e })) : [];
  /* Variante C (01.01.2027): Stand des Vier-Augen-Prinzips bei der Lohnabrechnung, nur lesend und ohne Personenbezug (Support-Sicht).
     Der Betrieb verwaltet es selbst (POST /api/lohnfreigabe-vieraugen); der Betreiber führt nichts mehr ein. */
  {
    const jetzt = new Date();
    const gilt = lohnRegelJetzt(m, jetzt);
    const vorgemerkt = lohnRegeln(m).filter((r) => r.wirksamAbMs > jetzt.getTime()).at(-1) || null;
    aus.lohnFreigabeStandard = { aktiv: gilt.aktiv, version: gilt.version, seit: gilt.seit,
      vorgemerkt: vorgemerkt ? { aktiv: vorgemerkt.aktiv, wirksamAb: vorgemerkt.wirksamAb } : null };
  }
  if (Array.isArray(m.adressAenderungen))
    aus.adressAenderungen = m.adressAenderungen.filter(istObj).map((a) => nimm(a, BETREIBER_ADRESSAENDERUNG));
  aus.personen = liste(m.personen).filter(istObj).map(betreiberPersonSicht);
  aus.einheiten = liste(m.einheiten).filter(istObj).map((e) => nimm(e, ["id", "name", "standortId", "pool"]));
  aus.standorte = liste(m.standorte).filter(istObj).map((s) => nimm(s, ["id", "name"]));
  aus.dienstarten = liste(m.dienstarten).filter(istObj).map((x) => nimm(x, ["id"]));
  /* Nur der Zeitpunkt der letzten Änderung — die Einträge selbst nennen
     Personen und Vorgänge. */
  aus.protokoll = liste(m.protokoll).filter(istObj).slice(0, 1).map((x) => nimm(x, ["zeit"]));
  return aus;
}

/** Der Bestand in der Sicht des Betreibers: oben seine Felder, darunter
    alle Betriebe des Raums — jeder gekürzt. */
export function bestandSichtBetreiber(bestand) {
  if (!istObj(bestand)) return bestand;
  const aus = nimm(bestand, BETREIBER_OBEN);
  aus.session = null;
  aus.mandanten = liste(bestand.mandanten).filter(istObj).map(betriebSichtBetreiber);
  return aus;
}


/* ------------------------------------------------------------------------
   PLANUNG UND LEITUNG (Commit 1e.3)

   Bis Oktober 2026 bekamen Planung, Leitung und Kundenrolle den eigenen
   Betrieb roh: Kalendergeheimnisse aller Personen, Bank-, Steuer- und
   Lohnfelder, Notfallkontakte, frühere Anmeldeadressen, die Vertrags- und
   Rechnungsangaben des Betreibers samt seiner internen Notiz — und ganz
   oben dessen Preisliste, die Rechnungen aller Betriebe des Raums, Pakete,
   Adressänderungen und Selbststarts. Keine Ansicht dieser Rollen liest
   davon etwas; die Betreiberkonsole ist die einzige.

   Jetzt ein Positivkatalog wie für die übrigen Rollen: Was nicht darin
   steht, geht nicht hinaus — auch kein neues Feld.

   Seit Commit 4 löst der Server Empfänger, Wege und Versand selbst auf
   (versand.mjs). pushSchluessel und zustellung fremder Personen gehen
   deshalb nicht mehr hinaus; beim Speichern kommen sie aus dem
   gespeicherten Stand (vollRueckfuellen). Die E-Mail-Adresse bleibt als
   Kontaktangabe für Planung und Leitung sichtbar (Datenauskunft, Export).
   ------------------------------------------------------------------------ */

/** Persönliche Anzeige- und Benachrichtigungseinstellungen einer Person: gehören nur ihr selbst
    (rechte.mjs SELBST_FELDER), sind keine Personalstammdaten und werden von keiner Regel, keinem Planer und
    keiner Prüfung gelesen (engine/planer-uebernahme.mjs BASIS_OHNE_PERSONENFELDER). Betreiberentscheidung
    2026-12-01 (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.2, Option B): Planung, Leitung und Kundenrolle
    bekommen sie an fremden Personen nicht mehr — weder lesend noch schreibend (vollRueckfuellen füllt sie aus
    dem gespeicherten Stand), auch nicht im Datenexport der Leitung. Kontrast und „Bewegung reduzieren“ können
    Rückschlüsse auf Bedürfnisse der Barrierefreiheit zulassen. */
export const EIGENE_EINSTELLUNGEN = Object.freeze(["kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour", "einfuehrung",
  "handbuch", "startansicht", "wenigerBewegung", "weckzeit", "benachrichtigung"]);

/** Was Planung und Leitung an fremden Personen nicht bekommen. */
export const VOLL_PERSON_WEG = ["kalenderGeheim", "kalenderVerweis", "kalenderStand", "pushSchluessel", "zustellung",
  "emailVorher", "emailGeaendert", "iban", "steuerId", "sozialversicherung", "lohn", "gehalt",
  /* `notfall` steht als Notfallangabe in PERSONENFELDER (keine Oberfläche
     schreibt es, ein Import oder Altbestand kann es tragen). Bis WP-43 fehlte
     es hier und ging an Planung, Leitung und die Vollausgabe der Leitung — die
     Rechtematrix gibt Notfallkontakte nur der Sicherung heraus. */
  "notfallkontakt", "notfall",
  ...EIGENE_EINSTELLUNGEN];
/** Fremde Personen: alle bekannten Felder ohne die obigen. */
export const VOLL_PERSON = PERSONENFELDER.filter((f) => !VOLL_PERSON_WEG.includes(f));
/** Was Planung und Leitung im Betrieb nicht bekommen: Vertrag, Rechnungsangaben
    und die interne Notiz des Betreibers, die Raumkennung. */
export const VOLL_BETRIEB_WEG = ["tarif", "preisgestaltung", "preisversion", "preisversionZustimmungen", "istNeukunde", "rabattGrund", "seit", "bis", "testTage",
  "selbstAngelegt", "kontakt", "kontaktName", "anschrift", "ustId", "notiz", "raum",
  /* Kein Bestandsfeld (Commit D1c) — auch nicht in Vollausgabe und Sicherung. */
  "session",
  /* W8-A (S7): nur in betriebSichtVoll hinter CENTRIC_LOHN_FREIGABE_PERSON && siehtLeitungsfelder — nie pauschal für Planung/Sicherung. */
  "lohnfreigabeVerlauf"];
/** Der Betrieb: alle Felder des Katalogs ohne die obigen. lohnarten bleibt
    (Lohnexport), adressAenderungen vorerst ebenfalls (die Oberfläche schreibt
    sie beim Ändern der eigenen Anmeldeadresse fort). */
export const VOLL_BETRIEB = Object.keys(BETRIEB).filter((f) => !VOLL_BETRIEB_WEG.includes(f));

/** Urlaubsangaben, die ausschließlich die Leitung liest und schreibt (Entscheidung 2026-12-12, 19:00, Abschnitt 4). Bewusst
    nicht in PERSONENFELDER: weder Planung noch Schichtverantwortung, Beschäftigte (auch die eigene Person; sie steht in ihrer
    Auskunft nach Art. 15), Betriebsrat, Planer oder Export der Leitung bekommen sie. */
export const NUR_LEITUNG_FELDER = Object.freeze([SBV_FELD, VORURLAUB_FELD]);
export const siehtLeitungsfelder = (rolle) => rolle === "leitung" || rolle === "kunde";

/** Vorgerechnete erlaubte Feldsätze für vollPersonSicht (vermeidet Allokationen je Person auf 5.000-MA-Beständen). */
const PERSONENFELDER_LEITUNG = Object.freeze([...PERSONENFELDER, ...NUR_LEITUNG_FELDER]);
const VOLL_PERSON_LEITUNG = Object.freeze([...VOLL_PERSON, ...NUR_LEITUNG_FELDER]);
const feldIndex = (liste) => new Map(liste.map((k, i) => [k, i]));
const PERSONENFELDER_IDX = feldIndex(PERSONENFELDER);
const VOLL_PERSON_IDX = feldIndex(VOLL_PERSON);
const PERSONENFELDER_LEITUNG_IDX = feldIndex(PERSONENFELDER_LEITUNG);
const VOLL_PERSON_LEITUNG_IDX = feldIndex(VOLL_PERSON_LEITUNG);

/** true genau dann, wenn alle eigenen Schlüssel erlaubt und exakt in `nimm(p, felder)`-Reihenfolge stehen (byte-gleich). */
function alleSchluesselErlaubtUndGeordnet(o, erlaubtIdx) {
  let letzter = -1;
  for (const k in o) {
    if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
    const pos = erlaubtIdx.get(k);
    if (pos === undefined || pos <= letzter) return false;
    letzter = pos;
  }
  return true;
}

/** Eindeutiges Cache-/Herkunfts-Tag für `sitzung.person` (trennt `null`, `undefined` und String-IDs wie `"\0"` oder `"null"`). */
export const ichTag = (v) => (v === null ? "N" : v === undefined ? "U" : `S:${String(v)}`);

/** Eine Person in der Sicht von Planung und Leitung. */
export function vollPersonSicht(p, ich, rolle, istSicherFest = false) {
  if (!istObj(p)) return p;
  const istIch = gleich(p.id, ich);
  const leitung = siehtLeitungsfelder(rolle);
  const felder = istIch
    ? (leitung ? PERSONENFELDER_LEITUNG : PERSONENFELDER)
    : (leitung ? VOLL_PERSON_LEITUNG : VOLL_PERSON);
  const erlaubtIdx = istIch
    ? (leitung ? PERSONENFELDER_LEITUNG_IDX : PERSONENFELDER_IDX)
    : (leitung ? VOLL_PERSON_LEITUNG_IDX : VOLL_PERSON_IDX);
  const brauchtBuchung = p.kontobuchungen !== undefined && !leitung && !istIch;
  const brauchtLohn = lohnfreigabePersonAn() && (leitung || istIch) && istObj(p.lohnfreigabe);
  if ((istSicherFest || istFest(p) || istTiefGefroren(p)) && !brauchtBuchung && !brauchtLohn && alleSchluesselErlaubtUndGeordnet(p, erlaubtIdx)) return p;
  const aus = nimm(p, felder);
  /* Den Grund einer Buchung lesen nur Leitung und die Person selbst. */
  if (brauchtBuchung) aus.kontobuchungen = buchungenOhneGrund(aus.kontobuchungen);
  /* W8-A: Einzelrecht „Lohnfreigabe“ (ohne Widerrufbuch-Generation `buch` und ohne Betreiber-Nachweis) — Leitung/Kunde für alle, Planung nur für sich selbst. */
  if (brauchtLohn) {
    const r = p.lohnfreigabe;
    const bf = istObj(r.betreiberFreigabe)
      ? { status: r.betreiberFreigabe.status,
          ...(typeof r.betreiberFreigabe.seit === "string" ? { seit: r.betreiberFreigabe.seit } : {}),
          ...(typeof r.betreiberFreigabe.am === "string" ? { am: r.betreiberFreigabe.am } : {}) }
      : null;
    aus.lohnfreigabe = {
      ...(typeof r.am === "string" ? { am: r.am } : {}),
      ...(r.von !== undefined ? { von: r.von } : {}),
      ...(typeof r.rolle === "string" ? { rolle: r.rolle } : {}),
      ...(typeof r.kennung === "string" ? { kennung: r.kennung } : {}),
      ...(bf ? { betreiberFreigabe: bf } : {}),
    };
  }
  return aus;
}
const buchungenOhneGrund = (l) => liste(l).filter((b) => b && typeof b === "object").map((b) => nimm(b, ["id", "datum", "art", "stunden"]));

/** WeakMap-Cache für projizierte personen-Listen auf tief eingefrorenen Beständen (5.000-MA-Schnellpfad). */
const VOLL_PERSONEN_CACHE = new WeakMap();
const SICHT_PERSONEN_QUELLE = new WeakMap();
const VOLL_PERSONEN_CACHE_MAX = 8;

/** Liefert die geprüfte Herkunft einer zwischengespeicherten personen-Projektion (nur bei unverändertem lohnfreigabe-Schalter). */
export function sichtPersonenQuelle(liste) {
  if (!liste || typeof liste !== "object") return null;
  const info = SICHT_PERSONEN_QUELLE.get(liste);
  if (!info || info.lohnTag !== (lohnfreigabePersonAn() ? "1" : "0")) return null;
  return info;
}

/** Der Betrieb in der Sicht von Planung und Leitung. */
export function betriebSichtVoll(m, sitzung) {
  if (!m || typeof m !== "object") return m;
  const aus = nimm(m, VOLL_BETRIEB);
  if (Array.isArray(m.personen)) {
    const personenFest = istFest(m.personen) || istTiefGefroren(m.personen);
    const leitung = siehtLeitungsfelder(sitzung.rolle);
    const lohnAktiv = lohnfreigabePersonAn();
    const rolleTag = leitung ? "L" : "P";
    const lohnTag = lohnAktiv ? "1" : "0";
    const cacheKey = `${rolleTag}|${lohnTag}|${ichTag(sitzung.person)}`;
    let cache = personenFest ? VOLL_PERSONEN_CACHE.get(m.personen) : null;
    const treffer = cache ? cache.get(cacheKey) : undefined;
    if (treffer) {
      aus.personen = treffer;
    } else {
      let alleGleich = true;
      let rueckfuellbar = personenFest;
      const gesehenIds = rueckfuellbar ? new Set() : null;
      const listeNeu = new Array(m.personen.length);
      for (let i = 0; i < m.personen.length; i++) {
        const pAlt = m.personen[i];
        if (rueckfuellbar) {
          if (!istObj(pAlt)) {
            rueckfuellbar = false;
          } else {
            const pid = String(pAlt.id);
            if (gesehenIds.has(pid)) rueckfuellbar = false;
            else gesehenIds.add(pid);
            const istIch = gleich(pAlt.id, sitzung.person);
            if (pAlt.kontobuchungen !== undefined && !leitung && !istIch) rueckfuellbar = false;
            if (lohnAktiv && (leitung || istIch) && istObj(pAlt.lohnfreigabe)) rueckfuellbar = false;
          }
        }
        const pNeu = vollPersonSicht(pAlt, sitzung.person, sitzung.rolle, personenFest);
        listeNeu[i] = pNeu;
        if (pNeu !== pAlt) alleGleich = false;
      }
      if (personenFest) {
        let ergListe;
        if (alleGleich) {
          ergListe = m.personen;
        } else {
          for (let i = 0; i < listeNeu.length; i++) {
            const pAlt = m.personen[i];
            const pNeu = listeNeu[i];
            if (pNeu !== pAlt && pNeu && typeof pNeu === "object") {
              if (pNeu.kontobuchungen !== pAlt?.kontobuchungen && Array.isArray(pNeu.kontobuchungen)) {
                for (let j = 0; j < pNeu.kontobuchungen.length; j++) {
                  const b = pNeu.kontobuchungen[j];
                  if (b && typeof b === "object") Object.freeze(b);
                }
                Object.freeze(pNeu.kontobuchungen);
              }
              if (pNeu.lohnfreigabe !== pAlt?.lohnfreigabe && istObj(pNeu.lohnfreigabe)) {
                if (istObj(pNeu.lohnfreigabe.betreiberFreigabe)) Object.freeze(pNeu.lohnfreigabe.betreiberFreigabe);
                Object.freeze(pNeu.lohnfreigabe);
              }
              Object.freeze(pNeu);
            }
          }
          Object.freeze(listeNeu);
          festMerken(listeNeu);
          tiefGefrorenMerken(listeNeu);
          ergListe = listeNeu;
        }
        if (!cache) {
          cache = new Map();
          VOLL_PERSONEN_CACHE.set(m.personen, cache);
        } else if (cache.size >= VOLL_PERSONEN_CACHE_MAX) {
          const aeltester = cache.keys().next().value;
          cache.delete(aeltester);
        }
        cache.set(cacheKey, ergListe);
        if (rueckfuellbar && ergListe !== m.personen) {
          SICHT_PERSONEN_QUELLE.set(ergListe, { quelle: m.personen, rolleTag, lohnTag, ichTag: ichTag(sitzung.person) });
        }
        aus.personen = ergListe;
      } else {
        aus.personen = listeNeu;
      }
    }
  }
  if (lohnfreigabePersonAn() && siehtLeitungsfelder(sitzung.rolle) && Array.isArray(m.lohnfreigabeVerlauf))
    aus.lohnfreigabeVerlauf = m.lohnfreigabeVerlauf;
  if (aus.einstellungen) aus.einstellungen = kiSteuerungSichtVoll(aus.einstellungen);
  const pm = pilotModusVon(m);
  if (pm) aus.pilotModus = pm;
  return urlaubskontenSichtVoll(aus, sitzung.rolle, sitzung.person);
}

/** Die Rollen, für die diese Sicht gilt. */
export const SICHT_ROLLEN = ["mitarbeiter", "betriebsrat"];

/* ------------------------------------------------------------------------
   ENTWURF IN DER LESESICHT (P18-10a Leseteil, vorgezogen; Koordinator 2026-12-03, Entscheidung 2)

   `entwuerfe` und `entwurfAbweichungen` stehen in keinem Katalog (P18-2): Sie gehen nur über diese Funktion hinaus,
   und nur in der Antwort (rechte.mjs bestandFuerAntwort, wie `klaerung`) — nicht in Auskunft, Import oder
   Faktenpaket. Gestuft:
   - Planung und Leitung: beide Felder ganz.
   - Schichtverantwortung: die Zellen von Personen ihres Bereichs am Tag der Zelle (eigen oder Bereich, tagesgenau
     wie Einsprünge und Wünsche; Zellen ohne gültigen Tag nie) und je Monat nur Status, Basisversion und die
     Entwurfsmarke — nie den Inhaltshash, den Zeitpunkt oder den Prüfvermerk (Review Koordinator: mit dem Hash ließen
     sich fremde Zellen offline durchprobieren; entwurfsmarke.mjs).
   - Die Entwurfsmarke (undurchsichtig, für den Entwurfsweg, I-3) tragen alle drei Rollen; ohne Serverschlüssel keine.
   - Beschäftigte nie. Betriebsrat vorerst nicht: offene Rechtsfrage „Betriebsratsrechte“ (P18-SCHNITT). Die Altrolle
     „kunde“ nicht (kein plan.publish). Betreiber und unbekannte Rollen nicht.
   `veroeffentlichung` bleibt reines Serverfeld (die Version steht gespiegelt in freigaben[ym].stand).
   Dunkel: ohne ENTWURFSMODELL_AN genau `true` oder ohne Marke des Betriebs: nichts.
   Geschrieben werden die Felder nie über PUT /api/bestand (rechte.mjs entwurfsfelderAusGespeichert).
   ------------------------------------------------------------------------ */
const ENTWURF_STAND_SCHICHT = ["status", "basisVersion"];
/**
 * @param {any} m gespeicherter Betrieb @param {any} sitzung @param {any} [an] Schalter — nur für Prüfungen
 * @param {any} [schichtCtx] Kontext der Schichtverantwortung (schichtKontext); fehlt er, wird er nicht erraten: nichts
 * @returns {{ entwuerfe?: any, entwurfAbweichungen?: any }}
 */
export function entwurfLesesicht(m, sitzung, an = ENTWURFSMODELL_AN, schichtCtx = null) {
  if (an !== true || !istObj(m) || !betriebMarkiert(m) || !sitzung || typeof sitzung !== "object") return {};
  const e = istObj(m.entwuerfe) ? m.entwuerfe : null;
  const z = istObj(m.entwurfAbweichungen) ? m.entwurfAbweichungen : null;
  const aus = {};
  const mitMarke = (ym, v) => { const mk = entwurfMarke(m, ym); return typeof mk === "string" ? { ...v, marke: mk } : v; };
  if (sitzung.rolle === "planer" || sitzung.rolle === "leitung") {
    if (e) aus.entwuerfe = Object.fromEntries(Object.entries(e).map(([ym, v]) => [ym, istObj(v) ? mitMarke(ym, v) : v]));
    if (z) aus.entwurfAbweichungen = z;
    return aus;
  }
  if (sitzung.rolle !== "subplaner" || !istObj(schichtCtx)) return {};
  const c = schichtRegelKontext(m, schichtCtx);
  if (e) aus.entwuerfe = Object.fromEntries(Object.entries(e).filter(([, v]) => istObj(v))
    .map(([ym, v]) => [ym, mitMarke(ym, nimm(v, ENTWURF_STAND_SCHICHT))]));
  /* imScopeAm ist fail-closed: ein Schlüssel ohne gültigen Tag liegt in keinem Bereich. */
  /* Die Tageszuordnung einer Zelle (`einheit`) sieht sie nur, wenn es ihre eigene Einheit ist — sonst wie bei `einsatzbereiche` nicht, wohin. */
  const ohneFremdeEinheit = (zelle) => {
    if (!istObj(zelle) || typeof zelle.einheit !== "string" || (c.eigene !== null && c.eigene !== undefined && zelle.einheit === String(c.eigene))) return zelle;
    const { einheit, ...rest } = zelle;
    return rest;
  };
  if (z) aus.entwurfAbweichungen = Object.fromEntries(Object.entries(z)
    .filter(([k]) => imScopeAm(c, schluesselPerson(k), schluesselTag(k), schluesselTag(k), ["eigen", "bereich"]))
    .map(([k, zelle]) => [k, ohneFremdeEinheit(zelle)]));
  return aus;
}
