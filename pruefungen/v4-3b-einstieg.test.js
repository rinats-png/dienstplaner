/* ==========================================================================
   V4-3b (neunter Schnitt) — Hauptansicht Einstieg: Form-Literale auf Radiusstufen, Farbliterale auf Tokens

   Akzeptanz (docs/acc45/work-packages.json, V4-3b): Inline-borderRadius/boxShadow-Literale der Hauptansicht durch
   Tokens ersetzt; keine Änderung an Fachlogik, Rollen, Accessible Names oder Klassennamen.
   Nur das bestehende V4-System: Radiusstufen V4_RADIEN (src/v4/tokens.js) als var(--v4-r-…), Farben nur auf
   bestehende Tokens. Keine Neugestaltung.
   Zuordnung wie Plan bis Telefonschale (pruefungen/v4-radiusstufen.mjs): gleicher Wert → gleiche Stufe, sonst die
   nächste (Gleichstand: die größere), pille nur bei Radius >= halbe kleinere Kante.

   Die Hauptansicht umfasst laut Inventar (HAUPTANSICHT_DATEIEN.Einstieg) neun Dateien: main.jsx (Startseite,
   Anmeldung mit Code, Registrierung „Selbst starten“, Preise), betreiber-2fa.jsx (zweiter Faktor), verlustweg.jsx
   (Geräteverlust), rechtstexte.jsx (Rechtsfenster), marke.jsx, startbild.jsx, anmeldung.jsx (Rollenwahl im
   Demo-Betrieb), mailbestaetigung.jsx, ladefehler.jsx.

   Anmeldung und Registrierung sind sicherheitsrelevant. Beleg „nichts außer Radius und Farbe“: Rückrechnung je Datei —
   der heutige Quelltext, mit den alten Werten aus den festen Tabellen zurückgesetzt, ergibt byte-gleich den
   Basis-Quelltext (SHA-256 aus der Fixture, ohne Git). Damit sind Formularfelder, Attribute (id, name, type,
   autoComplete, aria-*), Texte, Klassen, Reihenfolge, Fokus und Validierung nachweislich unverändert.

   Keine Uhr im Prüfwert, kein Netz.
   ========================================================================== */
