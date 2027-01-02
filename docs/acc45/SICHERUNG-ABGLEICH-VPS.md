# Sicherungsskripte auf dem VPS abgleichen: fd9dea35 → acc45/steuerung-archiv (W42)

Stand: 04.12.2026 (historisches W42-Ablaufblatt für `fd9dea35 → 1530f4f3`; Doku-Paritätsvermerk Stand `01.01.2027` / Wave 39: Sperren-Koordination, aktuelle 6-Bücher-Liste und historischer Charakter der `1530f4f3`-Prüfsummen ergänzt). Ablaufblatt für den Koordinator. Es werden nur `gemeinsam.sh`, `sicherung-ausser-haus.sh` und
`widerrufbuch-sicherung.sh` ersetzt, die Konfiguration bleibt, wie sie ist. Es wird kein Schalter gesetzt, kein Schlüssel
angelegt und keine Aufbewahrung umgestellt. S-6 (Verschlüsselung), S-2 (Aufbewahrung), die Höchstalter aus W13 und die
Löschbuch-Schalter bleiben aus. Über sie entscheidet der Betreiber.

- Quelle: Commit `1530f4f3` (Zweig `w42/sicherung-abgleich`, Basis `8b9a8d18` aus `acc45/steuerung-archiv`).
  `gemeinsam.sh` und `sicherung-ausser-haus.sh` sind gleich wie in `8b9a8d18`. `widerrufbuch-sicherung.sh` enthält
  dazu eine W42-Korrektur ohne Verhaltensänderung: Shellcheck meldete SC2174, und der CI-Schritt „Shellcheck und Syntax“
  wäre rot geworden. Aus `mkdir -p -m 700` wurde `[[ -d ]] || mkdir -m 700`.
- VPS heute: `~/centric-sicherung/` auf `fd9dea35`, `wiederherstellung-probe.sh` und `hilfen/*` schon auf HEAD (W39/W40).
- Konfiguration: `~/.config/centric-sicherung/env` und `widerrufbuch.env` enthalten keinen der neuen Schlüssel.

## Kernaussage

Ohne neue Variablen bleibt das Verhalten gleich, mit genau drei Ausnahmen. Alle drei schreiben nur oder sind ohne
Wirkung, keine löscht etwas:

1. `widerrufbuch-sicherung.sh` legt nach jedem Erfolg eine Kopie der gesicherten Bücher unter
   `$STATUS_VERZEICHNIS/widerrufbuch-letzte/` ab. Der Ordner ist neu, die Dateien haben Modus 0600 und enthalten nur
   HMAC-Kennungen.
2. `widerrufbuch-sicherung.sh` schreibt je Lauf die Zeile `Hinweis: loeschungen.json fehlt im Zustandsverzeichnis`
   (stündlich, solange das Löschbuch aus ist).
3. `sicherung-ausser-haus.sh` schreibt zwei zusätzliche Felder in `status.json` (`"lokal":"klartext"`,
   `"rueckweg":"aus"`) und hängt `, lokal klartext` an den Text des Erfolgs-Pings.

Dazu kommt ein Randfall, der nur greift, wenn schon Dateien `centric-sicherung-*.tar.gpg` im `LOKAL_ZIEL` liegen
(siehe Vorbedingung V4). Dann dünnt Schritt 7 auch diese auf `LOKAL_BEHALTEN` aus.

Der Nachweis steht im Abschnitt „Lokaler Gleichlauf“.

## Änderungen fd9dea35 → HEAD

