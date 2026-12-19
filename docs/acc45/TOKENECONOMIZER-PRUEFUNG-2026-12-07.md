# Isolierte Bewertung TokenEconomizer (W221, 07.12.2026)

Auftrag: `ENTSCHEIDUNG-BETREIBER-2026-12-07.md`, Ergänzungen 2 und 3. Quelle: `https://github.com/microsoft/TokenEconomizer`, Stand `7993da53b42288263e2837c96707a2fc30f90066` (30.11.2026), MIT, Version 0.1.0.

## Ergebnis

**Empfehlung: nicht installieren.** Die Quelle ist das erwartete Werkzeug (Forschungsprojekt Microsoft Research / Berkeley, Plugin mit Hooks). In der Voreinstellung schreibt es selbsttätig Sperrregeln in `.claude/settings.local.json`. Im Nachbau mit synthetischen Sitzungen sperrte es nach 5 Sitzungen ohne Nutzung unter anderem `SendMessage`, `SubagentHandback`, `EnterWorktree`, `CronCreate`, `CronList`, Serena- und Context-Mode-Leserwerkzeuge. Das trifft Worker-Steuerung, Berichtserinnerungen und Pflichtwerkzeuge.

Der einzige für uns erkennbare Hebel (lange Liste ungenutzter Werkzeuge) lässt sich ohne das Werkzeug prüfen: nicht benötigte claude.ai-Konnektoren und Plugins für dieses Projekt abschalten (Betreiberentscheidung, noch nicht erprobt).

## Was es ist

Drei Mechanismen, alle lernen aus den Sitzungsprotokollen eines Repos:

| Mechanismus | Voreinstellung | Wirkung | Modellaufrufe |
|---|---|---|---|
| Tool pruning | **an, `auto`** | ungenutzte Werkzeuge als `permissions.deny` eintragen, wirkt ab nächster Sitzung | keine |
| Loop guard | **an** | bei Fehlerschleifen Urteil und Umlenktext in den Kontext der Hauptsitzung | `claude -p`, Voreinstellung Haiku |
| Micro-skills | aus | gelernte „Repo-Fakten“ beim Sitzungsstart einspeisen | je nach Modus keine oder alle 3 Sitzungen einer |

Dazu optional eine Repo-Karte (braucht `aider-chat`, aus) und der Import früherer Protokolle (aus).

## Prüfumfang

- Klon in ein leeres Verzeichnis im Sitzungs-Scratchpad (flüchtig), nichts installiert, keine Abhängigkeiten (Paket nutzt nur die Standardbibliothek), keine Konfiguration geändert.
- Gelesen: README, Teile von `plugin/README.md`, `hooks.json`, Starter und Bootstrap, `hook.py`, `adapter.py`, Teile von `fold.py`, `controller.py`, `denylist.py`, `sidecall.py`, `loopguard/judge.py`; Mustersuche nach Netz- und Prozessaufrufen. **Nicht vollständig geprüft:** rund 21 000 Zeilen Python, Tests, `experiments/`, die GitHub-Workflows.
- Ausgeführt (nur `unshare -rn`, eigenes `HOME` und Zustandsverzeichnis, ohne `claude` im Pfad): der Hook mit synthetischen Protokollen und Zeitmessung. Die Testsuite des Projekts lief nicht (parallele Testläufe).

## Kompatibilität (Claude Code unter WSL2)

- Python 3.12.3 vorhanden (verlangt ≥ 3.10); Hook-Starter ist POSIX-`sh`. Der Hook lief hier ohne Fehlerprotokoll, rund **80 ms je Aufruf** (5 Messungen unter Last, minimale Nutzlast).
- Unterstützt laut README: Claude Code **2.1.300 bis 2.1.329**. Hier läuft **2.1.337**, also ungetestet. Die Optionen `--safe-mode`, `--strict-mcp-config`, `--no-session-persistence` sind vorhanden.
- **Nicht erprobt:** Installation als Plugin, Verhalten in einer echten Sitzung, `refresh-catalog`.

