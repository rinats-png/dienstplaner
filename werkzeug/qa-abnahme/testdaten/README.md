# Synthetische QA-Import-Testdaten (Abnahme 20.12.2026)

Alle Dateien in diesem Verzeichnis sind **100 % synthetisch** (0 Echtdaten, 0 Geheimnisse, Adressen ausschließlich auf `@example.invalid`, Personalnummern `QAB-*`, `QAE-*`, `QAEI-*`).

| Datei | Zweck |
| --- | --- |
| `personal-basis-100-101.csv` / `.json` | 100. und 101. Mitarbeiter für die Basis-Grenze (Ausgangsbestand im Basisbetrieb: 99 aktive MA) |
| `personal-enterprise-500-501.csv` / `.json` | 500. und 501. Mitarbeiter für die Enterprise-Großkundengrenze (Ausgangsbestand im Enterprisebetrieb: 499 aktive MA) |
| `personal-einrichtung-mit-konflikten.csv` / `.json` | 16-Schritte-Einrichtungszugriff mit bewussten Dubletten (`QAEI-0004`, `OhneNummer\|Timo`), fehlenden Pflichtfeldern (`QAEI-0008`, `QAEI-0009`), ungültigen Datumsangaben (`31.02.2026`, `01.02.26`) und gemischten Rollen (`leitung`, `planer`, `subplaner`, `mitarbeiter`, `betriebsrat`) |
| `schichtplan-beispiel.csv` / `.json` | Früh (`F`), Spät (`S`), Nacht (`N`), Bereitschaft (`BD`) und Frei (`-`) inkl. Konfliktfällen (Ruhezeit < 11 h, Doppelbelegung, 7 Tage in Folge) |

CSV-Format: UTF-8, Semikolon (`;`) als Trennzeichen, Überschriften abgestimmt auf `server/lib/import/personen.mjs` (`FELD_SYNONYME`) bzw. `server/lib/import/planmuster.mjs` (`Personalnummer;Datum;Dienst`).

Die ZIP-Kopie für die Abnahme heißt `CENTRIC-QA-TESTDATEN-2026-12-20.zip` und wird außerhalb des Repositories abgelegt.
