# Kontextvergleich vom 07.12.2026

Historische Befunde zum Messzeitpunkt. Daraus folgt keine Freigabe.

## 8. Ergebnis des Versuchs (07.12., ein Paar, nur Hinweis)

| Messgröße | A (heutiger Einstieg) | B (gezielt) |
|---|---|---|
| Anfragen | 14 | 13 |
| Werkzeugaufrufe | 22 | 15 |
| Ergebniszeichen | 407 002 | 139 118 |
| Eingabe gesamt | 2 682 332 | 1 521 785 |
| davon Cache neu | 235 207 | 138 529 |
| davon Cache gelesen | 2 447 097 | 1 383 230 |
| Ausgabe | 20 702 | 13 522 |
| Dauer | 145 s | 96 s |

B braucht 43 % weniger Eingabe.

- **Qualität** (blind, ca. 28 überholte Stellen): A 28 nachgezogen, 4 Fehler (u. a. zu optimistisch „umgesetzt“). B etwa 22, 0 falsche Status, 6 Stellen übersehen.
- **Anforderungstreue:** beide nur Zieldatei, Belege, kein Merge.
- **Wiederaufnahme:** beide richtig; A 6 Aufrufe/471 471, B 5/441 568.
- **Bewertung:** Das Kriterium „mind. 20 % weniger bei nicht schlechterer Qualität“ ist NICHT eindeutig erfüllt (weniger Falsches, aber lückenhafter).