## Sicherheit

| Frage | Befund |
|---|---|
| Liest | Hook-Eingaben, Sitzungsprotokolle unter `~/.claude/projects/` (laufende und Subagenten; frühere nur mit `history_import`), `.git`-Angaben, eigene Einstellungen |
| Schreibt | `~/.tokeneconomizer/` (Befehle der Sitzungen, Repo-Pfade, Kosten, Fehler; Starter `bin/te`), `.claude/settings.local.json` (Sperrregeln), `.git/info/exclude`, falls es die Datei anlegt |
| Sendet | Kein eigener Netzzugriff und keine Telemetrie gefunden (Mustersuche; Ausnahme: lokaler Loopback-Server für Copilot). Seitenaufrufe über die eigene CLI an Anthropic: gekürzte Befehle, Dateinamen, Fehlerzeilen |
| Hooks | `SessionStart`, `UserPromptSubmit`, `PostToolUse`, `PostToolUseFailure`, `Stop`, `SessionEnd`. Kein `PreToolUse`; keine Freigaberegeln, keine Änderung von Werkzeugergebnissen gefunden; Fehler führen zu „keine Änderung“ |
| Seitenaufrufe | `--tools ""`, leere MCP-Konfiguration, `--safe-mode`, ein Zug. Die Umgebung wird vollständig weitergegeben; ein gesetzter API-Schlüssel würde genutzt (Ressourcenpriorität beachten) |
| Lieferkette | Claude Code führt das Plugin laut README aus dem Klon aus; `git pull` ändert Code, der bei jedem Werkzeugaufruf läuft. `TE_PYTHON`/`TE_CORE_PATH` bestimmen, was geladen wird |
| Datenhaltung | Aus Protokollen Abgeleitetes liegt außerhalb des Repos; Zugangsdaten in Befehlszeilen könnten gekürzt mitgespeichert oder an den Seitenaufruf gegeben werden (nicht geprüft). Keine Löschfrist gefunden (nicht gezielt geprüft) |
| Lizenz | MIT |

Eingespeiste Texte (Umlenkung, Fakten) entstehen per Modell aus Sitzungsinhalten. Fehlerzeilen fremder Herkunft könnten so in eine Anweisung an den Agenten einfließen (aus dem Aufbau abgeleitet, nicht erprobt).

### Entfallen oder Umgehen von Pflichtwerkzeugen, Prüfungen, Reviews

**Ja, bei Pflichtwerkzeugen.** Nachbau: 5 synthetische Sitzungen, die nur `Bash` nutzen; 12 Werkzeuge als verzögert gelistet; Wartezeit `toolprune_quiet_minutes=0` (Voreinstellung 60 Minuten). Nach Sitzung 5 zusätzlich gesperrt:

`CronCreate`, `CronList`, `EnterWorktree`, `ExitWorktree`, `SendMessage`, `SubagentHandback`, `mcp__context-mode__ctx_search`, `mcp__serena__find_referencing_symbols`, `mcp__serena__find_symbol`

- Nicht gesperrt: `Agent`, `WebFetch` (geschützt), `NotebookEdit` (dreifache Schwelle). Eine vorhandene Sperr- und Erlaubnisregel blieb unverändert; Erlaubnisse fügt es nicht hinzu.
- Bei längeren Sitzungen genügen schon 2 Sitzungen mit zusammen 10 Eingaben ohne Nutzung (README und `enough_evidence`).
- Nutzung durch Subagenten zählt mit. Selten gebrauchte Werkzeuge (Reviewer, Wiederanlauf, Berichte) bleiben trotzdem gefährdet. Der Zustand gilt je Repo über alle Worktrees.
- Ob Claude Code das vom Gerüst bereitgestellte `SubagentHandback` durch eine Sperrregel wirklich entfernt, ist **nicht erprobt**; es stünde jedenfalls in der Sperrliste.
- Reviews und Tests selbst ruft es nicht ab und überspringt es nicht. Aber: Der Loop guard könnte gewollt wiederholte Fehlschläge (Mutationstests, rote Orakelläufe) als Schleife werten und umlenken (nicht erprobt).
- Gegenmittel, falls je erprobt: `toolprune=off` (oder `propose` mit `toolprune_protect`), `loopguard=off`, `microskills=off`. Dann bleibt kein Sparmechanismus übrig, bei `propose` nur ein Vorschlag.

