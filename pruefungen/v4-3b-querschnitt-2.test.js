/* ==========================================================================
   V4-3b (dreizehnter Schnitt, Teil 2) — Zeile Querschnitt/Bausteine: übrige Form-Literale auf Radiusstufen

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung.
   Zuordnung wie Plan bis Querschnitt Teil 1 (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die
   nächste (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Teil 2 = die acht Dateien der Zeile, die nach Teil 1 (#466) noch Form-Literale haben, gemessen auf a9e524e5:
   handbuch 3, kommandoleiste 2, tourleiste 2, ringregler 2, ui/bausteine 2, ui/leisten 2, ui/ziehen 2,
   schrittleiste 1 = 16 Radien, 0 Schatten; dazu 4 Farbliterale (kommandoleiste 1, leisten 2, ziehen 1). Die übrigen
   Dateien der Zeile (auch bestaetigungstext, gestalt/icons, ui/scrollbereich) haben kein Form- oder Farbliteral.

   Ergebnis Teil 2: 15 Radien auf Stufen, 1 Radius bleibt als begründete Ausnahme (Kapsel-Effekt), alle 4 Farbliterale
   bleiben (kein Token mit nicht schlechterem Kontrast hell und dunkel, gemessen unten).

   Review #466 (H1): Der Kantenabgleich (kanteImKontext) nimmt bei einer Größe nach Zustand nur noch den letzten Zweig
   eines einfachen Ausdrucks auf oberster Ebene. Teil 2 hat keine Stelle „Größe nach Zustand mit Zahlradius“ (geprüft
   unten über alle Basis-Literale der Zeile); die einzige Größe nach Zustand der Zeile ist der Punkt des
   LinienDiagramms (Teil 1, Quelle "50%", Kreis bei jeder Größe).

   Beleg „nichts außer Radius“: Rückrechnung je Datei (alle 33 der Zeile) — der heutige Quelltext, mit den alten Werten
   aus der festen Tabelle zurückgesetzt, ergibt byte-gleich den Basis-Quelltext a9e524e5 (SHA-256 aus der Fixture, ohne
   Git). Die Basis von Teil 2 ist für alle Dateien außer den vier Dateien von Teil 1 byte-gleich zur Basis von Teil 1
   (63a3469b); so schließt die Kette an Teil 1 an. Dazu ein Attributwächter (Feld- und ARIA-Attribute in Reihenfolge).
   Grenze des Attributwächters (Hinweise aus #460/#463/#465/#466): Er erfasst Boolean- und Spread-Attribute,
   Stilschlüssel, className und onClick nicht; das deckt die Rückrechnung (byte-gleich) ab. In ui/ziehen.jsx und
   schrittleiste.jsx findet er kein Attribut (Liste leer); dort trägt nur die Rückrechnung.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { ohneCodexW2W3 } from "./codex-w2w3-nachtrag.mjs";   // Codex W2/G/W3-Integration, Kommentar dort
import { ohneCodexIntegration } from "./codex-integration-nachtrag.mjs";   // Codex-Integration App #214, Kommentar dort
import { ohneKleinkram1213 } from "./kleinkram-1213-nachtrag.mjs";   // 13.12.: kleine Befunde, Kommentar dort
import { ohneS2423A11y } from "./s24-23-a11y-nachtrag.mjs";   // S24-23: Fokus-Trap Schnellsuche/Sheet (Kommentar dort)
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
import { ohneZeittext } from "./zeittext-nachtrag.mjs";   // 12.12.: zweiter Abschnitt in Zeittexten, Kommentar dort
import { ohneSchriftNachtrag } from "./v4-schrift-nachtrag.js";   // V4-Tokens Version 2: Instrument Sans (Kommentar dort)
import { ohneW13BetreiberSitz } from "./w13-betreiber-sitz-nachtrag.mjs";   // Wave 13B (P1): App.jsx +11 Z. Betreiber-sitz zweifaktor/Sperrflags
import { ohneW12MobileA11y } from "./w12-mobile-a11y-nachtrag.mjs";   // W12-FIX-MOBILE-A11Y: tourleiste.jsx +13 Z., stil.js +11 Z.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare, zusammenfassung } from "../werkzeug/v4-inventar.mjs";
import { zeilenDeltaMeldung } from "./v4-querschnitt-diagnose.mjs";
import { Leer, Laden } from "../src/ui/bausteine.jsx";
import { Balken } from "../src/ui/leisten.jsx";
import { Schrittleiste } from "../src/ansichten/schrittleiste.jsx";
import Ringregler from "../src/ringregler.jsx";
import { PALETTE } from "../src/lib/fachlogik.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { V4_RADIEN, v4AlsAltePalette } from "../src/v4/tokens.js";
import { regelStufe, ladeBasisFixture, abgleichMitFixture, abgleichMitLiteralen, kanteImKontext, gitGegenprobe,
  fixtureBefunde, sha256, SCHNITTE, ansichtVon } from "./v4-radiusstufen.mjs";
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
import { ohneCr12LegacyCss } from "./cr12-legacy-css-nachtrag.mjs";   // CR-12-APP-FIX: App.jsx, kommandoleiste.jsx, leisten.jsx, gestalt/stil.js
import { ohneCrystalIconsLandscape } from "./crystal-icons-landscape-nachtrag.mjs";   // Tabler Icon-System & Landscape-Fix
import { ohneC16W03 } from "./c16-w03-telefonschale-nachtrag.mjs";   // Crystal 1.6 W-C03/D-06/D-07
import { ohneFcColormixRest } from "./fc-colormix-rest-nachtrag.mjs";   // FC-P2-COLORMIX-REST: @supports-Wächter für color-mix() in gestalt/stil.js
import { ohneFb71011 } from "./fb710-11-nachtrag.mjs";   // FC-P2-FB710-11: tabbar A11y, main-Label, BR-Kommentar k=5
import { ohneWCrystalB } from "./w-crystal-b-nachtrag.mjs";   // W-CRYSTAL-B: CR12-122/115, FB7-09/14/15
import { ohneWOp53Wp40A11y } from "./w-op-53-wp40-a11y-nachtrag.mjs";   // W-OP-53: WP-40 B4/B5 in ui/bausteine.jsx
import { ohneTablet } from "./tablet-nachtrag.mjs";
import { ohneSurgeW46App } from "./surge-w46-app-nachtrag.mjs";   // ag/tablet-gesamt-v1: TabletNavigation-Einhängung in src/App.jsx
import { ohnePr927App } from "./pr927-app-nachtrag.mjs";   // PR #927: W-B20 zweifaktor + W-B11 Personalakte key={person} in src/App.jsx + DEF-B-03 in src/gestalt/rahmen.jsx
import { ohnePr953DemoSitz } from "./pr953-demo-sitz-nachtrag.mjs";   // PR #953: demo-Durchreichung in sitz (src/App.jsx, 0 Zeilen)
import { ohneW13BrSitz } from "./w13-br-sitz-nachtrag.mjs";   // W13 / PR #1091: einheit-Durchreichung in sitz (src/App.jsx, 0 Zeilen)
import { ohneW2910D06 } from "./w29-10-d06-nachtrag.mjs";   // W29-10 / D-06: zugang={SP.zugangsdaten()} in App.jsx
import { ohneWave8ThemeColor } from "./wave8-theme-color-nachtrag.mjs";   // ID 77: theme-color-Parität in App.jsx (-1 Z.)
import { ohneP0aReifeNachtrag } from "./p0a-reife-nachtrag.mjs";   // P0-A: Anker + gehZu in App.jsx
import { ohneP0BausteineDisabled } from "./p0-bausteine-disabled-nachtrag.mjs";   // P0-QA-HARDEN: disabled-Durchreichung in ui/bausteine.jsx
import { ohneW209 } from "./w209-nachtrag.mjs";
import { ohneW214 } from "./w214-nachtrag.mjs";
import { ohneAbwesenheitEinteilungen } from "./abwesenheit-einteilungen-nachtrag.mjs";   // App.jsx Rückfrage vor Abwesenheit, +4 Zeilen, Kommentar dort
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
import { ohneVisFix1 } from "./w-vis-fix-1-nachtrag.mjs";   // W-VIS-FIX-1: tourleiste.jsx noprint-Klasse für @media print
import { ohneW1111App } from "./w1111-app-nachtrag.mjs";   // W11-11 (PR #1068): Standort-Auswahl je Einheit + aria-disabled an festen Rechten
import { ohneW4VisPolish } from "./w4-vis-polish-nachtrag.mjs";   // W4-VIS-POLISH (B3-F04/B3-F10)
import { ohneB01Pb3605App, B01_APP_ZEILEN } from "./b01-pb36-05-app-nachtrag.mjs";   // W-B01 (PB-36-05): merkmal-Selektor Qualifikationen
import { ohneWCrystalA } from "./w-crystal-a-nachtrag.mjs";   // W-CRYSTAL-A: Kopierdialog, RueckfrageHost, sys-theme-sync-webgl
import { ohneW2910TourAria } from "./w29-10-tour-aria-nachtrag.mjs";   // W29-10D: aria-modal="false" auf nicht-modaler TourLeiste
import { ohneCr04Vis } from "./cr04-vis-nachtrag.mjs";   // 20.12.: CR-04-VIS tourleiste.jsx + ui/bausteine.jsx, je 1 Stelle, Kommentar dort
import { ohneW61Uebergang } from "./w61-nachtrag.mjs";   // W61 B3-2 (Betreiberentscheidung 04.12. Nr. 4): App.jsx +4 Zeilen, Kommentar dort
/** Bewusste Abweichung (W3, Design-Abgleich nach Kennzahl 02 Handbuch, 2026-12-03): Kopf des Kapitels wie die Referenz —
 *  Zeile „Kapitel n · Dauer“ mit Pille „x von y erledigt“ (Kachelform) und halbfetter Titel. Zwei Zeilen ersetzt, keine
 *  Radien, keine Farben; Gestalt in uebersichten-stil.js (Tokens). Das Paar [neu, alt] (fixtures/handbuch-w3-abgleich.json)
 *  wird als Erstes wörtlich zurückgenommen (genau einmal). Inhalt: pruefungen/w3-abgleich.test.js. */
