# Betrieb: Sicherung außer Haus und Wiederherstellungsprobe (WP-04)

Stand: 2026-11-02 · Skripte: `deploy/sicherung/` · CI-Nachweis: `.github/workflows/betrieb-sicherung.yml` · Ergebnisse: [acc45/wp04-nachweis.md](acc45/wp04-nachweis.md)
Grundlage: [BEREITSTELLUNG.md 5.4](../BEREITSTELLUNG.md) (Werkzeug `ablage-sicherung`, Pfeffer, Klassen A/B/C)

> **Drei Entscheidungen liegen bei dir** und sind unten mit **[ENTSCHEIDUNG]** markiert:
> 1. Speicherziel (Empfehlung: Hetzner Storage Box über sftp, oder S3-kompatibel in der EU),
> 2. Verwahrung des restic-Passworts (Empfehlung: Passwortmanager + versiegelte Papierkopie),
> 3. Alarmdienst (Empfehlung: Healthchecks.io EU oder vergleichbarer Totmannschalter).
>
> Bis dahin ist nichts eingerichtet. Freigaben: Cron-Eintrag, Anlegen des Repositorys, erster Produktivlauf, Fehlalarm-Probe.

## 1. Was die Skripte tun

**`sicherung-ausser-haus.sh`** (täglich 02:30 UTC, Benutzer `admin`, ohne sudo)

| # | Schritt (`schritt` in status.json) | Bei Fehler |
|---|---|---|
| 0 | `konfiguration`, `sperre`: Env-Datei (Modus 600) lesen und prüfen, Sperre nehmen, Start-Ping | Exit 78 bzw. 75 (anderer Lauf aktiv, **kein** Ping) |
| 0a | `altersgrenzen` (W13 D-1, beides Vorgabe aus): vor dem Backup und unabhängig vom Erfolg des Laufs — lokale Kopien älter als `LOKAL_HOECHSTALTER_TAGE` außer der jüngsten; verschlüsselte Rückwegkopien `*.vor-*.tar.gpg` in `RUECKWEG_VERZ` hart nach `RUECKWEG_HOECHSTALTER_TAGE` (höchstens `RUECKWEG_BEHALTEN`, 3, je Art; `kopien-verschluesseln.sh aufraeumen`). Klartext-`*.vor-*` nie | nur Warnung; am Ende `ergebnis` „warnung“, `rueckweg` „fehler“ |
| 1 | `repository-zugang`: `restic cat config` — Repository erreichbar, Passwort richtig | Fail-Ping, `status.json` |
| 2 | `sichern`: `ablage-sicherung sichern` im **Produktionsbild per Digest**: `--network none --read-only --cap-drop ALL`, Daten `:ro`, eigene uid, nur `CENTRIC_PFEFFER` im Container | 〃 |
| 2a | `plausibilitaet`: Abbruch bei 0 Dateien, leerem Store `centric`, Rückgang der Dateizahl gegenüber dem letzten Erfolg um mehr als `SCHWUND_GRENZE_PROZENT` (20 %), oder wenn das Werkzeug keinen Pfeffer sah | 〃 |
| 3 | `pruefen`: `ablage-sicherung pruefen` | 〃 |
| 4 | `restic-backup`: Tags `centric`, `datum=JJJJ-MM-TT`, `bild=sha256:…` | 〃 |
| 5 | `restic-forget`: `--keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune` (Host-Kennung `centric`, Tag `centric`, gruppiert nur nach Host); mit `RESTIC_AUFBEWAHRUNG=hoechstalter` stattdessen `--keep-within-daily 14d --keep-within-weekly 60d` (S-2, 2.11) | 〃 |
| 6 | `restic-check`: `--read-data-subset 5%` | 〃 |
| 6a | `lokal-verschluesseln` (nur `LOKAL_VERSCHLUESSELN=ja`, S-6): die neue lokale Kopie mit `kopien-verschluesseln.sh` zu `centric-sicherung-<UTC>.tar.gpg` verschlüsseln; ihr Klartext fällt erst nach bestandener Gegenprobe | 〃 (Klartext bleibt dann liegen) |
| 7 | `lokal-ausduennen`: lokale Kopien bis auf `LOKAL_BEHALTEN` (2) löschen — Klartext-Verzeichnisse und `.tar.gpg` je für sich; mit `LOKAL_HOECHSTALTER_TAGE` (Vorgabe leer = aus, W13 K-2) zusätzlich jede ältere Kopie außer der dieses Laufs, auch unter den neuesten | 〃 |
| 8 | `fertig`: `~/sicherung/status.json` und `letzte-erfolgreiche.json`, Erfolgs-Ping | — |

`status.json`: `zeit, ergebnis (ok|fehler), schritt, sicherung, dateien, bytes, snapshot_id, daten_hinzugefuegt, dauer_s, bild`. Log je Lauf: `~/sicherung/log/sicherung-<UTC>.log` (60 Tage).

**`wiederherstellung-probe.sh`** (monatlich; `--snapshot ID` für einen bestimmten Stand)

1. `restic restore` des neuesten Snapshots (`--group-by host --latest 1`) in einen leeren Temp-Ordner unter `~/sicherung/probe/`,
2. `ablage-sicherung pruefen`,
3. `ablage-sicherung wiederherstellen` in ein leeres Datenziel — dabei prüft das Werkzeug den **Pfeffer aus der `.env` des Dienstes** gegen den Prüfwert der Sicherung,
4. Manifest-Abgleich Datei für Datei (SHA-256): `N gleich, 0 abweichend, 0 fehlend, 0 überzählig` ist Pflicht,
5. Probe-Container **ohne Netz** aus dem Produktionsbild auf dem Datenziel (nur Pfeffer in der Umgebung, `--read-only`, `--cap-drop ALL`), `healthy` abwarten, Bestände über die Leseschicht des Servers zählen (`lesbar == erwartet`), Konten und Zugänge zählen (`deploy/sicherung/hilfen/bestaende-zaehlen.mjs`, jeder Datensatz gelesen):
   **Konten** sind die E-Mail-Konten `account:*` (`server/lib/accounts.mjs`), **Zugänge** die Zugänge über Zugangscode `konto:*` samt altem Sammelblob `konten` (`server/lib/konten.mjs`, `alleKontenStreng`). Der Manifest-Abgleich liefert dazu `konten_dateien` und `zugaenge_dateien`; Pflicht ist `Konten == konten_dateien` und `Zugänge >= zugaenge_dateien` (der Sammelblob kann mehr bringen). Eine Sicherung ohne beides (frische Installation) besteht. Bis W40 (2026-12-04) zählte die Probe nur `account:*` und wertete 0 nie als Fehler — eine Ablage nur mit Codezugängen meldete „Konten: 0“.
   Der Container bekommt ein **eigenes, leeres Zustandsverzeichnis** (`<Probe-Temp-Ordner>/zustand`, Modus 700, als `/zustand` mit `CENTRIC_ZUSTAND=/zustand`), nie das echte `zustand/` des Dienstes; es verschwindet mit dem Temp-Ordner. Ohne es gälte `/data-zustand` im schreibgeschützten Wurzelsystem: `KRITISCH Zustandsverzeichnis`, `/gesund` 503, Probe scheitert in `probe-container` (Befund 2026-12-04). Mit dem leeren Zustand ist das Verhalten gewollt fail-closed: keine Schlüsselepoche (kein Sicherungsschlüssel gilt), die Widerrufbücher fehlen, obwohl die Ablage sie kennt (`WARNUNG Widerrufbuch …`, kein Zugang) — `/gesund` meldet „warnung“ mit 200, der Container wird healthy,
6. Container und Temp-Ordner entfernen, `~/sicherung/probe-status.json`, Ping. Log: `~/sicherung/log/probe-<UTC>.log`.

Die laufende Anwendung, `/opt/apps/centric-dienstplanung/data` und das Repository werden dabei nicht verändert.

**Schutzmaßnahmen in beiden Skripten**
- `set -Eeuo pipefail`, `umask 077`, EXIT-Trap mit Fail-Ping und Statusdatei; gemeinsame Sperrdatei (`flock`).
- **Zeitgrenzen:** jeder restic-Aufruf `ZEITGRENZE_RESTIC` (Vorgabe 7200 s), jeder Container `ZEITGRENZE_CONTAINER` (900 s), jeweils `timeout --kill-after=60`. Bei Ablauf: Container wird entfernt, Exit 124, Fail-Ping — die Sperre hängt nie dauerhaft.
- Konfiguration wird nicht ausgeführt (kein `source`, nur bekannte Schlüssel). In die Umgebung gehen nur `RESTIC_*`- und `AWS_*`/`B2_*`-Werte für restic; Ping-URLs bleiben Shell-Variablen und gehen über `curl -K -` hinein (nicht in `ps`, nicht im Log). Ping-URLs müssen `http(s)://` sein und dürfen kein `"`, `\`, `'` oder Leerzeichen enthalten.
- `RESTIC_PASSWORD` ist verboten (nur `RESTIC_PASSWORD_FILE`).
- **Pfeffer:** Container bekommen nicht die ganze `.env`, sondern eine Temp-Datei (Modus 600, im Trap gelöscht) nur mit `CENTRIC_PFEFFER`. Steht er in der `.env` in Anführungszeichen (`"…"` oder `'…'`), werden sie entfernt — genau wie `docker compose` (env_file) es beim Dienst tut; `docker run --env-file` täte es nicht und sähe sonst einen anderen Pfeffer. Fehlt der Pfeffer, bricht die Sicherung ab.
- Status-, Lokal- und Probeordner werden **vor** dem Anlegen geprüft: Sie dürfen weder `CENTRIC_DATEN_PFAD` sein noch darin liegen.

## 2. Einrichtung Schritt für Schritt (VPS, Benutzer `admin`)

Alles im Home von `admin`, kein sudo. Vorher: Freigabe für Cron und ersten Lauf.

**2.1 Skripte und Ordner**

    # Skripte aus einem geprüften Commit (Archiv oder Checkout), nicht von Hand abgetippt
    mkdir -p -m 700 ~/centric-sicherung ~/sicherung
    cp -r <checkout>/deploy/sicherung/. ~/centric-sicherung/

**2.2 restic installieren** (ohne sudo, gepinnt, Prüfsumme prüfen — dieselbe Version wie in CI):

    mkdir -p ~/.local/bin && cd /tmp
    curl -fsSLO https://github.com/restic/restic/releases/download/v0.18.1/restic_0.18.1_linux_amd64.bz2
    echo "680838f19d67151adba227e1570cdd8af12c19cf1735783ed1ba928bc41f363d  restic_0.18.1_linux_amd64.bz2" | sha256sum -c -
    bunzip2 -c restic_0.18.1_linux_amd64.bz2 > ~/.local/bin/restic && chmod 755 ~/.local/bin/restic
    ~/.local/bin/restic version

Außerdem nötig (auf Ubuntu vorhanden): `docker` (admin in der Gruppe docker), `curl`, `flock`, `timeout`, `realpath`.

**2.3 [ENTSCHEIDUNG 1] Speicherziel anlegen** — Zugangsdaten legst du selbst an.

*Hetzner Storage Box (sftp):* SSH aktivieren, eigener Schlüssel nur für die Sicherung:

    ssh-keygen -t ed25519 -N "" -f ~/.ssh/centric-storagebox -C centric-sicherung
    # öffentlichen Schlüssel bei der Storage Box hinterlegen (Hetzner-Anleitung „SSH-Schlüssel“)
    cat >> ~/.ssh/config <<'EOF'
    Host centric-storagebox
      HostName uXXXXXX.your-storagebox.de
      User uXXXXXX
      Port 23
      IdentityFile ~/.ssh/centric-storagebox
      IdentitiesOnly yes
    EOF
    chmod 600 ~/.ssh/config
    ssh centric-storagebox ls   # Host-Schlüssel einmal bewusst bestätigen

→ `RESTIC_REPOSITORY=sftp:centric-storagebox:/./centric-restic`

*S3-kompatibel (EU):* eigener Bucket, Schlüssel nur für diesen Bucket; `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` in die Konfigurationsdatei (Modus 600), `RESTIC_REPOSITORY=s3:https://<endpunkt>/<bucket>/centric-restic`. Empfehlung: Object Lock/Versionierung (siehe Grenzen).

Zuerst ein **Test**-Repository (eigener Pfad, z. B. `/./centric-restic-test`), erst danach das produktive.