| Änderung | Verhalten ohne neue Variablen | Risiko |
|---|---|---|
| `gemeinsam.sh`: `KONFIG_ERLAUBT` um 9 Schlüssel erweitert (`LOKAL_HOECHSTALTER_TAGE`, `RUECKWEG_VERZ`, `RUECKWEG_HOECHSTALTER_TAGE`, `RUECKWEG_BEHALTEN`, `LOKAL_VERSCHLUESSELN`, `KOPIEN_SCHLUESSEL`, `RESTIC_AUFBEWAHRUNG`, `RESTIC_HOECHSTALTER_TAGE`, `RESTIC_TAEGLICH_TAGE`) | Unverändert, die neue Liste umfasst die alte. | Keins. Für den Rückweg wichtig: Die alte `gemeinsam.sh` lehnt jeden neuen Schlüssel mit Exit 78 ab. Solange die Konfiguration keinen enthält, bleibt der Rückweg frei. |
| `gemeinsam.sh`: Vorgaben `LOKAL_VERSCHLUESSELN=nein`, `KOPIEN_SCHLUESSEL=~/.config/…/kopien.schluessel`, `RESTIC_AUFBEWAHRUNG=ist`, 60/14 Tage | `nein` und `ist` entsprechen dem bisherigen Verhalten. Der Schlüsselpfad wird nur gesetzt, nie gelesen. | Keins |
| `gemeinsam.sh` `konfig_pruefen`: neue Prüfungen | Greifen nur bei gesetzten Werten. `LOKAL_VERSCHLUESSELN=nein` prüft nichts, `gpg` wird nur bei `ja` verlangt. | Keins |
| `gemeinsam.sh`: neue Funktion `aufbewahrung_optionen` | `ist` ergibt `--keep-daily 7 --keep-weekly 4 --keep-monthly 12`, genau die bisherigen Argumente. | Keins (restic-Aufrufe gleich, siehe Nachweis) |
| `sicherung-ausser-haus.sh` Schritt 0a „altersgrenzen“ (vor dem Backup) | Wird übersprungen. Er läuft nur mit `LOKAL_HOECHSTALTER_TAGE` bzw. `RUECKWEG_HOECHSTALTER_TAGE`. | Keins. Im Nachweis blieben 40 Tage alte `*.vor-*`-Dateien unberührt. |
| `sicherung-ausser-haus.sh` Schritt 5: `forget "${AUFBEWAHRUNG_OPTS[@]}" --prune` | Dieselben Argumente wie bisher | Keins |
| `sicherung-ausser-haus.sh` Schritt 6a: lokale Kopie verschlüsseln (`kopien-verschluesseln.sh`, gpg) | Wird übersprungen, er läuft nur mit `LOKAL_VERSCHLUESSELN=ja`. | Keins |
| `sicherung-ausser-haus.sh` Schritt 7: zusätzlich `centric-sicherung-*.tar.gpg` auf `LOKAL_BEHALTEN` ausdünnen | **Aktiv, auch ohne Variable.** Ohne S-6 gibt es solche Dateien nicht, dann hat der Schritt keine Wirkung. | Gering, aber dieser Schritt kann löschen. Vorbedingung V4. |
| `sicherung-ausser-haus.sh` Schritt 7: hartes Höchstalter | Wird übersprungen, er läuft nur mit `LOKAL_HOECHSTALTER_TAGE`. | Keins |
| `sicherung-ausser-haus.sh`: `status.json` mit `lokal` und `rueckweg` | Immer, Werte `klartext` und `aus` | Gering. Der Server liest `letzte-erfolgreiche.json`, und die ist unverändert. |
| `sicherung-ausser-haus.sh`: Ergebnis `warnung` mit Ping an `/fail` | Kommt nur nach einem Fehler in 6a oder 0a vor, also nur mit Variablen. | Keins |
| `sicherung-ausser-haus.sh`: Text des Erfolgs-Pings `…, lokal klartext` | Immer | Keins (Healthchecks wertet nur den Endpunkt aus) |
| `widerrufbuch-sicherung.sh`: `BUECHER` um `loeschungen.json` erweitert (S-4); nach W42 auf `HEAD` ergänzt um `ZUSATZ_BUECHER` (`betreiber-wiederherstellungen.jsonl`, `verlust-eingeloest.jsonl`) und `JSON_SET_BUECHER` (`lohnfreigabe-widerruf.json`) | In W42 fehlte `loeschungen.json`, solange das Löschbuch aus war (je Lauf eine Hinweiszeile). Auf aktuellem `HEAD` werden alle **6 Bücher** (`BUECHER` + `ZUSATZ_BUECHER` + `JSON_SET_BUECHER`) gesichert, sobald vorhanden. | Gering |
| `widerrufbuch-sicherung.sh`: Schritt „letzte-kopie“ legt `$STATUS_VERZEICHNIS/widerrufbuch-letzte/` an (je Buch atomar per `rename`) | **Aktiv, auch ohne Variable.** Neuer Ort, wird nur geschrieben. | **Mittel, die riskanteste Änderung.** Liest der Server `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` mit dem Mount `/sicherung-status`, beginnt ab dem ersten Lauf die Rücksprungprüfung des Zustands gegen diese Kopie (Start und `/gesund`). Mit `CENTRIC_ABLOESEBUCH`≠`true` gibt es bei einem Befund nur eine Warnung in `/gesund`. Gesperrt (503) werden nur Ablösebuch und Löschbuch, beide dunkel. Vorbedingung V5. |
| Neue Datei `kopien-verschluesseln.sh` | Wird nicht aufgerufen (nur bei `LOKAL_VERSCHLUESSELN=ja` oder `RUECKWEG_HOECHSTALTER_TAGE`) | Nicht nötig, wird **nicht** kopiert |
| Neue Datei `restic-loeschvorschau.sh` | Wird nie automatisch aufgerufen | Nicht nötig, wird nicht kopiert |
| `deploy/rueckweg-sichern.sh` | Wird von `deploy.sh` aufgerufen, nicht von den drei Skripten | Nicht betroffen |

