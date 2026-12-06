# Verbindliche Werkzeug-Roadmap – CENTRIC

**Beschlossen vom Betreiber am 05.12.2026, korrigiert am selben Tag (strikte Projekttrennung, Phasen 6 und 7 entfernt).** Dieses Dokument ist die maßgebliche Werkzeugstrategie. Es ergänzt den Werkzeugkatalog
[`WERKZEUGE-2026-12-03.md`](WERKZEUGE-2026-12-03.md), der den heutigen Ist-Stand enthält, und die Projekt-Roadmap [`../ROADMAP.md`](../ROADMAP.md).
Bei jedem Sitzungsstart und jedem Phasenwechsel ist es zu berücksichtigen, siehe [`SITZUNGSSTART-WERKZEUGE.md`](SITZUNGSSTART-WERKZEUGE.md).

**Heute gilt nur Phase 1.** Die späteren Phasen werden nur dokumentiert:
- Die CENTRIC-Fertigstellung wird nicht unterbrochen.
- Es werden keine zusätzlichen Werkzeuge installiert.
- Spätere Phasen beginnen nicht vorzeitig.

## Übersicht

| Phase | Voraussetzung | Status 05.12.2026 |
|---|---|---|
| 1 Aktuelle CENTRIC-Entwicklung | – | **aktiv** |
| 2 Werkzeugprüfung Browser, Dokumentation, Oberflächentests | nächster wöchentlicher Kontingentreset | vorgemerkt |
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

**Sofort angewandt (ohne Installation, ohne Konfigurationsänderung):** `werkzeug/koordinator-stand.sh`: eine lesende Sammelabfrage (Arbeitsbaum, Stand gegen `origin`, nicht integrierte Arbeitszweige, ungesicherte Worktrees, hängende Prozesse,
`index.lock`, Endmarke und FAIL-Zeilen der letzten Volllaufdateien) statt acht einzelner Aufrufe; ändert nur über `git fetch`, gibt Fehler nie gefiltert aus (FAIL-Zeilen und Fetch-Fehler erscheinen). Dazu die schon übliche Praxis:
Volllauf als **ein** Hintergrundbefehl mit Endmarke und gezieltem Auszug, Fehler nie ausgefiltert. Reichweite: nur lesend, kein modellgenerierter Code.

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