**2.4 [ENTSCHEIDUNG 2] restic-Passwort erzeugen und verwahren**

    mkdir -p -m 700 ~/.config/centric-sicherung
    ( umask 077; openssl rand -base64 36 > ~/.config/centric-sicherung/restic-passwort )

Sofort in den Passwortmanager übertragen und zusätzlich auf Papier, versiegelt, außerhalb von Büro und Server. **Ohne das Passwort ist jede Sicherung wertlos — es lässt sich nicht wiederherstellen.** Nicht teilen, nicht in Chats, nicht ins Repository.

Ebenfalls in den Passwortmanager, getrennt von den Sicherungen: `CENTRIC_PFEFFER` (BEREITSTELLUNG 5.4) und die Zugangsdaten des Speicherziels. Im Ernstfall braucht man alle drei: **Passwort + Pfeffer + Zugang zum Speicherziel.**

**2.5 Konfiguration**

    cp ~/centric-sicherung/env.beispiel ~/.config/centric-sicherung/env
    chmod 600 ~/.config/centric-sicherung/env
    # eintragen: CENTRIC_PROD_IMAGE (Digest!), RESTIC_REPOSITORY, ALARM_PING_URL …
    docker inspect --format '{{index .RepoDigests 0}}' \
      "$(cd /opt/apps/centric-dienstplanung && docker compose images -q centric-dp-web)"

`CENTRIC_PROD_IMAGE` muss bei **jeder Auslieferung** nachgezogen werden (gleicher Digest wie der Dienst).

**2.6 Repository anlegen** (einmalig):

    export RESTIC_REPOSITORY=…  RESTIC_PASSWORD_FILE=~/.config/centric-sicherung/restic-passwort
    ~/.local/bin/restic init

**2.7 [ENTSCHEIDUNG 3] Alarm** — zwei Checks beim Totmannschalter:
- `centric-sicherung`: Periode 1 Tag, Kulanz 2–3 h → `ALARM_PING_URL`,
- `centric-probe`: Periode ~31 Tage, Kulanz 1 Tag → `PROBE_PING_URL`.
Benachrichtigung per Mail/Push an dich. Die Skripte rufen `<URL>/start`, `<URL>` (Erfolg, kurze Zusammenfassung im Rumpf) und `<URL>/fail`.

**2.8 Probelauf, Probe, Fehlalarm-Probe** (mit Freigabe, zuerst gegen das Test-Repository):

    ~/centric-sicherung/sicherung-ausser-haus.sh && cat ~/sicherung/status.json
    ~/centric-sicherung/wiederherstellung-probe.sh && cat ~/sicherung/probe-status.json
    # Fehlalarm: Kopie der Konfiguration mit falscher Passwortdatei (Modus 600)
    ~/centric-sicherung/sicherung-ausser-haus.sh ~/.config/centric-sicherung/env.fehlalarm   # Exit ≠ 0, Alarm muss ankommen

Erwartet bei der Probe: `Manifest-Abgleich: N gleich, 0 abweichend, 0 fehlend, 0 überzählig` und `Bestände lesbar: X von X, Lesefehler: 0, Konten: K von K, Zugänge: Z (mindestens E)`. `probe-status.json` führt `konten` und `zugaenge`.

**2.9 Cron** (`crontab -e`, Vorlage `deploy/sicherung/crontab.beispiel`): täglich 02:30 UTC Sicherung, am 3. jedes Monats 04:15 UTC Probe. Vorher `mkdir -p -m 700 ~/sicherung` (für `cron.log`) und Systemzeit prüfen (`timedatectl`). `cron.log` kürzen die Skripte selbst auf die letzten 5000 Zeilen, sobald es 1 MiB übersteigt.

**2.10 Verschlüsselte lokale Kopien und Rückwegkopien (S-6, Betreiberentscheidung Datensicherung 2026-12-03)**

Werkzeug: `deploy/sicherung/kopien-verschluesseln.sh` (gpg, symmetrisch AES256, S2K-Modus 3, Integritätsschutz; Schlüssel
nur als Datei, nie als Argument; eigenes kurzlebiges GNUPGHOME, kein Zwischenspeichern im Agenten; Zwischendateien nur in
0700-Verzeichnissen, die am Ende entfernt werden).

1. Schlüssel anlegen (einmal): `~/centric-sicherung/kopien-verschluesseln.sh schluessel-anlegen` →
   `~/.config/centric-sicherung/kopien.schluessel` (Modus 600). Er liegt nie in einem Daten-, Sicherungs- oder Zielverzeichnis
   (das Werkzeug weist das ab).
2. **Zweite Ablage außerhalb des VPS (Betreiber, Pflicht):** den Inhalt der Schlüsseldatei in die Passwortverwaltung des
   Betreibers übernehmen (Eintrag „CENTRIC Kopienschlüssel VPS“, mit Anlagedatum). Ohne ihn sind die verschlüsselten Kopien
   bei Verlust des Servers nicht lesbar; er gehört nie in dieselbe Sicherung wie die Kopien (nicht nach restic, nicht nach
   `data/`). Wird er ersetzt, bleiben die alten Kopien nur mit dem alten Schlüssel lesbar — alten Eintrag erst löschen, wenn
   keine Kopie mit ihm mehr existiert.
3. Täglicher Lauf: in der Konfiguration `LOKAL_VERSCHLUESSELN=ja` (Vorgabe `nein`). Ab dann liegt jede neue lokale Kopie nur
   noch verschlüsselt; restic sichert vorher unverändert den Klartext-Pfad (die Probe hängt daran). Scheitert das
   Verschlüsseln (Schritt 6a), bleibt die Sicherung außer Haus gültig (Exit 0, `letzte-erfolgreiche.json` wird
   geschrieben), aber der Lauf meldet kein „ok“: `status.json` `"ergebnis":"warnung"`, `"lokal":"fehler-verschluesselung"`
   (sonst `verschluesselt` bzw. `klartext`) und ein Ping an `<URL>/fail` mit „warnung“ im Text. Der Klartext dieser Kopie
   bleibt, Schritt 7 dünnt trotzdem aus (Klartext-Verzeichnisse und `.tar.gpg` je auf `LOKAL_BEHALTEN`). Nach einer
   solchen Warnung den Schlüssel prüfen (`kopien-verschluesseln.sh schluessel-pruefen --ziel ~/sicherung/lokal`) und die
   Klartextkopie nach dem nächsten guten Lauf von Hand entfernen.
4. Rückwegkopien vor Deployments: der Rückwegsatz (`data`, `zustand`, `.env`, compose.override.yml falls vorhanden) bei
   gestopptem Dienst mit `deploy/rueckweg-sichern.sh` statt `cp -a`:

       <deploy>/rueckweg-sichern.sh sichern            # gibt den Stempel aus, z. B. 20261203T140000Z
       # → data.vor-<ST>.tar.gpg, zustand.vor-<ST>.tar.gpg, .env.vor-<ST>.tar.gpg, compose.override.yml.vor-<ST>.tar.gpg

   `<deploy>` ist das Verzeichnis mit den Deploy-Skripten. Das Werkzeug wird neben dem Skript unter `sicherung/`
   erwartet (`deploy/sicherung/kopien-verschluesseln.sh`); liegt es woanders (z. B. `~/centric-sicherung/`), setzt man
   `CENTRIC_KOPIEN_WERKZEUG` auf seinen Pfad (gilt auch für `deploy/deploy.sh`). Alle Teile entstehen zuerst in
   `.unfertig-<ST>-…/` und bekommen erst nach dem letzten Teil ihre Namen, jeder mit Gegenprobe; scheitert einer oder kommt
   ein Abbruchsignal, bleibt von diesem Lauf nichts (Originale unberührt, nie überschrieben, Stempel wieder frei).
   `deploy/deploy.sh` legt seine `.env.vor-deploy-<UTC>` verschlüsselt als `.tar.gpg` an, sobald
   `CENTRIC_KOPIEN_SCHLUESSEL` gesetzt ist (leer: Klartext wie bisher); den Schlüssel prüft es in der Vorprüfung
   (Schritt 3), also vor dem Stop — ist er unbrauchbar, bricht es ab, ohne etwas anzufassen (Exit 4).
   **Rückweg** — entpacken in ein NEUES Verzeichnis, dann tauschen (Dienst gestoppt). **zustand wird nie zurückgetauscht**
   (Schlüsselepoche, eingelöste Verlustcodes, Ablösebuch — `docs/RESTORE-ANLEITUNG.md` Abschnitt 3 und „Zustand nie zurückspielen“
   im Projektüberblick; ein alter Stand dort hebt Löschungen und Sperren auf):
   `entpacken` legt ihn nur als `zustand.nur-ansehen` ab, zum Vergleichen.

       <deploy>/rueckweg-sichern.sh entpacken --stempel <ST> --nach /opt/apps/centric-dienstplanung/rueckweg-<ST>
       cd /opt/apps/centric-dienstplanung
       mv data data.defekt-<UTC> && mv rueckweg-<ST>/data data          # ebenso .env und compose.override.yml
       docker compose up -d                                              # .defekt-* erst nach Prüfung entfernen
       rm -rf rueckweg-<ST>                                              # samt zustand.nur-ansehen

   Scheitert `entpacken`, das neue Verzeichnis verwerfen (`rm -rf rueckweg-<ST>`) und nichts daraus tauschen — es kann
   unvollständig sein.
   Einzelne Datei (z. B. die `.env` aus `deploy/deploy.sh`): `kopien-verschluesseln.sh entschluesseln <kopie>.tar.gpg <neues-verz>`.
   Rotation (Vorschlag, Konzept S-1): höchstens die jüngsten 3 je Art, hart höchstens 14 Tage, auch die jüngste
   (W13 K-2; ein Rückweg dient nur kurz nach einer Auslieferung) —
   `kopien-verschluesseln.sh aufraeumen --verzeichnis /opt/apps/centric-dienstplanung --muster 'data.vor-*.tar.gpg'
   --behalten 3 --hoechstalter-tage 14 --juengste-hoechstens-tage 14` (Vorschau; löschen nur mit `--ausfuehren`, erst
   nach Freigabe). Ohne `--juengste-hoechstens-tage` bleiben die jüngsten N unabhängig vom Alter — das ist kein
   Höchstalter.
5. Probe-Restore auf einer Kopie: `kopien-verschluesseln.sh pruefen <kopie>.tar.gpg`, dann `entschluesseln` in ein leeres
   Verzeichnis unter `~/sicherung/probe` und mit dem Original vergleichen (`diff -r`); danach das Probeverzeichnis löschen.
6. **Unverschlüsselte Altkopien** (`~/sicherung/lokal/centric-sicherung-*`, `~/sicherungen-h8`, `*.vor-*`) bleiben, bis ihr
   verschlüsselter Ersatz geprüft ist und der Betreiber die erste Entfernung freigibt (S-6, S-10).
7. **Klartext-Rückwegsätze ersetzen** (W51, Nr. 10/11). Ein vorhandener Satz `.vor-<ST>/` (früher
   `cp -a data zustand .env compose.override.yml .vor-<ST>/`) wird unter DEMSELBEN Stempel verschlüsselt neben das
   App-Verzeichnis gelegt und dann gegen den Klartext geprüft — der Klartext bleibt bis zur Freigabe:

       cd /opt/apps/centric-dienstplanung
       <deploy>/rueckweg-sichern.sh sichern  --verz .vor-<ST> --ziel . --stempel <ST>
       <deploy>/rueckweg-sichern.sh pruefen  --stempel <ST> --gegen .vor-<ST>   # „… gleich in Inhalt, Modus und Eigentümer …“, Exit 0

   `pruefen` entschlüsselt jeden Teil nur im Strom (`gpg -d | tar --compare`, `kopien-verschluesseln.sh vergleichen`),
   nie auf die Platte; verglichen werden Inhalt, Modus, Eigentümer und die Eintragsliste (die Änderungszeit zählt nicht);
   ein fehlender, veränderter oder abweichender Teil ergibt Exit 1 („Klartext NICHT ersetzen“). Der Schlüssel darf weder im
   App-Verzeichnis noch im Ablageort (`--ziel`) liegen (Exit 78); `--ziel` darf nicht im Quellsatz liegen (Exit 2).
