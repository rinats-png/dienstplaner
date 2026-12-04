# CENTRIC – Fortschrittsbericht 04.12.2026, 11:00

- Sollzeit: 11:00 MEZ. Istzeit: ~10:45 MEZ, geschrieben vor dem Termin.
- Zeitraum: 09:00–11:00 MEZ.
- Push: Dieser Bericht ist getrennt committet, auf dem letzten geprüften Stand. Die lokalen Merges seit 09:00 sind **nicht** enthalten, ihr Volllauf läuft noch (Nr. 8).

## 1. Kurzfassung
- **E-8 wartet auf dich.** Das App-Bild `5a1dca7b` ist seit 09:23 live. Die Anleitung für Termius und den Authenticator steht im Chat. Ich brauche die vier Kontrollzeilen.
- **Ausgeschaltet zusammengeführt** (lokal, Volllauf läuft):
  - S7 nach deiner Nr. 1 (berechtigte Person statt Leitung, Stichtag je Betrieb), mit zwei Nacharbeitsrunden nach Opus;
  - E7-W;
  - P18 Nr. 4;
  - S-6-Vorbereitung;
  - das Klinik-Paket nach Nr. 4;
  - P18-11 (a) mit der WCAG-Matrix als eigenem CI-Job;
  - die 90 Tage für Verwalterschlüssel nach Nr. 5.
- **Branchenmodule technisch vollständig** (Zweig `w56/module`), aber noch nicht im Hauptstand:
  - E-3, Stempeln je Abschnitt bei geteilten Diensten (D-2) und das Kontrollintervall im Wachbuch (W5-b);
  - alle sechs Opus-Befunde behoben;
  - vor dem Merge folgt der Volllauf.
- **B-3 und A5** nach Nr. 6 und Nr. 7 sind umgesetzt (Zweig `w57/b3-a5`). Das Opus-Review läuft.
- Leerlauf gab es kaum (Abschnitt 5).

## 2. Kennzahlen (`werkzeug/kennzahlen.mjs`; im 09:00-Bericht fehlend, hier nachgezogen)
| Kennzahl | Wert | Rechnung |
|---|---|---|
| **Gesamtfortschritt** | **82,4 %** | (101,3 Funktionspunkte + 42,1 Designpunkte) / (127 Funktionen + 47 Ansichten) = 143,43 / 174 |
| **Funktionsfortschritt** | **79,8 %** | Mittel über 127 Funktionen. Je Funktion 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft |
| **Designfortschritt** | **89,6 %** | 47/47 Ansichten umgesetzt (100 %); Abnahme: 12 deckungsgleich, 33 geringe Abweichung, 2 Abweichung |

- **Funktionen:**
  - entwickelt 105 ja und 22 teilweise;
  - live 92 / 25 / 10;
  - live geprüft 71 / 15 / 41.
- **Nach Bereich:** Planung 94,3 %, Team 95,5 %, Kommunikation 88,5 %, Daten und Abschluss 87,0 %, Prüfung und Planer 86,2 %, Website 89,0 %, Datenschutz und Betrieb 77,0 %, Zugang 63,9 %, **Branchenmodule 51,9 %** (niedrigster Bereich).
- **Warum sich seit 07:00 kaum etwas bewegt:** Die Integrationen von heute sind ausgeschaltet. Sie ändern weder „live“ noch „live geprüft“, und die meisten Funktionen standen schon auf „entwickelt“.
- **Was die nächsten Schritte bewirken:**
  - Mit dem Merge von `w56/module` steigt der Bereich Branchenmodule auf **56,9 %** (K1–K4 entwickelt).
  - Wirklich große Sprünge kommen erst mit der Auslieferung und den Live-Prüfungen nach E-8, vor allem im Bereich Zugang.

