# D-23 / BE-05 — Wartungsplan Option A (Runbook)

> **Status:** Vorbereitung im Repository (`M22-SPLIT-D23-DEPLOYSH` & `E22-D23-OPTION-A`). **Keine** Produktivänderung vor einmaliger Betreiberfreigabe (`BE-05`). Alle Pfade, Hosts und Kennungen sind Platzhalter; keine Geheimnisse einchecken.
> **Zeitfenster-Regel:** 24/7/365 zulässig (Betreiberbeschluss 01.01.2027 § 3); Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen (`flock`/laufende `restic`-/`acronis`-/`OP-05`-Vorgänge), keine pauschale Uhrzeitsperre.

## 1. `P0-E1`-Wirkungsanalyse (`CENTRIC_SCHICHTMODELL_WIRKUNG`)

Grundlagen im Code: `server/lib/schalter.mjs:444,461-495`, `server/lib/schichtmodell-sperre.mjs`, `server/lib/schichtmodell-wirkung.mjs`, `server/funktionen/einrichten.mjs`, `docs/betrieb/P4-BETRIEBSMASSNAHMEN-2026-12-19.md`.

1. **Tatsächlich wirksamer Wert:** In der produktiven `<ENV_DATEI>` stehen historisch zwei Zeilen (zuerst `false`, dann `true`). Docker Compose übernimmt den letzten Wert (`true`). Entscheidend ist `server/lib/schalter.mjs:444`:
   ```js
   export const schichtmodellWirkungAn = () => process.env.CENTRIC_SCHICHTMODELL_WIRKUNG !== "aus";
   ```
   Selbst `=false` wäre daher **unwirksam** — nur exakt `=aus` schaltet den Schalter ab.
   In der **Planrechnung** wirken Schichtmodelle jedoch **dreifach fail-closed**: ohne gültiges `CENTRIC_SCHICHTMODELL_WIRKUNG_AB` (Monatserster `>= 2027-01-01`) **und** betriebsbezogene Freigabeliste `CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE` (`<raum>/<betrieb>=JJJJ-MM-01`) rechnet die Planrechnung für alle Betriebe wie AUS.
2. **Fachlich vorgesehener Wert:** Bis zur DSB-Klärung des Restkanals `P2-29` und bewussten Pilotfreigabe je Betrieb: **`CENTRIC_SCHICHTMODELL_WIRKUNG=aus`** (empfohlen). Alternative: `=an` (bzw. Entfernen des Eintrags), falls der aktuelle Schalterwert `schichtmodellWirkungAn() === true` unverändert erhalten werden soll.
3. **Auswirkung der Bereinigung:**
   - Auf `=aus`: Planrechnung bleibt unverändert AUS (byte-gleich); Warnung „Schalter gesetzt, aber `_AB` fehlt“ in `/einrichten` entfällt; ein versehentliches Setzen von `_AB` aktiviert nichts unerwartet.
   - Auf `=an`: Identisches Laufzeitverhalten wie der bisherige Endstand (`true`), nur ohne Duplikat.
4. **Bestandserhalt:** Gespeicherte Pläne, Stichtage und Modelle werden in beiden Varianten nicht verändert.
5. **Widerspruch:** Ja (technisch/dokumentarisch) — `=false` in älteren Anleitungen ist seit der Umstellung auf `!== "aus"` unwirksam.

Atomare Bereinigung im Wartungsfenster (Beispiel für empfohlene Variante `=aus`; für Variante `=an` Zielwert entsprechend ersetzen):

```bash
grep -n '^CENTRIC_SCHICHTMODELL_WIRKUNG=' <ENV_DATEI>
cp -p <ENV_DATEI> <ENV_DATEI>.bak.<UTC_STEMPEL> && chmod 600 <ENV_DATEI>.bak.<UTC_STEMPEL>
umask 077
awk '
  /^CENTRIC_SCHICHTMODELL_WIRKUNG=/ {
    if (!gesetzt) { print "CENTRIC_SCHICHTMODELL_WIRKUNG=aus"; gesetzt = 1 }
    next
  }
  { print }
  END { if (!gesetzt) print "CENTRIC_SCHICHTMODELL_WIRKUNG=aus" }
' <ENV_DATEI> > <ENV_DATEI>.tmp
test "$(grep -c '^CENTRIC_SCHICHTMODELL_WIRKUNG=' <ENV_DATEI>.tmp)" -eq 1
grep -qx 'CENTRIC_SCHICHTMODELL_WIRKUNG=aus' <ENV_DATEI>.tmp
chmod --reference=<ENV_DATEI> <ENV_DATEI>.tmp
mv -f <ENV_DATEI>.tmp <ENV_DATEI>
diff -u <ENV_DATEI>.bak.<UTC_STEMPEL> <ENV_DATEI>
```

