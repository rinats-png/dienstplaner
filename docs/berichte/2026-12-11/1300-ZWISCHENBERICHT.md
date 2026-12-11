🔴 BETREIBERENTSCHEIDUNG ERFORDERLICH (D-01, D-02, D-03; keine davon heute dringend, Frist 01.01.2027 bzw. vor E7-A)

# Zwischenbericht 11.12.2026 13:00 (Zeitraum seit Morgenbericht 07:00 und Wiederanlauf 08:45; Stand 13:05)

## 1. Management-Zusammenfassung
- Vier Integrationsbündel (1112a–1112e) liegen auf `acc45/steuerung-archiv` (HEAD `3ffb37a0`), jeweils nach Volllauf. Bündel 1112f (Produktionshärtung, PUSH-1, Paketstatus-Dokumentation) läuft im Volllauf (bisher alle Stufen `rc=0`). **Nichts davon ist ausgeliefert**; Produktion unverändert `centric-dp:b698166b`.
- Der konsolidierte Betreiberauftrag (eingegangen 12:25) ist verarbeitet: 122 Beschlüsse zugeordnet, 37 Betreiberblockaden geschlossen, nur **drei Entscheidungen jetzt fällig** (statt 40 in Fassung 2). Neue Befugnisse (Aktivierung, Auslieferung künftiger Releases, geschützte Workflows) gelten mit den im Auftrag genannten Voraussetzungen, nicht rückwirkend für den REL-APP-3-Digest.
- Neue Preisversion `2026-12-11` mit gemeinsamer Preisquelle ist implementiert und im unabhängigen Review; Version 2026-12-03 bleibt unverändert; nichts ist buchbar.
- Intensivbetrieb läuft ohne Drosselung; Kontingent 27,0 %.

## 2. Offene Betreiberentscheidungen und persönliche Handlungen
Vollständig im Wortlaut lokal (`ENTSCHEIDUNGSLISTE-FASSUNG-3-2026-12-11.md`); hier die Kurzfassung mit unveränderter Kennung:
- **D-01 REGEL-1-Konflikt.** Markenfreie Rechtstexte (REGEL-1 B) stehen gegen die zurückgestellten Vertragsparameter (Haftung, Gerichtsstand, anwaltliche Prüfung); AGB, AVV und Einzelvertrag können bis 01.01.2027 nicht markenfrei werden. Optionen: A AGB/AVV/Einzelvertrag/VVT bis zur Rechtsprüfung in der Anwendung nicht anzeigen (Impressum und Datenschutz markenfrei, sobald die Tatsachen vorliegen); B alle Texte mit Hinweis „rechtlich nicht geprüft“; C REL-APP-3 erst nach Beseitigung aller Marker; D REGEL-1 B lockern. **Empfehlung A.** Ohne Antwort wird nichts mit sichtbaren Markern ausgeliefert. Antwort: „D-01 A“.
- **D-02 REL-APP-3-Freigabeweg.** Das bedingte Ja vom 10.12. galt dem Vorgänger `e081d1df`; Kandidat ist `4171ec19`. Optionen: A Ja gilt für die Linie; B einmalige digestbezogene Freigabe, wenn der Stand vollständig geprüft vorliegt; C NEU-01 C auch für REL-APP-3 (vom Auftrag ausgeschlossen). **Empfehlung B.** Fällig erst mit Abschluss der Prüfung; bis dahin wird nichts ausgeliefert. Antwort: „D-02 B“.
- **D-03 Zweitfreigabe für das Zurücksetzen der Betreiber-2FA.** Optionen: A zweite Vertrauensperson; B externe Instanz; C zurückstellen bis zur gemeinsamen Einrichtung des Auslieferungstors. **Empfehlung C.** Nicht vor REL-APP-3; ohne Antwort ruht nur E7-A. Antwort: „D-03 C“.
- Terminiert: kommerzielle Markteinführung, Design-Übernahme nach Design Freeze, Rechtsprüfung vor Markteinführung.
- Persönliche Handlungen (Auftrag Teil T, 32 Einträge, 8 terminiert): vor REL-APP-3 relevant sind IONOS-AVV-Ablage, Acronis-Lauf und -Nachweis, Code-Rotation Z1–Z7 (P0, Einordnung durch den Koordinator steht noch aus). Nicht blockierend für unabhängige Arbeit.
- Aus der Facharbeit: P2-17 (Ampel bei fehlendem Bedarf, Empfehlung B), P2-20 (Drei-Wege-Abgleich im Server), P2-22 (Qualifikationen an `org.edit`, Empfehlung B2), P2-32 (Tourzustand lösen, Empfehlung A) — niedrige Priorität, Ersatzannahmen laufen.

