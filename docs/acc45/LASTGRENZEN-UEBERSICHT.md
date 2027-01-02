# Lastgrenzen nach Betriebsgröße – Übersicht für den Betreiber (W145)

Stand 05.12.2026, nur Doku. **Alle Werte lokal gemessen:** Laptop mit WSL2 und Node 24, Anfragen in-process an den echten Handler,
synthetische Daten, je ein bis zwanzig Läufe. Das ist **nicht produktionsnah**: Der VPS hat Node 22, andere Kerne und eine andere
Platte. Eingetragen ist nur, was in den Quellen steht; alles andere ist „n. g.“ (nicht gemessen).

**Spalten:**
- **ALT live (`5a1dca7b`):** Messung W122 auf `f9e2bb9a`. Laut TEILPUT-STUFE2 §1 enthält das Image dieselbe Teil-PUT-Kette.
- **NEU aus:** heutiger Code, alle neuen Schalter aus.
- **NEU an:** mit `CENTRIC_STEMPEL_SEGMENTWEISE` (Stempel) bzw. `CENTRIC_BESTAND_STROM` (GET) an. Kein Schalter ist live an.

**Kürzel der Quellen:**
- **N122, N136, N139:** `wp48-nachweis.md`, Ergebnis W122 bzw. Nachtrag W136 bzw. W139.
- **T6, T8, T9:** `TEILPUT-STUFE2.md`, Abschnitte 6 (W131), 8 (W141) und 9 (W144).

Die Nachträge und §6 bis §9 stehen auf den Arbeitszweigen bis `w144/get-strom`. `acc45/steuerung-archiv` enthält sie noch nicht.

Alle Zeiten in ms. „Stempel“ heißt 50 parallel × 2 Runden, Runde 1 mit Abschluss, echte Bremse. „B“ ist ein anderer Betrieb im selben
Prozess (25 × 12).

| Größe (Bestand) | Messgröße | ALT live | NEU aus | NEU an |
|---|---|---|---|---|
| **60 × 36** (16 MB) | Teil-PUT p95 | 845 [N122] | n. g. | n. g. |
| | Stempel-Erfolg | n. g. | n. g. | n. g. |
| | Abschluss | Halt voll / a / b: 768 / 224 / 45; Blockade n. g. [N122] | n. g. | n. g. |
| | GET | n. g. | n. g. | n. g. |
| | B max | 813 (bei Teil-PUT) [N122] | n. g. | n. g. |
| **150 × 12** (13 MB) | Teil-PUT p95 | 714 [N122] | n. g. | n. g. |
| | Stempel-Erfolg | n. g. | n. g. | n. g. |
| | Abschluss | Halt 864 / 697 / 74; Blockade n. g. [N122] | n. g. | n. g. |
| | GET | n. g. | n. g. | n. g. |
| | B max | 679 (Teil-PUT) [N122] | n. g. | n. g. |
| **150 × 36** (40 MB) | Teil-PUT p95 | 3138 [N122] | 2250 [T6] | n. g. |
| | Stempel-Erfolg | n. g. | **18 %** (82 × 503) [N136] | **100 %** [N136] |
| | Abschluss | Halt voll 2245; Blockade n. g. [N122] | n. g. (nach W139) | n. g. (nach W139) |
| | GET | n. g. | n. g. | n. g. |
| | B max | 2812 (Teil-PUT) [N122] | 512 (Teil-PUT) [T6] | n. g. (nach W139) |
| **400 × 36** (107 MB) | Teil-PUT p95 | 8836 [N122] | 7163 [T6] | n. g. |
| | Stempel-Erfolg | n. g. | **6 %** (94 × 503) [N136] | **100 %** [N136, N139] |
| | Abschluss | Halt voll 7600; Blockade n. g. [N122] | Blockade allein voll / a / b: 196 / 136 / 147, Halt 6032 / 2007 / 186 [N139] | Blockade mit 50 Stempeln: voll 276, Stufe a 149 [N139] |
| | GET Dauer / Blockade | n. g. | 3672 / 532 [T9] | 6258 / **82** [T9] |
| | B max | 8250 (Teil-PUT) [N122] | 818 (Teil-PUT) [T6]; 2860 (GET) [T9]; 1166 (Stempel + Abschluss) [T8] | 1227 (Stempel + Abschluss voll) [N139]; 1208 (GET) [T9] |

