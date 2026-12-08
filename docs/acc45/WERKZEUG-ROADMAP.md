# Verbindliche Werkzeug-Roadmap – CENTRIC

**Beschlossen vom Betreiber am 05.12.2026, korrigiert am selben Tag (strikte Projekttrennung, Phasen 6 und 7 entfernt).** Dieses Dokument ist die maßgebliche Werkzeugstrategie. Es ergänzt den Werkzeugkatalog
[`WERKZEUGE-2026-12-03.md`](WERKZEUGE-2026-12-03.md), der den heutigen Ist-Stand enthält, und die Projekt-Roadmap [`../ROADMAP.md`](../ROADMAP.md).
Bei jedem Sitzungsstart und jedem Phasenwechsel ist es zu berücksichtigen, siehe [`SITZUNGSSTART-WERKZEUGE.md`](SITZUNGSSTART-WERKZEUGE.md).

**Seit dem Kontingentreset am 08.12.2026 gilt Phase 2** (neben der laufenden Fertigstellung). Die Voraussetzung ist erreicht; die Werkzeuge der Phase werden einzeln und nur bei konkretem Bedarf geprüft, nicht alle sind schon geprüft. Es gilt der Werkzeugstopp vom 08.12. (unten). Spätere Phasen beginnen nicht vorzeitig.

## Übersicht

| Phase | Voraussetzung | Status 08.12.2026 |
|---|---|---|
| 1 Aktuelle CENTRIC-Entwicklung | – | läuft weiter |
| 2 Werkzeugprüfung Browser, Dokumentation, Oberflächentests | nächster wöchentlicher Kontingentreset | **aktiv** seit 08.12. |
| 3 Vorbereitung der Markteinführung | Markteinführung steht an | vorgemerkt |
| 4 Vertriebsdashboard und Kundenpflege | nach Phase 3, Vertriebsarchitektur wie besprochen | vorgemerkt |
| 5 Produktvideos | Markteinführung | vorgemerkt |

Die Phasen 2 bis 5 werden selbstständig aufgegriffen, sobald ihre Voraussetzung erreicht ist. Wesentliche Ergebnisse und Entscheidungen
erscheinen im regulären Fortschrittsbericht.

## Phase 1 – Aktuelle CENTRIC-Entwicklung

Die bestehende Werkzeugkette wird unverändert weiterverwendet:
- RTK;
- Graphify;
- Repomix;
- Serena;
- Context Mode;
- die bestehende Test-, Sicherheits- und Review-Infrastruktur.

Versionen und Einsatz stehen im Katalog `WERKZEUGE-2026-12-03.md`.

Während der aktuellen Kontingentknappheit gibt es **keine zusätzlichen Installationen**. Die vereinbarte Verbrauchsreduzierung bleibt bestehen.

## Phase 2 – Nach dem nächsten wöchentlichen Kontingentreset

Folgende Werkzeuge werden gezielt geprüft und einzeln erprobt:
- https://github.com/ChromeDevTools/chrome-devtools-mcp
- https://github.com/upstash/context7 (CLI `ctx7` ist im Katalog schon als „geprüft“ geführt)
- https://github.com/microsoft/playwright-cli
- https://github.com/microsoft/playwright-mcp

**CLI vor MCP:** CLI-Varianten werden dauerhaft aktiven MCP-Servern vorgezogen, wenn sie einen vergleichbaren Funktionsumfang bei geringerem
Kontextverbrauch bieten.

**Ziel:**
- bessere Browserdiagnostik;
- aktuelle Bibliotheksdokumentationen;
- effizientere Oberflächentests;
- geringerer Kontingentverbrauch.

**Bestehende funktionierende Testsysteme werden nicht ersetzt.** Dazu gehören Vitest, die Playwright-Specs unter `e2e/`, axe und der
Bildabgleich unter `design/werkzeug/`.

### Ergänzung 06.12.2026: Spec Kit (nur Kandidat, nicht installiert)

Quelle: https://github.com/github/spec-kit, bislang geprüfte Version **v1.4.8** (Pin bei einem Versuch neu festlegen). Jetzt nur vorgemerkt:
keine Installation, keine Unterbrechung der laufenden Arbeiten. Untersuchung erst nach dem nächsten Kontingentreset.

**Zu untersuchen:** Spec-Driven Development; Constitution, Specify, Clarify, Plan, Tasks, Analyze, Implement, Converge; Bug-fixing-Workflow; Idea Assessment;
Unterstützung bestehender Projekte; Claude-Code- und Codex-Integration; Überschneidung mit unserer Arbeitspaketsteuerung und mit RTK, Graphify, CodeGraph, Serena,
Context Mode, Ponytail und ECC; tatsächlicher Tokenverbrauch und Einsparung durch vermiedene Nacharbeit; Sicherheit von Erweiterungen, Hooks,
Workflow-Ausführung und Abhängigkeiten. Besonders: Können **Analyze und Converge** unsere Anforderungen, technischen Umsetzungspläne und Abnahmen sinnvoll ergänzen?

**Mögliche Anwendungsbereiche:** (1) Variante C der Speicherarchitektur; (2) Vertriebsdashboard und Kundenpflege; (3) CENTRIC Intelligence;
(4) komplexe sicherheitskritische Pakete; (5) Vollständigkeitsprüfung bei der Umsetzung von Betreiberentscheidungen.

**Grenzen:** keine rückwirkende Neuspezifikation des Projekts; **keine zweite verbindliche Projektsteuerung**. Betreiberentscheidungen, CLAUDE.md, Arbeitspakete,
SSOT, Prüfnetze, unabhängige Reviews und Freigabeverfahren bleiben maßgeblich. Strikte Trennung von CENTRIC und allen anderen Eigenprojekten.

**Vergleichstest:** zunächst in einem isolierten Worktree, feste Version, begrenzter Aufgabenbereich. Automatische Hooks, Runtime-Events und dauerhaft
kontextverbrauchende Skills bleiben deaktiviert; keine eigenständigen Workflow-Aufrufe, die die API-Budgetkontrolle umgehen könnten.
**Zu erfassen:** Tokenverbrauch, Bearbeitungsdauer, erkannte Anforderungslücken, Qualität und Vollständigkeit der Umsetzung, Zahl der Korrekturschleifen,
zusätzlicher Dokumentationsaufwand, Sicherheit und vollständige Entfernbarkeit. **Übernahme nur bei nachweisbarem Mehrwert.**

### Ergänzung 06.12.2026: Microsoft SkillOpt (nur vorgemerkt, nicht installiert)

Quellen: https://github.com/microsoft/SkillOpt, Doku https://microsoft.github.io/SkillOpt/, SkillOpt-Sleep (`docs/sleep`), Grundlage arXiv 2605.23904.
Zuletzt geprüfte veröffentlichte Version **v0.2.0**; vor einer Installation den dann aktuellen Stand prüfen und trennen, was in der Version und was nur im Main-Branch steckt.
Jetzt nur vormerken: keine Installation, keine Unterbrechung der Entwicklung, keine Änderung am E-8-Bündel. Beginn nach dem nächsten Wochenreset.

**Ziel:** nachweisbare Verbesserung der eigenen Arbeitsweise (Erstqualität, wiederkehrende Fehler, Vollständigkeit bei Betreiberentscheidungen, Sicherheits- und
Architekturprüfung, Umgehungserkennung, Datenintegrität, Erkennung unabhängiger Pakete, Wiederaufnahme nach Kontextverlust, Tokenverbrauch, weniger Korrektur- und
Reviewschleifen, Wirtschaftlichkeit). **Kein zweites Steuerungssystem.**

**Fehlermuster als Quelle (zunächst nur synthetische, reproduzierbare Prüfaufgaben):** R9 und Umgehungen des Schutzes eigener Arbeitszeit; alternative Schreibwege
(Voll-/Teil-PUT); Identitätswechsel und historische Personenbezüge; Mandantentrennung; Berechtigungsauswertung; lokale Prüfung mit produktiver Abnahme verwechselt;
Rückfragen zu Entschiedenem; falsche Einstufung als blockiert; Widersprüche Doku/Code; unvollständige Umsetzung von Entscheidungen; zu große Kontextbeschaffung;
wiederkehrende Opus-Befunde. **Keine ungefilterten Sitzungstranskripte.**

**Getrennt untersuchen:** SkillOpt (Optimierung bestehender Arbeitsanweisungen) und SkillOpt-Sleep (kontrollierte Auswertung wiederkehrender Probleme).
**Zusammenspiel:** RTK, Graphify, CodeGraph, Serena, Repomix, Context Mode, Ponytail, ECC, Spec Kit, Playwright, Chrome DevTools, Context7, vorhandene Testinfrastruktur
und Koordinator-/Worker-/Reviewer-Organisation.

