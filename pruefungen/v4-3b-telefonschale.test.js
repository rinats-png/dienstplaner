/* ==========================================================================
   V4-3b (achter Schnitt) — Hauptansicht Telefonschale: Form-Literale auf Radiusstufen

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…). Keine Neugestaltung.
   Zuordnung wie Plan bis Import (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die nächste
   (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Die Hauptansicht umfasst laut Inventar eine Datei: src/ansichten/mobil.jsx (Heute, Mein Plan, Anliegen, Mehr; Rolle
   mitarbeiter). Dazu die vier festen Radien der Telefonschalen-Klassen im globalen Stil (src/gestalt/stil.js: .m-zahl,
   .m-tabs button, .m-blatt, .m-griff), die V4-3a ausdrücklich an diesen Schritt übergeben hat (Nachtrag V4-3a,
   „Bewusst nicht in V4-3a“). Die Klassen stehen nur in mobil.jsx.

   Beleg „nichts außer Radius“: Rückrechnung je Datei — der heutige Quelltext, mit den alten Werten aus der festen
   Tabelle zurückgesetzt, ergibt byte-gleich den Basis-Quelltext (SHA-256: mobil.jsx aus der Fixture, stil.js als
   feste Konstante unten; beides ohne Git). Farbliterale: keine, vorher wie nachher.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { ohneCodexW2W3 } from "./codex-w2w3-nachtrag.mjs";   // Codex W2/G/W3-Integration, Kommentar dort
import { ohneCodexIntegration } from "./codex-integration-nachtrag.mjs";   // Codex-Integration App #214, Kommentar dort
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare, globalerStil } from "../werkzeug/v4-inventar.mjs";
import { MobilSchale, MKarte, MBlatt, M_TABS } from "../src/ansichten/mobil.jsx";
import { demobestand } from "../src/lib/fachlogik.js";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, sha256, basisText } from "./v4-radiusstufen.mjs";
import { ohneStempelhinweis } from "./stempelhinweis-1213-nachtrag.mjs";   // 13.12.: Stempelhinweis über jedem Reiter, Kommentar dort
import { ohneKleinkram1213 } from "./kleinkram-1213-nachtrag.mjs";   // 13.12.: Abwesenheitshinweis beim Tausch, Kommentar dort
import { ohnePerf1212 } from "./perf-1212-nachtrag.mjs";   // Themenwechsel „Prüfung“: Übergänge und Befundzeilen, Kommentar dort
import { ohneW110Kopfband } from "./w110-nachtrag.mjs";   // W110 Kopfband (Koordinator 04.12.): gestalt/stil.js +12 Zeilen, Kommentar dort
import { ohneW12MobileA11y } from "./w12-mobile-a11y-nachtrag.mjs";   // W12-FIX-MOBILE-A11Y: stil.js +11 Z.
import { ohneW136Lasttext } from "./w136-nachtrag.mjs";   // W136 c′ (Koordinator 05.12.): mobil.jsx Lasttext, 3 Stellen, Kommentar dort
import { ohneWCrystalB } from "./w-crystal-b-nachtrag.mjs";   // W-CRYSTAL-B: CR12-148 (mobil.jsx C.violet -> var(--v4-nacht))
import { ohneW161Entwurf } from "./w161-nachtrag.mjs";   // W161 (Koordinator 05.12., zu W160 B2): mobil.jsx Monatskachel „noch nicht veröffentlicht“, 1 Stelle, Kommentar dort
import { ohneW162NurFrei } from "./w162-nachtrag.mjs";   // W162 (Koordinator 05.12., Folge aus W161): mobil.jsx Liste „Nur frei“ ohne Absturz, 3 Stellen, Kommentar dort
import { ohneW164Texte } from "./w164-nachtrag.mjs";   // W164 (Koordinator 05.12., Opus-Befunde zu W162): mobil.jsx leere Liste bei Entwurf, „nicht beschäftigt“, 4 Stellen, Kommentar dort
import { ohneWp19Gd } from "./wp19-gd-nachtrag.mjs";   // WP-19.7 GD-B1 (Review-Auflage): mobil.jsx Pausenfeld beim zweiten Ausstempeln, 3 Stellen, Kommentar dort
import { ohneVerwerfen1212 } from "./verwerfen-1212-nachtrag.mjs";   // Rückfrage „Eingaben verwerfen?“ (Kommentar dort)
import { ohneStoerungAntrag } from "./stoerung-antrag-nachtrag.mjs";   // 12.12.: mobil.jsx „Frei beantragen“ bleibt bis zur Bestätigung offen, 4 Stellen, Kommentar dort
import { ohneUrlaubsfristen } from "./urlaubsuebertrag-ui-nachtrag.mjs";   // 13.12.: eigener Resturlaub unter „Anliegen“, Kommentar dort
import { ohneBeschaeftigung1213 } from "./beschaeftigung-1213-nachtrag.mjs";   // 13.12.: Hinweis am Feld „Bis“, Kommentar dort
import { ohneEinsatzNachweis } from "./einsatznachweis-1213-nachtrag.mjs";   // 13.12.: Karte der Einsatznachweise, Kommentar dort
import { ohneAblauf1213 } from "./ablauf-1213-nachtrag.mjs";   // 13.12.: Tauschmeldung bei gleichem Dienst, Text der eigenen Meldung
import { ohneHoechst1212 } from "./hoechst-1212-nachtrag.mjs";   // 12.12.: Höchstzahl mit Begründung, vergangene Tauschgesuche
import { ohneTausch1212 } from "./tausch-1212-nachtrag.mjs";   // 12.12.: Tauschbörse am Telefon, Zähler offene Schichten, „ohne Uhrzeit“
import { ohneZeittext } from "./zeittext-nachtrag.mjs";   // 12.12.: zweiter Abschnitt in Zeittexten, Kommentar dort
import { ohneAbschnitt2 } from "./abschnitt2-nachtrag.mjs";   // 12.12.: mobil.jsx zweiter Abschnitt hinter Beginn und Ende, 7 Zeilen, Kommentar dort
import { ohneEinzahlZeit } from "./stempel-1212-nachtrag.mjs";   // 12.12.: mobil.jsx „1 Zeit bestätigen“, 1 Stelle, Kommentar dort
import { ohneAbweichend } from "./abweichend-nachtrag.mjs";   // 12.12.: mobil.jsx „Zeiten bestätigen“ mit „Abweichend“, Kommentar dort
import { ohneW168Leertext } from "./w168-nachtrag.mjs";   // W168 (Koordinator 05.12., Opus zu W164): mobil.jsx Leertext ganz/teilweise Entwurf, 1 Stelle, Kommentar dort
import { ohneTauschGegenseite } from "./tausch-gegenseite-nachtrag.mjs";   // 17.12.: mobil.jsx Tauschanfragen an die Gegenseite, 3 Stellen, 1 Inline-Stil, Kommentar dort
import { ohneTauschUebernahme } from "./tausch-uebernahme-nachtrag.mjs";   // 17.12.: mobil.jsx Vorwarnung vor „Ich übernehme“, 2 Stellen, Kommentar dort
import { ohneTauschTelefon } from "./tausch-telefon-nachtrag.mjs";   // 17.12.: mobil.jsx Gegenseite für den Tausch am Telefon wählen, 3 Stellen, Kommentar dort
import { ohneAntragsvorschau } from "./antragsvorschau-nachtrag.mjs";   // 17.12.: mobil.jsx Vorschau zum Antrag „Frei beantragen“, 2 Stellen, Kommentar dort
import { ohneZeitkonten } from "./zeitkonten-nachtrag.mjs";   // 17.12.: mobil.jsx Stundenkonto-Verlauf als Tabelle, 2 Stellen, Kommentar dort
import { ohneEigenerEinsatz } from "./eigener-einsatz-nachtrag.mjs";   // 17.12.: mobil.jsx „Mein Einsatz“ (Posten, Bereitschaft, Rotation), 2 Stellen, Kommentar dort
import { ohnePostfachStatus } from "./postfach-status-nachtrag.mjs";   // 17.12.: mobil.jsx Zustellstatus im Postfach, 2 Stellen, Kommentar dort
import { ohneZeitnachweis } from "./zeitnachweis-nachtrag.mjs";   // 17.12.: mobil.jsx Zeitnachweis des Monats unter dem Stundenkonto, 2 Stellen, Kommentar dort
import { ohneMeineDaten } from "./meine-daten-nachtrag.mjs";   // 17.12.: mobil.jsx „Meine Daten“ (Auskunft) im Telefon-Mehr, 3 Stellen, Kommentar dort
import { ohneAntragAntwort } from "./antrag-antwort-nachtrag.mjs";   // 17.12.: mobil.jsx Antwort der Planung bei mehrtägigen Anträgen, 1 Stelle, Kommentar dort
import { ohneTelefonMessung } from "./telefon-messung-nachtrag.mjs";   // 17.12.: mobil.jsx Namen der Tageskacheln beginnen mit dem sichtbaren Text, 5 Stellen, Kommentar dort
import { ohneCr12LegacyCss } from "./cr12-legacy-css-nachtrag.mjs";   // CR-12-APP-FIX: gestalt/stil.js (.m-wort entfernt, --v4-Tokens)
import { ohneFcColormixRest } from "./fc-colormix-rest-nachtrag.mjs";   // FC-P2-COLORMIX-REST: @supports-Wächter für color-mix() in gestalt/stil.js
import { ohneCr04Vis } from "./cr04-vis-nachtrag.mjs";   // 20.12.: CR-04-VIS Tauschbörse-Platzhalter ohne Dienst, 1 Stelle, Kommentar dort
import { ohneW4VisPolish } from "./w4-vis-polish-nachtrag.mjs";   // W4-VIS-POLISH (B4 mob-* + W3B-E2E-1)
import { ohneW12VisB7B9 } from "./w12-vis-b7-b9-nachtrag.mjs";
import { ohneC16W03 } from "./c16-w03-telefonschale-nachtrag.mjs";   // W12-VIS-B7-B9-FIX (B8 mob-blatt-wuensche)
import { ohneCrystalIconsLandscape } from "./crystal-icons-landscape-nachtrag.mjs";   // Tabler-Icons/Landscape: .bpille svg bleibt sichtbar

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => ohneCodexIntegration(d, ohneCodexW2W3(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n")));

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan bis Import). */
const BASIS = "55db4363";
const SCHNITT = "Telefonschale";
const MOBIL = "src/ansichten/mobil.jsx";
const STIL = "src/gestalt/stil.js";

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); kante = kleinere Kante, falls fest. */
const TELEFON_ZUORDNUNG = {
  [MOBIL]: [
    { wo: "MKarte (Karte der Schale)", alt: 18, stufe: "gross" },
    { wo: "Heute: Aufgabensymbol 40×40", alt: 14, kante: 40, stufe: "mittel" },
    { wo: "Stempeln: Fläche Kommen/Gehen (Höhe 56)", alt: 18, kante: 56, stufe: "gross" },
    { wo: "Mein Plan: Farbstreifen 3 px", alt: 2, kante: 3, stufe: "pille" },
    { wo: "Mein Plan: Monatsfeld (Quadrat)", alt: 12, stufe: "mittel" },
    { wo: "Tagblatt: Tausch suchen (Höhe 50)", alt: 16, kante: 50, stufe: "gross" },
    { wo: "Tagblatt: Frei beantragen (Höhe 50)", alt: 16, kante: 50, stufe: "gross" },
    { wo: "Tagblatt: gern arbeiten (Höhe 50)", alt: 16, kante: 50, stufe: "gross" },
    { wo: "Tagblatt: Wunsch (Höhe 46)", alt: 16, kante: 46, stufe: "gross" },
    { wo: "Anliegen: Frei beantragen (Höhe 52)", alt: 17, kante: 52, stufe: "gross" },
    { wo: "Anliegen: Krank melden (Höhe 52)", alt: 17, kante: 52, stufe: "gross" },
    { wo: "Anliegen: Zusagen (Höhe 46)", alt: 15, kante: 46, stufe: "gross" },
    { wo: "Anliegen: Absagen (Höhe 46)", alt: 15, kante: 46, stufe: "gross" },
    { wo: "Anliegen: Ich übernehme (Höhe 46)", alt: 15, kante: 46, stufe: "gross" },
    { wo: "Mehr: Abmelden (Höhe 46)", alt: 15, kante: 46, stufe: "gross" },
    { wo: "Checkliste: Fortschrittskreis 54×54", alt: 27, kante: 54, stufe: "pille" },
    { wo: "Checkliste: Punkt (Knopf)", alt: 14, stufe: "mittel" },
    { wo: "Checkliste: Haken 26×26", alt: 13, kante: 26, stufe: "pille" },
    { wo: "Selbstplanung: Austragen", alt: 10, stufe: "mittel" },
    { wo: "Selbstplanung: Dienst eintragen", alt: 11, stufe: "mittel" },
    { wo: "Notruf: Art wählen", alt: 14, stufe: "mittel" },
    { wo: "Offene Schichten: Zurückziehen", alt: 12, stufe: "mittel" },
    { wo: "Offene Schichten: Ich übernehme das", alt: 12, stufe: "mittel" },
    { wo: "Mehr: Mitteilungen ein/aus", alt: 12, stufe: "mittel" },
    { wo: "Mehr: E-Mail-Adresse", alt: 12, stufe: "mittel" },
    { wo: "Mehr: Zustellweg E-Mail/Gerät", alt: 10, stufe: "mittel" },
    { wo: "Zeit bestätigen: Wie geplant (Höhe 46)", alt: 15, kante: 46, stufe: "gross" },
    { wo: "Antragsblatt: Antrag stellen (Höhe 52)", alt: 17, kante: 52, stufe: "gross" },
    { wo: "Wünsche: Monatsfeld (Quadrat)", alt: 12, stufe: "mittel" },
  ],
};

