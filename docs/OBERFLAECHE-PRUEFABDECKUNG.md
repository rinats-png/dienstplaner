# Oberfläche: was heute automatisch geprüft wird

Zweck: eine Übersicht für alle, die die Oberfläche ändern (Design, Navigation, Bausteine) und wissen wollen, welche Prüfungen
dabei Regressionen sichtbar machen und was nur von Hand prüfbar ist. Beschreibt den Ist-Stand der Prüfwerkzeuge, keine Soll-Vorgabe
und keine Aussage über eine künftige Gestaltung. Zahlen veralten, deshalb steht bei jeder Größe der Befehl, der sie neu erzeugt.

## 1. Inventar der Oberfläche

- Dateien, Gruppen, Navigationseinträge, Token-Nutzung, Inline-Stile, Dialoge, Zustände: `node werkzeug/v4-inventar.mjs`
  (`--markdown` für Tabellen, `--json` je Datei, `--streng` bricht ab, wenn eine Oberflächendatei keiner Familie zugeordnet ist).
  Prüfung des Werkzeugs: `pruefungen/v4-inventar.test.js`. Ein datierter Schnappschuss mit Urteilen steht in `docs/acc45/V4-INVENTAR.md`.
- Design-Token-Stellen: `src/v4/` (`tokens.js`, `thema.js`, `stil.js`, `app-stil.js`, `komponenten.jsx`); Bausteine `src/ui/`, `src/gestalt/`.
  Wo Token direkt, über die Palette oder gar nicht genutzt werden, weist das Inventar je Datei aus.
- Abdeckung je Ansicht, Rolle, Thema und Breite: `docs/acc45/DESIGN-REFERENZ-UND-ABDECKUNG-2026-12-07.md` (Matrix, Stand 07.12.2026).

## 2. Browserläufe (Playwright, nur Chromium)

- Konfiguration `playwright.config.mjs`: acht Viewport-Projekte aus `src/ui/geraete.js` (Telefon 360x740, 390x844, 430x932 und quer
  740x360, 844x390, 932x430; Tablet 768x1024, 1024x768), dazu Zonenprojekte (Zeitzonen), ein Website-Prüfsatz und die visuelle Prüfung
  `e2e/v4-visuell.spec.mjs` (Breite und Thema setzt die Spec). Aufruf `npm run e2e`; isoliert über `werkzeug/isoliert.sh`.
- Firefox und WebKit sind nicht konfiguriert.
- Spezifikationen nach Familie: Formprüfungen je Bereich `e2e/v4-3b-*-form.spec.mjs`, Hauptabläufe `e2e/hauptfunktionen-*.spec.mjs`,
  Abnahmen `e2e/abnahme-*.spec.mjs` und `e2e/wp19-abnahme-*.spec.mjs`, Telefon `e2e/telefon-*.spec.mjs`, Dunkelmodus `e2e/dunkel-flaechen.spec.mjs`,
  Speicher- und Fehlerlagen `e2e/speicherfaelle-n14.spec.mjs`.
- Axe-Ausnahmen stehen nur begründet in `e2e/axe-ausnahmen.json`.

## 3. Barrierefreiheit (WCAG 2.2 AA), automatisierter Teil

| Prüfung | Was | Wo |
|---|---|---|
| axe in den Viewport-Läufen | WCAG 2a/2aa/21a/21aa/22a/22aa, serious/critical rot | `e2e/hilfen.mjs` (`axePruefen`), `e2e/barrierefreiheit*.spec.mjs` |
| Matrix | Rollen Leitung, Planung, Beschäftigte, Betriebsrat x Hauptansichten x 320/390/768/1440 px x hell/dunkel; dazu 2.5.8 Zielgröße, 2.4.11 Fokus nicht verdeckt, 1.4.10 Umfließen | `e2e/wcag-matrix.spec.mjs` (`npm run e2e:wcag-matrix`) |
| 320 px | Umfließen bei kleinster Breite | `e2e/wcag-320.spec.mjs` |
| Textabstand | 1.4.12 (Abschneiden, Überlappung) und 1.3.1 Überschriftenfolge, je Rolle alle Ansichten, 320 und 1280 px | `e2e/wcag-textabstand.spec.mjs` (`npm run e2e:textabstand`) |
| Bewertungsfunktionen und Fehlertext-Verknüpfung | ohne Browser | `pruefungen/wcag-wp40.test.js` (`npm run pruefung:wcag-wp40`), Browserteil `npm run pruefung:wcag-wp40-browser` (nicht Teil der CI) |
| Kontrast der Token | berechnet aus den Token | `pruefungen/kontrast.test.js` |

## 4. Was automatisch nicht abgedeckt ist

- Bildschirmleser, echte Geräte, Zoom 200 und 400 Prozent, Safari und Firefox: nur von Hand.
- Ansichten ohne Spezifikation je Rolle und Breite: siehe die offenen Felder der Abdeckungsmatrix (Abschnitt 1).
- Bildvergleich (Pixel) ist nicht vorhanden; die visuelle Prüfung `e2e/v4-visuell.spec.mjs` misst Kontrast, Überlauf, Überlappung und sichtbaren Fokus (hell/dunkel, 375/1024/1280 px), nicht das Aussehen.
- Zustände der Fehlerlagen (gesperrter Zugang, Sperre, Speicherlast, abgeschlossener Monat) sind auf Textebene (`pruefungen/fehlerzustaende-ui-1215.test.js`)
  geprüft; als Browserlauf mit Bildschirm nur in Teilen.