import { ohneSchriftNachtrag } from "./v4-schrift-nachtrag.js"; import { ohneImeNachtrag } from "./v4-rahmen-nachtrag.mjs";   // V4-Tokens Version 2: Instrument Sans (Kommentar dort)
import { describe, it, expect } from "vitest";
import { ohneCodexIntegration } from "./codex-integration-nachtrag.mjs";   // Codex-Integration App #214, Kommentar dort
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { inventar, jeHauptansicht, hauptansicht, ohneKommentare, HAUPTANSICHT_DATEIEN } from "../werkzeug/v4-inventar.mjs";
import { RechtFenster } from "../src/rechtstexte.jsx";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { v4AlsAltePalette, V4_UEBERLAGERUNG, V4_SCHATTEN } from "../src/v4/tokens.js";
import { regelStufe, stufenIn, ladeBasisFixture, abgleichMitFixture, gitGegenprobe, sha256 } from "./v4-radiusstufen.mjs";
import { ohneZugangstoer } from "./zugangstoer-nachtrag.mjs";
import { ohneS2423A11y } from "./s24-23-a11y-nachtrag.mjs";
import { ohneLuecken1212 } from "./luecken-1212-nachtrag.mjs";   // 12.12.: kleine Lücken aus den Browserdurchgängen, Kommentar dort
import { ohneKleinkram1213 } from "./kleinkram-1213-nachtrag.mjs";   // 13.12.: kleine Befunde, Kommentar dort
import { ohneAnmeldefokus1218 } from "./anmeldefokus-1218-nachtrag.mjs";   // 18.12.: Fokus nach abgewiesener Anmeldung, Kommentar dort
import { ohneW4bUxTeilweg } from "./w4b-ux-teilweg-1218-nachtrag.mjs";   // 18.12.: GET /starten/modus erst bei freigegebenen Rechtstexten
import { ohneDemoHinweis1213 } from "./demo-hinweis-1213-nachtrag.mjs";   // 13.12.: 2A, Kommentar dort
import { neuW107, ohneNeuW107, befundeNeuW107 } from "./w107-nachtrag.mjs";   // W107: Zuordnung nach dem ersten Navigationsweg
import { ohneCrystalSchale } from "./crystal-schale-nachtrag.mjs";   // Crystal 1.5 Schale (16.12.): main.jsx, Kommentar dort
import { ohneCr12LegacyCss } from "./cr12-legacy-css-nachtrag.mjs";   // CR-12-APP-FIX: Geist via var(--v4-schrift) in main.jsx
import { ohneCr04Login } from "./cr04-login-nachtrag.mjs";   // CR-04-LOGIN-FIX: 430-px-Einstiegsspalte, kein doppelter Trennstrich in main.jsx
import { ohneWCrystalB } from "./w-crystal-b-nachtrag.mjs";   // W-CRYSTAL-B: CR12-123/124 (main.jsx, rechtstexte.jsx)
import { ohneVisFix1 } from "./w-vis-fix-1-nachtrag.mjs";   // W-VIS-FIX-1: ZCard/ZBtn gültige Crystal-1.5-Tokens in betreiber-2fa.jsx
import { ohneW70Nachtrag } from "./w70-nachtrag.mjs";   // W70: aria-label="Betrieb auswählen" in anmeldung.jsx
import { ohneP2027W1Start } from "./p2027-w1-start-nachtrag.mjs";   // P2027-W1: App-Lazy-Split & Splash ohne Mindestwartezeit
import { ohneW73Nachtrag } from "./w73-nachtrag.mjs";   // W73: Landmarks, h1, value={m.id}, 320px-Schutz, Leerzustand in anmeldung.jsx
import { ohneW19PinFixes } from "./w19-pin-fixes-nachtrag.mjs";   // W19-PIN-FIXES: Fußlink Betreiberkonsole nur außerhalb des Betreibermodus
import { ohneW20bCrystalD1 } from "./w20b-crystal-d1-nachtrag.mjs";   // W20B-CRYSTAL-D1: ZBtn:disabled in betreiber-2fa.jsx auf neutrale Crystal-Tokens
import { ohneWOp53Wp40A11y } from "./w-op-53-wp40-a11y-nachtrag.mjs";   // W-OP-53: WP-40 B6 Zugänge-Gruppe in main.jsx
import { ohneP29W10Dialogfokus } from "./p29-w10-dialogfokus-nachtrag.mjs";   // P29-W10: RechtFenster nutzt useDialogFokus
import { ohneProd18 } from "./prod18-einstieg-nachtrag.mjs";   // PROD-18: Demo-Selector, Fokus, klare Fehlermeldungen, Startbild-Timeout
import { ohneC16W01 } from "./c16-w01-einstieg-nachtrag.mjs";   // Crystal 1.6 W-C01: Anmeldung über dem Falz, eingeklapptes Demo-<details>
import { ohneW2910D06 } from "./w29-10-d06-nachtrag.mjs";   // W29-10 / D-06: sitzung.person in Anmeldung strikt wählen
import { ohneW13Betreiber2fa } from "./w13-betreiber-sitz-nachtrag.mjs";   // Wave 13B (P2): betreiber-2fa.jsx übergibt art={art} an FaktorEinfuehrung
import { ohneW12DesktopUx } from "./w12-desktop-ux-nachtrag.mjs";   // W12-FIX-DESKTOP-UX / F-04: Betriebsauswahl min(420px, 100%)

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => ohneW13Betreiber2fa(d, ohneCodexIntegration(d, readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n")));

/** Basis des Schnitts (origin/integration/release-v4 mit V4-3b Plan bis Telefonschale, #459). */
const BASIS = "b9ab081a";
const SCHNITT = "Einstieg";
const MAIN = "src/main.jsx";
const ZF = "src/betreiber-2fa.jsx";
const VERLUST = "src/verlustweg.jsx";
const RECHT = "src/rechtstexte.jsx";
const ANMELDUNG = "src/ansichten/anmeldung.jsx";
const MARKE = "src/marke.jsx";
const STARTBILD = "src/startbild.jsx";

/** Feste Zuordnung je Stelle (Quelltextreihenfolge). alt = Radius vorher (px); kante = kleinere Kante, falls fest. */
const EINSTIEG_ZUORDNUNG = {
  [MAIN]: [
    { wo: "KARTE (Karte des Einstiegs)", alt: 18, stufe: "gross" },
    { wo: "Preise: Rechner", alt: 16, stufe: "gross" },
    { wo: "Preise: Feld Personen je Standort", alt: 8, stufe: "klein" },
    { wo: "Preise: Standort hinzufügen", alt: 8, stufe: "klein" },
    { wo: "Preise: Paketzeile", alt: 10, stufe: "mittel" },
    { wo: "Preise: Stufenkarte", alt: 16, stufe: "gross" },
    { wo: "Preise: Standortzuschlag", alt: 14, stufe: "mittel" },
    { wo: "Preise: Standortband", alt: 11, stufe: "mittel" },
    { wo: "Preise: Betrieb anlegen und testen", alt: 999, stufe: "pille" },
    { wo: "Registrierung fertig: Erfolgskasten", alt: 14, stufe: "mittel" },
    { wo: "Registrierung fertig: Zugangscode", alt: 8, stufe: "klein" },
    { wo: "Registrierung fertig: Als Datei sichern", alt: 999, stufe: "pille" },
    { wo: "Registrierung fertig: Mit der Organisationsleitung anmelden", alt: 999, stufe: "pille" },
    { wo: "Registrierung: Feld Betriebsname", alt: 12, stufe: "mittel" },
    { wo: "Registrierung: Branche", alt: 11, stufe: "mittel" },
    { wo: "Registrierung: Rollen", alt: 10, stufe: "mittel" },
    { wo: "Registrierung: Feld E-Mail", alt: 12, stufe: "mittel" },
    { wo: "Registrierung: Fehlermeldung", alt: 10, stufe: "mittel" },
    { wo: "Registrierung: Betrieb anlegen", alt: 999, stufe: "pille" },
    { wo: "Start: Selbst starten", alt: 999, stufe: "pille" },
    { wo: "Start: Testzugang", alt: 18, stufe: "gross" },
    { wo: "Start: Rollenkürzel 40×40", alt: 12, kante: 40, stufe: "mittel" },
    { wo: "Anmeldung: Feld Zugangscode", alt: 12, stufe: "mittel" },
    { wo: "Anmeldung: Anmelden", alt: 999, stufe: "pille" },
  ],
  [ZF]: [
    { wo: "ZCard (Karte zweiter Faktor)", alt: 14, stufe: "mittel" },
    { wo: "ZInp (Feld)", alt: 10, stufe: "mittel" },
    { wo: "ZBtn (Knopf)", alt: 999, stufe: "pille" },
    { wo: "ZweifaktorFeld: Feld Code", alt: 12, stufe: "mittel" },
  ],
  [VERLUST]: [
    { wo: "KASTEN (Verlustweg)", alt: 10, stufe: "mittel" },
    { wo: "TAST (Knopf, Höhe ab 36)", alt: 999, stufe: "pille" },
  ],
  [RECHT]: [
    { wo: "Tabelle (Rahmen)", alt: 10, stufe: "mittel" },
    { wo: "Vorformatierter Block", alt: 10, stufe: "mittel" },
    { wo: "Rechtsfenster: Schließen", alt: 8, stufe: "klein" },
  ],
  [ANMELDUNG]: [
    { wo: "Hinweis Demo: Ecke oben rechts (0 8px 8px 0)", alt: 8, stufe: "klein" },
    { wo: "Hinweis Demo: Ecke unten rechts (0 8px 8px 0)", alt: 8, stufe: "klein" },
    { wo: "Betreiberkonsole: Kürzel 46×46", alt: 14, kante: 46, stufe: "mittel" },
    { wo: "Rollenwahl: Kürzel 30×30", alt: 10, kante: 30, stufe: "mittel" },
  ],
};

/** Farbliterale: wörtlich vorher/nachher (je genau einmal). Messung unten (kontrastVon, v4AlsAltePalette). */
const FARB_ZUORDNUNG = [
  { datei: RECHT, wo: "Rechtsfenster: Überlagerung (Rückfall ohne --c-ueberlagerung, Einstieg)",
    vorher: 'background: "var(--c-ueberlagerung, rgba(7,19,23,.36))"',
    nachher: 'background: "var(--c-ueberlagerung, var(--v4-ueberlagerung))"' },
  { datei: RECHT, wo: "Rechtsfenster: Schatten (Rückfall ohne --schatten-blatt, Einstieg)",
    vorher: 'boxShadow: "var(--schatten-blatt, 0 20px 48px rgba(7,19,23,.18))"',
    nachher: 'boxShadow: "var(--schatten-blatt, var(--v4-schatten-blatt))"' },
  { datei: ANMELDUNG, wo: "Rollenwahl: Karte im Hover (E3)",
    vorher: 'e.currentTarget.style.boxShadow = "0 10px 26px rgba(16,16,24,.12)";',
    nachher: 'e.currentTarget.style.boxShadow = "var(--schatten-hoch)";' },
];

/** W-CRYSTAL-B: CR12-123/124 (main.jsx borderRadius 6, rechtstexte.jsx borderRadius 4) auf var(--v4-r-klein) umgestellt. */
const AUSNAHMEN = [
  { datei: MARKE, art: "farbe", stelle: "const CANVAS_PALETTE = Object.freeze({",
    grund: "Crystal-1.5-Bildmarke (Copper Light / Midnight Amber): feste SVG-Farbstopps als synchrone Canvas-Quelle der Startsequenz (kein Alt-Petrol #10222A/#0B7C7C)" },
  { datei: STARTBILD, art: "farbe", stelle: "ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;",
    grund: "kein Farbliteral: zur Laufzeit abgetastete Pixelfarbe der Bildmarke (Canvas)" },
];

/** Feld- und ARIA-Attribute in Quelltextreihenfolge (Name=Wert). */
const RE_ATTRIBUT = /\b(id|htmlFor|type|name|autoComplete|autoFocus|autoCapitalize|inputMode|role|aria-[a-z]+|placeholder|disabled|required|pattern|maxLength|minLength|tabIndex|onSubmit|onKeyDown)=(\{[^}]*\}|"[^"]*")/g;
const attributeIn = (text) => [...text.matchAll(RE_ATTRIBUT)].map((m) => `${m[1]}=${m[2]}`);
/** Basis b9ab081a (git show, LF): Anzahl und SHA-256 der Attributliste je sicherheitsrelevanter Datei. */
const ATTRIBUTE_BASIS = {
  /* Pin-Neubasierung 2026-12-20 (EXT-W4-TEXTE-WIDERSPRUECHE): main.jsx 40 → 41 Attribute — genau eines neu,
     `disabled={wahlInklAktiv.some((g, j) => j !== idx && g === p.id)}` an den Optionen der Enterprise-Inklusivpaket-Wahl;
     alle übrigen 40 Attribute unverändert in Reihenfolge. */
  [MAIN]: [41, "f07e5ca499b23e0b8e03e12369911d2119e654745aba64447a84b04cceacf0aa"],
  /* Pin-Neubasierung 2026-12-02: Betreiber-Ersteinrichtung des zweiten Faktors in der Anmeldemaske (Betreiberentscheidung),
     nur Logik, keine Form-/Farbwerte. betreiber-2fa.jsx: 9 → 10 Attribute (neues Hinweisfeld, Attributliste neu gemessen). */
  /* Pin-Neubasierung 2026-12-11 (Nr. 47, geführte 2FA-Einrichtung): betreiber-2fa.jsx 10 → 11 Attribute — genau eines neu, `disabled={!abgelegt}`
     am Knopf „Weiter“ (kein Weiter vor dem Haken „Wiederherstellungscodes abgelegt“); die übrigen zehn unverändert in Reihenfolge. */
  /* Pin-Neubasierung 2026-12-20 (CRYSTAL-R8 R2a, W12): betreiber-2fa.jsx 11 → 14 Attribute (+aria-busy, +aria-live="polite", +type={type} am ZBtn mit minHeight 44). */
  [ZF]: [14, "12e5e21c19f458b093cecf429a0c675e187f03088eb772e151d5597a64dd8858"],
  /* Pin-Neubasierung 2026-12-03 (W6c, I.11): Hinweis „Träger nicht benachrichtigt" in der Freigabe — 50 → 51 (role="alert"). */
  [VERLUST]: [51, "8be40f89b266ae55e8ec6837269ba0f5f66fb3e232cb0d801eb04a48f33d4e04"],
  /* Pin-Neubasierung 2026-12-27 (W12-A11Y-ANMELDUNG): dekorative Rollen-Kürzel BE/{r.kurz} mit aria-hidden="true" (1 → 3 Attribute), redundantes aria-label in klickbar() entfernt; keine Form-/Farbwerte, keine neuen Inline-Stile. */
  [ANMELDUNG]: [3, "48523e3861d8f7fa6e57a5e00f3a8902aa0b6d860a529146fa02747831dec95e"],
};

/** Pin-Neubasierung 2026-12-02: Betreiber-Ersteinrichtung des zweiten Faktors in der Anmeldemaske (Betreiberentscheidung),
 *  nur Logik, keine Form-/Farbwerte. Für genau diese zwei Dateien gilt statt des Basis-Hashes b9ab081a der Hash des
 *  zurückgerechneten Neustands. Die Fixture bleibt unverändert, damit die Git-Gegenprobe (Fixture = git show Basis) gültig bleibt. */
/* Pin-Neubasierung 2026-12-03 (W5, Auftrag des Koordinators: Oberfläche für Registrierung und Konto-Anmeldung):
   main.jsx bedient den Bestätigungslink /verifizieren und bindet KontoEinstieg/VerifizierenSeite aus src/konto.jsx ein.
   Nur Logik und Einbindung — keine Form-/Farbwerte, keine neuen Inline-Stile, Attributliste unverändert (39).
   Pin-Neubasierung 2026-12-03 (W6b, Passwort zurücksetzen): main.jsx bedient zusätzlich den Rücksetzlink /zuruecksetzen
   (ZuruecksetzenSeite aus src/konto.jsx) an derselben Stelle — nur Logik, keine Form-/Farbwerte, keine Inline-Stile.
   Pin-Neubasierung 2026-12-03 (W3, Belegfahrt Betreiber-Anmeldemaske): main.jsx und betreiber-2fa.jsx neu gemessen — nur Logik
   (anmeldeFaktorLage: unter Pflicht ohne Faktor Einrichtung aufklappen statt Codefeld; standNachBestaetigung: Zahl der
   Wiederherstellungscodes), keine Form-/Farbwerte, Attributliste unverändert (Test unten).
   Pin-Neubasierung 2026-12-03 (W6c, Sicherheitsauftrag I.11): verlustweg.jsx zeigt der Freigebenden, dass der Träger nicht
   benachrichtigt werden konnte (vorhandener KASTEN-Stil, role="alert") — keine Form-/Farbwerte, keine neuen Inline-Stile.
   Pin-Neubasierung 2026-12-03 (W4, Auftrag des Koordinators, Designreferenz 42): rechtstexte.jsx zeigt die Rechtstexte in
   der Anwendung (Rechtliches mit flaeche) als Karten mit Symbol und Pfeil — eigener Zweig vor der bisherigen Darstellung,
   die das Rechtsfenster der Anmeldung unverändert nutzt. Aussehen nur über Klassen in src/v4/app-stil.js (Tokens): keine
   Form-/Farbwerte, keine neuen Inline-Stile (Zahl 290 unten unverändert), Radiusstufen unverändert (3).
   Prüfung des neuen Zweigs: pruefungen/w4-kopf-und-verwaltung.test.js.
   Pin-Neubasierung 2026-12-03 (W12, E-6 E6-2, Koordinatorentscheidung Zustand 3/Preis): main.jsx nur Text — der Rechner zeigt
   unter Zustand 5 {p.preisText} („Preis nicht festgelegt“) statt „in Vorbereitung“, die Selbststart-Texte nennen die Module
   (alle technisch fertig, im Pilot freischaltbar) statt „in Vorbereitung“. Keine Form-/Farbwerte, keine neuen Inline-Stile,
   Attributliste unverändert. Prüfung des Inhalts: pruefungen/modul-e6-paketstand.test.js.
   Pin-Neubasierung 2026-12-03 (W11, Review W14 I-1/I-2): verlustweg.jsx nur Text im bestehenden Hinweis „nicht
   benachrichtigt“ — „vom Anbieter angenommen“ statt „kein Konto, keine Push-Anmeldung“ und ein Satz für Altfälle
   (Fragment ohne Attribute). Keine Form-/Farbwerte, keine Inline-Stile, Attributliste unverändert (51). Prüfung des
   Inhalts: pruefungen/verlustweg-oberflaeche.test.js, pruefungen/e7-abschluss.test.js (I-2).
   Pin-Neubasierung 2026-12-03 (W12, W14 M-2, Koordinator: öffentliche Preisanzeigen gleich): der App-Rechner zeigt den
   Stufenhinweis aus FREIGABE_STAND/websitePreise (oeffentlicherPreishinweis aus stufen.js) — ein Absatz <p><strong> ohne
   Inline-Stil und ohne Attribut; Import um einen Namen erweitert. Keine Form-/Farbwerte, Inline-Stile (290) und
   Attributliste (39) unverändert. Prüfung des Inhalts: pruefungen/preise-verdrahtung.test.js.
   Pin-Neubasierung 2026-12-03 (W12, Koordinator: App und Website widersprechen sich nicht, CP-717-C2): der App-Rechner gibt
   vor der Rechtsfreigabe von Vertrag und AGB keine Zusagen mehr (Gratis-Zugänge, Kündigungsfrist, Einrichtungsgebühr,
   Export, Testzeit) — nur Wortlaut in vorhandenen Texten, keine Form-/Farbwerte, Inline-Stile und Attributliste
   unverändert. Prüfung des Inhalts: pruefungen/app-rechner-zusagen.test.js.
   Pin-Neubasierung 2026-12-03 (W12, Koordinator: Testzeitraum aus der Quelle, die der Server durchsetzt): Selbststart und
   Einstieg zeigen {TESTTAGE} (server/lib/testbetrieb.mjs über stufen.js) statt des Literals 30; Import um einen Namen
   erweitert. Nur Text, Inline-Stile und Attributliste unverändert. Prüfung: pruefungen/app-rechner-zusagen.test.js.
   Pin-Neubasierung 2026-12-03 (W12, W14 M-2/M-3): jeder Betrag im Rechner trägt die Kennzeichnung aus FREIGABE_STAND
   (<Kennz>, nur className, kein Inline-Stil), die Summe heißt „Geplanter Monatsbetrag“, Staffel „0 €“ statt „kostenlos“,
   Testbetrieb „<TESTTAGE> Tage, 0 €“ aus der Quelle, „zahlt dafür nie mehr“ neutralisiert. Keine Form-/Farbwerte;
   Inline-Stile (290) und Attributliste (39) unverändert. Prüfung: pruefungen/app-rechner-zusagen.test.js (Sentinel je Betrag).
   Pin-Neubasierung 2026-12-03 (W12b, Review L2): die Kennzeichnung der Summe folgt jedem ihrer Teile (stufen.js summeFuer
   mit den Paketen der Auswahl, fail-closed) — eine Zeile `const S = K.summeFuer(…)`, Summe liest S.summe/S.summeName.
   Keine Form-/Farbwerte; Inline-Stile und Attributliste unverändert. Prüfung: pruefungen/preise-verdrahtung.test.js (L2).
   Pin-Neubasierung 2026-12-03 (W12b, Live-Prüfung): <Kennz> bekommt die Variante `zeile` (Summe: eigene Zeile ohne „·“,
   Klasse preis-kennz-zeile); Größe und Gewicht des Hinweises kommen aus src/v4/stil.js (.preis-kennz, Tokens). Nur className,
   kein Inline-Stil, keine Form-/Farbwerte. Prüfung: pruefungen/app-rechner-zusagen.test.js (Kennzeichnung).
   Pin-Neubasierung 2026-12-04 (W44, Betreiberentscheidung 04.12. Nr. 13, Paketbeschreibungen = Umfang): main.jsx nur Text in
   der Selbststart-Zeile Sicherheitsdienst (BRANCHEN) — „Geofence“ entfernt, die Standortprüfung beim Stempeln hat jeder
   Betrieb, sie ist kein Paketinhalt. Keine Form-/Farbwerte, Inline-Stile und Attributliste unverändert. Prüfung des
   Inhalts: pruefungen/paket-beschreibung-umfang.test.js.
   Pin-Neubasierung 2026-12-04 (W54, Betreiberentscheidung P-4, bestätigt 04.12. 09:00 Nr. 4: Klinik enthält Pflege): main.jsx
   nur Text in der Selbststart-Zeile Klinik (BRANCHEN) — nennt die enthaltenen Pflegefunktionen. Keine Form-/Farbwerte,
   Inline-Stile und Attributliste unverändert. Prüfung des Inhalts: pruefungen/paket-beschreibung-umfang.test.js,
   pruefungen/w54-klinik-pflege.test.js.
   Pin-Neubasierung 2026-12-04 (W74 [S], Z14/B3-3, Selbststart personengebunden): main.jsx fragt in SelbstStarten
   GET /starten/modus, blendet die Rollenauswahl aus, wenn nur die Leitung entsteht, sendet dann keine Rollen und zeigt
   den Einladehinweis des Servers. Zwei neue Hinweisfelder mit Inline-Stil (290 → 292), nur Token-Farben (C.dim), keine
   Form-/Farbliterale. Prüfung: pruefungen/w74-selbststart-modus.test.js.
   Pin-Neubasierung 2026-12-10 (A1-Bedingung Entwurfskennzeichnung, Zweig recht1/r3-bedingungen): rechtstexte.jsx nur Text im
   Entwurfshinweis — „öffentlich einsehbar“ statt „nicht veröffentlicht“ (die Texte sind ohne Konto abrufbar), „Vor einer
   abschließenden Fassung“ statt „Vor der Veröffentlichung“. Keine Form-/Farbwerte, Inline-Stile und Attributliste unverändert.
   Pin-Neubasierung 2026-12-11 (D-01 Vorschlag A, Zweig rel3/kandidat-1112): rechtstexte.jsx zeigt nur die in
   src/rechtstexte-anzeige.js freigegebenen Texte (ALLE_RECHTSTEXTE gefiltert) und nennt die zurückgehaltenen in einem
   kleinen Hinweis unter der Auswahl (ein neuer Inline-Stil, nur Token-Farbe C.dimmer, keine Form-/Farbliterale).
   Prüfung: pruefungen/rechtstexte-anzeige.test.js.
   Pin-Neubasierung 2026-12-11 (SELBSTSTART-1, Option B, B1): main.jsx — SelbstStarten und Einstieg fragen GET /starten/modus,
   zeigen „Selbst starten“ / „Betrieb anlegen und testen“ und das Formular nur bei Angebot, passendem Rechtstextstand und freien
   Pflichttexten, ergänzen das Zustimmungsfeld (EinwilligungFeld aus konto.jsx, id selbst-einwilligung: Attribute 39 → 40) samt
   Rechtsfenster und senden die Zustimmung im Rumpf; Absenden ohne Zustimmung zeigt einen Hinweis am Feld (EINWILLIGUNG_FEHLT) statt eines
   stumm gesperrten Knopfs (disabled ohne !angenommen). Keine Form-/Farbwerte, keine neuen Inline-Stile (die Stile des Felds stehen
   in konto.jsx). Prüfung: pruefungen/selbststart-oberflaeche.test.js.
   Pin-Neubasierung 2026-12-12 (WP-40, Zweig fertig/a11y-1212): main.jsx — beide Abfragen von GET /starten/modus lesen auch den
   Rumpf einer Absage (403 bei geschlossenem Selbststart); ungelesen blieb die Anfrage offen. Nur Logik, keine Form-/Farbwerte,
   keine Inline-Stile, Attributliste unverändert. Prüfung: pruefungen/wcag-wp40.test.js. */
const NEUBASIS_SHA256 = {
  /* Pin-Neubasierung 2026-12-20 (PR755-FIX-FINAL): rechtstexte.jsx Schließen-Button wieder mit explizitem Inline-Stil inkl. borderRadius: var(--v4-r-klein) (Login-Seite hat keine App-.btn-Regeln -> 3 statt 2 Inline-Radien). */
  /* Pin-Neubasierung 2026-12-20 (EXT-W4-TEXTE-WIDERSPRUECHE): rechtstexte.jsx ergänzt oeffentlicherRechtstext() zum Entfernen interner Redaktions-Prüflisten/Dateiverweise vor der öffentlichen Anzeige; hatPlatzhalter() bleibt auf Rohdaten aktiv, keine Form-/Farbwerte, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-20 (S24-13): oeffentlicherRechtstext() entfernt zusätzlich die zwei internen DATENFLUSSBERICHT.md-Verweise aus datenschutz.md; keine Form-/Farbwerte, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-27 (W32-RECHT-P0, PR #905): oeffentlicherRechtstext() erweitert die interne Strip-Regex um "persönliche Betreiber-Abschlussprüfung" (P0 § 2); keine Form-/Farbwerte, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-27 (W12-TOUCH-44PX): Schließen-Knopf in RechtFenster und Links in RechtLeiste auf max(44px, var(--v4-ziel, 44px)) Touch-Zielgröße (WCAG 2.5.8 / Crystal 1.5 Mobile & Tablet); keine neuen Form-/Farbliterale, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-28 (W-KI-02B, PR #930): src/rechtstexte.jsx übernimmt KI_DATENSCHUTZ_HINWEIS (Google Gemini Developer API Paid Services, 55-Tage-Missbrauchsprüfung, kein ZDR/EU-Only); keine neuen Form-/Farbliterale, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-30 (W11-20, PR #1049): KI_AVV_ZEILE ohne interne apiBudget-Werte und oeffentlicherRechtstext() strippt internen BE-02-apiBudget-Halbsatz in datenschutz; keine neuen Form-/Farbliterale, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-30 (W13, F-02 / 01.04): oeffentlicherRechtstext() entfernt interne Repo-Dateiverweise (rechtsquellen.md, website/build.py) aus der öffentlichen Impressum-Anzeige; Rohdatei und Status: ENTWURF unverändert, keine neuen Form-/Farbliterale, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2026-12-31 (W34 Impressum & Rechnungen): Rechtstext(id="impressum") lädt optional bestätigte öffentliche Steuerkennungen über GET /api/impressum und rendert sie via markdown(); keine neuen Form-/Farbliterale, keine neuen Inline-Stile. */
  /* Pin-Neubasierung 2027-01-01 (KN-1): src/rechtstexte.jsx ersetzt „standardmäßige Pseudonymisierung“ in den 3 KI-Hinweisabsätzen durch die ehrliche Klarnamen-Bedingungsklausel (7-Tage-Löschfrist, Interactions-API-Speicherung aus, Gesundheitsdaten ausnahmslos ausgeschlossen); 0 neue Zeilen, Form-/Farbliterale oder Inline-Stile. */
  /* Pin-Neubasierung 2027-01-01 (OP09): src/rechtstexte.jsx lädt agb/avv aus ./lib/rechtstext-ausgabe.json (vvz nicht öffentlich, standgeprüfter Download-Link bei aktuellem RECHTSTEXT_STAND); 0 neue Form-/Farbliterale, 0 neue Inline-Stile. */
  "src/rechtstexte.jsx": "8ec737e4d17db958adb40d8d0afe2edaaf849c15303f8c190864165e8cb6d27f",
  "src/verlustweg.jsx": "ecd2a9f16d57deca5e25b86e0106a98b16a20e29dc2677d4a2b4bc4732017998",
  /* Pin-Neubasierung 2026-12-20 (CRYSTAL-R8 R2a, R5): main.jsx Preisansicht 2026-12-19 (Tarifgrenzen/Standortbeschreibung aus preise.mjs, keine neuen Inline-Stile/Form-Literale). */
  /* Pin-Neubasierung 2026-12-20 (PR #757, P0-ABRECHNUNG-01): src/main.jsx:377 übergibt a.stufe.paketeFrei an leistungenAnzeige(...)
     (8e7f8830… → 551264e2…). */
  /* Pin-Neubasierung 2026-12-20 (EXT-W4-TEXTE-WIDERSPRUECHE): enthält die 1-Zeilen-Q2-Änderung aus 3da1726f4 (`leistungenAnzeige(..., a.stufe.paketeFrei)`) sowie die korrigierten Preishinweise (Beschäftigte/Standortgrenzen, SUB-Planer mit Planungsrecht) und die explizite 2-Slot-Inklusivpaketwahl in Enterprise; keine neuen Inline-Stile (335), Form- (2) oder Farbliterale (4). */
  /* Pin-Neubasierung 2026-12-20 (CENTRIC-CR15-GLAS-MARKE-01): Markenzeile nutzt ein einzelnes <MarkenLockup> aus public/marke/*.svg statt Marke+Wortmarke (kein doppeltes C/Schriftzug); keine Form-/Farbliterale, Attribute unverändert (41). */
  "src/main.jsx": "b743f64cb4fde6b244fde25d672a6694997b46d1705cf9500055e79ad8b613b7",
  /* Pin-Neubasierung 2026-12-11 (Nr. 47, geführte 2FA-Einrichtung): betreiber-2fa.jsx bindet die Bausteine aus src/komponenten/faktor-assistent.jsx ein
     (Einführung, QR-Code, Fehlerhilfe, Verwahrung der Wiederherstellungscodes, Abschluss) — in den zwei Dateien der Zeile nur Logik und
     Einbindung, keine Form-/Farbwerte, keine neuen Inline-Stile (Zahl 335 oben: −2), Radiusstufen unverändert. Die Bausteine selbst liegen
     außerhalb der Zählung (src/komponenten/ wird vom Inventar nicht erfasst) und tragen Inline-Stile; feste Werte dort nur die Farben der
     QR-Fläche (#fff, #000: ein QR-Code braucht hellen Grund und dunkle Module unabhängig vom Thema), Radien über Tokens. Prüfung: pruefungen/faktor-assistent-inhalt.test.js. */
  /* Pin-Neubasierung 2026-12-20 (FC-P1-FB702): startbild.jsx liest auch data-v4-thema (Midnight Amber vor der Anmeldung), nutzt startPalette.bg/text/dim und V4_SCHRIFT.familie (Geist). */
  "src/startbild.jsx": "df88d94d6065d03dbd26e26ecdfb3cbcaa36629f81c0a7e559feda3fe4c9cbe3",
  /* Pin-Neubasierung 2026-12-20 (CENTRIC-CR15-GLAS-MARKE-01): marke.jsx bindet die fünf unveränderten SVGs aus public/marke/ als <img> ein; CANVAS_PALETTE spiegelt die Crystal-1.5-Verläufe ohne Alt-Petrol (#10222A/#0B7C7C). */
  "src/marke.jsx": "2d043fc0b1ab5b50956abdf0f2bb70447a05d87c71b93b17983a3b7c316cc4de",
  /* Pin-Neubasierung 2026-12-20 (CRYSTAL-R8 R2a, W12): betreiber-2fa.jsx ZBtn auf minHeight 44px + aria-busy/aria-live/type. */
  "src/betreiber-2fa.jsx": "061125311d03c4e66994569653d6596262cc1fe66a35cb6edb62c1e46d84bfe8",
  /* Pin-Neubasierung 2026-12-27 (W12-A11Y-ANMELDUNG): anmeldung.jsx dekorative Kürzel BE/{r.kurz} aria-hidden="true" und doppelte klickbar()-Labels entfernt (0 neue Form-/Farbliterale, 0 neue Inline-Stile). */
  "src/ansichten/anmeldung.jsx": "82ca416388b2869ad1a9f181b8e058ff0220ada73aeabfa2a1de01c3f7febeef",
};

/** Basis b9ab081a: Anzahl „transition“ je Datei (ohne Kommentare). */
const UEBERGAENGE = { [MAIN]: 2, [ANMELDUNG]: 1 };

/** Anwenderabnahme T04 (09.12.2026): Der Satz nach dem Selbststart hängt an der angegebenen E-Mail. Reiner Text; die
 *  Rückrechnung setzt ihn genau einmal zurück. Prüfung: pruefungen/anw-desktop-befunde.test.js. */
const ANW_MAILSATZ = [`Der Testzeitraum läuft {fertig.testtage} Tage. {email.trim() ? "Danach melden wir uns — oder du meldest dich, wenn es passt."
          : "Du hast keine E-Mail-Adresse angegeben: Melde dich, wenn es passt."}`, `Der Testzeitraum läuft {fertig.testtage} Tage. Danach melden wir uns —
        oder du meldest dich, wenn es passt.`];
const ohneAnwNachtrag = (datei, t) => {
  if (datei !== "src/main.jsx") return t;
  const teile = t.split(ANW_MAILSATZ[0]);
  if (teile.length !== 2) throw new Error("ANW-Nachtrag in main.jsx nicht genau einmal");
  return teile.join(ANW_MAILSATZ[1]);
};

/** Zwischenabnahme C-3 (11.12.2026, cca3cc55): Die Anmeldeseite hat ein main-Element (<main> statt <div> um den Inhalt). Nur der Tag;
 *  die Rückrechnung setzt öffnendes und schließendes Tag je genau einmal zurück. Prüfung: pruefungen/zwischenabnahme-nachbesserung.test.js. */
const C3_LANDMARKE = [
  ['<main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>', '<div style={{ width: "min(680px, 100%)", margin: "0 auto" }}>'],
  ["        {fuss}\n      </main>\n", "        {fuss}\n      </div>\n"],
];
const ohneC3Landmarke = (datei, t) => {
  if (datei !== "src/main.jsx") return t;
  return C3_LANDMARKE.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("C-3-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** Zwischenabnahme (11.12.2026, fa4c2d4e, axe scrollable-region-focusable): blätterbare Tabellen und Textblöcke der Rechtstexte sind per
 *  Tastatur erreichbar. Nur Attribute; die Rückrechnung entfernt sie je genau einmal. */
const BLAETTERBAR = [
  ' role="region" aria-label="Tabelle, seitlich blätterbar" tabIndex={0}',
  ' role="region" aria-label="Textblock, seitlich blätterbar" tabIndex={0}',
];
const ohneBlaetterbar = (datei, t) => {
  if (datei !== "src/rechtstexte.jsx") return t;
  return BLAETTERBAR.reduce((x, neu) => {
    if (x.split(neu).length !== 2) throw new Error("Blätterbar-Nachtrag in rechtstexte.jsx nicht genau einmal: " + neu.trim());
    return x.replace(neu, "");
  }, t);
};

/** W7-B (18.12.2026, 6d9c7a2aa): Vertretungsfall-Hinweistext und optionales Feld rueckrufweg (maxLength={40}) bei Rückruf.
 *  Nur Text, Logik und ein Feld; keine Form-/Farbwerte, keine Inline-Stile. Rückrechnung setzt jede Stelle genau einmal zurück;
 *  SHA-256-Basis und Attributbasis (51) bleiben unverändert. */
const W7B_VERLUSTWEG = [
  [
    '          <div>Offen bis {zeitText(fall.gueltigBis) || `${fall.vertretung ? 48 : ANTRAG_STUNDEN} Stunden nach dem Antrag`}. Nenne die Fallnummer{" "}\n'
      + '            {fall.vertretung\n'
      + '              ? "der Leitung und der hinterlegten Vertretung (oder zwei Vertretungen, falls keine weitere Leitung vorhanden ist), wenn du dich ausweist. Freigegeben wird frühestens 24 Stunden nach dem Antrag. Das Abschlusstoken gilt "\n'
      + '              : "den beiden Leitungen, wenn du dich bei ihnen ausweist. Das Abschlusstoken bekommst du von der zweiten Leitung persönlich oder am Telefon und löst es danach hier ein; es gilt "}\n'
      + '            {TOKEN_MINUTEN} Minuten{fall.vertretung ? "; nach der zweiten Freigabe bekommst du es persönlich oder am Telefon und löst es hier ein." : "."}</div>',
    '          <div>Offen bis {zeitText(fall.gueltigBis) || `${ANTRAG_STUNDEN} Stunden nach dem Antrag`}. Nenne die Fallnummer den beiden Leitungen,\n'
      + '            wenn du dich bei ihnen ausweist. Das Abschlusstoken bekommst du von der zweiten Leitung persönlich oder am Telefon\n'
      + '            und löst es danach hier ein; es gilt {TOKEN_MINUTEN} Minuten.</div>',
  ],
  [
    'const LEER = { zugangscode: "", code: "", fall: "", personalnummer: "", verfahren: "", aktenzeichen: "", rueckrufweg: "", grund: "" };',
    'const LEER = { zugangscode: "", code: "", fall: "", personalnummer: "", verfahren: "", aktenzeichen: "", grund: "" };',
  ],
  [
    '    setF((x) => ({ ...x, zugangscode: "", code: "", personalnummer: "", rueckrufweg: "" }));      // Misserfolg: Einmalwerte und Nummer leeren',
    '    setF((x) => ({ ...x, zugangscode: "", code: "", personalnummer: "" }));      // Misserfolg: Einmalwerte und Nummer leeren',
  ],
  [
    '          {f.verfahren === "rueckruf" && (\n'
      + '            <ui.Field label="Kennung des Rückrufwegs (im Vertretungsfall)" hint="Nur erforderlich, wenn der Rückruf im Vertretungsfall über einen vorab hinterlegten Kontaktweg lief.">\n'
      + '              <ui.Inp {...EINMAL} maxLength={40} value={f.rueckrufweg} onChange={setze("rueckrufweg")} /></ui.Field>)}\n',
    "",
  ],
];
const ohneW7bVerlustweg = (datei, t) => {
  if (datei !== VERLUST) return t;
  return W7B_VERLUSTWEG.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("W7-B-Nachtrag in verlustweg.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** W12-C (18.12.2026): Bei zurückgehaltener oder unbekannter start-ID initialisiert Rechtliches auf RECHTSTEXTE[0].id
 *  (wie Rechtstext), damit der aktive Nav-Button aria-current="page" trägt. Keine Stile, keine neuen Attribute. */
const W12C_RECHT_START = [
  '  const [offen, setOffen] = useState(() => (RECHTSTEXTE.find((t) => t.id === start) || RECHTSTEXTE[0]).id);\n',
  '  const [offen, setOffen] = useState(start);\n',
];
const ohneW12cRechtStart = (datei, t) => {
  if (datei !== RECHT) return t;
  const [neu, alt] = W12C_RECHT_START;
  if (t.split(neu).length !== 2) throw new Error("W12-C-Nachtrag in rechtstexte.jsx nicht genau einmal");
  return t.replace(neu, () => alt);
};

/** W29-MAIN-Z5-COPY (19.12.2026): BRANCHEN-Hinweistexte in src/main.jsx dynamisch über paketBuchbar(id)
 *  (Zustand 5 → zubuchbar, im Selbststart nicht automatisch gebucht; Zustand 3 → Pilot). Nur Text/Logik,
 *  keine Stile, keine neuen Attribute. SHA-256-Basis unverändert. */
const W29_MAIN_Z5 = [
  [
    '  oeffentlicherPreishinweis, TESTTAGE, preisKennzeichnung, paketBuchbar } from "./stufen.js";',
    '  oeffentlicherPreishinweis, TESTTAGE, preisKennzeichnung } from "./stufen.js";',
  ],
  [
    '  const paketHinweis = (id) => (paketBuchbar(id)\n'
      + '    ? "– als Branchenpaket zubuchbar (im Selbststart nicht automatisch gebucht)"\n'
      + '    : "im Pilot nach Freischaltung durch den Betreiber");\n'
      + '  const BRANCHEN = [\n'
      + '    /* G9: nur Nutzbares wird beschrieben. E-6 E6-2 / W29: Zustandstext wird unten dynamisch anhand paketBuchbar ergänzt\n'
      + '       (Zustand 5 → zubuchbar, im Selbststart nicht automatisch gebucht; Zustand 3 → im Pilot nach Freischaltung). */\n'
      + '    ["sicherheit", "Sicherheitsdienst", "Objektschutz, Sachkunde nach § 34a; Posten, Wachbuch, Objektbericht"],\n'
      + '    ["pflege", "Pflege", "Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen"],\n'
      + '    ["klinik", "Klinik", "Enthält Pflege (Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen), dazu Bereitschaft und Rufbereitschaft, geteilte Dienste, Funktionsdienste, Rotationen"],\n'
      + '    ["industrie", "Produktion", "Die Grundfunktionen; Anlagen, Maschinenqualifikationen, Kontischicht"],\n'
      + '    ["sonstige", "Etwas anderes", "Die Grundfunktionen ohne Branchenzusatz"],\n'
      + '  ].map(([id, titel, text]) => [id, titel, id === "sonstige" ? text : `${text} ${paketHinweis(id)}`]);',
    '  const BRANCHEN = [\n'
      + '    /* G9: nur Nutzbares wird beschrieben. E-6 E6-2: alle Module sind technisch fertig und im Testbetrieb nach Freischaltung\n'
      + '       durch den Betreiber nutzbar (Pilot, fachliche Abnahme offen) — nichts mehr „in Vorbereitung“. */\n'
      + '    ["sicherheit", "Sicherheitsdienst", "Objektschutz, Sachkunde nach § 34a; Posten, Wachbuch, Objektbericht im Pilot nach Freischaltung durch den Betreiber"],\n'
      + '    ["pflege", "Pflege", "Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen im Pilot nach Freischaltung durch den Betreiber"],\n'
      + '    ["klinik", "Klinik", "Enthält Pflege (Fachkraftquote, Übergabe, Bereichsplanung, Pflegequalifikationen), dazu Bereitschaft und Rufbereitschaft, geteilte Dienste, Funktionsdienste, Rotationen im Pilot nach Freischaltung durch den Betreiber"],\n'
      + '    ["industrie", "Produktion", "Die Grundfunktionen; Anlagen, Maschinenqualifikationen, Kontischicht im Pilot nach Freischaltung durch den Betreiber"],\n'
      + '    ["sonstige", "Etwas anderes", "Die Grundfunktionen ohne Branchenzusatz"],\n'
      + '  ];',
  ],
];
const ohneW29MainZ5 = (datei, t) => {
  if (datei !== MAIN) return t;
  return W29_MAIN_Z5.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("W29-MAIN-Z5-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** FB5-18 (20.12.2026): Prop `erneuern` für Verwalterschlüssel & Zugangscodes, rollengerechter Hinweistext,
 *  Zähler-Aktualisierung und leere-200-Prüfung in neueCodes, Bestätigung nach Weiter, Fehlerzustand mit role="alert"
 *  und bestehenden V4-Tokens (--v4-danger/--v4-ok). Keine neuen Tokens, keine Form-/Farbliterale.
 *  Rückrechnung setzt jede Stelle genau einmal zurück; NEUBASIS_SHA256 und ATTRIBUTE_BASIS bleiben unverändert. */
const FB518_ZF = [
  [
    '  const [meldung, setMeldung] = useState("");\n  const [fehler, setFehler] = useState(false);\n',
    '  const [meldung, setMeldung] = useState("");\n',
  ],
  [
    '    setLaeuft(true); setMeldung(""); setFehler(false);\n',
    '    setLaeuft(true); setMeldung("");\n',
  ],
  [
    '      if (a.status === 200) nachher(a); else { setFehler(true); setMeldung(absageText(a)); }\n'
      + '    } catch { setFehler(true); setMeldung("Keine Verbindung zum Server."); }\n',
    '      if (a.status === 200) nachher(a); else setMeldung(absageText(a));\n'
      + '    } catch { setMeldung("Keine Verbindung zum Server."); }\n',
  ],
  [
    '  const neueCodes = schritt("wiederherstellung-neu", (a) => {\n'
      + '    if (!Array.isArray(a.wiederherstellung) || a.wiederherstellung.length === 0) {\n'
      + '      setFehler(true);\n'
      + '      setMeldung("Der Server hat keine neuen Wiederherstellungscodes geliefert. Bitte Stand erneut abfragen.");\n'
      + '      return;\n'
      + '    }\n'
      + '    setWiederherstellung(a.wiederherstellung); setAbgelegt(false); setNeu(false);\n'
      + '    setStand((s) => standNachBestaetigung(s, a));\n'
      + '    setMeldung("Neue Wiederherstellungscodes erzeugt; die alten gelten nicht mehr. Bitte lege sie jetzt sicher ab.");\n'
      + '  });\n'
      + '  const codesWeiter = () => {\n'
      + '    setWiederherstellung(null); setAbgelegt(false);\n'
      + '    if (neu) setFertig(true);\n'
      + '    else { setFehler(false); setMeldung("Neue Wiederherstellungscodes bestätigt; die alten gelten nicht mehr."); }\n'
      + '  };\n',
    '  const neueCodes = schritt("wiederherstellung-neu", (a) => {\n'
      + '    setWiederherstellung(a.wiederherstellung || []); setAbgelegt(false); setNeu(false);\n'
      + '    setMeldung("Neue Wiederherstellungscodes erzeugt; die alten gelten nicht mehr.");\n'
      + '  });\n'
      + '  const codesWeiter = () => { setWiederherstellung(null); setAbgelegt(false); if (neu) setFertig(true); };\n',
  ],
  [
    '        {meldung && <div role={fehler ? "alert" : "status"} aria-live={fehler ? undefined : "polite"}\n'
      + '          style={{ fontSize: 13.5, lineHeight: 1.5, fontWeight: 600,\n'
      + '            color: fehler ? `var(--v4-danger, ${F.danger || F.text})` : `var(--v4-ok, ${F.ok || F.text})` }}>\n'
      + '          {fehler ? "Fehler: " : ""}{meldung}\n'
      + '        </div>}\n',
    '        {meldung && <div role="status" aria-live="polite">{meldung}</div>}\n',
  ],
  [
    '          {art === "betreiber"\n'
      + '            ? "Gerätewechsel oder Verlust des Authenticators: Fehlt nur das Smartphone, kannst du dich weiterhin mit einem persönlichen Wiederherstellungscode anmelden (einzeln nutzbar, ohne zweite Person). "\n'
      + '              + "Unter Pflicht lässt sich der zweite Faktor nicht über das Netz abschalten. Nur wenn Gerät und alle Wiederherstellungscodes verloren sind, setzt der Serverbetreiber den Faktor offline zurück "\n'
      + '              + "(Werkzeug betreiber-2fa-zuruecksetzen — nur mit vorher aktivierter optionaler WR-4-Zweitfreigabe bei CENTRIC_BETREIBER_WR4_FREIGABE=1 und hinterlegter Vertrauensperson; bei deaktiviertem Schalter gesperrt, kein Solo-Reset); danach richtest du ihn hier oder an der Anmeldemaske neu ein. "\n'
      + '            : art === "verwalter"\n'
      + '              ? "Gerätewechsel oder Verlust des Authenticators: Fehlt nur das Smartphone, arbeite mit einem persönlichen Wiederherstellungscode weiter (einzeln nutzbar, ohne zweite Person). "\n'
      + '                + "Über das Netz lässt sich der zweite Faktor hier nur mit Verwalterschlüssel und frischem Code abschalten. Sind Gerät und alle Wiederherstellungscodes verloren, muss der Verwalterschlüssel offline über den technischen Betrieb erneuert werden "\n'
      + '                + "(kein Netz-Reset, nicht über betreiber-2fa-zuruecksetzen); danach richtest du den Faktor hier neu ein. "\n'
      + '              : "Gerätewechsel oder Verlust des Authenticators: Unter Pflicht lässt sich der zweite Faktor nicht über das Netz abschalten. "\n'
      + '                + "Nutze bei Verlust den Weg „Zugang verloren“ unten oder bitte die Leitung bzw. den Betreiber um einen neuen Zugangscode. "}\n'
      + '          Mit dem aktuellen sechsstelligen Code aus der App (kein Wiederherstellungscode) kannst du hier neue Wiederherstellungscodes erzeugen;\n'
      + '          alle bisherigen Codes gelten danach sofort nicht mehr.\n',
    '          Gerätewechsel oder Verlust des Authenticators: Unter Pflicht lässt sich der zweite Faktor nicht über das Netz abschalten.\n'
      + '          Der Serverbetreiber setzt ihn offline zurück (Werkzeug betreiber-2fa-zuruecksetzen, Ablauf in der Betreiberanleitung); danach richtest du\n'
      + '          ihn hier oder an der Anmeldemaske neu ein. Mit dem aktuellen Code kannst du hier neue Wiederherstellungscodes erzeugen.\n',
  ],
  [
    '          rufen={verwalterRufen} pflichtText=" · Pflicht für alle Verwalterschlüssel" erneuern art="verwalter" />',
    '          rufen={verwalterRufen} pflichtText=" · Pflicht für alle Verwalterschlüssel" art="verwalter" />',
  ],
  [
    '        rufen={betreiberRufen} pflichtText=" · Pflicht für diesen Zugang" erneuern art={betreiber ? "betreiber" : "zugang"} F={F}\n',
    '        rufen={betreiberRufen} pflichtText=" · Pflicht für diesen Zugang" art={betreiber ? "betreiber" : "zugang"} F={F}\n',
  ],
];
const ohneFb518 = (datei, t) => {
  if (datei !== ZF) return t;
  return FB518_ZF.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("FB5-18-Nachtrag in betreiber-2fa.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** SURGE-W25 (ID 74/77): ErrorBoundary (AnwendungsFehlerSchutz) um das nachgeladene <App />-Bündel und Update-Banner (SwUpdateBanner)
 *  aus src/komponenten/sw-update-banner.jsx in src/main.jsx eingebunden; keine Form-/Farbliterale, keine Inline-Stile, keine Attribute. */
const SURGE_W25_MAIN = [
  [
    'import { sitzungsendeBeobachten, sitzungsendeHinweisAbholen, sitzungsendeKontoweg } from "./app/sitzungsende.js";\n'
      + 'import { AnwendungsFehlerSchutz, SwUpdateBanner } from "./komponenten/sw-update-banner.jsx";',
    'import { sitzungsendeBeobachten, sitzungsendeHinweisAbholen, sitzungsendeKontoweg } from "./app/sitzungsende.js";',
  ],
  [
    "  if (an && !verifizieren) return <><AnwendungsFehlerSchutz><React.Suspense fallback={null}><App /></React.Suspense></AnwendungsFehlerSchutz>{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;",
    "  if (an && !verifizieren) return <><React.Suspense fallback={null}><App /></React.Suspense>{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;",
  ],
  [
    "        onFertig={() => setGestartet(true)} />)}\n    <SwUpdateBanner />\n  </>);",
    "        onFertig={() => setGestartet(true)} />)}\n  </>);",
  ],
];
const ohneSurgeW25 = (datei, t) => {
  if (datei !== MAIN) return t;
  return SURGE_W25_MAIN.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("SURGE-W25-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** SURGE-W45 (+ W59-Nachlauf): Einstieg WCAG 1.4.11 (C.steuer an input#code & Standort-Zahlenfeld), 1× h1 + h2/h3-Hierarchie +
 *  Skip-Link (#einstieg-inhalt), Touch >= 44px unter pointer:coarse / <=1024px, HTTP-429-Wartezeit-Hinweis bei SP.demos(),
 *  Login-Preload-Bremse (kein 600ms-Auto-Preload ohne Sitzung/Absicht), Fokus/Escape/aria-live in Unteransichten & reduced-motion.
 *  0 Form-/Farbliterale, Inline-Stile (335) und UEBERGAENGE (2) unverändert. */
const SURGE_W45_MAIN = [
  [
    'import React, { useState, useEffect, useRef } from "react";\n'
      + 'import { createRoot } from "react-dom/client";\n'
      + 'const appLaden = () => import("./App.jsx");\n'
      + 'const App = React.lazy(appLaden);\n'
      + 'if (SP.angemeldet()) appLaden();\n'
      + 'let appVorab = SP.angemeldet();\n'
      + 'const appVorladen = () => { if (!appVorab) { appVorab = true; appLaden().catch(() => {}); } };',
    'import React, { useState, useEffect } from "react";\n'
      + 'import { createRoot } from "react-dom/client";\n'
      + 'const appLaden = () => import("./App.jsx");\n'
      + 'const App = React.lazy(appLaden);\n'
      + 'if (SP.angemeldet()) appLaden();\n'
      + 'else if (typeof window !== "undefined") setTimeout(() => { appLaden().catch(() => {}); }, 600);',
  ],
  [
    'const Markenzeile = () => (\n'
      + '  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, marginBottom: 36 }}>\n'
      + '    <MarkenLockup dunkel={dunkelAktiv()} hoehe={38} data-marke-ziel="" />\n'
      + '    <div style={{ fontSize: 13, color: C.dim }}>Dienstplanung im Schichtbetrieb</div>\n'
      + '  </div>);\n'
      + 'const ruhig = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;\n'
      + 'const EINSTIEG_STIL = `\n'
      + 'html[data-v4-aktiv] a.sprung{position:absolute;left:12px;top:-64px;z-index:100;display:inline-flex;align-items:center;min-height:var(--v4-ziel);padding:0 var(--v4-abstand-4);background:var(--v4-accent);color:var(--v4-auf-akzent);border-radius:var(--v4-r-pille);font-size:var(--v4-schrift-text);font-weight:600;text-decoration:none;}\n'
      + 'html[data-v4-aktiv] a.sprung:focus,html[data-v4-aktiv] a.sprung:focus-visible{top:12px;}\n'
      + '.c15-hintergrund [data-demos-bremse]{margin:0 auto var(--v4-abstand-4);max-width:430px;box-sizing:border-box;}\n'
      + '@media (pointer: coarse), (max-width: 1024px){\n'
      + '  html[data-v4-aktiv] .c15-hintergrund button:not([class]),\n'
      + '  html[data-v4-aktiv] .c15-hintergrund a:not([class]),\n'
      + '  html[data-v4-aktiv] .c15-hintergrund summary{min-height:var(--v4-ziel) !important;min-width:var(--v4-ziel);box-sizing:border-box;}\n'
      + '  html[data-v4-aktiv] .c15-hintergrund label:has(input[type="checkbox"]),\n'
      + '  html[data-v4-aktiv] .c15-hintergrund [data-einwilligung] > div:first-child{min-height:var(--v4-ziel);box-sizing:border-box;}\n'
      + '  html[data-v4-aktiv] nav[aria-label="Rechtliche Hinweise"]{align-items:center;}\n'
      + '}`;\n'
      + 'const Sprunglink = () => (\n'
      + '  <a href="#einstieg-inhalt" className="sprung" onClick={(e) => {\n'
      + '    const z = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;\n'
      + '    if (z) { e.preventDefault(); z.focus(); }\n'
      + '  }}>Zum Inhalt springen</a>);',
    'const Markenzeile = () => (\n'
      + '  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, marginBottom: 36 }}>\n'
      + '    <MarkenLockup dunkel={dunkelAktiv()} hoehe={38} data-marke-ziel="" />\n'
      + '    <div style={{ fontSize: 13, color: C.dim }}>Dienstplanung im Schichtbetrieb</div>\n'
      + '  </div>);',
  ],
  [
    'function Preise({ onZurueck, onStarten }) {\n'
      + '  const K = preisKennzeichnung();\n'
      + '  useEffect(() => {\n'
      + '    const h = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;\n'
      + '    if (h && typeof h.focus === "function") h.focus();\n'
      + '  }, []);',
    'function Preise({ onZurueck, onStarten }) {\n'
      + '  const K = preisKennzeichnung();',
  ],
  [
    '  return (\n    <div>\n      <h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 32, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 12px" }}>\n        Was CENTRIC kostet</h1>',
    '  return (\n    <div>\n      <h1 style={{ fontSize: 32, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 12px" }}>\n        Was CENTRIC kostet</h1>',
  ],
  [
    '                  style={{ width: 76, padding: "8px 10px", borderRadius: "var(--v4-r-klein)",\n'
      + '                    border: `1px solid ${C.steuer}`, fontFamily: "inherit", fontSize: 14 }} />',
    '                  style={{ width: 76, padding: "8px 10px", borderRadius: "var(--v4-r-klein)",\n'
      + '                    border: `1px solid ${C.line}`, fontFamily: "inherit", fontSize: 14 }} />',
  ],
  [
    '          <div aria-live="polite" aria-atomic="true">\n'
      + '          {passend.kontaktEmpfohlen ? (\n'
      + '            <div style={{ fontSize: 15, fontWeight: 600 }}>Sprich uns an</div>\n'
      + '          ) : (\n'
      + '            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between",\n'
      + '              flexWrap: "wrap", gap: 14 }}>\n'
      + '              <span>{S.summeName}</span>\n'
      + '              <Zahl wert={eur(passend.gesamt)} einheit="im Monat" gross /><Kennz t={S.summe} zeile />\n'
      + '            </div>)}\n'
      + '          </div>',
    '          {passend.kontaktEmpfohlen ? (\n'
      + '            <div style={{ fontSize: 15, fontWeight: 600 }}>Sprich uns an</div>\n'
      + '          ) : (\n'
      + '            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between",\n'
      + '              flexWrap: "wrap", gap: 14 }}>\n'
      + '              <span>{S.summeName}</span>\n'
      + '              <Zahl wert={eur(passend.gesamt)} einheit="im Monat" gross /><Kennz t={S.summe} zeile />\n'
      + '            </div>)}',
  ],
  [
    '  const bereit = selbststartBereit(modus);\n'
      + '  useEffect(() => {\n'
      + '    if (bereit) return;\n'
      + '    const h = typeof document !== "undefined" ? document.getElementById("einstieg-inhalt") : null;\n'
      + '    if (h && typeof h.focus === "function") h.focus();\n'
      + '  }, [bereit]);',
    '  const bereit = selbststartBereit(modus);',
  ],
  [
    '  if (fertig) return (\n    <div>\n      <div id="einstieg-inhalt" tabIndex={-1} style={{ padding: "22px 24px", borderRadius: "var(--v4-r-mittel)", background: C.okLight,',
    '  if (fertig) return (\n    <div>\n      <div style={{ padding: "22px 24px", borderRadius: "var(--v4-r-mittel)", background: C.okLight,',
  ],
  [
    '  return (\n    <div>\n      <h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>\n        Selbst starten</h1>',
    '  return (\n    <div>\n      <h1 style={{ fontSize: 30, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>\n        Selbst starten</h1>',
  ],
  [
    '      <button onClick={onZurueck}\n'
      + '        style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '          fontSize: 14, fontWeight: 600, cursor: "pointer", marginTop: 10, padding: "8px 0" }}>\n'
      + '        Zurück\n'
      + '      </button>',
    '      <button onClick={onZurueck}\n'
      + '        style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '          fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "18px 0 0" }}>\n'
      + '        Zurück\n'
      + '      </button>',
  ],
  [
    '  /* Der Aufruf läuft längst — hier wird nur noch sein Ergebnis abgeholt.\n'
      + '     Ein zweiter SP.demos() an dieser Stelle wäre eine zweite Anfrage und\n'
      + '     träfe zudem später ein als die Sequenz, die auf ihn wartet. */\n'
      + '  useEffect(() => { if (!an) demosBereit.then(setDemos, () => setDemos([])); }, [an]);\n\n'
      + '  const rueckFokus = useRef(null);\n'
      + '  const merkeAusloeser = (e) => {\n'
      + '    rueckFokus.current = (e && e.currentTarget) || (typeof document !== "undefined" ? document.activeElement : null);\n'
      + '  };\n'
      + '  const fokusZurueck = (ersatz) => {\n'
      + '    const ziel = rueckFokus.current;\n'
      + '    rueckFokus.current = null;\n'
      + '    setTimeout(() => {\n'
      + '      if (ziel && ziel.isConnected && typeof ziel.focus === "function") { ziel.focus(); return; }\n'
      + '      if (ersatz && typeof document !== "undefined") {\n'
      + '        const k = document.querySelector(ersatz);\n'
      + '        if (k && typeof k.focus === "function") k.focus();\n'
      + '      }\n'
      + '    }, 0);\n'
      + '  };\n'
      + '  useEffect(() => {\n'
      + '    if (an && !verifizieren) return undefined;\n'
      + '    const beiTaste = (e) => {\n'
      + '      if (e.key !== "Escape" || e.defaultPrevented || recht) return;\n'
      + '      const einl = typeof document !== "undefined"\n'
      + '        ? document.querySelector(\'.c15-hintergrund main button[aria-expanded="true"]:not([aria-controls])\')\n'
      + '        : null;\n'
      + '      if (einl) {\n'
      + '        e.preventDefault();\n'
      + '        einl.click();\n'
      + '        if (typeof einl.focus === "function") einl.focus();\n'
      + '        return;\n'
      + '      }\n'
      + '      if (preise) { e.preventDefault(); setPreise(false); fokusZurueck("[data-preise-ausloeser]"); return; }\n'
      + '      if (selbst && !laeuft) { e.preventDefault(); setSelbst(false); fokusZurueck("[data-selbst-ausloeser]"); return; }\n'
      + '      if (mitCode && demos && demos.length > 0 && !laeuft && !verlustSperre) {\n'
      + '        e.preventDefault();\n'
      + '        const warB = betreiber;\n'
      + '        setMitCode(false); setBetreiber(false); setFehler(null);\n'
      + '        fokusZurueck(warB ? "[data-betreiber-ausloeser]" : "[data-code-ausloeser]");\n'
      + '      }\n'
      + '    };\n'
      + '    window.addEventListener("keydown", beiTaste);\n'
      + '    return () => window.removeEventListener("keydown", beiTaste);\n'
      + '  }, [an, verifizieren, recht, preise, selbst, mitCode, demos, laeuft, verlustSperre, betreiber]);\n\n'
      + '  const oeffne = (versprechen) => {\n'
      + '    appVorladen();\n'
      + '    setLaeuft(true); setFehler(null);',
    '  /* Der Aufruf läuft längst — hier wird nur noch sein Ergebnis abgeholt.\n'
      + '     Ein zweiter SP.demos() an dieser Stelle wäre eine zweite Anfrage und\n'
      + '     träfe zudem später ein als die Sequenz, die auf ihn wartet. */\n'
      + '  useEffect(() => { if (!an) demosBereit.then(setDemos, () => setDemos([])); }, [an]);\n\n'
      + '  const oeffne = (versprechen) => {\n'
      + '    setLaeuft(true); setFehler(null);',
  ],
  [
    '  /* Nach dem Einlösen einer Einladung: den Code ins Anmeldefeld übernehmen — angemeldet wird erst mit „Anmelden“. */\n'
      + '  const zurAnmeldung = (neu) => {\n'
      + '    appVorladen();\n'
      + '    setKontoZuerst(false); setMitCode(true); setBetreiber(false); setFehler(null); setCode(String(neu).toUpperCase());',
    '  /* Nach dem Einlösen einer Einladung: den Code ins Anmeldefeld übernehmen — angemeldet wird erst mit „Anmelden“. */\n'
      + '  const zurAnmeldung = (neu) => {\n'
      + '    setKontoZuerst(false); setMitCode(true); setBetreiber(false); setFehler(null); setCode(String(neu).toUpperCase());',
  ],
  [
    '  if (preise) return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <style>{EINSTIEG_STIL}</style>\n'
      + '      <Sprunglink />\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <div style={{ width: "min(760px, 100%)", margin: "0 auto" }}>\n'
      + '        <Markenzeile />\n'
      + '        <Preise onZurueck={() => { setPreise(false); fokusZurueck("[data-preise-ausloeser]"); }}\n'
      + '          onStarten={selbstOffen ? () => { setPreise(false); setSelbst(true); } : null} />\n'
      + '        {fuss}\n'
      + '      </div>\n'
      + '    </div>);\n\n'
      + '  if (selbst) return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <style>{EINSTIEG_STIL}</style>\n'
      + '      <Sprunglink />\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <div style={{ width: "min(680px, 100%)", margin: "0 auto" }}>\n'
      + '        <Markenzeile />\n'
      + '        <SelbstStarten onZurueck={() => { setSelbst(false); fokusZurueck("[data-selbst-ausloeser]"); }}\n'
      + '          onFertig={(code) => { appVorladen(); setSelbst(false); setMitCode(true); setCode(code); }} />\n'
      + '        {fuss}\n'
      + '      </div>\n'
      + '    </div>);',
    '  if (preise) return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <div style={{ width: "min(760px, 100%)", margin: "0 auto" }}>\n'
      + '        <Markenzeile />\n'
      + '        <Preise onZurueck={() => setPreise(false)}\n'
      + '          onStarten={selbstOffen ? () => { setPreise(false); setSelbst(true); } : null} />\n'
      + '        {fuss}\n'
      + '      </div>\n'
      + '    </div>);\n\n'
      + '  if (selbst) return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <div style={{ width: "min(680px, 100%)", margin: "0 auto" }}>\n'
      + '        <Markenzeile />\n'
      + '        <SelbstStarten onZurueck={() => setSelbst(false)}\n'
      + '          onFertig={(code) => { setSelbst(false); setMitCode(true); setCode(code); }} />\n'
      + '        {fuss}\n'
      + '      </div>\n'
      + '    </div>);',
  ],
  [
    '  return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <style>{EINSTIEG_STIL}</style>\n'
      + '      <Sprunglink />\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>\n'
      + '        <div className={schmalEinstieg ? "c15-einstieg-schmal" : undefined}>\n\n'
      + '        <Markenzeile />\n'
      + '        <div id="einstieg-inhalt" tabIndex={-1} />',
    '  return (\n'
      + '    <div className="c15-hintergrund" style={SEITE}>\n'
      + '      <div aria-hidden="true" style={VERLAUF} />\n'
      + '      <main style={{ width: "min(680px, 100%)", margin: "0 auto" }}>\n'
      + '        <div className={schmalEinstieg ? "c15-einstieg-schmal" : undefined}>\n\n'
      + '        <Markenzeile />',
  ],
  [
    '              {selbstOffen ? (<>\n'
      + '              <button onClick={() => setSelbst(true)} data-selbst-ausloeser="" className="v4-knopf-primaer"\n'
      + '                style={{ width: "100%", padding: 14, fontSize: 15.5, fontWeight: 600,\n'
      + '                  borderRadius: "var(--v4-r-pille)", borderStyle: "solid", borderWidth: 1,\n'
      + '                  fontFamily: "inherit", cursor: "pointer" }}>\n'
      + '                Selbst starten</button>\n'
      + '              <div style={{ fontSize: 12, color: C.dim, textAlign: "center", marginTop: 11 }}>\n'
      + '                Kostenlos · {TESTTAGE} Tage Testzeitraum\n'
      + '              </div></>) : (\n'
      + '              <Hinweis F={C}><span data-selbststart-zu="">Der Selbststart ist derzeit nicht verfügbar. Zugang gibt es nur mit Zugangscode.</span></Hinweis>)}\n'
      + '              <button onClick={(e) => { merkeAusloeser(e); setPreise(true); }} data-preise-ausloeser=""\n'
      + '                style={{ display: "flex", alignItems: "center", gap: 6, margin: "14px auto 0", border: "none",\n'
      + '                  background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                  fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>\n'
      + '                Was kostet das? <Icon n="pfeil-rechts" size={15} /></button>\n'
      + '            </div>\n\n'
      + '            <h2 style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>\n'
      + '              Oder erst umsehen</h2>',
    '              {selbstOffen ? (<>\n'
      + '              <button onClick={() => setSelbst(true)} className="v4-knopf-primaer"\n'
      + '                style={{ width: "100%", padding: 14, fontSize: 15.5, fontWeight: 600,\n'
      + '                  borderRadius: "var(--v4-r-pille)", borderStyle: "solid", borderWidth: 1,\n'
      + '                  fontFamily: "inherit", cursor: "pointer" }}>\n'
      + '                Selbst starten</button>\n'
      + '              <div style={{ fontSize: 12, color: C.dim, textAlign: "center", marginTop: 11 }}>\n'
      + '                Kostenlos · {TESTTAGE} Tage Testzeitraum\n'
      + '              </div></>) : (\n'
      + '              <Hinweis F={C}><span data-selbststart-zu="">Der Selbststart ist derzeit nicht verfügbar. Zugang gibt es nur mit Zugangscode.</span></Hinweis>)}\n'
      + '              <button onClick={() => setPreise(true)}\n'
      + '                style={{ display: "flex", alignItems: "center", gap: 6, margin: "14px auto 0", border: "none",\n'
      + '                  background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                  fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>\n'
      + '                Was kostet das? <Icon n="pfeil-rechts" size={15} /></button>\n'
      + '            </div>\n\n'
      + '            <h1 style={{ fontSize: 26, fontWeight: 300, letterSpacing: "-.04em", margin: "0 0 10px" }}>\n'
      + '              Oder erst umsehen</h1>',
  ],
  [
    '            {Object.entries(gruppen).map(([gruppe, liste]) => (\n'
      + '              <div key={gruppe} style={{ marginBottom: 30 }}>\n'
      + '                <h3 style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".10em",\n'
      + '                  textTransform: "uppercase", color: C.dim, margin: "0 0 12px" }}>{gruppe}</h3>\n'
      + '                <div style={{ display: "grid", gap: 10 }}>\n'
      + '                  {liste.map((d) => (\n'
      + '                    <button key={d.id} disabled={laeuft}\n'
      + '                      onClick={() => oeffne(SP.demoOeffnen(d.id, merken))}\n'
      + '                      style={{ display: "flex", alignItems: "center", gap: 16, width: "100%",\n'
      + '                        background: C.flaeche, border: `1px solid ${C.line}`, borderRadius: "var(--v4-r-gross)",\n'
      + '                        padding: "16px 18px", cursor: laeuft ? "default" : "pointer",\n'
      + '                        fontFamily: "inherit", textAlign: "left", color: C.text,\n'
      + '                        opacity: laeuft ? .5 : 1, transition: ruhig() ? "none" : "border-color .14s, background .14s" }}',
    '            {Object.entries(gruppen).map(([gruppe, liste]) => (\n'
      + '              <div key={gruppe} style={{ marginBottom: 30 }}>\n'
      + '                <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".10em",\n'
      + '                  textTransform: "uppercase", color: C.dim, marginBottom: 12 }}>{gruppe}</div>\n'
      + '                <div style={{ display: "grid", gap: 10 }}>\n'
      + '                  {liste.map((d) => (\n'
      + '                    <button key={d.id} disabled={laeuft}\n'
      + '                      onClick={() => oeffne(SP.demoOeffnen(d.id, merken))}\n'
      + '                      style={{ display: "flex", alignItems: "center", gap: 16, width: "100%",\n'
      + '                        background: C.flaeche, border: `1px solid ${C.line}`, borderRadius: "var(--v4-r-gross)",\n'
      + '                        padding: "16px 18px", cursor: laeuft ? "default" : "pointer",\n'
      + '                        fontFamily: "inherit", textAlign: "left", color: C.text,\n'
      + '                        opacity: laeuft ? .5 : 1, transition: "border-color .14s, background .14s" }}',
  ],
  [
    '            <button onClick={(e) => { merkeAusloeser(e); appVorladen(); setMitCode(true); setBetreiber(false); setFehler(null); }} data-code-ausloeser=""\n'
      + '              style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0" }}>\n'
      + '              Ich habe einen Zugangscode\n'
      + '            </button>\n\n'
      + '            {/* Nur bei den Testzugängen: Codefeld und Konto-Anmeldung dienen auch Kunden. Die Bedingung hängt\n'
      + '                allein an der öffentlichen Demoliste, nie an einem eingegebenen Code oder Konto. */}\n'
      + '            <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, marginTop: 24, maxWidth: 520 }}>\n'
      + '              Die Daten sind erfunden — Namen und Dienstpläne sind erzeugt, keine echten Personen.\n'
      + '              Bitte auch keine echten Personaldaten eingeben.\n'
      + '            </p>\n'
      + '          </>) : (<>\n\n'
      + '            {/* W15 P2-1: Bei HTTP 429 auf GET /api/demos nicht stumm ausblenden, sondern Wartezeit erklären. */}\n'
      + '            {!mitCode && !betreiber && ((demos && demos.status === 429) || SP.demosWartezeit()?.status === 429) && (\n'
      + '              <div className="v4-hinweis v4-hinweis-warn" role="status" data-demos-bremse="">\n'
      + '                <span className="v4-hinweis-symbol" aria-hidden="true"><Icon n="warnung" size={18} /></span>\n'
      + '                <span>{(demos && demos.hinweis) || SP.demosWartezeit()?.hinweis}</span>\n'
      + '              </div>)}\n\n'
      + '            {/* ------------------- Anmeldung mit Code ------------------- */}',
    '            <button onClick={() => { setMitCode(true); setBetreiber(false); setFehler(null); }}\n'
      + '              style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "8px 0" }}>\n'
      + '              Ich habe einen Zugangscode\n'
      + '            </button>\n\n'
      + '            {/* Nur bei den Testzugängen: Codefeld und Konto-Anmeldung dienen auch Kunden. Die Bedingung hängt\n'
      + '                allein an der öffentlichen Demoliste, nie an einem eingegebenen Code oder Konto. */}\n'
      + '            <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, marginTop: 24, maxWidth: 520 }}>\n'
      + '              Die Daten sind erfunden — Namen und Dienstpläne sind erzeugt, keine echten Personen.\n'
      + '              Bitte auch keine echten Personaldaten eingeben.\n'
      + '            </p>\n'
      + '          </>) : (<>\n\n'
      + '            {/* ------------------- Anmeldung mit Code ------------------- */}',
  ],
  [
    '                onChange={(e) => { const w = e.target.value.toUpperCase(); setCode(w); if (w.trim()) appVorladen(); }}\n'
      + '                onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && senden()}\n'
      + '                placeholder="XXXX-XXXX-XXXX"\n'
      + '                style={{ width: "100%", padding: "13px 15px", fontSize: 17, borderRadius: "var(--v4-r-mittel)",\n'
      + '                  border: `1px solid ${fehler ? C.danger : C.steuer}`, fontFamily: "inherit",\n'
      + '                  letterSpacing: ".06em", fontVariantNumeric: "tabular-nums", boxSizing: "border-box",\n'
      + '                  color: C.text }} />\n'
      + '              {zfNoetig && <ZweifaktorFeld wert={zfCode} setWert={setZfCode} senden={senden} F={C} />}\n'
      + '              {zfNoetig && !betreiber && (\n'
      + '                <button type="button" onClick={() => { setZfVerwalten(true); if (!verlustSperre) setZfVerlust((n) => n + 1); }}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                    fontSize: 13.5, fontWeight: 600, cursor: "pointer", marginTop: 6, padding: "4px 0", minHeight: 32, display: "block",\n'
      + '                    textAlign: "left" }}>',
    '                onChange={(e) => setCode(e.target.value.toUpperCase())}\n'
      + '                onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229 && senden()}\n'
      + '                placeholder="XXXX-XXXX-XXXX"\n'
      + '                style={{ width: "100%", padding: "13px 15px", fontSize: 17, borderRadius: "var(--v4-r-mittel)",\n'
      + '                  border: `1px solid ${fehler ? C.danger : C.line}`, fontFamily: "inherit",\n'
      + '                  letterSpacing: ".06em", fontVariantNumeric: "tabular-nums", boxSizing: "border-box",\n'
      + '                  color: C.text }} />\n'
      + '              {zfNoetig && <ZweifaktorFeld wert={zfCode} setWert={setZfCode} senden={senden} F={C} />}\n'
      + '              {zfNoetig && !betreiber && (\n'
      + '                <button type="button" onClick={() => { setZfVerwalten(true); if (!verlustSperre) setZfVerlust((n) => n + 1); }}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent, fontFamily: "inherit",\n'
      + '                    fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "10px 0 0", minHeight: 32, display: "block",\n'
      + '                    textAlign: "left" }}>',
  ],
  [
    '              {demos && demos.length > 0 && (\n'
      + '                <button onClick={() => { const warB = betreiber; setMitCode(false); setBetreiber(false); setFehler(null); fokusZurueck(warB ? "[data-betreiber-ausloeser]" : "[data-code-ausloeser]"); }}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent,\n'
      + '                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer",\n'
      + '                    marginTop: 8, padding: "8px 0", display: "block" }}>\n'
      + '                  Zurück zu den Testzugängen</button>)}\n\n'
      + '              {/* SI-P4: zweiter Faktor für den eigenen Zugangscode (Leitung, Planung, Kunde). */}\n'
      + '              {(\n'
      + '                <button onClick={() => setZfVerwalten((v) => !v)} disabled={zfVerwalten && verlustSperre}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent,\n'
      + '                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: zfVerwalten && verlustSperre ? "default" : "pointer",\n'
      + '                    opacity: zfVerwalten && verlustSperre ? 0.55 : 1, marginTop: 8, padding: "8px 0", display: "block", textAlign: "left" }}>',
    '              {demos && demos.length > 0 && (\n'
      + '                <button onClick={() => { setMitCode(false); setFehler(null); }}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent,\n'
      + '                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: "pointer",\n'
      + '                    padding: "16px 0 0", display: "block" }}>\n'
      + '                  Zurück zu den Testzugängen</button>)}\n\n'
      + '              {/* SI-P4: zweiter Faktor für den eigenen Zugangscode (Leitung, Planung, Kunde). */}\n'
      + '              {(\n'
      + '                <button onClick={() => setZfVerwalten((v) => !v)} disabled={zfVerwalten && verlustSperre}\n'
      + '                  style={{ border: "none", background: "transparent", color: C.accent,\n'
      + '                    fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, cursor: zfVerwalten && verlustSperre ? "default" : "pointer",\n'
      + '                    opacity: zfVerwalten && verlustSperre ? 0.55 : 1, padding: "16px 0 0", display: "block", textAlign: "left" }}>',
  ],
  [
    '        {!begruessung && !verifizieren && !betreiber && (\n'
      + '          <div style={{ marginTop: 26 }}>\n'
      + '            <button onClick={() => { setKontoZuerst(false); setMitCode(true); setBetreiber(true); setFehler(null); }}\n'
      + '              style={{ border: "none", background: "transparent", color: C.dim,\n'
      + '                fontFamily: "inherit", fontSize: 12.5, cursor: "pointer", padding: 0 }} data-betreiber-ausloeser="">\n'
      + '              Betreiberkonsole\n'
      + '            </button>\n'
      + '          </div>)}',
    '        {!begruessung && !verifizieren && !betreiber && (\n'
      + '          <div style={{ marginTop: 26 }}>\n'
      + '            <button onClick={() => { setKontoZuerst(false); setMitCode(true); setBetreiber(true); setFehler(null); }}\n'
      + '              style={{ border: "none", background: "transparent", color: C.dim,\n'
      + '                fontFamily: "inherit", fontSize: 12.5, cursor: "pointer", padding: 0 }}>\n'
      + '              Betreiberkonsole\n'
      + '            </button>\n'
      + '          </div>)}',
  ],
  [
    '  const reise = enthuellung || 180;\n'
      + '  return (<>\n'
      + '    <div style={{ opacity: enthuellung ? 1 : 0,\n'
      + '      transition: ruhig() ? "none" : `opacity ${Math.round(reise * 0.45)}ms cubic-bezier(.33,0,.67,1)`\n'
      + '        + ` ${Math.round(reise * 0.15)}ms` }}>{seite}</div>',
    '  const reise = enthuellung || 180;\n'
      + '  return (<>\n'
      + '    <div style={{ opacity: enthuellung ? 1 : 0,\n'
      + '      transition: `opacity ${Math.round(reise * 0.45)}ms cubic-bezier(.33,0,.67,1)`\n'
      + '        + ` ${Math.round(reise * 0.15)}ms` }}>{seite}</div>',
  ],
];
const ohneSurgeW45 = (datei, t) => {
  if (datei !== MAIN) return t;
  return SURGE_W45_MAIN.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("SURGE-W45-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** SURGE-W85 (BE-02 2026-12-24 Preiswahrheit in <Preise />): P0-01 Specialized-Restbetrag nach Inklusivanrechnung,
 *  P0-02 Tarifgrenzen/Standortpauschalen dynamisch aus websitePreise(), P0-03 Individual ab 1.299 € ohne null-Lücken,
 *  P0-04 Standort-Zuschläge mit posten.menge + Corporate-3-Inklusivpakete, W18 P3-03 BE-02-Intelligence (19/39/89 €, +15 €/500 Cr.).
 *  0 Form-/Farbliterale, Inline-Stile (335), Attribute (41) und UEBERGAENGE (2) unverändert. */
const SURGE_W85_MAIN = [
  [
    'import { STANDORT_BAENDER } from "./standorte.js";\nimport { websitePreise } from "../server/lib/preise.mjs";',
    'import { STANDORT_BAENDER } from "./standorte.js";',
  ],
  [
    'const zahlDe = (n) => Number(n).toLocaleString("de-DE");\n'
      + 'const eurGanz = (n) => `${zahlDe(n)} €`;\n'
      + 'const blockKennz = (b) => {\n'
      + '  const st = b && ["geplant", "technisch verfügbar", "freigegeben", "buchbar"].includes(b.stufe)\n'
      + '    && !(b.stufe === "buchbar" && b.alsPreis !== true) ? b.stufe : "geplant";\n'
      + '  return st === "buchbar" ? "" : `${st[0].toUpperCase()}${st.slice(1)} – noch nicht buchbar`;\n'
      + '};\n'
      + 'const inkPlWort = (n) => ({ 1: "ein", 2: "zwei", 3: "drei", 4: "vier" }[n] || String(n));\n'
      + 'const corporateInklusivZusatz = (w) => {\n'
      + '  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];\n'
      + '  const corp = tarife.find((t) => t.id === "corporate" && typeof t.paketeInklusive === "number" && t.paketeInklusive > 0);\n'
      + '  const spec = (w && w.pakete && Array.isArray(w.pakete.liste))\n'
      + '    ? w.pakete.liste.find((p) => p.kategorie === "specialized" && typeof p.anrechnung === "number")\n'
      + '    : null;\n'
      + '  const teile = [];\n'
      + '  if (corp) teile.push(`In ${corp.name} sind ${corp.paketeInklusive} Pakete nach Kundenwahl enthalten.`);\n'
      + '  if (spec) teile.push(`Bei Specialized-Paketen (z. B. Klinik, ${eurGanz(spec.preis)}) werden je Inklusivplatz ${eurGanz(spec.anrechnung)} angerechnet.`);\n'
      + '  return teile.join(" ");\n'
      + '};\n'
      + 'const stufenKarteFuer = (a, w) => {\n'
      + '  const s = a.stufe;\n'
      + '  const ind = w && w.individual && w.individual.id === s.id ? w.individual : null;\n'
      + '  const istIndiv = Boolean(ind || s.id === "individual" || typeof s.planerInklusive !== "number" || typeof s.standorteInklusive !== "number");\n'
      + '  if (!istIndiv) {\n'
      + '    return {\n'
      + '      ...a,\n'
      + '      kontingentText: `${zahlDe(s.planerInklusive)} Planer-Zug${s.planerInklusive === 1 ? "ang" : "änge"}, ${zahlDe(s.standorteInklusive)} Standort${s.standorteInklusive === 1 ? "" : "e"}${typeof s.maxMitarbeiter === "number" ? `, bis ${zahlDe(s.maxMitarbeiter)} aktive MA` : ""} inklusive`,\n'
      + '      stufe: { ...s, grund: zahlDe(s.grund) },\n'
      + '    };\n'
      + '  }\n'
      + '  const schw = (w && w.individuellAb) || {};\n'
      + '  const abTeile = [];\n'
      + '  if (typeof schw.aktiveMitarbeiter === "number") abTeile.push(`${zahlDe(schw.aktiveMitarbeiter)} aktiven MA`);\n'
      + '  if (typeof schw.standorte === "number") abTeile.push(`${zahlDe(schw.standorte)} Standorten`);\n'
      + '  if (typeof schw.planer === "number") abTeile.push(`${zahlDe(schw.planer)} Planern`);\n'
      + '  const grundPraefix = !ind || ind.abPreis !== false ? "ab " : "";\n'
      + '  return {\n'
      + '    ...a,\n'
      + '    kontingentText: `Preis auf Anfrage${abTeile.length ? ` · ab ${abTeile.length > 1 ? `${abTeile.slice(0, -1).join(", ")} oder ${abTeile[abTeile.length - 1]}` : abTeile[0]}` : ""}`,\n'
      + '    stufe: {\n'
      + '      ...s,\n'
      + '      grund: `${grundPraefix}${zahlDe(s.grund)}`,\n'
      + '      leistungen: Array.isArray(s.leistungen) && s.leistungen.length > 0\n'
      + '        ? s.leistungen\n'
      + '        : ["Alles aus Corporate", "Planer-Zugänge, Standorte und Branchenpakete nach Einzelangebot", "Individuelle Vereinbarung auf Anfrage"],\n'
      + '    },\n'
      + '  };\n'
      + '};\n'
      + 'const standortTarifgrenzenText = (w) => {\n'
      + '  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];\n'
      + '  const stufenSatz = tarife.map((t) => {\n'
      + '    const teile = [`${zahlDe(t.standorteInklusive)} Standort${t.standorteInklusive === 1 ? "" : "e"}`,\n'
      + '      `${zahlDe(t.planerInklusive)} Planer-Zug${t.planerInklusive === 1 ? "ang" : "änge"}`];\n'
      + '    if (typeof t.paketeInklusive === "number" && t.paketeInklusive > 0) {\n'
      + '      teile.push(`${zahlDe(t.paketeInklusive)} Inklusivpaket${t.paketeInklusive === 1 ? "" : "e"}`);\n'
      + '    }\n'
      + '    return `${t.name} bis ${zahlDe(t.maxMitarbeiter)} aktive Beschäftigte (${teile.join(", ")})`;\n'
      + '  }).join(", ");\n'
      + '  const zusatz = [];\n'
      + '  if (w && w.zusatzStandort && typeof w.zusatzStandort.preis === "number") {\n'
      + '    zusatz.push(`zusätzlicher Standort über dem Kontingent +${eurGanz(w.zusatzStandort.preis)}`);\n'
      + '  }\n'
      + '  if (w && w.zusatzPlaner && typeof w.zusatzPlaner.preis === "number") {\n'
      + '    zusatz.push(`zusätzlicher Planer-Zugang +${eurGanz(w.zusatzPlaner.preis)}`);\n'
      + '  }\n'
      + '  if (w && w.zusatzBetriebsleiter && typeof w.zusatzBetriebsleiter.preis === "number") {\n'
      + '    zusatz.push(`weiterer aktiver Betriebsleiter ab dem zweiten +${eurGanz(w.zusatzBetriebsleiter.preis)} (der erste ist inklusive)`);\n'
      + '  }\n'
      + '  const schw = (w && w.individuellAb) || {};\n'
      + '  const ab = [];\n'
      + '  if (typeof schw.aktiveMitarbeiter === "number") ab.push(`${zahlDe(schw.aktiveMitarbeiter)} aktiven Beschäftigten`);\n'
      + '  if (typeof schw.standorte === "number") ab.push(`${zahlDe(schw.standorte)} Standorten`);\n'
      + '  if (typeof schw.planer === "number") ab.push(`${zahlDe(schw.planer)} gezählten Planern`);\n'
      + '  const abSatz = ab.length > 1 ? `${ab.slice(0, -1).join(", ")} oder ${ab[ab.length - 1]}` : (ab[0] || "");\n'
      + '  const ind = (w && w.individual) || { name: "Individual", grund: 1299, abPreis: true };\n'
      + '  const indPreis = `${ind.abPreis !== false ? "ab " : ""}${eurGanz(ind.grund)} / Monat, Preis auf Anfrage`;\n'
      + '  return `${stufenSatz}.${zusatz.length ? ` Zuschläge: ${zusatz.join(", ")}.` : ""}${abSatz ? ` Ab ${abSatz} gilt ${ind.name} (${indPreis}).` : ""}`;\n'
      + '};\n'
      + 'const werGeplantWirdText = (w) => {\n'
      + '  const tarife = (w && w.tarife && Array.isArray(w.tarife.liste)) ? w.tarife.liste : [];\n'
      + '  const grenzen = tarife.map((t) => `${t.name} bis ${zahlDe(t.maxMitarbeiter)} MA`).join(", ");\n'
      + '  const schw = (w && w.individuellAb) || {};\n'
      + '  const ind = (w && w.individual) || { name: "Individual", grund: 1299, abPreis: true };\n'
      + '  const indZusatz = typeof schw.aktiveMitarbeiter === "number"\n'
      + '    ? `; ab ${zahlDe(schw.aktiveMitarbeiter)} MA ${ind.name} (${ind.abPreis !== false ? "ab " : ""}${eurGanz(ind.grund)})`\n'
      + '    : "";\n'
      + '  return `SUB-Planer mit eigenem Planungsrecht zählen mit; Beschäftigte und Betriebsrat ohne Planungsrecht gehen nicht als Planer-Zugang in den Preis ein. Die Gesamtzahl aktiver Beschäftigter bestimmt den passenden Standardtarif (${grenzen}${indZusatz}).`;\n'
      + '};\n'
      + 'const intelligenceUebersichtText = (w) => {\n'
      + '  const liste = (w && w.intelligence && Array.isArray(w.intelligence.liste)) ? w.intelligence.liste : [];\n'
      + '  if (!liste.length) return "";\n'
      + '  const stufenText = liste.map((i) => {\n'
      + '    const cr = typeof i.credits === "number" ? i.credits : i.einheiten;\n'
      + '    const pr = `${i.abPreis ? "ab " : ""}${eurGanz(i.preis)} / Monat`;\n'
      + '    return `${i.name}: ${pr}${typeof cr === "number" ? ` (${zahlDe(cr)} Credits)` : ""}`;\n'
      + '  }).join(" · ");\n'
      + '  const zusatz = w && w.creditZusatzpaket && typeof w.creditZusatzpaket.preis === "number"\n'
      + '    ? `Zusatzpaket: ${eurGanz(w.creditZusatzpaket.preis)} je ${zahlDe(w.creditZusatzpaket.credits ?? w.creditZusatzpaket.einheiten)} Credits`\n'
      + '    : "";\n'
      + '  const nachListe = (w && w.creditNachbuchungen && Array.isArray(w.creditNachbuchungen.liste) && w.creditNachbuchungen.liste.length)\n'
      + '    ? w.creditNachbuchungen.liste\n'
      + '    : [];\n'
      + '  const nachText = nachListe.map((n) => `${eurGanz(n.preis)} je ${zahlDe(n.credits ?? n.einheiten)} Credits`).join(", ");\n'
      + '  const kennz = blockKennz(w && w.intelligence);\n'
      + '  return `${stufenText}.${zusatz ? ` ${zusatz}.` : ""}${nachText ? ` Einmal-Nachbuchung bei Bedarf (netto): ${nachText}.` : ""}${kennz ? ` ${kennz}.` : ""}`;\n'
      + '};\n\n'
      + '/** Kennzeichnung am Betrag (W14 M-2): „<Stufe> – noch nicht buchbar“ aus FREIGABE_STAND, wie auf der Website. */',
    '/** Kennzeichnung am Betrag (W14 M-2): „<Stufe> – noch nicht buchbar“ aus FREIGABE_STAND, wie auf der Website. */',
  ],
  [
    '  const W = websitePreise();\n'
      + '  const buchbarePakete = buchbareAuswahl(pakete);\n'
      + '  const hatKlinikAuswahl = buchbarePakete.includes("klinik");\n'
      + '  const eigenstaendigePakete = paketeAngebot().filter(\n'
      + '    (p) => p.buchbar && buchbarePakete.includes(p.id) && !(hatKlinikAuswahl && p.id === "pflege"),\n'
      + '  );\n'
      + '  const aktuelleStufe = passendeStufe(planer, standorte);\n'
      + '  const maxInklSlots = typeof aktuelleStufe.paketeFrei === "number" && aktuelleStufe.paketeFrei > 0 ? aktuelleStufe.paketeFrei : 0;\n'
      + '  const wahlInklAktiv = maxInklSlots > 0\n'
      + '    ? inklusivPakete.filter((id, idx) => eigenstaendigePakete.some((p) => p.id === id) && inklusivPakete.indexOf(id) === idx).slice(0, maxInklSlots)\n'
      + '    : [];\n'
      + '  const alle = STUFEN.map((s) => s.id === aktuelleStufe.id && maxInklSlots > 0 && wahlInklAktiv.length\n'
      + '    ? preisFuer(s, planer, standorte, buchbarePakete, undefined, undefined, false, wahlInklAktiv)\n'
      + '    : preisFuer(s, planer, standorte, buchbareAuswahl(pakete)));\n'
      + '  const passend = alle.find((a) => a.stufe.id === aktuelleStufe.id) || alle[alle.length - 1];\n'
      + '  const istIndivPassend = passend.stufe.id === "individual"\n'
      + '    || typeof passend.stufe.planerInklusive !== "number"\n'
      + '    || typeof passend.stufe.standorteInklusive !== "number";\n'
      + '  const zusatzStandorte = passend.zuschlaege.posten.reduce(\n'
      + '    (sum, posten) => sum + (typeof posten.menge === "number" ? posten.menge : 1),\n'
      + '    0,\n'
      + '  );\n'
      + '  const zahlendePakete = passend.pakete.zahlend.map((p) => (\n'
      + '    p.angerechnet ? { ...p, listenpreis: p.aufpreis, aufpreis: p.restbetrag } : p\n'
      + '  ));\n'
      + '  const stufenKarten = alle.map((a) => stufenKarteFuer(a, W));\n'
      + '  const specAnrechnung = ((W.pakete && W.pakete.liste) || [])\n'
      + '    .find((p) => p.kategorie === "specialized" && typeof p.anrechnung === "number")?.anrechnung ?? null;\n'
      + '  const S = K.summeFuer([...passend.pakete.zahlend, ...passend.pakete.frei].map((p) => p.id));',
    '  const buchbarePakete = buchbareAuswahl(pakete);\n'
      + '  const hatKlinikAuswahl = buchbarePakete.includes("klinik");\n'
      + '  const eigenstaendigePakete = paketeAngebot().filter(\n'
      + '    (p) => p.buchbar && buchbarePakete.includes(p.id) && !(hatKlinikAuswahl && p.id === "pflege"),\n'
      + '  );\n'
      + '  const aktuelleStufe = passendeStufe(planer, standorte);\n'
      + '  const maxInklSlots = aktuelleStufe.id === "enterprise" ? (aktuelleStufe.paketeFrei || 0) : 0;\n'
      + '  const wahlInklAktiv = maxInklSlots > 0\n'
      + '    ? inklusivPakete.filter((id, idx) => eigenstaendigePakete.some((p) => p.id === id) && inklusivPakete.indexOf(id) === idx).slice(0, maxInklSlots)\n'
      + '    : [];\n'
      + '  const alle = STUFEN.map((s) => s.id === "enterprise" && wahlInklAktiv.length\n'
      + '    ? preisFuer(s, planer, standorte, buchbarePakete, undefined, undefined, false, wahlInklAktiv)\n'
      + '    : preisFuer(s, planer, standorte, buchbareAuswahl(pakete)));\n'
      + '  const passend = alle.find((a) => a.stufe.id === aktuelleStufe.id) || alle[alle.length - 1];\n'
      + '  const S = K.summeFuer([...passend.pakete.zahlend, ...passend.pakete.frei].map((p) => p.id));',
  ],
  [
    '      <p style={{ fontSize: 15.5, color: C.dim, lineHeight: 1.6, margin: "0 0 8px",\n'
      + '        maxWidth: 560 }}>\n'
      + '        Klare Standardtarife mit festen Inklusivkontingenten für Standorte und Planer-Zugänge. <b style={{ color: C.text }}>Der Tarif richtet sich nach\n'
      + '        aktiven Beschäftigten und Planer-Zugängen</b> — der erste Betriebsleiter ist zusätzlich inklusive.\n'
      + '      </p>',
    '      <p style={{ fontSize: 15.5, color: C.dim, lineHeight: 1.6, margin: "0 0 8px",\n'
      + '        maxWidth: 560 }}>\n'
      + '        Klare Standardtarife ohne zusätzliche Standortpauschalen. <b style={{ color: C.text }}>Der Tarif richtet sich nach\n'
      + '        Standorten, aktiven Beschäftigten und Planer-Zugängen</b> — der erste Betriebsleiter ist zusätzlich inklusive.\n'
      + '      </p>',
  ],
  [
    '            hinweis={gleichGross\n'
      + '              ? `Die Gesamtzahl aktiver Beschäftigter bestimmt den Standardtarif; Standorte über dem Tarifkontingent werden mit +${eurGanz(W.zusatzStandort.preis)} berechnet.`\n'
      + '              : "Die Standorte unten sind unterschiedlich groß; der Ring zeigt den größten. Wer ihn bewegt, setzt alle auf dieselbe Größe."} />',
    '            hinweis={gleichGross\n'
      + '              ? "Aktive Beschäftigte und Standortgrenzen bestimmen den Standardtarif; innerhalb eines Standardtarifs fällt keine zusätzliche Standortpauschale an."\n'
      + '              : "Die Standorte unten sind unterschiedlich groß; der Ring zeigt den größten. Wer ihn bewegt, setzt alle auf dieselbe Größe."} />',
  ],
  [
    '          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, marginTop: 10 }}>\n'
      + '            Je Betrieb, nicht je Standort und nicht je Kopf. {branchenpaketeHinweis()}{corporateInklusivZusatz(W) ? ` ${corporateInklusivZusatz(W)}` : ""}\n'
      + '          </div>\n'
      + '          {maxInklSlots > 0 && eigenstaendigePakete.length > maxInklSlots && (\n'
      + '            <div>\n'
      + '              <div className="v4-feld-label">Inklusivpakete in {passend.stufe.name} ({maxInklSlots} Plätze nach Wahl)</div>\n'
      + '              {Array.from({ length: maxInklSlots }, (_, idx) => (\n'
      + '                <label key={idx} className="v4-feld">\n'
      + '                  <span className="v4-feld-label">{idx + 1}. Inklusivpaket</span>\n'
      + '                  <select\n'
      + '                    className="v4-feld-eingabe"\n'
      + '                    value={wahlInklAktiv[idx] || ""}\n'
      + '                    onChange={(e) => setzeInklusivSlot(idx, e.target.value)}\n'
      + '                  >\n'
      + '                    <option value="">Automatisch (teuerstes Paket)</option>\n'
      + '                    {eigenstaendigePakete.map((p) => (\n'
      + '                      <option\n'
      + '                        key={p.id}\n'
      + '                        value={p.id}\n'
      + '                        disabled={wahlInklAktiv.some((g, j) => j !== idx && g === p.id)}\n'
      + '                      >\n'
      + '                        {p.name} ({paketBetragText(p.aufpreis, K.paket(p.id))})\n'
      + '                      </option>\n'
      + '                    ))}\n'
      + '                  </select>\n'
      + '                </label>\n'
      + '              ))}\n'
      + '              <div className="v4-feld-hinweis">\n'
      + '                Ohne Auswahl werden automatisch die {inkPlWort(maxInklSlots)} teuersten eigenständigen Branchenpakete angerechnet{typeof specAnrechnung === "number" ? ` (Specialized mit ${eur(specAnrechnung)} Anrechnung je Platz)` : ""}.\n'
      + '              </div>\n'
      + '            </div>\n'
      + '          )}',
    '          <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, marginTop: 10 }}>\n'
      + '            Je Betrieb, nicht je Standort und nicht je Kopf. {branchenpaketeHinweis()}\n'
      + '          </div>\n'
      + '          {passend.stufe.id === "enterprise" && eigenstaendigePakete.length > (passend.stufe.paketeFrei || 0) && (\n'
      + '            <div>\n'
      + '              <div className="v4-feld-label">Inklusivpakete in {passend.stufe.name} ({passend.stufe.paketeFrei} Plätze nach Wahl)</div>\n'
      + '              {Array.from({ length: passend.stufe.paketeFrei || 0 }, (_, idx) => (\n'
      + '                <label key={idx} className="v4-feld">\n'
      + '                  <span className="v4-feld-label">{idx + 1}. Inklusivpaket</span>\n'
      + '                  <select\n'
      + '                    className="v4-feld-eingabe"\n'
      + '                    value={wahlInklAktiv[idx] || ""}\n'
      + '                    onChange={(e) => setzeInklusivSlot(idx, e.target.value)}\n'
      + '                  >\n'
      + '                    <option value="">Automatisch (teuerstes Paket)</option>\n'
      + '                    {eigenstaendigePakete.map((p) => (\n'
      + '                      <option\n'
      + '                        key={p.id}\n'
      + '                        value={p.id}\n'
      + '                        disabled={wahlInklAktiv.some((g, j) => j !== idx && g === p.id)}\n'
      + '                      >\n'
      + '                        {p.name} ({paketBetragText(p.aufpreis, K.paket(p.id))})\n'
      + '                      </option>\n'
      + '                    ))}\n'
      + '                  </select>\n'
      + '                </label>\n'
      + '              ))}\n'
      + '              <div className="v4-feld-hinweis">\n'
      + '                Ohne Auswahl werden automatisch die zwei teuersten eigenständigen Branchenpakete angerechnet.\n'
      + '              </div>\n'
      + '            </div>\n'
      + '          )}',
  ],
  [
    '            <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '              <span style={{ color: C.dim }}>Grundgebühr {passend.stufe.name}{istIndivPassend ? " (auf Anfrage)" : ""}</span>\n'
      + '              <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                {istIndivPassend ? "ab " : ""}{eur(passend.stufe.grund)}<Kennz t={K.tarife} /></span>\n'
      + '            </div>\n'
      + '            {!istIndivPassend && passend.zusatzPlaner > 0 && (\n'
      + '              <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>\n'
      + '                  {passend.zusatzPlaner} zusätzliche{passend.zusatzPlaner === 1 ? "r" : ""} Planer</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(passend.summePlaner)}<Kennz t={K.zusatzPlaner} /></span>\n'
      + '              </div>)}\n'
      + '            {!istIndivPassend && zusatzStandorte > 0 && (\n'
      + '              <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>\n'
      + '                  {zusatzStandorte} Standort{zusatzStandorte === 1 ? "" : "e"} über dem Kontingent</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(passend.zuschlaege.summe)}<Kennz t={K.standortStaffel} /></span>\n'
      + '              </div>)}\n'
      + '            {zahlendePakete.map((p) => (\n'
      + '              <div key={p.id} style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>\n'
      + '                  Branchenpaket {p.name}{p.angerechnet ? ` (${eur(p.listenpreis)} abzgl. ${eur(p.anrechnung)} Inklusivanrechnung)` : ""}</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(p.aufpreis)}<Kennz t={K.paket(p.id)} /></span>\n'
      + '              </div>))}',
    '            <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '              <span style={{ color: C.dim }}>Grundgebühr {passend.stufe.name}</span>\n'
      + '              <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                {eur(passend.stufe.grund)}<Kennz t={K.tarife} /></span>\n'
      + '            </div>\n'
      + '            {passend.zusatzPlaner > 0 && (\n'
      + '              <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>\n'
      + '                  {passend.zusatzPlaner} zusätzliche{passend.zusatzPlaner === 1 ? "r" : ""} Planer</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(passend.summePlaner)}<Kennz t={K.zusatzPlaner} /></span>\n'
      + '              </div>)}\n'
      + '            {passend.zuschlaege.posten.length > 0 && (\n'
      + '              <div style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>\n'
      + '                  {passend.zuschlaege.posten.length} Standort{passend.zuschlaege.posten.length === 1 ? "" : "e"} über dem Kontingent</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(passend.zuschlaege.summe)}<Kennz t={K.standortStaffel} /></span>\n'
      + '              </div>)}\n'
      + '            {passend.pakete.zahlend.map((p) => (\n'
      + '              <div key={p.id} style={{ display: "flex", justifyContent: "space-between" }}>\n'
      + '                <span style={{ color: C.dim }}>Branchenpaket {p.name}</span>\n'
      + '                <span style={{ fontVariantNumeric: "tabular-nums" }}>\n'
      + '                  {eur(p.aufpreis)}<Kennz t={K.paket(p.id)} /></span>\n'
      + '              </div>))}',
  ],
  [
    '          <div style={{ marginTop: 14, fontSize: 13, color: C.dim, lineHeight: 1.5 }}>\n'
      + '            {istIndivPassend\n'
      + '              ? `${passend.stufe.name} (ab ${eurGanz(passend.stufe.grund)} / Monat, Preis auf Anfrage): Planer-Zugänge, Standorte und Branchenpakete werden individuell vereinbart.`\n'
      + '              : `${passend.stufe.name} enthält ${passend.stufe.planerInklusive} Planer-Zug${passend.stufe.planerInklusive === 1 ? "ang" : "änge"} und ${passend.stufe.standorteInklusive} Standort${passend.stufe.standorteInklusive === 1 ? "" : "e"}${typeof passend.stufe.paketeFrei === "number" && passend.stufe.paketeFrei > 0 ? ` sowie ${passend.stufe.paketeFrei} Branchenpaket${passend.stufe.paketeFrei === 1 ? "" : "e"} nach Wahl` : ""}${passend.stufe.maxMitarbeiter ? ` (bis ${zahlDe(passend.stufe.maxMitarbeiter)} aktive Beschäftigte)` : ""}. Jeder weitere Standort über dem Kontingent wird mit +${eurGanz(W.zusatzStandort.preis)}, jeder weitere Planer-Zugang mit +${eurGanz(W.zusatzPlaner.preis)} berechnet.`}\n'
      + '          </div>\n'
      + '        </div>\n'
      + '      </div>\n\n'
      + '      {/* ------------------------- Die Stufen -------------------------- */}\n'
      + '      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",\n'
      + '        gap: 16, marginBottom: 36 }}>\n'
      + '        {stufenKarten.map((a) => {\n'
      + '          const an = a.stufe.id === passend.stufe.id;\n'
      + '          return (\n'
      + '            <div key={a.stufe.id} style={{ padding: 24, borderRadius: "var(--v4-r-gross)",\n'
      + '              border: `1px solid ${an ? C.accent : C.line}`,\n'
      + '              background: an ? C.accentLight : C.flaeche }}>\n'
      + '              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",\n'
      + '                textTransform: "uppercase", color: an ? C.accent : C.dim,\n'
      + '                marginBottom: 12 }}>{a.stufe.name}</div>\n'
      + '              <Zahl wert={a.stufe.grund + " €"} einheit="/ Monat" /><Kennz t={K.tarife} />\n'
      + '              <div style={{ fontSize: 13, color: C.dim, marginTop: 8, marginBottom: 18 }}>\n'
      + '                {a.kontingentText}\n'
      + '              </div>',
    '          <div style={{ marginTop: 14, fontSize: 13, color: C.dim, lineHeight: 1.5 }}>\n'
      + '            {passend.stufe.name} enthält {passend.stufe.planerInklusive} Planer-Zug{passend.stufe.planerInklusive === 1 ? "ang" : "änge"}\n'
      + '            {" "}und {passend.stufe.standorteInklusive} Standort{passend.stufe.standorteInklusive === 1 ? "" : "e"}\n'
      + '            {passend.stufe.maxMitarbeiter ? ` (bis ${passend.stufe.maxMitarbeiter} aktive Beschäftigte${passend.stufe.maxMitarbeiterProStandort ? `, bei 2 Standorten max. ${passend.stufe.maxMitarbeiterProStandort} je Standort` : ""})` : ""}.\n'
      + '            {" "}Innerhalb der Standardtarife fallen keine zusätzlichen Standortpauschalen an.\n'
      + '          </div>\n'
      + '        </div>\n'
      + '      </div>\n\n'
      + '      {/* ------------------------- Die Stufen -------------------------- */}\n'
      + '      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))",\n'
      + '        gap: 16, marginBottom: 36 }}>\n'
      + '        {alle.map((a) => {\n'
      + '          const an = a.stufe.id === passend.stufe.id;\n'
      + '          return (\n'
      + '            <div key={a.stufe.id} style={{ padding: 24, borderRadius: "var(--v4-r-gross)",\n'
      + '              border: `1px solid ${an ? C.accent : C.line}`,\n'
      + '              background: an ? C.accentLight : C.flaeche }}>\n'
      + '              <div style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: ".09em",\n'
      + '                textTransform: "uppercase", color: an ? C.accent : C.dim,\n'
      + '                marginBottom: 12 }}>{a.stufe.name}</div>\n'
      + '              <Zahl wert={a.stufe.grund + " €"} einheit="/ Monat" /><Kennz t={K.tarife} />\n'
      + '              <div style={{ fontSize: 13, color: C.dim, marginTop: 8, marginBottom: 18 }}>\n'
      + '                {a.stufe.planerInklusive} Planer-Zug{a.stufe.planerInklusive === 1 ? "ang" : "änge"},\n'
      + '                {" "}{a.stufe.standorteInklusive} Standort{a.stufe.standorteInklusive === 1 ? "" : "e"}\n'
      + '                {a.stufe.maxMitarbeiter ? `, bis ${a.stufe.maxMitarbeiter} aktive MA` : ""}\n'
      + '                {" "}inklusive\n'
      + '              </div>',
  ],
  [
    '        ) : (\n'
      + '          <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>\n'
      + '            {standortTarifgrenzenText(W)}\n'
      + '          </div>\n'
      + '        )}\n'
      + '      </div>\n\n'
      + '      {/* ------------------------ Was dazukommt ------------------------ */}\n'
      + '      <div style={{ display: "grid", gap: 16, marginBottom: 36 }}>\n'
      + '        {[["Betriebsrat",\n'
      + '          "Ein lesender Zugang für die Mitbestimmung ist vorgesehen; er geht nicht in den Preis dieses Rechners ein."],\n'
      + '          ["Wer geplant wird",\n'
      + '            werGeplantWirdText(W)],\n'
      + '          ...(intelligenceUebersichtText(W) ? [["Intelligence (freiwillig)", intelligenceUebersichtText(W)]] : []),\n'
      + '          ["Export in offenen Formaten",',
    '        ) : (\n'
      + '          <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6 }}>\n'
      + '            Innerhalb der Standardtarife fallen keine zusätzlichen Standortpauschalen an:\n'
      + '            Basis bis 1 Standort / 100 aktive Beschäftigte, Business bis 2 Standorte (1 Standort: bis 200 MA; 2 Standorte: höchstens 100 MA je Standort),\n'
      + '            Enterprise bis 4 Standorte / 500 aktive Beschäftigte gesamt. Ab 501 aktiven Beschäftigten, 5 Standorten oder 16 gezählten Planern erstellen wir ein individuelles Angebot.\n'
      + '          </div>\n'
      + '        )}\n'
      + '      </div>\n\n'
      + '      {/* ------------------------ Was dazukommt ------------------------ */}\n'
      + '      <div style={{ display: "grid", gap: 16, marginBottom: 36 }}>\n'
      + '        {[["Betriebsrat",\n'
      + '          "Ein lesender Zugang für die Mitbestimmung ist vorgesehen; er geht nicht in den Preis dieses Rechners ein."],\n'
      + '          ["Wer geplant wird",\n'
      + '            "SUB-Planer mit eigenem Planungsrecht zählen mit; Beschäftigte und Betriebsrat ohne Planungsrecht gehen nicht in den Preis ein. Aktive Beschäftigte bestimmen zusammen mit der Standortzahl den passenden Standardtarif (Basis bis 100 MA, Business bis 200 MA / max. 100 je Standort bei 2 Standorten, Enterprise bis 500 MA)."],\n'
      + '          ["Export in offenen Formaten",',
  ],
];
const ohneSurgeW85 = (datei, t) => {
  if (datei !== MAIN) return t;
  return SURGE_W85_MAIN.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("SURGE-W85-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

/** Heutiger Quelltext einer Datei mit den alten Werten der Tabellen zurückgesetzt. Der Hinweis der Rollenwahl
 *  (anmeldung.jsx, vorher "0 8px 8px 0") trägt die Stufe in den zwei Langformen der rechten Ecken: Die Kurzform
 *  "0 var(…) var(…) 0" begänne nicht mit var( und zählte im Inventar weiter als Literal (RE_FORM_LITERAL). */
const B09_MAILBEST_NEU =
  '  const laeuftRef = useRef(false);\n'
  + '  const prevEmailRef = useRef(email);\n\n'
  + '  /* Neu lesen, wenn sich die Adresse ändert (eine neue Adresse ist unbestätigt).\n'
  + '     Nach einem Macrotask auf den Abschluss eines ausstehenden oder laufenden Autosaves\n'
  + '     warten, damit App-Effekte (SP.schreib mit WARTE = 1200 ms) zuerst laufen und der\n'
  + '     abgefragte Serverstand zur angezeigten Adresse passt. */\n'
  + '  useEffect(() => {\n'
  + '    let aktiv = true;\n'
  + '    const geaendert = prevEmailRef.current !== email;\n'
  + '    prevEmailRef.current = email;\n'
  + '    if (geaendert) {\n'
  + '      setStand((s) => (s ? { ...s, adresse: false, bestaetigt: false, ausstehend: false } : null));\n'
  + '      setCode("");\n'
  + '      setMeldung("");\n'
  + '      setIstFehler(false);\n'
  + '    }\n'
  + '    const t = setTimeout(() => {\n'
  + '      Promise.resolve(SP.speicherFertig())\n'
  + '        .then(() => {\n'
  + '          if (!aktiv) return undefined;\n'
  + '          if (geaendert && (SP.ausstehend() || SP.schreibenAusstehend())) return undefined;\n'
  + '          return SP.mailBestaetigungStand();\n'
  + '        })\n'
  + '        .then((s) => { if (aktiv && s !== undefined) setStand(s); })\n'
  + '        .catch(() => { /* Netzwerk-/Lesefehler ignorieren; keine unbehandelte Ablehnung. */ });\n'
  + '    }, 0);';
const B09_MAILBEST_ALT =
  '  const laeuftRef = useRef(false);\n\n'
  + '  /* Neu lesen, wenn sich die Adresse ändert (eine neue Adresse ist unbestätigt). */\n'
  + '  useEffect(() => {\n'
  + '    let aktiv = true;\n'
  + '    const t = setTimeout(() => { SP.mailBestaetigungStand().then((s) => { if (aktiv) setStand(s); }); }, 800);';
const S15_MAILBEST_QUOTE_NEU =
  'if (r.ok) { setCode(""); setIstFehler(false); setMeldung(""); setStand((s) => (s ? { ...s, bestaetigt: true, ausstehend: false, ...(s.quote && s.quote.unbestaetigt > 0 ? { quote: { ...s.quote, unbestaetigt: s.quote.unbestaetigt - 1 } } : {}) } : s)); }';
const S15_MAILBEST_QUOTE_ALT =
  'if (r.ok) { setCode(""); setIstFehler(false); setMeldung(""); setStand((s) => (s ? { ...s, bestaetigt: true, ausstehend: false } : s)); }';
const ohneB09MailBestaetigung = (datei, t) => {
  if (datei !== "src/ansichten/mailbestaetigung.jsx") return t;
  if (t.split(B09_MAILBEST_NEU).length !== 2) throw new Error("W-B09-Nachtrag in mailbestaetigung.jsx nicht genau einmal");
  let aus = t.replace(B09_MAILBEST_NEU, () => B09_MAILBEST_ALT);
  if (aus.split(S15_MAILBEST_QUOTE_NEU).length !== 2) throw new Error("S15-Nachtrag in mailbestaetigung.jsx nicht genau einmal");
  aus = aus.replace(S15_MAILBEST_QUOTE_NEU, () => S15_MAILBEST_QUOTE_ALT);
  return aus;
};

import { ohneW12MobileA11y } from "./w12-mobile-a11y-nachtrag.mjs";
const RE_STUFE = /borderTopRightRadius: "var\(--v4-r-([a-z]+)\)", borderBottomRightRadius: "var\(--v4-r-([a-z]+)\)"|borderRadius: "([^"]*var\(--v4-r-[a-z]+\)[^"]*)"/g;
const ohneD02Ladefehler = (datei, text) => {
  if (datei !== "src/ansichten/ladefehler.jsx") return text;
  const neu = [
    '  const rohText = typeof ladefehler === "string" ? ladefehler : "";',
    '  const istNetzFehler = /^(failed to fetch|load failed|networkerror|network request failed)\\b/i.test(rohText.trim());',
    '  const f = typeof ladefehler === "string"',
    '    ? {',
    '      titel: istNetzFehler ? "Keine Verbindung zum Server" : "Die Daten lassen sich nicht laden",',
    '      text: istNetzFehler',
    '        ? "Offline oder Server nicht erreichbar. Bitte Verbindung prüfen und erneut laden."',
    '        : ladefehler,',
    '      neuladen: true,',
    '    }',
    '    : ladefehler;',
  ].join("\n");
  const alt = '  const f = typeof ladefehler === "string"\n    ? { titel: "Die Daten lassen sich nicht laden", text: ladefehler, neuladen: true }\n    : ladefehler;';
  return text.split(neu).length === 2 ? text.replace(neu, alt) : text;
};
/* W21-03 (W19-09 Defekt #2, iOS-Safari-Auto-Zoom): Standort-Zahlenfeld in Preise ohne überschreibendes Inline-fontSize: 14;
   Desktop erhält 14px und (pointer: coarse) / (max-width: 1024px) 16px über EINSTIEG_STIL. Keine neuen Inline-Stile, Attribute oder Literale. */
const W21_UI_320PX_MAIN = [
  [
    '.c16-fuss-wrap{max-width:430px;margin:0 auto;}\nhtml[data-v4-aktiv] .c15-hintergrund input.v4-feld-eingabe[type="number"]{font-size:14px;}\n@media (max-width: 480px){',
    '.c16-fuss-wrap{max-width:430px;margin:0 auto;}\n@media (max-width: 480px){',
  ],
  [
    '  html[data-v4-aktiv] .c15-hintergrund [data-einwilligung] > div:first-child{min-height:var(--v4-ziel);box-sizing:border-box;}\n  html[data-v4-aktiv] .c15-hintergrund input.v4-feld-eingabe:not([type="checkbox"]):not([type="radio"]){font-size:16px;}\n  html[data-v4-aktiv] nav[aria-label="Rechtliche Hinweise"]{align-items:center;}',
    '  html[data-v4-aktiv] .c15-hintergrund [data-einwilligung] > div:first-child{min-height:var(--v4-ziel);box-sizing:border-box;}\n  html[data-v4-aktiv] nav[aria-label="Rechtliche Hinweise"]{align-items:center;}',
  ],
  [
    '                  style={{ width: 76, padding: "8px 10px", borderRadius: "var(--v4-r-klein)",\n                    border: `1px solid ${C.steuer}`, fontFamily: "inherit" }} />',
    '                  style={{ width: 76, padding: "8px 10px", borderRadius: "var(--v4-r-klein)",\n                    border: `1px solid ${C.steuer}`, fontFamily: "inherit", fontSize: 14 }} />',
  ],
];
const ohneW21Ui320px = (datei, t) => {
  if (datei !== MAIN) return t;
  return W21_UI_320PX_MAIN.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("W21-03-Nachtrag in main.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};
/** W22-10 (31.12.2026): `[OFFEN:` in hatPlatzhalter ergänzt (0 neue Farb-/Formliterale, 0 neue Inline-Stile). */
const ohneW2210Offen = (datei, t) => {
  if (datei !== "src/rechtstexte.jsx") return t;
  const neu = 'export const hatPlatzhalter = (t) => /\\[BEISPIEL-|\\[ZU_KLAEREN|\\[OFFEN:|Status:\\s*ENTWURF/i.test(String(t || ""));';
  const alt = 'export const hatPlatzhalter = (t) => /\\[BEISPIEL-|\\[ZU_KLAEREN|Status:\\s*ENTWURF/i.test(String(t || ""));';
  if (t.split(neu).length !== 2) throw new Error("W22-10-Nachtrag in rechtstexte.jsx nicht genau einmal");
  return t.replace(neu, () => alt);
};

/** KN-1 (01.01.2027): die 3 KI-Hinweisabsätze in src/rechtstexte.jsx ersetzen „standardmäßige Pseudonymisierung“ durch die ehrliche Klarnamen-Bedingungsklausel (0 neue Zeilen, Farb-/Formliterale oder Inline-Stile). */
const KN1_RECHTSTEXTE = [
  [
    "Klarnamen-Übermittlung nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus) und ausnahmslosem Ausschluss von",
    "standardmäßiger Pseudonymisierung und striktem Ausschluss von",
  ],
  [
    "Klarnamen-Übermittlung nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist mit Erinnerung an Tag 6 und Pause ohne Löschbeleg, Interactions-API-Speicherung aus) sowie der ausnahmslose Ausschluss von",
    "standardmäßige Pseudonymisierung sowie der Ausschluss von",
  ],
  [
    "Klarnamen nur bei erfüllten Schutzbedingungen (7-Tage-Löschfrist, Interactions-API-Speicherung aus), keine ",
    "standardmäßige Pseudonymisierung, keine ",
  ],
];
const ohneKn1Rechtstexte = (datei, t) => {
  if (datei !== "src/rechtstexte.jsx") return t;
  return KN1_RECHTSTEXTE.reduce((x, [neu, alt]) => {
    if (x.split(neu).length !== 2) throw new Error("KN-1-Nachtrag in rechtstexte.jsx nicht genau einmal: " + neu.slice(0, 60));
    return x.replace(neu, () => alt);
  }, t);
};

function rueckgerechnet(datei, tabelle = EINSTIEG_ZUORDNUNG, farben = FARB_ZUORDNUNG) {
  const stellen = tabelle[datei] || [];
  let i = 0;
  if (datei === MARKE) return { text: lies(datei), ersetzt: 0 };
  let text = ohneD02Ladefehler(datei, ohneW2210Offen(datei, ohneKn1Rechtstexte(datei, ohneSchriftNachtrag(ohneImeNachtrag(datei, ohneAnwNachtrag(datei, ohneC3Landmarke(datei, ohneBlaetterbar(datei, ohneZugangstoer(datei, ohneLuecken1212(datei, ohneKleinkram1213(datei, ohneDemoHinweis1213(datei, ohneAnmeldefokus1218(datei, ohneW4bUxTeilweg(datei, ohneW7bVerlustweg(datei, ohneW12cRechtStart(datei, ohneW29MainZ5(datei, ohneCrystalSchale(datei, ohneW70Nachtrag(datei, ohneP2027W1Start(datei, ohneW73Nachtrag(datei, ohneFb518(datei, ohneS2423A11y(datei, ohneCr12LegacyCss(datei, ohneCr04Login(datei, ohneWCrystalB(datei, ohneVisFix1(datei, ohneW19PinFixes(datei, ohneW20bCrystalD1(datei, ohneWOp53Wp40A11y(datei, ohneP29W10Dialogfokus(datei, ohneSurgeW25(datei, ohneSurgeW45(datei, ohneSurgeW85(datei, ohneProd18(datei, ohneB09MailBestaetigung(datei, ohneC16W01(datei, ohneW2910D06(datei, ohneW12DesktopUx(datei, ohneW12MobileA11y(datei, ohneW21Ui320px(datei, lies(datei)))))))))))))))))))))))))))))))))))))))))).replace(RE_STUFE, (m, oben, unten, inhalt) => {
    if (oben) {
      const a = stellen[i++], b = stellen[i++];
      return a && b && a.stufe === oben && b.stufe === unten ? `borderRadius: "0 ${a.alt}px ${b.alt}px 0"` : m;
    }
    const teile = inhalt.split(" ").map((t) => {
      const s = /^var\(--v4-r-([a-z]+)\)$/.exec(t);
      if (!s) return t;
      const st = stellen[i++];
      return st && st.stufe === s[1] ? `${st.alt}px` : t;   // Fehler fällt über die Prüfsumme auf
    });
    return teile.length === 1 ? `borderRadius: ${parseFloat(teile[0])}` : `borderRadius: "${teile.join(" ")}"`;
  });
  for (const f of farben.filter((x) => x.datei === datei)) text = text.split(f.nachher).join(f.vorher);
  return { text, ersetzt: i };
}

/* Farbmessung: deckende Mischung eines rgba-Werts über einer Fläche (#rrggbb). */
const mische = (rgba, grund) => {
  const m = /rgba\((\d+),(\d+),(\d+),([\d.]+)\)/.exec(rgba);
  const a = Number(m[4]);
  const g = [1, 3, 5].map((k) => parseInt(grund.slice(k, k + 2), 16));
  return `#${[m[1], m[2], m[3]].map((v, k) => Math.round(Number(v) * a + g[k] * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
};
/** Kräftigste Schicht eines Schattens (höchste Deckkraft). */
const kraeftigste = (schatten) => [...schatten.matchAll(/rgba\([^)]*\)/g)].map((x) => x[0])
  .sort((a, b) => parseFloat(b.split(",")[3]) - parseFloat(a.split(",")[3]))[0];
/** Kante der Fläche gegen die Überlagerung bzw. den Schatten über dem Seitengrund. */
const kanteGegen = (thema, rgba) => { const C = v4AlsAltePalette(thema); return kontrastVon(C.flaeche, mische(rgba, C.bg)); };

describe("V4-3b Einstieg: Messung", () => {
  it("Form-Literale 38 → 2, Farbliterale 7 → 4; Form 7/9, „voll V4“ 5/9; Inline-Stile und Dialogstellen unverändert", async () => {
    const inv = await inventar();
    const e = jeHauptansicht(inv)[SCHNITT];
    /* W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs NEU_SEIT_BASIS_W107): +src/konto.jsx (Einstieg vor der App: main.jsx bindet Konto-Anmeldung, Verifizieren und Zurücksetzen ein;
       ohne Form- und Farbliteral, sechs Radiusstufen, 57 Inline-Stile). Vorher 9 / 9 / 7 / 7 / 5 und Inline-Stile 292. */
    expect(e.dateien).toBe(10);
    expect(e.sichtbar).toBe(10);
    expect(e.formLiterale).toBe(0); /* W-CRYSTAL-B: CR12-123 main.jsx (-1), CR12-124 rechtstexte.jsx (-1); vorher 2. */
    /* CR15-B (CENTRIC-CR15-GLAS-MARKE-01): 29 feste Crystal-1.5-Gradient-Stopps in CANVAS_PALETTE (src/marke.jsx) + 1 rgb() in src/startbild.jsx = 30; Alt-Petrol #10222A/#0B7C7C komplett entfernt. */
    expect(e.farbLiterale).toBe(30);
    expect(e.formErreicht).toBe(8);
    expect(e.ohneForm).toEqual([MARKE, STARTBILD]);
    expect(e.farbrein).toBe(8);
    /* „voll V4“ = Form und Farbe ohne Literale; Inline-Stile zählen nicht (separat: 289, V4-3d). */
    expect(e.voll).toBe(8); /* W-CRYSTAL-B: +main.jsx, +rechtstexte.jsx; vorher 6. */
    /* Pin-Neubasierung 2026-12-02 (Betreiber-Ersteinrichtung des zweiten Faktors, nur Logik): 289 → 290, ein neues Hinweisfeld mit Inline-Stil in betreiber-2fa.jsx. */
    /* W74 (Z14/B3-3): 290 → 292, zwei Hinweisfelder in SelbstStarten (main.jsx). */
    /* W107: 292 → 349, +57 Inline-Stile aus src/konto.jsx (Datei neu in der Zeile, nicht geändert). */
    /* D-01 Vorschlag A (11.12.2026): 349 → 350, Hinweis auf zurückgehaltene Rechtstexte in rechtstexte.jsx. */
    /* Nr. 47 (11.12.2026, geführte 2FA-Einrichtung): 349 → 335 (ohne D-01: +1 → zusammen 336), −12 in src/konto.jsx (45 statt 57) und −2 in src/betreiber-2fa.jsx: die Anzeige von
       Schlüssel und Wiederherstellungscodes steht jetzt im Baustein src/komponenten/faktor-assistent.jsx (nicht in der Zeile). */
    /* W52 (19.12.2026, Konto-2FA-UX): 336 → 334, −2 in src/konto.jsx (43 statt 45): WiederherstellungNeu nutzt FaktorCodesVerwahren. */
    /* PR755-FIX-FINAL (20.12.2026): 334 → 335, +1 in src/rechtstexte.jsx (Schließen-Button wieder mit Inline-Stil für Login-Seite). */
    /* CR15-B (20.12.2026): 335 → 334, −1 in src/main.jsx (ein einzelnes <MarkenLockup> statt Marke + Wortmarke mit margin). */
    /* FB5-18 (20.12.2026): 334 → 335, +1 in src/betreiber-2fa.jsx (Fehler-/Bestätigungsfarbe und Schriftstil an der bestehenden Meldung, nur bestehende V4-Tokens). */
    /* PROD-18 (26.12.2026): 335 → 328, −7 in src/main.jsx (Demo-Karten-Stile in Crystal-1.5-CSS .c15-demo-* verschoben). */
    /* Crystal 1.6 W-C01 (29.12.2026): 328 → 318, −10 in src/main.jsx (Einstieg-Layout-Stile in Crystal-1.5-CSS .c16-* verschoben; Betreiberkonsole-Knopf behält Inline-Stil wegen w4-ab-zugang.test.js + 44px Touch-Ziel). */
    expect(e.inlineStil).toBe(318);
    /* SELBSTSTART-1 (Option B): 5 → 7, je ein Rechtsfenster zum Lesen der Pflichttexte im Registrierungsformular (src/konto.jsx) und in der Selbststart-Maske (src/main.jsx);
       sonst unverändert (die Stile der Zustimmung stehen als Hilfsfunktionen, keine neuen Inline-Stile, keine neue Datei). */
    expect(e.dialog).toBe(7);
    expect(inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei).sort())
      .toEqual([...HAUPTANSICHT_DATEIEN.Einstieg].sort());
    /* Je Datei: übrig nur die begründeten Ausnahmen. */
    const je = Object.fromEntries(inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => [x.datei, x]));
    expect(je[MAIN].formLiterale).toBe(0);
    expect(je[RECHT].formLiterale).toBe(0);
    expect(je[RECHT].rgb + je[RECHT].hex).toBe(0);
    expect(je[ANMELDUNG].rgb + je[ANMELDUNG].hex + je[ANMELDUNG].formLiterale).toBe(0);
    expect(je[MARKE].hex).toBe(29);
    expect(lies(MARKE)).not.toMatch(/#10222A|#0B7C7C/i);
    expect(je[STARTBILD].rgb).toBe(1);
    for (const d of [ZF, VERLUST]) expect(je[d].formLiterale, d).toBe(0);
  }, 60000);

  it("feste Tabelle: jede Stelle trägt genau die Stufe der Zuordnungsregel; Dateien der Tabelle in der Zeile", async () => {
    const inv = await inventar();
    const dateien = inv.eintraege.filter((x) => hauptansicht(x) === SCHNITT).map((x) => x.datei);
    for (const [datei, stellen] of Object.entries(EINSTIEG_ZUORDNUNG)) {
      expect(dateien, datei).toContain(datei);
      for (const s of stellen) expect(regelStufe(s.alt, s.kante), `${datei}: ${s.wo} (${s.alt})`).toBe(s.stufe);
      expect(stufenIn(ohneWCrystalB(datei, ohneSurgeW45(datei, ohneSurgeW85(datei, ohneProd18(datei, ohneB09MailBestaetigung(datei, ohneC16W01(datei, ohneW2910D06(datei, ohneW12DesktopUx(datei, ohneW21Ui320px(datei, lies(datei)))))))))), datei)).toEqual(stellen.map((s) => s.stufe));
    }
    expect(Object.values(EINSTIEG_ZUORDNUNG).flat()).toHaveLength(37);
    /* Dateien ohne Tabelle tragen keine Radiusstufe. W107 (Koordinator 04.12.2026, Zuordnung nach dem ersten Navigationsweg; Nachtrag pruefungen/w107-nachtrag.mjs NEU_SEIT_BASIS_W107): konto.jsx hat keine Basis
       (kein alter Wert) und trägt genau die festgehaltenen Stufen; streng geprüft in befundeNeuW107. */
    for (const d of ohneNeuW107(SCHNITT, dateien).filter((x) => !EINSTIEG_ZUORDNUNG[x])) expect(stufenIn(lies(d)), d).toEqual([]);
    expect(neuW107(SCHNITT)).toEqual(["src/konto.jsx"]);
    expect(befundeNeuW107(SCHNITT, inv, ladeBasisFixture(WURZEL), lies)).toEqual([]);
  }, 60000);

  it("Tabellenwerte alt/kante stimmen mit der Basis überein, ohne Git aus der Fixture", () => {
    const fx = ladeBasisFixture(WURZEL);
    expect(fx.schnitte[SCHNITT].basis.startsWith(BASIS)).toBe(true);
    /* W107: konto.jsx steht nicht in der Fixture (keine Basis). */
    expect(Object.keys(fx.schnitte[SCHNITT].dateien).sort()).toEqual(ohneNeuW107(SCHNITT, [...HAUPTANSICHT_DATEIEN.Einstieg]).sort());
    expect(abgleichMitFixture(fx, SCHNITT, EINSTIEG_ZUORDNUNG, (d) => ohneWCrystalB(d, ohneSurgeW45(d, ohneSurgeW85(d, ohneProd18(d, ohneC16W01(d, ohneW2910D06(d, ohneW12DesktopUx(d, ohneW21Ui320px(d, lies(d))))))))))).toEqual([]);
  });

  it("Gegenprobe: Fixture gleich dem Basis-Quelltext (git show); ohne Git-Verlauf übersprungen", (ctx) => {
    const fx = ladeBasisFixture(WURZEL);
    const g = gitGegenprobe(WURZEL, fx, SCHNITT);
    if (g === null) return ctx.skip("kein Git-Verlauf: der Fixture-Abgleich oben hat geprüft");
    expect(g).toEqual([]);
  });

  it("Rückrechnung: nur Radius- und Farbwerte geändert, sonst byte-gleich zur Basis (alle neun Dateien, ohne Git)", () => {
    const fx = ladeBasisFixture(WURZEL).schnitte[SCHNITT];
    /* W107: konto.jsx hat keine Basis; ihre Prüfung (keine Literale, feste Stufen, nicht in der Fixture) steht oben. */
    expect(ohneNeuW107(SCHNITT, HAUPTANSICHT_DATEIEN.Einstieg)).toHaveLength(9);
    for (const d of ohneNeuW107(SCHNITT, HAUPTANSICHT_DATEIEN.Einstieg)) {
      const r = rueckgerechnet(d);
      expect(r.ersetzt, `Anzahl Stufen in ${d}`).toBe((EINSTIEG_ZUORDNUNG[d] || []).length);
      expect(sha256(r.text), `${d} zurückgerechnet = Basis`).toBe(NEUBASIS_SHA256[d] || fx.dateien[d].sha256);
    }
    for (const f of FARB_ZUORDNUNG) expect(lies(f.datei).split(f.nachher), f.wo).toHaveLength(2);
  });

  it("Anmeldung, Registrierung, zweiter Faktor, Verlustweg: Feld- und ARIA-Attribute in Reihenfolge wie auf der Basis", () => {
    /* Unabhängig von der Rückrechnung: Prüfsumme der Attributliste (id, htmlFor, type, name, autoComplete, autoFocus,
       autoCapitalize, inputMode, role, aria-*, placeholder, disabled, required, pattern, maxLength, minLength,
       tabIndex, onSubmit, onKeyDown), auf der Basis b9ab081a mit git show gemessen und hier fest eingetragen. */
    for (const [d, [n, summe]] of Object.entries(ATTRIBUTE_BASIS)) {
      const a = attributeIn(ohneImeNachtrag(d, ohneZugangstoer(d, ohneW7bVerlustweg(d, ohneW70Nachtrag(d, ohneW73Nachtrag(d, ohneFb518(d, ohneW19PinFixes(d, ohneW20bCrystalD1(d, ohneWOp53Wp40A11y(d, ohneSurgeW45(d, ohneSurgeW85(d, ohneProd18(d, ohneC16W01(d, ohneW2910D06(d, ohneW12DesktopUx(d, ohneW21Ui320px(d, lies(d))))))))))))))))));   // IME-sicheres Enter (W3), W7-B-, W70-, W73-, FB5-18-, W19-, W20B-, W-OP-53-, SURGE-W45-, SURGE-W85-, PROD-18-, C16-W01- und W21-03-Nachtrag genau einmal zurück
      expect(a, d).toHaveLength(n);
      expect(sha256(JSON.stringify(a)), `${d}: Attribute gleich der Basis`).toBe(summe);
    }
  });

  it("Mutation der Tabelle (alt, kante, Stufe, Farbe) fällt ohne Git auf; Kreise und Ausnahmen bleiben", () => {
    const fx = ladeBasisFixture(WURZEL);
    const mit = (datei, i, x) => ({ ...EINSTIEG_ZUORDNUNG, [datei]: EINSTIEG_ZUORDNUNG[datei].map((s, j) => (j === i ? { ...s, ...x } : s)) });
    expect(abgleichMitFixture(fx, SCHNITT, mit(MAIN, 6, { alt: 12 }), (d) => ohneWCrystalB(d, ohneSurgeW45(d, ohneSurgeW85(d, ohneProd18(d, ohneC16W01(d, ohneW2910D06(d, ohneW12DesktopUx(d, ohneW21Ui320px(d, lies(d)))))))))))
      .toEqual([`${MAIN}: Preise: Standortzuschlag: Basis 14, Tabelle alt 12`]);
    expect(abgleichMitFixture(fx, SCHNITT, mit(ANMELDUNG, 2, { kante: 48 }), (d) => ohneWCrystalB(d, ohneSurgeW45(d, ohneSurgeW85(d, ohneProd18(d, ohneC16W01(d, ohneW2910D06(d, ohneW12DesktopUx(d, ohneW21Ui320px(d, lies(d)))))))))))
      .toEqual([`${ANMELDUNG}: Betreiberkonsole: Kürzel 46×46: kante 48 nicht im Stilobjekt der Basis`]);
    expect(abgleichMitFixture(fx, SCHNITT, { ...EINSTIEG_ZUORDNUNG, [ZF]: EINSTIEG_ZUORDNUNG[ZF].slice(1) }, (d) => ohneWCrystalB(d, ohneSurgeW45(d, ohneSurgeW85(d, ohneProd18(d, ohneC16W01(d, ohneW2910D06(d, ohneW12DesktopUx(d, ohneW21Ui320px(d, lies(d))))))))))[0])
      .toBe(`${ZF}: Anzahl: Basis 4, Tabelle 3`);
    /* Eine falsche Stufe in der Tabelle ergibt nicht die Basis. */
    const falsch = mit(VERLUST, 0, { stufe: "klein" });
    expect(sha256(rueckgerechnet(VERLUST, falsch).text)).not.toBe(fx.schnitte[SCHNITT].dateien[VERLUST].sha256);
    /* Eine falsche alte Farbe ergibt nicht die Basis. */
    const farbeFalsch = FARB_ZUORDNUNG.map((f, i) => (i === 0 ? { ...f, vorher: f.vorher.replace(".36", ".40") } : f));
    expect(sha256(rueckgerechnet(RECHT, EINSTIEG_ZUORDNUNG, farbeFalsch).text)).not.toBe(fx.schnitte[SCHNITT].dateien[RECHT].sha256);
    /* Regel: 14 → mittel, 11/10 → mittel (Gleichstand 8/12 → größere), 16 → gross; Ausnahmen wären Kapseln. */
    expect(regelStufe(14, 46)).toBe("mittel");
    expect(regelStufe(10, 30)).toBe("mittel");
    expect(regelStufe(10)).toBe("mittel");
    expect(regelStufe(16)).toBe("gross");
    expect(regelStufe(6, 15)).toBe("klein");
    expect(parseFloat("8px") >= 15 / 2).toBe(true);
  });

  it("begründete Ausnahmen stehen unverändert im Quelltext (Form 2, Farbe 4)", () => {
    for (const a of AUSNAHMEN) {
      expect(ohneKommentare(lies(a.datei)).split(a.stelle), `${a.datei}: ${a.grund}`).toHaveLength(2);
      expect(a.grund.length).toBeGreaterThan(30);
    }
    expect(AUSNAHMEN.filter((a) => a.art === "form")).toHaveLength(0); /* W-CRYSTAL-B: CR12-123/124 behoben; vorher 2. */
    const farbe = AUSNAHMEN.filter((a) => a.art === "farbe")
      .reduce((n, a) => n + (a.stelle.match(/rgba?\(|#[0-9a-fA-F]{3,8}\b/g) || []).length, 0);
    expect(farbe).toBe(1);
    expect(lies(MARKE)).not.toMatch(/#10222A|#0B7C7C/i);
  });

  it("kein neuer Übergang (V4-2d): Anzahl „transition“ je Datei wie auf der Basis", () => {
    for (const d of HAUPTANSICHT_DATEIEN.Einstieg) {
      expect((ohneKommentare(lies(d)).match(/transition/g) || []).length, d).toBe(UEBERGAENGE[d] || 0);
    }
  });
});

/* Festgeschriebene Messwerte [vorher, nachher] mit den V4-Tokens Version 2 (Designreferenz 2026-12-03). */
const UEBERLAGERUNG_PIN = { hell: [2.619, 2.721], dunkel: [1.124, 1.187] };   // Version 4 (Crystal 1.5); Version 3: hell 2,926/3,108, dunkel 1,097/1,183
const SCHATTEN_PIN = { blatt: { hell: [1.677, 1.779], dunkel: [1.135, 1.18] }, hoch: { hell: [1.463, 1.525], dunkel: [1.134, 1.162] } };   // Version 4 (Crystal 1.5); Version 3: blatt hell 1,899/1,949, dunkel 1,097/1,176; hoch hell 1,652/1,711, dunkel 1,095/1,143
describe("V4-3b Einstieg: Farbe (Kontrast hell und dunkel nicht schlechter)", () => {
  /* V4-Tokens Version 2 (Designreferenz 2026-12-03): Flächen und Schatten der Referenz ändern die Messwerte; die
     Anforderung bleibt (Token mindestens so kräftig wie das alte Literal, gemessen auf der heutigen Palette) und die
     Werte sind neu festgeschrieben. Version 1: Überlagerung hell 2,572/2,734, dunkel 1,268/1,403; blatt hell
     1,631/1,688, dunkel 1,247/1,396; hoch hell 1,426/1,477, dunkel 1,244/1,323. */
  const r3 = (x) => Math.round(x * 1000) / 1000;
  it("Überlagerung des Rechtsfensters: V4_UEBERLAGERUNG hebt die Kante der Fensterfläche hell und dunkel", () => {
    const werte = {};
    for (const thema of ["hell", "dunkel"]) {
      const vorher = kanteGegen(thema, "rgba(7,19,23,.36)"), nachher = kanteGegen(thema, V4_UEBERLAGERUNG[thema]);
      expect(nachher, thema).toBeGreaterThan(vorher);
      werte[thema] = [r3(vorher), r3(nachher)];
    }
    expect(werte).toEqual(UEBERLAGERUNG_PIN);
  });

  it("Schatten des Rechtsfensters (E5) und Hover der Rollenwahl (E3): kräftigste Schicht hell und dunkel nicht schwächer", () => {
    const werte = {};
    for (const [ebene, alt] of [["blatt", "rgba(7,19,23,.18)"], ["hoch", "rgba(16,16,24,.12)"]]) {
      werte[ebene] = {};
      for (const thema of ["hell", "dunkel"]) {
        const vorher = kanteGegen(thema, alt), nachher = kanteGegen(thema, kraeftigste(V4_SCHATTEN[thema][ebene]));
        expect(nachher, `${ebene} ${thema}`).toBeGreaterThanOrEqual(vorher);
        werte[ebene][thema] = [r3(vorher), r3(nachher)];
      }
    }
    expect(werte).toEqual(SCHATTEN_PIN);
  });

  it("Farbliterale: rechtstexte.jsx und anmeldung.jsx ohne rgba(…); nur die Ausnahmen bleiben", () => {
    for (const d of [RECHT, ANMELDUNG]) expect(ohneKommentare(lies(d)).match(/rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g) || [], d).toEqual([]);
    for (const f of FARB_ZUORDNUNG) expect(lies(f.datei), f.wo).toContain(f.nachher);
  });
});

describe("V4-3b Einstieg: Darstellung", () => {
  it("Rechtsfenster: Rolle, Name und Schließen unverändert; Überlagerung und Schatten aus V4-Tokens; Schließen klein", () => {
    const x = renderToStaticMarkup(h(RechtFenster, { start: "impressum", onClose() {} }));
    expect(x).toContain('role="dialog" aria-modal="true" aria-labelledby="rechtfenster-titel"');
    expect(x).toContain("background:var(--c-ueberlagerung, var(--v4-ueberlagerung))");
    expect(x).toContain("box-shadow:var(--schatten-blatt, var(--v4-schatten-blatt))");
    expect(x).toContain('aria-label="Schließen"');
    expect(x).toContain("border-radius:var(--v4-r-klein)");
    expect(x).not.toMatch(/rgba\(/);
  });

  it("Quelltext: Kürzel und Knöpfe tragen die Stufe im selben Stilobjekt wie vorher", () => {
    const q = ohneKommentare(lies(MAIN));
    expect(q).toContain('<span style={{ width: 40, height: 40, borderRadius: "var(--v4-r-mittel)", flexShrink: 0,');
    expect(q).toContain('const KARTE = { background: "var(--v4-flaeche)", border: "1px solid var(--v4-line)", borderRadius: "var(--v4-r-gross)",');
    expect(q).toContain('style={{ width: "100%", padding: "13px 15px", fontSize: 17, borderRadius: "var(--v4-r-mittel)",');
    const a = ohneKommentare(lies(ANMELDUNG));
    expect(a).toContain('borderLeft: `3px solid ${C.warn}`,\n            borderTopRightRadius: "var(--v4-r-klein)", borderBottomRightRadius: "var(--v4-r-klein)" }}');
    expect(a).toContain('{{ width: 46, height: 46, borderRadius: "var(--v4-r-mittel)", background: C.accent,');
    expect(a).toContain('{{ width: 30, height: 30, borderRadius: "var(--v4-r-mittel)", background: `${r.farbe}1E`,');
    expect(ohneKommentare(lies(VERLUST))).toContain('const TAST = { padding: "8px 14px", minHeight: 36, fontSize: 14, fontWeight: 600, borderRadius: "var(--v4-r-pille)",');
  });
});
