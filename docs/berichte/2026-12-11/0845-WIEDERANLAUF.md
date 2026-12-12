# Wiederanlaufbericht 11.12.2026 08:45 („CENTRIC WAKE UP“, `claude --continue`)

## Befund
- Repository sauber, `acc45/steuerung-archiv` = `aad7b042` (Morgenbericht), im Einklang mit `origin`. Kein `index.lock`, keine hängenden `vitest`-/`node server`-Prozesse, keine weiteren Agenten (`ListAgents`).
- Produktion unverändert `centric-dp:b698166b`, Rückweg `centric-dp:f0d1e9c5`. Nichts ausgeliefert.
- Betreiberentscheidung: neueste Fassung `ENTSCHEIDUNG-BETREIBER-2026-12-09.md` (Fertigstellungsmodus). Keine neuere Betreiberantwort zu a1/a2, c, e.
- API-Modus `abo`, keine Überbrückung aktiv. Wochenverbrauch 22,0 %, Reset Di 15.12. 13:00 (rund 100 h). Telemetrie stagniert, daher nur eingeschränkt belastbar.

## Gesichert
- Worktree `dienstplaner-s2` (`s2/status-1011`): uncommittete Paketlisten-Nachführung (sechs Dateien, Stand 08:28). Als WIP-Commit `93d592a7` gesichert, **unvollständig und ungeprüft**, nicht in `acc45` integriert.
- `dienstplaner-fix1-review` und `dienstplaner-p3` (detached HEAD): je eine untracked Prüfsonde, bewusst unverändert gelassen.

## Zeitaufträge
- `CronList` war leer (sitzungsgebunden, mit der alten Sitzung verloren). Neu angelegt: 13:00, 19:00 und 07:00 (je ein Auftrag). Der Planer versetzt sie bis zu 30 Minuten (nächste Läufe 13:33, 19:33, 12.12. 07:33).

## Erkenntnis zum Neustartweg
Test in minimaler cron-Umgebung (`env -i`, `PATH=/usr/bin:/bin`): `claude` wird über den Namen **nicht** gefunden; der absolute Pfad `~/.local/bin/claude` läuft (Version 2.1.345). Ein späterer cron-/Watchdog-Eintrag muss den absoluten Pfad verwenden. Aktiviert ist nichts (Freigabe offen).

## Nächste Schritte
Paketliste in `s2` prüfen und integrieren (Nettobilanz), sonst warten auf Betreiberangaben a1/a2, c, e und SSH-Agent.
