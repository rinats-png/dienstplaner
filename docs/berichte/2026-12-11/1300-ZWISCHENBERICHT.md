# Zwischenbericht 11.12.2026 13:00 (Zeitraum seit Morgenbericht 07:00 und Wiederanlauf 08:45; Stand 12:55)

## 1. Management-Zusammenfassung
- Vier Integrationsbündel (1112a–1112e) liegen auf `acc45/steuerung-archiv` (HEAD `3ffb37a0`), jeweils nach Volllauf, jeweils mit Freigabezeile; der zuletzt laufende Volllauf (1112e) war beim ersten Versuch grün. **Nichts davon ist ausgeliefert**; Produktion unverändert `centric-dp:b698166b`.
- Vollständige Selbstregistrierung, Auskunfts- und Pfeffer-Startprüfung, Rechtstexte Variante B (Entwurf, gesperrt), Funktionsdienst-/Posten-E2E, FACH-MIX-Korrekturen und der Tarif-Textabgleich sind integriert; Preisversion 2026-12-03 ist jetzt auch in Tour, Handbuch und Website-Quelle abgebildet.
- 12:25 ist der **konsolidierte Betreiberauftrag** eingegangen (Kurzfassung in `docs/CENTRIC-STAND.md`, Volltext lokal). Er schließt einen großen Teil der Fassung-2-Entscheidungen und erweitert Befugnisse; die Konsolidierung läuft, ein Rückbericht mit Zahlen folgt, sobald sie fertig ist.
- Intensivbetrieb läuft ohne Drosselung weiter; Kontingent 27,0 %.

## 2. Offene Betreiberentscheidungen und persönliche Handlungen
- Der Auftrag von 12:25 ersetzt die bisherige Liste (Fassung 2, 91 Einträge) in vielen Punkten. **Fassung 3 mit den tatsächlich noch offenen Entscheidungen entsteht in der laufenden Konsolidierung**; bis dahin gilt: keine Entscheidung ist dringend, die unabhängige Arbeit läuft weiter.
- Aus der Arbeit seit 07:00 neu entstanden (nicht blockierend, Ersatzannahme in Klammern): P2-17 Ampel bei fehlendem Bedarf, Empfehlung B „gelb mit Bedarf offen“ (bis dahin unverändert); P2-20 Freigabe für den Drei-Wege-Abgleich im Server (bis dahin Variante A); P2-22 Anlegen neuer Qualifikationen an `org.edit` binden, Empfehlung B2 (bis dahin A); P2-32 Tourzustand aus dem Kern lösen, Empfehlung A (bis dahin C, bleibt wie es ist).
- Rechtsfreigabe: AGB § 4 (Entwurf) widerspricht der Preisversion 2026-12-03 („je Standort“, Hochstufung); der Auftrag sieht die Korrektur vor, sie läuft im Preispaket, die Rechtsfreigabe bleibt gesondert.
- Persönliche Handlungen laut Auftrag (Teil T) sind terminlich nicht heute fällig; Acronis-Lauf und Produktionsfreigabe erst unmittelbar vor einer Auslieferung.

## 3. Fortschritt seit dem letzten Bericht
- Integriert: 1112a Paketregister und Gitleaks-Fingerprints; 1112b Auskunft (WP-I24), Pfeffer-Startprüfung (ABN-C1), Intelligence-Teilpakete (WP-I16/I20), WP-19, WR-5-Test; 1112c E2E-Specs Funktionsdienst/Posten, Barrierefreiheitskorrektur Posten-Hinweis, Rechtstexte Variante B; 1112d Selbstregistrierung vollständig (Schalter aus, Verschluss `null`) und Nachführung der Stufenbelege; 1112e FACH-MIX (Erkennungslauf Pause-Altbestand, NaN-Behebung Selbstplanung) und Tarif-Textabgleich.
- Zwischenabnahme (autonom, isoliert, Playwright und axe-core): läuft; elf Commits auf `abnahme/zwischen-1112` (Kontrast Zeitachse und Ablauf, Tastaturbedienung blätterbarer Bereiche und Tabellen, Beschriftung CSV-Knopf), noch nicht integriert und noch nicht abschließend bewertet.
- Konsolidierung der Betreiberbeschlüsse; Inventare (Quellenlücken, zurückgestellte Pakete) sind fertig, Zahlen fehlen noch.

