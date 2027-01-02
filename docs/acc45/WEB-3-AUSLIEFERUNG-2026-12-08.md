# WEB-3: Auslieferung der Website-Korrektur zu Datenschutz- und Produktangaben (08.12.2026)

**Status: produktiv ausgeliefert und abgenommen. Rechtliche Abnahme offen.** Auslieferung durch den Betreiber über Termius, 16:45 MEZ.

| Angabe | Wert |
|---|---|
| Commit | `91a36328556e526f2cce34e695696d1e66399556` (Zweig `website/recht1a`) |
| Archiv-SHA256 | `efe98ff5f775f3444f7d825a304bbb9b1e13c9c56165b5c4aa54cf9ab4980f88` |
| Produktive Fassung und Rückwegstempel | `20261208T154528104757584Z-688373` |
| Vorherige Fassung | `releases/20261208T135644235515205Z-657071` |
| Rückweg | nicht erforderlich |

Geänderte Seiten: datenschutz, faq, funktionen, kontakt, preise, sicherheit, ueber-uns.

## Vor der Auslieferung
203 Website- und Auslieferungstests und 31 Browsertests grün; unabhängiges Review und Delta-Review. Zwei danach ergänzte Sätze und eine Testkorrektur ohne erneutes externes Review.

## Abnahme (Betreiber)
7 von 7 Seiten HTTP 200; keine Treffer der geprüften alten Aussagen; Cookie-Hinweis vorhanden; Hauptwebsite 200, Anwendung 200, Fehlerseite 404, `www` 301; Dateiprüfsummen identisch; Caddy-Prüfung und Reload erfolgreich; Sicherung vorhanden.

## Unabhängige Live-Kontrolle (Entwicklung)
26 von 26 Dateien entsprechen `website/DIST-SHA256` des Commits; 200, 200, 301, 404; 7 von 7 Seiten 200 ohne Treffer der alten Aussagen; Cookie-Hinweis vorhanden.

## Weiter offen
Rechtliche Prüfung und Abnahme; Anwendung nicht aktualisiert (App-Rechtstexte folgen getrennt); Integration des Zweigs in die Entwicklungslinie.
