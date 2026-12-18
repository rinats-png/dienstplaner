# Betreiberentscheidung Datensicherung und Löschkonzept (verbindlich, 03.12.2026)

Quelle: Betreiber, im Gespräch übermittelt. Hier steht eine Kurzfassung, maßgeblich ist der Wortlaut des Betreibers. Sie entscheidet V-SICH (`docs/acc45/VORLAGEN-OFFENE-BETREIBERTHEMEN.md`) und die Frage `CENTRIC_DATENSCHUTZLAUF=an`.

## Entscheidungen

| Nr. | Inhalt |
|---|---|
| S-1 | 60 Tage bleiben die vorläufig verbindliche technische Zielsetzung für Sicherungskopien. Das ist keine gesetzliche Frist, keine pauschale 12-Monats-Speicherung; der Vertragstext kommt in die Rechtsprüfung. Ein Gesamtkonzept über alle Sicherungsarten: restic außer Haus, In-App, Acronis bzw. IONOS-Snapshots, lokale VPS-Kopien, Rückwegkopien vor Deployments, Sicherungen vor Datenschutzläufen, temporäre Wiederherstellungskopien, Protokolle. Verschachtelte Sicherungen dürfen die Gesamtaufbewahrung nicht verlängern. Maßgeblich ist der tatsächliche Betriebszustand. |
| S-2 | Eine kürzere restic-Aufbewahrung vorbereiten: tägliche und wöchentliche Punkte, Schutz gegen spät erkannte Schäden, Höchstalter statt Anzahl, Integritätsprüfung, Wiederherstellungsproben, Manipulationsschutz. Dazu eine konkrete Löschvorschau. **Kein produktives forget/prune** vor der einmaligen Freigabe; vorgelegt werden die Zahl der betroffenen Sicherungen, die verbleibenden Punkte und die nachgewiesene Wiederherstellbarkeit. |
| S-3 | Sicherungen vor Datenschutzläufen: höchstens 7 Tage, eigene Kategorie, keine Verlängerung durch andere Regeln. Prüfen, ob eine begrenzte Sicherung statt einer vollen Raumkopie genügt. |
| S-4 | Getrennter Lösch- und Anonymisierungszustand unter `zustand/` (Widerrufbuch-Architektur): datensparsame, kryptografisch geschützte Kennungen, keine Originalinhalte, mandantengetrennt, nachvollziehbar, eigene Sicherung, keine Rücksetzung durch gewöhnlichen Restore. Gültige Löschungen werden vor der erneuten Freigabe automatisch angewendet; das gilt für Konten, Mitgliedschaften, Personen, Zugänge, widerrufene Faktoren usw. Fehlt der Zustand oder ist seine Integrität nicht nachweisbar → keine unbereinigte Freigabe. Gesetzliche Aufbewahrungspflichten und Ausnahmeverfahren bleiben berücksichtigt; versehentlicher Verlust und rechtmäßige Löschung werden unterschieden. Eine Bestätigung durch die Leitung allein genügt nicht. |
| S-5 | Wiederherstellungsprüfung isoliert in 9 Schritten (synthetische Personen → Sicherungen → löschen/anonymisieren → ältere Sicherung zurück → Löschungen automatisch angewandt → in Oberfläche und API nicht verfügbar → Rest vollständig → Ausfall und Manipulation des Zustands → keine Mandantenübergriffe), für In-App- und Server-Restore. |
| S-6 | Lokale Sicherungskopien verschlüsseln, mit einem vom Inhalt getrennten Schlüssel; dazu Dateirechte, temporäre Dateien und Rückwegkopien prüfen. Unverschlüsselte Altkopien erst nach geprüftem Ersatz entfernen; die erste Entfernung gehört in die Löschfreigabe. |
| S-7 | Zufällige Raumkennungen für neue Betriebe, ohne Namen. Die Anzeige bleibt. Keine eigenmächtige Migration bestehender Räume; ein sicherer Migrationsweg wird nur bei Bedarf vorbereitet. |
| S-8 | `CENTRIC_DATENSCHUTZLAUF=an` vollständig vorbereiten: Zählvorschau auf einer Kopie, getrennt nach Datenart und Regel, bestätigte und vorläufige Fristen unterschieden, gesetzliche Aufbewahrung, Wiederherstellungsschutz, Sicherungs- und Restore-Probe. Vorläufige Fristen löschen nichts. Die erste produktive Löschvorschau mit Empfehlung geht an den Betreiber; danach läuft der Lauf regelmäßig ohne Einzelfreigabe. Bis zur Freigabe bleibt der destruktive Lauf aus. |
| S-9 | Gebündelte Rechtsprüfung ergänzen: Gesamtaufbewahrung der Sicherungen, Wiederanwendung nach Restore, Löschzustand, Verschlüsselung, gesetzliche Pflichten, Vertragszusagen, Verhältnis von Produktivlöschung, Rotation und Vertragsende. Ist- und Zielzustand getrennt; keine Zusage einer nicht nachgewiesenen Frist. |
| S-10 | Umsetzung beauftragt. Ausgesetzt bis zur jeweiligen ersten Freigabe sind nur irreversible Löschungen bestehender produktiver Daten oder Sicherungen. |

## Umsetzung (Koordinator)

| Nr. | Zuständig | Review |
|---|---|---|
| S-1 Ist-Zustand (read-only auf dem VPS), S-2 Löschvorschau (`restic forget --dry-run`), S-6 Bestandsaufnahme | Koordinator | – |
| S-1 Konzept, S-3, S-6 Verschlüsselung (Skripte), S-8 Vorbereitung und Zählvorschau auf Kopie | W5 | W13 |
| S-4, S-5 (Löschzustand, Restore-Anwendung, 9-Schritte-Nachweis) | W11 (gemeinsam mit E7-1) | W13, W14 |
| S-7 Raumkennungen | W4 | W14 |
| S-9 Rechtsprüfungsunterlage | W8 | – |