**Vergleichstest:** getrennte Trainings-, Validierungs- und Abschlussaufgaben; kein Auswendiglernen, keine Ausnutzung der Bewertung. Zu erfassen: Input-/Output-Tokens,
Cache, API-Kosten, Dauer, Erfolgsquote, Vollständigkeit, erkannte und übersehene Sicherheitsprobleme, Korrekturschleifen, unnötige Werkzeugaufrufe, zusätzlicher
Kontext, Wartungsaufwand. **Eine durchschnittliche Verbesserung gleicht keine Verschlechterung einzelner sicherheitskritischer Anforderungen aus.**

**Grenzen (verbindlich):** keine ungefilterte Auswertung vergangener Sitzungen; keine Zugangsdaten, API-Schlüssel, Produktions- oder Beschäftigtendaten; keine
projektübergreifende Auswertung, kein Zugriff auf andere Eigenprojekte; keine Änderung von Betreiberentscheidungen oder `CLAUDE.md`; keine Abschwächung von
Sicherheits-, Datenschutz- oder Qualitätsvorgaben; keine Änderung von Produktionsfreigaben; **keine automatischen nächtlichen Läufe ohne gesonderte Freigabe**;
keine unkontrollierten API-Aufrufe, keine Umgehung der Budgetüberwachung; keine globalen Hooks; keine Änderung der Produktiv-Runtime. Optimierte Anweisungen sind nur
überprüfbare Änderungsvorschläge. Die Ausschlussregel für selbst entwickelte Skills und projektübergreifende Agentenframeworks bleibt; eine dauerhafte Übernahme
projektspezifischer Skills braucht eine gesonderte Betreiberfreigabe.

**Weitere Microsoft-Repositories (nur bei konkretem, nachgewiesenem Nutzen, nicht pauschal):** SkillLens, Resource2Skill, EnvOpt, EvalOpt, FreeHand
(jeweils `https://github.com/microsoft/<Name>`).

**Wirtschaftlichkeit:** einmalige und wiederkehrende Optimierungskosten gegen Ersparnis je Paket und vermiedene Schleifen; Wirkung auf Wochenkontingent und API-Guthaben;
Amortisationszeitpunkt. Sicherheit, Korrektheit und Vollständigkeit gehen vor Tokenersparnis.

**Ablauf nach dem Reset:** (1) Quellcode, Lizenz, Abhängigkeiten, Sicherheitsgrenzen prüfen; (2) Version festschreiben; (3) isolierte Umgebung; (4) zunächst ohne
externe Modellaufrufe die technischen Grenzen prüfen; (5) synthetische CENTRIC-Prüfaufgaben; (6) begrenzter Vergleichstest nur mit gesondertem Testbudget bzw.
ausreichend freigegebenem Kontingent; (7) objektive Auswertung; (8) bei Mehrwert selektive Integration der zulässigen Komponenten; (9) optimierte Skills zur
unabhängigen Prüfung und Betreiberfreigabe; (10) Ergebnis im regulären Bericht. Die Fertigstellung von CENTRIC hat Vorrang.

### Ergänzung 06.12.2026: Code Mode und programmatische Werkzeugaufrufe (nur vorgemerkt, nichts installiert)

Quellen (Betreiber 06.12.2026): `blog.cloudflare.com/code-mode-mcp/`, `github.com/cloudflare/mcp`, `github.com/cloudflare/agents` (insbesondere `packages/codemode`).
Zusätzlich die nativen Anthropic-Verfahren: Tool Search, Programmatic Tool Calling, Prompt Caching, Context Editing. **Jetzt ausschließlich vorgemerkt.** E-8 und W204 haben Vorrang;
keine Installation, keine Unterbrechung der laufenden Arbeit. Prüfung erst nach dem Kontingentreset (Di 08.12.2026 13:00 MEZ), isoliert, unter dieser Roadmap.

**Ziel:** tatsächlichen Tokenverbrauch bei Werkzeugaufrufen, Repository-Abfragen, GitHub- und Testauswertungen und der Koordination mehrerer Kontexte senken.

**Prüfauftrag (Reihenfolge):**
1. Welche nativen Verfahren zur Kontextreduzierung unterstützt die installierte Claude-Code-Version bereits, und welche nutzt sie tatsächlich (Befund aus Version, Einstellungen und Messung, nicht aus Dokumentation allein).
2. Verbrauchsaufteilung ermitteln: Werkzeugdefinitionen, Werkzeugergebnisse, wiederholte Abfragen, eigentliche Entwicklungsarbeit.
3. Cloudflare Code Mode auf eigenständigen Nutzen und Überschneidung mit Context Mode, RTK, Serena, Graphify und CodeGraph prüfen.
4. Prüfen, ob geeignete Komponenten vollständig lokal und isoliert auf dem Lenovo (WSL2) laufen können.
5. Abhängigkeiten von Cloudflare Workers, Dynamic Worker Loader und weiteren externen Diensten ausdrücklich feststellen.
6. Native Claude-Code-Verfahren und vorhandene CLI-Werkzeuge haben Vorrang vor zusätzlicher Infrastruktur bei vergleichbarem Nutzen. Keine eigene umfangreiche Agentenplattform.

**Vergleichsfälle (identische Aufgaben, bisherige Arbeitsweise gegen das jeweils geeignete Verfahren):** Auswertung mehrerer Pull Requests; umfangreiche CI-Ergebnisse; große Testprotokolle;
Abgleich von Arbeitspaketen und Betreiberentscheidungen; Kombination mehrerer lesender Werkzeugoperationen; regulärer Fortschrittsbericht.
Erfasst werden: Tokenverbrauch, Cache-Verbrauch, Modellaufrufe, Dauer, tatsächliche Kosten, Vollständigkeit, Fehlerquote.

**Einordnung der Zahl:** Die von Cloudflare genannte Einsparung von 99,9 % betrifft die Werkzeugdefinitionen der Cloudflare-API und wird **nicht** als Gesamtersparnis für CENTRIC übernommen.

**Sicherheitsgrenzen:** keine Produktionsdaten, Beschäftigtendaten, Zugangsdaten oder Geheimnisse an zusätzliche externe Dienste; keine unkontrollierte Ausführung modellgenerierten Codes (nur isoliert, ohne Netz, ohne Zugriff auf
Zugangsdaten); keine zusätzlichen Schreibrechte, keine Umgehung von Freigaben, keine Änderung der produktiven Runtime, keine Migration zu Cloudflare; API-Budgetgrenzen bleiben verbindlich;
strikte Trennung von Kordant, Shotloom, Idea-to-App und anderen Eigenprojekten. Übernahme dauerhaft nur bei nachgewiesenem zusätzlichem Nutzen und mit Betreiberfreigabe.

**Langfristig zu bewerten (nicht jetzt):** Nutzen für das Vertriebsdashboard (Phase 4), die Kundenbetreuung und CENTRIC Intelligence.

#### Ergebnis der vorgezogenen nativen Prüfung (06.12.2026, begrenzt auf 20 Minuten, ohne Modellaufrufe zu Testzwecken, ohne Installation)

Betreiberauftrag 06.12. abends: native Verfahren und vorhandene lokale Werkzeuge jetzt prüfen und, wo reversibel, kostenfrei und ohne Funktionsverlust, projektlokal nutzen. Cloudflare Code Mode SDK, neue MCP-Server,
Agenteninfrastruktur, Benchmarks, Spec Kit und SkillOpt bleiben zurückgestellt (nach E-8 bzw. Reset).

**Grundlage (gemessen, Sitzungsprotokoll der Koordinatorsitzung, nur Zähler, keine Inhalte):** 4 013 Modellaufrufe; Eingang je Aufruf im Mittel rund 282 000 Tokens, davon **98,7 % Cache-Lesezugriffe**
(1,13 Mrd. gelesen, 15,0 Mio. neu geschrieben, 10 114 ungecacht); Ausgabe 2,83 Mio.; 4 589 Werkzeugergebnisse mit zusammen rund 8,0 Mio. Zeichen (grob 2 Mio. Tokens, 21 Ergebnisse über 20 000 Zeichen).
Werkzeugnutzung: 879 Bash, 156 SendMessage, 33 Read.

