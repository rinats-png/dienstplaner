# Vormerkung für die spätere Lastabnahme (Teilspeicherung S2, Abschluss S5, Variante C)

Stand 06.12.2026. Grundlage: lokale Messung W122 (04.12.) und W208 (05.12.), `docs/acc45/wp48-nachweis.md`, `TEILPUT-STUFE2.md`.
Hier steht, was **nicht erreicht** wurde und was bei der Abnahme zu klären ist. Nichts hier ist ein Produktionswert.

## 1. Verfehlte Ziele (lokal, 400 Personen × 36 Monate, Matrix 60/150/400 × 12/24/36)

| Ziel (4.4) | Soll | W122 | W208 | Stand |
|---|---|---|---|---|
| Nr. 3 Teil-PUT p95 | < 1 s | 8,8 s | 7,7 s | **verfehlt** ab 150 × 24 (darunter erfüllt: 60 × 12 bis 60 × 36, 150 × 12). Braucht Stufe 2 = Variante C (F22) |
| Nr. 5 Blockade der Ereignisschleife am Stück | < 200 ms | 6,1 s | **208 ms** (nur 400 × 36, 8 ms darüber) | **knapp verfehlt**; alle anderen Zellen und alle Abschlusswege darunter |
| Nr. 4 Halt beim Abschluss (Stufe a / b) | < 2 s | 1,93 / 0,2 s | 1,49 / 0,17 s | erfüllt (Stufe a knapp bei W122) |
| Nr. 1, 2 | Rumpf ≤ 2 KB, nie 413 | erfüllt | erfüllt | erfüllt |
| Nr. 6, 7 | Gleichwertigkeit, Plattengröße | nicht gemessen | nicht gemessen | offen |

Hinweise zur Einordnung:
- Der Teil-PUT bleibt O(Bestand). Die Häppchen (W128/W131) haben die Blockade am Stück gesenkt, nicht die Laufzeit.
- Anderer Betrieb im selben Prozess wartet höchstens 0,7 s (W122: 8,3 s).
- Der Voll-PUT scheitert ab 60 × 24 erwartungsgemäß mit 413; Vergleich Stufe 1 nur bei 60 × 12 möglich (337 ms Teil-PUT gegen 471 ms Voll-PUT).
- Den Lasttest mit 50 parallelen Stempeln (Nr. 4), `/gesund` und die Plattengrößen (Nr. 7) gibt es noch nicht.

## 2. Zwei Fehlerantworten des Nebenbetriebs B (ungeklärt)

- **Beobachtung (W208):** Mandant B bekam in 2 von 9 Zellen Fehlerantworten: 60 × 36 (42 im Teil-PUT, 6 im Abschluss), 150 × 24 (18 und 9),
  jeweils über alle Läufe summiert. Mandant A hatte keine. Kein Datenverlust erkennbar.
- **Reproduktion:** Ein gezielter Wiederholungslauf von 60 × 36 (`--teilput --wiederholungen 20 --fehler`) blieb ohne B-Fehler.
- **Vermutung, nicht belegt:** die Lesebremse (`bestandlesen`/`lesen-raum`, je 300 Anfragen in 60 s). B fragt in der Messung
  ununterbrochen, weit über einer echten Oberfläche; W122 vermerkt dasselbe 429 für GET bei 20 Wiederholungen (400 × 24).
- **Nicht belegt ist:** welcher Statuscode. `--abnahme` hält Fehlerstatus nicht fest.
- **Für die Abnahme:** (1) `--abnahme` um Status und Antwortkörper der Fehler erweitern (Werkzeug, kein Produkt); (2) dieselbe Zelle mit
  und ohne Lesebremse im Testbetrieb laufen lassen; (3) die Anfragerate von B auf Oberflächenniveau begrenzen und prüfen, ob die Fehler
  verschwinden; (4) bleibt etwas übrig, ist es ein Produktbefund und wird einzeln bewertet. Bis dahin gilt: **kein Produktfehler belegt, auch keiner ausgeschlossen.**

## 3. Einschränkungen der Messungen

- Laptop i7-11850H, WSL2, **Node 24** (Produktion läuft auf Node 22, dort per `nvm use 22` verfügbar), Lastmittel 1,3–2, 2,2 GB RSS.
- Synthetische Daten, lokaler Testserver, jede Zelle einmal; Werte nicht auf den VPS übertragbar.
- Zielwerte unverändert (`ABNAHME_ZIELE`); `funktionen.json` bleibt unverändert, weil WP-48.9 ausdrücklich Staging verlangt.

## 4. Ablauf der Lastabnahme (vor Aktivierung von Variante C, F22)

1. Voraussetzung: E-8 erledigt, Bündel ausgeliefert, W204 ausgeliefert, Prüfnetz und Vergleichsorakel grün.
2. Datenkopie auf dem VPS (kein neuer Dienst, keine Produktionsdaten verändern), Node 22, gleiche Container-Grenzen wie Produktion.
3. Matrix 60/150/400 × 12/24/36 mit dem Messwerkzeug erneut, **jede Zelle dreimal**; Fehlerstatus mit erfassen (Abschnitt 2).
4. Zusätzlich: 50 parallele Stempel (Nr. 4), `/gesund` unter Last, Plattengrößen (Nr. 7), Gleichwertigkeit gegen den Voll-Weg als Orakel (Nr. 6).
5. Nebenbetrieb B mit Oberflächenrate und mit Dauerlast getrennt messen.
6. Ergebnis in `wp48-nachweis.md` ergänzen; erst dann den neuen Schalter für Variante C zur Aktivierung vorlegen (Rückweg auf den heutigen Teilweg per Schalter).

## 5. Ehrlicher Stand

- S5 (Abschluss segmentweise): lokal erfüllt, offen nur die Staging-Bestätigung (extern).
- S2 (Teilspeicherung): erfüllt lokal Nr. 1, 2, 4; Nr. 5 knapp verfehlt; Nr. 3 ab 150 × 24 klar verfehlt (Variante C).
- Kleine Betriebe (60 Personen bis 36 Monate, 150 Personen bis 12 Monate) bleiben beim Teil-PUT unter 1 s.