const NACHTRAG_W3_HB = JSON.parse(readFileSync(new URL("./fixtures/handbuch-w3-abgleich.json", import.meta.url), "utf8"));
const ohneW3Handbuch = (datei, t) => (datei !== "src/ansichten/handbuch.jsx" ? t : NACHTRAG_W3_HB.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`W3-Nachtrag in ${datei} nicht genau einmal`);
  return x.replace(neu, () => alt);
}, t));

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** V4-3d-B1 (bewusste, begründete Ausnahme vom Byte-Pin): src/ui/bausteine.jsx trägt seit B1 zusätzlich die Planzellen-Schrift
 *  (Hilfsfunktion planzellenSchrift, zwei Importe, ein Aufruf). Diese drei Stellen werden hier genau zurückgenommen; danach gilt
 *  der Pin unverändert (Rückrechnung = Basis a9e524e5). Fehlt eine der Stellen, ist das ein Fehler, kein stilles Durchwinken. */
const OHNE_B1 = [
  [/\/\* V4-3d-B1:[\s\S]*?\n\};\n/, ""],
  ['import { kontrastVon } from "../gestalt/lesbar.js";\nimport { istDunkel, lesbar, NUM } from "./thema.js";', 'import { lesbar, NUM } from "./thema.js";'],
  ["planzellenSchrift(da.farbe, 5.4)", "lesbar(da.farbe, 5.4)"],
];
const ohneB1 = (text) => OHNE_B1.reduce((t, [a, b]) => {
  const n = typeof a === "string" ? t.split(a).length - 1 : (t.match(a) || []).length;
  if (n !== 1) throw new Error(`V4-3d-B1-Ausnahme: Stelle ${String(a).slice(0, 40)} ${n}-mal gefunden (erwartet 1)`);
  return t.replace(a, () => b);
}, text);
const lies = (d) => {
  const t = ohneW13BetreiberSitz(d, ohneCodexIntegration(d, ohneCodexW2W3(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n"))));
  /* V4-Tokens Version 3: der Schichtfarben-Nachtrag (v4-schrift-nachtrag.js) wird vor der B1-Rücknahme entfernt. */
  return d === "src/ui/bausteine.jsx" ? ohneB1(ohneSchriftNachtrag(t)) : t;
};

/** WP-I16: Ausnahmeliste „neu seit der Basis, ohne Literale“: Dateien, die es auf der Basis nicht gab und deshalb nicht in der
 *  (historischen, unveränderten) Fixture stehen. Genau eine Datei, 0 Form-/Farbliterale (Test unten prüft beides). */
/* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die zehn Dateien dieser Liste und schichtmodelle.jsx stehen jetzt in ihren Zeilen und werden dort
   streng geprüft (befundeNeuW107); die Liste ist leer, die Prüfung unten stellt sicher, dass keine der elf hier bleibt. */
const NEU_SEIT_BASIS = Object.freeze(["src/ansichten/AltplanUploadPanel.jsx", "src/ansichten/BranchenregelwerkeEditor.jsx", "src/ansichten/rueckmeldungen.jsx", "src/ansichten/monatsklaerung.jsx", "src/ui/rueckfrage.jsx"]);   // 106/107 (13.12.) + W-CRYSTAL-A (20.12.) + W25-UI W17/W12 (25.12.): neue Dateien ohne Form-/Farbliterale

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Schnitt 1–11 und Querschnitt Teil 1, #466). */
const BASIS = "a9e524e5";
const SCHNITT = "Querschnitt/Bausteine (Teil 2)";
const TEIL1_SCHNITT = "Querschnitt/Bausteine (Teil 1)";
const ZEILE = "Querschnitt/Bausteine";
const HANDBUCH = "src/ansichten/handbuch.jsx";
const KOMMANDO = "src/ansichten/kommandoleiste.jsx";
const TOUR = "src/ansichten/tourleiste.jsx";
const RING = "src/ringregler.jsx";
const UIBAU = "src/ui/bausteine.jsx";
const LEISTEN = "src/ui/leisten.jsx";
const ZIEHEN = "src/ui/ziehen.jsx";
const SCHRITT = "src/ansichten/schrittleiste.jsx";
const TEIL2 = [HANDBUCH, KOMMANDO, TOUR, RING, UIBAU, LEISTEN, ZIEHEN, SCHRITT];
const TEIL1 = ["src/App.jsx", "src/ui/diagramme.jsx", "src/gestalt/bausteine.jsx", "src/ui/farbwahl.jsx"];

/** Feste Zuordnung je Stelle (Quelltextreihenfolge, ohne die Ausnahme). alt = Radius vorher (px); kante = kleinere
 *  Kante, falls fest; quelle = Schreibweise vorher, wenn nicht die Zahl. quadrat: "50%" an einem Element mit
 *  aspectRatio "1" (Kreis bei jeder Größe). kanteAusEltern: height "100%" der Spur (Kante im Stilobjekt davor). */
const QUERSCHNITT2_ZUORDNUNG = {
  [HANDBUCH]: [
    { wo: "Abschnitt: Haken-Knopf 26×26", alt: 8, kante: 26, stufe: "klein" },
    { wo: "Abschnitt: Schrittnummer 22×22", alt: 11, kante: 22, stufe: "pille" },
    { wo: "Kapitelliste: Kapitelmarke 22×22", alt: 11, kante: 22, stufe: "pille" },
  ],
  [KOMMANDO]: [
    { wo: "Kopf: Tastenhinweis Esc (kbd)", alt: 6, stufe: "klein" },
    { wo: "Treffer: Symbol 27×27", alt: 9, kante: 27, stufe: "klein" },
  ],
  [TOUR]: [
    { wo: "Kapitelknöpfe (Kapsel)", alt: 999, stufe: "pille" },
    { wo: "Hinweis am Kapitelende", alt: 8, stufe: "klein" },
  ],
  [RING]: [
    { wo: "Ring (Schieberegler, Seitenverhältnis 1)", alt: "50%", quadrat: true, quelle: '"50%"', stufe: "pille" },
    { wo: "Taste −/+ 34×34", alt: 9, kante: 34, stufe: "klein" },
  ],
  [UIBAU]: [
    { wo: "Leer: Symbolfläche 46×46", alt: 14, kante: 46, stufe: "mittel" },
  ],
  [LEISTEN]: [
    { wo: "Balken: Spur (Höhe 5)", alt: 3, kante: 5, stufe: "pille" },
    { wo: "Balken: Füllung (Höhe 100 % der Spur)", alt: 3, kante: 5, kanteAusEltern: true, stufe: "pille" },
  ],
  [ZIEHEN]: [
    { wo: "Begleiter am Zeiger", alt: 12, stufe: "mittel" },
    { wo: "Ziehhinweis (Kapsel unten)", alt: 999, stufe: "pille" },
  ],
  [SCHRITT]: [
    { wo: "Schrittmarke 26×26", alt: 13, kante: 26, stufe: "pille" },
  ],
};

/** Stufe der Regel für eine Stelle: "50%" am Quadrat ist genau die halbe Kante → pille (bei jeder Kante). */
const stufeDerRegel = (s) => (s.quadrat ? (s.alt === "50%" ? regelStufe(108, 216) : null) : regelStufe(s.alt, s.kante));

/** Sichtbare Änderungen (alt → neu): nur Stellen, deren alter Radius nicht schon auf der Stufe lag und keine Kapsel war. */
const SICHTBAR = [
  [KOMMANDO, "Kopf: Tastenhinweis Esc (kbd)", "6 px → 8 px"],
  [KOMMANDO, "Treffer: Symbol 27×27", "9 px → 8 px"],
  [RING, "Taste −/+ 34×34", "9 px → 8 px"],
  [UIBAU, "Leer: Symbolfläche 46×46", "14 px → 12 px"],
];

/** Begründete Ausnahmen (bleiben Literal; Folgepaket V4-3d, dort als offen eingetragen, nicht entschieden). */
const AUSNAHMEN = [
  { datei: ZIEHEN, art: "farbe", stelle: 'color: last.farbe ? schriftAuf(last.farbe, "#ffffff") : C.aufAkzent,',
    grund: "Schrift auf der Dienstfarbe beim Ziehen: aufAkzent/flaeche (#fffefa hell, dunkel ein Dunkelton) schwächer als #fff; seit 17.12. wählt schriftAuf() (lib/schrift-auf.js) Fast-Schwarz, wo Weiß unter 4,5:1 bleibt" },
];

/** Feld- und ARIA-Attribute in Quelltextreihenfolge (Name=Wert); wie v4-3b-querschnitt-1.test.js. */
const RE_ATTRIBUT = /\b(id|htmlFor|type|name|autoComplete|autoFocus|autoCapitalize|inputMode|role|aria-[a-z]+|placeholder|disabled|required|pattern|maxLength|minLength|tabIndex|onSubmit|onKeyDown)=(\{[^}]*\}|"[^"]*")/g;
const attributeIn = (text) => [...text.matchAll(RE_ATTRIBUT)].map((m) => `${m[1]}=${m[2]}`);
/** Basis a9e524e5 (LF): Anzahl und SHA-256 der Attributliste je Datei von Teil 2. */
const ATTRIBUTE_BASIS = {
  [HANDBUCH]: [6, "dfb94e6c55a862a1e5122192458564346bd9cec5bdb45a28ccd03f5396d2407f"],
  [KOMMANDO]: [18, "cd4582c55dea532980333deaf22678fedc22b77ffee7d46ce5edfa2d950826c4"],
  [TOUR]: [12, "1f29539b6ab67fa79697c3c123c70d0b10fdca78dcc80912055e65ec02173c8f"],
  [RING]: [13, "5b6eff46054e4e26231ed0a8a7e4b78959b134c43c097ccb4b9349d44f4e9164"],
  [UIBAU]: [19, "a9c2d46cc3cf2f949bfa8bc1e7749d6cef3869605c6ccd79831663b665f2d1d4"],
  [LEISTEN]: [7, "ca2b529957a8f5f9644fc552668d5a3c993de0b4d4089d6216e00ad0eb4c4aac"],
  [ZIEHEN]: [0, sha256("[]")],
  [SCHRITT]: [0, sha256("[]")],
};
/** Basis a9e524e5: Anzahl „transition“ und „boxShadow“ je Datei von Teil 2 (ohne Kommentare). */
const UEBERGAENGE = { [HANDBUCH]: 0, [KOMMANDO]: 0, [TOUR]: 2, [RING]: 1, [UIBAU]: 0, [LEISTEN]: 1, [ZIEHEN]: 2, [SCHRITT]: 0 };
const SCHATTEN = { [HANDBUCH]: 1, [KOMMANDO]: 0, [TOUR]: 1, [RING]: 0, [UIBAU]: 0, [LEISTEN]: 0, [ZIEHEN]: 2, [SCHRITT]: 0 };

/** Inline-Stufen (borderRadius: "var(--v4-r-…)") im Quelltext ohne Kommentare. */
const inlineStufen = (text) => [...ohneKommentare(text).matchAll(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g)].map((m) => m[1]);

/** Dokumentierte Abweichung von der Basis (Pin src/App.jsx, genehmigt 2026-12-01; docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.5):
    dieselben zwei Zeilen wie in v4-3b-querschnitt-1.test.js; vor der Rückrechnung ausdrücklich entfernt (jede genau einmal). */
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
/** W5 (2026-12-03): „Verwaltung → Betrieb“ ohne `protokoll` — zwei Zeilen lesen die fehlende Liste als leer (Begründung und
    gleiche Liste in v4-3b-querschnitt-1.test.js, APP_PIN_ERSETZT). Wörtlich zurückgesetzt, jede genau einmal. */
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
  if (datei !== "src/App.jsx") return text;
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

/** Heutiger Quelltext einer Datei mit den alten Werten der Tabelle zurückgesetzt. Stufen aus Teil 1 (schon auf der
 *  Basis a9e524e5) bleiben stehen; gezählt werden nur die ersetzten Stellen. */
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
/* SURGE-W104 (Safari/iPadOS): WebkitUserSelect: "none" neben userSelect: "none" in Ziehbar (kein Radius, keine Farbe, kein neuer Inline-Stil). */
const ohneSurgeW104Ziehen = (datei, text) => (datei !== "src/ui/ziehen.jsx" ? text : text.replace(
  'WebkitUserSelect: "none", userSelect: "none"',
  'userSelect: "none"',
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
function rueckgerechnet(datei, tabelle = QUERSCHNITT2_ZUORDNUNG, text = ohneHilfeNeutral(datei, ohneW4P14CtrlK(datei, ohneP28C04InfoTon(datei, ohneW26W11HilfeFrage(datei, ohneW1106HilfeFrage(datei, ohneW20Nachtrag(datei, ohneCr04Vis(datei, ohneCrystalSchale(datei, ohneP0BausteineDisabled(datei, ohneP0aReifeNachtrag(datei, ohneCrystal15R8R1(datei, ohneCrystal15Marke(datei, ohneTablet(datei, ohneTabFix3(datei, ohneCr12LegacyCss(datei, ohneFcColormixRest(datei, ohneFb71011(datei, ohneFb704Inert(datei, ohneWCrystalB(datei, ohneWCrystalA(datei, ohneVisFix1(datei, ohneW4VisPolish(datei, ohneW1111App(datei, ohneB01Pb3605App(datei, ohneCrystalIconsLandscape(datei, ohneC16W03(datei, ohneWOp53Wp40A11y(datei, ohneSurgeW104Ziehen(datei, ohneSurgeW43Stil(datei, ohnePr927App(datei, ohnePr953DemoSitz(datei, ohneW13BrSitz(datei, ohneW2910D06(datei, ohneW2910TourAria(datei, ohneWave8ThemeColor(datei, ohneW12MobileA11y(datei, lies(datei)))))))))))))))))))))))))))))))))))))) {
  text = ohneW2706Nachtrag(datei, ohneW42SheetA11y(datei, ohneFb703Dialogfokus(datei, text)));
  text = ohneTextabstand1213(datei, ohneLuecken1212(datei, ohneMeldung1213(datei, ohneKleinkram1213(datei, ohneTelefon1213(datei, ohneStempelhinweis(datei, ohneMeldungen1213(datei, ohneRueckmeldungen(datei, ohneIstZeiten1214(datei, ohneUngeprueftKennzeichnung(datei, text))))))))));
  const stellen = tabelle[datei] || [];
  let i = 0, ersetzt = 0;
  const aus = ohneSchriftNachtrag(ohneW8Nachtrag(datei, ohneRahmenNachtrag(datei, ohneAppPin(datei, ohneW3Handbuch(datei, ohneW35Scroll(datei, ohneW61Uebergang(datei, ohneW110Kopfband(datei, ohneW153Hinweis(datei, ohneW196Nachtrag(datei, ohneW197Nachtrag(datei, ohneW203Vertretung(datei, ohneW209(datei, ohneW214(datei, ohneAnwT031(datei, ohneAbwesenheitEinteilungen(datei, ohnePerf1212(datei, ohneRuheWarnung(datei, ohneFokus1212(datei, ohneZeittext(datei, ohneVerwerfen1212(datei, ohneTausch1212(datei, ohneDemo34(datei, ohneEinrichtung1213(datei, ohneLesefenster1213(datei, ohneGroesse1213(datei, ohneHoechst1212(datei, ohneProtokollrolle1213(datei, ohneDemoTestablauf(datei, ohneKonflikt409(datei, ohneBedienbarkeit(datei, ohneW30W13MobilA11y(datei, ohneLesbarkeit(datei, ohneTelefonFreigabe(datei, ohneBrGeltung(datei, ohneHilfeRegel(datei, ohneKontaktEingang(datei, ohneDemoRegistrierung(datei, ohneW11aNachtrag(datei, ohneW70Nachtrag(datei, ohneP2027W1Start(datei, ohneS2423A11y(datei, text)))))))))))))))))))))))))))))))))))))))))).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    if (!stellen.length) return m;
    const st = stellen[i++];
    if (!(st && st.stufe === stufe)) return m;   // Fehler fällt über die Prüfsumme auf
    ersetzt++;
    return `borderRadius: ${st.quelle || st.alt}`;
  });
  return { text: aus, ersetzt };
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
/** Größe nach Zustand mit Zahl im letzten Zweig (`width: a ? 11 : 8`). */
const RE_ZUSTANDSGROESSE = /\b(?:width|height):\s*[^,{}()?:\n]*\?\s*([\d.]+)\s*:\s*([\d.]+)/;

describe("V4-3b Querschnitt Teil 2: Messung", () => {
  it("Zeile: Form-Literale 24 → 9, Farbliterale 10; Form 18/24 → 21/24, „voll V4“ 9/24 → 13/24; Inline-Stile 428, Dialog 12", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[ZEILE];
    expect([e.dateien, e.sichtbar, e.zeilen], e.zeilen === 13108 ? undefined : zeilenDeltaMeldung(inv, ZEILE, 13108, WURZEL)).toEqual([36, 27, 13108]); /* W1-C E-26: +254 Z. netto src/ansichten/AltplanUploadPanel.jsx (308 ins / 54 del, 0 neue Inline-Stile/Farb-/Formliterale/Dialoge); vorher 12854. */ /* Rel A E-26: +460 Z. netto src/ansichten/AltplanUploadPanel.jsx (468 ins / 8 del); vorher 12394. */ /* Release D: +12 Z. src/ansichten/BranchenregelwerkeEditor.jsx (quellenKlassifikationServer T1–T10, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 12382. */ /* OP09 (01.01.2027): +3 Z. src/App.jsx (Import SlaWartung/Wartungshinweis, Mount in Betrieb und Desktop-main; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11942. */ /* W43-A3: +41 Z. BranchenregelwerkeEditor.jsx (dynamische Regelregister-/Not-Aus-Spiegelung, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11901. */ /* Codex W2 81: +11 Z. src/ui/dialogfokus.js (dialogStapel); vorher 11890. */ /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx (42 Z.); vorher [37, 28, 11932]. */ /* W37 (App #209): +114 Z. BranchenregelwerkeEditor.jsx, +4 Z. hilfe-frage.jsx (AltplanUploadPanel.jsx +0; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11814. */ /* W32-T9: +11 Z. BranchenregelwerkeEditor.jsx (versorgungsform strikt, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11803. */ /* W26-09: +26 Z. BranchenregelwerkeEditor.jsx (freigabeBereitschaft in Server-Diagnose, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11770. /* W30-W13 (FB7-20): +7 Z. src/ui/dialogfokus.js -> 11803 */ /* W22a: +4 Z. App.jsx (TarifbindungKarte), +3 Z. AltplanUploadPanel.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11408. */ /* W18-02: BranchenregelwerkeEditor.jsx +157 Z. netto (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11251. */ /* W13-BL-BRANCHEN-FIXES: BranchenregelwerkeEditor.jsx +45 Z. netto (Branchenisolation: neutraler ArbZG-Start, Tabs/Register/§ 34a nach gruppe; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 11195. */ /* W12-FIX-MOBILE-A11Y: tourleiste.jsx +13 Z., gestalt/stil.js +11 Z.; vorher 11171. */ /* W11-11 (PR #1068): +13 Z. src/App.jsx; vorher 11158. */ /* W11-10 (PR #1064): +198 Z. netto in src/ansichten/AltplanUploadPanel.jsx (berechneUploadPruefstatus, Warnungscodes, Befund-Boxen, explizite Prüf-Checkbox; +7 Inline-Stile, 0 neue Farb-/Formliterale/Dialoge); vorher 10960. */ /* W11-06: hilfe-frage.jsx +19 Z. (hilfeFehlerText/keinTreffer); vorher 10941. */ /* W11-19 (PB-35 S1 Editor-UX): +16 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (bestaetigungRef Fokus/Scroll, hatUngueltigeRoheingabe auf Speichern/Export, tabTaste Fokus-Schutz bei ungespeicherten Änderungen, paketAuswahl-Sync; 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10925. */ /* UX-Fixes: rueckmeldungen.jsx +21 Z., hilfe.jsx -1 Z.; vorher 10905. */  /* PB-35 Bundesland/AVR-Regionenregister: +27 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10878. */ /* ID 77 theme-color: -1 Z. App.jsx (v4ThemeColorMetasSetzen); vorher 10879. */ /* PB-35-Demo-Banner: +10 Z. netto in src/ansichten/BranchenregelwerkeEditor.jsx (dauerhaftes Demo-Read-Only-Hinweisfeld, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10869. */ /* ALT-07 (PR #944): +297 Z. netto in src/ansichten/AltplanUploadPanel.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10572. */ /* Crystal 1.6 W-C03/D-06/D-07 (PR #942): +88 Z. netto (gestalt/stil.js, tourleiste.jsx). */ /* PR #931 +45 Z. BranchenregelwerkeEditor.jsx + W-KIM-04 +6 Z. App.jsx; betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* PR #928 + PR #927: W-B02 +154 Z. BranchenregelwerkeEditor.jsx (§ 113c-Richtwertfelder) + W-B01 +6 Z. src/App.jsx + PR #927 (+2 Z. src/App.jsx, +1 Z. src/gestalt/rahmen.jsx); vorher 10270. */ /* W-B01 (PB-36-05): +6 Z. src/App.jsx (merkmal-Selektor Qualifikationen, 0 Farb-/Form-/Inline-Literale); vorher 10270. */ /* W4-P14 (ID 78/81): +3 Z. src/App.jsx (kmdAktivRef gegen Ctrl+K-Schlucken bei zeigeMobil/istBetreiber; 0 Farb-/Form-/Inline-Literale); vorher 10267. */ /* P14 (ID 78/79/81): +37 Z. src/ui/dialogfokus.js (istFokusierbar/imGesperrtenFieldset inkl. Ahnenketten-display:none, checkVisibility, visibility:hidden und legend-Ausnahme; 0 Farb-/Form-/Inline-Literale); vorher 10230. */ /* Wave-28 (PB-35 UI): +190 Z. netto in BranchenregelwerkeEditor.jsx (0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 10040. */ /* PB-35-P1+REV14C: +10 Z. App.jsx, +215 Z. BranchenregelwerkeEditor.jsx (0 neue Farb-/Form-/Inline-Literale); vorher 9815. */ /* PROD-20: +22 Z. App.jsx (mitChunkErholung + AnsichtFehlerSchutz, 0 neue Farb-/Form-/Inline-Literale); vorher 9793. */ /* Wave-25W (PROD-04/PROD-07): +62 Z. AltplanUploadPanel.jsx, +4 Z. BranchenregelwerkeEditor.jsx, 0 neue Farb-/Formliterale; vorher 9727. */ /* SURGE-W46/W43: +108 Z. App.jsx, +3 Z. gestalt/stil.js, 0 neue Farb-/Form-/Inline-Literale; vorher 9616. */ /* P36-W02: +117 Z. netto (AltplanUploadPanel.jsx, 0 neue Inline-Stile/Farb-/Formliterale); vorher 9499. */ /* Wave-25H: +215 Z. netto (AltplanUploadPanel.jsx / BranchenregelwerkeEditor.jsx, 364 ins / 149 del, 0 neue Farb-/Formliterale); vorher 9284. */ /* P28-C01/C02: +373 Z. in AltplanUploadPanel.jsx & BranchenregelwerkeEditor.jsx; vorher 8911. */ /* W25-UI: +790 Z. AltplanUploadPanel.jsx, +827 Z. BranchenregelwerkeEditor.jsx, +3 Z. App.jsx; vorher [35, 26, 7291]. */ /* W-OP-53 (WP-40 B4/B5): +6 Z. src/ui/bausteine.jsx; vorher [35, 26, 7285]. */ /* M22 W12: +1 Z. src/ui/bausteine.jsx (hatAktiv); vorher [35, 26, 7284]. */ /* CRYSTAL-ICONS-LANDSCAPE: -54 Z. gestalt/icons.jsx - 1 Z. gestalt/stil.js + 1 Z. App.jsx + 1 Z. rahmen.jsx; vorher [35, 26, 7337]. */ /* W-CRYSTAL-A: +rueckfrage.jsx (228 Z.) + 38 Z. App.jsx + 1 Z. KiAntwort-Kommentar; vorher [34, 25, 7070]. */ /* W4-VIS-POLISH (B3-F04): +2 Zeilen App.jsx; vorher 7068. */ /* W-CRYSTAL-B: +41 Zeilen (bausteine.jsx +21, rahmen.jsx +19, leisten.jsx +1); vorher 7019. */ /* FB6-14 (20.12.2026): +4 Zeilen App.jsx; vorher 7019. */ /* FB7-04 (20.12.): +4 Zeilen kommandoleiste.jsx (hintergrundInertSetzen + dialogRef); vorher 7019. */ /* PR764-RUN3-FIX: -82 Zeilen App.jsx (-80 TC-Shell-CSS in tablet-crystal.css, +2 eigenes <main>, -4 desktopStart/desktopKopf inline fuer crystal-schale-leiste); vorher 7101. */ /* PR766+PR764: +1 Zeile App.jsx (data-ansicht={aktiveView}). */ /* TAB-FIX-3: +72 Zeilen App.jsx; vorher 7028. */ /* FB7-10/11: +1 Zeile App.jsx (aria-current auf tabbar-Knopf). */ /* FC-P2-COLORMIX-REST: +9 Zeilen gestalt/stil.js (@supports-Wächter). */ /* CR-12-APP-FIX: -1 kommandoleiste.jsx, -1 ui/schriftart.js; kombiniert mit PR #765 (7020). */ /* S24-23: +10 Zeilen kommandoleiste.jsx (dokumentweiter keydown-Listener, s24-23-a11y-nachtrag.mjs); vorher 7010. */ /* FB7-03 (20.12.): +4 Zeilen netto (hintergrundInertSetzen nach ui/dialogfokus.js + Aufrufe + Re-Export in ui/leisten.jsx); vorher 7006. */ /* FB6-08 (20.12.2026): +2 Zeilen App.jsx (Import + Render BetreiberDienstmodelle); vorher 7004. */ /* TAB-CI-FIX: +68 Zeilen App.jsx (ag/tablet-gesamt-v1 TabletNavigation, pruefungen/tablet-nachtrag.mjs); vorher 6936. */ /* CR15-B: +3 Zeilen App.jsx (MarkenLockup), +2 Zeilen ui/logo.jsx; vorher 6931. */ /* Crystal-R8 R2a: +8 Zeilen App.jsx (W10 meldeTimerRef clearTimeout); vorher 6923 (R1). */ /* W62-W65 Sammelintegration (19.12.2026): +7 Zeilen App.jsx; vorher 6885. */ /* Crystal 1.5 Schale 16.12. (crystal-schale-nachtrag.mjs): +57 Zeilen (App.jsx, gestalt/rahmen.jsx, marke.jsx, ui/logo.jsx, main.jsx), kein Stil, keine Form-/Farbliterale; vorher 6828. */ /* 19.12. (W42-SHEET-INERT-A11Y): +45 Zeilen src/ui/leisten.jsx (hintergrundInertSetzen mit Referenzzähler, kein Stil, keine Form-/Farbliterale; w42-sheet-a11y-nachtrag.mjs); vorher 6783. */ /* 18.12. (W13-B): +5 Zeilen src/ansichten/monatsklaerung.jsx (laeuft-State gegen Doppel-Submits in senden), kein Stil, keine Form-/Farbliterale; vorher 6778. */ /* 18.12. (W9-B): +4 Zeilen src/ansichten/rueckmeldungen.jsx (laeuft-State gegen Doppel-Submits in Bearbeiten), kein Stil, keine Form-/Farbliterale; vorher 6774. */ /* 18.12. (F32): +2 Zeilen src/App.jsx (BrGeltungHinweis; Rückrechnung br-geltung-nachtrag.mjs); vorher 6772. */ /* 18.12. (WP-21 Teil 8): +8 Zeilen ui/geraete.js (Liste der Betreiberansichten, Stilregeln Regler, E-Mail-Verweis, Zusammenfassung, Adressumbruch; Rückrechnung telefon-freigabe-nachtrag.mjs), kein Radius, keine Form-/Farbliterale; vorher 6764. */ /* 17.12. (WP-21 Teil 7): +32 Zeilen (ui/geraete.js: Stilblock Betrieb-Matrix, gestapelte Tabellen, Schrittleiste, Listen der Ansichten; ansichten/betreiberrechnungen.jsx +1 Import; Rückrechnung telefon-freigabe-nachtrag.mjs und telefon-teil7-nachtrag.mjs), kein Radius, keine Form-/Farbliterale; vorher 6732. */ /* 17.12. (WP-21 Teil 6): +39 Zeilen ui/geraete.js (Stilblock Telefonfreigabe und Liste der Ansichten, telefon-freigabe-nachtrag.mjs), kein Radius; Rest wie zuvor: 17.12. (nutzerablaeufe-2): +1 Zeile ansichten/monatsklaerung.jsx (Import werName; Abbrechen verwirft die Eingaben), kein Stil, keine Form-/Farbliterale; vorher 6692. */ /* 17.12.: +12 Zeilen ansichten/monatsklaerung.jsx (sichtbare Begründung, Verlauf; Beschriftung mit Field), kein Inline-Stil; vorher 6680. */ /* 17.12.: +23 Zeilen dialogfokus.js/leisten.jsx (Fokusrückgabe, bedienbarkeit-nachtrag.mjs), kein Stil; vorher 6657. */ /* 17.12.: +2 Zeilen App.jsx (Branchenmodule in Planen, planung-ansicht.js), kein Stil; vorher 6655. */ /* 17.12.: +monatsklaerung.jsx (61 Zeilen, Token direkt) */ /* 14.12. (ist-ungeprueft-nachtrag.mjs): +1 Zeile App.jsx (Begleitdatei im Ausgabefenster), kein Stil; vorher 6593. */ /* Rückmeldungen 13.12. (rueckmeldung-106-nachtrag.mjs). */ /* Stempelhinweis 13.12.: +2 Zeilen App.jsx (stempelhinweis-1213-nachtrag.mjs). */ /* Lesefenster: +2. Telefon-1213: +28. WP-48 Größenwarnung: +1. Meldung/Einrichtung 13.12. (meldung-1213-nachtrag.mjs): +17 Zeilen App.jsx; vorher 6309. */ /* plus Zugangsliste +3 (v4-rahmen-nachtrag.mjs) */ /* Tausch-1212 (Nachtrag pruefungen/tausch-1212-nachtrag.mjs): +4 Zeilen App.jsx (Import, Zähler offene Schichten), kein Stil; vorher 6287. */ /* Abschluss-Bediendurchgang 12.12. (ruhewarn-nachtrag.mjs): +4 Zeilen App.jsx (kein Rückgängig nach Serverwegen), kein Stil; vorher 6283. */ /* Eigensperre 12.12. (v4-rahmen-nachtrag.mjs): +3 Zeilen App.jsx (Import, Einhängung), kein Stil; vorher 6280. */ /* Einwilligung-1212 (Nachtrag pruefungen/einwilligung-1212-nachtrag.mjs): +1 Zeile ui/leisten.jsx (Merker auch beim Klick auf [data-aendert]); kein Stil, keine Form-/Farbliterale; vorher 6279. */ /* Frage-1212 (Nachtrag pruefungen/frage-1212-nachtrag.mjs): +7 Zeilen ui/dialogfokus.js (useEntwurf); kein Stil, keine Form-/Farbliterale; vorher 6272. */ /* Eingaben verwerfen (Nachtrag pruefungen/verwerfen-1212-nachtrag.mjs): +43 Zeilen (ui/dialogfokus.js Merk-Regel und Hook, ansichten/fenster.jsx Rückfrage, ui/leisten.jsx); ein Inline-Stil, keine Form-/Farbliterale; vorher 6228. */ /* Fokusführung der Dialoge (Nachtrag pruefungen/fokus-1212-nachtrag.mjs): netto +2 Zeilen; davor Zweiter Reiter beim Stempeln: +1 Zeile App.jsx; davor Ruhezeit-Warnung geteilter Dienst (Nachtrag pruefungen/ruhewarn-nachtrag.mjs): +4 Zeilen App.jsx; vorher 6221. */ /* perf-1212 (Nachtrag pruefungen/perf-1212-nachtrag.mjs): +2 Zeilen App.jsx, +4 Zeilen gestalt/stil.js; vorher 6215. */ /* Abwesenheit und Einteilungen (Nachtrag pruefungen/abwesenheit-einteilungen-nachtrag.mjs): +4 Zeilen App.jsx (Import, Zustand, Einhängung der Rückfrage); kein Stil, keine Form-/Farbliterale; vorher 6211. */ /* ANW-T03-1 (Nachtrag pruefungen/anw-t03-1-nachtrag.mjs): +2 Zeilen App.jsx (Leiste „Nicht gespeichert“ als BlattHinweis), +17 Zeilen ui/leisten.jsx (Kontext BlattHinweis nur im obersten Blatt, Auslöser vor den Effekten der Kinder festgehalten, Ereignis beim Schließen; Review B1); kein Stil, keine Form-/Farbliterale; vorher 6192. */ /* W214 (N-09; Nachtrag pruefungen/w214-nachtrag.mjs): +4 Zeilen App.jsx (Import und Mount der Karte Art der Vertretung; kein Stil, keine Form-/Farbliterale); vorher 6188. */ /* W203 (A-6, Koordinator 05.12.; Nachtrag pruefungen/w203-nachtrag.mjs): +2 Zeilen App.jsx (Navigation nach der erfassten Vertretung; kein Stil, keine Form-/Farbliterale); vorher 6186. */ /* W197 B4 (F33, Koordinator; Nachtrag pruefungen/w197-nachtrag.mjs): +2 Zeilen src/ansichten/tourleiste.jsx (Kommentar und Rückgabe null ohne Personenbezug; kein Stil, keine Form-/Farbliterale, kein Attribut); vorher 6184. */ /* W196 (F31 b Oberfläche, Koordinator; Nachtrag pruefungen/w196-nachtrag.mjs): +29 Zeilen App.jsx (Grundfeld für den Plan-Nachtrag aus Fenster, Field, Btn und Textfeld `inp`; keine Form-/Farbliterale, Inline-Stile nur in der zurückgerechneten Stelle); vorher 6155. */ /* W153 (Koordinator, zu W151; Nachtrag pruefungen/w153-nachtrag.mjs): +2 Zeilen App.jsx (Ausgabefenster: Hinweis als Lesetext, ohne Kopierfeld; kein Inline-Stil, keine Form-/Farbliterale); vorher 6153. */ /* W110 Kopfband (Koordinator 04.12.2026; Nachtrag pruefungen/w110-nachtrag.mjs): +12 Zeilen src/gestalt/stil.js (Kopf am Seitenanfang durchsichtig wie die Referenz, beim Scrollen Glas; kein Radius, keine Farbe, kein Inline-Stil); vorher 6141. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher [43, 34, 8580]. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 42, 33, 8436. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 41, 32, 8320); W35 (D15/WP-40, 2.4.11): +10 Zeilen src/ui/scrollbereich.jsx (scroll-padding-left an klebender erster Spalte, NACHTRAG_W35_SCROLL; ohne Form-/Farbliterale, kein Inline-Stil) 8310 → 8320; R15/A-6 W19: +35 Zeilen ki-steuerung.jsx ohne Form-/Farbliterale (8275 → 8310, Begründung wie Teil 1); W3 Review W14 L-1 (Personenzeilen nach Server-Sicht): +4 Zeilen monatsplan-personen.jsx, nur Kommentar und Filter, ohne Stil (8271 → 8275); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 40, 31, 8176); W6b Review W14 L-4 und Entscheidung (4) Option A: +14 Zeilen src/konto.jsx (8162 → 8176); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 39, 30, 8087); W6b E-16 Oberfläche (Auftrag Koordination 2026-12-03, Zweig w6b/zweifaktor-ui, pruefungen/e16-zweifaktor-oberflaeche.test.js): +99 Zeilen src/konto.jsx (Einrichtungsweg bei zweifaktor „einrichten“, Gerätewechsel am Konto; nur Tokens F.* und die vorhandenen knopfStil/verweisStil, keine Form-/Farbliterale); 7988 → 8087. W8 Designumsetzung (w8-nachtrag.mjs, mit W3 abgestimmt): +4 Zeilen handbuch.jsx (Kachelraster, Umschalter), −8 Zeilen hilfe.jsx (Kopfkarten statt „Selbst nachsehen“); 7992 → 7988 (gemessen nach dem Merge). W7-Einhängung (Koordinator 2026-12-03, v4-rahmen-nachtrag.mjs): +2 Zeilen App.jsx (Betriebsrat-Modulsicht „brmodule“); 7990 → 7992. W3 Rahmen-Auftrag (v4-rahmen-nachtrag.mjs): −10 Zeilen gestalt/rahmen.jsx (Rückgängig und Ansicht ins Konto-Menü); 8000 → 7990. W3 Pillen genau mittig (v4-rahmen-nachtrag.mjs): +1 Zeile gestalt/rahmen.jsx (Gruppe „kopf-rechts“, schließendes div); 7999 → 8000. W3 App-Rahmen nach der Designreferenz (v4-rahmen-nachtrag.mjs): +2 Zeilen App.jsx (Rahmenschicht), +3 Zeilen gestalt/icons.jsx (haus, regler, Kommentar); 7994 → 7999. W3: +2 Zeilen App.jsx (Ansicht „module“, offener Punkt 1; 7992 → 7994). W5 neue Wiederherstellungscodes: +78 Zeilen src/konto.jsx (7914 → 7992). W3: +2 Zeilen App.jsx (M-UI-1; 7912 → 7914). W5 zweiter Faktor am Konto: +102 Zeilen src/konto.jsx (7810 → 7912).  W6b Passwort zurücksetzen: +94 Zeilen src/konto.jsx (7716 → 7810).  W5 Konto auf der Anmeldeseite (Registrierung, Konto-Anmeldung, Testbetrieb anlegen; Auftrag Koordinator): +src/konto.jsx, 283 Zeilen, ohne Form-/Farbliterale (Radien über var(--v4-r-*), Farben über F.*) (vorher 38/29/7433);  Pin App.jsx (genehmigt 2026-12-01): +2 Zeilen App.jsx (7430 → 7432); KI-Steuerung Bedienweg: +3 Zeilen planer-steuerung.jsx (Einhängepunkt ki-grundlagen.jsx; 7427 → 7430); A2 Import-Schichtzyklus: +import-schicht.jsx, +161 Zeilen (vorher 37/28/7266);  B-4 Schritt 2 (bewusste Abweichung, Betreiberfreigabe 2026-11-29): +8 Zeilen planer-vorschlag.jsx (Fortschrittsanzeige, Berechnung abbrechen, Aufräumen beim Verlassen der Ansicht; 411 → 419, 7258 → 7266); WP-I8 Verdrahtung: +42 Zeilen planer-vorschlag.jsx (369 → 411, 7216 → 7258); WP-I7 Review #616: +5 Zeilen planer-vorschlag.jsx (364 → 369, 7211 → 7216); WP-I7 Vor-Freigabe-Härtung: +47 Zeilen planer-vorschlag.jsx (317 → 364, 7164 → 7211); WP-I7 Stufe 3: +planer-vorschlag.jsx, +317 Zeilen (vorher 36/27/6847); Planer-Oberfläche Stufe 2: +64 Zeilen planer-steuerung.jsx (6783 → 6847); WP-I16: +ki-steuerung.jsx (vorher 33/24/6408); WP-I7 Teil 6: +anheftungen.jsx (vorher 34/25/6562); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx, anheftungen.jsx 46 → 119 Zeilen (vorher 35/26/6608); WP-I7 Teil 7: +5 Zeilen anheftungen.jsx (6773 → 6778); Zielgröße-Fix (CI #606): +5 Zeilen anheftungen.jsx (6778 → 6783) ; plus 2026-12-02: +1 Zeile ki-steuerung.jsx (Kommentar, KI_STEUERUNG_PROZESS an) */ /* W13B #1092: +11 Zeilen (betreiber-2fa.jsx / App.jsx) -> 11251 */ /* E26-3: +364 Z. AltplanUploadPanel.jsx -> 12382 */ /* BT-5: +73 Z. src/ansichten/BranchenregelwerkeEditor.jsx (Einbindung BranchenTarifAssistent inkl. BT-3-Felder, 0 neue Farb-/Form-/Inline-Literale/Dialoge); vorher 12309. */
    expect(e.formLiterale).toBe(6); /* W4-VIS-POLISH (B3-F04): +2 Zeilen App.jsx; vorher 7068. */ /* W-CRYSTAL-B: CR12-122 App.jsx (-1) und CR12-115 ui/bausteine.jsx (-1); vorher 8. */ /* CR-12-APP-FIX: farbwahl.jsx (-1); vorher 9. */
    expect(e.farbLiterale).toBe(3); /* FB7-10: App.jsx tabbar-Zähler #fff auf Crystal-Token; vorher 4. */ /* CR-12-APP-FIX: farbwahl.jsx (-3), kommandoleiste.jsx (-1), leisten.jsx (-2); vorher 10. */
    expect(e.farbrein).toBe(25); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx; vorher 26. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (0 Farbliterale); vorher 24. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (0 Farbliterale); vorher 23. */ /* CR-12-APP-FIX: +farbwahl.jsx, +kommandoleiste.jsx, +leisten.jsx; vorher 20. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 29. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 28. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 27); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 26); E-14 W8: +resturlaub-hinweise.jsx (vorher 25); W5: +src/konto.jsx (vorher 24);  A2: +import-schicht.jsx (vorher 23);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 22); WP-I16: +ki-steuerung.jsx (vorher 19); WP-I7 Teil 6: +anheftungen.jsx (vorher 20); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 21) */
    expect(e.formErreicht).toBe(24); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx; vorher 25. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (overlayDirekt); vorher 23. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (über Baustein, 0 Form-/Farbliterale); vorher 22. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 31. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 30. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 29); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 28); E-14 W8: +resturlaub-hinweise.jsx (Overlay über Baustein; vorher 27); W5: +src/konto.jsx (Radien über var(--v4-r-*); vorher 26);  A2: +import-schicht.jsx (Overlay über Baustein; vorher 25);  WP-I7 Stufe 3: +planer-vorschlag.jsx (Über Baustein, voll V4; vorher 24); WP-I16: +ki-steuerung.jsx (Über Baustein, voll V4); vorher 21; WP-I7 Teil 6: +anheftungen.jsx (vorher 22); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 23) */
    expect([e.overlayDirekt, e.ueberBaustein, e.tokenDirekt]).toEqual([14, 4, 6]); /* W42 T1-5 (S2-28): -ansichtleiste.jsx (ueberBaustein); vorher [14, 5, 6]. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (overlayDirekt); vorher [12, 5, 6]. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (overlayDirekt); vorher [11, 5, 6]. */ /* Crystal-R8 R1: hilfe.jsx a.btn-primary direkt (+1/-1, formErreicht=22 unverändert); vorher [10, 6, 6]. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher [10, 13, 8]. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale): Form über Baustein; vorher 10, 12, 8. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); über Bausteine (vorher 10, 11, 8); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher [10, 11, 7]); E-14 W8: +resturlaub-hinweise.jsx (Card, vorher [10, 10, 7]); W5: +src/konto.jsx (Token direkt, vorher [10, 10, 6]);  A2: +import-schicht.jsx (Card, vorher [10, 9, 6]);  WP-I7 Stufe 3: +planer-vorschlag.jsx (Card, vorher [10, 8, 6]); vorher [10, 5, 6]; WP-I7 Teil 6: +anheftungen.jsx (Card); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (Card, vorher [10, 7, 6]) */
    /* Ohne V4-Form bleiben drei Dateien ohne jedes Form- oder Farbliteral (nichts umzustellen; Hebung ist V4-3c). */
    expect(e.ohneForm).toEqual(["src/ansichten/bestaetigungstext.jsx", "src/gestalt/icons.jsx", "src/ui/scrollbereich.jsx"]);
    /* „voll V4“ = Form und Farbe ohne Literale; Inline-Stile zählen nicht (separat: 428, V4-3d). Voll werden handbuch,
       tourleiste, ringregler, schrittleiste; kommandoleiste, leisten, ziehen (Farbe) und ui/bausteine (Radius) nicht. */
    expect(e.voll).toBe(20); /* W42 T1-5 (S2-28): -src/ansichten/ansichtleiste.jsx; vorher 21. */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (0 Form-/Farbliterale); vorher 19. */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (0 Form-/Farbliterale); vorher 18. */ /* W-CRYSTAL-B: +ui/bausteine.jsx (CR12-115); vorher 17. */ /* CR-12-APP-FIX: +farbwahl.jsx, +kommandoleiste.jsx, +leisten.jsx; vorher 14. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 23. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 22. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); voll V4 (vorher 21); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 20); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 19); W5: +src/konto.jsx (vorher 18);  A2: +import-schicht.jsx (vorher 17);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 16); vorher 13; WP-I16 14; WP-I7 Teil 6: +anheftungen.jsx (15); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx */
    expect(e.inlineStil).toBe(495); /* Rel A E-26: +13 Inline-Stile in src/ansichten/AltplanUploadPanel.jsx (43→56, nur var(--v4-*)-Tokens, 0 Farb-/Formliterale); vorher 482. */ /* W42 T1-5 (S2-28): -5 Inline-Stile durch Entfernung von src/ansichten/ansichtleiste.jsx; vorher 487. */ /* W11-11 (PR #1068): +1 Inline-Stil src/App.jsx; vorher 486. */ /* W11-10 (PR #1064): +7 Inline-Stile in src/ansichten/AltplanUploadPanel.jsx (Befund-Boxen, Warn-/Fehler-Hinweise, Prüf-Checkbox, nur var(--v4-*)-Tokens); vorher 479. */ /* Crystal 1.6 D-07 (PR #942): +2 in src/ansichten/tourleiste.jsx (minHeight 44px / whiteSpace nowrap). */ /* betreiber-ki-kosten.jsx in Betreiberkonsole (W107). */ /* Wave-25W (PROD-04): +1 Inline-Stil AltplanUploadPanel.jsx (var(--v4-warn), 0 Farb-/Formliterale); vorher 476. */ /* W25-UI: +35 Inline-Stile AltplanUploadPanel.jsx (0 BranchenregelwerkeEditor.jsx, 0 App.jsx); vorher 441. */ /* CRYSTAL-ICONS-LANDSCAPE: -1 Inline-Stil in gestalt/icons.jsx (verlagert in src/icons/CentricIcon.jsx); vorher 442. */ /* W-CRYSTAL-A: +8 Inline-Stile src/ui/rueckfrage.jsx + 4 Kopierdialog src/App.jsx; vorher 430. */ /* W4-VIS-POLISH (B3-F04): −1 Inline-Stil App.jsx (.c15-betrieb-raster statt inline grid); vorher 431. */ /* TAB-CI-FIX: +5 Inline-Stile App.jsx (TabletNavigation kopfAktionen/fuss); vorher 426. */ /* Crystal-R8 R1: +1 in handbuch.jsx (minWidth: 0); vorher 425. */ /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 391. */ /* W196 (F31 b Oberfläche, Koordinator; Nachtrag pruefungen/w196-nachtrag.mjs): +3 Inline-Stile App.jsx im Grundfeld des Plan-Nachtrags (Innenabstand, Absatz, Knopfzeile wie bestaetigungsfrage.jsx; keine Farb-/Formliterale); vorher 388. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 565. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 543. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); 528 → 543; R15/A-6 W19 (Koordinator 03.12. abends): +6 Inline-Stile in src/ansichten/ki-steuerung.jsx (Abstände marginTop/gap und Token C.text für den Verlangen-Block, wie im Rest der Datei; keine Farb-/Formliterale); 522 → 528; W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 512); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 505); W6b E-16 Oberfläche (w6b/zweifaktor-ui): +12 Inline-Stile src/konto.jsx (EinrichtungsWeg 3, GeraetWechseln 9; nur Tokens F.*, MONO und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale; 493 → 505). W3 Rahmen-Auftrag: −3 Inline-Stile gestalt/rahmen.jsx (zwei Hüllen „kopf-werkzeuge“ mit display:contents und die Hülle des Ansicht-Knopfs entfallen; Rückgängig und Ansicht im Konto-Menü; 496 → 493). W3 Pillen genau mittig: −1 Inline-Stil gestalt/rahmen.jsx (leerer Abstandhalter durch die Gruppe „kopf-rechts“ ersetzt, Stil in rahmen-stil.js; 497 → 496); W5 neue Wiederherstellungscodes und Betreiberhinweis: +7 Inline-Stile src/konto.jsx (490 → 497); W5 zweiter Faktor am Konto: +12 Inline-Stile src/konto.jsx (FaktorEinrichten, nur Tokens F.*; 478 → 490);  W6b Passwort zurücksetzen: +4 Inline-Stile netto in src/konto.jsx (Formular, Landeseite; nur Tokens F.* und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale) (vorher 474); W5: +22 Inline-Stile in src/konto.jsx (vorher 452);  WP-I16: +24 Inline-Stile in ki-steuerung.jsx (vorher 428; vorgaben.jsx hat 30) */ /* Höchstzahl 12.12.: +3 Inline-Stile (Begründungsfeld), nur Token; vorher 392. */
    expect(e.dialog).toBe(24); /* W-CRYSTAL-A: +9 <Fenster> in src/ui/rueckfrage.jsx + 1 <Fenster> Kopierdialog src/App.jsx; vorher 14. */ /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 13. */ /* W196 (Nachtrag pruefungen/w196-nachtrag.mjs): +1 Dialog App.jsx — das Grundfeld des Plan-Nachtrags im bestehenden Fenster (ansichten/fenster.jsx); vorher 12. */
    const je = Object.fromEntries(inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => [x.datei, x]));
    expect(TEIL2.map((d) => [je[d].formLiterale, je[d].rgb + je[d].hex]))
      .toEqual([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 1], [0, 0]]); /* W-CRYSTAL-B: ui/bausteine.jsx 0 Formliterale (vorher 1). */ /* CR-12-APP-FIX: kommandoleiste.jsx und leisten.jsx 0 Farbliterale. */
    /* Form-Literale der Zeile: nur noch die verbleibenden Ausnahmen aus Teil 1 (6). */
    expect(Object.values(je).filter((x) => x.formLiterale > 0).map((x) => [x.datei, x.formLiterale]))
      .toEqual([["src/gestalt/bausteine.jsx", 4], ["src/ui/diagramme.jsx", 2]]);
    /* Gesamt ohne src/v4 nach Teil 2 (#467): Form-Literale 34 → 19 (Dateien 21 → 14), Form erreicht 143 → 146, „voll“
       123 → 127 (von 159). Seit Schnitt 14 (Selbsttest) trägt v4-3b-selbsttest.test.js die Gesamtsummen (18/13/146/128/159);
       hier bleibt der Anteil der Zeile Querschnitt/Bausteine: Form erreicht und Nenner wie nach Teil 2. */
    const z = zusammenfassung(inv).ohneV4;
    expect([z.formErreicht, z.sichtbar]).toEqual([190, 203]); /* W42 T1-5 (S2-28): -3 tote Altkomponenten (antraege.jsx, ansichtleiste.jsx, teamauslastungleiste.jsx); vorher [193, 206]. */ /* W-KIM-04 (+1/+1 betreiber-ki-kosten.jsx); vorher [192, 205]. */ /* W25-UI: +AltplanUploadPanel.jsx, +BranchenregelwerkeEditor.jsx (+2/+2; vorher 190, 203). */ /* BE-12 Bundle-S (24.12.2026): +4 Branchenmodul-Ansichten (Tourenplan/Lagerwellen/Revierkontrolle/Wechselschicht, 0 Form-/Farbliterale; vorher 186, 199). */ /* M22 W10+W13 (22.12.2026): +betreiber-ki-loeschkontrolle.jsx, +supportzugriff.jsx (+2/+2; vorher 184, 197). */ /* W-CRYSTAL-A: +src/ui/rueckfrage.jsx (+1/+1; vorher 183, 196). */ /* FB6-14 (20.12.2026): +betreiber-governance.jsx (+1/+1; vorher 182, 195). */ /* FB6-08 (20.12.2026): +betreiberdienstmodelle.jsx (+1/+1; vorher 181, 194). */ /* PR #756 (20.12.2026): +5 src/ansichten/automatisierung/*.jsx (0 Form-/Farbliterale, V4-Overlay über CrystalKarte, zugeordnet lage/einstellung/standort/plan; vorher 176, 189). */ /* W62-W65 Sammelintegration (19.12.2026): +betreiberrabatte.jsx, +betreibergrosskunden.jsx, +einrichtungszugriff.jsx (+3/+3; vorher 173, 186). */
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel; 15 Stellen", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => x.datei);
    for (const [datei, stellen] of Object.entries(QUERSCHNITT2_ZUORDNUNG)) {
      expect(dateien, datei).toContain(datei);
      for (const s of stellen) expect(stufeDerRegel(s), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(inlineStufen(ohneWCrystalB(datei, ohneWOp53Wp40A11y(datei, lies(datei)))), datei).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.keys(QUERSCHNITT2_ZUORDNUNG)).toEqual(TEIL2);
    expect(Object.values(QUERSCHNITT2_ZUORDNUNG).flat()).toHaveLength(15);
    /* 50 % am Quadrat = halbe Kante: pille bei jeder Kante (der Ring ist min(216 px, 100 %) breit). */
    for (const k of [40, 120, 216]) expect(regelStufe(k / 2, k)).toBe("pille");
    const px = (s) => parseFloat(V4_RADIEN[s]);
    const sichtbar = Object.entries(QUERSCHNITT2_ZUORDNUNG).flatMap(([d, st]) => st
      .filter((s) => s.stufe !== "pille" && px(s.stufe) !== s.alt)
      .map((s) => [d, s.wo, `${s.alt} px → ${px(s.stufe)} px`]));
    expect(sichtbar).toEqual(SICHTBAR);
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture; Basis schließt an Teil 1 an", async () => {
    expect(SCHNITTE[SCHNITT]).toBe("a9e524e56f5f50ca7f1ea53e32ee78979f6cfef2");
    expect(ansichtVon(SCHNITT)).toBe(ZEILE);
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    const inv = await inventar();
    const alle = inv.eintraege.filter((x) => x.gruppe !== "V4" && hauptansicht(x) === ZEILE).map((x) => x.datei).sort();
    /* WP-I16: Ausnahmeliste genau eine Datei; in der Fixture nicht vorhanden, in der Messung ohne jedes Form- oder Farbliteral. */
    /* WP-I7 Teil 6: + src/ansichten/anheftungen.jsx (Anzeige Anheften, ohne Form-/Farbliterale und ohne Inline-Stile). */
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
    expect(abgleichMitFixture(fx, SCHNITT, QUERSCHNITT2_ZUORDNUNG, (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d)))))).toEqual([]);
    /* Basis a9e524e5: 16 Radius-Literale in Teil 2; gleich der Basis von Teil 1 bis auf die vier Dateien von Teil 1. */
    const t2 = fx.schnitte[SCHNITT].dateien, t1 = fx.schnitte[TEIL1_SCHNITT].dateien;
    expect(TEIL2.map((d) => t2[d].literale.length)).toEqual([3, 2, 2, 2, 2, 2, 2, 1]);
    expect(Object.keys(t2).filter((d) => t2[d].sha256 !== t1[d].sha256).sort()).toEqual([...TEIL1].sort());
    for (const d of TEIL2) expect(t2[d].literaleSha256, d).toBe(t1[d].literaleSha256);
  }, 60000);

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radiuswerte geändert, sonst byte-gleich zur Basis a9e524e5 (alle 33 Dateien der Zeile mit Basis, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    const dateien = Object.keys(fx.dateien);
    /* W42 T1-5 (S2-28): -ansichtleiste.jsx (vorher 32); W107: schichtmodelle.jsx steht in der Fixture jetzt unter Plan/Dienstplan (byte-gleich, v4-3b-plan.test.js); vorher 33. */
    expect(dateien).toHaveLength(31);
    for (const d of dateien) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((QUERSCHNITT2_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis`).toBe(fx.dateien[d].sha256);
    }
  });

  it("Feld- und ARIA-Attribute in Reihenfolge wie auf der Basis (Teil 2)", () => {
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(ohneP0BausteineDisabled(d, ohneWCrystalB(d, ohneW11aNachtrag(d, ohneW196Nachtrag(d, ohneW70Nachtrag(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, ohneW12MobileA11y(d, lies(d))))))))));   // W-CRYSTAL-B/W196/W11-A/W70/P0-disabled/W-OP-53: dokumentierte Abweichungen; der Rest bleibt gleich der Basis
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation (alt, kante, quadrat, Eltern-Kante, Stufe, Token, Text, Attribut, Anzahl) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const basisSumme = (d) => fx.schnitte[SCHNITT].dateien[d].sha256;
    const T = QUERSCHNITT2_ZUORDNUNG;
    const mit = (datei, i, x) => ({ ...T, [datei]: T[datei].map((s, j) => (j === i ? { ...s, ...x } : s)) });
    expect(abgleichMitFixture(fx, SCHNITT, mit(UIBAU, 0, { alt: 12 }), (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d))))))
      .toEqual([`${UIBAU}: Leer: Symbolfläche 46×46: Basis 14, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(KOMMANDO, 1, { kante: 28 }), (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d))))))
      .toEqual([`${KOMMANDO}: Treffer: Symbol 27×27: kante 28 nicht im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(LEISTEN, 1, { kante: 6 }), (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d))))))
      .toEqual([`${LEISTEN}: Balken: Füllung (Höhe 100 % der Spur): kante 6 nicht im Stilobjekt des Elternelements der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(RING, 0, { quadrat: false }), (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d)))))[0])
      .toBe(`${RING}: Ring (Schieberegler, Seitenverhältnis 1): Basis 50 %, Tabelle alt 50% kante undefined`);
    /* Ohne aspectRatio "1" im Stilobjekt der Basis gilt "50%" nicht als Quadrat. */
    const ringBasis = fx.schnitte[SCHNITT].dateien[RING].literale;
    const ohneSeiten = ringBasis.map((l) => ({ ...l, kontext: l.kontext.replace('aspectRatio: "1",', "") }));
    expect(abgleichMitLiteralen(ohneSeiten, lies(RING), T[RING]))
      .toEqual([`Ring (Schieberegler, Seitenverhältnis 1): Basis 50 %, Tabelle quadrat ohne aspectRatio "1" im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, { ...T, [SCHRITT]: [] }, (d) => ohneWCrystalB(d, ohneWOp53Wp40A11y(d, ohneW2910TourAria(d, lies(d)))))[0]).toBe(`${SCHRITT}: Anzahl: Basis 1, Tabelle 0`);
    /* Eine falsche Stufe in der Tabelle ergibt nicht die Basis. */
    expect(sha256(rueckgerechnet(TOUR, mit(TOUR, 1, { stufe: "mittel" })).text)).not.toBe(basisSumme(TOUR));
    /* Ein anderer Token im Quelltext, ein geänderter Text, ein geändertes Attribut oder eine geänderte Klasse ergibt
       nicht die Basis. */
    const q = ohneFb704Inert(KOMMANDO, lies(KOMMANDO));
    expect(sha256(rueckgerechnet(KOMMANDO, undefined, q.replace("var(--v4-r-klein)", "var(--v4-r-mittel)")).text))
      .not.toBe(basisSumme(KOMMANDO));
    expect(sha256(rueckgerechnet(KOMMANDO, undefined, q.replace("Nichts gefunden.", "Nichts gefunden!")).text))
      .not.toBe(basisSumme(KOMMANDO));
    const a = q.replace('aria-label="Treffer"', 'aria-label="Treffer der Suche"');
    expect(sha256(rueckgerechnet(KOMMANDO, undefined, a).text)).not.toBe(basisSumme(KOMMANDO));
    expect(sha256(JSON.stringify(attributeIn(a)))).not.toBe(ATTRIBUTE_BASIS[KOMMANDO][1]);
    const k = lies(SCHRITT).replace('className="reiterreihe"', 'className="reiterreihe2"');
    expect(sha256(rueckgerechnet(SCHRITT, undefined, k).text)).not.toBe(basisSumme(SCHRITT));
    expect(sha256(JSON.stringify(attributeIn(k))), "Klasse: Attributwächter blind (Grenze)").toBe(ATTRIBUTE_BASIS[SCHRITT][1]);
    /* Regel: 14 → mittel (2 px näher als gross), 6 → klein, 9 bei 34 → klein, 3 bei 5 → pille, 13 bei 26 → pille. */
    expect([regelStufe(14, 46), regelStufe(6), regelStufe(9, 34), regelStufe(3, 5), regelStufe(13, 26), regelStufe(5, 14)])
      .toEqual(["mittel", "klein", "klein", "pille", "pille", "klein"]);
  });

  it("Review #466 H1: Kantenabgleich nur auf den letzten Zweig oberster Ebene; Teil 2 ohne Größe nach Zustand", () => {
    /* Zulässig: ganzer Wert und letzter Zweig eines einfachen Ausdrucks. */
    expect(kanteImKontext("{{ width: 8, height: 8, borderRadius: 4 }}", 8)).toBe(true);
    expect(kanteImKontext("{{ width: aktiv === i ? 11 : 8, height: 8 }}", 8)).toBe(true);
    expect(kanteImKontext("{{ minWidth: 15, height: 15,\n borderRadius: 8 }}", 15)).toBe(true);
    expect(kanteImKontext("{{ height: 5 }}", 5)).toBe(true);
    /* Nicht zulässig (die alte Lockerung nahm diese an): Zweig in einer Klammer, verschachtelter Ausdruck, Rest nach der
       Zahl, anderer Zweig, Teil einer längeren Zahl. */
    const alt = (kontext, kante) => new RegExp(`\\b(?:width|height):\\s*(?:[^,{}]*?\\?\\s*[\\d.]+\\s*:\\s*)?${kante}\\b`).test(kontext);
    for (const [kontext, kante] of [
      ["{{ width: f(a ? 2 : 8), borderRadius: 4 }}", 8],
      ["{{ width: a ? b ? 1 : 2 : 8, borderRadius: 4 }}", 8],
      ["{{ width: 8 + x, borderRadius: 4 }}", 8],
      ["{{ width: a ? 8 : 11, borderRadius: 4 }}", 8],
      ["{{ width: 8.5, borderRadius: 4 }}", 8],
    ]) expect(kanteImKontext(kontext, kante), kontext).toBe(false);
    expect([alt("{{ width: f(a ? 2 : 8), borderRadius: 4 }}", 8), alt("{{ width: 8 + x, borderRadius: 4 }}", 8)]).toEqual([true, true]);
    /* Größe nach Zustand mit Zahl in der Zeile (Basis Teil 1 und Teil 2): nur der Punkt des LinienDiagramms (Teil 1,
       Quelle "50%", Kreis bei 8 und 11 px). Keine Stelle in Teil 2. */
    const fx = ladeBasisFixture(WURZEL).schnitte;
    for (const s of [TEIL1_SCHNITT, SCHNITT]) {
      const treffer = Object.entries(fx[s].dateien).flatMap(([d, e]) => e.literale
        .filter((l) => RE_ZUSTANDSGROESSE.test(l.kontext)).map((l) => [d, l.wert, RE_ZUSTANDSGROESSE.exec(l.kontext).slice(1).join("/")]));
      expect(treffer, s).toEqual(s === SCHNITT ? [] : [["src/ui/diagramme.jsx", "50%", "11/8"]]);
    }
    for (const stellen of Object.values(QUERSCHNITT2_ZUORDNUNG)) for (const s of stellen) expect(s.alt === "50%" ? s.quadrat : true).toBe(true);
  });

  it("Ausnahme Radius: wörtlich unverändert; Kapsel-Effekt (nächste Stufe >= halbe Kante, alt < halbe Kante)", () => {
    for (const a of AUSNAHMEN) {
      expect(ohneKommentare(lies(a.datei)).split(a.stelle), `${a.datei}: ${a.stelle}`).toHaveLength(2);
      expect(a.grund.length, a.stelle).toBeGreaterThan(20);
      if (a.art !== "form") continue;
      const stufe = regelStufe(a.alt, a.kante);
      expect(stufe, a.stelle).not.toBe("pille");
      expect(a.alt < a.kante / 2 && parseFloat(V4_RADIEN[stufe]) >= a.kante / 2, a.stelle).toBe(true);
    }
    expect(AUSNAHMEN.filter((a) => a.art === "form")).toHaveLength(0); /* W-CRYSTAL-B: CR12-115 ui/bausteine.jsx borderRadius 5->var(--v4-r-klein); vorher 1. */
    expect(AUSNAHMEN.filter((a) => a.art === "farbe")).toHaveLength(1);
    const kmd = ohneKommentare(lies(KOMMANDO));
    expect(kmd).toContain('background: i === k ? C.flaecheStill : "transparent"');
    expect(kmd).not.toContain("rgba(43,44,37");
    const li = ohneKommentare(lies(LEISTEN));
    expect(li).toContain('background: "var(--v4-flaeche-still)"');
    expect(li).toContain('background: "var(--v4-line-soft)"');
    expect(li).not.toContain("rgba(20,20,25");
  });

  it("Farbliterale: kein Token mit nicht schlechterem Kontrast hell und dunkel (gemessen) — Ausnahme statt Ersatz", () => {
    const P = Object.fromEntries(THEMEN.map((t) => [t, v4AlsAltePalette(t)]));
    const KANDIDATEN = ["bg", "flaecheStill", "lineSoft", "line", "lineStark", "steuer", "accentLight"];
    /* Je Literal: Absetzung gegen die Fläche (C.flaeche) und Kontrast des Vordergrunds darauf. Ein Token ersetzt nur, wenn
       beides in beiden Themen nicht schlechter wird. */
    const FAELLE = [
      { name: "gewählter Treffer", literal: "rgba(43,44,37,.07)", vorder: (p) => [p.text, p.dimmer] },
      { name: "leere Planzelle", literal: "rgba(20,20,25,.045)", vorder: (p) => [p.dimmer] },
      { name: "Spur des Balkens", literal: "rgba(20,20,25,.08)", vorder: (p) => [p.ok, p.warn, p.danger] },
    ];
    for (const f of FAELLE) {
      for (const k of KANDIDATEN) {
        const schlechter = THEMEN.some((t) => {
          const p = P[t], alt = mische(f.literal, p.flaeche);
          return kontrastVon(p[k], p.flaeche) < kontrastVon(alt, p.flaeche)
            || f.vorder(p).some((v) => kontrastVon(v, p[k]) < kontrastVon(v, alt));
        });
        expect(schlechter, `${f.name}: ${k}`).toBe(true);
      }
    }
    /* Beobachtung (V4-3d): Der gewählte Treffer ist dunkel kaum abgesetzt (1,00:1 gegen die Fläche); er bleibt über
       Schriftgewicht und Zeichen ↵ erkennbar. V4-Tokens Version 2 (Designreferenz): 1,01:1 (Version 1: 1,00:1). */
    expect(Number(kontrastVon(mische("rgba(43,44,37,.07)", P.dunkel.flaeche), P.dunkel.flaeche).toFixed(2))).toBe(1.01);
    /* Schrift auf der Dienstfarbe beim Ziehen: aufAkzent und flaeche sind dunkel gegen mindestens eine Farbe schwächer
       als #fff. V4-Tokens Version 2: hell sind beide reines Weiß (#ffffff), also gleich stark — ein Ersatz wäre dort
       zulässig (Folgepunkt; die festgeschriebene Ausnahme bleibt unverändert). */
    for (const k of ["aufAkzent", "flaeche"]) {
      expect(PALETTE.some((c) => kontrastVon(P.dunkel[k], c) < kontrastVon("#ffffff", c)), `dunkel: ${k}`).toBe(true);
      /* Version 4 (Crystal 1.5): hell ist auch hier warmes Off-White, gegen mindestens eine Farbe schwächer als #fff:
         die Ausnahme bleibt in beiden Themes begründet (Version 2: hell reines Weiß, Ersatz wäre zulässig gewesen). */
      expect(PALETTE.some((c) => kontrastVon(P.hell[k], c) < kontrastVon("#ffffff", c)), `hell: ${k}`).toBe(true);
    }
  });

  it("kein neuer Übergang (V4-2d), kein neuer Schatten: Teil 2 wie auf der Basis", () => {
    for (const d of TEIL2) {
      const q = ohneKommentare(lies(d));
      expect((q.match(/transition/g) || []).length, d).toBe(UEBERGAENGE[d]);
      expect((q.match(/boxShadow/g) || []).length, d).toBe(SCHATTEN[d]);
    }
  });
});

describe("V4-3b Querschnitt Teil 2: Darstellung (echte Bausteine)", () => {
  it("Leer: Symbolfläche mittel; Laden: Streifen mikro 4 px (W-CRYSTAL-B CR12-115); Balken: Spur und Füllung pille", () => {
    const leer = renderToStaticMarkup(h(Leer, { titel: "Nichts da", text: "Noch keine Einträge." }));
    expect(radien(leer)).toEqual(["var(--v4-r-mittel)"]);
    expect(leer).toContain("Nichts da");
    const laden = renderToStaticMarkup(h(Laden, { zeilen: 3, text: "Lädt" }));
    expect(radien(laden)).toEqual(["var(--v4-r-mikro)", "var(--v4-r-mikro)", "var(--v4-r-mikro)"]);
    expect(laden).toContain('aria-busy="true" aria-live="polite"');
    const balken = renderToStaticMarkup(h(Balken, { ist: 3, soll: 4, tone: "ok" }));
    expect(radien(balken)).toEqual(["var(--v4-r-pille)", "var(--v4-r-pille)"]);
    expect(balken).toContain("height:5px");
    expect(balken).toContain("transition:width .4s cubic-bezier(.4,0,.2,1)");
  });

  it("Schrittleiste: Marken pille; Ringregler: Ring pille, Tasten klein; Accessible Names unverändert", () => {
    const schritte = renderToStaticMarkup(h(Schrittleiste, { aktuell: 1, schritte: ["Daten", "Modell", "Fertig"] }));
    expect(radien(schritte)).toEqual(Array(3).fill("var(--v4-r-pille)"));
    expect(schritte).toContain('class="reiterreihe"');
    const ring = renderToStaticMarkup(h(Ringregler, { wert: 3, beschriftung: "Standorte", einheit: "Zugänge", onChange: () => {} }));
    expect(radien(ring)).toEqual(["var(--v4-r-pille)", "var(--v4-r-klein)", "var(--v4-r-klein)"]);
    expect(ring).toContain('role="slider"');
    expect(ring).toContain('aria-valuenow="3"');
    expect(ring).not.toMatch(/border-radius:\d/);
  });

  it("Handbuch, Kommandoleiste, Tourleiste, Ziehen: die Stufen stehen im selben Stilobjekt wie vorher (Quelltext)", () => {
    const erwartet = {
      [HANDBUCH]: ['style={{ width: 26, height: 26, borderRadius: "var(--v4-r-klein)", flexShrink: 0, cursor: "pointer",',
        '<span style={{ width: 22, height: 22, borderRadius: "var(--v4-r-pille)", flexShrink: 0, marginTop: 1,\n                  background: C.accentLight,',
        '<span style={{ width: 22, height: 22, borderRadius: "var(--v4-r-pille)", flexShrink: 0, marginTop: 1,\n                    display: "flex",'],
      [KOMMANDO]: ['padding: "3px 7px", borderRadius: "var(--v4-r-klein)", ...NUM }}>Esc</kbd>',
        '<span style={{ width: 27, height: 27, borderRadius: "var(--v4-r-klein)", flexShrink: 0, fontSize: 13,'],
      [TOUR]: ['style={{ padding: "3px 9px", borderRadius: "var(--v4-r-pille)", cursor: "pointer",',
        'padding: "8px 10px", borderRadius: "var(--v4-r-klein)", background: C.okLight }}>'],
      [ZIEHEN]: ['padding: "8px 14px", borderRadius: "var(--v4-r-mittel)", fontSize: 13.5, fontWeight: 600,',
        'background: C.text, color: C.flaeche, padding: "11px 20px", borderRadius: "var(--v4-r-pille)",'],
    };
    for (const [d, stellen] of Object.entries(erwartet)) {
      const q = ohneKommentare(lies(d));
      for (const s of stellen) expect(q, `${d}: ${s}`).toContain(s);
    }
  });
});