## Einsparpotenzial

- Herstellerangabe: 18,4 bis 30,9 % geringere mittlere Kosten auf SWE-Bench (kurze, getrennte Einzelaufgaben in sechs Repos). **Hier nicht nachvollzogen, nicht übertragbar belegt.**
- **Loop guard:** wirkt laut `controller.py` nicht in Subagenten. Unsere Umsetzung läuft überwiegend in Subagenten.
- **Micro-skills:** nur `SessionStart` eingehängt; Subagenten bekämen die Fakten vermutlich nicht (abgeleitet). Überschneidet sich mit `CLAUDE.md`, Memory und Worker-Regeln.
- **Tool pruning:** größter möglicher Hebel. Gemessen: Liste verzögerter Werkzeuge bis **1 361 Namen, 63 401 Zeichen**; genutzt wurden im Fenster 14 verschiedene Werkzeuge. **Geschätzt** (Zeichen/4) rund 16 000 Tokens je Kontext, bei rund 66 000 Tokens im ersten Aufruf eines Subagenten. Ob Sperrregeln diese Zeilen hier tatsächlich einsparen und wie viel die MCP-Serveranweisungen ausmachen: **nicht gemessen**.
- Gegenrechnung: Seitenaufrufe, 80 ms je Werkzeugaufruf, sieben Slash-Befehle im Kontext, Neuschreiben des Prompt-Caches bei geänderter Werkzeugliste in fortgesetzten Gesprächen.

## Wechselwirkungen

| Mit | Einordnung (nicht gemeinsam erprobt) |
|---|---|
| Graphify, Repomix | Aufrufe über `Bash`, von Sperren nicht betroffen. Die optionale Repo-Karte wäre ein redundantes drittes Werkzeug |
| RTK | laut Hersteller verträglich (`rtk`-Präfix wird erkannt) |
| Code Mode (W220: nicht einführen) | innere Werkzeuge wären für die Nutzungszählung unsichtbar und könnten als ungenutzt gesperrt werden |
| `CLAUDE.md` | wird nach den gelesenen Teilen nicht geändert; eingespeiste Fakten wären eine zweite, ungeprüfte Anweisungsquelle |
| Skills, Hooks | `Skill` ist geschützt; zusätzliche Hooks neben Context Mode |
| MCP-Werkzeuge | wichtigstes Ziel der Sperren, auch Serena und Context Mode. Vorhandene Verbote bleiben |
| Opus/Sonnet | brächte Haiku als drittes Modell (abstellbar über `claude_paid_model`); Sperren gelten auch für Opus-Reviewer |

## Baseline (vor jeder Optimierung)

Fenster: 06.12. 23:00 UTC (07.12. 00:00 MEZ) bis 07.12. ca. 03:47 UTC. **Momentaufnahme mit laufenden Agenten.** Nur Zähler und Werkzeugnamen aus den lokalen Protokollen, keine Inhalte. Aufrufe je Zeile enthalten je einen Eintrag ohne Modellangabe und Zähler. „Gewichtet“ = neu + 1,25 × Cache geschrieben + 0,1 × Cache gelesen + 5 × Ausgabe; Rechengröße zum Vergleich, **kein Preis**, Modelle nicht addieren.

