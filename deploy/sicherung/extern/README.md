# deploy/sicherung/extern — Externe Abholung & Offline-Prüfung (OP-02/03)

Ergänzt die bestehenden VPS-Sicherungsjobs (`sicherung-ausser-haus.sh`, `widerrufbuch-sicherung.sh`, `widerrufbuch-probe.sh`) ohne Änderungen an deren Ablauf. **0,00 € Zusatzkosten**, streng nicht-destruktiv.

## Skript

`extern-abholung-pruefen.sh` (auf Zielhosts mit `chmod 700` installieren):

| Unterbefehl | Zweck |
|---|---|
| `abholen --konfig <ziel.env> [--nur-pruefen]` | Append-only-Pull (`rsync --ignore-existing --exclude='/locks/**'`, kein `--delete`) für das Haupt-`restic-repo` auf einen externen Rechner (z. B. Lenovo). Bewahrt historische Stände (14.12.), prüft SHA-256-Dateinamen passwortlos, erkennt Divergenzen auf dem Server, prüft Höchstalter (`MAX_ALTER_MIN`, Standard `2160` min = 36 h). `--nur-pruefen` prüft Konfiguration/Rechte/Pfade ohne Netz. |
| `repo-pruefen --kind wb\|main --repo <PFAD> [--password-file <0600>] [--fast] [--max-alter-min <N>] [--json-out <DATEI>]` | Lokale, schreibgeschützte Entschlüsselungs- und Restore-Probe (`--no-lock --no-cache`) gegen ein **extern abgeholtes** WB- oder Haupt-Restic-Repository. Entfernt geerbte Cloud-/SSH-/Restic-Umgebungsvariablen, verweigert Remote-URLs, Symlinks und Produktionspfade, räumt das temporäre `0700`-Ziel per `trap` ab und druckt keine Inhalte, HMACs oder Geheimnisse. |
| `hoechststand-pruefen --referenz <DATEI\|ORDNER> --aktuell <DATEI\|ORDNER> [--erlaube-leer] [--json-out <DATEI>]` | Strenge Schema-, Linien- und Monotonieprüfung für `widerrufstand-hoechststand.json` (und bei Verzeichnisangabe zusätzlich `lohnfreigabe-widerruf.json`). Rücksprung, fehlende Datei oder Linien-/Generationswechsel liefern Exit `3`. |

Exit-Codes: `0` OK/PASS · `1` Prüf-/Integritäts-/Divergenz-/Alters-/Schemafehler · `3` Rücksprung · `4` `restic`-Fehler · `75` Sperre aktiv · `78` Aufruf-/Konfigurations-/Sicherheitsfehler.

## Einmalige Betreiber-Schritte (0,00 € Zusatzkosten)

1. **Bestehenden IONOS/Acronis-Plan ergänzen (kein Tarifwechsel):**
   - Pfade ergänzen: `/home/admin/restic-repo/` und `/opt/apps/centric-dienstplanung/zustand/`.
   - Ausschlüsse setzen: `schreibhalt/**`, `sicherung-status/**`, `*.tmp`, `schluessel-epoche.json`.
   - `/home/admin/sicherung/regelregister-anker/` erst vor Aktivierung von `REGELREGISTER_WIRKSAM=true` ergänzen.
   - `zustand/` niemals zusammen mit `data/` zurückspielen (Anti-Resurrection).
2. **Lenovo-Entschlüsselungsprobe (einmalig, lokal, offline):**
   ```bash
   chmod 700 deploy/sicherung/extern/extern-abholung-pruefen.sh
   deploy/sicherung/extern/extern-abholung-pruefen.sh repo-pruefen --kind wb
   ```
   Passwort verdeckt über das Terminal eingeben (nicht in argv/Logs). Optional `--json-out <PFAD>` (Modus `600`).
3. **Optional — unabhängige Lenovo-Abholung für `restic-repo/`:**
   - Eigenen Read-Only-SSH-Schlüssel mit serverseitigem `restrict,command="rrsync -ro /home/admin/restic-repo"` anlegen (getrennt vom WB-Schlüssel).
   - `ziel.env` (`chmod 600`) mit `FERN="benutzer@host:./"` und `MAX_ALTER_MIN=2160` anlegen.
   - Ohne Netz prüfen: `extern-abholung-pruefen.sh abholen --konfig <ziel.env> --nur-pruefen`.
   - Nach erstem Lauf: `extern-abholung-pruefen.sh repo-pruefen --kind main`.
4. **Persistenter Widerruf-Höchststand gegen Referenz prüfen:**
   ```bash
   deploy/sicherung/extern/extern-abholung-pruefen.sh hoechststand-pruefen \
     --referenz <externe-referenz> --aktuell <aktueller-stand>
   ```

## Ehrliche Abgrenzung

- Das Skript liegt bewusst unter `deploy/sicherung/extern/`, bis ein separates Doku-Update in `docs/BETRIEB-SICHERUNG.md` (und ggf. die Aufnahme in `.github/workflows/betrieb-sicherung.yml`) erfolgt (`pruefungen/drift-wiederherstellung.test.js` prüft alle Top-Level-`deploy/sicherung/*.sh` gegen `docs/BETRIEB-SICHERUNG.md`).
- Alle automatisierten Prüfungen (`pruefungen/w32-t2-backup-op02-03.test.js`) laufen ausschließlich lokal gegen synthetische Temporärverzeichnisse und Attrappen — **kein** Live-VPS-Zugriff, **keine** tatsächliche Lenovo-Entschlüsselung oder Acronis-Portaländerung behauptet.