Neue Werkzeuge, Dateien oder Rechte auf dem VPS braucht es nicht: kein gpg, kein python3, kein neuer Cron-Eintrag,
keine neue Umgebung. `crontab.beispiel` ist unverändert. Ein neuer Dienst wird nicht angesprochen (gleiches Repository,
gleiche Ping-URL).

## Lokaler Gleichlauf (Nachweis)

Werkzeug: `deploy/sicherung/ci/gleichlauf-vps.sh <Repo> fd9dea35 <neues Ausgabeverzeichnis>`. Der Lauf nimmt
**echtes restic 0.18.1** (Prüfsumme wie in `docs/BETRIEB-SICHERUNG.md`) mit lokalen Repositories und das **echte
Werkzeug** `werkzeug/ablage-sicherung.mjs`: Ein docker-Stub startet es mit node 22 und bildet die Volumes als Pfade nach.
Die synthetischen Daten kommen aus `ci/testdaten.mjs` und `ci/widerrufbuch-testdaten.mjs` über die echte
Anwendungsschicht. Datenstände und Widerruf werden einmal erzeugt und für beide Läufe kopiert, damit sie byte-gleich
sind. Die Konfiguration enthält nur Schlüssel aus fd9dea35. Vorab liegen im `LOKAL_ZIEL` zwei 30 Tage alte Kopien und
in einem Anwendungsordner vier 40 Tage alte `*.vor-*`-Dateien.

Gelaufen gegen `8b9a8d18` und, nach der SC2174-Korrektur, gegen `1530f4f3`, beide Male mit demselben Ergebnis.

Ablauf je Variante: Sicherung 1–3 (zwischen den Läufen ändern sich die Daten), Sicherung mit falschem Passwort,
Widerrufbuch-Lauf 1, Widerruf, Widerrufbuch-Lauf 2, `widerrufbuch-probe.sh`.

| Vergleich (normalisiert: Zeiten, Kopienamen, IDs, Größen) | Ergebnis |
|---|---|
| Exit-Codes | gleich: 0, 0, 0, 12, 0, 0, 0 |
| restic-Aufrufe (alle Argumente, auch `forget`) | **GLEICH** |
| docker-Aufrufe (Optionen, Volumes, Werkzeugbefehle) | **GLEICH** |
| Snapshot-Inhalt Ablage (Host, Tags, Pfade, jede Datei mit Hash, Manifest ohne Zeitfelder) | **GLEICH** |
| Snapshot-Inhalt Widerrufbücher | **GLEICH** |
| Gelöschtes je Lauf | gleich: Sicherung 1 und 2 entfernen je eine alte lokale Kopie (`LOKAL_BEHALTEN=2`), sonst nichts. Die `*.vor-*`-Dateien bleiben in beiden Varianten. |
| Lokale Kopien am Ende | gleich (2 Klartext-Verzeichnisse) |
| Logzeilen | gleich bis auf die Zeile `Hinweis: loeschungen.json fehlt` (je Widerrufbuch-Lauf) |
| Dateibestand am Ende | gleich bis auf `status/widerrufbuch-letzte/{konto,zugang}-widerrufe.json` (historischer W42-Lauf `1530f4f3`; auf aktuellem `HEAD` legt `~/sicherung/widerrufbuch-letzte/` bzw. `$STATUS_VERZEICHNIS/widerrufbuch-letzte/` alle vorhandenen der 6 gesicherten Bücher inkl. `loeschungen.json`, `betreiber-wiederherstellungen.jsonl`, `verlust-eingeloest.jsonl`, `lohnfreigabe-widerruf.json` **ohne** `kopien.json` ab; erst die gesiegelte Projektion `<CENTRIC_ZUSTAND>/sicherung-status/widerrufbuch-letzte/` enthält zusätzlich das Siegel-Manifest `kopien.json` = bis zu 7 Dateien) |
| `status.json` | gleich bis auf `"lokal":"klartext","rueckweg":"aus"` |
| Pings (Endpunkte, Reihenfolge) | gleich, Erfolgs-Ping 16 Bytes länger (`, lokal klartext`) |

