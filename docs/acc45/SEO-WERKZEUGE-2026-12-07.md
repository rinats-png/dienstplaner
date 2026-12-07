# SEO-Werkzeuge: technische Prüfung (07.12.2026)

Statische Sichtung flacher Klone (README, Lizenz, Manifest, Installationsskripte/Hooks, stichprobenartige Suche nach Netzzielen). **Nichts ausgeführt oder installiert**, keine Konten, keine API-Aufrufe.
Das ist kein vollständiges Code-Audit: „keine Telemetrie gefunden“ heißt nur, dass die Stichprobe keine zeigte. Vor jedem Einsatz Version/SHA pinnen und gezielt nachprüfen.
Tokenwerte sind Schätzungen (Dateigröße / 4), nicht gemessen. Phasenkürzel A0–A4: siehe [`WERKZEUG-ROADMAP.md`](WERKZEUG-ROADMAP.md).

| Repository (Commit) | Lizenz | Zweck | Netzziele, Telemetrie, Installation | Kosten | Überschneidung | Tokens (Schätzung) | Empfehlung |
|---|---|---|---|---|---|---|---|
| AgriciDaniel/claude-seo `b209a0976b2b` | MIT | SEO-Audit-Skills und -Agenten | README/PRIVACY: keine Telemetrie; ohne Schlüssel u. a. Common Crawl, Autocomplete, WHOIS. `install.sh` schreibt nach `~/.claude`. Plugin-Hooks vor/nach Dateiwerkzeugen (Read/Write/Edit/Grep/Glob) | Kern frei; Erweiterungen (DataForSEO, Ahrefs, Firecrawl u. a.) kostenpflichtig oder kontogebunden | geo-seo-claude, marketingskills | 40 Skills, zus. ~115k, je ~3k | vormerken (A1): nur einzelne Anleitungen lesen; kein Installer, kein Plugin, keine Hooks |
| coreyhaines31/marketingskills `b985a4d73074` | MIT | Marketing-Skills | Plugin-Manifeste; CLIs unter `tools/` sprechen Drittdienste an (nicht einzeln geprüft); gekennzeichnete Partnerintegrationen | Skills frei; angebundene Dienste teils kostenpflichtig | claude-seo (SEO-Teil) | 53 Skills, zus. ~215k, je ~4k | vormerken (A2/A3): ausgewählte Skills als Lesestoff; Roadmap-Phase 3 |
| zubair-trabzada/geo-seo-claude `989cae01e8eb` | MIT | KI-Sichtbarkeit (GEO) | Installation laut README per `curl … \| bash` nach `~/.claude` mit eigener venv und pip-Abhängigkeiten | frei | claude-seo | 16 Skills, zus. ~55k, je ~3,5k | vormerken (A2): Prüflisten lesen, nicht installieren |
| AminForou/mcp-gsc `fb2330c16f45` | MIT | MCP-Server Search Console | Google-APIs; keine Telemetrie gefunden; Plugin startet ungepinnt `uvx` | Software frei; API-Konditionen nicht geprüft | keine | Werkzeugschemata grob 3–6k | vormerken (A1), nur unter den Bedingungen unten |
| every-app/open-seo `67c22388ece0` | MIT | SEO-Webanwendung (selbst hostbar) | PostHog-Abhängigkeiten, anonymer Heartbeat (`OPENSEO_TELEMETRY_DISABLED`, `DO_NOT_TRACK`); Docker/Cloudflare | DataForSEO-Schlüssel nötig (kostenpflichtig); Hosting-Abo optional | DataForSEO-Server, Search Console | 40 Skill-Dateien, zus. ~80k | verwerfen |
| dataforseo/mcp-server-typescript `e15d289ae228` | Apache-2.0 | MCP-Server für DataForSEO-Daten | Ziele `*.dataforseo.com`; Zugangsdaten per Umgebungsvariable; keine Installationshooks im Manifest | kostenpflichtige API | open-seo, claude-seo-Erweiterung | Skill ~2,5k plus Werkzeugschemata (nicht gemessen) | vormerken (nur nach Kostenfreigabe, A4) |
| TheCraigHewitt/seomachine `120e7b46dc07` | MIT | Content-Produktion mit Claude | Python-Skripte; braucht Search-Console-, DataForSEO- und weitere Schlüssel (u. a. Exa), WordPress-Anbindung | kostenpflichtige APIs für Kernfunktionen | marketingskills | 26 Skills, zus. ~55k | verwerfen |
| RankSpotAI/awesome-seo-agent-skills `4efc0dfd0938` | CC0-1.0 | Linkliste | nur Liste und Hilfsskripte | frei | – | README ~4k | verwerfen (höchstens Nachschlagequelle; Einträge ungeprüft) |
| GoogleChrome/lighthouse `86849fcf957c` | Apache-2.0 | Audit Leistung, SEO, Barrierefreiheit | ruft die geprüfte Seite auf; Fehlerberichte zustimmungspflichtig, mit `--no-enable-error-reporting` festlegen; nutzt Chrome | frei, lokal | unlighthouse, Teile der Skills | 0 dauerhaft; Berichte nur gefiltert lesen | **nutzen** (A0), Version pinnen |
| GoogleChrome/lighthouse-ci `947c5790b8e2` | Apache-2.0 | Lighthouse in CI mit Grenzwerten | Upload-Ziel `temporary-public-storage` ist **öffentlich**: nicht verwenden, nur `filesystem` | frei | lighthouse | 0 dauerhaft | vormerken (A1), nach stabiler Ausgangsmessung |
| harlan-zw/unlighthouse `91166674c4aa` | MIT | Lighthouse über alle Seiten | Puppeteer, kann einen Chrome nachladen | frei, lokal | lighthouse | 0 dauerhaft | vormerken (A1), nur wenn die Einzelläufe nicht reichen |
| lycheeverse/lychee `f10ac2774dac` | MIT oder Apache-2.0 | Linkprüfer (Rust) | ruft die gefundenen Links auf; keine Telemetrie gefunden; Bezug nur als gepinntes Release bzw. Image | frei, lokal | vorhandene Website-Prüfungen | 0 dauerhaft | **nutzen** (A0), Version pinnen |
| umami-software/umami `71b7be542490` | MIT | selbst gehostete Webanalyse | `scripts/telemetry.js` sendet an `api.umami.is` (Abschaltung vor Einsatz nachweisen); Geo-Datenbank wird nachgeladen | Software frei; Betrieb braucht Server und Datenbank | Auswertung von Serverlogs | 0 dauerhaft | vormerken (A4): Tracking nur nach Genehmigung und Datenschutzprüfung; eigene Datenbank wäre neue Betriebskomponente |

