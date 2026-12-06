# Werkzeuge für den nächsten regulären Sitzungsstart (vorbereitet 03.12.2026)

Betreibervorgabe 03.12.: Context Mode, Serena und geeignete Ponytail-/ECC-Plugins für den nächsten regulären Sitzungsstart vollständig vorbereiten, ohne vorzeitigen Neustart. Globale Einstellungen bleiben unverändert; alles liegt im Projekt unter `.werkzeuge/` (per `.git/info/exclude` nicht im Repo) und wird nur auf Projekt-/lokaler Ebene eingehängt.

**Bei jedem Sitzungsstart und Phasenwechsel** gilt die verbindliche Werkzeug-Roadmap [`WERKZEUG-ROADMAP.md`](WERKZEUG-ROADMAP.md) (05.12.2026). Zu prüfen ist, ob die Voraussetzung einer Phase erreicht ist; Phase 2 beginnt mit dem nächsten wöchentlichen Kontingentreset. Strikte Projekttrennung: keine Komponenten, Prompts, Hooks, MCP-Konfigurationen oder Orchestrierungslogik aus anderen Eigenprojekten (Kordant, Shotloom, Idea-to-App, eigene Skills oder Agentenframeworks).

## Installiert und geprüft (feste Versionen)

| Werkzeug | Version, Lizenz | Ort | Probe |
|---|---|---|---|
| Context Mode | 2.2.6, Elastic-2.0 (Nutzung als internes Entwicklungswerkzeug zulässig; kein Angebot als Dienst) | `.werkzeuge/cm` (Node 24.23) | `SessionStart`-Hook über `.werkzeuge/sitzungsstart/cm-hook.sh` antwortet korrekt. Netz nur bei `doctor`/`upgrade` (npm-Versionsabfrage). `context-mode setup` wird **nicht** ausgeführt, weil es Agenten-Einstellungen schreibt. |
| Serena | 2.1.0, GPL-3.0 (nur Werkzeug, nicht im Produkt) | `.werkzeuge/bin/serena` (uv 0.9.30 in `.werkzeuge/venv`, Tool-Ordner `.werkzeuge/uv-tools`) | `start-mcp-server` mit `--context claude-code`; Web-Dashboard und Browserstart aus. |
| Ponytail | v5.3.3, MIT | Plugin-Marktplatz `DietrichGebert/ponytail` | Bringt Hooks mit (`claude-codex-hooks.json`, `claude-band.json`); diese vor der Installation lesen. |
| ECC | v2.2.3, MIT | Plugin-Marktplatz `affaan-m/ECC` | Nur Skills und Befehle. Die Hooks (`hooks.json`, `memory-persistence`) bleiben aus: Vorgabe „keine zweite Memory“. |

Vorbereitete Dateien:
- `.werkzeuge/sitzungsstart/einhaengen.py`: Einhängen und Aushängen (`an`, `aus`, `zeigen`).
- `.werkzeuge/sitzungsstart/settings.local.json` (Vorlage, wird nicht kopiert, sondern ergänzt): Hooks für Context Mode (PreToolUse, PostToolUse, SessionStart) und die Freigabe genau der zwei MCP-Server.
- `.werkzeuge/sitzungsstart/mcp.json` (Vorlage, wird ergänzt): MCP-Server `context-mode` und `serena`.
- `.werkzeuge/sitzungsstart/cm-hook.sh`: Hook-Starter (Node 24, feste Version).

> **Änderung 06.12.2026 (Betreiber):** Context Mode wird beim nächsten regulären Sitzungsübergang **reduziert** eingehängt: keine Hooks, `ctx_execute`/`ctx_upgrade`/`ctx_purge` per `deny` gesperrt, `ctx_search`/`ctx_stats` erlaubt, `ctx_batch`/`ctx_index`/`ctx_doctor`/`ctx_resume` mit Rückfrage. Vorlage und Skript sind angepasst (Originale `*.voll-03-12.*`); Begründung und offene Probe in `WERKZEUG-ROADMAP.md`.
> Die Ablaufschritte unten zu Hooks und zur Pflichtprobe „vollständige Fehlerausgabe“ gelten nur für die frühere volle Variante.

## Ablauf beim nächsten Start (vor der ersten Aufgabe, etwa 5 Minuten)

1. Vor dem Start, im Projektordner: `python3 .werkzeuge/sitzungsstart/einhaengen.py an`.
   - Vorhandene `.claude/settings.local.json`, `.mcp.json` und `.git/info/exclude` werden byte-gleich nach `.werkzeuge/sitzungsstart/sicherung/<Zeitstempel>/` kopiert.
   - Danach wird nur ergänzt, was fehlt: die drei Context-Mode-Hooks, die Freigaben `context-mode` und `serena`, die beiden Server und `/.mcp.json` in `.git/info/exclude`. Erkannt wird am Hook-Befehl bzw. am Namen.
   - Hat ein gleichnamiger Server schon anderen Inhalt, bricht das Skript ab, ohne etwas zu ändern.
   - Was ergänzt wurde, steht in `protokoll.json`, mit der Prüfsumme des Ergebnisses. `einhaengen.py zeigen` zeigt den Stand.
2. Claude Code starten und die Server-Freigabe für `context-mode` und `serena` bestätigen.
3. Plugins nur projektlokal installieren (Scope `local`), nach Lesen der Hook-Dateien:
   - `ponytail@ponytail` aus Marktplatz `DietrichGebert/ponytail` (v5.3.3);
   - `ecc@ecc` aus Marktplatz `affaan-m/ECC` (v2.2.3), Hooks aus.
4. **Pflichtprobe vollständige Fehlerausgabe:** einen absichtlich roten Einzeltest laufen lassen, zum Beispiel einen vitest-Lauf mit einem falschen Erwartungswert in einer Kopie. Die vollständige Fehlermeldung samt Stack muss abrufbar bleiben, direkt oder über `ctx`-Abruf. Bleibt sie es nicht, wird der PostToolUse-Hook für `Bash` aus dem Matcher genommen.
5. Messung: Cache-Lesen und Ausgabe je Stunde vor und nach der Aktivierung, Auswertung wie im Bericht (Abschnitt 6).

Rückweg: `python3 .werkzeuge/sitzungsstart/einhaengen.py aus`, danach die Plugins deinstallieren.
- Ist eine Datei seit dem Einhängen unverändert, wird die Sicherung byte-gleich zurückgelegt. War sie vorher nicht da, wird sie entfernt.
- Wurde sie inzwischen geändert, werden nur die protokollierten Ergänzungen herausgenommen; spätere eigene Änderungen bleiben.
- Erprobt in einer Projekt-Attrappe mit vier Fällen: unverändert byte-gleich zurück, geändert nur Ergänzungen entfernt, ohne Ausgangsdateien alles wieder weg, Namenskonflikt ohne Änderung abgebrochen.
- Nichts davon berührt globale Einstellungen.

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
