# WP-21 Gerätematrix: Smartphone und Tablet für alle Rollen (Teil 1 und 2)

Teil 1 (Abschnitte 1 bis 8): Bildschirme. Teil 2 (Abschnitt 9): Bedienabläufe, Querformat, Tastatur, Hinweis „Für Tablet und Rechner ausgelegt“.

Stand: Branch `feature/wp-21-smartphone-s1` (Basis `origin/integration/release-v4`, 163dc491).
Akzeptanz laut `docs/acc45/work-packages.json`: „Kernaufgaben je Rolle ohne Querscrollen 360/390/430 px; Gerätematrix“. Prüfung dort: „Playwright-Viewports, Geräte“.
Dieser Teil liefert die Matrix, die Messung und die Korrekturen mit der größten Wirkung. WP-21 ist damit **nicht erledigt** (siehe Abschnitt 7).

## 1 Rollen und Kernaufgaben

Die Rollen stammen aus `src/lib/rollen.js` (ROLLEN) und `RECHTEMATRIX.md`. Eine eigene Kundenrolle gibt es im Code nicht: „Kunde“ ist der Betrieb (Mandant); die Rolle `kunde` ist nur ein älterer Zugangscode und wird wie die Leitung behandelt (`RECHTEMATRIX.md`, Abschnitt 1) — ohne `plan.publish` und ohne endgültige Krankmeldungsbestätigung (RB-3, Betreiberentscheidung 2026-11-11); Demo-Funktionen laufen über ausdrücklich zugewiesene Rollen. Die Kundensicht ist damit die der Organisationsleitung.

| Rolle (Id) | Fachbegriff | Oberfläche auf kleinen Geräten | Kernaufgaben (3 bis 5) |
|---|---|---|---|
| Mitarbeiter (`mitarbeiter`) | Beschäftigte | eigene Telefonansicht `MobilSchale` mit Reitern Heute, Mein Plan, Anliegen, Mehr; gilt für Beschäftigte im Schichtdienst auf jeder Breite | stempeln (Heute); eigenen Plan sehen (Mein Plan); Abwesenheit, Tausch, Wunsch beantragen (Anliegen, Blatt „Frei beantragen“); Konto und Einstellungen (Mehr) |
| Sub-Planer (`subplaner`) | Schichtverantwortung | Rechneransicht mit Seitenleiste als Schublade (bis 1024 px) und Leiste unten (Schichten, Anträge, Lage, Post, Krank) | eigene Schichten; Lagebild; Anträge entscheiden; Personaleinsatz der eigenen Einheit lesen; Tauschbörse |
| Planer (`planer`) | Planung | wie oben | Monatsplan planen und freigeben; Personaleinsatz; Anträge; Prüfung; Personal |
| Organisationsleitung (`leitung`) | Leitung, Kundenrolle | wie oben | Monatsplan; Anträge; Personal; Abrechnungsdaten; Betrieb (Einrichtung, Rechte) |
| Betriebsrat (`betriebsrat`) | Mitbestimmung, rein lesend | wie oben | Monatsplan lesen; Prüfung; Auswertung (Betriebsrat); Hilfe |
| Betreiber (`betreiber`) | Plattformbetrieb | Betreiberkonsole (Rechneransicht) | Mandanten; Rechnungen; Tarife |

## 2 Viewport-Matrix

| Gerät | Viewport (Breite x Höhe, CSS-px) | Bemerkung |
|---|---|---|
| Telefon klein | 360x740 | Hochformat |
| Telefon mittel | 390x844 | Hochformat |
| Telefon groß | 430x932 | Hochformat |
| Tablet hoch | 768x1024 | unter 820 px zeigt die Anwendung auf Ansichten außerhalb der Telefonliste den Hinweis „Für Tablet und Rechner ausgelegt“ |
| Tablet quer | 1024x768 | Seitenleiste als Schublade (Umbruch bei 1024 px) |

Die Zahlen stehen als Quelle in `src/ui/geraete.js` (`GERAETE_VIEWPORTS`, `UMBRUCH`, `ZIEL_MINDEST`); Skript und Test lesen sie von dort. Rechnerbreite (1280x800) wird nur als Regressionsprobe mitgeführt (Abschnitt 5).

## 3 Messverfahren (`pruefungen/browser/geraete-wp21.mjs`)

Lokal und von Hand, nicht Teil von CI: `npx vite build` und danach `npm run pruefung:geraete-browser`. Wegwerf-Server auf 127.0.0.1 mit Zufallsschlüssel und frischem Datenordner, Demo-Betrieb mit erfundenen Namen (86 Personen), keine echten Daten, keine Zugangsdatei der Staging-Umgebung. Browser: gebündeltes Playwright-Chromium (playwright-core 1.64.1), Viewport-Emulation mit Touch; keine echten Geräte.

Je Rolle, Viewport und Kernaufgabe:

1. Seite ohne Querscrollen: `document.documentElement.scrollWidth` und `document.body.scrollWidth` höchstens `window.innerWidth`.
2. Bereiche mit eigenem Querscroll (`overflow-x` auto oder scroll, Inhalt breiter als der Bereich) werden gezählt und benannt.
3. Zielgröße nach WCAG 2.5.8: sichtbare bedienbare Elemente (Schaltflächen, Links, Eingaben, Rollen button, tab, switch, checkbox, Fokusziele) mindestens 24x24 px; ein kleineres Ziel gilt als erfüllt, wenn sein 24-px-Kreis kein anderes Ziel berührt (Ausnahme „Abstand“); Satzlinks (inline) sind ausgenommen.
4. Hauptnavigation erreichbar: Telefonansicht: Leiste unten mit vier Reitern vollständig im Bild und mindestens 24 px; Rechneransicht bis 1024 px: Menütaste öffnet die Seitenleiste, die Seitenleiste lässt sich ohne Auswahl eines Eintrags wieder schließen (Abdunkelung, Escape oder freie Menütaste).
5. Merker „H“: die Seite zeigt „Für Tablet und Rechner ausgelegt“.

Nicht gemessen: Tastaturbedienung im Einzelnen, Vorlesesoftware, Textvergrößerung, Dialoge der Planungsansichten, echte Geräte (Safari, Android), Querformat der Telefone, Sicherheitsbereiche (Notch). Diese Punkte stehen als „noch nicht geprüft“.

Statuswörter in den Tabellen: **ok** = bereits ohne Querscrollen (Seite und innen); **B-i (n)** = Befund: Seite ohne Querscrollen, aber n Bereiche mit eigenem Querscroll; **Zn** = n Ziele unter 24 px; **H** = Hinweis „Für Tablet und Rechner ausgelegt“ sichtbar; **n.g.** = noch nicht geprüft. Eine Seite mit Querscrollen (Befund an der Seitenbreite) kam in keiner Zeile vor.

## 4 Messergebnis (Stand nach den Korrekturen dieses Teils)

Letzter vollständiger Lauf: 165 Zeilen (6 Rollen, 5 Viewports; je Rolle und Viewport die Hauptnavigation plus 3 bis 5 Kernaufgaben, zusammen 135 Aufgabenansichten).

| Messgröße | vor den Korrekturen | nach den Korrekturen |
|---|---|---|
| Aufgabenansichten mit Seite quer (scrollWidth größer als Fenster) | 0 von 135 | 0 von 135 |
| Hauptnavigation ohne Befund | 5 von 30 (nur die Telefonansicht der Beschäftigten; alle 25 Kombinationen der Rechneransicht: Seitenleiste nach dem Öffnen nicht schließbar) | 30 von 30 |
| Ansichten mit Zielen unter 24 px (nach Ausnahme „Abstand“) | 20 von 135 | 0 von 135 |
| Ansichten mit mindestens einem Bereich mit eigenem Querscroll | 44 von 135 | 38 von 135 (die Tabellen davon mit Fokus, Namen und Hinweis) |
| Ansichten mit Hinweis „Für Tablet und Rechner ausgelegt“ | 52 von 135 | 52 von 135 (unverändert, Abschnitt 6) |

### Ergebnis je Rolle, Kernaufgabe und Viewport (nach den Korrekturen)

#### Mitarbeiter (Beschäftigte, Telefonansicht)

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Heute: stempeln | ok | ok | ok | ok | ok |
| Mein Plan | B-i (1) | B-i (1) | B-i (1) | ok | ok |
| Anliegen: Abwesenheit, Tausch, Wunsch | ok | ok | ok | ok | ok |
| Antrag stellen (Blatt) | ok | ok | ok | ok | ok |
| Mehr: Konto, Einstellungen | ok | ok | ok | ok | ok |

#### Sub-Planer (Schichtverantwortung)

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Meine Schichten | ok | ok | ok | ok | ok |
| Lagebild | B-i (1) | B-i (1) | B-i (1) | B-i (1) | ok |
| Anträge entscheiden | ok | ok | ok | ok | ok |
| Personaleinsatz lesen | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) |
| Tauschbörse | ok + H | ok + H | ok + H | ok + H | ok |

#### Planer (Planung)

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Monatsplan (planen, freigeben) | ok | ok | ok | ok | B-i (1) |
| Personaleinsatz | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) |
| Anträge | ok | ok | ok | ok | ok |
| Prüfung | ok + H | ok + H | ok + H | ok + H | ok |
| Personal | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) |

