# Laufzeiten, Ressourceneinsatz und Integrationsbefunde vom 04.12.2026

Messfenster während eines laufenden Prüflaufs am Abend. Die Stichprobe erlaubt keine belastbare Aussage zur optimalen Parallelität.

## 1. Hardware (Lenovo, WSL2)
| Größe | Wert |
|---|---|
| Kerne (`nproc`) | 14 |
| RAM / Swap | 48 176 MB / 16 384 MB, Swap ungenutzt |
| Platte `/` | 1007 GB, davon 28 GB belegt (3 %) |
| Volllauf des Koordinators `--maxWorkers=3`, Sekunde 20 bis 65 | `used` 2,7–3,1 GB, `available` ≥ 45 GB; alle Node-Prozesse zusammen 0,9–1,1 GB RSS (Hauptprozess etwa 230 MB, je Worker 70–180 MB, dazu Test-Server und `modulpruefung`); Last 0,9–2,5 |

Ein zweiter Lauf mit `--maxWorkers=2` lief zum Messzeitpunkt nicht. Hochgerechnet aus denselben Prozessgrößen bräuchten 3 + 2 Worker unter 2 GB RSS.
**RAM und Platte begrenzen nicht.** Knapp ist höchstens die CPU: 5 Vitest-Worker plus Test-Server und Build-Werkzeuge belegen in Spitzen mehr als 10 von 14 Kernen.

## 2. Testlaufzeiten (Belege aus den Logs vom 04.12.)
| Lauf | Dateien | Dauer | Umfeld |
|---|---|---|---|
| Volllauf W95, `--maxWorkers=2` (mein Lauf) | 835 | 1534 s (25,6 min) | parallel zum zweiten Worker und zu Reviews |
| breite Läufe F4/W82, 2 Worker | 214 | 508 / 557 / 514 s | parallel zum zweiten Worker |
| Lauf W78 | 157 | 494 s | parallel |
| Gruppe 47–52 Dateien, morgens | 47–52 | 133–239 s | Schwankung von 1,8× bei ähnlicher Dateizahl |
| Bericht 11:00 | – | Der Koordinator wartete etwa 25 min auf zwei Volllauf-Ergebnisse. | – |

Für einen Volllauf **allein** auf ruhiger Maschine liegt keine Messung vor. Deshalb lässt sich der Parallelaufschlag nicht sauber beziffern.
Die Streuung ähnlich großer Gruppen (133 gegenüber 239 s) spricht für 30–80 % Aufschlag bei Gleichzeitigkeit. Ursache sind die zeitkritischen Tests (`intelligence-*`, Prozessstarts).
Fehlschläge durch Last kamen heute nicht vor: Die beiden roten Dateien im W95-Volllauf waren fachlich bzw. die bekannte Umgebungsursache `release-pruefung`.

## 3. Merge-Konflikte heute
Auf `acc45/steuerung-archiv` gab es seit 04.12. 00:00 insgesamt **97 Merges**. Davon brauchten **17 eine Konfliktauflösung** (laut `git show --remerge-diff`), dazu kommt der W95-Sammelmerge von w85.
| Konfliktstelle | Anzahl | Art und Kosten |
|---|---|---|
| `package.json` (Prüflisten `pruefung:*`) | 9 | Beide Seiten hängen an dieselbe Zeile an. Die Auflösung ist trivial (Vereinigung), aber jeder Merge braucht einen Handgriff und einen Kontrolllauf. |
| Importlisten `daten.mjs`, `rechte.mjs`, `lage.mjs`, `kontowiederherstellung-zugang.mjs` | 6 | Ebenfalls Vereinigung, etwa 5–10 min je Fall |
| Pins `v4-3b-*` | 4 | Nachträge beider Seiten müssen begründet zusammengeführt werden, etwa 15 min |
| `mitteilungen.mjs`, `selbststarts.jsx`, `schalter.mjs`, Inventur-Konsole | 6 | inhaltlich, 15–30 min, die Inventur-Konsole jeweils neu erzeugen |

Teurer als die Textkonflikte waren die **stillen Folgen**:
- Tests ohne Verdrahtung in `package.json`: w83, w86, w88 und w92 fielen erst im Sammelzweig auf.
- Drift in `haertung-soll.json` und in der Golden-Datei (`erstleitung-bestand`, 5 rote Tests nach w96).
- Der Importzyklus und die Engine-Kette in W93 (8 rote Tests).

Diese Folgen kosteten heute jeweils einen eigenen Auftrag (W93, W95) und mindestens einen weiteren breiten Lauf.

## 4. Durchsatz je Kontingent (seit 04.12. 00:00 UTC)
| Agent | Anfragen | Output | Cache-Lesen | Aufträge (W-Nummern) |
|---|---|---|---|---|
| Worker A | 3069 | 2,62 M | 742 M | etwa 25 |
| Worker B | 2289 | 1,62 M | 551 M | etwa 23 |
| Koordinator | 812 | 0,60 M | 208 M | – |
| Reviews (etwa 25 kurze Läufe) | 871 | 0,55 M | 115 M | Abnahmen |
| **Summe** | 7816 | 5,92 M | 1750 M | 50 W-Nummern in 205 Commits |

Je Auftrag fallen etwa 70–100 k Output und 20–30 M Cache-Lesen an. Den Verbrauch treibt das Cache-Lesen, also lange Kontexte.
Ein dritter Worker erhöht den Verbrauch nahezu linear um etwa 1/3, dazu kommen mehr Abnahmen.
Integrationsaufträge verbrauchen Kontingent, ohne neue Funktion zu liefern. Heute war mindestens jeder zehnte Auftrag ein solcher (W93, W95 und Teile von W62/W63).