## 3. Fortschritt seit dem letzten Bericht
- Integriert (1112a–e): Paketregister und Gitleaks-Fingerprints; Auskunft (WP-I24); Pfeffer-Startprüfung (ABN-C1); WP-I16/I20; WP-19 und E2E-Specs Funktionsdienst/Posten; Selbstregistrierung vollständig (Schalter aus, Verschluss); Rechtstexte Variante B als Entwurf; FACH-MIX-Korrekturen; Tarif-Textabgleich (Tour, Handbuch, Website-Quelle, Doku).
- Konsolidierung der Betreiberbeschlüsse fertig; Paketstatus nachgeführt (BLOCKED 117 → 105, READY 26 → 38).
- Preisversion `2026-12-11` und gemeinsame Preisquelle implementiert (Review läuft).
- Produktionshärtung und PUSH-1 implementiert, Review mit Auflagen, Nacharbeit umgesetzt (1112f läuft).
- Zwischenabnahme (autonom, Playwright/axe isoliert): elf Commits (Kontrast, Tastaturbedienung, Beschriftung); noch nicht abgeschlossen und nicht integriert.

## 4. Abgeschlossene, integrierte, laufende Pakete
- **Integriert:** siehe 3 (Bündel 1112a–e).
- **Im Volllauf:** 1112f = `haertung/prod-push-1112` plus `doku/auftrag-1112`.
- **Implementiert, im Review:** `preise/version-1211-1112` (Opus).
- **Implementiert, unabhängig geprüft, bewusst lokal:** ein Härtungszweig (Einzelheiten nur lokal).
- **Laufend (Sonnet):** Zwischenabnahme; geführter 2FA-Einrichtungsassistent (`s5/2fa-assistent-1112`); ZEIT-Gruppe ZEIT-B, N08C-EINSAETZE, P2-38 (`zeit/buendel-1112`).
- **Eingeplant (48 neu bearbeitbare Pakete, 20 sofort):** INTEL (WP-I30/I31/I35), LOGIN (ABN-A2/S2, Opus), IMPORT (IMP-8), K4, CI/Workflows (GATE-EW3, REL-2 nach Review), TARIFDURCHSETZUNG (T6/R7/R8 serverseitig, eigenes Paket), DEP-3/DEP-4 im ruhigen Fenster.

## 5. Produktive Auslieferungen
Keine. Produktion `centric-dp:b698166b`, Rückweg `centric-dp:f0d1e9c5`; REL-APP-3-Kandidat `4171ec19` unberührt. Vor REL-APP-3 fehlen: Entscheidung D-02 und D-01-Weg, neuer Kandidat mit Identitätsnachweis (Textänderungen seit dem Kandidaten), Acronis-Lauf, Image-Bau auf dem VPS, Review der Skripte, IONOS-AVV-Ablage.

## 6. Sicherheit und Datenschutz
- Unabhängige Opus-Reviews heute: WP-I24/ABN-C1, Rechtstexte, Selbstregistrierung (zweimal „nicht freigegeben“, behoben), FACH-MIX (Berechtigungsentscheidung nachweislich unverändert), lokaler Härtungszweig, Produktionshärtung/PUSH-1 (freigegeben mit Auflage B1: gesperrte Anmeldung zählte als 5xx und hätte Fehlalarme erzeugt, jetzt Status 423; Hinweise C1–C4 umgesetzt).
- **Lücken:** (a) Selbstregistrierung-Fehlerbehebungsstand `820fe46c` nicht erneut von Opus geprüft; (b) die Nacharbeit zu Härtung/PUSH-1 habe ich selbst am Diff geprüft, kein zweiter Opus-Review; (c) Bündel 1112f ändert drei geschützte Pfade unter `deploy/` (`haertung-soll.json`, `haertung-pruefen.py`, abgeleitete `inventur-konsole.sh`) mit `CENTRIC_GESCHUETZT_OK=1`; die Datei `inventur-konsole.sh` ist nur eine abgeleitete Folge der freigegebenen Härtungsänderung, der Reviewer hat die Ableitung bestätigt, eine ausdrückliche Einzelfreigabe dafür liegt nicht vor.
- PUSH-1: Echtgerätenachweis (Android/iOS-PWA) offen, nicht behauptet. Selbstregistrierung bleibt aus, Rechtstexte Entwurf, keine Freigabe.
- Quellenprüfung hat sicherheitsrelevante Altbefunde ergeben (Details nur lokal); Einordnung steht aus.

## 7. Tests und unabhängige Reviews
- Volllauf je Bündel `rc=0` (1112a–e); 1112f: bisher alle Stufen `rc=0`, Endstand folgt.
- Gezielt grün: FACH-MIX 177/177; Tarif-Textabgleich 794/794; Härtung/PUSH-1 259 + ca. 3.900 (zwei Läufe); Preispaket `pruefung:g9` 398/398, 79 Preis-/Gateway-Dateien 1.908, Rechtstext/Doku/Website 1.252 grün; Typen und eslint sauber.
- Browser: nur die Zwischenabnahme, isoliert, ein Lauf gleichzeitig.

## 8. Fehlgeschlagene Prüfungen und Regressionen
- Während der Integrationen behoben: RST-3-Status (1112a), Typfehler und drei Wächtertests (1112b), Rechtstext-Prüfsumme (1112d), Kommentarkonflikt (1112c); Pins `v4-3b` (Härtung), `website-quelle` (Preise).
- Bekanntes Worktree-Artefakt: `release-pruefung` meldet den `node_modules`-Symlink; im Hauptverzeichnis grün.
- Keine Regression auf `acc45` festgestellt.

