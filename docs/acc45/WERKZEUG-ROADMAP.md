# Verbindliche Werkzeug-Roadmap – CENTRIC und Folgeprojekte

**Beschlossen vom Betreiber am 05.12.2026.** Dieses Dokument ist die maßgebliche Werkzeugstrategie. Es ergänzt den Werkzeugkatalog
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
| 6 Shotloom | **gesonderte Freigabe** | nur vorgemerkt |
| 7 Kordant | **gesonderte Freigabe** | nur vorgemerkt |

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

## Phase 6 – Shotloom (nur vorgemerkt, bis zur gesonderten Freigabe)

Werkzeuge:
- https://github.com/OpenMontageInc/OpenMontage
- https://github.com/heygen-com/hyperframes
- https://github.com/remotion-dev/skills
- https://github.com/lemomo-ai/lemo-opuscar
- https://github.com/kajisho5/ffmpeg-skill

Vor einer Integration wird der vorhandene Shotloom-Code auf Überschneidungen geprüft. Geeignete Komponenten werden übernommen, statt
funktionierende Lösungen neu zu entwickeln.

## Phase 7 – Kordant (nur vorgemerkt, bis zur gesonderten Freigabe)

Werkzeuge:
- https://github.com/msitarzewski/agency-agents
- https://github.com/wshobson/agents
- https://github.com/VoltAgent/awesome-claude-code-subagents

Geeignete Fachagenten werden selektiv für Kordants projektübergreifende Entwicklungsinfrastruktur geprüft und aufbereitet.

**Keine vollständigen Agentensammlungen ungeprüft installieren. Keine konkurrierenden Orchestrierungssysteme schaffen.**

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
