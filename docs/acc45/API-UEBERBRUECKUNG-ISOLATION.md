# API-Überbrückungsbetrieb: Isolation (Betreiberentscheidung 04.12.2026 15:00 Nr. 12)

Stand 04.12.2026 abends. Keine Modellaufrufe, kein Schlüssel hinterlegt, keine Aktivierung. Werkzeuge liegen außerhalb des Repos
unter `~/.local/bin/` (`centric-api`, `centric-api-zelle`, `centric-api-zellhelfer`) und `~/.config/centric-api/` (Rechte 600/700).

## Prinzip
Jeder `claude -p --bare`-Aufruf des API-Workers läuft in einer **bubblewrap-Zelle** (`bwrap`, unprivilegierte Namensräume, kein `sudo`).
Statt einer Sperrliste gilt eine **Erlaubnisliste**: In der Zelle existiert nur, was ausdrücklich eingehängt ist.

| In der Zelle sichtbar | Art |
|---|---|
| `/usr` (+ `/bin`, `/lib`), CA-Zertifikate, `resolv.conf`, `hosts`, `passwd`/`group`, Zeitzone | nur lesend |
| Node 22 (`/opt/node`), Claude-CLI (`/opt/claude`) | nur lesend |
| eigenständiger API-Klon `~/development/projects/dienstplaner-api` als `/arbeit` | Arbeitsdateien lesend/schreibend, **`.git` nur lesend** |
| `node_modules` des Hauptrepos | nur lesend |
| API-Schlüssel, Zellen-Einstellungen, Schlüsselhelfer unter `/schluessel` | nur lesend |
| `HOME=/home/api`, `/tmp`, `/run` | leere tmpfs, nach dem Lauf weg |

Umgebung geleert (`--clearenv`), eigene PID-/IPC-/UTS-/Benutzer-Namensräume (`--unshare-all`), Netz geteilt (für die API nötig),
`--die-with-parent`, `--new-session`. Der API-Klon ist ein **eigenständiger Klon** (kein Worktree, dessen `.git` ins Hauptrepo zeigen würde);
sein Remote ist das lokale Hauptrepo, das in der Zelle nicht existiert. Ergebnisse holt der Koordinator nach Prüfung per `git fetch` aus dem Klon.

## Geprüfte Gegenproben (in der Zelle ausgeführt, 04.12.2026 ca. 17:20)
| Probe | Ergebnis |
|---|---|
| `~/.ssh` des echten Benutzers | nicht vorhanden |
| `SSH_AUTH_SOCK`, `/run/user/1000` (Agent-Sockets) | nicht vorhanden |
| `~/.config/gh`, `gh auth status` | nicht vorhanden bzw. nicht angemeldet |
| `~/.claude`, `~/.claude.json` (Zugangsdaten der normalen Sitzung) | nicht vorhanden |
| globale `.gitconfig` mit gh-Credential-Helper | nicht vorhanden |
| `~/.docker` | nicht vorhanden |
| Hauptrepo (`.git`, `.env`, `data/`), andere Projekte unter `~/development` | nicht vorhanden |
| Windows-Laufwerk `/mnt/c` | nicht vorhanden |
| `ssh admin@<VPS>` | Verbindung entsteht, Anmeldung scheitert (kein Schlüssel) |
| `git push` nach GitHub | scheitert (keine Zugangsdaten) |
| Prozesse außerhalb der Zelle | nicht sichtbar |
| Schreiben außerhalb `/arbeit` (z. B. `/usr`) | verweigert |
| Erlaubt: `/arbeit`, Node 22.23.5, Claude-CLI 2.1.335, `git log` im Klon, TLS zu `api.anthropic.com` | funktioniert |

## Opus-Review (04.12.2026 ca. 17:35) und Korrektur
- **High, behoben:** `.git` des Klons war in der Zelle beschreibbar. Ein Auftrag hätte Hooks, `core.fsmonitor`, `core.pager`, `diff.external` oder
  `filter.*` setzen können, die später **außerhalb** der Zelle (mit vollem HOME) laufen, sobald der Koordinator im Klon `git status/diff` ausführt
  oder `centric-api start` auscheckt. Korrektur: `.git` wird in der Zelle nur lesend eingehängt (Gegenprobe: Hook, Config und `.git` insgesamt
  nicht schreibbar; Arbeitsdateien schreibbar). Auf dem Host laufen Git-Befehle im Klon nur mit `-c core.hooksPath=/dev/null -c core.fsmonitor=false`,
  Ergebnisse holt `centric-api ergebnis` als Diff (`--no-ext-diff --no-textconv`). Der Worker committet nicht; der Koordinator übernimmt den Diff nach Prüfung.
- **Medium, Restrisiko:** Der eigene API-Schlüssel ist in der Zelle mit anderen Werkzeugen als `cat` lesbar und könnte über das offene Netz abfließen.
  Gegenmittel nur Budgetgrenzen und das Workspace-Limit in der Console. Empfehlung an den Betreiber: Workspace-Limit unter 200 USD setzen.
- **Info:** Mit geteiltem Netz ist auch `localhost` des Lenovo erreichbar; heute lauscht dort nur DNS.
- Sonst bestätigt: leere Umgebung, leeres `/home` und `/run`, `/etc` nur Teilmenge, eigener PID-Namensraum, keine Capabilities, NoNewPrivs,
  kein `.env`/`data`/`zustand` im Klon, keine nach außen zeigenden Symlinks.

## Restrisiken (offen benannt)
- **Netz ist offen.** Die Zelle erreicht das Internet, auch die öffentlichen Ports des VPS. Ohne Schlüssel bzw. Zugangsdaten ist dort keine Anmeldung möglich.
  Eine Netzfilterung auf `api.anthropic.com` bräuchte Root-Rechte bzw. einen Proxy; nicht umgesetzt (keine neue Architektur).
- **Der eigene API-Schlüssel ist in der Zelle lesbar** (der Schlüsselhelfer braucht ihn). Zugelassen nach Nr. 12 („eigener Entwicklungs-API-Zugang“).
  Schutz: Ablehnungsregeln in den Zellen-Einstellungen, Budgetgrenzen (je Auftrag, 190 USD gesamt) und das Workspace-Limit in der Console.
- Gleiche Benutzerkennung wie die normale Sitzung; die Trennung beruht auf Namensräumen, nicht auf einem zweiten Unix-Benutzer (dafür wäre `sudo` nötig).
- Keine Produktionsdeployments: In der Zelle gibt es weder SSH-Schlüssel noch Docker noch Compose-Dateien des VPS.

## Werkzeuge in der Zelle (Nr. 13)
`--bare` lädt keine Plugins, Hooks oder MCP-Server: Serena und Context Mode stehen im API-Betrieb nicht zur Verfügung.
RTK, Repomix und Graphify liegen im Hauptrepo unter `.werkzeuge/` und sind in der Zelle derzeit **nicht** eingehängt. Sie ließen sich nur lesend
einhängen (eigenständige Programme ohne Zugangsdaten); das unterbleibt bis zu einem konkreten Bedarf.