8. **Löschvorschau der Rückwegkopien** (Nr. 11, nur lesen): `deploy/sicherung/rueckweg-loeschvorschau.sh --verzeichnis
   /opt/apps/centric-dienstplanung [--behalten 3] [--hoechstalter-tage 14]`. Sie erkennt Klartextsätze `.vor-<ST>/`,
   Klartext-Einzelkopien `<teil>.vor-<ST>` und verschlüsselte Teile `<teil>.vor-<ST>.tar.gpg` (auch `.env.vor-deploy-<ST>`),
   je Stempel ein Satz, vollständig mit data, zustand und .env. Regel: die 3 jüngsten vollständigen Sätze bleiben immer,
   jeder andere fällt erst, wenn er älter als 14 Tage ist (Alter aus dem Stempel). Ausgabe je Satz BLEIBT/FÄLLIG mit Art,
   Alter und Umfang, Summen, verbleibende Wiederherstellung (vollständige Sätze, ältester bis jüngster), letzte Zeile JSON.
   Sie hat keine Ausführen-Option; länger zurückliegende Wiederherstellung kommt aus restic (2.11). Die erste Bereinigung
   erst nach ausdrücklicher Freigabe, von Hand.
9. **Befüllte synthetische Wiederherstellungsprobe** (Nr. 10, nur Test/CI, nie auf dem VPS):
   `LAUFZEIT=docker BILD=<bild> deploy/sicherung/ci/befuellte-probe.sh` (gegen das gebaute Bild) bzw. `LAUFZEIT=node …`
   (Checkout). Synthetisch 3 Räume, 6 Konten (1 gesperrt), 6 Codezugänge, 5 aktive zweite Faktoren, Plan, Abwesenheiten,
   Schlüsselepoche und Konto-Widerrufbuch; Kette sichern → `.tar.gpg` (Klartext weg) → entschlüsseln → pruefen →
   wiederherstellen in ein leeres Ziel → Manifest-Abgleich, Bestände, Inhaltsabgleich (Prüfsummen, Faktoren mit frischem
   Code) → Rückwegsatz `pruefen --gegen` und `entpacken` (Zustandsdateien byte-gleich als `zustand.nur-ansehen`). Das
   Protokoll wird gegen die Geheimnisse des Laufs geprüft. Gegenproben (`PROBE_STOERUNG`) müssen scheitern.
   Befund dabei: Das Werkzeug `wiederherstellen` weist mit gesetztem `CENTRIC_ZUSTAND` ein Ziel ab, dessen Zustand das
   Konto-Widerrufbuch nicht kennt („Erst die Kopie des Konto-Widerrufbuchs zurücklegen …“) — gewollt fail-closed; die Probe
   läuft wie `wiederherstellung-probe.sh` ohne Zustand, im Ernstfall gilt BEREITSTELLUNG.md §5.4.

Nachweis: `pruefungen/sicherung-kopien-verschluesseln.test.js` (Schlüsselmodus und -lage, kein Klartext, Probe-Restore
byte-gleich, falscher Schlüssel und veränderte Datei abgewiesen ohne Teilinhalt, TMPDIR danach leer und kein gpg-agent mehr,
Rotation nur mit `--ausfuehren`, NUL-getrennt), `pruefungen/sicherung-lokal-verschluesselt.test.js` (Schritt 6a Ende zu Ende
gegen Stubs, auch der Fehlerpfad), `pruefungen/rueckweg-sichern.test.js` (Rückwegsatz sichern/entpacken, R6 Schlüssellage,
R7 Ersatz eines Klartextsatzes, R8 `pruefen --gegen`, R9 Rechte), `pruefungen/sicherung-rueckweg-loeschvorschau.test.js`
(Löschvorschau, nur lesen), `pruefungen/sicherung-befuellte-probe.test.js` (befüllte Probe mit Gegenproben),
`pruefungen/deploy-automatik.test.js` (verschlüsselte `.env`-Kopie), CI `deploy/sicherung/ci/ende-zu-ende.sh` T19 (echtes
Bild und restic).

**2.11 Kürzere restic-Aufbewahrung, vorbereitet (S-2, Betreiberentscheidung Datensicherung 2026-12-03)**

Gesamtkonzept und 60-Tage-Rechnung: `docs/BETRIEB-SICHERUNG-KONZEPT.md`. Hier nur das Werkzeug.

- **Regel umschaltbar, Vorgabe unverändert.** In der Konfiguration `RESTIC_AUFBEWAHRUNG=ist` (Vorgabe, heute: 7 täglich,
  4 wöchentlich, 12 monatlich, bis rund 12 Monate) oder `hoechstalter`: `--keep-within-daily <RESTIC_TAEGLICH_TAGE>d
  --keep-within-weekly <RESTIC_HOECHSTALTER_TAGE>d` (Vorgabe 14 und 60). Höchstalter statt Anzahl; täglich für die
  jüngsten Tage, danach je Woche einer — so bleibt auch ein spät erkannter Schaden (bis zum Höchstalter) zurückholbar.
  `keep-within` zählt vom **jüngsten Snapshot** aus, nicht von heute: Fallen Sicherungen aus, entfällt kein Punkt. Das
  Höchstalter ist deshalb **keine harte Obergrenze** — während eines Ausfalls altern die Punkte weiter, und das
  60-Tage-Budget wird um die Dauer des Ausfalls überschritten (der Totmannschalter meldet den Ausfall nach einem Tag).
  Die Werte prüft `gemeinsam.sh` (ganze Tage, höchstens drei Ziffern, täglich ≤ Höchstalter ≤ 400, sonst Exit 78).
- **Nicht umstellen ohne Freigabe** (S-2/S-10). Der erste Lauf mit der neuen Regel entfernt alle älteren Punkte endgültig
  (`--prune`). Die Rechtstexte (AVV, Löschkonzept) nennen heute 7/4/12 und müssen zugleich angepasst werden (S-9).
- **Löschvorschau** (ändert nichts; nur `forget --dry-run`, nie `--prune`; gleiche Sperre wie der tägliche Lauf):

      ~/centric-sicherung/restic-loeschvorschau.sh                       # vorgeschlagene Regel (60/14)
      ~/centric-sicherung/restic-loeschvorschau.sh --regel hoechstalter --hoechstalter-tage 46 --taeglich-tage 14
      ~/centric-sicherung/restic-loeschvorschau.sh --regel ist           # zum Vergleich: heutige Regel

  Ausgabe: Zahl der Snapshots, bleibende und entfallende (Zeit, Kurzkennung), ältester bleibender, letzte
  Wiederherstellungsprobe und ob ihr Snapshot bliebe — die Zahlen für die Freigabevorlage.
- **Integrität und Wiederherstellbarkeit** bleiben wie bisher und sind Teil der Freigabe: täglich
  `restic check --read-data-subset 5%` (`CHECK_ANTEIL`), monatlich die Wiederherstellungsprobe des jüngsten Snapshots
  (`wiederherstellung-probe.sh`, `probe-status.json`). Vor der ersten Umstellung einmal `restic check --read-data`
  (alles lesen) und eine Probe auf dem ältesten **bleibenden** Snapshot (`wiederherstellung-probe.sh --snapshot <ID>`).
- **Manipulationsschutz (Bewertung):** restic kennt keine Schlüssel mit eingeschränkten Rechten — jeder Schlüssel mit
  Schreibzugang zum Speicher kann Snapshots löschen; ein eigener Schlüssel nur für `prune` schützt deshalb nicht. Schutz
  gibt es nur auf der Speicherseite: (a) S3 mit Versionierung für den Bucket des restic-Repositorys, dem Host per
  Richtlinie `DeleteObjectVersion` und Änderungen an Versionierung, Lifecycle und Richtlinie verboten
  (`s3-policy-ablage.json.beispiel`, gemeint für das restic-Repository der Ablage), alte Versionen per Lifecycle nach
  `<TAGE_NICHT_AKTUELL>` Tagen entfernt (`s3-lifecycle.json.beispiel`) — empfohlen, weil es zum 60-Tage-Ziel passt.
  Der Schutz reicht **nur so viele Tage wie diese Frist**: Eine Löschung durch einen Angreifer muss innerhalb der Frist
  erkannt werden (Snapshot-Zahl in der Löschvorschau bzw. `restic snapshots`, Fail-Ping der nächsten Sicherung oder
  Probe), sonst sind auch die alten Versionen weg. **Die Versionsfrist zählt zum Gesamthöchstalter** (Konzept); (b) Object Lock — stärker, aber eine
  feste Sperrfrist, die auch rechtmäßige Löschung verhindert; nur innerhalb des 60-Tage-Budgets; (c) `rest-server
  --append-only` mit `prune` von einem zweiten Rechner — braucht einen zweiten Server, heute nicht vorhanden. Ob (a)
  beim heutigen Ziel eingerichtet ist, ist auf dem VPS nicht sichtbar und wird vom Betreiber im Speicherkonto bestätigt.

Nachweis: `pruefungen/sicherung-restic-aufbewahrung.test.js` (Regeln und Wertprüfung, täglicher Lauf nimmt die Regel aus der
Konfiguration, Vorschau nur mit `--dry-run`, Zahlen und Probe, Sperre), CI `ende-zu-ende.sh` T20 (Vorschau gegen ein echtes
Repository verändert keinen Snapshot).

## 3. Alarm erhalten — was tun

1. **Wo steht es?** `cat ~/sicherung/status.json` (bzw. `probe-status.json`): Feld `schritt` nennt die Stelle, `zeit` den Lauf. Das Log dazu: `ls -t ~/sicherung/log/ | head` und die neueste Datei lesen (enthält keine Geheimnisse). Kam gar kein Ping (Totmannschalter meldet Ausbleiben): `~/sicherung/cron.log`, `crontab -l`, ob ein Lauf hängt (`ps -ef | grep -E 'restic|ablage-sicherung'`).
2. **Typische Ursachen nach `schritt`:**

| schritt | häufige Ursache | Abhilfe |
|---|---|---|
| `konfiguration` | Modus der Env-/Passwortdatei ≠ 600, Tippfehler, Ordner im Datenpfad | Meldung im cron.log/Log; korrigieren |
| `repository-zugang` | Ziel nicht erreichbar (Netz, Storage Box, Zugangsdaten), falsches Passwort (restic Exit 12), **verwaiste restic-Sperre** nach Abbruch | Erreichbarkeit prüfen (`ssh centric-storagebox ls`); bei „repository is already locked“: erst sicherstellen, dass **kein** restic-Prozess mehr läuft (`ps`), dann `restic list locks` und `restic unlock` — nie während ein Lauf aktiv ist |
| `sichern` | **veralteter Bild-Digest** (Bild per `docker image prune` entfernt oder nach Auslieferung nicht nachgezogen), Ablage änderte sich dreimal während des Kopierens, unbekannter Store | Digest in der Konfiguration aktualisieren (2.5); bei Änderungen: erneut starten, notfalls Dienst kurz anhalten |
| `plausibilitaet` | falscher `CENTRIC_DATEN_PFAD`, Datenverlust, **oder** gewollte große Löschung | Daten prüfen! Ist der Rückgang gewollt: `~/sicherung/letzte-erfolgreiche.json` entfernen und von Hand sichern |
| `pruefen` | Platte/Dateisystem, beschädigte lokale Kopie | Plattenzustand prüfen, erneut sichern |
| `restic-backup`, `restic-forget`, `restic-check` | Netz, Speicher voll, Sperre (s. o.), Fehler im Repository | Log lesen; bei `check`-Fehlern **nicht** `prune`/`forget` erzwingen, sondern `restic check --read-data` und Rücksprache |
| Exit 124 / „ZEITÜBERSCHREITUNG“ | Ziel sehr langsam, hängende Verbindung | Ursache klären; Grenzen (`ZEITGRENZE_*`) nur bewusst erhöhen |
| Probe: `wiederherstellen` | Pfeffer in `.env` passt nicht zur Sicherung | **Ernst nehmen**: Pfeffer gegen den Passwortmanager prüfen |
| Probe: `probe-container`, `bestaende-lesen` | Bild passt nicht zu den Daten, Lesefehler; `KRITISCH Zustandsverzeichnis` im Log: Probe-Skript ohne eigenes Zustandsverzeichnis (vor 2026-12-04) | Log (enthält die letzten Container-Zeilen); Skript-Stand prüfen (`-e CENTRIC_ZUSTAND=/zustand` im `docker run`) |

3. Nach der Behebung von Hand einen Lauf starten und `status.json` prüfen; der Totmannschalter wird mit dem Erfolgs-Ping wieder grün.

