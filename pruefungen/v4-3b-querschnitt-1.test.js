/* ==========================================================================
   V4-3b (zwölfter Schnitt, Teil 1) — Zeile Querschnitt/Bausteine: Form-Literale auf Radiusstufen

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung.
   Zuordnung wie Plan bis Branchenmodule (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die
   nächste (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Teilung: Die Zeile hat laut Inventar 33 Dateien (24 sichtbar) mit 42 Form-Literalen (40 Radien, 2 Schatten) in
   12 Dateien und 10 Farbliteralen. Das ist zu groß für einen Schnitt. Teil 1 = die vier Dateien mit den meisten
   Form-Literalen (App.jsx 10, ui/diagramme.jsx 7, gestalt/bausteine.jsx 5, ui/farbwahl.jsx 4; zusammen 26 Literale,
   davon 24 Radien), jede Datei ganz. Teil 2 = die übrigen acht Dateien mit 16 Radien (TEIL2 unten); geprüft in
   v4-3b-querschnitt-2.test.js. Seit Teil 2 prüft dieser Test Messung und Rückrechnung nur noch für die Dateien ohne
   Teil 2 (die Werte der Zeile nach Teil 1 stehen im Kommentar der Messung).
   Der globale Stil (CSS in App.jsx und gestalt/stil.js) gehört nicht dazu (V4-3d).

   Ergebnis Teil 1: 18 Radien auf Stufen, 6 Radien und 2 Schatten bleiben als begründete Ausnahme (Kapsel-Effekt bzw.
   Schatten außerhalb des Auftrags), alle 6 Farbliterale der vier Dateien bleiben (kein Token mit nicht schlechterem
   Kontrast hell und dunkel, gemessen unten; Druckstil global).

   Beleg „nichts außer Radius“: Rückrechnung je Datei (alle 33 der Zeile, auch Teil 2) — der heutige Quelltext, mit
   den alten Werten aus der festen Tabelle zurückgesetzt, ergibt byte-gleich den Basis-Quelltext (SHA-256 aus der
   Fixture, ohne Git). Dazu ein Attributwächter (Feld- und ARIA-Attribute in Reihenfolge, Prüfsumme auf der Basis
   gemessen). Grenze des Attributwächters (Hinweise aus #460/#463/#465): Er erfasst Boolean- und Spread-Attribute,
   Stilschlüssel, className und onClick nicht; das deckt die Rückrechnung (byte-gleich) ab.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { ohneSchriftNachtrag } from "./v4-schrift-nachtrag.js";   // V4-Tokens Version 2: Instrument Sans (Kommentar dort)
import { ohneW13BetreiberSitz } from "./w13-betreiber-sitz-nachtrag.mjs";   // Wave 13B (P1): App.jsx +11 Z. Betreiber-sitz zweifaktor/Sperrflags
import { ohneW12MobileA11y } from "./w12-mobile-a11y-nachtrag.mjs";   // W12-FIX-MOBILE-A11Y: stil.js +11 Z. (Tour-Checkbox 18 px, Label >= 44 px)
import { ohneS2423A11y } from "./s24-23-a11y-nachtrag.mjs";   // S24-23: Fokus-Trap Schnellsuche/Sheet (Kommentar dort)
import { describe, it, expect } from "vitest";
import { ohneCodexW2W3 } from "./codex-w2w3-nachtrag.mjs";   // Codex W2/G/W3-Integration, Kommentar dort
import { ohneCodexIntegration } from "./codex-integration-nachtrag.mjs";   // Codex-Integration App #214, Kommentar dort
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
import { zeilenDeltaMeldung } from "./v4-querschnitt-diagnose.mjs";
import { LinienDiagramm, BalkenDiagramm, AbweichungsDiagramm, Schritte, ModellVorschau } from "../src/ui/diagramme.jsx";
import { Sparkline, Bogen } from "../src/gestalt/bausteine.jsx";
import { Farbwahl, Farbpunkt } from "../src/ui/farbwahl.jsx";
import { PALETTE } from "../src/lib/fachlogik.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { V4_RADIEN, v4AlsAltePalette } from "../src/v4/tokens.js";
import { regelStufe, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, fixtureBefunde, sha256, SCHNITTE, ansichtVon }
  from "./v4-radiusstufen.mjs";
import { DATEIEN_W107 } from "./w107-nachtrag.mjs";   // W107: Zuordnung nach dem ersten Navigationsweg
/* W3 (2026-12-03): App-Rahmen nach der Designreferenz — Stellen in App.jsx, gestalt/rahmen.jsx, gestalt/icons.jsx. */
import { ohneRahmenNachtrag } from "./v4-rahmen-nachtrag.mjs";
import { ohneCrystalSchale } from "./crystal-schale-nachtrag.mjs";   // Crystal 1.5 Schale (16.12.): Seitenleiste einklappbar, Kommentar dort
import { ohneW8Nachtrag } from "./w8-nachtrag.mjs";   // W8 Designumsetzung (02 Handbuch), getrennt von W3
import { ohneW11aNachtrag } from "./w11a-nachtrag.mjs";   // W11-A: Handbuch-Suche/Fortschritt/Tastaturzugänglichkeit
import { ohneW35Scroll } from "./w35-nachtrag.mjs";   // W35 (D15, 2.4.11): Scrollbereich, Kommentar dort
import { ohnePerf1212 } from "./perf-1212-nachtrag.mjs";   // Themenwechsel „Prüfung“: Übergänge und Befundzeilen, Kommentar dort
import { ohneW110Kopfband } from "./w110-nachtrag.mjs";   // W110 Kopfband (Koordinator 04.12.): gestalt/stil.js +12 Zeilen, Kommentar dort
import { ohneW203Vertretung } from "./w203-nachtrag.mjs";   // W203 (A-6): App.jsx Navigation nach der Vertretung, +2 Zeilen, Kommentar dort
import { ohneDemoTestablauf } from "./demo-testablauf-nachtrag.mjs";   // Demo: Testablauf-Leiste nicht anzeigen, +1 Zeile App.jsx, Kommentar dort
import { ohneBrGeltung } from "./br-geltung-nachtrag.mjs";   // F32: App.jsx Hinweisband Betriebsrat-Geltung, +2 Zeilen, Kommentar dort
import { ohneHilfeRegel } from "./hilfe-regel-nachtrag.mjs";   // 18.12. (B3): regelbasierte Hilfe, Einbindung zeilengleich, Kommentar dort
import { ohneKontaktEingang } from "./kontakt-eingang-nachtrag.mjs";   // 18.12. (B2): Eingang des Kontaktformulars in Rückmeldungen, Einbindung zeilengleich, Kommentar dort
import { ohneDemoRegistrierung } from "./demo-registrierung-nachtrag.mjs";   // 18.12. (B1): Demo-Registrierung, Einbindungen zeilengleich, Kommentar dort
import { ohneW153Hinweis } from "./w153-nachtrag.mjs";   // W153: App.jsx Ausgabefenster als Lesetext für Hinweise, +2 Zeilen, Kommentar dort
import { ohneW196Nachtrag } from "./w196-nachtrag.mjs";
import { ohneW70Nachtrag } from "./w70-nachtrag.mjs";   // W70: App.jsx Clipboard-Rejection, aria-current, nachtragSenden-Catch (+8 Zeilen)
import { ohneP2027W1Start } from "./p2027-w1-start-nachtrag.mjs";   // P2027-Phase-3: App.jsx verzögerter Prüfzähler >250 MA (+18 Zeilen)
import { ohneCrystal15R8R1 } from "./crystal15-r8-r1-nachtrag.mjs";   // Crystal-R8 R1: W12/R2 A11y-/320px-/Formen-Änderungen
import { ohneCrystal15Marke } from "./crystal15-marke-nachtrag.mjs";   // CR15-B: Crystal-1.5-Marke (public/marke/*.svg)
import { ohneCr12LegacyCss } from "./cr12-legacy-css-nachtrag.mjs";   // CR-12-APP-FIX: App.jsx, farbwahl.jsx, gestalt/stil.js
import { ohneFcColormixRest } from "./fc-colormix-rest-nachtrag.mjs";   // FC-P2-COLORMIX-REST: @supports-Wächter für color-mix() in gestalt/stil.js
import { ohneFb71011 } from "./fb710-11-nachtrag.mjs";   // FC-P2-FB710-11: tabbar A11y, main-Label, BR-Kommentar k=5
import { ohneWCrystalB } from "./w-crystal-b-nachtrag.mjs";   // W-CRYSTAL-B: CR12-122/115, FB7-09/14/15
import { ohneWCrystalA } from "./w-crystal-a-nachtrag.mjs";   // W-CRYSTAL-A: Kopierdialog, RueckfrageHost, sys-theme-sync-webgl
import { ohneTablet } from "./tablet-nachtrag.mjs";
import { ohneSurgeW46App } from "./surge-w46-app-nachtrag.mjs";   // ag/tablet-gesamt-v1: TabletNavigation-Einhängung in src/App.jsx
import { ohnePr927App } from "./pr927-app-nachtrag.mjs";   // PR #927: W-B20 zweifaktor + W-B11 Personalakte key={person} in src/App.jsx + DEF-B-03 in src/gestalt/rahmen.jsx
import { ohnePr953DemoSitz } from "./pr953-demo-sitz-nachtrag.mjs";   // PR #953: demo-Durchreichung in sitz (src/App.jsx, 0 Zeilen)
import { ohneW13BrSitz } from "./w13-br-sitz-nachtrag.mjs";   // W13 / PR #1091: einheit-Durchreichung in sitz (src/App.jsx, 0 Zeilen)
import { ohneW1111App } from "./w1111-app-nachtrag.mjs";   // W11-11 (PR #1068): Standort-Auswahl je Einheit + aria-disabled an festen Rechten
import { ohneW4VisPolish } from "./w4-vis-polish-nachtrag.mjs";   // W4-VIS-POLISH (B3-F04/B3-F10)
import { ohneB01Pb3605App, B01_APP_ZEILEN } from "./b01-pb36-05-app-nachtrag.mjs";   // W-B01 (PB-36-05): merkmal-Selektor Qualifikationen
import { ohneCrystalIconsLandscape } from "./crystal-icons-landscape-nachtrag.mjs";   // Tabler Icon-System & Landscape-Fix
import { ohneC16W03 } from "./c16-w03-telefonschale-nachtrag.mjs";   // Crystal 1.6 W-C03/D-06/D-07
import { ohneW2910D06 } from "./w29-10-d06-nachtrag.mjs";   // W29-10 / D-06: zugang={SP.zugangsdaten()} in App.jsx
import { ohneWave8ThemeColor } from "./wave8-theme-color-nachtrag.mjs";   // Wave-8 (ID 77): theme-color-Parität in App.jsx (-1 Z.)
import { ohneP0aReifeNachtrag } from "./p0a-reife-nachtrag.mjs";   // P0-A: Anker + gehZu in App.jsx
import { ohneW209 } from "./w209-nachtrag.mjs";
import { ohneW214 } from "./w214-nachtrag.mjs";
import { ohneAbwesenheitEinteilungen } from "./abwesenheit-einteilungen-nachtrag.mjs";   // App.jsx Rückfrage vor Abwesenheit, +4 Zeilen, Kommentar dort
import { ohneKleinkram1213 } from "./kleinkram-1213-nachtrag.mjs";   // 13.12.: kleine Befunde, Kommentar dort
import { ohneMeldungen1213 } from "./meldungen-1213-nachtrag.mjs";   // 13.12.: Ansicht Meldungen
import { ohneRueckmeldungen } from "./rueckmeldung-106-nachtrag.mjs";   // 13.12.: Rückmeldungen eingehängt, Kommentar dort
import { ohneIstZeiten1214 } from "./ist-zeiten-1214-nachtrag.mjs";   // 14.12.: Bezeichnungen der Ist-Zeit (App.jsx), Zeilenzahl gleich
import { ohneStempelhinweis } from "./stempelhinweis-1213-nachtrag.mjs";   // 13.12.: Stempelhinweis auf jeder Ansicht, Kommentar dort
import { ohneLuecken1212 } from "./luecken-1212-nachtrag.mjs";   // 12.12.: kleine Lücken aus den Browserdurchgängen, Kommentar dort
import { ohneTextabstand1213 } from "./textabstand-1213-nachtrag.mjs";   // WCAG 1.4.12: Klasse an der Diagrammachse
import { ohneHoechst1212 } from "./hoechst-1212-nachtrag.mjs";   // 12.12.: Höchstzahl mit Begründung, vergangene Tauschgesuche
import { ohneTelefon1213 } from "./telefon-1213-nachtrag.mjs";   // 13.12.: veralteter Stand, Verfügbarkeit am Telefon
import { ohneProtokollrolle1213 } from "./protokollrolle-1213-nachtrag.mjs";   // 13.12.: Rolle im Bestätigungsprotokoll (App.jsx wer())
import { ohneLesefenster1213 } from "./lesefenster-1213-nachtrag.mjs";   // 13.12.: Lesefenster, Ladezustand im Ladegerüst (+2 Zeilen App.jsx)
import { ohneTausch1212 } from "./tausch-1212-nachtrag.mjs";   // 12.12.: Tauschbörse am Telefon, Zähler offene Schichten, „ohne Uhrzeit“
import { ohneMeldung1213 } from "./meldung-1213-nachtrag.mjs";   // Meldung und Einrichtung (Kommentar dort)
import { ohneVerwerfen1212 } from "./verwerfen-1212-nachtrag.mjs";   // Rückfrage „Eingaben verwerfen?“ (Kommentar dort)
import { ohneBedienbarkeit } from "./bedienbarkeit-nachtrag.mjs";   // Fokusrückgabe an ersetzte Auslöser (17.12., Kommentar dort)
import { ohneW30W13MobilA11y } from "./w30-w13-mobil-a11y-nachtrag.mjs";   // W30-W13 (FB7-20): ersatzFokus Hauptbereich-Rückfall
import { ohneW42SheetA11y } from "./w42-sheet-a11y-nachtrag.mjs";   // W42-SHEET-INERT-A11Y: Hintergrund-Inerting in ui/leisten.jsx, Kommentar dort
import { ohneW2706Nachtrag } from "./w27-06-nachtrag.mjs";   // W27-06: optionale Prop schliessLabel am Sheet (ui/leisten.jsx), Kommentar dort
import { ohneFb703Dialogfokus } from "./fb703-dialogfokus-nachtrag.mjs";   // FB7-03 (20.12.): hintergrundInertSetzen in ui/dialogfokus.js
import { ohneFb704Inert } from "./fb704-inert-nachtrag.mjs";   // FB7-04 (20.12.): hintergrundInertSetzen in kommandoleiste.jsx
import { ohneTelefonFreigabe } from "./telefon-freigabe-nachtrag.mjs";   // WP-21 Teil 6: Stilblock in ui/geraete.js (17.12., Kommentar dort)
import { ohneLesbarkeit } from "./lesbarkeit-nachtrag.mjs";   // Datenfarben als Schrift, Ziehbegleiter, Lage „nachtrag“ (17.12., Kommentar dort)
import { ohneFokus1212 } from "./fokus-1212-nachtrag.mjs";   // Fokusführung der Dialoge (Kommentar dort)
import { ohneRuheWarnung } from "./ruhewarn-nachtrag.mjs";   // App.jsx Ruhezeit-Warnung beim geteilten Dienst, +5 Zeilen, Kommentar dort
import { ohneKonflikt409 } from "./konflikt409-nachtrag.mjs";   // App.jsx: Übernahme nach Konflikt, Zeilenzahl gleich
import { ohneGroesse1213 } from "./groesse-1213-nachtrag.mjs";   // WP-48 Größenwarnung: App.jsx +2 Zeilen, Kommentar dort
import { ohneUngeprueftKennzeichnung } from "./ist-ungeprueft-nachtrag.mjs";   // 14.12.: Begleitdatei im Ausgabefenster (App.jsx +1 Zeile), zuerst zurückgerechnet
import { ohneDemo34 } from "./demo34-nachtrag.mjs";   // App.jsx „Demo-Bestand anlegen“ mit § 34a-Testnachweisen, Zeilenzahl gleich
import { ohneEinrichtung1213 } from "./einrichtung1213-nachtrag.mjs";
import { ohneAnwT031 } from "./anw-t03-1-nachtrag.mjs";   // ANW-T03-1: Absage im Blatt (App.jsx, ui/leisten.jsx), Kommentar dort
import { ohneW197Nachtrag } from "./w197-nachtrag.mjs";   // W197 B4: tourleiste.jsx ohne Selbststart ohne Personenbezug, +2 Zeilen, Kommentar dort   // W196 (F31 b): App.jsx Grundfeld für den Plan-Nachtrag, +29 Zeilen, Kommentar dort
import { ohneW20Nachtrag } from "./w20-nachtrag.mjs";   // W20: tourleiste.jsx (D2-02) + gestalt/bausteine.jsx (D2-04)
import { ohneW61Uebergang } from "./w61-nachtrag.mjs";   // W61 B3-2 (Betreiberentscheidung 04.12. Nr. 4): App.jsx +4 Zeilen, Kommentar dort

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => ohneW13BetreiberSitz(d, ohneCodexIntegration(d, ohneCodexW2W3(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n"))));

/** WP-I16: Ausnahmeliste „neu seit der Basis, ohne Literale“: Dateien, die es auf der Basis nicht gab und deshalb nicht in der
 *  (historischen, unveränderten) Fixture stehen. Genau eine Datei, 0 Form-/Farbliterale (Test unten prüft beides). */
/* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die zehn Dateien dieser Liste und schichtmodelle.jsx stehen jetzt in ihren Zeilen und werden dort
   streng geprüft (befundeNeuW107); die Liste ist leer, die Prüfung unten stellt sicher, dass keine der elf hier bleibt. */
const NEU_SEIT_BASIS = Object.freeze(["src/ansichten/AltplanUploadPanel.jsx", "src/ansichten/BranchenregelwerkeEditor.jsx", "src/ansichten/rueckmeldungen.jsx", "src/ansichten/monatsklaerung.jsx", "src/ui/rueckfrage.jsx"]);   // 106/107 (13.12.) + W-CRYSTAL-A (20.12.) + W25-UI W17/W12 (25.12.): neue Dateien ohne Form-/Farbliterale

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Schnitt 1–11, #465). */
const BASIS = "63a3469b";
const SCHNITT = "Querschnitt/Bausteine (Teil 1)";
const ZEILE = "Querschnitt/Bausteine";
const APP = "src/App.jsx";
const DIAGRAMME = "src/ui/diagramme.jsx";
const GESTALT = "src/gestalt/bausteine.jsx";
const FARBWAHL = "src/ui/farbwahl.jsx";
const TEIL1 = [APP, DIAGRAMME, GESTALT, FARBWAHL];
/** Teil 2 (offen): übrige Dateien der Zeile mit Form-Literalen (Anzahl, alle Radien); in diesem Schnitt unverändert. */
const TEIL2 = {
  "src/ansichten/handbuch.jsx": 3, "src/ansichten/kommandoleiste.jsx": 2, "src/ansichten/tourleiste.jsx": 2,
  "src/ringregler.jsx": 2, "src/ui/bausteine.jsx": 2, "src/ui/leisten.jsx": 2, "src/ui/ziehen.jsx": 2,
  "src/ansichten/schrittleiste.jsx": 1,
};

/** Feste Zuordnung je Stelle (Quelltextreihenfolge, ohne die Ausnahmen). alt = Radius vorher (px); kante = kleinere
 *  Kante, falls fest; quelle = Schreibweise vorher, wenn nicht die Zahl (Kreise "50%"). */
const QUERSCHNITT_ZUORDNUNG = {
  [APP]: [
    { wo: "Fehlerauffang: Fehlertext (pre)", alt: 12, stufe: "mittel" },
    { wo: "Betrieb: Rechte-Matrix, Schalter 25×25", alt: 8, kante: 25, stufe: "klein" },
    { wo: "Betrieb: Systemprüfung, Ergebnismarke 23×23", alt: 12, kante: 23, stufe: "pille" },
    { wo: "Ladeplatzhalter: Titel 220×34", alt: 8, kante: 34, stufe: "klein" },
    { wo: "Ladeplatzhalter: Kachel (Höhe 92)", alt: 12, stufe: "mittel" },
    { wo: "Ladeplatzhalter: Fläche (Höhe 240)", alt: 12, stufe: "mittel" },
    { wo: "Hinweis-Streifen (Live-Region)", alt: 999, stufe: "pille" },
    { wo: "Seitenleiste: Kürzel 30×30", alt: 9, kante: 30, stufe: "klein" },
    { wo: "Tabbar: Post-Zähler (Höhe 15)", alt: 8, kante: 15, stufe: "pille" },
  ],
  [DIAGRAMME]: [
    { wo: "LinienDiagramm: Punkt 8×8 (aktiv 11×11)", alt: 4, kante: 8, quelle: '"50%"', stufe: "pille" },
    { wo: "LinienDiagramm: Hinweisfenster", alt: 9, stufe: "klein" },
    { wo: "BalkenDiagramm: Hinweisfenster", alt: 9, stufe: "klein" },
    { wo: "Schritte: Schrittmarke 26×26", alt: 13, kante: 26, stufe: "pille" },
    { wo: "ModellVorschau: Tageskachel 17×17", alt: 5, kante: 17, stufe: "klein" },
  ],
  [GESTALT]: [
    { wo: "Sparkline (Linie): Endpunkt 8×8", alt: 4, kante: 8, quelle: '"50%"', stufe: "pille" },
  ],
  [FARBWAHL]: [
    { wo: "Farbwahl: Kachel 25×25", alt: 8, kante: 25, stufe: "klein" },
    { wo: "Farbpunkt: Punkt 18×18", alt: 9, kante: 18, stufe: "pille" },
    { wo: "Farbpunkt: Auswahlfläche", alt: 10, stufe: "mittel" },
  ],
};

/** Sichtbare Änderungen (alt → neu): nur Stellen, deren alter Radius nicht schon auf der Stufe lag und keine Kapsel war. */
const SICHTBAR = [
  [APP, "Seitenleiste: Kürzel 30×30", "9 px → 8 px"],
  [DIAGRAMME, "LinienDiagramm: Hinweisfenster", "9 px → 8 px"],
  [DIAGRAMME, "BalkenDiagramm: Hinweisfenster", "9 px → 8 px"],
  [DIAGRAMME, "ModellVorschau: Tageskachel 17×17", "5 px → 8 px"],
  [FARBWAHL, "Farbpunkt: Auswahlfläche", "10 px → 12 px"],
];

/** Begründete Ausnahmen (bleiben Literal; Folgepaket V4-3d, dort als offen eingetragen, nicht entschieden).
 *  art form: Radius mit Kapsel-Effekt (kante = kleinste Kante in px); schatten; farbe. */
const AUSNAHMEN = [
  { datei: DIAGRAMME, art: "fuss", alt: 2, stelle: 'borderRadius: "5px 5px 2px 2px",',
    grund: "Diagrammbalken auf der Achse (oben 5, Fuß 2 px): klein (8) rundete den Fuß auf das Vierfache, und bei der "
      + "Mindesthöhe (2 % von 150 px = 3 px) würde der Balken zur Kapsel; wie die Diagrammbalken im Plan (Schnitt 1)" },
  { datei: DIAGRAMME, art: "form", alt: 4, kante: 14, stelle: '{{ position: "absolute", top: 3, bottom: 3, borderRadius: 4,',
    grund: "Abweichungsbalken 14 px dick (Höhe 20 − 2 × 3): klein (8) > halbe Dicke 7 machte ihn zur Kapsel" },
  { datei: GESTALT, art: "form", alt: 1, kante: 4, stelle: "{{ width: 4, height: 4, borderRadius: 1, background: farbe(d) }}",
    grund: "Sparkline-Punkte 4×4: klein (8) >= halbe Kante 2 machte das Quadrat zum Kreis" },
  { datei: GESTALT, art: "form", alt: 2, kante: 6, stelle: "minWidth: 3, maxWidth: 6, height: `${h}%`, borderRadius: 2,",
    grund: "Sparkline-Säulen 3–6 px breit (nicht fest): die Regel ergäbe je nach Breite pille oder klein; beide machten "
      + "die 6 px breite Säule zur Kapsel (wie Diagrammbalken)" },
  { datei: GESTALT, art: "form", alt: 3, kante: 10, stelle: "{{ width: 10, height: 10, borderRadius: 3, background: farbe(t.ton) }}",
    grund: "Legendenquadrat 10×10: klein (8) >= halbe Kante 5 machte das Quadrat zum Kreis (wie Legendenquadrate, Zeit)" },
  { datei: GESTALT, art: "schatten", stelle: "boxShadow: `0 0 0 1.5px ${C.flaeche}`",
    grund: "Trennring des Endpunkts in Flächenfarbe (Farbe schon Token), kein Ebenen-Schatten; V4_SCHATTEN hat keinen Ring" },
  { datei: APP, art: "farbe", stelle: ".sw-root{background:#fff;}",
    grund: "Druckstil (@media print, globaler Stil in bauStyles): V4-3d" },
  { datei: APP, art: "farbe", stelle: ".karte{border-color:#D1D5DB; box-shadow:none; break-inside:avoid;}",
    grund: "Druckstil (@media print, globaler Stil in bauStyles): V4-3d" },
];

/** Feld- und ARIA-Attribute in Quelltextreihenfolge (Name=Wert); wie v4-3b-branchenmodule.test.js. */
const RE_ATTRIBUT = /\b(id|htmlFor|type|name|autoComplete|autoFocus|autoCapitalize|inputMode|role|aria-[a-z]+|placeholder|disabled|required|pattern|maxLength|minLength|tabIndex|onSubmit|onKeyDown)=(\{[^}]*\}|"[^"]*")/g;
const attributeIn = (text) => [...text.matchAll(RE_ATTRIBUT)].map((m) => `${m[1]}=${m[2]}`);
/** Basis 63a3469b (LF): Anzahl und SHA-256 der Attributliste je Datei von Teil 1. */
const ATTRIBUTE_BASIS = {
  [APP]: [27, "30c7b1e28cdfe610ec065f312c0bc00b7fbd301bb8c146bec3e87c2245b3c029"],
  [DIAGRAMME]: [1, "3aba20d35f3246740c07dcd8d2da611e17fd7b460a838f94a32e26012444abb5"],
  [GESTALT]: [21, "0415c3a4998774ff6e9651ad46aafcdde45884461df8ef4bf6e7424f837ef7ba"],
  [FARBWAHL]: [7, "3922218a3f438920f8576400fae32e997e777c554389b4d757b7d652d71d1d61"],
};
/** Basis 63a3469b: Anzahl „transition“ und „boxShadow“ je Datei von Teil 1 (ohne Kommentare). */
const UEBERGAENGE = { [APP]: 12, [DIAGRAMME]: 2, [GESTALT]: 0, [FARBWAHL]: 0 };
const SCHATTEN = { [APP]: 2, [DIAGRAMME]: 0, [GESTALT]: 1, [FARBWAHL]: 2 };

/** Inline-Stufen (borderRadius: "var(--v4-r-…)") im Quelltext ohne Kommentare; der CSS-Text (border-radius:) zählt nicht. */
const inlineStufen = (text) => [...ohneKommentare(text).matchAll(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g)].map((m) => m[1]);

/** Dokumentierte Abweichung von der Basis (Pin src/App.jsx, genehmigt 2026-12-01 als begrenzter, nicht sicherheitsrelevanter
    Pin; docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.5): zwei Zeilen für die Wirkung der persönlichen Einstellungen
    „Startansicht“ und „Bewegung reduzieren“ (src/app/persoenliche-wirkung.js). Sie berühren weder Radius noch Farbe noch
    Inline-Stil; die Rückrechnung entfernt sie ausdrücklich (jede genau einmal, sonst Fehler) und prüft danach weiter
    byte-gleich zur Basis. Gleiche Liste in v4-3b-querschnitt-2.test.js. */
const APP_PIN_ZEILEN = Object.freeze([
  'import { usePersoenlicheWirkung } from "./app/persoenliche-wirkung.js";',
  "  usePersoenlicheWirkung(sitz, setView);",
  /* W3 (2026-12-03, Befund M-UI-1, App.jsx in Zuständigkeit von Worker 3): Nachladen des Modulstands nach dem Speichern
     (src/app/modulstand.js); kein Radius, keine Farbe, kein Inline-Stil. */
  'import { modulstandBeobachten } from "./app/modulstand.js";',
  /* W188 X1 (2026-12-05, Opus-Prüfung, Auftrag des Koordinators): dieselbe Zeile gibt zusätzlich `melde` mit — Hinweis
     „Plandatenfrist“ nach dem Speichern (src/app/modulstand.js); kein Radius, keine Farbe, kein Inline-Stil. */
  "    modulstandBeobachten(serverstandNachladen, undefined, melde);",
  /* W3 (2026-12-03, offener Punkt 1, Auftrag des Koordinators): Ansicht „module“ für Beschäftigte und Schichtverantwortung
     (src/module/arbeitsplatz.js) — Import und eine Renderzeile; kein Radius, keine Farbe, kein Inline-Stil. */
  'import { ModulArbeitsplatz } from "./module/arbeitsplatz.js";',
  '            {aktiveView === "module" && <ModulArbeitsplatz sitz={sitz} akt={akt} />}',
  /* W62-W65 Sammelintegration (19.12.2026): 3 Importe + 4 Renderzeilen (0 Form-/Farbliterale, 0 Inline-Stile). */
  'import { BetreiberRabatte } from "./ansichten/betreiberrabatte.jsx";',
  'import { BetreiberGrosskunden } from "./ansichten/betreibergrosskunden.jsx";',
  'import { Einrichtungszugriff } from "./ansichten/einrichtungszugriff.jsx";',
  '              {aktiveView === "einrichtungszugriff" && <Einrichtungszugriff modus="betreiber" db={db} />}',
  '              {aktiveView === "rabatte" && <BetreiberRabatte db={db} />}',
  '              {aktiveView === "grosskunden" && <BetreiberGrosskunden />}',
  '            {aktiveView === "einrichtung" && <Einrichtungszugriff modus="kunde" sitz={sitz} />}',
  /* FB6-08 (20.12.2026): 1 Import + 1 Renderzeile BetreiberDienstmodelle (0 Form-/Farbliterale, 0 Inline-Stile). */
  'import { BetreiberDienstmodelle } from "./ansichten/betreiberdienstmodelle.jsx";',
  '            {aktiveView === "dienstmodelle" && <BetreiberDienstmodelle db={db} sitz={sitz} />}',
  /* FB6-14 (20.12.2026): 1 Import + 3 Renderzeilen BetreiberSicherungen/BetreiberDatenschutz/BetreiberLoeschbuch (0 Form-/Farbliterale, 0 Inline-Stile). */
  'import { BetreiberSicherungen, BetreiberDatenschutz, BetreiberLoeschbuch } from "./ansichten/betreiber-governance.jsx";',
  '            {aktiveView === "sicherungen" && <BetreiberSicherungen sitz={sitz} />}',
  '            {aktiveView === "datenschutzbetreiber" && <BetreiberDatenschutz sitz={sitz} />}',
  '            {aktiveView === "loeschbuch" && <BetreiberLoeschbuch sitz={sitz} />}',
  /* W25-UI (25.12.2026): Import + 2 Renderzeilen BranchenregelwerkeEditor (0 Form-/Farbliterale, 0 Inline-Stile). */
  'import { BranchenregelwerkeEditor } from "./ansichten/BranchenregelwerkeEditor.jsx";',
  '          <BranchenregelwerkeEditor sitz={sitz} eingebettet />',
  '      {["leitung", "planer", "betriebsrat"].includes(sitz.person?.rolle) && <BranchenregelwerkeEditor sitz={sitz} eingebettet />}']);
/** W5 (2026-12-03, Auftrag des Koordinators, Befund aus dem Push-Browsernachweis; pruefungen/verwaltung-robust-w5.test.js):
    „Verwaltung → Betrieb“ stürzte ohne `protokoll` ab (m.protokoll.length). Zwei Zeilen lesen eine fehlende Liste als leer —
    kein Radius, keine Farbe, kein Inline-Stil, Zeilenzahl gleich. Die Rückrechnung setzt sie wörtlich zurück (jede genau
    einmal). Gleiche Liste in v4-3b-querschnitt-2.test.js. */
const APP_PIN_ERSETZT = Object.freeze([
  /* Rollendurchgang 13.12.: die Leiste unten bietet „Krank“ nicht dem Betriebsrat (Server weist ab). Gleiche Zeilenzahl, kein Stil. */
  ['{!istBetreiber && sitz.person.rolle !== "betriebsrat" && <button onClick={() => akt.oeffneKrankmeldung(sitz.person.id)}>', '{!istBetreiber && <button onClick={() => akt.oeffneKrankmeldung(sitz.person.id)}>'],
  /* W70 Designabnahme 41/42 (Koordinator 2026-12-04, Nachtrag): Untertitel einzeilig wie die Referenz. Gleiche Zeilenzahl,
     nur Text des Attributs sub, kein Radius, keine Farbe, kein Inline-Stil. Der entfallene Satz zu 41 steht jetzt als leise
     Zeile in src/ansichten/datenschutz.jsx; der Hinweis auf den Ordner rechtliches/ war Entwicklerwissen. */
  ['<H1 sub="Aufbewahrungsfristen, Löschlauf und Auskunft nach Artikel 15.">', '<H1 sub="Aufbewahrungsfristen, Löschlauf und Auskunft nach Artikel 15. Was hier steht, ist nachgerechnet — die Vorschau benutzt denselben Code wie die Ausführung.">'],
  ['<H1 sub="Impressum, Datenschutzerklärung, Geschäftsbedingungen und Auftragsverarbeitung an einem Ort.">', '<H1 sub="Impressum, Datenschutzerklärung, Geschäftsbedingungen und die Unterlagen zur Auftragsverarbeitung. Änderungen an diesen Texten geschehen an einer Stelle — im Ordner rechtliches/ — und erscheinen hier.">'],
  /* W9-B7 (2026-12-03, Auftrag des Koordinators): nach dem gelungenen Speichern die Leiste einer Regelsperre räumen
     (der abgewiesene Eintrag wurde korrigiert). Gleiche Zeilenzahl, kein Radius, keine Farbe, kein Inline-Stil. */
  ["      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert((l) => (l && l.art === \"regel\" ? null : l)); },   // W9-B7: Regelsperre korrigiert und gespeichert",
   "      onGespeichert: (b) => { zustellungAnstossen(b); },"],
  ["          {(m.protokoll || []).length === 0 && <div", "          {m.protokoll.length === 0 && <div"],
  ["          {(m.protokoll || []).map((l) => (", "          {m.protokoll.map((l) => ("],
  /* Zwischenabnahme 2026-12-11 (C-3, Nachbesserung): Betriebsrat-Auswertung im Lade- und Leerzustand mit h1. Gleiche Zeilenzahl, nur Struktur,
     kein Radius, keine Farbe, kein Inline-Stil. */
  ["    return <div><H1>Auswertung</H1><Card><Leer titel=\"Die Auswertung wird berechnet\" text=\"Das dauert bei großen Betrieben einen Moment. Die Seite aktualisiert sich von selbst.\" /></Card></div>;",
   "    return <Card><Leer titel=\"Die Auswertung wird berechnet\" text=\"Das dauert bei großen Betrieben einen Moment. Die Seite aktualisiert sich von selbst.\" /></Card>;"],
  ["    return <div><H1>Auswertung</H1><Card><Leer titel=\"Keine Auswertung\" text={stand.text || \"Die Auswertung liefert der Server nur an den Betriebsrat.\"} /></Card></div>;",
   "    return <Card><Leer titel=\"Keine Auswertung\" text={stand.text || \"Die Auswertung liefert der Server nur an den Betriebsrat.\"} /></Card>;"],
  /* Betreiberkonsole 13.12.: Hinweis am Telefon ohne Selbstwiderspruch („diese Konsole die vorgesehene Ansicht“). Gleiche Zeilenzahl, nur Text. */
  ['{istBetreiber ? " alles bedienbar, auf einem breiteren Bildschirm aber übersichtlicher." : " „Meine Schichten“ die vorgesehene Ansicht — dort ist alles enthalten,"}\n                {istBetreiber ? "" : " was im Dienst gebraucht wird."}',
   '{istBetreiber ? " diese Konsole" : " „Meine Schichten“"} die vorgesehene Ansicht — dort ist alles enthalten,\n                was im Dienst gebraucht wird.'],
  /* Zwischenabnahme 2026-12-11: fehlendes schließendes Anführungszeichen im Hinweis „Für Tablet und Rechner ausgelegt“
     („Meine Schichten“). Gleiche Zeilenzahl, nur Text, kein Radius, keine Farbe, kein Inline-Stil. */
  ['{istBetreiber ? " diese Konsole" : " „Meine Schichten“"} die vorgesehene Ansicht', '{istBetreiber ? " diese Konsole" : " „Meine Schichten"} die vorgesehene Ansicht']]);
/* Zwischenabnahme 2026-12-11 (B-3, WCAG 2.5.8): src/ui/geraete.js — der Schalter ist in jeder Breite 24 px hoch. Gleiche Zeilenzahl (Kommentar und Regel
   je eine Zeile), kein Radius, keine Farbe, kein Inline-Stil; die Rückrechnung setzt beide Zeilen wörtlich zurück (genau einmal). */
const GERAETE_B3 = [[
  "/* WP-21 Teil 2: Schalter (Ein/Aus) waren 40x23 px gross (gemessen im Monatsplan bei 932x430); auf Telefon und Tablet 24 px hoch; seit Zwischenabnahme B-3 in jeder Breite (WCAG 2.5.8, 24 px). */\n.schalter{height:24px;} .schalter i{top:3px;}",
  "/* WP-21 Teil 2: Schalter (Ein/Aus) waren 40x23 px gross (gemessen im Monatsplan bei 932x430); auf Telefon und Tablet 24 px hoch. */\n@media (max-width: ${UMBRUCH.seitenleiste}px){ .schalter{height:24px;} .schalter i{top:3px;} }"]];
function ohneAppPin(datei, text) {
  if (datei === "src/ui/geraete.js") {
    let g = text;
    for (const [neu, alt] of GERAETE_B3) {
      if (g.split(neu).length !== 2) throw new Error("Zeile in geraete.js nicht genau einmal: " + neu);
      g = g.replace(neu, () => alt);
    }
    return g;
  }
  if (datei !== APP) return text;
  let t = text;
  for (const z of APP_PIN_ZEILEN) {
    if (t.split(z + "\n").length !== 2) throw new Error("Pin-Zeile in App.jsx nicht genau einmal: " + z);
    t = t.replace(z + "\n", () => "");
  }
  for (const [neu, alt] of APP_PIN_ERSETZT) {
    if (t.split(neu).length !== 2) throw new Error("Ersetzte Zeile in App.jsx nicht genau einmal: " + neu);
    t = t.replace(neu, () => alt);
  }
  return t;
}

/** Heutiger Quelltext einer Datei mit den alten Werten der Tabelle zurückgesetzt. */
/* TAB-FIX-3 / PR764-RUN3-FIX (20.12.2026): einheitlicher React-Baum fuer TabletNavigation/Desktop (eigenerHauptbereich,
   <main className="bereich"> direkt in App.jsx fuer State-Erhalt beim Resize und Offline-/Speicherfehler-Pruefungen),
   tourBlock &&-Verdrahtung (wp48-gb-oeffnen) und Mitteilungen-Label. TC-Shell-CSS liegt in tablet-crystal.css.
   Jede Stelle muss genau einmal vorkommen (sonst Fehler); danach greifen ohneTablet() und die Byte-Basis unveraendert. */
const TAB_FIX_3 = Object.freeze([
  ["  const hauptInhalt = (<>\n          {!istBetreiber && <StempelHinweis />}\n", "  const hauptInhalt = (<>\n          {!istBetreiber && SP.zugangsdaten()?.demo !== true && <Testablauf mandant={sitz.mandant} darfEinrichten={darf(sitz, \"org.edit\")} />}\n          <Offlineleiste lage={offline} m={sitz.mandant} ym={ym} />\n          {nichtGespeichertLeiste}\n          {!istBetreiber && <StempelHinweis />}\n"],
  ["  const tourBlock = sitz.person && ((sitz.person.tour || {}).offen\n    || tourStartet(sitz.person, sitz.person.rolle || \"mitarbeiter\")) && (\n      <TourLeiste sitz={sitz} akt={akt} gehZu={setView} />\n    );\n\n  return (<BlattHinweis.Provider value={blattHinweis}>\n    <div className={`sw-root c15-hintergrund${dicht ? \" dicht\" : \"\"}${fokus ? \" fokus\" : \"\"}${breit && leisteZu ? \" leiste-zu\" : \"\"}${!istBetreiber && sitz.person.kontrastmodus ? \" feldmodus\" : \"\"}`}\n      data-tablet-aktiv={istTablet ? \"ja\" : undefined}>\n      {!istTablet && <GlasSchicht ansicht={aktiveView} feldmodus={!istBetreiber && !!sitz.person.kontrastmodus} />}\n      <style>{bauStyles()}</style>\n      <a href=\"#inhalt\" className=\"sprung\">Zum Inhalt springen</a>\n      <TabletNavigation\n        shellAktiv={istTablet}\n        eigenerHauptbereich\n        desktopStart={(<>\n    {seiteOffen && <button type=\"button\" tabIndex={-1} className=\"seiten-abdunkelung nur-schmal\"\n      aria-label={SEITENLEISTE_SCHLIESSEN} onClick={() => setSeiteOffen(false)} />}\n    <aside id={SEITENLEISTE_ID} className={`seitenleiste${seiteOffen ? \" offen\" : \"\"}`}\n      aria-label=\"Hauptnavigation\">\n      <div className=\"marke\">\n        {breit && leisteZu ? (\n          <Logo size={28} hell dunkel={istDunkel()} />\n        ) : (\n          <div className=\"marke-text\" style={{ minWidth: 0, display: \"flex\", flexDirection: \"column\", gap: 4 }}>\n            <MarkenLockup dunkel={istDunkel()} dunkleFlaeche hoehe={28} />\n            <div style={{ fontSize: 11.5, color: \"var(--sl-schrift-fuss)\",\n              whiteSpace: \"nowrap\", overflow: \"hidden\", textOverflow: \"ellipsis\" }}>\n              {istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}</div>\n          </div>\n        )}\n      </div>\n\n      {breit ? (\n        /* Ab 1025 px: die Bereiche, einmal (die Ansichten des Bereichs stehen in der Unterleiste der Kopfzeile). */\n        <div className=\"snav\">\n          <Bereichsleiste zu={leisteZu} bereiche={istBetreiber ? [{ id: \"betreiber\", label: \"Betreiberkonsole\", views: nav }] : bereiche}\n            aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}\n            onAnsicht={(id) => { setView(id); setDetail(null); }} />\n        </div>\n      ) : (\n      <nav className=\"snav\">\n        {istBetreiber\n          ? nav.map(([id, label]) => (\n            <button key={id} className={`slink${aktiveView === id ? \" on\" : \"\"}`}\n              aria-current={aktiveView === id ? \"page\" : undefined}\n              onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>{label}</button>))\n          : bereiche.map((b) => (\n            <div key={b.id}>\n              <div className=\"sgruppe\">{b.label}</div>\n              {b.views.map(([id, label]) => {\n                const z = zaehler[id];\n                return (\n                  <button key={id} className={`slink${aktiveView === id ? \" on\" : \"\"}`}\n                    aria-current={aktiveView === id ? \"page\" : undefined}\n                    onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>\n                    {label}\n                    {z > 0 && <span className={`zahl${zaehlerWarn[id] ? \" warn\" : \"\"}`}>{z}</span>}\n                  </button>);\n              })}\n            </div>))}\n      </nav>\n      )}\n\n      <div className=\"sfuss\">\n        <div className=\"sfuss-zeile\" style={{ display: \"flex\", alignItems: \"center\", gap: 10 }}>\n          <span style={{ width: 30, height: 30, borderRadius: \"var(--v4-r-klein)\", flexShrink: 0, display: \"flex\",\n            alignItems: \"center\", justifyContent: \"center\", fontSize: 11, fontWeight: 700,\n            background: \"var(--sl-kuerzel)\", color: \"var(--sl-schrift)\" }}>{r.kurz}</span>\n          <div className=\"sfuss-name\" style={{ flex: 1, minWidth: 0 }}>\n            <div style={{ fontSize: 12.5, color: \"var(--sl-schrift)\", whiteSpace: \"nowrap\",\n              overflow: \"hidden\", textOverflow: \"ellipsis\" }}>\n              {istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`}</div>\n            <div style={{ fontSize: 11, color: \"var(--sl-schrift-klein)\" }}>{r.label}</div>\n          </div>\n          <button onClick={akt.abmelden} title=\"Abmelden\" aria-label=\"Abmelden\"\n            style={{ border: \"none\", background: \"transparent\", color: \"var(--sl-schrift-fuss)\",\n              cursor: \"pointer\", padding: 11, margin: -7, display: \"flex\" }}><Icon n=\"abmelden\" size={18} /></button>\n        </div>\n      </div>\n    </aside>\n        </>)}\n        desktopKopf={(<>\n    <Kopfblock istBetreiber={istBetreiber}\n      betrieb={istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}\n      bereiche={istBetreiber ? [{ id: \"betreiber\", label: \"Betreiberkonsole\", views: nav }] : bereiche}\n      aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}\n      konto={{\n        name: istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`,\n        kurz: istBetreiber ? \"BE\" : (((sitz.person.vorname || \" \")[0] + (sitz.person.nachname || \" \")[0]).toUpperCase().trim() || r.kurz),\n        rolle: r.label }}\n      ungelesen={ungelesen}\n      breit={breit} leisteZu={leisteZu}\n      dicht={dicht} fokus={fokus} onFokus={setFokus}\n      onDicht={(an) => { setDicht(an); if (!istBetreiber) akt.setzeMeineEinstellung(\"dichte\", an ? \"kompakt\" : \"komfortabel\"); }}\n      feldmodus={!istBetreiber && !!sitz.person.kontrastmodus}\n      onFeldmodus={istBetreiber ? undefined : (an) => akt.setzeKontrastmodus(an)}\n      thema={istBetreiber ? betreiberThema : sitz.person.thema}\n      onThema={istBetreiber ? setBetreiberThema : (v) => akt.setzeMeineEinstellung(\"thema\", v)}\n      onAnsicht={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}\n      onSuche={() => setKmd(true)} onZurueck={akt.zurueck} onPostfach={() => setPostfach(true)}\n      onDrawer={breit ? leisteUmschalten : () => setSeiteOffen(!seiteOffen)} drawerOffen={breit ? !leisteZu : seiteOffen}\n      onAbmelden={akt.abmelden}\n      telefonansicht={nurMitarbeiter && rechnerAnsicht ? () => setRechnerAnsicht(false) : null} />\n\n    {fokus && (\n      <div style={{ padding: \"10px 24px\", background: C.accentLight,\n        borderBottom: `1px solid ${C.line}`, display: \"flex\", alignItems: \"center\", gap: 14 }}>\n        <span style={{ fontSize: 13, color: C.accent }}>Fokusmodus — Navigation ausgeblendet</span>\n        <Btn size=\"sm\" onClick={() => setFokus(false)}>Fokus beenden</Btn>\n      </div>)}\n        </>)}\n        nachMain={tourBlock}\n        eintraege={tabletNavEintraege}\n        aktivId={aktiveView}\n        onAuswahl={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}\n        titel={aktNavLabel}\n        marke={istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}\n        ariaLabel=\"Hauptnavigation\"\n        glasIntensitaet={tabletGlas}\n        onGlasIntensitaetChange={setTabletGlas}\n        kopfAktionen={(\n          <>\n            <button type=\"button\" className=\"tc-kopf-knopf\" onClick={() => setKmd(true)} aria-label=\"Suchen\" title=\"Suchen (Strg+K)\">\n              <Icon n=\"suche\" size={18} />\n            </button>\n            {!istBetreiber && (\n              <button type=\"button\" className=\"tc-kopf-knopf\" onClick={() => setPostfach(true)}\n                aria-label={`Mitteilungen${ungelesen > 0 ? `, ${ungelesen} ungelesen` : \"\"}`} title=\"Mitteilungen\"\n                style={{ position: \"relative\" }}>\n                <Icon n=\"brief\" size={18} />\n                {ungelesen > 0 && <span className=\"tc-nav-abzeichen\" aria-hidden=\"true\" style={{ position: \"absolute\", top: 4, right: 4, minWidth: 16, height: 16, padding: \"0 4px\", fontSize: 10 }}>{ungelesen}</span>}\n              </button>\n            )}\n            <button type=\"button\" className=\"tc-kopf-knopf\" onClick={wechselThema}\n              aria-label={aktThema === \"dunkel\" || istDunkel() ? \"Helles Thema\" : \"Dunkles Thema\"}\n              title={aktThema === \"dunkel\" || istDunkel() ? \"Helles Thema\" : \"Dunkles Thema\"}>\n              <Icon n={istDunkel() ? \"sonne\" : \"mond\"} size={18} />\n            </button>\n            <button type=\"button\" className=\"tc-kopf-knopf\" onClick={akt.abmelden} aria-label=\"Abmelden\" title=\"Abmelden\">\n              <Icon n=\"abmelden\" size={18} />\n            </button>\n          </>\n        )}\n        fuss={(\n          <div style={{ fontSize: 12, color: \"var(--tc-dim)\", display: \"flex\", alignItems: \"center\", justifyContent: \"space-between\", gap: 8 }}>\n            <span style={{ overflow: \"hidden\", textOverflow: \"ellipsis\", whiteSpace: \"nowrap\" }}>\n              {istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`}\n            </span>\n            <span style={{ fontWeight: 600 }}>{r.kurz}</span>\n          </div>\n        )}\n      >\n        <main className=\"bereich\" id=\"inhalt\" tabIndex={-1}\n          aria-label={`Ansicht ${aktiveView}`}>\n          {!istBetreiber && SP.zugangsdaten()?.demo !== true && <Testablauf mandant={sitz.mandant} darfEinrichten={darf(sitz, \"org.edit\")} />}\n          <Offlineleiste lage={offline} m={sitz.mandant} ym={ym} />\n          {nichtGespeichertLeiste}\n          {hauptInhalt}\n        </main>\n      </TabletNavigation>\n", "  const tourBlock = sitz.person && ((sitz.person.tour || {}).offen\n    || tourStartet(sitz.person, sitz.person.rolle || \"mitarbeiter\")) ? (\n      <TourLeiste sitz={sitz} akt={akt} gehZu={setView} />\n    ) : null;\n\n  return (<BlattHinweis.Provider value={blattHinweis}>\n    <div className={`sw-root c15-hintergrund${dicht ? \" dicht\" : \"\"}${fokus ? \" fokus\" : \"\"}${breit && leisteZu ? \" leiste-zu\" : \"\"}${!istBetreiber && sitz.person.kontrastmodus ? \" feldmodus\" : \"\"}`}\n      data-tablet-aktiv={istTablet ? \"ja\" : undefined}>\n      {!istTablet && <GlasSchicht ansicht={aktiveView} feldmodus={!istBetreiber && !!sitz.person.kontrastmodus} />}\n      <style>{bauStyles()}</style>\n      <a href=\"#inhalt\" className=\"sprung\">Zum Inhalt springen</a>\n      {istTablet ? (\n        <TabletNavigation\n          eintraege={tabletNavEintraege}\n          aktivId={aktiveView}\n          onAuswahl={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}\n          titel={aktNavLabel}\n          marke={istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}\n          ariaLabel=\"Hauptnavigation\"\n          glasIntensitaet={tabletGlas}\n          onGlasIntensitaetChange={setTabletGlas}\n          kopfAktionen={(\n            <>\n              <button type=\"button\" className=\"tc-kopf-knopf\" onClick={() => setKmd(true)} aria-label=\"Suchen\" title=\"Suchen (Strg+K)\">\n                <Icon n=\"suche\" size={18} />\n              </button>\n              {!istBetreiber && (\n                <button type=\"button\" className=\"tc-kopf-knopf\" onClick={() => setPostfach(true)}\n                  aria-label={ungelesen > 0 ? `Postfach ${ungelesen} ungelesen` : \"Postfach\"} title=\"Postfach\"\n                  style={{ position: \"relative\" }}>\n                  <Icon n=\"brief\" size={18} />\n                  {ungelesen > 0 && <span className=\"tc-nav-abzeichen\" style={{ position: \"absolute\", top: 4, right: 4, minWidth: 16, height: 16, padding: \"0 4px\", fontSize: 10 }}>{ungelesen}</span>}\n                </button>\n              )}\n              <button type=\"button\" className=\"tc-kopf-knopf\" onClick={wechselThema}\n                aria-label={aktThema === \"dunkel\" || istDunkel() ? \"Helles Thema\" : \"Dunkles Thema\"}\n                title={aktThema === \"dunkel\" || istDunkel() ? \"Helles Thema\" : \"Dunkles Thema\"}>\n                <Icon n={istDunkel() ? \"sonne\" : \"mond\"} size={18} />\n              </button>\n              <button type=\"button\" className=\"tc-kopf-knopf\" onClick={akt.abmelden} aria-label=\"Abmelden\" title=\"Abmelden\">\n                <Icon n=\"abmelden\" size={18} />\n              </button>\n            </>\n          )}\n          fuss={(\n            <div style={{ fontSize: 12, color: \"var(--tc-dim)\", display: \"flex\", alignItems: \"center\", justifyContent: \"space-between\", gap: 8 }}>\n              <span style={{ overflow: \"hidden\", textOverflow: \"ellipsis\", whiteSpace: \"nowrap\" }}>\n                {istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`}\n              </span>\n              <span style={{ fontWeight: 600 }}>{r.kurz}</span>\n            </div>\n          )}\n        >\n          <div className=\"bereich\" id=\"inhalt\" tabIndex={-1} aria-label={`Ansicht ${aktiveView}`}>\n            {hauptInhalt}\n          </div>\n          {tourBlock}\n        </TabletNavigation>\n      ) : (\n      <div className=\"huelle\">\n\n        {/* ----------------------- Seitenleiste ----------------------- */}\n        {seiteOffen && <button type=\"button\" tabIndex={-1} className=\"seiten-abdunkelung nur-schmal\"\n          aria-label={SEITENLEISTE_SCHLIESSEN} onClick={() => setSeiteOffen(false)} />}\n        <aside id={SEITENLEISTE_ID} className={`seitenleiste${seiteOffen ? \" offen\" : \"\"}`}\n          aria-label=\"Hauptnavigation\">\n          <div className=\"marke\">\n            {breit && leisteZu ? (\n              <Logo size={28} hell dunkel={istDunkel()} />\n            ) : (\n              <div className=\"marke-text\" style={{ minWidth: 0, display: \"flex\", flexDirection: \"column\", gap: 4 }}>\n                <MarkenLockup dunkel={istDunkel()} dunkleFlaeche hoehe={28} />\n                <div style={{ fontSize: 11.5, color: \"var(--sl-schrift-fuss)\",\n                  whiteSpace: \"nowrap\", overflow: \"hidden\", textOverflow: \"ellipsis\" }}>\n                  {istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}</div>\n              </div>\n            )}\n          </div>\n\n          {breit ? (\n            /* Ab 1025 px: die Bereiche, einmal (die Ansichten des Bereichs stehen in der Unterleiste der Kopfzeile). */\n            <div className=\"snav\">\n              <Bereichsleiste zu={leisteZu} bereiche={istBetreiber ? [{ id: \"betreiber\", label: \"Betreiberkonsole\", views: nav }] : bereiche}\n                aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}\n                onAnsicht={(id) => { setView(id); setDetail(null); }} />\n            </div>\n          ) : (\n          <nav className=\"snav\">\n            {istBetreiber\n              ? nav.map(([id, label]) => (\n                <button key={id} className={`slink${aktiveView === id ? \" on\" : \"\"}`}\n                  aria-current={aktiveView === id ? \"page\" : undefined}\n                  onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>{label}</button>))\n              : bereiche.map((b) => (\n                <div key={b.id}>\n                  <div className=\"sgruppe\">{b.label}</div>\n                  {b.views.map(([id, label]) => {\n                    const z = zaehler[id];\n                    return (\n                      <button key={id} className={`slink${aktiveView === id ? \" on\" : \"\"}`}\n                        aria-current={aktiveView === id ? \"page\" : undefined}\n                        onClick={() => { setView(id); setDetail(null); setSeiteOffen(false); }}>\n                        {label}\n                        {z > 0 && <span className={`zahl${zaehlerWarn[id] ? \" warn\" : \"\"}`}>{z}</span>}\n                      </button>);\n                  })}\n                </div>))}\n          </nav>\n          )}\n\n          <div className=\"sfuss\">\n            <div className=\"sfuss-zeile\" style={{ display: \"flex\", alignItems: \"center\", gap: 10 }}>\n              <span style={{ width: 30, height: 30, borderRadius: \"var(--v4-r-klein)\", flexShrink: 0, display: \"flex\",\n                alignItems: \"center\", justifyContent: \"center\", fontSize: 11, fontWeight: 700,\n                background: \"var(--sl-kuerzel)\", color: \"var(--sl-schrift)\" }}>{r.kurz}</span>\n              <div className=\"sfuss-name\" style={{ flex: 1, minWidth: 0 }}>\n                <div style={{ fontSize: 12.5, color: \"var(--sl-schrift)\", whiteSpace: \"nowrap\",\n                  overflow: \"hidden\", textOverflow: \"ellipsis\" }}>\n                  {istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`}</div>\n                <div style={{ fontSize: 11, color: \"var(--sl-schrift-klein)\" }}>{r.label}</div>\n              </div>\n              <button onClick={akt.abmelden} title=\"Abmelden\" aria-label=\"Abmelden\"\n                style={{ border: \"none\", background: \"transparent\", color: \"var(--sl-schrift-fuss)\",\n                  cursor: \"pointer\", padding: 11, margin: -7, display: \"flex\" }}><Icon n=\"abmelden\" size={18} /></button>\n            </div>\n          </div>\n        </aside>\n\n        {/* ------------------------- Inhalt --------------------------- */}\n        <div className=\"inhalt\">\n          <Kopfblock istBetreiber={istBetreiber}\n            betrieb={istBetreiber ? \"Betreiberkonsole\" : sitz.mandant.name}\n            bereiche={istBetreiber ? [{ id: \"betreiber\", label: \"Betreiberkonsole\", views: nav }] : bereiche}\n            aktiveView={aktiveView} zaehler={zaehler} zaehlerWarn={zaehlerWarn}\n            konto={{\n              name: istBetreiber ? \"Betreiber\" : `${sitz.person.vorname} ${sitz.person.nachname}`,\n              kurz: istBetreiber ? \"BE\" : (((sitz.person.vorname || \" \")[0] + (sitz.person.nachname || \" \")[0]).toUpperCase().trim() || r.kurz),\n              rolle: r.label }}\n            ungelesen={ungelesen}\n            breit={breit} leisteZu={leisteZu}\n            dicht={dicht} fokus={fokus} onFokus={setFokus}\n            onDicht={(an) => { setDicht(an); if (!istBetreiber) akt.setzeMeineEinstellung(\"dichte\", an ? \"kompakt\" : \"komfortabel\"); }}\n            feldmodus={!istBetreiber && !!sitz.person.kontrastmodus}\n            onFeldmodus={istBetreiber ? undefined : (an) => akt.setzeKontrastmodus(an)}\n            thema={istBetreiber ? betreiberThema : sitz.person.thema}\n            onThema={istBetreiber ? setBetreiberThema : (v) => akt.setzeMeineEinstellung(\"thema\", v)}\n            onAnsicht={(id) => { setView(id); setDetail(null); setSeiteOffen(false); }}\n            onSuche={() => setKmd(true)} onZurueck={akt.zurueck} onPostfach={() => setPostfach(true)}\n            onDrawer={breit ? leisteUmschalten : () => setSeiteOffen(!seiteOffen)} drawerOffen={breit ? !leisteZu : seiteOffen}\n            onAbmelden={akt.abmelden}\n            telefonansicht={nurMitarbeiter && rechnerAnsicht ? () => setRechnerAnsicht(false) : null} />\n\n          {fokus && (\n            <div style={{ padding: \"10px 24px\", background: C.accentLight,\n              borderBottom: `1px solid ${C.line}`, display: \"flex\", alignItems: \"center\", gap: 14 }}>\n              <span style={{ fontSize: 13, color: C.accent }}>Fokusmodus — Navigation ausgeblendet</span>\n              <Btn size=\"sm\" onClick={() => setFokus(false)}>Fokus beenden</Btn>\n            </div>)}\n\n          <main className=\"bereich\" id=\"inhalt\" tabIndex={-1}\n            aria-label={`Ansicht ${aktiveView}`}>\n          {hauptInhalt}\n          </main>\n            {tourBlock}\n        </div>\n      </div>\n      )}\n"],
]);
const ohneTabFix3 = (datei, text) => (datei !== "src/App.jsx" ? text : TAB_FIX_3.reduce((t, [neu, alt]) => {
  if (t.split(neu).length !== 2) throw new Error("TAB-FIX-3-Stelle in src/App.jsx nicht genau einmal");
  return t.replace(neu, () => alt);
}, ohneSurgeW46App(datei, text)));
/* W26-W11 (25.12.2026): F17-Entwurf-Kennzeichnungsgatter in src/ansichten/hilfe-frage.jsx (kein Radius, keine Farbe, kein Inline-Stil). */
const ohneW26W11HilfeFrage = (datei, text) => (datei !== "src/ansichten/hilfe-frage.jsx" ? text
  : text.replace(
    "m && m.status === \"fertig\" && m.text && m.kennzeichnung && m.kennzeichnung.kiGestuetzt === true && m.kennzeichnung.entwurf === true && m.kennzeichnung.veroeffentlicht !== true && (",
    "m && m.status === \"fertig\" && m.text && (",
  ));
/* W11-06 (30.12.2026): hilfeFehlerText() & keinTreffer-Schutz in src/ansichten/hilfe-frage.jsx (kein Radius, keine Farbe, kein Inline-Stil). */
const W1106_HILFE_FRAGE_ERSETZT = Object.freeze([
  [
    '  fehlerNichtVerfuegbar: "Die Hilfesuche ist derzeit nicht verfügbar. Bitte schau ins Handbuch oder wende dich an „Uns fragen“.",\n'
    + '  fehlerKeineBerechtigung: "Für diese Funktion liegt keine Berechtigung vor.",\n'
    + '  fehlerNichtVerarbeitbar: "Die Frage konnte nicht verarbeitet werden. Bitte prüfe deine Eingabe ohne Namen, Kontaktdaten oder Gesundheitsangaben.",\n'
    + '  fehlerKontingent: "Eine formulierte Antwort ist gerade nicht verfügbar. Bitte nutze die Hilfesuche oder das Handbuch.",\n'
    + '  fehlerZeitueberschreitung: "Die Hilfesuche ist gerade nicht verfügbar oder hat zu lange gedauert. Bitte in einigen Sekunden noch einmal versuchen.",\n',
    "",
  ],
  [
    "\n/** Ordnet HTTP-Status oder Zeitüberschreitung einer verständlichen deutschen Meldung zu (keine Rohcodes). */\n"
    + "export function hilfeFehlerText(r, err = null) {\n"
    + '  if (err && (err.name === "AbortError" || err.name === "TimeoutError")) return HILFE_TEXTE.fehlerZeitueberschreitung;\n'
    + "  const status = r && r.status;\n"
    + '  if (status === 400 && r.daten && typeof r.daten.text === "string" && r.daten.text.trim()) return r.daten.text;\n'
    + "  if (status === 402) return HILFE_TEXTE.fehlerKontingent;\n"
    + "  if (status === 403) return HILFE_TEXTE.fehlerKeineBerechtigung;\n"
    + "  if (status === 404) return HILFE_TEXTE.fehlerNichtVerfuegbar;\n"
    + "  if (status === 422) return HILFE_TEXTE.fehlerNichtVerarbeitbar;\n"
    + "  if (status === 429) return HILFE_TEXTE.fehlerZuViele;\n"
    + "  if (status === 503 || status === 504) return HILFE_TEXTE.fehlerZeitueberschreitung;\n"
    + "  return HILFE_TEXTE.fehlerAllgemein;\n"
    + "}\n",
    "",
  ],
  [
    '{m && m.status === "nicht_verfuegbar" && !ergebnis.keinTreffer && <div style={{ fontSize: 13, color: C.dim, marginBottom: 8 }}>{HILFE_TEXTE.modellNichtVerfuegbar}</div>}',
    '{m && m.status === "nicht_verfuegbar" && <div style={{ fontSize: 13, color: C.dim, marginBottom: 8 }}>{HILFE_TEXTE.modellNichtVerfuegbar}</div>}',
  ],
  [
    "      if (r && r.status === 200 && r.daten && r.daten.ok) { setErgebnis(r.daten); setZustand(\"fertig\"); return; }\n"
    + "      setZustand(\"leer\");\n"
    + "      setFehler(hilfeFehlerText(r));\n"
    + "    } catch (err) {\n"
    + "      if (aktiv.current) { setZustand(\"leer\"); setFehler(hilfeFehlerText(null, err)); }\n",
    "      if (r.status === 200 && r.daten && r.daten.ok) { setErgebnis(r.daten); setZustand(\"fertig\"); return; }\n"
    + "      setZustand(\"leer\");\n"
    + "      setFehler(r.status === 429 ? HILFE_TEXTE.fehlerZuViele : (r.daten && typeof r.daten.text === \"string\" && r.status === 400 ? r.daten.text : HILFE_TEXTE.fehlerAllgemein));\n"
    + "    } catch {\n"
    + "      if (aktiv.current) { setZustand(\"leer\"); setFehler(HILFE_TEXTE.fehlerAllgemein); }\n",
  ],
]);
/* KI-19 UI (W37, e24510344): strukturiertenFehlerText/istZeitfehler in hilfeFehlerText() von src/ansichten/hilfe-frage.jsx
   (kein Radius, keine Farbe, kein Inline-Stil). Exakt-einmal-Rückrechnung vor ohneW1106HilfeFrage. */
const KI19_HILFE_FRAGE_ERSETZT = Object.freeze([
  [
    'import { hilfeStatus, hilfeFrage } from "../speicher.js"; import { HilfeArt, HilfeWeg } from "../komponenten/hilfe-regel.jsx";\n'
    + 'import { istZeitfehler, strukturiertenFehlerText } from "./intelligence/fehler-meldungen.js";\n',
    'import { hilfeStatus, hilfeFrage } from "../speicher.js"; import { HilfeArt, HilfeWeg } from "../komponenten/hilfe-regel.jsx";\n',
  ],
  [
    '  if (istZeitfehler(err)) return HILFE_TEXTE.fehlerZeitueberschreitung;\n'
    + '  const status = r && r.status;\n'
    + '  if (status === 400 && r.daten && typeof r.daten.text === "string" && r.daten.text.trim()) return r.daten.text;\n'
    + '  const strukt = r ? strukturiertenFehlerText(r, status, {\n'
    + '    kontingent: HILFE_TEXTE.fehlerKontingent,\n'
    + '    verboten: HILFE_TEXTE.fehlerKeineBerechtigung,\n'
    + '    aus: HILFE_TEXTE.fehlerNichtVerfuegbar,\n'
    + '    zuViele: HILFE_TEXTE.fehlerZuViele,\n'
    + '  }) : null;\n'
    + '  if (strukt) return strukt;\n'
    + '  if (status === 422) return HILFE_TEXTE.fehlerNichtVerarbeitbar;\n',
    '  if (err && (err.name === "AbortError" || err.name === "TimeoutError")) return HILFE_TEXTE.fehlerZeitueberschreitung;\n'
    + '  const status = r && r.status;\n'
    + '  if (status === 400 && r.daten && typeof r.daten.text === "string" && r.daten.text.trim()) return r.daten.text;\n'
    + '  if (status === 402) return HILFE_TEXTE.fehlerKontingent;\n'
    + '  if (status === 403) return HILFE_TEXTE.fehlerKeineBerechtigung;\n'
    + '  if (status === 404) return HILFE_TEXTE.fehlerNichtVerfuegbar;\n'
    + '  if (status === 422) return HILFE_TEXTE.fehlerNichtVerarbeitbar;\n'
    + '  if (status === 429) return HILFE_TEXTE.fehlerZuViele;\n',
  ],
]);
const ohneKi19HilfeFrage = (datei, text) => (datei !== "src/ansichten/hilfe-frage.jsx" ? text
  : KI19_HILFE_FRAGE_ERSETZT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("KI-19-Stelle in src/ansichten/hilfe-frage.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text));
const ohneW1106HilfeFrage = (datei, text) => (datei !== "src/ansichten/hilfe-frage.jsx" ? text
  : W1106_HILFE_FRAGE_ERSETZT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W11-06-Stelle in src/ansichten/hilfe-frage.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, ohneKi19HilfeFrage(datei, text)));
const ohneP28C04InfoTon = (d, t) => (d === "src/gestalt/ansichten.jsx"
  ? t.replace('danger: C.danger, info: "var(--v4-info)", accent: C.accent,', "danger: C.danger, accent: C.accent,")
  : t);
const ohneSurgeW43Stil = (datei, text) => (datei !== "src/gestalt/stil.js" ? text : text
  .replace(
    "max-width:min(92vw, 420px); max-height:calc(100dvh - 80px); overflow-y:auto; overscroll-behavior:contain;\n  ",
    "max-width:min(92vw, 420px); ",
  )
  .replace(
    "@media (pointer: coarse), (max-width: 1024px){\n  .achtungszeile{min-height:44px; align-items:center; box-sizing:border-box;}\n}\n",
    "",
  ));
/* W4-P14 (ID 78/81): Ctrl+K/Cmd+K nur bei gemounteter Kommandoleiste abfangen (kein Radius, keine Farbe, kein Inline-Stil). */
const ohneW4P14CtrlK = (datei, text) => (datei !== "src/App.jsx" ? text : text
  .replace(
    "  const kmdAktivRef = useRef(false);\n  kmdAktivRef.current = false;\n  useEffect(() => {\n    const f = (e) => {\n      if ((e.ctrlKey || e.metaKey) && String(e.key || \"\").toLowerCase() === \"k\" && kmdAktivRef.current) { e.preventDefault(); setKmd((x) => !x); }\n",
    "  useEffect(() => {\n    const f = (e) => {\n      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === \"k\") { e.preventDefault(); setKmd((x) => !x); }\n",
  )
  .replace(
    "  const zeigeMobil = nurMitarbeiter && !rechnerAnsicht;\n  kmdAktivRef.current = !istBetreiber && !zeigeMobil;\n",
    "  const zeigeMobil = nurMitarbeiter && !rechnerAnsicht;\n",
  ));
const ohneHilfeNeutral = (d, t) => (d !== "src/ansichten/hilfe.jsx" ? t : t.replace(
  '        <Hinweisband ton="warn" role="status">\n'
  + '          <strong style={{ fontWeight: 640, color: C.text }}>Kontaktadresse noch nicht hinterlegt.</strong>{" "}\n'
  + '          Für diese Installation ist noch keine gültige Kontaktadresse eingerichtet.\n'
  + '          Bitte wende dich an die zuständige Betreiberstelle deines Betriebs.\n'
  + '        </Hinweisband>)}',
  '        <Hinweisband ton="warn">\n'
  + '          <strong style={{ fontWeight: 640, color: C.text }}>Kontaktadresse noch nicht gesetzt.</strong>{" "}\n'
  + '          Die Anwendung zeigt den Platzhalter aus den Rechtstexten. Die richtige\n'
  + '          Adresse kommt aus der Umgebungsvariablen VITE_KONTAKT_MAIL — siehe\n'
  + '          rechtliches/PLATZHALTER.md.\n'
  + '        </Hinweisband>)}',
));
function rueckgerechnet(datei, tabelle = QUERSCHNITT_ZUORDNUNG, text = ohneHilfeNeutral(datei, ohneW4P14CtrlK(datei, ohneP28C04InfoTon(datei, ohneW26W11HilfeFrage(datei, ohneW1106HilfeFrage(datei, ohneCrystalSchale(datei, ohneP0aReifeNachtrag(datei, ohneCrystal15R8R1(datei, ohneCrystal15Marke(datei, ohneTablet(datei, ohneTabFix3(datei, ohneCr12LegacyCss(datei, ohneFcColormixRest(datei, ohneFb71011(datei, ohneFb704Inert(datei, ohneWCrystalB(datei, ohneWCrystalA(datei, ohneW4VisPolish(datei, ohneW1111App(datei, ohneB01Pb3605App(datei, ohneCrystalIconsLandscape(datei, ohneC16W03(datei, ohneSurgeW43Stil(datei, ohnePr927App(datei, ohnePr953DemoSitz(datei, ohneW13BrSitz(datei, ohneW2910D06(datei, ohneWave8ThemeColor(datei, ohneW12MobileA11y(datei, lies(datei))))))))))))))))))))))))))))))) {
  text = ohneW2706Nachtrag(datei, ohneW42SheetA11y(datei, ohneFb703Dialogfokus(datei, text)));
  text = ohneTextabstand1213(datei, ohneLuecken1212(datei, ohneMeldung1213(datei, ohneKleinkram1213(datei, ohneTelefon1213(datei, ohneStempelhinweis(datei, ohneMeldungen1213(datei, ohneRueckmeldungen(datei, ohneIstZeiten1214(datei, ohneUngeprueftKennzeichnung(datei, text))))))))));
  const stellen = tabelle[datei] || [];
  let i = 0;
  const aus = ohneSchriftNachtrag(ohneW8Nachtrag(datei, ohneRahmenNachtrag(datei, ohneAppPin(datei, ohneW35Scroll(datei, ohneW61Uebergang(datei, ohneW110Kopfband(datei, ohneW153Hinweis(datei, ohneW196Nachtrag(datei, ohneW197Nachtrag(datei, ohneW203Vertretung(datei, ohneW209(datei, ohneW214(datei, ohneAnwT031(datei, ohneAbwesenheitEinteilungen(datei, ohnePerf1212(datei, ohneRuheWarnung(datei, ohneFokus1212(datei, ohneVerwerfen1212(datei, ohneTausch1212(datei, ohneDemo34(datei, ohneEinrichtung1213(datei, ohneLesefenster1213(datei, ohneGroesse1213(datei, ohneHoechst1212(datei, ohneProtokollrolle1213(datei, ohneDemoTestablauf(datei, ohneKonflikt409(datei, ohneBedienbarkeit(datei, ohneW30W13MobilA11y(datei, ohneLesbarkeit(datei, ohneTelefonFreigabe(datei, ohneBrGeltung(datei, ohneHilfeRegel(datei, ohneKontaktEingang(datei, ohneDemoRegistrierung(datei, ohneW11aNachtrag(datei, ohneW70Nachtrag(datei, ohneP2027W1Start(datei, ohneS2423A11y(datei, ohneW20Nachtrag(datei, text))))))))))))))))))))))))))))))))))))))))).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    const st = stellen[i++];
    return st && st.stufe === stufe ? `borderRadius: ${st.quelle || st.alt}` : m;   // Fehler fällt über die Prüfsumme auf
  });
  return { text: aus, ersetzt: i };
}

/** Radien (border-radius) im Markup. */
const radien = (s) => [...s.matchAll(/border-radius:([^;"]*)/g)].map((m) => m[1]);
/* Farbmessung: deckende Mischung eines rgba-Werts über einer Fläche (#rrggbb). */
const mische = (rgba, grund) => {
  const m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(rgba);
  const a = Number(m[4]);
  const g = [1, 3, 5].map((k) => parseInt(grund.slice(k, k + 2), 16));
  return `#${[m[1], m[2], m[3]].map((v, k) => Math.round(Number(v) * a + g[k] * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
};
const THEMEN = ["hell", "dunkel"];

describe("V4-3b Querschnitt Teil 1: Messung", () => {
  it("Zeile: Farbliterale 10, Inline-Stile 428, Dialog 12; Dateien von Teil 1 nur mit ihren Ausnahmen", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[ZEILE];
    /* WP-I16: +1 Datei src/ansichten/ki-steuerung.jsx (154 Zeilen, keine Form-/Farbliterale; Fixture-Eintrag sha256 null,
       erzeugt mit werkzeug/v4-radiusstufen-basis.mjs). Vorher 33 / 24 / 6408. */
    expect(e.dateien).toBe(36); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx (tote Altkomponente entfernt); vorher 37. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx (W17), +BranchenregelwerkeEditor.jsx (W12); vorher 35. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (228 Z., 0 Form-/Farbliterale); vorher 34. */ /* Rückmeldungen 13.12. (rueckmeldung-106-nachtrag.mjs): +rueckmeldungen.jsx. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 43. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 42. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 41); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 40); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 39); W5 Konto auf der Anmeldeseite (Registrierung, Konto-Anmeldung, Testbetrieb anlegen; Auftrag Koordinator): +src/konto.jsx, 283 Zeilen, ohne Form-/Farbliterale (Radien über var(--v4-r-*), Farben über F.*) (vorher 38);  A2 Import-Schichtzyklus: +import-schicht.jsx (vorher 37; 161 Zeilen, keine Form-/Farbliterale, keine Inline-Stile, noch ohne Einhängepunkt);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 36); WP-I7 Teil 6: +anheftungen.jsx (vorher 34); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 35) */
    expect(e.sichtbar).toBe(27); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx; vorher 28. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx; vorher 26. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx; vorher 25. */ /* Rückmeldungen 13.12. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 34. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 33. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 32); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 31); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 30); W5: +src/konto.jsx (vorher 29);  A2: +import-schicht.jsx (vorher 28);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 27); vorher 25; Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 26) */
    expect(e.zeilen, e.zeilen === 13108 ? undefined : zeilenDeltaMeldung(inv, ZEILE, 13108, WURZEL)).toBe(13108); /* W1-C E-26: +254 Z. netto src/ansichten/AltplanUploadPanel.jsx (308 ins / 54 del, 0 neue Inline-Stile/Farb-/Formliterale/Dialoge); vorher 12854. */ /* Rel A E-26: +460 Z. netto src/ansichten/AltplanUploadPanel.jsx (468 ins / 8 del); vorher 12394. */ /* Release D: +12 Z. src/ansichten/BranchenregelwerkeEditor.jsx (quellenKlassifikationServer T1–T10, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 12382. */ /* OP09 (01.01.2027): +3 Z. src/App.jsx (Import SlaWartung/Wartungshinweis, Mount in Betrieb und Desktop-main; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11942. */ /* W43-A3: +41 Z. BranchenregelwerkeEditor.jsx (dynamische Regelregister-/Not-Aus-Spiegelung, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11901. */ /* Codex W2 81: +11 Z. src/ui/dialogfokus.js (dialogStapel); vorher 11890. */ /* W42 T1-5 (S2-28): -42 Z. src/ansichten/ansichtleiste.jsx entfernt; vorher 11932. */ /* W37 (App #209): +114 Z. BranchenregelwerkeEditor.jsx, +4 Z. hilfe-frage.jsx (AltplanUploadPanel.jsx +0; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11814. */ /* W32-T9: +11 Z. BranchenregelwerkeEditor.jsx (versorgungsform strikt, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11803. */ /* W26-09: +26 Z. BranchenregelwerkeEditor.jsx (freigabeBereitschaft in Server-Diagnose, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11770. /* W30-W13 (FB7-20): +7 Z. src/ui/dialogfokus.js -> 11803 */ /* W22a: +4 Z. App.jsx (TarifbindungKarte), +3 Z. AltplanUploadPanel.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11408. */ /* W18-02: BranchenregelwerkeEditor.jsx +157 Z. netto (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11251. */ /* W13-BL-BRANCHEN-FIXES: BranchenregelwerkeEditor.jsx +45 Z. netto (Branchenisolation: neutraler ArbZG-Start, Tabs/Register/§ 34a nach gruppe; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11195. */ /* W12-FIX-MOBILE-A11Y: tourleiste.jsx +13 Z., gestalt/stil.js +11 Z.; vorher 11171. */ /* W11-11 (PR #1068): +13 Z. src/App.jsx; vorher 11158. */ /* W11-10 (PR #1064): +198 Z. netto in src/ansichten/AltplanUploadPanel.jsx (berechneUploadPruefstatus, Warnungscodes, Befund-Boxen, explizite Prüf-Checkbox; +7 Inline-Stile, 0 neue Farb-/Formliterale/Dialoge); vorher 10960. */ /* W11-06: hilfe-frage.jsx +19 Z. (hilfeFehlerText/keinTreffer, 0 Farb-/Form-/Inline-Literale); vorher 10941. */ /* W11-19 (PB-35 S1 Editor-UX): +16 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (bestaetigungRef Fokus/Scroll, hatUngueltigeRoheingabe auf Speichern/Export, tabTaste Fokus-Schutz bei ungespeicherten Änderungen, paketAuswahl-Sync; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10925. */ /* UX-Fixes: rueckmeldungen.jsx +21 Z. (Ladefehler/Alert), hilfe.jsx -1 Z. (neutraler Hinweis); vorher 10905. */  /* PB-35 Bundesland/AVR-Regionenregister: +27 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10878. */ /* ID 77 theme-color: -1 Z. App.jsx (v4ThemeColorMetasSetzen); vorher 10879. */ /* PB-35-Demo-Banner: +10 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (dauerhaftes Demo-Read-Only-Hinweisfeld, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10869. */ /* ALT-07 (PR #944): +297 Z. netto in src/ansichten/AltplanUploadPanel.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10572. */ /* Crystal 1.6 W-C03/D-06/D-07 (PR #942): +88 Z. netto (gestalt/stil.js, tourleiste.jsx). */ /* PR #931 +45 Z. BranchenregelwerkeEditor.jsx + W-KIM-04 +6 Z. App.jsx; betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* PR #928 + PR #927: W-B02 +154 Z. BranchenregelwerkeEditor.jsx (§ 113c-Richtwertfelder) + W-B01 +6 Z. src/App.jsx + PR #927 (+2 Z. src/App.jsx, +1 Z. src/gestalt/rahmen.jsx); vorher 10270. */ /* W-B01 (PB-36-05): +6 Z. src/App.jsx (merkmal-Selektor Qualifikationen, 0 Farb-/Form-/Inline-Literale); vorher 10270. */ /* W4-P14 (ID 78/81): +3 Z. src/App.jsx (kmdAktivRef gegen Ctrl+K-Schlucken bei zeigeMobil/istBetreiber; 0 Farb-/Form-/Inline-Literale); vorher 10267. */ /* P14 (ID 78/79/81): +37 Z. src/ui/dialogfokus.js (istFokusierbar/imGesperrtenFieldset inkl. Ahnenketten-display:none, checkVisibility, visibility:hidden und legend-Ausnahme; 0 Farb-/Form-/Inline-Literale); vorher 10230. */ /* Wave-28 (PB-35 UI): +190 Z. netto in BranchenregelwerkeEditor.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10040. */ /* Wave-25Y (Y-PB35): +225 Z. netto in BranchenregelwerkeEditor.jsx (8-Paket-Onboarding/UI); vorher 9815. */ /* PROD-20: +22 Z. App.jsx (mitChunkErholung + AnsichtFehlerSchutz um alle Suspense-Grenzen, 0 neue Farb-/Form-/Inline-Literale); vorher 9793. */ /* Wave-25W (PROD-04/PROD-07): +62 Z. AltplanUploadPanel.jsx, +4 Z. BranchenregelwerkeEditor.jsx, 0 neue Farb-/Formliterale; vorher 9727. */ /* SURGE-W46/W43: +108 Z. App.jsx (React.lazy/Suspense Bundle-Split), +3 Z. gestalt/stil.js (.achtungszeile >=44px), 0 neue Farb-/Form-/Inline-Literale; vorher 9616. */ /* P36-W02: +117 Z. netto (AltplanUploadPanel.jsx, 0 neue Inline-Stile/Farb-/Formliterale); vorher 9499. */ /* Wave-25H: +215 Z. netto (AltplanUploadPanel.jsx / BranchenregelwerkeEditor.jsx, 364 ins / 149 del, 0 neue Farb-/Formliterale); vorher 9284. */ /* P28-C01: +373 Z. BranchenregelwerkeEditor.jsx; vorher 8911. */ /* W25-UI: +790 Z. AltplanUploadPanel.jsx, +827 Z. BranchenregelwerkeEditor.jsx, +3 Z. App.jsx; vorher 7291. */ /* W-OP-53 (WP-40 B4/B5): +6 Z. src/ui/bausteine.jsx (Feldfehler id, Field fehler, Seg gruppe/label); vorher 7285. */ /* M22 W12: +1 Z. src/ui/bausteine.jsx (hatAktiv); vorher 7284. */ /* CRYSTAL-ICONS-LANDSCAPE: -54 Z. gestalt/icons.jsx - 1 Z. gestalt/stil.js + 1 Z. App.jsx + 1 Z. gestalt/rahmen.jsx; vorher 7337. */ /* W-CRYSTAL-A: +228 Z. rueckfrage.jsx + 38 Z. App.jsx + 1 Z. KiAntwort-Kommentar; vorher 7070. */ /* W4-VIS-POLISH (B3-F04): +2 Zeilen App.jsx; vorher 7068. */ /* W-CRYSTAL-B: +41 Zeilen (bausteine.jsx +21 Seg, rahmen.jsx +19 Umschalter, leisten.jsx +1 Zelle); vorher 7019. */ /* FB6-14 (20.12.2026): +4 Zeilen App.jsx (Import + 3 Renderzeilen BetreiberSicherungen/BetreiberDatenschutz/BetreiberLoeschbuch); vorher 7019. */ /* FB7-04 (20.12.): +4 Zeilen kommandoleiste.jsx (hintergrundInertSetzen + dialogRef); vorher 7019. */ /* PR764-RUN3-FIX: -82 Zeilen App.jsx (-80 TC-Shell-CSS in tablet-crystal.css, +2 eigenes <main>, -4 desktopStart/desktopKopf inline fuer crystal-schale-leiste); vorher 7101. */ /* PR766+PR764: +1 Zeile App.jsx (data-ansicht={aktiveView} für FB7-11+TAB-FIX-3). */ /* TAB-FIX-3: +72 Zeilen App.jsx (+80 kompatibles TC-Shell-CSS ohne Farb-/Formliterale, -8 netto durch einheitlichen Shell-Baum); vorher 7028. */ /* FB7-10/11: +1 Zeile App.jsx (aria-current auf tabbar-Knopf). */ /* FC-P2-COLORMIX-REST: +9 Zeilen gestalt/stil.js (@supports-Wächter). */ /* CR-12-APP-FIX: -1 Zeile kommandoleiste.jsx (FONT-Import), -1 Zeile ui/schriftart.js; kombiniert mit PR #765 (7020). */ /* S24-23: +10 Zeilen kommandoleiste.jsx (dokumentweiter keydown-Listener, s24-23-a11y-nachtrag.mjs); vorher 7010. */ /* FB7-03 (20.12.): +4 Zeilen netto (hintergrundInertSetzen nach ui/dialogfokus.js + Aufrufe + Re-Export in ui/leisten.jsx); vorher 7006. */ /* FB6-08 (20.12.2026): +2 Zeilen App.jsx (Import + Render BetreiberDienstmodelle); vorher 7004. */ /* TAB-CI-FIX: +68 Zeilen App.jsx (ag/tablet-gesamt-v1 TabletNavigation, pruefungen/tablet-nachtrag.mjs); vorher 6936. */ /* CR15-B: +3 Zeilen App.jsx (MarkenLockup), +2 Zeilen ui/logo.jsx; vorher 6931. */ /* Crystal-R8 R2a: +8 Zeilen App.jsx (W10 meldeTimerRef clearTimeout); vorher 6923 (R1). */ /* W13B #1092: +11 Zeilen (betreiber-2fa.jsx / App.jsx) -> 11251 */ /* E26-3: +364 Z. AltplanUploadPanel.jsx -> 12382 */ /* BT-5: +73 Z. src/ansichten/BranchenregelwerkeEditor.jsx (Einbindung BranchenTarifAssistent inkl. BT-3-Felder, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 12309. */
    expect(e.farbLiterale).toBe(3); /* FB7-10: App.jsx tabbar-Zähler #fff auf Crystal-Token; vorher 4. */ /* CR-12-APP-FIX: farbwahl.jsx (-3), kommandoleiste.jsx (-1), leisten.jsx (-2) auf Crystal-Tokens; vorher 10. */
    expect(e.farbrein).toBe(25); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx; vorher 26. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (0 Farbliterale); vorher 24. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (0 Farbliterale); vorher 23. */ /* CR-12-APP-FIX: +farbwahl.jsx, +kommandoleiste.jsx, +leisten.jsx; vorher 20. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 29. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 28. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 27); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 26); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 25); W5: +src/konto.jsx (vorher 24);  A2: +import-schicht.jsx (vorher 23);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 22); WP-I16: +ki-steuerung.jsx (vorher 19); WP-I7 Teil 6: +anheftungen.jsx (vorher 20); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 21) */
    expect(e.inlineStil).toBe(495); /* Rel A E-26: +13 Inline-Stile in src/ansichten/AltplanUploadPanel.jsx (43→56, nur var(--v4-*)-Tokens, 0 Farb-/Formliterale); vorher 482. */ /* W42 T1-5 (S2-28): -5 Inline-Stile durch Entfernung von src/ansichten/ansichtleiste.jsx; vorher 487. */ /* W11-11 (PR #1068): +1 Inline-Stil src/App.jsx; vorher 486. */ /* W11-10 (PR #1064): +7 Inline-Stile in src/ansichten/AltplanUploadPanel.jsx (Befund-Boxen, Warn-/Fehler-Hinweise, Prüf-Checkbox, nur var(--v4-*)-Tokens); vorher 479. */ /* Crystal 1.6 D-07 (PR #942): +2 in src/ansichten/tourleiste.jsx (minHeight 44px / whiteSpace nowrap). */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* Wave-25W (PROD-04): +1 Inline-Stil AltplanUploadPanel.jsx (var(--v4-warn), 0 Farb-/Formliterale); vorher 476. */ /* W25-UI: +35 Inline-Stile AltplanUploadPanel.jsx (0 BranchenregelwerkeEditor.jsx, 0 App.jsx); vorher 441. */ /* CRYSTAL-ICONS-LANDSCAPE: -1 Inline-Stil in gestalt/icons.jsx (verlagert in src/icons/CentricIcon.jsx); vorher 442. */ /* W-CRYSTAL-A: +8 Inline-Stile src/ui/rueckfrage.jsx + 4 Kopierdialog src/App.jsx; vorher 430. */ /* W4-VIS-POLISH (B3-F04): −1 Inline-Stil App.jsx (.c15-betrieb-raster statt inline grid); vorher 431. */ /* TAB-CI-FIX: +5 Inline-Stile App.jsx (TabletNavigation kopfAktionen/fuss); vorher 426. */ /* Crystal-R8 R1: +1 in handbuch.jsx (minWidth: 0); vorher 425. */ /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 391. */ /* W196 (F31 b Oberfläche, Koordinator; Nachtrag pruefungen/w196-nachtrag.mjs): +3 Inline-Stile App.jsx im Grundfeld des Plan-Nachtrags (Innenabstand, Absatz, Knopfzeile wie bestaetigungsfrage.jsx; keine Farb-/Formliterale); vorher 388. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 565. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 543. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); 528 → 543; R15/A-6 W19 (Koordinator 03.12. abends): +6 Inline-Stile in src/ansichten/ki-steuerung.jsx (Abstände marginTop/gap und Token C.text für den Verlangen-Block, wie im Rest der Datei; keine Farb-/Formliterale); 522 → 528; W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 512); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 505); W6b E-16 Oberfläche (w6b/zweifaktor-ui): +12 Inline-Stile src/konto.jsx (EinrichtungsWeg 3, GeraetWechseln 9; nur Tokens F.*, MONO und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale; 493 → 505). W3 Rahmen-Auftrag: −3 Inline-Stile gestalt/rahmen.jsx (zwei Hüllen „kopf-werkzeuge“ mit display:contents und die Hülle des Ansicht-Knopfs entfallen; Rückgängig und Ansicht im Konto-Menü; 496 → 493). W3 Pillen genau mittig: −1 Inline-Stil gestalt/rahmen.jsx (leerer Abstandhalter durch die Gruppe „kopf-rechts“ ersetzt, Stil in rahmen-stil.js; 497 → 496); W5 neue Wiederherstellungscodes und Betreiberhinweis: +7 Inline-Stile src/konto.jsx (490 → 497); W5 zweiter Faktor am Konto: +12 Inline-Stile src/konto.jsx (FaktorEinrichten, nur Tokens F.*; 478 → 490);  W6b Passwort zurücksetzen: +4 Inline-Stile netto in src/konto.jsx (Formular, Landeseite; nur Tokens F.* und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale) (vorher 474); W5: +22 Inline-Stile in src/konto.jsx (vorher 452);  WP-I16: +24 Inline-Stile in ki-steuerung.jsx (vorher 428; vorgaben.jsx hat 30) */ /* Höchstzahl 12.12.: +3 Inline-Stile (Begründungsfeld), nur Token; vorher 392. */
    expect(e.dialog).toBe(24); /* W-CRYSTAL-A: +9 <Fenster> in src/ui/rueckfrage.jsx + 1 <Fenster> Kopierdialog src/App.jsx; vorher 14. */ /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 13. */ /* W196 (Nachtrag pruefungen/w196-nachtrag.mjs): +1 Dialog App.jsx — das Grundfeld des Plan-Nachtrags im bestehenden Fenster (ansichten/fenster.jsx); vorher 12. */
    /* Stand der Zeile nach Teil 1 (gemessen auf a9e524e5): Form-Literale 24, Form 18/24 (10 / 5 / 3), „voll V4“ 9/24,
       ohne V4-Form 6, Gesamt Form-Literale 34, Form erreicht 143, „voll“ 123/159. Teil 2 (v4-3b-querschnitt-2.test.js)
       senkt diese Werte weiter und prüft sie dort; hier bleiben nur die Werte, die Teil 2 nicht ändert, und die Dateien
       von Teil 1 (unten). */
    /* Je Datei: in Teil 1 übrig nur die Ausnahmen. */
    const je = Object.fromEntries(inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => [x.datei, x]));
    expect(TEIL1.map((d) => [je[d].formLiterale, je[d].rgb + je[d].hex])).toEqual([[0, 2], [2, 0], [4, 0], [0, 0]]); /* W-CRYSTAL-B: App.jsx CR12-122 borderRadius 6->var(--v4-r-klein) (jetzt 0 Formliterale). */ /* FB7-10: App.jsx #fff entfernt (jetzt 2 Druck-Literale). */ /* CR-12-APP-FIX: farbwahl.jsx jetzt [0, 0] (vorher [1, 3]). */
    expect(TEIL1.map((d) => je[d].form)).toEqual(["Overlay direkt", "Token direkt", "Token direkt", "Token direkt"]);
    expect(Object.values(TEIL2).reduce((a, n) => a + n, 0)).toBe(16);
    /* Andere Dateien der Zeile ohne Form-Literal (Teil-2-Dateien: höchstens ihre Ausnahmen, Teil 2). */
    for (const x of Object.values(je).filter((y) => y.formLiterale > 0)) {
      expect([...TEIL1, ...Object.keys(TEIL2)], x.datei).toContain(x.datei);
    }
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel; Teil-2-Dateien ohne Stufe", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => x.datei);
    for (const [datei, stellen] of Object.entries(QUERSCHNITT_ZUORDNUNG)) {
      expect(dateien, datei).toContain(datei);
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(inlineStufen(ohneWCrystalB(datei, lies(datei))), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.values(QUERSCHNITT_ZUORDNUNG).flat()).toHaveLength(18);
    /* Die Stufen der Teil-2-Dateien prüft v4-3b-querschnitt-2.test.js (feste Tabelle Teil 2). */
    /* Sichtbar ändert sich nur, was nicht schon auf der Stufe lag und keine Kapsel/kein Kreis war. */
    const px = (s) => parseFloat(V4_RADIEN[s]);
    const sichtbar = Object.entries(QUERSCHNITT_ZUORDNUNG).flatMap(([d, st]) => st
      .filter((s) => s.stufe !== "pille" && px(s.stufe) !== s.alt)
      .map((s) => [d, s.wo, `${s.alt} px → ${px(s.stufe)} px`]));
    expect(sichtbar).toEqual(SICHTBAR);
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture; Teil in SCHNITTE", async () => {
    expect(SCHNITTE[SCHNITT]).toBe("63a3469b115139e0046459e92e4c1695caecbe3c");
    expect(ansichtVon(SCHNITT)).toBe(ZEILE);
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    const inv = await inventar();
    const alle = inv.eintraege.filter((x) => x.gruppe !== "V4" && hauptansicht(x) === ZEILE).map((x) => x.datei).sort();
    /* WP-I16: Ausnahmeliste genau eine Datei; in der Fixture nicht vorhanden, in der Messung ohne jedes Form- oder Farbliteral. */
    /* WP-I7 Teil 6: + src/ansichten/anheftungen.jsx (Anzeige Anheften, 46 Zeilen, ohne Form-/Farbliterale und ohne Inline-Stile). */
    expect(NEU_SEIT_BASIS).toEqual(["src/ansichten/AltplanUploadPanel.jsx", "src/ansichten/BranchenregelwerkeEditor.jsx", "src/ansichten/rueckmeldungen.jsx", "src/ansichten/monatsklaerung.jsx", "src/ui/rueckfrage.jsx"]);   // W107 + W-CRYSTAL-A + W25-UI
    expect(DATEIEN_W107.filter((d) => alle.includes(d) || d in fx.schnitte[SCHNITT].dateien)).toEqual([]);   // W107: keine der elf in Zeile oder Fixture
    expect(DATEIEN_W107).toHaveLength(27);   // W-KIM-04: +betreiber-ki-kosten.jsx; M22 W10+W13: +betreiber-ki-loeschkontrolle.jsx, +supportzugriff.jsx; FB6-14: +betreiber-governance.jsx; FB6-08: +betreiberdienstmodelle.jsx; W62-W65: +betreibergrosskunden.jsx, +betreiberrabatte.jsx, +einrichtungszugriff.jsx; 18.12.: +einladungen-stapel.jsx; 17.12.: +entwurfsmodell-steuerung.jsx; 13.12.: +urlaubsfristen.jsx; 12.12.: +urlaubsanspruch.jsx
    for (const d of NEU_SEIT_BASIS) {
      expect(d in fx.schnitte[SCHNITT].dateien, `${d} steht nicht in der Fixture`).toBe(false);
      const x = inv.eintraege.find((y) => y.datei === d);
      expect([x.formLiterale, x.rgb + x.hex], `${d}: 0 Literale`).toEqual([0, 0]);
    }
    const mitBasis = alle.filter((d) => !NEU_SEIT_BASIS.includes(d));
    expect(Object.keys(fx.schnitte[SCHNITT].dateien).sort()).toEqual(mitBasis);
    expect(fixtureBefunde(fx, SCHNITT, mitBasis)).toEqual([]);
    expect(abgleichMitFixture(fx, SCHNITT, QUERSCHNITT_ZUORDNUNG, (d) => ohneWCrystalB(d, lies(d)))).toEqual([]);
    /* Basis: 40 Radius-Literale in der Zeile (24 in Teil 1, 16 in Teil 2). */
    const n = (d) => fx.schnitte[SCHNITT].dateien[d].literale.length;
    expect(TEIL1.map(n)).toEqual([10, 7, 4, 3]);
    for (const [d, k] of Object.entries(TEIL2)) expect(n(d), d).toBe(k);
  }, 60000);

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radiuswerte geändert, sonst byte-gleich zur Basis (25 Dateien der Zeile ohne Teil 2, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    /* Die acht Teil-2-Dateien rechnet v4-3b-querschnitt-2.test.js auf die Basis a9e524e5 zurück; dort ist auch belegt,
       dass a9e524e5 für alle Dateien außer den vier von Teil 1 byte-gleich zu 63a3469b ist. */
    const dateien = Object.keys(fx.dateien).filter((d) => !(d in TEIL2));
    /* W42 T1-5 (S2-28): -ansichtleiste.jsx (vorher 24); W107: schichtmodelle.jsx steht in der Fixture jetzt unter Plan/Dienstplan (byte-gleich, v4-3b-plan.test.js); vorher 25. */
    expect(dateien).toHaveLength(23);
    for (const d of dateien) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((QUERSCHNITT_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis`).toBe(fx.dateien[d].sha256);
    }
  });

  it("Feld- und ARIA-Attribute in Reihenfolge wie auf der Basis (Teil 1)", () => {
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(ohneP0aReifeNachtrag(d, ohneW196Nachtrag(d, ohneUngeprueftKennzeichnung(d, ohneW70Nachtrag(d, ohneTablet(d, ohneTabFix3(d, ohneFb71011(d, ohneWCrystalB(d, ohneWCrystalA(d, ohneW1111App(d, ohneB01Pb3605App(d, ohneCrystalIconsLandscape(d, ohnePr927App(d, ohnePr953DemoSitz(d, ohneW13BrSitz(d, ohneW2910D06(d, ohneWave8ThemeColor(d, lies(d)))))))))))))))))));   // CRYSTAL-ICONS-LANDSCAPE/W-CRYSTAL-A/B/FB7-10/11/TAB-FIX-3/Tablet/P0-A/W196/W70/W11-11/W-B01/PR927: dokumentierte Abweichungen; der Rest bleibt gleich der Basis
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation (alt, kante, Stufe, Token, Text, Attribut, Anzahl) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const basisSumme = (d) => fx.schnitte[SCHNITT].dateien[d].sha256;
    const mit = (datei, i, x) => ({ ...QUERSCHNITT_ZUORDNUNG,
      [datei]: QUERSCHNITT_ZUORDNUNG[datei].map((s, j) => (j === i ? { ...s, ...x } : s)) });
    expect(abgleichMitFixture(fx, SCHNITT, mit(FARBWAHL, 2, { alt: 12 }), (d) => ohneWCrystalB(d, lies(d))))
      .toEqual([`${FARBWAHL}: Farbpunkt: Auswahlfläche: Basis 10, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(APP, 7, { kante: 32 }), (d) => ohneWCrystalB(d, lies(d))))
      .toEqual([`${APP}: Seitenleiste: Kürzel 30×30: kante 32 nicht im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(DIAGRAMME, 0, { kante: 10 }), (d) => ohneWCrystalB(d, lies(d)))[0])
      .toBe(`${DIAGRAMME}: LinienDiagramm: Punkt 8×8 (aktiv 11×11): Basis 50 %, Tabelle alt 4 kante 10`);
    expect(abgleichMitFixture(fx, SCHNITT, { ...QUERSCHNITT_ZUORDNUNG, [GESTALT]: [] }, (d) => ohneWCrystalB(d, lies(d)))[0])
      .toBe(`${GESTALT}: Anzahl: Basis 1, Tabelle 0`);
    /* Eine falsche Stufe in der Tabelle ergibt nicht die Basis. */
    expect(sha256(rueckgerechnet(DIAGRAMME, mit(DIAGRAMME, 4, { stufe: "mittel" })).text)).not.toBe(basisSumme(DIAGRAMME));
    /* Ein anderer Token im Quelltext, ein geänderter Text oder ein geändertes Attribut ergibt nicht die Basis. */
    const q = lies(FARBWAHL);
    expect(sha256(rueckgerechnet(FARBWAHL, undefined, q.replace("var(--v4-r-mittel)", "var(--v4-r-gross)")).text))
      .not.toBe(basisSumme(FARBWAHL));
    expect(sha256(rueckgerechnet(FARBWAHL, undefined, q.replace("Farbe wählen", "Farbe waehlen")).text))
      .not.toBe(basisSumme(FARBWAHL));
    const a = q.replace("aria-expanded={offen}", "aria-expanded={!offen}");
    expect(sha256(rueckgerechnet(FARBWAHL, undefined, a).text)).not.toBe(basisSumme(FARBWAHL));
    expect(sha256(JSON.stringify(attributeIn(a)))).not.toBe(ATTRIBUTE_BASIS[FARBWAHL][1]);
    /* Regel: 9 → klein (1 px näher als mittel), 10 → mittel (Gleichstand → größere), 12 ≥ 11,5 → pille, 5 bei 17 → klein. */
    expect([regelStufe(9), regelStufe(10), regelStufe(12, 23), regelStufe(5, 17), regelStufe(8, 15)])
      .toEqual(["klein", "mittel", "pille", "klein", "pille"]);
  });

  it("Ausnahmen: wörtlich unverändert; Radien mit Kapsel-Effekt (nächste Stufe >= halbe Kante, alt < halbe Kante)", () => {
    for (const a of AUSNAHMEN) {
      expect(ohneKommentare(lies(a.datei)).split(a.stelle), `${a.datei}: ${a.stelle}`).toHaveLength(2);
      expect(a.grund.length, a.stelle).toBeGreaterThan(20);
      if (a.art === "fuss") {
        /* Ecken verschieden (oben 5, unten 2); der Fuß würde klein (8 px). */
        expect(regelStufe(a.alt), a.stelle).toBe("klein");
        expect(/"(\d+)px \1px (\d+)px \2px"/.exec(a.stelle).slice(1).map(Number), a.stelle).toEqual([5, a.alt]);
        continue;
      }
      if (a.art !== "form") continue;
      const stufe = regelStufe(a.alt, a.kante);
      expect(stufe, a.stelle).not.toBe("pille");
      expect(a.alt < a.kante / 2 && parseFloat(V4_RADIEN[stufe]) >= a.kante / 2, a.stelle).toBe(true);
    }
    expect(AUSNAHMEN.filter((a) => a.art === "form" || a.art === "fuss")).toHaveLength(5); /* W-CRYSTAL-B: CR12-122 App.jsx borderRadius 6->var(--v4-r-klein); vorher 6. */
    expect(AUSNAHMEN.filter((a) => a.art === "schatten")).toHaveLength(1);
    const fw = ohneKommentare(lies(FARBWAHL));
    expect(fw).toContain("var(--v4-flaeche)");
    expect(fw).toContain("var(--v4-line-stark)");
    expect(fw).toContain("var(--v4-schatten-blatt)");
    expect(fw).not.toMatch(/#fff|rgba\(0,0,0,\.12\)|rgba\(7,19,23/);
  });

  it("Farbliterale: kein Token mit nicht schlechterem Kontrast hell und dunkel (gemessen) — Ausnahme statt Ersatz", () => {
    const P = Object.fromEntries(THEMEN.map((t) => [t, v4AlsAltePalette(t)]));
    /* Post-Zähler (hell): #fff auf danger; die hellen Tokens flaeche/aufAkzent (#fffefa) liegen darunter. */
    const weiss = kontrastVon("#ffffff", P.hell.danger);
    /* V4-Tokens Version 2 (Designreferenz 2026-12-03): flaeche und aufAkzent waren hell reines Weiß (gleich stark wie das
       Literal). Version 4 (Crystal 1.5): beide sind warmes Off-White (#fffaf6/#fffdfb) und liegen wie in Version 1 wieder
       unter dem Literal; die festgeschriebene Ausnahme bleibt damit begründet (strenger als Version 2: kein Ersatz möglich).
       bg liegt weiter darunter. */
    for (const k of ["flaeche", "aufAkzent"]) expect(kontrastVon(P.hell[k], P.hell.danger), k).toBeLessThan(weiss);
    expect(kontrastVon(P.hell.bg, P.hell.danger), "bg").toBeLessThan(weiss);
    /* Auswahlfuge der Farbkachel: #fff gegen jede Kachel; C.flaeche ist dunkel deutlich schwächer. V4-Tokens Version 2:
       hell ist C.flaeche reines Weiß, also gleich stark (Version 1: knapp schwächer). */
    expect(PALETTE.some((c) => kontrastVon(P.dunkel.flaeche, c) < kontrastVon("#ffffff", c)), "dunkel").toBe(true);
    expect(PALETTE.some((c) => kontrastVon(P.hell.flaeche, c) < kontrastVon("#ffffff", c)), "hell (Version 4: Off-White)").toBe(true);
    /* Rand der ungewählten Kachel (rgba(0,0,0,.12) über der Kachel) gegen die Fläche: jeder Linien-/Steuerton ist für
       mindestens eine Kachel in mindestens einem Thema schwächer. */
    for (const k of ["line", "lineSoft", "lineStark", "steuer"]) {
      const schlechter = THEMEN.some((t) => PALETTE.some((c) =>
        kontrastVon(P[t][k], P[t].flaeche) < kontrastVon(mische("rgba(0,0,0,.12)", c), P[t].flaeche)));
      expect(schlechter, k).toBe(true);
    }
  });

  it("kein neuer Übergang (V4-2d), kein neuer Schatten: Teil 1 wie auf der Basis", () => {
    for (const d of TEIL1) {
      const q = ohneKommentare(ohnePerf1212(d, lies(d)));   // transition-property:none ist kein neuer Übergang
      expect((q.match(/transition/g) || []).length, d).toBe(UEBERGAENGE[d]);
      expect((q.match(/boxShadow/g) || []).length, d).toBe(SCHATTEN[d]);
    }
  });
});

describe("V4-3b Querschnitt Teil 1: Darstellung (echte Bausteine)", () => {
  it("Diagramme: Punkte und Schrittmarken pille, Tageskacheln klein; Balken und Abweichung bleiben (Ausnahme)", () => {
    const linie = renderToStaticMarkup(h(LinienDiagramm, { daten: [{ label: "a", y: 1 }, { label: "b", y: 3 }, { label: "c", y: 2 }] }));
    expect(radien(linie)).toEqual(Array(3).fill("var(--v4-r-pille)"));
    const schritte = renderToStaticMarkup(h(Schritte, { aktuell: 1, schritte: ["Bereich", "Modell", "Personal"] }));
    expect(radien(schritte)).toEqual(Array(3).fill("var(--v4-r-pille)"));
    const vorschau = renderToStaticMarkup(h(ModellVorschau, { modell: { tage: ["F", "S", "N", "-"], versatzTage: 0 }, tage: 8 }));
    expect(radien(vorschau)).toEqual(Array(8).fill("var(--v4-r-klein)"));
    const balken = renderToStaticMarkup(h(BalkenDiagramm, { daten: [{ label: "a", y: 1 }, { label: "b", y: 2 }] }));
    expect(radien(balken)).toEqual(["5px 5px 2px 2px", "5px 5px 2px 2px"]);
    const abw = renderToStaticMarkup(h(AbweichungsDiagramm, { zeilen: [{ n: "x", w: 2 }], wert: "w", name: (z) => z.n }));
    expect(radien(abw)).toEqual(["4px"]);
    for (const s of [linie, schritte, vorschau]) expect(s, "kein fester Radius").not.toMatch(/border-radius:\d/);
  });

  it("Sparkline: Endpunkt pille; Punkte (1 px), Säulen (2 px) und Legende des Bogens (3 px) bleiben (Ausnahme)", () => {
    const linie = renderToStaticMarkup(h(Sparkline, { daten: [1, 3, 2], beschriftung: "Verlauf" }));
    expect(radien(linie)).toEqual(["var(--v4-r-pille)"]);
    expect(linie).toContain(`box-shadow:0 0 0 1.5px ${v4AlsAltePalette("hell").flaeche}`);
    const punkte = renderToStaticMarkup(h(Sparkline, { art: "punkte", daten: ["ok", "warn"], beschriftung: "Punkte" }));
    expect(radien(punkte)).toEqual(["1px", "1px"]);
    const saeulen = renderToStaticMarkup(h(Sparkline, { art: "saeulen", daten: [1, 2], beschriftung: "Säulen" }));
    expect(radien(saeulen)).toEqual(["2px", "2px"]);
    const bogen = renderToStaticMarkup(h(Bogen, { segmente: [{ wert: 3, ton: "ok", label: "gut" }], zahl: "75 %", beschriftung: "Bogen" }));
    expect(radien(bogen)).toEqual(["3px"]);
  });

  it("Farbwahl: 30 Kacheln klein, Farbpunkt pille; Accessible Names und Zustand unverändert", () => {
    const wahl = renderToStaticMarkup(h(Farbwahl, { wert: PALETTE[0], onChange: () => {} }));
    expect(radien(wahl)).toEqual(Array(PALETTE.length).fill("var(--v4-r-klein)"));
    expect(wahl).toContain('role="group" aria-label="Farbe wählen"');
    expect((wahl.match(/aria-pressed="true"/g) || []).length).toBe(1);
    expect(wahl).toContain("border:3px solid var(--v4-flaeche)");
    expect(wahl).toContain("border:1px solid var(--v4-line-stark)");
    expect(wahl).not.toContain("#fff");
    const punkt = renderToStaticMarkup(h(Farbpunkt, { wert: PALETTE[1], onChange: () => {} }));
    expect(radien(punkt)).toEqual(["var(--v4-r-pille)"]);
    expect(punkt).toContain('aria-label="Farbe ändern" aria-expanded="false"');
  });

  it("App.jsx: die Stufen stehen im selben Stilobjekt wie vorher (Quelltext)", () => {
    const q = ohneKommentare(lies(APP));
    for (const s of [
      '{{ background: C.flaecheStill, borderRadius: "var(--v4-r-mittel)", padding: 14, fontSize: 12,',
      '{{ width: 25, height: 25, borderRadius: "var(--v4-r-klein)", cursor: fest ? "not-allowed" : "pointer",',
      '{{ width: 23, height: 23, borderRadius: "var(--v4-r-pille)", flexShrink: 0,',
      '{{ width: 220, height: 34, borderRadius: "var(--v4-r-klein)",',
      '{{ height: 92, borderRadius: "var(--v4-r-mittel)",',
      '{{ height: 240, borderRadius: "var(--v4-r-mittel)",',
      'padding: "12px 20px", borderRadius: "var(--v4-r-pille)",',
      '{{ width: 30, height: 30, borderRadius: "var(--v4-r-klein)", flexShrink: 0,',
      'minWidth: 15, height: 15,\n                borderRadius: "var(--v4-r-pille)", background: C.danger,',
    ]) expect(q, s).toContain(s);
  });
});