Randfall `SZENARIO=gpg-reste` (drei `centric-sicherung-*.tar.gpg` liegen vorab im `LOKAL_ZIEL`): Die alte Fassung lässt
sie liegen, die neue entfernt die älteste (`verschlüsselte lokale Kopie entfernt: …`). Sonst ist alles wie oben.

Prüfmodus (siehe unten): Die neue `gemeinsam.sh` nimmt eine Konfiguration ohne neue Schlüssel an (Exit 0, forget-Regel
wie bisher) und ändert nichts. Die alte `gemeinsam.sh` lehnt jeden neuen Schlüssel mit Exit 78 ab. Läuft die tägliche
Sicherung auf dem VPS grün, ist das also schon der Beleg, dass die VPS-Konfiguration keinen neuen Schlüssel kennt.

**Nicht lokal geprüft:**

- `wiederherstellung-probe.sh` mit der neuen `gemeinsam.sh`: Sie braucht Docker und einen Probe-Container, und Docker
  ist hier nicht zugänglich. Laut Diff ändert sich unter ihr nur, was oben in der Tabelle steht.
- Das Produktionsbild: Das Werkzeug lief aus den HEAD-Quellen, nicht aus dem Bild auf dem VPS.
- IONOS Object Storage: Statt S3 lief ein lokales Repository.
- Die tatsächliche VPS-Konfiguration, das Format von `SHA256SUMS` und echte Healthchecks-Pings.
- Wie der laufende Server auf `widerrufbuch-letzte/` reagiert: Das hängt von seiner `.env` und seinen Mounts ab (V5).

## Vorbedingungen (auf dem VPS, nur lesend)

Alle Befehle laufen als `admin`. Pfade gelten für die Vorgaben. Weicht `STATUS_VERZEICHNIS` in einer der beiden
Konfigurationen ab, gilt der Wert von dort.

V1. **Ausgangsstand stimmt:**

    cd ~/centric-sicherung
    sha256sum gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh
    #  69dafa96a32a45bec5bbbe79f7b1ceedf1d57b67348eb06045c7f607e5dfb3bb  gemeinsam.sh
    #  42f97b6e90791c698c47903bbedaed9af30d11bf9c392a1a56f5c0c40553c6f4  sicherung-ausser-haus.sh
    #  ee4887567c3bfb43ddd0cd56407b5c81f61a5f19501cb419b7dbe9ed4712b1e6  widerrufbuch-sicherung.sh
    sha256sum -c SHA256SUMS                      # alles OK
    stat -c '%a %n' gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh   # Modi merken

V2. **Keine neuen Schlüssel in der Konfiguration.** Erwartet wird eine leere Ausgabe:

    grep -E '^(LOKAL_HOECHSTALTER_TAGE|RUECKWEG_[A-Z_]+|LOKAL_VERSCHLUESSELN|KOPIEN_SCHLUESSEL|RESTIC_AUFBEWAHRUNG|RESTIC_HOECHSTALTER_TAGE|RESTIC_TAEGLICH_TAGE)=' \
      ~/.config/centric-sicherung/env ~/.config/centric-sicherung/widerrufbuch.env
    grep -E '^(STATUS_VERZEICHNIS|SPERRDATEI|LOKAL_ZIEL)=' ~/.config/centric-sicherung/env ~/.config/centric-sicherung/widerrufbuch.env

V3. **Kein Lauf aktiv (24/7/365 Sperren-Koordination statt Uhrzeitverbot).** Es gilt kein pauschales Uhrzeit-Sperrfenster um 02:30 UTC oder zur Minute des stündlichen Laufs; maßgeblich sind die `flock`-Sperren `lauf.lock` und `widerrufbuch.lock` (Abschnitt „Austauschen“). `pgrep` prüft vorab informativ, ob gerade ein Lauf aktiv ist:

    crontab -l | grep -n centric-sicherung
    pgrep -af 'sicherung-ausser-haus|widerrufbuch-(sicherung|probe)|wiederherstellung-probe'

V4. **Keine verschlüsselten lokalen Kopien.** Erwartet wird eine leere Ausgabe, sonst Schritt 7 (siehe Tabelle):

    find ~/sicherung/lokal -maxdepth 1 -name 'centric-sicherung-*.tar.gpg'