| Verfahren | Installierte Version Claude Code 2.1.335 | Stand | Bewertung |
|---|---|---|---|
| Prompt Caching | von Claude Code selbst gesteuert (Sitzung mit 1-Stunden-Gültigkeit) | **aktiv, belegt** (98,7 % Lesezugriffe) | nichts zu tun; Im API-Modus (`centric-api`) derselbe Client, Wirkung dort **nicht gemessen** (unbekannt) |
| Tool Search (bedarfsgerechtes Laden) | die Sitzung führt Werkzeuge verzögert (Namenliste, Schema erst per `ToolSearch`) | **aktiv, belegt** | keine Einstellung nötig. Die Namenliste der verbundenen claude.ai-Dienste (Konten-Ebene) steht trotzdem in jeder Anfrage; ihr Tokenanteil ist **nicht gemessen** (unbekannt, ein Teil des Grundkontexts) |
| Context Editing (Entfernen alter Werkzeugergebnisse) | Dokumentation: API-Funktion; in Claude Code kein Schalter gefunden | **Verfügbarkeit in Claude Code unbekannt**, nicht aktiviert | nicht erzwingbar; Wirkung wäre klein (siehe unten) |
| Programmatic Tool Calling | API-Funktion mit Code-Ausführungs-Container | für Claude Code nicht verfügbar; in unserer Architektur (Claude Code, kein eigener API-Agent) **nicht anwendbar** | nicht verfolgen; der Nutzen entsteht bei uns über CLI-Filter (Bash, `jq`, `grep`, Ergebnisdateien) |
| `/context` | ist ein Benutzerbefehl, in dieser Sitzung vom Agenten nicht aufrufbar | **nicht ausgewertet** | Betreiber kann `/context` im Terminal ausführen und die Aufteilung (Systemanweisung, Werkzeuge, MCP, Skills, Nachrichten) mitteilen |

**Befund (wichtigste Aussage):** Der Verbrauch ist **nicht** von Werkzeugergebnissen getrieben (rund 2 Mio. Tokens über die ganze Sitzung gegenüber 1,13 Mrd. Cache-Lesezugriffen). Er wird von der **Kontextlänge mal Zahl der Aufrufe**
bestimmt: Jeder Aufruf liest den ganzen Verlauf erneut. Hebel in dieser Reihenfolge: (1) weniger und größere Schritte der Koordinatorsitzung statt vieler kurzer Turns (Zusammenfassen von Abfragen, kein Nachfragen ohne Anlass);
(2) Arbeit in Worker-Kontexte mit eigenem, kurzem Verlauf auslagern (so schon üblich); (3) frühe, kontrollierte Verdichtung der langen Koordinatorsitzung an einem regulären Übergang. Ob ein Abonnement-Kontingent
Cache-Lesezugriffe gleich gewichtet wie neue Eingabetokens, ist **unbekannt** (nicht messbar ohne die Statuszeile, siehe STAND).

**Sofort angewandt (keine Konfigurationsänderung):** Verbindliche Arbeitsregel für Koordinator und Worker: umfangreiche GitHub-, CI-, Test- und Protokolldaten **zuerst über vorhandene CLI-Werkzeuge filtern**
(`gh ... --json ... --jq`, `grep`/`sort -u`, Ergebnisdatei plus gezielter Auszug, wie beim Volllauf), niemals Rohdaten in den Kontext laden. Fehler, Warnungen und Sicherheitsbefunde dürfen dabei nie herausgefiltert werden:
Filter müssen `FAIL`, `error`, `warning`, nicht bestandene Prüfungen und Abbrüche immer durchlassen und die Zahl der übersprungenen Zeilen nennen. Die vorhandene Kette (RTK, Context Mode, Serena, Graphify, Repomix) bleibt unverändert;
überschneidende Funktionen werden erst in der Werkzeugprüfung nach E-8 gegeneinander gemessen.

**Nicht geändert, weil Bedingung nicht erfüllt:** keine Einstellung in `.claude/settings.local.json` oder global, weil kein Schalter mit belegtem Nutzen und ohne Funktionsverlust vorlag (Tool Search und Caching sind bereits aktiv).
Ein Abschalten einzelner claude.ai-Dienste würde die Konten-Ebene betreffen (global) und braucht eine Betreiberentscheidung; Nutzen unbekannt (siehe Tool-Search-Zeile).

#### Vorgezogene Einführung des Code-Mode-Prinzips (Betreiber 06.12.2026, abends): Ergebnis des ersten Durchgangs

**Korrektur der Blickrichtung:** Nicht die Größe einzelner Werkzeugergebnisse, sondern die Zahl der Modellaufrufe mal Kontextlänge bestimmt den Verbrauch. Gemessen am Sitzungsprotokoll (nur Zähler, Nachrichten nach ID zusammengeführt):

| Größe | Wert |
|---|---|
| Modellaufrufe | 4 028 |
| davon reine Textantworten ohne Werkzeug (meist Reaktionen auf Meldungen und Benachrichtigungen) | 1 009 (25 %) |
| davon rein lesende Werkzeugaufrufe (git/ls/cat/grep/Read/CronList u. a.) | 698 (17 %) |
| davon unmittelbar auf einen weiteren lesenden Aufruf folgend, also **bündelbar** | **206 (5,1 %) in 113 Ketten** |
| übrige (schreibend, Merge, Läufe, Nachrichten an Worker) | 2 321 (58 %) |

Die Annahme „viele lesende Einzelaufrufe“ trifft also nur zu einem Teil zu: Bündeln lesender Diagnosen spart höchstens rund 5 % der Aufrufe. Der größere Hebel liegt bei den 25 % Textantworten (jede Benachrichtigung
löst einen Durchlauf mit dem vollen Verlauf aus) und bei der Länge des Verlaufs selbst. Kennzahlen „nachher“ liegen noch nicht vor (kein Vergleichszeitraum); sie werden aus regulärer Arbeit mit demselben Zähler ermittelt (Verfahren: Aufrufe, Eingang, Cache-Lesezugriffe, Ausgabe je abgeschlossenem Paket).

**Context Mode (installiert, Version 2.2.6, `.werkzeuge/cm`, Elastic-2.0):** Werkzeuge `ctx_execute` (Code in Sprache X ausführen, nur die Ausgabe kommt zurück; das ist das Code-Mode-Prinzip), `ctx_batch` (mehrere Befehle, dann Suche),
`ctx_index`/`ctx_search` (durchsuchbare lokale SQLite-Ablage großer Ergebnisse, je Projekt in `~/.context-mode`), `ctx_resume`, `ctx_stats`, `ctx_doctor`, `ctx_upgrade`, `ctx_purge`. Seit der Erprobung vom 03.12. liegt es **vorbereitet, aber in der laufenden
Sitzung nicht geladen** (Plugin, Hooks und MCP-Eintrag wirken erst nach dem Sitzungsstart, `SITZUNGSSTART-WERKZEUGE.md`); in dieser Sitzung stehen keine `ctx_*`-Werkzeuge zur Verfügung. Ohne weitere Installation oder globale Änderung
ist es also **jetzt nicht nutzbar**; mit dem ohnehin offenen Sitzungsneustart wäre es über die vorbereitete projektlokale Einhängung nutzbar (keine globale Änderung).
**Isolation (README der installierten Version, wörtlich sinngemäß): Code aus `ctx_execute` läuft auf dem Rechner mit den Rechten des Benutzers, mit dessen Dateien, Netz und Umgebung** (nur Preload-Variablen ausgenommen). „Sandbox“ meint dort, dass die
Ausgabe aus dem Kontext bleibt, **nicht** Isolation. Das ist **kein Sicherheitsnachweis**; Freigaben und Verbotsregeln des Agenten bleiben die einzige Schranke. Daraus folgt: nur lesende, deterministische Operationen, kein modellgenerierter Code ohne Prüfung,
kein Einsatz mit Zugangsdaten oder Produktionsdaten in der Umgebung. Die Hooks verändern das Verhalten aller Agenten (frühere Bewertung 03.12.: Konflikt mit Worktree-Schutz und nativen Werkzeugen); das ist bei der Einhängung zu prüfen.

**Cloudflare Code Mode (`packages/codemode`, `cloudflare/mcp`):** Vergleich **nicht abgeschlossen**: Quellen in diesem Durchgang nicht gelesen. Aus der Aufgabenstellung bekannt: Ausführung erzeugten Codes in Workers/Dynamic Worker Loader, also externe Infrastruktur.
Für CENTRIC gilt deshalb vorerst: nicht einführen; erst prüfen, ob die Kernidee (Modell schreibt ein Skript statt vieler Aufrufe) mit Context Mode, Bash, Python und `gh` bereits vollständig lokal erreicht wird. Voraussetzung für jede Einführung: lokale Ausführung ohne Cloudflare-Konto,
echte Isolation (kein Netz, kein Zugriff auf Zugangsdaten), Betreiberfreigabe.

