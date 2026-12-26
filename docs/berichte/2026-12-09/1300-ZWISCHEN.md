# CENTRIC – Zwischenbericht 09.12.2026, 13:00

Zeitraum: seit dem Morgenbericht 07:00.

## 1. Management-Zusammenfassung
Seit 07:00 wurde die Nachpflege nach dem Release umgesetzt, unabhängig geprüft und auf `acc45/steuerung-archiv` integriert (`75aa00b5`). Produktion unverändert bei `centric-dp:b698166b` (gesund, 0 Neustarts, Servernachkontrolle 12:15 ohne Befund). Der Verbrauch liegt deutlich unter dem Korridor; es gibt jedoch wenig freigegebene Arbeit, die ohne Betreiberentscheidung vorangeht.

## 2. Offene Betreiberentscheidungen und persönliche Handlungen
Keine neue persönliche Handlung. Die Anmeldung und Sichtprüfung der ausgelieferten App (Abnahme) bleibt offen. Offene Entscheidungen unverändert (Kennungen: ED-1…ED-7 samt Einrichtung, „Abnahme ok, Kopien löschen“, E-KONTO-1/2, CI-SCAN-1, RECHT-1-SELBSTSTART (Empfehlung B), BETRIEB-1, RECHT-1-Betreiberliste, BD-4, WEB-FD-1); Schweigen gilt nicht als Zustimmung. Der SSH-Zugang war nach einem WSL-Neustart kurz ohne Agenten; der Betreiber hat den Schlüssel wieder geladen, nach jedem Neustart ist das erneut nötig.

## 3. Fortschritt seit 07:00
- Nachpflege integriert: Dummy-Schnittstelle in `werkzeug/isoliert.sh` (Isolation unverändert, Chromium meldet nicht mehr „offline“), Fokusrahmen auf dunklen Flächen mit geprüftem Kontrast, korrigierter Hinweistext zur Plandatenfrist.
- Unabhängiges Opus-Review: Urteil „mit Auflagen“, alle umgesetzt (Streckenprüfung schließt bei Lesefehler, Test erkennt Standardrouten ohne Gateway, ehrlicherer Text, Rücknahme einer unsicheren Tabellenergänzung).
- Wiederanlaufstand aktualisiert.

## 4. Pakete
Integriert: `sammel/nachpflege-0912`. Ausgeliefert: nichts Neues (Auslieferung des Morgens bleibt `b698166b`). Laufend: keine Agenten.

## 5. Produktive Auslieferungen
Keine seit 06:25. Die Nachpflege wird mit dem nächsten Release ausgeliefert; ein eigenes Release ist nicht nötig.

## 6. Sicherheit und Datenschutz
Keine Vorfälle. Der Review des Isolationswerkzeugs fand keinen Weg nach außen (Verbindungsversuche scheitern, Fähigkeiten leer, Abbruchpfade per Mutation geprüft). Servernachkontrolle: Container gesund, Logs ohne Fehler, Sicherung vom Morgen in Ordnung.

## 7. Tests und Reviews
Integrationslauf grün (alle Stufen). Erster Versuch scheitert an der Doku-Prüfung (IP-Adresse im öffentlichen Betriebshandbuch); behoben ohne Änderung der Prüfung. Ein erster Integrationslauf wurde durch einen WSL-Neustart abgebrochen und sauber zurückgebaut.

## 8. Fehlschläge und Regressionen
Zwei Integrationsversuche ohne Wirkung (Neustart, Doku-Wächter); keine Regression. Die drei früher roten Browsertests wurden nach der Änderung noch nicht selbst erneut gelaufen (nur die Isolationsprüfung des Reviewers).

## 9. Entwicklungs- und Produktionsstand
Entwicklung `739c2af2`, Anwendungsstand der Produktion `b698166b`. Offen: `datenvertraeglichkeit.mjs` kennt die jüngsten Stände nicht; vor der nächsten Datenverträglichkeitsprüfung nachziehen.

## 10. Blockaden und Risiken
Die verbliebenen Pakete (WP-19.8, IMP-8, WP-I24, N14/WP48.9/Variante C, E-DEPLOY) hängen überwiegend an Betreiberentscheidungen oder Freigaben; daraus folgt geringer Verbrauch. Jahreswechsel 2027 weiter nicht erprobt (Kontobeginn der Betriebe vor dem ersten Monatsabschluss 2027).

## 11. Werkzeuge
`isoliert.sh` (Browserprüfung), Opus-Review als unabhängige Prüfung; `rtk`/`repomix` und Serena nicht eingesetzt.

## 12. Kontingent
Woche 11,0 % (seit 05:15 unverändert), Reset Di 15.12. 13:00 (144 h). Rate 0,27 %/h (6 h: 0,0; 24 h: 0,54) gegen verträglich ca. 0,51 %/h; Prognose bei Reset 50 %. Status: **unterhalb – zusätzliche Kapazität möglich**. Die Telemetrie meldet „stagniert“ (Wert seit über 7 h gleich, ganze Prozente); die Messung läuft, ob der tatsächliche Verbrauch so niedrig ist, ist nicht gesondert belegt. Modelle seit 07:00: Sonnet (Nachpflege), Opus (Review); Haiku nicht. Modus abo, API 0,0066 USD.

## 13. Nachmittag
Auslieferung der Nachpflege bündeln (nächstes Release), Datenverträglichkeitswerkzeug nachziehen, Rest-Nachpflege (Erneuter Lauf der drei Browsertests isoliert). Weitere Pakete nur innerhalb des eingefrorenen Umfangs; Entscheidungen des Betreibers beschleunigen die größeren Pakete. 19:00 Tagesabschluss; Erfolgskontrolle 10.12.