## 3. Ergebnisse 09:00–11:00
| Thema | Ergebnis | Prüfung |
|---|---|---|
| App-Auslieferung `5a1dca7b` | Live 09:23. Enthält die Paketbeschreibungen und die E-8-Doku. Rückweg `.vor-20261204T082246Z` (vorher 73cb0ceb). Sicherung vorher und nachher. | Probe auf der Kopie; `/gesund` 200, kein Fehler im Log (geprüft 10:24) |
| S7 Nr. 1 (W47/W48) | Die zweite Freigabe darf eine andere personengebundene Person geben, die ausdrücklich zur Lohnfreigabe berechtigt ist. Der Stichtag gilt je Betrieb, nie automatisch global, frühestens 01.02.2027. | 3 Opus-Runden |
| S7 Nacharbeit 1–2 | Alter von Bindung und Faktor mindestens 30 Tage; Personenstempel immer gesetzt (fehlender Stempel gilt als „jung“); wirkungsloser TOTP-Vergleich entfernt und Doku ehrlich; Hostverlust des Widerrufbuchs fail-closed (Generationsmarke, RESTORE-ANLEITUNG). Die Planer-Rechenkette erreicht `schalter.mjs` nicht mehr, die Positivliste ist unverändert. | Gruppen intelligence, lohn, s7: 1459/1460 |
| Klinik-Paket (Nr. 4) | Klinik enthält Pflege ohne Doppelberechnung, im Register, bei der Freischaltung, beim Preis, in der Konsole, auf der Website und in der Doku. | Opus: ohne Befund |
| P18-11 (a) und WCAG-Matrix | Hinweis statt Sperre; die Matrix ist ein eigener CI-Job. | Opus: in Ordnung |
| Verwalterschlüssel 90 Tage (Nr. 5) | Gilt für neue Ausstellungen. Keine rückwirkende Verkürzung, also kein Risiko für E-8. Der Ablauf wird in der Betreiberlage angezeigt, ab 21 Tagen mit Hinweis. | Tests `w55-*` |
| E7-W Mail-Wächter (W53) | Die Vertragsadresse wird nur angeschrieben, wenn sie als Kontoadresse im selben Betrieb bestätigt ist. | Wächter grün |
| S-6 (W51) | Rückweg ersetzen und prüfen, Löschvorschau, befüllte Probe, Z10-Sicherungsnachweis. Der Test der Löschvorschau läuft jetzt mit fester Uhr. | Prozesswache grün |
| Branchenmodule (W56) | E-3 übernommen. D-2: zweites Stempelpaar, die Lücke zählt nicht, Prüffälle; Ruhezeit ab dem Ende des zweiten Abschnitts; Nachtarbeit mit beiden Abschnitten. W5-b: Kontrollintervall eingehängt. Standortdaten des zweiten Paars löscht der Löschlauf jetzt mit. | Opus: 4 MITTEL und 2 NIEDRIG, alle behoben; 3767/3768 |
| B-3 und A5 (W57) | Platzhaltersitzungen dürfen nicht veröffentlichen und nichts übernehmen; ab Tag 61 Hinweis an die Leitung und Ausweis in der Inventur, kein Entzug. Daten Dritter in der Auskunft nur mit Rolle. | 179 Dateien grün; Opus läuft |
| Volllauf nach dem ersten Merge-Block | 4 Wächter rot: Drift der Rechenkette und freie Uhr in einem Test. Beides behoben, ohne Assertions abzuschwächen. | Neuer Volllauf läuft |

## 4. Produktion
- Live ist `centric-dp:5a1dca7b`, healthy. `/gesund` und die App antworten mit 200, es gibt keine Fehler im Log.
- Unverändert vor E-8: ein aktiver Verwalter, ohne zweiten Faktor; der Ursprungsschlüssel ist noch gesetzt.
- Es wurde kein Schalter geändert und keine Rückwegkopie gelöscht.

## 5. Zeit, Leerlauf, Agenten
- **Aktive Entwicklung:** 09:00–11:00 durchgehend mit zwei Agenten. Beide Worker waren zusammen etwa 1 h 50 min aktiv, gezählt in Agentenstunden ohne Wartezeit auf Testläufe.
- **Leerlauf:**
  - W48 etwa 5 min (10:00–10:05, nach Abschluss zwischen Review und Folgeauftrag);
  - W46 etwa 3 min (10:20, wegen der Grenze von zwei Agenten neben dem Opus-Review).
  - Der Koordinator wartete etwa 25 min auf zwei Volllauf-Ergebnisse; in der Zeit liefen die Worker weiter.
- **Abgeschlossene Worker-Aufträge (9):**
  1. S7 Nr. 1;
  2. S7 Nacharbeit 1;
  3. Drift-Fix;
  4. S7 Nacharbeit 2;
  5. W53;
  6. Uhr-Fix S-6;
  7. W56 E-3/D-2/W5-b/K1–K4;
  8. W56 Opus-Befunde;
  9. W57 B-3/A5.