/** Globaler Stil (stil.js): die vier Telefonschalen-Klassen. vorher/nachher wörtlich; kante = Höhe, falls fest. */
const STIL_ZUORDNUNG = [
  { regel: ".m-zahl", alt: 10, kante: 19, stufe: "pille",
    vorher: "height:19px; padding:0 4px; border-radius:10px;", nachher: "height:19px; padding:0 4px; border-radius:var(--v4-r-pille);" },
  { regel: ".m-tabs button", alt: 16, stufe: "gross",
    vorher: "border:0; border-radius:16px; background:transparent;", nachher: "border:0; border-radius:var(--v4-r-gross); background:transparent;" },
  { regel: ".m-blatt", alt: 26, stufe: "gross",
    vorher: "border-radius:26px 26px 0 0;", nachher: "border-radius:var(--v4-r-gross) var(--v4-r-gross) 0 0;" },
  { regel: ".m-griff", alt: 3, kante: 4.5, stufe: "pille",
    vorher: "height:4.5px; border-radius:3px;", nachher: "height:4.5px; border-radius:var(--v4-r-pille);" },
];
/** SHA-256 von src/gestalt/stil.js (LF) auf der Basis 55db4363 (git show 55db4363:src/gestalt/stil.js). */
const STIL_BASIS_SHA256 = "5fce0b5f584eaeeafced50967ee22c0f0f6374c8d9ced8419c9da6cd897a546f";

/** Bewusste Abweichung von der Basis, nicht Teil des Radiusschnitts: „Fest eingeplant“ (WP-I7 Teil 6, Anheften;
 *  Betreiberentscheidung, Hinweis an eigenen angehefteten Einteilungen) — ein Import, der Baustein MFest (ohne Inline-Stil,
 *  ohne Radius), vier Einhängestellen und ein Zusatz im zugänglichen Namen des Monatsfelds. Die Rückrechnung nimmt genau
 *  diese Stellen wörtlich zurück (jede genau einmal); danach muss der Text byte-gleich die Basis ergeben. Jede weitere
 *  Änderung an mobil.jsx macht die Prüfung rot, wie zuvor. Prüfung des Hinweises: pruefungen/fest-eingeplant.test.js.
 *  Text und Prüfung kommen aus src/ansichten/anheftungen.jsx (eine Quelle, #605). */
const NACHTRAG_FEST = [
  ['import { festEingeplant, FEST_EINGEPLANT_TEXT } from "./anheftungen.jsx";\n', ""],
  ["/* „Fest eingeplant“ (WP-I7 Teil 7): sichtbarer Text, keine Aktion; nur an eigenen Einteilungen (Kennzeichen des Servers, anheftungen.jsx). */\n"
    + "const MFest = () => (\n"
    + '  <div className="ssub" data-fest-eingeplant=""><Pill size="sm">{FEST_EINGEPLANT_TEXT}</Pill></div>);\n', ""],
  ["          {festEingeplant(m, p.id, d0) && <MFest />}\n", ""],
  ["                  {da && festEingeplant(m, ich.id, d) && <MFest />}\n", ""],
  ['${da && festEingeplant(m, ich.id, d) ? `, ${FEST_EINGEPLANT_TEXT}` : ""}`)}', "`)}"],
  ["                {festEingeplant(m, ich.id, gewaehlt.datum) && <MFest />}\n", ""],
];

/** Bewusste Abweichung (W3, 2026-12-03, offener Punkt 1, Auftrag des Koordinators): Wachbuch für Beschäftigte am Telefon —
 *  ein Import, eine Zeile unter „Mehr“ (nur mit wirkendem Modul, ansichtErlaubt MODULARBEIT) und ein Blatt (+1 Dialogstelle)
 *  mit src/module/arbeitsplatz.js. Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau diese Stellen
 *  wörtlich zurück (jede genau einmal). Prüfung des Inhalts: pruefungen/modul-arbeitsplatz.test.js. */
const NACHTRAG_WACHBUCH = [
  ['import { ModulArbeitsplatz } from "../module/arbeitsplatz.js";\n', ""],
  /* W7-Bitte (Koordinator 2026-12-03): Beschriftung aus arbeitsplatzModule (modulArbeitBeschriftung, app/navigation.js):
     „Wachbuch“, „Bereiche“ oder „Wachbuch und Bereiche“; dafür ein Name mehr im Import der Navigation. */
  ['import { NAV_BETREIBER, NAV_KUNDE, ansichtErlaubt, modulArbeitBeschriftung } from "../app/navigation.js";\n',
    'import { NAV_BETREIBER, NAV_KUNDE, ansichtErlaubt } from "../app/navigation.js";\n'],
  ['        {ansichtErlaubt(sitz, "MODULARBEIT") && <MZeile links={modulArbeitBeschriftung(sitz).titel} unten={modulArbeitBeschriftung(sitz).unten} onClick={() => oeffnen("module")} />}\n', ""],
  ['      <MBlatt offen={blatt === "module"} onClose={() => setBlatt(null)} titel={modulArbeitBeschriftung(sitz).titel}><ModulArbeitsplatz sitz={sitz} akt={akt} ohneTitel /></MBlatt>\n\n', ""],
];

/** Bewusste Abweichung (BP-B1, 2026-12-10, Befund der Abnahme Pflege, docs/acc45/wp19-modul-rest-nachweis.md Abschnitt 5): Beschäftigte
 *  sehen ihren eigenen Bereich in „Mein Plan“ — ein Import und eine Renderzeile (mit Kommentar) mit src/module/eigener-bereich.js
 *  (nur bei wirkendem Modul „bereichsplan“). Kein Radius, keine Farbe, kein Inline-Stil in mobil.jsx. Die Rückrechnung nimmt genau diese
 *  Stellen wörtlich zurück (jede genau einmal). Prüfung des Inhalts: pruefungen/bp1-eigener-bereich.test.js. */
const NACHTRAG_BP1 = [
  ['import { EigenerBereich } from "../module/eigener-bereich.js";\n', ""],
  ["      {/* BP-B1: eigener Bereich, nur bei wirkendem Modul */}\n      <EigenerBereich m={m} ich={ich} />\n\n", ""],
];

/** Bewusste Abweichung (W3, 2026-12-03, Auftrag des Koordinators: Telefon-Reiter nach der Designreferenz design/referenz/,
 *  Ansichten 43–46): Reiter „Plan“ statt „Mein Plan“ (für Bildschirmleser weiter „Mein Plan“, versteckter Vorsatz, WCAG
 *  2.5.3) und Symbole Haus, Kalender, Tausch, Punkte. Kein Radius, keine Farbe, kein Inline-Stil; die Gestalt der Leiste
 *  steht in der Rahmenschicht (src/app/rahmen-stil.js). Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede
 *  genau einmal, sonst rot). Prüfung des Inhalts: pruefungen/rahmen-navigation.test.js. */
const NACHTRAG_REITER = [
  ['  { id: "heute", label: "Heute", icon: "haus" },\n'
    + '  { id: "plan", label: "Plan", vor: "Mein ", icon: "kalender" },\n'
    + '  { id: "anliegen", label: "Anliegen", icon: "tausch" },\n'
    + '  { id: "mehr", label: "Mehr", icon: "mehr" },\n',
  '  { id: "heute", label: "Heute", icon: "heute" },\n'
    + '  { id: "plan", label: "Mein Plan", icon: "kalender" },\n'
    + '  { id: "anliegen", label: "Anliegen", icon: "stift" },\n'
    + '  { id: "mehr", label: "Mehr", icon: "menue" },\n'],
  /* Name „Mein Plan“ als aria-label am Reiter statt eines versteckten Spans (.nurLeser): den meldete die Wache
     „abgeschnitten“ in e2e/v4-visuell (overflow:hidden, Inhalt breiter als 1 px). WCAG 2.5.3 bleibt erfüllt. */
  [' aria-current={tab === t.id ? "page" : undefined} aria-label={t.vor ? `${t.vor}${t.label}` : undefined}>\n',
    ' aria-current={tab === t.id ? "page" : undefined}>\n'],
  /* Rahmen-Auftrag (W8-Bewertung, Ansicht 43–46): Die Referenz hat keine Kopfleiste mit Marke und Postknopf über den
     Reitern; jede Seite beginnt mit ihrem Titel. Die Mitteilungen bleiben erreichbar über „Mehr“ → „Mitteilungen“ (gab es
     schon), die Zahl der ungelesenen steht jetzt am Reiter „Mehr“ (Name aus dem Inhalt: „Mehr 2 ungelesen“). Ohne Marke
     entfallen die Importe von Logo, Wortmarke und dunkelAktiv. Kein Radius, keine Farbe, kein Inline-Stil. */
  ['import { C } from "../farben.js";', 'import { C, dunkelAktiv } from "../farben.js";'],
  ['import { urlaubAntragFehler } from "../lib/antragpruefung.js";\n',
    'import { Logo } from "../ui/logo.jsx";\nimport { Wortmarke } from "../marke.jsx";\nimport { urlaubAntragFehler } from "../lib/antragpruefung.js";\n'],
  ['    <div className="m-schale">\n      <main ',
    '    <div className="m-schale">\n      <header className="m-kopf">\n        <Logo size={24} />\n'
    + '        <span className="m-wort"><Wortmarke hell={dunkelAktiv()} hoehe={12} alt="" /></span>\n'
    + '        <button onClick={() => oeffnen("post")} className="m-postknopf"\n'
    + '          aria-label={`Mitteilungen${ungelesen ? `, ${ungelesen} ungelesen` : ""}`}>\n'
    + '          <Icon n="brief" size={19} />\n          {ungelesen > 0 && <span className="m-zahl">{ungelesen}</span>}\n'
    + '        </button>\n      </header>\n\n      <main '],
  ['            {t.id === "mehr" && ungelesen > 0 && <span className="m-zahl">{" "}{ungelesen}<span className="nurLeser"> ungelesen</span></span>}\n', ""],
];
/** Bewusste Abweichung (W3, 2026-12-03, vierter Auftrag des Koordinators: Telefon-Heute nach der Designreferenz,
 *  Ansicht 43): Kopf mit Datum, Gruß und Kürzel (TelefonKopf), der Dienst des Tages als Heldenkachel (Klassen th-…, ohne
 *  Inline-Stil und ohne Radius), darunter Wochenleiste und zwei Kacheln (TelefonWoche, TelefonKacheln) aus
 *  src/komponenten/telefon-heute.jsx; Aussehen in src/app/start-stil.js (nur Tokens). Stempeln, „Fest eingeplant“,
 *  Korrekturen, Aushänge und Aufgaben bleiben unverändert. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück
 *  (jede genau einmal, sonst rot). Prüfung des Inhalts: pruefungen/startseite.test.js. */