#### Organisationsleitung (Leitung)

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Monatsplan (planen, freigeben) | ok | ok | ok | ok | B-i (1) |
| Anträge | ok | ok | ok | ok | ok |
| Personal | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) |
| Abrechnungsdaten | ok + H | ok + H | ok + H | B-i (1) + H | ok |
| Betrieb | B-i (1) + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | ok |

#### Betriebsrat

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Monatsplan lesen | ok | ok | ok | ok | B-i (1) |
| Prüfung | ok + H | ok + H | ok + H | ok + H | ok |
| Auswertung (Betriebsrat) | ok + H | B-i (1) + H | B-i (1) + H | B-i (1) + H | ok |
| Hilfe | ok | ok | ok | ok | ok |

#### Betreiber (Konsole)

| Kernaufgabe (Ansicht) | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 |
|---|---|---|---|---|---|
| Mandanten | ok + H | ok + H | ok + H | ok + H | ok |
| Rechnungen | ok + H | ok + H | ok + H | ok + H | ok |
| Tarife | ok + H | ok + H | ok + H | ok + H | ok |

Die Zeile „Heute: stempeln“ misst den Bildschirm der Stempeluhr (Ziele, Breite), nicht den Stempelvorgang selbst; der Vorgang ist noch nicht geprüft. Dasselbe gilt für alle Zeilen: gemessen sind Bildschirme, keine Bedienabläufe.

### Befunde und Behandlung

| Nr | Befund (gemessen) | Behandlung in diesem Teil |
|---|---|---|
| B1 | Rechneransicht, alle Rollen außer der Telefonansicht, 360 bis 1024 px: nach dem Öffnen deckt die Seitenleiste die Menütaste ab, es gibt weder Abdunkelung noch Escape; die geschlossene Leiste war nur per Verschiebung aus dem Bild genommen (Befund aus dem Quelltext, nicht per Tastaturprobe gemessen). Das betraf 25 von 25 Kombinationen. | behoben: Abdunkelung (`.seiten-abdunkelung`) zum Antippen, Escape schließt, geschlossene Leiste `visibility:hidden`; nachgemessen 30 von 30 |
| B2 | Auswahlkästchen der Sammelentscheidung in Anträge: 15x15 px (360, 430 und 768 px) | behoben: 24 px bis 1024 px (`.ziel-haken`) |
| B3 | Kontrollkästchen „Nächstes Mal nicht mehr anzeigen“ der Tour: Zeile 235x22 px (768 und 1024 px) | behoben: Mindesthöhe 24 px |
| B4 | Tabellen mit eigenem Querscroll ohne Tastaturzugang, Namen und Hinweis: Personaleinsatz (1179 px), Personal (1004 px), Lagebild (746 px), Auswertung Betriebsrat (835 px), Monatsplan (1151 px bei 1024 px) | geändert: `Scrollbereich` (Fokus, Region mit Namen, sichtbarer Hinweis bis 1024 px). Der Querscroll bleibt bestehen |
| B5 | Filterleisten (Anträge: Offen, Genehmigt, Abgelehnt, Alle; Personal: Einheiten) scrollten innen, Einträge standen hinter dem Rand | geändert: Umbruch bis 480 px wie bei WP-35 (`seg-umbruch`) |
| B6 | Mein Plan der Beschäftigten: Schnellfilter (Alle, Nur Dienste, Nur frei, Nachtdienste, Wochenende) 475 px in 324 px breitem Bereich | bewusst nicht geändert: im Quelltext ausdrücklich als wischbare Schnellfilter gebaut; die Schnellfilter sind alle erreichbar. Entscheidung für spätere Teile |
| B7 | Betrieb (Leitung), Rollen und Rechte: Tabelle 780 px bei 360 bis 768 px; Abrechnungsdaten bei 768 px: 792 px in 738 px | nicht geändert (Betrieb) bzw. WP-35 (Abrechnungsdaten bis 480 px gestapelt); als Befund eingetragen |
| B8 | Hinweis „Für Tablet und Rechner ausgelegt“ auf 52 Ansichten | bewusst unverändert, siehe Abschnitt 6 |

### Entscheidung zur Tabellendarstellung (Operatorfrage offen)

`wp40-fragen.md` Frage 6 (Kartenansicht statt Tabellenscroll) ist nicht bestätigt und bleibt unbeantwortet. Gewählt ist die konservative, zugängliche Variante: eigener Querscroll im Datenbereich (zulässig für Datentabellen nach WCAG 1.4.10), per Tastatur fokussierbar mit sichtbarem Fokusrahmen (2.4.7), mit Namen als Region und mit einem sichtbaren Hinweis unter der Tabelle. Karten bzw. Stapelung werden nur dort verwendet, wo sie schon das etablierte Muster sind (Abrechnungsdaten, WP-35; Filterleisten mit `seg-umbruch`).

## 5 Regression Rechneransicht

Probe bei 1280x800 für Planer und Leitung (Monatsplan, Personaleinsatz, Personal, Anträge): Bereichsleiste oben mit 6 Bereichen, keine Abdunkelung, kein sichtbarer Querscroll-Hinweis, Seitenbreite gleich Fensterbreite: 8 von 8 ohne Befund. Die Stilregeln für Seitenleiste, Abdunkelung und Hinweis gelten nur bis 1024 px (`pruefungen/geraete-wp21.test.js` prüft, dass außerhalb dieses Blocks keine Seitenleistenregel steht).

## 6 Hinweis „Für Tablet und Rechner ausgelegt“

Der Hinweis (`src/App.jsx`, Liste `MOBIL`) bleibt in diesem Teil an allen Ansichten außerhalb der Liste bestehen, auch an denen, die gemessen ohne Querscrollen und ohne kleine Ziele bleiben (Tauschbörse, Prüfung, Betreiberkonsole). Grund: Die Messung deckt Bildschirme, nicht ganze Bedienabläufe ab, und die Akzeptanz „Kernaufgaben je Rolle“ ist für Planung, Leitung und Betriebsrat noch nicht erfüllt (Bereiche mit eigenem Querscroll, Dialoge ungeprüft). Kandidaten für das Entfernen in einem späteren Teil: Tauschbörse, Prüfung, Betreiber Mandanten, Rechnungen und Tarife, Hilfe.

## 7 Offen für spätere Teile (Stand Teil 1; der Stand nach Teil 2 steht in Abschnitt 9.7)

- Querformat der Telefone und echte Geräte (iOS Safari, Android Chrome), Sicherheitsbereiche.
- Bedienabläufe statt Bildschirme: Plan freigeben, Tag öffnen und Abweichung setzen, Antrag entscheiden, Schichtübergabe, Krankmeldung, Postfach, Tour.
- Kartenansicht für Planungstabellen (Operatorentscheidung zu Frage 6), Mein Plan Schnellfilter (B6), Betrieb Rollen und Rechte (B7).
- Tastatur- und Vorlesesoftwareprobe der neuen `Scrollbereich`-Regionen und der Seitenleiste (Fokus beim Öffnen und Schließen).
- Hinweis „Für Tablet und Rechner ausgelegt“ ansichtsweise zurücknehmen (Abschnitt 6).
- Zielgrößen bei Textvergrößerung, Dunkelmodus und Kontrastmodus.

## 8 Nachweise

- Test ohne Browser: `npm run pruefung:geraete` (`pruefungen/geraete-wp21.test.js`), Teil der Kette `pruefung`.
- Messung: `npm run pruefung:geraete-browser` (manuell, Abschnitt 3); Umgebungsvariablen `WP21_ROLLEN`, `WP21_VIEWPORTS`, `WP21_JSON`, `WP21_BILDER`, `WP21_KANAL` (msedge statt Chromium).

## 9 Teil 2: Bedienabläufe, Querformat, Tastatur (Stand: Branch `feature/wp-21-smartphone-s2`)

Teil 1 maß Bildschirme. Teil 2 führt die Kernaufgaben je Rolle tatsächlich aus und misst sie an acht Viewports: die fünf der Matrix (Abschnitt 2) und die drei Querformate der Telefone 740x360, 844x390 und 932x430. WP-21 ist auch damit **nicht erledigt** (Abschnitt 9.7).

### 9.1 Messverfahren (`pruefungen/browser/geraete-wp21-ablaeufe.mjs`)

Lokal und von Hand, nicht Teil von CI: `npx vite build` und danach `npm run pruefung:geraete-ablaeufe-browser` (Umgebung: `WP21_ROLLEN`, `WP21_VIEWPORTS`, `WP21_AUFGABEN`, `WP21_JSON`, `WP21_BILDER`, `WP21_DIST`, `WP21_SONDEN=0`). Gleiche Sicherheitsgrenzen wie Abschnitt 3: Wegwerf-Server auf 127.0.0.1, Zufallsschlüssel, frischer Datenordner, erfundene Personen, keine Zugangsdatei der Staging-Umgebung. Der Demo-Betrieb wird lokal erzeugt und dem Server übergeben (die Betreibersicht enthält keinen Dienstplan); damit die Schichtübergabe messbar ist, bekommt der Wegwerf-Betrieb zusätzlich das Paket „pflege“. Je Aufgabe eine frische Sitzung; Stempeln mit Erfolg verbraucht den Tag der Person, deshalb je Viewport eine eigene Person mit Dienst heute.

