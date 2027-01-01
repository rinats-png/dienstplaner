import { Component, Fragment, Suspense, lazy, useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from "react";
import * as SP from "./speicher.js";
import { SlaWartung, Wartungshinweis } from "./komponenten/SlaWartung.jsx";

import { MARKIERUNG_TEXT, stempelSchluessel } from "./stempelvorgang.js";


/* Planrechnung und Fachprüfung einer Einteilung — dieselbe Fassung prüft der Server (WP-22). */
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { verknuepfungsZiel, ohneVerknuepfung } from "./verknuepfung.js";
import { migriere, migrationstext } from "./migration.js";
import { addDays } from "./regelwerk.js";




import { csvFeld, csvText, csvDatei } from "./csvfeld.js";
import { v4ThemaMerken, v4ThemaGemerkt, v4SystemthemaBeobachten, v4ThemeColorMetasSetzen } from "./v4/thema.js";
import { v4AppStil } from "./v4/app-stil.js";
import { v4AppVariablen, v4RadienVariablen } from "./v4/stil.js";
import { V4_SCHATTEN, V4_SEITENLEISTE } from "./v4/tokens.js";
import { MarkenLockup } from "./marke.jsx";
import { GlasSchicht } from "./crystal15/GlasSchicht.jsx";
import { useGeraeteklasse } from "./tablet/useGeraeteklasse.js";
import { TabletNavigation, TABLET_NAV_ICONS } from "./tablet/TabletNavigation.jsx";

import { AnsichtFehlerSchutz } from "./komponenten/sw-update-banner.jsx";
import { mitChunkErholung } from "./lib/chunk-erholung.js";

/* ==========================================================================
   FEHLERAUFFANG
   Ein unbehandelter Fehler zeigt sonst eine weiße Seite ohne Hinweis —
   im Testbetrieb der schlechteste denkbare Zustand.
   ========================================================================== */
class Fehlerauffang extends Component {
  constructor(p) { super(p); this.state = { fehler: null, stelle: null, kopierText: null }; }
  static getDerivedStateFromError(fehler) { return { fehler }; }
  componentDidCatch(fehler, info) { this.setState({ stelle: info && info.componentStack }); }
  zeigeKopierDialog(text) { this.setState({ kopierText: text }); }
  render() {
    if (!this.state.fehler) return this.props.children;
    const meldung = String(this.state.fehler && this.state.fehler.message || this.state.fehler);
    return (
      <div style={{ minHeight: "100vh", background: C.bg, color: C.text, fontFamily: "var(--v4-schrift)",
        display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        {/* Die Fehlerseite ersetzt die ganze Anwendung, auch deren Stilblock — ohne ihn wären die Knöpfe unformatiert. */}
        <style>{bauStyles()}</style>
        <div style={{ maxWidth: 620, width: "100%", background: C.flaeche,
          border: `1px solid ${C.line}`, borderRadius: "var(--r-gross)", padding: 30,
          boxShadow: "var(--schatten-blatt)" }}>
          <div style={{ marginBottom: 18 }}><Logo size={38} /></div>
          <h1 style={{ fontSize: 22, fontWeight: 650, margin: "0 0 10px", letterSpacing: "-.02em" }}>
            Da ist etwas schiefgegangen</h1>
          <p style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.55, margin: "0 0 18px" }}>
            Die Anwendung konnte diese Ansicht nicht darstellen. Deine Daten sind gespeichert und
            gehen nicht verloren. Bitte melde den folgenden Text zusammen mit dem, was du zuletzt
            gemacht hast.
          </p>
          <pre style={{ background: C.flaecheStill, borderRadius: "var(--v4-r-mittel)", padding: 14, fontSize: 12,
            overflowX: "auto", margin: "0 0 20px", whiteSpace: "pre-wrap" }}>{meldung}</pre>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button onClick={() => window.location.reload()} className="btn btn-primary">Neu laden</button>
            <button onClick={() => this.setState({ fehler: null, stelle: null, kopierText: null })} className="btn btn-plain">
              Zurück versuchen</button>
            <button className="btn btn-quiet" onClick={() => {
              const t = `CENTRIC Fehlerbericht\n${new Date().toLocaleString("de-DE")}\n\n${meldung}\n\n${this.state.stelle || ""}`;
              try {
                const p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : null;
                if (p && typeof p.catch === "function") p.catch(() => this.zeigeKopierDialog(t));
                else if (!p) this.zeigeKopierDialog(t);
              } catch (e) { this.zeigeKopierDialog(t); }
            }}>Bericht kopieren</button>
          </div>
        </div>
        {this.state.kopierText !== null && (
          <Fenster titel="Text kopieren" breit={560} onClose={() => this.setState({ kopierText: null })}>
            <div style={{ padding: "14px 24px 24px", display: "grid", gap: 14 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
                Die Zwischenablage ist nicht verfügbar. Markiere den Bericht und kopiere ihn manuell.</p>
              <textarea className="inp" readOnly rows={8} value={this.state.kopierText} autoFocus
                aria-label="Fehlerbericht zum Kopieren"
                onFocus={(e) => e.currentTarget.select()}
                style={{ width: "100%", fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <Btn kind="primary" onClick={() => this.setState({ kopierText: null })}>Schließen</Btn>
              </div>
            </div>
          </Fenster>)}
      </div>);
  }
}

/* ==========================================================================
   DATENMODELL — verbindliche Beschreibung
   Kein Ersatz für echte Typprüfung, aber die Stelle, an der nachzulesen ist,
   welche Form ein Objekt hat. Widersprüche zwischen Teilen der Anwendung
   fallen so beim Lesen auf, nicht erst im Betrieb.

   Datenbestand
     { version, stand, tarife[], mandanten[], rechnungen[], protokoll[],
       betreiber{}, session{} }

   Mandant (ein Betrieb)
     id, name, branche, einheitLabel, bundesland, tarif, status, seit,
     stichtag, rabattGrund, kontakt, anschrift, anker (Montag), zyklus{},
     matrix{}, einstellungen{}, standorte[], einheiten[], qualifikationen[],
     dienstarten[], personen[], abwesenheiten[], abweichungen{}, anfragen[],
     protokoll[], freigaben{}, nachrichten[], aenderungen[], erfassung{},
     einspruenge[], zuschlaege[], urlaubsrunde, unterschreitungen[], dienstbuch[]

   Person
     id, vorname, nachname, funktion, email,
     zugehoerigkeit[{ ab, einheitId }]   Versetzungen mit Stichtag
     eintritt, austritt, wochenstunden, urlaubsanspruch, urlaubsuebertrag,
     stundenuebertrag, qualifikationen[],
     teilzeit { aktiv, modus: "quote"|"wochentage", wochentage[] },
     beschaeftigungsmodell (optional, src/beschaeftigung.js), stundenGrenzeMonat (optional),
     springer (bool), einschraenkungen{}, rolle, rolleSeit, rolleVerlauf[],
     bereich ("ALLE" oder einheitId), status

   Dienstart
     id, name, kurz, start, ende ("HH:MM", Ende < Start bedeutet Folgetag),
     pause (Minuten), farbe, ort, posten (bool), quelle (Dienstart-ID),
     faktor (Anrechnung, 1 = voll), ruhezeitNeutral, rufbereitschaft,
     mindest { mo_do, fr, sa, so }, mindestQual { qualId: Anzahl }

   Abweichung   Schlüssel "personId|JJJJ-MM-TT" → Dienstart-ID oder "-"
   Zyklus       { wochen, tage[wochen*7], vorlage }
   ========================================================================== */

/* ==========================================================================
   CENTRIC — eine Anwendung, gestaffelte Zugriffstiefe
   Betreiber · Organisationsleitung · Planer · Sub-Planer · Mitarbeiter · Betriebsrat
   Branchenneutral für jeden Betrieb im durchgehenden Schichtbetrieb.
   ========================================================================== */

import { C, C_DUNKEL, C_HELL, alsVariablen } from "./farben.js";
import { Leer, Card, CardHead, Lab, Btn, Inp, Sel, Field, H1, Abschnitt, Pill } from "./ui/bausteine.jsx";
import { istDunkel, dunkelSetzen, lesbar, NUM } from "./ui/thema.js";
import { MON, heute } from "./lib/datum.js";
import { eur, uid } from "./lib/format.js";
import { Icon } from "./gestalt/icons.jsx";
import { Erklaerkasten } from "./gestalt/bausteine.jsx";
import { Kopfblock, Bereichsleiste } from "./gestalt/rahmen.jsx";
import { leisteEingeklappt, leisteMerken, istBreit, LEISTE_FEST_AB } from "./app/leistenzustand.js";
import { gestaltStil } from "./gestalt/stil.js";
import { rahmenStil } from "./app/rahmen-stil.js";
import { geraeteStil, SEITENLEISTE_SCHLIESSEN, SEITENLEISTE_ID, seitenleisteFokus, telefonTauglich } from "./ui/geraete.js";
import { Scrollbereich } from "./ui/scrollbereich.jsx";
import { Rechtliches } from "./rechtstexte.jsx";


import { vertragsstandUebernehmen } from "./paketlogik.js";
import { modulstandBeobachten } from "./app/modulstand.js";
import { LesefensterStand } from "./app/lesefenster-stand.jsx";







/* WP-23: ob der Betrieb die Planfreigabe benutzt und welcher Tag ein Entwurf ist — dieselbe
   Entscheidung wie auf dem Server (server/lib/sicht.mjs). */


/* Dienstformen, Anrechnungsfaktor und Standard-Lohnarten stehen seit WP-16 (Nachtrag dritter Review H-1/N-d) in
   server/lib/lohnrechnung.mjs: Der Monatsabschluss rechnet damit Ist-Summe und Konto zum Abschluss ein. */

/* WP-32: Zwei-Faktor für Verwalterschlüssel — eigenes Modul, hier nur eingehängt. */
import BetreiberZweifaktor from "./betreiber-2fa.jsx";
/* WP-25: Sicherungen in der Oberfläche — Regeln und Texte ohne React. */

/* WP-19.0: Branchenmodule — Aktivierung, Regelwerte und alle Moduloberflächen über einen Einhängepunkt (src/module/index.js). */
import { BranchenModule } from "./module/kern.jsx";
import { ModulArbeitsplatz } from "./module/arbeitsplatz.js";
import { ModulPlanung } from "./module/planung-ansicht.js";
import { BetriebsratModule } from "./module/betriebsrat-sicht.js";
import { lade } from "./lib/download.js";
import { Einsatzorte } from "./ansichten/einsatzorte.jsx";
import { Stempeluhr } from "./ansichten/stempeluhr.jsx";
import { korrekturMeldung, ZeitFormular, KorrekturKarte, StempelBefunde } from "./ansichten/korrekturen.jsx";
import { Standorte } from "./ansichten/standorte.jsx";
import { PlanFreigabeSchalter } from "./ansichten/planfreigabeschalter.jsx";
import { BetriebUeberblick } from "./komponenten/betrieb-ueberblick.jsx";
import { MonatsKnopf } from "./komponenten/monatsknopf.jsx";
import { SicherungenVerwalten } from "./ansichten/sicherungenverwalten.jsx";
import { Verfuegbarkeit } from "./ansichten/verfuegbarkeit.jsx";
import { Tagesstart } from "./ansichten/tagesstart.jsx";
import { UngeplantHinweis } from "./ansichten/ungeplanthinweis.jsx";
import { Tauschboerse } from "./ansichten/tauschboerse.jsx";
import { Abrechnungsdaten } from "./ansichten/abrechnungsdaten.jsx";
import { KorrekturOffene } from "./ansichten/korrekturoffene.jsx";
import { KorrekturAntraege } from "./ansichten/korrekturantraege.jsx";
import { Monatsabschluss } from "./ansichten/monatsabschluss.jsx";
import { Bestaetigungsfrage } from "./ansichten/bestaetigungsfrage.jsx";
import { Testablauf } from "./ansichten/testablauf.jsx";
import { Personalakte } from "./ansichten/personalakte.jsx";
import { Einladungen, Zugangsliste } from "./ansichten/einladungen.jsx";
import { MeineSchichten } from "./ansichten/meineschichten.jsx";
import { ZiehAnbieter, ZiehHinweis } from "./ui/ziehen.jsx";
import { Sheet, BlattHinweis } from "./ui/leisten.jsx";
import { gemeindeHinweis, LAENDER, BRANCHEN, ABW, demobestand, demoAnlage, aktive, personTag, besetzung, sollStunden, istStunden, ausgleichPruefen, stundenkonto, nachtJahr, pruefen, befundeFuer, preis, offeneErfassung, hindernisBefunde, hindernisse, schutzSperre, bestaetigungVermerken, zuschlagStunden, zuschlagWert, datenauskunft, nachweisLage, tagesaufgaben, einrichtungsstand, datevSaetze, lohnexportStand, lohnausgabeDateiname, VORMONAT_KATEGORIEN, lohnexportRueckfrage, mehrarbeitNr, datevCSV, freezeZeilen, lohnausgabeText, ALLE_STANDORTE, handelndePerson } from "./lib/fachlogik.js";
import { BetreiberRueckmeldungen, RueckmeldungErinnerung } from "./ansichten/rueckmeldungen.jsx";
import { OfflineSchalter } from "./ansichten/offline-schalter.jsx";
import { JugendschutzSchalter } from "./ansichten/jugendschutz-schalter.jsx";
import { VertretungArt } from "./app/vertretung-art.jsx";
import { TarifbindungKarte } from "./komponenten/tarifbindung-karte.jsx";
import { GeoSchalter } from "./ansichten/geo-schalter.jsx";
import { darf, krankRolle } from "./lib/berechtigung.js";
import { wartendeVergaben } from "./lib/offene-schichten.js";
import { ROLLEN, rolle, mehrzahl, ROLLEN_VORGABE, rollenName, vertretungText, RECHTE_GRUPPEN, ALLE_RECHTE, FESTE_RECHTE, matrixRechtFest, rechteDerRolle } from "./lib/rollen.js";
import { urlaubshinweiseFaellig, urlaubshinweisAblauf, zustellungAusstehend } from "./lib/zustellung.js";
import { ResturlaubBand, ResturlaubSchalter, BestandGroesseHinweis } from "./ansichten/resturlaub-hinweise.jsx";
import { abbildVon, schreibAbbild, urlaubshinweiseAnwenden, automatikKonfliktLoesen, migrationZurueckschreiben,
  migrationKonflikt } from "./app/oeffnen.js";
import { leererMandant, zugangsPerson } from "./lib/mandant-anlage.js";
import { tourStartet } from "./lib/tour.js";
import { selbsttestLaden } from "./lib/selbsttest.js";
import { BEREICHE, NAV_BETREIBER, NAV_KUNDE, ansichtErlaubt, urlaubshinweiseAnlegen } from "./app/navigation.js";
import { usePersoenlicheWirkung } from "./app/persoenliche-wirkung.js";
import { FONT } from "./ui/schriftart.js";
import { Logo } from "./ui/logo.jsx";
import { Farbpunkt } from "./ui/farbwahl.jsx";
import { abmeldenMitHinweis } from "./app/abmelden.js";
import { Anmeldung } from "./ansichten/anmeldung.jsx";
import { EntwurfAnsicht } from "./komponenten/entwurfsansicht.jsx";
import { StempelHinweis } from "./ansichten/stempelpuffer.jsx";
import { BrGeltungHinweis } from "./komponenten/br-geltung-hinweis.jsx";
import { Konfliktfenster, NichtGespeichert, Offlineleiste, verwerfenMitRueckfrage } from "./ansichten/speicherlage.jsx";
import { Fenster } from "./ansichten/fenster.jsx";
import { RueckfrageHost } from "./ui/rueckfrage.jsx";
import { NACHTRAG_GRUND_MAX } from "./lib/plan-nachtrag.js";
import { Teilkonfliktfenster, TeilwegLeiste, teilSichern } from "./ansichten/teilkonflikt.jsx";
import { sitzungAusZugang } from "./app/zugangssitzung.js";
import { Ladefehlerseite } from "./ansichten/ladefehler.jsx";
import { Warndialog } from "./ansichten/warndialog.jsx";
import { Einteilungsfragen } from "./app/einteilungsfrage.jsx";
import { mitRuheWarnung } from "./lib/ruhewarnung.js";
import { RuheWarnung } from "./app/ruhewarnung.jsx";
import { Betriebsmittel } from "./ansichten/betriebsmittel.jsx";
import { Kommandoleiste } from "./ansichten/kommandoleiste.jsx";
import { Prioritaeten } from "./ansichten/prioritaeten.jsx";
import { TourLeiste } from "./ansichten/tourleiste.jsx";import { Einstellungen } from "./ansichten/einstellungen.jsx";
import { Regelwerk } from "./ansichten/regelwerk.jsx";
import { MHeute, MStempel, MobilSchale, verknuepfungFuer } from "./ansichten/mobil.jsx";

/* ==========================================================================
   W23 P1-3b — CLIENT-BUNDLE-SPLITTING (React.lazy + Suspense + manualChunks)

   Startseiten-, Schalen-, Mobil- und SSR-Export-Bausteine bleiben synchron im
   Kernbündel. Selten auf der Startseite benötigte Rollen-, Spezial- und
   Dialogansichten (Betreiberkonsole, Großkunden/Kaufmännisch, Branchenregelwerke,
   Lagebild/Altplan-Upload, Monatsplan/Schichtfolge, Datenschutz u. a.) werden
   erst bei Bedarf nachgeladen und mit einem ruhigen Crystal-1.5-Ladehinweis
   abgefedert.

   Die nachfolgende Zuordnung hält die statische Routen-zu-Datei-Auflösung in
   werkzeug/v4-inventar.mjs (ansichtenAusApp) ohne Laufzeit-Importe aufrecht:
import { Notizen } from "./ansichten/notizen.jsx";
import { Tarifwerk } from "./ansichten/tarifwerk.jsx";
import { Demozugaenge } from "./ansichten/demozugaenge.jsx";
import { Selbststarts } from "./ansichten/selbststarts.jsx";
import { Datenmitnahme } from "./ansichten/datenmitnahme.jsx";
import { Belastbarkeit } from "./ansichten/belastbarkeit.jsx";
import { Mehrfach } from "./ansichten/mehrfach.jsx";
import { Wunschdienste } from "./ansichten/wunschdienste.jsx";
import { Bereitschaft } from "./ansichten/bereitschaft.jsx";
import { Einarbeitung } from "./ansichten/einarbeitung.jsx";
import { Qualifikationsmatrix } from "./ansichten/qualifikationsmatrix.jsx";
import { Lenkzeiten } from "./ansichten/lenkzeiten.jsx";
import { Planstand } from "./ansichten/planstand.jsx";
import { SchwarzesBrett } from "./ansichten/schwarzesbrett.jsx";
import { Zeitachse } from "./ansichten/zeitachse.jsx";
import { NachweisPflege } from "./ansichten/nachweispflege.jsx";
import { Nachweise } from "./ansichten/nachweise.jsx";
import { Jahresansicht } from "./ansichten/jahresansicht.jsx";
import { Datenschutz } from "./ansichten/datenschutz.jsx";
import { Eskalation } from "./ansichten/eskalation.jsx";
import { AusgleichPlanen } from "./ansichten/ausgleichplanen.jsx";
import { Assistent } from "./ansichten/assistent.jsx";
import { Verteilung } from "./ansichten/verteilung.jsx";
import { Nachrichten } from "./ansichten/nachrichten.jsx";
import { Krankmeldung } from "./ansichten/krankmeldung.jsx";
import { Pruefung } from "./ansichten/pruefung.jsx";
import { Personal } from "./ansichten/personal.jsx";
import { EigenenZugangSperren } from "./ansichten/eigenzugang.jsx";
import { ZugangsUebergang } from "./ansichten/zugangsuebergang.jsx";
import { Schichtfolge } from "./ansichten/schichtfolge.jsx";
import { Tagesdetail } from "./ansichten/tagesdetail.jsx";
import { Einsatzplan } from "./ansichten/einsatzplan.jsx";
import { Lagebild } from "./ansichten/lagebild.jsx";
import { BranchenregelwerkeEditor } from "./ansichten/BranchenregelwerkeEditor.jsx";
import { BetreiberRechnungen } from "./ansichten/betreiberrechnungen.jsx";
import { BetreiberRabatte } from "./ansichten/betreiberrabatte.jsx";
import { BetreiberDetail } from "./ansichten/betreiberdetail.jsx";
import { BetreiberMandanten } from "./ansichten/betreibermandanten.jsx";
import { BetreiberDienstmodelle } from "./ansichten/betreiberdienstmodelle.jsx";
import { BetreiberSicherungen, BetreiberDatenschutz, BetreiberLoeschbuch } from "./ansichten/betreiber-governance.jsx";
import { BetreiberMeldungen } from "./ansichten/betreibermeldungen.jsx";
import { Mandantenrechner } from "./ansichten/mandantenrechner.jsx";
import { BetreiberGrosskunden } from "./ansichten/betreibergrosskunden.jsx";
import { BetreiberTarife } from "./ansichten/betreiber-tarife.jsx";
import { Einrichtungszugriff } from "./ansichten/einrichtungszugriff.jsx";
import { Pakete } from "./ansichten/pakete.jsx";
import { Hilfe } from "./ansichten/hilfe.jsx";
import { Adressaenderungen } from "./ansichten/adressaenderungen.jsx";
import { Assistent2 } from "./ansichten/assistent2.jsx";
import { Ablaufansicht, Einfuehrung } from "./ansichten/ablauf.jsx";
import { AntraegeGeteilt } from "./ansichten/antraegegeteilt.jsx";
import { Monatsplan } from "./ansichten/monatsplan.jsx";
import { Dienstarten } from "./ansichten/dienstarten.jsx";
import { Import } from "./ansichten/import.jsx";
import { Dienstbuch } from "./ansichten/dienstbuch.jsx";
import { Schnellbesetzung } from "./ansichten/schnellbesetzung.jsx";
import { Untergrenzen } from "./ansichten/untergrenzen.jsx";
import { Kompetenzen } from "./ansichten/kompetenzen.jsx";
import { Schichtuebergabe } from "./ansichten/schichtuebergabe.jsx";
import { Handbuch } from "./ansichten/handbuch.jsx";
import { OffeneSchichten } from "./ansichten/offeneschichten.jsx";
import { MandantNeuAnlegen } from "./ansichten/mandantneuanlegen.jsx";
import { Selbstplanung } from "./ansichten/selbstplanung.jsx";
import { Notrufe } from "./ansichten/notrufe.jsx";
import { Auftraggeberbericht } from "./ansichten/auftraggeberbericht.jsx";
import { Belastung } from "./ansichten/belastung.jsx";
import { Sondereinsaetze } from "./ansichten/sondereinsaetze.jsx";
*/
import { aktionenBetreiber } from "./app/aktionen/betreiber.js";
import { aktionenBetrieb } from "./app/aktionen/betrieb.js";
import { aktionenPlan } from "./app/aktionen/plan.js";
import { aktionenStammdaten } from "./app/aktionen/stammdaten.js"; import { uebergabenGeaendert } from "./app/verlauf-grenze.js";
import { aktionenPlanung } from "./app/aktionen/planung.js";
import { aktionenEinstellungen } from "./app/aktionen/einstellungen.js";
import { aktionenAusschreibung } from "./app/aktionen/ausschreibung.js";
import { aktionenBegleitung } from "./app/aktionen/begleitung.js";
import { aktionenZeiterfassung } from "./app/aktionen/zeiterfassung.js";
import { aktionenBranchen } from "./app/aktionen/branchen.js";
import { aktionenAssistenz } from "./app/aktionen/assistenz.js";
import { aktionenAusgaben } from "./app/aktionen/ausgaben.js";
import { offeneGesuche } from "./lib/tauschgesuche.js";


/* Die Palette zusätzlich als CSS-Variablen ausgeben.
   Zwei Gründe: Erstens erreichen Variablen Stellen, an die ein
   JavaScript-Objekt nicht kommt — Bildlaufleisten, Auswahlfelder, die
   Datumsauswahl des Browsers. Zweitens wechselt das Thema damit ohne
   Neuaufbau der Oberfläche; eine memoisierte Komponente behält sonst die
   Farben des alten Themas. */
function themaSetzen(dunkel, folgtSystem = false) {
  dunkelSetzen(dunkel);
  Object.assign(C, dunkel ? C_DUNKEL : C_HELL);
  if (typeof document !== "undefined") {
    const wurzel = document.documentElement;
    const zielThema = dunkel ? "dunkel" : "hell";
    wurzel.style.colorScheme = dunkel ? "dark" : "light";
    if (wurzel.getAttribute("data-thema") !== zielThema) wurzel.setAttribute("data-thema", zielThema);
    wurzel.setAttribute("data-v4-app", "");
    v4ThemeColorMetasSetzen(dunkel, { folgtSystem });
    /* Der Einstieg setzt den Körper inline (v4/thema.js); nach der Anmeldung muss er dem
       gewählten Erscheinungsbild folgen, sonst bleibt hinter der Anwendung die Farbe des Einstiegs. */
    if (document.body) document.body.style.background = dunkel ? C_DUNKEL.bg : C_HELL.bg;
  }
}

/** Folgt dem Systemthema, solange niemand von Hand gewählt hat. */
function themaVomSystem() {
  try { return window.matchMedia("(prefers-color-scheme: dark)").matches; }
  catch { return false; }
}

/* Ebenen aus den V4-Tokens (V4-2): E2 Karte, E3 Karte im Hover, E5 Blatt und Menü,
   E6 Toast, dazu Schalterknopf und Schublade. Auf Dunkel trägt der Rand die Karte. */
const schattenVariablen = (thema) => {
  const s = V4_SCHATTEN[thema];
  return `--schatten:${s.karte}; --schatten-hoch:${s.hoch}; --schatten-blatt:${s.blatt};`
    + ` --schatten-toast:${s.toast}; --schatten-regler:${s.regler}; --schatten-schublade:${s.schublade};`;
};
/* Seitenleiste (in beiden Themes dunkel): Schrift- und Flächentöne aus den Tokens als --sl-… */
const seitenleisteVariablen = () => Object.entries(V4_SEITENLEISTE)
  .map(([k, w]) => `--sl-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}:${w};`).join(" ");

/** Globale Gestaltung. Hover- und Glaseffekte brauchen echtes CSS. */
const bauStyles = () => `
:root{
  ${alsVariablen(C_HELL)}
  /* Dichte — systemweit umschaltbar zwischen Komfortabel und Kompakt */
  --zeile: 48px; --pad-y: 14px; --pad-x: 20px; --luft: 32px; --schrift: 14.5px;
  --block: 48px;                 /* Abstand zwischen Abschnitten — bewusst großzügig */
  /* V4-3a: Radiusstufen aus den Tokens (src/v4/tokens.js V4_RADIEN); die Altnamen zeigen darauf. */
  ${v4RadienVariablen()}
  --r: var(--v4-r-mittel); --r-gross: var(--v4-r-gross); --r-pille: var(--v4-r-pille);
  ${schattenVariablen("hell")}
  ${seitenleisteVariablen()}
  --sidebar-breite: 252px;
  --kopf-hoehe: 64px; --unter-hoehe: 48px;
}
/* Die dunkle Palette als eigener Satz. Das Attribut setzt themaSetzen. */
:root[data-thema="dunkel"]{ ${alsVariablen(C_DUNKEL)} ${schattenVariablen("dunkel")} }
.dicht{ --zeile: 36px; --pad-y: 8px; --pad-x: 14px; --luft: 20px; --block: 26px; --schrift: 13.5px; }

*{box-sizing:border-box; -webkit-tap-highlight-color:transparent;}
/* Sichtbarer Fokusring für Tastaturbedienung — überall, nicht nur bei Knöpfen */
:focus-visible{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand, 2px);
  box-shadow:0 0 0 var(--v4-fokus-abstand, 2px) var(--v4-focus-innen); border-radius:4px;}
/* Nur für Bildschirmleser */
.nurLeser{position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden;
  clip:rect(0,0,0,0); white-space:nowrap; border:0;}
/* Sprungmarke zum Inhalt */
.sprung{position:absolute; left:8px; top:-48px; z-index:100; background:${C.accent}; color:${C.aufAkzent};
  padding:10px 16px; border-radius:var(--v4-r-klein); font-size:13.5px; font-weight:600; text-decoration:none;
  transition:top .16s;}
.sprung:focus{top:8px;}
body{margin:0;}
.sw-root{
  min-height:100vh; background:${C.bg}; color:${C.text}; font-family:${FONT};
  font-size:var(--schrift); -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility;
}

/* ------------------------------- Gerüst -------------------------------- */
.huelle{display:flex; min-height:100vh;}
.seitenleiste{
  width:var(--sidebar-breite); flex-shrink:0; background:${C.sidebar}; color:var(--sl-schrift);
  display:flex; flex-direction:column; position:fixed; left:0; top:0; bottom:0; z-index:40;
  transition:transform .24s cubic-bezier(.4,0,.2,1);
}
.inhalt{flex:1; margin-left:0; min-width:0; display:flex; flex-direction:column;}
.fokus .seitenleiste{transform:translateX(-100%);}

.marke{padding:22px 20px 18px; display:flex; align-items:center; gap:11px;
  border-bottom:1px solid var(--sl-trenner);}
.marke .wortmarke{margin-bottom:2px;}

.snav{flex:1; overflow-y:auto; padding:14px 12px 20px;}
.snav::-webkit-scrollbar{width:5px;}
.snav::-webkit-scrollbar-thumb{background:var(--sl-griff); border-radius:3px;}
.sgruppe{font-size:10.5px; font-weight:700; letter-spacing:.11em; text-transform:uppercase;
  color:var(--sl-schrift-gruppe); padding:20px 14px 8px;}
.slink{
  display:flex; align-items:center; gap:12px; width:100%; border:none; background:transparent;
  color:var(--sl-schrift-leise); font-family:inherit; font-size:14px; font-weight:500;
  padding:11px 14px; border-radius:var(--v4-r-mittel); cursor:pointer; text-align:left;
  transition:background .14s, color .14s; margin-bottom:1px; position:relative;
}
.slink:hover{background:var(--sl-hover); color:var(--sl-schrift);}
/* Aktiv über helle Fläche statt Akzentfarbe — Teal auf Anthrazit erreicht nur 2,7:1 */
.slink.on{background:var(--sl-an); color:var(--sl-schrift); font-weight:600;}
.slink.on::before{content:""; position:absolute; left:0; top:9px; bottom:9px; width:3px;
  border-radius:0 3px 3px 0; background:${C.accentOrig};}
.slink .zahl{margin-left:auto; font-size:11px; font-weight:700; padding:2px 7px; border-radius:var(--v4-r-pille);
  background:var(--sl-zahl); ${'' /* Zähler */}}
.slink .zahl.warn{background:${C.danger}; color:${istDunkel() ? C.bg : "var(--sl-schrift)"};}
.sfuss{padding:14px 16px; border-top:1px solid var(--sl-trenner); font-size:12px;
  color:var(--sl-schrift-fuss);}

/* Die Kopfzeile sitzt im klebenden .kopfblock (gestalt/stil.js), zusammen mit der Unterleiste. */
.kopfleiste{
  padding:0 16px; height:var(--kopf-hoehe);
  display:flex; align-items:center; gap:12px;
}
.suchknopf{
  display:flex; align-items:center; gap:9px; border:1px solid ${C.line}; background:${C.flaeche};
  border-radius:var(--r-pille); height:40px; padding:0 8px 0 14px; cursor:pointer; font-family:inherit;
  font-size:13px; color:${C.dim}; min-width:0; flex-shrink:0; transition:border-color .14s;
}
.suchknopf:hover{border-color:${C.steuer};}
.suchknopf kbd{margin-left:6px; font-size:10.5px; font-family:inherit; padding:2px 6px;
  border-radius:6px; background:${C.flaecheStill}; border:1px solid ${C.lineSoft}; color:${C.dim};}

main.bereich{flex:1; padding:var(--luft) var(--luft) 96px; max-width:1720px; width:100%;}

/* ------------------------------ Bausteine ------------------------------ */
/* Auf Sea Salt hebt sich Weiß nur mit 1,3:1 ab. Der Rand macht die Kante
   sichtbar, der Schatten gibt die Ebene — beides zusammen trägt. */
.karte{background:${C.flaeche}; border:1px solid ${C.line}; border-radius:var(--r-gross);
  box-shadow:var(--schatten);}
/* E1: eingelassene Gruppe — Tabellenkopf, Hinweiskasten, Einsatzfläche */
.karte-still{background:${C.flaecheStill}; border:1px solid ${C.lineSoft}; border-radius:var(--r-gross);}
/* Typografische Sprünge statt gleichmäßiger Stufen — das Auge soll sofort
   wissen, wo es anfängt. */
h1.titel{font-size:38px; font-weight:300; letter-spacing:-.045em; line-height:1.08;
  margin:0 0 10px; color:${C.text};}
h1.titel b{font-weight:680;}
.untertitel{font-size:15.5px; color:${C.dim}; line-height:1.6; max-width:680px; margin:0;}
.abschnitt{margin-top:var(--block);}
.abschnitt-titel{font-size:19px; font-weight:640; letter-spacing:-.02em; margin:0 0 4px;}
.abschnitt-sub{font-size:13.5px; color:${C.dim}; line-height:1.5; margin:0 0 18px;}
/* Aufklapper für Zweitrangiges */
.mehr{border:none; background:transparent; color:${C.accent}; font-family:inherit; font-size:13.5px;
  font-weight:600; cursor:pointer; padding:8px 0; display:inline-flex; align-items:center; gap:7px;}
.mehr:hover{color:${C.accentDeep};}
.mehr span{transition:transform .18s;}
.mehr.auf span{transform:rotate(90deg);}
.karte-kopf{display:flex; align-items:center; justify-content:space-between; gap:14px;
  padding:var(--pad-y) var(--pad-x); border-bottom:1px solid ${C.line};}
.karte-hover{transition:box-shadow .16s, border-color .16s;}
.karte-hover:hover{box-shadow:var(--schatten-hoch); border-color:${C.lineStark};}

.btn{
  display:inline-flex; align-items:center; justify-content:center; gap:7px;
  min-height:40px; padding:0 18px; font-size:13.5px; font-weight:560; font-family:inherit; cursor:pointer;
  border-radius:var(--r-pille); border:1px solid ${C.line}; background:${C.flaeche}; color:${C.text};
  transition:background .14s, border-color .14s, color .14s; white-space:nowrap; line-height:1.2;
}
.btn:hover{background:${C.bg}; border-color:${C.steuer};}
.btn:active{transform:translateY(.5px);}
.btn:disabled{opacity:.45; cursor:not-allowed; transform:none;}
.btn:focus-visible{outline:2px solid ${C.accent}; outline-offset:2px;}
.btn-primary{background:${C.accent}; border-color:${C.accent}; color:${C.aufAkzent};}
.btn-primary:hover{background:${C.accentHi}; border-color:${C.accentHi}; color:${C.aufAkzent};}
.btn-quiet{background:transparent; border-color:transparent; color:${C.dim};}
.btn-quiet:hover{background:${C.bg}; color:${C.text};}
.btn-danger{background:${C.dangerLight}; border-color:${C.dangerLight}; color:${C.danger};}
.btn-danger:hover{background:${C.flaeche}; border-color:${C.danger};}
.btn-ok{background:${C.ok}; border-color:${C.ok}; color:${C.aufAkzent};}
.btn-ok:hover{filter:brightness(1.08);}
.btn-warn{background:${C.warnLight}; border-color:${C.warnLight}; color:${C.text};}
.btn-warn:hover{background:${C.flaeche}; border-color:${C.warn};}
.btn-sm{min-height:34px; padding:0 14px; font-size:12.5px;}

.inp,.sel,textarea.inp{
  width:100%; min-height:40px; padding:9px 12px; border-radius:var(--r); border:1px solid ${C.line};
  background:${C.flaeche}; color:${C.text}; font-size:13.5px; font-family:inherit;
  transition:border-color .14s, box-shadow .14s;
}
.inp:hover,.sel:hover{border-color:${C.steuer};}
.inp:focus,.sel:focus,textarea.inp:focus{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand, 2px);
  border-color:var(--v4-steuer);}
.inp::placeholder{color:${C.dim}; opacity:.72;}
.sel{appearance:none; padding-right:32px;
  background-image:linear-gradient(45deg, transparent 50%, var(--v4-dim) 50%), linear-gradient(135deg, var(--v4-dim) 50%, transparent 50%);
  background-repeat:no-repeat; background-position:right 18px center, right 13px center; background-size:5px 5px, 5px 5px;}

.pille{display:inline-flex; align-items:center; gap:5px; padding:4px 11px; border-radius:var(--v4-r-pille);
  font-size:12.5px; font-weight:600; background:${C.flaecheStill}; color:${C.dim};
  white-space:nowrap; font-variant-numeric:tabular-nums;}
.pille-sm{padding:2px 9px; font-size:11.5px;}
/* Ohne Rand: die Tönung trägt, das Wort daneben ist die Aussage. */
.pille-ok{background:${C.okLight}; color:${C.ok};}
.pille-warn{background:${C.warnLight}; color:${C.warn};}
.pille-danger{background:${C.dangerLight}; color:${C.danger};}
.pille-accent{background:${C.accentLight}; color:${C.accent};}

/* Rundes Namenszeichen — ersetzt Fotos, die wir nicht haben */
.avatar{width:38px; height:38px; border-radius:50%; flex-shrink:0; display:flex;
  align-items:center; justify-content:center; font-size:13px; font-weight:650;
  background:${C.flaecheStill}; color:${C.dim}; letter-spacing:-.02em;}
.avatar-sm{width:30px; height:30px; font-size:11.5px;}
/* Schichtmarke mit linkem Akzentstrich statt voller Farbfläche */
.schicht{display:flex; flex-direction:column; gap:1px; padding:7px 10px; border-radius:var(--v4-r-klein);
  line-height:1.25; min-width:0;}
.schicht b{font-size:12px; font-weight:640;}
.schicht span{font-size:11px; opacity:.78; white-space:nowrap;}
/* Freie Zelle im Plan — sichtbar, aber ruhig */
.leerzelle{border:1.5px dashed ${C.line}; border-radius:var(--v4-r-klein); background:transparent;}
/* V4-3a: Planzelle mit der kleinen Radiusstufe (Referenz design/v4-glass .shift, 8 px); Fläche und Fokus unverändert. */
.planzelle{border-radius:var(--v4-r-klein);}

.rubrik{font-size:11px; font-weight:700; letter-spacing:.10em; text-transform:uppercase; color:${C.dim};}

/* Tabellen — der Kern jeder Planungsansicht */
table.raster{border-collapse:separate; border-spacing:0; width:100%;}
table.raster th{font-size:11.5px; font-weight:600; letter-spacing:.04em; text-transform:uppercase;
  color:${C.dim}; padding:10px var(--pad-x); border-bottom:1px solid ${C.line}; text-align:left;
  background:${C.bg}; position:sticky; top:0; z-index:2;}
table.raster td{padding:0 var(--pad-x); height:var(--zeile); border-bottom:1px solid ${C.lineSoft};
  font-size:13.5px; vertical-align:middle;}
table.raster tbody tr:hover td{background:${C.bg};}
table.raster tbody tr[data-gewaehlt="1"] td{background:${C.accentLight};}

/* Filter als einzelne Pillen statt als Schalterleiste — luftiger und
   auf dem Telefon leichter zu treffen. */
.seg{display:inline-flex; gap:8px; max-width:100%; overflow-x:auto; padding:2px;}
.seg button{border:1px solid ${C.line}; background:${C.flaeche}; cursor:pointer;
  font-family:inherit; font-size:13px; font-weight:550; color:${C.dim};
  padding:8px 16px; border-radius:var(--v4-r-pille); white-space:nowrap; flex-shrink:0;
  transition:background .14s, color .14s, border-color .14s;}
.seg button:hover{border-color:${C.steuer};}
.seg button.on{background:${C.accentLight}; color:${C.accent}; border-color:${C.accent}; font-weight:620;}

.reiterreihe{display:flex; gap:7px; flex-wrap:nowrap; overflow-x:auto; padding-bottom:5px;
  margin-bottom:14px; scrollbar-width:thin;}
.reiterreihe::-webkit-scrollbar{height:4px;}
.reiterreihe::-webkit-scrollbar-thumb{background:${C.lineStark}; border-radius:2px;}
.reiterreihe > *{flex-shrink:0;}

.hakenliste{list-style:none; padding:0; margin:0;}
.hakenliste li{display:flex; gap:10px; align-items:flex-start; padding:7px 0; font-size:13.5px;}

.schalter{width:40px; height:23px; border-radius:var(--v4-r-pille); border:none; cursor:pointer; padding:0;
  position:relative; transition:background .18s; flex-shrink:0; background:${C.steuer};}
.schalter.on{background:${C.accent};}
.schalter i{position:absolute; top:2.5px; left:2.5px; width:18px; height:18px; border-radius:50%;
  background:${C.aufAkzent}; box-shadow:var(--schatten-regler); transition:transform .18s;}
.schalter.on i{transform:translateX(17px);}

/* Tastaturkürzel als Marke im Text */
kbd.taste{display:inline-flex; align-items:center; justify-content:center; min-width:19px; height:19px;
  padding:0 5px; border-radius:5px; background:${C.bg}; border:1px solid ${C.line};
  font-family:inherit; font-size:11px; font-weight:600; color:${C.dim};}

/* Blätter und Überlagerungen */
.blatt{background:${C.flaeche}; border-radius:var(--r-gross); box-shadow:var(--schatten-blatt);
  border:1px solid ${C.line};}
/* Der Rücken hinter einem Blatt.

   Diese Regel fehlte, und zwar für alle achtundzwanzig Dialoge der
   Anwendung zugleich. Ohne sie war der Rücken ein gewöhnlicher Block im
   Textfluss: keine feste Lage, keine Ebene, keine Abdunklung. Das Blatt
   landete am linken Seitenrand — also unter der festen Seitenleiste, die
   es zur Hälfte verdeckte. Auf breiten Bildschirmen fiel das am stärksten
   auf, weil der Inhalt daneben mittig steht und der Dialog nicht.

   „margin:auto" auf dem Blatt statt „align-items:center" ist Absicht: Ein
   Dialog, der höher ist als das Fenster, wird bei zentrierter Ausrichtung
   oben abgeschnitten, und der abgeschnittene Teil ist nicht erreichbar.
   So zentriert er, solange Platz ist, und lässt sonst scrollen. */
.sheet-back{position:fixed; inset:0; z-index:90; display:flex; justify-content:center;
  background:var(--c-ueberlagerung); backdrop-filter:blur(6px);
  padding:24px; overflow-y:auto; overscroll-behavior:contain;
  animation:blattauf .16s cubic-bezier(.4,0,.2,1);}
.sheet-back > .blatt{width:100%; margin:auto; outline:none;}
/* V4-2 (DESIGNSYSTEM Gate 4): bei reduzierter Transparenz ohne Weichzeichner; die Abdunklung bleibt. */
@media (prefers-reduced-transparency: reduce){ .sheet-back{backdrop-filter:none; -webkit-backdrop-filter:none;} }
@keyframes blattauf{from{opacity:0;} to{opacity:1;}}
.zeile-hover:hover{background:${C.bg};}

/* Meldungsstreifen mit Rücknahme */
.toast{position:fixed; bottom:24px; left:50%; transform:translateX(-50%); z-index:95;
  background:${C.text}; color:${C.flaeche}; padding:12px 16px; border-radius:var(--r); font-size:13.5px;
  box-shadow:var(--schatten-toast); display:flex; align-items:center; gap:14px;
  width:max-content; max-width:92vw; animation:auf .2s cubic-bezier(.4,0,.2,1);}
@keyframes auf{from{opacity:0; transform:translate(-50%,10px);} to{opacity:1; transform:translate(-50%,0);}}
.toast button{border:none; background:transparent; color:${C.accentGlanz}; font-family:inherit;
  font-size:13px; font-weight:650; cursor:pointer; padding:0;}
/* Fünf Sekunden Rücknahmefrist, sichtbar als schrumpfender Ring */
.toast-uhr{width:16px; height:16px; border-radius:50%; border:2px solid ${C.steuer};
  position:relative; flex-shrink:0;}
.toast-uhr i{position:absolute; inset:-2px; border-radius:50%; border:2px solid ${C.accentGlanz};
  border-right-color:transparent; border-bottom-color:transparent;
  animation:uhr 5s linear forwards;}
@keyframes uhr{from{transform:rotate(0deg); opacity:1;} to{transform:rotate(360deg); opacity:.25;}}
@keyframes pulsieren{0%,100%{opacity:.55;} 50%{opacity:1;}}
/* Ladegerüst: ein ruhiges Pulsieren statt eines Drehrads */
.pulsiert{animation:pulsieren 1.6s ease-in-out infinite;}
/* W23 P1-3b: Crystal-1.5-konformer ruhiger Ladehinweis für nachgeladene Spezialansichten (kein Spinner-Flimmern) */
.c15-ansicht-laedt{padding:var(--pad-y) var(--pad-x); display:grid; gap:10px; margin-bottom:16px;}
.c15-ansicht-laedt.kompakt{padding:10px 14px; margin-bottom:0;}
.c15-ladebalken{width:180px; max-width:60%; height:14px; border-radius:var(--v4-r-mikro); background:${C.lineSoft};}
.c15-ladetext{font-size:13px; color:${C.dim};}
@media (max-width: 1024px){ .nur-breit{display:none !important;} }
/* Zweispaltige Ansichten stapeln, sobald es eng wird — sonst quetscht sich
   die schmale Spalte auf einen unbrauchbaren Streifen. */
@media (max-width: 900px){ .zweispaltig{grid-template-columns:1fr !important;} }
/* Rechtstexte: auf dem Telefon steht die Auswahl über dem Text, nicht daneben */
@media (max-width: 900px){ .rechtsraster{grid-template-columns:1fr !important; gap:16px !important;}
  .rechtsraster > nav{flex-direction:row !important; position:static !important; overflow-x:auto;} }
/* transition-property:none: allein mit der kurzen Dauer startete jeder Themenwechsel an jedem Element einen Übergang
   (Vorgabe transition-property:all) — in „Prüfung“ (~19 600 Elemente) sekundenlange Stilberechnung. */
@media (prefers-reduced-motion: reduce){
  *{animation-duration:.01ms !important; animation-iteration-count:1 !important;
    transition-property:none !important; transition-duration:.01ms !important;}
  .toast-uhr i{animation:none; opacity:.5;}
  .toast{animation:none;}
  .sheet-back{animation:none;}
  *{scroll-behavior:auto !important;}
}

::-webkit-scrollbar{width:10px; height:10px;}
::-webkit-scrollbar-thumb{background:${C.lineStark}; border-radius:5px; border:3px solid ${C.bg};}
::-webkit-scrollbar-track{background:transparent;}

/* Kontrastmodus für den Feldeinsatz */
.feldmodus{--schrift:16px;}
.feldmodus .karte{border-color:${C.lineStark};}
.feldmodus table.raster td{border-bottom-color:${C.line};}

@media (max-width: 1024px){
  .seitenleiste{transform:translateX(-100%); box-shadow:var(--schatten-schublade);}
  .seitenleiste.offen{transform:translateX(0);}
  .inhalt{margin-left:0;}
  main.bereich{padding:16px 14px 96px;}
}
@media (min-width: 1025px){ .nur-schmal{display:none !important;} }

/* Der Umbruchpunkt, der fehlte.

   Bis hierher gab es genau einen bei 1024px — für eine Anwendung, die den
   Beschäftigten ausdrücklich eine Telefonansicht verspricht, endete die
   Anpassung also dort, wo sie erst anfangen müsste. Zwischen 320 und 480
   Pixeln passierte nichts mehr.

   Ein Raster mit einunddreißig Spalten lässt sich auf dieser Breite nicht
   retten. Es bekommt stattdessen Tippflächen, die mit dem Daumen zu treffen
   sind, und alles daneben wird ruhiger statt gedrängter. */
@media (max-width: 560px){
  .pille{max-width:100%; white-space:normal; text-align:left;}
  .btn{white-space:normal; max-width:100%; padding-top:8px; padding-bottom:8px; text-align:center;}
  main.bereich{padding:12px 10px 88px;}
  /* Die Kopfleiste schob das Dokument auf 769px auf einem 390px breiten
     Gerät — gemessen, nicht geschätzt. Die Werkzeuge rechts sind auf dem
     Telefon ohnehin zweitrangig; die Suche bleibt, der Rest tritt ab. */
  .kopfleiste{padding-left:8px; padding-right:8px; gap:8px;}
  .kopfleiste .kopf-werkzeuge{display:none !important;}
  .suchknopf kbd{display:none;}
  .suchknopf{min-width:0; flex:1 1 auto;}
  /* Vierundvierzig Pixel sind die Untergrenze für eine Fläche, die mit dem
     Daumen getroffen werden soll. */
  .planzelle{min-height:44px !important;}
  .seg button{padding:8px 13px;}
  /* Unter sechzehn Pixeln zoomt iOS beim Antippen in das Feld hinein */
  .inp,.sel,textarea{font-size:16px !important;}
  .karte{border-radius:var(--v4-r-mittel);}
  /* Auf dem Telefon zählt jeder Millimeter Breite: der Rand um ein Blatt
     schrumpft, das Blatt selbst nimmt die volle Breite. */
  .sheet-back{padding:10px;}
  .sheet-back > .blatt{border-radius:var(--v4-r-mittel);}
}

/* WP-35: Datentabelle der Abrechnungsdaten (Zuschlaege je Person) ohne
   Querscrollen bis 480px. Jede Zeile wird zur Karte; die Spaltenkoepfe
   bleiben fuer Vorlesesoftware im Dokument (nur unsichtbar), jede Zelle
   traegt ihre Beschriftung ueber data-label. */
@media (max-width: 480px){
  table.raster-stapel{min-width:0 !important; display:block;}
  table.raster-stapel thead{position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0);}
  table.raster-stapel tbody, table.raster-stapel tr{display:block;}
  table.raster-stapel tr{padding:8px 0; border-bottom:1px solid ${C.line};}
  table.raster-stapel td{display:flex; justify-content:space-between; align-items:center; gap:12px; height:auto; min-height:30px; border-bottom:0;}
  table.raster-stapel td::before{content:attr(data-label); font-size:11.5px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${C.dim};}
  table.raster-stapel td:first-child::before{content:none;}
  /* Reiterleiste der Abrechnungsdaten: umbrechen statt innen zu scrollen */
  .seg-umbruch .seg{flex-wrap:wrap; overflow-x:visible;}
}

@media print{
  .seitenleiste,.kopfblock,.kopfleiste,.noprint,.toast{display:none !important;}
  .inhalt{margin-left:0;}
  .sw-root{background:#fff;}
  .karte{border-color:#D1D5DB; box-shadow:none; break-inside:avoid;}
}
${gestaltStil()}
${v4AppVariablen()}
${v4AppStil()}
${geraeteStil()}
${rahmenStil()}
`;

/** @param {() => Promise<Record<string, any>>} laden @param {string} name */
const lazyBenannt = (laden, name) => lazy(() => mitChunkErholung(laden, {
  hatAusstehend: () => !!SP.ausstehend(),
  swWartend: () => SP.swUpdateWartend(),
}).then((m) => ({ default: m[name] })));

/* W23 P1-3b: Ruhiger Crystal-1.5-Ladehinweis ohne Drehrad oder Farb-/Formliterale. */
function AnsichtLadehinweis({ kompakt = false }) {
  return (
    <div className={`karte-still c15-ansicht-laedt${kompakt ? " kompakt" : ""}`}
      role="status" aria-live="polite" aria-busy="true">
      <div className="pulsiert c15-ladebalken" aria-hidden="true" />
      <span className="c15-ladetext">Ansicht wird geladen …</span>
    </div>
  );
}

/* W23 P1-3b: Nachgeladene Rollen-, Spezial- und Dialogansichten außerhalb des Startseiten-Kerns. */
const BetreiberGrosskunden = lazyBenannt(() => import("./ansichten/betreibergrosskunden.jsx"), "BetreiberGrosskunden");
const BetreiberMandanten = lazyBenannt(() => import("./ansichten/betreibermandanten.jsx"), "BetreiberMandanten");
const BetreiberDetail = lazyBenannt(() => import("./ansichten/betreiberdetail.jsx"), "BetreiberDetail");
const MandantNeuAnlegen = lazyBenannt(() => import("./ansichten/mandantneuanlegen.jsx"), "MandantNeuAnlegen");
const Selbststarts = lazyBenannt(() => import("./ansichten/selbststarts.jsx"), "Selbststarts");
const Einrichtungszugriff = lazyBenannt(() => import("./ansichten/einrichtungszugriff.jsx"), "Einrichtungszugriff");
const Demozugaenge = lazyBenannt(() => import("./ansichten/demozugaenge.jsx"), "Demozugaenge");
const Adressaenderungen = lazyBenannt(() => import("./ansichten/adressaenderungen.jsx"), "Adressaenderungen");
const BetreiberRechnungen = lazyBenannt(() => import("./ansichten/betreiberrechnungen.jsx"), "BetreiberRechnungen");
const BetreiberKiKosten = lazyBenannt(() => import("./ansichten/betreiber-ki-kosten.jsx"), "BetreiberKiKosten");
const BetreiberRabatte = lazyBenannt(() => import("./ansichten/betreiberrabatte.jsx"), "BetreiberRabatte");
const Mandantenrechner = lazyBenannt(() => import("./ansichten/mandantenrechner.jsx"), "Mandantenrechner");
const Pakete = lazyBenannt(() => import("./ansichten/pakete.jsx"), "Pakete");
const BetreiberTarife = lazyBenannt(() => import("./ansichten/betreiber-tarife.jsx"), "BetreiberTarife");
const BetreiberMeldungen = lazyBenannt(() => import("./ansichten/betreibermeldungen.jsx"), "BetreiberMeldungen");
const BetreiberSicherungen = lazyBenannt(() => import("./ansichten/betreiber-governance.jsx"), "BetreiberSicherungen");
const BetreiberDatenschutz = lazyBenannt(() => import("./ansichten/betreiber-governance.jsx"), "BetreiberDatenschutz");
const BetreiberLoeschbuch = lazyBenannt(() => import("./ansichten/betreiber-governance.jsx"), "BetreiberLoeschbuch");
const BetreiberDienstmodelle = lazyBenannt(() => import("./ansichten/betreiberdienstmodelle.jsx"), "BetreiberDienstmodelle");
const BranchenregelwerkeEditor = lazyBenannt(() => import("./ansichten/BranchenregelwerkeEditor.jsx"), "BranchenregelwerkeEditor");
const Tarifwerk = lazyBenannt(() => import("./ansichten/tarifwerk.jsx"), "Tarifwerk");
const Lagebild = lazyBenannt(() => import("./ansichten/lagebild.jsx"), "Lagebild");
const Monatsplan = lazyBenannt(() => import("./ansichten/monatsplan.jsx"), "Monatsplan");
const Einsatzplan = lazyBenannt(() => import("./ansichten/einsatzplan.jsx"), "Einsatzplan");
const Schichtfolge = lazyBenannt(() => import("./ansichten/schichtfolge.jsx"), "Schichtfolge");
const Dienstarten = lazyBenannt(() => import("./ansichten/dienstarten.jsx"), "Dienstarten");
const AntraegeGeteilt = lazyBenannt(() => import("./ansichten/antraegegeteilt.jsx"), "AntraegeGeteilt");
const Personal = lazyBenannt(() => import("./ansichten/personal.jsx"), "Personal");
const ZugangsUebergang = lazyBenannt(() => import("./ansichten/zugangsuebergang.jsx"), "ZugangsUebergang");
const EigenenZugangSperren = lazyBenannt(() => import("./ansichten/eigenzugang.jsx"), "EigenenZugangSperren");
const Planstand = lazyBenannt(() => import("./ansichten/planstand.jsx"), "Planstand");
const Qualifikationsmatrix = lazyBenannt(() => import("./ansichten/qualifikationsmatrix.jsx"), "Qualifikationsmatrix");
const Kompetenzen = lazyBenannt(() => import("./ansichten/kompetenzen.jsx"), "Kompetenzen");
const Untergrenzen = lazyBenannt(() => import("./ansichten/untergrenzen.jsx"), "Untergrenzen");
const Lenkzeiten = lazyBenannt(() => import("./ansichten/lenkzeiten.jsx"), "Lenkzeiten");
const Einarbeitung = lazyBenannt(() => import("./ansichten/einarbeitung.jsx"), "Einarbeitung");
const Bereitschaft = lazyBenannt(() => import("./ansichten/bereitschaft.jsx"), "Bereitschaft");
const Ablaufansicht = lazyBenannt(() => import("./ansichten/ablauf.jsx"), "Ablaufansicht");
const Einfuehrung = lazyBenannt(() => import("./ansichten/ablauf.jsx"), "Einfuehrung");
const Handbuch = lazyBenannt(() => import("./ansichten/handbuch.jsx"), "Handbuch");
const OffeneSchichten = lazyBenannt(() => import("./ansichten/offeneschichten.jsx"), "OffeneSchichten");
const Hilfe = lazyBenannt(() => import("./ansichten/hilfe.jsx"), "Hilfe");
const Datenschutz = lazyBenannt(() => import("./ansichten/datenschutz.jsx"), "Datenschutz");
const Selbstplanung = lazyBenannt(() => import("./ansichten/selbstplanung.jsx"), "Selbstplanung");
const Notrufe = lazyBenannt(() => import("./ansichten/notrufe.jsx"), "Notrufe");
const Belastung = lazyBenannt(() => import("./ansichten/belastung.jsx"), "Belastung");
const Sondereinsaetze = lazyBenannt(() => import("./ansichten/sondereinsaetze.jsx"), "Sondereinsaetze");
const Auftraggeberbericht = lazyBenannt(() => import("./ansichten/auftraggeberbericht.jsx"), "Auftraggeberbericht");
const Schichtuebergabe = lazyBenannt(() => import("./ansichten/schichtuebergabe.jsx"), "Schichtuebergabe");
const Belastbarkeit = lazyBenannt(() => import("./ansichten/belastbarkeit.jsx"), "Belastbarkeit");
const Datenmitnahme = lazyBenannt(() => import("./ansichten/datenmitnahme.jsx"), "Datenmitnahme");
const Zeitachse = lazyBenannt(() => import("./ansichten/zeitachse.jsx"), "Zeitachse");
const SchwarzesBrett = lazyBenannt(() => import("./ansichten/schwarzesbrett.jsx"), "SchwarzesBrett");
const Nachweise = lazyBenannt(() => import("./ansichten/nachweise.jsx"), "Nachweise");
const Wunschdienste = lazyBenannt(() => import("./ansichten/wunschdienste.jsx"), "Wunschdienste");
const Verteilung = lazyBenannt(() => import("./ansichten/verteilung.jsx"), "Verteilung");
const Jahresansicht = lazyBenannt(() => import("./ansichten/jahresansicht.jsx"), "Jahresansicht");
const Dienstbuch = lazyBenannt(() => import("./ansichten/dienstbuch.jsx"), "Dienstbuch");
const Pruefung = lazyBenannt(() => import("./ansichten/pruefung.jsx"), "Pruefung");
const Tagesdetail = lazyBenannt(() => import("./ansichten/tagesdetail.jsx"), "Tagesdetail");
const Import = lazyBenannt(() => import("./ansichten/import.jsx"), "Import");
const Assistent = lazyBenannt(() => import("./ansichten/assistent.jsx"), "Assistent");
const Notizen = lazyBenannt(() => import("./ansichten/notizen.jsx"), "Notizen");
const Mehrfach = lazyBenannt(() => import("./ansichten/mehrfach.jsx"), "Mehrfach");
const NachweisPflege = lazyBenannt(() => import("./ansichten/nachweispflege.jsx"), "NachweisPflege");
const Assistent2 = lazyBenannt(() => import("./ansichten/assistent2.jsx"), "Assistent2");
const Schnellbesetzung = lazyBenannt(() => import("./ansichten/schnellbesetzung.jsx"), "Schnellbesetzung");
const Eskalation = lazyBenannt(() => import("./ansichten/eskalation.jsx"), "Eskalation");
const AusgleichPlanen = lazyBenannt(() => import("./ansichten/ausgleichplanen.jsx"), "AusgleichPlanen");
const Krankmeldung = lazyBenannt(() => import("./ansichten/krankmeldung.jsx"), "Krankmeldung");
const Nachrichten = lazyBenannt(() => import("./ansichten/nachrichten.jsx"), "Nachrichten");

function Betrieb({ sitz, akt }) {
  const m = sitz.mandant;
  const [tests, setTests] = useState(null);
  const [laeuftTest, setLaeuftTest] = useState(false);

  /* Die Planung bekommt kein leeres Blatt mehr. Sie darf Standorte führen
     und die Rollen benennen — beides braucht sie täglich; alles Übrige
     bleibt der Leitung. */
  if (!darf(sitz, "org.edit")) {
    if (sitz.person.rolle === "planer")
      return (
        <div>
          <H1 sub="Standorte und Bezeichnungen. Stammdaten und Regelwerk führt die Organisationsleitung.">Betrieb</H1>
          <Standorte sitz={sitz} akt={akt} />
          {/* Jugendarbeitsschutz „mehrschichtig“: die Planung sieht den Stand, ändert ihn nicht (N-08 b, 06.12.2026). */}
          {darf(sitz, "pattern.edit") && <JugendschutzSchalter sitz={sitz} akt={akt} nurLesen />}
          {/* WP-19.0: Branchenmodule — die Planung sieht den Stand und nutzt eingeschaltete Module, schaltet nicht. */}
          <BranchenModule sitz={sitz} akt={akt} darf={(r) => darf(sitz, r)}
            kontext={{ personenImDienst: (t, daId) => ((besetzung(m, t) || {})[daId] || { personen: [] }).personen }} />
          <AnsichtFehlerSchutz kompakt>
          <Suspense fallback={<AnsichtLadehinweis />}>
            <BranchenregelwerkeEditor sitz={sitz} eingebettet stichtag={heute()} />
          </Suspense>
          </AnsichtFehlerSchutz>
        </div>);
    if (sitz.person?.rolle === "betriebsrat")
      return (
        <div>
          <H1 sub="Nur-Lesen-Einsicht in Branchenregelwerke ohne personenbezogene Daten. Änderungen führt die Organisationsleitung.">Branchenregelwerke (Betriebsrat)</H1>
          <AnsichtFehlerSchutz kompakt>
          <Suspense fallback={<AnsichtLadehinweis />}>
            <BranchenregelwerkeEditor sitz={sitz} eingebettet stichtag={heute()} />
          </Suspense>
          </AnsichtFehlerSchutz>
        </div>);
    return <Card><Leer titel="Kein Zugriff" text="Die Betriebsverwaltung ist der Organisationsleitung vorbehalten." /></Card>;
  }
  const p = preis(sitz.db, m);

  return (
    <div>
      <H1 sub={`Stammdaten, Tarifwerk und ${mehrzahl(m.einheitLabel)}. Änderungen hier wirken auf Prüfung und Abrechnung.`}>Betrieb</H1>

      {/* Referenz 37: oben die Betriebskarte mit den Einheiten und das Tarifwerk (betrieb-ueberblick.jsx); darunter
          wie bisher nach Häufigkeit: Standorte und Schalter, Stammdaten, Struktur und Regelwerk, Rechte, Werkzeuge. */}
      <AnsichtFehlerSchutz kompakt>
      <Suspense fallback={<AnsichtLadehinweis />}>
        <BetriebUeberblick m={m} tarifwerk={<Tarifwerk sitz={sitz} akt={akt} />} />
        {SP.zugangsdaten() && !SP.zugangsdaten().demo && <SlaWartung key={JSON.stringify([m.id, sitz.person?.id, sitz.person?.rolle])} />}
      </Suspense>
      </AnsichtFehlerSchutz>

      <Abschnitt sub="Standorte, Erfassung und Freigabe. Änderungen hier wirken auf Planung und Abrechnung.">
        Standorte und Schalter</Abschnitt>

      <Standorte sitz={sitz} akt={akt} />

      <GeoSchalter sitz={sitz} akt={akt} />

      <OfflineSchalter sitz={sitz} akt={akt} />

      <ResturlaubSchalter sitz={sitz} akt={akt} />

      <Einsatzorte sitz={sitz} akt={akt} />

      <PlanFreigabeSchalter sitz={sitz} akt={akt} />

      <JugendschutzSchalter sitz={sitz} akt={akt} />

      {/* W214 (N-09): Art der Vertretung — nur mit Kennzeichen vom Server, Festlegen nur die Leitung. */}
      <VertretungArt sitz={sitz} akt={akt} />

      {/* WP-19.0: Branchenmodule — Einschalten nur mit org.edit, Wann/Wer und Prüfung beim Server. */}
      <BranchenModule sitz={sitz} akt={akt} darf={(r) => darf(sitz, r)}
        kontext={{ personenImDienst: (t, daId) => ((besetzung(m, t) || {})[daId] || { personen: [] }).personen }} />

      <Abschnitt sub="Name, Branche und Bundesland. Das Bundesland bestimmt die gesetzlichen Feiertage im ganzen Plan.">
        Stammdaten</Abschnitt>

      <Card style={{ marginBottom: 16 }}>
        <CardHead right={<Pill tone="accent">{eur(p.gesamt)} / Monat</Pill>}>Stammdaten</CardHead>
        <div style={{ padding: 22, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 15 }}>
          <Field label="Name des Betriebs"><Inp value={m.name} onChange={(e) => akt.setzeFeld("name", e.target.value)} /></Field>
          <Field label="Branche"><Sel value={m.branche} onChange={(e) => akt.setzeBranche(e.target.value)}>
            {BRANCHEN.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Sel></Field>
          <Field label="Bezeichnung der Einheiten" hint="Wirkt in der gesamten Oberfläche.">
            <Inp value={m.einheitLabel} onChange={(e) => akt.setzeFeld("einheitLabel", e.target.value)} /></Field>
          <Field label="Bundesland"
            hint={gemeindeHinweis(m.bundesland)
              ? `Bestimmt die gesetzlichen Feiertage. ${gemeindeHinweis(m.bundesland)} Bitte für euren Ort prüfen.`
              : "Bestimmt die gesetzlichen Feiertage."}>
            <Sel value={m.bundesland} onChange={(e) => akt.setzeFeld("bundesland", e.target.value)}>
              {LAENDER.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Sel></Field>
        </div>
      </Card>

      <Abschnitt sub={`Woraus der Betrieb besteht und welche Grenzen für die Planung gelten. Das Regelwerk ist die Grundlage jeder Prüfung — was hier steht, meldet die Prüfung später als Verstoß.`}>
        Struktur und Regelwerk</Abschnitt>

      <div className="c15-betrieb-raster">
        <div className="c15-betrieb-links">
          <Card>
            <CardHead right={<Btn size="sm" onClick={akt.neueEinheit}>Hinzufügen</Btn>}>{mehrzahl(m.einheitLabel)}</CardHead>
            <div style={{ padding: 22 }}>
              {m.einheiten.map((e) => {
                const standortGueltig = !!e.standortId && Array.isArray(m.standorte) && m.standorte.some((st) => st && st.id === e.standortId);
                return (
                <div key={e.id} style={{ display: "flex", gap: 11, alignItems: "center", flexWrap: "wrap", marginBottom: 11 }}>
                  <Farbpunkt wert={e.farbe} onChange={(c) => akt.setzeEinheit(e.id, "farbe", c)}
                    titel={`Farbe von ${e.name}`} />
                  <Inp value={e.name} aria-label="Name der Einheit" onChange={(ev) => akt.setzeEinheit(e.id, "name", ev.target.value)} style={{ flex: "1 1 140px", minWidth: 0 }} />
                  {(m.standorte || []).length > 1 && (<>
                    <Sel value={standortGueltig ? e.standortId : ""}
                      aria-label={`Standort von ${e.name || m.einheitLabel}`}
                      style={{ width: "auto", flex: "0 1 180px", minWidth: 140 }}
                      onChange={(ev) => { if (ev.target.value) akt.setzeEinheit(e.id, "standortId", ev.target.value); }}>
                      {!standortGueltig && <option value="" disabled>— Standort wählen —</option>}
                      {m.standorte.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                    </Sel>
                    {!standortGueltig && <Pill size="sm" tone="warn">Standort fehlt</Pill>}
                  </>)}
                  <span style={{ fontSize: 12.5, color: C.dimmer, width: 64, ...NUM }}>
                    {aktive(m, heute()).filter((x) => einheitAm(x, heute()) === e.id).length} Pers.</span>
                  <Btn size="sm" kind="danger" onClick={() => akt.loescheEinheit(e.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>
                </div>); })}
            </div>
          </Card>

          <Card id="betrieb-qualifikationen" className="p0-anker">
            <CardHead right={<Btn size="sm" onClick={akt.neueQual}>Hinzufügen</Btn>}>Qualifikationen</CardHead>
            <div style={{ padding: 22 }}>
              {m.qualifikationen.map((q) => (
                <div key={q.id} style={{ display: "flex", gap: 11, alignItems: "center", flexWrap: "wrap", marginBottom: 11 }}>
                  <Farbpunkt wert={q.farbe} onChange={(c) => akt.setzeQual(q.id, "farbe", c)}
                    titel={`Farbe von ${q.name}`} />
                  <Inp value={q.name} title={q.name} aria-label="Name der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "name", e.target.value)} style={{ flex: 1 }} />
                  <Inp value={q.kurz} maxLength={4} aria-label="Kürzel der Qualifikation" onChange={(e) => akt.setzeQual(q.id, "kurz", e.target.value.toUpperCase())} style={{ width: 76 }} />
                  {(["pflege", "ambulante_pflege", "klinik"].includes(m.branche) || (m.pakete || []).some((p) => ["pflege", "ambulante_pflege", "klinik"].includes(p)) || !!q.merkmal) && (
                    <Sel value={q.merkmal || ""} aria-label={`Merkmal von ${q.name || "Qualifikation"}`}
                      onChange={(e) => akt.setzeQual(q.id, "merkmal", e.target.value || undefined)}>
                      <option value="">Standard</option>
                      <option value="betreuung">Betreuung (§ 43b SGB XI)</option>
                    </Sel>)}
                  <Btn size="sm" kind="danger" onClick={() => akt.loescheQual(q.id)} aria-label="Entfernen" title="Entfernen"><Icon n="x" size={14} strokeWidth={2.2} /></Btn>
                </div>))}
              <Erklaerkasten style={{ marginTop: 12 }}>
                Qualifikationen werden in den Dienstarten als Anforderung hinterlegt und in der Prüfung ausgewertet.
                Eine Kopfzahl ohne Funktionsnachweis ist keine besetzte Schicht.
              </Erklaerkasten>
            </div>
          </Card>
        </div>

        <Regelwerk m={m} akt={akt} />

      </div>

      {/* E7.1 R-6 (05.01): Dokumentierte Tarifbindung — nur Dokumentation, ohne Wirkung auf ArbZG-Grenzen. */}
      <TarifbindungKarte sitz={sitz} akt={akt} />

      {["leitung", "planer"].includes(sitz.person?.rolle) && (
        <AnsichtFehlerSchutz kompakt>
        <Suspense fallback={<AnsichtLadehinweis />}>
          <BranchenregelwerkeEditor sitz={sitz} eingebettet stichtag={heute()} />
        </Suspense>
        </AnsichtFehlerSchutz>
      )}
      <Abschnitt sub="Wer was darf und wie die Rollen bei euch heißen. Beides ändert nichts an den Daten — nur daran, wer sie sieht und wie sie genannt werden.">
        Rechte und Sprache</Abschnitt>

      {/* ------------------------ Eigene Rollennamen ---------------------
          Umbenannt wird die Anzeige, nie die Kennung. Die Rechtematrix,
          der Vergaberang und die Preisberechnung hängen an `subplaner` und
          bleiben davon unberührt — sichtbar an der Kennung, die unter
          jedem Feld stehen bleibt.                                        */}
      {/* Leitung und Planung dürfen umbenennen — beide arbeiten täglich mit
          den Begriffen. Die Schichtverantwortung nicht: Sie führt eine
          Einheit, nicht die Sprache des Hauses. */}
      {["leitung", "planer"].includes(sitz.person.rolle) && (
        <Card>
          <CardHead right={Object.keys(m.rollennamen || {}).length > 0
            ? <Btn size="sm" onClick={() => akt.rollennamenZuruecksetzen()}>Auf Vorgabe zurücksetzen</Btn>
            : null}>Eigene Rollenbezeichnungen</CardHead>
          <div style={{ padding: "16px 22px 0", fontSize: 13.5, color: C.dim, lineHeight: 1.5, maxWidth: 720 }}>
            Wie heißen diese Rollen bei euch? In der Klinik ist die
            Schichtverantwortung eine Stationsleitung, in der Pflege eine
            Wohnbereichsleitung. Geändert wird nur, was auf dem Bildschirm
            steht — Rechte und Kosten bleiben, wie sie sind.
          </div>
          <div style={{ padding: 22, display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 14 }}>
            {ROLLEN.filter((r) => !r.extern).map((r) => (
              <Field key={r.id} label={ROLLEN_VORGABE[r.id]} hint={r.id}>
                <Inp value={(m.rollennamen || {})[r.id] || ""} placeholder={ROLLEN_VORGABE[r.id]}
                  onChange={(e) => akt.setzeRollenname(r.id, e.target.value)} /></Field>))}
          </div>
        </Card>)}

      <Card style={{ marginTop: 16 }}>
        <CardHead right={<Btn size="sm" onClick={akt.matrixZuruecksetzen}>Auf Standard zurücksetzen</Btn>}>Rollen und Rechte</CardHead>
        <div style={{ padding: "16px 22px 0", fontSize: 13.5, color: C.dim, lineHeight: 1.5, maxWidth: 720 }}>
          Eine Rolle allein ist keine Berechtigung. Erst Rolle plus Geltungsbereich ergibt eine:
          <span style={{ color: C.text }}> {rollenName(m, "subplaner")} für {m.einheiten[0] ? m.einheiten[0].name : "eine Einheit"}</span> darf dort ändern und sonst nirgends.
        </div>
        {/* WP-21 Teil 2: Tabelle mit eigenem Querscroll (780 px) als benannter, per Tastatur erreichbarer Bereich mit Hinweis. */}
        <Scrollbereich label="Rollen und Rechte, Tabelle der Berechtigungen je Rolle">
        <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 780, marginTop: 16 }}>
          <thead><tr>
            <th style={{ textAlign: "left", padding: "13px 22px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 290 }}><Lab>Berechtigung</Lab></th>
            {/* Über jeder Spalte steht, wie viele Rechte diese Rolle trägt.
                Ohne diese Zahl musste man die ganze Spalte gegen den
                Kontrast durchzählen, um „was darf eine Schichtverantwortung
                eigentlich" zu beantworten — die häufigste Frage an diese
                Tabelle, und die einzige, die sie nicht beantwortete. */}
            {ROLLEN.filter((r) => !r.extern).map((r) => {
              const hat = rechteDerRolle(m.matrix, r.id);
              const zahl = r.id === "leitung" ? ALLE_RECHTE.length : hat.length;
              return (
                <th key={r.id} style={{ padding: "13px 8px", borderBottom: `1px solid ${C.lineSoft}`, minWidth: 86 }}>
                  <Lab style={{ color: lesbar(r.farbe), textAlign: "center", fontWeight: 700 }}>{r.kurz}</Lab>
                  <div title={`${rollenName(m, r.id)} — ${zahl} von ${ALLE_RECHTE.length} Rechten`}
                    style={{ fontSize: 11, color: C.dimmer, textAlign: "center", marginTop: 3, ...NUM }}>
                    {zahl}/{ALLE_RECHTE.length}</div>
                </th>); })}
          </tr></thead>
          <tbody>{RECHTE_GRUPPEN.map(([g, items]) => (
            <Fragment key={g}>
              <tr><td colSpan={6} style={{ padding: "13px 22px 6px", background: C.flaecheStill }}><Lab>{g}</Lab></td></tr>
              {items.map(([id, label]) => (
                <tr key={id} className="row">
                  <td style={{ padding: "10px 22px", borderBottom: `1px solid ${C.lineSoft}` }}>
                    <div style={{ fontSize: 13.5 }}>{label}</div>
                    <div style={{ fontSize: 11, color: C.dimmer, ...NUM }}>{id}</div></td>
                  {ROLLEN.filter((r) => !r.extern).map((r) => {
                    /* RB-1: plan.publish ist fest (Leitung und Planung), die Zelle lässt sich nicht umschalten. */
                    const an = rechteDerRolle(m.matrix, r.id).includes(id), festesRecht = FESTE_RECHTE.includes(id),
                      fest = matrixRechtFest(r.id, id);
                    return (<td key={r.id} style={{ padding: "10px 8px", borderBottom: `1px solid ${C.lineSoft}`, textAlign: "center" }}>
                      {/* Gesetzt: gefüllte Fläche in der Rollenfarbe mit
                          weißem Haken. Nicht gesetzt: ein leerer Ring, kein
                          durchsichtiger Haken auf grauem Grund — der war bei
                          flüchtigem Blick von einem gesetzten kaum zu
                          unterscheiden, und genau das ist bei einer
                          Rechtetabelle der teuerste Lesefehler. */}
                      <button onClick={() => !fest && akt.toggleRecht(r.id, id)}
                        aria-pressed={an}
                        aria-disabled={fest ? "true" : undefined}
                        aria-label={`${label} — ${rollenName(m, r.id)}: ${an ? "erlaubt" : "nicht erlaubt"}`}
                        title={festesRecht ? "Verbindlich freigeben dürfen nur Leitung und Planung — nicht änderbar."
                          : fest ? "Dieses Recht ist für diese Rolle festgelegt."
                          : `${rollenName(m, r.id)}: ${an ? "erlaubt" : "nicht erlaubt"}`}
                        style={{ width: 25, height: 25, borderRadius: "var(--v4-r-klein)", cursor: fest ? "not-allowed" : "pointer",
                          display: "inline-flex", alignItems: "center", justifyContent: "center", padding: 0,
                          border: an ? "none" : `1.5px solid ${C.steuer}`,
                          background: an ? r.farbe : "transparent", color: an ? "white" : "transparent",
                          opacity: fest ? .55 : 1 }}>
                        <Icon n="haken" size={14} strokeWidth={2.5} /></button></td>);
                  })}
                </tr>))}
            </Fragment>))}</tbody>
        </table>
        </Scrollbereich>
      </Card>

      <Abschnitt sub="Ausgabe, Prüfung und Nachweis. Nichts hiervon verändert den Betrieb — es liest ihn nur aus.">
        Werkzeuge und Nachweis</Abschnitt>

      <Card style={{ marginBottom: 16 }}>
        <CardHead>Daten</CardHead>
        <div style={{ padding: 22, display: "flex", gap: 11, flexWrap: "wrap" }}>
          <Btn onClick={akt.exportCSV}>Monatsplan als CSV</Btn>
          {darf(sitz, "plan.view.unit") && <Btn onClick={() => akt.aushangPDF(heute().slice(0, 7), sitz.person.bereich !== "ALLE" ? sitz.person.bereich : (m.einheiten.find((x) => !x.pool) || {}).id)}>Aushangplan drucken</Btn>}
          <Btn onClick={akt.exportJSON}>Sicherung exportieren</Btn>
        </div>
      </Card>

      <Card>
        <CardHead right={<Btn size="sm" kind="primary" disabled={laeuftTest}
          onClick={async () => { setLaeuftTest(true);
            try { const f = await selbsttestLaden(); setTests(f()); }
            catch (e) { setTests([{ name: "Prüfungen konnten nicht geladen werden", ok: false,
              erwartet: "", ist: String(e.message) }]); }
            finally { setLaeuftTest(false); } }}>
          {laeuftTest ? "Lädt …" : "Starten"}</Btn>}>Selbsttest</CardHead>
        <div className="c15-selbsttest-liste" style={{ padding: 22 }}>
          {!tests && <div style={{ fontSize: 13.5, color: C.dimmer, lineHeight: 1.5 }}>
            Prüft Rechenkern, Zugriffstiefe, Kostenfortschreibung, Datenschutz der Betreibersicht und Rechnungserzeugung gegen feste Erwartungswerte. Die Prüfungen werden erst beim Starten geladen — sie gehören nicht ins Gepäck eines Kunden.</div>}
          {tests && (<>
            <div style={{ marginBottom: 16 }}><Pill tone={tests.every((t) => t.ok) ? "ok" : "danger"}>
              {tests.filter((t) => t.ok).length} von {tests.length} bestanden</Pill></div>
            {tests.map((t, i) => (
              <div key={i} className="c15-selbsttest-zeile" style={{ display: "flex", gap: 13, alignItems: "center", padding: "10px 0", borderBottom: `1px solid ${C.lineSoft}` }}>
                <span style={{ width: 23, height: 23, borderRadius: "var(--v4-r-pille)", flexShrink: 0, display: "flex", alignItems: "center",
                  justifyContent: "center", background: t.ok ? C.okLight : C.dangerLight,
                  color: t.ok ? C.ok : C.danger }}>
                  <Icon n={t.ok ? "haken" : "x"} size={13} strokeWidth={2.5} />
                  <span className="nurLeser">{t.ok ? "bestanden" : "nicht bestanden"}</span></span>
                <span style={{ fontSize: 13.5, flex: 1 }}>{t.name}</span>
                <span style={{ fontSize: 12.5, color: t.ok ? C.dim : C.danger, fontWeight: 600, ...NUM }}>{t.ist}</span>
              </div>))}
          </>)}
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <CardHead>Protokoll</CardHead>
        <div style={{ maxHeight: 300, overflowY: "auto" }}>
          {(m.protokoll || []).length === 0 && <div style={{ padding: 26, fontSize: 13.5, color: C.dimmer }}>Noch keine Änderungen.</div>}
          {(m.protokoll || []).map((l) => (
            <div key={l.id} style={{ display: "flex", gap: 16, padding: "11px 22px", borderBottom: `1px solid ${C.lineSoft}` }}>
              <span style={{ fontSize: 12, color: C.dimmer, minWidth: 136, ...NUM }}>{l.zeit}</span>
              <span style={{ fontSize: 13.5, color: C.dim }}>{l.text}</span></div>))}
        </div>
      </Card>
    </div>);
}





/**
 * Auswertung für den Betriebsrat (WP-27): Summen je Monat und Einheit aus dem
 * vollständigen Bestand, vom Server gerechnet (server/lib/br-auswertung.mjs).
 * Unter fünf Personen (k=5, bzw. höherem a.mindestgruppe) stehen keine Zahlen. Mit export.data als CSV — nur diese
 * Aggregate, nie Personen.
 */
function BetriebsratAuswertung({ sitz, melde }) {
  const m = sitz.mandant;
  /* Der Server rechnet im Hintergrund (GET /api/br-auswertung): bis das Ergebnis da ist, kommt „wird berechnet“ — dann wiederholen. */
  const [stand, setStand] = useState({ status: "laedt" });
  useEffect(() => {
    let vorbei = false, uhr = null;
    const hole = async () => {
      try {
        const r = await SP.brAuswertung();
        if (vorbei) return;
        setStand(r);
        if (r.status === "berechnet") uhr = setTimeout(hole, r.retryNachMs || 1500);
      } catch (e) { if (!vorbei) setStand({ status: "fehler", text: e.message }); }
    };
    hole();
    return () => { vorbei = true; if (uhr) clearTimeout(uhr); };
  }, [m.id]);
  const a = stand.status === "fertig" ? stand.auswertung : null;
  const berechnetUm = stand.status === "fertig" && stand.berechnetUm ? new Date(stand.berechnetUm).toLocaleString("de-DE") : null;
  const einheit = (id) => (id === null ? "Betrieb gesamt" : ((m.einheiten || []).find((e) => e.id === id) || {}).name || id);
  const SPALTEN = [["personen", "Personen"], ["dienste", "Dienste"], ["nachtdienste", "Nachtdienste"], ["sonntagsdienste", "Sonntagsdienste"],
    ["langeDienste", "Dienste über 10 h"], ["ruhezeitUnter11", "Ruhezeit unter 11 h"], ["istStunden", "Ist-Stunden"], ["istErfasst", "Ist erfasst"]];
  if (stand.status === "laedt" || stand.status === "berechnet")
    return <div><H1>Auswertung</H1><Card><Leer titel="Die Auswertung wird berechnet" text="Das dauert bei großen Betrieben einen Moment. Die Seite aktualisiert sich von selbst." /></Card></div>;
  if (!a || !Array.isArray(a.zeilen))
    return <div><H1>Auswertung</H1><Card><Leer titel="Keine Auswertung" text={stand.text || "Die Auswertung liefert der Server nur an den Betriebsrat."} /></Card></div>;
  const istSpalte = (k) => k === "istStunden" || k === "istErfasst";
  /* † = seit der ersten Ausgabe wurden Zeiten korrigiert; die Zahl bleibt, wie sie ausgegeben wurde.
     ‡ = der Monat wurde ohne diese Zeile eingefroren; ihr Ist bleibt dauerhaft nicht verfügbar (WP-27b, B1). */
  const zelle = (z, k) => (z.gesperrt && k !== "personen" ? "–" : String(z[k] ?? "–") + (z.istKorrigiert && istSpalte(k) ? " †" : "") + (z.istNichtVerfuegbar && istSpalte(k) ? " ‡" : ""));
  const csv = () => {
    const kopf = ["Monat", "Einheit", ...SPALTEN.map(([, l]) => l)].map(csvFeld).join(";");
    /* Einheitsnamen sind frei benennbar: maskiert und gegen Formel-Injection geschützt (WP-27b, B6). */
    const reihen = a.zeilen.map((z) => [csvFeld(z.monat), csvText(einheit(z.einheitId)), ...SPALTEN.map(([k]) => csvFeld(zelle(z, k)))].join(";"));
    if (lade(`auswertung-betriebsrat-${a.stand}.csv`, csvDatei([kopf, ...reihen]), "text/csv;charset=utf-8")) melde("Auswertung als CSV gespeichert.");
  };
  return (
    <div>
      <H1 sub={`Summen je Monat und ${m.einheitLabel || "Einheit"}, ${a.von} bis ${a.bis}. Unter ${a.mindestgruppe} Personen stehen keine Zahlen; ist eine Einheit gesperrt, fehlt auch die Gesamtzeile des Monats. Die tatsächlichen Zeiten (Ist) erscheinen erst, wenn der Monat abgeschlossen ist, nachträgliches Bestätigen nicht mehr möglich ist und für mindestens ${a.mindestgruppe} Personen eine Ist-Zeit vorliegt. Personen werden nie genannt.${berechnetUm ? ` Berechnet am ${berechnetUm} (höchstens alle paar Minuten neu).` : ""}${a.zeilen.some((z) => z.istKorrigiert) ? " † Seit der ersten Ausgabe wurden Ist-Zeiten korrigiert; die Zahl bleibt unverändert." : ""}${a.zeilen.some((z) => z.istNichtVerfuegbar) ? " ‡ Ist nicht verfügbar: Der Monat wurde ohne diese Zeile festgeschrieben, ein späteres Ist bleibt aus Datenschutzgründen weg." : ""}`}
        right={darf(sitz, "export.data") && <Btn onClick={csv}>Als CSV exportieren</Btn>}>Auswertung</H1>
      <Card>
        <Scrollbereich label="Auswertung für den Betriebsrat, Tabelle je Monat und Einheit">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr>{["Monat", "Einheit", ...SPALTEN.map(([, l]) => l)].map((l) => (
            <th key={l} style={{ textAlign: "left", padding: "8px 10px", borderBottom: `1px solid ${C.line}` }}>{l}</th>))}</tr></thead>
          <tbody>{a.zeilen.map((z) => (
            <tr key={`${z.monat}|${z.einheitId}`} style={{ color: z.gesperrt ? C.dim : undefined }}>
              <td style={{ padding: "6px 10px" }}>{z.monat}</td><td style={{ padding: "6px 10px" }}>{einheit(z.einheitId)}</td>
              {SPALTEN.map(([k]) => <td key={k} style={{ padding: "6px 10px", ...NUM }}>{zelle(z, k)}</td>)}
            </tr>))}</tbody>
        </table>
        </Scrollbereich>
      </Card>
    </div>);
}

/* ================================ ANWENDUNG ============================== */
function AppInnen() {
  const [db, setDb] = useState(null);
  const [view, setView] = useState("start");
  const [ym, setYm] = useState(heute().slice(0, 7));
  /* Der gewählte Standort gilt über die Ansichten hinweg. Wer in der
     Personalliste Hannover einstellt und in den Monatsplan wechselt, will
     dort nicht wieder alle Häuser sehen. */
  const [standortId, setStandortId] = useState(ALLE_STANDORTE);
  const [tag, setTag] = useState(null);
  const [person, setPerson] = useState(null);
  const [detail, setDetail] = useState(null);
  const [kiKostenMandantId, setKiKostenMandantId] = useState(null);
  const [hinweis, setHinweis] = useState(null);
  const [ausgabe, setAusgabe] = useState(null);
  const [krank, setKrank] = useState(null);
  const [assist, setAssist] = useState(false);
  const [eskal, setEskal] = useState(null);
  const [warnung, setWarnung] = useState(null);
  const [ruheWarnungen, setRuheWarnungen] = useState([]); // geteilter Dienst: reine Anzeige (lib/ruhewarnung.js)
  const [einteilungsfragen, setEinteilungsfragen] = useState([]);   // Abwesenheit trifft Einteilungen
  const [ausgl, setAusgl] = useState(null);
  const [konflikt, setKonflikt] = useState(false);
  /* WP-48.5 Teil 2: Konfliktfrage bzw. „neu laden" auf dem Teilweg (nur mit Fähigkeit `teile`; sonst bleibt beides
     leer) und ob das Fenster dazu offen ist. */
  const [teilLage, setTeilLage] = useState(null);
  const [teilFenster, setTeilFenster] = useState(false);
  /* WP-22: warnende Befunde, die der Server bestätigt haben will (409). */
  const [fachFrage, setFachFrage] = useState(null);
  /* W196 (F31 b): Plan-Nachtrag verlangt (409 ABWEICHUNG_VERGANGEN, nur mit CENTRIC_PLAN_NACHTRAG) — Lage samt eingegebener Gründe. */
  const [nachtragFrage, setNachtragFrage] = useState(null);
  /* Was beim Speichern schiefging. Kein Hinweis, der nach drei Sekunden
     verschwindet — bei ungespeicherter Arbeit ist das die falsche Form. */
  const [nichtGespeichert, setNichtGespeichert] = useState(null);
  /* Kommt der angezeigte Plan aus dem Speicher des Dienstarbeiters? Dann
     muss das dranstehen — samt Alter. */
  const [offline, setOffline] = useState(null);
  const [schnell, setSchnell] = useState(null);
  const [wizard, setWizard] = useState(false);
  const [verfDlg, setVerfDlg] = useState(null);
  const [nwDlg, setNwDlg] = useState(null);
  const [antragVon, setAntragVon] = useState(null);
  const [tauschVon, setTauschVon] = useState(null);
  const [kmd, setKmd] = useState(false);
  const [wunschDlg, setWunschDlg] = useState(null);
  const [notizDlg, setNotizDlg] = useState(null);
  const [mehrfach, setMehrfach] = useState(false);
  // Mobil zuerst: Wer im Schichtdienst ist und keine Planungsrechte hat, startet
  // in der Telefonansicht — unabhängig von der Bildschirmbreite.
  const [rechnerAnsicht, setRechnerAnsicht] = useState(false);
  const [einf, setEinf] = useState(false);
  const [vorbelegung, setVorbelegung] = useState(null);
  const [laedt, setLaedt] = useState(true);
  const [ladefehler, setLadefehler] = useState(null);
  /* Zähler, der das Laden erneut anstößt. Seit das Abmelden die Seite neu
     lädt, wird er nur noch beim Anmelden hochgezählt — er bleibt, weil das
     Laden weiterhin an ihm hängt. */
  const [angemeldetStand] = useState(0);
  const [dicht, setDicht] = useState(false);
  const [fokus, setFokus] = useState(false);
  const [seiteOffen, setSeiteOffen] = useState(false);
  /* WP-21 Teil 2: Fokus hinein beim Öffnen der Seitenleiste, zurück zur Menütaste beim Schließen. */
  const seiteWarOffen = useRef(false);
  useEffect(() => { seitenleisteFokus(document, seiteOffen, seiteWarOffen.current); seiteWarOffen.current = seiteOffen; }, [seiteOffen]);
  const [imp, setImp] = useState(false);
  const [postfach, setPostfach] = useState(false);
  const [schmal, setSchmal] = useState(false);
  /* Crystal 1.5 (Schale): ab 1025 px steht die Seitenleiste fest (Bereiche) und lässt sich einklappen; darunter ist sie die
     Schublade. Der Zustand „eingeklappt“ bleibt auf diesem Gerät (localStorage), keine Einstellung beim Server. */
  const [breit, setBreit] = useState(() => istBreit());
  const [leisteZu, setLeisteZu] = useState(() => leisteEingeklappt());
  const geraet = useGeraeteklasse();
  const [tabletGlas, setTabletGlas] = useState("standard");
  const istTablet = typeof window !== "undefined"
    && geraet.klasse !== "telefon"
    && geraet.breite >= 600
    && geraet.breite < 1280
    && (geraet.istTablet || geraet.breite < 1200);
  const leisteUmschalten = () => { setLeisteZu(!leisteZu); leisteMerken(!leisteZu); };
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${LEISTE_FEST_AB}px)`);
    const f = () => { setBreit(mq.matches); if (mq.matches) setSeiteOffen(false); };
    f(); mq.addEventListener ? mq.addEventListener("change", f) : mq.addListener(f);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", f) : mq.removeListener(f); };
  }, []);
  const ref = useRef(null); const erst = useRef(true); const verlauf = useRef([]);

  const kmdAktivRef = useRef(false);
  kmdAktivRef.current = false;
  useEffect(() => {
    const f = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k" && kmdAktivRef.current) { e.preventDefault(); setKmd((x) => !x); }
      /* WP-21: Escape schliesst die geoeffnete Seitenleiste (Telefon, Tablet); bei geschlossener ist es ein No-op. */
      if (e.key === "Escape") setSeiteOffen(false);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  useEffect(() => {
    /* Ein Stand aus dem Speicher des Dienstarbeiters bleibt gekennzeichnet, bis er neu geladen ist (Effekt unten). */
    const wieder = () => { setOffline((o) => (o && o.geholt ? o : null)); };
    const weg = () => setOffline((o) => o || { geholt: null });
    window.addEventListener("online", wieder);
    window.addEventListener("offline", weg);
    if (typeof navigator !== "undefined" && navigator.onLine === false) weg();
    return () => { window.removeEventListener("online", wieder);
      window.removeEventListener("offline", weg); };
  }, []);

  /* Veralteter Stand: nach Rückkehr des Netzes, bei Rückkehr in den Vordergrund nach mindestens fünf Minuten und solange
     der gespeicherte Stand gezeigt wird, den Serverstand nachladen — serverstandNachladen übernimmt nur ohne ausstehende Arbeit. */
  const serverstandRef = useRef(null);
  const ausSpeicherRef = useRef(false);
  ausSpeicherRef.current = !!(offline && offline.geholt);
  useEffect(() => {
    let verborgenSeit = null;
    const nachladen = async () => {
      if (serverstandRef.current && await serverstandRef.current()) setOffline(null);
    };
    const sichtbar = () => {
      if (document.visibilityState === "hidden") { verborgenSeit = verborgenSeit || Date.now(); return; }
      const lange = verborgenSeit !== null && Date.now() - verborgenSeit >= 5 * 60000;
      verborgenSeit = null;
      if (lange || ausSpeicherRef.current) nachladen();
    };
    const vorn = () => { if (ausSpeicherRef.current) nachladen(); };
    window.addEventListener("online", nachladen);
    window.addEventListener("focus", vorn);
    document.addEventListener("visibilitychange", sichtbar);
    return () => { window.removeEventListener("online", nachladen); window.removeEventListener("focus", vorn);
      document.removeEventListener("visibilitychange", sichtbar); };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 820px)");
    const f = () => setSchmal(mq.matches);
    f(); mq.addEventListener ? mq.addEventListener("change", f) : mq.addListener(f);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", f) : mq.removeListener(f); };
  }, []);

  /* Bestand vom Server holen. Ist noch keiner da, wird der Beispielbetrieb
     angelegt — so ist ein frisch eingerichteter Zugang sofort benutzbar. */
  /* Der Ladevorgang ist abbrechbar. Läuft der Effekt ein zweites Mal
     (React.StrictMode tut das in der Entwicklung; eine spätere Änderung
     der Abhängigkeiten täte es überall), setzte bisher jeder der beiden
     Läufe seinen Bestand — der zweite überschrieb dabei alles, was
     zwischendurch schon geschah, etwa den Start der Tour. Sichtbar wurde
     es als grundloser PUT mit unverändertem Inhalt kurz nach der
     Anmeldung. Jetzt zählt nur der jüngste Lauf. */
  useEffect(() => { let lebt = true; (async () => {
    if (!SP.angemeldet()) { setLaedt(false); return; }
    try {
      const { bestand, zugang, ausSpeicher, geholt, teilAntwort } = await SP.lies();
      if (!lebt) return;
      if (ausSpeicher) setOffline({ geholt }); else if (ausSpeicher === false) setOffline(null);

      /* Migration statt Wegwerfen. Ein Bestand aus einer älteren Fassung
         wird schrittweise hochgezogen; einer aus einer neueren bleibt
         unangetastet und die Anwendung sagt, was zu tun ist. Vorher wurde
         beides gleich behandelt: durch Beispieldaten ersetzt. */
      let b;
      /* Der endgültig geladene Stand (mit Sitzung) — für einen Konflikt der Migration vor dem ersten Rendern. */
      let geladen = null;
      if (!bestand) {
        /* Einen leeren Raum befüllt die Oberfläche nicht mehr selbst — bis
           Oktober 2026 schrieb hier der erste Client den Startbestand. Den
           Raum richtet der Betreiber ein (/api/bestand-anlegen). */
        setLadefehler({ titel: "Dieser Raum ist noch nicht eingerichtet.",
          text: zugang && zugang.rolle === "betreiber"
            ? "Als Betreiber kannst du ihn mit dem Demo-Bestand einrichten (Nordwacht, Lindenhof, Steinbach)."
            : "Bitte wende dich an die Organisationsleitung oder an den Betreiber.",
          demoAnlegen: !!(zugang && zugang.rolle === "betreiber") });
        setLaedt(false);
        return;
      } else {
        const erg = migriere(bestand);
        if (!erg.ok) {
          setLadefehler(migrationstext(erg));
          setLaedt(false);
          return;
        }
        b = erg.bestand;
        /* WP-48.5: Basis des Teilwegs ist genau dieser Stand. Nach einer Migration bleibt es beim Voll-PUT (Entwurf
           2.6). Ohne Fähigkeit `teile` ist teilAntwort null — der Teilweg bleibt aus. */
        SP.teilwegUebernehmen(erg.schritte > 0 ? null : teilAntwort);
        if (migrationZurueckschreiben(erg, zugang)) {
          /* Sofort zurückschreiben, damit die Migration nicht bei jedem
             Öffnen erneut läuft — und damit ein Fehler darin früh auffällt.
             WP-48-GB (Nachtrag): nur mit Schreibrecht (der Betriebsrat bekam eine Absage für eine Änderung, die er nie
             gemacht hat), und ein Konflikt wird behandelt. Vorher übernahm speicher.js beim 409 nur den ETag, nicht den
             Inhalt: Öffneten zwei Sitzungen gleichzeitig einen Altbestand, überschrieb die nächste Eingabe der zweiten
             still, was die erste inzwischen gespeichert hatte. Jetzt wie beim Urlaubshinweis: Hat die Person seitdem
             nichts geändert, gilt still der Stand des Servers (dort steht die Migration der anderen Sitzung schon) —
             kein Dialog; sonst der Konfliktdialog wie bei jeder anderen gleichzeitigen Änderung. */
          const migrationsAbbild = abbildVon(b);
          SP.schreib(b, { durch: "Migration", sofort: true,
            onKonflikt: (d) => {
              /* Entscheidung in app/oeffnen.js (migrationKonflikt, dort geprüft); hier nur ausführen. */
              const e = migrationKonflikt({ geschrieben: migrationsAbbild, aktuell: ref.current, geladen,
                antwort: d, migriere, teilwegGenutzt: SP.teilwegGenutzt() });
              if (!e) return;
              if (e.art === "uebernehmen") {
                SP.konfliktLoesen("server");   // ETag der Absage gehört jetzt zum übernommenen Stand
                zuletztGeschrieben.current = abbildVon(e.bestand);
                setDb(e.bestand);
                return;
              }
              setKonflikt({ ...d, meiner: e.meiner, ...(SP.teilwegGenutzt() ? { ohneUebernehmen: true,
                selbstAbgleich: SP.teilwegAktiv() } : {}) });
            } });
        }
      }
      /* Der Zugangscode bestimmt die Rolle. Ein Demozugang landet damit
         unmittelbar dort, wo er hingehört — ohne Rollenauswahl.

         Hier stand `&& !b.session`, und das kehrte die Aussage um: Lag im
         Betrieb schon eine Sitzung, gewann sie gegen den Zugangscode.
         `session` ist aber ein Feld des Bestands und für jede Rolle
         beschreibbar — die Sitzung *irgendeines* Besuchers wurde damit für
         alle folgenden verbindlich.

         Sichtbar wurde es an den Demobetrieben: Wer einen davon öffnete,
         hinterließ dort seine Person. Der Betreiber meldete sich danach
         mit seinem Code an, bekam die fremde Sitzung untergeschoben und
         landete als Pflegekraft im Monatsplan — ohne Schreibrecht, weil
         sein Token in Wahrheit „betreiber" trug. Die Betreiberkonsole war
         auf diesem Weg nicht mehr erreichbar.

         Der Code in der Hand entscheidet, nicht der Rückstand im Speicher. */
      /* Auflösung Zugang → Person: src/app/zugangssitzung.js (A-3: ein Code ohne Person in einem Betrieb ohne
         aktive Person seiner Rolle zeigt eine Meldung statt des Rollenwählers der Vorführfassung). */
      /* Demo (Betreiberentscheidung D.2): Der Rollenwähler hängt am Merkmal demo des Zugangs, nicht an der Rolle „kunde“ —
         ein Demozugang bleibt hier unberührt. */
      if (zugang && zugang.rolle && zugang.rolle !== "kunde" && zugang.demo !== true) {
        const aufgeloest = sitzungAusZugang(b, zugang);
        b = aufgeloest.bestand;
        if (aufgeloest.fehler) setLadefehler(aufgeloest.fehler);
      }
      geladen = b;
      setDb(b);
    } catch (e) {
      if (lebt && String(e.message) !== "nicht-angemeldet") setLadefehler(String(e.message));
    } finally { if (lebt) setLaedt(false); }
  })(); return () => { lebt = false; }; }, [angemeldetStand]);

  useEffect(() => { ref.current = db; }, [db]);


  /* Zustellung anstoßen — erst nachdem gespeichert ist (Commit 4). Der
     Server stellt nur zu, was in seinem gespeicherten Stand steht; vorher
     lief dieser Lauf schon beim Ändern los und schickte Adresse, Betreff,
     Text und Push-Titel selbst mit. Jetzt gehen nur die Kennungen der hier
     angelegten Mitteilungen hinaus. Was der Server als „offen" meldet
     (vorübergehender Fehler), wird beim nächsten Speichern erneut
     angestoßen; doppelt geht nichts hinaus — das verhindert der Server.
     Notruf und Tauschmeldung stellt der Server beim Speichern selbst zu. */
  const zustellungAnstossen = useCallback(async (geschrieben) => {
    const mid = (ref.current && ref.current.session || {}).mandantId;
    const m = (geschrieben.mandanten || []).find((x) => x && x.id === mid);
    if (!m) return;
    const da = new Set((m.nachrichten || []).map((n) => n && n.id));
    const ids = [...zustellungAusstehend].filter((id) => da.has(id)).slice(0, 200);
    if (!ids.length) return;
    for (const id of ids) zustellungAusstehend.delete(id);
    try {
      const { ergebnis, fehler } = await SP.zustellen(ids);
      if (fehler) { for (const id of ids) zustellungAusstehend.add(id); return; }
      for (const e of ergebnis || []) if (e && e.stand === "offen") zustellungAusstehend.add(e.id);
    } catch (e) { for (const id of ids) zustellungAusstehend.add(id); }   // Zustellung ist nie kritisch
  }, []);

  /* Zurückschreiben, verzögert gebündelt. Bei einem Konflikt wird nicht
     stillschweigend überschrieben — die Person erfährt davon. */
  /* Zwei Sicherungen vor dem Schreiben.

     Erstens: Nicht schreiben, wenn sich nichts geändert hat. Der Effekt
     hängt am Objekt, nicht am Inhalt — ein setDb mit gleichem Inhalt löste
     bisher einen vollen PUT aus. Beim Betriebsrat wurde daraus ein 403 des
     Servers und ein Dialog „Diese Änderung ist mit deiner Rolle nicht
     zulässig", der die Seitenleiste verdeckte — für eine Änderung, die es
     nie gab. Verglichen wird der Inhalt ohne den Stand, denn den zählt der
     Server selbst hoch.

     Zweitens: Wer nur lesen darf, schreibt nie von selbst. Ein Betriebsrat
     kann in der Oberfläche nichts ändern; ein automatischer Schreibversuch
     wäre in jedem Fall abgewiesen und würde ihm nur die Sperre einbringen. */
  /* Verglichen wird ohne `stand` und ohne `session`: Den Stand zählt der
     Server, die Sitzung ist Zustand dieses Reiters und geht nie hinaus.
     Beim Anmelden wird der Bestand zweimal gesetzt — erst ohne, dann mit
     Sitzung. Zählte die Sitzung mit, unterschieden sich die beiden, und
     genau dieser Unterschied war der grundlose PUT nach jeder Anmeldung. */
  /* Die Schlüssel werden sortiert: Zwei Bestände gleichen Inhalts, deren
     Objekte nur in anderer Reihenfolge aufgebaut wurden (etwa weil die
     Sitzung einmal fehlt und einmal in der Mitte steht), sind sonst als
     Text verschieden — und lösten so den nächsten grundlosen PUT aus. */
  /* abbildVon und die Entscheidung, ob geschrieben wird, stehen seit WP-48-GB in app/oeffnen.js
     (unverändert), damit sie mit dem echten Server geprüft werden können. */
  const zuletztGeschrieben = useRef(null);
  /* WP-48-GB: Abbild des Stands, den der Urlaubshinweis-Lauf beim Öffnen erzeugt hat. Besteht ein
     Schreibvorgang nur daraus, löst er einen Konflikt still auf (app/oeffnen.js). */
  const automatikAbbild = useRef(null);
  const urlaubsLauf = useRef(false);
  const urlaubsLaeufe = useRef(0);
  /* WP-48.5 Teil 2: Der Teilweg hat den lokalen Stand angepasst (neu aufgesetzt oder entschieden) — übernehmen und
     als geschrieben vermerken (gesendet wird von speicher.js selbst). Ohne Teilweg nie gerufen. */
  const teilLokalUebernehmen = useCallback((b) => {
    /* Die Sitzung ist Zustand dieses Reiters: die aktuelle, nicht die des zuletzt übergebenen Stands. */
    const naechster = { ...b, session: ref.current ? ref.current.session : b.session,
      stand: ((ref.current && ref.current.stand) || 0) + 1 };
    zuletztGeschrieben.current = abbildVon(naechster);
    setDb(naechster);
  }, []);
  useEffect(() => { if (!db) return; if (erst.current) { erst.current = false; zuletztGeschrieben.current = abbildVon(db); return; }
    const abbild = schreibAbbild(db, zuletztGeschrieben.current);
    if (abbild === null) return;
    zuletztGeschrieben.current = abbild;
    const automatisch = automatikAbbild.current;
    automatikAbbild.current = null;
    SP.schreib(db, {
      durch: db.session && db.session.personId
        ? (() => { const mm = db.mandanten.find((x) => x.id === db.session.mandantId);
            const pp = mm && mm.personen.find((x) => x.id === db.session.personId);
            return pp ? `${pp.vorname} ${pp.nachname}` : "Betreiber"; })()
        : "Betreiber",
      onKonflikt: (d) => {
        /* WP-48.5 (Review #348 H1): Mit Teilweg in der Sitzung übernimmt speicher.js den ETag eines 409 nicht — dann auch
           keinen Bestand daraus (Bestand und ETag gehören zusammen). */
        const uebernehmen = SP.teilwegGenutzt() ? null
          : automatikKonfliktLoesen({ automatisch, geschrieben: abbild, lokal: ref.current,
            antwort: d, migriere });
        if (uebernehmen) {
          /* Nur der automatische Lauf ist gescheitert, niemand hat etwas eingegeben: den Stand des
             Servers übernehmen (den ETag dazu gibt speicher.js mit konfliktLoesen frei) und den Lauf einmal neu
             prüfen — meist stehen die Hinweise dort schon, von der anderen Sitzung. */
          SP.konfliktLoesen("server");
          const naechster = { ...uebernehmen, session: ref.current.session, stand: (ref.current.stand || 0) + 1 };
          zuletztGeschrieben.current = abbildVon(naechster);
          if (urlaubsLaeufe.current < 2) urlaubsLauf.current = false;
          setDb(naechster);
          return;
        }
        /* WP-48.5: Rückfall vom Teilweg — kein blindes Übernehmen (Entscheidung 6.4). Ohne Teilweg unverändert. */
        setKonflikt({ ...d, meiner: ref.current, ...(SP.teilwegGenutzt() ? { ohneUebernehmen: true,
          /* Teilweg noch aktiv: das nächste Speichern liest frisch und gleicht ab (vollVorbereiten). */
          selbstAbgleich: SP.teilwegAktiv() } : {}) });
      },
      onFachbefunde: (d) => setFachFrage(d),
      onNachtrag: (lage) => setNachtragFrage(lage),
      onFehler: (lage) => setNichtGespeichert(lage),
      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert(SP.lageNachSpeichern); },   // W9-B7: Regelsperre; auch Störung nach erneutem Senden
      onServerstand: (st) => setDb((s) => vertragsstandUebernehmen(s, st)),
      /* WP-48.5 Teil 2 (nur Teilweg): Frage je Zelle/Feld bzw. „neu laden". Bestand der Schreibvorgang nur aus dem
         automatischen Lauf beim Öffnen (Urlaubshinweis, WP-48-GB) und hat die Person seitdem nichts geändert, wird
         still „fremd" gewählt — wie automatikKonfliktLoesen auf dem Voll-PUT — und der Lauf einmal neu geprüft. */
      onTeilLage: (z, { neu: neueFrage = true } = {}) => {
        if (neueFrage && z && z.phase === "konflikt" && automatisch && automatisch === abbild && ref.current && abbildVon(ref.current) === abbild) {
          const neu = SP.teilEntscheidungAnwenden(Object.fromEntries(z.konflikte.map((f) => [f.id, "fremd"])));
          if (neu) {
            teilLokalUebernehmen(neu);
            if (urlaubsLaeufe.current < 2) urlaubsLauf.current = false;
            return;
          }
        }
        setTeilLage(z);
        /* Eine schon offene Frage („Später entscheiden") öffnet das Fenster nicht bei jeder Eingabe neu — die Leiste bleibt. */
        if (neueFrage) setTeilFenster(true);
      },
      onTeilLokal: (b) => teilLokalUebernehmen(b),
    });
  }, [db, zustellungAnstossen, teilLokalUebernehmen]);

  /* „Rückgängig“ in der Meldung gehört zu genau der Änderung, die mit ihr entstand (oder ausdrücklich mitgegeben wird).
     Nach einer abgewiesenen Eingabe entsteht kein Schritt, also kein Knopf — er nähme sonst eine frühere Änderung zurück. */
  const [angebot, setAngebot] = useState(null); const [meldeNr, setMeldeNr] = useState(0);
  const neuerSchritt = useRef(null); const genannterSchritt = useRef(undefined);   // melde(text, null): nie ein Knopf
  const meldeTimerRef = useRef(null);
  useEffect(() => () => { if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current); }, []);
  const melde = useCallback((t, schritt) => {
    genannterSchritt.current = schritt;
    setHinweis(t);
    setMeldeNr((n) => n + 1);
    if (meldeTimerRef.current) clearTimeout(meldeTimerRef.current);
    meldeTimerRef.current = setTimeout(() => { meldeTimerRef.current = null; setHinweis(null); }, 3000);
  }, []);
  useLayoutEffect(() => { setAngebot(genannterSchritt.current === undefined ? neuerSchritt.current : genannterSchritt.current); }, [meldeNr]);
  useLayoutEffect(() => { neuerSchritt.current = null; });

  const sitz = useMemo(() => {
    if (!db || !db.session) return null;
    if (db.session.rolle === "betreiber") {
      const zg = SP.zugangsdaten() || {};
      return {
        rolle: "betreiber",
        db,
        ...(typeof zg.zweifaktor === "boolean" ? { zweifaktor: zg.zweifaktor } : {}),
        ...(zg.demo === true ? { demo: true } : {}),
        ...(zg.nurSicherung === true ? { nurSicherung: true } : {}),
        ...(zg.intelligence === true ? { intelligence: true } : {}),
        ...(zg.platzhalter === true ? { platzhalter: true } : {}),
      };
    }
    const m = db.mandanten.find((x) => x.id === db.session.mandantId);
    if (!m) return null;
    const p = m.personen.find((x) => x.id === db.session.personId);
    if (!p) return null;
    /* RB-3: die Rolle des Zugangs (Token) mitführen. Ein Zugang der Altrolle „kunde" bekommt über den
       Rollenwähler eine beliebige Person zu sehen — plan.publish und die endgültige Krankmeldungsbestätigung
       entscheidet aber, wie auf dem Server, die Rolle des Zugangs (berechtigung.js). */
    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;
    return { rolle: "kunde", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,
      ...(typeof zweifaktor === "boolean" ? { zweifaktor } : {}), ...((SP.zugangsdaten() || {}).demo === true ? { demo: true } : {}), ...(typeof (SP.zugangsdaten() || {}).einheit === "string" && (SP.zugangsdaten() || {}).einheit.trim() ? { einheit: (SP.zugangsdaten() || {}).einheit } : {}) };
  }, [db]);

  /* Dichte: Die Einstellung der Person ist die Quelle — in den Einstellungen wie im Kopfmenü.
     Vorher speicherte die Einstellung nur p.dichte, und nichts las sie: die Umschaltung blieb wirkungslos. */
  const dichtePerson = sitz && sitz.person ? sitz.person.dichte : undefined;
  useEffect(() => { if (dichtePerson === "kompakt" || dichtePerson === "komfortabel") setDicht(dichtePerson === "kompakt"); }, [dichtePerson]);

  /* Beim ersten Anmelden startet die Tour von selbst — außer sie wurde
     abgeschlossen oder abgeschaltet.

     Vorher las diese Stelle db.session.personId und suchte Betrieb und
     Person selbst zusammen. Bei einem selbst angelegten Betrieb wird die
     erste Person aber erst beim Anmelden erzeugt; in dem Rendern, in dem
     die Sitzung stand, gab es sie noch nicht — der Merker war da schon
     gesetzt, und die Tour startete nie. Genau dort, wo sie am nötigsten
     ist: beim allerersten Öffnen eines leeren Betriebs.

     Jetzt hängt sie an `sitz`. Das ist dieselbe aufgelöste Sitzung, die
     auch die Oberfläche benutzt — gibt es sie, gibt es die Person. */
  /* WP-48-GB: Hier stand ein Effekt, der beim ersten Öffnen `tour: { offen: true, schritt: 0 }` an die
     eigene Person schrieb. Das war ein PUT ohne jede Eingabe — im Kern des Bestands, den der Server als
     Ganzes abgleicht. Öffneten zwei Personen gleichzeitig zum ersten Mal, bekam die zweite „Gleichzeitig
     bearbeitet". Gebraucht wurde der Wert nie: Ob die Tour steht, entscheidet die Darstellung über
     tourStartet() (siehe unten bei TourLeiste), der Schritt ist ohne Angabe 0. Geschrieben wird der
     Tourzustand jetzt erst, wenn die Person in der Tour etwas tut. */

  /* --- Urlaubshinweise auslösen ---

     Läuft einmal je Sitzung, nicht bei jeder Änderung. Der Hinweis ist eine
     Pflicht des Arbeitgebers, keine Erinnerung für die Belegschaft: Ohne ihn
     verfällt der Urlaub gar nicht erst, und er häuft sich über Jahre an.

     Festgehalten wird das Datum an der Person — so wird niemand zweimal im
     selben Jahr angeschrieben, auch nicht nach einem Gerätewechsel.

     WP-48-GB: Die Rechnung steht in app/oeffnen.js (urlaubshinweiseAnwenden). Der erzeugte Stand wird
     als „automatisch" vermerkt: Scheitert sein Schreibvorgang an einem Konflikt, weil eine andere
     Sitzung (Leitung oder Planung) beim Öffnen dasselbe getan hat, übernimmt diese Sitzung still den
     Stand des Servers, statt „Gleichzeitig bearbeitet" zu zeigen. Ref urlaubsLauf steht oben beim
     Speicher-Effekt, der ihn nach einer solchen Übernahme einmal zurücksetzt. */
  useEffect(() => {
    if (!db || urlaubsLauf.current) return;
    if (!urlaubshinweiseAnlegen(sitz, SP.zugangsdaten())) return;
    const m = sitz.mandant;
    let faellig = [];
    try { faellig = urlaubshinweiseFaellig(m, heute()); }
    catch (e) { return; }
    /* E-14: Nur im Modus „automatisch“ still beim Öffnen; „nach Bestätigung“ zeigt das Band, „aus“ nichts. */
    if (!urlaubshinweisAblauf({ darfAnlegen: true, demo: SP.zugangsdaten()?.demo === true, faellig: faellig.length, m }).automatisch) return;
    urlaubsLauf.current = true;
    urlaubsLaeufe.current += 1;

    setDb((s2) => {
      const erg = urlaubshinweiseAnwenden(s2, m.id, heute());
      if (!erg) return s2;
      automatikAbbild.current = abbildVon(erg.bestand);
      return erg.bestand;
    });
    melde(`${faellig.length} ${faellig.length === 1 ? "Hinweis" : "Hinweise"} zum Resturlaub verschickt.`);
  }, [db, sitz]);


  /* E-14: Band „N Hinweise fällig – Jetzt verschicken“ (Modus „nach Bestätigung“, Vorgabe). Verschickt erst auf Klick. */
  const resturlaubBand = useMemo(() => {
    if (!db || !sitz || !sitz.mandant || !urlaubshinweiseAnlegen(sitz, SP.zugangsdaten())) return 0;
    let n = 0;
    try { n = urlaubshinweiseFaellig(sitz.mandant, heute()).length; } catch { return 0; }
    return urlaubshinweisAblauf({ darfAnlegen: true, demo: SP.zugangsdaten()?.demo === true, faellig: n, m: sitz.mandant }).band ? n : 0;
  }, [db, sitz]);
  const resturlaubVerschicken = () => {
    const m = sitz.mandant;
    const n = resturlaubBand;
    setDb((s2) => {
      const erg = urlaubshinweiseAnwenden(s2, m.id, heute());
      return erg ? erg.bestand : s2;
    });
    melde(`${n} ${n === 1 ? "Hinweis" : "Hinweise"} zum Resturlaub verschickt.`);
  };

  const [themaZaehler, setThemaZaehler] = useState(0);
  /* Betreiber haben keine Person, an der die Wahl hängt: Ihre Wahl gilt für dieses Gerät
     (derselbe Speicher wie im Einstieg, v4/thema.js). */
  const [betreiberThema, setBetreiberThema] = useState(() => v4ThemaGemerkt() || "auto");

  /* Vorrang: ausdrückliche Wahl (Hell/Dunkel der Person, sonst die auf diesem
     Gerät gemerkte) vor der Systemeinstellung. Ohne Wahl — oder bei "Wie das
     Gerät" — folgt die Anwendung dem System und späteren Änderungen daran.
     Dieselbe Regel gilt im Einstieg (v4/thema.js); die Wahl wird pro Gerät
     gemerkt, damit beide übereinstimmen. */
  useEffect(() => {
    const p = sitz && sitz.person;
    const eigene = p ? p.thema : betreiberThema;
    v4ThemaMerken(eigene);
    const wahl = eigene === "hell" || eigene === "dunkel" ? eigene : (eigene === "auto" ? null : v4ThemaGemerkt());
    if (wahl === "hell" || wahl === "dunkel") {
      themaSetzen(wahl === "dunkel");
      setThemaZaehler((n) => n + 1);
      return undefined;
    }
    themaSetzen(themaVomSystem(), true);
    setThemaZaehler((n) => n + 1);
    return v4SystemthemaBeobachten((e) => { themaSetzen(e.matches, true); setThemaZaehler((n) => n + 1); });
  }, [sitz && sitz.person && sitz.person.thema, sitz && !sitz.person ? betreiberThema : null]);

  /* sys-theme-sync-webgl: Wird data-thema direkt am Wurzelelement geändert (etwa per Skript),
     gleicht der Beobachter das mutable JS-Objekt C, istDunkel() und body.style.background sofort an. */
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return undefined;
    const wurzel = document.documentElement;
    const angleichen = () => {
      const attr = wurzel.getAttribute("data-thema");
      if (attr !== "dunkel" && attr !== "hell") return;
      const sollDunkel = attr === "dunkel";
      const zielBg = sollDunkel ? C_DUNKEL.bg : C_HELL.bg;
      if (istDunkel() === sollDunkel && C.bg === zielBg) return;
      themaSetzen(sollDunkel);
      setThemaZaehler((n) => n + 1);
    };
    const observer = new MutationObserver(angleichen);
    observer.observe(wurzel, { attributes: true, attributeFilter: ["data-thema"] });
    return () => observer.disconnect();
  }, []);


  const akt = useMemo(() => {
    /* Rückgängig-Tiefe an der Bestandsgröße ausrichten.

       Zwanzig vollständige Kopien sind bei einem Betrieb von fünf Megabyte
       hundert Megabyte im Reiter — auf einem älteren Diensttelefon der
       Grund, warum die Anwendung „einfach zuklappt". Bei kleinen Beständen
       bleibt es bei zwanzig, bei großen schrumpft die Tiefe. */
    const verlaufTiefe = (s) => {
      try {
        const kb = JSON.stringify(s).length / 1024;
        if (kb < 400) return 20;
        if (kb < 1500) return 10;
        if (kb < 4000) return 5;
        return 3;
      } catch { return 5; }
    };
    const upd = (fn) => setDb((s) => { if (!s) return s;
      const next = fn(s); if (uebergabenGeaendert(s, next)) verlauf.current = [];
      else if (next !== s) { neuerSchritt.current = s; verlauf.current = [s, ...verlauf.current].slice(0, verlaufTiefe(s)); }   // abgewiesen: kein Schritt
      return next === s ? s : { ...next, stand: (s.stand || 0) + 1 }; });
    /** Ändert den aktuellen Mandanten und schreibt einen Protokolleintrag. */
    const mUpd = (fn, text) => upd((s) => {
      const mid = s.session.mandantId;
      const mandanten = s.mandanten.map((m) => {
        if (m.id !== mid) return m;
        const next = fn(m);
        /* Beschäftigte bekommen das Protokoll vom Server nicht mit (siehe
           bestandFuerRolle). Ohne den Rückfall auf die leere Liste brach
           hier jede Änderung einer beschäftigten Person — „next.protokoll
           is not iterable" — und am Telefon ging kein Antrag mehr hinaus. */
        return text && next !== m ? { ...next, protokoll: [{ id: uid("l"), zeit: new Date().toLocaleString("de-DE"), text }, ...(next.protokoll || [])].slice(0, 200) } : next;   // abgewiesen: kein Eintrag
      });
      return mandanten.every((m, i) => m === s.mandanten[i]) ? s : { ...s, mandanten };
    });
    const bLog = (s, text) => ({ ...s, protokoll: [{ id: uid("l"), zeit: new Date().toLocaleString("de-DE"), text }, ...(s.protokoll || [])].slice(0, 300) });
    const jetzt = () => new Date().toLocaleString("de-DE");
    /** Wer gerade bestätigt — für das Bestätigungsprotokoll. Der Server setzt Wer und Rolle beim Speichern
        ohnehin selbst (rechte.mjs, bestaetigungenZusammen); der Stand hier gilt auch ohne Server und soll
        deshalb dieselbe Rolle tragen: die der Person. */
    const wer = () => handelndePerson(sitz);

    /* Die Antworten des Servers auf Stempel übernehmen (WP-07: auch für
       Stempel aus dem Puffer, die später durchkamen). Mehrere Quittungen
       eines Sendelaufs kommen gesammelt — ein Nachladen, nicht eines je
       Stempel (Review L6). eintraege: [{ datum, art, erg }]. */
    /* Nach einem eigenen Serverweg (Monatsabschluss, WP-16): den gespeicherten Stand samt ETag
       nachladen — wie stempelUebernehmen —, damit kein PUT mit altem ETag hinterherläuft und am
       geänderten Kern scheitert. Steht lokal etwas aus, wird die Antwort nur gespiegelt. */
    const serverstandNachladen = async (spiegeln) => {
      if (ref.current && !SP.schreibenAusstehend() && abbildVon(ref.current) === zuletztGeschrieben.current) {
        try {
          const neu = await SP.lies();
          const mig = neu.bestand && !neu.ausSpeicher ? migriere(neu.bestand) : null;
          const jetzt = ref.current;
          if (mig && mig.ok && mig.schritte === 0 && jetzt && !SP.schreibenAusstehend()
            && abbildVon(jetzt) === zuletztGeschrieben.current) {
            /* WP-48.5: Dieser gelesene Stand ist die neue Basis des Teilwegs (ohne Fähigkeit `teile` null). */
            SP.teilwegUebernehmen(neu.teilAntwort);
            const naechster = { ...mig.bestand, session: jetzt.session, stand: (jetzt.stand || 0) + 1 };
            zuletztGeschrieben.current = abbildVon(naechster);
            verlauf.current = [];
            setDb(naechster);
            return true;
          }
        } catch { /* nachladen gescheitert: lokal spiegeln */ }
      }
      if (!spiegeln) return false;   // nur nachladen (Effekt „Veralteter Stand“): nichts zu spiegeln
      upd(spiegeln);
      /* Der Server hat geschrieben: Ältere Stände gelten nicht mehr. „Rückgängig“ zeigte sonst z. B. den exportierten Monat
         wieder als offen, obwohl er gesperrt bleibt. */
      setDb((s) => { verlauf.current = []; return s; });
      return false;
    };
    serverstandRef.current = serverstandNachladen;
    modulstandBeobachten(serverstandNachladen, undefined, melde);
    const stempelUebernehmen = async (pid, eintraege) => {
      if (!eintraege.length) return;
      /* Gab es danach nichts Ungespeichertes, ist der lokale Stand der
         zuletzt gesendete — nur dann darf er durch den Serverstand
         ersetzt werden, ohne dass Arbeit verloren geht. (Ein
         gescheiterter Versuch bleibt in SP.ausstehend und im Hinweis
         „nicht gespeichert" erhalten.) */
      const ohneOffenes = !!ref.current && !SP.schreibenAusstehend()
        && abbildVon(ref.current) === zuletztGeschrieben.current;
      const meldungVon = ({ art, erg }) => {
        const kz = (erg.markierungen || []).map((x) => MARKIERUNG_TEXT[x] || x);
        return `${art === "start" ? "Eingestempelt" : "Ausgestempelt"} ${erg.zeit}${erg.ort ? ` · ${erg.ort}` : ""}${kz.length ? ` · ${kz.join(", ")}` : ""}${erg.offline ? " · übertragen" : ""}`;
      };
      const meldung = eintraege.length === 1 ? meldungVon(eintraege[0])
        : `${eintraege.length} Stempel übertragen · zuletzt: ${meldungVon(eintraege[eintraege.length - 1])}`;
      /* Geschrieben hat der Server. Bisher wurde seine Antwort lokal
         eingetragen — das änderte den Bestand, der Speicher-Effekt
         schickte daraufhin den ganzen Bestand per PUT mit dem alten
         ETag hinterher, und der Server wies ihn mit 409 ab. Jetzt wird
         der gespeicherte Stand samt ETag nachgeladen und als
         geschrieben vermerkt: kein zweiter Schreibvorgang, und die
         Versionskontrolle bleibt unangetastet (Bestand und ETag
         gehören zusammen). */
      if (ohneOffenes) {
        try {
          const neu = await SP.lies();
          const mig = neu.bestand && !neu.ausSpeicher ? migriere(neu.bestand) : null;
          const jetzt = ref.current;
          /* Nur wenn sich zwischendurch lokal nichts getan hat und kein Schreiben ansteht. */
          if (mig && mig.ok && mig.schritte === 0 && jetzt && !SP.schreibenAusstehend()
            && abbildVon(jetzt) === zuletztGeschrieben.current) {
            /* WP-48.5: Dieser gelesene Stand ist die neue Basis des Teilwegs (ohne Fähigkeit `teile` null). */
            SP.teilwegUebernehmen(neu.teilAntwort);
            const naechster = { ...mig.bestand, session: jetzt.session, stand: (jetzt.stand || 0) + 1 };
            zuletztGeschrieben.current = abbildVon(naechster);
            setDb(naechster);
            melde(meldung);
            return;
          }
        } catch { /* nachladen gescheitert: unten wie bisher lokal nachziehen */ }
      }
      /* Sonst: die Serverantwort lokal nachziehen, damit die Ansicht
         sofort stimmt. Lag Ungespeichertes vor, geht es wie jede andere
         Änderung auf den regulären Schreibweg — ein 409 führt dann in
         den Konfliktdialog, nichts wird verworfen. */
      const spiegeln = (s2) => {
        const m = s2.mandanten.find((x) => x.id === (s2.session || {}).mandantId);
        if (!m) return s2;
        let mm = m;
        for (const { datum, art, erg } of eintraege) {
          const k = stempelSchluessel(pid, erg, datum);
          /* Übernommen wird, was der Server gespeichert hat (eintrag,
             erfassung) — nicht eine hier gebaute Kopie. Ein Fehler (etwa
             409 bei gleichzeitigem Speichern) landet unten im catch und
             ändert lokal nichts. */
          mm = { ...mm, einstempeln: { ...(mm.einstempeln || {}), [k]: erg.eintrag } };
          if (art === "ende" && erg.erfassung) mm = { ...mm, erfassung: { ...(mm.erfassung || {}),
            [k]: erg.erfassung } };
        }
        return { ...s2, mandanten: s2.mandanten.map((x) => x.id === m.id ? mm : x) };
      };
      const jetzt = ref.current;
      if (ohneOffenes && jetzt && !SP.schreibenAusstehend() && abbildVon(jetzt) === zuletztGeschrieben.current) {
        /* Nachladen ging nicht (etwa offline): Der Eintrag ist trotzdem
           nur das Spiegelbild dessen, was der Server schon hat — als
           geschrieben vermerkt, kein PUT. Der ETag bleibt der alte; die
           nächste echte Änderung läuft damit regulär in die
           Konfliktprüfung, statt fremde Änderungen zu überschreiben. */
        const naechster = { ...spiegeln(jetzt), stand: (jetzt.stand || 0) + 1 };
        zuletztGeschrieben.current = abbildVon(naechster);
        setDb(naechster);
      } else upd(spiegeln);
      melde(meldung);
    };

    /* Einrichtungsassistent: Nach einer Absage des Servers zurück auf den Stand davor — nur, wenn davor nichts offen war. */
    const standZuruecknehmen = (alt) => {
      SP.allesAusstehendeVerwerfen();
      const naechster = { ...alt, session: ref.current.session, stand: (ref.current.stand || 0) + 1 };
      zuletztGeschrieben.current = abbildVon(naechster);
      if (verlauf.current[0] === alt) verlauf.current = verlauf.current.slice(1);
      setDb(naechster); setNichtGespeichert(null);
    };
    /* WP-39: Kontext fuer die Aktionen in src/app/aktionen/ (dieselben Werte wie bisher im Abschluss). */
    const aktKontext = { bLog, db, jetzt, mUpd, melde, ref, serverstandNachladen, setAntragVon, setAssist, setAusgabe, setAusgl, setDetail, setEinf, setEinteilungsfragen, setEskal, setImp, setKmd, setKrank, setMehrfach, setNotizDlg, setNwDlg, setSchnell, setVerfDlg, setView, setVorbelegung, setWarnung, setWizard, setWunschDlg, sitz, stempelUebernehmen, upd, wer, ym, standZuruecknehmen,
      /* akt entsteht erst mit diesem useMemo: beim Aufruf lesen, nicht beim Aufbau. */
      get akt() { return akt; } };
    return mitRuheWarnung({
      /* Kurze Rückmeldung am unteren Rand. Bausteine, die selbst mit dem
         Server reden, brauchen sie — bisher hatte nur AppInnen sie. */
      melde,
      /* --- Anmeldung ---------------------------------------------------
         `abmelden` löschte bis hierher nur `db.session` — ein Feld des
         Bestands. Der Zugang selbst blieb bestehen: Token in
         sessionStorage, Token in localStorage, gültige Sitzung auf dem
         Server. Wer auf das Ausschaltzeichen in der Seitenleiste drückte,
         landete deshalb auf der Rollenauswahl der Vorführfassung — dem
         alten Anmeldebildschirm — und war in Wahrheit weiter angemeldet.
         Ein Klick auf eine Rolle führte ohne Code zurück hinein.

         Das ist an einem geteilten Stationsrechner genau der Fall, für
         den es den Knopf gibt. Abmelden heißt jetzt abmelden: Token weg,
         Offlinespeicher weg, Seite neu.

         Das Neuladen ist nicht Bequemlichkeit, sondern nötig. Ohne es
         bleibt die äußere Hülle in main.jsx bei „angemeldet" stehen,
         während der Bestand hier schon null ist — sichtbar als
         Ladeskelett, das nie fertig wird. */
      anmelden: (sess) => setDb((s) => ({ ...s, session: sess })),
      abmelden: abmeldenMitHinweis,
      verbindungTrennen: abmeldenMitHinweis,
      zurueck: () => { if (!verlauf.current.length) return melde("Nichts rückgängig zu machen.");
        const [l, ...r] = verlauf.current; verlauf.current = r; setDb(l); melde("Rückgängig gemacht.", r[0]); },

      ...aktionenBetreiber(aktKontext),
      ...aktionenBetrieb(aktKontext),
      ...aktionenPlan(aktKontext),
      ...aktionenStammdaten(aktKontext),
      ...aktionenPlanung(aktKontext),
      ...aktionenEinstellungen(aktKontext),
      ...aktionenAusschreibung(aktKontext),
      ...aktionenBegleitung(aktKontext),
      ...aktionenZeiterfassung(aktKontext),
      ...aktionenBranchen(aktKontext),
      ...aktionenAssistenz(aktKontext),
      ...aktionenAusgaben(aktKontext), entwurfKontext: () => aktKontext, /* P18-10: Kontext der EntwurfAnsicht (Monatsplan) */
    }, () => ((ref.current || {}).mandanten || []).find((x) => x.id === ref.current.session.mandantId) || null, setRuheWarnungen);
  }, [melde, ym, sitz]);

  /* WP-07: Stempelpuffer — senden beim Start, bei Netz und im Vordergrund;
     neu zeichnen, wenn er sich ändert (vorläufige Stempel in der Stempeluhr). */
  const aktRef = useRef(null);
  aktRef.current = akt;
  const [, setPufferStand] = useState(0);
  useEffect(() => SP.stempelBeobachten(() => setPufferStand((n) => n + 1)), []);
  useEffect(() => SP.stempelSyncEinrichten((ev, d) => { if (aktRef.current) aktRef.current.stempelQuittung(ev, d); },
    (liste) => { if (aktRef.current) aktRef.current.stempelFremd(liste); }), []);
  usePersoenlicheWirkung(sitz, setView);

  /* WP-37: Verknüpfungen des Manifests (/?ansicht=meine, /?ansicht=krank).
     Einmal je Seitenaufruf, sobald die Person angemeldet ist; die Angabe
     wird danach aus der Adresszeile entfernt. Es gilt dieselbe Navigation
     samt Rechten wie sonst — eine nicht erlaubte Ansicht öffnet nichts. */
  const verknuepfungErledigt = useRef(false);
  const [mobilStart, setMobilStart] = useState(null);
  useEffect(() => {
    if (verknuepfungErledigt.current || !sitz || typeof window === "undefined") return;
    verknuepfungErledigt.current = true;
    const ziel = verknuepfungsZiel(window.location.search);
    if (!ziel) return;
    try { window.history.replaceState(null, "", ohneVerknuepfung(window.location.href)); }
    catch { /* Adresszeile bleibt, wie sie ist */ }
    const e = verknuepfungFuer(sitz, ziel);
    if (!e) return;
    if (e.art === "ansicht") { setView(e.id); setDetail(null); if (e.mobilTab) setMobilStart(e.mobilTab); }
    else if (aktRef.current) aktRef.current.oeffneKrankmeldung(e.personId);
  }, [sitz]);

  /* Zähler an den Navigationspunkten — was Aufmerksamkeit braucht, ist sofort sichtbar.
     Muss vor jedem bedingten Return stehen: Hooks laufen in fester Reihenfolge. */
  const zaehlerGross = typeof window !== "undefined" && !!sitz && sitz.rolle !== "betreiber"
    && Array.isArray(sitz.mandant && sitz.mandant.personen) && sitz.mandant.personen.length > 250;
  const zaehlerKey = zaehlerGross ? `${sitz.mandant.id}|${sitz.person && sitz.person.id}|${heute()}` : null;
  const [pruefZaehlerAsync, setPruefZaehlerAsync] = useState(() => ({ key: null, n: 0 }));
  useEffect(() => {
    if (!zaehlerGross || !sitz || !sitz.mandant) return undefined;
    let aktiv = true;
    const t = setTimeout(() => {
      if (!aktiv) return;
      try {
        const n = befundeFuer(sitz, pruefen(sitz.mandant, heute(), addDays(heute(), 13))).filter((b) => b.schwere === "danger").length;
        setPruefZaehlerAsync({ key: zaehlerKey, n });
      } catch { /* Zähler sind Beiwerk */ }
    }, 350);
    return () => { aktiv = false; clearTimeout(t); };
  }, [zaehlerGross, zaehlerKey, sitz]);
  const { zaehler, zaehlerWarn } = useMemo(() => {
    if (!sitz || sitz.rolle === "betreiber" || !sitz.mandant) return { zaehler: {}, zaehlerWarn: {} };
    const m = sitz.mandant, p = sitz.person, z = {}, w = {};
    try {
      const offen = m.anfragen.filter((a) => a.status === "offen" && a.typ !== "einsatz").length;
      if (offen) z.antraege = offen;
      const boerse = offeneGesuche(m.anfragen, heute()).length;
      if (boerse) z.boerse = boerse;
      /* Meldungen auf offene Schichten erzeugen keine Mitteilung: Wer vergibt, sieht sie sonst erst beim Nachsehen. */
      const vergaben = darf(sitz, "plan.edit.unit") || darf(sitz, "plan.edit.all") ? wartendeVergaben(m, heute()) : 0;
      if (vergaben) z.offene = vergaben;
      const nl = nachweisLage(m);
      if (nl.abgelaufen.length) { z.nachweise = nl.abgelaufen.length; w.nachweise = true; }
      const bef = zaehlerGross
        ? (pruefZaehlerAsync.key === zaehlerKey ? pruefZaehlerAsync.n : 0)
        : befundeFuer(sitz, pruefen(m, heute(), addDays(heute(), 13))).filter((b) => b.schwere === "danger").length;
      if (bef) { z.pruef = bef; w.pruef = true; }
      const heuteOffen = Object.values(besetzung(m, heute())).filter((b) => b.diff < 0).length;
      if (heuteOffen) { z.lage = heuteOffen; w.lage = true; }
      if (p.imSchichtdienst !== false) {
        const zeiten = offeneErfassung(m, p, addDays(heute(), -1)).length;
        if (zeiten) z.meine = zeiten;
      }
      const es = einrichtungsstand(m);
      if (!es.fertig && darf(sitz, "org.edit")) z.ablauf = es.offen.length;
    } catch (e) { /* Zähler sind Beiwerk — ein Fehler darf die Ansicht nicht verhindern */ }
    return { zaehler: z, zaehlerWarn: w };
  }, [sitz, zaehlerGross, zaehlerKey, pruefZaehlerAsync]);

  /* Ladefehler wurden bisher in einen Zustand geschrieben, den niemand
     rendert — sie verschwanden stumm, und die Anwendung blieb beim
     Ladehinweis stehen. Jetzt sind sie sichtbar; die Migration braucht das,
     weil ihre wichtigste Antwort lautet „nichts angefasst, bitte neu laden". */
  if (ladefehler) {
    return (<><style>{bauStyles()}</style>
      <Ladefehlerseite ladefehler={ladefehler} onNeuLaden={() => window.location.reload()}
        onDemoAnlegen={async () => {
          try { await SP.bestandAnlegen(null, demoAnlage(), "demo"); window.location.reload(); }
          catch (e) { setLadefehler(String(e.message || e)); }
        }}
        onAbmelden={abmeldenMitHinweis} /></>);
  }

  /* Gerüst statt Satz.

     Zwischen Anmeldung und fertiger Oberfläche stand „CENTRIC wird geladen …"
     in der Bildmitte. Bei mehreren Megabyte über Mobilfunk sind das mehrere
     Sekunden ohne Fortschritt. Ein Umriss dessen, was gleich kommt, lässt
     dieselbe Wartezeit kürzer wirken und zeigt zugleich, dass etwas
     passiert. */
  if (!db) return (<><style>{bauStyles()}</style>
    <div className="sw-root" style={{ display: "flex", minHeight: "100vh" }}>
      <div style={{ width: 252, background: C.sidebar, flexShrink: 0 }} className="nur-breit" />
      <div style={{ flex: 1, padding: "28px 32px" }}>
        <div className="pulsiert" style={{ width: 220, height: 34, borderRadius: "var(--v4-r-klein)",
          background: C.flaecheStill, marginBottom: 12 }} />
        <div className="pulsiert" style={{ width: 320, height: 16, borderRadius: "var(--v4-r-mikro)",
          background: C.flaecheStill, marginBottom: 30 }} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: 12, marginBottom: 26 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="pulsiert" style={{ height: 92, borderRadius: "var(--v4-r-mittel)",
              background: C.flaeche, border: `1px solid ${C.lineSoft}` }} />))}
        </div>
        <div className="pulsiert" style={{ height: 240, borderRadius: "var(--v4-r-mittel)",
          background: C.flaeche, border: `1px solid ${C.lineSoft}` }} />
        <LesefensterStand />
        <div className="nurLeser" role="status" aria-live="polite">CENTRIC wird geladen</div>
      </div>
    </div></>);
  if (!db.session) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} zugang={SP.zugangsdaten()} /></>);
  if (!sitz) return (<><style>{bauStyles()}</style><Anmeldung db={db} onLogin={akt.anmelden} zugang={SP.zugangsdaten()} /></>);

  const istBetreiber = sitz.rolle === "betreiber";
  const erlaubt = ([, , recht]) => ansichtErlaubt(sitz, recht);
  /* W203 (A-6): „Auswertung (Betriebsrat)“ heißt nach der erfassten Vertretung (rollenName). */
  const navName = ([id, label, recht]) => [id, vertretungText(label, sitz.mandant), recht];
  const nav = istBetreiber ? NAV_BETREIBER : NAV_KUNDE.filter(erlaubt).map(navName);
  const bereiche = istBetreiber ? [] : BEREICHE
    .map((b) => ({ ...b, views: b.views.filter(erlaubt).map(navName) })).filter((b) => b.views.length);
  const aktiveView = nav.some(([id]) => id === view) ? view : nav[0][0];
  const aktBereich = bereiche.find((b) => b.views.some(([id]) => id === aktiveView)) || bereiche[0];
  const r = istBetreiber ? ROLLEN[0] : rolle(sitz.person.rolle);
  const ungelesen = istBetreiber ? 0 : (sitz.mandant.nachrichten || []).filter((n) => n.personId === sitz.person.id && !n.gelesen).length;
  /* Für das Telefon ausgelegt. Der Monatsplan kam hinzu, seit er dort als
     Tagesliste statt als Raster erscheint — siehe Wochenliste. */
  /* Welche Ansichten auf dem Telefon ohne Vorbehalt taugen.

     „antraege" und „lage" standen hier nicht drin, obwohl die Leiste am
     unteren Rand beide anbietet: Wer sie antippte, landete auf einer Seite
     mit dem Hinweis „Für Tablet und Rechner ausgelegt". Die Leiste lud also
     irgendwohin ein, wo die Anwendung dann abriet.

     Beide arbeiten mit Karten, nicht mit breiten Tabellen, und laufen bei
     390 Pixeln ohne waagerechten Überlauf. Und beide sind genau das, was
     eine Schichtverantwortliche abends vom Sofa aus braucht: einen Antrag
     entscheiden und sehen, ob morgen jemand fehlt. */
  /* WP-21 Teil 2: Die Liste steht jetzt in src/ui/geraete.js (TELEFON_ANSICHTEN), samt Beleg in der Gerätematrix. */
  const mobilOk = telefonTauglich(aktiveView, istBetreiber);
  const tabs = istBetreiber
    ? [["mandanten", "Mandanten", "raster"], ["rechnungen", "Rechnungen", "euro"],
       ["tarife", "Tarife", "tarif"], ["rechner", "Rechner", "rechner"]]
    : [["meine", "Schichten", "kalender"],
    ...(darf(sitz, "req.approve.unit") ? [["antraege", "Anträge", "haken"]] : []),
    ...(darf(sitz, "plan.view.unit") ? [["lage", "Lage", "raster"]] : [])];

  /**
   * Mobil zuerst: Beschäftigte im Schichtdienst ohne Planungsrechte sehen die
   * Telefonansicht als Vorgabe. Sie ist keine verkleinerte Rechneransicht,
   * sondern eigenständig gebaut — und jederzeit umschaltbar.
   */
  // An der Rolle festgemacht, nicht an einzelnen Rechten — das ist vorhersehbar.
  const nurMitarbeiter = !istBetreiber && sitz.person.rolle === "mitarbeiter"
    && sitz.person.imSchichtdienst !== false;
  const zeigeMobil = nurMitarbeiter && !rechnerAnsicht;
  kmdAktivRef.current = !istBetreiber && !zeigeMobil;

  const dialogBlock = (<>
    {verfDlg && <Verfuegbarkeit sitz={sitz} akt={akt} personId={verfDlg} onClose={() => setVerfDlg(null)} />}
    <AnsichtFehlerSchutz kompakt resetKey={krank ? krank.pid : ""}>
    <Suspense fallback={<AnsichtLadehinweis kompakt />}>
      {krank && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} von={krank.von} bis={krank.bis} onClose={() => setKrank(null)} />}
    </Suspense>
    </AnsichtFehlerSchutz>
    {warnung && <Warndialog sitz={sitz} vorgang={warnung} onClose={() => setWarnung(null)} />}
    {/* WP-21: Die Live-Region steht immer im Dokument, nur der Text kommt dazu; so liest Vorlesesoftware auch die
        Absage eines Stempels („Stempel abgelehnt: …“) vor. Eine erst mit dem Text entstehende Region wird oft überhört. */}
    <div role="status" aria-live="polite">
      {hinweis && <div className="toast-hinweis" style={{ position: "fixed", bottom: "calc(104px + env(safe-area-inset-bottom))", left: "50%", transform: "translateX(-50%)",
        zIndex: 90, background: C.accentDeep, color: C.aufAkzent, padding: "12px 20px", borderRadius: "var(--v4-r-pille)",
        fontSize: 14, boxShadow: "var(--schatten-toast)", maxWidth: "90vw", textAlign: "center",
        /* WP-21: im Querformat liegt der Streifen über Schaltflächen eines Blattes (gemessen: „Schließen“ der Krankmeldung bei 390 und 430 px Höhe); er nimmt keine Eingaben an. */
        pointerEvents: "none" }}>
        {hinweis}</div>}
    </div>
  </>);

  /* B-P3: Die Leiste „Nicht gespeichert“ (mit Ausweg: Datei sichern, neu anmelden, neu laden) und das Konfliktfenster
     gelten in beiden Schalen — vorher nur in der Rechneransicht, am Telefon scheiterte Speichern ohne stehenden Hinweis. */
  const nichtGespeichertLeiste = (
    <NichtGespeichert lage={nichtGespeichert} melde={melde} personen={sitz.mandant && sitz.mandant.personen}
      aufGeloest={() => setNichtGespeichert(null)}
      onKonflikt={() => { const d = SP.konfliktLage(); if (d) setKonflikt({ ...d, meiner: ref.current }); else if (SP.konfliktOhneAbsage()) verwerfenMitRueckfrage(); }} />);
  const konfliktBlock = konflikt ? (
    <Konfliktfenster lage={konflikt} melde={melde}
      onSchliessen={() => { setKonflikt(false); if (SP.konfliktLage() || SP.konfliktOhneAbsage()) setNichtGespeichert(SP.ausstehend()); }}
      onUebernehmen={(uebernehmen) => {
        /* Den eigenen Stand noch einmal schicken, ohne das, was der Server nie annimmt (app/uebernahme.js). Erst mit
           dieser Entscheidung übernimmt speicher.js den ETag aus der Absage (vorher Sendesperre). Erfolg meldet erst
           das gelungene Speichern. */
        SP.konfliktLoesen("meins");
        setNichtGespeichert((l) => (l && l.art === "konfliktOffen" ? null : l));
        const setzen = (b) => { const n = { ...b, stand: (ref.current.stand || 0) + 1 }; zuletztGeschrieben.current = abbildVon(n); ref.current = n; setDb(n); return n; };
        setKonflikt(false);
        uebernehmen({ stand: () => ref.current, setzen, schreib: SP.schreib, melde,
          onFehler: (l) => setNichtGespeichert(l), onRest: (r) => setKonflikt({ nachUebernahme: r }) });
      }} />) : null;

  /* ANW-T03-1: dieselbe Leiste oben in jedem offenen Blatt (ui/leisten.jsx BlattHinweis) — sonst lag sie hinter dem Blatt. */
  const blattHinweis = nichtGespeichert ? nichtGespeichertLeiste : null;
  if (zeigeMobil) return (<BlattHinweis.Provider value={blattHinweis}>
    <div className={`sw-root c15-hintergrund${sitz.person.kontrastmodus ? " feldmodus" : ""}`}>
      <GlasSchicht ansicht={aktiveView} feldmodus={!!sitz.person.kontrastmodus} />
      <style>{bauStyles()}</style>
      <div style={{display:"none"}}><i /><i /><i /><i /></div>
      <div>
        {/* B-P2: Auch am Telefon sagt die Leiste, dass ein gespeicherter Stand ohne Verbindung gezeigt wird.
            B-P3: ebenso die Leiste „Nicht gespeichert“ (gescheitertes Speichern). */}
        <MobilSchale sitz={sitz} akt={akt} dialoge={dialogBlock} startTab={mobilStart}
          hinweise={<>{!istBetreiber && !SP.zugangsdaten()?.demo && <Wartungshinweis key={JSON.stringify([sitz.mandant?.id, sitz.person?.id, sitz.person?.rolle])} />} <Offlineleiste lage={offline} m={sitz.mandant} ym={ym} />{nichtGespeichertLeiste}</>}
          aufRechner={(ziel) => { setRechnerAnsicht(true); if (typeof ziel === "string") setView(ziel); }} />
      </div>
      {konfliktBlock}<AnsichtFehlerSchutz kompakt resetKey={einf ? "einf" : ""}><Suspense fallback={<AnsichtLadehinweis kompakt />}>{einf && !istBetreiber && <Einfuehrung sitz={sitz} akt={akt} gehZu={(v) => { setRechnerAnsicht(true); setView(v); }} onClose={() => setEinf(false)} />}</Suspense></AnsichtFehlerSchutz>
    </div></BlattHinweis.Provider>);

  const hauptInhalt = (<>
          {!istBetreiber && <StempelHinweis />}
          {!istBetreiber && <BrGeltungHinweis sitz={sitz} />}
          {!istBetreiber && <ResturlaubBand anzahl={resturlaubBand} onVerschicken={resturlaubVerschicken} />}
          {!istBetreiber && <BestandGroesseHinweis groesse={(SP.zugangsdaten() || {}).bestandGroesse} />}
          {teilLage && !teilFenster && <TeilwegLeiste zustand={teilLage} onOeffnen={() => setTeilFenster(true)} />}
          {schmal && !mobilOk && (
            <Card style={{ padding: 20, marginBottom: 20, background: C.warnLight }}>
              <div style={{ fontSize: 14.5, fontWeight: 600, marginBottom: 6 }}>Für Tablet und Rechner ausgelegt</div>
              <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.5 }}>
                Planung, Verwaltung und Abrechnung arbeiten mit breiten Tabellen. Auf dem Telefon ist
                {istBetreiber ? " alles bedienbar, auf einem breiteren Bildschirm aber übersichtlicher." : " „Meine Schichten“ die vorgesehene Ansicht — dort ist alles enthalten,"}
                {istBetreiber ? "" : " was im Dienst gebraucht wird."}
              </div>
              {!istBetreiber && <div style={{ marginTop: 14 }}>
                <Btn kind="primary" onClick={() => setView("meine")}>Zu meinen Schichten</Btn></div>}
            </Card>)}
          <AnsichtFehlerSchutz resetKey={`${aktiveView}:${detail || ""}`}>
          <Suspense fallback={<AnsichtLadehinweis />}>
          {istBetreiber ? (
            detail ? <BetreiberDetail db={db} akt={akt} mandantId={detail} zurueck={() => setDetail(null)}
              oeffneKiKosten={(mid) => { setKiKostenMandantId(mid); setDetail(null); setView("kikosten"); }} /> : <>
              {aktiveView === "mandanten" && <BetreiberMandanten db={db} akt={akt} oeffne={setDetail} />}
              {aktiveView === "neu" && (
                <div>
                  <H1 rubrik="Betreiber"
                    sub="Ein neuer Betrieb startet leer — kein Beispielpersonal, keine erfundenen Dienstpläne. Die Zugangscodes erscheinen genau einmal.">
                    Neuer Mandant</H1>
                  <Card style={{ padding: 26, maxWidth: 640 }}>
                    <MandantNeuAnlegen db={db} akt={akt} onFertig={() => setView("mandanten")} />
                  </Card>
                </div>)}
              {aktiveView === "selbststarts" && <Selbststarts db={db} akt={akt} />}
              {aktiveView === "einrichtungszugriff" && <Einrichtungszugriff modus="betreiber" db={db} />}
              {aktiveView === "demos" && <Demozugaenge />}
              {aktiveView === "adressen" && (
                <div>
                  <H1 rubrik="Betreiber"
                    sub="Wenn jemand seine Anmeldeadresse ändert, erscheint das hier. So merkst du, wenn ein Zugang den Besitzer wechselt.">
                    Adressänderungen</H1>
                  <Adressaenderungen db={db} />
                </div>)}
              {aktiveView === "rechnungen" && <BetreiberRechnungen db={db} akt={akt} />}
              {aktiveView === "kikosten" && <BetreiberKiKosten db={db} sitz={sitz}
                initialMandantId={kiKostenMandantId} onClearInitialMandant={() => setKiKostenMandantId(null)} />}
              {aktiveView === "rabatte" && <BetreiberRabatte db={db} />}
              {aktiveView === "rechner" && <Mandantenrechner db={db} />}
              {aktiveView === "grosskunden" && <BetreiberGrosskunden />}
            {aktiveView === "pakete" && <Pakete db={db} akt={akt} />}
            {aktiveView === "tarife" && <BetreiberTarife db={db} akt={akt} />}
            {aktiveView === "meldungen" && <BetreiberMeldungen />}
            {aktiveView === "sicherungen" && <BetreiberSicherungen sitz={sitz} />}
            {aktiveView === "datenschutzbetreiber" && <BetreiberDatenschutz sitz={sitz} />}
            {aktiveView === "loeschbuch" && <BetreiberLoeschbuch sitz={sitz} />}
            {aktiveView === "rueckmeldungen" && <BetreiberRueckmeldungen />}
            {aktiveView === "dienstmodelle" && <BetreiberDienstmodelle db={db} sitz={sitz} />}
            {aktiveView === "zweifaktor" && <BetreiberZweifaktor ui={{ H1, Card, CardHead, Btn, Inp, Field }} />}
            </>
          ) : (<>
            {aktiveView === "meine" && <MeineSchichten sitz={sitz} akt={akt} ym={ym} />}
            {aktiveView === "lage" && <Lagebild sitz={sitz} oeffneTag={setTag} akt={akt} istTablet={istTablet} />}
            {aktiveView === "plan" && <Monatsplan sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} akt={akt} schmal={schmal} gehZu={setView} istTablet={istTablet}
              standortId={standortId} setStandortId={setStandortId} entwurf={<EntwurfAnsicht sitz={sitz} ym={ym} kontext={akt.entwurfKontext()} />} />}
            {aktiveView === "einsatz" && <Einsatzplan sitz={sitz} ym={ym} setYm={setYm} akt={akt} oeffnePerson={setPerson} />}
            {aktiveView === "folge" && <Schichtfolge sitz={sitz} akt={akt} istTablet={istTablet} />}
            {aktiveView === "dienste" && <Dienstarten sitz={sitz} akt={akt} />}
            {aktiveView === "antraege" && <AntraegeGeteilt sitz={sitz} akt={akt} />}
            {aktiveView === "personal" && <Personal sitz={sitz} ym={ym} akt={akt} oeffnePerson={setPerson} istTablet={istTablet}
              standortId={standortId} setStandortId={setStandortId} />}
            {/* WP-18: Einladungen — nur mit Rollenvergabe und nicht im Demozugang; der Server prüft erneut. */}
            {/* B3-2: gemeinsame Zugangscodes und Schritte zum persönlichen Zugang — nur die Leitung; der Server prüft erneut. */}
            {aktiveView === "personal" && sitz.person && sitz.person.rolle === "leitung" && !(SP.zugangsdaten() || {}).demo
              && <ZugangsUebergang sitz={sitz} oeffnePerson={setPerson} />}
            {aktiveView === "personal" && darf(sitz, "roles.assign") && !(SP.zugangsdaten() || {}).demo
              && <Einladungen sitz={sitz} />}
            {aktiveView === "personal" && sitz.person && sitz.person.rolle === "leitung" && !(SP.zugangsdaten() || {}).demo
              && <EigenenZugangSperren onAbmelden={akt.abmelden} />}
            {/* Entscheidung 12.12.2026 19:00 Nr. 6: Zugangsliste — dieselbe Sicht wie Einladungen; der Server prüft erneut. */}
            {aktiveView === "personal" && darf(sitz, "roles.assign") && !(SP.zugangsdaten() || {}).demo
              && <Zugangsliste />}
            {aktiveView === "planstand" && <div><H1 rubrik="Planung" right={<MonatsKnopf ym={ym} setYm={setYm} />}
              sub="Jede Änderung nach der Freigabe, im Vergleich zum damaligen Stand.">
              Planstand</H1>
              <Planstand sitz={sitz} ym={ym} akt={akt} /></div>}
            {aktiveView === "quals" && <Qualifikationsmatrix sitz={sitz} akt={akt} />}
            {aktiveView === "kompetenzen" && <Kompetenzen sitz={sitz} akt={akt} />}
            {aktiveView === "untergrenzen" && <Untergrenzen sitz={sitz} akt={akt} ym={ym} />}
            {aktiveView === "lenkzeiten" && <Lenkzeiten sitz={sitz} akt={akt} />}
            {aktiveView === "einarbeitung" && <Einarbeitung sitz={sitz} akt={akt} />}
            {aktiveView === "bereitschaft" && <Bereitschaft sitz={sitz} akt={akt} oeffneTag={setTag} />}
            {aktiveView === "ablauf" && <Ablaufansicht sitz={sitz} akt={akt} gehZu={setView} />}
            {aktiveView === "handbuch" && <Handbuch sitz={sitz} akt={akt} gehZu={setView} />}
            {aktiveView === "offene" && <OffeneSchichten sitz={sitz} akt={akt} gehZu={setView} istTablet={istTablet} />}
            {aktiveView === "einstellungen" && <Einstellungen sitz={sitz} akt={akt} gehZu={setView} />}
            {aktiveView === "einrichtung" && <Einrichtungszugriff modus="kunde" sitz={sitz} />}
            {aktiveView === "hilfe" && <Hilfe sitz={sitz} gehZu={setView} />}
            {aktiveView === "datenschutz" && <div>
              <H1 sub="Aufbewahrungsfristen, Löschlauf und Auskunft nach Artikel 15.">
                Datenschutz</H1>
              <Datenschutz sitz={sitz} akt={akt} /></div>}
            {aktiveView === "rechtliches" && <div>
              <H1 sub="Impressum, Datenschutzerklärung, Geschäftsbedingungen und Auftragsverarbeitung an einem Ort.">
                Rechtliches</H1>
              <Rechtliches flaeche /></div>}
            {aktiveView === "selbstplan" && <Selbstplanung sitz={sitz} akt={akt} gehZu={setView} />}
            {aktiveView === "notrufe" && <Notrufe sitz={sitz} akt={akt} />}
            {aktiveView === "belastung" && <Belastung sitz={sitz} akt={akt} gehZu={setView} />}
            {aktiveView === "sonder" && <Sondereinsaetze sitz={sitz} akt={akt} />}
            {aktiveView === "nachweis" && <Auftraggeberbericht sitz={sitz} akt={akt} />}
            {aktiveView === "uebergabe" && <Schichtuebergabe sitz={sitz} akt={akt} />}
            {aktiveView === "belastbarkeit" && <Belastbarkeit sitz={sitz} akt={akt} oeffneTag={setTag} />}
            {aktiveView === "mitnahme" && <Datenmitnahme sitz={sitz} akt={akt} />}
            {aktiveView === "start" && <RueckmeldungErinnerung sitz={sitz} gehZu={setView} />}
            {aktiveView === "start" && <Prioritaeten sitz={sitz} akt={akt} gehZu={setView} oeffneTag={setTag} />}
            {aktiveView === "zeitachse" && <Zeitachse sitz={sitz} oeffneTag={setTag} akt={akt} />}
            {aktiveView === "aushang" && <SchwarzesBrett sitz={sitz} akt={akt} />}
            {aktiveView === "nachweise" && <Nachweise sitz={sitz} akt={akt} />}
            {aktiveView === "mittel" && <Betriebsmittel sitz={sitz} akt={akt} />}
            {aktiveView === "boerse" && <Tauschboerse sitz={sitz} akt={akt} />}
            {aktiveView === "wuensche" && <Wunschdienste sitz={sitz} akt={akt} />}
            {aktiveView === "verteilung" && <Verteilung sitz={sitz} ym={ym} />}
            {aktiveView === "jahr" && <Jahresansicht sitz={sitz} ym={ym} oeffnePerson={setPerson} />}
            {aktiveView === "buch" && <Dienstbuch sitz={sitz} akt={akt} />}
            {aktiveView === "abrechnung" && <Abrechnungsdaten sitz={sitz} ym={ym} setYm={setYm} akt={akt} />}
            {aktiveView === "pruef" && <Pruefung sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} akt={akt} />}
            {aktiveView === "brauswertung" && <BetriebsratAuswertung sitz={sitz} melde={melde} />}
            {aktiveView === "brmodule" && <BetriebsratModule sitz={sitz} />}
            {aktiveView === "betrieb" && <Betrieb sitz={sitz} akt={akt} />}
            {aktiveView === "module" && <ModulArbeitsplatz sitz={sitz} akt={akt} />}
            {aktiveView === "modulplan" && <ModulPlanung sitz={sitz} akt={akt} />}
          </>)}
          </Suspense>
          </AnsichtFehlerSchutz>
  </>);
  const tabletNavEintraege = istBetreiber
    ? nav.map(([id, label]) => ({ id, label, gruppe: "Betreiberkonsole", kuerzel: label.slice(0, 2).toUpperCase() }))
    : bereiche.flatMap((b) => b.views.map(([id, label]) => ({
      id,
      label,
      gruppe: b.label,
      abzeichen: zaehler[id] > 0 ? zaehler[id] : undefined,
      kuerzel: label.slice(0, 2).toUpperCase(),
    })));
  const aktNavLabel = (nav.find(([id]) => id === aktiveView) || [aktiveView, aktiveView])[1];
  const aktThema = istBetreiber ? betreiberThema : sitz.person.thema;
  const wechselThema = () => {
    const neu = istDunkel() ? "hell" : "dunkel";
    if (istBetreiber) setBetreiberThema(neu);
    else akt.setzeMeineEinstellung("thema", neu);
  };
  const tourBlock = sitz.person && ((sitz.person.tour || {}).offen
    || tourStartet(sitz.person, sitz.person.rolle || "mitarbeiter")) && (
      <TourLeiste sitz={sitz} akt={akt} gehZu={setView} />
    );

  return (<BlattHinweis.Provider value={blattHinweis}>
    <div className={`sw-root c15-hintergrund${dicht ? " dicht" : ""}${fokus ? " fokus" : ""}${breit && leisteZu ? " leiste-zu" : ""}${!istBetreiber && sitz.person.kontrastmodus ? " feldmodus" : ""}`}
      data-tablet-aktiv={istTablet ? "ja" : undefined}>
      {!istTablet && <GlasSchicht ansicht={aktiveView} feldmodus={!istBetreiber && !!sitz.person.kontrastmodus} />}
      <style>{bauStyles()}</style>
      <a href="#inhalt" className="sprung">Zum Inhalt springen</a>
      <TabletNavigation
        shellAktiv={istTablet}
        eigenerHauptbereich
        desktopStart={(<>
    {seiteOffen && <button type="button" tabIndex={-1} className="seiten-abdunkelung nur-schmal"
      aria-label={SEITENLEISTE_SCHLIESSEN} onClick={() => setSeiteOffen(false)} />}
    <aside id={SEITENLEISTE_ID} className={`seitenleiste${seiteOffen ? " offen" : ""}`}
      aria-label="Hauptnavigation">
      <div className="marke">
        {breit && leisteZu ? (
          <Logo size={28} hell dunkel={istDunkel()} />
        ) : (
          <div className="marke-text" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            <MarkenLockup dunkel={istDunkel()} dunkleFlaeche hoehe={28} />
            <div style={{ fontSize: 11.5, color: "var(--sl-schrift-fuss)",
              whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {istBetreiber ? "Betreiberkonsole" : sitz.mandant.name}</div>
          </div>
        )}
      </div>

      {breit ? (
        /* Ab 1025 px: die Bereiche, einmal (die Ansichten des Bereichs stehen in der Unterleiste der Kopfzeile). */
        <div className="snav">
          <Bereichsleiste zu={leisteZu} bereiche={istBetreiber ? [{ id: "betreiber", label: "Betreiberkonsole", views: nav }] : bereiche}
            aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}
            onAnsicht={(id) => { setView(id); setDetail(null); }} />
        </div>
      ) : (
      <nav className="snav" aria-label="Hauptnavigation">
        {istBetreiber
          ? nav.map(([id, label]) => (
            <button key={id} className={`slink${aktiveView === id ? " on" : ""}`}
              aria-current={aktiveView === id ? "page" : undefined}
              onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>
              <Icon n={TABLET_NAV_ICONS[id] || "raster"} size={18} /><span>{label}</span></button>))
          : bereiche.map((b) => (
            <div key={b.id}>
              <div className="sgruppe">{b.label}</div>
              {b.views.map(([id, label]) => {
                const z = zaehler[id];
                return (
                  <button key={id} className={`slink${aktiveView === id ? " on" : ""}`}
                    aria-current={aktiveView === id ? "page" : undefined}
                    onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>
                    <Icon n={TABLET_NAV_ICONS[id] || "raster"} size={18} /><span>{label}</span>
                    {z > 0 && <span className={`zahl${zaehlerWarn[id] ? " warn" : ""}`}>{z}</span>}
                  </button>);
              })}
            </div>))}
      </nav>
      )}

      <div className="sfuss">
        <div className="sfuss-zeile" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 30, height: 30, borderRadius: "var(--v4-r-klein)", flexShrink: 0, display: "flex",
            alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700,
            background: "var(--sl-kuerzel)", color: "var(--sl-schrift)" }}>{r.kurz}</span>
          <div className="sfuss-name" style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12.5, color: "var(--sl-schrift)", whiteSpace: "nowrap",
              overflow: "hidden", textOverflow: "ellipsis" }}>
              {istBetreiber ? "Betreiber" : `${sitz.person.vorname} ${sitz.person.nachname}`}</div>
            <div style={{ fontSize: 11, color: "var(--sl-schrift-klein)" }}>{r.label}</div>
          </div>
          <button onClick={akt.abmelden} title="Abmelden" aria-label="Abmelden"
            style={{ border: "none", background: "transparent", color: "var(--sl-schrift-fuss)",
              cursor: "pointer", padding: 11, margin: -7, display: "flex" }}><Icon n="abmelden" size={18} /></button>
        </div>
      </div>
    </aside>
        </>)}
        desktopKopf={(<>
    <Kopfblock istBetreiber={istBetreiber}
      betrieb={istBetreiber ? "Betreiberkonsole" : sitz.mandant.name}
      bereiche={istBetreiber ? [{ id: "betreiber", label: "Betreiberkonsole", views: nav }] : bereiche}
      aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}
      konto={{
        name: istBetreiber ? "Betreiber" : `${sitz.person.vorname} ${sitz.person.nachname}`,
        kurz: istBetreiber ? "BE" : (((sitz.person.vorname || " ")[0] + (sitz.person.nachname || " ")[0]).toUpperCase().trim() || r.kurz),
        rolle: r.label }}
      ungelesen={ungelesen}
      breit={breit} leisteZu={leisteZu}
      dicht={dicht} fokus={fokus} onFokus={setFokus}
      onDicht={(an) => { setDicht(an); if (!istBetreiber) akt.setzeMeineEinstellung("dichte", an ? "kompakt" : "komfortabel"); }}
      feldmodus={!istBetreiber && !!sitz.person.kontrastmodus}
      onFeldmodus={istBetreiber ? undefined : (an) => akt.setzeKontrastmodus(an)}
      thema={istBetreiber ? betreiberThema : sitz.person.thema}
      onThema={istBetreiber ? setBetreiberThema : (v) => akt.setzeMeineEinstellung("thema", v)}
      onAnsicht={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}
      onSuche={() => setKmd(true)} onZurueck={akt.zurueck} onPostfach={() => setPostfach(true)}
      onDrawer={breit ? leisteUmschalten : () => setSeiteOffen(!seiteOffen)} drawerOffen={breit ? !leisteZu : seiteOffen}
      onAbmelden={akt.abmelden}
      telefonansicht={nurMitarbeiter && rechnerAnsicht ? () => setRechnerAnsicht(false) : null} />

    {fokus && (
      <div style={{ padding: "10px 24px", background: C.accentLight,
        borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ fontSize: 13, color: C.accent }}>Fokusmodus — Navigation ausgeblendet</span>
        <Btn size="sm" onClick={() => setFokus(false)}>Fokus beenden</Btn>
      </div>)}
        </>)}
        nachMain={tourBlock}
        eintraege={tabletNavEintraege}
        aktivId={aktiveView}
        onAuswahl={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}
        titel={aktNavLabel}
        marke={istBetreiber ? "Betreiberkonsole" : sitz.mandant.name}
        ariaLabel="Hauptnavigation"
        glasIntensitaet={tabletGlas}
        onGlasIntensitaetChange={setTabletGlas}
        kopfAktionen={(
          <>
            <button type="button" className="tc-kopf-knopf" onClick={() => setKmd(true)} aria-label="Suchen" title="Suchen (Strg+K)">
              <Icon n="suche" size={18} />
            </button>
            {!istBetreiber && (
              <button type="button" className="tc-kopf-knopf" onClick={() => setPostfach(true)}
                aria-label={`Mitteilungen${ungelesen > 0 ? `, ${ungelesen} ungelesen` : ""}`} title="Mitteilungen"
                style={{ position: "relative" }}>
                <Icon n="brief" size={18} />
                {ungelesen > 0 && <span className="tc-nav-abzeichen" aria-hidden="true" style={{ position: "absolute", top: 4, right: 4, minWidth: 16, height: 16, padding: "0 4px", fontSize: 10 }}>{ungelesen}</span>}
              </button>
            )}
            <button type="button" className="tc-kopf-knopf" onClick={wechselThema}
              aria-label={aktThema === "dunkel" || istDunkel() ? "Helles Thema" : "Dunkles Thema"}
              title={aktThema === "dunkel" || istDunkel() ? "Helles Thema" : "Dunkles Thema"}>
              <Icon n={istDunkel() ? "sonne" : "mond"} size={18} />
            </button>
            <button type="button" className="tc-kopf-knopf" onClick={akt.abmelden} aria-label="Abmelden" title="Abmelden">
              <Icon n="abmelden" size={18} />
            </button>
          </>
        )}
        fuss={(
          <div style={{ fontSize: 12, color: "var(--tc-dim)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {istBetreiber ? "Betreiber" : `${sitz.person.vorname} ${sitz.person.nachname}`}
            </span>
            <span style={{ fontWeight: 600 }}>{r.kurz}</span>
          </div>
        )}
      >
        <main className="bereich" id="inhalt" tabIndex={-1}
          data-ansicht={aktiveView}
          aria-label={`Ansicht ${aktNavLabel}`}>
          {!istBetreiber && SP.zugangsdaten()?.demo !== true && <Testablauf mandant={sitz.mandant} darfEinrichten={darf(sitz, "org.edit")} />}
          {!istBetreiber && !SP.zugangsdaten()?.demo && <Wartungshinweis key={JSON.stringify([sitz.mandant?.id, sitz.person?.id, sitz.person?.rolle])} />}
          <Offlineleiste lage={offline} m={sitz.mandant} ym={ym} />
          {nichtGespeichertLeiste}
          {hauptInhalt}
        </main>
      </TabletNavigation>

      <AnsichtFehlerSchutz kompakt resetKey={`${tag || ""}:${imp ? 1 : 0}:${assist ? 1 : 0}`}>
      <Suspense fallback={<AnsichtLadehinweis kompakt />}>
        {tag && !istBetreiber && <Tagesdetail sitz={sitz} datum={tag} onClose={() => setTag(null)} akt={akt} />}
        {imp && !istBetreiber && <Import sitz={sitz} akt={akt} onClose={() => setImp(false)} />}
        {assist && !istBetreiber && <Assistent sitz={sitz} ym={ym} akt={akt} gehZu={setView} onClose={() => setAssist(false)} />}
      </Suspense>
      </AnsichtFehlerSchutz>
      {!istBetreiber && <Kommandoleiste sitz={sitz} nav={nav} akt={akt} offen={kmd}
        onClose={() => setKmd(false)} gehZu={(v) => { setView(v); setDetail(null); }}
        oeffneTag={setTag} oeffnePerson={setPerson} />}
      <AnsichtFehlerSchutz kompakt resetKey={`${wunschDlg || ""}:${notizDlg ? notizDlg.k : ""}:${mehrfach ? 1 : 0}:${einf ? 1 : 0}`}>
      <Suspense fallback={<AnsichtLadehinweis kompakt />}>
        {wunschDlg && !istBetreiber && <Wunschdienste sitz={sitz} akt={akt} personId={wunschDlg}
          onClose={() => setWunschDlg(null)} />}
        {notizDlg && !istBetreiber && <Notizen sitz={sitz} akt={akt} schluessel={notizDlg.k}
          titel={notizDlg.t} onClose={() => setNotizDlg(null)} />}
        {mehrfach && !istBetreiber && <Mehrfach sitz={sitz} akt={akt} onClose={() => setMehrfach(false)} />}
        {(einf || (!istBetreiber && sitz.person.einfuehrung && !sitz.person.einfuehrung.erledigt)) && !istBetreiber && (
          <Einfuehrung sitz={sitz} akt={akt} gehZu={setView} onClose={() => setEinf(false)} />)}
      </Suspense>
      </AnsichtFehlerSchutz>
      {verfDlg && !istBetreiber && <Verfuegbarkeit sitz={sitz} akt={akt} personId={verfDlg} onClose={() => setVerfDlg(null)} />}
      <AnsichtFehlerSchutz kompakt resetKey={`${nwDlg ? nwDlg.pid : ""}:${wizard ? 1 : 0}:${schnell ? 1 : 0}:${eskal ? 1 : 0}:${ausgl || ""}:${krank ? krank.pid : ""}:${postfach ? 1 : 0}`}>
      <Suspense fallback={<AnsichtLadehinweis kompakt />}>
        {nwDlg && !istBetreiber && <NachweisPflege sitz={sitz} akt={akt} personId={nwDlg.pid} qualId={nwDlg.qid}
          onClose={() => setNwDlg(null)} />}
        {wizard && !istBetreiber && <Assistent2 sitz={sitz} akt={akt} onClose={() => setWizard(false)} />}
        {schnell && !istBetreiber && <Schnellbesetzung sitz={sitz} datum={schnell.datum} dienstId={schnell.dienstId}
          akt={akt} onClose={() => setSchnell(null)} />}
        {eskal && !istBetreiber && <Eskalation sitz={sitz} datum={eskal.datum} dienstId={eskal.dienstId} akt={akt} onClose={() => setEskal(null)} />}
        {ausgl && !istBetreiber && <AusgleichPlanen sitz={sitz} personId={ausgl} akt={akt} onClose={() => setAusgl(null)} />}
        {krank && !istBetreiber && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} von={krank.von} bis={krank.bis} onClose={() => setKrank(null)} />}
        {postfach && !istBetreiber && <Nachrichten sitz={sitz} akt={akt} onClose={() => { akt.alleGelesen(); setPostfach(false); }} />}
      </Suspense>
      </AnsichtFehlerSchutz>
      {person && !istBetreiber && <Personalakte key={person} sitz={sitz} personId={person} ym={ym} onClose={() => setPerson(null)} akt={akt} />}
      {/* Der Warndialog steht zuletzt: Er öffnet sich aus anderen Blättern
          heraus (Krankmeldung, Personalakte) und muss über ihnen liegen. */}
      {warnung && !istBetreiber && <Warndialog sitz={sitz} vorgang={warnung} onClose={() => setWarnung(null)} />}
      {!istBetreiber && <Einteilungsfragen fragen={einteilungsfragen} setFragen={setEinteilungsfragen}
        m={sitz.mandant} akt={akt} />}
      {!istBetreiber && <RuheWarnung warnungen={ruheWarnungen} onClose={() => setRuheWarnungen([])} />}

      <Sheet open={!!ausgabe} onClose={() => setAusgabe(null)} titel={ausgabe ? ausgabe.titel : ""} width={740}>
        {/* W153: Ein Hinweis (z. B. Löschlauf „Nicht ausführbar“) ist Lesetext, keine Datei zum Kopieren — ohne Feld, ohne Knopf. */}
        {ausgabe && ausgabe.hinweis && String(ausgabe.inhalt).split("\n\n").map((absatz, i) => <p key={i}>{absatz}</p>)}
        {ausgabe && !ausgabe.hinweis && (<>
          <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14, lineHeight: 1.5 }}>
            In dieser Umgebung lässt sich keine Datei speichern. Inhalt markieren und kopieren.</div>
          <textarea readOnly value={ausgabe.inhalt} onFocus={(e) => e.target.select()} className="inp"
            style={{ height: 340, fontFamily: "ui-monospace, monospace", fontSize: 12 }} /></>)}
        {ausgabe && ausgabe.begleit && <textarea readOnly rows={8} value={ausgabe.begleit} aria-label="Begleitdatei: nicht geprüfte Ist-Zeiten" onFocus={(e) => e.target.select()} className="inp" />}
      </Sheet>

      {!istTablet && tabs.length > 0 && (
        <nav className="tabbar" aria-label="Schnellnavigation">
          {tabs.map(([id, label, glyph]) => (
            <button key={id} className={aktiveView === id ? "on" : ""}
              aria-current={aktiveView === id ? "page" : undefined} onClick={() => { setView(id); setDetail(null); }}>
              <Icon n={glyph} size={20} />{label}</button>))}
          {!istBetreiber && <button onClick={() => setPostfach(true)}>
            <span className="glyph" style={{ position: "relative", display: "flex" }}><Icon n="brief" size={20} />
              {ungelesen > 0 && <span style={{ position: "absolute", top: -4, right: -8, minWidth: 15, height: 15,
                borderRadius: "var(--v4-r-pille)", background: C.danger, color: "var(--v4-auf-akzent, var(--c-auf-akzent))", fontSize: 9.5, fontWeight: 700,
                display: "flex", alignItems: "center", justifyContent: "center", padding: "0 3px" }}>{ungelesen}<span className="nurLeser"> ungelesen, </span></span>}
            </span>Post</button>}
          {!istBetreiber && sitz.person.rolle !== "betriebsrat" && <button onClick={() => akt.oeffneKrankmeldung(sitz.person.id)}>
            <span className="glyph" style={{ color: C.danger, display: "flex" }}><Icon n="krank" size={20} /></span>Krank</button>}
        </nav>)}

      {konfliktBlock}

      {teilLage && teilFenster && (
        <Teilkonfliktfenster key={`${teilLage.phase}:${(teilLage.konflikte || []).map((f) => f.id).join(",")}`}
          zustand={teilLage} m={sitz && sitz.mandant}
          onSpaeter={() => setTeilFenster(false)}
          onEntscheiden={(wahl) => {
            /* Je Frage „fremd" oder „meins" — kein Übernehmen im Ganzen. speicher.js sendet danach selbst. */
            const neu = SP.teilEntscheidungAnwenden(wahl);
            if (!neu) { melde("Bitte zu jeder Angabe eine Fassung wählen."); return; }
            teilLokalUebernehmen(neu);
            setTeilFenster(false);
            setTeilLage(null);
            melde("Entschieden — wird gespeichert.");
          }}
          onSichern={() => teilSichern(melde)}
          onNeuLaden={() => {
            /* Review #348 M1: erst nach ausdrücklichem Klick (nach der Sicherung als Datei). Bis hierher fragt
               beforeunload weiter nach; jetzt nicht mehr — die Person hat sich entschieden. */
            SP.teilwegVerwerfen();
            window.location.reload();
          }} />)}

      {fachFrage && sitz && sitz.mandant && (
        <Bestaetigungsfrage lage={fachFrage} m={sitz.mandant} rolle={krankRolle(sitz)}
          onSchliessen={() => { setFachFrage(null); melde("Nicht gespeichert — die Änderung braucht eine Bestätigung."); }}
          onBestaetigen={(gelesen, gesammelt, begruendung) => {
            /* Die Einträge kommen ins Bestätigungsprotokoll; die Änderung des
               Bestands löst den nächsten Speichervorgang aus — mit Bestätigung. */
            if (gesammelt) {
              /* Sammelbestätigung (Review B1): je Regel, Einheit und Zeitraum; Wer,
                 Zeit und die Zahl der gedeckten Einteilungen setzt der Server. */
              const sammel = (fachFrage.sammelVorschlag || []).map((g) => ({ id: uid("bs"), art: "sammel", regel: g.regel,
                einheitId: g.einheitId, von: g.von, bis: g.bis, aktion: "speichern", gelesen }));
              setDb((alt) => ({ ...alt, mandanten: alt.mandanten.map((mm) => (mm.id === sitz.mandant.id
                ? { ...mm, bestaetigungen: [...sammel, ...(mm.bestaetigungen || [])] } : mm)) }));
              setFachFrage(null);
              return;
            }
            const wer = { personId: sitz.person.id, name: `${sitz.person.vorname} ${sitz.person.nachname}`, rolle: sitz.person.rolle };
            const best = { eintraege: fachFrage.fachbefunde.map((f) => ({ personId: f.personId, datum: f.datum, dienstId: f.dienstId,
              befunde: f.befunde })), gelesen, grundArt: begruendung ? "sonstiges" : null, grundText: begruendung };
            setDb((alt) => ({ ...alt, mandanten: alt.mandanten.map((mm) => (mm.id === sitz.mandant.id
              ? bestaetigungVermerken(mm, best, wer, "speichern") : mm)) }));
            setFachFrage(null);
          }} />)}

      {/* W196 (F31 b): je vergangener Zelle ein Pflicht-Grund (bestehende Bausteine); kein Konfliktfenster. Abgeschlossener Monat: nur die Meldung. */}
      {nachtragFrage && (
        <Fenster titel="Plan-Nachtrag" onClose={() => { setNachtragFrage(null); setNichtGespeichert(SP.ausstehend()); }}>
          <div style={{ padding: "12px 24px 24px" }}>
            <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 12px" }}>{nachtragFrage.text}</p>
            {nachtragFrage.zellen.map((z) => {
              const [pid, tag] = z.split("|");
              const pp = sitz && sitz.mandant ? sitz.mandant.personen.find((x) => x.id === pid) : null;
              return (<Field key={z} label={`Grund: ${pp ? `${pp.vorname} ${pp.nachname}` : "Person"}, ${tag.split("-").reverse().join(".")}`}>
                <textarea className="inp" rows={2} required maxLength={NACHTRAG_GRUND_MAX} value={(nachtragFrage.gruende || {})[z] || ""}
                  onChange={(e) => { const v = e.target.value; setNachtragFrage((f) => (f ? { ...f, gruende: { ...(f.gruende || {}), [z]: v } } : f)); }} />
              </Field>);
            })}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Btn onClick={() => { setNachtragFrage(null); setNichtGespeichert(SP.ausstehend()); }}>{nachtragFrage.zellen.length ? "Abbrechen" : "Schließen"}</Btn>
              {nachtragFrage.zellen.length > 0 && (
                <Btn kind="primary" disabled={nachtragFrage.zellen.some((z) => !String((nachtragFrage.gruende || {})[z] || "").trim())}
                  onClick={() => { const g = nachtragFrage.gruende || {}; setNachtragFrage(null);
                    SP.nachtragSenden(g).then(
                      (r) => { if (r && r.ok) melde("Gespeichert — mit Plan-Nachtrag."); },
                      (e) => melde(`Speichern fehlgeschlagen: ${String((e && e.message) || e)}`),
                    ); }}>Mit Grund speichern</Btn>)}
            </div>
          </div>
        </Fenster>)}
      {/* W196 Ende */}

      <RueckfrageHost />

      {/* Die Live-Region steht immer im Dokument (wie in der Telefonschale): eine erst mit dem Text entstehende wird oft überhört. */}
      <div role="status" aria-live="polite">{hinweis && (
        <div className="toast">
          <span style={{ flex: 1 }}>{hinweis}</span>
          {angebot && verlauf.current[0] === angebot && (<>
            <button onClick={() => { akt.zurueck(); setHinweis(null); }}>Rückgängig</button>
            <span className="toast-uhr"><i /></span>
          </>)}
        </div>)}</div>
    </div></BlattHinweis.Provider>);
}

/** Öffentlicher Einstieg — der Fehlerauffang liegt über allem. */
export default function App() {
  return (
    <Fehlerauffang>
      <ZiehAnbieter>
      <style>{bauStyles()}</style>
        <AppInnen />
        <ZiehHinweis />
      </ZiehAnbieter>
    </Fehlerauffang>);
}

/* Für die Render-Prüfung (pruefungen/oberflaeche-render.test.js): die
   Ansichten aus F1/F2 und die Konstruktoren, mit denen die Oberfläche selbst
   Betriebe und Personen anlegt — damit die Prüfung echte Komponenten mit
   echten Daten rendert statt den Quelltext zu durchsuchen. */
export { SicherungenVerwalten, bauStyles, AnsichtLadehinweis };
export { BestaetigungsText } from "./ansichten/bestaetigungstext.jsx";
export { verknuepfungFuer, Monatsabschluss, Stempeluhr, MStempel, KorrekturKarte, KorrekturAntraege, KorrekturOffene, ZeitFormular, korrekturMeldung, Einstellungen, hindernisBefunde, hindernisse, schutzSperre, MeineSchichten, Personalakte, MHeute, Tagesstart, Prioritaeten, leererMandant, zugangsPerson, urlaubshinweiseAnlegen,
  istStunden, stundenkonto, zuschlagStunden, zuschlagWert, datevSaetze, datevCSV, lohnausgabeText, Abrechnungsdaten, StempelBefunde, UngeplantHinweis,
  PlanFreigabeSchalter, tagesaufgaben, personTag, Einsatzorte, Standorte, GeoSchalter, OfflineSchalter, abmeldenMitHinweis, Betrieb,
  demobestand, sollStunden, ausgleichPruefen, offeneErfassung, datenauskunft, nachtJahr,
  /* WP-16, Nachtrag dritter Review: Abgleich der Rechenkonstanten mit dem Server, Exportstand, Dateiname, Hinweise. */
  ABW, lohnexportStand, lohnausgabeDateiname, freezeZeilen,
  /* WP-16, Nachtrag vierter Review: Rückfrage mit Vormonaten, Kategorien der Überstimmung, Lohnart des Kontostands. */
  lohnexportRueckfrage, VORMONAT_KATEGORIEN, mehrarbeitNr };
