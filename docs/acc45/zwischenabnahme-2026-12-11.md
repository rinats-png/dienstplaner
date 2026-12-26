# Zwischenabnahme 11.12.2026 (autonom: Design, Funktion, Bedienung)

Zweig `abnahme/zwischen-1112` (Basis `f833e37a` von `acc45/steuerung-archiv`, nicht nach acc45 gemergt).
Betreiberbeschluss 11.12.: Zwischenabnahmen laufen eigenständig mit den lokal vorhandenen Werkzeugen; die persönliche Endabnahme folgt nach
Fertigstellung und Online-Bereitstellung und ist nicht Gegenstand dieses Berichts. Alle Läufe isoliert (`werkzeug/isoliert.sh`: Loopback,
kein externes Netz, Prozessbereinigung), immer nur ein Browserlauf, nur synthetische Daten (Wegwerf-Prüfserver, erfundene Personen).

## 1. Werkzeuge

| Werkzeug | Stand | Einsatz |
| --- | --- | --- |
| Playwright (`@playwright/test`, Chromium 1255) | vorhanden | alle Läufe |
| axe-core 4.x (`axe-core/axe.min.js`, WCAG 2.2 A/AA plus best-practice als Hinweis) | vorhanden (ohne `@axe-core/playwright`, die Suite lädt `axe.min.js` selbst) | jede Fläche |
| vorhandene Suite `e2e/` (acht Viewports, Gerätematrix WP-21), `e2e/module-testumgebung.mjs`, Planer-Testumgebung (Intelligence-Oberfläche), `v4-visuell` (375 und 1280, Hell/Dunkel) | vorhanden | Wiederverwendung, siehe 2 |
| Lighthouse | **nicht verfügbar** (weder in `node_modules` noch als Programm; Installation aus dem Netz ausgeschlossen) | entfällt; Leistungswerte nicht gemessen |
| Firecrawl | **nicht einsetzbar** (Konto und externes Netz nötig) | entfällt |
| Mobile Agent Testers / Echtgeräte | **nicht verfügbar** | entfällt, bleibt für die Endabnahme |

## 2. Ablauf

1. Bestehende Suite je Viewport unverändert gefahren (Gerätematrix: 360x740, 390x844, 768x1024, 1024x768; 1280x800 über das Projekt `v4-visuell`).
   Ergebnis vor den Korrekturen: 360x740 58 bestanden, 390x844 114, 768x1024 52, 1024x768 237, v4-visuell 13; **0 fehlgeschlagen**
   (übersprungen: Specs, die nur an bestimmten Projekten laufen).
2. Neue Begehung `e2e/zwischenabnahme-flaechen.mjs` (Konfiguration `e2e/zwischenabnahme.config.mjs`, Projekte `za-360x740` … `za-1280x800`):
   alle in der Navigation erreichbaren Ansichten je Rolle (Leitung, Planung, Schichtverantwortung, Betriebsrat, Beschäftigte; Telefonschale
   samt „Mehr“), Hell für alle Rollen, Dunkel für Leitung und Beschäftigte. Je Fläche: Konsole und Netz, axe, Layout, Zielgrößen, Fokus, Texte.
   808 Flächenmessungen im Endlauf (53 verschiedene Ansichten, 24 davon Anmeldeseite); dazu Tabulator-Durchläufe (acht) und die Zustände aus
   `e2e/zwischenabnahme-zustaende.mjs` (Rechtstexte, Rechtsfenster der Anmeldeseite, Fehler-, Leer-, Ladezustand).
3. Ablaufspecs (Schicht ändern mit Ruhezeit-Sperre, Urlaubsantrag und Genehmigung, Konflikt, Stempeln, Krankmeldung, Branchenmodule,
   Intelligence-Oberfläche) an den Viewports gefahren, die ihre Projekte nicht vorsehen: 360x740 (Projektname 390x844 mit Viewport 360x740) und
   1280x800 (Projektname 1024x768 mit Viewport 1280x800), Specs unverändert. 360: 32 bestanden. 1280: 43 bestanden, 2 Fehlschläge (siehe 5, C-9).
4. Korrekturen (je ein Commit), danach Wiederholung der betroffenen Läufe und Nachlauf der Gesamtsuite (siehe 6).