## 4. Abgeschlossene, integrierte, laufende Pakete
- **Integriert (4 Bündel, ca. 20 Zweige):** siehe 3.
- **Implementiert und unabhängig geprüft, noch nicht integriert:** lokaler Härtungszweig (Details nur lokal; Delta-Review freigegeben, Auflage umgesetzt, bewusst nicht gepusht).
- **Implementiert, Review läuft:** `haertung/prod-push-1112` (Produktionshärtung gegen unerwünschte Test-/Debug-Umgebungsvariablen in `deploy/haertung-soll.json`; PUSH-1 mit zwei serverseitigen Schaltern und drei Betriebszuständen; Echtgerätenachweis offen).
- **Laufend:** Zwischenabnahme (Sonnet), Konsolidierung der Entscheidungsregister (Sonnet), Preisversion mit gemeinsamer Preisquelle (Sonnet), geführter 2FA-Einrichtungsassistent (Sonnet, neu 12:50).

## 5. Produktive Auslieferungen
Keine. Produktion `centric-dp:b698166b`, Rückweg `centric-dp:f0d1e9c5`. REL-APP-3-Kandidat `4171ec19` unberührt. Der neue Auftrag erlaubt künftige Auslieferungen nach NEU-01 C, gilt aber ausdrücklich nicht rückwirkend für einen ungeprüften REL-APP-3-Digest; vor REL-APP-3 fehlen weiterhin: neuer Kandidat mit Identitätsnachweis (Textänderungen seit dem Kandidaten), Acronis-Lauf, Image-Bau auf dem VPS, Review der Skripte und die rechtlichen Texte.

## 6. Sicherheit und Datenschutz
- Unabhängige Opus-Reviews heute: WP-I24/ABN-C1 (freigegeben mit Hinweisen), Rechtstexte (freigegeben mit Auflagen B-1..B-3, umgesetzt), Selbstregistrierung (zweimal „nicht freigegeben“, Mängel behoben), FACH-MIX (freigegeben, Berechtigungsentscheidung nachweislich unverändert), lokaler Härtungszweig (nach Delta-Review freigegeben).
- **Lücke:** der letzte Fehlerbehebungsstand der Selbstregistrierung (`820fe46c`) ist nur von mir am Diff geprüft und im Volllauf grün, aber nicht erneut von Opus gegengeprüft.
- Selbstregistrierung bleibt aus (zweiter Verschluss, Tagesgrenze, Zustimmungsnachweis). Rechtstexte sind Entwurf mit Betreibermarken; keine Freigabe.
- Quellenprüfung (Haiku) hat Befunde zu Betreiberzugängen und einem Secret-Scan-Treffer auf einem veralteten Branch geliefert; ich bewerte sie nach der Konsolidierung selbst, Einzelheiten bleiben lokal.

## 7. Tests und unabhängige Reviews
- Volllauf je Bündel `rc=0` (Stufen inventur-konsole, v4-inventar, typen, lint, kennzahlen, vitest-schnell, vitest).
- Gezielt grün: FACH-MIX 177/177, Tarif-Textabgleich 794/794 (46 Dateien), Härtung/PUSH-1 ca. 3.900 Tests in zwei Läufen, Typen und eslint ohne Befund.
- Browser: nur die Zwischenabnahme, isoliert, ein Lauf gleichzeitig.

## 8. Fehlgeschlagene Prüfungen und Regressionen
- 1112a: RST-3 (Paketstatus), behoben. 1112b: Typfehler (JSDoc), dann drei Wächtertests (freie Uhr, fehlende Verdrahtung, Kollisionsvermerk), behoben. 1112d: Rechtstext-Prüfsumme nach Textüberarbeitung, nachgeführt. 1112c: Kommentarkonflikt aufgelöst.
- Bekanntes Worktree-Artefakt: `release-pruefung` meldet bei einem `node_modules`-Symlink im Worktree „unbekannte Datei“; im Hauptverzeichnis grün.
- Keine Regression auf `acc45` nach Integration festgestellt.