## 4. Ernstfall: Wiederherstellung

Ausgangslage: Daten verloren/beschädigt oder neuer Server. Benötigt: restic-Passwort, Zugang zum Speicherziel, `CENTRIC_PFEFFER`, das Bild (Digest steht im Snapshot-Tag `bild=…`).

1. **R0 – Anhalten.** `cd /opt/apps/centric-dienstplanung && docker compose stop -t 30` (kein Leck, kein Weiterschreiben auf einen kaputten Stand). Sicherungs-Cron auskommentieren.
2. **Snapshot wählen:**

        export RESTIC_REPOSITORY=…  RESTIC_PASSWORD_FILE=~/.config/centric-sicherung/restic-passwort
        restic snapshots --host centric --tag centric          # Zeit, Tags datum=…, bild=…

3. **Erst proben, dann zurückspielen:** `~/centric-sicherung/wiederherstellung-probe.sh --snapshot <ID>`. Sie prüft den Snapshot vollständig, gleicht ab, prüft den Pfeffer und startet ihn testweise ohne Netz — ohne `data/` anzufassen. Nur bei „bestanden“ weiter; sonst einen älteren Snapshot proben.
4. **Holen und prüfen:**

        mkdir -m 700 ~/notfall && restic restore <ID> --target ~/notfall
        S=$(dirname "$(find ~/notfall -name FERTIG -path '*/centric-sicherung-*')")

5. **Wiederherstellen** — Weg 1 aus BEREITSTELLUNG 5.4 (altes `data/` beiseite, neues leeres `data/`, Werkzeug `wiederherstellen` mit `--env-file`, das nur den Pfeffer enthält, Container neu erzeugen mit `--pull never`). Mit `--zustand` in ein leeres `data/` zusätzlich `--widerrufstand <Marke>` (vorher `ablage-sicherung.mjs widerrufstand --zustand /zustand`) bzw. ohne verlässlichen Stand `--ohne-widerrufstand <Aktenzeichen>` (BETRIEBSHANDBUCH.md §5.2a). Ohne sudo: `mkdir -m 700 data` als `admin` (uid 1000 = node).
6. **Start und Kontrolle.** `docker compose up -d --pull never`, `docker compose ps` (healthy), anmelden, Betrieb öffnen, Stichproben. Alle müssen sich neu anmelden (Klasse C fehlt bewusst); seit der Sicherung Geschehenes (auch Zugangsentzüge, Passwortänderungen) ist zurückgenommen und muss erneut ausgeführt werden. **Alle früheren Sicherungsschlüssel sind ungültig** (Schlüsselepoche in `zustand/`, BEREITSTELLUNG 5.4): Eine Leitung legt neue an, die Automatisierung wird kontrolliert umgestellt. `zustand/` nie zurückspielen. **Pflicht nach jedem Snapshot-, VM- oder Volume-Rollback und nach jedem Zurückbenennen von `data/` (auch dem Rückweg aus Schritt 5):** bei gestopptem Dienst `docker compose run -T --rm --no-deps centric-dp-web node werkzeug/ablage-sicherung.mjs schluessel-erneuern --zustand /zustand --daten /data`, erst dann starten. Ein Snapshot, der `data/` und `zustand/` gemeinsam zurückbringt, ist technisch nicht erkennbar — dort schützt nur dieser Schritt. **Widerrufstand (P0):** Nach `--widerrufstand <Marke>` startet der Server gesperrt (nur Betreiberzugang, `ALARM Widerrufstand`), bis bei gestopptem Dienst `widerrufstand-freigeben --zustand /zustand --daten /data --aktenzeichen <AZ> --kopie <jüngste Kopie außer Haus>` gelaufen ist (BETRIEBSHANDBUCH §5.2a; ohne Höchststand in der Sicherung zusätzlich `--ohne-hoechststand`). Der Rückweg aus Schritt 5 (altes `data/` zurück, `schluessel-erneuern`) braucht keine Freigabe: Der Server prüft gegen den Höchststand im Zustand; fehlt er nur in `data/`, gibt es `ALARM Widerrufstand (Hinweis, keine Sperre)`. Startet er doch gesperrt (`Rücksprung erkannt`), war der Zustand nicht der zuletzt laufende — dann wie in §5.2a freigeben.
7. **Danach:** `~/notfall` und `data.vor-wiederherstellung-…` erst nach Bestätigung entfernen (Personaldaten), Cron wieder aktivieren, `CENTRIC_PROD_IMAGE` prüfen, eine Sicherung von Hand anstoßen.

**Bild beschaffen, wenn der VPS verloren ist.** Das Bild liegt in GHCR: `docker pull ghcr.io/rinats-png/dienstplaner@sha256:<digest aus dem Tag bild=…>` (vorher `docker login ghcr.io` mit einem Token, das Pakete lesen darf). Ist der Digest dort nicht mehr verfügbar: aus dem Commit des Releases neu bauen (`docker build` wie im Dockerfile beschrieben, gleiche `VITE_*`-Werte) — das Werkzeug `ablage-sicherung.mjs` muss dieselbe Formatfassung haben (`FORMAT = 1`). Danach der neue Server: Docker und Compose wie in BEREITSTELLUNG, `.env` mit **demselben** Pfeffer aus dem Passwortmanager, 2.2/2.3 (neuer Schlüssel), dann Schritte 2–6.

## 4a. Unlesbare Datei (ein Raum antwortet nur noch mit 503)

**Woran man es erkennt:** Für einen Raum antworten Anzeige, Speichern, Stempeln und auch das Wiederherstellen in der
App mit 503 („Der gespeicherte Stand ist gerade nicht vollständig lesbar“, Code `BESTAND_UNLESBAR`). Im
Serverprotokoll steht, welche Datei betroffen ist (`Kern`, `Scherbe …`, `Schreibjournal`, `Vermerk …`). Die nächtliche
Sicherung bricht dann ebenfalls ab (`… ist kein gültiger JSON-Umschlag`) — gewollt, damit niemand eine kaputte Ablage
für gesichert hält.

Das ist Absicht. Ein Bestand mit Lücke würde beim nächsten Speichern den fehlenden Monat löschen (WP-45, H1). Andere
Räume arbeiten normal weiter.

**Das Werkzeug läuft im Bild des Dienstes.** Auf dem VPS gibt es kein Node; `ablage-pruefen.mjs` und
`journal-pruefen.mjs` liegen unter `/app/werkzeug/` im Bild (Dockerfile). Aufruf immer so — im Verzeichnis
`/opt/apps/centric-dienstplanung`, mit **demselben Bild wie der Dienst** (`docker compose images`; bei Auslieferung
per Digest genau dieser Digest):

    W() { docker run --rm --network none --read-only --cap-drop ALL \
            --security-opt no-new-privileges:true --user 1000:1000 \
            -v "$PWD/data:/data" "$@"; }
    BILD=ghcr.io/rinats-png/dienstplaner@sha256:<digest des Dienstes>

    W "$BILD" node /app/werkzeug/ablage-pruefen.mjs [raum]

- **Nie als root** (`--user 1000:1000` nie weglassen, kein `sudo node …` auf dem Host). Das Werkzeug legt Dateien mit
  Modus 0600 an; als root angelegt, gehörten sie root, der Dienst (uid 1000) könnte sie nicht lesen — und der Raum
  antwortete wieder mit 503.
- `--network none`: Das Werkzeug braucht kein Netz und kann nichts senden. `/data` ist wie beim Dienst `./data`.
- **„Ablage … ist belegt“ direkt nach `docker compose stop`:** Hat der Dienst seine Sperre `data/.prozess` nicht selbst
  freigegeben (harter Abbruch), sieht das Werkzeug die Sperre eines anderen Rechnernamens (jeder Container hat seinen
  eigenen) und bleibt draußen, solange sie jünger als **45 Sekunden** ist. Dann 45 Sekunden warten und erneut
  aufrufen. Läuft der Dienst in Wahrheit noch, bleibt es bei „belegt“ — dann erst R0. Die Sperre nie von Hand löschen.
- Solange das Werkzeug arbeitet, frischt es die Sperre auf (Puls wie der Server). Ein versehentlich gestarteter
  Dienst sieht das und verweigert den Start.

**Ablauf**

1. **R0 – Anhalten:** `docker compose stop -t 30`.
2. **Prüfen (Trockenlauf, ändert nichts):** `W "$BILD" node /app/werkzeug/ablage-pruefen.mjs [raum]`

   Ohne Raumangabe werden alle Räume geprüft. Gemeldet wird je Raum:
   - jede **unlesbare** Datei: Kern, Altbestand, Scherbe (= ein Monat), Standvermerk, Standzeiger, Journal;
   - jede **fehlende** Datei: ein Kern, wenn es Scherben oder Vermerke des Raums gibt; der Vermerk des aktuellen
     Stands; und jede Scherbe, die der **Bezugsvermerk** nennt, die aber nicht da ist. Bezug ist bei einem gültigen
     Journal dessen Vermerk, sonst der jüngste *lesbare* Vermerk bis zum aktuellen Stand — auf der Platte oder, mit
     `--aus-sicherung`, in der Sicherung. Ein unlesbarer Kern, Zeiger oder aktueller Vermerk verhindert den Abgleich
     also nicht.
   - **„kein vollständiger Abgleich“:** Ist kein Vermerk lesbar, oder nur einer, der älter ist als der aktuelle Stand,
     wären Monate, die danach angelegt wurden, nicht erkennbar. Dann wird der Raum nicht angeglichen (Rückgabe 1).
     Abhilfe: eine Sicherung, die den aktuellen Vermerk enthält (`--aus-sicherung`), oder ausdrücklich
     `--ohne-vermerk <raum>` (Spur `beiseite:<raum>:<zeit>:stand:<raum>:ohne-abgleich` in der Ablage) — dann bleibt ein
     fehlender Monat unerkannt; die Leitung muss den Raum fachlich prüfen. Ein älterer Bezugsvermerk kann eine Scherbe
     nennen, die seitdem bewusst entfernt wurde; sie wird trotzdem als fehlend gemeldet (lieber einmal zu viel).
     Die Scherbenliste der Sicherung selbst ist kein Bezug: Sie enthielte auch Monate, die seit der Sicherung bewusst
     entfernt wurden, und holte sie zurück.
   - darunter jede **andere Datei** der Ablage, an der die nächtliche Sicherung scheitern würde (unten, „Andere
     Dateien“).

   Rückgabe 1 heißt „Unlesbares oder Fehlendes gefunden“, 2 „Fehler“ (Ablage belegt, Sicherung kaputt, Abbruch).

   **Fehlt der Kern oder fehlen Scherben, zuerst klären, ob der Raum gelöscht werden sollte.** Die Raumlöschung
   (`server/lib/raumloeschung.mjs`) entfernt Journal, Scherben, Vermerke und App-Sicherungen zuerst und den Kern erst
   danach. Eine abgebrochene Löschung sieht deshalb genauso aus wie ein Schaden: Scherben „fehlen“, oder der Kern fehlt
   neben übriggebliebenen Vermerken. Sollte der Raum weg, nicht zurückholen, sondern die Löschung in der App wiederholen.

   **Ein Raum wird nur ganz oder gar nicht bearbeitet.** Bliebe nach dem Plan des Werkzeugs auch nur eine Datei des
   Raums offen (nicht in der Sicherung, Kern ohne `--kern-zurueck`, fehlende Scherbe ohne `--fehlende-hinnehmen`),
   fasst es im Raum nichts an und meldet „Raum NICHT angefasst“ (Rückgabe 1). Sonst rechnete der nächste
   Schreibvorgang — das Angleichen ebenso wie der Wiederanlauf des Servers — den Vermerk ohne die offene Scherbe neu,
   und kein späterer Befund fände sie mehr. Die Schalter dürfen deshalb kombiniert werden, damit sich ein Raum in einem
   Lauf vollständig lösen lässt.
