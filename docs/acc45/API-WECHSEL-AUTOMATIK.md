# Automatischer Wechsel Zusatzguthaben → API-Überbrückung (W240, Entwurf)

Stand 07.12.2026. Betreiberauftrag W240. **Nicht aktiviert.** Es ist nichts installiert, an `~/.local/bin` oder `~/.config` hat sich nichts geändert,
es gibt keinen crontab-Eintrag und keinen Dienst. Bezug: `RESSOURCENSTEUERUNG.md` (Zeile „Automatischer Wechsel (Nr. 9)“) und
`API-UEBERBRUECKUNG-ISOLATION.md`. Die Isolation der Zelle bleibt unverändert.

## Lücke
Die Reihenfolge ist Abonnement → Zusatzguthaben (Extra Usage, 100 USD) → API-Überbrückung (lokale Grenze 100 USD). `centric-kontingent startpruefung`
prüft nur das Wochenkontingent (gemessen ≥ 100 %) und das Console-Guthaben. Die Erschöpfung des Zusatzguthabens prüft sie nicht: Bei 100 % Woche und
noch vorhandenem Zusatzguthaben wäre ein Start schon zulässig, und es fehlt ein Auslöser, der ohne den Betreiber wechselt.

## Welche Signale die Erschöpfung belegen (nur offizielle Doku, abgerufen am 07.12.2026, Claude Code 2.1.337)
| Quelle | Was dort dokumentiert ist | Taugt als Beleg? |
|---|---|---|
| Statuszeile `rate_limits` (code.claude.com/docs/en/statusline) | Für Abonnenten nur `five_hour` und `seven_day` (`used_percentage`, `resets_at`). `spend_limit` gibt es nur hinter einem „Claude apps gateway“. | **Nein.** Für das Zusatzguthaben gibt es kein Feld. Die Statuszeile belegt nur die Abo-Erschöpfung und den Reset. |
| Fehlermeldung (code.claude.com/docs/en/errors, „You've hit your monthly spend limit“) | „Your plan's included usage can't cover this request, and the usage credits that would otherwise pay for it have reached a spend limit.“ Form für das eigene Konto: `You've hit your monthly spend limit · raise it at https://claude.ai/settings/usage?...`. Dazu die Tabellenzeile `Usage credits ran out before the response was finished.` | **Ja, als Text.** Das ist der einzige dokumentierte Hinweis, dass Plan und Zusatzguthaben zugleich erschöpft sind. |
| Hook `StopFailure` (code.claude.com/docs/en/hooks) | Feuert, wenn ein Zug an einem API-Fehler endet. Er liefert `error` (`rate_limit`, `billing_error`, … `unknown`) und `last_assistant_message`, das ist „the API error string itself“. Ausgabe und Exitcode des Hooks werden ignoriert. | **Ja, als Transportweg** für die Meldung oben. Welcher `error`-Typ zu „monthly spend limit“ gehört, ist **nicht dokumentiert**. Deshalb wird nur der Text ausgewertet, und der Typ muss ein dokumentierter Wert sein. |
| Agent SDK `SDKUsageReport.rate_limits.extra_usage` (code.claude.com/docs/en/agent-sdk/typescript) | Steckt als `usage_report` in der Antwort auf `/usage`: `is_enabled` („false while usage credits can't pay for requests“), `monthly_limit`, `used_credits` (Cent), `utilization`. Der Typ ist ausdrücklich **„experimental: its shape may change“**. | **Bedingt.** Das ist der einzige mengenmäßige Wert. Ob `claude -p /usage --output-format stream-json` den Bericht ohne Modellaufruf liefert, ist **nicht erprobt**. |
| `SDKRateLimitEvent` (`errorCode: "credits_required"`) | Abo erschöpft, und die Sitzung kann erst nach dem Kauf von Usage Credits weiterlaufen. | **Nein.** Gemeint ist, dass Credits fehlen oder ausgeschaltet sind, nicht dass ein vorhandenes Guthaben aufgebraucht ist. Nur über das SDK zugänglich. |
| headless `claude -p` (code.claude.com/docs/en/headless) | Exit 0 bei Erfolg, sonst ungleich 0, Fehler als Ergebnistext auf stdout. Der `system/api_retry`-Fehler kennt die Kategorien `billing_error` und `rate_limit`. | **Nein, nicht allein.** Ein Exitcode ungleich 0 sagt nichts über die Ursache. |

Nicht genutzt werden inoffizielle Endpunkte, Sitzungstokens und die Admin-API.

## Was gebaut ist: `werkzeug/kontingent/api-wechsel.mjs`
Das Werkzeug arbeitet deterministisch, ohne Netz und ohne Modellaufrufe. Ohne `--ausfuehren` macht es nur einen Trockenlauf. Tests: `pruefungen/w240-api-wechsel.test.js`
(`npx vitest run pruefungen/w240-api-wechsel.test.js; in der CI über `pruefung:querschnitt``). Claude, `centric-api` und alle Messdaten sind dort Attrappen.

- `signal`: Befehl für einen `StopFailure`-Hook. Er klassifiziert die Hook-Eingabe und legt in `wechsel-signale.jsonl` nur Klasse, Fehlertyp und Grund ab, nie die Meldung selbst.
  Als `zusatz_erschoepft` gelten nur die beiden wörtlichen Meldungen oben. Organisations-, Team- und Kanal-Limits sowie „weekly/session limit“ trotz eingeschaltetem Zusatzguthaben gelten als `unklar`.
  `Credit balance is too low` gilt als `api_guthaben_leer`.
- `nutzung [datei|--abfragen]`: wertet `usage_report.rate_limits.extra_usage` aus. Erschöpft heißt `used_credits ≥ monthly_limit` oder `utilization ≥ 100`. Fehlende Felder,
  eine andere Währung oder ein Lauf, der scheitert, ergeben `unklar`. `--abfragen` startet genau einen Lauf `claude -p /usage --output-format stream-json --verbose`
  (Abo-Anmeldung, ohne `--bare`). **Nicht freigegeben, siehe Entscheidung W240-2.**
- `pruefen [--ausfuehren]`: trifft die Entscheidung. Fail-closed heißt: Unklare Lagen ergeben Exit 20, und es geschieht nichts.
  - **Wechsel** (Exit 10, `centric-api start`, genau ein Aufruf) nur, wenn alle Bedingungen gleichzeitig gelten:
    1. Modus `abo`.
    2. Der letzte Messwert der Statuszeile zeigt ≥ 100 %, und der Reset liegt in der Zukunft.
    3. Das jüngste relevante Signal lautet `zusatz_erschoepft`. Es ist höchstens 2 h alt und stammt aus dem laufenden Wochenzyklus; ein jüngeres `unklar` oder `zusatz_verfuegbar` hebt es auf.
    4. Das API-Buch ist lesbar und der Rest ≥ 5 USD unter der **harten Grenze 100 USD**.
    5. Das Console-Guthaben ist bestätigt und liegt über 10 USD.

    `centric-api start` prüft danach selbst noch einmal (`startpruefung`, `flock`: höchstens **ein** API-Worker).
  - **Kein Signal bei Abo 100 %** heißt: Das Zusatzguthaben trägt, also kein Wechsel (Exit 0).
  - **Rückkehr** (Exit 11, `centric-api zurueck`) nur mit einem Messwert, der nach dem beim Wechsel gemerkten Reset liegt, höchstens 30 min alt ist und unter 100 % liegt.
    Ist der Reset erreicht, fehlt aber die Bestätigung, ergibt das „unklar“. `centric-api auftrag` verweigert dann ohnehin.
  - **Pause** (Exit 12): Rest < 5 USD, Console meldet „Credit balance is too low“, oder Console-Guthaben ≤ Reserve. Im API-Modus folgt `centric-api zurueck`. Es gibt keine Aufladung.
  - **Halt** (Exit 21): Buch unlesbar, Zustand unlesbar, Sperre vorhanden oder ein früherer Versuch gescheitert. **Keine Wiederholung**, bis `quittung <grund>` (Betreiber) sie aufhebt.
- Das Werkzeug liest nur `kontingent.jsonl`, `verbrauch.jsonl`, `zyklus.json` und `modus`. Es schreibt nur eigene Dateien (`wechsel-*.json[l]`, `wechsel.sperre`)
  im Verzeichnis `CENTRIC_API_DIR` (Vorgabe `~/.config/centric-api`). Schlüssel- und Einstellungsdateien liest es nie. `centric-api` erbt nur `PATH` und `HOME`.

## Vertrauensgrenze (Opus-Review 07.12.2026)
Signal-, Zustands-, Mess- und Modusdateien liegen unter demselben Unix-Benutzer wie alle anderen Prozesse auf dem Lenovo. **Jeder Prozess dieses Benutzers**
kann deshalb ein Erschöpfungssignal fälschen, einen Fehlversuch löschen oder Messwerte und Buch verändern. Das betrifft etwa eine kompromittierte Abhängigkeit oder einen
Agenten mit Shell-Rechten. Die Automatik kann diese Dateien nicht gegen ihren eigenen Benutzer schützen. Was den Schaden begrenzt, liegt außerhalb dieser Dateien:
die Gesamtgrenze 100 USD und `--max-budget-usd` je Auftrag in `centric-api`, `centric-kontingent startpruefung` mit gemessenem Wochenkontingent und bestätigtem
Console-Guthaben, `flock` für höchstens einen Worker, die bubblewrap-Zelle ohne Produktions- und ssh-Zugang sowie das Workspace-Limit in der Console.
Ein gefälschtes Signal kann also höchstens bis zu diesen Grenzen API-Kosten auslösen. **Eine Aktivierung wird deshalb nicht empfohlen, solange W240-1 bis W240-3
nicht entschieden sind.** Wer diese Grenze schließen will, braucht einen zweiten Unix-Benutzer und damit `sudo`; das wäre eine neue Architektur.

Nacharbeit aus dem Review:
- Meldungen werden nur noch am Textanfang erkannt (optional mit dem Präfix `API Error: `).
- Als Beleg zählen nur die Fehlertypen `rate_limit`, `billing_error` und `unknown`.
- Organisationsformen werden vor der Positivprüfung ausgeschlossen.
- Im Buch zählen nur echte, endliche Zahlen ≥ 0.
- `quittung` lässt die Sperre eines laufenden Prozesses stehen und meldet den Modus. Ist der Modus unbekannt, wird nicht quittiert.
- Ein Lauf entfernt nur seine eigene Sperre (Kennung aus PID und Zufallswert).

## Grenzen (ehrlich)
- Ohne aktivierten `StopFailure`-Hook (oder eine `/usage`-Abfrage) gibt es **kein** Signal. Dann wechselt die Automatik nie, wie bei fail-closed vorgesehen.
- Den Hook-Weg gibt es nur, wenn die Abo-Sitzung tatsächlich an der Meldung scheitert. Er erkennt die Erschöpfung also erst **nach** dem ersten abgelehnten Zug, nicht vorher.
  Bei Pro/Max fragt Claude Code an dieser Stelle interaktiv, ob das Limit angehoben werden soll. Diese Frage beantwortet die Automatik nicht.
- Die Zuordnung zum `error`-Typ ist undokumentiert. Ändert sich der Meldungstext, fällt der Weg auf „sonstig/unklar“ zurück und wechselt nicht.
- `/usage` ist experimentell. Ob es ohne Modellaufruf und Kosten läuft, ist nicht erprobt.
- Der Monatsreset des Zusatzguthabens wird nicht beachtet: Zurückgekehrt wird nur beim Wochenreset des Abos.
- Ein Auslöser fehlt bewusst. Das Werkzeug läuft nur, wenn es jemand aufruft (Koordinator oder Hook). Es gibt keinen crontab-Eintrag und keinen Dienst.
- Die API-Kosten aus `total_cost_usd` sind Schätzungen. Maßgeblich bleiben das Workspace-Limit und das Guthaben in der Console.

## Betreiberentscheidungen (neu)
- **W240-1 Hook aktivieren?** Eintrag `hooks.StopFailure` → `node <repo>/werkzeug/kontingent/api-wechsel.mjs signal` in den Benutzereinstellungen der Abo-Sitzung.
  Empfehlung: ja, das ist der einzige dokumentierte Beleg. Aufwand: 1 Eintrag. Ohne die Aktivierung bleibt der Wechsel manuell.
- **W240-2 `/usage`-Erstprobe freigeben?** Ein einzelner beobachteter Lauf `claude -p /usage --output-format stream-json --verbose` soll klären, ob dabei ein Modellaufruf entsteht oder Kosten anfallen
  und ob `extra_usage` geliefert wird. Empfehlung: ja, einmalig. Danach wird entschieden, ob `nutzung --abfragen` vor dem Wechsel zur zweiten Bestätigung dient.
- **W240-3 Auslöser:** Wer ruft `pruefen --ausfuehren` auf? Zur Wahl stehen der Koordinator bei jedem Statuswechsel oder ein Hook, der nach `signal` gleich `pruefen` ausführt.
  Empfehlung: der Koordinator, ohne crontab und ohne Dienst. Davor sind Trockenläufe mit echten Messdaten und ein Opus-Sicherheitsreview nötig.
- **W240-4 Zeile „Automatischer Wechsel (Nr. 9)“** in `RESSOURCENSTEUERUNG.md` wird erst nach der Freigabe auf „aktiv“ gesetzt.
