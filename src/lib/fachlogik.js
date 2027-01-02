/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { luecken, lueckeUeber, urlaubAusFruehererZeit } from "../../server/lib/beschaeftigung.mjs";
import { branchenListe } from "../../server/lib/branchen.mjs";
import { s34aBranche, s34aEinrichten } from "../../server/lib/s34a.mjs";
import { kontiKennzahlen } from "../../server/lib/modul-kontimodelle.mjs";
import { HERKUNFT_TAUSCH } from "../../server/lib/aenderungsherkunft.mjs";
import { offeneGesuche } from "./tauschgesuche.js";
import { uid, n1, eur, zahl, n2, sgn, zweiterZeiten, istPlatzhalterName } from "./format.js";
import { nachtAnteil, imDienst, einheitenImZeitraum, einheitAm, einheitDienst, nachtschwelle, zyklusLaenge, versatzTageVon, schichtfolgeAm, teilzeitImModell, ohneSchichtfolge, imSchichtdienstAm } from "../../server/lib/fachpruefung.mjs";
import { azvTag, anspruchVorschlag, verteilungStattFolge } from "../../server/lib/arbeitszeitverteilung.mjs";
import { anspruchImJahr } from "../../server/lib/urlaubsanspruch.mjs";
import { einstellungVon as urlaubsfristenEinstellung, urlaubsfristenRechnen, KONTEN_FELD as URLAUBSKONTEN_FELD } from "../../server/lib/urlaubsfristen.mjs";
import { stempelAbgleich } from "../../server/lib/selbstauskunft.mjs";
import { addDays, montag, isoKw, toMin, dim_, pad, ausgleichWochenWirksam, ausgleichszeitraum, DURCHSCHNITT_TAG, EBENEN, fenster, arbeitsEnde, dauer, stundengrenzeHinweis, REGELSTAND, between, kompetenzStand, dauerAm, ruhezeitWirksam, dow, pauseGenuegt } from "../regelwerk.js";
import { heute, fKurz, fDatum, MON, fLang, zeitpunktText } from "./datum.js";
import { MATRIX_STD, ROLLEN, rollenName, anzahlWort } from "./rollen.js";
import { planFreigabeAktiv } from "../../server/lib/planfreigabe.mjs";
import { CRYSTAL_LOGO_DATA_URI, CRYSTAL_WORD_FONT } from "../../server/lib/crystal-druckmarke.mjs";
import { vergebbareRollen, RANG as ROLLEN_RANG } from "../../server/lib/rollenvergabe.mjs";
import { orgSchluessel, orgAnzeigeName, orgNameMerken, orgAnlegen } from "../../server/lib/import/org.mjs";
import { VERSION as BESTAND_VERSION } from "../migration.js";
import { STUFEN, stufenFuer as tarifstufenFuer } from "../stufen.js";
import { preisversion, preisversionImMonat, tarifImMonat, tarifVon, preisRechnen, rabattEingaben, inklusivPaketeVon, istHistorischePreisversion, rabattfaehig } from "../../server/lib/preise.mjs";
import { abrechnungsStichtag, planerEingabenFuerTarif, planerZugaengeZaehlen } from "../../server/lib/planer-zaehlung.mjs";
import { intelligenceRechnungsEingaben, zustimmungGueltig } from "../../server/lib/intelligence-buchung.mjs";
import { eingefrorenerMonat, eingefrorenerTag, abschlussLuecke, freezeStatus, imDienstImMonat, feiertagFuer, zuschlagTagNachGrundlage, zuschlagHerkunftLeer, zuschlagStand, eingefrorenerBetrieb, eingefrorenFuerPerson, datevAusFreeze, datevHinweise, abschlussLuecken, abschlussLueckeText,
  ohneEintrittPrueffaelle, ohneEintrittFallText, OHNE_EINTRITT_TEXT, mindestWerte, mindestVorhanden, mindestLuecken, mindestUngueltig, mindestFeldStatus } from "../../server/lib/isteinfrieren.mjs";
export { imDienstImMonat, freezeStatus, eingefrorenerMonat };
/* A-4: Mindestbesetzung robust lesen, ohne den Bestand zu verändern. Ein Altstand ohne mindest rechnet als 0
   (kein Absturz) und wird als „Mindestbesetzung fehlt" gezeigt (mindestVorhanden) — nie still gespeichert. */
export { mindestWerte, mindestVorhanden, mindestLuecken, mindestUngueltig, mindestFeldStatus };
const mindestSumme = (d) => { const md = mindestWerte(d); return md.mo_do + md.fr + md.sa + md.so; };
/* A-4 (ABN-A4): Ist der Bedarf eines Tages nicht festgelegt (besetzung(...).bedarfOffen), zeigt die Oberfläche
   „–" und „Bedarf nicht festgelegt" statt „0" oder „NaN". Sonst genau die Zahl wie bisher. */
export const BEDARF_OFFEN_TEXT = "Bedarf nicht festgelegt";
export const sollAnzeige = (b) => (b && b.bedarfOffen ? "–" : b.soll);
export const besetztText = (b) => (b && b.bedarfOffen ? `${b.anzahl} eingeteilt, ${BEDARF_OFFEN_TEXT}` : `${b.anzahl} von ${b.soll}`);
import { istVerfuegbar, zeitraumMonat, zurPruefung, ISTDATEN_TEXT, pruefHinweis, pruefFallText, ohnePlanTag, istUngeplant, UNGEPLANT_TEXT, istZeitFuer, PAUSE_ANWESENHEIT_TEXT } from "../istdaten.js";
import { LOHNARTEN_STD } from "../../server/lib/lohnrechnung.mjs";
import { bestaetigtText, pruefstandVon, PRUEFSTAND, AUTOMATISCH_TEXT, OHNE_ANGABE_TEXT } from "../../server/lib/pruefstand.mjs";
import { lohnSchalter } from "./lohn-schalter.js";
import { zuschlagsbasisRechnung, zuschlagsbasisZeilen } from "../../server/lib/zuschlagsbasis.mjs";
import { UNGUELTIGER_KALENDERTAG } from "../../server/lib/betriebszeit.mjs";
import { rechtsquelleTabelle, regelIdFuerBefund } from "../regelregister.js";
import { darf, krankRolle } from "./berechtigung.js";
import { jeStandort as aufstellungJeStandort } from "../standorte.js";
import { mandantPaketkosten, monatsanfang, paketTag, paketPositionen, kannMerkmal } from "../paketlogik.js";
import { kanonischesPaket } from "../../server/lib/paketstand.mjs";
import { gestaltung, monatspreis, nachlassProzentText } from "../preisgestaltung.js";
import { rabattKurztextAusErgebnis } from "../../server/lib/rabatt-abrechnung.mjs";
import { rechnungsSteuerkennungAuswaehlen } from "../../server/lib/steuerkennungen.mjs";
/** W9-Lohn 5 Nachtrag: Vermerk am Lohnexport, den die einzige freigabeberechtigte Person selbst bestätigt hat. */
export const OHNE_ZWEITE_FREIGABE_TEXT = "ohne zweite Freigabe";
import { monatAbgeschlossen, datevZeilenAbdruck, VORMONAT_KATEGORIEN as VORMONAT_KATEGORIEN_SERVER, monatText, datevReihenfolge, lohnexportVergleich, exportZeilenFuer, ZUSCHLAGSBASIS_HINWEIS } from "../../server/lib/monatsabschluss.mjs";
import { stufeRang, abwesenheitTagAufheben as abwTagAufheben, bestaetigungsEintraege } from "../warnstufen.js";
import { useSchutzkonflikte as useSchutzkonflikteBasis } from "../schutzkonflikte-hook.js";
import { fristen as loeschFristen } from "../aufbewahrung.js";
import { stempelVorgang, MARKIERUNG_TEXT } from "../stempelvorgang.js";
import { csvText, csvFeld, csvDatei } from "../csvfeld.js";

/* WP-I12: Die Planrechnung steht im Rechenkern (server/lib/engine/); hier nur Weiterleitung und der Merkmalshaken. */
export { ABW, ABW_NEUTRAL, abwArt, _c, cache, memo, absIdx, aktive, aktiveImZeitraum, abwesenheitAm, postenBesatzung, personTag, besetzung, sollStunden, istStunden, nachtTageImJahr, stundenkonto, kontoPrognose, kontoZeitraum, istZeitraum, istDauer, ungeplantAm, istTag, nachweisStand, qualGueltig } from "../../server/lib/engine/plan.mjs";
import { kontoGrenzen } from "../../server/lib/kontogrenzen.mjs";
import { abwArt, memo, absIdx, aktive, aktiveImZeitraum, personTag, besetzung, sollStunden, istStunden, stundenkonto, kontoPrognose, istTag, nachweisStand, qualGueltig } from "../../server/lib/engine/plan.mjs";
export { EINSCHRAENKUNG_BEWERTUNG, fachkraftLage, pruefen } from "../../server/lib/engine/befunde.mjs";
import { pruefen } from "../../server/lib/engine/befunde.mjs";
import { kontobasis, kontobeginn as kontobeginnDes, monateMitAbschlussGeschichte } from "../../server/lib/stundenkonto-beginn.mjs";
export { verteilung, planKennzahlen } from "../../server/lib/engine/kennzahlen.mjs";
/* WP-I12a: Einsatzprüfung und Ersatzsuche stehen ebenfalls im Rechenkern. Der Client hängt die Regelkennung des Regelregisters ein (Frage 6). */
export { SCHUTZ_QUELLE_NEUTRAL, SCHUTZ_QUELLE_EINSCHRAENKUNG, einschr, nachtJahr, FENSTER, fensterVon, verfuegbarFuer, wochenStundenGeplant, hindernisBefunde, ersatzVorschlaege } from "../../server/lib/engine/einsatz.mjs";
import { SCHUTZ_QUELLE_NEUTRAL, nachtJahr, wochenStundenGeplant, hindernisBefunde, ersatzVorschlaege, ersatzZaehlen, erstelleErsatzIndex, regelIdHakenSetzen, verdraengt, folgeVorwaerts, planbefundeNeu, PLANBEFUND_GRENZE, hindertVorschlag } from "../../server/lib/engine/einsatz.mjs";
import { tageswunschVorbereiten, tageswunschReihung, tageswunschZaehlwerte } from "../../server/lib/engine/wunsch.mjs";
import { kleingruppeK } from "../../server/lib/kleingruppe.mjs";
import { neuesVorgabenBudget, vorgabenPlanFortschreiben } from "../../server/lib/vorgabenwirkung.mjs";
import { krankSchrittErlaubt } from "../../server/lib/krankmeldung.mjs";
import { dateiTeil } from "./dateiname.js";
regelIdHakenSetzen(regelIdFuerBefund);

/* Bundesländer, in denen Feiertage von der Gemeinde abhängen.

   Fronleichnam gilt in Sachsen und Thüringen nur in bestimmten Gemeinden,
   Mariä Himmelfahrt in Bayern nur in überwiegend katholischen, und das
   Friedensfest allein in Augsburg. Wer dort plant, merkt einen Fehler erst,
   wenn die Zuschläge falsch abgerechnet sind — deshalb ein sichtbarer
   Hinweis statt einer stillen Annahme. */
export const GEMEINDE_FEIERTAGE = {
  BY: "In Bayern hängen Mariä Himmelfahrt und das Augsburger Friedensfest von der Gemeinde ab.",
  SN: "In Sachsen gilt Fronleichnam nur in bestimmten Gemeinden.",
  TH: "In Thüringen gilt Fronleichnam nur in bestimmten Gemeinden.",
};
export const gemeindeHinweis = (land) => GEMEINDE_FEIERTAGE[land] || null;
/* Ein Bestand, der nicht aus dem Demo-Aufbau stammt (leerer Betrieb, Neuinstallation),
   hat keinen Betreiberblock: die Betreiberkonsole stürzte darauf mit
   „Cannot read properties of undefined (reading 'steuersatz')" ab. */
export const BETREIBER_LEER = {
  firma: "", anschrift: "", ustId: "", iban: "", steuersatz: 19, zahlungsziel: 14,
  rechtsform: "", gruendungsstatus: "offen", geschaeftsfuehrung: "", registergericht: "", registernummer: "",
  ustIdBestaetigt: false, ustIdHerkunft: "",
  steuernummer: "", steuernummerBestaetigt: false, steuernummerHerkunft: "",
  wirtschaftsIdNr: "", wirtschaftsIdNrBestaetigt: false, wirtschaftsIdNrHerkunft: "",
  kleinunternehmer: false,
  bankname: "", bic: "", glaeubigerId: "",
  email: "", telefon: "", website: "", meldewegSicherheit: "", gerichtsstand: "",
  kulanzTage: 14, kuendigungsfristTage: 30, kuendigungsfristText: "1 Monat zum Monatsende", waehrung: "EUR",
};

/* ------------------------ Feiertage aller Bundesländer -------------------- */
export const LAENDER = [["BW","Baden-Württemberg"],["BY","Bayern"],["BE","Berlin"],["BB","Brandenburg"],["HB","Bremen"],
  ["HH","Hamburg"],["HE","Hessen"],["MV","Mecklenburg-Vorpommern"],["NI","Niedersachsen"],["NW","Nordrhein-Westfalen"],
  ["RP","Rheinland-Pfalz"],["SL","Saarland"],["SN","Sachsen"],["ST","Sachsen-Anhalt"],["SH","Schleswig-Holstein"],["TH","Thüringen"]];
/* ostern, feiertage und feiertag: server/lib/feiertage.mjs (WP-16, Review H1) — der Server braucht sie für die
   Postenbesetzung beim Einfrieren des Ist. */

/* ------------------------------ Zeitrechnung ------------------------------ */
/* Das Nachtfenster ist nicht überall dasselbe.

   § 2 Abs. 3 ArbZG nennt 23 bis 6 Uhr — das war hier fest verdrahtet, an
   siebzehn Stellen und einmal sogar als Beschriftung „Nachtanteil 23–06
   Uhr". § 7 Abs. 5 TVöD zieht die Grenze bei 21 Uhr, ebenso die AVR. Für
   einen Frühdienst ändert das nichts, für einen Spätdienst bis 22 Uhr alles:
   Unter dem Tarifvertrag sind das zwei Stunden Nachtarbeit mit Zuschlag,
   nach dem Gesetz keine.

   Die Vorgabe bleibt das Gesetz. Wer ein Tarifwerk anwendet, bekommt dessen
   Fenster — siehe src/tarifwerke.js. */
/* nachtFenster, nachtschwelle und nachtAnteil stehen seit WP-22 in
   server/lib/fachpruefung.mjs — dieselbe Fassung prüft der Server. */

/**
 * Nachtstunden an einem bestimmten Tag — mit der Sommerzeit.
 *
 * Der Sprungpunkt liegt um 02:00 Ortszeit und damit immer innerhalb des
 * Nachtfensters. Wer in der Oktobernacht arbeitet, leistet eine
 * Nachtstunde mehr; im März eine weniger. Das wirkt unmittelbar auf den
 * Zuschlag nach § 6 Abs. 5 ArbZG.
 *
 * Die Schwellenprüfungen („ist das ein Nachtdienst?") benutzen weiterhin
 * die datumsfreie Fassung — eine Dienstart ist an jedem Tag dieselbe.
 */
/* nachtAnteilAm steht seit WP-16 (Nachtrag M-neu-2) in server/lib/isteinfrieren.mjs — der Monatsabschluss
   friert mit derselben Fassung ein. */

/* --------------------------------- Tarife --------------------------------- */
export const STATUS = [
  { id: "test", label: "Testphase", tone: "warn", zahlt: false },
  { id: "aktiv", label: "Aktiv", tone: "ok", zahlt: true },
  { id: "gekuendigt", label: "Gekündigt", tone: "neutral", zahlt: true },
  { id: "gesperrt", label: "Gesperrt", tone: "danger", zahlt: false },
];
export const stat = (id) => STATUS.find((s) => s.id === id) || STATUS[0];

/* --------------------------------------------------------------------------
   PREISMODELL — bezahlt wird, wer plant

   Wer geplant wird, kostet nichts: Mitarbeiter, Sub-Planer, Betriebsrat,
   Standorte und Einheiten sind in jeder Stufe unbegrenzt enthalten. Das
   war nicht immer so — zwei frühere Fassungen rechneten einen Kopfpreis
   und einen Preis je Standort, und beide bestraften genau das, wofür
   CENTRIC gedacht ist: mehr Personal, mehr Einsatzorte, mehr Betrieb.

   In die Rechnung geht nur, was ein Betrieb selbst entscheidet:

   Wie viele Personen planen zentral mit? — ein Planer-Zugang ist je
   Stufe enthalten, jeder weitere kostet eine Pauschale. Das ist eine
   Organisationsentscheidung, kein Nebeneffekt des Geschäfts — niemand
   stellt einen Planer ein, weil ein Patient dazukommt.

   Wie viele eigenständige, große Standorte betreibt er? — die größten
   Standorte bis zum Kontingent der Stufe sind kostenlos, unabhängig von
   ihrer Größe. Ein Betrieb, der an einem Ort wächst, zahlt dafür nie
   mehr. Erst ein WEITERER Standort ab vierzehn Personen — siehe
   `standorte.js` — macht einen Unterschied, und der ist gestaffelt nach
   dessen eigener Größe.

   Welche Funktionstiefe braucht er? — das unterscheidet die Stufen
   zusätzlich, wie schon in der vorigen Fassung.
   -------------------------------------------------------------------------- */
/* Die Zahlen selbst stehen in stufen.js — gemeinsam mit dem öffentlichen
   Rechner in main.jsx, der sie vorher als eigene Kopie führte. Eine
   zweite Preisliste driftet, und was driftet, ist am Ende ein
   Preisversprechen, das die Anwendung nicht einhält. */

/* Die Branchenliste stand hier als eigene Tabelle und lief gegen den
   Server auseinander: Die Oberfläche bot zehn Branchen an, der Server
   kannte fünf Kataloge, und „Produktion" traf den vorhandenen Katalog
   „industrie" wegen der abweichenden Kennung nie. Jetzt liest beides
   dieselbe Quelle. */
export const BRANCHEN = branchenListe();


   // Farbe wie „Freistellung“


/* ------------------------------- Zyklusvorlagen --------------------------- */
export const VORLAGEN = [
  { id: "v5", name: "5 Einheiten · 9,75 h", einheiten: 5, wochen: 5, wochenstunden: 40.95,
    text: "Drei Dienstarten, 40,95 h je Woche. Höchstens 4 Dienste und 4 Nächte am Stück, keine Einzeldienste.",
    zeiten: { F: ["06:00","15:45"], S: ["13:45","23:30"], N: ["21:30","07:15"] },
    tage: ["-","N","N","N","N","-","-","-","S","S","S","-","N","N","N","-","-","-","S","S","S","S","-","-","F","F","-","-","F","F","F","-","-","F","F"] },
  { id: "v4", name: "4 Einheiten · 8 h", einheiten: 4, wochen: 4, wochenstunden: 42,
    text: "Klassischer Vierschichtbetrieb, 42 h je Woche. Höchstens 5 Dienste am Stück. Vier einzelne Diensttage sind bei dieser Auslastung rechnerisch unvermeidbar.",
    zeiten: { F: ["06:00","14:00"], S: ["14:00","22:00"], N: ["22:00","06:00"] },
    tage: ["N","-","-","F","S","S","S","-","N","N","N","N","-","-","F","F","F","S","-","F","F","S","S","S","-","F","N","N"] },
];

/* --------------------------------------------------------------------------
   FARBWAHL

   Dreißig statt acht — die Farbe einer Dienstart, Einheit oder
   Qualifikation stand bis hierher fest, sobald sie angelegt wurde:
   PALETTE[i % PALETTE.length]. Wer bei acht Wohnbereichen anlangte, sah
   dieselbe Farbe zweimal, ohne sie ändern zu können.

   Alle dreißig sind bewusst so dunkel und zurückgenommen wie die
   ursprünglichen acht — dieselbe Farbe steht mitunter als Schrift auf
   hellem Grund (`color: e.farbe`), nicht nur als Fläche. Ein Farbton, der
   dort nicht trägt, gehört nicht in die Liste. Die ersten acht bleiben an
   erster Stelle: bestehende Daten zeigen auf ihren Index in diesem Array,
   eine andere Reihenfolge würde jede Zuordnung verschieben.
   -------------------------------------------------------------------------- */
export const PALETTE = [
  "#2C5A8A", "#5B4A87", "#2C6B63", "#9A4A22", "#96335C", "#4A6B2E", "#2A5C77", "#8A5518",
  "#7A3B8A", "#1E6B8C", "#6B4423", "#8A2A3D", "#3D7A5C", "#5C5C8A", "#A0522D", "#2E7D6B",
  "#7A5C2A", "#4A3B7A", "#8A6D2A", "#2A4A6B", "#6B2A4A", "#3D8A6B", "#8A4A6B", "#4A6B8A",
  "#6B8A2A", "#8A3D2A", "#2A6B5C", "#6B4A8A", "#8A2A6B", "#4A8A6B",
];
export const PALETTE_NAMEN = [
  "Blau", "Violett", "Petrol", "Terrakotta", "Beere", "Oliv", "Stahlblau", "Bernstein",
  "Magenta", "Türkisblau", "Braun", "Weinrot", "Smaragd", "Indigo", "Sienna", "Jade",
  "Ocker", "Tiefviolett", "Senf", "Marineblau", "Bordeaux", "Minze", "Pflaume", "Taubenblau",
  "Limette", "Ziegel", "Tanne", "Amethyst", "Fuchsia", "Salbei",
];

/* ------------------------------ Startbestand ------------------------------ */
export const VN = ["Anna","Mehmet","Sabine","Jonas","Katrin","Tobias","Elif","Markus","Julia","Piotr","Nadine","Sven","Maria","Kevin","Ines","Lars","Hanna","Ali","Britta","Dennis","Yvonne","Ruben","Steffi","Malte","Olga","Timo","Carla","Nils","Fatma","Ronja","Bastian","Leonie","Erdal","Miriam","Kai","Sonja","Dominik","Vera","Hakan","Josefine"];
export const NN = ["Berger","Yilmaz","Krämer","Hoffmann","Sander","Nowak","Demir","Reuter","Schäfer","Kowalski","Brandt","Vogel","Seibert","Ahrens","Lindner","Petrov","Baumann","Özdemir","Frank","Weiss","Roth","Kaminski","Haas","Dietrich","Sommer","Engel","Klose","Barth","Yildiz","Pohl","Winkler","Marek","Stein","Gruber"];
export function rnd(seed) { let s = seed; return () => { s |= 0; s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Kürzeste übliche Ruhepause (0, 30 oder 45 min), die § 4 ArbZG für einen Dienst von start bis ende genügt
    (mehr als 6 h Arbeitszeit 30 min, mehr als 9 h 45 min; gerechnet wie die Prüfung: gegen die Anwesenheit abzüglich
    der Pause). Die Vorführbestände tragen sie als Pause der Dienstart, damit ihre Prüfung keine Pausenverstöße zeigt. */
export function dienstartPause(start, ende) {
  for (const pause of [0, 30, 45]) if (pauseGenuegt({ start, ende, pause })) return pause;
  return 45;
}

export function baueMandant(cfg, seed) {
  const r = rnd(seed);
  const v = VORLAGEN.find((x) => x.id === cfg.vorlage) || VORLAGEN[0];
  const jahr = Number(heute().slice(0, 4));
  const standorte = (cfg.standorte || [{ name: cfg.ort || "Hauptstandort", land: cfg.land, lat: 50.11, lon: 8.68 }])
    .map((x, i) => ({ id: `st${i + 1}`, name: x.name, bundesland: x.land,
      lat: x.lat === undefined ? 50.11 + i * 1.3 : x.lat,
      lon: x.lon === undefined ? 8.68 + i * 1.1 : x.lon,
      radius: x.radius === undefined ? 200 : x.radius }));
  const einheiten = Array.from({ length: v.einheiten }, (_, i) => ({
    id: uid("e"), name: `${cfg.einheitLabel} ${i + 1}`, versatz: i, versatzTage: i * 7, pool: false,
    standortId: standorte[i % standorte.length].id, farbe: PALETTE[i % PALETTE.length] }));
  // Springerpool: keine Rotation, wird gezielt in Lücken eingesetzt
  if (cfg.pool) einheiten.push({ id: uid("e"), name: "Springerpool", versatz: 0, versatzTage: 0, pool: true,
    standortId: standorte[0].id, farbe: "#0369A1" });
  const quals = cfg.qualifikationen.map((q, i) => ({ id: `q${i + 1}`, name: q[0], kurz: q[1],
    farbe: PALETTE[i % PALETTE.length],
    // Gültigkeitsdauer in Monaten; null bedeutet unbefristet
    gueltigMonate: q[2] === undefined ? null : q[2],
    nachweisPflicht: !!q[3],
    fachkraft: !!q[4],            // zählt für die Fachkraftquote
    harteSperre: !!q[5],          // verbindlich: ohne sie warnt jede Einteilung (seit E-19 keine Sperre mehr)
    /* Ebene und Bezug: Wer vor einer Einteilung warnt, muss sagen können,
       worauf er sich stützt. Ohne explizite Angabe gilt niemals stillschweigend
       Bundesrecht (§ 34a GewO), sondern eine betriebliche Festlegung. */
    ebene: q[6] || "betrieb",
    bezug: q[7] || "person",
    grundlage: q[8] || "Betriebliche Festlegung" }));

  const dienstarten = [
    { id: "F", name: "Frühdienst", kurz: "F", start: v.zeiten.F[0], ende: v.zeiten.F[1], pause: dienstartPause(v.zeiten.F[0], v.zeiten.F[1]), farbe: "#1D4ED8",
      ort: cfg.ort, posten: false, quelle: null, faktor: 1, form: "regel", fachkraftQuote: null, zweiterAbschnitt: null, mindest: cfg.mindest.F, mindestQual: cfg.mindestQual.F || {} },
    { id: "S", name: "Spätdienst", kurz: "S", start: v.zeiten.S[0], ende: v.zeiten.S[1], pause: dienstartPause(v.zeiten.S[0], v.zeiten.S[1]), farbe: "#B03A0A",
      ort: cfg.ort, posten: false, quelle: null, faktor: 1, form: "regel", fachkraftQuote: null, zweiterAbschnitt: null, mindest: cfg.mindest.S, mindestQual: cfg.mindestQual.S || {} },
    { id: "N", name: "Nachtdienst", kurz: "N", start: v.zeiten.N[0], ende: v.zeiten.N[1], pause: dienstartPause(v.zeiten.N[0], v.zeiten.N[1]), farbe: "#7C3AED",
      ort: cfg.ort, posten: false, quelle: null, faktor: 1, form: "regel", fachkraftQuote: null, zweiterAbschnitt: null, mindest: cfg.mindest.N, mindestQual: cfg.mindestQual.N || {} },
  ];
  if (cfg.posten) dienstarten.push(
    { id: "PF", name: cfg.posten.name, kurz: "PF", start: cfg.posten.start, ende: cfg.posten.ende, pause: dienstartPause(cfg.posten.start, cfg.posten.ende),
      farbe: "#2C6B63", ort: cfg.posten.ort, posten: true, quelle: "F", faktor: 1, form: "regel", fachkraftQuote: null, zweiterAbschnitt: null,
      mindest: { mo_do: cfg.posten.n, fr: cfg.posten.n, sa: cfg.posten.n, so: cfg.posten.n }, mindestQual: {} });

  // Fachkraftquote je Dienst, wo das Paket es vorsieht
  if ((cfg.pakete || []).some((p) => p === "pflege" || p === "klinik"))
    for (const d of dienstarten) {
      if (d.posten) continue;
      /* Ohne Betrieb gilt hier die gesetzliche Nachtzeit. Die Quote ist ein
         Startwert und wird unter Verwaltung nachgezogen. */
      d.fachkraftQuote = nachtAnteil(d) >= 2 ? 0.5 : 0.4;
    }

  if (cfg.rufbereitschaft) dienstarten.push({ id: "RB", name: "Rufbereitschaft", kurz: "RB",
    start: "17:00", ende: "07:00", pause: 0, farbe: "#8A5309", ort: cfg.ort, posten: false, quelle: null,
    faktor: 0.125, ruhezeitNeutral: true, rufbereitschaft: true, form: "ruf", fachkraftQuote: null, zweiterAbschnitt: null,
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} });

  const personen = [];
  const belegt = new Set();
  einheiten.forEach((e, ei) => {
    const groesse = e.pool ? (cfg.pool || 0) : cfg.groesse + (ei % 2);
    for (let i = 0; i < groesse; i++) {
      let vn, nn, k;
      do { vn = VN[Math.floor(r() * VN.length)]; nn = NN[Math.floor(r() * NN.length)]; k = vn + nn; } while (belegt.has(k));
      belegt.add(k);
      // Die erste Qualifikation ist die fachliche Grundqualifikation.
      // Wo sie gesetzlich zwingend ist (harte Sperre), hat sie jede Person.
      // Wo sie nur die Fachkraftquote bestimmt, hat sie ein Teil — sonst wäre
      // die Quote ohne Aussage.
      const qs = [];
      const grund = quals[0];
      const jeder = grund.harteSperre || !grund.fachkraft;
      if (jeder || i % 5 !== 3) qs.push(grund.id);
      else if (quals[2]) qs.push(quals[2].id);   // Hilfskraft mit anderer Qualifikation
      if (i >= 1 && i <= 5 && quals[1]) qs.push(quals[1].id);
      if (r() > .6 && quals[2]) qs.push(quals[2].id);
      // Ablaufdaten: einige laufen absichtlich bald ab, damit die Prüfung greift
      const qNachweise = qs.map((qid, k) => {
        const q = quals.find((x) => x.id === qid);
        if (q && q.nurStatus) return { qualId: qid, ablauf: null, datei: null, vorhanden: i % 11 !== 4 };
        if (!q || !q.gueltigMonate) return { qualId: qid, ablauf: null, datei: null };
        const tage = Math.round(q.gueltigMonate * 30.44);
        const rest = (i % 9 === 0 && k === 0) ? 20 : (i % 7 === 0 && k === 1) ? -12 : Math.floor(r() * tage);
        return { qualId: qid, ablauf: addDays(heute(), rest), datei: null };
      });
      personen.push({ id: uid("p"), vorname: vn, nachname: nn,
        funktion: e.pool ? "Springer"
          : (!e.pool && i === 0 && ei === 0) ? "Personaldisposition"
          : i === 0 ? "Dienstplanung"
          : i === 1 ? "Schichtleitung"
          : i === groesse - 2 ? "Auszubildende" : "Fachkraft",
        email: `${vn.toLowerCase()}.${nn.toLowerCase().replace(/[^a-z]/g, "")}@${cfg.domain}`,
        zugehoerigkeit: [{ ab: `${jahr - 2}-01-01`, einheitId: e.id }],
        eintritt: `${jahr - 2}-01-01`, austritt: null,
        wochenstunden: e.pool ? 32 : (!e.pool && i === 5) ? Math.round(cfg.wochenstunden * 0.5 * 2) / 2
          : (!e.pool && i === 10) ? Math.round(cfg.wochenstunden * 0.75 * 2) / 2 : cfg.wochenstunden,
        urlaubsanspruch: 30, urlaubsuebertrag: i % 5 === 0 ? 3 : 0,
        stundenuebertrag: Math.round((r() * 60 - 75) * 10) / 10, qualifikationen: qs, qualNachweise: qNachweise,
        einschraenkungen: { keineNacht: false, keinAlleindienst: !e.pool && i === groesse - 2,
          maxDiensteWoche: null, wiedereingliederung: null },
        teilzeit: (!e.pool && (i === 5 || i === 10))
          ? { aktiv: true, modus: "quote", wochentage: [0, 1, 2, 3, 4] } : null,
        springer: !!e.pool,
        // Springer arbeiten in Teilzeit auf Abruf — vier Einsätze je Woche.
        // Ein Vollzeitvertrag würde bei dieser Einsatzdichte ein dauerhaft
        // negatives Stundenkonto erzeugen.
        rolle: (!e.pool && i === 0 && ei === 0) ? "leitung" : (!e.pool && i === 0) ? "planer"
          : (!e.pool && i === 1) ? "subplaner" : (!e.pool && i === groesse - 1 && ei === 0) ? "betriebsrat" : "mitarbeiter",
        bereich: (!e.pool && (i === 0 || (i === groesse - 1 && ei === 0))) ? "ALLE" : e.id,
        // Verfügbarkeit als Wochenraster: 7 Tage × 3 Zeitfenster, true = kann
        verfuegbarkeit: (i % 6 === 0)
          ? { aktiv: true, raster: Array.from({ length: 21 }, (_, k) => !(k % 3 === 2 && k < 9)) }
          : { aktiv: false, raster: Array(21).fill(true) },
        nachweise: [],
        kontrastmodus: false,
        einfuehrung: { erledigt: true, schritt: 0 },   // Bestandsdaten gelten als eingeführt
        notiz: "",                       // Planungswissen zur Person
        einarbeitung: null,              // { bis, mentorId }
        benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" },
        rolleSeit: `${jahr - 2}-01-01`, status: "aktiv",
        // Planer sitzen im Geschäftszimmer und fahren keine Schicht mit.
        // Sub-Planer sind die Schichtverantwortlichen und arbeiten mit.
        imSchichtdienst: !((!e.pool && i === 0 && ei === 0) || (!e.pool && i === 0)) });
    }
  });

  const abwesenheiten = [];
  const start = heute().slice(0, 8) + "01";
  einheiten.forEach((e) => {
    const pool = personen.filter((p) => p.zugehoerigkeit[0].einheitId === e.id && p.funktion !== "Schichtleitung");
    const pick = new Set(); while (pick.size < Math.min(3, pool.length)) pick.add(Math.floor(r() * pool.length));
    [...pick].forEach((idx, k) => {
      const p = pool[idx];
      const art = k < 2 ? "urlaub" : ["krank", "schulung"][Math.floor(r() * 2)];
      const von = addDays(start, Math.floor(r() * 20));
      abwesenheiten.push({ id: uid("a"), personId: p.id, art, von,
        bis: addDays(von, art === "urlaub" ? 5 + Math.floor(r() * 7) : 1 + Math.floor(r() * 3)), notiz: "" });
    });
  });

  return {
    id: uid("m"), name: cfg.name, branche: cfg.branche, einheitLabel: cfg.einheitLabel,
    bundesland: cfg.land, tarif: cfg.tarif, status: cfg.status, seit: cfg.seit, stichtag: cfg.stichtag || null,
    rabattGrund: cfg.rabatt || 0, kontakt: cfg.kontakt, anschrift: cfg.anschrift,
    anker: montag(`${jahr}-01-01`), zyklus: { wochen: v.wochen, tage: [...v.tage], vorlage: v.id },
    matrix: JSON.parse(JSON.stringify(MATRIX_STD)),
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, maxUrlaubJeEinheit: 3,
      sollWochenstunden: cfg.wochenstunden, ausgleichGrenze: 40, ausgleichFristMonate: 6, aufbewahrungMonate: 24,
      planFreigabePflicht: true },
    standorte, einheiten, qualifikationen: quals, dienstarten, personen, abwesenheiten,
    dienstbuch: [],
    // Springer werden regelmäßig eingesetzt — sonst liefe ihr Stundenkonto
    // unrealistisch weit ins Minus und jede Auswertung wäre verzerrt.
    // Vier Einsätze je Woche auf festen Wochentagen, je Springer versetzt.
    abweichungen: (() => {
      const out = {};
      const springer = personen.filter((p) => p.springer);
      const rot = dienstarten.filter((d) => !d.posten && d.form !== "ruf");
      if (!springer.length || !rot.length) return out;
      const mo = montag(heute());
      // Tage, an denen jemand abwesend ist, bleiben frei — sonst entstünden
      // Einsätze trotz Urlaub.
      const belegt = new Set();
      for (const a of abwesenheiten)
        for (let d = a.von; d <= a.bis; d = addDays(d, 1)) belegt.add(`${a.personId}|${d}`);
      springer.forEach((p, si) => {
        // Je Woche eine Dienstart, vier Tage am Stück — so springt jemand
        // tatsächlich für eine Gruppe ein, ohne Ruhezeitkonflikte zu erzeugen.
        for (let w = -70; w <= 10; w++) {
          const idx = ((si + w) % rot.length + rot.length) % rot.length;
          const da = rot[idx];
          const start = (si * 2) % 3;
          for (let k = 0; k < 4; k++) {
            const d = addDays(mo, w * 7 + start + k);
            if (belegt.has(`${p.id}|${d}`)) continue;
            out[`${p.id}|${d}`] = da.id;
          }
        }
      });
      return out;
    })(),
    anfragen: (() => {
      const out = [];
      const kand = personen.filter((p) => p.imSchichtdienst !== false).slice(0, 6);
      kand.forEach((p, i) => {
        const von = addDays(heute(), 12 + i * 4);
        out.push({ id: `r_${p.id}`, personId: p.id, typ: "abwesenheit", art: i % 3 === 0 ? "schulung" : "urlaub",
          status: i < 3 ? "offen" : "genehmigt", von, bis: addDays(von, i % 3 === 0 ? 1 : 6),
          text: "", erstellt: new Date(Date.now() - i * 864e5).toLocaleString("de-DE"), antwort: "" });
      });
      if (kand[0]) out.push({ id: `t_${kand[0].id}`, personId: kand[0].id, typ: "tausch", status: "offen",
        partnerId: null, interessenten: [], von: addDays(heute(), 9), bis: addDays(heute(), 9),
        text: "Familienfeier, tausche gern gegen einen Spätdienst",
        erstellt: new Date(Date.now() - 864e5).toLocaleString("de-DE") });
      return out;
    })(),
    protokoll: [],
    // Der laufende Monat ist freigegeben — so sieht ein Betrieb in Benutzung aus
    freigaben: (() => {
      const ym = heute().slice(0, 7);
      const chef = personen.find((p) => p.rolle === "planer") || personen[0];
      return { [ym]: { stand: 1, zeit: new Date(Date.now() - 6048e5).toLocaleString("de-DE"),
        durch: chef ? `${chef.vorname} ${chef.nachname}` : "Planung" } };
    })(),
    nachrichten: [],      // Rückkanal an einzelne Personen
    aenderungen: [],      // Planänderungen mit Vorlauf, Grundlage für Planungssicherheit
    erfassung: {},        // "personId|datum" -> { start, ende, bestaetigt, grund }
    einspruenge: [],      // wer ist wann für wen eingesprungen
    zuschlaege: [
      { id: "z1", name: "Nachtarbeit", art: "nacht", prozent: 25, aktiv: true },
      { id: "z2", name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
      { id: "z3", name: "Feiertagsarbeit", art: "feiertag", prozent: 125, aktiv: true },
      { id: "z4", name: "Samstagsarbeit", art: "samstag", prozent: 0, aktiv: false },
    ],
    urlaubsrunde: null,      // { jahr, phase, frist, kontingent, wuensche }
    unterschreitungen: [],   // dokumentierte Unterdeckung mit Begründung
    bestaetigungen: [],      // bewusst bestätigte Abweichungen (Warnen statt sperren)
    stand: 0,                // Fortschreibungszähler für die Konflikterkennung
    betriebsmittel: [],      // Schlüssel, Fahrzeuge, Geräte, Dienstkleidung
    kompetenzen: [],         // was jemand an einer bestimmten Sache darf
    belegung: {},            // "einheitId|datum|schicht" -> { patienten }
    aufgaben: [],            // vorbehaltene Tätigkeiten, § 4 PflBG und dergleichen
    fahrzeiten: {},          // "personId|datum" -> { lenkzeit, unterbrechungen[], ruhezeitDavor, kennzeichen }
    therapie: {},            // "einheitId|wocheMontag" -> { patienten, minuten{ gruppe: min } }
    aushang: [],             // Schwarzes Brett für alle
    einstempeln: {},         // "personId|datum" -> { start, ende, ortStart, ortEnde, abstand }
    notizen: {},             // "tag|JJJJ-MM-TT" oder "person|<id>" -> [{ id, text, von, zeit }]
    pakete: cfg.pakete || [],        // freigeschaltete Branchenpakete
    uebergaben: [],                  // Schichtübergaben (Pflege, Klinik)
    lohnarten: null,                 // null bedeutet Standardzuordnung
    genehmigungsstufen: null,        // null bedeutet Standardstufen
    ansichten: [],                   // gespeicherte Filter je Person
    wuensche: [],            // Wunsch- und Sperrdienste einzelner Personen
    einarbeitung: [],        // { personId, mentorId, von, bis, ziel }
    planstaende: {},         // "JJJJ-MM" -> Abbild der Abweichungen zum Freigabezeitpunkt
    briefing: { aktiv: true, uhrzeit: "06:00" },
  };
}

/* Die Demo für /api/bestand-anlegen: der Startbestand mit festen Kennungen
   in fester Reihenfolge. Der Server prüft genau diese Gestalt
   (server/lib/erstbefuellung.mjs, DEMO_KENNUNGEN). */
export const DEMO_KENNUNGEN = ["m-nordwacht", "m-lindenhof", "m-steinbach"];
export function demobestand() {
  const b = startbestand();
  return { ...b, mandanten: b.mandanten.map((m, i) => ({ ...m, id: DEMO_KENNUNGEN[i] })) };
}

/* § 34a GewO in der Demo (Betreiberentscheidung 12.12.2026): Der Demo-Sicherheitsdienst prüft wie jeder neue Betrieb.
   Erfundene Nachweise halten den Einstieg frei; zwei Testfälle sind absichtlich unvollständig und an der Person erklärt. */
export const DEMO_34A_TESTFALL = "Demo-Testfall § 34a:";
/** Was „Demo-Bestand anlegen“ übermittelt: demobestand() mit § 34a-Testnachweisen und einer synthetischen offenen Krankmeldung (25.02). */
export function demoAnlage() {
  const b = demobestand();
  return { ...b, mandanten: b.mandanten.map((m) => demoOffeneKrankmeldung(s34aBranche(m.branche) ? demoBewachung(m) : m)) };
}
function demoOffeneKrankmeldung(m) {
  const d0 = heute();
  const p = (m.personen || []).find((x) => x.rolle === "mitarbeiter" && !x.springer && x.imSchichtdienst !== false
    && !String(x.notiz || "").startsWith(DEMO_34A_TESTFALL)
    && (() => { const t = personTag(m, x, d0); return !t.abwesenheit && !!t.dienstId; })());
  if (!p) return m;
  const fall = { id: `km-demo-${m.id}`, personId: p.id, von: d0, bis: d0, status: "eingegangen",
    verlauf: [{ schritt: "eingegangen", von: p.id, rolle: "mitarbeiter", zeit: `${d0}T07:00:00.000Z` }] };
  return { ...m, krankmeldungen: [fall] };
}
function demoBewachung(m) {
  const e = s34aEinrichten(m, { seit: heute(), von: "anlage" });
  const qid = Object.fromEntries(e.qualifikationen.filter((q) => q.s34a).map((q) => [q.s34a, q.id]));
  const [ohne, nurUnterrichtung] = e.personen.filter((p) => p.rolle === "mitarbeiter" && !p.springer && p.funktion === "Fachkraft").slice(-2); // vom Ende: die ersten Beschäftigten bleiben frei einplanbar
  const nachweis = (id) => ({ qualId: id, ablauf: null, datei: null, vorhanden: true });
  const personen = e.personen.map((p) => {
    const testfall = p === ohne || p === nurUnterrichtung;
    const dazu = [qid.zuverlaessigkeit, ...(p === nurUnterrichtung ? [qid.unterrichtung] : [])];
    const bleibt = (id) => !(testfall && id === qid.sachkunde) && !dazu.includes(id);
    return { ...p,
      qualifikationen: [...p.qualifikationen.filter(bleibt), ...dazu],
      qualNachweise: [...p.qualNachweise.filter((n) => bleibt(n.qualId)), ...dazu.map(nachweis)],
      ...(p === ohne ? { notiz: `${DEMO_34A_TESTFALL} Unterrichtung oder Sachkunde fehlt absichtlich. Neue Bewachungsdienste werden abgewiesen, der Verwaltungsdienst bleibt möglich.` } : {}),
      ...(p === nurUnterrichtung ? { notiz: `${DEMO_34A_TESTFALL} nur Unterrichtung. Objektdienste sind möglich, die Citystreife (Sachkunde) wird abgewiesen.` } : {}) };
  });
  const art = (d) => (d.form === "ruf" ? "keine" : "bewachung");
  const muster = e.dienstarten[0];
  const zusatz = (id, name, start, ende, farbe, s34a) => ({ ...muster, id, name, kurz: id, start, ende, pause: dienstartPause(start, ende), farbe, s34a,
    mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} });
  return { ...e, personen, dienstarten: [...e.dienstarten.map((d) => ({ ...d, s34a: art(d) })),
    zusatz("CS", "Citystreife (öffentlicher Raum)", "10:00", "18:00", "#8A1C5B", "sachkunde"),
    zusatz("VW", "Verwaltungsdienst", "08:00", "16:00", "#4B5563", "keine")] };
}

export function startbestand() {
  const j = Number(heute().slice(0, 4));
  const mandanten = [
    baueMandant({ name: "Nordwacht Sicherheitsdienste GmbH", branche: "sicherheit", einheitLabel: "Schichtgruppe",
      land: "HE", tarif: "pro", status: "aktiv", seit: `${j}-02-01`, kontakt: "leitung@nordwacht.de",
      anschrift: "Hafenstraße 14\n60327 Frankfurt am Main", domain: "nordwacht.de", vorlage: "v5",
      standorte: [{ name: "Leitstelle Frankfurt", land: "HE", lat: 50.1109, lon: 8.6821, radius: 150 },
        { name: "Niederlassung Hannover", land: "NI", lat: 52.3759, lon: 9.7320, radius: 200 }],
      wochenstunden: 38, groesse: 16, ort: "Leitstelle", pool: 4, rufbereitschaft: true,
      pakete: ["sicherheit"],
      qualifikationen: [["Sachkunde §34a", "SK", null, true, true, true, "bund", "taetigkeit", "§ 34a Abs. 1a GewO"], ["Schichtleitung", "SL", null, false],
        ["Erste Hilfe", "EH", 24, true], ["Führungszeugnis", "FZ", 36, true]],
      mindest: { F: { mo_do: 7, fr: 7, sa: 7, so: 7 }, S: { mo_do: 7, fr: 7, sa: 7, so: 7 }, N: { mo_do: 6, fr: 7, sa: 7, so: 6 } },
      mindestQual: { F: { q1: 5, q2: 1 }, S: { q1: 5, q2: 1 }, N: { q1: 4, q2: 1 } },
      posten: { name: "Objektwache Tag", ort: "Objekt Nord", start: "06:00", ende: "16:00", n: 4 } }, 4711),
    baueMandant({ name: "Seniorenzentrum Lindenhof", branche: "pflege", einheitLabel: "Wohnbereich",
      land: "NW", tarif: "pro", status: "aktiv", seit: `${j}-04-15`, kontakt: "leitung@lindenhof.de",
      anschrift: "Lindenallee 3\n44135 Dortmund", domain: "lindenhof.de", vorlage: "v4",
      wochenstunden: 38.5, groesse: 13, ort: "Haupthaus", pool: 3, pakete: ["pflege"],
      qualifikationen: [["Pflegefachkraft", "PFK", null, true, true, false], ["Wohnbereichsleitung", "WBL", null, false],
        ["Betreuungskraft §43b", "BK", null, true], ["Erste Hilfe", "EH", 24, true],
        ["Hygieneschulung", "HYG", 12, true]],
      mindest: { F: { mo_do: 6, fr: 6, sa: 5, so: 5 }, S: { mo_do: 5, fr: 5, sa: 4, so: 4 }, N: { mo_do: 3, fr: 3, sa: 3, so: 3 } },
      mindestQual: { F: { q1: 3 }, S: { q1: 3 }, N: { q1: 2 } }, posten: null }, 1234),
    baueMandant({ name: "Steinbach Fertigung GmbH", branche: "produktion", einheitLabel: "Schichtgruppe",
      land: "BY", tarif: "basis", status: "test", seit: `${j}-07-10`, stichtag: `${j}-08-24`,
      kontakt: "personal@steinbach.de", anschrift: "Industriering 8\n86167 Augsburg", domain: "steinbach.de",
      vorlage: "v4", wochenstunden: 35, groesse: 11, ort: "Werk Ost", pool: 2, pakete: ["industrie"],
      qualifikationen: [["Anlagenführer", "AF", null, true, true, false], ["Staplerschein", "STA", 12, true, false, true, "betrieb", "taetigkeit", "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich"],
        ["Erste Hilfe", "EH", 24, true], ["Brandschutzhelfer", "BSH", 36, true]],
      mindest: { F: { mo_do: 5, fr: 5, sa: 4, so: 3 }, S: { mo_do: 5, fr: 5, sa: 4, so: 3 }, N: { mo_do: 4, fr: 4, sa: 3, so: 3 } },
      mindestQual: { F: { q1: 2 }, S: { q1: 2 }, N: { q1: 2 } }, posten: null }, 9876),
  ];
  return { version: BESTAND_VERSION, stand: 0, tarife: JSON.parse(JSON.stringify(STUFEN)), mandanten, rechnungen: [], protokoll: [],
    betreiber: { firma: "CENTRIC Software", anschrift: "Musterweg 1\n64839 Münster", ustId: "DE000000000",
      iban: "DE00 0000 0000 0000 0000 00", steuersatz: 19, zahlungsziel: 14 },
    session: null };
}

/* ==========================================================================
   SCHICHTMODELL-KATALOG
   Jede Vorlage ist rechnerisch geprüft: Deckung, Wochenarbeitszeit,
   Dienstserien, Nachtserien und Ruhezeiten. Die angegebenen Werte sind
   berechnet, nicht behauptet — der Katalog zeigt sie offen an, damit die
   Planung eine begründete Wahl treffen kann.

   Zwei Rotationsarten:
     Wochenversatz — jede Gruppe startet eine Woche später (klassisch)
     Tagesversatz  — jede Gruppe startet einen Tag später (Stufenmodell)
   ========================================================================== */

/** Dienstartvorlagen, aus denen die Modelle schöpfen. */
export const DIENST_VORLAGEN = {
  F:   { name: "Frühdienst",     kurz: "F",  start: "06:00", ende: "14:00", farbe: "#1D4ED8" },
  S:   { name: "Spätdienst",     kurz: "S",  start: "14:00", ende: "22:00", farbe: "#B03A0A" },
  N:   { name: "Nachtdienst",    kurz: "N",  start: "22:00", ende: "06:00", farbe: "#7C3AED" },
  F9:  { name: "Frühdienst",     kurz: "F",  start: "06:00", ende: "15:45", farbe: "#1D4ED8" },
  S9:  { name: "Spätdienst",     kurz: "S",  start: "13:45", ende: "23:30", farbe: "#B03A0A" },
  N9:  { name: "Nachtdienst",    kurz: "N",  start: "21:30", ende: "07:15", farbe: "#7C3AED" },
  T12: { name: "Tagdienst",      kurz: "T",  start: "06:00", ende: "18:00", farbe: "#1D4ED8" },
  N12: { name: "Nachtdienst",    kurz: "N",  start: "18:00", ende: "06:00", farbe: "#7C3AED" },
  V24: { name: "24-Stunden-Dienst", kurz: "V", start: "07:00", ende: "07:00", farbe: "#2C6B63" },
  Z:   { name: "Zwischendienst", kurz: "Z",  start: "09:00", ende: "17:00", farbe: "#446F0D" },
};

/**
 * branchen: für welche Bereiche die Vorlage typisch ist
 * vollkonti: false bedeutet, dass am Wochenende planmäßig nicht gearbeitet wird —
 *            dort sind fehlende Dienste keine Lücke, sondern Absicht
 * kennzahlen: berechnet, nicht geschätzt
 */
export const MODELLE = [
  {
    id: "zwei-woechentlich", name: "2-Schicht, wöchentlich wechselnd",
    kurz: "Früh und Spät im Wochenwechsel, Wochenende frei",
    beschreibung: "Der einfachste Fall: zwei Gruppen tauschen jede Woche zwischen Früh- und Spätdienst. Kein Nachtdienst, keine Wochenendarbeit.",
    branchen: ["produktion", "handel", "logistik", "gastronomie", "sonstiges", "reinigung"],
    gruppen: 2, versatzTage: 7, vollkonti: false, dienste: ["F", "S"],
    tage: ["F","F","F","F","F","-","-","S","S","S","S","S","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Betriebszeit etwa 06 bis 22 Uhr, Montag bis Freitag.",
  },
  {
    id: "drei-teilkonti", name: "3-Schicht teilkontinuierlich",
    kurz: "Rund um die Uhr, aber nur werktags",
    beschreibung: "Drei Gruppen decken Früh, Spät und Nacht von Montag bis Freitag ab. Am Wochenende steht der Betrieb.",
    branchen: ["produktion", "logistik", "sonstiges"],
    gruppen: 3, versatzTage: 7, vollkonti: false, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","F","-","-","S","S","S","S","S","-","-","N","N","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 40, serie: 5, nachtserie: 5, besetzung: "1 Gruppe je Dienst" },
    passt: "Durchgehende Fertigung werktags, Wochenende ruht.",
    hinweis: "Fünf Nachtdienste am Stück gelten arbeitswissenschaftlich als belastend. Drei bis vier sind empfohlen.",
  },
  {
    id: "vier-x-vier", name: "4x4 Vollkonti, klassisch",
    kurz: "Vier Gruppen, je vier Tage Früh, Spät, Nacht, frei",
    beschreibung: "Das verbreitetste Modell der Fertigungsindustrie. Vier Gruppen rotieren in Viererblöcken durch alle Dienste.",
    branchen: ["produktion", "logistik", "komplexe_wechselschicht", "leitstelle", "sonstiges"],
    gruppen: 4, versatzTage: 4, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","S","S","S","S","N","N","N","N","-","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 12, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "Anlagen, die nicht stillstehen dürfen.",
    hinweis: "Zwölf Diensttage am Stück. Das ist die bekannte Schwäche dieses Modells — die entzerrte Fassung behebt sie bei gleicher Wochenarbeitszeit.",
  },
  {
    id: "vier-x-vier-entzerrt", name: "4x4 Vollkonti, entzerrt",
    kurz: "Wie 4x4, aber mit Freitag nach jedem Block",
    beschreibung: "Gleiche Deckung und gleiche Wochenarbeitszeit wie das klassische 4x4, aber nach jedem Viererblock folgt ein freier Tag. Höchstens vier Dienste am Stück.",
    branchen: ["produktion", "logistik", "komplexe_wechselschicht", "leitstelle", "pflege", "ambulante_pflege", "klinik", "sicherheit", "werk_objektschutz", "sonstiges"],
    gruppen: 4, versatzTage: 4, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","F","-","S","S","S","S","-","N","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 4, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "Wie 4x4, wenn die Belastung durch lange Dienstserien vermieden werden soll.",
    empfohlen: true,
  },
  {
    id: "panama", name: "Panama, 2-2-3 mit 12-Stunden-Diensten",
    kurz: "Zwei an, zwei frei, drei an — jedes zweite Wochenende ganz frei",
    beschreibung: "Vier Gruppen, zwölfstündige Tag- und Nachtdienste. Zwei Gruppen sind täglich im Einsatz. Jede Gruppe hat jedes zweite Wochenende vollständig frei.",
    branchen: ["produktion", "sicherheit", "werk_objektschutz", "komplexe_wechselschicht", "leitstelle", "rettung", "sonstiges", "feuerwehr"],
    gruppen: 4, versatzTage: 7, vollkonti: true, dienste: ["T12", "N12"],
    tage: ["T12","T12","-","-","T12","T12","T12","-","-","T12","T12","-","-","-",
           "N12","N12","-","-","N12","N12","N12","-","-","N12","N12","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 3, nachtserie: 3, besetzung: "1 Gruppe je Dienst" },
    passt: "Wenn lange Freiblöcke wichtiger sind als kurze Dienste.",
    hinweis: "Zwölfstündige Dienste sind nach dem Arbeitszeitgesetz nur zulässig, wenn im Schnitt über sechs Monate acht Stunden je Werktag nicht überschritten werden oder erhebliche Bereitschaftsanteile vorliegen.",
  },
  {
    id: "fuenf-schicht", name: "5-Schicht Vollkonti, 9,75 Stunden",
    kurz: "Fünf Gruppen, keine Einzeldienste, viele freie Wochenenden",
    beschreibung: "Fünf Gruppen mit leicht verlängerten Diensten. Höchstens vier Dienste und vier Nächte am Stück, keine isolierten Diensttage.",
    branchen: ["sicherheit", "werk_objektschutz", "komplexe_wechselschicht", "behoerde", "leitstelle", "klinik", "rettung", "sonstiges", "feuerwehr"],
    gruppen: 5, versatzTage: 7, vollkonti: true, dienste: ["F9", "S9", "N9"],
    tage: ["-","N9","N9","N9","N9","-","-","-","S9","S9","S9","-","N9","N9",
           "N9","-","-","-","S9","S9","S9","S9","-","-","F9","F9","-","-",
           "F9","F9","F9","-","-","F9","F9"],
    kennzahlen: { wochenstunden: 40.95, serie: 4, nachtserie: 4, besetzung: "1 Gruppe je Dienst" },
    passt: "41-Stunden-Woche im Vollkontibetrieb, etwa im öffentlichen Dienst.",
    empfohlen: true,
  },
  {
    id: "stufe-8", name: "Stufenmodell F F S S N N frei frei",
    kurz: "Acht Gruppen im Tagesversatz, immer zwei je Dienst",
    beschreibung: "Jede Gruppe startet einen Tag später als die vorherige. Dadurch sind an jedem Tag genau zwei Gruppen je Dienstart im Einsatz — die Besetzung ist besonders gleichmäßig.",
    branchen: ["pflege", "klinik", "rettung", "leitstelle", "sonstiges", "feuerwehr"],
    gruppen: 8, versatzTage: 1, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","S","S","N","N","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 6, nachtserie: 2, besetzung: "2 Gruppen je Dienst" },
    passt: "Größere Stationen und Wachen mit mehr als 30 Personen.",
    empfohlen: true,
  },
  {
    id: "stufe-11", name: "Stufenmodell drei Tage je Dienst",
    kurz: "Elf Gruppen im Tagesversatz, immer drei je Dienst",
    beschreibung: "Wie das achtstufige Modell, aber mit drei Tagen je Dienstart und drei Gruppen gleichzeitig je Dienst.",
    branchen: ["klinik", "pflege", "leitstelle", "sonstiges"],
    gruppen: 11, versatzTage: 1, vollkonti: true, dienste: ["F", "S", "N"],
    tage: ["F","F","F","S","S","S","N","N","N","-","-"],
    kennzahlen: { wochenstunden: 45.8, serie: 9, nachtserie: 3, besetzung: "3 Gruppen je Dienst" },
    passt: "Große Einheiten mit hohem Grundbedarf.",
    hinweis: "45,8 Wochenstunden liegen über jedem üblichen Vertrag. Ohne Teilzeitanteile oder zusätzliche Freischichten ist das Modell so nicht einsetzbar.",
  },
  {
    id: "24-72", name: "24-Stunden-Dienst mit 72 Stunden frei",
    kurz: "Ein voller Tag Dienst, drei Tage frei",
    beschreibung: "Vier Gruppen im Tagesversatz. Klassisch bei Feuerwehr und Rettungsdienst, wo erhebliche Teile Bereitschaft sind.",
    branchen: ["rettung", "sicherheit", "behoerde", "sonstiges", "feuerwehr"],
    gruppen: 4, versatzTage: 1, vollkonti: true, dienste: ["V24"],
    tage: ["V24","-","-","-"],
    kennzahlen: { wochenstunden: 42, serie: 1, nachtserie: 0, besetzung: "1 Gruppe je Dienst" },
    passt: "Wachdienste mit hohem Bereitschaftsanteil.",
    hinweis: "24-Stunden-Dienste setzen eine Regelung nach § 7 Arbeitszeitgesetz voraus und sind nur bei erheblichem Bereitschaftsanteil zulässig.",
  },
];

export const modellFuerBranche = (b) => MODELLE.filter((m) => m.branchen.includes(b));

/** Rechnet ein Modell durch — dieselbe Prüfung wie im laufenden Betrieb. */
export function modellPruefen(modell) {
  /* WP-19 B-K2: eine Rechnung — die Kennzahlen kommen aus dem Modul (kontiKennzahlen); hier nur die Form der Vorlagen-Ansicht. */
  const k = kontiKennzahlen(modell, DIENST_VORLAGEN);
  return { len: k.zyklus, wochenstunden: k.wochenstunden, dienste: modell.tage.filter((t) => t && t !== "-").length, luecken: k.luecken,
    maxSerie: k.maxSerie, maxNacht: k.maxNacht, ruhe: k.ruheUnter11, einzel: k.einzel, mind: k.mindestJeDienst, proTag: k.proTag };
}














/* --------------------------------------------------------------------------
   § 3 ArbZG — AUSGLEICHSZEITRAUM

   Die Lücke, die der Prüfung fehlte: Acht Stunden werktäglich, verlängerbar
   auf zehn, wenn im Durchschnitt von 24 Wochen acht nicht überschritten
   werden. Bis hierher prüfte die Anwendung die Tagesgrenze und ein
   Stundenkonto gegen eine frei gesetzte Schwelle — beides sagt nichts über
   den gesetzlichen Ausgleich. Ein Plan konnte Woche für Woche zulässig
   aussehen und den Zeitraum trotzdem reißen.

   Gerechnet wird über die tatsächlich geleisteten Stunden je Tag; die Regel
   selbst steht in src/regelwerk.js und ist dort geprüft.
   -------------------------------------------------------------------------- */
export function ausgleichPruefen(m, p, bis) {
  const ausglWochen = ausgleichWochenWirksam((m.einstellungen || {}).ausgleichWochen);
  if (!istVerfuegbar(m, p, { von: addDays(bis, -(ausglWochen * 7 - 1)), bis })) return { nichtVerfuegbar: true, eingehalten: null };
  /* Ein abgeschlossener Monat im Zeitraum ohne Freeze dieser Person (N3): nicht bewertbar statt 0 h. */
  for (let ym = addDays(bis, -(ausglWochen * 7 - 1)).slice(0, 7); ym <= bis.slice(0, 7); ym = addDays(`${ym}-01`, 32).slice(0, 7))
    if (abschlussLuecke(m, p, ym)) return { nichtVerfuegbar: true, eingehalten: null, abschlussLuecke: true };
  return memo(m, `ausgl|${p.id}|${bis}`, () => {
    const wochen = ausgleichWochenWirksam((m.einstellungen || {}).ausgleichWochen);
    const stundenAmTag = (d) => {
      const t = istTag(m, p, d);                       // abgeschlossener Monat: eingefroren (WP-16, H1)
      if (t.abwesenheit || !t.da) return 0;
      return t.idn.std;
    };
    return ausgleichszeitraum(stundenAmTag, bis, { wochen, grenze: DURCHSCHNITT_TAG });
  });
}



/** Erster Tag des Ausgleichszeitraums, der am Tag `bis` endet. */
export function ausgleichVon(m, bis) {
  return addDays(bis, -(ausgleichWochenWirksam((m.einstellungen || {}).ausgleichWochen) * 7 - 1));
}

/** Wer im Ausgleichszeitraum bis `bis` an irgendeinem Tag beschäftigt war (Folgeauftrag zu Befund 3/4: auch wer im Zeitraum
 *  ausgetreten ist — seine Stunden im Zeitraum sind zu bewerten). */
export const aktiveImAusgleich = (m, bis) => aktiveImZeitraum(m, ausgleichVon(m, bis), bis);

/** W203 (A-7, KONZEPT-ARBEITSZEIT-AUSNAHMEN E-A4): der Ausgleich nach § 3 ArbZG je Person — überschritten (größter
 *  Überhang zuerst), nicht bewertbar (mit Grund; nie „eingehalten“) und eingehalten. Keine eigene Rechnung: ausgleichPruefen. */
export function ausgleichListe(m, bis) {
  const ueberschritten = [], nichtBewertbar = [], eingehalten = [];
  for (const p of aktiveImAusgleich(m, bis)) {
    const e = ausgleichPruefen(m, p, bis);
    if (e.nichtVerfuegbar) nichtBewertbar.push({ person: p, ...e,
      grund: e.abschlussLuecke ? "Monat ohne Abschluss im Zeitraum" : "keine Ist-Daten in deiner Sicht" });
    else if (!e.eingehalten) ueberschritten.push({ person: p, ...e });
    else eingehalten.push({ person: p, ...e });
  }
  const name = (a, b) => `${a.person.nachname}|${a.person.vorname}`.localeCompare(`${b.person.nachname}|${b.person.vorname}`, "de");
  return { ueberschritten: ueberschritten.sort((a, b) => b.ueberhang - a.ueberhang), nichtBewertbar: nichtBewertbar.sort(name),
    eingehalten: eingehalten.sort(name) };
}

/** Alle Personen, deren Ausgleichszeitraum gerissen ist. */
export function ausgleichVerstoesse(m, bis) {
  const aus = [];
  for (const p of aktiveImAusgleich(m, bis)) {
    const e = ausgleichPruefen(m, p, bis);
    if (e.nichtVerfuegbar) continue;
    if (!e.eingehalten) aus.push({ person: p, ...e });
  }
  return aus.sort((a, b) => b.ueberhang - a.ueberhang);
}

/** Hat die Einheit eine Folge, nach der ein Urlaubstag zählen kann (dieselben Bedingungen wie einheitDienst)? */
const einheitDienstMoeglich = (m, eid) => {
  const e = (m.einheiten || []).find((x) => x.id === eid);
  return !!e && !e.pool && !!(m.zyklus && m.zyklus.tage && m.zyklus.tage.length) && typeof m.anker === "string";
};
/** Gezählte Urlaubstage einer Person im Jahr (Urlaubskonto und Urlaubsfristen); `krank`: gezählte Tage mit zugleich
    eingetragener Krankheit (§ 9 BUrlG prüft urlaubsfristen.mjs); `ungezaehlt`: nicht bewertbare Werktage. */
function urlaubsverbrauch(m, p, jahr) {
  return memo(m, `urlv|${p.id}|${jahr}`, () => {
    let genommen = 0, verteilungOffen = 0; const zeilen = [], ungezaehlt = new Set();
    const gezaehlt = new Set();   // Überschneiden sich zwei Urlaube, kostet der Kalendertag nur einen Urlaubstag.
    for (const a of absIdx(m).get(p.id) || []) {
      if (!abwArt(a.art).urlaub) continue;
      let tage = 0;
      for (let d = a.von; d <= a.bis; d = addDays(d, 1)) {
        if (d.slice(0, 4) !== String(jahr) || gezaehlt.has(d) || feiertagFuer(m, d, p) || !imDienst(p, d)) continue;
        /* IMP-6 Planwirkung (Vorgabe aus): bei AN zählt der Tag nach dem Modell der Person (Lücke: kein Urlaubstag); aus wie bisher. */
        const eid = einheitAm(p, d);
        const nachFolge = () => !!schichtfolgeAm(m, p, d, () => eid && einheitDienst(m, eid, d));
        /* Entscheidung 2026-12-12 Nr. 2: Ein Urlaubstag nur, wo ohne Urlaub Arbeitspflicht bestanden hätte — sofern sie
           hinterlegt ist (Arbeitszeitverteilung). Abgeschlossene Monate zählen nach der beim Abschluss festgehaltenen
           Verteilung (az) — der Abschluss ändert den Stand nicht; ohne sie (Altabschluss) wie bisher nach der Folge.
           Ohne Schichtfolge und ohne Verteilung: wie bisher, die so vorläufig gezählten Tage gekennzeichnet (verteilungOffen). */
        let zaehlt;
        const zu = !!freezeStatus(m, d.slice(0, 7));
        const fm = zu ? (m.istEingefroren || {})[`${p.id}|${d.slice(0, 7)}`] : null;
        const v = azvTag(zu ? { arbeitszeitverteilung: fm ? fm.az : null } : p, d);
        /* Nur freie Folge mit Verteilung: im abgeschlossenen Monat nur, wenn der Abschluss den Tag schon so festhielt (gs). */
        const fz = zu ? eingefrorenerTag(m, p, d) : null;
        if (zu && !ohneSchichtfolge(m, p, d, eid) ? !!v && typeof (fz && fz.gs) === "number" : verteilungStattFolge(m, p, d, eid)) {
          if (v) zaehlt = v.arbeitstag;
          else { zaehlt = nachFolge(); if (zaehlt && !zu) verteilungOffen++; }   // vorläufig gezählt
        } else zaehlt = nachFolge() && (!v || v.arbeitstag);
        /* Entscheidung 2026-12-12 Nr. 1 (nie still 0): Ohne jede Folge (Betrieb ohne Schichtfolge, ohne Einheit, Pool) und
           ohne Verteilung ist der Verbrauch nicht bewertbar — nichts unterstellt, aber die Werktage werden genannt. */
        if (!zaehlt && !v && !zu && dow(d) < 5 && (!eid || !einheitDienstMoeglich(m, eid))) ungezaehlt.add(d);
        if (zaehlt) { tage++; gezaehlt.add(d); }
      }
      genommen += tage; zeilen.push({ ...a, tage });
    }
    const krankListe = (absIdx(m).get(p.id) || []).filter((a) => a.art === "krank");
    const daten = [...gezaehlt].sort();
    const krank = daten.filter((d) => krankListe.some((a) => a.von <= d && a.bis >= d));
    return { genommen, verteilungOffen, zeilen, daten, krank, ungezaehlt };
  });
}

/**
 * Würde die Person am Tag arbeiten (Voraussetzung für einen halben Urlaubstag)? "arbeit": Dienst im Plan oder Arbeitstag der
 * Verteilung; "frei": kein Dienst, auch Sonn- und Feiertag ohne Dienst; "offen": aus Plan und Verteilung nicht bestimmbar.
 */
export function halbtagLage(m, p, d) {
  const t = personTag(m, p, d);
  if (t.quelle === "extern" || t.abwesenheit) return "frei";
  if (t.abweichung !== null) return t.dienstId ? "arbeit" : "frei";
  const v = azvTag(p, d);
  if (verteilungStattFolge(m, p, d, einheitAm(p, d))) {
    if (feiertagFuer(m, d, p) || dow(d) === 6) return "frei";
    return v ? (v.arbeitstag ? "arbeit" : "frei") : "offen";
  }
  if (t.dienstId) return v && !v.arbeitstag ? "offen" : "arbeit";
  return feiertagFuer(m, d, p) || dow(d) === 6 || (m.zyklus && m.zyklus.tage || []).some((x) => x && x !== "-") ? "frei" : "offen";
}

/** Neutraler Vermerk, wenn das Urlaubskonto für die Sitzung nicht rechenbar ist (Sicht der Planung, urlaubskonto.mjs). */
export const URLAUB_BEI_LEITUNG = "Urlaubskonto liegt bei der Leitung";

/**
 * Urlaubsfristen einer Person (urlaubsfristen.mjs) — null, wenn der Betrieb keine Fristen führt.
 * @param {any} m @param {any} p @param {string} stichtag @param {number} [bisJahr]
 */
export function urlaubsfristen(m, p, stichtag, bisJahr) {
  const e = urlaubsfristenEinstellung(m);
  if (!e || !p) return null;
  const bis = Math.max(e.ab, Number(String(stichtag).slice(0, 4)), Number(bisJahr) || 0);
  return memo(m, `urlf|${p.id}|${stichtag}|${bis}`, () => {
    const ansprueche = {}, arbeitstage = {}, verbrauch = [], krankImUrlaub = [];
    /* Liegt das Bezugsjahr des bisherigen Urlaubsübertrags vor dem ersten Fristenjahr, schreibt die Rechnung ihn mit den Jahren dazwischen fort. */
    const von = Number.isInteger(e.altbestandJahr) && e.altbestandJahr < e.ab ? e.altbestandJahr : e.ab;
    for (let j = von; j <= bis; j++) {
      ansprueche[j] = anspruchImJahr(p, j);
      const vs = anspruchVorschlag(m, p, j);
      arbeitstage[j] = vs && !vs.wechsel ? vs.tage : null;
      const v = urlaubsverbrauch(m, p, j);
      for (const d of v.daten) verbrauch.push({ datum: d, tage: 1 });
      krankImUrlaub.push(...v.krank);
    }
    const konto = m[URLAUBSKONTEN_FELD] && m[URLAUBSKONTEN_FELD][p.id];
    /* Konto liegt bei der Leitung (Sicht der Planung, urlaubskonto.mjs): keine Zahlen, keine Fristen — nie falsche Werte. */
    if (konto && konto.beiLeitung === true) return { beiLeitung: true, vermerk: URLAUB_BEI_LEITUNG };
    return urlaubsfristenRechnen({ einstellung: e, stichtag, bisJahr: bis, ansprueche, verbrauch, krankImUrlaub, arbeitstage,
      altbestand: typeof p.urlaubsuebertrag === "number" ? p.urlaubsuebertrag : 0, eintritt: p.eintritt || null, austritt: p.austritt || null,
      unterbrechungen: luecken(p), ereignisse: konto && Array.isArray(konto.ereignisse) ? konto.ereignisse : [] });
  });
}

export function urlaubskonto(m, p, jahr) {
  return memo(m, `url|${p.id}|${jahr}`, () => {
    const { genommen, verteilungOffen, zeilen, ungezaehlt } = urlaubsverbrauch(m, p, jahr);
    /* WP-27: Ohne Kontoangaben (Betriebsrat) kein Anspruch — nicht NaN. */
    /* Ein Jahr ganz zwischen zwei Beschäftigungen hat keinen Anspruch. */
    const basis = lueckeUeber(p, `${jahr}-01-01`, `${jahr}-12-31`) ? 0 : anspruchImJahr(p, jahr);   // übernommener Jahresanspruch, sonst der hinterlegte
    const frueher = urlaubAusFruehererZeit(p, jahr);
    /* Urlaubsfristen (Betreiberauftrag 13.12.): ab dem ersten Fristenjahr ist der Übertrag abgeleitet (Rest des Vorjahres),
       der bisherige Urlaubsübertrag zählt nur einmal als Anfangsbestand; Rest mit Korrekturen, § 9 und festgestelltem Verfall. */
    const ef = urlaubsfristenEinstellung(m);
    const uf = ef && jahr >= ef.ab ? urlaubsfristen(m, p, `${jahr}-01-01`, jahr) : null;
    if (uf && uf.beiLeitung) return { anspruch: null, genommen, rest: null, zeilen, beiLeitung: true, vermerk: URLAUB_BEI_LEITUNG };
    const uj = uf && uf.jahre[jahr];
    const genommenMitHalben = uj && uj.halbeTage ? genommen + uj.halbeTage : genommen;
    /* Bei Fristenführung gilt stets Anspruch − genommen = Rest: auch später erfasste Korrekturen zu Vorjahren stehen im
       Übertrag (alles außer Anspruch und Nachträgen des Jahres selbst), und nach dem Austritt entsteht kein neuer Anspruch. */
    const anspruch = basis === null ? null : uj ? Math.round((uj.rest + genommenMitHalben) * 100) / 100 : basis + (frueher.uebertrag === null ? p.urlaubsuebertrag || 0 : 0);
    /* Wiedereintritt: Was aus der früheren Beschäftigung nicht gilt, steht am Konto zur Prüfung. */
    const pruefen = [
      frueher.uebertrag !== null && `Übertrag ${frueher.uebertrag} Tage aus früherer Beschäftigung nicht angerechnet`,
      frueher.anspruch !== null && `übernommener Jahresanspruch ${frueher.anspruch} Tage aus früherer Beschäftigung gilt nicht`,
    ].filter(Boolean);
    /* Vorbelegung nach Arbeitstagen nur als Vorschlag — der gespeicherte Anspruch bleibt (Entscheidung Nr. 2). */
    const vs = anspruchVorschlag(m, p, jahr);
    return { anspruch, genommen: genommenMitHalben, rest: anspruch === null ? null : uj ? uj.rest : anspruch - genommen, zeilen,
      ...(uj ? { uebertrag: anspruch === null ? uj.uebertrag : Math.round((anspruch - uj.anspruch - uj.nachtraege) * 100) / 100 } : {}),
      ...(verteilungOffen ? { verteilungOffen } : {}), ...(ungezaehlt.size ? { verteilungUngezaehlt: ungezaehlt.size } : {}), ...(vs ? { anspruchVorschlag: vs.anspruch, arbeitstageWechsel: vs.wechsel } : {}), ...(pruefen.length ? { pruefen } : {}) };
  });
}

/* ==========================================================================
   RECHTSGRUNDLAGE JE BEFUNDART

   Ein Befund sagte bisher, *was* nicht stimmt, aber nie, *woraus* das folgt.
   Für die Planung macht das den Unterschied zwischen einer Meinung der
   Software und einer Vorschrift: „Ruhezeit unterschritten" lässt sich
   wegklicken, „§ 5 Abs. 1 ArbZG" nicht.

   Die Angabe ist bewusst knapp — Paragraf und Gesetz, dazu ein Halbsatz,
   was dort steht. Wer mehr braucht, findet den Volltext bei
   gesetze-im-internet.de; ihn hier einzubetten wäre Ballast und würde beim
   nächsten Änderungsgesetz falsch.

   Die Schutzvorschriften fehlen in dieser Tabelle mit Absicht: Bei ihnen
   liefert schutzBefunde() in src/regelwerk.js die Fundstelle je Befund mit,
   weil sie dort je nach Merkmal verschieden ist.
   ========================================================================== */
/* Die Tabelle steht im Regelregister (src/regelregister.js), je Eintrag mit
   Regelkennung, Prüfstatus und Gültigkeit. Hier wird sie nur gelesen: Gleiche
   Schlüssel, gleicher Wortlaut wie vorher. */
export const RECHTSQUELLE = rechtsquelleTabelle();

/**
 * Fundstelle zu einem Befund samt der Kennung der Regel aus dem Regelregister,
 * soweit der Befund einer Regel zugeordnet ist (Feld `regelId`).
 */
export function rechtsquelle(b) {
  const q = rechtsquelleDirekt(b);
  const regelId = regelIdFuerBefund(b);
  return q && regelId ? { ...q, regelId } : q;
}

/** Fundstelle zu einem Befund — bei Schutzvorschriften aus dem Befund selbst. */
export function rechtsquelleDirekt(b) {
  if (!b) return null;
  /* Einsatzregeln ohne Rohdaten (S1): keine Fundstelle — sie verriete den Grund. */
  if (b.neutral) return null;
  if (b.art === "ruhezeit" && String(b.ref || "").includes("jarbschg13")) {
    return { norm: "JArbSchG § 13", satz: "Ununterbrochene Freizeit von mindestens 12 Stunden für Jugendliche (harte Sperre)." };
  }
  if (b.art === "schutz") {
    if (String(b.ref || "").includes("jarbschg13")) {
      return { norm: "JArbSchG § 13", satz: "Ununterbrochene Freizeit von mindestens 12 Stunden für Jugendliche (harte Sperre)." };
    }
    return { norm: String(b.titel || "").split(" — ")[0], satz: null };
  }
  /* Bei einer Sperre steht die Grundlage an der Qualifikation, nicht in
     der festen Tabelle — was dort gilt, hat der Betrieb hinterlegt, und
     es ist je nach Land, Tarif und Tätigkeit ein anderes. */
  if (b.quelle) {
    const e = EBENEN[b.ebene] || EBENEN.betrieb;
    return { norm: b.quelle, satz: e.satz, betrieblich: !e.gesetzlich };
  }
  return RECHTSQUELLE[b.art] || null;
}



/* Befunde, die auf Personendaten beruhen, die der Server Beschäftigten und
   dem Betriebsrat nicht ausliefert (server/lib/sicht.mjs): Mutterschutz,
   Schwerbehinderung, Geburtsdatum, arbeitsmedizinische Vorsorge und
   Einschränkungen. Aus den gekürzten Daten entstünden falsche Befunde mit
   Namen — etwa „Untersuchung anzubieten“ für jede Kollegin im Nachtdienst,
   weil das Datum der letzten Untersuchung fehlt. Wer plan.edit.unit hat,
   bekommt den Betrieb vollständig und sieht sie wie bisher. */
export const BEFUNDE_AUS_PERSONENDATEN = ["schutz", "vorsorge", "einschraenkung"];
/* Seit Commit 1e.1 bekommt auch die Schichtverantwortung Personen anderer
   Bereiche gekürzt (sichtbereich "fremd", siehe server/lib/sicht.mjs). Für
   diese Personen fehlen die Merkmale; ihre Befunde wären falsch. */
export const personFremd = (m, pid) => { const p = (m.personen || []).find((x) => x.id === pid); return !!p && p.sichtbereich === "fremd"; };
export function befundeFuer(sitz, befunde) {
  if (darf(sitz, "plan.edit.unit"))
    return befunde.filter((b) => !(BEFUNDE_AUS_PERSONENDATEN.includes(b.art) && personFremd(sitz.mandant, b.personId)));
  return befunde.filter((b) => !BEFUNDE_AUS_PERSONENDATEN.includes(b.art));
}
/** Konten einer Person: mit account.view.all — außer für Personen, deren
    Kontodaten die Sicht nicht enthält (fremder Bereich, Springer-Pool). */
export const kontoSichtbar = (sitz, p) => sitz.person.id === p.id
  || (darf(sitz, "account.view.all") && p.sichtbereich !== "fremd" && p.sichtbereich !== "pool");
/** Der Betrieb für Ausgaben mit Zeilen oder Summen je Person: nur Personen, deren Kontodaten die Sicht enthält
    (kontoSichtbar, wie die Tabelle der Abrechnungsdaten), ohne die Ist-Einträge der übrigen (Schlüssel „Person|…“;
    ein abgeschlossener Monat rechnet aus istEingefroren). Fällt niemand weg, derselbe Gegenstand. */
export function betriebMitKonten(sitz, m) {
  const personen = m.personen.filter((p) => kontoSichtbar(sitz, p));
  if (personen.length === m.personen.length) return m;
  const weg = new Set(m.personen.filter((p) => !kontoSichtbar(sitz, p)).map((p) => String(p.id)));
  const aus = { ...m, personen };
  for (const feld of ["erfassung", "einstempeln", "istEingefroren"]) {
    if (m[feld]) aus[feld] = Object.fromEntries(Object.entries(m[feld]).filter(([k]) => !weg.has(k.split("|")[0])));
  }
  return aus;
}
export function simulation(m) {
  return memo(m, "sim", () => {
    const len = zyklusLaenge(m);
    const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
    let std = 0, dienste = 0;
    for (const id of m.zyklus.tage) if (id && id !== "-" && map[id]) { std += dauer(map[id]); dienste++; }
    /* Geteilt durch die Zyklustage, nicht durch `zyklus.wochen`: Ein Zyklus über 16 Tage ist dort auf 3 Wochen aufgerundet. */
    const wochenstunden = len ? Math.round(std * 7 / len * 100) / 100 : 0;
    const deckung = [];
    for (let i = 0; i < len; i++) {
      const z = {};
      for (const e of m.einheiten) {
        if (e.pool) continue;                       // Springer fahren keine Rotation
        const idx = (((i + versatzTageVon(e)) % len) + len) % len;
        const id = m.zyklus.tage[idx]; if (id && id !== "-") z[id] = (z[id] || 0) + 1; }
      deckung.push(z);
    }
    const luecken = m.dienstarten
      .filter((d) => !d.posten && mindestSumme(d) > 0)
      .map((d) => ({ da: d, tage: deckung.filter((z) => !z[d.id]).length })).filter((x) => x.tage > 0);
    const t = m.zyklus.tage; let maxFolge = 0, lauf = 0, maxNacht = 0, nl = 0, einzel = 0; const konflikte = [];
    for (let i = 0; i < len; i++) {
      const c = t[i], nx = t[(i + 1) % len], pv = t[(i - 1 + len) % len];
      if (c && c !== "-") {
        lauf++; maxFolge = Math.max(maxFolge, lauf);
        if (map[c] && nachtAnteil(map[c], m.einstellungen) >= nachtschwelle(m.einstellungen)) {
          nl++; maxNacht = Math.max(maxNacht, nl); } else nl = 0;
        if ((!pv || pv === "-") && (!nx || nx === "-")) einzel++;
        if (nx && nx !== "-" && map[c] && map[nx]) {
          const e1 = arbeitsEnde("2024-01-01", map[c]); const [s2] = fenster("2024-01-02", map[nx]);
          const ruhe = (s2 - e1) / 60;
          if (ruhe < ruhezeitWirksam((m.einstellungen || {}).ruhezeit)) konflikte.push({ von: c, nach: nx, ruhe: Math.round(ruhe * 10) / 10, tag: i });
        }
      } else { lauf = 0; nl = 0; }
    }
    return { wochenstunden, dienste, deckung, luecken, len, maxFolge, maxNacht, einzel, konflikte };
  });
}

export const darfEinheit = (s, eid) => darf(s, "plan.edit.all") || darf(s, "plan.edit.unit", eid);
/* Mitteilungen an Personen außerhalb des eigenen Bereichs nimmt der Server
   von der Schichtverantwortung nicht an (rechte.mjs, einheitZusammen) —
   dieselbe Bestimmung des eigenen Bereichs wie dort (eigeneEinheit). */
export const anBereichErlaubt = (s, p) => darf(s, "plan.edit.all") || !p || p.id === s.person.id
  || einheitAm(p, heute()) === (s.person.bereich && s.person.bereich !== "ALLE" ? s.person.bereich : einheitAm(s.person, heute()));
export const darfEntscheiden = (s, eid) => darf(s, "req.approve.all") || darf(s, "req.approve.unit", eid);
/* Dienstbuch und Übergaben tragen eine Einheit (Commit C2). Die
   Schichtverantwortung schreibt immer für ihre eigene — der Server setzt sie
   ohnehin; Planung und Leitung (plan.edit.all) wählen eine Einheit oder
   „betriebsweit" (null). */
export const eigeneEinheitVon = (s) => (s.person.bereich && s.person.bereich !== "ALLE" ? s.person.bereich : einheitAm(s.person, heute()));
export const waehltEinheit = (s) => darf(s, "plan.edit.all");
export const einheitName = (m, eid) => (eid ? ((m.einheiten || []).find((e) => e.id === eid) || {}).name || eid : "betriebsweit");

/* ------------------------------ Preisrechnung ----------------------------- */
/** Zählt Zugänge aus dem laufenden Personalbestand — daher automatisch aktuell. */
export function zugaenge(m) {
  const z = {}; for (const r of ROLLEN) if (!r.extern) z[r.id] = 0;
  for (const p of m.personen) {
    if (p.status === "gesperrt" || p.austritt) continue;
    if (z[p.rolle] === undefined) z[p.rolle] = 0;
    z[p.rolle]++;
  }
  return z;
}
/**
 * Gezählte Planer-Zugänge am Stichtag (kanonische Regel über server/lib/planer-zaehlung.mjs):
 * Ab Preisversion 2026-12-19 ist der 1. aktive planungsberechtigte Betriebsleiter kostenlos und
 * zählt nicht; jeder weitere Betriebsleiter, jeder reguläre Planer und jeder SUB-Planer mit eigenen
 * Planungsrechten zählt +1 (dedupliziert je natürlicher Person). Historische Versionen ohne
 * `kostenloseBetriebsleiter` bleiben ohne Rückwirkung bei regulären Planern.
 */
export function planerZugaenge(m, stichtag = heute()) {
  const monat = typeof stichtag === "string" && stichtag.length >= 7 ? stichtag.slice(0, 7) : heute().slice(0, 7);
  try {
    const versionId = preisversionImMonat(m, monat);
    const tarifObj = tarifVon(preisversion(versionId), tarifImMonat(m, monat));
    return planerEingabenFuerTarif(m, tarifObj, stichtag).gezaehltePlaner;
  } catch {
    return planerZugaengeZaehlen(m, stichtag, { kostenloseBetriebsleiter: 1 }).gezaehltePlaner;
  }
}

/**
 * Monatspreis eines Mandanten.
 *
 * Drei Bausteine: die Grundgebühr der gebuchten Stufe, ein Aufpreis je
 * Planer-Zugang über deren Kontingent, ein Aufpreis je Standort über
 * deren Kontingent — gestaffelt nach der Größe dieses einzelnen
 * zusätzlichen Standorts, nicht nach der Personenzahl des Betriebs.
 * Näher begründet in `standorte.js`.
 */
function einmaligSumme(rechnung) {
  if (!rechnung || !Array.isArray(rechnung.posten)) return 0;
  return Math.round(rechnung.posten.filter((x) => x && x.einmalig === true)
    .reduce((a, x) => a + Math.max(0, Number(x.betrag) || 0), 0) * 100) / 100;
}

function zusatzRechnungsEingaben(m, monat, optionen) {
  const o = optionen && typeof optionen === "object" && !Array.isArray(optionen) ? optionen : {};
  const pg = m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object" && !Array.isArray(m.preisgestaltung)
    ? m.preisgestaltung : {};
  const addons = Array.isArray(o.addons) ? o.addons : (Array.isArray(pg.addons) ? pg.addons : undefined);
  const support = o.support !== undefined ? o.support : (pg.support !== undefined ? pg.support : undefined);
  const einmaligRoh = Array.isArray(o.einmalig) ? o.einmalig : (Array.isArray(pg.einmalig) ? pg.einmalig : undefined);
  const einmalig = einmaligRoh
    ? einmaligRoh.filter((x) => x && typeof x === "object" && !Array.isArray(x)
      && (x.monat === undefined || x.monat === null || x.monat === monat))
    : undefined;
  /* Serververtrauter Override-Kanal: `optionen.creditNachbuchungen` darf ausschließlich aus bereits
     zustimmungsgeprüftem Server-/Betreiberkontext stammen (nie ungeprüft vom Client); trägt ein Eintrag
     dennoch ein Feld `zustimmung`, wird es fail-closed geprüft. Bestandsdaten laufen nur über
     `intelligenceRechnungsEingaben` (strenge Zustimmungsprüfung). */
  const creditNachbuchungen = Array.isArray(o.creditNachbuchungen)
    ? o.creditNachbuchungen.filter((x) => x && typeof x === "object" && !Array.isArray(x)
      && (!Object.hasOwn(x, "zustimmung") || zustimmungGueltig(x.zustimmung, monat)))
    : undefined;
  /* Override darf ausschließlich vom vertrauenswürdigen Aufrufer (optionen.kundenOverride) kommen,
     niemals aus m / m.preisgestaltung (Vertraulichkeitstrennung § 27). */
  const kundenOverride = o.kundenOverride && typeof o.kundenOverride === "object" && !Array.isArray(o.kundenOverride)
    ? o.kundenOverride : null;
  const istFreimonat = o.istFreimonat === true ? true : undefined;
  const vertragsmonat = Number.isInteger(o.vertragsmonat) && o.vertragsmonat >= 1 ? o.vertragsmonat : undefined;
  return { addons, support, einmalig, creditNachbuchungen, kundenOverride, istFreimonat, vertragsmonat };
}

function gestaltungMitOverride(m, tarifwert, monat, heuteD, rechnung) {
  const gRoh = monatspreis(m, tarifwert, monat, heuteD, rechnung.gesamt, rechnung.rabatt && rechnung.rabatt.art,
    rechnung.rabatt ? rechnung.rabatt.prozent : 0, rechnung.festbetrag);
  const rMeta = rechnung && rechnung.rabatt && typeof rechnung.rabatt === "object"
    ? {
      ...(typeof rechnung.rabatt.basisProzent === "number" ? { rabattBasisProzent: rechnung.rabatt.basisProzent } : {}),
      ...(typeof rechnung.rabatt.zusatzrabattProzent === "number" ? { zusatzrabattProzent: rechnung.rabatt.zusatzrabattProzent } : {}),
      ...(rechnung.rabatt.kaskade === true ? { rabattKaskade: true } : {}),
      ...(Array.isArray(rechnung.rabatt.schritte) ? { rabattSchritte: rechnung.rabatt.schritte } : {}),
    }
    : {};
  const gBasis = Object.keys(rMeta).length ? { ...gRoh, ...rMeta } : gRoh;
  const overrideAktiv = Boolean(rechnung && (rechnung.festpreisAngewendet || rechnung.kostenlosesKonto || rechnung.freimonatAngewendet));
  if (!overrideAktiv || gBasis.frei || gBasis.ausgesetzt) return gBasis;
  return {
    ...gBasis,
    netto: rechnung.gesamt,
    festbetrag: rechnung.festbetrag,
    herkunft: "kunden_override",
    rabatt: 0,
    rabattArt: null,
    ...(rechnung.festpreisAngewendet ? { festpreisAngewendet: true } : {}),
    ...(rechnung.kostenlosesKonto ? { kostenlosesKonto: true } : {}),
    ...(rechnung.freimonatAngewendet ? { freimonatAngewendet: true } : {}),
    text: rechnung.kostenlosesKonto
      ? "Kostenloses Konto (Vertrag)"
      : (rechnung.freimonatAngewendet ? "Freimonat (Vertrag)" : "Individueller Vertragspreis"),
    abweichung: Math.round((rechnung.gesamt - gBasis.tarifwert) * 100) / 100,
  };
}

/**
 * @param {any} db @param {any} m @param {string|null} [ym]
 * @param {{ addons?: string[], support?: string|null,
 *   einmalig?: Array<{ art?: string, id?: string, text?: string, betrag: number, menge?: number, einheit?: string, monat?: string|null }>,
 *   creditNachbuchungen?: Array<{ id: string, menge: number, zustimmung?: any }>,
 *   kundenOverride?: Record<string, any>|null, istFreimonat?: boolean, vertragsmonat?: number }} [optionen]
 *   `creditNachbuchungen` und `kundenOverride` sind rein serververtraute/vorvalidierte Eingaben; nie ungeprüft aus Client-Daten übernehmen.
 */
export function preis(db, m, ym = null, optionen = {}) {
  /* Preisquelle (P-1, P-7): Zahlen nur aus server/lib/preise.mjs, in der Version des Vertrags für den berechneten
     Monat (W14 L-4: Monat Pflicht; im Wechselmonat noch die alte). Die db.tarife-Kopie bestimmt keinen Preis mehr
     (nur lesbar, Migrationshinweis in der Betreiberkonsole). */
  const heuteD = heute();
  const monat = ym || heuteD.slice(0, 7);
  const personenStichtag = abrechnungsStichtag(monat, heuteD);
  const versionId = preisversionImMonat(m, monat);
  const v = preisversion(versionId);
  const stufen = tarifstufenFuer(versionId);
  /* W85 F2: die Stufe des berechneten Monats aus dem Tarifverlauf (ohne Verlauf der vereinbarte Tarif, wie bisher). */
  const tarifId = tarifImMonat(m, monat);
  const st = stufen.find((s) => s.id === tarifId) || null;
  if (!st) {
    /* Kein gültiger Tarif für diesen Monat (fail-closed): niemals still auf stufen[0]/Basis (89 €) zurückfallen. */
    const standorte = (m.standorte || []).length ? m.standorte : [{ id: "s1", name: m.name }];
    const personen = aktive(m, heuteD).length;
    const ohneStufe = { id: null, name: "Ohne Tarif", grund: 0, planerInklusive: 0, standorteInklusive: 0, paketeFrei: 0, paketeInklusive: 0, leistungen: [] };
    return { t: ohneStufe, stufe: ohneStufe, tarifFehlt: true, preisversion: versionId,
      zusatzPlanerPreis: 0, planerGesamt: 0, planerZaehlung: null, zusatzPlaner: 0, summePlaner: 0,
      standorte: standorte.length, standortzuschlaege: { posten: [], summe: 0 }, summeStandorte: 0,
      pakete: [], paketeFrei: [], paketeZahlend: [],
      paketeNichtBerechnet: [], paketeEnthalten: [], paketeOhneGrund: [], pilot: false,
      summePakete: 0, grund: 0, gesamt: 0, tarifwert: 0,
      gestaltung: { netto: 0, tarifwert: 0, festbetrag: null, herkunft: "kein_tarif", rabatt: 0, rabattArt: null,
        frei: false, ausgesetzt: false, text: "Kein gültiger Tarif hinterlegt", abweichung: 0 },
      rechnung: null, zahlt: false, wirksam: 0, personen, kontaktEmpfohlen: false, jeKopf: 0 };
  }
  const gewaehlt = st;
  const tarifObj = tarifVon(v, st.id);

  const planerEingabe = planerEingabenFuerTarif(m, tarifObj, personenStichtag);
  const planerGesamt = planerEingabe.gezaehltePlaner;

  const standorte = (m.standorte || []).length ? m.standorte : [{ id: "s1", name: m.name }];
  const standortPersonen = aufstellungJeStandort(m, personenStichtag).map((z) => z.personen);

  /* Branchenpakete werden je Betrieb berechnet, nicht je Standort — und
     die in der Stufe enthaltenen sind frei. Abrechnungsgrund zählt erst für Zeiträume NACH seinem Datum: Stichtag = Beginn
     des Monats (auch ohne Monatsangabe: der laufende Monat, Review N4). Pilot = ein Pilotzeitraum berührt
     diesen Monat (Review M5), nicht der heutige Stand. */
  const paketkosten_ = mandantPaketkosten(m, gewaehlt.paketeFrei || 0, undefined, undefined, ym ? `${ym}-01` : monatsanfang(paketTag()));
  const pilot = paketkosten_.pilot;
  const pakete = paketkosten_.gewaehlt;
  const nichtBerechnet = new Set(paketkosten_.nichtBerechnet.map((p) => p.id));

  /* EINE Rechnung: Grundtarif, Planer, Standortstaffel, Pakete, Add-ons, Support, Intelligence, Nachbuchungen,
     Einmaliges, optionaler Kunden-Override und die Rabatte (Jahres-, Pilot-, vereinbarter Nachlass; nie kombiniert,
     nur auf rabattfähige Posten) kommen aus preisRechnen der Version des Vertrags im Monat. */
  const inklusivPakete = inklusivPaketeVon(m);
  const zusatz = zusatzRechnungsEingaben(m, monat, optionen);
  const intelEingaben = intelligenceRechnungsEingaben(versionId, m, monat);
  const rechnung = preisRechnen(versionId, {
    tarif: st.id,
    planer: planerEingabe.planer,
    betriebsleiter: planerEingabe.betriebsleiter,
    standortPersonen,
    pakete: pakete.map((p) => p.id),
    berechenbar: (id) => !nichtBerechnet.has(id),
    ...(inklusivPakete !== null ? { inklusivPakete } : {}),
    ...(zusatz.addons !== undefined ? { addons: zusatz.addons } : {}),
    ...(zusatz.support !== undefined ? { support: zusatz.support } : {}),
    ...(zusatz.einmalig !== undefined ? { einmalig: zusatz.einmalig } : {}),
    individuellerRabattProzent: Math.min(1, Math.max(0, Number(m.rabattGrund) || 0)) * 100,
    ...rabattEingaben(versionId, m, monat),
    ...intelEingaben,
    ...(zusatz.creditNachbuchungen !== undefined ? { creditNachbuchungen: zusatz.creditNachbuchungen } : {}),
    ...(zusatz.istFreimonat ? { istFreimonat: true } : {}),
    ...(zusatz.vertragsmonat !== undefined ? { vertragsmonat: zusatz.vertragsmonat } : {}),
    ...(zusatz.kundenOverride ? { override: zusatz.kundenOverride } : {}),
  });
  const posten = (art) => rechnung.posten.filter((x) => x.art === art);
  const planerPosten = posten("planer")[0];
  const zusatzPlaner = planerPosten ? planerPosten.menge : 0;
  const zusatzPlanerPreis = planerPosten ? planerPosten.einzel : 0;
  const summePlaner = planerPosten ? planerPosten.betrag : 0;
  const zuschlagPosten = posten("standort").map((x) => ({
    ...(x.personen !== undefined ? { personen: x.personen } : {}),
    ...(x.menge !== undefined ? { menge: x.menge } : {}),
    ...(x.einzel !== undefined ? { einzel: x.einzel } : {}),
    ...(x.text !== undefined ? { text: x.text } : {}),
    zuschlag: x.betrag,
  }));
  const zuschlaege = { posten: zuschlagPosten, summe: zuschlagPosten.reduce((a, x) => a + x.zuschlag, 0) };
  const summeStandorte = zuschlaege.summe;
  const summePakete = posten("paket").reduce((a, x) => a + x.betrag, 0);
  const tarifwert = rechnung.zwischensumme;

  /* Was der Betreiber vereinbart hat, gilt vor dem, was die Tabelle rechnet.
     Sonderpreis, kostenlose Zeit, ausgesetzter Monat — die Reihenfolge steht in preisgestaltung.js und ist dort begründet.
     Der Tarifwert nach Rabatt kommt aus der Preisquelle; ein aktiver Kunden-Override hat Vorrang vor sonderpreis. */
  const g = gestaltungMitOverride(m, tarifwert, monat, heuteD, rechnung);
  const gesamt = g.netto;

  const zahlt = stat(m.status).zahlt;
  const personen = aktive(m, heuteD).length;
  /* Jenseits dieser Größe rechnet die Formel zwar weiter, aber die
     Oberfläche zeigt statt einer Zahl „Sprich uns an" — siehe STUFEN. */
  const kontaktEmpfohlen = rechnung.individuellesAngebot;
  return { t: gewaehlt, stufe: st, preisversion: versionId, zusatzPlanerPreis, planerGesamt, planerZaehlung: planerEingabe.zaehlung, zusatzPlaner, summePlaner,
    standorte: standorte.length, standortzuschlaege: zuschlaege, summeStandorte,
    pakete, paketeFrei: paketkosten_.frei, paketeZahlend: paketkosten_.zahlend,
    /* G9: gebucht, aber ohne nutzbare Funktion — nicht berechnet. */
    paketeNichtBerechnet: paketkosten_.nichtBerechnet, paketeEnthalten: paketkosten_.enthalten, paketeOhneGrund: paketkosten_.ohneGrund, pilot,
    summePakete, grund: gewaehlt.grund, gesamt, tarifwert, gestaltung: g, rechnung,
    zahlt, wirksam: zahlt ? gesamt : 0, personen, kontaktEmpfohlen,
    jeKopf: personen ? Math.round((gesamt / personen) * 100) / 100 : 0 };
}
/** Datenschutz: die Betreibersicht enthält ausschließlich Zahlen. */
/**
 * Was der Betreiber von einem Mandanten sieht. Bewusst nur Kennzahlen —
 * keine Namen, keine Dienstpläne, keine Personendaten. Der Betreiber
 * verkauft Software, er führt den Betrieb nicht.
 */
export function betreiberSicht(db, m) {
  const p = preis(db, m);
  const aktivP = aktive(m, heute());
  /* Zugänge nur als Anzahl je Art — für die Konsole reicht die Zahl. */
  const zugaenge = {};
  for (const r of ROLLEN) zugaenge[r.id] = aktivP.filter((x) => x.rolle === r.id).length;
  return { id: m.id, name: m.name, branche: m.branche, status: m.status, seit: m.seit,
    stichtag: m.stichtag, kontakt: m.kontakt, anschrift: m.anschrift, tarif: m.tarif,
    rabattGrund: m.rabattGrund, pakete: m.pakete || [],
    einheiten: m.einheiten.length, dienstarten: m.dienstarten.length,
    standorte: p.standorte, personen: p.personen, zugaenge, preis: p,
    letzteAenderung: (m.protokoll || [])[0] ? m.protokoll[0].zeit : null,
    /* W89 (F2): nur mit Schalter trägt die Betreibersicht den Verlauf (sicht.mjs) — dann ersetzt das Formular die Tarifauswahl. */
    ...(Array.isArray(m.tarifVerlauf) ? { tarifVerlauf: m.tarifVerlauf } : {}) };
}

/* ============================== PDF-Erzeugung =============================
   Erzeugt eine echte PDF-Datei ohne Fremdbibliothek. Helvetica mit
   WinAnsi-Kodierung, damit Umlaute und das Eurozeichen stimmen.
   ========================================================================= */
export const WINANSI = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‰": 0x89, "‘": 0x91, "’": 0x92,
  "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "−": 0x2d };
const PDF_ERSATZ = { "→": "->", "≥": ">=", "≤": "<=" };
export function pdfText(s) {
  let out = "";
  for (const ch of String(s ?? "").normalize("NFC")) {
    if (PDF_ERSATZ[ch] !== undefined) { out += PDF_ERSATZ[ch]; continue; }
    if (ch === "\r" || ch === "\n" || ch === "\t") { out += " "; continue; }
    if (ch === "\u202f") { out += "\u00a0"; continue; }
    const code = ch.codePointAt(0);
    if (WINANSI[ch] === undefined && (code < 32 || (code >= 127 && code <= 159))) continue;
    const c = WINANSI[ch] !== undefined ? WINANSI[ch] : code;
    if (ch === "(" || ch === ")" || ch === "\\") out += "\\" + ch;
    else if (c < 256) out += String.fromCharCode(c);
    else out += "?";
  }
  return out;
}
function pdfRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return "0 0 0";
  const v = m[1];
  return [0, 2, 4].map((i) => (parseInt(v.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
}
function crystalMarkePdfOps(x, y, g) {
  const mm = (v) => (v * 72) / 25.4;
  const H = 297;
  const tx = (u) => mm(x + (u * g) / 100).toFixed(2);
  const ty = (v) => mm(H - (y + (v * g) / 100)).toFixed(2);
  const pt = (u, v) => `${tx(u)} ${ty(v)}`;
  const kreis = (cx, cy, r) => {
    const k = r * 0.55228475;
    return `${pt(cx, cy - r)} m ${pt(cx + k, cy - r)} ${pt(cx + r, cy - k)} ${pt(cx + r, cy)} c `
      + `${pt(cx + r, cy + k)} ${pt(cx + k, cy + r)} ${pt(cx, cy + r)} c `
      + `${pt(cx - k, cy + r)} ${pt(cx - r, cy + k)} ${pt(cx - r, cy)} c `
      + `${pt(cx - r, cy - k)} ${pt(cx - k, cy - r)} ${pt(cx, cy - r)} c f`;
  };
  const sw = mm(g * 0.104).toFixed(2);
  const tile = `${pt(50, 1.5)} m ${pt(9, 1.5)} ${pt(1.5, 9)} ${pt(1.5, 50)} c `
    + `${pt(1.5, 91)} ${pt(9, 98.5)} ${pt(50, 98.5)} c `
    + `${pt(91, 98.5)} ${pt(98.5, 91)} ${pt(98.5, 50)} c `
    + `${pt(98.5, 9)} ${pt(91, 1.5)} ${pt(50, 1.5)} c h f`;
  /* C-Bogen (Öffnung rechts bei 66.7,36.6..63.4; Mittelpunkt 50,50, Radius 20.5) in Ivory. */
  const arc = `1 J ${sw} w ${pdfRgb("#fff4e2")} RG `
    + `${pt(66.7, 36.6)} m ${pt(60.5, 29.0)} ${pt(46.0, 26.8)} ${pt(36.0, 34.0)} c `
    + `${pt(26.8, 41.0)} ${pt(26.8, 59.0)} ${pt(36.0, 66.0)} c `
    + `${pt(46.0, 73.2)} ${pt(60.5, 71.0)} ${pt(66.7, 63.4)} c S`;
  return `q ${pdfRgb("#8f412b")} rg ${tile} ${arc} ${pdfRgb("#ffb066")} rg ${kreis(69, 50, 5.1)} Q\n`;
}
function bauePDFOps(zeilen, linien, marken = []) {
  const mm = (v) => (v * 72) / 25.4;
  const H = 297;
  let ops = "";
  for (const mk of marken || []) ops += crystalMarkePdfOps(mk.x, mk.y, mk.size);
  for (const l of linien || []) {
    const strich = l.farbe ? `${pdfRgb(l.farbe)} RG` : `${l.grau !== undefined ? l.grau : 0.75} G`;
    ops += `q ${strich} ${l.dicke || 0.4} w ${mm(l.x1).toFixed(2)} ${mm(H - l.y1).toFixed(2)} m ${mm(l.x2).toFixed(2)} ${mm(H - l.y2).toFixed(2)} l S Q\n`;
  }
  for (const z of zeilen || []) {
    const font = z.bold ? "/F2" : "/F1";
    const fuell = z.farbe ? `${pdfRgb(z.farbe)} rg` : `${z.grau !== undefined ? z.grau : 0} g`;
    ops += `BT ${font} ${z.size || 10} Tf ${fuell} ${mm(z.x).toFixed(2)} ${mm(H - z.y).toFixed(2)} Td (${pdfText(z.text)}) Tj ET\n`;
  }
  return ops;
}
export function bauePDFSeiten(seiten) {
  const objs = [];
  if (seiten.length === 1) {
    const ops = bauePDFOps(seiten[0].zeilen, seiten[0].linien, seiten[0].marken);
    objs.push(
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
      `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
  } else {
    const kids = seiten.map((_, i) => `${5 + i * 2} 0 R`).join(" ");
    objs.push(
      "<< /Type /Catalog /Pages 2 0 R >>",
      `<< /Type /Pages /Kids [${kids}] /Count ${seiten.length} >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    );
    seiten.forEach((s, i) => {
      const ops = bauePDFOps(s.zeilen, s.linien, s.marken);
      objs.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
        `<< /Length ${ops.length} >>\nstream\n${ops}endstream`,
      );
    });
  }
  let pdf = "%PDF-1.4\n";
  const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offs.forEach((o) => { pdf += String(o).padStart(10, "0") + " 00000 n \n"; });
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff;
  return bytes;
}
/** zeilen: [{x, y, text, size, bold, grau}] — Koordinaten in Millimetern von links oben. */
export function bauePDF(zeilen, linien) {
  return bauePDFSeiten([{ zeilen, linien }]);
}

function pdfUmbruch(text, maxZeichen = 50) {
  const s = String(text ?? "");
  if (s.length <= maxZeichen) return [s];
  const worte = s.split(/\s+/);
  const out = [];
  let zeile = "";
  for (const w of worte) {
    if (!zeile) {
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
      }
    } else if (zeile.length + 1 + w.length <= maxZeichen) {
      zeile += " " + w;
    } else {
      out.push(zeile);
      if (w.length <= maxZeichen) zeile = w;
      else {
        for (let i = 0; i < w.length; i += maxZeichen) out.push(w.slice(i, i + maxZeichen));
        zeile = "";
      }
    }
  }
  if (zeile) out.push(zeile);
  return out.length ? out : [""];
}

/** Baut die Rechnungsseite (mehrseitig bei Bedarf, ohne Fußzeilen-Überlauf) und liefert PDF-Bytes. */
export function rechnungPDF(rg, opt = {}) {
  const SEITE_INHALT_MAX_Y = 262;
  const FUSS_LINIE_Y = 272;
  const FUSS_TEXT_Y = 278;
  const seiten = [];
  let T = [], L = [], M = [{ x: 20, y: 10, size: 7.5 }], y = 24;
  T.push({ x: 29.5, y: 15.2, text: "CENTRIC", size: 9, bold: true, farbe: "#321c16" });
  L.push({ x1: 20, y1: 19.5, x2: 190, y2: 19.5, farbe: "#8f412b", dicke: 0.9 });
  const tabellenKopf = () => {
    L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#8f412b", dicke: 0.8 }); y += 6;
    T.push({ x: 20, y, text: "Position", size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 118, y, text: "Menge", size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 140, y, text: "Einzel", size: 8.5, bold: true, farbe: "#625950" });
    T.push({ x: 170, y, text: "Betrag", size: 8.5, bold: true, farbe: "#625950" });
    y += 3; L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#d7cdc0" }); y += 7;
  };
  const neueSeite = (mitKopf) => {
    seiten.push({ zeilen: T, linien: L, marken: M });
    T = []; L = []; M = [{ x: 20, y: 11, size: 6 }]; y = 24;
    T.push({ x: 28, y: 15.2, text: "CENTRIC", size: 8, bold: true, farbe: "#321c16" });
    L.push({ x1: 20, y1: 19, x2: 190, y2: 19, farbe: "#8f412b", dicke: 0.6 });
    const firmaKurz = pdfUmbruch(rg.betreiber.firma, 44);
    firmaKurz.forEach((zl, idx) => { T.push({ x: 20, y: y + idx * 4.5, text: zl, size: 11, bold: true, farbe: "#302721" }); });
    T.push({ x: 140, y, text: `Rechnung ${rg.nummer}`, size: 9, farbe: "#625950" });
    y = Math.max(34, y + firmaKurz.length * 4.5 + 5.5);
    if (mitKopf) tabellenKopf();
  };

  const firmaZeilen = pdfUmbruch(rg.betreiber.firma, 30);
  firmaZeilen.forEach((zl, idx) => { T.push({ x: 20, y: y + idx * 6, text: zl, size: 16, bold: true, farbe: "#302721" }); });
  T.push({ x: 140, y: y - 2, text: "RECHNUNG", size: 18, bold: true, farbe: "#8f412b" });
  y += firmaZeilen.length * 6;
  (rg.betreiber.anschrift || "").split("\n").forEach((z) => {
    pdfUmbruch(z, 52).forEach((zl) => { T.push({ x: 20, y, text: zl, size: 9, farbe: "#625950" }); y += 4.5; });
  });
  T.push({ x: 140, y: 30, text: `Nummer   ${rg.nummer}`, size: 9.5, farbe: "#302721" });
  T.push({ x: 140, y: 35, text: `Datum    ${fDatum(rg.datum)}`, size: 9.5, farbe: "#302721" });
  T.push({ x: 140, y: 40, text: `Zeitraum ${rg.zeitraum}`, size: 9.5, farbe: "#302721" });
  T.push({ x: 140, y: 45, text: `Fällig   ${fDatum(rg.faellig)}`, size: 9.5, farbe: "#302721" });

  y = Math.max(62, y + 6);
  T.push({ x: 20, y, text: "Rechnungsempfänger", size: 8.5, farbe: "#625950" }); y += 6;
  pdfUmbruch(rg.mandant, 60).forEach((zl) => { T.push({ x: 20, y, text: zl, size: 11, bold: true, farbe: "#302721" }); y += 5; });
  (rg.anschrift || "").split("\n").forEach((z) => {
    if (z) pdfUmbruch(z, 70).forEach((zl) => { T.push({ x: 20, y, text: zl, size: 9.5, farbe: "#625950" }); y += 4.5; });
  });

  y = Math.max(96, y + 6);
  if (y + 24 > SEITE_INHALT_MAX_Y) neueSeite(true);
  else tabellenKopf();

  for (const p of rg.positionen) {
    const posZeilen = pdfUmbruch(p.text, 50);
    const zeilenHoehe = posZeilen.length === 1 ? 6.5 : posZeilen.length * 4.5 + 2;
    if (y + zeilenHoehe > SEITE_INHALT_MAX_Y) neueSeite(true);
    posZeilen.forEach((zl, idx) => {
      T.push({ x: 20, y: y + idx * 4.5, text: zl, size: 10, farbe: "#302721" });
    });
    if (p.menge) T.push({ x: 118, y, text: String(p.menge), size: 10, farbe: "#302721" });
    if (p.einzel) T.push({ x: 140, y, text: p.einzel, size: 10, farbe: "#302721" });
    T.push({ x: 170, y, text: p.betrag, size: 10, farbe: "#302721" });
    y += zeilenHoehe;
  }
  const hatRabattBetrag = Number(rg.rabattBetrag) > 0;
  const summenHoehe = 2 + 7 + (hatRabattBetrag ? 5 : 3) * 6.5 + 1;
  if (y + summenHoehe > SEITE_INHALT_MAX_Y) neueSeite(false);
  y += 2; L.push({ x1: 20, y1: y, x2: 190, y2: y, farbe: "#d7cdc0" }); y += 7;
  const summe = (label, wert, bold, size, farbe = "#302721") => { T.push({ x: 118, y, text: label, size: size || 10, bold, farbe });
    T.push({ x: 170, y, text: wert, size: size || 10, bold, farbe }); y += 6.5; };
  const zwischensumme = hatRabattBetrag ? Math.round((Number(rg.netto) + Number(rg.rabattBetrag)) * 100) / 100 : rg.netto;
  summe("Zwischensumme", eur(zwischensumme));
  if (hatRabattBetrag) {
    summe(rg.rabattText ? `Rabatt ${rg.rabattText}` : "Rabatt", "−" + eur(rg.rabattBetrag));
    summe("Nettobetrag", eur(rg.netto));
  }
  summe(`Umsatzsteuer ${rg.steuersatz} %`, eur(rg.steuer));
  y += 1; L.push({ x1: 118, y1: y - 4, x2: 190, y2: y - 4, farbe: "#8f412b", dicke: 0.9 });
  summe("Gesamtbetrag", eur(rg.brutto), true, 12, "#8f412b");

  if (y + 12 + 5.5 + 5.5 + 10 + 4.5 > SEITE_INHALT_MAX_Y) neueSeite(false);
  y += 12;
  T.push({ x: 20, y, text: `Zahlbar ohne Abzug bis ${fDatum(rg.faellig)} auf folgendes Konto:`, size: 9.5, farbe: "#302721" }); y += 5.5;
  T.push({ x: 20, y, text: `IBAN ${rg.betreiber.iban}`, size: 9.5, farbe: "#302721" }); y += 5.5;
  if (rg.betreiber.bic) { T.push({ x: 20, y, text: `BIC ${rg.betreiber.bic}`, size: 9.5, farbe: "#302721" }); y += 5.5; }
  if (rg.betreiber.bankname) { T.push({ x: 20, y, text: `Bank ${rg.betreiber.bankname}`, size: 9.5, farbe: "#302721" }); y += 5.5; }
  if (rg.betreiber.glaeubigerId) { T.push({ x: 20, y, text: `Gläubiger-ID ${rg.betreiber.glaeubigerId}`, size: 9.5, farbe: "#302721" }); y += 5.5; }
  T.push({ x: 20, y, text: `Verwendungszweck ${rg.nummer}`, size: 9.5, farbe: "#302721" }); y += 10;
  const istEntwurfPdf = rg?.istTestrechnung === true || rg?.status === "entwurf";
  const steuerAuswahlPdf = rechnungsSteuerkennungAuswaehlen(rg, {
    nurBestaetigt: !istEntwurfPdf && opt.nurBestaetigt !== false,
  });
  if (rg.betreiber.kleinunternehmer === true) {
    T.push({ x: 20, y, text: "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.", size: 8.5, farbe: "#625950" }); y += 4.5;
  }
  if (steuerAuswahlPdf.ok && (steuerAuswahlPdf.art === "ustId" || steuerAuswahlPdf.art === "steuernummer")) {
    pdfUmbruch(`${steuerAuswahlPdf.langLabel} ${steuerAuswahlPdf.wert}`, 88).forEach((zl) => {
      T.push({ x: 20, y, text: zl, size: 8.5, farbe: "#625950" }); y += 4.5;
    });
  }
  const zusatzPdf = [
    rg.betreiber.registergericht || rg.betreiber.registernummer ? `${[rg.betreiber.registergericht, rg.betreiber.registernummer].filter(Boolean).join(" ")}` : "",
    rg.betreiber.geschaeftsfuehrung ? `Geschäftsführung: ${rg.betreiber.geschaeftsfuehrung}` : "",
  ].filter(Boolean).join(" · ");
  if (zusatzPdf) { T.push({ x: 20, y, text: zusatzPdf, size: 8, farbe: "#625950" }); y += 4.5; }
  T.push({ x: 20, y, text: "Die Abrechnung erfolgt nach vergebenen Zugängen zum Stichtag der Rechnungsstellung.", size: 8.5, farbe: "#625950" });

  seiten.push({ zeilen: T, linien: L, marken: M });
  const fussRoh = `${rg.betreiber.firma} · ${(rg.betreiber.anschrift || "").replace(/\n/g, " · ")}`;
  const fussMax = seiten.length > 1 ? 88 : 105;
  const fussText = fussRoh.length > fussMax ? `${fussRoh.slice(0, fussMax - 1).trimEnd()}…` : fussRoh;
  seiten.forEach((s, i) => {
    s.linien.push({ x1: 20, y1: FUSS_LINIE_Y, x2: 190, y2: FUSS_LINIE_Y, farbe: "#d7cdc0" });
    s.zeilen.push({ x: 20, y: FUSS_TEXT_Y, text: fussText, size: 7.5, farbe: "#625950" });
    if (seiten.length > 1) {
      s.zeilen.push({ x: 170, y: FUSS_TEXT_Y, text: `Seite ${i + 1} / ${seiten.length}`, size: 7.5, farbe: "#625950" });
    }
  });
  return bauePDFSeiten(seiten);
}

// eslint-disable-next-line no-control-regex
const XML10_SCHMUTZ_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

const escHtml = (s) => String(s ?? "")
  .replace(XML10_SCHMUTZ_RE, "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

/** Dieselbe Rechnung als Word-Dokument (HTML, das Word verlustfrei öffnet). */
export function rechnungHTML(rg) {
  const z = (p) => `<tr><td>${escHtml(p.text)}</td><td style="text-align:right">${escHtml(p.menge || "")}</td>
    <td style="text-align:right">${escHtml(p.einzel || "")}</td><td style="text-align:right">${escHtml(p.betrag)}</td></tr>`;
  const istEntwurfHtml = rg?.istTestrechnung === true || rg?.status === "entwurf";
  const steuerAuswahlHtml = rechnungsSteuerkennungAuswaehlen(rg, {
    nurBestaetigt: !istEntwurfHtml,
  });
  const fussZeilen = [
    rg.betreiber.kleinunternehmer === true ? "Gemäß § 19 UStG wird keine Umsatzsteuer berechnet." : "",
    steuerAuswahlHtml.ok && (steuerAuswahlHtml.art === "ustId" || steuerAuswahlHtml.art === "steuernummer")
      ? `${steuerAuswahlHtml.langLabel} ${escHtml(steuerAuswahlHtml.wert)}`
      : "",
    rg.betreiber.registergericht || rg.betreiber.registernummer ? `Register ${escHtml([rg.betreiber.registergericht, rg.betreiber.registernummer].filter(Boolean).join(" "))}` : "",
    rg.betreiber.geschaeftsfuehrung ? `Geschäftsführung ${escHtml(rg.betreiber.geschaeftsfuehrung)}` : "",
    rg.betreiber.email || rg.betreiber.telefon ? escHtml([rg.betreiber.email, rg.betreiber.telefon].filter(Boolean).join(" · ")) : "",
    "Die Abrechnung erfolgt nach vergebenen Zugängen zum Stichtag der Rechnungsstellung.",
  ].filter(Boolean).join("<br>");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><meta charset="utf-8"><title>${escHtml(rg.nummer)}</title>
<style>body{font-family:${CRYSTAL_WORD_FONT};font-size:11pt;color:#302721}
h1{font-size:20pt;margin:0 0 4pt}table{width:100%;border-collapse:collapse;margin-top:14pt}
th{text-align:left;font-size:9pt;color:#625950;border-bottom:1.5pt solid #8f412b;padding:4pt 0}
td{padding:5pt 0;border-bottom:1px solid #e3dbd0}
.s td{border:none;padding:3pt 0}.r{text-align:right}</style></head><body>
<table style="margin:0"><tr><td><img src="${CRYSTAL_LOGO_DATA_URI}" alt="CENTRIC" height="24" style="display:block;height:24px;width:auto;margin-bottom:6pt"><h1>${escHtml(rg.betreiber.firma)}${rg.betreiber.rechtsform ? ` ${escHtml(rg.betreiber.rechtsform)}` : ""}</h1>
<div style="font-size:9pt;color:#625950">${escHtml(rg.betreiber.anschrift).replace(/\n/g, "<br>")}</div></td>
<td class="r" style="vertical-align:top"><h1>RECHNUNG</h1>
<div style="font-size:10pt">Nummer ${escHtml(rg.nummer)}<br>Datum ${escHtml(fDatum(rg.datum))}<br>Zeitraum ${escHtml(rg.zeitraum)}<br>Fällig ${escHtml(fDatum(rg.faellig))}</div>
</td></tr></table>
<p style="margin-top:22pt;font-size:9pt;color:#625950">Rechnungsempfänger</p>
<p style="margin:0"><b>${escHtml(rg.mandant)}</b><br><span style="font-size:10pt;color:#302721">${escHtml(rg.anschrift || "").replace(/\n/g, "<br>")}</span></p>
<table><tr><th>Position</th><th class="r">Menge</th><th class="r">Einzel</th><th class="r">Betrag</th></tr>
${rg.positionen.map(z).join("")}</table>
<table class="s" style="margin-top:12pt"><tr><td></td><td class="r" style="width:120pt">Zwischensumme</td><td class="r" style="width:90pt">${escHtml(eur(rg.rabattBetrag > 0 ? Math.round((Number(rg.netto) + Number(rg.rabattBetrag)) * 100) / 100 : rg.netto))}</td></tr>
${rg.rabattBetrag > 0 ? `<tr><td></td><td class="r">${escHtml(rg.rabattText ? `Rabatt ${rg.rabattText}` : "Rabatt")}</td><td class="r">−${escHtml(eur(rg.rabattBetrag))}</td></tr><tr><td></td><td class="r">Nettobetrag</td><td class="r">${escHtml(eur(rg.netto))}</td></tr>` : ""}
<tr><td></td><td class="r">Umsatzsteuer ${escHtml(rg.steuersatz)} %</td><td class="r">${escHtml(eur(rg.steuer))}</td></tr>
<tr><td></td><td class="r"><b>Gesamtbetrag</b></td><td class="r"><b>${escHtml(eur(rg.brutto))}</b></td></tr></table>
<p style="margin-top:20pt;font-size:10pt;color:#302721">Zahlbar ohne Abzug bis ${escHtml(fDatum(rg.faellig))}<br>
IBAN ${escHtml(rg.betreiber.iban)}${rg.betreiber.bic ? `<br>BIC ${escHtml(rg.betreiber.bic)}` : ""}${rg.betreiber.bankname ? `<br>Bank ${escHtml(rg.betreiber.bankname)}` : ""}${rg.betreiber.glaeubigerId ? `<br>Gläubiger-ID ${escHtml(rg.betreiber.glaeubigerId)}` : ""}<br>Verwendungszweck ${escHtml(rg.nummer)}</p>
<p style="font-size:8.5pt;color:#625950">${fussZeilen}</p>
</body></html>`;
}

const PILOT_D07_FREI_ARTEN = new Set(["grund", "planer", "betriebsleiter", "standort", "paket", "intelligence"]);
const REGULAER_D07_FREI_ARTEN = new Set(["grund"]);

/** Rechnungszeilen der gebuchten Intelligence-Tarife, Zusatzcredits und Nachbuchungen aus der Preisquelle (nie rabattfähig). */
function intelligencePositionen(p, pilotD07 = false) {
  return (p.rechnung ? p.rechnung.posten : [])
    .filter((y) => y.art === "intelligence" || y.art === "creditZusatzpaket" || y.art === "creditNachbuchung")
    .map((x) => {
      if (pilotD07 && x.art === "intelligence") {
        return {
          text: `${x.text} (Pilotfreiphase)`,
          menge: x.menge ? `${zahl(x.menge)}×` : "",
          einzel: eur(0),
          betrag: eur(0),
        };
      }
      return {
        text: x.art === "intelligence"
          ? x.text
          : (x.art === "creditNachbuchung"
            ? (x.text || `KI-Nachbuchung (${zahl(x.credits)} Credits)`)
            : `Zusatzcredits (${zahl(x.credits)} Credits)`),
        menge: x.menge ? `${zahl(x.menge)}×` : "", einzel: eur(x.einzel ?? x.betrag),
        betrag: eur(Math.round(x.betrag * p.anteil * 100) / 100),
      };
    });
}

/** Rechnungszeilen für Einmal- und Sonderleistungen (einrichtung, migration, services, sonderposition). */
function zusatzPositionenOhneRabatt(p) {
  return (p.rechnung ? p.rechnung.posten : [])
    .filter((y) => y.art === "einrichtung" || y.art === "migration" || y.art === "services" || y.art === "sonderposition")
    .map((ep) => {
      const faktor = ep.einmalig === true ? 1 : p.anteil;
      return {
        text: ep.text || ep.art,
        menge: ep.menge ? `${zahl(ep.menge)}×` : "",
        einzel: eur(ep.einzel ?? ep.betrag),
        betrag: eur(Math.round(ep.betrag * faktor * 100) / 100),
      };
    });
}

/** Deterministische 48-Bit-Kurzkennung (12 Hex-Zeichen) aus der vollen Mandanten-ID für eindeutige Rechnungsnummern. */
export function rechnungsIdHash(id) {
  const s = String(id ?? "");
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i * 31), 0x85ebca6b) >>> 0;
  }
  h1 = (h1 ^ (h1 >>> 16)) >>> 0;
  h2 = (h2 ^ (h2 >>> 16)) >>> 0;
  return (h1.toString(16).padStart(8, "0") + (h2 & 0xffff).toString(16).padStart(4, "0")).toUpperCase();
}

/** Stellt die Rechnungsdaten aus dem aktuellen Bestand zusammen. */
export function baueRechnung(db, m, monatISO, optionen = {}) {
  const p = preisAnteilig(db, m, monatISO, optionen);
  const nr = `${monatISO.replace("-", "")}-${rechnungsIdHash(m.id)}`;
  const positionen = [];
  const g = p.gestaltung || {};
  const extRabatt = optionen && optionen.rabattErgebnis && typeof optionen.rabattErgebnis === "object"
    && optionen.rabattErgebnis.rueckwirkendGesperrt !== true
    && !g.frei && !g.ausgesetzt
    ? optionen.rabattErgebnis
    : null;
  const sonderKonfig = g.herkunft === "sonderpreis" ? gestaltung(m).sonderpreis : null;
  /* § 11 D-07: Für nicht-historische Preisversionen (ab 2026-12-21) synchron zur Serverprüfung in
     server/lib/rechnungsausgang.mjs:
     - Im Pilotzeitraum (p.pilot = pilotImZeitraum(m, `${monatISO}-01`)) werden Grundtarif, Zusatzplaner,
       Zusatzbetriebsleiter, Zusatzstandorte, Pakete und Intelligence-Tarif auf 0,00 € gesetzt (Intelligence
       auch bei sonderpreis/kunden_override; Tarifzeilen auch bei extRabatt). Separate Posten (addon, support,
       creditZusatzpaket, creditNachbuchung, einrichtung, migration, services, sonderposition) bleiben unberührt.
     - In der regulären Testphase (ohne Pilot) entfällt nur der Grundtarif; ein aktiver Kunden-Override hat Vorrang. */
  const istHistorisch = istHistorischePreisversion(p.preisversion);
  const pilotD07 = !istHistorisch && Boolean(p.pilot);
  const istSonderOderOverride = g.herkunft === "sonderpreis" || g.herkunft === "kunden_override";
  const pilotTarifD07 = pilotD07 && !istSonderOderOverride;
  const regulaerTestD07 = !istSonderOderOverride && !extRabatt && !istHistorisch
    && !p.pilot && m.status === "test";
  const freiDurchOverride = g.herkunft === "kunden_override"
    && Boolean(p.rechnung && (p.rechnung.kostenlosesKonto || p.rechnung.freimonatAngewendet));
  const nichtAnteilig = !g.frei && !g.ausgesetzt && !freiDurchOverride ? einmaligSumme(p.rechnung) : 0;
  const pvObj = (pilotD07 || regulaerTestD07) ? preisversion(p.preisversion) : null;
  const rechnungPosten = p.rechnung && Array.isArray(p.rechnung.posten) ? p.rechnung.posten : [];
  const d07Arten = pilotTarifD07 ? PILOT_D07_FREI_ARTEN : (regulaerTestD07 ? REGULAER_D07_FREI_ARTEN : null);
  let d07EntfaelltCent = 0;
  let rabattfaehigEntfaelltCent = 0;
  if (d07Arten && !extRabatt) {
    let grundGefunden = false;
    for (const y of rechnungPosten) {
      if (!y || !d07Arten.has(y.art)) continue;
      if (y.art === "grund") grundGefunden = true;
      const c = Math.round((Number(y.betrag) || 0) * 100);
      d07EntfaelltCent += c;
      if (pvObj && rabattfaehig(pvObj, y.art)) rabattfaehigEntfaelltCent += c;
    }
    if (regulaerTestD07 && !grundGefunden) {
      const grundFallbackCent = Math.round((Number(p.grund) || 0) * 100);
      d07EntfaelltCent += grundFallbackCent;
      if (pvObj && rabattfaehig(pvObj, "grund")) rabattfaehigEntfaelltCent += grundFallbackCent;
    }
  }
  const intelEntfaelltPilotCent = pilotD07 && istSonderOderOverride && !freiDurchOverride
    ? rechnungPosten.filter((y) => y && y.art === "intelligence")
      .reduce((a, y) => a + Math.round((Number(y.betrag) || 0) * 100), 0)
    : 0;
  const rabattProzentD07 = d07Arten && !extRabatt
    ? (p.rechnung && p.rechnung.rabatt
      ? (Number(p.rechnung.rabatt.prozent) || 0)
      : Math.round((Number(g.rabatt) || 0) * 100 * 1e6) / 1e6)
    : 0;
  const rabattBasisOhneD07Cent = d07Arten && !extRabatt
    ? (p.rechnung && p.rechnung.rabatt
      ? Math.max(0, Math.round((Number(p.rechnung.rabatt.basis) || 0) * 100) - rabattfaehigEntfaelltCent)
      : Math.max(0, Math.round((Number(p.tarifwert) || 0) * 100) - Math.round((Number(p.rechnung && p.rechnung.festbetrag) || 0) * 100) - rabattfaehigEntfaelltCent))
    : 0;
  const rabattBetragMonatOhneD07Cent = d07Arten && !extRabatt && !g.frei && !g.ausgesetzt && rabattProzentD07 > 0
    ? Math.round(rabattBasisOhneD07Cent * rabattProzentD07 / 100)
    : 0;
  const zeigtRabatt = d07Arten && !extRabatt ? rabattBetragMonatOhneD07Cent > 0 : g.rabatt > 0;

  if (g.herkunft === "sonderpreis" || g.herkunft === "kunden_override") {
    /* Bei einer individuellen Vereinbarung ist die Aufschlüsselung
       irreführend: Sie summiert sich auf einen Betrag, der nicht in
       Rechnung gestellt wird. Stattdessen eine Zeile mit dem, was
       vereinbart wurde — und darunter, wofür sie gilt. */
    const zeilenNullDurchFrei = freiDurchOverride || Boolean(g.frei) || Boolean(g.ausgesetzt);
    const sonderBasis = zeilenNullDurchFrei
      ? 0
      : (g.herkunft === "sonderpreis" && sonderKonfig && (extRabatt || g.rabatt > 0)
        ? sonderKonfig.betrag
        : Math.round((g.netto - (g.festbetrag || 0)) * 100) / 100);
    positionen.push({ text: g.text, menge: "monatlich",
      einzel: eur(sonderBasis), betrag: eur(Math.round(sonderBasis * p.anteil * 100) / 100) });
    positionen.push({
      text: `Umfasst ${zahl(p.standorte)} ${p.standorte === 1 ? "Standort" : "Standorte"} `
        + `und ${zahl(p.personen)} ${p.personen === 1 ? "Person" : "Personen"}`,
      menge: "", einzel: "", betrag: "" });
    /* Intelligence, Zusatzcredits, Nachbuchungen und Einmal-/Sonderleistungen ersetzt der Sonder-/Vertragspreis nicht: eigene Zeilen, nie rabattiert.
       Bei kostenlosesKonto/freimonatAngewendet/freiBis/ausgesetzt werden Zusatzzeilen konsistent mit 0,00 € ausgewiesen (keine negative Ausgleichszeile). */
    const freiLabel = p.rechnung && p.rechnung.kostenlosesKonto
      ? "kostenloses Konto"
      : (p.rechnung && p.rechnung.freimonatAngewendet
        ? "Freimonat"
        : (g.ausgesetzt ? "ausgesetzt" : "kostenlos"));
    const zusatzNull = (liste) => (zeilenNullDurchFrei
      ? liste.map((pos) => ({ ...pos, text: `${pos.text} (${freiLabel})`, einzel: eur(0), betrag: eur(0) }))
      : liste);
    positionen.push(...zusatzNull(intelligencePositionen(p, pilotD07 && !zeilenNullDurchFrei)));
    positionen.push(...zusatzNull(zusatzPositionenOhneRabatt(p)));
  } else {
    const planerInklText = typeof p.stufe.planerInklusive === "number"
      ? `${zahl(p.stufe.planerInklusive)} Planer`
      : "Planer individuell vereinbart";
    const standortInklText = typeof p.stufe.standorteInklusive === "number"
      ? `${zahl(p.stufe.standorteInklusive)} Standort${p.stufe.standorteInklusive === 1 ? "" : "e"} inklusive`
      : "Standorte individuell vereinbart";
    const nullDurchD07 = pilotTarifD07 || regulaerTestD07;
    const grundZusatz = pilotTarifD07 ? " (Pilotfreiphase)" : (regulaerTestD07 ? " (Testphase kostenlos)" : "");
    positionen.push({ text: `Grundgebühr ${p.stufe.name}${grundZusatz}`,
      menge: `${planerInklText}, ${standortInklText}`,
      einzel: eur(nullDurchD07 ? 0 : p.grund),
      betrag: eur(nullDurchD07 ? 0 : Math.round(p.grund * p.anteil * 100) / 100) });
    if (p.zusatzPlaner > 0)
      positionen.push({ text: `${zahl(p.zusatzPlaner)} zusätzliche${p.zusatzPlaner === 1 ? "r" : ""} Planer-Zug${p.zusatzPlaner === 1 ? "ang" : "änge"}${pilotTarifD07 ? " (Pilotfreiphase)" : ""}`,
        menge: "",
        einzel: eur(pilotTarifD07 ? 0 : p.zusatzPlanerPreis),
        betrag: eur(pilotTarifD07 ? 0 : Math.round(p.summePlaner * p.anteil * 100) / 100) });
    for (const bp of (p.rechnung ? p.rechnung.posten : []).filter((y) => y.art === "betriebsleiter"))
      positionen.push({ text: `${bp.text || "Zusätzliche Betriebsleiter"}${pilotTarifD07 ? " (Pilotfreiphase)" : ""}`,
        menge: bp.menge ? `${zahl(bp.menge)}×` : "",
        einzel: eur(pilotTarifD07 ? 0 : (bp.einzel ?? bp.betrag)),
        betrag: eur(pilotTarifD07 ? 0 : Math.round(bp.betrag * p.anteil * 100) / 100) });
    /* Je zuschlagspflichtigem Standort (Altstaffel) bzw. als Pauschale (ab 2026-12-21) eine Zeile — der Kunde sieht,
       wofür er zahlt. Die kostenlosen, im Kontingent enthaltenen Standorte tauchen bewusst nicht auf: Eine Zeile mit
       dem Betrag „0,00 €" liest sich wie ein Fehler in der Abrechnung, nicht wie eine Vergünstigung. */
    for (const posten of p.standortzuschlaege.posten) {
      const istPauschale = typeof posten.menge === "number" && posten.personen === undefined;
      positionen.push({
        text: `${istPauschale ? (posten.text || "Zusätzliche Standorte") : "Standort über dem Kontingent"}${pilotTarifD07 ? " (Pilotfreiphase)" : ""}`,
        menge: istPauschale ? `${zahl(posten.menge)}×` : `${zahl(posten.personen)} Personen`,
        einzel: eur(pilotTarifD07 ? 0 : (istPauschale && typeof posten.einzel === "number" ? posten.einzel : posten.zuschlag)),
        betrag: eur(pilotTarifD07 ? 0 : Math.round(posten.zuschlag * p.anteil * 100) / 100),
      });
    }
    /* Die in der Stufe enthaltenen Pakete stehen mit auf der Rechnung,
       aber mit null — sonst fragt jemand, wo sein Paket geblieben ist. */
    /* G9: nicht berechnete Pakete (Zustand < 5, Pilot) erzeugen keine Position (paketlogik.js); unter pilotTarifD07 zusätzlich explizit gesperrt. */
    if (!pilotTarifD07) positionen.push(...paketPositionen(p, eur));
    for (const ap of (p.rechnung ? p.rechnung.posten : []).filter((y) => y.art === "addon" || y.art === "support"))
      positionen.push({ text: ap.text || (ap.art === "support" ? "Support" : "Zusatzleistung"),
        menge: ap.menge ? `${zahl(ap.menge)}×` : "",
        einzel: eur(ap.einzel ?? ap.betrag),
        betrag: eur(Math.round(ap.betrag * p.anteil * 100) / 100) });
    /* Intelligence, Zusatzcredits, Nachbuchungen und Einmal-/Sonderleistungen (nur mit ausdrücklicher Zustimmung gebucht, nie rabattfähig). */
    positionen.push(...intelligencePositionen(p, pilotTarifD07));
    positionen.push(...zusatzPositionenOhneRabatt(p));
    if (!extRabatt && zeigtRabatt)
      positionen.push({ text: { jahresvorauszahlung: "Jahresvorauszahlung", pilot: "Pilotrabatt" }[g.rabattArt] || "Vereinbarter Nachlass",
        menge: "", einzel: "", betrag: `−${nachlassProzentText(g.rabatt)}` });
  }

  let netto;
  if (d07Arten && !extRabatt && !g.frei && !g.ausgesetzt) {
    const laufendOhneD07Cent = Math.max(
      0,
      Math.round((Number(p.tarifwert) || 0) * 100) - d07EntfaelltCent - rabattBetragMonatOhneD07Cent - Math.round(nichtAnteilig * 100),
    );
    netto = Math.round(Math.round(laufendOhneD07Cent * p.anteil) + Math.round(nichtAnteilig * 100)) / 100;
  } else if (intelEntfaelltPilotCent > 0 && !extRabatt && !g.frei && !g.ausgesetzt) {
    const laufendOhneIntelCent = Math.max(
      0,
      Math.round((Number(g.netto) || 0) * 100) - Math.round(nichtAnteilig * 100) - intelEntfaelltPilotCent,
    );
    netto = Math.round(Math.round(laufendOhneIntelCent * p.anteil) + Math.round(nichtAnteilig * 100)) / 100;
  } else {
    netto = p.gesamt;
  }
  let rabattBetrag = 0;
  let rabattText = "";

  if (extRabatt) {
    /* Aktionspakete, die eine berechnete Paketzeile vollständig auf 0 € setzen,
       werden direkt als freie Position markiert (kompatibel mit rechnungsausgang.mjs). */
    const aktionsAbzugCent = new Map();
    for (const a of Array.isArray(extRabatt.angewendet) ? extRabatt.angewendet : []) {
      if (a && a.art === "aktionspaket" && a.paketId && Number(a.abzugEuro) > 0) {
        const kanonA = kanonischesPaket(a.paketId);
        aktionsAbzugCent.set(kanonA, (aktionsAbzugCent.get(kanonA) || 0) + Math.round(Number(a.abzugEuro) * 100));
      }
    }
    let genulltAktionsCent = 0;
    for (let i = 0; i < positionen.length; i++) {
      const pos = positionen[i];
      const kanonPos = pos && pos.paketId ? kanonischesPaket(pos.paketId) : "";
      if (!pos || !kanonPos || pos.frei === true || !aktionsAbzugCent.has(kanonPos)) continue;
      const reZeile = (Array.isArray(extRabatt.posten) ? extRabatt.posten : [])
        .find((z) => z && z.art === "paket" && z.paketId && kanonischesPaket(z.paketId) === kanonPos && !z.inklusiv && Number(z.endbetragEuro) === 0);
      if (!reZeile) continue;
      positionen[i] = { ...pos, text: `${pos.text} (Aktionspaket)`, einzel: eur(0), betrag: eur(0), frei: true };
      genulltAktionsCent += aktionsAbzugCent.get(kanonPos);
    }
    const rohNetto = Number(extRabatt.endsummeEuro);
    netto = Number.isFinite(rohNetto) ? Math.max(0, Math.round(rohNetto * 100) / 100) : p.gesamt;
    const rohRabattCent = Number.isFinite(Number(extRabatt.rabattBetragEuro))
      ? Math.max(0, Math.round(Number(extRabatt.rabattBetragEuro) * 100))
      : 0;
    rabattBetrag = Math.max(0, rohRabattCent - genulltAktionsCent) / 100;
    rabattText = rabattBetrag > 0 ? rabattKurztextAusErgebnis(extRabatt, 60) : "";
  } else if (!g.frei && !g.ausgesetzt && zeigtRabatt) {
    if (g.herkunft === "sonderpreis" && sonderKonfig) {
      const sonderPos = Math.round(sonderKonfig.betrag * p.anteil * 100) / 100;
      const sonderRest = Math.round((g.netto - (g.festbetrag || 0)) * p.anteil * 100) / 100;
      rabattBetrag = Math.max(0, Math.round((sonderPos - sonderRest) * 100) / 100);
      rabattText = "Vereinbarter Nachlass";
    } else {
      const laufendZwischenCent = Math.max(
        0,
        Math.round((Number(p.tarifwert) || 0) * 100) - d07EntfaelltCent - Math.round(nichtAnteilig * 100),
      );
      const zwischen = Math.round(Math.round(laufendZwischenCent * p.anteil) + Math.round(nichtAnteilig * 100)) / 100;
      rabattBetrag = Math.max(0, Math.round((zwischen - netto) * 100) / 100);
      rabattText = { jahresvorauszahlung: "Jahresvorauszahlung", pilot: "Pilotrabatt" }[g.rabattArt] || "Vereinbarter Nachlass";
    }
  }

  if (p.anteil < 1)
    positionen.push({ text: `Anteilig ${p.tage} von ${p.gesamtTage} Tagen`, menge: "",
      einzel: "", betrag: "" });

  const bt = { ...BETREIBER_LEER, ...(db.betreiber || {}) };
  const steuersatz = bt.kleinunternehmer === true
    ? 0
    : (typeof bt.steuersatz === "number" && Number.isFinite(bt.steuersatz) ? bt.steuersatz : BETREIBER_LEER.steuersatz);
  const steuer = bt.kleinunternehmer === true
    ? 0
    : Number((BigInt(Math.round(Math.max(0, netto) * 100)) * BigInt(Math.round(Math.max(0, steuersatz) * 100)) + 5000n) / 10000n) / 100;
  return { nummer: nr, datum: heute(), faellig: addDays(heute(), bt.zahlungsziel),
    zeitraum: `${MON[Number(monatISO.slice(5, 7)) - 1]} ${monatISO.slice(0, 4)}`, monat: monatISO,
    mandantId: m.id, mandant: m.name, anschrift: m.anschrift, betreiber: bt,
    positionen, netto, rabattBetrag, rabattText, steuersatz,
    steuer, brutto: Math.round((netto + steuer) * 100) / 100,
    standorte: p.standorte, personen: p.personen, tarif: p.t.name };
}

/* ==========================================================================
   ERWEITERTER RECHENKERN
   Krankmeldung und Ersatzsuche · Personenbezogene Einschränkungen ·
   Freigabe und Rückkanal · Ist-Erfassung · Verteilungsgerechtigkeit ·
   Anteilige Abrechnung
   ========================================================================== */

/** Rolle einer Person an einem Stichtag — Grundlage der anteiligen Abrechnung. */
export function rolleAm(p, d) {
  if (!p.rolleVerlauf || !p.rolleVerlauf.length) return (!p.rolleSeit || p.rolleSeit <= d) ? p.rolle : "mitarbeiter";
  let t = null;
  for (const z of p.rolleVerlauf) if (!z.ab || z.ab <= d) t = z;   // ohne Datum (Eintritt unbekannt): von Anfang an
  return t ? t.rolle : p.rolle;
}




export const offeneErfassung = (m, p, bis) => {
  const out = [];
  for (let d = addDays(bis, -13); d <= bis; d = addDays(d, 1)) {
    /* Abgeschlossener Monat (WP-16): keine Selbstauskunft mehr — der Server nimmt sie nicht an. */
    if (monatAbgeschlossen(m, d)) continue;
    const t = personTag(m, p, d);
    if (!t.dienstId) continue;
    /* WP-15: Ein abgelehnter oder zurückgezogener Antrag lässt sich neu stellen; offen/freigegeben/erfasst nicht. */
    const erf = m.erfassung && m.erfassung[`${p.id}|${d}`];
    if (erf && !(erf.selbstauskunft && ["abgelehnt", "zurueckgezogen"].includes(erf.selbstauskunft.status))) continue;
    /* Gestempelter Tag (auch: laufender Nachtdienst, vergessenes Gehen): Die Selbstauskunft lehnt der Server ab —
       „Zeiten bestätigen“ führte nur in diese Absage. Dieselbe Regel wie dort; der Weg ist die Korrektur am Stempel. */
    if (!stempelAbgleich(m, p.id, d).ok) continue;
    out.push(d);
  }
  return out;
};

/* ------------------ Personenbezogene Einschränkungen --------------------- */
/* Warnen statt sperren (E-19).

   Keine Regel verhindert die Entscheidung eines berechtigten Menschen.
   Jeder Befund trägt eine Stufe:
   - hinweis:  Information, nichts zu bestätigen
   - achtung:  betriebliche Vorgabe, Tarif oder Personalkonflikt — ein Klick
   - recht:    gesetzliche Vorgabe — „gelesen" ankreuzen, Grund freiwillig
   Die Maschine selbst (Planungsassistent) setzt weiter nur Einteilungen
   ohne Befund; der Mensch darf über den Warndialog abweichen. */
/** Die handelnde Person fürs Protokoll. `sitz.rolle` ist in der App immer „kunde" (nur der Betreiber weicht
    ab); die tatsächliche Rolle steht an der Person. */
export const handelndePerson = (sitz) => {
  const p = (sitz && sitz.person) || null;
  return { personId: p ? p.id : null, name: p ? `${p.vorname} ${p.nachname}` : "unbekannt",
    rolle: (p && p.rolle) || (sitz ? sitz.rolle : null) };
};

/* Stufen, Gründe und Protokolleinträge stehen in src/warnstufen.js. */






/** Die Befunde als Text — für alle Stellen, die nur den Wortlaut brauchen. */
/* Nur was ab „Achtung" wiegt; ein Hinweis (etwa „nicht bewertbar") hindert nicht. */
export const hindernisse = (m, p, d, da, opt) => hindernisBefunde(m, p, d, da, opt).filter((b) => stufeRang(b.stufe) >= 2).map((b) => b.text);

/** Der erste harte Schutzbefund (sperrt: true) oder null. Die Planungsaktionen
    prüfen ihn selbst noch einmal — der Warndialog ist nicht die einzige
    Schranke (Kette B; Vereinheitlichung WP-11). */
export const schutzSperre = (m, p, d, da) => (p && da && hindernisBefunde(m, p, d, da).find((b) => b.sperrt)) || null;

/**
 * Befunde für eine geplante Einteilung, wie der Warndialog sie braucht.
 * Ergänzt die Regelbefunde um den Hinweis, dass ein bestehender Dienst
 * ersetzt würde.
 */
export function befundeFuerEinteilung(m, personId, datum, dienstId) {
  const p = m.personen.find((x) => x.id === personId);
  const da = m.dienstarten.find((x) => x.id === dienstId);
  if (!p || !da) return { person: p || null, da: da || null, befunde: [], technisch: "Person oder Dienstart nicht gefunden" };
  const befunde = hindernisBefunde(m, p, datum, da);
  const vorher = personTag(m, p, datum).dienstId;
  if (vorher && vorher !== dienstId) {
    const alt = m.dienstarten.find((x) => x.id === vorher);
    befunde.push({ stufe: "hinweis", text: `ersetzt den geplanten ${alt ? alt.name : vorher}`, quelle: "Plan", art: "umteilung" });
  }
  /* Die Wochenstundengrenze (S2a): ein Hinweis, nichts zu bestätigen. Die
     Schutzbefunde selbst stehen schon in hindernisBefunde (schutzEinsatz) —
     nicht noch einmal (WP-11). */
  const grenze = stundengrenzeHinweis(p, da, datum, () => wochenStundenGeplant(m, p, datum));
  if (grenze) befunde.push({ stufe: "hinweis", text: grenze.text, quelle: SCHUTZ_QUELLE_NEUTRAL, art: "schutzhinweis" });
  return { person: p, da, befunde };
}

/** Hebt eine Abwesenheit für genau einen Tag auf (src/warnstufen.js). */
export const abwesenheitTagAufheben = (m, personId, datum) =>
  abwTagAufheben(m.abwesenheiten, personId, datum, () => uid("a"));

/**
 * Hält eine bestätigte Abweichung fest (Bestätigungsprotokoll). Ist eine
 * gesetzliche Vorgabe betroffen, unterrichtet der Server die Leitung.
 *
 * @param best   was der Warndialog zurückgibt: eintraege mit befunden, grund
 * @param wer    { personId, name, rolle } der bestätigenden Person
 * @param aktion Kennung der Planungsaktion, z. B. „einsprung"
 */
export function bestaetigungVermerken(m, best, wer, aktion) {
  const neu = bestaetigungsEintraege(best, wer, aktion,
    { neueId: () => uid("bs"), zeit: new Date().toISOString(), regelstand: REGELSTAND.version });
  if (!neu.length) return m;
  /* Die Mitteilung an die Leitung bei einem Rechtsverstoß erzeugt der Server
     beim Speichern (server/lib/bestaetigungen.mjs, WP-10 d.4) — auch für die
     Schichtverantwortung, deren Mitteilungen sonst nur in den eigenen
     Bereich gehen dürfen. Wer und Zeit des Eintrags setzt ebenfalls der Server. */
  return { ...m, bestaetigungen: [...neu, ...(m.bestaetigungen || [])].slice(0, 2000) };
}

/**
 * Offene Schutzkonflikte (Nachprüfung 948a4ba, A2): künftige Einteilungen,
 * denen eine harte Schutz- oder Einsatzregel der Person widerspricht — etwa
 * nachdem ein Mutterschutz eingetragen wurde, der immer gespeichert wird. Sie
 * bleiben sichtbar (Startseite, Monatsplan), bis umgeplant ist. Gerechnet für
 * Personen mit Schutzangaben oder Einsatzregeln: die Schichtfolge ein Jahr
 * voraus, ausdrückliche Einteilungen für den ganzen künftigen Zeitraum.
 * Schlüssel „personId|Datum". Die Rechnung steht in schutzkonflikteSchritte
 * (server/lib/fachpruefung.mjs) — dieselbe Quelle wie Server und Einsatzregeln.
 */
/** Der Plan der Oberfläche für die Konfliktrechnung (personTag, Abwesenheit frei). */
export const schutzkonfliktPlan = (m) => ({ heute: heute(),
  dienstAm: (p, d) => { const t = personTag(m, p, d); return t.abwesenheit ? null : t.dienstId; } });

/**
 * Offene Schutzkonflikte für eine Ansicht (Nachtrag WP-22b): entprellt
 * (250 ms nach der letzten Änderung) und in Häppchen gerechnet
 * (schutzkonflikteSchritte, höchstens SCHUTZKONFLIKT_HAEPPCHEN_MS am Stück),
 * damit der Plan beim Bearbeiten nicht ruckelt. Bis das Ergebnis da ist,
 * gilt das vorige.
 */
/* Der Haken selbst liegt in src/schutzkonflikte-hook.js (Verhalten dort geprüft): letzte Rechnung der Sitzung als
   Startwert, aktiv=false rechnet nicht, Abmelden und Rollenwechsel leeren das Gemerkte. */
export const useSchutzkonflikte = (sitz, aktiv = true) => useSchutzkonflikteBasis(sitz, aktiv, schutzkonfliktPlan, heute);

/**
 * Bestätigte Abweichungen, die im Plan noch wirken: Die Person hat an dem
 * Tag weiter genau diesen Dienst. Ist die Einteilung inzwischen geändert,
 * ist die Abweichung behoben und verschwindet von der Markierung.
 * Schlüssel „personId|Datum".
 */
export function offeneAbweichungen(m, von, bis) {
  const aus = new Map();
  for (const b of m.bestaetigungen || []) {
    if (!b || !b.personId || b.datum < von || b.datum > bis) continue;
    const p = m.personen.find((x) => x.id === b.personId);
    if (!p || personTag(m, p, b.datum).dienstId !== b.dienstId) continue;
    const k = `${b.personId}|${b.datum}`;
    if (!aus.has(k) || stufeRang(b.stufe) > stufeRang(aus.get(k).stufe)) aus.set(k, b);
  }
  return aus;
}


/* --------------------------- Freigabe und Rückkanal ---------------------- */
export const freigabeStand = (m, ym) => {
  const f = m && m.freigaben;
  return f && typeof f === "object" && !Array.isArray(f) && Object.hasOwn(f, ym) ? (f[ym] || null) : null;
};
export const istFreigegeben = (m, ym) => !!freigabeStand(m, ym);
/** Vorlauf in Tagen zwischen Änderung und betroffenem Diensttag. */
export const vorlauf = (datum) => between(heute(), datum);

/** Kennzahl Planungssicherheit: Anteil kurzfristiger Änderungen an allen Änderungen (ohne freiwillige Tausche). */
export function planungssicherheit(m, ym, grenze = 14) {
  const alle = (m.aenderungen || []).filter((a) => a.datum.slice(0, 7) === ym && a.quelle !== HERKUNFT_TAUSCH);
  const kurz = alle.filter((a) => a.vorlauf < grenze);
  const jePerson = {};
  for (const a of kurz) {
    const wert = (Object.hasOwn(jePerson, a.personId) ? jePerson[a.personId] : 0) + 1;
    Object.defineProperty(jePerson, a.personId, { value: wert, enumerable: true, writable: true, configurable: true });
  }
  return { gesamt: alle.length, kurzfristig: kurz.length,
    anteil: alle.length ? Math.round(kurz.length / alle.length * 100) : 0, jePerson, grenze };
}



/* --------------------------- Anteilige Abrechnung ------------------------ */
/**
 * Zählt Zugänge tagesgenau und mittelt über den Monat.
 * Ein am Zwanzigsten angelegter Zugang schlägt nur anteilig zu Buche.
 */
export function zugaengeAnteilig(m, ym) {
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const summe = {};
  for (const r of ROLLEN) if (!r.extern) summe[r.id] = 0;
  for (let i = 1; i <= n; i++) {
    const d = `${ym}-${pad(i)}`;
    for (const p of m.personen) {
      if (!imDienst(p, d)) continue;
      const r = rolleAm(p, d);
      if (summe[r] === undefined) summe[r] = 0;
      summe[r] += 1 / n;
    }
  }
  const out = {};
  for (const k of Object.keys(summe)) out[k] = Math.round(summe[k] * 1000) / 1000;
  return out;
}
export function preisAnteilig(db, m, ym, optionen = {}) {
  /* Anteilige Berechnung für unterjährig begonnene oder beendete Verträge.
     Standortpreise werden tagesgenau geteilt — wer am 15. dazukommt, zahlt
     den halben Monat. Einmalposten (einmalig === true) bleiben ungekürzt. */
  const p = preis(db, m, ym, optionen);
  const [y, mo] = ym.split("-").map(Number);
  const tage = dim_(y, mo - 1);
  const von = `${ym}-01`, bis = `${ym}-${pad(tage)}`;
  const start = m.seit && m.seit > von ? m.seit : von;
  const ende = m.bis && m.bis < bis ? m.bis : bis;
  if (p.tarifFehlt || start > bis || ende < von) return { ...p, anteil: 0, tage: 0, gesamtTage: tage,
    gesamt: 0, wirksam: 0 };
  const genutzt = between(start, ende) + 1;
  const anteil = Math.min(1, genutzt / tage);

  /* Die Vereinbarung wird für *diesen* Monat neu befragt, nicht aus preis()
     übernommen. Ein Betrieb kann im August kostenlos sein und im September
     zahlen — der Rechnungslauf im Oktober darf dann nicht die Augustlage
     verwenden. */
  const g = gestaltungMitOverride(m, p.tarifwert, ym, heute(), p.rechnung);
  const grund = g.netto;
  const nichtAnteilig = !g.frei && !g.ausgesetzt && g.netto > 0 ? einmaligSumme(p.rechnung) : 0;
  const laufend = Math.max(0, Math.round((grund - nichtAnteilig) * 100) / 100);
  const gesamtAnteilig = Math.round(Math.round(laufend * anteil * 100) + Math.round(nichtAnteilig * 100)) / 100;
  const zahlt = p.zahlt && !g.frei && !g.ausgesetzt;

  return { ...p, anteil, tage: genutzt, gesamtTage: tage, gestaltung: g,
    gesamt: gesamtAnteilig,
    wirksam: zahlt ? gesamtAnteilig : 0 };
}

/* ==========================================================================
   RECHENKERN — ZWEITE AUSBAUSTUFE
   Zuschläge · Freizeitausgleich · Kapazitätsvorschau · Jahresurlaubsrunde ·
   Planungsassistent · Eskalation bei Unterdeckung · Datenschutzbetrieb
   ========================================================================== */

/* ------------------------------- Zuschläge ------------------------------- */
/**
 * Zerlegt einen Dienst in Kalendertage und ordnet die Stunden zu.
 * Ein Nachtdienst von Samstag 21:30 bis Sonntag 07:15 zählt anteilig
 * als Samstags- und als Sonntagsarbeit.
 */
/* tagesanteile und zuschlagTagAddieren: server/lib/isteinfrieren.mjs (WP-16, Nachtrag M-neu-2). */
/** Die Zuschlagsbasis eines Monats (W9-Lohn 4): eingefroren oder, offen und mit Lohnschalter, die des Betriebs; sonst null. */
export function zuschlagsbasisFuer(m, ym) {
  const fb = eingefrorenerBetrieb(m, ym);
  if (fb) return fb.zb && typeof fb.zb === "object" ? fb.zb : null;
  return lohnSchalter("zuschlagsbasis") ? zuschlagsbasisRechnung(m) : null;
}
/* Lohnausgabe eines unvollendeten Monats (Betreiberentscheidung 2026-12-12 Nr. 5): keine künftige Planzeit. */
/** Läuft der Monat noch oder liegt er vor uns (und ist er nicht abgeschlossen)? */
export const monatUnvollendet = (m, ym, stichtag = heute()) => !monatAbgeschlossen(m, ym) && String(ym) >= stichtag.slice(0, 7);
/** Letzter Tag, den der Zwischenstand einer Lohnausgabe auch ohne bestätigte Ist-Zeit enthält: gestern. */
export const lohnBisTag = (stichtag = heute()) => addDays(stichtag, -1);
/**
 * Liegt der Dienst `da` vom Tag `d` noch (teilweise) vor uns? Künftige Tage immer; heute und ein Dienst von gestern über
 * Mitternacht, solange keine bestätigte Ist-Zeit vorliegt.
 */
function nochNichtGeleistet(m, p, d, da, stichtag) {
  if (d > stichtag) return true;
  const ist = m.erfassung && m.erfassung[`${p.id}|${d}`];
  if (ist && ist.bestaetigt) return false;
  if (d === stichtag) return true;
  if (d !== lohnBisTag(stichtag)) return false;
  const ende = (da.zweiterAbschnitt && da.zweiterAbschnitt.ende) || da.ende;
  return !!da.start && !!ende && ende <= da.start;
}
/** Zuschlagsrelevante Stunden einer Person in einem Monat. Mit `stichtag` nur die davor geleisteten Dienste. */
export function zuschlagStunden(m, p, ym, stichtag = null) {
  const ohneIst = !istVerfuegbar(m, p, zeitraumMonat(ym));
  return memo(m, `zus|${p.id}|${ym}|${stichtag || ""}`, () => {
    const [y, mo] = ym.split("-").map(Number);
    const n = dim_(y, mo - 1);
    const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0, gesamt: 0 };
    /* ZEIT-E (E6, Z47): offen mit heutigem Rechenstand (Zeitumstellung), abgeschlossen mit dem des Abschlusses. */
    const stand = zuschlagStand(m, ym);
    /* W9-Lohn 4: abgeschlossen die eingefrorene Zuschlagsbasis, offen die des Betriebs — nur mit dem Lohnschalter. */
    const zb = zuschlagsbasisFuer(m, ym);
    /* 5B (Rechenstand 5): Stunden, die nicht auf einer bestätigten Ist-Zeit beruhen — Plan oder vorläufiges Ist. */
    const herkunft = zuschlagHerkunftLeer();
    try {
      for (let i = 1; i <= n; i++) {
        const d = `${ym}-${pad(i)}`;
        /* Abgeschlossener Monat: der eingefrorene Dienst und seine Ist-Dauer (WP-16, Review H1). */
        const t = istTag(m, p, d);
        const da = t.da;
        if (!da || (stichtag && nochNichtGeleistet(m, p, d, da, stichtag))) continue;
        const gearbeitet = t.idn.std;
        r.gesamt += gearbeitet;
        zuschlagTagNachGrundlage(m, p, d, da, r, stand, zb, herkunft);
      }
    } catch (e) {
      /* P2-12 (Variante B): Ein Kalendertag, den es nicht gibt, wirft in zeitpunktAusWanduhr. Die Oberfläche bricht
         daran nicht ab, rechnet aber auch nicht still weiter: keine Zahlen, „nicht verfügbar" wie bei abschlussLuecke. */
      if (e instanceof RangeError && e.message === UNGUELTIGER_KALENDERTAG)
        return { nacht: null, sonntag: null, feiertag: null, samstag: null, gesamt: null, nichtVerfuegbar: true, ungueltigerKalendertag: true };
      throw e;
    }
    for (const k of Object.keys(r)) r[k] = Math.round(r[k] * 100) / 100;
    /* Abgeschlossener Monat (WP-16, Nachtrag M-neu-2): Nacht-, Sonn-, Feiertags- und Samstagsstunden wie zum
       Abschluss — Nachtfenster, Bundesland/Feiertage und Standort von damals. */
    const fm = eingefrorenerMonat(m, p, ym);
    if (fm && Array.isArray(fm.z)) [r.nacht, r.sonntag, r.feiertag, r.samstag] = fm.z.map((x) => Number(x) || 0);
    /* Freeze fehlt (N3): keine Zahlen statt 0. */
    if (abschlussLuecke(m, p, ym)) return { nacht: null, sonntag: null, feiertag: null, samstag: null, gesamt: null, nichtVerfuegbar: true, abschlussLuecke: true };
    /* Nacht-, Sonn- und Feiertagsanteile folgen dem Plan; die gearbeiteten
       Stunden gibt es ohne Ist-Daten nicht. */
    if (ohneIst) { r.gesamt = null; r.nichtVerfuegbar = true; }
    /* 5B (Gegenprüfung 4): Ohne Ist-Zugang wären es in einem offenen Monat Planwerte — keine Zuschläge, sondern „nicht
       verfügbar“. Abgeschlossene Monate bleiben, wie sie sind. */
    if (ohneIst && !monatAbgeschlossen(m, ym)) Object.assign(r, { nacht: null, sonntag: null, feiertag: null, samstag: null, ohneIstZugang: true });
    HERKUNFT.set(r, zuschlagHerkunftAnzeige(stand, fm, herkunft));
    return r;
  });
}
/* 5B: Herkunft je Ergebnis von zuschlagStunden — außerhalb des Ergebnisses, damit es (und alles, was daraus bytegleich
   bleiben muss: Hashes, Golden-Werte abgeschlossener Monate) unverändert bleibt. */
const HERKUNFT = new WeakMap();
/** Herkunft der Zuschlagsstunden einer Person im Monat (5B); null, wenn keine Zahlen vorliegen. */
export function zuschlagHerkunft(m, p, ym, stichtag = null) {
  return HERKUNFT.get(zuschlagStunden(m, p, ym, stichtag)) || null;
}
/**
 * Herkunft der Zuschlagsstunden (Betreiberentscheidung 13.12. Nr. 5B) für die Anzeige:
 *   { grundlage: "ist"|"plan-alt", plan: {Art: h}, vorlaeufig: {Art: h} }
 * Abgeschlossen aus dem Freeze (`zh`), offen gerechnet — beides gleich (abgeschlossen = offen). Rechenstand unter 5 (Altabschluss): „plan-alt“ — alle
 * Zuschläge lagen damals auf der Planlage, eine Aufteilung gibt es nicht.
 */
function zuschlagHerkunftAnzeige(stand, fm, herkunft) {
  const arten = ["nacht", "sonntag", "feiertag", "samstag"];
  const rund = (x) => Object.fromEntries(arten.map((k) => [k, Math.round((Number(x[k]) || 0) * 100) / 100]));
  if (stand < 5) return { grundlage: "plan-alt", plan: null, vorlaeufig: null };
  if (fm) {
    const zh = fm.zh && typeof fm.zh === "object" ? fm.zh : {};
    const aus = (a) => Object.fromEntries(arten.map((k, i) => [k, Array.isArray(a) ? Number(a[i]) || 0 : 0]));
    return { grundlage: "ist", plan: aus(zh.p), vorlaeufig: aus(zh.v) };
  }
  return { grundlage: "ist", plan: rund(herkunft.plan), vorlaeufig: rund(herkunft.vorlaeufig) };
}
/** Ein Satz zur Herkunft der Zuschlagsstunden einer Person (leer, wenn alles auf bestätigtem Ist beruht). */
export function zuschlagHerkunftText(h) {
  if (!h) return "";
  if (h.grundlage === "plan-alt") return "Zuschläge nach Planlage (Abschluss vor Rechenstand 5).";
  const namen = { nacht: "Nacht", sonntag: "Sonntag", feiertag: "Feiertag", samstag: "Samstag" };
  const teil = (x) => Object.entries(x || {}).filter(([, v]) => v > 0).map(([k, v]) => `${namen[k]} ${String(v).replace(".", ",")} h`).join(", ");
  const pl = teil(h.plan), vl = teil(h.vorlaeufig);
  return [pl && `nach Plan: ${pl}`, vl && `nach Plan, Ist-Eintrag nicht übernommen: ${vl}`].filter(Boolean).join("; ");
}
/** Summe der Herkunft über alle Personen des Monats als Zeile fürs Blatt (5B); leer, wenn alles auf bestätigtem Ist beruht. */
export function zuschlagHerkunftZeilen(m, ym) {
  const summe = { grundlage: "ist", plan: {}, vorlaeufig: {} };
  for (const p of m.personen || []) {
    if (abschlussLuecke(m, p, ym)) continue;
    const h = zuschlagHerkunft(m, p, ym);
    if (!h) continue;
    if (h.grundlage === "plan-alt") return [`Zuschlagsgrundlage: ${zuschlagHerkunftText(h)}`];
    for (const q of ["plan", "vorlaeufig"]) for (const [k, v] of Object.entries(h[q] || {}))
      summe[q][k] = Math.round(((summe[q][k] || 0) + v) * 100) / 100;
  }
  const t = zuschlagHerkunftText(summe);
  return t ? [`Zuschlagsstunden ohne gültige Ist-Zeit — ${t}.`] : [];
}
/** Fester Hinweis zur Grundlage der Zuschläge (5B) — eine Stelle für Abrechnungsdaten und Lohnausgabe. */
export const ZUSCHLAG_GRUNDLAGE_HINWEIS = "Nacht-, Sonntags- und Feiertagszuschläge derzeit nach Ist-Zeiten (bestätigt, ohne Prüfangabe oder "
  + "automatisch aus den Stempeln übernommen und nicht geprüft); sonst nach Plan (gekennzeichnet). Samstag nach Plan (fachlich offen). Steuerliche Behandlung (§ 3b EStG) prüft das Lohnbüro.";
/** Der Hinweis nur, wenn der Monat mit Rechenstand ≥ 5 rechnet (offen immer; abgeschlossen nach seinem Rechenstand) — sonst leer wie vor 5B. */
export const zuschlagGrundlageHinweis = (m, ym) => (zuschlagStand(m, ym) >= 5 ? ZUSCHLAG_GRUNDLAGE_HINWEIS : "");

/**
 * Bewertet die Zuschläge in Ausgleichsstunden.
 * Bewusst ohne Entgelt: Löhne gehören in die Lohnabrechnung, nicht in die Planung.
 * Ausgegeben wird, was die Lohnstelle braucht — Stunden je Zuschlagsart.
 */
export function zuschlagWert(m, p, ym, stichtag = null) {
  const std = zuschlagStunden(m, p, ym, stichtag);
  /* P2-12 (Folgepunkt (3) Review #344): Ein Kalendertag, den es nicht gibt, liefert keine Stunden — dann auch keine
     Zeilen mit 0 und keine Summe, sondern „nicht verfügbar" (std[art] wäre null und || 0 rechnete still weiter). Je
     aktiver Regel bleibt eine Zeile ohne Wert (null, angezeigt „–"), damit Spalten einer Ausgabe nicht verrutschen. */
  if (std && (std.ungueltigerKalendertag || std.ohneIstZugang)) {
    const fbU = eingefrorenerBetrieb(m, ym);
    const regelnU = fbU && Array.isArray(fbU.zs) ? fbU.zs : m.zuschlaege;
    return { std, zeilen: (regelnU || []).filter((z) => z.aktiv).map((z) => ({ regel: z, stunden: null, wert: null })),
      summe: null, nichtVerfuegbar: true };
  }
  /* Abgeschlossener Monat: die Zuschlagsregeln zum Abschluss (M-neu-2). */
  const fb = eingefrorenerBetrieb(m, ym);
  /* Schema ≥ 2 ohne eingefrorene Regeln (WP-16, Nachtrag dritter Review M-1, P7): nicht die heutigen Regeln
     rückwirkend anwenden, sondern „nicht verfügbar". */
  const st = freezeStatus(m, ym);
  if (st && (st.unbekannt || (st.schema >= 2 && !(fb && Array.isArray(fb.zs)))))
    return { std, zeilen: [], summe: null, nichtVerfuegbar: true };
  const regeln = fb && Array.isArray(fb.zs) ? fb.zs : m.zuschlaege;
  const r2Z = (x) => (Number.isFinite(x) && x !== 0 ? Math.round(Number((x * 100).toPrecision(15))) / 100 : 0);
  const zeilen = (regeln || []).filter((z) => z && z.aktiv).map((z) => {
    const h = Number.isFinite(std[z.art]) ? std[z.art] : 0;
    const satz = typeof z.prozent === "number" && Number.isFinite(z.prozent) ? z.prozent : null;
    if (satz === null) {
      return { regel: z, stunden: r2Z(h), wert: null, unbestimmt: true };
    }
    const wert = h !== 0 && satz !== 0 ? Math.round(Number((h * satz).toPrecision(15))) / 100 : 0;
    return { regel: z, stunden: r2Z(h), wert };
  });
  if (zeilen.some((l) => l.wert === null)) {
    return { std, zeilen, summe: null, nichtVerfuegbar: true };
  }
  return { std, zeilen, summe: r2Z(zeilen.reduce((a, l) => a + l.wert, 0)) };
}

/* --------------------------- Freizeitausgleich --------------------------- */
/** Wie viele Freischichten baut das Konto bis auf die Zielgröße ab? */
export function ausgleichBedarf(m, p, ym) {
  const kto = stundenkonto(m, p, ym);
  const grenze = (m && m.einstellungen && m.einstellungen.ausgleichGrenze) || 40;
  /* Harte Grenze (server/lib/kontogrenzen.mjs): nur mit hinterlegtem Wert kommen `hart` und `ueberHart` dazu — sonst wie bisher. */
  const hart = kontoGrenzen(m).hart;
  const ktoGueltig = typeof kto === "number" && Number.isFinite(kto);
  const mitHart = hart === null ? {} : {
    hart,
    ueberHart: !ktoGueltig ? null : (kto > hart ? Math.round((kto - hart) * 10) / 10 : 0),
  };
  if (!ktoGueltig) {
    return { kto: null, grenze, ueber: null, schichten: null, faellig: false, nichtVerfuegbar: true, ...mitHart };
  }
  if (kto <= 0) return { kto, grenze, ueber: 0, schichten: 0, faellig: false, ...mitHart };
  const mittel = m.dienstarten.filter((d) => !d.posten).reduce((a, d) => a + dauer(d), 0)
    / Math.max(1, m.dienstarten.filter((d) => !d.posten).length);
  return { kto, grenze, ueber: Math.round(Math.max(0, kto - grenze) * 10) / 10,
    schichten: Math.ceil(kto / Math.max(1, mittel)), faellig: kto > grenze, mittel, ...mitHart };
}
/** Nächste geplante Diensttage, die sich als Freischicht eignen. */
export function ausgleichTage(m, p, ab, anzahl = 10) {
  const out = [];
  for (let i = 0; i < 120 && out.length < anzahl; i++) {
    const d = addDays(ab, i);
    const t = personTag(m, p, d);
    if (!t.dienstId || t.abwesenheit) continue;
    const b = besetzung(m, d)[t.dienstId];
    if (!b || b.bedarfOffen || !Number.isFinite(b.diff)) {
      out.push({ datum: d, dienstId: t.dienstId, puffer: null, moeglich: false });
      continue;
    }
    out.push({ datum: d, dienstId: t.dienstId, puffer: b.diff, moeglich: b.diff > 0 });
  }
  return out;
}

/* --------------------------- Kapazitätsvorschau -------------------------- */
/**
 * Beantwortet die Frage, die vor jeder Genehmigung steht:
 * Wenn ich die offenen Anträge bewillige — trage ich die kommenden Wochen noch?
 */
function zaehleBesetzungsBefunde(m, d) {
  const b = besetzung(m, d);
  let anzahl = 0;
  for (const k of Object.keys(b)) {
    const e = b[k];
    if (e.diff < 0) anzahl += 1;
    const qual = e.qual;
    if (Array.isArray(qual)) {
      for (let i = 0; i < qual.length; i += 1) {
        if (!qual[i].ok) anzahl += 1;
      }
    }
  }
  return anzahl;
}

export function vorschau(m, wochen = 8) {
  return memo(m, `vor|${wochen}`, () => {
    const start = montag(heute());
    const offen = (Array.isArray(m.anfragen) ? m.anfragen : []).filter((a) => a && a.status === "offen" && a.typ === "abwesenheit");
    const mitAntraegen = offen.length
      ? { ...m, abwesenheiten: [...(Array.isArray(m.abwesenheiten) ? m.abwesenheiten : []),
        ...offen.map((a) => ({ id: `p_${a.id}`, personId: a.personId, art: a.art, von: a.von, bis: a.bis, notiz: "beantragt" }))] }
      : m;
    const out = [];
    for (let w = 0; w < wochen; w++) {
      const von = addDays(start, w * 7), bis = addDays(von, 6);
      const betroffen = offen.filter((a) => a.von <= bis && a.bis >= von);
      let jetzt = 0, dann = 0;
      for (let i = 0; i < 7; i += 1) {
        const d = addDays(von, i);
        const jTag = zaehleBesetzungsBefunde(m, d);
        jetzt += jTag;
        if (betroffen.length && betroffen.some((a) => a.von <= d && a.bis >= d)) {
          dann += zaehleBesetzungsBefunde(mitAntraegen, d);
        } else {
          dann += jTag;
        }
      }
      out.push({ kw: w, von, bis, jetzt, dann,
        neu: Math.max(0, dann - jetzt), antraege: betroffen.length,
        status: dann > jetzt ? "danger" : jetzt ? "warn" : "ok" });
    }
    return { wochen: out, offen };
  });
}

/* --------------------------- Jahresurlaubsrunde -------------------------- */
/** Überschneidungen der Wünsche je Einheit und Tag — Grundlage der Entscheidung. */
export function urlaubskonflikte(m) {
  const r = m.urlaubsrunde;
  if (!r) return [];
  const proTag = {};
  for (const w of r.wuensche) {
    if (w.status === "abgelehnt") continue;
    const p = m.personen.find((x) => x.id === w.personId);
    if (!p) continue;
    for (let d = w.von; d <= w.bis; d = addDays(d, 1)) {
      const eid = einheitAm(p, d) || "?";
      const k = `${eid}|${d}`;
      (proTag[k] = proTag[k] || []).push(w);
    }
  }
  const out = [];
  for (const [k, liste] of Object.entries(proTag)) {
    const [eid, d] = k.split("|");
    const grenze = (r.kontingent && r.kontingent[eid]) || m.einstellungen.maxUrlaubJeEinheit;
    /* Plätze belegen Personen: zwei überlappende Wünsche derselben Person sind ein Platz. */
    const anzahl = new Set(liste.map((w) => w.personId)).size;
    if (anzahl > grenze) out.push({ einheitId: eid, datum: d, anzahl, grenze, wuensche: liste });
  }
  out.sort((a, b) => (a.datum < b.datum ? -1 : 1));
  return out;
}
/**
 * Vorrangregel: wer im Vorjahr zurückstecken musste, kommt zuerst.
 * Danach die niedrigere selbstvergebene Priorität, danach das ältere Eingangsdatum.
 */
export function urlaubsRang(m, w) {
  const p = m.personen.find((x) => x.id === w.personId);
  const zurueck = ((m.urlaubsrunde && m.urlaubsrunde.vorjahrZurueck) || []).includes(w.personId) ? 0 : 1;
  return [zurueck, w.prio || 3, w.erstellt || "", p ? p.nachname : ""];
}

/* --------------------------- Planungsassistent --------------------------- */
/** Aufwand der Verdrängungsprüfung in planeMonat je Aufruf (Personenprüfungen; Review #577). `grenzen.verdraengungAufwand` setzt ihn je Aufruf (Prüfungen). */
export const PLANEMONAT_VERDRAENGUNG_AUFWAND = 1000000;
/** Aufwand der Vorwärtsprüfung (Dienste in Folge nach dem Tag; Betreiberentscheidung 26.11.) je Aufruf in Tagesprüfungen; `grenzen.folgeAufwand`
    setzt ihn je Aufruf. Eigener Zähler nach demselben Muster, damit die Verdrängungsprüfung ohne Posten weiter ohne jeden Aufwand bleibt. */
export const PLANEMONAT_FOLGE_AUFWAND = 1000000;
/** Aufwand der Planbefundprüfung (Nachtdienste in Folge, § 11 ArbZG; Betreiberentscheidung 26.11. Variante A) je Aufruf in Personentagen
    (planbefundeNeu meldet je Einteilung die Obergrenze der Tage an, die eine Regel betrachtet; Review #588 B-3); `grenzen.planbefundAufwand`
    setzt ihn je Aufruf. Eigener Zähler nach demselben Muster; dieselbe Grenze wie im Planer. */
export const PLANEMONAT_PLANBEFUND_AUFWAND = PLANBEFUND_GRENZE;
/* Budget ohne Rechenleistung (0) für die Mitgliederprüfung der Verdrängung: Vorgaben werden dort nicht gerechnet (sie hängen nur am eigenen,
   unveränderten Plan); das eine Monatsbudget von planeMonat bleibt das einzige, das Arbeit für Vorgaben leistet. */
const leeresVorgabenBudget = () => neuesVorgabenBudget(0);
/**
 * Füllt offene Stellen eines Monats automatisch.
 * Nutzt dieselbe Bewertung wie die Ersatzsuche und meldet, was offen bleibt.
 * Rechnet mit vorab ermittelten Konten, sonst wäre der Durchlauf zu langsam.
 *
 * Tageswünsche der Beschäftigten (`m.wuensche`; Aufbereitung und Fairnessgewicht: server/lib/engine/wunsch.mjs, dieselbe Quelle wie der Planer):
 * ein weiches Ziel, nur als AUSWAHL unter den zulässigen Kandidaten einer Stelle — wer an dem Tag arbeiten möchte zuerst, wer lieber nicht
 * arbeitet zuletzt (je nach Gewicht; bei Gleichstand die Reihenfolge der Ersatzsuche). Keine Prüfung wird gelockert, keine Stelle bleibt wegen
 * eines Wunsches offen, und fehlt der Stelle eine geforderte Qualifikation, kommen zuerst die Personen, die sie mitbringen. Abwesenheit geht vor.
 * Ergebnis `tageswunsch` (nur mit Tageswünschen im Monat): Zählwerte über den Betrieb auf dem Stand mit allen Vorschlägen, unter der
 * Mindestgruppe (k = 5) keine Zahlen — nie eine Person, ein Tag oder ein Gewicht. Ohne Tageswunsch im Monat: Ergebnis wie bisher (kein Feld).
 */
export function planeMonat(m, ym, grenzen = {}) {
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const tw0 = tageswunschVorbereiten(m, Array.from({ length: n }, (_, i) => `${ym}-${pad(i + 1)}`));
  const tw = tw0 && !tw0.status ? tw0 : null;
  const maxProPerson = grenzen.maxProPerson || 3;
  const abTag = typeof grenzen.abTag === "string" && grenzen.abTag ? grenzen.abTag : null;
  /* WP-I5: ein Budget für den ganzen Monat (nicht je Suchschritt); ohne Mensch: ungeprüfte Muss-Vorgaben lassen die Lücke offen.
     WP-I7: `grenzen.aggregate` (nur ausdrücklich; Vorgabe AUS) rechnet Zählregeln über 62 Tage mit den Aggregaten des Planer-Kerns. */
  const ctx = { konten: new Map(), einspruenge: {}, nachtAnzahl: new Map(), vorgabenBudget: neuesVorgabenBudget(undefined, { aggregate: grenzen.aggregate === true }), vorgabenAutomatisch: true };
  const jahr = Number(ym.slice(0, 4));
  for (const p of m.personen) {
    ctx.konten.set(p.id, kontoPrognose(m, p, ym));
    ctx.nachtAnzahl.set(p.id, nachtJahr(m, p, jahr).anzahl);
  }
  for (const e of m.einspruenge || []) ctx.einspruenge[e.personId] = (ctx.einspruenge[e.personId] || 0) + 1;
  const werte = [...ctx.konten.values()].filter((k) => k !== null).sort((a, b) => a - b);
  ctx.median = werte.length ? werte[Math.floor(werte.length / 2)] : 0;
  ctx.mittelEinspruenge = m.personen.length ? (m.einspruenge || []).length / m.personen.length : 0;
  const nw = [...ctx.nachtAnzahl.values()].filter((k) => k !== null);
  ctx.nachtMittel = nw.length ? nw.reduce((a, b) => a + b, 0) / nw.length : 0;

  let arbeit = { ...m, abweichungen: { ...m.abweichungen } };
  const gesetzt = [];
  const offen = [];
  const jePerson = {};

  /* Verdrängung (Review #577, Betreiberentscheidung 26.11.): Mit Posten kann eine Einteilung eine Person der Rotation aus der
     Postenbesetzung auf ihren Quelldienst verdrängen. Nach jeder Einteilung wird der Tag frisch gegen den Bestand gerechnet (verdraengt,
     dieselbe Prüfung wie im Planer-Kern); jede veränderte Person wird für ihren neuen Dienst geprüft wie eine Einteilung (hindernisBefunde,
     Automatik: Muss ungeprüft = Achtung). Ab Achtung, ohne Dienst danach oder nicht prüfbar: die Einteilung wird NICHT gesetzt, die Stelle
     bleibt offen mit Grund (fail-closed). Hinweise (Soll) stehen beim Grund der Einteilung. Ohne Posten ändert eine Einteilung niemand
     anderen: keine Prüfung, kein Aufwand, Ergebnis wie bisher. Aufwand: EIN Budget je Aufruf in Personenprüfungen (Vergleich des Tags
     = P, Prüfung einer verdrängten Person = 1), vor der Arbeit angemeldet; reicht es nicht, wird nicht eingeteilt (Grund „aufwand“).
     Delta-Review #579 B-1: Eine Verdrängung ändert auch, WER in einem Dienst steht (Posten: die eingeteilte Person rückt nach, die
     verdrängte geht). Davon hängen Befunde von Personen mit UNVERÄNDERTEM Dienst ab (keinAlleindienst über alleinOhnePartner; Branchen-
     hinweise). Deshalb werden bei einer Verdrängung zusätzlich alle Personen jedes Dienstes geprüft, dessen Besetzung am Tag sich durch
     diese Einteilung geändert hat (auch die eingeteilte Person selbst): Befunde ab Achtung auf dem neuen Stand, die auf dem Stand davor
     nicht bestanden, lehnen die Einteilung ab (Grund „verdraengung“). Vorgaben gehen dort nicht ein: Sie hängen nur vom eigenen Plan der
     Person ab, der unverändert ist (die eingeteilte Person wurde dafür schon in der Ersatzsuche geprüft); eigenes leeres Budget ohne
     Automatik, kein Verbrauch des Monatsbudgets. Kosten: 2 je Person (vorher, nachher), vorab angemeldet. */
  const mitPosten = m.dienstarten.some((x) => x && x.posten);
  const P = Math.max(1, m.personen.length);
  const aufwandGrenze = Number.isInteger(grenzen.verdraengungAufwand) && grenzen.verdraengungAufwand >= 0 ? Math.min(grenzen.verdraengungAufwand, PLANEMONAT_VERDRAENGUNG_AUFWAND) : PLANEMONAT_VERDRAENGUNG_AUFWAND;
  let aufwandRest = aufwandGrenze;
  const leisten = (k) => { if (aufwandRest < k) { aufwandRest = -1; return false; } aufwandRest -= k; return true; };
  /* Vorwärtsprüfung (Betreiberentscheidung 26.11.): Eine Einteilung an d verlängert eine Folge bestehender Dienste derselben Person NACH d;
     „folge“ zählt nur rückwärts, den späteren Tag prüfte niemand. folgeVorwaerts (einsatz.mjs) prüft die betroffenen späteren Tage frisch
     mit hindernisBefunde (Stand davor gegen Stand mit der Einteilung). Ein neuer Befund ab Achtung ⇒ dieser Kandidat nicht, der nächste
     (die Stelle bleibt nicht unnötig offen); scheitern alle, bleibt sie offen mit Grund „folgeVorwaerts“. Ohne Dienst der Person an d+1:
     keine Prüfung, kein Aufwand, Ergebnis wie bisher. Aufwand: eigener Zähler je Aufruf (2 je geprüftem Tag, vorab angemeldet); reicht er
     nicht, wird nicht eingeteilt (Grund „aufwand“). */
  const folgeGrenze = Number.isInteger(grenzen.folgeAufwand) && grenzen.folgeAufwand >= 0 ? Math.min(grenzen.folgeAufwand, PLANEMONAT_FOLGE_AUFWAND) : PLANEMONAT_FOLGE_AUFWAND;
  let folgeRest = folgeGrenze;
  const folgeLeisten = (k) => { if (folgeRest < k) { folgeRest = -1; return false; } folgeRest -= k; return true; };
  /* Planbefunde (Betreiberentscheidung 26.11. Variante A): `nachtfolge` (betrieblich), `sonntagsfrei` und `ersatzruhe` (§ 11 ArbZG) kennt
     hindernisBefunde nicht. planbefundeNeu (einsatz.mjs) prüft sie auf dem Stand davor und mit der Einteilung (Nachtlauf durch d länger
     als die Grenze; Jahresbilanz unter 15 freien Sonntagen; neuer fehlender Ersatzruhetag in einer Monatsansicht der Prüfung) oder die
     Regel ist nicht bewertbar: dann wird der nächste Kandidat versucht; scheitern alle, bleibt die Stelle offen mit der Regel als Grund.
     Ohne neuen Nacht- oder Arbeitstag keine Arbeit. Eigener Zähler in Personentagen. */
  const planGrenze = Number.isInteger(grenzen.planbefundAufwand) && grenzen.planbefundAufwand >= 0 ? Math.min(grenzen.planbefundAufwand, PLANEMONAT_PLANBEFUND_AUFWAND) : PLANEMONAT_PLANBEFUND_AUFWAND;
  let planRest = planGrenze;
  const planLeisten = (k) => { if (planRest < k) { planRest = -1; return false; } planRest -= k; return true; };
  const bestand = { ...m, abweichungen: { ...m.abweichungen } };
  const eigene = new Set();
  /** null = niemand verdrängt oder alle Verdrängten bestehen; sonst der Grund, weshalb die Einteilung nicht gesetzt wird. */
  const ohneVorgaben = () => ({ vorgabenBudget: leeresVorgabenBudget(), vorgabenAutomatisch: false });
  /** Befunde ab Achtung ohne Vorgaben als Schlüssel (Regel und Text). */
  const harte = (st, p, d, dx) => new Set(hindernisBefunde(st, p, d, dx, ohneVorgaben())
    .filter((x) => hindertVorschlag(x) && !String(x.regel).startsWith("vorgabe")).map((x) => `${x.regel}|${x.text}`));
  const verdraengungPruefen = (stand, vorher, d, hinweise) => {
    const liste = [];
    if (!verdraengt(bestand, stand, d, eigene, liste)) return null;
    /* B-1: Personen in Diensten, deren Besetzung sich durch diese Einteilung geändert hat (ohne die Verdrängten, die unten voll geprüft werden). */
    const verdrId = new Set(liste.map((v) => v.person.id));
    const bAlt = besetzung(vorher, d), bNeu = besetzung(stand, d);
    const mitglieder = [];
    for (const dx of m.dienstarten) {
      const a = (bAlt[dx.id] ? bAlt[dx.id].personen : []).map((x) => x.id).sort().join("|");
      const nl = bNeu[dx.id] ? bNeu[dx.id].personen : [];
      if (a === nl.map((x) => x.id).sort().join("|")) continue;
      for (const x of nl) if (!verdrId.has(x.id)) mitglieder.push({ person: x, da: dx });
    }
    if (!leisten(2 * mitglieder.length)) return "aufwand";
    for (const { person, da: dx } of mitglieder) {
      const alt = harte(vorher, person, d, dx);
      for (const k of harte(stand, person, d, dx)) if (!alt.has(k)) return "verdraengung";
    }
    const neu = [];
    for (const v of liste) {
      const daN = v.nachher ? m.dienstarten.find((x) => x.id === v.nachher) : null;
      if (!daN) return "verdraengung";               // ohne Dienst danach (oder unbekannter Dienst): ungeprüft, nicht setzen
      if (!leisten(1)) return "aufwand";
      const bef = hindernisBefunde(stand, v.person, d, daN, { vorgabenBudget: ctx.vorgabenBudget, vorgabenAutomatisch: true });
      if (bef.some(hindertVorschlag)) return bef.some((x) => x.regel === "vorgabeOffen") && ctx.vorgabenBudget.ausgeschoepft ? "vorgabe" : "verdraengung";
      /* Vorwärts: wer an d neu einen Dienst bekommt (vorher frei, hineingezogen), verlängert ggf. eine Folge danach wie eine Einteilung. */
      if (!v.vorher) {
        const f = folgeVorwaerts(vorher, v.person, d, daN, folgeLeisten, stand);
        if (f) return f === "aufwand" ? "aufwand" : "folgeVorwaerts";
      }
      /* Planbefunde des neuen Dienstes (Nachtdienste in Folge, § 11 ArbZG) wie bei einer Einteilung. */
      const z = planbefundeNeu(vorher, v.person, d, daN, planLeisten, stand);
      if (z) return z === "aufwand" ? "aufwand" : z.regel;
      neu.push(`verdrängt ${v.person.vorname} ${v.person.nachname} in ${daN.kurz || daN.name}`, ...bef.map((x) => `Hinweis: ${x.text}`));
    }
    hinweise.push(...neu);
    return null;
  };

  for (let i = 1; i <= n; i++) {
    const d = `${ym}-${pad(i)}`;
    if (abTag && d < abTag) continue;
    for (const da of m.dienstarten) {
      if (da && da.archiviert === true) continue;   // W196 (F31 a): archivierte Dienstarten nicht anbieten (wie planer.mjs)
      let schutz = 0;
      while (schutz++ < 12) {
        const b = besetzung(arbeit, d)[da.id];
        if (b.diff >= 0 && !b.qualFehlt) break;
        let kand = ersatzVorschlaege(arbeit, d, da.id, ctx)
          .filter((x) => x.moeglich && (jePerson[x.person.id] || 0) < maxProPerson);
        /* Tageswünsche: Reihenfolge unter den zulässigen Kandidaten (nie die Zulässigkeit); eine fehlende Qualifikation der Stelle geht vor. */
        const gereiht = tageswunschReihung(tw, d, kand);
        if (gereiht !== kand) {
          const fehlQ = b.qualFehlt ? b.qual.filter((q) => !q.ok).map((q) => q.qid) : [];
          const bringt = (x) => fehlQ.some((q) => qualGueltig(arbeit, x.person, q, d));
          kand = fehlQ.length ? [...gereiht.filter(bringt), ...gereiht.filter((x) => !bringt(x))] : gereiht;
        }
        if (!kand.length) {
          /* Grund „vorgabe“, wenn das Monatsbudget der Vorgaben aufgebraucht ist: Der Rest bleibt wegen der Rechengrenze offen (nicht wegen fehlender Personen). */
          offen.push({ datum: d, dienstId: da.id, fehlt: Math.max(0, -b.diff), qualFehlt: b.qualFehlt, ...(ctx.vorgabenBudget.ausgeschoepft ? { grund: "vorgabe" } : {}) });
          break;
        }
        /* Vorwärtsprüfung und Planbefunde je Kandidat in der Reihenfolge der Ersatzsuche: der erste ohne neuen Befund. */
        let beste = null, folgeGrund = null;
        for (const x of kand) {
          const f = folgeVorwaerts(arbeit, x.person, d, da, folgeLeisten);
          const z = f === null ? planbefundeNeu(arbeit, x.person, d, da, planLeisten) : null;
          if (f === null && z === null) { beste = x; break; }
          folgeGrund = f === "aufwand" || z === "aufwand" ? "aufwand" : f ? "folgeVorwaerts" : z.regel;
          if (folgeGrund === "aufwand") break;
        }
        if (!beste) { offen.push({ datum: d, dienstId: da.id, fehlt: Math.max(0, -b.diff), qualFehlt: b.qualFehlt, grund: folgeGrund }); break; }
        /* Verdrängung (Review #577): Arbeit vorab anmelden (Vergleich des Tags, P Personen); reicht es nicht, wird nicht eingeteilt. */
        if (mitPosten && !leisten(P)) { offen.push({ datum: d, dienstId: da.id, fehlt: Math.max(0, -b.diff), qualFehlt: b.qualFehlt, grund: "aufwand" }); break; }
        const vorher = arbeit;
        const schluessel = `${beste.person.id}|${d}`;
        arbeit = { ...arbeit, abweichungen: { ...arbeit.abweichungen, [schluessel]: da.id } };
        /* WP-I7: Aggregate wandern zum neuen Stand, nur dieser Tag wird nachgelesen (mit Posten bei allen Personen; ohne Aggregate: nichts). */
        vorgabenPlanFortschreiben(ctx.vorgabenBudget, vorher, arbeit, [{ personId: beste.person.id, tag: d }]);
        eigene.add(schluessel);
        const hinweiseVerdraengt = [];
        const pruef = mitPosten ? verdraengungPruefen(arbeit, vorher, d, hinweiseVerdraengt) : null;
        if (pruef) {
          /* Durchgefallen oder nicht prüfbar: diese Einteilung NICHT setzen (fail-closed), die Stelle bleibt offen mit Grund.
             Der alte Stand gilt weiter; seine Aggregate kommen zurück (dieser Tag wird nachgelesen). */
          eigene.delete(schluessel);
          vorgabenPlanFortschreiben(ctx.vorgabenBudget, arbeit, vorher, [{ personId: beste.person.id, tag: d }]);
          arbeit = vorher;
          offen.push({ datum: d, dienstId: da.id, fehlt: Math.max(0, -b.diff), qualFehlt: b.qualFehlt, grund: pruef });
          break;
        }
        jePerson[beste.person.id] = (jePerson[beste.person.id] || 0) + 1;
        gesetzt.push({ personId: beste.person.id, name: `${beste.person.vorname} ${beste.person.nachname}`,
          datum: d, dienstId: da.id, punkte: beste.punkte, grund: [...beste.gruende.slice(0, 2), ...hinweiseVerdraengt].join(" · ") });
      }
    }
  }
  return { gesetzt, offen, abweichungen: arbeit.abweichungen,
    betroffene: Object.keys(jePerson).length, ym,
    ...(tw0 ? { tageswunsch: tageswunschZaehlwerte(tw0, arbeit, kleingruppeK(m)) } : {}) };
}

/* ------------------- Eskalation bei nicht deckbarer Lücke ---------------- */
export const unterschreitungAm = (m, d, dienstId) =>
  (m.unterschreitungen || []).find((u) => u.datum === d && u.dienstId === dienstId) || null;
/** Nachweisliste für Aufsicht und Personalvertretung. */
export function unterschreitungsNachweis(m, von, bis) {
  const zeilen = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const b = besetzung(m, d);
    for (const k of Object.keys(b)) {
      const e = b[k];
      if (e.diff >= 0 && !e.qualFehlt) continue;
      const u = unterschreitungAm(m, d, k);
      zeilen.push({ datum: d, dienst: e.da.name, ist: e.anzahl, soll: e.soll,
        qualFehlt: e.qualFehlt, dokumentiert: !!u, grund: u ? u.grund : "", durch: u ? u.durch : "" });
    }
  }
  return zeilen;
}

/* ---------------------------- Datenschutzbetrieb ------------------------- */
/** Auskunft nach Artikel 15 — alles, was zu einer Person gespeichert ist. */
export function datenauskunft(m, personId) {
  const p = m.personen.find((x) => x.id === personId);
  if (!p) return "";
  const z = [];
  z.push(`Datenauskunft · ${m.name}`, `Erstellt am ${fDatum(heute())}`, "");
  z.push("STAMMDATEN");
  z.push(`Name: ${p.vorname} ${p.nachname}`, `E-Mail: ${p.email || "—"}`, `Funktion: ${p.funktion}`,
    `Zugangsart: ${rollenName(m, p.rolle)}`, `Eintritt: ${fDatum(p.eintritt)}`,
    `Austritt: ${p.austritt ? fDatum(p.austritt) : "—"}`,
    `Wochenstunden: ${n1(p.wochenstunden)}`, `Urlaubsanspruch: ${p.urlaubsanspruch} Tage`);
  z.push("", "ZUGEHÖRIGKEIT");
  p.zugehoerigkeit.forEach((x) => z.push(`  ab ${fDatum(x.ab)}: ${(m.einheiten.find((e) => e.id === x.einheitId) || {}).name || x.einheitId}`));
  z.push("", "QUALIFIKATIONEN");
  z.push("  " + (p.qualifikationen.map((q) => (m.qualifikationen.find((x) => x.id === q) || {}).name).filter(Boolean).join(", ") || "—"));
  const e = p.einschraenkungen || {};
  z.push("", "EINSATZEINSCHRÄNKUNGEN");
  z.push(`  keine Nachtdienste: ${e.keineNacht ? "ja" : "nein"}`,
    `  kein Alleindienst: ${e.keinAlleindienst ? "ja" : "nein"}`,
    `  Höchstzahl Dienste je Woche: ${e.maxDiensteWoche || "—"}`,
    `  Wiedereingliederung: ${e.wiedereingliederung ? `bis ${fDatum(e.wiedereingliederung.bis)}, ${n1(e.wiedereingliederung.maxStundenWoche)} h/Woche` : "—"}`);
  z.push("", "ABWESENHEITEN");
  const abw = m.abwesenheiten.filter((a) => a.personId === personId);
  abw.length ? abw.forEach((a) => z.push(`  ${abwArt(a.art).label}: ${fDatum(a.von)} bis ${fDatum(a.bis)}${a.notiz ? ` (${a.notiz})` : ""}`))
    : z.push("  —");
  z.push("", "ANTRÄGE");
  const anf = m.anfragen.filter((a) => a.personId === personId);
  anf.length ? anf.forEach((a) => z.push(`  ${a.typ === "tausch" ? "Tausch" : abwArt(a.art).label} ${fDatum(a.von)}–${fDatum(a.bis)} · ${a.status} · gestellt ${a.erstellt}`))
    : z.push("  —");
  z.push("", "PLANÄNDERUNGEN");
  const aen = (m.aenderungen || []).filter((a) => a.personId === personId).slice(0, 60);
  aen.length ? aen.forEach((a) => z.push(`  ${fDatum(a.datum)}: ${a.von} → ${a.nach} (Vorlauf ${a.vorlauf} Tage, erfasst ${a.zeit})`))
    : z.push("  —");
  z.push("", "ERFASSTE ZEITEN");
  const erf = Object.entries(m.erfassung || {}).filter(([k]) => k.startsWith(personId + "|"));
  erf.length ? erf.forEach(([k, v]) => z.push(`  ${fDatum(k.split("|")[1])}: ${v.start || "wie geplant"}–${v.ende || ""}${zweiterZeiten(v)}${v.grund ? ` (${v.grund})` : ""}`))
    : z.push("  —");
  /* Monatsabschluss (WP-16, Nachtrag N6): wie die Auskunft des Servers (auskunft.mjs) — das eingefrorene Ist
     abgeschlossener Monate und die nach dem Abschluss abgewiesenen eigenen Stempel. */
  z.push("", "EINGEFRORENES IST (MONATSABSCHLUSS)");
  const fz = Object.entries(eingefrorenFuerPerson(m, personId)).sort(([a], [b]) => a.localeCompare(b));
  fz.length ? fz.forEach(([k, v]) => {
    const t = k.split("|")[1];
    if (t.length === 7) z.push(`  ${t}: Soll ${v.s ?? "—"} h${Array.isArray(v.z) ? ` · Nacht ${v.z[0]} h, Sonntag ${v.z[1]} h, Feiertag ${v.z[2]} h, Samstag ${v.z[3]} h` : ""}`);
    else if (Array.isArray(v.a)) z.push(`  ${fDatum(t)}: ${v.a.map((x) => abwArt(x).label).join(", ")}`);
    else z.push(`  ${fDatum(t)}: ${(v.da && (v.da.name || v.da.kurz)) || "Dienst"} ${n1(Number(v.std) || 0)} h${v.e ? " (erfasst)" : ""}${v.p ? " (zur Prüfung)" : ""}`);
  }) : z.push("  —");
  z.push("", "ABGEWIESENE STEMPEL (ABGESCHLOSSENER MONAT)");
  const abgew = [];
  for (const [mon, e] of Object.entries(m.monatsabschluss || {})) {
    if (!e || typeof e !== "object") continue;
    for (const x of Array.isArray(e.abgewiesen) ? e.abgewiesen : [])
      if (x && String(x.personId) === String(personId))
        abgew.push(`  ${fDatum(x.datum)}: ${x.art === "ende" ? "Ende" : "Beginn"}${x.zeit ? ` ${x.zeit}` : ""}${x.abschnitt === 2 ? " (zweiter Abschnitt)" : ""}${x.offline ? " (offline)" : ""}${x.anzahl > 1 ? ` · ${x.anzahl}×` : ""}`);
    const n = e.abgewiesenGezaehlt && Number(e.abgewiesenGezaehlt[personId]);
    if (n) abgew.push(`  ${mon}: ${n} weitere (nur gezählt)`);
  }
  abgew.length ? abgew.forEach((x) => z.push(x)) : z.push("  —");
  z.push("", "MITTEILUNGEN");
  const na = (m.nachrichten || []).filter((x) => x.personId === personId).slice(0, 40);
  na.length ? na.forEach((x) => z.push(`  ${x.zeit}: ${x.titel}`)) : z.push("  —");
  /* WP-30: Einstellungen zu Benachrichtigungen; der Zustellstatus je Mitteilung steht in der serverseitigen Auskunft. */
  const kz = (p.zustellung || {}).kanal || {};
  z.push("", "BENACHRICHTIGUNGEN", `  E-Mail insgesamt: ${kz.mail === false ? "aus" : "an"}`,
    `  Gerätemitteilungen insgesamt: ${kz.push === false ? "aus" : "an"}`);
  /* Artikel 15 Abs. 1 lit. d DSGVO verlangt die Dauer der Speicherung —
     und zwar alle drei, nicht nur die für Stammdaten. */
  const fr = loeschFristen(m);
  z.push("", "AUFBEWAHRUNG");
  z.push(`  Plan-, Zeit- und Stempeldaten: ${fr.plandatenMonate} Monate`);
  z.push(`  Stammdaten nach Austritt: ${fr.stammdatenMonate} Monate, danach Anonymisierung`);
  z.push(`  Abwesenheitsgründe: ${fr.gruendeMonate} Monate`);
  if (fr.zuletztGeraeumt) z.push(`  Letzter Löschlauf: ${fDatum(fr.zuletztGeraeumt)}`);
  return z.join("\n");
}
/* Wer zur Anonymisierung fällig ist, rechnet jetzt src/aufbewahrung.js —
   zusammen mit den beiden anderen Fristen und mit Prüfungen dahinter. Die
   alte Fassung hier las einstellungen.aufbewahrungMonate; die Fristen liegen
   seit Migration 5 → 6 unter m.aufbewahrung, und beide Werte liefen
   auseinander, ohne dass es auffiel. */

/* --------------------------- Konflikterkennung --------------------------- */
/**
 * Ohne Server gibt es keinen echten Mehrbenutzerbetrieb. Erkennbar ist aber,
 * ob der gespeicherte Bestand seit dem Laden von anderer Stelle verändert wurde.
 */
export async function fremdstandPruefen(schluessel, eigenerStand) {
  try {
    const r = await window.storage.get(schluessel);
    if (!r || !r.value) return { konflikt: false };
    const fremd = JSON.parse(r.value);
    return { konflikt: typeof fremd.stand === "number" && fremd.stand > eigenerStand, fremdStand: fremd.stand };
  } catch (e) { return { konflikt: false }; }
}

/* ==========================================================================
   RECHENKERN — DRITTE AUSBAUSTUFE
   Teilzeit in der Rotation · Springerpool · Standortbezogene Feiertage ·
   Bewertungsfaktor für Rufbereitschaft · Personalimport
   ========================================================================== */

/* --------------------- Standortbezogene Feiertage ------------------------ */
/* landFuerEinheit: server/lib/fachpruefung.mjs (WP-22). */
/** Feiertag aus Sicht einer bestimmten Person an einem Tag. */
/* feiertagFuer: server/lib/isteinfrieren.mjs (WP-16, Nachtrag M-neu-2 — der Abschluss friert Soll und Zuschläge damit ein). */
/** Alle im Betrieb vorkommenden Bundesländer. */
export const laenderImBetrieb = (m) => [...new Set([m.bundesland, ...((m.standorte || []).map((s) => s.bundesland))])].filter(Boolean);

/* --------------------------- Teilzeit in der Rotation -------------------- */
/* teilzeitDienst — der Gruppendienst als Teilzeitdienst (Quote oder feste
   Wochentage) — steht seit WP-22 in server/lib/fachpruefung.mjs, damit der
   Server dieselben Tage rechnet. */

/**
 * Wie viele Dienste je Zyklus leistet die Person tatsächlich (am Tag `tag`, Vorgabe heute)?
 * Mit eigenem Schichtmodell unter der Planwirkung (ab dem Stichtag) zählt der Modellzyklus; eine Quote dünnt ihn nicht
 * aus (P2-28 Variante B: das Modell ist die Teilzeit) — `modell` nennt dann das Modell. Sonst wie bisher über m.zyklus.
 */
export function teilzeitProfil(m, p, tag = heute()) {
  const soll = m.einstellungen.sollWochenstunden || 40;
  const quote = Math.max(0.05, Math.min(1, (p.wochenstunden || soll) / soll));
  const tz = p.teilzeit;
  const im = teilzeitImModell(m, p, tag);
  if (im) return { teilzeit: !!(tz && tz.aktiv), ...(tz && tz.aktiv ? { modus: tz.modus === "wochentage" ? "wochentage" : "quote" } : {}),
    quote: tz && tz.aktiv ? quote : 1, modell: im.modell, gesamt: im.gesamt, dienste: im.dienste };
  const gesamt = m.zyklus.tage.filter((t) => t && t !== "-").length;
  if (!tz || !tz.aktiv) return { teilzeit: false, quote: 1, dienste: gesamt, gesamt };
  if (tz.modus === "wochentage")
    return { teilzeit: true, modus: "wochentage", quote, gesamt,
      dienste: m.zyklus.tage.filter((t, i) => t && t !== "-" && (tz.wochentage || []).includes(i % 7)).length };
  return { teilzeit: true, modus: "quote", quote, gesamt, dienste: Math.round(gesamt * quote * 10) / 10 };
}

/* ------------------------------ Bewertungsfaktor ------------------------- */
/**
 * Rufbereitschaft wird nicht voll als Arbeitszeit gewertet.
 *
 * Woher der Faktor kommt, entscheidet anrechnungsfaktor(): ein gesetzter
 * Wert der Dienstart, sonst der erfasste Einsatzanteil, sonst der Vorschlag
 * der Dienstform. gewertet() steht in server/lib/lohnrechnung.mjs (WP-16, Nachtrag dritter Review).
 */

/* ------------------------------- Personalimport -------------------------- */
export const IMPORT_SPALTEN = ["nachname", "vorname", "einheit", "funktion", "wochenstunden",
  "urlaubsanspruch", "eintritt", "rolle", "qualifikationen", "teilzeit"];
/** Zerlegt eingefügten Text in Zeilen und Felder. Erkennt Semikolon, Tabulator und Komma. */
export function importParsen(text) {
  const zeilen = text.split(/\r?\n/).filter((z) => z.trim());
  if (!zeilen.length) return { kopf: [], daten: [], trenner: ";" };
  const kandidaten = [";", "\t", ","];
  const trenner = kandidaten.reduce((a, b) =>
    (zeilen[0].split(b).length > zeilen[0].split(a).length ? b : a), ";");
  const felder = (z) => z.split(trenner).map((x) => x.trim().replace(/^"|"$/g, ""));
  const kopf = felder(zeilen[0]);
  const daten = zeilen.slice(1).map(felder);
  return { kopf, daten, trenner };
}
/** Ordnet Spaltenüberschriften den bekannten Feldern zu. */
/**
 * Ordnet Tabellenspalten den Feldern zu — ohne Zutun.
 *
 * Drei Stufen, absteigend nach Verlässlichkeit:
 *   1. Überschrift trifft ein bekanntes Muster
 *   2. Überschrift ähnelt einem Muster (Tippfehler, Umlautschreibung)
 *   3. Der Inhalt der Spalte verrät das Feld — greift auch bei
 *      Überschriften wie „Spalte 3" oder ganz ohne Kopfzeile
 *
 * Jede Zuordnung nennt ihre Herkunft, damit die Vorschau zeigen kann,
 * wie sicher sie ist.
 */
export function importZuordnen(kopf, zeilen) {
  const norm = (s) => String(s || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
  const muster = {
    nachname: ["nachname", "name", "familienname", "lastname", "surname", "zuname"],
    vorname: ["vorname", "firstname", "rufname", "givenname"],
    personalnummer: ["personalnummer", "persnr", "pnr", "mitarbeiternummer", "nummer", "id"],
    einheit: ["einheit", "gruppe", "team", "station", "wohnbereich", "schichtgruppe",
      "abteilung", "dienstgruppe", "bereich", "objekt", "kostenstelle"],
    funktion: ["funktion", "position", "taetigkeit", "stelle", "berufsbezeichnung", "job"],
    wochenstunden: ["wochenstunden", "stunden", "wochenarbeitszeit", "az", "arbeitszeit",
      "sollstunden", "vertragsstunden"],
    urlaubsanspruch: ["urlaub", "urlaubsanspruch", "urlaubstage", "jahresurlaub"],
    eintritt: ["eintritt", "eintrittsdatum", "beginn", "seit", "einstellung", "vertragsbeginn"],
    rolle: ["rolle", "zugang", "zugangsart", "berechtigung", "recht"],
    qualifikationen: ["qualifikation", "qualifikationen", "quali", "kenntnisse", "nachweise",
      "ausbildung", "befaehigung"],
    teilzeit: ["teilzeit", "tz", "beschaeftigungsart"],
    email: ["email", "mail", "emailadresse", "dienstmail"],
  };

  /* Ähnlichkeit zweier Zeichenketten über die Editierdistanz. Fängt
     Tippfehler und Abkürzungen ab, ohne fremde Bibliothek. */
  const abstand = (a, b) => {
    const v = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let vor = v[0]; v[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const t = v[j];
        v[j] = Math.min(v[j] + 1, v[j - 1] + 1, vor + (a[i - 1] === b[j - 1] ? 0 : 1));
        vor = t;
      }
    }
    return v[b.length];
  };
  const aehnlich = (a, b) => {
    if (!a.length || !b.length) return 0;
    return 1 - abstand(a, b) / Math.max(a.length, b.length);
  };

  /* Was sagt der Inhalt einer Spalte? Geprüft an bis zu zwanzig Zeilen. */
  const proben = (idx) => (zeilen || []).slice(0, 20)
    .map((z) => String(z[idx] || "").trim()).filter(Boolean);
  const inhaltsTyp = (idx) => {
    const p = proben(idx);
    if (p.length < 3) return null;
    const anteil = (f) => p.filter(f).length / p.length;
    if (anteil((x) => /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$|^\d{4}-\d{2}-\d{2}$/.test(x)) > .7)
      return "datum";
    if (anteil((x) => /@/.test(x) && /\./.test(x)) > .7) return "email";
    if (anteil((x) => /^\d{1,2}([.,]\d{1,2})?$/.test(x)) > .7) {
      const zahlen = p.map((x) => Number(x.replace(",", "."))).filter((x) => !isNaN(x));
      const mittel = zahlen.reduce((a, b) => a + b, 0) / (zahlen.length || 1);
      if (mittel >= 15 && mittel <= 50) return "wochenstunden";
      if (mittel >= 20 && mittel <= 40) return "urlaubsanspruch";
      return "zahl";
    }
    if (anteil((x) => /^[A-Za-z]?\d{3,8}$/.test(x)) > .7) return "personalnummer";
    // Namen: ein Wort, überwiegend Buchstaben, viele verschiedene Werte
    const einzigartig = new Set(p.map((x) => x.toLowerCase())).size / p.length;
    if (anteil((x) => /^[A-ZÄÖÜ][a-zäöüß-]{1,20}$/.test(x)) > .7 && einzigartig > .6) return "name";
    // Wenige verschiedene Werte über viele Zeilen: eine Einteilung
    if (einzigartig < .35 && p.length >= 8) return "kategorie";
    return null;
  };

  const zu = {}, herkunft = {};
  const belegt = new Set();

  // Stufe 1: genaue Treffer
  kopf.forEach((h, i) => {
    const n = norm(h);
    for (const [feld, liste] of Object.entries(muster)) {
      if (zu[feld] !== undefined) continue;
      if (liste.some((x) => n === x)) { zu[feld] = i; herkunft[feld] = "genau"; belegt.add(i); break; }
    }
  });
  // Stufe 2: Anfang oder ähnlich genug
  kopf.forEach((h, i) => {
    if (belegt.has(i)) return;
    const n = norm(h);
    let bestes = null, beste = .72;
    for (const [feld, liste] of Object.entries(muster)) {
      if (zu[feld] !== undefined) continue;
      for (const x of liste) {
        /* Mindestlänge drei: sonst trifft eine Überschrift wie „A" jedes
           Muster, das mit A beginnt — und die Inhaltsanalyse käme nie zum Zug. */
        if (n.length >= 3 && (n.startsWith(x) || x.startsWith(n))) {
          bestes = feld; beste = 1; break;
        }
        if (n.length >= 4) {
          const w = aehnlich(n, x);
          if (w > beste) { beste = w; bestes = feld; }
        }
      }
      if (beste === 1) break;
    }
    if (bestes) { zu[bestes] = i; herkunft[bestes] = beste === 1 ? "genau" : "aehnlich"; belegt.add(i); }
  });
  // Stufe 3: aus dem Inhalt schließen
  if (zeilen && zeilen.length) {
    const namensSpalten = [];
    kopf.forEach((h, i) => {
      if (belegt.has(i)) return;
      const t = inhaltsTyp(i);
      if (!t) return;
      if (t === "name") { namensSpalten.push(i); return; }
      const feld = { datum: "eintritt", email: "email", wochenstunden: "wochenstunden",
        personalnummer: "personalnummer", kategorie: "einheit" }[t];
      if (feld && zu[feld] === undefined) {
        zu[feld] = i; herkunft[feld] = "inhalt"; belegt.add(i);
      }
    });
    // Zwei Namensspalten: die linke ist üblicherweise der Nachname
    if (namensSpalten.length >= 2) {
      if (zu.nachname === undefined) { zu.nachname = namensSpalten[0]; herkunft.nachname = "inhalt"; }
      if (zu.vorname === undefined) { zu.vorname = namensSpalten[1]; herkunft.vorname = "inhalt"; }
    } else if (namensSpalten.length === 1 && zu.nachname === undefined) {
      zu.nachname = namensSpalten[0]; herkunft.nachname = "inhalt";
    }
  }
  return { zu, herkunft };
}

/** Eintrittsdatum prüfen. Gibt nie das heutige Datum zurück — heute gilt nur, wenn es ausdrücklich eingegeben oder
 *  gewählt wurde.
 *  leer, optional            -> { ok: true,  wert: null }
 *  leer, pflicht             -> { ok: false, wert: null, fehler: Aufforderung zur Eingabe }
 *  gültig (TT.MM.JJJJ, ISO)  -> { ok: true,  wert: "JJJJ-MM-TT" }
 *  ungültig                  -> { ok: false, wert: null, fehler: Meldung mit dem eingegebenen Wert } */
export function eintrittPruefen(roh, { pflicht = false } = {}) {
  const t = roh === null || roh === undefined ? "" : String(roh).trim();
  if (!t) {
    return pflicht
      ? { ok: false, wert: null, fehler: "Bitte das Eintrittsdatum eingeben." }
      : { ok: true, wert: null };
  }
  let j, mo, tg;
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const de = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (iso) [, j, mo, tg] = iso.map(Number); else if (de) [, tg, mo, j] = de.map(Number);
  else return { ok: false, wert: null, fehler: `Eintrittsdatum „${t}" ungültig (erwartet TT.MM.JJJJ oder JJJJ-MM-TT).` };
  const d = new Date(Date.UTC(j, mo - 1, tg));
  if (d.getUTCFullYear() !== j || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== tg)
    return { ok: false, wert: null, fehler: `Eintrittsdatum „${t}" ungültig: Das Datum gibt es nicht.` };
  return { ok: true, wert: `${j}-${pad(mo)}-${pad(tg)}` };
}
/** Eintritt einer vorhandenen Person bearbeiten: Ein leeres Feld lässt das bestehende Datum unverändert
 *  (keine stille Ersetzung, auch nicht durch null oder heute); ein gültiges Datum ersetzt es; ein ungültiges
 *  ist ein Fehler und lässt den Bestand stehen. */
export function eintrittUebernehmen(person, roh) {
  const bisher = (person && person.eintritt) || null;
  const t = roh === null || roh === undefined ? "" : String(roh).trim();
  if (!t) return { ok: true, wert: bisher };
  const r = eintrittPruefen(t);
  return r.ok ? r : { ...r, wert: bisher };
}

/**
 * W9-B3 / Review W14 L-1: Verlegt ein neuer Eintritt den Beginn der ersten Zugehörigkeit nach vorn? Dann { von (bisheriger
 * Beginn), auf (neuer Eintritt), freigegeben (Monate „JJJJ-MM“ zwischen auf und dem Tag vor von mit freigegebenem Plan) },
 * sonst null. Dieselbe Regel wie setzeEintritt: nur die früheste Zugehörigkeit, nur wenn sie später beginnt.
 * @param {any} person
 * @param {string | null} neu neuer Eintritt (JJJJ-MM-TT)
 * @param {Record<string, any>} [freigaben] m.freigaben
 */
export function eintrittVerlegung(person, neu, freigaben = {}) {
  const zug = person && Array.isArray(person.zugehoerigkeit) ? person.zugehoerigkeit : [];
  if (!neu || !zug.length) return null;
  const erste = zug.reduce((a, z) => (String(z.ab || "") < String(a.ab || "") ? z : a));
  if (!erste.ab || !(erste.ab > neu)) return null;
  const f = freigaben && typeof freigaben === "object" ? freigaben : {};
  const bisMonat = addDays(erste.ab, -1).slice(0, 7);
  const freigegeben = [];
  for (let ym = neu.slice(0, 7); ym <= bisMonat; ym = addDays(`${ym}-28`, 7).slice(0, 7))
    if (Object.prototype.hasOwnProperty.call(f, ym) && f[ym]) freigegeben.push(ym);
  return { von: erste.ab, auf: neu, freigegeben };
}

/* IMP-1 Auflagen C/D/E/F: Hilfen der Importprüfung. */
/** Rollen, die ein Anwender über den Import vergeben darf — abgeleitet aus vergebbareRollen() in
 *  server/lib/rollenvergabe.mjs (Datenreview PR #130: keine Kopie der Liste mehr; niemand vergibt die eigene
 *  Rolle oder eine darüber). Nur Rollen, die etwas vergeben dürfen, haben einen Eintrag. Der Server prüft die
 *  Vergabe trotzdem selbst; die Prüfung hier ist Bedienkomfort und frühe Rückmeldung, kein Schutz. */
export const IMPORT_VERGEBBAR = Object.freeze(Object.fromEntries(Object.keys(ROLLEN_RANG)
  .map((r) => [r, vergebbareRollen(r)]).filter(([, l]) => l.length)));
/** Personalnummer ohne Groß-/Kleinschreibung, Trennzeichen und führende Nullen. */
const importNrLose = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^0+(?=.)/, "");
/** Name normalisiert: Umlaute, ß, Bindestriche, Mehrfach-Leerzeichen, Groß-/Kleinschreibung. */
const importNameNorm = (s) => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue")
  .replace(/ß/g, "ss").replace(/[-‐‑–]/g, " ").replace(/\s+/g, " ").trim();
const importNameSchluessel = (nach, vor) => (nach && vor ? [importNameNorm(nach), importNameNorm(vor)] : null);
const importNameGleich = (a, b) => !!a && !!b && ((a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]));
/** Ein Feld ohne Zuordnung, das gebraucht wird? */
export const importFehlend = (zu) => ["nachname"].filter((f) => zu[f] === undefined);
/** Baut aus den Rohzeilen Personendatensätze und meldet, was fehlt. */
/* IMP-1: Vierter Parameter `entscheidungen` — je Zeilennummer die Wahl bei einer Dublette:
   "neu" | "ueberspringen" | "klaeren" | { aktion: "aktualisieren", bestaetigt: true }.
   Ohne Wahl bleibt eine Dublette unübernehmbar (ok: false). */
export function importPruefen(m, kopf, daten, zu, entscheidungen = {}, optionen = {}) {
  const rollen = ROLLEN.filter((r) => !r.extern).map((r) => r.id);
  /* Auflage D: Rolle des Anwenders; ohne Angabe gilt die niedrigste Rolle, die importieren darf (Planung). */
  const vergebbar = IMPORT_VERGEBBAR[optionen.vergeber || "planer"] || [];
  /* B-I1: Fehlende Einheiten und Qualifikationen anlegen nur auf ausdrücklichen Wunsch (Haken) und nur mit dem Recht dazu —
     die Oberfläche setzt einheitenAnlegen nur mit org.edit (Leitung). Ohne Wunsch bleibt eine unbekannte Einheit oder
     Qualifikation ein Fehler; mit Wunsch ist sie keiner, sondern wird in der Vorschau als „wird neu angelegt“ gezeigt.
     Zugeordnet wird nach derselben Regel wie im Dateiimport (server/lib/import/org.mjs, orgSchluessel: Groß-/Kleinschreibung,
     Leerraum, unsichtbare Zeichen egal), Schreibvarianten in der Datei ergeben EINE neue Einheit. */
  const einheitenAnlegen = optionen.einheitenAnlegen === true;
  const einheiten = (m.einheiten || []).filter((e) => e && typeof e === "object");
  const qualKatalog = (m.qualifikationen || []).filter((q) => q && typeof q === "object");
  const qualTreffer = (q) => {
    const k = orgSchluessel(q);
    const t = qualKatalog.filter((x) => orgSchluessel(x.name) === k);
    return [...new Set((t.length ? t : qualKatalog.filter((x) => orgSchluessel(x.kurz) === k)).map((x) => x.id))];
  };
  const roh = daten.map((f, i) => {
    const hol = (k) => (zu[k] !== undefined ? (f[zu[k]] || "").trim() : "");
    const nachname = hol("nachname"), vorname = hol("vorname");
    const einheitName = orgAnzeigeName(hol("einheit"));
    const einheit = einheitName ? einheiten.find((e) => orgSchluessel(e.name) === orgSchluessel(einheitName)) : undefined;
    const std = parseFloat((hol("wochenstunden") || "").replace(",", ".")) || m.einstellungen.sollWochenstunden;
    const rolleRoh = hol("rolle").toLowerCase();
    /* Datenreview PR #130: Nur eine leere Rollenangabe heißt „mitarbeiter“; eine unbekannte wird nicht
       stillschweigend dazu, sondern ist ein Fehler (rolleId null). */
    const rolleErkannt = rollen.find((x) => x === rolleRoh)
      || (ROLLEN.find((x) => x.label.toLowerCase() === rolleRoh) || {}).id || null;
    const rolleId = rolleRoh ? rolleErkannt : "mitarbeiter";
    const qualNamen = [];
    for (const q of hol("qualifikationen").split(/[,/|]/)) orgNameMerken(qualNamen, q);
    const quals = [...new Set(qualNamen.map(qualTreffer).filter((t) => t.length === 1).map((t) => t[0]))];
    const fehlendeQuals = qualNamen.filter((q) => !qualTreffer(q).length);
    const mehrdeutigeQuals = qualNamen.filter((q) => qualTreffer(q).length > 1);
    /* Eintritt: leer bleibt leer (null), nie heute(); ein nicht lesbares oder unmögliches Datum wird
       gemeldet. Im Import ist der Eintritt fachlich optional (pflicht: false). */
    const eintrittRoh = hol("eintritt");
    const eintrittErgebnis = eintrittPruefen(eintrittRoh);
    const eintritt = eintrittErgebnis.wert;
    const personalnummer = hol("personalnummer");
    /* IMP-1: Fehlt die E-Mail, bleibt sie leer — es wird keine Adresse erfunden. */
    const email = hol("email");
    const tzRoh = hol("teilzeit").toLowerCase();
    const teilzeit = (tzRoh === "ja" || tzRoh === "x" || tzRoh === "1" || std < (m.einstellungen.sollWochenstunden || 40) - .1)
      ? { aktiv: true, modus: "quote", wochentage: [0, 1, 2, 3, 4] } : null;
    const fehler = [];
    if (!nachname) fehler.push("Nachname fehlt");
    if (!vorname) fehler.push("Vorname fehlt");
    if (einheitName && !einheit && !einheitenAnlegen) fehler.push(`Einheit „${einheitName}" unbekannt`);
    for (const q of einheitenAnlegen ? [] : fehlendeQuals) fehler.push(`Qualifikation „${q}" unbekannt`);
    for (const q of mehrdeutigeQuals) fehler.push(`Qualifikation „${q}" mehrdeutig`);
    if (!einheitName) fehler.push("Einheit fehlt");
    if (!eintrittErgebnis.ok) fehler.push(eintrittErgebnis.fehler);
    /* Auflage D: Rolle, die der Anwender nicht vergeben darf, ist ein Fehler. Ohne Rollenspalte gilt
       „mitarbeiter“; wer gar keine Rolle vergeben darf (Beschäftigte, abgelöste Rolle „kunde“: in
       IMPORT_VERGEBBAR wie in vergebbareRollen() ohne Eintrag), legt auch so niemanden an. */
    if (!rolleId) fehler.push(`Rolle „${rolleRoh}“ nicht erkannt`);
    else if (!vergebbar.includes(rolleId))
      fehler.push(rolleRoh ? `Rolle „${rolleRoh}" nicht vergebbar` : "Keine Berechtigung, Zugänge anzulegen");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fehler.push(`E-Mail „${email}" ungültig`);
    /* IMP-1: Dublette zuerst über die Personalnummer (mandantenintern), sonst über den Namen.
       Eine Dublette wird nie ungeprüft übernommen: ohne ausdrückliche Wahl bleibt die Zeile
       unübernehmbar. Namen allein führen nie zusammen oder überschreiben. */
    /* Exaktvergleich: beide Seiten getrimmt (Import und Bestand), Schreibweise egal. */
    const nrNorm = personalnummer.trim().toLowerCase();
    const nameKey = importNameSchluessel(nachname, vorname);
    let treffer = nrNorm ? m.personen.find((p) => String(p.personalnummer || "").trim().toLowerCase() === nrNorm) : null;
    let dublette = treffer ? { grund: "personalnummer", personId: treffer.id, inDatei: false } : null;
    /* Nur ein exakter Personalnummer-Treffer ist ein sicherer Treffer; Nummern, die sich nur in führenden
       Nullen oder Trennzeichen unterscheiden (01001/1001, P-1001/P1001), sind ein möglicher Treffer. */
    if (!dublette && nrNorm && importNrLose(nrNorm)) {
      treffer = m.personen.find((p) => importNrLose(p.personalnummer) === importNrLose(nrNorm));
      if (treffer) dublette = { grund: "personalnummer_aehnlich", personId: treffer.id, inDatei: false };
    }
    /* Auflage F: Namensvergleich normalisiert (Umlaute, Leerzeichen, Bindestriche, Schreibweise);
       vertauschter Vor-/Nachname gilt als möglicher Treffer. Immer "klaeren", nie Aktualisierung. */
    if (!dublette && nameKey) {
      treffer = m.personen.find((p) => importNameGleich(nameKey, importNameSchluessel(p.nachname, p.vorname)));
      if (treffer) {
        const tk = importNameSchluessel(treffer.nachname, treffer.vorname);
        dublette = { grund: "name", personId: treffer.id, inDatei: false,
          vertauscht: !(nameKey[0] === tk[0] && nameKey[1] === tk[1]),
          nummerAbweicht: !!nrNorm && importNrLose(treffer.personalnummer) !== importNrLose(nrNorm) };
      }
    }
    return { f, i, nachname, vorname, einheitName, einheit, std, rolleId, quals, fehlendeQuals, eintritt, eintrittRoh,
      personalnummer, email, teilzeit, fehler, nrNorm, nameKey, dublette, hol };
  });
  /* Auflage E: Doppelte Zeilen in der Datei — BEIDE (alle) Zeilen werden zum Klären markiert, kein stiller
     Vorrang. Nummern über importNrLose (führende Nullen, Trennzeichen, Schreibweise), sonst über den Namen.
     Tragen beide Zeilen eine Nummer, entscheidet allein die Nummer; hat nur eine (oder keine) eine Nummer,
     entscheidet der Name (IMP-1 Review: „Zed Oli“ und „Zed Oli Q9“ werden beide gemeldet). */
  const inDateiGruppe = (r) => {
    const nr = importNrLose(r.nrNorm);
    return roh.filter((x) => {
      if (x === r) return false;
      const nx = importNrLose(x.nrNorm);
      if (nr && nx) return nr === nx;
      return importNameGleich(r.nameKey, x.nameKey);
    });
  };
  const zeilen = roh.map((r) => {
    const { i, nachname, vorname, einheitName, einheit, std, rolleId, quals, fehlendeQuals, eintritt, personalnummer,
      email, teilzeit, fehler, nrNorm, hol } = r;
    let dublette = r.dublette;
    const andere = inDateiGruppe(r);
    if (!dublette && andere.length) {
      const nr = importNrLose(nrNorm);
      const perNummer = !!nr && andere.some((x) => importNrLose(x.nrNorm) === nr);
      dublette = { grund: perNummer ? "personalnummer" : "name", personId: null, inDatei: true,
        zeile: andere[0].i + 1, zeilen: andere.map((x) => x.i + 1) };
    }
    /* Auflage B: Aktualisieren ist über den Import nie möglich. Die Zuordnung bleibt für die Rückmeldung bestehen,
       die Zeile ist aber nie übernehmbar (ok false). */
    const sicherTreffer = !!dublette && dublette.grund === "personalnummer";
    const darfAktualisieren = sicherTreffer && !dublette.inDatei;
    /* Auflage A/G: Exakter Personalnummer-Treffer (P4711 = p4711): nie "neu", nie übernehmbar. */
    const hinweis = darfAktualisieren
      ? `Personalnummer „${personalnummer}" vorhanden, nicht über den Import änderbar`
      : (dublette && dublette.inDatei && dublette.grund === "personalnummer"
        ? `Personalnummer „${personalnummer}" kommt in der Datei mehrfach vor` : null);
    if (hinweis) fehler.push(hinweis);
    const doppelt = !!dublette;
    /* Datenreview PR #130: Gleicher Name in der Datei mit verschiedenen Nummern ist keine Dublette (die Nummer
       entscheidet), aber ein Hinweis zum Klären — Vorgabe klaeren, ohne ausdrückliche Wahl nicht übernehmbar. */
    const nrLose = importNrLose(nrNorm);
    const namensgleich = dublette ? [] : roh.filter((x) => x !== r && importNameGleich(r.nameKey, x.nameKey)
      && !!nrLose && !!importNrLose(x.nrNorm) && importNrLose(x.nrNorm) !== nrLose);
    const klaeren = doppelt || namensgleich.length > 0;
    const wahl = klaeren ? entscheidungen[i + 1] : null;
    let aktion = !wahl ? null : (typeof wahl === "string" ? wahl : wahl.aktion);
    const bestaetigt = !!(wahl && typeof wahl === "object" && wahl.bestaetigt === true);
    /* Vorgabe ist nie "aktualisieren" und nie "neu"; ein Aktualisierungswunsch ohne Nummerntreffer wird zu "klaeren". */
    const aktualisierungAbgelehnt = aktion === "aktualisieren" && !darfAktualisieren;
    if (aktualisierungAbgelehnt) aktion = "klaeren";
    const neuAbgelehnt = aktion === "neu" && sicherTreffer;
    if (neuAbgelehnt) aktion = "klaeren";
    const vorgabe = klaeren ? "klaeren" : null;
    const neuGewaehlt = aktion === "neu";
    /* IMP-1 Review: Grund der Dublette für die Rückmeldung (eine Wahl bietet die Oberfläche erst mit IMP-4).
       Die Personalnummer-Fälle stehen schon als hinweis in fehler. */
    const dublettenGrund = !dublette && namensgleich.length
      ? `Namensgleichheit mit abweichender Nummer in der Datei (Zeile ${namensgleich.map((x) => x.i + 1).join(", ")}), bitte klären`
      : !dublette || hinweis ? null
      : dublette.inDatei ? `Name kommt in der Datei mehrfach vor (Zeile ${dublette.zeilen.join(", ")}), bitte klären`
        : dublette.grund === "personalnummer_aehnlich" ? `Ähnliche Personalnummer bereits vorhanden, bitte klären`
          : dublette.vertauscht ? "Name (Vor-/Nachname vertauscht) bereits vorhanden, bitte klären"
            : "Name bereits vorhanden, bitte klären";
    return { nr: i + 1, nachname, vorname, einheitName, einheitId: einheit ? einheit.id : null,
      einheitNeu: !!einheitName && !einheit && einheitenAnlegen,
      funktion: hol("funktion") || "Fachkraft", wochenstunden: std,
      urlaubsanspruch: parseInt(hol("urlaubsanspruch"), 10) || 30, eintritt, rolle: rolleId,
      /* Auflage C: eintrittLeer heißt „Zelle leer“, nicht „kein gültiges Datum“ (ungültig ist ein Fehler, nicht
         leer). Der Speicherpfad (importieren in src/app/aktionen/stammdaten.js) legt zugehoerigkeit.ab und
         rolleSeit dann bewusst als null an; die Leser lesen leeres ab als „von Anfang an“. */
      eintrittLeer: !r.eintrittRoh,
      qualifikationen: quals, fehlendeQuals, teilzeit, fehler, doppelt, dublette, dublettenGrund,
      personalnummer, email, aktion, aktualisierungBestaetigt: aktion === "aktualisieren" && bestaetigt,
      vorgabe, aktualisierungAbgelehnt, neuAbgelehnt, hinweis,
      /* zielId ist nur Rückmeldung (welche Person gemeint wäre). Solche Zeilen sind nie ok; der Speicherpfad
         nimmt nur ok-Zeilen und liest zielId nicht. */
      zielId: aktion === "aktualisieren" && bestaetigt && darfAktualisieren ? dublette.personId : null,
      namensgleichheit: namensgleich.map((x) => x.i + 1),
      ok: fehler.length === 0 && (!klaeren || neuGewaehlt) };
  });
  return { zeilen, gut: zeilen.filter((z) => z.ok).length, fehlerhaft: zeilen.filter((z) => !z.ok).length,
    doppelt: zeilen.filter((z) => z.doppelt).length,
    neueEinheiten: zeilen.filter((z) => z.einheitName && !z.einheitId).reduce((l, z) => { orgNameMerken(l, z.einheitName); return l; }, []),
    neueQuals: zeilen.flatMap((z) => z.fehlendeQuals).reduce((l, q) => { orgNameMerken(l, q); return l; }, []) };
}
export const IMPORT_BEISPIEL = `Nachname;Vorname;Einheit;Funktion;Wochenstunden;Urlaub;Eintritt;Rolle;Qualifikationen;Teilzeit
Meier;Sabine;Schichtgruppe 1;Fachkraft;41;30;01.03.2021;mitarbeiter;SK,EH;
Yildiz;Kerem;Schichtgruppe 2;Schichtleitung;41;30;15.08.2019;subplaner;SK,SL;
Novak;Petra;Schichtgruppe 1;Fachkraft;20,5;30;01.02.2024;mitarbeiter;SK;ja`;

/** Datenreview PR #130 (3): Beim Speichern die Personalnummer erneut gegen den AKTUELLEN Bestand prüfen
 *  (zwischen Prüfung und Speichern kann sich der Bestand geändert haben). Exakt, getrimmt, ohne Groß-/
 *  Kleinschreibung. Eine vorhandene Nummer wird nie angelegt; die Zeile wird mit Fehler übersprungen. Auch
 *  zweimal dieselbe Nummer im selben Speichervorgang wird nur einmal angelegt. Die serverseitige Eindeutigkeit
 *  ist ein eigener Schritt (docs/acc45/IMP-1-NACHWEIS.md, Restpunkte).
 *  @returns {{ uebernehmen: object[], uebersprungen: { nr: number, personalnummer: string, fehler: string }[] }} */
export function importGegenBestand(personen, zeilen) {
  const vorhanden = new Set((personen || []).map((p) => String((p && p.personalnummer) || "").trim().toLowerCase()).filter(Boolean));
  const uebernehmen = [], uebersprungen = [];
  for (const z of zeilen || []) {
    const roh = String((z && z.personalnummer) || "").trim();
    const nr = roh.toLowerCase();
    if (nr && vorhanden.has(nr)) {
      uebersprungen.push({ nr: z.nr, personalnummer: roh, fehler: `Personalnummer „${roh}“ bereits vorhanden — Zeile ${z.nr} nicht angelegt` });
      continue;
    }
    if (nr) vorhanden.add(nr);
    uebernehmen.push(z);
  }
  return { uebernehmen, uebersprungen };
}

/** B-I1: Einheiten und Qualifikationen der übernehmbaren Zeilen gegen den AKTUELLEN Bestand auflösen und, nur wenn
 *  darfAnlegen (Haken gesetzt UND org.edit), fehlende anlegen — über orgAnlegen aus server/lib/import/org.mjs, also mit
 *  denselben Vorgaben wie der Dateiimport (Name aus der Datei; Versatz, Standort, Farbe, Kürzel nach der dortigen Regel;
 *  Qualifikationen ohne Sonderstatus). Zugeordnet wird nach orgSchluessel (Groß-/Kleinschreibung, Leerraum, unsichtbare
 *  Zeichen egal): Was inzwischen existiert, wird verwendet, Schreibvarianten ergeben EINE neue Einheit. Eine Zeile, deren
 *  Einheit oder Qualifikation fehlt und nicht angelegt werden darf, oder deren Qualifikation mehrdeutig ist, wird mit
 *  Fehler übersprungen, nicht der ersten Einheit zugeordnet und nicht ohne die Qualifikation angelegt (der frühere Rückfall
 *  „einheiten[0]“ war toter Code: übernehmbare Zeilen trugen immer eine bekannte Einheit; kein Vorfall).
 *  Verändert m nicht; gibt eine Kopie mit erweiterten Einheiten/Qualifikationen zurück.
 *  @returns {{ mandant: object, uebernehmen: { zeile: object, einheitId: string, qualifikationen: string[] }[],
 *    uebersprungen: { nr: number, personalnummer: string, fehler: string }[], neueEinheiten: string[], neueQualifikationen: string[] }} */
export function importOrgAufloesen(m, zeilen, darfAnlegen, id = uid) {
  const neuM = { ...m, einheiten: [...(m.einheiten || [])], qualifikationen: [...(m.qualifikationen || [])] };
  const einheitFuer = (z) => (neuM.einheiten.find((e) => e && z.einheitId && e.id === z.einheitId)
    || neuM.einheiten.find((e) => e && z.einheitName && orgSchluessel(e.name) === orgSchluessel(z.einheitName)) || {}).id || null;
  /* null: fehlt; undefined: mehrdeutig */
  const qualFuer = (q) => {
    const k = orgSchluessel(q);
    const t = neuM.qualifikationen.filter((x) => x && orgSchluessel(x.name) === k);
    const ids = [...new Set((t.length ? t : neuM.qualifikationen.filter((x) => x && orgSchluessel(x.kurz) === k)).map((x) => x.id))];
    return ids.length === 1 ? ids[0] : ids.length ? undefined : null;
  };
  const plan = { neueEinheiten: [], neueStandorte: [], neueQualifikationen: [], neu: [] };
  const vorgemerkt = [], uebersprungen = [];
  for (const z of zeilen || []) {
    const qs = (z.fehlendeQuals || []).map((q) => [q, qualFuer(q)]);
    const fehlt = [...(einheitFuer(z) ? [] : [`Einheit „${z.einheitName}" unbekannt`]),
      ...qs.filter(([, q]) => q === null).map(([n]) => `Qualifikation „${n}" unbekannt`)];
    const mehrdeutig = qs.filter(([, q]) => q === undefined).map(([n]) => `Qualifikation „${n}" mehrdeutig`);
    if (mehrdeutig.length || (fehlt.length && !darfAnlegen)) {
      uebersprungen.push({ nr: z.nr, personalnummer: z.personalnummer || "", fehler: `Zeile ${z.nr}: ${[...fehlt, ...mehrdeutig].join(", ")}` });
      continue;
    }
    if (!einheitFuer(z)) orgNameMerken(plan.neueEinheiten, z.einheitName);
    for (const [n, q] of qs) if (q === null) orgNameMerken(plan.neueQualifikationen, n);
    vorgemerkt.push(z);
  }
  if (darfAnlegen) orgAnlegen(neuM, plan, { id, orgEdit: true });
  const uebernehmen = vorgemerkt.map((z) => ({ zeile: z, einheitId: einheitFuer(z),
    qualifikationen: [...new Set([...(z.qualifikationen || []), ...(z.fehlendeQuals || []).map(qualFuer).filter(Boolean)])] }));
  return { mandant: neuM, uebernehmen, uebersprungen,
    neueEinheiten: darfAnlegen ? plan.neueEinheiten : [], neueQualifikationen: darfAnlegen ? plan.neueQualifikationen : [] };
}

/* ==========================================================================
   RECHENKERN — FÜNFTE AUSBAUSTUFE
   Verfügbarkeiten · Nachweisgültigkeit · Standortprüfung beim Einstempeln ·
   Auslastung · Was ist heute zu tun
   ========================================================================== */

/* ------------------------------ Verfügbarkeit ---------------------------- */
/** Für die Anzeige: wie viele der 21 Felder sind freigegeben? */
export function verfuegbarkeitQuote(p) {
  const v = p.verfuegbarkeit;
  if (!v || !v.aktiv || !v.raster) return 1;
  return v.raster.filter(Boolean).length / 21;
}


/* --------------------------------------------------------------------------
   KOMPETENZEN AN DER PERSON

   Die Rechnung selbst steht in regelwerk.js und ist dort geprüft. Hier
   liegen nur die Griffe, die den Betrieb kennen: Welche Kompetenz gehört
   zu welchem Gerät, wer hat sie, und was fehlt für eine Dienstart.
   -------------------------------------------------------------------------- */

/** Der Nachweis einer Person zu einer Kompetenz — oder null. */
export const kompetenzNachweis = (p, kid) =>
  ((p && p.kompetenzNachweise) || []).find((x) => x.kompetenzId === kid) || null;

/** Stand einer Kompetenz an einer Person, an einem Tag. */
export function kompetenzAn(m, p, kid, datum) {
  const k = (m.kompetenzen || []).find((x) => x.id === kid);
  if (!k) return { stand: "unbekannt", komp: null };
  return { ...kompetenzStand(k, kompetenzNachweis(p, kid), datum || heute()), komp: k };
}

/** Welche Kompetenzen verlangt diese Dienstart? */
export const kompetenzenFuerDienst = (m, dienstId) =>
  (m.kompetenzen || []).filter((k) => (k.pflichtFuer || []).includes(dienstId));

/** Das Betriebsmittel, auf das sich eine Kompetenz bezieht. */
export const mittelZuKompetenz = (m, k) =>
  (k && k.betriebsmittelId && (m.betriebsmittel || []).find((x) => x.id === k.betriebsmittelId)) || null;

/** Lage über alle Kompetenzen: fehlend, ablaufend, abgelaufen. */
export function kompetenzLage(m) {
  return memo(m, "kompetenzlage", () => {
    const fehlt = [], bald = [], abgelaufen = [];
    const aktive = m.personen.filter((p) => imDienst(p, heute()));
    for (const k of m.kompetenzen || []) {
      for (const p of aktive) {
        const n = kompetenzNachweis(p, k.id);
        /* Ohne Nachweis ist eine Kompetenz nicht „fehlend" — die meisten
           Menschen brauchen die meisten Geräte nie. Gezählt wird nur, was
           für eine Dienstart verlangt wird und wem sie zugedacht ist. */
        if (!n) {
          if ((k.pflichtFuer || []).length && (k.zugedacht || []).includes(p.id))
            fehlt.push({ person: p, komp: k });
          continue;
        }
        const st = kompetenzStand(k, n, heute());
        if (st.stand === "abgelaufen") abgelaufen.push({ person: p, komp: k, ...st });
        else if (st.stand === "laeuft_ab") bald.push({ person: p, komp: k, ...st });
      }
    }
    return { fehlt, bald, abgelaufen };
  });
}


/** Alle Nachweise eines Betriebs, die Aufmerksamkeit brauchen. */
export function nachweisLage(m) {
  return memo(m, "nachweise", () => {
    const abgelaufen = [], bald = [], fehlt = [];
    for (const p of m.personen) {
      if (!imDienst(p, heute())) continue;
      for (const qid of p.qualifikationen || []) {
        const s = nachweisStand(m, p, qid);
        if (s.stand === "abgelaufen") abgelaufen.push({ person: p, ...s });
        else if (s.stand === "laeuft_ab") bald.push({ person: p, ...s });
        else if (s.stand === "fehlt" && s.qual && s.qual.nachweisPflicht) fehlt.push({ person: p, ...s });
      }
    }
    const sort = (a, b) => (a.tage || 0) - (b.tage || 0);
    return { abgelaufen: abgelaufen.sort(sort), bald: bald.sort(sort), fehlt,
      gesamt: abgelaufen.length + bald.length + fehlt.length };
  });
}

/* ------------------------ Standortprüfung beim Stempeln ------------------ */
/* Die Ortsprüfung beim Stempeln liegt allein auf dem Server (server/lib/geo.mjs). */
export const stempelStand = (m, p, datum) => (m.einstempeln || {})[`${p.id}|${datum}`] || null;

/* -------------------------------- Auslastung ----------------------------- */
/**
 * Auslastung in Prozent: geleistete gegen vertragliche Stunden im Monat.
 * Eine Zahl, an der sofort ablesbar ist, wer noch Luft hat.
 */
function baueMonatKeyIndex(obj, ym, n) {
  if (!obj || typeof obj !== "object") return null;
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) return null;
  if (typeof ym !== "string" || ym.length !== 7 || ym.charCodeAt(4) !== 45) return null;
  const keys = Object.keys(obj);
  if (keys.length === 0) return new Map();
  const y0 = ym.charCodeAt(0), y1 = ym.charCodeAt(1), y2 = ym.charCodeAt(2), y3 = ym.charCodeAt(3);
  const m0 = ym.charCodeAt(5), m1 = ym.charCodeAt(6);
  const map = new Map();
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const sep = k.lastIndexOf("|");
    if (sep < 0 || sep + 11 !== k.length) continue;
    if (k.charCodeAt(sep + 1) !== y0 || k.charCodeAt(sep + 2) !== y1
      || k.charCodeAt(sep + 3) !== y2 || k.charCodeAt(sep + 4) !== y3
      || k.charCodeAt(sep + 5) !== 45
      || k.charCodeAt(sep + 6) !== m0 || k.charCodeAt(sep + 7) !== m1
      || k.charCodeAt(sep + 8) !== 45) continue;
    const d0 = k.charCodeAt(sep + 9) - 48, d1 = k.charCodeAt(sep + 10) - 48;
    if (d0 < 0 || d0 > 9 || d1 < 0 || d1 > 9) continue;
    const day = d0 * 10 + d1;
    if (day < 1 || day > n) continue;
    const val = obj[k];
    if (val === undefined) continue;
    const pid = k.slice(0, sep);
    let arr = map.get(pid);
    if (arr === undefined) { arr = new Array(n); map.set(pid, arr); }
    arr[day - 1] = val;
  }
  return map;
}
export function auslastung(m, p, ym) {
  if (m && m.sichtIstDaten && !istVerfuegbar(m, p, zeitraumMonat(ym)))
    return { ist: null, soll: sollStunden(m, p, ym), pct: null, stand: "nicht_verfuegbar", nichtVerfuegbar: true };
  return memo(m, `ausl|${p.id}|${ym}`, () => {
    const ist = istStunden(m, p, ym).gesamt;
    const soll = sollStunden(m, p, ym);
    const pct = soll > 0 ? Math.round((ist / soll) * 100) : 0;
    return { ist, soll, pct,
      stand: pct > 115 ? "hoch" : pct > 105 ? "erhoeht" : pct < 85 ? "niedrig" : "normal" };
  });
}

/**
 * Dieselbe Auslastung, einmal für den ganzen Betrieb statt je Person — die
 * Zahl, die eine Planung sonst erst in der Belastungsansicht zusammensuchen
 * musste, obwohl sie im Monatsplan als Erstes gebraucht wird.
 */
export function teamAuslastung(m, ym, bezugstag, standortId) {
  /* Folgeauftrag zu Befund 3/4: alle, die im Monat beschäftigt sind (Eintritt/Austritt mitten im Monat), am Standort, wenn sie im
     Monat einer seiner Einheiten angehören. `bezugstag` bleibt für die Aufrufer; maßgeblich ist der ganze Monat. */
  void bezugstag;
  const [y, mo] = ym.split("-").map(Number);
  const tageImMonat = dim_(y, mo - 1);
  const von = `${ym}-01`, bis = `${ym}-${pad(tageImMonat)}`;
  const zm = { von, bis };
  const ids = !standortId || standortId === ALLE_STANDORTE ? null : new Set(einheitenAmStandort(m, standortId).map((e) => e.id));
  const akt = aktiveImZeitraum(m, von, bis);
  const leute = [];
  for (let i = 0; i < akt.length; i += 1) {
    const p = akt[i];
    if (p.imSchichtdienst !== false && (!ids || einheitenImZeitraum(p, von, bis).some((id) => ids.has(id)))) leute.push(p);
  }
  const hatSicht = !!(m && m.sichtIstDaten);
  let istOpt = null;
  let ist = 0, soll = 0, ueber = 0, unter = 0, ohneIst = 0;
  for (let i = 0; i < leute.length; i += 1) {
    const p = leute[i];
    if (hatSicht && !istVerfuegbar(m, p, zm)) {
      ohneIst++;
      soll += sollStunden(m, p, ym);
      continue;
    }
    const au = memo(m, `ausl|${p.id}|${ym}`, () => {
      if (istOpt === null) {
        istOpt = leute.length >= 4
          ? {
              _m: m,
              _ym: ym,
              _abwRef: m.abweichungen,
              _erfRef: m.erfassung,
              zm,
              abwMonatByPerson: baueMonatKeyIndex(m.abweichungen, ym, tageImMonat),
              erfMonatByPerson: baueMonatKeyIndex(m.erfassung, ym, tageImMonat),
            }
          : { _m: m, _ym: ym, _abwRef: m.abweichungen, _erfRef: m.erfassung, zm };
      }
      const pIst = istStunden(m, p, ym, istOpt).gesamt;
      const pSoll = sollStunden(m, p, ym);
      const pct = pSoll > 0 ? Math.round((pIst / pSoll) * 100) : 0;
      return { ist: pIst, soll: pSoll, pct,
        stand: pct > 115 ? "hoch" : pct > 105 ? "erhoeht" : pct < 85 ? "niedrig" : "normal" };
    });
    ist += au.ist; soll += au.soll;
    if (au.stand === "hoch" || au.stand === "erhoeht") ueber++;
    else if (au.stand === "niedrig") unter++;
  }
  /* Fehlen Ist-Daten einzelner Personen, ist die Summe keine Ist-Summe mehr. */
  if (ohneIst) return { personen: leute.length, ist: null, soll, pct: null, ueber: null, unter: null, nichtVerfuegbar: true };
  return { personen: leute.length, ist, soll, pct: soll > 0 ? Math.round((ist / soll) * 100) : 0, ueber, unter };
}

/* --------------------------- Was ist heute zu tun ------------------------ */
/**
 * Der Einstieg für jede Rolle: nicht was alles existiert, sondern was ansteht.
 * Jeder Eintrag nennt Anzahl, Dringlichkeit und führt an die richtige Stelle.
 */
export function abwMonateFuer(m) {
  const abwMonate = new Set();
  const abwMap = m && m.abweichungen;
  if (abwMap && typeof abwMap === "object") {
    for (const k in abwMap) {
      if (!Object.prototype.hasOwnProperty.call(abwMap, k)) continue;
      const sep = k.lastIndexOf("|");
      if (sep > 0) abwMonate.add(`${k.slice(0, sep)}|${k.slice(sep + 1, sep + 8)}`);
    }
  }
  return abwMonate;
}

export function tagesaufgaben(sitz) {
  const m = sitz.mandant, p = sitz.person;
  const d0 = heute(), ym = d0.slice(0, 7);
  const out = [];
  const push = (o) => out.push(o);

  const personById = new Map();
  for (let i = 0; i < m.personen.length; i += 1) {
    const x = m.personen[i];
    if (x && !personById.has(x.id)) personById.set(x.id, x);
  }
  const daById = new Map();
  for (let i = 0; i < m.dienstarten.length; i += 1) {
    const x = m.dienstarten[i];
    if (x && !daById.has(x.id)) daById.set(x.id, x);
  }

  // --- Für alle im Schichtdienst ---
  if (p.imSchichtdienst !== false) {
    const t = personTag(m, p, d0);
    /* Dienst über Mitternacht: Ein offener Beginn von gestern wird zuerst
       ausgestempelt — kein neuer Start für heute (stempelvorgang.js). */
    const vorgang = stempelVorgang(m, p, d0);
    /* Nachtdienst von gestern ohne Einstempeln (nachtEnde): kein Beginn (st ist null), nur das Dienstende lässt sich erfassen. */
    if (vorgang.vortag) push({ art: "stempel", dringend: true, ziel: "meine",
      titel: vorgang.st ? `Im Dienst seit gestern ${vorgang.st.start}` : "Nachtdienst von gestern ohne Einstempeln",
      text: vorgang.st ? "Noch nicht ausgestempelt" : "Das Dienstende lässt sich noch erfassen",
      aktion: vorgang.st ? "Ausstempeln" : "Dienstende stempeln" });
    else if (t.dienstId) {
      const da = daById.get(t.dienstId);
      const st = stempelStand(m, p, d0);
      if (da && !st) push({ art: "stempel", dringend: true, ziel: "meine",
        titel: `Heute ${da.name}`, text: `${da.start}–${da.ende}${zweiterZeiten(da)} · noch nicht eingestempelt`, aktion: "Einstempeln" });
      else if (da && st && !st.ende && !vorgang.veraltet) push({ art: "stempel", dringend: false, ziel: "meine",
        titel: `Im Dienst seit ${st.start}`, text: da.name, aktion: "Ausstempeln" });
    }
    /* Offener Beginn ohne (noch) geplanten Dienst: bleibt sichtbar. */
    if (!vorgang.vortag && vorgang.offen && !(t.dienstId && !vorgang.veraltet))
      push({ art: "stempel", dringend: true, ziel: "meine",
        titel: vorgang.veraltet ? `Beginn ${vorgang.st.start} nicht zugeordnet` : `Im Dienst seit ${vorgang.st.start}`,
        text: vorgang.veraltet ? MARKIERUNG_TEXT.START_VERALTET : "Kein Dienst im Plan · noch nicht ausgestempelt",
        aktion: vorgang.veraltet ? "Ende erfassen" : "Ausstempeln" });
    const offen = offeneErfassung(m, p, addDays(d0, -1));
    if (offen.length) push({ art: "zeiten", dringend: false, ziel: "meine",
      titel: offen.length === 1 ? "1 Zeit bestätigen" : `${offen.length} Zeiten bestätigen`, text: "Solange offen, bleibt das Stundenkonto eine Hochrechnung", anzahl: offen.length });
    const meineNachweise = p.qualifikationen.map((q) => nachweisStand(m, p, q))
      .filter((s) => s.stand === "abgelaufen" || s.stand === "laeuft_ab");
    if (meineNachweise.length) push({ art: "nachweis", dringend: meineNachweise.some((x) => x.stand === "abgelaufen"),
      ziel: "meine", titel: `${meineNachweise.length} Nachweis${meineNachweise.length > 1 ? "e" : ""} prüfen`,
      text: meineNachweise.map((x) => `${x.qual.name}${x.stand === "abgelaufen" ? " abgelaufen" : ` läuft in ${x.tage} Tagen ab`}`).join(" · ") });
    const antw = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen);
    if (antw.length) push({ art: "post", dringend: false, ziel: "meine",
      titel: `${antw.length} neue Mitteilung${antw.length > 1 ? "en" : ""}`, text: antw[0].titel, anzahl: antw.length });
    const einsatz = m.anfragen.filter((a) => a.personId === p.id && a.typ === "einsatz" && a.status === "offen");
    if (einsatz.length) push({ art: "einsatz", dringend: true, ziel: "meine",
      titel: `${einsatz.length} Einsatzanfrage${einsatz.length > 1 ? "n" : ""}`, text: "Zusagen oder absagen" });
  }

  // --- Für Planung und Leitung ---
  if (darf(sitz, "req.approve.unit") || darf(sitz, "req.approve.all")) {
    const alleAntraege = darf(sitz, "req.approve.all");
    const zu = m.anfragen.filter((a) => {
      if (a.status !== "offen" || a.typ === "einsatz") return false;
      const ap = personById.get(a.personId);
      return ap && (alleAntraege || darfEntscheiden(sitz, einheitAm(ap, d0)));
    });
    if (zu.length) push({ art: "antrag", dringend: zu.length > 4, ziel: "antraege",
      titel: `${zu.length} Antr${zu.length > 1 ? "äge" : "ag"} entscheiden`,
      text: zu.slice(0, 2).map((a) => { const ap = personById.get(a.personId);
        return `${ap ? ap.nachname : "?"} · ${a.typ === "tausch" ? "Tausch" : abwArt(a.art).label} ${fKurz(a.von)}`; }).join(" · "),
      anzahl: zu.length });
    const boerse = offeneGesuche(m.anfragen, d0).filter((a) => (a.interessenten || []).length);
    if (boerse.length) push({ art: "boerse", dringend: false, ziel: "boerse",
      titel: `${boerse.length} Tauschgesuch${boerse.length > 1 ? "e" : ""} mit Meldung`, text: "Zuteilung steht aus" });
  }

  /* W8 (Nachabnahme 43, 2026-12-03): nur wer die Besetzung ändern kann (plan.edit.unit). Vorher reichte plan.view.unit —
     das haben auch Beschäftigte und Betriebsrat; sie sahen „Heute 10× unterbesetzt“ als ihre Aufgabe. Die Prüfbefunde
     führen in die Prüfung und stehen deshalb nur da, wo die Ansicht offen ist (plan.view.all), sonst tote Verknüpfung. */
  if (darf(sitz, "plan.edit.unit")) {
    const kommend = befundeFuer(sitz, pruefen(m, d0, addDays(d0, 13)));
    const heuteOffen = kommend.filter((b) => b.datum === d0 && (b.art === "besetzung" || b.art === "qualifikation"));
    if (heuteOffen.length) push({ art: "besetzung", dringend: true, ziel: "lage",
      titel: `Heute ${heuteOffen.length}× unterbesetzt`, text: heuteOffen.map((b) => b.titel).slice(0, 2).join(" · "),
      anzahl: heuteOffen.length });
    const kritisch = kommend.filter((b) => b.schwere === "danger" && b.datum !== d0);
    if (kritisch.length && darf(sitz, "plan.view.all")) push({ art: "pruefung", dringend: false, ziel: "pruef",
      titel: `${kritisch.length} kritische Befunde in 14 Tagen`, text: kritisch[0].titel, anzahl: kritisch.length });
  }

  if (darf(sitz, "staff.view")) {
    const nl = nachweisLage(m);
    if (nl.abgelaufen.length) push({ art: "nachweise", dringend: true, ziel: "personal",
      titel: `${nl.abgelaufen.length} Nachweis${nl.abgelaufen.length > 1 ? "e" : ""} abgelaufen`,
      text: nl.abgelaufen.slice(0, 2).map((x) => `${x.person.nachname} · ${x.qual.name}`).join(" · "),
      anzahl: nl.abgelaufen.length });
    if (nl.bald.length) push({ art: "nachweise", dringend: false, ziel: "personal",
      titel: `${nl.bald.length} Nachweis${nl.bald.length > 1 ? "e laufen" : " läuft"} bald ab`,
      text: nl.bald.slice(0, 2).map((x) => `${x.person.nachname} · ${x.qual.name} in ${x.tage} Tagen`).join(" · "),
      anzahl: nl.bald.length });
  }

  /* WP-23: Solange die Planfreigabe nicht gilt, sehen Beschäftigte auch Entwürfe. Nur die Leitung
     (org.edit) schaltet das ein; sie bekommt den Hinweis als dringende Aufgabe. */
  if (darf(sitz, "org.edit") && darf(sitz, "plan.publish") && !planFreigabeAktiv(m)) push({ art: "freigabe", dringend: true, ziel: "betrieb",
    titel: "Planfreigabe aktivieren", text: "Beschäftigte sehen sonst auch Entwürfe" });

  /* E-KONTO-1 C: Solange ein Betrieb keinen Kontobeginn hat, rechnen die Stundenkonten ab dem 1. Januar (Minusstunden aus der Zeit
     vor der Einführung). CENTRIC setzt den Tag nicht selbst — kein Konto ändert sich unbemerkt —, die Leitung bekommt die Aufgabe. */
  if (darf(sitz, "org.edit") && !(m.einstellungen && typeof m.einstellungen.kontobeginn === "string" && m.einstellungen.kontobeginn)) push({
    art: "kontobeginn",
    /* Ab Dezember 2026 dringend: Das Konto trägt seinen Saldo (auch die Zeit vor der Einführung) ins Jahr 2027. */
    dringend: d0 >= "2026-12-01", ziel: "betrieb", titel: "Beginn der Stundenkonten festlegen",
    /* Der Jahreswechselhinweis nur im Dezember 2026; im Januar 2027 wäre er veraltet. */
    text: d0 >= "2026-12-01" && d0 < "2027-01-01"
      ? "Vor dem Jahreswechsel: Ohne Beginn rechnen die Konten ab dem 1. Januar, und der Saldo (auch aus der Zeit vor der Einführung) geht ins Jahr 2027 · Betrieb, Standorte und Schalter"
      : "Ohne Beginn rechnen die Konten ab dem 1. Januar, auch für die Zeit vor der Einführung · Betrieb, Standorte und Schalter" });

  /* RB-2: offene Krankmeldungen — nur wer den nächsten Schritt gehen darf, bekommt die Aufgabe (wie der Server). */
  {
    const schritt = krankSchrittErlaubt(krankRolle(sitz), "endgueltig") ? "endgueltig"
      : krankSchrittErlaubt(krankRolle(sitz), "vorlaeufig") ? "vorlaeufig" : null;
    const offen = schritt ? (m.krankmeldungen || []).filter((f) => f && String(f.personId) !== String(sitz.person.id)
      && (f.status === "eingegangen" || (schritt === "endgueltig" && f.status === "vorlaeufig_bestaetigt"))) : [];
    if (offen.length) push({ art: "krankmeldung", dringend: true, ziel: "lage",
      titel: `${offen.length} Krankmeldung${offen.length > 1 ? "en" : ""} ${schritt === "endgueltig" ? "endgültig" : "vorläufig"} zu bestätigen`,
      text: "Bis zur endgültigen Bestätigung steht die Abwesenheit nicht im Plan", anzahl: offen.length });
  }

  if (darf(sitz, "plan.publish")) {
    for (const off of [0, 1]) {
      const [y, mo] = ym.split("-").map(Number);
      const d = new Date(y, mo - 1 + off, 1);
      const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      if (!istFreigegeben(m, k)) push({ art: "freigabe", dringend: off === 0, ziel: "plan",
        titel: `${MON[d.getMonth()]} ${d.getFullYear()} nicht freigegeben`,
        text: off === 0 ? "Der laufende Monat ist noch Entwurf" : "Vorlauf schaffen und freigeben" });
    }
  }

  if (darf(sitz, "account.view.all")) {
    const grenze = m.einstellungen.ausgleichGrenze || 40;
      /* Harte Grenze (server/lib/kontogrenzen.mjs): eine Überschreitung ist dringend und wird eigens genannt; die Warnschwelle bleibt Hinweis. */
    const hart = kontoGrenzen(m).hart;
    const kontoOpt = { abwMonate: abwMonateFuer(m) };
    const ueberHart = [], nurWarn = [];
    for (const x of m.personen) {
      if (!imDienst(x, d0) || !kontoSichtbar(sitz, x)) continue;
      const k = stundenkonto(m, x, ym, kontoOpt);
      if (hart !== null && k > hart) ueberHart.push(x);
      else if (k > grenze) nurWarn.push(x);
    }
    if (ueberHart.length) push({ art: "konto", dringend: true, ziel: "abrechnung",
      titel: `${ueberHart.length}× Stundenkonto über der harten Grenze`,
      text: `Ausgleich einplanen · harte Grenze ${n1(hart)} h`, anzahl: ueberHart.length });
    if (nurWarn.length) push({ art: "konto", dringend: false, ziel: "abrechnung",
      titel: `${nurWarn.length}× Stundenkonto über der Grenze`,
      text: `Freizeitausgleich einplanen · Grenze ${n1(grenze)} h`, anzahl: nurWarn.length });
  }

  out.sort((a, b) => (a.dringend === b.dringend ? 0 : a.dringend ? -1 : 1));
  return out;
}

/* --------------------------- Tages- und Wochenband ----------------------- */
/**
 * Belegung eines Tages auf einer 24-Stunden-Achse.
 * Zeigt, WANN gearbeitet wird — nicht nur ob.
 */
export function tagesband(m, datum) {
  return memo(m, `band|${datum}`, () => {
    const spuren = [];
    for (const da of m.dienstarten) {
      const b = besetzung(m, datum)[da.id];
      const s = toMin(da.start);
      let e = toMin(da.ende); if (e <= s) e += 1440;
      spuren.push({ da, von: s, bis: e, ueberNacht: e > 1440, ...(!da.start || !da.ende ? { ohneUhrzeit: true } : {}),
        anzahl: b.anzahl, soll: b.soll, status: b.status, personen: b.personen, ...(b.bedarfOffen ? { bedarfOffen: true } : {}) });
    }
    return spuren.sort((a, b) => a.von - b.von);
  });
}

/* ==========================================================================
   EINGABEZEILE
   „Müller krank morgen" tippen statt drei Menüs durchklicken.

   Bewusst kein Sprachmodell. Ein Dienstplan braucht Vorhersagbarkeit: Wer
   dieselben Worte tippt, muss dasselbe Ergebnis bekommen — heute, morgen und
   vor dem Betriebsrat. Ein Modell, das zu 95 Prozent richtig rät, ist hier
   schlechter als ein Muster, das zu 100 Prozent nachvollziehbar ist.

   Die Zeile führt nichts selbst aus. Sie versteht, was gemeint ist, und
   öffnet die passende Ansicht mit vorausgefüllten Feldern. Die Entscheidung
   trifft weiterhin ein Mensch.
   ========================================================================== */

export const BEFEHLE = [
  { id: "krank", worte: ["krank", "krankmeldung", "au", "arbeitsunfähig", "ausgefallen"],
    braucht: ["person"], titel: "Krankmeldung erfassen", ziel: "personal" },
  { id: "urlaub", worte: ["urlaub", "frei", "urlaubsantrag"],
    braucht: ["person"], titel: "Urlaub eintragen", ziel: "antraege" },
  { id: "plan", worte: ["plan", "dienstplan", "schichtplan", "monatsplan"],
    braucht: [], titel: "Monatsplan öffnen", ziel: "plan" },
  { id: "lage", worte: ["lage", "besetzung", "lagebild", "wer arbeitet", "wer hat dienst"],
    braucht: [], titel: "Lagebild öffnen", ziel: "lage" },
  { id: "wer", worte: ["wer kann", "wer könnte", "wer springt", "ersatz", "vertretung"],
    braucht: [], titel: "Ersatz suchen", ziel: "lage" },
  { id: "ausschreiben", worte: ["ausschreiben", "offene schicht", "offene schichten"],
    braucht: [], titel: "Offene Schichten", ziel: "offene" },
  { id: "antraege", worte: ["anträge", "antrag", "genehmigen", "freigaben"],
    braucht: [], titel: "Anträge entscheiden", ziel: "antraege" },
  { id: "person", worte: ["akte", "personalakte", "zeige", "wer ist"],
    braucht: ["person"], titel: "Personalakte öffnen", ziel: "personal" },
  { id: "konto", worte: ["konto", "stunden", "stundenkonto", "überstunden"],
    braucht: [], titel: "Stundenkonten", ziel: "verteilung" },
  { id: "pruefung", worte: ["prüfung", "verstöße", "befunde", "probleme"],
    braucht: [], titel: "Prüfung öffnen", ziel: "pruef" },
  { id: "belastbar", worte: ["belastbarkeit", "reserve", "puffer", "ausfall"],
    braucht: [], titel: "Belastbarkeit", ziel: "belastbarkeit" },
  { id: "uebergabe", worte: ["übergabe", "schichtübergabe"],
    braucht: [], titel: "Schichtübergabe", ziel: "uebergabe" },
  { id: "handbuch", worte: ["hilfe", "handbuch", "anleitung", "wie geht"],
    braucht: [], titel: "Handbuch", ziel: "handbuch" },
];

/** Wochentage und Zeitworte, die in einem Befehl vorkommen können. */
export const ZEITWORTE = {
  heute: 0, morgen: 1, übermorgen: 2, uebermorgen: 2, gestern: -1, vorgestern: -2,
};
export const WOCHENTAGE = ["sonntag", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag"];

/** Ein Datum aus dem Text lesen. Gibt null zurück, wenn keines vorkommt. */
export function datumAus(text) {
  const t = text.toLowerCase();
  for (const [wort, versatz] of Object.entries(ZEITWORTE))
    if (t.includes(wort)) return addDays(heute(), versatz);

  /* „ab montag", „am freitag" — der nächste dieser Wochentage */
  for (let i = 0; i < 7; i++) {
    if (!t.includes(WOCHENTAGE[i])) continue;
    const heuteTag = new Date(heute() + "T12:00").getDay();
    let versatz = (i - heuteTag + 7) % 7;
    if (versatz === 0) versatz = 7;              // „montag" am Montag heißt nächsten Montag
    return addDays(heute(), versatz);
  }

  /* 14.3. oder 14.03.2026 */
  const m1 = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})?/);
  if (m1) {
    const jahr = m1[3] ? Number(m1[3]) : Number(heute().slice(0, 4));
    return `${jahr}-${pad(Number(m1[2]))}-${pad(Number(m1[1]))}`;
  }
  /* 2026-03-14 */
  const m2 = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m2) return m2[0];
  return null;
}

/** Ein Zeitraum: „von montag bis freitag", „14.3. - 20.3." */
export function zeitraumAus(text) {
  const t = text.toLowerCase();
  const teil = t.split(/\s+(?:bis|-|–|—)\s+/);
  if (teil.length < 2) return null;
  const von = datumAus(teil[0]), bis = datumAus(teil[1]);
  if (!von || !bis || bis < von) return null;
  return { von, bis };
}

/**
 * Personen im Text finden. Sucht Nachnamen, Vornamen und beides zusammen.
 * Bei Mehrdeutigkeit werden alle Treffer zurückgegeben — die Zeile fragt
 * dann nach, statt zu raten.
 */
export function personenAus(m, text) {
  const t = text.toLowerCase();
  const treffer = [];
  for (const p of m.personen) {
    if (!imDienst(p, heute())) continue;
    const nach = (p.nachname || "").toLowerCase();
    const vor = (p.vorname || "").toLowerCase();
    /* Beide Reihenfolgen: „Ines Sommer" und „Sommer Ines" meinen dieselbe
       Person. Ohne das bleibt bei drei Ines und zwei Sommers alles mehrdeutig. */
    const beide = t.includes(`${vor} ${nach}`) || t.includes(`${nach} ${vor}`);
    /* Wortgrenzen prüfen — sonst steckt „ines" in „Steiner". Metazeichen maskieren (SI-P13). */
    const escRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const alsWort = (w) => new RegExp(`(^|[^a-zäöüß])${escRe(w)}([^a-zäöüß]|$)`, "i").test(t);
    if (beide) treffer.push({ person: p, genauigkeit: 3 });
    else if (nach.length >= 3 && alsWort(nach)) treffer.push({ person: p, genauigkeit: 2 });
    else if (vor.length >= 3 && alsWort(vor)) treffer.push({ person: p, genauigkeit: 1 });
  }
  const beste = Math.max(0, ...treffer.map((x) => x.genauigkeit));
  return treffer.filter((x) => x.genauigkeit === beste).map((x) => x.person);
}

/** Eine Dienstart im Text? */
export function dienstAus(m, text) {
  const t = text.toLowerCase();
  for (const d of m.dienstarten) {
    const n = (d.name || "").toLowerCase();
    if (n.length >= 3 && t.includes(n)) return d;
    if (d.kurz && t.includes(` ${d.kurz.toLowerCase()} `)) return d;
  }
  /* Umgangssprachlich */
  for (const [wort, muster] of [["früh", /^f/i], ["spät", /^s/i], ["nacht", /^n/i]]) {
    if (!t.includes(wort)) continue;
    const d = m.dienstarten.find((x) => muster.test(x.kurz || x.name));
    if (d) return d;
  }
  return null;
}

/**
 * Was ist gemeint? Gibt einen Vorschlag zurück — nie eine ausgeführte
 * Handlung. Bei Unklarheit wird das gesagt, statt zu raten.
 */
export function verstehe(m, text) {
  const t = (text || "").trim();
  if (t.length < 2) return null;
  const klein = t.toLowerCase();

  /* Welcher Befehl? Der mit der längsten Übereinstimmung gewinnt — sonst
     schlägt „frei" bei „Freitag" an. */
  let befehl = null, laenge = 0;
  for (const b of BEFEHLE) {
    for (const w of b.worte) {
      if (klein.includes(w) && w.length > laenge) { befehl = b; laenge = w.length; }
    }
  }

  const personen = personenAus(m, t);
  const datum = datumAus(t);
  const zeitraum = zeitraumAus(t);
  const dienst = dienstAus(m, t);

  /* Kein Befehlswort, aber eine Person: die Akte ist die beste Vermutung */
  if (!befehl && personen.length === 1)
    return { befehl: BEFEHLE.find((b) => b.id === "person"), personen, datum, zeitraum, dienst,
      sicher: true, satz: `Personalakte von ${personen[0].vorname} ${personen[0].nachname}` };

  if (!befehl) return { befehl: null, personen, datum, zeitraum, dienst, sicher: false,
    satz: "Nicht verstanden" };

  /* Fehlt etwas, das der Befehl braucht? */
  const fehlt = [];
  if (befehl.braucht.includes("person") && personen.length !== 1)
    fehlt.push(personen.length > 1 ? "mehrdeutig" : "person");

  const satz = baueSatz(befehl, personen, datum, zeitraum, dienst, fehlt);
  return { befehl, personen, datum, zeitraum, dienst, fehlt, sicher: !fehlt.length, satz };
}

export function baueSatz(befehl, personen, datum, zeitraum, dienst, fehlt) {
  if (fehlt.includes("mehrdeutig")) return `Mehrere Personen passen: ${personen
    .map((p) => `${p.vorname} ${p.nachname}`).join(", ")}`;
  if (fehlt.includes("person")) return `${befehl.titel} — für wen?`;
  const p = personen[0];
  const wer = p ? `${p.vorname} ${p.nachname}` : "";
  const wann = zeitraum ? `${fKurz(zeitraum.von)} bis ${fKurz(zeitraum.bis)}`
    : datum ? fLang(datum) : "";
  switch (befehl.id) {
    case "krank": return `Krankmeldung für ${wer}${wann ? ` · ${wann}` : " · ab heute"}`;
    case "urlaub": return `Urlaub für ${wer}${wann ? ` · ${wann}` : ""}`;
    case "person": return `Personalakte von ${wer}`;
    case "wer": return `Ersatz suchen${wann ? ` für ${wann}` : ""}${dienst ? ` · ${dienst.name}` : ""}`;
    case "lage": return `Lagebild${wann ? ` für ${wann}` : " für heute"}`;
    default: return befehl.titel + (wann ? ` · ${wann}` : "");
  }
}

/** Beispiele, die beim ersten Öffnen erscheinen. */
export const EINGABE_BEISPIELE = [
  "Müller krank morgen",
  "wer kann Freitag Nachtdienst",
  "Urlaub Schmidt 14.3. bis 20.3.",
  "Lagebild morgen",
  "offene Schichten",
];

/* ==========================================================================
   RECHENKERN — SECHSTE AUSBAUSTUFE
   Planstand-Vergleich · Wunschdienste · Einarbeitung · Qualifikationsmatrix ·
   Kontoverlauf · Bereitschaft · Notizen
   ========================================================================== */

/* --------------------------- Planstand-Vergleich ------------------------- */
/**
 * Was hat sich seit der Freigabe geändert?
 * Beantwortet die häufigste Frage im Schichtbetrieb: „Ich hatte doch Frühdienst?"
 */
export function planVergleich(m, ym) {
  const stand = m.planstaende && typeof m.planstaende === "object" && !Array.isArray(m.planstaende)
    && Object.hasOwn(m.planstaende, ym) && m.planstaende[ym] && typeof m.planstaende[ym] === "object"
    ? m.planstaende[ym] : null;
  if (!stand) return { hatStand: false, zeilen: [] };
  const [y, mo] = ym.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const nam = (id) => (!id || id === "-" ? "frei" : (map[id] || {}).name || id);
  const zeilen = [];
  for (const p of m.personen) {
    if (!imDienst(p, `${ym}-01`)) continue;
    for (let i = 1; i <= n; i++) {
      const d = `${ym}-${pad(i)}`;
      const k = `${p.id}|${d}`;
      const damals = stand[k] !== undefined ? stand[k] : null;
      const jetztAb = m.abweichungen[k];
      const eid = einheitAm(p, d);
      const plan = schichtfolgeAm(m, p, d, () => (eid && imSchichtdienstAm(p, d) ? einheitDienst(m, eid, d) : null));   // IMP-6: AUS wie bisher
      const alt = damals !== null ? damals : plan;
      const neu = jetztAb !== undefined ? jetztAb : plan;
      if ((alt || "-") === (neu || "-")) continue;
      zeilen.push({ person: p, datum: d, von: nam(alt), nach: nam(neu),
        vorlauf: between(heute(), d), richtung: !alt || alt === "-" ? "zusatz" : !neu || neu === "-" ? "entfall" : "wechsel" });
    }
  }
  zeilen.sort((a, b) => (a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0));
  const freigabe = m.freigaben && typeof m.freigaben === "object" && !Array.isArray(m.freigaben)
    && Object.hasOwn(m.freigaben, ym) ? m.freigaben[ym] : null;
  return { hatStand: true, zeilen, zeit: freigabe && typeof freigabe === "object" ? freigabe.zeit : null,
    zusatz: zeilen.filter((z) => z.richtung === "zusatz").length,
    entfall: zeilen.filter((z) => z.richtung === "entfall").length,
    wechsel: zeilen.filter((z) => z.richtung === "wechsel").length };
}
/** Wie viele Monate vor dem laufenden ein Planstand (Abbild zur Freigabe) liegen bleibt. Der Vergleich „Was hat sich seit der Freigabe geändert?“
    gilt dem laufenden und den kommenden Monaten und dem einen davor, der noch korrigiert wird; ältere Stände sind nie wieder gefragt. */
export const PLANSTAND_MONATE_ZURUECK = 3;
/**
 * Begrenzt die Planstände auf die Monate, die noch gebraucht werden: der neu freigegebene Monat und alle ab (heutiger Monat − PLANSTAND_MONATE_ZURUECK).
 * Ohne das wächst `planstaende` je Freigabe um ein Abbild (bei 200 Personen rund 51 KB) und ist nach rund 20 Monaten größer als das Kernfeld im
 * Teilweg (1 MB, TEILE_ZU_GROSS): Dann ließe sich kein Plan mehr freigeben. Rein; die Eingabe bleibt unverändert.
 * @param {Record<string, any> | undefined} stand @param {string} ymNeu "JJJJ-MM" @param {string} heuteTag "JJJJ-MM-TT" @param {number} [zurueck]
 */
export function planstaendeBegrenzen(stand, ymNeu, heuteTag, zurueck = PLANSTAND_MONATE_ZURUECK) {
  const quelle = stand && typeof stand === "object" && !Array.isArray(stand) ? stand : {};
  const [j, mo] = String(heuteTag).slice(0, 7).split("-").map(Number);
  if (!Number.isInteger(j) || !Number.isInteger(mo)) return { ...quelle };
  const n = j * 12 + (mo - 1) - zurueck;
  const grenze = `${String(Math.floor(n / 12)).padStart(4, "0")}-${String((n % 12) + 1).padStart(2, "0")}`;
  return Object.fromEntries(Object.entries(quelle).filter(([ym]) => ym === ymNeu || ym >= grenze));
}
/** Abbild der Abweichungen zum Freigabezeitpunkt — Grundlage des Vergleichs. */
export function planAbbild(m, ym) {
  const out = {};
  const abw = m && m.abweichungen && typeof m.abweichungen === "object" ? m.abweichungen : {};
  for (const k of Object.keys(abw)) {
    const tag = k.split("|")[1];
    if (tag && tag.startsWith(ym))
      Object.defineProperty(out, k, { value: abw[k], enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/* ------------------------------ Wunschdienste ---------------------------- */
export const WUNSCH_ARTEN = [
  { id: "moechte", label: "Möchte arbeiten", farbe: "#2E6B4F", zeichen: "+" },
  { id: "lieber_nicht", label: "Lieber nicht", farbe: "#8A5A00", zeichen: "−" },
];
export const wunschAm = (m, pid, d) => (m.wuensche || []).find((w) => w.personId === pid && w.datum === d) || null;
/** Wie gut trifft der Plan die geäußerten Wünsche? */
export function wunschErfuellung(m, ym) {
  const liste = (m.wuensche || []).filter((w) => w.datum.startsWith(ym));
  let erfuellt = 0;
  for (const w of liste) {
    const p = m.personen.find((x) => x.id === w.personId);
    if (!p) continue;
    const hat = !!personTag(m, p, w.datum).dienstId;
    if ((w.art === "moechte" && hat) || (w.art === "lieber_nicht" && !hat)) erfuellt++;
  }
  return { gesamt: liste.length, erfuellt, quote: liste.length ? Math.round((erfuellt / liste.length) * 100) : null };
}

/* ------------------------------- Einarbeitung ---------------------------- */
export const einarbeitungAm = (m, pid, d) =>
  (m.einarbeitung || []).find((e) => e.personId === pid && e.von <= d && e.bis >= d) || null;
/**
 * Prüft, ob eine Person in Einarbeitung an ihrem Diensttag von der zugeordneten
 * Begleitung tatsächlich begleitet wird.
 */
export function einarbeitungLage(m, von, bis) {
  const out = [];
  for (const e of m.einarbeitung || []) {
    if (!e || (e.bis && e.bis < von)) continue;
    const p = m.personen.find((x) => x.id === e.personId);
    const mentor = m.personen.find((x) => x.id === e.mentorId);
    if (!p || p.anonym === true || (p.austritt && p.austritt < von)) continue;
    let tage = 0, begleitet = 0, allein = [];
    for (let d = maxISO(e.von, von); d <= minISO(e.bis, bis); d = addDays(d, 1)) {
      const t = personTag(m, p, d);
      if (!t.dienstId) continue;
      tage++;
      const mt = mentor ? personTag(m, mentor, d) : null;
      if (mt && mt.dienstId === t.dienstId) begleitet++;
      else allein.push(d);
    }
    out.push({ ...e, person: p, mentor, tage, begleitet, allein,
      quote: tage ? Math.round((begleitet / tage) * 100) : null });
  }
  return out;
}
export const maxISO = (a, b) => (a > b ? a : b);
export const minISO = (a, b) => (a < b ? a : b);

/* --------------------------- Qualifikationsmatrix ------------------------ */
/**
 * Wer kann was — und wo hängt eine Qualifikation an zu wenigen Personen?
 * Der Engpass zeigt sich sonst erst bei der Krankmeldung.
 */
export function qualMatrix(m) {
  return memo(m, "qmatrix", () => {
    const aktiv = m.personen.filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false);
    const spalten = (m.qualifikationen || []).map((q) => {
      const traeger = aktiv.filter((p) => qualGueltig(m, p, q.id));
      const jeEinheit = {};
      for (const e of m.einheiten.filter((x) => !x.pool)) {
        jeEinheit[e.id] = traeger.filter((p) => einheitAm(p, heute()) === e.id).length;
      }
      // Betriebsweites Maximum dieser Qualifikation über alle aktiven (nicht archivierten) Dienstarten
      const bedarf = Math.max(0, ...(m.dienstarten || []).filter((d) => d && d.archiviert !== true).map((d) => (d.mindestQual || {})[q.id] || 0));
      const schwaechste = Object.entries(jeEinheit).sort((a, b) => a[1] - b[1])[0];
      return { qual: q, traeger, anzahl: traeger.length, jeEinheit, bedarf,
        bedarfArt: "betriebsweites_max",
        bedarfHinweis: "Betriebsweites Maximum über alle aktiven Dienstarten (nicht einheitenspezifisch).",
        engpass: bedarf > 0 && schwaechste && schwaechste[1] <= bedarf,
        kritisch: bedarf > 0 && schwaechste && schwaechste[1] < bedarf,
        schwaechsteEinheit: schwaechste ? m.einheiten.find((e) => e.id === schwaechste[0]) : null,
        schwaechsteAnzahl: schwaechste ? schwaechste[1] : 0 };
    });
    return { spalten, personen: aktiv,
      engpaesse: spalten.filter((s) => s.engpass).length,
      kritische: spalten.filter((s) => s.kritisch).length };
  });
}

/* ------------------------------- Kontoverlauf ---------------------------- */
/** Zwölf Monate Stundenkonto — die Frage ist nie der Stand, sondern die Richtung. */
export function kontoVerlauf(m, p, bisYm, monate = 12) {
  const out = [];
  const [y, mo] = bisYm.split("-").map(Number);
  for (let i = monate - 1; i >= 0; i--) {
    const d = new Date(y, mo - 1 - i, 1);
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    out.push({ ym: k, label: MON[d.getMonth()].slice(0, 3), kto: stundenkonto(m, p, k),
      ist: istStunden(m, p, k).gesamt, soll: sollStunden(m, p, k) });
  }
  return out;
}
/** Besetzungsverlauf über einen Zeitraum — für das Balkendiagramm im Lagebild. */
export function besetzungsVerlauf(m, ab, tage = 14) {
  const out = [];
  for (let i = 0; i < tage; i++) {
    const d = addDays(ab, i);
    const b = besetzung(m, d);
    let ist = 0, soll = 0, luecken = 0;
    for (const k of Object.keys(b)) {
      ist += b[k].anzahl; soll += b[k].soll;
      if (b[k].diff < 0) luecken += Math.abs(b[k].diff);
    }
    out.push({ datum: d, ist, soll, luecken, quote: soll ? Math.round((ist / soll) * 100) : 100 });
  }
  return out;
}
/** Nachweise nach Ablaufmonat — zeigt, wann eine Welle auf den Betrieb zukommt. */
export function nachweisVerlauf(m, monate = 12) {
  const out = [];
  const h = heute();
  const bekannte = new Set((m.qualifikationen || []).map((q) => q.id));
  for (let i = 0; i < monate; i++) {
    const d = new Date(Number(h.slice(0, 4)), Number(h.slice(5, 7)) - 1 + i, 1);
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    let n = 0;
    for (const p of m.personen) {
      if (!imDienst(p, h)) continue;
      const besitzt = new Set(p.qualifikationen || []);
      for (const x of p.qualNachweise || []) {
        if (x && x.ablauf && x.ablauf.startsWith(k) && bekannte.has(x.qualId) && besitzt.has(x.qualId)) n++;
      }
    }
    out.push({ ym: k, label: MON[d.getMonth()].slice(0, 3), anzahl: n });
  }
  return out;
}

/* --------------------------------- Notizen ------------------------------- */
export const notizenZu = (m, schluessel) => {
  const n = m && m.notizen;
  return n && Object.hasOwn(n, schluessel) && Array.isArray(n[schluessel]) ? n[schluessel] : [];
};

/* ------------------------------- Bereitschaft ---------------------------- */
/** Wer ist wann in Rufbereitschaft — und wer ist Rückfallebene? */
export function bereitschaftsplan(m, ab, tage = 14) {
  const rb = m.dienstarten.filter((d) => d.form === "ruf" && d.archiviert !== true);
  if (!rb.length) return null;
  const out = [];
  for (let i = 0; i < tage; i++) {
    const d = addDays(ab, i);
    const eintraege = [];
    for (const da of rb) {
      const b = besetzung(m, d)[da.id];
      eintraege.push({ da, personen: b.personen, soll: b.soll });
    }
    out.push({ datum: d, eintraege, besetzt: eintraege.some((e) => e.personen.length > 0) });
  }
  return { dienstarten: rb, tage: out };
}

/* ------------------------- Suche für die Kommandoleiste ------------------ */
/**
 * Eine Suche über alles: Ansichten, Personen, Daten, Aktionen.
 * Bei vielen Ansichten ist Tippen schneller als Klicken.
 */
/* Suchwörter der Schnellsuche je Sprungziel (klein geschrieben, Wortanfang zählt). */
export const SUCHWOERTER = {
  start: ["priorität", "prioritäten", "nachricht", "nachrichten"],
  antraege: ["urlaub", "abwesenheit", "antrag", "freizeitausgleich", "überstundenabbau", "sonderurlaub"],
  meine: ["krank", "krankmeldung", "meine dienste", "stundenkonto", "zeiten bestätigen"],
  boerse: ["tausch", "tauschen", "dienst tauschen", "abgeben"],
  offene: ["lücke", "unbesetzt", "einspringen", "ausfall", "ersatz"],
  plan: ["dienstplan", "schichtplan", "plan"],
  jahr: ["urlaubsplanung", "jahresplan", "abwesenheiten"],
  wuensche: ["wunsch", "sperrdienst", "frei wünschen"],
  pruef: ["arbzg", "arbeitszeitgesetz", "ruhezeit", "höchstarbeitszeit", "verstoß"],
  nachweise: ["zertifikat", "schulung", "bescheinigung"],
  quals: ["qualifikation", "abdeckung"],
  personal: ["mitarbeiter", "mitarbeitende", "beschäftigte"],
  buch: ["vorkommnis", "notiz"],
  uebergabe: ["schichtübergabe", "postenübergabe"],
  selbstplan: ["eintragen", "selbst planen"],
  nachweis: ["stundenzettel", "arbeitszeitnachweis"],
  abrechnung: ["lohn", "zuschläge", "konto", "konten", "zeitkonto", "zeitkonten"],
  einstellungen: ["benachrichtigung"],
  aushang: ["aushang", "brett", "mitteilung"],
};

export function kommandoSuche(sitz, nav, frage) {
  const m = sitz.mandant;
  const q = frage.trim().toLowerCase();
  const treffer = [];
  const passt = (t) => !q || String(t).toLowerCase().includes(q);

  for (const [id, label] of nav) {
    if (passt(label)) {
      treffer.push({ art: "ansicht", id, titel: label, unter: "Ansicht öffnen", punkte: label.toLowerCase().startsWith(q) ? 100 : 60 });
      continue;
    }
    /* W1-Livelauf: „Urlaub“ fand nichts, „Anträge“ schon. Suchwörter führen zur Ansicht, die es erledigt — nur unter
       den Ansichten in nav (also den erlaubten); ab zwei Buchstaben, damit ein Buchstabe nur im Titel sucht. */
    /* AB-1 (W9, D17): je näher das Suchwort an der Eingabe, desto weiter vorn — „Urlaub“ trifft „urlaub“ (Anträge)
       vor „urlaubsplanung“ (Jahresansicht), unabhängig von der Reihenfolge in nav; bleibt unter Titeltreffern (60). */
    const wort = q.length >= 2 && (SUCHWOERTER[id] || []).filter((w) => w.startsWith(q)).sort((a, b) => a.length - b.length)[0];
    if (wort) treffer.push({ art: "ansicht", id, titel: label, unter: `Ansicht öffnen · ${wort[0].toUpperCase()}${wort.slice(1)}`,
      punkte: 50 + 5 * q.length / wort.length });
  }

  if (q.length >= 2 && darf(sitz, "staff.view")) {
    for (const p of m.personen) {
      if (!imDienst(p, heute())) continue;
      const name = `${p.nachname}, ${p.vorname}`;
      if (!passt(name) && !passt(p.funktion)) continue;
      const e = m.einheiten.find((x) => x.id === einheitAm(p, heute()));
      treffer.push({ art: "person", id: p.id, titel: name,
        unter: `${p.funktion}${e ? ` · ${e.name}` : ""}`,
        punkte: p.nachname.toLowerCase().startsWith(q) ? 90 : 50 });
    }
  }

  // Datumsangaben: 16.9. · 16.09.2026 · heute · morgen
  const dm = q.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{4})?$/);
  if (dm) {
    const j = dm[3] || heute().slice(0, 4);
    const d = `${j}-${pad(Number(dm[2]))}-${pad(Number(dm[1]))}`;
    treffer.push({ art: "datum", id: d, titel: fLang(d), unter: "Tag öffnen", punkte: 95 });
  }
  if ("heute".startsWith(q) && q) treffer.push({ art: "datum", id: heute(), titel: `Heute · ${fLang(heute())}`, unter: "Tag öffnen", punkte: 80 });
  if ("morgen".startsWith(q) && q) treffer.push({ art: "datum", id: addDays(heute(), 1), titel: `Morgen · ${fLang(addDays(heute(), 1))}`, unter: "Tag öffnen", punkte: 80 });

  const aktionen = [
    ["krank", "Krankmeldung erfassen", darf(sitz, "plan.edit.unit")],
    ["verfuegbarkeit", "Verfügbarkeit bearbeiten", sitz.person.imSchichtdienst !== false && sitz.person.rolle !== "betriebsrat"],
    ["assistent", "Planungsassistent starten", darf(sitz, "plan.edit.all")],
    ["wizard", "Schichtplanung einrichten", darf(sitz, "pattern.edit")],
    ["aushang", "Aushangplan drucken", darf(sitz, "plan.view.unit")],
    ["feldmodus", "Feldmodus umschalten", true],
  ];
  for (const [id, label, erlaubt] of aktionen) if (erlaubt && passt(label))
    treffer.push({ art: "aktion", id, titel: label, unter: "Aktion ausführen", punkte: 70 });

  /* Ganze Sätze verstehen — „Müller krank morgen" statt drei Menüs.
     Steht ganz oben, weil eine erkannte Absicht immer besser passt als ein
     zufälliger Worttreffer. Ausgeführt wird nichts: die Zeile öffnet die
     Ansicht mit vorausgefüllten Feldern, entscheiden tut ein Mensch. */
  if (q.split(/\s+/).length >= 2) {
    const v = verstehe(m, frage);
    if (v && v.befehl && v.sicher) {
      treffer.unshift({ art: "satz", id: v.befehl.id, titel: v.satz,
        unter: "Eingabe verstanden — öffnen", punkte: 200, satz: v });
    } else if (v && v.fehlt && v.fehlt.length) {
      treffer.unshift({ art: "unklar", id: v.befehl ? v.befehl.id : null, titel: v.satz,
        unter: v.fehlt.includes("mehrdeutig") ? "Nachnamen ergänzen" : "Person ergänzen",
        punkte: 190, satz: v });
    }
  }

  treffer.sort((a, b) => b.punkte - a.punkte);
  return treffer.slice(0, 12);
}

/* --------------------------- Briefing für den Tag ------------------------ */
/** Textfassung der Tagesaufgaben — für Benachrichtigung und E-Mail. */
export function briefingText(sitz) {
  const auf = tagesaufgaben(sitz);
  const m = sitz.mandant, p = sitz.person;
  const z = [`CENTRIC · ${m.name}`, fLang(heute()), ""];
  const t = p.imSchichtdienst !== false ? personTag(m, p, heute()) : null;
  if (t && t.dienstId) {
    const da = m.dienstarten.find((x) => x.id === t.dienstId);
    if (da) z.push(`Dein Dienst: ${da.name}, ${da.start}–${da.ende}${zweiterZeiten(da)} Uhr`, "");
  }
  if (!auf.length) z.push("Es liegt nichts an.");
  else { z.push(`${auf.length} ${auf.length === 1 ? "Vorgang" : "Vorgänge"}:`);
    for (const a of auf) z.push(`${a.dringend ? "!" : "·"} ${a.titel}${a.text ? ` — ${a.text}` : ""}`); }
  return z.join("\n");
}


/* ==========================================================================
   EINRICHTUNGSSTAND
   Ein frisch angelegter Betrieb ist leer. Statt den Nutzer suchen zu lassen,
   sagt die App, was als Nächstes fehlt — und führt direkt dorthin.
   ========================================================================== */
export function einrichtungsstand(m) {
  const aktivP = m.personen.filter((p) => imDienst(p, heute()));
  const schicht = aktivP.filter((p) => p.imSchichtdienst !== false);
  const imDienstP = schicht.filter((p) => !istPlatzhalterName(p));
  const schritte = [
    { id: "personal", ziel: "personal", erledigt: imDienstP.length >= 2,
      titel: "Personal anlegen",
      text: imDienstP.length === 0
        ? (schicht.length ? "Bisher nur Zugänge ohne Namen — Namen eintragen, Liste einlesen oder einzeln anlegen"
          : "Noch niemand im Bestand — Liste einlesen oder einzeln anlegen")
        : `${imDienstP.length} Person${imDienstP.length === 1 ? "" : "en"} im Schichtdienst` },
    { id: "rollen", ziel: "personal", erledigt: aktivP.some((p) => ["planer", "subplaner"].includes(p.rolle)),
      titel: "Zugangsarten vergeben",
      text: "Mindestens eine Planung oder Schichtverantwortung festlegen" },
    { id: "quals", ziel: "quals", erledigt: (m.qualifikationen || []).length > 0
        && aktivP.some((p) => p.qualifikationen && p.qualifikationen.length),
      titel: "Qualifikationen zuordnen",
      text: "Wer darf was — Grundlage für Besetzung und Ersatzsuche" },
    { id: "mindest", ziel: "dienste", erledigt: m.dienstarten.some((d) => mindestSumme(d) > 0),
      titel: "Mindestbesetzung festlegen",
      text: "Wie viele Personen je Dienst gebraucht werden" },
    /* Beginn der Stundenkonten (E-KONTO-1 C: CENTRIC setzt den Tag nicht selbst): ohne ihn rechnen die Konten ab dem 1. Januar, und der
       Lohnexport fragt nach jedem Vormonat. Für Betriebe, die schon abgeschlossen haben, gilt der Schritt als erledigt (sie haben die
       Aufgabe „Beginn der Stundenkonten festlegen“; nichts ändert sich an ihnen). */
    { id: "kontobeginn", ziel: "betrieb", erledigt: kontobeginnDes(m) !== null || monateMitAbschlussGeschichte(m).length > 0,
      titel: "Beginn der Stundenkonten festlegen",
      text: "Ab wann die Konten Soll und Ist vergleichen — Vorschlag: Beginn des laufenden Monats. Ohne Tag fehlt dem Lohnexport später die Grundlage" },
    { id: "freigabe", ziel: "plan", erledigt: Object.keys(m.freigaben || {}).length > 0,
      titel: "Ersten Plan freigeben",
      text: "Danach ist der Plan für alle verbindlich" },
  ];
  const offen = schritte.filter((x) => !x.erledigt);
  return { schritte, offen, fertig: offen.length === 0,
    anteil: Math.round(((schritte.length - offen.length) / schritte.length) * 100) };
}


/** Änderungshistorie eines bestätigten Tauschs: je geänderter Zelle ein Eintrag wie bei jeder Planänderung (Datenauskunft), mit der
 *  Herkunft „tausch“: ein freiwilliger Tausch zählt nicht in Planungssicherheit und Verteilung. `zellen`: [personId, vorher, nachher], frei als „-“. */
export function tauschEintraege(datum, zellen) {
  const zeit = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
  return zellen.filter(([, von, nach]) => von !== nach).map(([personId, von, nach]) =>
    ({ id: uid("c"), personId, datum, von, nach, zeit, regelstand: REGELSTAND.version, vorlauf: vorlauf(datum), quelle: HERKUNFT_TAUSCH }));
}

/**
 * Setzt einen genehmigten Antrag im Bestand um: Abwesenheiten werden
 * eingetragen, Tauschgesuche als Abweichung geschrieben.
 */
export function antragUmsetzen(m, a) {
  if (a.typ === "abwesenheit") {
    return { ...m, abwesenheiten: [...m.abwesenheiten,
      { id: uid("a"), personId: a.personId, art: a.art, von: a.von, bis: a.bis,
        notiz: a.text || "" }] };
  }
  if (a.typ === "tausch" && a.partnerId) {
    // Beide Personen tauschen ihre Dienste am betroffenen Tag
    const pA = m.personen.find((x) => x.id === a.personId);
    const pB = m.personen.find((x) => x.id === a.partnerId);
    if (!pA || !pB) return m;
    const dA = personTag(m, pA, a.von).dienstId;
    const dB = personTag(m, pB, a.von).dienstId;
    return { ...m, abweichungen: { ...m.abweichungen,
      [`${pA.id}|${a.von}`]: dB || "-", [`${pB.id}|${a.von}`]: dA || "-" },
      aenderungen: [...tauschEintraege(a.von, [[pA.id, dA || "-", dB || "-"], [pB.id, dB || "-", dA || "-"]]), ...(m.aenderungen || [])].slice(0, 800) };
  }
  return m;
}

/* ==========================================================================
   BRANCHENPAKETE UND FACHLICHE ERWEITERUNGEN
   Ein Kern, mehrere Vertikalen. Was eine Branche braucht, wird als Paket
   freigeschaltet — der Rechenkern bleibt für alle derselbe.
   ========================================================================== */

/* PAKETE und paketVon stehen in stufen.js, neben der Preisliste — die
   Pakete tragen einen Aufpreis, also gehören sie dorthin, wo gerechnet
   wird. Bewusst grob geschnitten: fünf Pakete statt fünfzig Schalter. */

/** Ist ein Merkmal für diesen Betrieb freigeschaltet? */
export const kann = kannMerkmal;   // paketlogik.js: gebuchtes Paket UND nutzbares Merkmal (G9/G10)
/* Die Merkmalsprüfung des Rechenkerns ist seit WP-I12b dieselbe Funktion (server/lib/paketliste.mjs, Vorgabe in befunde.mjs). */
/* ------------------------ Branchenbegriffe ------------------------------- */
/**
 * Dieselbe Sache heißt je Branche anders. Die Begriffe stecken an einer Stelle,
 * damit die Oberfläche in der Sprache des Betriebs spricht.
 */
export const BEGRIFFE = {
  standard: { einheit: "Einheit", person: "Beschäftigte", schicht: "Dienst",
    leitung: "Schichtleitung", uebergabe: "Übergabe", fachkraft: "Fachkraft" },
  sicherheit: { einheit: "Schichtgruppe", person: "Sicherheitskraft", schicht: "Dienst",
    leitung: "Objektleitung", uebergabe: "Postenübergabe", fachkraft: "Sachkundige Kraft" },
  pflege: { einheit: "Wohnbereich", person: "Pflegekraft", schicht: "Dienst",
    leitung: "Wohnbereichsleitung", uebergabe: "Schichtübergabe", fachkraft: "Pflegefachkraft" },
  klinik: { einheit: "Station", person: "Mitarbeitende", schicht: "Dienst",
    leitung: "Stationsleitung", uebergabe: "Schichtübergabe", fachkraft: "Fachpflegekraft" },
  rettung: { einheit: "Wachabteilung", person: "Einsatzkraft", schicht: "Wachdienst",
    leitung: "Wachleitung", uebergabe: "Wachübergabe", fachkraft: "Notfallsanitäter" },
  produktion: { einheit: "Schichtgruppe", person: "Mitarbeitende", schicht: "Schicht",
    leitung: "Schichtführung", uebergabe: "Schichtübergabe", fachkraft: "Anlagenführer" },
};
export const begriff = (m, was) => (BEGRIFFE[m.branche] || BEGRIFFE.standard)[was]
  || BEGRIFFE.standard[was] || was;

/* --------------------------- Fachkraftquote ------------------------------ */
/**
 * Pflege und Klinik arbeiten mit einer Mindestquote examinierter Kräfte je
 * Dienst. Sie wird als Anteil geführt, nicht als absolute Zahl — sonst stimmt
 * sie bei wechselnder Besetzungsstärke nicht mehr.
 */
/** Gilt diese Person als Pflegefachkraft?

    Der Nachweisstand wird gegen heute gerechnet, nicht gegen den fraglichen
    Tag — nachweisStand kennt kein Stichtagsargument. Für die Untergrenzen
    des laufenden Monats ist das richtig; für weit zurückliegende Monate
    wäre eine Rückrechnung nötig, und die gehört dann in nachweisStand. */
export function istFachkraft(m, p) {
  return m.qualifikationen.some((q) => q.fachkraft && qualGueltig(m, p, q.id));
}



/* ------------------ Anrechnung von Bereitschaft und Teildiensten --------- */
/**
 * Bereitschaftsdienst (Anwesenheit am Arbeitsplatz) und Rufbereitschaft
 * (Erreichbarkeit von zu Hause) zählen unterschiedlich. Beide sind
 * Arbeitszeit im Sinne des Arbeitsschutzes, aber nicht in voller Höhe
 * vergütungs- oder kontenwirksam. DIENSTFORMEN, dienstform() und anrechnungsfaktor() stehen in
 * server/lib/lohnrechnung.mjs (WP-16, Nachtrag dritter Review: der Abschluss rechnet damit).
 */

/* --------------------------------------------------------------------------
   AUFENTHALTSBINDUNG

   Ob eine Bereitschaft als Arbeitszeit zählt, entscheidet nicht ihr Name,
   sondern wie eng sie bindet. Der EuGH stellt darauf ab, wie stark die
   Möglichkeit eingeschränkt ist, die freie Zeit zu gestalten — eine
   Rufbereitschaft mit acht Minuten Abrufzeit ist in der Sache
   Bereitschaftsdienst, auch wenn sie anders heißt (EuGH C-580/19,
   C-344/19, jeweils vom 09.03.2021).

   Die Anwendung entscheidet das nicht selbst. Sie erfasst die drei Größen,
   auf die es ankommt — wo man sich aufhalten muss, in welcher Zeit man da
   sein muss, wie viel davon erfahrungsgemäß Einsatz ist — und sagt, wenn
   die Angaben nicht zur gewählten Form passen. Die Bewertung bleibt beim
   Betrieb und seinem Tarifvertrag.
   -------------------------------------------------------------------------- */
export const AUFENTHALT = [
  { id: "arbeitsplatz", name: "Am Arbeitsplatz",
    text: "Anwesenheit im Betrieb oder an einer vom Betrieb bestimmten Stelle." },
  { id: "naehe", name: "In erreichbarer Nähe",
    text: "Aufenthalt in einem vom Betrieb vorgegebenen Umkreis." },
  { id: "frei", name: "Frei wählbar",
    text: "Nur Erreichbarkeit geschuldet, der Ort ist Sache der Person." },
];
export const aufenthaltVon = (id) => AUFENTHALT.find((x) => x.id === id) || AUFENTHALT[0];

/**
 * Passt die Ausgestaltung zur gewählten Dienstform?
 *
 * Kein Urteil, ein Hinweis: Die Anwendung kennt weder den Tarifvertrag noch
 * die tatsächliche Belastung. Sie merkt nur an, wo die Angaben in eine
 * andere Richtung zeigen als die Form.
 */
export function bereitschaftHinweise(da) {
  const aus = [];
  if (!da || (da.form !== "ruf" && da.form !== "bereitschaft")) return aus;
  const abruf = da.abrufMinuten === null || da.abrufMinuten === undefined || da.abrufMinuten === "" ? NaN : Number(da.abrufMinuten);
  const anteil = da.einsatzAnteil === null || da.einsatzAnteil === undefined || da.einsatzAnteil === "" ? NaN : Number(da.einsatzAnteil);

  if (da.form === "ruf" && da.aufenthalt === "arbeitsplatz")
    aus.push({ schwere: "warn",
      text: "Als Rufbereitschaft geführt, verlangt aber Anwesenheit am Arbeitsplatz. "
        + "Wer den Ort nicht wählen kann, leistet Bereitschaftsdienst — und der ist "
        + "in voller Länge Arbeitszeit." });

  if (da.form === "ruf" && Number.isFinite(abruf) && abruf > 0 && abruf <= 20)
    aus.push({ schwere: "warn",
      text: `Abrufzeit ${abruf} Minuten. Der EuGH sieht eine so kurze Frist als so `
        + "einschneidend an, dass die Zeit in der Regel als Arbeitszeit zählt "
        + "(EuGH C-580/19). Die Einstufung als Rufbereitschaft gehört geprüft." });

  if (da.form === "ruf" && Number.isFinite(anteil) && anteil >= 0.3)
    aus.push({ schwere: "warn",
      text: `Erfahrungsgemäß ${Math.round(anteil * 100)} Prozent Einsatz. Bei dieser Dichte `
        + "ist die Erholungswirkung dahin; Tarifverträge sehen dann meist eine höhere "
        + "Bewertung oder Bereitschaftsdienst vor." });

  if (da.form === "bereitschaft" && da.aufenthalt === "frei")
    aus.push({ schwere: "info",
      text: "Als Bereitschaftsdienst geführt, der Aufenthalt ist aber frei wählbar. "
        + "Das ist der Sache nach Rufbereitschaft — prüfe die Form." });

  if ((da.form === "ruf" || da.form === "bereitschaft") && !Number.isFinite(abruf))
    aus.push({ schwere: "info",
      text: "Keine Abrufzeit hinterlegt. Sie ist die Größe, an der die "
        + "arbeitszeitrechtliche Bewertung hängt — ohne sie lässt sich die Form nicht belegen." });

  return aus;
}

/* --------------------- Mehrstufige Genehmigung --------------------------- */
/**
 * Manche Anträge brauchen zwei Unterschriften — etwa Sonderurlaub oder
 * Fortbildungen mit Kostenfolge. Die Stufen sind je Betrieb einstellbar.
 */
export const STUFEN_STD = { urlaub: 1, tausch: 1, schulung: 2, sonder: 2, krank: 0, ausgleich: 1 };
export const stufenFuer = (m, art) => (m.genehmigungsstufen || STUFEN_STD)[art] ?? 1;
/** Wie weit ist ein Antrag? */
export function genehmigungsStand(m, a) {
  const noetig = stufenFuer(m, a.art || a.typ);
  const erteilt = (a.freigaben || []).length;
  return { noetig, erteilt, offen: Math.max(0, noetig - erteilt), fertig: erteilt >= noetig,
    naechste: erteilt === 0 ? "Schichtverantwortung, Planung oder Organisationsleitung" : "Planung oder Organisationsleitung" };
}
/** Darf diese Person die nächste Stufe erteilen? */
export function darfStufe(sitz, a, stand) {
  const p = sitz && sitz.person;
  const meinName = p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : "";
  const meineId = p && p.id !== undefined && p.id !== null ? String(p.id) : "";
  const freigaben = Array.isArray(a && a.freigaben) ? a.freigaben : [];
  if (freigaben.some((f) => f && ((meineId && f.vonId !== undefined && f.vonId !== null && String(f.vonId) === meineId)
    || (meinName && typeof f.von === "string" && f.von.trim() === meinName)))) return false;
  if (stand.erteilt === 0) return darf(sitz, "req.approve.unit") || darf(sitz, "req.approve.all");
  return darf(sitz, "req.approve.all") || darf(sitz, "org.edit");
}

/* --------------------------- Schichtübergabe ----------------------------- */
/**
 * Die Übergabe ist in Pflege und Klinik ein eigener, dokumentationspflichtiger
 * Vorgang: Wer übergibt an wen, was ist offen, was ist besonders.
 */
export const UEBERGABE_FELDER = [
  { id: "lage", label: "Lage und Besonderheiten", pflicht: true,
    hinweis: "Was die übernehmende Schicht wissen muss." },
  { id: "offen", label: "Offene Aufgaben", pflicht: false,
    hinweis: "Was noch zu erledigen ist, mit Zeitbezug." },
  { id: "vorkommnis", label: "Besondere Vorkommnisse", pflicht: false,
    hinweis: "Ereignisse mit Dokumentationspflicht." },
  { id: "material", label: "Material und Betriebsmittel", pflicht: false,
    hinweis: "Fehlendes, Defektes, Übergebenes." },
];
/* Ältere Betriebe trugen `uebergaben: {}` (siehe leererMandant). */
export const uebergabenVon = (m) => (Array.isArray(m.uebergaben) ? m.uebergaben : []);
/* Eine Übergabe je Tag, Dienstart und Einheit (Commit C2; fehlend wie null). */
export const uebergabeAm = (m, datum, dienstId, einheitId = null) =>
  uebergabenVon(m).find((u) => u.datum === datum && u.dienstId === dienstId
    && (u.einheitId ?? null) === (einheitId ?? null)) || null;
/** Übergaben, die fällig, aber nicht erfolgt sind. */
export function offeneUebergaben(m, tage = 3, einheitId = null) {
  if (!kann(m, "uebergabe")) return [];
  const out = [];
  for (let i = tage; i >= 1; i--) {
    const d = addDays(heute(), -i);
    for (const da of m.dienstarten) {
      if (da.posten || da.form === "ruf") continue;
      const b = besetzung(m, d)[da.id];
      /* Fällig je Einheit: nur, wenn jemand aus ihr im Dienst war. */
      const personen = einheitId ? b.personen.filter((p) => einheitAm(p, d) === einheitId) : b.personen;
      if (!personen.length) continue;
      if (!uebergabeAm(m, d, da.id, einheitId)) out.push({ datum: d, dienstart: da, personen });
    }
  }
  return out;
}

/* --------------------------- Lohnausgabe --------------------------------- */
/* LOHNARTEN_STD (übliche Lohnartennummern als Startwerte, einstellbar) steht seit WP-16 (Nachtrag dritter Review
   N-d) in server/lib/lohnrechnung.mjs: Der Abschluss friert die wirksamen Lohnarten ein — eigene oder diese. */
/**
 * Erzeugt den Lohnartensatz je Person für einen Monat.
 * Bewusst als Stunden je Lohnart — Entgelte gehören in die Lohnabrechnung.
 *
 * Abgeschlossener Monat (WP-16, Nachtrag dritter Review H-1): NUR aus dem Freeze (datevAusFreeze) — Lohnarten,
 * Zugehörigkeit, Zuschläge, Bereitschaft/Ruf, Konto (Mehrarbeit) und Personalangaben wie zum Abschluss. Ein später
 * geänderter Übertrag, ein geänderter offener Vormonat, ein umbenannter oder aus dem Personalstamm entfernter
 * Mensch ändern die Zeilen nicht; der Server rechnet beim Bestätigen des Lohnexports dieselben Zeilen nach.
 * Unbrauchbarer Freeze (Version, Verzeichnis, Lohnarten): keine Zeilen — die Lohnausgabe nennt den Prüffall.
 * Altabschlüsse (Schema 1/2) rechnen wie bisher, gekennzeichnet als nicht reproduzierbar.
 *
 * Unvollendeter Monat: nur geleistete (bis gestern) oder bestätigte Dienste und keine Mehrarbeit (der Kontostand rechnet mit dem ganzen
 * Monat). Nur die ausdrücklich vorläufige Ausgabe (`mitPlan`) enthält die Planzeit des ganzen Monats.
 */
/** P05 / A-5 Variante A + P07: Zählt die Person in `ym` für die Lohnausgabe (und `ohneNummer`-Prüfung)?
 *  Unbekannter/gelöschter Freeze → false; gespeichertes `fm.i` (0/1) gilt unverändert; Schema 1 ohne `fm.i` behält
 *  die alte 28.-Grenze (P07); offene Monate nutzen `imDienstImMonat(p, ym)` (alle Tage bis zum Austritt). */
export function personAktivInLohnausgabe(m, p, ym, st = freezeStatus(m, ym)) {
  if (st && st.unbekannt) return false;
  const fm = eingefrorenerMonat(m, p, ym);
  return fm && (fm.i === 0 || fm.i === 1) ? fm.i === 1 : (st ? imDienst(p, `${ym}-28`) : imDienstImMonat(p, ym));
}

export function datevSaetze(m, ym, { mitPlan = false } = {}) {
  const st = freezeStatus(m, ym);
  if (st && st.unbekannt) return [];
  /* Ab Revision 2 (WP-16c) nur die Differenz zur exportierten Revision — der gekennzeichnete Korrekturexport. */
  if (st && st.reproduzierbar) return exportZeilenFuer(m, ym).zeilen;
  /* Abgeschlossener Monat (WP-16, Nachtrag M-neu-2): Lohnarten und Zugehörigkeit (im Dienst am 28.) wie zum
     Abschluss — ein rückwirkend verlegter Austritt lässt niemanden aus dem abgeschlossenen Monat fallen. */
  const fb = eingefrorenerBetrieb(m, ym);
  /* Schema 2 ohne Lohnarten (la: null): nicht die heutigen nehmen (Nachtrag dritter Review M-1) — keine Zeilen. */
  if (st && st.schema >= 2 && !(fb && fb.la && typeof fb.la === "object")) return [];
  const la = (fb && "la" in fb ? fb.la : m.lohnarten) || LOHNARTEN_STD;
  /* W9-Lohn 3: offener Monat mit der Wahl „Zuwachs“ (nur mit dem Schalter) — vorläufig, wie das ganze offene Blatt. */
  const zuwachs = !fb && lohnSchalter("mehrarbeitWahl") && la.mehrarbeit && la.mehrarbeit.form === "zuwachs";
  const stichtag = !mitPlan && monatUnvollendet(m, ym) ? heute() : null;
  const zeilen = [];
  for (const p of m.personen) {
    if (!personAktivInLohnausgabe(m, p, ym, st)) continue;
    /* Freeze fehlt (N3): keine Zeilen statt 0 h — die Lohnausgabe nennt den Prüffall (lohnPruefZeilen, exportWarnung). */
    if (abschlussLuecke(m, p, ym)) continue;
    const w = zuschlagWert(m, p, ym, stichtag);
    const kto = stundenkonto(m, p, ym);
    const eintrag = (schluessel, stunden) => {
      if (!Number.isFinite(stunden) || Math.abs(stunden) < 0.01) return;
      const l = la[schluessel] || { nr: "9999", text: schluessel };
      const bez = schluessel === "mehrarbeit" && zuwachs && /\bKontostand\b/.test(String(l.text))
        ? String(l.text).replace(/\bKontostand\b/, "Zuwachs")
        : l.text;
      zeilen.push({ personalnummer: p.personalnummer || p.id, nachname: p.nachname, vorname: p.vorname,
        lohnart: l.nr, bezeichnung: bez, stunden: Math.round(stunden * 100) / 100, monat: ym });
    };
    eintrag("nacht", w.std.nacht);
    eintrag("sonntag", w.std.sonntag);
    eintrag("feiertag", w.std.feiertag);
    eintrag("samstag", w.std.samstag);
    // Bereitschaftsanteile getrennt ausweisen
    let ber = 0, ruf = 0;
    const [y, mo] = ym.split("-").map(Number);
    for (let i = 1; i <= dim_(y, mo - 1); i++) {
      const d = `${ym}-${pad(i)}`;
      /* Abgeschlossener Monat: der eingefrorene Dienst (WP-16, Review H1). Stunden aus dem Ist des Tages — Sommerzeit,
         erfasste Zeit (Nachtrag vierter Review N-1, wie summeAusTagen im Freeze); ohne Ist-Zeit die Dauer an dem Tag. */
      const t = istTag(m, p, d);
      const da = t.da;
      if (!da || (stichtag && nochNichtGeleistet(m, p, d, da, stichtag))) continue;
      const stdRoh = t.idn && t.idn.std !== null && t.idn.std !== undefined && Number.isFinite(Number(t.idn.std)) ? Number(t.idn.std) : dauerAm(d, da);
      const std = Number.isFinite(stdRoh) && stdRoh >= 0 ? stdRoh : 0;
      if (da.form === "bereitschaft") ber += std;
      else if (da.form === "ruf") ruf += std;   // nur die Form (P5, 2026-11-29), wie summeAusTagen (isteinfrieren.mjs)
    }
    eintrag("bereitschaft", ber);
    eintrag("ruf", ruf);
    const ma = zuwachs ? kontoZuwachsOffen(m, p, ym) : kto;
    if (!stichtag && Number.isFinite(ma) && ma > 0) eintrag("mehrarbeit", ma);
  }
  return zeilen;
}
/* csvFeld (ein Feld der Trennzeichendatei) und csvText (Freitext, zusätzlich
   gegen Formel-Injection) stehen in src/csvfeld.js. */

/**
 * Der Stand, aus dem die Lohnausgabe eines abgeschlossenen Monats entsteht (WP-16, Nachtrag dritter Review H-2):
 * Prüfsumme und Kennung des Abschlusses, Revision und die Prüfsumme der Zeilen. Die Oberfläche merkt ihn sich beim
 * Ausgeben der Datei und schickt genau ihn beim Bestätigen des Lohnexports mit; der Server vergleicht (409 bei
 * Abweichung). null für einen offenen Monat.
 */
/** Der zuletzt ausgegebene Stand je Betrieb und Monat (nur in dieser Sitzung der Oberfläche). */
export const EXPORT_STAND = new Map();
export function lohnexportStand(m, ym) {
  const e = m && m.monatsabschluss && m.monatsabschluss[ym];
  if (!e || e.abgeschlossen !== true) return null;
  return { monat: ym, abdruck: e.abdruck ?? null, stand: e.stand ?? null, revision: Number.isInteger(e.revision) ? e.revision : 1,
    zeilen: datevZeilenAbdruck(datevSaetze(m, ym)) };
}
/**
 * Dateiname der Lohnausgabe: im abgeschlossenen Monat mit Revision und Prüfsumme (die Datei selbst bleibt im Format);
 * im unvollendeten als Zwischenstand oder, mit Planzeit, ausdrücklich als vorläufig gekennzeichnet.
 */
export function lohnausgabeDateiname(m, ym, endung, { mitPlan = false } = {}) {
  const s = lohnexportStand(m, ym);
  const offen = monatUnvollendet(m, ym);
  const vor = offen && mitPlan ? "VORLAEUFIG_mit_Planzeit_" : "";
  const nach = s && s.abdruck ? `_${s.revision > 1 ? "korrektur_" : ""}r${s.revision}_${String(s.abdruck).slice(0, 12)}`
    : offen && !mitPlan ? `_zwischenstand_${heute()}` : "";
  return `lohnausgabe_${vor}${dateiTeil(m.name || "")}_${ym}${nach}.${endung}`;
}

/** Kategorien der Überstimmung offener oder geänderter Vormonate beim Lohnexport — dieselbe Liste wie der Server. */
export const VORMONAT_KATEGORIEN = Object.entries(VORMONAT_KATEGORIEN_SERVER).map(([id, text]) => ({ id, text }));
/**
 * Rückfrage vor dem Bestätigen des Lohnexports (WP-16, Nachtrag vierter Review A-2): Nennt die Vormonate des Jahres,
 * die offen sind (oder beim Abschluss waren) oder seit dem Abschluss wiederöffnet und neu abgeschlossen wurden. Mit
 * `vormonate: true` bestätigt der Server nur mit ausdrücklicher Überstimmung (Kategorie und Begründung).
 */
export function lohnexportRueckfrage(m, ym) {
  const h = datevHinweise(m, ym);
  const offen = h ? h.vormonateOffen : [], geaendert = h ? h.vormonatGeaendert : [];
  /* Ohne Beginn der Stundenkonten gelten ALLE früheren Monate des Jahres als offen (stundenkonto-beginn.mjs kontobasis): Die Ursache und der
     nächste Schritt stehen dabei, statt nur „Vormonat offen“. Der Text der Serverantwort (409 VORMONAT_OFFEN) bleibt, wie er ist. */
  const ohneBeginn = offen.length > 0 && kontobasis(m, ym) === null;
  const teile = [
    geaendert.length ? `Seit dem Abschluss wiederöffnet und neu abgeschlossen (geändert): ${geaendert.map(monatText).join(", ")} — das Konto (Mehrarbeit) dieses Monats ist veraltet.` : "",
    offen.length ? `Vormonat offen oder beim Abschluss offen: ${offen.map(monatText).join(", ")} — das Konto (Mehrarbeit) ist vorläufig.` : "",
    ohneBeginn ? KONTOBEGINN_LOHN_HINWEIS : ""].filter(Boolean);
  return { vormonate: teile.length > 0, offen, geaendert, ohneBeginn, text: teile.join("\n") };
}
/** Ursache und nächster Schritt, wenn der Lohnexport wegen fehlendem Beginn der Stundenkonten nach allen Vormonaten fragt. */
export const KONTOBEGINN_LOHN_HINWEIS = "Ursache: Für diesen Betrieb ist kein Beginn der Stundenkonten festgelegt, deshalb zählen alle früheren Monate des Jahres als offen. "
  + "Nächster Schritt: Hatte der Betrieb in diesen Monaten noch keine Zeitdaten in CENTRIC, bestätigst du jetzt ausdrücklich mit der Kategorie „Vormonate vor der Inbetriebnahme“ und einer kurzen Begründung. "
  + "Damit das bei den nächsten Abschlüssen nicht wieder nachfragt, legst du unter Betrieb → Standorte und Schalter → „Beginn der Stundenkonten“ den Tag fest (Vorschlag: Beginn des laufenden Monats); für diesen schon abgeschlossenen Monat ändert das nichts.";
/** Zuwachs im offenen Monat: Ist − Soll des Monats; null, wenn nicht rechenbar. */
function kontoZuwachsOffen(m, p, ym) {
  /* W10 L-34: wie der Abschluss (kontoZuwachs in isteinfrieren.mjs) — Ist − Soll des Monats, ohne Übertrag und Vormonate. */
  const ist = istStunden(m, p, ym).gesamt, soll = sollStunden(m, p, ym);
  return Number.isFinite(ist) && Number.isFinite(soll) ? Math.round((ist - soll) * 100) / 100 : null;
}
/**
 * Die Form der Mehrarbeit im Monat (W9-Lohn 3): abgeschlossen die eingefrorene Wahl; offen die gespeicherte, nur mit
 * dem Lohnschalter. "kontostand" oder "zuwachs".
 */
export function mehrarbeitForm(m, ym) {
  const fb = eingefrorenerBetrieb(m, ym);
  if (fb) return fb.la && fb.la.mehrarbeit && fb.la.mehrarbeit.form === "zuwachs" ? "zuwachs" : "kontostand";
  const la = m && m.lohnarten;
  return lohnSchalter("mehrarbeitWahl") && la && la.mehrarbeit && la.mehrarbeit.form === "zuwachs" ? "zuwachs" : "kontostand";
}
export const ZUWACHS_TEXT = "Mehrarbeit = Zuwachs des Stundenkontos in diesem Monat (Ist − Soll dieses Monats; Übertrag und "
  + "Vormonate zählen nicht) — nur positive Werte; ohne rechenbares Ist oder Soll keine Zeile, sondern ein Prüffall.";
/** Erklärung der Lohnart Mehrarbeit für den Monat, passend zur Form. */
export const mehrarbeitText = (m, ym) => (mehrarbeitForm(m, ym) === "zuwachs" ? ZUWACHS_TEXT : KONTOSTAND_TEXT);
/** Die Lohnartennummer der Mehrarbeit (Kontostand) für einen Monat: im abgeschlossenen Monat aus dem Freeze. */
export function mehrarbeitNr(m, ym) {
  const fb = eingefrorenerBetrieb(m, ym);
  const la = (fb && fb.la && typeof fb.la === "object" ? fb.la : m.lohnarten) || LOHNARTEN_STD;
  return String(((la && la.mehrarbeit) || LOHNARTEN_STD.mehrarbeit).nr);
}
export const KONTOSTAND_TEXT = "Mehrarbeit = Stand des Stundenkontos zum Monatsende (Übertrag + alle Monate des Jahres), "
  + "kein Zuwachs dieses Monats — nicht über mehrere Monate addieren.";
/**
 * Personen, die im Monat beschäftigt waren, aber in historischen Alt-Abschlüssen (vor A-5 Variante A, P07) am 28. nicht
 * im Dienst waren und deshalb keine Zeilen erhielten. Offen (A-5 Variante A) und neue Schema-3-Abschlüsse geben Lohnzeilen
 * bis zum Austritt aus — dort ist die Liste leer.
 */
export function ohneZeilenImMonat(m, ym) {
  const h = datevHinweise(m, ym);
  if (h && !h.unbekannt && !h.nichtReproduzierbar) return h.ausgetreten;
  if (!h || h.unbekannt) return [];
  const [y, mo] = ym.split("-").map(Number);
  const tage = Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);
  return m.personen.filter((p) => !imDienst(p, `${ym}-28`) && tage.some((d) => imDienst(p, d)))
    .map((p) => ({ personId: p.id, personalnummer: p.personalnummer || p.id, nachname: p.nachname, vorname: p.vorname,
      austritt: typeof p.austritt === "string" && p.austritt.slice(0, 7) === ym ? p.austritt.slice(0, 10) : null }));
}
export function ohneZeilenText(m, ym) {
  const l = ohneZeilenImMonat(m, ym);
  if (!l.length) return [];
  const datum = (x) => `${x.slice(8, 10)}.${x.slice(5, 7)}.${x.slice(0, 4)}`;
  return [`HINWEIS: ${l.length === 1 ? "1 Person" : `${l.length} Personen`} am 28. nicht im Dienst — ausgetreten – Zeilen nicht ausgegeben `
    + "(auch keine Zuschläge, Bereitschaft oder Mehrarbeit; Alt-Abschluss vor A-5 Variante A, P07):",
  ...l.map((x) => `  ${x.nachname || "?"}, ${x.vorname || "?"} (${x.personalnummer})${x.austritt ? `, Austritt ${datum(x.austritt)}` : ", Eintritt nach dem 28."}`), ""];
}

/**
 * Die Lohnausgabe als Trennzeichendatei.
 *
 * Kein amtliches DATEV-Importformat — die gibt es (LODAS und Lohn und Gehalt),
 * beide mit vorgeschriebenem Kopfsatz und fester Feldfolge. Diese Datei ist
 * eine schlichte, klar benannte Spaltenliste, wie sie ein Lohnbüro in seinen
 * Import einliest oder in die eigene Maske übernimmt. Sie ist bewusst so
 * gehalten, dass ein Mensch sie lesen und prüfen kann, bevor er sie weitergibt.
 *
 * Byte-Reihenfolge-Marke und CRLF stehen davor, damit Excel Umlaute nicht
 * zerlegt — ohne beides wird aus Müller ein MÃ¼ller.
 *
 * Prüfsumme und Revision eines abgeschlossenen Monats stehen nicht in der Datei (das Spaltenformat bleibt, wie
 * Importe es erwarten), sondern im Dateinamen und im Blatt zum Gegenlesen (lohnausgabeText).
 */
export function datevCSV(m, ym, wahl) {
  /* Feste Reihenfolge: Personalnummer, dann Lohnart. Vorher kam die Reihenfolge
     aus der Personalliste — zwei Ausgaben desselben Monats konnten sich
     unterscheiden, ohne dass sich eine Zahl geändert hatte. */
  /* Dieselbe Reihenfolge wie die Zeilen-Prüfsumme (datevReihenfolge, WP-16 Nachtrag vierter Review N-2). */
  const z = datevSaetze(m, ym, wahl).slice().sort(datevReihenfolge);
  const [jahr, monat] = ym.split("-");
  /* Vorläufig mit Planzeit: auch in der Freitextspalte gekennzeichnet; Spalten und Lohnartennummern bleiben. */
  const marke = wahl && wahl.mitPlan && monatUnvollendet(m, ym) ? "VORLÄUFIG mit Planzeit: " : "";
  const kopf = ["Personalnummer", "Nachname", "Vorname", "Lohnart", "Bezeichnung",
    "Stunden", "Monat", "Jahr"];
  const zeilen = [kopf.join(";")];
  /* Textfelder gegen Formel-Injection (SI-02), Zahlen über csvFeld. */
  for (const x of z) zeilen.push([csvText(x.personalnummer), csvText(x.nachname), csvText(x.vorname), csvText(x.lohnart),
    csvText(marke + x.bezeichnung), csvFeld(n2(x.stunden)), csvFeld(monat), csvFeld(jahr)].join(";"));
  return ("\uFEFF" + zeilen.join("\r\n")).normalize("NFC");
}

/**
 * Dieselben Zahlen als lesbares Blatt — zum Gegenlesen, bevor die Datei das
 * Haus verlässt. Eine Trennzeichendatei prüft niemand gern am Bildschirm.
 */
/**
 * WP-14c-Nachbesserung (Betreiberentscheidung 2026-11-18, P2-12 Variante B: sichtbare Kennzeichnung): BESTÄTIGTE
 * Ist-Zeiten eines Monats, deren Pause die Anwesenheit erreicht oder übersteigt (istZeitFuer: pauseUeberAnwesenheit,
 * WP-14c F2 / M-14c-1). Sie zählen 0 h; die Kennzeichnung erreichte bisher keine Oberfläche (pruefHinweis zählt nur
 * unbestätigte Prüffälle). Der Dienst des Tages wie in der Rechnung (istTag: im abgeschlossenen Monat der eingefrorene),
 * die Erfassung wie gespeichert — so auch für Abschlüsse vor der Kennzeichnung. Nur Kennzeichnung: keine Stunde,
 * kein Freeze und keine Prüfsumme ändert sich. Ohne Zugang zu den Ist-Daten keine Fälle (istZeitFuer). Ohne Fälle null.
 * @returns {null | {anzahl: number, monat: string, faelle: Array<{personId: string, datum: string}>, text: string}}
 */
export function pauseAnwesenheitFaelle(m, ym) {
  const erf = m && m.erfassung && typeof m.erfassung === "object" && !Array.isArray(m.erfassung) ? m.erfassung : {};
  const personen = new Map((Array.isArray(m && m.personen) ? m.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  const faelle = [];
  for (const [k, e] of Object.entries(erf)) {
    const [pid, d] = String(k).split("|");
    if (!d || !d.startsWith(`${ym}-`) || !e || typeof e !== "object" || !e.bestaetigt) continue;   // Wahrheitswert wie istZeitFuer (Review #368, N2)
    const p = personen.get(pid);
    if (!p) continue;
    const t = istTag(m, p, d);
    if (!t || !t.da || t.abwesenheit) continue;
    if (istZeitFuer(m, p, d, t.da).pauseUeberAnwesenheit === true) faelle.push({ personId: pid, datum: d });
  }
  if (!faelle.length) return null;
  faelle.sort((a, b) => a.datum.localeCompare(b.datum) || a.personId.localeCompare(b.personId));
  const n = faelle.length;
  const monat = monatText(ym);
  return { anzahl: n, monat, faelle,
    text: `${n === 1 ? "1 Ist-Zeit" : `${n} Ist-Zeiten`} im ${monat} mit einer Pause so lang wie die Anwesenheit `
      + `oder länger: ${n === 1 ? "Sie zählt" : "Sie zählen"} mit 0 h im Stundenkonto und in der Lohnausgabe. Bitte prüfen und über die Korrektur berichtigen.` };
}

/* Betreiberentscheidung 14.12.2026, Nr. 6: Ist-Zeiten, die in Konto und Lohnausgabe zählen, ohne dass eine Person sie
   geprüft hat („automatisch übernommen“ oder ohne Prüfangabe). Nur Kennzeichnung: keine Stunde, keine Lohnzeile, kein
   Freeze und kein Eintrag ändert sich. Der Dienst des Tages wie in der Rechnung (istTag: im abgeschlossenen Monat der
   eingefrorene, auch für Personen, die nicht mehr im Personalstamm stehen). */
function ungepruefteFaelle(m, monate, personId) {
  const erf = m && m.erfassung && typeof m.erfassung === "object" && !Array.isArray(m.erfassung) ? m.erfassung : {};
  const personen = new Map((Array.isArray(m && m.personen) ? m.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  const faelle = [];
  for (const [k, e] of Object.entries(erf)) {
    const [pid, d] = String(k).split("|");
    if (!d || !monate.has(d.slice(0, 7)) || !e || typeof e !== "object" || !e.bestaetigt) continue;   // Wahrheitswert wie istZeitFuer
    if (personId !== undefined && personId !== null && pid !== String(personId)) continue;
    const stand = pruefstandVon(e);
    if (stand === PRUEFSTAND.PERSON) continue;
    const p = personen.get(pid) || { id: pid };
    if (!personen.has(pid) && !eingefrorenerTag(m, p, d)) continue;
    const t = istTag(m, p, d);
    if (!t || !t.idn || !t.idn.erfasst) continue;
    faelle.push({ personId: pid, datum: d, automatisch: stand === PRUEFSTAND.AUTOMATISCH });
  }
  return faelle.sort((a, b) => a.datum.localeCompare(b.datum) || a.personId.localeCompare(b.personId));
}
export const ungeprueftStandText = (f) => (f.automatisch ? AUTOMATISCH_TEXT : OHNE_ANGABE_TEXT);
/** @returns {null | {anzahl: number, automatisch: number, ohneAngabe: number, monat: string, faelle: Array<{personId: string, datum: string, automatisch: boolean}>, text: string}} */
export function ungepruefteIstZeiten(m, ym, personId) {
  const faelle = ungepruefteFaelle(m, new Set([ym]), personId);
  if (!faelle.length) return null;
  const n = faelle.length, automatisch = faelle.filter((f) => f.automatisch).length, ohneAngabe = n - automatisch;
  const monat = monatText(ym);
  const teile = [automatisch ? `${automatisch} ${AUTOMATISCH_TEXT}` : "", ohneAngabe ? `${ohneAngabe} ${OHNE_ANGABE_TEXT}` : ""].filter(Boolean);
  return { anzahl: n, automatisch, ohneAngabe, monat, faelle,
    text: `${n === 1 ? "1 Ist-Zeit" : `${n} Ist-Zeiten`} im ${monat} ${n === 1 ? "ist" : "sind"} nicht geprüft (${teile.join("; ")}). `
      + `${n === 1 ? "Sie zählt" : "Sie zählen"} in Stunden, Stundenkonto, Zuschlägen und Lohnausgabe wie erfasst.` };
}
/** Für die Rückfrage vor Lohn- und Zuschläge-CSV, wenn ungeprüfte Ist-Zeiten eingehen. */
export const UNGEPRUEFT_RUECKFRAGE = "Die CSV-Datei enthält dazu keine Kennzeichnung. Dazu wird eine Begleitdatei ausgegeben – bitte mit weitergeben.";
/** Die Begleitdatei wird als Text gelesen: Ein Zeilenumbruch in einem Namen darf keine zusätzliche Zeile vortäuschen. */
const einzeilig = (w) => String(w ?? "").replace(/[\r\n\u0085\u2028\u2029]+/g, " ");
/**
 * Begleitdatei zum Lohn- und Zuschlagsexport (Entscheidung 14.12.2026 Nr. 6, Variante V1): die ungeprüften Ist-Zeiten des
 * Monats als eigene Textdatei — kein Importformat; CSV, Name und Prüfsummen bleiben. `kennungen` (Personen-ID →
 * Personalnummer, Name wie in der CSV) begrenzt, wer genannt wird: Wer nicht in der CSV steht, wird nur gezählt. Keine
 * Zeiten, keine Gründe. Ohne ungeprüfte Zeiten null. `zusatz`: weitere Zeile am Ende.
 */
export function ungeprueftBegleitdatei(m, ym, csvName, kennungen, zusatz = "") {
  const u = ungepruefteIstZeiten(m, ym);
  if (!u) return null;
  const liste = u.faelle.flatMap((f) => (kennungen.has(f.personId) ? [{ ...f, k: kennungen.get(f.personId) }] : []))
    .sort((a, b) => String(a.k.personalnummer).localeCompare(String(b.k.personalnummer), "de", { numeric: true })
      || String(a.k.nachname).localeCompare(String(b.k.nachname), "de") || String(a.k.vorname).localeCompare(String(b.k.vorname), "de")
      || a.datum.localeCompare(b.datum));
  const rest = u.anzahl - liste.length;
  const name = `${csvName.replace(/\.csv$/, "")}_ungeprueft.txt`;
  const zeilen = [`Begleitdatei zu ${csvName}`, `Nicht geprüfte Ist-Zeiten im ${u.monat}: ${u.anzahl}`,
    "Keine Importdatei. Die Zeiten gehen wie erfasst in Stunden und Zuschläge ein; geprüft sind sie nicht.", "",
    "Personalnummer;Nachname;Vorname;Datum;Prüfstand",
    ...liste.map((f) => [f.k.personalnummer, f.k.nachname, f.k.vorname, f.datum, ungeprueftStandText(f)].map(einzeilig).map(csvText).join(";")),
    ...(rest ? ["", `${liste.length ? "Weitere " : ""}${rest} nicht geprüfte ${rest === 1 ? "Ist-Zeit gehört" : "Ist-Zeiten gehören"} zu Personen ohne Zeile in ${csvName}; `
      + "sie sind hier nicht namentlich aufgeführt."] : []),
    ...(zusatz ? ["", zusatz] : [])];
  return { name, anzahl: u.anzahl, inhalt: csvDatei(zeilen) };
}
/**
 * Begleitdatei zur Lohnausgabe: genannt wird, wer in `saetze` (den Zeilen der CSV) steht — mit genau deren Angaben.
 * Abgeschlossen trägt die CSV Nummer und Namen aus dem Abschluss, auch für Personen, die nicht mehr im Stamm stehen.
 */
export function lohnBegleitdatei(m, ym, csvName, saetze) {
  const u = ungepruefteIstZeiten(m, ym);
  if (!u) return null;
  const personen = new Map(m.personen.map((p) => [String(p.id), p]));
  const nummer = (p) => String(p.personalnummer || p.id);
  const kennungen = new Map();
  for (const pid of new Set(u.faelle.map((f) => f.personId))) {
    const p = personen.get(pid) || { id: pid };
    const fm = eingefrorenerMonat(m, p, ym);
    const [pnr, nachname, vorname] = fm && Array.isArray(fm.nm) ? fm.nm : [nummer(p), p.nachname, p.vorname];
    const mitNummer = saetze.filter((x) => String(x.personalnummer) === String(pnr));
    /* Korrekturzeilen können den Namen einer früheren Fassung tragen: dann nur bei eindeutiger Personalnummer. */
    const z = mitNummer.find((x) => x.nachname === nachname && x.vorname === vorname)
      || (m.personen.filter((q) => nummer(q) === String(pnr)).length === 1 ? mitNummer[0] : undefined);
    if (z) kennungen.set(pid, z);
  }
  const ma = mehrarbeitNr(m, ym);
  const zusatz = mehrarbeitForm(m, ym) === "kontostand" && saetze.some((x) => String(x.lohnart) === ma)
    ? `Aufgeführt ist nur der Monat. In die Lohnart ${ma} (Kontostand) gehen auch Zeiten früherer Monate ein; deren Prüfstand steht hier nicht.` : "";
  return ungeprueftBegleitdatei(m, ym, csvName, kennungen, zusatz);
}
/** Rückfrage vor der Zuschläge-CSV: Planzeit, ungeprüfte Ist-Zeiten (auch ohne Prüffall), Prüffälle (`roh`); sonst leer. */
export function zuschlagRueckfrage(m, ym, roh, plan) {
  const u = ungepruefteIstZeiten(m, ym);
  const teile = [u && `${u.text} ${UNGEPRUEFT_RUECKFRAGE}`, roh || (u && "Jetzt ausgeben?")].filter(Boolean).join("\n\n");
  return teile && plan ? `${plan}\n\n${teile}` : teile;
}
/** Vormonate des Kontoverlaufs (bis zu `monate` vor ym, ym selbst nicht) mit ungeprüften Ist-Zeiten, älteste zuerst. */
export function ungepruefteVormonate(m, ym, personId, monate = 11) {
  const [j, mo] = String(ym).split("-").map(Number);
  const gesucht = new Set(Array.from({ length: monate }, (_, i) => new Date(Date.UTC(j, mo - 2 - i, 1)).toISOString().slice(0, 7)));
  const je = new Map();
  for (const f of ungepruefteFaelle(m, gesucht, personId)) je.set(f.datum.slice(0, 7), (je.get(f.datum.slice(0, 7)) || 0) + 1);
  return [...je].map(([k, anzahl]) => ({ ym: k, anzahl, monat: monatText(k) }));
}
/** Ungeprüfte Ist-Zeiten im Blatt zum Gegenlesen: je Person eine Zeile mit den Tagen und ihrem Stand. */
function lohnUngeprueftZeilen(m, ym) {
  const u = ungepruefteIstZeiten(m, ym);
  if (!u) return [];
  const je = new Map();
  for (const f of u.faelle) je.set(f.personId, [...(je.get(f.personId) || []), f]);
  const name = (pid) => { const p = m.personen.find((x) => String(x.id) === pid); return p ? `${p.nachname}, ${p.vorname}` : pid; };
  const tage = (liste, automatisch) => {
    const t = liste.filter((f) => f.automatisch === automatisch);
    return t.length ? `${ungeprueftStandText(t[0])}: ${t.map((f) => f.datum).join(", ")}` : "";
  };
  return [`HINWEIS: ${u.text}`,
    ...[...je].map(([pid, l]) => [name(pid), [tage(l, true), tage(l, false)].filter(Boolean).join(" · ")])
      .sort((a, b) => a[0].localeCompare(b[0], "de")).map(([n, t]) => `  ${n} — ${t}`), ""];
}

/**
 * Ist-Zeiten zur Prüfung (WP-17, W1) im Blatt zum Gegenlesen: je betroffenem
 * Tag eine Zeile „zur Prüfung, Planzeit vorläufig". Ohne offene Fälle leer.
 */
export function lohnPruefZeilen(m, ym) {
  const h = pruefHinweis(m, ym);
  /* WP-14c-Nachbesserung: bestätigte Ist-Zeiten mit Pause ≥ Anwesenheit (0 h) — gekennzeichnet, nicht still. */
  const pa = pauseAnwesenheitFaelle(m, ym);
  const nameP = (pid) => { const p = m.personen.find((x) => String(x.id) === String(pid)); return p ? `${p.nachname}, ${p.vorname}` : pid; };
  const paZeilen = pa ? [`ACHTUNG: ${pa.text}`, ...pa.faelle.map((f) => `  ${f.datum}  ${nameP(f.personId)}: ${PAUSE_ANWESENHEIT_TEXT}`), ""] : [];
  /* Abgeschlossener Monat ohne Freeze einer Person (WP-16, Nachtrag N3): Prüffall statt still 0 h. */
  /* Nach Frist gelöscht (Nachtrag vierter Review A-3): kein Prüffall je Person — freezeZeilen sagt es einmal. */
  const lu = freezeGeloescht(m, ym) ? [] : abschlussLuecken(m, ym);
  const luZeilen = lu.length ? [`ACHTUNG: ${lu.length === 1 ? "1 Person fehlt" : `${lu.length} Personen fehlen`} in dieser Ausgabe. ${abschlussLueckeText(m, ym)}`,
    ...lu.map((p) => `  ${p.nachname}, ${p.vorname}`), ""] : [];
  /* Austritt im Monat (A-5): keine Zeilen — gesagt, nicht still. */
  /* Auflage A (Datenreview PR #130): Stempel ohne Eintrittsdatum — keine Zeilen, aber ein benannter Prüffall. */
  const fz = [...freezeZeilen(m, ym), ...ohneZeilenText(m, ym), ...ohneEintrittZeilen(m, ym)];
  if (!h) return [...paZeilen, ...luZeilen, ...fz];
  const nameVon = (pid) => { const p = m.personen.find((x) => x.id === pid); return p ? `${p.nachname}, ${p.vorname}` : pid; };
  return [
    `ACHTUNG: ${h.text}`,
    ...h.faelle.map((f) => `  ${f.datum}  ${nameVon(f.personId)}: ${pruefFallText(f.art, f.ohnePlan)}`),
    "Vor der Weitergabe in Abrechnungsdaten · Stempelbefunde prüfen und bestätigen.",
    "",
    ...paZeilen,
    ...luZeilen,
    ...fz,
  ];
}
/**
 * Hinweise aus dem Freeze eines abgeschlossenen Monats (WP-16, Nachtrag dritter Review H-1, M-1, N-d) — Prüffälle
 * statt stiller Zahlen: unbrauchbarer oder nicht reproduzierbarer Abschluss, Personen nicht mehr im Personalstamm
 * (Zeilen aus dem Abschluss), Konto nicht rechenbar, offene Vormonate, anderer Rechenstand. Seit dem vierten Review
 * dazu: Vormonat nach dem Abschluss geändert (A-1), Abweichung von der bestätigten Ausgabe und Freeze nach Frist
 * gelöscht (A-3), Übertrag ohne Jahresbezug (A-4).
 */
export const freezeGeloescht = (m, ym) => { const st = freezeStatus(m, ym); return !!st && st.grund === "geloescht"; };
/** WP-16c: Während einer Korrektur ist der Monat offen — die Ausgabe trägt dann alle Werte, nicht die Differenz. */
function korrekturLaeuftZeilen(m, ym) {
  const e = m && m.monatsabschluss && m.monatsabschluss[ym];
  const k = e && e.korrektur;
  if (!k || (k.offen !== true && k.verworfen !== true)) return [];
  return [`ACHTUNG: Der Lohnexport dieses Monats (Revision ${k.vonRevision}) ist bereits bestätigt, eine Korrektur läuft. `
    + "Diese Ausgabe enthält alle Werte, nicht nur die Differenz — nicht an das Lohnbüro geben (sonst doppelt abgerechnet). "
    + "Der Korrekturexport entsteht nach dem Abschluss.", ""];
}
export function freezeZeilen(m, ym) {
  const h = datevHinweise(m, ym);
  if (!h) return korrekturLaeuftZeilen(m, ym);
  const name = (x) => `  ${x.nachname || "?"}, ${x.vorname || "?"} (${x.personalnummer})`;
  const aus = [];
  /* Bestätigte Ausgabe gegen die heutige (A-3): Zeilen-Prüfsumme vergleichen, gelöschten Freeze benennen. */
  const vg = lohnexportVergleich(m, ym, datevSaetze(m, ym));
  const bestaetigt = vg ? `bestätigt am ${zeitpunktText(vg.am)}, Zeilen-Prüfsumme ${vg.bestaetigt || "unbekannt"}${Number.isFinite(vg.n) ? `, ${vg.n} Zeilen` : ""}` : "";
  if (h.unbekannt && h.geloescht) aus.push(`HINWEIS: Nach Frist gelöscht — ${abschlussLueckeText(m, ym)} Keine Lohnartensätze mehr; `
    + `die Ausgabe von damals gilt (${bestaetigt}).`, "");
  else if (h.unbekannt) aus.push("ACHTUNG: Der Abschluss dieses Monats ist in einem unbekannten oder unvollständigen Format — "
    + "keine Lohnartensätze (Prüffall: Monat wiederöffnen und erneut abschließen).", "");
  if (vg && vg.status === "abweichend") aus.push("ACHTUNG: Diese Ausgabe weicht von der bestätigten Ausgabe ab (Anonymisierung/Softwarestand) — "
    + `Zeilen-Prüfsumme heute ${vg.heute}, ${bestaetigt}. Maßgeblich bleibt die bestätigte Datei.`, "");
  if (h.nichtReproduzierbar) aus.push(`ACHTUNG: Abschluss im älteren Format (Schema ${h.schema}) — nicht reproduzierbar: `
    + "Soll, Zuschläge oder Konto teils mit heutigen Stammdaten gerechnet. Vor dem Lohnexport wiederöffnen und erneut abschließen.", "");
  if (h.lohnartenFehlen) aus.push("ACHTUNG: Im Abschluss fehlen die Lohnarten — keine Lohnartensätze (Prüffall).", "");
  if (h.entfernt.length) aus.push(`HINWEIS: ${h.entfernt.length === 1 ? "1 Person steht" : `${h.entfernt.length} Personen stehen`} `
    + "nicht mehr im Personalstamm — ihre Zeilen kommen aus dem Abschluss:", ...h.entfernt.map(name), "");
  if (h.kontoFehlt.length) aus.push(`ACHTUNG: Konto zum Abschluss nicht rechenbar (keine Mehrarbeitszeile) für `
    + `${h.kontoFehlt.length === 1 ? "1 Person" : `${h.kontoFehlt.length} Personen`}:`, ...h.kontoFehlt.map(name), "");
  /* W9-Lohn 3 (W10 L-34): Mehrarbeit als Zuwachs ohne rechenbares Ist − Soll — keine Zeile, kein geschätzter Wert. */
  if (h.zuwachsFehlt && h.zuwachsFehlt.length) aus.push(`ACHTUNG: Mehrarbeit als Zuwachs nicht rechenbar (Ist oder Soll des Monats fehlt; keine Mehrarbeitszeile) für `
    + `${h.zuwachsFehlt.length === 1 ? "1 Person" : `${h.zuwachsFehlt.length} Personen`}:`, ...h.zuwachsFehlt.map(name), "");
  if (h.vormonateOffen.length) aus.push(`HINWEIS: Konto vorläufig — Vormonat offen (${h.vormonateOffen.map(monatText).join(", ")}). `
    + "Das Konto dieses Monats ist der Stand zum Abschluss; Änderungen in offenen Vormonaten wirken erst in späteren Monaten.", "");
  if (h.vormonatGeaendert.length) aus.push(`ACHTUNG: Vormonat nach dem Abschluss geändert (${h.vormonatGeaendert.map(monatText).join(", ")}) — `
    + "wiederöffnet und neu abgeschlossen. Das Konto (Mehrarbeit) dieses Monats ist der Stand vor der Änderung und damit veraltet; "
    + "der Lohnexport lässt sich nur mit ausdrücklicher Begründung bestätigen.", "");
  /* W10 L-37 (b): mit Mehrarbeit als Zuwachs (Ist − Soll des Monats) steht eine Änderung des Übertrags nicht im Zuwachs —
     nicht sperrender Hinweis mit Δ je Person; kz bleibt, wie es ist. */
  if (h.uebertragGeaendert.length && mehrarbeitForm(m, ym) === "zuwachs") aus.push("HINWEIS: Mehrarbeit als Zuwachs (Ist − Soll des Monats):",
    ...h.uebertragGeaendert.map((x) => `${name(x)}: Übertrag geändert: Δ ${Number(x.ue) - Number(x.vorher) > 0 ? "+" : ""}${zahl(Number(x.ue) - Number(x.vorher))} h nicht im Zuwachs`), "");
  if (h.uebertragGeaendert.length) {
    const seit = [...new Set(h.uebertragGeaendert.map((x) => x.seit))].sort();
    for (const s of seit) aus.push(`HINWEIS: Übertrag seit ${monatText(s)} geändert — der Übertrag hat keinen Jahresbezug; `
      + "das Konto rechnet mit dem Wert zum Abschluss, nichts umgerechnet. Bitte prüfen:",
    ...h.uebertragGeaendert.filter((x) => x.seit === s).map((x) => `${name(x)}: ${zahl(x.vorher)} → ${zahl(x.ue)}`), "");
  }
  if (h.ohneJahresbezug) aus.push("ACHTUNG: Abschluss ohne Jahresbezug — der Monat wurde vor der Übertragsregel (E-KONTO-3) abgeschlossen; "
    + "sein Konto beginnt beim Stundenübertrag statt beim Saldo des Vorjahres. Bitte wiederöffnen und neu abschließen.", "");
  if (h.uebertragJahreswechsel) aus.push(`HINWEIS: Übertrag ohne Jahresbezug — der Monat wurde erst nach dem Jahreswechsel abgeschlossen. `
    + `Bitte prüfen, ob der eingefrorene Übertrag noch der des Jahres ${ym.slice(0, 4)} war; nichts umgerechnet.`, "");
  if (h.rechenstand !== undefined) aus.push(`HINWEIS: Abschluss mit Rechenstand ${h.rechenstand ?? "unbekannt"} — die Software rechnet heute anders. `
    + "Die eingefrorenen Werte gelten unverändert.", "");
  /* W27-UI: Schema-3-Bereitschafts-Hinweise (nicht blockierend, CSV unverändert 8-spaltig). */
  if (h.bereitschaftKontoOhneGrundlage && h.bereitschaftKontoOhneGrundlage.length) aus.push(
    `HINWEIS: Bereitschaft im Stundenkonto ohne gültige Grundlage — nicht angerechnet (0 h) für `
    + `${h.bereitschaftKontoOhneGrundlage.length === 1 ? "1 Person" : `${h.bereitschaftKontoOhneGrundlage.length} Personen`}:`,
    ...h.bereitschaftKontoOhneGrundlage.map((x) => `${name(x)} (${x.anzahl} ${x.anzahl === 1 ? "Tag" : "Tage"})`), "");
  if (h.bereitschaftUngeklaert && h.bereitschaftUngeklaert.length) aus.push(
    `HINWEIS: Bereitschaft ungeklärt (Stufe oder Faktor fehlt — mit 0 h gewertet, bitte prüfen) für `
    + `${h.bereitschaftUngeklaert.length === 1 ? "1 Person" : `${h.bereitschaftUngeklaert.length} Personen`}:`,
    ...h.bereitschaftUngeklaert.map((x) => `${name(x)} (${x.anzahl} ${x.anzahl === 1 ? "Eintrag" : "Einträge"})`), "");
  return aus;
}

/**
 * Auflage A (Datenreview PR #130): Personen ohne Eintrittsdatum mit Stempeln im Monat — PRÜFFALL „Eintrittsdatum
 * fehlt – Stunden nicht abgerechnet" mit Anzahl der Stempel. Ohne solche Fälle leer.
 */
export function ohneEintrittZeilen(m, ym) {
  const f = ohneEintrittPrueffaelle(m, ym);
  if (!f.length) return [];
  /* Review d6c92e0, Befund 3: Im abgeschlossenen Monat ist das Ist eingefroren — ein später gesetztes Eintrittsdatum
     ändert dessen Stunden nicht von selbst (wie src/ansichten/monatsabschluss.jsx). */
  const e = m && m.monatsabschluss && m.monatsabschluss[ym];
  const rat = !monatAbgeschlossen(m, ym)
    ? "Eintrittsdatum setzen, dann rechnen die Stunden mit:"
    : e && e.lohnexport && typeof e.lohnexport === "object"
      ? "Der Monat ist abgeschlossen und der Lohnexport bestätigt — ein später gesetztes Eintrittsdatum ändert die eingefrorenen Stunden nicht; nachtragen nur über den Korrekturprozess:"
      : "Der Monat ist abgeschlossen — ein später gesetztes Eintrittsdatum ändert die eingefrorenen Stunden nicht; nachtragen nur über Wiederöffnen und erneuten Abschluss:";
  return [`ACHTUNG: ${OHNE_EINTRITT_TEXT} (Prüffall) — ${f.length === 1 ? "1 Person ohne Eintrittsdatum fehlt" : `${f.length} Personen ohne Eintrittsdatum fehlen`} `
    + `in dieser Ausgabe, ihre Stempel sind gespeichert. ${rat}`,
  ...f.map((x) => `  ${ohneEintrittFallText(x)}`), ""];
}

/**
 * Läuft der Monat noch (oder liegt er vor uns), enthalten Stunden und Zuschläge auch geplante, noch nicht geleistete
 * Dienste — die Rechnung folgt dort dem Plan. Ausgaben und Ansicht sagen das; sonst null.
 */
export function planAnteilHinweis(m, ym, stichtag = heute()) {
  if (monatAbgeschlossen(m, ym) || String(ym) < stichtag.slice(0, 7)) return null;
  return `${monatText(ym)} ist noch nicht vorbei: Stunden und Zuschläge enthalten auch geplante, noch nicht geleistete Dienste (Planzeit).`;
}

/** Hinweis zur regulären Lohnausgabe eines unvollendeten Monats (Zwischenstand ohne künftige Planzeit); sonst null. */
export function lohnZwischenstandHinweis(m, ym, stichtag = heute()) {
  if (!monatUnvollendet(m, ym, stichtag)) return null;
  const bis = lohnBisTag(stichtag);
  return `${monatText(ym)} ist noch nicht vorbei: Die Lohnausgabe ist ein vorläufiger Zwischenstand `
    + (bis < `${ym}-01` ? "und enthält nur Ist-Zeiten (bestätigt, ohne Prüfangabe oder automatisch übernommen). " : `mit Zeiten bis einschließlich ${fDatum(bis)} und den Ist-Zeiten von heute (bestätigt, ohne Prüfangabe oder automatisch übernommen). `)
    + "Sie enthält keine künftigen Planzeiten und keine Mehrarbeit (Kontostand erst nach Monatsende). "
    + "Vergangene Tage ohne erfasste Ist-Zeit zählen mit der Planzeit; ein unbestätigter Dienst von gestern über Mitternacht zählt ab morgen.";
}

/** Rückfrage vor einem Lohn-Export: Prüffälle (WP-17) und Personen ohne Freeze im abgeschlossenen Monat (WP-16, N3). */
export function lohnWarnung(m, ym, w) {
  const l = freezeGeloescht(m, ym) ? 0 : abschlussLuecken(m, ym).length;
  /* Auflage A (Datenreview PR #130): Stempel ohne Eintrittsdatum stehen mit in der Rückfrage. */
  /* WP-14c-Nachbesserung: bestätigte Ist-Zeiten mit Pause ≥ Anwesenheit (0 h) stehen mit in der Rückfrage. */
  const pa = pauseAnwesenheitFaelle(m, ym);
  const fz = [...freezeZeilen(m, ym), ...ohneEintrittZeilen(m, ym)].filter((z) => z.startsWith("ACHTUNG"))
    .concat(pa ? [`ACHTUNG: ${pa.text} Betroffen: ${pa.faelle.map((f) => f.datum).join(", ")}.`] : []).join("\n");
  if (!l && !fz) return w;
  const t = [l ? `${l === 1 ? "1 Person" : `${l} Personen`}: ${abschlussLueckeText(m, ym)} In der Ausgabe fehlt sie.` : "", fz].filter(Boolean).join("\n");
  return w ? `${t}\n\n${w}` : `${t}\n\nTrotzdem jetzt ausgeben?`;
}

/** W9-Lohn 7: Vermerk „Kontostand veraltet“ (vom Server, nur mit Schalter gesetzt). */
export const KONTO_VERALTET_TEXT = "Kontostand veraltet";
export function kontoVeraltetZeilen(m, ym) {
  const e = m && m.monatsabschluss && m.monatsabschluss[ym];
  const v = e && Array.isArray(e.kontoVeraltet) ? e.kontoVeraltet : [];
  return v.map((x) => {
    const [j, mo] = String(x.durch).split("-");
    const rev = x.revision != null && typeof x.revision !== "boolean" && String(x.revision).trim() !== "" && Number.isFinite(Number(x.revision)) ? ` (Revision ${x.revision})` : "";
    return `HINWEIS: ${KONTO_VERALTET_TEXT}: ${MON[Number(mo) - 1] || x.durch} ${j || ""} wurde nach diesem Export korrigiert${rev}. `
      + "Die Mehrarbeit (Kontostand) dieses Monats stimmt nicht mehr; eine Korrekturrevision dieses Monats rechnet sie neu.";
  });
}

/** W9-Lohn 8: Klärungsvorgang (vom Server; Status, Anlass-Codes, Ergebnis). Keine Werte ergänzt. */
export const KLAERUNG_ANLASS_TEXT = { FREEZE_NICHT_REPRODUZIERBAR: "eingefrorenes Ist nicht reproduzierbar",
  EXPORT_ABWEICHEND: "Zeilen weichen vom bestätigten Export ab", ZEILEN_FEHLEN: "Zeilen fehlen" };
/** Der Anlass-Code: die Sicht der Leitung trägt die Anlässe als Objekte ({ code, … }), die reduzierte Sicht (abschlussStatus) als Text. @param {unknown} a */
export const klaerungAnlassCode = (a) => (a && typeof a === "object" ? String(/** @type {any} */ (a).code) : String(a));
export function klaerungZeilen(m, ym) {
  const e = m && m.monatsabschluss && m.monatsabschluss[ym];
  const k = e && e.klaerung && typeof e.klaerung === "object" ? e.klaerung : null;
  if (!k) return [];
  const an = (Array.isArray(k.anlaesse) ? k.anlaesse : []).map(klaerungAnlassCode).map((c) => KLAERUNG_ANLASS_TEXT[c] || c).join(", ");
  const ergebnis = k.ergebnis === "geklaert" ? "geklärt" : k.ergebnis === "nicht-klaerbar" ? "nicht klärbar" : k.ergebnis;
  return [k.status === "offen"
    ? `HINWEIS: Klärungsvorgang offen (${an}) — keine Werte ergänzt; maßgeblich bleibt der bestätigte Export.`
    : `HINWEIS: Klärungsvorgang geschlossen (${ergebnis}) — Anlass: ${an}; keine Werte ergänzt.`];
}

export function lohnausgabeText(m, ym) {
  const z = datevSaetze(m, ym);
  const [jahr, monat] = ym.split("-");
  const jeLohnart = {};
  for (const x of z) {
    if (!jeLohnart[x.lohnart]) jeLohnart[x.lohnart] = { nr: x.lohnart, text: x.bezeichnung, stunden: 0, personen: new Set() };
    jeLohnart[x.lohnart].stunden += x.stunden;
    jeLohnart[x.lohnart].personen.add(x.personalnummer);
  }
  const summen = Object.values(jeLohnart).sort((a, b) =>
    String(a.nr).localeCompare(String(b.nr), "de", { numeric: true }));
  const breite = (s, n) => String(s).padEnd(n).slice(0, n);
  /* Begleitprotokoll (WP-16, Nachtrag dritter Review H-2): Abschluss, Revision und Prüfsummen des ausgegebenen Standes. */
  const st = lohnexportStand(m, ym);
  /* Mehrarbeit ist der Kontostand zum Monatsende, kein Monatszuwachs (Nachtrag vierter Review A-6) — im Blatt so benannt. */
  const ma = mehrarbeitNr(m, ym);
  const kontostand = summen.some((l) => String(l.nr) === ma);
  const zuw = mehrarbeitForm(m, ym) === "zuwachs";
  for (const l of summen) {
    if (String(l.nr) !== ma) continue;
    const txt = String(l.text);
    if (zuw) {
      l.text = /\bKontostand\b/.test(txt) ? txt.replace(/\bKontostand\b/, "Zuwachs") : (/\bZuwachs\b/.test(txt) ? txt : `${txt} (Zuwachs, vorläufig)`);
    } else {
      l.text = /\bZuwachs\b/.test(txt) ? txt.replace(/\bZuwachs\b/, "Kontostand") : (/\bKontostand\b/.test(txt) ? txt : `${txt} (Kontostand, vorläufig)`);
    }
  }
  return [
    `Lohnausgabe ${m.name}`,
    `Abrechnungsmonat: ${MON[Number(monat) - 1]} ${jahr}`,
    `Erstellt: ${new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}`,
    ...(st ? [`Abschluss: Revision ${st.revision} · Prüfsumme ${st.abdruck} · Zeilen-Prüfsumme ${st.zeilen}`]
      : ["Monat nicht abgeschlossen — vorläufige Ausgabe, nicht als Lohnexport bestätigbar."]),
    ZUSCHLAGSBASIS_HINWEIS,
    ...(zuschlagGrundlageHinweis(m, ym) ? [zuschlagGrundlageHinweis(m, ym)] : []),
    ...zuschlagHerkunftZeilen(m, ym),
    ...(lohnZwischenstandHinweis(m, ym) ? [`HINWEIS: ${lohnZwischenstandHinweis(m, ym)}`] : []),
    /* W9-Lohn 4: abweichende Zuschlagsbasis je Art (eingefroren oder, offen, mit Lohnschalter); sonst nichts. */
    ...zuschlagsbasisZeilen(zuschlagsbasisFuer(m, ym)).map((z) => `Zuschlagsbasis ${z}`),
    ...kontoVeraltetZeilen(m, ym),
    ...klaerungZeilen(m, ym),
    "",
    ...lohnPruefZeilen(m, ym),
    ...lohnUngeprueftZeilen(m, ym),
    "Summen je Lohnart",
    "—".repeat(62),
    `${breite("Lohnart", 10)}${breite("Bezeichnung", 36)}${"Personen".padStart(9)}${"Stunden".padStart(11)}`,
    ...summen.map((l) => `${breite(l.nr, 10)}${breite(l.text, 36)}`
      + `${String(l.personen.size).padStart(9)}${n2(l.stunden).padStart(11)}`),
    "—".repeat(62),
    `${breite("", 46)}${String(new Set(z.map((x) => x.personalnummer)).size).padStart(9)}`
      + `${n2(z.reduce((a, x) => a + x.stunden, 0)).padStart(11)}`,
    "",
    `${zahl(z.length)} Lohnartensätze für ${zahl(new Set(z.map((x) => x.personalnummer)).size)} Personen.`,
    "",
    ...(kontostand ? [`Lohnart ${ma}: ${mehrarbeitText(m, ym)}`, ""] : []),
    "Ausgewiesen werden Stunden je Lohnart, keine Entgelte. Stundensätze,",
    "Tarifgruppen und Steuerfreibeträge gehören in die Lohnabrechnung.",
  ].join("\n");
}
/* ==========================================================================
   BELASTBARKEIT UND ENTSCHEIDUNGSUNTERSTÜTZUNG
   Ein Plan, der heute aufgeht, sagt nichts darüber, ob er morgen noch trägt.
   Diese Rechnungen beantworten die Frage, die ein Planer wirklich hat:
   Wie viel Ausfall verträgt welche Woche — und wo bricht es zuerst?
   ========================================================================== */

/**
 * Wie viele Ausfälle verträgt ein einzelner Dienst an einem Tag, bevor die
 * Mindestbesetzung unterschritten wird? Zählt echte Reserve, nicht Hoffnung:
 * Springer werden mitgerechnet, wenn sie an dem Tag frei und einsetzbar sind.
 */
/* `opt.vorgabenBudget`: das Rechenbudget des äußeren Einstiegs (WP-I5, Review #566): belastbarkeit legt EINS für alle Tage und Dienste an. */
export function tagesReserve(m, datum, dienstId, opt) {
  const vorgabenBudget = (opt && opt.vorgabenBudget) || neuesVorgabenBudget();
  const b = besetzung(m, datum)[dienstId];
  if (!b) return null;
  const da = b.da;
  const puffer = b.anzahl - b.soll;                       // schon eingeteilte Reserve
  // Wer könnte einspringen, ohne gegen harte Regeln zu verstoßen?
  const ersatz = ersatzZaehlen(m, datum, dienstId, { vorgabenBudget, idx: opt && opt.ersatzIdx });
  const traegt = Math.max(0, puffer) + ersatz;
  /* vorgabenUnvollstaendig: Das Vorgaben-Budget war aufgebraucht — weitere Personen zählen mit Hinweis als möglich, die Reserve kann zu hoch sein. */
  return { datum, dienstId, da, ist: b.anzahl, soll: b.soll, puffer, ersatz, traegt, vorgabenUnvollstaendig: vorgabenBudget.ausgeschoepft,
    stufe: traegt >= 3 ? "robust" : traegt >= 1 ? "knapp" : "ohne Reserve" };
}

/**
 * Belastbarkeit über einen Zeitraum: welche Woche und welcher Dienst bricht
 * zuerst. Bewusst als Wochenbild — der Planer denkt in Wochen, nicht in Tagen.
 */
export function belastbarkeit(m, wochen = 8, opt) {
  const rechne = () => {
    /* EIN Vorgaben-Budget und EIN Schnappschuss-Index je Aufruf (nicht je Tag und Dienst); wer eines übergibt (Test), bekommt kein neues. */
    const vorgabenBudget = (opt && opt.vorgabenBudget) || neuesVorgabenBudget();
    const ersatzIdx = erstelleErsatzIndex(m);
    const start = montag(heute());
    const dienste = m.dienstarten.filter((d) => !d.posten && d.form !== "ruf");
    const out = [];
    for (let w = 0; w < wochen; w++) {
      const von = addDays(start, w * 7);
      const zeilen = [];
      for (const da of dienste) {
        let min = 99, minTag = null, summe = 0, tage = 0, unvollstaendig = false;
        for (let i = 0; i < 7; i++) {
          const d = addDays(von, i);
          const r = tagesReserve(m, d, da.id, { vorgabenBudget, ersatzIdx });
          if (!r || r.soll === 0) continue;
          tage++; summe += r.traegt; unvollstaendig = unvollstaendig || r.vorgabenUnvollstaendig === true;
          if (r.traegt < min) { min = r.traegt; minTag = d; }
        }
        if (!tage) continue;
        zeilen.push({ da, min: min === 99 ? 0 : min, minTag,
          schnitt: Math.round((summe / tage) * 10) / 10, vorgabenUnvollstaendig: unvollstaendig,
          stufe: min >= 3 ? "robust" : min >= 1 ? "knapp" : "ohne Reserve" });
      }
      const schwaechste = zeilen.slice().sort((a, b) => a.min - b.min)[0] || null;
      out.push({ kw: isoKw(von), von, bis: addDays(von, 6), zeilen, schwaechste, vorgabenUnvollstaendig: zeilen.some((z) => z.vorgabenUnvollstaendig),
        stufe: schwaechste ? schwaechste.stufe : "robust" });
    }
    return out;
  };
  if (opt) return rechne();
  return memo(m, `bel|${wochen}|${heute()}`, rechne);
}

/* Die Schwellen, ab denen eine Woche robust, knapp oder ohne Reserve heißt.
   Sie standen bisher nur als Zahlenvergleich im Code — auf dem Bildschirm
   erschien das Urteil, nie sein Maßstab. Wer „knapp" liest, soll erfahren
   können, ab wann etwas so heißt. */
export const RESERVE_STUFEN = [
  { id: "robust", ab: 3, text: "drei oder mehr gleichzeitige Ausfälle verkraftbar" },
  { id: "knapp", ab: 1, text: "ein bis zwei gleichzeitige Ausfälle verkraftbar" },
  { id: "ohne Reserve", ab: 0, text: "kein einziger Ausfall mehr verkraftbar" },
];

/**
 * Der Befund als Satz.
 *
 * Die Auswertung zeigte Balken, Zahlen und drei Farben — aber nie das
 * Ergebnis in Worten. Wer die Seite öffnet, will zuerst wissen, ob etwas
 * zu tun ist, und erst dann, woran man das sieht.
 */
export function belastbarkeitSatz(bl, grenze) {
  const kritisch = bl.filter((w) => w.stufe === "ohne Reserve");
  const knapp = bl.filter((w) => w.stufe === "knapp");
  const anteil = grenze ? `${Math.round(grenze.anteil * 100)} %` : "über 30 %";
  if (kritisch.length) {
    const w = kritisch[0];
    const d = w.schwaechste;
    return { ton: "danger",
      satz: `Ab der Woche vom ${fKurz(w.von)} verkraftet ${d ? d.da.name : "ein Dienst"} keinen `
        + `einzigen Ausfall mehr — die nächste Krankmeldung führt dort zur Unterbesetzung.`,
      dazu: `Betroffen sind ${anzahlWort(kritisch.length, "Woche")}. Der Plan reißt rechnerisch, `
        + `sobald ${anteil} der Belegschaft gleichzeitig ausfällt.` };
  }
  if (knapp.length) {
    const w = knapp[0];
    const d = w.schwaechste;
    const n = d ? d.min : 1;
    return { ton: "warn",
      satz: `Keine Woche steht ganz ohne Reserve da, aber ab dem ${fKurz(w.von)} wird es eng: `
        + `${d ? d.da.name : "ein Dienst"} verkraftet dort nur noch `
        + `${n === 1 ? "einen einzigen Ausfall" : `${zahl(n)} gleichzeitige Ausfälle`}.`,
      dazu: `${anzahlWort(knapp.length, "Woche")} mit dünner Decke. Der Plan reißt rechnerisch, `
        + `sobald ${anteil} der Belegschaft gleichzeitig ausfällt.` };
  }
  return { ton: "ok",
    satz: `Alle geprüften Wochen verkraften mindestens drei gleichzeitige Ausfälle.`,
    dazu: `Der Plan reißt rechnerisch erst, wenn ${anteil} der Belegschaft gleichzeitig ausfällt.` };
}

/**
 * Ausfallszenario: Was passiert, wenn ein bestimmter Anteil der Belegschaft
 * ausfällt? Krankheitswellen sind in Pflege und Klinik der Regelfall, nicht
 * die Ausnahme — und der Grund, warum Pläne im Winter reißen.
 *
 * Der Ausfall wird gleichmäßig über die Einheiten verteilt, nicht zufällig:
 * ein zufälliges Ergebnis wäre bei jedem Aufruf anders und damit wertlos.
 */
export function ausfallSzenario(m, anteil, tage = 14) {
  return memo(m, `sz|${anteil}|${tage}|${heute()}`, () => {
    const kandidaten = m.personen
      .filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    const zahl = Math.round(kandidaten.length * anteil);
    // Gleichmäßig über die Liste greifen statt am Stück — sonst trifft es eine Einheit ganz
    const schritt = zahl > 0 ? kandidaten.length / zahl : 0;
    const betroffen = [];
    for (let i = 0; i < zahl; i++) betroffen.push(kandidaten[Math.floor(i * schritt)]);

    const bis = addDays(heute(), tage - 1);
    const mAus = { ...m, abwesenheiten: [...m.abwesenheiten, ...betroffen.map((p) => ({
      id: `sz_${p.id}`, personId: p.id, art: "krank", von: heute(), bis, notiz: "Szenario" }))] };

    const vorher = pruefen(m, heute(), bis);
    const nachher = pruefen(mAus, heute(), bis);
    const zaehl = (liste, art) => liste.filter((x) => x.art === art).length;
    // Wie viele Dienste bleiben ganz ohne Besetzung?
    let leer = 0, unter = 0;
    for (let i = 0; i < tage; i++) {
      const d = addDays(heute(), i);
      for (const [k, e] of Object.entries(besetzung(mAus, d))) {
        if (e.soll === 0) continue;
        if (e.anzahl === 0) leer++;
        else if (e.diff < 0) unter++;
      }
    }
    return { anteil, zahl, betroffen: betroffen.length, tage,
      vorher: vorher.length, nachher: nachher.length, neu: nachher.length - vorher.length,
      besetzung: zaehl(nachher, "besetzung") - zaehl(vorher, "besetzung"),
      ruhezeit: zaehl(nachher, "ruhezeit") - zaehl(vorher, "ruhezeit"),
      leer, unter,
      haltbar: leer === 0 && nachher.filter((x) => x.schwere === "danger").length
        <= vorher.filter((x) => x.schwere === "danger").length + 2 };
  });
}

/**
 * Rangbegründung für Ersatzvorschläge. Der Planer soll nicht raten, warum
 * jemand oben steht — er soll es lesen können. Keine Blackbox.
 */
export function rangGruende(m, x, datum, dienstId) {
  const g = [];
  const p = x.person;
  const ym = datum.slice(0, 7);
  const kto = kontoPrognose(m, p, ym);
  const au = auslastung(m, p, ym);
  const alle = m.personen.filter((q) => imDienst(q, datum) && q.imSchichtdienst !== false);
  /* Ohne Ist-Daten (Rollenschutz) keine Aussage über Konto und Auslastung. */
  const mitKonto = alle.map((q) => kontoPrognose(m, q, ym)).filter((k) => k !== null);
  const schnittKto = mitKonto.reduce((a, k) => a + k, 0) / (mitKonto.length || 1);

  if (p.springer) g.push({ art: "plus", text: "Springerpool — für genau solche Fälle vorgesehen" });
  if (kto === null) g.push({ art: "hinweis", text: `Stundenkonto und Auslastung: ${ISTDATEN_TEXT}` });
  else if (kto < schnittKto - 4) g.push({ art: "plus",
    text: `Stundenkonto ${sgn(kto)} h liegt unter dem Mittel (${sgn(Math.round(schnittKto))} h)` });
  else if (kto > schnittKto + 8) g.push({ art: "minus",
    text: `Stundenkonto ${sgn(kto)} h liegt bereits deutlich über dem Mittel` });
  if (au.pct === null) { /* siehe oben */ }
  else if (au.pct < 85) g.push({ art: "plus", text: `Auslastung ${au.pct} % — Luft nach oben` });
  else if (au.pct > 105) g.push({ art: "minus", text: `Auslastung ${au.pct} % — bereits über Soll` });

  const t = personTag(m, p, datum);
  if (!t.dienstId) g.push({ art: "plus", text: "hat an diesem Tag ohnehin frei" });
  const vor = personTag(m, p, addDays(datum, -1));
  if (vor.dienstId) g.push({ art: "hinweis", text: "arbeitet auch am Vortag" });
  const w = wunschAm(m, p.id, datum);
  if (w && w.art === "moechte") g.push({ art: "plus", text: "hat diesen Tag als Wunschdienst hinterlegt" });
  if (w && w.art === "lieber_nicht") g.push({ art: "minus", text: "wollte an diesem Tag lieber nicht arbeiten" });

  const da = m.dienstarten.find((d) => d.id === dienstId);
  const noetig = Object.keys(da && da.mindestQual || {});
  const hat = noetig.filter((q) => qualGueltig(m, p, q, datum));
  if (noetig.length && hat.length === noetig.length)
    g.push({ art: "plus", text: `bringt alle geforderten Qualifikationen mit` });

  const zuletzt = (() => {
    for (let i = 1; i <= 60; i++) {
      const d = addDays(datum, -i);
      if ((m.einspruenge || []).some((e) => e.personId === p.id && e.datum === d)) return i;
    }
    return null;
  })();
  if (zuletzt !== null && zuletzt < 21)
    g.push({ art: "minus", text: `ist vor ${zuletzt} Tagen schon einmal eingesprungen` });
  else if (zuletzt === null)
    g.push({ art: "plus", text: "ist in den letzten zwei Monaten nicht eingesprungen" });

  return g;
}



/* ==========================================================================
   AUSSTIEGSSICHERHEIT
   Wer seine Dienstplanung auf ein System stellt, muss jederzeit vollständig
   wieder herauskommen. Das ist kein Zugeständnis, sondern Voraussetzung für
   Vertrauen — und beantwortet die Frage nach der Abhängigkeit vom Anbieter.
   ========================================================================== */
export function vollExport(m0) {
  /* W5 (Exportwege): Optionale Listen können im Bestand fehlen (Altbestand, Sicht einer Rolle) — die Datenmitnahme
     bricht daran nicht ab, sie gibt eine leere Tabelle aus. Nur eine Kopie wird ergänzt, der Bestand bleibt unberührt. */
  const roh = m0 && typeof m0 === "object" && !Array.isArray(m0) ? m0 : {};
  const istObj = (e) => !!e && typeof e === "object" && !Array.isArray(e);
  const uebersprungen = [];
  const objekte = (feld, x) => {
    if (!Array.isArray(x)) return [];
    const gueltig = x.filter(istObj);
    const diff = x.length - gueltig.length;
    if (diff > 0) uebersprungen.push(`${feld}: ${diff}`);
    return gueltig;
  };
  const liste = (x) => (Array.isArray(x) ? x : []);
  const m = { ...roh, personen: objekte("personen", roh.personen).map((p) => ({ ...p, qualifikationen: liste(p.qualifikationen) })),
    einheiten: objekte("einheiten", roh.einheiten), dienstarten: objekte("dienstarten", roh.dienstarten), qualifikationen: objekte("qualifikationen", roh.qualifikationen),
    abwesenheiten: objekte("abwesenheiten", roh.abwesenheiten), anfragen: objekte("anfragen", roh.anfragen) };
  const ym = heute().slice(0, 7);
  const jahr = Number(ym.slice(0, 4));
  const ersteZuordnung = (arr) => {
    const map = new Map();
    for (const x of arr) if (!map.has(x.id)) map.set(x.id, x);
    return map;
  };
  const personById = ersteZuordnung(m.personen);
  const einheitById = ersteZuordnung(m.einheiten);
  const dienstById = ersteZuordnung(m.dienstarten);
  const qualById = ersteZuordnung(m.qualifikationen);
  const tabellen = {};

  tabellen.personen = m.personen.map((p) => ({
    id: p.id, personalnummer: p.personalnummer || "", nachname: p.nachname, vorname: p.vorname,
    funktion: p.funktion, email: p.email || "", eintritt: p.eintritt, austritt: p.austritt || "",
    wochenstunden: typeof p.wochenstunden === "number" && Number.isFinite(p.wochenstunden) ? String(p.wochenstunden).replace(".", ",") : p.wochenstunden,
    urlaubsanspruch: typeof p.urlaubsanspruch === "number" && Number.isFinite(p.urlaubsanspruch) ? String(p.urlaubsanspruch).replace(".", ",") : p.urlaubsanspruch,
    einheit: (einheitById.get(einheitAm(p, heute())) || {}).name || "",
    rolle: p.rolle, springer: p.springer ? "ja" : "nein",
    qualifikationen: p.qualifikationen.map((q) => (qualById.get(q) || {}).name).filter(Boolean).join(", "),
  }));

  // Der gerechnete Plan wird ausgeschrieben — sonst wäre er ohne CENTRIC wertlos
  tabellen.dienstplan = [];
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  /* Alle Personen: Wer keiner Schichtfolge folgt (imSchichtdienst false), steht mit seinen ausdrücklichen Einteilungen im Plan. */
  for (const p of m.personen) {
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      const t = personTag(m, p, d);
      if (!t.dienstId && !t.abwesenheit) continue;
      const da = t.dienstId && dienstById.get(t.dienstId);
      tabellen.dienstplan.push({ personId: p.id, nachname: p.nachname, vorname: p.vorname, datum: d,
        dienst: da ? da.name : "", kurz: da ? da.kurz : "",
        start: da ? da.start : "", ende: da ? da.ende : "",
        zweiterStart: (zweiterZeiten(da) && da.zweiterAbschnitt.start) || "", zweiterEnde: (zweiterZeiten(da) && da.zweiterAbschnitt.ende) || "",
        stunden: da ? n2(dauer(da)) : "",
        abwesenheit: t.abwesenheit ? abwArt(t.abwesenheit.art).label : "",
        quelle: t.quelle });
    }
  }

  tabellen.abwesenheiten = m.abwesenheiten.map((a) => {
    const p = personById.get(a.personId);
    return { personId: a.personId, nachname: p ? p.nachname : "", vorname: p ? p.vorname : "",
      art: abwArt(a.art).label, von: a.von, bis: a.bis,
      tage: between(a.von, a.bis) + 1, notiz: a.notiz || "" };
  });

  /* Geteilter Dienst: eigene Spalten für den zweiten Abschnitt der Ist-Zeit — nur wenn es einen gibt, sonst wie bisher. */
  const erfassungAlle = istObj(m.erfassung) ? Object.entries(m.erfassung) : [];
  const erfassung = erfassungAlle.filter(([, v]) => istObj(v));
  if (erfassungAlle.length > erfassung.length) uebersprungen.push(`erfassung: ${erfassungAlle.length - erfassung.length}`);
  const geteilt = erfassung.some(([, v]) => zweiterZeiten(v));
  tabellen.erfassung = erfassung.map(([k, v]) => {
    const [pid, datum] = k.split("|");
    const p = personById.get(pid);
    return { personId: pid, nachname: p ? p.nachname : "", datum,
      start: v.start || "", ende: v.ende || "",
      ...(geteilt ? { zweiterStart: v.zweiterAbschnitt?.start || "", zweiterEnde: v.zweiterAbschnitt?.ende || "" } : {}),
      stunden: v.stunden != null ? n2(v.stunden) : "",
      notiz: v.notiz || "", status: zurPruefung(v) ? pruefFallText(istUngeplant(v) ? "ungeplant" : "lang", ohnePlanTag(m, pid, datum)) : v.bestaetigt ? (istUngeplant(v) ? UNGEPLANT_TEXT + ", " : "") + bestaetigtText(v) + (v.korrigiert === true ? ", korrigiert" : "")
        : v.selbstauskunft?.status === "abgelehnt" ? "abgelehnt, nicht übernommen" : v.selbstauskunft?.status === "zurueckgezogen" ? "zurückgezogen, nicht übernommen" : "offen" };
  });

  tabellen.anfragen = m.anfragen.map((a) => {
    const p = personById.get(a.personId);
    return { id: a.id, personId: a.personId, nachname: p ? p.nachname : "",
      typ: a.typ, art: a.art ? abwArt(a.art).label : "", von: a.von, bis: a.bis,
      status: a.status, erstellt: a.erstellt, entschieden: a.entschieden || "",
      durch: a.durch || "", antwort: a.antwort || "" };
  });

  /* Spalten für den zweiten Abschnitt nur, wenn ein Dienst im Plan einen hat — sonst wie bisher. */
  if (!tabellen.dienstplan.some((z) => z.zweiterStart)) for (const z of tabellen.dienstplan) { delete z.zweiterStart; delete z.zweiterEnde; }

  tabellen.qualifikationen = m.personen.flatMap((p) =>
    (p.qualifikationen || []).map((q) => {
      const s = nachweisStand(m, p, q);
      return { personId: p.id, nachname: p.nachname, vorname: p.vorname,
        qualifikation: s.qual ? s.qual.name : q,
        gueltigBis: s.unbefristet ? "unbefristet" : (s.ablauf || ""),
        stand: s.stand };
    }));

  tabellen.protokoll = objekte("protokoll", m.protokoll).map((x) => ({
    zeit: x.zeit, wer: x.wer || "", was: x.text || x.was || "" }));
  if (uebersprungen.length) {
    tabellen.protokoll.push({
      zeit: "",
      wer: "Export-Hinweis",
      was: `Übersprungene Nicht-Objekt-Einträge: ${uebersprungen.join(", ")}`,
    });
  }

  return tabellen;
}

/** Wandelt eine Tabelle in CSV mit deutschem Trennzeichen. */
export function tabelleCSV(zeilen) {
  if (!zeilen.length) return "";
  const spalten = Object.keys(zeilen[0]);
  /* Text gegen Formel-Injection (csvText, SI-02), Zahlen unverändert. */
  const feld = (v) => (typeof v === "number" ? csvFeld(v) : csvText(v));
  return ("\uFEFF" + [spalten.map(csvText).join(";"),
    ...zeilen.map((z) => spalten.map((s) => feld(z[s])).join(";"))].join("\r\n")).normalize("NFC");
}
/* --------------------------------------------------------------------------
   STANDORTWAHL

   Ein Betrieb mit mehreren Standorten sah bis hierher überall aus wie
   einer: Die Personalliste führte alle Häuser untereinander, der
   Monatsplan reihte alle Einheiten aneinander, und wer für Hannover
   plante, musste Frankfurt mitlesen.

   Die Zugehörigkeit lag längst vor — eine Einheit steht an einem
   Standort, eine Person gehört zu einer Einheit. Gefehlt hat nur der
   Schalter, der daraus eine Auswahl macht.

   Sichtbar wird er erst ab dem zweiten Standort. Ein Betrieb mit einem
   Haus soll nicht eine Auswahl bedienen müssen, die nur eine Möglichkeit
   kennt.
   -------------------------------------------------------------------------- */
export const ALLE_STANDORTE = "alle";

/** Hat dieser Betrieb überhaupt mehr als einen Standort? */
export const mehrereStandorte = (m) => (((m && m.standorte) || []).length > 1);

/**
 * Die Einheiten eines Standorts.
 *
 * Einheiten ohne `standortId` gehören zum ersten Standort — so war es
 * schon in der Preisberechnung und in `jeStandort()` festgelegt, und zwei
 * verschiedene Antworten auf dieselbe Frage wären schlimmer als eine
 * unvollkommene.
 */
export function einheitenAmStandort(m, standortId) {
  const alle = (m && m.einheiten) || [];
  if (!standortId || standortId === ALLE_STANDORTE) return alle;
  const erster = (((m && m.standorte) || [])[0] || {}).id;
  return alle.filter((e) => (e.standortId || erster) === standortId);
}

/** Gehört diese Person am Stichtag zum gewählten Standort? */
export function personAmStandort(m, p, standortId, datum) {
  if (!standortId || standortId === ALLE_STANDORTE) return true;
  const ids = new Set(einheitenAmStandort(m, standortId).map((e) => e.id));
  return ids.has(einheitAm(p, datum));
}