V5. **Liest der Server die Statusdatei der Widerrufbuch-Sicherung?** Die Ausgabe nur notieren, sie ändert nichts.
`grep -c` gibt nur eine Zahl aus, keinen Wert aus der `.env`:

    # Umgebung des laufenden Containers (deckt .env und compose.override.yml ab; nur Zählwerte):
    docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' centric-dp-web | grep -c '^CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS='
    docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' centric-dp-web | grep -ciE '^CENTRIC_ABLOESEBUCH="?true"?$'   # muss 0 sein
    docker inspect --format '{{range .Mounts}}{{.Destination}} {{end}}' "$(docker compose -f /opt/apps/centric-dienstplanung/compose.yml ps -q | head -n1)"

   Ist die Variable gesetzt und `/sicherung-status` eingebunden, beginnt nach dem ersten neuen Widerrufbuch-Lauf die
   Rücksprungprüfung des Servers. Dann wird `/gesund` vor und nach dem Abgleich angesehen (Schritt E2). Ist
   `CENTRIC_ABLOESEBUCH=true` gesetzt (erwartet 0): **abbrechen und den Betreiber fragen.**

V6. **Zustand der Widerrufs- und Zusatzbücher.** `loeschungen.json` fehlt, solange `CENTRIC_LOESCHBUCH` aus ist. Auf aktuellem `HEAD` umfasst die Sicherung (`deploy/sicherung/widerrufbuch-sicherung.sh`, `server/lib/widerrufbuchsicherung.mjs`) insgesamt **6 Bücher**: `zugang-widerrufe.json`, `konto-widerrufe.json`, `loeschungen.json` (3 Kern-Bücher), `betreiber-wiederherstellungen.jsonl`, `verlust-eingeloest.jsonl` und `lohnfreigabe-widerruf.json`. Weitere Dateien unter `zustand/` sind `widerrufstand-hoechststand.json`, `widerrufstand-protokoll.jsonl`, `widerrufstand-sperre.json` und `schluessel-epoche.json` (bewusst **nie** in der Widerrufbuch-Sicherung). Zu unterscheiden sind die beiden Spiegelordner: `~/sicherung/widerrufbuch-letzte/` (`$STATUS_VERZEICHNIS/widerrufbuch-letzte/`) enthält nur die bis zu 6 kopierten Bücher (**ohne** `kopien.json`), erst `<CENTRIC_ZUSTAND>/sicherung-status/widerrufbuch-letzte/` enthält zusätzlich das Siegel-Manifest `kopien.json` (bis zu 6 Bücher + `kopien.json` = bis zu 7 Dateien):

    ls -l /opt/apps/centric-dienstplanung/zustand/loeschungen.json \
      /opt/apps/centric-dienstplanung/zustand/betreiber-wiederherstellungen.jsonl \
      /opt/apps/centric-dienstplanung/zustand/verlust-eingeloest.jsonl \
      /opt/apps/centric-dienstplanung/zustand/lohnfreigabe-widerruf.json 2>&1

V7. **Letzte Sicherung und letzte Probe grün:** `cat ~/sicherung/status.json ~/sicherung/probe-status.json ~/sicherung/widerrufbuch-status.json`

## Kopieren (nur die drei Dateien)

Lokal, aus einem Checkout mit `1530f4f3`:

    mkdir -m 700 /tmp/w42 && cd /tmp/w42
    git -C <checkout> archive 1530f4f3 deploy/sicherung/gemeinsam.sh deploy/sicherung/sicherung-ausser-haus.sh \
      deploy/sicherung/widerrufbuch-sicherung.sh | tar -x --strip-components=2
    sha256sum gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh     # = neue Werte unten
    scp gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh admin@<vps>:/tmp/

Auf dem VPS bereitstellen, noch ohne Wirkung:

    TS=$(date -u +%Y%m%dT%H%M%SZ); echo "$TS"          # TS notieren, der Rückweg braucht ihn
    cd ~/centric-sicherung
    mkdir -m 700 ".neu-$TS" ".vor-$TS"
    mv /tmp/gemeinsam.sh /tmp/sicherung-ausser-haus.sh /tmp/widerrufbuch-sicherung.sh ".neu-$TS/"
    sha256sum ".neu-$TS/"*                              # = neue Werte unten, sonst Abbruch
    bash -n ".neu-$TS/gemeinsam.sh" && bash -n ".neu-$TS/sicherung-ausser-haus.sh" && bash -n ".neu-$TS/widerrufbuch-sicherung.sh"
    cp -p gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh SHA256SUMS ".vor-$TS/"