**Sofort angewandt (ohne Installation, ohne Konfigurationsänderung):** `werkzeug/koordinator-stand.sh`: eine Sammelabfrage (Präzisierung 06.12.: `git fetch` greift aufs Netz und schreibt Remote-Zweige im gemeinsamen `.git`; höchstens alle 120 s, 60 s Zeitgrenze, Rückgabecode sichtbar, `--ohne-fetch`) (Arbeitsbaum, Stand gegen `origin`, nicht integrierte Arbeitszweige, ungesicherte Worktrees, hängende Prozesse,
`index.lock`, Endmarke und FAIL-Zeilen der letzten Volllaufdateien) statt acht einzelner Aufrufe; ändert nur über `git fetch`, gibt Fehler nie gefiltert aus (FAIL-Zeilen und Fetch-Fehler erscheinen). Dazu die schon übliche Praxis:
Volllauf als **ein** Hintergrundbefehl mit Endmarke und gezieltem Auszug, Fehler nie ausgefiltert. Reichweite: nur lesend, kein modellgenerierter Code.

#### Erweiterte Analyse (Betreiber 06.12.2026, später Abend): Aufrufklassen, Textantworten, Cloudflare-Quellen, Context-Mode-Einbindung

**Aufrufklassen der Koordinatorsitzung (4 034 Aufrufe, Zuordnung per Muster auf Befehlstext, daher Näherung; Aufrufe mit mehreren Werkzeugen zählen mehrfach):** Textantwort ohne Werkzeug 1 010; lesende Bash/Read/Grep 758; Test-, Lint- und Volllaufbefehle 681;
Nachrichten an Worker 582; Merge/Push 387; Dateien per Bash schreiben 164; Agentenstarts 120; Schreiben/Editieren 84; `gh`/Netz 54; Worktree aufräumen 42; Commit 41; Kontingent/API 31; Konfliktauflösung 8; ToolSearch 24; Cron 17; sonstige Bash-Befehle **276**
(nicht eindeutig zuordenbar); sonstige Werkzeuge 17. Damit sind die früher nicht klassifizierten Aufrufe bis auf diese 276 + 6 zugeordnet.
**Häufige Folgen (Aufruf → nächster Aufruf):** lesen→lesen 255; Test/Lauf→Test/Lauf 190; Worker-Nachricht→Worker-Nachricht 161; Test→Worker-Nachricht 100; lesen→Test 96; Test→Merge/Push 86; Merge/Push→Test 82. Dreierketten: 3× lesen 133, 3× Worker-Nachricht 79, 3× Testlauf 69.
**Bewertung (Obergrenze, nicht gemessene Einsparung):** Folgen unabhängiger Aufrufe (lesen→lesen 255, Worker-Nachricht→Worker-Nachricht 161) lassen sich **ohne neues Werkzeug** durch gleichzeitige Aufrufe in einer Nachricht zu einem Modellaufruf zusammenfassen;
rechnerisch höchstens rund 10 % der Aufrufe, tatsächlich weniger, weil die Unabhängigkeit je Folge nicht geprüft ist. Die Kette Merge → Volllauf → Push (Test→Merge/Push 86, Merge/Push→Test 82) ist ein festes Muster und käme für eine **geprüfte, deterministische Sammelabfolge**
in Frage (Bedingung: Abbruch bei Konflikt oder rotem Lauf, Rückgabe nur Ergebnis und FAIL-Zeilen). **Schreibende Operationen werden vorerst nur analysiert, nicht programmatisch freigegeben.**

**Reine Textantworten (1 010):** Auslöser: 780 nach einem Werkzeugergebnis (Abschluss einer Arbeitskette mit Bericht oder Entscheidung), 157 nach Task-Benachrichtigungen, 69 nach Worker-Nachrichten, 4 nach Betreibernachrichten.
Länge: 190 unter 300 Zeichen, 586 zwischen 300 und 1 500, 234 darüber. Erkennbar redundante Warte- oder „Nichts neues“-Antworten (Formeln in den ersten 160 Zeichen): **84**. Von den 226 benachrichtigungsgetriebenen Antworten sind 139 kurz.
Einordnung: Der größte Teil sind Berichtsabschlüsse nach Arbeit (notwendig, aber teils zu lang; die Ausgabe von 2,8 Mio. Tokens kommt vor allem von ihnen). Vermeidbar sind höchstens die rund 84 redundanten Antworten und ein Teil der 139 kurzen Reaktionen auf Benachrichtigungen;
**an der Quelle** helfen: Worker melden nur einmal und gebündelt (Endbericht statt Zwischenmeldung, im Auftrag festgelegt), keine doppelten Abschlussbenachrichtigungen (Handback und Task-Notification liefern dasselbe, sie lösen je einen Durchlauf aus), Hintergrundläufe mit Endmarke statt Zwischenmeldung.
Eine kürzere Antwort spart den Modellaufruf nicht; nur ein vermiedener Auslöser tut das. Sicherheitsmeldungen, Betreiberinformationen und Qualitätskontrollen werden nicht unterdrückt. Eine Einsparung ist **nicht gemessen**.

**Cloudflare Code Mode (Quellen gelesen: Blog, README und `package.json` von `packages/codemode`; nicht gelesen: `src/*`, `docs/codemode/*`, CHANGELOG, `cloudflare/mcp`):**
- Prinzip: Das Modell schreibt Code gegen ein typisiertes SDK; Server-Variante mit zwei Werkzeugen `search` und `execute`. Die **99,9 %** beziehen sich auf Eingabetokens der **Werkzeugdefinitionen** des Cloudflare-API-MCP-Servers (rund 1,17 Mio. Tokens gegenüber etwa 1 000; die Meta-Beschreibung nennt 2 Mio.); ob Ergebnisse und erzeugter Code eingerechnet sind, sagt die Quelle nicht.
- Ausführung: Der Cloudflare-Server führt den Code in einem **Dynamic Worker isolate** aus (V8-Sandbox ohne Dateisystem und Umgebungsvariablen, externes `fetch` standardmäßig gesperrt). Das Paket `@cloudflare/codemode` (0.5.7, MIT, **„Experimental“**, Brüche möglich) definiert ein `Executor`-Interface;
  mitgeliefert sind `DynamicWorkerExecutor` (**zwingend Cloudflare Workers**) und `IframeSandboxExecutor` (Browser). Ein lokaler, isolierter Executor für Node/WSL2 **wird nicht mitgeliefert**; Node `vm` erscheint nur als Beispiel ohne Sandbox-Zusage (`AsyncFunction` im selben Prozess).
  Der Kern braucht keine Cloudflare-Infrastruktur, die **Isolation** aber schon: sie wäre selbst zu bauen und nachzuweisen. Das ist eine größere Aufgabe und bei „keine eigene Agentenplattform“ nicht angezeigt.
- Einordnung für CENTRIC: Das Prinzip (ein Skript statt vieler Modellrunden, nur Ergebnis zurück) ist mit Bash, Python, `gh` und gleichzeitigen Aufrufen **bereits ohne Cloudflare** erreichbar; ein nachweislich zusätzlicher Nutzen von Cloudflare ist **nicht belegt**. Keine Installation, keine externe Infrastruktur.

**Context Mode, Vorprüfung vor dem Sitzungsübergang (nichts eingehängt, globale Einstellungen unverändert):**
- Registrierte Werkzeuge: `ctx_execute`, `ctx_batch`, `ctx_index`, `ctx_search`, `ctx_resume`, `ctx_stats`, `ctx_doctor`, `ctx_upgrade`, `ctx_purge`. Datenspeicher: SQLite je Projekt in `~/.context-mode/projects/<hash>/context.db` (liegt im Home, nicht im Repo; keine projektübergreifende Indizierung).
  Netzzugriff laut README nur bei `ctx_index` mit URL, `doctor` (Versionsabfrage) und `upgrade`.
- **Die am 03.12. vorbereitete Vorlage passte nicht zur Freigabe:** Sie hängt Hooks (PreToolUse/PostToolUse auf Bash, Read, Grep, WebFetch, Write, Edit; SessionStart) ein, die Aufrufe aller Agenten auf `ctx_execute` umleiten, und aktiviert zusätzlich Serena.
  Neu vorbereitet (`.werkzeuge/sitzungsstart/settings.local.json`, Original als `settings.local.voll-03-12.json`): **keine Hooks**; `allow`: `ctx_search`, `ctx_stats`; `ask` (Rückfrage je Aufruf): `ctx_batch`, `ctx_index`, `ctx_doctor`, `ctx_resume`; **`deny`: `ctx_execute`, `ctx_upgrade`, `ctx_purge`**
  (technische Sperre durch die Berechtigungsregeln, nicht nur Anweisung; keine automatischen Updates, keine Löschung). `einhaengen.py` kennt jetzt `permissions` und optionale Hooks (Original `einhaengen.voll-03-12.py`); in einer Attrappe erprobt: ein-, aushängen, Ausgangsdatei byte-gleich zurück, echtes Projekt unberührt (Prüfsumme gleich).
  Serena bleibt wie am 03.12. vorbereitet (nicht Gegenstand dieser Freigabe; vor dem Einhängen von der Betreiberseite zu bestätigen).