// zeit-ok: „new Date()“ steht unten nur als Text der Basisfassung von mobil.jsx (Rückrechnung), der Test liest keine Uhr.
const NACHTRAG_HEUTE = [
  ['import { TelefonKopf, TelefonWoche, TelefonKacheln } from "../komponenten/telefon-heute.jsx";\n', ""],
  ["  const wichtig = (m.aushang || []).filter((x) => x.wichtig && (!x.bis || x.bis >= d0));\n\n"
    + "  return (\n    <div>\n      <TelefonKopf p={p} d0={d0} />\n",
  "  const stunde = new Date().getHours();\n"
    + '  const gruss = stunde < 5 ? "Gute Nacht" : stunde < 11 ? "Guten Morgen" : stunde < 18 ? "Guten Tag" : "Guten Abend";\n'
    + "  const wichtig = (m.aushang || []).filter((x) => x.wichtig && (!x.bis || x.bis >= d0));\n\n"
    + "  return (\n    <div>\n"
    + "      <div style={{ marginBottom: 22 }}>\n"
    + "        <Rubrik>{fLang(d0)}</Rubrik>\n"
    + '        <h1 style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-.04em", margin: "8px 0 0", lineHeight: 1.12 }}>\n'
    + '          {(p.vorname || "").trim()\n'
    + "            ? <>{gruss},<br /><b style={{ fontWeight: 700 }}>{p.vorname.trim()}</b>.</>\n"
    + "            : <>{gruss}.</>}\n"
    + "        </h1>\n"
    + "      </div>\n"],
  ['        <section className="th-held" aria-label="Dein Dienst heute">\n'
    + '          <div className="th-oben"><span className="th-rubrik">Dein Dienst heute</span><span className="th-marke">{da.name}</span></div>\n'
    + '          <div className="th-zeit">{da.start} – {da.ende}</div>\n'
    + '          <div className="th-ort">{n1(dauer(da))} h{da.ort ? ` · ${da.ort}` : ""}</div>\n',
  "        <MKarte style={{ padding: 22, background: `${da.farbe}0E`, border: `1px solid ${da.farbe}33` }}>\n"
    + "          <Rubrik style={{ color: lesbar(da.farbe) }}>Dein Dienst heute</Rubrik>\n"
    + '          <div style={{ fontSize: 27, fontWeight: 650, letterSpacing: "-.03em", margin: "9px 0 4px" }}>\n'
    + "            {da.name}</div>\n"
    + "          <div style={{ fontSize: 17, color: C.dim, ...NUM }}>\n"
    + "            {da.start} – {da.ende} · {n1(dauer(da))} h</div>\n"
    + "          {da.ort && <div style={{ fontSize: 14, color: C.dimmer, marginTop: 5 }}>{da.ort}</div>}\n"],
  ['          <div className="th-stempel"><MStempel sitz={sitz} akt={akt} vorgang={vorgang} /><StempelPuffer akt={akt} /></div>\n'
    + "        </section>\n",
  "          <div style={{ marginTop: 18 }}><MStempel sitz={sitz} akt={akt} vorgang={vorgang} /><StempelPuffer akt={akt} /></div>\n"
    + "        </MKarte>\n"],
  ['      <TelefonWoche m={m} p={p} d0={d0} onPlan={() => setTab("plan")} />\n'
    + "      <TelefonKacheln m={m} p={p} d0={d0} setTab={setTab} />\n", ""],
];
/** Zweite bewusste Abweichung (W5, Befund P-2 des Push-Browsernachweises 2026-12-03, pruefungen/push-oberflaeche-w5.test.js):
 *  Die Karte „Mitteilungen auf diesem Gerät“ zeigt den Stand der Anmeldung dieses Geräts (SP.pushAktiv()) statt der bloßen
 *  Browser-Erlaubnis (SP.pushErlaubt()). Genau diese fünf Aufrufe werden zurückgenommen; sonst nichts. */
const NACHTRAG_PUSH = ["SP.pushAktiv()", "SP.pushErlaubt()", 5];
/** Dritte bewusste Abweichung (W5, Beobachtungen aus dem Push-Browsernachweis, Auftrag 2026-12-03):
 *  (1) Die Telefonschale wechselt den Reiter, wenn bei offenem Fenster auf eine Push-Mitteilung getippt wird (reiterHoeren,
 *      pruefungen/push-klickziel-w5.test.js) — ein Import-Name und eine Effektzeile.
 *  (2) „Was geht wohin“ zeigt Push nach dem Stand dieses Geräts statt nach dem Merker an der Person, der nicht mehr über das
 *      Ganzspeichern geschrieben wird (pruefungen/push-umschalten-w5.test.js) — ein Aufruf.
 *  Kein Radius, keine Farbe, kein Inline-Stil. Jede Stelle wird genau einmal wörtlich zurückgenommen, vor NACHTRAG_PUSH. */
const NACHTRAG_W5_KLICK = [
  ['import { verknuepfungAnwenden, reiterHoeren } from "../verknuepfung.js";', 'import { verknuepfungAnwenden } from "../verknuepfung.js";'],
  ["  useEffect(() => reiterHoeren(setTab), []);   // Klick auf eine Push-Mitteilung bei offenem Fenster (W5)\n", ""],
  ["const w = zustellwege(p, id, SP.pushAktiv());", "const w = zustellwege(p, id);"],
];

/** Bewusste Abweichung (W8, 2026-12-03, dritter Auftrag: Telefon „Mein Plan“ nach der Designreferenz, Ansicht 44):
 *  dritte Ansicht „Woche“ mit Blättern nach Kalenderwoche (PlanWoche, src/komponenten/uebersichten-3.jsx); „Liste“ bleibt
 *  Vorgabe, damit Liste, Monat und Tagblatt (pruefungen/fest-eingeplant.test.js) unverändert bleiben. Ein Zustand nach
 *  „gewaehlt“ (Reihenfolge der Hooks bleibt), kein Radius, keine Farbe, kein Inline-Stil. Jede Stelle wird genau einmal
 *  wörtlich zurückgenommen, vor NACHTRAG_W8_MEHR. Prüfung des Inhalts: pruefungen/w8-uebersichten-3.test.js. */
/** P18-10c (Koordinator 2026-12-03, W23; docs/acc45/P18-SCHNITT.md): „Stand vom … (Version N)“ als Rubrik von „Mein Plan“
 *  — eine Importzeile (+1 Zeile) und die Rubrik; kein Stil, keine Klasse. Ohne ENTWURFSMODELL_AN (oder ohne Marke, ohne
 *  Version) liefert standHinweis null und die Rubrik bleibt wie bisher. Wird als Erstes zurückgenommen (genau einmal).
 *  Inhalt: pruefungen/entwuerfe-p18-10c-beschaeftigte.test.js. */
const NACHTRAG_P18_10C = [
  ['import { standHinweis } from "../lib/entwurfsansicht.js";\n', ""],
  ["<MTitel rubrik={standHinweis(m, ym) || (frei ? `Freigegeben · Stand ${frei.stand}` : \"Entwurf\")}",
    "<MTitel rubrik={frei ? `Freigegeben · Stand ${frei.stand}` : \"Entwurf\"}"],
];

const NACHTRAG_W8_PLAN = [
  ["import { MehrListe } from \"../komponenten/uebersichten-2.jsx\";\nimport { PlanWoche } from \"../komponenten/uebersichten-3.jsx\";\nimport { planWoche, wocheAb } from \"../komponenten/uebersichten-daten.js\";\n",
   "import { MehrListe } from \"../komponenten/uebersichten-2.jsx\";\n"],
  ["  const [gewaehlt, setGewaehlt] = useState(null);\n  const [woche, setWoche] = useState(() => wocheAb(heute()));   // W8: Ansicht „Woche“, Blättern nach KW (Referenz 44)\n",
   "  const [gewaehlt, setGewaehlt] = useState(null);\n"],
  ["          options={[{ id: \"liste\", label: \"Liste\" }, { id: \"woche\", label: \"Woche\" }, { id: \"monat\", label: \"Monat\" }]} />}>",
   "          options={[{ id: \"liste\", label: \"Liste\" }, { id: \"monat\", label: \"Monat\" }]} />}>"],
  ["      {ansicht === \"woche\" ? (\n        <PlanWoche m={m} woche={planWoche(m, ich, woche)} heuteD={heute()} blaettern={(k) => setWoche(wocheAb(woche, k))}\n          waehle={(datum, t) => setGewaehlt({ datum, t })} fest={(d) => festEingeplant(m, ich.id, d)} />\n      ) : ansicht === \"liste\" ? (",
   "      {ansicht === \"liste\" ? ("],
];

/** Bewusste Abweichung (W8, 2026-12-03, Auftrag des Koordinators: Telefon „Mehr“ nach der Designreferenz, Ansicht 46;
 *  mit W3 abgestimmt, Kopf und Reiterleiste unberührt): Die Einträge unter „Mehr“ stehen je als eigene Karte mit Symbol
 *  (MehrListe, src/komponenten/uebersichten-2.jsx; Aussehen nur Tokens in uebersichten-stil.js). Dieselben Ziele, Texte
 *  und Bedingungen; kein Radius, keine Farbe. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau
 *  einmal, sonst rot), vor NACHTRAG_WACHBUCH. Prüfung des Inhalts: pruefungen/w8-uebersichten-2.test.js.
 *  Zusammenführung mit W3 (W7-Bitte): Titel und Unterzeile des Eintrags „module“ kommen beidseits aus
 *  modulArbeitBeschriftung(sitz); NACHTRAG_WACHBUCH nimmt danach die MZeile mit diesem Aufruf zurück. */
const NACHTRAG_W8_MEHR = [
  ["import { MehrListe } from \"../komponenten/uebersichten-2.jsx\";\n", ""],
  ["      <MehrListe eintraege={(() => {\n        const t = personTag(m, p, heute());\n        const st = t && t.dienstId ? checkStand(m, p.id, heute(), t.dienstId) : null;\n        const runde = laufendeRunde(m), offeneS = meineOffenenSchichten(m, p.id).length;\n        return [\n          { key: \"notruf\", icon: \"notruf\", ton: \"rot\", titel: \"Hilfe anfordern\", unten: \"Notruf an die Schichtverantwortung\", onClick: () => oeffnen(\"notruf\") },\n          st && { key: \"checkliste\", icon: \"pruefliste\", ton: st.vollstaendig ? \"ok\" : \"warn\", titel: \"Checkliste heute\",\n            unten: st.vollstaendig ? \"alles erledigt\" : `noch ${st.pflichtGesamt - st.pflichtFertig} Pflichtpunkte`,\n            rechts: st.vollstaendig ? undefined : `${st.fertig}/${st.gesamt}`, onClick: () => oeffnen(\"checkliste\") },\n          runde && { key: \"selbstplan\", icon: \"kalender\", titel: \"Selbstplanung\", rechts: selbstplanStand(m, runde, p.id).eingetragen || undefined,\n            unten: `Bis ${fKurz(runde.schliesst)} deine Dienste wählen`, onClick: () => oeffnen(\"selbstplan\") },\n          { key: \"offene\", icon: \"sonne\", ton: \"blau\", titel: \"Offene Schichten\", rechts: offeneS || undefined,\n            unten: offeneS ? \"Dienste, die du übernehmen kannst\" : \"gerade nichts frei\", onClick: () => oeffnen(\"offene\") },\n          { key: \"wuensche\", icon: \"stern\", ton: \"warn\", titel: \"Wunschdienste\", unten: \"Gern oder lieber nicht\", onClick: () => oeffnen(\"wuensche\") },\n          { key: \"verfuegbar\", icon: \"uhr\", titel: \"Verfügbarkeit\", unten: \"Wann kannst du arbeiten?\", onClick: () => akt.oeffneVerfuegbarkeit(p.id) },\n          { key: \"nachweise\", icon: \"schild\", ton: nachweise.some((x) => x.stand === \"abgelaufen\") ? \"rot\" : \"ok\", titel: \"Meine Nachweise\",\n            unten: nachweise.length ? nachweise.map((x) => x.qual.name).join(\", \") : \"alle gültig\", onClick: () => oeffnen(\"nachweise\") },\n          ansichtErlaubt(sitz, \"MODULARBEIT\") && { key: \"module\", icon: \"buch\", titel: modulArbeitBeschriftung(sitz).titel,\n            unten: modulArbeitBeschriftung(sitz).unten, onClick: () => oeffnen(\"module\") },\n          { key: \"aushang\", icon: \"nadel\", ton: \"violett\", titel: \"Schwarzes Brett\", unten: `${(m.aushang || []).length} Aushänge`, onClick: () => oeffnen(\"aushang\") },\n          { key: \"post\", icon: \"brief\", titel: \"Mitteilungen\", unten: ungelesen ? `${ungelesen} ungelesen` : \"keine neuen\",\n            rechts: ungelesen > 0 ? <Pill size=\"sm\" tone=\"danger\">{ungelesen}</Pill> : undefined, onClick: () => oeffnen(\"post\") },\n          { key: \"melden\", icon: \"glocke\", ton: \"blau\", titel: \"Benachrichtigungen\", unten: \"E-Mail und Gerät einstellen\", onClick: () => oeffnen(\"melden\") },\n          { key: \"ics\", icon: \"export\", titel: \"Kalender abonnieren\", unten: \"Dienste im Telefonkalender\", onClick: () => akt.exportICS(p.id) },\n        ];\n      })()} />\n",
   "      <MKarte style={{ padding: \"4px 18px\" }}>\n        {(() => {\n          const t = personTag(m, p, heute());\n          const st = t && t.dienstId ? checkStand(m, p.id, heute(), t.dienstId) : null;\n          if (!st) return null;\n          return (\n            <MZeile links=\"Checkliste heute\"\n              rechts={st.vollstaendig ? <span style={{ color: C.ok, display: \"flex\" }}><Icon n=\"haken\" size={18} strokeWidth={2.2} /></span> : `${st.fertig}/${st.gesamt}`}\n              unten={st.vollstaendig ? \"alles erledigt\"\n                : `noch ${st.pflichtGesamt - st.pflichtFertig} Pflichtpunkte`}\n              onClick={() => oeffnen(\"checkliste\")} />);\n        })()}\n        {laufendeRunde(m) && (\n          <MZeile links=\"Selbstplanung\"\n            rechts={selbstplanStand(m, laufendeRunde(m), p.id).eingetragen || undefined}\n            unten={`Bis ${fKurz(laufendeRunde(m).schliesst)} deine Dienste wählen`}\n            onClick={() => oeffnen(\"selbstplan\")} />)}\n        <MZeile links=\"Offene Schichten\"\n          rechts={meineOffenenSchichten(m, p.id).length || undefined}\n          unten={meineOffenenSchichten(m, p.id).length\n            ? \"Dienste, die du übernehmen kannst\" : \"gerade nichts frei\"}\n          onClick={() => oeffnen(\"offene\")} />\n        <MZeile links=\"Hilfe anfordern\"\n          unten=\"Notruf an die Schichtverantwortung\"\n          onClick={() => oeffnen(\"notruf\")} />\n        <MZeile links=\"Benachrichtigungen\" unten=\"E-Mail und Gerät einstellen\"\n          onClick={() => oeffnen(\"melden\")} />\n        <MZeile links=\"Mitteilungen\" unten={ungelesen ? `${ungelesen} ungelesen` : \"keine neuen\"}\n          rechts={ungelesen > 0 ? <Pill size=\"sm\" tone=\"danger\">{ungelesen}</Pill> : null}\n          onClick={() => oeffnen(\"post\")} />\n        <MZeile links=\"Verfügbarkeit\" unten=\"Wann kannst du arbeiten?\"\n          onClick={() => akt.oeffneVerfuegbarkeit(p.id)} />\n        <MZeile links=\"Wunschdienste\" unten=\"Gern oder lieber nicht\"\n          onClick={() => oeffnen(\"wuensche\")} />\n        <MZeile links=\"Meine Nachweise\" ton={nachweise.some((x) => x.stand === \"abgelaufen\") ? \"danger\" : undefined}\n          unten={nachweise.length ? nachweise.map((x) => x.qual.name).join(\", \") : \"alle gültig\"}\n          onClick={() => oeffnen(\"nachweise\")} />\n        {ansichtErlaubt(sitz, \"MODULARBEIT\") && <MZeile links={modulArbeitBeschriftung(sitz).titel} unten={modulArbeitBeschriftung(sitz).unten} onClick={() => oeffnen(\"module\")} />}\n        <MZeile links=\"Schwarzes Brett\" unten={`${(m.aushang || []).length} Aushänge`}\n          onClick={() => oeffnen(\"aushang\")} />\n        <MZeile links=\"Kalender abonnieren\" unten=\"Dienste im Telefonkalender\"\n          onClick={() => akt.exportICS(p.id)} />\n      </MKarte>\n"],
];

