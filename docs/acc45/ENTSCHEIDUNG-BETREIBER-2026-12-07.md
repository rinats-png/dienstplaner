# Betreiberentscheidungen vom 07.12.2026

## Grenzen der damaligen Freigaben
- Keine Käufe, automatische Aufladungen oder Ausgaben über vorhandene Guthaben hinaus.

- E-8 erforderte die Mitwirkung des Betreibers. W204, Variante C, Aktivierungen, Produktion und Löschwirkung waren damals gesperrt.
- N-13 blieb zurückgestellt.
- Für Cloudflare Code Mode war ausschließlich eine isolierte Prüfung zulässig.
- Grenzen: keine Migration, keine IONOS-Änderung, keine Produktionszugänge, keine kostenpflichtigen Dienste, keine globale oder produktive Aktivierung ohne Nachweis.
- Auflagen der Durchführung (Koordinator): eigenes Verzeichnis außerhalb des Repos, keine Projektabhängigkeit; nur Attrappen oder lesende Werkzeuge, keine echten Zugangsdaten. Keine Ausweitung von Werkzeugberechtigungen.

## Befund Graphify (07.12.)
Die Aktualisierung im vorhandenen Ausgabeordner ergab 4 377 Knoten aus nur 147 Dateien (Manifest: 308). Ein frischer Bau desselben Stands ergibt 6 341 Knoten aus 310 Dateien. Zum Vergleich: Stand 03.12. (`717c5f9d`) frisch 5 511 Knoten aus 269 Dateien. Ursache liegt also in der inkrementellen Aktualisierung, nicht im Erfassungsumfang oder in Ausschlussregeln; der genaue Fehler im Werkzeug wurde nicht untersucht.

Die Plausibilitätsprüfung für einen vollständigen Neubau war implementiert.

## E-DEPLOY-2
- Stufe A genehmigt.
- Stufe B vorerst nicht genehmigt, ausdrücklich als spätere Ausbaustufe vorgesehen.
- Stufe C mit kryptografisch abgesicherten Sammelfreigaben, möglichst geringe persönliche Abhängigkeit. Eine Sammelfreigabe nennt konkrete, bereits geprüfte Artefakte bzw. unveränderliche Digests; keine Freigabe unbekannter künftiger Änderungen.
- Die damalige Genehmigung umfasste Entwicklung, Reviews, Tests, Integration, Staging, Release-Vorbereitung, Auslieferung freigegebener Artefakte, Produktionsabnahme, Überwachung, Rollback.
- Dateipfade oder KI-Reviewer allein genügten nicht für eine automatische Freigabe.

## E-DEPLOY-3
Hardwaregestützt mit Haupt- und Ersatzschlüssel grundsätzlich bevorzugt. Erst konkrete Empfehlung. Nichts kaufen, nichts produktiv umstellen.

## Berechtigungstrennung
Berechtigungstrennung umfasst alle direkten und indirekten Wege: GitHub-Admin, Token, SSH, Docker, sudo, Windows, CI-Workflows. Die gestörte Befehlsprüfung wird nicht umgangen. E-8 bleibt offen. Die Auslieferung freigegebener Artefakte enthielt keine Freigabe neuen Programmcodes.

## Ausnahme geschützte Pfade für W227 (07.12.)
Die Integration von `w227/alarmierung` (068b1d43 bzw. nachgeprüfter Folgestand) ist ausdrücklich genehmigt. Ausnahme nur für dieses Paket und die dafür nötigen Änderungen unter `deploy/`; keine allgemeine Freigabe. Vorher: verbindliche Validierung von Alarmschwelle und Beobachtungsfenster mit Tests, kurze unabhängige Nachprüfung. Keine produktive Installation, kein Alarmversand, keine Änderung am E-8-Bündel.

## 07.12. vormittags: Ausnahme geschützter Pfad auf W233 erweitert
Wortlaut: „Die Ausnahme für den geschützten Pfad deploy/ wird ausdrücklich auf w233/alarm-nachbesserung, Stand 3e6b7358, erweitert.“ „Die Genehmigung gilt ausschließlich für W227 einschließlich dieser geprüften Nachbesserung. Keine allgemeine Freigabe geschützter Pfade und keine produktive Installation.“
Für W225/KIPP-4 blieben Mandantentrennung und berechtigte Betreiberfunktionen verbindlich. Die Abnahme umfasste ein unabhängiges Review und einen Volllauf auf dem exakten Hotfix-Stand. Für W226 blieben die Prüfung mit echtem Docker und die gesonderte Freigabe geschützter Pfade erforderlich.