| Rolle | Modell | Aufrufe | neu | Cache geschr. | Cache gelesen | Ausgabe | gewichtet | Dauer (min) | Werkzeugaufrufe |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Koordinator | Sonnet 5.5 | 53 | 124 | 260 029 | 10 296 590 | 58 590 | 1,65 Mio | 19 | 58 |
| W218 | Sonnet 5.5 | 29 | 58 | 244 178 | 5 335 221 | 35 558 | 1,02 Mio | 5 | 53 |
| W218 Review | Opus 5.5 | 15 | 28 | 118 126 | 1 355 328 | 8 818 | 0,33 Mio | 2 | 16 |
| W219 | Sonnet 5.5 | 46 | 102 | 242 374 | 8 012 267 | 38 159 | 1,30 Mio | 15 | 59 |
| W220 | Sonnet 5.5 | 25 | 50 | 172 887 | 3 276 982 | 33 551 | 0,71 Mio | 5 | 32 |
| W221 (diese Prüfung, unvollständig) | Sonnet 5.5 | 15 | 28 | 203 569 | 2 013 553 | 13 304 | 0,52 Mio | 2 | 24 |

- Summe Sonnet (163 Aufrufe mit Zählern): neu 362, Cache geschrieben 1 123 037, gelesen 28 934 613, Ausgabe 179 162. Opus (14): 28, 118 126, 1 355 328, 8 818.
- Dauer = erster bis letzter Eintrag im Fenster, einschließlich Wartezeiten.
- **Erfolgsquote und Qualität:** W218 hat ein Opus-Review mit dokumentierter Abdeckungslücke (`123bbe08`). W219 und W220 haben Commits, ihr Reviewstand war zum Messzeitpunkt hier nicht belegt. **Eine Erfolgsquote ist nicht gemessen.**
- **Nicht gemessen:** Kosten in USD, Kontingentanteil je Worker, Anteil von Systemtext, Werkzeugliste und `CLAUDE.md` am Kontext.

## Messverfahren je Optimierung

1. **Eine Änderung je Messung.** Vorher festhalten: Version oder Commit, Claude-Code-Version, Konfigurationsunterschied, Rückweg.
2. **Vergleichsaufgaben** (gleicher Ausgangscommit, gleicher Brief, gleiches Modell), je mindestens 3 Läufe vorher und nachher: (a) lesende Wirkungsanalyse mit bekannter Lösung, (b) kleine Änderung mit vorgegebenem Test, (c) Review eines Diffs mit absichtlich eingebauten Fehlern. Die Läufe kosten Kontingent; vorher Umfang festlegen.
3. **Tokens:** `werkzeug/sitzung-verbrauch.py <protokoll> --ab … --bis …` je Protokoll; erster Aufruf getrennt (Grundlast). Das Skript nennt kein Modell; Modelle vorerst getrennt je Protokoll zuordnen.
4. **Kosten:** gewichtete Einheiten je Modell einschließlich aller Zusatzaufrufe der Optimierung. USD nur, wenn tatsächlich abgerechnet (Extra Usage/API); Kontingentwerte nur, wenn aktuell, sonst „nicht gemessen“.
5. **Dauer:** Median je Vergleichsaufgabe; Rechnerlast notieren.
6. **Erfolgsquote:** Anteil der Läufe, die das vorab festgelegte Abnahmekriterium ohne Nacharbeit erfüllen. Für laufende Pakete zusätzlich: ohne Nachbesserung integriert / alle.
7. **Qualität:** Opus-Befunde je Paket nach Schwere, rote Tests nach Integration, bei (c) gefundene von eingebauten Fehlern. Blind gegenüber der Variante bewerten, wo möglich.
8. **Abbruch und Rücknahme:** sofort, wenn ein Pflichtwerkzeug, eine Sperre, eine Prüfung oder ein Review berührt ist oder die Qualität sinkt. Übernahme nur bei Einsparung, die größer ist als die Streuung der Läufe. Drei Läufe zeigen nur große Effekte; kleine bleiben „nicht belegt“.

Vorschlag für die erste Optimierung (nur mit Betreiberentscheidung): ungenutzte Konnektoren/Plugins projektbezogen abschalten und nach diesem Verfahren messen.