*Abbruchbedingung:* Zeigt `diff -u` mehr als die erwartete Ersetzung der beiden `CENTRIC_SCHICHTMODELL_WIRKUNG`-Zeilen, sofort abbrechen und `.bak` unverändert lassen.

## 2. Backup-Härtung Option A (Acronis + `restic`, `0 €` Zusatzkauf)

- [ ] **Acronis / Provider-Konsole (`B-13`):** Plan, Speicherregion (EU), Aufbewahrungsfrist, Verschlüsselung, 2FA, Löschschutz/Immutable-Option prüfen und Ergebnis im Betreiberprotokoll (mit Datum, ohne Geheimnisse) festhalten.
- [ ] **Externe Acronis-Wiederherstellungsprobe:** Rückholung eines Snapshots außerhalb des produktiven Hosts prüfen und Zeitdauer sowie Prüfsummen dokumentieren.
- [ ] **`restic`-Ablagesicherung (`deploy/sicherung/sicherung-ausser-haus.sh`):**
  - `LOKAL_VERSCHLUESSELN=ja` (`S-6`) und Dateirechte (`0600` für Konfigurations-/Schlüsseldateien, `0700` für Verzeichnisse) prüfen.
  - Zweite Kopie von `kopien.schluessel`, `restic`-Passwort und `CENTRIC_PFEFFER` außerhalb des Servers im Passwortmanager verifizieren.
- [ ] **Härtungshinweis zu `CENTRIC_SICHERUNG_STATUS`:** Ein zusätzlicher Bind-Mount `/sicherung-status:ro` in `compose.yml` **verstößt gegen `deploy/haertung-soll.json`** (zulässig sind genau `data` und `zustand`) und darf **nicht** aktiviert werden. Stattdessen schreibt `sicherung-ausser-haus.sh` bei gesetztem `CENTRIC_ZUSTAND_PFAD` eine minimale, atomare Projektion nach `./zustand/sicherung-status/letzte-erfolgreiche.json` (`werkzeug/sicherung-status-projektion.mjs`; in `compose.yml` auskommentiert, bis die Projektion existiert; bei fehlender Datei antwortet `/gesund` mit HTTP 200 `warnung`). Die Überwachung der Widerrufbuch-Sicherung nutzt entsprechend die **gesiegelte Projektion** innerhalb von `./zustand/sicherung-status/` (kein weiterer Mount nötig, siehe § 3).

## 3. Widerrufbuch-Host-Job (`BE-3`) einrichten

Referenz: `docs/BETRIEB-SICHERUNG.md § 7`, `docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md`, `deploy/sicherung/crontab.beispiel`.

1. **Eigenes Repository & eigenes Passwort `W` (Pflicht, `W63`):** Nie Repository, Passwortdatei oder Passwort der Ablagesicherung wiederverwenden; `restic >= 0.16.0` prüfen (`restic version`).
2. **Passwort `W` verdeckt anlegen (nur Betreiber im Terminal, nicht mit `sudo`):**
   - `geheimnis-anlegen.sh anlegen W`
   - `geheimnis-anlegen.sh gegenprobe W`
   - `geheimnis-anlegen.sh pruefen` (erwartet `K-W: VERSCHIEDEN` und `W-ABLAGE: VERSCHIEDEN`)
3. **Repository einmalig anlegen:** `widerrufbuch-init.sh <KONFIG_VERZ>/widerrufbuch.env` (erwartet `KONTROLLE GETRENNT repo+passwort`, `KONTROLLE INIT ANGELEGT|BESTEHT`, `KONTROLLE CHECK OK`).
4. **Konfiguration & Skripte:** `deploy/sicherung/{gemeinsam.sh,widerrufbuch-sicherung.sh,widerrufbuch-probe.sh}` ins Betriebsskript-Verzeichnis übernehmen; `widerrufbuch.env` (`0600`) mit aktuellem Bild-Digest, eigenem `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE`, eigenem `ALARM_PING_URL` und eigenem `PROBE_PING_URL` befüllen.
5. **Erster manueller Lauf & Probe:**
   - `widerrufbuch-sicherung.sh` → Exit `0`, `ergebnis=ok`, `nachweis=check+liste+rueckholung+siegel`, alle drei Bücher (`zugang-widerrufe.json`, `konto-widerrufe.json`, `loeschungen.json`) geprüft.
   - `widerrufbuch-probe.sh` (nach mindestens 2 Snapshots für `gegenprobe=erkannt`) → Exit `0`, `check=read-data`, Stufe bytegleich.
   - Projektion prüfen: `ablage-sicherung.mjs sicherungsstatus-pruefen --ziel /ziel` im Bild ohne Netz → `job=ok probe=ok kopien=ok bereit=ja`.
