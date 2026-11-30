# REL-2 — Rückbau

**Vor der Übernahme:** Ordner `docs/acc45/workflow-patches/rel-2/` und `pruefungen/workflow-patch-rel2.test.js` löschen und den Test aus
`pruefung:staging-o2` in `package.json` nehmen. Keine Workflow-Datei ist betroffen.

**Nach der Übernahme, vor einem Release mit dem Patch:** Revert-PR des Übernahme-PR gegen `integration/release-v4` (nur
`.github/workflows/deploy.yml`). Der Strukturtest erkennt dann wieder den Zustand „nicht übernommen“.

**Nach einem Release mit dem Patch:** Revert-PR gegen `integration/release-v4`, der mit dem nächsten Schnitt nach `main` kommt. Bis dahin
gilt auf `main` die gepatchte Datei; ein Lauf ohne `release-gate`-GO liefert nichts aus (fail-closed). Das heutige Verfahren
(Betreiber startet Bau und Auslieferung von Hand, `RELEASE-PROZESS.md` §3, §4) bleibt in jedem Fall möglich: der Patch fügt nur Sperren hinzu.

**Folge-PR nach erfolgreicher Übernahme (Claude, Pflicht):** Test auf die Workflow-Datei selbst umstellen, `deploy.patch` und
`deploy.gepatcht.yml.txt` entfernen (wie GATE-EW3 und RST-5).