- **`ctx_batch` führt Befehle aus** (README: viele Befehle, danach Suche) und hat damit dieselbe fehlende Isolation wie `ctx_execute`. Die Freigabe „kontrollierte lesende Operationen“ ist deshalb **technisch nicht erzwingbar**; das README nennt nur, dass die Bash-Verbotsregeln des Agenten auch für `ctx_execute`-Code gelten.
  Bis das für `ctx_batch` mit einem harmlosen gesperrten Befehl **nachgewiesen** ist, bleibt es auf `ask` und wird nur mit geprüften lesenden Befehlen verwendet. Ergebnis der Pflichtprobe wird hier nachgetragen.
- Nach dem Sitzungsübergang zu prüfen: tatsächlich registrierte Werkzeuge (`/mcp`), keine Hooks aktiv, `ctx_execute` abgelehnt, `ctx_stats`-Selbstmessung nicht als Nutzennachweis werten (Erprobung 03.12.: „97,7 % kept out“ schon nach dem Indexieren).

#### Umsetzung der Freigabe vom 06.12.2026 (abends): was jetzt gilt

**Eingehängt (projektlokal, wirksam ab dem nächsten Sitzungsstart; globale Einstellungen unverändert, Rückweg `python3 .werkzeuge/sitzungsstart/einhaengen.py aus`, Sicherung unter `.werkzeuge/sitzungsstart/sicherung/20261206T210610`):**
`.claude/settings.local.json` (neben der bestehenden `statusLine`) und `.mcp.json` (in `.git/info/exclude`). **Keine Hooks.** Berechtigungen: erlaubt `ctx_search`, `ctx_stats`; Rückfrage `ctx_index`, `ctx_doctor`, `ctx_resume`;
**gesperrt** `ctx_execute`, **`ctx_batch`** (auf Betreiberweisung vorerst ebenfalls), `ctx_upgrade`, `ctx_purge`, dazu die Serena-Werkzeuge `serena_repl`, `rename_symbol`, `replace_in_files`, `safe_delete_symbol`.

**Serena 2.1.0 (Vorprüfung, in einem Wegwerfprojekt mit echtem MCP-Gespräch erprobt):**
- **Fund:** Standardmäßig bietet Serena **nur `serena_repl` an (Python-Codeausführung)**; die frühere Vorlage hätte das aktiviert. Jetzt zwingend `--agent-interface tools`.
- Registrierte Werkzeuge nach der Einschränkung (eigener Kontext `serena-kontext-lesend.yml` + Modi `planning`, `no-memories`, `no-onboarding`): `find_symbol`, `find_referencing_symbols`, `find_declaration`, `find_implementations`, `get_symbols_overview`, `get_diagnostics_for_file`, `initial_instructions`. **Keine Bearbeitungs-, Shell-, Datei-Schreib- und Speicherwerkzeuge.**
  Beobachtung: Der Modus `planning` allein ließ `rename_symbol`, `replace_in_files`, `safe_delete_symbol` zu; sie sind im eigenen Kontext ausgeschlossen und zusätzlich per Berechtigung gesperrt (zwei unabhängige Schranken).
- Den mitgelieferten Kontext `claude-code` nicht verwenden: Sein Prompt verbietet dem Modell Read/Edit und würde das Verhalten aller Agenten umlenken.
- Netzwerk: Start und Werkzeugliste funktionieren **ohne Netzwerk** (`unshare -rn`); Web-Dashboard und Browserstart aus. Telemetrie: im Start nicht beobachtet; ein Download von Sprachserver-Abhängigkeiten beim ersten echten Symbolzugriff ist möglich und nicht geprüft (nur Abruf, keine Projektdaten).
- Dateizugriff: Serena legt `.serena/` im Projektordner an (in `.git/info/exclude`). Es liest den Hauptordner des Projekts (`acc45`); **Worker-Worktrees sieht es nicht** (die dortigen Stände weichen ab). Auswirkung auf Worker: keine; für Koordinatorfragen zum Hauptstand geeignet.
- Überschneidung: mit Graphify (Graph, `affected`/`cycles`) bei „Wer ruft X?“; Serena liefert Symbole und Referenzen direkt, Graphify Architektur. Kontextverbrauch der Werkzeugdefinitionen: sieben Werkzeuge, **nicht gemessen**.

**Context Mode:** ohne Hooks keine Umleitung von Bash/Read/Grep/WebFetch/Write/Edit. `ctx_batch` bleibt gesperrt. **Nachweis der Ausführungsgrenzen** (Voraussetzung für eine eingeschränkte Freigabe, nicht nur ein verbotener Bash-Befehl):
Prüfplan für einen späteren Durchgang: (1) Wirkung der Verbotsregeln auf indirekte Wege (`sh -c`, Interpreter, Skript aus Datei, Umgebungsvariablen), (2) Lese- und Schreibzugriff außerhalb des Projekts, (3) Netzzugriff (`unshare -rn` gegen Normalbetrieb), (4) Sichtbarkeit von Umgebungsvariablen und Zugangsdaten,
(5) tatsächliche Durchsetzung der Berechtigungen durch den Client bei MCP-Aufrufen. Erst danach wird eine eingeschränkte Freigabe vorgeschlagen. Bis dahin gilt: gesperrt.

**Weitere Zuordnung der Aufrufe (Rest der 340):** Von den bisher nicht zugeordneten 279 Bash-Aufrufen sind 110 SSH-Abfragen an den VPS (Betriebsprüfungen früherer Abschnitte), rund 25 Läufe mit eigener Umgebung, 14 Läufe mit Ergebnisdatei im Scratchpad, ~25 Schleifen (`for`), 10 Zeitzonenprüfungen;
der Rest (rund 95) ist **nicht klassifizierbar** (Einzelbefehle ohne wiederkehrendes Muster) und wird so ausgewiesen.

**Deterministische Integration (`werkzeug/integrieren.sh <zweig> <commit-sha> [--push]`, Test `pruefungen/w218-integrieren.test.js`, 12 Fälle in Temp-Repos mit lokalem „origin“, in `pruefung:querschnitt`):**
Eine überprüfbare Abfolge statt etwa 8 Modellaufrufe je Integration (Merge → Konfliktprüfung → sechs Prüfstufen → Nachprüfung → Push). Verbindliche Voraussetzungen im Skript, jeweils Abbruch **vor** Änderung mit eigenem Rückgabecode: Sperre gegen parallele Läufe (10), sauberer Ausgangsstand gleich `origin` (11), Review-Freigabe für den **exakten Commit** samt Paketkennung
in `.werkzeuge/integration-freigaben.txt` (`<sha40> <paket> ja|nicht-noetig:<Grund>`; der Zweig muss genau auf diesem Commit stehen) (13), keine Änderung an `deploy/`, `Dockerfile`, `.github/workflows/` und am E-8-Bündel-Tag ohne ausdrückliche Betreiberentscheidung (15). Danach: Merge (Konflikt → `merge --abort`, 12);
jede Stufe mit Zeitgrenze (Standard 1 500 s) und Rückgabecode; **bei Fehlschlag nur der eigene unveröffentlichte Merge-Commit lokal zurückgenommen** (20); Nachprüfung auf unerwartete Änderungen und parallele Änderung des Zielzweigs (14); Push **nur** mit `--push`, **nie** mit Force, nie bei Fehlern (21 bei Push-Fehler).
Ausgabe: vollständiges Protokoll und Zusammenfassung unter `.werkzeuge/integration/`, Kennung `int-<Zeit>-<sha8>`, letzte Zeile `INTEGRATION-ENDE rc=<n> <Kennung>`; Fehlerzeilen (FAIL, `error TS`) stehen ungefiltert in der Zusammenfassung. Keine Produktionsauslieferung, keine Umgehung des Branch-Schutzes (der Push geht in den Zielzweig; ein Regelverstoß des Remote führt zum gemeldeten Fehler 21).
Erprobt nur isoliert (Temp-Repos); noch **nicht** an der echten Integration verwendet. Schreibende Operationen außerhalb dieses Skripts bleiben ohne pauschale Freigabe.

