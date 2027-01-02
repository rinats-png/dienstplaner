import { preisversionImMonat as vertragsPreisstand } from "../lib/preise.mjs";
import { pruefePersonalzuwachs } from "../lib/personal-kulanz.mjs";
import { exportantragStand, exportantragEinreichen } from "../lib/exportantrag.mjs";
import { preisAktiv } from "../lib/preiswiedervorlage.mjs";
import { arbeitszeitverteilungWertFehler, AZV_UNGUELTIG_CODE } from "../lib/arbeitszeitverteilung.mjs";
import { csvExportAuditPruefen } from "../lib/csv-export-audit.mjs";
import { FAHRZEIT_UNGUELTIG_CODE } from "../lib/fahrzeiten-wert.mjs";
import { vorgangAusKopf, istNachfolger, schreibvorgangMerken } from "../lib/put-vermerk.mjs";
import { urlaubsfelderWertFehler, URLAUB_UNGUELTIG_CODE } from "../lib/urlaubsanspruch.mjs";
import { urlaubskontoAktion, urlaubskontenAusGespeichert, URLAUBSKONTO_RUMPF } from "../lib/urlaubskonto.mjs";
import { isDeepStrictEqual } from "node:util";
import { getStore } from "../lib/ablage.mjs";
import { lesenBelegen, lesekosten, lesekostenAntwort, leichtBis, raumGroesse as raumGroesseAblage, LESEN_BELEGT } from "../lib/lesegrenze.mjs";
import { jugendfreizeitAn } from "../lib/jarbschg13.mjs";
import { qaModusAktiv, qaBetreiberRaum } from "../lib/qa-raum.mjs";
import { platzhalterZugang, platzhalterPersonen } from "../lib/zugangsinventur.mjs";
import { abschlussPersonFehlt, ABSCHLUSS_PERSON_FEHLT, ABSCHLUSS_PERSON_TEXT } from "../lib/platzhalter.mjs";
import { aktivePerson as aktivePersonF1 } from "../lib/personengueltig.mjs";
import { gemeinsameZugaenge, gebundeneKonten, imBetrieb } from "../lib/b3-assistent.mjs";
import { anderesLeitungszugangBleibt, anmeldungNachweisen, zugangssperreSchluessel } from "../lib/eigensperre.mjs";
import { brZugangsInventur, brEinheitWert, brZielFinden, brKontoEinheit, brEinheitSetzen, brVorbereitungSetzen, brKontenGebunden, BR_EINHEIT_UNGUELTIG } from "../lib/br-einheit.mjs";
import { vertretungInventur, brVorbereiteteEinheit } from "../lib/br-inventur.mjs";
import { aufgabenOhnePlatzhalter } from "../lib/plan-vorlaeufig.mjs";
/** Prüfmenge „jede Person“: findet heraus, ob eine Übermittlung überhaupt neue Bestätigungsaufgaben angelegt hat. */
const ALLE_AUFGABEN = { size: 1, has: () => true };
/** B-3 Nachtrag: Absage der Vier-Augen-Wege aus einer Platzhaltersitzung. */
const PLATZHALTER_CODE = "platzhalter-zugang";
/* W201 (P2-29 B): Absage der Schichtverantwortung außerhalb des Sichtfensters bei Planwirkung — neutral, ohne Bezug auf Person,
   Dienst oder Regel. */
const AUSSERHALB_SICHTFENSTER_TEXT = "Bei eingeschalteter Planwirkung ändert die Schichtverantwortung Einteilungen nur von 60 Tagen vor bis 90 Tagen nach heute. "
  + "Weiter entfernte Tage plant die Planung.";
const PLATZHALTER_TEXT = "Dieser Zugang ist ein gemeinsamer Code und nicht an eine Person gebunden. Entscheiden können nur "
  + "personengebundene Zugänge — bitte mit einem persönlichen Zugang anmelden (Einladung durch die Leitung).";
import { neueRaumKennung, expliziteKennungFehler, demoKennungFehler } from "../lib/raumkennung.mjs";
import { loeschbuchAn, raumFreigabe, bestandVorFreigabe, raumGesperrtAntwort, sitzungsRaumTor, LOESCHBUCH_ANKER, LOESCHBUCH_NACHTRAG, erfassungAn, loeschbuchGeprueft, loeschbuchLage, kennungen as lbKennungenS9 } from "../lib/loeschbuch.mjs";
import { angewandtSeit, leseFolgeVon } from "../lib/anwendungsfolge.mjs";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { bremse, lastbremse, entlasten, vermerkeZuruecknehmen, eigeneVermerkeZuruecknehmen, kennung, kennungPerson, kennungBetrieb, kennungRaum, kennungCode, stempelDeckel, herkunft, herkunftErlaubt, zuVielAntwort,
  protokoll, protokoll as protokollDirekt, notbremse, notentlasten, lesenGrenze, lesenAnteilGrenze, gueltigeDurchlassen, sperrversuchZaehlen,
  sperrAuswertungBeginnen, sperrAuswertungenAbwarten, betreiberStufe2Moeglich, betreiberStufe2Durchlassen, betreiberHerkunftMerken,
  betreiberAnker, leitungStufe2Moeglich, leitungStufe2Durchlassen, leitungHerkunftMerken, leitungHerkunftWiderrufen } from "../lib/schutz.mjs";
import { ereignis, anmeldeflutVermerken } from "../lib/gesund-zaehler.mjs";
import { groesseVermerken, bestandGroesseFuer, bestandGroesse, UEBER_GRENZE_TEXT } from "../lib/bestandgroesse.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { bestandFuerRolle, bestandFuerAntwort, zusammenfuehren, schreibumfang, absageText, rolleVergebbar, sitzungsRolleBekannt,
  wirksameRolle, SCHREIBEN_NEIN, SCHREIBEN_VOLL, eigenerMandant, darf, fachpruefungOffen, sammelAnzahlSetzen, einwilligungsAenderungen, freigabeRuecknahmen, abschlussRecht, freigabeBerechtigte,
  entwurfsmodellVerwerfen, darfPlanFreigeben, jugendschutzProtokollZeilen, jugendschutzVerwerfen, kontobeginnProtokollZeilen, uebertragProtokollZeilen, startsaldoProtokollZeilen, startsaldoEintragProtokollZeilen, kontobuchungProtokollZeilen, startsaldoWertFehler, STARTSALDO_UNGUELTIG_CODE, STARTSALDO_EINTRAG_UNGUELTIG_CODE, STARTSALDO_ABGEWIESEN_CODE, vertretungArtProtokollZeilen, vertretungArtVerwerfen, anonymWertFehler, ANONYM_UNGUELTIG_CODE, ORG_FELD_GESCHUETZT_CODE, eigeneEinheit, schichtBereich } from "../lib/rechte.mjs";
import { schutzKonfliktMitteilungen, schutzEntferntAnzahl } from "../lib/bestaetigungen.mjs";
import { fachpruefungUebermittlungAsync, sperreAntwort, strukturAenderung, strukturBremse, letzteLaufzeit,
  wiederherstellungsPruefung, wiederherstellungsBerichtZeile, WIEDERHERSTELLEN_GRENZEN } from "../lib/schutzdurchsetzung.mjs";
import { pruefeGestalt, schrumpfung, SICHERUNGSSCHWELLE, mandantenKennungenGeprueft, uebergabenAngleichen,
  personenAngleichen, personenFehler, dienstartenFehler, dienstartenAngleichen, kalendertagFehlerSchritte, erfassungPauseFehlerSchritte, erfassungZweiterAbschnittFehlerSchritte,
  pruefeGestaltSchritte } from "../lib/gestalt.mjs";
import { einheitenBedarfAngleichen, einheitenBedarfFehler } from "../lib/einheitsbedarf.mjs";
import { einsatzbereicheAngleichen } from "../lib/einsatzbereiche.mjs";
import { bestandZuordnungenBereinigen } from "../lib/einsatz-waisen.mjs";
import { ablageSchluessel, altHash, erstanmeldefrist, erstanmeldefristVersaeumt } from "../lib/codes.mjs";
import { betreiberZweifaktor, betreiberFaktorFrisch, betreiberFaktorKennung, rollenFaktorKennung, betreiberZweifaktorId, betreiberPflicht, rollenZweifaktor, zweifaktorRolle, merkenErlaubt,
  rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { ersteinrichtungOffen, ersteinrichtungsZugang } from "../lib/zugangscode-ersteinrichtung.mjs";
import { vertretungswegAn } from "../lib/kontowiederherstellung-zugang.mjs";
import { VERTRETUNG_ROLLE } from "../lib/kontowiederherstellung.mjs";
import { erstleitungsZugang, erstleitungOffen, erstleitungUngueltig, erstleitungEinloesen, erstleitungAusstellen,
  erstleitungVermerk, erstleitungEingerichtet, leitungscodeOhnePerson, OHNE_PERSON_ANTWORT, erstleitungAbgelaufen, erstleitungStreng,
  erstleitungRegimeVermerken, neueBetriebsKennungen } from "../lib/erstleitung.mjs";
import { raumLage, ersteinrichtungVermerken, neueZugaengeErlaubt, KUNDENRAUM_TEXT } from "../lib/kundenraumschutz.mjs";
import { herkunftsloseFeedsWiderrufen } from "../lib/feedwiderruf.mjs";
import { kontoLesen, kontoLesenStreng, kontoSchreiben, kontoAendern, alleKonten, kontoVereinzeln, raumUebersicht }
  from "../lib/konten.mjs";
import { demoAn, teilwegAn, teilputInkrementellAn, abschlussSegmentweiseAn, abschlussOhneSperreAn, stempelSegmentweiseAn, bestandStromAn, bestandFensterAn, schichtmodellPflegeAn, schichtmodellWirkungWirksam,
  lohnartenEditorAn, lohnSchalterFuer, mehrarbeitWahlAn, zuschlagsbasisAn, klaerungAn,
  zweiteFreigabeFuer, zweiteFreigabeBeiAbschluss, regelFuerBeginn, stornoFuer, folgemonateFuer, ausnahmeGesetzlichAn, lohnfreigabePersonAn,
  modulBerichtigungAn, tarifwechselAn, loeschwegKontrolliertAn, planNachtragAn, klaerungsfristAn, brGeltungServerAn, brZustaendigkeitVorbereitungAn, regelregisterSchreibenAn, klaerungsberichtAn, vertragsdatenAn, einladungStapelAn, zeitmodellZwei, zeitPlausibilitaetAn, einsatzAuswertungAn, vorgabenProbelaufAn, leitstandHinweiseAn, altplanVorschauAn, kiNotschalterGreift, importAn, planmusterAn, mitbestimmungWorkflowSchalterAn } from "../lib/schalter.mjs";
import { importRolleErlaubt } from "../lib/import-recht.mjs";
import {
  antragPruefen,
  auswirkungsvorschau,
  aenderungAnwenden,
  registerAnsicht,
  registerAnkerLesen,
  wirksameRegeln,
  RegelregisterAnkerFehler,
  KARENZ_TAGE,
  loeschwirkungFreigegeben,
  regelregisterWirksam,
} from "../lib/regelregister.mjs";
import { registerLesen, registerSchreiben } from "../lib/regelregister-ablage.mjs";
import { vertragAnlegen, statusWechseln, kennungenAktualisieren, gruendungSetzen, pilotRichtlinieSetzen, exportVerlaengerungSetzen, genehmigteExportVerlaengerungTage, kuendigungsVorgangId, exportVerlaengerungZugriff, abrechnungPruefen, folge as vertragFolge } from "../lib/vertragsstatus.mjs";
import { exportUebergabePruefen, loeschfreigabePruefen } from "../lib/betriebs-richtlinien.mjs";
import { pilotRichtlinieLesen } from "../lib/pilot-richtlinie-ablage.mjs";
import { vollausgabeFreigabeLesen, vollausgabeFreigabeSchreiben, vollausgabeFreigabeValidieren, vollausgabeFreigabeAbgleichen, VOLLAUSGABE_FREIGABE_STANDARD_MS } from "../lib/vollausgabe-freigabe.mjs";
import { sicherungsplanAusUmgebung } from "../lib/datenschutzlauf.mjs";
import { vertragSchluessel, vertragLesen, vertragSchreiben, vertraegeAuflisten, vertragsKennungenPruefen, vertragszugriffLaden } from "../lib/vertragsstatus-ablage.mjs";
import { slaLesen, kontaktPaar } from "../lib/sla-ablage.mjs";
import { s9AnkerPfad, s9GenehmigungSpeichern, s9SperreSetzen, s9NachweisAusLoeschbuchErfassen, s9LesenVerankert } from "../lib/s9-ablage.mjs";
import { laufzeitAm, kuendigungZum, monatsendeVereinbart, LAUFZEIT_HINWEIS } from "../lib/vertragslaufzeit.mjs";
import { vertragsendeFristen, mitnahmeTermine } from "../lib/vertragsfristen.mjs";
import { preisankuendigungVorschau, unterauftragAnkuendigungen, UNTERAUFTRAG_ANKUENDIGUNGEN, UNTERAUFTRAG_HINWEIS } from "../lib/vertragsankuendigung.mjs";
import { zahlungsTermine } from "../lib/zahlungsverzug.mjs";
import { mandateBeiVertragsendeSperren } from "../lib/sepa-mandat-ablage.mjs";
import { mandantVerzugLesen } from "./zahlungsstatus.mjs";
import { tarifwechselBuchhaltungMetadatenSpeichern } from "./tarifwechsel.mjs";
import { ANNAHME_HINWEIS, freigegebeneUnterlagen, annehmen, kuendigen, kuendigungZuruecknehmen, offeneKuendigung, vertragsstatusFuerErklaerung } from "../lib/vertragsannahme.mjs";
import { annahmeLesenVerankert, annahmeSchreibenVerankert, annahmeAnkerPfad } from "../lib/vertragsannahme-anker.mjs";
import { vertragsannahmeAnkerWaechter } from "../lib/vertragsannahme-anker-pruef.mjs";
import { selbstbuchungFreigegeben, buchungRechnen, buchungsAngebot, monatsRechnung, normalisiereKiDatenschutzZustimmung, historieAnhaengen, historieLesen, historieSchreiben } from "../lib/selbstbuchung.mjs";
import { kundenOverrideLesen, preisCacheAusStoreLaden } from "../lib/preisverwaltung.mjs";
import { tarifDurchsetzungModus } from "../lib/tarifzugriff.mjs";
import {
  mitTarifHinweis,
  tarifAntwortAus,
  tarifZugriffListePruefen as tarifZugriffListePruefenBasis,
} from "../lib/tarif-weg.mjs";
import { LOESCHREGELN, gesperrteArten } from "../lib/loeschregeln.mjs";
import { planNachtragPruefen, nachtragFormFehler, nachtragsfeldSetzen, NACHTRAG_FELD } from "../lib/plan-nachtrag.mjs";
import { nachtraegeKuerzen, anonymeKennungen } from "../lib/plan-nachtrag-daten.mjs";
import { archivGeaendert, archivAngleichen, archivFehler, DIENSTART_ARCHIV_RECHT } from "../lib/dienstart-archiv.mjs";
/* W81 F9: Berichtigung nach Art. 16 DSGVO als Nachtrag (dunkel hinter CENTRIC_BERICHTIGUNG_NACHTRAG). */
import { berichtigungAnwenden, berichtigungenWirken, berichtigungenZurPerson, berichtigungFormFehler, BERICHTIGUNG_ANGABEN }
  from "../lib/modul-berichtigung.mjs";
import { berichtigungFaktorFrisch } from "../lib/modul-berichtigung-faktor.mjs";
import { dienstAm as dienstAmFach } from "../lib/fachpruefung.mjs";
import { lohnartenSetzen, mehrarbeitFormDunkel, lohnartenEinlass, MEHRARBEIT_ANNAHMEN_HINWEIS } from "../lib/lohnarten.mjs";
import { zuschlagsbasisSetzen, zuschlagsbasisDunkel } from "../lib/zuschlagsbasis.mjs";
import { zuschlagsregelnSetzen, ohneZuschlagsverlauf } from "../lib/zuschlagsregeln.mjs";
import { wirkungsbeginnServer, wirkungsRaumMerken } from "../lib/schichtmodell-sperre.mjs";
/* IMP-6 Planwirkung: Quelle der Planrechnung = CENTRIC_SCHICHTMODELL_WIRKUNG (Vorgabe aus; auch ohne server.mjs). */
import "../lib/schichtmodell-wirkung.mjs";
import { vollsichtSchichtmodelle, schichtfolgeFuerSicht, sollFuerEigenePerson, abweichungenTeilrollen, aenderungAusserhalbFenster } from "../lib/schichtfolge-teilrollen.mjs";
import { brGeltungTagFuer, brGeltung, BR_BETRIEBSWEIT } from "../lib/sicht.mjs";
import { ABSCHLUSS_SEGMENT_AKTIONEN, ABSCHLUSS_VERSUCHE, abschlussAuswahl, abschlussTeile } from "../lib/abschluss-segmentweise.mjs";
import { stempelMonate, stempelAuswahl, stempelTeile, stempelBetrieb } from "../lib/stempel-segmentweise.mjs";
import { stempelBuendeln, mitStempelEintraegenSchritte, EINZELN } from "../lib/stempel-buendel.mjs";
import { gemeinsamLesen } from "../lib/gemeinsam-lesen.mjs";
import { kernSchluessel } from "../lib/scherben.mjs";
import { wiedereintrittFehler, wiedereintrittPerson } from "../lib/beschaeftigung.mjs";
import { zugaengeDerPersonZurueckziehen } from "../lib/wiedereintritt-zugaenge.mjs";
import { ZUGANG_NICHT_BEENDET } from "../lib/rueckkehr.mjs";
import { monateMitAbschlussGeschichte } from "../lib/stundenkonto-beginn.mjs";
import { austrittFehler, letzteLeitungFehler, austrittProtokollZeilen } from "../lib/austritt.mjs";
import { loeschlaufRecht, loeschlaufFormFehler, loeschlaufVorbereiten, loeschlaufTeilplan, ohneWirkung, speicherwegAnonym } from "../lib/loeschlauf.mjs";
import { stichtage, aufbewahrungFehler, SPERR_CODES, datenschutzModus } from "../lib/aufbewahrung.mjs";
import {
  bestandRechnungenInTrackBSynchronisieren,
  kanonischenAbrechnungZustandLaden,
} from "../lib/abrechnung/rechnungen-bruecke.mjs";
import { kanonischerRechnungsausgangZusammenfuehren } from "../lib/abrechnung/rechnungen-kanonisch.mjs";

const VOLLAUSGABE_GEHEIM_PARAM = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);

async function aktiveLoeschregeln(store, heute) {
  if (regelregisterWirksam() !== true) return wirksameRegeln(LOESCHREGELN, null, heute);
  const reg = await registerLesen(store, { mitAnker: true });
  if (!reg.ok) throw new RegelregisterAnkerFehler(`Regelregister nicht lesbar (${reg.grund}).`);
  const anker = await registerAnkerLesen();
  return wirksameRegeln(LOESCHREGELN, reg.register, heute, { wirksam: true, anker });
}

function sperrenFuerVorschau(raeume, tag) {
  /** @type {Set<string>[]} */
  const betriebsMengen = [];
  for (const r of Array.isArray(raeume) ? raeume : []) {
    for (const m of r && Array.isArray(r.mandanten) ? r.mandanten : []) {
      if (!m || typeof m !== "object" || !Array.isArray(m.personen) || aufbewahrungFehler(m.aufbewahrung)) continue;
      /** @type {Set<string>} */
      const lokal = new Set();
      const gemerkt = m.aufbewahrung && Array.isArray(m.aufbewahrung.zuletztGesperrt) ? m.aufbewahrung.zuletztGesperrt : [];
      for (const c of gemerkt) if (SPERR_CODES.includes(c)) lokal.add(c);
      try {
        const tp = loeschlaufTeilplan(m, tag, { roh: m });
        if (tp && !("nichtZuordenbar" in tp) && tp.gesperrt instanceof Set) {
          for (const c of tp.gesperrt) if (SPERR_CODES.includes(c)) lokal.add(c);
        }
      } catch { /* einzelner Sonderfall blockiert die Sperrenerhebung nicht */ }
      betriebsMengen.push(lokal);
    }
  }
  if (betriebsMengen.length === 0) return new Set();
  if (betriebsMengen.length === 1) return betriebsMengen[0];
  const erst = betriebsMengen[0];
  const alleGleich = betriebsMengen.every((s) => s.size === erst.size && [...s].every((c) => erst.has(c)));
  return alleGleich ? new Set(erst) : undefined;
}

function vollausgabeAntragAusAnfrage(req, profil = null) {
  const sp = new URL(req.url).searchParams;
  /** @type {Record<string, any>} */
  const antrag = {};
  let hatGeheimParam = false;
  for (const [k] of sp.entries()) {
    if (VOLLAUSGABE_GEHEIM_PARAM.has(k.toLowerCase())) {
      hatGeheimParam = true;
      antrag[k] = true;
    }
  }
  const boolParam = (name) => sp.get(name) === "true";
  if (sp.has("betreiberAbwicklung")) antrag.betreiberAbwicklung = boolParam("betreiberAbwicklung");
  if (sp.has("betreiberRef")) antrag.betreiberRef = sp.get("betreiberRef");
  if (sp.has("berechtigtePersonId")) antrag.berechtigtePersonId = sp.get("berechtigtePersonId");
  if (sp.has("primaerKanal")) antrag.primaerKanal = sp.get("primaerKanal");
  if (sp.has("bestaetigungsKanal")) antrag.bestaetigungsKanal = sp.get("bestaetigungsKanal");
  if (sp.has("zweiterKontaktwegBestaetigt")) antrag.zweiterKontaktwegBestaetigt = boolParam("zweiterKontaktwegBestaetigt");
  if (sp.has("bestaetigtAm")) antrag.bestaetigtAm = sp.get("bestaetigtAm");
  if (sp.has("bestaetigungsRef")) antrag.bestaetigungsRef = sp.get("bestaetigungsRef");
  const hatUebergabeParam = sp.has("uebergabeModus") || sp.has("verschluesselung")
    || sp.has("archivUebermittlungsKanal") || sp.has("passwortUebermittlungsKanal")
    || sp.has("passwortGetrennterWeg");
  if (hatUebergabeParam) {
    /** @type {Record<string, any>} */
    const u = { modus: sp.get("uebergabeModus") || "" };
    if (sp.has("verschluesselung")) u.verschluesselung = sp.get("verschluesselung");
    if (sp.has("archivUebermittlungsKanal")) u.archivUebermittlungsKanal = sp.get("archivUebermittlungsKanal");
    if (sp.has("passwortUebermittlungsKanal")) u.passwortUebermittlungsKanal = sp.get("passwortUebermittlungsKanal");
    if (sp.has("passwortGetrennterWeg")) u.passwortGetrennterWeg = boolParam("passwortGetrennterWeg");
    for (const [k] of sp.entries()) {
      if (VOLLAUSGABE_GEHEIM_PARAM.has(k.toLowerCase())) u[k] = true;
    }
    antrag.uebergabe = u;
  } else if (profil && profil.exportUebergabe) {
    antrag.uebergabe = profil.exportUebergabe;
  }
  return { antrag, hatUebergabeParam, hatGeheimParam };
}
import { standortLoeschen } from "../lib/standortloeschung.mjs";
import { nachgeben, inHaeppchen, jsonStrom } from "../lib/nachgeben.mjs";
import { ANTWORTPUFFER, antwortPlatzPruefen, jsonGepuffert } from "../lib/antwortpuffer.mjs";
import { fensterAusAnfrage, sichtImFenster, monatAusSicht, monateDerSicht, FENSTER_ETAG_ENDUNG } from "../lib/lesefenster.mjs";
import { TEILWEG_FORMAT, erlaubteEintragFelder, ANHANG_FELDER, ANHANG_ROLLEN, teileFormFehler, teileAnwenden, teileVersionenSchritte, sichtBetrieb, beruehrteVersionenSchritte, rumpfAbdruck, anfragePruefen, anfrageMerken, anfragenAufraeumen, version as teilVersion } from "../lib/teilweg.mjs";
import { bestandLesen, bestandLesenStreng, bestandLesenGeteilt, jsonBytes, jsonBytesFestSchritte, bestandKernLesenStreng, bestandLesenAuswahlStreng, bestandSchreiben, teileSchreiben, raumBelegt, unterRaumsperre, unveraenderteScherben, journalSchluessel,
  bestandSchnappschussAuswahl, standUnveraendert, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT, BESTAND_UNLESBAR, wirkungsbeginnBeobachten, KORREKTUR_SPEICHER, platzFuerGanzenStand, bestandGrossFuerZweimal, schreibKontext, schreiberBetrieb } from "../lib/bestand.mjs";
import { geoUrteil, bestandStandorteFehler, bestandDienstartOrtFehler, bestandEinsatzortAmFehler, einsatzortAmAngleichen } from "../lib/geo.mjs";
import { bestandFachkraftquoteFehler } from "../lib/fachkraftquote.mjs";
import { teilwegAuswahl, c2Rueckfall, teilwegTeile, rueckfallZaehlen } from "../lib/teilweg-auswahl.mjs";
import { personalnummerKonflikt, personalnummerText, personalnummerFristNeu, personalnummerVerlaufVoll, VERLAUF_VOLL_CODE } from "../lib/personalnummer.mjs";
import { bestandRuhezeitFehler, RUHEZEIT_UNGUELTIG_CODE, bestandRufmerkerFehler, RUFMERKER_UNGUELTIG_CODE, REGEL_SPERRE_CODE, REGEL_SPERRE_FEHLER, eintragFestFehler, MODUL_WIRKT_NICHT_CODE, MODUL_WIRKT_NICHT_FEHLER } from "../lib/regelwerk.mjs";
import { raumLoeschen } from "../lib/raumloeschung.mjs";
import { kiRaumBereinigen, kiLoeschungNachholen, kiDatenschutzlauf, kiFristenAufraeumen } from "../lib/intelligence/gateway/loeschlauf.mjs";
import { loeschVorschau } from "../lib/loeschvorschau.mjs";
import { stempelZiel, geplanterDienst, heuteBerlin, uhrzeitBerlin, startZuordenbar, tagePlus,
  offenSeitMinuten, offenerBeginn, langerDienstGrenze, stempelEreignis, ereignisFinden, OFFLINE_PRUEF_MARKIERUNGEN,
  offlineVerspaetet, offlineVertrauen, UHR_TOLERANZ_MS, pauseAngabe }
  from "../lib/zeiterfassung.mjs";
import { arbeitssitzungLesen, sicherungsschluesselErsteller, sicherungsschluesselPruefen } from "../lib/arbeitssitzung.mjs";
import { schluesselEpoche } from "../lib/schluesselepoche.mjs";
import { istWiderrufen, widerrufen as widerrufbuchEintragen, gesperrtesKonto, kettenHuelle } from "../lib/widerrufbuch.mjs";
import { SK_HOECHST_TAGE, SK_HOECHSTZAHL, SK_STANDARD_TAGE, SK_WARNUNG_PASSWORT, grundAusPruefung, raumIndex,
  schluesselDerZugaenge, schluesselWiderrufen, schluesselWiderrufenWenn, widerrufText,
  SK_ZWECKE, SK_FAKTOR_WIEDER_MS, skAnlageLesen, skUmfangAnzeige, skIstTechnischeSicherung } from "../lib/sicherungsschluessel.mjs";
import { pexportMeldet, pexportMitteilungen } from "../lib/sk-exportmeldung.mjs";
import { paketfelderGeprueft } from "../lib/paketstand.mjs";
import { pilotAktiv } from "../lib/paketstand.mjs";
import { paketTag, pilotImZeitraum } from "../lib/paketstand.mjs";
import { PREISGESTALTUNG_UNGUELTIG_CODE, pilotNummernDoppeltGlobal, preisgestaltungVertragFehler } from "../lib/intelligence-buchung.mjs";
import { preisfelderNeu, versionWechseln, buchungPreisversionPruefen, PREISVERSION_CODE, tarifWechseln, tarifwechselAngabenFehler,
  TARIFWECHSEL_CODE, datumGueltig, jahresUpgradeDifferenzTaggenau, preisversion, preisversionImMonat } from "../lib/preise.mjs";
import { rechnungenPruefen, rechnungAltform, altformFehler } from "../lib/rechnungsausgang.mjs";
import { vertragsstandVon, paketAenderungen, paketKuendigungenFehler, pilotModusFehler } from "../lib/paketstand.mjs";
import { auswertungHolen } from "../lib/br-auswertung.mjs";
import { bestandKleingruppeFehler, KLEINGRUPPE_UNGUELTIG_CODE } from "../lib/kleingruppe.mjs";
import { korrekturAnhaengen, SELBSTKORREKTUR,
  stempelWiderspruchSchritte, antragTagFehltSchritte, stempelSichernSchritte, selbstErfassungWiderspruchSchritte } from "../lib/stempelintegritaet.mjs";
import { antragStellen, antragEntscheiden, KORREKTUR_BETREIBER_GRUND } from "../lib/korrekturworkflow.mjs";
import { klaerungsbericht } from "../lib/klaerungsbericht.mjs";
import { demoKrankmeldungAngleichen, DEMO_34A_TESTFALL_PRAEFIX } from "../lib/klaerung.mjs";
import { klaerungsfristStand, klaerungFristMonat, klaerungenImMonat, KLAERUNGSFRIST_ABGELAUFEN, BETREIBERWEG_GESPERRT, NOTWEG_DATENRETTUNG, NOTWEG_GRUND,
  NACHKLAERUNG_GRUND, KLAERUNGSFRIST_HINWEIS_ANTRAG, KLAERUNGSFRIST_HINWEIS_ABSCHLUSS, KLAERUNGSFRIST_HINWEIS_LOHN,
  datenrettungVermerken, datenrettungAuftragSetzen } from "../lib/korrektur-klaerungsfrist.mjs";
import { KRANK_SCHRITTE, krankSchrittErlaubt, krankmeldungMelden, krankmeldungSchritt, krankProtokollZeilen,
  krankmeldungMitteilungen, krankBenachrichtigungZeilen, fallOffen } from "../lib/krankmeldung.mjs";
import { selbstauskunftStellen, selbstauskunftEntscheiden, zweiterAbschnittNachzuholen } from "../lib/selbstauskunft.mjs";
import { abschlussSperre, abschlussWiderspruch, abschliessenSchritte, wiederoeffnen, lohnexportBestaetigen, lohnexportFreigeben, korrekturBeginnen, korrekturFreigeben, korrekturVerwerfen, abgewiesenVermerken, letzteWiederoeffnung,
  monatAbgeschlossen, MONAT_ABGESCHLOSSEN, korrekturOffen, hatOffeneKorrektur, hatLaufendeKorrektur, laufendeKorrekturMonate, korrekturMitwirkendeEintragen,
  LOHNEXPORT_AN, LOHNEXPORT_AKTIONEN, LOHNEXPORT_NICHT_FREIGEGEBEN, KLAERUNG_AKTIONEN, klaerung, SELBSTKLAERUNG_HINWEIS } from "../lib/monatsabschluss.mjs";
import { regelHinweise, uhrDauerAbweichend, spurGrund, spurHinweise, pauseZuLang } from "../lib/zeitregeln.mjs";
import { schreibwegPruefen, zeitmodellFelder, beginnModellZwei } from "../lib/zeitmodell.mjs";
import { plausibilitaetFuerStempel, geraeteZeiten, vorherigerStempelAm, brauchtMarke, PLAUS_MARKE } from "../lib/zeitplausibilitaet.mjs";
import { neueServermitteilungen } from "../lib/mitteilungen.mjs";
import { bestaetigtAm } from "../lib/mailbestaetigung.mjs";
import { standEntfernen } from "../lib/aenderungsstand.mjs";
import { zustellen, pushSchluessel, pushDerGesperrtenEntfernen, geraetAbmelden, geraetAusRumpf, personBereinigen, personAnonymisiertBereinigen, zustellStatusEigene, offeneFallZustellungenBeenden, zustellpruefungImStoreBelegt } from "../lib/versand.mjs";
import { standFuerAuskunft } from "../lib/aenderungsstand.mjs";
import { planhistorieLesen, planhistorieSicht, planhistorieNachfuehren, PLANHISTORIE_FREIGEGEBEN } from "../lib/planhistorie.mjs";
import { rueckmeldungenLesen, rueckmeldungenFuerPerson, rueckmeldungenNachfuehren } from "../lib/rueckmeldung.mjs";
import { nachweiseLesenStreng, nachweiseNachfuehren, nachweiseWiederherstellen, nachweiseFaellig } from "../lib/einsatz-nachweis-ablage.mjs";
import { auskunftBauen, auskunftQuelleLeitung, protokollZurPerson, kontoFuerAuskunft, AUSKUNFT_FUER_ANDERE } from "../lib/auskunft.mjs";
import { modulProtokollZeilen, bestandOhneModuleinstellungen, BRANCHENMODULE, bestandGrenzenFehler, GRENZE_UNGUELTIG_CODE } from "../lib/branchenmodule.mjs";
import { bestandTarifbindungFehler, tarifbindungGeaendert, tarifbindungDarfAendern,
  TARIFBINDUNG_UNGUELTIG_CODE, TARIFBINDUNG_VERBOTEN_CODE } from "../lib/tarifbindung.mjs";
import { bestandKontoregelnFehler, kontoGrenzeHartFehler, KONTOGRENZE_HART_FELD, KONTOGRENZE_UNGUELTIG_CODE } from "../lib/kontogrenzen.mjs";
import { feiertagsregelFehler, FEIERTAGSREGEL_FELD } from "../lib/monatssoll.mjs";
import { wachbuchAnhaengen, wachbuchEintragRolle, WACHBUCH_RUMPF_MAX, WB } from "../lib/modul-wachbuchweg.mjs";
import { objektberichtAbfrage, objektberichtErzeugen, objektberichtRolle, OB } from "../lib/modul-objektberichtweg.mjs";
import { zweitesPaar, zweitesPaarFehltPruefer, zweitesPaarGrenze, erfassungZweiterAbschnitt, paarUeberLuecke, geteilterPlanDienst, GETEILT_PRUEFEN, IST_VORHANDEN } from "../lib/modul-stempelabschnitt.mjs";
import { vomStempel } from "../lib/pruefstand.mjs";
import { bereichsprotokollArchivieren, bereichsprotokollArchivierbar, ARCHIV_ENTFERNEN_FREIGEGEBEN, ARCHIV_ENTFERNEN_GESPERRT,
  bereichsArchivBeantragen, bereichsArchivBestaetigen, bereichsArchivZurueckziehen, ARCHIV_VIER_AUGEN_PFLICHT } from "../lib/modul-bereichsplan.mjs";
import { planerAktion, planerAktionErlaubt, rueckgaengigListeAusgeben } from "../lib/planer-aktion.mjs";
import { planerAutoStatusAbrufen, planerAutoAusloesen, planerAutoUebernehmen, planerAutoNachSpeichern } from "../lib/planer-auto.mjs";
import { probelaufAusgeben, hinweiseAusgeben } from "../lib/auswertung-aktion.mjs";
import { nachtlaufErgebnisAusgeben } from "../lib/intelligence/funktionen/nachtlauf-ausgeben.mjs";
import { ENTWURFSMODELL_AN } from "../lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion } from "../lib/plan-veroeffentlichen.mjs";
import { entwurfSchreibenAktion, direkteAenderungGesperrt, nachtragVermerken } from "../lib/plan-entwurf.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { serverfelderBeiAnlage } from "../lib/anlage-felder.mjs";
import { istAnlage } from "../lib/modul-anlagen.mjs";
import { sofortAktion } from "../lib/plan-sofort.mjs";
import { aufgabeEntscheidenAktion } from "../lib/plan-vorlaeufig-aktion.mjs";
import { zusagenAktion, absagenAktion, sitzungKannZusagen } from "../lib/einsatz-zusagen.mjs";
import { AUSFALLKETTE_AN, MAX_KETTEN_PRO_SPEICHERN, erkenneUnterbesetzungen, ausfallketteAusloeserAusSpeichern, istAusfallketteAktiv, sichtbareKetteFuerApi } from "../lib/ausfallkette.mjs";
import { ladeBetriebsketten, ketteSteuernAktion, ketteStartenOderAktualisieren, angebotZusagenInKette, ausfallStatusPlanungBenachrichtigen } from "../lib/ausfallkette-takt.mjs";
import { istSystemAngebot } from "../lib/einsatzangebot.mjs";
import { nachweisAktion, aktivierungAktion, einsatzAuswertungAktivierungAktion, einsatzAuswertungFreigegeben } from "../lib/entwurfsmodell-aktivierung.mjs";
import { migrationAktion, migrationRueckwegAktion } from "../lib/entwurfsmodell-migration.mjs";
import { verbessernAktion, VERBESSERN_WEGE } from "../lib/planer-verbessern-aktion.mjs";
import { auftragAbrufen, auftragAbbrechen } from "../lib/planer-auftrag.mjs";
import { schichtzuordnungProtokollZeilen, modellKuerzungFehlerBestand, wiederherstellungZuordnungen, wiederherstellungGeschuetztBehalten,
  wiederherstellungBetriebsfolge, modelleMitDienstartBetrieb }
  from "../lib/schichtzuordnung.mjs";
import { kiSteuerungProtokollZeilen, kiSteuerungVerwerfen, betriebsratKontenZeilen, kiBrPauseAktiv, kiBetriebsEntscheidung } from "../lib/ki-steuerung.mjs";
import { kontobeginnVerwerfen } from "../lib/stundenkonto-beginn.mjs";
import { VORLAGEN, vorlageBestand, demoGestaltPruefen, demoOhneVertrag, codeBindung, betriebFuerNeuenCode,
  betriebslisteAendernPruefen } from "../lib/erstbefuellung.mjs";
import { datenrettungGueltig, datenrettungVerbrauchen, datenrettungZuruecklegen, betriebAusSicherung } from "../lib/sicherungen.mjs";
import { SICHERUNG_ROLLEN, WIEDERHERSTELLEN_ROLLEN, MARKE, sicherungAnlegen, eigenerBetrieb,
  betriebsSicherung, auszuduennen, listenEintrag, betriebWiederherstellen,
  vollausgabeBetrieb, VORLAUF_DURCH } from "../lib/sicherungen.mjs";
import { vorgangBelegen } from "../lib/betreiber-vorgang.mjs";
/* Sitzungen liegen in lib/sitzungen.mjs — dieselbe Logik wie vorher hier,
   nur an einer Stelle: Künftig legen auch Einladung und Passwort-Reset
   Sitzungen an, und eine zweite Kopie wäre der Anfang von zwei Wahrheiten. */
import { sitzungsSpeicher as sitzungen,
  sitzungAnlegen, sitzungBeenden, sitzungenBeendenWenn, merkmalAus, dauerFuer }
  from "../lib/sitzungen.mjs";
import { vierAugenAendern, vierAugenAnsicht, personName, standardWiederherstellen, quittungAusstellen, quittungMonat } from "../lib/lohn-standard.mjs";
import { selbeIdentitaet, gleicheIdentitaet, eigenIdentitaeten, einzelrechtAendern, betreiberFreigabeEntscheiden, betreiberFreigabeRumpf, KENNUNG_FORM } from "../lib/lohnfreigabe-vergabe.mjs";
import { klaerungenDesBetriebs, klaerungBestaetigen, klaerungZuruecknehmen, betreiberKuerzel, NACHWEIS_ARTEN,
  trennungBestaetigen, trennungZuruecknehmen } from "../lib/identitaetsklaerung.mjs";
import { hatSteuerzeichen } from "../lib/adressen.mjs";
import { PILOT_FREITAGE } from "../lib/testbetrieb.mjs";
import { pilotStartVerknuepfen } from "../lib/pilot-start.mjs";
import { pilotBudgetEinmaligInitialisieren } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import {
  FALL_PRAEFIX as DUBLETTEN_FALL_PRAEFIX,
  faelleAuflisten,
  fallLesen,
  fallIdGueltig,
  fallEntscheidungSpeichern,
} from "../lib/dublettenpruefung.mjs";
import { verknuepfteImBetrieb } from "../lib/personenverknuepfung.mjs";
import { klaerraumPruefen, klaerListe, klaerBetriebOeffnen } from "../lib/klaerraeume.mjs";
import { eigenkontakte, EIGENKONTAKT_MELDUNG } from "../lib/lohnfreigabe-eigenkontakt.mjs";
import { einzelrechtGueltig, einzelrechtStand, einzelrechtVergabeMs, personAngelegtMs, EINZELRECHT_ROLLEN,
  MINDESTALTER_TAGE, WARTEN_TAGE, lohnfreigabeVerwerfen, lohnfreigabeAusGespeichert, widerrufPruefwert, personAktiv } from "../lib/lohnfreigabe-person.mjs";
import { zugangVon, zugangKennung, zugangPruefen, zugangAltGenug, personHatAltenZugang, personHatZugang, widerrufbuchLaden, widerrufEintragen,
  rechtMeldungen, buchStand } from "../lib/lohnfreigabe-zugang.mjs";

/* ==========================================================================
   DATENSPEICHER

   Der Betrieb liegt als Kern plus Monatsscherben (siehe lib/bestand.mjs).
   Für die Oberfläche ändert sich dadurch nichts — sie bekommt und schickt
   weiterhin einen vollständigen Bestand.

   Konfliktschutz je Monat statt auf das Ganze: Zwei Planer, die an
   verschiedenen Monaten arbeiten, stören einander nicht mehr. Vorher verlor
   einer von beiden seine Arbeit, obwohl sie sich nie in die Quere kamen —
   bei einer Anwendung, deren Kern die gemeinsame Monatsplanung ist, traf
   das den Normalfall statt der Ausnahme.
   ========================================================================== */

const laden = () => getStore({ name: "centric", consistency: "strong" });

const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
/* Nr. 46: Bestandene Bestätigungen mit dem zweiten Faktor für Schlüssel mit Personaldaten, je Sitzung und Zweck, höchstens
   SK_FAKTOR_WIEDER_MS lang (Prozessspeicher; der Server läuft als ein Prozess). */
const skFaktorBestaetigt = new Map();
const SK_FAKTOR_MAX = 5000;
const skFaktorFrischGemerkt = (schl, jetzt = Date.now()) => {
  for (const [k, t] of skFaktorBestaetigt) if (jetzt - t >= SK_FAKTOR_WIEDER_MS) skFaktorBestaetigt.delete(k);
  return skFaktorBestaetigt.has(schl);
};
const skFaktorMerken = (schl, jetzt = Date.now()) => {
  skFaktorBestaetigt.delete(schl);
  if (skFaktorBestaetigt.size >= SK_FAKTOR_MAX) {
    for (const [k, t] of skFaktorBestaetigt) if (jetzt - t >= SK_FAKTOR_WIEDER_MS) skFaktorBestaetigt.delete(k);
    while (skFaktorBestaetigt.size >= SK_FAKTOR_MAX) skFaktorBestaetigt.delete(skFaktorBestaetigt.keys().next().value);
  }
  skFaktorBestaetigt.set(schl, jetzt);
};
const jsonKopf = (kopf) => ({ "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store", "x-content-type-options": "nosniff", ...kopf });
const antwort = (daten, status = 200, kopf = {}) =>
  new Response(JSON.stringify(daten), { status, headers: jsonKopf(kopf) });
function kanonischSchluessel(x, gesehen = new Set()) {
  if (x === null) return "N";
  const t = typeof x;
  if (t === "string") return `S${JSON.stringify(x)}`;
  if (t === "boolean") return x ? "B1" : "B0";
  if (t === "undefined") return "U";
  if (t === "number") {
    if (Number.isNaN(x)) return "DNaN";
    if (Object.is(x, -0)) return "D-0";
    return `D${x}`;
  }
  if (t !== "object") return null;
  if (gesehen.has(x)) return null;
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return null;
  gesehen.add(x);
  let out;
  if (Array.isArray(x)) {
    const teile = new Array(x.length);
    for (let i = 0; i < x.length; i++) {
      if (!(i in x)) { teile[i] = "H"; continue; }
      const k = kanonischSchluessel(x[i], gesehen);
      if (k === null) { gesehen.delete(x); return null; }
      teile[i] = k;
    }
    out = `A[${teile.join(",")}]`;
  } else {
    const ks = Object.keys(x).sort();
    const teile = new Array(ks.length);
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i];
      const v = kanonischSchluessel(x[k], gesehen);
      if (v === null) { gesehen.delete(x); return null; }
      teile[i] = `${JSON.stringify(k)}:${v}`;
    }
    out = `O{${teile.join(",")}}`;
  }
  gesehen.delete(x);
  return out;
}
function listeNurEntfernt(altListe, neuListe) {
  if (neuListe === undefined || neuListe === null) return true;
  const alt = Array.isArray(altListe) ? altListe : null;
  const neu = Array.isArray(neuListe) ? neuListe : null;
  if (!neu) return false;
  if (neu.length === 0) return true;
  if (!alt || neu.length >= alt.length) return false;
  const genutzt = new Set();
  if (alt.length * neu.length <= 64) {
    return neu.every((eintrag) => {
      const idx = alt.findIndex((a, i) => !genutzt.has(i) && isDeepStrictEqual(a, eintrag));
      if (idx < 0) return false;
      genutzt.add(idx);
      return true;
    });
  }
  const eimer = new Map();
  let alleKanonisch = true;
  for (let i = 0; i < alt.length; i++) {
    const k = kanonischSchluessel(alt[i]);
    if (k === null) { alleKanonisch = false; continue; }
    let l = eimer.get(k);
    if (!l) { l = []; eimer.set(k, l); }
    l.push(i);
  }
  const eimerStart = alleKanonisch ? new Map() : null;
  for (const eintrag of neu) {
    const k = kanonischSchluessel(eintrag);
    if (k !== null) {
      const l = eimer.get(k);
      if (!l) return false;
      let start = eimerStart ? (eimerStart.get(k) || 0) : 0;
      let gefunden = -1;
      for (let j = start; j < l.length; j++) {
        const idx = l[j];
        if (genutzt.has(idx)) {
          if (eimerStart && j === start) start = j + 1;
          continue;
        }
        if (isDeepStrictEqual(alt[idx], eintrag)) {
          gefunden = idx;
          if (eimerStart && j === start) start = j + 1;
          break;
        }
      }
      if (eimerStart) eimerStart.set(k, start);
      if (gefunden >= 0) { genutzt.add(gefunden); continue; }
      return false;
    }
    const idx = alt.findIndex((a, i) => !genutzt.has(i) && isDeepStrictEqual(a, eintrag));
    if (idx < 0) return false;
    genutzt.add(idx);
  }
  return true;
}
function arrayFeldTarifModus(altWert, neuWert) {
  if (neuWert !== undefined && neuWert !== null && !Array.isArray(neuWert)) return "nutzen";
  const alt = Array.isArray(altWert) ? altWert : [];
  const neu = Array.isArray(neuWert) ? neuWert : [];
  if (isDeepStrictEqual(alt, neu)) return null;
  return listeNurEntfernt(alt, neu) ? "entfernen" : "nutzen";
}
function schichtmodellFassungenTarifModus(altWert, neuWert) {
  if (neuWert !== undefined && neuWert !== null && (typeof neuWert !== "object" || Array.isArray(neuWert))) return "nutzen";
  const altObj = altWert && typeof altWert === "object" && !Array.isArray(altWert) ? altWert : {};
  const neuObj = neuWert && typeof neuWert === "object" && !Array.isArray(neuWert) ? neuWert : {};
  if (isDeepStrictEqual(altObj, neuObj)) return null;
  for (const k of Object.keys(neuObj)) {
    if (!Object.hasOwn(altObj, k) || !listeNurEntfernt(altObj[k], neuObj[k])) return "nutzen";
  }
  return "entfernen";
}
function personenListenTarifModus(altPersonen, neuPersonen, feld, { nurEntferntFn = listeNurEntfernt, filterFn = null } = {}) {
  if (!Array.isArray(neuPersonen)) return null;
  const altNachPid = new Map();
  if (Array.isArray(altPersonen)) {
    for (const p of altPersonen) {
      if (p && typeof p === "object" && (typeof p.id === "string" || typeof p.id === "number")) {
        altNachPid.set(String(p.id), p);
      }
    }
  }
  let geaendert = false;
  let nurEntfernt = true;
  for (const neuP of neuPersonen) {
    if (!neuP || typeof neuP !== "object") continue;
    const altP = (typeof neuP.id === "string" || typeof neuP.id === "number") ? altNachPid.get(String(neuP.id)) || null : null;
    const neuRoh = neuP[feld];
    if (neuRoh !== undefined && neuRoh !== null && !Array.isArray(neuRoh)) return "nutzen";
    const altRoh = altP ? altP[feld] : undefined;
    let altL = Array.isArray(altRoh) ? altRoh : [];
    let neuL = Array.isArray(neuRoh) ? neuRoh : [];
    if (filterFn) {
      altL = altL.filter(filterFn);
      neuL = neuL.filter(filterFn);
    }
    if (!isDeepStrictEqual(altL, neuL)) {
      geaendert = true;
      if (!nurEntferntFn(altL, neuL)) nurEntfernt = false;
    }
  }
  if (!geaendert) return null;
  return nurEntfernt ? "entfernen" : "nutzen";
}
function selbstplanungNurEntfernt(altListe, neuListe) {
  if (listeNurEntfernt(altListe, neuListe)) return true;
  if (!Array.isArray(altListe) || !Array.isArray(neuListe) || neuListe.length > altListe.length) return false;
  const altNachId = new Map();
  for (const r of altListe) {
    if (!r || typeof r !== "object" || Array.isArray(r) || typeof r.id !== "string" || !r.id || altNachId.has(r.id)) return false;
    altNachId.set(r.id, r);
  }
  const gesehen = new Set();
  for (const neuR of neuListe) {
    if (!neuR || typeof neuR !== "object" || Array.isArray(neuR) || typeof neuR.id !== "string" || !neuR.id || gesehen.has(neuR.id)) return false;
    gesehen.add(neuR.id);
    const altR = altNachId.get(neuR.id);
    if (!altR) return false;
    if (isDeepStrictEqual(altR, neuR)) continue;
    const schluessel = new Set([...Object.keys(altR), ...Object.keys(neuR)]);
    for (const k of schluessel) {
      if (k === "eintraege" || k === "nichtUebernommen") {
        if (!listeNurEntfernt(altR[k], neuR[k])) return false;
      } else if (k === "status") {
        if (altR.status !== neuR.status && !(altR.status === "offen" && neuR.status === "geschlossen")) return false;
      } else if (k === "geschlossen") {
        if (altR.status === "offen" && neuR.status === "geschlossen") continue;
        if (!isDeepStrictEqual(altR.geschlossen, neuR.geschlossen)) return false;
      } else if (!isDeepStrictEqual(altR[k], neuR[k])) {
        return false;
      }
    }
  }
  return true;
}
function kompetenzNachweiseNurEntfernt(altListe, neuListe) {
  if (listeNurEntfernt(altListe, neuListe)) return true;
  if (!Array.isArray(altListe) || !Array.isArray(neuListe) || neuListe.length > altListe.length) return false;
  const altNachId = new Map();
  for (const e of altListe) {
    if (!e || typeof e !== "object" || Array.isArray(e) || typeof e.kompetenzId !== "string" || !e.kompetenzId || altNachId.has(e.kompetenzId)) return false;
    altNachId.set(e.kompetenzId, e);
  }
  const gesehen = new Set();
  for (const neuE of neuListe) {
    if (!neuE || typeof neuE !== "object" || Array.isArray(neuE) || typeof neuE.kompetenzId !== "string" || !neuE.kompetenzId || gesehen.has(neuE.kompetenzId)) return false;
    gesehen.add(neuE.kompetenzId);
    const altE = altNachId.get(neuE.kompetenzId);
    if (!altE) return false;
    if (isDeepStrictEqual(altE, neuE)) continue;
    const neuZurueck = typeof neuE.zurueckgenommen === "string" && neuE.zurueckgenommen.length > 0;
    if (!(!altE.zurueckgenommen && neuZurueck)) return false;
    const schluessel = new Set([...Object.keys(altE), ...Object.keys(neuE)]);
    for (const k of schluessel) {
      if (k === "zurueckgenommen") continue;
      if (k === "durch") {
        if (neuE.durch !== undefined && neuE.durch !== null && typeof neuE.durch !== "string") return false;
        continue;
      }
      if (!isDeepStrictEqual(altE[k], neuE[k])) return false;
    }
  }
  return true;
}
const KI_STEUERUNG_ERLAUBTE_KEYS = new Set([
  "betrieb", "funktionen", "betriebsratFrage", "pause", "leitungPause", "systemSperre",
  "planerModus", "planerSchalter", "planerMehrarbeit", "planerGewichte", "pauseVerlangen", "protokoll",
]);
const KI_PLANER_GEWICHTE_KEYS = new Set(["besetzung", "sollTreue", "fairness", "wunsch", "stabilitaet", "mehrarbeitScheu"]);
const istSchlichtesKiObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
function kiSteuerungNurEntfernt(altKi, neuKi) {
  const alt = istSchlichtesKiObj(altKi) ? altKi : {};
  const pauseAktivAlt = (k) => istSchlichtesKiObj(alt[k]) && alt[k].aktiv === true;
  const pauseWurdeEntferntOderAufgehoben = (neu) => {
    for (const k of ["pause", "leitungPause", "systemSperre"]) {
      if (pauseAktivAlt(k) && !(istSchlichtesKiObj(neu) && istSchlichtesKiObj(neu[k]) && neu[k].aktiv === true)) {
        return true;
      }
    }
    return false;
  };
  if (neuKi === undefined || neuKi === null) return !pauseWurdeEntferntOderAufgehoben(null);
  if (!istSchlichtesKiObj(neuKi)) return false;
  /* Unbekannte Schlüssel immer fail-closed als Aktivierung/Nutzung behandeln. */
  for (const k of Object.keys(neuKi)) {
    if (!KI_STEUERUNG_ERLAUBTE_KEYS.has(k)) return false;
  }
  if (pauseWurdeEntferntOderAufgehoben(neuKi)) return false;
  /* Hauptschalter: neu an:true blockieren; aus:false oder unverändert erlauben. */
  if (Object.hasOwn(neuKi, "betrieb")) {
    const b = neuKi.betrieb;
    if (!istSchlichtesKiObj(b) || typeof b.an !== "boolean") return false;
    const altAn = istSchlichtesKiObj(alt.betrieb) && alt.betrieb.an === true;
    if (b.an === true && !altAn) return false;
  }
  /* Einzelfunktionen F1…F18: Objekt { an: boolean, ... }; neu an:true oder unbekannte Form → false. */
  if (Object.hasOwn(neuKi, "funktionen")) {
    const fn = neuKi.funktionen;
    if (!istSchlichtesKiObj(fn)) return false;
    const fnAlt = istSchlichtesKiObj(alt.funktionen) ? alt.funktionen : {};
    for (const [id, eintrag] of Object.entries(fn)) {
      if (!istSchlichtesKiObj(eintrag) || typeof eintrag.an !== "boolean") return false;
      const altFnAn = istSchlichtesKiObj(fnAlt[id]) && fnAlt[id].an === true;
      if (eintrag.an === true && !altFnAn) return false;
    }
  }
  /* Planer-Schalter: neu an:true → false; aus oder unverändert erlauben. */
  if (Object.hasOwn(neuKi, "planerSchalter")) {
    const ps = neuKi.planerSchalter;
    if (!istSchlichtesKiObj(ps) || typeof ps.an !== "boolean") return false;
    const altPsAn = istSchlichtesKiObj(alt.planerSchalter) && alt.planerSchalter.an === true;
    if (ps.an === true && !altPsAn) return false;
  }
  /* Planer-Modus: nur "aus" oder unverändert erlauben. */
  if (Object.hasOwn(neuKi, "planerModus")) {
    const pm = neuKi.planerModus;
    if (!istSchlichtesKiObj(pm) || typeof pm.modus !== "string") return false;
    const altPm = istSchlichtesKiObj(alt.planerModus) ? alt.planerModus.modus : undefined;
    if (pm.modus !== "aus" && pm.modus !== altPm) return false;
  }
  /* Betriebsrat-Frage: nur unverändert oder neu "ja" (setzt strengere Pause) erlauben. */
  if (Object.hasOwn(neuKi, "betriebsratFrage")) {
    const fr = neuKi.betriebsratFrage;
    if (!istSchlichtesKiObj(fr) || (fr.antwort !== "ja" && fr.antwort !== "nein")) return false;
    const altAnt = istSchlichtesKiObj(alt.betriebsratFrage) ? alt.betriebsratFrage.antwort : undefined;
    if (fr.antwort !== "ja" && fr.antwort !== altAnt) return false;
  }
  /* Pausen dürfen neu gesetzt/beibehalten werden; Aufheben wurde oben bereits blockiert. */
  for (const k of ["pause", "leitungPause", "systemSperre"]) {
    if (Object.hasOwn(neuKi, k)) {
      const p = neuKi[k];
      if (!istSchlichtesKiObj(p) || typeof p.aktiv !== "boolean") return false;
    }
  }
  /* Mehrarbeit im Planvorschlag: nur 0 oder unverändert erlauben. */
  if (Object.hasOwn(neuKi, "planerMehrarbeit")) {
    const ma = neuKi.planerMehrarbeit;
    if (!istSchlichtesKiObj(ma) || !Number.isInteger(ma.dienste) || ma.dienste < 0) return false;
    const altMa = istSchlichtesKiObj(alt.planerMehrarbeit) ? alt.planerMehrarbeit.dienste : undefined;
    if (ma.dienste !== 0 && ma.dienste !== altMa) return false;
  }
  /* Optimierungsgewichte: jede neue oder geänderte Einstellung blockieren. */
  if (Object.hasOwn(neuKi, "planerGewichte")) {
    const g = neuKi.planerGewichte;
    if (!istSchlichtesKiObj(g)) return false;
    const altG = istSchlichtesKiObj(alt.planerGewichte) ? alt.planerGewichte : null;
    if (!altG) return false;
    for (const k of KI_PLANER_GEWICHTE_KEYS) {
      if (Object.hasOwn(g, k) && g[k] !== altG[k]) return false;
    }
  }
  /* Pause-Verlangen: nur unverändert, "offen" oder "pausiert" erlauben ("abgelehnt" blockiert). */
  if (Object.hasOwn(neuKi, "pauseVerlangen")) {
    const pv = neuKi.pauseVerlangen;
    if (!istSchlichtesKiObj(pv) || typeof pv.status !== "string") return false;
    const altPv = istSchlichtesKiObj(alt.pauseVerlangen) ? alt.pauseVerlangen.status : undefined;
    if (pv.status !== "offen" && pv.status !== "pausiert" && pv.status !== altPv) return false;
  }
  if (Object.hasOwn(neuKi, "protokoll") && !Array.isArray(neuKi.protokoll)) return false;
  return true;
}
const PILOTNUMMERN_SPERRE = "@pilotnummern";
const pilotNrVon = (m) => {
  const p = m && typeof m === "object" && m.preisgestaltung && typeof m.preisgestaltung === "object"
    ? m.preisgestaltung.pilotrabatt : null;
  return p && typeof p === "object" && Number.isInteger(p.nummer) ? p.nummer : null;
};
const bestandHatPilotNr = (b) => !!(b && Array.isArray(b.mandanten) && b.mandanten.some((m) => pilotNrVon(m) !== null));
const pilotNrGeaendert = (altBestand, neuBestand) => {
  const neuListe = neuBestand && Array.isArray(neuBestand.mandanten) ? neuBestand.mandanten : [];
  if (!neuListe.length) return false;
  const altNachId = new Map();
  for (const a of altBestand && Array.isArray(altBestand.mandanten) ? altBestand.mandanten : []) {
    if (a && typeof a === "object" && typeof a.id === "string") altNachId.set(a.id, pilotNrVon(a));
  }
  return neuListe.some((m) => {
    const neuNr = pilotNrVon(m);
    if (neuNr === null) return false;
    const altNr = m && typeof m === "object" && typeof m.id === "string" && altNachId.has(m.id) ? altNachId.get(m.id) : null;
    return altNr !== neuNr;
  });
};
/** Prüft raumübergreifend, ob Pilotnummern (1..10) eindeutig sind (fail-closed 503 bei unlesbaren Räumen, 400 bei Duplikat). */
async function pilotNummernGlobalPruefen({ store, raum, mandanten, bereich, ks, wer, protokollFn = protokoll, verb = "gespeichert" }) {
  const raeumeP = [{ raum, mandanten: Array.isArray(mandanten) ? mandanten : [] }];
  try {
    const eintraegeP = await store.list({ prefix: "kern:" });
    for (const bP of eintraegeP.blobs) {
      const raumP = bP.key.slice("kern:".length);
      if (raumP === raum) continue;
      const gP = await bestandKernLesenStreng(store, raumP);
      if (!gP || !gP.bestand || !Array.isArray(gP.bestand.mandanten)) throw new Error("Raum nicht lesbar");
      raeumeP.push({ raum: raumP, mandanten: gP.bestand.mandanten });
    }
  } catch {
    await protokollFn(bereich, ks, "fehler", "Preisgestaltung: andere Räume für Pilotnummernprüfung nicht lesbar", wer);
    return antwort({
      fehler: "Die Pilotnummer lässt sich derzeit nicht raumübergreifend prüfen.",
      text: `Es wurde nichts ${verb}. Bitte später erneut versuchen.`,
      code: "PILOTNUMMERN_NICHT_PRUEFBAR",
    }, 503);
  }
  const doppeltGlobal = pilotNummernDoppeltGlobal(raeumeP);
  if (doppeltGlobal !== null) {
    await protokollFn(bereich, ks, "abgewiesen", "Preisgestaltung: Pilotnummer raumübergreifend doppelt", wer);
    return antwort({
      fehler: "Die Vertragsangaben sind ungültig.",
      text: `Die Pilotnummer ${doppeltGlobal.nummer} ist bereits vergeben.`,
      code: PREISGESTALTUNG_UNGUELTIG_CODE,
    }, 400);
  }
  return null;
}

async function tarifZugriffListePruefen({ store, s, betrieb, pruefungen, stichtag = heuteBerlin(), pfad = null, art = "schreiben", k = "", wer = null, protokollFn = protokoll }) {
  return tarifZugriffListePruefenBasis({ store, s, betrieb, pruefungen, stichtag, pfad, art, k, wer, protokollFn });
}
async function zielMandantIdFuerSperre(store, s) {
  if (!s || s.rolle === "betreiber" || s.demo === true) return null;
  if (s.mandantId !== undefined && s.mandantId !== null && String(s.mandantId) !== "") return String(s.mandantId);
  const kern = await bestandKernLesenStreng(store, s.bestand);
  const m = kern && kern.bestand ? eigenerMandant(kern.bestand, s) : null;
  return m && m.id !== undefined && m.id !== null && String(m.id) !== "" ? String(m.id) : null;
}

async function vertragsZugriffSperre(store, s, mandantId, ks, wer, aktionName, antwortFn, opt = {}) {
  if (!s || s.rolle === "betreiber" || s.demo === true || !mandantId) return { erlaubt: true, vertragLesung: null };
  const zweck = opt.zweck || "schreiben";
  const quelle = opt.quelle || (s.nurSicherung ? "sicherungsschluessel" : "sitzung");
  const zug = await vertragszugriffLaden(store, {
    raum: s.bestand,
    mandantId: String(mandantId),
    rolle: opt.rolle || s.rolle,
    zweck,
    quelle,
    heute: heuteBerlin(),
    nurSicherung: s.nurSicherung === true,
    demo: s.demo === true,
    sonderZugang: s.intelligence === true || s.platzhalter === true || s.support === true,
    ...(typeof opt.exportBerechtigt === "boolean" ? { exportBerechtigt: opt.exportBerechtigt } : {}),
    schalterAn: opt.schalterAn !== undefined ? opt.schalterAn : vertragsdatenAn(),
  });
  if (zug.erlaubt) return zug;
  await protokoll(zweck === "schreiben" ? "schreiben" : "lesen", ks, "abgewiesen",
    `Vertragszugriff ${aktionName}: ${zug.code || zug.status}`, wer);
  return {
    ...zug,
    antwort: antwortFn({
      fehler: zug.grund,
      code: zug.code,
      ...(zug.leseUndExportNur ? { leseUndExportNur: true } : {}),
      ...(zug.exportEnde ? { exportEnde: zug.exportEnde } : {}),
    }, zug.status),
  };
}
async function zahlungsverzugSchreibsperre(store, s, mandantId, ks, wer, aktionName, antwortFn, bestand = null) {
  if (!s || s.rolle === "betreiber" || s.demo === true || s.nurSicherung === true || !mandantId) return null;
  const effRolle = bestand ? wirksameRolle(s, bestand) : s.rolle;
  const zug = await vertragsZugriffSperre(store, s, mandantId, ks, wer, aktionName, antwortFn, { zweck: "schreiben", rolle: effRolle });
  if (!zug.erlaubt) return zug.antwort;
  const vz = await mandantVerzugLesen(store, String(mandantId), heuteBerlin(), { raum: s.bestand });
  if (!vz || !vz.leseUndExportNur) return null;
  const darfBilling = darf(effRolle, "billing.view");
  await protokoll("schreiben", ks, "abgewiesen", `Zahlungsverzug Tag ${vz.kulanzTage} (${aktionName}): Lese- und Exportzugriff`, wer);
  return antwortFn({
    fehler: "Zugang wegen Zahlungsverzugs auf Lese- und Exportzugriff eingeschränkt.",
    code: "ZAHLUNGSVERZUG_NUR_LESEN",
    leseUndExportNur: true,
    tageSeitFaellig: vz.maxTageSeitFaellig,
    kulanzTage: vz.kulanzTage,
    ...(darfBilling
      ? {
          ausloesendeRechnungen: vz.ausloesendeRechnungen.map((r) => ({
            nummer: r.rechnungsNummer,
            faelligAm: r.faelligAm,
            tageSeitFaellig: r.tageSeitFaellig,
          })),
        }
      : {}),
  }, 403);
}

async function tarifZugriffPruefen({ store, s, betrieb, funktionsNr, stichtag = heuteBerlin(), modus = "nutzen", pfad = null, art = "schreiben", k = "", wer = null, protokollFn = protokoll }) {
  return tarifZugriffListePruefen({ store, s, betrieb, pruefungen: [{ funktionsNr, modus }], stichtag, pfad, art, k, wer, protokollFn });
}
async function preisCacheVorladen(store, k, wer, pfad) {
  if (tarifDurchsetzungModus() === "aus") return null;
  try {
    await preisCacheAusStoreLaden(store);
    return null;
  } catch {
    await protokoll("schreiben", k, "abgewiesen", `Tarifzugriff ${pfad} (TARIFPRUEFUNG_NICHT_VERFUEGBAR)`, wer).catch(() => {});
    return antwort({ ok: false, code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR", fehler: "Die Tarifprüfung ist derzeit nicht verfügbar." }, 503);
  }
}
async function tarifVorabPruefen({ store, s, funktionsNr, modus = "nutzen", art = "schreiben", pfad = null, k, wer, protokollFn }) {
  if (tarifDurchsetzungModus() === "aus") return { ok: true, erg: null };
  let g;
  try {
    g = await bestandLesenStreng(store, s.bestand);
  } catch {
    return {
      ok: false,
      response: antwort({ ok: false, code: "TARIFPRUEFUNG_NICHT_VERFUEGBAR", fehler: "Die Tarifprüfung ist derzeit nicht verfügbar." }, 503),
    };
  }
  if (!g || !g.bestand) {
    return { ok: false, response: antwort({ ok: false, code: "betrieb-unbekannt", fehler: "betrieb-unbekannt" }, 404) };
  }
  const m = eigenerMandant(g.bestand, s);
  if (!m) {
    return { ok: false, response: antwort({ ok: false, code: "betrieb-unbekannt", fehler: "betrieb-unbekannt" }, 404) };
  }
  const erg = await tarifZugriffPruefen({ store, s, betrieb: m, funktionsNr, modus, pfad: pfad || (wer && wer.weg ? wer.weg : null), art, k, wer, protokollFn });
  if (erg.blockiert) {
    await protokollFn(art, k, "abgewiesen", `Tarifzugriff ${funktionsNr} (${erg.code || erg.status})`, wer);
    const f = tarifAntwortAus(erg);
    return { ok: false, response: antwort(f.koerper, f.status) };
  }
  return { ok: true, erg };
}
/* W144 (Schalter CENTRIC_BESTAND_STROM, lib/nachgeben.mjs jsonStrom): derselbe Text wie antwort(), aber in Häppchen
   serialisiert und als Strom. Dieselben Kopfzeilen: Auch antwort() setzt keine Content-Length (server.mjs leitet den
   Rumpf als Strom weiter, Node sendet ihn „chunked“); eine Länge vorab hieße, den Text vorher ganz zu bauen. Bricht das
   Erzeugen ab, endet der Strom mit Fehler und server.mjs trennt die Verbindung (headersSent → res.destroy): Der Client
   bekommt kein Ende des Rumpfs und damit nie ein gültiges JSON (pruefungen/w144-get-strom.test.js). */
const antwortStrom = (daten, status = 200, kopf = {}) =>
  new Response(jsonStrom(daten), { status, headers: jsonKopf(kopf) });

/* Größere Betriebe (Größe auf der Platte ab ANTWORTPUFFER.abBytes): Die Antwort von GET /api/bestand bleibt auf ein
   Budget angerechnet, bis die Gegenstelle sie abgeholt hat; große werden dabei nicht als ein Text von der Größe des
   Bestands gebaut — neben dem gelesenen Bestand reicht der Speicher dafür nicht. Gleiche Bytes, gleiche Kopfzeilen
   (lib/antwortpuffer.mjs). */
const antwortGepuffert = (raum, konto, groesse, gebaut) => async (daten, status = 200, kopf = {}) =>
  new Response(await jsonGepuffert(daten, raum, { konto, groesse, gebaut }), { status, headers: jsonKopf(kopf) });

/* --------------------------------------------------------------------------
   DER RUMPF EINER ANFRAGE

   Bisher las jeder Endpunkt seinen Rumpf selbst mit req.json(). Zwei Dinge
   fehlten dabei: eine Obergrenze — ein absichtlich riesiger Rumpf lief
   bis in den Parser — und eine saubere Antwort auf kaputtes JSON, das als
   „Serverfehler" (500) endete, obwohl es ein Fehler des Aufrufers ist.

   Sechs Megabyte sind mehr als jeder Betrieb, den die Anwendung je
   gespeichert hat, und weniger als das, was die Plattform ohnehin
   abschneidet. Wer darüber liegt, bekommt 413 und den Rat, zu zerlegen.
   -------------------------------------------------------------------------- */
const RUMPF_MAX = 6 * 1024 * 1024;

/* Wie oft /api/stempeln nach einem echten Konflikt noch einmal versucht,
   jedes Mal aus dem frisch gelesenen Stand. Unter der Raumsperre kann ein
   Konflikt nur von einem Schreiber kommen, der an ihr vorbeischreibt —
   drei Wiederholungen sind dafür reichlich; danach eine klare Absage. */
const STEMPEL_WIEDERHOLUNGEN = 3;
/** Ein Versuch blieb ohne Speichern: aus dem frischen Stand noch einmal. */
const NOCHMAL = Symbol("stempel-nochmal");
/* Gemeinsamer Lauf: Dieser Stempel darf nur allein geschrieben werden. */
const NUR_ALLEIN = Symbol("stempel-nur-allein");
/* Laufende Korrekturrevision: Der Schreibweg trägt je Person ein, wer den korrigierten Monat verändert hat (bestand.mjs,
   Mitwirkende) — gebündelt stünde dort nur, wer den Lauf führt, und er liest dafür den ganzen Bestand ein zweites Mal.
   Wo es ohne Rechnung feststeht, trägt der Stempelweg selbst je Stempel ein; nur dann wird auch gebündelt:
   - Monate NACH jeder laufenden Korrektur berühren sie nicht: niemand wird eingetragen.
   - Der späteste Korrekturmonat selbst: Stempel und Zeiten gehören unverändert in seine Prüfsumme (istDesMonats), jede
     Änderung daran ändert also den Fingerabdruck — die Person wirkt mit. Frühere Korrekturmonate bleiben unberührt.
   Alles andere — ein Monat davor (dort entscheidet der Fingerabdruck), Vermerke am Abschluss — geht seinen eigenen Weg
   und wird dort gerechnet. Ergebnis: die Monate, an denen dieser Stempel mitwirkt; null = steht nicht fest. */
function mitwirkungImLauf(m, eintraege) {
  const monate = laufendeKorrekturMonate(m);
  if (!monate.length) return [];
  if (!eintraege) return null;
  const bis = monate.sort()[monate.length - 1];
  let wirkt = false;
  for (const [feld, tafel] of Object.entries(eintraege)) {
    for (const [k, neu] of Object.entries(tafel)) {
      const monat = String(k).split("|")[1]?.slice(0, 7) || "";
      if (!/^\d{4}-\d{2}$/.test(monat) || monat < bis) return null;
      if (monat === bis && !isDeepStrictEqual(m[feld]?.[k], neu)) wirkt = true;
    }
  }
  return wirkt ? [bis] : [];
}

/* Wem gehört eine Offline-Warteschlange (WP-07)? Raum, Betrieb und Person
   der Sitzung, als Prüfsumme. Die Oberfläche legt jedes Ereignis mit
   diesem Kennzeichen ab und sendet es nur mit einer Sitzung, die dasselbe
   Kennzeichen hat; der Server prüft es noch einmal. So geht nach einem
   Abmelden oder Benutzerwechsel am selben Gerät kein Stempel der einen
   Person unter der Sitzung einer anderen hinaus. Der Betrieb zählt mit
   seiner Kennung (mandantId), nicht mit seiner Position (Review L5). */
/** Die Felder des Rumpfs von POST /api/monatsabschluss, die die Funktionen in lib/monatsabschluss.mjs lesen dürfen. */
const MONATSABSCHLUSS_RUMPF = Object.freeze(["monat", "grund", "anlass", "trotzPrueffaellen", "abdruck", "zeilen", "stand", "revision",
  "trotzVormonat", "vormonatKategorie", "vormonatGrund", "differenz", "ohneZweiteFreigabe", "ohneZweiteFreigabeGrund", "exportform", "ergebnis"]);
/* Auflage A3 (Sicherheitsreview 181b4fe): Der Betriebsteil war `mandantId ?? betrieb` — eine Kennung „1" und die
   Position 1 einer Sitzung ohne Kennung ergaben denselben Text (betriebIdGueltig erlaubt Ziffern). Jetzt eindeutig:
   eine Position ist immer eine Ziffernfolge (sonst „z:"), eine Kennung, die selbst nur aus Ziffern besteht oder ein
   „:" enthält, bekommt „k:" davor. Alle übrigen Kennungen und alle Positionen ergeben denselben Inhaber wie bisher —
   keine Warteschlange bleibt deswegen hängen. */
const betriebsteil = (s) => {
  if (s.mandantId !== undefined && s.mandantId !== null) {
    const k = String(s.mandantId);
    return /^\d+$/.test(k) || k.includes(":") ? `k:${k}` : k;
  }
  return Number.isInteger(s.betrieb) && s.betrieb >= 0 ? String(s.betrieb) : `z:${String(s.betrieb)}`;
};
const stempelInhaber = (s) => (s.person === null || s.person === undefined) ? null : createHash("sha256")
  .update(`centric-stempel|${s.bestand}|${betriebsteil(s)}|${s.person}`).digest("hex").slice(0, 32);

/* Personen je Raum, zuletzt gesehen (WP-47): Der Raumdeckel fürs Stempeln hängt
   an der Betriebsgröße (schutz.mjs, stempelDeckel), und die Bremse läuft VOR
   dem Lesen des Bestands. Gemerkt wird beim Lesen, Schreiben und Stempeln —
   nur die Zahl, nie Namen. Nach einem Neustart gilt bis zum ersten Zugriff
   die vorsichtige Vorgabe. */
const raumGroesse = new Map();
function groesseMerken(raum, bestand) {
  try {
    const n = (Array.isArray(bestand && bestand.mandanten) ? bestand.mandanten : [])
      .reduce((a, m) => a + (m && Array.isArray(m.personen) ? m.personen.length : 0), 0);
    if (n > 0) {
      if (raumGroesse.size > 5000) raumGroesse.clear();
      raumGroesse.set(String(raum), n);
    }
  } catch { /* nur eine Schätzung */ }
}

/* Antwortgröße je Raum in Bytes, zwischengespeichert je Stand (WP-47b): Die
   Lesebremse richtet ihre Grenze nach der Größe der letzten Antwort. Ein neuer
   Stand ersetzt den Eintrag (Standwechsel widerruft ihn). Gespeichert wird nur
   die Zahl, nie der Bestand. Nach einem Neustart gilt die strenge Vorgabe. */
const raumBytes = new Map();
function bytesMerken(raum, mit) {
  try {
    const alt = raumBytes.get(String(raum));
    /* Stand allein reicht nicht: der Stand „alt“ wechselt nie (Altformat) — deshalb auch die Zeit. */
    if (alt && alt.stand === mit.stand && alt.zeit === mit.zeit) return alt.bytes;
    /* jsonBytes (lib/bestand.mjs): dieselbe Zahl; für den geteilten Stand aus gemerkten Teilen. */
    return bytesVermerken(raum, mit, jsonBytes(mit.bestand));
  } catch { return null; }
}
function bytesVermerken(raum, mit, bytes) {
  groesseVermerken(raum, bytes);
  if (raumBytes.size > 5000) raumBytes.clear();
  raumBytes.set(String(raum), { stand: mit.stand, zeit: mit.zeit, bytes });
  return bytes;
}
/* W144 (CENTRIC_BESTAND_STROM): dieselbe Zahl, in Häppchen gezählt, ohne den Text zu bauen (lib/nachgeben.mjs,
   jsonBytesSchritte = Buffer.byteLength(JSON.stringify(…))). Der zweite Durchlauf über den Bestand bleibt, weil die
   Antwort die Sicht der Rolle trägt, die Lesebremse aber den ganzen Bestand misst; er läuft nur bei neuem Stand. */
async function bytesMerkenH(raum, mit) {
  try {
    const alt = raumBytes.get(String(raum));
    if (alt && alt.stand === mit.stand && alt.zeit === mit.zeit) return alt.bytes;
    if (mit.bestand === undefined) return null;   // wie Buffer.byteLength(undefined) oben: wirft → null
    return bytesVermerken(raum, mit, await inHaeppchen(jsonBytesFestSchritte(mit.bestand)));
  } catch { return null; }
}

/* Größe der letzten Antwort von GET /api/bestand je Raum und Rolle (nur die Zahl). Solange sie bekannt ist, richten sich
   danach: der Anteil dieser Anfrage in der Lesegrenze (statt der Größe des ganzen Raums — den Bestand selbst liest ein
   geteilter Durchgang, siehe standGeteilt), die Raumgrenze der Lesebremse für Rollen mit Teilsicht und der Platz für direkt
   gebaute Antworten. Unbekannt (nach einem Neustart, neue Rolle): die strenge Vorgabe wie bisher, der ganze Raum. */
const antwortBytes = new Map();
const antwortBytesVon = (raum, rolle) => antwortBytes.get(`${raum}|${rolle}`);
function antwortBytesMerken(raum, rolle, bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return;
  if (antwortBytes.size > 5000) antwortBytes.clear();
  antwortBytes.set(`${raum}|${rolle}`, bytes);
}
/* Rollen, deren Antwort nur einen Teil des Betriebs trägt (lib/sicht.mjs, lib/rechte.mjs bestandFuerRolleKern): Ihre
   Raumgrenze der Lesebremse zählt je Rolle für sich und richtet sich nach der Größe IHRER Antwort. */
const TEILSICHT_ROLLEN = Object.freeze(["mitarbeiter", "betriebsrat", "subplaner"]);

/* GET /api/bestand: Der Bestand wird je Raum von einem geteilten Durchgang gelesen (lib/gemeinsam-lesen.mjs: jede Anfrage
   bekommt nur, was NACH ihrem Eintreffen gelesen wurde; lib/bestand.mjs bestandLesenGeteilt: unveränderter Inhalt der
   Platte ergibt dasselbe, tief eingefrorene Ergebnis). Der Durchgang belegt seinen Anteil der Lesegrenze unter einer
   eigenen Kennung, je Raum läuft höchstens einer. Die einzelne Anfrage belegt ihren Anteil danach (antwortAnteilBelegen). */
function standGeteilt(req, store, sx) {
  const raum = String(sx.bestand);
  return gemeinsamLesen(`ganz:${raum}`, async () => {
    const anteil = { lesen: /** @type {any} */ (null) };
    await lesenAnmelden(anteil, req, store, sx, false, false, { sitzung: `ganz:${raum}`, betrieb: `${raum}|ganz` });
    try { return await bestandLesenGeteilt(store, raum); } finally { anteil.lesen.frei(); }
    /* Je Konto begrenzt (auch über mehrere Sitzungen): Eines allein füllt die Reihe des Raums nicht. */
  }, { anteil: `${raum}|ganz|${sx.konto || sx.herkunft?.accountId || `${sx.mandantId ?? sx.betrieb}|${sx.person ?? sx.rolle}`}` });
}
/* Der Anteil der einzelnen Anfrage an der Lesegrenze, bis zur fertigen Antwort: nach der Größe der letzten Antwort dieser
   Rolle in diesem Raum; unbekannt: nach der Größe des ganzen Raums (wie bisher). Kleine Anteile warten in der eigenen,
   längeren Reihe (lib/lesegrenze.mjs, leicht) — ein Schichtbeginn füllt sie nicht. */
async function antwortAnteilBelegen(ctx, req, store, sx, rolle) {
  if (ctx.lesen) return;
  const raum = String(sx.bestand);
  const bekannt = antwortBytesVon(raum, rolle);
  if (bekannt === undefined) return lesenAnmelden(ctx, req, store, sx, false);
  const ganz = lesekosten(raumBytes.get(raum)?.bytes ?? (await raumGroesseAblage(store, raum)) ?? undefined);
  const kosten = Math.min(ganz, lesekostenAntwort(bekannt));
  ctx.lesen = { frei: await lesenBelegen(kosten, { sitzung: hash(merkmalAus(req) || "").slice(0, 32),
    betrieb: `${raum}|${String(sx.mandantId ?? sx.betrieb ?? "")}`, leicht: kosten <= leichtBis() }) };
}

/* Stempeln liest den Bestand einmal und schreibt ihn: ohne Lesecache. Der hielte unter der Raumsperre eine zweite, tiefe
   Kopie des ganzen Bestands, die niemand liest — bei großen Betrieben mehr, als der Prozess hat. */
const STEMPEL_LESEN = Object.freeze({ merken: false });
/* Ein Stempel ist wenige hundert Bytes groß; wartende Stempel sollen nicht mehr festhalten. */
const STEMPEL_RUMPF_MAX = 8 * 1024;

async function rumpfLesen(req, behalten = RUMPF_MAX) {
  const laenge = Number(req.headers.get("content-length") || 0);
  if (laenge > RUMPF_MAX)
    return { ok: false, antwort: antwort({ fehler: "Anfrage zu groß.",
      text: "Der Bestand ist größer als sechs Megabyte. Bitte alte Monate auslagern." }, 413) };
  if (laenge > behalten)
    return { ok: false, antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  let text;
  try { text = await req.text(); } catch {
    return { ok: false, antwort: antwort({ fehler: "Die Anfrage konnte nicht vollständig gelesen werden." }, 400) };
  }
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > RUMPF_MAX || bytes > behalten)
    return { ok: false, antwort: antwort({ fehler: "Anfrage zu groß." }, 413) };
  if (!text.trim()) return { ok: true, daten: {} };
  try {
    const daten = JSON.parse(text);
    if (!daten || typeof daten !== "object")
      return { ok: false, antwort: antwort({ fehler: "Der Rumpf muss ein JSON-Objekt sein." }, 400) };
    /* WP-19.5 (Review #502 H1): Tiefendeckel vor jeder rekursiven Funktion (gleich, JSON.stringify, Schreibwege). */
    if (zuTief(daten)) return { ok: false, antwort: antwort(zuTiefRumpf(), 400) };
    return { ok: true, daten };
  } catch {
    return { ok: false, antwort: antwort({ fehler: "Der Rumpf ist kein gültiges JSON." }, 400) };
  }
}

/* Eine frische Anmeldung für Schritte, die sich nicht zurücknehmen lassen.

   Ein entwendetes Sitzungsmerkmal — vom liegen gelassenen Rechner, aus
   einem Browserprofil — soll damit nicht auch noch Zugänge sperren oder
   einen ganzen Datenraum löschen können. Wer den Code hat, meldet sich
   neu an; wer ihn nicht hat, kommt hier nicht weiter. */
const FRISCH = 20 * 60 * 1000;
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH);

/* W78 F4 (ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4): Darf eine aktive Person Korrekturanträge entscheiden (Leitung,
   Planung: staff.edit mit Schreibrecht)? */
const entscheidetKorrekturen = (p, heute) => !!p && typeof p === "object" && personAktiv(p, heute) && typeof p.rolle === "string"
  && schreibumfang(p.rolle) !== SCHREIBEN_NEIN && darf(p.rolle, "staff.edit");
/** W78 F4: Gibt es außer der Person (und ihren Zweitidentitäten, Personalnummer) heute eine, die ihren Antrag entscheiden darf?
    Ohne sie bleibt ein Antrag „offen – Klärung“ (Ein-Personen-Betrieb). @param {any} m @param {any} personId @param {string} heute */
const andereEntscheidende = (m, personId, heute) => (Array.isArray(m && m.personen) ? m.personen : [])
  .some((p) => entscheidetKorrekturen(p, heute) && String(p.id) !== String(personId) && !gleicheIdentitaet(m, p.id, personId));

/* W78 F4 Nacharbeit (Opus „ja nach Korrektur“ 1, 3a): Die Zweitidentität erkennt nur die Personalnummer — eine NEU angelegte
   Person (eigene Nummer) oder eine umnummerierte wäre sonst sofort „eine andere entscheidende Person“. Über die Zeit einer
   Person, die selbst entscheidet (Leitung, Planung), entscheidet deshalb nur, wessen Person (Serverstempel angelegtAm,
   lohnfreigabe-person.mjs; ohne Stempel: zu neu) UND persönlicher Zugang mit zweitem Faktor (lohnfreigabe-zugang.mjs; kein
   Platzhaltercode) seit MINDESTALTER_TAGE bestehen — wie bei der Lohnfreigabe. Sonst 403 ENTSCHEIDENDE_NEU; für die
   Ein-Personen-Erkennung zählt die Person nicht (Klärung, Betreiberweg). Strenger, nie lockerer; Lesefehler: zu neu. */
const ENTSCHEIDENDE_NEU = "ENTSCHEIDENDE_NEU";
const ENTSCHEIDENDE_NEU_TEXT = `Über die Arbeitszeit von Leitung und Planung entscheidet nur, wer als Person und mit persönlichem Zugang mit zweitem Faktor seit mindestens ${MINDESTALTER_TAGE} Tagen im Betrieb eingerichtet ist. Es wurde nichts geändert.`;
const mindestGrenzeMs = () => Date.now() - MINDESTALTER_TAGE * 86400000;
const personAltGenug = (m, id, grenze) => { const t = personAngelegtMs(m, id); return t !== null && t <= grenze; };
/** Zählt p als „andere entscheidende Person“ (aktiv, staff.edit, Person und persönlicher Zugang alt genug)? */
async function entscheidetAlt(store, m, p, heute, raum) {
  if (!entscheidetKorrekturen(p, heute)) return false;
  const grenze = mindestGrenzeMs();
  if (!personAltGenug(m, p.id, grenze)) return false;
  return personHatAltenZugang(store, { raum, person: p.id, mandantId: m && m.id }, Date.now());
}
/** Bleibt ein Antrag der Person „offen – Klärung“? Entscheidet sie selbst (Leitung, Planung): nur ältere andere Personen mit
    altem persönlichem Zugang zählen; sonst wie bisher (andereEntscheidende). */
async function klaerungNoetig(store, m, personId, heute, raum) {
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(personId));
  if (!entscheidetKorrekturen(p, heute)) return !andereEntscheidende(m, personId, heute);
  for (const q of m.personen) {
    if (!q || typeof q !== "object" || String(q.id) === String(personId) || gleicheIdentitaet(m, q.id, personId)) continue;
    if (await entscheidetAlt(store, m, q, heute, raum)) return false;
  }
  return true;
}
/** Darf die Sitzung über die Zeit von Leitung/Planung entscheiden (Person und eigener Zugang alt genug, kein Platzhalter)? */
async function sitzungEntscheidetAlt(store, m, sx, roh) {
  if (!sx || sx.platzhalter === true || sx.person === null || sx.person === undefined) return false;
  const grenze = mindestGrenzeMs();
  if (!personAltGenug(m, sx.person, grenze)) return false;
  return zugangAltGenug(await zugangPruefen(store, zugangVon(roh), { raum: sx.bestand, person: sx.person, mandantId: m && m.id }), grenze);
}
/** Betrifft die Entscheidung eine entscheidende Person, und ist die Sitzung dafür zu neu? Dann die Absage, sonst null. */
async function entscheidendeNeu(store, m, sx, roh, personId, heute) {
  const p = (Array.isArray(m && m.personen) ? m.personen : []).find((x) => x && String(x.id) === String(personId));
  if (!entscheidetKorrekturen(p, heute)) return null;
  if (await sitzungEntscheidetAlt(store, m, sx, roh)) return null;
  return { status: 403, code: ENTSCHEIDENDE_NEU, grund: ENTSCHEIDENDE_NEU_TEXT };
}

/** Aufträge gleichen Schlüssels laufen nacheinander (Sicherungsschlüssel: Zählen und Anlegen je Betrieb, SI-P1). */
const skKetten = new Map();
function skReihe(schluessel, auftrag) {
  const vorher = skKetten.get(schluessel) || Promise.resolve();
  const lauf = vorher.then(auftrag, auftrag);
  const ende = lauf.catch(() => {});
  skKetten.set(schluessel, ende);
  ende.then(() => { if (skKetten.get(schluessel) === ende) skKetten.delete(schluessel); });
  return lauf;
}
const neuAnmelden = () => antwort({ fehler: "Bitte neu anmelden.",
  text: "Für diesen Schritt muss die Anmeldung jünger als zwanzig Minuten sein.",
  neuAnmelden: true }, 403);

/* Die Ortsprüfung beim Stempeln steht in lib/geo.mjs (Geo V1). */

/* --------------------------------------------------------------------------
   SICHERUNGEN AUSDÜNNEN

   Es gab keine Obergrenze und kein Aufräumen: Jede angeforderte Sicherung
   legte eine vollständige Kopie an, für immer. Bei einem Betrieb von
   mehreren Megabyte wächst das schnell in Bereiche, die Geld kosten.

   Behalten werden die zwanzig jüngsten und je Tag die jüngste der älteren.
   Das hält den jüngsten Verlauf dicht und die Vergangenheit schlank.
   -------------------------------------------------------------------------- */
async function sicherungenAusduennen(store, raum) {
  try {
    /* Je Kontingent getrennt (lib/sicherungen.mjs): automatische, je Betrieb
       manuelle und ältere raumweite. Vorher teilten sich alle einen Topf —
       zwanzig manuelle Sicherungen verdrängten jeden automatischen
       Schutzpunkt des Tages. */
    const { blobs } = await store.list({ prefix: `sicherung:${raum}:` });
    const eintraege = [];
    for (const b of blobs) {
      const meta = await store.getMetadata(b.key).catch(() => null);
      eintraege.push({ key: b.key, marke: b.key.split(":").pop(), meta: meta?.metadata || {} });
    }
    const plan = sicherungsplanAusUmgebung().gewahlterPlan;
    const behalten = Number.isInteger(plan && plan.neuesteBehalten) && plan.neuesteBehalten >= 1 ? plan.neuesteBehalten : 20;
    for (const key of auszuduennen(eintraege, behalten, { staffel: process.env.CENTRIC_RESTIC_STAFFEL })) await store.delete(key).catch(() => {});
  } catch { /* Aufräumen darf nie eine Anfrage scheitern lassen */ }
}

/**
 * Die Absage der Pfade vor dem Hauptpfad, wenn die Anfrage ein Merkmal
 * mitbrachte, das nicht gilt: widerrufen (Entzug, Sperre, Epoche, Abmelden),
 * abgelaufen oder unbekannt. Einheitlich „Nicht angemeldet" (401) — nicht „kein
 * Betreiber", das wäre eine andere Auskunft —, damit die Antwort nicht davon
 * abhängt, ob eine widerrufene Sitzung schon weggeräumt wurde. Eine fachlich
 * widerrufene Sitzung kommt mit dem inneren Grund ins Protokoll, nie nach
 * außen; ein unbekanntes Merkmal nicht (sonst wäre jede erfundene Anfrage ein
 * Eintrag).
 *
 * Ohne jedes Merkmal bleibt es bei den Antworten, die diese Pfade schon
 * immer gaben.
 *
 * Gebraucht von den Pfaden vor dem Hauptpfad: Sie lasen die Sitzung bisher roh
 * und kamen an der fachlichen Prüfung vorbei. Jetzt lesen sie über denselben
 * Prüfpunkt wie alle anderen (lib/arbeitssitzung.mjs, arbeitssitzungLesen).
 *
 * @returns {Promise<Response|null>}  die Absage, oder null, wenn der Pfad weitermacht
 */
/* AU-1 (Audit 15.12.2026): Die frühen Wege vor dem zentralen Prüfpunkt rechnen mit der Rolle der PERSON laut Personalliste
   (wirksameRolle), nicht mit der Rolle, die der Zugangscode trägt — wie alle übrigen Wege. Nur für Sitzungen mit Person
   und ohne Betreiber/Sicherung wird (nur der Kern) gelesen; sonst gilt die Rolle der Sitzung. */
async function rolleDerPerson(store, s) {
  if (!s || s.nurSicherung || s.rolle === "betreiber" || s.person === null || s.person === undefined) return s ? s.rolle : null;
  /* Nur der Kern (enthält Betriebe, Personen und Rollen): kein zweiter ganzer Bestand im Speicher (R-1). */
  const g = await bestandKernLesenStreng(store, s.bestand);
  return wirksameRolle(s, g && g.bestand);
}

async function ungueltigesMerkmal(req, lese) {
  if (lese.vertragsSperre) {
    return antwort({
      fehler: lese.vertragsSperre.fehler,
      code: lese.vertragsSperre.code,
      ...(lese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
      ...(lese.vertragsSperre.exportEnde ? { exportEnde: lese.vertragsSperre.exportEnde } : {}),
    }, lese.vertragsSperre.status);
  }
  if (lese.abgewiesen) {
    await protokoll("zugaenge", kennung(req, null), "abgewiesen",
      `sitzung: ${String(lese.grund).slice(0, 24)}`);
  }
  if (lese.abgewiesen || (!lese.sitzung && lese.mitMerkmal))
    return antwort({ fehler: "Nicht angemeldet." }, 401);
  return null;
}

/**
 * SI-P1: Nach jeder erfolgreichen Änderung (PUT/POST/DELETE) wird geprüft, ob die Sicherungsschlüssel dieses Raums noch
 * gelten, und wer nicht mehr gilt, endgültig widerrufen (mit Vermerk). Ohne das lebte ein Schlüssel, dessen Ersteller
 * herabgestuft oder entfernt wurde und der seither nicht benutzt wurde, wieder auf, sobald die Personalliste oder eine
 * ältere Sicherung zurückgespielt wird. Gilt für jeden Schreibweg und für `wiederherstellen`. Fehler stören die Antwort nicht
 * (die Prüfung beim Gebrauch bleibt als zweite Linie).
 * @param {object} store  Ablage „centric"
 * @param {string} raum
 */
async function sicherungsschluesselAbgleichen(store, raum) {
  if (!raum) return;
  try {
    /* Über den Raumindex, nicht über alle Schlüssel aller Räume. */
    const { blobs } = await sitzungen().list({ prefix: `skraum:${raum}:` });
    if (!blobs.length) return;
    let gelesen = null;
    for (const ib of blobs) {
      const h = ib.key.slice(`skraum:${raum}:`.length);
      const k = await sitzungen().get(`sk:${h}`, { type: "json" }).catch(() => null);
      if (!k) { await sitzungen().delete(ib.key).catch(() => {}); continue; }   // verwaister Indexeintrag
      if (k.bestand !== raum || k.ersteller === undefined || k.ersteller === null) continue;
      /* Ein Vermerk steht schon, der Datensatz ist aber noch da (Löschen misslang): erneut löschen. */
      const vermerkt = await sitzungen().get(`skw:${h}`, { type: "json" }).catch(() => null);
      if (vermerkt) { await schluesselWiderrufen(`sk:${h}`, k, vermerkt.grund, { ablage: sitzungen() }); continue; }
      if (!gelesen) gelesen = await bestandLesen(store, raum);
      const pr = await sicherungsschluesselPruefen(store, k, { bestandLader: async () => gelesen });
      if (!pr.ok && pr.endgueltig) await schluesselWiderrufen(`sk:${h}`, k, grundAusPruefung(pr.grund), { ablage: sitzungen() });
    }
  } catch {
    /* Zweite Linie: die Prüfung beim Gebrauch widerruft ohnehin. Der Fehler wird sichtbar gemacht (Protokoll). */
    await protokoll("sicherungsschluessel", "system", "fehler", "abgleich misslungen", { weg: "abgleich" }).catch(() => {});
  }
}

/** Wege, die Personal, Rollen oder den Bestand im Ganzen ändern können: immer abgleichen. Alle anderen höchstens alle
    zehn Sekunden je Raum, damit häufige Schreibvorgänge (Stempeln) nicht jedes Mal zahlen. */
const SK_IMMER_ABGLEICHEN = new Set(["bestand", "bestand/teile", "wiederherstellen"]);
/** Laufende Wiederherstellungs-Prüfungen in diesem Prozess (Delta-Review #419; Obergrenze WIEDERHERSTELLEN_GRENZEN.gleichzeitig). */
let wiederherstellenLaufend = 0;
const skZuletzt = new Map();
const SK_ZULETZT_MAX = 5000;

/** WP-48.3: Teilweg nur mit Schalter, nur für schreibende Rollen des eigenen Betriebs — der Betreiber (mehrere
    Betriebe, Vertragsfelder) und Sicherungsschlüssel bleiben beim Voll-PUT (Entwurf 2.6). */
/* Lesezugriffe begrenzen (lib/lesegrenze.mjs): einmal je Anfrage, vor dem ersten Lesen des Raums der Sitzung.
   Die Schätzung richtet sich nach der zuletzt gesehenen Antwortgröße des Raums, sonst nach seiner Größe auf der Platte;
   die Obergrenzen gelten je Sitzung und je Betrieb. */
/* `kennung` (gemeinsames Lesen für mehrere Anfragen): Der Anteil gehört dann keiner Sitzung — sonst träfen die Grenzen
   der zufällig ersten Anfrage alle, die mit ihr warten. */
async function lesenAnmelden(ctx, req, store, sx, schreibend, nurKern = false, kennung = null) {
  if (ctx.lesen) return;
  const raum = String(sx.bestand);
  /* nurKern (Stempeln): Die Sitzungsprüfung liest nur den Kern — der Anteil richtet sich nach ihm, nicht nach dem ganzen
     Raum. Den vollen Anteil belegt, wer danach den Bestand liest. Ohne eigenen Kern (Altform) gilt der ganze Raum. */
  const kern = nurKern && typeof store.bytes === "function"
    ? await store.bytes({ prefix: kernSchluessel(raum), genau: true }).catch(() => null) : null;
  const bytes = kern || (raumBytes.get(raum)?.bytes ?? await raumGroesseAblage(store, raum));
  const frei = await lesenBelegen(lesekosten(bytes ?? undefined), { schreibend,
    /* je Sitzung (Merkmal der Anfrage als Prüfsumme): Reiter und Geräte mit eigener Anmeldung zählen getrennt */
    ...(kennung || { sitzung: hash(merkmalAus(req) || "").slice(0, 32),
      betrieb: `${raum}|${String(sx.mandantId ?? sx.betrieb ?? "")}` }) });
  ctx.lesen = { frei };
}

/**
 * „Zuletzt gespeichert von … um …“ für die Antwort an diese Sitzung. Ein Raum kann mehrere Betriebe tragen: Name und Zeit
 * stehen nur, wenn der Raum genau einen Betrieb hat oder zuletzt aus dem eigenen gespeichert wurde. Sonst null — die
 * Konflikterkennung hängt am Stand (ETag), nicht an diesen Angaben.
 * @param {{bestand?: any, stand?: (string|number), durch?: (string|null), zeit?: (string|null)}} gelesen @param {any} s
 */
function letzteSpeicherung(gelesen, s) {
  const betrieb = schreiberBetrieb(s.bestand, gelesen);
  const eigen = gelesen.bestand?.mandanten?.length === 1
    || (betrieb !== null && betrieb === eigenerMandant(gelesen.bestand, s)?.id);
  return eigen ? { durch: gelesen.durch, zeit: gelesen.zeit } : { durch: null, zeit: null };
}

const teilwegNutzbar = (s) => teilwegAn() && !!s && !s.nurSicherung
  && schreibumfang(s.rolle) !== SCHREIBEN_NEIN && s.rolle !== "betreiber";
const SK_ABSTAND = 10000;

export default async (req, context) => {
  const ctx = { raum: null, loeschlaufAusgefuehrt: false, lesen: /** @type {any} */ (null) };
  let a;
  /* Lesezugriffe begrenzen (lib/lesegrenze.mjs): Der Anteil gilt bis zur fertigen Antwort. */
  try { a = await behandeln(req, context, ctx); }
  finally { if (ctx.lesen) ctx.lesen.frei(); }
  if (ctx.raum && req.method !== "GET" && req.method !== "HEAD" && a && a.status < 400) {
    const pfad = new URL(req.url).pathname.replace(/^\/api\/?/, "");
    const jetzt = Date.now();
    /* WP-48.4 (Review PR #346, N1): Der Löschlauf gleicht nur nach einer Ausführung ab (er anonymisiert Personen) —
       Vorschau, „nichts fällig" und „ohne Wirkung" schreiben nichts, auch keinen Abgleich. */
    if (pfad === "loeschlauf" && !ctx.loeschlaufAusgefuehrt) return a;
    if (SK_IMMER_ABGLEICHEN.has(pfad) || ctx.loeschlaufAusgefuehrt || jetzt - (skZuletzt.get(ctx.raum) || 0) >= SK_ABSTAND) {
      skZuletzt.delete(ctx.raum);
      if (skZuletzt.size >= SK_ZULETZT_MAX) {
        for (const [k, t] of skZuletzt) if (jetzt - t >= SK_ABSTAND) skZuletzt.delete(k);
        while (skZuletzt.size >= SK_ZULETZT_MAX) skZuletzt.delete(skZuletzt.keys().next().value);
      }
      skZuletzt.set(ctx.raum, jetzt);
      await sicherungsschluesselAbgleichen(laden(), ctx.raum);
    }
  }
  return a;
};

/* M-6 (E-9, schichtmodell-sperre.mjs): Die erste Anfrage GET /api/bestand eines Raums unter Planwirkung ist die erste
   Beobachtung — vor dem Lesen schreibt der Server den Wirkungsbeginn je Betrieb fest. Räume, in denen jeder Betrieb
   seinen Wert hat, merkt sich der Prozess (nur eine Abkürzung: Neue Betriebe und Rücksicherungen schreiben ihn im
   Schreibweg fest). Scheitert das Festschreiben, bleibt der Betrieb gesperrt (keine Wirkung) und der nächste Abruf
   versucht es erneut. @returns {Promise<boolean>} ob geschrieben wurde */
const wirkungBeobachtet = new Set();
const WIRKUNG_BEOBACHTET_MAX = 5000;
async function wirkungsbeginnBeobachtenEinmal(store, raum) {
  /* W71 P6 (1): gemerkt je Raum UND Freigabeliste — ein neu freigegebener Betrieb wird beim nächsten Abruf festgeschrieben
     (im Betrieb ändert sich die Liste nur mit neuem Container; die Abkürzung bleibt so auch ohne Neustart richtig). */
  const schluessel = `${raum}\0${process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE ?? ""}`;
  if (wirkungBeobachtet.has(schluessel)) return false;
  try {
    const r = await wirkungsbeginnBeobachten(store, raum);
    if (!r.offen) {
      while (wirkungBeobachtet.size >= WIRKUNG_BEOBACHTET_MAX) wirkungBeobachtet.delete(wirkungBeobachtet.values().next().value);
      wirkungBeobachtet.add(schluessel);
    }
    return r.geschrieben === true;
  } catch { return false; }
}

/* Wiederholschutz (lib/betreiber-vorgang.mjs): Absage zu einer schon belegten Vorgangskennung. */
const VORGANG_ABSAGEN = {
  ungueltig: [400, "vorgang_ungueltig", "Ungültige Vorgangskennung. Es wurde nichts ausgeführt."],
  abweichend: [409, "vorgang_abweichend", "Diese Vorgangskennung gehört zu anderen Angaben. Es wurde nichts ausgeführt."],
  laeuft: [409, "vorgang_laeuft", "Dieser Vorgang läuft noch. Es wurde nichts zusätzlich ausgeführt — bitte kurz warten."],
  offen: [409, "vorgang_unvollstaendig", "Dieser Vorgang wurde schon begonnen und nicht abgeschlossen. Es wurde nichts zusätzlich ausgeführt — bitte prüfen, was entstanden ist."],
  voll: [429, "zu_viele_vorgaenge", "Zu viele Vorgänge in dieser Anmeldung. Es wurde nichts ausgeführt — bitte neu anmelden oder später erneut versuchen."],
};
const vorgangAbsage = (grund) => {
  const [status, code, fehler] = VORGANG_ABSAGEN[grund];
  return antwort({ fehler, grund: code }, status);
};

async function behandeln(req, context, ctx) {
  const url = new URL(req.url);
  const pfad = url.pathname.replace(/^\/api\/?/, "");
  const store = laden();

  /* Zweite Linie gegen fremd ausgelöste Schreibvorgänge (siehe schutz.mjs). */
  if (!herkunftErlaubt(req)) {
    await protokoll("fehler", kennung(req, null), "abgewiesen", "fremde Herkunft",
      { weg: pfad, verfahren: req.method, herkunft: herkunft(req) });
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  /* Der Rumpf wird genau einmal gelesen, begrenzt und geprüft. */
  let rumpf = {};
  if (req.method !== "GET" && req.method !== "HEAD") {
    const gelesen = await rumpfLesen(req, pfad === "stempeln" ? STEMPEL_RUMPF_MAX : RUMPF_MAX);
    if (!gelesen.ok) return gelesen.antwort;
    rumpf = gelesen.daten;
  }

  try {
    /* ------------------ Zugänge für einen Mandanten ------------------ */
    /* Nur der Betreiber darf das. Die Codes entstehen hier, damit sie als
       Prüfsumme abgelegt werden können — im Browser wäre das sinnlos. */
    if (pfad === "zugaenge" && req.method === "POST") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB || sB.rolle !== "betreiber"
        || sB.demo === true || sB.nurSicherung === true || sB.intelligence === true || sB.platzhalter === true || sB.support === true) {
        await protokoll("zugaenge", kennung(req, null), "abgewiesen", "keine Betreibersitzung");
        return antwort({ fehler: "Nur für den Betreiber." }, 403);
      }
      if (betreiberPflicht() && sB.zweifaktor !== true) {
        const beendet = await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, sB), beendet ? "abgewiesen" : "warnung",
          beendet ? "Zugänge: Pflicht ohne zweiten Faktor" : "Zugänge: Pflicht ohne zweiten Faktor (Sitzung nicht beendet)");
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      /* SI-P6: Dauerhafte Zugangscodes entstehen nur mit frischer Anmeldung UND frischem zweiten Faktor (unten). */
      if (!frisch(sB)) return neuAnmelden();
      const kZ = kennung(req, sB);
      const bZ = await bremse("zugaenge", kZ);
      if (!bZ.frei) { await protokoll("zugaenge", kZ, "gebremst", bZ.grund);
        return zuVielAntwort(bZ.wartet); }
      const { bestand: ziel, eintraege } = rumpf;
      if (!ziel || typeof ziel !== "string" || !Array.isArray(eintraege) || !eintraege.length)
        return antwort({ fehler: "Unvollständig." }, 400);
      /* SI-P6: Raumname wie bei bestand-anlegen prüfen (Review-Befund 8: Format- und Zeichenprüfung; Groß-/Kleinschreibung deckt sie NICHT ab — in Produktion (Linux) hat „KR-ALT“ keinen eigenen Kern und endet in 409). */
      if (!/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(ziel)) return antwort({ fehler: "Kein gültiger Raumname." }, 400);
      const qaRaumZ = qaBetreiberRaum(sB);
      if (qaRaumZ && ziel !== qaRaumZ) {
        await protokoll("zugaenge", kZ, "abgewiesen", "QA-Raum-Bindung: fremder Raum");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      if (eintraege.length > 20) return antwort({ fehler: "Zu viele auf einmal." }, 400);
      /* Nur bekannte Rollen, nie „betreiber“ (SI-06, interne Prüfung 2026-11):
         Sonst prägte eine einzige Betreibersitzung dauerhafte Betreiber-Codes. */
      const rolleUngueltig = eintraege.find((e) => !e || typeof e !== "object"
        || e.rolle === "betreiber" || !rolleVergebbar(e.rolle));
      if (rolleUngueltig !== undefined) {
        await protokoll("zugaenge", kZ, "abgewiesen", "Rolle nicht vergebbar");
        return antwort({ fehler: "Diese Rolle kann hier nicht vergeben werden." }, 400);
      }
      /* Beschäftigte und Schichtverantwortung ohne Person könnten nichts
         schreiben — siehe einrichten.mjs. */
      const ohnePerson = eintraege.find((e) => e && (e.rolle === "mitarbeiter" || e.rolle === "subplaner")
        && (e.personId === null || e.personId === undefined || e.personId === ""));
      if (ohnePerson)
        return antwort({ fehler: `Ein Zugang der Rolle „${ohnePerson.rolle}" braucht eine Person.` }, 400);

      /* SI-P6 (1/2): frischer zweiter Faktor. Mit eingerichtetem Faktor gehört ein Code aus der App in den Rumpf
         (`zweifaktor`); in der Auslieferung ist der Faktor Pflicht. Erst danach wird irgendetwas über den Raum
         preisgegeben oder geschrieben. */
      const faktorFrisch = await betreiberFaktorFrisch({ store, k: kZ, sitzung: sB, code: rumpf.zweifaktor });
      if (faktorFrisch.antwort) return faktorFrisch.antwort;

      /* Wiederholschutz erst NACH Anmeldung, Bremse und zweitem Faktor. Codes werden nicht aufbewahrt und kein zweites
         Mal ausgegeben: Eine Wiederholung erfährt nur, dass und wie viele Zugänge entstanden sind. */
      const vorgangZ = vorgangBelegen({ merkmal: merkmalAus(req), weg: pfad, vorgang: rumpf.vorgang, angaben: [ziel, eintraege] });
      if (!vorgangZ.ok) {
        await protokoll("zugaenge", kZ, "abgewiesen", `Wiederholung: ${vorgangZ.grund}`);
        if (vorgangZ.grund !== "fertig") return vorgangAbsage(vorgangZ.grund);
        return antwort({ fehler: `Diese Zugänge wurden schon erzeugt (${vorgangZ.ergebnis.anzahl}). Es ist nichts Zusätzliches entstanden; die Codes erscheinen kein zweites Mal.`,
          grund: "schon_ausgefuehrt", anzahl: vorgangZ.ergebnis.anzahl }, 409);
      }
      try {

      /* Codes gibt es nur für einen eingerichteten Raum, gebunden an die
         Kennung seines Betriebs (erstbefuellung.mjs). */
      const zielGelesen = await bestandLesen(store, ziel);
      const bindungZ = betriebFuerNeuenCode(zielGelesen && zielGelesen.bestand, 0);
      if (bindungZ.grund) return antwort({ fehler: bindungZ.grund }, 409);
      /* WP-I16 Teil 2 (Betreiberentscheidung 2026-11-26, Nr. 3): Dieselbe Pausenschutzregel wie bei der Rollenvergabe
         (betriebsratKontenSperre) und bei Einladungen: Bei aktiver Pause entstehen keine neuen Betriebsrat-Zugänge — auch ohne den
         Schalter, auch bei unlesbarem Pausenstand (fail closed); die ganze Anfrage wird abgewiesen, nichts entsteht.
         Vor Kundenraumschutz und Ersteinrichtungsvermerk, damit eine Abweisung nichts schreibt. */
      {
        const zm = zielGelesen && zielGelesen.bestand && Array.isArray(zielGelesen.bestand.mandanten) ? zielGelesen.bestand.mandanten[bindungZ.betrieb] : null;
        /* Auch ein Code anderer Rolle für eine Betriebsrat-Person ist ein Betriebsrat-Zugang (wirksameRolle: die Person zählt). */
        const brPersonen = new Set((zm && Array.isArray(zm.personen) ? zm.personen : []).filter((p) => p && p.rolle === "betriebsrat").map((p) => String(p.id)));
        const neueBr = eintraege.filter((e) => e.rolle === "betriebsrat" || (e.personId !== null && e.personId !== undefined && brPersonen.has(String(e.personId)))).length;
        if (neueBr && zm && kiBrPauseAktiv(zm.einstellungen && typeof zm.einstellungen === "object" ? zm.einstellungen : null)) {
          await protokoll("zugaenge", kZ, "abgewiesen", `Neue Betriebsrat-Zugänge bei aktiver Pause: ${neueBr}`);
          return antwort({ fehler: "Solange die Intelligence-Funktionen pausiert sind, lassen sich keine Betriebsrat-Zugänge anlegen. "
            + "Die Leitung hebt zuerst die Pause auf." }, 403);
        }
      }
      /* SI-P6 (2/2), Betreiberentscheidung G.2: Für einen BESTEHENDEN Kundenraum legt der Betreiber ohne nachweisbare
         Kundenzustimmung keine neuen Zugänge an — gleich welche Rolle, gleich ob eine Leitung fehlt. Erlaubt ist die
         Ersteinrichtung eines neuen Betriebs (lib/kundenraumschutz.mjs). Dieser Weg legt nie Demozugänge an.
         Kann das nicht geprüft werden, entsteht nichts. */
      let lage;
      try { lage = await raumLage(store, ziel); }
      catch {
        await protokoll("zugaenge", kZ, "fehler", "Raum nicht prüfbar (Kundenraumschutz)");
        return antwort({ fehler: "Der Raum lässt sich gerade nicht prüfen. Bitte später erneut versuchen." }, 503);
      }
      if (!neueZugaengeErlaubt(lage, false)) {
        await protokoll("zugaenge", kZ, "abgewiesen", `Kundenraum: neue Zugänge gesperrt (${lage.art}${lage.grund ? ` · ${lage.grund}` : ""})`);
        return antwort({ fehler: KUNDENRAUM_TEXT, grund: "kundenraum_gesperrt" }, 409);
      }
      if (lage.art === "neu") {
        try { await ersteinrichtungVermerken(store, ziel); }
        catch {
          await protokoll("zugaenge", kZ, "fehler", "Ersteinrichtung nicht vermerkbar");
          return antwort({ fehler: "Der Raum lässt sich gerade nicht einrichten. Bitte später erneut versuchen." }, 503);
        }
      }
      const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
      const grenze = Math.floor(256 / alphabet.length) * alphabet.length; // 234 = 9 × 26, ohne Modulo-Verzerrung
      const block = () => {
        let out = "";
        while (out.length < 4) {
          for (const b of randomBytes(8)) {
            if (b >= grenze) continue;
            out += alphabet[b % alphabet.length];
            if (out.length === 4) break;
          }
        }
        return out;
      };
      const erzeugt = [];
      /* A-3 (lib/erstleitung.mjs): Ein Leitungscode ohne Person für einen Betrieb OHNE Personen, im Fenster der
         Ersteinrichtung, ist ein Erstanmeldecode — nur er legt bei der ersten Anmeldung die Leitungsperson an. */
      const zielMandant = zielGelesen && zielGelesen.bestand && Array.isArray(zielGelesen.bestand.mandanten)
        ? zielGelesen.bestand.mandanten[bindungZ.betrieb] : null;
      /* E-D2: Ist die Erstanmeldung des Betriebs schon festgelegt (Marke) oder hat er Personen, gibt es keinen mehr. */
      const zielEingerichtet = await erstleitungEingerichtet(store, ziel, zielMandant);
      for (const e of eintraege) {
        const code = `${block()}-${block()}-${block()}`;
        const erst = erstleitungAusstellen({ rolle: e.rolle, person: e.personId, demo: false, mandant: zielMandant, lage,
          eingerichtet: zielEingerichtet });
        /* Delta-Review e8b9b93d, Punkt 1 (lib/erstleitung.mjs, Regime-Marke): Mit dem ersten Erstanmeldecode gilt das
           strenge Regime für diesen Betrieb — VOR dem Code, auch für einen vor dieser Änderung angelegten leeren
           Betrieb. Ohne Marke kein Code. */
        if (erst) {
          try { await erstleitungRegimeVermerken(store, ziel, bindungZ.mandantId, { durch: "Erstanmeldecode" }); }
          catch {
            await protokoll("zugaenge", kZ, "fehler", "Erstanmeldung: Regime nicht vermerkbar");
            return antwort({ fehler: "Der Raum lässt sich gerade nicht einrichten. Bitte später erneut versuchen." }, 503);
          }
        }
        /* Ein Schlüssel je Konto: Zwei gleichzeitige Anlagen stören
           einander nicht mehr, und kein ausgelieferter Code geht verloren. */
        vorgangZ.beginnen();
        await kontoSchreiben(store, ablageSchluessel(code), {
          name: e.name || ziel, bestand: ziel,
          rolle: e.rolle, person: e.personId || null,
          betrieb: bindungZ.betrieb, mandantId: bindungZ.mandantId,
          demo: false, gruppe: null, hinweis: null,
          angelegt: new Date().toISOString(), ...erstanmeldefrist(e.rolle),
          ...(erst ? { erstleitung: erstleitungVermerk(bindungZ.mandantId) } : {}) });
        erzeugt.push({ rolle: e.rolle, personId: e.personId || null, code, ...(erst ? { erstanmeldung: true } : {}) });
      }
      await protokoll("einrichten", kennung(req, sB), "erfolg",
        `${erzeugt.length} Zugänge für ${ziel} (${erzeugt.map((z) => z.rolle).join(", ")})`);
      vorgangZ.erledigt({ anzahl: erzeugt.length });
      return antwort({ ok: true, zugaenge: erzeugt });
      } finally { vorgangZ.freigeben(); }
    }

    /* ------------------------ Einen Datenraum löschen ------------------
       Das Löschkonzept: „Gelöscht" heißt gelöscht. Bis hierher nahm die
       Betreiberkonsole einen Betrieb nur aus ihrer Liste; der Datenraum
       mit Personal, Plänen, Sicherungen und Zugangscodes blieb im Speicher
       liegen — unerreichbar, aber vorhanden. Für personenbezogene Daten
       ist das kein Zustand, den man einem Auftragsverarbeitungsvertrag
       vorlegen möchte.

       Vier Sicherungen: nur der Betreiber, nur mit frischer Anmeldung,
       nur nach einer Vorschau und mit der Bestätigung genau dieser
       Vorschau (W14, lib/loeschvorschau.mjs: ein Kundenraum verlangt mehr
       als den Raumnamen). Der eigene Raum lässt sich nicht löschen —
       sonst sägt sich der Betreiber den Ast ab.                        */
    if (pfad === "raum-loeschen-vorschau" && req.method === "GET") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB || sB.rolle !== "betreiber"
        || sB.demo === true || sB.nurSicherung === true || sB.intelligence === true || sB.platzhalter === true || sB.support === true) {
        await protokoll("loeschen", kennung(req, null), "abgewiesen", "Löschvorschau ohne Recht");
        return antwort({ fehler: "Nur für den Betreiber." }, 403);
      }
      if (betreiberPflicht() && sB.zweifaktor !== true) {
        const beendet = await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, sB), beendet ? "abgewiesen" : "warnung",
          beendet ? "Löschvorschau: Pflicht ohne zweiten Faktor" : "Löschvorschau: Pflicht ohne zweiten Faktor (Sitzung nicht beendet)");
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!frisch(sB)) return neuAnmelden();
      const kR = kennung(req, sB);
      const bR = await bremse("zugaenge-lesen", kR);
      if (!bR.frei) { await protokoll("loeschen", kR, "gebremst", bR.grund);
        return zuVielAntwort(bR.wartet); }
      const raum = url.searchParams.get("bestand");
      if (!raum || !/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
        return antwort({ fehler: "Kein gültiger Raumname." }, 400);
      const qaRaumV = qaBetreiberRaum(sB);
      if (qaRaumV && raum !== qaRaumV) {
        await protokoll("loeschen", kR, "abgewiesen", "QA-Raum-Bindung: Löschvorschau verweigert");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      if (raum === sB.bestand)
        return antwort({ fehler: "Der eigene Datenraum lässt sich nicht löschen." }, 400);
      const v = await loeschVorschau(store, raum);
      await protokoll("loeschen", kR, "vorschau", `${raum}: ${v.art}`);
      return antwort(v);
    }

    if (pfad === "raum-loeschen" && req.method === "POST") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB || sB.rolle !== "betreiber"
        || sB.demo === true || sB.nurSicherung === true || sB.intelligence === true || sB.platzhalter === true || sB.support === true) {
        await protokoll("loeschen", kennung(req, null), "abgewiesen", "Raumlöschung ohne Recht");
        return antwort({ fehler: "Nur für den Betreiber." }, 403);
      }
      if (betreiberPflicht() && sB.zweifaktor !== true) {
        const beendet = await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, sB), beendet ? "abgewiesen" : "warnung",
          beendet ? "Raumlöschung: Pflicht ohne zweiten Faktor" : "Raumlöschung: Pflicht ohne zweiten Faktor (Sitzung nicht beendet)");
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!frisch(sB)) return neuAnmelden();
      const kR = kennung(req, sB);
      const bR = await bremse("raum-loeschen", kR);
      if (!bR.frei) { await protokoll("loeschen", kR, "gebremst", bR.grund);
        return zuVielAntwort(bR.wartet); }

      const { bestand: raum, bestaetigung, vorschau } = rumpf;
      if (!raum || typeof raum !== "string" || !/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
        return antwort({ fehler: "Kein gültiger Raumname." }, 400);
      const qaRaumL = qaBetreiberRaum(sB);
      if (qaRaumL && raum !== qaRaumL) {
        await protokoll("loeschen", kR, "abgewiesen", "QA-Raum-Bindung: Raumlöschung verweigert");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const nichtGeloescht = async (grund, status, daten) => {
        await protokoll("loeschen", kR, "abgewiesen", `${raum}: ${grund}`);
        return antwort(daten, status);
      };
      if (typeof bestaetigung !== "string" || !bestaetigung)
        return nichtGeloescht("ohne Bestätigung", 400, { fehler: "Zur Bestätigung die Eingabe aus der Vorschau senden." });
      if (raum === sB.bestand)
        return nichtGeloescht("eigener Raum", 400, { fehler: "Der eigene Datenraum lässt sich nicht löschen." });
      if (typeof vorschau !== "string" || !vorschau)
        return nichtGeloescht("ohne Vorschau", 409, { fehler: "Vor dem Löschen ist die Vorschau nötig. Nichts wurde gelöscht.",
          code: "vorschau_noetig" });

      /* Die eigentliche Arbeit steht in lib/raumloeschung.mjs — dieselbe
         Funktion, die der Löschlauf für abgelaufene Testbetriebe nutzt.
         Was sich nicht löschen ließ, kommt mit Schlüssel und Grund zurück;
         der Kern bleibt dann stehen, damit ein zweiter Versuch ihn findet. */
      /* Unter der Sperre des Raums: Ein Schreiber, der gerade mitten in
         seiner Folge steckt, legte sonst nach dem Löschen wieder Scherben
         und Standvermerke ab — Waisen ohne Kern. Der Löschlauf für
         abgelaufene Testbetriebe (aufraeumen.mjs) geht noch ohne sie. */
      /* Vergleich mit der Vorschau und Löschung unter derselben Sperre — dazwischen schreibt niemand in den Raum. */
      const { v, ergebnis, richtlinie, pilotBestaetigtAm, geloeschteMandanten } = await unterRaumsperre(raum, async () => {
        const v = await loeschVorschau(store, raum);
        const passt = v.stand === vorschau && v.bestaetigung === bestaetigung;
        if (!passt) return { v, ergebnis: null, richtlinie: null, pilotBestaetigtAm: null };
        /* L-10 / L-01 (#30): Symmetrisch zu POST /api/loeschlauf — bei hinterlegter Pilot-Richtlinie fail-closed prüfen,
           mit serverseitiger bestaetigtAm-Vergabe und mandantenweiser Zuordnung für Mehr-Betriebs-Räume. */
        if (v.s9Hinweis && v.s9Hinweis.nichtLesbar > 0) {
          return { v, ergebnis: null, pilotBestaetigtAm: null, richtlinie: { status: 503, code: "VERTRAG_UNGUELTIG",
            grund: "Vertragsrichtlinie nicht lesbar" } };
        }
        /** @type {Map<string, any>} */
        const mandantMap = new Map();
        let kernLesbar = null;
        try {
          kernLesbar = await bestandKernLesenStreng(store, raum);
        } catch {
          return { v, ergebnis: null, pilotBestaetigtAm: null, richtlinie: { status: 503, code: "VERTRAG_UNGUELTIG",
            grund: "Bestandskern für Pilot-Richtlinie nicht lesbar" } };
        }
        const kernMandanten = kernLesbar && kernLesbar.bestand && Array.isArray(kernLesbar.bestand.mandanten)
          ? kernLesbar.bestand.mandanten : [];
        for (const m of kernMandanten) {
          if (!m || typeof m !== "object") continue;
          const mid = typeof m.id === "string" ? m.id : (typeof m.id === "number" && Number.isFinite(m.id) ? String(m.id) : "");
          if (mid) mandantMap.set(mid, m);
        }
        for (const vt of (v.s9Hinweis && Array.isArray(v.s9Hinweis.vertraege) ? v.s9Hinweis.vertraege : [])) {
          if (vt && typeof vt.mandantId === "string" && vt.mandantId && !mandantMap.has(vt.mandantId)) {
            mandantMap.set(vt.mandantId, null);
          }
        }
        const serverBestaetigtAm = new Date().toISOString();
        let richtlinieGeprueftAm = null;
        const jeMandantRoh = rumpf.pilotFreigabeJeMandant;
        const hatJeMandant = Object.prototype.hasOwnProperty.call(rumpf, "pilotFreigabeJeMandant")
          && jeMandantRoh !== undefined && jeMandantRoh !== null;
        const istJeMandantMap = hatJeMandant && typeof jeMandantRoh === "object" && !Array.isArray(jeMandantRoh);
        const freigabeFuerMandant = (mandantId) => {
          if (hatJeMandant) {
            if (!istJeMandantMap) return jeMandantRoh;
            if (Object.prototype.hasOwnProperty.call(jeMandantRoh, mandantId)) return jeMandantRoh[mandantId];
          }
          const pf = rumpf.pilotFreigabe;
          if (Array.isArray(pf)) {
            return pf.find((e) => e && typeof e === "object" && !Array.isArray(e) && e.mandantId === mandantId);
          }
          if (pf && typeof pf === "object") {
            const hatDirektFeld = Object.prototype.hasOwnProperty.call(pf, "berechtigtePersonId")
              || Object.prototype.hasOwnProperty.call(pf, "primaerKanal")
              || Object.prototype.hasOwnProperty.call(pf, "bestaetigungsKanal")
              || Object.prototype.hasOwnProperty.call(pf, "bestaetigungsRef");
            if (!hatDirektFeld && Object.prototype.hasOwnProperty.call(pf, mandantId)) {
              return pf[mandantId];
            }
          }
          return pf;
        };
        for (const mandantId of [...mandantMap.keys()].sort()) {
          const prR = await pilotRichtlinieLesen(store, raum, mandantId, mandantMap.get(mandantId));
          if (prR && prR.fehler) {
            return { v, ergebnis: null, pilotBestaetigtAm: null, richtlinie: { status: 503, code: "VERTRAG_UNGUELTIG",
              grund: `Vertragsrichtlinie nicht lesbar (${prR.grund})` } };
          }
          if (prR && prR.profil) {
            richtlinieGeprueftAm = serverBestaetigtAm;
            const rohAntrag = freigabeFuerMandant(mandantId);
            const antragR = rohAntrag === undefined || rohAntrag === null
              ? { bestaetigtAm: serverBestaetigtAm }
              : (typeof rohAntrag === "object" && !Array.isArray(rohAntrag)
                ? { ...rohAntrag, bestaetigtAm: serverBestaetigtAm }
                : rohAntrag);
            const frR = loeschfreigabePruefen(prR.profil, antragR);
            if (!frR.ok || frR.mandantId !== mandantId) {
              const codeR = !frR.ok ? (frR.code || "RICHTLINIE_ABGEWIESEN") : "MANDANT_ABWEICHUNG";
              return {
                v,
                ergebnis: null,
                pilotBestaetigtAm: null,
                richtlinie: {
                  status: 403,
                  code: codeR,
                  mandantId,
                  hinweise: !frR.ok ? [...frR.fehler] : ["Kontaktprofil passt nicht zu diesem Betrieb."],
                  grund: `Pilot-Richtlinie (${mandantId}): ${codeR}`.slice(0, 300),
                },
              };
            }
          }
        }
        return { v, richtlinie: null, pilotBestaetigtAm: richtlinieGeprueftAm, geloeschteMandanten: [...mandantMap.keys()].sort(), ergebnis: await raumLoeschen(store, sitzungen(), raum, {
          kiBereinigen: (r) => kiRaumBereinigen(getStore({ name: "centric-ki-lauf", consistency: "strong" }), r),
        }) };
      }).catch(async (e) => { await protokoll("loeschen", kR, "fehler", `${raum}: abgebrochen`); throw e; });
      if (v.stand !== vorschau)
        return nichtGeloescht("Vorschau veraltet", 409, { code: "vorschau_veraltet",
          fehler: "Der Datenraum hat sich seit der Vorschau geändert. Nichts wurde gelöscht — bitte die Vorschau neu ansehen." });
      if (richtlinie) {
        if (richtlinie.status === 503) {
          await protokoll("loeschen", kR, "fehler", `${raum}: ${richtlinie.grund}`);
          return antwort({ fehler: "Die Vertragsrichtlinie konnte nicht geprüft werden. Nichts gelöscht.", code: richtlinie.code }, 503);
        }
        return nichtGeloescht(richtlinie.grund, richtlinie.status, {
          fehler: "Die Löschfreigabe erfüllt die hinterlegte Pilot-Richtlinie nicht.",
          code: richtlinie.code,
          hinweise: richtlinie.hinweise,
        });
      }
      if (!ergebnis)
        return nichtGeloescht(`falsche Bestätigung (${v.art})`, 400, { fehler: v.echterKundenraum
          ? `Das ist ein echter Kundenraum. Nichts wurde gelöscht. Zur Bestätigung „${v.bestaetigung}“ eingeben.`
          : `Zur Bestätigung „${v.bestaetigung}“ eingeben.` });
      if (!ergebnis.vollstaendig) {
        await protokoll("loeschen", kR, "fehler",
          `${raum}: ${v.art}, ${ergebnis.fehler.length} Fehler, ${ergebnis.geloescht} Einträge`);
        return antwort({ fehler: "Der Datenraum wurde nicht vollständig gelöscht.",
          text: "Bitte noch einmal versuchen. Was liegen blieb, steht in der Antwort.",
          raum, geloescht: ergebnis.geloescht, offen: ergebnis.fehler }, 500);
      }
      if (vertragsdatenAn() && Array.isArray(geloeschteMandanten) && geloeschteMandanten.length > 0) {
        try {
          await unterRaumsperre("betreiber:vertrag", () => unterRaumsperre("betreiber:s9", async () => {
            const durchS9 = `betreiber-${betreiberZweifaktorId(String(sB.konto || "")).slice(0, 12)}`;
            for (const mid of geloeschteMandanten) {
              try {
                const vrS9 = await vertragLesen(store, raum, mid, { mitAnker: true });
                if (!vrS9 || vrS9.ok !== true || !vrS9.vertrag || vrS9.verankert !== true) continue;
                const vidS9 = kuendigungsVorgangId(vrS9.vertrag);
                const ankS9 = Array.isArray(vrS9.vertrag.historie) ? vrS9.vertrag.historie.at(-1)?.hash : null;
                if (!vidS9 || !ankS9) continue;
                const s9Stand = await s9LesenVerankert(store, raum, mid, { mitAnker: true });
                if (!s9Stand || s9Stand.ok !== true || !s9Stand.ledger) continue;
                const vorg = s9Stand.ledger.eintraege.filter((e) => e.vorgangId === vidS9 && e.anker === ankS9);
                if (vorg.length === 0 || vorg[vorg.length - 1].art !== "genehmigung") continue;
                await s9NachweisAusLoeschbuchErfassen(store, {
                  raum, mandantId: mid, vorgangId: vidS9, anker: ankS9, durch: durchS9, ankerOpt: { mitAnker: true },
                });
              } catch { /* nicht-fatal; manuell über POST /api/s9-nachweis-erfassen nachholbar */ }
            }
          }));
        } catch { /* nicht-fatal; manuell über POST /api/s9-nachweis-erfassen nachholbar */ }
      }
      await protokoll("loeschen", kR, "erfolg",
        `${raum}: ${v.art}, ${ergebnis.geloescht} Einträge${pilotBestaetigtAm ? ` [bestätigtAm=${pilotBestaetigtAm}]` : ""}`);
      return antwort({ ok: true, raum, geloescht: ergebnis.geloescht,
        ...(pilotBestaetigtAm ? { bestaetigtAm: pilotBestaetigtAm } : {}) });
    }

    /* ------------------ Die Zugänge eines Raums einsehen --------------
       Dieselbe Übersicht wie /einrichten/uebersicht, nur über die andere
       Tür: Betreibersitzung statt Verwalterschlüssel. Die Konsole konnte
       Demozugänge zurückziehen und Testbetriebe löschen, aber nicht sehen,
       welche Konten es in einem Raum gibt — den überzähligen Betreibercode
       fand sie deshalb nicht. Ohne Codes, ohne Prüfsummen; der eigene
       Zugang ist markiert, damit die Konsole ihn nicht zum Sperren anbietet. */
    if (pfad === "zugaenge-uebersicht" && req.method === "GET") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB) return antwort({ fehler: "Nicht angemeldet." }, 401);
      if (sB.rolle !== "betreiber"
        || sB.demo === true || sB.nurSicherung === true || sB.intelligence === true || sB.platzhalter === true || sB.support === true) {
        await protokoll("zugaenge", kennung(req, sB), "abgewiesen", "Übersicht ohne Recht");
        return antwort({ fehler: "Nur für den Betreiber." }, 403);
      }
      if (betreiberPflicht() && sB.zweifaktor !== true) {
        const beendet = await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, sB), beendet ? "abgewiesen" : "warnung",
          beendet ? "Zugänge-Übersicht: Pflicht ohne zweiten Faktor" : "Zugänge-Übersicht: Pflicht ohne zweiten Faktor (Sitzung nicht beendet)");
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      const kU = kennung(req, sB);
      const bU = await bremse("zugaenge-lesen", kU);
      if (!bU.frei) { await protokoll("zugaenge", kU, "gebremst", bU.grund);
        return zuVielAntwort(bU.wartet); }
      const raum = url.searchParams.get("bestand") || sB.bestand;
      if (!raum || typeof raum !== "string" || !/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(raum))
        return antwort({ fehler: "Kein gültiger Raumname." }, 400);
      const qaRaumU = qaBetreiberRaum(sB);
      if (qaRaumU && raum !== qaRaumU) {
        await protokoll("zugaenge", kU, "abgewiesen", "QA-Raum-Bindung: Übersicht verweigert");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      return antwort(await raumUebersicht(store, raum, { eigen: sB.konto || null }));
    }

    /* ------ B3-2: gemeinsame Zugangscodes des eigenen Betriebs (Leitung, nur lesend) ------
       Betreiberentscheidung 04.12.2026 11:00 Nr. 4 (lib/b3-assistent.mjs). Nur die Leitung als Person (kein Demo-,
       Platzhalter- oder personenloser Zugang), nur der eigene Betrieb. Antwort: je Code gekürzte Kennung, Rolle, Art
       (ohne Person / Platzhalter), seit (Tag); dazu die Übergangsfrist (Tag, fällig ab). Ändert nichts — sperren,
       einladen, Person anlegen bleiben die bestehenden, bewussten Wege der Leitung. */
    if (pfad === "zugaenge-gemeinsam" && req.method === "GET") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB) return antwort({ fehler: "Nicht angemeldet." }, 401);
      if (sB.rolle !== "leitung" || sB.demo === true || sB.platzhalter === true || sB.person === null || sB.person === undefined || sB.person === ""
        || (await rolleDerPerson(store, sB)) !== "leitung") {
        await protokoll("zugaenge", kennung(req, sB), "abgewiesen", "Gemeinsame Codes ohne Recht");
        return antwort({ fehler: "Nur für die Leitung mit persönlichem Zugang." }, 403);
      }
      const bG = await bremse("bestandlesen", kennung(req, sB));
      if (!bG.frei) return zuVielAntwort(bG.wartet);
      /* Kein .catch: Ein unlesbarer Bestand ist ein Fehler (→ 503), kein leerer Betrieb. */
      const gelesenG = await bestandLesen(store, sB.bestand);
      const ortG = gelesenG && gelesenG.bestand ? eigenerBetrieb(gelesenG.bestand, sB) : null;
      if (!ortG) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugG = await vertragsZugriffSperre(store, sB, ortG.betrieb.id, kennung(req, sB), null, "zugaenge-gemeinsam", antwort, { zweck: "lesen" });
      if (!zugG.erlaubt) return zugG.antwort;
      const kontenG = await alleKonten(store);
      /* W198 (F32, Inventur-Hilfe): nur mit CENTRIC_BR_GELTUNG_SERVER die Betriebsratscodes ohne Person mit ihrer Einräumung. */
      const gebundenG = gebundeneKonten(kontenG, gelesenG.bestand);
      return antwort({ ok: true, ...gemeinsameZugaenge(gebundenG, sB.bestand, ortG, Date.now()),
        ...(brGeltungServerAn() ? { brGeltung: brZugangsInventur(gebundenG, sB.bestand, ortG, Date.now()) } : {}),
        /* W213 (N-04): Inventur der Geltungsbereiche mit Vorher-/Nachher-Vergleich, nur mit dem Vorbereitungsschalter; lesend. */
        ...(brZustaendigkeitVorbereitungAn() ? { vertretung: vertretungInventur(gebundenG, sB.bestand, ortG, Date.now()) } : {}),
        /* E7W-LISTE: nur ein Kennzeichen für die Oberfläche (Liste der Benennungen, POST /api/vertretung/liste); Inhalt und Rechte beim Weg. */
        ...(vertretungswegAn() ? { vertretungListe: true } : {}) });
    }

    /* ------ W213 (N-04 b): Die Kundenleitung legt die Zuständigkeit eines Betriebsratszugangs ohne Person VOR der Aktivierung fest ------
       Nur mit CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG (sonst 404). Wie der Weg unten nur die Leitung persönlich (org.edit), frisch angemeldet, nur der
       eigene Betrieb, nur ein wirksamer BR-Code ohne Person. Gespeichert wird allein `zustaendigkeitVorbereitet`: die Einräumung der Anmeldung
       (gruppe/einheit), die Sicht und alle Rechte bleiben; Sitzungen laufen weiter. Wert: eine Einheit des Betriebs, „ALLE“ oder null (entfernen).
       Keine Erweiterung durch Personenbindung oder fehlende Einheit; ohne Festlegung bleibt der Zugang „keine“. Protokoll: alt → neu. */
    if (pfad === "zugang-br-zustaendigkeit" && req.method === "POST") {
      if (!brZustaendigkeitVorbereitungAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const lZ = await arbeitssitzungLesen(req, { store });
      const aZ = await ungueltigesMerkmal(req, lZ);
      if (aZ) return aZ;
      const sZ = lZ.sitzung;
      if (!sZ) return antwort({ fehler: "Nicht angemeldet." }, 401);
      if (sZ.rolle !== "leitung" || !darf(sZ.rolle, "org.edit") || sZ.demo === true || sZ.platzhalter === true || sZ.nurSicherung
        || sZ.person === null || sZ.person === undefined || sZ.person === "" || (await rolleDerPerson(store, sZ)) !== "leitung") {
        await protokoll("zugaenge", kennung(req, sZ), "abgewiesen", `Zuständigkeit Betriebsrat-Zugang ohne Recht (${sZ.rolle})`);
        return antwort({ fehler: "Die Zuständigkeit eines Betriebsratszugangs legt nur die Leitung persönlich fest." }, 403);
      }
      if (!frisch(sZ)) return neuAnmelden();
      const kZ = kennung(req, sZ);
      const bZ = await bremse("zugang-sperren", kennungBetrieb(sZ));
      if (!bZ.frei) { await protokoll("zugaenge", kZ, "gebremst", bZ.grund); return zuVielAntwort(bZ.wartet); }
      const { kennung: kurzZ, einheit: wertZ } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (typeof kurzZ !== "string" || !/^[0-9a-f]{8}$/i.test(kurzZ)) return antwort({ fehler: "Keine gültige Kennung (acht Zeichen)." }, 400);
      const gelesenZ = await bestandLesen(store, sZ.bestand);
      const ortZ = gelesenZ && gelesenZ.bestand ? eigenerBetrieb(gelesenZ.bestand, sZ) : null;
      if (!ortZ) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugZ = await vertragsZugriffSperre(store, sZ, ortZ.betrieb.id, kZ, null, "zugang-br-zustaendigkeit", antwort, { zweck: "schreiben" });
      if (!zugZ.erlaubt) return zugZ.antwort;
      const neuZ = wertZ === null ? null : brEinheitWert(wertZ, ortZ.betrieb);
      if (wertZ !== null && neuZ === null) return antwort({ fehler: "Bitte eine Einheit des Betriebs oder „Alle Einheiten“ wählen.", code: BR_EINHEIT_UNGUELTIG }, 400);
      const zielZ = brZielFinden(brKontenGebunden(await alleKonten(store), gelesenZ.bestand), sZ.bestand, ortZ, kurzZ, Date.now());
      if (!zielZ) return antwort({ fehler: "Kein Betriebsratszugang ohne Person mit dieser Kennung im eigenen Betrieb." }, 404);
      /** @type {any} */ let vorherZ = brVorbereiteteEinheit(zielZ.konto);
      let gueltigZ = false;
      await kontoAendern(store, zielZ.schluessel, (f) => {
        const basis = f || zielZ.konto;
        if (!basis || basis.gesperrt || basis.rolle !== "betriebsrat" || !(basis.person === null || basis.person === undefined || basis.person === ""))
          return f || basis;
        gueltigZ = true;
        vorherZ = brVorbereiteteEinheit(basis);
        return brVorbereitungSetzen(basis, neuZ, { am: new Date().toISOString(), durch: sZ.name });
      });
      if (!gueltigZ) return antwort({ fehler: "Kein Betriebsratszugang ohne Person mit dieser Kennung im eigenen Betrieb." }, 404);
      await protokoll("zugaenge", kZ, "erfolg", `Zuständigkeit Betriebsrat-Zugang …${kurzZ.toLowerCase()} (vorbereitet): ${vorherZ ?? "keine"} → ${neuZ ?? "entfernt"}`);
      return antwort({ ok: true, kennung: kurzZ.toLowerCase(), einheit: neuZ, vorher: vorherZ ?? null });
    }

    /* ------ W198 (F32): Die Leitung legt den Geltungsbereich eines Betriebsratszugangs ohne Person fest ------
       Nur mit CENTRIC_BR_GELTUNG_SERVER (sonst 404, wie bisher: Einheit oder „ALLE“ nur über den Verwalter). Nur die Leitung
       persönlich (org.edit; kein Demo-, Platzhalter- oder personenloser Zugang), frisch angemeldet, nur der eigene Betrieb,
       nur ein wirksamer BR-Code ohne Person (lib/br-einheit.mjs). Wert: eine Einheit des Betriebs oder „ALLE“. Bei aktiver
       Pause der Intelligence-Funktionen gesperrt wie Anlegen und Sperren von BR-Zugängen. Merge-sicher (kontoAendern);
       laufende Sitzungen des Codes enden, die neue Einräumung gilt ab der nächsten Anmeldung. Protokoll: alt → neu. */
    if (pfad === "zugang-br-einheit" && req.method === "POST") {
      if (!brGeltungServerAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const lE = await arbeitssitzungLesen(req, { store });
      const aE = await ungueltigesMerkmal(req, lE);
      if (aE) return aE;
      const sE = lE.sitzung;
      if (!sE) return antwort({ fehler: "Nicht angemeldet." }, 401);
      if (sE.rolle !== "leitung" || !darf(sE.rolle, "org.edit") || sE.demo === true || sE.platzhalter === true || sE.nurSicherung
        || sE.person === null || sE.person === undefined || sE.person === "" || (await rolleDerPerson(store, sE)) !== "leitung") {
        await protokoll("zugaenge", kennung(req, sE), "abgewiesen", `Geltungsbereich Betriebsrat-Zugang ohne Recht (${sE.rolle})`);
        return antwort({ fehler: "Den Geltungsbereich eines Betriebsratszugangs legt nur die Leitung persönlich fest." }, 403);
      }
      if (!frisch(sE)) return neuAnmelden();
      const kE = kennung(req, sE);
      const bE = await bremse("zugang-sperren", kennungBetrieb(sE));
      if (!bE.frei) { await protokoll("zugaenge", kE, "gebremst", bE.grund); return zuVielAntwort(bE.wartet); }
      const { kennung: kurzE, einheit: wertE } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (typeof kurzE !== "string" || !/^[0-9a-f]{8}$/i.test(kurzE)) return antwort({ fehler: "Keine gültige Kennung (acht Zeichen)." }, 400);
      /* Kein .catch: Ein unlesbarer Bestand ist ein Fehler (→ 503), kein leerer Betrieb. */
      const gelesenE = await bestandLesen(store, sE.bestand);
      const ortE = gelesenE && gelesenE.bestand ? eigenerBetrieb(gelesenE.bestand, sE) : null;
      if (!ortE) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugE = await vertragsZugriffSperre(store, sE, ortE.betrieb.id, kE, null, "zugang-br-einheit", antwort, { zweck: "schreiben" });
      if (!zugE.erlaubt) return zugE.antwort;
      const neuE = brEinheitWert(wertE, ortE.betrieb);
      if (neuE === null) return antwort({ fehler: "Bitte eine Einheit des Betriebs oder „Alle Einheiten“ wählen.", code: BR_EINHEIT_UNGUELTIG }, 400);
      const einstE = ortE.betrieb && typeof ortE.betrieb.einstellungen === "object" ? ortE.betrieb.einstellungen : null;
      if (kiBrPauseAktiv(einstE)) {
        await protokoll("zugaenge", kE, "abgewiesen", "Geltungsbereich Betriebsrat-Zugang bei aktiver Pause");
        return antwort({ fehler: "Solange die Intelligence-Funktionen pausiert sind, lassen sich Betriebsrat-Zugänge nicht umstellen." }, 403);
      }
      const zielE = brZielFinden(brKontenGebunden(await alleKonten(store), gelesenE.bestand), sE.bestand, ortE, kurzE, Date.now());
      if (!zielE) return antwort({ fehler: "Kein Betriebsratszugang ohne Person mit dieser Kennung im eigenen Betrieb." }, 404);
      /** @type {any} */ let vorherE = brKontoEinheit(zielE.konto);
      let gueltigE = false;
      await kontoAendern(store, zielE.schluessel, (f) => {
        const basis = f || zielE.konto;
        if (!basis || basis.gesperrt || basis.rolle !== "betriebsrat" || !(basis.person === null || basis.person === undefined || basis.person === ""))
          return f || basis;
        gueltigE = true;
        vorherE = brKontoEinheit(basis);
        return brEinheitSetzen(basis, neuE, { am: new Date().toISOString(), durch: sE.name });
      });
      if (!gueltigE) return antwort({ fehler: "Kein Betriebsratszugang ohne Person mit dieser Kennung im eigenen Betrieb." }, 404);
      let beendetE = 0;
      try { beendetE = (await sitzungenBeendenWenn((sit) => sit.bestand === sE.bestand && sit.konto === zielE.schluessel)).beendet; }
      catch { /* Sitzungen laufen ohnehin nach spätestens zwölf Stunden ab */ }
      const vorherText = vorherE === null || vorherE === undefined || vorherE === "" ? null : String(vorherE);
      await protokoll("zugaenge", kE, "erfolg", `Geltungsbereich Betriebsrat-Zugang …${kurzE.toLowerCase()}: ${vorherText ?? "keine"} → ${neuE}`);
      return antwort({ ok: true, kennung: kurzE.toLowerCase(), einheit: neuE, vorher: vorherText, beendet: beendetE });
    }

    /* ------------------------ Einen Zugang sperren -------------------- */
    /* Bis hierher gab es drei Stellen, die Zugänge anlegen, und keine, die
       einen zurückzieht. Wer den Betrieb verließ, behielt seinen Code —
       und mit ihm den Plan. Für personenbezogene Daten ist das kein
       Schönheitsfehler, sondern ein fehlendes Löschkonzept.

       Gesperrt wird über den Code selbst oder über seine Prüfsumme. Der
       Eintrag bleibt als Grabstein stehen: So kann derselbe Code nicht
       durch Zufall ein zweites Mal vergeben werden. */
    if (pfad === "zugang-sperren" && req.method === "POST") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      /* Eine Sitzung aus /api/demo (öffentlich, ohne Code) sperrt nichts: Sonst könnte jeder Besucher die übrigen Demozugänge zurückziehen. */
      const darfSperren = sB && !sB.demo && sB.nurSicherung !== true && sB.intelligence !== true
        && sB.platzhalter !== true && sB.support !== true
        && (sB.rolle === "betreiber" || (sB.rolle === "leitung" && (await rolleDerPerson(store, sB)) === "leitung"));
      if (!darfSperren) {
        await protokoll("zugaenge", kennung(req, null), "abgewiesen", "Sperrung ohne Recht");
        return antwort({ fehler: "Nur die Organisationsleitung darf Zugänge zurückziehen." }, 403);
      }
      if (sB.rolle === "betreiber" && betreiberPflicht() && sB.zweifaktor !== true) {
        const beendet = await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kennung(req, sB), beendet ? "abgewiesen" : "warnung",
          beendet ? "Zugang sperren: Pflicht ohne zweiten Faktor" : "Zugang sperren: Pflicht ohne zweiten Faktor (Sitzung nicht beendet)");
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!frisch(sB)) return neuAnmelden();
      const kS = kennung(req, sB);
      /* R-A2-1 (Bewertung ABN-A2 §3.5, X-Z aus PR #277): Die Leitung zählt gegen `zugang-sperren` je BETRIEB — dieselben
         Zahlen wie `zugaenge`, aber ohne dessen installationsweite Gesamtgrenze. Vorher konnten Leitungen aus ≥ 4
         Betrieben diese Grenze füllen und damit das Zurückziehen eines verlorenen Zugangs überall verhindern. Gezählt
         wird weiter erst nach Rolle und frischer Anmeldung. Der Betreiber bleibt bei `zugaenge` (mit Gesamtgrenze). */
      const bS = sB.rolle === "betreiber" ? await bremse("zugaenge", kS) : await bremse("zugang-sperren", kennungBetrieb(sB));
      if (!bS.frei) { await protokoll("zugaenge", kS, "gebremst", bS.grund);
        return zuVielAntwort(bS.wartet); }

      const { code, pruefsumme, id, kennung: kurz, alleDesBetriebs, einladung } = rumpf;
      /* Eigener Zugang (Betreiberentscheidung 12.12.2026, lib/eigensperre.mjs): nur die Leitung und nur mit genau `true`. */
      const eigenenSperren = sB.rolle === "leitung" && rumpf.eigenenSperren === true;
      /* Der Zugang, der beim Einlösen dieser Einladung entstand — auch wenn sein Code nie ankam (verlorene Antwort). */
      const einladungGueltig = typeof einladung === "string" && /^[A-Za-z0-9_-]{16,48}$/.test(einladung);
      const kurzGueltig = !!kurz && /^[0-9a-f]{8}$/i.test(String(kurz));
      /* Ob etwas angegeben wurde, entscheidet die Eingabe — nicht, ob es
         gefunden wurde. Sonst verriete die Antwort, ob eine Kennung existiert. */
      if (!code && !pruefsumme && !id && !kurzGueltig && !alleDesBetriebs && !einladungGueltig && !eigenenSperren)
        return antwort({ fehler: "Kein Zugang angegeben." }, 400);
      /* Die Leitung sperrt je Raum nacheinander: Zwei gleichzeitige Sperrungen zweier Leitungen dürfen nicht beide vom
         Zugang der jeweils anderen ausgehen. Der Betreiber (der Wiederherstellungsweg) braucht die Reihe nicht. */
      const sperrLauf = async () => {
      /* Erst jetzt, in der Reihe: Gilt die Sitzung noch? Wer inzwischen selbst gesperrt wurde, sperrt niemanden mehr. */
      if (sB.rolle !== "betreiber" && !(await arbeitssitzungLesen(req, { store })).sitzung)
        return antwort({ fehler: "Nicht angemeldet." }, 401);
      const konten = await alleKonten(store);
      const ziele = [];

      /* Die Leitung handelt für ihren Betrieb, nicht für den Raum. Bis
         Oktober 2026 genügte derselbe Raum: In einem Raum mit mehreren
         Betrieben sperrte die Leitung von A mit „alle des Betriebs" auch die
         Zugänge von B und beendete deren Sitzungen, einzeln ebenso. Ein Code
         gehört zum Betrieb nach der Regel der Anmeldung (W243, codeBindung):
         über seine Kennung, solange der Betrieb seit der Bindung nicht
         entfernt wurde; ohne Kennung nur bei genau einem Betrieb an Stelle 0
         und unveränderter Liste. Nicht Zuordenbares sperrt allein der
         Betreiber. Betreibercodes gehören keinem Betrieb. Der Betreiber
         sperrt weiter raumweit. */
      let eigenerOrt = null;
      let eigenerBestand = null;
      if (sB.rolle !== "betreiber") {
        /* Kein .catch: Ein unlesbarer Bestand ist ein Fehler (→ 503), kein leerer Betrieb. */
        const gelesenS = await bestandLesen(store, sB.bestand);
        eigenerBestand = gelesenS && gelesenS.bestand ? gelesenS.bestand : null;
        eigenerOrt = eigenerBestand ? eigenerBetrieb(eigenerBestand, sB) : null;
        if (eigenerOrt) {
          const zugSp = await vertragsZugriffSperre(store, sB, eigenerOrt.betrieb.id, kS, null, "zugang-sperren", antwort, { zweck: "schreiben" });
          if (!zugSp.erlaubt) return zugSp.antwort;
        }
      }
      const imEigenenBetrieb = (k) => {
        if (!k || k.bestand !== sB.bestand) return false;
        if (sB.rolle === "betreiber") return true;
        if (!eigenerOrt || !codeBindung(eigenerBestand, k).ok) return false;
        return imBetrieb(k, sB.bestand, eigenerOrt);
      };

      /* Beide Schlüssel — ein Konto kann noch unter dem alten liegen. */
      if (code) { ziele.push(ablageSchluessel(code)); ziele.push(altHash(code)); }
      if (pruefsumme) ziele.push(String(pruefsumme));
      /* Die öffentliche Demo-Kennung aus /api/demos. Bis hierher ließ sich
         ein Demozugang nur über seinen Code zurückziehen — den kennt nach
         dem Anlegen niemand mehr, er steht nur einmal auf dem Bildschirm.
         Die Konsole sieht dieselbe Liste wie die Startseite und zieht
         damit genau den einen Eintrag zurück, der zu viel ist. */
      if (id) {
        for (const [h, k] of Object.entries(konten))
          if (k && k.demo && k.id === String(id)) ziele.push(h);
      }
      /* Die gekürzte Kennung aus /einrichten/uebersicht — die letzten acht
         Zeichen der Prüfsumme, wie bei den Verwalterkonten. Nur genau acht
         Hexzeichen; ein leerer oder kürzerer Wert träfe sonst alles. */
      /* Der eigene Zugang samt Nachfolger (`ersetztDurch`: umgeschlüsselt, die Sitzung trägt noch den alten). */
      const eigeneKette = new Set(sB.konto ? [sB.konto, ...kettenHuelle(konten, [sB.konto])] : []);
      if (eigenenSperren && sB.konto) ziele.push(sB.konto);
      if (einladungGueltig) {
        for (const [h, k] of Object.entries(konten))
          if (k && k.bestand === sB.bestand && k.einladung && k.einladung.id === einladung) ziele.push(h);
      }
      if (kurzGueltig) {
        const ende = String(kurz).toLowerCase();
        /* Nicht den eigenen. Die Konsole bietet ihn nicht an, aber die
           Kennung steht in derselben Liste wie alle anderen — ein Tippfehler
           darf nicht die Sitzung beenden, aus der man gerade sperrt. Für die
           Leitung prüft das die gemeinsame Stelle unten. */
        if (sB.rolle === "betreiber" && sB.konto && String(sB.konto).endsWith(ende))
          return antwort({ fehler: "Der eigene Zugang lässt sich nicht sperren. "
            + "Sonst steht am Ende niemand mehr bereit." }, 400);
        for (const h of Object.keys(konten)) if (h.endsWith(ende)) ziele.push(h);
      }
      /* Notausgang: alle Zugänge eines Betriebs auf einmal. Gedacht für den
         Fall, dass Codes in falsche Hände geraten sind. Der eigene Zugang
         bleibt bestehen, sonst sperrt man sich selbst aus. */
      if (alleDesBetriebs) {
        for (const [h, k] of Object.entries(konten)) {
          if (k && k.bestand === sB.bestand && k.rolle !== "betreiber" && !eigeneKette.has(h)
            && ![...kettenHuelle(konten, [h])].some((x) => eigeneKette.has(x))) ziele.push(h);
        }
      }

      /* Nur, was zum eigenen Betrieb gehört (der Betreiber: alles). Fremdes
         fällt still heraus — die Antwort gleicht der für eine unbekannte
         Kennung. */
      const erlaubt = [...new Set(ziele)].filter((h) => {
        const k = konten[h];
        if (!k) return false;
        if (sB.rolle === "betreiber") return true;
        return imEigenenBetrieb(k);
      });
      /* Eigene Aussperrung: nur bewusst, und nur, wenn nachweislich ein anderer nutzbarer Leitungszugang bleibt — geprüft
         vor jeder Wirkung, für jeden Weg hierher (eigener Code, Prüfsumme, Kennung, Einladung). */
      const gesperrtWuerden = [...erlaubt, ...kettenHuelle(konten, erlaubt)];
      const eigenerBetroffen = sB.rolle !== "betreiber" && gesperrtWuerden.some((h) => eigeneKette.has(h));
      if (eigenenSperren && !eigenerBetroffen)
        return antwort({ fehler: "Hier gibt es keinen eigenen Zugangscode zu sperren.",
          text: "Diese Sitzung stammt nicht aus einem Zugangscode dieses Betriebs. Es wurde nichts gesperrt." }, 409);
      if (eigenerBetroffen) {
        if (!eigenenSperren) {
          await protokoll("zugaenge", kS, "abgewiesen", "Eigener Zugang ohne Bestätigung");
          return antwort({ fehler: "Der eigene Zugang lässt sich nicht nebenbei sperren.",
            text: "Das ist dein eigener Zugang. Ihn sperrst du nur bewusst unter „Eigenen Zugang sperren“. Es wurde nichts gesperrt.",
            bestaetigung: "eigener-zugang" }, 400);
        }
        let bleibt;
        try {
          bleibt = await anderesLeitungszugangBleibt(store, { raum: sB.bestand, bestand: eigenerBestand, ort: eigenerOrt,
            ohne: new Set([...gesperrtWuerden, ...eigeneKette]), eigenePerson: sB.person });
        } catch {
          return antwort({ fehler: "Gerade nicht prüfbar. Es wurde nichts gesperrt.", text: "Bitte später erneut versuchen." }, 503);
        }
        if (!bleibt) {
          await protokoll("zugaenge", kS, "abgewiesen", "Eigener Zugang: kein anderer nutzbarer Leitungszugang");
          return antwort({ fehler: "Dein Zugang bleibt bestehen: Es gibt keinen anderen nutzbaren Leitungszugang.",
            text: "Dein Zugang bleibt bestehen, sonst käme niemand mehr in die Verwaltung. Zuerst braucht eine zweite Leitung "
              + "einen persönlichen Zugang und muss sich einmal damit angemeldet haben. Es wurde nichts gesperrt.",
            grund: "kein-anderer-zugang" }, 409);
        }
      }
      /* WP-I16: Bei aktiver Pause der Intelligence-Funktionen lassen sich Betriebsrat-Zugänge nicht zurückziehen — auch nicht
         über „alle des Betriebs“ (dann die ganze Anfrage, nichts wird gesperrt). Wie die Rollenvergabe
         (betriebsratKontenSperre): unabhängig vom Betreiberschalter; ein nicht lesbarer Bestand oder Pausenstand zählt als
         pausiert (fail closed). Im Protokoll steht nur die Zahl. */
      /** Sicherheitssperre des Betreibers (Nr. 1 und Nachtrag, Invarianten S1–S8 in docs/acc45/WP-I16-nachweis.md):
          `begonnen` VOR dem Sperren, das tatsächliche Ergebnis („x von n“) DANACH, beide mit derselben Vorgangskennung.
          @type {null | { vorgang: string, ziele: string[], protokollLuecke: boolean, unvollstaendig: boolean }} */
      let sicherheitssperre = null;
      {
        const brZiele = [...new Set([...erlaubt, ...kettenHuelle(konten, erlaubt)])]
          .filter((h) => konten[h] && !konten[h].gesperrt && konten[h].rolle === "betriebsrat");
        if (brZiele.length) {
          let gesperrtDurchPause = false;
          try {
            for (const raum of new Set(brZiele.map((h) => konten[h].bestand))) {
              const g = await bestandLesen(store, raum);
              const ms = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
              for (const h of brZiele.filter((x) => konten[x].bestand === raum)) {
                const k = konten[h];
                const m = k.mandantId ? ms.find((x) => x && x.id === k.mandantId) : ms[Number(k.betrieb ?? 0)];
                if (m && kiBrPauseAktiv(m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen : null)) gesperrtDurchPause = true;
              }
            }
          } catch { gesperrtDurchPause = true; }
          if (gesperrtDurchPause && sB.rolle === "betreiber") {
            /* Betreiberentscheidung 2026-11-26 (Nr. 1): Der Betreiber darf kompromittierte Betriebsrat-Zugänge aus
               Sicherheitsgründen sperren (Widerruf) — auch bei aktiver oder unlesbarer Pause. Nur Sperren: die Pause bleibt
               unberührt, Anlegen und Umstellen bleiben gesperrt, die Leitung bleibt bei aktiver Pause gesperrt (oben). Pflicht:
               eine Protokollzeile VOR dem Sperren, nur Art und Zahl, keine Person.
               Nachtrag (Betreiberentscheidung 2026-11-26): Diese Zeile sagt „begonnen“, nicht „erfolg“ — ein fehlgeschlagener
               Vorgang darf nie als erfolgreich dastehen. Das Ergebnis folgt nach dem Sperren. Ist die Zeile nicht schreibbar,
               wird trotzdem gesperrt (die Sicherheitssperre unterbleibt nie wegen des Protokolls); die Antwort sagt es. */
            sicherheitssperre = { vorgang: randomBytes(4).toString("hex"), ziele: brZiele, protokollLuecke: false, unvollstaendig: false };
            if (!(await protokoll("zugaenge", kS, "begonnen",
              `Sicherheitssperre durch Betreiber: ${brZiele.length} Betriebsrat-Zugang bei aktiver Pause · Vorgang ${sicherheitssperre.vorgang}`)))
              sicherheitssperre.protokollLuecke = true;
          } else if (gesperrtDurchPause) {
            await protokoll("zugaenge", kS, "abgewiesen", `Sperrung von Betriebsrat-Zugängen bei aktiver Pause: ${brZiele.length}`);
            return antwort({ fehler: "Solange die Intelligence-Funktionen pausiert sind, lassen sich Betriebsrat-Zugänge nicht zurückziehen. "
              + "Die Leitung hebt zuerst die Pause auf." }, 403);
          }
        }
      }
      /* E-M6 (Review, Befund 3): Der Widerruf wirkt ZUERST — in der Ablage gesperrt (jedes Glied der Kette
         `ersetztDurch`: ein älteres Bild folgt ihr nicht, kennt aber `gesperrt`, Produktion 274bfa0), Sitzungen und
         Sicherungsschlüssel beendet. ERST DANN das Widerrufbuch (außerhalb der gesicherten Ablage). Scheitert es, bleibt
         die Sperre wirksam; die Antwort sagt das (503), Protokoll und /gesund zeigen es, und der nächste Widerruf, der
         Serverstart oder die Wiederherstellung mit dem Werkzeug sammeln den Eintrag aus der Ablage nach. Bis Review E-M6
         stand das Buch vorn: Ein nicht schreibbares Buch ließ den Zugang samt Sitzungen gültig (fail-open). */
      const kette = [...kettenHuelle(konten, erlaubt)];
      let gesperrt = 0;
      /* Einzeln und merge-sicher (konten.mjs, kontoAendern): die Sperre am FRISCHEN Stand jedes Zugangs, unter seiner
         Sperre — für jedes Glied der Kette `ersetztDurch` (E-M6), nicht nur für die direkt getroffenen. Bis 2026-11
         wurde die zu Beginn gelesene Kopie zurückgeschrieben — eine gleichzeitige Bindung (Erstanmeldung), ein
         Faktorvermerk oder eine Umschlüsselung ging dabei verloren. Der Sammelblob wird nicht mehr gepflegt; ein Zugang,
         der nur dort steht, wird hier vereinzelt (die Basis ist dann die gelesene Kopie). */
      /* Sicherheitssperre: wie viele der angefragten Betriebsrat-Zugänge stehen jetzt gesperrt (auch durch einen gleichzeitigen Vorgang)? */
      const brWirksam = () => sicherheitssperre
        ? sicherheitssperre.ziele.filter((h) => konten[h] && konten[h].gesperrt).length : 0;
      try {
        for (const h of new Set([...erlaubt, ...kette])) {
          if (!konten[h] || konten[h].gesperrt) continue;
          let neu = false;
          konten[h] = await kontoAendern(store, h, (f) => {
            const basis = f || konten[h];
            if (!basis || basis.gesperrt) return f || basis;
            neu = true;
            /* Selbst gesperrt (lib/eigensperre.mjs): Diese Leitung kann keiner Einladung mehr zustimmen und zählt dort
               nicht als weitere Leitung (lib/einladungen.mjs) — sonst bliebe die übrige Leitung stecken. Den Vermerk
               setzt nur die eigene Sperrung; was eine andere Leitung sperrt, zählt weiter. */
            const selbst = eigenenSperren && eigeneKette.has(h) ? { selbstGesperrt: true } : {};
            return { ...gesperrtesKonto(basis, sB.name || sB.rolle), ...selbst };
          });
          if (neu && erlaubt.includes(h)) gesperrt++;
        }
      } catch (e) {
        /* Gewöhnliche Sperre: wie bisher der allgemeine Fehlerweg (Zeile `fehler`). Sicherheitssperre (S5): das Ergebnis
           des Vorgangs mit der tatsächlich erreichten Zahl, nie `erfolg`. Schon gesperrte bleiben gesperrt (Sitzungen
           hängen am Kontozustand); eine Wiederholung ist idempotent. */
        if (!sicherheitssperre) throw e;
        const n = sicherheitssperre.ziele.length, x = brWirksam();
        await protokoll("zugaenge", kS, "fehler",
          `Sicherheitssperre Ergebnis · Vorgang ${sicherheitssperre.vorgang}: ${x} von ${n} Betriebsrat-Zugang gesperrt, abgebrochen (Ablagefehler)`);
        return antwort({ fehler: "Sicherheitssperre nicht vollständig.",
          text: `${x} von ${n} Betriebsrat-Zugängen sind gesperrt. Die Ablage hat das Sperren abgebrochen — bitte wiederholen.`,
          widerrufWirksam: x > 0, betriebsratGesperrt: x, betriebsratAngefragt: n, gesperrt, vorgang: sicherheitssperre.vorgang }, 503);
      }
      if (sicherheitssperre) {
        /* S1/S2: das Ergebnis erst jetzt, nachdem jede Sperre in der Ablage steht — `erfolg` nur bei x = n. */
        const n = sicherheitssperre.ziele.length, x = brWirksam();
        if (x !== n) sicherheitssperre.unvollstaendig = true;
        if (!(await protokoll("zugaenge", kS, x === n ? "erfolg" : "fehler",
          `Sicherheitssperre Ergebnis · Vorgang ${sicherheitssperre.vorgang}: ${x} von ${n} Betriebsrat-Zugang gesperrt`)))
          sicherheitssperre.protokollLuecke = true;
      }
      /* WP-24 (Review-Auflage A4a): Ein Kalender-Feed aus der Zeit vor WP-24 trägt keine Herkunft
         und hinge sonst nur an der Person. Die Sperre widerruft zusätzlich den herkunftslosen Feed der
         Person, an die der Code gebunden ist (Index feedperson:, lib/feedwiderruf.mjs). Ein Code ohne
         Betriebskennung (mandantId, vor dem ersten Anmelden nach D1) hat keinen eindeutigen Index —
         sein Altfeed hängt weiter an der Person (Grenze, docs/acc45/wp24-nachweis.md). */
      try {
        await herkunftsloseFeedsWiderrufen(store, erlaubt.map((h) => konten[h])
          .filter((k) => k && k.gesperrt && typeof k.bestand === "string" && typeof k.mandantId === "string"
            && k.person !== null && k.person !== undefined)
          .map((k) => ({ raum: k.bestand, mandantId: k.mandantId, personId: String(k.person) })));
      } catch { /* die Sperre gilt; der Altfeed bleibt bis zur Prüfung der Person */ }

      /* Laufende Sitzungen enden mit. Ein gesperrter Code, dessen Sitzung
         noch zwölf Stunden weiterläuft, ist nicht gesperrt. */
      let beendet = 0;
      const gesperrteHashes = new Set([...erlaubt, ...kette]);
      try {
        beendet = (await sitzungenBeendenWenn((sit) => {
          /* Die Leitung sieht nur die Sitzungen des eigenen Hauses. Der
             Betreiber sperrt auch Zugänge fremder Räume — dann müssen
             deren Sitzungen ebenso enden, sonst ist die Sperre keine. */
          if (sB.rolle !== "betreiber" && sit.bestand !== sB.bestand) return false;
          /* Sitzungen aus der Zeit vor dieser Änderung tragen keine
             Kontokennung. Sie laufen binnen zwölf Stunden von selbst ab. */
          return !!sit.konto && gesperrteHashes.has(sit.konto);
        })).beendet;
      } catch { /* Sitzungen laufen ohnehin nach spätestens zwölf Stunden ab */ }

      /* AU-3: Auch die Push-Anmeldung der Person des gesperrten Zugangs endet (lib/versand.mjs), sonst gingen Mitteilungen weiter an das Gerät. */
      try {
        await pushDerGesperrtenEntfernen(store, [...gesperrteHashes].map((h) => konten[h]).filter((k) => k && k.gesperrt),
          async (raum) => (raum === sB.bestand && eigenerBestand ? eigenerBestand : (await bestandKernLesenStreng(store, raum))?.bestand ?? null));
      } catch { /* die Sperre gilt; bei einem Ablagefehler bleibt die Anmeldung, bis dieselbe Sperre erneut ausgeführt wird */ }

      /* SI-P1: Auch die Sicherungsschlüssel, die ein gesperrter Zugang angelegt hat, enden jetzt und endgültig. Sonst
         lebten sie wieder auf, wenn der Zugang entsperrt wird, bevor ein Schlüssel benutzt wurde. */
      let schluesselBeendet = 0;
      try {
        /* Ein Schlüssel kann von einer Sitzung unter dem VORGÄNGER-Schlüssel eines umgeschlüsselten Zugangs angelegt
           sein (konto:A → ersetztDurch B); gesperrt wird B. Die Kette wird deshalb vom Ersteller aus verfolgt. */
        const direkt = schluesselDerZugaenge(gesperrteHashes);
        const mitKette = async (sk) => {
          if (direkt(sk)) return true;
          if (!sk || !sk.ersteller || sk.ersteller.art !== "code") return false;
          const gesehen = new Set();
          let schl = sk.ersteller.konto;
          for (let tiefe = 0; typeof schl === "string" && schl && tiefe < 5 && !gesehen.has(schl); tiefe++) {
            gesehen.add(schl);
            if (gesperrteHashes.has(schl)) return true;
            const z = await kontoLesenStreng(store, schl).catch(() => null);
            schl = z && z.ersetztDurch;
          }
          return false;
        };
        schluesselBeendet = (await schluesselWiderrufenWenn(mitKette, "zugang-gesperrt",
          { ablage: sitzungen() })).widerrufen;
      } catch { /* sie enden ohnehin beim nächsten Gebrauch (arbeitssitzungLesen) */ }

      /* E-M6: jetzt ins Widerrufbuch. Auch ohne neues Ziel (nichts gefunden, schon gesperrt) wird nicht geschrieben. */
      if (kette.length) {
        try { await widerrufbuchEintragen(store, kette, "zugang-gesperrt"); }
        catch {
          /* Nur Kennungen (die letzten acht Zeichen der Prüfsumme, wie in der Konsole), nie ein Code. */
          await protokoll("zugaenge", kS, "fehler", `Widerruf wirksam, Widerrufbuch nicht beschrieben: ${gesperrt} gesperrt (${kette.map((h) => h.slice(-8)).join(", ")}) · ${beendet} Sitzungen beendet`);
          return antwort({ fehler: "Widerruf wirksam, Widerrufbuch nicht beschrieben.",
            text: "Der Zugang ist gesperrt und seine Sitzungen sind beendet. Dass er auch nach dem Zurückspielen einer älteren "
              + "Sicherung gesperrt bleibt, ist noch nicht festgehalten — der Betreiber ist informiert (Überwachung); "
              + "der nächste Serverstart holt es nach.",
            widerrufWirksam: true, gesperrt, sitzungenBeendet: beendet, schluesselBeendet,
            ...(sicherheitssperre ? { vorgang: sicherheitssperre.vorgang, protokollVollstaendig: !sicherheitssperre.protokollLuecke } : {}) }, 503);
        }
      }
      await protokoll("zugaenge", kS, sicherheitssperre && sicherheitssperre.unvollstaendig ? "fehler" : "erfolg",
        `${gesperrt} gesperrt · ${beendet} Sitzungen, ${schluesselBeendet} Sicherungsschlüssel beendet`);
      /* S4: Steht „begonnen“ oder das Ergebnis der Sicherheitssperre nicht im Protokoll (oder ist sie unvollständig), ist die
         Sperre trotzdem wirksam — der Betreiber bekommt aber kein `ok`, sondern eine Fehlerantwort mit der Vorgangskennung. */
      if (sicherheitssperre && (sicherheitssperre.protokollLuecke || sicherheitssperre.unvollstaendig))
        return antwort({ fehler: sicherheitssperre.unvollstaendig ? "Sicherheitssperre nicht vollständig." : "Sperre wirksam, Protokoll unvollständig.",
          text: sicherheitssperre.unvollstaendig
            ? "Nicht alle angefragten Betriebsrat-Zugänge sind gesperrt — bitte wiederholen."
            : "Die Zugänge sind gesperrt und ihre Sitzungen beendet. Der Vorgang steht nicht vollständig im Betriebsprotokoll; "
              + "bitte die Vorgangskennung festhalten.",
          widerrufWirksam: !sicherheitssperre.unvollstaendig || brWirksam() > 0, protokollVollstaendig: !sicherheitssperre.protokollLuecke,
          vorgang: sicherheitssperre.vorgang, betriebsratGesperrt: brWirksam(), betriebsratAngefragt: sicherheitssperre.ziele.length,
          gesperrt, sitzungenBeendet: beendet, schluesselBeendet }, 503);
      return antwort({ ok: true, gesperrt, sitzungenBeendet: beendet, schluesselBeendet,
        ...(eigenerBetroffen ? { eigenerZugangGesperrt: true } : {}) });
      };
      return sB.rolle === "betreiber" ? sperrLauf() : unterRaumsperre(zugangssperreSchluessel(sB.bestand), sperrLauf);
    }

    /* --------------- Bestand für einen anderen Raum schreiben --------- */
    /* Der Betreiber legt den leeren Betrieb an, bevor sich jemand anmeldet. */
    if (pfad === "bestand-anlegen" && req.method === "POST") {
      const lB = await arbeitssitzungLesen(req, { store });
      const aB = await ungueltigesMerkmal(req, lB);
      if (aB) return aB;
      const sB = lB.sitzung;
      if (!sB || sB.rolle !== "betreiber"
        || sB.demo === true || sB.nurSicherung === true || sB.intelligence === true || sB.platzhalter === true || sB.support === true) {
        await protokoll("zugaenge", kennung(req, null), "abgewiesen", "Raumanlage ohne Recht");
        return antwort({ fehler: "Nur für den Betreiber." }, 403);
      }
      /* SI-P6 (Review B4): Wie die Zugangsanlage danach nur mit frischer Anmeldung — sonst entstünde ein Raum, für den
         sich keine Codes mehr holen lassen, weil die Anmeldung dazwischen abläuft. */
      if (!frisch(sB)) return neuAnmelden();
      /* Der einzige Weg, einen leeren Raum einzurichten (erstbefuellung.mjs).
         Ohne Angabe der eigene Raum der Betreibersitzung. „leer" und „test"
         baut der Server selbst; „demo" und ein eigener Inhalt werden
         übermittelt und geprüft — Betreiber heißt nicht ungeprüft. */
      const { bestand: zielAngabe, inhalt, vorlage, name: nameV, branche: brancheV, neu, vorgang: vorgangB } = rumpf;
      /* Wiederholschutz nach Anmeldung und Frische: Dieselbe Kennung liefert denselben Raum, keinen zweiten. */
      const vorgangR = vorgangBelegen({ merkmal: merkmalAus(req), weg: pfad, vorgang: vorgangB,
        angaben: [zielAngabe, inhalt, vorlage, nameV, brancheV, neu] });
      if (!vorgangR.ok) {
        await protokoll("zugaenge", kennung(req, sB), "abgewiesen", `Wiederholung Raumanlage: ${vorgangR.grund}`);
        return vorgangR.grund === "fertig" ? antwort({ ...vorgangR.ergebnis, wiederholt: true }) : vorgangAbsage(vorgangR.grund);
      }
      try {
      /* S-7 (Betreiberentscheidung 03.12.): Ein neuer Raum bekommt eine zufällige technische Kennung ohne Namen. Mit
         `neu: true` vergibt der Server sie (r-…); die Betreibermaske legt nur noch so an. Eine ausdrücklich
         übergebene Kennung für einen neuen Raum prüft expliziteKennungFehler (Review W14: nie „t-“; außerhalb von
         development/test ohne Namensteil). Der eigene Raum der Sitzung (ohne Angabe) wurde schon bei /einrichten
         geprüft. Bestehende Räume bleiben, wie sie sind (für sie gilt weiter „belegt“). */
      if (neu !== undefined && neu !== true) return antwort({ fehler: "Ungültige Angabe „neu“." }, 400);
      if (neu === true && zielAngabe !== undefined && zielAngabe !== null)
        return antwort({ fehler: "Entweder „neu“ oder eine eigene Kennung, nicht beides." }, 400);
      const qaRaumBA = qaBetreiberRaum(sB);
      if (qaRaumBA && (neu === true || (zielAngabe !== undefined && zielAngabe !== null && zielAngabe !== qaRaumBA))) {
        await protokoll("zugaenge", kennung(req, sB), "abgewiesen", "QA-Raum-Bindung: Raumanlage verweigert");
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const namenB = [nameV, ...(inhalt && typeof inhalt === "object" && Array.isArray(inhalt.mandanten)
        ? inhalt.mandanten.map((x) => x && x.name) : [])].filter((x) => typeof x === "string");
      const ziel = neu === true ? neueRaumKennung("r", ...namenB) : (zielAngabe || sB.bestand);
      if (!ziel || !/^[a-z0-9][a-z0-9_-]{2,79}$/i.test(String(ziel)))
        return antwort({ fehler: "Kein gültiger Raumname." }, 400);
      if (vorlage !== undefined && !VORLAGEN.includes(vorlage))
        return antwort({ fehler: "Unbekannte Vorlage." }, 400);
      if (await raumBelegt(store, ziel))
        return antwort({ fehler: "Dieser Raum ist bereits belegt." }, 409);
      if (neu !== true && zielAngabe) {
        const kf = expliziteKennungFehler(String(ziel), namenB);
        if (kf) return antwort({ fehler: kf }, 400);
      }
      /* Auch für den eigenen Raum der Sitzung: /einrichten lässt dort einen Betreibercode für „demo-…“ zu. */
      const df = demoKennungFehler(ziel, vorlage);
      if (df) return antwort({ fehler: df }, 400);
      const roh = (vorlage === "leer" || vorlage === "test")
        ? vorlageBestand(vorlage, { raum: ziel, name: nameV, branche: brancheV })
        : inhalt;
      if (!roh || typeof roh !== "object")
        return antwort({ fehler: "Unvollständig." }, 400);
      /* Personen: ein falscher Typ wird abgewiesen, eine fehlende Liste ergänzt (gestalt.mjs). */
      const personA = personenFehler(roh);
      if (personA) return antwort({ fehler: "Der Bestand ist ungültig.", text: personA.grund, feld: personA.feld }, 422);
      /* Moduleinstellungen (Schalter, Bestätigungen, Regelwerte, Modulprotokoll) bringt kein
         Inhalt mit — jeder Betrieb beginnt ohne (G1/G2/G6, WP-19.0 Nachtrag). */
      /* N-08 b (W209, G2): auch jugendschutz (mit Herkunft) bringt ein neuer Betrieb nicht mit. */
      const angeglichen0 = bestandOhneModuleinstellungen(personenAngleichen(roh));
      if (angeglichen0 && Array.isArray(angeglichen0.mandanten)) angeglichen0.mandanten = angeglichen0.mandanten.map((x) => kontobeginnVerwerfen(vertretungArtVerwerfen(jugendschutzVerwerfen(x))));   // W214: ebenso die Art der Vertretung; ANW-T01-1 F6: ebenso der Kontobeginn
      /* Auch die Intelligence-Steuerung (WP-I16) bringt kein Inhalt mit, ebenso wenig das Entwurfsmodell
         (Marke einstellungen.entwurfsmodell und Serverfelder; P18, Review M-1). */
      const angeglichen = angeglichen0 && Array.isArray(angeglichen0.mandanten)
        ? { ...angeglichen0, mandanten: angeglichen0.mandanten.map((m) => lohnfreigabeVerwerfen(entwurfsmodellVerwerfen(kiSteuerungVerwerfen(m)))) } : angeglichen0;
      /* Monatsabschluss und eingefrorenes Ist entstehen nur auf dem Server (POST /api/monatsabschluss) — aus
         einem übermittelten Inhalt werden sie verworfen (WP-16, Nachtrag N4), nie ungeprüft übernommen. */
      let neuerBestand = angeglichen && Array.isArray(angeglichen.mandanten)
        ? { ...angeglichen, mandanten: angeglichen.mandanten.map((x) => {
          if (!x || typeof x !== "object") return x;
          /* Ebenso die Rückgängig-Daten der Planvorschlag-Übernahme (WP-I7 Stufe 2, nur die Server-Aktion planer-aktion.mjs)
             und der Wirkungsbeginn der Schichtmodelle (E-9, nur der Server schreibt ihn fest: schichtmodell-sperre.mjs). */
          const { monatsabschluss: _ma, istEingefroren: _ie, planerRueckgaengig: _pr, schichtmodellWirkungAb: _wa,
            schichtmodellWirkungNachweis: _wn, ...rest } = x;
          void _ma; void _ie; void _pr; void _wa; void _wn;
          /* Urlaubskonten und Urlaubsfristen entstehen nur über POST /api/urlaubskonto. */
          return urlaubskontenAusGespeichert(null, rest);
        }) }
        : angeglichen;
      /* Review N-D: die Demo bringt Beispielpakete, aber keinen Abrechnungsgrund und keinen Pilot mit. */
      if (vorlage === "demo") neuerBestand = demoOhneVertrag(neuerBestand);
      /* ANW-T01-1, wie die Bereitstellung: Das Stundenkonto eines über „Neuer Mandant“ (`neu`)
         angelegten Betriebs beginnt mit dem Tag der Anlage — kein Soll für die Zeit davor. Der Tag kommt vom Server. */
      if (neu === true && vorlage !== "demo" && Array.isArray(neuerBestand.mandanten))
        neuerBestand = { ...neuerBestand, mandanten: neuerBestand.mandanten.map((m) =>
          (m && typeof m === "object" ? { ...m, einstellungen: { ...m.einstellungen, kontobeginn: betriebstag() } } : m)) };
      /* W14 I-4: Lohnarten aus dem Inhalt geprüft wie im Editor, ohne Verlauf und ohne Mehrarbeitswahl (lohnartenEinlass). */
      if (Array.isArray(neuerBestand && neuerBestand.mandanten)) {
        const laE = neuerBestand.mandanten.map((x) => lohnartenEinlass(x));
        const laF = laE.findIndex((x) => "grund" in x);
        if (laF >= 0) return antwort({ fehler: "Der Bestand ist ungültig.", text: laE[laF].grund, feld: `mandanten[${laF}].lohnarten` }, 422);
        /* W9-Lohn 4: die Zuschlagsbasis (mit Verlauf) entsteht nur über POST /api/zuschlagsbasis — aus dem Inhalt verworfen. */
        /* W71 S6: der Verlauf der Zuschlagsregeln ebenso — nur POST /api/zuschlagsregeln schreibt ihn. */
        neuerBestand = { ...neuerBestand, mandanten: laE.map((x) => ohneZuschlagsverlauf(zuschlagsbasisDunkel(x.mandant))) };
      }
      /* G9 (Review N3): eigener Inhalt durchläuft dieselbe Paketregel wie der Betreiber-PUT —
         Pakete unter Zustand 5 nur mit Pilot, Pilot/Zustimmungen/Grundlagen mit Servertag.
         Die Demo bringt ihre Beispielpakete mit (demoGestaltPruefen). */
      if (vorlage === undefined && Array.isArray(neuerBestand.mandanten)) {
        for (const m of neuerBestand.mandanten) {
          const kf = paketKuendigungenFehler(m, null, heuteBerlin());
          if (kf) return antwort({ fehler: "Die Preisgestaltung ist ungültig.", text: kf, code: PREISGESTALTUNG_UNGUELTIG_CODE }, 400);
          const pmf = pilotModusFehler(m, null);
          if (pmf) return antwort({ fehler: "Die Preisgestaltung ist ungültig.", text: pmf, code: PREISGESTALTUNG_UNGUELTIG_CODE }, 400);
        }
      }
      if (vorlage === undefined && Array.isArray(neuerBestand.mandanten))
        neuerBestand.mandanten = neuerBestand.mandanten.map((m) => paketfelderGeprueft(m, null));
      /* Preisversion (W14 M-2): jeder neue Raum (Vorlage, Demo, eigener Inhalt/Import) beginnt mit der aktuellen Version. */
      if (Array.isArray(neuerBestand.mandanten)) {
        await preisCacheAusStoreLaden(store);
        neuerBestand.mandanten = neuerBestand.mandanten.map(preisfelderNeu);
      }
      /* W59 (Entscheidung 04.12.2026 11:00 Nr. 2): mitgebrachte Buchungen gelten als neu — nur zu den Preisen der aktuellen Version. */
      for (const m of Array.isArray(neuerBestand.mandanten) ? neuerBestand.mandanten : []) {
        const b = buchungPreisversionPruefen(m, null);
        if (b) return antwort({ fehler: "Neue Buchungen nur unter der aktuell freigegebenen Preisversion.", text: b.grund, code: b.code }, 422);
        if (vorlage === undefined) {
          const pf = preisgestaltungVertragFehler(m, null);
          if (pf) return antwort({ fehler: "Die Vertragsangaben sind ungültig.", text: pf, code: PREISGESTALTUNG_UNGUELTIG_CODE }, 400);
        }
      }
      const anonymA = anonymWertFehler(null, neuerBestand);
      if (anonymA) return antwort({ fehler: "Der Bestand ist ungültig.", text: anonymA, code: ANONYM_UNGUELTIG_CODE }, 422);
      const startA = startsaldoWertFehler(null, neuerBestand);
      if (startA) return antwort({ fehler: "Der Bestand ist ungültig.", text: startA, code: STARTSALDO_UNGUELTIG_CODE }, 422);
      const azvA = arbeitszeitverteilungWertFehler(null, neuerBestand);
      if (azvA) return antwort({ fehler: "Der Bestand ist ungültig.", text: azvA, code: AZV_UNGUELTIG_CODE }, 422);
      const urlA = urlaubsfelderWertFehler(null, neuerBestand);
      if (urlA) return antwort({ fehler: "Der Bestand ist ungültig.", text: urlA, code: URLAUB_UNGUELTIG_CODE }, 422);
      const formA = pruefeGestalt(neuerBestand);
      if (!formA.ok) return antwort({ fehler: "Der Bestand ist ungültig.", text: formA.grund }, 422);
      /* Dienstarten (A-4): jede Dienstart braucht eine gültige Mindestbesetzung (ganze Zahlen ab 0) — sonst 422. */
      const daA = dienstartenFehler(neuerBestand, null);
      if (daA) return antwort({ fehler: "Der Bestand ist ungültig.", text: daA.grund, feld: daA.feld }, 422);
      /* MODINERT-L4: Rechnungen im eigenen Inhalt gelten als neu — dasselbe Schema, dieselbe Paketregel, Serverfelder vom
         Server. Einträge in Altform (ohne nummer und positionen, Prüfstände vor der Regel) bleiben unverändert. */
      if (neuerBestand.rechnungen !== undefined) {
        const altA = Array.isArray(neuerBestand.rechnungen) ? neuerBestand.rechnungen.filter(rechnungAltform) : [];
        /* Review #542 A1: Altform eng begrenzt (keine Serverfelder, kein Status, flach, klein) — sie wird unveränderlich. */
        const afI = altA.findIndex((x) => altformFehler(x));
        if (afI >= 0) {
          const af = altformFehler(altA[afI]);
          return antwort({ fehler: "Der Bestand ist ungültig.", code: af.code, text: af.grund,
            feld: `rechnungen[${neuerBestand.rechnungen.indexOf(altA[afI])}]` }, 422);
        }
        const rgA = rechnungenPruefen(neuerBestand.rechnungen, altA, { mandanten: neuerBestand.mandanten, heute: heuteBerlin(), jetzt: new Date().toISOString() });
        if ("fehler" in rgA) return antwort({ fehler: "Der Bestand ist ungültig.", code: rgA.fehler.code, text: rgA.fehler.grund, feld: rgA.fehler.feld }, 422);
        neuerBestand = { ...neuerBestand, rechnungen: rgA.rechnungen };
      }
      /* Standort- und Einsatzortangaben (Wertebereiche, Quelle, Art): dieselbe Prüfung wie am Schreibweg. */
      const ortA = bestandStandorteFehler(null, neuerBestand)
        || bestandDienstartOrtFehler(null, neuerBestand)
        || bestandEinsatzortAmFehler(null, neuerBestand);
      if (ortA) return antwort({ fehler: "Der Bestand ist ungültig.", text: ortA }, 422);
      /* Fachkraftquote je Dienstart: dieselbe Prüfung wie am Schreibweg (lib/fachkraftquote.mjs). */
      const quoteA = bestandFachkraftquoteFehler(null, neuerBestand);
      if (quoteA) return antwort({ fehler: "Der Bestand ist ungültig.", text: `${quoteA.grund} Es wurde nichts angelegt.`, feld: quoteA.feld }, 422);
      /* Einstellung Ruhezeit (Review B zu #631): ein angelegter Betrieb hat keinen Vorgänger — jeder Wert zählt als neu. */
      const ruheA = bestandRuhezeitFehler(null, neuerBestand);
      if (ruheA) return antwort({ fehler: "Der Bestand ist ungültig.", code: RUHEZEIT_UNGUELTIG_CODE, text: `${ruheA.grund} Es wurde nichts angelegt.`, feld: ruheA.feld }, 422);
      /* P5 (2026-11-29): Rufbereitschafts-Merker nur mit der Form „ruf“ (regelwerk.mjs, bestandRufmerkerFehler). */
      /* W75 [S] (A-6): Mindestgruppe nur als ganze Zahl 5 bis 1000 (kleingruppe.mjs). */
      const kgA = bestandKleingruppeFehler(null, neuerBestand);
      if (kgA) return antwort({ fehler: "Der Bestand ist ungültig.", code: KLEINGRUPPE_UNGUELTIG_CODE, text: `${kgA.grund} Es wurde nichts angelegt.`, feld: kgA.feld }, 422);
      const rufA = bestandRufmerkerFehler(null, neuerBestand);
      if (rufA) return antwort({ fehler: "Der Bestand ist ungültig.", code: RUFMERKER_UNGUELTIG_CODE, text: `${rufA.grund} Es wurde nichts angelegt.`, feld: rufA.feld }, 422);
      /* E-3 (2026-12-03): betriebliche Arbeitszeitgrenzen nur mit Grundlage und nie über dem Gesetz. */
      const grenzA = bestandGrenzenFehler(null, neuerBestand);
      if (grenzA) return antwort({ fehler: "Der Bestand ist ungültig.", code: GRENZE_UNGUELTIG_CODE, text: `${grenzA.grund} Es wurde nichts angelegt.`, feld: grenzA.feld }, 422);
      if (vorlage === "demo") {
        const demoGrund = demoGestaltPruefen(neuerBestand);
        if (demoGrund) return antwort({ fehler: "Das ist nicht die Demo.", text: demoGrund }, 422);
      }
      /* Übermittelter Inhalt: Serverfelder und § 34a-Stand setzt der Server („leer"/„test" baut er ohnehin selbst).
         Auch für die Demo: keine Ausnahme von § 34a (ihre Testnachweise bringt sie selbst mit). */
      if (vorlage !== "leer" && vorlage !== "test")
        neuerBestand = { ...neuerBestand, mandanten: neuerBestand.mandanten.map((m) =>
          serverfelderBeiAnlage(m, { heute: betriebstag() })) };
      /* „Noch nicht belegt" und das Anlegen gehören unter eine Sperre: Zwei
         gleichzeitige Anlagen desselben Raums sahen sonst beide einen freien
         Raum, und die zweite überschrieb die erste. Die Prüfung oben bleibt
         als schnelle Absage; hier wird sie unter der Sperre wiederholt. */
      const anlageLauf = () => unterRaumsperre(ziel, async () => {
        if (await raumBelegt(store, ziel)) return { art: "belegt" };
        /* Raumübergreifende Pilotnummern-Eindeutigkeit (fail-closed) auch bei der Neuanlage. */
        if (bestandHatPilotNr(neuerBestand)) {
          const werB = {
            rolle: sB.rolle,
            person: sB.person ?? null,
            weg: pfad,
            verfahren: req.method,
            herkunft: herkunft(req),
            mandantId: null,
          };
          const pilotFehler = await pilotNummernGlobalPruefen({
            store,
            raum: ziel,
            mandanten: neuerBestand.mandanten,
            bereich: "zugaenge",
            ks: kennung(req, sB),
            wer: werB,
            protokollFn: protokoll,
            verb: "angelegt",
          });
          if (pilotFehler) return { antwort: pilotFehler };
        }
        /* Delta-Review e8b9b93d, Punkt 1 (lib/erstleitung.mjs, Regime-Marke): Ein hier angelegter Betrieb ist NEU — für
           ihn gilt das strenge Regime ab jetzt (E-D1/F-0, E-D2), unabhängig von CENTRIC_ERSTLEITUNG_STRENG. Vor dem
           Bestand geschrieben: Es gibt keinen Augenblick, in dem der Betrieb ohne sie stünde. Scheitert sie, entsteht
           kein Betrieb. */
        for (const m of neuerBestand.mandanten)
          if (m && typeof m.id === "string" && m.id) await erstleitungRegimeVermerken(store, ziel, m.id, { durch: "Betreiber" });
        vorgangR.beginnen();
        await bestandSchreiben(store, ziel, neuerBestand, { durch: "Betreiber" });
        return { ok: true };
      });
      const anlageErg = bestandHatPilotNr(neuerBestand)
        ? await unterRaumsperre(PILOTNUMMERN_SPERRE, anlageLauf)
        : await anlageLauf();
      if (anlageErg && anlageErg.antwort) return anlageErg.antwort;
      if (anlageErg && anlageErg.art === "belegt") return antwort({ fehler: "Dieser Raum ist bereits belegt." }, 409);
      if (!(anlageErg && anlageErg.ok)) return antwort({ fehler: "Dieser Raum ist bereits belegt." }, 409);
      if (vorlage !== "demo" && Array.isArray(neuerBestand.rechnungen) && neuerBestand.rechnungen.length > 0) {
        await bestandRechnungenInTrackBSynchronisieren(store, {
          raum: ziel,
          rechnungen: neuerBestand.rechnungen,
          mandanten: neuerBestand.mandanten,
        }).catch(async (e) => {
          await protokoll("fehler", kennung(req, sB), "rechnung-trackb-sync", String(e && e.message || e).slice(0, 200)).catch(() => {});
        });
      }
      const pilotBudgetFehler = [];
      if (vorlage !== "demo" && Array.isArray(neuerBestand.mandanten)) {
        for (const mP of neuerBestand.mandanten) {
          if (!mP || mP.demo === true || !pilotAktiv(mP)) continue;
          const pObj = mP.preisgestaltung.pilot;
          const pTage = Number.isInteger(pObj.pilotTage) && pObj.pilotTage >= 1 && pObj.pilotTage <= 365 ? pObj.pilotTage : PILOT_FREITAGE;
          const pEndeD = new Date(`${pObj.seit}T00:00:00Z`);
          pEndeD.setUTCDate(pEndeD.getUTCDate() + Math.max(0, pTage - 1));
          const pNr = mP.preisgestaltung.pilotrabatt && Number.isInteger(mP.preisgestaltung.pilotrabatt.nummer) ? mP.preisgestaltung.pilotrabatt.nummer : null;
          const pbRes = await pilotBudgetEinmaligInitialisieren(store, {
            raum: ziel, mandantId: String(mP.id), unternehmensName: typeof mP.name === "string" ? mP.name : "",
            pilotNummer: pNr, pilotBeginn: pObj.seit, pilotEnde: pEndeD.toISOString().slice(0, 10),
            kategorie: "pilot", demo: false, durch: sB.name || "Betreiber",
          }).catch((e) => ({ ok: false, grund: String(e && e.message || "fehler").slice(0, 80) }));
          if (!pbRes || pbRes.ok !== true) {
            const grundPB = (pbRes && pbRes.grund) || "fehler";
            pilotBudgetFehler.push({ mandantId: String(mP.id), grund: grundPB });
            await protokoll("fehler", kennung(req, sB), "pilotbudget-init", `Raum ${ziel} (${mP.id}): ${grundPB}`).catch(() => {});
          }
        }
      }
      await protokoll("zugaenge", kennung(req, sB), "erfolg",
        `Raum ${ziel} eingerichtet (${vorlage || "eigener Inhalt"}, ${neuerBestand.mandanten.length} Betrieb(e))`);
      const angelegtB = { ok: true, bestand: ziel, vorlage: vorlage || null,
        mandanten: neuerBestand.mandanten.map((m) => m.id),
        ...(pilotBudgetFehler.length ? { pilotBudgetFehler } : {}) };
      vorgangR.erledigt(angelegtB);
      return antwort(angelegtB);
      } finally { vorgangR.freigeben(); }
    }

    /* ------------------------- Demozugänge auflisten ----------------- */
    if (pfad === "demos" && req.method === "GET") {
      /* Schalter CENTRIC_DEMO (docs/DEMO-SCHALTER.md): aus = leere Liste,
         ohne Konten zu lesen, und nichts darf zwischengespeichert werden. */
      if (!demoAn()) return antwort({ demos: [] }, 200);
      /* Auch das Auflisten wird gebremst — sonst ist es ein ungedeckelter
         Aufruf, der bei jedem Treffer den kompletten Kontenbestand liest. */
      const bDemo = await bremse("demos", kennung(req, null));
      if (bDemo.fehler) {
        await eigeneVermerkeZuruecknehmen(bDemo);
        await protokoll("demos", kennung(req, null), "fehler", "Bremse nicht prüfbar");
        return antwort({ fehler: "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen." }, 503);
      }
      if (!bDemo.frei) return zuVielAntwort(bDemo.wartet);
      const konten = await alleKonten(store);
      /* `gesperrt` gehört hierher wie überall sonst. Es fehlte, und damit war
         das Zurückziehen eines Demozugangs wirkungslos: Er blieb in der
         öffentlichen Liste stehen und ließ sich weiter öffnen. Beim Anmelden
         und bei den Verwalterkonten wurde die Sperre geprüft, auf den beiden
         Demopfaden nicht — eine Sperre, die nur an drei von vier Türen
         gilt, ist keine. */
      const liste = Object.values(konten)
        .filter((k) => k.demo && k.id && k.rolle !== "betreiber" && !k.gesperrt)
        /* `betrieb` ist der Index des Mandanten im Raum. Die Konsole erkennt
           daran, ob zwei Einträge denselben Betrieb zeigen. */
        .map((k) => ({ id: k.id, name: k.name, rolle: k.rolle, gruppe: k.gruppe,
          bestand: k.bestand, betrieb: k.betrieb ?? 0, hinweis: k.hinweis }));
      return antwort({ demos: liste }, 200, { "cache-control": "public, max-age=60" });
    }

    /* ------------------- Ohne Code in einen Demozugang --------------- */
    if (pfad === "demo" && req.method === "POST") {
      /* Schalter: vor Bremse, Konten und Sitzung — keine Datei, kein Zähler. */
      if (!demoAn())
        return antwort({ ok: false, fehler: "Der Demozugang ist derzeit nicht freigeschaltet." }, 403);
      const kd = kennung(req, null);
      const bd = await bremse("demo", kd);
      if (bd.fehler) {
        await eigeneVermerkeZuruecknehmen(bd);
        await protokoll("demo", kd, "fehler", "Bremse nicht prüfbar");
        return antwort({ fehler: "Die Anfrageprüfung ist gerade nicht verfügbar. Bitte später erneut versuchen." }, 503);
      }
      if (!bd.frei) return zuVielAntwort(bd.wartet);
      const { id } = rumpf;
      const konten = await alleKonten(store);
      const [eintragSchluessel, eintrag] = Object.entries(konten)
        .find(([, k]) => k && k.demo && k.id === id) || [null, null];
      if (!eintrag) return antwort({ fehler: "Unbekannter Demozugang." }, 404);
      /* Ein zurückgezogener Zugang bleibt zurückgezogen — auch wenn seine
         Kennung noch jemand kennt. Die Liste verschweigt ihn zwar, aber sie
         ist nicht die Sicherung; diese Prüfung ist es. */
      if (eintrag.gesperrt) {
        await protokoll("demo", kd, "abgewiesen", "gesperrter Demozugang");
        return antwort({ fehler: "Dieser Zugang steht nicht mehr bereit." }, 403);
      }
      /* W225: Ein abgelaufener Demozugang gilt hier so wenig wie beim Anmelden mit Code (vorher nur dort geprüft). */
      if (eintrag.laeuftAb && !(new Date(eintrag.laeuftAb).getTime() >= Date.now())) {
        await protokoll("demo", kd, "abgewiesen", "abgelaufener Demozugang");
        return antwort({ fehler: "Dieser Zugang steht nicht mehr bereit." }, 403);
      }
      /* Ein Demozugang darf nur in einen Demoraum führen. Die Liste ist
         öffentlich und der Zugang braucht keinen Code — zeigte einer davon
         versehentlich auf einen echten Betrieb, wäre dieser öffentlich.
         Der Raumname trägt die Absicht, nicht nur ein Merkmal im Konto. */
      if (!String(eintrag.bestand || "").startsWith("demo-")) {
        await protokoll("demo", kd, "abgewiesen", `kein Demoraum: ${eintrag.bestand}`);
        return antwort({ fehler: "Dieser Zugang steht nicht als Demo bereit." }, 403);
      }
      /* Ein Demozugang darf niemals Betreiberrechte tragen. Die Liste der
         Demozugänge ist öffentlich — wäre die Betreiberrolle darunter,
         könnte jeder Datenräume anlegen und Zugangscodes erzeugen. */
      if (eintrag.rolle === "betreiber")
        return antwort({ fehler: "Dieser Zugang steht nicht als Demo bereit." }, 403);
      /* Ebenso keine Rolle, die es nicht gibt (Commit D1e). */
      if (!sitzungsRolleBekannt(eintrag.rolle))
        return antwort({ fehler: "Dieser Zugang steht nicht als Demo bereit." }, 403);
      /* W225: Lesezeitpunkt des Bestands = Beginn der Bindung (betriebsfolge.mjs, bindungSeit). */
      const gelesenAmD = Date.now();
      const gelesenD = await bestandLesen(store, eintrag.bestand);
      const bindungD = codeBindung(gelesenD && gelesenD.bestand, eintrag);
      if (!bindungD.ok) {
        await protokoll("demo", kd, "abgewiesen", bindungD.grund);
        return antwort({ fehler: "Dieser Zugang passt nicht mehr zu seinem Betrieb." }, 403);
      }
      const { token, gueltigBis } = await sitzungAnlegen({
        bestand: eintrag.bestand, name: eintrag.name, rolle: eintrag.rolle,
        person: eintrag.person ?? null, einheit: eintrag.einheit ?? eintrag.gruppe ?? null,
        betrieb: bindungD.betrieb ?? eintrag.betrieb ?? 0,
        mandantId: bindungD.mandantId,
        bindungSeit: gelesenAmD,
        /* Die Prüfsumme des Zugangs mitführen — wie beim Anmelden mit Code.
           Sie fehlte hier, und damit lief die Sitzung eines zurückgezogenen
           Demozugangs bis zu zwölf Stunden weiter. */
        konto: eintragSchluessel,
        demo: true,
      }, 1000 * 60 * 60 * 12);
      return antwort({ token, name: eintrag.name, rolle: eintrag.rolle,
        person: eintrag.person ?? null, betrieb: bindungD.betrieb ?? eintrag.betrieb ?? 0,
        demo: true, gueltigBis });
    }

    /* ---------------------------- Anmelden --------------------------- */
    if (pfad === "anmelden" && req.method === "POST") {
      const k = kennung(req, null);
      const { zugangscode } = rumpf;
      /* Das Ziel ist der Betrieb, auf den der Code zeigt. Es wird aus dem
         Code abgeleitet, ohne ihn preiszugeben — so lässt sich ein
         verteilter Angriff auf einen bestimmten Betrieb erkennen, auch
         wenn er von hundert Adressen kommt. */
      /* Gezielt lesen statt den ganzen Bestand: zwei Zugriffe auf einen
         Schlüssel, nicht ein Blob mit allen Konten des Dienstes. */
      const neuS = ablageSchluessel(zugangscode);
      const altS = altHash(zugangscode || "");
      let eintragV = zugangscode ? await kontoLesen(store, neuS) : null;
      let fundSchluessel = eintragV ? neuS : null;
      let mussUmschluesseln = false;
      if (!eintragV && zugangscode && altS !== neuS) {
        eintragV = await kontoLesen(store, altS);
        if (eintragV) { fundSchluessel = altS; mussUmschluesseln = true; }
      }
      /* OPT-1 / OPT-1-F (Option A): Ein Ersteinrichtungscode (lib/zugangscode-ersteinrichtung.mjs) gilt auf diesem
         Weg NIE — weder offen noch verbraucht. Er richtet allein den zweiten Faktor am Konto ein, zusammen mit Adresse
         und Passwort (Konto-Anmeldemodul, kontoFaktorAktion); danach ist der Weg hinein die Kontoanmeldung mit Faktor.
         (Dieser Endpunkt nennt das Konto-Anmeldemodul bewusst nicht im Quelltext: Isolationsprüfung anmeldung-http.)
         Hier ist er genau wie ein unbekannter Code — dieselbe Bremse, dieselbe Antwort, kein Grund nach außen. So kann
         ihn auch niemand über diesen Weg in einen Faktor am Code verbrennen, den danach nichts mehr prüft (Review #166,
         Blocker 1 und 2). */
      if (eintragV && ersteinrichtungsZugang(eintragV)) {
        eintragV = null; fundSchluessel = null; mussUmschluesseln = false;
      }
      /* E-M6: Ein Code, der im Widerrufbuch steht (lib/widerrufbuch.mjs, außerhalb der gesicherten Ablage), gilt nie
         wieder — auch wenn eine zurückgespielte Ablage ihn ungesperrt zeigt. Ist das Buch nicht prüfbar, gilt er
         ebenfalls nicht (unten 503). Er läuft wie ein gesperrter Code durch die Bremse: keine Abkürzung für Rater. */
      let widerrufUnklar = false;
      if (eintragV) {
        try {
          if (await istWiderrufen(store, [neuS, altS, fundSchluessel, eintragV.ersetztDurch], { betreiber: eintragV.rolle === "betreiber", raum: eintragV.bestand }))
            eintragV = { ...eintragV, gesperrt: true };
        } catch { widerrufUnklar = true; eintragV = { ...eintragV, gesperrt: true }; }
      }
      const fund ={ eintrag: eintragV, schluessel: fundSchluessel,
        umschluesseln: mussUmschluesseln };
      const zielRaum = eintragV ? eintragV.bestand : null;
      /* SI-P7: Ein nutzbarer Zugangscode (gefunden, nicht gesperrt, nicht abgelaufen, bekannte Rolle, kein Betreiber)
         ist kein Fehlversuch. Er läuft an der Sperre der Herkunft, der Betriebsgrenze und der Dienstgrenze vorbei und
         zählt dort nicht mit — sonst reichte hinter einem Stations-NAT eine Person mit Tippfehlern, um alle auszusperren.
         Er nimmt aber auch keine Fehlversuche zurück (entlasten unten entfällt): Fehlversuche im Wechsel mit gültigen
         Anmeldungen bleiben begrenzt. Während der Sperre zählen abgewiesene Fehlversuche weiter (schutz.mjs,
         sperrversuchZaehlen); ist dieser Deckel gerissen, gilt die Durchlässigkeit nicht mehr. Betreibercodes tragen den
         zweiten Faktor und behalten die Bremse je Herkunft (ABN-S2-a, unten: ohne Ziel- und Gesamtgrenze). Die Last je Code und je Betrieb begrenzt weiter lastbremse unten. */
      const nutzbar = !!eintragV && typeof zugangscode === "string" && zugangscode.length >= 6
        && eintragV.rolle !== "betreiber" && !eintragV.gesperrt
        && !(eintragV.laeuftAb && new Date(eintragV.laeuftAb).getTime() < Date.now())
        && !erstanmeldefristVersaeumt(eintragV)
        && sitzungsRolleBekannt(eintragV.rolle);
      /* Gleichzeitige Anfragen (Review SI-P7, HOCH): Ein Fehlversuch wird erst nach bremse() gezählt. Ein nutzbarer Code
         wartet deshalb, bis alle VOR ihm entschiedenen Auswertungen dieser Herkunft gezählt sind, und entscheidet erst dann
         (schutz.mjs, sperrAuswertungenAbwarten). Ein Fehlversuch meldet seine Auswertung unten an — nach dem Nachschlagen
         des Codes (kontoLesen), aber synchron zwischen seiner Entscheidung und dem ersten await danach. Das genügt: Das
         Nachschlagen verrät nichts, verraten wird erst die Antwort, und deren Reihenfolge legt der Zeitpunkt der
         Entscheidung fest. Ein Fehlversuch, der beim Nachschlagen noch wartet, ist ein späterer Versuch und wird vor jedem
         noch späteren Treffer gezählt.
         Bleibt die Zählung aus (Zeitgrenze, Review 3): kein eigener Antwortweg (er wäre an Retry-After erkennbar und
         prüfte weder harte Sperre noch Dienst-Deckel), sondern derselbe Weg wie jeder Fehlversuch — über die Bremse,
         gezählt, mit derselben Antwort. */
      /* ABN-S2-a (docs/acc45/SICHERHEITSBEWERTUNG-ABN-A2-S2.md §4.7): Ein GÜLTIGER Betreibercode (gefunden, nicht
         gesperrt, nicht widerrufen, nicht abgelaufen) wird vom Fremdverkehr getrennt: Er zählt und prüft nur die
         Herkunft (Sperre, Stufe, 8 je 300 s — Pflicht wie bisher) und die Notgrenze je Herkunft, nicht die Ziel- und
         Gesamtgrenze `anmelden:gesamt`. Eine Flut falscher Codes aus vielen Herkünften legt so die Betreiber-Neuanmeldung
         nicht mehr still. Der zweite Faktor bleibt Pflicht und behält seine Bremse je Faktor und Herkunft.
         Kein Ratekanal: Dieselben Bedingungen wie beim SI-P7-Durchlass — erst warten, bis alle früher entschiedenen
         Fehlversuche dieser Herkunft gezählt sind, dann gueltigeDurchlassen (harte Sperre der Herkunft nach mehr als 8
         abgewiesenen Anfragen in einer Sperre, Dienst-Deckel). Ist eins davon gerissen, nimmt der Betreibercode den vollen
         Weg wie jeder Fehlversuch (dieselbe Antwort). Damit sieht ein Rater, der die Gesamtgrenze selbst füllt, je
         Herkunft höchstens so viele ausgewertete Versuche wie bei jedem anderen gültigen Code (SI-P7). */
      const betreiberNutzbar = !!eintragV && typeof zugangscode === "string" && zugangscode.length >= 6
        && eintragV.rolle === "betreiber" && !eintragV.gesperrt && !widerrufUnklar
        && !(eintragV.laeuftAb && new Date(eintragV.laeuftAb).getTime() < Date.now())
        && sitzungsRolleBekannt(eintragV.rolle);
      let durchlassen = false;
      let betreiberGetrennt = false;
      /* Stufe 2 für Leitungen (schutz.mjs, LEITUNG_HERKUNFT): Ist der Dienst-Deckel gerissen, kommt ein nutzbarer Code nur
         noch von einer Herkunft vorbei, die genau dieser Code mit seinem jetzigen Faktor nach vollständiger Anmeldung
         vermerkt hat — dann nur je Herkunft gezählt (wie der Betreibercode), sonst wie bisher. Anker vor dem Warten. */
      let leitungGetrennt = false;
      if (nutzbar) {
        let anker = null;
        if (leitungStufe2Moeglich(k)) {
          try { anker = betreiberAnker(neuS, await rollenFaktorKennung(store, neuS)); }
          catch { anker = null; }
        }
        if (await sperrAuswertungenAbwarten(k)) {
          durchlassen = gueltigeDurchlassen(k);
          if (!durchlassen) leitungGetrennt = leitungStufe2Durchlassen(k, anker);
        }
      }
      /* Stufe 2 (Dienst-Deckel gerissen): eine bekannte Betreiberherkunft desselben Codes mit demselben Faktor (schutz.mjs,
         §4.8; Vorgabe aus). Der Anker wird VOR dem Warten gelesen: zwischen Warten und Entscheidung kein await. */
      if (betreiberNutzbar) {
        let anker = null;
        if (betreiberStufe2Moeglich(k)) {
          try { anker = betreiberAnker(neuS, await betreiberFaktorKennung(store, neuS)); }
          catch { anker = null; }
        }
        if (await sperrAuswertungenAbwarten(k)) betreiberGetrennt = gueltigeDurchlassen(k) || betreiberStufe2Durchlassen(k, anker);
      }
      const nurHerkunft = betreiberGetrennt || leitungGetrennt ? { nurHerkunft: true } : {};
      /** @type {any} */
      let b = { frei: true };
      if (!durchlassen) {
        const gezaehlt = sperrAuswertungBeginnen(k);
        try {
          b = await bremse("anmelden", k, betreiberGetrennt || leitungGetrennt ? null : zielRaum, nurHerkunft);
          /* Ein Ausfall der Zählerablage bleibt nicht stumm (WP-46). */
          if (b.fehler) await protokoll("anmelden", k, "bremse-ausfall", b.fehler);
          if (!b.frei) {
            sperrversuchZaehlen(k, b.wartet, { ohneEigeneSperre: !!b.dimension });
            gezaehlt();
            await protokoll("anmelden", k, "gebremst", `${b.grund}${b.dimension ? ` (${b.dimension})` : ""}`);
            if (b.dimension === "gesamt") anmeldeflutVermerken();
            return zuVielAntwort(b.wartet);
          }
          /* Die zweite Grenze im Prozessspeicher, wie bei anmelden-konto: Sie
             kann nicht ausfallen und deckelt auch das Gesamtaufkommen, wenn die
             Hauptbremse degradiert nur noch je Herkunft zählt. */
          const nb = notbremse("anmelden", k, nurHerkunft);
          if (!nb.frei) {
            sperrversuchZaehlen(k, nb.wartet, { ohneEigeneSperre: true });
            gezaehlt();
            await protokoll("anmelden", k, "notbremse", nb.dimension || null);
            if (nb.dimension === "gesamt") anmeldeflutVermerken();
            return zuVielAntwort(nb.wartet);
          }
        } finally {
          gezaehlt();
        }
      }
      if (!zugangscode || String(zugangscode).length < 6)
        return antwort({ fehler: "Zugangscode fehlt oder ist zu kurz." }, 400);

      let eintrag = eintragV;
      if (!eintrag) {
        // Verzögerung je unbekanntem Code: verlangsamt Rateversuche zusätzlich zur Bremse. Eine gleiche Dauer
        // für gültige Codes ist nicht das Ziel (deren Antwort unterscheidet sich ohnehin im Status).
        await new Promise((r) => setTimeout(r, 240));
        await protokoll("anmelden", k, "abgewiesen");
        return antwort({ fehler: "Unbekannter Zugangscode.",
          ...(b.uebrig !== undefined && b.uebrig <= 3
            ? { hinweis: `Noch ${b.uebrig} Versuche, dann ist der Zugang kurz gesperrt.` } : {}) }, 401);
      }

      /* Gesperrt? Ein zurückgezogener Zugang bleibt als Eintrag stehen,
         damit derselbe Code nicht später erneut vergeben wird. */
      if (widerrufUnklar) {
        await protokoll("anmelden", k, "fehler", "Widerrufbuch nicht prüfbar");
        return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte später erneut versuchen." }, 503);
      }
      if (eintrag.gesperrt) {
        await protokoll("anmelden", k, "abgewiesen", "gesperrt");
        return antwort({ fehler: "Dieser Zugang wurde zurückgezogen.",
          text: "Bitte wende dich an die Organisationsleitung." }, 403);
      }

      /* Abgelaufen? Selbst angelegte Testbetriebe tragen ein Enddatum. Bis
         hierher wurde es geschrieben und nie gelesen — der Testzeitraum war
         damit unbegrenzt. */
      if (eintrag.laeuftAb && new Date(eintrag.laeuftAb).getTime() < Date.now()) {
        await protokoll("anmelden", k, "abgewiesen", "abgelaufen");
        return antwort({ fehler: "Der Testzeitraum ist abgelaufen.",
          text: "Melde dich bei uns, wenn du weitermachen möchtest — die Daten sind noch da." }, 403);
      }
      if (erstanmeldefristVersaeumt(eintrag)) {
        await protokoll("anmelden", k, "abgewiesen", "Frist für die erste Anmeldung abgelaufen");
        return antwort({ fehler: "Die Frist für die erste Anmeldung ist abgelaufen.",
          text: "Bitte lass dir den Zugang neu erteilen." }, 403);
      }

      /* Eine Rolle, die es nicht gibt (Commit D1e): keine Sitzung. Vor dem
         Nachtragen der Betriebsbindung und vor dem Umschlüsseln — die
         Absage verändert nichts. Die Antwort nennt die Rolle nicht. */
      /* E7-W: Der Code einer hinterlegten Vertretung (Rolle `freigabe`) ist nur mit dem Schalter bekannt — und öffnet
         auch dann nur den Faktor und den Verlustweg (unten), nie eine Sitzung. */
      const vertretungsCode = eintrag.rolle === VERTRETUNG_ROLLE && vertretungswegAn();
      if (!sitzungsRolleBekannt(eintrag.rolle) && !vertretungsCode) {
        await protokoll("anmelden", k, "abgewiesen", "unbekannte Rolle");
        return antwort({ fehler: "Dieser Zugang ist nicht nutzbar.",
          text: "Bitte wende dich an die Organisationsleitung." }, 403);
      }

      /* E-D1 / Befund F-0 (Betreiberentscheidung 2026-11-13, lib/erstleitung.mjs): Ein gewöhnlicher Leitungscode OHNE
         Person öffnet keinen Zugang mehr. Bis hierher bekam er eine Sitzung mit vollen Leitungsrechten (wirksameRolle
         übernahm die Rolle des Codes) — auch in einem Betrieb mit Personen. Jetzt: keine Sitzung, vor jedem
         Faktorschritt und vor jedem Schreiben. Ausgenommen: Demozugänge, Betreiber, personengebundene Codes und der
         Erstanmeldecode (er legt die Person an, bevor eine Sitzung entsteht; unten). */
      if (leitungscodeOhnePerson(eintrag) && await erstleitungStreng(store, eintrag.bestand, eintrag.mandantId)) {
        await protokoll("anmelden", k, "abgewiesen", "Leitungscode ohne Person");
        return antwort({ ...OHNE_PERSON_ANTWORT }, 403);
      }

      /* Eine Betreitersitzung läuft kürzer ab. Wer Datenräume anlegen kann,
         soll nicht zwölf Stunden lang auf einem fremden Rechner offen sein —
         die Dauer zur Rolle steht in lib/sitzungen.mjs (dauerFuer). */
      /* Der Code trägt die Kennung seines Betriebs. Zeigt seine Position
         nicht mehr darauf, gilt er nicht. Ein alter Code ohne Kennung in
         einem Raum mit genau einem Betrieb bekommt sie hier einmalig;
         in Räumen mit mehreren Betrieben wird nicht geraten. */
      /* Lastgrenzen für GÜLTIGE Codes (WP-47). Der Code war richtig; es geht
         nicht ums Raten, sondern darum, die Sitzungsablage und das Lesen des
         Bestands vor einer Welle zu schützen. Betreiberzugänge zählen nicht mit.
           1. je Code (Review-Auflage M1): Eine Skriptschleife mit dem eigenen
              Code verbraucht nur ihr eigenes Kontingent — sie erreicht die
              Grenze des Betriebs nicht und sperrt keine Kolleginnen.
           2. je Betrieb: die großzügige Grenze gegen eine echte Welle.
         Beide VOR dem Lesen des Bestands (Review-Auflage M3): Eine Abweisung
         kostet kein teures Lesen mehr. Die Kennung des Betriebs kommt deshalb
         aus dem Konto (bestand|mandantId), nicht aus der Bindungsprüfung.
         Bei einer Abweisung werden nur die Vermerke dieses Versuchs bei Ziel
         und Gesamt zurückgenommen (ein gültiger Code ist kein Rateversuch und
         soll den Betrieb nicht füllen); die Herkunft bleibt gezählt — entlastet
         wird sie nur bei einer gelungenen Anmeldung. Protokolliert wird die
         Abweisung, die eine Sperre setzt (`neu`); /gesund zählt jede. */
      if (eintrag.rolle !== "betreiber") {
        const lastAbweisung = async (bl, text) => {
          if (!durchlassen) {
            await vermerkeZuruecknehmen(b);
            /* Nur je Herkunft gezählt: am Gesamtzähler gibt es nichts zurückzunehmen. */
            if (!leitungGetrennt) notentlasten("anmelden", k, { nurGesamt: true });
          }
          ereignis("429-last");
          if (bl.neu) await protokoll("anmelden", k, "gebremst", text);
          return zuVielAntwort(bl.wartet);
        };
        const bCode = lastbremse("anmelden-code", kennungCode(fund.schluessel));
        if (!bCode.frei) return lastAbweisung(bCode, "Lastgrenze je Code");
        const bLast = lastbremse("anmelden-erfolg", kennungRaum(`${eintrag.bestand}|${eintrag.mandantId ?? ""}`));
        if (!bLast.frei) return lastAbweisung(bLast, "Lastgrenze gelungener Anmeldungen");
      }
      /* W225: Lesezeitpunkt des Bestands = Beginn der Bindung der Sitzung (betriebsfolge.mjs, bindungSeit): Wird der
         Betrieb zwischen diesem Lesen und dem Anlegen der Sitzung entfernt (auch wieder eingefügt), gilt sie nicht. */
      const gelesenAmC = Date.now();
      /* Lesezugriffe begrenzen (lib/lesegrenze.mjs), je Code und getrennt von den Abrufen der Oberfläche. VOR dem zweiten
         Faktor: Eine Absage verbraucht keinen Faktorcode, und die Vermerke dieses Versuchs werden zurückgenommen — sie
         zählt nicht als Fehlversuch. */
      if (eintrag.rolle !== "betreiber") {
        try {
          ctx.lesen = { frei: await lesenBelegen(lesekosten((await raumGroesseAblage(store, eintrag.bestand)) ?? undefined),
            { schreibend: true, sitzung: `anmelden:${kennungCode(fund.schluessel)}`,
              betrieb: `anmelden:${eintrag.bestand}|${eintrag.mandantId ?? ""}` }) };
        } catch (e) {
          if (/** @type {any} */ (e).code !== LESEN_BELEGT) throw e;
          if (!durchlassen) {
            await vermerkeZuruecknehmen(b);
            notentlasten("anmelden", k, nurHerkunft);
          }
          return antwort({ fehler: "Gerade sind sehr viele Anfragen unterwegs.",
            text: "Bitte in einigen Sekunden noch einmal anmelden.", code: LESEN_BELEGT }, 503,
          { "retry-after": String(/** @type {any} */ (e).wartet || 3) });
        }
      }
      const gelesenC = eintrag.rolle === "betreiber" ? null : await bestandLesen(store, eintrag.bestand);
      const bindungC = codeBindung(gelesenC && gelesenC.bestand, eintrag);
      if (!bindungC.ok) {
        await protokoll("anmelden", k, "abgewiesen", bindungC.grund);
        return antwort({ fehler: "Dieser Zugang passt nicht mehr zu seinem Betrieb.",
          text: "Bitte wende dich an die Organisationsleitung." }, 403);
      }
      /* W225 (Betreibervorgabe 07.12.): Ein Code mit Kennung folgt seiner Kennung, nicht der gespeicherten Stelle. Wurde
         davor gelöscht oder umsortiert, gilt ab hier die JETZIGE Stelle — für Rolle, zweiten Faktor und Sitzung; sie wird
         unten am Code nachgetragen. */
      /* S1 (rueckkehr.mjs): Ruht der Zugang der Person nach einer Sperre, beginnt keine Anmeldung — auch keine
         Einrichtung eines zweiten Faktors und keine Freigabe. */
      if (eintrag.rolle !== "betreiber" && (eigenerMandant(gelesenC && gelesenC.bestand,
        { betrieb: bindungC.betrieb ?? eintrag.betrieb ?? 0, mandantId: bindungC.mandantId })
        ?.personen || []).some((p) => p && p.zugangRuht && String(p.id) === String(eintrag.person))) {
        await protokoll("anmelden", k, "abgewiesen", "Zugang ruht nach Sperre");
        return antwort({ fehler: "Dieser Zugang ruht.",
          text: "Bitte wende dich an die Organisationsleitung." }, 403);
      }
      const betriebGespeichertC = eintrag.betrieb ?? 0;
      const stelleNeuC = eintrag.rolle !== "betreiber" && !!eintrag.mandantId && Number.isInteger(bindungC.betrieb)
        && bindungC.betrieb !== betriebGespeichertC;
      if (stelleNeuC) eintrag = { ...eintrag, betrieb: bindungC.betrieb };
      /* E-D1 / F-0 auch für einen alten Code OHNE Kennung (vor Oktober 2026): Erst die Bindung nennt den Betrieb, also
         erst hier die Frage nach dem strengen Regime — mit derselben Kennung, die die Sitzung tragen würde. */
      if (!eintrag.mandantId && leitungscodeOhnePerson(eintrag)
        && await erstleitungStreng(store, eintrag.bestand, bindungC.mandantId)) {
        await protokoll("anmelden", k, "abgewiesen", "Leitungscode ohne Person");
        return antwort({ ...OHNE_PERSON_ANTWORT }, 403);
      }
      /* Zweiter Faktor für Betreibercodes (WP-32b, lib/betreiber-zweifaktor.mjs):
         Einrichten, Abschalten und — wenn eingerichtet — Pflicht beim Anmelden.
         SI-P4: derselbe Weg für Leitung, Planung und Kunde. Maßgeblich ist die
         Rolle des Codes ODER die wirksame Rolle seiner Person im Betrieb — ein
         Mitarbeitercode, dessen Person Leitung ist, hat Leitungsrechte und
         bekommt deshalb auch den zweiten Faktor (fail-closed). Andere Rollen
         kennen keine Aktion. */
      let zfAktiv = null;
      let zfKennung = null;
      const rolleWirksamC = eintrag.rolle === "betreiber" ? "betreiber"
        : wirksameRolle({ rolle: eintrag.rolle, person: eintrag.person ?? null, betrieb: eintrag.betrieb ?? 0,
          mandantId: bindungC.mandantId }, gelesenC && gelesenC.bestand);
      if (eintrag.rolle === "betreiber") {
        const zf = await betreiberZweifaktor({ store, k, rumpf, codeSchluessel: neuS,
          kontoSchluessel: fund.schluessel, altSchluessel: altS, name: eintrag.name, nurHerkunft: betreiberGetrennt });
        if (zf.antwort) return zf.antwort;
        zfAktiv = !!zf.aktiv;
        zfKennung = zf.faktorKennung ?? null;
      } else if (vertretungsCode) {
        /* E7-W: nur Faktor einrichten und im Verlustweg freigeben oder ablehnen; jede andere Anfrage endet hier. */
        const nurSo = () => antwort({ fehler: "Dieser Zugang öffnet keine Sitzung, nur Freigaben im Verlustweg.",
          zweifaktor: "nur-freigabe" }, 403);
        if (!["beginnen", "bestaetigen", "verlust-freigeben", "verlust-ablehnen"].includes(String(rumpf.zweifaktorAktion || ""))) {
          await protokoll("anmelden", k, "abgewiesen", "Vertretung: keine Sitzung");
          return nurSo();
        }
        const zf = await rollenZweifaktor({ store, k, rumpf, codeSchluessel: neuS,
          kontoSchluessel: fund.schluessel, altSchluessel: altS, name: eintrag.name,
          faktorVermerkt: eintrag.zweiterFaktor === true, pflichtErzwungen: true, ersteinrichtung: false,
          verlustKontext: { eintrag, bestand: gelesenC ? gelesenC.bestand : null, mandantId: bindungC.mandantId,
            rolleWirksam: VERTRETUNG_ROLLE } });
        if (zf.antwort) return zf.antwort;
        return nurSo();
      } else if (zweifaktorRolle(eintrag.rolle) || zweifaktorRolle(rolleWirksamC)) {
        const zf = await rollenZweifaktor({ store, k, rumpf, codeSchluessel: neuS,
          kontoSchluessel: fund.schluessel, altSchluessel: altS, name: eintrag.name, nurHerkunft: leitungGetrennt,
          faktorVermerkt: eintrag.zweiterFaktor === true,
          /* OPT-1: Zugang aus der Ersteinrichtung — Faktor Pflicht; ein verbrauchter kommt hier nie an. */
          pflichtErzwungen: ersteinrichtungOffen(eintrag) || eintrag.faktorPflicht === true,
          ersteinrichtung: ersteinrichtungOffen(eintrag),
          /* WR-3: Verlustfall und Vier-Augen-Freigabe (lib/kontowiederherstellung-zugang.mjs) — Raum, Betrieb,
             Person, wirksame Rolle und Einheit aus dem gespeicherten Bestand, nie aus der Anfrage. */
          verlustKontext: { eintrag, bestand: gelesenC ? gelesenC.bestand : null, mandantId: bindungC.mandantId,
            rolleWirksam: rolleWirksamC } });
        if (zf.antwort) return zf.antwort;
        zfAktiv = !!zf.aktiv;
        zfKennung = zf.faktorKennung ?? null;
      } else if (rumpf.zweifaktorAktion) {
        return antwort({ fehler: "Einen zweiten Faktor gibt es nur für Betreiber-, Leitungs-, Planungs- und Kundenzugänge." }, 400);
      }
      /* A-3 (Betreiberentscheidung 2026-11-13, lib/erstleitung.mjs): Ein Erstanmeldecode legt bei seiner ersten
         gelungenen Anmeldung die erste Leitungsperson des leeren Betriebs an — auf dem Server, unter der Sperre des
         Raums, dauerhaft — und wird dabei an sie gebunden. Erst danach entsteht die Sitzung; scheitert ein Schritt,
         entsteht keine. Gleichzeitige Versuche und Wiederholungen finden den eingelösten Zugang und melden sich als
         dieselbe Person an. Nur dieser Vermerk löst das aus; ein Code ohne ihn legt nie eine Person an. */
      if (erstleitungsZugang(eintrag)) {
        /* Review 227f633e, Punkt 3: Die Gültigkeit des Vermerks wird beim Einlösen geprüft, nicht nur beim Ausstellen. */
        if (erstleitungAbgelaufen(eintrag)) {
          await protokoll("anmelden", k, "abgewiesen", "Erstanmeldung: abgelaufen");
          return antwort({ fehler: "Dieser Zugang ist abgelaufen.",
            text: "Bitte wende dich an den Betreiber." }, 403);
        }
        const el = erstleitungOffen(eintrag)
          ? await erstleitungEinloesen(store, { schluessel: fund.schluessel })
          : (erstleitungUngueltig(eintrag) ? { ok: false, grund: "belegt" } : { ok: true, eintrag, angelegt: false });
        if (!el.ok) {
          if (el.grund === "belegt" || el.grund === "betrieb") {
            await protokoll("anmelden", k, "abgewiesen", `Erstanmeldung: ${el.grund}`);
            return antwort({ fehler: "Dieser Zugang ist nicht mehr gültig.",
              text: "Der Betrieb ist bereits eingerichtet. Bitte wende dich an den Betreiber." }, 403);
          }
          await protokoll("anmelden", k, "fehler", `Erstanmeldung: ${el.grund}`);
          return antwort({ fehler: "Die Anmeldung konnte gerade nicht abgeschlossen werden.",
            text: "Bitte gleich noch einmal versuchen." }, 503);
        }
        /* Rolle, Raum und Betrieb dürfen sich dabei nicht verändert haben (fail-closed). */
        /* Während der Erstanmeldung gesperrt: abgewiesen wie jeder gesperrte Zugang (die Bindung blieb, die Sperre auch). */
        if (el.eintrag && el.eintrag.gesperrt) {
          await protokoll("anmelden", k, "abgewiesen", "gesperrt");
          return antwort({ fehler: "Dieser Zugang wurde zurückgezogen.",
            text: "Bitte wende dich an die Organisationsleitung." }, 403);
        }
        if (!el.eintrag || el.eintrag.rolle !== eintrag.rolle || el.eintrag.bestand !== eintrag.bestand
          || el.eintrag.gesperrt || (el.eintrag.betrieb ?? 0) !== betriebGespeichertC
          || el.eintrag.mandantId !== eintrag.mandantId) {
          await protokoll("anmelden", k, "fehler", "Erstanmeldung: Zugang verändert");
          return antwort({ fehler: "Die Anmeldung konnte gerade nicht abgeschlossen werden.",
            text: "Bitte gleich noch einmal versuchen." }, 503);
        }
        eintrag = stelleNeuC ? { ...el.eintrag, betrieb: bindungC.betrieb } : el.eintrag;
        if (el.angelegt) {
          /* Nur Kennungen: Raum, Betrieb, Person — keine Namen, keine Adressen. */
          await protokoll("anmelden", k, "erfolg", `Erstanmeldung: Leitungsperson angelegt · ${eintrag.bestand}`,
            { rolle: "leitung", person: el.personId, mandantId: bindungC.mandantId, verfahren: "code" });
        }
      }
      if (stelleNeuC) {
        try {
          /* Nur wenn der Code noch dieselbe Kennung trägt (merge-sicher, konten.mjs kontoAendern). */
          await kontoAendern(store, fund.schluessel, (f) => (f && f.mandantId === bindungC.mandantId
            ? { ...f, betrieb: bindungC.betrieb, stelleNachgetragen: new Date().toISOString() } : f));
        } catch { /* darf keine Anmeldung scheitern lassen; die Kennung gilt ohnehin */ }
      }
      if (bindungC.migrieren) {
        try {
          /* Merge-sicher (konten.mjs, kontoAendern): nur die Bindung am frischen Stand — eine gleichzeitige Sperre bleibt. */
          await kontoAendern(store, fund.schluessel, (f) => (f ? { ...f, mandantId: bindungC.mandantId,
            gebunden: new Date().toISOString() } : f));
        } catch { /* darf keine Anmeldung scheitern lassen; beim nächsten Mal erneut */ }
      }
      if (eintrag.rolle !== "betreiber" && eintrag.demo !== true && bindungC.mandantId) {
        const zugAnm = await vertragszugriffLaden(store, {
          raum: eintrag.bestand,
          mandantId: String(bindungC.mandantId),
          rolle: rolleWirksamC || eintrag.rolle,
          zweck: "lesen",
          quelle: "sitzung",
          heute: heuteBerlin(),
          schalterAn: true,
        });
        if (!zugAnm.erlaubt) {
          await protokoll("anmelden", k, "abgewiesen", `Vertragszugriff anmelden: ${zugAnm.code || zugAnm.status}`);
          return antwort({
            fehler: zugAnm.grund,
            code: zugAnm.code,
            ...(zugAnm.leseUndExportNur ? { leseUndExportNur: true } : {}),
            ...(zugAnm.exportEnde ? { exportEnde: zugAnm.exportEnde } : {}),
          }, zugAnm.status);
        }
      }
      const { token, gueltigBis } = await sitzungAnlegen({
        bestand: eintrag.bestand, name: eintrag.name, rolle: eintrag.rolle,
        person: eintrag.person ?? null, betrieb: eintrag.betrieb ?? 0,
        mandantId: bindungC.mandantId,
        ...(eintrag.rolle === "betreiber" ? {} : { bindungSeit: gelesenAmC }),
        /* Die Prüfsumme des eigenen Zugangs mitführen: Nur so lässt sich
           beim Sperren aller Zugänge der eigene aussparen. */
        konto: fund.schluessel,
        /* Für die einheitsgenaue Schreibprüfung der Schichtverantwortung. */
        einheit: eintrag.einheit ?? eintrag.gruppe ?? null,
        /* Ein Demozugang bleibt auch mit Code ein Demozugang: keine Verwaltungswege (Betreiberentscheidung D.2). */
        ...(eintrag.demo === true ? { demo: true } : {}),
        /* SI-P4: Die Sitzung entstand mit bestandenem zweitem Faktor — Grundlage für „Zugang merken“. */
        ...(zfAktiv === true ? { zweifaktor: true } : {}),
        /* B-3 (Entscheidung 04.12. Nr. 6 a): ein Platzhaltercode ist nicht personengebunden (lib/platzhalter.mjs). */
        ...(platzhalterZugang(eintrag) ? { platzhalter: true } : {}),
      }, dauerFuer(eintrag.rolle));
      /* Nachweis, dass dieser Code wirklich jemandem vorliegt (lib/eigensperre.mjs) — vor dem Umschlüsseln, damit er
         mitwandert. */
      await anmeldungNachweisen(store, fund.schluessel, eintrag);
      /* Über den alten Schlüssel gefunden und ein Pfeffer ist da: still
         umschlüsseln. So wandert der Bestand ohne Sammelvorgang hinüber —
         jeder Code beim ersten Anmelden nach der Umstellung. */
      try {
        if (fund.umschluesseln) {
          /* Unter dem neuen Schlüssel ablegen, den alten stehen lassen —
             löschen könnte einen parallel laufenden Zugriff treffen. Er
             wird beim nächsten Sperren mit erfasst. */
          /* Vom FRISCHEN Stand des alten Eintrags, und einen schon vorhandenen neuen nie überschreiben (merge-sicher:
             eine gleichzeitige Sperre geht nicht verloren, konten.mjs kontoAendern). */
          const frisch = (await kontoLesenStreng(store, fund.schluessel)) || eintrag;
          const { ersetztDurch: _weg, ...ohneZeiger } = frisch; // eslint-disable-line no-unused-vars
          await kontoAendern(store, ablageSchluessel(zugangscode),
            (g) => g || { ...ohneZeiger, umgeschluesselt: new Date().toISOString() });
          /* Die Sitzung trägt noch den alten Schlüssel (konto: fund.schluessel), und ein Kalender-Feed
             aus ihr trägt ihn als Herkunft. Damit eine Sperre des neuen Eintrags auch ihn trifft, vermerkt
             der alte, wer ihn ersetzt (WP-24, Review-Befund 3); feedherkunft.mjs folgt dem Vermerk. */
          await kontoAendern(store, fund.schluessel, (f) => (f ? { ...f, ersetztDurch: ablageSchluessel(zugangscode) } : f));
        } else {
          /* Aus dem Sammelblob auf einen Einzelschlüssel heben. */
          await kontoVereinzeln(store, fund.schluessel);
        }
      } catch { /* darf keine Anmeldung scheitern lassen */ }

      /* Nach einer gelungenen Anmeldung nur die EIGENEN Vermerke zurücknehmen — und nur, wenn dieser Versuch gezählt
         wurde. Ein durchgelassener Code hat nichts gezählt und löscht nichts (SI-P7): keine Fehlversuche, keine Sperre. */
      if (!durchlassen) {
        if (nutzbar) {
          /* Ein nutzbarer Code, der nicht durchgelassen wurde (harte Sperre, Dienst-Deckel): nur die eigenen Vermerke
             zurück, nie Zähler, Sperre oder Stufe der Herkunft löschen (SI-P7, Review 5). */
          await vermerkeZuruecknehmen(b);
          notentlasten("anmelden", k, leitungGetrennt ? { nurHerkunft: true } : {});
        } else await entlasten("anmelden", k, b);
      }
      /* ABN-S2-a Stufe 2 (§4.8): nur nach Code UND zweitem Faktor; ohne Wirkung, solange die Ausnahme aus ist. */
      if (eintrag.rolle === "betreiber" && zfAktiv === true)
        betreiberHerkunftMerken(k, { anker: betreiberAnker(neuS, zfKennung), konten: [neuS, fund.schluessel, altS] });
      /* Dasselbe für eine wirksame Leitung mit bestandenem zweitem Faktor; ist der Code keine Leitung mehr oder ohne
         Faktor angemeldet, gelten seine vermerkten Herkünfte nicht mehr. */
      else if (rolleWirksamC === "leitung" && zfAktiv === true)
        leitungHerkunftMerken(k, { anker: betreiberAnker(neuS, zfKennung), konten: [neuS, fund.schluessel, altS] });
      else if (eintrag.rolle !== "betreiber") leitungHerkunftWiderrufen([neuS, fund.schluessel, altS]);
      await protokoll("anmelden", k, "erfolg", eintrag.rolle);
      return antwort({ token, name: eintrag.name, rolle: eintrag.rolle,
        person: eintrag.person ?? null, betrieb: eintrag.betrieb ?? 0,
        hinweis: eintrag.hinweis || null, gueltigBis,
        ...(eintrag.demo === true ? { demo: true } : {}),
        ...(zfAktiv === null ? {} : { zweifaktor: zfAktiv }),
        /* SI-P4: Darf die Oberfläche den Zugang auf dem Gerät merken? Leitung, Planung, Kunde nur mit aktivem
           zweitem Faktor, Betreiber nie. Fehlt die Angabe, merkt die Oberfläche nicht (src/speicher.js). */
        merkenErlaubt: merkenErlaubt([eintrag.rolle, rolleWirksamC], zfAktiv === true) });
    }

    /* ------------------------- Ab hier angemeldet -------------------- */
    /* Der Bestand wird je Anfrage höchstens einmal gelesen. Die Rolle der
       Sitzung ergibt sich aus der Person im Betrieb (siehe wirksameRolle),
       und dafür braucht es ihn schon, bevor ein Endpunkt ihn selbst holt. */
    let s0 = null;
    let bestandGelesen;
    const lesend = req.method === "GET" || req.method === "HEAD";
    /* Streng gelesen (H1, WP-45): Was hier gelesen wird, geht als Bestand mit
       Stand (etag) an die Oberfläche — und kommt mit demselben Stand zurück.
       Bis November 2026 las dieser Weg mild: Eine einzelne unlesbare Scherbe
       fehlte in der Antwort, der etag war trotzdem gültig. War die Scherbe
       beim Speichern wieder lesbar, galt der Stand als unverändert, und der
       Client-Stand ohne diesen Monat ersetzte den gespeicherten — der Monat
       war gelöscht. Jetzt: lieber 503 als ein Bestand mit Lücke. Für den
       ganzen Raum, solange die Scherbe unlesbar ist; so fällt der Schaden
       auch auf, statt still Monate zu verschlucken.

       Mild gelesen wird nur noch, wo nie ein Bestand zurückgeschrieben wird
       und nur Kern-Felder gebraucht werden: Codebindung beim Anmelden und
       bei Demo und Zugängen (unten/oben in dieser Datei), die Zustellung
       nach dem Speichern, Kalender, Zustellung, Betriebsauswahl,
       Arbeitssitzung, Provisionierung und Einrichten — dort führt ein
       Lesefehler über `voruebergehend` zu 503, eine Lücke in den Monaten
       spielt keine Rolle. */
    /* Das Laden der Oberfläche liest den Stand geteilt (standGeteilt): Auf diesem Weg wird der Bestand nur gelesen, nie
       verändert (das Ergebnis ist tief eingefroren). Seinen eigenen Anteil der Lesegrenze belegt der Weg unten, sobald die
       wirksame Rolle feststeht. */
    const geteiltLesenPfad = pfad === "bestand" && req.method === "GET";
    const bestandJetzt = async () => {
      if (bestandGelesen === undefined && geteiltLesenPfad) bestandGelesen = await standGeteilt(req, store, s0);
      if (bestandGelesen === undefined) await lesenAnmelden(ctx, req, store, s0, !lesend);   // Lesezugriffe begrenzen (lib/lesegrenze.mjs)
      if (bestandGelesen === undefined) bestandGelesen = await bestandLesenStreng(store, s0.bestand);
      return bestandGelesen;
    };
    /* Messung 2026-11-29 (docs/acc45/WP48-TEILSPEICHERUNG.md 7.11): Die Sitzungsprüfung braucht nur Felder des Kerns
       (Betrieb, Personen, Rolle — mandantPruefen, sitzungPersonGilt, wirksameRolle). Die Schreibwege unten, die unter der
       Raumsperre ohnehin den ganzen Bestand streng lesen (PUT /bestand, POST /stempeln, mit Schalter der Teilweg und der
       Löschlauf), lasen ihn hier ein erstes Mal ganz — gut ein Drittel ihrer Laufzeit. Ebenso das Verwerfen einer
       Korrektur (POST /monatsabschluss), das sonst den Bestand während der ganzen Anfrage doppelt hielte. Für sie liest die Sitzungsprüfung
       nur den Kern (streng, dieselbe Klammer). Eine unlesbare Scherbe wird dort weiter unter der Sperre erkannt (503);
       alle anderen Wege lesen wie bisher. */
    const nurKernFuerSitzung = (pfad === "bestand" && req.method === "PUT") || (pfad === "stempeln" && req.method === "POST")
      || (pfad === "monatsabschluss" && req.method === "POST" && !!rumpf && rumpf.aktion === "korrektur-verwerfen")
      || ((pfad === "bestand/teile" || pfad === "loeschlauf") && req.method === "POST" && teilwegAn());
    let kernGelesen;
    /* Die übrigen Abschlussaktionen: Ab einer Größe, bei der der Bestand nicht zweimal in den Heap passt (Sitzungsprüfung und
       Lesen unter der Sperre), liest die Sitzungsprüfung ebenfalls nur den Kern; kleinere Bestände lesen wie bisher. */
    const abschlussAktion = pfad === "monatsabschluss" && req.method === "POST" && !nurKernFuerSitzung;
    /* Das Lesen des ganzen Bestands für die Antwort (GET /api/bestand, Monat nachladen): Passt er nicht in den Heap, wird vor dem
       Lesen abgesagt (503, nichts gelesen). */
    const ganzLesenPfad = req.method === "GET" && (pfad === "bestand" || /^bestand\/monat\//.test(pfad));
    const sitzungsBestand = async () => {
      if (ganzLesenPfad && bestandGelesen === undefined) await platzFuerGanzenStand(store, s0.bestand);
      if (bestandGelesen !== undefined || (!nurKernFuerSitzung && !(abschlussAktion && await bestandGrossFuerZweimal(store, s0.bestand)))) return bestandJetzt();
      /* Stempeln: Gleichzeitige Sitzungsprüfungen desselben Raums teilen sich ein Lesen des Kerns und damit einen Platz
         in der Lesegrenze (lib/gemeinsam-lesen.mjs) — sonst füllt ein Schichtwechsel die Reihe des Betriebs. */
      if (kernGelesen === undefined && pfad === "stempeln") {
        kernGelesen = await gemeinsamLesen(`kern:${s0.bestand}`, async () => {
          const anteil = { lesen: /** @type {any} */ (null) };
          /* Je Raum läuft höchstens ein solches Lesen; die Lesegrenze zählt es für sich. */
          await lesenAnmelden(anteil, req, store, s0, true, true,
            { sitzung: `kern:${s0.bestand}`, betrieb: `${s0.bestand}|kern` });
          try { return await bestandKernLesenStreng(store, s0.bestand, { geteilt: true }); } finally { anteil.lesen.frei(); }
          /* Je Konto begrenzt (auch über mehrere Sitzungen): Eines allein füllt die Reihe des Raums nicht. */
        }, { anteil: `${s0.bestand}|${s0.konto || s0.herkunft?.accountId || `${s0.mandantId ?? s0.betrieb}|${s0.person ?? s0.rolle}`}` });
      }
      if (kernGelesen === undefined) await lesenAnmelden(ctx, req, store, s0, !lesend);
      if (kernGelesen === undefined) kernGelesen = await bestandKernLesenStreng(store, s0.bestand, { geteilt: true });
      return kernGelesen;
    };

    /* Technisch gültig ist nicht fachlich gültig: Eine Sitzung, die aus
       einem Konto entstand, trägt einen Herkunftsanker — und der wird
       gegen Account, Mitgliedschaft und Generation geprüft. Beides passiert
       im einen Prüfpunkt (arbeitssitzung.mjs, arbeitssitzungLesen), derselbe
       wie in allen anderen Pfaden. Eine Sitzung aus einem Zugangscode hat
       keinen Anker und kostet dabei keinen einzigen zusätzlichen Lesevorgang.
       Nur dieser Pfad nimmt Sicherungsschlüssel an; seine Positivliste
       unten begrenzt sie auf das Lesen. Ein widerrufener Sicherungsschlüssel bekommt eine erkennbare
       Absage mit Grund (SI-P1); jede andere Sitzung sieht nur „Nicht angemeldet". */
    const lese = await arbeitssitzungLesen(req, { store, sicherungsschluessel: true,
      bestandLader: (sx) => { s0 = sx; return sitzungsBestand(); } });
    if (!lese.sitzung) {
      if (lese.vertragsSperre) {
        await protokoll("lesen", kennung(req, null), "abgewiesen",
          `sitzung: ${String(lese.vertragsSperre.code || lese.grund).slice(0, 32)}`);
        return antwort({
          fehler: lese.vertragsSperre.fehler,
          code: lese.vertragsSperre.code,
          ...(lese.vertragsSperre.leseUndExportNur ? { leseUndExportNur: true } : {}),
          ...(lese.vertragsSperre.exportEnde ? { exportEnde: lese.vertragsSperre.exportEnde } : {}),
        }, lese.vertragsSperre.status);
      }
      if (lese.abgewiesen) {
        await protokoll("schreiben", kennung(req, null), "abgewiesen",
          `sitzung: ${String(lese.grund).slice(0, 24)}`);
      }
      /* SI-P1: Ein widerrufener Sicherungsschlüssel bekommt eine erkennbare Absage mit Grund, damit eine
         Sicherungsautomatisierung nicht stumm ausfällt. Der Grund steht nie im Protokoll mit dem Schlüssel. */
      if (lese.widerruf) {
        return antwort({ fehler: "Sicherungsschlüssel widerrufen.", widerrufen: true,
          grund: lese.widerruf.grund, seit: lese.widerruf.am,
          text: `${lese.widerruf.text} Dieser Schlüssel gilt nie wieder. Bitte lege in der App einen neuen Sicherungsschlüssel an und trage ihn in der Sicherung ein.` }, 401);
      }
      return antwort({ fehler: "Nicht angemeldet." }, 401);
    }
    s0 = lese.sitzung;
    const s = (s0.nurSicherung || s0.rolle === "betreiber"
      || s0.person === null || s0.person === undefined) ? s0
      : { ...s0, rolle: wirksameRolle(s0, (await sitzungsBestand())?.bestand) };
    /* E-D2 hinter dem Schalter (lib/erstleitung.mjs, erstleitungStreng): Nur in einem Bestandsbetrieb (weder Regime-
       noch Erstanmeldemarke) und bei ausgeschaltetem CENTRIC_ERSTLEITUNG_STRENG gilt beim Schreiben noch die alte
       Ausnahme „leerer Betrieb“ (rechte.mjs, rollenwechselErlaubt). Ein neuer Betrieb ist ab seiner Anlage streng.
       Ermittelt je schreibender Anfrage am Server, nie aus der Anfrage. */
    if (req.method !== "GET" && !s.nurSicherung && s.rolle !== "betreiber"
      && !(await erstleitungStreng(store, s.bestand, s.mandantId))) s.ersteinrichtungAltweg = true;
    /* SI-P4, Review-Auflage M2: Unter Pflicht trägt eine Sitzung ohne bestandenen zweiten Faktor keine Rechte einer
       Rolle mit Faktor — auch nicht, wenn die Person erst nach der Anmeldung dazu wurde. Die Sitzung endet (sie würde
       auch nach einer Herabstufung nicht wieder tragbar), die Anfrage bekommt 401. lib/betreiber-zweifaktor.mjs. */
    if (rollenSitzungOhneFaktor(s0, s.rolle)) {
      await sitzungBeenden(merkmalAus(req));
      await protokoll("zweifaktor", kennung(req, null), "abgewiesen", "Pflicht: Sitzung ohne zweiten Faktor beendet");
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.",
        zweifaktor: "neu-anmelden" }, 401);
    }

    /* Wer, auf welchem Weg, von wo — die Angaben, die ein Protokoll
       beantworten können muss. Ohne Namen, ohne Merkmale, ohne Inhalte. */
    /* Wer schreibt? Für den gemeinsamen Schreibpunkt (bestand.mjs): Mitwirkende an einer offenen Korrekturrevision (WP-16c). */
    schreibKontext.enterWith({ person: s.person ?? null, betrieb: s.mandantId ?? null });
    if (!s.nurSicherung) ctx.raum = s.bestand;
    wirkungsRaumMerken(s.nurSicherung ? null : s.bestand);   // W71 Opus 1: Freigabe der Planwirkung je Raum UND Betrieb
    const wer = { rolle: s.rolle, person: s.person, weg: pfad,
      verfahren: req.method, herkunft: herkunft(req), mandantId: s.mandantId || null };

    /* Ein Sicherungsschlüssel darf genau einen Pfad, und zwar lesend.

       Der erste Entwurf verließ sich darauf, dass jeder Endpunkt selbst auf
       nurSicherung prüft. Die Prüfung hat das sofort widerlegt: Der Schlüssel
       trägt die Rolle „leitung", und PUT /bestand fragt nur nach der Rolle —
       ein Schlüssel, der ausdrücklich nur lesen sollte, konnte den ganzen
       Betrieb überschreiben.

       Deshalb hier eine Positivliste statt Einzelprüfungen: Was nicht
       ausdrücklich erlaubt ist, ist verboten. Wer eine Einzelprüfung
       vergisst, verliert damit nichts. */
    if (s.nurSicherung && !(pfad === "vollausgabe" && req.method === "GET")) {
      await protokoll("sicherungsschluessel", kennung(req, s), "abgewiesen",
        `${req.method} ${pfad}`, wer);
      return antwort({ fehler: "Dieser Schlüssel darf ausschließlich die Vollausgabe lesen.",
        text: "Für alles andere braucht es einen Zugangscode." }, 403);
    }


    /* Eine Sitzung mit einer Rolle, die es nicht gibt (Commit D1d), darf
       nichts außer sich abmelden. Entstehen konnte sie über /einrichten,
       das bis dahin jede Rollenbezeichnung annahm; ältere Konten mit einer
       solchen Rolle gibt es womöglich noch. Wie beim Sicherungsschlüssel:
       erlaubt ist, was ausdrücklich erlaubt ist. */
    /* Geprüft wird die gespeicherte Rolle der Sitzung und die wirksame
       (Commit D1e): Eine unbekannte Kontorolle wird nicht dadurch gültig,
       dass die gebundene Person im Betrieb eine bekannte Rolle hat. */
    if ((!sitzungsRolleBekannt(s0.rolle) || !sitzungsRolleBekannt(s.rolle)) && !(pfad === "abmelden" && req.method === "POST")) {
      await protokoll("schreiben", kennung(req, s), "abgewiesen", "unbekannte Rolle", wer);
      return antwort({ fehler: "Keine Berechtigung.", text: absageText(s.rolle) }, 403);
    }

    /* S-4 (server/lib/loeschbuch.mjs, Schalter CENTRIC_LOESCHBUCH): Ein Raum wird erst ausgeliefert, wenn alle
       dokumentierten Löschungen auf ihn angewandt sind. Buch fehlt, beschädigt, fremd, gekürzt oder Widerrufbücher nicht
       prüfbar: 503, nie ein stilles Durchlassen. Gilt auch für Sicherungsschlüssel auf GET /api/vollausgabe (S24-09).
       Aus: keine Wirkung. Abmelden bleibt immer möglich. */
    if (s.bestand && loeschbuchAn() && !(pfad === "abmelden" && req.method === "POST")) {
      const fr = await raumFreigabe(store, s.bestand);
      if (!fr.frei) {
        await protokoll("loeschbuch", kennung(req, s), "abgewiesen", `Raum nicht freigegeben (${fr.grund})`, wer);
        return antwort({ fehler: "Der Betrieb ist vorübergehend nicht verfügbar.",
          text: "Nach einer Wiederherstellung ließ sich nicht nachweisen, dass alle Löschungen angewandt sind. Der Betreiber ist informiert.",
          code: "LOESCHBUCH" }, 503, { "retry-after": "300" });
      }
      /* Wurden mit dieser Freigabe Löschungen angewandt, ist der oben für die Sitzungsprüfung gelesene Bestand veraltet: Diese
         Anfrage wird nicht mit ihm bedient (kurze Wartezeit, der nächste Aufruf liest den bereinigten Stand). */
      if (fr.angewandt > 0 || angewandtSeit(s.bestand, leseFolgeVon(s0))) {
        await protokoll("loeschbuch", kennung(req, s), "abgewiesen", "Löschungen angewandt, Sitzung veraltet", wer);
        return raumGesperrtAntwort(2);
      }
    }

    /* ------------------------------ Lesen ---------------------------- */
    /* Was hinausgeht, hängt an der Rolle. Eine Pflegekraft bekommt den Plan,
       aber nicht die Anschriften und Krankheitsgründe ihrer Kolleginnen —
       siehe lib/rechte.mjs. */
    /* WP-48.8 (lib/lesefenster.mjs, Schalter CENTRIC_BESTAND_FENSTER, Vorgabe aus): einen Monat nachladen. Aus: der Pfad
       passt nie, die Anfrage endet unten wie jeder unbekannte Pfad (404). */
    const lesenMonat = bestandFensterAn() && req.method === "GET" ? /^bestand\/monat\/(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(pfad) : null;
    if ((pfad === "bestand" && req.method === "GET") || lesenMonat) {
      /* Lesen je Person (WP-47b, Review 1): ein Gerät sperrt nur sich selbst. */
      const bp = await bremse("bestandlesen", kennungPerson(s));
      if (!bp.frei) return zuVielAntwort(bp.wartet);
      /* Anteil dieser Person an der Raumgrenze (höchstens die Hälfte), vor der Raumgrenze gezählt: Eine Person allein
         sperrt das Lesen der anderen nicht (lib/schutz.mjs, lesen-raum-anteil). */
      const raumGroesseG = raumBytes.get(String(s.bestand))?.bytes;
      const ba = lastbremse("lesen-raum-anteil", kennungPerson(s), lesenAnteilGrenze(raumGroesseG));
      if (!ba.frei) return zuVielAntwort(ba.wartet);
      /* Zusätzlich die Bytegrenze je Raum: unbekannte Größe zählt streng. Kurze Sperre. */
      /* Rollen mit Teilsicht (Beschäftigte, Betriebsrat, Schichtverantwortung), deren Antwortgröße bekannt ist: Die
         Bytegrenze rechnet mit der Größe IHRER Antwort und zählt je Rolle für sich — ein Schichtbeginn der Beschäftigten
         verbraucht nicht die wenigen Abrufe, die dem ganzen Bestand zustehen, und umgekehrt. Obergrenze der Zahl nach
         Betriebsgröße (lesenGrenze). Der Anteil einer einzelnen Person (oben) bleibt an der Größe des ganzen Raums. */
      const teilG = !lesenMonat && TEILSICHT_ROLLEN.includes(s.rolle) ? antwortBytesVon(String(s.bestand), s.rolle) : undefined;
      const bg = teilG !== undefined && raumGroesseG !== undefined && teilG < raumGroesseG
        ? await bremse("lesen-raum", `${kennungRaum(s.bestand)}:${s.rolle}`, undefined,
          { versuche: lesenGrenze(teilG, raumGroesse.get(String(s.bestand))) })
        : await bremse("lesen-raum", kennungRaum(s.bestand), undefined, { versuche: lesenGrenze(raumGroesseG) });
      if (!bg.frei) return zuVielAntwort(bg.wartet);
      /* WP-48.8: das Fenster der Anfrage (nur mit Schalter; aus: von und bis werden nicht einmal gelesen). Eine
         unvollständige oder ungültige Angabe ist ein Fehler, nie ein stiller Vollabruf. */
      const fensterG = bestandFensterAn() && pfad === "bestand" ? fensterAusAnfrage(url.searchParams) : null;
      if (fensterG && "fehler" in fensterG) return antwort({ fehler: "Ungültiges Fenster.", text: fensterG.fehler, code: "FENSTER_UNGUELTIG" }, 422);
      if (schichtmodellWirkungWirksam() && s.rolle !== "betreiber" && !s.nurSicherung && s.demo !== true
        && await wirkungsbeginnBeobachtenEinmal(store, s.bestand)) bestandGelesen = undefined;   // M-6: frisch lesen
      /* Offene Antworten begrenzen: vor dem Lesen fragen, ob noch Platz ist (503 LESEN_BELEGT mit Retry-After). */
      const groesseG = (await raumGroesseAblage(store, String(s.bestand))) ?? 0;
      const gross = groesseG >= ANTWORTPUFFER.abBytes;
      /* Das Konto (Prüfsumme des Zugangs), damit eines allein nicht allen Platz belegt; ohne Angabe die Person. */
      const kontoG = typeof s0.konto === "string" && s0.konto ? `k:${s0.konto}` : kennungPerson(s);
      if (gross) antwortPlatzPruefen(String(s.bestand), kontoG);
      const mit = await bestandJetzt();
      /* § 12: Zentrales Vertragsende-/Exportfenster-Gate vor Auslieferung von Teilbestand oder Monatsdaten. */
      if (s.rolle !== "betreiber" && !s.nurSicherung && s.demo !== true) {
        const zielMandantG0 = mit ? eigenerMandant(mit.bestand, s) : null;
        const zielIdG0 = zielMandantG0 && zielMandantG0.id !== undefined && zielMandantG0.id !== null
          ? String(zielMandantG0.id) : (s.mandantId ? String(s.mandantId) : null);
        if (zielIdG0) {
          const zugG0 = await vertragsZugriffSperre(store, s, zielIdG0, kennung(req, s), wer,
            lesenMonat ? "bestand/monat" : "bestand", antwort, { zweck: "lesen" });
          if (!zugG0.erlaubt) return zugG0.antwort;
        }
      }
      /* Der eigene Anteil dieser Anfrage an der Lesegrenze (Sicht und Antwort bauen), bis zur fertigen Antwort. */
      if (geteiltLesenPfad) await antwortAnteilBelegen(ctx, req, store, s0, s.rolle);
      if (mit) groesseMerken(s.bestand, mit.bestand);
      /* W144: Mit CENTRIC_BESTAND_STROM zählt die Bytes und schreibt die Antwort in Häppchen (unten antwortStrom). */
      const strom = bestandStromAn();
      /* Die Zählung in Häppchen nur, wo ein Text von der Größe des Bestands zu viel wäre. */
      const bytesG = mit ? (strom || groesseG > ANTWORTPUFFER.direktBytes ? await bytesMerkenH(s.bestand, mit) : bytesMerken(s.bestand, mit)) : null;
      /* Delta-Review e8b9b93d, Punkt 3: Gilt für den Betrieb dieser Sitzung das strenge Regime (lib/erstleitung.mjs)?
         Die Oberfläche (src/app/zugangssitzung.js) richtet sich danach: nicht streng = bisheriger Ablauf. Nur ein
         Wahrheitswert, keine personenbezogene Angabe; am Server ermittelt, nie aus der Anfrage. */
      const strengG = s.rolle !== "betreiber" && !s.nurSicherung ? await erstleitungStreng(store, s.bestand, s.mandantId) : false;
      /* FB6-15: QA-Testausgang-Angebot über GET /api/bestand statt HTTP-404/403-Probe auf /api/qa/testausgang in Produktion. */
      const qaTestausgangG = s.rolle === "betreiber" && s.demo !== true && !s.nurSicherung && qaModusAktiv();
      /* W-B20 (FINDING-01): Angebot der Betreiberfreigabe-Liste über GET /api/bestand statt HTTP-404-Probe bei jedem Seitenwechsel. */
      const lohnfreigabeWartendG = s.rolle === "betreiber" && s.demo !== true && s.nurSicherung !== true
        && s.intelligence !== true && s.platzhalter !== true && s0.zweifaktor === true && lohnfreigabePersonAn();
      /* OP-09: Angebot von SLA-Wartung & Preiswiedervorlage über GET /api/bestand statt 404-Probe beim Mounten. */
      const slaWartungG = s.demo !== true && s.nurSicherung !== true && s.intelligence !== true
        && s.platzhalter !== true && s.support !== true && sitzungsRolleBekannt(s.rolle)
        && !(s.rolle === "betreiber" && (qaBetreiberRaum(s) || s0.zweifaktor !== true))
        && vertragsdatenAn();
      const preiswiedervorlageG = s0.zweifaktor === true && s.demo !== true && s.platzhalter !== true
        && s.support !== true && s.nurSicherung !== true && s.intelligence !== true && !qaBetreiberRaum(s)
        && ((s.rolle === "betreiber" && !!s.konto)
          || (s.rolle === "leitung" && !!s.mandantId && s.person !== null && s.person !== undefined && darf(s.rolle, "org.edit")))
        && preisAktiv();
      if (!mit && lesenMonat) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
      if (!mit) return antwort({ bestand: null, etag: null,
        rolle: s.rolle, person: s.person, betrieb: s.betrieb, name: s.name,
        einheit: s.einheit ?? null, demo: s.demo === true, schreiben: schreibumfang(s.rolle), inhaber: stempelInhaber(s),
        zweifaktor: s0.zweifaktor === true,
        merkenErlaubt: merkenErlaubt([s0.rolle, s.rolle], s0.zweifaktor === true), erstleitungStreng: strengG,
        ...(qaTestausgangG ? { qaTestausgang: true } : {}),
        ...(lohnfreigabeWartendG ? { lohnfreigabeWartend: true } : {}),
        ...(slaWartungG ? { slaWartung: true } : {}),
        ...(preiswiedervorlageG ? { preiswiedervorlage: true } : {}) });
      /* Ein gespeicherter Altbestand ohne gültige qualifikationen-Liste wird
         nur in der Antwort angeglichen — kein Schreibvorgang beim Lesen. */
      const angeglichenG0 = personenAngleichen(mit.bestand);
      const angeglichenG = s.demo === true && String(s.bestand || "").startsWith("demo-")
        ? demoKrankmeldungAngleichen(angeglichenG0, heuteBerlin(), (x) => String(x.notiz || "").startsWith(DEMO_34A_TESTFALL_PRAEFIX))
        : angeglichenG0;
      const sichtG = bestandFuerAntwort(angeglichenG, s);
      /* WP-48.8: ein Monat der Sicht dieser Rolle mit seiner Version (nur für Rollen des Teilwegs, nur mit Epoche).
         Ohne Teilweg gibt es keine Versionen, mit denen sich der Monat schreiben ließe: 404, nie ein Teilergebnis. */
      if (lesenMonat) {
        const rohM = teilwegNutzbar(s) && mit.epoche ? eigenerMandant(angeglichenG, s) : null;
        if (!rohM || typeof rohM.id !== "string") return antwort({ fehler: "Dieser Weg steht nicht zur Verfügung.", code: "FENSTER_NICHT_VERFUEGBAR" }, 404);
        const monatM = lesenMonat[1];
        return antwort({ format: TEILWEG_FORMAT, monat: monatM, mandantId: rohM.id, epoche: mit.epoche,
          felder: monatAusSicht(sichtBetrieb(sichtG, rohM.id), monatM),
          versionen: await inHaeppchen(beruehrteVersionenSchritte(sichtG, rohM.id, { kern: [], monate: [monatM] })) });
      }
      /* WP-48.3: Fähigkeit der Teilspeicherung — nur mit Schalter, nur mit Epoche (ein Altbestand ohne Epoche
         bekommt sie beim nächsten vollen Schreiben), nur für Rollen, die den Teilweg nutzen dürfen. Versionen
         über die SICHT dieser Rolle, nie über verborgene Daten. */
      /* W131: die Versionen in Häppchen (lib/nachgeben.mjs) — dieselben Werte. */
      const teileG = teilwegNutzbar(s) && mit.epoche ? await (async () => {
        const roh = eigenerMandant(angeglichenG0, s);
        const teileSichtG = angeglichenG === angeglichenG0 ? sichtG : bestandFuerAntwort(angeglichenG0, s);
        return roh && typeof roh.id === "string"
          ? { format: TEILWEG_FORMAT, epoche: mit.epoche, versionen: await inHaeppchen(teileVersionenSchritte(teileSichtG, roh.id)),
            /* E-K1 / T-05: Fähigkeit „Einträge je Kennung“ (`personen` immer mit Teilweg, `anfragen` nur mit CENTRIC_ANTRAG_SEGMENTWEISE). */
            ...(erlaubteEintragFelder().length ? { eintraege: [...erlaubteEintragFelder()] } : {}),
            /* T-04: Fähigkeit „anhängen“ (Betriebsprotokoll) für Rollen mit Vollschreibrecht, ohne eigenen Schalter: Der Teil-PUT nimmt
               `anhaengen` nur an, wenn der Server sie meldet. Alte Oberflächen kennen das Feld nicht und bleiben beim Rückfall. */
            ...(ANHANG_ROLLEN.includes(s.rolle) ? { anhaengen: [...ANHANG_FELDER] } : {}) } : undefined;
      })() : undefined;
      /* WP-48.8: Das Fenster gilt nur, wenn die Antwort Versionen über ALLE Segmente trägt (teileG); sonst der volle Bestand
         ohne `fenster`. Der ETag einer Fensterantwort ist für den Voll-PUT ungültig (409 statt Monate zu verlieren). */
      const fensterAktiv = fensterG && teileG ? fensterG : null;
      /* `await`: Eine Absage beim Puffern (LESEN_BELEGT) gehört in die Fehlerbehandlung des Handlers. */
      /* Direkt gebaut wird nach der Größe der letzten Antwort dieser Rolle (höchstens die des Raums); gemerkt wird die Größe dieser. */
      const rolleBytesG = lesenMonat ? undefined : antwortBytesVon(String(s.bestand), s.rolle);
      const merkenG = lesenMonat || fensterAktiv ? undefined : (/** @type {number} */ n) => antwortBytesMerken(String(s.bestand), s.rolle, n);
      const eigenerBestandG = eigenerMandant(angeglichenG, s);
      let bestandAntwortG = fensterAktiv ? sichtImFenster(sichtG, fensterAktiv) : sichtG;
      /* L-03 (#28–#32): Für berechtigte Leitungssitzungen die hinterlegte Pilot-Richtlinie des eigenen Betriebs
         auf sitz.mandant.pilotRichtlinie projizieren (ohne Mutation des gecachten Bestands oder der Teilweg-Versionen). */
      if (s.rolle === "leitung" && darf(s.rolle, "org.edit") && s.demo !== true && s.nurSicherung !== true
        && s.intelligence !== true && s.platzhalter !== true && s.support !== true
        && eigenerBestandG && typeof eigenerBestandG.id === "string"
        && bestandAntwortG && Array.isArray(bestandAntwortG.mandanten)) {
        const prG = await pilotRichtlinieLesen(store, s.bestand, eigenerBestandG.id, eigenerBestandG);
        if (prG && prG.profil) {
          bestandAntwortG = {
            ...bestandAntwortG,
            mandanten: bestandAntwortG.mandanten.map((m) => (m && m.id === eigenerBestandG.id
              ? { ...m, pilotRichtlinie: prG.profil }
              : m)),
          };
        }
      }
      return await (strom ? antwortStrom : gross ? antwortGepuffert(String(s.bestand), kontoG, rolleBytesG === undefined ? groesseG : Math.min(groesseG, rolleBytesG), merkenG) : antwort)({ bestand: bestandAntwortG,
        etag: fensterAktiv ? `${mit.stand}${FENSTER_ETAG_ENDUNG}` : mit.stand, ...(teileG ? { teile: teileG } : {}),
        /* Oberfläche (src/app/lesefenster.js): `monate` = alle Monate der vollen Sicht, damit sie genau den Rest nachlädt
           und Vollständigkeit prüft; `fensterAngebot` = das Fenster steht dieser Sitzung zur Verfügung (nur mit Schalter). */
        ...(fensterAktiv ? { fenster: { von: fensterAktiv.von, bis: fensterAktiv.bis, monate: monateDerSicht(sichtG) } } : {}),
        ...(bestandFensterAn() && teileG ? { fensterAngebot: true } : {}),
        rolle: s.rolle, person: s.person, betrieb: s.betrieb, name: s.name,
        einheit: s.einheit ?? null, demo: s.demo === true, schreiben: schreibumfang(s.rolle), inhaber: stempelInhaber(s),
        /* WP-48 Frühwarnung: nur Leitung/Planer/Betreiber, nur der eigene Raum, nur Prozent und Ja/Nein. */
        ...(bestandGroesseFuer(s.rolle, bytesG) ? { bestandGroesse: bestandGroesseFuer(s.rolle, bytesG) } : {}),
        /* SI-P4: Gilt der gemerkte Zugang noch? Die wirksame Rolle kann sich seit der Anmeldung geändert haben. */
        zweifaktor: s0.zweifaktor === true,
        merkenErlaubt: merkenErlaubt([s0.rolle, s.rolle], s0.zweifaktor === true), erstleitungStreng: strengG,
        /* IMP-6/P2-24 B: Anzeige der Schichtmodell-Pflege nur mit Schalter (Vorgabe aus); fehlt die Angabe, bleibt sie aus. */
        ...(schichtmodellPflegeAn() ? { schichtmodellPflege: true } : {}),
        /* W205 (A-7, § 13 JArbSchG, dunkel): Hinweis „Freizeit unter 12 h“ für Jugendliche in der Planprüfung der Oberfläche. */
        ...(jugendfreizeitAn() ? { jugendFreizeitHinweis: true } : {}),
        /* F32: Der Server begrenzt die Sicht eines Betriebsratszugangs ohne Person auf seinen Geltungsbereich (brGeltungFiltern); die
           Oberfläche sagt dann dazu, dass Besetzungs- und Lückenzahlen nicht den ganzen Betrieb beschreiben. Nur ein Kennzeichen. */
        ...(s.rolle === "betriebsrat" && brGeltungServerAn() ? { brGeltungServer: true } : {}),
        /* ZEIT-D: Nur dann erfasst die Oberfläche die Hinweise zur Gerätezeit und zeigt der Leitung die Gründe. Nur mit
           beiden Schaltern (plaus entsteht nur an Stempeln mit Zeitmodell 2); AUS: keine Angabe. */
        ...(s.rolle !== "betreiber" && zeitPlausibilitaetAn() && zeitmodellZwei() ? { zeitPlausibilitaet: true } : {}),
        /* Auswertungskarten der Oberfläche: nur Kennzeichen (Leitung; Hinweise auch Planung); Inhalt und Rechte beim jeweiligen Weg. */
        ...(s.rolle === "leitung" && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true && vorgabenProbelaufAn() ? { vorgabenProbelauf: true } : {}),
        ...((s.rolle === "leitung" || s.rolle === "planer") && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true && leitstandHinweiseAn() ? { leitstandHinweise: true } : {}),
        /* 54-F12/F11/F4: Nur Kennzeichen für die Anzeige gespeicherter KI-Nachtlauf-Entwürfe; Rechte und Gates prüft GET /api/leitstand-hinweise selbst. */
        ...((s.rolle === "leitung" || s.rolle === "planer") && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && leitstandHinweiseAn() && process.env.CENTRIC_KI_MODUS === "an"
          && !!eigenerBestandG && !kiNotschalterGreift(s.bestand, eigenerBestandG.id)
          ? {
            ...(kiBetriebsEntscheidung(eigenerBestandG.einstellungen, "F12") === "OK" ? { leitstandNachtlauf: true } : {}),
            ...(kiBetriebsEntscheidung(eigenerBestandG.einstellungen, "F11") === "OK" ? { leitstandNachtlaufF11: true } : {}),
            ...(s.rolle === "leitung" && kiBetriebsEntscheidung(eigenerBestandG.einstellungen, "F4") === "OK" ? { leitstandNachtlaufF4: true } : {}),
          } : {}),
        /* 21.01: Server-Master der Ausfallkette (CENTRIC_AUSFALLKETTE_AN) — nur ein Kennzeichen für die Karte der Einstellungen; der Betriebs-Opt-in bleibt davon unabhängig. */
        ...((s.rolle === "leitung" || s.rolle === "planer") && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && AUSFALLKETTE_AN === true ? { ausfallketteMaster: true } : {}),
        ...(s.rolle === "leitung" && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && s.person !== null && s.person !== undefined && einsatzAuswertungAn()
          ? { einsatzAuswertungSchalter: true } : {}),
        ...(s.rolle === "leitung" && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && s.person !== null && s.person !== undefined && einsatzAuswertungAn()
          && !!eigenerBestandG && einsatzAuswertungFreigegeben(eigenerBestandG)
          ? { einsatzAuswertung: true } : {}),
        /* Nachweise verlängerter Einsätze (selber Schalter + PB-37-analoges Betriebs-Opt-in): auch für die eigene Person ohne Leitungsrolle. */
        ...(s.rolle !== "betreiber" && s.rolle !== "betriebsrat" && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && s.person !== null && s.person !== undefined && einsatzAuswertungAn()
          && !!eigenerBestandG && einsatzAuswertungFreigegeben(eigenerBestandG)
          ? { einsatzNachweis: true } : {}),
        ...(s.rolle === "leitung" && s.demo !== true && s.nurSicherung !== true
          && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && s.person !== null && s.person !== undefined && altplanVorschauAn()
          && !!eigenerBestandG && !kiNotschalterGreift(s.bestand, eigenerBestandG.id)
          ? { altplanVorschau: true } : {}),
        /* W26/18.02: reiner boolescher Status des Betreiber-Notschalters für die Transparenzansicht (Verwaltung → Intelligence), ohne Env-Namen. */
        ...((s.rolle === "leitung" || s.rolle === "planer" || s.rolle === "betriebsrat") && s.demo !== true && !!eigenerBestandG
          ? { kiNotschalterAktiv: kiNotschalterGreift(s.bestand, eigenerBestandG.id) } : {}),
        /* IMP-4/FB1-11: Serverstatus des Dateiimports (/api/import/*); die Rechte prüft /api/import selbst. */
        ...(s.nurSicherung !== true && importRolleErlaubt(s.rolle) && importAn()
          ? { importAktiv: true } : {}),
        /* IMP-7: Angebot der Musteranalyse im Importdialog; die Rechte prüft /api/import selbst. */
        ...((s.rolle === "leitung" || s.rolle === "planer") && s.demo !== true && s.person !== null && s.person !== undefined && importAn() && planmusterAn()
          ? { planmusterImport: true } : {}),
        /* 1B: Ablage historischer Pläne (seit 18.12.2026 PLANHISTORIE_FREIGEGEBEN=true; Lesen/Export/Löschen nur Leitung;
           Speichern in server/funktionen/planhistorie.mjs zusätzlich an importAn() && planmusterAn(), d. h. planmusterImport, gekoppelt). */
        ...(s.rolle === "leitung" && s.demo !== true && s.person !== null && s.person !== undefined && PLANHISTORIE_FREIGEGEBEN
          ? { planhistorieArchiv: true } : {}),
        /* F23: Löschlauf je Kategorie (nur mit CENTRIC_LOESCHWEG_KONTROLLIERT UND CENTRIC_TEILSPEICHERUNG, da POST /api/loeschlauf
           ohne Teilweg 404 liefert und die Oberfläche Einzelkategorien sonst abweist) — Angebot der Oberfläche. */
        ...(s.rolle === "leitung" && s.demo !== true && s.person !== null && s.person !== undefined && loeschwegKontrolliertAn() && teilwegAn()
          ? { loeschlaufKategorien: true } : {}),
        /* W212/W69: Klärungsbericht-Angebot über GET /api/bestand statt HTTP-400-Probe auf /api/klaerungsbericht ohne Monat. */
        ...(s.demo !== true && s.nurSicherung !== true && s.rolle !== "betreiber" && s.person !== null && s.person !== undefined && klaerungsberichtAn()
          ? { klaerungsbericht: true } : {}),
        /* W-CRYSTAL-B: Angebot der Stapeleinladung sowie von Vertragsunterlagen & Selbstbuchung über GET /api/bestand statt 404-Probe beim Mounten. */
        ...(s.demo !== true && s.nurSicherung !== true && s.rolle !== "betreiber" && !!s.mandantId && darf(s.rolle, "roles.assign") && einladungStapelAn()
          ? { einladungStapel: true } : {}),
        /* PB-29 (Wave-27): Angebot des Mitbestimmungs-Workflows über GET /api/bestand statt 404-Probe beim Mounten. */
        ...(s.demo !== true && s.nurSicherung !== true && s.intelligence !== true && s.platzhalter !== true && s.support !== true
          && (s.rolle === "leitung" || s.rolle === "planer" || s.rolle === "betriebsrat")
          && mitbestimmungWorkflowSchalterAn()
          ? { mitbestimmungWorkflow: true } : {}),
        ...(s.rolle === "leitung" && darf(s.rolle, "org.edit") && s.person !== null && s.person !== undefined
          && s.demo !== true && s.platzhalter !== true && !s.nurSicherung && s0.zweifaktor === true && vertragsdatenAn()
          ? {
              ...(freigegebeneUnterlagen() ? { vertragsunterlagen: true } : {}),
              ...(selbstbuchungFreigegeben() ? { selbstbuchung: true } : {}),
            } : {}),
        ...(qaTestausgangG ? { qaTestausgang: true } : {}),
        ...(lohnfreigabeWartendG ? { lohnfreigabeWartend: true } : {}),
        ...(slaWartungG ? { slaWartung: true } : {}),
        ...(preiswiedervorlageG ? { preiswiedervorlage: true } : {}),
        /* W9-Lohn: eingeschaltete Lohnschalter (Vorgabe aus); fehlt die Angabe, bleibt die Oberfläche wie bisher. */
        /* W52: der Standard gilt je Betrieb — die Angabe sieht nur den eigenen Betrieb der Sitzung. */
        ...(lohnSchalterFuer(s.rolle, eigenerBestandG) ? { lohn: lohnSchalterFuer(s.rolle, eigenerBestandG) } : {}),
        /* IMP-6 Planwirkung (Vorgabe aus): Die Oberfläche rechnet nur mit den Modellen, wenn sie ALLE Zuordnungen sieht —
           Rollen, die sie pflegen und vollständig lesen (Vollschreibrecht, org.edit oder pattern.edit, staff.edit; wie
           rechte.mjs). Teilsichten (Beschäftigte, Schichtverantwortung, Betriebsrat) rechneten sonst für andere still das
           Betriebsmodell (Q4/Q5); sie bekommen stattdessen den vom Server gerechneten Dienst (unten). */
        ...(schichtmodellWirkungWirksam() && vollsichtSchichtmodelle(s.rolle)
          /* P2-27/E-9/M-6: der festgeschriebene Wirkungsbeginn des eigenen Betriebs; ohne ihn null — die Oberfläche
             schaltet die Wirkung dann nicht ein (je Betrieb fail-closed, schichtmodell-sperre.mjs). */
          ? { schichtmodellWirkung: true, schichtmodellWirkungAb: wirkungsbeginnServer(eigenerMandant(angeglichenG, s)) || null } : {}),
        /* Teilrollen (Vorbedingung 1 vor AN): der vom Server gerechnete Dienst der Personen ihrer Sicht, nie Modelle oder
           Zuordnungen anderer (lib/schichtfolge-teilrollen.mjs). AUS: keine Angabe. */
        ...(() => {
          if (!schichtmodellWirkungWirksam() || vollsichtSchichtmodelle(s.rolle) || s.rolle === "betreiber" || s.nurSicherung) return {};
          const roh = eigenerMandant(angeglichenG, s);
          /* P2-31 B: mit der Rolle — Beschäftigte ohne Entwurfstage. */
          /* W186 (F32 b): Betriebsrat ohne Person mit Schalter — nur Personen und Tage im Geltungsbereich. */
          const tagSichtbar = roh ? brGeltungTagFuer(roh, s) : null;
          const f = roh ? schichtfolgeFuerSicht(roh, sichtBetrieb(sichtG, roh.id), heuteBerlin(), undefined,
            { rolle: s.rolle, ...(tagSichtbar ? { tagSichtbar } : {}) }) : null;
          /* Das eigene Tagessoll nach dem Modell (Monatssoll und Konto der Teilrolle wie bei Leitung und Lohn). */
          const soll = roh ? sollFuerEigenePerson(roh, s.person ?? null, heuteBerlin(), { rolle: s.rolle }) : null;
          return { ...(f ? { schichtfolgeServer: f } : {}), ...(soll ? { sollServer: soll } : {}) };
        })(),
        ...(s.rolle !== "betreiber" && s.demo !== true && s.nurSicherung !== true && eigenerBestandG && eigenerBestandG.id
          ? await (async () => {
            const vzG = await mandantVerzugLesen(store, String(eigenerBestandG.id), heuteBerlin(), { raum: s.bestand });
            if (!vzG || vzG.offeneUeberfaellige <= 0) return {};
            const darfBillingG = darf(s.rolle, "billing.view");
            return {
              zahlungsverzug: darfBillingG
                ? vzG
                : { ...vzG, ausloesendeRechnungen: [] },
            };
          })()
          : {}),
        geaendert: letzteSpeicherung(mit, s).zeit, durch: letzteSpeicherung(mit, s).durch });
    }

    /* ----------------- Auswertung für den Betriebsrat (WP-27) ---------- */
    /* Nur Aggregate, nur für den Betriebsrat mit audit.view. Gerechnet wird im
       Hintergrund in Häppchen (br-auswertung.mjs); bis sie fertig ist, kommt 202
       „wird berechnet" mit der Bitte, es gleich noch einmal zu versuchen — der
       Prozess blockiert nie. export.data steuert nur die Schaltfläche der
       Oberfläche: Der CSV-Export enthält genau diese Zahlen, nichts darüber hinaus. */
    if (pfad === "br-auswertung" && req.method === "GET") {
      const bl = await bremse("auswertung", kennung(req, s));
      if (!bl.frei) return zuVielAntwort(bl.wartet);
      if (s.rolle !== "betriebsrat" || !darf(s.rolle, "audit.view")) {
        await protokoll("lesen", kennung(req, s), "abgewiesen", `Auswertung Betriebsrat, Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Berechtigung.", text: "Die Auswertung gibt es nur für den Betriebsrat." }, 403);
      }
      const mit = await bestandJetzt();
      const eigener = mit ? eigenerMandant(mit.bestand, s) : null;
      if (!mit || !eigener) return antwort({ fehler: "Keine Daten." }, 404);
      const zugBR = await vertragsZugriffSperre(store, s, eigener.id, kennung(req, s), wer, "br-auswertung", antwort, { zweck: "bericht" });
      if (!zugBR.erlaubt) return zugBR.antwort;
      const brOhnePerson = brGeltungServerAn() && (s.person === null || s.person === undefined || s.person === "");
      const brBereich = brOhnePerson ? brGeltung(eigener, s).einheit : BR_BETRIEBSWEIT;
      if (brOhnePerson && brBereich === null) {
        return antwort({ fehler: "Für diesen Betriebsratszugang ist kein eindeutiger Geltungsbereich hinterlegt.", code: "BR_GELTUNG_UNKLAR" }, 403);
      }
      const tarifBR = await tarifZugriffPruefen({ store, s, betrieb: eigener, funktionsNr: "R6", pfad: "/api/br-auswertung", art: "lesen", k: kennung(req, s), wer });
      if (tarifBR.blockiert) {
        await protokoll("lesen", kennung(req, s), "abgewiesen", `Tarifzugriff R6 (${tarifBR.code || tarifBR.status})`, wer);
        const fBR = tarifAntwortAus(tarifBR);
        return antwort(fBR.koerper, fBR.status);
      }
      const r = auswertungHolen({ raum: s.bestand, heute: heuteBerlin(), mandant: eigener, ablage: store });
      /* Ein Betrieb ohne Kennung lässt sich keinem Ergebnis zuordnen: klarer Fehler statt endlos 202 (WP-27b, B6). */
      if (!r.fertig && r.ungueltig) return mitTarifHinweis(antwort({ fehler: "Betrieb ohne Kennung.", text: "Die Auswertung braucht die Kennung des Betriebs. Bitte die Einrichtung prüfen lassen." }, 409), tarifBR);
      if (!r.fertig) return mitTarifHinweis(antwort({ status: "berechnet", retryNachMs: r.ausgelastet ? 5000 : 1500 }, 202), tarifBR);
      const wertBR = brOhnePerson && brBereich !== BR_BETRIEBSWEIT && r.wert && typeof r.wert === "object"
        ? {
          ...r.wert,
          geltungsbereich: brBereich,
          zeilen: Array.isArray(r.wert.zeilen) ? r.wert.zeilen.filter((z) => z && z.einheitId !== null && z.einheitId !== undefined && String(z.einheitId) === String(brBereich)) : [],
          standorte: [],
        }
        : r.wert;
      return mitTarifHinweis(antwort({ status: "fertig", auswertung: wertBR, berechnetUm: r.berechnetUm }), tarifBR);
    }

    /* ----------------------------- Schreiben ------------------------- */
    /* WP-48.3 Teilspeicherung (docs/acc45/WP48-TEILSPEICHERUNG.md 2.1/2.3): POST /api/bestand/teile ist der
       Voll-PUT von Sicht(gespeichert) ⊕ Δ. Er läuft durch GENAU diese Schreibkette — derselbe Block, dieselben
       Absagen (Rechte, Stempel, Abschluss, Fachprüfung, Gestalt, Standorte, Personalnummer, Schrumpfung). Neu sind
       nur: Formprüfung des Deltas, Epoche, Erwartungswerte/Versionen je Segment (unter der Raumsperre) und der
       Aufbau des virtuellen Rumpfs aus der Sicht der Rolle. Schalter aus: Den Weg gibt es nicht (404). */
    const teilweg = pfad === "bestand/teile" && req.method === "POST" && teilwegAn();
    /* WP-48.4 Löschlauf der Leitung als eigener Weg (lib/loeschlauf.mjs, Entwurf 2.6/6.1): Der Server baut den Rumpf,
       den die Oberfläche heute für den Löschlauf schickt (Sicht ⊕ raeumen), und schickt ihn durch GENAU diese
       Schreibkette. Nur mit dem Schalter der Teilspeicherung; aus: Den Weg gibt es nicht (404). */
    const loeschweg = pfad === "loeschlauf" && req.method === "POST" && teilwegAn();
    if ((pfad === "bestand" && req.method === "PUT") || teilweg || loeschweg) {
      const ks = kennung(req, s);

      /* Erst die Rolle, dann alles andere. Wer gar nicht schreiben darf,
         soll auch keine Bremse und keinen Konfliktvergleich auslösen. */
      /* Einzige Ausnahme ist der Betriebsrat im Voll-PUT — er darf die Pause der Intelligence-Funktionen setzen (WP-I16 Teil 1)
         und die Darstellung der eigenen Person speichern (4B). Was davon übernommen wird, entscheidet zusammenfuehren
         (rechte.mjs, betriebsratSchreiben); ohne eine solche Änderung dieselbe Absage wie bisher. Der Teilweg bleibt für ihn gesperrt.
         A-6 (Review zu 282816f8): auch bei abgeschaltetem CENTRIC_KI_BR_PAUSE („aus“; Vorgabe ist an, schalter.mjs), damit er die Pausierung
         bei der Leitung VERLANGEN kann. Dann zählt aus der Anfrage allein `pauseVerlangen` (kiPauseDurchBetriebsrat); alles andere ergibt null und hier unten 403. */
      if (schreibumfang(s.rolle) === SCHREIBEN_NEIN && !(s.rolle === "betriebsrat" && !teilweg && !loeschweg)) {
        await protokoll(loeschweg ? "loeschlauf" : "schreiben", ks, "abgewiesen", `Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.",
          text: absageText(s.rolle) }, 403);
      }
      if (teilweg && !teilwegNutzbar(s)) {
        await protokoll("schreiben", ks, "abgewiesen", `Teilweg: Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: "TEILWEG_ROLLE",
          text: "Diese Rolle speichert über den vollständigen Weg." }, 403);
      }
      if (loeschweg && !loeschlaufRecht(s)) {
        await protokoll("loeschlauf", ks, "abgewiesen", `Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: "LOESCHLAUF_ROLLE",
          text: "Den Löschlauf löst die Betriebsleitung aus." }, 403);
      }

      const bs = await bremse(teilweg ? "teile" : loeschweg ? "loeschlauf" : "schreiben", ks);
      if (!bs.frei) return zuVielAntwort(bs.wartet);
      /* § 11 (BE19): Auch POST /api/loeschlauf und Sitzungen ohne s.mandantId über den Zielbetrieb gegen Vertragsende prüfen. */
      const zielIdSchreiben = await zielMandantIdFuerSperre(store, s);
      if (zielIdSchreiben) {
        const zugSchreiben = await vertragsZugriffSperre(store, s, zielIdSchreiben, ks, wer,
          loeschweg ? "loeschlauf" : (teilweg ? "bestand/teile" : "bestand"), antwort, { zweck: "schreiben" });
        if (!zugSchreiben.erlaubt) return zugSchreiben.antwort;
      }
      /* UB-04.2 (Nr. 63 / B-16): Ab Tag 14 nach Fälligkeit offener Real-Rechnungen gilt nur noch Lese- und Exportzugriff. */
      if (!loeschweg && zielIdSchreiben) {
        const vzSperre = await zahlungsverzugSchreibsperre(store, s, zielIdSchreiben, ks, wer, teilweg ? "bestand/teile" : "bestand", antwort);
        if (vzSperre) return vzSperre;
      }
      let { bestand, etag } = teilweg || loeschweg ? { bestand: null, etag: null } : rumpf;
      const { durch } = loeschweg ? {} : rumpf;
      /* Löschweg: Bericht der Vorschau, die die Leitung bestätigt hat (für Protokoll und Antwort). */
      let loeschBericht = null, loeschMandant = null, loeschGesperrt = null, loeschGewaehlt = null, loeschSperrmenge = null, loeschStandortTag = null, loeschStandortZurueck = 0, loeschPilotBestaetigtAm = null, loeschPilotClientHinweis = null;
      /* W248: nur aus der Rechnung des Servers (Löschlauf; W248b: Speicherweg, unten), nie aus der Übermittlung. */
      let serverAnonym = null;
      /* Teilweg: was der virtuelle Rumpf berührt (Kernfelder, Monate), der eigene Betrieb, die Epoche und serverseitig bereinigte Zuordnungen. */
      let teilBeruehrt = null, teilMandant = null, teilEpoche = null, teilEBSichtVorher = null, teilBereinigt = null;
      /* Wiederholschutz je Sitzung (teilweg.mjs): Kennung der Sitzung und Abdruck des Rumpfs. */
      const teilSitzung = teilweg ? lese.sitzungsKennung || null : null;
      const teilAbdruck = teilweg && rumpf && typeof rumpf === "object" && !teileFormFehler(rumpf, s) ? rumpfAbdruck(rumpf) : null;
      if (teilweg) {
        const ff = teileFormFehler(rumpf, s);
        if (ff) {
          await protokoll("schreiben", ks, "abgewiesen", `Teilweg: ${ff.code}`, wer);
          return antwort({ fehler: ff.status === 413 ? "Zu viel auf einmal." : ff.status === 403 ? "Keine Schreibberechtigung." : "Die Änderung ist ungültig.",
            code: ff.code, text: `${ff.grund} Es wurde nichts geändert.` }, ff.status);
        }
      } else if (loeschweg) {
        /* F23: Die Wahl einzelner Kategorien gibt es nur mit der Teilausführung; ohne Schalter eine klare Absage, nichts gelöscht. */
        const lf = loeschlaufFormFehler(rumpf)
          || (rumpf && typeof rumpf === "object" && rumpf.kategorien !== undefined && !loeschwegKontrolliertAn()
            ? { grund: "Die Auswahl einzelner Kategorien ist nicht eingeschaltet." } : null);
        if (lf) {
          await protokoll("loeschlauf", ks, "abgewiesen", `Form: ${lf.grund}`, wer);
          return antwort({ fehler: "Der Auftrag ist ungültig.", code: "LOESCHLAUF_UNGUELTIG",
            text: `${lf.grund} Es wurde nichts gelöscht.` }, 422);
        }
      } else if (!bestand || typeof bestand !== "object")
        return antwort({ fehler: "Kein Bestand übergeben." }, 400);

      /* Doppelte oder ungültige Kennungen der Betriebe sind ein Strukturfehler,
         kein Rechtefall — und werden vor jeder Zusammenführung abgewiesen, für
         jede Rolle. Ein zweites Exemplar des eigenen Betriebs war der Weg an
         der Einheitsprüfung vorbei (siehe gestalt.mjs). */
      /* Teilweg: dieselben Prüfungen auf dem virtuellen Rumpf, unter der Sperre (unten). */
      const gestaltVorab = async (b) => {
        const kennungen = mandantenKennungenGeprueft(b.mandanten);
        if (kennungen) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${kennungen.grund}`, wer);
          return antwort({ fehler: "Der Stand sieht unvollständig aus.",
            text: `${kennungen.grund} Es wurde nichts geändert.`, feld: kennungen.feld }, 422);
        }
        /* Eine falsch getypte Personenangabe des Absenders wird abgewiesen, nicht still zu [] gemacht. */
        const personS = personenFehler(b);
        if (personS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${personS.grund}`, wer);
          return antwort({ fehler: "Der Stand sieht unvollständig aus.",
            text: `${personS.grund} Es wurde nichts geändert.`, feld: personS.feld }, 422);
        }
        return null;
      };
      if (!teilweg && !loeschweg) {
        const vorab = await gestaltVorab(bestand);
        if (vorab) return vorab;
      }

      /* Ab hier unter der Sperre des Raums (lib/raumsperre.mjs): Lesen,
         Zusammenführen, Prüfen und Schreiben als eine Folge. Gelesen wird
         deshalb hier noch einmal frisch, nicht der zwischengespeicherte
         Stand vom Anfang der Anfrage — der kann inzwischen von einem
         anderen Schreiber überholt sein, und dann rechnete das
         Zusammenführen mit einem Bestand, der nicht mehr gilt. Die
         Zustellung danach braucht die Sperre nicht. */
      /* Variante C (C2, docs/acc45/VARIANTE-C-PLAN.md §2): Mit CENTRIC_TEILPUT_INKREMENTELL läuft der Teilweg zuerst als
         Versuch auf Kern und Auswahl (lib/teilweg-auswahl.mjs) durch DIESELBE Kette. Was dort nicht gleichwertig
         nachgewiesen ist, meldet { stufe1: Grund } — immer vor dem Schreiben —, und dieselbe Anfrage läuft unter derselben
         Sperre den heutigen Weg (Stufe 1). Die Protokollzeilen des Versuchs warten bis zum Schreiben bzw. zur Antwort: Ein
         Rückfall hinterlässt keine, die Reihenfolge bleibt. Schalter aus: kette(null), unverändert. */
      const cAn = teilweg && teilputInkrementellAn();
      /** @param {null | { puffern: boolean, zeilen: any[][] }} c */
      const cFreigeben = async (c) => { c.puffern = false; for (const z of c.zeilen.splice(0)) await protokollDirekt(z[0], z[1], z[2], z[3], z[4]); };
      if (!loeschweg && (s.rolle === "betreiber" || tarifDurchsetzungModus() !== "aus")) {
        await preisCacheAusStoreLaden(store);
      }
      let tarifHinweisPut = null;
      /** @param {null | { puffern: boolean, zeilen: any[][] }} c  Versuch auf der Auswahl (Variante C), sonst null */
      const kette = async (c) => {
        const protokoll = (art, k, ausgang, zusatz, w) => (c && c.puffern
          ? (c.zeilen.push([art, k, ausgang, zusatz, w]), Promise.resolve()) : protokollDirekt(art, k, ausgang, zusatz, w));
        /* Variante C: Kernänderungen gehen vor dem Lesen auf Stufe 1 (c2Rueckfall); sonst Kern und Auswahl streng lesen. */
        if (c && c2Rueckfall(rumpf)) return { stufe1: c2Rueckfall(rumpf) };
        const waehle = c ? teilwegAuswahl(s, rumpf, heuteBerlin()) : null;
        /** @type {string[] | null} */ let cWahl = null;
        /* WP-48.6 (segmentproportionale Kette, nur Leistung): Abdrücke der gelesenen Scherben merken — bestandSchreiben
           übernimmt sie für unveränderte Scherben (gelesen: jetzt). Der Teilweg schreibt mit dem eben gelesenen Stand
           (etag = jetzt.stand) und liest kein zweites Mal: kein Lesecache, keine Kopie des ganzen Bestands. */
        const jetzt = waehle ? await bestandLesenAuswahlStreng(store, s.bestand, (k) => (cWahl = waehle(k)))
          : await bestandLesenStreng(store, s.bestand, { segmente: true, ...(teilweg ? { merken: false } : {}) });
        if (c && (!jetzt || !cWahl)) return { stufe1: (waehle && waehle.grund) || "lesen" };
        /* W128 (TEILPUT-STUFE2.md, Variante A): An jeder Phasengrenze der Kette die Ereignisschleife freigeben
           (lib/nachgeben.mjs) — andere Betriebe im Prozess warten nicht mehr auf den ganzen Block. Am Ergebnis ändert das
           nichts; die Raumsperre hält weiter Lesen, Prüfen und Schreiben zusammen (Prüfung w128-teilput-haeppchen). */
        await nachgeben();

        /* WP-48.3: virtueller Rumpf unter der Sperre (2.3 Schritte 2–6). Epoche anders (Wiederherstellen,
           Wiederanlauf) oder ein Bestand ohne Epoche → NEU_LADEN, kein Abgleich je Zelle. Ein einziger
           Konflikt → 409 für die ganze Anfrage, nur mit den aktuellen Werten der streitigen Teile. */
        if (teilweg) {
          /* Zuerst die Epoche (Review Delta #224, Befund 2): Nach einem Wiederherstellen ist auch eine Wiederholung
             ein Konflikt „neu laden", keine gespeicherte Antwort mit altem Stand. */
          if (!jetzt || !jetzt.bestand || !jetzt.epoche || jetzt.epoche !== rumpf.epoche) {
            await protokoll("schreiben", ks, "konflikt", "Teilweg: Epoche", wer);
            return antwort({ fehler: "konflikt", code: "NEU_LADEN",
              text: "Der gespeicherte Stand wurde inzwischen neu aufgesetzt. Bitte neu laden — es wurde nichts geändert.",
              epoche: (jetzt && jetzt.epoche) || null }, 409);
          }
          /* Dieselbe Anfragekennung derselben Sitzung (unter der Sperre geprüft, dauerhaft gemerkt): mit demselben
             Rumpf dieselbe Antwort ohne neues Schreiben; mit einem anderen Rumpf eine Absage — nie still verworfen.
             Sind die Vermerke der Sitzung oder des Raums voll, wird eine neue Anfrage MIT Kennung abgewiesen (429) —
             ein gültiger Vermerk wird nie verdrängt (teilweg.mjs). */
          const schon = await anfragePruefen(store, s.bestand, teilSitzung, rumpf.anfrage, teilAbdruck);
          if ("gleich" in schon && schon.gleich) return { wiederholt: schon.antwort };
          if ("gleich" in schon) {
            await protokoll("schreiben", ks, "abgewiesen", "Teilweg: Anfragekennung mit anderem Inhalt", wer);
            return antwort({ fehler: "Die Änderung ist ungültig.", code: "ANFRAGE_WIEDERVERWENDET",
              text: "Diese Anfragekennung gehört zu einer anderen Änderung. Es wurde nichts geändert." }, 422);
          }
          if ("voll" in schon) {
            await protokoll("schreiben", ks, "gebremst", `Teilweg: Wiederholvermerke voll (${schon.voll})`, wer);
            return antwort({ fehler: "Gerade wird sehr viel gespeichert.", code: "TEILANFRAGEN_VOLL",
              text: "Es wurde nichts gespeichert. Bitte später noch einmal versuchen." }, 429, { "retry-after": "60" });
          }
          const angeglichenT = personenAngleichen(jetzt.bestand);
          const roh = eigenerMandant(angeglichenT, s);
          teilMandant = roh && typeof roh.id === "string" ? roh.id : null;
          const sichtT = teilMandant ? bestandFuerAntwort(angeglichenT, s) : null;
          const a = sichtT ? teileAnwenden(sichtT, teilMandant, rumpf) : { fehlt: true };
          /* Variante C: Absagen mit Versionen aller Monate (Konflikt) und ohne Betrieb gibt Stufe 1; ebenso eine fällige
             Anonymisierung beim Speichern (W248b) — sie kann Monate außerhalb der Auswahl betreffen. Auf der Auswahl ist
             die Liste nie kürzer als auf dem ganzen Bestand (weniger Monate sperren weniger), leer heißt also leer. */
          if (c && (a.fehlt || a.konflikt)) return { stufe1: "abgleich" };
          if (c && speicherwegAnonym(eigenerMandant(angeglichenT, s), s, heuteBerlin())) return { stufe1: "anonym" };
          if (a.fehlt) {
            await protokoll("schreiben", ks, "konflikt", "Teilweg: Betrieb nicht in der Sicht", wer);
            return antwort({ fehler: "konflikt", code: "NEU_LADEN",
              text: "Der Betrieb ist so nicht gespeichert. Bitte neu laden — es wurde nichts geändert.", epoche: jetzt.epoche }, 409);
          }
          if (a.konflikt) {
            await protokoll("schreiben", ks, "konflikt",
              `Teilweg: ${a.konflikt.kern.length} Kernfeld(er), ${a.konflikt.zellen.length} Zelle(n)`
              + (a.konflikt.eintraege ? `, ${a.konflikt.eintraege.length} Antrag/Anträge (${a.konflikt.eintraege.map((x) => x.id).join(", ").slice(0, 200)})` : ""), wer);
            return antwort({ fehler: "konflikt", code: "TEILE_KONFLIKT",
              text: "Jemand anderes hat inzwischen dieselben Angaben geändert. Es wurde nichts geändert.",
              konflikt: a.konflikt, epoche: jetzt.epoche, versionen: await inHaeppchen(teileVersionenSchritte(sichtT, teilMandant)) }, 409);
          }
          bestand = a.virtuell;
          etag = jetzt.stand;
          teilBeruehrt = a.beruehrt;
          teilEpoche = jetzt.epoche;
          const ebSichtV = sichtBetrieb(sichtT, teilMandant)?.einsatzbereiche;
          teilEBSichtVorher = ebSichtV && typeof ebSichtV === "object" && !Array.isArray(ebSichtV) ? ebSichtV : null;
          const vorab = await gestaltVorab(bestand);
          if (vorab) return vorab;
        }

        /* WP-48.4: Vorschau und Rumpf des Löschlaufs unter der Sperre, aus der Sicht der Rolle auf den eben gelesenen
           Stand (wie GET) — dieselbe Rechnung wie die Oberfläche. Vorschau, „nichts fällig", veraltete Bestätigung und
           ungültige Fristen schreiben nichts. Sonst geht der Rumpf mit dem eben gelesenen Stand als ETag weiter durch
           die Kette unten, wie ein PUT der Leitung. */
        if (loeschweg) {
          const heuteL = heuteBerlin();
          const angeglichenL = jetzt && jetzt.bestand ? personenAngleichen(jetzt.bestand) : null;
          const rohL = angeglichenL ? eigenerMandant(angeglichenL, s) : null;
          const sichtL = rohL && typeof rohL.id === "string" ? bestandFuerAntwort(angeglichenL, s) : null;
          /* W151: Für die Vorschau dieselben Eingaben wie die Kette unten (gespeicherter Betrieb, eigene Person, entscheidende
             Person), damit „ausführbar“ genau dann gilt, wenn die Bestätigung löscht. */
          let ketteL = {};
          /* F23 (c), W179: Mit Teilausführung braucht auch die Bestätigung dieselbe Kette wie die Vorschau (gleiche Sperrmenge). */
          const teilweiseL = loeschwegKontrolliertAn();
          if (rohL && rumpf && (rumpf.vorschau === true || teilweiseL) && schreibumfang(s.rolle) === SCHREIBEN_VOLL) {
            const altL = ((jetzt && jetzt.bestand && jetzt.bestand.mandanten) || []).find((x) => x && x.id === rohL.id) || null;
            const ichL = s.person !== null && s.person !== undefined && String(s.person) !== "" ? s.person : null;
            const personenL = new Map(((altL && Array.isArray(altL.personen)) ? altL.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
            const entscheidetL = (pid) => entscheidetKorrekturen(personenL.get(String(pid)), heuteL);
            ketteL = { roh: altL,
              eigen: (pid) => (ichL !== null ? gleicheIdentitaet(altL, ichL, pid) : entscheidetL(pid)),
              entscheidend: ichL !== null ? entscheidetL : null,
              entscheidetAlt: ichL !== null ? await sitzungEntscheidetAlt(store, altL, s, s0) : true };
          }
          let pilotRichtlinieL = null;
          if (rohL && rumpf && rumpf.vorschau !== true) {
            const prL = await pilotRichtlinieLesen(store, s.bestand, rohL.id, rohL);
            if (prL && prL.fehler) {
              await protokoll("loeschlauf", ks, "fehler", `Vertragsrichtlinie nicht lesbar (${prL.grund})`, wer);
              return antwort({ fehler: "Die Vertragsrichtlinie konnte nicht geprüft werden. Nichts gelöscht.", code: "VERTRAG_UNGUELTIG" }, 503);
            }
            if (prL && prL.profil) {
              const pfRohL = rumpf.pilotFreigabe && typeof rumpf.pilotFreigabe === "object" && !Array.isArray(rumpf.pilotFreigabe)
                ? rumpf.pilotFreigabe : null;
              const serverBestaetigtAm = new Date().toISOString();
              const clientBestaetigtAm = pfRohL && typeof pfRohL.bestaetigtAm === "string"
                && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(pfRohL.bestaetigtAm.trim())
                ? pfRohL.bestaetigtAm.trim() : null;
              loeschPilotBestaetigtAm = serverBestaetigtAm;
              loeschPilotClientHinweis = clientBestaetigtAm;
              pilotRichtlinieL = {
                profil: prL.profil,
                antrag: pfRohL ? { ...pfRohL, bestaetigtAm: serverBestaetigtAm } : { bestaetigtAm: serverBestaetigtAm },
              };
            }
          }
          const l = sichtL
            ? loeschlaufVorbereiten(sichtL, rohL.id, heuteL, rumpf, ketteL,
              { teilweise: teilweiseL, ...(pilotRichtlinieL ? { pilotRichtlinie: pilotRichtlinieL } : {}) })
            : { fehlt: true };
          /* F23 (c): zurückgehaltene Kategorien (nur mit Teilausführung): Kategorie, Code, Anzahl, Monate, Grund — keine Schlüssel. */
          const gesperrtL = l && "gesperrt" in l && Array.isArray(l.gesperrt) ? { gesperrt: l.gesperrt } : {};
          /* F23: die von der Leitung gewählten Kategorien (nur Codes) — in Vorschau, Ergebnis und Protokoll. */
          const gewaehltL = l && "gewaehlt" in l && Array.isArray(l.gewaehlt) ? { gewaehlt: l.gewaehlt } : {};
          if ("fehlt" in l) return antwort({ fehler: "Keine Daten." }, 404);
          if ("richtlinieAbgewiesen" in l) {
            await protokoll("loeschlauf", ks, "abgewiesen", `Pilot-Richtlinie: ${l.code}`.slice(0, 300), wer);
            return antwort({ fehler: "Die Löschfreigabe erfüllt die hinterlegte Pilot-Richtlinie nicht.",
              code: l.code || "RICHTLINIE_ABGEWIESEN", hinweise: l.richtlinieAbgewiesen }, 403);
          }
          if ("ungueltig" in l) {
            await protokoll("loeschlauf", ks, "abgewiesen", `Fristen ungültig: ${l.ungueltig}`.slice(0, 300), wer);
            return antwort({ fehler: "Die Aufbewahrungsfristen sind ungültig.", code: "LOESCHLAUF_FRISTEN",
              text: `${l.ungueltig} Es wurde nichts gelöscht.` }, 422);
          }
          /* N08C: Nachweise verlängerter Einsätze liegen neben dem Bestand — die Vorschau nennt sie mit (nur Zahlen). */
          const nwL = "nichts" in l || "vorschau" in l ? await nachweiseFaellig(store, s.bestand, rohL, heuteL) : null;
          const nwZahlen = nwL && (nwL.entfernt || nwL.geleert) ? { nachweiseEntfernt: nwL.entfernt, nachweiseGeleert: nwL.geleert } : null;
          const nwWann = "nichts" in l ? "(entfernt der tägliche Datenschutzlauf, wenn eingeschaltet)" : "zusätzlich";
          const nwSatz = nwZahlen ? ` Einsatznachweise ${nwWann}: ${nwL.entfernt} zu entfernen, ${nwL.geleert} Begründungen zu löschen.` : "";
          if ("nichts" in l) {
            await protokoll("loeschlauf", ks, "nichts-faellig", l.bericht.slice(0, 300), wer);
            return antwort({ ok: true, ausgefuehrt: false, faellig: false, bericht: l.bericht + nwSatz,
              zahlen: { ...l.zahlen, ...nwZahlen }, ...gesperrtL, ...gewaehltL,
              ...(gesperrtL.gesperrt ? { warnung: l.warnung } : {}) });
          }
          if ("vorschau" in l) {
            await protokoll("loeschlauf", ks, "vorschau", l.bericht.slice(0, 300), wer);
            return antwort({ ok: true, ausgefuehrt: false, faellig: true, bericht: l.bericht + nwSatz, zahlen: { ...l.zahlen, ...nwZahlen },
              kennung: l.kennung, warnung: l.warnung, heute: heuteL, ...gesperrtL, ...gewaehltL,
              /* W250: Namen mit Austritt für die Rückfrage — nur in der Antwort (Weg nur für die Leitung), nie im Protokoll. */
              ...(l.personen && l.personen.length ? { personen: l.personen } : {}) });
          }
          if ("veraltet" in l) {
            await protokoll("loeschlauf", ks, "konflikt", "Vorschau veraltet", wer);
            return antwort({ fehler: "konflikt", code: "LOESCHLAUF_VORSCHAU_VERALTET",
              text: "Seit der Vorschau hat sich geändert, was fällig ist. Bitte die Vorschau neu öffnen — es wurde nichts gelöscht.",
              bericht: l.bericht, zahlen: l.zahlen }, 409);
          }
          bestand = l.virtuell;
          etag = jetzt.stand;
          loeschBericht = l.bericht;
          loeschMandant = rohL.id;
          loeschGesperrt = gesperrtL.gesperrt || null;
          loeschGewaehlt = gewaehltL.gewaehlt || null;
          loeschSperrmenge = l && Array.isArray(l.sperrmenge) && l.sperrmenge.length ? l.sperrmenge : null;
          /* F23 (a), W183: Standort-Ergebnisse löscht nach der Kette der eigene Schritt des Servers (nur mit Teilausführung). */
          loeschStandortTag = l && l.standortSchritt === true ? heuteL : null;
          serverAnonym = { mandantId: rohL.id, personen: new Set(l.anonymisiert) };
          const vorab = await gestaltVorab(bestand);
          if (vorab) return vorab;
        }

        /* B-9-1: Ein Schreibvorgang ohne ETag überschrieb auf einem vorhandenen Bestand still
           jede fremde Änderung. Jetzt: Ohne ETag wird nur geschrieben, wenn es noch keinen
           Bestand gibt (Erstanlage). Sonst 409 mit dem aktuellen Stand zum Neuladen. Gilt nur für
           diesen Endpunkt; interne Lese-Ändern-Schreiben-Abläufe halten ihre Sperre selbst.
           K4-P4: Ein Raum in der Altform (unzerlegt) meldet den Stand "alt" — der gilt als ETag genau dann, wenn der Raum
           JETZT (unter der Sperre gelesen) noch unzerlegt ist; sonst wäre er nach dem Wechsel nie mehr speicherbar. Ist
           er inzwischen zerlegt, ist "alt" veraltet: 409 hier bzw. Konflikt im Abgleich (bestand.mjs, ohne Basis). */
        const etagGueltig = ((typeof etag === "string" || typeof etag === "number") && /^[0-9]+$/.test(String(etag)))
          || (etag === "alt" && !!jetzt && jetzt.unzerlegt === true && jetzt.stand === "alt");
        if (!etagGueltig && jetzt && jetzt.bestand) {
          await protokoll("schreiben", ks, "konflikt", "ohne ETag auf vorhandenem Bestand", wer);
          return antwort({ fehler: "konflikt",
            text: "Der Stand ist ohne Versionsangabe nicht überschreibbar. Bitte neu laden.",
            bestand: bestandFuerAntwort(personenAngleichen(jetzt.bestand), s), etag: jetzt.stand,
            ...letzteSpeicherung(jetzt, s) }, 409);
        }
        /* N14-REST: ging die Antwort auf den eigenen letzten Voll-PUT verloren und hat seitdem niemand geschrieben, gilt
           die alte Basis als der heutige Stand (lib/put-vermerk.mjs). */
        const vorgang = teilweg || loeschweg ? null : vorgangAusKopf(req.headers.get("x-centric-vorgang"));
        const vorgangWer = vorgang && JSON.stringify([s.bestand, s.mandantId ?? null, s.person ?? null, s.rolle, s.einheit ?? null, vorgang.seite]);
        const basisGesendet = etag;
        if (vorgang && etagGueltig && jetzt && istNachfolger(vorgangWer, vorgang.folge, etag, jetzt)) etag = jetzt.stand;

        /* Stempel-Integrität (WP-06, lib/stempelintegritaet.mjs): Ein
           gestempelter Wert ändert sich über diesen Weg nie — für keine
           Rolle. Geprüft wird die Übermittlung selbst, vor jeder
           Zusammenführung: Ein Widerspruch zum gespeicherten Stempel ist eine
           Absage (403, STEMPEL_UNVERAENDERLICH), keine stille Korrektur.
           Ausnahme: der Löschlauf der Leitung für Tage jenseits der
           Aufbewahrungsfrist. */
        const altNachId = new Map(((jetzt && jetzt.bestand && jetzt.bestand.mandanten) || [])
          .filter(Boolean).map((x) => [x.id, x]));
        const gesendetNachId = new Map((Array.isArray(bestand.mandanten) ? bestand.mandanten : [])
          .filter((x) => x && typeof x === "object").map((x) => [x.id, x]));
        const voll = schreibumfang(s.rolle) === SCHREIBEN_VOLL;
        const stempelO = { loeschlauf: voll, vollSicht: voll, heute: heuteBerlin(),
          unveraendert: await unveraenderteScherben(store, s.bestand, etag ?? null, jetzt) };
        /* Existenzorakel (Folgepaket #361): Ohne vollen Umfang prüft die Stempel-Integrität gegen das, was die Rolle
           liest (dieselbe Sicht wie GET) — ein unsichtbarer Stempel antwortet wie ein nicht vorhandener. Die Sicht
           wird erst berechnet, wenn die Übermittlung Stempel oder Ist-Zeiten enthält. */
        let sichtStempel = null;
        const sichtbarIn = (id) => (feld, k) => {
          if (!sichtStempel) {
            const b = jetzt && jetzt.bestand ? bestandFuerAntwort(personenAngleichen(jetzt.bestand), s) : null;
            sichtStempel = new Map(((b && Array.isArray(b.mandanten)) ? b.mandanten : []).filter((x) => x && typeof x === "object").map((x) => [x.id, x]));
          }
          const m = sichtStempel.get(id);
          const f = m && m[feld];
          return !!f && typeof f === "object" && !Array.isArray(f) && Object.prototype.hasOwnProperty.call(f, k);
        };
        /* Veralteter Stand zuerst: Die Absagen zu Stempel und eigener Ist-Zeit unten behielte die
           Oberfläche ohne Konfliktfenster. Kommt der Widerspruch aus einer älteren Kopie, ist es ein Konflikt wie aus dem
           Abgleich beim Schreiben (409 mit dem aktuellen Stand). Geschrieben wird in keinem Fall; mit aktuellem Stand
           (auch beim erneuten Senden) bleibt es 403. */
        /* Alter ETag, und im Monat des Widerspruchs wurde seither gespeichert. */
        const veraltetIn = (id, tag) => !!(jetzt && jetzt.bestand && tag) && String(etag) !== String(jetzt.stand)
          && !stempelO.unveraendert.has(`${id}::${tag.slice(0, 7)}`);
        /* Variante C: Die Absage trüge den gelesenen Stand — auf dem C-Weg nur Kern und Auswahl. Ein Teilbestand gehört nie
           in eine Antwort: Stufe 1. Heute nicht erreichbar (der Teilweg setzt etag = jetzt.stand, veraltetIn ist falsch). */
        const konfliktAntwort = async (monat) => {
          if (c) return { stufe1: "veraltet" };
          await protokoll("schreiben", ks, "konflikt", monat, wer);
          return antwort({ fehler: "konflikt", text: `Jemand anderes hat inzwischen gespeichert: ${monat}.`,
            monate: [monat], kernBetroffen: false, bestand: bestandFuerAntwort(personenAngleichen(jetzt.bestand), s),
            etag: jetzt.stand, ...letzteSpeicherung(jetzt, s) }, 409);
        };
        for (const [id, gesendet] of gesendetNachId) {
          await nachgeben();                                                // W128: Phasengrenze
          const veraltet = (tag) => veraltetIn(id, tag);
          /* W131: in Häppchen (lib/nachgeben.mjs) — dieselbe Prüfung, die Ereignisschleife bleibt dazwischen frei. */
          const w = await inHaeppchen(stempelWiderspruchSchritte(altNachId.get(id) || null, gesendet, voll ? stempelO : { ...stempelO, sichtbar: sichtbarIn(id) }))
            || await inHaeppchen(antragTagFehltSchritte(altNachId.get(id) || null, gesendet, stempelO));
          if (w) {
            /* WP-16b: Der Schlüssel (Person|Tag) steht nicht im Text der Spur; der Tag steht im eigenen Feld (nur
               Auskunft nach Art. 15), die Betreiber-Lage zeigt ihn nicht (spurFuerBetreiber). */
            const tagS = typeof w.schluessel === "string" ? (w.schluessel.split("|")[1] || "") : "";
            if (veraltet(tagS)) return konfliktAntwort(tagS.slice(0, 7));
            await protokoll("schreiben", ks, "abgewiesen", `Stempel-Integrität: ${w.grund}`, { ...wer, tag: tagS });
            return antwort({ fehler: "Keine Schreibberechtigung.", code: "STEMPEL_UNVERAENDERLICH",
              text: w.grund }, 403);
          }
          /* W78 F4: Die eigene Ist-Zeit (auch ungestempelt, auch als Stapel, auch über den Teilweg) ändert sich über das
             Speichern nicht — sie bestätigt eine andere Person (Korrekturantrag bzw. Zeitbestätigung). Eigen: dieselbe Person
             oder eine Zweitidentität (Personalnummer); ein Zugang ohne Person: jede Person, die Anträge entscheiden darf. */
          if (voll) {
            await nachgeben();                                              // W128: Phasengrenze
            const altSE = altNachId.get(id) || null;
            const ichSE = s.person !== null && s.person !== undefined && String(s.person) !== "" ? s.person : null;
            const personenSE = new Map(((altSE && Array.isArray(altSE.personen)) ? altSE.personen : []).filter((p) => p && typeof p === "object").map((p) => [String(p.id), p]));
            const eigenIds = ichSE !== null ? eigenIdentitaeten(altSE || gesendet, ichSE) : null;
            let entscheidetIds = null;
            const entscheidetSE = (pid) => {
              if (!entscheidetIds) {
                entscheidetIds = new Set();
                for (const [k, p] of personenSE) if (entscheidetKorrekturen(p, stempelO.heute)) entscheidetIds.add(k);
              }
              return entscheidetIds.has(String(pid));
            };
            const eigenSE = (pid) => (eigenIds ? eigenIds.has(String(pid)) : entscheidetSE(pid));
            const ws = await inHaeppchen(selbstErfassungWiderspruchSchritte(altSE, gesendet, eigenSE, { heute: stempelO.heute, unveraendert: stempelO.unveraendert }));
            if (ws) {
              const tagSE = typeof ws.schluessel === "string" ? (ws.schluessel.split("|")[1] || "") : "";
              if (veraltet(tagSE)) return konfliktAntwort(tagSE.slice(0, 7));
              await protokoll("schreiben", ks, "abgewiesen", `Ist-Zeit in eigener Sache: ${SELBSTKORREKTUR}`, { ...wer, tag: tagSE });
              /* Opus 3d: klare Meldung für die Leiste (speicher.js: „regel“, Grund des Servers); der Stand bleibt ganz ungespeichert. */
              return antwort({ fehler: "Keine Schreibberechtigung.", code: SELBSTKORREKTUR,
                text: `Eigene Zeit: bitte Korrektur beantragen (${tagSE || "Tag"}). ${ws.grund}` }, 403);
            }
            /* W78 F4 Nacharbeit (Opus 1): die Ist-Zeit von Leitung/Planung ändert über das Speichern nur, wer selbst alt genug ist. */
            if (ichSE !== null) {
              const wn = await inHaeppchen(selbstErfassungWiderspruchSchritte(altSE, gesendet,
                entscheidetSE, { heute: stempelO.heute, unveraendert: stempelO.unveraendert }));
              if (wn && !(await sitzungEntscheidetAlt(store, altSE || gesendet, s, s0))) {
                const tagN = typeof wn.schluessel === "string" ? (wn.schluessel.split("|")[1] || "") : "";
                if (veraltet(tagN)) return konfliktAntwort(tagN.slice(0, 7));
                await protokoll("schreiben", ks, "abgewiesen", `Ist-Zeit: ${ENTSCHEIDENDE_NEU}`, { ...wer, tag: tagN });
                return antwort({ fehler: "Keine Schreibberechtigung.", code: ENTSCHEIDENDE_NEU, text: ENTSCHEIDENDE_NEU_TEXT }, 403);
              }
            }
          }
          /* Monatsabschluss (WP-16, lib/monatsabschluss.mjs): Ist-Zeiten und Stempel eines
             abgeschlossenen Monats ändern sich über das Speichern für keine Rolle — weder
             ändern noch anlegen noch löschen (Ausnahme: Löschlauf nach Fristablauf). Erst
             nach dem Wiederöffnen durch die Leitung. */
          const wa = abschlussWiderspruch(altNachId.get(id) || null, gesendet, stempelO);
          if (wa) {
            await protokoll("schreiben", ks, "abgewiesen", `Monat abgeschlossen ${wa.monat}`, wer);
            return antwort({ fehler: "Keine Schreibberechtigung.", code: MONAT_ABGESCHLOSSEN, monat: wa.monat,
              text: wa.grund }, 403);
          }
        }

        await nachgeben();                                                  // W128: Phasengrenze
        /* Grundlage ist der gespeicherte Stand, nicht der übermittelte. Eine
           eingeschränkte Rolle kann damit nichts überschreiben, was sie beim
           Lesen gar nicht bekommen hat. */
        /* Gegen dieselbe Form zusammenführen, die GET ausgeliefert hat
           (personenAngleichen, WP-12): Sonst gilt eine Person, die im Altstand
           kein `qualifikationen` trägt, beim unveränderten Zurückschreiben als
           geändert — und die Schichtverantwortung bekam 403. */
        /* Vierter Review N-1: Die Lesezeit des gespeicherten Stands wird VOR dem Zusammenführen
           festgehalten. Ein Löschvermerk (am = jetzt) entsteht erst darin; die Sicherung „vor Verlust"
           zeigt den Stand vor dieser Änderung und trägt deshalb diese frühere Zeit — nie eine spätere. */
        const lesezeit = new Date().toISOString();
        /* IMP-6 Teilrollen (Vorbedingung 1 vor AN; AUS und volle Rollen: unverändert): Abweichungen gegen den Modelldienst
           entscheiden, nicht gegen die Annahme des Clients — vor der Rechteprüfung, damit Rechte und Fachprüfung den
           wirksamen Stand sehen. Verglichen wird mit der Sicht der Rolle auf den gespeicherten Stand (wie GET). */
        if (jetzt && jetzt.bestand && schichtmodellWirkungWirksam() && !vollsichtSchichtmodelle(s.rolle) && s.rolle !== "betreiber") {
          const angeglichenA = personenAngleichen(jetzt.bestand);
          const rohA = eigenerMandant(angeglichenA, s);
          if (rohA && typeof rohA.id === "string") {
            const sichtA = sichtBetrieb(bestandFuerAntwort(angeglichenA, s), rohA.id);
            /* W201 (P2-29 B, Ruhezeit-Nebenkanal): außerhalb des Sichtfensters einheitlich abweisen — vor jeder Schutzrechnung,
               unabhängig von Person und Zuordnung (lib/schichtfolge-teilrollen.mjs aenderungAusserhalbFenster). */
            if (aenderungAusserhalbFenster(bestand, { roh: rohA, sicht: sichtA, rolle: s.rolle, heute: heuteBerlin() })) {
              await protokoll("schreiben", ks, "abgewiesen", "Teilrolle: außerhalb des Sichtfensters", wer);
              return antwort({ fehler: "Außerhalb des Planungsfensters.", code: "AUSSERHALB_SICHTFENSTER",
                text: AUSSERHALB_SICHTFENSTER_TEXT }, 403);
            }
            bestand = abweichungenTeilrollen(bestand, { roh: rohA, sicht: sichtA,
              rolle: s.rolle, person: s.person ?? null, heute: heuteBerlin(), basisServer: req.headers.get("x-centric-schichtfolge") === "server" });
          }
        }
        /* W26-CANCEL: direkter Betreiber-PUT darf preisgestaltung.paketKuendigungen nicht manipulieren oder rückdatieren. */
        if (s.rolle === "betreiber" && Array.isArray(bestand && bestand.mandanten)) {
          const altListeK = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [];
          for (const mK of bestand.mandanten) {
            const altK = mK && typeof mK === "object" ? altListeK.find((a) => a && a.id === mK.id) || null : null;
            const kf = paketKuendigungenFehler(mK, altK, heuteBerlin());
            if (kf) {
              await protokoll("schreiben", ks, "abgewiesen", "Preisgestaltung: Paketkündigung ungültig", wer);
              return antwort({ fehler: "Die Preisgestaltung ist ungültig.", text: kf, code: PREISGESTALTUNG_UNGUELTIG_CODE }, 400);
            }
          }
        }
        /* loeschlauf: Fristablauf ist keine Zuordnungsänderung — kein Eintrag im Änderungsprotokoll des Bereichsplans (E1, rechte.mjs). */
        let zuSchreiben = zusammenfuehren(jetzt ? personenAngleichen(jetzt.bestand) : null, bestand, s, { fachpruefung: "aussen", ...(loeschweg ? { loeschlauf: true } : {}) });
        if (!zuSchreiben) {
          await protokoll("schreiben", ks, "abgewiesen", `Rolle ${s.rolle}`, wer);
          return antwort({ fehler: "Keine Schreibberechtigung.",
            text: absageText(s.rolle) }, 403);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === ORG_FELD_GESCHUETZT_CODE && !c
            && jetzt && jetzt.bestand && etag !== undefined && etag !== null && String(etag) !== String(jetzt.stand)) {
          /* W13B: Veralteter ETag (z. B. Leitung hat Stammdaten inzwischen geändert) → 409 konflikt (nichts geschrieben),
             statt einer irreführenden 403-Absage gegen eine unveränderte Kopie im PL-Client. */
          await protokoll("schreiben", ks, "konflikt", "kern", wer);
          return antwort({ fehler: "konflikt",
            text: "Jemand anderes hat inzwischen die Stammdaten geändert.",
            monate: [], kernBetroffen: true,
            bestand: bestandFuerAntwort(personenAngleichen(jetzt.bestand), s),
            etag: jetzt.stand, ...letzteSpeicherung(jetzt, s) }, 409);
        }
        if (zuSchreiben.verweigert && zuSchreiben.status === 409 && Array.isArray(zuSchreiben.fachbefunde)) {
          /* WP-22: Warnende Befunde ohne Bestätigung — 409 mit der Befundliste
             (Texte neutral aus dem Befundkatalog). Der Stand bleibt; die
             Oberfläche fragt nach und schickt die Bestätigung mit. */
          await protokoll("schreiben", ks, "bestaetigung-noetig", `${zuSchreiben.fachbefunde.length} Einteilungen`, wer);
          return antwort({ fehler: zuSchreiben.verweigert, fachbefunde: zuSchreiben.fachbefunde,
            etag: jetzt ? jetzt.stand : null }, 409);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === ANONYM_UNGUELTIG_CODE) {
          /* Keine Rechtefrage, sondern eine ungültige Wertform — 422. */
          await protokoll("schreiben", ks, "abgewiesen", "anonym: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: ANONYM_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === STARTSALDO_EINTRAG_UNGUELTIG_CODE) {
          /* Review B6: Wertform des Startsaldo-Eintrags — kein Rechtefall, 422 mit Code; das Protokoll nennt keine Person. */
          await protokoll("schreiben", ks, "abgewiesen", "startsaldo: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: STARTSALDO_EINTRAG_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === STARTSALDO_ABGEWIESEN_CODE) {
          /* B-N3: fachliche Ablehnung des Startsaldos, kein Rechtefall — 409 mit Code; Text unverändert, das Protokoll nennt keine Person. */
          await protokoll("schreiben", ks, "abgewiesen", "startsaldo: fachlich abgewiesen", wer);
          return antwort({ fehler: "Der Startsaldo wurde nicht gespeichert.", text: zuSchreiben.verweigert, code: STARTSALDO_ABGEWIESEN_CODE }, 409);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === STARTSALDO_UNGUELTIG_CODE) {
          await protokoll("schreiben", ks, "abgewiesen", "stundenuebertrag: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: STARTSALDO_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === FAHRZEIT_UNGUELTIG_CODE) {
          await protokoll("schreiben", ks, "abgewiesen", "fahrzeiten: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: FAHRZEIT_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === AZV_UNGUELTIG_CODE) {
          await protokoll("schreiben", ks, "abgewiesen", "arbeitszeitverteilung: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: AZV_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === URLAUB_UNGUELTIG_CODE) {
          await protokoll("schreiben", ks, "abgewiesen", "urlaubsanspruch: ungültige Wertform", wer);
          return antwort({ fehler: "Der Bestand ist ungültig.", text: zuSchreiben.verweigert, code: URLAUB_UNGUELTIG_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === PREISVERSION_CODE) {
          /* W59 Nr. 2: keine Rechtefrage — klare Meldung, 422. */
          await protokoll("schreiben", ks, "abgewiesen", "Buchung unter nicht aktueller Preisversion", wer);
          return antwort({ fehler: "Neue Buchungen nur unter der aktuell freigegebenen Preisversion.", text: zuSchreiben.verweigert,
            code: PREISVERSION_CODE }, 422);
        }
        if (zuSchreiben.verweigert && zuSchreiben.code === PREISGESTALTUNG_UNGUELTIG_CODE) {
          /* Review C-3: ungültige Vertragsangabe (Jahresvorauszahlung, Pilotrabatt, Intelligence) — 400 mit klarer Meldung, nichts gespeichert. */
          await protokoll("schreiben", ks, "abgewiesen", "Preisgestaltung: ungültige Vertragsangabe", wer);
          return antwort({ fehler: "Die Vertragsangaben sind ungültig.", text: zuSchreiben.verweigert, code: PREISGESTALTUNG_UNGUELTIG_CODE }, 400);
        }
        /* W-C09-UI-2FA: Raumübergreifende Pilotnummern-Eindeutigkeit (fail-closed) bei neuen oder geänderten Pilotnummern. */
        if (s.rolle === "betreiber" && !teilweg && !loeschweg && pilotNrGeaendert(jetzt ? jetzt.bestand : null, zuSchreiben)) {
          const pilotFehler = await pilotNummernGlobalPruefen({
            store, raum: s.bestand, mandanten: zuSchreiben.mandanten, bereich: "schreiben", ks, wer, protokollFn: protokoll,
          });
          if (pilotFehler) return pilotFehler;
        }
        if (zuSchreiben.verweigert && (zuSchreiben.code === TARIFWECHSEL_CODE.EIGENER_WEG || zuSchreiben.code === TARIFWECHSEL_CODE.UNBEKANNT)) {
          /* W85 F2 (dunkel): kein Rechtefall — der Tarif ändert sich nur über POST /api/tarifwechsel; 422 mit Code. */
          await protokoll("schreiben", ks, "abgewiesen", `Tarif: ${zuSchreiben.code}`, wer);
          return antwort({ fehler: zuSchreiben.verweigert, text: zuSchreiben.verweigert, code: zuSchreiben.code }, 422);
        }
        if (zuSchreiben.verweigert) {
          await protokoll("schreiben", ks, "abgewiesen", zuSchreiben.verweigert, wer);
          /* Stabiler Code, wo die Rechtekette einen setzt (Schichtmodelle: SCHICHTMODELL_…); sonst wie bisher ohne. */
          /* W1-Livelauf: ein fester Eintrag (Übergabe, Dienstbuch) ist kein Rechtefehler — eigener `fehler`, Code bleibt. */
          return antwort({ fehler: zuSchreiben.code === REGEL_SPERRE_CODE ? REGEL_SPERRE_FEHLER
            : zuSchreiben.code === MODUL_WIRKT_NICHT_CODE ? MODUL_WIRKT_NICHT_FEHLER
            : eintragFestFehler(zuSchreiben.code) || "Keine Schreibberechtigung.",
            text: zuSchreiben.verweigert, ...(typeof zuSchreiben.code === "string" ? { code: zuSchreiben.code } : {}),
            ...(Array.isArray(zuSchreiben.bezuege) ? { bezuege: zuSchreiben.bezuege } : {}),
            ...(zuSchreiben.archivierbar === true ? { archivierbar: true } : {}) }, 403);
        }
        /* Tarifdurchsetzung (§ 12 D-08, Default Shadow-Mode "protokoll"): Betriebsmittel (T6) & KI-Steuerung (R15).
           `modus: "entfernen"` wird ausschließlich serverseitig aus dem Alt-/Neustand abgeleitet, NIE aus dem Client-Rumpf. */
        tarifHinweisPut = null;
        if (!loeschweg && s.rolle !== "betreiber" && Array.isArray(zuSchreiben.mandanten)) {
          for (const x of zuSchreiben.mandanten) {
            if (!x || typeof x !== "object") continue;
            const altM = altNachId.get(x.id) || null;
            const pruefungen = [];
            if (x.betriebsmittel !== undefined && x.betriebsmittel !== null && !Array.isArray(x.betriebsmittel)) {
              pruefungen.push({ funktionsNr: "T6", modus: "nutzen" });
            } else {
              const altBm = Array.isArray(altM && altM.betriebsmittel) ? altM.betriebsmittel : [];
              const neuBm = Array.isArray(x.betriebsmittel) ? x.betriebsmittel : [];
              const altSonstige = altBm.filter((e) => !istAnlage(e));
              const neuSonstige = neuBm.filter((e) => !istAnlage(e));
              if (!isDeepStrictEqual(altSonstige, neuSonstige)) {
                pruefungen.push({
                  funktionsNr: "T6",
                  modus: listeNurEntfernt(altSonstige, neuSonstige) ? "entfernen" : "nutzen",
                });
              }
              const altAnlagen = altBm.filter(istAnlage);
              const neuAnlagen = neuBm.filter(istAnlage);
              if (!isDeepStrictEqual(altAnlagen, neuAnlagen)) {
                pruefungen.push({
                  funktionsNr: "M10",
                  modus: listeNurEntfernt(altAnlagen, neuAnlagen) ? "entfernen" : "nutzen",
                });
              }
            }
            const altKi = altM && altM.einstellungen && typeof altM.einstellungen === "object" ? altM.einstellungen.kiSteuerung : undefined;
            const neuKi = x.einstellungen && typeof x.einstellungen === "object" ? x.einstellungen.kiSteuerung : undefined;
            if (s.rolle !== "betriebsrat" && !isDeepStrictEqual(altKi, neuKi)) {
              pruefungen.push({
                funktionsNr: "R15",
                modus: kiSteuerungNurEntfernt(altKi, neuKi) ? "entfernen" : "nutzen",
              });
            }
            /* W-B17 (W-AUD-02): Pro-Schlüssel T3/T4/T5/P6/P9/P10/P21/S8 (Default Shadow-Mode "protokoll"). */
            const nurStatusQualIds = new Set(
              (Array.isArray(altM && altM.qualifikationen) ? altM.qualifikationen : [])
                .filter((q) => q && typeof q === "object" && q.nurStatus === true && (typeof q.id === "string" || typeof q.id === "number"))
                .map((q) => String(q.id)),
            );
            const t3Modus = personenListenTarifModus(altM && altM.personen, x.personen, "qualNachweise", {
              filterFn: (e) => !(e && typeof e === "object" && (typeof e.qualId === "string" || typeof e.qualId === "number")
                && nurStatusQualIds.has(String(e.qualId)) && (e.ablauf === null || e.ablauf === undefined)),
            });
            if (t3Modus) pruefungen.push({ funktionsNr: "T3", modus: t3Modus });
            const t4Modi = [
              arrayFeldTarifModus(altM && altM.kompetenzen, x.kompetenzen),
              personenListenTarifModus(altM && altM.personen, x.personen, "kompetenzNachweise", { nurEntferntFn: kompetenzNachweiseNurEntfernt }),
            ].filter(Boolean);
            if (t4Modi.length) pruefungen.push({ funktionsNr: "T4", modus: t4Modi.every((m) => m === "entfernen") ? "entfernen" : "nutzen" });
            const t5Modus = arrayFeldTarifModus(altM && altM.einarbeitung, x.einarbeitung);
            if (t5Modus) pruefungen.push({ funktionsNr: "T5", modus: t5Modus });
            const p6Modi = [
              arrayFeldTarifModus(altM && altM.schichtmodelle, x.schichtmodelle),
              schichtmodellFassungenTarifModus(altM && altM.schichtmodellFassungen, x.schichtmodellFassungen),
              personenListenTarifModus(altM && altM.personen, x.personen, "schichtmodellZuordnungen"),
            ].filter(Boolean);
            if (p6Modi.length) pruefungen.push({ funktionsNr: "P6", modus: p6Modi.every((m) => m === "entfernen") ? "entfernen" : "nutzen" });
            if (x.selbstplanung !== undefined && x.selbstplanung !== null && !Array.isArray(x.selbstplanung)) {
              pruefungen.push({ funktionsNr: "P9", modus: "nutzen" });
            } else {
              const altSp = Array.isArray(altM && altM.selbstplanung) ? altM.selbstplanung : [];
              const neuSp = Array.isArray(x.selbstplanung) ? x.selbstplanung : [];
              if (!isDeepStrictEqual(altSp, neuSp)) {
                pruefungen.push({ funktionsNr: "P9", modus: selbstplanungNurEntfernt(altSp, neuSp) ? "entfernen" : "nutzen" });
              }
            }
            const p10Modus = arrayFeldTarifModus(altM && altM.sondereinsaetze, x.sondereinsaetze);
            if (p10Modus) pruefungen.push({ funktionsNr: "P10", modus: p10Modus });
            const altAbw = Array.isArray(altM && altM.abwesenheiten) ? altM.abwesenheiten : [];
            const neuAbw = Array.isArray(x.abwesenheiten) ? x.abwesenheiten : [];
            const altAusgl = altAbw.filter((e) => e && e.art === "ausgleich");
            const neuAusgl = neuAbw.filter((e) => e && e.art === "ausgleich");
            if (!isDeepStrictEqual(altAusgl, neuAusgl)) {
              pruefungen.push({ funktionsNr: "P21", modus: listeNurEntfernt(altAusgl, neuAusgl) ? "entfernen" : "nutzen" });
            }
            const s8Modus = arrayFeldTarifModus(altM && altM.zuschlaege, x.zuschlaege);
            if (s8Modus) pruefungen.push({ funktionsNr: "S8", modus: s8Modus });
            if (pruefungen.length) {
              const ergT = await tarifZugriffListePruefen({ store, s, betrieb: altM || x, pruefungen, pfad: teilweg ? "/api/bestand/teile" : "/api/bestand", art: "schreiben", k: ks, wer, protokollFn: protokoll });
              if (ergT.blockiert) {
                await protokoll("schreiben", ks, "abgewiesen", `Tarifzugriff ${ergT.funktionsNr || "?"} (${ergT.code || ergT.status})`, wer);
                const fT = tarifAntwortAus(ergT);
                return antwort(fT.koerper, fT.status);
              }
              if (ergT.waereBlockiert && !tarifHinweisPut) tarifHinweisPut = ergT;
            }
          }
        }
        /* MODINERT-L4 (Audit Modul-inert 2026-11-24, G9): `rechnungen` übernimmt die Rechtezusammenführung für den
           Betreiber aus der Übermittlung. Hier prüft der Server: gespeicherte Rechnungen unveränderlich (nicht ändern,
           nicht löschen; Reihenfolge vom Server), neue nach festem Schema, Paketpositionen nur buchbar mit Grund und ohne
           Pilot, Storno nur als Gegenbuchung; lfd, erstellt, datum und faellig setzt der Server
           (lib/rechnungsausgang.mjs). Antwort und Protokoll ohne Werte aus der Rechnung. */
        /* B-3 Nachtrag (Opus-Nachprüfung W57): neue E-13-Bestätigungsaufgaben nicht an Platzhalterpersonen. Die
           Rechtezusammenführung ist synchron und kennt die Zugänge nicht — darum hier, an Ort und Stelle (zuSchreiben
           bleibt dasselbe Objekt), und nur, wenn diese Übermittlung überhaupt neue Aufgaben angelegt hat. */
        if (Array.isArray(zuSchreiben.mandanten)) {
          const altListe = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [];
          const altZu = (x) => altListe.find((a) => a && x && a.id === x.id) || null;
          const mitNeuen = zuSchreiben.mandanten.filter((x) => aufgabenOhnePlatzhalter(altZu(x), x, ALLE_AUFGABEN) !== null);
          if (mitNeuen.length) {
            const ohneP = await platzhalterPersonen(store, s.bestand);
            for (const x of mitNeuen) {
              const liste = aufgabenOhnePlatzhalter(altZu(x), x, ohneP);
              if (liste) x.nachrichten = liste;
            }
          }
        }
        /* W189 (F31 b, dunkel hinter CENTRIC_PLAN_NACHTRAG, lib/plan-nachtrag.mjs): vergangene Abweichungen (vor gestern)
           nur mit Plan-Nachtrag (Grund je Zelle), im abgeschlossenen Monat nur über die Korrekturrevision. Geprüft gegen
           das, was wirklich gespeichert würde (nach der Rechtezusammenführung, gleich für Voll- und Teilweg; eine
           gekürzte Sicht erscheint so nicht als Löschung). Ausgenommen: der Löschweg und der Löschlauf nach Fristablauf.
           `planNachtraege` ist ein Serverfeld: immer aus dem gespeicherten Stand (an Ort und Stelle — zuSchreiben bleibt
           dasselbe Objekt). Schalter aus: keine Prüfung; ohne gespeichertes Feld bleibt der Betrieb unverändert. */
        if (Array.isArray(zuSchreiben.mandanten)) {
          const nachtragPruefen = planNachtragAn() && !loeschweg;
          const nachtragRoh = rumpf && typeof rumpf === "object" ? rumpf.nachtrag : undefined;
          const nf = nachtragPruefen ? nachtragFormFehler(nachtragRoh) : null;
          if (nf) {
            await protokoll("schreiben", ks, "abgewiesen", "Plan-Nachtrag: Form", wer);
            return antwort({ fehler: "Der Plan-Nachtrag ist unvollständig.", code: "NACHTRAG_UNGUELTIG", text: nf }, 422);
          }
          const altListeN = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [];
          const amN = new Date().toISOString();
          let mandantenNNeu = null;
          for (let miN = 0; miN < zuSchreiben.mandanten.length; miN++) {
            const x = zuSchreiben.mandanten[miN];
            if (!x || typeof x !== "object") continue;
            const a = altListeN.find((y) => y && y.id === x.id) || null;
            let eintraege = [];
            if (nachtragPruefen) {
              const r = planNachtragPruefen(a, x, { heute: heuteBerlin(), nachtrag: nachtragRoh, am: amN, von: s.person ?? null, loeschlauf: voll });
              if ("absage" in r) {
                await protokoll("schreiben", ks, "abgewiesen", `Vergangener Plan: ${r.absage.code}`, { ...wer, tag: r.absage.tag });
                return antwort({ fehler: "Vergangener Dienstplan.", code: r.absage.code, text: r.absage.grund, tag: r.absage.tag,
                  ...(r.absage.monat ? { monat: r.absage.monat } : {}),
                  /* W196: die Zellen ohne Grund (nur eigene, eben gesendete Schlüssel) für das Grundfeld der Oberfläche. */
                  ...(Array.isArray(r.absage.zellen) ? { zellen: r.absage.zellen } : {}) }, r.absage.status);
              }
              eintraege = r.eintraege;
            }
            if (eintraege.length || Object.prototype.hasOwnProperty.call(x, NACHTRAG_FELD) || (a && Object.prototype.hasOwnProperty.call(a, NACHTRAG_FELD))) {
              const g = nachtragsfeldSetzen(a, x, eintraege);
              /* W198 (F31 b): Einzelanonymisierung über das Speichern — Gründe anonymisierter Personen gehen. NUR anonymisieren
                 (Opus-Punkt 6): Das Fristkürzen bleibt allein dem Löschlauf (aufbewahrung.mjs) mit derselben Sperrmenge wie die
                 Plandaten (gesperrt, vorläufige Regel, Teilausführung, Löschbuch `ohne`) und mit Löschbuch-Eintrag. */
              if (Array.isArray(g[NACHTRAG_FELD]))
                g[NACHTRAG_FELD] = nachtraegeKuerzen(g[NACHTRAG_FELD], { anonym: anonymeKennungen(x.personen) }).liste;
              const hatNeu = Object.prototype.hasOwnProperty.call(g, NACHTRAG_FELD);
              const hatAlt = Object.prototype.hasOwnProperty.call(x, NACHTRAG_FELD);
              if (!hatNeu && !hatAlt) continue;
              const altWertN = x[NACHTRAG_FELD];
              const neuWertN = g[NACHTRAG_FELD];
              const gleichListeN = Array.isArray(altWertN) && Array.isArray(neuWertN)
                && altWertN.length === neuWertN.length
                && altWertN.every((el, idx) => el === neuWertN[idx]);
              if (hatNeu && hatAlt && (altWertN === neuWertN
                || gleichListeN
                || (Object.isFrozen(x) && JSON.stringify(altWertN) === JSON.stringify(neuWertN)))) continue;
              if (Object.isFrozen(x)) {
                const kopie = { ...x };
                if (hatNeu) kopie[NACHTRAG_FELD] = neuWertN; else delete kopie[NACHTRAG_FELD];
                if (!mandantenNNeu) mandantenNNeu = [...zuSchreiben.mandanten];
                mandantenNNeu[miN] = kopie;
              } else {
                if (hatNeu) x[NACHTRAG_FELD] = neuWertN; else delete x[NACHTRAG_FELD];
              }
            }
          }
          if (mandantenNNeu) zuSchreiben.mandanten = mandantenNNeu;
        }
        let rechnungenNeu = null;
        if (s.rolle === "betreiber") {
          /* W225: Betriebe anlegen, löschen oder umsortieren nur mit eindeutigen Kennungen und nicht, solange im Raum ein
             Zugang ohne Kennung seinen Betrieb über die Stelle findet (lib/erstbefuellung.mjs, betriebslisteAenderung).
             Die Zugänge werden nur gelesen, wenn sich die Folge der Kennungen ändert. */
          const altB = jetzt && jetzt.bestand ? jetzt.bestand : null;
          const folgeGleich = !!altB && JSON.stringify((altB.mandanten || []).map((m) => m && m.id))
            === JSON.stringify((zuSchreiben.mandanten || []).map((m) => m && m.id));
          const blG = folgeGleich ? null : await betriebslisteAendernPruefen(store, altB, zuSchreiben, s.bestand);
          if (blG) {
            await protokoll("schreiben", ks, "abgewiesen", `Betriebsliste: ${blG.slice(0, 80)}`, wer);
            return antwort({ fehler: "Die Betriebe wurden nicht geändert.", code: "BETRIEBSLISTE_BINDUNG",
              text: `${blG} Es wurde nichts geändert.` }, 409);
          }
          const rgS = rechnungenPruefen(zuSchreiben.rechnungen, jetzt && jetzt.bestand ? jetzt.bestand.rechnungen : undefined,
            { mandanten: zuSchreiben.mandanten, heute: heuteBerlin(), jetzt: new Date().toISOString() });
          if ("fehler" in rgS) {
            await protokoll("schreiben", ks, "abgewiesen", `Rechnungen: ${rgS.fehler.code}`, wer);
            return antwort({ fehler: "Die Rechnung wurde nicht gespeichert.", code: rgS.fehler.code,
              text: `${rgS.fehler.grund} Es wurde nichts geändert.`, feld: rgS.fehler.feld }, 422);
          }
          /* An Ort und Stelle (wie dienstartenAngleichen): die offene Fachprüfung hängt an diesem Objekt. */
          if (zuSchreiben.rechnungen !== undefined || rgS.geaendert) zuSchreiben.rechnungen = rgS.rechnungen;
          if (rgS.neu) rechnungenNeu = rgS;
        }
        /* Dienstarten (A-4, Betreiberentscheidung 2026-11-13): Eine NEUE Dienstart ohne mindest ist 422 — nichts wird
           still als 0 gelesen; ein neues oder geändertes mindest muss ganze Zahlen 0..999 tragen, sonst 422. Eine
           gespeicherte Dienstart ohne Angabe behält ihren gespeicherten Stand (auch das Fehlen, byte-gleich; an Ort
           und Stelle — zuSchreiben bleibt dasselbe Objekt, die offene Fachprüfung hängt daran). Nach der
           Rechteprüfung (zusammenfuehren), gilt für Voll- und Teilweg; vor Fachprüfung und Strukturbremse, damit
           eine Abweisung kein Kontingent verbraucht. */
        dienstartenAngleichen(zuSchreiben, jetzt ? jetzt.bestand : null);
        const daS = dienstartenFehler(zuSchreiben, jetzt ? jetzt.bestand : null);
        if (daS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${daS.grund}`, wer);
          return antwort({ fehler: "Die Dienstart ist unvollständig.",
            text: `${daS.grund} Es wurde nichts geändert.`, feld: daS.feld }, 422);
        }
        /* W189 (F31 a, ohne Schalter — rein additiv, lib/dienstart-archiv.mjs): `archiviert` an einer Dienstart ändern nur
           mit org.edit oder pattern.edit (ausdrücklich geprüft, nicht nur über die Rechtekette); den Verlauf setzt der
           Server. Archivieren nicht bei Schichtfolge oder Einteilung ab heute; keine neue Einteilung mit einer
           archivierten Dienstart. Gilt für Voll-PUT und Teilweg (nach der Zusammenführung, an Ort und Stelle). */
        if (archivGeaendert(zuSchreiben, jetzt ? jetzt.bestand : null) && !(darf(s.rolle, "org.edit") || darf(s.rolle, "pattern.edit"))) {
          await protokoll("schreiben", ks, "abgewiesen", "Dienstart archivieren: Recht", wer);
          return antwort({ fehler: "Keine Schreibberechtigung.", code: DIENSTART_ARCHIV_RECHT,
            text: "Dienstarten archivieren oder reaktivieren dürfen nur Leitung und Planung." }, 403);
        }
        archivAngleichen(zuSchreiben, jetzt ? jetzt.bestand : null, { am: new Date().toISOString(), von: s.person ?? null });
        const arS = archivFehler(zuSchreiben, jetzt ? jetzt.bestand : null, heuteBerlin(), { modelleMit: (x, id) => modelleMitDienstartBetrieb(x, id, heuteBerlin()) });
        if (arS) {
          await protokoll("schreiben", ks, "abgewiesen", `Dienstart archiviert: ${arS.code}`, wer);
          return antwort({ fehler: "Die Dienstart ist archiviert.", code: arS.code, text: arS.grund,
            ...(Array.isArray(arS.modelle) ? { modelle: arS.modelle } : {}) }, 409);
        }
        /* Bedarf je Einheit (E-15): fehlt er an einer gespeicherten Einheit (oder null), bleibt der gespeicherte Stand;
           neu oder geändert muss er gültig sein (einheitsbedarf.mjs). Voll- und Teilweg, nach der Rechteprüfung. */
        einheitenBedarfAngleichen(zuSchreiben, jetzt ? jetzt.bestand : null);
        /* Tageszuordnung (E-15, W10 H-2): fehlt das Feld ganz oder ist es null, bleibt der gespeicherte Stand. */
        einsatzbereicheAngleichen(zuSchreiben, jetzt ? jetzt.bestand : null);
        /* Tageszuordnung Einsatzort (Geo P2, ISSUE:12): fehlt das Feld ganz, bleibt der gespeicherte Stand. */
        einsatzortAmAngleichen(zuSchreiben, jetzt ? jetzt.bestand : null);
        /* Entfällt der Dienst einer Person an einem Tag in diesem Schreiben, entfällt ihre Tageszuordnung mit (kein verwaister Eintrag). */
        const ebVorB = teilweg && teilMandant && Array.isArray(zuSchreiben.mandanten)
          ? (zuSchreiben.mandanten.find((x) => x && x.id === teilMandant)?.einsatzbereiche || null)
          : null;
        bestandZuordnungenBereinigen(zuSchreiben, jetzt ? jetzt.bestand : null);
        if (teilweg && teilMandant && teilBeruehrt && ebVorB && typeof ebVorB === "object" && !Array.isArray(ebVorB)) {
          const ebNachB = Array.isArray(zuSchreiben.mandanten)
            ? (zuSchreiben.mandanten.find((x) => x && x.id === teilMandant)?.einsatzbereiche || null)
            : null;
          if (ebNachB !== ebVorB) {
            if (!teilBeruehrt.kern.includes("einsatzbereiche")) teilBeruehrt.kern.push("einsatzbereiche");
            const entferntEB = Object.keys(ebVorB).filter((k) => (!ebNachB || !Object.prototype.hasOwnProperty.call(ebNachB, k))
              && !!teilEBSichtVorher && Object.prototype.hasOwnProperty.call(teilEBSichtVorher, k));
            if (entferntEB.length) teilBereinigt = { einsatzbereiche: entferntEB, vorherVersion: teilVersion(teilEBSichtVorher) };
            if (c) return { stufe1: "einsatzbereiche-bereinigt" };
          }
        }
        const ebS = einheitenBedarfFehler(zuSchreiben, jetzt ? jetzt.bestand : null);
        if (ebS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${ebS.grund}`, wer);
          return antwort({ fehler: "Der Bedarf je Einheit ist ungültig.",
            text: `${ebS.grund} Es wurde nichts geändert.`, feld: ebS.feld }, 422);
        }
        /* P2-12 (Variante B, Betreiberentscheidung 2026-11-18): Ein NEU eingeführter oder GEÄNDERTER Eintrag in
           erfassung/abweichungen/abwesenheiten/anfragen/ausschreibungen/krankmeldungen mit einem Kalendertag, den es nicht
           gibt (2026-02-30) oder der nicht die Form JJJJ-MM-TT hat (2026-2-3), ist 422 — nur diese
           Anfrage. Gespeicherte Alteinträge bleiben unverändert speicherbar (weder normalisiert noch gefiltert noch
           gelöscht) und blockieren keine unabhängigen Speichervorgänge. Voll- und Teilweg, nach der Rechteprüfung. */
        const ktS = await inHaeppchen(kalendertagFehlerSchritte(zuSchreiben, jetzt ? jetzt.bestand : null));   // W131
        if (ktS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${ktS.code}`, wer);
          return antwort({ fehler: "Diesen Kalendertag gibt es nicht.", code: ktS.code,
            text: `${ktS.grund} Es wurde nichts geändert.`, feld: ktS.feld }, 422);
        }
        /* W250: nur ein neuer oder geänderter Austritt muss ein gültiger Tag ab dem Eintritt sein (lib/austritt.mjs). */
        const aus = austrittFehler(jetzt ? jetzt.bestand : null, zuSchreiben)
          || letzteLeitungFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (aus) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${aus.code}`, wer);
          return antwort({ fehler: "Dieser Austritt ist nicht möglich.", code: aus.code, text: `${aus.grund} Es wurde nichts geändert.` }, 422);
        }
        /* WP-14c-Nachbesserung: Eine NEUE oder GEÄNDERTE Ist-Zeit mit ungültiger Pause (negativ, Text, über PAUSE_MAX,
           so lang wie die Anwesenheit) ist 422 — sie zählte sonst still als mehr oder als 0 h Arbeitszeit. Alteinträge
           bleiben unverändert speicherbar (P2-16). Voll- und Teilweg, nach der Rechteprüfung. */
        const paS = await inHaeppchen(erfassungPauseFehlerSchritte(zuSchreiben, jetzt ? jetzt.bestand : null));   // W131
        if (paS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${paS.code}`, wer);
          return antwort({ fehler: "Die Pause einer Ist-Zeit ist ungültig.", code: paS.code,
            text: `${paS.grund} Es wurde nichts geändert.`, feld: paS.feld }, 422);
        }
        /* GD2: Lage eines neuen oder geänderten zweiten Abschnitts wie beim Antrag — bisher prüfte sie nur die Oberfläche. */
        const zaS = await inHaeppchen(erfassungZweiterAbschnittFehlerSchritte(zuSchreiben, jetzt ? jetzt.bestand : null));
        if (zaS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${zaS.code}`, wer);
          return antwort({ fehler: "Der zweite Abschnitt einer Ist-Zeit ist ungültig.", code: zaS.code,
            text: `${zaS.grund} Es wurde nichts geändert.`, feld: zaS.feld }, 422);
        }
        /* IMP-6, Vorbedingung vor P2-4 Punkt 6 (Review #369): Ein verkürztes Schichtmodell, an dem eine Zuordnung einen
           Versatz ≥ neue Länge trägt, ist 422 MODELL_VERKUERZT_VERSATZ — kein stilles „ungültig“, kein Modulo, kein
           Ersatzwert. Voll- und Teilweg, nach der Rechteprüfung (ohne Recht bleiben die Modelle ohnehin gespeichert). */
        const mkS = modellKuerzungFehlerBestand(zuSchreiben, jetzt ? jetzt.bestand : null);
        if (mkS) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${mkS.code}`, wer);
          return antwort({ fehler: "Das Schichtmodell ist für eine Zuordnung zu kurz.", code: mkS.code,
            text: `${mkS.grund} Es wurde nichts geändert.`, feld: mkS.feld }, 422);
        }

        /* Entwurfsmodell (P18-7): Im aktivierten Betrieb gehen Änderungen an `abweichungen` in Monaten mit Version nur über
           Entwurf und Veröffentlichung (Sofortweg: P18-8). Maßgeblich ist der gespeicherte Betrieb. Dunkel ohne die Konstante.
           Auch der Löschlauf der Leitung läuft durch die Sperre (Review W10 L-2): das fristgerechte Löschen lässt
           direkteAenderungGesperrt selbst durch (Review W6b L-3), alles andere nicht. */
        const jetztE = new Date();
        if (ENTWURFSMODELL_AN === true) {
          for (const x of Array.isArray(zuSchreiben.mandanten) ? zuSchreiben.mandanten : []) {
            /* Review W10 M-3: mit Zeitpunkt — ein laufender Nachtdienst von gestern zählt wie heute. */
            const gE = x && typeof x === "object" ? direkteAenderungGesperrt(altNachId.get(x.id) || null, x, ENTWURFSMODELL_AN, betriebstag(jetztE), jetztE) : null;
            if (gE) {
              await protokoll("schreiben", ks, "abgewiesen", `Entwurfsmodell: ${gE.code}`, wer);
              return antwort({ fehler: "Dieser Monat ist veröffentlicht.", code: gE.code,
                text: "Änderungen an einem veröffentlichten Monat gehen über den Entwurf und die Veröffentlichung. Es wurde nichts geändert." }, 409);
            }
          }
        }

        /* Die offene Fachprüfung (WP-22) hängt am Ergebnis von zusammenfuehren (WeakMap) —
           vor jedem Umbau von zuSchreiben holen, sonst ginge sie verloren (die Sperren wären wirkungslos). */
        /* ACHTUNG Reihenfolge: Die offene Fachprüfung (Mutterschutz, Jugendschutz …) hängt als
           WeakMap-Eintrag (OFFENE_PRUEFUNG in rechte.mjs) am OBJEKT, das zusammenfuehren
           zurückgab. stempelSichern (unten) baut ein neues Objekt; wer hier erst danach fragt,
           bekommt null — und jede Sperre ist wirkungslos. Test: stempel-fachpruefung.test.js. */
        const offen = fachpruefungOffen(zuSchreiben);
        let stempelVerworfen = 0;

        /* Gespeichert werden die gespeicherten Stempel (Stempel-Integrität,
           siehe oben) — in den Monaten, die die Übermittlung unverändert
           kennt; in den übrigen entscheidet der Drei-Wege-Abgleich. */
        {
          let geloescht = 0;
          /* W131: je Mandant in Häppchen (lib/nachgeben.mjs); Reihenfolge und Ergebnis wie bisher (map). */
          const gesichert = [];
          for (const x of (zuSchreiben.mandanten || [])) {
            if (!x || typeof x !== "object") { gesichert.push(x); continue; }
            const r = await inHaeppchen(stempelSichernSchritte(altNachId.get(x.id) || null, gesendetNachId.get(x.id), x, stempelO));
            geloescht += r.geloescht;
            stempelVerworfen += r.verworfen;
            gesichert.push(r.mandant);
          }
          zuSchreiben = { ...zuSchreiben, mandanten: gesichert };
          /* B-N3: Das Löschen abgelaufener Stempel per Speichern (Löschlauf der Leitung, geloescht)
             ist bewusst nicht an den Modus des Datenschutzlaufs gekoppelt: Der Modus steuert den
             täglichen Lauf des Servers; die Leitung löscht in der Oberfläche von Hand, wenn die Frist
             abgelaufen ist (Art. 5 Abs. 1 lit. e DSGVO, mindestens 24 Monate). Es steht im
             Betriebsprotokoll des Servers. */
          if (geloescht) await protokoll("schreiben", ks, "loeschlauf",
            `${geloescht} Stempel nach Ablauf der Aufbewahrungsfrist gelöscht`, wer);
          if (stempelVerworfen) await protokoll("schreiben", ks, "stempel-verworfen",
            `${stempelVerworfen} Einträge jenseits der Aufbewahrungsfrist aus einer älteren Kopie nicht übernommen`, wer);
        }
        await nachgeben();                                                  // W128: Phasengrenze

        /* Entwurfsmodell, Nachweis (Review W10 I-3, Koordinator 2026-12-03): Rückwirkende Änderungen an veröffentlichten Tagen
           (vor heute, über den PUT frei) hängen an die Version einen Verlaufseintrag „nachtrag“ — gleiche Version, keine
           Mitteilung, nur Zahl und Tage. Nach der offenen Fachprüfung (WeakMap, oben), wie die Stempelsicherung. */
        if (ENTWURFSMODELL_AN === true) {
          zuSchreiben = { ...zuSchreiben, mandanten: (zuSchreiben.mandanten || []).map((x) => (x && typeof x === "object"
            ? nachtragVermerken(altNachId.get(x.id) || null, x, ENTWURFSMODELL_AN,
              { heute: betriebstag(jetztE), am: jetztE.toISOString(), von: s.person ?? null })
            : x)) };
        }

        /* Fachprüfung (WP-22) in Häppchen, damit eine große Nachrechnung keinen
           anderen Betrieb aufhält (Review B2): höchstens HAEPPCHEN_MS am Stück,
           insgesamt höchstens ZEITBUDGET_MS — sonst 503 „bitte erneut". Eine
           Strukturänderung (Schichtfolge, Dienstzeiten, Personen …) ist je
           Raum gebremst. */
        if (offen) {
          if (strukturAenderung(offen.alt, offen.neu)) {
            if (c) return { stufe1: "struktur" };                        // Variante C: Horizont, vor der Bremse
            const sb = strukturBremse(`${s.bestand}|${offen.mandantId}`);
            if (!sb.frei) return zuVielAntwort(sb.wartet);
          }
          /* W189 (Opus-Korrektur): das gespeicherte Nachtragsprotokoll zählt beim Löschen einer Dienstart als vergangener Bezug. */
          const gespeichertN = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten)
            ? jetzt.bestand.mandanten.find((y) => y && String(y.id) === String(offen.mandantId)) : null;
          const fach = await fachpruefungUebermittlungAsync(offen.alt, offen.neu, undefined, { imBereich: offen.imBereich,
            ...(gespeichertN && Array.isArray(gespeichertN[NACHTRAG_FELD]) ? { nachtraege: gespeichertN[NACHTRAG_FELD] } : {}) });
          if (letzteLaufzeit && (letzteLaufzeit.mittelbar || letzteLaufzeit.ms >= 300))
            console.log(`[schutzdurchsetzung] ${letzteLaufzeit.ms} ms (längster Block ${letzteLaufzeit.blockMs} ms), ${letzteLaufzeit.personen} Personen, ${letzteLaufzeit.geprueft} Einteilungen geprüft`);
          if (fach && fach.zeitbudget) {
            await protokoll("schreiben", ks, "zeitbudget", "Fachprüfung abgebrochen", wer);
            return antwort({ fehler: "Die Prüfung dauert gerade zu lange.",
              text: "Bitte die Strukturänderung in kleineren Schritten speichern — etwa die Schichtfolge nur für einen Teil der Einheiten — oder gleich noch einmal versuchen." }, 503);
          }
          if (fach && fach.sperre) {
            await protokoll("schreiben", ks, "abgewiesen", fach.sperre, wer);
            return antwort(sperreAntwort(fach), 403);   // Regel (REGEL_SPERRE) oder Berechtigung — Befund 5
          }
          if (fach && fach.warnungen) {
            await protokoll("schreiben", ks, "bestaetigung-noetig", `${fach.warnungen.length} Einteilungen`, wer);
            return antwort({ fehler: "Diese Änderung braucht eine Bestätigung.", fachbefunde: fach.warnungen,
              sammelVorschlag: fach.sammelVorschlag || [], etag: jetzt ? jetzt.stand : null }, 409);
          }
          if (Array.isArray(zuSchreiben.mandanten))
            zuSchreiben = { ...zuSchreiben, mandanten: zuSchreiben.mandanten.map((m) => (m && m.id === offen.mandantId ? sammelAnzahlSetzen(m, fach && fach.sammel, offen.alt) : m)) };
          if (fach && fach.konflikte && Array.isArray(zuSchreiben.mandanten))
            zuSchreiben = { ...zuSchreiben, mandanten: zuSchreiben.mandanten.map((m) => (m && m.id === offen.mandantId ? schutzKonfliktMitteilungen(offen.alt, m, fach.konflikte, s.person) : m)) };
        }

        zuSchreiben = personenAngleichen(uebergabenAngleichen(zuSchreiben));

        /* WP-48.4 (Review PR #346, M1): Ändert der Löschlauf nach der Kette am eigenen Betrieb nichts außer seinem
           Protokolleintrag (etwa nur eingefrorenes Ist jenseits der Frist, das das Speichern nie löscht), wird nichts
           geschrieben und nichts ins Betriebsprotokoll eingetragen — kein „… gelöscht" ohne Löschung. */
        /* F23 (a), W183 (CENTRIC_LOESCHWEG_KONTROLLIERT): Standort-Ergebnisse jenseits der Frist entfernt der Server selbst —
           nach der Kette, die sie als Beleg schützt, und nur am eigenen Betrieb: Prüfvermerk am Stempel, in abgeschlossenen
           Monaten Prüfsumme neu gebunden mit Verlaufsereignis (standortloeschung.mjs, standortLoeschen; dieselbe Rechnung wie raeumen). */
        if (loeschweg && loeschStandortTag && zuSchreiben && Array.isArray(zuSchreiben.mandanten)) {
          /* L-10 (#30): Pilot-Richtlinie direkt vor standortLoeschen fail-closed gegen Vertrag/Mandant prüfen. */
          const zielStandort = zuSchreiben.mandanten.find((x) => x && x.id === loeschMandant) || null;
          if (zielStandort) {
            const prSt = await pilotRichtlinieLesen(store, s.bestand, loeschMandant, zielStandort);
            if (prSt && prSt.fehler) {
              await protokoll("loeschlauf", ks, "fehler", `Vertragsrichtlinie nicht lesbar (${prSt.grund})`, wer);
              return antwort({ fehler: "Die Vertragsrichtlinie konnte nicht geprüft werden. Nichts gelöscht.", code: "VERTRAG_UNGUELTIG" }, 503);
            }
            if (prSt && prSt.profil) {
              const pfStRoh = rumpf.pilotFreigabe && typeof rumpf.pilotFreigabe === "object" && !Array.isArray(rumpf.pilotFreigabe)
                ? rumpf.pilotFreigabe : {};
              const frSt = loeschfreigabePruefen(prSt.profil, {
                ...pfStRoh,
                ...(loeschPilotBestaetigtAm ? { bestaetigtAm: loeschPilotBestaetigtAm } : {}),
              });
              if (!frSt.ok || frSt.mandantId !== loeschMandant) {
                const codeSt = !frSt.ok ? (frSt.code || "RICHTLINIE_ABGEWIESEN") : "MANDANT_ABWEICHUNG";
                const hinweiseSt = !frSt.ok ? [...frSt.fehler] : ["Kontaktprofil passt nicht zu diesem Betrieb."];
                await protokoll("loeschlauf", ks, "abgewiesen", `Pilot-Richtlinie (Standort): ${codeSt}`.slice(0, 300), wer);
                return antwort({ fehler: "Die Löschfreigabe erfüllt die hinterlegte Pilot-Richtlinie nicht.",
                  code: codeSt, hinweise: hinweiseSt }, 403);
              }
            }
          }
          zuSchreiben = { ...zuSchreiben, mandanten: zuSchreiben.mandanten.map((x) => {
            if (!x || x.id !== loeschMandant) return x;
            const r = standortLoeschen(x, loeschStandortTag, stichtage(x, loeschStandortTag).standort);
            loeschStandortZurueck = r.zurueck;          // fail-closed je Monat (laufende Korrektur, Prüfsumme schon abweichend)
            return r.mandant;
          }) };
        }
        if (loeschweg) {
          const finde = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten.find((x) => x && x.id === loeschMandant) : null);
          const vorherL = finde(personenAngleichen(uebergabenAngleichen(jetzt.bestand)));
          if (ohneWirkung(vorherL, finde(zuSchreiben))) {
            await protokoll("loeschlauf", ks, "ohne-wirkung", "nichts löschbar über diesen Weg", wer);
            return antwort({ ok: true, ausgefuehrt: false, faellig: true, ohneWirkung: true, bericht: loeschBericht,
              ...(loeschStandortZurueck ? { standortZurueckgehalten: loeschStandortZurueck,
          standortHinweis: `Standort-Ergebnisse an ${loeschStandortZurueck === 1 ? "1 Stempel" : `${loeschStandortZurueck} Stempeln`} nicht gelöscht (Prüfsumme oder Korrektur des Monats).` } : {}),
              text: "Über diesen Weg ist nichts mehr zu löschen. Eingefrorenes Ist jenseits der Frist entfernt nur der tägliche Datenschutzlauf im Modus „an“. Es wurde nichts geändert." });
          }
        }
        /* F23 (d), Korrektur X: Das Zusammenführen verwirft jeden mitgeschickten Vermerk der Sperrmenge (rechte.mjs). Nur
           die Teilausführung der Leitung setzt ihn hier aus ihrer eigenen Rechnung wieder (loeschlauf.mjs, sperrmenge). */
        if (loeschweg && loeschSperrmenge && zuSchreiben && Array.isArray(zuSchreiben.mandanten))
          zuSchreiben = { ...zuSchreiben, mandanten: zuSchreiben.mandanten.map((x) => (x && x.id === loeschMandant
            ? { ...x, aufbewahrung: { ...(x.aufbewahrung || {}), zuletztGesperrt: [...loeschSperrmenge] } } : x)) };
        groesseMerken(s.bestand, zuSchreiben);

        /* Einwilligungen nach dem Mutterschutzgesetz (Review N1): dass sie sich
           geändert haben, steht im Betriebsprotokoll — ohne Inhalt, ohne Person. */
        const einw = einwilligungsAenderungen(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (einw) await protokoll("schreiben", ks, "einwilligung-geaendert", `${einw} Person(en)`, wer);
        /* Branchenmodule (WP-19.0): geschaltet, Mitbestimmung bestätigt, Regelwert gesetzt — nur Modul und
           Art, ohne Person, Grundlage oder Person|Tag (WP-14b, M1). Wer, steht im Modulprotokoll des Betriebs. */
        for (const z of modulProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "branchenmodul", z, wer);
        /* Schichtmodelle und Zuordnungen (IMP-6 Teil 2): je Änderung nur Kennungen (Modell, Person, Zuordnung) — keine Namen,
           keine Modellnamen, keine Zeiträume. Wer, steht am Datensatz (geaendertVon). */
        for (const z of schichtzuordnungProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "schichtmodell", z, wer);
        /* Intelligence-Steuerung (WP-I16): Art, Ziel und Rolle — ohne Person und ohne Inhalt. */
        for (const z of kiSteuerungProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "ki-steuerung", z, wer);
        for (const z of betriebsratKontenZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "ki-steuerung", z, wer);
        /* Rücknahme einer Planfreigabe (WP-23b): ohne Monat, nur die Zahl. */
        const frei = freigabeRuecknahmen(jetzt ? jetzt.bestand : null, zuSchreiben);
        /* RB-2: eingegangene Krankmeldungen und unmittelbar (endgültig) eingetragene — nur Kennung, Schritt, Rolle. */
        const krankZeilen = krankProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben, s.rolle);
        /* RB-4: dazu je neuem Fall die Zahl der erzeugten Benachrichtigungen — ohne Person, Tag, Anmerkung. */
        krankZeilen.push(...krankBenachrichtigungZeilen(jetzt ? eigenerMandant(jetzt.bestand, s) : null, eigenerMandant(zuSchreiben, s)));
        {
          const altMd = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [];
          let weg = 0;
          for (const m of (Array.isArray(zuSchreiben.mandanten) ? zuSchreiben.mandanten : [])) weg += schutzEntferntAnzahl(altMd.find((a) => a && m && a.id === m.id), m);
          if (weg) await protokoll("schreiben", ks, "schutzangaben-entfernt", `${weg} Person(en)`, wer);
        }

        /* Form prüfen, bevor geschrieben wird. Die Rechteprüfung schützt vor
           fremdem Zugriff, nicht vor der eigenen fehlerhaften Anwendung — und
           ein halb übertragenes Objekt ersetzte bisher den ganzen Betrieb. */
        /* Standortangaben (Geo V1): neue oder geänderte Koordinaten und Umkreise
           nur in gültigen Bereichen — auch bei einem direkten Aufruf. */
        const standortGrund = bestandStandorteFehler(jetzt ? jetzt.bestand : null, zuSchreiben)
          || bestandDienstartOrtFehler(jetzt ? jetzt.bestand : null, zuSchreiben)
          || bestandEinsatzortAmFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (standortGrund) {
          await protokoll("schreiben", ks, "abgewiesen", `Standort: ${standortGrund}`, wer);
          return antwort({ fehler: "Ungültige Standortangabe.", text: `${standortGrund} Es wurde nichts geändert.` }, 422);
        }
        /* Fachkraftquote je Dienstart (Pflege, Klinik): neu oder geändert nur kein Wert oder ein Anteil über 0 bis 100 Prozent
           (lib/fachkraftquote.mjs); Voll- und Teilweg, jede Rolle; unverändert blockiert nie. */
        const quoteFehler = bestandFachkraftquoteFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (quoteFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Dienstart: Fachkraftquote ungültig", wer);
          return antwort({ fehler: "Die Fachkraftquote ist ungültig.", text: `${quoteFehler.grund} Es wurde nichts geändert.`, feld: quoteFehler.feld }, 422);
        }

        /* Einstellung Ruhezeit (Review B zu #631, Betreiberentscheidung 2026-11-29): ein NEUER oder GEÄNDERTER Wert nur
           11 bis 24 h (Zahl). Ein unveränderter Bestandswert — auch einer unter 11 oder ein ungültiger — blockiert das
           Speichern anderer Felder nicht (er gilt als 11 h und wird in der Oberfläche gekennzeichnet). Gilt für Voll- und
           Teilweg und jede Rolle; kein Ausnahme-Schalter. Protokoll ohne Wert und ohne Person. */
        const ruheFehler = bestandRuhezeitFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (ruheFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Einstellung Ruhezeit ungültig", wer);
          return antwort({ fehler: "Die Mindestruhezeit ist ungültig.", code: RUHEZEIT_UNGUELTIG_CODE,
            text: `${ruheFehler.grund} Es wurde nichts geändert.`, feld: ruheFehler.feld }, 422);
        }
        /* P5 (Betreiberentscheidung 2026-11-29): Eine NEUE oder in Form/Merker GEÄNDERTE Dienstart mit
           Rufbereitschafts-Merker ohne Form „ruf“ wird abgewiesen — der Merker allein nimmt nichts mehr von der
           Ruhezeitprüfung aus. Unveränderte gespeicherte Dienstarten blockieren nie (keine Umschreibung). */
        /* W75 [S] (A-6): Mindestgruppe neu oder geändert nur als ganze Zahl 5 bis 1000 (kleingruppe.mjs). Unverändert
           blockiert nie. Protokoll ohne Wert und ohne Person. */
        const kgFehler = bestandKleingruppeFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (kgFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Einstellung Mindestgruppe ungültig", wer);
          return antwort({ fehler: "Die Mindestgruppe ist ungültig.", code: KLEINGRUPPE_UNGUELTIG_CODE,
            text: `${kgFehler.grund} Es wurde nichts geändert.`, feld: kgFehler.feld }, 422);
        }
        const rufFehler = bestandRufmerkerFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (rufFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Dienstart: Rufbereitschafts-Merker ohne Form", wer);
          return antwort({ fehler: "Die Dienstart ist widersprüchlich.", code: RUFMERKER_UNGUELTIG_CODE,
            text: `${rufFehler.grund} Es wurde nichts geändert.`, feld: rufFehler.feld }, 422);
        }
        /* E-3 (Betreiberentscheidung 2026-12-03): Eine NEUE oder GEÄNDERTE betriebliche Arbeitszeitgrenze (Höchstspanne
           geteilter Dienste, Höchstarbeitszeit einschließlich Bereitschaft) nur mit Grundlage (Tarifvertrag oder
           Betriebsvereinbarung, Fundstelle, Gültigkeit) und nie über der gesetzlichen Obergrenze. Voll- und Teilweg, jede
           Rolle; ein unveränderter gespeicherter Stand blockiert nie. */
        const grenzFehler = bestandGrenzenFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (grenzFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Betriebliche Grenze ohne Grundlage oder über dem Gesetz", wer);
          return antwort({ fehler: "Die betriebliche Grenze ist ungültig.", code: GRENZE_UNGUELTIG_CODE,
            text: `${grenzFehler.grund} Es wurde nichts geändert.`, feld: grenzFehler.feld }, 422);
        }
        /* W206 / E7.1 (A-7 R-6): Tarifbindung des Betriebs — nur reguläre Leitung (kein Demo/Support/Sonderzugang),
           nur mit Beleg; eine NEUE oder GEÄNDERTE ungültige Angabe wird abgewiesen; unverändert blockiert nie.
           Reines Dokumentationsfeld ohne Wirkung auf Prüfungen (lib/tarifbindung.mjs). */
        const tarifAenderung = tarifbindungGeaendert(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (tarifAenderung && !tarifbindungDarfAendern(s)) {
          await protokoll("schreiben", ks, "abgewiesen", "Tarifbindung: Rolle oder Sitzungsart gesperrt", wer);
          return antwort({ fehler: "Keine Berechtigung für die Tarifbindung.", code: TARIFBINDUNG_VERBOTEN_CODE,
            text: "Die Angabe zur Tarifbindung darf nur die Leitung außerhalb von Demo-, Support- und Sonderzugängen ändern. Es wurde nichts geändert.",
            feld: tarifAenderung.feld }, 403);
        }
        const tarifFehler = bestandTarifbindungFehler(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (tarifFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Tarifbindung ohne Beleg oder ungültig", wer);
          return antwort({ fehler: "Die Angabe zur Tarifbindung ist ungültig.", code: TARIFBINDUNG_UNGUELTIG_CODE,
            text: `${tarifFehler.grund} Es wurde nichts geändert.`, feld: tarifFehler.feld }, 422);
        }
        /* Betreiberentscheidung 15.12.2026: harte Grenze des Stundenkontos (lib/kontogrenzen.mjs) und Feiertagsregel des Solls
           (lib/monatssoll.mjs) — eine NEUE oder GEÄNDERTE ungültige Angabe wird abgewiesen; unverändert blockiert nie. */
        const kontoregelFehler = bestandKontoregelnFehler(jetzt ? jetzt.bestand : null, zuSchreiben,
          { [KONTOGRENZE_HART_FELD]: kontoGrenzeHartFehler, [FEIERTAGSREGEL_FELD]: feiertagsregelFehler });
        if (kontoregelFehler) {
          await protokoll("schreiben", ks, "abgewiesen", "Kontogrenze oder Feiertagsregel ungültig", wer);
          return antwort({ fehler: "Die Angabe zum Stundenkonto ist ungültig.", code: KONTOGRENZE_UNGUELTIG_CODE,
            text: `${kontoregelFehler.grund} Es wurde nichts geändert.`, feld: kontoregelFehler.feld }, 422);
        }

        /* Auflage C (Datenreview PR #130): Personalnummer je Betrieb eindeutig — nur NEUE Doppelungen
           (bestehende bleiben unverändert, die eigene unveränderte Nummer ist kein Konflikt; lib/personalnummer.mjs).
           Bewusst minimal und vor jedem Schreiben; der ETag-/Segment-Konfliktschutz unten bleibt unverändert.
           Im Protokoll weder Nummer noch Person.
           Review d6c92e0 (Befund 1): Die Antwort nennt den ETag, den der Client geschickt hat, nicht den aktuellen
           Stand. Sie bringt keinen Bestand mit; ein neuerer ETag ohne Bestand ließe einen veralteten Client (auch
           eine ältere, noch zwischengespeicherte Oberfläche) beim nächsten Speichern eine zwischenzeitliche fremde
           Änderung ohne Konflikt überschreiben. */
        /* W78 F4 (Opus 1, Zusatz): geänderte Personalnummer → Mindestalter der Person beginnt neu (personalnummer.mjs). */
        /* W248b: Speicherweg — fällig nach dem GESPEICHERTEN eigenen Betrieb (loeschlauf.mjs). */
        await nachgeben();                                                  // W128: Phasengrenze
        if (!loeschweg) serverAnonym = speicherwegAnonym(jetzt ? eigenerMandant(personenAngleichen(jetzt.bestand), s) : null, s, heuteBerlin());
        if (personalnummerVerlaufVoll(jetzt ? jetzt.bestand : null, zuSchreiben, serverAnonym)) {
          await protokoll("schreiben", ks, "abgewiesen", "Personalnummer: Verlauf früherer Nummern voll", wer);
          return antwort({ fehler: "Personalnummer nicht änderbar.", code: VERLAUF_VOLL_CODE,
            text: "Diese Person hatte schon sehr viele Personalnummern. Eine weitere Änderung ist gesperrt — bitte mit dem Betreiber klären. Es wurde nichts geändert.",
            etag: etag ?? null }, 409);
        }
        zuSchreiben = personalnummerFristNeu(jetzt ? jetzt.bestand : null, zuSchreiben, new Date().toISOString(), serverAnonym);
        const kulanz = jetzt && !loeschweg && !s.demo && !s.nurSicherung
          ? await pruefePersonalzuwachs(store,s.bestand,jetzt.bestand,zuSchreiben,heuteBerlin())
            .catch(() => ({ok:false, code:"KULANZ_UNLESBAR", fehler:"Mitarbeitergrenze nicht prüfbar."}))
          : null;
        if (kulanz && !kulanz.ok) return antwort(kulanz,kulanz.code === "PERSONAL_GRENZE" ? 422 : 503);
        const pnr = personalnummerKonflikt(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (pnr) {
          await protokoll("schreiben", ks, "abgewiesen", "Personalnummer doppelt", wer);
          return antwort({ fehler: "Personalnummer schon vergeben.", code: "PERSONALNUMMER_DOPPELT",
            text: personalnummerText(pnr), etag: etag ?? null }, 409);
        }

        await nachgeben();                                                  // W128: Phasengrenze
        const form = await inHaeppchen(pruefeGestaltSchritte(zuSchreiben, { vorher: jetzt ? jetzt.bestand : null }));   // W131
        await nachgeben();                                                  // W128: Phasengrenze
        if (!form.ok) {
          await protokoll("schreiben", ks, "abgewiesen", `Gestalt: ${form.grund}`, wer);
          return antwort({ fehler: "Der Stand sieht unvollständig aus.",
            text: `${form.grund} Es wurde nichts geändert — bitte lade die Seite neu `
              + "und versuch es erneut.", feld: form.feld || null }, 422);
        }

        /* D-01 / L1: Aktivierung oder geänderte Zustellprüf-Angaben der automatischen Ausfallkette
           werden fail-closed gegen echte, nicht-trockene Mail- UND Push-Belege im Store geprüft. */
        const altMandantenMapAK = new Map((jetzt && Array.isArray(jetzt.bestand && jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [])
          .filter((m) => m && m.id !== undefined).map((m) => [String(m.id), m]));
        for (const mNeuZp of (Array.isArray(zuSchreiben && zuSchreiben.mandanten) ? zuSchreiben.mandanten : [])) {
          const akNeuZp = mNeuZp && mNeuZp.einstellungen && mNeuZp.einstellungen.ausfallkette;
          if (!akNeuZp || akNeuZp.an !== true) continue;
          const mAltZp = altMandantenMapAK.get(String(mNeuZp.id));
          const akAltZp = mAltZp && mAltZp.einstellungen && mAltZp.einstellungen.ausfallkette;
          const warAnZp = !!akAltZp && akAltZp.an === true;
          const zpGeaendert = !akAltZp
            || akAltZp.zustellpruefungOk !== akNeuZp.zustellpruefungOk
            || akAltZp.zustellpruefungAm !== akNeuZp.zustellpruefungAm
            || akAltZp.zustellpruefungRef !== akNeuZp.zustellpruefungRef;
          if (warAnZp && !zpGeaendert) continue;
          const zpBeleg = await zustellpruefungImStoreBelegt(store, s.bestand, mNeuZp.id);
          if (zpBeleg.fehler) {
            await protokoll("fehler", ks, "ausfallkette", "Zustellprüfung nicht lesbar", wer);
            return antwort({
              fehler: "Die Zustellprüfung für E-Mail und Push lässt sich gerade nicht überprüfen.",
              text: "Es wurde nichts gespeichert. Bitte später erneut versuchen.",
              code: "AUSFALLKETTE_ZUSTELLPRUEFUNG_UNPRUEFBAR",
            }, 503);
          }
          if (!zpBeleg.ok) {
            const fehlende = [!zpBeleg.mailOk ? "E-Mail" : null, !zpBeleg.pushOk ? "Push" : null].filter(Boolean).join(" und ");
            await protokoll("schreiben", ks, "abgewiesen", `Ausfallkette: echter Zustellbeleg fehlt (${fehlende})`, wer);
            return antwort({
              fehler: "Ausfallkette: Echter Zustellnachweis fehlt.",
              text: `Vor dem Einschalten der automatischen Ausfallkette muss eine reale, nicht-trockene Zustellung für ${fehlende} nachgewiesen sein. Es wurde nichts geändert.`,
              code: "AUSFALLKETTE_ZUSTELLPRUEFUNG_FEHLT",
              mailOk: zpBeleg.mailOk,
              pushOk: zpBeleg.pushOk,
            }, 422);
          }
        }

        /* Delta-Review f69fd931, F1 (lib/erstleitung.mjs, Regime-Marke): Ein Betrieb, den dieser Schreibvorgang NEU in
           den Raum bringt (heute nur der Betreiber-PUT, Konsole „neuerMandant“; rechte.mjs übernimmt ihn ganz), ist ein
           neuer Betrieb — für ihn gilt das strenge Regime ab der Anlage, wie bei /api/bestand-anlegen. Die Marke steht
           VOR dem Bestand: Scheitert sie, wird nichts geschrieben (503), es entsteht kein Betrieb ohne Marke. Bricht der
           Prozess zwischen Marke und Bestand ab, bleibt eine Marke für eine Kennung, die es (noch) nicht gibt —
           harmlos: Ein später unter dieser Kennung angelegter Betrieb ist neu und damit ohnehin streng. Gilt für Voll-
           und Teilweg und jede Rolle; eine Rolle, die keinen Betrieb anlegen kann, bringt keine neue Kennung. */
        const neueBetriebe = neueBetriebsKennungen(jetzt ? jetzt.bestand : null, zuSchreiben);
        if (neueBetriebe === null) {
          await protokoll("schreiben", ks, "abgewiesen", "Gestalt: neuer Betrieb ohne Kennung", wer);
          return antwort({ fehler: "Der Stand sieht unvollständig aus.",
            text: "Ein neuer Betrieb hat keine Kennung. Es wurde nichts geändert.", feld: "mandanten" }, 422);
        }
        if (neueBetriebe.length) {
          try {
            for (const id of neueBetriebe)
              await erstleitungRegimeVermerken(store, s.bestand, id, { durch: s.rolle === "betreiber" ? "Betreiber" : "Schreibweg" });
          } catch {
            await protokoll("schreiben", ks, "fehler", "Regime-Marke für neuen Betrieb nicht geschrieben", wer);
            return antwort({ fehler: "Der Betrieb lässt sich gerade nicht anlegen. Bitte später erneut versuchen.",
              text: "Es wurde nichts gespeichert." }, 503);
          }
        }

        /* Auffälliger Verlust wird nicht abgelehnt — es gibt gute Gründe, viel
           zu löschen —, aber vorher gesichert. Eine Sicherung, die niemand
           angefordert hat, ist genau dann wertvoll, wenn es niemand kommen sah.
           Betreiberentscheidung 2026-11-26 (A, WP-26 Nachtrag): Diese Sicherung ist der Rückweg für genau diesen
           Verlust. Scheitert sie (Ablage voll/nicht beschreibbar, alle Marken belegt), wird NICHT geschrieben — kein
           stiller Verlust des Rückwegs, kein „gesichert“ im Protokoll. Normales Speichern unter der Schwelle legt
           keine Sicherung an und ist davon nicht berührt. */
        if (jetzt) {
          const schrumpf = schrumpfung(jetzt.bestand, zuSchreiben);
          if (schrumpf.anteil >= SICHERUNGSSCHWELLE) {
            /* Variante C: Auf der Auswahl ist der Anteil nie kleiner als auf dem ganzen Bestand (gleicher Verlust, kleinerer
               Nenner); darunter also auch ganz. Darüber rechnet Stufe 1 genau und sichert aus dem ganzen Stand. */
            if (c) return { stufe1: "schrumpfung" };
            try {
              await sicherungAnlegen(store, s.bestand, jetzt.bestand,
                { metadata: { zeit: lesezeit,
                  durch: `automatisch vor Verlust von ${Math.round(schrumpf.anteil * 100)} %`,
                  automatisch: "ja", zeitquelle: "lesezeit" } });
            } catch (e) {
              await protokoll("schreiben", ks, "abgewiesen",
                `Sicherung fehlgeschlagen, Änderung nicht durchgeführt (vor Verlust ${schrumpf.vorher} → ${schrumpf.nachher} Datensätze)`, wer);
              console.error(`Sicherung vor Verlust (${s.bestand}) fehlgeschlagen, nichts gespeichert: ${String(e && /** @type {any} */ (e).message || e).slice(0, 200)}`);
              return antwort({ fehler: "Die Schutzsicherung vor dieser Änderung ließ sich nicht anlegen.",
                text: "Es wurde nichts gespeichert. Diese Änderung entfernt viele Einträge; ohne Sicherung davor wird sie "
                  + "nicht ausgeführt. Bitte später erneut versuchen oder den Betreiber verständigen.",
                code: "SICHERUNG_FEHLGESCHLAGEN" }, 503);
            }
            await sicherungenAusduennen(store, s.bestand);
            await protokoll("schreiben", ks, "gesichert",
              `${schrumpf.vorher} → ${schrumpf.nachher} Datensätze`, wer);
          }
        }

        /* Geschrieben wird je Monat. Zwei Planer, die an verschiedenen Monaten
           arbeiten, kollidieren dadurch nicht mehr — und wenn sie es doch tun,
           sagt die Absage, welcher Monat betroffen ist. */
        /* Variante C: Kern und jede Scherbe der Auswahl über den Segmentschreiber mit Parität (C5), Stand und Epoche des
           Lesens unter derselben Sperre. Monatsdaten außerhalb der Auswahl: Stufe 1. Ab hier kein Rückfall mehr. */
        const cTeile = c ? await teilwegTeile(zuSchreiben, /** @type {string[]} */ (cWahl)) : null;
        if (c && !cTeile) return { stufe1: "ausserhalb" };
        if (c) await cFreigeben(c);
        const erg = cTeile ? await teileSchreiben(store, s.bestand, cTeile, { erwarteterStand: etag, erwarteteEpoche: teilEpoche,
          durch: durch || s.name || "unbekannt", nachweisDurch: `${s.name || "unbekannt"} (${s.rolle || "unbekannt"})`,
          planProtokoll: { kennung: ks, wer }, paritaet: true, gelesen: jetzt })
          .catch((e) => { if (e && (e.code === BESTAND_UNLESBAR || e.code === ZUGANG_NICHT_BEENDET)) throw e; return { ok: false, grund: "unbestimmt" }; })
          : await bestandSchreiben(store, s.bestand, zuSchreiben, {
          erwarteterStand: etag ?? null,
          durch: durch || s.name || "unbekannt",
          /* F23 (d), Korrektur X: nur der Löschlauf der Leitung ist ein Serverweg für die Sperrmenge im Löschbuch. */
          ...(loeschweg ? { sperrVermerk: true } : {}),
          /* Opus-Review W71: der Nachweis des Wirkungsbeginns nennt die Sitzung, nie `durch` aus dem Rumpf. */
          nachweisDurch: `${s.name || "unbekannt"} (${s.rolle || "unbekannt"})`,
          gelesen: jetzt,
          /* X2: die Zeile plan-verworfen schreibt bestandSchreiben (eine je Vorgang), hier mit Kennung und Sitzung. */
          planProtokoll: { kennung: ks, wer },
        });

        /* Variante C (Plan 1.3 Nr. 2, I5): Unter der gehaltenen Sperre ist ein Konflikt, „unbestimmt" oder eine andere
           Epoche ein Widerspruch der Ablage — 503, nichts geschrieben, nie zusammengeführt oder umgeleitet. */
        if (cTeile && !erg.ok) {
          await protokoll("schreiben", ks, "fehler", `Teilweg (Auswahl): ${erg.grund}`, wer);
          return antwort({ fehler: "Gerade lässt sich nicht sicher speichern.", code: "TEILWEG_ABLAGE",
            text: "Es wurde nichts gespeichert. Bitte gleich noch einmal versuchen." }, 503);
        }
        if (!erg.ok) {
          await protokoll("schreiben", ks, "konflikt",
            (erg.monate || []).join(", ") || "unbestimmt", wer);
          const monate = erg.monate || [];
          return antwort({ fehler: "konflikt",
            text: erg.kernBetroffen
              ? "Jemand anderes hat inzwischen die Stammdaten geändert."
              : monate.length
                ? `Jemand anderes hat inzwischen ${monate.length > 1 ? "dieselben Monate" : "denselben Monat"} bearbeitet: ${monate.join(", ")}.`
                : "Jemand anderes hat inzwischen gespeichert.",
            monate, kernBetroffen: !!erg.kernBetroffen,
            bestand: bestandFuerAntwort(personenAngleichen(erg.bestand), s), etag: erg.stand,
            ...letzteSpeicherung(erg, s) }, 409);
        }

        if (kulanz?.ok && "nachSpeichern" in kulanz && kulanz.nachSpeichern) {
          await kulanz.nachSpeichern().catch(() => protokoll("schreiben",ks,"fehler","Wachstumsschutz im Tageslauf nachführen",wer));
        }
        /* N14-REST: nur ohne Zusammenführung merken — sonst fehlen der Oberfläche fremde Änderungen. */
        if (vorgang && jetzt && String(etag) === String(jetzt.stand))
          schreibvorgangMerken(vorgangWer, { folge: vorgang.folge, basis: basisGesendet, stand: erg.stand, epoche: erg.epoche ?? jetzt.epoche });

        /* F36 (W188): Plandaten jenseits der Plandatenfrist, die gespeichert nicht (mehr) da sind, hat bestandSchreiben nicht
           übernommen (plandaten-frist.mjs) — gezählt wie die verworfenen Ist-Zeiten (Hinweis „Bitte neu laden“). */
        if (erg.planVerworfen) stempelVerworfen += erg.planVerworfen;   // Protokollzeile: bestandSchreiben (X2)
        /* Erst nach dem erfolgreichen Schreiben (Nachtrag N2): eine abgewiesene oder verlorene Übermittlung
           nimmt nichts zurück und steht deshalb nicht als Rücknahme im Protokoll. */
        if (frei) await protokoll("schreiben", ks, "freigabe-zurueckgenommen", `${frei} Monat(e)`, wer);
        /* N-08 b (W209, Opus-Review G1): Änderung von jugendschutz.mehrschichtig — nur Wert und Richtung, wer steht im Kopf.
           Erst nach dem erfolgreichen Schreiben: eine abgewiesene (422) oder verlorene (409) Übermittlung ändert nichts. */
        for (const z of jugendschutzProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "jugendschutz", z, wer);
        /* W214 (N-09): Änderung der Art der Vertretung — nur die Art, wer steht im Kopf; erst nach dem erfolgreichen Schreiben. */
        for (const z of vertretungArtProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "vertretung-art", z, wer);
        /* ANW-T01-1 (Review F5): Kontobeginn alt → neu; erst nach dem erfolgreichen Schreiben. */
        for (const z of kontobeginnProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "kontobeginn", z, wer);
        /* E-KONTO-3 A: Regel zum Jahreswechsel alt → neu je Jahr; erst nach dem erfolgreichen Schreiben. */
        for (const z of uebertragProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "konto-jahreswechsel", z, wer);
        /* E-KONTO-3 Review B1: Startsaldo alt → neu (nur im ersten Kontojahr möglich). */
        for (const z of startsaldoProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "startsaldo", z, wer);
        /* E-KONTO-2 B: Startsaldo je Person alt → neu (nur Leitung, nur mit Kontobeginn, nicht nach einem Abschluss). */
        for (const z of startsaldoEintragProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "startsaldo-konto", z, wer);
        for (const z of kontobuchungProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "konto-buchung", z, wer);
        /* W250: je geänderter Person alter und neuer Austritt; der handelnde Zugang steht im Kopf. */
        for (const z of austrittProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben))
          await protokoll("schreiben", ks, "austritt", z.zusatz, { ...wer, mandantId: z.mandantId });
        for (const z of krankZeilen) await protokoll("schreiben", ks, "krankmeldung", z, wer);
        /* MODINERT-L4: neue Rechnungen nur mit Anzahl und laufenden Nummern — ohne Betrieb, Anschrift, Betrag. */
        if (rechnungenNeu) await protokoll("schreiben", ks, "rechnung",
          `${rechnungenNeu.neu} neu, lfd ${rechnungenNeu.lfdVon}–${rechnungenNeu.lfdBis}`, wer);
        await protokoll("schreiben", ks, "erfolg",
          `${erg.geschrieben} Stücke · ${s.rolle}`
          + (erg.zusammengefuehrt ? ` · zusammengeführt: ${erg.zusammengefuehrt.join(", ")}` : ""), wer);
        /* E-K1: Anträge je Eintrag — eine Zeile je Anfrage mit Kennung und Vorgang (gestellt, zurückgezogen, Statuswechsel,
           geändert), nie Namen, Zeiträume oder Texte. Nachvollziehbar wie die Zeilen des Speicherns über den ganzen Stand. */
        if (teilweg && rumpf && rumpf.eintraege && rumpf.eintraege.anfragen) {
          await protokoll("schreiben", ks, "antrag", rumpf.eintraege.anfragen.map((z) => `${z.id}: ${z.alt === null ? "gestellt" : z.neu === null ? "zurückgezogen"
            : z.alt.status !== z.neu.status ? `${z.alt.status}→${z.neu.status}` : "geändert"}`).join(", ").slice(0, 400), wer);
        }
        /* WP-48.4: Pflichtprotokoll des Löschlaufs der Leitung (zusätzlich zu den Zeilen der Kette, die der heutige
           Weg auch schreibt) — nur Zahlen, keine Person, kein Tag. */
        if (loeschweg) await protokoll("loeschlauf", ks, "erfolg", `Leitung:${loeschPilotBestaetigtAm ? ` [bestätigtAm=${loeschPilotBestaetigtAm}${loeschPilotClientHinweis ? `, Client-Hinweis=${loeschPilotClientHinweis}` : ""}]` : ""} ${loeschBericht}${loeschGewaehlt ? ` Nur gewählt: ${loeschGewaehlt.join(", ")}.` : ""}${loeschGesperrt
          ? ` Zurückgehalten: ${loeschGesperrt.map((g) => `${g.kategorie} (${g.code}, ${g.anzahl})`).join(", ")}.` : ""}${loeschStandortZurueck
          ? ` Standort-Ergebnisse an ${loeschStandortZurueck} Stempeln nicht gelöscht (Prüfsumme oder Korrektur des Monats).` : ""}`.slice(0, 400), wer);
        /* Teilweg, 2.3 Schritt 7: Stand, Epoche und die Versionen nur der berührten Segmente — über die Sicht des eben
           Geschriebenen, wie das nächste GET sie liefert; nie der ganze Bestand. Noch unter der Sperre als Vermerk
           abgelegt (Wiederholschutz), damit keine Wiederholung dazwischenkommt. */
        let teilAntwort = null;
        if (teilweg) {
          const sichtN = bestandFuerAntwort(personenAngleichen(zuSchreiben), s);
          teilAntwort = { ok: true, etag: erg.stand, epoche: erg.epoche || teilEpoche,
            versionen: await inHaeppchen(beruehrteVersionenSchritte(sichtN, teilMandant, teilBeruehrt)), zusammengefuehrt: false,
            ...(teilBereinigt ? { bereinigt: teilBereinigt } : {}),
            /* E-K1: die Einträge so, wie sie nach der Kette gespeichert sind (die Kette normalisiert, z. B. leere Felder). Die Oberfläche
               setzt ihre Basis auf diese Fassung — sonst träfe die nächste Änderung desselben Antrags auf einen scheinbaren Konflikt. */
            ...(rumpf.eintraege ? { eintraege: Object.fromEntries(Object.entries(rumpf.eintraege).map(([feld, liste]) => {
              const mN = sichtBetrieb(sichtN, teilMandant);
              const aktuell = new Map((mN && Array.isArray(mN[feld]) ? mN[feld] : []).filter((x) => x && typeof x === "object").map((x) => [x.id, x]));
              return [feld, liste.map((z) => ({ id: z.id, wert: aktuell.has(z.id) ? aktuell.get(z.id) : null }))];
            })) } : {}),
            ...(stempelVerworfen ? { fristVerworfen: stempelVerworfen, hinweis: `${stempelVerworfen} Einträge jenseits der Aufbewahrungsfrist waren schon gelöscht und wurden aus der älteren Kopie nicht übernommen. Bitte neu laden.` } : {}) };
          await anfrageMerken(store, s.bestand, teilSitzung, rumpf.anfrage, teilAbdruck, teilAntwort).catch(async (e) => {
            await protokoll("fehler", ks, "teilanfrage-vermerk", String(e && e.message || e).slice(0, 200)).catch(() => {});
          });
        }
        return { erg, jetzt, zuSchreiben, stempelVerworfen, teilAntwort, rechnungenNeu };
      };
      const raumLauf = () => unterRaumsperre(s.bestand, async () => {
        /* § 12: Vertragszugriff unter der Schreibsperre erneut am Zielbetrieb prüfen (auch für loeschweg, fail-closed bei Kern-Lesefehler). */
        if (s.rolle !== "betreiber" && s.demo !== true) {
          let zielIdPut = s.mandantId ? String(s.mandantId) : null;
          if (!zielIdPut) {
            const kernPut = await bestandKernLesenStreng(store, s.bestand);
            const mPut = kernPut && kernPut.bestand ? eigenerMandant(kernPut.bestand, s) : null;
            if (mPut && mPut.id !== undefined && mPut.id !== null) zielIdPut = String(mPut.id);
          }
          if (zielIdPut) {
            const zugPut = await vertragsZugriffSperre(store, s, zielIdPut, ks, wer,
              loeschweg ? "loeschlauf" : (teilweg ? "bestand/teile" : "bestand"), antwort, { zweck: "schreiben", schalterAn: true });
            if (!zugPut.erlaubt) return zugPut.antwort;
          }
        }
        if (!cAn) return kette(null);
        const c = { puffern: true, zeilen: [] };
        const r = await kette(c);
        if (!(r && typeof r === "object" && "stufe1" in r)) { await cFreigeben(c); return r; }
        rueckfallZaehlen(String(r.stufe1));
        bestand = null; etag = null; teilBeruehrt = null; teilMandant = null; teilEpoche = null; teilEBSichtVorher = null; teilBereinigt = null; serverAnonym = null;
        return kette(null);
      });
      const gesperrt = s.rolle === "betreiber" && !teilweg && !loeschweg && bestandHatPilotNr(bestand)
        ? await unterRaumsperre(PILOTNUMMERN_SPERRE, raumLauf)
        : await raumLauf();
      if (gesperrt instanceof Response) {
        /* Teilweg: Eine Absage der Kette bringt nie den ganzen Bestand und nie einen Stand mit (2.3 Schritt 5) —
           die Oberfläche hält ihre Basis je Segment, ein neuerer ETag ohne Inhalt wäre dort nur irreführend. */
        if ((teilweg || loeschweg) && gesperrt.status === 409) {
          let d = {};
          try { d = await gesperrt.json(); } catch { /* leer */ }
          delete d.bestand; delete d.etag;
          return antwort(d, 409);
        }
        return gesperrt;
      }
      if (gesperrt.wiederholt) return antwort({ ...gesperrt.wiederholt, wiederholt: true });
      /* Abgelaufene Wiederholvermerke außerhalb der Sperre, begrenzt je Lauf (teilweg.mjs). */
      if (teilweg) await anfragenAufraeumen(store, s.bestand).catch(() => 0);
      const { erg, jetzt, zuSchreiben, stempelVerworfen, teilAntwort, rechnungenNeu: rechnungenNeuSync } = gesperrt;
      if (rechnungenNeuSync && Array.isArray(zuSchreiben && zuSchreiben.rechnungen)) {
        await bestandRechnungenInTrackBSynchronisieren(store, {
          raum: s.bestand,
          rechnungen: zuSchreiben.rechnungen,
          mandanten: zuSchreiben.mandanten,
        }).catch(async (e) => {
          await protokoll("fehler", ks, "rechnung-trackb-sync", String(e && e.message || e).slice(0, 200)).catch(() => {});
        });
      }

      /* Notruf- und Tauschmitteilungen, die der Server eben erzeugt hat,
         stellt er selbst zu (Commit 4) — nach dem Speichern, aus dem
         gespeicherten Stand. Ein Versandfehler ändert nichts am gespeicherten
         Vorgang und nichts an dieser Antwort; der Status je Kanal liegt in
         der Ablage (lib/versand.mjs). */
      try {
        const altM = jetzt ? eigenerMandant(jetzt.bestand, s) : null;
        const ids = neueServermitteilungen(altM, eigenerMandant(zuSchreiben, s));
        if (ids.length) {
          const danach = await bestandLesen(store, s.bestand);
          const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
          if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids });
        }
      } catch (e) {
        await protokoll("fehler", ks, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
      }
      /* WP-30: Wer aus dem Betrieb entfernt wurde, verliert Push-Anmeldung,
         Adresssperre, Kontingentplätze und den Zustellstatus seiner
         Mitteilungen (DSGVO Art. 17). Die tägliche Aufräumarbeit fängt
         Reste ab (zustellungAufraeumen, Waisen). */
      try {
        for (const mAlt of (jetzt && Array.isArray(jetzt.bestand && jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [])) {
          const mNeu = (Array.isArray(zuSchreiben && zuSchreiben.mandanten) ? zuSchreiben.mandanten : []).find((x) => x && x.id === mAlt.id);
          if (!mNeu || !Array.isArray(mNeu.personen) || !Array.isArray(mAlt.personen)) continue;
          const da = new Set(mNeu.personen.map((p) => String(p && p.id)));
          /* E-9, Review-Folgepunkt N4: Anonymisiert (Person bleibt, Adresse fällt weg) — die
             Bestätigung der Adresse und ein offener Code gehen sofort, nicht erst beim täglichen
             Aufräumen. Ohne Schalter gibt es keine solchen Einträge; das Entfernen ist dann leer. */
          const anonymNeu = new Set(mNeu.personen.filter((p) => p && p.anonym === true).map((p) => String(p.id)));
          for (const p of mAlt.personen) {
            if (p && p.anonym !== true && anonymNeu.has(String(p.id))) {
              await personAnonymisiertBereinigen(store, s.bestand, zuSchreiben, mAlt.id, p.id);
              await standEntfernen(store, s.bestand, p.id, mAlt.id);   // WP-I24: Stand „zuletzt gesehen“ der Änderungsübersicht
            }
          }
          /* 106/107: Freitexte vollständig entfernter Personen gehen mit (liegen neben dem Bestand). */
          if (mAlt.personen.some((p) => p && !da.has(String(p.id))))
            await rueckmeldungenNachfuehren(store, s.bestand, mNeu)
              .catch(() => protokoll("fehler", ks, "rueckmeldung", "Nachführen fehlgeschlagen").catch(() => {}));
          for (const p of mAlt.personen) {
            if (!p || da.has(String(p.id))) continue;
            const ids = (Array.isArray(mAlt.nachrichten) ? mAlt.nachrichten : []).filter((n) => n && String(n.personId) === String(p.id)).map((n) => String(n.id));
            await personAnonymisiertBereinigen(store, s.bestand, jetzt.bestand, mAlt.id, p.id);
            await personBereinigen(store, s.bestand, mAlt.id, p.id, ids);
            await standEntfernen(store, s.bestand, p.id, mAlt.id);   // WP-I24
          }
        }
      } catch (e) {
        await protokoll("fehler", ks, "zustellung-bereinigen", String(e && e.message || e).slice(0, 200)).catch(() => {});
      }
      /* N08C: Nachweise verlängerter Einsätze liegen neben dem Bestand; das Speichern selbst ändert sie nie. Nur wenn hier
         eine Person anonymisiert wurde oder ein Löschlauf lief, gehen die bestehenden Regeln mit (Stichtag von HEUTE, nicht
         aus dem Rumpf). */
      try {
        for (const mAlt of (jetzt && Array.isArray(jetzt.bestand && jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [])) {
          const mNeu = (Array.isArray(zuSchreiben && zuSchreiben.mandanten) ? zuSchreiben.mandanten : []).find((x) => x && x.id === mAlt.id);
          if (!mNeu || !Array.isArray(mNeu.personen) || !Array.isArray(mAlt.personen)) continue;
          const vorher = anonymeKennungen(mAlt.personen);
          const heuteN = heuteBerlin();
          const regelnN = await aktiveLoeschregeln(store, heuteN);
          const lauf = String(mNeu.aufbewahrung?.zuletztGeraeumt || "") > String(mAlt.aufbewahrung?.zuletztGeraeumt || "")
            && !gesperrteArten(regelnN, heuteN).has("plan");
          if (!lauf && ![...anonymeKennungen(mNeu.personen)].some((id) => !vorher.has(id))) continue;
          /* 1B: historische Pläne anonymisierter Personen mit entfernen; ein Fehler hält die Nachweise nicht auf (beim Lesen ohnehin ausgeblendet). */
          await planhistorieNachfuehren(store, s.bestand, mNeu)
            .catch(() => protokoll("fehler", ks, "planhistorie", "Nachführen fehlgeschlagen").catch(() => {}));
          await rueckmeldungenNachfuehren(store, s.bestand, mNeu)
            .catch(() => protokoll("fehler", ks, "rueckmeldung", "Nachführen fehlgeschlagen").catch(() => {}));
          /* Vor dem Löschen ein Rückweg mit den Nachweisen (Kategorie und Frist wie vor dem Datenschutzlauf); ohne ihn bleibt
             alles liegen und der tägliche Lauf holt es nach. */
          await nachweiseNachfuehren(store, s.bestand, mNeu, { fristTag: lauf ? heuteBerlin() : null,
            sichern: (einsatzNachweise) => sicherungAnlegen(store, s.bestand,
              betriebsSicherung(jetzt.bestand, { betrieb: mAlt }, { stand: jetzt.stand, einsatzNachweise }),
              { metadata: { zeit: new Date().toISOString(), durch: VORLAUF_DURCH, automatisch: "ja", vorlauf: "datenschutzlauf",
                mandantId: String(mAlt.id) } }) });
        }
      } catch (e) {
        await protokoll("fehler", ks, "einsatznachweis", String(e && e.message || e).slice(0, 200)).catch(() => {});
      }
      /* Review N-E: Änderungen an Paketen, Zustimmungen, Grundlagen und Pilot stehen im Serverprotokoll
         (ohne Freitexte). Ein Protokollfehler ändert nichts am gespeicherten Vorgang. */
      const betreiberPilotBudgetFehler = [];
      if (s.rolle === "betreiber") {
        try {
          for (const z of paketAenderungen(jetzt ? jetzt.bestand : null, zuSchreiben))
            await protokoll("schreiben", ks, "paket", z, wer);
        } catch { /* egal */ }
        // BUG-3: Neu gesetztes preisgestaltung.pilot im Betreiber-PUT initialisiert das Pilotbudget einmalig.
        const altMandantenPB = jetzt && jetzt.bestand && Array.isArray(jetzt.bestand.mandanten) ? jetzt.bestand.mandanten : [];
        for (const neuM of (Array.isArray(zuSchreiben && zuSchreiben.mandanten) ? zuSchreiben.mandanten : [])) {
          if (!neuM || neuM.demo === true || !pilotAktiv(neuM)) continue;
          const altM = altMandantenPB.find((x) => x && String(x.id) === String(neuM.id)) || null;
          if (altM && pilotAktiv(altM)) continue;
          const pObj = neuM.preisgestaltung.pilot;
          const pTage = Number.isInteger(pObj.pilotTage) && pObj.pilotTage >= 1 && pObj.pilotTage <= 365 ? pObj.pilotTage : PILOT_FREITAGE;
          const pEndeD = new Date(`${pObj.seit}T00:00:00Z`);
          pEndeD.setUTCDate(pEndeD.getUTCDate() + Math.max(0, pTage - 1));
          const pNr = neuM.preisgestaltung.pilotrabatt && Number.isInteger(neuM.preisgestaltung.pilotrabatt.nummer) ? neuM.preisgestaltung.pilotrabatt.nummer : null;
          const pbRes = await pilotBudgetEinmaligInitialisieren(store, {
            raum: s.bestand, mandantId: String(neuM.id), unternehmensName: typeof neuM.name === "string" ? neuM.name : "",
            pilotNummer: pNr, pilotBeginn: pObj.seit, pilotEnde: pEndeD.toISOString().slice(0, 10),
            kategorie: "pilot", demo: false, durch: s.name || "Betreiber",
          }).catch((e) => ({ ok: false, grund: String(e && e.message || "fehler").slice(0, 80) }));
          if (!pbRes || pbRes.ok !== true) {
            const grundPB = (pbRes && pbRes.grund) || "fehler";
            betreiberPilotBudgetFehler.push({ mandantId: String(neuM.id), grund: grundPB });
            await protokoll("fehler", ks, "pilotbudget-init", `Betrieb ${neuM.id}: ${grundPB}`, wer).catch(() => {});
          }
        }
      }
      /* P0-A: Nach abgeschlossenem Speichern geänderte/neu freigeschaltete Horizonte persistent vormerken
         (striktes Opt-in `planerModus === "automatisch"`; ohne Opt-in 0 Schreibzugriffe). */
      try {
        const autoMandantId = s.rolle === "betreiber" ? null : (eigenerMandant(zuSchreiben, s)?.id ?? null);
        if (s.rolle === "betreiber" || autoMandantId !== null) {
          await planerAutoNachSpeichern(store, {
            raum: s.bestand,
            vorherBestand: jetzt ? jetzt.bestand : null,
            nachherBestand: zuSchreiben,
            mandantId: autoMandantId,
            jetzt: new Date(),
          });
        }
      } catch (e) {
        await protokoll("fehler", ks, "planer-auto", String(e && e.message || e).slice(0, 200)).catch(() => {});
      }
      /* 21.01: Übrige Auslöser (abwesenheit, planaenderung, bedarfserhoehung, austritt_oder_quali) nach abgeschlossenem
         Speichern über ketteStartenOderAktualisieren starten (strikt hinter AUSFALLKETTE_AN === true; nie Demo/Sicherung/Intelligence/Platzhalter). */
      if (AUSFALLKETTE_AN === true && s.rolle !== "betreiber" && !loeschweg
        && s.demo !== true && s.nurSicherung !== true && s.intelligence !== true && s.platzhalter !== true) {
        try {
          const mAltAK = jetzt ? eigenerMandant(jetzt.bestand, s) : null;
          const mNeuAK = eigenerMandant(zuSchreiben, s);
          const fundeAK = mAltAK && mNeuAK
            ? ausfallketteAusloeserAusSpeichern(mAltAK, mNeuAK, { heute: betriebstag(new Date()), masterAn: AUSFALLKETTE_AN })
            : [];
          if (fundeAK.length > MAX_KETTEN_PRO_SPEICHERN) {
            await protokoll("schreiben", ks, "ausfallkette",
              `Ausfallkette gedeckelt (${fundeAK.length} > ${MAX_KETTEN_PRO_SPEICHERN} je Speicheraktion)`, wer).catch(() => {});
          }
          for (const fund of fundeAK.slice(0, MAX_KETTEN_PRO_SPEICHERN)) {
            await ketteStartenOderAktualisieren({
              store,
              raum: s.bestand,
              mandantId: mNeuAK.id,
              datum: fund.datum,
              dienstId: fund.dienstId,
              einheitId: fund.einheitId,
              ausloeser: fund.ausloeser,
              ausfallPersonId: fund.ausfallPersonId,
              jetzt: new Date(),
              opt: {
                versandAktiv: AUSFALLKETTE_AN === true,
                beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
                  raum: s.bestand,
                  mandantId: mNeuAK.id,
                  kette,
                  jetzt: new Date(),
                  masterAn: AUSFALLKETTE_AN,
                  versandAktiv: AUSFALLKETTE_AN === true,
                }),
                protokoll: (zeile) => protokoll("schreiben", ks, "ausfallkette", zeile, wer),
              },
            });
          }
          /* S2-03: Zurückgezogene oder durch Planänderung verfallene System-Angebote (offen → abgelehnt)
             leiten die Ausfallkette sofort weiter statt bis fristBis zu warten. */
          if (mAltAK && mNeuAK && Array.isArray(mAltAK.anfragen) && Array.isArray(mNeuAK.anfragen)) {
            const altOffenSys = new Map();
            for (const aAlt of mAltAK.anfragen) {
              if (aAlt && aAlt.status === "offen" && istSystemAngebot(aAlt) && aAlt.id && aAlt.ketteId) {
                altOffenSys.set(String(aAlt.id), String(aAlt.ketteId));
              }
            }
            if (altOffenSys.size > 0) {
              /** @type {Map<string, string[]>} */
              const abgelehntJeKette = new Map();
              for (const aNeu of mNeuAK.anfragen) {
                if (!aNeu || aNeu.status !== "abgelehnt" || !aNeu.id) continue;
                const kid = altOffenSys.get(String(aNeu.id));
                if (!kid) continue;
                if (!abgelehntJeKette.has(kid)) abgelehntJeKette.set(kid, []);
                abgelehntJeKette.get(kid).push(String(aNeu.id));
              }
              if (abgelehntJeKette.size > 0) {
                const { ketteWeiterleiten } = await import("../lib/ausfallkette-takt.mjs");
                if (abgelehntJeKette.size > MAX_KETTEN_PRO_SPEICHERN) {
                  await protokoll("schreiben", ks, "ausfallkette",
                    `Ausfallkette-Weiterleitung gedeckelt (${abgelehntJeKette.size} > ${MAX_KETTEN_PRO_SPEICHERN} je Speicheraktion)`, wer).catch(() => {});
                }
                for (const [ketteId, anfrageIds] of [...abgelehntJeKette.entries()].slice(0, MAX_KETTEN_PRO_SPEICHERN)) {
                  await ketteWeiterleiten({
                    store,
                    raum: s.bestand,
                    mandantId: mNeuAK.id,
                    ketteId,
                    grund: "ablehnung",
                    anfrageIds,
                    jetzt: new Date(),
                    opt: {
                      versandAktiv: AUSFALLKETTE_AN === true,
                      beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
                        raum: s.bestand,
                        mandantId: mNeuAK.id,
                        kette,
                        jetzt: new Date(),
                        masterAn: AUSFALLKETTE_AN,
                        versandAktiv: AUSFALLKETTE_AN === true,
                      }),
                      protokoll: (zeile) => protokoll("schreiben", ks, "ausfallkette", zeile, wer),
                    },
                  });
                }
              }
            }
          }
        } catch {
          await protokoll("fehler", ks, "ausfallkette", "Ausfallkette-Start fehlgeschlagen").catch(() => {});
        }
      }
      if (teilweg) return mitTarifHinweis(antwort(teilAntwort), tarifHinweisPut);
      if (loeschweg) ctx.loeschlaufAusgefuehrt = true;
      if (loeschweg) return antwort({ ok: true, ausgefuehrt: true, etag: erg.stand, bericht: loeschBericht,
        ...(loeschPilotBestaetigtAm ? { bestaetigtAm: loeschPilotBestaetigtAm } : {}),
        ...(loeschGesperrt ? { gesperrt: loeschGesperrt } : {}),
        ...(loeschGewaehlt ? { gewaehlt: loeschGewaehlt } : {}),
        ...(loeschStandortZurueck ? { standortZurueckgehalten: loeschStandortZurueck,
          standortHinweis: `Standort-Ergebnisse an ${loeschStandortZurueck === 1 ? "1 Stempel" : `${loeschStandortZurueck} Stempeln`} nicht gelöscht (Prüfsumme oder Korrektur des Monats).` } : {}),
        ...(stempelVerworfen ? { fristVerworfen: stempelVerworfen, hinweis: `${stempelVerworfen} Einträge jenseits der Aufbewahrungsfrist waren schon gelöscht.` } : {}) });
      return mitTarifHinweis(antwort({ ok: true, etag: erg.stand,
        /* Review N-A: der Betreiber bekommt den gespeicherten Vertragsstand der Pakete zurück. */
        vertragsstand: s.rolle === "betreiber" ? vertragsstandVon(zuSchreiben) : undefined,
        zusammengefuehrt: erg.zusammengefuehrt || null,
        ...(betreiberPilotBudgetFehler.length ? { pilotBudgetFehler: betreiberPilotBudgetFehler } : {}),
        ...(stempelVerworfen ? { fristVerworfen: stempelVerworfen, hinweis: `${stempelVerworfen} Einträge jenseits der Aufbewahrungsfrist waren schon gelöscht und wurden aus der älteren Kopie nicht übernommen. Bitte neu laden.` } : {}) }), tarifHinweisPut);
    }

    /* ------------------------------ Stempeln ------------------------- */
    /* Bis hierher meldete der Browser die Koordinaten, rechnete den Abstand
       und entschied selbst `innerhalb: true` — dieses Urteil wurde als
       Tatsache gespeichert. Wer die Anwendung umging oder dem Browser andere
       Koordinaten unterschob, stempelte sich von überall am Einsatzort ein.
       Für eine Zeiterfassung, die im Streitfall etwas belegen soll, war das
       wertlos.

       Jetzt kommen nur die Rohkoordinaten herein. Der Standort, der Radius
       und die Entscheidung liegen hier; die Zeit ebenfalls, denn eine
       gestellte Uhr im Gerät ist genauso leicht zu ändern. */
    if (pfad === "stempeln" && req.method === "POST") {
      /* Eigene Bremsarten (WP-47, Nachweis WP-28): je Person, und je Raum als Deckel
         nach Betriebsgröße. Die Planung (schreiben, 120/min) bleibt davon
         unberührt, ein Schichtwechsel blockiert sie nicht. Eine Abweisung ist eine
         LASTabweisung: gezählt für /gesund, mit Retry-After; gestempelt ist dann
         NICHTS — die Oberfläche wiederholt (speicher.js). */
      const kSt = kennung(req, s);
      const bSt = lastbremse("stempeln", kennungPerson(s));
      /* Protokolliert wird nur die Abweisung, die die Sperre SETZT (`neu`,
         Review-Auflage M2) — eine Datei je Abweisung wäre unter Last genau die
         Plattenarbeit, die die Lastbremse vermeiden soll. /gesund zählt jede. */
      if (!bSt.frei) {
        ereignis("429-last");
        if (bSt.neu) await protokoll("schreiben", kSt, "gebremst", "stempeln (Person)", wer);
        return zuVielAntwort(bSt.wartet);
      }
      const bRaum = lastbremse("stempeln-raum", kSt, stempelDeckel(raumGroesse.get(String(s.bestand))));
      if (!bRaum.frei) {
        ereignis("429-last");
        if (bRaum.neu) await protokoll("schreiben", kSt, "gebremst", "stempeln (Raum)", wer);
        return zuVielAntwort(bRaum.wartet);
      }

      /* `datum` des Geräts nur noch zur Plausibilität — den Tag bestimmt der
         Server (zeiterfassung.mjs, stempelZiel; Geo-Spezifikation B7). */
      const { datum: geraeteDatum, art, lat, lon, accuracy, positionGrund } = rumpf;
      if (art !== "start" && art !== "ende")
        return antwort({ fehler: "Nur start oder ende." }, 400);
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);

      /* Die eigene Zeit, nicht die des Geräts — einmal gelesen, für Datum,
         Uhrzeit und die 20-Stunden-Grenze. Gelesen beim Eintreffen der
         Anfrage, nicht erst, wenn die Sperre frei ist: Gestempelt hat der
         Mensch, als er gedrückt hat, nicht als der Server dazu kam. Eine
         Wiederholung nach einem Konflikt behält dieselbe Zeit. */
      const eingang = new Date();
      /* Offline-Ereignis (WP-07, zeiterfassung.mjs stempelEreignis): Kennung,
         Erfassungszeit des Geräts, plausibilisiert gegen den Eingang. Ein
         Ereignis, das gleich ankommt, behält die Serverzeit. */
      const stEreignis = stempelEreignis(rumpf, eingang);
      if ("fehler" in stEreignis)
        return antwort({ fehler: stEreignis.fehler, code: "STEMPEL_EREIGNIS_UNGUELTIG" }, 400);
      const inhaber = stempelInhaber(s);
      /* Ein Ereignis aus der Warteschlange einer anderen Person (Gerät
         geteilt, abgemeldet, neu angemeldet): nie unter dieser Sitzung
         stempeln. Die Oberfläche lässt es liegen, bis die richtige Person
         angemeldet ist. */
      if (rumpf.inhaber !== undefined && rumpf.inhaber !== null && rumpf.inhaber !== inhaber) {
        await protokoll("schreiben", kSt, "abgewiesen", `stempeln ${art}: Warteschlange einer anderen Sitzung`, wer);
        return antwort({ fehler: "Dieser Stempel wurde unter einer anderen Anmeldung erfasst.",
          text: "Der Stempel bleibt auf dem Gerät, bis sich die Person anmeldet, die ihn erfasst hat.",
          code: "STEMPEL_FREMDE_SITZUNG" }, 409);
      }
      const jetzt0 = stEreignis.zeitpunkt;

      /* Gebaut wird der Stempel unter der Sperre des Raums, aus dem frisch
         gelesenen Stand (WP-02). Vorher entstand er aus dem Stand vom Anfang
         der Anfrage und wurde mit diesem Stand als Erwartung geschrieben.
         Stempelten zwei Menschen in derselben Minute, schrieben beide in
         dieselbe Monatsscherbe — ohne Sperre ging einer still verloren, mit
         Sperre allein bekäme der zweite einen Konflikt, obwohl sich die
         beiden Stempel gar nicht berühren. Aus dem frischen Stand gebaut,
         reiht sich jeder Stempel einfach hinter den vorigen.

         Ein echter Konflikt kann dann nur noch von einem Schreiber kommen,
         der an der Sperre vorbeischreibt. Dafür bis zu drei Wiederholungen,
         jede wieder aus dem frischen Stand. Bleibt es erfolglos: 409 mit
         klarer Meldung, nie „ok: true" (bis Oktober 2026 kam auch nach
         einem gescheiterten Schreiben ein Erfolg zurück, und die Oberfläche
         zeigte eine Stempelzeit, die es auf dem Server nicht gab). */
      let zielDatum = null;
      /* W136 (a2, STEMPELPFAD.md; Schalter CENTRIC_STEMPEL_SEGMENTWEISE, Vorgabe aus): nur Kern + die Monatsscherben des
         Stempelfensters lesen und Kern + berührte Scherben schreiben (lib/stempel-segmentweise.mjs). Die Sperre und die
         Fachlogik unten bleiben gleich. Jeder Zweifel (Altbestand, Journal, laufende Korrektur, Änderung außerhalb des
         Fensters, Segmentschreiber „unbestimmt“/„epoche“) führt einmal auf den vollen Weg zurück; dieser Rückfall zählt
         nicht als Versuch. */
      const segMonate = stempelSegmentweiseAn() ? stempelMonate(heuteBerlin(eingang), heuteBerlin(jetzt0)) : null;
      let segWeg = !!segMonate;
      let rueckfall = false;
      /* Ein Versuch am gelesenen Stand `mit`: prüfen, Eintrag bauen, über `schreiben(m, mNeu)` ablegen. NOCHMAL = nicht
         gespeichert, aus dem frischen Stand wiederholen. `spur`: wohin die Protokollzeilen des Versuchs gehen (gemeinsamer
         Lauf: erst nach gelungenem Schreiben). */
      const stempelEinmal = async (mit, schreiben, versuch, spur = protokoll) => {
          const bestand = mit.bestand;
          groesseMerken(s.bestand, bestand);
          /* W225: derselbe Betrieb wie überall (eigenerMandant, Kennung zuerst) — vorher fiel eine ungültige Stelle still
             auf den ersten Betrieb des Raums zurück. */
          const m = eigenerMandant(bestand, s);
          if (!m) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
          const vzSperreSt = await zahlungsverzugSchreibsperre(store, s, m.id, kSt, wer, "stempeln", antwort, bestand);
          if (vzSperreSt) return vzSperreSt;
        /* `eintraege`: neue Einträge je Tafel des Betriebs — wie sie in den Betrieb kommen, entscheidet der Schreibweg. */
        const stempelSchreiben = (mNeu, eintraege) => schreiben(m, mNeu, eintraege);

          const person = (m.personen || []).find((x) => String(x.id) === String(s.person));
          if (!person) return antwort({ fehler: "Person nicht gefunden." }, 404);

          /* Idempotenz (WP-07): Steht die Kennung schon an einem Stempel dieser
             Person, war das Ereignis schon da — eine Wiederholung nach
             verlorener Antwort, ein zweiter Reiter, ein zweites Gerät. Kein
             zweiter Stempel, sondern die Antwort des ersten. Geprüft unter der
             Sperre am frischen Stand: Von zwei gleichzeitigen Wiederholungen
             schreibt genau eine. */
          const schon = ereignisFinden(m, person.id, stEreignis.id, heuteBerlin(eingang), heuteBerlin(jetzt0));
          /* Dieselbe Kennung für eine andere Art ist kein Wiederholen, sondern ein
             Widerspruch (Review L2) — nichts speichern, klar absagen. */
          if (schon && schon.art !== art) {
            await spur("schreiben", kSt, "abgewiesen", `stempeln ${art}: Kennung schon für ${schon.art} vergeben`, wer);
            return antwort({ fehler: "Diese Stempelkennung gehört zu einem anderen Stempelereignis.",
              code: "STEMPEL_EREIGNIS_WIDERSPRUCH" }, 422);
          }
          if (schon) return { wiederholt: schon, stand: mit.stand,
            erfassung: (m.erfassung || {})[schon.schluessel] || null };

          /* Review L3: Ein offline erfasstes Ende, das nur um eine ehrliche
             kleine Uhrabweichung (höchstens UHR_TOLERANZ_MS) vor dem offenen
             Beginn von heute oder gestern liegt, wird auf den Beginn
             geklemmt — sonst ergäbe sich eine negative Dauer und
             START_VERALTET, obwohl nichts veraltet ist. */
          let jetzt = jetzt0;
          if (art === "ende" && stEreignis.offline) {
            for (const tag of [heuteBerlin(jetzt0), tagePlus(heuteBerlin(jetzt0), -1)]) {
              const offen0 = offenerBeginn((m.einstempeln || {})[`${person.id}|${tag}`]);
              const ab = offen0 ? Date.parse(offen0.startAm) : NaN;
              if (Number.isFinite(ab) && ab > jetzt0.getTime() && ab - jetzt0.getTime() <= UHR_TOLERANZ_MS) { jetzt = new Date(ab); break; }
            }
          }
          const heute = heuteBerlin(jetzt);
          const zeit = uhrzeitBerlin(jetzt);

          /* Der Tag des Stempels kommt vom Server: Beginn heute, Ende beim
             offenen Vorgang (Nachtdienst über Mitternacht, 20-Stunden-Grenze,
             vergessenes Einstempeln vor einem Nachtdienst). Das Gerätedatum wird
             ignoriert; weicht es ab, trägt der Eintrag GERAETEDATUM_ABWEICHEND —
             nie eine Absage (zeiterfassung.mjs, stempelZiel). Bestimmt am
             frischen Stand, unter der Sperre. */
          const zweiterAbschnittOffen = art === "start" && !((m.einstempeln || {})[`${person.id}|${heute}`])
            && !!geteilterPlanDienst(m, person, tagePlus(heute, -1));
          const ziel = stempelZiel(m, person, art, jetzt, geraeteDatum, { zweiterAbschnittOffen });
          if (ziel.status) {
            await spur("schreiben", kSt, "abgewiesen",
              `stempeln ${art}: ${ziel.code}`, { ...wer, tag: geraeteDatum });
            return antwort({ fehler: ziel.grund, code: ziel.code, datum: ziel.datum || null }, ziel.status);
          }
          const datum = ziel.datum;
          zielDatum = datum;

          /* Spur (WP-14b, M1) ohne Person, Tag und Uhrzeit — nur Art und Monat; Person, Tag und Zeit stehen am
             Abschluss (abgewiesen), sichtbar nur für Planung und Leitung. */
          /* Monatsabschluss (WP-16): Ein Stempel, der in einen abgeschlossenen Monat fällt —
             meist ein offline erfasster, der erst nach dem Abschluss ankommt (WP-07) —, ändert
             den Monat nicht. Er geht aber auch nicht still verloren: Die Leitung sieht ihn am
             Abschluss (`abgewiesen`, je Ereigniskennung einmal; die Ist-Daten und ihre
             Prüfsumme bleiben unverändert), das Gerät zeigt die Absage mit Grund und kann ihn
             nach dem Wiederöffnen erneut senden. 409 ist für den Puffer eine endgültige Absage
             (kein Wiederholen in Schleife). Geprüft unter der Raumsperre am frischen Stand:
             Abschluss und Stempel kommen nacheinander, nie durcheinander. */
          const sperreM = abschlussSperre(m, String(datum));
          if (sperreM) {
            /* GD-B3: Gehört der Stempel zum zweiten Paar eines geteilten Dienstes, nennt der Vermerk den Abschnitt (Leitung). */
            const abschnittM = zweitesPaar(m, person, String(datum), (m.einstempeln || {})[`${person.id}|${datum}`], art) ? 2 : null;
            const vermerkt = abgewiesenVermerken(m, sperreM.monat, { personId: person.id, datum: String(datum), art, zeit: uhrzeitBerlin(jetzt),
              zeitAm: jetzt.toISOString(), offline: !!stEreignis.offline, ereignis: stEreignis.id || null, am: eingang.toISOString(),
              ...(abschnittM ? { abschnitt: abschnittM } : {}) });
            if (vermerkt !== m) {
              const ergV = await stempelSchreiben(vermerkt);
              if (!ergV.ok) return NOCHMAL;                             // aus dem frischen Stand noch einmal
            }
            await spur("schreiben", kSt, "abgewiesen",
              `stempeln ${art}: Monat abgeschlossen ${sperreM.monat}${stEreignis.offline ? " · offline" : ""}`, wer);
            return antwort({ fehler: sperreM.grund, code: MONAT_ABGESCHLOSSEN, datum: String(datum), monat: sperreM.monat,
              /* Nach bestätigtem Lohnexport gibt es kein Wiederöffnen mehr (WP-16, Nachtrag dritter Review N-a). */
              text: `${sperreM.grund} Dieser Stempel wurde nicht gespeichert — die Leitung sieht ihn am Monatsabschluss; `
                + (sperreM.lohnexportiert ? "ein Nachtrag ist nur noch über den Korrekturprozess der Leitung möglich, nicht durch erneutes Senden."
                  : "nach dem Wiederöffnen lässt er sich erneut senden."), ...(sperreM.lohnexportiert ? { lohnexportiert: true } : {}) }, 409);
          }

          /* Geo V1 (lib/geo.mjs): drei Zustände, Genauigkeit, gerundete Entfernung.
             Ist die Prüfung im Betrieb aus, wird nichts geprüft (pruefung_aus) —
             mitgeschickte Koordinaten bleiben dann unbeachtet. Das Urteil lehnt
             nie ab: Die Stempelzeit wird in jedem Fall gespeichert. */
          const urteil = geoUrteil({ m, person, datum: String(datum), messung: { lat, lon, accuracy, grund: positionGrund } });

          const k = `${person.id}|${datum}`;
          const alt = (m.einstempeln || {})[k] || {};
          /* Ein zweites Ein- oder Ausstempeln am selben Tag überschrieb bisher
             das erste — ein erneutes Einstempeln löschte dabei sogar das schon
             gestempelte Ende. Gestempeltes bleibt; korrigieren kann die Leitung. */
          /* Auch ein Start nach einem schon gestempelten Ende (START_FEHLT) ersetzte
             sonst den Eintrag samt Ende — Gestempeltes bleibt. Geprüft am
             frischen Stand: Zwei gleichzeitige Einstempelversuche derselben
             Person ergeben genau einen Stempel und eine Absage. */
          /* Geteilter Dienst (W56 D-2 / E6-8, dunkel hinter dem Modul geteilterdienst): Nach dem ersten Paar nimmt der
             Server ein zweites an — am selben Eintrag unter `abschnitt2`, das erste Paar bleibt unverändert. Das Ende
             schreibt `zweiterAbschnitt` an die Ist-Zeit (erfassungZweiterAbschnitt; ungültig oder mit Kennzeichen zur
             Prüfung). Ohne wirkendes Modul oder ohne geteilten Plandienst gilt unten weiter „schon gestempelt“. */
          const paar2 = zweitesPaar(m, person, String(datum), alt, art);
          /* ZEIT-B Schritt 3 (fail-closed, Plan § 3.6): An einen Stempel mit unbekanntem Zeitmodell (oder unerlaubter Zone bei
             vollständiger Modell-2-Signatur) wird nichts angehängt — weder das Ende noch ein zweites Paar. Nichts gespeichert,
             Bestand unverändert; Altdaten ohne Kollisionsfelder sind nie betroffen (Rückfallregel in zeitmodell.mjs). */
          if (paar2 || art === "ende") {
            const zm = schreibwegPruefen(alt, String(datum));
            if ("code" in zm) {
              await spur("schreiben", kSt, "abgewiesen", `stempeln ${art}: ${zm.code}`, { ...wer, tag: datum });
              return antwort({ fehler: zm.grund, code: zm.code, datum: String(datum) }, 409);
            }
          }
          if (paar2) {
            const a2alt = alt.abschnitt2 && typeof alt.abschnitt2 === "object" ? alt.abschnitt2 : {};
            const mk2 = [...(Array.isArray(a2alt.markierungen) ? a2alt.markierungen : [])];
            const mk2setzen = (x) => { if (!mk2.includes(x)) mk2.push(x); };
            for (const x of [...ziel.markierungen, ...stEreignis.markierungen, ...(urteil.markierungen || [])]) mk2setzen(x);
            if (art === "ende" && !startZuordenbar(String(datum), a2alt.start, jetzt, a2alt.startAm)) mk2setzen("START_VERALTET");
            const min2 = art === "ende" ? offenSeitMinuten(String(datum), a2alt.start, jetzt, a2alt.startAm) : null;
            const dauerNull2 = min2 !== null && min2 <= 0;
            if (dauerNull2) mk2setzen("DAUER_NULL");
            /* WP-14b (M2) analog zum ersten Paar: Herbst-Rückstellnacht im zweiten Abschnitt (maßgeblich ist der Kalendertag von a2alt.startAm). */
            const a2Tag = a2alt.startAm && Number.isFinite(Date.parse(a2alt.startAm)) ? heuteBerlin(new Date(a2alt.startAm)) : String(datum);
            const uhrAbweichend2 = art === "ende" && !dauerNull2 && min2 !== null && uhrDauerAbweichend(a2Tag, a2alt.start, zeit, min2);
            if (uhrAbweichend2) mk2setzen("ZEITUMSTELLUNG");
            /* Review W56 Nr. 1: beide Paare zusammen über geplanter Dauer + 2 h (zweitesPaarGrenze) — Prüffall wie beim
               ersten Paar (LANGER_DIENST), nie still bestätigt. Gemessen an den eindeutigen Zeitpunkten (startAm/endeAm). */
            const min1 = art === "ende" && alt.endeAm ? offenSeitMinuten(String(datum), alt.start, new Date(alt.endeAm), alt.startAm) : null;
            const gesamt2 = min1 !== null && min1 > 0 && min2 !== null && min2 > 0 ? min1 + min2 : null;
            const lang2 = gesamt2 !== null && gesamt2 > zweitesPaarGrenze(m, person, String(datum));
            if (lang2) mk2setzen("LANGER_DIENST");
            /* GD-B1: Eine Pause am zweiten Ausstempeln gilt wie beim ersten Paar (ganze Zahl 0–180, kürzer als die Anwesenheit
               beider Paare; sonst PAUSE_UNGUELTIG, Stempel bleibt) und ERSETZT die bisherige Tagespause der Ist-Zeit — sie
               wird nicht addiert (die Stempeluhr belegt das Feld beim zweiten Ausstempeln mit der schon erfassten Tagespause vor, pauseVorgabe). Das Original (a2.pause) hält die Angabe fest. */
            let pauseMin2;
            if (art === "ende" && rumpf.pause !== undefined && rumpf.pause !== null && rumpf.pause !== "") {
              const pz = pauseAngabe(rumpf.pause);
              const anwesend2 = gesamt2 !== null ? gesamt2 : min2;
              /* Zusätzlich dieselbe Grenze wie alle Folgewege (Ist-Rechnung, Abschluss, Korrektur): pauseZuLang mit beiden Paaren. */
              if (pz === null || (pz !== undefined && ((anwesend2 !== null && anwesend2 > 0 && pz >= anwesend2)
                || (art === "ende" && pauseZuLang(alt.start, alt.ende, pz, String(datum), { start: a2alt.start, ende: zeit }))))) mk2setzen("PAUSE_UNGUELTIG");
              else pauseMin2 = pz;
            }
            const ph2 = art === "start" ? "Start" : "Ende";
            const a2 = art === "start"
              ? { start: zeit, startAm: jetzt.toISOString(), ortStart: urteil.text, innerhalbStart: urteil.innerhalb,
                  geprueftStart: urteil.geprueft, geoStart: urteil.geo }
              : { ...a2alt, ende: zeit, endeAm: jetzt.toISOString(), ortEnde: urteil.text, innerhalbEnde: urteil.innerhalb,
                  geprueftEnde: urteil.geprueft, geoEnde: urteil.geo };
            if (art === "ende" && heute !== String(datum)) a2.endeDatum = heute;
            if (stEreignis.id) a2[`ereignis${ph2}`] = stEreignis.id;
            if (stEreignis.info) a2[`offline${ph2}`] = stEreignis.info;
            /* Auflage A1 wie beim ersten Paar: spät eingegangen (offline) ohne Betriebsschalter → Ist-Zeit zur Prüfung. */
            const spaet2 = art === "ende" && !offlineVertrauen(m) && (offlineVerspaetet(a2alt.offlineStart) || offlineVerspaetet(stEreignis.info));
            /* Regelhinweise beim zweiten Ende (Review W56 Nr. 1): § 3 über beide Abschnitte, § 4 mit der Lücke als Pause,
               § 5 ab dem Ende des zweiten — wie beim ersten Paar ein Hinweis, keine Sperre. Nicht bei Dauer 0.
               Eine am zweiten Ende angegebene Pause gilt hier schon (GD-B1); eine zu kurze trägt PAUSE_ZU_KURZ wie beim ersten Paar. */
            const erfAlt2 = (m.erfassung || {})[k];
            const planDa2 = (m.dienstarten || []).find((d) => d && String(d.id) === String(geplanterDienst(m, person, String(datum))));
            const pause2 = pauseMin2 !== undefined ? pauseMin2
              : erfAlt2 && erfAlt2.pause !== "" && erfAlt2.pause !== null && erfAlt2.pause !== undefined && Number.isFinite(Number(erfAlt2.pause)) ? Number(erfAlt2.pause)
              : Number.isFinite(Number(alt.pause)) && alt.pause !== null && alt.pause !== undefined ? Number(alt.pause) : (planDa2 && Number(planDa2.pause)) || 0;
            const hinweise2 = art === "ende" && min2 !== null && min2 > 0 && !uhrAbweichend2
              ? regelHinweise(m, person.id, String(datum), { start: (erfAlt2 && erfAlt2.start) || alt.start, ende: (erfAlt2 && erfAlt2.ende) || alt.ende,
                pause: pause2, zweiterAbschnitt: { start: a2.start, ende: zeit } }) : [];
            if (pauseMin2 !== undefined && hinweise2.some((x) => x.code === "PAUSE")) mk2setzen("PAUSE_ZU_KURZ");
            if (pauseMin2 !== undefined) a2.pause = pauseMin2;
            /* ZEIT-D wie beim ersten Paar (nur mit Schalter und an einem Stempel mit Zeitmodell 2): plaus am Abschnitt selbst. */
            if (zeitPlausibilitaetAn() && beginnModellZwei(alt)) {
              const p2 = plausibilitaetFuerStempel({ eingang, ereignis: stEreignis, rumpf, offlineSofortAus: offlineVertrauen(m),
                vorherigerStempelAm: vorherigerStempelAm(m.einstempeln, person.id, String(datum), art, art === "start" ? alt : a2alt) });
              if (p2.stufe === "pruefen") a2[`zeit${ph2}`] = { plaus: { gruende: [...p2.gruende], deltaMs: p2.deltaMs } };
              if (brauchtMarke(p2)) mk2setzen(PLAUS_MARKE);
            }
            if (mk2.length) a2.markierungen = mk2;
            let erf2 = art === "ende" ? erfassungZweiterAbschnitt(erfAlt2, alt, a2, { pruefen: spaet2 || uhrAbweichend2, langMinuten: lang2 ? gesamt2 : null }) : null;
            if (erf2 && pauseMin2 !== undefined) erf2 = { ...erf2, pause: pauseMin2 };      // letzte Angabe ersetzt
            if (erf2 && uhrAbweichend2 && erfAlt2 && erfAlt2.bestaetigt === true && erf2.bestaetigt === false)
              erf2 = { ...erf2, grund: `ZEITUMSTELLUNG: ${Math.round(min2 / 6) / 10} Stunden gemessen im zweiten Abschnitt, die Uhrzeiten ergeben eine andere Dauer — Zeiten bitte über die Korrektur eintragen` };
            /* V09: Bleibt die bestätigte Ist-Zeit unverändert (Korrektur, früherer Konflikt) und nennt sie dieses Ende nicht,
               steht der Stempel wie beim ersten Paar zur Klärung (P1) — gebucht wird nichts. */
            const zIst = erfAlt2 && erfAlt2.zweiterAbschnitt;
            const nichtGebucht = art === "ende" && !erf2 && !!erfAlt2 && erfAlt2.bestaetigt === true && !(zIst && zIst.ende === zeit);
            const neu2 = { ...alt, abschnitt2: a2, ...(nichtGebucht ? {
              markierungen: [...new Set([...(Array.isArray(alt.markierungen) ? alt.markierungen : []), "KONFLIKT"])],
              konfliktGrund: IST_VORHANDEN, konfliktAb: Array.isArray(alt.korrekturen) ? alt.korrekturen.length : 0 } : {}) };
            const erg2 = await stempelSchreiben(m, { einstempeln: { [k]: neu2 }, ...(erf2 ? { erfassung: { [k]: erf2 } } : {}) });
            if (erg2.ok) return { ergSt: erg2, urteil, neu: neu2, zeit, erfassung: erf2, hinweise: hinweise2, abschnitt: 2 };
            if (versuch < STEMPEL_WIEDERHOLUNGEN && !rueckfall)
              await spur("schreiben", kSt, "wiederholt",
                `stempeln ${art} · Versuch ${versuch + 1} von ${STEMPEL_WIEDERHOLUNGEN + 1}`, { ...wer, tag: datum });
            return NOCHMAL;
          }
          if ((art === "start" && (alt.start || alt.ende)) || (art === "ende" && alt.ende)) {
            await spur("schreiben", kSt, "abgewiesen", `stempeln ${art}: schon gestempelt`, { ...wer, tag: datum });
            return antwort({ fehler: art === "start" && alt.start ? "Für diesen Tag ist schon eingestempelt."
              : art === "start" ? "Für diesen Tag ist schon ausgestempelt — den Beginn trägt die Leitung nach."
              : "Für diesen Tag ist schon ausgestempelt.",
            code: art === "start" && alt.start ? "STEMPEL_SCHON_EINGESTEMPELT" : "STEMPEL_SCHON_AUSGESTEMPELT" }, 409);
          }
          /* Kennzeichen statt Ablehnung (E5, E10): Einstempeln ohne geplanten
             Dienst ist erlaubt (UNGEPLANTER_DIENST); ein Ende ohne Start wird
             gespeichert (START_FEHLT) — ohne erfundene Startzeit und ohne
             Ist-Dauer: Dann entsteht keine bestätigte Erfassung, die Zeit wird
             über „Zeiten bestätigen" bzw. die Leitung vervollständigt. */
          const markierungen = [...(Array.isArray(alt.markierungen) ? alt.markierungen : [])];
          const markieren = (x) => { if (!markierungen.includes(x)) markierungen.push(x); };
          if (art === "start" && !geplanterDienst(m, person, String(datum))) markieren("UNGEPLANTER_DIENST");
          for (const x of ziel.markierungen) markieren(x);
          for (const x of stEreignis.markierungen) markieren(x);
          for (const x of urteil.markierungen || []) markieren(x);          // Geo-Modus „pflicht" (WP-20)
          const startFehlt = art === "ende" && !alt.start;
          if (startFehlt) markieren("START_FEHLT");
          /* Vergessenes Ausstempeln (Geo-Spezifikation B6): Liegt der offene
             Beginn mehr als 20 Stunden zurück, gehört dieses Ende nicht
             automatisch zu ihm. Beginn und Ende bleiben gespeichert, aber es
             entsteht keine bestätigte Erfassung — sonst würde aus 06:00 Uhr und
             06:01 Uhr am Folgetag eine 24-Stunden-Schicht. Vervollständigt wird
             wie bei START_FEHLT über „Zeiten bestätigen" bzw. die Leitung. */
          const startVeraltet = art === "ende" && !!alt.start
            && !startZuordenbar(String(datum), alt.start, jetzt, alt.startAm);
          if (startVeraltet) markieren("START_VERALTET");
          /* startAm/endeAm: der eindeutige Zeitpunkt (UTC) neben der Berliner
             Uhrzeit — in der Rückstellnacht ist „02:30" sonst zweideutig. */
          const neu = art === "start"
            ? { start: zeit, startAm: jetzt.toISOString(), ortStart: urteil.text, innerhalbStart: urteil.innerhalb,
                geprueftStart: urteil.geprueft, geoStart: urteil.geo }
            : { ...alt, ende: zeit, endeAm: jetzt.toISOString(), ortEnde: urteil.text, innerhalbEnde: urteil.innerhalb,
                geprueftEnde: urteil.geprueft, geoEnde: urteil.geo };
          /* Das Ende eines Vorgangs vom Vortag trägt sein Kalenderdatum (B6);
             fehlt das Feld, ist es der Tag des Vorgangs. */
          if (art === "ende" && heute !== String(datum)) neu.endeDatum = heute;
          /* WP-07: Kennung und Offline-Angaben gehören zum Original — mit ihm in
             einem Schreibvorgang gespeichert, danach unveränderlich (WP-06). */
          const phase = art === "start" ? "Start" : "Ende";
          if (stEreignis.id) neu[`ereignis${phase}`] = stEreignis.id;
          if (stEreignis.info) neu[`offline${phase}`] = stEreignis.info;
          /* ZEIT-B Stufe 1 (Schritt 4, zeitmodell.mjs zeitmodellFelder): Zeitmodell 2 nur für diesen neuen Stempel — Beginn bei
             Schalter AN (genau "2"), ein Ende folgt dem Modell seines Beginns (R-S2), nie nachgetragen an Bestehendes (R-S1).
             Alle heutigen Felder bleiben bitgleich; die Kalendertage kommen aus genau dem Zeitpunkt, der startAm/endeAm bekommt. */
          /* ZEIT-D (zeitplausibilitaet.mjs): nur mit CENTRIC_ZEIT_PLAUSIBILITAET, nur wenn dieser Stempel Zeitmodell 2 bekommt
             (plaus gehört zum Original zeitStart/zeitEnde). Nie eine Absage: ein neuer Grund markiert nur GERAETEZEIT_PRUEFEN. */
          let plausErg = null;
          if (zeitPlausibilitaetAn()) {
            plausErg = plausibilitaetFuerStempel({ eingang, ereignis: stEreignis, rumpf, offlineSofortAus: offlineVertrauen(m),
              vorherigerStempelAm: vorherigerStempelAm(m.einstempeln, person.id, String(datum), art, alt) });
          }
          const zmF = zeitmodellFelder({ m, alt, art, schalter: zeitmodellZwei(), jetzt, eingang, ereignis: stEreignis,
            begrenzt: jetzt.getTime() !== jetzt0.getTime(), plaus: plausErg,
            geraet: zeitPlausibilitaetAn() ? geraeteZeiten(rumpf) : null });
          if (!zmF.ok) {
            await spur("schreiben", kSt, "abgewiesen", `stempeln ${art}: ${zmF.code}`, { ...wer, tag: datum });
            return antwort({ fehler: zmF.grund, code: zmF.code, datum: String(datum) }, 409);
          }
          Object.assign(neu, zmF.felder);
          if (plausErg && (zmF.felder.zeitStart || zmF.felder.zeitEnde) && brauchtMarke(plausErg)) markieren(PLAUS_MARKE);

          /* Ein langer Dienst (über geplanter Dauer + 2 h, ohne Plan 12 h;
             zeiterfassung.mjs, langerDienstGrenze) ergibt keine automatisch
             bestätigte Ist-Zeit, sondern eine zur Prüfung durch die Leitung. */
          const mitErfassung = art === "ende" && !startFehlt && !startVeraltet;
          const dauerMin = mitErfassung ? offenSeitMinuten(String(datum), alt.start, jetzt, alt.startAm) : null;
          const langerDienst = dauerMin !== null && dauerMin > langerDienstGrenze(m, person, String(datum));
          if (langerDienst) markieren("LANGER_DIENST");
          /* Nachprüfung B1: Beginn und Ende in derselben Minute (oder ein auf den
             Beginn geklemmtes Ende) ergeben Dauer 0. Als Uhrzeiten gespeichert
             hieße das 06:00–06:00, und die Stundenrechnung (regelwerk dauerAm)
             liest Ende ≤ Beginn als „über Mitternacht" — 24 Stunden. Gemessen
             wird am eindeutigen Zeitpunkt (startAm), ein echter 24-h-Dienst hat
             1440 Minuten, nie 0. Eine solche Ist-Zeit ist nie automatisch
             bestätigt (DAUER_NULL), die Leitung trägt sie über die Korrektur ein. */
          const dauerNull = dauerMin !== null && dauerMin <= 0;
          if (dauerNull) markieren("DAUER_NULL");
          /* WP-14b (M2): In der Herbstnacht ist „02:30" zweimal. Weicht die Uhrzeit-Dauer (mit Zeitumstellung,
             bruttoAm) von der gemessenen um mehr als eine halbe Stunde ab, ist die Ist-Zeit nicht automatisch
             bestätigt — sonst würden aus 50 Minuten 23:50 Stunden. Die Leitung trägt eindeutige Zeiten ein. */
          const uhrAbweichend = !dauerNull && dauerMin !== null && uhrDauerAbweichend(String(datum), alt.start, zeit, dauerMin);
          if (uhrAbweichend) markieren("ZEITUMSTELLUNG");
          /* Pause (WP-16): beim Ausstempeln die genommene Pause in Minuten. Sie gehört zum
             Original (über das Speichern unveränderlich, WP-06) und steht an der Ist-Zeit. Eine
             ungültige Angabe (keine ganze Zahl 0–180, nicht kürzer als die Anwesenheit) kostet
             nie den Stempel: gespeichert ohne Pause, gekennzeichnet. Die Mindestpause (§ 4
             ArbZG, für Jugendliche § 11 JArbSchG; zeitregeln.mjs) ist ein Hinweis, keine Sperre —
             eine angegebene, zu kurze Pause trägt PAUSE_ZU_KURZ. Ohne Angabe gilt wie bisher die
             Pause der Dienstart. */
          let pauseMin;
          if (art === "ende" && rumpf.pause !== undefined && rumpf.pause !== null && rumpf.pause !== "") {
            const p = pauseAngabe(rumpf.pause);
            if (p === null || (p !== undefined && dauerMin !== null && dauerMin > 0 && p >= dauerMin)) markieren("PAUSE_UNGUELTIG");
            else pauseMin = p;
          }
          if (pauseMin !== undefined) neu.pause = pauseMin;
          const planDa = (m.dienstarten || []).find((d) => d && String(d.id) === String(geplanterDienst(m, person, String(datum))));
          /* WP-14c (F2): Die wirksame Pause (angegeben, sonst die der Dienstart) erreicht die Anwesenheit — 06:00–06:40
             mit 60 min Pause zählte 0 h und galt als bestätigt. Jetzt ein Prüffall (nie automatisch bestätigt); die
             Leitung trägt die Zeiten samt Pause über die Korrektur ein. */
          const wirksamePauseSt = pauseMin !== undefined ? pauseMin : (planDa && Number(planDa.pause)) || 0;
          const pauseZuLangSt = mitErfassung && !dauerNull && !uhrAbweichend && !!alt.start && wirksamePauseSt > 0
            && pauseZuLang(alt.start, zeit, wirksamePauseSt, String(datum));
          if (pauseZuLangSt) markieren("PAUSE_ZU_LANG");
          /* Betreiberentscheidung 04.12.2026 11:00 Nr. 3: ein Paar über die Unterbrechung des geplanten geteilten Dienstes
             (Modul wirkt) ist ein Prüffall. Stempel unverändert, keine Kürzung, keine erfundene Pause — Klärung über die Korrektur. */
          const ueberLuecke = mitErfassung && !!paarUeberLuecke(m, person, String(datum), alt.start, zeit, neu.endeDatum);
          /* Keine Hinweise aus Uhrzeiten, die die Dauer nicht wiedergeben (Dauer 0, Herbstnacht — WP-14b M2). */
          const hinweise = mitErfassung && !dauerNull && !uhrAbweichend && !pauseZuLangSt && alt.start
            ? regelHinweise(m, person.id, String(datum), { start: alt.start, ende: zeit,
              pause: pauseMin !== undefined ? pauseMin : (planDa && Number(planDa.pause)) || 0 }) : [];
          if (pauseMin !== undefined && hinweise.some((x) => x.code === "PAUSE")) markieren("PAUSE_ZU_KURZ");
          /* Ungeplanter Dienst (WP-13): Ohne geplanten Dienst an diesem Tag gibt
             es keine Planzeit, auf die die Ist-Zeit zurückfallen könnte. Aus
             Beginn und Ende entsteht deshalb eine Erfassung zur Prüfung
             (`ungeplant`, bestaetigt: false): Sie zählt in Konto und Lohnausgabe
             erst, wenn die Leitung sie über die Stempelkorrektur bestätigt hat
             — dann mit der gestempelten Dauer. Der Stempel selbst bleibt das
             unveränderte Original (WP-06). */
          const ungeplant = mitErfassung && !geplanterDienst(m, person, String(datum));
          if (ungeplant) markieren("UNGEPLANTER_DIENST");
          /* Offline mit abweichender Geräteuhr oder über 48 Stunden alt (Beginn
             oder Ende): Die Ist-Zeit ist nicht automatisch bestätigt. */
          const offlinePruefen = OFFLINE_PRUEF_MARKIERUNGEN.some((x) => markierungen.includes(x))
            /* Auflage A1: Beginn oder Ende 15 min oder mehr nach der Erfassung
               eingegangen — ohne Betriebsschalter zur Prüfung. */
            || (!offlineVertrauen(m) && (offlineVerspaetet(alt.offlineStart) || offlineVerspaetet(stEreignis.info)));
          if (markierungen.length) neu.markierungen = markierungen;

          /* @type {Record<string, Record<string, any>>} */
          const eintraege = { einstempeln: { [k]: neu } };
          /* B6.3: Ein Ende zu einem über 20 Stunden alten Beginn von gestern
             wird nicht angehängt (stempelZiel: eigenes START_FEHLT auf heute).
             Der alte Vorgang bekommt KONFLIKT und bleibt für die Korrektur
             durch die Leitung offen. */
          /* Liegt der alte Vorgang in einem abgeschlossenen Monat (WP-16), bleibt er unberührt —
             auch kein Kennzeichen; die Leitung klärt ihn nach dem Wiederöffnen. */
          if (ziel.konfliktAm && !monatAbgeschlossen(m, ziel.konfliktAm)) {
            const kAlt = `${person.id}|${ziel.konfliktAm}`;
            const vorgang = (m.einstempeln || {})[kAlt];
            if (vorgang) {
              const mk = Array.isArray(vorgang.markierungen) ? vorgang.markierungen : [];
              eintraege.einstempeln[kAlt] = { ...vorgang, markierungen: mk.includes("KONFLIKT") ? mk : [...mk, "KONFLIKT"],
                konfliktGrund: "vorgang_veraltet" };
            }
          }
          /* Gibt es zu diesem Stempel schon eine Korrektur (WP-06), gilt deren
             Ist-Zeit — das nachgereichte Ende ändert sie nicht still. */
          const korrigiert = Array.isArray(alt.korrekturen) && alt.korrekturen.length > 0;
          /* P1: Eine von einer Person bestätigte Ist-Zeit (Nachtrag, Selbstauskunft, Eingabe der Leitung) oder ein offener
             Antrag liegt schon am Tag — etwa wenn ein offline erfasster Stempel erst danach eintrifft. Nicht still ersetzen:
             Der Stempel bleibt als Beleg mit KONFLIKT, die Leitung klärt ihn über die Stempelkorrektur. */
          const erfVor = (m.erfassung || {})[k];
          /* V09: ebenso nach einer Stempelkorrektur, wenn das spätere Ende nicht das korrigierte ist (länger gearbeitet) —
             sonst bliebe die Verlängerung unverbucht, ohne dass der Stempel irgendwo zur Klärung steht. */
          const istVorhanden = mitErfassung && !!erfVor
            && (erfVor.bestaetigt === true || erfVor.selbstauskunft?.status === "offen")
            && (!korrigiert || erfVor.ende !== zeit);
          if (istVorhanden) {
            markieren("KONFLIKT");
            neu.markierungen = markierungen;
            neu.konfliktGrund = IST_VORHANDEN;
            neu.konfliktAb = Array.isArray(neu.korrekturen) ? neu.korrekturen.length : 0;
          }
          if (mitErfassung && !korrigiert && !istVorhanden) {
            const mitPause = (e) => (pauseMin !== undefined ? { ...e, pause: pauseMin } : e);
            eintraege.erfassung = {
              /* Dauer 0 vor ungeplant: Bestätigt würde 06:00–06:00 als 24 Stunden zählen. */
              /* WP-14b (M3): ohne Plan auch mit der Marke ungeplant — nach der Korrektur zählt der Tag. */
              [k]: vomStempel(mitPause(dauerNull
                ? { start: neu.start, ende: zeit, bestaetigt: false, ...(ungeplant ? { ungeplant: true } : {}),
                  grund: "DAUER_NULL: Beginn und Ende in derselben Minute — Zeiten bitte über die Korrektur eintragen" }
                : uhrAbweichend
                ? { start: neu.start, ende: zeit, bestaetigt: false, ...(ungeplant ? { ungeplant: true } : {}),
                  grund: `ZEITUMSTELLUNG: ${Math.round(dauerMin / 6) / 10} Stunden gemessen, die Uhrzeiten ergeben eine andere Dauer — Zeiten bitte über die Korrektur eintragen` }
                : pauseZuLangSt
                ? { start: neu.start, ende: zeit, bestaetigt: false, ...(ungeplant ? { ungeplant: true } : {}),
                  grund: `PAUSE_ZU_LANG: Pause ${wirksamePauseSt} min bei ${Math.round(dauerMin)} min Anwesenheit — Zeiten und Pause bitte über die Korrektur eintragen` }
                : ueberLuecke
                ? { start: neu.start, ende: zeit, bestaetigt: false,
                  grund: `${GETEILT_PRUEFEN}: ein Stempelpaar über die Unterbrechung des geteilten Dienstes — Abschnitte oder durchgehende Arbeit bitte über die Korrektur klären` }
                : ungeplant
                ? { start: neu.start, ende: zeit, bestaetigt: false, ungeplant: true,
                  grund: `UNGEPLANT: ${Math.round(dauerMin / 6) / 10} Stunden ohne geplanten Dienst${langerDienst ? " (länger als 12 Stunden)" : ""} — Leitung bestätigt` }
                : langerDienst
                ? { start: neu.start, ende: zeit, bestaetigt: false,
                  grund: `LANGER_DIENST: ${Math.round(dauerMin / 6) / 10} Stunden — bitte prüfen` }
                : offlinePruefen
                  ? { start: neu.start, ende: zeit, bestaetigt: false,
                    grund: "OFFLINE_PRUEFEN: offline gestempelt (spät eingegangen, Uhr des Geräts abweichend oder älter als 48 Stunden) — bitte prüfen" }
                  : { start: neu.start, ende: zeit, bestaetigt: true, grund: "" })) };
          }
          /* Unter der gehaltenen Sperre kommt bestandSchreiben bzw. teileSchreiben ohne Warten
             durch (Wiedereintritt, lib/raumsperre.mjs). */
          const ergSt = await stempelSchreiben(m, eintraege);
          if (ergSt.ok) {
            return { ergSt, urteil, neu, zeit, erfassung: eintraege.erfassung ? eintraege.erfassung[k] : null, hinweise };
          }
          /* Jeder gescheiterte Versuch steht im Protokoll — „wiederholt",
             solange noch einer folgt; erst der letzte ist ein Konflikt. Ein Rückfall auf den vollen Weg ist kein Versuch. */
          if (versuch < STEMPEL_WIEDERHOLUNGEN && !rueckfall)
            await spur("schreiben", kSt, "wiederholt",
              `stempeln ${art} · Versuch ${versuch + 1} von ${STEMPEL_WIEDERHOLUNGEN + 1}`, { ...wer, tag: datum });
          return NOCHMAL;
      };

      /* Voller Schreibweg eines Stempels. `eingetragen`: Jede mitwirkende Person steht schon drin (mitwirkungImLauf) — dann
         ohne Schreibkontext, damit bestandSchreiben weder rechnet noch die schreibende Person zusätzlich einträgt. */
      const stempelBestandSchreiben = (neuerBestand, o, eingetragen) => {
        const schreiben = () => bestandSchreiben(store, s.bestand, neuerBestand, o);
        return eingetragen && neuerBestand.mandanten.some(hatLaufendeKorrektur) ? schreibKontext.exit(schreiben) : schreiben();
      };

      /* Der eigene Weg: lesen, stempeln, schreiben — unter der Raumsperre, mit Wiederholungen. */
      const einzeln = async () => {
        await lesenAnmelden(ctx, req, store, s, true);
        return unterRaumsperre(s.bestand, async () => {
        for (let versuch = 0; versuch <= STEMPEL_WIEDERHOLUNGEN || rueckfall; versuch++) {
          if (rueckfall) { rueckfall = false; versuch -= 1; }
          let teilSt = segWeg ? await bestandLesenAuswahlStreng(store, s.bestand, stempelAuswahl(s, segMonate)) : null;
          if (teilSt && teilSt.bestand.mandanten.some(hatLaufendeKorrektur)) teilSt = null;
          if (!teilSt) segWeg = false;
          const mit = teilSt || await bestandLesenStreng(store, s.bestand, STEMPEL_LESEN);
          if (!mit) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
          const bestand = mit.bestand;
          /* Schreiben: segmentweise (Kern + berührte Scherben) oder der volle Weg wie bisher. */
          const schreiben = async (m, mBasis, eintraege) => {
            const mNeu = eintraege ? await inHaeppchen(mitStempelEintraegenSchritte(mBasis, eintraege)) : mBasis;
            if (teilSt) {
              const teile = stempelTeile(bestand, m, mNeu, segMonate);
              const e = teile ? await teileSchreiben(store, s.bestand, teile,
                { erwarteterStand: mit.stand, erwarteteEpoche: teilSt.epoche, durch: s.name || "Stempeluhr" }) : null;
              if (e && e.ok) return e;
              /* W142 (STEMPEL-SCHALTER-VORLAGE (a)): teileSchreiben vergleicht den Stand des ganzen Raums. Ein Konflikt
                 heißt also nur „irgendwo geändert“. Haben sich Kern und Monate des Stempelfensters nicht geändert (ein
                 fremder Monat), ist es kein Konflikt: Rückfall auf den vollen Weg, kein Versuch, keine Zeile
                 „wiederholt“ — der volle Weg gleicht ab wie ohne Schalter. Sonst ein echter Konflikt: er zählt wie auf
                 dem vollen Weg, und die weiteren Versuche nehmen den vollen Weg. */
              if (e && e.grund === "konflikt") {
                const frisch = await bestandLesenAuswahlStreng(store, s.bestand, stempelAuswahl(s, segMonate)).catch(() => null);
                segWeg = false;
                if (!frisch || !isDeepStrictEqual(frisch.bestand.mandanten, bestand.mandanten)) return e;
              }
              segWeg = false; rueckfall = true;
              return { ok: false, grund: "rueckfall" };
            }
            /* Steht ohne Rechnung fest, wer mitwirkt, wird hier eingetragen; bestandSchreiben läse dafür den ganzen Bestand ein
               zweites Mal. */
            const mitwirkt = mitwirkungImLauf(m, eintraege);
            const mEnd = mitwirkt?.length ? korrekturMitwirkendeEintragen(mNeu, s.person ?? null, mitwirkt) : mNeu;
            return stempelBestandSchreiben({ ...bestand, mandanten: bestand.mandanten.map((x) => (x === m ? mEnd : x)) },
              { erwarteterStand: mit.stand, durch: s.name || "Stempeluhr" }, !!mitwirkt);
          };

          const r = await stempelEinmal(mit, schreiben, versuch);
          if (r !== NOCHMAL) return r;
        }
        await protokoll("schreiben", kSt, "konflikt", `stempeln ${art}`, { ...wer, tag: zielDatum });
        return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert — die Stempelzeit ist nicht erfasst. "
          + "Bitte noch einmal stempeln.", code: "STEMPEL_KONFLIKT" }, 409);
      });
      };

      /* Gleichzeitige Stempel (lib/stempel-buendel.mjs): ein Lesen und ein Schreiben für alle, die am Tor warten. Jeder
         Stempel läuft durch dieselbe Prüfung wie allein; gespeichert ist erst, wenn der gemeinsame Schreibvorgang
         gelungen ist. Bei Konflikt oder Zweifel: jeder für sich; bei laufender Korrekturrevision jeder, bei dem ohne Rechnung
         nicht feststeht, ob er mitwirkt (mitwirkungImLauf). */
      const gemeinsam = async (auftraege) => {
        const jeder = () => auftraege.map(() => EINZELN);
        let schreibt = false;
        try {
        await lesenAnmelden(ctx, req, store, s, true);
        return await unterRaumsperre(s.bestand, async () => {
          let teilSt = segMonate ? await bestandLesenAuswahlStreng(store, s.bestand, stempelAuswahl(s, segMonate)) : null;
          if (teilSt && teilSt.bestand.mandanten.some(hatLaufendeKorrektur)) teilSt = null;
          const mit = teilSt || await bestandLesenStreng(store, s.bestand, STEMPEL_LESEN);
          if (!mit) return jeder();
          /* `durch`: wie nacheinander der Name hinter dem letzten geschriebenen Stempel (Standvermerk, Konfliktmeldung). */
          const gemerkt = { bestand: mit.bestand, stand: mit.stand, durch: "" };
          /* Der gemeinsame Stand nach dem Schreiben; bis dahin noch offen. */
          const erg = { ok: true, stand: mit.stand };
          let wer_ = "";
          /* Stempel- und Zeittafel wachsen mit der Historie (Hunderttausende Einträge): je Lauf einmal kopiert, nicht je
             Stempel — sonst hielt die Speicherbereinigung den Server sekundenlang an. */
          const eigene = new WeakSet();
          /* Wer den gerade gerechneten Stempel ausgelöst hat (Mitwirkende einer Korrektur). */
          let person_ = null;
          const vormerken = async (m, mBasis, eintraege) => {
            /* Vor dem Ergänzen verglichen: eigene Tafeln werden an Ort und Stelle fortgeschrieben. */
            const mitwirkt = mitwirkungImLauf(m, eintraege);
            if (!mitwirkt) throw NUR_ALLEIN;
            let mNeu = eintraege ? await inHaeppchen(mitStempelEintraegenSchritte(mBasis, eintraege, eigene)) : mBasis;
            if (mitwirkt.length) mNeu = korrekturMitwirkendeEintragen(mNeu, person_, mitwirkt);
            gemerkt.durch = wer_;
            gemerkt.bestand = { ...gemerkt.bestand, mandanten: gemerkt.bestand.mandanten.map((x) => (x === m ? mNeu : x)) };
            return erg;
          };
          /* Protokollzeilen (Absagen) erst, wenn feststeht, dass dieser Lauf gilt — sonst stünden sie doppelt. */
          const ergebnisse = [], zeilen = [];
          const spur = async (...z) => { zeilen.push(z); };
          const nachtragen = async () => { for (const z of zeilen) await protokoll(...z); return ergebnisse; };
          for (const auftrag of auftraege) {
            /* Je Stempel wird gerechnet; dazwischen kommen andere Anfragen dran. */
            await new Promise((weiterRechnen) => setImmediate(weiterRechnen));
            wer_ = auftrag.durch;
            person_ = auftrag.person;
            const zeilenVorher = zeilen.length;
            try { ergebnisse.push({ wert: await auftrag.lauf(gemerkt, vormerken, spur) }); }
            catch (e) {
              /* Nichts von diesem Stempel ist vorgemerkt; seine Zeilen schreibt sein eigener Weg. */
              if (e === NUR_ALLEIN) { zeilen.length = zeilenVorher; ergebnisse.push(EINZELN); }
              else ergebnisse.push({ fehler: e });
            }
          }
          if (gemerkt.bestand === mit.bestand) return nachtragen();
          schreibt = true;
          let geschrieben = null;
          if (teilSt) {
            const alt = stempelBetrieb(mit.bestand, s), neuM = stempelBetrieb(gemerkt.bestand, s);
            const teile = stempelTeile(mit.bestand, alt, neuM, segMonate);
            if (teile) geschrieben = await teileSchreiben(store, s.bestand, teile,
              { erwarteterStand: mit.stand, erwarteteEpoche: teilSt.epoche, durch: gemerkt.durch });
          } else {
            geschrieben = await stempelBestandSchreiben(gemerkt.bestand, { erwarteterStand: mit.stand, durch: gemerkt.durch }, true);
          }
          if (!geschrieben || !geschrieben.ok) return jeder();
          erg.stand = geschrieben.stand;
          for (const r of ergebnisse) if (r.wert && r.wert.wiederholt) r.wert.stand = geschrieben.stand;
          return nachtragen();
        });
        } catch (e) {
          /* Ein Fehler des gemeinsamen Laufs trifft nicht alle: Vor dem Schreiben ist sicher nichts gespeichert, jeder geht
             seinen eigenen Weg (auch bei LESEN_BELEGT des Führenden). Ab dem Schreiben nur, wer eine Ereigniskennung trägt
             — sie schließt einen zweiten Stempel aus. Die Raumsperre nicht noch einmal je Stempel abwarten. */
          const code = /** @type {any} */ (e).code;
          if (code === SPERRE_ZEITGRENZE || code === SPERRE_GESTOPPT) throw e;
          console.error(`Stempeln gemeinsam (${s.bestand}), jeder einzeln: ${String(/** @type {any} */ (e).message || e).slice(0, 200)}`);
          return schreibt ? auftraege.map((x) => (x.kennung ? EINZELN : { fehler: e })) : jeder();
        }
      };

      /* Der Anteil der Sitzungsprüfung wird vor dem Warten frei; den vollen belegt, wer den Bestand liest. */
      if (ctx.lesen) { ctx.lesen.frei(); ctx.lesen = null; }
      kernGelesen = undefined;
      const ergebnis = await stempelBuendeln(JSON.stringify([s.bestand, s.mandantId ?? s.betrieb ?? null, segMonate]),
        { durch: s.name || "Stempeluhr", person: s.person ?? null, kennung: !!stEreignis.id,
          lauf: (mit, schreiben, spur) => stempelEinmal(mit, schreiben, 0, spur) }, { einzeln, gemeinsam });
      if (ergebnis instanceof Response) return ergebnis;

      if (ergebnis.wiederholt) {
        /* Dieselbe Antwort wie beim ersten Mal, aus dem gespeicherten Stempel
           gebaut — mit `wiederholt`, damit die Oberfläche weiß, dass nichts
           Neues entstanden ist. Die Art kommt aus dem Stempel, nicht aus der
           Wiederholung. */
        const { wiederholt: w, stand, erfassung: erfW } = ergebnis;
        const e = w.eintrag, ph = w.art === "start" ? "Start" : "Ende";
        await protokoll("schreiben", kSt, "wiederholt", `stempeln ${w.art}: Ereignis schon gespeichert`, wer);
        return antwort({ ok: true, wiederholt: true, art: w.art, zeit: e[w.art] || null, ort: e[`ort${ph}`] ?? null,
          innerhalb: e[`innerhalb${ph}`] ?? null, geprueft: e[`geprueft${ph}`] ?? null, geo: e[`geo${ph}`] ?? null,
          markierungen: e.markierungen || [], etag: stand || null, datum: w.datum, eintrag: w.gesamt || e,
          erfassung: w.art === "ende" ? erfW : null, inhaber, offline: !!e[`offline${ph}`], ...(w.abschnitt ? { abschnitt: w.abschnitt } : {}) });
      }

      const { ergSt, urteil, neu, zeit, erfassung, hinweise, abschnitt } = ergebnis;
      await protokoll("schreiben", kSt, "erfolg", `stempeln ${art}${stEreignis.offline ? " · offline" : ""}`, wer);
      /* Zurück geht der gespeicherte Stempel — genau der Eintrag, den der
         erfolgreiche Versuch geschrieben hat —, damit die Oberfläche ihn
         übernimmt, statt eine eigene, gekürzte Kopie zu bauen. */
      return antwort({ ok: true, zeit, ort: urteil.text, innerhalb: urteil.innerhalb,
        geprueft: urteil.geprueft, geo: urteil.geo, markierungen: neu.markierungen || [], etag: ergSt.stand || null, datum: zielDatum, eintrag: neu,
        erfassung, art, inhaber, offline: stEreignis.offline, hinweise: hinweise || [], ...(abschnitt ? { abschnitt } : {}) });
    }

    /* ------------------------ Stempelkorrektur (WP-06) ---------------------
       Der einzige Weg, die Ist-Zeit eines gestempelten Tages zu ändern: als
       Ereignis { vorher, nachher, wer, wann, grund } am Stempel. Das Original
       bleibt unverändert. Leitung und Planung (staff.edit) — nicht die
       Schichtverantwortung, die fremde Stempel nicht sieht (H8+), nicht
       Beschäftigte, Betriebsrat oder Betreiber. */
    if (pfad === "stempel-korrektur" && req.method === "POST") {
      const kK = kennung(req, s);
      if (schreibumfang(s.rolle) === SCHREIBEN_NEIN || !darf(s.rolle, "staff.edit")) {
        await protokoll("schreiben", kK, "abgewiesen", `Stempelkorrektur · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.",
          text: "Stempelzeiten korrigieren Leitung und Planung." }, 403);
      }
      /* W67 (Opus-Review R9): wie korrektur-entscheiden (W57) nur personengebunden — aus einer Platzhaltersitzung
         (gemeinsamer Code) bliebe die Korrektur der eigenen echten Person als Selbstfreigabe ungezählt. */
      if (s.platzhalter === true) {
        await protokoll("schreiben", kK, "abgewiesen", `Stempelkorrektur: Platzhalterzugang · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: PLATZHALTER_CODE, text: PLATZHALTER_TEXT }, 403);
      }
      const bK = await bremse("schreiben", kK);
      if (!bK.frei) return zuVielAntwort(bK.wartet);
      return await unterRaumsperre(s.bestand, async () => {
        const mitK = await bestandLesenStreng(store, s.bestand);
        if (!mitK) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mK = eigenerMandant(mitK.bestand, s);
        if (!mK) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreK = await zahlungsverzugSchreibsperre(store, s, mK.id, kK, wer, "stempel-korrektur", antwort, mitK.bestand);
        if (vzSperreK) return vzSperreK;
        /* Monatsabschluss (WP-16): im abgeschlossenen Monat keine Korrektur — erst nach dem Wiederöffnen. */
        const sperreK = abschlussSperre(mK, String((rumpf && rumpf.datum) || ""));
        if (sperreK) {
          await protokoll("schreiben", kK, "abgewiesen", `Stempelkorrektur: Monat abgeschlossen ${sperreK.monat}`, wer);
          return antwort({ fehler: sperreK.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreK.monat }, 409);
        }
        /* WP-14c/Review: Die Ausnahme von der Zeitumstellungs-Sperre (zeitumstellungAusnahme) gilt nur für die Leitung (org.edit). */
        const rumpfK = { ...(rumpf || {}) };
        if (!darf(s.rolle, "org.edit")) delete rumpfK.zeitumstellungAusnahme;
        /* W78 F4 Nacharbeit (Opus 1): über die Zeit von Leitung/Planung nur, wer selbst alt genug ist (sonst nichts geändert). */
        const neuK = s.person === null || s.person === undefined || gleicheIdentitaet(mK, s.person, rumpfK.personId) ? null
          : await entscheidendeNeu(store, mK, s, s0, rumpfK.personId, heuteBerlin());
        if (neuK) {
          await protokoll("schreiben", kK, "abgewiesen", `Stempelkorrektur: ${ENTSCHEIDENDE_NEU}`, wer);
          return antwort({ fehler: neuK.grund, code: neuK.code }, neuK.status);
        }
        const r = korrekturAnhaengen(mK, rumpfK, { personId: s.person ?? null, name: s.name || null, rolle: s.rolle },
          new Date(), `k-${randomBytes(6).toString("hex")}`, { nachWiederoeffnung: letzteWiederoeffnung(mK, String((rumpf && rumpf.datum) || "")),
            /* W67 (Opus-Review R9): Zweitidentität über die Personalnummer (wie die Lohnfreigabe). */
            gleicheIdentitaet: gleicheIdentitaet(mK, s.person ?? null, rumpfK.personId) });
        if ("status" in r) {
          await protokoll("schreiben", kK, "abgewiesen", `Stempelkorrektur: ${r.code === SELBSTKORREKTUR ? SELBSTKORREKTUR : spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status);
        }
        const ergK = await bestandSchreiben(store, s.bestand,
          { ...mitK.bestand, mandanten: mitK.bestand.mandanten.map((x) => (x === mK ? r.mandant : x)) },
          { erwarteterStand: mitK.stand, durch: s.name || "Stempelkorrektur" });
        if (!ergK.ok) {
          await protokoll("schreiben", kK, "konflikt", "Stempelkorrektur", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* WP-14b (M1): Die Spur liest der Betreiber (Auftragsverarbeiter). Darin stehen keine betroffene Person, kein
           Tag, keine Ist-Zeiten und keine Schutzkennungen (Art. 9) — nur die Kennung des Ereignisses und die Zahl der
           Hinweise. Was geändert wurde, steht am Stempel (Ereignis mit vorher/nachher, Hinweisen, wer, wann). */
        await protokoll("schreiben", kK, "erfolg",
          `Stempelkorrektur ${r.ereignis.id}${r.ereignis.selbstfreigabe ? " · Selbstfreigabe" : ""}${r.ereignis.zeitumstellungAusnahme ? " · Zeitumstellung bestätigt" : ""}${spurHinweise(r.hinweise)}`, wer);
        return antwort({ ok: true, eintrag: r.eintrag, erfassung: r.erfassung, ereignis: r.ereignis, hinweis: r.hinweis, hinweise: r.hinweise, etag: ergK.stand || null });
      });
    }

    /* ------------------------ Korrekturantrag (WP-14) -----------------------
       Antrag → Freigabe → Ist (lib/korrekturworkflow.mjs). Gestellt wird er von
       der Person selbst für einen eigenen Stempel der letzten Tage — also auch
       von Schichtverantwortung und Betriebsrat, die stempeln. Der Antrag liegt
       am Stempel; das Original bleibt unverändert. */
    if (pfad === "korrektur-antrag" && req.method === "POST") {
      const kA = kennung(req, s);
      const bA = await bremse("schreiben", kA);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      return await unterRaumsperre(s.bestand, async () => {
        const mitA = await bestandLesenStreng(store, s.bestand);
        if (!mitA) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mA = eigenerMandant(mitA.bestand, s);
        if (!mA) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreA = await zahlungsverzugSchreibsperre(store, s, mA.id, kA, wer, "korrektur-antrag", antwort, mitA.bestand);
        if (vzSperreA) return vzSperreA;
        const pA = (mA.personen || []).find((x) => x && String(x.id) === String(s.person));
        if (!pA) return antwort({ fehler: "Person nicht gefunden." }, 404);
        /* Monatsabschluss (WP-16): im abgeschlossenen Monat kein Antrag. */
        const sperreA = abschlussSperre(mA, String((rumpf && rumpf.datum) || ""));
        if (sperreA) {
          await protokoll("schreiben", kA, "abgewiesen", `Korrekturantrag: Monat abgeschlossen ${sperreA.monat}`, wer);
          return antwort({ fehler: sperreA.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreA.monat }, 409);
        }
        /* W78 F4: Darf keine andere Person den Antrag entscheiden, bleibt er „offen – Klärung“ (kein Automatismus, keine
           Freigabe durch Zeitablauf); es zählt die bisherige Ist-Zeit, genehmigen kann nur der Betreiber. */
        const klaerungA = await klaerungNoetig(store, mA, pA.id, heuteBerlin(), s.bestand);
        /* W193 (F12 C, nur mit Schalter): Frist der Klärung am Antrag (Monat, dessen Abschluss sie beendet). */
        const fristA = klaerungA && klaerungsfristAn() && /^\d{4}-\d{2}-\d{2}$/.test(String((rumpf && rumpf.datum) || ""))
          ? klaerungFristMonat(String(rumpf.datum)) : null;
        const r = antragStellen(mA, { personId: pA.id, name: s.name || null, rolle: s.rolle }, rumpf || {}, new Date(),
          `ka-${randomBytes(6).toString("hex")}`, heuteBerlin(), { selbstKlaerung: klaerungA, ...(fristA ? { klaerungBis: fristA } : {}) });
        if ("status" in r) {
          await protokoll("schreiben", kA, "abgewiesen", `Korrekturantrag: ${spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund, ...(r.art ? { code: r.art } : {}) }, r.status);
        }
        const ergA = await bestandSchreiben(store, s.bestand,
          { ...mitA.bestand, mandanten: mitA.bestand.mandanten.map((x) => (x === mA ? r.mandant : x)) },
          { erwarteterStand: mitA.stand, durch: s.name || "Korrekturantrag" });
        if (!ergA.ok) {
          await protokoll("schreiben", kA, "konflikt", "Korrekturantrag", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* WP-14b (M1): ohne Tag und Zeiten — sie stehen am Antrag (Stempel). */
        await protokoll("schreiben", kA, "erfolg", `Korrekturantrag ${r.antrag.id}: gestellt${klaerungA ? " · Klärung" : ""}`, wer);
        return antwort({ ok: true, antrag: r.antrag, eintrag: r.eintrag, etag: ergA.stand || null,
          ...(klaerungA ? { hinweis: fristA ? KLAERUNGSFRIST_HINWEIS_ANTRAG(fristA)
            : "Im Betrieb kann niemand außer dir diesen Antrag entscheiden. Er bleibt offen (Klärung); bis dahin zählt die bisherige Zeit. "
            + "Genehmigen kann nur der Betreiber." } : {}) });
      });
    }

    /* Entscheiden: Leitung und Planung (staff.edit) genehmigen oder lehnen ab; die
       antragstellende Person zieht zurück. Die Schichtverantwortung sieht fremde
       Stempel nicht (H8+) und entscheidet deshalb nicht. Genehmigt wird als
       Korrekturereignis am Stempel — mit Kennung des Antrags und Regelhinweisen. */
    if (pfad === "korrektur-entscheiden" && req.method === "POST") {
      const kE = kennung(req, s);
      const entscheidungE = rumpf && rumpf.entscheidung;
      if (entscheidungE !== "zurueckgezogen" && (schreibumfang(s.rolle) === SCHREIBEN_NEIN || !darf(s.rolle, "staff.edit"))) {
        await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Korrekturanträge entscheiden Leitung und Planung." }, 403);
      }
      const bE = await bremse("schreiben", kE);
      if (!bE.frei) return zuVielAntwort(bE.wartet);
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      /* B-3 Nachtrag (Opus-Nachprüfung W57): Vier-Augen-Entscheidung nur personengebunden — nicht aus einer
         Platzhaltersitzung (gemeinsamer Selbststart-Code). Das eigene Zurückziehen bleibt. */
      if (s.platzhalter === true && entscheidungE !== "zurueckgezogen") {
        await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden: Platzhalterzugang · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: PLATZHALTER_CODE, text: PLATZHALTER_TEXT }, 403);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitE = await bestandLesenStreng(store, s.bestand);
        if (!mitE) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mE = eigenerMandant(mitE.bestand, s);
        if (!mE) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreE = await zahlungsverzugSchreibsperre(store, s, mE.id, kE, wer, "korrektur-entscheiden", antwort, mitE.bestand);
        if (vzSperreE) return vzSperreE;
        /* Monatsabschluss (WP-16): Genehmigen, Ablehnen und Zurückziehen ändern den Stempel —
           im abgeschlossenen Monat erst nach dem Wiederöffnen. */
        const sperreE = abschlussSperre(mE, String((rumpf && rumpf.datum) || ""));
        if (sperreE) {
          await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden: Monat abgeschlossen ${sperreE.monat}`, wer);
          return antwort({ fehler: sperreE.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreE.monat }, 409);
        }
        /* W193 (F12 C, nur mit Schalter): Nach Ende der Klärungsfrist endet der gewöhnliche Weg — Genehmigen und Ablehnen nur
           noch als nachträgliche Klärung mit Begründung (dieselben Personenregeln). Zurückziehen bleibt. Kein Zeitablauf entscheidet. */
        let nachklaerungE = null;
        if (klaerungsfristAn() && entscheidungE !== "zurueckgezogen") {
          const stE = (mE.einstempeln || {})[`${rumpf && rumpf.personId}|${rumpf && rumpf.datum}`];
          const aE = stE && Array.isArray(stE.antraege) ? stE.antraege.find((x) => x && x.id === (rumpf && rumpf.antragId)) : null;
          const fE = aE ? klaerungsfristStand(mE, aE, String(rumpf.datum)) : null;
          if (fE && fE.abgelaufen) {
            const nk = rumpf && typeof rumpf.nachklaerung === "string" ? rumpf.nachklaerung.trim() : "";
            if (!nk) {
              await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden: ${KLAERUNGSFRIST_ABGELAUFEN}`, wer);
              return antwort({ fehler: `Die Klärungsfrist dieses Antrags ist abgelaufen (Abschluss von ${fE.bis}). Entscheiden lässt er sich nur noch `
                + "über den nachträglichen Klärungsweg mit Begründung.", code: KLAERUNGSFRIST_ABGELAUFEN }, 409);
            }
            if (nk.length < NACHKLAERUNG_GRUND.min || nk.length > NACHKLAERUNG_GRUND.max) {
              await protokoll("schreiben", kE, "abgewiesen", "Korrekturantrag entscheiden: Nachklärung ohne Begründung", wer);
              return antwort({ fehler: `Die nachträgliche Klärung braucht eine Begründung (${NACHKLAERUNG_GRUND.min}–${NACHKLAERUNG_GRUND.max} Zeichen).` }, 422);
            }
            nachklaerungE = { grund: nk };
          }
        }
        /* W78 F4 Nacharbeit (Opus 1): genehmigt wird die Zeit von Leitung/Planung nur von einer Person, die alt genug ist. */
        const neuE = entscheidungE !== "genehmigt" || gleicheIdentitaet(mE, s.person ?? null, rumpf && rumpf.personId) ? null
          : await entscheidendeNeu(store, mE, s, s0, rumpf && rumpf.personId, heuteBerlin());
        if (neuE) {
          await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden: ${ENTSCHEIDENDE_NEU}`, wer);
          return antwort({ fehler: neuE.grund, code: neuE.code }, neuE.status);
        }
        const r = antragEntscheiden(mE, rumpf || {}, { personId: s.person, name: s.name || null, rolle: s.rolle }, new Date(),
          `k-${randomBytes(6).toString("hex")}`, { nachWiederoeffnung: letzteWiederoeffnung(mE, String((rumpf && rumpf.datum) || "")),
            /* W67 (zweite Opus-Nachprüfung R9): Zweitidentität auch beim Genehmigen eines Antrags (Personalnummer). */
            gleicheIdentitaet: gleicheIdentitaet(mE, s.person ?? null, rumpf && rumpf.personId), ...(nachklaerungE ? { nachklaerung: nachklaerungE } : {}) });
        if ("status" in r) {
          await protokoll("schreiben", kE, "abgewiesen", `Korrekturantrag entscheiden: ${r.code === SELBSTKORREKTUR ? SELBSTKORREKTUR : spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status);
        }
        const ergE = await bestandSchreiben(store, s.bestand,
          { ...mitE.bestand, mandanten: mitE.bestand.mandanten.map((x) => (x === mE ? r.mandant : x)) },
          { erwarteterStand: mitE.stand, durch: s.name || "Korrekturantrag" });
        if (!ergE.ok) {
          await protokoll("schreiben", kE, "konflikt", "Korrekturantrag entscheiden", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* WP-14b (M1): keine Person, kein Tag, keine Zeiten, keine Hinweiskennungen (MUTTERSCHUTZ/JUGENDSCHUTZ sind
           Art.-9-Angaben) — nur Antrag, Ausgang, Kennung des Korrekturereignisses und die Zahl der Hinweise. */
        await protokoll("schreiben", kE, "erfolg",
          `Korrekturantrag ${r.antrag.id}: ${r.antrag.status}${nachklaerungE ? " · nachträgliche Klärung" : ""}`
          + (r.ereignis ? ` · Korrektur ${r.ereignis.id}${r.ereignis.selbstfreigabe ? " · Selbstfreigabe" : ""}` : "")
          + spurHinweise(r.hinweise), wer);
        return antwort({ ok: true, antrag: r.antrag, eintrag: r.eintrag, erfassung: r.erfassung || null, ereignis: r.ereignis || null,
          hinweise: r.hinweise || [], hinweis: r.hinweis || null, etag: ergE.stand || null });
      });
    }

    /* ------------------- Krankmeldung in zwei Stufen (RB-2) -------------------
       Betreiberentscheidung 2026-11-11: entgegennehmen (Beschäftigte für sich, Schichtverantwortung für sich und
       ihren Bereich, Planung, Leitung), vorläufig bestätigen (nur Schichtverantwortung im Bereich, an den Tagen der
       Meldung), endgültig bestätigen (nur Planung und Leitung). Erst die endgültige Bestätigung legt die wirksame
       Abwesenheit an (server/lib/krankmeldung.mjs). Unter der Raumsperre mit erwartetem Stand: ein doppelter oder
       gleichzeitiger Schritt bekommt 409. Protokoll: Kennung, Schritt, Rolle — keine Person, kein Tag, keine Anmerkung. */
    if (pfad === "krankmeldung" && req.method === "POST") {
      const kK = kennung(req, s);
      const aktionK = rumpf && typeof rumpf.aktion === "string" ? rumpf.aktion : "";
      if (!KRANK_SCHRITTE.includes(aktionK)) return antwort({ fehler: "Unbekannte Aktion." }, 400);
      /* Bremse vor jedem Protokolleintrag (Review RB-2, L2): abgewiesene Aufrufe fluten das Protokoll nicht. */
      const bK = await bremse("schreiben", kK);
      if (!bK.frei) return zuVielAntwort(bK.wartet);
      if (!krankSchrittErlaubt(s.rolle, aktionK)) {
        await protokoll("schreiben", kK, "abgewiesen", `Krankmeldung ${aktionK} · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: aktionK === "endgueltig" || aktionK === "ablehnen"
          ? "Endgültig bestätigen und ablehnen nur Planung und Leitung."
          : aktionK === "vorlaeufig" ? "Vorläufig bestätigt die Schichtverantwortung des Bereichs."
            : "Krankmeldungen nimmt dieser Zugang nicht entgegen." }, 403);
      }
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      return await unterRaumsperre(s.bestand, async () => {
        const mitK = await bestandLesenStreng(store, s.bestand);
        if (!mitK) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mK = eigenerMandant(mitK.bestand, s);
        if (!mK) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreK = await zahlungsverzugSchreibsperre(store, s, mK.id, kK, wer, "krankmeldung", antwort, mitK.bestand);
        if (vzSperreK) return vzSperreK;
        const akteurK = { personId: s.person, rolle: s.rolle };
        const r = aktionK === "melden"
          ? krankmeldungMelden(mK, akteurK, rumpf, new Date(), `km-${randomBytes(6).toString("hex")}`)
          : krankmeldungSchritt(mK, akteurK, aktionK, rumpf, new Date());
        if ("grund" in r) {
          await protokoll("schreiben", kK, "abgewiesen", `Krankmeldung ${aktionK}: ${spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status);
        }
        /* Wiederholte Meldung (Review RB-2, L1): der bestehende Fall, nichts geschrieben. */
        if (r.wiederholt) return antwort({ ok: true, wiederholt: true, fall: { id: r.fall.id, status: r.fall.status }, etag: mitK.stand || null });
        /* RB-4: Beim Eingang erzeugt der Server die neutralen Mitteilungen an Planung, Leitung und — wo sachlich
           erforderlich — die Schichtverantwortung; sie entstehen im selben Schreibvorgang wie der Fall. */
        const mNeuK = aktionK === "melden" ? krankmeldungMitteilungen(mK, r.mandant, s.person) : r.mandant;
        const ergK = await bestandSchreiben(store, s.bestand,
          { ...mitK.bestand, mandanten: mitK.bestand.mandanten.map((x) => (x === mK ? mNeuK : x)) },
          { erwarteterStand: mitK.stand, durch: s.name || "Krankmeldung" });
        if (!ergK.ok) {
          await protokoll("schreiben", kK, "konflikt", `Krankmeldung ${aktionK}`, wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        await protokoll("schreiben", kK, "krankmeldung",
          `Krankmeldung ${r.fall.id}: ${r.fall.status} · Rolle ${s.rolle}${s.rolle === "subplaner" ? " (Schichtverantwortung)" : ""}`, wer);
        for (const z of krankBenachrichtigungZeilen(mK, mNeuK)) await protokoll("schreiben", kK, "krankmeldung", z, wer);
        return { antwortK: antwort({ ok: true, fall: { id: r.fall.id, status: r.fall.status }, etag: ergK.stand || null }),
          zustellenK: neueServermitteilungen(mK, mNeuK), fallK: r.fall };
      }).then(async (x) => {
        if (x instanceof Response) return x;
        /* Zustellung nach dem Speichern, aus dem gespeicherten Stand (wie beim Speichern, Commit 4). Ein
           Versandfehler ändert nichts am Fall und nichts an der Antwort. */
        if (x.zustellenK.length) {
          try {
            const danach = await bestandLesen(store, s.bestand);
            const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
            if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: x.zustellenK });
          } catch (e) {
            await protokoll("fehler", kK, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
          }
        } else if (x.fallK && !fallOffen(x.fallK)) {
          try {
            const danach = await bestandLesen(store, s.bestand);
            const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
            if (mD) await offeneFallZustellungenBeenden(store, { raum: s.bestand, m: mD, fallId: x.fallK.id });
          } catch (e) {
            await protokoll("fehler", kK, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
          }
        }
        /* P0-C: Bei endgültig bestätigter Krankmeldung Unterbesetzungen erkennen und Ausfallkette starten (nur wenn aktiv; nie Demo/Sicherung/Intelligence/Platzhalter). */
        if (AUSFALLKETTE_AN === true && aktionK === "endgueltig" && x.fallK
          && s.demo !== true && s.nurSicherung !== true && s.intelligence !== true && s.platzhalter !== true) {
          try {
            const danach = await bestandLesen(store, s.bestand);
            const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
            if (mD) {
              const jetztAK = new Date();
              const heuteAK = betriebstag(jetztAK);
              if (x.fallK.bis >= heuteAK) {
                const startAK = x.fallK.von < heuteAK ? heuteAK : x.fallK.von;
                const spanne = Math.max(1, Math.min(366, Math.floor((Date.parse(`${x.fallK.bis}T00:00:00Z`) - Date.parse(`${startAK}T00:00:00Z`)) / 86_400_000) + 1));
                const funde = erkenneUnterbesetzungen(mD, {
                  heute: startAK,
                  tage: spanne,
                  ausloeser: "krankmeldung_endgueltig",
                  personId: x.fallK.personId,
                });
                if (funde.length > MAX_KETTEN_PRO_SPEICHERN) {
                  await protokoll("schreiben", kK, "ausfallkette",
                    `Ausfallkette gedeckelt (${funde.length} > ${MAX_KETTEN_PRO_SPEICHERN} je Speicheraktion)`, wer).catch(() => {});
                }
                for (const fund of funde.slice(0, MAX_KETTEN_PRO_SPEICHERN)) {
                  await ketteStartenOderAktualisieren({
                    store,
                    raum: s.bestand,
                    mandantId: mD.id,
                    datum: fund.datum,
                    dienstId: fund.dienstId,
                    einheitId: fund.einheitId,
                    ausloeser: "krankmeldung_endgueltig",
                    ausfallPersonId: x.fallK.personId,
                    jetzt: jetztAK,
                    opt: {
                      notfallParallel: rumpf && rumpf.notfallParallel === true,
                      versandAktiv: AUSFALLKETTE_AN === true,
                      beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
                        raum: s.bestand,
                        mandantId: mD.id,
                        kette,
                        jetzt: jetztAK,
                        masterAn: AUSFALLKETTE_AN,
                        versandAktiv: AUSFALLKETTE_AN === true,
                      }),
                      protokoll: (zeile) => protokoll("schreiben", kK, "ausfallkette", zeile, wer),
                    },
                  });
                }
              }
            }
          } catch {
            await protokoll("fehler", kK, "ausfallkette", "Ausfallkette-Start fehlgeschlagen").catch(() => {});
          }
        }
        return x.antwortK;
      });
    }

    /* ------------------- Wachbuch: eigener Schreibweg (WB-1) -------------------
       Betreiberentscheidung 2026-11-30: ein abgesicherter Weg, über den auch die Wachleute (Beschäftigte) eintragen.
       Genau EIN Eintrag wird angehängt (server/lib/modul-wachbuchweg.mjs): Leitung, Planung, Beschäftigte, nur bei
       wirkendem Modul (Mitbestimmung bestätigt) und nur mit Posten-Einteilung am Tag im gespeicherten Postenplan.
       Verfasser (`vonId`) und Erfassungszeit (`erfasst`) setzt der Server; stehen sie im Rumpf: 400. Unter der
       Raumsperre am frisch gelesenen Stand mit erwartetem Stand (zwei gleichzeitige Anhänge laufen nacheinander, keiner
       geht verloren). Rumpf höchstens WACHBUCH_RUMPF_MAX Bytes. Protokoll: Kennung des Eintrags, Rolle, Absagecode —
       kein Text, kein Objekt, kein Tag, keine Uhrzeit. Die Antwort trägt den gespeicherten Eintrag (mit den Serverfeldern),
       damit die Oberfläche ihn unverändert übernimmt. */
    if (pfad === "wachbuch" && req.method === "POST") {
      const kW = kennung(req, s);
      const bW = await bremse("schreiben", kW);
      if (!bW.frei) return zuVielAntwort(bW.wartet);
      if (Buffer.byteLength(JSON.stringify(rumpf), "utf8") > WACHBUCH_RUMPF_MAX) {
        await protokoll("schreiben", kW, "abgewiesen", `Wachbuch: ${WB.GROESSE}`, wer);
        return antwort({ fehler: "Anfrage zu groß.", code: WB.GROESSE }, 413);
      }
      /* Demo-Sitzung (Merkmal der Sitzung, nie aus dem Rumpf): wie die übrigen Schreibwege der Leitung gesperrt (403). */
      const demoW = s.demo === true;
      if (!wachbuchEintragRolle(s.rolle, { demo: demoW })) {
        await protokoll("schreiben", kW, "abgewiesen", `Wachbuch · Rolle ${s.rolle}${demoW ? " (Demo)" : ""}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: WB.ROLLE,
          text: "Ins Wachbuch tragen Leitung, Planung und Beschäftigte ein, die an dem Tag auf einem Posten des Objekts eingeteilt sind." }, 403);
      }
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      return await unterRaumsperre(s.bestand, async () => {
        const mitW = await bestandLesenStreng(store, s.bestand);
        if (!mitW) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mW = eigenerMandant(mitW.bestand, s);
        if (!mW) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreW = await zahlungsverzugSchreibsperre(store, s, mW.id, kW, wer, "wachbuch", antwort, mitW.bestand);
        if (vzSperreW) return vzSperreW;
        const tarifW = await tarifZugriffPruefen({ store, s, betrieb: mW, funktionsNr: "M2", pfad: "/api/wachbuch", art: "schreiben", k: kW, wer });
        if (tarifW.blockiert) {
          await protokoll("schreiben", kW, "abgewiesen", `Tarifzugriff M2 (${tarifW.code || tarifW.status})`, wer);
          const fW = tarifAntwortAus(tarifW);
          return antwort(fW.koerper, fW.status);
        }
        const r = wachbuchAnhaengen(mW, { personId: s.person, rolle: s.rolle, demo: demoW }, rumpf,
          { jetzt: new Date().toISOString(), id: `wb-${randomBytes(9).toString("base64url")}`, heute: heuteBerlin(), liste: BRANCHENMODULE });
        if ("status" in r) {
          await protokoll("schreiben", kW, "abgewiesen", `Wachbuch: ${r.code}`, wer);
          return mitTarifHinweis(antwort({ fehler: r.grund, code: r.code }, r.status), tarifW);
        }
        if (r.wiederholt) return mitTarifHinweis(antwort({ ok: true, wiederholt: true, eintrag: r.eintrag, schluessel: r.schluessel, etag: mitW.stand || null }), tarifW);
        const ergW = await bestandSchreiben(store, s.bestand,
          { ...mitW.bestand, mandanten: mitW.bestand.mandanten.map((x) => (x === mW ? r.mandant : x)) },
          { erwarteterStand: mitW.stand, durch: s.name || "Wachbuch" });
        if (!ergW.ok) {
          await protokoll("schreiben", kW, "konflikt", "Wachbuch", wer);
          return mitTarifHinweis(antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409), tarifW);
        }
        await protokoll("schreiben", kW, "erfolg", `Wachbuch ${r.eintrag.id}: angehängt · Rolle ${s.rolle}`, wer);
        return mitTarifHinweis(antwort({ ok: true, eintrag: r.eintrag, schluessel: r.schluessel, etag: ergW.stand || null }), tarifW);
      });
    }

    /* ------------------- Objektbericht: serverseitige Rechnung (WP-19.3, M-OB1) -------------------
       GET /api/objektbericht?objekt=…&von=JJJJ-MM-TT&bis=JJJJ-MM-TT[&format=csv]. Nur lesend, nichts gespeichert. Leitung und
       Planung (Zugriff „voll“), nur bei wirkendem Modul (modulAktiv), nur der Betrieb der Sitzung; Rolle und Betrieb kommen aus
       der Sitzung, nie aus der Anfrage. Gerechnet wird auf der Sicht der Rolle (bestandFuerAntwort); Kern und Gründe in
       server/lib/modul-objektberichtweg.mjs. Keine Personenangaben, keine Texte; PDF und Weitergabe an Dritte gibt es nicht. */
    if (pfad === "objektbericht" && req.method === "GET") {
      const kO = kennung(req, s);
      if (s.nurSicherung === true || !objektberichtRolle(s.rolle)) {
        await protokoll("lesen", kO, "abgewiesen", `Objektbericht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Berechtigung.", code: OB.ROLLE, text: "Den Objektbericht sehen Planung und Leitung." }, 403);
      }
      const bO = await bremse("bestandlesen", kO);
      if (!bO.frei) return zuVielAntwort(bO.wartet);
      /* Rechenaufwand begrenzen: zusätzlich eine eigene knappe Grenze je Kennung (schutz.mjs, Art objektbericht). */
      const bO2 = await bremse("objektbericht", kO);
      if (!bO2.frei) return zuVielAntwort(bO2.wartet);
      const abO = objektberichtAbfrage(new URL(req.url).searchParams);
      if ("fehler" in abO) return antwort({ fehler: abO.fehler, code: OB.ANGABE }, 400);
      const mitO = await bestandLesenStreng(store, s.bestand);
      if (!mitO) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
      const angeglichenO = personenAngleichen(mitO.bestand);
      const rohO = eigenerMandant(angeglichenO, s);
      if (rohO && rohO.id !== undefined && rohO.id !== null) {
        const zugO = await vertragsZugriffSperre(store, s, rohO.id, kO, wer, "objektbericht", antwort, { zweck: "bericht" });
        if (!zugO.erlaubt) return zugO.antwort;
      }
      const tarifO = rohO
        ? await tarifZugriffPruefen({ store, s, betrieb: rohO, funktionsNr: "M3", pfad: "/api/objektbericht", art: "lesen", k: kO, wer })
        : null;
      if (tarifO && tarifO.blockiert) {
        await protokoll("lesen", kO, "abgewiesen", `Tarifzugriff M3 (${tarifO.code || tarifO.status})`, wer);
        const fO = tarifAntwortAus(tarifO);
        return antwort(fO.koerper, fO.status);
      }
      const sichtO = rohO ? sichtBetrieb(bestandFuerAntwort(angeglichenO, s), rohO.id) : null;
      const rO = objektberichtErzeugen({ rolle: s.rolle, roh: rohO, sicht: sichtO, abfrage: abO, liste: BRANCHENMODULE });
      if (rO.status !== 200) {
        await protokoll("lesen", kO, "abgewiesen", `Objektbericht: ${rO.code}`, wer);
        return mitTarifHinweis(antwort({ fehler: rO.grund, code: rO.code }, rO.status), tarifO);
      }
      /* Keine Erfolgsspur mit Inhalt: weder Objekt noch Zeitraum noch Zahlen. */
      const { status: _ok, ...inhaltO } = rO;   // eslint-disable-line no-unused-vars
      return mitTarifHinweis(antwort(inhaltO), tarifO);
    }

    /* ------------------------ Lohnarten je Betrieb (W9-Lohn 2) ------------------------
       Schalter CENTRIC_LOHNARTEN_EDITOR (Vorgabe aus): aus → 404, bevor irgendetwas gelesen wird. Recht wie der
       Lohnexport (org.edit: Leitung, Kundenrolle). Prüfung und Verlauf in lib/lohnarten.mjs; unter der Raumsperre am
       frischen Stand, ein Schreibvorgang. Der allgemeine Schreibweg behandelt lohnarten weiter als Betreiberstamm. */
    if (pfad === "lohnarten" && req.method === "POST") {
      if (!lohnartenEditorAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kL = kennung(req, s);
      if (!abschlussRecht(s.rolle, "lohnexport")) {
        await protokoll("schreiben", kL, "abgewiesen", `Lohnarten · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Lohnarten pflegt die Leitung." }, 403);
      }
      const bL = await bremse("schreiben", kL);
      if (!bL.frei) return zuVielAntwort(bL.wartet);
      const werL = { personId: s.person ?? null, name: s.name || null, rolle: s.rolle };
      const pcL = await preisCacheVorladen(store, kL, wer, "/api/lohnarten");
      if (pcL) return pcL;
      return await unterRaumsperre(s.bestand, async () => {
        const mitL = await bestandLesenStreng(store, s.bestand);
        if (!mitL) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mL = eigenerMandant(mitL.bestand, s);
        if (!mL) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreL = await zahlungsverzugSchreibsperre(store, s, mL.id, kL, wer, "lohnarten", antwort, mitL.bestand);
        if (vzSperreL) return vzSperreL;
        const tarifL = await tarifZugriffPruefen({ store, s, betrieb: mL, funktionsNr: "S6", pfad: "/api/lohnarten", art: "schreiben", k: kL, wer });
        if (tarifL.blockiert) {
          await protokoll("schreiben", kL, "abgewiesen", `Tarifzugriff S6 (${tarifL.code || tarifL.status})`, wer);
          const fL = tarifAntwortAus(tarifL);
          return antwort(fL.koerper, fL.status);
        }
        const r = lohnartenSetzen(mL, { lohnarten: rumpf && rumpf.lohnarten }, werL, new Date(), { mehrarbeitWahl: mehrarbeitWahlAn() });
        if ("status" in r) {
          await protokoll("schreiben", kL, "abgewiesen", `Lohnarten: ${spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund }, r.status);
        }
        const ergL = await bestandSchreiben(store, s.bestand,
          { ...mitL.bestand, mandanten: mitL.bestand.mandanten.map((x) => (x === mL ? r.mandant : x)) },
          { erwarteterStand: mitL.stand, durch: s.name || "Lohnarten" });
        if (!ergL.ok) {
          await protokoll("schreiben", kL, "konflikt", "Lohnarten", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* Spur: nur die Schlüssel, keine Nummern oder Quellen. */
        await protokoll("schreiben", kL, "erfolg", `Lohnarten geändert: ${r.geaendert.join(", ")}`, wer);
        return mitTarifHinweis(antwort({ ok: true, lohnarten: r.mandant.lohnarten, geaendert: r.geaendert, mehrarbeitHinweis: MEHRARBEIT_ANNAHMEN_HINWEIS, etag: ergL.stand || null }), tarifL);
      });
    }

    /* ------------------------ Zuschlagsbasis je Zuschlagsart (W9-Lohn 4) ------------------------
       Schalter CENTRIC_LOHN_ZUSCHLAGSBASIS (Vorgabe aus): aus → 404, bevor irgendetwas gelesen wird. Recht wie der
       Lohnexport. Prüfung und Verlauf in lib/zuschlagsbasis.mjs; der allgemeine Schreibweg ändert das Feld nie. */
    if (pfad === "zuschlagsbasis" && req.method === "POST") {
      if (!zuschlagsbasisAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kZ = kennung(req, s);
      if (!abschlussRecht(s.rolle, "lohnexport")) {
        await protokoll("schreiben", kZ, "abgewiesen", `Zuschlagsbasis · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Die Zuschlagsbasis legt die Leitung fest." }, 403);
      }
      const bZ = await bremse("schreiben", kZ);
      if (!bZ.frei) return zuVielAntwort(bZ.wartet);
      const werZ = { personId: s.person ?? null, name: s.name || null, rolle: s.rolle };
      const pcZ = await preisCacheVorladen(store, kZ, wer, "/api/zuschlagsbasis");
      if (pcZ) return pcZ;
      return await unterRaumsperre(s.bestand, async () => {
        const mitZ = await bestandLesenStreng(store, s.bestand);
        if (!mitZ) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mZ = eigenerMandant(mitZ.bestand, s);
        if (!mZ) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreZ = await zahlungsverzugSchreibsperre(store, s, mZ.id, kZ, wer, "zuschlagsbasis", antwort, mitZ.bestand);
        if (vzSperreZ) return vzSperreZ;
        const tarifZ = await tarifZugriffListePruefen({ store, s, betrieb: mZ, pruefungen: [{ funktionsNr: "S6", modus: "nutzen" }, { funktionsNr: "S8", modus: "nutzen" }], pfad: "/api/zuschlagsbasis", art: "schreiben", k: kZ, wer });
        if (tarifZ.blockiert) {
          await protokoll("schreiben", kZ, "abgewiesen", `Tarifzugriff ${tarifZ.funktionsNr || "S6"} (${tarifZ.code || tarifZ.status})`, wer);
          const fZ = tarifAntwortAus(tarifZ);
          return antwort(fZ.koerper, fZ.status);
        }
        const r = zuschlagsbasisSetzen(mZ, { zuschlagsbasis: rumpf && rumpf.zuschlagsbasis }, werZ, new Date());
        if ("status" in r) {
          await protokoll("schreiben", kZ, "abgewiesen", `Zuschlagsbasis: ${spurGrund(r.grund)}`, wer);
          return mitTarifHinweis(antwort({ fehler: r.grund }, r.status), tarifZ);
        }
        const ergZ = await bestandSchreiben(store, s.bestand,
          { ...mitZ.bestand, mandanten: mitZ.bestand.mandanten.map((x) => (x === mZ ? r.mandant : x)) },
          { erwarteterStand: mitZ.stand, durch: s.name || "Zuschlagsbasis" });
        if (!ergZ.ok) {
          await protokoll("schreiben", kZ, "konflikt", "Zuschlagsbasis", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        await protokoll("schreiben", kZ, "erfolg", `Zuschlagsbasis geändert: ${r.geaendert.join(", ")}`, wer);
        return mitTarifHinweis(antwort({ ok: true, zuschlagsbasis: r.mandant.zuschlagsbasis, geaendert: r.geaendert, etag: ergZ.stand || null }), tarifZ);
      });
    }

    /* ------------------------ Zuschlagsregeln mit Verlauf (W71 S6) ------------------------
       Schalter CENTRIC_LOHNARTEN_EDITOR (Vorgabe aus): aus → 404, bevor irgendetwas gelesen wird. Recht wie der Lohnexport
       (org.edit: Leitung, Kundenrolle); Planung und Beschäftigte 403. Prüfung und Verlauf in lib/zuschlagsregeln.mjs; mit
       dem Schalter ändert der allgemeine Schreibweg die Regeln nicht (rechte.mjs, zuschlagsregelnAusGespeichert). */
    if (pfad === "zuschlagsregeln" && req.method === "POST") {
      if (!lohnartenEditorAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kR = kennung(req, s);
      if (!abschlussRecht(s.rolle, "lohnexport")) {
        await protokoll("schreiben", kR, "abgewiesen", `Zuschlagsregeln · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Zuschlagsregeln ändert die Leitung." }, 403);
      }
      const bR = await bremse("schreiben", kR);
      if (!bR.frei) return zuVielAntwort(bR.wartet);
      const werR = { personId: s.person ?? null, name: s.name || null, rolle: s.rolle };
      const pcR = await preisCacheVorladen(store, kR, wer, "/api/zuschlagsregeln");
      if (pcR) return pcR;
      return await unterRaumsperre(s.bestand, async () => {
        const mitR = await bestandLesenStreng(store, s.bestand);
        if (!mitR) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mR = eigenerMandant(mitR.bestand, s);
        if (!mR) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreR = await zahlungsverzugSchreibsperre(store, s, mR.id, kR, wer, "zuschlagsregeln", antwort, mitR.bestand);
        if (vzSperreR) return vzSperreR;
        const tarifR = await tarifZugriffListePruefen({ store, s, betrieb: mR, pruefungen: [{ funktionsNr: "S6", modus: "nutzen" }, { funktionsNr: "S8", modus: "nutzen" }], pfad: "/api/zuschlagsregeln", art: "schreiben", k: kR, wer });
        if (tarifR.blockiert) {
          await protokoll("schreiben", kR, "abgewiesen", `Tarifzugriff ${tarifR.funktionsNr || "S6"} (${tarifR.code || tarifR.status})`, wer);
          const fR = tarifAntwortAus(tarifR);
          return antwort(fR.koerper, fR.status);
        }
        const r = zuschlagsregelnSetzen(mR, { zuschlaege: rumpf && rumpf.zuschlaege }, werR, new Date());
        if ("status" in r) {
          await protokoll("schreiben", kR, "abgewiesen", `Zuschlagsregeln: ${spurGrund(r.grund)}`, wer);
          return mitTarifHinweis(antwort({ fehler: r.grund }, r.status), tarifR);
        }
        const ergR = await bestandSchreiben(store, s.bestand,
          { ...mitR.bestand, mandanten: mitR.bestand.mandanten.map((x) => (x === mR ? r.mandant : x)) },
          { erwarteterStand: mitR.stand, durch: s.name || "Zuschlagsregeln",
            /* Opus-Nacharbeit W71 (3): Nachweis des Wirkungsbeginns wie beim PUT — Name (Rolle) aus der Sitzung. */
            nachweisDurch: `${s.name || "unbekannt"} (${s.rolle || "unbekannt"})` });
        if (!ergR.ok) {
          await protokoll("schreiben", kR, "konflikt", "Zuschlagsregeln", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* Spur: nur die Kennungen der Regeln, keine Prozentsätze oder Quellen. */
        await protokoll("schreiben", kR, "erfolg", `Zuschlagsregeln geändert: ${r.geaendert.join(", ")}`, wer);
        return mitTarifHinweis(antwort({ ok: true, zuschlaege: r.mandant.zuschlaege, zuschlaegeVerlauf: r.mandant.zuschlaegeVerlauf,
          geaendert: r.geaendert, etag: ergR.stand || null }), tarifR);
      });
    }

    /* ------------------------ Urlaubskonto: Übertrag, Fristen, Hinweise (Betreiberauftrag 13.12.2026) ------------------------
       Rechte je Ereignistyp in lib/urlaubskonto.mjs (org.edit, staff.edit, die Person selbst für die Kenntnisnahme in der App);
       der Verfall (seit 17.12.2026 freigegeben) nur für die Leitung und nur nach verfallPruefen der Rechnung. Unter der Raumsperre am frischen Stand, ein Schreibvorgang. Spur:
       nur Aktion, Typ und Status — keine Tage, Gründe oder Gesundheitsangaben. */
    if (pfad === "urlaubskonto" && req.method === "POST") {
      const kU = kennung(req, s);
      const bU = await bremse("schreiben", kU);
      if (!bU.frei) return zuVielAntwort(bU.wartet);
      const rumpfU = {};
      for (const f of URLAUBSKONTO_RUMPF) if (rumpf && Object.prototype.hasOwnProperty.call(rumpf, f)) rumpfU[f] = rumpf[f];
      const typU = rumpfU.ereignis && typeof rumpfU.ereignis === "object" && typeof rumpfU.ereignis.typ === "string" ? rumpfU.ereignis.typ.slice(0, 30) : "-";
      const spurU = `Urlaubskonto ${typeof rumpfU.aktion === "string" ? rumpfU.aktion.slice(0, 20) : "-"} ${typU}`;
      const werU = { personId: s.person ?? null, name: s.name || null, rolle: s.rolle };
      const logikU = rumpfU.aktion === "jahreswechsel" || typU === "halbtag" || typU === "verfall" ? await import("../../src/lib/fachlogik.js") : null;
      return await unterRaumsperre(s.bestand, async () => {
        const mitU = await bestandLesenStreng(store, s.bestand);
        if (!mitU) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mU = eigenerMandant(mitU.bestand, s);
        if (!mU) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreU = await zahlungsverzugSchreibsperre(store, s, mU.id, kU, wer, "urlaubskonto", antwort, mitU.bestand);
        if (vzSperreU) return vzSperreU;
        const rolleU = (s0.nurSicherung || s0.rolle === "betreiber" || s0.person === null || s0.person === undefined)
          ? s.rolle : wirksameRolle(s0, mitU.bestand);
        if (rollenSitzungOhneFaktor(s0, rolleU)) {
          await sitzungBeenden(merkmalAus(req));
          return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
        }
        const r = urlaubskontoAktion(mU, rumpfU, { ...werU, rolle: rolleU }, (recht) => darf(rolleU, recht), { jetzt: new Date(), heute: heuteBerlin(), fristen: logikU?.urlaubsfristen, arbeitstag: logikU?.halbtagLage });
        if ("status" in r) {
          await protokoll("schreiben", kU, "abgewiesen", `${spurU}: ${r.status}`, { ...wer, rolle: rolleU });
          return antwort({ fehler: r.grund }, r.status);
        }
        if (r.mandant === mU) return antwort({ ok: true, ereignisse: [] });
        const ergU = await bestandSchreiben(store, s.bestand,
          { ...mitU.bestand, mandanten: mitU.bestand.mandanten.map((x) => (x === mU ? r.mandant : x)) },
          { erwarteterStand: mitU.stand, durch: s.name || "Urlaubskonto" });
        if (!ergU.ok) {
          await protokoll("schreiben", kU, "konflikt", spurU, { ...wer, rolle: rolleU });
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        await protokoll("schreiben", kU, "erfolg", `${spurU} (${r.ereignisse.length})`, { ...wer, rolle: rolleU });
        if (r.zustellen) {
          try {
            const danach = await bestandLesen(store, s.bestand);
            const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
            if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: r.zustellen });
          } catch (e) {
            await protokoll("fehler", kU, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
          }
        }
        return antwort({ ok: true, ereignisse: r.ereignisse.map((e) => ({ id: e.id, typ: e.typ, ...(e.personId !== undefined ? { personId: e.personId } : {}) })),
          etag: ergU.stand || null });
      });
    }

    /* Wiedereintritt (Betreiberentscheidung 13.12. Nr. 7B): dieselbe Person, neuer Beschäftigungszeitraum. Nur Leitung und
       Probierraum, eigener Betrieb. Erst enden alle alten Zugänge und Anmeldemittel, dann entsteht der Zeitraum. */
    if (pfad === "wiedereintritt" && req.method === "POST") {
      const kW = kennung(req, s);
      if (s.rolle !== "leitung" && s.rolle !== "kunde") {
        await protokoll("schreiben", kW, "abgewiesen", `Wiedereintritt · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Einen Wiedereintritt trägt die Leitung ein." }, 403);
      }
      const bW = await bremse("schreiben", kW);
      if (!bW.frei) return zuVielAntwort(bW.wartet);
      const personId = String((rumpf && rumpf.personId) ?? "");
      const angaben = { ab: rumpf && rumpf.ab, einheitId: rumpf && rumpf.einheitId };
      return await unterRaumsperre(s.bestand, async () => {
        const mitW = await bestandLesenStreng(store, s.bestand);
        if (!mitW) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mW = eigenerMandant(mitW.bestand, s);
        if (!mW) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreW = await zahlungsverzugSchreibsperre(store, s, mW.id, kW, wer, "wiedereintritt", antwort, mitW.bestand);
        if (vzSperreW) return vzSperreW;
        const treffer = (mW.personen || []).filter((x) => x && String(x.id) === personId);
        const p = treffer.length === 1 ? treffer[0] : null;
        const nein = wiedereintrittFehler(mW, p, angaben, heuteBerlin(), monateMitAbschlussGeschichte(mW));
        if (nein) {
          await protokoll("schreiben", kW, "abgewiesen", `Wiedereintritt: ${nein.code}`, wer);
          return antwort({ fehler: nein.grund, code: nein.code }, nein.code === "PERSON" ? 404 : 422);
        }
        /* Wie beim Speichern: Ein Rollenwechsel lässt ein Einzelrecht entfallen, der Personenstempel beginnt neu. */
        const neu = lohnfreigabeAusGespeichert(mW, { ...mW, personen: mW.personen.map((x) => (x === p ? wiedereintrittPerson(p, angaben) : x)) });
        const zuSchreibenW = { ...mitW.bestand, mandanten: mitW.bestand.mandanten.map((x) => (x === mW ? neu : x)) };
        /* BE-27 vor dem Zurückziehen alter Zugänge und vor bestandSchreiben prüfen (fail-closed, kein Nebeneffekt bei Ablehnung). */
        const kulanzW = !s.demo && !s.nurSicherung
          ? await pruefePersonalzuwachs(store, s.bestand, mitW.bestand, zuSchreibenW, heuteBerlin())
            .catch(() => ({ ok: false, code: "KULANZ_UNLESBAR", fehler: "Mitarbeitergrenze nicht prüfbar." }))
          : null;
        if (kulanzW && !kulanzW.ok) {
          await protokoll("schreiben", kW, "abgewiesen", `Wiedereintritt: ${kulanzW.code}`, wer);
          return antwort(kulanzW, kulanzW.code === "PERSONAL_GRENZE" ? 422 : 503);
        }
        let weg;
        try {
          weg = await zugaengeDerPersonZurueckziehen(store, { raum: s.bestand, mandantId: mW.id, personId, durch: s.name || s.rolle });
        } catch {
          await protokoll("schreiben", kW, "fehler", "Wiedereintritt: alte Zugänge nicht zurückgezogen", wer);
          return antwort({ fehler: "Die alten Zugänge ließen sich nicht zurückziehen. Kein Wiedereintritt eingetragen — bitte erneut versuchen." }, 503);
        }
        const ergW = await bestandSchreiben(store, s.bestand, zuSchreibenW,
          { erwarteterStand: mitW.stand, durch: s.name || "Wiedereintritt" });
        if (!ergW.ok) return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        if (kulanzW?.ok && "nachSpeichern" in kulanzW && kulanzW.nachSpeichern) {
          await kulanzW.nachSpeichern().catch(() => protokoll("schreiben", kW, "fehler", "Wachstumsschutz im Tageslauf nachführen", wer));
        }
        await protokoll("schreiben", kW, "wiedereintritt",
          `Austritt ${p.austritt} → neu ab ${angaben.ab} · Zugänge beendet: ${weg.codes} Codes, ${weg.konten} Konten, ${weg.einladungen} Einladungen · Person ${personId.replace(/[^A-Za-z0-9_.@-]/g, "").slice(0, 40)}`,
          { ...wer, mandantId: mW.id });
        return antwort({ ok: true, zurueckgezogen: weg, etag: ergW.stand || null });
      });
    }

    /* ------------------------ Monatsabschluss (WP-16) -----------------------
       Abschließen: Leitung, Planung, Kundenrolle (staff.edit, Vollschreibrecht).
       Wiederöffnen: nur Leitung und Kundenrolle (org.edit), mit Grund. Beides
       unter der Raumsperre am frischen Stand und in einem Schreibvorgang
       (WP-02, WP-45); Wann, Wer und Grund im Verlauf am Monat und im
       Betriebsprotokoll (lib/monatsabschluss.mjs, rechte.mjs abschlussRecht). */
    if (pfad === "monatsabschluss" && req.method === "POST") {
      const kM = kennung(req, s);
      const aktionM = rumpf && rumpf.aktion;
      /* W9-Lohn 5: "lohnexport-freigeben" gibt es nur mit CENTRIC_LOHN_ZWEITE_FREIGABE oder dem Standard (Nr. 8) —
         sonst wie jede unbekannte Aktion 400. W52: Der Standard gilt je Betrieb; hier nur, ob er überhaupt möglich ist
         (Umgebungswert), ob er für Betrieb und Monat gilt, prüft rechnenRoh am frischen Stand (zweiteFreigabeFuer). */
      const monatRohM = rumpf && typeof rumpf.monat === "string" ? rumpf.monat : "";
      if (!["abschliessen", "wiederoeffnen", "lohnexport", "korrektur-beginnen", "korrektur-freigeben", "korrektur-verwerfen"].includes(aktionM)
        && aktionM !== "lohnexport-freigeben"
        && !(KLAERUNG_AKTIONEN.includes(aktionM) && klaerungAn()))
        return antwort({ fehler: "aktion: abschliessen, wiederoeffnen, lohnexport, korrektur-beginnen, korrektur-freigeben oder korrektur-verwerfen." }, 400);
      /* Nur ein gültiger Monat JJJJ-MM kommt in die Spur (WP-16, Nachtrag N2) — nie Freitext aus dem Rumpf. */
      const monatM = (rumpf && typeof rumpf.monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(rumpf.monat)) ? rumpf.monat : "ungültig";
      /* W52 (Entscheidung 04.12.2026 09:00 Nr. 1): Die zweite Freigabe (lohnexport-freigeben, korrektur-freigeben) darf
         auch eine Person der Planung mit dem Einzelrecht „Lohnfreigabe“ geben — nur mit Schalter, nur personengebunden
         (Person, bestandener zweiter Faktor, keine Demo). Ob das Recht heute gilt, prüft rechnenRoh am frischen Stand. */
      const einzelrechtWegM = lohnfreigabePersonAn() && (aktionM === "lohnexport-freigeben" || aktionM === "korrektur-freigeben")
        && s.person !== null && s.person !== undefined && s.person !== "" && s0.zweifaktor === true && s.demo !== true
        && s.platzhalter !== true && s.intelligence !== true && s.nurSicherung !== true
        && EINZELRECHT_ROLLEN.includes(s.rolle) && !abschlussRecht(s.rolle, aktionM);
      if (!abschlussRecht(s.rolle, aktionM) && !einzelrechtWegM) {
        await protokoll("schreiben", kM, "abgewiesen", `Monatsabschluss ${aktionM} ${monatM} · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: aktionM === "abschliessen"
          ? "Monate schließen Leitung und Planung ab."
          : aktionM === "lohnexport" || aktionM === "lohnexport-freigeben" ? "Den Lohnexport bestätigt die Leitung; freigeben darf ihn zusätzlich nur eine ausdrücklich dafür berechtigte Person."
            : aktionM.startsWith("korrektur-") ? "Eine Korrektur nach dem Lohnexport beginnt die Leitung; freigeben darf sie zusätzlich nur eine ausdrücklich dafür berechtigte Person."
              : "Einen abgeschlossenen Monat öffnet nur die Leitung wieder." }, 403);
      }
      /* W79 F1 [S] (Entscheidung 04.12.2026 15:00, F1): jede Aktion dieses Endpunkts nur aus einer personengebundenen Sitzung —
         kein Platzhaltercode (Merkmal der Sitzung ODER der Zugang selbst; eine Sitzung ohne Merkmal, etwa von vor W57, kommt so
         nicht durch), keine Sitzung ohne Person. Ein Zugang, der sich nicht lesen lässt, zählt als nicht zuordenbar (fail-closed).
         Vor Bremse und Bestand: nichts wird gelesen oder geschrieben. Ob die Person im Betrieb gilt, prüft rechnenRoh am
         frischen Stand. Bestehende Abschlüsse bleiben unberührt. */
      let zugangPlatzhalterM = false;
      if (typeof s0.konto === "string" && s0.konto) {
        const zM = await kontoLesen(store, s0.konto).catch(() => null);
        zugangPlatzhalterM = !zM || platzhalterZugang(zM);
      }
      if (abschlussPersonFehlt(s, { zugangPlatzhalter: zugangPlatzhalterM })) {
        await protokoll("schreiben", kM, "abgewiesen", `Monatsabschluss ${aktionM} ${monatM}: keine personengebundene Sitzung`, wer);
        return antwort({ fehler: ABSCHLUSS_PERSON_TEXT, code: ABSCHLUSS_PERSON_FEHLT }, 403);
      }
      const bM = await bremse("schreiben", kM);
      if (!bM.frei) return zuVielAntwort(bM.wartet);
      /* Notschalter (Betreiberentscheidung 2026-11-29: Lohnexport aktiviert, LOHNEXPORT_AN = true): bei false sind Lohnexport und
         Korrektur nach dem Lohnexport nicht freigegeben — erst die Rolle, dann die Bremse, dann Absage mit Spur, ohne den Bestand
         zu lesen oder zu schreiben. Gilt auch für alte Oberflächen und direkte Aufrufe. */
      if ((LOHNEXPORT_AKTIONEN.includes(aktionM) || aktionM === "lohnexport-freigeben") && /** @type {boolean} */ (LOHNEXPORT_AN) !== true) {
        await protokoll("schreiben", kM, "abgewiesen", `Monatsabschluss ${aktionM} ${monatM}: nicht freigegeben`, wer);
        return antwort({ fehler: "Lohnexport und Korrektur nach dem Lohnexport sind in dieser Version nicht freigegeben. Nichts geändert.",
          code: LOHNEXPORT_NICHT_FREIGEGEBEN }, 409);
      }
      /* W52-Review (a): Mit Einzelrecht-Schalter hält jede Abschlussaktion den Zugang der Sitzung fest (gekürzte HMAC des
         Codes bzw. Kontos, nie der Code) — Freigabe und Bestätigung aus demselben Zugang sind dieselbe Person. Eine Freigabe
         aus dem Einzelrecht trägt den Vermerk `einzelrecht` (gilt nur, solange das Recht besteht). */
      const personAn = lohnfreigabePersonAn();
      if (personAn) await widerrufbuchLaden();
      const zugangM = personAn ? zugangVon(s0) : null;
      const zugangKennM = zugangKennung(zugangM);
      const werM = { personId: s.person ?? null, name: s.name || null, rolle: s.rolle,
        ...(zugangKennM ? { zugang: zugangKennM } : {}), ...(einzelrechtWegM ? { einzelrecht: true } : {}) };
      /* Vorab (außerhalb der Sperre, nur lesend): seit wann der Zugang der Sitzung an Betrieb und Person gebunden ist und seit
         wann sein zweiter Faktor eingerichtet ist (Nacharbeit 2, Befund 1). Geräte sind nicht unterscheidbar (Befund 3). */
      const zugangInfoM = einzelrechtWegM ? await zugangPruefen(store, zugangM, { raum: s.bestand, person: s.person, mandantId: s.mandantId }) : null;
      /** Einzelrecht am frischen Stand: Karenz, Mindestalter des Zugangs (30 Tage vor der Vergabe, aktiver Faktor) und der Person. */
      const einzelrechtAbsage = (m) => {
        const st = einzelrechtStand(m, s.person, heuteBerlin());
        if (st === "karenz") return { status: 403, code: "EINZELRECHT_KARENZ", grund: "Das Recht zur Lohnfreigabe wirkt erst 14 Tage nach der Vergabe." };
        if (st === "wartet") return { status: 403, code: "EINZELRECHT_BETREIBER", grund: "Das Recht zur Lohnfreigabe wartet auf Betreiberfreigabe (Betrieb mit einer Leitung)." };
        if (st !== "ok") return { status: 403, code: "EINZELRECHT_FEHLT", grund: "Für die Lohnfreigabe fehlt das ausdrückliche Recht (vergibt die Leitung)." };
        const vergabe = einzelrechtVergabeMs(m, s.person);
        const grenze = vergabe === null ? null : vergabe - MINDESTALTER_TAGE * 86400000;
        const personSeit = personAngelegtMs(m, s.person);
        if (grenze === null || !zugangKennM || !zugangAltGenug(zugangInfoM, grenze) || personSeit === null || personSeit > grenze)
          return { status: 403, code: "EINZELRECHT_ZUGANG",
            grund: `Die Lohnfreigabe aus dem Einzelrecht geht nur über einen persönlichen Zugang mit eingerichtetem zweitem Faktor, der bei der Vergabe schon ${MINDESTALTER_TAGE} Tage bestand.` };
        return null;
      };
      /* Mit Einzelrecht-Schalter: zwei Kennungen derselben Identität (Personalnummer) zählen als dieselbe Person. */
      const identitaetM = personAn ? { selbeIdentitaet } : {};
      const einzelrechtNochM = (m) => (pid) => personAn && einzelrechtGueltig(m, pid, heuteBerlin());
      /* Positivliste (WP-16c, Review): nur diese Felder des Rumpfes erreichen die Monatsabschluss-Funktionen; interne Schalter
         (etwa die Vorschau der Freigabe) lassen sich von außen nicht setzen. */
      const rumpfM = {};
      for (const f of MONATSABSCHLUSS_RUMPF) if (rumpf && Object.prototype.hasOwnProperty.call(rumpf, f)) rumpfM[f] = rumpf[f];
      const idM = `ma-${randomBytes(6).toString("hex")}`;
      /* W9-Lohn 3/4: Ohne CENTRIC_LOHN_MEHRARBEIT_WAHL rechnet jede Abschlussaktion die Mehrarbeit als Kontostand
         (mehrarbeitFormDunkel), ohne CENTRIC_LOHN_ZUSCHLAGSBASIS die Zuschläge nach Anwesenheit (zuschlagsbasisDunkel).
         Der gespeicherte Betrieb behält seine Lohnarten und seine Zuschlagsbasis (dieselben Referenzen).
         W139: Das Abschließen rechnet in Häppchen (abschliessenSchritte über inHaeppchen, dasselbe Ergebnis) — die
         Raumsperre bzw. der Schnappschuss der Stufe b gilt über die ganze Rechnung; deshalb ist rechnenM async. */
      const rechnenM = async (m0) => {
        const m1 = mehrarbeitWahlAn() ? m0 : mehrarbeitFormDunkel(m0);
        const m = zuschlagsbasisAn() ? m1 : zuschlagsbasisDunkel(m1);
        const r = klaerungZusatzM(m0, await rechnenRoh(m));
        if (m === m0 || !r || !r.mandant) return r;
        const zurueck = { ...r.mandant, lohnarten: m0.lohnarten };
        if (Object.prototype.hasOwnProperty.call(m0, "zuschlagsbasis")) zurueck.zuschlagsbasis = m0.zuschlagsbasis;
        if (!Object.prototype.hasOwnProperty.call(m0, "lohnarten")) delete zurueck.lohnarten;
        return { ...r, mandant: zurueck };
      };
      /* W193 (F12 C, nur mit Schalter): Klärungsfrist-Hinweis statt „genehmigen kann nur der Betreiber“ im Monatsabschluss (Prüffall
         vor dem Abschließen und Hinweis danach); bei Lohnexport und Lohnfreigabe ein Hinweis auf ungeklärte Anträge in eigener Sache
         (abgerechnet wird der Originalwert, die beantragten Werte sind nicht bestätigt). Nur Zahlen, keine Personen. */
      const klaerungZusatzM = (m, r) => {
        if (!r || typeof r !== "object") return r;
        if (klaerungsfristAn() && aktionM === "abschliessen") {
          const n = Number((r.offen && r.offen.selbstKlaerungen) || (r.ereignis && r.ereignis.offen && r.ereignis.offen.selbstKlaerungen)) || 0;
          if (!n) return r;
          const alt = SELBSTKLAERUNG_HINWEIS(n), neu = KLAERUNGSFRIST_HINWEIS_ABSCHLUSS(n);
          return { ...r, ...(typeof r.grund === "string" ? { grund: r.grund.split(alt).join(neu) } : {}),
            ...(Array.isArray(r.hinweise) ? { hinweise: r.hinweise.map((x) => (x === alt ? neu : x)) } : {}) };
        }
        if (klaerungsfristAn() && (aktionM === "lohnexport" || aktionM === "lohnexport-freigeben") && !("status" in r) && typeof rumpfM.monat === "string") {
          const k = klaerungenImMonat(m, rumpfM.monat);
          if (k.offen) return { ...r, hinweise: [...(Array.isArray(r.hinweise) ? r.hinweise : []), KLAERUNGSFRIST_HINWEIS_LOHN(k)] };
        }
        return r;
      };
      const rechnenRoh = (m, jetztA = new Date()) => (!aktivePersonF1(m, s.person, heuteBerlin())
        /* W79 F1: die Person der Sitzung muss im Betrieb gelten (eindeutig, nicht anonymisiert, nicht ausgetreten). */
        ? { status: 403, code: ABSCHLUSS_PERSON_FEHLT, grund: ABSCHLUSS_PERSON_TEXT }
        : einzelrechtWegM && einzelrechtAbsage(m)
        ? einzelrechtAbsage(m)
        : aktionM === "lohnexport-freigeben" && !zweiteFreigabeFuer(m, monatRohM)
          ? { status: 400, grund: "Für diesen Abschlussvorgang gilt keine zweite Freigabe (das Vier-Augen-Prinzip galt bei seinem Beginn nicht)." }
        : aktionM === "abschliessen"
        ? inHaeppchen(abschliessenSchritte(m, rumpfM, werM, jetztA, idM, heuteBerlin(),
          { ...(zweiteFreigabeBeiAbschluss(m, monatRohM, jetztA) ? { freigabeBerechtigte: freigabeBerechtigte(m, heuteBerlin()) } : {}), ...(folgemonateFuer(m, monatRohM) ? { folgemonate: true } : {}),
            /* Variante C: die beim Beginn geltende Regel wird am Abschlusseintrag festgeschrieben (nie gesenkt, nie nachträglich aufgelegt). */
            regel: regelFuerBeginn(m, monatRohM, jetztA),
            /* Nr. 8: Ausnahmeweg nur mit Schalter; gezählt wird heute, am frischen Stand unter der Raumsperre. */
            ...(ausnahmeGesetzlichAn() ? { ausnahmeGesetzlich: { berechtigte: freigabeBerechtigte(m, heuteBerlin()) } } : {}),
            /* GD-B2: fehlendes zweites Paar am geteilten Dienst als Prüffall (nur bei wirkendem Modul). */
            zweitesPaarFehlt: zweitesPaarFehltPruefer(m) || undefined,
            einzelrechtNoch: einzelrechtNochM(m) }))
        : aktionM === "lohnexport" ? lohnexportBestaetigen(m, rumpfM, werM, new Date(), idM, { zweiteFreigabe: zweiteFreigabeFuer(m, monatRohM),
          einzelrechtNoch: einzelrechtNochM(m), ...identitaetM })
          : aktionM === "lohnexport-freigeben" ? lohnexportFreigeben(m, rumpfM, werM, new Date(), idM, { einzelrechtNoch: einzelrechtNochM(m) })
          : KLAERUNG_AKTIONEN.includes(aktionM) ? klaerung(m, rumpfM, aktionM, werM, new Date(), idM)
          : aktionM === "korrektur-beginnen" ? korrekturBeginnen(m, rumpfM, werM, jetztA, idM, { storno: stornoFuer(m, monatRohM), regel: regelFuerBeginn(m, monatRohM, jetztA), ...(folgemonateFuer(m, monatRohM) ? { konten: true } : {}),
            /* Nr. 8, Review-Befund 1b: die Freigabeberechtigten beim Beginn festhalten — gezählt wird der Ausnahmeweg gegen sie. */
            ...(ausnahmeGesetzlichAn() ? { freigabeBerechtigte: freigabeBerechtigte(m, heuteBerlin()) } : {}) })
            : aktionM === "korrektur-freigeben" ? korrekturFreigeben(m, rumpfM, werM, new Date(), idM, heuteBerlin(), identitaetM)
              : aktionM === "korrektur-verwerfen" ? korrekturVerwerfen(m, rumpfM, werM, new Date(), idM)
              : wiederoeffnen(m, rumpfM, werM, new Date(), idM));
      /* Absage und Erfolg: Spur und Antwort für alle Wege aus derselben Stelle — nur unter der Raumsperre aufgerufen. */
      const absageM = async (r) => {
        await protokoll("schreiben", kM, "abgewiesen", `Monatsabschluss ${aktionM} ${monatM}: ${spurGrund(r.grund)}`, wer);
        return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}), ...(r.offen ? { offen: r.offen } : {}),
          ...(r.vormonate ? { vormonate: r.vormonate } : {}), ...(r.differenz ? { differenz: r.differenz } : {}) }, r.status);
      };
      const erfolgM = async (r, ergM) => {
        /* WP-14b (M1): Die Spur liest der Betreiber — nur Monat, Ausgang, Kennung und Zahlen; der Grund (Freitext)
           steht im Verlauf am Monat, nicht in der Spur. */
        await protokoll("schreiben", kM, "erfolg", aktionM === "abschliessen"
          ? `Monatsabschluss ${monatM} abgeschlossen${r.ereignis.revision > 1 ? ` · Revision ${r.ereignis.revision}` : ""}${r.ereignis.ohneZweiteFreigabe ? " · ohne zweite Freigabe (gesetzliche Berichtigung, Grund im Verlauf)" : ""}${r.ereignis.offen ? ` · trotz ${r.ereignis.offen.offeneStempel} unvollständiger Stempel, ${r.ereignis.offen.zurPruefung} Ist-Zeiten zur Prüfung` : ""}`
          : aktionM === "lohnexport" ? `Monatsabschluss ${monatM} Lohnexport bestätigt ${r.ereignis.id} · Revision ${r.ereignis.revision}`
            /* Überstimmung offener/geänderter Vormonate (WP-16, Nachtrag vierter Review A-1): nur die Kategorie aus der festen Liste. */
            + (r.ereignis.trotzVormonat ? ` · trotz Vormonat (${r.ereignis.trotzVormonat.kategorie})` : "")
            : aktionM === "lohnexport-freigeben" ? `Monatsabschluss ${monatM} Lohnexport freigegeben ${r.ereignis.id} · Revision ${r.ereignis.revision}`
            : aktionM === "korrektur-beginnen" ? `Monatsabschluss ${monatM} Korrektur begonnen ${r.ereignis.id} · Revision ${r.ereignis.revision} · Grund im Verlauf`
              : aktionM === "korrektur-freigeben" ? `Monatsabschluss ${monatM} Korrektur freigegeben ${r.ereignis.id} · ${r.ereignis.n} Zeilen`
                : aktionM === "korrektur-verwerfen" ? `Monatsabschluss ${monatM} Korrektur verworfen ${r.ereignis.id} · Grund im Verlauf`
                  : aktionM === "klaerung-oeffnen" ? `Monatsabschluss ${monatM} Klärung eröffnet ${r.ereignis.id} · Grund im Verlauf`
                    : aktionM === "klaerung-vermerken" ? `Monatsabschluss ${monatM} Klärung vermerkt ${r.ereignis.id} · Text im Verlauf`
                      : aktionM === "klaerung-schliessen" ? `Monatsabschluss ${monatM} Klärung geschlossen ${r.ereignis.id} · ${r.ereignis.ergebnis} · Grund im Verlauf`
                        : `Monatsabschluss ${monatM} wiedergeöffnet ${r.ereignis.id} · Grund im Verlauf`, wer);
        return antwort({ ok: true, monat: monatM, eintrag: r.eintrag, ereignis: r.ereignis, etag: ergM.stand || null,
          ...(r.differenz ? { differenz: r.differenz } : {}), ...(Array.isArray(r.hinweise) && r.hinweise.length ? { hinweise: r.hinweise } : {}) });
      };
      /* WP-48.7 Stufe b (Schalter CENTRIC_ABSCHLUSS_OHNE_SPERRE, nur mit Stufe a): Schnappschuss (Kern + Jahr bis zum Monat,
         Stand, Epoche) OHNE Raumsperre lesen und dort rechnen. Unter der Sperre nur noch: Absage — gilt, wenn der Raum
         unverändert auf dem Stand des Schnappschusses steht (standUnveraendert); Erfolg — Kern + Monatsscherbe über
         teileSchreiben mit Stand und Epoche des Schnappschusses (compare-and-set, ein Journal). Hat sich der Raum
         geändert: neuer Schnappschuss, höchstens ABSCHLUSS_VERSUCHE. Jeder andere Fall (kein stimmiger Schnappschuss,
         laufende Korrektur, Betrieb nicht da, Änderung außerhalb des Monats, „unbestimmt", Versuche aufgebraucht) nimmt
         den gesperrten Weg unten — derselbe wie ohne Stufe b. Geschrieben wird nie auf einem veralteten Schnappschuss. */
      const monatsabschlussTarifPruefungen = [
        ...(aktionM === "lohnexport" || aktionM === "lohnexport-freigeben" || aktionM.startsWith("korrektur-")
          ? [{ funktionsNr: "S6", modus: aktionM === "korrektur-verwerfen" ? "entfernen" : "nutzen" }]
          : [{ funktionsNr: "S4", modus: "nutzen" }]),
        ...(aktionM.startsWith("korrektur-")
          ? [{ funktionsNr: "S7", modus: aktionM === "korrektur-verwerfen" ? "entfernen" : "nutzen" }]
          : []),
        ...((abschlussSegmentweiseAn() || abschlussOhneSperreAn()) && ABSCHLUSS_SEGMENT_AKTIONEN.includes(aktionM)
          ? [{ funktionsNr: "S5", modus: "nutzen" }]
          : []),
      ];
      const istExportAktionM = aktionM === "lohnexport" || aktionM === "lohnexport-freigeben";
      const zielIdM = await zielMandantIdFuerSperre(store, s);
      if (zielIdM) {
        if (istExportAktionM) {
          const zugM = await vertragsZugriffSperre(store, s, zielIdM, kM, wer, `monatsabschluss:${aktionM}`, antwort, { zweck: "export" });
          if (!zugM.erlaubt) return zugM.antwort;
        } else {
          const vzSperreM = await zahlungsverzugSchreibsperre(store, s, zielIdM, kM, wer, `monatsabschluss:${aktionM}`, antwort);
          if (vzSperreM) return vzSperreM;
        }
      }
      const pcM = await preisCacheVorladen(store, kM, wer, "/api/monatsabschluss");
      if (pcM) return pcM;
      if (abschlussOhneSperreAn() && ABSCHLUSS_SEGMENT_AKTIONEN.includes(aktionM) && monatM !== "ungültig") {
        const WIEDERHOLEN = Symbol("wiederholen"), RUECKFALL = Symbol("rückfall");
        for (let versuch = 0; versuch < ABSCHLUSS_VERSUCHE; versuch++) {
          const schnapp = await bestandSchnappschussAuswahl(store, s.bestand, abschlussAuswahl(s, monatM));
          if (!schnapp || schnapp.bestand.mandanten.some(hatLaufendeKorrektur)) break;
          const mS = eigenerMandant(schnapp.bestand, s);
          if (!mS) break;
          const tarifS = await tarifZugriffListePruefen({ store, s, betrieb: mS, pruefungen: monatsabschlussTarifPruefungen, pfad: "/api/monatsabschluss", art: "schreiben", k: kM, wer });
          if (tarifS.blockiert) {
            const abw = await unterRaumsperre(s.bestand, async () => {
              if (!(await standUnveraendert(store, s.bestand, schnapp.stand, schnapp.epoche))) return WIEDERHOLEN;
              await protokoll("schreiben", kM, "abgewiesen", `Tarifzugriff ${tarifS.funktionsNr || "?"} (${tarifS.code || tarifS.status || "403"})`, wer);
              const fS = tarifAntwortAus(tarifS);
              return antwort(fS.koerper, fS.status);
            });
            if (abw !== WIEDERHOLEN) return abw;
            continue;
          }
          const rS = await rechnenM(mS);
          const teileS = "status" in rS ? null : abschlussTeile(schnapp.bestand, mS, rS.mandant, monatM);
          if (!("status" in rS) && !teileS) break;
          const aus = await unterRaumsperre(s.bestand, async () => {
            if ("status" in rS)
              return (await standUnveraendert(store, s.bestand, schnapp.stand, schnapp.epoche)) ? mitTarifHinweis(await absageM(rS), tarifS) : WIEDERHOLEN;
            const ergS = await teileSchreiben(store, s.bestand, teileS,
              { erwarteterStand: schnapp.stand, erwarteteEpoche: schnapp.epoche, durch: s.name || "Monatsabschluss", gelesen: schnapp });
            if (ergS.ok) return mitTarifHinweis(await erfolgM(rS, ergS), tarifS);
            return ergS.grund === "unbestimmt" ? RUECKFALL : WIEDERHOLEN;
          });
          if (aus === RUECKFALL) break;
          if (aus !== WIEDERHOLEN) return aus;
        }
      }
      return await unterRaumsperre(s.bestand, async () => {
        /* WP-48.7 (Stufe a, Schalter CENTRIC_ABSCHLUSS_SEGMENTWEISE, lib/abschluss-segmentweise.mjs): nur Kern und die Monate
           des Jahres bis zum Monat lesen, Kern + Scherbe des Monats schreiben. Sonst — und bei laufender Korrekturrevision
           in irgendeinem Betrieb des Raums — der volle Weg wie bisher. */
        let teilM = abschlussSegmentweiseAn() && ABSCHLUSS_SEGMENT_AKTIONEN.includes(aktionM) && monatM !== "ungültig"
          ? await bestandLesenAuswahlStreng(store, s.bestand, abschlussAuswahl(s, monatM)) : null;
        if (teilM && teilM.bestand.mandanten.some(hatLaufendeKorrektur)) teilM = null;
        /* Wird der ganze Bestand gelesen (jede Aktion ohne Teilweg), sagt der Server vorher ab, wenn er nicht in den Heap passt. */
        if (!teilM) await platzFuerGanzenStand(store, s.bestand).catch((e) => { throw Object.assign(e, aktionM === "korrektur-verwerfen" ? { beimVerwerfen: true } : {}); });
        /* merken: false — dieser Weg liest nicht ein zweites Mal; eine Kopie im Lesecache läge nur zusätzlich im Speicher. */
        let mitM = teilM || await bestandLesenStreng(store, s.bestand, { merken: false });
        if (!mitM) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        let mM = eigenerMandant(mitM.bestand, s);
        if (!mM) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        if (istExportAktionM) {
          const zugM = await vertragsZugriffSperre(store, s, mM.id, kM, wer, `monatsabschluss:${aktionM}`, antwort, { zweck: "export", rolle: wirksameRolle(s, mitM.bestand) });
          if (!zugM.erlaubt) return zugM.antwort;
        } else {
          const vzSperreM = await zahlungsverzugSchreibsperre(store, s, mM.id, kM, wer, `monatsabschluss:${aktionM}`, antwort, mitM.bestand);
          if (vzSperreM) return vzSperreM;
        }
        let tarifM = await tarifZugriffListePruefen({ store, s, betrieb: mM, pruefungen: monatsabschlussTarifPruefungen, pfad: "/api/monatsabschluss", art: "schreiben", k: kM, wer });
        if (tarifM.blockiert) {
          await protokoll("schreiben", kM, "abgewiesen", `Tarifzugriff ${tarifM.funktionsNr || "?"} (${tarifM.code || tarifM.status})`, wer);
          const fM = tarifAntwortAus(tarifM);
          return antwort(fM.koerper, fM.status);
        }
        let r = await rechnenM(mM);
        let teileM = teilM && !("status" in r) ? abschlussTeile(mitM.bestand, mM, r.mandant, monatM) : null;
        if (teilM && !("status" in r) && !teileM) {
          /* Die Rechnung hat außerhalb des Monats etwas verändert (darf nicht sein): Segmentweise ginge das verloren —
             fail-closed zurück auf den vollen Weg, neu gelesen und neu gerechnet. */
          teilM = null;
          await platzFuerGanzenStand(store, s.bestand);
          mitM = await bestandLesenStreng(store, s.bestand, { merken: false });
          if (!mitM) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
          mM = eigenerMandant(mitM.bestand, s);
          if (!mM) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
          tarifM = await tarifZugriffListePruefen({ store, s, betrieb: mM, pruefungen: monatsabschlussTarifPruefungen, pfad: "/api/monatsabschluss", art: "schreiben", k: kM, wer });
          if (tarifM.blockiert) {
            await protokoll("schreiben", kM, "abgewiesen", `Tarifzugriff ${tarifM.funktionsNr || "?"} (${tarifM.code || tarifM.status})`, wer);
            const fM = tarifAntwortAus(tarifM);
            return antwort(fM.koerper, fM.status);
          }
          r = await rechnenM(mM);
        }
        if ("status" in r) return mitTarifHinweis(await absageM(r), tarifM);
        const neuM = r.mandant, altM = mM;
        const ergM = teilM && teileM
          ? await teileSchreiben(store, s.bestand, teileM, { erwarteterStand: mitM.stand, erwarteteEpoche: teilM.epoche, durch: s.name || "Monatsabschluss", gelesen: mitM })
          : await bestandSchreiben(store, s.bestand,
            { ...mitM.bestand, mandanten: mitM.bestand.mandanten.map((x) => (x === altM ? neuM : x)) },
            { erwarteterStand: mitM.stand, durch: s.name || "Monatsabschluss" });
        if (!ergM.ok) {
          await protokoll("schreiben", kM, "konflikt", `Monatsabschluss ${aktionM} ${monatM}`, wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        return mitTarifHinweis(await erfolgM(r, ergM), tarifM);
      });
    }

    /* ------------------------- Zeiten bestätigen ----------------------
       Die Selbstauskunft „Zeiten bestätigen": für einen vergangenen Tag mit
       geplantem Dienst, an dem noch keine Zeit erfasst ist, „wie geplant"
       oder „abweichend". Bis Oktober 2026 lief das über das allgemeine
       Speichern, und eine unzulässige Angabe verschwand dort still — die
       Oberfläche zeigte den Tag trotzdem als bestätigt. Hier gibt es eine
       Antwort: 200 mit dem gespeicherten Eintrag oder 4xx mit dem Grund.
       Nur für die eigene Person; die Regeln stehen in zeiterfassung.mjs. */
    if (pfad === "zeit-bestaetigen" && req.method === "POST") {
      const kZ = kennung(req, s);
      if (schreibumfang(s.rolle) === SCHREIBEN_NEIN) {
        await protokoll("schreiben", kZ, "abgewiesen", `Zeit bestätigen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: absageText(s.rolle) }, 403);
      }
      const bZ = await bremse("schreiben", kZ);
      if (!bZ.frei) return zuVielAntwort(bZ.wartet);
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      const { datum, start = null, ende = null, grund = "", pause, zweiterAbschnitt } = rumpf || {};

      /* Lesen, Prüfen und Schreiben unter der Sperre des Raums, aus dem
         frisch gelesenen Stand (WP-02) — wie beim Stempeln: Eine
         gleichzeitige Änderung desselben Monats durch jemand anderen ist
         dann kein Konflikt mehr, sondern kommt einfach davor. „return
         await", nicht nur „return": Sonst ginge eine überschrittene
         Zeitgrenze am catch unten vorbei und endete nicht in einer 503. */
      return await unterRaumsperre(s.bestand, async () => {
        const mitZ = await bestandLesenStreng(store, s.bestand);
        if (!mitZ) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mZ = eigenerMandant(mitZ.bestand, s);
        if (!mZ) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const vzSperreZ = await zahlungsverzugSchreibsperre(store, s, mZ.id, kZ, wer, "zeit-bestaetigen", antwort, mitZ.bestand);
        if (vzSperreZ) return vzSperreZ;
        const personZ = (mZ.personen || []).find((x) => String(x.id) === String(s.person));
        if (!personZ) return antwort({ fehler: "Person nicht gefunden." }, 404);

        /* Monatsabschluss (WP-16): zuerst — ein abgeschlossener Monat nimmt keine Selbstauskunft an. */
        const sperreZ = abschlussSperre(mZ, String(datum ?? ""));
        if (sperreZ) {
          await protokoll("schreiben", kZ, "abgewiesen", `Zeit bestätigen: Monat abgeschlossen ${sperreZ.monat}`, wer);
          return antwort({ fehler: sperreZ.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreZ.monat }, 409);
        }
        /* Offene Korrekturrevision (WP-16c): keine Selbstauskunft, die still Ist ändert — erst nach der Korrektur. */
        if (korrekturOffen(mZ, String(datum ?? ""))) {
          await protokoll("schreiben", kZ, "abgewiesen", "Zeit bestätigen: Korrektur offen", wer);
          return antwort({ fehler: "Für diesen Monat läuft eine Korrektur nach dem Lohnexport. Zeiten bestätigt jetzt die Leitung.", code: "KORREKTUR_OFFEN" }, 409);
        }
        /* WP-15: Die Selbstauskunft ist ein ANTRAG (lib/selbstauskunft.mjs): Abweichung und Stempelabgleich
           rechnet der Server; Ist wird sie erst durch die Freigabe (POST /api/selbstauskunft-entscheiden). */
        /* W193 Nacharbeit (Lücke 4, nur mit Schalter): Selbstauskunft in eigener Sache ohne andere entscheidende Person —
           Klärungsfall mit Frist wie ein Korrekturantrag (Prüffall statt Sackgasse); zur Bestätigung durch den Betreiber. */
        const fristZ = klaerungsfristAn() && /^\d{4}-\d{2}-\d{2}$/.test(String(datum ?? ""))
          && (await klaerungNoetig(store, mZ, personZ.id, heuteBerlin(), s.bestand)) ? klaerungFristMonat(String(datum)) : null;
        const rZ = selbstauskunftStellen(mZ, personZ, { personId: personZ.id, name: s.name || null, rolle: s.rolle }, String(datum),
          { start, ende, grund, ...(pause === undefined || pause === null || pause === "" ? {} : { pause }),
            ...(zweiterAbschnitt === undefined ? {} : { zweiterAbschnitt }) },
          new Date(), `sa-${randomBytes(6).toString("hex")}`, heuteBerlin(), fristZ ? { selbstKlaerung: true, klaerungBis: fristZ } : {});
        if ("status" in rZ) {
          await protokoll("schreiben", kZ, "abgewiesen", `Zeit bestätigen: ${rZ.art ? rZ.art : rZ.status === 409 ? "schon erfasst" : spurGrund(rZ.grund)}`, { ...wer, tag: datum });
          return antwort({ fehler: rZ.grund, ...(rZ.art ? { code: rZ.art } : {}) }, rZ.status);
        }
        const ergZ = await bestandSchreiben(store, s.bestand,
          { ...mitZ.bestand, mandanten: mitZ.bestand.mandanten.map((x) => (x === mZ ? rZ.mandant : x)) },
          { erwarteterStand: mitZ.stand, durch: s.name || "Selbstauskunft" });
        if (!ergZ.ok) {
          await protokoll("schreiben", kZ, "konflikt", `Zeit bestätigen`, { ...wer, tag: datum });
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* Spur ohne Zeiten und ohne Abweichungsangaben (Betreiber liest sie, WP-14b M1). */
        await protokoll("schreiben", kZ, "erfolg", `Selbstauskunft Zeiten`, { ...wer, tag: datum });
        return antwort({ ok: true, datum, antrag: rZ.antrag, eintrag: rZ.eintrag, etag: ergZ.stand || null,
          ...(fristZ ? { hinweis: KLAERUNGSFRIST_HINWEIS_ANTRAG(fristZ) } : {}) });
      });
    }

    /* GD2-Altbestand: freigegebene „abweichend“-Angaben ohne zweiten Abschnitt. Nur lesend; dieselben Rechte wie die
       Stempelkorrektur (staff.edit), nur der eigene Betrieb der Sitzung. Korrigiert wird über die vorhandenen Wege. */
    if (pfad === "zweiter-abschnitt-offen" && req.method === "GET") {
      const kN = kennung(req, s);
      if (schreibumfang(s.rolle) === SCHREIBEN_NEIN || !darf(s.rolle, "staff.edit") || s.rolle === "betreiber") {
        await protokoll("lesen", kN, "abgewiesen", `Zweiter Abschnitt offen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Berechtigung.", text: "Diese Liste sehen Leitung und Planung." }, 403);
      }
      const bN = await bremse("bestandlesen", kN);
      if (!bN.frei) return zuVielAntwort(bN.wartet);
      const mitN = await bestandLesenStreng(store, s.bestand);
      const mN = mitN ? eigenerMandant(mitN.bestand, s) : null;
      if (mN && mN.id !== undefined && mN.id !== null) {
        const zugN = await vertragsZugriffSperre(store, s, mN.id, kN, wer, "zweiter-abschnitt-offen", antwort, { zweck: "lesen" });
        if (!zugN.erlaubt) return zugN.antwort;
      }
      return antwort({ faelle: mN ? zweiterAbschnittNachzuholen(mN) : [] });
    }

    /* ------------- Selbstauskunft entscheiden (WP-15) -------------
       Leitung und Planung (staff.edit) geben frei oder lehnen ab; die Person zieht
       zurück. Freigabe = Ist (mit Regelhinweisen), nie die eigene, nie durch die
       Schichtverantwortung oder den Betriebsrat. */
    if (pfad === "selbstauskunft-entscheiden" && req.method === "POST") {
      const kS = kennung(req, s);
      const entscheidungS = rumpf && rumpf.entscheidung;
      if (entscheidungS !== "zurueckgezogen" && (schreibumfang(s.rolle) === SCHREIBEN_NEIN || !darf(s.rolle, "staff.edit"))) {
        await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Selbstauskünfte entscheiden Leitung und Planung." }, 403);
      }
      if (entscheidungS === "zurueckgezogen" && schreibumfang(s.rolle) === SCHREIBEN_NEIN) {
        await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft zurückziehen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: absageText(s.rolle) }, 403);
      }
      const bS = await bremse("schreiben", kS);
      if (!bS.frei) return zuVielAntwort(bS.wartet);
      if (s.person === null || s.person === undefined)
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      /* B-3 Nachtrag (Opus-Nachprüfung W57): Vier-Augen-Entscheidung nur personengebunden — nicht aus einer
         Platzhaltersitzung (gemeinsamer Selbststart-Code). Das eigene Zurückziehen bleibt. */
      if (s.platzhalter === true && entscheidungS !== "zurueckgezogen") {
        await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden: Platzhalterzugang · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", code: PLATZHALTER_CODE, text: PLATZHALTER_TEXT }, 403);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitS = await bestandLesenStreng(store, s.bestand);
        if (!mitS) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mS = eigenerMandant(mitS.bestand, s);
        if (!mS) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugS = await vertragsZugriffSperre(store, s, mS.id, kS, wer, "selbstauskunft-entscheiden", antwort, { zweck: "schreiben", rolle: wirksameRolle(s, mitS.bestand) });
        if (!zugS.erlaubt) return zugS.antwort;
        const sperreS = abschlussSperre(mS, String((rumpf && rumpf.datum) || ""));
        if (sperreS) {
          await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden: Monat abgeschlossen ${sperreS.monat}`, wer);
          return antwort({ fehler: sperreS.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreS.monat }, 409);
        }
        /* W78 F4 Nacharbeit (Opus 1): wie beim Korrekturantrag — die Selbstauskunft von Leitung/Planung genehmigt nur, wer alt genug ist. */
        const neuS = entscheidungS !== "genehmigt" || gleicheIdentitaet(mS, s.person ?? null, rumpf && rumpf.personId) ? null
          : await entscheidendeNeu(store, mS, s, s0, rumpf && rumpf.personId, heuteBerlin());
        if (neuS) {
          await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden: ${ENTSCHEIDENDE_NEU}`, wer);
          return antwort({ fehler: neuS.grund, code: neuS.code }, neuS.status);
        }
        /* W193 Nacharbeit (Lücke 4, nur mit Schalter): nach Ende der Klärungsfrist wie beim Korrekturantrag nur der
           nachträgliche Klärungsweg mit Begründung; Zurückziehen bleibt; kein Zeitablauf entscheidet. */
        let nachklaerungS = null;
        if (klaerungsfristAn() && entscheidungS !== "zurueckgezogen") {
          const eS = (mS.erfassung || {})[`${rumpf && rumpf.personId}|${rumpf && rumpf.datum}`];
          const saS = eS && typeof eS === "object" && eS.selbstauskunft && eS.selbstauskunft.id === (rumpf && rumpf.antragId) ? eS.selbstauskunft : null;
          const fS = saS ? klaerungsfristStand(mS, saS, String(rumpf.datum)) : null;
          if (fS && fS.abgelaufen) {
            const nk = rumpf && typeof rumpf.nachklaerung === "string" ? rumpf.nachklaerung.trim() : "";
            if (!nk) {
              await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden: ${KLAERUNGSFRIST_ABGELAUFEN}`, wer);
              return antwort({ fehler: `Die Klärungsfrist dieser Selbstauskunft ist abgelaufen (Abschluss von ${fS.bis}). Entscheiden lässt sie sich nur noch `
                + "über den nachträglichen Klärungsweg mit Begründung.", code: KLAERUNGSFRIST_ABGELAUFEN }, 409);
            }
            if (nk.length < NACHKLAERUNG_GRUND.min || nk.length > NACHKLAERUNG_GRUND.max) {
              await protokoll("schreiben", kS, "abgewiesen", "Selbstauskunft entscheiden: Nachklärung ohne Begründung", wer);
              return antwort({ fehler: `Die nachträgliche Klärung braucht eine Begründung (${NACHKLAERUNG_GRUND.min}–${NACHKLAERUNG_GRUND.max} Zeichen).` }, 422);
            }
            nachklaerungS = { grund: nk };
          }
        }
        /* W67 (zweite Opus-Nachprüfung R9): Vier-Augen auch gegen eine Zweitidentität (gleiche Personalnummer). */
        const r = selbstauskunftEntscheiden(mS, rumpf || {}, { personId: s.person, name: s.name || null, rolle: s.rolle }, new Date(),
          { gleicheIdentitaet: gleicheIdentitaet(mS, s.person ?? null, rumpf && rumpf.personId), ...(nachklaerungS ? { nachklaerung: nachklaerungS } : {}) });
        if ("status" in r) {
          await protokoll("schreiben", kS, "abgewiesen", `Selbstauskunft entscheiden: ${spurGrund(r.grund)}`, wer);
          return antwort({ fehler: r.grund, ...(r.art ? { code: r.art } : {}) }, r.status);
        }
        const ergS = await bestandSchreiben(store, s.bestand,
          { ...mitS.bestand, mandanten: mitS.bestand.mandanten.map((x) => (x === mS ? r.mandant : x)) },
          { erwarteterStand: mitS.stand, durch: s.name || "Selbstauskunft" });
        if (!ergS.ok) {
          await protokoll("schreiben", kS, "konflikt", "Selbstauskunft entscheiden", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        /* Wie beim Korrekturantrag (WP-14b M1): keine Person, kein Tag, keine Zeiten, keine Hinweiskennungen. */
        await protokoll("schreiben", kS, "erfolg", `Selbstauskunft ${r.antrag.id}: ${r.antrag.status}${nachklaerungS ? " · nachträgliche Klärung" : ""}${spurHinweise(r.hinweise)}`, wer);
        return antwort({ ok: true, antrag: r.antrag, eintrag: r.eintrag, hinweise: r.hinweise || [], etag: ergS.stand || null });
      });
    }

    /* ------ Änderungsprotokoll der Schichtverantwortung archivieren (WP-19.4 E7 b) ------
       Betreiberentscheidung 2026-11-26 (WP19-MODULPLAN.md 17.1, A1–A12): nur die Leitung, frisch angemeldet, nur der eigene Betrieb
       und nur bei wirkendem Modul. Voraussetzung ist ihr Export (aus ihrer Sicht): Anzahl, Bytes und Prüfsumme müssen zu den ältesten
       Einträgen dieser Art im frisch gelesenen Stand passen — sonst 409, nichts entfernt. Entfernen und Vermerk in EINEM Schreiben
       mit erwartetem Stand unter der Raumsperre (fail-closed). Der volle Weg leert das Protokoll weiterhin nicht.
       Sperre (ARCHIV_ENTFERNEN_FREIGEGEBEN, Ablauf E8/E10/E11 offen): ohne `=== true` nach Rolle, Frische und Bremse 423
       `archiv-entfernen-nicht-freigegeben` — vor jedem Lesen und Schreiben des Bestands; Spur ohne Personendaten. */
    /* ------ Einzelrecht „Lohnfreigabe“ (S7, W52; Entscheidung 04.12.2026 09:00 Nr. 1) ------
       Nur mit CENTRIC_LOHN_FREIGABE_PERSON (sonst 404). Vergeben und entziehen nur die Leitung (org.edit) als erkennbare
       Person mit bestandenem zweitem Faktor, frisch angemeldet, keine Demo; einzeln je Person (lib/lohnfreigabe-person.mjs).
       Unter der Raumsperre am frischen Stand, ein Schreibvorgang; Verlauf am Betrieb, Spur nur mit Kennungen. */
    /* ------ W81 F9 [S]: Berichtigung nach Art. 16 DSGVO als Nachtrag (Betreiberentscheidung 04.12.2026 15:00 F9) ------
       Dunkel hinter CENTRIC_BERICHTIGUNG_NACHTRAG (sonst 404). Nur die Leitung (org.edit) persönlich, im eigenen Raum und Betrieb,
       mit eingerichtetem zweitem Faktor und frischem Code aus der App in derselben Anfrage (ohne Faktor: 403 „einrichten“). Der
       Betreiber liest nur — die Berichtigung ist Sache des Verantwortlichen. Gebremst je Person. Grund „art16“ und Aktenzeichen
       Pflicht. Nur für Daten eines ausgeschalteten Moduls; das Modul bleibt aus. Das Original bleibt byte-gleich, der Nachtrag
       wirkt beim Lesen (lib/modul-berichtigung.mjs). Protokolle ohne Werte und ohne Schlüssel. */
    if (pfad === "modul-berichtigung" && req.method === "POST") {
      if (!modulBerichtigungAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kM = kennung(req, s);
      if (s.rolle === "betreiber") {
        await protokoll("moduldaten", kM, "abgewiesen", "Berichtigung Art. 16 · Betreiber", wer);
        return antwort({ fehler: "Der Betreiber liest nur. Die Berichtigung nach Art. 16 DSGVO ist Sache des Verantwortlichen (Leitung des Betriebs).",
          text: absageText(s.rolle) }, 403);
      }
      /* W86 (Opus-Befund 3): nur die Leitung — nicht die Altrolle kunde, obwohl sie org.edit hat. */
      if (s.rolle !== "leitung" || !darf(s.rolle, "org.edit") || s.person === null || s.person === undefined || s.person === ""
        || s.demo === true || s.platzhalter === true || s.intelligence === true || s.nurSicherung) {
        await protokoll("moduldaten", kM, "abgewiesen", `Berichtigung Art. 16 · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Berichtigung nach Art. 16 DSGVO nimmt nur die Leitung persönlich vor.", text: absageText(s.rolle) }, 403);
      }
      const bM = await bremse("schreiben", kennungPerson(s));
      if (!bM.frei) return zuVielAntwort(bM.wartet);
      const { mandantId: zielM, zweifaktor: codeM, ...angabeM } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const formM = berichtigungFormFehler(angabeM);
      if (formM || Object.keys(angabeM).some((k) => !BERICHTIGUNG_ANGABEN.includes(k)))
        return antwort({ fehler: formM || "Angaben: mandantId, modul, feld, schluessel, wert, grund, aktenzeichen und ein frischer Code (zweifaktor)." }, 400);
      const faktorM = await berichtigungFaktorFrisch({ store, k: kM, sitzung: s0, code: codeM });
      if (faktorM.ok !== true) {
        await protokoll("moduldaten", kM, "abgewiesen", `Berichtigung Art. 16 · zweiter Faktor (${faktorM.grund})`, wer);
        if (faktorM.status === 429) return zuVielAntwort(faktorM.wartet);
        return antwort({ fehler: faktorM.fehler, ...(faktorM.zweifaktor ? { zweifaktor: faktorM.zweifaktor } : {}) }, faktorM.status);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitM = await bestandLesenStreng(store, s.bestand);
        if (!mitM) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mM = eigenerMandant(mitM.bestand, s);
        if (!mM) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugMb = await vertragsZugriffSperre(store, s, mM.id, kM, wer, "modul-berichtigung", antwort, { zweck: "schreiben" });
        if (!zugMb.erlaubt) return zugMb.antwort;
        /* Betriebsbindung: nur der Betrieb der Sitzung, ausdrücklich benannt. */
        if (typeof zielM !== "string" || zielM !== String(mM.id)) {
          await protokoll("moduldaten", kM, "abgewiesen", "Berichtigung Art. 16 · fremder Betrieb", wer);
          return antwort({ fehler: "Berichtigt wird nur im eigenen Betrieb." }, 403);
        }
        const rM = berichtigungAnwenden(mM, angabeM, { id: `mb-${randomBytes(8).toString("hex")}`, jetzt: new Date().toISOString(),
          von: s.person, dienstAm: dienstAmFach });
        if ("status" in rM) {
          await protokoll("moduldaten", kM, "abgewiesen", `Berichtigung Art. 16 · ${rM.code || rM.status}`, wer);
          return antwort({ fehler: rM.grund, ...(rM.code ? { code: rM.code } : {}) }, rM.status);
        }
        const ergM = await bestandSchreiben(store, s.bestand,
          { ...mitM.bestand, mandanten: mitM.bestand.mandanten.map((x) => (x === mM ? rM.mandant : x)) },
          { erwarteterStand: mitM.stand, durch: s.name || "Berichtigung Art. 16" });
        if (!ergM.ok) {
          await protokoll("moduldaten", kM, "konflikt", "Berichtigung Art. 16", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        await protokoll("moduldaten", kM, "erfolg", `Berichtigung Art. 16 als Nachtrag · Modul ${rM.eintrag.modul} · Feld ${rM.eintrag.feld}`
          + `${rM.eintrag.nachAbschluss ? " · nach Abschluss" : ""}`, wer);
        return antwort({ ok: true, etag: ergM.stand || null, berichtigung: { id: rM.eintrag.id, am: rM.eintrag.am,
          ...(rM.eintrag.nachAbschluss ? { nachAbschluss: true, monat: rM.eintrag.monat } : {}) } });
      });
    }

    if (pfad === "lohnfreigabe-recht" && req.method === "POST") {
      if (!lohnfreigabePersonAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kR = kennung(req, s);
      if (!abschlussRecht(s.rolle, "lohnexport") || s.person === null || s.person === undefined || s.person === ""
        || s.demo === true || s.platzhalter === true || s.intelligence === true || s.nurSicherung === true || s0.zweifaktor !== true) {
        await protokoll("lohnfreigabe", kR, "abgewiesen", `Lohnfreigaberecht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Recht zur Lohnfreigabe vergibt nur die Leitung persönlich (mit zweitem Faktor).", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bR = await bremse("schreiben", kR);
      if (!bR.frei) return zuVielAntwort(bR.wartet);
      await widerrufbuchLaden();
      return await unterRaumsperre(s.bestand, async () => {
        const mitR = await bestandLesenStreng(store, s.bestand);
        if (!mitR) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mR0 = eigenerMandant(mitR.bestand, s);
        if (!mR0) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugLR = await vertragsZugriffSperre(store, s, mR0.id, kR, wer, "lohnfreigabe-recht", antwort, { zweck: "schreiben", rolle: wirksameRolle(s, mitR.bestand) });
        if (!zugLR.erlaubt) return zugLR.antwort;
        const tarifLR = await tarifZugriffPruefen({
          store, s, betrieb: mR0, funktionsNr: "S6",
          modus: rumpf && rumpf.erteilen === false ? "entfernen" : "nutzen",
          pfad: "/api/lohnfreigabe-recht", art: "schreiben", k: kR, wer,
        });
        if (tarifLR.blockiert) {
          await protokoll("lohnfreigabe", kR, "abgewiesen", `Tarifzugriff S6 (${tarifLR.code || tarifLR.status})`, wer);
          const fLR = tarifAntwortAus(tarifLR);
          return antwort(fLR.koerper, fLR.status);
        }
        /* Nacharbeit 2 (Befund 2): Personen ohne Serverstempel bekommen ihn hier (gelten bis dahin als „jung“) — die Frist von
           30 Tagen beginnt mit diesem Schreibvorgang, auch wenn die Vergabe gleich abgewiesen wird. */
        const mR = lohnfreigabeAusGespeichert(mR0, mR0, { altStempeln: true });   // Altbestand ohne Stempel: ab jetzt
        const stempelNeu = JSON.stringify(mR.personen) !== JSON.stringify(mR0.personen);
        const ersetzt = (mNeu) => ({ ...mitR.bestand, mandanten: mitR.bestand.mandanten.map((x) => (x === mR0 ? mNeu : x)) });
        const absageR = async (r) => {
          if (stempelNeu) await bestandSchreiben(store, s.bestand, ersetzt(mR), { erwarteterStand: mitR.stand, durch: "Personenstempel" }).catch(() => null);
          await protokoll("lohnfreigabe", kR, "abgewiesen", `Lohnfreigaberecht: ${r.code || r.status}`, wer);
          return mitTarifHinweis(antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status), tarifLR);
        };
        const r = einzelrechtAendern(mR, rumpf, { personId: s.person }, new Date(), heuteBerlin());
        if ("status" in r) return absageR(r);
        /* Nacharbeit 2 (Befund 1): schon bei der Vergabe — die Person hat einen persönlichen Zugang (Code oder Konto), seit
           mindestens 30 Tagen an Betrieb und Person gebunden, mit einem ebenso lange eingerichteten zweiten Faktor. */
        if (r.ereignis.aktion === "erteilt"
          && !(await personHatAltenZugang(store, { raum: s.bestand, person: r.ereignis.person, mandantId: mR.id }, Date.now())))
          return absageR({ status: 409, code: "EINZELRECHT_ZUGANG",
            grund: `Das Recht zur Lohnfreigabe bekommt nur eine Person mit persönlichem Zugang und zweitem Faktor, beides seit mindestens ${MINDESTALTER_TAGE} Tagen an diesen Betrieb gebunden.` });
        /* W52-Review (Rücksicherung): der Entzug steht ZUERST im Widerrufbuch (Zustand) — scheitert das, ändert sich nichts. */
        if (r.widerruf) {
          try { await widerrufEintragen(r.widerruf); } catch {
            await protokoll("lohnfreigabe", kR, "fehler", "Lohnfreigaberecht: Widerrufbuch nicht schreibbar", wer);
            return antwort({ fehler: "Der Entzug ließ sich nicht dauerhaft vermerken. Nichts geändert — bitte den Betreiber verständigen." }, 503);
          }
        }
        /* W52-Review (d): Meldung an alle Leitungen und die betroffene Person, nur in der App. */
        const mNeuR = { ...r.mandant, nachrichten: [...(Array.isArray(r.mandant.nachrichten) ? r.mandant.nachrichten : []),
          ...rechtMeldungen(r.mandant, r.ereignis, heuteBerlin())] };
        const ergR = await bestandSchreiben(store, s.bestand, ersetzt(mNeuR),
          { erwarteterStand: mitR.stand, durch: s.name || "Lohnfreigaberecht" });
        if (!ergR.ok) {
          await protokoll("lohnfreigabe", kR, "konflikt", "Lohnfreigaberecht", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        /* Spur der Art „lohnfreigabe“: in der Betriebslage des Betreibers als eigener Hinweis (lage.mjs), ohne Personenkennung. */
        /* Nacharbeit 2 (Befund 5, WP-14b M1): keine Personenkennung in der Spur — nur Vorgang und Betrieb. */
        /* W59: die wartende Vergabe nennt der Betreiberlage ihre zufällige Kennung (keine Personenkennung) — sie ist der Bezug
           der Betreiberfreigabe. */
        await protokoll("lohnfreigabe", kR, "erfolg", `Lohnfreigaberecht ${r.ereignis.aktion} · Betrieb ${mR.id}${r.ereignis.betreiberFreigabe === "ausstehend"
          ? ` · wartet auf Betreiberfreigabe ${r.ereignis.kennung}` : ""}`, wer);
        return mitTarifHinweis(antwort({ ok: true, ereignis: r.ereignis, etag: ergR.stand || null,
          ...(r.ereignis.betreiberFreigabe === "ausstehend" ? { hinweis: "Wartet auf Betreiberfreigabe." } : {}) }), tarifLR);
      });
    }

    /* ------ W210 (N-07 a): geschütztes Regelregister der Aufbewahrungsregeln (lib/regelregister.mjs) ------
       Nur mit CENTRIC_REGELREGISTER_SCHREIBEN (sonst 404). Nur der Betreiber (keine Demo) mit zweitem Faktor in der Sitzung, frisch
       angemeldet. GET /api/regelregister: Ansicht (je Regel Tafelstand, wirksame und geplante Fassung, Historie). POST
       /api/regelregister-aendern: aktion „vorschau“ (Auswirkungsvorschau über alle Räume, nur Zahlen, schreibt nichts) und „aendern“
       (beide mit frischem Code derselben Anfrage, zuerst die Angaben, bei aendern der Vorschau-Hash; Pflichtbegründung, Rechtsgrundlage, Karenz).
       Das Register wirkt NICHT auf den Löschlauf (Tafel unverändert; LOESCHWIRKUNG_FREIGEGEBEN aus). Ein beschädigtes Register oder ein
       nicht lesbarer Raum: 503, nichts geschrieben. Das Serverprotokoll nennt Regel und Fassung, nie den Begründungstext. */
    if ((pfad === "regelregister" && req.method === "GET") || (pfad === "regelregister-aendern" && req.method === "POST")) {
      if (!regelregisterSchreibenAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kR = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("schreiben", kR, "abgewiesen", `Regelregister · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Regelregister bearbeitet nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (qaBetreiberRaum(s)) {
        await protokoll("schreiben", kR, "abgewiesen", "QA-Raum-Bindung: Regelregister verweigert", wer);
        return antwort({ fehler: "Globales Regelregister ist für raumgebundene QA-Betreibersitzungen gesperrt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bR = await bremse(pfad === "regelregister" ? "bestandlesen" : "schreiben", kR);
      if (!bR.frei) return zuVielAntwort(bR.wartet);
      const heuteR = heuteBerlin();
      /* FB4-04: Bei gesetztem CENTRIC_ZUSTAND immer mit externem Hash-Anker lesen und schreiben (ohne CENTRIC_ZUSTAND
         bleibt registerAnkerPfad null und damit rückwärtskompatibel). Erstschreibungen legen den Anker sofort an; ein
         gelöschter Anker bei nicht-leerem Register führt fail-closed zu 503. */
      const ankerOptR = { mitAnker: true };
      const registerR = await registerLesen(store, ankerOptR);
      if (!registerR.ok) {
        await protokoll("schreiben", kR, "fehler", `Regelregister: nicht lesbar oder beschädigt (${registerR.grund})`, wer);
        return antwort({ fehler: "Das Regelregister ist nicht unversehrt. Nichts geändert.", code: "REGISTER_UNGUELTIG" }, 503);
      }
      if (pfad === "regelregister") {
        return antwort({ regeln: registerAnsicht(registerR.register, LOESCHREGELN, heuteR), historie: registerR.register.historie,
          loeschwirkung: { freigegeben: loeschwirkungFreigegeben() }, karenzTage: KARENZ_TAGE });
      }
      const { aktion: aktionR, antrag: antragR, vorschauHash: hashR, zweifaktor: codeR, ...restR } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (Object.keys(restR).length || (aktionR !== "vorschau" && aktionR !== "aendern"))
        return antwort({ fehler: "Angaben: aktion (vorschau oder aendern), antrag, bei aendern vorschauHash und ein frischer Code (zweifaktor)." }, 400);
      /* Erst die Angaben, dann der Code — eine Absage hier kostet keinen Code (wie W62). */
      const pruefR = antragPruefen(antragR, { register: registerR.register, regeln: LOESCHREGELN, heute: heuteR });
      if (pruefR.ok !== true) {
        await protokoll("schreiben", kR, "abgewiesen", `Regelregister ${aktionR}: ${pruefR.code}`, wer);
        return antwort({ fehler: pruefR.grund, code: pruefR.code }, pruefR.status);
      }
      if (aktionR === "aendern" && !(typeof hashR === "string" && /^[0-9a-f]{64}$/.test(hashR)))
        return antwort({ fehler: "Zuerst die Auswirkungsvorschau ansehen und ihren Hash mitschicken.", code: "VORSCHAU_FEHLT" }, 409);
      /* W210 Review G3: Auch die Vorschau liest alle Räume (nur Zahlen) und braucht deshalb den frischen Code derselben Anfrage —
         erst nach den Angaben, vor dem ersten Lesen eines Raums. */
      const faktorR = await betreiberFaktorFrisch({ store, k: kR, sitzung: s0, code: codeR });
      if (faktorR.antwort) return faktorR.antwort;
      if (faktorR.aktiv !== true) {
        await protokoll("schreiben", kR, "abgewiesen", `Regelregister ${aktionR}: kein zweiter Faktor eingerichtet`, wer);
        return antwort({ fehler: "Das Regelregister braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
      }
      /* Die Vorschau rechnet über alle Räume, nur lesend; ein nicht lesbarer Raum macht sie unvollständig (fail-closed). */
      const raeumeR = [];
      try {
        for (const b of (await store.list({ prefix: "kern:" })).blobs) {
          const raumR = b.key.slice("kern:".length);
          const gR = await bestandLesenStreng(store, raumR);
          if (!gR || !gR.bestand || !Array.isArray(gR.bestand.mandanten)) throw new Error("Raum nicht lesbar");
          raeumeR.push({ raum: raumR, mandanten: gR.bestand.mandanten });
        }
      } catch {
        await protokoll("schreiben", kR, "fehler", "Regelregister: ein Raum war für die Vorschau nicht lesbar", wer);
        return antwort({ fehler: "Nicht alle Räume sind lesbar; die Vorschau wäre unvollständig. Nichts geändert.", code: "RAUM_UNLESBAR" }, 503);
      }
      const sperrenR = sperrenFuerVorschau(raeumeR, pruefR.antrag.gueltigAb);
      const vorschauR = auswirkungsvorschau(raeumeR, pruefR.antrag, {
        regeln: LOESCHREGELN,
        ...(sperrenR instanceof Set ? { sperren: sperrenR } : {}),
        heute: heuteR,
      });
      if (aktionR === "vorschau") return antwort({ ok: true, antrag: pruefR.antrag, vorschau: vorschauR });
      if (hashR !== vorschauR.hash) {
        await protokoll("schreiben", kR, "abgewiesen", "Regelregister aendern: Vorschau nicht mehr aktuell", wer);
        return antwort({ fehler: "Die Auswirkungen haben sich seit der Vorschau geändert. Bitte neu ansehen.", code: "VORSCHAU_ABWEICHEND" }, 409);
      }
      return await unterRaumsperre("betreiber:regelregister", async () => {
        const nochR = await registerLesen(store, ankerOptR);
        if (!nochR.ok) return antwort({ fehler: "Das Regelregister ist nicht unversehrt. Nichts geändert.", code: "REGISTER_UNGUELTIG" }, 503);
        const ergR = aenderungAnwenden(nochR.register, pruefR.antrag, vorschauR,
          { regeln: LOESCHREGELN, heute: heuteR, durch: `betreiber-${betreiberZweifaktorId(String(s0.konto || "")).slice(0, 12)}` });
        if (ergR.ok !== true) {
          await protokoll("schreiben", kR, "abgewiesen", `Regelregister aendern: ${ergR.code}`, wer);
          return antwort({ fehler: ergR.grund, code: ergR.code }, ergR.status);
        }
        try { await registerSchreiben(store, ergR.register, ankerOptR); } catch {
          await protokoll("schreiben", kR, "fehler", "Regelregister aendern: nicht schreibbar", wer);
          return antwort({ fehler: "Das Register ließ sich nicht schreiben. Nichts geändert." }, 503);
        }
        await protokoll("schreiben", kR, "erfolg", `Regelregister · ${ergR.eintrag.regel} · Fassung ${ergR.version.nr} · gültig ab ${ergR.version.gueltigAb}`, wer);
        return antwort({ ok: true, version: ergR.version, eintrag: ergR.eintrag, loeschwirkung: { freigegeben: loeschwirkungFreigegeben() } });
      });
    }

    /* ------ Freigabeansicht der Betreiberfreigabe (W62, Nacharbeit W59 Nr. 1) ------
       Nur mit CENTRIC_LOHN_FREIGABE_PERSON (sonst 404). Nur der Betreiber, frisch angemeldet, mit eingerichtetem zweitem
       Faktor und frischem Code in derselben Anfrage (erst nach der Rumpfprüfung). Zeigt zu EINER wartenden Vergabe (Kennung
       lf-…) den Namen der Zielperson und ihre selbst bestätigten Kontakte (lib/lohnfreigabe-eigenkontakt.mjs) — nur hier,
       nicht in Lage oder Spur. Ohne Eigenkontakt: leere Liste und die Meldung, dass die Person zuerst einen eigenen
       bestätigten Kontakt hinterlegen muss (die Freigabe ist dann gesperrt). Nur lesend. */
    /* ------ Nr. 75: Vertragsannahme und Kündigungserklärung der Leitung (lib/vertragsannahme.mjs), dunkel ------
       Nur mit CENTRIC_VERTRAGSDATEN UND einer im Code freigegebenen Fassung (sonst 404). Nur die Leitung persönlich mit zweitem Faktor, nur für den eigenen Betrieb;
       jedes Schreiben frisch angemeldet. Kein Statuswechsel, kein Versand, keine Sperre. Die Spur nennt weder Betrieb noch Person. */
    if (pfad === "vertragsunterlagen" && (req.method === "GET" || req.method === "POST")) {
      if (!vertragsdatenAn() || !freigegebeneUnterlagen()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kU = kennung(req, s);
      if (s.rolle !== "leitung" || !darf(s.rolle, "org.edit") || s.person === null || s.person === undefined || s.demo === true || s.platzhalter === true
        || s.nurSicherung || s0.zweifaktor !== true) {
        await protokoll("schreiben", kU, "abgewiesen", `Vertragsunterlagen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Vertragsunterlagen bearbeitet nur die Leitung persönlich (mit zweitem Faktor).", text: absageText(s.rolle) }, 403);
      }
      const schreibtU = req.method === "POST";
      if (schreibtU && !frisch(s)) return neuAnmelden();
      const bU = await bremse(schreibtU ? "schreiben" : "bestandlesen", kU);
      if (!bU.frei) return zuVielAntwort(bU.wartet);
      const gU = await bestandLesenStreng(store, s.bestand).catch(() => null);
      const mU = gU && gU.bestand ? eigenerMandant(gU.bestand, s) : null;
      if (!mU) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugU = await vertragsZugriffSperre(store, s, mU.id, kU, wer, "vertragsunterlagen", antwort, {
        zweck: !schreibtU ? "lesen" : (rumpf?.aktion === "exportantrag" ? "export" : "schreiben"),
      });
      if (!zugU.erlaubt) return zugU.antwort;
      const betriebU = String(mU.id);
      const ankerOptU = { mitAnker: true };
      const unversehrtU = () => antwort({ fehler: "Die gespeicherten Vertragsunterlagen sind nicht lesbar. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
      const vertragInfoU = (kette, v) => {
        if (!v) return null;
        const heuteU = heuteBerlin();
        const jahrU = mU.preisgestaltung && mU.preisgestaltung.jahresvorauszahlung ? mU.preisgestaltung.jahresvorauszahlung.ab : null;
        const k = v.status === "aktiv" && v.vertragsbeginn ? kuendigungZum({ vertragsbeginn: v.vertragsbeginn, jahresAb: jahrU || null, zumMonatsende: monatsendeVereinbart(kette) }, heuteU) : null;
        const offen = offeneKuendigung(kette, v, heuteU);
        const ruecknahmeMoeglich = !!(offen && (v.status === "aktiv" || v.status === "gekuendigt")
          && (offen.wirksamZum === null || heuteU < offen.wirksamZum)
          && (typeof v.vertragsendeAm !== "string" || heuteU < v.vertragsendeAm));
        return {
          status: v.status,
          kuendigungMoeglich: v.status === "aktiv" && !offen,
          ruecknahmeMoeglich,
          kuendigungZum: k && k.ok ? k.wirksamZum : null,
          kuendigungGrund: k && !k.ok ? k.grund : null,
          offeneKuendigung: !!offen,
          offeneKuendigungZum: offen ? offen.wirksamZum : null,
        };
      };
      const ansichtU = async (kette, v = null) => ({ preisversion:vertragsPreisstand(mU,heuteBerlin().slice(0,7)), exportstand:await exportantragStand(store,v), freigegeben: freigegebeneUnterlagen(), historie: kette, hinweis: ANNAHME_HINWEIS, vertrag: vertragInfoU(kette, v) });
      if (!schreibtU) {
        const lU = await annahmeLesenVerankert(store, s.bestand, betriebU, ankerOptU);
        const vU = await vertragLesen(store, s.bestand, betriebU, { mitAnker: true });
        return lU.ok && vU.ok ? antwort(await ansichtU(lU.kette, vU.vertrag)) : unversehrtU();
      }
      if (rumpf?.aktion === "exportantrag") {
        return unterRaumsperre("betreiber:vertrag", async () => {
          const v = await vertragLesen(store,s.bestand,betriebU,ankerOptU);
          const l = await annahmeLesenVerankert(store,s.bestand,betriebU,ankerOptU);
          if (!v.ok || !l.ok) return unversehrtU();
          const a = await exportantragEinreichen(store,v.vertrag,rumpf.antrag,String(s.person));
          if (!a.ok) return antwort(a,409);
          return antwort({ok:true,...await ansichtU(l.kette,v.vertrag)});
        });
      }
      const { aktion: aktionU, preisversion:preisU, fassung: fassungU, dokumente: dokumenteU, vertretungsberechtigt: vertretungU, ...restU } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if ((aktionU !== "annehmen" && aktionU !== "kuendigen" && aktionU !== "kuendigungZuruecknehmen") || Object.keys(restU).length)
        return antwort({ fehler: "Angaben: aktion (annehmen, kuendigen oder kuendigungZuruecknehmen), vertretungsberechtigt, beim Annehmen fassung und dokumente." }, 400);
      return await unterRaumsperre("betreiber:vertrag", async () => {
        const lU = await annahmeLesenVerankert(store, s.bestand, betriebU, ankerOptU);
        const vU = await vertragLesen(store, s.bestand, betriebU, { mitAnker: true });
        if (!lU.ok || !vU.ok) return unversehrtU();
        /* 64-V4-A: fail-closed Wächter vor jedem Schreiben, sobald ein externer Annahme-Anker konfiguriert ist (CENTRIC_ZUSTAND).
           Erste Annahme ohne Ankerdatei bleibt erlaubt (erlaubtOhneDatei); jede Abweichung sperrt. */
        let ankerAktivU;
        try { ankerAktivU = Boolean(await annahmeAnkerPfad()); } catch { ankerAktivU = true; }
        if (ankerAktivU) {
          let wU;
          try { wU = await vertragsannahmeAnkerWaechter({ store, raum: s.bestand, mandantId: betriebU, erlaubtOhneDatei: true }); } catch { wU = { erlaubt: false, code: "ANKER_WAECHTER_FEHLER" }; }
          if (wU.erlaubt !== true) {
            await protokoll("schreiben", kU, "abgewiesen", `Vertragsunterlagen ${aktionU}: Anker ${wU.code}`, wer);
            return antwort({ fehler: "Der externe Vertragsannahme-Anker verweigert den Vorgang. Nichts geändert.", code: "ANKER_VERWEIGERT" }, 503);
          }
        }
        const amU = new Date().toISOString();
        const heuteU = heuteBerlin();
        const durchU = `leitung-${createHash("sha256").update(String(s.person)).digest("hex").slice(0, 12)}`;
        let rU;
        if (aktionU === "annehmen") rU = annehmen(lU.kette, { preisversion:preisU, person: String(s.person), am: amU, fassung: fassungU, dokumente: dokumenteU, vertretungsberechtigt: vertretungU });
        else if (aktionU === "kuendigen") {
          const jahrU = mU.preisgestaltung && mU.preisgestaltung.jahresvorauszahlung ? mU.preisgestaltung.jahresvorauszahlung.ab : null;
          rU = kuendigen(lU.kette, { person: String(s.person), am: amU, heute: heuteU, vertrag: vU.vertrag, jahresAb: jahrU || null, vertretungsberechtigt: vertretungU });
        } else {
          rU = kuendigungZuruecknehmen(lU.kette, { person: String(s.person), am: amU, heute: heuteU, vertrag: vU.vertrag, vertretungsberechtigt: vertretungU });
        }
        /* § 11: Idempotenter Vorwärts-Abgleich, falls ein früherer Versuch die Annahmekette geschrieben hat, aber vertragSchreiben abbrach. */
        if (rU.ok !== true && aktionU === "kuendigen" && rU.code === "SCHON_GEKUENDIGT" && vU.vertrag && vU.vertrag.status === "aktiv") {
          const syncAltU = vertragsstatusFuerErklaerung(vU.vertrag, lU.kette, { aktion: "kuendigen", am: amU, heute: heuteU, durch: durchU });
          if (syncAltU.ok === true && syncAltU.geaendert === true) {
            try { await vertragSchreiben(store, syncAltU.vertrag, ankerOptU); } catch {
              await protokoll("schreiben", kU, "fehler", "Vertragsunterlagen kuendigen: Vertragsstatus-Nachlauf fehlgeschlagen", wer);
              return antwort({ fehler: "Der Vertragsstatus ließ sich nicht synchronisieren. Bitte erneut versuchen." }, 503);
            }
            await protokoll("schreiben", kU, "erfolg", "Vertragsunterlagen kuendigen (Status nachsynchronisiert)", wer);
            return antwort({ ok: true, wiederholt: true, ...await ansichtU(lU.kette, syncAltU.vertrag) });
          }
        }
        if (rU.ok !== true && aktionU === "kuendigungZuruecknehmen" && rU.code === "KEINE_OFFENE_KUENDIGUNG" && vU.vertrag && vU.vertrag.status === "gekuendigt") {
          const letzterEintragU = [...lU.kette].reverse().find((e) => e && (e.art === "kuendigung" || e.art === "kuendigungZuruecknehmen"));
          if (letzterEintragU && letzterEintragU.art === "kuendigungZuruecknehmen") {
            const syncAltR = vertragsstatusFuerErklaerung(vU.vertrag, lU.kette, { aktion: "kuendigungZuruecknehmen", am: letzterEintragU.am, heute: heuteU, durch: durchU });
            if (syncAltR.ok === true && syncAltR.geaendert === true) {
              try { await vertragSchreiben(store, syncAltR.vertrag, ankerOptU); } catch {
                await protokoll("schreiben", kU, "fehler", "Vertragsunterlagen kuendigungZuruecknehmen: Vertragsstatus-Nachlauf fehlgeschlagen", wer);
                return antwort({ fehler: "Der Vertragsstatus ließ sich nicht synchronisieren. Bitte erneut versuchen." }, 503);
              }
              await protokoll("schreiben", kU, "erfolg", "Vertragsunterlagen kuendigungZuruecknehmen (Status nachsynchronisiert)", wer);
              return antwort({ ok: true, wiederholt: true, ...await ansichtU(lU.kette, syncAltR.vertrag) });
            }
          }
        }
        if (rU.ok !== true) {
          await protokoll("schreiben", kU, "abgewiesen", `Vertragsunterlagen ${aktionU}: ${rU.code}`, wer);
          return antwort({ fehler: rU.grund, code: rU.code }, rU.status);
        }
        if (aktionU === "annehmen" && preisU !== vertragsPreisstand(mU,heuteU.slice(0,7)))
          return antwort({fehler:"Die Preisfassung hat sich geändert. Bitte neu laden.",code:"PREISVERSION"},409);
        /* § 11: Statuswechsel vor jedem Schreiben trocken prüfen, damit keine Abweichung zwischen Annahmekette und Vertragsstatus entsteht. */
        const vSyncU = (aktionU === "kuendigen" || aktionU === "kuendigungZuruecknehmen") && vU.vertrag
          ? vertragsstatusFuerErklaerung(vU.vertrag, rU.kette, { aktion: aktionU, am: amU, heute: heuteU, durch: durchU })
          : { ok: true, geaendert: false, vertrag: vU.vertrag };
        if (vSyncU.ok !== true) {
          await protokoll("schreiben", kU, "abgewiesen", `Vertragsunterlagen ${aktionU}: Statusabgleich ${vSyncU.code}`, wer);
          return antwort({ fehler: vSyncU.grund, code: vSyncU.code }, vSyncU.status);
        }
        try { await annahmeSchreibenVerankert(store, s.bestand, betriebU, rU.kette, ankerOptU); } catch {
          await protokoll("schreiben", kU, "fehler", `Vertragsunterlagen ${aktionU}: nicht schreibbar`, wer);
          return antwort({ fehler: "Das ließ sich nicht speichern. Nichts geändert." }, 503);
        }
        if (vSyncU.geaendert === true) {
          try { await vertragSchreiben(store, vSyncU.vertrag, ankerOptU); } catch {
            await protokoll("schreiben", kU, "fehler", `Vertragsunterlagen ${aktionU}: Vertragsstatus nicht synchronisiert`, wer);
            return antwort({ fehler: "Die Erklärung wurde vermerkt, der Vertragsstatus ließ sich aber noch nicht synchronisieren. Bitte Vorgang erneut senden." }, 503);
          }
        }
        await protokoll("schreiben", kU, "erfolg", `Vertragsunterlagen ${aktionU}`, wer);
        return antwort({ ok: true, ...await ansichtU(rU.kette, vSyncU.vertrag) });
      });
    }

    /* ------ Nr. 67 / WP-I35: Selbstbuchung der Leitung (lib/selbstbuchung.mjs), dunkel ------
       Nur mit CENTRIC_VERTRAGSDATEN UND der Freigabe im Code (heute aus: 404). Nur die Leitung persönlich mit zweitem Faktor,
       eigener Betrieb mit laufendem Vertrag; Schreiben frisch angemeldet, unter der Raumsperre, nur zum angezeigten Gesamtpreis.
       Erst die Historie, dann der Betrieb; schlägt das fehl, wird die Historie zurückgesetzt. Kein Versand. */
    if (pfad === "selbstbuchung" && (req.method === "GET" || req.method === "POST")) {
      if (!vertragsdatenAn() || !selbstbuchungFreigegeben()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kS = kennung(req, s);
      if (s.rolle !== "leitung" || !darf(s.rolle, "org.edit") || s.person === null || s.person === undefined || s.demo === true || s.platzhalter === true
        || s.nurSicherung || s0.zweifaktor !== true) {
        await protokoll("schreiben", kS, "abgewiesen", `Selbstbuchung · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Buchen kann nur die Leitung persönlich (mit zweitem Faktor).", text: absageText(s.rolle) }, 403);
      }
      const schreibtS = req.method === "POST";
      if (schreibtS && !frisch(s)) return neuAnmelden();
      const bS = await bremse(schreibtS ? "schreiben" : "bestandlesen", kS);
      if (!bS.frei) return zuVielAntwort(bS.wartet);
      const { bereich: bereichS, zu: zuS, aktion: aktionS, anfrage: anfrageS, gesamtpreis: preisS, zugestimmt: jaS, kiDatenschutzZustimmung: kiDsS, idempotenzSchluessel: idemS, ...restS } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const idemOkS = idemS === undefined || (typeof idemS === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(idemS));
      const aktionOkS = aktionS === undefined
        || (bereichS === "paket" && (aktionS === "buchen" || aktionS === "abbestellen"))
        || ((bereichS === "tarif" || bereichS === "intelligence") && aktionS === "zuruecknehmen");
      if (schreibtS && (Object.keys(restS).length || !["tarif", "intelligence", "credits", "paket"].includes(bereichS)
        || !(zuS === undefined || zuS === null || (typeof zuS === "string" && zuS.length <= 40))
        || !aktionOkS
        || !idemOkS
        || ((bereichS === "tarif" || bereichS === "paket") && kiDsS !== undefined)))
        return antwort({ fehler: "Angaben: bereich (tarif, intelligence, credits, paket), zu, aktion, gesamtpreis, zugestimmt, idempotenzSchluessel, kiDatenschutzZustimmung (nur KI) oder anfrage." }, 400);
      return await unterRaumsperre(s.bestand, async () => {
        const gS = await bestandLesenStreng(store, s.bestand).catch(() => null);
        const mS = gS && gS.bestand ? eigenerMandant(gS.bestand, s) : null;
        if (!mS) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const betriebS = String(mS.id);
        const vS = await vertragLesen(store, s.bestand, betriebS, { mitAnker: true });
        const hS = await historieLesen(store, s.bestand, betriebS);
        if (!vS.ok || !hS.ok) return antwort({ fehler: "Die gespeicherten Vertragsdaten sind nicht lesbar. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
        const abS = abrechnungPruefen(vS.vertrag);
        if (!abS.ok) return antwort({ fehler: abS.grund, code: abS.code }, abS.status);
        if (mS.status !== "aktiv")
          return antwort({ fehler: "Für diesen Betrieb ist kein laufender Vertrag erfasst.", code: "KEIN_LAUFENDER_VERTRAG" }, 409);
        await preisCacheAusStoreLaden(store);
        let kundenOverrideS = null;
        let ovFehlerS = false;
        try {
          const ovS = await kundenOverrideLesen(store, { raum: s.bestand, mandantId: betriebS, sitzung: { ...s, mandantId: betriebS } });
          if (ovS && ovS.ok === true) {
            kundenOverrideS = ovS.vertrag && ovS.vertrag.aktuell ? ovS.vertrag.aktuell : null;
          } else {
            ovFehlerS = true;
          }
        } catch {
          ovFehlerS = true;
        }
        if (ovFehlerS) {
          return antwort({ fehler: "Die gespeicherten Preisvereinbarungen sind nicht lesbar. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
        }
        const kontextS = { heute: heuteBerlin(), von: String(s.name || "Leitung").replace(/[<>]/g, "").slice(0, 200), tarifwechsel: tarifwechselAn(), kundenOverride: kundenOverrideS };
        const ansichtS = (m, kette) => ({ ...buchungsAngebot(m, kontextS),
          historie: kette.map(({ nr, art, am, zu, von, ab, aktivAb, preisAlt, preisNeu, kiDatenschutzZustimmung, upgradeDifferenz }) => ({
            nr, art, am, zu, von, ab, preisAlt, preisNeu,
            ...(aktivAb ? { aktivAb } : {}),
            ...(kiDatenschutzZustimmung ? { kiDatenschutzZustimmung } : {}),
            ...(upgradeDifferenz ? { upgradeDifferenz } : {}),
          })) });
        if (!schreibtS) return antwort(ansichtS(mS, hS.kette));
        const idemSigS = typeof idemS === "string"
          ? createHash("sha256").update(JSON.stringify({ bereich: bereichS, zu: zuS ?? null, aktion: aktionS ?? null, anfrage: anfrageS === true })).digest("hex").slice(0, 32)
          : undefined;
        if (typeof idemS === "string") {
          const vorhandenS = hS.kette.find((e) => e && e.idempotenzSchluessel === idemS);
          if (vorhandenS) {
            if (vorhandenS.idempotenzSignatur !== idemSigS) {
              return antwort({ fehler: "Der Idempotenzschlüssel wurde bereits für eine andere Buchung verwendet.", code: "IDEMPOTENZ_KONFLIKT" }, 409);
            }
            return antwort({
              ok: true,
              idempotent: true,
              ab: vorhandenS.ab,
              aktivAb: vorhandenS.aktivAb ?? null,
              ...(vorhandenS.upgradeDifferenz ? { upgradeDifferenz: vorhandenS.upgradeDifferenz } : {}),
              ...ansichtS(mS, hS.kette),
            });
          }
        }
        let annahmeKetteS = null;
        if (schreibtS && anfrageS !== true) {
          const lS = await annahmeLesenVerankert(store, s.bestand, betriebS, { mitAnker: true });
          if (!lS.ok)
            return antwort({ fehler: "Die gespeicherten Vertragsunterlagen sind nicht lesbar. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
          if (offeneKuendigung(lS.kette, vS.vertrag, kontextS.heute))
            return antwort({ fehler: "Es liegt eine offene Kündigung vor. Selbstbuchung ist nicht möglich.", code: "OFFENE_KUENDIGUNG" }, 409);
          if (typeof vS.vertrag.vertragsendeAm === "string" && kontextS.heute >= vS.vertrag.vertragsendeAm)
            return antwort({ fehler: "Der Vertrag ist beendet. Selbstbuchung ist nicht möglich.", code: "VERTRAG_BEENDET" }, 409);
          annahmeKetteS = lS.kette;
        }
        const kiDsPflichtS = bereichS === "intelligence" && zuS !== null && anfrageS !== true;
        const auftragS = {
          bereich: bereichS,
          zu: zuS,
          ...(aktionS === undefined ? {} : { aktion: aktionS }),
          ...(kiDsS === undefined || anfrageS === true ? {} : { kiDatenschutzZustimmung: kiDsS }),
        };
        const rS = buchungRechnen(mS, auftragS, kontextS);
        const eintragS = { am: new Date().toISOString(), person: String(s.person) };
        if (anfrageS === true) {
          if (rS.ok || !rS.sonderfall) return antwort({ fehler: "Dafür braucht es keine Anfrage beim Betreiber.", code: "KEINE_ANFRAGE" }, 409);
          if (hS.kette.some((e) => e.art === `anfrage-${bereichS}` && e.zu === (zuS ?? null) && e.am.slice(0, 7) === kontextS.heute.slice(0, 7)))
            return antwort({ fehler: "Die Anfrage ist schon vermerkt.", code: "SCHON_ANGEFRAGT" }, 409);
          const ketteS = historieAnhaengen(hS.kette, { ...eintragS, art: `anfrage-${bereichS}`, zu: zuS });
          await historieSchreiben(store, s.bestand, betriebS, ketteS);
          await protokoll("schreiben", kS, "erfolg", "Selbstbuchung: Anfrage", wer);
          return antwort({ ok: true, ...ansichtS(mS, ketteS) });
        }
        if (!rS.ok) {
          await protokoll("schreiben", kS, "abgewiesen", `Selbstbuchung: ${rS.code}`, wer);
          return antwort({ fehler: rS.grund, code: rS.code }, rS.status);
        }
        if (jaS !== true) return antwort({ fehler: "Ohne ausdrückliche Zustimmung wird nichts gebucht.", code: "ZUSTIMMUNG_FEHLT" }, 422);
        let kiDsWertS = undefined;
        if (kiDsPflichtS || (bereichS === "credits" && kiDsS !== undefined)) {
          const nKiS = normalisiereKiDatenschutzZustimmung(kiDsS, { heute: kontextS.heute, von: kontextS.von });
          if (!nKiS.ok) {
            await protokoll("schreiben", kS, "abgewiesen", "Selbstbuchung: KI_DATENSCHUTZ_ZUSTIMMUNG_FEHLT", wer);
            return antwort({ fehler: nKiS.grund, code: "KI_DATENSCHUTZ_ZUSTIMMUNG_FEHLT" }, 422);
          }
          kiDsWertS = nKiS.wert;
        }
        if (preisS !== rS.preisNeu)
          return antwort({ fehler: "Der Preis hat sich geändert. Bitte prüfe ihn neu. Nichts gebucht.", code: "PREIS_GEAENDERT" }, 409);
        const aktuell = freigegebeneUnterlagen();
        if (!aktuell || !annahmeKetteS || !annahmeKetteS.some((e) => e.art === "annahme" && e.fassung === aktuell.fassung
          && Array.isArray(e.dokumente) && e.dokumente.length === aktuell.dokumente.length
          && aktuell.dokumente.every((d, i) => e.dokumente[i]?.id === d.id && e.dokumente[i].sha256 === d.sha256))) {
          return antwort({ fehler: "Bitte zuerst die aktuellen Vertragsunterlagen prüfen und annehmen.", code: "ANNAHME_FEHLT" }, 409);
        }
        const ketteS = historieAnhaengen(hS.kette, {
          ...eintragS, art: bereichS, zu: rS.zu, von: rS.von, ab: rS.ab, aktivAb: rS.aktivAb, preisAlt: rS.preisAlt, preisNeu: rS.preisNeu,
          ...(kiDsWertS ? { kiDatenschutzZustimmung: kiDsWertS } : {}),
          ...(typeof idemS === "string" ? { idempotenzSchluessel: idemS, idempotenzSignatur: idemSigS } : {}),
          ...(rS.upgradeDifferenz ? { upgradeDifferenz: rS.upgradeDifferenz } : {}),
        });
        await historieSchreiben(store, s.bestand, betriebS, ketteS);
        const neuS = { ...mS, ...rS.felder };
        let schreibFehlerS = null;
        const ergS = await bestandSchreiben(store, s.bestand,
          { ...gS.bestand, mandanten: gS.bestand.mandanten.map((x) => (x === mS ? neuS : x)) },
          { erwarteterStand: gS.stand, durch: s.name || "Selbstbuchung" }).catch((e) => { schreibFehlerS = e; return { ok: false }; });
        if (!ergS.ok) {
          if (schreibFehlerS !== null) {
            /* Wurde das Schreibjournal (WAL) bereits angelegt oder ist es nicht prüfbar, darf die
               Buchungshistorie NICHT zurückgerollt werden: Der nächste Lese-/Schreibzugriff spielt
               das Journal vorwärts ein und schließt den Bestandseintrag ab (sonst Split-Brain:
               „Nichts gebucht“ + fehlender Prüfspur-Eintrag trotz wirksamer Buchung). */
            let journalOffenS = true;
            try {
              const jS = await store.get(journalSchluessel(s.bestand), { type: "json" });
              journalOffenS = jS !== null && jS !== undefined;
            } catch {
              journalOffenS = true;
            }
            if (journalOffenS) {
              const ursprungS = /** @type {any} */ (schreibFehlerS).name || "Error";
              console.error(`Selbstbuchung: Offenes Schreibjournal nach bestandSchreiben-Fehler (${s.bestand}, bereich=${bereichS}, ursprung=${ursprungS}) — Historie bewusst beibehalten.`);
              await protokoll("schreiben", kS, "fehler", "Selbstbuchung: Journal offen", wer);
              return antwort({ fehler: "Der Speichervorgang konnte nicht bestätigt werden. Bitte neu laden und den Buchungsstand prüfen.", code: "SPEICHER_UNKLAR" }, 503);
            }
          }
          try {
            await historieSchreiben(store, s.bestand, betriebS, hS.kette);
          } catch (rollbackFehlerS) {
            const ursprungS = schreibFehlerS ? (/** @type {any} */ (schreibFehlerS).name || "Error") : "stand-konflikt";
            const grundS = String(rollbackFehlerS && /** @type {any} */ (rollbackFehlerS).message || rollbackFehlerS).slice(0, 200);
            console.error(`Selbstbuchung: Kritischer Hashketten-Konflikt (${s.bestand}, bereich=${bereichS}, ursprung=${ursprungS}) — Historie-Rollback fehlgeschlagen: ${grundS}`);
          }
          await protokoll("schreiben", kS, "konflikt", "Selbstbuchung", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts gebucht. Bitte neu laden." }, 409);
        }
        if (bereichS === "tarif") {
          const syncS = {
            ausfuehrungsId: `selbstbuchung-${createHash("sha256").update(`${s.bestand}\n${betriebS}\n${ketteS.length}\n${rS.ab}\n${rS.von || ""}\n${rS.zu}\n${rS.aktivAb}`).digest("hex").slice(0, 24)}`,
            mandantId: betriebS,
            raum: s.bestand,
            vonTarif: rS.von || null,
            zuTarif: rS.zu,
            wirksamAb: rS.aktivAb || (/^\d{4}-\d{2}$/.test(rS.ab) ? `${rS.ab}-01` : rS.ab),
            vollzogenAm: eintragS.am,
            versionId: preisversionImMonat(neuS, rS.ab) || null,
            grund: rS.istRuecknahme ? "vormerkung_zurueckgenommen" : (rS.sofort ? "selbstbuchung_upgrade_sofort" : "selbstbuchung_tarifwechsel"),
            aktion: rS.sofort === true ? "tarifwechsel_vollzogen" : "tarifwechsel_zustimmung",
            ...(rS.upgradeDifferenz ? { upgradeDifferenz: rS.upgradeDifferenz } : {}),
          };
          const bhErgS = await tarifwechselBuchhaltungMetadatenSpeichern(store, syncS);
          if (!bhErgS.ok) {
            await protokoll("schreiben", kS, "fehler", `Selbstbuchung-Buchhaltung-Sync: ${bhErgS.grund || "fehler"} · Betrieb ${betriebS}`, wer);
          }
        }
        await protokoll("schreiben", kS, "erfolg", `Selbstbuchung ${bereichS}`, wer);
        return antwort({
          ok: true,
          ab: rS.ab,
          aktivAb: rS.aktivAb,
          ...(rS.istUpgrade ? { istUpgrade: true, sofort: true } : {}),
          ...(rS.istRuecknahme ? { istRuecknahme: true } : {}),
          ...(rS.upgradeDifferenz ? { upgradeDifferenz: rS.upgradeDifferenz } : {}),
          ...ansichtS(neuS, ketteS),
        });
      });
    }

    /* ------ W215 (N-07 c): Vertragsdaten je Kundenbetrieb in der Betreiberkonsole (lib/vertragsstatus.mjs) ------
       Nur mit CENTRIC_VERTRAGSDATEN (sonst 404). Nur der Betreiber mit zweitem Faktor, frisch angemeldet. Betreiberablage, nicht im
       Betriebsbestand. Lesen ohne Code; jedes Schreiben (anlegen, wechseln) erst nach den Angaben mit einem frischen Code derselben
       Anfrage, unter der Sperre, Pflichtvermerk beim Übergang, Historie als Hashkette. Das Vertragsende löst keine Löschung aus
       (folge()); die Frist S-9 bleibt eine rechtliche Prüfung. Die Spur nennt weder Raum noch Betrieb noch Vermerk. */
    if ((pfad === "vertraege" && req.method === "GET") || (pfad === "vertrag-aendern" && req.method === "POST")) {
      if (!vertragsdatenAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kV = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Vertragsdaten bearbeitet nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bV = await bremse(pfad === "vertraege" ? "bestandlesen" : "schreiben", kV);
      if (!bV.frei) return zuVielAntwort(bV.wartet);
      const qaRaumVer = qaBetreiberRaum(s);
      const heuteV = heuteBerlin();
      const ankerOptV = { mitAnker: true };
      const kennungV = (x) => { try { vertragSchluessel(x, "m"); return typeof x === "string"; } catch { return false; } };
      if (pfad === "vertraege") {
        const pV = new URL(req.url).searchParams;
        const raumV = pV.get("raum"), mandantV = pV.get("mandantId");
        if (raumV === null && mandantV === null) {
          const lV = await vertraegeAuflisten(store, ankerOptV);
          const vertraegeV = qaRaumVer ? lV.vertraege.filter((v) => v && v.raum === qaRaumVer) : lV.vertraege;
          return antwort({ vertraege: vertraegeV, unlesbar: qaRaumVer ? 0 : lV.unlesbar, folge: vertragFolge(null),
            unterauftraege: { ankuendigungen: unterauftragAnkuendigungen(UNTERAUFTRAG_ANKUENDIGUNGEN, heuteV), hinweis: UNTERAUFTRAG_HINWEIS } });
        }
        if (!kennungV(raumV) || !kennungV(mandantV)) return antwort({ fehler: "Angaben: raum und mandantId (Kennungen)." }, 400);
        if (qaRaumVer && raumV !== qaRaumVer) {
          await protokoll("schreiben", kV, "abgewiesen", "QA-Raum-Bindung: Vertragsdaten verweigert", wer);
          return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
        }
        const eV = await vertragLesen(store, raumV, mandantV, ankerOptV);
        if (!eV.ok) {
          await protokoll("schreiben", kV, "fehler", `Vertragsdaten: Datensatz nicht unversehrt (${eV.grund})`, wer);
          return antwort({ fehler: "Der Vertragsdatensatz ist nicht unversehrt.", code: "VERTRAG_UNGUELTIG" }, 503);
        }
        if (eV.vertrag === null) return antwort({ fehler: "Kein Vertragsdatensatz.", code: "KEIN_VERTRAG" }, 404);
        /* Nr. 65/66: nur Anzeige. Die Jahresvorauszahlung steht in der Preisgestaltung des Betriebs; ist er nicht lesbar, wird nichts gerechnet. */
        let laufzeit = null, preisankuendigung = null;
        const gL = await bestandLesenStreng(store, raumV).catch(() => null);
        /* Nr. 63 / S2-06: Stufen zu den kanonisch vereinheitlichten Rechnungen dieses Betriebs — nur Anzeige, ohne Beträge. */
        const abrKanV = await kanonischenAbrechnungZustandLaden(store, { nurRaum: raumV }).catch(() => null);
        const trackBFuerTermineV = abrKanV && abrKanV.ok && abrKanV.zustand && Array.isArray(abrKanV.zustand.rechnungen)
          ? abrKanV.zustand.rechnungen.filter((r) => (
              r && String(r.mandantId || "").trim() === mandantV
              && (!r.raum || String(r.raum).trim() === raumV)
              && r.istTestrechnung !== true
              && r.istEntwurf !== true
              && !(Array.isArray(abrKanV.zustand.korrekturBelege)
                && abrKanV.zustand.korrekturBelege.some((kb) => kb && kb.art === "storno" && String(kb.ursprungsRechnungId) === String(r.id)))
            ))
          : [];
        const kanonischeTermineQuelleV = kanonischerRechnungsausgangZusammenfuehren({
          bestandRechnungen: gL && gL.bestand && Array.isArray(gL.bestand.rechnungen) ? gL.bestand.rechnungen : [],
          trackBRechnungen: trackBFuerTermineV,
          mandanten: gL && gL.bestand && Array.isArray(gL.bestand.mandanten) ? gL.bestand.mandanten : [],
        });
        const aV = await annahmeLesenVerankert(store, raumV, mandantV, ankerOptV);
        const zahlung = zahlungsTermine(kanonischeTermineQuelleV, mandantV, heuteV);
        if (eV.vertrag.vertragsbeginn && eV.vertrag.status === "aktiv") {
          const mL = gL && gL.bestand && Array.isArray(gL.bestand.mandanten) ? gL.bestand.mandanten.find((x) => x && String(x.id) === mandantV) : null;
          if (mL) {
            const angabenL = { zumMonatsende: aV.ok && monatsendeVereinbart(aV.kette), vertragsbeginn: eV.vertrag.vertragsbeginn, jahresAb: (mL.preisgestaltung && mL.preisgestaltung.jahresvorauszahlung && mL.preisgestaltung.jahresvorauszahlung.ab) || null };
            const kL = aV.ok ? kuendigungZum(angabenL, heuteV) : null;
            laufzeit = { abschnitt: kL?.ok ? kL.abschnitt : laufzeitAm(angabenL, heuteV), kuendigung: kL, hinweis: LAUFZEIT_HINWEIS };
            preisankuendigung = preisankuendigungVorschau({ heute: heuteV, jahresAb: angabenL.jahresAb });   // Nr. 69: nur Anzeige
          }
        }
        /* Nr. 75: Zustimmungen und Kündigungserklärungen der Leitung, ohne Personenkennung; null = nicht lesbar. */
        const erklaerungen = aV.ok ? aV.kette.map((e) => ({ nr: e.nr, art: e.art, am: e.am, fassung: e.fassung, wirksamZum: e.wirksamZum })) : null;
        /* Nr. 67: Buchungen und offene Anfragen der Leitung (Sonderfall-Freigabe), ohne Personenkennung. */
        const hV = await historieLesen(store, raumV, mandantV);
        const buchungen = hV.ok ? hV.kette.map(({ nr, art, am, zu, ab, preisNeu }) => ({ nr, art, am, zu, ab, preisNeu })) : null;
        const zahlungsverzugStatus = await mandantVerzugLesen(store, mandantV, heuteV, { raum: raumV });
        const genehmigteTageV = genehmigteExportVerlaengerungTage(eV.vertrag);
        return antwort({
          exportstand: await exportantragStand(store,eV.vertrag),
          buchungen, vertrag: eV.vertrag, folge: vertragFolge(eV.vertrag), abrechnung: abrechnungPruefen(eV.vertrag),
          erklaerungen, laufzeit, preisankuendigung, zahlung, zahlungsverzugStatus,
          fristen: vertragsendeFristen(eV.vertrag.vertragsendeAm, heuteV, genehmigteTageV),
          kuendigungsVorgangId: kuendigungsVorgangId(eV.vertrag),
          genehmigteExportVerlaengerungTage: genehmigteTageV,
          mitnahmeTermine: mitnahmeTermine(eV.vertrag, genehmigteTageV),
          exportVerlaengerungZugriff: exportVerlaengerungZugriff(eV.vertrag, heuteV),
        });
      }
      const { aktion: aktionV, raum: raumV, mandantId: mandantV, zweifaktor: codeV, ...restV } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const ERLAUBT_JE_AKTION_V = Object.freeze({
        anlegen: ["kaufmaennischeRef", "kundenId", "vertragsId", "gruendungInVorbereitung", "startStatus", "pilotRichtlinie"],
        wechseln: ["nach", "am", "vertragsbeginn", "vertragsendeAm", "vermerk"],
        kennungen: ["kaufmaennischeRef", "kundenId", "vertragsId", "am", "vermerk"],
        gruendung: ["gruendungInVorbereitung", "am", "vermerk"],
        richtlinie: ["pilotRichtlinie", "am", "vermerk"],
        exportverlaengerung: ["tage", "grund", "vorgangId", "am", "vermerk"],
        vollausgabeFreigabe: ["betreiberRef", "bestaetigungsRef", "berechtigtePersonId", "primaerKanal", "bestaetigungsKanal", "bestaetigtAm", "gueltigBis"],
      });
      if (!Object.hasOwn(ERLAUBT_JE_AKTION_V, aktionV)
        || Object.keys(restV).some((k) => !ERLAUBT_JE_AKTION_V[aktionV].includes(k))
        || !kennungV(raumV) || !kennungV(mandantV))
        return antwort({ fehler: "Angaben: aktion (anlegen, wechseln, kennungen, gruendung, richtlinie, exportverlaengerung oder vollausgabeFreigabe), raum, mandantId, aktionsspezifische Felder und ein frischer Code (zweifaktor)." }, 400);
      if (qaRaumVer && raumV !== qaRaumVer) {
        await protokoll("schreiben", kV, "abgewiesen", "QA-Raum-Bindung: Vertragsänderung verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      if (aktionV === "vollausgabeFreigabe") {
        const jetztIsoVf = new Date().toISOString();
        const standardBisVf = new Date(Date.parse(jetztIsoVf) + VOLLAUSGABE_FREIGABE_STANDARD_MS).toISOString();
        const trockenVf = vollausgabeFreigabeValidieren({
          format: 1,
          raum: raumV,
          mandantId: mandantV,
          betreiberRef: restV.betreiberRef,
          bestaetigungsRef: restV.bestaetigungsRef,
          berechtigtePersonId: restV.berechtigtePersonId,
          primaerKanal: restV.primaerKanal,
          bestaetigungsKanal: restV.bestaetigungsKanal,
          bestaetigtAm: restV.bestaetigtAm,
          gueltigBis: restV.gueltigBis === undefined ? standardBisVf : restV.gueltigBis,
          freigegebenAm: jetztIsoVf,
          freigegebenDurch: "betreiber-vorab",
        });
        if (!trockenVf.ok) {
          await protokoll("schreiben", kV, "abgewiesen", `Vollausgabe-Freigabe: ${trockenVf.code}`, wer);
          return antwort({ fehler: trockenVf.grund, code: trockenVf.code }, trockenVf.status);
        }
        const faktorVf = await betreiberFaktorFrisch({ store, k: kV, sitzung: s0, code: codeV });
        if (faktorVf.antwort) return faktorVf.antwort;
        if (faktorVf.aktiv !== true) {
          await protokoll("schreiben", kV, "abgewiesen", "Vollausgabe-Freigabe: kein zweiter Faktor eingerichtet", wer);
          return antwort({ fehler: "Die Exportfreigabe braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
        }
        return await unterRaumsperre("betreiber:vertrag", async () => {
          const gespeichertVf = await vollausgabeFreigabeSchreiben(store, {
            raum: raumV,
            mandantId: mandantV,
            betreiberRef: restV.betreiberRef,
            bestaetigungsRef: restV.bestaetigungsRef,
            berechtigtePersonId: restV.berechtigtePersonId,
            primaerKanal: restV.primaerKanal,
            bestaetigungsKanal: restV.bestaetigungsKanal,
            bestaetigtAm: restV.bestaetigtAm,
            gueltigBis: restV.gueltigBis === undefined ? standardBisVf : restV.gueltigBis,
            freigegebenAm: jetztIsoVf,
            freigegebenDurch: `betreiber-${betreiberZweifaktorId(String(s0.konto || "")).slice(0, 12)}`,
          });
          if (!gespeichertVf.ok) {
            await protokoll("schreiben", kV, "abgewiesen", `Vollausgabe-Freigabe: ${gespeichertVf.code}`, wer);
            return antwort({ fehler: gespeichertVf.grund, code: gespeichertVf.code }, gespeichertVf.status);
          }
          await protokoll("schreiben", kV, "erfolg", `Vollausgabe-Freigabe · Betrieb ${mandantV} · Ref ${gespeichertVf.freigabe.betreiberRef}`, wer);
          return antwort({ ok: true, freigabe: gespeichertVf.freigabe });
        });
      }
      /* Erst die Angaben (trocken gerechnet), dann der Code — eine Absage hier kostet keinen Code (wie W62, W210). */
      const vorabV = await vertragLesen(store, raumV, mandantV, ankerOptV);
      if (!vorabV.ok) return antwort({ fehler: "Der Vertragsdatensatz ist nicht unversehrt. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
      const rechnenV = (alt, durch) => {
        if (aktionV === "anlegen") {
          return alt
            ? { ok: false, code: "VERTRAG_VORHANDEN", grund: "Für diesen Betrieb gibt es schon einen Vertragsdatensatz.", status: 409 }
            : vertragAnlegen({
              raum: raumV, mandantId: mandantV, heute: heuteV, durch,
              kaufmaennischeRef: restV.kaufmaennischeRef, kundenId: restV.kundenId, vertragsId: restV.vertragsId,
              gruendungInVorbereitung: restV.gruendungInVorbereitung, startStatus: restV.startStatus,
              ...(Object.hasOwn(restV, "pilotRichtlinie") ? { pilotRichtlinie: restV.pilotRichtlinie } : {}),
            });
        }
        if (!alt) return { ok: false, code: "KEIN_VERTRAG", grund: "Es gibt noch keinen Vertragsdatensatz; zuerst anlegen.", status: 404 };
        if (!(typeof restV.vermerk === "string" && restV.vermerk.trim()))
          return { ok: false, code: "VERMERK", grund: "Die Änderung verlangt einen Vermerk (5 bis 200 Zeichen, keine Personenangaben).", status: 422 };
        if (aktionV === "wechseln") {
          return statusWechseln(alt, { nach: restV.nach, am: restV.am, heute: heuteV, durch, vertragsbeginn: restV.vertragsbeginn, vertragsendeAm: restV.vertragsendeAm, vermerk: restV.vermerk });
        }
        if (aktionV === "kennungen") {
          return kennungenAktualisieren(alt, {
            ...(Object.hasOwn(restV, "kaufmaennischeRef") ? { kaufmaennischeRef: restV.kaufmaennischeRef } : {}),
            ...(Object.hasOwn(restV, "kundenId") ? { kundenId: restV.kundenId } : {}),
            ...(Object.hasOwn(restV, "vertragsId") ? { vertragsId: restV.vertragsId } : {}),
            am: restV.am === undefined ? heuteV : restV.am, heute: heuteV, durch, vermerk: restV.vermerk,
          });
        }
        if (aktionV === "richtlinie") {
          return pilotRichtlinieSetzen(alt, {
            pilotRichtlinie: restV.pilotRichtlinie,
            am: restV.am === undefined ? heuteV : restV.am,
            heute: heuteV,
            durch,
            vermerk: restV.vermerk,
          });
        }
        if (aktionV === "exportverlaengerung") {
          return exportVerlaengerungSetzen(alt, {
            tage: restV.tage,
            grund: restV.grund,
            ...(Object.hasOwn(restV, "vorgangId") ? { vorgangId: restV.vorgangId } : {}),
            am: restV.am === undefined ? heuteV : restV.am,
            heute: heuteV,
            durch,
            ...(Object.hasOwn(restV, "vermerk") ? { vermerk: restV.vermerk } : {}),
          });
        }
        return gruendungSetzen(alt, {
          gruendungInVorbereitung: restV.gruendungInVorbereitung,
          am: restV.am === undefined ? heuteV : restV.am, heute: heuteV, durch, vermerk: restV.vermerk,
        });
      };
      const pruefeEindeutigV = async (vertragV) => {
        if (aktionV !== "anlegen" && aktionV !== "kennungen") return { ok: true };
        const prKunde = (aktionV === "anlegen" || Object.hasOwn(restV, "kundenId")) ? (vertragV.kundenId ?? null) : null;
        const prVertrag = (aktionV === "anlegen" || Object.hasOwn(restV, "vertragsId")) ? (vertragV.vertragsId ?? null) : null;
        if (!prKunde && !prVertrag) return { ok: true };
        return vertragsKennungenPruefen(store, { raum: raumV, mandantId: mandantV, kundenId: prKunde, vertragsId: prVertrag }, ankerOptV);
      };
      const trockenV = rechnenV(vorabV.vertrag, "betreiber-vorab");
      if (trockenV.ok !== true) {
        await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten ${aktionV}: ${trockenV.code}`, wer);
        return antwort({ fehler: trockenV.grund, code: trockenV.code }, trockenV.status);
      }
      const eindeutigVorabV = await pruefeEindeutigV(trockenV.vertrag);
      if (eindeutigVorabV.ok !== true) {
        await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten ${aktionV}: ${eindeutigVorabV.code}`, wer);
        return antwort({ fehler: eindeutigVorabV.grund, code: eindeutigVorabV.code, ...(eindeutigVorabV.feld ? { feld: eindeutigVorabV.feld } : {}) }, eindeutigVorabV.status);
      }
      const faktorV = await betreiberFaktorFrisch({ store, k: kV, sitzung: s0, code: codeV });
      if (faktorV.antwort) return faktorV.antwort;
      if (faktorV.aktiv !== true) {
        await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten ${aktionV}: kein zweiter Faktor eingerichtet`, wer);
        return antwort({ fehler: "Die Vertragsdaten brauchen einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
      }
      /* Review W215 (G1): Ob Raum und Betrieb bestehen, wird erst nach dem gültigen frischen Code geprüft — ohne ihn unterscheidet keine
         Antwort zwischen vorhandenem und fehlendem Betrieb (die Liste GET /api/vertraege zeigt dem Betreiber ohnehin alle Verträge). */
      if (aktionV === "anlegen") {
        let gV;
        try { gV = await bestandLesenStreng(store, raumV); } catch {
          await protokoll("schreiben", kV, "fehler", "Vertragsdaten anlegen: Raum nicht lesbar", wer);
          return antwort({ fehler: "Der Raum ließ sich nicht prüfen. Nichts angelegt.", code: "RAUM_UNLESBAR" }, 503);
        }
        if (!gV || !gV.bestand || !Array.isArray(gV.bestand.mandanten) || !gV.bestand.mandanten.some((x) => x && String(x.id) === mandantV))
          return antwort({ fehler: "Raum oder Betrieb nicht gefunden.", code: "BETRIEB_FEHLT" }, 404);
      }
      return await unterRaumsperre("betreiber:vertrag", async () => {
        const nochV = await vertragLesen(store, raumV, mandantV, ankerOptV);
        if (!nochV.ok) return antwort({ fehler: "Der Vertragsdatensatz ist nicht unversehrt. Nichts geändert.", code: "VERTRAG_UNGUELTIG" }, 503);
        const ergV = rechnenV(nochV.vertrag, `betreiber-${betreiberZweifaktorId(String(s0.konto || "")).slice(0, 12)}`);
        if (ergV.ok !== true) {
          await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten ${aktionV}: ${ergV.code}`, wer);
          return antwort({ fehler: ergV.grund, code: ergV.code }, ergV.status);
        }
        const eindeutigV = await pruefeEindeutigV(ergV.vertrag);
        if (eindeutigV.ok !== true) {
          await protokoll("schreiben", kV, "abgewiesen", `Vertragsdaten ${aktionV}: ${eindeutigV.code}`, wer);
          return antwort({ fehler: eindeutigV.grund, code: eindeutigV.code, ...(eindeutigV.feld ? { feld: eindeutigV.feld } : {}) }, eindeutigV.status);
        }
        try { await vertragSchreiben(store, ergV.vertrag, ankerOptV); } catch {
          await protokoll("schreiben", kV, "fehler", `Vertragsdaten ${aktionV}: nicht schreibbar`, wer);
          return antwort({ fehler: "Der Vertragsdatensatz ließ sich nicht schreiben. Nichts geändert." }, 503);
        }
        if (aktionV === "wechseln" && (ergV.vertrag.status === "vertragsende" || ergV.vertrag.status === "abgeschlossen")) {
          try {
            const sperreV = await mandateBeiVertragsendeSperren(store, {
              raum: raumV,
              mandantId: mandantV,
              vertragsStatus: ergV.vertrag.status,
              grund: `Vertragsstatus ${ergV.vertrag.status}`,
              akteur: `betreiber-${betreiberZweifaktorId(String(s0.konto || "")).slice(0, 12)}`,
            });
            if (!sperreV || sperreV.ok !== true) {
              await protokoll("schreiben", kV, "fehler", "SEPA-Mandatssperre bei Vertragsende fehlgeschlagen", wer);
            }
          } catch {
            await protokoll("schreiben", kV, "fehler", "SEPA-Mandatssperre bei Vertragsende fehlgeschlagen", wer);
          }
        }
        const spurV = aktionV === "kennungen"
          ? `Vertragsdaten kennungen · Felder ${Array.isArray(ergV.geaendert) ? ergV.geaendert.join(",") : ""}`
          : aktionV === "gruendung"
            ? `Vertragsdaten gruendung · aktiv=${ergV.vertrag.gruendungInVorbereitung === true}`
            : aktionV === "richtlinie"
              ? "Vertragsdaten richtlinie · aktualisiert"
              : aktionV === "exportverlaengerung"
                ? `Vertragsdaten exportverlaengerung · tage=${ergV.exportVerlaengerung ? ergV.exportVerlaengerung.tage : 0}`
                : `Vertragsdaten ${aktionV} · Status ${ergV.vertrag.status}`;
        await protokoll("schreiben", kV, "erfolg", spurV, wer);
        const genehmigteTageErgV = genehmigteExportVerlaengerungTage(ergV.vertrag);
        return antwort({
          ok: true, vertrag: ergV.vertrag, folge: vertragFolge(ergV.vertrag), abrechnung: abrechnungPruefen(ergV.vertrag),
          fristen: vertragsendeFristen(ergV.vertrag.vertragsendeAm, heuteV, genehmigteTageErgV),
          kuendigungsVorgangId: kuendigungsVorgangId(ergV.vertrag),
          genehmigteExportVerlaengerungTage: genehmigteTageErgV,
          mitnahmeTermine: mitnahmeTermine(ergV.vertrag, genehmigteTageErgV),
          exportVerlaengerungZugriff: exportVerlaengerungZugriff(ergV.vertrag, heuteV),
        });
      });
    }

    /* ------ S-9-Persistenz: Löschfreigabe, Sperre und Löschbuch-Nachweis (lib/s9-ablage.mjs) ------
       Nur mit CENTRIC_VERTRAGSDATEN (sonst 404). Nur regulärer Betreiber mit zweitem Faktor, frisch angemeldet,
       ohne Demo/Sicherung/Intelligence/Platzhalter/Support. Vollständige Trockenprüfung VOR betreiberFaktorFrisch
       (eine Absage verbraucht keinen Code). Geordnete Sperren `betreiber:vertrag` -> `betreiber:s9`.
       Protokoll ohne Raum, Betrieb, Vermerk oder Personenangaben. */
    if ((pfad === "s9-genehmigung" && req.method === "POST") || (pfad === "s9-nachweis-erfassen" && req.method === "POST")) {
      if (!vertragsdatenAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kS9 = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("schreiben", kS9, "abgewiesen", `S-9 · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "S-9-Entscheidungen bearbeitet nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bS9 = await bremse("schreiben", kS9);
      if (!bS9.frei) return zuVielAntwort(bS9.wartet);
      const qaRaumS9 = qaBetreiberRaum(s);
      const ankerOptS9 = { mitAnker: true };
      const HEX64_S9 = /^[0-9a-f]{64}$/;
      const ID32_S9 = /^[0-9a-f]{32}$/;
      const VORGANG_S9 = /^k-[1-9]\d*-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/;
      const TAG_S9 = /^\d{4}-\d{2}-\d{2}$/;
      const kennungS9 = (x) => { try { vertragSchluessel(x, "m"); return typeof x === "string"; } catch { return false; } };
      const tagOkS9 = (t) => typeof t === "string" && TAG_S9.test(t)
        && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
        && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
      // eslint-disable-next-line no-control-regex -- Steuer-, C1-, Bidi- und BOM-Zeichen müssen gezielt abgewiesen werden
      const STEUER_S9 = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
      const vermerkOkS9 = (v) => typeof v === "string" && v.trim().length >= 5 && v.trim().length <= 200
        && !v.includes("@") && ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
        && !STEUER_S9.test(v);
      const hexGleichS9 = (a, b) => typeof a === "string" && typeof b === "string"
        && HEX64_S9.test(a) && HEX64_S9.test(b)
        && timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
      const istPlainObjS9 = (x) => {
        if (!x || typeof x !== "object" || Array.isArray(x)) return false;
        const proto = Object.getPrototypeOf(x);
        return proto === Object.prototype || proto === null;
      };
      const durchS9 = `betreiber-${betreiberZweifaktorId(String(s0.konto || "")).slice(0, 12)}`;
      const heuteS9 = betriebstag();

      const loeschbuchPruefenS9 = async () => {
        const buchAnker = await store.get(LOESCHBUCH_ANKER, { type: "json" });
        if (!istPlainObjS9(buchAnker) || !ID32_S9.test(buchAnker.id)) {
          return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch-Anker fehlt oder ist ungültig." };
        }
        const nachtrag = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" });
        if (nachtrag !== null && nachtrag !== undefined) {
          return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Offener Löschbuch-Nachtrag vorhanden." };
        }
        const lageVor = loeschbuchLage();
        if (Array.isArray(lageVor.ursachen) && (lageVor.ursachen.includes("buch") || lageVor.ursachen.includes("nachtrag"))) {
          return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch ist nicht prüfbar oder hat einen offenen Nachtrag." };
        }
        let buch;
        try { buch = await loeschbuchGeprueft(store, { lesend: true }); }
        catch { return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch ist nicht prüfbar." }; }
        const lageNach = loeschbuchLage();
        if (Array.isArray(lageNach.ursachen) && (lageNach.ursachen.includes("buch") || lageNach.ursachen.includes("nachtrag"))) {
          return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch ist nicht prüfbar oder hat einen offenen Nachtrag." };
        }
        if (!buch || !Array.isArray(buch.ids) || !buch.ids.includes(buchAnker.id) || !Array.isArray(buch.eintraege)) {
          return { ok: false, status: 503, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch passt nicht zum Anker." };
        }
        return { ok: true, buch };
      };

      const rumpfS9 = istPlainObjS9(rumpf) ? rumpf : {};
      if (pfad === "s9-genehmigung") {
        const { aktion: aktionS9, raum: raumS9, mandantId: mandantS9, vorgangId: vorgangIdS9, anker: ankerS9, zweifaktor: codeS9, ...restS9 } = rumpfS9;
        const ERLAUBT_S9 = Object.freeze({
          freigeben: ["zulaessigAm", "aufbewahrungGeprueft", "gesperrt", "vermerk", "antrag"],
          sperren: ["vermerk"],
        });
        if (!Object.hasOwn(ERLAUBT_S9, aktionS9)
          || Object.keys(restS9).some((k) => !ERLAUBT_S9[aktionS9].includes(k))
          || !kennungS9(raumS9) || !kennungS9(mandantS9)
          || typeof vorgangIdS9 !== "string" || !VORGANG_S9.test(vorgangIdS9)
          || typeof ankerS9 !== "string" || !HEX64_S9.test(ankerS9)) {
          return antwort({ fehler: "Angaben: aktion (freigeben oder sperren), raum, mandantId, vorgangId, anker, aktionsspezifische Felder und ein frischer Code (zweifaktor)." }, 400);
        }
        if (qaRaumS9 && raumS9 !== qaRaumS9) {
          await protokoll("schreiben", kS9, "abgewiesen", "QA-Raum-Bindung: S-9 verweigert", wer);
          return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
        }
        const serverBestaetigtAmS9 = new Date().toISOString();
        const vorabPruefenS9 = async () => {
          if (!vermerkOkS9(restS9.vermerk)) {
            return { ok: false, status: 422, code: "VERMERK", grund: "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Steuerzeichen." };
          }
          let zielS9;
          try { zielS9 = await s9AnkerPfad(ankerOptS9); }
          catch (e) { return { ok: false, status: 503, code: "S9_ANKER_UNGUELTIG", grund: /** @type {Error} */ (e).message }; }
          if (!zielS9) return { ok: false, status: 503, code: "S9_ANKER_NICHT_KONFIGURIERT", grund: "Externer S-9-Anker ist nicht konfiguriert." };
          const vrS9 = await vertragLesen(store, raumS9, mandantS9, ankerOptS9);
          if (!vrS9.ok) return { ok: false, status: 503, code: "VERTRAG_UNGUELTIG", grund: "Der Vertragsdatensatz ist nicht unversehrt." };
          if (!vrS9.vertrag) return { ok: false, status: 404, code: "KEIN_VERTRAG", grund: "Kein Vertragsdatensatz." };
          if (vrS9.verankert !== true) return { ok: false, status: 409, code: "VERTRAG_NICHT_VERANKERT", grund: "Der Vertragsdatensatz ist nicht extern verankert." };
          const vS9 = vrS9.vertrag;
          if (kuendigungsVorgangId(vS9) !== vorgangIdS9 || vS9.historie.at(-1)?.hash !== ankerS9) {
            return { ok: false, status: 409, code: "VORGANG_ODER_ANKER_ABWEICHUNG", grund: "Vorgangskennung oder Vertragsanker stimmt nicht mit dem aktuellen Vertragsstand überein." };
          }
          const s9Stand = await s9LesenVerankert(store, raumS9, mandantS9, ankerOptS9);
          if (!s9Stand.ok) return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: "Die S-9-Ablage ist nicht unversehrt." };
          if (s9Stand.ledger && s9Stand.ledger.eintraege.length > 0 && heuteS9 < s9Stand.ledger.eintraege.at(-1).am) {
            return { ok: false, status: 422, code: "DATUM", grund: "Datum liegt vor dem letzten S-9-Eintrag." };
          }
          if (aktionS9 === "sperren") {
            return { ok: true, v: vS9, antrag: null, kontakte: null };
          }
          if (restS9.aufbewahrungGeprueft !== true || restS9.gesperrt !== false) {
            return { ok: false, status: 422, code: "AUFBEWAHRUNG_ODER_SPERRE", grund: "Aufbewahrungsprüfung muss bestätigt und gesperrt muss false sein." };
          }
          if (!tagOkS9(restS9.zulaessigAm)) {
            return { ok: false, status: 422, code: "ZULAESSIG_AM_UNGUELTIG", grund: "Ungültiges zulässiges Löschdatum." };
          }
          if (!istPlainObjS9(restS9.antrag)) {
            return { ok: false, status: 422, code: "ANTRAG_UNGUELTIG", grund: "Löschantrag fehlt oder ist ungültig." };
          }
          if (datenschutzModus() !== "an" || !loeschbuchAn() || !erfassungAn()) {
            return { ok: false, status: 409, code: "LOESCHLAUF_INAKTIV", grund: "Datenschutzlauf oder Löschbuch-Erfassung ist nicht aktiv." };
          }
          const buchP = await loeschbuchPruefenS9();
          if (!buchP.ok) return buchP;
          const aS9 = await annahmeLesenVerankert(store, raumS9, mandantS9, ankerOptS9);
          if (!aS9.ok) return { ok: false, status: 503, code: "ANNAHME_UNGUELTIG", grund: "Die Vertragsannahme ist nicht unversehrt." };
          if (aS9.verankert !== true) return { ok: false, status: 409, code: "ANNAHME_NICHT_VERANKERT", grund: "Die Vertragsannahme ist nicht extern verankert." };
          const planS9 = mitnahmeTermine(vS9, genehmigteExportVerlaengerungTage(vS9));
          if (!planS9 || restS9.zulaessigAm < planS9.loeschziel || restS9.zulaessigAm <= planS9.exportEnde) {
            return { ok: false, status: 422, code: "ZULAESSIG_AM_UNGUELTIG", grund: "zulaessigAm muss ab dem Löschziel und nach dem Ende der Exportfrist liegen." };
          }
          const antragMitZeitS9 = { ...restS9.antrag, bestaetigtAm: serverBestaetigtAmS9 };
          const lfS9 = loeschfreigabePruefen(vS9.pilotRichtlinie, antragMitZeitS9);
          if (!lfS9.ok) {
            return { ok: false, status: 403, code: lfS9.code || "RICHTLINIE_ABGEWIESEN", grund: "Die Löschfreigabe erfüllt die hinterlegte Pilot-Richtlinie nicht.", hinweise: [...lfS9.fehler] };
          }
          if (lfS9.mandantId !== mandantS9) {
            return { ok: false, status: 403, code: "MANDANT_ABWEICHUNG", grund: "Kontaktprofil passt nicht zu diesem Betrieb." };
          }
          if (s9Stand.ledger && s9Stand.ledger.eintraege.some((e) => e.vorgangId === vorgangIdS9 && e.anker === ankerS9 && e.art === "nachweis")) {
            return { ok: false, status: 409, code: "NACHWEIS_VORHANDEN", grund: "Für diesen Vorgang liegt bereits ein Löschbuch-Nachweis vor." };
          }
          let slaStandS9;
          try { slaStandS9 = await slaLesen(store, vS9); }
          catch { return { ok: false, status: 503, code: "SLA_UNGUELTIG", grund: "Die Kontaktablage ist nicht lesbar." }; }
          const paarS9 = await kontaktPaar(store, vS9, slaStandS9?.buch?.kontakte);
          if (!paarS9 || !paarS9[0]?.email || !paarS9[1]?.email
            || paarS9[0].email.toLowerCase() === paarS9[1].email.toLowerCase()) {
            return { ok: false, status: 409, code: "KONTAKTE_FEHLEN", grund: "Zwei live bestätigte, verschiedene E-Mail-Kontakte sind erforderlich." };
          }
          return {
            ok: true,
            v: vS9,
            antrag: {
              mandantId: lfS9.mandantId,
              berechtigtePersonId: lfS9.berechtigtePersonId,
              primaerKanal: lfS9.primaerKanal,
              bestaetigungsKanal: lfS9.bestaetigungsKanal,
              zweiterKontaktwegBestaetigt: lfS9.zweiterKontaktwegBestaetigt,
              bestaetigtAm: lfS9.bestaetigtAm,
              bestaetigungsRef: lfS9.bestaetigungsRef,
            },
            kontakte: {
              hauptkontakt: { personId: paarS9[0].personId, email: paarS9[0].email.toLowerCase(), inAppErreichbar: false },
              vertretung: { personId: paarS9[1].personId, email: paarS9[1].email.toLowerCase(), inAppErreichbar: false },
            },
          };
        };

        const vorabS9 = await vorabPruefenS9();
        if (!vorabS9.ok) {
          await protokoll("schreiben", kS9, "abgewiesen", `S-9 ${aktionS9}: ${vorabS9.code}`, wer);
          return antwort({ fehler: vorabS9.grund, code: vorabS9.code, ...(vorabS9.hinweise ? { hinweise: vorabS9.hinweise } : {}) }, vorabS9.status);
        }
        const faktorS9 = await betreiberFaktorFrisch({ store, k: kS9, sitzung: s0, code: codeS9 });
        if (faktorS9.antwort) return faktorS9.antwort;
        if (faktorS9.aktiv !== true) {
          await protokoll("schreiben", kS9, "abgewiesen", `S-9 ${aktionS9}: kein zweiter Faktor eingerichtet`, wer);
          return antwort({ fehler: "S-9-Entscheidungen brauchen einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
        }
        return await unterRaumsperre("betreiber:vertrag", () => unterRaumsperre("betreiber:s9", async () => {
          const nachPruefS9 = await vorabPruefenS9();
          if (!nachPruefS9.ok) {
            await protokoll("schreiben", kS9, "abgewiesen", `S-9 ${aktionS9}: ${nachPruefS9.code}`, wer);
            return antwort({ fehler: nachPruefS9.grund, code: nachPruefS9.code, ...(nachPruefS9.hinweise ? { hinweise: nachPruefS9.hinweise } : {}) }, nachPruefS9.status);
          }
          const ergS9 = aktionS9 === "freigeben"
            ? await s9GenehmigungSpeichern(store, {
              raum: raumS9, mandantId: mandantS9, vorgangId: vorgangIdS9, anker: ankerS9,
              am: heuteS9, durch: durchS9, vermerk: restS9.vermerk,
              zulaessigAm: restS9.zulaessigAm, aufbewahrungGeprueft: true, gesperrt: false,
              antrag: nachPruefS9.antrag,
              hauptkontakt: nachPruefS9.kontakte.hauptkontakt,
              vertretung: nachPruefS9.kontakte.vertretung,
              ankerOpt: ankerOptS9,
            })
            : await s9SperreSetzen(store, {
              raum: raumS9, mandantId: mandantS9, vorgangId: vorgangIdS9, anker: ankerS9,
              am: heuteS9, durch: durchS9, vermerk: restS9.vermerk,
              ankerOpt: ankerOptS9,
            });
          if (!ergS9.ok) {
            await protokoll("schreiben", kS9, ergS9.status >= 500 ? "fehler" : "abgewiesen", `S-9 ${aktionS9}: ${ergS9.code}`, wer);
            return antwort({ fehler: ergS9.grund, code: ergS9.code }, ergS9.status);
          }
          await protokoll("schreiben", kS9, "erfolg", aktionS9 === "freigeben" ? "S-9 Genehmigung · gespeichert" : "S-9 Sperre · gesetzt", wer);
          return antwort({ ok: true, aktion: aktionS9, nr: ergS9.eintrag.nr, art: ergS9.eintrag.art, am: ergS9.eintrag.am });
        }));
      }

      /* POST /api/s9-nachweis-erfassen — strikt ohne Client-Nachweisfelder. */
      const { raum: raumN9, mandantId: mandantN9, vorgangId: vorgangIdN9, anker: ankerN9, zweifaktor: codeN9, ...restN9 } = rumpfS9;
      if (Object.keys(restN9).length > 0
        || !kennungS9(raumN9) || !kennungS9(mandantN9)
        || typeof vorgangIdN9 !== "string" || !VORGANG_S9.test(vorgangIdN9)
        || typeof ankerN9 !== "string" || !HEX64_S9.test(ankerN9)) {
        return antwort({ fehler: "Angaben: ausschließlich raum, mandantId, vorgangId, anker und ein frischer Code (zweifaktor)." }, 400);
      }
      if (qaRaumS9 && raumN9 !== qaRaumS9) {
        await protokoll("schreiben", kS9, "abgewiesen", "QA-Raum-Bindung: S-9-Nachweis verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const vorabNachweisS9 = async () => {
        let zielN9;
        try { zielN9 = await s9AnkerPfad(ankerOptS9); }
        catch (e) { return { ok: false, status: 503, code: "S9_ANKER_UNGUELTIG", grund: /** @type {Error} */ (e).message }; }
        if (!zielN9) return { ok: false, status: 503, code: "S9_ANKER_NICHT_KONFIGURIERT", grund: "Externer S-9-Anker ist nicht konfiguriert." };
        const vrN9 = await vertragLesen(store, raumN9, mandantN9, ankerOptS9);
        if (!vrN9.ok) return { ok: false, status: 503, code: "VERTRAG_UNGUELTIG", grund: "Der Vertragsdatensatz ist nicht unversehrt." };
        if (!vrN9.vertrag) return { ok: false, status: 404, code: "KEIN_VERTRAG", grund: "Kein Vertragsdatensatz." };
        if (vrN9.verankert !== true) return { ok: false, status: 409, code: "VERTRAG_NICHT_VERANKERT", grund: "Der Vertragsdatensatz ist nicht extern verankert." };
        if (kuendigungsVorgangId(vrN9.vertrag) !== vorgangIdN9 || vrN9.vertrag.historie.at(-1)?.hash !== ankerN9) {
          return { ok: false, status: 409, code: "VORGANG_ODER_ANKER_ABWEICHUNG", grund: "Vorgangskennung oder Vertragsanker stimmt nicht mit dem aktuellen Vertragsstand überein." };
        }
        const s9StandN9 = await s9LesenVerankert(store, raumN9, mandantN9, ankerOptS9);
        if (!s9StandN9.ok) return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: "Die S-9-Ablage ist nicht unversehrt." };
        if (!s9StandN9.ledger) return { ok: false, status: 409, code: "KEINE_GENEHMIGUNG", grund: "Keine aktive S-9-Genehmigung vorhanden." };
        const vorgN9 = s9StandN9.ledger.eintraege.filter((e) => e.vorgangId === vorgangIdN9 && e.anker === ankerN9);
        if (vorgN9.length === 0) return { ok: false, status: 409, code: "KEINE_GENEHMIGUNG", grund: "Keine S-9-Genehmigung für diesen Vorgang vorhanden." };
        const letzterN9 = vorgN9[vorgN9.length - 1];
        if (letzterN9.art === "sperre") return { ok: false, status: 409, code: "S9_GESPERRT", grund: "Der S-9-Vorgang ist gesperrt." };
        let genN9 = null;
        for (let i = vorgN9.length - 1; i >= 0; i--) {
          if (vorgN9[i].art === "genehmigung") { genN9 = vorgN9[i]; break; }
        }
        if (!genN9) return { ok: false, status: 409, code: "KEINE_GENEHMIGUNG", grund: "Keine S-9-Genehmigung für diesen Vorgang vorhanden." };
        const buchP = await loeschbuchPruefenS9();
        if (!buchP.ok) return { ok: false, status: 409, code: buchP.code, grund: buchP.grund };
        const kLb = lbKennungenS9(buchP.buch, { art: "raum", raum: raumN9 });
        const treffer = buchP.buch.eintraege.filter((e) => e && e.art === "raum"
          && hexGleichS9(e.raum, kLb.raum) && hexGleichS9(e.mandant, kLb.mandant) && hexGleichS9(e.ziel, kLb.ziel));
        if (treffer.length === 0) return { ok: false, status: 409, code: "KEIN_LOESCHBUCH_EINTRAG", grund: "Kein bestätigter Raumlöschungs-Eintrag im Löschbuch vorhanden." };
        const bEintrag = treffer[0];
        if (!tagOkS9(bEintrag.am) || bEintrag.am < genN9.zulaessigAm || bEintrag.am > heuteS9 || bEintrag.am < genN9.am) {
          return { ok: false, status: 409, code: "LOESCHDATUM_UNZULAESSIG", grund: "Löschdatum erfüllt die S-9-Genehmigungsbedingungen nicht." };
        }
        if (letzterN9.art === "nachweis") {
          if (buchP.buch.ids.includes(letzterN9.loeschbuchId) && letzterN9.loeschbuchN === bEintrag.n && hexGleichS9(letzterN9.loeschbuchMac, bEintrag.mac)) {
            return { ok: true };
          }
          return { ok: false, status: 409, code: "NACHWEIS_ABWEICHEND", grund: "Für diesen Vorgang liegt bereits ein abweichender Nachweis vor." };
        }
        if (letzterN9.art !== "genehmigung") {
          return { ok: false, status: 409, code: "S9_GESPERRT", grund: "Der S-9-Vorgang ist nicht aktiv genehmigt." };
        }
        if (bEintrag.am < s9StandN9.ledger.eintraege.at(-1).am) {
          return { ok: false, status: 409, code: "LOESCHDATUM_UNZULAESSIG", grund: "Löschdatum liegt vor dem letzten S-9-Eintrag." };
        }
        return { ok: true };
      };
      const vorabN9 = await vorabNachweisS9();
      if (!vorabN9.ok) {
        await protokoll("schreiben", kS9, "abgewiesen", `S-9 Nachweis: ${vorabN9.code}`, wer);
        return antwort({ fehler: vorabN9.grund, code: vorabN9.code }, vorabN9.status);
      }
      const faktorN9 = await betreiberFaktorFrisch({ store, k: kS9, sitzung: s0, code: codeN9 });
      if (faktorN9.antwort) return faktorN9.antwort;
      if (faktorN9.aktiv !== true) {
        await protokoll("schreiben", kS9, "abgewiesen", "S-9 Nachweis: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "S-9-Nachweise brauchen einen eingerichteten zweiten Faktor und einen frischen Code aus der App.", zweifaktor: "einrichten" }, 403);
      }
      return await unterRaumsperre("betreiber:vertrag", () => unterRaumsperre("betreiber:s9", async () => {
        const vrN9 = await vertragLesen(store, raumN9, mandantN9, ankerOptS9);
        if (!vrN9.ok) return antwort({ fehler: "Der Vertragsdatensatz ist nicht unversehrt.", code: "VERTRAG_UNGUELTIG" }, 503);
        if (!vrN9.vertrag) return antwort({ fehler: "Kein Vertragsdatensatz.", code: "KEIN_VERTRAG" }, 404);
        if (vrN9.verankert !== true) return antwort({ fehler: "Der Vertragsdatensatz ist nicht extern verankert.", code: "VERTRAG_NICHT_VERANKERT" }, 409);
        if (kuendigungsVorgangId(vrN9.vertrag) !== vorgangIdN9 || vrN9.vertrag.historie.at(-1)?.hash !== ankerN9) {
          return antwort({ fehler: "Vorgangskennung oder Vertragsanker stimmt nicht mit dem aktuellen Vertragsstand überein.", code: "VORGANG_ODER_ANKER_ABWEICHUNG" }, 409);
        }
        const ergN9 = await s9NachweisAusLoeschbuchErfassen(store, {
          raum: raumN9, mandantId: mandantN9, vorgangId: vorgangIdN9, anker: ankerN9,
          durch: durchS9, ankerOpt: ankerOptS9,
        });
        if (!ergN9.ok) {
          await protokoll("schreiben", kS9, ergN9.status >= 500 ? "fehler" : "abgewiesen", `S-9 Nachweis: ${ergN9.code}`, wer);
          return antwort({ fehler: ergN9.grund, code: ergN9.code }, ergN9.status);
        }
        await protokoll("schreiben", kS9, "erfolg", ergN9.idempotent ? "S-9 Nachweis · idempotent" : "S-9 Nachweis · erfasst", wer);
        return antwort({
          ok: true,
          idempotent: ergN9.idempotent === true,
          nr: ergN9.eintrag.nr,
          belegId: ergN9.eintrag.belegId,
          am: ergN9.eintrag.am,
          umfang: ergN9.eintrag.umfang,
        });
      }));
    }

    /* ------ W212 (N-05 a): Klärungsbericht für die berechtigte Lohnbuchhaltung ------
       Nur mit CENTRIC_KLAERUNGSBERICHT (sonst 404). Nur lesend. Berechtigt ist, wer den Lohnexport freigeben darf
       (freigabeBerechtigte: Leitung mit org.edit, mit CENTRIC_LOHN_FREIGABE_PERSON dazu das Einzelrecht Lohnfreigabe) — keine neuen
       Rechte. Nur der eigene Betrieb. Der Bericht (lib/klaerungsbericht.mjs) nennt Personalnummer statt Name, keine Texte und Werte;
       `abdruck` bindet die Anfrage an den Exportstand (anderer Abdruck: 409). Das DATEV-Format bleibt unberührt. */
    if (pfad === "klaerungsbericht" && req.method === "GET") {
      if (!klaerungsberichtAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kK = kennung(req, s);
      if (s.demo === true || s.nurSicherung === true || s.rolle === "betreiber" || s.person === null || s.person === undefined) {
        await protokoll("lohnfreigabe", kK, "abgewiesen", `Klärungsbericht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Den Klärungsbericht sieht nur, wer den Lohnexport freigeben darf.", text: absageText(s.rolle) }, 403);
      }
      const bK = await bremse("bestandlesen", kK);
      if (!bK.frei) return zuVielAntwort(bK.wartet);
      /* Review W212 (1): berechtigt ist, wer den Lohnexport mit seiner SITZUNGS-Rolle bestätigen darf (org.edit), oder wer als
         Planer ein wirksames Einzelrecht Lohnfreigabe hat — wie die Wege des Monatsabschlusses; zusätzlich muss die Person gelten.
         Berechtigungsprüfung bewusst VOR Eingabeprüfung (400) und Schalterprüfung (409), damit Unbefugte immer 403 erhalten. */
      const personAnK = lohnfreigabePersonAn();
      if (!(abschlussRecht(s.rolle, "lohnexport")
        || (personAnK && s0.zweifaktor === true && EINZELRECHT_ROLLEN.includes(s.rolle)))) {
        await protokoll("lohnfreigabe", kK, "abgewiesen", `Klärungsbericht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Den Klärungsbericht sieht nur, wer den Lohnexport freigeben darf.", text: absageText(s.rolle) }, 403);
      }
      if (personAnK) {
        await widerrufbuchLaden();
        if (!buchStand()) return antwort({ fehler: "Das Widerrufbuch ist gerade nicht prüfbar. Bitte später erneut laden.", code: "EINZELRECHT_BUCH" }, 503);
      }
      const mitK = await bestandLesenStreng(store, s.bestand);
      const mK = mitK ? eigenerMandant(mitK.bestand, s) : null;
      if (!mK) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugKB = await vertragsZugriffSperre(store, s, mK.id, kK, wer, "klaerungsbericht", antwort, { zweck: "bericht" });
      if (!zugKB.erlaubt) return zugKB.antwort;
      const heuteK = heuteBerlin();
      const berechtigtK = freigabeBerechtigte(mK, heuteK).includes(String(s.person))
        && (abschlussRecht(s.rolle, "lohnexport")
          || (personAnK && s0.zweifaktor === true && EINZELRECHT_ROLLEN.includes(s.rolle) && einzelrechtGueltig(mK, s.person, heuteK)));
      if (!berechtigtK) {
        await protokoll("lohnfreigabe", kK, "abgewiesen", `Klärungsbericht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Den Klärungsbericht sieht nur, wer den Lohnexport freigeben darf.", text: absageText(s.rolle) }, 403);
      }
      const paramK = new URL(req.url).searchParams;
      const monatK = paramK.get("monat") || "";
      const abdruckK = paramK.get("abdruck");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monatK) || (abdruckK !== null && !/^[0-9a-f]{8,64}$/.test(abdruckK))) {
        return antwort({ fehler: "Angabe monat (JJJJ-MM) fehlt oder ist ungültig." }, 400);
      }
      /* Review W212 (2): Ohne die Klärungsfrist kennzeichnet der Server Fälle in eigener Sache nicht — der Bericht wäre unvollständig
         und könnte „0 offen“ zeigen. Dann kein Bericht. */
      if (!klaerungsfristAn()) {
        return antwort({ fehler: "Der Klärungsbericht braucht die Klärungsfrist (Korrektur-Klärungsfrist); sie ist nicht eingeschaltet.", code: "KLAERUNGSFRIST_AUS" }, 409);
      }
      const berichtK = klaerungsbericht(mK, monatK, { klaerungsfrist: true });
      /* Review W212 (3): Der Bericht gilt für den Exportstand des Monats. Wurden die Ist-Daten nach dem Abschluss verändert, ist
         der Bezug falsch (wie exportStandGeprueft); ein angefragter Abdruck muss zum Abschluss passen (offener Monat: keiner). */
      if (berichtK.exportBezug.abdruckStimmt === false) {
        return antwort({ fehler: "Die Ist-Daten des Monats weichen von der Prüfsumme des Abschlusses ab; der Bericht ließe sich keinem Exportstand zuordnen.", code: "ABDRUCK_ABWEICHEND" }, 409);
      }
      if (abdruckK !== null && berichtK.exportBezug.abdruck !== abdruckK) {
        return antwort({ fehler: "Der Exportstand des Monats ist ein anderer als angefragt.", code: "EXPORTSTAND_ANDERS" }, 409);
      }
      /* Review W212 (5): keine Erfolgsspur (wie lohnfreigabe-wartend) — weder Anzahl noch Leser. */
      return antwort({ bericht: berichtK });
    }

    /* ------ W72: Liste der Vergaben, die auf die Betreiberfreigabe warten (Betreiberkonsole) ------
       Nur mit CENTRIC_LOHN_FREIGABE_PERSON (sonst 404), nur der Betreiber mit zweitem Faktor. Je Vergabe Betrieb, Kennung, seit
       und Stand („wartet“ oder „verfallen“) — ohne Namen, Personenkennung und Kontakt: die stehen nur in der Freigabeansicht
       (frischer Code, nur „wartet“). Widerrufbuch zuerst (W69-Befund); Vergaben im Buch oder sonst nicht mehr wartend fehlen. */
    if (pfad === "lohnfreigabe-wartend" && req.method === "GET") {
      if (!lohnfreigabePersonAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kW = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s0.zweifaktor !== true) {
        await protokoll("lohnfreigabe", kW, "abgewiesen", `Lohnfreigaberecht Freigabeliste · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die wartenden Freigaben sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      /* W72 Nacharbeit: dieselbe Frische wie Freigabeansicht und Betreiberfreigabe (Anmeldung jünger als zwanzig Minuten). */
      if (!frisch(s)) return neuAnmelden();
      const bW = await bremse("bestandlesen", kW);
      if (!bW.frei) return zuVielAntwort(bW.wartet);
      await widerrufbuchLaden();
      /* W72 Nacharbeit: Ist das Buch nicht nutzbar, gälte jede Vergabe als entzogen — keine stille leere Liste, sondern 503. */
      if (!buchStand()) {
        await protokoll("lohnfreigabe", kW, "fehler", "Lohnfreigaberecht Freigabeliste: Widerrufbuch nicht lesbar", wer);
        return antwort({ fehler: "Das Widerrufbuch ist gerade nicht prüfbar. Keine Liste — bitte später erneut laden.", code: "EINZELRECHT_BUCH" }, 503);
      }
      const mitW = await bestandLesenStreng(store, s.bestand);
      const heuteW = heuteBerlin();
      const vergaben = [];
      for (const mW of (mitW && mitW.bestand && Array.isArray(mitW.bestand.mandanten) ? mitW.bestand.mandanten : [])) {
        if (!mW || typeof mW !== "object") continue;
        for (const pW of Array.isArray(mW.personen) ? mW.personen : []) {
          const r = pW && typeof pW === "object" ? pW.lohnfreigabe : null;
          if (!r || typeof r !== "object" || !r.betreiberFreigabe || r.betreiberFreigabe.status !== "ausstehend" || typeof r.kennung !== "string"
            || !KENNUNG_FORM.test(r.kennung)) continue;
          const stand = einzelrechtStand(mW, pW.id, heuteW);
          if (stand !== "wartet" && stand !== "verfallen") continue;
          vergaben.push({ mandantId: String(mW.id), betrieb: typeof mW.name === "string" ? mW.name : "", kennung: r.kennung,
            seit: typeof r.betreiberFreigabe.seit === "string" ? r.betreiberFreigabe.seit : null, stand });
        }
      }
      return antwort({ vergaben });
    }

    /* ------ BE-25 / BE-22: Pilot-Dublettenprüfung (nur Betreiber mit 2FA, kein QA-Raum) ------
       Liste ohne personenbezogene Daten; Öffnen und Entscheiden mit frischem Einmalcode.
       Kein automatisches Ablehnen; Ablehnung löscht niemals automatisch den Datenraum. */
    if (pfad === "pilot-dubletten" && req.method === "GET") {
      const kD = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kD, "abgewiesen", `Pilot-Dubletten Liste · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Pilot-Dublettenprüfung sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      if (qaBetreiberRaum(s)) {
        await protokoll("zugang", kD, "abgewiesen", "QA-Raum-Bindung: Pilot-Dubletten Liste verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const bD = await bremse("bestandlesen", kD);
      if (!bD.frei) return zuVielAntwort(bD.wartet);
      try {
        const faelle = await faelleAuflisten(store);
        return antwort({ faelle });
      } catch {
        await protokoll("zugang", kD, "fehler", "Pilot-Dubletten Liste: nicht lesbar", wer);
        return antwort({ fehler: "Die Dublettenfälle lassen sich gerade nicht lesen. Bitte später erneut laden." }, 503);
      }
    }

    if (pfad === "pilot-dubletten-oeffnen" && req.method === "POST") {
      const kDO = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kDO, "abgewiesen", `Pilot-Dubletten öffnen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Pilot-Dublettenprüfung sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      if (qaBetreiberRaum(s)) {
        await protokoll("zugang", kDO, "abgewiesen", "QA-Raum-Bindung: Pilot-Dubletten öffnen verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const bDO = await bremse("bestandlesen", kDO);
      if (!bDO.frei) return zuVielAntwort(bDO.wartet);
      const rDO = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (Object.keys(rDO).some((x) => !["fallId", "zweifaktor"].includes(x)) || !fallIdGueltig(rDO.fallId)) {
        return antwort({ fehler: "Angaben: gültige fallId und ein frischer Code (zweifaktor). Keine weiteren Felder." }, 400);
      }
      const faktorDO = await betreiberFaktorFrisch({ store, k: kDO, sitzung: s0, code: rDO.zweifaktor });
      if (faktorDO.antwort) return faktorDO.antwort;
      if (faktorDO.aktiv !== true) {
        await protokoll("zugang", kDO, "abgewiesen", "Pilot-Dubletten öffnen: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Das Öffnen braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      try {
        const fall = await fallLesen(store, rDO.fallId);
        if (!fall) return antwort({ fehler: "Prüffall nicht gefunden." }, 404);
        await protokoll("zugang", kDO, "erfolg", `Pilot-Dublette geöffnet · ${fall.fallId}`, wer);
        return antwort({ fall });
      } catch {
        await protokoll("zugang", kDO, "fehler", "Pilot-Dubletten öffnen: nicht lesbar", wer);
        return antwort({ fehler: "Der Prüffall lässt sich gerade nicht lesen. Bitte später erneut versuchen." }, 503);
      }
    }

    if (pfad === "pilot-dubletten-entscheiden" && req.method === "POST") {
      const kDE = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kDE, "abgewiesen", `Pilot-Dubletten entscheiden · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Pilot-Dublettenfälle entscheidet nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      if (qaBetreiberRaum(s)) {
        await protokoll("zugang", kDE, "abgewiesen", "QA-Raum-Bindung: Pilot-Dubletten entscheiden verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const bDE = await bremse("schreiben", kDE);
      if (!bDE.frei) return zuVielAntwort(bDE.wartet);
      const rDE = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const erlaubtDE = ["fallId", "entscheidung", "grund", "pilotTage", "pilotNummer", "zweifaktor"];
      const grundDE = typeof rDE.grund === "string" ? rDE.grund.trim() : "";
      const hatPilotTage = rDE.pilotTage !== undefined && rDE.pilotTage !== null;
      const hatPilotNummer = rDE.pilotNummer !== undefined && rDE.pilotNummer !== null;
      if (Object.keys(rDE).some((x) => !erlaubtDE.includes(x))
        || !fallIdGueltig(rDE.fallId)
        || (rDE.entscheidung !== "genehmigen" && rDE.entscheidung !== "ablehnen")
        || grundDE.length < 5 || grundDE.length > 200 || grundDE.includes("@") || hatSteuerzeichen(grundDE)
        || (hatPilotTage && (!Number.isInteger(rDE.pilotTage) || rDE.pilotTage < 1 || rDE.pilotTage > 365))
        || (hatPilotNummer && (!Number.isInteger(rDE.pilotNummer) || rDE.pilotNummer < 1 || rDE.pilotNummer > 10))) {
        return antwort({ fehler: "Angaben: gültige fallId, entscheidung (genehmigen|ablehnen), grund (5–200 Zeichen ohne @/Steuerzeichen), "
          + "optional pilotTage (1–365), pilotNummer (1–10) und ein frischer Code (zweifaktor)." }, 400);
      }
      const faktorDE = await betreiberFaktorFrisch({ store, k: kDE, sitzung: s0, code: rDE.zweifaktor });
      if (faktorDE.antwort) return faktorDE.antwort;
      if (faktorDE.aktiv !== true) {
        await protokoll("zugang", kDE, "abgewiesen", "Pilot-Dubletten entscheiden: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Entscheidung braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      return await unterRaumsperre(`${DUBLETTEN_FALL_PRAEFIX}${rDE.fallId}`, async () => {
        try {
          const fall = await fallLesen(store, rDE.fallId);
          if (!fall) return antwort({ fehler: "Prüffall nicht gefunden." }, 404);
          if (fall.status !== "offen") return antwort({ fehler: "Dieser Prüffall wurde bereits entschieden." }, 409);
          const vonDE = betreiberKuerzel(s0);
          let pilotStartDE = null;
          if (rDE.entscheidung === "genehmigen") {
            pilotStartDE = await pilotStartVerknuepfen(store, {
              raum: fall.raum,
              mandantId: fall.mandantId,
              seit: betriebstag(),
              von: vonDE,
              grund: grundDE,
              dubletteGeklaert: true,
              einrichtungAbgeschlossen: true,
              ...(hatPilotTage ? { pilotTage: rDE.pilotTage } : {}),
              ...(hatPilotNummer ? { pilotNummer: rDE.pilotNummer } : {}),
              durch: "Pilot-Dublettenpruefung",
              pilotBudgetInit: pilotBudgetEinmaligInitialisieren,
            });
            if (!pilotStartDE || pilotStartDE.ok !== true) {
              const gDE = pilotStartDE && pilotStartDE.grund ? String(pilotStartDE.grund) : "fehler";
              const stDE = gDE === "bestand-nicht-lesbar" || gDE === "pilotnummern-nicht-pruefbar" ? 503
                : gDE === "mandant-fehlt" ? 404
                  : gDE === "pilot-tage-ungueltig" || gDE === "pilotnummer-ungueltig" || gDE === "angaben" ? 400 : 409;
              await protokoll("zugang", kDE, "abgewiesen", `Pilot-Dublette genehmigen: ${gDE} · ${fall.fallId}`, wer);
              return antwort({ fehler: `Pilotstart konnte nicht verknüpft werden (${gDE}).`, code: gDE }, stDE);
            }
          }
          const ergDE = await fallEntscheidungSpeichern(store, {
            fallId: fall.fallId,
            entscheidung: rDE.entscheidung,
            grund: grundDE,
            von: vonDE,
            pilotTage: rDE.entscheidung === "genehmigen" ? (pilotStartDE?.pilotTage ?? PILOT_FREITAGE) : null,
            pilotNummer: rDE.entscheidung === "genehmigen" ? (pilotStartDE?.pilotNummer ?? null) : null,
          });
          if (!ergDE.ok) return antwort({ fehler: ergDE.fehler }, ergDE.status);
          await protokoll("zugang", kDE, "erfolg", `Pilot-Dublette ${rDE.entscheidung === "genehmigen" ? "genehmigt" : "abgelehnt"} · ${fall.fallId}`, wer);
          return antwort({
            ok: true,
            fall: ergDE.fall,
            ...(rDE.entscheidung === "genehmigen" ? { pilotStart: pilotStartDE } : { raumGeloescht: false }),
          });
        } catch {
          await protokoll("zugang", kDE, "fehler", "Pilot-Dubletten entscheiden: Ablage nicht lesbar oder schreibbar", wer);
          return antwort({ fehler: "Die Entscheidung ließ sich gerade nicht speichern. Bitte erneut versuchen." }, 503);
        }
      });
    }

    /* ------ Identitätsklärung der Leitungspersonen (Entscheidung 12.12.2026 19:00 Nr. 6, Nachtrag: Variante A) ------
       identitaetsklaerung.mjs. Nur der Betreiber (keine Demo) mit bestandenem zweitem Faktor in der Sitzung, frisch angemeldet.
       Räume (klaerraeume.mjs): der eigene und die der Nachfassliste „selbststarts“, Zielraum nur aus dieser Liste und
       erneut geprüft; aus fremden Räumen nur Betriebe mit offener oder erledigter Klärung und dort nur Leitungsnamen.
       GET: je Betrieb nur Bezeichnung und Zahl der offenen Klärungen, KEINE Personennamen (wie W72). Öffnen (POST
       identitaetsklaerung-oeffnen, frischer Code): die aktiven Leitungspersonen mit Zugang, Stand (geklärt mit Art und
       Datum, offen mit Grund) — Namen, weil der Betreiber genau diese Person prüft; keine Codes, Adressen, Kennungen von
       Zugängen. POST: bestätigen (Art aus der festen Auswahl) oder zurücknehmen, mit frischem Code aus der App;
       ohne eingerichteten Faktor nichts (fail-closed). Kein Schalter: Der Weg selbst schaltet nichts frei, er macht die
       zweite Leitungsfreigabe erst erfüllbar. Spur ohne Personenkennung. */
    if (pfad === "identitaetsklaerungen" && req.method === "GET") {
      const kI = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kI, "abgewiesen", `Identitätsklärung Liste · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Identitätsklärung sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bI = await bremse("bestandlesen", kI);
      if (!bI.frei) return zuVielAntwort(bI.wartet);
      const qaRaumI = qaBetreiberRaum(s);
      /* Alle vom Server geführten Räume (klaerraeume.mjs): der eigene und die der Nachfassliste „selbststarts“ (QA: nur eigener). */
      const listeI = await klaerListe(store, s.bestand, (fremd) => protokoll("zugang", kI, "fehler",
        fremd === null ? "Identitätsklärung Liste: nicht lesbar" : `Identitätsklärung Liste: Raum nicht lesbar${fremd ? "" : " (eigener)"}`, wer),
      { nurEigen: !!qaRaumI });
      if (!listeI) return antwort({ fehler: "Die Klärungen lassen sich gerade nicht lesen. Bitte später erneut laden." }, 503);
      return antwort({ ...listeI, arten: NACHWEIS_ARTEN });
    }

    /* Öffnen EINES Betriebs (wie die Betreiberfreigabe W72: Liste ohne Namen, Namen erst nach bewusstem Öffnen mit Code):
       Namen, Stände und Verknüpfungen genau dieses Betriebs. Dieselben Schranken wie die Klärung, frischer Code in derselben
       Anfrage, Raum nur aus der Liste und erneut geprüft (klaerraeume.mjs). Spur ohne Personenkennung. */
    if (pfad === "identitaetsklaerung-oeffnen" && req.method === "POST") {
      const kO = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kO, "abgewiesen", `Identitätsklärung öffnen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Identitätsklärung sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bO = await bremse("bestandlesen", kO);
      if (!bO.frei) return zuVielAntwort(bO.wartet);
      const rO = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (Object.keys(rO).some((x) => !["raum", "mandantId", "zweifaktor"].includes(x)) || typeof rO.mandantId !== "string")
        return antwort({ fehler: "Angaben: raum (nur aus der Liste), mandantId und ein frischer Code (zweifaktor). Keine weiteren Felder." }, 400);
      const qaRaumO = qaBetreiberRaum(s);
      if (qaRaumO && rO.raum !== undefined && rO.raum !== qaRaumO) {
        await protokoll("zugang", kO, "abgewiesen", "QA-Raum-Bindung: Identitätsklärung öffnen verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const faktorO = await betreiberFaktorFrisch({ store, k: kO, sitzung: s0, code: rO.zweifaktor });
      if (faktorO.antwort) return faktorO.antwort;
      if (faktorO.aktiv !== true) {
        await protokoll("zugang", kO, "abgewiesen", "Identitätsklärung öffnen: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Das Öffnen braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      try {
        const o = await klaerBetriebOeffnen(store, s.bestand, rO.raum, rO.mandantId);
        if (!o.ok) {
          await protokoll("zugang", kO, "abgewiesen", `Identitätsklärung öffnen: ${o.status}`, wer);
          return antwort({ fehler: o.fehler }, o.status);
        }
        await protokoll("zugang", kO, "erfolg", `Identitätsklärung geöffnet · Betrieb ${o.betrieb.mandantId}`
          + `${o.betrieb.fremd ? ` · Raum ${o.betrieb.raum}` : ""}`, wer);
        return antwort({ betrieb: o.betrieb, arten: NACHWEIS_ARTEN });
      } catch {
        await protokoll("zugang", kO, "fehler", "Identitätsklärung öffnen: nicht lesbar", wer);
        return antwort({ fehler: "Die Klärungen lassen sich gerade nicht lesen. Bitte später erneut versuchen." }, 503);
      }
    }

    if (pfad === "identitaetsklaerung" && req.method === "POST") {
      const kJ = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kJ, "abgewiesen", `Identitätsklärung · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Identität bestätigt nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bJ = await bremse("schreiben", kJ);
      if (!bJ.frei) return zuVielAntwort(bJ.wartet);
      const rJ = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const erlaubtJ = ["raum", "mandantId", "person", "aktion", "art", "zweifaktor"];
      if (Object.keys(rJ).some((x) => !erlaubtJ.includes(x)) || typeof rJ.mandantId !== "string" || typeof rJ.person !== "string"
        || (rJ.aktion !== "bestaetigen" && rJ.aktion !== "zuruecknehmen")
        || (rJ.aktion === "bestaetigen" && !Object.prototype.hasOwnProperty.call(NACHWEIS_ARTEN, String(rJ.art)))
        || (rJ.aktion === "zuruecknehmen" && rJ.art !== undefined))
        return antwort({ fehler: "Angaben: raum (nur aus der Liste), mandantId, person, aktion (bestaetigen oder zuruecknehmen), beim Bestätigen art aus der "
          + "Auswahl, und ein frischer Code (zweifaktor). Keine weiteren Felder.", arten: NACHWEIS_ARTEN }, 400);
      const qaRaumJ = qaBetreiberRaum(s);
      if (qaRaumJ && rJ.raum !== undefined && rJ.raum !== qaRaumJ) {
        await protokoll("zugang", kJ, "abgewiesen", "QA-Raum-Bindung: Identitätsklärung verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const faktorJ = await betreiberFaktorFrisch({ store, k: kJ, sitzung: s0, code: rJ.zweifaktor });
      if (faktorJ.antwort) return faktorJ.antwort;
      if (faktorJ.aktiv !== true) {
        await protokoll("zugang", kJ, "abgewiesen", "Identitätsklärung: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Identitätsklärung braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      /* Zielraum nur aus der serverseitigen Liste, hier erneut geprüft (klaerraeume.mjs); ohne Angabe der eigene Raum. */
      let zJ;
      try { zJ = await klaerraumPruefen(store, s.bestand, rJ.raum); } catch {
        await protokoll("zugang", kJ, "fehler", "Identitätsklärung: Raumliste nicht lesbar", wer);
        return antwort({ fehler: "Die Klärung ließ sich gerade nicht speichern. Nichts geändert — bitte erneut versuchen." }, 503);
      }
      if (!zJ.ok) {
        await protokoll("zugang", kJ, "abgewiesen", `Identitätsklärung ${rJ.aktion}: ${zJ.status} · Raum nicht in der Liste`, wer);
        return antwort({ fehler: zJ.fehler }, zJ.status);
      }
      const raumJ = zJ.raum;
      return await unterRaumsperre(`@einladung:${raumJ}`, async () => {
        try {
          const mitJ = await bestandLesenStreng(store, raumJ);
          const mJ = (mitJ && mitJ.bestand && Array.isArray(mitJ.bestand.mandanten) ? mitJ.bestand.mandanten : [])
            .find((x) => x && typeof x === "object" && x.id === rJ.mandantId);
          if (!mJ) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
          const vonJ = betreiberKuerzel(s0);
          const r = rJ.aktion === "bestaetigen"
            ? await klaerungBestaetigen(store, { raum: raumJ, bestand: mitJ.bestand, m: mJ, person: rJ.person, art: rJ.art, von: vonJ })
            : await klaerungZuruecknehmen(store, { raum: raumJ, m: mJ, person: rJ.person, von: vonJ });
          const woJ = ` · Betrieb ${mJ.id}${zJ.fremd ? ` · Raum ${raumJ}` : ""}`;
          if (!r.ok) {
            await protokoll("zugang", kJ, "abgewiesen", `Identitätsklärung ${rJ.aktion}: ${r.status}${woJ}`, wer);
            return antwort({ fehler: r.fehler }, r.status);
          }
          await protokoll("zugang", kJ, "erfolg", `Identitätsklärung ${rJ.aktion === "bestaetigen" ? `bestätigt (${rJ.art})` : "zurückgenommen"}`
            + woJ, wer);
          /* Die geöffnete Ansicht gleich mitliefern: kein erneutes Öffnen mit einem weiteren Code. */
          const ansichtJ = await klaerBetriebOeffnen(store, s.bestand, rJ.raum, mJ.id).catch(() => null);
          return antwort({ ok: true, aktion: rJ.aktion, am: r.am, ...(rJ.aktion === "bestaetigen" ? { art: rJ.art } : {}),
            ...(ansichtJ && ansichtJ.ok ? { betrieb: ansichtJ.betrieb } : {}) });
        } catch {
          await protokoll("zugang", kJ, "fehler", "Identitätsklärung: Ablage nicht lesbar oder schreibbar", wer);
          return antwort({ fehler: "Die Klärung ließ sich gerade nicht speichern. Nichts geändert — bitte erneut versuchen." }, 503);
        }
      });
    }

    /* Trennung verknüpfter Einträge (Variante A): Der Betreiber stellt fest, dass zwei über die Personalnummer verknüpfte
       Einträge verschiedene Personen sind (identitaetsklaerung.mjs). Dieselben Schranken wie die Klärung; Spur ohne Kennung. */
    if (pfad === "personentrennung" && req.method === "POST") {
      const kT = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("zugang", kT, "abgewiesen", `Personentrennung · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Verknüpfte Einträge trennt nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bT = await bremse("schreiben", kT);
      if (!bT.frei) return zuVielAntwort(bT.wartet);
      const rT = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const erlaubtT = ["raum", "mandantId", "a", "b", "aktion", "art", "zweifaktor"];
      if (Object.keys(rT).some((x) => !erlaubtT.includes(x)) || typeof rT.mandantId !== "string" || typeof rT.a !== "string"
        || typeof rT.b !== "string" || (rT.aktion !== "trennen" && rT.aktion !== "zuruecknehmen")
        || (rT.aktion === "trennen" && !Object.prototype.hasOwnProperty.call(NACHWEIS_ARTEN, String(rT.art)))
        || (rT.aktion === "zuruecknehmen" && rT.art !== undefined))
        return antwort({ fehler: "Angaben: raum (nur aus der Liste), mandantId, a, b, aktion (trennen oder zuruecknehmen), beim Trennen art aus der "
          + "Auswahl, und ein frischer Code (zweifaktor). Keine weiteren Felder.", arten: NACHWEIS_ARTEN }, 400);
      const qaRaumT = qaBetreiberRaum(s);
      if (qaRaumT && rT.raum !== undefined && rT.raum !== qaRaumT) {
        await protokoll("zugang", kT, "abgewiesen", "QA-Raum-Bindung: Personentrennung verweigert", wer);
        return antwort({ fehler: "Dieser Betreiberzugang ist auf seinen eigenen Datenraum begrenzt.", code: "QA_RAUM_VERWEIGERT" }, 403);
      }
      const faktorT = await betreiberFaktorFrisch({ store, k: kT, sitzung: s0, code: rT.zweifaktor });
      if (faktorT.antwort) return faktorT.antwort;
      if (faktorT.aktiv !== true) {
        await protokoll("zugang", kT, "abgewiesen", "Personentrennung: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Das Trennen braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      let zT;
      try { zT = await klaerraumPruefen(store, s.bestand, rT.raum); } catch {
        await protokoll("zugang", kT, "fehler", "Personentrennung: Raumliste nicht lesbar", wer);
        return antwort({ fehler: "Die Trennung ließ sich gerade nicht speichern. Nichts geändert — bitte erneut versuchen." }, 503);
      }
      if (!zT.ok) {
        await protokoll("zugang", kT, "abgewiesen", `Personentrennung ${rT.aktion}: ${zT.status} · Raum nicht in der Liste`, wer);
        return antwort({ fehler: zT.fehler }, zT.status);
      }
      const raumT = zT.raum;
      return await unterRaumsperre(`@einladung:${raumT}`, async () => {
        try {
          const mitT = await bestandLesenStreng(store, raumT);
          const mT = (mitT && mitT.bestand && Array.isArray(mitT.bestand.mandanten) ? mitT.bestand.mandanten : [])
            .find((x) => x && typeof x === "object" && x.id === rT.mandantId);
          if (!mT) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
          const woT = ` · Betrieb ${mT.id}${zT.fremd ? ` · Raum ${raumT}` : ""}`;
          /* Fremder Raum: getrennt wird nur zwischen Leitungen mit Zugang (nur sie sieht der Betreiber dort). */
          if (zT.fremd && rT.aktion === "trennen") {
            const ids = new Set((await klaerungenDesBetriebs(store, { raum: raumT, bestand: mitT.bestand, m: mT })).map((x) => x.person));
            if (!ids.has(rT.a) || !ids.has(rT.b)) {
              await protokoll("zugang", kT, "abgewiesen", `Personentrennung trennen: 404${woT}`, wer);
              return antwort({ fehler: "In diesem Raum trennt der Betreiber nur Leitungen mit Zugang." }, 404);
            }
          }
          const vonT = betreiberKuerzel(s0);
          const r = rT.aktion === "trennen"
            ? await trennungBestaetigen(store, { raum: raumT, bestand: mitT.bestand, m: mT, a: rT.a, b: rT.b, art: rT.art, von: vonT,
              verknuepft: await verknuepfteImBetrieb(store, raumT, mT, rT.a) })
            : await trennungZuruecknehmen(store, { raum: raumT, m: mT, a: rT.a, b: rT.b, von: vonT });
          if (!r.ok) {
            await protokoll("zugang", kT, "abgewiesen", `Personentrennung ${rT.aktion}: ${r.status}${woT}`, wer);
            return antwort({ fehler: r.fehler }, r.status);
          }
          await protokoll("zugang", kT, "erfolg", `Personentrennung ${rT.aktion === "trennen" ? `festgestellt (${rT.art})` : "zurückgenommen"}`
            + woT, wer);
          const ansichtT = await klaerBetriebOeffnen(store, s.bestand, rT.raum, mT.id).catch(() => null);
          return antwort({ ok: true, aktion: rT.aktion, am: r.am, ...(rT.aktion === "trennen" ? { art: rT.art } : {}),
            ...(ansichtT && ansichtT.ok ? { betrieb: ansichtT.betrieb } : {}) });
        } catch {
          await protokoll("zugang", kT, "fehler", "Personentrennung: Ablage nicht lesbar oder schreibbar", wer);
          return antwort({ fehler: "Die Trennung ließ sich gerade nicht speichern. Nichts geändert — bitte erneut versuchen." }, 503);
        }
      });
    }

    if (pfad === "lohnfreigabe-freigabeansicht" && req.method === "POST") {
      if (!lohnfreigabePersonAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kA = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s0.zweifaktor !== true) {
        await protokoll("lohnfreigabe", kA, "abgewiesen", `Lohnfreigaberecht Freigabeansicht · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Freigabeansicht sieht nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bA = await bremse("bestandlesen", kA);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      const { mandantId: zielA, zweifaktor: codeA, ...rumpfA } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (Object.keys(rumpfA).some((k) => k !== "kennung") || typeof rumpfA.kennung !== "string" || !KENNUNG_FORM.test(rumpfA.kennung))
        return antwort({ fehler: "Angaben: mandantId, kennung (lf-…) und ein frischer Code (zweifaktor)." }, 400);
      const faktorA = await betreiberFaktorFrisch({ store, k: kA, sitzung: s0, code: codeA });
      if (faktorA.antwort) return faktorA.antwort;
      if (faktorA.aktiv !== true) {
        await protokoll("lohnfreigabe", kA, "abgewiesen", "Lohnfreigaberecht Freigabeansicht: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Freigabeansicht braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      const mitA = await bestandLesenStreng(store, s.bestand);
      const listeA = mitA && mitA.bestand && Array.isArray(mitA.bestand.mandanten) ? mitA.bestand.mandanten : [];
      const mA = typeof zielA === "string" ? listeA.find((x) => x && typeof x === "object" && x.id === zielA) : null;
      if (!mA) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const pA = (Array.isArray(mA.personen) ? mA.personen : []).find((p) => p && typeof p === "object" && p.lohnfreigabe
        && typeof p.lohnfreigabe === "object" && p.lohnfreigabe.kennung === rumpfA.kennung
        && p.lohnfreigabe.betreiberFreigabe && p.lohnfreigabe.betreiberFreigabe.status === "ausstehend");
      if (!pA) return antwort({ fehler: "Zu dieser Kennung wartet kein Recht zur Lohnfreigabe.", code: "EINZELRECHT_FREIGABE_UNBEKANNT" }, 404);
      /* W65: eine verfallene Vergabe (30 Tage ohne Freigabe) zeigt weder Namen noch Kontakt — sie ist nur noch ablehnbar.
         W69-Befund (Browser-E2E, frischer Server): erst das Widerrufbuch laden — sonst gilt jedes Recht als „fehlt“, und die
         verfallene Vergabe zeigte Namen und Kontakt. Fail-closed: Name und Kontakt nur, solange die Vergabe wirklich wartet. */
      await widerrufbuchLaden();
      if (!buchStand()) {
        await protokoll("lohnfreigabe", kA, "fehler", "Lohnfreigaberecht Freigabeansicht: Widerrufbuch nicht lesbar", wer);
        return antwort({ fehler: "Das Widerrufbuch ist gerade nicht prüfbar. Bitte später erneut laden.", code: "EINZELRECHT_BUCH" }, 503);
      }
      const standA = einzelrechtStand(mA, pA.id, heuteBerlin());
      if (standA === "verfallen")
        return antwort({ fehler: `Diese Vergabe hat ${WARTEN_TAGE} Tage auf die Betreiberfreigabe gewartet und ist verfallen. Die Leitung kann das Recht neu vergeben.`,
          code: "EINZELRECHT_FREIGABE_VERFALLEN" }, 409);
      if (standA !== "wartet") return antwort({ fehler: "Zu dieser Kennung wartet kein Recht zur Lohnfreigabe.", code: "EINZELRECHT_FREIGABE_UNBEKANNT" }, 404);
      const kontakteA = await eigenkontakte(store, { raum: s.bestand, mandantId: mA.id, betrieb: listeA.indexOf(mA),
        person: String(pA.id), kennung: rumpfA.kennung, m: mA });
      /* Spur ohne Personenkennung, ohne Name und Adresse (WP-14b M1). */
      await protokoll("lohnfreigabe", kA, "erfolg", `Lohnfreigaberecht Freigabeansicht · Betrieb ${mA.id} · ${rumpfA.kennung}`, wer);
      return antwort({ ok: true, kennung: rumpfA.kennung,
        person: { name: `${typeof pA.vorname === "string" ? pA.vorname : ""} ${typeof pA.nachname === "string" ? pA.nachname : ""}`.trim() },
        kontakte: kontakteA, ...(kontakteA.length ? {} : { meldung: EIGENKONTAKT_MELDUNG }) });
    }

    /* ------ W193 Nacharbeit (Opus, Lücke 1): Auftrag des Betriebs zur Datenrettung (nur mit CENTRIC_KORREKTUR_KLAERUNGSFRIST) ------
       Nur die Leitung (personengebunden, kein Platzhalter; nie für den eigenen Fall oder aus einer Zweitidentität: 403) setzt am offenen Klärungsfall (Antrag oder Selbstauskunft) ein
       dokumentiertes Kennzeichen mit Begründung (40–300), einmal je Fall. Es ist kein Entscheid: Es erlaubt dem Betreiber nur den
       Notweg (Vermerk), nie eine Genehmigung. Ohne Schalter: 404. Spur ohne Grund, ohne Person und Tag. */
    if (pfad === "korrektur-datenrettungsauftrag" && req.method === "POST") {
      if (!klaerungsfristAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kD = kennung(req, s);
      if (s.rolle !== "leitung" || schreibumfang(s.rolle) === SCHREIBEN_NEIN || s.platzhalter === true || s.person === null || s.person === undefined) {
        await protokoll("schreiben", kD, "abgewiesen", `Datenrettungsauftrag · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Keine Schreibberechtigung.", text: "Den Auftrag zur Datenrettung gibt nur die Leitung." }, 403);
      }
      const bD = await bremse("schreiben", kD);
      if (!bD.frei) return zuVielAntwort(bD.wartet);
      const rumpfD = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (Object.keys(rumpfD).some((x) => !["art", "personId", "datum", "antragId", "grund"].includes(x))
          || typeof rumpfD.personId !== "string" || !rumpfD.personId || typeof rumpfD.datum !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rumpfD.datum)
          || typeof rumpfD.antragId !== "string" || !rumpfD.antragId)
        return antwort({ fehler: "Rumpf: art (antrag|selbstauskunft), personId, datum (JJJJ-MM-TT), antragId, grund." }, 400);
      return await unterRaumsperre(s.bestand, async () => {
        const mitD = await bestandLesenStreng(store, s.bestand);
        if (!mitD) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mD = eigenerMandant(mitD.bestand, s);
        if (!mD) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugD = await vertragsZugriffSperre(store, s, mD.id, kD, wer, "korrektur-datenrettungsauftrag", antwort, { zweck: "schreiben" });
        if (!zugD.erlaubt) return zugD.antwort;
        const sperreD = abschlussSperre(mD, rumpfD.datum);
        if (sperreD) return antwort({ fehler: sperreD.grund, code: MONAT_ABGESCHLOSSEN, monat: sperreD.monat }, 409);
        const rD = datenrettungAuftragSetzen(mD, rumpfD, { personId: s.person, name: s.name || null, rolle: s.rolle }, new Date(),
          { gleicheIdentitaet: gleicheIdentitaet(mD, s.person ?? null, rumpfD.personId) });
        if ("status" in rD) {
          await protokoll("schreiben", kD, "abgewiesen", `Datenrettungsauftrag: ${rD.code || rD.status}`, wer);
          return antwort({ fehler: rD.grund, ...(rD.code ? { code: rD.code } : {}) }, rD.status);
        }
        const ergD = await bestandSchreiben(store, s.bestand, { ...mitD.bestand, mandanten: mitD.bestand.mandanten.map((x) => (x === mD ? rD.mandant : x)) },
          { erwarteterStand: mitD.stand, durch: s.name || "Datenrettungsauftrag" });
        if (!ergD.ok) {
          await protokoll("schreiben", kD, "konflikt", "Datenrettungsauftrag", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Bitte noch einmal versuchen." }, 409);
        }
        await protokoll("schreiben", kD, "erfolg", `Datenrettungsauftrag ${rD.antrag.id}`, wer);
        return antwort({ ok: true, antrag: rD.antrag, eintrag: rD.eintrag, etag: ergD.stand || null });
      });
    }

    /* ------ W78 F4: Betreiberfreigabe eines Korrekturantrags in eigener Sache (Ein-Personen-Betrieb) ------
       ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md F4 mit den Präzisierungen des Koordinators: nur der Betreiber, frisch
       angemeldet, keine Demo, mit eingerichtetem zweitem Faktor und frischem Code in derselben Anfrage (wie 11:00 Nr. 1);
       Grund Pflicht (KORREKTUR_BETREIBER_GRUND); einmalig je Antrag (danach 409, schon entschieden); nur, wenn heute keine
       andere Person den Antrag entscheiden darf (sonst 409 KEINE_KLAERUNG — dann entscheidet sie). Kein Automatismus, keine
       Freigabe durch Zeitablauf. Am Stempel stehen „Betreiber“, wann und der Grund (Korrekturereignis und Entscheidung, für die
       Leitung sichtbar); die Spur nennt Antrag, Betrieb und Korrekturkennung, nicht den Grund. Rumpf vor dem Code geprüft. */
    if (pfad === "korrektur-betreiberfreigabe" && req.method === "POST") {
      const kB = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("schreiben", kB, "abgewiesen", `Korrektur-Betreiberfreigabe · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Diese Freigabe gibt nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bB = await bremse("schreiben", kB);
      if (!bB.frei) return zuVielAntwort(bB.wartet);
      const { mandantId: zielB, zweifaktor: codeB, ...rumpfB } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const grundB = typeof rumpfB.grund === "string" ? rumpfB.grund.trim() : "";
      /* W193 (F12 C, nur mit Schalter): gewöhnliche Fälle gesperrt; nur der Notweg „datenrettung“ (Feld notweg) — ohne Schalter
         ist das Feld unbekannt (400 wie bisher). Nacharbeit (Opus, Lücke 1): Der Notweg GENEHMIGT NICHT — er vermerkt nur einen
         technisch beschädigten bzw. verlorenen Stand am Fall, gebunden an ein objektives Kriterium (Integritätsbefund oder Auftrag
         der Leitung am Fall), sonst 409 NOTWEG_OHNE_KRITERIUM. Fall bleibt offen, Ist und beantragter Wert bleiben unberührt. */
      const klaerungB = klaerungsfristAn();
      if (typeof zielB !== "string" || !zielB || Object.keys(rumpfB).some((x) => !["personId", "datum", "antragId", "grund", ...(klaerungB ? ["notweg"] : [])].includes(x))
          || typeof rumpfB.personId !== "string" || !rumpfB.personId || typeof rumpfB.datum !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rumpfB.datum)
          || typeof rumpfB.antragId !== "string" || !rumpfB.antragId) {
        await protokoll("schreiben", kB, "abgewiesen", "Korrektur-Betreiberfreigabe: Rumpf", wer);
        return antwort({ fehler: "Rumpf: mandantId, personId, datum (JJJJ-MM-TT), antragId, grund, zweifaktor." }, 400);
      }
      if (klaerungB && rumpfB.notweg !== NOTWEG_DATENRETTUNG) {
        await protokoll("schreiben", kB, "abgewiesen", `Korrektur-Betreiberfreigabe: ${BETREIBERWEG_GESPERRT}`, wer);
        return antwort({ fehler: "Der Betreiber gibt Korrekturanträge nicht frei. Ungeklärte Anträge klärt der Betrieb (Klärungsfrist, danach "
          + "nachträglicher Klärungsweg). Nur für eine echte Datenrettung gibt es den dokumentierten Notweg.", code: BETREIBERWEG_GESPERRT }, 409);
      }
      const grenzeB = klaerungB ? NOTWEG_GRUND : KORREKTUR_BETREIBER_GRUND;
      if (grundB.length < grenzeB.min || grundB.length > grenzeB.max) {
        await protokoll("schreiben", kB, "abgewiesen", "Korrektur-Betreiberfreigabe: Grund", wer);
        return antwort({ fehler: `${klaerungB ? "Der Notweg" : "Die Freigabe"} braucht einen Grund (${grenzeB.min}–${grenzeB.max} Zeichen).`,
          code: "BETREIBERFREIGABE_GRUND" }, 422);
      }
      const faktorB = await betreiberFaktorFrisch({ store, k: kB, sitzung: s0, code: codeB });
      if (faktorB.antwort) return faktorB.antwort;
      if (faktorB.aktiv !== true) {
        await protokoll("schreiben", kB, "abgewiesen", "Korrektur-Betreiberfreigabe: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Freigabe braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitB = await bestandLesenStreng(store, s.bestand);
        if (!mitB) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const listeB = Array.isArray(mitB.bestand.mandanten) ? mitB.bestand.mandanten : [];
        const mB = listeB.find((x) => x && typeof x === "object" && x.id === zielB);
        if (!mB) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const absageB = async (status, grund, code) => {
          await protokoll("schreiben", kB, "abgewiesen", `Korrektur-Betreiberfreigabe: ${code || status}`, wer);
          return antwort({ fehler: grund, ...(code ? { code } : {}) }, status);
        };
        const sperreB = abschlussSperre(mB, rumpfB.datum);
        if (sperreB) return absageB(409, sperreB.grund, MONAT_ABGESCHLOSSEN);
        if (!(await klaerungNoetig(store, mB, rumpfB.personId, heuteBerlin(), s.bestand)))
          return absageB(409, "Im Betrieb kann eine andere Person der Leitung oder Planung diesen Antrag entscheiden — keine Betreiberfreigabe.", "KEINE_KLAERUNG");
        /* W78 F4 Nacharbeit (Opus 2): dieselbe Betreiberfreigabe für eine Selbstauskunft im Ein-Personen-Betrieb (Kennung
           am Tag: erfassung[Person|Tag].selbstauskunft) — Faktor, Grund, einmalig (danach 409), sichtbar am Antrag. */
        const eintragB = mB.erfassung && typeof mB.erfassung === "object" ? mB.erfassung[`${rumpfB.personId}|${rumpfB.datum}`] : null;
        const saB = eintragB && typeof eintragB === "object" ? eintragB.selbstauskunft : null;
        if (klaerungB) {
          const artB = saB && typeof saB === "object" && saB.id === rumpfB.antragId ? "selbstauskunft" : "antrag";
          const rN = datenrettungVermerken(mB, { art: artB, personId: rumpfB.personId, datum: rumpfB.datum, antragId: rumpfB.antragId }, grundB, new Date());
          if ("status" in rN) return absageB(rN.status, rN.grund, rN.code);
          const ergN = await bestandSchreiben(store, s.bestand, { ...mitB.bestand, mandanten: listeB.map((x) => (x === mB ? rN.mandant : x)) },
            { erwarteterStand: mitB.stand, durch: "Notweg Datenrettung" });
          if (!ergN.ok) {
            await protokoll("schreiben", kB, "konflikt", "Korrektur-Betreiberfreigabe Notweg", wer);
            return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
          }
          await protokoll("schreiben", kB, "erfolg", `Korrektur-Betreiberfreigabe ${rN.antrag.id} · Betrieb ${mB.id} · Notweg Datenrettung · ${rN.kriterium} · keine Genehmigung`, wer);
          return antwort({ ok: true, datenrettung: true, antrag: rN.antrag, eintrag: rN.eintrag, etag: ergN.stand || null });
        }
        if (saB && typeof saB === "object" && saB.id === rumpfB.antragId) {
          const rS = selbstauskunftEntscheiden(mB, { personId: rumpfB.personId, datum: rumpfB.datum, antragId: rumpfB.antragId, entscheidung: "genehmigt" },
            { personId: null, name: "Betreiber", rolle: "betreiber" }, new Date(), { betreiberFreigabe: { grund: grundB } });
          if ("status" in rS) return absageB(rS.status, rS.grund, rS.art);
          const ergS = await bestandSchreiben(store, s.bestand, { ...mitB.bestand, mandanten: listeB.map((x) => (x === mB ? rS.mandant : x)) },
            { erwarteterStand: mitB.stand, durch: "Betreiberfreigabe Selbstauskunft" });
          if (!ergS.ok) {
            await protokoll("schreiben", kB, "konflikt", "Betreiberfreigabe Selbstauskunft", wer);
            return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
          }
          await protokoll("schreiben", kB, "erfolg", `Betreiberfreigabe Selbstauskunft ${rS.antrag.id} · Betrieb ${mB.id}${spurHinweise(rS.hinweise)}`, wer);
          return antwort({ ok: true, antrag: rS.antrag, eintrag: rS.eintrag, etag: ergS.stand || null });
        }
        const r = antragEntscheiden(mB, { personId: rumpfB.personId, datum: rumpfB.datum, antragId: rumpfB.antragId, entscheidung: "genehmigt" },
          { personId: null, name: "Betreiber", rolle: "betreiber" }, new Date(), `k-${randomBytes(6).toString("hex")}`,
          { nachWiederoeffnung: letzteWiederoeffnung(mB, rumpfB.datum), betreiberFreigabe: { grund: grundB } });
        if ("status" in r) return absageB(r.status, r.grund, r.code);
        const ergB = await bestandSchreiben(store, s.bestand, { ...mitB.bestand, mandanten: listeB.map((x) => (x === mB ? r.mandant : x)) },
          { erwarteterStand: mitB.stand, durch: "Betreiberfreigabe Korrekturantrag" });
        if (!ergB.ok) {
          await protokoll("schreiben", kB, "konflikt", "Korrektur-Betreiberfreigabe", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        await protokoll("schreiben", kB, "erfolg", `Korrektur-Betreiberfreigabe ${r.antrag.id} · Betrieb ${mB.id} · Korrektur ${r.ereignis ? r.ereignis.id : "-"}`
          + spurHinweise(r.hinweise), wer);
        return antwort({ ok: true, antrag: r.antrag, ereignis: r.ereignis || null, etag: ergB.stand || null });
      });
    }

    /* ------ Betreiberfreigabe des Einzelrechts „Lohnfreigabe“ (W59; Entscheidung 04.12.2026 11:00 Nr. 1) ------
       Nur mit CENTRIC_LOHN_FREIGABE_PERSON (sonst 404). Nur der Betreiber, frisch angemeldet, mit eingerichtetem zweitem Faktor
       und frischem Code in derselben Anfrage (betreiberFaktorFrisch, wie /api/zugaenge); ohne eingerichteten Faktor keine
       Freigabe (fail-closed, auch ohne Faktorpflicht). Freigeben nur mit vermerktem, unabhängigem Nachweis der Identität
       (lohnfreigabe-vergabe.mjs). Bei der Freigabe gilt die Zugangsprüfung der Vergabe erneut (persönlicher Zugang und Faktor
       seit 30 Tagen). Ablehnen wirkt wie ein Entzug (Widerrufbuch zuerst). Spur und Antwort ohne Personenkennung und ohne
       den Nachweistext (WP-14b M1). */
    if (pfad === "lohnfreigabe-betreiberfreigabe" && req.method === "POST") {
      if (!lohnfreigabePersonAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kF = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s0.zweifaktor !== true) {
        await protokoll("lohnfreigabe", kF, "abgewiesen", `Lohnfreigaberecht Betreiberfreigabe · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Betreiberfreigabe gibt nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bF = await bremse("schreiben", kF);
      if (!bF.frei) return zuVielAntwort(bF.wartet);
      const { mandantId: zielF, zweifaktor: codeF, ...rumpfF } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      /* W62 (Nacharbeit W59 Nr. 3): erst der Rumpf, dann der Code — eine 400/422 kostet keinen Code. */
      const rumpfFehlerF = betreiberFreigabeRumpf(rumpfF);
      if (rumpfFehlerF) {
        await protokoll("lohnfreigabe", kF, "abgewiesen", `Lohnfreigaberecht Betreiberfreigabe: ${rumpfFehlerF.code || rumpfFehlerF.status}`, wer);
        return antwort({ fehler: rumpfFehlerF.grund, ...(rumpfFehlerF.code ? { code: rumpfFehlerF.code } : {}) }, rumpfFehlerF.status);
      }
      const faktorF = await betreiberFaktorFrisch({ store, k: kF, sitzung: s0, code: codeF });
      if (faktorF.antwort) return faktorF.antwort;
      if (faktorF.aktiv !== true) {
        await protokoll("lohnfreigabe", kF, "abgewiesen", "Lohnfreigaberecht Betreiberfreigabe: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Betreiberfreigabe braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      await widerrufbuchLaden();
      return await unterRaumsperre(s.bestand, async () => {
        const mitF = await bestandLesenStreng(store, s.bestand);
        if (!mitF) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const listeF = Array.isArray(mitF.bestand.mandanten) ? mitF.bestand.mandanten : [];
        const mF = typeof zielF === "string" ? listeF.find((x) => x && typeof x === "object" && x.id === zielF) : null;
        if (!mF) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const absageF = async (r) => {
          await protokoll("lohnfreigabe", kF, "abgewiesen", `Lohnfreigaberecht Betreiberfreigabe: ${r.code || r.status}`, wer);
          return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status);
        };
        /* W62 (Nacharbeit W59 Nr. 1): die heutigen Eigenkontakte der Zielperson (nur bei der Freigabe gebraucht). */
        const zielPF = rumpfF.entscheidung === "freigeben" ? (Array.isArray(mF.personen) ? mF.personen : [])
          .find((p) => p && typeof p === "object" && p.lohnfreigabe && typeof p.lohnfreigabe === "object" && p.lohnfreigabe.kennung === rumpfF.kennung) : null;
        const kontakteF = zielPF ? (await eigenkontakte(store, { raum: s.bestand, mandantId: mF.id, betrieb: listeF.indexOf(mF),
          person: String(zielPF.id), kennung: rumpfF.kennung, m: mF })).map((x) => ({ kontakt: x.kontakt, sperre: x.sperre ?? null })) : [];
        const r = betreiberFreigabeEntscheiden(mF, rumpfF, new Date(), heuteBerlin(), { kontakte: kontakteF });
        if ("status" in r) return absageF(r);
        if (r.ereignis.aktion === "betreiberfreigabe"
          && !(await personHatAltenZugang(store, { raum: s.bestand, person: r.ereignis.person, mandantId: mF.id }, Date.now())))
          return absageF({ status: 409, code: "EINZELRECHT_ZUGANG",
            grund: `Die Person hat keinen persönlichen Zugang mit zweitem Faktor, beides seit mindestens ${MINDESTALTER_TAGE} Tagen an diesen Betrieb gebunden.` });
        if (r.widerruf) {
          try { await widerrufEintragen(r.widerruf); } catch {
            await protokoll("lohnfreigabe", kF, "fehler", "Lohnfreigaberecht Betreiberfreigabe: Widerrufbuch nicht schreibbar", wer);
            return antwort({ fehler: "Die Ablehnung ließ sich nicht dauerhaft vermerken. Nichts geändert." }, 503);
          }
        }
        const mNeuF = { ...r.mandant, nachrichten: [...(Array.isArray(r.mandant.nachrichten) ? r.mandant.nachrichten : []),
          ...rechtMeldungen(r.mandant, r.ereignis, heuteBerlin())] };
        const ergF = await bestandSchreiben(store, s.bestand, { ...mitF.bestand, mandanten: listeF.map((x) => (x === mF ? mNeuF : x)) },
          { erwarteterStand: mitF.stand, durch: "Betreiberfreigabe Lohnfreigaberecht" });
        if (!ergF.ok) {
          await protokoll("lohnfreigabe", kF, "konflikt", "Lohnfreigaberecht Betreiberfreigabe", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        await protokoll("lohnfreigabe", kF, "erfolg", `Lohnfreigaberecht ${r.ereignis.aktion} · Betrieb ${mF.id} · ${rumpfF.kennung}`
          + (r.ereignis.aktion === "betreiberfreigabe" ? ` · Nachweis ${rumpfF.nachweis.art}` : ""), wer);
        return antwort({ ok: true, aktion: r.ereignis.aktion, kennung: rumpfF.kennung, etag: ergF.stand || null });
      });
    }

    /* ------ Vier-Augen-Prinzip bei der Lohnabrechnung (Betreiberentscheidung 01.01.2027, Variante C) ------
       Der Kundenbetrieb verwaltet es selbst (lib/lohn-standard.mjs): GET zeigt Stand, Vormerkung, Berechtigte, Voraussetzungen und
       Protokoll; POST aktiviert/deaktiviert (sofort, ab nächstem Monat oder ab einem frei gewählten künftigen Monat) oder nimmt eine
       Vormerkung zurück. Nur Rollen mit org.edit (Leitung, Kundenrolle) als erkennbare Person mit bestandenem zweitem Faktor; POST
       zusätzlich frisch angemeldet (wie andere sicherheitsrelevante Einstellungen). Serverseitig und je Betrieb (eigenerMandant):
       der Betrieb kommt nie aus dem Rumpf. Kein Umgebungsschalter (CENTRIC_LOHN_FREIGABE_STANDARD_AB erzeugt keine Frist mehr). */
    if (pfad === "lohnfreigabe-vieraugen" && (req.method === "GET" || req.method === "POST")) {
      const schreibenV = req.method === "POST";
      const kV = kennung(req, s);
      if (!abschlussRecht(s.rolle, "lohnexport") || s.person === null || s.person === undefined || s.person === ""
        || s.demo === true || s.platzhalter === true || s.intelligence === true || s.nurSicherung === true || s.support === true) {
        await protokoll("lohnfreigabe", kV, "abgewiesen", `Vier-Augen-Prinzip ${schreibenV ? "ändern" : "lesen"} · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip bei der Lohnabrechnung verwaltet die Leitung persönlich.", text: absageText(s.rolle) }, 403);
      }
      /* wie der Monatsabschluss (W79 F1): kein Platzhaltercode, keine Sitzung ohne erkennbare Person; nicht lesbar = nicht zuordenbar. */
      let zugangPlatzhalterV = false;
      if (typeof s0.konto === "string" && s0.konto) {
        const zV = await kontoLesen(store, s0.konto).catch(() => null);
        zugangPlatzhalterV = !zV || platzhalterZugang(zV);
      }
      if (abschlussPersonFehlt(s, { zugangPlatzhalter: zugangPlatzhalterV })) {
        await protokoll("lohnfreigabe", kV, "abgewiesen", `Vier-Augen-Prinzip ${schreibenV ? "ändern" : "lesen"}: keine personengebundene Sitzung`, wer);
        return antwort({ fehler: ABSCHLUSS_PERSON_TEXT, code: ABSCHLUSS_PERSON_FEHLT }, 403);
      }
      if (schreibenV && s0.zweifaktor !== true) {
        await protokoll("lohnfreigabe", kV, "abgewiesen", "Vier-Augen-Prinzip ändern: ohne zweiten Faktor", wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip ändert die Leitung nur mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (schreibenV && !frisch(s)) return neuAnmelden();
      const bV = await bremse(schreibenV ? "schreiben" : "bestandlesen", kV);
      if (!bV.frei) return zuVielAntwort(bV.wartet);
      if (schreibenV) await widerrufbuchLaden();
      /* Freigabeberechtigte mit tatsächlich bestehendem eigenem Zugang (Status aktiv, nicht ausgetreten, kein Platzhalter-/Demozugang),
         je verschiedene Person (gleiche Personalnummer zählt einmal). */
      const kontextV = async (mV, heuteV) => {
        const ids = new Set(freigabeBerechtigte(mV, heuteV));
        const berechtigte = [];
        const gezaehlt = [];
        for (const p of (Array.isArray(mV.personen) ? mV.personen : [])) {
          if (!p || typeof p !== "object" || !ids.has(String(p.id)) || p.demo === true) continue;
          const hat = await personHatZugang(store, { raum: s.bestand, person: p.id, mandantId: mV.id });
          const doppelt = gezaehlt.some((q) => String(q.id) === String(p.id) || selbeIdentitaet(mV, q.id, p.id));
          const ok = hat && !doppelt;
          if (ok) gezaehlt.push(p);
          berechtigte.push({ id: p.id, name: personName(p), rolle: String(p.rolle),
            verfuegbar: ok, ...(ok ? {} : { grund: doppelt ? "Gleiche Person wie eine bereits gezählte." : "Für diese Person ist noch kein eigener Zugang eingerichtet." }) });
        }
        return { berechtigte, verfuegbar: gezaehlt.length };
      };
      const ansichtV = async (mV, jetztV, heuteV) => {
        const k = await kontextV(mV, heuteV);
        return vierAugenAnsicht(mV, jetztV, heuteV, { berechtigte: k.berechtigte, darfAendern: s0.zweifaktor === true && frisch(s) });
      };
      if (!schreibenV) {
        const mitV = await bestandLesenStreng(store, s.bestand);
        const mV = mitV ? eigenerMandant(mitV.bestand, s) : null;
        if (!mV) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugVf = await vertragsZugriffSperre(store, s, mV.id, kV, wer, "lohnfreigabe-vieraugen", antwort, { zweck: "lesen" });
        if (!zugVf.erlaubt) return zugVf.antwort;
        return antwort(await ansichtV(mV, new Date(), heuteBerlin()));
      }
      const rumpfV = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      const { zweifaktor: _zf, mandantId: _mid, ...angabenV } = rumpfV; // eslint-disable-line no-unused-vars
      return await unterRaumsperre(s.bestand, async () => {
        const mitV = await bestandLesenStreng(store, s.bestand);
        if (!mitV) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mV = eigenerMandant(mitV.bestand, s);
        if (!mV) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugVf = await vertragsZugriffSperre(store, s, mV.id, kV, wer, "lohnfreigabe-vieraugen", antwort, { zweck: "schreiben" });
        if (!zugVf.erlaubt) return zugVf.antwort;
        const heuteV = heuteBerlin();
        if (!aktivePersonF1(mV, s.person, heuteV)) {
          await protokoll("lohnfreigabe", kV, "abgewiesen", "Vier-Augen-Prinzip: Person gilt im Betrieb nicht", wer);
          return antwort({ fehler: ABSCHLUSS_PERSON_TEXT, code: ABSCHLUSS_PERSON_FEHLT }, 403);
        }
        const tarifV = await tarifZugriffPruefen({
          store, s, betrieb: mV, funktionsNr: "S6",
          modus: angabenV.zuruecknehmen === true || angabenV.aktiv === false ? "entfernen" : "nutzen",
          pfad: "/api/lohnfreigabe-vieraugen", art: "schreiben", k: kV, wer,
        });
        if (tarifV.blockiert) {
          await protokoll("lohnfreigabe", kV, "abgewiesen", `Tarifzugriff S6 (${tarifV.code || tarifV.status})`, wer);
          const fV = tarifAntwortAus(tarifV);
          return antwort(fV.koerper, fV.status);
        }
        const personV = (Array.isArray(mV.personen) ? mV.personen : []).find((p) => p && String(p.id) === String(s.person));
        const jetztV = new Date();
        const ctxV = await kontextV(mV, heuteV);
        const r = vierAugenAendern(mV, angabenV, { personId: s.person, name: personV ? personName(personV) : (s.name || null) }, jetztV, heuteV, { verfuegbar: ctxV.verfuegbar });
        if ("status" in r) {
          await protokoll("lohnfreigabe", kV, "abgewiesen", `Vier-Augen-Prinzip: ${r.code || r.status}`, wer);
          const ansichtErrV = r.code === "VIERAUGEN_VORAUSSETZUNG"
            ? vierAugenAnsicht(mV, jetztV, heuteV, { berechtigte: ctxV.berechtigte, darfAendern: true }) : null;
          const loesungErrV = ansichtErrV && Array.isArray(ansichtErrV.voraussetzungen.fehlend) && ansichtErrV.voraussetzungen.fehlend[0]
            ? ansichtErrV.voraussetzungen.fehlend[0].loesung : null;
          return mitTarifHinweis(antwort({
            fehler: r.grund,
            text: r.grund,
            ...(r.code ? { code: r.code } : {}),
            ...(ansichtErrV ? { voraussetzungen: ansichtErrV.voraussetzungen, ...(loesungErrV ? { loesung: loesungErrV } : {}), ansicht: ansichtErrV } : {}),
          }, r.status), tarifV);
        }
        /* Widerrufbuch zuerst: eine sofort beendete oder zurückgenommene Aktivierung kommt mit einer alten Quittung nicht wieder. */
        for (const eingefuehrtAm of r.widerruf) {
          try { await widerrufEintragen(widerrufPruefwert(["standard", s.bestand, mV.id, eingefuehrtAm])); } catch {
            return antwort({ fehler: "Die Änderung ließ sich nicht dauerhaft vermerken. Nichts geändert — bitte den Support verständigen." }, 503);
          }
        }
        const ergV = await bestandSchreiben(store, s.bestand,
          { ...mitV.bestand, mandanten: mitV.bestand.mandanten.map((x) => (x === mV ? r.mandant : x)) },
          { erwarteterStand: mitV.stand, durch: s.name || "Vier-Augen-Prinzip" });
        if (!ergV.ok) {
          await protokoll("lohnfreigabe", kV, "konflikt", "Vier-Augen-Prinzip", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        /* Betriebsspur (ohne Begründung, ohne Namen): Vorgang, Version, alt → neu, Wirksamkeit. */
        await protokoll("lohnfreigabe", kV, "erfolg", `Vier-Augen-Prinzip ${r.ereignis.aktion} · Betrieb ${mV.id} · Version ${r.ereignis.version} · ${r.ereignis.alt === null ? "?" : r.ereignis.alt ? "aktiv" : "aus"} → ${r.ereignis.neu ? "aktiv" : "aus"} · ab ${r.ereignis.wirksamAb}`, wer);
        const quittungV = r.neueRegel && r.neueRegel.aktiv === true && process.env.CENTRIC_PFEFFER
          ? quittungAusstellen({ mandantId: mV.id, raum: s.bestand, ab: quittungMonat(r.neueRegel), eingefuehrtAm: r.neueRegel.am }) : null;
        return mitTarifHinweis(antwort({ ok: true, ansicht: await ansichtV(r.mandant, jetztV, heuteV), ...(quittungV ? { quittung: quittungV } : {}), etag: ergV.stand || null }), tarifV);
      });
    }

    /* ------ Lohn-Standard: nur noch die Wiederherstellung durch den Betreiber (Variante C, 01.01.2027) ------
       Einführen und Zurücknehmen gibt es für den Betreiber nicht mehr (409 STANDARD_KUNDENWEG) — das Vier-Augen-Prinzip verwaltet der
       Betrieb selbst (POST /api/lohnfreigabe-vieraugen). Geblieben ist der Weg nach einem Hostverlust: Mit der signierten Quittung einer
       Aktivierung stellt der Betreiber (zweiter Faktor, frische Anmeldung, frischer Code) sie wieder her — nur Schutz, nie weniger. */
    if (pfad === "lohnfreigabe-standard" && req.method === "POST") {
      const kS = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
        await protokoll("schreiben", kS, "abgewiesen", `Lohn-Standard wiederherstellen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip stellt nach einem Datenverlust nur der Betreiber mit zweitem Faktor wieder her.", text: absageText(s.rolle) }, 403);
      }
      if (betreiberPflicht() && s0.zweifaktor !== true) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kS, "abgewiesen", "Lohn-Standard: Pflicht ohne zweiten Faktor", wer);
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (s0.zweifaktor !== true) {
        await protokoll("schreiben", kS, "abgewiesen", `Lohn-Standard wiederherstellen · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip stellt nur der Betreiber mit zweitem Faktor wieder her.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bS = await bremse("schreiben", kS);
      if (!bS.frei) return zuVielAntwort(bS.wartet);
      const { mandantId: zielS, zweifaktor: codeS, ...rumpfS } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (!Object.prototype.hasOwnProperty.call(rumpfS, "wiederherstellen")) {
        await protokoll("schreiben", kS, "abgewiesen", "Lohn-Standard: Kundenweg", wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip verwaltet der Betrieb selbst in den Einstellungen der Lohnabrechnung. Der Betreiber führt es nicht mehr ein und nimmt es nicht mehr zurück.",
          code: "STANDARD_KUNDENWEG" }, 409);
      }
      if (!Object.keys(rumpfS).every((k) => k === "wiederherstellen" || k === "bestaetigt")) {
        await protokoll("schreiben", kS, "abgewiesen", "Lohn-Standard: 400", wer);
        return antwort({ fehler: "Angaben: wiederherstellen (die Quittung der Aktivierung), optional bestaetigt: true." }, 400);
      }
      const faktorS = await betreiberFaktorFrisch({ store, k: kS, sitzung: s0, code: codeS });
      if (faktorS.antwort) return faktorS.antwort;
      if (faktorS.aktiv !== true) {
        await protokoll("schreiben", kS, "abgewiesen", "Lohn-Standard: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Das Vier-Augen-Prinzip stellt nur der Betreiber mit eingerichtetem zweitem Faktor und frischem Code aus der App wieder her.",
          zweifaktor: "einrichten" }, 403);
      }
      await widerrufbuchLaden();
      return await unterRaumsperre(s.bestand, async () => {
        const mitS = await bestandLesenStreng(store, s.bestand);
        if (!mitS) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const liste = Array.isArray(mitS.bestand.mandanten) ? mitS.bestand.mandanten : [];
        const mS = typeof zielS === "string" ? liste.find((x) => x && typeof x === "object" && x.id === zielS) : null;
        if (!mS) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const r = standardWiederherstellen(mS, rumpfS, s.bestand, new Date(), heuteBerlin());
        if ("status" in r) {
          await protokoll("schreiben", kS, "abgewiesen", `Lohn-Standard: ${r.code || r.status}`, wer);
          return antwort({ fehler: r.grund, ...(r.code ? { code: r.code } : {}) }, r.status);
        }
        const ergS = await bestandSchreiben(store, s.bestand,
          { ...mitS.bestand, mandanten: liste.map((x) => (x === mS ? r.mandant : x)) },
          { erwarteterStand: mitS.stand, durch: s.name || "Lohn-Standard" });
        if (!ergS.ok) {
          await protokoll("schreiben", kS, "konflikt", "Lohn-Standard", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        await protokoll("schreiben", kS, "erfolg", `Lohn-Standard wiederhergestellt ab ${r.ereignis.ab}${r.mitteilungen ? ` · Hinweis an ${r.mitteilungen} Leitungen (nur in der App)` : ""}`, wer);
        return antwort({ ok: true, ereignis: r.ereignis, etag: ergS.stand || null });
      });
    }

    /* ------ Preisversion wechseln (Betreiberentscheidung 03.12.2026 P-7, W14 M-2) ------
       Der einzige Weg, auf dem sich preisversion/preisversionZustimmungen eines Betriebs ändern: nur der Betreiber, nur mit
       ausdrücklicher Zustimmung (wer), Datum vom Server. Der Wechsel wirkt ab dem Folgemonat (preisversionFuer). Keine Buchung,
       keine Zahlung. Spur ohne Namen. */
    if (pfad === "preisversion" && req.method === "POST") {
      const kP = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
        await protokoll("schreiben", kP, "abgewiesen", `Preisversion wechseln · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Die Preisversion eines Vertrags ändert nur der Betreiber.", text: absageText(s.rolle) }, 403);
      }
      if (betreiberPflicht() && s0.zweifaktor !== true) {
        await sitzungBeenden(merkmalAus(req));
        await protokoll("zweifaktor", kP, "abgewiesen", "Preisversion wechseln: Pflicht ohne zweiten Faktor", wer);
        return antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (s0.zweifaktor !== true) {
        await protokoll("schreiben", kP, "abgewiesen", `Preisversion wechseln · ohne zweiten Faktor`, wer);
        return antwort({ fehler: "Die Preisversion ändert nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bP = await bremse("schreiben", kP);
      if (!bP.frei) return zuVielAntwort(bP.wartet);
      const { mandantId: zielP, von: vonP, zweifaktor: codeP } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (typeof vonP !== "string" || !vonP.trim()) {
        await protokoll("schreiben", kP, "abgewiesen", "Preisversion wechseln: ungültig", wer);
        return antwort({ fehler: "Bitte angeben, wer dem Wechsel auf die aktuellen Preise zugestimmt hat." }, 400);
      }
      const faktorP = await betreiberFaktorFrisch({ store, k: kP, sitzung: s0, code: codeP });
      if (faktorP.antwort) return faktorP.antwort;
      if (faktorP.aktiv !== true) {
        await protokoll("schreiben", kP, "abgewiesen", "Preisversion wechseln: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Die Preisversion ändert nur der Betreiber mit eingerichtetem zweitem Faktor und frischem Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitP = await bestandLesenStreng(store, s.bestand);
        if (!mitP) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const liste = Array.isArray(mitP.bestand.mandanten) ? mitP.bestand.mandanten : [];
        const mP = typeof zielP === "string" ? liste.find((x) => x && typeof x === "object" && x.id === zielP) : null;
        if (!mP) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        await preisCacheAusStoreLaden(store);
        const w = versionWechseln(mP, vonP, paketTag());
        if (!w.ok) {
          await protokoll("schreiben", kP, "abgewiesen", "Preisversion wechseln: ungültig", wer);
          return antwort({ fehler: w.grund }, 400);
        }
        const ergP = await bestandSchreiben(store, s.bestand,
          { ...mitP.bestand, mandanten: liste.map((x) => (x === mP ? { ...mP, ...w.felder } : x)) },
          { erwarteterStand: mitP.stand, durch: s.name || "Preisversion" });
        if (!ergP.ok) {
          await protokoll("schreiben", kP, "konflikt", "Preisversion wechseln", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        await protokoll("schreiben", kP, "erfolg", `Preisversion gewechselt auf ${w.felder.preisversion}`, wer);
        return antwort({ ok: true, preisversion: w.felder.preisversion, preisversionZustimmungen: w.felder.preisversionZustimmungen, etag: ergP.stand || null });
      });
    }

    /* ------ Tarifwechsel mit Zustimmung (W85 F2; Betreiberentscheidung: ausdrückliche Zustimmung, keine Rückwirkung) ------
       Nur mit CENTRIC_TARIFWECHSEL_ZUSTIMMUNG (sonst 404). Nur der Betreiber, frisch angemeldet, mit eingerichtetem zweitem
       Faktor und frischem Code in derselben Anfrage (betreiberFaktorFrisch, wie die Lohnfreigabe); ohne eingerichteten Faktor
       kein Wechsel (fail-closed, auch ohne Faktorpflicht). Erst die Angaben (422 kostet keinen Code), dann der Code, dann
       unter der Raumsperre der Vertrag: bekannter Tarif, frühestens ab dem Folgemonat, kein zweiter vorgemerkter Wechsel,
       aktuelle Preisversion (preise.mjs tarifWechseln). Rechnungen bleiben unberührt. Spur ohne den Bezugstext. */
    if (pfad === "tarifwechsel" && req.method === "POST") {
      if (!tarifwechselAn()) return antwort({ fehler: "Nicht gefunden." }, 404);
      const kT = kennung(req, s);
      if (s.rolle !== "betreiber" || s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true || s0.zweifaktor !== true) {
        await protokoll("schreiben", kT, "abgewiesen", `Tarifwechsel · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Einen Tarifwechsel erfasst nur der Betreiber mit zweitem Faktor.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bT = await bremse("schreiben", kT);
      if (!bT.frei) return zuVielAntwort(bT.wartet);
      const { mandantId: zielT, zweifaktor: codeT, idempotenzSchluessel: idemT, ...angabenT } = rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) ? rumpf : {};
      if (idemT !== undefined && !(typeof idemT === "string" && /^[A-Za-z0-9._:-]{8,128}$/.test(idemT))) {
        return antwort({ fehler: "Ungültiger idempotenzSchluessel.", code: TARIFWECHSEL_CODE.ANGABEN }, 400);
      }
      await preisCacheAusStoreLaden(store);
      const heuteT = heuteBerlin();
      const fehlerT = tarifwechselAngabenFehler(angabenT, heuteT);
      if (fehlerT) {
        await protokoll("schreiben", kT, "abgewiesen", `Tarifwechsel: ${fehlerT.code}`, wer);
        return antwort({ fehler: fehlerT.grund, code: fehlerT.code }, fehlerT.status);
      }
      const faktorT = await betreiberFaktorFrisch({ store, k: kT, sitzung: s0, code: codeT });
      if (faktorT.antwort) return faktorT.antwort;
      if (faktorT.aktiv !== true) {
        await protokoll("schreiben", kT, "abgewiesen", "Tarifwechsel: kein zweiter Faktor eingerichtet", wer);
        return antwort({ fehler: "Ein Tarifwechsel braucht einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          zweifaktor: "einrichten" }, 403);
      }
      let syncT = null;
      const resT = await unterRaumsperre(s.bestand, async () => {
        const mitT = await bestandLesenStreng(store, s.bestand);
        if (!mitT) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const listeT = Array.isArray(mitT.bestand.mandanten) ? mitT.bestand.mandanten : [];
        const mT = typeof zielT === "string" ? listeT.find((x) => x && typeof x === "object" && x.id === zielT) : null;
        if (!mT) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        if (typeof idemT === "string" && Array.isArray(mT.tarifVerlauf)) {
          const vorhandenT = mT.tarifVerlauf.find((e) => e && e.idempotenzSchluessel === idemT);
          if (vorhandenT) {
            if (vorhandenT.zu_tarif !== angabenT.zu
              || (angabenT.ab !== undefined && vorhandenT.ab !== angabenT.ab)
              || Boolean(vorhandenT.sofort) !== Boolean(angabenT.sofort)) {
              return antwort({ fehler: "Der Idempotenzschlüssel wurde bereits für einen anderen Tarifwechsel verwendet.", code: "IDEMPOTENZ_KONFLIKT" }, 409);
            }
            return antwort({
              ok: true,
              idempotent: true,
              tarif: mT.tarif,
              ab: vorhandenT.ab,
              ...(vorhandenT.abDatum ? { abDatum: vorhandenT.abDatum } : {}),
              tarifVerlauf: mT.tarifVerlauf,
              etag: mitT.stand || null,
            });
          }
        }
        await preisCacheAusStoreLaden(store);
        const w = tarifWechseln(mT, angabenT, { heute: heuteT, von: s.name || "Betreiber", idempotenzSchluessel: idemT });
        if (!w.ok) {
          await protokoll("schreiben", kT, "abgewiesen", `Tarifwechsel: ${w.code}`, wer);
          return antwort({ fehler: w.grund, code: w.code }, w.status);
        }
        let felderT = w.felder;
        let upgradeDiffT = null;
        const jT = mT.preisgestaltung && typeof mT.preisgestaltung === "object" ? mT.preisgestaltung.jahresvorauszahlung : null;
        if (w.eintrag.sofort === true && jT && typeof jT === "object" && datumGueltig(jT.ab)) {
          const abschnittT = laufzeitAm({ vertragsbeginn: datumGueltig(mT.vertragsbeginn) ? mT.vertragsbeginn : jT.ab, jahresAb: jT.ab }, heuteT);
          if (abschnittT && abschnittT.art === "jahr") {
            const altRechT = monatsRechnung(mT, w.eintrag.ab, heuteT);
            const neuRechT = monatsRechnung({ ...mT, ...w.felder }, w.eintrag.ab, heuteT);
            const altNettoT = Math.max(0, Math.round((altRechT.zwischensumme - (Number(altRechT.festbetrag) || 0)) * 100) / 100);
            const neuNettoT = Math.max(0, Math.round((neuRechT.zwischensumme - (Number(neuRechT.festbetrag) || 0)) * 100) / 100);
            const vT = preisversion(w.eintrag.preisversion);
            const jahrProzT = vT.rabatte && typeof vT.rabatte.jahresvorauszahlungProzent === "number" ? vT.rabatte.jahresvorauszahlungProzent : null;
            if (jahrProzT !== null && neuNettoT >= altNettoT) {
              const pilotProzT = pilotImZeitraum(mT, heuteT) && vT.rabatte && vT.rabatte.pilot && typeof vT.rabatte.pilot.prozent === "number" ? vT.rabatte.pilot.prozent : 0;
              const bereitsT = (Number.isSafeInteger(jT.bereitsAbgerechnetCent) ? jT.bereitsAbgerechnetCent : 0)
                + (Number.isSafeInteger(jT.vorgemerkteDifferenzCent) ? jT.vorgemerkteDifferenzCent : 0);
              upgradeDiffT = jahresUpgradeDifferenzTaggenau({
                altMonatsNetto: altNettoT,
                neuMonatsNetto: neuNettoT,
                zeitraumVon: abschnittT.von,
                zeitraumBis: abschnittT.bis,
                wechselAm: heuteT,
                rabattProzent: Math.max(jahrProzT, pilotProzT),
                ...(Number.isSafeInteger(jT.vorauszahlungCent) && jT.vorauszahlungCent >= 0 ? { vorauszahlungCent: jT.vorauszahlungCent } : {}),
                bereitsAbgerechnetCent: bereitsT,
              });
              const altVmT = Number.isSafeInteger(jT.vorgemerkteDifferenzCent) && jT.vorgemerkteDifferenzCent >= 0 ? jT.vorgemerkteDifferenzCent : 0;
              felderT = {
                ...w.felder,
                preisgestaltung: {
                  ...mT.preisgestaltung,
                  jahresvorauszahlung: {
                    ...jT,
                    vorgemerkteDifferenzCent: altVmT + upgradeDiffT.differenzCent,
                    rechnungErzeugt: false,
                    zahlungAusgeloest: false,
                  },
                },
              };
            }
          }
        }
        const ergT = await bestandSchreiben(store, s.bestand,
          { ...mitT.bestand, mandanten: listeT.map((x) => (x === mT ? { ...mT, ...felderT } : x)) },
          { erwarteterStand: mitT.stand, durch: s.name || "Tarifwechsel" });
        if (!ergT.ok) {
          await protokoll("schreiben", kT, "konflikt", "Tarifwechsel", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts geändert — bitte neu laden." }, 409);
        }
        syncT = {
          ausfuehrungsId: `zustimmung-${createHash("sha256").update(`${s.bestand}\n${mT.id}\n${w.eintrag.ab}\n${w.eintrag.abDatum || ""}\n${w.eintrag.von_tarif || ""}\n${w.eintrag.zu_tarif}\n${w.eintrag.datum}`).digest("hex").slice(0, 24)}`,
          mandantId: mT.id,
          raum: s.bestand,
          vonTarif: w.eintrag.von_tarif || null,
          zuTarif: w.eintrag.zu_tarif,
          wirksamAb: w.eintrag.abDatum || (/^\d{4}-\d{2}$/.test(w.eintrag.ab) ? `${w.eintrag.ab}-01` : w.eintrag.ab),
          vollzogenAm: new Date().toISOString(),
          versionId: w.eintrag.preisversion || null,
          aktion: w.eintrag.sofort === true ? "tarifwechsel_vollzogen" : "tarifwechsel_zustimmung",
          ...(upgradeDiffT ? { upgradeDifferenz: upgradeDiffT } : {}),
        };
        await protokoll("schreiben", kT, "erfolg", `Tarifwechsel ${w.eintrag.von_tarif || "ohne Tarif"} → ${w.eintrag.zu_tarif} ab ${w.eintrag.abDatum || w.eintrag.ab} · Betrieb ${mT.id}`, wer);
        return antwort({
          ok: true,
          tarif: w.felder.tarif,
          ab: w.eintrag.ab,
          ...(w.eintrag.abDatum ? { abDatum: w.eintrag.abDatum, sofort: true } : {}),
          ...(upgradeDiffT ? { upgradeDifferenz: upgradeDiffT } : {}),
          tarifVerlauf: w.felder.tarifVerlauf,
          etag: ergT.stand || null,
        });
      });
      if (syncT) {
        const bhErgT = await tarifwechselBuchhaltungMetadatenSpeichern(store, syncT);
        if (!bhErgT.ok) {
          await protokoll("schreiben", kT, "fehler", `Tarifwechsel-Buchhaltung-Sync: ${bhErgT.grund || "fehler"} · Betrieb ${syncT.mandantId}`, wer);
        }
      }
      return resT;
    }

    if (pfad === "bereichsprotokoll-archivieren" && req.method === "POST") {
      const kA = kennung(req, s);
      if (s.rolle !== "leitung" || s.demo) {
        await protokoll("schreiben", kA, "abgewiesen", `Bereichsprotokoll archivieren · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Das Änderungsprotokoll archiviert nur die Leitung.", text: absageText(s.rolle) }, 403);
      }
      if (!frisch(s)) return neuAnmelden();
      const bA = await bremse("schreiben", kA);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      if (ARCHIV_ENTFERNEN_FREIGEGEBEN !== true) {
        await protokoll("schreiben", kA, "abgewiesen", "Bereichsprotokoll archivieren: Entfernen nicht freigegeben", wer);
        return antwort({ ok: false, code: ARCHIV_ENTFERNEN_GESPERRT, fehler: "Das Entfernen aus dem Änderungsprotokoll ist noch nicht freigegeben. Es wurde nichts entfernt." }, 423);
      }
      return await unterRaumsperre(s.bestand, async () => {
        const mitA = await bestandLesenStreng(store, s.bestand);
        if (!mitA) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
        const mA = eigenerMandant(mitA.bestand, s);
        if (!mA) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
        const zugBa = await vertragsZugriffSperre(store, s, mA.id, kA, wer, "bereichsprotokoll-archivieren", antwort, { zweck: "schreiben" });
        if (!zugBa.erlaubt) return zugBa.antwort;
        if (!bereichsprotokollArchivierbar(mA)) {
          await protokoll("schreiben", kA, "abgewiesen", "Bereichsprotokoll archivieren: Modul wirkt nicht", wer);
          return antwort({ fehler: "Archivieren geht nur, solange der Bereichsplan im Betrieb wirkt (gebucht, verfügbar, eingeschaltet)." }, 403);
        }
        /* E-2 (2026-12-03, vorbereitet): Vier-Augen-Ablauf über `schritt` — antrag (Leitung), bestaetigung (eine ZWEITE Leitung),
           zurueckziehen. Erreichbar nur nach der Sperre oben (ausgeliefert 423). Ohne `schritt` nach einer Freigabe: Vier-Augen-Pflicht. */
        const schritt = rumpf && typeof rumpf === "object" ? rumpf.schritt : undefined;
        const amA = new Date().toISOString();
        const rumpfOhne = rumpf && typeof rumpf === "object" ? Object.fromEntries(Object.entries(rumpf).filter(([k]) => k !== "schritt")) : rumpf;
        const rA = schritt === "antrag"
          ? await bereichsArchivBeantragen(mA.einstellungen, rumpfOhne, { am: amA, von: s.person ?? null, id: `aa-${randomBytes(9).toString("base64url")}`,
            freigegeben: ARCHIV_ENTFERNEN_FREIGEGEBEN })
          : schritt === "bestaetigung"
            ? await bereichsArchivBestaetigen(mA.einstellungen, rumpfOhne, { am: amA, von: s.person ?? null, freigegeben: ARCHIV_ENTFERNEN_FREIGEGEBEN })
            : schritt === "zurueckziehen"
              ? bereichsArchivZurueckziehen(mA.einstellungen, rumpfOhne)
              : schritt !== undefined
                ? { status: 400, grund: "Unbekannter Schritt." }
                : ARCHIV_VIER_AUGEN_PFLICHT === true
                  ? { status: 409, code: "archiv-vier-augen-pflicht", grund: "Das Entfernen braucht einen Antrag und die Bestätigung durch eine zweite Person. Nichts entfernt." }
                  : await bereichsprotokollArchivieren(mA.einstellungen, rumpf, { am: amA, von: s.person ?? null, freigegeben: ARCHIV_ENTFERNEN_FREIGEGEBEN });
        if ("status" in rA) {
          await protokoll("schreiben", kA, "abgewiesen", `Bereichsprotokoll archivieren${schritt ? ` (${String(schritt).slice(0, 20)})` : ""}: ${rA.status}`, wer);
          return antwort({ ...(rA.code ? { ok: false, code: rA.code } : {}), fehler: rA.grund }, rA.status);   // 423 gleich geformt wie oben
        }
        const ergA = await bestandSchreiben(store, s.bestand,
          { ...mitA.bestand, mandanten: mitA.bestand.mandanten.map((x) => (x === mA ? { ...mA, einstellungen: rA.einstellungen } : x)) },
          { erwarteterStand: mitA.stand, durch: s.name || "Archivierung" });
        if (!ergA.ok) {
          await protokoll("schreiben", kA, "konflikt", "Bereichsprotokoll archivieren", wer);
          return antwort({ fehler: "Gerade wurde gleichzeitig gespeichert. Nichts archiviert — bitte neu exportieren." }, 409);
        }
        /* Spur nur mit der Zahl (WP-14b M1): keine Person, kein Tag, kein Bereich. */
        if (!("vermerk" in rA)) {
          await protokoll("schreiben", kA, "erfolg", `Branchenmodul bereichsplan: Archivantrag ${schritt === "antrag" ? "gestellt" : "zurückgezogen"}`, wer);
          return antwort({ ok: true, ...("antrag" in rA ? { antrag: rA.antrag } : {}), etag: ergA.stand || null });
        }
        await protokoll("schreiben", kA, "erfolg", `Branchenmodul bereichsplan: ${rA.vermerk.anzahl} Einträge des Änderungsprotokolls nach Export archiviert${rA.vermerk.vierAugen ? " (vier Augen)" : ""}`, wer);
        return antwort({ ok: true, archiviert: rA.vermerk.anzahl, vermerk: rA.vermerk, etag: ergA.stand || null });
      });
    }

    /* ------ Planvorschlag erzeugen, Übernahme bestätigen, rückgängig (WP-I7 Stufe 2) ------
       Eigene Server-Aktion (server/lib/planer-aktion.mjs), NICHT über PUT /api/bestand, zusammenfuehren oder anheftenZusammen:
       Vorschlag, basis und Rückgängig-Daten nur am Server; der Rumpf trägt nur Monat, Kennungen, Indizes und die Bestätigung.
       Nur Leitung und Planung (plan.edit.all), nie Demo. Planer nicht freigegeben (Notschalter PLANER_AN = false; AN seit 30.11.2026): Vorschlag und Übernahme
       `planer-nicht-freigegeben` ohne zu rechnen oder zu schreiben; Rückgängig braucht nur die Rechte. Erst die Rolle, dann die
       Bremse, dann die Spur (ohne Person, Tag oder Namen). */
    if ((pfad === "planer-vorschlag" || pfad === "planer-uebernahme" || pfad === "planer-rueckgaengig") && req.method === "POST") {
      const kP = kennung(req, s);
      if (!planerAktionErlaubt(s)) {
        await protokoll("schreiben", kP, "abgewiesen", `Planvorschlag · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bP = await bremse("schreiben", kP);
      if (!bP.frei) return zuVielAntwort(bP.wartet);
      const zielIdP = await zielMandantIdFuerSperre(store, s);
      if (zielIdP) {
        const zugP = await vertragsZugriffSperre(store, s, zielIdP, kP, wer, pfad, antwort, { zweck: "schreiben" });
        if (!zugP.erlaubt) return zugP.antwort;
      }
      const tarifVP = await tarifVorabPruefen({
        store, s, funktionsNr: "R12",
        modus: pfad === "planer-rueckgaengig" ? "entfernen" : "nutzen",
        art: "schreiben", k: kP, wer, protokollFn: protokoll,
      });
      if (!tarifVP.ok) return tarifVP.response;
      const eP = await planerAktion(pfad, { store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kP, eP.ausgang, eP.spur, wer);
      return mitTarifHinweis(antwort(eP.daten, eP.status), tarifVP.erg);
    }

    /* ------ Entwurf schreiben (WP-23 Option C, P18-7) ------
       Dunkel: Ohne ENTWURFSMODELL_AN === true gibt es den Pfad nicht. Rechte, Rumpf, Raumsperre, Verfall und Hinweise in
       server/lib/plan-entwurf.mjs; erst die Bremse, dann die Spur (ohne Person, Tag oder Dienst). */
    if (ENTWURFSMODELL_AN === true && pfad === "plan-entwurf" && req.method === "POST") {
      const kE = kennung(req, s);
      const bE = await bremse("schreiben", kE);
      if (!bE.frei) return zuVielAntwort(bE.wartet);
      const zielIdE = await zielMandantIdFuerSperre(store, s);
      if (zielIdE) {
        const zugE = await vertragsZugriffSperre(store, s, zielIdE, kE, wer, "plan-entwurf", antwort, { zweck: "schreiben" });
        if (!zugE.erlaubt) return zugE.antwort;
      }
      const eE = await entwurfSchreibenAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kE, eE.ausgang, eE.spur, wer);
      return antwort(eE.daten, eE.status);
    }

    /* ------ Sofortänderung (WP-23 Option C, P18-8a, E-2 a) ------
       Dunkel: Ohne ENTWURFSMODELL_AN === true gibt es den Pfad nicht. Neue Version `sofortaenderung` mit Mitteilung im selben
       Schreiben (server/lib/plan-sofort.mjs); erst die Bremse, dann die Spur (nur Zahlen), danach die Zustellung aus dem
       gespeicherten Stand wie beim Veröffentlichen. */
    if (ENTWURFSMODELL_AN === true && pfad === "plan-sofort" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();   // I-6 (Koordinator): wirkt sofort und verschickt Mitteilungen
      const kS = kennung(req, s);
      const bS = await bremse("schreiben", kS);
      if (!bS.frei) return zuVielAntwort(bS.wartet);
      const zielIdSof = await zielMandantIdFuerSperre(store, s);
      if (zielIdSof) {
        const zugSof = await vertragsZugriffSperre(store, s, zielIdSof, kS, wer, "plan-sofort", antwort, { zweck: "schreiben" });
        if (!zugSof.erlaubt) return zugSof.antwort;
      }
      const eS = await sofortAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kS, eS.ausgang, eS.spur, wer);
      if (Array.isArray(eS.zustellen) && eS.zustellen.length) {
        try {
          const danach = await bestandLesen(store, s.bestand);
          const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
          if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: eS.zustellen });
        } catch (e) {
          await protokoll("fehler", kS, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
        }
      }
      return antwort(eS.daten, eS.status);
    }

    /* ------ E-13: vorläufige Planänderung bestätigen oder die Mitteilung verwerfen ------
       Nicht dunkel (gilt im heutigen Modell). Nur Rollen mit Planfreigaberecht (darfPlanFreigeben), nur die eigene Aufgabe,
       immer frische Sitzung (verschickt eine verbindliche Mitteilung). server/lib/plan-vorlaeufig.mjs; erst die Bremse, dann die
       Spur (ohne Person, Tag oder Text), danach die Zustellung aus dem gespeicherten Stand wie beim Veröffentlichen. */
    if (pfad === "plan-mitteilung-bestaetigen" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kM = kennung(req, s);
      const bM = await bremse("schreiben", kM);
      if (!bM.frei) return zuVielAntwort(bM.wartet);
      const zielIdPM = await zielMandantIdFuerSperre(store, s);
      if (zielIdPM) {
        const zugPM = await vertragsZugriffSperre(store, s, zielIdPM, kM, wer, "plan-mitteilung-bestaetigen", antwort, { zweck: "schreiben" });
        if (!zugPM.erlaubt) return zugPM.antwort;
      }
      const eM = await aufgabeEntscheidenAktion({ store, sitzung: s, rumpf, jetzt: new Date(), darfFreigeben: darfPlanFreigeben });
      await protokoll("schreiben", kM, eM.ausgang, eM.spur, wer);
      if (Array.isArray(eM.zustellen) && eM.zustellen.length) {
        try {
          const danach = await bestandLesen(store, s.bestand);
          const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
          if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: eM.zustellen });
        } catch (e) {
          await protokoll("fehler", kM, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
        }
      }
      return antwort(eM.daten, eM.status);
    }

    /* ------ Einsatz zusagen (WP-23 Option C, Entscheidung 4; Review W10 M-12 (a)) ------
       Ohne Schalter erreichbar (der bisherige PUT war für Beschäftigte wirkungslos); dunkel bleibt nur der
       versionsbezogene Teil in der Aktion. Die Berechtigung ist das offene Angebot der Planung an
       genau die Person der Sitzung (server/lib/einsatz-zusagen.mjs); derselbe Kern wie die Sofortänderung, deshalb wie dort
       eine frische Sitzung, erst die Bremse, dann die Spur (nur Zahlen), danach die Zustellung. */
    if (pfad === "einsatz-zusagen" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kZ = kennung(req, s);
      const bZ = await bremse("schreiben", kZ);
      if (!bZ.frei) return zuVielAntwort(bZ.wartet);
      let eZ = null;
      if (!sitzungKannZusagen(s)) {
        await protokoll("schreiben", kZ, "abgewiesen", `Einsatz zugesagt · Rolle ${s.rolle} · keine-berechtigung`, wer);
        return antwort({ ok: false, code: "keine-berechtigung" }, 403);
      }
      const zielIdZ = await zielMandantIdFuerSperre(store, s);
      if (zielIdZ) {
        const vzSperreZ = await zahlungsverzugSchreibsperre(store, s, zielIdZ, kZ, wer, "einsatz-zusagen", antwort);
        if (vzSperreZ) return vzSperreZ;
      }
      if (rumpf && typeof rumpf === "object" && !Array.isArray(rumpf) && Object.keys(rumpf).length === 1 && typeof rumpf.anfrage === "string") {
        const vor = await bestandLesenStreng(store, s.bestand);
        const mVor = vor && vor.bestand ? eigenerMandant(vor.bestand, s) : null;
        const anfVor = mVor && Array.isArray(mVor.anfragen)
          ? mVor.anfragen.find((x) => x && x.id === rumpf.anfrage)
          : null;
        if (anfVor && (anfVor.angebotTyp === "system" || istSystemAngebot(anfVor))) {
          // C-03: System-Angebote niemals an zusagenAktion durchreichen (fail-closed bei inaktivem Schalter/Betrieb).
          if (AUSFALLKETTE_AN !== true || !mVor || !istAusfallketteAktiv(mVor, AUSFALLKETTE_AN) || !anfVor.ketteId) {
            eZ = {
              status: 404,
              daten: { ok: false, code: "angebot-unbekannt" },
              ausgang: "abgewiesen",
              spur: `Einsatz zugesagt (Ausfallkette) · Rolle ${s.rolle} · 404`,
            };
          } else {
            const eAK = await angebotZusagenInKette({
              store,
              sitzung: s,
              ketteId: anfVor.ketteId,
              anfrageId: anfVor.id,
              jetzt: new Date(),
              opt: {
                versandAktiv: AUSFALLKETTE_AN === true,
                beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
                  raum: s.bestand,
                  mandantId: mVor.id,
                  kette,
                  jetzt: new Date(),
                  masterAn: AUSFALLKETTE_AN,
                  versandAktiv: AUSFALLKETTE_AN === true,
                }),
                protokoll: (zeile) => protokoll("schreiben", kZ, "ausfallkette", zeile, wer),
              },
            });
            eZ = {
              ...eAK,
              ausgang: eAK.status === 200 ? "erfolg" : "abgewiesen",
              spur: `Einsatz zugesagt (Ausfallkette) · Rolle ${s.rolle} · ${eAK.status}`,
            };
          }
        }
      }
      if (!eZ) eZ = await zusagenAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kZ, eZ.ausgang, eZ.spur, wer);
      if (Array.isArray(eZ.zustellen) && eZ.zustellen.length) {
        try {
          const danach = await bestandLesen(store, s.bestand);
          const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
          if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: eZ.zustellen });
        } catch (e) {
          await protokoll("fehler", kZ, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
        }
      }
      return antwort(eZ.daten, eZ.status);
    }

    /* ------ Einsatz absagen (Koordinator, 2026-12-03) ------
       Ohne Schalter erreichbar wie die Zusage (M-12 (a)): Die angebotene Person lehnt ein markiertes Angebot ab (server/lib/einsatz-zusagen.mjs
       absagenAktion) — frische Sitzung, erst die Bremse, dann die Spur (nur Rolle und Ausgang). Kein Plan, keine Zustellung. */
    if (pfad === "einsatz-absagen" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kA = kennung(req, s);
      const bA = await bremse("schreiben", kA);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      const zielIdAbs = await zielMandantIdFuerSperre(store, s);
      if (zielIdAbs) {
        const vzSperreA = await zahlungsverzugSchreibsperre(store, s, zielIdAbs, kA, wer, "einsatz-absagen", antwort);
        if (vzSperreA) return vzSperreA;
      }
      const eA = await absagenAktion({
        store,
        sitzung: s,
        rumpf,
        jetzt: new Date(),
        ...(AUSFALLKETTE_AN === true
          ? {
            opt: {
              sofortWeiterleiten: true,
              versandAktiv: true,
              ...(s.mandantId ? {
                beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
                  raum: s.bestand,
                  mandantId: kette.mandantId,
                  kette,
                  jetzt: new Date(),
                  masterAn: AUSFALLKETTE_AN,
                  versandAktiv: true,
                }),
              } : {}),
              protokoll: (zeile) => protokoll("schreiben", kA, "ausfallkette", zeile, wer),
            },
          }
          : {}),
      });
      await protokoll("schreiben", kA, eA.ausgang, eA.spur, wer);
      return antwort(eA.daten, eA.status);
    }

    /* ------ Ausfallkette Status & Steuerung (P0-C, §§ 6.8–6.9) ------
       Dunkel bis zur Betreiberfreigabe (AUSFALLKETTE_AN === false → 404). Nur Planung/Leitung (plan.edit.*),
       kein Demo/Sicherung/Intelligence/Platzhalter; Status liefert keine ausgefallene Person (`ausfallPersonId`). */
    if (AUSFALLKETTE_AN === true && pfad === "ausfallkette-status" && req.method === "GET") {
      if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true
        || !(darf(s.rolle, "plan.edit.all") || darf(s.rolle, "plan.edit.unit"))) {
        return antwort({ ok: false, code: "keine-berechtigung" }, 403);
      }
      const kAK = kennung(req, s);
      const bAK = await bremse("lesen", kAK);
      if (!bAK.frei) return zuVielAntwort(bAK.wartet);
      const standAK = await bestandLesen(store, s.bestand);
      const mAK = standAK && standAK.bestand ? eigenerMandant(standAK.bestand, s) : null;
      if (!mAK) return antwort({ ok: false, code: "betrieb-unbekannt" }, 404);
      const zugAK = await vertragsZugriffSperre(store, s, mAK.id, kAK, wer, "ausfallkette-status", antwort, { zweck: "lesen" });
      if (!zugAK.erlaubt) return zugAK.antwort;
      const vollAK = darf(s.rolle, "plan.edit.all");
      const ichAK = !vollAK ? aktivePersonF1(mAK, s.person, betriebstag(new Date())) : null;
      const eigeneAK = !vollAK && ichAK ? eigeneEinheit(mAK, ichAK) : null;
      const imBereichAK = !vollAK ? schichtBereich(mAK, s) : null;
      const ketten = (await ladeBetriebsketten(store, s.bestand, mAK.id)).map((k) => {
        const sichtbar = sichtbareKetteFuerApi(k, { voll: vollAK, eigene: eigeneAK, imBereich: imBereichAK });
        if (!sichtbar) return null;
        delete sichtbar.ausfallPersonId;
        return sichtbar;
      }).filter(Boolean);
      return antwort({ ok: true, ketten }, 200);
    }
    if (AUSFALLKETTE_AN === true && pfad === "ausfallkette-steuern" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kAK = kennung(req, s);
      const bAK = await bremse("schreiben", kAK);
      if (!bAK.frei) return zuVielAntwort(bAK.wartet);
      const zielIdAK = await zielMandantIdFuerSperre(store, s);
      if (zielIdAK) {
        const vzSperreAK = await zahlungsverzugSchreibsperre(store, s, zielIdAK, kAK, wer, "ausfallkette-steuern", antwort);
        if (vzSperreAK) return vzSperreAK;
      }
      const ketteId = rumpf && typeof rumpf.ketteId === "string" ? rumpf.ketteId : "";
      const aktion = rumpf && typeof rumpf.aktion === "string" ? rumpf.aktion : "";
      const eAK = await ketteSteuernAktion({
        store,
        sitzung: s,
        ketteId,
        aktion,
        jetzt: new Date(),
        opt: {
          versandAktiv: AUSFALLKETTE_AN === true,
          beiEskalation: (kette) => ausfallStatusPlanungBenachrichtigen(store, {
            raum: s.bestand,
            mandantId: kette.mandantId,
            kette,
            jetzt: new Date(),
            masterAn: AUSFALLKETTE_AN,
            versandAktiv: AUSFALLKETTE_AN === true,
          }),
          protokoll: (zeile) => protokoll("schreiben", kAK, "ausfallkette", zeile, wer),
        },
      });
      await protokoll("schreiben", kAK, eAK.status === 200 ? "erfolg" : "abgewiesen",
        `Ausfallkette steuern · ${aktion || "?"} · Rolle ${s.rolle} · ${eAK.status}`, wer);
      return antwort(eAK.daten, eAK.status);
    }

    /* ------ Mitbestimmungsnachweis und Aktivierung des Entwurfsmodells je Betrieb (A-4) ------
       Dunkel: ohne ENTWURFSMODELL_AN gibt es die Pfade nicht (globaler Notaus). Nur die Leitung mit zweitem Faktor
       (server/lib/entwurfsmodell-aktivierung.mjs), frische Sitzung vor der Bremse, Spur ohne Inhalte. */
    if (ENTWURFSMODELL_AN === true && pfad === "mitbestimmungsnachweis" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kN = kennung(req, s);
      const bN = await bremse("schreiben", kN);
      if (!bN.frei) return zuVielAntwort(bN.wartet);
      const zielIdN = await zielMandantIdFuerSperre(store, s);
      if (zielIdN) {
        const zugN = await vertragsZugriffSperre(store, s, zielIdN, kN, wer, "mitbestimmungsnachweis", antwort, { zweck: "schreiben" });
        if (!zugN.erlaubt) return zugN.antwort;
      }
      const eN = await nachweisAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kN, eN.ausgang, eN.spur, wer);
      return antwort(eN.daten, eN.status);
    }
    if (ENTWURFSMODELL_AN === true && pfad === "entwurfsmodell-aktivierung" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kA2 = kennung(req, s);
      const bA2 = await bremse("schreiben", kA2);
      if (!bA2.frei) return zuVielAntwort(bA2.wartet);
      const zielIdA2 = await zielMandantIdFuerSperre(store, s);
      if (zielIdA2) {
        const zugA2 = await vertragsZugriffSperre(store, s, zielIdA2, kA2, wer, "entwurfsmodell-aktivierung", antwort, { zweck: "schreiben" });
        if (!zugA2.erlaubt) return zugA2.antwort;
      }
      const eA2 = await aktivierungAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kA2, eA2.ausgang, eA2.spur, wer);
      return antwort(eA2.daten, eA2.status);
    }
    /* E7.3: Freischaltung der Einsatzauswertung & Nachweise (20.03 & 22.02) je Betrieb (PB-37-Analog, 2FA, frisch). */
    if (einsatzAuswertungAn() && pfad === "einsatzauswertung-aktivierung" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kEA = kennung(req, s);
      const bEA = await bremse("schreiben", kEA);
      if (!bEA.frei) return zuVielAntwort(bEA.wartet);
      const zielIdEA = await zielMandantIdFuerSperre(store, s);
      if (zielIdEA) {
        const zugEA = await vertragsZugriffSperre(store, s, zielIdEA, kEA, wer, "einsatzauswertung-aktivierung", antwort, { zweck: "schreiben" });
        if (!zugEA.erlaubt) return zugEA.antwort;
      }
      const eEA = await einsatzAuswertungAktivierungAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kEA, eEA.ausgang, eEA.spur, wer);
      return antwort(eEA.daten, eEA.status);
    }

    /* ------ Migration des Entwurfsmodells je Betrieb (P18-11, W33) ------
       Dunkel wie A-4. Ohne `bestaetigt` ein Trockenlauf (lesend), mit `bestaetigt: true` die Migration (Vorlage 3.2/3.3,
       ENTWURF-E-3) — dann frische Sitzung vor der Bremse; der Rückweg ist ein eigener Weg, immer frisch. Rechte wie A-4
       (server/lib/entwurfsmodell-migration.mjs), Spur und Protokoll (`entwurfsmodell-migriert`) nur mit Zahlen. */
    if (ENTWURFSMODELL_AN === true && pfad === "entwurfsmodell-migration" && req.method === "POST") {
      if (rumpf && rumpf.bestaetigt === true && !frisch(s)) return neuAnmelden();
      const kMg = kennung(req, s);
      const bMg = await bremse("schreiben", kMg);
      if (!bMg.frei) return zuVielAntwort(bMg.wartet);
      const zielIdMg = await zielMandantIdFuerSperre(store, s);
      if (zielIdMg) {
        const zugMg = await vertragsZugriffSperre(store, s, zielIdMg, kMg, wer, "entwurfsmodell-migration", antwort, {
          zweck: rumpf && rumpf.bestaetigt === true ? "schreiben" : "lesen",
        });
        if (!zugMg.erlaubt) return zugMg.antwort;
      }
      const eMg = await migrationAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kMg, eMg.ausgang, eMg.spur, wer);
      return antwort(eMg.daten, eMg.status);
    }
    if (ENTWURFSMODELL_AN === true && pfad === "entwurfsmodell-migration-rueckweg" && req.method === "POST") {
      if (!frisch(s)) return neuAnmelden();
      const kMr = kennung(req, s);
      const bMr = await bremse("schreiben", kMr);
      if (!bMr.frei) return zuVielAntwort(bMr.wartet);
      const zielIdMr = await zielMandantIdFuerSperre(store, s);
      if (zielIdMr) {
        const zugMr = await vertragsZugriffSperre(store, s, zielIdMr, kMr, wer, "entwurfsmodell-migration-rueckweg", antwort, { zweck: "schreiben" });
        if (!zugMr.erlaubt) return zugMr.antwort;
      }
      const eMr = await migrationRueckwegAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kMr, eMr.ausgang, eMr.spur, wer);
      return antwort(eMr.daten, eMr.status);
    }

    /* ------ Plan veröffentlichen (WP-23 Option C, P18-3 Prüfmodus, P18-4 Schreiben) ------
       Dunkel: Ohne ENTWURFSMODELL_AN === true gibt es den Pfad nicht (Antwort wie ein unbekannter Pfad). Rechte, Rumpf,
       Raumsperre und Zahlen in server/lib/plan-veroeffentlichen.mjs; das Schreiben (bestaetigt) nur mit frischer Sitzung
       wie Wiederherstellen und Sperre (Review W6b I-6); erst die Bremse, dann die Spur (ohne Person, Tag oder Dienst). */
    if (ENTWURFSMODELL_AN === true && pfad === "plan-veroeffentlichen" && req.method === "POST") {
      if (rumpf && rumpf.bestaetigt === true && !frisch(s)) return neuAnmelden();
      const kV = kennung(req, s);
      const bV = await bremse("schreiben", kV);
      if (!bV.frei) return zuVielAntwort(bV.wartet);
      const zielIdPv = await zielMandantIdFuerSperre(store, s);
      if (zielIdPv) {
        const zugPv = await vertragsZugriffSperre(store, s, zielIdPv, kV, wer, "plan-veroeffentlichen", antwort, {
          zweck: rumpf && rumpf.bestaetigt === true ? "schreiben" : "lesen",
        });
        if (!zugPv.erlaubt) return zugPv.antwort;
      }
      const eV = await veroeffentlichenAktion({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kV, eV.ausgang, eV.spur, wer);
      /* P18-5: die Mitteilungen der Veröffentlichung nach dem Schreiben zustellen, aus dem gespeicherten Stand (wie beim
         PUT). Ein Versandfehler ändert nichts an der Veröffentlichung und nichts an der Antwort. */
      if (Array.isArray(eV.zustellen) && eV.zustellen.length) {
        try {
          const danach = await bestandLesen(store, s.bestand);
          const mD = danach && danach.bestand ? eigenerMandant(danach.bestand, s) : null;
          if (mD) await zustellen(store, { raum: s.bestand, bestand: danach.bestand, m: mD, ids: eV.zustellen });
        } catch (e) {
          await protokoll("fehler", kV, "zustellung", String(e && e.message || e).slice(0, 200)).catch(() => {});
        }
      }
      return antwort(eV.daten, eV.status);
    }

    /* ------ Verbessern: Änderungsliste, Übernahme, Rücknahme, Ablehnung, Liste der Rücknahmen (WP-I9 PR-B, PR-C) ------
       Eigene Server-Aktion (server/lib/planer-verbessern-aktion.mjs) wie die Planvorschlag-Wege: Liste und Rückgängig-Daten nur am Server,
       der Rumpf trägt nur Monat, Kennung, Indizes und die Bestätigung. Nur Leitung und Planung (plan.edit.all), nie Demo. Planer nicht
       freigegeben: Liste und Übernahme `planer-nicht-freigegeben` ohne zu rechnen oder zu schreiben. Veröffentlichter Monat:
       `monat-veroeffentlicht`, nichts geschrieben. Erst die Rolle, dann die Bremse, dann die Spur (ohne Person, Tag oder Namen). */
    if (["planer-verbessern", "planer-verbessern-uebernahme", "planer-verbessern-rueckgaengig", "planer-verbessern-ablehnen", "planer-verbessern-rueckgaengig-liste"].includes(pfad)
      && VERBESSERN_WEGE.includes(pfad) && req.method === "POST") {
      const kV = kennung(req, s);
      /* Die Rücknahme-Liste (nur lesen) zählt wie die Liste der Planvorschlag-Rücknahmen zum Lesen, alle anderen Wege zum Schreiben. */
      const artV = pfad === "planer-verbessern-rueckgaengig-liste" ? "lesen" : "schreiben";
      if (!planerAktionErlaubt(s)) {
        await protokoll(artV, kV, "abgewiesen", `Verbessern · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bV = await bremse(artV, kV);
      if (!bV.frei) return zuVielAntwort(bV.wartet);
      const zielIdVb = await zielMandantIdFuerSperre(store, s);
      if (zielIdVb) {
        const zugV = await vertragsZugriffSperre(store, s, zielIdVb, kV, wer, pfad, antwort, { zweck: artV });
        if (!zugV.erlaubt) return zugV.antwort;
      }
      const istRueckV = pfad === "planer-verbessern-rueckgaengig"
        || pfad === "planer-verbessern-ablehnen"
        || pfad === "planer-verbessern-rueckgaengig-liste";
      const tarifV = await tarifVorabPruefen({
        store, s, funktionsNr: "R13",
        modus: istRueckV ? "entfernen" : "nutzen",
        art: artV, k: kV, wer, protokollFn: protokoll,
      });
      if (!tarifV.ok) return tarifV.response;
      const eV = await verbessernAktion(pfad, { store, sitzung: s, rumpf, jetzt: new Date(),
        vermerken: (ausgang, spur) => protokoll("schreiben", kV, ausgang, spur, wer) });
      await protokoll(artV, kV, eV.ausgang, eV.spur, wer);
      return mitTarifHinweis(antwort(eV.daten, eV.status), tarifV.erg);
    }

    /* ------ Planer-Aufträge (B-4 Schritt 2): Stand und Abbruch einer laufenden Berechnung ------
       GET /api/planer-auftrag/<id> (Stand, Ergebnis), POST /api/planer-auftrag/<id>/abbrechen. Gleiche Reihenfolge wie die Wege oben: erst die
       Rolle (Leitung/Planung, nie Demo, nie Sicherungsschlüssel), dann die Bremse (Abruf „lesen“, Abbruch „schreiben“), dann die Spur ohne
       Kennung, Person oder Tag. Nur der eigene Auftrag (Raum, Betrieb, Person); fremd oder unbekannt 404 `auftrag-unbekannt`. Der Zustand des
       Rechenpools (alle Betriebe) geht hier nie hinaus. Unabhängig von der Planer-Freigabe: ein Auftrag entsteht nur, wenn sie galt. */
    if (pfad.startsWith("planer-auftrag/")) {
      const teile = pfad.slice("planer-auftrag/".length).split("/");
      const abbrechen = teile.length === 2 && teile[1] === "abbrechen";
      if (!((teile.length === 1 && req.method === "GET") || (abbrechen && req.method === "POST")))
        return antwort({ ok: false, code: "anfrage-ungueltig", fehler: "anfrage-ungueltig" }, teile.length <= 2 ? 405 : 404);
      const kA = kennung(req, s);
      const art = abbrechen ? "schreiben" : "lesen";
      if (!planerAktionErlaubt(s)) {
        await protokoll(art, kA, "abgewiesen", `Planer-Auftrag · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bA = await bremse(art, kA);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      const zielIdAuf = await zielMandantIdFuerSperre(store, s);
      if (zielIdAuf) {
        const zugAuf = await vertragsZugriffSperre(store, s, zielIdAuf, kA, wer, "planer-auftrag", antwort, { zweck: art });
        if (!zugAuf.erlaubt) return zugAuf.antwort;
      }
      if (abbrechen && Object.keys(rumpf || {}).length) return antwort({ ok: false, code: "anfrage-ungueltig", fehler: "anfrage-ungueltig" }, 400);
      const eA = abbrechen ? await auftragAbbrechen(teile[0], s, store) : await auftragAbrufen(teile[0], s, store);
      /* Abrufe nur bei einer Absage ins Protokoll (sonst flutet das Abfragen alle 1–2 s das Protokoll); der Abbruch immer. */
      if (abbrechen || eA.status !== 200) await protokoll(art, kA, eA.status < 400 ? "erfolg" : "abgewiesen", `Planer-Auftrag ${abbrechen ? "abbrechen" : "abrufen"}: ${eA.daten.code || eA.daten.zustand}`, wer);
      return antwort(eA.daten, eA.status);
    }

    if (pfad === "planer-auto-status" && req.method === "GET") {
      const kAS = kennung(req, s);
      if (!planerAktionErlaubt(s)) {
        await protokoll("lesen", kAS, "abgewiesen", `Autonome Planung Status · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bAS = await bremse("lesen", kAS);
      if (!bAS.frei) return zuVielAntwort(bAS.wartet);
      const zielIdAS = await zielMandantIdFuerSperre(store, s);
      if (zielIdAS) {
        const zugAS = await vertragsZugriffSperre(store, s, zielIdAS, kAS, wer, "planer-auto-status", antwort, { zweck: "lesen" });
        if (!zugAS.erlaubt) return zugAS.antwort;
      }
      const urlAS = new URL(req.url, "http://localhost");
      const eAS = await planerAutoStatusAbrufen({ store, sitzung: s, ym: urlAS.searchParams.get("ym"), jetzt: new Date() });
      return antwort(eAS.daten, eAS.status);
    }

    if (pfad === "planer-auto-ausloesen" && req.method === "POST") {
      const kAA = kennung(req, s);
      if (!planerAktionErlaubt(s)) {
        await protokoll("schreiben", kAA, "abgewiesen", `Autonome Planung Ausloesen · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bAA = await bremse("schreiben", kAA);
      if (!bAA.frei) return zuVielAntwort(bAA.wartet);
      const zielIdAA = await zielMandantIdFuerSperre(store, s);
      if (zielIdAA) {
        const vzSperreAA = await zahlungsverzugSchreibsperre(store, s, zielIdAA, kAA, wer, "planer-auto-ausloesen", antwort);
        if (vzSperreAA) return vzSperreAA;
      }
      const tarifAA = await tarifVorabPruefen({
        store, s, funktionsNr: "R12", art: "schreiben", k: kAA, wer, protokollFn: protokoll,
      });
      if (!tarifAA.ok) return tarifAA.response;
      const eAA = await planerAutoAusloesen({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("schreiben", kAA, eAA.status < 400 ? "erfolg" : "abgewiesen", `Autonome Planung: ${eAA.daten.code || eAA.daten.zustand}`, wer);
      return mitTarifHinweis(antwort(eAA.daten, eAA.status), tarifAA.erg);
    }

    if (pfad === "planer-auto-uebernehmen" && req.method === "POST") {
      const kAU = kennung(req, s);
      if (!planerAktionErlaubt(s)) {
        await protokoll("schreiben", kAU, "abgewiesen", `Autonome Planung Uebernahme · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bAU = await bremse("schreiben", kAU);
      if (!bAU.frei) return zuVielAntwort(bAU.wartet);
      const zielIdAU = await zielMandantIdFuerSperre(store, s);
      if (zielIdAU) {
        const vzSperreAU = await zahlungsverzugSchreibsperre(store, s, zielIdAU, kAU, wer, "planer-auto-uebernehmen", antwort);
        if (vzSperreAU) return vzSperreAU;
      }
      const tarifAU = await tarifVorabPruefen({
        store, s, funktionsNr: "R12", art: "schreiben", k: kAU, wer, protokollFn: protokoll,
      });
      if (!tarifAU.ok) return tarifAU.response;
      const eAU = await planerAutoUebernehmen({ store, sitzung: s, rumpf, jetzt: new Date(), shadowErfasst: true });
      const spurAU = eAU.status < 400
        ? (eAU.daten.geschrieben ? `Autonome Planung übernommen: ${eAU.daten.anzahl} Einteilungen` : `Autonome Planung geprüft: ${eAU.daten.anzahl} Einteilungen`)
        : `Autonome Planung Übernahme abgewiesen: ${eAU.daten.code || eAU.status}`;
      await protokoll("schreiben", kAU, eAU.status < 400 ? "erfolg" : "abgewiesen", spurAU, wer);
      return mitTarifHinweis(antwort(eAU.daten, eAU.status), tarifAU.erg);
    }

    /* ------ Rückgängig-Liste der Planvorschlag-Übernahme (WP-I7 Stufe 3, nur lesen) ------
       Die offenen Datensätze des EIGENEN Betriebs für einen Monat (Kennung, Zahl, Zeitraum, Frist — nie Person|Tag, Namen oder
       Vorwerte), damit die Oberfläche nach dem Neuladen noch zurücknehmen kann. Gleiche Reihenfolge wie die Wege oben: erst die Rolle
       (Leitung/Planung, nie Demo), dann die Bremse (Lesen), dann die Spur ohne Person. Unabhängig von der Planer-Freigabe (C-4). */
    if (pfad === "planer-rueckgaengig-liste" && req.method === "POST") {
      const kL = kennung(req, s);
      if (!planerAktionErlaubt(s)) {
        await protokoll("lesen", kL, "abgewiesen", `Planvorschlag Liste · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const bL = await bremse("lesen", kL);
      if (!bL.frei) return zuVielAntwort(bL.wartet);
      const zielIdRL = await zielMandantIdFuerSperre(store, s);
      if (zielIdRL) {
        const zugRL = await vertragsZugriffSperre(store, s, zielIdRL, kL, wer, "planer-rueckgaengig-liste", antwort, { zweck: "lesen" });
        if (!zugRL.erlaubt) return zugRL.antwort;
      }
      const eL = await rueckgaengigListeAusgeben({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("lesen", kL, eL.ausgang, eL.spur, wer);
      return antwort(eL.daten, eL.status);
    }

    /* ------ Plan-Probelauf einer internen Vorgabe (WP-I4, nur lesen) ------
       Ohne CENTRIC_VORGABEN_PROBELAUF gibt es den Pfad nicht. Rechte und Rumpf in server/lib/auswertung-aktion.mjs. */
    if (vorgabenProbelaufAn() && pfad === "vorgaben-probelauf" && req.method === "POST") {
      const kP = kennung(req, s);
      const bP = await bremse("lesen", kP);
      if (!bP.frei) return zuVielAntwort(bP.wartet);
      const zielIdVP = await zielMandantIdFuerSperre(store, s);
      if (zielIdVP) {
        const zugVP = await vertragsZugriffSperre(store, s, zielIdVP, kP, wer, "vorgaben-probelauf", antwort, { zweck: "lesen" });
        if (!zugVP.erlaubt) return zugVP.antwort;
      }
      const tarifVP = await tarifVorabPruefen({
        store, s, funktionsNr: "R14", art: "lesen", k: kP, wer, protokollFn: protokoll,
      });
      if (!tarifVP.ok) return tarifVP.response;
      const eP = await probelaufAusgeben({ store, sitzung: s, rumpf, jetzt: new Date() });
      await protokoll("lesen", kP, eP.ausgang, `Vorgaben-Probelauf · Rolle ${s.rolle}`, wer);
      return mitTarifHinweis(antwort(eP.daten, eP.status), tarifVP.erg);
    }

    /* ------ Leitstand-Hinweise ohne KI (WP-I29: Frühwarnungen, Abschluss-Prüfliste, Wochenbriefing; nur lesen) ------
       Ohne CENTRIC_LEITSTAND_HINWEISE gibt es den Pfad nicht. Rechte und Rumpf in server/lib/auswertung-aktion.mjs. */
    if (leitstandHinweiseAn() && pfad === "leitstand-hinweise" && req.method === "POST") {
      const kH = kennung(req, s);
      const bH = await bremse("lesen", kH);
      if (!bH.frei) return zuVielAntwort(bH.wartet);
      const zielIdLH = await zielMandantIdFuerSperre(store, s);
      if (zielIdLH) {
        const zugLH = await vertragsZugriffSperre(store, s, zielIdLH, kH, wer, "leitstand-hinweise", antwort, { zweck: "lesen" });
        if (!zugLH.erlaubt) return zugLH.antwort;
      }
      const tarifLH = await tarifVorabPruefen({
        store, s, funktionsNr: "R4", art: "lesen", k: kH, wer, protokollFn: protokoll,
      });
      if (!tarifLH.ok) return tarifLH.response;
      const jetztLH = new Date();
      const eH = await hinweiseAusgeben({ store, sitzung: s, rumpf, jetzt: jetztLH });
      let datenLH = eH.daten;
      if (eH.status === 200 && process.env.CENTRIC_KI_MODUS === "an") {
        const kiFn = rumpf.art === "briefing" ? "F4" : rumpf.art === "fruehwarnungen" ? "F11" : rumpf.art === "abschluss" ? "F12" : null;
        const eintraegeLH = rumpf.art === "fruehwarnungen" ? eH.daten.ereignisse : eH.daten.punkte;
        if (kiFn && Array.isArray(eintraegeLH) && eintraegeLH.length > 0) {
          try {
            const injLH = context && context.dispatcher
              && typeof context.dispatcher.status === "function"
              && typeof context.dispatcher.ausfuehren === "function"
              ? context.dispatcher
              : null;
            if (injLH && injLH.status()?.bereit === true) {
              const gLH = await bestandLesenStreng(store, s.bestand);
              const mLH = gLH && gLH.bestand ? eigenerMandant(gLH.bestand, s) : null;
              const heuteLH = betriebstag(jetztLH);
              const { istKiFuerMandantGesperrt } = await import("../lib/intelligence/transport/ki-route-schutz.mjs");
              const sperreVorLH = mLH ? await istKiFuerMandantGesperrt(store, s.bestand, mLH, heuteLH) : { gesperrt: true };
              if (mLH && !kiNotschalterGreift(s.bestand, mLH.id)
                && kiBetriebsEntscheidung(mLH.einstellungen, kiFn) === "OK"
                && !sperreVorLH.gesperrt) {
                const [{ leitstandMitDispatcher }, { betriebSichtVoll }] = await Promise.all([
                  import("../lib/intelligence/funktionen/leitstand-fakten.mjs"),
                  import("../lib/sicht.mjs"),
                ]);
                const zrLH = kiFn === "F12"
                  ? {
                    von: `${eH.daten.ym}-01`,
                    bis: new Date(Date.UTC(Number(eH.daten.ym.slice(0, 4)), Number(eH.daten.ym.slice(5, 7)), 0)).toISOString().slice(0, 10),
                  }
                  : { von: eH.daten.von, bis: eH.daten.bis };
                const kiErgLH = await leitstandMitDispatcher({
                  dispatcher: injLH,
                  sitzung: s,
                  funktion: kiFn,
                  sicht: betriebSichtVoll(mLH, s),
                  rohMandant: mLH,
                  zeitraum: zrLH,
                  heute: heuteLH,
                });
                const nachTorLH = await sitzungsRaumTor(store, s);
                if (nachTorLH) return nachTorLH;
                const gNach = await bestandLesenStreng(store, s.bestand);
                const nachRolleLH = (s0.nurSicherung || s0.rolle === "betreiber" || s0.person === null || s0.person === undefined)
                  ? s.rolle : wirksameRolle(s0, gNach && gNach.bestand);
                if (rollenSitzungOhneFaktor(s0, nachRolleLH)) {
                  await sitzungBeenden(merkmalAus(req));
                  return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
                }
                if (kiFn === "F4" ? nachRolleLH !== "leitung" : !["leitung", "planer"].includes(nachRolleLH)) {
                  await protokoll("lesen", kH, "abgewiesen", `Leitstand-Hinweise · Rolle ${nachRolleLH}`, wer);
                  return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
                }
                const zf = kiErgLH && kiErgLH.zusammenfassung;
                if (zf && zf.verfuegbar === true && zf.kennzeichnung
                  && zf.kennzeichnung.kiGestuetzt === true
                  && zf.kennzeichnung.entwurf === true
                  && zf.kennzeichnung.veroeffentlicht === false) {
                  const mNach = gNach && gNach.bestand ? eigenerMandant(gNach.bestand, s) : null;
                  const sperreNachLH = mNach ? await istKiFuerMandantGesperrt(store, s.bestand, mNach, heuteLH) : { gesperrt: true };
                  if (process.env.CENTRIC_KI_MODUS === "an"
                    && injLH.status()?.bereit === true
                    && mNach && !kiNotschalterGreift(s.bestand, mNach.id)
                    && kiBetriebsEntscheidung(mNach.einstellungen, kiFn) === "OK"
                    && !sperreNachLH.gesperrt) {
                    datenLH = { ...eH.daten, zusammenfassung: zf };
                  }
                }
              }
            }
          } catch { /* Fail-closed: deterministisches Ergebnis ohne KI-Kennzeichnung bleibt erhalten. */ }
        }
      }
      await protokoll("lesen", kH, eH.ausgang, `Leitstand-Hinweise · Rolle ${s.rolle}`, wer);
      return mitTarifHinweis(antwort(datenLH, eH.status), tarifLH.erg);
    }

    /* ------ Gespeicherte KI-Nachtlauf-Entwürfe (54-F12/F11/F4, ki:nacht:erg:*, nur lesen, fail-closed) ------
       Ohne CENTRIC_LEITSTAND_HINWEISE gibt es den Pfad nicht; zusätzlich gelten CENTRIC_KI_MODUS=an, Notschalter und Betriebssteuerung. */
    if (leitstandHinweiseAn() && pfad === "leitstand-hinweise" && req.method === "GET") {
      const kHN = kennung(req, s);
      const bHN = await bremse("lesen", kHN);
      if (!bHN.frei) return zuVielAntwort(bHN.wartet);
      if (s.rolle === "betreiber" || s.demo === true || s.nurSicherung === true
        || s.intelligence === true || s.platzhalter === true || s.support === true || !["leitung", "planer"].includes(s.rolle)) {
        await protokoll("lesen", kHN, "abgewiesen", `Leitstand-Nachtlauf · Rolle ${s.rolle}`, wer);
        return antwort({ ok: false, code: "keine-berechtigung", fehler: "keine-berechtigung" }, 403);
      }
      const zielIdLHN = await zielMandantIdFuerSperre(store, s);
      if (zielIdLHN) {
        const zugLHN = await vertragsZugriffSperre(store, s, zielIdLHN, kHN, wer, "leitstand-hinweise", antwort, { zweck: "lesen" });
        if (!zugLHN.erlaubt) return zugLHN.antwort;
      }
      const tarifLHN = await tarifVorabPruefen({
        store, s, funktionsNr: "R4", art: "lesen", k: kHN, wer, protokollFn: protokoll,
      });
      if (!tarifLHN.ok) return tarifLHN.response;
      const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
      const eHN = await nachtlaufErgebnisAusgeben({
        store, kiStore, sitzung: s, query: url.searchParams, jetzt: new Date(), env: process.env,
      });
      await protokoll("lesen", kHN, eHN.ausgang, `Leitstand-Nachtlauf · Rolle ${s.rolle}`, wer);
      return mitTarifHinweis(antwort(eHN.daten, eHN.status), tarifLHN.erg);
    }

    /* ------------------------------ Abmelden ------------------------- */
    if (pfad === "abmelden" && req.method === "POST") {
      /* WP-30: Die Push-Anmeldung gehört zum Gerät der angemeldeten Person.
         Beim Abmelden wird sie entfernt — sonst gingen die Mitteilungen der
         einen Person auf einem geteilten Gerät weiter ein, wenn dort jemand
         anderes arbeitet. Ein Fehler hier hält das Abmelden nicht auf. */
      /* E-9 (2026-11-18): nur die Anmeldung DIESES Geräts — die Oberfläche
         schickt `{geraet: {endpoint}}` bzw. `{geraet: null}` (kein Push auf
         diesem Gerät). Ohne Angabe (ältere Oberfläche) wie bisher. */
      try {
        if (s.person !== null && s.person !== undefined) {
          const geraet = geraetAusRumpf(rumpf);
          const g = await bestandLesen(store, s.bestand);
          const mL = g && g.bestand ? eigenerMandant(g.bestand, s) : null;
          if (mL) await geraetAbmelden(store, s.bestand, g.bestand, mL.id, s.person, geraet);
        }
      } catch { /* das Abmelden geht vor */ }
      await sitzungBeenden(merkmalAus(req));
      return antwort({ ok: true });
    }
    /* ------------------- Auskunft nach Artikel 15 -------------------
       Serverseitig, maschinenlesbar (lib/auskunft.mjs). Ohne Angabe die
       eigene Person der Sitzung. Mit ?person=<id> nur für Leitung und
       „kunde" (dieselben Rollen wie bei Sicherungen) und nur für eine Person
       des eigenen Betriebs — mit genau dem, was diese Rolle ohnehin sieht,
       ohne Protokoll, Push-, Kalender- und Kontoangaben. Eigene Bremse
       („auskunft"): Jede Auskunft liest das Protokoll der letzten 30 Tage.
       Jede Auskunft steht im Protokoll — die durch die Leitung so, dass die
       Person sie in ihrer eigenen Auskunft wiederfindet (Empfänger). */
    if (pfad === "auskunft" && req.method === "GET") {
      const kA = kennung(req, s);
      /* Je anfragender Person, nicht je Raum (M5-Rest): Eine Person, die
         ihre Grenze ausschöpft, sperrt sonst den ganzen Betrieb. Ohne
         Personenbezug zählt die Rolle der Sitzung. */
      const wer5 = s.person !== null && s.person !== undefined ? `p:${s.person}` : `r:${s.rolle || "?"}`;
      const bA = await bremse("auskunft", `${kA}:${createHash("sha256")
        .update(`${String(s.mandantId ?? s.betrieb ?? "")}|${wer5}`).digest("hex").slice(0, 16)}`);
      if (!bA.frei) return zuVielAntwort(bA.wartet);
      if (s.rolle === "betreiber")
        return antwort({ fehler: "Der Betreiber erstellt keine Auskunft aus einem Betrieb." }, 403);
      const angefragt = new URL(req.url).searchParams.get("person");
      const selbst = angefragt === null || angefragt === "" || String(angefragt) === String(s.person);
      if (selbst && (s.person === null || s.person === undefined))
        return antwort({ fehler: "Dieser Zugang ist keiner Person zugeordnet." }, 400);
      if (!selbst && !AUSKUNFT_FUER_ANDERE.includes(s.rolle)) {
        await protokoll("auskunft", kA, "abgewiesen", `fremde Person · Rolle ${s.rolle}`, wer);
        return antwort({ fehler: "Auskunft über andere Personen erstellt nur die Leitung.",
          text: absageText(s.rolle) }, 403);
      }
      const mitA = await bestandJetzt();
      if (!mitA) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
      /* Die Person selbst bekommt ihren vollständigen Datensatz; die Leitung
         den Betrieb in ihrer eigenen Sicht — keine Erweiterung der Rechte. */
      const quelle = selbst ? mitA.bestand : bestandFuerRolle(mitA.bestand, s);
      /* P18-6 (mit P18-10 a): die Leitung bekommt die Entwurfszellen der Person in ihrer Lesesicht dazu (dunkel). */
      const mA = selbst ? eigenerMandant(quelle, s) : auskunftQuelleLeitung(eigenerMandant(quelle, s), eigenerMandant(mitA.bestand, s), s);
      if (!mA) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugAus = await vertragsZugriffSperre(store, s, mA.id, kA, wer, "auskunft", antwort, {
        zweck: selbst ? "auskunft_selbst" : "export",
        quelle: "sitzung",
      });
      if (!zugAus.erlaubt) return zugAus.antwort;
      const pid = selbst ? s.person : angefragt;
      const personA = (mA.personen || []).find((x) => x && String(x.id) === String(pid));
      if (!personA) return antwort({ fehler: "Diese Person gibt es im eigenen Betrieb nicht." }, 404);
      const erstellt = new Date().toISOString();
      let zusatz = {};
      if (selbst) {
        const einBetrieb = Array.isArray(mitA.bestand.mandanten) && mitA.bestand.mandanten.length === 1;
        const protokollA = await protokollZurPerson(getStore({ name: "centric-spur" }),
          { raumKennung: kennung(null, s), mandantId: mA.id, personId: personA.id, einBetrieb, personen: mA.personen });
        const push = !!(await store.getMetadata(pushSchluessel(s.bestand, mA.id, personA.id)).catch(() => null));
        const kalender = !!(await store.getMetadata(`feedperson:${s.bestand}:${mA.id}:${personA.id}`).catch(() => null));
        /* Die Sammlungen mit eigenen Einträgen aus der Sicht einer
           Beschäftigten — dieselbe Positivliste wie /api/bestand, also ohne
           Daten Dritter (sicht.mjs). */
        const eigeneSicht = eigenerMandant(bestandFuerRolle(mitA.bestand, { ...s, rolle: "mitarbeiter" }), s);
        /* Das Konto, wenn die Sitzung aus einem stammt (lib/auskunft.mjs). */
        const konto = await kontoFuerAuskunft(store, s);
        const zustellprotokoll = await zustellStatusEigene(store, s.bestand, mA, personA.id).catch(() => []);
        const mailBestaetigtAm = await bestaetigtAm(store, s.bestand, mA.id, personA).catch(() => null);   // E-9
        const aenderungsstand = await standFuerAuskunft(store, s.bestand, personA.id, mA.id).catch(() => null);   // WP-I24
        zusatz = { protokoll: protokollA, push, kalender, mailBestaetigtAm, konto, eigeneSicht, zustellprotokoll, aenderungsstand };
      }
      /* W81 F9: Mit Schalter wirkt der berichtigte Wert (die Sicht der Leitung trägt ihn schon, bestandFuerRolle); dazu Original
         und Berichtigung der Person aus dem gespeicherten Stand. Ohne Schalter unverändert. */
      const mitBerichtigung = modulBerichtigungAn();
      const mRohA = mitBerichtigung ? eigenerMandant(mitA.bestand, s) : null;
      const inhalt = auskunftBauen(mitBerichtigung && selbst ? berichtigungenWirken(mA) : mA, personA, { raum: s.bestand, erstellt,
        umfang: selbst ? "selbst" : "leitung", einsatzNachweise: await nachweiseLesenStreng(store, s.bestand, mA.id),
        planhistorie: await planhistorieLesen(store, s.bestand, mA.id),
        /* Beschlüsse 106/107: eigene Meldungen sieht nur die Person selbst, deshalb nur in ihrer eigenen Auskunft. */
        rueckmeldungen: selbst ? rueckmeldungenFuerPerson(await rueckmeldungenLesen(store, s.bestand, mA.id), personA.id) : [],
        ...zusatz, ...(mRohA ? { berichtigungen: berichtigungenZurPerson(mRohA, personA.id) } : {}) });
      await protokoll("auskunft", kA, "erfolg", `${selbst ? "selbst" : "durch Leitung"} · Person ${personA.id}`, wer);
      return antwort(inhalt, 200, { "content-disposition":
        `attachment; filename="auskunft-${String(personA.id).replace(/[^A-Za-z0-9_-]/g, "_")}-${erstellt.slice(0, 10)}.json"` });
    }
    /* ------------------------- Vollausgabe --------------------------
       Die Datenmitnahme in der Oberfläche gibt CSV-Dateien aus — gut zum
       Weiterverarbeiten, ungeeignet als Sicherung: Sie läuft im Browser, sie
       braucht einen Menschen, und sie gibt nicht alles her.

       Für eine Sicherung außer Haus braucht es einen Weg, der ohne Browser
       auskommt. Ein nächtliches Skript auf einem eigenen Server holt sich
       damit den vollständigen Bestand als eine Datei.

       Zwei Wege hinein: eine angemeldete Sitzung der Organisationsleitung —
       oder ein Sicherungsschlüssel, der nur das hier darf.               */
    if (pfad === "vollausgabe" && req.method === "GET") {
      if ((s.rolle !== "leitung" && !s.nurSicherung) || s.demo)
        return antwort({ fehler: "Nur die Organisationsleitung darf den ganzen Bestand ausgeben.",
          text: absageText(s.rolle) }, 403);
      /* FB5-20: Interaktive Leitungssitzungen brauchen eine frische Anmeldung (< 20 min);
         Sicherungsschlüssel (nurSicherung) bleiben für automatisierte Sicherungen ausgenommen. */
      if (s.rolle === "leitung" && !s.nurSicherung && !frisch(s)) return neuAnmelden();
      const bv = await bremse("vollausgabe", kennung(req, s));
      if (!bv.frei) return zuVielAntwort(bv.wartet);
      const mit = await bestandJetzt();
      if (!mit) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
      /* Der eigene Betrieb, nicht der Raum. Bis Oktober 2026 bekam die
         Leitung eines Betriebs hier die Rohdaten aller Betriebe des Raums. */
      const zielMandantV = s.nurSicherung
        ? (s.mandantId ? ((mit.bestand.mandanten || []).find((x) => x && x.id === s.mandantId) || null) : ((mit.bestand.mandanten || []).length === 1 ? mit.bestand.mandanten[0] : null))
        : eigenerMandant(mit.bestand, s);
      const zielIdV = zielMandantV
        ? String(zielMandantV.id)
        : (s.nurSicherung && s.mandantId ? String(s.mandantId) : null);
      /* W35-31: Nur genuine technische Datensicherungsschlüssel (`zweck === "datensicherung"`)
         sind von der Kunden-Vollausgabe-Freigabe ausgenommen. Kundenexport-Schlüssel (`anbieterwechsel`,
         `einzelfall`, `lohnabrechnung` oder Altbestand ohne Zweck) unterliegen der vollen Freigabepflicht. */
      const istTechnischesBackupV = skIstTechnischeSicherung(s);
      /* § 12: Zentrales Vertragsende-/Exportfenster-Gate für Sitzung und Sicherungsschlüssel.
         Für jede Vollausgabe wird der Vertrag verankert geladen, damit § 13 und § 11 niemals übersprungen werden. */
      const zugV = zielIdV
        ? await vertragsZugriffSperre(store, s, zielIdV, kennung(req, s), wer, "vollausgabe", antwort, {
          zweck: "export",
          quelle: s.nurSicherung ? "sicherungsschluessel" : "sitzung",
          schalterAn: true,
        })
        : { erlaubt: true, vertragLesung: null };
      if (!zugV.erlaubt) return zugV.antwort;
      const hatGeheimCheckV = [...new URL(req.url).searchParams.keys()].some((k) => VOLLAUSGABE_GEHEIM_PARAM.has(k.toLowerCase()));
      if (hatGeheimCheckV) {
        await protokoll("vollausgabe", kennung(req, s), "abgewiesen", "Klartext-Geheimparameter abgewiesen");
        return antwort({ fehler: "Passwörter oder Geheimnisse dürfen nicht als Abfrageparameter übergeben werden.", code: "KLARTEXT_PASSWORT_VERBOTEN" }, 422);
      }
      /* § 13 / W35-31: Automatisierte technische Sicherungen (`skIstTechnischeSicherung(s)`) klar von
         vollständigen Kundenexporten trennen. Alle Kundenexporte verlangen Betreiber-Abwicklung,
         serverseitig vom Betreiber hinterlegte Exportfreigabe, ausdrücklich exportberechtigte Person
         und Bestätigung über einen zweiten Kontaktweg. */
      let prV = null;
      if (!istTechnischesBackupV && zielMandantV) {
        if (zugV.vertragLesung && zugV.vertragLesung.ok === true && zugV.vertragLesung.vertrag) {
          prV = zugV.vertragLesung.vertrag.pilotRichtlinie
            ? { profil: zugV.vertragLesung.vertrag.pilotRichtlinie }
            : null;
        } else {
          prV = await pilotRichtlinieLesen(store, s.bestand, zielMandantV.id, zielMandantV);
        }
        if (prV && prV.fehler) {
          await protokoll("vollausgabe", kennung(req, s), "fehler", `Vertragsrichtlinie nicht lesbar (${prV.grund})`);
          return antwort({ fehler: "Die Vertragsrichtlinie konnte nicht geprüft werden.", code: "VERTRAG_UNGUELTIG" }, 503);
        }
      }
      const { antrag: antragRohV, hatUebergabeParam: hatUebergabeV } = vollausgabeAntragAusAnfrage(req, prV ? prV.profil : null);
      let antragV = antragRohV;
      if (!istTechnischesBackupV) {
        if (!zielIdV) {
          await protokoll("vollausgabe", kennung(req, s), "abgewiesen", "Zielbetrieb fehlt für Exportfreigabe");
          return antwort({ fehler: "Der Zielbetrieb für die Exportfreigabe ist nicht eindeutig.", code: "BETREIBER_FREIGABE_FEHLT" }, 403);
        }
        const vf = await vollausgabeFreigabeLesen(store, s.bestand, zielIdV);
        if (!vf.ok) {
          await protokoll("vollausgabe", kennung(req, s), "fehler", `Exportfreigabe nicht lesbar (${vf.grund})`);
          return antwort({ fehler: "Die hinterlegte Exportfreigabe konnte nicht geprüft werden.", code: "VERTRAG_UNGUELTIG" }, 503);
        }
        const abgleichV = vollausgabeFreigabeAbgleichen(vf.freigabe, antragRohV, new Date().toISOString());
        if (!abgleichV.ok) {
          await protokoll("vollausgabe", kennung(req, s), "abgewiesen", `Exportfreigabe: ${abgleichV.code}`);
          return antwort({ fehler: abgleichV.fehler, code: abgleichV.code }, 403);
        }
        antragV = abgleichV.antrag;
      }
      if (!(prV && prV.profil) && hatUebergabeV) {
        const uePrV = exportUebergabePruefen(antragV.uebergabe);
        if (!uePrV.ok) {
          await protokoll("vollausgabe", kennung(req, s), "abgewiesen", `Übergabe: ${uePrV.code}`);
          return antwort({ fehler: "Der gewählte Export-Übergabeweg erfüllt die Richtlinie #32 nicht.", code: uePrV.code, hinweise: [...uePrV.fehler] }, 403);
        }
        if (uePrV.modus === "verschluesseltes_archiv") {
          await protokoll("vollausgabe", kennung(req, s), "abgewiesen", "Übergabe: ARCHIV_VERSCHLUESSELUNG_NICHT_AKTIV");
          return antwort({
            fehler: "Ein verschlüsselter Archiv-Download ist über GET /api/vollausgabe noch nicht verfügbar. Verschlüsselte Archive werden ausschließlich separat durch den Betreiber bereitgestellt.",
            code: "ARCHIV_VERSCHLUESSELUNG_NICHT_AKTIV",
            hinweise: [
              "GET /api/vollausgabe liefert ausschließlich unverschlüsseltes JSON (Header x-centric-export-verschluesselung: unverschluesselt-json).",
              "Für den Direkt-Download in CENTRIC bitte uebergabeModus=centric_download verwenden.",
            ],
          }, 409, { "x-centric-export-verschluesselung": "unverschluesselt-json" });
        }
      }
      const freigabePflichtV = !istTechnischesBackupV;
      const va = vollausgabeBetrieb(
        mit.bestand,
        s,
        freigabePflichtV
          ? { freigabePflicht: true, pilotRichtlinie: { profil: prV ? prV.profil : null, antrag: antragV } }
          : undefined,
      );
      if (va.verweigert) return antwort({ fehler: va.verweigert, ...(va.code ? { code: va.code } : {}), ...(va.fehler ? { hinweise: va.fehler } : {}) }, va.status);
      /* Nr. 46: Personaldaten nur mit dem Recht export.data der Rolle des Schlüssels (rechte.mjs). */
      if (va.modus === "sicherung" && !darf(s.rolle, "export.data")) {
        await protokoll("vollausgabe", kennung(req, s), "abgewiesen", `Schlüssel · ohne export.data · ${va.betrieb.id}`);
        return antwort({ fehler: "Dieser Schlüssel darf keine Personaldaten ausgeben." }, 403);
      }
      /* S3-04: Keine stille Schein-Verschlüsselung — solange kein serverseitiger Archiv-Verschlüsselungsstream
         existiert, wird verschluesseltes_archiv (auch als Profil-Vorgabe) ehrlich mit 409 abgewiesen. */
      if (va.uebergabe && va.uebergabe.modus === "verschluesseltes_archiv") {
        await protokoll("vollausgabe", kennung(req, s), "abgewiesen", "Übergabe: ARCHIV_VERSCHLUESSELUNG_NICHT_AKTIV");
        return antwort({
          fehler: "Ein verschlüsselter Archiv-Download ist über GET /api/vollausgabe noch nicht verfügbar. Verschlüsselte Archive werden ausschließlich separat durch den Betreiber bereitgestellt.",
          code: "ARCHIV_VERSCHLUESSELUNG_NICHT_AKTIV",
          hinweise: [
            "GET /api/vollausgabe liefert ausschließlich unverschlüsseltes JSON (Header x-centric-export-verschluesselung: unverschluesselt-json).",
            "Für den Direkt-Download in CENTRIC bitte uebergabeModus=centric_download verwenden.",
          ],
        }, 409, { "x-centric-export-verschluesselung": "unverschluesselt-json" });
      }
      const marke = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      const nachweiseV = await nachweiseLesenStreng(store, s.bestand, va.betrieb.id);
      const historieV = planhistorieSicht(await planhistorieLesen(store, s.bestand, va.betrieb.id), va.betrieb.personen);
      await protokoll("vollausgabe", kennung(req, s), "erfolg", s.nurSicherung
        ? `Schlüssel · ${skUmfangAnzeige(s)} · ${typeof s.zweck === "string" ? s.zweck : "ohne Zweck"} · ${va.betrieb.id}`
        : `Sitzung · ${va.betrieb.id}`);
      return antwort({
        centric: "vollausgabe",
        fassung: 2,
        umfang: "betrieb",
        exportArt: istTechnischesBackupV ? "technische_sicherung" : "kunden_vollausgabe",
        /* leitung oder sicherung — die beiden Exportkataloge (sicherungen.mjs) */
        inhalt: va.modus,
        /* Nr. 46: eindeutig für Skripte — enthält die Datei Bank-, Steuer-, Sozialversicherungs- und Lohnangaben? */
        personaldaten: va.modus === "sicherung",
        ...(s.nurSicherung ? { zweck: typeof s.zweck === "string" ? s.zweck : null } : {}),
        erzeugt: new Date().toISOString(),
        raum: s.bestand,
        mandantId: va.betrieb.id,
        stand: mit.stand,
        bestand: { version: mit.bestand.version, stand: mit.bestand.stand, mandanten: [va.betrieb] },
        ...(va.uebergabe ? { uebergabe: va.uebergabe } : {}),
        ...(nachweiseV.length ? { einsatzNachweise: nachweiseV } : {}),
        ...(historieV.length ? { planhistorie: historieV } : {}),
      }, 200, {
        "content-disposition": `attachment; filename="centric-${String(s.bestand).replace(/[^A-Za-z0-9_-]/g, "_")}-${marke}.json"`,
        "x-centric-export-verschluesselung": "unverschluesselt-json",
      });
    }

    /* --------------------- Sicherungsschlüssel ----------------------
       Ein Schlüssel, der genau eines darf: den Bestand lesen. Er kann
       nichts ändern, nichts löschen und sich nicht anmelden. Damit lässt
       sich eine Sicherung einrichten, ohne einen Zugang aus der Hand zu
       geben, der den Betrieb umschreiben könnte.

       Er wird genau einmal gezeigt. Gespeichert ist nur der Hashwert —
       genau wie bei den Zugangscodes.                                  */
    if (pfad === "sicherungsschluessel" && req.method === "POST") {
      if (s.rolle !== "leitung" || s.nurSicherung || s.demo)
        return antwort({ fehler: "Nur die Organisationsleitung darf Sicherungsschlüssel anlegen." }, 403);
      if (!frisch(s)) return neuAnmelden();
      /* Ein Schlüssel ohne Ablauf ist ein Schlüssel, der irgendwann in
         einem alten Skript vergessen wird. Standard 90 Tage; eine längere Laufzeit muss ausdrücklich gewählt werden
         (`tage`), höchstens ein Jahr (Betreiberentscheidung 2026-11-07), je Zweck kürzer (SK_ZWECKE). Bestehende Schlüssel
         bleiben, wie sie sind. Nr. 46: Umfang und Zweck (sicherungsschluessel.mjs skAnlageLesen); ohne Angabe „betrieb". */
      const skAngabe = skAnlageLesen(rumpf);
      if (!skAngabe.ok) return antwort({ fehler: skAngabe.fehler, zwecke: Object.keys(SK_ZWECKE) }, 400);
      const gueltig = skAngabe.tage;
      /* Personaldaten nur mit frischem zweitem Faktor (Konto oder Zugang, wie bei der Berichtigung); eine bestandene
         Bestätigung gilt für dieselbe Sitzung und denselben Zweck fünf Minuten. Ohne eingerichteten Faktor bleibt der
         Schlüssel im Umfang „betrieb" möglich. */
      if (skAngabe.umfang === "personal") {
        if (!darf(s.rolle, "export.data")) {
          await protokoll("sicherungsschluessel", kennung(req, s), "abgewiesen", "anlegen: personal · ohne export.data", wer);
          return antwort({ fehler: "Für einen Schlüssel mit Personaldaten fehlt das Exportrecht." }, 403);
        }
        const skFaktorSchl = `${hash(merkmalAus(req) || "")}|sk-personal|${skAngabe.zweck}`;
        if (!skFaktorFrischGemerkt(skFaktorSchl)) {
          const fSk = await berichtigungFaktorFrisch({ store, k: kennung(req, s), sitzung: s0, code: rumpf && rumpf.zweifaktor });
          if (fSk.ok !== true) {
            await protokoll("sicherungsschluessel", kennung(req, s), "abgewiesen", `anlegen: personal · faktor (${fSk.grund})`, wer);
            if (fSk.status === 429) return zuVielAntwort(fSk.wartet);
            const fehlerSk = fSk.zweifaktor === "einrichten"
              ? "Für einen Schlüssel mit Personaldaten braucht die Leitung einen eingerichteten zweiten Faktor."
              : fSk.fehler;
            return antwort({ fehler: fehlerSk, ...(fSk.zweifaktor ? { zweifaktor: fSk.zweifaktor } : {}) }, fSk.status);
          }
          skFaktorMerken(skFaktorSchl, Date.now());
        }
      }
      /* Seit Oktober 2026 an den Betrieb gebunden, nicht nur an den Raum. */
      const skMit = await bestandJetzt();
      const skOrt = skMit ? eigenerBetrieb(skMit.bestand, s) : null;
      if (!skOrt) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const zugSK = await vertragsZugriffSperre(store, s, skOrt.betrieb.id, kennung(req, s), wer, "sicherungsschluessel", antwort, { zweck: "schreiben" });
      if (!zugSK.erlaubt) return zugSK.antwort;
      /* SI-P1: Der Schlüssel gilt nur, solange sein Ersteller die Leitung dieses Betriebs ist. Eine Sitzung, die weder
         ein Konto noch einen Zugang erkennen lässt (sehr alt), legt keinen an, den später niemand prüfen könnte. */
      const skErsteller = sicherungsschluesselErsteller(s);
      if (!skErsteller) return antwort({ fehler: "Bitte neu anmelden.",
        text: "Diese Anmeldung lässt sich keinem Zugang zuordnen. Mit einer neuen Anmeldung geht es.",
        neuAnmelden: true }, 403);
      /* Höchstens SK_HOECHSTZAHL gleichzeitig aktive Schlüssel je Betrieb. Widerrufene und abgelaufene zählen nicht.
         Bei Erreichen wird abgelehnt; es wird nichts automatisch gelöscht. Die Zählung und das Anlegen laufen je Betrieb
         nacheinander, damit zwei gleichzeitige Anfragen die Grenze nicht gemeinsam überschreiten. */
      return skReihe(`${s.bestand}|${skOrt.betrieb.id}`, async () => {
      const skGehoert = (k) => !!k && k.bestand === s.bestand && k.mandantId === skOrt.betrieb.id;
      let aktiv = 0;
      try {
        const { blobs: skAlle } = await sitzungen().list({ prefix: "sk:" });
        for (const sb of skAlle) {
          const k = await sitzungen().get(sb.key, { type: "json" }).catch(() => null);
          if (!skGehoert(k) || !(Number(k.bis) >= Date.now())) continue;
          /* Mit Vermerk ist er widerrufen (nur das Löschen misslang): erneut löschen, nicht zählen. */
          if (await sitzungen().get(`skw:${sb.key.slice(3)}`, { type: "json" }).catch(() => null)) {
            await schluesselWiderrufen(sb.key, k, "ersteller-berechtigung", { ablage: sitzungen() });
            continue;
          }
          let zaehlt = true;
          try {
            const pr = await sicherungsschluesselPruefen(store, k, { bestandLader: async () => skMit });
            if (!pr.ok && pr.endgueltig) {
              /* Ein Altschlüssel ohne Ersteller gilt nie wieder und zählt nicht; er wird hier nicht gelöscht (nur die
                 Leitung löscht ihn), ein Schlüssel mit Ersteller wird endgültig widerrufen. */
              if (k.ersteller !== undefined && k.ersteller !== null)
                await schluesselWiderrufen(sb.key, k, grundAusPruefung(pr.grund), { ablage: sitzungen() });
              zaehlt = false;
            }
          } catch { /* nicht beurteilbar: zählt mit (die Grenze gilt im Zweifel) */ }
          if (zaehlt) aktiv++;
        }
      } catch {
        return antwort({ fehler: "Die Schlüssel lassen sich gerade nicht zählen.", text: "Bitte versuche es gleich noch einmal." }, 503);
      }
      if (aktiv >= SK_HOECHSTZAHL) {
        await protokoll("sicherungsschluessel", kennung(req, s), "abgewiesen", `anlegen: grenze ${SK_HOECHSTZAHL}`, wer);
        return antwort({ fehler: "Es gibt schon fünf aktive Sicherungsschlüssel.", grenze: SK_HOECHSTZAHL, aktiv,
          text: "Mehr als fünf gleichzeitig sind nicht möglich. Widerrufe einen Schlüssel, den du nicht mehr brauchst, und lege dann einen neuen an. Es wird nichts automatisch gelöscht." }, 409);
      }
      /* Wiederherstellungsschutz: Der Schlüssel trägt die Epoche, die außerhalb der Ablage liegt (schluesselepoche.mjs).
         Lässt sie sich nicht feststellen, wird keiner angelegt (fail-closed). */
      let skEpoche;
      try { ({ epoche: skEpoche } = await schluesselEpoche()); } catch (fehlerE) {
        console.error("Sicherungsschlüssel: Epoche nicht feststellbar:", fehlerE && fehlerE.message ? fehlerE.message : fehlerE);
        await protokoll("sicherungsschluessel", kennung(req, s), "fehler", "anlegen: epoche", wer);
        return antwort({ fehler: "Sicherungsschlüssel lassen sich gerade nicht anlegen.",
          text: "Der Wiederherstellungsschutz ist nicht bereit (Betreiber: CENTRIC_ZUSTAND prüfen)." }, 503);
      }
      const roh = randomBytes(24).toString("base64url");
      const bis = Date.now() + gueltig * 86400000;
      const skSatz = {
        bestand: s.bestand, rolle: "leitung", nurSicherung: true,
        betrieb: skOrt.index, mandantId: skOrt.betrieb.id,
        name: `Sicherungsschlüssel (${s.name || "Leitung"})`,
        ersteller: skErsteller, epoche: skEpoche,
        angelegt: new Date().toISOString(), bis,
        umfang: skAngabe.umfang, zweck: skAngabe.zweck, ...(skAngabe.anmerkung ? { anmerkung: skAngabe.anmerkung } : {}),
      };
      /* Derselbe Maßstab wie beim Lesen, schon jetzt: Ein Schlüssel, der von Anfang an nicht gälte (etwa ein
         Planungszugang, dessen Person im Betrieb Leitung ist), wird gar nicht erst ausgegeben. */
      const skProbe = await sicherungsschluesselPruefen(store, skSatz, { bestandLader: async () => skMit });
      if (!skProbe.ok && skProbe.grund === "sk-epoche-fehler") {
        await protokoll("sicherungsschluessel", kennung(req, s), "fehler", "anlegen: epoche", wer);
        return antwort({ fehler: "Sicherungsschlüssel lassen sich gerade nicht anlegen.",
          text: "Der Wiederherstellungsschutz ist nicht bereit (Betreiber: CENTRIC_ZUSTAND prüfen)." }, 503);
      }
      if (!skProbe.ok) {
        await protokoll("sicherungsschluessel", kennung(req, s), "abgewiesen", `anlegen: ${String(skProbe.grund).slice(0, 32)}`, wer);
        return antwort({ fehler: "Mit diesem Zugang lässt sich kein Sicherungsschlüssel anlegen.",
          text: "Ein Sicherungsschlüssel gilt nur für den Zugang einer Leitung dieses Betriebs." }, 403);
      }
      /* Erst der Raumindex, dann der Schlüssel: Misslingt der Index, entsteht kein Schlüssel, den der Abgleich nicht fände. */
      try {
        await sitzungen().setJSON(raumIndex(s.bestand, hash(roh)), { bestand: s.bestand });
        await sitzungen().setJSON(`sk:${hash(roh)}`, skSatz);
      } catch {
        await sitzungen().delete(raumIndex(s.bestand, hash(roh))).catch(() => {});
        return antwort({ fehler: "Der Schlüssel konnte nicht angelegt werden.", text: "Bitte versuche es gleich noch einmal." }, 503);
      }
      /* Nr. 46: Bei einem einmaligen Export mit Personaldaten erst nach dem Schlüssel die Mitteilung an die Beschäftigten
         (sk-exportmeldung.mjs; Kennung je Schlüssel, ein zweiter Lauf legt nichts doppelt an). Misslingt sie, wird der
         Schlüssel wieder entfernt — es bleibt weder ein Schlüssel ohne Mitteilung noch eine Mitteilung ohne Schlüssel. */
      if (pexportMeldet(skAngabe.zweck)) {
        const skNr = hash(roh).slice(0, 12);
        const skMeldung = await unterRaumsperre(s.bestand, async () => {
          const mitP = await bestandLesenStreng(store, s.bestand);
          const ortP = mitP ? eigenerBetrieb(mitP.bestand, s) : null;
          if (!ortP || ortP.betrieb.id !== skOrt.betrieb.id) return false;
          const { mandant: mP, ids } = pexportMitteilungen(ortP.betrieb, { zweck: skAngabe.zweck, nr: skNr, heute: heuteBerlin() });
          if (!ids.length) return true;
          const ergP = await bestandSchreiben(store, s.bestand,
            { ...mitP.bestand, mandanten: mitP.bestand.mandanten.map((x) => (x === ortP.betrieb ? mP : x)) },
            { erwarteterStand: mitP.stand, durch: s.name || "Sicherungsschlüssel" });
          return !!ergP.ok;
        }).catch(async () => {
          /* Ausgang unklar: Steht die Mitteilung im gespeicherten Stand (oder ausdrücklich in einem
             offenen, lesbaren WAL-Journal, das beim nächsten Zugriff vorwärts eingespielt wird), gilt
             sie als geschrieben — sonst fail-closed Schlüssel widerrufen. */
          const marke = `n-pexport-${skNr}-`;
          const nachP = await bestandLesenStreng(store, s.bestand).catch(() => null);
          if (nachP) {
            const mN = eigenerBetrieb(nachP.bestand, s);
            return !!(mN && Array.isArray(mN.betrieb.nachrichten)
              && mN.betrieb.nachrichten.some((n) => n && String(n.id).startsWith(marke)));
          }
          try {
            const jP = await store.get(journalSchluessel(s.bestand), { type: "json" });
            return !!(jP && typeof jP === "object" && Array.isArray(jP.schritte)
              && jP.schritte.some((st) => st && st.art === "setzen" && st.wert && JSON.stringify(st.wert).includes(marke)));
          } catch {
            return false;
          }
        });
        if (!skMeldung) {
          if (!(await sitzungen().delete(`sk:${hash(roh)}`).then(() => true, () => false)))
            await schluesselWiderrufen(`sk:${hash(roh)}`, skSatz, "von-der-leitung-widerrufen", { ablage: sitzungen() }).catch(() => {});
          await sitzungen().delete(raumIndex(s.bestand, hash(roh))).catch(() => {});
          await protokoll("sicherungsschluessel", kennung(req, s), "fehler", "anlegen: mitteilung", wer);
          return antwort({ fehler: "Der Schlüssel konnte nicht angelegt werden.", text: "Bitte versuche es gleich noch einmal." }, 503);
        }
      }
      await protokoll("sicherungsschluessel", kennung(req, s), "erfolg", `${gueltig} Tage · ${skAngabe.umfang} · ${skAngabe.zweck}`, wer);
      return antwort({ ok: true, schluessel: roh, gueltigBis: new Date(bis).toISOString(),
        tage: gueltig, standardTage: SK_STANDARD_TAGE, hoechstTage: SK_HOECHST_TAGE,
        umfang: skAngabe.umfang, zweck: skAngabe.zweck,
        hinweis: "Dieser Schlüssel erscheint genau einmal. Er darf ausschließlich lesen.",
        warnung: SK_WARNUNG_PASSWORT });
      });
    }

    /* Auflisten und Widerrufen nur für den eigenen Betrieb. Bis Oktober 2026
       genügte derselbe Raum: Die Leitung von A sah die Schlüssel von B und
       konnte sie widerrufen — mit einer beliebig kurzen Kennung als Präfix.
       Ein Schlüssel gehört zum Betrieb über seine Kennung (mandantId, seit
       1f); ältere ohne Kennung nur in einem Raum mit genau einem Betrieb. */
    const schluesselImBetrieb = async () => {
      const mitS = await bestandJetzt();
      const ortS = mitS ? eigenerBetrieb(mitS.bestand, s) : null;
      const einBetrieb = !!(mitS && Array.isArray(mitS.bestand.mandanten) && mitS.bestand.mandanten.length === 1);
      return (k) => !!k && !!ortS && k.bestand === s.bestand
        && (k.mandantId ? k.mandantId === ortS.betrieb.id : einBetrieb);
    };

    if (pfad === "sicherungsschluessel" && req.method === "GET") {
      if (s.rolle !== "leitung" || s.nurSicherung || s.demo)
        return antwort({ fehler: "Nur die Organisationsleitung." }, 403);
      const gehoert = await schluesselImBetrieb();
      const { blobs } = await sitzungen().list({ prefix: "sk:" }).catch(() => ({ blobs: [] }));
      const liste = [];
      let aktivZahl = 0;
      const bestandFuerListe = await bestandJetzt();
      const ortListeSk = bestandFuerListe ? eigenerBetrieb(bestandFuerListe.bestand, s) : null;
      if (ortListeSk) {
        const zugSkListe = await vertragsZugriffSperre(store, s, ortListeSk.betrieb.id, kennung(req, s), wer, "sicherungsschluessel", antwort, { zweck: "lesen" });
        if (!zugSkListe.erlaubt) return zugSkListe.antwort;
      }
      for (const b of blobs) {
        const k = await sitzungen().get(b.key, { type: "json" }).catch(() => null);
        if (!gehoert(k)) continue;
        if (await sitzungen().get(`skw:${b.key.slice(3)}`, { type: "json" }).catch(() => null)) {
          await schluesselWiderrufen(b.key, k, "ersteller-berechtigung", { ablage: sitzungen() });
          continue;                      // steht unten unter den widerrufenen
        }
        /* SI-P1: Wer hat ihn angelegt, und gilt der Ersteller noch? „verwaist" heißt: Der Schlüssel funktioniert
           nicht mehr (Ersteller gesperrt, ausgetreten, herabgestuft) oder hat gar keinen Ersteller (Altschlüssel). */
        let verwaist = true;
        let zaehltAktiv = false;
        let jetztWiderrufen = false;
        try {
          const probe = await sicherungsschluesselPruefen(store, k, { bestandLader: async () => bestandFuerListe });
          verwaist = !probe.ok;
          /* Gleiche Regel wie beim Anlegen: aktiv ist, was nicht abgelaufen und nicht endgültig abgesagt ist
             (nicht beurteilbare Schlüssel zählen im Zweifel mit). */
          zaehltAktiv = (probe.ok || !probe.endgueltig) && Number(k.bis) >= Date.now();
          /* Eine eindeutige Absage wird hier festgehalten, wie beim Gebrauch des Schlüssels: Die Leitung sieht ihn
             ein letztes Mal. Ohne das lebte er wieder auf, wenn das Konto entsperrt oder die Personalliste
             zurückgespielt wird, bevor ihn jemand benutzt. Nur Schlüssel MIT Ersteller: Ein Altschlüssel ohne
             Ersteller kann nie wieder gelten, bei ihm gibt es nichts, was wieder aufleben könnte; er bleibt in der
             Liste, bis die Leitung ihn löscht oder er abläuft. */
          if (!probe.ok && probe.endgueltig && k.ersteller !== undefined && k.ersteller !== null)
            jetztWiderrufen = !!(await schluesselWiderrufen(b.key, k, grundAusPruefung(probe.grund), { ablage: sitzungen() }));
        } catch { verwaist = true; zaehltAktiv = Number(k.bis) >= Date.now(); }
        /* Soeben widerrufen: Der Schlüssel steht unten unter den widerrufenen, nicht noch einmal hier. */
        if (jetztWiderrufen) continue;
        if (zaehltAktiv) aktivZahl++;
        liste.push({ kennung: b.key.slice(3, 11), angelegt: k.angelegt,
          ersteller: (k.ersteller && typeof k.ersteller.name === "string") ? k.ersteller.name : null,
          umfang: skUmfangAnzeige(k), zweck: typeof k.zweck === "string" ? k.zweck : null,
          anmerkung: typeof k.anmerkung === "string" ? k.anmerkung : null,
          verwaist,
          gueltigBis: new Date(k.bis).toISOString(), abgelaufen: k.bis < Date.now() });
      }
      /* Widerrufene Schlüssel bleiben bis zu ihrem ursprünglichen Ablauf in der Liste, mit Grund: Wer eine Sicherung
         betreut, soll sehen, warum sie nicht mehr läuft. */
      const widerrufen = [];
      try {
        const { blobs: vBlobs } = await sitzungen().list({ prefix: "skw:" });
        for (const vb of vBlobs) {
          const v = await sitzungen().get(vb.key, { type: "json" }).catch(() => null);
          if (!v || v.bestand !== s.bestand || !gehoert({ bestand: v.bestand, mandantId: v.mandantId })) continue;
          if (Number.isFinite(v.bis) && v.bis < Date.now()) { await sitzungen().delete(vb.key).catch(() => {}); continue; }
          widerrufen.push({ kennung: vb.key.slice(4, 12), angelegt: v.angelegt, am: v.am,
            ersteller: v.ersteller, grund: v.grund, text: widerrufText(v.grund) });
        }
      } catch { /* die Liste der aktiven Schlüssel gilt trotzdem */ }
      return antwort({ schluessel: liste.sort((a, b) => (a.angelegt < b.angelegt ? 1 : -1)),
        widerrufen: widerrufen.sort((a, b) => (String(a.am) < String(b.am) ? 1 : -1)),
        aktiv: aktivZahl, grenze: SK_HOECHSTZAHL, standardTage: SK_STANDARD_TAGE, hoechstTage: SK_HOECHST_TAGE,
        zwecke: Object.entries(SK_ZWECKE).map(([id, z]) => ({ id, umfang: z.umfang,
          hoechstTage: z.hoechstTage, wiederkehrend: z.wiederkehrend, text: z.text })),
        warnung: SK_WARNUNG_PASSWORT });
    }

    if (pfad === "sicherungsschluessel" && req.method === "DELETE") {
      if (s.rolle !== "leitung" || s.nurSicherung || s.demo)
        return antwort({ fehler: "Nur die Organisationsleitung." }, 403);
      const zielIdSkDel = await zielMandantIdFuerSperre(store, s);
      if (zielIdSkDel) {
        const zugSkDel = await vertragsZugriffSperre(store, s, zielIdSkDel, kennung(req, s), wer, "sicherungsschluessel", antwort, { zweck: "schreiben" });
        if (!zugSkDel.erlaubt) return zugSkDel.antwort;
      }
      const { kennung: kz } = rumpf;
      /* Genau die achtstellige Kennung aus der Liste — keine Präfixsuche. */
      if (!kz || !/^[0-9a-f]{8}$/.test(String(kz)))
        return antwort({ fehler: "Keine gültige Kennung angegeben (acht Zeichen aus der Liste)." }, 400);
      const gehoert = await schluesselImBetrieb();
      const { blobs } = await sitzungen().list({ prefix: `sk:${kz}` }).catch(() => ({ blobs: [] }));
      let weg = 0;
      let misslungen = 0;
      for (const b of blobs) {
        if (b.key.slice(3, 11) !== kz) continue;
        const k = await sitzungen().get(b.key, { type: "json" }).catch(() => null);
        if (!gehoert(k)) continue;           // fremd: wie nicht gefunden
        /* Mit Vermerk: Die Sicherung, die ihn noch benutzt, bekommt eine erkennbare Absage, und er lebt nicht wieder auf. */
        if (await schluesselWiderrufen(b.key, k, "von-der-leitung-widerrufen", { ablage: sitzungen() })) weg++;
        else misslungen++;
      }
      await protokoll("sicherungsschluessel", kennung(req, s), misslungen ? "fehler" : "widerrufen", `${weg}${misslungen ? ` (${misslungen} nicht)` : ""}`, wer);
      /* Ein Widerruf, der nicht gespeichert werden konnte, ist kein Erfolg: Der Schlüssel gälte weiter. */
      if (misslungen) return antwort({ fehler: "Der Widerruf konnte nicht gespeichert werden.",
        text: "Der Schlüssel gilt weiter. Bitte versuche es gleich noch einmal.", widerrufen: weg }, 503);
      return antwort({ ok: true, widerrufen: weg });
    }

    /* -------------------------- Sicherungskopien --------------------- */
    /* Bis Oktober 2026 durfte jede angemeldete Rolle beides, ohne Bremse,
       und gesichert wurde der ganze Raum. Jetzt: Leitung (und der eigene
       Probierraum), nur der eigene Betrieb, gebremst und protokolliert. */
    if (pfad === "sicherung" && req.method === "POST") {
      if (!SICHERUNG_ROLLEN.includes(s.rolle))
        return antwort({ fehler: "Sicherungen legt die Leitung an.", text: absageText(s.rolle) }, 403);
      const vorab = await bestandJetzt();
      if (!vorab) return antwort({ fehler: "Kein Bestand vorhanden." }, 404);
      const ortVorab = eigenerBetrieb(vorab.bestand, s);
      if (!ortVorab) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      const bS = await bremse("sicherung", `${s.bestand}:${ortVorab.betrieb.id}`);
      if (!bS.frei) return zuVielAntwort(bS.wartet);
      let marke = "";
      /** @type {any} */
      let fehlerS = null;
      /* Die Momentaufnahme unter der Sperre des Raums und streng gelesen:
         Ohne Sperre konnte sie mitten in einen Schreibvorgang fallen — Kern
         und erster Monat schon neu, zweiter Monat noch alt —, und ohne
         strenges Lesen fehlte einer unlesbaren Scherbe still in der
         Sicherung. Eine Sicherung, die keinen Stand abbildet, den es je gab,
         ist im Ernstfall wertlos. */
      const ort = await unterRaumsperre(s.bestand, async () => {
        const mit = await bestandLesenStreng(store, s.bestand);
        const o = mit ? eigenerBetrieb(mit.bestand, s) : null;
        if (!o) return null;
        const zugSich = await vertragsZugriffSperre(store, s, o.betrieb.id, kennung(req, s), wer, "sicherung", antwort, { zweck: "schreiben" });
        if (!zugSich.erlaubt) return { verweigertAntwort: zugSich.antwort };
        /* Betreiberentscheidung 2026-11-26 (A): Ein Fehler der manuellen Sicherung geht sichtbar an den Aufrufer
           (eigene Antwort statt des allgemeinen „Serverfehler“); Lese- und Sperrfehler laufen weiter nach außen. */
        try {
          marke = await sicherungAnlegen(store, s.bestand,
            betriebsSicherung(mit.bestand, o, { stand: mit.stand, durch: s.name || null,
              einsatzNachweise: await nachweiseLesenStreng(store, s.bestand, o.betrieb.id) }),
            { metadata: { zeit: new Date().toISOString(), durch: s.name || null,
              mandantId: o.betrieb.id, rolle: s.rolle } });
        } catch (e) { fehlerS = e; }
        return o;
      });
      if (!ort) return antwort({ fehler: "Kein Betrieb vorhanden." }, 404);
      if (ort.verweigertAntwort) return ort.verweigertAntwort;
      if (fehlerS) {
        await protokoll("sicherung", kennung(req, s), "fehler",
          `${ort.betrieb.id} · Sicherung fehlgeschlagen (${String(fehlerS && fehlerS.code || "Fehler").slice(0, 40)})`, wer);
        console.error(`Manuelle Sicherung (${s.bestand}) fehlgeschlagen: ${String(fehlerS && fehlerS.message || fehlerS).slice(0, 200)}`);
        return antwort({ fehler: "Die Sicherung konnte nicht angelegt werden.",
          text: "Es wurde keine Sicherung angelegt; der Bestand ist unverändert. Bitte später erneut versuchen oder den Betreiber verständigen.",
          code: "SICHERUNG_FEHLGESCHLAGEN" }, 503);
      }
      await protokoll("sicherung", kennung(req, s), "erfolg", `${ort.betrieb.id} · ${marke}`, wer);
      await sicherungenAusduennen(store, s.bestand);
      return antwort({ ok: true, marke });
    }
    if (pfad === "sicherungen" && req.method === "GET") {
      if (!SICHERUNG_ROLLEN.includes(s.rolle))
        return antwort({ fehler: "Sicherungen sieht die Leitung.", text: absageText(s.rolle) }, 403);
      const mit = await bestandJetzt();
      const ort = mit ? eigenerBetrieb(mit.bestand, s) : null;
      if (!ort) return antwort({ sicherungen: [] });
      const zugSichListe = await vertragsZugriffSperre(store, s, ort.betrieb.id, kennung(req, s), wer, "sicherungen", antwort, { zweck: "lesen" });
      if (!zugSichListe.erlaubt) return zugSichListe.antwort;
      const { blobs } = await store.list({ prefix: `sicherung:${s.bestand}:` });
      const liste = [];
      for (const b of blobs) {
        const meta = await store.getMetadata(b.key).catch(() => null);
        const e = listenEintrag(b.key.split(":").pop(), meta?.metadata, ort.betrieb.id);
        if (e) liste.push(e);
      }
      return antwort({ sicherungen: liste.sort((a, b) => b.marke.localeCompare(a.marke)) });
    }

    /* --------------------------- Wiederherstellen -------------------- */
    /* Eine Sicherung, die sich nicht einspielen lässt, ist Speicherverbrauch
       mit gutem Gewissen. Bis hierher listete „sicherungen" nur Zeitmarken;
       einen Weg zurück gab es nicht.

       Vor dem Einspielen wird der jetzige Stand gesichert — sonst tauscht
       man einen Verlust gegen den nächsten. */
    if (pfad === "wiederherstellen" && req.method === "POST") {
      /* Bis Oktober 2026 spielte das den ganzen Raum zurück — alle Betriebe,
         Reihenfolge, Rollen, Vertragsfelder, Protokolle — an jeder Prüfung
         des Schreibwegs vorbei, und ohne Rücksicht auf inzwischen
         Gespeichertes. Jetzt: nur die Leitung, nur der eigene Betrieb an
         seiner Stelle, mit Rollen- und Vertragsschutz (lib/sicherungen.mjs)
         und nur auf den Stand, den sie zuletzt gesehen hat. */
      if (!WIEDERHERSTELLEN_ROLLEN.includes(s.rolle) || s.demo)
        return antwort({ fehler: "Wiederherstellen darf nur die Leitung.",
          text: absageText(s.rolle) }, 403);
      if (!frisch(s)) return neuAnmelden();
      const kW = kennung(req, s);
      /* Delta-Review #419: Beginn der Anfrage (Gesamtgrenze unten) und prozessweite Obergrenze gleichzeitiger
         Wiederherstellungs-Prüfungen — vor der Bremse, damit ein belegter Prozess keinen Versuch verbraucht. */
      const t0W = performance.now();
      if (wiederherstellenLaufend >= WIEDERHERSTELLEN_GRENZEN.gleichzeitig)
        return antwort({ fehler: "Gerade laufen andere Wiederherstellungen.",
          text: "Es wurde nichts zurückgespielt, und der Versuch zählt nicht. Bitte in einigen Minuten noch einmal versuchen.",
          code: "WIEDERHERSTELLEN_BELEGT" }, 503, { "retry-after": "60" });
      wiederherstellenLaufend++;
      let platzFrei = false;
      const platzFreigeben = () => { if (!platzFrei) { platzFrei = true; wiederherstellenLaufend--; } };
      try {
      const bW = await bremse("schreiben", kW);
      if (!bW.frei) return zuVielAntwort(bW.wartet);
      const bW2 = await bremse("wiederherstellen", kW);
      if (!bW2.frei) return zuVielAntwort(bW2.wartet);

      const { marke, etag: etagW } = rumpf;
      if (!marke || !MARKE.test(String(marke)))
        return antwort({ fehler: "Keine gültige Marke." }, 400);

      /* Den zurückzuspielenden Stand aus einem gelesenen Stand bauen und prüfen (Form, Orte). Zweimal benutzt:
         vor der Raumsperre für die Fachprüfung (P2-21) und unter der Sperre für den Tausch. Zurück kommt
         entweder eine fertige Antwort ({ ende }) oder der Stand ({ w }). */
      const vorbereiten = async (jetztGelesen, befunde = null) => {
        if (!jetztGelesen) return { ende: antwort({ fehler: "Kein Bestand vorhanden." }, 404) };
        if (etagW === undefined || etagW === null || String(etagW) !== String(jetztGelesen.stand))
          return { ende: antwort({ fehler: "konflikt",
            text: "Der Bestand hat sich geändert. Bitte neu laden und die Wiederherstellung erneut bestätigen.",
            etag: jetztGelesen.stand }, 409) };

        /* Offene Korrekturrevision (WP-16c): kein Zurückspielen, das Ist und Abschlüsse still verändert. */
        if ((jetztGelesen.bestand.mandanten || []).some(hatOffeneKorrektur)) {
          await protokoll("schreiben", kW, "abgewiesen", "Wiederherstellen: Korrektur offen", wer);
          return { ende: antwort({ fehler: "Es läuft eine Korrektur nach dem Lohnexport. Wiederherstellen ist erst nach ihrem Abschluss möglich.", code: "KORREKTUR_OFFEN" }, 409) };
        }
        const alt2 = await store.get(`sicherung:${s.bestand}:${marke}`, { type: "json" });
        if (!alt2) return { ende: antwort({ fehler: "Diese Sicherung gibt es nicht." }, 404) };
        const metaW = await store.getMetadata(`sicherung:${s.bestand}:${marke}`).catch(() => null);

        const w = betriebWiederherstellen(jetztGelesen.bestand, alt2, s,
          { marke, sicherungsZeit: metaW?.metadata?.zeit || alt2.erzeugt || null,
            automatisch: metaW?.metadata?.automatisch === "ja",
            zeitquelle: metaW?.metadata?.zeitquelle === "lesezeit" ? "lesezeit" : null, befunde,
            /* W94 F13: Ist-Zeiten aus der Sicherung nur auf dem Ausnahmeweg Datenrettung (ohne gültige Freigabe unten 403). */
            istAusSicherung: rumpf.datenrettung === true });
        if (w.verweigert) {
          await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: ${w.verweigert}`, wer);
          return { ende: antwort({ fehler: "Wiederherstellung nicht möglich.", text: w.verweigert }, w.status) };
        }
        w.bestand = personenAngleichen(uebergabenAngleichen(w.bestand));
        /* S-4 (loeschbuch.mjs, CENTRIC_LOESCHBUCH): Dokumentierte Löschungen seit der Sicherung gehen VOR dem Schreiben
           mit — der zurückgespielte Stand ist nie ohne sie sichtbar. Buch nicht prüfbar: nichts zurückgespielt (503). */
        const lb = await bestandVorFreigabe(store, s.bestand, w.bestand);
        if (!lb.ok) {
          await protokoll("loeschbuch", kW, "abgewiesen", `wiederherstellen ${marke}: Löschbuch nicht prüfbar`, wer);
          return { ende: antwort({ fehler: "Wiederherstellung nicht möglich.",
            text: "Es ließ sich nicht nachweisen, dass alle Löschungen seit dieser Sicherung angewandt würden. Es wurde nichts zurückgespielt.",
            code: "LOESCHBUCH" }, 503) };
        }
        w.bestand = lb.bestand;
        /* E-15, W10 H-2: Eine Sicherung ohne Bedarf je Einheit oder ohne Tageszuordnung (älter als E-15) löscht den
           heutigen Stand nicht still; ausdrücklich Geleertes steht in der Sicherung als {} und kommt so zurück. */
        einheitenBedarfAngleichen(w.bestand, jetztGelesen.bestand);
        einsatzbereicheAngleichen(w.bestand, jetztGelesen.bestand, { nurBekannte: true });
        einsatzortAmAngleichen(w.bestand, jetztGelesen.bestand, { nurBekannte: true });
        const form = pruefeGestalt(w.bestand, { vorher: jetztGelesen.bestand });
        if (!form.ok)
          return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", text: form.grund }, 422) };
        /* Geänderte Standort- und Einsatzortangaben müssen gültig sein (Wertebereiche, Quelle, Art). */
        const ortW = bestandStandorteFehler(jetztGelesen.bestand, w.bestand)
          || bestandEinsatzortAmFehler(jetztGelesen.bestand, w.bestand);
        if (ortW) return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", text: ortW }, 422) };
        /* E-3: Geänderte betriebliche Grenzen nur mit Grundlage und nie über dem Gesetz (unverändert blockiert nie). */
        const grenzW = bestandGrenzenFehler(jetztGelesen.bestand, w.bestand);
        if (grenzW) return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", code: GRENZE_UNGUELTIG_CODE, text: grenzW.grund, feld: grenzW.feld }, 422) };
        const ortJetztW = eigenerBetrieb(personenAngleichen(jetztGelesen.bestand), s);
        let ortNeuW = eigenerBetrieb(w.bestand, s);
        if (!ortJetztW || !ortNeuW)
          return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", text: "Der eigene Betrieb ist nicht prüfbar." }, 422) };
        /* W78 P6 (5) [S], Restore Variante B (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md:23, P2-26 B): Wirkt die Planwirkung für
           diesen Betrieb, kommen die Schichtmodelle der geschützten Tage (bis heute, abgeschlossene und freigegebene Monate)
           aus dem jetzigen Stand, die Zukunft aus der Sicherung. Lässt sich das nicht sicher zusammensetzen: nichts
           zurückgespielt (409), Ausnahmeweg Datenrettung. Mit `datenrettung: true` nur mit gültiger Freigabe eines Verwalters
           (zweiter Faktor, /einrichten/datenrettung) — dann die Sicherung ganz; ohne Freigabe 403, nie still Variante B. */
        let schutz = null, rettung = null;
        if (rumpf.datenrettung === true) {
          rettung = await datenrettungGueltig(store, s.bestand, { betrieb: String(ortNeuW.betrieb.id), marke: String(marke) });
          if (!rettung) {
            await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Datenrettung ohne gültige Freigabe`, wer);
            return { ende: antwort({ fehler: "Für diese Wiederherstellung liegt keine gültige Freigabe zur Datenrettung vor.",
              text: "Es wurde nichts zurückgespielt. Die Freigabe erteilt der Betreiber für diesen Betrieb und diese Sicherung (höchstens eine Stunde, einmalig).",
              code: "DATENRETTUNG_FEHLT" }, 403) };
          }
        } else if (schichtmodellWirkungWirksam() && wirkungsbeginnServer(ortJetztW.betrieb)) {
          schutz = wiederherstellungGeschuetztBehalten(ortJetztW.betrieb, ortNeuW.betrieb, heuteBerlin());
          if ("fehler" in schutz) {
            await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Variante B nicht möglich (${schutz.fehler.code})`, wer);
            return { ende: antwort({ fehler: "Die geschützten Schichtmodell-Tage lassen sich mit dieser Sicherung nicht erhalten.",
              text: `Es wurde nichts zurückgespielt. ${schutz.fehler.text} Eine vollständige Rückkehr zu dieser Sicherung ist nur als Datenrettung mit Freigabe des Betreibers möglich.`,
              code: "WIEDERHERSTELLEN_GESCHUETZT" }, 409) };
          }
          const neuM = schutz.mandant, altId = ortNeuW.betrieb.id;
          w.bestand = { ...w.bestand, mandanten: w.bestand.mandanten.map((x) => (x && x.id === altId ? neuM : x)) };
          ortNeuW = eigenerBetrieb(w.bestand, s);
          if (!ortNeuW) return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", text: "Der eigene Betrieb ist nicht prüfbar." }, 422) };
        }
        /* W87 F15 (Betreiberentscheidung 04.12.2026 19:00, bestätigt): Auch die Betriebsfolge (Zyklus, Anker, Einheiten) ändert
           eine normale Rücksicherung nicht still — für Personen mit und ohne eigenes Modell, mit und ohne Planwirkung.
           Einheitenzuordnung: bis zur Grenze die jetzige, ab ihr die der Sicherung. Andere Betriebsfolge einer benutzten
           Einheit oder nicht sicher zusammensetzbar: 409, nichts zurückgespielt. Der Ausnahmeweg Datenrettung bleibt. */
        if (!rettung) {
          const folge = wiederherstellungBetriebsfolge(ortJetztW.betrieb, ortNeuW.betrieb, heuteBerlin());
          if ("fehler" in folge) {
            await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Betriebsfolge nicht zusammensetzbar`, wer);
            return { ende: antwort({ fehler: "Die Betriebsfolge der geschützten Tage lässt sich mit dieser Sicherung nicht erhalten.",
              text: `Es wurde nichts zurückgespielt. ${folge.fehler.text} Eine vollständige Rückkehr zu dieser Sicherung ist nur als Datenrettung mit Freigabe des Betreibers möglich.`,
              code: folge.fehler.code }, 409) };
          }
          if (folge.mandant !== ortNeuW.betrieb) {
            const neuF = folge.mandant, idF = ortNeuW.betrieb.id;
            w.bestand = { ...w.bestand, mandanten: w.bestand.mandanten.map((x) => (x && x.id === idF ? neuF : x)) };
            ortNeuW = eigenerBetrieb(w.bestand, s);
            if (!ortNeuW) return { ende: antwort({ fehler: "Diese Sicherung ist unbrauchbar.", text: "Der eigene Betrieb ist nicht prüfbar." }, 422) };
          }
        }
        /* Abdruck der Sicherung: Der Bericht gilt nur für genau diese Sicherung (Delta-Review #419). */
        const abdruck = createHash("sha256").update(JSON.stringify(alt2)).digest("hex");
        /* Wirkungsbeginn der Sicherung, roh (betriebWiederherstellen behält Felder außerhalb VOLL_BETRIEB ohnehin aus dem jetzigen Stand). */
        const sicherRohW = betriebAusSicherung(alt2, ortJetztW.betrieb.id);
        return { w, ortJetztW, ortNeuW, abdruck, schutz, rettung, sicherRohW, nachweiseGesichert: alt2.einsatzNachweise };
      };

      /* P2-21 (Empfehlung B, ENTSCHEIDUNGSLISTE): Fachprüfung der zurückgespielten Einteilungen mit derselben
         Rechnung wie beim Speichern (Ruhezeit, Schutzregeln, Qualifikation, Höchstzahl, Mindestbesetzung) —
         als Bericht, nicht als Sperre: Die Datenrettung bleibt möglich, die neuen Befunde (Anzahl je Regel,
         ohne Person, Tag oder Merkmal) stehen in der Antwort, im Betriebsprotokoll und im Serverprotokoll.
         Review #419 (Auflage 1): Die Prüfung rechnet VOR der Raumsperre mit eigenem Zeitbudget
         (WIEDERHERSTELLEN_BUDGET_MS) — andere Schreiber desselben Raums warten nicht. Unter der Sperre gilt der
         Bericht nur für genau den geprüften Stand (Stand gleich, sonst 409 wie bisher).
         Fail-closed: Rechnet die Prüfung nicht zu Ende (Zeitbudget, Fehler), wird nichts zurückgespielt. Der
         Versuch zählt zur Bremse „wiederherstellen" (5 je Stunde): Ein nicht gezählter Abbruch erlaubte beliebig
         viele 30-s-Rechnungen. Notweg für sehr große Abweichungen: docs/BETRIEB-SICHERUNG.md (Betreiber, Ablage).
         Der zurückgespielte Stand selbst (Ist, Abschlüsse, Abrechnung) bleibt unverändert; Sperren wie beim
         Speichern (Option C′) ist Betreiberentscheidung. */
      const vor = await vorbereiten(await bestandLesenStreng(store, s.bestand));
      if ("ende" in vor) return vor.ende;
      const gepruefterStand = String(etagW);
      let fachW = null;
      try { fachW = await wiederherstellungsPruefung(vor.ortJetztW.betrieb, vor.ortNeuW.betrieb); }
      catch { fachW = null; await protokoll("fehler", kW, "wiederherstellen", "Fachprüfung: Ausnahme beim Rechnen").catch(() => {}); }
      if (!fachW || !("bericht" in fachW)) {
        await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Fachprüfung nicht abgeschlossen`, wer);
        return antwort({ fehler: "Die Fachprüfung dieser Wiederherstellung ist nicht fertig geworden.",
          text: "Es wurde nichts zurückgespielt. Mit dieser Sicherung bricht ein erneuter Versuch voraussichtlich wieder ab, "
            + "und jeder Versuch zählt zur Grenze von fünf Wiederherstellungen je Stunde. Bitte den Betreiber verständigen "
            + "(Notweg über die Ablage).",
          code: "FACHPRUEFUNG_OFFEN" }, 503);
      }
      const berichtW = fachW.bericht;
      const berichtZeileW = wiederherstellungsBerichtZeile(berichtW);
      /* P18-6 b (M-13): die Befunde dieser einen Prüfung gehen unter der Sperre als Parameter hinein (gleicher Stand). */
      const befundeW = { sperrend: berichtW.sperrend, warnend: Math.max(0, berichtW.einteilungen - berichtW.sperrend),
        orte: Array.isArray(fachW.sperrendeOrte) ? fachW.sperrendeOrte : [] };
      platzFreigeben();                                                     // die teure Rechnung ist vorbei

      /* Unter der Sperre des Raums: Die Prüfung „Stand unverändert", die
         Sicherung des jetzigen Stands und der Tausch bilden eine Folge.
         Ohne Sperre konnte zwischen Prüfung und Tausch jemand speichern —
         seine Arbeit fehlte dann in der Sicherung „vor Wiederherstellung". */
      return await unterRaumsperre(s.bestand, async () => {
        /* Fünfter Review B-1: Lesezeit des Stands, der unten als „vor Wiederherstellung" gesichert wird. */
        const lesezeitW = new Date().toISOString();
        const jetztGelesen = await bestandLesenStreng(store, s.bestand);
        /* Der Bericht gilt nur für genau den geprüften Stand (Review #419, Auflage 1). */
        if (jetztGelesen && String(jetztGelesen.stand) !== gepruefterStand)
          return antwort({ fehler: "konflikt",
            text: "Der Bestand hat sich geändert. Bitte neu laden und die Wiederherstellung erneut bestätigen.",
            etag: jetztGelesen.stand }, 409);
        const unter = await vorbereiten(jetztGelesen, befundeW);
        if ("ende" in unter) return unter.ende;
        const { w, ortNeuW } = unter;
        const zugW = await vertragsZugriffSperre(store, s, unter.ortJetztW.betrieb.id, kW, wer, "wiederherstellen", antwort, { zweck: "schreiben" });
        if (!zugW.erlaubt) return zugW.antwort;
        if (unter.abdruck !== vor.abdruck)
          return antwort({ fehler: "konflikt",
            text: "Die Sicherung hat sich während der Prüfung geändert. Es wurde nichts zurückgespielt. Bitte neu laden und erneut bestätigen.",
            etag: jetztGelesen.stand }, 409);
        /* Delta-Review #419 (Auflage 2): Prüfung + Warten auf die Raumsperre + Lesen dürfen die Proxy-Grenze (60 s)
           nicht reißen. Ist die Gesamtgrenze erreicht, VOR dem Schreiben abbrechen — dann ist sicher nichts geändert. */
        if (performance.now() - t0W > WIEDERHERSTELLEN_GRENZEN.gesamtMs) {
          await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Zeitgrenze vor dem Schreiben`, wer);
          return antwort({ fehler: "Die Wiederherstellung hat zu lange gedauert.",
            text: "Es wurde nichts zurückgespielt (abgebrochen vor dem Schreiben). Meist war gerade viel zu speichern. "
              + "Bitte später noch einmal versuchen; der Versuch zählt zur Grenze von fünf Wiederherstellungen je Stunde.",
            code: "WIEDERHERSTELLEN_ZEIT" }, 503);
        }
        /* P2-26 (Betreiberentscheidung 2026-11-25: A): Schichtmodell-Zuordnungen kommen wie in der Sicherung zurück (keine
           Sperre, Datenrettung bleibt möglich), aber nachvollziehbar — Anzahl der Personen mit geändertem Modell an
           geschützten Tagen in Antwort und Betriebsprotokoll, je Änderung eine Zeile im Serverprotokoll (nur Kennungen). */
        const zuordW = wiederherstellungZuordnungen(unter.ortJetztW.betrieb, ortNeuW.betrieb, heuteBerlin());
        let zuordZeileW = zuordW.personenGeschuetzt
          ? ` · Schichtmodell-Zuordnungen an geschützten Tagen geändert: ${zuordW.personenGeschuetzt} Person(en)` : "";
        /* W78 P6 (5): Variante B bzw. Datenrettung — sichtbar für die Leitung (Betriebsprotokoll) und im Serverprotokoll. */
        const { schutz: schutzW, rettung: rettungW } = unter;
        /** @type {any} */ let zuordBerichtW = zuordW.personenGeschuetzt ? { ...zuordW } : null;
        let spurZusatzW = "";
        if (schutzW && !("fehler" in schutzW) && (schutzW.personenBehalten || schutzW.modelleBehalten)) {
          zuordBerichtW = { ...(zuordBerichtW || {}), variante: "B", grenze: schutzW.grenze,
            personenBehalten: schutzW.personenBehalten, modelleBehalten: schutzW.modelleBehalten };
          zuordZeileW += ` · Schichtmodelle (Variante B): geschützte Tage aus dem jetzigen Stand: ${schutzW.personenBehalten} Person(en),`
            + ` ${schutzW.modelleBehalten} Modell(e), Sicherung ab ${schutzW.grenze}`;
          spurZusatzW = ` · Variante B: ${schutzW.personenBehalten} Person(en), ${schutzW.modelleBehalten} Modell(e) behalten, ab ${schutzW.grenze}`;
        }
        if (rettungW) {
          zuordBerichtW = { ...(zuordBerichtW || {}), variante: "datenrettung", personenGeschuetzt: zuordW.personenGeschuetzt };
          /* W96: ausdrücklich auch die Ist-Zeiten (W94 F13: nur dieser Weg dreht sie zurück), mit ihrer Zahl. */
          const istN = w.istZeiten ? w.istZeiten.anzahl : 0;
          zuordZeileW += ` · Datenrettung mit Betreiberfreigabe ${rettungW.durch}: Schichtmodelle und Ist-Zeiten wie in der Sicherung`
            + ` (${istN} Ist-Zeit(en) übernommen). Grund: ${rettungW.grund}`;
          spurZusatzW = ` · Datenrettung mit Betreiberfreigabe ${rettungW.durch} (${zuordW.personenGeschuetzt} Person(en) an geschützten Tagen;`
            + ` Ist-Zeiten wie in der Sicherung: ${istN})`;
        }
        /* Festgeschriebener Wirkungsbeginn und Nachweis: bestandSchreiben behält den jetzigen (wirkungsbeginnFestschreiben);
           weicht die Sicherung ab, wird das gemeldet — nie still übernommen oder zurückgesetzt. */
        const wbFelder = (/** @type {any} */ x) => JSON.stringify([x && x.schichtmodellWirkungAb, x && x.schichtmodellWirkungNachweis]);
        const wirkungsbeginnBehaltenW = Object.prototype.hasOwnProperty.call(unter.ortJetztW.betrieb, "schichtmodellWirkungAb")
          && wbFelder(unter.ortJetztW.betrieb) !== wbFelder(unter.sicherRohW);
        if (wirkungsbeginnBehaltenW) {
          zuordZeileW += " · Wirkungsbeginn: der festgeschriebene bleibt (Sicherung weicht ab)";
          spurZusatzW += " · Wirkungsbeginn behalten";
        }
        /* Sichtbar für die Leitung: im Eintrag „wiederhergestellt" des Betriebsprotokolls (nur neuer Eintrag). */
        w.bestand = { ...w.bestand, mandanten: w.bestand.mandanten.map((m) => (m && m.id === ortNeuW.betrieb.id
          && Array.isArray(m.protokoll) && m.protokoll[0]
          && typeof m.protokoll[0].id === "string"
          && (m.protokoll[0].id === `w-${marke}` || (m.protokoll[0].id.startsWith(`w-${marke}-`) && /^\d+$/.test(m.protokoll[0].id.slice(`w-${marke}-`.length))))
          ? { ...m, protokoll: [{ ...m.protokoll[0], text: `${m.protokoll[0].text} · ${berichtZeileW}${zuordZeileW}`.slice(0, 600) }, ...m.protokoll.slice(1)] }
          : m)) };
        /* Auditierbar, bevor getauscht wird: Bericht im Serverprotokoll. */
        await protokoll("schreiben", kW, "pruefung", `wiederherstellen ${marke}: ${berichtZeileW}`.slice(0, 400), wer);

        /* W78 Nacharbeit (Opus zu P6 (5), Low a): Die Freigabe zur Datenrettung wird VOR dem ersten Schreiben verbraucht
           (unter der Raumsperre). Scheitert das, wird nichts geschrieben (fail-closed, 503) — so gibt es nie eine
           erfolgreiche Wiederherstellung mit noch brauchbarer Freigabe. V17: Scheitert es danach nachweislich vor dem
           Schreiben (Sicherung davor, Konflikt, Zugänge nicht beendet, Speicherschutz der laufenden Korrektur), wird sie
           zurückgelegt; bei unklarem Ausgang bleibt sie verbraucht. */
        const freigabeZuruecklegen = async () => {
          if (!rettungW) return;
          try {
            if (await datenrettungZuruecklegen(store, s.bestand, rettungW))
              await protokoll("schreiben", kW, "erfolg", `wiederherstellen ${marke}: Datenrettung, Freigabe zurückgelegt`, wer);
          }
          catch { await protokoll("schreiben", kW, "fehler", `wiederherstellen ${marke}: Datenrettung, Freigabe nicht zurückgelegt`, wer); }
        };
        if (rettungW) {
          try { await datenrettungVerbrauchen(store, s.bestand); }
          catch {
            await protokoll("schreiben", kW, "abgewiesen", `wiederherstellen ${marke}: Datenrettung, Freigabe nicht verbrauchbar`, wer);
            return antwort({ fehler: "Die Freigabe zur Datenrettung ließ sich nicht als verbraucht kennzeichnen.",
              text: "Es wurde nichts zurückgespielt. Bitte später erneut versuchen oder den Betreiber verständigen.",
              code: "DATENRETTUNG_NICHT_VERBRAUCHT" }, 503);
          }
        }
        /* Erst den jetzigen Stand wegschreiben, dann tauschen. Betreiberentscheidung 2026-11-26 (A): Diese
           Sicherung ist der Rückweg der Wiederherstellung — scheitert sie, wird nicht getauscht (fail-closed). */
        try {
          await sicherungAnlegen(store, s.bestand, jetztGelesen.bestand,
            { metadata: { zeit: lesezeitW,
              durch: `automatisch vor Wiederherstellung von ${marke}`, automatisch: "ja", zeitquelle: "lesezeit" } });
        } catch (e) {
          await freigabeZuruecklegen();
          await protokoll("schreiben", kW, "abgewiesen",
            `wiederherstellen ${marke}: Sicherung fehlgeschlagen, Änderung nicht durchgeführt`, wer);
          console.error(`Sicherung vor Wiederherstellung (${s.bestand}) fehlgeschlagen, nichts zurückgespielt: ${String(e && /** @type {any} */ (e).message || e).slice(0, 200)}`);
          return antwort({ fehler: "Die Sicherung des jetzigen Stands ließ sich nicht anlegen.",
            text: "Es wurde nichts zurückgespielt. Ohne diese Sicherung gäbe es keinen Weg zurück zum jetzigen Stand. "
              + "Bitte später erneut versuchen oder den Betreiber verständigen; der Versuch zählt zur Grenze von fünf "
              + "Wiederherstellungen je Stunde.",
            code: "SICHERUNG_FEHLGESCHLAGEN" }, 503);
        }
        await sicherungenAusduennen(store, s.bestand);

        const ergW = await bestandSchreiben(store, s.bestand, w.bestand, {
          erwarteterStand: jetztGelesen.stand, neueEpoche: true,   // WP-48.2: offene Teilstände laden neu
          durch: `${s.name || "unbekannt"} · wiederhergestellt aus ${marke}` }).catch(async (e) => {
            /* Beide Abbrüche kommen aus bestandSchreiben vor dem Festschreiben: nichts zurückgespielt. */
            if (e && [ZUGANG_NICHT_BEENDET, KORREKTUR_SPEICHER].includes(/** @type {any} */ (e).code)) await freigabeZuruecklegen();
            throw e;
          });
        if (!ergW.ok) {
          await freigabeZuruecklegen();
          await protokoll("schreiben", kW, "konflikt", `wiederherstellen ${marke}`, wer);
          return antwort({ fehler: "konflikt",
            text: "Während der Wiederherstellung hat jemand gespeichert. Bitte neu laden.",
            etag: ergW.stand }, 409);
        }
        /* N08C: Nachweise aus der Sicherung nur ergänzen (nie ersetzen oder entfernen), nach dem Tausch des Bestands. */
        try {
          const heuteW = heuteBerlin();
          const regelnW = await aktiveLoeschregeln(store, heuteW);
          const ergaenzt = await nachweiseWiederherstellen(store, s.bestand, { jetzt: unter.ortJetztW.betrieb, neu: ortNeuW.betrieb,
            gesichert: unter.nachweiseGesichert, fristTag: gesperrteArten(regelnW, heuteW).has("plan") ? null : heuteW });
          if (ergaenzt) await protokoll("schreiben", kW, "einsatznachweis", `wiederhergestellt aus ${marke}: ${ergaenzt} ergänzt`, wer);
        } catch (e) {
          await protokoll("schreiben", kW, "fehler", `wiederherstellen ${marke}: Einsatznachweise nicht ergänzt`, wer);
          console.error(`Einsatznachweise (${s.bestand}) nicht wiederhergestellt: ${String(e && /** @type {any} */ (e).message || e).slice(0, 200)}`);
        }
        await protokoll("schreiben", kW, "erfolg",
          `wiederhergestellt aus ${marke}${w.stempelBehalten ? ` · ${w.stempelBehalten} Stempel behalten` : ""}`
          + (w.istZeiten && w.istZeiten.quelle === "jetzt" ? ` · Ist-Zeiten aus dem jetzigen Stand: ${w.istZeiten.anzahl} behalten` : "")
          /* W104: getrennt — Stempel samt Ist-Zeit aus der Sicherung und Stempel, zu denen die Sicherung keine Ist-Zeit hat. */
          + (w.istZeiten && w.istZeiten.ausSicherung ? ` · ${w.istZeiten.ausSicherung} Stempel nur in der Sicherung samt Ist-Zeit übernommen` : "")
          + (w.stempelOhneIst ? ` · ${w.stempelOhneIst} Stempel nur in der Sicherung ohne Ist-Zeit übernommen` : "")
          + `${w.fristen ? ` · Fristen (${w.fristen.modus}): ${w.fristen.text}` : ""}`.slice(0, 400)
          + ` · ${berichtZeileW}`.slice(0, 400) + spurZusatzW.slice(0, 300), wer);
        for (const z of schichtzuordnungProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "schichtmodell", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* W250: ebenso der Austritt (ungeprüft: die Sicherung wird nie deswegen abgelehnt). */
        for (const z of austrittProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "austritt", z.zusatz, { ...wer, mandantId: z.mandantId });
        /* N-08 b (W209): Die Wiederherstellung kann jugendschutz.mehrschichtig zurücksetzen — nachvollziehbar wie jeder Schreibweg. */
        for (const z of jugendschutzProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "jugendschutz", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* W214 (N-09): ebenso die Art der Vertretung. */
        for (const z of vertretungArtProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "vertretung-art", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* ANW-T01-1: ebenso der Kontobeginn. */
        for (const z of kontobeginnProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "kontobeginn", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* E-KONTO-3 A: ebenso die Regeln zum Jahreswechsel. */
        for (const z of uebertragProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "konto-jahreswechsel", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* E-KONTO-3 Review R4: ebenso der Startsaldo (die Sicherung wird nie deswegen abgelehnt). */
        for (const z of startsaldoProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "startsaldo", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        for (const z of startsaldoEintragProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "startsaldo-konto", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        for (const z of kontobuchungProtokollZeilen(jetztGelesen.bestand, w.bestand))
          await protokoll("schreiben", kW, "konto-buchung", `wiederhergestellt aus ${marke}: ${z}`.slice(0, 400), wer);
        /* WP-48: Die Notfallwiederherstellung wird nie wegen der Größe abgelehnt; die Leitung bekommt einen Hinweis. */
        const grW = bestandGroesse(Buffer.byteLength(JSON.stringify(w.bestand), "utf8"));
        if (grW) groesseVermerken(s.bestand, Buffer.byteLength(JSON.stringify(w.bestand), "utf8"));
        const hinweisW = grW && (grW.warnung || grW.ueberGrenze)
          ? { bestandGroesse: { prozent: grW.prozent, warnung: true, ueberGrenze: grW.ueberGrenze,
              ...(grW.ueberGrenze ? { text: UEBER_GRENZE_TEXT } : {}) } } : {};
        return antwort({ ok: true, etag: ergW.stand, marke, fristen: w.fristen || null, fachpruefung: berichtW,
          /* W96: Herkunft und Zahl der Ist-Zeiten (jetzt: behalten; sicherung: Datenrettung, zurückgedreht). */
          ...(w.istZeiten ? { istZeiten: w.istZeiten } : {}),
          ...(w.stempelOhneIst ? { stempelOhneIst: w.stempelOhneIst } : {}),
          /* P18-6 b: Befunde und Hinweis auf die Nacharbeit für die Leitung (nur Monate im Entwurfsmodell). */
          ...(w.pruefung ? { entwurfsmodellPruefung: w.pruefung } : {}),
          /* P2-26: nur, wenn geschützte Tage betroffen sind — sonst bleibt die Antwort wie bisher. */
          ...(zuordBerichtW ? { schichtzuordnungBericht: zuordBerichtW } : {}),
          ...(wirkungsbeginnBehaltenW ? { wirkungsbeginnBehalten: true } : {}), ...hinweisW });
      });
      } finally { platzFreigeben(); }
    }

    /* ------ Clientseitiges CSV-Audit (S3-11, ohne Export-Nutzdaten/PII) ------ */
    if (pfad === "csv-export-audit" && req.method === "POST") {
      const kC = kennung(req, s);
      const bC = await bremse("vollausgabe", kC);
      if (!bC.frei) return zuVielAntwort(bC.wartet);
      const mitC = s.rolle === "betreiber" || s.rolle === "betriebsrat" || s.demo ? null : await bestandJetzt();
      if (!mitC && s.rolle !== "betreiber" && s.rolle !== "betriebsrat" && !s.demo)
        return antwort({ fehler: "Kein Bestand vorhanden.", code: "betrieb-unbekannt" }, 404);
      if (mitC && s.rolle !== "betreiber" && !s.demo) {
        const mC = eigenerMandant(mitC.bestand, s);
        if (mC && mC.id !== undefined && mC.id !== null) {
          const zugC = await vertragsZugriffSperre(store, s, mC.id, kC, wer, "csv-export-audit", antwort, { zweck: "export" });
          if (!zugC.erlaubt) return zugC.antwort;
        }
      }
      const ergC = csvExportAuditPruefen({ sitzung: s, bestand: mitC ? mitC.bestand : null, rumpf });
      if (!ergC.ohneSpur && ergC.spur) {
        await protokoll("csv-export", kC, ergC.ok ? "erfolg" : "abgewiesen", ergC.spur,
          { ...wer, ...(ergC.mandantId ? { mandantId: ergC.mandantId } : {}) });
      }
      return antwort(ergC.daten, ergC.status);
    }

    return antwort({ fehler: "Unbekannter Pfad." }, 404);
  } catch (e) {
    /* Die Raumsperre wurde nicht rechtzeitig frei (lib/raumsperre.mjs):
       Es wurde nichts geschrieben, und das soll die Antwort auch sagen —
       ein Stempel ist dann nicht erfasst, kein „ok", kein stiller Verlust. */
    if (e && /** @type {any} */ (e).code === SPERRE_ZEITGRENZE) {
      await protokoll("fehler", kennung(req, null), pfad, "Raumsperre: Zeitgrenze").catch(() => {});
      return antwort({ fehler: "Gerade wird sehr viel gespeichert.",
        text: "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.",
        code: "SPEICHERN_BELEGT" }, 503, { "retry-after": "5" });
    }
    /* Lesezugriffe ausgelastet (lib/lesegrenze.mjs): Es wurde nichts gelesen und nichts geschrieben. Schreibwege
       antworten wie bei voller Raumsperre — die Oberfläche hält die Änderung und versucht es erneut. */
    if (e && /** @type {any} */ (e).code === LESEN_BELEGT) {
      const lesend = req.method === "GET" || req.method === "HEAD";
      return antwort({ fehler: "Gerade sind sehr viele Anfragen unterwegs.",
        text: lesend ? "Bitte in einigen Sekunden noch einmal versuchen."
          : "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.",
        code: lesend ? LESEN_BELEGT : "SPEICHERN_BELEGT" }, 503, { "retry-after": String(/** @type {any} */ (e).wartet || 3) });
    }
    /* Laufende Korrektur bei einem großen Betrieb (lib/bestand.mjs): Die Rechnung der Mitwirkenden passt gerade nicht
       in den Speicher. Geschrieben wurde nichts; 503, damit ein Stempel aus dem Puffer nicht verworfen wird. */
    if (e && /** @type {any} */ (e).code === KORREKTUR_SPEICHER) {
      /* Verwerfen: Der Bestand ist für den Speicher zu groß; ein neuer Versuch ändert daran nichts. */
      if (/** @type {any} */ (e).beimVerwerfen) {
        await protokoll("fehler", kennung(req, null), pfad, "Korrektur verwerfen: Bestand zu groß für den Speicher").catch(() => {});
        return antwort({ fehler: "Dieser Betrieb ist zu groß, um die Korrektur zu verwerfen.",
          text: "Es wurde nichts gespeichert. Ein neuer Versuch hilft voraussichtlich nicht; bitte den Betreiber verständigen.",
          code: KORREKTUR_SPEICHER }, 503);
      }
      /* Jede andere Absage wegen der Größe (platzFuerGanzenStand, zuGross) ist ebenso dauerhaft: keine Wartezeit. */
      if (/** @type {any} */ (e).zuGross) {
        await protokoll("fehler", kennung(req, null), pfad, "Bestand zu groß für den Speicher").catch(() => {});
        return antwort({ fehler: "Dieser Betrieb ist für diese Aktion zu groß für den Speicher.",
          text: "Es wurde nichts gespeichert. Ein neuer Versuch hilft voraussichtlich nicht; bitte den Betreiber verständigen.",
          code: KORREKTUR_SPEICHER }, 503);
      }
      /* Vorübergehend: Die Rechnung der Mitwirkenden passt gerade nicht (belegter Heap). */
      await protokoll("fehler", kennung(req, null), pfad, "Korrektur: zu wenig Speicher für die Mitwirkenden").catch(() => {});
      return antwort({ fehler: pfad === "monatsabschluss" && rumpf && rumpf.aktion === "korrektur-beginnen"
        ? "Die Korrektur lässt sich gerade nicht beginnen: Der Betrieb ist für diese Änderung zu groß für den Speicher."
        : "Während der laufenden Korrektur ist dieser Betrieb zu groß für diese Änderung.",
        text: "Es wurde nichts gespeichert. Bitte später noch einmal versuchen; bleibt es dabei, den Betreiber verständigen.",
        code: KORREKTUR_SPEICHER }, 503, { "retry-after": "60" });
    }
    /* Der Prozess hat seine Ablagesperre verloren und nimmt keine neuen
       Schreibvorgänge mehr an (server.mjs, lib/prozesssperre.mjs). */
    if (e && /** @type {any} */ (e).code === SPERRE_GESTOPPT) {
      await protokoll("fehler", kennung(req, null), pfad, "Raumsperre: Schreibstopp").catch(() => {});
      return antwort({ fehler: "Der Server startet gerade neu.",
        text: "Es wurde nichts gespeichert. Bitte in einigen Sekunden noch einmal versuchen.",
        code: "SPEICHERN_GESTOPPT" }, 503, { "retry-after": "10" });
    }
    /* Ein Teil des gespeicherten Bestands ist nicht lesbar (lib/bestand.mjs,
       bestandLesenStreng). Geschrieben wurde nichts — wer jetzt schriebe,
       schriebe einen Bestand ohne diesen Teil, und der Teil ginge verloren. */
    if (e && /** @type {any} */ (e).code === BESTAND_UNLESBAR) {
      await protokoll("fehler", kennung(req, null), pfad, String(e.message || e).slice(0, 200)).catch(() => {});
      console.error(`${pfad}: ${String(e.message || e).slice(0, 300)}`);
      return antwort({ fehler: "Der gespeicherte Stand ist gerade nicht vollständig lesbar.",
        text: "Es wurde nichts gespeichert. Bitte die Betriebsleitung bzw. den Betreiber verständigen.",
        code: "BESTAND_UNLESBAR" }, 503);
    }
    /* S1 (lib/rueckkehr.mjs): Eine Person sollte wieder gelten, ihre früheren Zugänge ließen sich nicht beenden. */
    if (e && /** @type {any} */ (e).code === ZUGANG_NICHT_BEENDET) {
      await protokoll("fehler", kennung(req, null), pfad, String(e.message || e).slice(0, 200)).catch(() => {});
      console.error(`${pfad}: ${String(e.message || e).slice(0, 300)}`);
      return antwort({ fehler: "Die früheren Zugänge ließen sich nicht beenden.",
        text: "Es wurde nichts gespeichert. Bitte später noch einmal versuchen.", code: ZUGANG_NICHT_BEENDET }, 503);
    }
    /* Nach außen nur, dass es schiefging. Die Einzelheiten bleiben im
       Protokoll — eine Fehlermeldung mit Innenleben ist eine Landkarte
       für den nächsten Angriff. */
    await protokoll("fehler", kennung(req, null), pfad, String(e && e.message || e).slice(0, 200));
    return antwort({ fehler: "Serverfehler",
      text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

/** Injizierbare Bereinigungshaken für server.mjs (hält Strang-C- und Gateway-Grenzen ein). */
export const kiRaumBereinigenHaken = (raum) =>
  kiRaumBereinigen(getStore({ name: "centric-ki-lauf", consistency: "strong" }), raum);

export const kiLoeschungNachholenHaken = async (opt) =>
  kiLoeschungNachholen(getStore({ name: "centric-ki-lauf", consistency: "strong" }), opt);

export const kiDatenschutzlaufHaken = async (opt) => {
  const kiStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
  return kiDatenschutzlauf({ aufraeumen: () => kiFristenAufraeumen(kiStore, opt) }, kiStore, opt);
};

/* ohneSitzungMax: Ohne bekannte Sitzung liest server.mjs nur kleine Rümpfe ein (die Wege ohne Anmeldung brauchen
   nicht mehr); größere werden mit 401 abgewiesen, ohne gelesen zu werden. */
export const config = { path: ["/api/*"], ohneSitzungMax: 64 * 1024, kiDispatcher: true };
