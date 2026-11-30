# REL-2 — Rückbau

**Vor der Übernahme:** Ordner `docs/acc45/workflow-patches/rel-2/` und `pruefungen/workflow-patch-rel2.test.js` löschen und den Test aus
`pruefung:staging-o2` in `package.json` nehmen. Keine Workflow-Datei ist betroffen.

**Nach der Übernahme, vor einem Release mit dem Patch:** Revert-PR des Übernahme-PR gegen `integration/release-v4` (nur
`.github/workflows/deploy.yml`). Der Strukturtest erkennt dann wieder den Zustand „nicht übernommen“.

**Nach einem Release mit dem Patch:** Revert-PR gegen `integration/release-v4`, der mit dem nächsten Schnitt nach `main` kommt. Bis dahin
gilt auf `main` die gepatchte Datei.

**Was sich nach der Übernahme ändert (auch für den Betreiber):** Eine Auslieferung über den Workflow „Auslieferung“ (Job `vps`) geht
dann **nur noch mit GO von `release-gate`**: Freigabedatei in HEAD, passende Eingaben (`kandidat`, `basis`, `release_id`, `digest`,
`bei_fehler`) und Endprüfung Exit 0 – auch wenn der Betreiber den Lauf selbst startet. Bildbau geht nur noch von `main`. Hinzu kommen
Provenienz und SBOM am Bild sowie Digest/Commit in der Job-Zusammenfassung; das Tag `latest` wird nicht mehr geschrieben. Der Weg
„`deploy.sh` von Hand auf dem Server“ (`RELEASE-PROZESS.md` §3, erster Wechsel) ist vom Patch nicht berührt.

**Folge-PR nach erfolgreicher Übernahme (Claude, Pflicht):** Test auf die Workflow-Datei selbst umstellen, `deploy.patch` und
`deploy.gepatcht.yml.txt` entfernen (wie GATE-EW3 und RST-5).