6. **Crontab (`crontab.beispiel`):** erst nach grünem Lauf die beiden Zeilen einkommentieren (`17 * * * *` Job, `45 4 5 * *` monatliche Probe).
7. **Container-Umgebung:** erst nach Punkt 5 `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS=/zustand/sicherung-status/widerrufbuch-status.json` setzen (Reihenfolge vor `CENTRIC_ABLOESEBUCH=true` und `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, siehe `ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md § 6`).

## 4. Kombinierte `data/` + `zustand/`-Wiederherstellungsprobe (`P27-E5`, isoliert)

> **W65-Schutz:** Arbeitsordner **nicht** unter `/tmp`, sondern unter `<SICHERUNG_VERZ>` mit Modus `0700` anlegen; Live-`<DATEN_ORDNER>` und Live-`<ZUSTAND_ORDNER>` werden **nie** beschrieben.

```bash
P="$(mktemp -d <SICHERUNG_VERZ>/kombi-probe.XXXXXX)"
chmod 700 "$P"
mkdir -m 700 "$P/data-rest" "$P/wb-kopie" "$P/ziel-data" "$P/ziel-zustand"
# 1. Frische Kopien aus den jeweiligen restic-Repositories holen (getrennte Passwörter!)
restic -r <ABLAGE_REPO> --password-file <ABLAGE_PW> restore latest --tag centric --target "$P/data-rest"
restic -r <WB_REPO> --password-file <WB_PW> restore latest --tag widerrufbuch --target "$P/wb-kopie"
# 2. Kombinierte Wiederherstellung in leere Zielordner (Marke aus Begleitdatei der Kopie)
docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  --user 1000:1000 --env-file <PFEFFER_NUR_ENV> \
  -v "$P/data-rest/<PFAD_ZUR_SICHERUNG>:/sicherung:ro" -v "$P/wb-kopie/<PFAD_ZUR_STUFE>:/kopie:ro" \
  -v "$P/ziel-data:/ziel" -v "$P/ziel-zustand:/zustand" \
  --entrypoint node <PRODUKTIONSBILD_DIGEST> \
  werkzeug/ablage-sicherung.mjs wiederherstellen \
  --sicherung /sicherung --ziel /ziel --zustand /zustand --widerrufbuch-kopie /kopie --widerrufstand <MARKE>
# 3. Gegenprobe 1: Container ohne Netz startet zunächst GESPERRT (503 auf Kundenzugang)
# 4. Freigabe bei gestopptem Probe-Container: widerrufstand-freigeben --zustand /zustand --daten /ziel --aktenzeichen <AZ> --kopie /kopie
# 5. Gegenprobe 2: Container ohne Netz startet healthy; Bestände lesbar; widerrufene Codes bleiben 401/403; loeschungen.json (S-4) intakt
rm -rf -- "$P"
```

*Deploy-Rücksprungschutz (`M22-SPLIT-D23-DEPLOYSH`):* `deploy/deploy.sh` prüft in `neu_geschrieben()` nun sowohl `data/` als auch `zustand/` (fail-closed bei Lesefehler oder fehlendem `zustand/`; `sicherung-status/` und `schreibhalt/` ausgenommen; `widerrufstand-hoechststand.json` allein bleibt an `ruecksprung.sh` S3 delegiert). Schreibt ein neues Bild z. B. `loeschungen.json`, `regelregister-anker.json` oder `widerrufstand-sperre.json`, verweigert `deploy.sh` jeden automatischen Rücksprung und geht in R0.

## 5. Wiederanlauf nach Serververlust (Kurzreihenfolge)

Vollständige Anleitung: `docs/RESTORE-ANLEITUNG.md § 3 & § 3a`.

1. Neuer Host, Docker + `restic >= 0.16.0` (SHA-256 geprüft), leere Ordner `data/` und `zustand/` (`0700`, `1000:1000`), Proxy/Caddy (DNS noch **nicht** umschalten).
2. `deploy/FREIGEGEBENE-IMAGES.md` inkl. Sperren übertragen; Ziel-Image per Digest (`./digest-pruefen.sh` und `./ruecksprung.sh --pruefen=ausliefern`).
3. `.env` (`0600`) mit **exakt demselben** `CENTRIC_PFEFFER` aus getrennter Verwahrung.
4. Letzten `data/`-Satz (`ablage-sicherung.mjs pruefen`) und jüngste `widerrufbuch`-Kopie holen.
5. **Vor** dem ersten Serverstart kombiniert wiederherstellen (`--widerrufbuch-kopie … --widerrufstand <MARKE>`; Notfall ohne Kopie: `--ohne-widerrufstand <AZ>` + `werkzeug/loeschbuch-ausnahme.mjs`).
6. Bei gestopptem Dienst `widerrufstand-freigeben` (nur mit geprüfter jüngster Kopie); erst danach `docker compose up -d --pull never`.
7. Nachführliste abarbeiten (Austritte, Sperren, Verlustfälle `verlustfaelle-pruefen.mjs`, Gerätewechsel/Recovery, Lohnfreigabe-Einzelrechte), Stichproben prüfen, erst zuletzt DNS umschalten.

## 6. Wartungsplan (`11` Pflichtpunkte) & Freigabevorlage `BE-05`

| # | Punkt | Inhalt |
|---:|---|---|
| 1 | Ausgangslage | Bestehender Acronis-Plan + `restic`-Ablagesicherung aktiv; `BE-3`-Host-Job & kombinierte `data/`+`zustand/`-Probe offen; `P0-E1`-Duplikat in Prod-`.env`; `deploy.sh` um `$ZUSTAND_PFAD` erweitert (dieser Branch). |
| 2 | Geplante Änderungen | Acronis-Nachweise (`B-13`), `BE-3` Host-Job + Probe, isolierte Kombi-Probe (`P27-E5`), atomare `P0-E1`-Bereinigung (`=aus` empfohlen, alt. `=an`), optional `S-6` `LOKAL_VERSCHLUESSELN=ja`. |
| 3 | Betroffene Komponenten | `<ENV_DATEI>` (`0600`), `<KONFIG_VERZ>/{widerrufbuch.env,widerrufbuch-restic-passwort}`, Crontab `<ADMIN_USER>`, App-Container-Neustart, Provider-Backupkonsole (Acronis). |
| 4 | Dauer | ca. `55–75 min` (24/7/365 zulässig, Betreiberbeschluss 01.01.2027 § 3; Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen, keine pauschale Uhrzeitsperre). |
| 5 | Nichtverfügbarkeit | `0 s` während Backup-/Probe-Schritten; ca. `7–30 s` beim einmaligen Container-Neustart (`.env`-Übernahme). |
| 6 | Vorherige Sicherung | Frischer Acronis-Snapshot (< 24 h), `sicherung-ausser-haus.sh` Exit `0`, `.env.bak.<UTC_STEMPEL>` (`0600`), `compose.yml.bak.<UTC_STEMPEL>`. |
| 7 | Rückfallplan | Cronzeilen auskommentieren; `cp -p <ENV_DATEI>.bak.<UTC_STEMPEL> <ENV_DATEI>`; Container neu erstellen bzw. `ruecksprung.sh` / `abschalten.sh` (R0). |
| 8 | Abbruchkriterien | Vorab-Sicherung != Exit `0`, `CENTRIC_PFEFFER`-Abweichung, unerwarteter `.env`-Diff, `haertung-pruefen.sh` rot oder Kollision mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen (`flock`/laufende `restic`-/`acronis`-/`OP-05`-Vorgänge). |
| 9 | Nachkontrolle | `/gesund` = `200 {"status":"ok"}`, `/gesund?detail=1` (`widerrufbuchsicherung`, `zustand`), `widerrufbuch-probe.sh` Exit `0`, `sicherungsstatus-pruefen` `bereit=ja`, exakt 1 Zeile `CENTRIC_SCHICHTMODELL_WIRKUNG`, keine Secrets in Logs. |
| 10 | Isolierte Tests | `pruefungen/deploy-automatik.test.js` (inkl. `$ZUSTAND_PFAD`-Fälle), `pruefungen/be3-widerrufbuch-sicherung.test.js` (inkl. geleerte/unvollständige Job-Stufe), `pruefungen/sicherungsstatus-bereitstellung.test.js`, `werkzeug/wiederherstellungsprobe/starten.sh`. |
| 11 | Kosten | **`0 €`** Mehrkosten (kein zusätzlicher Object-Storage-Kauf). |

### Offene Freigabe / externe Reste (`BE-05` / `D-23`)

- [ ] Einmalige Freigabe des Wartungsfensters (24/7/365 zulässig, Betreiberbeschluss 01.01.2027 § 3; Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen, keine pauschale Uhrzeitsperre) durch den Betreiber (`BE-05`).
- [ ] Entscheidung Zielwert `CENTRIC_SCHICHTMODELL_WIRKUNG`: `=aus` (empfohlen) oder `=an`.
- [ ] Durchführung Acronis-Konsole + externe Acronis-Restore-Probe (`B-13`).
- [ ] Einrichtung `BE-3` auf dem Zielhost mit eigenem Repo/Passwort `W` und anschließende reale Kombi-Probe (`P27-E5`).
- [ ] Atomare `P0-E1`-Bereinigung auf der produktiven `.env`.