3. **Aus der Sicherung zurückholen (erste Wahl für Scherben):** die jüngste *vollständige* Sicherung vor dem Schaden
   holen (wie in §4, Schritte 2–4: proben, `restic restore` nach `~/notfall`), dann zusätzlich einbinden:

        W -v "$S:/s/sicherung:ro" "$BILD" node /app/werkzeug/ablage-pruefen.mjs --aus-sicherung /s/sicherung [raum]

   Die Sicherung wird vorher ganz geprüft (FERTIG, Manifest, Prüfsumme jeder Datei); stimmt etwas nicht, wird nichts
   angefasst.
   - **Scherben** (auch fehlende) werden byte-gleich zurückgeholt. Reihenfolge je Datei: Rückholung daneben schreiben
     und auf die Platte zwingen, die kaputte Datei als Kopie `beiseite:<raum>:<zeit>:<schlüssel>` ablegen, dann
     umbenennen und noch einmal vergleichen. Ein Abbruch (Strg-C, voller Datenträger, Stromausfall) an jeder Stelle
     lässt die alte Datei liegen; der Trockenlauf meldet sie weiter, ein zweiter Lauf macht weiter.
   - **Schreibjournal, Standvermerke und Standzeiger kommen nie aus der Sicherung.** Ein Journal ist der
     Festschreibepunkt eines Schreibvorgangs: Zurückgeholt, legte der nächste Zugriff es über Kern und Scherben, und
     alte Daten überschrieben neuere — ohne dass es jemand merkt. Vermerke und Zeiger sind aus Kern und Scherben
     abgeleitet; ein alter Vermerk verfälschte jeden späteren Abgleich. Das Werkzeug legt sie beiseite und lässt sie
     neu berechnen.
   - **Kern nur mit `--kern-zurueck`** (unten, „Kern aus der Sicherung“). Ohne dieses Flag bleibt er, und das Werkzeug
     nennt die Folgen.
   - **Nach einer vollständigen Wiederherstellung (§4)** beginnen die Standnummern wieder beim Stand der damals
     benutzten Sicherung. Sicherungen, die *nach* dieser, aber *vor* der Wiederherstellung entstanden, gehören zu
     einer verworfenen Folge: gleiche Nummer, anderer Inhalt. Für `--aus-sicherung` deshalb nur die damals benutzte,
     ältere oder nach der Wiederherstellung entstandene Sicherungen verwenden. `ablage-sicherung.mjs wiederherstellen`
     schreibt dafür `data/.wiederhergestellt.json` fort — eine Liste aller Wiederherstellungen (Zeitpunkt und
     Erstellzeit der benutzten Sicherung; nicht in der Sicherung, für die Anwendung unsichtbar).
     `ablage-pruefen.mjs` lehnt eine Sicherung ab, die in die verworfene Folge *irgendeiner* dieser
     Wiederherstellungen fällt (Rückgabe 2, nichts verändert). Ist die Datei vorhanden, aber unlesbar, brechen
     beide Werkzeuge ab (Rückgabe 2) — die Standfolge ist dann nicht prüfbar; Datei sichten, nicht still löschen.
     **Ausweg bei beschädigter Datei** (gilt für `ablage-pruefen` und für beide Wege der Wiederherstellung — auch
     `--ersetzen` lässt Punktdateien im Ziel stehen): bei gestopptem Dienst umbenennen,
     `sudo mv data/.wiederhergestellt.json "data/.wiederhergestellt.kaputt-$(date -u +%Y%m%dT%H%M%SZ)"`; noch
     lesbare Einträge möglichst von Hand in eine neue Datei übertragen
     (`{"wiederherstellungen":[{"zeit":"…","sicherungErstellt":"…"}]}`, Besitz 1000:1000, Modus 600). Geht das
     nicht, prüft das Werkzeug die Standfolge nicht mehr; dann gilt ohne Werkzeugprüfung die Regel „für
     `--aus-sicherung` nur Sicherungen nach der letzten Wiederherstellung verwenden“. Danach wiederherstellen bzw.
     `ablage-pruefen` erneut aufrufen.
     **Bei Weg 1 (neues, leeres `data/`)** die Datei vor dem Wiederherstellen aus dem beiseitegelegten Verzeichnis
     übernehmen, sonst gehen die früheren Einträge verloren:
     `cp -p data.vor-wiederherstellung-<Zeit>/.wiederhergestellt.json data/` (falls vorhanden; Punktdateien
     stören die Prüfung „Ziel leer“ nicht). Wiederherstellungen vor dieser Fassung haben keinen Vermerk — dann gilt
     die Regel ohne Prüfung durch das Werkzeug.
   - **Bezug unvollständig:** Liegt auf der Platte eine Scherbe, die der jüngste lesbare Vermerk nicht kennt (z. B.
     nach Kern- und Vermerkschaden mit gelöschtem Zeiger), ist er älter als das, was geschrieben wurde. Dann wird
     nicht angeglichen (Rückgabe 1), bis eine passende Sicherung oder `--ohne-vermerk <raum>` vorliegt.
   - **Wirkung:** Für den zurückgeholten Monat gilt der Stand der Sicherung; was seitdem in diesem Monat eingetragen
     wurde, fehlt.
4. **Sonst beiseitelegen:** wenn die Datei in keiner Sicherung liegt. Zusammen mit `--aus-sicherung` wird
   zurückgeholt, was in der Sicherung liegt, und nur der Rest beiseitegelegt.

        W "$BILD" node /app/werkzeug/ablage-pruefen.mjs --beiseitelegen [raum]

   Die Rohbytes wandern unverändert in einen Eintrag `beiseite:…`; gelöscht wird nichts.
   - **Scherbe (unlesbar):** **Dieser Monat gilt danach als leer** (Plan-Abweichungen, Ist-Zeiten, Stempel des
     Monats).
   - **Scherbe (fehlend):** `--beiseitelegen` nimmt sie **nie** hin. Ist sie in keiner Sicherung, nur ausdrücklich je
     Raum und Monat — der Raum ist Pflicht:

         W "$BILD" node /app/werkzeug/ablage-pruefen.mjs --fehlende-hinnehmen <raum>:<monat>   # oder <raum>:<betrieb>:<monat>

     Der Monat gilt dann als leer. In der Ablage bleibt eine Spur `beiseite:<raum>:<zeit>:<schlüssel>` mit
     `fehlte: true`, wer (`durch`) und wann (`zeit`).
   - **Vermerk, Zeiger, Journal:** werden neu berechnet. **Ein beiseitegelegtes Journal eines abgebrochenen
     Schreibvorgangs:** Dessen Zieldateien können teils schon geschrieben sein. Beim Angleichen (unten) wird dieser
     Zwischenstand als neuer Stand **festgeschrieben** — ein Eintrag, der von einem Monat in einen anderen wanderte,
     kann in beiden oder in keinem stehen. Den Raum danach fachlich prüfen lassen; im Zweifel stattdessen die
     vollständige Wiederherstellung (§4).
   - **Kern:** Einen unlesbaren Kern legt das Werkzeug **nicht** beiseite. Ohne Kern gäbe es den Raum nicht mehr, und
     eine neue Anlage könnte ihn überschreiben. Hier hilft nur Schritt 3 mit `--kern-zurueck` oder die vollständige
     Wiederherstellung (§4).

   **Stand angleichen:** Nach jeder Änderung an einem Raum (Schritt 3 oder 4) schreibt das Werkzeug dessen Stand
   einmal auf dem gewöhnlichen Weg neu (mit Journal) — **nur**, wenn ein nach allen Änderungen frisch erhobener
   Befund des Raums leer ist und der Abgleich gegen einen lesbaren Vermerk stattgefunden hat (ausgenommen nur der
   fehlende aktuelle Vermerk, den das Angleichen schreibt, und mit `--ohne-vermerk` der fehlende Abgleich). Sonst
   meldet es „Stand NICHT angeglichen“ mit dem, was offen ist (Rückgabe 1). Kern, Vermerk und Zeiger passen dann wieder zu dem, was auf der
   Platte liegt, und die Standnummer zählt weiter: Wer den Raum noch mit einem alten Stand im Browser offen hat,
   bekommt beim Speichern einen Abgleich, statt einen zurückgeholten oder geleerten Monat still zu überschreiben.
5. **Erneut prüfen** (Schritt 2, Rückgabe 0), dann `docker compose up -d --pull never`, anmelden, den Raum öffnen.
6. **Leitung informieren:** welcher Raum, welcher Monat, ob aus der Sicherung (Stand vom …) oder beiseitegelegt
   (Monat leer). Die Leitung prüft den Monat fachlich, trägt Fehlendes nach und bestätigt Ist-Zeiten erneut. Nach einer
   Kern-Rückholung zusätzlich der Text unten.
7. **Eine Sicherung von Hand anstoßen.** Sie muss wieder durchlaufen (Totmannschalter grün). Die `beiseite:`-Einträge
   werden mitgesichert und mit dem Raum gelöscht. Nach Abschluss der Klärung können sie beim Löschen des Raums oder im
   Rahmen der Aufbewahrung verschwinden.

**Kern aus der Sicherung (`--kern-zurueck`).** Der Kern trägt **alle nicht-monatlichen Daten** des Raums: Personen,
Dienstarten, Einheiten, Einstellungen, Zugänge im Betrieb. Wird er aus der Sicherung zurückgeholt, fällt all das auf
den Stand der Sicherung zurück — die Monate (Scherben) aber bleiben auf dem jetzigen Stand. Neuere Monate können dann
auf Personen oder Dienstarten verweisen, die es im Kern nicht mehr gibt (etwa eine nach der Sicherung eingestellte
Person mit Einträgen im laufenden Monat). Deshalb verlangt das Werkzeug das Flag ausdrücklich und gibt die Folgen aus.
Für einen unzerlegten Altbestand (`bestand:<raum>`) gilt dasselbe. Wer das nicht will, nimmt die vollständige
Wiederherstellung (§4) — dann ist alles auf einem Stand, auch die Monate.

*Text für die Leitung nach einer Kern-Rückholung:* „Für den Raum … wurden Personen, Dienstarten, Einheiten und
Einstellungen auf den Stand vom … (Sicherung) zurückgesetzt. Bitte prüfen: Wer wurde seitdem neu angelegt, geändert
oder entfernt? Gibt es Einträge im Plan, die auf eine Person oder Dienstart verweisen, die jetzt fehlt? Fehlendes bitte
neu anlegen. Monatsdaten (Plan, Ist-Zeiten, Stempel) sind nicht zurückgesetzt.“

**Andere Dateien, an denen die Sicherung scheitert.** Das Werkzeug meldet unter „Ablage: … weitere Datei(en)“ jede
Datei außerhalb der Bestände, die die nächtliche Sicherung abbrechen ließe: kein gültiger Umschlag, nicht lesbar
(Dateirechte), fremde Datei oder unerwartetes Verzeichnis in `data/`. Es **fasst sie nicht an** (Rückgabe 1). Je Art:

| Art (Schlüssel/Ort) | Wirkung, wenn sie fehlt | Vorgehen |
|---|---|---|
| App-Sicherung `centric/sicherung:<raum>:…` | Ein Wiederherstellungspunkt in der App fehlt; der Raum selbst ist nicht betroffen. | In Quarantäne verschieben (unten). |
| Konto, Passwort, Mitgliedschaft, Zugangscode, Token (`centric/konto:…`, `pw:…`, `az:…`, `t:…`, `ta:…` u. ä.) | Betroffene können sich nicht anmelden bzw. der Code gilt nicht. | In Quarantäne verschieben; Zugang oder Code in der App neu vergeben bzw. Passwort zurücksetzen. **Nicht** aus einer alten Sicherung zurückholen — das könnte widerrufene Zugänge oder alte Passwörter wiederbeleben. |
| Sitzung `centric-sitzungen/sk:…` | Die Person muss sich neu anmelden. | In Quarantäne verschieben. |
| Protokoll `centric-spur/…` | Lücke im Protokoll. | In Quarantäne verschieben, Lücke im Betriebsprotokoll vermerken. |
| Kalender, Zustellung, Push (`feed:…`, `zustellung:…`, `push:…`) | Wird bei Bedarf neu erzeugt bzw. neu abonniert. | In Quarantäne verschieben. |
| Fremde Datei oder Verzeichnis in `data/` | — | Herkunft klären; in Quarantäne verschieben. |
| Nicht lesbar wegen Dateirechten (`EACCES`) | — | Meist ein Aufruf als root. Besitz zurückgeben: `sudo chown 1000:1000 <datei> && sudo chmod 600 <datei>`, dann erneut prüfen. |

*Quarantäne:* bei gestopptem Dienst neben `data/` einen Ordner `install -d -m 700 quarantaene-$(date -u
+%Y%m%dT%H%M%SZ)` anlegen und die Datei mit `mv` dorthin verschieben. Nichts löschen; den Ordner nach der Klärung wie
eine Sicherung behandeln (er enthält Personaldaten). Danach Schritt 2 (Rückgabe 0) und Schritt 7.