Rund 30 Playwright-Aufrufe über `isoliert.sh`; ein Browserlauf zur Zeit.

## 3. Matrix Fläche × Viewport × Prüfung (Endstand nach den Korrekturen)

Zeichen: `ok` = keine Funde; Zahl = Funde; `–` = nicht geprüft. K Konsole/Netz, X axe (WCAG 2.2 A/AA, serious/critical), L Layout (Querscrollen, außerhalb,
abgeschnitten), Z Zielgröße unter 24 px mit Nachbar im Kreis (2.5.8), F Fokus sichtbar. Quelle: `e2e/ergebnisse/zwischenabnahme/*.json` (lokal, nicht im Repository).

| Fläche (Ansichten) | 360x740 | 390x844 | 768x1024 | 1280x800 | Bemerkung |
| --- | --- | --- | --- | --- | --- |
| Anmeldung/Einstieg: Seite, leere Eingabe (Knopf gesperrt), falscher Code (Hinweis), Wiederanmeldung; Hell, Dunkel | K* X ok L ok | K* X ok L ok | K* X ok L ok | K* X ok L ok | K*: der falsche Code erzeugt erwartbar 401 in der Konsole |
| Dienstplan: Monatsplan, Personaleinsatz, Jahresansicht, Zeitachse, Mein Plan, Bereitschaft, Selbstplanung, Sondereinsätze, Schichtfolge, Planstand | K* X ok L ok Z ok F ok | wie 360 | wie 360 | wie 360 | K*: drei 404 (C-1); vorher X: Bereitschaft, Zeitachse (dunkel) |
| Schicht anlegen/ändern, Ruhezeit-Hinweis (vorhandene Specs `hauptfunktionen-personal-plan`, `anw-t03-1`) | ok | ok | ok | ok (H3: Testhelfer, C-9) | 360 über Projektname 390, 1280 über Projektname 1024 |
| Abwesenheit/Antrag: Anträge, Anliegen, Tauschbörse, Offene Schichten, Wunschdienste, Schwarzes Brett; Urlaubsantrag (Spec `lokale-abnahme-luecken`) | ok | ok | ok | ok | Urlaub L1 am Telefon-Viewport 390 (die Spec setzt ihn selbst) |
| Arbeitszeitprüfung/Hinweise: Prüfung, Untergrenzen, Lenkzeiten, Belastung, Belastbarkeit, Leistungsnachweis, Abrechnungsdaten | X ok L ok | X ok L ok | X ok L ok | X ok L ok | vorher X: Belastbarkeit (2), F: Belastbarkeit 1280 |
| Beschäftigte/Qualifikationen: Personal, Qualifikationen, Nachweise, Kompetenzen, Einarbeitung, Verteilung, Betriebsmittel | X ok L ok | X ok L ok | X ok L ok | X ok L ok | vorher X: Verteilung |
| Branchenmodul-Masken (12 Module, 4 Pakete): Specs `branchenmodule-*`, `wp19-abnahme-*`, Verwaltungsansicht Betrieb | ok | ok | ok | 1 Fund (B-4) | 1280: axe target-size in der Postenmaske; 7 Folgetests übersprungen (serielle Spec) |
| Intelligence-Oberfläche (Planvorschlag, Plan verbessern; Hell/Dunkel; Rollen; Tastatur) | ok | ok | ok | ok | nur Oberfläche, kein externer Dienst |
| Einstellungen, Datenmitnahme, Datenschutz, Dienstarten, Betrieb | X ok L ok | X ok L ok | X ok L ok | X ok L ok | vorher X: Datenmitnahme |
| Rechtstexte (fünf Texte, Entwurfshinweis, Rechtsfenster der Anmeldeseite) | L 1 (B-2) | ok | ok | ok | Entwurfshinweis in allen 5 Texten und im Rechtsfenster sichtbar; vorher X: AVV, Verarbeitungsverzeichnis, Rechtsfenster |
| Heute/Start/Ablauf/Handbuch/Hilfe/Lagebild/Notrufe/Dienstbuch/Meine Schichten/Mehr | X ok L ok | X ok L ok | X ok L ok, Z 1 Hilfe (C-4) | X ok L ok, Z 1 Mehr/Benachrichtigungen (B-3), F-Fehlalarm Dienstbuch (C-5) | vorher X: Ablauf (hell, alle Rollen außer Leitung) |
| Navigation/Tastatur: Tab-Durchlauf Leitung und Beschäftigte | 30/19 Halte, ok | 30/19, ok | 30/19, ok | 35/19, ok | Ring schließt (keine Falle), alle Ziele benannt, alle mit Fokuszeichen; Sprunglink siehe C-8 |
| Hell/Dunkel | beide | beide | beide | beide | Dunkel: Leitung, Beschäftigte, Intelligence, Einstieg; vorher X: Zeitachse |
| Fehlerzustand (Bestand 500), Ladezustand | ok | ok | ok | ok | „Die Daten lassen sich nicht laden“ mit „Neu laden“ und „Abmelden“; Ladetext „CENTRIC wird geladen“ |

