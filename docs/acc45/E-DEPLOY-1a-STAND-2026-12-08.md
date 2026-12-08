# E-DEPLOY-1a: Stand und Reihenfolge der Inbetriebnahme (08.12.2026)

Vorbereitet und lokal mit Attrappen geprüft; **nicht installiert**. `tor/installieren.sh` richtet noch die geparkte
Variante B ein und darf nicht ausgeführt werden.

## Reihenfolge der Betreiberschritte (ersetzt „H5 vor H6“)
1. H0 bis H4 wie bisher, H4a (Schlüssel in die Umgebungs-Secrets).
2. **H5a:** Probelauf nur mit K1: `status`, `kandidat`, `abnahme`. `status` meldet hier erwartungsgemäß
   `zugang=abweichung`, solange der alte Zugang noch besteht.
3. **H6:** alte Zugänge entziehen (mit zweiter offener Sitzung), danach `status` mit `zugang=ok`.
4. **H5b:** erste Auslieferung mit K2.
5. H7: Negativtests.

Grund: `ausliefern` lehnt fail-closed ab, solange ein anderer Zugang als `tor-ssh` oder ein Betreiberschlüssel
besteht. Der alte Zugang wird nie in die Betreiberliste eingetragen.

## Bei H4 und H6
- `tor/lib/inventur.sh` als root ausführen und lesen (nur lesend; Ausgabe nicht ins Repository).
- Rückgabe 3 heißt unvollständig; dann nachsehen, nicht übergehen.
- `tor-baum` mit dem aus dem freigegebenen Commit berechneten Wert vergleichen.