**Warum das Wiederherstellen in der App eine unlesbare Scherbe nicht übergeht:** Das Wiederherstellen ersetzt nur den
*eigenen* Betrieb. Den Rest des Raums übernimmt es aus dem jetzigen Stand, also auch andere Betriebe desselben Raums.
Würde es dabei eine unlesbare Scherbe übergehen, schriebe es den Raum ohne diesen Monat zurück. Trifft es einen
anderen Betrieb, wäre dessen Monat gelöscht, ohne dass jemand es merkt. Außerdem wäre die automatische Sicherung vor
dem Wiederherstellen unvollständig. Deshalb bleibt es bei 503, und der Rückweg ist dieses Werkzeug.

`journal-pruefen.mjs` (nur Journale) wird genauso aufgerufen: `W "$BILD" node /app/werkzeug/journal-pruefen.mjs
[--beiseitelegen] [raum]`. `ablage-pruefen.mjs` deckt Journale mit ab.

## 4b. Wiederherstellen in der App bricht an der Fachprüfung ab (P2-21)

**Woran man es erkennt:** Die Leitung sieht beim Zurückspielen einer App-Sicherung (Einstellungen → Sicherungen) die Meldung **„Fachprüfung nicht fertig geworden“** mit dem Text „Es wurde nichts zurückgespielt. Mit dieser Sicherung bricht ein erneuter Versuch voraussichtlich wieder ab, und jeder Versuch zählt zur Grenze von fünf Wiederherstellungen je Stunde. Bitte den Betreiber verständigen (Notweg über die Ablage).“ (Server: 503, Code `FACHPRUEFUNG_OFFEN`). Im Serverprotokoll steht `wiederherstellen <Marke>: Fachprüfung nicht abgeschlossen`. Zurückgespielt wurde nichts, auch keine Sicherung „vor Wiederherstellung“ angelegt.

Verwandte Meldungen derselben Ansicht:
- **„Abgebrochen, nichts zurückgespielt“** (`WIEDERHERSTELLEN_ZEIT`): Prüfung und Warten auf die Raumsperre dauerten zusammen über 45 s. Der Server hat vor dem Schreiben abgebrochen, später erneut versuchen.
- **„Gerade andere Wiederherstellungen“** (`WIEDERHERSTELLEN_BELEGT`): Im Prozess laufen schon zwei Prüfungen. Der Versuch zählt nicht.
- **„Ergebnis unklar“** (Proxy 502/504): Die Antwort kam nicht an. Neu laden und in der Sicherungsliste nach „automatisch vor Wiederherstellung“ von eben sowie im Änderungsprotokoll nach „wiederhergestellt“ sehen. Seit den Zeitgrenzen (Gesamtgrenze 45 s, Raumsperre bis 15 s) sollte das nicht mehr vorkommen; falls doch, Serverprotokoll prüfen.

**Warum:** Seit P2-21 prüft der Server jede Wiederherstellung wie ein Speichern (Ruhezeit, Schutzregeln, Qualifikation, Mindestbesetzung) und berichtet die Befunde. Die Prüfung hat ein eigenes Zeitbudget von 30 s (`WIEDERHERSTELLEN_GRENZEN`). Zusammen mit dem Warten auf die Raumsperre (bis 15 s) und dem Schreiben bleibt die Antwort so unter der Antwortgrenze des Proxys von 60 s. Weicht die Sicherung sehr stark vom jetzigen Stand ab — etwa eine andere Schichtfolge und an allen künftigen Tagen andere Einteilungen in einem Betrieb mit rund 2 000 Personen; unter Last schon ab etwa 1 000 Personen (Messwerte in `docs/acc45/p2-21-nachweis.md`) —, reicht das Budget nicht. Ein erneuter Versuch mit derselben Sicherung bricht dann wieder ab, und jeder Versuch zählt zur Bremse (fünf Wiederherstellungen je Stunde).

**Was die Leitung selbst tun kann:** eine jüngere Sicherung wählen, die weniger vom jetzigen Stand abweicht (oft genügt die Sicherung „automatisch vor …“ der letzten größeren Änderung).

**Notweg Betreiber (ohne Server-Fachprüfung):** Es gibt keinen Weg, einen einzelnen Betrieb ohne Prüfung zurückzuspielen. Der einzige Weg ohne Fachprüfung ist die vollständige Wiederherstellung der Ablage aus der Sicherung außer Haus (§4). Sie setzt **alle Räume** des Servers auf den Stand des gewählten Snapshots zurück und kommt deshalb nur in Betracht, wenn ohnehin ein Ernstfall vorliegt oder alle betroffenen Kunden zugestimmt haben. Vorher: Snapshot wählen, der zeitlich zur gewünschten App-Sicherung passt; die Befunde zeigt danach die Planprüfung (der Bericht der App fehlt auf diesem Weg). Einen Betreiber-Schalter für die App (Prüfung aussetzen oder Teilbericht statt Abbruch) gibt es nicht; das ist Entscheidungsliste P2-21, Optionen D′/E′.

## 5. Grenzen (ehrlich)

- **Löschschutz:** Der VPS hat Schreibzugriff auf das Repository (für `forget --prune`). Ein Angreifer mit `admin`-Rechten könnte die Sicherungen löschen. Abhilfe (deine Entscheidung): Storage Box mit Snapshots/Unterkonto ohne Löschrecht, S3 mit Object Lock, oder `rest-server --append-only` und Prune von einem zweiten Rechner.
- **Lokale Kopien:** die letzten 2 Sicherungen liegen **unverschlüsselt** unter `~/sicherung/lokal` auf derselben Platte wie die Daten (Modus 700, nur `admin`), solange `LOKAL_VERSCHLUESSELN` nicht `ja` ist (2.10). Sie schützen nicht gegen Plattenverlust und sind für jeden mit `admin`-Zugriff lesbar — wie die Daten selbst.
- **RPO 24 h:** Täglich eine Sicherung; was dazwischen geschieht, ist im Ernstfall verloren.
- **Konsistenz:** Der Server läuft während der Sicherung; das Werkzeug erkennt Änderungen (Nachvergleich) und kopiert geänderte Dateien in bis zu zwölf Runden je Versuch nach (drei Versuche); sonst bricht es ab (Rückgabe 3, nichts angelegt) → Fail-Ping. Eine Sicherung gilt erst, wenn ein vollständiger Durchlauf jede Kopie unverändert bestätigt und ein zweiter nach der Ruhezeit `--ruhe` (Vorgabe 1000 ms) dasselbe zeigt (schließt halbe Transaktionen über Lücken unter dieser Zeit aus). Mit der Vorgabe-Ruhezeit braucht ein Erfolg etwa 1,1 s ohne jeden Schreibvorgang; gemessen (300 Dateien, zufällig verteilte Schreibvorgänge): bei 2/s 5 von 5, bei 4/s 4 von 5, bei 8/s 0 von 5, und ein Fehlschlag dauert dann 30–40 s (Rückgabe 3 → Fail-Ping). Bei dauerhaft mehr als einigen Schreibvorgängen pro Sekunde also in einem ruhigen Fenster sichern oder den Server vorher stoppen (WP-28b/2: `docs/acc45/wp28b2-nachweis.md`; sichere Abhilfe nur mit Schreib-Halt im Server: `docs/acc45/wp28b2-empfehlung-konsistente-sicherung.md`). Mit WP-02 (Raumsperre) seltener.
- **Schreib-Halt (WP-28c):** Ist der Halte-Ordner `<Zustandsverzeichnis>/schreibhalt` vorhanden (der Server legt ihn beim Start an; Host-Pfad Vorgabe `$(dirname CENTRIC_DATEN_PFAD)/zustand/schreibhalt`, abweichend `CENTRIC_SCHREIBHALT_PFAD` in der Konfiguration), bindet `sicherung-ausser-haus.sh` ihn in den Werkzeug-Container ein (`--schreibhalt`, nur dieser Ordner beschreibbar) und das Werkzeug bittet den laufenden Server für den letzten Durchgang um einen kurzen Halt: Neue Schreibvorgänge warten (kein Fehler), laufende Transaktionen laufen zu Ende, dann werden die geänderten Dateien nachkopiert und geprüft. So liegt die Sicherung nie mitten in einer Transaktion, auch unter Dauerlast (Messung `werkzeug/schreibhalt-messung.mjs`, Nachweis `docs/acc45/wp28c-nachweis.md`). Der Halt ist befristet (`CENTRIC_SCHREIBHALT_MAX_MS`, Vorgabe 3000 ms, höchstens 10 s; danach läuft der Server immer weiter); läuft die Frist vor dem Abschluss ab, zählt der Durchgang nicht, am Ende Rückgabe 3 → Fail-Ping. Nach jedem Halt folgt eine Pause mindestens seiner Dauer. Nie gehalten: Lesen, Sitzungs- und Bremsdaten, Einmal-Token-Einträge selbst, Schlüsselepoche/`skbindung`. Kurz verzögert (bis zur Freigabe, höchstens bis zur Frist), nie abgewiesen: alles, was gesicherte Daten schreibt oder eine der Reihen betritt — u. a. Stempel, Speichern, Einlösen von Einladungs-/Rücksetz-Token (token.mjs), Zwei-Faktor-Einrichtung und -Anmeldung auch der Betreiber (zweifaktor.mjs), Protokolleinträge (`centric-spur`). Während eines Halts (typisch 0,1–0,5 s) warten diese entsprechend länger. Freigegeben gilt nur, wenn die Anfrage nachweislich gelöscht wurde; eine fremde oder unlesbare Anfrage beendet den Halt nicht und macht den Durchgang ungültig. Hängt ein Vorgang, endet der Halt nach einem Viertel der Frist unbestätigt; nach zwei unbestätigten Halten sichert der Lauf mit Ruhezeit weiter. Antwortet kein Server (gestoppt), gilt der Weg mit Ruhezeit oben. Das Manifest vermerkt den Weg (`konsistenz`). Wiederherstellen bleibt unverändert (Server steht).
- **Schwund-Prüfung:** erkennt einen großen Rückgang der Dateizahl, nicht inhaltliche Beschädigung bei gleicher Dateizahl. Eine gewollte große Löschung löst einmal Alarm aus (siehe Abschnitt 3).
- **`restic check` liest täglich nur 5 %** der Daten (zufällig, über ~20 Tage etwa alles, ohne Garantie). Die monatliche Probe liest den neuesten Snapshot vollständig.
- **Probe prüft Lesbarkeit, nicht Fachlichkeit:** Bestände setzen sich zusammen, der Server wird healthy; eine Anmeldung prüft sie nicht (kein Netz, keine Zugangsdaten). Mit ihrem leeren Zustandsverzeichnis könnte sie es auch nicht: Die Widerrufbücher fehlen dort, also gilt kein Zugang (fail-closed, gewollt).
- **Pfeffer und Passwort liegen auf dem VPS** (in `.env` bzw. der Passwortdatei). Wer den VPS übernimmt, hat beides. Die Sicherung schützt gegen Verlust und gegen das Speicherziel, nicht gegen einen kompromittierten VPS. Im laufenden Sicherungs-Container steht der Pfeffer zwangsläufig in dessen Umgebung (`docker inspect`), nur dieser Wert.
- **Aufbewahrung** greift nur auf Snapshots mit Host-Kennung `centric` und Tag `centric`; `RESTIC_HOST` nie ändern. Der älteste Snapshot bleibt, solange eine Regel freie Plätze hat (restic ≥ 0.17). Snapshot-Pfade sind absolut (`…/sicherung/lokal/centric-sicherung-<UTC>`); die Probe sucht die Sicherung über `FERTIG`.
- **Bild-Digest:** muss nach jeder Auslieferung nachgezogen werden (2.5); ein entferntes Bild lässt den Lauf laut scheitern (Fail-Ping), nicht still.
- **Zeitzone:** Cron in Systemzeit; die Skripte arbeiten in UTC.

## 6. Nachweis

CI (`betrieb-sicherung.yml`, `deploy/sicherung/ci/ende-zu-ende.sh`) mit echtem Bild, Testdaten über die Anwendungsschicht und lokalem restic-Repository — Einzelheiten und Kennzahlen: [acc45/wp04-nachweis.md](acc45/wp04-nachweis.md).