**Worker-Meldungen ab sofort:** Aufträge verlangen genau **eine** Abschlussmeldung je Arbeitsschritt (Ergebnis, Commit, Tests, Offenes), keine Zwischenmeldungen und keine Wiederholung derselben Meldung durch zusätzliche Benachrichtigung; die Koordination wartet auf die Abschlussnachricht und fragt nicht regelmäßig nach.
Dringende Sicherheits-, Integritäts-, Budget- und Betreiberinformationen werden weiterhin sofort gemeldet. Technisch kommen Abschlussmeldung (Handback) und Task-Benachrichtigung als getrennte Ereignisse an; ein Unterdrücken eines der beiden ist im Werkzeug nicht möglich (nicht belegt), daher beantworte ich die zweite ohne neue Werkzeugaufrufe in einem Satz.

**Alter Worktree W1:** Bereinigt (nur dieser eine): Zweig `w1/live-ba1ceff` vollständig in `acc45`, keine weitere ungesicherte oder verfolgte Änderung (nur ignorierte `dist/`, `e2e/ergebnisse/`, `node_modules/`), kein Prozess mit diesem Arbeitsordner, Schutzkopie byte-gleich wiederherstellbar (Probe). `git worktree remove --force`; Zweig und Schutzkopie bleiben erhalten.

**Verbrauchsmessung:** Basis (gemessen, bis 06.12. 20:06 UTC, vor dem Sitzungsübergang): 4 061 Modellaufrufe, 1 011 reine Textantworten (25 %), mittlere Kontextgröße 284 995 Tokens, Eingang 1,157 Mrd. (davon 98,7 % Cache gelesen), Ausgabe 2,90 Mio.
Zähler: `werkzeug/sitzung-verbrauch.py <protokoll.jsonl> [--ab …]`. Die Messung **nach** dem Sitzungsübergang beginnt mit dem Protokoll der neuen Sitzung; Vergleichsgrößen je abgeschlossenem Arbeitspaket (Aufrufe, Kontext, Cache, Ausgabe, Dauer, Qualität). Es gibt noch keine „nachher“-Werte; keine Obergrenze wird als Ergebnis ausgewiesen.

### Ergänzung 07.12.2026: externe Design-Werkzeuge (geprüft, nicht installiert)

Betreiberauftrag Designqualität. `dickwu/apple-design-skill` und `emilkowalski/skills` sind in festen Fassungen statisch geprüft; Ergebnis, Grenzen und Empfehlung je Skill stehen in
[`DESIGN-WERKZEUGE-2026-12-07.md`](DESIGN-WERKZEUGE-2026-12-07.md). Nur aufgabenbezogenes Lesen, keine Installation, keine Hooks, keine fremden Skripte.

`github.com/wondelai/skills`: nur für spätere Phasen vorgemerkt, ungeprüft, ohne Marketingstrategie.

### Ergänzung 08.12.2026: Prüfauftrag externe Werkzeuge (vorgemerkt, noch nichts geprüft oder installiert)

Nachrangig zu Produktfertigstellung, W204/W248, W247, E-8, E-DEPLOY und Variante C. Beginn frühestens nach dem Kontingentreset am 08.12. 13:00.

| Rang | Werkzeug | Prüffrage |
|---|---|---|
| 1 | NVIDIA SkillSpector (`NVIDIA/skillspector`) | lokale, statische Prüfung externer Skills ohne externe Modellaufrufe; bei Eignung auch die ausgewählten Coding-, Design-, Marketing- und SEO-Skills. Ein unauffälliger Scan ersetzt kein unabhängiges Review. |
| 2 | Squeez (`claudioemmanuel/squeez`), Token Optimizer (`alexgreensh/token-optimizer`) | Zusatznutzen gegenüber RTK, Context Mode und nativen Funktionen: Token und Cache, Vollständigkeit (alle Fehler, Warnungen, Sicherheitsbefunde), Wiederaufnahme, Wiederholaufrufe, Latenz, Hooks, lokale Speicherung, Lizenz. Keine Doppelkomprimierung ohne Nachweis. |
| 2 | Skills Janitor (`khendzel/skills-janitor`) | nur bei konkretem Mehrwert gegenüber nativen Funktionen |
| 3 | Snyk Agent Scan (`snyk/agent-scan`) | Funktionen und Datenübertragung; kein Scan der Entwicklungsumgebung oder persönlicher Zugangskonfigurationen ohne Freigabe, keine Ausführung ungeprüfter MCP-Server |
| 4 | Claude Code Router (`musistudio/claude-code-router`) | Routing, Kosten, Fallback: Kompatibilität, Abo/API, Remote Control, Schlüsselschutz, Datenschutz, Subagenten, Werkzeugaufrufe, Prompt-Caching, Wiederaufnahme, Qualität günstiger Modelle. Keine Umstellung; Erprobung nur synthetisch mit eigenem Budget. |
| 5 | Promptfoo (`promptfoo/promptfoo`) | vorgemerkt für die Abnahme von CENTRIC Intelligence |
| 5 | Keploy (`keploy/keploy`) | zusätzliche API-Regression, Datenverträglichkeit, Variante C; keine Aufzeichnung von Kundendaten, keine Doppelung von Vitest, Playwright und Orakeln |

Grenzen: feste Commit- oder Versionsstände; keine globale Installation, keine automatischen Updates, keine ungeprüften Downloads oder Installationsskripte; keine Kosten, Konten, Anbieter oder Datenübertragungen ohne Freigabe; keine automatische Änderung von Hooks oder Berechtigungen; vertrauliche Projektinformationen an keinen zusätzlichen KI-Anbieter; eigene Skills und Agentenframeworks bleiben ausgeschlossen. Übernahme nur mit nachgewiesenem Zusatznutzen.

### Neuausrichtung 08.12.2026: Struktur und Qualität vor Tokenoptimierung (Betreiber)

Reine Tokenoptimierung ist ab sofort deutlich nachrangig; Einsparungen dürfen nicht zu Informationsverlust, geringerer Vollständigkeit, Fehlentscheidungen oder Nacharbeit führen. Der Vergleich zu Squeez, Token Optimizer und Skills Janitor (Prüfauftrag oben, Rang 2) rückt damit ans Ende. Schwerpunkt: Architektur, Struktur, weniger Komplexität, Wartbarkeit, Vollständigkeit, Sicherheit und Datenschutz, Qualitätssicherung, Betriebsfähigkeit, Lückensuche. Die Produktfertigstellung behält Vorrang; keine neue Großbaustelle. Antigravity Manager wird vorerst nicht übernommen.

**NVIDIA Nanolize** (`NVlabs/nanolize`, noch nicht angesehen): zunächst nur analytisch (Funktionsinventur, unabhängige Testentwicklung, Verhaltensprüfung, Vereinfachung) mit Abgleich gegen N14, Vergleichsorakel, Graphify, Serena, Reviews und Tests. Keine Neuentwicklung, kein automatisches Entfernen, keine Änderung an Sicherheit, Berechtigungen, Mandantentrennung, Datenhaltung, Migrationen oder Deployment; bestehende Tests bleiben verbindlich. Ein Versuch an einem isolierten, nicht sicherheitskritischen Modul braucht vorher eine gesonderte Freigabe. Bewertet werden Verständlichkeit, Wartbarkeit, Vollständigkeit, Abhängigkeiten, Regressionen, Performance; Codegröße allein zählt nicht.

**Erster Abdeckungsabgleich** (nur Dateisuche im Repository, vorläufig):

| Werkzeug | Heute vorhanden | Vorläufige Einordnung |
|---|---|---|
| restic | im Einsatz (`deploy/sicherung/`, CI) | abgedeckt |
| Renovate | Dependabot (npm, Actions, Docker, wöchentlich) | abgedeckt |
| madge | dependency-cruiser-Analyse 03.12., Graphify-Zyklen | abgedeckt |
| dependency-cruiser | einmalig eingesetzt, keine dauerhafte Prüfung gefunden | mögliche Lücke: Schichtengrenzen und Zyklen dauerhaft prüfen |
| knip | keine Prüfung auf ungenutzte Dateien oder Exporte gefunden | mögliche Lücke, nur als Bericht |
| jscpd | keine Duplikatprüfung gefunden | mögliche Lücke, einmaliger Bericht zuerst |
| Stryker | Mutationsproben von Hand in Paketen | begrenzter Versuch an einem Kernmodul denkbar |
| Schemathesis | keine OpenAPI-Beschreibung als Grundlage gefunden | derzeit nicht anwendbar; fast-check vorhanden |
| OpenTelemetry | nicht verwendet | Bedarf offen; erst Betriebsfragen und Datenschutz klären |
| Uptime Kuma | Überwachung und Alarmierung dokumentiert (`docs/BETRIEB-UEBERWACHUNG.md`, `docs/BETRIEB-ALARMIERUNG.md`), Umsetzungsstand zu prüfen | externe Überwachung braucht einen zweiten Ort und eine Freigabe |