Je Aufgabe gilt als **bestanden**, wenn der Ablauf bis zum Ergebnis gelingt (Ergebnistext, Zustand) und zugleich: jedes getippte Ziel erreichbar (scrollbar, nicht verdeckt, ganz im Bild), mindestens 24 x 24 px, die Seite nicht breiter als das Fenster und keine Ziele unter 24 px (Ausnahme „Abstand“ wie in Abschnitt 3). Gemessen werden Taps, kleinstes getipptes Ziel, Innenscroll-Bereiche und der Hinweis „Für Tablet und Rechner ausgelegt“. Aufgaben ohne Ergebnis (Berechtigung fehlt) stehen als nicht bestanden mit Grund da.

Aufgaben: Beschäftigte (Telefonansicht): stempeln, stempeln mit Absage des Servers (Fehlertext), eigenen Plan sehen und Tausch suchen, Abwesenheit beantragen, Antrag mit Ende vor Beginn, Krankmeldung, Mehr. Schichtverantwortung: Meine Schichten, Lagebild, Anträge entscheiden, Tag öffnen (im Lagebild), Schichtübergabe, Krankmeldung (Leiste unten), Tauschbörse (Gesuch einstellen). Planung: Tag öffnen, Anträge entscheiden, Schichtübergabe, Krankmeldung, Tauschbörse, Prüfung, Personaleinsatz, Personal. Leitung: Plan freigeben, Anträge, Tag öffnen, Krankmeldung, Tauschbörse, Abrechnungsdaten, Betrieb (Rollen und Rechte). Betriebsrat: Monatsplan mit Tag öffnen, Prüfung, Auswertung, Hilfe. Betreiber: Mandanten (mit Öffnen), Rechnungen, Tarife. Zusammen 36 Aufgaben je Viewport, 288 Läufe.

### 9.2 Ergebnis vorher und nachher

| Messgröße (288 Läufe, 8 Viewports) | vorher (Stand integration/release-v4, c8c643fd) | nachher |
|---|---|---|
| Aufgaben bestanden | 210 | 274 |
| Läufe mit Seite quer (scrollWidth größer als Fenster) | 0 | 0 |
| Läufe mit Zielen unter 24 px | 43 | 0 |
| Läufe mit Hinweis „Für Tablet und Rechner ausgelegt“ | 90 | 65 |
| Läufe mit mindestens einem Bereich mit eigenem Querscroll | 50 | 51 (alle als benannter Scrollbereich mit Fokus, bis auf die Schrittleiste der Betreiber-Mandantenansicht) |
| Tastatur- und Vorlesesoftware-Probe (28 Prüfungen) | 23 bestanden | 28 bestanden |
| Kleinstes getipptes Ziel (Breite x Höhe) | 33 x 34 px | 33 x 34 px |

Die 14 nicht bestandenen Läufe nachher sind zwei Befunde, die nicht an der Darstellung liegen: B16 (Plan freigeben, 8 Läufe) und B17 (Krankmeldung der Schichtverantwortung, 6 Läufe). Die 78 nicht bestandenen Läufe vorher: Meldungsstreifen mit Schaltfläche 75 x 16 px 40, Absage ohne Live-Region 8, Ende vor Beginn ohne Fehlertext 8, Plan freigeben 8, Krankmeldung Schichtverantwortung 6, Schnellfilter 3, Schalter 40 x 23 px 3, Schließen verdeckt 2. „Ok n“ steht für bestanden mit n Taps.

#### Ergebnis je Rolle, Aufgabe und Viewport (nachher)

| Rolle | Aufgabe | 360x740 | 390x844 | 430x932 | 768x1024 | 1024x768 | 740x360 | 844x390 | 932x430 |
|---|---|---|---|---|---|---|---|---|---|
| mitarbeiter | Stempeln (Einstempeln, Ausstempeln) | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| mitarbeiter | Stempeln: Fehlertext bei Absage | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| mitarbeiter | Eigenen Plan sehen, Tausch suchen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| mitarbeiter | Abwesenheit beantragen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| mitarbeiter | Antrag mit Ende vor Beginn | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| mitarbeiter | Krankmeldung | ok 4 | ok 4 | ok 4 | ok 4 | ok 4 | ok 4 | ok 4 | ok 4 |
| mitarbeiter | Mehr: Konto | ok 1 | ok 1 | ok 1 | ok 1 | ok 1 | ok 1 | ok 1 | ok 1 |
| subplaner | Meine Schichten | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| subplaner | Lagebild lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| subplaner | Anträge entscheiden | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| subplaner | Tag öffnen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| subplaner | Schichtübergabe | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| subplaner | Krankmeldung (Leiste unten) | **nicht bestanden** | ok 3 | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | ok 3 |
| subplaner | Tauschbörse | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| planer | Tag öffnen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| planer | Anträge entscheiden | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| planer | Schichtübergabe | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| planer | Krankmeldung (Leiste unten) | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| planer | Tauschbörse lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| planer | Prüfung lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| planer | Personaleinsatz lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| planer | Personal lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| leitung | Plan freigeben | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** | **nicht bestanden** |
| leitung | Anträge entscheiden | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| leitung | Tag öffnen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| leitung | Krankmeldung (Leiste unten) | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| leitung | Tauschbörse lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| leitung | Abrechnungsdaten lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| leitung | Betrieb: Rollen und Rechte | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| betriebsrat | Monatsplan lesen, Tag öffnen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| betriebsrat | Prüfung lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| betriebsrat | Auswertung (Betriebsrat) lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| betriebsrat | Hilfe lesen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| betreiber | Mandanten ansehen | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 | ok 3 |
| betreiber | Rechnungen ansehen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |
| betreiber | Tarife ansehen | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 | ok 2 |

„ok n“: bestanden mit n Taps. „nicht bestanden“: Plan freigeben (B16) und Krankmeldung der Schichtverantwortung an Tagen mit Dienst (B17).

### 9.3 Befunde und Behandlung

| Nr | Befund (gemessen) | Behandlung |
|---|---|---|
| B9 | „Rückgängig“ im Meldungsstreifen der Rechneransicht 75 x 16 px (Anträge entscheiden bei Schichtverantwortung, Planung, Leitung; Schichtübergabe abschließen), 40 von 40 Läufen bei allen acht Viewports | behoben: mindestens 24 px, bis 1024 px 36 px (`.toast button`) |
| B10 | Meldungen der Telefonansicht (z. B. „Stempel abgelehnt: …“) ohne Live-Region: Vorlesesoftware meldet sie nicht (8 von 8). Der abgelehnte Stempel bleibt als Eintrag mit „Erneut senden“ und „Zur Kenntnis“ stehen (dort Live-Region vorhanden) | behoben: Live-Region steht immer im Dokument, der Text kommt hinein |
| B11 | Abwesenheitsantrag auf dem Telefon mit Ende vor Beginn: das Blatt schließt, kein Fehlertext, der Antrag geht ab (8 von 8). Die Rechneransicht prüfte das schon | behoben: dieselbe Prüfung für beide (`src/lib/antragpruefung.js`), Fehlertext im Blatt (`role="alert"`), Blatt bleibt offen, Feld `aria-invalid` |
| B12 | Mein Plan, Schnellfilter 475 px: bei 360 px 3 von 5, bei 390 und 430 px 4 von 5 Filter ohne Wischen im Bild (B6 aus Teil 1) | behoben: Umbruch bis 560 px (`.reiterreihe-umbruch`); ab 768 px passten sie schon (5 von 5) |
| B13 | Tastaturprobe Seitenleiste (390 und 1024 px): nach dem Öffnen blieb der Fokus auf der Menütaste unter der Leiste, die Menütaste hatte kein `aria-controls` (je 2 von 2) | behoben: Fokus auf den aktuellen Eintrag beim Öffnen, zurück zur Menütaste beim Schließen (Escape, Abdunkelung, Auswahl), `aria-controls` |
| B14 | Querformat: Meldungsstreifen der Telefonansicht verdeckt „Schließen“ der Krankmeldung (844x390, 932x430); Schalter 40 x 23 px im Monatsplan bei 932x430 (Planung, Leitung, Betriebsrat) | behoben: Streifen nimmt keine Eingaben an (`pointer-events:none`); Schalter bis 1024 px 24 px hoch |
| B15 | Betrieb, Rollen und Rechte 780 px und Abrechnungsdaten 792 px in 738 px (B7 aus Teil 1) | geändert: beide Tabellen als benannter Scrollbereich mit Fokus und Hinweis; die Stapelung der Abrechnungsdaten bis 480 px (WP-35) bleibt |
| B16 | **Plan freigeben ist keiner Rolle möglich:** `src/ansichten/freigabeleiste.jsx` zeigt die Schaltfläche nur bei dem Recht `plan.publish`; dieses Recht steht in keiner Rolle der Rechtematrix (`MATRIX_STD` in `src/lib/rollen.js`, auch nicht im Demo-Betrieb). Gemessen: Leitung, 8 von 8 Läufen, Schaltfläche fehlt. Der Server nähme die Freigabe von Planung und Leitung an (`server/lib/rechte.mjs`, `freigabenZusammen`). Dieselbe Prüfung in `tagesaufgaben` (`fachlogik.js`) ist damit ebenfalls wirkungslos | **erledigt mit RB-1** (Betreiberentscheidung 2026-11-11): `plan.publish` steht im Katalog bei Leitung und Planung, als festes Recht unabhängig von `m.matrix`; der Server prüft es auf jedem Freigabeweg (`RECHTEMATRIX.md` §2, `pruefungen/rb1-plan-publish.test.js`) |
| B17 | **Krankmeldung der Schichtverantwortung** (Leiste unten, eigene Person): an Tagen mit eigenem Dienst (Hinweis „Lücke 1 von 1“) weist der Server die Änderung nach dem Absenden ab, es erscheint das Band „Diese Änderung ist mit deiner Rolle nicht zulässig … Keine Schreibberechtigung“ und das Blatt schließt sich (6 von 6 Läufen); an Tagen ohne Dienst gelingt sie (2 von 2) | **erledigt mit RB-2** (Betreiberentscheidung 2026-11-11). Ursache: Die Oberfläche schrieb zur Krankmeldung Mitteilungen an Planung und Leitung, die außerhalb des Bereichs der Schichtverantwortung liegen (`nachrichten: Dieser Eintrag ist über diesen Zugang nicht möglich`). Jetzt meldet die Schichtverantwortung über `POST /api/krankmeldung` (Status „eingegangen“), ohne Mitteilungen aus der Oberfläche; wirksam wird die Meldung mit der endgültigen Bestätigung durch Planung oder Leitung. Nachweis: `pruefungen/rb2-krankmeldung.test.js` („B17“) |