Lokale, synthetische Wiederherstellungsprobe der Widerrufbuch-Kette (echte Skripte, echtes restic, isolierter Server; maßgeblich die p0r-Variante, Soll 55 von 55, die Originalprobe als Vergleichslauf mit acht dokumentierten Abweichungen): [RESTORE-ANLEITUNG.md](RESTORE-ANLEITUNG.md) §5, Werkzeug `werkzeug/wiederherstellungsprobe/`.

Nicht Teil dieses Pakets: Ausdünnen der In-App-Sicherungen und der Spur. Es gehört zum Datenschutzlauf (F-26, `server/lib/datenschutzlauf.mjs`, [acc45/wp26-nachweis.md](acc45/wp26-nachweis.md)).

## 7. Sicherung der Widerrufbücher (BE-3)

Die Widerrufbücher `zustand/zugang-widerrufe.json` (E-M6), `zustand/konto-widerrufe.json` (BE-1/BE-2) und `zustand/loeschungen.json` (S-4, Löschbuch) liegen bewusst
**nicht** in der Sicherung der Ablage (sie dürfen nie mit `data/` zurückrollen). Sie sichert ein **eigener** Job:
`deploy/sicherung/widerrufbuch-sicherung.sh` — stündlich, eigene Konfiguration (`widerrufbuch.env`, Vorlage
`widerrufbuch.env.beispiel`), **eigenes restic-Repository (Pflicht)** mit eigenem Passwort — nie das der Ablage: das stündliche
`forget --prune`/`check` sperrt das Repository exklusiv, die tägliche Sicherung scheiterte sonst an der Sperre; der
Job vergleicht mit `RESTIC_REPOSITORY` aus `env` (daneben bzw. `~/.config/centric-sicherung/env`) und verweigert
denselben Wert mit Exit 78 —, **restic ≥ 0.16.0** (alle sperrenden Aufrufe mit `--retry-lock 5m`), eigene Sperre `widerrufbuch.lock`, eigene Statusdatei
`widerrufbuch-status.json`, eigener Totmannschalter. Aufbewahrung fest: `--keep-last 200 --keep-daily 90`.

Ablauf je Lauf: Bücher in eine feste Stufe kopieren → letzte Sicherung zurückholen → im Produktionsbild (ohne Netz)
`ablage-sicherung.mjs widerrufbuch-pruefen --zustand <Stufe> --vorher <letzte>`: beide Siegel gültig, gemeinsame
Herkunft, **nichts fehlt** gegenüber der letzten Sicherung → `restic backup --tag widerrufbuch` → `forget --prune` →
Nachweis: `restic check`, Snapshot-Liste, neuen Snapshot zurückholen, bytegleich und Siegel gültig → Status `ok`.
Fehlt etwas (ein älterer, gültig gesiegelter Stand liegt in `zustand/`), endet der Lauf mit **Exit 3, Status
`ruecksprung`, ohne Sicherung** — sonst verdrängte der alte Stand den neuen als „letzten“.

Exit-Codes (eindeutig, Feld `code` der Statusdatei): 0 gut · 1 Fehler · **2 Buch beschädigt oder fremd** (die Prüfung `widerrufbuch-pruefen` liefert 2: Siegel falsch, Datei unlesbar oder Vergleichskopie aus anderer Umgebung; der Job gibt den Code unverändert weiter, Status `fehler`, Schritt `pruefen` bzw. `rueckholung-siegel`, nichts gesichert; `/gesund` nennt „Code 2 (Buch beschädigt oder fremd)“) · **3 nur Rücksprung** · **4 restic
gescheitert** (jeder restic-Code, auch dessen 3 „Snapshot unvollständig“, und die restic-Zeitgrenze) · **5
Vergleichsstand fehlt** · 75 anderer Lauf · 78 Konfiguration (auch Repository der Ablage, restic < 0.16.0) · 124
Zeitgrenze des Prüfcontainers. **Exit 5 / `vergleich-fehlt`:** für `RESTIC_HOST` gibt es keinen Snapshot, aber
Snapshots unter anderer Kennung oder einen früheren Erfolg in der Statusdatei — der Job sichert dann **nicht** ohne
Rücksprungprüfung. `RESTIC_HOST` auf die bisherige Kennung (Feld `host` der Statusdatei) zurücksetzen; nur bei
bewusstem Neubeginn nach Prüfung einmal von Hand `widerrufbuch-sicherung.sh --erster-lauf`.

**Einrichtung (Betreiber, nach Freigabe):** Speicherziel, Zugangsdaten und ein kostenpflichtiger Dienst brauchen die
Freigabe des Betreibers; bis dahin bleibt es bei Platzhaltern und der Handkopie (BEREITSTELLUNG §5.4).

1. Ziel wählen und freigeben — **eigenes Repository ist Pflicht** (z. B. eigenes Unterverzeichnis der Storage Box oder
   eigener Bucket), nie das Repository der Ablage. `restic version` ≥ 0.16.0 sicherstellen.
2. Passwortdatei auf dem VPS ohne Anzeige anlegen — **nur der Betreiber**, mit `geheimnis-anlegen.sh anlegen W`
   (verdeckt `read -rs`, stdin muss ein Terminal sein, genau 40 Buchstaben/Ziffern, direkt Modus 600 ohne Zwischendatei,
   nie überschreiben, W verschieden von K und vom Passwort der Ablage; `gegenprobe W`, `pruefen` zeigen nie einen Wert;
   Betreiberschritte: `acc45/S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md`), Kopie außer Haus im Passwortmanager.
   Dann `widerrufbuch-init.sh` (W63): legt das eigene Repository einmal an (`restic init`, danach `cat config` und
   `check`), nie bei gleichem Repository, gleicher Passwortdatei, gleichem Passwort wie die Ablage oder gleich K, nie ohne
   vergleichbare Konfiguration der Ablage (Code 78); besteht es schon, kein zweites init („BESTEHT“); passt W nicht
   zum vorhandenen Repository: Code 4, nie neu anlegen. Kontrollzeilen `KONTROLLE REPO|GETRENNT|INIT|CHECK`.
3. `cp deploy/sicherung/widerrufbuch.env.beispiel ~/.config/centric-sicherung/widerrufbuch.env && chmod 600 …`,
   Platzhalter ersetzen (Bild-Digest wie in `env`, Repository, Passwortdatei, eigener Ping).
4. Skript nach `~/centric-sicherung/` kopieren (mit `gemeinsam.sh`), einmal von Hand laufen lassen: Exit 0,
   `widerrufbuch-status.json` mit `"ergebnis":"ok"` und `"nachweis":"check+liste+rueckholung+siegel"`; im Log
   „Eigenes Repository: verschieden …“ und „restic X.Y.Z (>= 0.16.0)“.
   **Vor der Aktivierung: Staging-Lauf mit echtem restic ≥ 0.16.0** (offener Punkt B3-8, Übungen in
   `docs/acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md` §6.1 Schritt 4).
5. Crontab-Zeile aus `crontab.beispiel` einkommentieren (stündlich, Minute 17).
6. Statusbereitstellung (seit 18.12.2026, **kein weiterer Mount**): Job und Probe legen eine gesiegelte Projektion ihres Status samt
   beglaubigter Kopien der Bücher unter `<zustand>/sicherung-status/` ab (Werkzeug im Produktionsbild, `ablage-sicherung.mjs
   sicherungsstatus-veroeffentlichen`; `CENTRIC_PFEFFER` aus der `.env`). In der `.env` des Dienstes
   `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS=/zustand/sicherung-status/widerrufbuch-status.json`, Dienst neu starten;
   `/gesund?detail=1` (lokal) zeigt `widerrufbuchsicherung: ok`. Voraussetzung: `CENTRIC_PROD_IMAGE` in `widerrufbuch.env` zeigt
   auf ein Bild mit diesem Werkzeug (Auslieferung ab diesem Stand), die Skripte in `~/centric-sicherung/` sind aktuell, und
   Job und Probe sind danach je einmal gelaufen. Kontrolle auf dem Host:
   `docker run --rm --network none --env-file <nur CENTRIC_PFEFFER> -v <zustand>/sicherung-status:/ziel:ro --entrypoint node <Bild> werkzeug/ablage-sicherung.mjs sicherungsstatus-pruefen --ziel /ziel`
   → Exit 0, `job=ok probe=ok kopien=ok bereit=ja`. Einzelheiten und Grenzen:
   `docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md`.
7. Probe (W65: nicht unter `/tmp`, das andere Benutzer lesen und das ein Neustart leert):
   `P="$(mktemp -d ~/sicherung/wb-probe.XXXXXX)"` (Modus 700), dann
   `restic restore latest --tag widerrufbuch --target "$P"` und
   `widerrufbuch-pruefen --zustand /zustand --vorher "$P"` im Bild → Exit 0; danach `rm -rf -- "$P"`.
   **Warnung zu `--target`:** nur ein frisch angelegter, leerer Ordner — nie `/zustand`, nie `./zustand` oder einen
   anderen Ordner mit Daten (restic schreibt hinein und überschreibt; das Widerrufbuch wird nie zurückgespielt).
   **B8 — Restrisiko (W63-Review, nur dokumentiert):** Der Container läuft als `1000:1000`, der Hostbenutzer `admin` hat
   auf dem VPS üblicherweise dieselbe UID 1000. Ein Prozess im Container, der aus seiner Isolation ausbricht oder eine
   Datei des Hosts eingebunden bekommt, hätte damit die Dateirechte von `admin` — auch auf
   `~/.config/centric-sicherung/*` (Modus 600 schützt nicht gegen dieselbe UID). Gemindert, nicht beseitigt: read-only,
   `cap_drop ALL`, `no-new-privileges`, nur `./data` und `./zustand` eingebunden, nichts aus `~/.config`. Eine eigene UID
   für den Container ist nicht umgesetzt (Restrisiko, bewusst offen; Änderung bräuchte Besitzwechsel von `data/` und `zustand/`).

8. Monatliche Probe `deploy/sicherung/widerrufbuch-probe.sh` (gleiche `widerrufbuch.env`, eigener Check `PROBE_PING_URL`,
   Crontab-Zeile am 5., 04:45 UTC): `check --read-data`, neuester und ältester Snapshot in leere Ordner, sha256-Prüfsummen,
   laufendes Buch enthält alles aus dem neuesten (sonst Exit 3), **Rollback-Gegenprobe** (älterer Stand muss als Rücksprung
   erkannt werden; Status `gegenprobe`). Nur lesend, Sperre des Jobs. Einzelheiten: `acc45/INFRA-VORBEREITUNG-STAGING-BACKUP.md` §5.4.

Optional (nicht umgesetzt, **[unsicher]**): ein systemd-Pfadauslöser auf die Bücher für Sekunden-RPO statt ≤ 1 h.

**Alarm:** `/gesund` (Prüfung `widerrufbuchsicherung`) warnt bei gescheitertem Lauf, `ruecksprung`, letzter Erfolg
älter als **3 h** oder einem Buch, das sich vor mehr als **90 min** geändert hat und seitdem nicht gesichert ist (feste
Grenzen in `server/lib/widerrufbuchsicherung.mjs`, nicht je Betrieb). Das ist **nur eine Warnung**: Eine
ausgefallene Sicherung sperrt keine Anmeldung. Fail-closed (503) bleibt allein bei einem unklaren Buch
(unlesbar, fremd, falsches Siegel, fehlt bei Anker).

**Z10 nur mit geprüfter Sicherung (W51, Betreiberentscheidung 04.12. Nr. 3):** Für den Verlustweg (Z10) und die Anzeige
„betriebsbereit“ in `/einrichten` gilt strenger als `/gesund`: Beide Statusdateien müssen vorliegen und stimmen —
`widerrufbuch-status.json` (`ergebnis` ok, `letzte_erfolgreiche` = `zeit`, höchstens 3 h alt, nicht in der Zukunft,
Snapshot-ID, ≥ 1 Snapshot und Buch, `fehlend` 0, Nachweis `check+liste+rueckholung+siegel`) und daneben
`widerrufbuch-probe-status.json` (`ergebnis` ok, höchstens 35 Tage alt, `live_fehlend` 0, Rollback-Gegenprobe `erkannt`
— nach der Einrichtung also erst, wenn mindestens zwei Snapshots bestehen). Beide tragen `repo` (16 Hex der sha256 von
`RESTIC_REPOSITORY`, nie der Wert) und müssen dasselbe nennen; lief die Probe nach dem letzten Job, muss ihr `neuester`
dessen `snapshot_id` sein. **W63:** Beide tragen `getrennt` = `repo+passwort` (Job und Probe haben Repository und
Passwort mit der Konfiguration der Ablage verglichen, `deploy/sicherung/gemeinsam.sh` `eigenes_repository_pruefen`;
gleich → Code 78, nicht vergleichbar → `ungeprueft`), die Probe zusätzlich `check` = `read-data` und alle drei Bücher
(mit Löschbuch). Fehlt eine oder widerspricht sie sich: Verlustweg 503, Protokoll „Sicherungsnachweis <grund>“, `/einrichten` warnt mit dem Grund
(`server/lib/widerrufbuchsicherung.mjs` `nachweisLage`; `pruefungen/z10-sicherungsnachweis.test.js`). Anmeldungen bleiben
davon unberührt.