### Ergänzung 08.12.2026: Fast Anything und gezielte Performance (`EL4CTEO/fast-anything`, vorgemerkt, noch nicht angesehen)

Ziel ist tatsächliche Leistung, Skalierbarkeit und Effizienz der Anwendung, nicht Tokenersparnis. **Stufe A (Analyse) ist genehmigt**; sie nutzt freie Kapazität nach dem Reset und läuft hinter Produktfertigstellung, Sicherheitsauslieferungen, E-8, E-DEPLOY und Variante C.

- **Prüfung** auf festem Commit: Funktionsumfang, Kompatibilität (Claude Code, Node, React, TypeScript, Docker), Lizenz, Sicherheit von Skills, Skripten, Hooks und Abhängigkeiten, Umgang mit Funktionsaufzeichnungen, Profiling und Benchmarks, Unabhängigkeit der Vergleichstests, Rust-Anbindung, Rückfall auf die ursprüngliche Implementierung, Wartung, Portabilität, Auslieferung, Überschneidungen. Keine ungeprüften Installationsskripte.
- **Kandidatenbereiche:** Planberechnung, Schichtfolgen und -modelle, Ersatzsuche, Arbeitszeitkonten, Konfliktberechnung, große Bestände und Zeiträume, Importe, Aggregationen, teure Serverfunktionen, Speicher, CPU, Event-Loop, Mehrbetriebslast, Schnittstellen zu Variante C und Intelligence. CPU-, Speicher-, Netz-, Datei-, Architektur- und Browserengpässe getrennt bewerten.
- **Reihenfolge:** messen → Algorithmen und Datenstrukturen → unnötige Arbeit vermeiden → JavaScript/TypeScript optimieren → Speicherarchitektur und Variante C → Parallelisierung und Node-Bordmittel → erst dann Rust bewerten.
- **Messgrößen:** Gesamtlaufzeit, CPU (Mittel, Spitze), Speicher, Event-Loop-Verzögerung, Durchsatz, p50/p95/p99, Last, drei Betriebsgrößen, Kalt- und Warmstart, Aufwand der nativen Schnittstelle, Bauzeit, Imagegröße, Wartung, Fehleranfälligkeit, Auslieferung und Rückweg. Amdahl beachten; identische Bedingungen, keine parallelen Testläufe.
- **Grenzen:** nur synthetische Daten, keine Aufzeichnung produktiver Aufrufe oder Daten. Keine automatische Portierung oder Änderung von Anmeldung, Autorisierung, Mandantentrennung, Identitäts- und Rechteprüfung, Datenschutz, Löschung und Anonymisierung, sicherheitskritischen Arbeitszeitprüfungen, Migrationen, Sicherung/Wiederherstellung, Deployment und Freigabe. Tests werden ergänzt, nie ersetzt; gleiche Ergebnisse in ausgewählten Tests beweisen keine Gleichwertigkeit (ungültige Eingaben, Extremwerte, Datumsgrenzen, Zeitzonen, Rundung, Nebenläufigkeit, Fehlerfälle prüfen).
- **Stufen:** A Analyse; B isolierter Vergleich an einem nicht sicherheitskritischen Kandidaten – eine Rust-Portierung braucht eine **gesonderte Freigabe**; C Übernahme nur bei belegtem Gesamtnutzen, Gleichwertigkeit, unabhängiger Prüfung und vertretbarer Wartung.
- **Zusammenspiel** nur nach tatsächlichem Einführungsstand bewerten (Graphify, Serena, Vitest, Playwright, fast-check, N14-Orakel, vorhandene Lastprüfungen, Opus-Reviews; Nanolize, dependency-cruiser und knip sind nicht dauerhaft eingeführt).
- **Ergebnis:** Empfehlung (übernehmen / selektiv / nur Methodik / später / verwerfen) mit Komponenten, Nutzen, Risiken, Abhängigkeiten und Wartungsaufwand, berichtet in den regulären Berichten.

## Phase 3 – Vorbereitung der CENTRIC-Markteinführung

Werkzeuge:
- https://github.com/coreyhaines31/marketingskills
- https://github.com/AgriciDaniel/claude-seo
- https://github.com/zubair-trabzada/geo-seo-claude

Sie werden gezielt eingesetzt für:
- technische Suchmaschinenoptimierung;
- Sichtbarkeit in KI-Suchmaschinen;
- Wettbewerbsanalyse und Positionierung;
- Marketingpsychologie;
- branchenbezogene Landingpages;
- bessere Nutzergewinnung;
- Kundenbindung und Onboarding;
- professionelle Vertriebsunterlagen.

**Keine erfundenen Bewertungen, Referenzen, Erfolgszahlen oder Produktversprechen.** Für die Website gelten weiter die bestehenden Regeln:
keine externen Ressourcen und keine Google Fonts, und die Auslieferung braucht den Betreiber.

## Phase 4 – CENTRIC-Vertriebsdashboard und Kundenpflege

Werkzeuge:
- https://github.com/ethanplusai/sellbird
- https://github.com/coreyhaines31/marketingskills
- https://github.com/czlonkowski/n8n-mcp
- https://github.com/exa-labs/exa-mcp-server
- https://github.com/firecrawl/firecrawl-mcp-server

Grundlage bleibt die bereits besprochene Vertriebs- und Kundenpflegearchitektur.

**Ziel:** eine vollständig grafische, deutschsprachige und mobil bedienbare Arbeitsoberfläche in der CENTRIC-Betreiberumgebung, mit eigener
Vertriebsrolle. Die Bedienung muss ohne KI-Kenntnisse, Prompts oder Terminal möglich sein. Für die Vertriebsrolle gilt das bestehende Rollen-
und Rechtemodell (`RECHTEMATRIX.md`, `server/lib/rechte.mjs`); die Autorisierung bleibt serverseitig.

Insbesondere zu berücksichtigen:
- Unternehmensrecherche und Kundenqualifizierung;
- Interessentenverwaltung;
- individuelle Anschreiben und Broschüren;
- Entscheidungsnavigator für sämtliche Kundenreaktionen;
- Terminverwaltung und Wiedervorlagen;
- Bestandskundenpflege;
- Onboarding und Kundenaktivierung;
- Nachsorge bei technischen Problemen;
- Kundenzufriedenheit und Kündigungsprävention;
- regelmäßige relevante Kundeninformationen;
- Datenschutz und nachweisbare Werbeeinwilligungen.

n8n, Exa und Firecrawl werden nur übernommen, wenn sie gegenüber vorhandenen bzw. einfacheren eigenen Lösungen einen **nachweisbaren
Mehrwert** bieten.

## Phase 5 – CENTRIC-Produktvideos

Werkzeuge:
- https://github.com/heygen-com/hyperframes
- https://github.com/kajisho5/ffmpeg-skill

Aufgebaut wird ein wiederverwendbares, markenkonformes Medienproduktionssystem für:
- Produkttrailer;
- branchenbezogene Werbevideos;
- Schulungs- und Einführungsvideos;
- Funktionsvorstellungen;
- personalisierte Kundenpräsentationen;
- Social-Media-Inhalte.

Lokales, deterministisches Rendering hat Vorrang, damit externe Videogenerierungskosten möglichst gering bleiben.

## Arbeitspaket Digitale Auffindbarkeit (Betreiber 07.12.2026)

SEO, KI-Suche (GEO/AEO) und Auffindbarkeit der öffentlichen Website. **Produktfertigstellung, Sicherheit und Betrieb haben Vorrang**; genutzt werden freie Kapazitäten.
Werkzeugprüfung: [`SEO-WERKZEUGE-2026-12-07.md`](SEO-WERKZEUGE-2026-12-07.md). Vertrauliche Analysen und Detailplan liegen ausschließlich lokal und zugriffsgeschützt, nicht im Repository.

