# deploy/sicherung — Sicherung außer Haus (WP-04)

| Datei | Zweck |
|---|---|
| `sicherung-ausser-haus.sh` | täglich: sichern → prüfen → restic backup → forget 7/4/12 (oder Höchstalter, `RESTIC_AUFBEWAHRUNG`, S-2) → check 5 % → lokale Kopie verschlüsseln (`LOKAL_VERSCHLUESSELN`, S-6) → Status → Ping |
| `wiederherstellung-probe.sh` | monatlich: restore → prüfen → wiederherstellen → Manifest-Abgleich → Probe-Container ohne Netz (eigenes, leeres Zustandsverzeichnis) → Status → Ping |
| `widerrufbuch-sicherung.sh` | stündlich (BE-3): Widerrufbücher kopieren → Siegel + Rücksprung prüfen → restic backup (Tag `widerrufbuch`) → forget 200/90 Tage → check, Liste, Rückholung → Status → Ping; eigene Konfiguration `widerrufbuch.env.beispiel` |
| `widerrufbuch-probe.sh` | monatlich (BE-3): Trennung von der Ablage (W63) → `check --read-data` → neuesten und ältesten Snapshot zurückholen → Prüfsummen → laufendes Buch enthält alles aus dem neuesten → Rollback-Gegenprobe (älterer Stand muss als Rücksprung erkannt werden) → Status → Ping; nur lesend, Sperre des Jobs |
| `widerrufbuch-init.sh` | W63, einmalig (Koordinator): eigenes restic-Repository der Widerrufbücher anlegen → `cat config` → `check`; nie bei gleichem Repository/Passwort wie die Ablage oder gleich K, nie ohne vergleichbare Ablage-Konfiguration (78), nie ein zweites init; Kontrollzeilen `KONTROLLE …` |
| `geheimnis-anlegen.sh` | W63, nur der Betreiber im Terminal (nicht mit sudo): K bzw. W verdeckt (`read -rs`) anlegen, Modus 600, keine Zwischendatei, nie überschreiben; `gegenprobe K\|W`, `pruefen` (Modus, Länge, Trennung — nie ein Wert) |
| `gemeinsam.sh` | Konfiguration lesen/prüfen, Sperre, Ping, Container-Aufruf |
| `restic-loeschvorschau.sh` | S-2: was eine Aufbewahrungsregel entfernen würde — nur `forget --dry-run`, nie `--prune`; Zahlen für die Freigabe |
| `kopien-verschluesseln.sh` | S-6: lokale Kopien und Rückwegkopien mit gpg (AES256) verschlüsseln, prüfen, entschlüsseln, rotieren (Vorschau) |
| `hilfen/abgleich.mjs`, `hilfen/bestaende-zaehlen.mjs` | laufen im Produktionsbild (Abgleich, Bestände zählen) |
| `env.beispiel`, `crontab.beispiel` | Vorlagen |
| `s3-policy-ablage.json.beispiel`, `s3-policy-widerrufbuch.json.beispiel`, `s3-lifecycle.json.beispiel` | Vorlagen IONOS Object Storage (nur Platzhalter): je Bucket ein eigener Host-Nutzer; Löschmarker ja, Versionen und Schutz ändern nie; Aufräumen nur per Lifecycle des Betreibers ([EINRICHTUNGSKETTE-IONOS.md](../../docs/acc45/EINRICHTUNGSKETTE-IONOS.md)) |
| `extern/extern-abholung-pruefen.sh` | OP-02/03 (0,00 €, lesend): Append-only-Abholung der Haupt-Restic-Historie, lokale Offline-Entschlüsselungsprobe (`wb`/`main`, `--no-lock --no-cache`) und Monotonie-/Linienprüfung für `widerrufstand-hoechststand.json` ([extern/README.md](extern/README.md)) |
| `ci/` | nur CI-Nachweis (`.github/workflows/betrieb-sicherung.yml`) |

Einrichtung, Schlüsselverwahrung, Ernstfall und Grenzen: [docs/BETRIEB-SICHERUNG.md](../../docs/BETRIEB-SICHERUNG.md).