Keine der gesichteten Lizenzdateien ist Copyleft oder schränkt kommerzielle Nutzung ein (geprüft: Lizenzdatei im Wurzelverzeichnis, nicht die Lizenzen der Abhängigkeiten).

## mcp-gsc: Scopes, Lesebetrieb, Zugangsdaten

**Scopes** (`gsc_server.py`): Standard `https://www.googleapis.com/auth/webmasters.readonly`. Nur mit `GSC_ALLOW_DESTRUCTIVE=true` wird `…/auth/webmasters` (Schreiben) angefordert. Ein Indexing-API-Scope kommt im Scope-Block nicht vor.

**Rein lesend betreibbar: ja, aber über Berechtigung und Scope, nicht über den Schalter allein.**
- Der Schalter sperrt `add_site`, `delete_site`, `delete_sitemap`. `submit_sitemap` (auch über `manage_sitemaps`) hat in der gesichteten Stelle **keine** Sperre; es scheitert nur am Lese-Scope.
- Ein vorhandenes `token.json` wird mit den darin gespeicherten Scopes geladen. Ein früher mit Schreibrecht erteiltes Token bleibt schreibfähig.
- Vorgabe daher: Dienstkonto, in der Search Console nur als Nutzer mit **eingeschränktem** Recht auf die eine Property; Schalter nicht setzen; `submit_sitemap` und `manage_sitemaps` zusätzlich in den Berechtigungsregeln sperren.

**Zugangsdaten**
- Dienstkonto: `GSC_CREDENTIALS_PATH` mit `GSC_SKIP_OAUTH=true`. Ohne den Pfad sucht der Server auch im Skript- und Arbeitsverzeichnis; schlägt OAuth fehl, fällt er auf das Dienstkonto zurück.
- OAuth: `token.json` (mit Refresh-Token) liegt unverschlüsselt unter `GSC_CONFIG_DIR` bzw. dem Benutzer-Konfigurationsverzeichnis; ein Setzen der Dateirechte wurde nicht gefunden. Ein altes Token neben dem Skript wird automatisch verschoben.
- Schlüsseldatei außerhalb des Repos, Modus 600, nie in `.mcp.json`-Werten im Repo, Chat oder Logs.

**Betrieb**
- Nur Transport `stdio`. Die Modi `sse`/`http` schalten den DNS-Rebinding-Schutz ab; eine Anmeldung wurde dort nicht gefunden.
- Nicht das Plugin installieren: Es startet `uvx mcp-search-console` ohne Version. Falls Einsatz: geprüften Commit bzw. gepinnte Version samt `uv.lock` in isolierter Umgebung, projektlokal.
- Ergebnisse (Suchanfragen, Zahlen) sind vertraulich und gehören nicht ins öffentliche Repository.