## 4. Befunde

Klassen: A blockierend (hier: axe serious, das Gate der Projektsuite), B Auflage, C Hinweis.

### Behoben (je Commit)

| Nr. | Klasse | Fläche, Selektor | Mangel | Commit |
| --- | --- | --- | --- | --- |
| A-1 | A | Bereitschaft, `section.uv-tag[role=button]` | Tageskarte als Knopf mit eingebettetem Knopf „Person einteilen“ (nested-interactive, 4.1.2) und Name verletzt „Beschriftung im Namen“ (2.5.3) | `e6a63e69` |
| A-2 | A | Belastbarkeit, Wochenzeile `div[role=button][aria-label="Kalenderwoche 0"]` | Name „Kalenderwoche 0“ (Index statt Woche) widerspricht dem sichtbaren Text (2.5.3); `outline:none` inline: kein Fokuszeichen (2.4.7) | `a23f6811` |
| A-3 | A | Verteilung, Blätterbereiche (`.karte > div`, `.haupt > .karte`) | blätterbare Bereiche ohne Tastaturzugang (scrollable-region-focusable, 2.1.1) | `36c7a7b3` |
| A-4 | A | Datenmitnahme, `button.uv-knopf.klein` | sichtbarer Text „CSV“, Name „… einzeln herunterladen“ (2.5.3) | `a8f56434` |
| A-5 | A | Zeitachse dunkel, `button.uv-za-band` | Bandtext unter 4,5:1 (1.4.3) | `851828a7` |
| A-6 | A | Ablauf (Telefon `.uv-schritt.fremd`; breit `ablauf.jsx` Stationen) | Schritte anderer Rollen mit `opacity` .62 bis .72 abgedunkelt, Kontrast unter 4,5:1 (1.4.3); die zuständige Rolle steht ohnehin als Text da | `e1214448`, `6d4d6c47` |
| A-7 | A | Rechtstexte (AVV, Verarbeitungsverzeichnis, Rechtsfenster), `div`/`pre` mit `overflow-x:auto` | blätterbare Tabellen und Textblöcke ohne Tastaturzugang (2.1.1) | `fa4c2d4e` (Pin `v4-3b-einstieg` nachgeführt) |
| C-10 | C | Hinweis „Für Tablet und Rechner ausgelegt“ (`src/App.jsx`) | Text „… ist „Meine Schichten die vorgesehene Ansicht“: schließendes Anführungszeichen fehlte | `d3c080b4` (Pins `v4-3b-querschnitt-1/-2` nachgeführt) |
| C-9a | C | `e2e/hilfen.mjs` `geheZu` | kannte die Navigation in der Kopfzeile ab 1025 px nicht (Specs scheiterten bei 1280 am Helfer, nicht am Produkt) | `de318507` |

Die A-Befunde lagen in Ansichten, die die vorhandenen axe-Läufe (`barrierefreiheit*.spec.mjs`, `weitere-flaechen.mjs`) nicht abdecken; die
neue Begehung deckt sie jetzt an allen vier Viewports ab. Absicherung: betroffene Pin- und Fachtests (`pruefungen/v4-3b-*`, `w8-uebersichten*`,
`wcag-wp40`, `rechtstexte-entwurf`, `geraete-wp21`, `oberflaeche-render`, `e2e-*`, `ci-*`: alle grün), `npm run pruefung:typen` grün, Wiederholung der
Begehung (kein axe-serious-Fund mehr, siehe 3) und Nachlauf der Gesamtsuite (siehe 6).

### Offen

