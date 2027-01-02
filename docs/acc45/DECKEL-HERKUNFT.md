# W124: Dienst-Deckel der Sperrversuche und eine einzelne Herkunft

Stand 2026-12-04. Nur Analyse und Vorschlag, noch nichts gebaut. Beleg: `pruefungen/w124-deckel-herkunft.test.js`
(Anmeldeweg, feste Uhr, Ist-Stand gepinnt).

## 1. Wirkung

- **W1:** Die Gesamtgrenze der Bremse ist voll (400 je 5 min), der Deckel hält. Dann kommt ein gültiger Code einer anderen
  Herkunft durch (`gueltigeDurchlassen`).
- **W3:** Der Deckel ist gerissen, die Gesamtgrenze aber frei. Dann kommt der gültige Code einer sauberen Herkunft über die
  Bremse durch.
- **W2, die Schwäche:** Eine Flotte hält nur die Gesamtgrenze gleichmäßig voll. Gemessen waren das 400 Fehlversuche zu Beginn
  und 178 nachgefüllte in 434 s; bei acht Fehlversuchen je Herkunft entspricht das rund 50 Herkünften je 5 min. Zusätzlich
  reißt **eine einzige** Herkunft den Deckel, in 134 Runden zu je 9 Sperrversuchen; jede Abweisung trägt dabei
  `Retry-After` 1–2 s. Danach wird der gültige Code einer unbeteiligten Herkunft mit 429 abgewiesen. Das gilt für alle
  Kunden, bis das Fenster des Deckels endet und die Gesamtgrenze wieder Platz hat. Solange die Flotte weiterläuft, reißt
  dieselbe Herkunft den Deckel in jedem Fenster neu.
- **Einordnung:** Gewollt ist, dass gültige Codes bei verteiltem Raten über die Bremse laufen (fail-closed). Bisher brauchte
  das Reißen des Deckels aber rund 134 weitere Herkünfte (1201 / 9). Jetzt reicht eine einzige. Dazu kommt ein Raterisiko:
  Diese eine Herkunft wertet je Fenster bis zu 1201 Codes aus statt 17 je Sperre (W123-Vorbehalt).
- **Schwere:** mittel, Verfügbarkeit. Die Voraussetzung bleibt eine laufende Flotte. Bei IPv6 ist sie billig, denn eine /48
  umfasst 65 536 Herkünfte.

## 2. Ursache

- `bremse()` prüft die Sperre der Herkunft, dann Ziel und Gesamt. Erst danach vermerkt sie den Versuch der Herkunft. Eine
  Abweisung über `gesamt` (ebenso über `ziel`) kehrt vorher zurück: Die Herkunft bekommt weder Vermerk noch Sperre noch
  Stufe (W4 im Test).
- `z.wartet` ist dort die Zeit, bis der älteste Gesamtvermerk herausfällt. Bei gleichmäßiger Füllung ist das ab 1 s; bei der
  Notbremse ist es die Zeit bis zum Ende ihres festen Fensters.
- `sperrversuchZaehlen(k, wartet)` übernimmt dieses Ende als Ende „derselben Sperre“ (`st.bis`) und als Ende der harten
  Sperre. Das war für die Sperre der Herkunft gedacht, bei der `wartet` deren Restlaufzeit ist (mindestens 300 s). Für
  globale Abweisungen gibt es keine solche Sperre. Darum beginnt `sperrStand` nach rund 1 s neu, und je Neubeginn zählen
  wieder neun Versuche zum Deckel.

## 3. Korrekturvarianten

| | Änderung | Aufwand | Risiko Firmen-WLAN/NAT (F5) | Rückweg ALT |
|---|---|---|---|---|
| **A** | In `sperrversuchZaehlen` gilt als Ende mindestens `jetzt + 300 s` (= `GRENZEN.anmelden.sperre`). | klein: eine Zeile, Tests W123/W124 drehen, Doku | Gering. Nur wer bei voller Gesamtgrenze mehr als 8 abgewiesene Anfragen schickt, ist bis 5 min hart gesperrt. Gültige Codes zählen nicht. Der Normalweg ist unverändert, weil die Sperre der Herkunft ohnehin mindestens 300 s dauert. | Voll verträglich: nur Prozessspeicher, kein Datenformat. |
| B | Mindestdauer = eigene Stufe der Herkunft (bis 7200 s) | mittel: Stufe je Abweisung aus der Ablage lesen, also Platten-I/O mitten im Angriff | Höher: Ein NAT kann bis 2 h hart gesperrt sein. | Verträglich. |
| C | `bremse()` vermerkt die Herkunft auch bei globaler Abweisung, sodass sie echte Sperre und Stufe bekommt. | mittel: betrifft alle Arten (Passwort, Einladung, Kontakt) oder braucht eine eigene Option | Höher: Tippfehler hinter dem NAT während eines Angriffs werden zu steigenden Sperren, die in der Ablage bleiben. | Gleiche Schlüssel, aber ALT liest die neuen Sperren mit. |
| D | Beitrag je Herkunft zum Deckel je Fenster auf 9 begrenzen, unabhängig von `sperrStand` | klein–mittel: zweite Karte im Speicher | Gering | Verträglich. Behebt aber nur die Verfügbarkeit, nicht das Raten (die Herkunft wertet weiter 9 je ~1 s aus). |

## 4. Empfehlung

**Variante A.** Sie stellt beide Grenzen wieder her: je Sperre und Herkunft 17 bei freier Gesamtgrenze und 9 bei voller
(dann hart nach 9 eigenen Tippfehlern, höchstens 300 s), und für den Deckel wieder rund 134 Herkünfte. Den Normalweg ändert sie nicht, sie braucht keine Ablage und ist voll rückwegverträglich. Sie verschärft nur und
öffnet nichts, deshalb braucht sie keinen neuen Schalter. Soll sie dennoch dunkel kommen, wäre ein Schalter nach
`schalter.mjs` möglich. Mit A entfällt der W123-Vorbehalt in `SICHERHEIT.md` und im Betriebshandbuch.

Was bleibt, ist der gewollte Ausnahmezustand: Ab rund 134 Herkünften (bei IPv6 billig) laufen gültige Codes wieder über die
Bremse. Das ist im Betriebshandbuch beschrieben.

## 5. Umgesetzt (W125, Variante A)

`sperrversuchZaehlen(k, wartet, { ohneEigeneSperre })`: Bei einer Abweisung über `ziel`, `gesamt` oder die Notbremse endet die
gezählte Sperre frühestens nach `GRENZEN.anmelden.sperre`. Eine Abweisung über die eigene Sperre behält deren Restlaufzeit, ist
also nicht strenger. Belegt im W124-Test: Dieselbe Herkunft kommt auf 18 ausgewertete Sperrversuche in zwei Sperren, der Deckel
hält, und der gültige Code einer fremden Herkunft geht durch (200). Der F5-Fall (NAT) bleibt grün. **Rückweg zu ALT:** Geändert
ist nur der Prozessspeicher (`sperrStand`, `hartBis`), es gibt keinen Ablageschlüssel und kein Datenformat. Ein Rückweg auf ALT
stellt mit dem Neustart des Containers das alte Verhalten her, ohne Nacharbeit.
