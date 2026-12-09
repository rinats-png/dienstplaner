# CENTRIC – Morgenbericht 09.12.2026, 07:00

Zeitraum: seit dem Tagesabschluss 08.12. 19:00.

## 1. Management-Zusammenfassung
Die Anwendung `b698166b` wurde heute 06:25 MEZ **produktiv ausgeliefert** (REL-APP-2, vom Betreiber freigegeben, erster Versuch erfolgreich, Rückweg nicht nötig). Sicherung und Wiederherstellungsprobe vor und nach dem Wechsel ok, Kontrollen von außen grün. Alle zehn neuen Schalter und die Kappung bleiben aus. Der Verbrauch liegt im Toleranzband. Stand: **ausgeliefert**, noch nicht produktiv abgenommen.

## 2. Offene Betreiberentscheidungen und persönliche Handlungen
🟠 Persönliche Handlung: Anmeldung und kurze Sichtprüfung der ausgelieferten App (Abnahme).
Offene Entscheidungen (Kennungen unverändert; Optionen und Empfehlungen in der lokalen Entscheidungsliste): ED-1…ED-7 samt einmaliger Einrichtung (ca. 3,5 h) für die Auslieferung ohne Betreiberbefehle; „Abnahme ok, Kopien löschen“ (alte Serverkopien); E-KONTO-1/2; CI-SCAN-1; RECHT-1-SELBSTSTART (Empfehlung B); BETRIEB-1; RECHT-1-Betreiberliste; BD-4; WEB-FD-1. REL-APP-2 ist erledigt. Schweigen gilt nicht als Zustimmung. Vor dem ersten Monatsabschluss 2027 müssen Betriebe ihren Kontobeginn setzen (E-KONTO-3 ist live).

## 3. Fortschritt seit dem letzten Bericht
Integriert: abwesenheit-einteilungen, release-reste (Paketstände, Kennzeichnung vorläufiger Vorgaben, Lohnausgabe im gleichen Personenkreis), Exportumfang-Prüfung, Serena-Statuskorrektur, zwei Barrierefreiheitskorrekturen. Daraus Release-Kandidat gebildet, geprüft, gebaut und ausgeliefert.

## 4. Pakete
Ausgeliefert: Stundenkonto E-KONTO-3, Dienstarten-Archiv, Ergebnisse der Anwenderabnahme, Löschbucheintrag, Plandatenfrist, Lohnausgabe-Zugriffsbindung. Zurückgestellt: `fix/modulreste` (WEB-FD-1). Laufend: keine Agenten; die Produktentwicklung setzt jetzt in den bestehenden Paketen fort (WP-19.8, WP-19.12-Rest, IMP-8, WP-I24, N14/WP48.9/Variante C).

## 5. Produktive Auslieferungen
`centric-dp:b698166b` (`sha256:69fff032…114d`) seit 09.12. 06:25 MEZ; Notiz `docs/acc45/REL-APP-2-AUSLIEFERUNG-2026-12-09.md`. Rückweg nur `centric-dp:f0d1e9c5`, nie das vorherige Image. Einschränkungen nach einem Rückwechsel stehen in der Freigabevorlage.

## 6. Sicherheit und Datenschutz
Keine neuen Vorfälle. Dependabot-Hinweise bewertet (nur Entwicklungsabhängigkeit, auf `acc45` behoben). Löschschalter nicht gesetzt (vom Skript erzwungen).

## 7. Tests und unabhängige Reviews
Volllauf grün (ca. 22.300 Tests), Lint, Typen. Browser isoliert 492 bestanden. Unabhängige Reviews: Datenverträglichkeit, Löschregel und Texte, Auslieferungsskript (Review plus Nachprüfung der Auflagen). Skript: 68 Attrappenfälle, 28 Gegenproben.

## 8. Fehlgeschlagene Prüfungen und Regressionen
Prüfung `verdrahtung` rot (neue Testdatei nicht verdrahtet), ohne Abschwächung behoben. Drei echte Barrierefreiheitsfehler im Browserlauf gefunden und behoben; drei Fehler der Prüfumgebung (Chromium meldet unter reinem Loopback „offline“) bleiben als Nachpflege. Ablauffehler: Integration zunächst mit nicht gepushtem Zweig, Selbstlink `node_modules/node_modules`, ein Agent brach am API-Fehler ab (neu gestartet).

## 9. Entwicklungs- und Produktionsstand
Entwicklung und Produktion stehen auf demselben Anwendungsstand `b698166b`. Deploy-Änderungen (Alarm, Härtungssoll, Inventurkonsole) und Rechtstexte sind nicht im Image. Vom Betreiber abgenommen: noch nichts.

## 10. Blockaden und Risiken
E-DEPLOY wartet auf Betreiberentscheidungen. Nicht geprüft: echte Produktivdaten (Proben synthetisch), Jahreswechsel 2027. Ab 01.01.2027 ist der Rückweg nur Notlösung. Kappung rechtlich offen (RECHT-1). Die Plandatenfrist ist nicht abschaltbar; ein Hinweistext ist in einem Randfall ungenau (Folgerelease).

## 11. Werkzeuge und Nutzen
`rtk` und `repomix` verfügbar, kaum gebraucht; Serena ruht (SERENA-2 B); Graphify nicht eingesetzt; Context Mode nur zur Suche. Nutzen belegt: isolierte Browserprüfung (3 echte Fehler gefunden), Attrappentests des Auslieferungsskripts.

## 12. Kontingent, Ressourcen, Kosten
Woche 11,0 % verbraucht, Reset Di 15.12. 13:00 (150 h). Rate 0,53 %/h (6 h: 0,42; 24 h: 0,65) gegen verträglich ca. 0,51 %/h; Prognose bei Reset 91 %. Status: **im nachhaltigen Verbrauchskorridor**; Messbasis mittel (18 h). Modelle: Opus für Datenverträglichkeit, Löschregel und Skriptreview; Sonnet für Browserfehler, Images, Skript, Koordination; Haiku nicht eingesetzt. API: 0,0066 USD, 189,99 USD verfügbar, keine Aufladung. Einsparung durch frische kompakte Kontexte, keine doppelten Reviews, nur Nachprüfung der Auflagen. Mobile Push ist deaktiviert.

## 13. Nächste Schritte
Produktentwicklung in den bestehenden Paketen; Aufräumen (Worktrees kandidat und integration); Nachpflege (Dummy-Schnittstelle in `isoliert.sh`, Fokusrahmen auf weiteren dunklen Flächen, Hinweistext `modulstand.js`). 13:00 Zwischenbericht; Erfolgskontrollen 10.12., 12.12., 16.12.

## 14. Gesamtfortschritt und Prognosen
Fertigstellungsmodus: Umfang eingefroren, kein neues Hauptpaket. Release-Stand: vorbereitet, implementiert, geprüft, integriert und **ausgeliefert**; produktiv abgenommen: nein. Der verbleibende Aufwand liegt bei Rest-Paketen und E-DEPLOY, nicht bei neuen Funktionen.