/** Bewusste Abweichung (W3, 2026-12-03, Zusatz des Koordinators aus W4s lokaler Abnahme 24–46): Telefon nach der
 *  Designreferenz — Seitentitel (MTitel) halbfett; „Heute“ (43) mit der dunklen Karte immer oben, ohne Dienst heute mit dem
 *  nächsten veröffentlichten Dienst (naechsterDienst, telefon-heute.jsx), „Offener Dienst von gestern“ darunter und dann
 *  allein mit Stempeln; „Mein Plan“ (44) beginnt mit „Woche“, Filterpillen als Klasse m-filter (−1 Inline-Stil);
 *  „Anliegen“ (45) „Frei beantragen“ dunkel (m-tinte), „Krank melden“ neutral (m-neutral). Aussehen in start-stil.js (nur
 *  Tokens). Kein Radius geändert. Die Paare (fixtures/telefon-w3-abnahme.json, [neu, alt]) werden als Erstes, vor der
 *  Radiustabelle, wörtlich zurückgenommen (jedes genau einmal). Prüfung des Inhalts: pruefungen/startseite.test.js.
 *  Design-Abgleich nach Kennzahl (W3, 2026-12-03): die ersten zwei Paare — Import von heldOrt und die Zeile unter der
 *  Uhrzeit der Dienstkarte (Bereich, Zeit bis Dienstbeginn); je eine Zeile ersetzt, kein Stil (w3-abgleich.test.js). */
const NACHTRAG_W3_ABNAHME = JSON.parse(lies("pruefungen/fixtures/telefon-w3-abnahme.json"));

/** Bewusste Abweichung (W9-B2, 2026-12-03, Auftrag des Koordinators): „Mehr → Kalender abonnieren“ öffnet das Abo-Blatt
 *  (KalenderAbo, src/komponenten/kalender-abo.jsx; Serverfeed wie in den Einstellungen, gleiche Rechte über
 *  kalenderAboErlaubt) statt nur die Monatsdatei zu laden. Ein Import, der Eintrag und ein Blatt; kein Radius, keine Farbe,
 *  kein Inline-Stil in mobil.jsx. Jede Stelle wird genau einmal wörtlich zurückgenommen, als Erstes.
 *  Prüfung des Inhalts: pruefungen/kalender-telefon-w9.test.js. */
const NACHTRAG_W9_KALENDER = [
  ["import { KalenderAbo, kalenderAboErlaubt } from \"../komponenten/kalender-abo.jsx\";\n", ""],
  ["          kalenderAboErlaubt(sitz) && { key: \"ics\", icon: \"export\", titel: \"Kalender abonnieren\", unten: \"Dienste im Telefonkalender, aktualisiert sich von selbst\", onClick: () => oeffnen(\"kalender\") },   // W9-B2: Abo statt Monatsdatei\n",
   "          { key: \"ics\", icon: \"export\", titel: \"Kalender abonnieren\", unten: \"Dienste im Telefonkalender\", onClick: () => akt.exportICS(p.id) },\n"],
  ["      <MBlatt offen={blatt === \"kalender\" && kalenderAboErlaubt(sitz)} onClose={() => setBlatt(null)} titel=\"Kalender abonnieren\">\n        <KalenderAbo p={p} akt={akt} melde={akt.melde} />\n      </MBlatt>\n\n", ""],
];

/** Bewusste Abweichung (W4, 2026-12-03, Befund AB-2 aus docs/acc45/W9-AGENT-BROWSER.md, Auftrag des Koordinators; mit W3
 *  abgestimmt): Die Telefonschale bekommt den Sprunglink „Zum Inhalt springen“ (Klasse sprung wie der Rahmen), der Inhalt
 *  das Ziel id="m-inhalt" (tabIndex -1), und ein Reiterwechsel setzt den Fokus an den Anfang des neuen Inhalts
 *  (WCAG 2.4.1/2.4.3). Kein Radius, keine Farbe, kein Inline-Stil. Wird als Allererstes wörtlich zurückgenommen (jede
 *  Stelle genau einmal). Prüfung des Inhalts: pruefungen/w4-ab-zugang.test.js. */
const NACHTRAG_W4_FOKUS = [
  ["  const oeffnen = (was) => setBlatt(was);\n"
    + "  /* AB-2 (W9): Nach dem Reiterwechsel steht der Fokus am Anfang des neuen Inhalts, nicht unten auf dem Reiter. */\n"
    + "  const inhalt = useRef(null);\n"
    + "  const wechsle = (id) => { setTab(id); if (inhalt.current) inhalt.current.focus({ preventScroll: true }); };\n",
  "  const oeffnen = (was) => setBlatt(was);\n"],
  ['    <div className="m-schale">\n      <a href="#m-inhalt" className="sprung">Zum Inhalt springen</a>\n'
    + '      <main id="m-inhalt" ref={inhalt} tabIndex={-1} style={{ padding: "20px 18px 10px" }}>',
  '    <div className="m-schale">\n      <main style={{ padding: "20px 18px 10px" }}>'],
  ["onClick={() => wechsle(t.id)}", "onClick={() => setTab(t.id)}"],
];

/** Bewusste Abweichung (W38, 2026-12-04, Auftrag des Koordinators: Telefon Heute näher an Referenz 43): Ohne Dienst
 *  heute und ohne nächsten veröffentlichten Dienst ist die oberste Karte („Heute frei“, Abwesenheit) jetzt ebenfalls die
 *  dunkle Heldenkachel (Klassen th-held th-frei, Aussehen in src/app/start-stil.js, nur Tokens) statt einer hellen,
 *  zentrierten Karte. Texte, Bedingungen und Reihenfolge unverändert; kein Radius, keine Farbe; −3 Inline-Stile
 *  (Kartenrahmen, Titel, Unterzeile). Wird als Allererstes wörtlich zurückgenommen (jede Stelle genau einmal).
 *  Prüfung des Inhalts: pruefungen/entwuerfe-oberflaeche.test.js, pruefungen/oberflaeche-render.test.js. */
const NACHTRAG_W38_HEUTE = [
   [
    "        <div className=\"th-held th-frei\">\n          <div className=\"th-zeit\">\n            {t.abwesenheit ? abwArt(t.abwesenheit.art).label : \"Heute frei\"}</div>\n          <div className=\"th-ort\">\n",
    "        <MKarte style={{ padding: 22, textAlign: \"center\" }}>\n          <div style={{ fontSize: 21, fontWeight: 600, marginBottom: 6 }}>\n            {t.abwesenheit ? abwArt(t.abwesenheit.art).label : \"Heute frei\"}</div>\n          <div style={{ fontSize: 14.5, color: C.dim }}>\n"
   ],
   [
    "          </div>\n        </div>)}\n\n      <KorrekturKarte",
    "          </div>\n        </MKarte>)}\n\n      <KorrekturKarte"
   ]
  ];

/** Bewusste Abweichung (W38, 2026-12-04, Auftrag des Koordinators: Telefon Mein Plan näher an Referenz 44): MKarte mit
 *  ton="warn" (einzige Verwendung: „n Zeiten bestätigen“ in „Mein Plan“) als gefülltes Band in der Hinweisfläche
 *  (C.warnLight, Token) und flacher (Innenabstand 2px 14px statt 16) wie die Referenz. Kein Radius, keine neue Farbe,
 *  kein neuer Inline-Stil; Text, Bedienung (Karte öffnet die Zeiten) unverändert. Wird als Allererstes wörtlich
 *  zurückgenommen (jede Stelle genau einmal). */
const NACHTRAG_W38_PLAN = [
   [
    "style={{ background: ton === \"warn\" ? C.warnLight : C.flaeche,",
    "style={{ background: C.flaeche,"
   ],
   [
    "padding: ton === \"warn\" ? \"2px 14px\" : 16, marginBottom: 10,",
    "padding: 16, marginBottom: 10,"
   ]
  ];

/** Bewusste Abweichung (2026-12-08, Befunde der Anwenderabnahme am Telefon): eigene offene Anträge, Rückfrage vor dem
 *  Tauschgesuch und Zurücknehmen, antippbarer nächster Dienst, Sprungziele der Aufgaben und des Stundenrings, Pause an den
 *  Diensten, Mitteilungsknopf nur mit eingerichtetem Schlüssel. Kein Radius, kein Inline-Stil, kein Dialog hinzu (Aussehen
 *  in src/app/start-stil.js, nur Tokens). Die Paare (fixtures/telefon-bedienung.json, [neu, alt]) werden als Erstes, vor
 *  allen älteren Nachträgen, wörtlich zurückgenommen (jedes genau einmal). Prüfung: pruefungen/telefon-bedienung.test.js. */
const NACHTRAG_BEDIENUNG = JSON.parse(lies("pruefungen/fixtures/telefon-bedienung.json"));

/** Bewusste Abweichung (PUSH-1, 2026-12-11): „Einschalten“ wird bei serverseitig gesperrten neuen Anmeldungen nicht angeboten
 *  (pushAnmeldung aus /zustellung/schluessel) — eine Stelle in mobil.jsx, kein Radius, keine Farbe, kein Inline-Stil. Die
 *  Rückrechnung nimmt sie wörtlich zurück (genau einmal), zuerst, weil sie die jüngste Änderung ist. */
const NACHTRAG_PUSH1 = [
  ["setPushBereit(!!(w && w.vapid) && !(w && w.pushAnmeldung === false))", "setPushBereit(!!(w && w.vapid))"],
];

/** Bewusste Abweichung (Kontobeginn, 2026-12-12): Hinweis am Stundenkonto, wenn kein Kontobeginn hinterlegt ist — Import und
 *  eine Zeile vor dem Kontoblatt. Die jüngste Änderung: Sie wird zuerst zurückgenommen. Prüfung: kontobeginn-hinweis.test.js. */
const NACHTRAG_KONTOBEGINN = [
  ['import { KontobeginnHinweis } from "../komponenten/kontobeginn-hinweis.jsx";\n', ""],
  ['        {Number.isFinite(ktoJetzt) && <KontobeginnHinweis sitz={sitz} akt={akt} person={ich} ym={heute().slice(0, 7)} />}\n', ""],
];

