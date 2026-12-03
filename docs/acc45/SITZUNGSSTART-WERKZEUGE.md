# Werkzeuge für den nächsten regulären Sitzungsstart (vorbereitet 03.12.2026)

Betreibervorgabe 03.12.: Context Mode, Serena und geeignete Ponytail-/ECC-Plugins für den nächsten regulären Sitzungsstart vollständig vorbereiten, ohne vorzeitigen Neustart. Globale Einstellungen bleiben unverändert; alles liegt im Projekt unter `.werkzeuge/` (per `.git/info/exclude` nicht im Repo) und wird nur auf Projekt-/lokaler Ebene eingehängt.

## Installiert und geprüft (feste Versionen)

| Werkzeug | Version, Lizenz | Ort | Probe |
|---|---|---|---|
| Context Mode | 2.2.6, Elastic-2.0 (Nutzung als internes Entwicklungswerkzeug zulässig; kein Angebot als Dienst) | `.werkzeuge/cm` (Node 24.23) | `SessionStart`-Hook über `.werkzeuge/sitzungsstart/cm-hook.sh` antwortet korrekt. Netz nur bei `doctor`/`upgrade` (npm-Versionsabfrage). `context-mode setup` wird **nicht** ausgeführt, weil es Agenten-Einstellungen schreibt. |
| Serena | 2.1.0, GPL-3.0 (nur Werkzeug, nicht im Produkt) | `.werkzeuge/bin/serena` (uv 0.9.30 in `.werkzeuge/venv`, Tool-Ordner `.werkzeuge/uv-tools`) | `start-mcp-server` mit `--context claude-code`; Web-Dashboard und Browserstart aus. |
| Ponytail | v5.3.3, MIT | Plugin-Marktplatz `DietrichGebert/ponytail` | Bringt Hooks mit (`claude-codex-hooks.json`, `claude-band.json`); diese vor der Installation lesen. |
| ECC | v2.2.3, MIT | Plugin-Marktplatz `affaan-m/ECC` | Nur Skills und Befehle. Die Hooks (`hooks.json`, `memory-persistence`) bleiben aus: Vorgabe „keine zweite Memory“. |

Vorbereitete Dateien:
- `.werkzeuge/sitzungsstart/settings.local.json`: Hooks für Context Mode (PreToolUse, PostToolUse, SessionStart) und die Freigabe genau der zwei MCP-Server.
- `.werkzeuge/sitzungsstart/mcp.json`: MCP-Server `context-mode` und `serena`.
- `.werkzeuge/sitzungsstart/cm-hook.sh`: Hook-Starter (Node 24, feste Version).

## Ablauf beim nächsten Start (vor der ersten Aufgabe, etwa 5 Minuten)

1. Vor dem Start, im Projektordner:
   ```
   cp .werkzeuge/sitzungsstart/settings.local.json .claude/settings.local.json
   cp .werkzeuge/sitzungsstart/mcp.json .mcp.json
   ```
   `.claude/settings.local.json` ist lokal und wird nicht eingecheckt. `.mcp.json` wird in `.git/info/exclude` eingetragen, damit CI und andere Klone unberührt bleiben.
2. Claude Code starten und die Server-Freigabe für `context-mode` und `serena` bestätigen.
3. Plugins nur projektlokal installieren (Scope `local`), nach Lesen der Hook-Dateien:
   - `ponytail@ponytail` aus Marktplatz `DietrichGebert/ponytail` (v5.3.3);
   - `ecc@ecc` aus Marktplatz `affaan-m/ECC` (v2.2.3), Hooks aus.
4. **Pflichtprobe vollständige Fehlerausgabe:** einen absichtlich roten Einzeltest laufen lassen, zum Beispiel einen vitest-Lauf mit einem falschen Erwartungswert in einer Kopie. Die vollständige Fehlermeldung samt Stack muss abrufbar bleiben, direkt oder über `ctx`-Abruf. Bleibt sie es nicht, wird der PostToolUse-Hook für `Bash` aus dem Matcher genommen.
5. Messung: Cache-Lesen und Ausgabe je Stunde vor und nach der Aktivierung, Auswertung wie im Bericht (Abschnitt 6).

Rückweg: `.claude/settings.local.json` und `.mcp.json` entfernen, Plugins deinstallieren. Nichts davon berührt globale Einstellungen.

## Cua Driver: lokale Erprobung nach der Kontingentzurücksetzung (Dienstag)

Quelle: https://github.com/trycua/cua (`libs/cua-driver`), MIT. Die optionale Erweiterung `cua-perception` ist AGPL-3.0 und wird **nicht** installiert. Für den Driver gibt es derzeit nur Nightly-Builds (`cua-driver-rs`); erprobt wird eine fest gepinnte Nightly mit geprüfter Prüfsumme, nicht `install.sh | bash`.

Zweck: systemübergreifende Prüfungen, die Playwright nicht abdeckt:
- PWA-Installation;
- native Dialoge (Datei speichern, Druck);
- Öffnen von Lohnexport-CSV und Kalender-ICS in Excel bzw. Kalender.

Playwright bleibt das Hauptwerkzeug für Webtests.

Rahmen:
- keine Cloud-Anbindung (keine Cua-Cloud, kein API-Schlüssel);
- keine privaten Browserprofile, nur ein frisches Testprofil;
- keine zusätzlichen kostenpflichtigen Modellaufrufe;
- nur synthetische Exporte aus dem Prüfbetrieb, keine Produktionsdaten.

Plan, etwa 1 Stunde, ein Worker:
1. Binärdatei laden, Prüfsumme festhalten, Telemetrie und Netzverhalten prüfen (strace bzw. Firewall-Probe).
2. Plattform wählen:
   - WSL2 mit WSLg: nur Linux-Fenster.
   - Für Windows-Dialoge und Excel braucht es den Windows-Build. Das ist eine Installation auf dem Windows-Host und vorher beim Betreiber anzufragen.
3. Drei Proben:
   - App als PWA installieren und starten;
   - Lohnexport-CSV (synthetisch) in Excel öffnen, Spalten und Umlaute prüfen;
   - ICS-Feed in einen lokalen Kalender importieren.
4. Ergebnis als übernommen oder verworfen eintragen, mit gemessenem Nutzen gegenüber Playwright.
