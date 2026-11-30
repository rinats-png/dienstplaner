# REL-2 — Testplan nach der Übernahme

Vor der Übernahme läuft nur der Strukturtest (`pruefungen/workflow-patch-rel2.test.js`, ohne Netz). Die Läufe unten setzen voraus, dass
der Patch mit einem Release-Schnitt auf `main` liegt. Jeder Lauf ist ein `workflow_dispatch`; ob Claude ihn startet, regelt die
Betreiberentscheidung zu Modell B (E-5). Ohne diese Entscheidung startet der Betreiber.

| Nr | Lauf | Erwartung | Was Claude danach lesend prüft |
|---|---|---|---|
| RT-1 (T-2) | `gh workflow run deploy.yml --ref <nicht-main> -f bauen=true -f ausliefern=false` | Job `bild` **übersprungen**, kein neues Paket in GHCR | `gh run view <id> --json jobs` (Ergebnis `skipped`), Paketliste unverändert |
| RT-2 | `--ref main -f bauen=true -f ausliefern=false` | `bild` grün; Zusammenfassung enthält `digest`, `commit` = `main`-Kopf; kein Tag `latest` neu geschrieben | Digest aus der Zusammenfassung; `docker buildx imagetools inspect` zeigt Provenienz und SBOM, Label `revision` = Commit |
| RT-3 (T-3) | `--ref main -f bauen=false -f ausliefern=true -f trocken=true -f digest=<anderer als freigegeben> …` | `release-gate` **rot** im Schritt „Eingaben gleich der Freigabedatei“; `vps` startet nicht; **Betreiber gibt die Umgebung nicht frei** | Log des Gate-Jobs, `vps` = `skipped` |
| RT-4 | wie RT-3 mit `release_id=../x` oder `kandidat=abc` | `release-gate` rot im Formatschritt | Log |
| RT-5 | Normallauf: `--ref main -f bauen=false -f ausliefern=true -f trocken=true -f digest=<freigegeben> -f bei_fehler=r0 -f kandidat=<M> -f basis=<voriger Release> -f release_id=<id>` | `release-gate` grün (Endprüfung Exit 0), Artefakt `release-pruefung` mit `gesamt: GO`; `vps` wartet auf die Umgebungsfreigabe | Artefakt herunterladen (`gh run download -n release-pruefung`), mit der lokalen Vorabsicht vergleichen (Plan P-3) |

Ein roter Lauf ist ein Befund, kein Grund, den Workflow oder das Werkzeug anzupassen, bevor die Ursache geklärt ist.