/** Heutiger mobil.jsx-Quelltext mit den alten Werten der Tabelle zurückgesetzt (und dem Nachtrag zurückgenommen). */
/** Bewusste Abweichung (Postfach, 2026-12-12): Mitteilungen neueste zuerst, Ungelesenes nie durch die Kürzung auf 30
 *  verdeckt, Knopf „Ansehen“ zum Reiter. Kein Radius, keine Farbe, kein Inline-Stil. Die jüngste Änderung: Sie wird vor
 *  allen älteren Nachträgen zurückgenommen. Prüfung des Inhalts: pruefungen/postfach-deckel-empfaenger.test.js. */
const NACHTRAG_POSTFACH = [
  ['import { verknuepfungAnwenden, reiterHoeren, mitteilungsSprung } from "../verknuepfung.js";\nimport { meineMitteilungen, angezeigte } from "../lib/mitteilungsliste.js";',
    'import { verknuepfungAnwenden, reiterHoeren } from "../verknuepfung.js";'],
  ["        {meineMitteilungen(m, p.id).length === 0\n", "        {(m.nachrichten || []).filter((n) => n.personId === p.id).length === 0\n"],
  ["          : angezeigte(meineMitteilungen(m, p.id), 30).map((n) => (\n",
    "          : (m.nachrichten || []).filter((n) => n.personId === p.id).slice(0, 30).map((n) => (\n"],
  ["              {(mitteilungsSprung(sitz, n) || {}).mobilTab && (\n"
    + "                <Btn size=\"sm\" kind=\"quiet\" aria-label={`Ansehen: ${n.titel}`} onClick={() => {\n"
    + "                  const tab = mitteilungsSprung(sitz, n).mobilTab;\n"
    + "                  akt.alleGelesen(); setBlatt(null); setTab(tab); }}>Ansehen</Btn>)}\n", ""],
];

/** Bewusste Abweichung (Telefon-Durchgang Beschäftigte, 13.12.2026): Schnellfilter nur in der Liste; Tagesblatt nennt freie
 *  Tage und bietet für vergangene keine Tauschsuche; Titel „Benachrichtigungen“; fehlende Nachweise sichtbar. Kein Radius,
 *  keine Farbe, kein Inline-Stil. Die Paare ([neu, alt]) werden als Erstes wörtlich zurückgenommen, jedes genau einmal. */
const NACHTRAG_BESCHAEFTIGTE = JSON.parse(lies("pruefungen/fixtures/telefon-beschaeftigte.json"));

/** Bewusste Abweichungen vom 18.12.2026 (Commits b2dd753fa, 392664c1e, 480539d7b; kein Radius, keine Farbe, kein Inline-Stil):
 *  - b2dd753fa: E-Mail-Prüfung im Blatt „Benachrichtigungen“ (+2 Zeilen).
 *  - 392664c1e: Wunschwahl setzt genau „moechte“/„lieber_nicht“ (zeilengleich; Abwesenheit-Zurücknehmen steht bereits in fixtures/telefon-bedienung.json).
 *  - 480539d7b: Eintrag „Hilfe“ in Mehr öffnet die bestehende Hilfe-Ansicht (+2 Zeilen; Inhalt: pruefungen/hilfe-telefon.test.js).
 *  Werden als Erstes wörtlich zurückgenommen (jede Stelle genau einmal). */
const NACHTRAG_TELEFON_1218 = [
  ['                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum, "moechte"); setGewaehlt(null); }}>\n'
    + '                  {w && w.art === "moechte" ? "Wunsch zurücknehmen" : "Würde an diesem Tag gern arbeiten"}</Btn>\n',
  '                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum); setGewaehlt(null); }}>\n'
    + '                  Würde an diesem Tag gern arbeiten</Btn>\n'],
  ['                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum, "lieber_nicht"); setGewaehlt(null); }}>\n'
    + '                  {w && w.art === "lieber_nicht" ? "Wunsch zurücknehmen" : "Lieber nicht arbeiten"}</Btn>\n',
  '                  onClick={() => { akt.setzeWunsch(ich.id, gewaehlt.datum); setGewaehlt(null); }}>\n'
    + '                  {w ? (w.art === "moechte" ? "Doch lieber nicht" : "Wunsch zurücknehmen") : "Lieber nicht arbeiten"}</Btn>\n'],
  ['          /* Dieselbe Bedingung wie der Reiter „Hilfe“ der Rechneransicht (navigation.js: ohne Recht für jede Rolle). */\n'
    + '          ansichtErlaubt(sitz, null) && { key: "hilfe", icon: "info", ton: "blau", titel: "Hilfe", unten: "Suche, Handbuch und Ablauf", onClick: () => aufRechner("hilfe") },\n', ""],
  ['            onBlur={(e) => { const w = e.target.value.trim();\n'
    + '              if (w && !w.includes("@")) { akt.melde("Das sieht nicht nach einer Adresse aus."); e.target.value = p.email || ""; return; }\n'
    + '              if ((p.email || "") !== w) akt.setzeAnmeldeadresse(w); }}\n',
  '            onBlur={(e) => akt.setzeEmail(p.id, e.target.value.trim())}\n'],
  ['import { mobilStartansichtFuer } from "../app/persoenliche-wirkung.js";\n', ""],
  ['  const [tab, setTab] = useState(() => startTab || mobilStartansichtFuer(sitz) || "heute");\n'
    + '  /* Startansicht einmal je Anmeldung (wie Desktop in persoenliche-wirkung.js); Verknüpfung (startTab) hat Vorrang. */\n'
    + '  const startErledigtFuer = useRef(sitz && sitz.person ? sitz.person.id : null);\n'
    + '  useEffect(() => {\n'
    + '    const pid = sitz && sitz.person ? sitz.person.id : null;\n'
    + '    if (pid === null || pid === undefined || startErledigtFuer.current === pid) return;\n'
    + '    startErledigtFuer.current = pid;\n'
    + '    if (!startTab) setTab(mobilStartansichtFuer(sitz) || "heute");\n'
    + '  }, [sitz, startTab]);\n',
  '  const [tab, setTab] = useState(startTab || "heute");\n'],
];

/** Bewusste Abweichung (W5-B, 18.12.2026): Dunkelmodus-Kontrast auf getönten Monatszellen (lesbar 5,5 wie Tagesblatt)
 *  und aria-pressed an den Zustellweg-Umschaltern in „Benachrichtigungen“. Kein Radius, keine Farbe, kein Inline-Stil.
 *  Wird als Erstes wörtlich zurückgenommen (jede Stelle genau einmal). Prüfung: pruefungen/mobil-tab-dunkelkontrast.test.js. */
const NACHTRAG_MOBIL_A11Y = [
  ["color: da ? lesbar(da.farbe, 5.5) : lesbar(abwArt(t.abwesenheit.art).farbe, 5.5) }}>",
    "color: da ? lesbar(da.farbe) : lesbar(abwArt(t.abwesenheit.art).farbe) }}>"],
  ["<button key={weg} aria-pressed={!!an} onClick={() => akt.setzeZustellung(p.id, id, weg, !an)}",
    "<button key={weg} onClick={() => akt.setzeZustellung(p.id, id, weg, !an)}"],
];

/** Bewusste Abweichung (W55-C15-GLAS-UND-FLAECHEN, Crystal 1.5 Phase 2 Track 2A): Einstellung „Glasintensität“
 *  unter Darstellung (analog zu „Erscheinungsbild“ direkt darüber; keine Farb-/Form-Literale, +4 Inline-Stile). */
const NACHTRAG_C15_GLAS = [
  ['import { MehrListe } from "../komponenten/uebersichten-2.jsx";\nimport { v4GlasGemerkt, v4GlasMerken, v4GlasAufloesen, v4GlasAnwenden } from "../v4/thema.js";',
    'import { MehrListe } from "../komponenten/uebersichten-2.jsx";'],
  ['        <div style={{ padding: "15px 4px", borderBottom: `1px solid ${C.lineSoft}` }}>\n'
    + '          <div style={{ fontSize: 15.5, fontWeight: 500 }}>Glasintensität</div>\n'
    + '          <div style={{ fontSize: 13, color: C.dimmer, marginTop: 3, lineHeight: 1.4 }}>Legt fest, wie stark Glasflächen durchscheinen. Bei erhöhtem Kontrast oder reduzierter Transparenz bleiben Flächen deckend.</div>\n'
    + '          <div style={{ marginTop: 10 }}>\n'
    + '            <Seg value={v4GlasAufloesen(p.glasIntensitaet || v4GlasGemerkt())}\n'
    + '              onChange={(v) => { v4GlasMerken(v); v4GlasAnwenden(v); akt.setzeMeineEinstellung("glasIntensitaet", v); }}\n'
    + '              options={[{ id: "dezent", label: "Dezent" }, { id: "standard", label: "Standard" }, { id: "intensiv", label: "Intensiv" }]} />\n'
    + '          </div>\n'
    + '        </div>\n',
    ''],
];

/** Bewusste Abweichung (W59-C15-BROWSER-FIX, Crystal 1.5 WCAG 1.4.3): Vergangene Tage im Blatt „Wunschdienste“
 *  ohne pauschales opacity: .4 (sank in Hell auf 1,77:1, in Dunkel auf 2,99:1); stattdessen transparente Kachel
 *  und gedämpfte Zahlfarbe C.aus (beide Paletten >= 4,5:1). Keine Farb-/Form-Literale, Inline-Stil-Anzahl unverändert. */
const NACHTRAG_C15_WUENSCHE_KONTRAST = [
  ['            style={{ aspectRatio: "1", borderRadius: "var(--v4-r-mittel)", display: "flex", flexDirection: "column",\n'
    + '              alignItems: "center", justifyContent: "center", gap: 1,\n'
    + '              background: w ? (w.art === "moechte" ? C.okLight : C.warnLight)\n'
    + '                : vergangen ? "transparent" : C.bg }}>\n'
    + '            <span style={{ fontSize: 12, color: vergangen ? C.aus : C.dim, ...NUM }}>{Number(d.slice(8))}</span>{" "}',
    '            style={{ aspectRatio: "1", borderRadius: "var(--v4-r-mittel)", display: "flex", flexDirection: "column",\n'
    + '              alignItems: "center", justifyContent: "center", gap: 1, opacity: vergangen ? .4 : 1,\n'
    + '              background: w ? (w.art === "moechte" ? C.okLight : C.warnLight)\n'
    + '                : C.bg }}>\n'
    + '            <span style={{ fontSize: 12, color: C.dim, ...NUM }}>{Number(d.slice(8))}</span>{" "}'],
];

const NACHTRAG_WAVE25Z_BERLIN = [
  ['["Urlaub übrig", (() => { const r = urlaubskonto(m, p, Number(heute().slice(0, 4))).rest; return r == null ? "–" : `${r} Tage`; })()]',
   '["Urlaub übrig", (() => { const r = urlaubskonto(m, p, new Date().getFullYear()).rest; return r == null ? "–" : `${r} Tage`; })()]'],
];

const NACHTRAG_W11_14_MOBIL = [
  ['  const [alleAntraege, setAlleAntraege] = useState(false);\n  const konto = useRef(null);',
   '  const konto = useRef(null);'],
  ['  const zeilen = alleAntraege ? [...offene, ...antraege.filter((a) => a.status !== "offen")]\n'
    + '    : [...offene, ...antraege.filter((a) => a.status !== "offen")].slice(0, Math.max(8, offene.length));',
   '  const zeilen = [...offene, ...antraege.filter((a) => a.status !== "offen")].slice(0, Math.max(8, offene.length));'],
  ['        <Kontoblatt m={m} p={ich} verlauf={ktoV} jetzt={ktoJetzt} trend={ktoTrend} />',
   '        <Kontoblatt m={m} verlauf={ktoV} jetzt={ktoJetzt} trend={ktoTrend} />'],
  ['                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || (a.partnerAntwort === "offen" ? "dem Partner" : "der Partner"))].filter(Boolean).join(" · ") || null}',
   '                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || "der Partner")].filter(Boolean).join(" · ") || null}'],
  ['\n          {(antraege.length > zeilen.length || (alleAntraege && antraege.length > Math.max(8, offene.length))) && (\n'
    + '            <MZeile\n'
    + '              unten={alleAntraege ? `Alle ${antraege.length} Anträge angezeigt.` : `${zeilen.length} von ${antraege.length} Anträgen angezeigt.`}\n'
    + '              rechts={<Btn size="sm" kind="quiet" onClick={() => setAlleAntraege((x) => !x)}>\n'
    + '                {alleAntraege ? "Weniger anzeigen" : `Alle ${antraege.length} anzeigen`}\n'
    + '              </Btn>} />)}',
   ''],
];