| Stufe | Inhalt | Voraussetzung |
|---|---|---|
| A0 | Technisches Audit der öffentlichen Website mit lokalen Werkzeugen (Lighthouse, lychee), Ausgangswerte; kleine belegte Korrekturen vorbereiten | sofort möglich |
| A1 | Search Console und Bing Webmaster Tools; lesende Anbindung; IndexNow für tatsächlich geänderte öffentliche Seiten; Prüfungen wiederholbar machen | einmalige Mitwirkung des Betreibers |
| A2 | Themen- und Seitenstruktur, KI-Sichtbarkeit | Ausgangswerte aus A0/A1; Roadmap-Phase 3 |
| A3 | Fachinhalte, Rechnerkonzepte, weitere Kanäle | fachliche Prüfung und Betreiberfreigabe |
| A4 | Erfolgsmessung ausbauen, ggf. Webanalyse oder kostenpflichtige Daten | gesonderte Genehmigung, Datenschutzprüfung |

**Grenzen:** keine Komplett- oder globale Installation, keine ungeprüften Skripte, keine eigenen Skills oder Agentenframeworks; keine Konten, Profile, kostenpflichtigen Aufrufe, Kampagnen oder Trackingdienste ohne Genehmigung;
keine Nutzung der Google Indexing API für diese Seiten; geschützte Anwendung und interne Inhalte werden nicht indexiert; Auslieferung nach den bestehenden Freigaberegeln.

## Ergänzung 08.12.2026: externe Werkzeuge mit Einsatzbedingungen (Betreiber)
Tokenoptimierung nachrangig. Vorhandene Playwright-/Vitest-Infrastruktur bleibt maßgeblich; geprüfte Versionen, kein `@latest`; MCP nur projektlokal (kein `--scope user`); vor Neueinrichtung Verfügbarkeit prüfen; keine ungeprüften Skripte; keine Kosten oder Konten ohne Freigabe; keine vertraulichen Inhalte, geschützten URLs, Zugangs- oder Kundendaten nach außen; keine eigenen Skills oder Agentenframeworks.

| Werkzeug | Wann | Zweck und Bedingungen |
|---|---|---|
| Playwright CLI (`microsoft/playwright-cli`), ergänzend Playwright MCP (`microsoft/playwright-mcp`) | ab sofort bei geeigneten Aufgaben | Browserdiagnostik, Produktabnahme, Rollen-, Lade-/Fehler-/Leerzustände, mobil, öffentliche Aussagen gegen Verhalten. CLI regulär, MCP nur bei komplexer Exploration. Funde als Regressionstest. W247-Isolation, eigene Browserprofile, synthetische Daten; keine persönlichen Profile oder Kundenzugänge. |
| Firecrawl (`firecrawl/firecrawl`, MCP-Server; `mcp.firecrawl.dev/v2/mcp`, `…/mcp-oauth`) | nächste geeignete Recherche | RECHT-1-Quellen, Wettbewerb, SEO/GEO, Branche, Marketing, Dokumentationen. Zuerst eingeschränkter kostenloser Zugang. Haiku beschafft, Sonnet/Opus bewertet; Recht an Primärquellen prüfen. |
| PostHog (`PostHog/posthog`, MCP `mcp.posthog.com/mcp`) | vor Kundenpiloten (vorgemerkt) | datensparsames Konzept (Einstieg, Zeit bis zum ersten Plan, Import/Einrichtung, Modulnutzung, Fehler, Abbrüche, Wiederkehr, Conversion); mit vorgemerkten Analytics-Alternativen vergleichen, keine Doppelsysteme; EU, minimale Rechte, AVV, Fristen; keine automatische Erfassung von Beschäftigtendaten, keine Sitzungsaufzeichnung, keine eigenmächtigen Feature-Flags; zunächst synthetisch; Produktivintegration nur mit gesonderter Freigabe. |
| Perplexity (`perplexityai/modelcontextprotocol`) | optional | nur bei konkreter Lücke gegenüber Websuche und Firecrawl; keine API-Kosten ohne Freigabe. |
| Composio (`ComposioHQ/composio`) | spätere Unternehmensorganisation | vorerst nicht installieren; dann getrennt von der Entwicklung, minimale Rechte. |

## Explorative Anwenderabnahme (Betreiber 08.12.2026)
- `pierridotite/mobile-agent-testers` statisch geprüft (Commit `305b6f0451c635e3b4dbe044df8557576e9b668a`, MIT): **nicht übernommen** — auf öffentliches Repository und GitHub Actions ausgelegt, Standardauftrag widerspricht der Anwendersimulation, nur Touch-Geräte, Abhängigkeiten ungepinnt. Übernommen werden Ideen: eigene Sitzung je Tester ohne Quellzugriff, nummerierte Screenshots, strukturierte Befunde, Reproduktions- und Vergleichsauftrag.
- Durchführung mit Playwright (feste Version) und nativen Claude-Code-Sitzungen, isoliert und nur mit synthetischen Daten; Start erst nach Klärung der Anbindung an die Testisolation (ANW-1).

## Werkzeugstopp und letzte Vormerkungen (Betreiber 08.12.2026 abends)
**Ab sofort keine zusätzlichen allgemeinen Entwicklungswerkzeuge, Agentenframeworks, Gedächtnissysteme oder Kontextoptimierungen ohne konkret nachgewiesenen Bedarf.** Vorrang: Produktfertigstellung, Sicherheit, Betrieb, rechtliche Abnahme, Kundenreife. Genehmigte Werkzeuge weiterhin phasenbezogen einsetzen; keine Nebenbaustellen.

| Werkzeug | Wann | Bedingungen |
|---|---|---|
| `perplexityai/bumblebee` | bei der ohnehin vorgesehenen Sicherheitsprüfung externer Entwicklungswerkzeuge | nur bei nachgewiesenem Zusatznutzen gegenüber vorhandenen Prüfungen; ausschließlich geprüft, lokal, lesend, ohne externe Datenübertragung |
| `ifixai-ai/iFixAi` | spätere Intelligence-Abnahme (vorgemerkt) | nur bei konkretem Bedarf, im Vergleich mit Promptfoo |
| `microsoft/markitdown` | optional | Hilfswerkzeug für lokale Dokumentenanalyse; ersetzt keine deterministischen Importverfahren |

## Strikte Projekttrennung (verbindlich)

CENTRIC bleibt technisch und organisatorisch eigenständig. Die Ausschlussregel für selbst entwickelte Skills, Agenten, Frameworks und
externe Eigenprojekte gilt uneingeschränkt:
- kein Kordant;
- kein Shotloom;
- kein Idea-to-App;
- keine selbst entwickelten projektübergreifenden Skills oder Agentenframeworks;
- keine direkte oder indirekte Übernahme daraus stammender Komponenten, Prompts, Hooks, MCP-Konfigurationen oder Orchestrierungslogik.

Die externen Open-Source-Werkzeuge der Phasen 1–5 werden **unabhängig** von den anderen Eigenprojekten bezogen, bewertet und
gegebenenfalls integriert. Das heißt:
- aus der Originalquelle;
- mit eigener, im Projekt gepinnter Version;
- nicht über Kopien, Konfigurationen oder Installationen eines anderen Eigenprojekts.

Es entstehen keine projektübergreifenden Abhängigkeiten und keine gemeinsamen Laufzeitkomponenten.

## Übergreifende Regeln

Vor der Integration wird jedes neue Werkzeug geprüft auf:
1. tatsächlichen funktionalen Mehrwert;
2. Überschneidungen mit bestehenden Werkzeugen;
3. Lizenz und kommerzielle Nutzbarkeit;
4. Sicherheit, Datenschutz und externe Datenübermittlung;
5. Token- und Kontingentverbrauch;
6. Installations- und Wartungsaufwand;
7. zusätzliche Kosten;
8. Reproduzierbarkeit und vollständige Deinstallierbarkeit;
9. praktische Vergleichstests mit und ohne das Werkzeug.

Weitere Regeln:
- Versionen werden festgeschrieben. Ungeprüfte Installationsskripte werden nicht ausgeführt.
- Werkzeuge ohne nachweisbaren Mehrwert werden nicht dauerhaft übernommen.
- Ohne ausdrückliche Freigabe gibt es keine kostenpflichtigen Dienste, keine externen Datenübermittlungen und keine sicherheitsrelevanten
  Berechtigungserweiterungen.

Die bestehenden Vorgaben bleiben unberührt und haben Vorrang, insbesondere:
- globale Einstellungen bleiben unverändert;
- keine globalen Hooks;
- keine neue Agentenplattform und keine eigenen Skills bzw. Meta-Repositories;
- keine Änderung der produktiven Runtime für Entwicklungswerkzeuge;
- Zugangsdaten und API-Schlüssel nie in Chat, Git, Logs oder Argumenten.

**Ablage der Ergebnisse:** Jede Prüfung bekommt eine Zeile im Werkzeugkatalog. Die Zeile nennt Status, Version, Lizenz, gemessenen Nutzen und
weiteres Vorgehen, im Format von `WERKZEUGE-2026-12-03.md`.
