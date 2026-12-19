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
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare } from "../werkzeug/v4-inventar.mjs";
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
import { ohneW42SheetA11y } from "./w42-sheet-a11y-nachtrag.mjs";   // W42-SHEET-INERT-A11Y: Hintergrund-Inerting in ui/leisten.jsx, Kommentar dort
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
import { ohneW61Uebergang } from "./w61-nachtrag.mjs";   // W61 B3-2 (Betreiberentscheidung 04.12. Nr. 4): App.jsx +4 Zeilen, Kommentar dort

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** WP-I16: Ausnahmeliste „neu seit der Basis, ohne Literale“: Dateien, die es auf der Basis nicht gab und deshalb nicht in der
 *  (historischen, unveränderten) Fixture stehen. Genau eine Datei, 0 Form-/Farbliterale (Test unten prüft beides). */
/* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die zehn Dateien dieser Liste und schichtmodelle.jsx stehen jetzt in ihren Zeilen und werden dort
   streng geprüft (befundeNeuW107); die Liste ist leer, die Prüfung unten stellt sicher, dass keine der elf hier bleibt. */
const NEU_SEIT_BASIS = Object.freeze(["src/ansichten/rueckmeldungen.jsx", "src/ansichten/monatsklaerung.jsx"]);   // 106/107 (13.12.): neue Ansicht ohne Form-/Farbliterale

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
  { datei: APP, art: "form", alt: 6, kante: 16, stelle: "{{ width: 320, height: 16, borderRadius: 6,",
    grund: "Ladeplatzhalter Untertitel 16 px hoch: klein (8) = halbe Höhe machte den Balken zur Kapsel (wie Einstieg)" },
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
  { datei: FARBWAHL, art: "schatten", stelle: 'boxShadow: "0 10px 28px -10px rgba(7,19,23,.28)"',
    grund: "Schatten der Auswahlfläche: Kandidat var(--schatten-blatt) (E5) hätte andere Tiefe; Schatten nicht im Auftrag" },
  { datei: APP, art: "farbe", stelle: 'color: istDunkel() ? C.bg : "#fff"',
    grund: "Post-Zähler auf C.danger (hell): flaeche/aufAkzent #fffefa haben gemessen weniger Kontrast als #fff" },
  { datei: APP, art: "farbe", stelle: ".sw-root{background:#fff;}",
    grund: "Druckstil (@media print, globaler Stil in bauStyles): V4-3d" },
  { datei: APP, art: "farbe", stelle: ".karte{border-color:#D1D5DB; box-shadow:none; break-inside:avoid;}",
    grund: "Druckstil (@media print, globaler Stil in bauStyles): V4-3d" },
  { datei: FARBWAHL, art: "farbe", stelle: 'border: wert === c ? "3px solid #fff" : "1px solid rgba(0,0,0,.12)",',
    grund: "Auswahlfuge weiß bzw. Rand der Kachel: kein Token mit nicht schlechterem Kontrast hell und dunkel (gemessen)" },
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
  '            {aktiveView === "module" && <ModulArbeitsplatz sitz={sitz} akt={akt} />}']);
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
function rueckgerechnet(datei, tabelle = QUERSCHNITT_ZUORDNUNG, text = ohneCrystalSchale(datei, lies(datei))) {
  text = ohneW42SheetA11y(datei, text);
  text = ohneTextabstand1213(datei, ohneLuecken1212(datei, ohneMeldung1213(datei, ohneKleinkram1213(datei, ohneTelefon1213(datei, ohneStempelhinweis(datei, ohneMeldungen1213(datei, ohneRueckmeldungen(datei, ohneIstZeiten1214(datei, ohneUngeprueftKennzeichnung(datei, text))))))))));
  const stellen = tabelle[datei] || [];
  let i = 0;
  const aus = ohneSchriftNachtrag(ohneW8Nachtrag(datei, ohneRahmenNachtrag(datei, ohneAppPin(datei, ohneW35Scroll(datei, ohneW61Uebergang(datei, ohneW110Kopfband(datei, ohneW153Hinweis(datei, ohneW196Nachtrag(datei, ohneW197Nachtrag(datei, ohneW203Vertretung(datei, ohneW209(datei, ohneW214(datei, ohneAnwT031(datei, ohneAbwesenheitEinteilungen(datei, ohnePerf1212(datei, ohneRuheWarnung(datei, ohneFokus1212(datei, ohneVerwerfen1212(datei, ohneTausch1212(datei, ohneDemo34(datei, ohneEinrichtung1213(datei, ohneLesefenster1213(datei, ohneGroesse1213(datei, ohneHoechst1212(datei, ohneProtokollrolle1213(datei, ohneDemoTestablauf(datei, ohneKonflikt409(datei, ohneBedienbarkeit(datei, ohneLesbarkeit(datei, ohneTelefonFreigabe(datei, ohneBrGeltung(datei, ohneHilfeRegel(datei, ohneKontaktEingang(datei, ohneDemoRegistrierung(datei, ohneW11aNachtrag(datei, text)))))))))))))))))))))))))))))))))))).replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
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
    expect(e.dateien).toBe(34); /* Rückmeldungen 13.12. (rueckmeldung-106-nachtrag.mjs): +rueckmeldungen.jsx. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 43. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 42. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 41); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 40); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 39); W5 Konto auf der Anmeldeseite (Registrierung, Konto-Anmeldung, Testbetrieb anlegen; Auftrag Koordinator): +src/konto.jsx, 283 Zeilen, ohne Form-/Farbliterale (Radien über var(--v4-r-*), Farben über F.*) (vorher 38);  A2 Import-Schichtzyklus: +import-schicht.jsx (vorher 37; 161 Zeilen, keine Form-/Farbliterale, keine Inline-Stile, noch ohne Einhängepunkt);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 36); WP-I7 Teil 6: +anheftungen.jsx (vorher 34); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 35) */
    expect(e.sichtbar).toBe(25); /* Rückmeldungen 13.12. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 34. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 33. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 32); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 31); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 30); W5: +src/konto.jsx (vorher 29);  A2: +import-schicht.jsx (vorher 28);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 27); vorher 25; Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 26) */
    expect(e.zeilen).toBe(6885); /* Crystal 1.5 Schale 16.12. (crystal-schale-nachtrag.mjs): +57 Zeilen (App.jsx, gestalt/rahmen.jsx, marke.jsx, ui/logo.jsx, main.jsx), kein Stil, keine Form-/Farbliterale; vorher 6828. */ /* 19.12. (W42-SHEET-INERT-A11Y): +45 Zeilen src/ui/leisten.jsx (hintergrundInertSetzen mit Referenzzähler, kein Stil, keine Form-/Farbliterale; w42-sheet-a11y-nachtrag.mjs); vorher 6783. */ /* 18.12. (W13-B): +5 Zeilen src/ansichten/monatsklaerung.jsx (laeuft-State gegen Doppel-Submits in senden), kein Stil, keine Form-/Farbliterale; vorher 6778. */ /* 18.12. (W9-B): +4 Zeilen src/ansichten/rueckmeldungen.jsx (laeuft-State gegen Doppel-Submits in Bearbeiten), kein Stil, keine Form-/Farbliterale; vorher 6774. */ /* 18.12. (F32): +2 Zeilen src/App.jsx (BrGeltungHinweis; Rückrechnung br-geltung-nachtrag.mjs); vorher 6772. */ /* 18.12. (WP-21 Teil 8): +8 Zeilen ui/geraete.js (Liste der Betreiberansichten, Stilregeln Regler, E-Mail-Verweis, Zusammenfassung, Adressumbruch; Rückrechnung telefon-freigabe-nachtrag.mjs), kein Radius, keine Form-/Farbliterale; vorher 6764. */ /* 17.12. (WP-21 Teil 7): +32 Zeilen (ui/geraete.js: Stilblock Betrieb-Matrix, gestapelte Tabellen, Schrittleiste, Listen der Ansichten; ansichten/betreiberrechnungen.jsx +1 Import; Rückrechnung telefon-freigabe-nachtrag.mjs und telefon-teil7-nachtrag.mjs), kein Radius, keine Form-/Farbliterale; vorher 6732. */ /* 17.12. (WP-21 Teil 6): +39 Zeilen ui/geraete.js (Stilblock Telefonfreigabe und Liste der Ansichten, telefon-freigabe-nachtrag.mjs), kein Radius; Rest wie zuvor: 17.12. (nutzerablaeufe-2): +1 Zeile ansichten/monatsklaerung.jsx (Import werName; Abbrechen verwirft die Eingaben), kein Stil, keine Form-/Farbliterale; vorher 6692. */ /* 17.12.: +12 Zeilen ansichten/monatsklaerung.jsx (sichtbare Begründung, Verlauf; Beschriftung mit Field), kein Inline-Stil; vorher 6680. */ /* 17.12.: +23 Zeilen dialogfokus.js/leisten.jsx (Fokusrückgabe, bedienbarkeit-nachtrag.mjs), kein Stil; vorher 6657. */ /* 17.12.: +2 Zeilen App.jsx (Branchenmodule in Planen, planung-ansicht.js), kein Stil; vorher 6655. */ /* 14.12. (ist-ungeprueft-nachtrag.mjs): +1 Zeile App.jsx (Begleitdatei im Ausgabefenster), kein Stil; vorher 6593. */ /* Rückmeldungen 13.12.: +232 (neue Ansicht und Einhängungen). */ /* Meldungen 13.12. (meldungen-1213-nachtrag.mjs): +2 Zeilen App.jsx, kein Stil; vorher 6359. */ /* Stempelhinweis 13.12. (stempelhinweis-1213-nachtrag.mjs): +2 Zeilen App.jsx, kein Stil; vorher 6357. */ /* Lesefenster: +2. Telefon-1213: +28. WP-48 Größenwarnung: +1. Meldung/Einrichtung 13.12. (meldung-1213-nachtrag.mjs): +17 Zeilen App.jsx; vorher 6309. */ /* plus Zugangsliste +3 (v4-rahmen-nachtrag.mjs) */ /* Tausch-1212 (Nachtrag pruefungen/tausch-1212-nachtrag.mjs): +4 Zeilen App.jsx (Import, Zähler offene Schichten), kein Stil; vorher 6287. */ /* Abschluss-Bediendurchgang 12.12. (ruhewarn-nachtrag.mjs): +4 Zeilen App.jsx (kein Rückgängig nach Serverwegen), kein Stil; vorher 6283. */ /* Eigensperre 12.12. (v4-rahmen-nachtrag.mjs): +3 Zeilen App.jsx (Import, Einhängung), kein Stil; vorher 6280. */ /* Einwilligung-1212 (Nachtrag pruefungen/einwilligung-1212-nachtrag.mjs): +1 Zeile ui/leisten.jsx (Merker auch beim Klick auf [data-aendert]); kein Stil, keine Form-/Farbliterale; vorher 6279. */ /* Frage-1212 (Nachtrag pruefungen/frage-1212-nachtrag.mjs): +7 Zeilen ui/dialogfokus.js (useEntwurf); kein Stil, keine Form-/Farbliterale; vorher 6272. */ /* Eingaben verwerfen (Nachtrag pruefungen/verwerfen-1212-nachtrag.mjs): +43 Zeilen (ui/dialogfokus.js Merk-Regel und Hook, ansichten/fenster.jsx Rückfrage, ui/leisten.jsx); ein Inline-Stil, keine Form-/Farbliterale; vorher 6228. */ /* Fokusführung der Dialoge (Nachtrag pruefungen/fokus-1212-nachtrag.mjs): netto +2 Zeilen; davor Zweiter Reiter beim Stempeln: +1 Zeile App.jsx; davor Ruhezeit-Warnung geteilter Dienst (Nachtrag pruefungen/ruhewarn-nachtrag.mjs): +4 Zeilen App.jsx (ohne Stil, ohne Form-/Farbliterale); vorher 6221. */ /* perf-1212 (Nachtrag pruefungen/perf-1212-nachtrag.mjs): +2 Zeilen App.jsx, +4 Zeilen gestalt/stil.js; vorher 6215. */ /* +4 Zeilen App.jsx, abwesenheit-einteilungen-nachtrag.mjs; vorher 6211. */ /* ANW-T03-1 (Nachtrag pruefungen/anw-t03-1-nachtrag.mjs): +2 Zeilen App.jsx (Leiste „Nicht gespeichert“ als BlattHinweis), +17 Zeilen ui/leisten.jsx (Kontext BlattHinweis nur im obersten Blatt, Auslöser vor den Effekten der Kinder festgehalten, Ereignis beim Schließen; Review B1); kein Stil, keine Form-/Farbliterale; vorher 6192. */ /* W214 (N-09; Nachtrag pruefungen/w214-nachtrag.mjs): +4 Zeilen App.jsx (Import und Mount der Karte Art der Vertretung; kein Stil, keine Form-/Farbliterale); vorher 6188. */ /* W203 (A-6, Koordinator 05.12.; Nachtrag pruefungen/w203-nachtrag.mjs): +2 Zeilen App.jsx (Navigation nach der erfassten Vertretung; kein Stil, keine Form-/Farbliterale); vorher 6186. */ /* W197 B4 (F33, Koordinator; Nachtrag pruefungen/w197-nachtrag.mjs): +2 Zeilen src/ansichten/tourleiste.jsx (Kommentar und Rückgabe null ohne Personenbezug; kein Stil, keine Form-/Farbliterale, kein Attribut); vorher 6184. */ /* W196 (F31 b Oberfläche, Koordinator; Nachtrag pruefungen/w196-nachtrag.mjs): +29 Zeilen App.jsx (Grundfeld für den Plan-Nachtrag aus Fenster, Field, Btn und Textfeld `inp`; keine Form-/Farbliterale, Inline-Stile nur in der zurückgerechneten Stelle); vorher 6155. */ /* W153 (Koordinator, zu W151; Nachtrag pruefungen/w153-nachtrag.mjs): +2 Zeilen App.jsx (Ausgabefenster: Hinweis als Lesetext, ohne Kopierfeld; kein Inline-Stil, keine Form-/Farbliterale); vorher 6153. */ /* W110 Kopfband (Koordinator 04.12.2026; Nachtrag pruefungen/w110-nachtrag.mjs): +12 Zeilen src/gestalt/stil.js (Kopf am Seitenanfang durchsichtig wie die Referenz, beim Scrollen Glas; kein Radius, keine Farbe, kein Inline-Stil); vorher 6141. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 8580. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 8436. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); 8320 → 8436; W35 (D15/WP-40, 2.4.11): +10 Zeilen src/ui/scrollbereich.jsx (scroll-padding-left an klebender erster Spalte, pruefungen/w35-nachtrag.mjs; ohne Form-/Farbliterale, kein Inline-Stil) 8310 → 8320; R15/A-6 W19 (Koordinator 03.12. abends, Opus-Review ab8657f0): +35 Zeilen src/ansichten/ki-steuerung.jsx (Knopf „Pausierung bei der Leitung verlangen“, Anzeige des Verlangens, Wahl je nach brPauseWirkt), ohne neue Form-/Farbliterale (Zählung unverändert 41/32 Dateien); 8275 → 8310; W3 Review W14 L-1 (Personenzeilen nach Server-Sicht, Filter sichtbereich „fremd“ und echte eigene Einheit): +4 Zeilen monatsplan-personen.jsx, nur Kommentar und Filter, ohne Stil (8271 → 8275); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 8176); W6b Review W14 L-4 und Entscheidung (4) Option A: +14 Zeilen src/konto.jsx (8162 → 8176); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 8087); W6b E-16 Oberfläche (Auftrag Koordination 2026-12-03, Zweig w6b/zweifaktor-ui, pruefungen/e16-zweifaktor-oberflaeche.test.js): +99 Zeilen src/konto.jsx (Einrichtungsweg bei zweifaktor „einrichten“, Gerätewechsel am Konto; nur Tokens F.* und die vorhandenen knopfStil/verweisStil, keine Form-/Farbliterale); 7988 → 8087. W8 Designumsetzung (w8-nachtrag.mjs, mit W3 abgestimmt): +4 Zeilen handbuch.jsx (Kachelraster, Umschalter), −8 Zeilen hilfe.jsx (Kopfkarten statt „Selbst nachsehen“); 7992 → 7988 (gemessen nach dem Merge). W7-Einhängung (Koordinator 2026-12-03, v4-rahmen-nachtrag.mjs): +2 Zeilen App.jsx (Betriebsrat-Modulsicht „brmodule“, Import und Ansichtszeile, ohne Stil); 7990 → 7992. W3 Rahmen-Auftrag (v4-rahmen-nachtrag.mjs, fixtures/rahmen-konto-nachtrag.json): −10 Zeilen gestalt/rahmen.jsx (Rückgängig und Ansicht ins Konto-Menü, Referenz: rechts nur Suche, Glocke, Konto); 8000 → 7990. W3 Pillen genau mittig (v4-rahmen-nachtrag.mjs): +1 Zeile gestalt/rahmen.jsx (Gruppe „kopf-rechts“, schließendes div); 7999 → 8000. W3 App-Rahmen nach der Designreferenz (v4-rahmen-nachtrag.mjs): +2 Zeilen App.jsx (Rahmenschicht), +3 Zeilen gestalt/icons.jsx (haus, regler, Kommentar); 7994 → 7999. W3: +2 Zeilen App.jsx (Ansicht „module“, offener Punkt 1; 7992 → 7994); W5 neue Wiederherstellungscodes und Betreiberhinweis: +78 Zeilen src/konto.jsx (7914 → 7992); W3: +2 Zeilen App.jsx (Nachladen des Modulstands, M-UI-1; 7912 → 7914); W5 zweiter Faktor am Konto: +102 Zeilen src/konto.jsx (FaktorEinrichten; 7810 → 7912);  W6b Passwort zurücksetzen (Verweis, Formular, Landeseite /zuruecksetzen): +94 Zeilen src/konto.jsx ohne Form-/Farbliterale (7716 → 7810);  W5: +283 Zeilen src/konto.jsx (7433 → 7716);  Pin App.jsx (genehmigt 2026-12-01, persönliche Einstellungen wirken): +2 Zeilen App.jsx (Import, Aufruf des Hakens; 7430 → 7432; keine Form-/Farbliterale, keine Inline-Stile); KI-Steuerung Bedienweg (docs/acc45/KI-STEUERUNG-BEDIENWEG.md): +3 Zeilen planer-steuerung.jsx (Einhängepunkt der Voraussetzungen, src/komponenten/ki-grundlagen.jsx; 156 → 159, 7427 → 7430; keine Form-/Farbliterale, keine Inline-Stile); A2: +161 Zeilen import-schicht.jsx (7266 → 7427);  B-4 Schritt 2 (bewusste Abweichung, Betreiberfreigabe 2026-11-29): +8 Zeilen planer-vorschlag.jsx (Fortschrittsanzeige, Berechnung abbrechen, Aufräumen beim Verlassen der Ansicht; 411 → 419, 7258 → 7266); WP-I8 Verdrahtung: +42 Zeilen planer-vorschlag.jsx (Abschnitt Erfüllungsbericht, Bericht beim Vorschlag; 369 → 411, 7216 → 7258); WP-I7 Review #616: +5 Zeilen planer-vorschlag.jsx (Generationszähler, Rückkehr in denselben Monat; 364 → 369, 7211 → 7216); WP-I7 Vor-Freigabe-Härtung: +47 Zeilen planer-vorschlag.jsx (Monatsbindung, Fokus, Ansage-Region; 317 → 364, 7164 → 7211); WP-I7 Stufe 3: +317 Zeilen planer-vorschlag.jsx (Planvorschlag übernehmen und zurücknehmen; 6847 → 7164); Planer-Oberfläche Stufe 2: +64 Zeilen planer-steuerung.jsx (Verteilung, nur lesen; 6783 → 6847); V4-3d-B1: +17 Zeilen in src/ui/bausteine.jsx (vorher 6391); WP-I7 Teil 6: +46 anheftungen.jsx (vorher 6562); Planer-Oberfläche Stufe 1: +73 anheftungen.jsx (Bedienung, 46 → 119) und +92 planer-steuerung.jsx (vorher 6608); WP-I7 Teil 7: +5 anheftungen.jsx („Fest eingeplant“, 6773 → 6778) ; plus 2026-12-02: +1 Zeile ki-steuerung.jsx (Kommentar, KI_STEUERUNG_PROZESS an) */
    expect(e.farbLiterale).toBe(10);
    expect(e.farbrein).toBe(20); /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 29. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 28. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); (vorher 27); W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 26); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 25); W5: +src/konto.jsx (vorher 24);  A2: +import-schicht.jsx (vorher 23);  WP-I7 Stufe 3: +planer-vorschlag.jsx (vorher 22); WP-I16: +ki-steuerung.jsx (vorher 19); WP-I7 Teil 6: +anheftungen.jsx (vorher 20); Planer-Oberfläche Stufe 1: +planer-steuerung.jsx (vorher 21) */
    expect(e.inlineStil).toBe(425); /* Rückmeldungen 13.12.: +23 in ansichten/rueckmeldungen.jsx (nur C.*). */ /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 391. */ /* W196 (F31 b Oberfläche, Koordinator; Nachtrag pruefungen/w196-nachtrag.mjs): +3 Inline-Stile App.jsx im Grundfeld des Plan-Nachtrags (Innenabstand, Absatz, Knopfzeile wie bestaetigungsfrage.jsx; keine Farb-/Formliterale); vorher 388. */ /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs): die elf Dateien von NEU_SEIT_BASIS_W107 wechseln in ihre Zeilen (Plan 5, Einstellungen 2, Personal, Import, Betreiber, Einstieg je 1); vorher 565. */ /* W72 (Koordinator 04.12.2026, Betreiberfreigabe des Lohnfreigaberechts; Nachtrag in pruefungen/v4-3b-betreiber.test.js NACHTRAG_W72): +src/ansichten/lohnfreigabe-freigaben.jsx (144 Zeilen mit der Nacharbeit, 22 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale); vorher 543. */ /* W61 B3-2 (Betreiberentscheidung 04.12. 11:00 Nr. 4, Koordinator; pruefungen/w61-nachtrag.mjs): +src/ansichten/zugangsuebergang.jsx (Leseansicht gemeinsame Zugangscodes, 112 Zeilen, 15 Inline-Stile, nur vorhandene Bausteine und Tokens C.*, ohne Form-/Farbliterale) und +4 Zeilen App.jsx (Import, Einhängung); 528 → 543; R15/A-6 W19 (Koordinator 03.12. abends): +6 Inline-Stile in src/ansichten/ki-steuerung.jsx (Abstände marginTop/gap und Token C.text für den Verlangen-Block, wie im Rest der Datei; keine Farb-/Formliterale); 522 → 528; W3 Design-Abgleich 08 (Koordinator 2026-12-03): +src/ansichten/monatsplan-personen.jsx (Personenzeilen, 95 Zeilen, 10 Inline-Stile, Token direkt, ohne Form-/Farbliterale; vorher 512); E-14 W8: +src/ansichten/resturlaub-hinweise.jsx (53 Zeilen, 7 Inline-Stile, ohne Form-/Farbliterale) und 22 Zeilen App.jsx; (vorher 505); W6b E-16 Oberfläche (w6b/zweifaktor-ui): +12 Inline-Stile src/konto.jsx (EinrichtungsWeg 3, GeraetWechseln 9; nur Tokens F.*, MONO und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale; 493 → 505). W3 Rahmen-Auftrag: −3 Inline-Stile gestalt/rahmen.jsx (zwei Hüllen „kopf-werkzeuge“ mit display:contents und die Hülle des Ansicht-Knopfs entfallen; Rückgängig und Ansicht im Konto-Menü; 496 → 493). W3 Pillen genau mittig: −1 Inline-Stil gestalt/rahmen.jsx (leerer Abstandhalter durch die Gruppe „kopf-rechts“ ersetzt, Stil in rahmen-stil.js; 497 → 496); W5 neue Wiederherstellungscodes und Betreiberhinweis: +7 Inline-Stile src/konto.jsx (490 → 497); W5 zweiter Faktor am Konto: +12 Inline-Stile src/konto.jsx (FaktorEinrichten, nur Tokens F.*; 478 → 490);  W6b Passwort zurücksetzen: +4 Inline-Stile netto in src/konto.jsx (Formular, Landeseite; nur Tokens F.* und die vorhandenen knopfStil/verweisStil, keine Farb-/Formliterale) (vorher 474); W5: +22 Inline-Stile in src/konto.jsx (vorher 452);  WP-I16: +24 Inline-Stile in ki-steuerung.jsx (vorher 428; vorgaben.jsx hat 30) */ /* Höchstzahl 12.12.: +3 Inline-Stile (Begründungsfeld), nur Token; vorher 392. */
    expect(e.dialog).toBe(14); /* Eingaben verwerfen (verwerfen-1212-nachtrag.mjs): Rückfrage in ansichten/fenster.jsx; vorher 13. */ /* W196 (Nachtrag pruefungen/w196-nachtrag.mjs): +1 Dialog App.jsx — das Grundfeld des Plan-Nachtrags im bestehenden Fenster (ansichten/fenster.jsx); vorher 12. */
    /* Stand der Zeile nach Teil 1 (gemessen auf a9e524e5): Form-Literale 24, Form 18/24 (10 / 5 / 3), „voll V4“ 9/24,
       ohne V4-Form 6, Gesamt Form-Literale 34, Form erreicht 143, „voll“ 123/159. Teil 2 (v4-3b-querschnitt-2.test.js)
       senkt diese Werte weiter und prüft sie dort; hier bleiben nur die Werte, die Teil 2 nicht ändert, und die Dateien
       von Teil 1 (unten). */
    /* Je Datei: in Teil 1 übrig nur die Ausnahmen. */
    const je = Object.fromEntries(inv.eintraege.filter((x) => hauptansicht(x) === ZEILE).map((x) => [x.datei, x]));
    expect(TEIL1.map((d) => [je[d].formLiterale, je[d].rgb + je[d].hex])).toEqual([[1, 3], [2, 0], [4, 0], [1, 3]]);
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
      expect(inlineStufen(lies(datei)), datei).toEqual(stellen.map((s) => s.stufe));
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
    expect(NEU_SEIT_BASIS).toEqual(["src/ansichten/rueckmeldungen.jsx", "src/ansichten/monatsklaerung.jsx"]);   // W107: die früheren zehn Dateien stehen in ihren Zeilen
    expect(DATEIEN_W107.filter((d) => alle.includes(d) || d in fx.schnitte[SCHNITT].dateien)).toEqual([]);   // W107: keine der elf in Zeile oder Fixture
    expect(DATEIEN_W107).toHaveLength(19);   // 18.12.: +einladungen-stapel.jsx; 17.12.: +entwurfsmodell-steuerung.jsx; 13.12.: +urlaubsfristen.jsx; 12.12.: +urlaubsanspruch.jsx
    for (const d of NEU_SEIT_BASIS) {
      expect(d in fx.schnitte[SCHNITT].dateien, `${d} steht nicht in der Fixture`).toBe(false);
      const x = inv.eintraege.find((y) => y.datei === d);
      expect([x.formLiterale, x.rgb + x.hex], `${d}: 0 Literale`).toEqual([0, 0]);
    }
    const mitBasis = alle.filter((d) => !NEU_SEIT_BASIS.includes(d));
    expect(Object.keys(fx.schnitte[SCHNITT].dateien).sort()).toEqual(mitBasis);
    expect(fixtureBefunde(fx, SCHNITT, mitBasis)).toEqual([]);
    expect(abgleichMitFixture(fx, SCHNITT, QUERSCHNITT_ZUORDNUNG, lies)).toEqual([]);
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
    /* W107: schichtmodelle.jsx steht in der Fixture jetzt unter Plan/Dienstplan (byte-gleich, v4-3b-plan.test.js); vorher 25. */
    expect(dateien).toHaveLength(24);
    for (const d of dateien) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((QUERSCHNITT_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis`).toBe(fx.dateien[d].sha256);
    }
  });

  it("Feld- und ARIA-Attribute in Reihenfolge wie auf der Basis (Teil 1)", () => {
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(ohneW196Nachtrag(d, ohneUngeprueftKennzeichnung(d, lies(d))));   // W196: das Grundfeld (maxLength, disabled) ist die dokumentierte Abweichung; der Rest bleibt gleich der Basis
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation (alt, kante, Stufe, Token, Text, Attribut, Anzahl) fällt ohne Git auf", () => {
    const fx = ladeBasisFixture(WURZEL);
    const basisSumme = (d) => fx.schnitte[SCHNITT].dateien[d].sha256;
    const mit = (datei, i, x) => ({ ...QUERSCHNITT_ZUORDNUNG,
      [datei]: QUERSCHNITT_ZUORDNUNG[datei].map((s, j) => (j === i ? { ...s, ...x } : s)) });
    expect(abgleichMitFixture(fx, SCHNITT, mit(FARBWAHL, 2, { alt: 12 }), lies))
      .toEqual([`${FARBWAHL}: Farbpunkt: Auswahlfläche: Basis 10, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(APP, 7, { kante: 32 }), lies))
      .toEqual([`${APP}: Seitenleiste: Kürzel 30×30: kante 32 nicht im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(DIAGRAMME, 0, { kante: 10 }), lies)[0])
      .toBe(`${DIAGRAMME}: LinienDiagramm: Punkt 8×8 (aktiv 11×11): Basis 50 %, Tabelle alt 4 kante 10`);
    expect(abgleichMitFixture(fx, SCHNITT, { ...QUERSCHNITT_ZUORDNUNG, [GESTALT]: [] }, lies)[0])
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
    expect(AUSNAHMEN.filter((a) => a.art === "form" || a.art === "fuss")).toHaveLength(6);
    expect(AUSNAHMEN.filter((a) => a.art === "schatten")).toHaveLength(2);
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
    expect(wahl).toContain("border:3px solid #fff");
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