**Zum Lesen:**
- Stempel-Erfolg „aus“ heißt: Der Rest bekam 503 `SPEICHERN_BELEGT`, gespeichert wurde nichts. Seit c′ wiederholt der Client mit
  wachsendem Abstand; wie viele die Wiederholung rettet, ist n. g.
- Ein Maximum aus einem einzelnen Lauf streut stark (T8: 800 bzw. 1397 ms im selben Aufbau). Belastbarer ist der Median.
- Ziel 4.4 ist Teil-PUT p95 < 1 s und Blockade < 200 ms bei 400 × 36. Den Teil-PUT erreicht keine Spalte; die Blockade erreichen
  der Abschluss (NEU) und das GET (NEU an).

## Empfehlung nach Betriebsgröße (aus den Werten oben)
- **Bis 60 × 36 bzw. 150 × 12 (bis ≈ 16 MB):**
  - Teil-PUT p95 < 1 s schon mit ALT.
  - Stempellast ist für diese Größen n. g. Vor einer Freigabe wäre das der erste Lauf, nicht eine Schalterentscheidung.
- **Ab 150 × 36 (≈ 40 MB):**
  - Ohne `CENTRIC_STEMPEL_SEGMENTWEISE` scheitern beim Schichtwechsel mit 50 Stempeln 82 % der Stempel.
  - Mit dem Schalter gehen 100 % durch. Er ist die wichtigste Einzelmaßnahme, Voraussetzungen siehe `STEMPEL-SCHALTER-VORLAGE.md`.
  - Der Teil-PUT bleibt über 2 s.
- **400 × 36 (≈ 107 MB):**
  - Dazu `CENTRIC_BESTAND_STROM`: Die GET-Blockade sinkt von 532 auf 82 ms, das GET selbst dauert länger.
  - Der Teil-PUT liegt bei 7 s p95. Ein solcher Betrieb ist ohne Variante C **nicht** freigabereif.

## Entscheidungen beim Betreiber
1. **Schalter einschalten:** `CENTRIC_STEMPEL_SEGMENTWEISE` und `CENTRIC_BESTAND_STROM`, beide erst nach Opus-Prüfung, Staging-Messung,
   Live-Probe und mit Rückweg „Schalter aus“. Dazu die vorhandenen `CENTRIC_ABSCHLUSS_SEGMENTWEISE` und `…_OHNE_SPERRE` (WP-48.9).
2. **Stempel-Journal (Variante b, `STEMPELPFAD.md` §3):**
   - 8–15 PT, hohes Fachrisiko (doppelte Wahrheit, Rennen mit dem Abschluss), neues Speicherformat, ALT sieht das Journal nicht.
   - Ob es nötig ist, hängt an der Messung mit a2 auf dem VPS.
3. **Variante C (Teil-PUT inkrementell, `TEILPUT-STUFE2.md` §3):**
   - 7–10 PT. Einziger Weg zu p95 < 1 s bei großen Betrieben.
   - Vorab zu entscheiden: Gestalt der Altmonate und Löschfrist bzw. Standort-Stichtag.
4. **Freigabe großer Betriebe:**
   - Heute gibt es keine Obergrenze. Selbststart ist an, die Preisstaffel reicht bis „über 150 Personen“ (§1).
   - Laut WP48 §4.2 gilt Stufe 2 „vor dem Freigeben großer Betriebe“. Zu entscheiden ist, ab welcher Größe bis dahin gesperrt oder
     begleitet wird.
5. **Ablesen von `bestandgroesse`:**
   - Die echten Größen der Räume sind unbekannt. `/gesund` meldet nur Räume ab 4,5 MB und den Höchstwert in Prozent.
   - Zu entscheiden ist, ob und von wem das live gelesen wird, damit diese Tabelle einer echten Größe zugeordnet werden kann.