function rueckgerechnetMobil() {
  const stellen = TELEFON_ZUORDNUNG[MOBIL];
  let i = 0;
  /* W40 S2-34: ID-Vergleiche mit String(...) & kombinierter Dienst-/Abwesenheitshinweis in mobil.jsx Z. 666–691 (1:1-Rückrechnung, SHA-256-Sperre bleibt voll aktiv). */
  const NACHTRAG_W40_S234_TAUSCH = [
    [
      '          const p = m.personen.find((x) => String(x.id) === String(a.personId));\n'
      + '          const t = p && personTag(m, p, a.von);\n'
      + '          const da = t && map[t.dienstId];\n'
      + '          const gemeldet = (a.interessenten || []).some((x) => String(x) === String(ich.id));\n'
      + '          const meinTag = personTag(m, ich, a.von);\n'
      + '          const meinDienst = map[meinTag.dienstId];\n'
      + '          const abwesend = String(a.personId) !== String(ich.id) && meinTag.abwesenheit;',
      '          const p = m.personen.find((x) => x.id === a.personId);\n'
      + '          const t = p && personTag(m, p, a.von);\n'
      + '          const da = t && map[t.dienstId];\n'
      + '          const gemeldet = (a.interessenten || []).includes(ich.id);\n'
      + '          const meinTag = personTag(m, ich, a.von);\n'
      + '          const meinDienst = map[meinTag.dienstId];\n'
      + '          const abwesend = a.personId !== ich.id && meinTag.abwesenheit;',
    ],
    [
      '                <span>{meinDienst && <>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — {gleich ? "denselben Dienst, es gibt nichts zu tauschen." : "bei einer Meldung würden die Dienste getauscht."}{abwesend ? " " : ""}</>}{abwesend && abwesendHinweis(abwArt(abwesend.art).label)}</span>\n'
      + '              </div>}\n'
      + '              {!gemeldet && !gleich && String(a.personId) !== String(ich.id) && <TauschVorwarnung m={m} ich={ich} oben={9}',
      '                <span>{abwesend ? abwesendHinweis(abwArt(abwesend.art).label)\n'
      + '                  : <>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — {gleich ? "denselben Dienst, es gibt nichts zu tauschen." : "bei einer Meldung würden die Dienste getauscht."}</>}</span>\n'
      + '              </div>}\n'
      + '              {!gemeldet && !gleich && a.personId !== ich.id && <TauschVorwarnung m={m} ich={ich} oben={9}',
    ],
  ];
  /* § 15: E-Mail-Bestätigung in MobilSchale/MMehr für persönlichen BR lesbar, Demo/ohne Person gegated, Input-Key (1:1-Rückrechnung, SHA-256-Sperre bleibt aktiv). */
  const NACHTRAG_S15_MAILBEST = [
    [
      'import { darf, nurPruefzugang } from "../lib/berechtigung.js";\n'
      + 'import { ohnePersonenbezug } from "../lib/tour.js";',
      'import { darf } from "../lib/berechtigung.js";',
    ],
    [
      'export function MMehr({ sitz, akt, oeffnen, aufRechner }) {\n'
      + '  const m = sitz.mandant, p = sitz.person;\n'
      + '  const zugangInfo = (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()) || null;\n'
      + '  const istPruefzugang = nurPruefzugang(sitz) || !!(zugangInfo && zugangInfo.rolle === "betriebsrat") || !!(sitz && sitz.zugangRolle === "betriebsrat");\n'
      + '  const istDemo = !!(sitz && sitz.demo === true) || !!(zugangInfo && zugangInfo.demo === true);\n'
      + '  const zugangOhnePerson = !!zugangInfo && (zugangInfo.person === null || zugangInfo.person === undefined || zugangInfo.person === "");\n'
      + '  const kannMailBestaetigung = !!m && sitz.rolle !== "betreiber" && !istDemo && !ohnePersonenbezug(sitz) && !zugangOhnePerson;\n'
      + '  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;\n'
      + '  const nachweise = p.qualifikationen.map((q) => nachweisStand(m, p, q))',
      'export function MMehr({ sitz, akt, oeffnen, aufRechner }) {\n'
      + '  const m = sitz.mandant, p = sitz.person;\n'
      + '  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;\n'
      + '  const nachweise = p.qualifikationen.map((q) => nachweisStand(m, p, q))',
    ],
    [
      '          (!istPruefzugang || kannMailBestaetigung) && { key: "melden", icon: "glocke", ton: "blau",\n'
      + '            titel: istPruefzugang ? "E-Mail-Bestätigung" : "Benachrichtigungen",\n'
      + '            unten: istPruefzugang ? "Eigene E-Mail-Adresse bestätigen" : "E-Mail und Gerät einstellen", onClick: () => oeffnen("melden") },',
      '          { key: "melden", icon: "glocke", ton: "blau", titel: "Benachrichtigungen", unten: "E-Mail und Gerät einstellen", onClick: () => oeffnen("melden") },',
    ],
    [
      '  const m = sitz.mandant, p = sitz.person;\n'
      + '  const zugangInfo = (typeof SP.zugangsdaten === "function" && SP.zugangsdaten()) || null;\n'
      + '  const istPruefzugang = nurPruefzugang(sitz) || !!(zugangInfo && zugangInfo.rolle === "betriebsrat") || !!(sitz && sitz.zugangRolle === "betriebsrat");\n'
      + '  const istDemo = !!(sitz && sitz.demo === true) || !!(zugangInfo && zugangInfo.demo === true);\n'
      + '  const zugangOhnePerson = !!zugangInfo && (zugangInfo.person === null || zugangInfo.person === undefined || zugangInfo.person === "");\n'
      + '  const kannMailBestaetigung = !!m && sitz.rolle !== "betreiber" && !istDemo && !ohnePersonenbezug(sitz) && !zugangOhnePerson;\n'
      + '  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;\n'
      + '  const oeffnen = (was) => setBlatt(was);',
      '  const m = sitz.mandant, p = sitz.person;\n'
      + '  const ungelesen = (m.nachrichten || []).filter((n) => n.personId === p.id && !n.gelesen).length;\n'
      + '  const oeffnen = (was) => setBlatt(was);',
    ],
    [
      '      <MBlatt offen={blatt === "melden" && (!istPruefzugang || kannMailBestaetigung)} onClose={() => setBlatt(null)} titel={istPruefzugang ? "E-Mail-Bestätigung" : "Benachrichtigungen"}>\n'
      + '        {!istPruefzugang && (<>\n'
      + '        <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, marginBottom: 20 }}>',
      '      <MBlatt offen={blatt === "melden"} onClose={() => setBlatt(null)} titel="Benachrichtigungen">\n'
      + '        <div style={{ fontSize: 14, color: C.dim, lineHeight: 1.6, marginBottom: 20 }}>',
    ],
    [
      '        </MKarte>\n'
      + '        </>)}\n'
      + '\n'
      + '        {/* E-Mail-Adresse */}',
      '        </MKarte>\n'
      + '\n'
      + '        {/* E-Mail-Adresse */}',
    ],
    [
      '          <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 12, lineHeight: 1.5 }}>\n'
      + '            {istPruefzugang\n'
      + '              ? (p.email ? `Hinterlegte Adresse: ${p.email}` : "Es ist keine E-Mail-Adresse hinterlegt.")\n'
      + '              : (p.email ? "Entscheidungen zu deinen Anträgen gehen hierhin."\n'
      + '                : "Ohne Adresse bekommst du keine E-Mails. Das ist in Ordnung — im Postfach steht alles.")}\n'
      + '          </div>\n'
      + '          {!istPruefzugang && (\n'
      + '          <input key={`${p.id || ""}|${p.email || ""}`} type="email" aria-label="E-Mail-Adresse" defaultValue={p.email || ""} placeholder="name@betrieb.de"\n'
      + '            onBlur={(e) => { const w = e.target.value.trim();\n'
      + '              if (w && !w.includes("@")) { akt.melde("Das sieht nicht nach einer Adresse aus."); e.target.value = p.email || ""; return; }\n'
      + '              if ((p.email || "") !== w) akt.setzeAnmeldeadresse(w); }}\n'
      + '            style={{ width: "100%", padding: "13px 15px", fontSize: 16, borderRadius: "var(--v4-r-mittel)",\n'
      + '              border: `1px solid ${C.steuer}`, fontFamily: "inherit", boxSizing: "border-box",\n'
      + '              background: C.bg, color: C.text, minHeight: 48 }} />\n'
      + '          )}\n'
      + '          {kannMailBestaetigung && <MailBestaetigung email={p.email || ""} />}\n'
      + '        </MKarte>\n'
      + '\n'
      + '        {!istPruefzugang && (<>\n'
      + '        {/* Je Art getrennt */}',
      '          <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 12, lineHeight: 1.5 }}>\n'
      + '            {p.email ? "Entscheidungen zu deinen Anträgen gehen hierhin."\n'
      + '              : "Ohne Adresse bekommst du keine E-Mails. Das ist in Ordnung — im Postfach steht alles."}\n'
      + '          </div>\n'
      + '          <input type="email" aria-label="E-Mail-Adresse" defaultValue={p.email || ""} placeholder="name@betrieb.de"\n'
      + '            onBlur={(e) => { const w = e.target.value.trim();\n'
      + '              if (w && !w.includes("@")) { akt.melde("Das sieht nicht nach einer Adresse aus."); e.target.value = p.email || ""; return; }\n'
      + '              if ((p.email || "") !== w) akt.setzeAnmeldeadresse(w); }}\n'
      + '            style={{ width: "100%", padding: "13px 15px", fontSize: 16, borderRadius: "var(--v4-r-mittel)",\n'
      + '              border: `1px solid ${C.steuer}`, fontFamily: "inherit", boxSizing: "border-box",\n'
      + '              background: C.bg, color: C.text, minHeight: 48 }} />\n'
      + '          <MailBestaetigung email={p.email || ""} />\n'
      + '        </MKarte>\n'
      + '\n'
      + '        {/* Je Art getrennt */}',
    ],
    [
      '            </MKarte>);\n'
      + '        })}\n'
      + '        </>)}\n'
      + '      </MBlatt>\n\n'
      + '      <MBlatt offen={blatt === "kalender"',
      '            </MKarte>);\n'
      + '        })}\n'
      + '      </MBlatt>\n\n'
      + '      <MBlatt offen={blatt === "kalender"',
    ],
  ];
  let rohMobil = lies(MOBIL);
  for (const [neu, alt] of NACHTRAG_S15_MAILBEST) {
    if (rohMobil.split(neu).length !== 2) throw new Error("Nachtrag S15 Mailbestätigung nicht genau einmal: " + neu.slice(0, 60));
    rohMobil = rohMobil.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_W40_S234_TAUSCH) {
    if (rohMobil.split(neu).length !== 2) throw new Error("Nachtrag W40 S2-34 nicht genau einmal: " + neu.slice(0, 60));
    rohMobil = rohMobil.replace(neu, () => alt);
  }
  let rohAktuell = ohneW4VisPolish(MOBIL, ohneW12VisB7B9(MOBIL, ohneC16W03(MOBIL, rohMobil)));
  for (const [neu, alt] of NACHTRAG_W11_14_MOBIL) {
    if (rohAktuell.split(neu).length !== 2) throw new Error("Nachtrag W11-14 Mobil nicht genau einmal: " + neu.slice(0, 60));
    rohAktuell = rohAktuell.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_WAVE25Z_BERLIN) {
    if (rohAktuell.split(neu).length !== 2) throw new Error("Nachtrag Wave-25Z Berlin-Jahr nicht genau einmal: " + neu.slice(0, 60));
    rohAktuell = rohAktuell.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_C15_WUENSCHE_KONTRAST) {
    if (rohAktuell.split(neu).length !== 2) throw new Error("Nachtrag C15 Wuensche Kontrast nicht genau einmal: " + neu.slice(0, 60));
    rohAktuell = rohAktuell.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_C15_GLAS) {
    if (rohAktuell.split(neu).length !== 2) throw new Error("Nachtrag C15 Glas nicht genau einmal: " + neu.slice(0, 60));
    rohAktuell = rohAktuell.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_MOBIL_A11Y) {
    if (rohAktuell.split(neu).length !== 2) throw new Error("Nachtrag Mobil-A11y nicht genau einmal: " + neu.slice(0, 60));
    rohAktuell = rohAktuell.replace(neu, () => alt);
  }
  let heutig = ohneAbschnitt2(MOBIL, ohneStoerungAntrag(MOBIL, ohneZeittext(MOBIL, ohneVerwerfen1212(MOBIL, ohneAbweichend(MOBIL, ohneTausch1212(MOBIL, ohneHoechst1212(MOBIL, ohneEinzahlZeit(MOBIL, ohneAblauf1213(MOBIL, ohneKleinkram1213(MOBIL, ohneBeschaeftigung1213(ohneUrlaubsfristen(ohneStempelhinweis(MOBIL, ohneTelefonMessung(MOBIL, ohneZeitkonten(MOBIL, ohneAntragsvorschau(MOBIL, ohneTauschGegenseite(MOBIL, ohneZeitnachweis(MOBIL, ohneMeineDaten(MOBIL, ohneEigenerEinsatz(MOBIL, ohnePostfachStatus(MOBIL, ohneAntragAntwort(MOBIL, ohneTauschTelefon(MOBIL, ohneTauschUebernahme(MOBIL, ohneCr04Vis(MOBIL, rohAktuell)))))))))))))))))))))))));   // jüngste Änderung: vor allen älteren Nachträgen
  heutig = ohneEinsatzNachweis(heutig);
  for (const [neu, alt] of NACHTRAG_TELEFON_1218) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag Telefon 18.12. nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_BESCHAEFTIGTE) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag Beschäftigte nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_KONTOBEGINN) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag Kontobeginn nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_POSTFACH) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag Postfach nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_PUSH1) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag PUSH-1 nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  /* W39 SI-04: Standort-/Einheits-Bundesland in mobil.jsx Z. 6 & Z. 498 (1:1-Rückrechnung, SHA-256-Sperre bleibt voll aktiv). */
  const NACHTRAG_W39_SI04_LAND = [
    [
      'import { nachtschwelle, nachtAnteil, einheitAm, landFuerEinheit } from "../../server/lib/fachpruefung.mjs";',
      'import { nachtschwelle, nachtAnteil, einheitAm } from "../../server/lib/fachpruefung.mjs";',
    ],
    [
      '                    color: istHeute ? C.accent : feiertag(d, ich ? landFuerEinheit(m, einheitAm(ich, d)) : m.bundesland) ? C.danger : C.text }}>',
      '                    color: istHeute ? C.accent : feiertag(d, m.bundesland) ? C.danger : C.text }}>',
    ],
  ];
  for (const [neu, alt] of NACHTRAG_W39_SI04_LAND) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag W39 SI-04 nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  /* PB-48: MStempel-Parität zur Desktop-Stempeluhr (Pause-Reset bei Wechsel von Person/Tag/Abschnitt + Doppel-Tipp-Sperre). */
  const NACHTRAG_PB48_MSTEMPEL = [
    '  const [pause, setPause] = useState(() => pauseVorgabe(m, p, datum, abschnitt));\n'
    + '  const schluessel = `${p ? p.id : ""}|${datum || ""}|${abschnitt || 1}`;\n'
    + '  const letzterSchluessel = useRef(schluessel);\n'
    + '  useEffect(() => {\n'
    + '    if (letzterSchluessel.current === schluessel) return;\n'
    + '    letzterSchluessel.current = schluessel;\n'
    + '    setPause(pauseVorgabe(m, p, datum, abschnitt));\n'
    + '  }, [schluessel, m, p, datum, abschnitt]);\n'
    + '  const stempeln = (art, tag = datum) => {\n'
    + '    if (laeuft) return;\n'
    + '    setLaeuft(true);',
    '  const [pause, setPause] = useState(() => pauseVorgabe(m, p, datum, abschnitt));\n'
    + '  const stempeln = (art, tag = datum) => {\n'
    + '    setLaeuft(true);',
  ];
  if (heutig.split(NACHTRAG_PB48_MSTEMPEL[0]).length !== 2) {
    throw new Error("Nachtrag PB-48 MStempel nicht genau einmal");
  }
  heutig = heutig.replace(NACHTRAG_PB48_MSTEMPEL[0], () => NACHTRAG_PB48_MSTEMPEL[1]);
  /* Europe/Berlin-Uhrzeit in der mobilen Zeitstempel-Anzeige (1:1-Rückrechnung, SHA-256-Sperre bleibt voll aktiv). */
  const NACHTRAG_BERLIN_UHRZEIT = [
    '{new Date(z.zeit).toLocaleTimeString("de-DE",\n'
    + '                              { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })} Uhr',
    '{new Date(z.zeit).toLocaleTimeString("de-DE",\n'
    + '                              { hour: "2-digit", minute: "2-digit" })} Uhr',
  ];
  if (heutig.split(NACHTRAG_BERLIN_UHRZEIT[0]).length !== 2) {
    throw new Error("Nachtrag Berlin-Uhrzeit nicht genau einmal");
  }
  heutig = heutig.replace(NACHTRAG_BERLIN_UHRZEIT[0], () => NACHTRAG_BERLIN_UHRZEIT[1]);
  /* W11-18 (PB-39): iOS-Home-Screen-Anleitung und Push-Blockiert-Zustand in mobil.jsx (1:1-Rückrechnung, SHA-256-Sperre bleibt aktiv). */
  const NACHTRAG_W11_PUSH_UX = [
    '                {!SP.pushMoeglich()\n'
    + '                  ? "Dieses Gerät unterstützt keine Mitteilungen im Browser. Auf dem iPhone oder iPad: Teilen → „Zum Home-Bildschirm“ wählen und CENTRIC von dort öffnen."\n'
    + '                  : SP.pushAktiv()\n'
    + '                    ? "Eingeschaltet. Du wirst bei kurzfristigen Änderungen unterrichtet."\n'
    + '                    : pushBereit === false\n'
    + '                      ? "Derzeit nicht verfügbar: nicht eingerichtet oder keine Verbindung. Frag bei Planung oder Leitung nach."\n'
    + '                      : SP.pushBlockiert()\n'
    + '                        ? "Mitteilungen sind in den Browser- oder App-Einstellungen blockiert. Erlaube sie dort, um sie hier einzuschalten."\n'
    + '                        : "Ausgeschaltet. Du erfährst von Änderungen erst beim nächsten Öffnen."}\n'
    + '              </div>\n'
    + '              {SP.pushMoeglich() && (SP.pushAktiv() || pushBereit) && (\n'
    + '                <button disabled={!SP.pushAktiv() && SP.pushBlockiert()} onClick={() => akt.pushUmschalten(!SP.pushAktiv())}\n'
    + '                  style={{ marginTop: 12, padding: "11px 18px", borderRadius: "var(--v4-r-mittel)", border: "none",\n'
    + '                    background: SP.pushAktiv() ? C.flaecheStill : C.accent,\n'
    + '                    color: SP.pushAktiv() ? C.text : C.aufAkzent, fontFamily: "inherit",\n'
    + '                    fontSize: 14.5, fontWeight: 600,\n'
    + '                    cursor: !SP.pushAktiv() && SP.pushBlockiert() ? "not-allowed" : "pointer",\n'
    + '                    opacity: !SP.pushAktiv() && SP.pushBlockiert() ? 0.55 : 1, minHeight: 48 }}>\n'
    + '                  {SP.pushAktiv() ? "Ausschalten" : "Einschalten"}</button>)}',
    '                {!SP.pushMoeglich()\n'
    + '                  ? "Dieses Gerät unterstützt keine Mitteilungen. Auf dem iPhone muss CENTRIC dafür auf dem Startbildschirm liegen."\n'
    + '                  : SP.pushAktiv()\n'
    + '                    ? "Eingeschaltet. Du wirst bei kurzfristigen Änderungen unterrichtet."\n'
    + '                    : pushBereit === false\n'
    + '                      ? "Derzeit nicht verfügbar: nicht eingerichtet oder keine Verbindung. Frag bei Planung oder Leitung nach."\n'
    + '                      : "Ausgeschaltet. Du erfährst von Änderungen erst beim nächsten Öffnen."}\n'
    + '              </div>\n'
    + '              {SP.pushMoeglich() && (SP.pushAktiv() || pushBereit) && (\n'
    + '                <button onClick={() => akt.pushUmschalten(!SP.pushAktiv())}\n'
    + '                  style={{ marginTop: 12, padding: "11px 18px", borderRadius: "var(--v4-r-mittel)", border: "none",\n'
    + '                    background: SP.pushAktiv() ? C.flaecheStill : C.accent,\n'
    + '                    color: SP.pushAktiv() ? C.text : C.aufAkzent, fontFamily: "inherit",\n'
    + '                    fontSize: 14.5, fontWeight: 600, cursor: "pointer", minHeight: 48 }}>\n'
    + '                  {SP.pushAktiv() ? "Ausschalten" : "Einschalten"}</button>)}',
  ];
  if (heutig.split(NACHTRAG_W11_PUSH_UX[0]).length !== 2) {
    throw new Error("Nachtrag W11-18 Push-UX nicht genau einmal");
  }
  heutig = heutig.replace(NACHTRAG_W11_PUSH_UX[0], () => NACHTRAG_W11_PUSH_UX[1]);
  for (const [neu, alt] of NACHTRAG_BEDIENUNG) {
    if (heutig.split(neu).length !== 2) throw new Error("Nachtrag Bedienung nicht genau einmal: " + neu.slice(0, 60));
    heutig = heutig.replace(neu, () => alt);
  }
  let roh = ohneW136Lasttext(MOBIL, ohneW161Entwurf(MOBIL, ohneW162NurFrei(MOBIL, ohneW164Texte(MOBIL, ohneW168Leertext(MOBIL, ohneWp19Gd(MOBIL, ohneWCrystalB(MOBIL, heutig)))))));   // W-CRYSTAL-B, W168, W164, W162, W161, dann W136 c′ (jüngste Änderungen zuerst zurückgenommen)
  for (const [neu, alt] of [...NACHTRAG_W38_HEUTE, ...NACHTRAG_W38_PLAN]) {
    if (roh.split(neu).length !== 2) throw new Error("Nachtrag W38 nicht genau einmal: " + neu.slice(0, 60));
    roh = roh.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_P18_10C) {
    if (roh.split(neu).length !== 2) throw new Error("Nachtrag P18-10c nicht genau einmal: " + neu.slice(0, 60));
    roh = roh.replace(neu, () => alt);
  }
  for (const [neu, alt] of [...NACHTRAG_W4_FOKUS, ...NACHTRAG_W9_KALENDER]) {
    if (roh.split(neu).length !== 2) throw new Error("Nachtrag W4/W9 nicht genau einmal: " + neu.slice(0, 60));
    roh = roh.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_W3_ABNAHME) {
    if (roh.split(neu).length !== 2) throw new Error("Nachtrag W3 Abnahme nicht genau einmal: " + neu.slice(0, 60));
    roh = roh.replace(neu, () => alt);
  }
  let text = roh.replace(/borderRadius: "var\(--v4-r-([a-z]+)\)"/g, (m, stufe) => {
    const s = stellen[i++];
    if (!s || s.stufe !== stufe) return m;          // fällt unten über die Prüfsumme auf
    return `borderRadius: ${s.alt}`;
  });
  let nachtrag = 0;
  for (const [neu, alt] of NACHTRAG_W8_PLAN) {
    if (text.split(neu).length !== 2) throw new Error("Nachtrag W8 Plan nicht genau einmal: " + neu.slice(0, 60));
    text = text.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_W8_MEHR) {
    if (text.split(neu).length !== 2) throw new Error("Nachtrag W8 Mehr nicht genau einmal: " + neu.slice(0, 60));
    text = text.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_FEST) if (text.split(neu).length === 2) { text = text.replace(neu, () => alt); nachtrag++; }
  for (const [neu, alt] of NACHTRAG_WACHBUCH) if (text.split(neu).length === 2) text = text.replace(neu, () => alt);
  for (const [neu, alt] of NACHTRAG_BP1) if (text.split(neu).length === 2) text = text.replace(neu, () => alt);
  for (const [neu, alt] of NACHTRAG_W5_KLICK) if (text.split(neu).length === 2) text = text.replace(neu, () => alt);
  if (text.split(NACHTRAG_PUSH[0]).length === NACHTRAG_PUSH[2] + 1) text = text.split(NACHTRAG_PUSH[0]).join(NACHTRAG_PUSH[1]);
  for (const [neu, alt] of NACHTRAG_REITER) {
    if (text.split(neu).length !== 2) throw new Error("Nachtrag Reiter nicht genau einmal: " + neu.slice(0, 60));
    text = text.replace(neu, () => alt);
  }
  for (const [neu, alt] of NACHTRAG_HEUTE) {
    if (text.split(neu).length !== 2) throw new Error("Nachtrag Heute nicht genau einmal: " + neu.slice(0, 60));
    text = text.replace(neu, () => alt);
  }
  return { text, ersetzt: i, nachtrag };
}