Nicht behoben und nicht entschieden: die Tabellen bleiben beim bewährten, zugänglichen Querscroll im Datenbereich; eine Kartenansicht (`wp40-fragen.md` Frage 6) ist nicht bestätigt und wurde nicht gebaut. Die Fragen in `wp40-fragen.md` sind unverändert.

### 9.4 Querformat (740x360, 844x390, 932x430)

Alle Aufgaben mit Ausnahme B16 und B17 bestehen in den drei Querformaten wie im Hochformat. Gemessen: Das Blatt „Frei beantragen“ und das Tagesblatt sind höher als das Fenster und scrollen (Tagesblatt 813 px in 360, 390 und 430 px Höhe; Blatt Mein Plan 396 px in 430 px Höhe), die Schaltflächen bleiben erreichbar. Die Reiterleiste der Telefonansicht (72 px) bleibt im Bild, kein getipptes Ziel war verdeckt. Bei 844 px und 932 px Breite gilt die Rechneransicht (Raster, kein Tablet-Hinweis); dort sind die Tageszellen 33 x 44 px.

### 9.5 Tastatur- und Vorlesesoftware-Probe (automatisiert, 28 Prüfungen, 390 und 1024 px)

Seitenleiste: Menütaste mit `aria-expanded` und `aria-controls`; geschlossen erreicht Tab keinen Eintrag; geöffnet liegt der Fokus in der Leiste, sie heißt „Hauptnavigation“; Escape schließt und der Fokus kehrt zur Menütaste zurück. Scrollbereich (Personaleinsatz): Region mit Namen und `tabindex=0`, Fokusrahmen mindestens 2 px, Pfeiltaste scrollt (0 auf 80 px), sichtbarer Hinweis bis 1024 px. Tagesblatt: `role="dialog"`, `aria-modal`, Name, Fokus darin, Escape schließt. Telefonansicht: Reiterleiste benannt mit einem `aria-current`, Blatt „Frei beantragen“ als Dialog, Escape schließt und der Fokus kehrt zum Auslöser zurück, Live-Region für Meldungen. Vorher 5 Prüfungen nicht bestanden (B10, B13), nachher 28 von 28. Keine Vorlesesoftware im Einsatz: geprüft sind Rollen, Namen und Zustände im Dokument, nicht das gesprochene Ergebnis.

### 9.6 Hinweis „Für Tablet und Rechner ausgelegt“ zurückgenommen

Die Liste steht jetzt in `src/ui/geraete.js` (`TELEFON_ANSICHTEN`, `TELEFON_ANSICHTEN_BETREIBER`, `telefonTauglich`); ein Test prüft, dass jede Ansicht ohne Hinweis in diesem Abschnitt steht. Zurückgenommen nur für Ansichten, deren Kernaufgaben in allen acht Viewports bestanden haben, ohne Ziele unter 24 px und ohne Bereich mit eigenem Querscroll:

- `boerse` (Tauschbörse): Schichtverantwortung Gesuch einstellen und „Ich übernehme“ (8 von 8), Planung und Leitung lesen (je 8 von 8); 2 bis 3 Taps.
- `pruef` (Prüfung): Planung und Betriebsrat lesen (je 8 von 8), 2 Taps.

Unverändert mit Hinweis, obwohl die Aufgabe bestanden hat: Betreiber Mandanten, Rechnungen, Tarife (nur Ansehen gemessen, Rechnungen und Tarife mit leeren Listen im Wegwerf-Betrieb; die Schrittleiste der Mandantenansicht scrollt unbenannt quer, 724 px), Personaleinsatz und Personal (Tabellen mit Querscroll), Abrechnungsdaten, Betrieb, Übergabe. Übrige Ansichten sind nicht gemessen und behalten den Hinweis. `hilfe` und `rechtliches` standen schon in der Liste.

### 9.7 Offen für spätere Teile

- B16 und B17 (Rechte; Operatorentscheidung).
- Kartenansicht für Planungstabellen (Frage 6 offen); Schrittleiste der Betreiber-Mandantenansicht.
- Echte Geräte (iOS Safari, Android Chrome), Sicherheitsbereiche (Notch), Textvergrößerung, Dunkelmodus und Kontrastmodus, Vorlesesoftware im Einsatz.
- Weitere Ansichten (Schichtübergabe, Personal, Betreiber) auf Aufgaben mit Inhalt prüfen, bevor der Hinweis fällt.
- Stempeln bei langsamem Server: nach „Einstempeln“ steht die Schaltfläche auf „Wird gespeichert …“, bis der Server geantwortet hat; unter Last auf dem Wegwerf-Server dauerte das länger als 6 s (erste Messläufe liefen deshalb in die Zeitüberschreitung, die Messung wartet jetzt bis 45 s). Das Verhalten der Anwendung ist unverändert.

### 9.8 Nachweise Teil 2

- Test ohne Browser: `npm run pruefung:geraete-ablaeufe` (`pruefungen/geraete-wp21-ablaeufe.test.js`), Teil der Kette `pruefung` und der CI.
- Messung: `npm run pruefung:geraete-ablaeufe-browser` (manuell); Regression der Teil-1-Messung (`npm run pruefung:geraete-browser`) nach den Änderungen: 173 von 173 Zeilen ohne Befund, 0 Zeilen mit Zielen unter 24 px.

## 10 Teil 3: Abläufe gerendert, je Viewport (Stand: Branch `feature/wp21-teil3-ablaeufe`)

Teil 3 ergänzt die Browsermessung aus Abschnitt 9 um einen Nachweis ohne Browser, der in der CI läuft: `npm run pruefung:geraete-ablaeufe-render` (`pruefungen/geraete-wp21-ablaeufe-render.test.js`, 67 Prüfungen). Die echten Komponenten werden mit `react-dom/server` gerendert, die echten Stilregeln der Anwendung (`bauStyles`) werden für jede Viewportbreite ausgewertet (`max-width` und `min-width`). Viewports: ab Teil 4 alle acht der Matrix (360x740, 390x844, 430x932, 768x1024, 1024x768 und quer 740x360, 844x390, 932x430); Teil 3 deckte nur 360x740, 390x844, 768x1024 und 844x390 ab. Das ist weiterhin kein Browser- und kein Gerätenachweis (10.2).

### 10.1 Was die automatische Prüfung belegt

| Ablauf | Belegt je Viewport |
|---|---|
| Stempeln (Telefonansicht) | Hauptaktion „Einstempeln“ steht im Dokument und ist nicht gesperrt; Fläche volle Breite, 56 px hoch (über 44 px); keine feste Breite über dem Viewport |
| Plan freigeben | Schaltfläche nur bei Leitung und Planung (RB-1, RB-3), nicht bei Schichtverantwortung, Beschäftigten, Betriebsrat; die Leiste bricht um (`flex-wrap`) |
| Tag öffnen | Tagesblatt rendert als Dialog (`role="dialog"`, `aria-modal`) mit Dienstreitern für Planung und Schichtverantwortung; das Blatt hat nach Stilregel 100 % Breite |
| Schichtübergabe | Felder und Schaltflächen im Dokument; Kopfzeile (Einheit, Datum, Dienst) bricht um |
| Krankmeldung | Hauptaktion „Krank melden“ vorhanden; Planung und Leitung „wirkt sofort“ (endgültig), Schichtverantwortung und Beschäftigte nur vorläufig (RB-2) |
| RB-5 Klärungsmarker | sichtbar nur für Planung, Leitung und die zuständige Schichtverantwortung; nicht für Beschäftigte, Betriebsrat, Schichtverantwortung eines anderen Bereichs |
| Seite insgesamt | bis 560 px Umbruch der Schaltflächen und der Schnellfilter; bis 1024 px Seitenleiste außerhalb des Bildes und `margin-left: 0`; Scrollbereiche innen (`max-width: 100%`); Meldungsstreifen und Schalter mindestens 24 px (`ZIEL_MINDEST`), Planzelle auf dem Telefon 44 px |