**Neue sha256** (Commit `1530f4f3`):

    355404ac3bc0e2405edc4187eae17ca20142b2e07cd6856bae9a0aca4a7b69a8  gemeinsam.sh
    26b50a0f514140941908bb488ff68cbb4d3a5006ac40393e33ca57757d05a1e6  sicherung-ausser-haus.sh
    da1a0b491b85d9d6b4ee1d8775645779549bbf5541e8894ddee6e957f8138f5b  widerrufbuch-sicherung.sh

## Probelauf ohne Wirkung

Weder `sicherung-ausser-haus.sh` noch `widerrufbuch-sicherung.sh` hat einen Trockenlauf oder Prüfmodus. Was ohne Wirkung
geht, ist ein **Konfigurationstest mit der neuen `gemeinsam.sh`** aus `.neu-$TS`. Er liest die Konfiguration, prüft
sie, legt die vorhandenen Statusordner höchstens erneut mit `mkdir -p` an und setzt `chmod 700` (das gilt schon).
Er spricht weder restic noch docker noch das Netz an und nimmt keine Sperre:

    for k in env widerrufbuch.env; do
      bash -c 'set -Eeuo pipefail; . "$1/gemeinsam.sh"; konfig_laden "$2"; konfig_pruefen; aufbewahrung_optionen
               echo "angenommen: forget ${AUFBEWAHRUNG_OPTS[*]}; LOKAL_VERSCHLUESSELN=$LOKAL_VERSCHLUESSELN"' \
        _ "$HOME/centric-sicherung/.neu-$TS" "$HOME/.config/centric-sicherung/$k"; echo "$k: Exit $?"
    done
    # erwartet je Datei: „angenommen: forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12; LOKAL_VERSCHLUESSELN=nein“, Exit 0

Endet ein Lauf mit Exit 78, wird **abgebrochen**. Die Meldung nennt den Grund.

## Austauschen

Während des Austauschs hält man beide Sperren, damit kein Lauf startet. Die Dateien werden per `rename` ersetzt (neue
Inode). Ein trotzdem laufender bash liest dann weiter die alte Datei. Meldet eine der beiden `flock`-Zeilen „SPERRE
BELEGT“, wird **nicht** weitergemacht: Sperren freigeben (`exec 8>&- 9>&-`) und das Ende des Laufs abwarten.

    cd ~/centric-sicherung
    exec 8>>"$HOME/sicherung/lauf.lock";         flock -n 8 || { echo "SPERRE BELEGT — abbrechen"; exec 8>&-; return 1 2>/dev/null || exit 1; }
    exec 9>>"$HOME/sicherung/widerrufbuch.lock"; flock -n 9 || { echo "SPERRE BELEGT — abbrechen"; exec 8>&- 9>&-; return 1 2>/dev/null || exit 1; }
    for f in gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh; do
      install -m "$(stat -c %a "$f")" ".neu-$TS/$f" ".$f.neu" && mv -f ".$f.neu" "$f"
    done
    sha256sum gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh     # = neue Werte

SHA256SUMS nachführen: nur die drei Zeilen ersetzen, alle anderen bleiben.

    for f in gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh; do
      [[ "$(grep -cE "^[0-9a-f]{64}  (\./)?$f\$" SHA256SUMS)" -eq 1 ]] || echo "SHA256SUMS: $f nicht genau einmal — von Hand"
      neu="$(sha256sum "$f" | cut -d' ' -f1)"
      sed -i -E "s#^[0-9a-f]{64}(  (\./)?$f)\$#$neu\1#" SHA256SUMS
    done
    sha256sum -c SHA256SUMS                             # alles OK
    diff ".vor-$TS/SHA256SUMS" SHA256SUMS               # genau drei geänderte Zeilen
    printf '%s W42: gemeinsam.sh, sicherung-ausser-haus.sh, widerrufbuch-sicherung.sh auf 1530f4f3 (Vorstand .vor-%s)\n' "$TS" "$TS" >> HERKUNFT-NACHTRAG
    exec 8>&- 9>&-                                      # Sperren freigeben

