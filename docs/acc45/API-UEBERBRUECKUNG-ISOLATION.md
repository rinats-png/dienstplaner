# Isolation · Prüfstand vom 04.12.2026

Historische Befunde zum Messzeitpunkt. Daraus folgt keine Freigabe.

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

## Sicherheitsbefund

Die Gegenprobe nach der Korrektur belegte, dass die Git-Metadaten nur lesbar waren. Vorher konnten Veränderungen an Hooks oder Git-Konfigurationen über den Arbeitsbereich hinauswirken. Der eigene Schlüssel war im isolierten Prozess lesbar. Das geteilte Netz erlaubte Internetzugriff und den Zugriff auf lokale Dienste. Die Isolation verwendete dieselbe Benutzerkennung. Damit belegte die Prüfung keine vollständige Trennung.