Die Zielregel des Repositorys ist `ZIEL_MINDEST` = 24 px (WCAG 2.5.8); 44 px gilt dort, wo der Quelltext es setzt (Planzelle bis 560 px, Stempelfläche 56 px, Tippflächen im Telefonblatt) und wird dort geprüft.

### 10.2 Was diese Prüfung nicht belegt

- Tatsächliches Layout, Antippen, Verdeckung und Seitenbreite (`scrollWidth`) im Browser: das misst weiter `geraete-wp21-ablaeufe.mjs`. Teilwiederholung der Browsermessung nach RB-1 und RB-2 (Microsoft Edge, nur 390x844 und 844x390, 12 Läufe, Wegwerf-Betrieb): Leitung Plan freigeben 2 von 2 bestanden (B16 behoben; Taps 3, kleinstes Ziel 48x44, keine Seite quer, keine Ziele unter 24 px); Leitung Krankmeldung 2 von 2; Planung Schichtübergabe 2 von 2 und Krankmeldung 2 von 2. **Zuvor nicht bestanden, jetzt geklärt und behoben (WP-21-SV):** Schichtverantwortung Schichtübergabe 0 von 2 und Krankmeldung 0 von 2. Beides hatte dieselbe Ursache und war weder ein Rechtefehler noch ein Messfehler: Die Rechtematrix gibt der Schichtverantwortung Übergaben der eigenen Einheit (`plan.edit.unit`), die Navigation bot sie ihr an (Test belegt es, auch vor der Korrektur), und der Server prüft das Recht eigenständig. Es stürzte aber die Startseite ab, wenn die Person gestern einen Nachtdienst hatte, nicht eingestempelt war und das Dienstende höchstens vier Stunden zurücklag (`stempelVorgang` liefert dann `vortag: true` mit `st: null`; `tagesaufgaben`, `MHeute` und die Dienstkarte lasen `st.start`: „Cannot read properties of null (reading start)“). Die Anwendung zeigte die Fehlerseite, damit weder Navigation noch Leiste unten; die Zeitüberschreitung beim Warten auf „Krank“ war die Folge. Der Fehler hing an der Uhrzeit der Messung und betraf jede Person mit offenem Nachtdienst von gestern, nicht nur die Schichtverantwortung. Behoben: bei fehlendem Beginn steht „Nachtdienst von gestern ohne Einstempeln“ und die Aufgabe „Dienstende stempeln“ (Nachweis `pruefungen/geraete-wp21-sv-uebergabe.test.js`, mit Navigation je Rolle, auch negativ für Beschäftigte und Betriebsrat). Wiederholung im Browser nach der Korrektur (Microsoft Edge, 390x844 und 844x390): Schichtübergabe 2 von 2 und Krankmeldung 2 von 2 (je 3 Taps, kleinstes Ziel 48x44, keine Seite quer). Die übrigen sechs Viewports und weitere Aufgaben wurden nicht neu gemessen; ein erster Versuch mit allen Viewports lief in die Zeitüberschreitung. Die Zahlen für B16 und B17 in Abschnitt 9 stammen aus der Zeit vor RB-1 und RB-2; der Nachweis der Rechte steht in `rb1-plan-publish.test.js`, `rb2-krankmeldung.test.js`, `rb5-klaerung.test.js`.
- Echte Geräte (iOS Safari, Android Chrome), Notch und Sicherheitsbereiche, Textvergrößerung, Dunkel- und Kontrastmodus, Vorlesesoftware im Einsatz.
- Die Hinweisliste ändert sich in diesem Teil nicht (10.3).

### 10.3 Hinweis „Für Tablet und Rechner ausgelegt“

Keine neue Ansicht wird zurückgenommen: Der Hinweis fällt nur nach einer bestandenen Browsermessung an allen acht Viewports (Abschnitt 9.6), und die erneute Messung liegt nicht vor. Die gerenderte Prüfung allein genügt dafür nicht. Ein Test hält die Liste in `TELEFON_ANSICHTEN` und diesen Beleg gleich:

<!-- TELEFON_ANSICHTEN: meine, plan, antraege, lage, hilfe, rechtliches, boerse, pruef, uebergabe, zeitachse, einsatz, jahr, bereitschaft, notrufe, offene, aushang, wuensche, selbstplan, sonder, planstand, untergrenzen, belastung, mittel, buch, einstellungen, quals, nachweise, personal, kompetenzen, einarbeitung, verteilung, abrechnung, dienste, datenschutz, mitnahme, nachweis, belastbarkeit, start, ablauf, handbuch, folge, lenkzeiten, brauswertung, betrieb, module, modulplan, brmodule, einrichtung -->
<!-- TELEFON_ANSICHTEN_BETREIBER: mandanten, neu, rechnungen, zweifaktor, selbststarts, demos, adressen, tarife, rechner, grosskunden, rabatte, einrichtungszugriff, pakete, meldungen, sicherungen, datenschutzbetreiber, loeschbuch, rueckmeldungen, dienstmodelle, kikosten -->

Ansichten ohne Hinweis: `meine`, `plan`, `antraege`, `lage`, `hilfe`, `rechtliches`, `boerse`, `pruef` (Belege Abschnitt 9.6). Betreiberkonsole: keine.

Stand 17.12.2026 (Teil 6, Abschnitt 12): zusätzlich 35 Ansichten ohne Hinweis, Belege in Abschnitt 12; die Marke oben nennt die vollständige Liste.

### 10.4 Schnellfilter „Mein Plan“

Der Schnellfilter war bereits in Teil 2 festgelegt und umgesetzt (B12, Abschnitt 9.3): Umbruch bis 560 px statt Innenscroll. Teil 3 hat dafür nichts hinzugefügt; der Umbruch wird je Viewport in der gerenderten Prüfung mitgeprüft (aktiv bei 360 und 390 px, nicht aktiv bei 768 und 844 px). Die Kartenansicht für Planungstabellen bleibt nicht gebaut (Operatorfrage wp40-6).

### 10.5 Weiter offen

vollständige Browsermessung an allen acht Viewports, echte Geräte, Vorlesesoftware, Kartenansicht (wp40-6), Rücknahme des Hinweises für weitere Ansichten nach Messung.

## 11 Teil 5: Bedienabläufe an allen acht Viewports im Browser (P7, 10.12.2026)

Messung mit `pruefungen/browser/geraete-wp21-ablaeufe.mjs` über `werkzeug/isoliert.sh` (Chromium, Loopback, Wegwerfserver mit Demobestand aus erfundenen Personen), alle sechs Rollen, alle acht Viewports (360x740, 390x844, 430x932, 768x1024, 1024x768, 740x360, 844x390, 932x430), 288 Läufe, dazu 28 Tastatur- und Lesesonden.

- Erster Lauf: 273 von 288 bestanden. Sonden 28 von 28.
- Befunde und Behebung:
  - 8 Läufe Mitarbeiter „Plan, Tausch suchen“: Messskript veraltet (Reiter heißt „Plan“, Mein Plan startet in der Wochenansicht, das Tauschgesuch hat die Rückfrage „Jetzt veröffentlichen“). Skript angepasst; die Prüfung wurde dabei nicht gelockert, der Ablauf endet weiter mit der Meldung „Tauschgesuch eingestellt“. Danach 8 von 8.
  - 5 Läufe Planung und Schichtverantwortung „Schichtübergabe“: die Marken „Übergabe fehlt“ (`button.uv-pill`) waren 23 px hoch (Ziel unter 24 px). Behoben in `src/ansichten/schichtuebergabe.jsx` (`minHeight: 32`). Danach Planung und Schichtverantwortung je 8 von 8.
  - 2 Läufe Mitarbeiter „Stempeln“ (768x1024, 1024x768): Neuzeichnen während der Messung („not attached“); Messung wiederholt jetzt einmal wie schon der Klick. Danach 8 von 8.
- Ergebnis: alle Abläufe (Stempeln, Plan freigeben, Tag öffnen, Übergabe, Krankmeldung, Antrag, Tauschgesuch, Konto) an allen acht Viewports bestanden: keine Seite quer, keine Ziele unter 24 px, kein verdecktes Ziel. Regressionslauf `geraete-wp21.mjs`: 114 von 114 Zeilen ohne Befund.
- Nicht gemessen: axe-Prüfung dieser Abläufe (nicht Teil des Messskripts), Startsaldo und Kontobeginn über das Konto hinaus (Ablauf „Mehr: Konto“ liest nur), echte Geräte, Vorlesesoftware und Kartenansicht bleiben offen (10.5).

## 12 Teil 6: Telefonfreigabe weiterer Ansichten (17.12.2026, Branch `lokal/phase-e-aktiv`)

Ziel: so viele der bisher mit dem Hinweis „Für Tablet und Rechner ausgelegt“ versehenen Ansichten telefontauglich machen und freigeben. Freigegeben wird nur, was in der Messung an **acht Viewports** (360x740, 390x844, 430x932, 768x1024, 1024x768, 740x360, 844x390, 932x430) besteht. Die Liste steht in `src/ui/geraete.js` (`TELEFON_ANSICHTEN`); der Marker in Abschnitt 10.3 und die Belege hier halten sie gleich (Test `pruefungen/telefon-freigabe.test.js`).

### 12.1 Messverfahren

