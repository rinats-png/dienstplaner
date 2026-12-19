# Betreiberentscheidungen vom 07.12.2026

Ergänzt `ENTSCHEIDUNG-BETREIBER-2026-12-06.md`; die „kontrollierte Pause bis E-8“ (dort Arbeitsreihenfolge Nr. 1) ist **aufgehoben**.

## Entwicklungsbetrieb
- Regulärer Betrieb ab sofort; kein Warten auf E-8 oder den Wochenreset. Feste Verbrauchsdrosselungen (rund 10 %) sind aufgehoben, die adaptive Steuerung bleibt.
- Parallelität: genehmigte Grenze unverändert (höchstens 2 Worker bzw. Reviewer); Zahl dynamisch nach Aufgabenlage, Produktivität und Kontingent.
- Sonnet regulär, Opus für anspruchsvolle und sicherheitskritische Reviews. RTK, Graphify, Repomix, Serena, Context Mode gezielt; Graphify vor Wirkungsanalysen aktualisieren.
- Alle von E-8 unabhängigen Arbeiten fortführen.

## Ressourcenpriorität
1. Abonnementkontingent. 2. Vorhandenes Zusatzguthaben 100 USD (Extra Usage). 3. API-Guthaben unter den vereinbarten Sicherheits- und Budgetbedingungen.
Keine Käufe, keine automatische Aufladung, keine Ausgaben über vorhandene Guthaben hinaus.

Prüfstand 07.12.: Lokaler Merker `hasExtraUsageEnabled = true`, kein Sperrgrund. **Nicht prüfbar von hier:** Höhe des Guthabens (Betreiberangabe 100 USD), Ausgabenlimit, Stand der automatischen Aufladung.

## Weiter gültig
- E-8 heute über Termius, Zeitpunkt folgt; nie ohne den Betreiber. W204, Variante C, Aktivierungen, Produktion, Löschwirkung bleiben gesperrt.
- N-13 zurückgestellt. Chrome DevTools, Context7, Playwright als CLI erst nach dem Reset; Cloudflare Code Mode bis zur isolierten Prüfung zurückgestellt.
- Berichtspause bis Di 08.12. 13:00 MEZ.

## Ergänzung: Cloudflare Code Mode (Prüfung vorgezogen)
- Isolierte Prüfung von `@cloudflare/codemode` jetzt zulässig (`github.com/cloudflare/agents`, `developers.cloudflare.com/agents/tools/codemode/`). Ersetzt „zurückgestellt bis zur isolierten Prüfung“.
- Prüfpunkte: Claude Code unter WSL2; lokal ohne kostenpflichtige Cloud; Kontextersparnis durch dynamische Werkzeugerkennung; Bündelung mehrstufiger Aufrufe; Zusammenspiel mit Context Mode, Serena, RTK, Graphify, Repomix; Überschneidung mit Claude Code; Sicherheit der Codeausführung und Einhaltung der Werkzeugberechtigungen; tatsächliche Einsparung an Tokens, Aufrufen, Kontingent. Vergleich an repräsentativen Entwicklungsaufgaben.
- Grenzen: keine Migration, keine IONOS-Änderung, keine Produktionszugänge, keine kostenpflichtigen Dienste, keine globale oder produktive Aktivierung ohne Nachweis. Bei erheblichem Nutzen projektbezogene Integration **vorbereiten**. Die reguläre Entwicklung hat Vorrang.
- Auflagen der Durchführung (Koordinator): eigenes Verzeichnis außerhalb des Repos, keine Projektabhängigkeit; nur Attrappen oder lesende Werkzeuge, keine echten Zugangsdaten; gesperrte Werkzeuge (u. a. `ctx_execute`, `ctx_batch`, `serena_repl`) werden auch nicht mittelbar über Code Mode erreichbar gemacht.
- Reihenfolge: als W220 auf den ersten frei werdenden Platz nach dem Review von W218/W219.

## Ergänzung 2: Entwicklungsumgebung, Lastmessung, Backlog
- Bei sinnvoller freier Kapazität vorziehen: Cloudflare Code Mode, TokenEconomizer, Chrome DevTools CLI, Context7 CLI, Playwright CLI (ersetzt „erst nach dem Reset“). Sicherheits- und Integrationsbedingungen unverändert; keine unkontrollierte Aktivierung, keine redundanten Werkzeuge, keine kostenpflichtigen Dienste.
- WP-48.9 lokal unter kontrollierten Bedingungen durchführen. Backlog bereinigen und unabhängige Pakete suchen. Laufende Worker nicht unterbrechen.
- Reihenfolge (Koordinator): Opus-Reviews W218/W219 → WP-48.9 bei ruhigem Rechner, daneben nur lesende Arbeit (Backlog-Abgleich) → W220 Code Mode → übrige Werkzeugprüfungen.

## Befund Graphify (07.12.)
Die Aktualisierung im vorhandenen Ausgabeordner ergab 4 377 Knoten aus nur 147 Dateien (Manifest: 308). Ein frischer Bau desselben Stands ergibt 6 341 Knoten aus 310 Dateien. Zum Vergleich: Stand 03.12. (`717c5f9d`) frisch 5 511 Knoten aus 269 Dateien. Ursache liegt also in der inkrementellen Aktualisierung, nicht im Erfassungsumfang oder in Ausschlussregeln; der genaue Fehler im Werkzeug wurde nicht untersucht. Regel: immer frisch bauen.

