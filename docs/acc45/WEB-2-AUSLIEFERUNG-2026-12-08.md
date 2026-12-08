# WEB-2: Auslieferung der gemeinsamen Website-Korrektur (08.12.2026)

**Status: produktiv ausgeliefert und abgenommen.** Auslieferung durch den Betreiber über Termius, 14:56 MEZ.

| Angabe | Wert |
|---|---|
| Commit | `69705b07d255f0010a34efee4c16e21dae0b3b05` (Zweig `website/korrektur-gesamt`) |
| Archiv-SHA256 | `e1ffb040b041d6d760d8d3acff3c27a361bcd2d5036f1c73a532e78399d3fd9d` |
| Produktive Fassung | `releases/20261208T135644235515205Z-657071` |
| Sicherung und Rückwegstempel | `20261208T135644235515205Z-657071` |
| Rückweg | nicht erforderlich |

## Vor der Auslieferung
Unabhängiges Review: freigabefähig, keine blockierenden Befunde; Archiv byte-gleich nachgebaut; in `deploy/website/` nur Quelle, Prüfsumme und Kommentar geändert; Rechtstexte unverändert; keine Testerwartung abgeschwächt. Betreiberfreigabe WEB-2 ausschließlich für diesen Commit und dieses Archiv.

## Abnahme (Betreiber)
Zehn geänderte Seiten HTTP 200; keine Treffer bei den zu entfernenden Aussagen; alle Dateiprüfsummen gleich; Hauptwebsite und Anwendung 200; `www` 301; unbekannte Seite 404; beide Caddy-Konfigurationsprüfungen und Reload erfolgreich.

## Gegenprobe von außen (Entwicklung)
26 von 26 Dateien stimmen mit `website/DIST-SHA256` des Commits überein; 200, 200, 301, 404 wie oben.

## Nicht Teil dieser Auslieferung und weiter offen
- Die Anwendung wurde nicht aktualisiert; geänderte Beschreibungstexte unter `server/lib/` erscheinen dort erst mit einer App-Auslieferung.
- Integration des Zweigs in die Entwicklungslinie.
- RECHT-1 (Abgleich der Rechtstexte) und die übrigen Produktkorrekturen.
