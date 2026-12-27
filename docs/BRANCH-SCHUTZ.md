# Branch-Schutz

Die aktiven GitHub-Regeln des jeweiligen Zielzweigs bestimmen die Merge-Bedingungen. Änderungen an Berechtigungen oder Schutzregeln erfordern eine gesonderte Freigabe. Ein fehlgeschlagener Sicherheitscheck bleibt ein Befund.

## Schutz für main

Änderungen laufen über Pull Requests. GitHub prüft den aktuellen Stand, die erforderlichen Freigaben einschließlich Code-Owner-Review und die Genehmigung des letzten Pushs durch eine andere Person. Veraltete Freigaben zählen nicht. Force-Push und Löschen des Zweigs sind gesperrt.

## Pflichtprüfungen für main

| Check | Workflow | Datei |
|---|---|---|
| `pruefen-a` | Prüfung | `.github/workflows/pruefung.yml` |
| `pruefen-b` | Prüfung | `.github/workflows/pruefung.yml` |
| `pruefen-c` | Prüfung | `.github/workflows/pruefung.yml` |
| `browser-abnahme` | Prüfung | `.github/workflows/pruefung.yml` |
| `abhaengigkeiten` | Sicherheit | `.github/workflows/sicherheit.yml` |
| `geheimnisse` | Sicherheit | `.github/workflows/sicherheit.yml` |
| `interne-pruefung` | Sicherheit | `.github/workflows/sicherheit.yml` |
| `muster` | Sicherheit | `.github/workflows/sicherheit.yml` |
| `bild-scan` | Lieferkette | `.github/workflows/lieferkette.yml` |
| `caddy-vorlage` | Lieferkette | `.github/workflows/lieferkette.yml` |
| `shellcheck` | Betrieb: Deploy-Skripte | `.github/workflows/betrieb-deploy.yml` |
| `compose` | Betrieb: Deploy-Skripte | `.github/workflows/betrieb-deploy.yml` |
| `skripte` | Betrieb: Deploy-Skripte | `.github/workflows/betrieb-deploy.yml` |

Zusätzlich gelten alle für die Änderung einschlägigen Prüfungen, darunter die Barrierefreiheitsprüfung `wcag-matrix` und die pfadabhängige Sicherungsprüfung. Ein erfolgreicher Pull Request erteilt keine Betriebs- oder Auslieferungsfreigabe.