## Ergänzung 3: TokenEconomizer, Graphify, Kontingent, Worker, E-8
- TokenEconomizer = `https://github.com/microsoft/TokenEconomizer`; nach Code Mode prüfen: Kompatibilität, Sicherheit, Einsparung, Wechselwirkung mit Graphify, Code Mode, CLAUDE.md, Skills, Hooks, MCP, Opus-/Sonnet-Teilung. Pflichtwerkzeuge, Sicherheitsprüfungen und unabhängige Reviews dürfen weder entfallen noch umgangen werden.
- Vor jeder Optimierung Baseline; danach Token, Kosten, Dauer, Erfolgsquote, Ergebnisqualität. Optimierungen einzeln einführen.
- Graphify: vollständiger Neubau mit Plausibilitätsprüfung (umgesetzt: `werkzeug/graph-neu.sh`).
- Kontingent: veraltete, stagnierende oder nicht prüfbare Werte lösen keine Drosselung oder Pause aus (umgesetzt in `~/.local/bin/centric-kontingent`, Vorfassung `.vor-20261207`; Fälle „veraltet“ und „stagniert“ geprüft).
- E-8 vorbereiten (Fenster 05:30–06:30 MEZ); bis dahin unabhängige Arbeit autonom. Grenzen unverändert; reversible technische Entscheidungen trifft der Koordinator.

---

# Betreiberentscheidungen 07.12.2026 (Nachmittag; Niederschrift, wird ins Repository übernommen)

## E-DEPLOY-2
- Stufe A genehmigt.
- Stufe B vorerst nicht genehmigt, ausdrücklich als spätere Ausbaustufe vorgesehen.
- Stufe C mit kryptografisch abgesicherten Sammelfreigaben, möglichst geringe persönliche Abhängigkeit. Eine Sammelfreigabe nennt konkrete, bereits geprüfte Artefakte bzw. unveränderliche Digests; keine Freigabe unbekannter künftiger Änderungen.
- Autonom: Entwicklung, Reviews, Tests, Integration, Staging, Release-Vorbereitung, Auslieferung freigegebener Artefakte, Produktionsabnahme, Überwachung, Rollback.
- Langfristig prüfen, ob zusätzliche technische Isolation begrenzte Änderungskategorien automatisch freigabefähig macht. Dateipfade oder KI-Reviewer allein genügen nicht.

## E-DEPLOY-3
Hardwaregestützt mit Haupt- und Ersatzschlüssel grundsätzlich bevorzugt. Erst konkrete Empfehlung. Nichts kaufen, nichts produktiv umstellen.

## Prioritäten
1. W225 nacharbeiten, unabhängig prüfen, priorisiert ausliefern (wartet nicht auf E-DEPLOY-1). 2. Gefährliche Betriebslisten-Änderungen bis dahin technisch und reversibel unterbinden (prüfen). 3. W224 abschließen. 4. Alarmierung über Resend und externe Überwachung. 5. W226-Nacharbeit. 6. E-DEPLOY-1. 7. Autonome Modulprüfung. 8. Eine gemeinsame Betreibersitzung vorbereiten.

Berechtigungstrennung umfasst alle direkten und indirekten Wege: GitHub-Admin, Token, SSH, Docker, sudo, Windows, CI-Workflows. Die gestörte Befehlsprüfung wird nicht umgangen. E-8 bleibt offen. Berichte unterscheiden **autonome Ausführung eines freigegebenen Deployments** von **autonomer Freigabe neuen Programmcodes**.

## Ausnahme geschützte Pfade für W227 (07.12.)
Die Integration von `w227/alarmierung` (068b1d43 bzw. nachgeprüfter Folgestand) ist ausdrücklich genehmigt. Ausnahme nur für dieses Paket und die dafür nötigen Änderungen unter `deploy/`; keine allgemeine Freigabe. Vorher: verbindliche Validierung von Alarmschwelle und Beobachtungsfenster mit Tests, kurze unabhängige Nachprüfung. Keine produktive Installation, kein Alarmversand, keine Änderung am E-8-Bündel. W225 behält höchste Sicherheitspriorität; W226 nach unabhängigem Review, Volllauf und Erprobung mit echtem Docker.

## 07.12. vormittags: Ausnahme geschützter Pfad auf W233 erweitert
Wortlaut: „Die Ausnahme für den geschützten Pfad deploy/ wird ausdrücklich auf w233/alarm-nachbesserung, Stand 3e6b7358, erweitert.“ „Die Genehmigung gilt ausschließlich für W227 einschließlich dieser geprüften Nachbesserung. Keine allgemeine Freigabe geschützter Pfade und keine produktive Installation.“
Weitere Vorgaben: W225 höchste Priorität; KIPP-4 beheben ohne Abschwächung der Mandantentrennung und ohne Einschränkung berechtigter Betreiberfunktionen; dann unabhängiges Review und Volllauf auf dem exakten Hotfix-Stand. W223, W228, W231 nach bestehenden Regeln integrieren. W226 mit echtem Docker prüfen (Integration geschützter Pfade gesondert freigabepflichtig). Kontingentfolge Abo → Zusatzguthaben → genehmigte API in den vereinbarten Grenzen; nahende Erschöpfung allein ist kein Grund für Stillstand.
