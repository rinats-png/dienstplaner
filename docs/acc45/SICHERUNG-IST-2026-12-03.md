# Sicherungen – tatsächlicher Ist-Zustand auf dem VPS (03.12.2026, ~12:15 UTC)

Erhoben vom Koordinator, nur lesend per SSH, ohne Werte von Zugangsdaten. Grundlage für S-1, S-2 und S-6 der Betreiberentscheidung `ENTSCHEIDUNG-SICHERUNG-2026-12-03.md`.

| Art | Ort | Ist | Verschlüsselt | Rotation heute | Befund zum 60-Tage-Ziel |
|---|---|---|---|---|---|
| restic außer Haus | `RESTIC_REPOSITORY` (Cron 02:30 UTC, `sicherung-ausser-haus.sh`) | 8 Snapshots, ältester 22.11.2026 | ja (restic) | `forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune` bei jedem Lauf | Die Regel hält bis zu **12 Monate**. Heute ist kein Snapshot älter als 60 Tage, eine neue Regel würde also derzeit **0 Snapshots** entfernen. |
| restic Widerrufbuch | eigenes Repository (`widerrufbuch-sicherung.sh`) | nicht erhoben | ja | `--keep-last 200 --keep-daily 90` | Höchstalter 90 Tage. Das ist zu prüfen: der Zustand muss Restore-fest bleiben (S-4), soll aber nicht länger als nötig liegen. |
| lokale Kopien des Sicherungslaufs | `~/sicherung/lokal/` | 7 Kopien (`LOKAL_BEHALTEN=7`), alle vom 03.12. | **nein** (JSON im Klartext, Verzeichnis 0700) | Anzahl 7, kein Höchstalter | Bei vielen Läufen am Tag sind die 7 schnell ersetzt; an ruhigen Tagen kann es bis 7 Tage dauern. Verschlüsselung fehlt (S-6). |
| Altkopien H8 | `~/sicherungen-h8/` | 3 Kopien (02.11., 02.11., 22.11.), 7,1 MB | **nein** | keine | 31 Tage alt, ohne Rotation. Würde ohne Eingriff das 60-Tage-Ziel überschreiten. |
| Rückwegkopien vor Deployments | `/opt/apps/centric-dienstplanung/*.vor-*` | 22× `data.vor-`, 22× `zustand.vor-`, 28× `.env.vor-` (ab 29.11.), 22× `compose.override.yml.vor-`, dazu `data.vor-rc-20261011…` (Daten vom 14.09.) und 3× `compose.yml.vor-*` | **nein** (Dateirechte 0600/0700) | **keine** | `data.vor-rc` ist rund 80 Tage alt und über dem Ziel. `.env.vor-*` und `zustand.vor-*` enthalten Geheimnisse bzw. die Schlüsselepoche. Es fehlt eine Regel, z. B. die letzten 2–3 Rückwege, höchstens 14 Tage. |
| In-App-Sicherungen | `data/centric-takt`, `data/centric-spur` (in der Ablage, also auch in restic) | 23 Dateien, alle vom 03.12. | wie die Ablage | anwendungsseitig | Sie sind in restic **verschachtelt**. Gesamthöchstalter = In-App-Höchstalter + restic-Höchstalter (S-1). |
| Acronis (IONOS) | Agent auf dem VPS aktiv (`aakore`, `acronis_mms`) | Plan und Aufbewahrung sind auf dem VPS nicht sichtbar; die Probe G6 vom 22.11. liegt vor | laut IONOS | im IONOS-Kundenbereich | **Der Betreiber muss Plan und Aufbewahrung im IONOS-Kundenbereich nachsehen.** Bis dahin ist der Wert unbekannt, und es gibt keine Zusage. |
| Bauverzeichnisse | `~/build/` (3,1 GB) | Quellarchive und Bauordner | – | keine | Nur Code, keine Ablagedaten. Speicherplatz aufräumen; kein Datenschutzthema. |
| Wiederherstellungsprobe | `~/sicherung/probe/` | leer (die Probe räumt selbst auf) | – | monatlich am 3. um 04:15 UTC | in Ordnung |

Datenschutzlauf: `CENTRIC_DATENSCHUTZLAUF` steht in der produktiven `.env` nicht (geprüft 03.12. per `grep`). Es gilt also die Vorgabe, nicht „an“: Es gibt keine automatische Fristlöschung und keine Wiederanwendung von Löschungen nach einem Restore.

## Löschvorschau (Stand heute, nichts ausgeführt)

- restic außer Haus: Mit einer Regel „täglich 14 Tage, wöchentlich bis 60 Tage“ würde heute **kein** Snapshot entfernt; 8 Punkte bleiben. Erst wenn die Regel dauerhaft gilt, fällt der 22.11. nach dem 21.01.2027 weg.
- Altbestände, die das Ziel überschreiten oder bald überschreiten (Entfernung erst nach Freigabe und erst nach geprüftem verschlüsseltem Ersatz):
  - `data.vor-rc-20261011T005932Z` (+ `.sha256`, `dateiliste`, `inspect`)
  - `~/sicherungen-h8/` (3 Kopien)
  - ältere `*.vor-*` außerhalb der künftigen Rückwegregel (heute 21 von 22 Sätzen, wenn nur der jüngste Rückweg bleibt)
- Nachgewiesene Wiederherstellbarkeit: monatliche Probe (zuletzt 03.12. 04:15 UTC, `probe-status.json`); dazu die Restore-Proben vor jedem Deploy des heutigen Tages.

Die konkrete Freigabevorlage folgt, sobald W5 Skripte und Verschlüsselung geliefert und geprüft hat.