**Zurücklegen = vereinigen:** `widerrufbuch-vereinen` bzw. `wiederherstellen --widerrufbuch-kopie`
(BEREITSTELLUNG §5.4). Nie eine Kopie über `zustand/` kopieren. Einzelheiten, Matrix und Restrisiken:
[acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md](acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md).

## Externer Hashketten-Anker-Export für das Regelregister (ID 72, W210 M1)

`deploy/sicherung/regelregister-anker-export.sh` exportiert die geprüfte Kettenspitze aus
`CENTRIC_ZUSTAND/regelregister-anker.json` mithilfe von `werkzeug/regelregister-anker.mjs` in ein separates
Verzeichnis außerhalb von `CENTRIC_DATEN` und `CENTRIC_ZUSTAND` (Vorgabe: `~/sicherung/regelregister-anker`).
Optional kann mit `--restic-konfig` zusätzlich ein Backup mit dem Tag `regelregister-anker` in ein bestehendes
restic-Repository geschrieben werden (ohne `forget`/`prune`). Geerbte restic-/Cloud-Zugangsdaten werden verworfen;
Exit-Codes: `0` OK, `1` Prüffehler, `2` Konfiguration, `3` Abweichung/Rücksprung, `75` Sperre.
Eine auskommentierte Cron-Vorlage (täglich `03:23 UTC` = `04:23 CET` / `05:23 CEST`) liegt in
`deploy/sicherung/crontab.beispiel`; das Skript läuft eigenständig aus `/home/admin/centric-sicherung/`
über das gepinnte App-Image (`werkzeug/regelregister-anker.mjs` im Image, kein Repo-Checkout nötig;
optional mit `--erlaube-leer` bis `regelregister-anker.json` erstmals existiert). `LOESCHWIRKUNG_FREIGEGEBEN` und `REGELREGISTER_WIRKSAM` bleiben davon unberührt (`false`).

## Kontrollierte `CENTRIC_PFEFFER`-Rotation (`hart-schnitt`)

Eine bloße Änderung von `CENTRIC_PFEFFER` in `.env` macht bestehende 2FA-Kapseln, Bücher, Anker und
Wiederherstellungen unbrauchbar. Die Rotation erfolgt ausschließlich offline über
`server/werkzeug/pfeffer-rotieren.mjs` im Modus **`hart-schnitt`**. **`dual-uebergang` (PR-3) ist nicht
aktiviert** und wird vom Werkzeug fail-closed mit Exit `2` abgewiesen.

**Wartungsfenster:** realistisch **60–120 Minuten** einplanen (Stop, Trockenlauf, Backup, Staging-Re-Keying,
Gegenprobe, Pflicht-Folgeläufe der Sicherungen, Neuausstellung der Zugangs-/Wiederherstellungscodes und
Abnahme).

**Voraussetzungen & Geheimnishygiene**
- Dienst **und** alle Sicherungs-/Export-Cronjobs anhalten (`sicherung-ausser-haus.sh`,
  `widerrufbuch-sicherung.sh`, `widerrufbuch-probe.sh`, `regelregister-anker-export.sh`).
- `CENTRIC_PFEFFER_ALT` und `CENTRIC_PFEFFER_NEU` ausschließlich über die Umgebung übergeben — **niemals**
  als CLI-Argument (wird mit Exit `2` abgewiesen). Der neue Pfeffer umfasst mindestens 32 Zeichen und hohe
  Entropie (z. B. `openssl rand -base64 32`).
- Backup-Verzeichnis `<BACKUP_VERZ>` liegt außerhalb von `<DATEN_PFAD>` und `<ZUSTAND_PFAD>`, ist leer und
  wird mit Modus `0700` angelegt (`manifest.json`, `manifest.env`, `SHA256SUMS`, `ROTATION-JOURNAL.json`
  mit Modus `0600`).

**Ablauf**

1. **Trockenlauf (Default, rein lesend, 0 Schreibzugriffe):**

       CENTRIC_PFEFFER_ALT="$ALT" CENTRIC_PFEFFER_NEU="$NEU" \
         node server/werkzeug/pfeffer-rotieren.mjs --trocken --json \
         --daten <DATEN_PFAD> --zustand <ZUSTAND_PFAD>

   Prüft 100 % aller `zweifaktor:*`-Kapseln, alle Bücher/Anker, offene WR-4-Fälle, offene Nachträge/Verwürfe
   und zählt alle 10 Einweg-Bindungsklassen. `trockenAbdruck` (16 Hex) notieren.
2. **Ausführung (`hart-schnitt`, erfordert alle drei Flags):**

       CENTRIC_PFEFFER_ALT="$ALT" CENTRIC_PFEFFER_NEU="$NEU" \
         node server/werkzeug/pfeffer-rotieren.mjs \
         --ausfuehren --modus hart-schnitt --bestaetigung JA \
         --daten <DATEN_PFAD> --zustand <ZUSTAND_PFAD> \
         --backup-dir <BACKUP_VERZ> --env-datei <ENV_DATEI> \
         --trocken-abdruck <ABDRUCK_16HEX>

   Schreibt ausschließlich in Geschwister-Staging-Verzeichnisse, prüft danach vollständig mit `NEU`
   (`pfefferAllePruefen`, Klartext-Fingerabdruck-Gleichheit, Bücher, Anker inkl. Neuverkettung von
   `vertragsannahme-anker.json`), tauscht atomar und rollt bei jedem Fehler nach Beginn des Tauschs
   automatisch auf den Vorzustand zurück.
   Ein erneuter Aufruf mit demselben `(ALT, NEU)` nach erfolgreichem `COMMIT` meldet idempotent
   `bereits-rotiert` (Exit `0`, 0 Schreibzugriffe).
3. **Gegenprobe (mit neuer `.env`, rein lesend):**

       CENTRIC_PFEFFER="$NEU" \
         node server/werkzeug/pfeffer-rotieren.mjs --nur-pruefen --json \
         --daten <DATEN_PFAD> --zustand <ZUSTAND_PFAD>

4. **Pflicht-Folgeläufe mit der neuen `.env` (vor Freigabe für Anmeldungen):**
   - Altes Widerrufbuch-Repository unverändert archivieren; **danach** mit neuer Host-Kennung (z. B.
     `centric-wb-r2`) bzw. neuem Repository: `widerrufbuch-sicherung.sh --erster-lauf`.
   - Unmittelbar anschließend `widerrufbuch-probe.sh` — erneuert die mit `NEU` gesiegelten Dateien unter
     `<ZUSTAND_PFAD>/sicherung-status/` (`0600`); vorher bleibt `CENTRIC_ABLOESEBUCH=true` fail-closed.
   - Vorherigen Export-Verlauf von `regelregister-anker-export.sh` archivieren und mit `NEU` neu
     exportieren sowie gegenprüfen.
   - Erstes Vollbackup und Probe unter `NEU`: `sicherung-ausser-haus.sh`, danach
     `wiederherstellung-probe.sh`.
5. **Nacharbeiten & Einweg-Bindungen (`hart-schnitt`):**
   - Alle `p1:`-Zugangscodes (Betreiber/Rollen), Wiederherstellungscodes und offenen Ersteinrichtungscodes
     sind entwertet und werden frisch ausgestellt; `betreiber-wr4:register` wird geleert (bei aktivem WR-4
     Vertrauenspersonen neu hinterlegen); offline ausgegebene Lohn-Standard-Quittungen neu ausstellen.
   - Bestehende `moduldatenLoeschvermerke` bleiben bewusst unverändert erhalten (`loeschvermerkRotation`),
     sodass In-App-Wiederherstellungen auf Prä-Rotations-Sicherungen fail-closed (`503`) gesperrt bleiben,
     bis sie nach Ablauf ihrer Aufbewahrungsfrist (`90 d`) ausgedünnt sind.
6. **Alt-Pfeffer-Aufbewahrung (Pflicht):**
   `CENTRIC_PFEFFER_ALT` getrennt im Passwortmanager verwahren (z. B. Eintrag „CENTRIC Pfeffer alt
   (Rotation)“), bis **alle** bestehenden `14+` Acronis-Wiederherstellungspunkte, alle `208+`
   Widerrufbuch-Snapshots, alle prä-rotationalen Haupt-`restic`-Snapshots und alle `90 d`-In-App-Sicherungen
   abgelaufen sind. Erst danach endgültig löschen.

**Manueller Rollback**

Bei gestopptem Dienst prüft `--rollback` `SHA256SUMS` sowie Symlink-Freiheit fail-closed und stellt den
byte-identischen Vorzustand von Daten, Zustand und (sofern gesichert) `.env` wieder her:

    CENTRIC_PFEFFER_ALT="$ALT" \
      node server/werkzeug/pfeffer-rotieren.mjs \
      --rollback <BACKUP_VERZ> --bestaetigung JA \
      --daten <DATEN_PFAD> --zustand <ZUSTAND_PFAD> --env-datei <ENV_DATEI>

Eine manipulierte oder unvollständige `SHA256SUMS` führt zum sofortigen Abbruch (Exit `1`), ohne
Daten zu überschreiben.

## S-9 Sicherungsstaffel Variante 1 & OP-10-Faktenstand (01.01.2027)

- **Vorgabe unverändert bis S-2-Erstfreigabe:** `RESTIC_AUFBEWAHRUNG=ist` (7/4/12) und `SICHERUNGS_PLAN` (90 Tage) bleiben produktive Vorgabe; es erfolgt kein automatisches `restic forget --prune` mit verkürzten Werten vor der einmaligen Erstfreigabe (Abschnitt 11 des S-9-Beschlusspakets).
- **Opt-in-Modell Variante 1 (`server/lib/sicherungs-staffel.mjs`, `server/lib/datenschutzlauf.mjs`):** `SICHERUNGS_STAFFEL_VARIANTE_1` / `RESTIC_STAFFEL_VARIANTE_1_OPTIONEN` (`--keep-daily 14 --keep-within-weekly 18d`, 0 monatliche Kundensnapshots), `SICHERUNGS_PLAN_VARIANTE_1` (In-App 30 Tage, auch die 20 neuesten gedeckelt außer der letzten brauchbaren Sicherung mit Alarm), lokale Kopien 7 Tage, Rückwegkopien 14 Tage, Objektversionen 5 Tage, Restore-Temp 24 h.
- **Acronis/IONOS OP-10 (`ACRONIS_IONOS_OP10`):** 14 Versionen / 14 Tage unveränderliche Governance-Sperre, Speicherregion `Europa` (technische Kennungen `BER1-ARP-01`, `FRA2`; keine unbelegte Stadtzuordnung). Offene Anbieterfragen **Q4 und Q5**: `maxEndloeschungBelegt: false`, keine zugesagte 14-/28-/60-Tage-Endlöschfrist.
- **Sperrmerker & Restore-Schutz:** `sperrmerkerMindestTage` (belegte Auslaufzeit + 30 Tage Puffer), `loeschbuchBereinigungsPlan` (nur zusammenhängender Präfix mit Checkpoint, Vollzugsnachweise 3 Jahre + Erforderlichkeitsprüfung), `widerrufbuchMarkerBewertung`, 10-Kategorien-Prüfliste `restoreSchutzCheckliste` inkl. `RESTORE_NEBENABLAGEN`.
- **Freigabevorlage (Abschnitt 11 des S-9-Beschlusspakets):** [acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md](acc45/S9-ERSTFREIGABE-VORLAGE-2027-01-01.md) (und lesend über `GET /api/betreiber/s9-erstfreigabe-vorlage`).
