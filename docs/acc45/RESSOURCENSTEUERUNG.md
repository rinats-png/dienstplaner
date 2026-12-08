# Adaptive Entwicklungs-, Kontingent- und Ressourcensteuerung

Grundlage: Betreiberauftrag vom 04.12.2026, abends („Adaptive Entwicklungs-, Kontingent- und Ressourcensteuerung“, Nr. 1–17).
**Seit 08.12.2026** gilt die nachhaltige Wochensteuerung (Verbrauchskorridor); Worker- und Ressourcenregeln stehen in `CLAUDE.md` „Entwicklungsbetrieb und Ressourcen“ und `ENTSCHEIDUNG-BETREIBER-2026-12-07.md`.
Werkzeuge liegen außerhalb des Repos unter `~/.local/bin/` und `~/.config/centric-api/` (Rechte 600/700). Sie arbeiten deterministisch, ohne Netz und ohne Modellaufrufe.

## Stand (04.12.2026 abends)
| Punkt | Stand |
|---|---|
| API-Minimaltests (Nr. 2) | bestätigt: Sonnet 5.5 und Opus 5.5 ok, Kennungen übereinstimmend, 0,0033 USD. Keine Wiederholung ohne Grund und Freigabe. |
| Datenquelle Abonnement (Nr. 10) | **Offiziell:** Claude Code übergibt der Statuszeile `rate_limits.seven_day` / `five_hour` (`used_percentage`, `resets_at`). Keine inoffiziellen Schnittstellen, keine Sitzungstokens. **Aktivierung offen:** braucht einen `statusLine`-Eintrag in den Claude-Einstellungen; Freigabe des Betreibers angefragt. |
| Datenquelle API (Nr. 10) | Lokales Verbrauchsbuch plus **vom Betreiber bestätigte Console-Werte** (`zyklus.json`: Guthaben, Workspace-Limit-Rest, Verfall). Die Admin-API (Usage/Cost) bräuchte einen Administrationsschlüssel; nach Nr. 10 nicht beschafft. Unbestätigtes Guthaben ⇒ keine kostenpflichtigen Aufträge. |
| Messung/Prognose (Nr. 4) | `centric-kontingent statuszeile` sichert höchstens alle 5 min einen Messwert (`kontingent.jsonl`). `prognose` berechnet die Rate aus dem Mittel der Regressionen über 6 h und 24 h im laufenden Wochenzyklus und daraus Prognose bei Reset, Erschöpfungszeitpunkt und Prognosesicherheit (niedrig < 6 h; hoch ab 24 h und 100 Messwerten). Ausgabetokens werden nicht als Maß verwendet. |
| Workersteuerung (Nr. 5) | Empfehlung mit Toleranzband: „+1“, wenn die Prognose bei Reset unter 90 % liegt; „−1“, wenn sie über 110 % liegt und die Erschöpfung mehr als 12 h vor dem Reset eintritt; sonst unverändert. **Mindestabstand 3 h** zwischen Anpassungen; jede Anpassung wird mit Begründung protokolliert (`anpassungen.jsonl`). Rahmen 1–2 Worker einschließlich Reviewer; drei oder mehr erst nach Nachweis und Freigabe. |
| API-Budget (Nr. 7) | Verfügbar ist das Minimum aus lokalem Rest (190 USD − Verbrauch), bestätigtem Console-Guthaben und Workspace-Limit-Rest. Ein Monatswechsel setzt nichts zurück; ein neuer Zyklus beginnt nur mit bestätigter Gutschrift; alte Bücher bleiben. Keine automatische Erhöhung. |
| Manueller Start (Nr. 9) | `centric-api start` in einem eigenen Ubuntu-Terminal. **Neue Sperre:** Start und jeder Auftrag nur, wenn `centric-kontingent startpruefung` ein **gemessenes** Wochenkontingent von 100 % vor dem Reset und ein bestätigtes Guthaben über der Reserve findet. Eine Prognose genügt nicht. Nach dem Reset verweigert `auftrag` neue Aufträge; zurück mit `centric-api zurueck`. Geprüft: Start ohne Messwert bzw. ohne Bestätigung wird verweigert, der Modus bleibt `abo`. |
| Automatischer Wechsel (Nr. 9) | Nicht aktiviert. Er wird erst nach Trockenläufen, Sicherheitsprüfung und Freigabe gebaut, mit derselben `startpruefung` als einziger Bedingung (deterministisch). |
| Sicherheitsprüfung (Nr. 11) | siehe `API-UEBERBRUECKUNG-ISOLATION.md`; vor der regulären Aktivierung als Prüfliste vollständig abzuarbeiten. Restrisiko: Der Schlüssel ist in der Zelle lesbar, das Netz ist offen. Das lokale Buch schützt nicht gegen Missbrauch eines entwendeten Schlüssels; maßgeblich sind das Workspace-Limit und das Guthaben beim Anbieter. |
| Statusanzeige (Nr. 13) | `centric-kontingent status`: Abo-Woche, Reset, Rate, Prognose, Sicherheit, Empfehlung, letzte Anpassung; API-Modus, Verbrauch im Zyklus, verfügbares Budget, Verfall. Die Zahl der Überbrückungsphasen folgt, sobald es Messwerte gibt. |
| Planer und Berichtigungen (Nr. 15) | fachliche Prüfung beauftragt, keine pauschale Felderweiterung |

## Offene Betreiberhandlungen
1. **Statuszeile freigeben:** Eintrag `statusLine` → `centric-kontingent statuszeile` in den Claude-Einstellungen, entweder projektlokal (`.claude/settings.local.json`, nicht eingecheckt) oder in den Benutzereinstellungen. Ohne diesen Eintrag gibt es keine Messwerte, nur Schätzungen.
2. **Console-Werte bestätigen:** Guthabenstand, Workspace-Limit, tatsächliches Ablaufdatum und Datum der letzten Gutschrift. Sie werden in `zyklus.json` eingetragen.