Zum Vergleich die erwartete Zeilenliste von `SHA256SUMS` **nach** dem historischen W42-Austausch (**Referenzstand `1530f4f3`, nicht aktueller `HEAD`** — spätere Wave-Änderungen an `gemeinsam.sh`, `sicherung-ausser-haus.sh`, `widerrufbuch-sicherung.sh`, `crontab.beispiel`, `env.beispiel` und `README.md` erzeugen abweichende Prüfsummen; die historischen W42-Werte bleiben unverändert dokumentiert). Sie gilt, wenn die Datei alle Dateien
außerhalb von `ci/` aufführt. Pfadschreibweise und Umfang richten sich nach der Datei auf dem VPS. Neu in W42 waren nur die drei
markierten Werte.

    8d1a1b57d4f86635efa37731b6e331b8703dd4aeae7a8ecd8c4e326f99643dcf  ./README.md                    (fd9dea35)
    541b08273a635669504afdf3305fe01915da919ce82458f9b6e51f51aa1dd32f  ./crontab.beispiel
    0a93f4902eb93760d7c75ea4c38ec55199fd23d7fdd13debd504242d35d45d61  ./env.beispiel                  (fd9dea35)
    355404ac3bc0e2405edc4187eae17ca20142b2e07cd6856bae9a0aca4a7b69a8  ./gemeinsam.sh                  NEU
    8de6a4d7a9a93b59242f20baf46a12bd3a1db60414e1d5fd5fcf4576d21ead3d  ./hilfen/abgleich.mjs           (W40)
    a9182413d8e9eb370fb9acc99b83ae8d94b03a578232b75b441706ca8209840b  ./hilfen/bestaende-zaehlen.mjs  (W40)
    52bdc04a2012bd4985a63799f22b1bb1e7fc2274d7c050c23b5cfe8cacd65baf  ./s3-lifecycle.json.beispiel
    b7b83e48fd76f5148d4adbc27a1d2b2148e26a2a93f50bd2a9200d0fe8ce971c  ./s3-policy-ablage.json.beispiel
    b93acdd7dbb7133a1b50dbad05113c4da3be276b4973ea7b600b8faf3fee4e1a  ./s3-policy-widerrufbuch.json.beispiel
    26b50a0f514140941908bb488ff68cbb4d3a5006ac40393e33ca57757d05a1e6  ./sicherung-ausser-haus.sh      NEU
    bb9f687332e821bdd8a238ba0bc5fd868c49e24a9ac213dadf08af2054742526  ./widerrufbuch-probe.sh
    da1a0b491b85d9d6b4ee1d8775645779549bbf5541e8894ddee6e957f8138f5b  ./widerrufbuch-sicherung.sh     NEU
    d3d84fc9042664892279d716637a9e06cea1a0737d6de65bd000d709b281e181  ./widerrufbuch.env.beispiel
    bbfce7d9248139074a4e8469ff48c549ff67ecf0170098ea490e7752d04c4536  ./wiederherstellung-probe.sh    (W40)

## Echte Sicherung und Wiederherstellungsprobe

E1. **Sicherung außer Haus** von Hand starten (24/7/365 möglich, solange `lauf.lock` frei ist):

    ~/centric-sicherung/sicherung-ausser-haus.sh; echo "Exit $?"                       # 0
    cat ~/sicherung/status.json      # ergebnis ok, schritt fertig, lokal klartext, rueckweg aus
    ls ~/sicherung/lokal             # nur Verzeichnisse centric-sicherung-<UTC>, höchstens LOKAL_BEHALTEN
    grep -E 'älter als|verschlüssel|Rückweg|Altersgrenze' "$(ls -t ~/sicherung/log/sicherung-*.log | head -n1)"   # leer

   Danach das Log neben das vom Vortag legen. Gleich sein müssen die Schritte, die `forget`-Zeilen und
   `lokale Kopie entfernt` (höchstens eine).

E2. Nur falls eingerichtet (historischer Stand VPS 04.12.: **nicht eingerichtet** – keine `widerrufbuch.env`, kein Cron-Eintrag; dann E2 entfällt; aktuellen VPS-Ist-Stand vorab prüfen).
   **Widerrufbuch-Sicherung** von Hand starten (24/7/365 möglich, solange `widerrufbuch.lock` frei ist). Vorher `/gesund` ansehen, wie im
   Betriebshandbuch beschrieben:

    ~/centric-sicherung/widerrufbuch-sicherung.sh; echo "Exit $?"                       # 0
    cat ~/sicherung/widerrufbuch-status.json   # ergebnis ok, nachweis check+liste+rueckholung+siegel
    ls -la ~/sicherung/widerrufbuch-letzte/    # W42: konto-widerrufe.json, zugang-widerrufe.json; aktueller HEAD: bis zu 6 Bücher (inkl. loeschungen.json, betreiber-wiederherstellungen.jsonl, verlust-eingeloest.jsonl, lohnfreigabe-widerruf.json), ohne kopien.json (0600); kopien.json liegt unter <CENTRIC_ZUSTAND>/sicherung-status/widerrufbuch-letzte/ (bis zu 7 Dateien)

   Danach `/gesund` erneut ansehen. Die Prüfung `widerrufbuchsicherung` muss stehen wie vorher. Eine Warnung
   „Rücksprung des Zustands“ oder „Kopie … nicht prüfbar“ heißt: Rückweg, Ordner beiseitelegen (siehe unten), Betreiber
   informieren.