## 9. Entwicklungs- und Produktionsstand
Entwicklung `3ffb37a0`. Produktion `b698166b`. Alle Schalter aus. Wiederanlaufstand aktuell (`docs/CENTRIC-STAND.md`, Abschnitte „Entwicklungsstand 11.12. 11:55“ und „Konsolidierter Betreiberauftrag“).

## 10. Blockaden und Risiken
- Keine technische Blockade. Release-Voraussetzungen (siehe 5) liegen beim Betreiber bzw. in den Nachweisen.
- Risiko: Umfang wächst durch UMFANG-2 (elf benannte plus rund 25 weitere zurückgestellte Punkte; ZEIT-D ohne Registereintrag, BETREIBERSITZUNG BLOCKED ohne Grund) — Prognose muss neu gerechnet werden.
- Widersprüche in Altunterlagen (Altfeed-Stichtag, Statusangaben E-10..E-21, React 19/ESLint 10 „vor/nach Markteinführung“) werden in der Konsolidierung bereinigt, nicht geraten.

## 11. Eingesetzte Werkzeuge und tatsächlicher Nutzen
Vitest und eslint (alle Pakete), `werkzeug/integrieren.sh` (vier Volläufe mit Rollback bei Fehler), Playwright und axe-core über `isoliert.sh` (Zwischenabnahme; hat konkrete Kontrast- und Tastaturbefunde geliefert), Opus-Reviewer (fünf Reviews, davon drei mit echten Mängeln), Gitleaks (Fingerprints). Firecrawl, Mobile Agent Testers und Lighthouse wurden noch nicht eingesetzt; ihre lokale Eignung wird in der Zwischenabnahme geprüft, bisher keine Behauptung.

## 12. Kontingent, Ressourcen, Kosten
- Wochenverbrauch 27,0 %, Reset Di 15.12. 13:00 (96,2 h), Rate 0,64 %/h (6 h: 1,05; 24 h: 0,23), Prognose laut Werkzeug bei Reset 89 %; Reserve bis 100 % rund 11 Punkte, also nahe der verlangten Mindestreserve von 10 Punkten.
- Seit dem Wiederanlauf (22,0 % um 08:45) ca. +5 Punkte.
- Besetzung tatsächlich: Koordinator Sonnet; Sonnet-Worker 4 laufend (Zwischenabnahme, Konsolidierung, Preise, 2FA), drei weitere in diesem Zeitraum abgeschlossen; Haiku 2 (beide abgeschlossen); Opus-Reviewer 1 (läuft). Opus-Advisor sitzungsweise gesetzt.
- Status: **im nachhaltigen Verbrauchskorridor des Intensivbetriebs**; die Werkzeugprognose von 89 % liegt am oberen Rand — bei weiterem Anstieg Zuschnitt prüfen, nicht reflexartig pausieren. Last des Rechners niedrig (≈1,6), Parallelisierung möglich. API-Modus `abo`, 0,0066 von 190 USD verbraucht.

## 13. Nächste Schritte
Konsolidierungsergebnis prüfen und Rückbericht; Review `haertung/prod-push-1112` auswerten, dann Bündel 1112f (Härtung/PUSH-1 nur mit `CENTRIC_GESCHUETZT_OK=1` und nur für die freigegebenen Pfade); Ergebnis der Zwischenabnahme bewerten und integrieren; Preisversion und 2FA-Assistent nach Review; weitere zurückgestellte Pakete (UMFANG-2) auf freie Worker verteilen; isolierte lesende Bestandsanalysen (ZAEHL-1, SICHT-1-AUTO) nur mit lokalem Skript, das Aggregate ausgibt.

## 14. Gesamtfortschritt und Prognosen
Technische Fertigstellung: Prognose **nicht belastbar bis zur Neubewertung des Umfangs** (UMFANG-2 und SCOPE-1 vergrößern ihn, die Konsolidierung liefert die Paketzahl). Ich nenne keine Zahl, bevor die Paketliste steht. Unterscheidung: vorbereitet/implementiert/geprüft/integriert/ausgeliefert/produktiv abgenommen ist in Abschnitt 4 und 5 getrennt.