1. **Rundlauf über alle Navigationsansichten** (`e2e/ansichten-rundlauf-200.spec.mjs`, synthetischer Pflegebetrieb mit 200 Personen, fünf Rollen, feste Uhr, `werkzeug/isoliert.sh`, Loopback): mit `E2E_RUNDLAUF_FENSTER=390x844` und `360x740` sowie `E2E_RUNDLAUF_STRENG=1`. Streng heißt zusätzlich zur bisherigen Prüfung (Seite quer, über dem Fensterrand, beschnittener Text, Absturz, leere Fläche): Ziele unter 24 px (WCAG 2.5.8), Tippziele unter 32 px Kürzerseite oder unter 36 px Längsseite, Eingabefelder unter 36 px Höhe, gekürzter Text ohne Volltext, verdecktes unterstes Element, Kontrast (axe-core, Regel `color-contrast`, ohne Beschränkung der Rolle) und jeder Bereich mit eigenem Querscroll (benannte Region oder unbenannt). Aufruf (der npm-Befehl reicht die Variablen nicht durch, deshalb direkt): `werkzeug/isoliert.sh --env E2E_RUNDLAUF_FENSTER --env E2E_RUNDLAUF_STRENG … -- node e2e/ansichten-rundlauf-lauf.mjs --workers=1 --trace off`.
2. **Bedienmessung an acht Viewports** (`pruefungen/browser/geraete-wp21-ablaeufe.mjs`, Demo-Betrieb aus erfundenen Personen, frischer Server je Lauf, `werkzeug/isoliert.sh`): neue Aufgaben `tel-…` öffnen die Ansicht über die Seitenleiste und messen sie (Seite quer, Ziele unter 24 px, Hindernisse beim Antippen, Bereiche mit Innenscroll); dazu die Bedienaufgaben „Wunschtag antippen“, „Feld im Personaleinsatz antippen“, „Jahresansicht auf Tabelle umschalten“, „Person im Personal öffnen (Personalakte als Blatt)“. Je Zugang höchstens 20 Sitzungen, deshalb mehrere Läufe je Viewport (Gruppen A bis E); die Läufe je Viewport laufen parallel, jeder im eigenen Netz-Namensraum. Die Variablen heißen unter der Isolation `E2E_WP21_…` (`WP21_…` gilt weiter).

### 12.2 Befunde und Behandlung

| Nr | Befund (gemessen bei 390 und 360 px) | Behandlung |
|---|---|---|
| T1 | Umschaltgruppen (`.seg`: Einheit, Dienst, Darstellung) scrollten innen und versteckten Optionen (Übergabe, Personaleinsatz, Jahresansicht, Personal, Schichtfolge …), unbenannt | behoben: Umbruch bis 820 px (`geraeteStil`) |
| T2 | Personaleinsatz: 31 Tagesspalten neben einer 240 px breiten Namensspalte, bei 390 px blieben 130 px für die Tage; Zellen 29 px breit | behoben: bis 560 px je Person eine Karte mit dem Monat als Kalender in sieben Spalten (Wochentag und Tag je Zelle, Versatz zum Monatsersten, Zellen mindestens 52 px hoch); darüber bleibt die Tabelle im benannten Scrollbereich. Reine Darstellung (CSS, Klassen und `data-tag`), Klick, Namen und Rechte unverändert |
| T3 | Zeitachse (Woche): Stundenachse 640 px breit, unbenannter Innenscroll; Tag und Personen: Karte mit eigenem Scroll ohne Namen | behoben: benannte Scrollbereiche mit Fokus und Hinweis (`Scrollbereich`), Datumsspalte klebt links; Tagesansicht 300 statt 340 px Mindestbreite |
| T4 | Personal: breite Tabelle als Standard | behoben: bis 820 px beginnt die Ansicht mit den Karten (Umschalter Liste/Karten bleibt) |
| T5 | Schichtfolge und Lenkzeiten: unbenannte Innenscroll-Bereiche (468 und 904 px) | behoben: benannte Scrollbereiche mit Hinweis; Zellen der Schichtfolge 38 px |
| T6 | Untergrenzen-Raster (Prüfung, Lagebild): bei langen Dienstnamen wurde die Namensspalte so breit, dass die Tageszellen 12 px (390 px) bzw. 8 px (360 px) breit waren, Ziele unter 24 px (Prüfung ist seit Teil 2 freigegeben; in 200-Personen-Betrieb mit langen Namen erst jetzt aufgefallen) | behoben: Namensspalte höchstens 15 %, Abstand 4 px; Zellen 31 bis 35 px |
| T7 | Tippziele: Filterchips (32 px), Übergabe-Marken (32 px), „übernehmen“ in Sondereinsätze (34 px), Bereichsknöpfe im Start (30 px), Pfeile im Start (38 px), Eingabefelder (30 bis 34 px), Prozentwahl in Belastbarkeit (27 px), „Als erledigt markieren“ im Handbuch (26 px), Auswahlkästchen in Abrechnungsdaten und im Personalblatt (13 bzw. 19 px), Zusammenfassungen im Personalblatt (16 px) | behoben: auf dem Telefon 40 bis 44 px; Auswahlkästchen und -punkte 24 px bis 1024 px (auch im Blatt); Zusammenfassungen 32 px |
| T8 | Abrechnungsdaten, Zuschlagsregeln (Editor): Tabelle 1056 px im Scrollbereich | behoben: `raster-stapel` mit `data-label` (Karten bis 480 px) |

Nicht geändert, bewusst: Schalter (Ein/Aus) bleiben 40 x 24 px (seit Zwischenabnahme B-3 24 px hoch, WCAG 2.5.8 erfüllt); Kästchen der Sammelentscheidung in Anträgen 24 x 24 px (Teil 2).

### 12.3 Freigegeben (Messung vom 17.12.2026, Stand dieses Branches)

Ergebnis der Ablaufmessung: **312 von 312 Läufen bestanden** (39 Aufgaben x 8 Viewports): keine Seite quer, keine Ziele unter 24 px, keine Hindernisse beim Antippen, kleinstes getipptes Ziel 48 x 44 px, **der Hinweis „Für Tablet und Rechner ausgelegt“ erscheint in keinem Lauf mehr**. Rundlauf (streng, 390x844 und 360x740, fünf Rollen, 200 Personen): kein Seitenüberlauf, kein Text über dem Rand oder beschnitten, keine Kontrastbefunde (axe `color-contrast`), kein gekürzter Text ohne Volltext, keine Ziele unter 24 px, Querscroll nur in den benannten Bereichen der Tabelle. Rollen: S = Schichtverantwortung (Zugang „subplaner“), L = Leitung, B = Betriebsrat.

| Kennung | Ansicht | gemessen als | am Telefon (bis 560 px), Besonderheiten |
|---|---|---|---|
| `uebergabe` | Übergabe | S | Umschaltgruppen umbrechen; Marken „Übergabe fehlt“ 40 px |
| `zeitachse` | Zeitachse | S | Tag und Personen als benannter Scrollbereich; Woche: Stundenachse 604 px als benannter Scrollbereich (360, 390, 430 und 768 px), Datumsspalte klebt links; die Zeitachse ist ein Zeitstrahl und bleibt bewusst breit |
| `einsatz` | Personaleinsatz | S (lesen, Feld antippen) | Kartenkalender je Person (sieben Spalten, Wochentag und Tag je Zelle); ab 740 px die Tabelle im benannten Scrollbereich |
| `jahr` | Jahresansicht | S (lesen, auf Tabelle umschalten) | Säulen und Abweichungen als Karten je Person; Tabelle als benannter Scrollbereich ab 740 px |
| `bereitschaft` | Bereitschaft | S | ohne Querscroll (Karten je Tag) |
| `notrufe` | Notrufe | S | ohne Querscroll |
| `offene` | Offene Schichten | S | ohne Querscroll |
| `aushang` | Schwarzes Brett | S | ohne Querscroll |
| `wuensche` | Wunschdienste | S (lesen, Wunschtag antippen) | Monatskalender, Tag 39 x 64 px |
| `selbstplan` | Selbstplanung | S | ohne Querscroll |
| `sonder` | Sondereinsätze | S | ohne Querscroll; „übernehmen“ 40 px |
| `planstand` | Planstand | S | ohne Querscroll |
| `untergrenzen` | Untergrenzen | S | ohne Querscroll; Auswahlfelder 44 px |
| `belastung` | Belastung | S | ohne Querscroll |
| `mittel` | Betriebsmittel | S | ohne Querscroll |
| `buch` | Dienstbuch | S | ohne Querscroll |
| `einstellungen` | Einstellungen | S | ohne Querscroll; Schalter 40 x 24 px (siehe unten) |
| `quals` | Qualifikationen | S | ohne Querscroll |
| `nachweise` | Nachweise | S | gestapelte Zeilen (bis 480 px) |
| `personal` | Personal | L (lesen, Person öffnen) | Karten als Anfang; Tabelle als benannter Scrollbereich ab 844 px (1024, 844 und 932 px); Personalakte als Blatt (Auswahlkästchen 24 px); Zugangsliste gestapelt |
| `kompetenzen` | Kompetenzen | S | ohne Querscroll |
| `einarbeitung` | Einarbeitung | S | ohne Querscroll |
| `verteilung` | Verteilung | S | gestapelte Zeilen bis 480 px; Tabelle als benannter Scrollbereich ab 740 px |
| `abrechnung` | Abrechnungsdaten | L | gestapelte Zeilen bis 480 px (Zuschläge je Person, Lohnarten, Zuschlagsregeln); Tabelle als benannter Scrollbereich bei 740 und 768 px |
| `dienste` | Dienstarten | L | ohne Querscroll |
| `datenschutz` | Datenschutz | L | ohne Querscroll |
| `mitnahme` | Datenmitnahme | L | ohne Querscroll |
| `nachweis` | Leistungsnachweis | S | ohne Querscroll |
| `belastbarkeit` | Belastbarkeit | L | ohne Querscroll; Prozentwahl 40 px |
| `start` | Start | S | ohne Querscroll; Bereichsknöpfe 40 px |
| `ablauf` | Ablauf | S | ohne Querscroll |
| `handbuch` | Handbuch | S | ohne Querscroll; Haken 40 px |
| `folge` | Schichtfolge | L | Tabelle der Zyklustage 424 px als benannter Scrollbereich bei 360, 390 und 430 px (sieben Tage mit 38-px-Zellen plus Wochen- und Stundenspalte passen nicht in 324 px) |
| `lenkzeiten` | Lenkzeiten | L | gestapelte Zeilen bis 480 px; Tabelle als benannter Scrollbereich bei 740 bis 844 px |
| `brauswertung` | Auswertung (Betriebsrat) | B | ohne Querscroll (Teil 2 gemessen, 8 von 8) |
| `betrieb` | Betrieb (Leitung, Planung) | L (Recht und Rolle ändern, Kontobeginn und Startsaldo, Jahreswechsel, Stammdaten und Schalter, 5 Aufgaben) | Matrix „Rollen und Rechte“ bis 820 px als Karte je Recht mit fünf Schaltern (OL, PL, SP, MA, BR, je 44 x 44 px); Startsalden und Vorschau Jahreswechsel gestapelte Zeilen bis 480 px, darüber benannter Scrollbereich |
| `module` | Wachbuch und Bereiche (Beschäftigte, Schichtverantwortung) | L (Wachbuch eintragen, Person einem Bereich zuordnen) | ohne Querscroll; Wachbuch als Blatt, Felder und Knöpfe mindestens 40 px hoch |
| `modulplan` | Branchenmodule (Leitung, Planung) | L (je Modul eine Aufgabe, siehe 12.7) | ohne Querscroll; Felder und Knöpfe der Moduloberflächen mindestens 40 px hoch (Kästchen 24 px) |
| `brmodule` | Branchenmodule (Betriebsrat) | L (Modulstand lesen) | ohne Querscroll |

