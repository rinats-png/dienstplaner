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