/** Heutiger stil.js-Quelltext mit den alten Werten zurückgesetzt. */
const ohneSurgeW43Stil = (datei, text) => (datei !== STIL ? text : text.replace(
  "@media (pointer: coarse), (max-width: 1024px){\n  .achtungszeile{min-height:44px; align-items:center; box-sizing:border-box;}\n}\n",
  "",
));
const ohneD01MenueScroll = (datei, text) => {
  if (datei !== STIL) return text;
  const neu = "  max-width:min(92vw, 420px); max-height:calc(100dvh - 80px); overflow-y:auto; overscroll-behavior:contain;\n  animation:blattauf .16s cubic-bezier(.4,0,.2,1);}";
  const alt = "  max-width:min(92vw, 420px); animation:blattauf .16s cubic-bezier(.4,0,.2,1);}";
  return text.split(neu).length === 2 ? text.replace(neu, alt) : text;
};
function rueckgerechnetStil(tabelle = STIL_ZUORDNUNG) {
  let t = ohneD01MenueScroll(STIL, ohneSurgeW43Stil(STIL, ohneW110Kopfband(STIL, ohnePerf1212(STIL, ohneCr12LegacyCss(STIL, ohneFcColormixRest(STIL, ohneCrystalIconsLandscape(STIL, ohneC16W03(STIL, ohneW12MobileA11y(STIL, lies(STIL))))))))));   // Crystal-Icons + W110 Kopfband + CR-12-APP-FIX + FC-P2-COLORMIX-REST + SURGE-W43 + D-01 + C16-W03, danach wie bisher
  for (const s of tabelle) t = t.split(s.nachher).join(s.vorher);
  return t;
}