- **Opus-Reviews (3 abgeschlossen, 1 läuft):** W52/W54/W50 gemeinsam; W56; S7. W57 läuft.
- **Jetzt aktiv:** W46 an der WCAG-Matrix (2.4.11 bei 320 px) und das Opus-Review für W57. W48 bekommt den nächsten Auftrag nach dem Review (höchstens zwei gleichzeitig).

## 6. Token 09:00–10:41 MEZ
| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet | 1034 | 0,84 M | 255 M | 3,1 M |
| Opus | 135 | 0,09 M | 19 M | 0,8 M |

- Je abgeschlossenem Worker-Auftrag sind das etwa 0,1 M Output und 30 M Cache-Lesen.
- Der Cache-Anteil ist hoch, weil lange Arbeitssitzungen fortgesetzt werden.
- Opus macht weniger als 10 % des Outputs aus und hat in 3 Reviews 15 echte Befunde geliefert, darunter einen Datenschutzbefund und zwei zu ArbZG.

## 7. Prognosen
| Ziel | Annahme | Prognose |
|---|---|---|
| Grüner Volllauf, Push des Hauptstands | ohne neue Wächterbefunde | ~11:15 |
| Merge `w56/module` und `w57/b3-a5` mit Volllauf | Opus W57 ohne HOCH-Befund | ~12:30 |
| Nächste App-Auslieferung (alles ausgeschaltet) | grüner Volllauf, Probe auf der Kopie | heute Mittag. Am besten nach E-8, sonst ohne E-8-Abhängiges |
| E-8 abgeschlossen | deine 4 Kontrollzeilen | 15–20 min nach deinem Start |
| Branchenmodule live prüfbar | Pilot im Prüfbetrieb zugebucht (deine Entscheidung) | sofort danach |
| Z10 | E-8, wirksames Ablösebuch, geprüfte Widerrufbuch-Sicherung (S-6-Ablauf mit dir) | frühestens heute Abend |

## 8. Externe Repositories
- In diesem Zeitraum gab es keine neuen.
- Repomix und Hallmark wurden nicht genutzt, `imagegen.mjs` ebenfalls nicht. Es gibt keinen neuen Messwert.
- Die Arbeit lief vollständig im Projekt-Repository und mit den vorhandenen Testwerkzeugen.

## 9. Für dich zu entscheiden (neu)
1. **S7: Betrieb mit nur einer Leitung.**
   - Opus sieht dort als einzige echte Hürde gegen eine Scheinperson, dass du jede Vergabe des Einzelrechts „Lohnfreigabe“ freigibst.
   - Vorschlag: In Betrieben mit genau einer Leitung braucht die Vergabe deine Freigabe als Betreiber (nach 2FA).
   - Bis zu deiner Entscheidung ist das nicht gebaut. Der Schalter bleibt ohnehin aus.
2. **Alte Preisversion vom 24.11.2026:**
   - Unter ihr würde Klinik zusammen mit Pflege doppelt zählen.
   - Heute ist darunter nichts buchbar.
   - Vorschlag: Sie bleibt historisch, neue Buchungen nur unter der aktuellen Version (technische Sperre).
3. **Branchenmodule:**
   - Pilot im Prüfbetrieb zubuchen? Das ist Voraussetzung jeder Live-Prüfung, und es ist eine Buchung, also deine Entscheidung.
   - Ein einzelnes Stempelpaar über die Lücke eines geteilten Dienstes: Vorschlag ist, es zur Prüfung zu stellen statt automatisch zu kürzen.
4. **B3-2 Leseansicht und Assistent für die Leitung:** Dazu fehlt eine Designreferenz unter `design/`. Vorschlag: Ich baue es nach den bestehenden Mustern der Betriebslage, ohne neue Formen.

## 10. Offene Übermittlungen
Unverändert. Die beiden Teile (D Nr. 20 ff., Abschnitt 9 ff.) ergänzt du separat.

## 11. Nächste Schritte
1. Volllauf auswerten. Bei grün den Hauptstand pushen.
2. `w56/module` mergen, nach dem Opus-Review auch `w57/b3-a5`, jeweils mit Volllauf.
3. Ich warte auf deine E-8-Rückmeldung. Danach `CENTRIC_ADMIN` entfernen, das Kontrollskript tauschen und den integrierten Stand ausliefern.
4. Den S-6- und Widerrufbuch-Ablauf in einer kurzen Form für dich vorbereiten (Nr. 3).
5. Nächster Bericht 13:00 MEZ.