Abschnitt 9.6 und 10.3 bleiben für `meine`, `plan`, `antraege`, `lage`, `hilfe`, `rechtliches`, `boerse` und `pruef` maßgeblich; `pruef` (Untergrenzen-Raster) wurde in Teil 6 nachgebessert (T6).

### 12.4 Nicht freigegeben, mit Grund und Aufwand

| Kennung | Ansicht | Grund | Aufwand bis zur Freigabe |
|---|---|---|---|
| – | – | Keine Ansicht offen: die letzten acht (Betreiberkonsole: `selbststarts`, `demos`, `adressen`, `tarife`, `rechner`, `pakete`, `meldungen`, `rueckmeldungen`) sind seit Teil 8 freigegeben (12.8) | – |

### 12.5 Grenzen der Messung

- Nicht gemessen: echte Geräte (iOS Safari, Android Chrome), Sicherheitsbereiche (Notch), Textvergrößerung, Dunkel- und Kontrastmodus, Vorlesesoftware im Einsatz.
- Die Bedienmessung läuft im Demo-Betrieb (86 erfundene Personen), der Rundlauf im synthetischen Pflegebetrieb (200 Personen). Die Aufgaben der meisten Ansichten sind Öffnen und Lesen (Zeitachse, Notrufe, Planstand, Untergrenzen …); Bedienaufgaben mit Schreibweg sind: Wunschtag setzen, Feld im Personaleinsatz setzen, Person öffnen. Antworten auf Anträge, Übergabe abschließen, Tausch und Krankmeldung stehen in den Abschnitten 9 und 11.
- Tippziele: gefordert ist 24 px (WCAG 2.5.8, Mindestmaß der Matrix). Schalter (40 x 24 px), Auswahlkästchen (24 x 24 px) und die Tageszellen der Wunschdienste (39 x 64 px) liegen unter 44 px in einer Richtung; alles Übrige ist auf dem Telefon mindestens 40 px hoch, Felder 44 px.
- Ab 561 px (Telefone im Querformat, Tablets) gelten die Tabellen im benannten Scrollbereich; die Kartenformen von Personaleinsatz, Verteilung, Lenkzeiten und Abrechnungsdaten gelten bis 560 bzw. 480 px.

### 12.6 Nachweise Teil 6

- Test ohne Browser: `npm run pruefung:geraete-ablaeufe-render` (enthält `pruefungen/telefon-freigabe.test.js`; Teil der Kette `pruefung` und der CI).
- Rückrechnung der gepinnten Datei `src/ui/geraete.js`: `pruefungen/telefon-freigabe-nachtrag.mjs` (Stilblock und Liste, jeweils genau einmal), eingehängt in `pruefungen/v4-3b-querschnitt-1.test.js` und `-2.test.js`; die Zeilenzahl der Messung stieg dort von 6693 auf 6732 (nur `geraete.js`, kein Radius), in Teil 7 auf 6764 (`geraete.js`, die Rechnungstabelle und die Zugangscodes der Betreiberkonsole; Rückrechnung `pruefungen/telefon-teil7-nachtrag.mjs`, kein Radius).
- Messläufe: `werkzeug/isoliert.sh` mit `--env E2E_RUNDLAUF_FENSTER --env E2E_RUNDLAUF_STRENG` (Rundlauf) bzw. `--env E2E_WP21_ROLLEN --env E2E_WP21_AUFGABEN --env E2E_WP21_VIEWPORTS …` (`pruefungen/browser/geraete-wp21-ablaeufe.mjs`, Aufgaben `tel-…`).

### 12.7 Teil 7: Betrieb, Branchenmodule, Betreiberkonsole (17.12.2026)

Gemessen mit `pruefungen/browser/geraete-wp21-ablaeufe.mjs` (Aufgaben `tel-betrieb-…`, `tel-b-…`, `tel-m-…`) an **acht Viewports** (je ein eigener isolierter Lauf): **Betrieb 40 von 40**, **Betreiberkonsole 32 von 32**, **Branchenmodule 112 von 112** (zwölf Module, je Modul ein Lauf mit Eingabe, Speichern und Rückprüfung am Serverstand; Leitung 11 Aufgaben, Wachbuch als Beschäftigte, Zuordnung als Schichtverantwortung, Lesen als Betriebsrat). Keine Seite quer, keine Ziele unter 24 px, Moduloberflächen bis 560 px mindestens 40 px hoch (Kästchen 24 px), der Hinweis „Für Tablet und Rechner ausgelegt“ erscheint in den freigegebenen Ansichten nicht mehr. Bis 560 px kein Innenscroll; darüber gilt wie in 12.1 ein benannter Scrollbereich als zulässig.

| Nr | Befund | Behandlung |
|---|---|---|
| T9 | Betrieb: Matrix „Rollen und Rechte“ 780 px in 368 px (Innenscroll); Startsalden und Vorschau Jahreswechsel scrollten innen (392 px in 324 px) | behoben: Matrix bis 820 px als Karte je Recht (reine Stilregel in `geraeteStil`, `src/App.jsx` unverändert; deshalb eine Karte je Recht mit den fünf Rollen, nicht je Rolle); beide Tabellen `raster-stapel` mit `data-label` |
| T10 | Betreiber, Schrittleiste der Mandantenansicht (724 px) scrollte unbenannt | behoben: bis 820 px Umbruch, Verbindungslinien entfallen |
| T11 | Betreiber, neuer Mandant mit Zugangscodes: die Rollenbezeichnung wurde auf dem Telefon auf zwei bis drei Buchstaben gequetscht, der Code war nicht zuzuordnen (Funktionsmangel) | behoben: Zeile bricht um, Bezeichnung mindestens 180 px; „Kopieren“ ohne Berechtigung löst keinen unbehandelten Fehler mehr aus |
| T12 | Betreiber, Rechnungsausgang: Tabelle 955 px als unbenannter Innenscroll | behoben: benannter Scrollbereich, bis 480 px gestapelt (`data-label`) |

Betreiberkonsole freigegeben: `mandanten` (Assistent mit Schrittleiste), `neu` (Mandant mit Zugangscodes), `rechnungen` (Rechnungslauf, Rechnung als PDF), `zweifaktor` (Einrichten mit Bestätigungscode und Wiederherstellungscodes). Die übrigen acht folgten in Teil 8 (12.8). Die Messung nutzt einen zweiten Betreibercode, damit die Zwei-Faktor-Einrichtung den gemeinsamen Zugang nicht sperrt. Die Schichtmodell-Pflege (Kontischicht „Als Schichtfolge übernehmen“) ist im Wegwerf-Server eingeschaltet, im Betrieb bleibt sie ein Betreiberschalter (unverändert aus).