/** Rumpf einer Regel im globalen Stil: ab "\n<regel>{" bis zur nächsten Zeile, die mit einem Selektor beginnt. Die
 *  Rümpfe enthalten ${C.…} (geschweifte Klammern), daher nicht bis zur ersten "}". */
const rumpfVon = (css, regel) => {
  const a = css.indexOf(`\n${regel}{`);
  if (a < 0) return null;
  const rest = css.slice(a + regel.length + 2);
  const e = rest.search(/\n(?:[.@#a-z]|\/\*)/);
  return e < 0 ? rest : rest.slice(0, e);
};
const radiusVon = (css, regel) => ((rumpfVon(css, regel) || "").match(/border-radius:([^;]+);/) || [])[1];

describe("V4-3b Telefonschale: Messung", () => {
  it("keine Form- und Farbliterale; Form 1/1; „voll V4“ 1/1; Inline-Stile und Dialogstellen unverändert", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[SCHNITT];
    expect(e.dateien).toBe(1);
    expect(e.sichtbar).toBe(1);
    expect(e.ohneForm).toEqual([]);
    expect(e.formErreicht).toBe(1);
    expect(e.formLiterale).toBe(0);
    expect(e.farbLiterale).toBe(0);
    expect(e.farbrein).toBe(1);
    /* „voll V4“ = Form und Farbe ohne Literale; Inline-Stile zählen nicht (separat: 241, V4-3d). */
    expect(e.voll).toBe(1);
    expect(e.inlineStil).toBe(234);  /* C16-W03 (pruefungen/c16-w03-telefonschale-nachtrag.mjs): +3 Inline-Stile (Führungs-/Beschäftigten-Prioritätsblöcke in MHeute); vorher 231. */ /* W4-VIS-POLISH (mob-blatt-post): −1 Inline-Stil (borderLeft durch .m-ungelesen-punkt ersetzt); vorher 232. */ /* W55-C15-GLAS-UND-FLAECHEN (NACHTRAG_C15_GLAS): +4 Inline-Stile (Abschnitt „Glasintensität“ analog „Erscheinungsbild“); vorher 228. */ /* Tausch-Gegenseite (pruefungen/tausch-gegenseite-nachtrag.mjs): +1 (Überschrift „Tauschanfragen an dich“ unter Anliegen); vorher 227. */ /* Tausch-1212 (pruefungen/tausch-1212-nachtrag.mjs): +1 (Außenabstand der Hinweisfläche in der Tauschbörse); vorher 226. */ /* W38 (NACHTRAG_W38_HEUTE): −3 Inline-Stile („Heute frei“ jetzt dunkle Heldenkachel th-held th-frei); vorher 229. W3 (NACHTRAG_W3_ABNAHME): −1 Inline-Stil (Filterpillen in „Mein Plan“, jetzt Klasse m-filter); vorher 230. W8 (NACHTRAG_W8_MEHR): −2 Inline-Stile unter „Mehr“ (Kartenrahmen, Haken der Checkliste), jetzt MehrListe; vorher 232. W3 vierter Auftrag (NACHTRAG_HEUTE): −9 Inline-Stile in MHeute (Gruß 3, Dienstkarte 6), jetzt Klassen th-… in start-stil.js; vorher 241 */
    expect(e.dialog).toBe(16);   /* Meine Daten (pruefungen/meine-daten-nachtrag.mjs): +1 Blatt „Meine Daten“; vorher 15. W9-B2 (2026-12-03): +1 Blatt „Kalender abonnieren“ (NACHTRAG_W9_KALENDER); vorher 14. W3 (2026-12-03): +1 Blatt „Wachbuch“ (NACHTRAG_WACHBUCH); vorher 13 */
    expect(inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei)).toEqual([MOBIL]);
  }, 60000);

  it("globaler Stil: stil.js ohne die vier Telefonschalen-Radien (7 → 3 Radien, Schatten 2 unverändert)", () => {
    const g = globalerStil();
    expect(g[STIL]).toEqual({ radien: 3, schatten: 2 });
    for (const s of STIL_ZUORDNUNG) {
      expect(radiusVon(lies(STIL), s.regel), s.regel).toBe(s.nachher.match(/border-radius:([^;]+);/)[1]);
    }
  });

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel (mobil.jsx und stil.js)", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei).sort();
    expect(Object.keys(TELEFON_ZUORDNUNG).sort()).toEqual(dateien);
    const stellen = TELEFON_ZUORDNUNG[MOBIL];
    for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${s.wo} (${s.alt})`).toBe(s.stufe);
    expect(stufenIn(lies(MOBIL))).toEqual(stellen.map((s) => s.stufe));
    expect(stellen).toHaveLength(29);
    for (const s of STIL_ZUORDNUNG) {
      expect(regelStufe(s.alt, s.kante), s.regel).toBe(s.stufe);
      expect(s.nachher).toContain(`var(--v4-r-${s.stufe})`);
      expect(s.vorher).toContain(`border-radius:${s.alt}px`);
      if (s.kante !== undefined) expect(s.vorher).toContain(`height:${s.kante}px`);
    }
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture", () => {
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    expect(Object.keys(fx.schnitte[SCHNITT].dateien)).toEqual([MOBIL]);
    expect(abgleichMitFixture(fx, SCHNITT, TELEFON_ZUORDNUNG, lies)).toEqual([]);
  });

  it("Gegenprobe: Fixture und stil.js-Prüfsumme gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
    expect(sha256(basisText(WURZEL, fx.schnitte[SCHNITT].basis, STIL))).toBe(STIL_BASIS_SHA256);
  });

  it("Rückrechnung: nur Radiuswerte geändert, sonst byte-gleich zur Basis (mobil.jsx und stil.js, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    const r = rueckgerechnetMobil();
    expect(r.ersetzt, "Anzahl Stufen in mobil.jsx").toBe(TELEFON_ZUORDNUNG[MOBIL].length);
    expect(r.nachtrag, "Nachtrag „Fest eingeplant“: jede Stelle genau einmal").toBe(NACHTRAG_FEST.length);
    expect(sha256(r.text), "mobil.jsx zurückgerechnet = Basis").toBe(fx.dateien[MOBIL].sha256);
    for (const s of STIL_ZUORDNUNG) expect(lies(STIL).split(s.nachher), s.regel).toHaveLength(2);
    expect(sha256(rueckgerechnetStil()), "stil.js zurückgerechnet = Basis").toBe(STIL_BASIS_SHA256);
  });

  it("Mutation der Tabelle (alt, kante, Stufe) fällt ohne Git auf; Kreise bleiben Kreise", () => {
    const fx = ladeBasisFixture(WURZEL);
    const echt = TELEFON_ZUORDNUNG[MOBIL];
    const mit = (i, x) => ({ [MOBIL]: echt.map((s, j) => (j === i ? { ...s, ...x } : s)) });
    expect(abgleichMitFixture(fx, SCHNITT, mit(1, { alt: 12 }), lies))
      .toEqual([`${MOBIL}: Heute: Aufgabensymbol 40×40: Basis 14, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(15, { kante: 56 }), lies))
      .toEqual([`${MOBIL}: Checkliste: Fortschrittskreis 54×54: kante 56 nicht im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, { [MOBIL]: echt.slice(1) }, lies)[0]).toBe(`${MOBIL}: Anzahl: Basis 29, Tabelle 28`);
    /* stil.js: eine falsche alte Zahl ergibt nicht die Basis. */
    const falsch = STIL_ZUORDNUNG.map((s, i) => (i === 2 ? { ...s, vorher: "border-radius:24px 24px 0 0;" } : s));
    expect(sha256(rueckgerechnetStil(falsch))).not.toBe(STIL_BASIS_SHA256);
    /* Kreise (Radius = halbe Kante) und der 3-px-Streifen bleiben rund; 15 liegt mittig zwischen 12 und 18 → gross. */
    expect(regelStufe(27, 54)).toBe("pille");
    expect(regelStufe(13, 26)).toBe("pille");
    expect(regelStufe(2, 3)).toBe("pille");
    expect(regelStufe(15)).toBe("gross");
    expect(regelStufe(14, 40)).toBe("mittel");
  });

  it("kein neuer Übergang (V4-2d): mobil.jsx und die .m-Regeln im globalen Stil ohne Übergang", () => {
    expect((ohneKommentare(lies(MOBIL)).match(/transition/gi) || []).length).toBe(0);
    const css = lies(STIL);
    for (const s of STIL_ZUORDNUNG) {
      const rumpf = rumpfVon(css, s.regel);
      expect(rumpf, s.regel).toContain("border-radius:");
      expect(rumpf, s.regel).not.toMatch(/transition/);
    }
  });

  it("keine Farbliterale in mobil.jsx (vorher wie nachher)", () => {
    expect(ohneKommentare(lies(MOBIL)).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g) || []).toEqual([]);
  });
});

describe("V4-3b Telefonschale: Darstellung", () => {
  const sitzung = () => {
    const db = demobestand();
    const m = db.mandanten[0];
    const ich = (m.personen || []).find((p) => p.rolle === "mitarbeiter") || m.personen[0];
    return { rolle: "mitarbeiter", db, mandant: m, person: ich };
  };
  const akt = new Proxy({}, { get: () => () => {} });

  it("MKarte: Stufe gross, Schatten weiter var(--schatten)", () => {
    const x = renderToStaticMarkup(h(MKarte, {}, "Inhalt"));
    expect(x).toContain("border-radius:var(--v4-r-gross)");
    expect(x).toContain("box-shadow:var(--schatten)");
    expect(x).not.toMatch(/border-radius:18px/);
  });

  it("MBlatt: Rahmen, Blatt und Griff mit unveränderten Klassen, role=dialog und Titel", () => {
    const x = renderToStaticMarkup(h(MBlatt, { offen: true, onClose() {}, titel: "Probe" }, "Inhalt"));
    expect(x).toContain('class="m-blattrahmen" role="dialog" aria-modal="true" aria-label="Probe"');
    expect(x).toContain('class="m-blatt"');
    expect(x).toContain('class="m-griff" aria-hidden="true"');
  });

  it("Schale je Reiter: Tableiste mit unveränderten Beschriftungen; nur Radiusstufen aus mobil.jsx", () => {
    const sitz = sitzung();
    for (const t of M_TABS) {
      const x = renderToStaticMarkup(h(MobilSchale, { sitz, akt, dialoge: null, aufRechner: () => {}, startTab: t.id }));
      expect(x, t.id).toContain('<nav class="m-tabs" aria-label="Bereiche">');
      for (const u of M_TABS) expect(x, `${t.id}: ${u.label}`).toContain(u.label);
      expect(x, t.id).toContain("var(--v4-r-");
    }
    /* W3 (2026-12-03, Designreferenz 43–46): sichtbar „Plan“, für Bildschirmleser „Mein Plan“ (NACHTRAG_REITER). */
    expect(M_TABS.map((t) => t.label)).toEqual(["Heute", "Plan", "Anliegen", "Mehr"]);
    expect(M_TABS.map((t) => (t.vor || "") + t.label)).toEqual(["Heute", "Mein Plan", "Anliegen", "Mehr"]);
  });

  it("Quelltext: Kreise und Knöpfe tragen die Stufe im selben Stilobjekt wie vorher", () => {
    const q = ohneKommentare(lies(MOBIL));
    expect(q).toContain('{{ width: 54, height: 54, borderRadius: "var(--v4-r-pille)", flexShrink: 0,');
    expect(q).toContain('{{ width: 26, height: 26, borderRadius: "var(--v4-r-pille)", flexShrink: 0,');
    expect(q).toContain('{{ width: 3, alignSelf: "stretch", borderRadius: "var(--v4-r-pille)",');
    expect(q).toContain('{{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0, display: "flex",');
    expect(q).toContain('{{ height: 46, borderRadius: "var(--v4-r-gross)" }}');
  });
});