| Nr. | Klasse | Befund | Empfehlung |
| --- | --- | --- | --- |
| B-1 | B | **Anrede uneinheitlich.** Die Oberfläche duzt (Entscheidung D-25 „Deutsch, Du-Form“: „Deine Sitzung ist beendet“, „Du kannst …“), siezt aber an etwa 15 Stellen: `src/app/zugangssitzung.js` 109–113 („Ihr Zugang ist keiner Person zugeordnet“, Text auch serverseitig und in sechs Tests gepinnt), `src/ansichten/einsatzplan.jsx` 34–35, `vertretung-art.jsx` 24, `vorgaben.jsx` 235, `offline-schalter.jsx` 117/164, `ki-steuerung.jsx` 64, `planer-verbessern.jsx` 65, `tour-inhalt.js` 185, `handbuch-inhalt.js` 555, `startkacheln.jsx` 467 | Betreiberentscheidung nötig: durchgängig Du (D-25) oder Sie für die Verwaltungsrollen; danach ein Paket mit Server- und Testtexten. Nicht automatisch behoben (Server, Pins, Rechtewirkung unklar) |
| B-2 | B | Rechtstext „Verarbeitungsverzeichnis“ bei 360 px: Seite 368 px breit (Reflow 1.4.10); schon vor den Korrekturen vorhanden, Ursache nicht eingegrenzt (kein Element außerhalb von Tabelle/`pre`; Vermutung: Rasterspalte `.rechtsraster` mit Tabelle). Versuch `minmax(0,1fr)` in `src/App.jsx` 604 brachte nichts und wurde verworfen | Ursache mit Entwicklerwerkzeugen am 360-Viewport suchen; kleines Paket |
| B-3 | B | Ein/Aus-Schalter (`.schalter`) ab 1025 px 40x23 px (2.5.8 verlangt 24 px, sofern der Abstand nicht reicht); `Rechneransicht behaelt 23` ist in `pruefungen/geraete-wp21-ablaeufe.test.js` bewusst gepinnt, ein Schritt von 1 px | Entscheidung, den Pin aufzugeben (eine CSS-Zeile in `src/ui/geraete.js`, Pins `v4-3b-querschnitt-1/-2`); Versuch hier zurückgenommen |
| B-4 | B | Branchenmodul Posten, Maske „Verlangte Qualifikationen“ bei 1280 px: axe `target-size` serious (`label:nth-child(6) > input[type=checkbox]`: „teilweise verdeckt“, kleinster freier Raum 24x12,4 px). Nur bei 1280 aufgetreten; vermutlich überdeckt die fixierte Kopfzeile das Kästchen nach dem Scrollen, nicht bewiesen. Folge: 7 serielle Folgetests der Spec bei 1280 nicht gelaufen | Prüfen, ob `scroll-padding-top` für die fixierte Kopfzeile fehlt (dann auch Fokus nicht verdeckt, 2.4.11); danach Spec bei 1280 vollständig fahren |

### Hinweise

- C-1 Bei jeder Anmeldung meldet die Browserkonsole drei 404 (`/api/planaenderungen/status`, `/api/ausfallvorschlag/status`, `/kalender/umstellung`): Absicht
  („dunkelgeschaltete“ Schalter, die Oberfläche fragt trotzdem), ohne Wirkung für Nutzer; Alternative: Statusweg antwortet 200 mit `verfuegbar:false`.
- C-2 Touch-Ziele unter 44 px (AAA, nur Hinweis): in allen Ansichten bei 390 px mindestens eines (Suchknopf 40 px, Sprunglink 36 px); viele in
  Personaleinsatz (494), Betrieb (156), Personal (97).
- C-3 axe best-practice (nur Hinweis): leere `<th>` in Lagebild, Personal, Nachweise; Überschriftenfolge in Leistungsnachweis; doppelte Regionsnamen in
  Einstellungen; `role=button` auf `section` (Bereitschaft); Anmeldeseite ohne `<main>` und ohne Regionen; Betriebsrat-Ansichten „Branchenmodule“ und
  „Auswertung“ ohne `h1`.