Module je Aufgabe (`tel-m-…`): Posten (Objekt, Posten, Einteilung), Bereichsplan, Pflegeniveaus, Funktionsdienst, Anlagen, Maschinenqualifikation, Bereitschaft (Stufe, Eintrag), geteilter Dienst, Rotation, Kontischicht (Assistent, Schichtmodell anlegen), Objektbericht (Einschalten mit Grundlage, Vorschau, CSV), Wachbuch (Eintrag als Beschäftigte). Die Läufe schalten die Module über die Oberfläche der Leitung ein (Betrieb, „Einschalten“); gemessen sind die elf übrigen Module in der Leitungssicht, die Sichten der Beschäftigten, der Schichtverantwortung und des Betriebsrats je mit einer Aufgabe. Nicht gemessen: echte Geräte und Vorlesesoftware (12.5).

### 12.8 Teil 8: Betreiberkonsole, übrige acht Ansichten (18.12.2026)

Gemessen mit `pruefungen/browser/geraete-wp21-ablaeufe.mjs` (Aufgaben `tel-b2-…`, Rolle Betreiber, Wegwerf-Server, erfundene Daten) in je einem eigenen isolierten Lauf an **elf Breiten**: 320x700, 360x740, 375x812, 390x844, 414x896, 430x932 (Telefone hoch), 740x360, 844x390, 932x430 (quer), 768x1024 und 1024x768 (Tablet). **88 von 88 Läufen bestanden** (je Breite acht Aufgaben). Je Aufgabe: Ansicht öffnen, Aktionen ausführen, nach jedem Schritt messen: Seite nicht quer, nichts am Fensterrand abgeschnitten (auch nicht unter einem verdeckenden Elternteil), keine Ziele unter 24 px, genau eine h1 und keine übersprungene Überschriftenebene, bis 560 px jedes Bedienelement mindestens 40 px hoch (Hinweis „Für Tablet und Rechner ausgelegt“ erscheint nicht mehr). Bei 320, 360, 375, 390, 414 und 430 px ist das kleinste getippte Ziel 44 x 44 px (Pakete: Schalter 40 x 24 px, wie in 12.5 ausgewiesen).

| Kennung | Ansicht | Gemessene Aktionen | Ergebnis |
|---|---|---|---|
| `selbststarts` | Selbststarts | Zeitraum 7/30/90 Tage, Neu laden, Zugänge anzeigen, „Sperren“ erreichbar, „Datenraum löschen“ (Abbruch) | 11 von 11 |
| `demos` | Demozugänge | Neu laden, Konto sperren, zwei Demozugänge zurückziehen (verschwinden aus der Liste) | 11 von 11 |
| `adressen` | Adressänderungen | Lesen (drei Einträge, einer mit Adresse ohne Trennstelle) | 11 von 11 |
| `tarife` | Tarife | Lesen (Stufenkarten, Zuschläge) | 11 von 11 |
| `rechner` | Rechner | Stufe wählen, drei Ringregler (Pfeiltaste, Einzelschritt, Antippen der Skala), Standorte einzeln angeben, hinzufügen, ändern, entfernen | 11 von 11 |
| `pakete` | Pakete | Betrieb wählen, Paket schalten und zurück, Pilotbetrieb mit Grund schalten und zurück | 11 von 11 |
| `meldungen` | Meldungen | Vorfall erfassen, Stand vermerken, Adresse für Alarmmails speichern | 11 von 11 |
| `rueckmeldungen` | Rückmeldungen | Status wählen, Antwort schreiben, speichern | 11 von 11 |
| `grosskunden` | Großkunden | Tabs, Übersicht, Preisliste, Angebotsrechner & Angebote, Wiedervorlagen (`tel-b2-grosskunden`; W69: 19.12.2026 in echtem Chromium über alle 11 Breiten, 0 Überlauf, 0 Ziele <24 px, 0 Innenscroll, <=430 px >=44 px) | 11 von 11 |
| `rabatte` | Rabatte | Filter, Formular, Ablaufprüfung (`tel-b2-rabatte`; W69: 19.12.2026 in echtem Chromium über alle 11 Breiten, 0 Überlauf, 0 Ziele <24 px, 0 Innenscroll, <=430 px >=44 px) | 11 von 11 |
| `einrichtungszugriff` | Einrichtungszugriff | Betreiber-Seite 16-Schritte-Einrichtungszugriff (`tel-b2-einrichtungszugriff`; W69: 19.12.2026 in echtem Chromium über alle 11 Breiten, 0 Überlauf, 0 Ziele <24 px, 0 Innenscroll, <=430 px >=44 px) | 11 von 11 |
| `einrichtung` | Einrichtung | Kundenseite 16-Schritte-Einrichtungszugriff (`tel-einrichtung`, Rolle Leitung; W69: 19.12.2026 in echtem Chromium über alle 11 Breiten, 0 Überlauf, 0 Ziele <24 px, 0 Innenscroll, <=430 px >=44 px) | 11 von 11 |
| `dienstmodelle` | Dienstmodelle | Betreiber-Dienstmodellanalyse und kontrollierte Übernahme je Mandant (P0-B, FB6-08; nutzt Crystal-1.5-`.p0-*`-Layout mit Mobil-Regeln ab 320 px) | integriert (11er-Lauf offen) |
| `sicherungen` | Sicherungen | Server-Sicherungsstand und Sicherungsprotokoll (FB6-14; 2FA-/Rollen-Guard, CSS ohne Farb-/Formliterale) | integriert (11er-Lauf offen) |
| `datenschutzbetreiber` | Datenschutz | Datenschutzvorfälle (Art. 33 DSGVO), Identitätsklärung, Freigaben, Vertragsdaten und Aufbewahrungsregister (FB6-14; 2FA-/Rollen-Guard) | integriert (11er-Lauf offen) |
| `loeschbuch` | Löschbuch | Löschbuch-/Löschlauf-Prüfstand, Aufbewahrungsregister und Löschbuch-Protokoll (FB6-14; 2FA-/Rollen-Guard, Löschwirkung bleibt gesperrt) | integriert (11er-Lauf offen) |
| `kikosten` | KI-Kosten | Betreiber-KI-Kostenmonitoring (W-KIM-04; 5 Tabs, 2FA-/Rollen-Guard, CSS ohne Farb-/Formliterale) | integriert (11er-Lauf offen) |

| Nr | Befund | Behandlung |
|---|---|---|
| T13 | Adressänderungen: eine Anmeldeadresse ohne Trennstelle machte die Seite quer (Funktionsmangel: Teile der Adresse nicht lesbar) | behoben: rechte Spalte umbricht bis 820 px an jeder Stelle (reine Stilregel in `geraeteStil`) |
| T14 | Rechner: die Einzelschritte „−“ und „+“ der Ringregler waren 34 x 34 px | behoben: bis 560 px 44 x 44 px |
| T15 | Selbststarts: die E-Mail-Adresse eines Betriebs war als Verweis nur 16 px hoch (zwei Zeilen: 32 px) | behoben: bis 560 px mindestens 44 px hoch |
| T16 | Aufklappbare „Standorte einzeln angeben“ (Rechner) 32 px hoch | behoben: Zusammenfassungen bis 560 px mindestens 44 px hoch (gilt für alle Ansichten mit Zusammenfassungen) |

Die Messung ersetzt den Öffnen-und-Lesen-Lauf aus Teil 2 (96 von 96) durch Läufe mit Aktionen. Zur Messung: Der Wegwerf-Bestand erhält einen Betrieb im Pilot (über die Oberfläche der Pakete gesetzt), Rückmeldungen einer Leitung, Adressänderungen und Selbststarts (die Antwort des Servers auf `/lage` wird im Browser um erfundene Einträge ergänzt, weil die öffentliche Anlage gesperrt ist). „Datenraum löschen“ wird bis zur Eingabeaufforderung ausgeführt und abgebrochen. Der Server verlangt dort für die Vorschau den zweiten Faktor (Meldung erscheint, nichts gelöscht). Bekannt und unverändert: Am Tablet (ab 561 px) bleiben die Einzelschritte der Regler 34 px (Mindestmaß 24 px, 12.5); bei 844x390 scrollt die Stufenwahl des Rechners (drei Reiter, 261 in 237 px) innen. Nicht gemessen: echte Geräte (12.5).

**Nachtrag W69 (19.12.2026):** Die vier neuen Aufgaben `tel-b2-grosskunden`, `tel-b2-rabatte`, `tel-b2-einrichtungszugriff` (Betreiber) und `tel-einrichtung` (Leitung) wurden in echtem Chromium über alle **11 Breiten** gemessen (**44 von 44 bestanden**, 0 Überlauf, 0 Clipping, 0 Ziele < 24 px, 0 Innenscroll; an allen sechs Hochformat-Telefonbreiten 320–430 px jedes getippte Ziel 48×44 px ohne Meldung unter 44 px). Ab 740 px (Querformat/Tablet) bleiben Eingabefelder/Auswahlen 40 px hoch und Schaltflächen bei 1024×768 34 px hoch (über WCAG 2.5.8 24 px; `kleinstes getipptes Ziel` 48×40 bei Rabatte `select` quer bzw. 48×34 bei 1024×768). Ein gemeinsamer Mehrfachlauf aller Breiten im selben Serverprozess stößt nach dem 19. Betreiber-Task an die 20-Login-Bremse; deshalb liefen `320x700`, `375x812`, `414x896`, `844x390` und `932x430` jeweils isoliert mit frischem Wegwerf-Server.