E3. **Wiederherstellungsprobe:**

    ~/centric-sicherung/wiederherstellung-probe.sh; echo "Exit $?"                      # 0
    cat ~/sicherung/probe-status.json          # bestanden, Bestände und Konten wie zuletzt (W40)

   Wahlweise zusätzlich `~/centric-sicherung/widerrufbuch-probe.sh` (Exit 0, „Probe der Widerrufbücher bestanden“).

Danach `.neu-$TS` löschen. `.vor-$TS` bleibt bis zur nächsten erfolgreichen Nachtsicherung liegen.

## Rückweg

Review 04.12. (Opus, unabhängig): keine Blocker/High/Medium; Low 1 (Reihenfolge), Low 2 (Sperre bricht ab), Low 3 (V5 über die Container-Umgebung) und Low 5 (Geltungsbereich, `TS`) hier eingearbeitet; Low 4 (Fehlerfall beim Ablegen der Bücherkopie) betrifft nur die auf dem VPS nicht eingerichtete Widerrufbuch-Sicherung.

Scheitert eine Vorbedingung oder der Prüfmodus **vor** dem Austausch, ist nichts zurückzulegen (`.vor-$TS` enthält dann
nur den unveränderten Stand): abbrechen, `.neu-$TS` beiseitelegen. Der folgende Rückweg gilt, wenn E1, E2 oder E3 **nach**
dem Austausch scheitert. In einer neuen Shell zuerst `TS` wieder auf den Zeitstempel von `.vor-<TS>` setzen.

Reihenfolge (Review 04.12., Low 1): `gemeinsam.sh` **zuletzt** zurücklegen. Sonst ruft eine neue
`sicherung-ausser-haus.sh` in der Lücke Funktionen auf, die die alte `gemeinsam.sh` nicht kennt (Exit 127).

    cd ~/centric-sicherung
    exec 8>>"$HOME/sicherung/lauf.lock";         flock -n 8 || { echo "SPERRE BELEGT — warten"; exec 8>&-; return 1 2>/dev/null || exit 1; }
    exec 9>>"$HOME/sicherung/widerrufbuch.lock"; flock -n 9 || { echo "SPERRE BELEGT — warten"; exec 8>&- 9>&-; return 1 2>/dev/null || exit 1; }
    for f in sicherung-ausser-haus.sh widerrufbuch-sicherung.sh SHA256SUMS gemeinsam.sh; do
      cp -p ".vor-$TS/$f" ".$f.zurueck" && mv -f ".$f.zurueck" "$f"
    done
    sha256sum -c SHA256SUMS                                                             # alles OK
    sha256sum gemeinsam.sh sicherung-ausser-haus.sh widerrufbuch-sicherung.sh           # = alte Werte (V1)
    exec 8>&- 9>&-
    printf '%s W42 Rückweg: drei Dateien und SHA256SUMS aus .vor-%s zurück\n' "$(date -u +%Y%m%dT%H%M%SZ)" "$TS" >> HERKUNFT-NACHTRAG

Die Kopie der Bücher legen die alten Skripte nicht mehr an. Für den alten Zustand legt man sie beiseite, ohne sie zu
löschen. Danach meldet der Server wieder „keine Kopie“, und das ist nur mit `CENTRIC_ABLOESEBUCH=true` ein Fehler:

    [[ -d ~/sicherung/widerrufbuch-letzte ]] && mv ~/sicherung/widerrufbuch-letzte ~/sicherung/.widerrufbuch-letzte.vor-$TS

`status.json` behält die beiden zusätzlichen Felder bis zum nächsten Lauf, das schadet nicht. Den Rückweg schließt ein
Lauf von `sicherung-ausser-haus.sh` ab (Exit 0). Die Konfiguration darf dafür keinen neuen Schlüssel enthalten, sonst
endet die alte `gemeinsam.sh` mit 78.