- C-4 Hilfe zeigt im Testbau `kontakt@example.org` (131x16 px, Link am Textrand); der Produktionsbau setzt `VITE_KONTAKT_MAIL`. Beim Auslieferungsbau prüfen.
- C-5 Dienstbuch, Datumsfeld: Fokusring liegt bewusst am Umschlag (`.kopf-datum:focus-within`); meine Feldmessung zeigte kurz „kein Fokuszeichen“, Fehlalarm.
- C-6 „Für Tablet und Rechner ausgelegt“ erscheint auch bei 768 px (Tablet) und spricht vom Telefon; Text und Umbruchpunkt (820 px, `UMBRUCH.schmal`) stimmen nicht ganz überein.
- C-7 Leerzustand: Suche ohne Treffer in „Personal“ ließ die Liste unverändert; die Prüfung war nicht eindeutig (Suchfeld, Verzögerung) und bleibt manuell zu sehen.
- C-8 Sprunglink „Zum Inhalt springen“: im Tab-Durchlauf bei 768 und 1280 unmittelbar nach dem Tabulator außerhalb des Bildes gemessen, bei 360 und 390 im Bild; Messung
  nicht belastbar (Zeitpunkt, ein Gegenversuch lieferte keinen Fokus) — bitte per Hand prüfen.
- C-9 Die zwei Fehlschläge der Ablaufspecs bei 1280 sind Annahmen der Specs (H3 erwartet die Seitenleiste, die es ab 1025 px nicht gibt), nicht des Produkts.
- C-11 Alle Zeichen-Tests auf Platzhalter (`undefined`, `null`, `NaN`, `[object Object]`, englische Standardwörter): keine Funde. Querscrollen, abgeschnittener Text,
  überlappende Bedienelemente: keine Funde außer B-2. `lang="de"` überall gesetzt.

## 5. Ehrliche Grenzen

Automatisiert nicht beurteilbar und für die persönliche Endabnahme offen: subjektive Gestaltungsqualität (Typografie, Abstände, Farbwirkung, Anmutung der
Dunkelansicht), Bedienung auf echten Geräten (Touch, Tastatur der Bildschirmtastatur, Browser anderer Hersteller, Safari), Bildschirmleser (axe findet nur einen
Teil der Fehler, kein Hörtest), Textverständlichkeit und fachliche Richtigkeit von Hinweisen, Leistung (Lighthouse nicht vorhanden), Verhalten gegen das
echte Netz und die Produktion, rechtliche Inhalte der Texte (nur der Entwurfshinweis und die Darstellung wurden geprüft). Die Begehung ist lesend; schreibende
Abläufe kommen aus den vorhandenen Specs und nur an den genannten Viewports. Hell/Dunkel: Dunkel nur für Leitung, Beschäftigte, Intelligence und Einstieg.
Bildschirmfotos (808) liegen nur lokal unter `~/.local/share/centric-vertraulich/zwischenabnahme-bilder/`, nicht im Repository; ich habe nur einzelne gesichtet.

## 6. Nachlauf der Gesamtsuite nach den Korrekturen

Nach allen Korrekturen (HEAD `bce78bf1`) erneut gefahren, jeweils isoliert, `--workers=1`, 0 fehlgeschlagen:

| Lauf | Ergebnis |
| --- | --- |
| Suite 360x740 | 58 bestanden, 217 übersprungen |
| Suite 390x844 | 114 bestanden, 161 übersprungen |
| Suite 768x1024 | 52 bestanden, 223 übersprungen |
| Suite `v4-visuell` (375 und 1280, Hell/Dunkel) | 13 bestanden |
| Suite 1024x768 | **nicht vollständig nachgelaufen**: auf Wunsch der Koordination (Browser-Slot für einen anderen Lauf) nach 57 von 275 Tests abgebrochen (Exit 143), bis dahin kein Fehlschlag. Der vollständige Lauf vor den Korrekturen (237 bestanden, 0 fehlgeschlagen) bleibt der letzte vollständige Stand; die späteren Änderungen betreffen nur Barrierefreiheit und Texte |
| Vitest (v4-3b-*, w3-abgleich, geraete-wp21, oberflaeche-render, entwuerfe-oberflaeche, ci-*, e2e-*, w247) | grün (zuletzt 291 und 204 Tests); `npm run pruefung:typen` grün; ESLint ohne Fehler (zwei Warnungen in `ablauf.jsx` bestanden schon vorher) |

Empfehlung: vor der Integration der Korrekturen den Lauf 1024x768 einmal vollständig wiederholen.
