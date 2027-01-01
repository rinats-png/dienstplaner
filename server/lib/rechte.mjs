/* ==========================================================================
   RECHTE — serverseitig

   Bis hierher gab es eine sorgfältige Rechteprüfung in der Oberfläche und
   keine auf dem Server. Das ist der gefährlichste Zustand, den ein
   Mehrbenutzersystem haben kann: Es sieht aus, als sei es geschützt.

   Was im Browser läuft, gehört dem Browser. Wer die Anwendung umgeht und
   unmittelbar gegen /api/bestand arbeitet, hat mit einer Zeile den ganzen
   Betrieb — lesend wie schreibend. Diese Datei ist die zweite, echte Prüfung.

   Sie spiegelt MATRIX_STD aus src/App.jsx. Weichen beide voneinander ab,
   gilt diese Datei: Die Oberfläche darf weniger zeigen als der Server
   erlaubt, niemals mehr.
   ========================================================================== */

import { beschaeftigungAusGespeichert } from "./beschaeftigung.mjs";
import { HERKUNFT_TAUSCH } from "./aenderungsherkunft.mjs";
import { archivVerlaufOhne } from "./dienstart-archiv.mjs";
import { GEO_MODUS_TEXT } from "./geo.mjs";
import { erfassungZusammen, heuteBerlin } from "./zeiterfassung.mjs";
import { abschlussAusGespeichert } from "./monatsabschluss.mjs";
import { istKalendertag, monateMitAbschlussGeschichte, kontobeginnVerwerfen } from "./stundenkonto-beginn.mjs";
import { UEBERTRAG_FELD, ERSTES_UEBERTRAG_JAHR, regelFehler, regelText, startsaldoVerbraucht, fruehereKontoMonate, kontoImJahr,
  STARTSALDO_FELD, STARTSALDO_MAX, startsaldoEintrag, startsaldoSperre, startsaldoWirkung, STARTSALDO_WIRKT_NICHT_TEXT } from "./stundenkonto-uebertrag.mjs";
import { BUCHUNGEN_FELD, buchungen, buchungFehler, ersterBuchungstag } from "./stundenkonto-buchungen.mjs";
import { auszahlungGedeckt } from "./engine/plan.mjs";
import { RANG, pruefeRollenwechsel } from "./rollenvergabe.mjs";
import { ABGELEITETE_PERSONENFELDER } from "./planungsregeln.mjs";
import { arbeitszeitverteilungWertFehler, AZV_UNGUELTIG_CODE } from "./arbeitszeitverteilung.mjs";
import { fahrzeitenWertFehler, FAHRZEIT_UNGUELTIG_CODE } from "./fahrzeiten-wert.mjs";
import { vorlaeufigAufgaben } from "./plan-vorlaeufig.mjs";
import { urlaubshinweiseSchuetzen, resturlaubEinstellungZusammen } from "./resturlaub-hinweise.mjs";
import { urlaubskontenAusGespeichert } from "./urlaubskonto.mjs";
import { urlaubskontenBereinigen } from "./urlaubsfristen.mjs";
import { ANONYM_ENTFERNEN } from "./aufbewahrung.mjs";
import { betriebstag as betriebstagHeute, kalendertagEcht } from "./betriebszeit.mjs";
import { mitteilungenVorfiltern, mitteilungenErzeugen, NOTRUF_ARTEN as NOTRUF_NAMEN, TITEL_MAX,
  TEXT_MAX as MITTEILUNG_TEXT_MAX } from "./mitteilungen.mjs";
import { ABWEICHUNG_GRUENDE, bestaetigungMitteilungen, BEFUND_KATALOG, sperrtBefund,
  HOECHSTZAHL_BETRIEB, BEGRUENDUNG_MIN, darfHoechstzahlUeberschreiten, hoechstzahlMarkeFehler,
  BESTAETIGUNGEN_JE_SPEICHERN, BESTAETIGUNGEN_GESAMT, BESTAETIGUNGEN_JE_TAG, schutzKonfliktMitteilungen, schutzEntferntMitteilungen } from "./bestaetigungen.mjs";
import { nichtUebernommenNormal } from "./selbstplanung.mjs";
import { selbstEintragSperre } from "./selbstplanung-sperre.mjs";
import { istPartner, partnerFeldFuerEigenen, partnerAntwortAnwenden, tauschZustimmungFehler, TAUSCH_ZUSTIMMUNG_CODE } from "./tausch-gegenseite.mjs";
import { angebotsmarken, angeboteVerfallen } from "./einsatzangebot.mjs";
import { freigegebeneMonate, planFreigabePflicht } from "./planfreigabe.mjs";
import { ruhezeitAusnahmeZusammen, ABS2_FELD } from "./ruhezeit-ausnahme.mjs";
import { freigabeRuhezeitVermerken } from "./ruhezeit-freigabe.mjs";
import { fachpruefungUebermittlung, sperrendeBefunde, letzteLaufzeit, DIENSTART_VERWENDET_CODE } from "./schutzdurchsetzung.mjs";
import { EINWILLIGUNG_ARTEN } from "./schutzpruefung.mjs";
import { branchenmoduleZusammen, moduleinstellungenVerwerfen } from "./branchenmodule.mjs";
import { kiSteuerungZusammen, kiSteuerungVerwerfen, kiPauseDurchBetriebsrat, betriebsratKontenSperre } from "./ki-steuerung.mjs";
import { kiBetriebsratPauseAn, zweiteFreigabeAn, lohnStandardJetzt, ausnahmeGesetzlichAn, lohnfreigabePersonAn, lohnartenEditorAn,
  modulBerichtigungAn, tarifwechselAn, planNachtragAn, vertretungArtAn } from "./schalter.mjs";
/* W81 F9: Berichtigung nach Art. 16 als Nachtrag (dunkel, modul-berichtigung.mjs). */
import { bestandMitBerichtigungen, berichtigungenSicht, berichtigungAusGespeichert, berichtigungenBereinigen, BERICHTIGUNG_FELD,
  berichtigungenUeberholtDurch, berichtigungenUeberholtSetzen }
  from "./modul-berichtigung.mjs";
import { zuschlagsregelnAusGespeichert } from "./zuschlagsregeln.mjs";
import { einzelrechtGueltig, lohnfreigabeAusGespeichert, lohnfreigabeVerwerfen } from "./lohnfreigabe-person.mjs";
import { paketfelderGeprueft, preisgestaltungFuerKunde, pilotModusFehler } from "./paketstand.mjs";
import { istZustellpruefungAmGueltig } from "./ausfallkette.mjs";
import { preisgestaltungVertragFehler, pilotNummernDoppelt, PREISGESTALTUNG_UNGUELTIG_CODE } from "./intelligence-buchung.mjs";
import { preisfelderNeu, preisfelderAusGespeichert, buchungPreisversionPruefen, tarifPutPruefen, TARIFWECHSEL_CODE, TARIF_RANG_VOLL, TARIF_VERLAUF_FELD }
  from "./preise.mjs";
import { mandantStatusFehler } from "./gestalt.mjs";
import { modulSchreibwegeAnwenden, bereichsprotokollPseudonymisieren, anonymeKennungen } from "./modulschreibwege.mjs";
import { vorgabenZusammen, vorgabenTarifHeute } from "./vorgaben.mjs";
import { vorgabeWirksamFuerGrenze } from "./vorgabenwirkung.mjs";
import { anheftenZusammen } from "./anheften.mjs";
import { anheftungenLesen } from "./engine/anheften.mjs";
import { schichtzuordnungZusammen, schichtmodellAbsageCode } from "./schichtzuordnung.mjs";
import { textimportOrgVerweigert } from "./import/org.mjs";
import { anlagenZusammen, anlagenWaisenschutz } from "./modul-anlagen.mjs";
import { maschinenqualZusammen } from "./modul-maschinenqual.mjs";
import { rotationEinheitenSchutz } from "./modul-rotation.mjs";
import { betriebMitEinsatz } from "./einsatz-ueberlagerung.mjs";
import { geteilterdienstZusammen } from "./modul-geteilterdienst.mjs";
import { postenZusammen, postenWechselZusammen, postenAusnahmePruefungen, objektEinheitenSchutz } from "./modul-posten.mjs";
import { dienstAm } from "./fachpruefung.mjs";
import { GEO_SCHALTER, OFFLINE_SCHALTER, serverfelderBeiAnlage } from "./anlage-felder.mjs";
import { s34aZusammen } from "./s34a-rechte.mjs";
import { s34aSchichtfolge } from "./s34a-bestand.mjs";
import { REGEL_SPERRE_CODE } from "./regelwerk.mjs";
import { bedarfGeaendert } from "./einheitsbedarf.mjs";
import { einsatzbereicheSchicht, einsatzbereicheVerborgenGeschickt } from "./einsatzbereiche.mjs";
import { bereichsplanZusammen, bereichsPlanSchicht, bereichsprotokollEintrag, bereichsprotokollAnhaengen, bereichsprotokollVoll } from "./modul-bereichsplan.mjs";
import { createHash } from "node:crypto";
import { fallAusAbwesenheit, svZustaendig, krankSchrittErlaubt, krankmeldungMitteilungen } from "./krankmeldung.mjs";
import { klaerungFuerRolle, KLAERUNG_ROLLEN } from "./klaerung.mjs";
import { ausschreibungDerEinheit, eintragDerEinheit, bestandSichtBetreiber, bestandSicht, SICHT_ROLLEN, schichtKontext, schichtPersonSicht, betriebSichtSchicht, betriebsmittelGekuerzt, rotationSchichtGekuerzt, OBEN_FELDER,
  betriebSichtVoll, sichtPersonenQuelle, ichTag, VOLL_BETRIEB, PERSONENFELDER, VOLL_PERSON, zugehoerigkeitsAbschnitte, entwurfLesesicht,
  NUR_LEITUNG_FELDER, siehtLeitungsfelder } from "./sicht.mjs";
import { urlaubsfelderWertFehler, URLAUB_UNGUELTIG_CODE, JAHRESANSPRUCH_FELD } from "./urlaubsanspruch.mjs";
import { ENTWURFSMODELL_AN } from "./entwurfsmodell.mjs";
import { ANHANG_GRENZEN } from "./teilweg.mjs";
import { istTiefGefroren } from "./nachgeben.mjs";

const PERSONEN_FAKTEN = new WeakMap();
/** Gecachte Einmal-Analyse tief eingefrorener `personen`-Listen für O(1)-Schnellpfade. */
function personenFakten(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return null;
  const cached = PERSONEN_FAKTEN.get(liste);
  if (cached) return cached;
  let eindeutig = true;
  let hatStartsaldo = false;
  let hatKontobuchungen = false;
  let hatEinwilligungen = false;
  let hatEinrichtungsvollmachtUngueltig = false;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!p || typeof p !== "object" || Array.isArray(p)) {
      eindeutig = false;
      continue;
    }
    const id = String(p.id);
    if (ids.has(id)) eindeutig = false;
    else ids.add(id);
    if (!hatStartsaldo && Object.prototype.hasOwnProperty.call(p, STARTSALDO_FELD)) hatStartsaldo = true;
    if (!hatKontobuchungen && Object.prototype.hasOwnProperty.call(p, BUCHUNGEN_FELD)) hatKontobuchungen = true;
    if (!hatEinwilligungen && Object.prototype.hasOwnProperty.call(p, "mutterschutzEinwilligungen")) hatEinwilligungen = true;
    if (!hatEinrichtungsvollmachtUngueltig && Object.prototype.hasOwnProperty.call(p, "einrichtungsvollmacht")
      && p.einrichtungsvollmacht !== true && p.einrichtungsvollmacht !== false) {
      hatEinrichtungsvollmachtUngueltig = true;
    }
  }
  const fakten = Object.freeze({
    eindeutig,
    hatStartsaldo,
    hatKontobuchungen,
    hatEinwilligungen,
    hatEinrichtungsvollmachtUngueltig,
  });
  PERSONEN_FAKTEN.set(liste, fakten);
  return fakten;
}

import { KUNDE_OHNE, MATRIX, darf } from "./rechtetabelle.mjs";
export { KUNDE_OHNE, MATRIX, darf };

/**
 * H-1 (W10, 2026-12-03): `anonym` an Personen. Eine gespeichert anonymisierte Person bleibt anonymisiert (true → false/fehlend:
 * abgewiesen, jede Rolle). Neu setzen darf es nur, wer das Datenschutzrecht hat (org.edit): die Leitung und die Altrolle
 * Kundenrolle — über PUT /api/bestand (Löschlauf und Einzelanonymisierung der Oberfläche). Der eigene Weg POST /api/loeschlauf
 * bleibt der Leitung vorbehalten (Review PR #346 M2); die Asymmetrie ist offene Betreiberfrage (ENTSCHEIDUNGEN-OFFEN §3,
 * Koordinatorentscheidung 2026-12-03: nicht ohne Betreiber einschränken; Pin: pruefungen/anonym-kundenrolle-pin.test.js).
 * Personen, die im Rumpf fehlen, prüft dieser Schritt nicht. Rein.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb @param {string} rolle
 * @returns {string | null}
 */
export function anonymWechselFehler(altM, neuM, rolle) {
  if (!neuM || !Array.isArray(neuM.personen)) return null;
  const alt = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  for (const p of neuM.personen) {
    if (!p || typeof p !== "object") continue;
    const vorher = alt.get(String(p.id));
    const warAnonym = !!vorher && vorher.anonym === true;
    if (warAnonym && p.anonym !== true) return "Eine anonymisierte Person bleibt anonymisiert — die Anonymisierung lässt sich nicht zurücknehmen.";
    if (!warAnonym && p.anonym === true && !darf(rolle, "org.edit")) return "Anonymisieren darf nur die Leitung (Datenschutzrecht; auch die Altrolle Kundenrolle).";
  }
  return null;
}

export const ANONYM_UNGUELTIG_CODE = "ANONYM_UNGUELTIG";
/** `anonym` ist wahr, falsch oder fehlt (null zählt als fehlend). @param {unknown} w */
export const anonymWertGueltig = (w) => w === undefined || w === null || typeof w === "boolean";

/**
 * Wertform von `anonym`: Ein neu gesetzter oder geänderter Wert muss anonymWertGueltig erfüllen, für jede Rolle. Ein
 * unverändert zurückgeschriebener Altwert bleibt zulässig, damit er das Speichern anderer Daten nicht blockiert. Rein.
 * @param {any} alt gespeicherter Bestand (null: alles ist neu) @param {any} neu zu schreibender Bestand
 * @returns {string | null}
 */
export function anonymWertFehler(alt, neu) {
  const liste = (/** @type {any} */ x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || typeof p !== "object" || anonymWertGueltig(p.anonym)) continue;
      const wert = JSON.stringify(p.anonym);
      const unveraendert = liste(alt).some((a) => a.id === m.id && Array.isArray(a.personen)
        && a.personen.some((v) => v && String(v.id) === String(p.id) && JSON.stringify(v.anonym) === wert));
      if (!unveraendert) return "Das Feld „anonym“ einer Person kann nur wahr oder falsch sein.";
    }
  }
  return null;
}

/**
 * Darf diese Rolle einen Dienstplan verbindlich freigeben, erneut freigeben
 * oder eine Freigabe ändern (RB-1, Betreiberentscheidung 2026-11-11)? Das
 * Recht plan.publish UND der volle Schreibumfang. Eine Rolle ohne
 * Vollschreibrecht erreicht die Freigaben ohnehin nicht; die zweite Bedingung
 * hält das auch dann, wenn jemand das Recht versehentlich einer weiteren
 * Rolle in die Tabelle schreibt. Die Rücknahme einer Freigabe verlangt
 * zusätzlich org.edit (WP-23b).
 * @param {string|null|undefined} rolle
 */
export function darfPlanFreigeben(rolle) {
  return typeof rolle === "string" && rolleBekannt(rolle) && darf(rolle, "plan.publish")
    && schreibumfang(rolle) === SCHREIBEN_VOLL;
}

/**
 * E-13 (Betreiberentscheidung 03.12.2026, deckt P18 I-10): In welcher Stufe darf diese Sitzung eine Planänderung
 * mitteilen? Die eine Quelle für alle Wege — den PUT (mitteilungenVorfiltern, planGeaendertVerbindlich) und die
 * Server-Erzeuger (plan-veroeffentlichen, plan-sofort, W7).
 * - "verbindlich": Planfreigaberecht (darfPlanFreigeben) → `planGeaendert`, dringend, Mail und Push.
 * - "vorlaeufig": jede andere bekannte Rolle, auch die Schichtverantwortung bei einer sofort wirksamen Änderung →
 *   `planVorlaeufig` über alsVorlaeufig (mitteilungen.mjs): nicht dringend, Mail und Push, „Dienstplan geändert
 *   (vorläufig)“, ohne Plandetails; dazu die Bestätigungsaufgabe (plan-vorlaeufig.mjs). Auch die Altrolle „kunde“ (ohne
 *   plan.publish) ist „vorlaeufig“ — Folge von RB-1/RB-3, vom Koordinator bestätigt. Kein Verlust: wer bisher eine Mitteilung bekam, bekommt diese.
 * - null: keine bekannte Rolle (keine Mitteilung).
 * `m` und `kontext` sind für spätere Regeln je Betrieb oder Weg vorgesehen und gehen heute nicht ein.
 * @param {any} m @param {{rolle?: string}|null|undefined} sitzung @param {object} [kontext]
 * @returns {"verbindlich"|"vorlaeufig"|null}
 */
export function planMitteilungStufe(m, sitzung, kontext = {}) {
  const rolle = sitzung && sitzung.rolle;
  if (typeof rolle !== "string" || !rolleBekannt(rolle)) return null;
  return darfPlanFreigeben(rolle) ? "verbindlich" : "vorlaeufig";
}

/* --------------------------------------------------------------------------
   SCHREIBUMFANG

   Drei Stufen statt eines Ja/Nein. Der Unterschied zwischen „darf gar nicht
   schreiben" und „darf den eigenen Urlaubsantrag stellen" ist der Grund,
   warum es diese Datei überhaupt braucht.
   -------------------------------------------------------------------------- */

/* Die Rollen, die eine Person im Betrieb tragen kann. */
const KUNDENROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];

/**
 * Die Rolle, die für diese Sitzung tatsächlich gilt.
 *
 * Bis September 2026 entschied die Rolle am Zugangscode. Ein Code
 * „leitung", ausgestellt für eine Person, die im Betrieb Schichtverant-
 * wortung hat, gab dem Server Vollschreibrecht — während die Oberfläche
 * derselben Person die Ansicht der Schichtverantwortung zeigte, weil sie
 * sich nach der Person richtet. Umgekehrt genauso. Zwei Wahrheiten für
 * eine Sitzung sind eine zu viel.
 *
 * Jetzt zählt die Person: Ist der Code an eine gebunden und steht sie im
 * Betrieb, gilt ihre dort eingetragene Rolle. Der Code ist der Schlüssel,
 * die Personalliste sagt, wer jemand ist — und die pflegt die Leitung,
 * nicht der Betreiber. Der Betreiber selbst, ein Sicherungsschlüssel und
 * Codes ohne Person bleiben, wie sie sind.
 */
export function wirksameRolle(sitzung, bestand) {
  if (!sitzung) return null;
  if (sitzung.nurSicherung || sitzung.rolle === "betreiber") return sitzung.rolle;
  if (sitzung.person === null || sitzung.person === undefined) return sitzung.rolle;
  const m = eigenerMandant(bestand, sitzung);
  const p = m && Array.isArray(m.personen)
    ? m.personen.find((x) => x && String(x.id) === String(sitzung.person)) : null;
  if (!p || !KUNDENROLLEN.includes(p.rolle)) return sitzung.rolle;
  return p.rolle;
}

/* Die Rollen, die es gibt (Commit D1d): die Rangliste aus rollenvergabe.mjs
   und die Altrolle „kunde" (nur noch lesend für ausdrücklich so markierte
   Bestandskonten bis zur Umstellung, werkzeug/kunde-abloesen.mjs). Eine
   Sitzung ohne Rolle gilt NICHT als „kunde" — fail-closed über
   sitzungsRolleBekannt (P0, PR #17). Alles andere ist keine Rolle: kein
   Bestand, keine Sicht, kein Rückfall. */
export const BEKANNTE_ROLLEN = Object.freeze([...Object.keys(RANG), "kunde"]);

/* E7-W (docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md, RECHTEMATRIX „Rolle `freigabe`“): die hinterlegte Vertretung eines
   Betriebs mit weniger als zwei freigabeberechtigten Leitungen. Sie ist bewusst KEINE bekannte und keine vergebbare
   Rolle und steht nicht in MATRIX: kein Recht, keine Sitzung, kein Bestand, keine Sicht. Ihr Zugangscode öffnet nur
   den eigenen zweiten Faktor und Freigabe/Ablehnung im Verlustweg (funktionen/daten.mjs, lib/kontowiederherstellung*.mjs)
   — und auch das nur mit dem Schalter CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG. Angelegt wird sie nur über
   POST /api/vertretung/benennen. */
export const VERTRETUNG_ROLLE = "freigabe";
/** Die Rechte der Rolle `freigabe` im Rechtemodell: keine. */
export const VERTRETUNG_RECHTE = Object.freeze([]);
export const rolleBekannt = (rolle) => typeof rolle === "string" && BEKANNTE_ROLLEN.includes(rolle);

/* Rollen, die ein NEUER Zugang tragen darf (Betreiberentscheidung 2026-11-07).
   „kunde" gehört nicht dazu: Die Rolle war ein Rückfall für Codes ohne
   Rollenangabe und zugleich der „eigene Probierraum". Beides ist abgelöst —
   ein Zugang trägt immer eine ausdrückliche Rolle, und Demo ist das Merkmal
   `demo: true` am Konto (eine Demo mit Leitungsrechten ist rolle „leitung" +
   demo), keine eigene Rolle. Bestehende „kunde"-Konten werden weiter
   gelesen (kein Aussperren vor der gezielten Umstellung,
   werkzeug/kunde-abloesen.mjs); angelegt wird keines mehr.
   Eine fehlende Angabe ist hier immer ein Nein — es gibt keinen Rückfall. */
export const ROLLEN_VERGEBBAR = Object.freeze(Object.keys(RANG));
export const rolleVergebbar = (rolle) => typeof rolle === "string" && ROLLEN_VERGEBBAR.includes(rolle);

/* P0 (PR #17-Prüfung): Für eine SITZUNG gilt kein Rückfall. Ohne eine Rolle,
   die als Zeichenkette in der Rangliste steht, gibt es keinen Zugriff —
   kein Bestand, kein Schreiben, keine Sicht. Auch Anlagen haben seit
   2026-11-07 keine Vorgabe „kunde" mehr (rolleVergebbar). */
export const sitzungsRolleBekannt = (rolle) => typeof rolle === "string" && BEKANNTE_ROLLEN.includes(rolle);

export const SCHREIBEN_VOLL = "voll";
export const SCHREIBEN_EINHEIT = "einheit";
export const SCHREIBEN_EIGENES = "eigenes";
export const SCHREIBEN_BETREIBER = "betreiber";
export const SCHREIBEN_NEIN = "nein";

export function schreibumfang(rolle) {
  if (rolle === "leitung" || rolle === "planer" || rolle === "kunde") return SCHREIBEN_VOLL;
  /* Die Rolle heißt „nur der eigene Wohnbereich" — bis hierher galt das nur
     in der Oberfläche, der Server ließ betriebsweit schreiben. */
  if (rolle === "subplaner") return SCHREIBEN_EINHEIT;
  if (rolle === "mitarbeiter") return SCHREIBEN_EIGENES;
  /* Der Betreiber fiel bis hierher auf SCHREIBEN_NEIN durch. Die
     Betreiberkonsole zeigte damit Felder, die sich bedienen ließen und die
     der Server jedes Mal abwies: Tarif ändern, Status setzen, Rechnung
     stellen, Mandant anlegen — jedes Mal „Diese Änderung ist mit deiner
     Rolle nicht zulässig". Die ganze Konsole war eine Anzeige.

     Er bekommt einen eigenen Umfang statt SCHREIBEN_VOLL, weil das
     Gegenteil ebenso falsch wäre: Wer Software verkauft, hat in den
     Dienstplänen und Personalakten seiner Kunden nichts zu suchen. Das ist
     keine Vorsicht, sondern die Zusage aus § 3 des AV-Vertrags. */
  if (rolle === "betreiber") return SCHREIBEN_BETREIBER;
  return SCHREIBEN_NEIN;
}

/**
 * Monatsabschluss (WP-16): Abschließen dürfen Rollen mit Vollschreibrecht und
 * staff.edit (Leitung, Planung, Kundenrolle) — sie korrigieren auch Stempel.
 * Wiederöffnen hebt eine Sperre auf, auf die sich Lohn und Auswertungen
 * verlassen; das darf nur die Leitung (org.edit, ebenso die Kundenrolle im
 * eigenen Probierraum). Alle anderen Rollen und Aktionen: nein.
 * @param {string|null|undefined} rolle
 * @param {string} aktion "abschliessen" | "wiederoeffnen"
 */
export function abschlussRecht(rolle, aktion) {
  if (!rolle || !rolleBekannt(rolle) || schreibumfang(rolle) !== SCHREIBEN_VOLL) return false;
  if (aktion === "abschliessen") return darf(rolle, "staff.edit");
  if (aktion === "wiederoeffnen") return darf(rolle, "org.edit");
  /* Lohnexport bestätigen (WP-16 Nachtrag, Betreiberentscheidung 2026-11-03): wie das Wiederöffnen — org.edit. */
  if (aktion === "lohnexport") return darf(rolle, "org.edit");
  /* W9-Lohn 5: die Freigabe des ersten Lohnexports (zweite Person) wie die Bestätigung — org.edit. */
  if (aktion === "lohnexport-freigeben") return darf(rolle, "org.edit");
  /* Korrekturrevision nach bestätigtem Lohnexport (WP-16c): beginnen und (als zweite Person) freigeben nur Leitung und
     Probierraum (org.edit); den Abschluss der Revision macht wie bisher staff.edit. */
  if (aktion === "korrektur-beginnen" || aktion === "korrektur-freigeben" || aktion === "korrektur-verwerfen") return darf(rolle, "org.edit");
  /* W9-Lohn 8: Klärungsvorgang für nicht reproduzierbare Zeilen — wie die Korrektur nur org.edit. */
  if (aktion === "klaerung-oeffnen" || aktion === "klaerung-vermerken" || aktion === "klaerung-schliessen") return darf(rolle, "org.edit");
  return false;
}

/**
 * W9-Lohn 5 Nachtrag: Wer im Betrieb den Lohnexport freigeben darf — Personen mit dem Recht der Bestätigung (org.edit),
 * nicht ausgetreten (Austritt vor heute), nicht anonymisiert. Grundlage des Ausnahmewegs „ohne zweite Freigabe“.
 * W52 (Entscheidung 04.12.2026 09:00 Nr. 1): mit CENTRIC_LOHN_FREIGABE_PERSON dazu jede Person mit wirksamem Einzelrecht
 * „Lohnfreigabe“ (lohnfreigabe-person.mjs einzelrechtGueltig) — sie kann die zweite Freigabe geben, also zählt sie.
 * @param {any} m  @param {string} heute "JJJJ-MM-TT"  @returns {string[]}
 */
export function freigabeBerechtigte(m, heute) {
  const einzeln = lohnfreigabePersonAn();
  return (Array.isArray(m && m.personen) ? m.personen : [])
    .filter((p) => p && typeof p === "object" && p.id !== undefined && p.id !== null && !p.anonym
      && !(typeof p.austritt === "string" && p.austritt && p.austritt.slice(0, 10) < heute)
      && (abschlussRecht(p.rolle, "lohnexport") || (einzeln && einzelrechtGueltig(m, p.id, heute))))
    .map((p) => String(p.id));
}

/* Was eine beschäftigte Person am Betrieb ändern darf: ihre eigenen
   Anliegen in den Feldern anfragen, erfassung, nachrichten, wuensche,
   einspruenge, urlaubsrunde und ausschreibungen, dazu neue eigene
   Krankmeldungen (abwesenheiten), die eigenen Einträge einer offenen
   Selbstplanungsrunde und neue eigene Notrufe. Alles andere — Personal,
   Dienstarten, Schichtfolge, Freigaben — bleibt unberührt, auch wenn es
   mitgeschickt wird.

   Diese Felder wurden bisher im Ganzen übernommen, sobald sie mitgeschickt
   waren. Damit konnte ein Beschäftigten-Token per API die Zeiterfassung
   jeder anderen Person überschreiben, fremde Anträge anlegen — auch gleich
   mit Status „genehmigt" — und fremde Wünsche und Nachrichten verändern.
   Die Oberfläche bot das nie an; der Server verließ sich darauf.

   Jetzt entscheidet die Person am Eintrag: Eigenes wird übernommen,
   Fremdes bleibt, wie es gespeichert war. Dazu die wenigen Stellen, an
   denen Beschäftigte fremde Einträge berühren dürfen — weil die Abläufe
   das brauchen: die Meldung auf ein fremdes Tauschgesuch und die Bewerbung
   auf eine ausgeschriebene Schicht. Die Mitteilung an die Gegenseite
   erzeugt seit Commit 4 der Server (mitteilungen.mjs).

   Und einen Antrag entscheidet nie, wer ihn stellt: Der Status eines
   eigenen Antrags darf nur „offen" oder „zurueckgezogen" werden. */
const eigenerEintrag = (e, ich) => e && String(e.personId) === String(ich);
const ANTRAGSTATUS_SELBST = ["offen", "zurueckgezogen"];

/** Liste mit personId: eigene Einträge aus dem Neuen, fremde aus dem Alten. */
function eigeneEintraege(alt, neu, ich) {
  const fremde = (Array.isArray(alt) ? alt : []).filter((e) => !eigenerEintrag(e, ich));
  /* Befund B3 (Prüfung zu #356): ein „eigener" Eintrag unter der Kennung eines fremden entstand bisher als
     zweiter Eintrag mit derselben Kennung — wer danach über die Kennung ändert oder löscht, traf beide. Er wird
     still übergangen wie in anfragenZusammen (B1); der fremde bleibt. Ein schon gespeicherter eigener Eintrag
     mit dieser Kennung (Altbestand) bleibt änderbar — kein neuer Verlustweg. */
  const kennungen = (l, eigen) => new Set((Array.isArray(l) ? l : [])
    .filter((e) => e && kennungGueltig(e.id) && !!eigenerEintrag(e, ich) === eigen).map((e) => String(e.id)));
  const fremdeIds = kennungen(alt, false), eigeneIds = kennungen(alt, true);
  const eigene = (Array.isArray(neu) ? neu : []).filter((e) => eigenerEintrag(e, ich)
    && !(kennungGueltig(e.id) && fremdeIds.has(String(e.id)) && !eigeneIds.has(String(e.id))));
  return [...fremde, ...eigene];
}

/** Sieht eine beschäftigte Person diesen fremden Antrag? Dieselbe Regel wie sicht.mjs (anfragen): nur ein offenes
    Tauschgesuch ohne festen Partner. */
const tauschgesuchSichtbar = (a) => !!a && a.typ === "tausch" && a.status === "offen" && !a.partnerId;

function anfragenZusammen(alt, neu, ich, personen = []) {
  const alteNachId = new Map((Array.isArray(alt) ? alt : []).filter(Boolean).map((a) => [a.id, a]));
  const neueNachId = new Map((Array.isArray(neu) ? neu : []).filter(Boolean).map((a) => [a.id, a]));
  const aus = [];
  const uebergangen = new Set();
  /* Kennungen als Zeichenkette (wie B3): 1234567 und "1234567" sind dieselbe Kennung. */
  const kennungen = (eigen) => new Set((Array.isArray(alt) ? alt : [])
    .filter((e) => e && !!eigenerEintrag(e, ich) === eigen).map((e) => String(e.id)));
  const fremdeK = kennungen(false), eigeneK = kennungen(true);
  for (const a of neueNachId.values()) {
    const vorher = alteNachId.get(a.id);
    /* Altbestand mit eigener Kennung: wie bisher — gibt es einen gespeicherten Antrag mit genau dieser Kennung, zählt
       ein eigener mit genau dieser Kennung (Review #361 A1: fremd 5 und eigen "5" — der fremde 5 bleibt geschützt),
       sonst einer gleicher Schreibung. */
    if (eigenerEintrag(a, ich) && fremdeK.has(String(a.id))
      && !(vorher ? alt.some((e) => e && e.id === a.id && eigenerEintrag(e, ich)) : eigeneK.has(String(a.id)))) {
      /* Befund B1 (Review #356): Die Kennung eines FREMDEN Antrags mit der eigenen personId übernahm bisher den
         fremden Antrag (ersetzt, samt Antwort der Leitung an die andere Person). Wem er gehört, steht im
         gespeicherten Stand: Er bleibt, wie er war — als wäre er nicht mitgeschickt (unten), still übergangen wie
         andere unzulässige Änderungen; dieselbe Antwort wie für eine Kennung, die es nicht gibt. Kein neuer Antrag
         unter anderer Kennung (ein zweiter, nicht bestellter Vorgang); so halten es Krankmeldung und Notruf schon. */
      if (vorher) uebergangen.add(a.id);   // gleiche Schreibung: unten zurückgelegt; sonst bleibt er ohnehin
    } else if (!vorher && eigeneK.has(String(a.id))) {
      /* W13-B: eigene Kennung in anderer Schreibung ("5" vs 5) still übergehen — keine Duplikat-Kollision. */
      continue;
    } else if (eigenerEintrag(a, ich) && (a.typ === "einsatz" || (vorher && vorher.typ === "einsatz"))) {
      /* Review W10 H-3: Einsatzanfragen legt die Planung an; Beschäftigte legen keine an, machen keinen Antrag dazu und
         ändern ein Angebot nicht (Zusage über POST /api/einsatz-zusagen). Still übergangen wie andere unzulässige
         Änderungen. */
      if (vorher) aus.push(vorher);
    } else if (eigenerEintrag(a, ich)) {
      /* Eigener Antrag: anlegen, ändern, zurückziehen — nur solange er noch offen ist (W13-B). */
      if (vorher && vorher.status !== undefined && vorher.status !== "offen") { aus.push(vorher); continue; }
      const status = ANTRAGSTATUS_SELBST.includes(a.status) ? a.status
        : (vorher ? vorher.status : "offen");
      /* Tausch mit festem Partner: die Antwort der Gegenseite setzt nur sie selbst (tausch-gegenseite.mjs). */
      aus.push(vorher
        ? { ...partnerFeldFuerEigenen(vorher, a), status, freigaben: vorher.freigaben, entschieden: vorher.entschieden,
            durch: vorher.durch, antwort: vorher.antwort }
        : { ...partnerFeldFuerEigenen(null, a), status, freigaben: undefined, entschieden: undefined, durch: undefined, antwort: undefined });
    } else if (vorher && istPartner(vorher, ich)) {
      /* Die gewählte Gegenseite eines Tauschs: nur ihre Zu- oder Absage kommt durch (sicht.mjs zeigt ihr den Antrag). */
      const p = (Array.isArray(personen) ? personen : []).find((x) => x && String(x.id) === String(ich));
      aus.push(partnerAntwortAnwenden(vorher, a, p ? `${p.vorname || ""} ${p.nachname || ""}`.trim() : ""));
    } else if (vorher && !tauschgesuchSichtbar(vorher)) {
      /* Review #356 M1: Ein fremder Antrag, den die Sicht nicht zeigt (sicht.mjs anfragen: von Fremden nur offene
         Tauschgesuche ohne Partner), bleibt, wie er war — auch keine eigene Interessenmeldung daran. Vorher wurde sie
         an JEDEN fremden Antrag gehängt (Altlücke), und mit der Kalendertagsprüfung (P2-12) verriete ein 422 Existenz
         und Tag eines verborgenen Antrags. Still übergangen wie andere unzulässige Änderungen: dieselbe Antwort wie für
         eine Kennung, die es nicht gibt. */
      aus.push(vorher);
    } else if (vorher) {
      /* Fremder Antrag: nur die eigene Meldung als Interessent kommt durch. */
      const alteI = (vorher.interessenten || []).filter((x) => String(x) !== String(ich));
      const meineI = (a.interessenten || []).filter((x) => String(x) === String(ich));
      aus.push({ ...vorher, interessenten: [...alteI, ...meineI] });
    }
    /* Neuer fremder Antrag: verworfen. */
  }
  /* Fremde Anträge, die nicht mehr mitgeschickt wurden, bleiben — ebenso eigene Einsatzanfragen (Review W10 Info 3)
     und bereits entschiedene oder zurückgezogene eigene Anträge (kein Löschen des Prüfpfads, W13-B). */
  for (const v of alteNachId.values())
    if ((!neueNachId.has(v.id) || uebergangen.has(v.id))
      && (!eigenerEintrag(v, ich) || v.typ === "einsatz" || (v.status !== undefined && v.status !== "offen"))) aus.push(v);
  return aus;
}

/* Nachrichten: Beschäftigte sind nur Empfänger. An den eigenen ändert sich
   allein `gelesen` (Commit 4) — vorher ließen sie sich umschreiben, löschen
   und neu anlegen, und an Fremde ging ein „Tauschangebot" mit freiem Text.
   Die Mitteilung zur eigenen Tauschmeldung erzeugt jetzt der Server. */
function nachrichtenZusammen(alt, neu, ich) {
  const gelesen = new Map((Array.isArray(neu) ? neu : [])
    .filter((n) => eigenerEintrag(n, ich) && typeof n.gelesen === "boolean").map((n) => [String(n.id), n.gelesen]));
  return (Array.isArray(alt) ? alt : []).map((n) => (eigenerEintrag(n, ich) && gelesen.has(String(n.id))
    && gelesen.get(String(n.id)) !== n.gelesen ? { ...n, gelesen: gelesen.get(String(n.id)) } : n));
}

/** Offen ist eine Ausschreibung mit Status „offen" (Altbestand ohne Status ebenfalls, wie beim Anlegen). */
const ausschreibungOffen = (a) => (a && a.status !== undefined && a.status !== null ? a.status : "offen") === "offen";

/** Zulässige Felder einer Bewerbung auf eine offene Schicht (wie SV-Pfad; Beschäftigte optional mit begrenzten Hinweisen). */
function bewerbungBereinigen(b, mitHinweise = false) {
  /** @type {{ personId: any, zeit?: string, text: string, hinweise?: string[] }} */
  const sauber = {
    personId: b.personId,
    ...(typeof b.zeit === "string" && b.zeit.length <= 40 ? { zeit: b.zeit } : {}),
    text: typeof b.text === "string" ? b.text.slice(0, TEXT_MAX) : "",
  };
  if (mitHinweise && Array.isArray(b.hinweise) && b.hinweise.length && b.hinweise.length <= HINWEISE_MAX
    && b.hinweise.every((h) => typeof h === "string" && h.length > 0 && h.length <= HINWEIS_LAENGE))
    sauber.hinweise = [...b.hinweise];
  return sauber;
}

function ausschreibungenZusammen(alt, neu, ich) {
  const heute = heuteBerlin();
  const neueNachId = new Map((Array.isArray(neu) ? neu : []).filter(Boolean).map((a) => [a.id, a]));
  return (Array.isArray(alt) ? alt : []).map((a) => {
    const g = a && neueNachId.get(a.id);
    if (!g) return a;
    const altMeine = (a.bewerbungen || []).filter((b) => eigenerEintrag(b, ich));
    const fremdeB = (a.bewerbungen || []).filter((b) => !eigenerEintrag(b, ich));
    const meineRoh = (Array.isArray(g.bewerbungen) ? g.bewerbungen : []).filter((b) => b && eigenerEintrag(b, ich));
    const meineB = meineRoh.slice(0, 1).map((b) => bewerbungBereinigen(b, true));
    /* Auf eine nicht mehr offene oder vergangene Ausschreibung kommt keine Bewerbung hinzu und keine ändert sich
       (Review #361, W13-B); zurückziehen bleibt möglich wie in der Oberfläche. Still übergangen. */
    if (gleich(altMeine, meineRoh)) return a;
    const datumGesetzt = a.datum !== undefined && a.datum !== null && a.datum !== "";
    const datumGueltig = typeof a.datum === "string" && DATUM.test(a.datum) && kalendertagEcht(a.datum);
    const datumGesperrt = datumGesetzt && (!datumGueltig || a.datum < heute);
    if ((!ausschreibungOffen(a) || datumGesperrt) && meineB.length) return a;
    return { ...a, bewerbungen: [...fremdeB, ...meineB] };
  });
}

function urlaubsrundeZusammen(alt, neu, ich) {
  if (!alt || typeof alt !== "object") return alt;
  /* Geschlossene oder entschiedene Runde: Selbstservice ändert keine Wünsche mehr. */
  if (alt.phase !== undefined && alt.phase !== "offen") return alt;
  const altW = Array.isArray(alt.wuensche) ? alt.wuensche : [];
  const w = neu && typeof neu === "object" ? neu.wuensche : undefined;
  const merged = eigeneEintraege(altW, w, ich);
  const altEigen = new Map(altW.filter((e) => eigenerEintrag(e, ich)).map((e) => [String(e.id), e]));
  const gesehen = new Set();
  const sicher = merged.map((e) => {
    if (!eigenerEintrag(e, ich)) return e;
    const id = String(e.id);
    gesehen.add(id);
    const vorher = altEigen.get(id);
    if (vorher && vorher.status !== undefined && vorher.status !== "offen") return vorher;
    if (e.status !== undefined && e.status !== "offen") return { ...e, status: "offen" };
    return e;
  });
  for (const [id, vorher] of altEigen) {
    if (!gesehen.has(id) && vorher.status !== undefined && vorher.status !== "offen") sicher.push(vorher);
  }
  return { ...alt, wuensche: sicher };
}

/* --------------------------------------------------------------------------
   KRANKMELDUNG, SELBSTPLANUNG, NOTRUF

   Alle drei bot die Oberfläche Beschäftigten an, und alle drei verwarf der
   Server bis Oktober 2026 stillschweigend: Die Felder fehlten hier, die
   Antwort lautete trotzdem „ok". Eine Krankmeldung erschien als erfasst und
   war nach dem Neuladen verschwunden.

   Zugelassen wird jetzt genau der vorgesehene Vorgang, nicht das Feld:
   eine neue eigene Krankmeldung, die eigenen Einträge in einer offenen
   Selbstplanungsrunde, ein neuer eigener Notruf. Bestehendes und Fremdes
   kommt immer aus dem gespeicherten Stand — die Sicht der Beschäftigten
   enthält davon ohnehin nur einen Teil (sicht.mjs).

   Mitteilungen legen Beschäftigte nicht an. Zum neuen Notruf erzeugt der
   Server die Mitteilungen an die Empfänger und stellt sie nach dem
   Speichern selbst per E-Mail und Push zu (Commit 4, mitteilungen.mjs).
   -------------------------------------------------------------------------- */
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const ANMERKUNG_MAX = 2000;
const kennungGueltig = (id) => (typeof id === "string" && id.length > 0 && id.length <= 100)
  || (typeof id === "number" && Number.isFinite(id));
const textOderLeer = (t) => t === undefined || t === null || (typeof t === "string" && t.length <= ANMERKUNG_MAX);

/** Neue eigene Krankmeldungen: nur Art „krank", nur die Felder des Formulars.
    RB-2 (Betreiberentscheidung 2026-11-11): Sie werden nicht mehr als wirksame Abwesenheit gespeichert,
    sondern als eingegangener Fall (`krankmeldungen`, server/lib/krankmeldung.mjs) — wirksam erst mit der
    endgültigen Bestätigung durch Planung oder Leitung. Die Abwesenheiten bleiben, wie sie gespeichert waren.
    @returns {{ abwesenheiten: any[], faelle: any[] }} */
function krankmeldungenZusammen(alt, neu, ich, faelleAlt, jetzt = new Date()) {
  return krankAlsFaelle(alt, neu, faelleAlt, (a) => eigenerEintrag(a, ich), { personId: ich, rolle: "mitarbeiter" }, jetzt);
}
/** Gemeinsamer Kern für Beschäftigte und Schichtverantwortung: neue Krank-Einträge, die `zulassen`
    besteht, werden zu eingegangenen Fällen; alles andere aus `neu` zählt hier nicht. */
function krankAlsFaelle(alt, neu, faelleAlt, zulassen, akteur, jetzt) {
  const gespeichert = Array.isArray(alt) ? alt : [];
  const bekannt = new Set(gespeichert.filter(Boolean).map((a) => String(a.id)));
  const faelleBekannt = new Set((Array.isArray(faelleAlt) ? faelleAlt : []).filter(Boolean).map((f) => String(f.id)));
  const faelle = [];
  let verworfen = 0;
  for (const a of Array.isArray(neu) ? neu : []) {
    if (!a || typeof a !== "object") continue;
    if (!kennungGueltig(a.id) || bekannt.has(String(a.id))) continue;
    if (a.art !== "krank") continue;
    if (typeof a.von !== "string" || !DATUM.test(a.von)
      || typeof a.bis !== "string" || !DATUM.test(a.bis) || a.bis < a.von || !textOderLeer(a.notiz) || !zulassen(a)) { verworfen++; continue; }
    const fall = fallAusAbwesenheit({ id: String(a.id).replace(/[^A-Za-z0-9_-]/g, "_"), personId: a.personId,
      von: a.von, bis: a.bis, notiz: a.notiz }, akteur, jetzt);
    if (faelleBekannt.has(fall.id)) continue;                              // Wiederholung: der Fall besteht schon
    faelle.push(fall);
    faelleBekannt.add(fall.id);
    bekannt.add(String(a.id));
  }
  return { abwesenheiten: gespeichert, faelle, verworfen };
}

const HINWEISE_MAX = 12;
const HINWEIS_LAENGE = 300;

/** Selbstplanung: die eigenen Einträge in einer offenen Runde, sonst nichts. */
function selbstplanungZusammen(alt, neu, ich, dienstarten) {
  if (!Array.isArray(alt)) return alt;
  const neueNachId = new Map((Array.isArray(neu) ? neu : [])
    .filter((r) => r && typeof r === "object").map((r) => [r.id, r]));
  const dienste = new Set((Array.isArray(dienstarten) ? dienstarten : [])
    .filter(Boolean).map((d) => String(d.id)));
  return alt.map((r) => {
    if (!r || typeof r !== "object" || r.status !== "offen") return r;
    const g = neueNachId.get(r.id);
    if (!g) return r;
    const fremde = (Array.isArray(r.eintraege) ? r.eintraege : []).filter((e) => !eigenerEintrag(e, ich));
    const eigene = [];
    const tage = new Set();
    for (const e of Array.isArray(g.eintraege) ? g.eintraege : []) {
      if (!e || typeof e !== "object" || !eigenerEintrag(e, ich)) continue;
      if (typeof e.datum !== "string" || !DATUM.test(e.datum)
        || e.datum.slice(0, 7) !== r.monat) continue;                    // nur im Monat der Runde
      if (!dienste.has(String(e.dienstId))) continue;                     // nur bekannte Dienstarten
      if (tage.has(e.datum)) continue;                                    // ein Eintrag je Tag
      tage.add(e.datum);
      const sauber = { personId: e.personId, datum: e.datum, dienstId: e.dienstId };
      if (typeof e.zeit === "string" && e.zeit.length <= 40) sauber.zeit = e.zeit;
      /* Hinweise (Warnen statt sperren, Kette A; WP-10 d.3): Was bei der
         Eintragung gegen den Dienst sprach, nimmt die Person mit — die
         Planung entscheidet bei der Übernahme mit dem Warndialog und prüft
         dort neu. Nur kurze Texte; anderes fällt weg, ohne die Eintragung
         abzuweisen. Fremde sehen sie nicht (sicht.mjs: selbstplanung). */
      if (Array.isArray(e.hinweise) && e.hinweise.length && e.hinweise.length <= HINWEISE_MAX
        && e.hinweise.every((h) => typeof h === "string" && h.length > 0 && h.length <= HINWEIS_LAENGE))
        sauber.hinweise = [...e.hinweise];
      eigene.push(sauber);
    }
    return { ...r, eintraege: [...fremde, ...eigene] };
  });
}

/* Die Arten eines Notrufs — dieselben wie NOTRUF_ARTEN in src/App.jsx. */
const NOTRUF_ARTEN = Object.keys(NOTRUF_NAMEN);
const PLANUNGSROLLEN = ["subplaner", "planer", "leitung"];

/** Neue eigene Notrufe. Bestätigen ist Sache der Planung. */
function notrufeZusammen(alt, neu, ich, personen) {
  const gespeichert = Array.isArray(alt) ? alt : [];
  const bekannt = new Set(gespeichert.filter(Boolean).map((n) => String(n.id)));
  const planung = new Set((Array.isArray(personen) ? personen : [])
    .filter((p) => p && PLANUNGSROLLEN.includes(p.rolle)).map((p) => String(p.id)));
  const neue = [];
  for (const n of Array.isArray(neu) ? neu : []) {
    if (!n || typeof n !== "object" || !eigenerEintrag(n, ich)) continue;
    if (!kennungGueltig(n.id) || bekannt.has(String(n.id))) continue;
    if (!NOTRUF_ARTEN.includes(n.art)) continue;
    if (!textOderLeer(n.notiz)) continue;
    neue.push({
      id: n.id, personId: n.personId, art: n.art,
      notiz: typeof n.notiz === "string" ? n.notiz : "",
      zeit: typeof n.zeit === "string" && n.zeit.length <= 40 ? n.zeit : new Date().toISOString(),
      datum: typeof n.datum === "string" && DATUM.test(n.datum) ? n.datum : heuteBerlin(),
      dienst: typeof n.dienst === "string" && n.dienst.length <= 200 ? n.dienst : null,
      ort: typeof n.ort === "string" && n.ort.length <= 200 ? n.ort : null,
      /* Wer unterrichtet wird, bestimmt nicht die Übermittlung: nur
         Schichtverantwortung, Planung und Leitung dieses Betriebs. */
      empfaenger: (Array.isArray(n.empfaenger) ? n.empfaenger : [])
        .filter((x) => planung.has(String(x))),
      bestaetigt: null,
    });
    bekannt.add(String(n.id));
  }
  /* Neueste zuerst — so legt auch die Oberfläche sie ab. */
  return [...neue, ...gespeichert];
}

/* Review W10 M-12: Einspringer-Einträge zu einer Einsatzanfrage setzt der Server (POST /api/einsatz-zusagen). Ein neuer
   eigener Eintrag zu Tag und Dienst einer eigenen Einsatzanfrage wird still übergangen — sonst bliebe nach dem
   wirkungslosen PUT ein verwaister Eintrag. */
function ohneEinsatzEinspruenge(alt, neu, ich) {
  if (!Array.isArray(neu)) return neu;
  const einsatz = new Set((Array.isArray(alt.anfragen) ? alt.anfragen : [])
    .filter((a) => a && a.typ === "einsatz" && eigenerEintrag(a, ich) && typeof a.von === "string" && typeof a.dienstId === "string")
    .map((a) => `${a.von}|${a.dienstId}`));
  if (!einsatz.size) return neu;
  const bekannt = new Set((Array.isArray(alt.einspruenge) ? alt.einspruenge : []).filter(Boolean).map((e) => String(e.id)));
  return neu.filter((e) => !(e && eigenerEintrag(e, ich) && !bekannt.has(String(e.id)) && einsatz.has(`${e.datum}|${e.dienstId}`)));
}

/** Die eigenen Felder einer beschäftigten Person, personenbezogen gefiltert. */
export function eigenesZusammen(alt, geschickt, ich) {
  const hat = (f) => Object.prototype.hasOwnProperty.call(geschickt, f);
  const aus = {};
  /* Zeiten: der gespeicherte Stand. Selbstauskünfte laufen über
     POST /api/zeit-bestaetigen (zeiterfassung.mjs), Kopien werden übergangen. */
  if (hat("erfassung")) aus.erfassung = erfassungZusammen(alt, geschickt.erfassung, ich).erfassung;
  if (hat("wuensche")) aus.wuensche = eigeneEintraege(alt.wuensche, geschickt.wuensche, ich);
  if (hat("einspruenge")) aus.einspruenge = eigeneEintraege(alt.einspruenge, ohneEinsatzEinspruenge(alt, geschickt.einspruenge, ich), ich);
  if (hat("ansichten")) {
    /* SI-11: Altbestand ohne Listenform (z. B. `{}`) bleibt unverändert, solange der Schreibweg nichts Eigenes beiträgt
       (pruefungen/wp48-rundweg.test.js: GET → unverändert zurück ist wirkungslos). */
    const ansichtenNeu = eigeneEintraege(alt.ansichten, geschickt.ansichten, ich);
    if (Array.isArray(alt.ansichten) || ansichtenNeu.length > 0) aus.ansichten = ansichtenNeu;
  }
  if (hat("anfragen")) aus.anfragen = anfragenZusammen(alt.anfragen, geschickt.anfragen, ich, alt.personen);
  if (hat("nachrichten")) aus.nachrichten = nachrichtenZusammen(alt.nachrichten, geschickt.nachrichten, ich);
  if (hat("ausschreibungen")) aus.ausschreibungen = ausschreibungenZusammen(alt.ausschreibungen, geschickt.ausschreibungen, ich);
  if (hat("urlaubsrunde")) aus.urlaubsrunde = urlaubsrundeZusammen(alt.urlaubsrunde, geschickt.urlaubsrunde, ich);
  if (hat("abwesenheiten")) {
    /* RB-2: eine neue eigene Krankmeldung wird ein eingegangener Fall, keine wirksame Abwesenheit. */
    const k = krankmeldungenZusammen(alt.abwesenheiten, geschickt.abwesenheiten, ich, alt.krankmeldungen);
    aus.abwesenheiten = k.abwesenheiten;
    if (k.faelle.length) aus.krankmeldungen = [...k.faelle, ...(Array.isArray(alt.krankmeldungen) ? alt.krankmeldungen : [])];
  }
  if (hat("selbstplanung")) aus.selbstplanung = selbstplanungZusammen(alt.selbstplanung, geschickt.selbstplanung, ich, alt.dienstarten);
  if (hat("notrufe")) aus.notrufe = notrufeZusammen(alt.notrufe, geschickt.notrufe, ich, alt.personen);
  return aus;
}

/* Was eine beschäftigte Person an der eigenen Person ändern darf.

   Erreichbarkeit und Vorlieben — nicht der Vertrag, nicht die
   Qualifikation, nicht die Beurteilung. Wer hier etwas ergänzt, sollte
   sich fragen: Würde der Betrieb es hinnehmen, wenn die Person es selbst
   einträgt? */
const SELBST_FELDER = [
  /* Erreichbarkeit */
  "telefon", "mobil", "email", "anschrift", "notfallkontakt",
  /* Wie sie erreicht werden möchte */
  "zustellung", "pushSchluessel", "kalenderVerweis",
  /* Der Kalenderzustand der eigenen Person (Commit 3): Ohne gespeichertes
     Geheimnis ließ sich ein Feed nach dem Neuladen nicht mehr abschalten,
     und die Schichtverantwortung bekam beim Einrichten 403. Über die
     Berechtigung entscheidet der Kalender-Endpunkt, nicht dieser Wert. */
  "kalenderGeheim", "kalenderStand",
  /* Wann sie kann und was sie sich wünscht */
  "verfuegbarkeit", "wunschfrei",
  /* Wie die Anwendung für sie aussieht. startansicht und wenigerBewegung (Einstellungen → Darstellung) fehlten bis
     2026-11-30: Beschäftigte konnten sie umstellen, der Server verwarf sie still, die Schichtverantwortung bekam 403
     (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.1). Reine Darstellung der eigenen Person, kein Personaldatum. */
  "kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour", "einfuehrung", "handbuch", "startansicht", "wenigerBewegung",
  /* Wann und wie sie selbst erinnert werden möchte (Betreiberentscheidung 2026-12-01): Weckruf zur Schicht und
     Hinweiseinstellungen der eigenen Person. Fehlten bis dahin wie startansicht/wenigerBewegung (Beschäftigte still
     verworfen, Schichtverantwortung 403). Kein Versandweg: der Server liest beide Felder nicht (Mail/Push bleiben
     aus); sicht.mjs EIGENE_EINSTELLUNGEN fasst die persönlichen Einstellungen zusammen (Gleichlauf geprüft). */
  "weckzeit", "benachrichtigung",
];

/** Betreiberentscheidung 13.12. (4B): die einzigen Felder, die der Betriebsrat an der EIGENEN Person speichert — Darstellung
    und Bedienung. Keine Kontakt-, Stamm- oder Planungsangaben, auch keine Erinnerungen (weckzeit, benachrichtigung). */
export const BETRIEBSRAT_EIGENE_FELDER = Object.freeze(["kontrastmodus", "feldmodus", "thema", "glasIntensitaet", "dichte", "tour", "einfuehrung",
  "handbuch", "startansicht", "wenigerBewegung"]);

/* Felder des Gesamtbestands, die jede Rolle setzen darf: der Zählerstand
   und die Sitzungsmarke der Oberfläche. */
/* session gehört seit Commit D1b nicht mehr dazu — sie ist kein Bestandsfeld
   und wird beim Schreiben wie beim Lesen auf null gesetzt (siehe
   zusammenfuehren, bestandFuerRolle, bestandSchreiben). */
const BESTAND_FELDER = ["stand", "version"];

/* Was dem Betreiber gehört: sein eigener Firmenstamm, die Tarifliste, der
   Rechnungsausgang, sein Protokoll. Nichts davon steht in einem Betrieb. */
const BETREIBER_FELDER = ["betreiber", "tarife", "rechnungen", "protokoll",
  "pakete", "adressaenderungen", "selbststarts"];

/* Und was er an einem Betrieb ändern darf: alles Kaufmännische, nichts
   Betriebliches.

   Die Grenze verläuft nicht willkürlich. Links davon steht, was im Vertrag
   zwischen ihm und dem Kunden geregelt ist — Preis, Laufzeit, Status,
   Rechnungsanschrift. Rechts davon steht, was dem Kunden gehört: Personal,
   Dienstarten, Schichtfolge, Pläne, Abwesenheiten, Nachrichten. Auf die
   rechte Seite kommt der Betreiber über diesen Weg nicht, auch wenn seine
   Oberfläche sie mitschickt. */
const KAUFMAENNISCHE_FELDER = ["name", "branche", "status", "tarif", "seit",
  "bis", "stichtag", "testTage", "rabattGrund", "preisgestaltung", "pakete", "paketZustimmungen", "paketGrundlage",
  "kontakt", "kontaktName", "anschrift", "ustId", "notiz", "einheitLabel",
  /* Die Rollenbezeichnungen darf auch der Betreiber setzen — beim
     Einrichten eines Hauses ist er derjenige, der weiß, ob dort
     Stationsleitung oder Wohnbereichsleitung gesagt wird. */
  "rollennamen"];

/* Und die Gegenrichtung: Was ein Betrieb an sich selbst *nicht* ändern darf.

   Die Organisationsleitung hat billing.view und bekommt deshalb Tarif,
   Status und Preisgestaltung ausgeliefert — sie soll die eigenen Kosten
   einsehen können. Unter SCHREIBEN_VOLL durfte sie bis hierher alles
   zurückschreiben, was sie bekommen hat. Ein Kunde konnte sich damit auf
   „Testphase" setzen, sich einen Sonderpreis von null geben oder die
   kostenlose Zeit um ein Jahr verlängern — ein Aufruf genügte.

   Das ist keine Änderung an seinem Betrieb, sondern am Vertrag. Verträge
   ändert der Betreiber.

   Der Name steht bewusst nicht hier: Den darf ein Betrieb pflegen.
   Anschrift, Ansprechpartner und USt-ID sind seit Commit 1e.2a
   Rechnungsstammdaten des Betreibers (BETREIBERSTAMM oben).

   laeuftAb und selbstAngelegt gehören dazu, seit der Löschlauf für
   abgelaufene Testbetriebe daran hängt (aufraeumen.mjs): Wer sie
   zurückschreiben könnte, könnte seine eigene Löschung aushebeln. */
/* Rechnungs- und Ansprechpartnerangaben, die interne Notiz des Betreibers,
   die Raumkennung und die Lohnartenzuordnung. Gepflegt werden sie in der
   Betreiberkonsole; einen Weg für den Betrieb gibt es in der Oberfläche
   nicht (lohnarten hat noch gar keinen Editor). Bis Oktober 2026 konnten
   Leitung und Planung sie über den allgemeinen Schreibweg ändern. Wie die
   Vertragsfelder gehen sie immer auf den gespeicherten Stand zurück. */
export const BETREIBERSTAMM = ["kontakt", "kontaktName", "anschrift", "ustId", "notiz", "raum", "lohnarten"];

/** Was Leitung und Kundenrolle zur Preisanzeige lesen (B2) — nur lesend. */
const PREISGRUNDLAGE = ["tarif", "preisgestaltung", "rabattGrund", "preisversion", "preisversionZustimmungen"];

/* G9 (Review F1, Nachtrag 2): Pakete lassen sich unter Zustand 5 nur in einem Betrieb mit Pilot
   zubuchen; Pilot, Zustimmungen und Grundlagen mit Servertag, nur für gebuchte Pakete. Die Regel
   steht in paketstand.mjs (paketfelderGeprueft) — /api/bestand-anlegen nutzt dieselbe. */
const paketeGeprueft = (m0, altM) => paketfelderGeprueft(m0, altM);

export const VERTRAGSFELDER = ["status", "tarif", "seit", "bis", "stichtag",
  "testTage", "rabattGrund", "preisgestaltung", "pakete", "paketZustimmungen", "paketGrundlage",
  "inklusivPaket", "inklusivPakete", "laeuftAb", "selbstAngelegt",
  /* EXT-SEC-LOCK: Inhaberschaft und Übernahme-Quittungen (Idempotenz) dürfen nie über einen fremden Client-PUT
     gesetzt oder überschrieben werden; `einrichtungsUebernahmen` auch nicht vom Betreiber (SCHREIBEN_BETREIBER). */
  "inhaberId", "einrichtungsUebernahmen",
  /* W-GB2: Tarifverlauf gehört ausschließlich dem Server (POST /api/tarifwechsel). */
  TARIF_VERLAUF_FELD];

/* --------------------------------------------------------------------------
   LESEN — was verlässt den Server?

   Ohne Filter bekommt eine Pflegekraft beim Öffnen der Telefonansicht die
   vollständigen Stammdaten aller Kolleginnen: Anschrift, Geburtsdatum,
   Notfallkontakt, Krankheitszeiten mit Grund. Nichts davon braucht sie, um
   den eigenen Dienstplan zu sehen.
   -------------------------------------------------------------------------- */

/**
 * Baut die Antwort für eine Rolle.
 *
 * Wichtig für den Schreibpfad: Was hier entfernt wird, darf nie über einen
 * späteren PUT zurückgeschrieben werden — sonst löscht die Oberfläche der
 * beschäftigten Person beim ersten Speichern die Stammdaten aller anderen.
 * Deshalb schreibt `zusammenfuehren` unten immer auf den gespeicherten
 * Stand, nicht auf den übermittelten.
 */
/** session am Betrieb (mandanten[].session) ist kein Bestandsfeld (Commit
    D1c). Kein Schreiber hat es je gesetzt; die Oberfläche las daraus nur
    irrtümlich die eigene Person (siehe 33e1cc1). Planung und Leitung konnten
    dort aber beliebige Daten ablegen, die alle Beschäftigten des Betriebs
    zurückbekamen. Es wird beim Lesen wie beim Schreiben entfernt. */
function ohneBetriebsSession(bestand) {
  if (!bestand || typeof bestand !== "object" || Array.isArray(bestand) || !Array.isArray(bestand.mandanten)) return bestand;
  if (!bestand.mandanten.some((m) => m && typeof m === "object" && "session" in m)) return bestand;
  return { ...bestand, mandanten: bestand.mandanten.map((m) => {
    if (!m || typeof m !== "object" || !("session" in m)) return m;
    const { session, ...rest } = m; // eslint-disable-line no-unused-vars
    return rest;
  }) };
}

/** Die Sicht der Rolle — session immer null (Commit D1b): Auch ein
    gespeicherter Altinhalt (Personenkennung, Token, beliebige Felder) geht
    an keine Rolle hinaus. Gilt für GET /api/bestand und die 409-Antwort.
    session am Betrieb fehlt ganz (Commit D1c). */
export function bestandFuerRolle(bestand, sitzung) {
  /* W81 F9 (CENTRIC_BERICHTIGUNG_NACHTRAG): Nachträge nach Art. 16 wirken beim Lesen — in jeder Sicht, also auch in Auskunft,
     Import und Faktenpaket, die von hier lesen. Ohne Schalter unverändert (dasselbe Objekt). */
  const berichtigt = modulBerichtigungAn();
  const quelle = berichtigt ? bestandMitBerichtigungen(bestand) : bestand;
  const kern = ohneBetriebsSession(bestandFuerRolleKern(ohneBetriebsSession(quelle), sitzung));
  const mitB = berichtigt ? berichtigungenAnhaengen(kern, bestand, sitzung) : kern;
  /* W189 (Opus-Korrektur): der Archivverlauf der Dienstarten (Personenkennung `von`) nur für org.edit/pattern.edit. */
  /* Unbekannte Rolle: mitB ist null (fail-closed) — darf() wird dann nicht gefragt. */
  const aus = !mitB || typeof mitB !== "object" || (sitzung && sitzungsRolleBekannt(sitzung.rolle)
    && (darf(sitzung.rolle, "org.edit") || darf(sitzung.rolle, "pattern.edit"))) ? mitB : archivVerlaufOhne(mitB);
  return aus && typeof aus === "object" && !Array.isArray(aus) ? vertretungArtSicht({ ...aus, session: null }, sitzung) : aus;
}

/**
 * W214 (N-09): Art der Vertretung in der Antwort jeder Betriebsrolle. Mit CENTRIC_VERTRETUNG_ART trägt der eigene Betrieb das Kennzeichen
 * `sichtVertretungArt` (nur Antwort, nie gespeichert); ohne den Schalter geht die gespeicherte Einstellung nicht hinaus — Antwort und Texte
 * bleiben byte-gleich zu vor W214. Der Betreiber (nur Zahlen) bleibt unberührt.
 */
function vertretungArtSicht(aus, sitzung) {
  if (!sitzung || sitzung.rolle === "betreiber" || !Array.isArray(aus.mandanten)) return aus;
  const mandanten = aus.mandanten.map((m) => {
    if (!m || typeof m !== "object") return m;
    if (vertretungArtAn()) return { ...m, sichtVertretungArt: true };
    if (!m.einstellungen || typeof m.einstellungen !== "object" || !("vertretungArt" in m.einstellungen)) return m;
    const { vertretungArt: _v, ...rest } = m.einstellungen; // eslint-disable-line no-unused-vars
    return { ...m, einstellungen: rest };
  });
  return { ...aus, mandanten };
}

/** W81 F9: Die Liste der Nachträge am eigenen Betrieb — die Leitung (org.edit) mit Original und Berichtigung, die übrigen
    Rollen mit vollem Schreibumfang (Planung) nur Kopf und Monat (Hinweis im Monatsabschluss); sonst nie. Nur in der Antwort. */
function berichtigungenAnhaengen(aus, roh, sitzung) {
  if (!aus || typeof aus !== "object" || !Array.isArray(aus.mandanten) || aus.mandanten.length !== 1 || !sitzung
    || sitzung.rolle === "betreiber" || schreibumfang(sitzung.rolle) !== SCHREIBEN_VOLL) return aus;
  const sicht = aus.mandanten[0];
  const quelle = roh && Array.isArray(roh.mandanten) ? roh.mandanten.find((x) => x && sicht && x.id === sicht.id) : null;
  if (!sicht || typeof sicht !== "object" || !quelle) return aus;
  return { ...aus, mandanten: [{ ...sicht, [BERICHTIGUNG_FELD]: berichtigungenSicht(quelle, { voll: darf(sitzung.rolle, "org.edit") }) }] };
}

/** Die Antwort von GET /api/bestand (und der 409-Antwort von PUT): die Sicht der Rolle und — nur für
    Planung, Leitung und die Schichtverantwortung (ihr Bereich; nicht die Kundenrolle) — die abgeleitete Markierung
    „Besetzung klärungsbedürftig“ (RB-5, klaerung.mjs) als `klaerung` am eigenen Betrieb. Nie gespeichert
    (abgeleiteteEntfernen), nicht in Auskunft, Import oder Faktenpaket (die lesen bestandFuerRolle). */
export function bestandFuerAntwort(bestand, sitzung, entwurfsmodellAn = ENTWURFSMODELL_AN) {
  const aus = bestandFuerRolle(bestand, sitzung);
  if (!sitzung || !KLAERUNG_ROLLEN.includes(sitzung.rolle) || !aus || !Array.isArray(aus.mandanten) || aus.mandanten.length !== 1) return aus;
  const sicht = aus.mandanten[0];
  const roh = eigenerMandant(ohneBetriebsSession(bestand), sitzung);
  if (!sicht || typeof sicht !== "object" || !roh || String(roh.id) !== String(sicht.id)) return aus;
  const klaerung = klaerungFuerRolle(roh, sitzung, sicht.krankmeldungen);
  /* P18-10a (Leseteil): der Entwurf, gestuft und dunkel (sicht.mjs entwurfLesesicht) — nur in der Antwort. */
  const entwurf = entwurfLesesicht(roh, sitzung, entwurfsmodellAn,
    sitzung.rolle === "subplaner" ? schichtSichtKontext(roh, sitzung) : null);
  /* F10/F14 ab Enterprise-Tarif (inkl. corporate & individual): ein Merkmal ohne Tarifnamen für die Leitung, nur in dieser Antwort, nie gespeichert
     (abgeleiteteEntfernen); sonst fehlt das Feld. */
  const tarifRang = TARIF_RANG_VOLL.indexOf(vorgabenTarifHeute(roh));
  const enterprise = sitzung.rolle === "leitung" && tarifRang >= TARIF_RANG_VOLL.indexOf("enterprise");
  return klaerung || enterprise || Object.keys(entwurf).length ? { ...aus, mandanten: [{ ...sicht, ...entwurf,
    ...(klaerung ? { klaerung } : {}), ...(enterprise ? { sichtPersonalansatz: true } : {}) }] } : aus;
}

function bestandFuerRolleKern(bestand, sitzung) {
  if (!bestand || typeof bestand !== "object") return bestand;
  /* Unbekannte Rolle: nichts (Commit D1d). Bis hierher fiel sie unten auf
     eine Rohkopie des eigenen Betriebs durch. */
  if (!sitzung || !sitzungsRolleBekannt(sitzung.rolle)) return null;
  const rolle = sitzung.rolle;
  /* Seit Commit D1 eine Positivliste statt des ganzen Raums (sicht.mjs). */
  if (rolle === "betreiber") return bestandSichtBetreiber(bestand);

  /* Beschäftigte und Betriebsrat: nur, was der Katalog in sicht.mjs
     ausdrücklich freigibt. Unbekannte Felder gehen nicht hinaus — weder
     ganz oben noch im Betrieb noch an einer Person. */
  if (SICHT_ROLLEN.includes(rolle)) {
    const eigener = eigenerMandant(bestand, sitzung);
    const aus = bestandSicht(bestand, sitzung, eigener);
    /* WP-27: Die Auswertung für den Betriebsrat steht NICHT im Bestand — sie hat
       einen eigenen Weg (GET /api/br-auswertung, daten.mjs), der im Hintergrund
       rechnet und nie den Prozess blockiert. */
    return aus;
  }

  /* Die Schichtverantwortung: ebenso über einen Katalog (SCHICHT), gestuft
     nach eigener Person, eigenem Bereich, Springer-Pool und fremd. */
  if (rolle === "subplaner") {
    const aus = {};
    for (const feld of OBEN_FELDER) if (Object.prototype.hasOwnProperty.call(bestand, feld)) aus[feld] = bestand[feld];
    const eigenerS = eigenerMandant(bestand, sitzung);
    if (eigenerS) aus.mandanten = [betriebSichtSchicht(eigenerS, schichtSichtKontext(eigenerS, sitzung))];
    return aus;
  }

  /* Planung, Leitung, Kundenrolle: Positivkatalog (sicht.mjs, Commit 1e.3).
     Oben nur Zähler und Sitzungsmarke, darunter der eigene Betrieb. Die
     Betreiberdaten liest keine Ansicht dieser Rollen. */
  if (schreibumfang(rolle) === SCHREIBEN_VOLL) {
    const aus = {};
    for (const feld of OBEN_FELDER) if (Object.prototype.hasOwnProperty.call(bestand, feld)) aus[feld] = bestand[feld];
    const eigenerV = eigenerMandant(bestand, sitzung);
    if (eigenerV) aus.mandanten = [betriebSichtVoll(eigenerV, sitzung)];
    /* Interne Vorgaben (WP-I4, Betreiberentscheidung 2026-11-25, 1.1): Planung und Leitung lesen die Vorgaben des eigenen Betriebs;
       geschrieben werden sie nur mit org.edit (vorgabenZusammen). */
    /* Die Kosten des eigenen Betriebs (B2): Wer billing.view hat — Leitung,
       Kundenrolle —, bekommt die Preisgrundlage nur lesend: Tarif,
       Preisgestaltung und Rabatt des eigenen Betriebs, oben nur den Eintrag
       des eigenen Tarifs. Ohne sie rechnete die Betriebsseite mit der
       ersten Stufe ohne Vereinbarung und zeigte einen falschen Monatspreis.
       Schreiben bleibt beim Betreiber: Vertragsfelder und die oberste Ebene
       kommen beim Speichern immer aus dem gespeicherten Stand. Die Planung
       hat billing.view nicht und bekommt nichts davon. */
    if (eigenerV && aus.mandanten && darf(rolle, "billing.view")) {
      for (const feld of PREISGRUNDLAGE) if (hat(eigenerV, feld))
        aus.mandanten[0][feld] = feld === "preisgestaltung" ? preisgestaltungFuerKunde(eigenerV[feld]) : eigenerV[feld];
      /* W85 F2 (dunkel): der Tarifverlauf, damit die Preisanzeige den Tarif des Monats rechnet — nur lesend. */
      if (tarifwechselAn() && hat(eigenerV, TARIF_VERLAUF_FELD)) aus.mandanten[0][TARIF_VERLAUF_FELD] = eigenerV[TARIF_VERLAUF_FELD];
      /* W14 I-1: die Tarifkopie (bestand.tarife) geht nicht mehr mit — der Preis kommt seit der Preisquelle
         (server/lib/preise.mjs, Version des Vertrags) nicht mehr aus ihr; der Leseweg war tot. */
    }
    /* W189 (F31 b, dunkel hinter CENTRIC_PLAN_NACHTRAG): das Nachtragsprotokoll (lib/plan-nachtrag.mjs NACHTRAG_FELD) nur
       lesend und nur für Rollen, die planen (org.edit oder pattern.edit); geschrieben wird es nur vom Server. */
    if (eigenerV && aus.mandanten && planNachtragAn() && hat(eigenerV, "planNachtraege")
      && (darf(rolle, "org.edit") || darf(rolle, "pattern.edit")))
      aus.mandanten[0].planNachtraege = eigenerV.planNachtraege;
    return aus;
  }

  /* Jede bekannte Rolle hat oben ihre ausdrückliche Sicht. Hier stand bis
     Commit D1d ein Rückfall auf eine Kopie des Bestands mit dem eigenen
     Betrieb im Rohzustand — erreichbar nur für eine Rolle, die es nicht
     gibt. Was keine Sicht hat, bekommt nichts. */
  return null;
}

/** Die Personen eines Betriebs in der Sicht der Schichtverantwortung. */
function schichtSichtKontext(m, sitzung) {
  const ich = (Array.isArray(m.personen) ? m.personen : []).find((p) => p && String(p.id) === String(sitzung.person));
  return schichtKontext(m, sitzung, eigeneEinheit(m, ich), heuteBerlin());
}

/**
 * Die Rückfüllung. Die Schichtverantwortung liest Personen gekürzt und
 * schreibt diese gekürzte Fassung zurück. Ohne Rückfüllung sähe jedes
 * Speichern aus wie das Löschen aller verborgenen Felder — und bekäme 403.
 *
 * Je Person: Was die Sicht zeigt und unverändert zurückkommt, wird durch
 * den gespeicherten Wert ersetzt; was sie verbirgt und nicht mitkommt,
 * kommt aus dem gespeicherten Stand. Alles andere — eine Änderung an einem
 * sichtbaren Feld, ein mitgeschicktes verborgenes Feld — bleibt, wie es
 * kam, und einheitZusammen entscheidet darüber wie bisher.
 */
export function personenRueckfuellen(altM, neuM, sitzung) {
  if (!altM || !neuM || !Array.isArray(neuM.personen)) return neuM;
  const ctx = schichtSichtKontext(altM, sitzung);
  const gespeichert = new Map((Array.isArray(altM.personen) ? altM.personen : [])
    .filter(Boolean).map((p) => [String(p.id), p]));
  const gleichWert = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const personen = neuM.personen.map((n) => {
    const s = n && gespeichert.get(String(n.id));
    if (!s || typeof n !== "object") return n;
    const v = schichtPersonSicht(s, ctx);
    const aus = {};
    for (const k of new Set([...Object.keys(s), ...Object.keys(v), ...Object.keys(n)])) {
      const hatN = Object.prototype.hasOwnProperty.call(n, k);
      const hatS = Object.prototype.hasOwnProperty.call(s, k);
      if (Object.prototype.hasOwnProperty.call(v, k)) {
        if (hatN && gleichWert(n[k], v[k])) { if (hatS) aus[k] = s[k]; }
        else if (hatN) aus[k] = n[k];
        /* sichtbar, aber nicht mehr mitgeschickt: gelöscht — einheitZusammen urteilt */
      } else if (hatN) aus[k] = n[k];
      else if (hatS) aus[k] = s[k];
    }
    return aus;
  });
  return { ...neuM, personen };
}

/* Die Rückfüllung der Sammlungen (Commit 1e.2) — dieselbe Regel wie für
   Personen, je Eintrag: Was die Sicht zeigt und unverändert zurückkommt,
   wird durch den gespeicherten Eintrag ersetzt; was sie verbirgt und nicht
   mitkommt, kommt aus dem gespeicherten Stand. Neue Einträge, geänderte
   und mitgeschickte verborgene bleiben, wie sie kamen — darüber urteilt
   einheitZusammen. Listen ohne Kennung am Eintrag werden als Ganzes
   verglichen. */
/** Schlüsselreihenfolge-unabhängige JSON-Serialisierung mit identischer Semantik zu `JSON.stringify`
 *  (lässt `undefined`/Funktionen/Symbole in Objekten weg, bildet sie in Arrays auf `null` ab, behandelt
 *  `NaN`/`Infinity`/`-0` und `.toJSON()` wie `JSON.stringify`). */
function kanonischJson(wert, gesehen = new Set()) {
  let v = wert;
  if (v && typeof v === "object" && typeof v.toJSON === "function") v = v.toJSON();
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (v instanceof Number || v instanceof String || v instanceof Boolean) return JSON.stringify(v);
  if (gesehen.has(v)) throw new TypeError("Zyklische Struktur in gleichJson.");
  gesehen.add(v);
  try {
    if (Array.isArray(v)) {
      const teile = new Array(v.length);
      for (let i = 0; i < v.length; i++) {
        const s = kanonischJson(v[i], gesehen);
        teile[i] = s === undefined ? "null" : s;
      }
      return `[${teile.join(",")}]`;
    }
    const teile = [];
    for (const k of Object.keys(v).sort()) {
      const s = kanonischJson(v[k], gesehen);
      if (s !== undefined) teile.push(`${JSON.stringify(k)}:${s}`);
    }
    return `{${teile.join(",")}}`;
  } finally {
    gesehen.delete(v);
  }
}
const gleichJson = (a, b) => kanonischJson(a) === kanonischJson(b);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
/** W14-C: Löschschutz für Standorte — kein letzter Standort, kein Standort mit Einheiten (ohne standortId zählt der erste Standort). */
function standortLoeschSchutz(neuM, altM) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.standorte) || !istObjekt(altM) || !Array.isArray(altM.standorte) || !altM.standorte.length) return {};
  const alt = altM.standorte.filter(istObjekt);
  if (!alt.length) return {};
  const neu = neuM.standorte.filter(istObjekt);
  const bleibt = new Set(neu.map((s) => String(s.id)));
  const entfernt = alt.filter((s) => !bleibt.has(String(s.id)));
  if (!entfernt.length) return {};
  if (!neu.length) return { grund: "Der Betrieb braucht mindestens einen Standort." };
  const einheiten = Array.isArray(neuM.einheiten) ? neuM.einheiten : Array.isArray(altM.einheiten) ? altM.einheiten : [];
  const ersterAlt = String(alt[0].id);
  for (const st of entfernt) {
    const id = String(st.id);
    const n = einheiten.filter((e) => istObjekt(e) && String(e.standortId || ersterAlt) === id).length;
    if (n) return { grund: `Standort ${String(st.name || st.id).slice(0, 60)}: ${n === 1 ? "Eine Einheit ist" : `${n} Einheiten sind`} ihm zugeordnet — erst umhängen oder entfernen.` };
  }
  return {};
}
const hat = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const setzeEigen = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });

/* Reine Client-Sperren geschlossen (E-2 Nachtrag, 2026-12-03; pruefungen/client-sperren-server.test.js): Die Oberfläche gibt
   Zuschlagsregeln (abrechnungsdaten.jsx), die Einstufung der Einheiten für PpUG/PPP-RL (untergrenzen.jsx, therapieminuten.jsx)
   und den Qualifikationskatalog (R-02) nur mit org.edit frei. Ohne org.edit (W14 L-3): eine echte Änderung → 403 wie bei den
   Dienstarten (orgFelderGeaendert; die Oberfläche folgt einer Betriebsmatrix, der Server der statischen — still zurückstellen
   hieße „gespeichert“ ohne Wirkung); fehlt das Feld, bleibt der gespeicherte Stand (orgFelderAusGespeichert). */
const EINHEIT_ORGFELDER = Object.freeze(["ppugvBereich", "pppBereich", "pppArt"]);
/* W13B: stabiler Code, damit daten.mjs bei veraltetem ETag (OL hat Stammdaten parallel geändert) 409 konflikt statt 403 liefert. */
export const ORG_FELD_GESCHUETZT_CODE = "ORG_FELD_GESCHUETZT";
/* W13B: Betriebs- und Organisationsfelder, die ausschließlich mit org.edit geändert werden dürfen (nie über PL).
   Hinweis: `ruhezeit` bleibt aus Kompatibilität zu pruefungen/w71-zuschlagsregeln.test.js:206 bewusst außen vor;
   `branche`/`einheitLabel` nutzt der PL-Einrichtungsassistent (src/ansichten/assistent2.jsx), `rollennamen` nennt src/App.jsx:841. */
const EINSTELLUNGEN_ORGFELDER = Object.freeze([
  "aufbewahrung", "ausfallkette", "sollWochenstunden", "nachtVon", "nachtBis",
  "maxFolge", "maxNachtFolge", "ausgleichGrenze", "ausgleichWochen",
  "kontoGrenzeHart", "feiertagsregel", "maxUrlaubJeEinheit",
  "kleingruppeK", "urlaubsregeln", "s34a", "tarifbindung",
]);
/** Grund der Absage, wenn die Übermittlung org.edit-geschützte Betriebsfelder ändert; sonst null.
 *  @param {any} altM @param {any} neuM @returns {string | null} */
export function orgFelderGeaendert(altM, neuM) {
  if (!neuM || typeof neuM !== "object") return null;
  if (hat(neuM, "matrix") && !gleichJson(neuM.matrix, altM && hat(altM, "matrix") ? altM.matrix : undefined))
    return "Die Rechtetabelle ändert nur die Leitung (org.edit).";
  if (hat(neuM, "name") && !gleichJson(neuM.name, altM && hat(altM, "name") ? altM.name : undefined))
    return "Den Betriebsnamen ändert nur die Leitung (org.edit).";
  if (hat(neuM, "bundesland") && !gleichJson(neuM.bundesland, altM && hat(altM, "bundesland") ? altM.bundesland : undefined))
    return "Das Bundesland des Betriebs ändert nur die Leitung (org.edit).";
  if (hat(neuM, "einstellungen") && neuM.einstellungen !== undefined && !istObjekt(neuM.einstellungen)) {
    return "Diese Betriebseinstellung ändert nur die Leitung (org.edit).";
  }
  if (istObjekt(neuM.einstellungen)) {
    const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
    for (const f of EINSTELLUNGEN_ORGFELDER) {
      if (hat(neuM.einstellungen, f) && !gleichJson(neuM.einstellungen[f], hat(altE, f) ? altE[f] : undefined))
        return "Diese Betriebseinstellung ändert nur die Leitung (org.edit).";
    }
  }
  if (hat(neuM, "zuschlaege") && !gleichJson(neuM.zuschlaege, altM && hat(altM, "zuschlaege") ? altM.zuschlaege : undefined))
    return "Zuschlagsregeln ändert nur die Leitung (org.edit).";
  if (hat(neuM, "qualifikationen") && !gleichJson(neuM.qualifikationen, altM && hat(altM, "qualifikationen") ? altM.qualifikationen : undefined))
    return "Den Qualifikationskatalog ändert nur die Leitung (org.edit).";
  if (Array.isArray(neuM.einheiten)) {
    const alt = new Map((altM && Array.isArray(altM.einheiten) ? altM.einheiten : []).filter(istObjekt).map((e) => [String(e.id), e]));
    for (const e of neuM.einheiten) {
      if (!istObjekt(e)) continue;
      const vorher = alt.get(String(e.id));
      if (EINHEIT_ORGFELDER.some((f) => hat(e, f) && !gleichJson(e[f], vorher && hat(vorher, f) ? vorher[f] : undefined)))
        return "Die Einstufung einer Einheit (PpUG/PPP-RL) ändert nur die Leitung (org.edit).";
    }
  }
  return null;
}
/**
 * Aufbewahrungsfristen (W14 M-1 zu W9-Lohn 1): Plandaten-, Stammdaten-, Gründe- und Lohnunterlagenfrist setzt nur org.edit.
 * Ohne org.edit kommt `aufbewahrung` immer aus dem gespeicherten Stand — gesetzt, verändert oder gelöscht: wirkungslos.
 * Gilt für jeden Weg über zusammenfuehren (PUT voll, Teilweg, Import).
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb
 */
export function aufbewahrungAusGespeichert(altM, neuM) {
  if (!istObjekt(neuM)) return neuM;
  const aus = { ...neuM };
  if (istObjekt(altM) && hat(altM, "aufbewahrung")) aus.aufbewahrung = altM.aufbewahrung; else delete aus.aufbewahrung;
  return aus;
}
/**
 * EXT-SEC-LOCK: Prüft, ob die Sitzung als Betreiber oder verifizierter Einrichtungsinhaber
 * (`altM.inhaberId === s.person` oder — ohne gesetztes `inhaberId` — serverseitig übergebene `erstleitungPersonId`)
 * handelt. Eine bloße Leitungsrolle ohne Verifikation genügt nicht (fail-closed).
 * @param {any} altM gespeicherter Betrieb
 * @param {any} sitzung
 * @param {string | null | undefined} [erstleitungPersonId]
 */
function istVerifizierterInhaber(altM, sitzung, erstleitungPersonId = null) {
  if (!sitzung || typeof sitzung.rolle !== "string") return false;
  if (sitzung.rolle === "betreiber") return true;
  if (sitzung.rolle !== "leitung" || !istObjekt(altM)) return false;
  const personId = sitzung.person !== null && sitzung.person !== undefined && sitzung.person !== ""
    ? String(sitzung.person) : null;
  if (!personId) return false;
  const inhaberId = typeof altM.inhaberId === "string" && altM.inhaberId.trim() !== ""
    ? altM.inhaberId.trim() : null;
  if (inhaberId) return personId === inhaberId;
  return typeof erstleitungPersonId === "string" && erstleitungPersonId.trim() !== ""
    && personId === erstleitungPersonId.trim();
}
/**
 * EXT-SEC-LOCK: `personen[].einrichtungsvollmacht` bleibt für Nicht-Inhaber (und unverified `leitung`) immer auf dem
 * gespeicherten Stand (fehlt es dort, wird es entfernt). Nur `betreiber` oder verifizierte Inhaber (`altM.inhaberId === s.person`
 * bzw. serverseitig übergebene `erstleitungPersonId` ohne `inhaberId`) dürfen es als Booleschen Wert setzen oder per `null` entfernen.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM Betrieb nach vollRueckfuellen
 * @param {any} rohM übermittelter Betrieb vor vollRueckfuellen
 * @param {any} sitzung
 * @param {{ erstleitungPersonId?: string | null }} [optionen]
 */
export function einrichtungsvollmachtAusGespeichert(altM, neuM, rohM, sitzung, optionen = {}) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.personen)) return neuM;
  const darfSetzen = istVerifizierterInhaber(altM, sitzung, optionen.erstleitungPersonId);
  if (istObjekt(altM) && altM.personen === neuM.personen) {
    const f = personenFakten(altM.personen);
    if (f && f.eindeutig && (!darfSetzen || (istObjekt(rohM)
      && (rohM.personen === altM.personen || (() => {
        const q = sichtPersonenQuelle(rohM.personen);
        return !!(sitzung && q && q.quelle === altM.personen
          && q.rolleTag === (siehtLeitungsfelder(sitzung.rolle) ? "L" : "P")
          && q.ichTag === ichTag(sitzung.person));
      })())
      && !f.hatEinrichtungsvollmachtUngueltig))) {
      return neuM;
    }
  }
  const altP = new Map((istObjekt(altM) && Array.isArray(altM.personen) ? altM.personen : [])
    .filter(istObjekt).map((p) => [String(p.id), p]));
  const rohP = darfSetzen ? new Map((istObjekt(rohM) && Array.isArray(rohM.personen) ? rohM.personen : [])
    .filter(istObjekt).map((p) => [String(p.id), p])) : null;
  let geaendert = false;
  const personen = neuM.personen.map((p) => {
    if (!istObjekt(p)) return p;
    const alt = altP.get(String(p.id));
    const hatAlt = !!alt && hat(alt, "einrichtungsvollmacht");
    if (darfSetzen && rohP) {
      const roh = rohP.get(String(p.id));
      if (roh && hat(roh, "einrichtungsvollmacht")) {
        if (roh.einrichtungsvollmacht === true || roh.einrichtungsvollmacht === false) {
          if (!hat(p, "einrichtungsvollmacht") || p.einrichtungsvollmacht !== roh.einrichtungsvollmacht) {
            geaendert = true;
            return { ...p, einrichtungsvollmacht: roh.einrichtungsvollmacht };
          }
          return p;
        }
        if (roh.einrichtungsvollmacht === null || roh.einrichtungsvollmacht === undefined) {
          if (hat(p, "einrichtungsvollmacht")) {
            geaendert = true;
            const { einrichtungsvollmacht: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
            return rest;
          }
          return p;
        }
      }
    }
    if (hatAlt) {
      if (hat(p, "einrichtungsvollmacht") && gleichJson(p.einrichtungsvollmacht, alt.einrichtungsvollmacht)) return p;
      geaendert = true;
      return { ...p, einrichtungsvollmacht: alt.einrichtungsvollmacht };
    }
    if (!hat(p, "einrichtungsvollmacht")) return p;
    geaendert = true;
    const { einrichtungsvollmacht: _weg, ...rest } = p; // eslint-disable-line no-unused-vars
    return rest;
  });
  return geaendert ? { ...neuM, personen } : neuM;
}
/** W9-Lohn 4: `zuschlagsbasis` immer aus dem gespeicherten Stand (eigener Serverweg mit Verlauf). */
export function zuschlagsbasisAusGespeichert(altM, neuM) {
  if (!istObjekt(neuM)) return neuM;
  const aus = { ...neuM };
  if (istObjekt(altM) && hat(altM, "zuschlagsbasis")) aus.zuschlagsbasis = altM.zuschlagsbasis; else delete aus.zuschlagsbasis;
  return aus;
}
/** @param {any} altM @param {any} neuM @returns {any} */
export function orgFelderAusGespeichert(altM, neuM) {
  if (!neuM || typeof neuM !== "object") return neuM;
  const aus = { ...neuM };
  for (const f of ["matrix", "name", "bundesland", "zuschlaege", "qualifikationen"]) {
    if (altM && hat(altM, f)) aus[f] = altM[f]; else delete aus[f];
  }
  const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  if (istObjekt(neuM.einstellungen)) {
    const e = { ...neuM.einstellungen };
    for (const f of EINSTELLUNGEN_ORGFELDER) {
      if (hat(altE, f)) e[f] = altE[f]; else delete e[f];
    }
    aus.einstellungen = e;
  } else if (hat(neuM, "einstellungen") && neuM.einstellungen !== undefined) {
    aus.einstellungen = { ...altE };
  }
  if (Array.isArray(neuM.einheiten)) {
    const alt = new Map((altM && Array.isArray(altM.einheiten) ? altM.einheiten : []).filter((e) => e && typeof e === "object").map((e) => [String(e.id), e]));
    aus.einheiten = neuM.einheiten.map((e) => {
      if (!e || typeof e !== "object") return e;
      const vorher = alt.get(String(e.id));
      const neu = { ...e };
      for (const f of EINHEIT_ORGFELDER) { if (vorher && hat(vorher, f)) neu[f] = vorher[f]; else delete neu[f]; }
      return neu;
    });
  }
  return aus;
}

/* Entwurfsmodell (WP-23 Option C, P18; Review W6b M-1 zu P18-1): Die Marke einstellungen.entwurfsmodell setzt nur der
   Migrationsweg (P18-11) — nie ein Client. Bei jedem Client-Schreiben kommt sie aus dem gespeicherten Stand (gesetzt,
   verändert oder gelöscht: wirkungslos); ein neuer Betrieb oder Raum bringt sie nicht mit, ebenso wenig die Serverfelder
   des Modells. Ohne diese Regel wäre mit dem Schalter an jeder Betrieb aktiv, in dem jemand die Marke gesetzt hatte. */
export const ENTWURFSMODELL_SERVERFELDER = Object.freeze(["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"]);
const ENTWURFSMODELL_MARKE = "entwurfsmodell";
/** @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb */
export function entwurfsmodellAusGespeichert(altM, neuM) {
  if (!istObjekt(neuM) || !istObjekt(neuM.einstellungen)) return neuM;
  const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  /* A-4: der Mitbestimmungsnachweis ebenso — nur über POST /api/mitbestimmungsnachweis (entwurfsmodell-aktivierung.mjs). */
  for (const f of [ENTWURFSMODELL_MARKE, "mitbestimmungsnachweis"]) {
    if (hat(altE, f)) e[f] = altE[f];
    else delete e[f];
  }
  /* E7.3: einsatzAuswertung ebenso — nur über POST /api/einsatzauswertung-aktivierung (PB-37-Analog). */
  if (hat(altE, "einsatzAuswertung")) e.einsatzAuswertung = altE.einsatzAuswertung;
  else delete e.einsatzAuswertung;
  return { ...neuM, einstellungen: e };
}
/**
 * Schreibsperre im Vollpfad (P18-10a, mit der Lesesicht): Über PUT /api/bestand kommen die Serverfelder des
 * Entwurfsmodells für jede schreibende Rolle aus dem gespeicherten Stand — mitgeschickt (auch die gekürzte Kopie aus der
 * Sicht der Schichtverantwortung), verändert oder weggelassen: wirkungslos. Muster `krankmeldungen`.
 * @param {any} altM gespeicherter Betrieb @param {any} neuM übermittelter Betrieb
 */
export function entwurfsfelderAusGespeichert(altM, neuM) {
  if (!istObjekt(neuM)) return neuM;
  const aus = { ...neuM };
  for (const f of ENTWURFSMODELL_SERVERFELDER) {
    if (istObjekt(altM) && hat(altM, f) && altM[f] !== undefined) aus[f] = altM[f]; else delete aus[f];
  }
  return aus;
}
/** Neuer Betrieb, neuer Raum: ohne Marke und ohne Serverfelder des Entwurfsmodells. @param {any} m */
export function entwurfsmodellVerwerfen(m) {
  if (!istObjekt(m)) return m;
  const aus = { ...m };
  for (const f of ENTWURFSMODELL_SERVERFELDER) delete aus[f];
  if (istObjekt(aus.einstellungen) && (hat(aus.einstellungen, ENTWURFSMODELL_MARKE) || hat(aus.einstellungen, "mitbestimmungsnachweis") || hat(aus.einstellungen, "einsatzAuswertung"))) {
    const { [ENTWURFSMODELL_MARKE]: _weg, mitbestimmungsnachweis: _mw, einsatzAuswertung: _ea, ...rest } = aus.einstellungen; // eslint-disable-line no-unused-vars
    aus.einstellungen = rest;
  }
  return aus;
}
/* Ein einzelner Eintrag, den die Sicht gekürzt hat und der verändert
   zurückkommt: der gespeicherte Eintrag, darauf nur die sichtbar geänderten
   Felder (und mitgeschickte verborgene, über die einheitZusammen urteilt).
   Die Meldungen auf ein Tauschgesuch zeigt die Sicht maskiert
   („verborgen-0"); zurück gehen die gespeicherten, die eigene dazu oder weg. */
function eintragRueckfuellen(a, n, v, ich) {
  if (!istObjekt(a) || !istObjekt(n) || !istObjekt(v)) return n;
  const aus = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(n)])) {
    /* Bewerbungen haben keine eigene Kennung — zusammengeführt wird über die
       personId (Commit C1): Was die Sicht verbarg, bleibt aus dem gespeicherten
       Stand; die sichtbaren kommen aus der Übermittlung. Ob eine Änderung daran
       zulässig ist, entscheidet danach einheitZusammen. */
    if (k === "bewerbungen" && Array.isArray(a[k]) && Array.isArray(n[k]) && Array.isArray(v[k])) {
      if (gleichJson(n[k], v[k])) { aus[k] = a[k]; continue; }
      const sichtbar = new Set(v[k].filter(istObjekt).map((b) => String(b.personId)));
      aus[k] = [...a[k].filter((b) => !istObjekt(b) || !sichtbar.has(String(b.personId))), ...n[k]];
      continue;
    }
    if (k === "interessenten" && Array.isArray(a[k]) && Array.isArray(n[k]) && Array.isArray(v[k])) {
      const ichDabei = n[k].some((x) => String(x) === String(ich));
      aus[k] = [...a[k].filter((x) => String(x) !== String(ich)), ...(ichDabei ? [ich] : [])];
      if (gleichJson(aus[k].map(String).sort(), a[k].map(String).sort())) aus[k] = a[k];
      continue;
    }
    if (hat(v, k)) {
      if (hat(n, k)) aus[k] = gleichJson(n[k], v[k]) && hat(a, k) ? a[k] : n[k];
    } else if (hat(n, k)) aus[k] = n[k];
    else if (hat(a, k)) aus[k] = a[k];
  }
  return aus;
}
function listeRueckfuellen(alt, neu, sicht, ich) {
  const kennung = (e) => (e && typeof e === "object" && (typeof e.id === "string" || typeof e.id === "number") ? String(e.id) : null);
  if (!alt.every((e) => kennung(e) !== null) || !sicht.every((e) => kennung(e) !== null))
    return gleichJson(neu, sicht) ? alt : neu;
  const sichtNach = new Map(sicht.map((e) => [kennung(e), e]));
  const neuNach = new Map(neu.filter((e) => kennung(e) !== null).map((e) => [kennung(e), e]));
  const altIds = new Set(alt.map(kennung));
  const neue = neu.filter((e) => kennung(e) === null || !altIds.has(kennung(e)));
  const aus = [];
  for (const a of alt) {
    const id = kennung(a);
    if (neuNach.has(id)) {
      const n = neuNach.get(id);
      const v = sichtNach.get(id);
      aus.push(v === undefined ? n : gleichJson(n, v) ? a : eintragRueckfuellen(a, n, v, ich));
    } else if (!sichtNach.has(id)) aus.push(a);               // verborgen: bleibt
    /* sichtbar, aber nicht mehr mitgeschickt: gelöscht — einheitZusammen urteilt */
  }
  return [...neue, ...aus];
}
function objektRueckfuellen(alt, neu, sicht, ich) {
  const aus = {};
  for (const k of new Set([...Object.keys(alt), ...Object.keys(neu)])) {
    /* Listen je Schlüssel (notizen „tag|…", Commit C3): Einträge wie bei
       Listen zusammenführen — sonst ginge mit einem sichtbaren Eintrag eines
       Tages jeder verborgene desselben Tages verloren. Ein ganz verborgener
       Schlüssel zählt als leere Sicht. */
    if (hat(neu, k) && hat(alt, k) && Array.isArray(alt[k]) && Array.isArray(neu[k])
        && (!hat(sicht, k) || Array.isArray(sicht[k]))) {
      setzeEigen(aus, k, listeRueckfuellen(alt[k], neu[k], hat(sicht, k) ? sicht[k] : [], ich));
      continue;
    }
    if (hat(neu, k)) setzeEigen(aus, k, !hat(sicht, k) || !hat(alt, k) ? neu[k]
      : gleichJson(neu[k], sicht[k]) ? alt[k] : eintragRueckfuellen(alt[k], neu[k], sicht[k], ich));
    else if (hat(alt, k) && !hat(sicht, k)) setzeEigen(aus, k, alt[k]);
  }
  return aus;
}
/** Rückfüllung des ganzen Betriebs der Schichtverantwortung. */
export function schichtRueckfuellen(altM, neuM, sitzung, sichtVorab = null) {
  if (!altM || !neuM || typeof neuM !== "object") return neuM;
  /* sichtVorab: dieselbe Sicht, schon berechnet (schichtVerborgenAlsUnbekannt) — einmal je Speichern. */
  const sichtCtx = schichtSichtKontext(altM, sitzung);
  const sicht = sichtVorab || betriebSichtSchicht(altM, sichtCtx);
  const rotationCtx = { ...sichtCtx, personen: new Map((altM.personen || []).filter(Boolean).map((p) => [String(p.id), p])) };
  const mitPersonen = personenRueckfuellen(altM, neuM, sitzung);
  const aus = {};
  for (const feld of new Set([...Object.keys(altM), ...Object.keys(neuM)])) {
    if (feld === "personen") { if (hat(mitPersonen, feld)) aus[feld] = mitPersonen[feld]; continue; }
    /* Vertrag und Betreiberstamm: immer der gespeicherte Stand (1e.2a) —
       mitgeschickt wirkungslos, wie bei allen Rollen außer dem Betreiber. */
    if (VERTRAGSFELDER.includes(feld) || BETREIBERSTAMM.includes(feld)) { if (hat(altM, feld)) aus[feld] = altM[feld]; continue; }
    const a = altM[feld], v = sicht[feld];
    /* Gekürzte Betriebsmittel (B-A2) und Rotationseinträge (RO-3): verworfen wird außerhalb der Sicht bzw.
       eine veraltete Tageskopie nach Mitternacht auf den gespeicherten Stand zurückgeführt. */
    const n = feld === "betriebsmittel" ? betriebsmittelGekuerzt(a, neuM[feld])
      : feld === "rotationen" ? rotationSchichtGekuerzt(a, neuM[feld], rotationCtx)
        : neuM[feld];
    /* nicht mitgeschickt: verborgen, gekürzt oder weggelassen — der gespeicherte Stand */
    if (!hat(neuM, feld)) { if (hat(altM, feld)) aus[feld] = a; continue; }
    if (!hat(sicht, feld)) { aus[feld] = n; continue; }        // verborgenes Feld mitgeschickt
    if (Array.isArray(a) && Array.isArray(v) && Array.isArray(n)) aus[feld] = listeRueckfuellen(a, n, v, sitzung.person);
    else if (istObjekt(a) && istObjekt(v) && istObjekt(n)) aus[feld] = objektRueckfuellen(a, n, v, sitzung.person);
    else aus[feld] = gleichJson(n, v) ? a : n;
  }
  return aus;
}

/* --------------------------------------------------------------------------
   SICHTREGEL IM SCHREIBWEG DER SCHICHTVERANTWORTUNG (Folgepaket zu #361: N1 und Existenzorakel)

   Bis hierher beurteilte einheitZusammen einen mitgeschickten Eintrag mit der Kennung eines gespeicherten als
   „bestehend" — auch wenn die Lesesicht (sicht.mjs, betriebSichtSchicht) ihn der Schichtverantwortung gar nicht
   zeigt. Folgen: 403 „Bestehende Einträge sind nicht änderbar" (einspruenge, nachrichten, notrufe, dienstbuch,
   uebergaben, aenderungen, protokoll, Tagesnotizen) oder „… umschreiben" (anfragen) gegen 200 oder einen anderen
   Text bei einer unbekannten Kennung — ein Existenzorakel. Und weil die Bereichsregel im Schreibweg (imBereich, am
   Tag) das Sichtfenster (−60/+90 Tage, umfangImZeitraum) nicht kennt, ließ sich ein verborgener Antrag einer
   längst versetzten Person mit erratenem Kern sogar entscheiden, ein verborgener Notruf quittieren (Review #361 N1).

   Jetzt EINE Regel aus derselben Quelle wie die Lesesicht: Was betriebSichtSchicht nicht ausliefert, ist für die
   Schichtverantwortung unbekannt. Ein mitgeschickter Eintrag mit der Kennung eines verborgenen gespeicherten (und
   anderem Inhalt) bekommt vor jedem kennungsabhängigen Schritt eine neue, unbekannte Kennung — er wird genau so
   beurteilt wie ein Eintrag mit einer Kennung, die es nicht gibt (dieselbe Antwort, derselbe Text). Besteht er,
   wird er danach still übergangen (platzhalterEntfernen): Der verborgene Eintrag bleibt byte-gleich, angelegt wird
   nichts. Sichtbare Einträge und neue Einträge mit unbekannter Kennung laufen unverändert.

   Die neue Kennung behält den Anfang der alten (Muster wie „n-notruf-…" in mitteilungen.mjs, nurVomServer) und ist
   immer gültig (kennungGueltig) — so hängt auch keine Prüfung am Wert der Kennung anders als bei einer unbekannten.
   Ein unverändert mitgeschickter verborgener Eintrag bleibt, wie er ist (wer den ganzen Inhalt kennt, erfährt
   nichts; eine ältere Kopie aus der Zeit, als er noch sichtbar war, blockiert das Speichern nicht).
   -------------------------------------------------------------------------- */
/** Listen mit Kennung je Eintrag, die einheitZusammen Eintrag für Eintrag beurteilt. */
export const SV_KENNUNG_LISTEN = Object.freeze(["anfragen", "einspruenge", "wuensche", "nachrichten", "notrufe", "dienstbuch",
  "uebergaben", "aenderungen", "protokoll", "bestaetigungen"]);
/** Objekte aus Listen je Schlüssel („tag|…"), ebenso je Eintrag beurteilt. */
export const SV_KENNUNG_TAGESLISTEN = Object.freeze(["notizen"]);
const neuePlatzhalterKennung = (alt) => `${String(alt).slice(0, 50)}~${globalThis.crypto.randomUUID()}`;

/**
 * Verborgene Kennungen wie unbekannte (siehe oben). Rückgabe: der Betrieb mit umbenannten Einträgen und die
 * vergebenen Platzhalter je Feld (für platzhalterEntfernen); ohne Treffer der übermittelte Betrieb selbst.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb (vor jeder Rückfüllung)
 * @param {any} sitzung
 * @returns {{ mandant: any, platzhalter: null | Record<string, Set<string>>, sicht?: any }}
 */
export function schichtVerborgenAlsUnbekannt(altM, neuM, sitzung) {
  if (!istObjekt(altM) || !istObjekt(neuM)) return { mandant: neuM, platzhalter: null };
  const sicht = betriebSichtSchicht(altM, schichtSichtKontext(altM, sitzung));
  /** @type {Record<string, Set<string>>} */
  const platzhalter = {};
  const kennung = (e) => (istObjekt(e) && kennungGueltig(e.id) ? String(e.id) : null);
  /* Eine Liste: Einträge, deren Kennung gespeichert, aber nicht sichtbar ist und deren Inhalt sich unterscheidet. */
  const liste = (alt, neu, sichtL, schluessel) => {
    if (!Array.isArray(alt) || !Array.isArray(neu)) return neu;
    const sichtbar = new Set((Array.isArray(sichtL) ? sichtL : []).map(kennung).filter((k) => k !== null));
    const verborgen = new Map();
    for (const a of alt) {
      const k = kennung(a);
      if (k === null || sichtbar.has(k)) continue;
      if (!verborgen.has(k)) verborgen.set(k, []);
      verborgen.get(k).push(a);
    }
    if (!verborgen.size) return neu;
    const vergeben = new Map();
    let geaendert = false;
    const aus = neu.map((e) => {
      const k = kennung(e);
      if (k === null || !verborgen.has(k) || verborgen.get(k).some((a) => gleichJson(a, e))) return e;
      if (!vergeben.has(k)) vergeben.set(k, neuePlatzhalterKennung(k));
      geaendert = true;
      return { ...e, id: vergeben.get(k) };
    });
    if (!geaendert) return neu;
    if (!platzhalter[schluessel]) platzhalter[schluessel] = new Set();
    for (const p of vergeben.values()) platzhalter[schluessel].add(p);
    return aus;
  };
  let aus = neuM;
  for (const feld of SV_KENNUNG_LISTEN) {
    if (!hat(neuM, feld)) continue;
    const l = liste(altM[feld], neuM[feld], sicht[feld], feld);
    if (l !== neuM[feld]) aus = { ...aus, [feld]: l };
  }
  for (const feld of SV_KENNUNG_TAGESLISTEN) {
    const a = altM[feld], n = neuM[feld];
    if (!istObjekt(a) || !istObjekt(n)) continue;
    const s = istObjekt(sicht[feld]) ? sicht[feld] : {};
    let objekt = n;
    for (const k of Object.keys(n)) {
      if (!hat(a, k)) continue;
      const l = liste(a[k], n[k], hat(s, k) ? s[k] : [], `${feld}\u0000${k}`);
      if (l !== n[k]) objekt = { ...objekt, [k]: l };
    }
    if (objekt !== n) aus = { ...aus, [feld]: objekt };
  }
  return { mandant: aus, platzhalter: Object.keys(platzhalter).length ? platzhalter : null, sicht };
}

/** Die Einträge mit Platzhalter-Kennung wieder heraus — nach dem Urteil, vor allen Folgen (Mitteilungen, Fachprüfung). */
export function platzhalterEntfernen(mandant, platzhalter) {
  if (!platzhalter || !istObjekt(mandant)) return mandant;
  const weg = (l, ids) => (Array.isArray(l) ? l.filter((e) => !(istObjekt(e) && kennungGueltig(e.id) && ids.has(String(e.id)))) : l);
  let aus = mandant;
  for (const [schluessel, ids] of Object.entries(platzhalter)) {
    const [feld, k] = schluessel.split("\u0000");
    if (k === undefined) { if (hat(aus, feld)) aus = { ...aus, [feld]: weg(aus[feld], ids) }; continue; }
    if (istObjekt(aus[feld]) && hat(aus[feld], k)) aus = { ...aus, [feld]: { ...aus[feld], [k]: weg(aus[feld][k], ids) } };
  }
  return aus;
}

/* --------------------------------------------------------------------------
   FEHLEND HEISST NICHT LEER (H-2, Review W10 zu E-11; W13: generisch für den Vollweg)

   Bis hierher übernahm der volle PUT (Planung, Leitung, Kundenrolle; ebenso Teilweg und Import, dieselbe Kette) den
   Betrieb im Ganzen: Ein sichtbares Feld, das in der Übermittlung ganz fehlte, war danach gelöscht — `abweichungen`,
   `uebergaben`, `dienstbuch`, `bestaetigungen` und jedes andere. Jetzt gilt für JEDES gespeicherte Feld des Betriebs:
   fehlt es, bleibt der gespeicherte Stand. Löschen geht nur ausdrücklich (leerer Wert, wo das Feld ihn erlaubt) oder
   über die eigenen Wege. Kein Client lässt heute ein Feld weg, um es zu löschen (geprüft: src/, auch teilkonflikt.js
   aufloesen — dort fehlt ein Kernfeld nur, wenn es auch im gespeicherten Stand fehlt).

   Ausnahmen (begründet):
   - Löschlauf (optionen.loeschlauf, POST /api/loeschlauf): entfernt nach Frist, die Regel greift dort nicht.
   - Anonymisierung und Datenschutzlauf: eigene Serverwege (datenschutzlauf.mjs, aufbewahrung.mjs), nicht über diese Kette.
   - Wiederherstellen: eigener Weg (sicherungen.mjs betriebWiederherstellen), nicht über diese Kette.

   Die Felder, die nur wachsen, behalten zusätzlich ihre strengere Regel (WACHSENDE_FELDER): Übergaben (E-11,
   uebergabenVoll), Bestätigungsprotokoll (bestaetigungenZusammen), Planänderungen und Protokoll (nur vom Server).
   -------------------------------------------------------------------------- */
export const WACHSENDE_FELDER = Object.freeze(["uebergaben", "dienstbuch", "bestaetigungen", "aenderungen", "protokoll"]);
/** Nie aus dem gespeicherten Stand ergänzt: Angaben, die nur als Teil der Anfrage gelten (W13 zu aebd42e8) — ein
    gespeicherter Altstand von `moduldatenAusnahme` würde sonst bei jedem vollen Speichern wieder als Angabe gelten. */
export const NIE_AUS_GESPEICHERT = Object.freeze(["moduldatenAusnahme"]);
/** Jedes gespeicherte Feld, das in der Übermittlung ganz fehlt, kommt aus dem gespeicherten Stand — in der gespeicherten
    Reihenfolge der Felder (wie vollRueckfuellen: eine bloß andere Reihenfolge wäre für die Monatsscherben eine Änderung). */
export function fehlendeFelderAusGespeichert(altM, neuM) {
  if (!altM || typeof altM !== "object" || !neuM || typeof neuM !== "object" || Array.isArray(neuM)) return neuM;
  if (Object.keys(altM).every((f) => hat(neuM, f) || NIE_AUS_GESPEICHERT.includes(f))) return neuM;
  const aus = {};
  for (const [f, v] of Object.entries(altM)) {
    if (hat(neuM, f)) aus[f] = neuM[f];
    else if (!NIE_AUS_GESPEICHERT.includes(f)) aus[f] = v;
  }
  for (const [f, v] of Object.entries(neuM)) if (!hat(aus, f)) aus[f] = v;
  return aus;
}

/**
 * Rückfüllung für Planung, Leitung und Kundenrolle (Commit 1e.3). Ihr
 * Betrieb wird im Ganzen aus der Übermittlung übernommen; was die Sicht
 * verbirgt, fehlt darin. Verborgene Felder kommen deshalb immer aus dem
 * gespeicherten Stand — fehlend wie mitgeschickt (wirkungslos). Eine neue
 * Person bekommt verborgene Felder gar nicht erst.
 */
const VOLL_BETRIEB_SET = new Set(VOLL_BETRIEB);
const PERSONENFELDER_SET = new Set(PERSONENFELDER);
const VOLL_PERSON_SET = new Set(VOLL_PERSON);
const NUR_LEITUNG_FELDER_SET = new Set(NUR_LEITUNG_FELDER);

export function vollRueckfuellen(altM, neuM, sitzung) {
  if (!altM || !neuM || typeof neuM !== "object") return neuM;
  /* In der gespeicherten Reihenfolge der Felder — die Monatsscherben
     vergleichen Abdrücke, eine bloß andere Reihenfolge wäre eine Änderung. */
  const zusammenlegen = (alt, neu, sichtbar) => {
    const aus = {};
    if (alt) {
      const ksA = Object.keys(alt);
      for (let i = 0; i < ksA.length; i++) {
        const k = ksA[i];
        if (!sichtbar(k)) aus[k] = alt[k];
        else if (Object.prototype.hasOwnProperty.call(neu, k)) aus[k] = neu[k];
      }
    }
    const ksN = Object.keys(neu);
    for (let i = 0; i < ksN.length; i++) {
      const k = ksN[i];
      if (sichtbar(k) && !Object.prototype.hasOwnProperty.call(aus, k)) aus[k] = neu[k];
    }
    return aus;
  };
  const aus = zusammenlegen(altM, neuM, (k) => VOLL_BETRIEB_SET.has(k));
  if (Array.isArray(neuM.personen)) {
    const quelleInfo = Array.isArray(altM.personen) ? sichtPersonenQuelle(neuM.personen) : null;
    const gleicheSichtQuelle = !!(quelleInfo
      && quelleInfo.quelle === altM.personen
      && quelleInfo.rolleTag === (siehtLeitungsfelder(sitzung.rolle) ? "L" : "P")
      && quelleInfo.ichTag === ichTag(sitzung.person));
    if (altM.personen === neuM.personen || gleicheSichtQuelle) {
      aus.personen = altM.personen;
    } else {
      const gespeichert = new Map((Array.isArray(altM.personen) ? altM.personen : [])
        .filter(Boolean).map((p) => [String(p.id), p]));
      const leitung = siehtLeitungsfelder(sitzung.rolle);
      const ichStr = String(sitzung.person);
      const sichtbarEigen = (k) => (NUR_LEITUNG_FELDER_SET.has(k) ? leitung : PERSONENFELDER_SET.has(k) && (leitung || k !== JAHRESANSPRUCH_FELD));
      const sichtbarFremd = (k) => (NUR_LEITUNG_FELDER_SET.has(k) ? leitung : VOLL_PERSON_SET.has(k) && (leitung || k !== JAHRESANSPRUCH_FELD));
      let gleichListe = Array.isArray(altM.personen) && altM.personen.length === neuM.personen.length;
      const listeNeu = new Array(neuM.personen.length);
      for (let i = 0; i < neuM.personen.length; i++) {
        const n = neuM.personen[i];
        let ergebnis = n;
        if (n && typeof n === "object") {
          const pidStr = String(n.id);
          const altP = gespeichert.get(pidStr);
          ergebnis = n === altP ? altP : zusammenlegen(altP, n, pidStr === ichStr ? sichtbarEigen : sichtbarFremd);
        }
        listeNeu[i] = ergebnis;
        if (gleichListe && ergebnis !== altM.personen[i]) gleichListe = false;
      }
      aus.personen = gleichListe ? altM.personen : listeNeu;
    }
  }
  return aus;
}

/** Der gespeicherte Betrieb dieser Sitzung samt seiner Stelle — oder null,
    wenn es noch keinen gespeicherten Bestand gibt. Dieselbe Zuordnung wie
    eigenerMandant, damit Lesen und Schreiben denselben Betrieb meinen. */
export function gespeicherterBetrieb(gespeichert, sitzung) {
  if (!gespeichert || !Array.isArray(gespeichert.mandanten) || !gespeichert.mandanten.length) return null;
  /* W225: dieselbe Auflösung wie eigenerMandant (Kennung zuerst, kein Rückfall auf Stelle 0). Findet sich kein Betrieb,
     gibt es keinen Ort — der Aufrufer weist ab, statt in einen anderen Betrieb zu schreiben. */
  const ort = betriebsStelle(gespeichert, sitzung);
  if (!ort) return null;
  return { index: ort.index, betrieb: gespeichert.mandanten[ort.index] || {} };
}

/** Genau ein übermittelter Betrieb, und zwar der eigene. Sonst der Grund der Absage. */
function einzigerEigenerBetrieb(uebermittelt, id) {
  const liste = uebermittelt && uebermittelt.mandanten;
  const grund = "Über diesen Zugang lässt sich genau ein Betrieb schreiben — der eigene.";
  if (typeof id !== "string" || !id) return grund;
  if (!Array.isArray(liste) || liste.length !== 1) return grund;
  const m = liste[0];
  if (!m || typeof m !== "object" || m.id !== id) return grund;
  return null;
}

/* Der Betriebsschalter für die Geo-Prüfung beim Stempeln (E7). Schalten
   darf nur, wer org.edit hat (Leitung, Kundenrolle) — die Planung schreibt
   die übrigen Einstellungen, diesen Schalter nicht. Wann und von wem
   zuletzt eingeschaltet wurde, setzt der Server; mitgeschickte Werte zählen
   nicht. Fehlt der Schalter, gilt er als aus.

   Einschalten (aus → an) verlangt zusätzlich die ausdrückliche Bestätigung
   der betrieblichen Prüfung in derselben Anfrage: geoPruefungBestaetigt:
   true in den mitgeschickten Einstellungen. Das Merkmal wirkt nur für diese
   Anfrage und wird nie gespeichert. Ausschalten und „bleibt an" brauchen
   keine Bestätigung. Eine juristische Einwilligung ist das nicht — nur der
   technische Nachweis, dass die Leitung die Freigabe bestätigt hat. */
export const GEO_BESTAETIGUNG_TEXT = "Datenschutz und gegebenenfalls Mitbestimmung für diese Funktion wurden betrieblich geprüft.";
function geoSchalterZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const bestaetigt = e.geoPruefungBestaetigt === true;
  delete e.geoPruefungBestaetigt;                                   // nur für diese Anfrage
  for (const feld of GEO_SCHALTER) {
    if (Object.prototype.hasOwnProperty.call(altE, feld)) e[feld] = altE[feld];
    else delete e[feld];
  }
  const gewuenscht = neuM.einstellungen.geoPruefung === true;
  if (gewuenscht !== (altE.geoPruefung === true) && darf(rolle, "org.edit")) {
    if (gewuenscht && !bestaetigt)
      return { grund: `Die Standortprüfung lässt sich nur mit der Bestätigung einschalten: „${GEO_BESTAETIGUNG_TEXT}"` };
    e.geoPruefung = gewuenscht;
    if (gewuenscht) {
      e.geoPruefungAktiviertAm = new Date().toISOString();
      e.geoPruefungAktiviertVon = sitzung.person === undefined ? null : sitzung.person;
    }
  }
  /* Prüfmodus (WP-20): hinweis (Vorgabe) oder pflicht. Nur org.edit; „pflicht" verlangt dieselbe
     Bestätigung wie das Einschalten, mit dem Hinweis auf die Mitbestimmung. Wann und von wem setzt
     der Server. Abwesend oder null: bleibt, wie es ist. */
  const wunsch = neuM.einstellungen.geoModus;
  if (darf(rolle, "org.edit") && wunsch !== undefined && wunsch !== null) {
    if (wunsch !== "hinweis" && wunsch !== "pflicht")
      return { grund: "Der Prüfmodus der Standortprüfung muss „hinweis“ oder „pflicht“ sein." };
    if (wunsch !== (altE.geoModus === "pflicht" ? "pflicht" : "hinweis")) {
      if (wunsch === "pflicht" && !bestaetigt) return { grund: `Die verpflichtende Standortprüfung lässt sich nur mit der Bestätigung einstellen: „${GEO_MODUS_TEXT}"` };
      e.geoModus = wunsch;
      e.geoModusGeaendertAm = new Date().toISOString();
      e.geoModusGeaendertVon = sitzung.person === undefined ? null : sitzung.person;
    }
  }
  return { mandant: { ...neuM, einstellungen: e } };
}

/* Offline-Stempel vertrauen (WP-07, Review-Auflage A1): Mit dem Schalter
   gilt eine offline erfasste Zeit, die 15 Minuten oder später eingeht, als
   bestätigt (sonst zur Prüfung durch die Leitung). Er lockert eine
   Schutzprüfung — schalten darf nur org.edit (Leitung, Kundenrolle), Wann
   und Wer setzt der Server, mitgeschickte Werte zählen nicht. Vorgabe: aus. */
function offlineSchalterZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return neuM;
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  for (const feld of OFFLINE_SCHALTER) {
    if (Object.prototype.hasOwnProperty.call(altE, feld)) e[feld] = altE[feld];
    else delete e[feld];
  }
  const gewuenscht = neuM.einstellungen.offlineStempelVertrauen === true;
  if (gewuenscht !== (altE.offlineStempelVertrauen === true) && darf(rolle, "org.edit")) {
    e.offlineStempelVertrauen = gewuenscht;
    e.offlineStempelVertrauenAm = new Date().toISOString();
    e.offlineStempelVertrauenVon = sitzung.person === undefined ? null : sitzung.person;
  }
  return { ...neuM, einstellungen: e };
}

/* Kontobeginn des Stundenkontos (ANW-T01-1, stundenkonto-beginn.mjs): ab diesem Tag rechnet das Konto Soll und Ist; davor
   gibt es keins. Setzen und verschieben nur org.edit (Leitung, Kundenrolle); Wann und Wer setzt der Server, mitgeschickte
   Werte zählen nicht. Damit kein abgeschlossener Monat und kein exportierter Lohn anders dasteht als das Konto danach:
   alter und neuer Tag liegen nach dem letzten Monat mit Abschlussgeschichte (abgeschlossen, wiedergeöffnet, Lohnexport,
   Revision, Korrektur; Review F1). Plausibel (Review F5): höchstens zehn Jahre zurück, höchstens ein Jahr voraus.
   Entfernen nicht (es gälte wieder der 1. Januar). Ohne Recht oder ohne Änderung: der gespeicherte Stand.
   Protokoll mit altem und neuem Tag: kontobeginnProtokollZeilen (server/funktionen/daten.mjs). */
const KONTOBEGINN_FELDER = ["kontobeginn", "kontobeginnGeaendertAm", "kontobeginnGeaendertVon"];
export function kontobeginnZusammen(altM, neuM, sitzung, rolle, jetzt = new Date()) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  for (const feld of KONTOBEGINN_FELDER) {
    if (Object.prototype.hasOwnProperty.call(altE, feld)) e[feld] = altE[feld];
    else delete e[feld];
  }
  const alt = istKalendertag(altE.kontobeginn) ? altE.kontobeginn : null;
  const wunsch = Object.prototype.hasOwnProperty.call(neuM.einstellungen, "kontobeginn") ? neuM.einstellungen.kontobeginn : alt;
  if (wunsch === alt || !darf(rolle, "org.edit")) return { mandant: { ...neuM, einstellungen: e } };
  if (wunsch === null || wunsch === undefined || wunsch === "")
    return { grund: "Der Kontobeginn lässt sich verschieben, aber nicht entfernen." };
  /* E-KONTO-2 B: Ein Startsaldo gilt zum Kontobeginn. Solange einer an dem bisherigen Tag hängt, bliebe er mit einem anderen Tag
     stehen oder gälte plötzlich für einen anderen Zeitraum — erst die Startsalden entfernen, dann verschieben. */
  if (alt && altM && Array.isArray(altM.personen)
    && altM.personen.some((p) => { const sa = startsaldoEintrag(p); return !!sa && sa.ab === alt; }))
    return { grund: "Für diesen Betrieb sind Startsalden zum bisherigen Kontobeginn erfasst. Bitte zuerst die Startsalden entfernen, dann den Kontobeginn verschieben und die Startsalden neu erfassen." };
  if (!istKalendertag(wunsch)) return { grund: "Der Kontobeginn muss ein Kalendertag sein (JJJJ-MM-TT)." };
  const heute = betriebstagHeute(jetzt);
  const [j, mo, t] = heute.split("-").map(Number);
  const frueheste = `${j - 10}-${String(mo).padStart(2, "0")}-${String(t).padStart(2, "0")}`;
  const spaeteste = new Date(Date.UTC(j + 1, mo - 1, t)).toISOString().slice(0, 10);
  if (wunsch < frueheste || wunsch > spaeteste)
    return { grund: `Der Kontobeginn muss zwischen ${frueheste} und ${spaeteste} liegen.` };
  /* Buchungen im Stundenkonto (Nr. 97): Vor dem Kontobeginn zählten sie nicht mehr mit. */
  const gebucht = ersterBuchungstag(altM);
  if (gebucht && wunsch > gebucht)
    return { grund: `Im Stundenkonto ist schon zum ${gebucht} gebucht. Der Kontobeginn kann nicht hinter diesen Tag verschoben werden.` };
  const letzter = monateMitAbschlussGeschichte(altM).slice(-1)[0];
  const frueh = alt && alt < wunsch ? alt : wunsch;
  if (letzter && frueh.slice(0, 7) <= letzter)
    return { grund: `Der Kontobeginn muss nach dem letzten abgeschlossenen, wiedergeöffneten oder exportierten Monat (${letzter}) liegen — diese Monate und ihr Konto bleiben, wie sie sind.` };
  e.kontobeginn = wunsch;
  e.kontobeginnGeaendertAm = new Date(jetzt).toISOString();
  e.kontobeginnGeaendertVon = sitzung && sitzung.person !== undefined ? sitzung.person : null;
  return { mandant: { ...neuM, einstellungen: e } };
}

/** Protokollzeilen je Betrieb mit geändertem Kontobeginn: alter und neuer Tag (Review F5); wer steht im Kopf. */
export function kontobeginnProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const kb = (m) => (m && m.einstellungen && istKalendertag(m.einstellungen.kontobeginn) ? m.einstellungen.kontobeginn : null);
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (a && kb(a) !== kb(m)) zeilen.push(`Kontobeginn: ${kb(a) || "nicht festgelegt (1. Januar)"} → ${kb(m) || "nicht festgelegt"} (Betrieb ${String(m.id).slice(0, 40)})`);
  }
  return zeilen;
}

/* Jahreswechsel des Stundenkontos (E-KONTO-3 A, stundenkonto-uebertrag.mjs): je Jahr eine Regel — voll (Vorgabe),
   grenzen (+plus/−minus), neustart. Setzen und entfernen nur org.edit (Leitung, Kundenrolle); Wann und Wer setzt der
   Server, mitgeschickte Werte zählen nicht. Nur Jahre ab 2027, frühestens das laufende, höchstens das nächste — und nur,
   solange kein Monat des Jahres eine Abschlussgeschichte hat (sonst stünde sein Konto anders da als das danach). Ohne
   Recht oder ohne Änderung: der gespeicherte Stand. Protokoll je Jahr: uebertragProtokollZeilen (daten.mjs). */
const regelGleich = (a, b) => !!a && !!b && a.art === b.art && (a.plus ?? null) === (b.plus ?? null) && (a.minus ?? null) === (b.minus ?? null);
export function uebertragZusammen(altM, neuM, sitzung, rolle, jetzt = new Date()) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const objektig = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const alt = objektig(altE[UEBERTRAG_FELD]) ? altE[UEBERTRAG_FELD] : null;
  const e = { ...neuM.einstellungen };
  if (alt) e[UEBERTRAG_FELD] = alt; else delete e[UEBERTRAG_FELD];
  const gespeichert = () => ({ mandant: { ...neuM, einstellungen: e } });
  if (!Object.prototype.hasOwnProperty.call(neuM.einstellungen, UEBERTRAG_FELD) || !darf(rolle, "org.edit")) return gespeichert();
  const wunsch = neuM.einstellungen[UEBERTRAG_FELD];
  if (wunsch !== null && !objektig(wunsch)) return { grund: "Die Regeln zum Jahreswechsel sind ungültig." };
  const w = wunsch || {}, a = alt || {};
  const jahre = [...new Set([...Object.keys(w), ...Object.keys(a)])].sort();
  const geaendert = jahre.filter((j) => !(j in w && j in a ? regelGleich(w[j], a[j]) : !(j in w) && !(j in a)));
  if (!geaendert.length) return gespeichert();
  const heuteJ = Number(betriebstagHeute(jetzt).slice(0, 4));
  const geschichte = monateMitAbschlussGeschichte(altM);
  const aus = { ...a };
  for (const j of geaendert) {
    if (!/^\d{4}$/.test(j) || Number(j) < Math.max(ERSTES_UEBERTRAG_JAHR, heuteJ) || Number(j) > heuteJ + 1)
      return { grund: `Eine Regel zum Jahreswechsel lässt sich nur für ${Math.max(ERSTES_UEBERTRAG_JAHR, heuteJ)}${Math.max(ERSTES_UEBERTRAG_JAHR, heuteJ) <= heuteJ + 1 ? ` bis ${heuteJ + 1}` : ""} festlegen (${j}).` };
    const mon = geschichte.filter((x) => x.slice(0, 4) === j);
    if (mon.length) return { grund: `Für ${j} gibt es schon abgeschlossene, wiedergeöffnete oder exportierte Monate (${mon[mon.length - 1]}) — ihr Konto bleibt, wie es ist; die Regel lässt sich nicht mehr ändern.` };
    if (!(j in w)) { delete aus[j]; continue; }
    const f = regelFehler(w[j]);
    if (f) return { grund: f };
    const r = w[j].art === "grenzen" ? { art: "grenzen", plus: w[j].plus ?? null, minus: w[j].minus ?? null } : { art: w[j].art };
    aus[j] = { ...r, am: new Date(jetzt).toISOString(), von: sitzung && sitzung.person !== undefined ? sitzung.person : null };
  }
  if (Object.keys(aus).length) e[UEBERTRAG_FELD] = aus; else delete e[UEBERTRAG_FELD];
  return gespeichert();
}

/* Startsaldo (stundenuebertrag) nach dem Jahreswechsel (E-KONTO-3, Review B1): Ab 2027 trägt das Konto den Saldo selbst ins
   neue Jahr. Hatte die Person schon ein Konto in einem Vorjahr, steckt der Startsaldo im übertragenen Saldo — eine Änderung
   (etwa das bisher übliche Nachpflegen im Januar) wirkte doppelt. Dann abgewiesen, für jede Rolle und jeden Schreibweg über
   zusammenfuehren. Sonst (erstes Kontojahr der Person) erlaubt und protokolliert (startsaldoProtokollZeilen). */
const ueZahl = (p) => (p && Number.isFinite(Number(p.stundenuebertrag)) ? Number(p.stundenuebertrag) : 0);

/** Review R1: Fehlt `stundenuebertrag` im Vollschreiben, heißt das „unverändert“ — der gespeicherte Wert bleibt. */
export function startsaldoBehalten(altM, neuM) {
  if (!altM || !neuM || !Array.isArray(altM.personen) || !Array.isArray(neuM.personen)) return neuM;
  if (altM.personen === neuM.personen && personenFakten(altM.personen)?.eindeutig) return neuM;
  const alt = new Map(altM.personen.filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  let anders = false;
  const personen = neuM.personen.map((p) => {
    if (!p || typeof p !== "object" || hat(p, "stundenuebertrag")) return p;
    const a = alt.get(String(p.id));
    if (!a || !hat(a, "stundenuebertrag")) return p;
    anders = true;
    return { ...p, stundenuebertrag: a.stundenuebertrag };
  });
  return anders ? { ...neuM, personen } : neuM;
}

export const STARTSALDO_UNGUELTIG_CODE = "STARTSALDO_UNGUELTIG";
/* Zahl, Zahl als Text, leer, null oder fehlend. @param {unknown} w */
const startsaldoWertGueltig = (w) => w === undefined || w === null || (typeof w === "number" && Number.isFinite(w))
  || (typeof w === "string" && Number.isFinite(Number(w)));
/**
 * Review R4: Wertform von `stundenuebertrag`, wie anonymWertFehler — neu gesetzt oder geändert nur gültig; ein schon
 * ungültig gespeicherter, unverändert zurückgeschriebener Wert blockiert das Speichern nicht. Rein.
 * @param {any} alt gespeicherter Bestand (null: alles ist neu) @param {any} neu zu schreibender Bestand
 * @returns {string | null}
 */
export function startsaldoWertFehler(alt, neu) {
  const liste = (/** @type {any} */ x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || typeof p !== "object" || startsaldoWertGueltig(p.stundenuebertrag)) continue;
      const wert = JSON.stringify(p.stundenuebertrag);
      const unveraendert = liste(alt).some((a) => a.id === m.id && Array.isArray(a.personen)
        && a.personen.some((v) => v && String(v.id) === String(p.id) && JSON.stringify(v.stundenuebertrag) === wert));
      if (!unveraendert) return "Der Stundenübertrag einer Person muss eine Zahl sein.";
    }
  }
  return null;
}

/* Review R2: Ist diese Kennung nachweislich schon gelaufen? Abgeschlossene Monate mit Konto oder Plan-/Zeitdaten vor dem
   ersten Übertragsjahr. Eintritt und Kontobeginn allein belegen nichts: Eine neue Person bringt ihren Startsaldo mit. */
function kennungGelaufen(m, p, jahr) {
  if (fruehereKontoMonate(m, p, jahr + 1).length) return true;
  const praefix = `${p.id}|`, vor = `${ERSTES_UEBERTRAG_JAHR}-01-01`;
  return [m.abweichungen, m.erfassung].some((x) => x && typeof x === "object"
    && Object.keys(x).some((k) => k.startsWith(praefix) && k.slice(praefix.length) < vor));
}
export function startsaldoFehler(altM, neuM, jetzt = new Date()) {
  if (!altM || !neuM || !Array.isArray(neuM.personen)) return null;
  const alt = new Map((Array.isArray(altM.personen) ? altM.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  const jahr = Number(betriebstagHeute(jetzt).slice(0, 4));
  for (const p of neuM.personen) {
    if (!p || typeof p !== "object") continue;
    const a = alt.get(String(p.id));
    if (!a) {
      /* Review R2: eine neu hinzukommende Person, deren Kennung schon gelaufen ist (etwa gelöscht und wieder angelegt) —
         dann nur ohne Startsaldo. */
      if (ueZahl(p) !== 0 && jahr >= ERSTES_UEBERTRAG_JAHR && kennungGelaufen(altM, p, jahr))
        return `Zur Kennung von ${[p.vorname, p.nachname].filter(Boolean).join(" ") || "dieser Person"} gibt es schon abgeschlossene Monate oder Daten aus früheren Jahren; sie lässt sich nur mit Stundenübertrag 0 anlegen.`;
      continue;
    }
    if (ueZahl(a) === ueZahl(p)) continue;
    if (startsaldoVerbraucht(altM, a, jahr))
      return `Der Stundenübertrag von ${[a.vorname, a.nachname].filter(Boolean).join(" ") || "dieser Person"} ist schon in den Saldo des Vorjahres eingegangen; das Konto überträgt ihn selbst ins neue Jahr. Eine Änderung würde doppelt wirken und ist deshalb nicht möglich.`;
  }
  return null;
}
/** Protokollzeilen je geändertem Startsaldo (erstes Kontojahr): alt → neu; wer steht im Kopf. Review R3: Im Dezember 2026
    sperrt noch nichts — eine Änderung bei laufendem Konto trägt deshalb eine Warnung. */
export function startsaldoProtokollZeilen(altB, neuB, jetzt = new Date()) {
  const dezember = betriebstagHeute(jetzt).slice(0, 7) === `${ERSTES_UEBERTRAG_JAHR - 1}-12`;
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    const ap = new Map((Array.isArray(a.personen) ? a.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      const q = p && ap.get(String(p.id));
      if (q && ueZahl(q) !== ueZahl(p)) zeilen.push(`Stundenübertrag (Startsaldo) ${String(p.id).slice(0, 40)}: ${ueZahl(q)} → ${ueZahl(p)} h (Betrieb ${String(m.id).slice(0, 40)})`
        + (dezember && kontoImJahr(a, q, ERSTES_UEBERTRAG_JAHR - 1)
          ? ` — WARNUNG: Änderung im Dezember ${ERSTES_UEBERTRAG_JAHR - 1} bei laufendem Konto; ein erwarteter Saldo wirkte doppelt` : ""));
    }
  }
  return zeilen;
}

/** Protokollzeilen je Betrieb und Jahr mit geänderter Regel zum Jahreswechsel: alte und neue Regel; wer steht im Kopf. */
export function uebertragProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const regeln = (m) => (m && m.einstellungen && m.einstellungen[UEBERTRAG_FELD] && typeof m.einstellungen[UEBERTRAG_FELD] === "object"
    ? m.einstellungen[UEBERTRAG_FELD] : {});
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    const ra = regeln(a), rn = regeln(m);
    for (const j of [...new Set([...Object.keys(ra), ...Object.keys(rn)])].sort()) {
      if (j in ra && j in rn && regelGleich(ra[j], rn[j])) continue;
      const t = (r) => (r ? regelText(r) : "keine eigene Regel (voller Übertrag)");
      zeilen.push(`Stundenkonto-Jahreswechsel ${j}: ${t(ra[j])} → ${t(rn[j])} (Betrieb ${String(m.id).slice(0, 40)})`);
    }
  }
  return zeilen;
}

/* Startsaldo je Person (Betreiberentscheidung E-KONTO-2 B, stundenkonto-uebertrag.mjs): `startsaldo: { ab, stunden }` — der Saldo
   aus der Zeit vor CENTRIC, gebunden an das Jahr des Kontobeginns. Eingabe nur org.edit (Leitung, Kundenrolle); wann und von
   wem setzt der Server, mitgeschickte am/von zählen nicht. Voraussetzungen: ein Kontobeginn des Betriebs; `ab` ist der Kontobeginn
   (fehlt `ab`, gilt er); Stunden eine Zahl, |Stunden| ≤ 10 000, auf 0,01 h gerundet. Nicht mehr änderbar (auch nicht entfernbar),
   sobald ein Monat ab dem Kontobeginn eine Abschlussgeschichte hat. Fehlt das Feld im Vollschreiben, bleibt der gespeicherte
   Stand; `null` entfernt den Eintrag (dann gilt wieder der Stundenübertrag). Ohne Recht oder ohne Änderung: der gespeicherte
   Stand. Protokoll alt → neu: startsaldoEintragProtokollZeilen (daten.mjs). Neu angelegte Betriebe bringen keinen mit
   (kontobeginnVerwerfen). */
const saGleich = (a, b) => (!a && !b) || (!!a && !!b && a.ab === b.ab && a.stunden === b.stunden);
/* Review B6: Ablehnungsgründe nennen die Kennung, nie den Namen — sie stehen im Protokoll („abgewiesen“). */
const saName = (p) => `Person ${String(p.id).slice(0, 40)}`;
export const STARTSALDO_EINTRAG_UNGUELTIG_CODE = "STARTSALDO_EINTRAG_UNGUELTIG";
/* B-N3: fachliche Ablehnung des Startsaldos (Sperre, Kontobeginn fehlt/passt nicht, anonym, wirkt nicht) — kein Rechtefall: 409 mit Code. */
export const STARTSALDO_ABGEWIESEN_CODE = "STARTSALDO_ABGEWIESEN";
const saAb = (grund) => ({ grund, code: STARTSALDO_ABGEWIESEN_CODE });
const ohneStartsaldo = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== STARTSALDO_FELD));
export function startsaldoZusammen(altM, neuM, sitzung, rolle, jetzt = new Date()) {
  if (!neuM || typeof neuM !== "object" || !Array.isArray(neuM.personen)) return { mandant: neuM };
  if (altM && altM.personen === neuM.personen) {
    const f = personenFakten(altM.personen);
    if (f && f.eindeutig && !f.hatStartsaldo) return { mandant: neuM };
  }
  const altP = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  const darfEdit = darf(rolle, "org.edit");
  const kb = neuM.einstellungen && istKalendertag(neuM.einstellungen.kontobeginn) ? neuM.einstellungen.kontobeginn : null;
  let anders = false;
  const personen = [];
  for (const p of neuM.personen) {
    if (!p || typeof p !== "object") { personen.push(p); continue; }
    const a = altP.get(String(p.id)) || null;
    const hatAlt = !!a && hat(a, STARTSALDO_FELD), alt = hatAlt ? a[STARTSALDO_FELD] : undefined;
    const altE = startsaldoEintrag(a);
    /* Der gespeicherte Stand gilt: fehlt der Eintrag, wird keiner übernommen; sonst bleibt der alte (mit seinem am/von). */
    const behalten = () => {
      if (!hatAlt) { if (!hat(p, STARTSALDO_FELD)) return p; anders = true; return ohneStartsaldo(p); }
      if (hat(p, STARTSALDO_FELD) && JSON.stringify(p[STARTSALDO_FELD]) === JSON.stringify(alt)) return p;
      anders = true; return { ...p, [STARTSALDO_FELD]: alt };
    };
    if (!hat(p, STARTSALDO_FELD)) { personen.push(behalten()); continue; }      // fehlt im Vollschreiben: unverändert
    const wunsch = p[STARTSALDO_FELD];
    const entfernen = wunsch === null || wunsch === undefined;
    if ((entfernen && !altE) || (!entfernen && JSON.stringify(wunsch) === JSON.stringify(alt)) || !darfEdit) { personen.push(behalten()); continue; }
    /* Ab hier: eine Änderung der Leitung. */
    if (entfernen) {
      const sp = startsaldoSperre(altM, altE.ab);
      if (sp) return saAb(`Der Startsaldo von ${saName(p)} lässt sich nicht mehr ändern: Der Monat ${sp} ist schon abgeschlossen (oder wiedergeöffnet, exportiert, korrigiert).`);
      anders = true; personen.push(ohneStartsaldo(p)); continue;
    }
    if (typeof wunsch !== "object" || Array.isArray(wunsch) || typeof wunsch.stunden !== "number" || !Number.isFinite(wunsch.stunden))
      return { grund: `Der Startsaldo von ${saName(p)} muss eine Zahl in Stunden sein.`, code: STARTSALDO_EINTRAG_UNGUELTIG_CODE };
    if (Math.abs(wunsch.stunden) > STARTSALDO_MAX) return { grund: `Der Startsaldo darf höchstens ${STARTSALDO_MAX} Stunden betragen (plus oder minus).`, code: STARTSALDO_EINTRAG_UNGUELTIG_CODE };
    if (!kb) return saAb("Für einen Startsaldo muss zuerst der Beginn der Stundenkonten festgelegt sein (Betrieb, Standorte und Schalter).");
    const ab = wunsch.ab === undefined || wunsch.ab === null ? kb : wunsch.ab;
    if (typeof ab !== "string" || !istKalendertag(ab)) return { grund: "Der Tag des Startsaldos ist kein gültiger Kalendertag.", code: STARTSALDO_EINTRAG_UNGUELTIG_CODE };
    if (ab !== kb) return saAb(`Der Startsaldo gilt zum Kontobeginn (${kb}); der mitgeschickte Tag passt nicht.`);
    if (p.anonym === true) return saAb("Für eine anonymisierte Person gibt es keinen Startsaldo.");
    const rund = Math.round(wunsch.stunden * 100) / 100, stunden = Object.is(rund, -0) ? 0 : rund;
    if (altE && altE.ab === ab && altE.stunden === stunden) { personen.push(behalten()); continue; }   // nur am/von anders: bleibt
    /* Gesperrt wird ab dem früheren von altem und neuem Tag. */
    const sp = startsaldoSperre(altM, altE && altE.ab < ab ? altE.ab : ab);
    if (sp) return saAb(`Der Startsaldo von ${saName(p)} lässt sich nicht mehr ändern: Der Monat ${sp} ist schon abgeschlossen (oder wiedergeöffnet, exportiert, korrigiert).`);
    const neu = { ...p, [STARTSALDO_FELD]: { ab, stunden, am: new Date(jetzt).toISOString(), von: sitzung && sitzung.person !== undefined ? sitzung.person : null } };
    /* Review B1 (Lohn): nur annehmen, was das Konto auch rechnet — sonst stünde ein Wert in der Ablage, der nichts bewirkt. */
    const wirkung = startsaldoWirkung({ ...neuM, personen: neuM.personen.map((x) => (x === p ? neu : x)) }, neu);
    if (!wirkung.wirkt) return saAb(`Der Startsaldo von ${saName(p)} würde nicht wirken: ${STARTSALDO_WIRKT_NICHT_TEXT[wirkung.grund] || "das Konto beginnt dort nicht beim Startsaldo."} Es wurde nichts geändert.`);
    anders = true;
    personen.push(neu);
  }
  return { mandant: anders ? { ...neuM, personen } : neuM };
}

/** Protokollzeilen je Person mit geändertem Startsaldo: alt → neu (und welcher Stundenübertrag ersetzt wird); wer steht im Kopf. */
export function startsaldoEintragProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  const t = (e) => (e ? `${String(e.stunden).replace(".", ",")} h zum ${e.ab}` : "kein Startsaldo");
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    const ap = new Map((Array.isArray(a.personen) ? a.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || typeof p !== "object") continue;
      const q = ap.get(String(p.id));
      const e1 = startsaldoEintrag(q), e2 = startsaldoEintrag(p);
      if (saGleich(e1, e2)) continue;
      const ue = ueZahl(p);
      zeilen.push(`Startsaldo Stundenkonto ${String(p.id).slice(0, 40)}: ${t(e1)} → ${t(e2)}`
        + (e2 && ue !== 0 ? ` (ersetzt den Stundenübertrag ${String(ue).replace(".", ",")} h)` : "") + ` (Betrieb ${String(m.id).slice(0, 40)})`);
    }
  }
  return zeilen;
}

/* Buchungen im Stundenkonto von Hand (Nr. 97, stundenkonto-buchungen.mjs): neue Einträge nur org.edit; gespeicherte bleiben
   unverändert (Berichtigung durch Gegenbuchung), auch wenn das Vollschreiben sie weglässt oder ändert. Wann und von wem setzt
   der Server. Eine Auszahlung nur bis zum heutigen Guthaben. Eine neu angelegte Person bringt keine mit. */
const buchungsListe = (p) => (p && Array.isArray(p[BUCHUNGEN_FELD]) ? p[BUCHUNGEN_FELD] : []);
export function kontobuchungenZusammen(altM, neuM, sitzung, rolle, jetzt = new Date()) {
  if (!neuM || typeof neuM !== "object" || !Array.isArray(neuM.personen)) return { mandant: neuM };
  if (altM && altM.personen === neuM.personen) {
    const f = personenFakten(altM.personen);
    if (f && f.eindeutig && !f.hatKontobuchungen) return { mandant: neuM };
  }
  const altP = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  const darfEdit = darf(rolle, "org.edit");
  const heute = betriebstagHeute(jetzt);
  let anders = false;
  const personen = [];
  for (const p of neuM.personen) {
    if (!p || typeof p !== "object") { personen.push(p); continue; }
    const a = altP.get(String(p.id)) || null;
    /* Anonymisiert (Löschlauf): die Stunden bleiben, der Freitext nicht. */
    const alt = p.anonym === true ? buchungsListe(a).map((b) => ({ ...b, grund: "" })) : buchungsListe(a);
    const bekannt = new Set(alt.map((b) => b && b.id));
    const neue = a && darfEdit ? buchungsListe(p).filter((b) => b && !bekannt.has(b.id)) : [];
    let liste = alt;
    /* Kontobeginn und Jahresregeln, wie sie dieses Speichern schon geprüft hat. */
    const basis = a ? { ...altM, einstellungen: neuM.einstellungen } : altM;
    for (const b of neue) {
      const vorher = { ...a, [BUCHUNGEN_FELD]: liste };
      const betrieb = { ...basis, personen: altM.personen.map((x) => (x === a ? vorher : x)) };
      let f = bekannt.has(b.id) ? "Die Buchung ist doppelt." : buchungFehler(betrieb, vorher, b, heute);
      if (!f && b.art === "auszahlung" && !auszahlungGedeckt(betrieb, vorher, { datum: b.datum, art: b.art, stunden: Math.round(b.stunden * 100) / 100 }, heute))
        f = "Ausgezahlt werden kann höchstens das Guthaben — heute, am Buchungstag und zum Jahresende.";
      if (f) return { grund: `Buchung im Stundenkonto (Person ${String(p.id).slice(0, 40)}): ${f}` };
      bekannt.add(b.id);
      liste = [...liste, { id: b.id, datum: b.datum, art: b.art, stunden: Math.round(b.stunden * 100) / 100, grund: b.grund.trim(),
        am: new Date(jetzt).toISOString(), von: sitzung && sitzung.person !== undefined ? sitzung.person : null }];
    }
    /* Ohne Buchungen bleibt die Person, wie sie kam (auch mit leerer Liste). */
    const gesendet = hat(p, BUCHUNGEN_FELD) ? p[BUCHUNGEN_FELD] : [];
    if (JSON.stringify(gesendet) === JSON.stringify(liste)) { personen.push(p); continue; }
    anders = true;
    const aus = { ...p };
    if (liste.length) aus[BUCHUNGEN_FELD] = liste; else delete aus[BUCHUNGEN_FELD];
    personen.push(aus);
  }
  return { mandant: anders ? { ...neuM, personen } : neuM };
}

/** Protokollzeilen je neuer oder (nach Wiederherstellung) fehlender Buchung — ohne den Freitext; wer steht im Kopf. */
export function kontobuchungProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    const ap = new Map((Array.isArray(a.personen) ? a.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!p || typeof p !== "object") continue;
      const vorher = buchungen(ap.get(String(p.id))), nachher = buchungen(p);
      const zeile = (b, was) => `Stundenkonto ${String(p.id).slice(0, 40)}: ${b.art === "auszahlung" ? "Auszahlung" : "Korrektur"} `
        + `${b.stunden > 0 ? "+" : ""}${String(b.stunden).replace(".", ",")} h zum ${b.datum} ${was} (Betrieb ${String(m.id).slice(0, 40)})`;
      for (const b of nachher) if (!vorher.some((x) => x.id === b.id)) zeilen.push(zeile(b, "gebucht"));
      for (const b of vorher) if (!nachher.some((x) => x.id === b.id)) zeilen.push(zeile(b, "entfallen"));
    }
  }
  return zeilen;
}

/* Ortsangaben von Dienstarten und Einsatzorte (WP-20, Review M1). Wer Dienstarten pflegt (org.edit oder
   pattern.edit, also auch die Planung), bestimmt mittelbar den Referenzort der Standortprüfung — auch bei
   bestätigtem Pflichtmodus. Das Recht bleibt; nachvollziehbar wird es durch Wann/Wer, die der Server setzt:
   ortGeaendertAm/-Von an der Dienstart (ortModus, einsatzortId), einsatzorteGeaendertAm/-Von am Betrieb
   (Liste der Einsatzorte). Mitgeschickte Werte zählen nie; ohne Änderung bleibt der gespeicherte Vermerk. */
function ortAngabenZusammen(altM, neuM, sitzung) {
  if (!neuM || typeof neuM !== "object") return neuM;
  const wer = sitzung && sitzung.person !== undefined ? sitzung.person : null;
  const jetzt = new Date().toISOString();
  const aus = { ...neuM };
  const altD = new Map((Array.isArray(altM && altM.dienstarten) ? altM.dienstarten : [])
    .filter((d) => d && typeof d === "object").map((d) => [String(d.id), d]));
  if (Array.isArray(neuM.dienstarten)) {
    aus.dienstarten = neuM.dienstarten.map((d) => {
      if (!d || typeof d !== "object") return d;
      const vorher = altD.get(String(d.id));
      const neu = { ...d };
      delete neu.ortGeaendertAm; delete neu.ortGeaendertVon;
      const geaendert = vorher
        ? !Object.is(vorher.ortModus, d.ortModus) || !Object.is(vorher.einsatzortId, d.einsatzortId)
        : d.ortModus !== undefined || d.einsatzortId !== undefined;
      if (geaendert) { neu.ortGeaendertAm = jetzt; neu.ortGeaendertVon = wer; }
      else if (vorher) {
        if (hat(vorher, "ortGeaendertAm")) neu.ortGeaendertAm = vorher.ortGeaendertAm;
        if (hat(vorher, "ortGeaendertVon")) neu.ortGeaendertVon = vorher.ortGeaendertVon;
      }
      return neu;
    });
  }
  delete aus.einsatzorteGeaendertAm; delete aus.einsatzorteGeaendertVon;
  const altO = altM && altM.einsatzorte;
  if (hat(neuM, "einsatzorte") && !gleichJson(neuM.einsatzorte, altO) && !(altO === undefined && Array.isArray(neuM.einsatzorte) && neuM.einsatzorte.length === 0)) {
    aus.einsatzorteGeaendertAm = jetzt; aus.einsatzorteGeaendertVon = wer;
  } else if (altM && hat(altM, "einsatzorteGeaendertAm")) {
    aus.einsatzorteGeaendertAm = altM.einsatzorteGeaendertAm;
    if (hat(altM, "einsatzorteGeaendertVon")) aus.einsatzorteGeaendertVon = altM.einsatzorteGeaendertVon;
  }
  /* Tageszuordnungen (Geo P2, ISSUE:12): Wann/Wer je neuem oder geändertem Eintrag vom Server. */
  if (neuM.einsatzortAm && typeof neuM.einsatzortAm === "object" && !Array.isArray(neuM.einsatzortAm)) {
    const altEa = altM && altM.einsatzortAm && typeof altM.einsatzortAm === "object" && !Array.isArray(altM.einsatzortAm)
      ? altM.einsatzortAm : {};
    const neuEa = {};
    for (const [k, e] of Object.entries(neuM.einsatzortAm)) {
      if (!e || typeof e !== "object" || Array.isArray(e)) { neuEa[k] = e; continue; }
      const kopie = { ...e };
      delete kopie.geaendertAm; delete kopie.geaendertVon;
      const v = hat(altEa, k) && altEa[k] && typeof altEa[k] === "object" && !Array.isArray(altEa[k]) ? altEa[k] : null;
      const geaendert = !v
        || !Object.is(v.ortModus, e.ortModus)
        || !Object.is(v.einsatzortId, e.einsatzortId)
        || !Object.is(v.dienstId, e.dienstId);
      if (geaendert) {
        kopie.geaendertAm = jetzt;
        kopie.geaendertVon = wer;
      } else {
        if (hat(v, "geaendertAm")) kopie.geaendertAm = v.geaendertAm;
        if (hat(v, "geaendertVon")) kopie.geaendertVon = v.geaendertVon;
      }
      neuEa[k] = kopie;
    }
    aus.einsatzortAm = neuEa;
  }
  return aus;
}

/* Jugendarbeitsschutz: „mehrschichtiger Betrieb" (§ 14 Abs. 2 Nr. 2
   JArbSchG, Nachprüfung WP-11). Mit der Einstellung dürfen Jugendliche ab 16
   Jahren bis 23 Uhr eingeteilt werden (sonst „Achtung" mit Bestätigung).
   Sie lockert eine Schutzprüfung — setzen oder ändern darf sie seit der
   Betreiberentscheidung vom 06.12.2026 (N-08 b, ersetzt die Nutzerentscheidung
   vom 03.11.) nur, wer org.edit hat: die Leitung (und die Altrolle Kundenrolle);
   der Betreiber schreibt über seinen eigenen Weg. Die Planung sieht den Wert
   und die Prüfung berücksichtigt ihn, sie ändert ihn nicht: ihre Änderung
   bleibt wirkungslos, der gespeicherte Wert bleibt (wie bei der Planfreigabe;
   ein veralteter Stand der Planung blockiert so kein übriges Speichern).
   Jede Änderung steht im Betriebsprotokoll (jugendschutzProtokollZeilen).
   Gespeichert wird nur { mehrschichtig: boolean } und, vom Server, wann und
   von wem zuletzt geändert; alles andere weist der Server ab. */
const JUGENDSCHUTZ_FELDER = ["mehrschichtig"];
function jugendschutzZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const alt = altE.jugendschutz && typeof altE.jugendschutz === "object" ? altE.jugendschutz : null;
  const neu = Object.prototype.hasOwnProperty.call(e, "jugendschutz") ? e.jugendschutz : alt;
  const behalten = () => {
    if (alt) e.jugendschutz = alt; else delete e.jugendschutz;
    return { mandant: { ...neuM, einstellungen: e } };
  };
  const wert = (j) => !!(j && typeof j === "object" && j.mehrschichtig === true);
  if (neu === alt || gleich(neu, alt)) return behalten();
  if (!darf(rolle, "org.edit")) return behalten();
  if (neu === null || neu === undefined) { delete e.jugendschutz; return { mandant: { ...neuM, einstellungen: e } }; }
  if (typeof neu !== "object" || Array.isArray(neu)
    || Object.keys(neu).some((k) => !JUGENDSCHUTZ_FELDER.includes(k) && k !== "geaendertAm" && k !== "geaendertVon")
    || typeof neu.mehrschichtig !== "boolean")
    return { grund: "Jugendarbeitsschutz: erwartet wird { mehrschichtig: true oder false }." };
  if (alt && wert(alt) === neu.mehrschichtig) return behalten();
  e.jugendschutz = { mehrschichtig: neu.mehrschichtig, geaendertAm: new Date().toISOString(),
    geaendertVon: sitzung.person === undefined ? null : sitzung.person };
  return { mandant: { ...neuM, einstellungen: e } };
}

/**
 * N-08 b (W209, Opus-Review G2): Ein NEUER Betrieb (Konsolen-PUT, bestand-anlegen) bringt keine Jugendschutz-Einstellung mit —
 * auch nicht mit vom Client gelieferter Herkunft (`geaendertVon`, `geaendertAm`); die Leitung legt sie später fest, der Server
 * setzt dann Zeit und Person. @param {any} m @returns {any}
 */
export function jugendschutzVerwerfen(m) {
  if (!m || typeof m !== "object" || !m.einstellungen || typeof m.einstellungen !== "object" || !("jugendschutz" in m.einstellungen)) return m;
  const { jugendschutz: _j, ...rest } = m.einstellungen; // eslint-disable-line no-unused-vars
  return { ...m, einstellungen: rest };
}

/* Automatisierte Ausfallkette (P0-C, C-09; W12): strenges Opt-in in `einstellungen.ausfallkette`.
   Nur `org.edit` (Leitung / Kundenrolle) darf die Konfiguration ändern; unbekannte Felder,
   ungültige Zahlenbereiche oder `an: true` ohne `freigabeRef` und dokumentierte technische Zustellprüfung
   (`zustellpruefungOk`, `zustellpruefungAm`, `zustellpruefungRef`) werden abgewiesen; Änderungen
   anderer Rollen bleiben wirkungslos (wie `jugendschutzZusammen`). */
const AUSFALLKETTE_FELDER = [
  "an", "freigabeRef", "zustellpruefungOk", "zustellpruefungAm", "zustellpruefungRef",
  "notfallParallel", "notfallParallelMax",
  "fristNormalMin", "fristDringendMin", "fristKritischMin",
];

export function ausfallketteZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const alt = altE.ausfallkette && typeof altE.ausfallkette === "object" ? altE.ausfallkette : null;
  const neu = Object.prototype.hasOwnProperty.call(e, "ausfallkette") ? e.ausfallkette : alt;
  const behalten = () => {
    if (alt) e.ausfallkette = alt; else delete e.ausfallkette;
    return { mandant: { ...neuM, einstellungen: e } };
  };
  if (neu === alt || gleich(neu, alt)) return behalten();
  if (!darf(rolle, "org.edit")) return behalten();
  if (neu === null || neu === undefined) { delete e.ausfallkette; return { mandant: { ...neuM, einstellungen: e } }; }
  if (typeof neu !== "object" || Array.isArray(neu)) {
    return { grund: "Ausfallkette: erwartet wird ein Einstellungsobjekt { an: true/false, freigabeRef?: … }." };
  }
  const fremd = Object.keys(neu).find((k) => !AUSFALLKETTE_FELDER.includes(k) && k !== "geaendertAm" && k !== "geaendertVon");
  if (fremd) return { grund: `Ausfallkette: Feld „${String(fremd).slice(0, 40)}“ ist unbekannt.` };
  if (typeof neu.an !== "boolean") return { grund: "Ausfallkette: „an“ muss true oder false sein." };
  if (neu.freigabeRef !== undefined && neu.freigabeRef !== null
    && (typeof neu.freigabeRef !== "string" || neu.freigabeRef.length > 200)) {
    return { grund: "Ausfallkette: „freigabeRef“ muss ein Text (höchstens 200 Zeichen) sein." };
  }
  if (neu.zustellpruefungOk !== undefined && typeof neu.zustellpruefungOk !== "boolean") {
    return { grund: "Ausfallkette: „zustellpruefungOk“ muss true oder false sein." };
  }
  if (neu.zustellpruefungRef !== undefined && neu.zustellpruefungRef !== null
    && (typeof neu.zustellpruefungRef !== "string" || neu.zustellpruefungRef.length > 200)) {
    return { grund: "Ausfallkette: „zustellpruefungRef“ muss ein Text (höchstens 200 Zeichen) sein." };
  }
  if (neu.zustellpruefungAm !== undefined && neu.zustellpruefungAm !== null && neu.zustellpruefungAm !== ""
    && !istZustellpruefungAmGueltig(neu.zustellpruefungAm)) {
    return { grund: "Ausfallkette: „zustellpruefungAm“ muss ein gültiger ISO-Zeitstempel oder Kalendertag sein." };
  }
  if (neu.an === true && (typeof neu.freigabeRef !== "string" || !neu.freigabeRef.trim())) {
    return { grund: "Ausfallkette: Aktivierung erfordert eine nicht leere „freigabeRef“." };
  }
  if (neu.an === true && (
    neu.zustellpruefungOk !== true
    || typeof neu.zustellpruefungRef !== "string" || !neu.zustellpruefungRef.trim()
    || !istZustellpruefungAmGueltig(neu.zustellpruefungAm)
  )) {
    return { grund: "Ausfallkette: Aktivierung erfordert eine dokumentierte technische Zustellprüfung (zustellpruefungOk, zustellpruefungAm, zustellpruefungRef)." };
  }
  if (neu.notfallParallel !== undefined && typeof neu.notfallParallel !== "boolean") {
    return { grund: "Ausfallkette: „notfallParallel“ muss true oder false sein." };
  }
  if (neu.notfallParallelMax !== undefined
    && (!Number.isInteger(neu.notfallParallelMax) || neu.notfallParallelMax < 2 || neu.notfallParallelMax > 10)) {
    return { grund: "Ausfallkette: „notfallParallelMax“ muss eine ganze Zahl von 2 bis 10 sein." };
  }
  for (const fk of ["fristNormalMin", "fristDringendMin", "fristKritischMin"]) {
    if (neu[fk] !== undefined && (typeof neu[fk] !== "number" || !Number.isFinite(neu[fk]) || neu[fk] < 5 || neu[fk] > 10080)) {
      return { grund: `Ausfallkette: „${fk}“ muss eine Zahl von 5 bis 10080 Minuten sein.` };
    }
  }
  const bereinigt = { an: neu.an };
  if (typeof neu.freigabeRef === "string" && neu.freigabeRef.trim()) bereinigt.freigabeRef = neu.freigabeRef.trim();
  if (neu.zustellpruefungOk !== undefined) bereinigt.zustellpruefungOk = neu.zustellpruefungOk;
  if (typeof neu.zustellpruefungRef === "string" && neu.zustellpruefungRef.trim()) bereinigt.zustellpruefungRef = neu.zustellpruefungRef.trim();
  if (istZustellpruefungAmGueltig(neu.zustellpruefungAm)) bereinigt.zustellpruefungAm = neu.zustellpruefungAm.trim();
  if (neu.notfallParallel !== undefined) bereinigt.notfallParallel = neu.notfallParallel;
  if (neu.notfallParallelMax !== undefined) bereinigt.notfallParallelMax = neu.notfallParallelMax;
  for (const fk of ["fristNormalMin", "fristDringendMin", "fristKritischMin"]) {
    if (neu[fk] !== undefined) bereinigt[fk] = neu[fk];
  }
  e.ausfallkette = {
    ...bereinigt,
    geaendertAm: new Date().toISOString(),
    geaendertVon: sitzung && sitzung.person !== undefined ? sitzung.person : null,
  };
  return { mandant: { ...neuM, einstellungen: e } };
}

/** Ein neuer Betrieb bringt keine übermittelte Ausfallketten-Konfiguration mit (C-09). @param {any} m @returns {any} */
export function ausfallketteVerwerfen(m) {
  if (!m || typeof m !== "object" || !m.einstellungen || typeof m.einstellungen !== "object" || !("ausfallkette" in m.einstellungen)) return m;
  const { ausfallkette: _ak, ...rest } = m.einstellungen; // eslint-disable-line no-unused-vars
  return { ...m, einstellungen: rest };
}

/**
 * N-08 b (W209): Betriebsprotokoll-Zeilen für eine Änderung von `jugendschutz.mehrschichtig` — nur der Wert und die Richtung,
 * ohne Person (wer, steht im Protokollkopf und am Datensatz). Fehlend zählt als „aus“; eine unveränderte Einstellung ergibt nichts.
 * Gilt für jeden Schreibweg, der den Vergleich alt/neu hat (PUT /api/bestand Voll und Teil, Betreiber, Wiederherstellung).
 * @param {any} altB gespeicherter Bestand @param {any} neuB zu schreibender Bestand @returns {string[]}
 */
export function jugendschutzProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const wertVon = (m) => !!(m && m.einstellungen && typeof m.einstellungen === "object" && m.einstellungen.jugendschutz
    && typeof m.einstellungen.jugendschutz === "object" && m.einstellungen.jugendschutz.mehrschichtig === true);
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (!a) continue;
    if (wertVon(a) !== wertVon(m)) zeilen.push(`Jugendschutz mehrschichtig: ${wertVon(m) ? "an" : "aus"} (Betrieb ${String(m.id).slice(0, 40)})`);
  }
  return zeilen;
}

/* W214 (N-09): Art der Vertretung — `einstellungen.vertretungArt` = { art, geaendertAm, geaendertVon }, art: betriebsrat | personalrat | mav.
   Nur mit CENTRIC_VERTRETUNG_ART und nur durch die Leitung (org.edit); für alle anderen und bei aus bleibt der gespeicherte Wert.
   null entfernt (dann heißt die Vertretung neutral). Wann und von wem, setzt der Server. Ändert nur die Anzeige, keine Rechte. */
export const VERTRETUNG_ARTEN = Object.freeze(["betriebsrat", "personalrat", "mav"]);
function vertretungArtZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object" || !neuM.einstellungen || typeof neuM.einstellungen !== "object") return { mandant: neuM };
  const altE = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  const alt = altE.vertretungArt && typeof altE.vertretungArt === "object" ? altE.vertretungArt : null;
  const neu = Object.prototype.hasOwnProperty.call(e, "vertretungArt") ? e.vertretungArt : alt;
  const behalten = () => {
    if (alt) e.vertretungArt = alt; else delete e.vertretungArt;
    return { mandant: { ...neuM, einstellungen: e } };
  };
  if (neu === alt || gleich(neu, alt)) return behalten();
  if (!vertretungArtAn() || !darf(rolle, "org.edit")) return behalten();
  if (neu === null || neu === undefined) { delete e.vertretungArt; return { mandant: { ...neuM, einstellungen: e } }; }
  if (typeof neu !== "object" || Array.isArray(neu)
    || Object.keys(neu).some((k) => k !== "art" && k !== "geaendertAm" && k !== "geaendertVon")
    || !VERTRETUNG_ARTEN.includes(neu.art))
    return { grund: "Art der Vertretung: erwartet wird { art: betriebsrat, personalrat oder mav }." };
  if (alt && alt.art === neu.art) return behalten();
  e.vertretungArt = { art: neu.art, geaendertAm: new Date().toISOString(), geaendertVon: sitzung.person === undefined ? null : sitzung.person };
  return { mandant: { ...neuM, einstellungen: e } };
}

/** W214: Ein NEUER Betrieb bringt keine Art der Vertretung mit (auch nicht mit Herkunft); die Leitung legt sie später fest. @param {any} m */
export function vertretungArtVerwerfen(m) {
  if (!m || typeof m !== "object" || !m.einstellungen || typeof m.einstellungen !== "object" || !("vertretungArt" in m.einstellungen)) return m;
  const { vertretungArt: _v, ...rest } = m.einstellungen; // eslint-disable-line no-unused-vars
  return { ...m, einstellungen: rest };
}

/**
 * W214: Betriebsprotokoll-Zeilen für eine Änderung der Art der Vertretung — nur die Art (ohne Person; wer, steht im Protokollkopf).
 * @param {any} altB @param {any} neuB @returns {string[]}
 */
export function vertretungArtProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((x) => x && typeof x === "object");
  const artVon = (m) => (m && m.einstellungen && typeof m.einstellungen === "object" && m.einstellungen.vertretungArt
    && typeof m.einstellungen.vertretungArt === "object" && VERTRETUNG_ARTEN.includes(m.einstellungen.vertretungArt.art) ? m.einstellungen.vertretungArt.art : "keine");
  const alt = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  for (const m of betriebe(neuB)) {
    const a = alt.get(m.id);
    if (a && artVon(a) !== artVon(m)) zeilen.push(`Art der Vertretung: ${artVon(m)} (Betrieb ${String(m.id).slice(0, 40)})`);
  }
  return zeilen;
}

/* Planfreigabe als Pflicht (WP-23): `einstellungen.planFreigabePflicht` und `einstellungen.brEntwurfVerbergen`
   (WP-23 Option C, Betreiberentscheidung 2026-12-19, § 6.4 br-rechte=JA).
   Eingeschaltet (oder mit mindestens einer Freigabe) sehen Beschäftigte die
   Einteilungen eines nicht freigegebenen Monats nicht (planfreigabe.mjs,
   sicht.mjs); mit `brEntwurfVerbergen: true` gilt das ebenso für den Betriebsrat.
   Schalten darf, wer org.edit UND plan.publish hat (Leitung — nicht Planung,
   nicht die Altrolle „kunde“); für alle anderen ohne org.edit bleibt der
   gespeicherte Wert. Erwartet wird true oder false, alles andere weist der
   Server ab. Wann und von wem (planFreigabePflicht), setzt der Server;
   mitgeschickte Werte dafür zählen nicht. Fehlt ein Feld in der Übermittlung,
   bleibt der gespeicherte Wert (ein Client, der `einstellungen` ohne das Feld
   zurückschickt, schaltet nichts aus). */
const PLANFREIGABE_ZEIT = ["planFreigabePflichtGeaendertAm", "planFreigabePflichtGeaendertVon"];
function planFreigabeZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object") return { mandant: neuM };
  const altE = altM && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  /* Fehlt `einstellungen` oder ist es kein echtes Objekt (Array, null, Text, Zahl), gilt wie bei einem fehlenden Feld der
     gespeicherte Stand — sonst schaltete die Planung den Entwurfsschutz über `{ ...[] } -> {}` ab (Delta-Review WP-23b / W13B). */
  if (!istObjekt(neuM.einstellungen)) {
    if (!altM || !istObjekt(altM.einstellungen)) return { mandant: neuM };
    return { mandant: { ...neuM, einstellungen: { ...altE } } };
  }
  const e = { ...neuM.einstellungen };
  const pflichtZurueck = () => {
    if ("planFreigabePflicht" in altE) e.planFreigabePflicht = altE.planFreigabePflicht; else delete e.planFreigabePflicht;
    for (const k of PLANFREIGABE_ZEIT) { if (k in altE) e[k] = altE[k]; else delete e[k]; }
  };
  const brZurueck = () => {
    if ("brEntwurfVerbergen" in altE) e.brEntwurfVerbergen = altE.brEntwurfVerbergen; else delete e.brEntwurfVerbergen;
  };
  if (!darf(rolle, "org.edit")) {
    pflichtZurueck();
    brZurueck();
    return { mandant: { ...neuM, einstellungen: e } };
  }
  const geschickt = Object.prototype.hasOwnProperty.call(e, "planFreigabePflicht") ? e.planFreigabePflicht : altE.planFreigabePflicht;
  if (geschickt === undefined || geschickt === null) {
    pflichtZurueck();
  } else if (typeof geschickt !== "boolean") {
    return { grund: "Planfreigabe: erwartet wird true oder false." };
  } else if (geschickt === (altE.planFreigabePflicht === true)) {
    pflichtZurueck();
  } else {
    /* RB-3: Der Schalter entscheidet, ob Entwürfe vor Beschäftigten verborgen sind — also über den
       Veröffentlichungsstand. Ihn umlegen darf nur, wer auch verbindlich freigeben darf (plan.publish); die
       Altrolle „kunde" hat org.edit, aber nicht plan.publish. */
    if (!darfPlanFreigeben(rolle)) return { grund: PLAN_FREIGEBEN_GRUND };
    e.planFreigabePflicht = geschickt;
    e.planFreigabePflichtGeaendertAm = new Date().toISOString();
    e.planFreigabePflichtGeaendertVon = sitzung.person === undefined ? null : sitzung.person;
  }
  const hatBr = Object.prototype.hasOwnProperty.call(e, "brEntwurfVerbergen");
  if (!hatBr || e.brEntwurfVerbergen === undefined || e.brEntwurfVerbergen === null) {
    brZurueck();
  } else if (typeof e.brEntwurfVerbergen !== "boolean") {
    return { grund: "Entwurfsfilter für den Betriebsrat: erwartet wird true oder false." };
  } else if (e.brEntwurfVerbergen === (altE.brEntwurfVerbergen === true)) {
    brZurueck();
  } else {
    /* Wie planFreigabePflicht: über den Entwurfsstand entscheidet nur org.edit UND plan.publish. */
    if (!darfPlanFreigeben(rolle)) return { grund: PLAN_FREIGEBEN_GRUND };
  }
  return { mandant: { ...neuM, einstellungen: e } };
}

/* Freigaben (WP-23b, M2): `freigaben[JJJJ-MM]` hält den Entwurfsfilter am Leben (planfreigabe.mjs: ein
   freigegebener Monat genügt). Wer die Freigaben löschen kann, schaltet den Schutz ab — auch die Planung, die
   ihn nicht ausschalten dürfte. Deshalb:
   - Form: ein Objekt, neue oder geänderte Schlüssel `JJJJ-MM` mit einem Objekt als Wert; sonst abgewiesen.
     Fehlt das Feld (oder ist es null), bleibt der gespeicherte Stand.
   - Entfernen (Schlüssel fehlt oder Wert nicht wahr): nur mit org.edit. Für alle anderen kommt der gespeicherte
     Eintrag stillschweigend zurück (wie bei den übrigen Rechten).
   - Einrasten: Verliert ein Betrieb damit seine letzte Freigabe, setzt der Server `planFreigabePflicht` auf true,
     Wann/Wer vom Server — der Schutz fällt nicht stillschweigend weg. */
const FREIGABE_MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const FREIGABE_GRUND = "Freigaben: erwartet wird ein Objekt mit Einträgen je Monat (JJJJ-MM).";
/* RB-1: der eine Absagetext für jeden Freigabeweg ohne plan.publish. */
export const PLAN_FREIGEBEN_GRUND = "Dienstpläne verbindlich freigeben dürfen nur Leitung und Planung (plan.publish).";

/* RB-1: Der Planstand zum Freigabezeitpunkt (m.planstaende[JJJJ-MM]) gehört zur Freigabe. Ohne plan.publish
   ist eine Änderung daran eine Absage; ein fehlendes oder unverändertes Feld stört nicht. */
function planstaendeZusammen(altM, neuM, rolle) {
  if (!neuM || typeof neuM !== "object" || darfPlanFreigeben(rolle)) return {};
  if (!Object.prototype.hasOwnProperty.call(neuM, "planstaende") || neuM.planstaende === undefined) return {};
  const alt = altM && altM.planstaende && typeof altM.planstaende === "object" ? altM.planstaende : {};
  const neu = neuM.planstaende && typeof neuM.planstaende === "object" ? neuM.planstaende : {};
  return gleichJson(alt, neu) ? {} : { grund: PLAN_FREIGEBEN_GRUND };
}

/* RB-3: der Absagetext für eine unmittelbar eingetragene, geänderte oder entfernte Krankheit ohne Recht zur endgültigen Bestätigung. */
export const KRANK_ENDGUELTIG_GRUND = "Krank-Abwesenheiten eintragen, ändern oder entfernen (endgültige Bestätigung) dürfen nur Planung und Leitung.";

/* RB-3 (Betreiberentscheidung 2026-11-11): Planung und Leitung tragen eine Krankheit über PUT /api/bestand
   unmittelbar als Abwesenheit ein — das ist selbst die endgültige Bestätigung (RB-2). Eine Rolle mit
   Vollschreibrecht OHNE dieses Recht (die Altrolle „kunde") darf keine Krank-Abwesenheit anlegen, keine andere
   Abwesenheit zu „krank“ machen und eine wirksame (gespeicherte) Krank-Abwesenheit weder ändern (Art, Person,
   Zeitraum, halber Tag, Stunden, jedes andere Feld) noch entfernen — das hebt eine endgültige Bestätigung
   mittelbar auf (Review PR #206). Erlaubt bleibt nur eine geänderte Anmerkung (`notiz`); Abwesenheiten
   anderer Art legt sie weiter an und ändert sie. Fehlt das Feld `abwesenheiten`, gilt es als unverändert. */
const ohneNotiz = (a) => JSON.stringify(Object.keys(a).filter((k) => k !== "notiz").sort().map((k) => [k, a[k]]));
function krankUnmittelbarZusammen(altM, neuM, rolle) {
  if (krankSchrittErlaubt(rolle, "endgueltig")) return {};
  if (!neuM || typeof neuM !== "object" || !Array.isArray(neuM.abwesenheiten)) return {};
  const istE = (a) => !!a && typeof a === "object" && !Array.isArray(a);
  const alt = new Map((altM && Array.isArray(altM.abwesenheiten) ? altM.abwesenheiten : [])
    .filter(istE).map((a) => [String(a.id), a]));
  const neu = new Map(neuM.abwesenheiten.filter(istE).map((a) => [String(a.id), a]));
  for (const e of neu.values()) {
    if (e.art !== "krank") continue;
    const v = alt.get(String(e.id));
    if (!v || v.art !== "krank") return { grund: KRANK_ENDGUELTIG_GRUND };          // neu oder zu „krank“ gemacht
  }
  for (const [id, v] of alt) {
    if (v.art !== "krank") continue;
    const e = neu.get(id);
    if (!e || ohneNotiz(e) !== ohneNotiz(v)) return { grund: KRANK_ENDGUELTIG_GRUND }; // entfernt oder geändert
  }
  return {};
}
/** @returns {{ grund?: string, mandant?: any }} */
function freigabenZusammen(altM, neuM, sitzung, rolle) {
  if (!neuM || typeof neuM !== "object") return { mandant: neuM };
  const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const altF = altM && istObj(altM.freigaben) ? altM.freigaben : {};
  const geschickt = neuM.freigaben;
  if (geschickt === undefined || geschickt === null) {
    if (!Object.keys(altF).length && !(altM && "freigaben" in altM)) return { mandant: neuM };
    return { mandant: { ...neuM, freigaben: altF } };
  }
  if (!istObj(geschickt)) return { grund: FREIGABE_GRUND };
  for (const [k, v] of Object.entries(geschickt)) {
    if (Object.prototype.hasOwnProperty.call(altF, k) && gleichJson(altF[k], v)) continue;
    if (!FREIGABE_MONAT.test(k) || !istObj(v)) return { grund: FREIGABE_GRUND };
  }
  const neuF = { ...geschickt };
  /* RB-1: Freigeben, erneut freigeben (neuer Stand) und jede andere Änderung an einem Eintrag nur mit
     plan.publish (darfPlanFreigeben) — ausdrücklich geprüft, nicht nur über den Schreibumfang. Eine Rolle
     ohne das Recht bekommt eine Absage; nichts davon wird gespeichert. */
  const freigeben = darfPlanFreigeben(rolle);
  if (!freigeben && Object.keys(neuF).some((k) => !gleichJson(altF[k], neuF[k])))
    return { grund: PLAN_FREIGEBEN_GRUND };
  /* Zurücknehmen: org.edit (WP-23b) und plan.publish. Für alle anderen kommt der gespeicherte Eintrag zurück. */
  if (!darf(rolle, "org.edit") || !freigeben)
    for (const k of Object.keys(altF)) if (MONAT_FORM_WAHR(altF, k) && !neuF[k]) neuF[k] = altF[k];
  let mandant = { ...neuM, freigaben: neuF };
  if (freigegebeneMonate({ freigaben: altF }).size > 0 && freigegebeneMonate({ freigaben: neuF }).size === 0
    && !planFreigabePflicht(mandant)) {
    const e = mandant.einstellungen && typeof mandant.einstellungen === "object" ? { ...mandant.einstellungen }
      : (altM && altM.einstellungen && typeof altM.einstellungen === "object" ? { ...altM.einstellungen } : {});
    e.planFreigabePflicht = true;
    e.planFreigabePflichtGeaendertAm = new Date().toISOString();
    e.planFreigabePflichtGeaendertVon = sitzung.person === undefined ? null : sitzung.person;
    mandant = { ...mandant, einstellungen: e };
  }
  return { mandant };
}
const MONAT_FORM_WAHR = (f, k) => /^\d{4}-\d{2}$/.test(k) && !!f[k];

/** Wie viele Freigaben wurden zurückgenommen (für das Betriebsprotokoll, ohne Inhalt)? */
export function freigabeRuecknahmen(altB, neuB) {
  const liste = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((m) => m && typeof m === "object");
  const neu = new Map(liste(neuB).map((m) => [m.id, freigegebeneMonate(m)]));
  let n = 0;
  for (const m of liste(altB)) {
    const jetzt = neu.get(m.id);
    if (!jetzt) continue;
    for (const k of freigegebeneMonate(m)) if (!jetzt.has(k)) n++;
  }
  return n;
}

/* Einwilligungen nach dem Mutterschutzgesetz an der Person (Nutzerentscheidung,
   WP-11): § 5 Abs. 2 (Art „nacht", 20–22 Uhr) und § 6 Abs. 1 (Art „sonntag"),
   Zeitraum ab/bis, optional „behördliche Genehmigung liegt vor" (§ 28).
   Schreiben nur die Rollen, die Schutzmerkmale schreiben (Planung, Leitung,
   Kundenrolle — der volle Schreibumfang; alle anderen bekommen das Feld nicht
   und füllen es aus dem gespeicherten Stand). Der Server prüft die Form und
   setzt an jedem neuen oder geänderten Eintrag, wann und von wem. */
const EINWILLIGUNG_FELDER = ["art", "ab", "bis", "genehmigung", "geaendertAm", "geaendertVon"];
/** @returns {{ grund?: string, mandant?: any }} */
function einwilligungenZusammen(altM, neuM, sitzung) {
  if (!neuM || !Array.isArray(neuM.personen)) return { mandant: neuM };
  if (altM && altM.personen === neuM.personen) {
    const f = personenFakten(altM.personen);
    if (f && f.eindeutig && !f.hatEinwilligungen) return { mandant: neuM };
  }
  const alt = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
  const grund = "Einwilligungen (Mutterschutz): erwartet wird eine Liste aus { art: \"nacht\" oder \"sonntag\", ab, bis (Pflicht, nicht vor ab), genehmigung }.";
  const istTag = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  let fehler = null;
  let geaendert = false;
  const personen = neuM.personen.map((p) => {
    if (fehler || !p || typeof p !== "object" || !Object.prototype.hasOwnProperty.call(p, "mutterschutzEinwilligungen")) return p;
    const a = alt.get(String(p.id));
    const vorher = a && Array.isArray(a.mutterschutzEinwilligungen) ? a.mutterschutzEinwilligungen : [];
    const l = p.mutterschutzEinwilligungen;
    if (l === null || (Array.isArray(l) && !l.length)) { const q = { ...p }; if (vorher.length) q.mutterschutzEinwilligungen = []; else delete q.mutterschutzEinwilligungen; geaendert = true; return q; }
    if (gleich(l, vorher)) return p;
    if (!Array.isArray(l) || l.length > 20) { fehler = grund; return p; }
    const sauber = [];
    for (const e of l) {
      if (!e || typeof e !== "object" || Array.isArray(e) || Object.keys(e).some((k) => !EINWILLIGUNG_FELDER.includes(k))
        || !EINWILLIGUNG_ARTEN.includes(e.art) || !istTag(e.ab)
        || !(istTag(e.bis) && e.bis >= e.ab)                                   // Ende Pflicht (Review N1)
        || !(e.genehmigung === undefined || typeof e.genehmigung === "boolean")) { fehler = grund; return p; }
      const kern = { art: e.art, ab: e.ab, bis: e.bis || null, ...(e.genehmigung ? { genehmigung: true } : {}) };
      const gleicherAlter = vorher.find((v) => v && v.art === kern.art && v.ab === kern.ab && (v.bis || null) === kern.bis && !!v.genehmigung === !!kern.genehmigung);
      /* Nicht rückwirkend (Nachprüfung 9717ddf): Eine neue Einwilligung beginnt frühestens heute;
         ein bestehender Beginn darf bleiben (etwa beim Verlängern), aber nicht vorverlegt werden. */
      if (!gleicherAlter && kern.ab < heuteBerlin() && !vorher.some((v) => v && v.art === kern.art && v.ab === kern.ab)) {
        fehler = "Einwilligungen (Mutterschutz): Eine neue Einwilligung beginnt frühestens heute — rückwirkend lässt sie sich nicht erfassen."; return p; }
      sauber.push(gleicherAlter ? gleicherAlter
        : { ...kern, geaendertAm: new Date().toISOString(), geaendertVon: sitzung.person === undefined ? null : sitzung.person });
    }
    geaendert = true;
    return { ...p, mutterschutzEinwilligungen: sauber };
  });
  return fehler ? { grund: fehler } : { mandant: geaendert ? { ...neuM, personen } : neuM };
}

/** Wie viele Personen haben geänderte Einwilligungen (für das Betriebsprotokoll, ohne Inhalt)? */
export function einwilligungsAenderungen(altB, neuB) {
  const liste = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter((m) => m && typeof m === "object");
  const altP = new Map();
  for (const m of liste(altB)) for (const p of (Array.isArray(m.personen) ? m.personen : [])) if (p) altP.set(`${m.id}|${p.id}`, p.mutterschutzEinwilligungen || []);
  let n = 0;
  for (const m of liste(neuB)) for (const p of (Array.isArray(m.personen) ? m.personen : []))
    if (p && !gleich(altP.get(`${m.id}|${p.id}`) || [], p.mutterschutzEinwilligungen || [])) n++;
  return n;
}

/** Den Betrieb finden, auf den die Sitzung zeigt.
    W225: Trägt die Sitzung eine Betriebskennung (`mandantId`), entscheidet sie — genau ein Betrieb mit dieser Kennung,
    sonst keiner; nennt sie auch eine Stelle, muss es dieselbe sein. So greift auch ein Bestand, der zwischen Prüfung und
    Verwendung neu gelesen wurde (Betreiber hat umsortiert), nie über einen verschobenen Index in einen anderen Betrieb.
    Ohne Kennung gilt die Position; eine Stelle außerhalb einer Liste mit mehreren Betrieben ergibt keinen Betrieb mehr (bis W225: still der erste Betrieb des Raums). Fehlt die Stelle ganz, ist es 0. */
export function eigenerMandant(bestand, sitzung) {
  const ort = betriebsStelle(bestand, sitzung);
  return ort ? bestand.mandanten[ort.index] : null;
}

/** W225: Stelle des Betriebs dieser Sitzung im Bestand ({ index }) — oder null. Siehe eigenerMandant. */
function betriebsStelle(bestand, sitzung) {
  if (!bestand || !Array.isArray(bestand.mandanten) || !bestand.mandanten.length || !sitzung) return null;
  const liste = bestand.mandanten;
  if (typeof sitzung.mandantId === "string" && sitzung.mandantId) {
    let treffer = -1;
    for (let j = 0; j < liste.length; j++) {
      if (liste[j] && liste[j].id === sitzung.mandantId) {
        if (treffer !== -1) return null;   // doppelte Kennung: nicht eindeutig
        treffer = j;
      }
    }
    if (treffer === -1) return null;
    /* Nennt die Sitzung zusätzlich eine Stelle, muss sie dieselbe sein — sonst ist die Sitzung nicht eindeutig
       (fail-closed wie mandantPruefen). Ausnahme: eine Liste mit genau einem Betrieb (Sicht, Übermittlung). */
    const rohK = sitzung.betrieb;
    if (liste.length > 1 && rohK !== undefined && rohK !== null && Number(rohK) !== treffer) return null;
    return { index: treffer };
  }
  const roh = sitzung.betrieb;
  const i = roh === undefined || roh === null ? 0 : Number(roh);
  if (Number.isInteger(i) && i >= 0 && i < liste.length) return { index: i };
  /* Eine Liste mit genau einem Betrieb (ein Raum mit einem Betrieb, eine Sicht, eine Übermittlung nach
     einzigerEigenerBetrieb) ist eindeutig — wie bisher. Bei mehreren wird nicht geraten. */
  return liste.length === 1 ? { index: 0 } : null;
}

/* --------------------------------------------------------------------------
   SCHREIBEN — was darf zurück?

   Der Kniff: Statt den übermittelten Bestand zu prüfen und bei einem
   Verstoß abzulehnen, wird er gar nicht erst übernommen. Der gespeicherte
   Stand ist die Grundlage, und aus der Übermittlung wandern nur die
   erlaubten Felder hinein.

   Das ist strenger als eine Prüfung und zugleich freundlicher: Eine
   Oberfläche, die versehentlich zu viel mitschickt, verursacht keinen
   Fehler — der Überschuss wird schlicht verworfen.
   -------------------------------------------------------------------------- */

/* Felder, die bestandFuerRolle je nach Rolle entfernt. Was beim Lesen nicht
   mitkommt, darf beim Schreiben nicht verschwinden — sonst löscht jeder
   Speichervorgang genau das, was die Rolle nie zu Gesicht bekam.

   Das war ein echter Fehler: Seit der Einführung der Leseschicht entfernte
   jeder Schreibvorgang der Leitung das betriebsweite Protokoll, weil es in
   ihrer Antwort nicht enthalten war. Aufgefallen ist es erst, als die
   Zerlegung nach Monaten daraus Scheinkonflikte machte — zwei Planer
   „änderten" beide den Kern, obwohl keiner ihn angefasst hatte. */
const GEFILTERTE_FELDER = ["betreiber", "rechnungen", "tarife", "protokoll"];

function verlorenesZurueck(gespeichert, uebermittelt) {
  if (!gespeichert || typeof gespeichert !== "object") return uebermittelt;
  if (!uebermittelt || typeof uebermittelt !== "object") return uebermittelt;
  const aus = { ...uebermittelt };
  for (const feld of GEFILTERTE_FELDER) {
    if (!(feld in uebermittelt) && feld in gespeichert) aus[feld] = gespeichert[feld];
  }
  /* Dasselbe je Betrieb: mitarbeiter und betriebsrat bekommen protokoll und
     aenderungen nicht — die dürfen ihnen nicht abhandenkommen. */
  if (Array.isArray(aus.mandanten) && Array.isArray(gespeichert.mandanten)) {
    aus.mandanten = aus.mandanten.map((m) => {
      if (!m || !m.id) return m;
      const alt = gespeichert.mandanten.find((x) => x && x.id === m.id);
      /* Ein Betrieb, den es gespeichert nicht gibt, kommt ohne Vertragsfelder
         an. Sonst ließe sich ein zweiter Mandant mit erfundenem Status oder
         Selbststart-Merkmalen einschleusen — der gespeicherte Betrieb bleibt
         davon unberührt (siehe unten), aber der Löschlauf soll auch im Kern
         nichts vorfinden, was der Server nicht selbst geschrieben hat. */
      if (!alt) {
        const ohne = { ...m };
        for (const feld of [...VERTRAGSFELDER, ...BETREIBERSTAMM]) delete ohne[feld];
        return ohne;
      }
      const zusammen = { ...m };
      for (const feld of ["protokoll", "aenderungen"]) {
        if (!(feld in m) && feld in alt) zusammen[feld] = alt[feld];
      }
      /* Vertragsfelder gehen immer auf den gespeicherten Stand zurück —
         nicht nur, wenn sie fehlen. Ein Betrieb bekommt sie zu sehen, aber
         ändern darf sie nur der Betreiber, und der nimmt diesen Weg nicht. */
      for (const feld of [...VERTRAGSFELDER, ...BETREIBERSTAMM]) {
        if (feld in alt) zusammen[feld] = alt[feld];
        else delete zusammen[feld];
      }
      return zusammen;
    });
    /* Betriebe, die der Rolle nicht ausgeliefert wurden, bleiben bestehen. */
    for (const alt of gespeichert.mandanten) {
      if (alt && alt.id && !aus.mandanten.some((m) => m && m.id === alt.id))
        aus.mandanten.push(alt);
    }
  }
  return aus;
}

/* Wer Rollen vergibt, tut das über den gewöhnlichen Schreibweg: Die
   Oberfläche schickt den Betrieb mit geänderter `rolle` an einer Person.
   Der Server muss die Änderung deshalb selbst finden.

   Eine generische Kundenrolle zählt als Leitung — sie hat denselben
   Schreibumfang und soll darum auch dieselbe Vergabehöhe haben, nicht
   mehr. */
export function rollenwechselErlaubt(gespeichert, uebermittelt, sitzung) {
  const rolle = sitzung.rolle === "kunde" ? "leitung" : sitzung.rolle;
  if (!RANG[rolle]) return { ok: true, grund: null };
  const alt = eigenerMandant(gespeichert, sitzung);
  const neu = eigenerMandant(uebermittelt, sitzung);
  /* Ohne beide Seiten gibt es keinen Wechsel zu erkennen — ein neu
     angelegter Betrieb bringt sein Personal mit und wird anderswo
     geprüft. */
  /* W225: Hat der gespeicherte Stand Betriebe, findet die Sitzung darin aber keinen eindeutigen, wird nichts
     durchgelassen (vorher fiel eigenerMandant still auf den ersten Betrieb zurück). */
  if (!alt && gespeichert && Array.isArray(gespeichert.mandanten) && gespeichert.mandanten.length)
    return { ok: false, grund: "Dieser Zugang ist keinem Betrieb eindeutig zugeordnet." };
  if (!alt || !neu) return { ok: true, grund: null };

  /* Bis 2026-11 galt hier eine Ausnahme: In einem Betrieb OHNE Personen durfte jede schreibende Sitzung Personen mit
     beliebiger Rolle anlegen — so speicherte die Oberfläche die erste Leitungsperson. Die Ausnahme hing allein an
     „keine Personen“: Ein Planungscode ohne Person konnte sich so eine Leitung anlegen, und ein eingerichteter
     Betrieb, dessen Personen verloren gingen, war wieder offen.

     E-D2 (Betreiberentscheidung 2026-11-13): gestrichen. Die erste Leitungsperson legt der Server bei der
     Erstanmeldung an (lib/erstleitung.mjs), BEVOR es eine Sitzung gibt; kein Weg braucht die Ausnahme mehr. Der Rang
     gilt jetzt auch im leeren Betrieb — auch dann, wenn dort (noch) niemand ist.
     Einzige Ausnahme: ein Bestandsbetrieb (weder Regime- noch Erstanmeldemarke, also vor dieser Änderung angelegt) bei
     ausgeschaltetem Schalter CENTRIC_ERSTLEITUNG_STRENG (lib/erstleitung.mjs). daten.mjs setzt dafür `ersteinrichtungAltweg` an der Sitzung —
     am Server ermittelt, nie aus einer Anfrage; fehlt der Vermerk, gilt der Rang. */
  if (sitzung.ersteinrichtungAltweg === true && (!Array.isArray(alt.personen) || alt.personen.length === 0))
    return { ok: true, grund: null };
  if (Array.isArray(alt.personen) && Array.isArray(neu.personen)
    && ((alt.personen === neu.personen && personenFakten(alt.personen)?.eindeutig)
      || (sichtPersonenQuelle(neu.personen)?.quelle === alt.personen))) {
    return { ok: true, grund: null, person: null };
  }
  const rv = pruefeRollenwechsel(Array.isArray(alt.personen) ? alt.personen : [], neu.personen, rolle, { rangStatus: zweiteFreigabeAn() || lohnStandardJetzt(alt) || ausnahmeGesetzlichAn() || lohnfreigabePersonAn() });
  if (!rv.ok) return rv;
  /* WP-I16: Die Rollenvergabe hebelt die Pause des Betriebsrats nicht aus (betriebsratKontenSperre). */
  const sp = betriebsratKontenSperre(alt, neu);
  return sp.ok ? rv : { ...rv, ok: false, grund: sp.grund };
}

/* Abgeleitete Personenfelder (planungsregeln, sichtbereich) entstehen beim
   Lesen und werden nie gespeichert — mitgeschickt, verändert oder gelöscht
   bleiben sie ohne Wirkung (Commit S1). */
export function abgeleiteteEntfernen(uebermittelt) {
  if (!uebermittelt || typeof uebermittelt !== "object" || !Array.isArray(uebermittelt.mandanten)) return uebermittelt;
  const ohne = (p) => (p && typeof p === "object" && ABGELEITETE_PERSONENFELDER.some((f) => Object.prototype.hasOwnProperty.call(p, f))
    ? Object.fromEntries(Object.entries(p).filter(([k]) => !ABGELEITETE_PERSONENFELDER.includes(k))) : p);
  /* sichtIstDaten (E1) entsteht nur in der Antwort — wie die abgeleiteten
     Personenfelder wird es vor dem Zusammenführen entfernt, nie gespeichert. */
  /* Ebenso die Auswertung für den Betriebsrat (WP-27). */
  const ohneVermerk = (m) => {
    /* Ebenso die Markierung „Besetzung klärungsbedürftig“ (RB-5, klaerung.mjs): mitgeschickt, verändert oder
       gelöscht ohne Wirkung — sie entsteht beim Lesen allein aus den offenen Fällen. */
    /* Ebenso der Hinweis „Fest eingeplant“ der Beschäftigten (WP-I7 Teil 7, sicht.mjs festEingeplantEigene): nie gespeichert. */
    /* Ebenso der Geltungsbereich des Betriebsrats ohne Personenbindung (F26/W171, sicht.mjs brGeltung). */
    if (!m || typeof m !== "object" || (!("sichtIstDaten" in m) && !("auswertungBetriebsrat" in m) && !("klaerung" in m) && !("festEingeplant" in m) && !("eigeneEinsatzorte" in m) && !("sichtGeltung" in m) && !("sichtStandard" in m) && !("sichtVertretungArt" in m) && !("sichtPersonalansatz" in m))) return m;
    const { sichtIstDaten, auswertungBetriebsrat, klaerung, festEingeplant, eigeneEinsatzorte, sichtGeltung, sichtStandard, sichtVertretungArt, sichtPersonalansatz, ...rest } = m; // eslint-disable-line no-unused-vars
    return rest;
  };
  /* F23 (d), W179 Korrektur X: Der Vermerk der Sperrmenge eines Löschlaufs (aufbewahrung.zuletztGesperrt) setzt nur der
     Server (aufbewahrung.mjs raeumen mit sperrVermerk). Mitgeschickt — voller PUT, Teilweg — bleibt er ohne Wirkung; auf
     beiden Seiten entfernt, damit ein gespeicherter Vermerk beim Zurückschreiben nicht als Änderung gilt. Der Löschlauf
     der Leitung setzt ihn nach dem Zusammenführen selbst wieder (daten.mjs). */
  const ohneSperrVermerk = (m) => {
    const a = m && typeof m === "object" ? m.aufbewahrung : null;
    if (!a || typeof a !== "object" || Array.isArray(a) || !("zuletztGesperrt" in a)) return m;
    const { zuletztGesperrt, ...rest } = a; // eslint-disable-line no-unused-vars
    return { ...m, aufbewahrung: rest };
  };
  let mGeaendert = false;
  const mandanten = new Array(uebermittelt.mandanten.length);
  for (let i = 0; i < uebermittelt.mandanten.length; i++) {
    const m0 = uebermittelt.mandanten[i];
    const m = ohneSperrVermerk(ohneVermerk(m0));
    let erg = m;
    if (m && typeof m === "object" && Array.isArray(m.personen)) {
      let neuPersonen = null;
      for (let j = 0; j < m.personen.length; j++) {
        const p = m.personen[j];
        const o = ohne(p);
        if (o !== p) {
          if (!neuPersonen) neuPersonen = m.personen.slice();
          neuPersonen[j] = o;
        }
      }
      if (neuPersonen) erg = { ...m, personen: neuPersonen };
    }
    mandanten[i] = erg;
    if (erg !== m0) mGeaendert = true;
  }
  return mGeaendert ? { ...uebermittelt, mandanten } : uebermittelt;
}

const normMailWert = (v) => (typeof v === "string" ? v.trim() || null : null);
const istMailFeldWert = (v) => v === undefined || v === null || typeof v === "string";
const ADRESS_AENDERUNGEN_MAX = 200;

/** SI-01: Echte Änderungen an `personen[].email` serverseitig und fälschungssicher festhalten
    (`emailGeaendert`, `emailVorher` und `m.adressAenderungen`). Klientseitige Angaben für diese
    Vermerkfelder werden nie übernommen; Anonymisierung erzeugt keinen Adressänderungs-Vermerk. */
function adressAenderungenNachziehen(altM, neuM, jetztIso = new Date().toISOString()) {
  if (!istObjekt(altM) || !istObjekt(neuM)) return neuM;
  const altPersonen = Array.isArray(altM.personen) ? altM.personen : null;
  const neuPersonen = Array.isArray(neuM.personen) ? neuM.personen : null;
  const altListe = Array.isArray(altM.adressAenderungen) ? altM.adressAenderungen : null;
  let personenGeaendert = false;
  let naechstPersonen = neuPersonen;
  const neueEintraege = [];
  if (altPersonen && neuPersonen) {
    const altNachId = new Map(altPersonen.filter(istObjekt).map((p) => [String(p.id), p]));
    for (let i = 0; i < neuPersonen.length; i++) {
      const p = neuPersonen[i];
      if (!istObjekt(p)) continue;
      const altP = altNachId.get(String(p.id));
      if (!altP || altP.anonym === true || p.anonym === true) continue;
      const altRoh = hat(altP, "email") ? altP.email : undefined;
      const neuRoh = hat(p, "email") ? p.email : undefined;
      const vergleichbar = istMailFeldWert(altRoh) && istMailFeldWert(neuRoh);
      const altMail = normMailWert(altRoh);
      const neuMail = normMailWert(neuRoh);
      if (vergleichbar && altMail !== neuMail) {
        if (naechstPersonen === neuPersonen) naechstPersonen = neuPersonen.slice();
        naechstPersonen[i] = { ...p, emailGeaendert: jetztIso, emailVorher: altMail };
        personenGeaendert = true;
        neueEintraege.push({ personId: altP.id, von: altMail, nach: neuMail, zeit: jetztIso });
        continue;
      }
      const hatAltG = hat(altP, "emailGeaendert");
      const hatAltV = hat(altP, "emailVorher");
      const gleichG = hat(p, "emailGeaendert") === hatAltG && (!hatAltG || gleichJson(p.emailGeaendert, altP.emailGeaendert));
      const gleichV = hat(p, "emailVorher") === hatAltV && (!hatAltV || gleichJson(p.emailVorher, altP.emailVorher));
      if (!gleichG || !gleichV) {
        if (naechstPersonen === neuPersonen) naechstPersonen = neuPersonen.slice();
        const kopie = { ...p };
        if (hatAltG) kopie.emailGeaendert = altP.emailGeaendert; else delete kopie.emailGeaendert;
        if (hatAltV) kopie.emailVorher = altP.emailVorher; else delete kopie.emailVorher;
        naechstPersonen[i] = kopie;
        personenGeaendert = true;
      }
    }
  }
  let aendGeaendert = false;
  let naechstAend = neuM.adressAenderungen;
  let loescheAend = false;
  if (neueEintraege.length > 0) {
    naechstAend = [...neueEintraege, ...(altListe || [])].slice(0, ADRESS_AENDERUNGEN_MAX);
    aendGeaendert = true;
  } else if (hat(altM, "adressAenderungen")) {
    if (neuM.adressAenderungen !== altM.adressAenderungen) {
      naechstAend = altM.adressAenderungen;
      aendGeaendert = true;
    }
  } else if (hat(neuM, "adressAenderungen")
    && !(Array.isArray(neuM.adressAenderungen) && neuM.adressAenderungen.length === 0)) {
    loescheAend = true;
    aendGeaendert = true;
  }
  if (!personenGeaendert && !aendGeaendert) return neuM;
  const aus = { ...neuM };
  if (personenGeaendert) aus.personen = naechstPersonen;
  if (loescheAend) delete aus.adressAenderungen;
  else if (aendGeaendert) aus.adressAenderungen = naechstAend;
  return aus;
}

/** Zusammenführen für jede Rolle — das Ergebnis trägt session: null
    (Commit D1b): Ein mitgeschickter Inhalt wird verworfen, ein gespeicherter
    Altinhalt beim Schreiben bereinigt. session am Betrieb (Commit D1c)
    verschwindet auf beiden Seiten schon vorher — sonst hielte die
    Einheitsprüfung einen Altinhalt für eine Änderung und wiese ab. */
export function zusammenfuehren(gespeichert, uebermitteltRoh, sitzung, optionen = {}) {
  offenePruefung = null;
  /* WP-48.3 (Befund WP48-TEILSPEICHERUNG.md §7): Abgeleitete Felder werden nie gespeichert. Trägt ein
     gespeicherter Altinhalt trotzdem eines (planungsregeln, sichtbereich an einer Person), galt das unveränderte
     Zurückschreiben als Änderung — die Schichtverantwortung bekam 403, die Teilspeicherung erbte das. Deshalb
     auf beiden Seiten dieselbe Entfernung: Ohne Wirkung bleibt ein abgeleitetes Feld jetzt auch im Altinhalt;
     der nächste Schreibvorgang räumt es weg. Keine Rechteprüfung ändert sich — verglichen wird nur Gleiches mit Gleichem. */
  const aus = zusammenfuehrenKern(ohneBetriebsSession(abgeleiteteEntfernen(gespeichert)), ohneBetriebsSession(uebermitteltRoh), sitzung, optionen);
  const ergebnis0 = aus && typeof aus === "object" && !Array.isArray(aus) && !aus.verweigert
    ? { ...ohneBetriebsSession(aus), session: null } : aus;
  let ergebnis = angeboteNachziehen(gespeichert, ergebnis0, sitzung);
  /* Wertform von `anonym` an der einen Stelle für alle Rollen und Speicherwege (voll, Teile, Löschlauf). */
  const wertform = ergebnis && !ergebnis.verweigert ? anonymWertFehler(gespeichert, ergebnis) : null;
  if (wertform) ergebnis = { verweigert: wertform, code: ANONYM_UNGUELTIG_CODE, status: 422 };
  /* Ebenso die Wertform des Stundenübertrags (E-KONTO-3, Review R4). */
  const startform = ergebnis && !ergebnis.verweigert ? startsaldoWertFehler(gespeichert, ergebnis) : null;
  if (startform) ergebnis = { verweigert: startform, code: STARTSALDO_UNGUELTIG_CODE, status: 422 };
  /* Ebenso die Wertform der Arbeitszeitverteilung (Entscheidung 2026-12-12 Nr. 1, arbeitszeitverteilung.mjs). */
  const azvform = ergebnis && !ergebnis.verweigert ? arbeitszeitverteilungWertFehler(gespeichert, ergebnis) : null;
  if (azvform) ergebnis = { verweigert: azvform, code: AZV_UNGUELTIG_CODE, status: 422 };
  /* Lenk- und Ruhezeiten: Wertform (fahrzeiten-wert.mjs). */
  const fahrform = ergebnis && !ergebnis.verweigert ? fahrzeitenWertFehler(gespeichert, ergebnis) : null;
  if (fahrform) ergebnis = { verweigert: fahrform, code: FAHRZEIT_UNGUELTIG_CODE, status: 422 };
  /* Urlaubsangaben: Wertform; übernommene Ansprüche vergangener Jahre bleiben. */
  const urlform = ergebnis && !ergebnis.verweigert ? urlaubsfelderWertFehler(gespeichert, ergebnis, Number(heuteBerlin().slice(0, 4))) : null;
  if (urlform) ergebnis = { verweigert: urlform, code: URLAUB_UNGUELTIG_CODE, status: 422 };
  /* Selbstplanung: neue oder geänderte eigene Einträge mit den sperrenden Regeln des Browsers — für jede Rolle und
     jeden Speicherweg (selbstplanung-sperre.mjs). */
  const selbst = ergebnis && !ergebnis.verweigert ? selbstSperre(gespeichert, ergebnis, sitzung) : null;
  if (selbst) ergebnis = { verweigert: selbst.text, code: REGEL_SPERRE_CODE };
  /* Tausch mit festem Partner: Zustimmung der Gegenseite, für jede Rolle und jeden Speicherweg (tausch-gegenseite.mjs). */
  const gegenseite = ergebnis && !ergebnis.verweigert ? tauschGegenseiteSperre(gespeichert, ergebnis, sitzung) : null;
  if (gegenseite) ergebnis = { verweigert: gegenseite, code: TAUSCH_ZUSTIMMUNG_CODE, status: 422 };
  if (offenePruefung && ergebnis && typeof ergebnis === "object" && !ergebnis.verweigert) OFFENE_PRUEFUNG.set(ergebnis, offenePruefung);
  offenePruefung = null;
  return ergebnis;
}

function tauschGegenseiteSperre(gespeichert, ergebnis, sitzung) {
  if (!sitzung || !Array.isArray(ergebnis.mandanten) || !gespeichert || typeof gespeichert !== "object") return null;
  const altM = eigenerMandant(gespeichert, sitzung);
  const neuM = altM ? ergebnis.mandanten.find((x) => x && x.id === altM.id) : null;
  return neuM ? tauschZustimmungFehler(altM, neuM, sitzung.person) : null;
}

function selbstSperre(gespeichert, ergebnis, sitzung) {
  if (!sitzung || !Array.isArray(ergebnis.mandanten) || !gespeichert || typeof gespeichert !== "object") return null;
  const altM = eigenerMandant(gespeichert, sitzung);
  const neuM = altM ? ergebnis.mandanten.find((x) => x && x.id === altM.id) : null;
  return neuM ? selbstEintragSperre(altM, neuM, sitzung) : null;
}

/* Review W10 H-3, L-24 (einsatzangebot.mjs): Herkunftsmarke der Einsatzanfragen (nur Sitzungen mit plan.edit, nie vom
   Client) und Verfall offener Angebote, deren Zelle sich geändert hat — für jede Rolle nach dem Zusammenführen. */
function angeboteNachziehen(gespeichert, ergebnis, sitzung) {
  if (!ergebnis || typeof ergebnis !== "object" || ergebnis.verweigert || !Array.isArray(ergebnis.mandanten)) return ergebnis;
  const rolle = sitzung && typeof sitzung.rolle === "string" ? sitzung.rolle : null;
  const darfAnbieten = !!rolle && (darf(rolle, "plan.edit.all") || darf(rolle, "plan.edit.unit"));
  const alt = new Map((gespeichert && Array.isArray(gespeichert.mandanten) ? gespeichert.mandanten : [])
    .filter((m) => m && typeof m === "object").map((m) => [String(m.id), m]));
  const am = new Date().toISOString();
  let anders = false;
  const mandanten = ergebnis.mandanten.map((m) => {
    if (!m || typeof m !== "object") return m;
    const altM = alt.get(String(m.id)) || null;
    const n = angeboteVerfallen(altM, angebotsmarken(altM, m, { darfAnbieten, von: sitzung ? sitzung.person : null, am }));
    if (n !== m) anders = true;
    return n;
  });
  if (!anders) return ergebnis;
  const neu = { ...ergebnis, mandanten };
  if (OFFENE_PRUEFUNG.has(ergebnis)) OFFENE_PRUEFUNG.set(neu, OFFENE_PRUEFUNG.get(ergebnis));
  return neu;
}

/* Fachprüfung außerhalb (Review B2): Mit { fachpruefung: "aussen" } prüft
   zusammenfuehren nicht selbst, sondern legt die Eingaben ab; daten.mjs holt
   sie mit fachpruefungOffen(ergebnis) und prüft in Häppchen
   (fachpruefungUebermittlungAsync), ohne die Event-Loop zu blockieren. */
const OFFENE_PRUEFUNG = new WeakMap();
let offenePruefung = null;
/** @returns {null | { alt: any, neu: any, mandantId: any, imBereich: null | ((pid: any, tag: string) => boolean) }} */
export const fachpruefungOffen = (ergebnis) => (ergebnis && typeof ergebnis === "object" ? OFFENE_PRUEFUNG.get(ergebnis) || null : null);

/** Der Schreibumfang der Schichtverantwortung für die Fachprüfung (Review B4): eigene Person oder eigener Bereich am Tag. */
export function schichtBereich(altM, sitzung) {
  const personen = new Map((Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  const ich = sitzung.person === null || sitzung.person === undefined ? null : personen.get(String(sitzung.person));
  const eigene = ich ? eigeneEinheit(altM, ich) : null;
  const eigeneNutzbar = !!eigene && !(Array.isArray(altM.einheiten) && altM.einheiten.some((x) => x && x.pool && String(x.id) === eigene));
  /* Rotation (WP-19.9): Einsatz und bestätigter Wechsel gelten am Tag wie die Lesesicht (einsatz-ueberlagerung.mjs). */
  const amTag = new Map((betriebMitEinsatz(altM).personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  return (pid, tag) => {
    if (ich && String(pid) === String(ich.id)) return true;
    const p = amTag.get(String(pid));
    return !!p && eigeneNutzbar && einheitAm(p, tag) === eigene;
  };
}

/** Trägt die vom Server gezählte Anzahl in neue Sammelbestätigungen ein (Review B1). */
export function sammelAnzahlSetzen(mandant, sammel, altM = null) {
  if (!mandant || !Array.isArray(mandant.bestaetigungen)) return mandant;
  /* Review S1: Anzahl und Zeitraum aus dem, was die Sammelbestätigung tatsächlich
     deckt; eine neue, die nichts deckt, wird nicht gespeichert. */
  const alt = new Set((altM && Array.isArray(altM.bestaetigungen) ? altM.bestaetigungen : []).filter(Boolean).map((b) => String(b.id)));
  const s = sammel || {};
  return { ...mandant, bestaetigungen: mandant.bestaetigungen
    .filter((b) => !(b && b.art === "sammel" && !alt.has(String(b.id)) && !Object.prototype.hasOwnProperty.call(s, String(b.id))))
    .map((b) => (b && b.art === "sammel" && Object.prototype.hasOwnProperty.call(s, String(b.id))
      ? { ...b, anzahl: s[String(b.id)].anzahl, von: s[String(b.id)].von, bis: s[String(b.id)].bis, datum: s[String(b.id)].von } : b)) };
}

function betriebsratSchreiben(gespeichert, uebermittelt, sitzung) {
  if (!gespeichert || typeof gespeichert !== "object" || !uebermittelt || typeof uebermittelt !== "object") return null;
  const alt = eigenerMandant(gespeichert, sitzung);
  if (!alt || !Array.isArray(uebermittelt.mandanten)) return null;
  const geschickt = uebermittelt.mandanten.find((x) => x && x.id === alt.id);
  if (!geschickt) return null;
  const r = kiPauseDurchBetriebsrat(alt, geschickt, sitzung, { schalter: kiBetriebsratPauseAn() });
  if (r && "verweigert" in r) return { verweigert: r.verweigert };
  const mandant = mitEigenerDarstellung(r && "mandant" in r ? r.mandant : alt, geschickt, sitzung.person);
  if (mandant === alt) return null;
  return { ...gespeichert, mandanten: gespeichert.mandanten.map((x) => (x === alt ? mandant : x)) };
}

/** Übernimmt aus der Übermittlung nur BETRIEBSRAT_EIGENE_FELDER der eigenen Person; ohne Änderung derselbe Betrieb. */
function mitEigenerDarstellung(betrieb, geschickt, ich) {
  if (ich === null || ich === undefined || !Array.isArray(betrieb.personen) || !Array.isArray(geschickt.personen)) return betrieb;
  const meine = geschickt.personen.find((p) => p && p.id === ich);
  if (!meine) return betrieb;
  let geaendert = false;
  const personen = betrieb.personen.map((p) => {
    if (!p || p.id !== ich) return p;
    const felder = BETRIEBSRAT_EIGENE_FELDER.filter((f) => hat(meine, f) && !gleich(p[f], meine[f]));
    if (!felder.length) return p;
    geaendert = true;
    return { ...p, ...Object.fromEntries(felder.map((f) => [f, meine[f]])) };
  });
  return geaendert ? { ...betrieb, personen } : betrieb;
}

function zusammenfuehrenKern(gespeichert, uebermitteltRoh, sitzung, optionen = {}) {
  /* Unbekannte Rolle schreibt nicht (Commit D1d) — vorher machte
     „|| kunde" aus einer leeren Bezeichnung das volle Schreibrecht. */
  if (!sitzung || !sitzungsRolleBekannt(sitzung.rolle)) return null;
  const uebermittelt = abgeleiteteEntfernen(uebermitteltRoh);
  const rolle = sitzung.rolle;
  const umfang = schreibumfang(rolle);
  /* Der Betriebsrat schreibt sonst nirgends (Rechtematrix). Zwei Ausnahmen: die Pause der Intelligence-Funktionen im
     eigenen Betrieb (WP-I16 Teil 1, nur mit CENTRIC_KI_BR_PAUSE; ohne Schalter das Verlangen bei der Leitung, A-6) und die
     Darstellung der eigenen Person (BETRIEBSRAT_EIGENE_FELDER, Betreiber 13.12., 4B). Alles andere kommt aus dem
     gespeicherten Stand; ohne eine dieser Änderungen bleibt es bei null (keine Schreibberechtigung). */
  if (umfang === SCHREIBEN_NEIN && rolle === "betriebsrat") return betriebsratSchreiben(gespeichert, uebermittelt, sitzung);
  if (umfang === SCHREIBEN_NEIN) return null;

  if (umfang === SCHREIBEN_VOLL || umfang === SCHREIBEN_EINHEIT) {
    const ort = gespeicherterBetrieb(gespeichert, sitzung);

    /* Ein leerer Raum wird nicht über diesen Weg befüllt. Bis Oktober 2026
       schrieb hier der erste Client den ganzen Bestand und bestimmte damit
       Anzahl, Kennungen und Reihenfolge der Betriebe. Einen Raum richtet
       jetzt der Betreiber über /api/bestand-anlegen ein (erstbefuellung.mjs). */
    if (!ort) return { verweigert: "Raum ist noch nicht eingerichtet." };

    /* Ab hier gibt es einen gespeicherten Bestand, und der Server bestimmt
       seine Gestalt: wie viele Betriebe, welche Kennungen, welche
       Reihenfolge — und welcher davon zu dieser Sitzung gehört.

       Bis Oktober 2026 kam die Liste der Betriebe aus der Übermittlung.
       Zwei Folgen: Ein zweites Exemplar des eigenen Betriebs mit fremden
       Änderungen ging an der Einheitsprüfung vorbei, und nicht
       mitgeschickte Betriebe wurden hinten angehängt. In einem Raum mit
       mehreren Betrieben verschob das die Reihenfolge — und weil Sitzungen
       ihren Betrieb über den Index finden, sah danach die Leitung von A
       den Betrieb B. */
    const abweichung = einzigerEigenerBetrieb(uebermittelt, ort.betrieb.id);
    if (abweichung) return { verweigert: abweichung };
    let geschickt = uebermittelt.mandanten[0];
    /** W86: Nachträge nach Art. 16, die diese Übermittlung überholt (vor dem Zurücksetzen bestimmt, nach den Modulwegen vermerkt). @type {string[]} */
    let berichtigtUeberholt = [];
    /* Ausnahmeweg Art. 16/17 DSGVO für Daten ausgeschalteter Branchenmodule (modulschreibwege.mjs): Die Angabe ist kein
       Betriebsfeld (die Rückfüllung unten verwirft sie) — sie gilt nur aus der rohen Übermittlung, gelesen vor H-2
       (fehlendeFelderAusGespeichert), damit ein gespeicherter Altstand nie als Angabe der Anfrage zählt (W13 zu aebd42e8).
       Gemerkt und nur dem Modulschreibweg übergeben, gespeichert wird sie nie. */
    const moduldatenAusnahme = geschickt && typeof geschickt === "object" && hat(geschickt, "moduldatenAusnahme")
      ? geschickt.moduldatenAusnahme : undefined;
    /* RB-2: Die Fälle der zweistufigen Krankmeldung (`krankmeldungen`) gehören dem Server. Ihren Status ändert
       nur POST /api/krankmeldung; mitgeschickt ist das Feld für jede Rolle wirkungslos (auch eine veraltete
       oder gekürzte Kopie aus der Sicht). Neue Fälle entstehen hier nur aus einer Krankmeldung der
       Schichtverantwortung (einheitZusammen). */
    if (geschickt && typeof geschickt === "object") {
      const { krankmeldungen: _weg, ...ohneFaelle } = geschickt; // eslint-disable-line no-unused-vars
      geschickt = Object.prototype.hasOwnProperty.call(ort.betrieb, "krankmeldungen")
        ? { ...ohneFaelle, krankmeldungen: ort.betrieb.krankmeldungen } : ohneFaelle;
      /* P18-10a: Entwurf, Entwurfszellen und Version gehören dem Server (entwurfsfelderAusGespeichert). */
      geschickt = entwurfsfelderAusGespeichert(ort.betrieb, geschickt);
      /* W9-Lohn 4: Die Zuschlagsbasis setzt nur POST /api/zuschlagsbasis — mitgeschickt wirkungslos, für jede Rolle. */
      geschickt = zuschlagsbasisAusGespeichert(ort.betrieb, geschickt);
      /* W71 S6: Den Verlauf der Zuschlagsregeln schreibt nur POST /api/zuschlagsregeln — mitgeschickt wirkungslos, für jede
         Rolle. Mit CENTRIC_LOHNARTEN_EDITOR auch die Regeln selbst (kein Umweg am Verlauf vorbei); ohne ihn wie bisher.
         Opus-Review W71: nur für org.edit hier zurückgestellt. Ohne org.edit bleibt die geschickte Liste stehen, damit
         orgFelderGeaendert eine echte Änderung mit 403 abweist (W14 L-3: kein „gespeichert“ ohne Wirkung). */
      geschickt = zuschlagsregelnAusGespeichert(ort.betrieb, geschickt, { serverweg: lohnartenEditorAn() && darf(rolle, "org.edit") });
      /* W81 F9: Die Nachträge nach Art. 16 schreibt nur POST /api/modul-berichtigung — mitgeschickt wirkungslos, für jede Rolle.
         Mit Schalter gilt ein auf den berichtigten Wert zurückgeschriebener Datensatz wieder als Original (byte-gleich). */
      berichtigtUeberholt = berichtigungenUeberholtDurch(ort.betrieb, geschickt, { an: modulBerichtigungAn(), ...(Array.isArray(optionen.liste) ? { liste: optionen.liste } : {}) });
      geschickt = berichtigungAusGespeichert(ort.betrieb, geschickt, { an: modulBerichtigungAn() });
    }
    /* H-2 (Review W10 zu E-11, W13): Im vollen Schreibumfang heißt ein ganz fehlendes Feld des Betriebs „unverändert“, nicht
       „leer“ — vor jeder Prüfung, damit alle Prüfungen den gespeicherten Wert sehen. Ausnahmen bei fehlendeFelderAusGespeichert. */
    if (umfang === SCHREIBEN_VOLL && optionen.loeschlauf !== true) geschickt = fehlendeFelderAusGespeichert(ort.betrieb, geschickt);
    /* Schichtverantwortung: Kennungen von Einträgen, die ihre Sicht nicht zeigt, gelten als unbekannt — vor jedem
       kennungsabhängigen Schritt (auch mitteilungenVorfiltern). Siehe schichtVerborgenAlsUnbekannt. */
    let svPlatzhalter = null, svSicht = null, svEinsatzVerborgen = null;
    if (umfang === SCHREIBEN_EINHEIT) {
      const v = schichtVerborgenAlsUnbekannt(ort.betrieb, geschickt, sitzung);
      geschickt = v.mandant;
      svPlatzhalter = v.platzhalter;
      svSicht = v.sicht || null;
      /* W13 L-1-Rest D/E: mitgeschickte, aber verborgene Tageszuordnungen — vor der Rückfüllung (einsatzbereiche.mjs). */
      svEinsatzVerborgen = einsatzbereicheVerborgenGeschickt(ort.betrieb.einsatzbereiche, geschickt && geschickt.einsatzbereiche,
        svSicht ? svSicht.einsatzbereiche : betriebSichtSchicht(ort.betrieb, schichtSichtKontext(ort.betrieb, sitzung)).einsatzbereiche);
    }

    /* Dienstarten (WP-22, Nutzerentscheidung): anlegen, ändern und löschen,
       wer org.edit oder pattern.edit hat (Leitung, Kundenrolle, Planung — die
       Planung behält die Einrichtung). Alle anderen Rollen weist der Server
       ab; eine unveränderte Kopie stört nicht. */
    if (!darf(rolle, "org.edit") && !darf(rolle, "pattern.edit") && geschickt && typeof geschickt === "object"
      && hat(geschickt, "dienstarten") && !gleichJson(geschickt.dienstarten, ort.betrieb.dienstarten))
      return { verweigert: "Dienstarten legen Leitung und Planung an und ändern sie (org.edit oder pattern.edit)." };

    /* Zuschlagsregeln und Einstufung der Einheiten (PpUG/PPP-RL): nur org.edit, sonst der gespeicherte Stand (orgFelderAusGespeichert). */
    if (!darf(rolle, "org.edit")) {
      const orgGrund = orgFelderGeaendert(ort.betrieb, geschickt);
      if (orgGrund) return { verweigert: orgGrund, code: ORG_FELD_GESCHUETZT_CODE };
      geschickt = orgFelderAusGespeichert(ort.betrieb, geschickt);
      /* W14 M-1: Aufbewahrungsfristen nur mit org.edit (aufbewahrungAusGespeichert). */
      geschickt = aufbewahrungAusGespeichert(ort.betrieb, geschickt);
    }

    /* Bedarf je Einheit (E-15): wie die Mindestbesetzung nur mit org.edit oder pattern.edit. Fehlt das Feld oder ist es
       null, bleibt der gespeicherte Stand (einheitsbedarf.mjs) — eine Kopie ohne Bedarf ändert nichts. */
    if (!darf(rolle, "org.edit") && !darf(rolle, "pattern.edit") && geschickt && typeof geschickt === "object"
      && bedarfGeaendert(ort.betrieb, geschickt))
      return { verweigert: "Den Bedarf je Einheit legen Leitung und Planung fest (org.edit oder pattern.edit)." };

    /* P2-22 (B-I1): Der Textimport legt Einheiten, Qualifikationen und Standorte nur mit org.edit an — wie der
       Dateiimport (IMP-5). Erkannt am neuen Protokolleintrag des Textimports; der allgemeine Speicherweg bleibt
       unverändert (Planung legt im Einrichtungsassistenten Einheiten an), siehe textimportOrgVerweigert. */
    const textimportGrund = textimportOrgVerweigert(ort.betrieb, geschickt, darf(rolle, "org.edit"));
    if (textimportGrund) return { verweigert: textimportGrund };

    /* Mitteilungen: Notruf- und Tauschmitteilungen des Clients verworfen,
       Zustellwege und -status aus dem gespeicherten Stand, Grenzen für
       Titel und Text (Commit 4, mitteilungen.mjs). */
    /* moduldatenAusnahme: oben aus der rohen Übermittlung gelesen (vor H-2). */
    const vorgefiltert = mitteilungenVorfiltern(ort.betrieb, geschickt, { planFreigegebenErlaubt: darfPlanFreigeben(rolle),
      planGeaendertVerbindlich: darfPlanFreigeben(rolle) }); /* E-13 */
    if (vorgefiltert.grund) return { verweigert: vorgefiltert.grund };
    const vorlaeufigeMitteilungen = vorgefiltert.vorlaeufig || [];
    geschickt = vorgefiltert.mandant;
    /* E-14: Resturlaub-Hinweise — bei „aus“ keine, kein Mehrfachversand (resturlaub-hinweise.mjs). */
    geschickt = urlaubshinweiseSchuetzen(ort.betrieb, geschickt, betriebstagHeute(), { voll: umfang === SCHREIBEN_VOLL, sichtQuelle: sichtPersonenQuelle }); /* Review W13 M-1, L-1, L-2 */
    /* Urlaubskonten und Urlaubsfristen: nur über POST /api/urlaubskonto — hier immer aus dem gespeicherten Stand. */
    geschickt = urlaubskontenAusGespeichert(ort.betrieb, geschickt);
    /* Anonymisiert (Speichern mit `anonym`): das Urlaubskonto der Person entfällt mit (Gesundheitsangaben eingeschlossen). */
    geschickt = urlaubskontenBereinigen(geschickt);

    /* Planung und Leitung: verborgene Felder aus dem gespeicherten Stand. */
    if (umfang === SCHREIBEN_VOLL) {
      const geschicktVorVoll = geschickt;
      geschickt = vollRueckfuellen(ort.betrieb, geschickt, sitzung);
      /* EXT-SEC-LOCK: `einrichtungsvollmacht` nur für Betreiber oder verifizierten Inhaber (`altM.inhaberId === s.person`
         bzw. serverseitige `erstleitungPersonId`); sonst immer aus dem gespeicherten Stand. */
      geschickt = einrichtungsvollmachtAusGespeichert(ort.betrieb, geschickt, geschicktVorVoll, sitzung, optionen);
      /* H-1 (W10, 2026-12-03): Anonymisieren ist unumkehrbar und nur mit Datenschutzrecht (org.edit: Leitung, Kundenrolle). */
      const anonymFehler = anonymWechselFehler(ort.betrieb, geschickt, rolle);
      if (anonymFehler) return { verweigert: anonymFehler };
      /* S24-09 (Art. 17 DSGVO): vollRueckfuellen holt für die Leitung unsichtbare Felder (iban, steuerId, mutterschutz,
         schwerbehindert, kalenderGeheim, pushSchluessel, zustellung, …) aus dem gespeicherten Stand zurück — auch bei
         gerade anonymisierten Personen. frueherePersonalnummern/anonymSeit bleiben den eigenen Serverwegen (W248b). */
      if (geschickt.personen !== ort.betrieb.personen && Array.isArray(geschickt.personen) && Array.isArray(ort.betrieb.personen)) {
        const vorherPersonen = new Map(ort.betrieb.personen.filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
        let bereinigt = false;
        const neuPersonen = geschickt.personen.map((p) => {
          if (!p || typeof p !== "object" || p.anonym !== true) return p;
          const v = vorherPersonen.get(String(p.id));
          if (!v || v.anonym === true) return p;
          const kopie = { ...p };
          let geaendert = false;
          for (const f of ANONYM_ENTFERNEN) {
            if (f === "frueherePersonalnummern" || f === "anonymSeit") continue;
            if (f in kopie) { delete kopie[f]; geaendert = true; }
          }
          if (geaendert) { bereinigt = true; return kopie; }
          return p;
        });
        if (bereinigt) geschickt = { ...geschickt, personen: neuPersonen };
      }
      /* Monatsabschluss (WP-16): abgeschlossen und wiedergeöffnet wird nur über POST /api/monatsabschluss —
         mitgeschickt ist er wirkungslos (auch eine veraltete Kopie überschreibt ihn nicht). */
      geschickt = abschlussAusGespeichert(ort.betrieb, geschickt);
      /* § 34a GewO: aktivieren nur die Leitung, abschalten nie; Einordnung und Nachweise bei wirksamer Prüfung nur org.edit. */
      const bew = s34aZusammen(ort.betrieb, geschickt, { darfOrgEdit: darf(rolle, "org.edit"), person: sitzung.person,
        heute: betriebstagHeute(), loeschlauf: optionen.loeschlauf === true });
      if (bew.grund) return { verweigert: bew.grund };
      geschickt = bew.mandant;
      /* Geo-Prüfung beim Stempeln (E7): schalten darf nur die Leitung. */
      const schalter = geoSchalterZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (schalter.grund) return { verweigert: schalter.grund };
      geschickt = schalter.mandant;
      /* Offline-Stempel vertrauen (WP-07): nur org.edit, Wann/Wer vom Server. */
      geschickt = offlineSchalterZusammen(ort.betrieb, geschickt, sitzung, rolle);
      /* Kontobeginn des Stundenkontos (ANW-T01-1): nur org.edit, nach dem letzten Abschluss, Wann/Wer vom Server. */
      const kb = kontobeginnZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (kb.grund) return { verweigert: kb.grund };
      geschickt = kb.mandant;
      /* Jahreswechsel des Stundenkontos (E-KONTO-3 A): nur org.edit, nur Jahre ohne Abschluss, Wann/Wer vom Server. */
      const ue = uebertragZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (ue.grund) return { verweigert: ue.grund };
      geschickt = ue.mandant;
      /* Startsaldo nach dem Jahreswechsel (Review B1): keine Änderung, die doppelt wirken würde. */
      geschickt = startsaldoBehalten(ort.betrieb, geschickt);
      const startFehler = startsaldoFehler(ort.betrieb, geschickt);
      if (startFehler) return { verweigert: startFehler };
      /* Startsaldo je Person (E-KONTO-2 B): nur org.edit, nur mit Kontobeginn, nicht mehr nach einem Abschluss ab dem Kontobeginn. */
      const sal = startsaldoZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (sal.grund) return { verweigert: sal.grund, ...(sal.code ? { code: sal.code, status: sal.code === STARTSALDO_ABGEWIESEN_CODE ? 409 : 422 } : {}) };
      geschickt = sal.mandant;
      /* Buchungen im Stundenkonto (Nr. 97): nur org.edit, nur anhängen, nach dem letzten Abschluss, Wann/Wer vom Server. */
      const bu = kontobuchungenZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (bu.grund) return { verweigert: bu.grund };
      geschickt = bu.mandant;
      /* E-14: Modus der Resturlaub-Hinweise — nur org.edit, Wann/Wer vom Server. */
      geschickt = resturlaubEinstellungZusammen(ort.betrieb, geschickt, sitzung, darf(rolle, "org.edit"));
      /* Ortsangaben der Dienstarten und Einsatzorte: Wann/Wer vom Server (WP-20, M1). */
      geschickt = ortAngabenZusammen(ort.betrieb, geschickt, sitzung);
      /* Jugendarbeitsschutz „mehrschichtig" (Nachprüfung WP-11, N-08 b): nur org.edit; die Planung ändert nichts. */
      const jugend = jugendschutzZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (jugend.grund) return { verweigert: jugend.grund };
      geschickt = jugend.mandant;
      /* Automatisierte Ausfallkette (P0-C, C-09): nur org.edit, striktes Schema, Pflicht-freigabeRef bei Aktivierung. */
      const ak = ausfallketteZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (ak.grund) return { verweigert: ak.grund };
      geschickt = ak.mandant;
      /* W214 (N-09): Art der Vertretung — nur mit CENTRIC_VERTRETUNG_ART und nur org.edit; sonst bleibt der gespeicherte Wert. */
      const vArt = vertretungArtZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (vArt.grund) return { verweigert: vArt.grund };
      geschickt = vArt.mandant;
      /* Planfreigabe als Pflicht (WP-23): nur org.edit; Form und Wann/Wer vom Server. */
      const freigabe = planFreigabeZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (freigabe.grund) return { verweigert: freigabe.grund };
      geschickt = freigabe.mandant;
      /* § 5 Abs. 2 ArbZG (Betreiberentscheidung 12.12.2026): Hinterlegung nur org.edit, Wer/Wann vom Server. */
      const abs2 = ruhezeitAusnahmeZusammen(ort.betrieb, geschickt, sitzung, darf, rolle);
      if (abs2.grund) return { verweigert: abs2.grund };
      geschickt = abs2.mandant;
      /* Planfreigabe (Betreiberentscheidung 12.12.2026, Abschnitt 3): bekannte Ruhezeitunterschreitungen zählt der Server
         an jeder neuen Freigabe selbst (ruhezeit-freigabe.mjs) — nicht still als regelkonform. */
      geschickt = freigabeRuhezeitVermerken(ort.betrieb, geschickt);
      /* Freigaben (WP-23b): Form, Entfernen nur mit org.edit, Einrasten des Schutzes. */
      const freigaben = freigabenZusammen(ort.betrieb, geschickt, sitzung, rolle);
      if (freigaben.grund) return { verweigert: freigaben.grund };
      geschickt = freigaben.mandant;
      /* Planstände (RB-1): wie die Freigabe nur mit plan.publish. */
      const staende = planstaendeZusammen(ort.betrieb, geschickt, rolle);
      if (staende.grund) return { verweigert: staende.grund };
      /* RB-3: Eine Krank-Abwesenheit unmittelbar eintragen ist die endgültige Bestätigung (RB-2) — nur Planung
         und Leitung, nicht die Altrolle „kunde" mit ihrem Vollschreibrecht. */
      const krankUnm = krankUnmittelbarZusammen(ort.betrieb, geschickt, rolle);
      if (krankUnm.grund) return { verweigert: krankUnm.grund };
      /* Branchenmodule (WP-19): Schalter und Parameter nur mit org.edit, Form und Wann/Wer vom Server. */
      const module = branchenmoduleZusammen(ort.betrieb, geschickt, sitzung, darf(rolle, "org.edit"));
      if (module.grund) return { verweigert: module.grund, ...(module.code ? { code: module.code } : {}) };
      geschickt = module.mandant;
      /* Intelligence-Steuerung (WP-I16): Hauptschalter, Funktionen und Frage nur die Leitung, die Pause nie hier
         (nur der Betriebsrat, eigener Weg unten); Wann/Wer und Protokoll setzt der Server. */
      const kiSt = kiSteuerungZusammen(ort.betrieb, geschickt, sitzung);
      if (kiSt.grund) return { verweigert: kiSt.grund };
      geschickt = kiSt.mandant;
      /* Entwurfsmodell (P18, Review M-1): die Marke nur aus dem gespeicherten Stand, nie vom Client. */
      geschickt = entwurfsmodellAusGespeichert(ort.betrieb, geschickt);
      /* Preisversion (W14 M-2): Serverfelder, nur über POST /api/preisversion — hier immer aus dem gespeicherten Stand. */
      geschickt = preisfelderAusGespeichert(ort.betrieb, geschickt);
      /* Lohnfreigabe (W52): Einzelrecht je Person, sein Verlauf und die Einführung des Standards sind Serverfelder — nur über
         POST /api/lohnfreigabe-recht und /api/lohnfreigabe-standard; ein Rollenwechsel lässt das Einzelrecht entfallen. */
      geschickt = lohnfreigabeAusGespeichert(ort.betrieb, geschickt);   // Personenstempel immer (Nacharbeit 2, Befund 2)
      geschickt = beschaeftigungAusGespeichert(ort.betrieb, geschickt);   // Zeiträume führt nur der Server (/api/wiedereintritt)
      /* Anlagen (WP-19): Form von Mindestbesetzung und Laufzeit an Betriebsmitteln der Art „anlage“. */
      const anlagen = anlagenZusammen(geschickt, ort.betrieb);
      if (anlagen.grund) return { verweigert: anlagen.grund };
      /* Maschinenqualifikationen (WP-19): befähigte Person und Wiederholung an Kompetenzen zu Anlagen. */
      const maschinen = maschinenqualZusammen(geschickt, ort.betrieb);
      if (maschinen.grund) return { verweigert: maschinen.grund };
      /* Geteilte Dienste (WP-19): Form des zweiten Abschnitts einer Dienstart. */
      const geteilt = geteilterdienstZusammen(geschickt, ort.betrieb);
      if (geteilt.grund) return { verweigert: geteilt.grund };
      /* Posten (WP-19): Form von Objekten und Postenplan, nur Neues oder Geändertes streng. */
      /* Nur die Ausnahmeangabe des eigenen Moduls nimmt die Bekannt-Prüfung zurück (Review #575 B-2b), nicht die eines anderen Moduls. */
      const ausnahmeFuer = (id) => !!moduldatenAusnahme && typeof moduldatenAusnahme === "object" && moduldatenAusnahme.modul === id;
      /* R2 posten: welche Prüfungen auf dem Ausnahmeweg gelten (Bekannt, Dienst PW-4, Waisenschutz), entscheidet das Modul selbst
         (postenAusnahmePruefungen, modul-posten.mjs) — hier keine Modulabfrage (G10). */
      const posten = postenZusammen(geschickt, ort.betrieb, { ...postenAusnahmePruefungen(geschickt, ort.betrieb,
        ausnahmeFuer("posten") ? moduldatenAusnahme : undefined, Array.isArray(optionen.liste) ? optionen.liste : undefined), dienstAm });
      if (posten.grund) return { verweigert: posten.grund };
      /* Postenwechsel (WP-19.1, W3): neu anlegen oder ändern nur Leitung und Planung (nicht Kundenrolle, nicht Demo). */
      const wechsel = postenWechselZusammen(geschickt, ort.betrieb, sitzung);
      if (wechsel.grund) return { verweigert: wechsel.grund };
      /* Bereichsplan (WP-19): Bereiche je Einheit und Zuordnung, nur Neues oder Geändertes streng. */
      const bereiche = bereichsplanZusammen(geschickt, ort.betrieb, { bekannt: !ausnahmeFuer("bereichsplan") });
      if (bereiche.grund) return { verweigert: bereiche.grund };
      /* Interne Vorgaben (WP-I4): nur org.edit (sonst wirkungslos), Form, Stufengrenze und Wann/Wer vom Server (vorgaben.mjs). */
      const vorgaben = vorgabenZusammen(ort.betrieb, geschickt, { darfOrgEdit: darf(rolle, "org.edit"), person: sitzung.person,
        /* W85 F2: die Stufe des laufenden Monats aus dem Tarifverlauf (vor dem Wirkungsbeginn eines Wechsels der alte Tarif);
           ohne Verlauf der vereinbarte Tarif wie bisher. */
        tarif: vorgabenTarifHeute(ort.betrieb), jetzt: new Date().toISOString(),
        /* W192 (F8, Nachbesserung): Enterprise zählt gleichzeitig wirksame Vorgaben, wie die Wirkgrenze. */
        wirksam: vorgabeWirksamFuerGrenze });
      if (vorgaben.grund) return { verweigert: vorgaben.grund };
      geschickt = vorgaben.mandant;
      /* Anheften (WP-I7 Teil 6): anheften und lösen nur Leitung und Planung (sonst wirkungslos); eine geänderte angeheftete Einteilung
         verliert genau ihre Anheftung (Vermerk in der Karte, Modulprotokoll); Stempel vom Server (anheften.mjs). */
      const anheften = anheftenZusammen(ort.betrieb, geschickt, sitzung, { jetzt: new Date().toISOString() });
      if (anheften.grund) return { verweigert: anheften.grund };
      geschickt = anheften.mandant;
      /* Mehrere Schichtmodelle je Person (IMP-6 Teil 2, Betreiberentscheidung 2026-11-13): wer heute Schichtfolge und Personal
         pflegt (org.edit oder pattern.edit, dazu staff.edit). Form, Überschneidung, unbekanntes Modell und Rückwirkung
         (vergangene, abgeschlossene, freigegebene Monate) weist der Server ab (Lücken sind zulässig: Frage 5 vom 2026-11-14); Wann/Wer/Version vom Server. Ohne Recht wirkungslos. */
      const modelle = schichtzuordnungZusammen(ort.betrieb, geschickt, { darf: (darf(rolle, "org.edit") || darf(rolle, "pattern.edit")) && darf(rolle, "staff.edit"),
        person: sitzung.person, jetzt: new Date().toISOString(), heute: heuteBerlin() });
      if (modelle.grund) return { verweigert: modelle.grund, code: schichtmodellAbsageCode(modelle.code) };
      geschickt = modelle.mandant;
      /* Einwilligungen nach dem Mutterschutzgesetz: Form und Wann/Wer vom Server. */
      const einw = einwilligungenZusammen(ort.betrieb, geschickt, sitzung);
      if (einw.grund) return { verweigert: einw.grund };
      geschickt = einw.mandant;
      const marke = hoechstzahlMarkeFehler(ort.betrieb, geschickt, rolle);
      if (marke) return { verweigert: marke };
      /* Empfehlung 948a4ba: Schutzangaben entfernt — die Leitung erfährt es ohne Inhalt. */
      geschickt = schutzEntferntMitteilungen(ort.betrieb, geschickt, sitzung.person);
      /* Dienstbuch und Übergaben (Commit C2): einheitId nur bekannt oder null. */
      const bezug = einheitsbezugVoll(ort.betrieb, geschickt, sitzung, { loeschlauf: optionen.loeschlauf === true });
      if (bezug.grund) return { verweigert: bezug.grund, ...(eintragFestCode(bezug.grund) ? { code: eintragFestCode(bezug.grund) } : {}) };
      geschickt = bezug.mandant;
      /* Bestätigungsprotokoll (WP-10 d.1): nur anhängen, Wer und Zeit vom Server. */
      if (hat(geschickt, "bestaetigungen")) {
        const best = bestaetigungenZusammen(ort.betrieb, geschickt.bestaetigungen, sitzung, null);
        if (best.grund) return { verweigert: best.grund, ...(best.code ? { code: best.code } : {}) };
        geschickt = { ...geschickt, bestaetigungen: best.liste };
      }
      /* Betriebsprotokoll (R-04): auch im vollen Schreibumfang nur anhängen (wie im Teilweg T-04 und bei der Schichtverantwortung). */
      if (optionen.loeschlauf !== true && hat(geschickt, "protokoll")) {
        const prot = protokollVollZusammen(ort.betrieb, geschickt, sitzung);
        if (prot.grund) return { verweigert: prot.grund };
        geschickt = { ...geschickt, protokoll: prot.liste };
      }
      /* Selbstplanung, „nicht übernommen" (Review K1): nur Person, Tag, Dienst
         und eine Grund-Kennung — nie ein Befundtext. Unbekannte Gründe werden
         „befund", Ungültiges fällt weg (selbstplanung.mjs). */
      /* Unverändert Zurückgeschicktes bleibt der gespeicherte Stand (ein
         Rundweg ändert nichts); Altbestand mit Text geht ohnehin nur an Planung
         und Leitung — Beschäftigte und Schichtverantwortung lesen Kennungen. */
      if (Array.isArray(geschickt.selbstplanung) && geschickt.selbstplanung.some((r) => r && Array.isArray(r.nichtUebernommen))) {
        const gespeichert = new Map((Array.isArray(ort.betrieb.selbstplanung) ? ort.betrieb.selbstplanung : [])
          .filter((r) => r && typeof r === "object").map((r) => [String(r.id), r]));
        geschickt = { ...geschickt, selbstplanung: geschickt.selbstplanung.map((r) => {
          if (!r || typeof r !== "object" || !Array.isArray(r.nichtUebernommen)) return r;
          const vorher = gespeichert.get(String(r.id));
          if (vorher && gleich(vorher.nichtUebernommen, r.nichtUebernommen)) return r;
          return { ...r, nichtUebernommen: nichtUebernommenNormal(r.nichtUebernommen) };
        }) };
      }
    }

    /* Die Schichtverantwortung: Feld für Feld gegen den gespeicherten Stand
       (siehe einheitZusammen). Weiter geht nur, was dabei herauskommt. */
    if (umfang === SCHREIBEN_EINHEIT) {
      geschickt = schichtRueckfuellen(ort.betrieb, geschickt, sitzung, svSicht);
      /* Monatsabschluss (WP-16): immer der gespeicherte Stand — die verkürzte Form der Sicht ist keine Änderung. */
      geschickt = abschlussAusGespeichert(ort.betrieb, geschickt);
      const urteil = einheitZusammen(ort.betrieb, geschickt, sitzung, { einsatzVerborgen: svEinsatzVerborgen });
      if (!urteil.ok) return { verweigert: urteil.grund, ...(urteil.code || eintragFestCode(urteil.grund) ? { code: urteil.code || eintragFestCode(urteil.grund) } : {}) };
      /* Bestanden: Einträge unter Platzhalter-Kennung still übergangen, der verborgene Eintrag bleibt byte-gleich. */
      geschickt = platzhalterEntfernen(urteil.mandant, svPlatzhalter);
    }
    /* Branchenmodule (WP-19.0): Daten ausgeschalteter Module nur lesbar (G3), danach die Schreibwege
       der Module aus MODUL_SCHREIBWEGE — der eine Einhängepunkt für Planung, Leitung und
       Schichtverantwortung (server/lib/modulschreibwege.mjs). */
    {
      /* Die Angabe immer übergeben, auch undefined: Ein gespeichertes Feld, das die Rückfüllung wieder
         eingesetzt hat, darf nie als Angabe gelten (zweiter Opus-Review H1 — es sperrte jedes Speichern). */
      /* optionen.liste: nur Prüfungen (Abnahmematrix WP-19.13, Prüfmodus „vorlaeufig“) — kein HTTP-Weg übergibt sie,
         ohne sie gilt die Registry (server/lib/branchenmodule.mjs). */
      const nurPruefung = Array.isArray(optionen.liste) ? { liste: optionen.liste } : {};
      const modulweg = modulSchreibwegeAnwenden(ort.betrieb, geschickt, { ...nurPruefung, sitzung, rolle, umfang, darfOrgEdit: darf(rolle, "org.edit"),
        berichtigungNachtrag: modulBerichtigungAn(), ausnahme: moduldatenAusnahme });
      if (modulweg.grund) return { verweigert: modulweg.grund, ...(modulweg.code ? { code: modulweg.code } : {}) };
      geschickt = modulweg.mandant;
      /* W81 F9: Nachträge zu gelöschten Datensätzen entfallen mit ihnen (nur im vollen Umfang — die Teilsicht der
         Schichtverantwortung sieht nicht jeden Datensatz). Ohne Nachträge: dasselbe Objekt. */
      if (umfang === SCHREIBEN_VOLL) geschickt = berichtigungenBereinigen(geschickt);
      /* W86 (Opus-Befund 1): Ein durch eine gewöhnliche Änderung überholter Nachtrag wirkt nicht mehr — vermerkt in der gespeicherten
         Liste (sie kommt aus dem gespeicherten Stand, die Rückfüllung hat sie wieder eingesetzt). */
      geschickt = berichtigungenUeberholtSetzen(geschickt, berichtigtUeberholt);
      /* M-UI-4: Waisenschutz der Anlagen (keine Kompetenz zeigt auf eine entfernte Anlage) — nach der Wache der Module. */
      const anlagenWaisen = anlagenWaisenschutz(geschickt, ort.betrieb);
      if (anlagenWaisen.grund) return { verweigert: anlagenWaisen.grund };
      /* Löschschutz der Einheiten (2026-11-30): keine Einheit entfernen, auf die noch Rotationen verweisen — nach der Wache der Module. */
      const rotationWaisen = rotationEinheitenSchutz(geschickt, ort.betrieb);
      if (rotationWaisen.grund) return { verweigert: rotationWaisen.grund };
      /* E-1 Wachbuch (2026-12-03): auch keine Einheit entfernen, der ein Objekt oder Posten zugeordnet ist. */
      const objektWaisen = objektEinheitenSchutz(geschickt, ort.betrieb);
      if (objektWaisen.grund) return { verweigert: objektWaisen.grund };
      /* W14-C: keinen Standort entfernen, dem noch Einheiten zugeordnet sind (inkl. impliziter erster Standort), und nie den letzten. */
      const standortWaisen = standortLoeschSchutz(geschickt, ort.betrieb);
      if (standortWaisen.grund) return { verweigert: standortWaisen.grund };
    }
    /* E1 (Betreiberentscheidung 2026-11-26): Zuordnungen im Bereichsplan durch Leitung, Planung (und Kundenrolle) — ein Eintrag im
       Änderungsprotokoll, nach allen Schreibwegen gegen den gespeicherten Stand (was wirklich gespeichert wird), im selben Betriebsobjekt.
       Weist nie ab (fail-open, modul-bereichsplan.mjs bereichsprotokollVoll). Ausgenommen mit eigener Spur: Ausnahmeweg Art. 16/17
       (eigener Eintrag moduldaten-*, das Gelöschte darf nicht im Protokoll weiterleben) und der Löschlauf der Leitung (Fristablauf). */
    if (umfang === SCHREIBEN_VOLL && optionen.loeschlauf !== true
      && !(moduldatenAusnahme && typeof moduldatenAusnahme === "object" && moduldatenAusnahme.modul === "bereichsplan")) {
      geschickt = bereichsprotokollVoll(ort.betrieb, geschickt, { am: new Date().toISOString(), von: sitzung.person ?? null, rolle,
        pruefsumme: (t) => createHash("sha256").update(t, "utf8").digest("hex") }).mandant;
    }
    /* Art. 17 / Anonymisierung (E-2-Klarstellung 2026-12-03): Kennungen anonymisierter Personen im Bereichsprotokoll nur noch
       pseudonym — Einträge und Vermerke bleiben als Nachweis (A4). Zustandsbasiert, wiederholbar; nur der volle Weg.
       H-1 (W10): Welche Personen anonym sind, kommt aus dem GESPEICHERTEN Stand, nie aus der Übermittlung — ein im Rumpf gesetztes
       `anonym` wirkt erst, wenn es gespeichert ist (beim nächsten vollen Speichern oder im Datenschutzlauf). Ohne Serverschlüssel
       pseudonymisiert die Funktion nichts (L-12). */
    if (umfang === SCHREIBEN_VOLL)
      geschickt = bereichsprotokollPseudonymisieren(geschickt, { personen: anonymeKennungen(ort.betrieb) }).mandant;
    /* Harte Schutzregeln setzt der Server selbst durch (WP-11, B2): Eine neue
       oder geänderte Einteilung, die schutzEinsatz sperrt, wird abgewiesen —
       nicht nur im Warndialog der Oberfläche. */
    const imBereich = umfang === SCHREIBEN_EINHEIT ? schichtBereich(ort.betrieb, sitzung) : null;
    /* § 34a GewO: neue Personen ohne Nachweis folgen keiner Bewachungs-Schichtfolge (s34a-bestand.mjs). */
    if (umfang === SCHREIBEN_VOLL && optionen.loeschlauf !== true) {
      const folge = s34aSchichtfolge(ort.betrieb, geschickt, betriebstagHeute(), {
        zulaessig: (ruhend, an) => !fachpruefungUebermittlung(ruhend, an)?.sperre,
      });
      geschickt = folge.konflikte.length ? schutzKonfliktMitteilungen(ort.betrieb, folge.mandant, folge.konflikte, sitzung.person) : folge.mandant;
    }
    if (optionen.fachpruefung === "aussen") {
      offenePruefung = { alt: ort.betrieb, neu: geschickt, mandantId: geschickt.id, imBereich };
    } else {
      const fach = fachpruefungUebermittlung(ort.betrieb, geschickt, undefined, { imBereich });
      /* Laufzeit (Nachprüfung WP-11, N1): protokolliert, wenn mittelbar
         nachgerechnet wurde oder die Prüfung langsam war — ohne Personenbezug. */
      if (letzteLaufzeit && (letzteLaufzeit.mittelbar || letzteLaufzeit.ms >= 300))
        console.log(`[schutzdurchsetzung] ${letzteLaufzeit.ms} ms, ${letzteLaufzeit.personen} Personen, ${letzteLaufzeit.geprueft} Einteilungen geprüft`);
      /* W173 (F27): Code und Bezüge der Absage „Dienstart wird noch verwendet“ reichen bis in die Antwort (daten.mjs). */
      if (fach && fach.sperre) return { verweigert: fach.sperre, ...(fach.code === DIENSTART_VERWENDET_CODE ? { code: fach.code, bezuege: fach.bezuege, ...(fach.archivierbar === true ? { archivierbar: true } : {}) } : {}) };
      /* Warnende Befunde (WP-22): nur mit Bestätigung im selben Speichervorgang —
         sonst 409 mit der Befundliste (neutrale Texte aus dem Katalog). */
      if (fach && fach.warnungen) return { verweigert: "Diese Änderung braucht eine Bestätigung.", status: 409, fachbefunde: fach.warnungen,
        sammelVorschlag: fach.sammelVorschlag || [] };
      geschickt = sammelAnzahlSetzen(geschickt, fach && fach.sammel, ort.betrieb);
      /* Nachprüfung 9717ddf (M2): Schutzangaben immer gespeichert; widersprechende bestehende Einteilungen melden. */
      if (fach && fach.konflikte) geschickt = schutzKonfliktMitteilungen(ort.betrieb, geschickt, fach.konflikte, sitzung.person);
    }
    /* SI-01: Echte E-Mail-Änderungen serverseitig und fälschungssicher festhalten. */
    if (optionen.loeschlauf !== true) geschickt = adressAenderungenNachziehen(ort.betrieb, geschickt);
    /* Mitteilungen aus den Vorgängen dieser Übermittlung erzeugt der Server. */
    geschickt = mitteilungenErzeugen(ort.betrieb, geschickt, sitzung.person);
    /* RB-4: zu einem neuen eingegangenen Krankmeldungsfall (Schichtverantwortung, ältere Oberfläche) die
       neutralen Mitteilungen an Planung, Leitung und zuständige Schichtverantwortung (krankmeldung.mjs). */
    geschickt = krankmeldungMitteilungen(ort.betrieb, geschickt, sitzung.person);
    /* … und die an die Leitung zu bewusst bestätigten Rechtsverstößen (WP-10 d.4). */
    geschickt = bestaetigungMitteilungen(ort.betrieb, geschickt, sitzung.person);
    /* E-13: zu jeder herabgestuften Planänderung eine Bestätigungsaufgabe für die Rollen mit Planfreigaberecht. */
    geschickt = vorlaeufigAufgaben(ort.betrieb, geschickt, vorlaeufigeMitteilungen, sitzung.person, { darfFreigeben: darfPlanFreigeben });
    /* H-2: dieselbe Regel für die Rollenprüfung — fehlen die Personen ganz, gelten die gespeicherten (kein Wechsel). */
    const rw = rollenwechselErlaubt(gespeichert, umfang === SCHREIBEN_VOLL && optionen.loeschlauf !== true
      ? { ...uebermittelt, mandanten: uebermittelt.mandanten.map((x) => (x && x.id === ort.betrieb.id ? fehlendeFelderAusGespeichert(ort.betrieb, x) : x)) }
      : uebermittelt, sitzung);
    if (!rw.ok) return { verweigert: rw.grund };

    /* Verlorenes ergänzen wie bisher — dann den einen Betrieb an seine
       Stelle im gespeicherten Bestand setzen. Alle anderen bleiben, wo
       und wie sie waren. */
    /* Ganz oben steht, was dem Betreiber gehört: Firmenstamm, Preisliste,
       Rechnungen, sein Protokoll, Pakete, Adressänderungen, Selbststarts.
       Bis Oktober 2026 kam die oberste Ebene aus der Übermittlung — Leitung
       und Planung konnten Preisliste und Rechnungen überschreiben und das
       Betreiberprotokoll leeren, das sie nicht einmal lesen. Jetzt gilt der
       gespeicherte Stand; aus der Übermittlung nur Zähler und Sitzungsmarke.
       Mitgeschicktes wird übergangen, nicht abgewiesen — eine veraltete
       Kopie darf das Speichern nicht blockieren. */
    const oben = { ...gespeichert,
      ...Object.fromEntries(BESTAND_FELDER.filter((x) => hat(uebermittelt, x)).map((x) => [x, uebermittelt[x]])) };
    const zusammen = verlorenesZurueck(gespeichert, { ...oben, mandanten: [geschickt] });
    const ersetzt = zusammen.mandanten.find((m) => m && m.id === ort.betrieb.id);
    return { ...zusammen,
      mandanten: gespeichert.mandanten.map((m, i) => (i === ort.index ? ersetzt : m)) };
  }

  /* --------------------------- Der Betreiber ---------------------------
     Seine eigenen Felder ganz, an jedem Betrieb nur das Kaufmännische.

     Anlegen und Löschen eines Betriebs gehören ausdrücklich dazu: Ein neu
     angelegter Mandant wird vollständig übernommen — er stammt aus der
     Betreiberkonsole und hat noch keinen Inhalt, den man schützen müsste.
     Ein Betrieb, den die Oberfläche nicht mehr mitschickt, verschwindet.  */
  if (umfang === SCHREIBEN_BETREIBER) {
    /* Auch der Betreiber befüllt einen leeren Raum nicht über diesen Weg,
       sondern über /api/bestand-anlegen — dort wird die Gestalt geprüft. */
    if (!gespeichert || typeof gespeichert !== "object")
      return { verweigert: "Raum ist noch nicht eingerichtet." };
    if (!uebermittelt || typeof uebermittelt !== "object") return null;

    const aus = { ...gespeichert };
    for (const feld of [...BESTAND_FELDER, ...BETREIBER_FELDER]) {
      if (Object.prototype.hasOwnProperty.call(uebermittelt, feld)) aus[feld] = uebermittelt[feld];
    }

    const istMandantObj = (m) => !!m && typeof m === "object" && !Array.isArray(m);
    const gespeicherteMandanten = Array.isArray(gespeichert.mandanten) ? gespeichert.mandanten.filter(istMandantObj) : [];
    const alteNachId = new Map(gespeicherteMandanten.map((m) => [m.id, m]));
    const alteNachTrim = new Map();
    for (const m of gespeicherteMandanten) {
      if (typeof m.id === "string") alteNachTrim.set(m.id.trim(), m);
    }
    const rohUebermittelt = Array.isArray(uebermittelt.mandanten) ? uebermittelt.mandanten : [];
    if (rohUebermittelt.some((m) => !istMandantObj(m))) {
      return { verweigert: "Ein Betrieb ist kein Objekt.", code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
    }
    /* W-GB2: Kennungen (kein Leerraum-Bypass, keine Doppelungen), Status-Enum und W12 pilotModus vor paketeGeprueft fail-closed prüfen. */
    const geseheneIds = new Set();
    for (const geschickt of rohUebermittelt) {
      if (typeof geschickt.id === "string") {
        const trimId = geschickt.id.trim();
        if (!trimId) {
          return { verweigert: "Einem Betrieb fehlt eine gültige Kennung.", code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
        }
        if (geseheneIds.has(trimId)) {
          return { verweigert: "Zwei Betriebe tragen dieselbe Kennung.", code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
        }
        geseheneIds.add(trimId);
        if (!alteNachId.has(geschickt.id) && alteNachTrim.has(trimId)) {
          return { verweigert: "Die Betriebskennung stimmt ohne Rand-Leerraum mit einem gespeicherten Betrieb überein.",
            code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
        }
      }
      const alt = alteNachId.get(geschickt.id) || null;
      const sf = mandantStatusFehler(geschickt, alt);
      if (sf) return { verweigert: sf, code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
      const pmf = pilotModusFehler(geschickt, alt);
      if (pmf) return { verweigert: pmf, code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
    }
    aus.mandanten = rohUebermittelt
      .map((geschickt) => {
        const alt = alteNachId.get(geschickt.id);
        /* Neu angelegt — ohne Moduleinstellungen: Schalter, Bestätigungen, Regelwerte und
           Modulprotokoll entstehen nur über branchenmoduleZusammen (G2/G6, WP-19.0 Nachtrag). */
        if (!alt) {
          /* Interne Vorgaben (WP-I4) ebenso: nur über vorgabenZusammen (org.edit), nie mit dem neuen Betrieb. */
          const neuerBetrieb = { ...ausfallketteVerwerfen(kontobeginnVerwerfen(vertretungArtVerwerfen(jugendschutzVerwerfen(moduleinstellungenVerwerfen(geschickt))))) };   // W209 G2; ANW-T01-1 F6; C-09
          /* EXT-SEC-LOCK: Übernahme-Quittungen (Idempotenz) entstehen ausschließlich im Serverweg von einrichtungszugriff.mjs. */
          delete neuerBetrieb.einrichtungsUebernahmen;
          delete neuerBetrieb.vorgaben;
          /* § 5 Abs. 2 ArbZG ebenso: nur über ruhezeitAusnahmeZusammen, das Wer und Wann selbst setzt. */
          if (neuerBetrieb.einstellungen && typeof neuerBetrieb.einstellungen === "object" && ABS2_FELD in neuerBetrieb.einstellungen) {
            const ohne = { ...neuerBetrieb.einstellungen };
            delete ohne[ABS2_FELD];
            neuerBetrieb.einstellungen = ohne;
          }
          /* Anheftungen (WP-I7 Teil 6) ebenso: nur über anheftenZusammen. */
          delete neuerBetrieb.angeheftet;
          /* Rückgängig-Daten der Planvorschlag-Übernahme (WP-I7 Stufe 2) entstehen nur in der eigenen Server-Aktion (planer-aktion.mjs). */
          delete neuerBetrieb.planerRueckgaengig;
          /* Wirkungsbeginn der Schichtmodelle (E-9): nur der Server schreibt ihn fest (schichtmodell-sperre.mjs). */
          delete neuerBetrieb.schichtmodellWirkungAb;
          delete neuerBetrieb.schichtmodellWirkungNachweis;   // W71 P6 (3): Nachweis ebenso
          /* Monatsabschluss und eingefrorenes Ist (Lohnexport-Marke, WP-16/16c) entstehen nur auf dem Server (POST /api/monatsabschluss):
             eine erfundene Exportmarke dürfte sonst eine Korrekturrevision auf erfundener Grundlage freischalten (wie funktionen/daten.mjs, Raum anlegen). */
          delete neuerBetrieb.monatsabschluss;
          /* Urlaubskonten und Urlaubsfristen entstehen nur über POST /api/urlaubskonto (urlaubskonto.mjs). */
          delete neuerBetrieb.urlaubskonten;
          if (neuerBetrieb.einstellungen && typeof neuerBetrieb.einstellungen === "object" && "urlaubsfristen" in neuerBetrieb.einstellungen) {
            const ohneU = { ...neuerBetrieb.einstellungen };
            delete ohneU.urlaubsfristen;
            neuerBetrieb.einstellungen = ohneU;
          }
          delete neuerBetrieb.istEingefroren;
          /* Lohnarten (W14 I-4 zu W9-Lohn 2/3): mit Verlauf und Mehrarbeitswahl nur über POST /api/lohnarten — ein neuer Betrieb
             beginnt mit den Startwerten, nie mit übermittelten Nummern, Verläufen oder Wahlen. */
          delete neuerBetrieb.lohnarten;
          /* Zuschlagsbasis (W9-Lohn 4) ebenso: nur über POST /api/zuschlagsbasis. */
          delete neuerBetrieb.zuschlagsbasis;
          /* Verlauf der Zuschlagsregeln (W71 S6): schreibt nur der Server — ein neuer Betrieb beginnt ohne. */
          delete neuerBetrieb.zuschlaegeVerlauf;
          /* Schichtmodelle und Zuordnungen (IMP-6 Teil 2) ebenso: nur über schichtzuordnungZusammen (Planung, Leitung). */
          delete neuerBetrieb.schichtmodelle;
          delete neuerBetrieb.schichtmodellFassungen;   // W83 P6 (4): Fassungen ebenso
          if (Array.isArray(neuerBetrieb.personen))
            neuerBetrieb.personen = neuerBetrieb.personen.map((x) => {
              if (!x || typeof x !== "object" || !Object.prototype.hasOwnProperty.call(x, "schichtmodellZuordnungen")) return x;
              const { schichtmodellZuordnungen: _weg, ...ohne } = x; // eslint-disable-line no-unused-vars
              return ohne;
            });
          /* Entwurfsmodell (P18, Review M-1): weder Marke noch Versionen, Entwürfe oder Entwurfszellen. */
          /* Preisversion (W14 M-2): ein neuer Vertrag hat die aktuelle Version, keine Wechsel — nie, was der Client schickt. */
          /* Serverfelder (Wann/Wer, Merker, bestätigungspflichtige Schalter) und § 34a: Stand und Beginn setzt der Server. */
          const geprueft = paketeGeprueft(preisfelderNeu(lohnfreigabeVerwerfen(entwurfsmodellVerwerfen(kiSteuerungVerwerfen(neuerBetrieb)))), null);
          return serverfelderBeiAnlage(geprueft, { heute: betriebstagHeute() });
        }
        const zusammen = { ...alt };
        for (const feld of KAUFMAENNISCHE_FELDER) {
          if (Object.prototype.hasOwnProperty.call(geschickt, feld))
            zusammen[feld] = geschickt[feld];
        }
        return paketeGeprueft(zusammen, alt);     // alles Übrige bleibt, wie es war
      });
    /* W59 (Entscheidung 04.12.2026 11:00 Nr. 2): neue Buchungen nur unter der aktuell freigegebenen Preisversion. */
    for (const m of aus.mandanten) {
      const altM = (m && alteNachId.get(m.id)) || null;
      /* W85 F2 (dunkel, CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): der Tarif eines gespeicherten Vertrags nur über POST /api/tarifwechsel;
         ein neuer Betrieb nur mit einem Tarif der aktuellen Preisversion. */
      const t = tarifwechselAn() ? tarifPutPruefen(m, altM) : null;
      if (t) return { verweigert: t.grund, code: t.code, status: 422 };
      const b = buchungPreisversionPruefen(m, altM);
      if (b) return { verweigert: b.grund, code: b.code, status: 422 };
      /* W-GB2: Auch bei ausgeschaltetem Zustimmungsschalter keinen unbekannten Tarif für neue oder geänderte Verträge speichern. */
      if (!tarifwechselAn() && (!altM || m.tarif !== altM.tarif)) {
        const tu = altM && m.tarif === undefined
          ? { code: TARIFWECHSEL_CODE.UNBEKANNT, grund: "Unbekannter Tarif." }
          : tarifPutPruefen(m, null);
        if (tu) return { verweigert: tu.grund, code: tu.code, status: 422 };
      }
      /* Review C-3: Form der Vertragsangaben (Jahresvorauszahlung, Pilotrabatt, Intelligence) vor dem Speichern. */
      const pf = preisgestaltungVertragFehler(m, altM);
      if (pf) return { verweigert: pf, code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
    }
    const doppelt = pilotNummernDoppelt(aus.mandanten);
    if (doppelt !== null) return { verweigert: `Die Pilotnummer ${doppelt} ist mehrfach vergeben.`, code: PREISGESTALTUNG_UNGUELTIG_CODE, status: 400 };
    return aus;
  }

  /* Ab hier: eingeschränktes Schreiben. Ohne gespeicherten Stand gibt es
     nichts, worauf sich zusammenführen ließe. */
  if (!gespeichert || typeof gespeichert !== "object") return null;
  if (!uebermittelt || typeof uebermittelt !== "object") return null;

  const neu = { ...gespeichert };
  for (const feld of BESTAND_FELDER) {
    if (Object.prototype.hasOwnProperty.call(uebermittelt, feld)) neu[feld] = uebermittelt[feld];
  }

  const alt = eigenerMandant(gespeichert, sitzung);
  if (!alt) return neu;

  /* Der übermittelte Betrieb wird über seine Kennung gesucht, nicht über
     den Index — die Oberfläche hat die Liste unter Umständen gekürzt
     bekommen (siehe bestandFuerRolle). */
  const geschickt = Array.isArray(uebermittelt.mandanten)
    ? uebermittelt.mandanten.find((x) => x && x.id === alt.id)
    : null;
  if (!geschickt) return neu;

  const zusammen = { ...alt, ...eigenesZusammen(alt, geschickt, sitzung.person) };

  /* Die eigene Person darf sich selbst pflegen — aber nur das, was ihr
     gehört. Bis September 2026 stand hier eine Ausschlussliste: Rolle,
     Bereich, Status und ein paar Vertragsfelder blieben, alles übrige kam
     durch. Übersehen wurde dabei das Wesentliche: `qualifikationen` und
     `qualNachweise` waren nicht darunter.

     Damit konnte sich eine beschäftigte Person per API die Pflegefachkraft
     eintragen und einen gültigen Nachweis dazu — und genau das Gate
     aushebeln, an dem die ganze Anwendung hängt: Wer ohne die nach § 4
     PflBG vorbehaltene Qualifikation eingeteilt wird, soll blockiert
     werden. Ein Katalogeintrag mit harter Sperre nützt nichts, wenn jeder
     sich die Sperre selbst wegschreiben kann. In der Oberfläche gab es den
     Weg nie; der Server verließ sich darauf.

     Deshalb jetzt umgekehrt: eine Liste dessen, was durchkommt. Was ein
     Betrieb über eine Person festhält — Qualifikation, Nachweis,
     Kompetenz, Vertrag, Einschränkung, Personalnummer —, bleibt so
     stehen, wie die Leitung es eingetragen hat. Was neu hinzukommt, ist
     erst einmal geschützt und wird bewusst freigegeben. */
  const ich = sitzung.person;
  if (Array.isArray(alt.personen) && ich !== null && ich !== undefined
      && Array.isArray(geschickt.personen)) {
    const meineNeu = geschickt.personen.find((p) => p && p.id === ich);
    if (meineNeu) {
      zusammen.personen = alt.personen.map((p) => {
        if (p.id !== ich) return p;
        const aus = { ...p };
        for (const feld of SELBST_FELDER) {
          if (Object.prototype.hasOwnProperty.call(meineNeu, feld)) aus[feld] = meineNeu[feld];
        }
        return aus;
      });
    }
  }

  /* SI-01: Auch für Beschäftigte serverseitig festhalten (ohne SELBST_FELDER zu öffnen). */
  const mitAdresse = optionen.loeschlauf === true ? zusammen : adressAenderungenNachziehen(alt, zusammen);
  /* Mitteilungen aus eigenen Vorgängen (Notruf, Tauschmeldung) erzeugt der
     Server — dazu wird eine Push-Anmeldung an der Person zum Merker. */
  /* RB-4: dazu die neutralen Mitteilungen zu einer neuen eigenen Krankmeldung (krankmeldung.mjs). */
  const mitMitteilungen = krankmeldungMitteilungen(alt, mitteilungenErzeugen(alt, mitAdresse, sitzung.person), sitzung.person);
  neu.mandanten = gespeichert.mandanten.map((x) => (x && x.id === alt.id ? mitMitteilungen : x));
  return neu;
}

/* --------------------------------------------------------------------------
   SCHREIBEN NUR IN DER EIGENEN EINHEIT

   Die Schichtverantwortung plant ihren Bereich und entscheidet dessen
   Anliegen. Geprüft wird nicht die Absicht, sondern das Ergebnis: Feld für
   Feld, Eintrag für Eintrag gegen den gespeicherten Stand.

   Bis Oktober 2026 genügte eine Liste von Feldern, die im Ganzen
   durchgingen — Anfragen, Nachrichten, Dienstbuch, Unterschreitungen,
   Änderungen, Protokoll —, dazu Stempeluhr und Zeiterfassung unter den
   Tagesfeldern. Damit ließen sich fremde Anträge löschen oder auf eine
   andere Person umhängen, das Protokoll leeren, Nachrichten anderer
   Bereiche ersetzen und Stempelzeiten samt Ortsurteil von Hand setzen,
   vorbei an /api/stempeln. Und wer am eigenen Eintrag „ALLE" trug, durfte
   alles.

   Welcher Bereich ist der eigene? Maßgeblich ist allein die gespeicherte
   Person — nicht der Zugangscode, nicht die Mitgliedschaft, nicht die
   Oberfläche. Zuerst ihr Zuständigkeitsbereich (`bereich`, von der Leitung
   gepflegt), sonst ihre Zugehörigkeit von heute. „ALLE" ist für die
   Schichtverantwortung nicht vorgesehen (die Oberfläche vergibt es nur an
   Leitung, Planung und Betriebsrat) und zählt deshalb nicht als Bereich.
   Ob eine betroffene Person dazugehört, entscheidet ihre Zugehörigkeit am
   betroffenen Tag.
   -------------------------------------------------------------------------- */

/** Welcher Einheit gehört die Person an diesem Tag an?
    Dieselben Abschnitte wie die Lesesicht (zugehoerigkeitsAbschnitte in
    sicht.mjs, WP-43): Ohne Zugehörigkeit zählt `bereich`; trägt die Person
    eine, gehört sie vor dem ersten Abschnitt keiner Einheit an — bis WP-43
    fiel der Schreibweg dort auf `bereich` zurück, während die Lesesicht den
    Tag schon verschloss. Ohne gültigen Tag: keiner. */
export function einheitAm(person, datum) {
  if (!person || typeof datum !== "string" || !TAG.test(datum)) return null;
  const z = zugehoerigkeitsAbschnitte(person);
  if (!z) return person.bereich === undefined || person.bereich === null || person.bereich === "" ? null : String(person.bereich);
  const a = z.find((x) => x.von <= datum && datum <= x.bis);
  return a ? a.einheitId : null;
}

/** Der eigene Bereich einer Schichtverantwortung — aus der gespeicherten Person. */
export function eigeneEinheit(altM, ich) {
  if (!ich || !altM || typeof altM !== "object" || !Array.isArray(altM.einheiten)) return null;
  const gueltig = new Set();
  for (const e of altM.einheiten) {
    if (!e || typeof e !== "object" || e.id === undefined || e.id === null) continue;
    const id = String(e.id);
    if (!id.trim()) continue;
    gueltig.add(id);
  }
  const eindeutig = (w) => {
    if (typeof w !== "string" && typeof w !== "number") return null;
    if (typeof w === "number" && !Number.isFinite(w)) return null;
    const id = String(w);
    if (!id.trim() || id === "ALLE" || !gueltig.has(id)) return null;
    return id;
  };
  const b = eindeutig(ich.bereich);
  if (b) return b;
  return eindeutig(einheitAm(ich, heuteBerlin()));
}

/* --------------------------------------------------------------------------
   DIENSTBUCH UND ÜBERGABEN: EINHEITSBEZUG (Commit C2)

   Beide tragen `einheitId`: eine bekannte Einheit oder null (betriebsweit,
   Sache der Planung). Altbestand ohne das Feld bleibt, wie er ist. Eine
   Übergabe ist eindeutig je Tag, Dienstart und Einheit (fehlend zählt wie
   null) — nicht mehr nur je Tag und Dienstart.
   -------------------------------------------------------------------------- */
const einheitDerUebergabe = (u) => (u && u.einheitId !== undefined && u.einheitId !== null ? String(u.einheitId) : null);
const uebergabeSchluessel = (u) => `${u && u.datum}|${u && u.dienstId}|${einheitDerUebergabe(u)}`;

/* E-11 (Betreiberentscheidung 2026-12-03): Eine abgeschlossene Übergabe ist unveränderlich — auf jedem Schreibweg, der
   hier durchläuft (PUT voll und Einheit, Teilweg, Import, ein zurückgeschickter früherer Stand nach „Rückgängig").
   Erlaubt ist nur, Ergänzungen anzuhängen (Wer und Wann vom Server, frühere byte-gleich). Löschen nur im Löschlauf
   (optionen.loeschlauf). Wiederherstellen behält die heutigen Übergaben (sicherungen.mjs). Die empfangende Dienstart
   („an") setzt der Server: die tatsächlich folgende Schicht (Beginn, ohne Posten und Rufdienst, wie folgeDienst in
   src/komponenten/uebersichten-daten.js). */
export const UEBERGABE_UNVERAENDERLICH = "Abgeschlossene Übergaben sind unveränderlich. Ergänzungen lassen sich nur anhängen.";
function folgeDienstName(altM, dienstId) {
  const reihe = (Array.isArray(altM.dienstarten) ? altM.dienstarten : []).filter((d) => d && typeof d === "object" && !d.posten && d.form !== "ruf")
    .slice().sort((a, b) => String(a.start || "").localeCompare(String(b.start || "")));
  const i = reihe.findIndex((d) => String(d.id) === String(dienstId));
  return i < 0 || reihe.length < 2 ? null : (typeof reihe[(i + 1) % reihe.length].name === "string" ? reihe[(i + 1) % reihe.length].name : null);
}
/** Nur angehängte Ergänzungen an einer sonst gleichen Übergabe; Wer und Wann vom Server. Sonst null. */
/* Vom Server gesetzte Felder einer Übergabe (Zeit, Von, An, Personen): Der Browser hält nach dem Abschließen noch seine eigene Kopie mit
   eigener Uhrzeit und ungefilterten Personen (er liest erst beim nächsten Laden neu). Diese Felder zählen beim Anhängen nicht als Änderung;
   das Ergebnis behält ohnehin die des Servers (`...vorher`). Inhalt, Tag, Dienst und Einheit bleiben streng gleich. */
const UEBERGABE_SERVERFELDER = ["ergaenzungen", "zeit", "von", "an", "personen"];
function ergaenzungenAnhaengen(vorher, e, von) {
  if (!gleich(ohne(vorher, UEBERGABE_SERVERFELDER), ohne(e, UEBERGABE_SERVERFELDER))) return null;
  const alt = Array.isArray(vorher.ergaenzungen) ? vorher.ergaenzungen : [];
  const neu = Array.isArray(e.ergaenzungen) ? e.ergaenzungen : [];
  if (neu.length <= alt.length || !gleich(neu.slice(0, alt.length), alt)) return null;
  const dazu = [];
  for (const x of neu.slice(alt.length)) {
    if (!x || typeof x.text !== "string" || !x.text.trim() || x.text.length > ANMERKUNG_MAX) return null;
    dazu.push({ zeit: jetztText(), von, text: x.text });
  }
  return { ...vorher, ergaenzungen: [...alt, ...dazu] };
}
const ROLLE_ZEICHEN = Object.freeze({ kunde: "Kundenrolle", leitung: "Leitung", planer: "Planung" });
const unveraenderlichGrund = (grund) => (/Bestehende Einträge/.test(String(grund)) ? UEBERGABE_UNVERAENDERLICH : grund);
const echteKalenderDatum = (s) => typeof s === "string" && TAG.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
/** Planung und Leitung (Vollschreibrecht): bestehende Übergaben nur ergänzen, neue validiert mit „an" und Zeit vom Server. */
function uebergabenVoll(altM, neu, sitzung) {
  const altL = (Array.isArray(altM.uebergaben) ? altM.uebergaben : []).filter((e) => e && typeof e === "object");
  if (!Array.isArray(neu)) return altL.length ? { grund: UEBERGABE_UNVERAENDERLICH } : { liste: neu };
  const ich = sitzung.person === null || sitzung.person === undefined ? null
    : (Array.isArray(altM.personen) ? altM.personen : []).find((p) => p && String(p.id) === String(sitzung.person));
  /* L-15 (Review W10): ohne Person in der Sitzung zeichnet neutral die Rolle — nie `von` des Absenders oder der Autorin. */
  const name = (ich ? `${ich.vorname || ""} ${ich.nachname || ""}`.trim() || String(ich.id) : null)
    || ROLLE_ZEICHEN[sitzung.rolle] || "Vollschreibrecht";
  const dienste = new Set((Array.isArray(altM.dienstarten) ? altM.dienstarten : []).filter(Boolean).map((d) => String(d.id)));
  const personen = new Set((Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean).map((p) => String(p.id)));
  const textFeld = (t) => t === undefined || t === null || (typeof t === "string" && t.length <= ANMERKUNG_MAX);
  const r = anhaengen("uebergaben", altL, neu, { kuerzen: false,
    neuerEintrag: (e) => {
      if (!echteKalenderDatum(e.datum) || !dienste.has(String(e.dienstId))) return null;
      if (typeof e.lage !== "string" || !e.lage.trim()) return null;
      if (![e.lage, e.offen, e.vorkommnis, e.material].every(textFeld)) return null;
      return {
        id: e.id,
        datum: e.datum,
        dienstId: e.dienstId,
        einheitId: e.einheitId === undefined ? null : e.einheitId,
        lage: e.lage,
        offen: e.offen || "",
        vorkommnis: e.vorkommnis || "",
        material: e.material || "",
        von: name,
        an: folgeDienstName(altM, e.dienstId),
        zeit: jetztText(),
        personen: (Array.isArray(e.personen) ? e.personen : []).filter((x) => personen.has(String(x))).slice(0, 500),
        ergaenzungen: [],
      };
    },
    aenderung: (vorher, e) => ergaenzungenAnhaengen(vorher, e, name) });
  return r.grund ? { grund: unveraenderlichGrund(r.grund) } : r;
}

/* M-8 (Review W10, Entscheidung Koordinator 2026-12-03): Das Dienstbuch ist auf dem Vollweg append-only, nach dem
   Muster uebergabenVoll. Bestehende Einträge bleiben byte-gleich (auch Einheit, Datum, Autor); eine Korrektur ist ein
   angehängter Eintrag der Art „berichtigung“ mit `bezug` auf einen bestehenden Eintrag. durch, vonId und zeit setzt der
   Server (ohne Person in der Sitzung neutral die Rolle, wie L-15); das Datum liegt zwischen heute und 7 Tagen zurück
   (Europe/Berlin). Entfernen nur im Löschlauf (optionen.loeschlauf) und im Datenschutzlauf (eigener Weg). */
export const DIENSTBUCH_UNVERAENDERLICH = "Dienstbucheinträge sind unveränderlich. Eine Korrektur geht nur als angehängte Berichtigung.";
export const DIENSTBUCH_ARTEN = Object.freeze(["uebergabe", "vorkommnis", "hinweis", "berichtigung"]);
export const DIENSTBUCH_RUECKTAGE = 7;
const DIENSTBUCH_NEU_UNGUELTIG = `Dienstbuch: Ein neuer Eintrag braucht Art, Text und ein Datum von heute bis ${DIENSTBUCH_RUECKTAGE} Tage zurück; eine Berichtigung den Bezug auf einen bestehenden Eintrag.`;
/** Stabiler Code der Absage, wenn ein Eintrag fest ist (EINTRAG_FEST_CODES in regelwerk.mjs) — sonst null. */
function eintragFestCode(grund) {
  if (grund === UEBERGABE_UNVERAENDERLICH) return "UEBERGABE_UNVERAENDERLICH";
  if (grund === DIENSTBUCH_UNVERAENDERLICH) return "DIENSTBUCH_UNVERAENDERLICH";
  if (grund === DIENSTBUCH_NEU_UNGUELTIG) return "DIENSTBUCH_EINTRAG_UNGUELTIG";
  return null;
}
const tageZurueck = (heute, tag) => Math.round((Date.parse(`${heute}T00:00:00Z`) - Date.parse(`${tag}T00:00:00Z`)) / 864e5);
const uhrzeitBerlin = () => new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
/* Vom Server gesetzte Uhrzeit eines Dienstbucheintrags (wie UEBERGABE_SERVERFELDER): Der Browser hält nach dem Speichern
   seine eigene Kopie; über eine Minutengrenze hinweg (1,2 s Debounce) weicht `zeit` ab. Alle übrigen Felder bleiben
   streng gleich, und gespeichert bleibt weiter byte-gleich `vorher` (M-8). */
const DIENSTBUCH_SERVER_ZEIT = ["zeit"];
const DIENSTBUCH_ZEIT_FORM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dienstbuchGleichOhneZeit = (vorher, e) => (
  typeof vorher.zeit === "string" && typeof e.zeit === "string" && DIENSTBUCH_ZEIT_FORM.test(e.zeit)
  && gleich(ohne(vorher, DIENSTBUCH_SERVER_ZEIT), ohne(e, DIENSTBUCH_SERVER_ZEIT))
    ? vorher : null
);
function dienstbuchVoll(altM, neu, sitzung) {
  const altL = (Array.isArray(altM.dienstbuch) ? altM.dienstbuch : []).filter((e) => e && typeof e === "object");
  if (!Array.isArray(neu)) return altL.length ? { grund: DIENSTBUCH_UNVERAENDERLICH } : { liste: neu };
  const ich = sitzung.person === null || sitzung.person === undefined ? null
    : (Array.isArray(altM.personen) ? altM.personen : []).find((p) => p && String(p.id) === String(sitzung.person));
  const name = (ich ? `${ich.vorname || ""} ${ich.nachname || ""}`.trim() || String(ich.id) : null)
    || ROLLE_ZEICHEN[sitzung.rolle] || "Vollschreibrecht";
  const bekannt = new Set(altL.filter((e) => kennungGueltig(e.id)).map((e) => String(e.id)));
  const heute = heuteBerlin();
  const r = anhaengen("dienstbuch", altL, neu, { kuerzen: false, neuerEintrag: (e) => {
    if (!echteKalenderDatum(e.datum)) return null;
    const zurueck = tageZurueck(heute, e.datum);
    if (!(zurueck >= 0 && zurueck <= DIENSTBUCH_RUECKTAGE)) return null;
    if (!DIENSTBUCH_ARTEN.includes(e.art)) return null;
    if (typeof e.text !== "string" || !e.text.trim() || e.text.length > ANMERKUNG_MAX) return null;
    const berichtigung = e.art === "berichtigung";
    if (berichtigung && !(kennungGueltig(e.bezug) && bekannt.has(String(e.bezug)))) return null;
    return { id: e.id, datum: e.datum, art: e.art, text: e.text, zeit: uhrzeitBerlin(), durch: name, vonId: ich ? ich.id : null,
      einheitId: e.einheitId === undefined ? null : e.einheitId, ...(berichtigung ? { bezug: String(e.bezug) } : {}) };
  }, aenderung: dienstbuchGleichOhneZeit });
  if (!r.grund) return r;
  return { grund: dienstbuchGrund(r.grund) };
}
/** Grund aus `anhaengen` für das Dienstbuch auf die festen Texte (und damit die festen Codes) abbilden — Vollweg und
    Schichtverantwortung gleich (I-1, W14). */
const dienstbuchGrund = (grund) => (/Bestehende Einträge/.test(grund) ? DIENSTBUCH_UNVERAENDERLICH
  : /nicht möglich/.test(grund) ? DIENSTBUCH_NEU_UNGUELTIG : grund.replace(/^dienstbuch:/, "Dienstbuch:"));

/** Planung und Leitung: neue oder umgehängte Einträge nur mit bekannter
    einheitId oder null; neue Dienstbucheinträge und Tagesnotizen bekommen
    vonId; keine zwei Übergaben mit gleichem Tag, Dienst und Einheit. */
function einheitsbezugVoll(altM, neuM, sitzung, { loeschlauf = false } = {}) {
  const einheiten = new Set((altM.einheiten || []).filter(Boolean).map((e) => String(e.id)));
  const gueltig = (e) => e.einheitId === undefined || e.einheitId === null || einheiten.has(String(e.einheitId));
  let aus = neuM;
  for (const feld of ["dienstbuch", "uebergaben"]) {
    /* E-11: Ein anderes Gebilde als eine Liste (etwa `{}`, das die Gestalt zu [] angleicht) leert keine Übergaben. */
    if (feld === "uebergaben" && !loeschlauf && neuM[feld] !== undefined && !Array.isArray(neuM[feld])) {
      const r = uebergabenVoll(altM, neuM[feld], sitzung);
      if (r.grund) return { grund: r.grund };
    }
    /* M-8: dasselbe für das Dienstbuch. */
    if (feld === "dienstbuch" && !loeschlauf && neuM[feld] !== undefined && !Array.isArray(neuM[feld])) {
      const r = dienstbuchVoll(altM, neuM[feld], sitzung);
      if ("grund" in r && r.grund) return { grund: r.grund };
    }
    if (!Array.isArray(neuM[feld])) continue;
    const alt = new Map((Array.isArray(altM[feld]) ? altM[feld] : []).filter((e) => e && typeof e === "object" && kennungGueltig(e.id))
      .map((e) => [String(e.id), e]));
    let geaendert = false;
    const liste = [];
    for (const e of neuM[feld]) {
      if (!e || typeof e !== "object") { liste.push(e); continue; }
      const vorher = kennungGueltig(e.id) ? alt.get(String(e.id)) : undefined;
      const neu = !vorher;
      if ((neu || !gleich(vorher.einheitId, e.einheitId)) && !gueltig(e))
        return { grund: `${feld}: unbekannte Einheit.` };
      if (neu && feld === "dienstbuch" && sitzung.person !== null && sitzung.person !== undefined
          && String(e.vonId) !== String(sitzung.person)) {
        liste.push({ ...e, vonId: sitzung.person }); geaendert = true; continue;
      }
      liste.push(e);
    }
    if (feld === "uebergaben") {
      const altSchluessel = new Set([...alt.values()].map(uebergabeSchluessel));
      const gesehen = new Set();
      for (const e of liste) {
        if (!e || typeof e !== "object") continue;
        const k = uebergabeSchluessel(e);
        const neu = !(kennungGueltig(e.id) && alt.has(String(e.id)));
        if (neu && (altSchluessel.has(k) || gesehen.has(k)))
          return { grund: "Für diesen Tag, Dienst und diese Einheit gibt es schon eine Übergabe." };
        if (neu) gesehen.add(k);
      }
      if (!loeschlauf) {
        const r = uebergabenVoll(altM, liste, sitzung);
        if (r.grund) return { grund: r.grund };
        aus = { ...aus, uebergaben: r.liste };
        continue;
      }
    }
    /* M-8: auf dem Vollweg nur anhängen (ausgenommen der Löschlauf). */
    if (feld === "dienstbuch" && !loeschlauf) {
      const r = dienstbuchVoll(altM, liste, sitzung);
      if ("grund" in r && r.grund) return { grund: r.grund };
      aus = { ...aus, dienstbuch: r.liste };
      continue;
    }
    if (geaendert) aus = { ...aus, [feld]: liste };
  }
  /* Tagesnotizen (Commit C3): neue Einträge nur mit bekannter einheitId oder
     null, vonId vom Server. */
  if (neuM.notizen && typeof neuM.notizen === "object" && !Array.isArray(neuM.notizen)) {
    const altN = altM.notizen && typeof altM.notizen === "object" ? altM.notizen : {};
    let geaendert = false;
    const notizen = {};
    for (const [k, liste] of Object.entries(neuM.notizen)) {
      if (k === "__proto__" && !Object.hasOwn(altN, k)) return { grund: "notizen: ungültiger Schlüssel." };
      if (!String(k).startsWith("tag|") || !Array.isArray(liste)) { setzeEigen(notizen, k, liste); continue; }
      if (liste.length === 0) { geaendert = true; continue; }
      const alt = new Map((Array.isArray(altN[k]) ? altN[k] : []).filter((e) => e && typeof e === "object" && kennungGueltig(e.id))
        .map((e) => [String(e.id), e]));
      const neu = [];
      for (const e of liste) {
        const vorher = e && typeof e === "object" && kennungGueltig(e.id) ? alt.get(String(e.id)) : undefined;
        if (e && typeof e === "object" && (!vorher || !gleich(vorher.einheitId, e.einheitId)) && !gueltig(e))
          return { grund: "notizen: unbekannte Einheit." };
        if (e && typeof e === "object" && !vorher && sitzung.person !== null && sitzung.person !== undefined
            && String(e.vonId) !== String(sitzung.person)) { neu.push({ ...e, vonId: sitzung.person }); geaendert = true; continue; }
        neu.push(e);
      }
      notizen[k] = neu;
    }
    if (geaendert) aus = { ...aus, notizen };
  }
  return { mandant: aus };
}

/** Gehört die Person `pid` heute zum eigenen Bereich der Schichtverantwortung `ichId`?
    (Für den Versand, Commit 4 — dieselbe Regel wie in einheitZusammen.) */
export function imEigenenBereich(altM, ichId, pid) {
  const personen = (altM && Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean);
  const ich = personen.find((p) => String(p.id) === String(ichId));
  const eigene = eigeneEinheit(altM, ich);
  const eigeneNutzbar = !!eigene && !(altM && Array.isArray(altM.einheiten) && altM.einheiten.some((x) => x && x.pool && String(x.id) === eigene));
  const p = (betriebMitEinsatz(altM).personen || []).filter(Boolean).find((x) => String(x.id) === String(pid));
  return !!(eigeneNutzbar && p && einheitAm(p, heuteBerlin()) === eigene);
}

const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ohne = (o, felder) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !felder.includes(k)));
const jetztText = () => new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_MAX = 500;

/**
 * Eine Liste, an die nur angehängt wird. Neue Einträge prüft `neuerEintrag`
 * (gibt den bereinigten Eintrag oder null zurück), Änderungen an
 * bestehenden `aenderung` (Ersatz oder null). Bestehende Einträge dürfen
 * fehlen, wenn die Oberfläche die Liste hinten gekürzt hat — sie bleiben
 * dann gespeichert. Ein fehlender Eintrag davor ist eine Löschung.
 * @param {string} feld
 * @param {any} alt
 * @param {any} neu
 * @param {{neuerEintrag?: (e: any) => any, aenderung?: (vorher: any, e: any) => any, kuerzen?: boolean}} [optionen]
 * @returns {{liste?: any[], grund?: string}}
 */
function anhaengen(feld, alt, neu, { neuerEintrag = () => null, aenderung = () => null, kuerzen = true } = {}) {
  const altL = (Array.isArray(alt) ? alt : []).filter((e) => e && typeof e === "object");
  if (neu !== undefined && !Array.isArray(neu)) return { grund: `${feld}: ungültige Form.` };
  const neuL = (Array.isArray(neu) ? neu : []).filter((e) => e && typeof e === "object");
  const altIndex = new Map();
  altL.forEach((e, i) => { if (kennungGueltig(e.id)) altIndex.set(String(e.id), i); });
  const gesehen = new Set();
  const neue = [];
  const ersetzt = new Map();
  for (const e of neuL) {
    if (!kennungGueltig(e.id)) {
      /* Ohne Kennung: nur ein unveränderter gespeicherter Eintrag. */
      if (altL.some((a) => !kennungGueltig(a.id) && gleich(a, e))) continue;
      return { grund: `${feld}: Eintrag ohne Kennung.` };
    }
    const id = String(e.id);
    if (gesehen.has(id)) return { grund: `${feld}: doppelte Kennung.` };
    gesehen.add(id);
    if (!altIndex.has(id)) {
      const sauber = neuerEintrag(e);
      if (!sauber) return { grund: `${feld}: Dieser Eintrag ist über diesen Zugang nicht möglich.` };
      neue.push(sauber);
      continue;
    }
    const vorher = altL[altIndex.get(id)];
    if (gleich(vorher, e)) continue;
    const neuer = aenderung(vorher, e);
    if (!neuer) return { grund: `${feld}: Bestehende Einträge sind nicht änderbar.` };
    ersetzt.set(id, neuer);
  }
  /* Fehlende bestehende Einträge: nur am Ende der Liste (gekürzt). */
  const fehlend = [...altIndex.entries()].filter(([id]) => !gesehen.has(id)).map(([, i]) => i);
  if (fehlend.length) {
    const vorhanden = [...altIndex.entries()].filter(([id]) => gesehen.has(id)).map(([, i]) => i);
    /* Gekürzt heißt: Das Neueste ist noch da. Eine leere oder ganz neue
       Liste ersetzt das Gespeicherte — das ist keine Kürzung. Ein gar nicht
       übermitteltes Feld ändert nichts. */
    if (neu !== undefined && (!kuerzen || !vorhanden.length || Math.max(...vorhanden) > Math.min(...fehlend)))
      return { grund: `${feld}: Bestehende Einträge lassen sich nicht löschen.` };
  }
  return { liste: [...neue, ...altL.map((e) => (kennungGueltig(e.id) && ersetzt.get(String(e.id))) || e)] };
}

/**
 * Betriebsprotokoll im vollen Schreibumfang (R-04): nur anhängen, wie im Teilweg (T-04) und bei der
 * Schichtverantwortung. Bestehende Einträge bleiben unveränderlich und lassen sich nicht löschen
 * (weder ersetzen noch vorn/in der Mitte entfernen). Eine Kürzung am Ende (z. B. 200er-Grenze der
 * Oberfläche) behält die gespeicherten End-Einträge; gekappt wird erst nach dem Anhängen auf
 * ANHANG_GRENZEN.behalten (300).
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb
 * @param {any} sitzung
 * @returns {{ liste?: any[], grund?: string }}
 */
export function protokollVollZusammen(altM, neuM, sitzung) {
  const altRoh = altM && typeof altM === "object" ? altM.protokoll : undefined;
  const neuRoh = neuM && typeof neuM === "object" ? neuM.protokoll : undefined;
  if (Array.isArray(altRoh) && altRoh === neuRoh) return { liste: altRoh };
  let neuAngehaengt = 0;
  const r = anhaengen("protokoll", altRoh, neuRoh, {
    kuerzen: true,
    neuerEintrag: (e) => {
      if (typeof e.text !== "string" || !e.text || e.text.length > ANHANG_GRENZEN.textZeichen) return null;
      const zeit = e.zeit === undefined ? jetztText() : e.zeit;
      if (typeof zeit !== "string" || !zeit || zeit.length > ANHANG_GRENZEN.zeitZeichen) return null;
      const sauber = { id: e.id, zeit, text: e.text };
      if (e.durch !== undefined) {
        if (typeof e.durch !== "string" || e.durch.length > 200) return null;
        if (e.durch) sauber.durch = e.durch;
      }
      neuAngehaengt += 1;
      return sauber;
    },
  });
  if (r.grund) return { grund: r.grund };
  const liste = neuAngehaengt > 0 && r.liste.length > ANHANG_GRENZEN.behalten
    ? r.liste.slice(0, ANHANG_GRENZEN.behalten)
    : r.liste;
  return { liste };
}

/* --------------------------------------------------------------------------
   BESTÄTIGUNGSPROTOKOLL (Warnen statt sperren, Kette A; WP-10 d.1)

   Bis WP-10 kannte der Server das Feld nicht: Die Positivkataloge (Kette B)
   verwarfen es für Planung und Leitung still (vollRueckfuellen), für die
   Schichtverantwortung lehnte einheitZusammen die ganze Speicherung ab.

   Jetzt ein Protokoll, an das nur angehängt wird — für jede schreibende
   Rolle gleich:
   - neu: Person des Betriebs, gültiger Tag, bekannte Dienstart, Stufe
     „achtung" oder „recht" (Hinweise brauchen keine Bestätigung), bei
     „recht" ausdrücklich gelesen; Befunde, Aktion, Grundart (bekannte
     Kennung oder keine) und Regelstand in festen Grenzen;
   - Wer (Name, Kennung, Rolle) und Zeit setzt der Server, nie der Client;
   - Bestehendes ist unveränderlich und lässt sich nicht löschen: geändert
     oder gar nicht mitgeschickt, es bleibt der gespeicherte Eintrag (die
     Oberfläche übernimmt Wer und Zeit des Servers erst beim nächsten Laden;
     ihre eigene Kopie darf das Speichern nicht blockieren);
   - die Schichtverantwortung bestätigt nur für sich und Personen, die am
     Tag des Eintrags zu ihrem Bereich gehören (wie bei abweichungen);
   - Beschäftigte schreiben das Protokoll nicht (eigenesZusammen kennt es
     nicht), der Betriebsrat schreibt gar nicht.
   Die Mitteilung an die Leitung erzeugt danach der Server
   (bestaetigungen.mjs, d.4).
   -------------------------------------------------------------------------- */
const SPERRT = Symbol("sperrt");
const NUR_LEITUNG = Symbol("nurLeitung");
const OHNE_BEGRUENDUNG = Symbol("ohneBegruendung");
const PROTOKOLL_STUFEN = ["achtung", "recht"];
const kurzText = (t, max) => typeof t === "string" && t.length <= max;
/**
 * @param {any} altM gespeicherter Betrieb
 * @param {any} n übermittelte Liste
 * @param {any} sitzung
 * @param {null | ((pid: any, tag: string) => boolean)} imBereich nur für die Schichtverantwortung
 * @returns {{liste?: any[], grund?: string, code?: string}}
 */
export function bestaetigungenZusammen(altM, n, sitzung, imBereich) {
  const personen = new Map((Array.isArray(altM.personen) ? altM.personen : []).filter(Boolean).map((p) => [String(p.id), p]));
  const dienste = new Set((Array.isArray(altM.dienstarten) ? altM.dienstarten : []).filter(Boolean).map((d) => String(d.id)));
  const ich = sitzung.person === null || sitzung.person === undefined ? null : personen.get(String(sitzung.person));
  const meinName = ich ? `${ich.vorname || ""} ${ich.nachname || ""}`.trim() || String(ich.id) : null;
  const altL = (Array.isArray(altM.bestaetigungen) ? altM.bestaetigungen : []).filter((e) => e && typeof e === "object");
  if (n === undefined) return { liste: altL };
  if (!Array.isArray(n)) return { grund: "bestaetigungen: ungültige Form." };
  const bekannt = new Set(altL.filter((e) => kennungGueltig(e.id)).map((e) => String(e.id)));
  const gesehen = new Set();
  const neue = [];
  /* Sammelbestätigung (Review B1): eine Bestätigung je Regel, Einheit und
     Zeitraum statt je Einteilung — für strukturelle Änderungen, die viele
     Einteilungen auf einmal treffen. Nur im vollen Schreibumfang (Planung,
     Leitung, Kundenrolle); ein sperrender Befund lässt sich auch so nicht
     bestätigen. Wie viele Einteilungen sie deckt, zählt der Server
     (`anzahl`, schutzdurchsetzung.mjs). */
  const einheiten = new Set((Array.isArray(altM.einheiten) ? altM.einheiten : []).filter(Boolean).map((x) => String(x.id)));
  const sammelEintrag = (e) => {
    if (imBereich) return null;
    if (typeof e.regel !== "string" || !Object.prototype.hasOwnProperty.call(BEFUND_KATALOG, e.regel)) return null;
    if (sperrtBefund(e.regel)) return SPERRT;
    if (BEFUND_KATALOG[e.regel].schutz) return null;                       // Review S1: Schutzregeln nur einzeln
    const stufe = BEFUND_KATALOG[e.regel].stufe;
    if (!PROTOKOLL_STUFEN.includes(stufe)) return null;
    if (stufe === "recht" && e.gelesen !== true) return null;
    if (typeof e.von !== "string" || !TAG.test(e.von) || typeof e.bis !== "string" || !TAG.test(e.bis) || e.bis < e.von) return null;
    if ((Date.parse(e.bis) - Date.parse(e.von)) / 86400000 > 366) return null;
    if (e.einheitId === undefined || e.einheitId === null) return null;   // Review S1: Einheit Pflicht
    const einheitId = String(e.einheitId);
    if (!einheiten.has(einheitId)) return null;
    if (!(typeof e.aktion === "string" && /^[a-z]{1,40}$/i.test(e.aktion))) return null;
    const grundArt = e.grundArt === undefined || e.grundArt === null || e.grundArt === "" ? null : e.grundArt;
    if (grundArt !== null && !ABWEICHUNG_GRUENDE.includes(grundArt)) return null;
    if (grundArt !== null && e.grund !== undefined && e.grund !== null && !kurzText(e.grund, 200)) return null;
    return { id: e.id, art: "sammel", personId: null, datum: e.von, von: e.von, bis: e.bis, einheitId, dienstId: null, aktion: e.aktion,
      stufe, befunde: [{ regel: e.regel, stufe }], regel: e.regel, regelIds: [], anzahl: 0,
      grundArt, grund: grundArt !== null && typeof e.grund === "string" ? e.grund.trim() : "", ohneGrund: grundArt === null,
      gelesen: e.gelesen === true, durch: meinName, durchId: ich ? ich.id : null, rolle: sitzung.rolle || null,
      zeit: new Date().toISOString(), regelstand: typeof e.regelstand === "string" ? e.regelstand : null, behoben: null };
  };
  const neuerEintrag = (e) => {
    if (e.art === "sammel") return sammelEintrag(e);
    if (!personen.has(String(e.personId))) return null;
    if (typeof e.datum !== "string" || !TAG.test(e.datum)) return null;
    if (!dienste.has(String(e.dienstId))) return null;
    if (imBereich && !(ich && String(e.personId) === String(ich.id)) && !imBereich(e.personId, e.datum)) return null;
    const befunde = Array.isArray(e.befunde) ? e.befunde : [];
    if (!befunde.length || befunde.length > 20) return null;
    /* Nur Kennung aus dem Befundkatalog (Review M1) — kein Freitext. Die
       Stufe bestimmt der Katalog, nicht der Client (Nachprüfung N3). Ein
       sperrender Befund lässt sich nicht bestätigen (H1). */
    if (!befunde.every((b) => b && typeof b === "object" && Object.prototype.hasOwnProperty.call(BEFUND_KATALOG, b.regel))) return null;
    if (befunde.some((b) => sperrtBefund(b.regel))) return SPERRT;
    /* Der Server prüft selbst (WP-11, B2): Sperrt die Schutzprüfung diese
       Einteilung, hilft keine Bestätigung — auch nicht, wenn der Client den
       Befund verschweigt. */
    const daObj = (Array.isArray(altM.dienstarten) ? altM.dienstarten : []).find((d) => d && String(d.id) === String(e.dienstId));
    if (daObj && daObj.start && daObj.ende && sperrendeBefunde(personen.get(String(e.personId)), daObj, e.datum, altM.einstellungen).length) return SPERRT;
    const katalogStufen = befunde.map((b) => BEFUND_KATALOG[b.regel].stufe);
    const stufe = katalogStufen.includes("recht") ? "recht" : katalogStufen.includes("achtung") ? "achtung" : null;
    if (!PROTOKOLL_STUFEN.includes(stufe)) return null;           // ein Hinweis braucht keine Bestätigung
    if (stufe === "recht" && e.gelesen !== true) return null;
    if (!(typeof e.aktion === "string" && /^[a-z]{1,40}$/i.test(e.aktion))) return null;
    const grundArt = e.grundArt === undefined || e.grundArt === null || e.grundArt === "" ? null : e.grundArt;
    if (grundArt !== null && !ABWEICHUNG_GRUENDE.includes(grundArt)) return null;
    if (grundArt !== null && e.grund !== undefined && e.grund !== null && !kurzText(e.grund, 200)) return null;
    /* Betriebliche Höchstzahl (Betreiberentscheidung 12.12.2026): nur die Leitung, nur mit Begründung. */
    if (befunde.some((b) => b.regel === HOECHSTZAHL_BETRIEB)) {
      if (imBereich || !darfHoechstzahlUeberschreiten(sitzung.rolle)) return NUR_LEITUNG;
      if (grundArt === null || typeof e.grund !== "string" || e.grund.trim().length < BEGRUENDUNG_MIN) return OHNE_BEGRUENDUNG;
    }
    if (e.regelstand !== undefined && e.regelstand !== null && !kurzText(e.regelstand, 40)) return null;
    /* Kennungen des Regelregisters (Kette A, WP-11): nur das Kennungsformat,
       kein Text — der Betriebsrat sieht ohnehin nur Zählwerte. */
    const regelIds = e.regelIds === undefined || e.regelIds === null ? [] : e.regelIds;
    if (!Array.isArray(regelIds) || regelIds.length > 20 || !regelIds.every((x) => typeof x === "string" && /^[A-Z0-9][A-Z0-9-]{0,39}$/.test(x))) return null;
    return { id: e.id, personId: personen.get(String(e.personId)).id, datum: e.datum, dienstId: e.dienstId, aktion: e.aktion,
      stufe, befunde: [...new Set(befunde.map((b) => b.regel))].map((regel) => ({ regel, stufe: BEFUND_KATALOG[regel].stufe })),
      regelIds: [...new Set(regelIds)],
      grundArt, grund: grundArt !== null && typeof e.grund === "string" ? e.grund.trim() : "", ohneGrund: grundArt === null,
      gelesen: e.gelesen === true,
      durch: meinName, durchId: ich ? ich.id : null, rolle: sitzung.rolle || null,
      zeit: new Date().toISOString(), regelstand: typeof e.regelstand === "string" ? e.regelstand : null, behoben: null };
  };
  for (const e of n) {
    if (!e || typeof e !== "object" || !kennungGueltig(e.id)) return { grund: "bestaetigungen: Eintrag ohne Kennung." };
    const id = String(e.id);
    if (gesehen.has(id)) return { grund: "bestaetigungen: doppelte Kennung." };
    gesehen.add(id);
    /* Bestehend: immer der gespeicherte Eintrag. Was der Client daran
       geändert mitschickt (etwa seine eigene Zeit statt der des Servers),
       ist wirkungslos — das Protokoll ändert sich nur durch Anhängen. */
    if (bekannt.has(id)) continue;
    const sauber = neuerEintrag(e);
    if (sauber === SPERRT) return { grund: "bestaetigungen: Ein sperrender Befund (Schutz, Einschränkung, gesetzliche Qualifikation, Einweisung, Ruhezeit unter 11 Stunden, Bestand) lässt sich nicht bestätigen.", code: REGEL_SPERRE_CODE };
    if (sauber === NUR_LEITUNG) return { grund: "bestaetigungen: Die betriebliche Höchstzahl Dienste je Woche darf nur die Leitung überschreiten." };
    if (sauber === OHNE_BEGRUENDUNG) return { grund: `bestaetigungen: Die Überschreitung der betrieblichen Höchstzahl braucht eine Begründung (mindestens ${BEGRUENDUNG_MIN} Zeichen).` };
    if (!sauber) return { grund: "bestaetigungen: Dieser Eintrag ist über diesen Zugang nicht möglich." };
    neue.push(sauber);
    if (neue.length > BESTAETIGUNGEN_JE_SPEICHERN) return { grund: `bestaetigungen: höchstens ${BESTAETIGUNGEN_JE_SPEICHERN} neue Einträge je Speichern.` };
  }
  /* Nie verdrängen (Nachprüfung B1): Bis WP-10-Review fielen über der
     Gesamtgrenze die ältesten Einträge weg — wer schreiben durfte, konnte
     das Protokoll durch Fluten leeren. Jetzt: Ist die Grenze erreicht,
     werden neue Einträge abgewiesen; gelöscht wird nichts. Dazu eine Bremse
     je bestätigender Person und Tag. Ältere Einträge auszulagern (Archiv je
     Monat) oder nach Frist zu löschen (§ 16 Abs. 2 ArbZG: zwei Jahre) ist
     ein eigener, protokollierter Aufbewahrungslauf — noch offen. */
  if (neue.length && altL.length + neue.length > BESTAETIGUNGEN_GESAMT)
    return { grund: `bestaetigungen: Das Bestätigungsprotokoll hat seine Grenze von ${BESTAETIGUNGEN_GESAMT} Einträgen erreicht. Bitte die Leitung ansprechen — ältere Einträge werden nicht verdrängt.` };
  if (neue.length && ich) {
    /* Der Tag der Bremse ist der betriebliche Kalendertag (Europe/Berlin), nicht der UTC-Tag: `zeit` ist ein
       UTC-Zeitpunkt (ISO); ein unlesbarer Zeitpunkt zählt nicht zu heute. */
    const heute = heuteBerlin();
    const tagVon = (z) => { const ms = typeof z === "string" ? Date.parse(z) : NaN; return Number.isFinite(ms) ? heuteBerlin(new Date(ms)) : null; };
    const heuteVonMir = altL.filter((x) => String(x.durchId) === String(ich.id) && tagVon(x.zeit) === heute).length;
    if (heuteVonMir + neue.length > BESTAETIGUNGEN_JE_TAG)
      return { grund: `bestaetigungen: höchstens ${BESTAETIGUNGEN_JE_TAG} Bestätigungen je Person und Tag.` };
  }
  /* Nicht mitgeschickte Einträge bleiben gespeichert: gelöscht wird nichts. */
  return { liste: [...neue, ...altL] };
}

/* Was ein Antrag ist, bestimmt der gespeicherte Stand: Person, Art,
   Zeitraum. Die Entscheidung ändert nur Status und Begleitfelder. */
const ANTRAG_KERN = ["personId", "typ", "art", "von", "bis", "dienstId", "partnerId"];
const ANTRAG_STATUS = ["offen", "genehmigt", "abgelehnt", "zurueckgezogen"];

/**
 * Führt den Betrieb einer einheitsgebundenen Rolle zusammen.
 * @returns {{ok: boolean, mandant?: any, grund?: string, code?: string}}
 */
export function einheitZusammen(altM, neuM, sitzung, { einsatzVerborgen = null } = {}) {
  const nein = (grund) => ({ ok: false, grund });
  if (!altM || !neuM || typeof neuM !== "object") return nein("Unvollständig.");
  const personen = new Map((altM.personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  const ich = sitzung.person === null || sitzung.person === undefined ? null : personen.get(String(sitzung.person));
  if (!ich) return nein("Diesem Zugang ist keine Person des Betriebs zugeordnet. Bitte die Leitung ansprechen.");
  const ichId = String(ich.id);
  const eigene = eigeneEinheit(altM, ich);
  if (!eigene) return nein("Diesem Zugang ist kein Bereich zugeordnet. Bitte die Leitung ansprechen.");
  /* Eine Pool-Einheit ist kein eigener Bereich (C1/C2). */
  const eigeneNutzbar = !(altM.einheiten || []).some((x) => x && x.pool && String(x.id) === eigene);
  const meinName = `${ich.vorname || ""} ${ich.nachname || ""}`.trim() || ichId;
  const heute = heuteBerlin();

  /** Gehört die Person am Tag zum eigenen Bereich? Ohne gültigen Tag nein
      (WP-43, wie die Lesesicht) — bis dahin galt dann der heutige Tag, und
      ein Notruf oder Antrag ohne Datum ließ sich für eine Person quittieren
      oder entscheiden, deren Eintrag die Schichtverantwortung nicht sieht. */
  /* Rotation (WP-19.9): Einsatz und bestätigter Wechsel gelten am Tag wie die Lesesicht (einsatz-ueberlagerung.mjs). */
  const personenAmTag = new Map((betriebMitEinsatz(altM).personen || []).filter(Boolean).map((p) => [String(p.id), p]));
  const imBereich = (pid, tag) => {
    if (!eigeneNutzbar) return false;
    const p = personenAmTag.get(String(pid));
    if (!p) return false;
    return einheitAm(p, tag) === eigene;
  };
  const eigen = (pid) => String(pid) === ichId;

  /* Ohne Zugehörigkeit an diesem Tag (vor dem ersten Abschnitt, WP-43 N1c) eine eigene, klare Meldung. */
  const ohneEinheit = (pid, tag) => {
    const p = personenAmTag.get(String(pid));
    return !!p && typeof tag === "string" && TAG.test(tag) && einheitAm(p, tag) === null;
  };
  const OHNE_EINHEIT = "Person ist an diesem Tag keiner Einheit zugeordnet – Zugehörigkeit prüfen.";
  const fremdText = (pid, tag) => (ohneEinheit(pid, tag) ? OHNE_EINHEIT
    : `${(personen.get(String(pid)) || {}).nachname || "Diese Person"} gehört nicht zu deinem Bereich.`);

  const aus = { ...altM };
  const felder = new Set([...Object.keys(altM), ...Object.keys(neuM)]);
  /* Anträge zuerst: neue Urlaubseinträge hängen an ihrer Genehmigung. */
  const reihenfolge = ["anfragen", ...[...felder].filter((f) => f !== "anfragen")];
  for (const feld of reihenfolge) {
    if (!felder.has(feld)) continue;
    const a = altM[feld], n = neuM[feld];
    /* W13 L-1-Rest D/E: Mitgeschickte verborgene Tageszuordnungen werden beurteilt, auch wenn das Feld gleich aussieht. */
    if (gleich(a, n) && !(feld === "einsatzbereiche" && einsatzVerborgen && einsatzVerborgen.size)) continue;

    switch (feld) {
      /* --- Der Plan: Tag für Tag, Person für Person --- */
      case "abweichungen": {
        const altO = a && typeof a === "object" ? a : {};
        const neuO = n && typeof n === "object" && !Array.isArray(n) ? n : null;
        if (!neuO) return nein("abweichungen: ungültige Form.");
        /* Anheften (WP-I7 Teil 6): Eine angeheftete Einteilung ändert die Schichtverantwortung nicht (kein neues Recht, auch nicht das
           Aufheben); eine unlesbare Karte sperrt jede Änderung (fail closed). */
        const anh = anheftungenLesen(altM);
        for (const k of new Set([...Object.keys(altO), ...Object.keys(neuO)])) {
          if (gleich(altO[k], neuO[k])) continue;
          const [pid, tag] = String(k).split("|");
          if (!pid || !TAG.test(tag || "")) return nein("abweichungen: ungültiger Schlüssel.");
          if (!anh.ok) return nein("Anheftungen des Betriebs sind nicht lesbar – bitte die Leitung ansprechen.");
          if (anh.aktiv.has(String(k))) return nein(`Die Einteilung am ${tag} ist angeheftet; ändern können sie Planung und Leitung.`);
          if (!personen.has(pid)) return nein("Eine geänderte Person gehört nicht zum Betrieb.");
          if (!imBereich(pid, tag))
            return nein(ohneEinheit(pid, tag) ? OHNE_EINHEIT : `${personen.get(pid).nachname || "Diese Person"} gehört am ${tag} nicht zu deinem Bereich.`);
        }
        aus.abweichungen = neuO;
        break;
      }

      /* --- Bereichsplan (WP-19, Matrix B2 b): Zuordnung der eigenen Leute am Tag zu Bereichen der eigenen Einheit.
             Die Rückfüllung vor dieser Prüfung hat Unsichtbares (fremde Bereiche) schon wieder eingesetzt. --- */
      case "bereichsPlan": {
        const eigeneE = (altM.einheiten || []).find((x) => x && String(x.id) === String(eigene));
        const urteil = bereichsPlanSchicht(a, n, { imBereich,
          eigeneBereiche: new Set((eigeneE && Array.isArray(eigeneE.bereiche) ? eigeneE.bereiche : []).filter(Boolean).map((b) => b.id)) });
        if (urteil.ok === false) return nein(urteil.grund);
        /* Änderungsprotokoll (WP-19.4, B2 b): im selben Betrieb wie die Zuordnung, aus dem gespeicherten Protokoll — wird das
           Speichern danach abgewiesen (Registerwache, Fachprüfung …), entfällt beides; ohne Platz im Protokoll kein Speichern. */
        const eintrag = bereichsprotokollEintrag(a, urteil.plan, { am: new Date().toISOString(), von: ichId, einheit: eigene });
        if (eintrag) {
          const prot = bereichsprotokollAnhaengen(altM.einstellungen, eintrag);
          if ("grund" in prot) return nein(prot.grund);
          aus.einstellungen = prot.einstellungen;
        }
        aus.bereichsPlan = urteil.plan;
        break;
      }

      /* --- Tageszuordnung zum Einsatzbereich (E-15 Schritt 3): nur in die eigene Einheit, nur Personen des eigenen
             Bereichs am Tag oder aus dem Springerpool. Fremde Einträge hat die Rückfüllung schon wieder eingesetzt. --- */
      case "einsatzbereiche": {
        const pool = new Set((altM.einheiten || []).filter((x) => x && x.pool).map((x) => String(x.id)));
        const bekannteEinheiten = new Set((altM.einheiten || []).filter(Boolean).map((x) => String(x.id)));
        /* Wie die Sicht (Fall B): eigener Bereich, Springer und Pool am Tag. */
        const zeigeAnders = (pid, tag) => {
          const p = personenAmTag.get(String(pid));
          return !!p && (imBereich(pid, tag) || p.springer === true || pool.has(String(einheitAm(p, tag))));
        };
        const urteil = einsatzbereicheSchicht(a, n, { eigene: String(eigene), ab: heuteBerlin(), zeigeAnders,
          verborgen: einsatzVerborgen, bekannt: (eid) => bekannteEinheiten.has(String(eid)),
          personErlaubt: (pid, tag) => eigeneNutzbar && zeigeAnders(pid, tag) });
        if (urteil.ok === false) return nein(urteil.grund);
        aus.einsatzbereiche = urteil.plan;
        break;
      }

      /* --- Stempeluhr: nur über /api/stempeln. Was die Oberfläche nach dem
             Stempeln lokal nachzieht, weicht im Detail ab (ohne geprueftStart);
             es wird übergangen, der gespeicherte Stand bleibt. --- */
      case "einstempeln":
        break;

      /* --- Zeiterfassung: kein Rohzugriff. Die eigene Selbstauskunft läuft
             wie bei Beschäftigten über POST /api/zeit-bestaetigen; eigene
             Kopien werden übergangen, fremde Änderungen abgewiesen. --- */
      case "erfassung": {
        if (n !== undefined && (!n || typeof n !== "object" || Array.isArray(n))) return nein("erfassung: ungültige Form.");
        const r = erfassungZusammen(altM, n, ichId);
        if (r.fremd.length)
          return nein("Zeiten anderer Personen erfasst die Leitung; Stempelzeiten entstehen über die Stempeluhr.");
        aus.erfassung = r.erfassung;
        break;
      }

      /* --- Ohne Bereichsbezug: der Leitung vorbehalten (siehe unten) --- */
      case "unterschreitungen":
        return nein(`Änderungen an ${feld} sind der Leitung vorbehalten — die Einträge tragen keinen Bereich.`);

      /* --- Dienstbuch (Commit C2): neue Einträge der eigenen Einheit
             anhängen. Einheit, Autor (vonId, durch) und Zeit setzt der
             Server; Bestehendes bleibt unverändert. Fremde, Pool-, null-
             und Altbestand-Einträge sieht die Schichtverantwortung nicht
             und kann sie weder ändern noch löschen. --- */
      case "dienstbuch": {
        if (!eigeneNutzbar) return nein("Ohne eigenen Bereich (oder im Pool) kein Dienstbucheintrag.");
        const r = anhaengen(feld, a, n, { neuerEintrag: (e) => {
          if (!echteKalenderDatum(e.datum)) return null;
          /* L-21 (W10): dasselbe Datumsfenster wie im Vollweg (dienstbuchVoll). */
          const zurueck = tageZurueck(heuteBerlin(), e.datum);
          if (!(zurueck >= 0 && zurueck <= DIENSTBUCH_RUECKTAGE)) return null;
          if (!DIENSTBUCH_ARTEN.includes(e.art)) return null;
          if (typeof e.text !== "string" || !e.text.trim() || e.text.length > ANMERKUNG_MAX) return null;
          /* M-8: eine Berichtigung nur mit Bezug auf einen Eintrag der eigenen Einheit. */
          const berichtigung = e.art === "berichtigung";
          if (berichtigung && !(kennungGueltig(e.bezug) && (Array.isArray(a) ? a : [])
            .some((x) => x && String(x.id) === String(e.bezug) && String(x.einheitId) === String(eigene)))) return null;
          return { id: e.id, datum: e.datum, art: e.art, text: e.text,
            zeit: new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }),
            durch: meinName, vonId: ich.id, einheitId: eigene, ...(berichtigung ? { bezug: String(e.bezug) } : {}) };
        }, aenderung: (vorher, e) => (eintragDerEinheit(vorher, eigene) ? dienstbuchGleichOhneZeit(vorher, e) : null) });
        if (r.grund) return nein(dienstbuchGrund(r.grund));   // I-1: feste Codes auch auf dem SV-Weg
        aus.dienstbuch = r.liste;
        break;
      }

      /* --- Übergaben (Commit C2): eine neue für die eigene Einheit, eine
             bestehende der eigenen Einheit nur ergänzen (anhängen). Eindeutig
             je Tag, Dienstart und Einheit. --- */
      case "uebergaben": {
        if (!eigeneNutzbar) return nein("Ohne eigenen Bereich (oder im Pool) keine Übergabe.");
        const dienste = new Set((altM.dienstarten || []).filter(Boolean).map((d) => String(d.id)));
        const vorhanden = new Set((Array.isArray(a) ? a : []).filter((u) => u && typeof u === "object").map(uebergabeSchluessel));
        const textFeld = (t) => t === undefined || t === null || (typeof t === "string" && t.length <= ANMERKUNG_MAX);
        /* E-11: keine Kürzung — eine abgeschlossene Übergabe verschwindet auch nicht vom Listenende. */
        const r = anhaengen(feld, a, n, { kuerzen: false,
          neuerEintrag: (e) => {
            if (!echteKalenderDatum(e.datum) || !dienste.has(String(e.dienstId))) return null;
            if (typeof e.lage !== "string" || !e.lage.trim()) return null;
            if (![e.lage, e.offen, e.vorkommnis, e.material].every(textFeld)) return null;
            const s = { id: e.id, datum: e.datum, dienstId: e.dienstId, einheitId: eigene,
              lage: e.lage, offen: e.offen || "", vorkommnis: e.vorkommnis || "", material: e.material || "",
              von: meinName, an: folgeDienstName(altM, e.dienstId), zeit: jetztText(),
              personen: (Array.isArray(e.personen) ? e.personen : []).filter((x) => personen.has(String(x))).slice(0, 500),
              ergaenzungen: [] };
            const k = uebergabeSchluessel(s);
            if (vorhanden.has(k)) return null;                 // schon eine Übergabe für Tag, Dienst und Einheit
            vorhanden.add(k);
            return s;
          },
          aenderung: (vorher, e) => (eintragDerEinheit(vorher, eigene) ? ergaenzungenAnhaengen(vorher, e, meinName) : null),
        });
        if (r.grund) return nein(unveraenderlichGrund(r.grund));
        aus.uebergaben = r.liste;
        break;
      }

      /* --- Revisionsspur: nur anhängen --- */
      case "protokoll": {
        const r = anhaengen(feld, a, n, { neuerEintrag: (e) => (typeof e.text === "string" && e.text.length <= TEXT_MAX
          ? { id: e.id, zeit: jetztText(), text: e.text, durch: meinName } : null) });
        if (r.grund) return nein(r.grund);
        aus.protokoll = r.liste;
        break;
      }
      case "aenderungen": {
        const r = anhaengen(feld, a, n, { neuerEintrag: (e) => {
          if (typeof e.datum !== "string" || !TAG.test(e.datum)) return null;
          if (e.personId !== null && e.personId !== undefined && !imBereich(e.personId, e.datum)) return null;
          const s = { id: e.id, personId: e.personId ?? null, datum: e.datum, zeit: jetztText() };
          for (const f of ["von", "nach", "regelstand"]) if (typeof e[f] === "string" && e[f].length <= 200) s[f] = e[f];
          if (typeof e.vorlauf === "number" && Number.isFinite(e.vorlauf)) s.vorlauf = e.vorlauf;
          if (e.quelle === HERKUNFT_TAUSCH) s.quelle = HERKUNFT_TAUSCH;   // nur diese Herkunft; alles andere setzt der Server selbst
          return s;
        } });
        if (r.grund) return nein(r.grund);
        aus.aenderungen = r.liste;
        break;
      }
      case "einspruenge": {
        const r = anhaengen(feld, a, n, { neuerEintrag: (e) => {
          if (typeof e.datum !== "string" || !TAG.test(e.datum)) return null;
          if (!eigen(e.personId) && !imBereich(e.personId, e.datum)) return null;
          const s = { id: e.id, personId: e.personId, datum: e.datum, zeit: jetztText() };
          if (typeof e.dienstId === "string" || typeof e.dienstId === "number") s.dienstId = e.dienstId;
          return s;
        } });
        if (r.grund) return nein(r.grund);
        aus.einspruenge = r.liste;
        break;
      }

      /* --- Nachrichten: neue an den eigenen Bereich, eigene lesen ---
             Notruf- und Tauschmitteilungen sind schon verworfen, Zustellwege
             und -status kommen aus dem gespeicherten Stand (mitteilungenVorfiltern);
             die Mitteilungen zum eigenen Notruf erzeugt der Server danach. */
      case "nachrichten": {
        const r = anhaengen(feld, a, n, {
          neuerEintrag: (e) => {
            if (!personen.has(String(e.personId))) return null;
            if (!eigen(e.personId) && !imBereich(e.personId, heute)) return null;
            if (typeof e.titel !== "string" || e.titel.length > TITEL_MAX) return null;
            if (e.text !== undefined && e.text !== null && (typeof e.text !== "string" || e.text.length > MITTEILUNG_TEXT_MAX)) return null;
            return e;
          },
          /* An einer eigenen Mitteilung ändert sich nur `gelesen` (Commit 4). */
          aenderung: (vorher, e) => {
            if (!eigen(vorher.personId) || !gleich(ohne(vorher, ["gelesen"]), ohne(e, ["gelesen"]))) return null;
            return { ...vorher, gelesen: e.gelesen === true };
          },
        });
        if (r.grund) return nein(r.grund);
        aus.nachrichten = r.liste;
        break;
      }

      /* --- Notrufe: eigene absetzen, an sie gerichtete bestätigen --- */
      case "notrufe": {
        const r = anhaengen(feld, a, n, {
          neuerEintrag: (e) => notrufeZusammen([], [e], ichId, altM.personen)[0] || null,
          aenderung: (vorher, e) => {
            const zustaendig = (vorher.empfaenger || []).map(String).includes(ichId) || imBereich(vorher.personId, vorher.datum);
            if (!zustaendig || vorher.bestaetigt || !e.bestaetigt) return null;
            if (!gleich(ohne(vorher, ["bestaetigt", "durch"]), ohne(e, ["bestaetigt", "durch"]))) return null;
            return { ...vorher, bestaetigt: new Date().toISOString(), durch: meinName };
          },
        });
        if (r.grund) return nein(r.grund);
        aus.notrufe = r.liste;
        break;
      }

      /* --- Anträge --- */
      case "anfragen": {
        const altL = (Array.isArray(a) ? a : []).filter(Boolean);
        if (n !== undefined && !Array.isArray(n)) return nein("anfragen: ungültige Form.");
        const neuL = (Array.isArray(n) ? n : []).filter(Boolean);
        const altNachId = new Map(altL.map((x) => [String(x.id), x]));
        const gesehen = new Set();
        const ergebnis = [];
        for (const x of neuL) {
          if (!kennungGueltig(x.id)) return nein("anfragen: Eintrag ohne Kennung.");
          const id = String(x.id);
          if (gesehen.has(id)) return nein("anfragen: doppelte Kennung.");
          gesehen.add(id);
          const vorher = altNachId.get(id);
          if (!vorher) {
            /* Neu: der eigene Antrag (offen) oder eine Anfrage an den eigenen Bereich (offen). */
            if (!eigen(x.personId) && !imBereich(x.personId, x.von)) return nein(fremdText(x.personId, x.von));
            if ((x.status || "offen") !== "offen")
              return nein("Ein neuer Antrag ist offen — entschieden wird er danach.");
            /* Review W10 H-3: Einsatzanfragen nur mit plan.edit (die Marke setzt zusammenfuehren). */
            if (x.typ === "einsatz" && !(darf(sitzung.rolle, "plan.edit.unit") || darf(sitzung.rolle, "plan.edit.all")))
              return nein("Einsatzanfragen stellt die Planung.");
            ergebnis.push({ ...partnerFeldFuerEigenen(null, x), status: "offen", freigaben: undefined, entschieden: undefined, durch: undefined });
            continue;
          }
          if (gleich(vorher, x)) { ergebnis.push(vorher); continue; }
          /* Die gewählte Gegenseite eines Tauschs antwortet selbst (tausch-gegenseite.mjs), auch als Schichtverantwortung. */
          if (istPartner(vorher, ichId) && vorher.status === "offen" && x.partnerAntwort !== vorher.partnerAntwort
            && (x.status || "offen") === "offen") {
            ergebnis.push(partnerAntwortAnwenden(vorher, x, meinName));
            continue;
          }
          /* Befund B2 (Review #356): Ein fremder Antrag außerhalb des Bereichs (nicht eigen, Person am ersten Tag nicht
             im Bereich, kein offenes Tauschgesuch ohne Partner) antwortet wie eine Kennung, die es nicht gibt — sonst
             verrieten 403-Texte seine Existenz. Geprüft wird wie für einen neuen Antrag; was das besteht, wird still
             übergangen: Der gespeicherte Antrag bleibt, wie er war. Im Schreibweg (zusammenfuehren) kommt ein solcher
             Antrag hier gar nicht mehr an: schichtVerborgenAlsUnbekannt hat jede Kennung, die die Lesesicht
             (schichtAnfragen, mit Sichtfenster) nicht zeigt, schon vorher zur unbekannten gemacht (Review #361 N1).
             Dieser Zweig bleibt als zweite Sicherung für Aufrufe ohne diesen Schritt. */
          if (!eigen(vorher.personId) && !imBereich(vorher.personId, vorher.von)
            && !(vorher.typ === "tausch" && vorher.status === "offen" && !vorher.partnerId)) {
            if (!eigen(x.personId) && !imBereich(x.personId, x.von)) return nein(fremdText(x.personId, x.von));
            if ((x.status || "offen") !== "offen")
              return nein("Ein neuer Antrag ist offen — entschieden wird er danach.");
            ergebnis.push(vorher);
            continue;
          }
          /* Wem der Antrag gehört, steht im gespeicherten Stand. */
          for (const f of ANTRAG_KERN)
            if (!gleich(vorher[f], x[f]) && !(eigen(vorher.personId) && f !== "personId" && f !== "typ"))
              return nein("Ein bestehender Antrag lässt sich nicht auf eine andere Person, Art oder Zeit umschreiben.");
          if (eigen(vorher.personId)) {
            /* Bereits entschiedene oder zurückgezogene eigene Anträge sind unveränderbar (W13-B). */
            if (vorher.status !== undefined && vorher.status !== "offen")
              return nein("Ein bereits entschiedener oder zurückgezogener Antrag lässt sich nicht mehr ändern.");
            /* Den eigenen Antrag entscheidet jemand anderes. */
            if (!ANTRAGSTATUS_SELBST.includes(x.status) && x.status !== vorher.status)
              return nein("Den eigenen Antrag entscheidet die Leitung oder eine andere zuständige Person.");
            ergebnis.push({ ...partnerFeldFuerEigenen(vorher, x), status: ANTRAGSTATUS_SELBST.includes(x.status) ? x.status : vorher.status,
              freigaben: vorher.freigaben, entschieden: vorher.entschieden, durch: vorher.durch, antwort: vorher.antwort });
            continue;
          }
          const ohneMich = (l) => (l || []).filter((y) => String(y) !== ichId).map(String);
          const nurInteresse = gleich(ohne(vorher, ["interessenten"]), ohne(x, ["interessenten"]))
            && gleich(ohneMich(vorher.interessenten), ohneMich(x.interessenten));
          if (nurInteresse) { ergebnis.push(x); continue; }   // eigene Meldung auf ein Tauschgesuch
          if (!imBereich(vorher.personId, vorher.von))
            return nein(`${fremdText(vorher.personId, vorher.von)} Der Antrag ist Sache der Leitung.`);
          if (!ANTRAG_STATUS.includes(x.status)) return nein("anfragen: unbekannter Status.");
          /* Freigaben: höchstens die eigene kommt hinzu, Bestehendes bleibt.
             Reine Zeitstempel-Drift der Client-Kopie (der Server stempelt `zeit` beim Speichern)
             darf Folgespeicherungen nicht blockieren — gespeichert bleibt immer `fV`. */
          const DE_ZEITSTEMPEL = /^(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.\d{4},?[ \u00a0](?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
          const freigabeUnveraendert = (altE, neuE) => {
            if (gleich(altE, neuE)) return true;
            if (!altE || typeof altE !== "object" || Array.isArray(altE)
              || !neuE || typeof neuE !== "object" || Array.isArray(neuE)) return false;
            if (!gleich(ohne(altE, ["zeit"]), ohne(neuE, ["zeit"]))) return false;
            return typeof altE.zeit === "string" && typeof neuE.zeit === "string"
              && DE_ZEITSTEMPEL.test(altE.zeit)
              && DE_ZEITSTEMPEL.test(neuE.zeit);
          };
          const fV = Array.isArray(vorher.freigaben) ? vorher.freigaben : [];
          const fN = Array.isArray(x.freigaben) ? x.freigaben : [];
          if (fN.length < fV.length || fN.length > fV.length + 1
            || !fV.every((altE, i) => freigabeUnveraendert(altE, fN[i])))
            return nein("Bestehende Freigaben eines Antrags sind nicht änderbar.");
          /* S2-04: Mehrstufige Genehmigung auch serverseitig erzwingen (identische Standardstufen wie src/lib/fachlogik.js). */
          const STUFEN_STD = { urlaub: 1, tausch: 1, schulung: 2, sonder: 2, krank: 0, ausgleich: 1 };
          const stufenQuelle = altM && altM.genehmigungsstufen && typeof altM.genehmigungsstufen === "object"
            && !Array.isArray(altM.genehmigungsstufen)
            ? altM.genehmigungsstufen : STUFEN_STD;
          const stufenSchluessel = vorher.art || vorher.typ;
          const rawNoetig = Object.hasOwn(stufenQuelle, stufenSchluessel)
            ? stufenQuelle[stufenSchluessel]
            : (Object.hasOwn(STUFEN_STD, stufenSchluessel) ? STUFEN_STD[stufenSchluessel] : 1);
          const noetig = Number.isInteger(rawNoetig) && rawNoetig >= 0 ? rawNoetig : 1;
          const hatVonId = (e) => e.vonId !== undefined && e.vonId !== null && String(e.vonId) !== "";
          const bereitsFreigegeben = fV.some((e) => e && typeof e === "object"
            && (hatVonId(e)
              ? String(e.vonId) === ichId
              : (meinName && typeof e.von === "string" && e.von.trim() === meinName)));
          if (fN.length > fV.length && bereitsFreigegeben)
            return nein("Jede Genehmigungsstufe muss von einer anderen Person erteilt werden.");
          const eigeneFreigabe = { von: meinName, zeit: jetztText() };
          const freigaben = fN.length > fV.length
            ? [...fV, eigeneFreigabe]
            : (noetig === 1 && fV.length === 0 && x.status === "genehmigt" && vorher.status !== "genehmigt"
              ? [eigeneFreigabe]
              : fV);
          const eindeutigePersonen = new Set(freigaben.map((e) => e && typeof e === "object"
            ? (hatVonId(e) ? `id:${e.vonId}` : typeof e.von === "string" ? `name:${e.von.trim()}` : "")
            : "").filter((k) => k && k !== "name:")).size;
          if (x.status === "genehmigt" && vorher.status !== "genehmigt"
            && (freigaben.length < noetig || (noetig > 1 && eindeutigePersonen < noetig)))
            return nein(`Für die Genehmigung sind ${noetig} Freigaben durch verschiedene Personen erforderlich.`);
          const entschieden = x.status !== vorher.status && x.status !== "offen";
          ergebnis.push({ ...vorher, status: x.status, freigaben,
            antwort: typeof x.antwort === "string" && x.antwort.length <= TEXT_MAX ? x.antwort : vorher.antwort,
            interessenten: x.interessenten ?? vorher.interessenten,
            entschieden: entschieden ? jetztText() : vorher.entschieden,
            durch: entschieden ? meinName : vorher.durch });
        }
        for (const v of altL) {
          if (gesehen.has(String(v.id))) continue;
          if (!eigen(v.personId)) return nein("Fremde Anträge lassen sich nicht löschen.");
          if (v.status !== undefined && v.status !== "offen")
            return nein("Ein bereits entschiedener oder zurückgezogener Antrag lässt sich nicht löschen.");
        }
        aus.anfragen = ergebnis;
        break;
      }

      /* --- Abwesenheiten: Krankmeldung im Bereich, Urlaub nur mit Genehmigung --- */
      case "abwesenheiten": {
        const anfragenNeu = Array.isArray(aus.anfragen) ? aus.anfragen : [];
        const anfragenAlt = new Map((Array.isArray(altM.anfragen) ? altM.anfragen : []).filter(Boolean).map((x) => [String(x.id), x]));
        /* RB-2 (Betreiberentscheidung 2026-11-11): Eine neue Krankmeldung — die eigene oder die einer Person,
           für die sie an diesen Tagen zuständig ist (svZustaendig) — nimmt die Schichtverantwortung als
           eingegangenen Fall entgegen. Wirksam (Abwesenheit) wird sie erst mit der endgültigen Bestätigung
           durch Planung oder Leitung; das vorläufige Bestätigen läuft über POST /api/krankmeldung. */
        let nOhneKrank = n;
        if (Array.isArray(n)) {
          const altIds = new Set((Array.isArray(a) ? a : []).filter((x) => x && typeof x === "object").map((x) => String(x.id)));
          const krankNeu = n.filter((e) => e && typeof e === "object" && e.art === "krank" && kennungGueltig(e.id) && !altIds.has(String(e.id)));
          if (krankNeu.length) {
            const k = krankAlsFaelle(a, krankNeu, altM.krankmeldungen,
              (e) => eigen(e.personId) || svZustaendig(altM, ich, e.personId, e.von, e.bis),
              { personId: ich.id, rolle: "subplaner" }, new Date());
            if (k.verworfen) return nein("abwesenheiten: Diese Krankmeldung ist über diesen Zugang nicht möglich.");
            if (k.faelle.length) aus.krankmeldungen = [...k.faelle, ...(Array.isArray(altM.krankmeldungen) ? altM.krankmeldungen : [])];
            nOhneKrank = n.filter((e) => !krankNeu.includes(e));
          }
        }
        const r = anhaengen(feld, a, nOhneKrank, { kuerzen: false, neuerEintrag: (e) => {
          if (typeof e.von !== "string" || !kalendertagEcht(e.von) || typeof e.bis !== "string" || !kalendertagEcht(e.bis) || e.bis < e.von)
            return null;
          if (!textOderLeer(e.notiz)) return null;
          const meine = eigen(e.personId);
          if (!meine && !(imBereich(e.personId, e.von) && imBereich(e.personId, e.bis))) return null;
          /* RB-2: neue Krankmeldungen sind oben schon zu Fällen geworden; als Abwesenheit nie. */
          if (e.art === "krank") return null;
          /* Alles andere entsteht aus einem Antrag, den dieser Vorgang genehmigt —
             nicht aus der eigenen Person und nicht ohne Antrag. */
          if (meine) return null;
          const antrag = anfragenNeu.find((x) => x && x.status === "genehmigt" && String(x.personId) === String(e.personId)
            && x.art === e.art && x.von === e.von && x.bis === e.bis
            && (anfragenAlt.get(String(x.id)) || {}).status !== "genehmigt");
          if (!antrag) return null;
          return { id: e.id, personId: e.personId, art: e.art, von: e.von, bis: e.bis,
            notiz: typeof e.notiz === "string" ? e.notiz : "" };
        } });
        if (r.grund) return nein(r.grund);
        aus.abwesenheiten = r.liste;
        break;
      }

      /* --- Personen: nur die eigene, nur ihre Selbstfelder --- */
      case "personen": {
        const neuL = Array.isArray(n) ? n.filter(Boolean) : null;
        if (!neuL) return nein("personen: ungültige Form.");
        const altL = (Array.isArray(a) ? a : []).filter(Boolean);
        if (neuL.length !== altL.length || neuL.some((p, i) => String(p.id) !== String(altL[i].id)))
          return nein("Personal anlegen oder entfernen ist der Leitung vorbehalten.");
        const liste = [];
        for (let i = 0; i < altL.length; i++) {
          const vorher = altL[i], p = neuL[i];
          if (gleich(vorher, p)) { liste.push(vorher); continue; }
          if (!eigen(vorher.id)) return nein("Angaben anderer Personen ändert die Leitung.");
          for (const k of new Set([...Object.keys(vorher), ...Object.keys(p)]))
            if (!gleich(vorher[k], p[k]) && !SELBST_FELDER.includes(k))
              return nein(`An der eigenen Person ist ${k} der Leitung vorbehalten.`);
          liste.push(p);
        }
        aus.personen = liste;
        break;
      }

      /* --- Tagesnotizen (Commit C3): notizen[„tag|JJJJ-MM-TT"] ---
             Neue Notizen der eigenen Einheit anhängen (Einheit, Autor, Zeit
             setzt der Server), eigene (selbst verfasste, eigene Einheit)
             löschen. Bestehende sind unveränderlich; fremde, Pool-, null-
             und Altbestand-Notizen sieht die Schichtverantwortung nicht und
             kann sie weder ändern, löschen noch übernehmen. Personennotizen
             („person|…") bleiben der Leitung vorbehalten. --- */
      case "notizen": {
        const altO = a && typeof a === "object" && !Array.isArray(a) ? a : {};
        if (n !== undefined && (!n || typeof n !== "object" || Array.isArray(n))) return nein("notizen: ungültige Form.");
        const neuO = n || {};
        const ergebnis = {};
        for (const k of new Set([...Object.keys(altO), ...Object.keys(neuO)])) {
          const altHat = Object.hasOwn(altO, k);
          const neuHat = Object.hasOwn(neuO, k);
          if (gleich(altHat ? altO[k] : undefined, neuHat ? neuO[k] : undefined)) {
            if (altHat) setzeEigen(ergebnis, k, altO[k]);
            continue;
          }
          if (!neuHat) { setzeEigen(ergebnis, k, altO[k]); continue; }          // nicht mitgeschickt: bleibt
          if (!/^tag\|\d{4}-\d{2}-\d{2}$/.test(k)) return nein("Personennotizen sind der Leitung vorbehalten.");
          if (!eigeneNutzbar) return nein("Ohne eigenen Bereich (oder im Pool) keine Tagesnotiz.");
          if (!Array.isArray(neuO[k])) return nein("notizen: ungültige Form.");
          const altL = (Array.isArray(altO[k]) ? altO[k] : []).filter((e) => e && typeof e === "object");
          const altNach = new Map(altL.filter((e) => kennungGueltig(e.id)).map((e) => [String(e.id), e]));
          const gesehen = new Set();
          const neue = [];
          for (const e of neuO[k]) {
            if (!e || typeof e !== "object" || !kennungGueltig(e.id)) return nein("notizen: Eintrag ohne Kennung.");
            const id = String(e.id);
            if (gesehen.has(id)) return nein("notizen: doppelte Kennung.");
            gesehen.add(id);
            const vorher = altNach.get(id);
            if (vorher) {
              if (!gleich(vorher, e)) return nein("Bestehende Tagesnotizen sind nicht änderbar.");
              continue;
            }
            if (typeof e.text !== "string" || !e.text.trim() || e.text.length > ANMERKUNG_MAX)
              return nein("Eine Tagesnotiz braucht einen Text mit höchstens 2000 Zeichen.");
            neue.push({ id: e.id, text: e.text, von: meinName, vonId: ich.id, zeit: jetztText(), einheitId: eigene });
          }
          const bleiben = [];
          for (const e of altL) {
            if (!kennungGueltig(e.id) || gesehen.has(String(e.id))) { bleiben.push(e); continue; }
            /* gelöscht: nur die eigene Notiz der eigenen Einheit */
            if (!(eintragDerEinheit(e, eigene) && String(e.vonId) === ichId))
              return nein("Fremde Tagesnotizen lassen sich nicht löschen.");
          }
          const rest = [...neue, ...bleiben];
          if (rest.length) ergebnis[k] = rest;
        }
        aus.notizen = ergebnis;
        break;
      }

      /* --- Ausschreibungen (Commit C1) ---
             Bis C1 nahm der Server von der Schichtverantwortung nur die eigene
             Bewerbung an; Anlegen, Vergeben und Zurückziehen, die ihre
             Oberfläche anbietet, verwarf er still. Jetzt:
             - neu: nur offen, ohne Bewerbungen, bekannte Dienstart; die
               verantwortende Einheit setzt der Server (eigene Einheit),
               ebenso Ersteller und Zeit — der Client bestimmt sie nicht;
             - eigene Einheit: zurückziehen oder vergeben (nur aus „offen“,
               nur an eine Person des eigenen Bereichs am Tag — das Eintragen
               in den Plan prüft abweichungen ohnehin genauso);
             - fremde Einheit, null, Altbestand: unverändert, nur die eigene
               Bewerbung; einheitId zu übernehmen ist abgewiesen;
             - Bewerbungen anderer kommen immer aus dem gespeicherten Stand,
               die eigene aus der Übermittlung;
             - nicht mitgeschickte Ausschreibungen bleiben gespeichert. */
      case "ausschreibungen": {
        if (n !== undefined && !Array.isArray(n)) return nein("ausschreibungen: ungültige Form.");
        const altL = (Array.isArray(a) ? a : []).filter((x) => x && typeof x === "object");
        const altNachId = new Map(altL.filter((x) => kennungGueltig(x.id)).map((x) => [String(x.id), x]));
        const dienste = new Set((altM.dienstarten || []).filter(Boolean).map((d) => String(d.id)));
        const meineB = (x) => (Array.isArray(x && x.bewerbungen) ? x.bewerbungen : []).filter((b) => b && eigen(b.personId))
          .slice(0, 1).map((b) => bewerbungBereinigen(b, false));
        const bewerbungenZusammen = (vorher, x) => {
          const alt = Array.isArray(vorher.bewerbungen) ? vorher.bewerbungen : [];
          const istMeine = (b) => b && eigen(b.personId);
          const neu = Array.isArray(x.bewerbungen) ? x.bewerbungen : [];
          if (gleich(alt.filter(istMeine), neu.filter(istMeine))) return alt;     // eigene unverändert
          /* Nicht mehr offen oder vergangen: keine neue oder geänderte eigene Bewerbung, zurückziehen bleibt
             (wie bei Beschäftigten, ausschreibungenZusammen, W13-B). Still übergangen. */
          const vergangen = typeof vorher.datum === "string" && DATUM.test(vorher.datum) && vorher.datum < heute;
          if ((!ausschreibungOffen(vorher) || vergangen) && meineB(x).length) return alt;
          return [...alt.filter((b) => !istMeine(b)), ...meineB(x)];
        };
        const ersetzt = new Map();
        const neue = [];
        const gesehen = new Set();
        for (const x of (Array.isArray(n) ? n : []).filter((y) => y && typeof y === "object")) {
          if (!kennungGueltig(x.id)) return nein("ausschreibungen: Eintrag ohne Kennung.");
          const id = String(x.id);
          if (gesehen.has(id)) return nein("ausschreibungen: doppelte Kennung.");
          gesehen.add(id);
          const vorher = altNachId.get(id);
          if (!vorher) {
            if (!eigeneNutzbar) return nein("Ohne eigenen Bereich (oder im Pool) keine Ausschreibung.");
            if (typeof x.datum !== "string" || !TAG.test(x.datum) || !dienste.has(String(x.dienstId)))
              return nein("Eine Ausschreibung braucht Tag und bekannte Dienstart.");
            if ((x.status || "offen") !== "offen" || (Array.isArray(x.bewerbungen) && x.bewerbungen.length) || (x.vergebenAn ?? null) !== null)
              return nein("Eine neue Ausschreibung ist offen und hat noch keine Bewerbungen.");
            if (typeof x.hinweis === "string" && x.hinweis.length > TEXT_MAX) return nein("ausschreibungen: Hinweis zu lang.");
            neue.push({ id: x.id, datum: x.datum, dienstId: x.dienstId, einheitId: eigene,
              hinweis: typeof x.hinweis === "string" ? x.hinweis : "", status: "offen",
              erstellt: new Date().toISOString(), durch: meinName, bewerbungen: [], vergebenAn: null });
            continue;
          }
          if (gleich(vorher, x)) continue;
          const bewerbungen = bewerbungenZusammen(vorher, x);
          const kopfGleich = gleich(ohne(vorher, ["bewerbungen"]), ohne(x, ["bewerbungen"]));
          if (kopfGleich) { ersetzt.set(id, gleich(bewerbungen, vorher.bewerbungen || []) ? vorher : { ...vorher, bewerbungen }); continue; }
          if (!eigeneNutzbar || !ausschreibungDerEinheit(vorher, eigene))
            return nein("Diese Ausschreibung verantwortet eine andere Einheit oder die Planung.");
          /* Eigene Einheit: nur zurückziehen oder vergeben, aus „offen“. */
          const kopf = ["status", "vergebenAn", "vergebenZeit"];
          if (!gleich(ohne(vorher, ["bewerbungen", ...kopf]), ohne(x, ["bewerbungen", ...kopf])))
            return nein("An einer Ausschreibung ändern sich nur Status und Vergabe.");
          if (vorher.status !== "offen") return nein("Die Ausschreibung ist nicht mehr offen.");
          if (x.status === "zurueckgezogen") {
            ersetzt.set(id, { ...vorher, status: "zurueckgezogen", bewerbungen });
          } else if (x.status === "vergeben") {
            const an = x.vergebenAn;
            if (an === null || an === undefined || !personen.has(String(an)) || !(eigen(an) || imBereich(an, vorher.datum)))
              return nein(`${fremdText(an)} Die Vergabe ist Sache der Planung.`);
            ersetzt.set(id, { ...vorher, status: "vergeben", vergebenAn: an, vergebenZeit: jetztText(), bewerbungen });
          } else return nein("ausschreibungen: unbekannter Status.");
        }
        aus.ausschreibungen = [...neue, ...altL.map((x) => (kennungGueltig(x.id) && ersetzt.get(String(x.id))) || x)];
        break;
      }

      /* --- Bestätigungsprotokoll (WP-10 d.1): nur anhängen, nur für Personen
             des eigenen Bereichs am Tag; Wer und Zeit setzt der Server. --- */
      case "bestaetigungen": {
        const r = bestaetigungenZusammen(altM, n, sitzung, imBereich);
        if (r.grund) return { ...nein(r.grund), ...(r.code ? { code: r.code } : {}) };
        aus.bestaetigungen = r.liste;
        break;
      }

      /* --- Selbstservice: nur die eigenen Einträge, Fremdes aus dem Stand --- */
      case "wuensche":
      case "ansichten":
      case "urlaubsrunde":
      case "selbstplanung":
        Object.assign(aus, eigenesZusammen(altM, { [feld]: n }, ichId));
        break;

      /* --- Planfreigabe (RB-1): die Schichtverantwortung hat kein plan.publish, auch nicht als Funktion
         am Tag. Ausdrücklich abgewiesen, nicht erst über den Rückfall unten. --- */
      case "freigaben":
      case "planstaende":
        return nein(PLAN_FREIGEBEN_GRUND);

      default:
        return nein(`Änderungen an ${feld} sind der Leitung vorbehalten.`);
    }
  }
  return { ok: true, mandant: aus };
}

/** Klartext für die Absage — der Aufrufer soll wissen, woran es lag. */
export function absageText(rolle) {
  if (rolle === "subplaner")
    return "Über diesen Zugang lässt sich nur der eigene Bereich ändern.";
  if (rolle === "betriebsrat")
    return "Der Betriebsratszugang ist ein reiner Prüfzugang. Änderungen sind darüber nicht möglich.";
  if (rolle === "mitarbeiter")
    return "Über diesen Zugang lassen sich nur eigene Anträge und Zeiten ändern.";
  return "Für diese Änderung fehlt die Berechtigung.";
}