## 9. Entwicklungs- und Produktionsstand
Entwicklung `3ffb37a0` (+ 1112f nach Volllauf). Produktion `b698166b`. Alle Schalter aus. Wiederanlaufstand aktuell, inklusive Kurzfassung des Auftrags.

## 10. Blockaden und Risiken
- Keine technische Blockade für die Entwicklung. Auslieferungsvoraussetzungen siehe 5.
- Unklarheiten im Auftrag (23, lokal): u. a. Pilotdauer 60 Tage gegen frühere 14 Tage (Auftrag gilt), Acronis-only gegen die dokumentierte restic-Sicherung (Klärung bei BETRIEB-1c), Docker-Testcontainer ohne Docker auf dem Lenovo, Rechtsregister im öffentlichen Repository (wird lokal geführt), Altfeed-Stichtag 01.12.2026 gegen 01.02.2027, E-10 doppelt belegt. Geklärt: der GitHub-Token trägt den Scope `workflow`, Änderungen geschützter Workflows sind technisch möglich (mit Review).
- Offen aus dem Preispaket: serverseitige Tarifsperre (T6/R7/R8) bewusst nicht umgesetzt, würde bestehende Basis-Betriebe beschneiden, eigenes Paket; Eingabeprüfung der neuen Preisfelder beim Speichern fehlt (fail-closed beim Rechnen); Intelligence-Gateway nicht verdrahtet; Pilotfenster in ganzen Monaten ist eine Annahme.
- Umfangsrisiko: UMFANG-2 und SCOPE-1 (48 neu bearbeitbare, 11 benannte plus rund 25 weitere zurückgestellte Punkte).

## 11. Eingesetzte Werkzeuge und tatsächlicher Nutzen
Vitest/eslint/Typprüfung (alle Pakete), `werkzeug/integrieren.sh` (fünf Volläufe mit Rollback), Playwright und axe-core über `isoliert.sh` (Zwischenabnahme; konkrete Kontrast- und Tastaturbefunde), Opus-Reviewer (neun Review- und Delta-Review-Läufe, davon fünf mit echten Auflagen oder Mängeln), Haiku-Helfer (Quellenlücken: 39 neue Funde, 6 Widersprüche; Inventar zurückgestellter Pakete), Gitleaks (Fingerprints). Firecrawl, Mobile Agent Testers, Lighthouse: noch nicht eingesetzt, keine Behauptung.

## 12. Kontingent, Ressourcen, Kosten
- Wochenverbrauch **27,0 %**, Reset Di 15.12. 13:00 (96,0 h), Rate 0,64 %/h (6 h: 1,05; 24 h: 0,24), Prognose laut Werkzeug bei Reset **89 %**. Seit Wiederanlauf 08:45 (22,0 %) +5 Punkte; Reserve bis 100 % rund 11 Punkte, nahe der verlangten Mindestreserve von 10.
- Besetzung tatsächlich seit 07:00: Sonnet-Agenten seit 11:30 gestartet: 8 (drei laufend: Zwischenabnahme, 2FA, ZEIT; fünf abgeschlossen; frühere Worker des Vormittags nicht mitgezählt), Haiku 2 (abgeschlossen), Opus-Reviewer 1 (läuft, Preispaket). Opus-Advisor sitzungsweise gesetzt. Load 4,1.
- Status: **im nachhaltigen Verbrauchskorridor des Intensivbetriebs**, Prognose am oberen Rand. Kein Grund zur Drosselung; bei weiterem Anstieg Zuschnitt neuer Aufträge prüfen. API-Modus `abo`, 0,0066 von 190 USD verbraucht, keine Zusatzkosten.

## 13. Nächste Schritte
1112f-Ergebnis; Review Preispaket auswerten und integrieren; Ergebnis Zwischenabnahme bewerten und integrieren; 2FA-Assistent und ZEIT-Gruppe nach Review integrieren; nächste Gruppen starten (INTEL, LOGIN mit Opus, IMPORT, K4); Paket TARIFDURCHSETZUNG anlegen; lesende Bestandsanalysen ZAEHL-1 und SICHT-1-AUTO nur per Skript mit Aggregatausgabe; Einordnung der Altbefunde zu Code-Rotation und Betreiberzugängen; 19:00-Tagesabschluss.

## 14. Gesamtfortschritt und Prognosen
Technische Fertigstellung: Prognose **noch nicht belastbar** (Paketliste wurde erst durch die Konsolidierung erweitert). Ich nenne eine Zahl, sobald die 48 Pakete in Gruppen verplant und die ersten Durchlaufzeiten je Gruppe gemessen sind (frühestens im Abendbericht). Stufen bleiben getrennt: vorbereitet, implementiert, geprüft, integriert, ausgeliefert, produktiv abgenommen — ausgeliefert und produktiv abgenommen ist heute nichts.
