# Autonomes Deployment für lokal gebaute Bilder (W226)

Stand 07.12.2026, Zweig `w226/autonomes-deploy`. **Noch nie gegen den VPS gelaufen.** Die Betreiberauflage zu E-8
(„Nachweis der künftigen autonomen Deploymentfähigkeit“) ist damit **vorbereitet, aber nicht erfüllt**.

> **Überholt seit E-DEPLOY-1a (08.12.2026):** `koordinator.sh --pruefen` und `--ausfuehren` sind stillgelegt,
> `vps-deploy.sh` baut nicht mehr und verlangt das Bild des Tors (`CENTRIC_BILD_ID`). Die Abschnitte unten beschreiben
> den früheren Stand; die Schaltlogik ab „Probe auf Kopien“ gilt unverändert.

## 1. Was es schon gab und weiter gilt

| Vorhanden | Verwendung hier |
|---|---|
| `deploy.sh`, `ruecksprung.sh`, `digest-pruefen.sh`, Freigabeliste, GitHub-Weg ([DEPLOY-AUTOMATISIERUNG.md](../DEPLOY-AUTOMATISIERUNG.md)) | Weg für Registry-Digests. Nicht nutzbar, solange F14a (Bau auf dem VPS, Bild-Tag in `compose.override.yml`) gilt. Unverändert. |
| `freigabe-lib.sh` (`compose()`, `env_wert`, Protokoll, Sperrliste), Sperre `.deploy.lock` | wiederverwendet |
| `rueckweg-sichern.sh`, `sicherung/rueckweg-loeschvorschau.sh` | wiederverwendet |
| `haertung-pruefen.sh config/container`, `deploy-smoke.mjs`, `abschalten.sh` (R0) | wiederverwendet |
| `sicherung-ausser-haus.sh`, `wiederherstellung-probe.sh` (installiert in `~/centric-sicherung`) | wiederverwendet |
| Handskripte vom 07.12. (Probe, Wechsel; nur im Sitzungsverzeichnis) | Vorlage, jetzt versioniert in `deploy/autonom/` |

## 2. Ablauf

Auf dem Arbeitsrechner:

    deploy/autonom/koordinator.sh <commit 40 hex>                 # Trockenlauf (Vorgabe): kein fetch, kein ssh, keine bleibende Datei
    CENTRIC_DEPLOY_ZIEL=<ssh-Ziel> deploy/autonom/koordinator.sh <commit> --pruefen      # Quelle übertragen, Trockenlauf auf dem VPS
    CENTRIC_DEPLOY_ZIEL=<ssh-Ziel> deploy/autonom/koordinator.sh <commit> --ausfuehren   # nur mit Freigabezeile

`--pruefen` legt auf dem VPS nur ein neues `~/build-<sha8>.XXXXXX` an. `vps-deploy.sh` ohne `--ausfuehren` liest nur.

| Schritt | Inhalt | Bei Fehler |
|---|---|---|
| 0 | Commit auf `origin/acc45/steuerung-archiv`; Sperrliste dieses Zweigs gültig und ohne den Commit; gültige Freigabezeile; `git archive`, Prüfsumme auf beiden Seiten; nach dem Trockenlauf auf dem VPS: Commit ist weder der laufende noch ein Vorfahre davon | nichts verändert (4) |
| 1 Vorprüfung | Dateien, Werkzeuge, Pfeffer und Proxyliste gesetzt, genau eine `image: centric-dp:<tag>`-Zeile, altes Bild lokal und laufend, Dienst healthy und öffentlich ok, `CENTRIC_PROD_IMAGE` = laufendes Bild, Härtung, Platz, Sperre; Sperrliste auf dem VPS gültig, Commit und Rückwegbild nicht gesperrt, auf den Commit noch nie umgeschaltet | 4 |
| 2 Bau | nur aus dem geprüften Archiv in ein leeres Verzeichnis; Revision-Label = Commit; vorhandenes Tag mit anderer Revision wird nicht überschrieben; gesperrte Bild-ID bricht ab | 4 |
| 3 Probe auf Kopien | neues Bild, danach altes Bild auf demselben Stand (Rückwegtauglichkeit), ohne Netz, gehärtet; Wartezeit bis 120 s (`.prozess`); Smoke, alle Bestände lesbar, Log, Exit 0; Kopien werden entfernt | 4 |
| 4 Sicherung | Sicherung außer Haus und Wiederherstellungsprobe | 4 |
| 5 Rückwegsatz | Dienst anhalten; `.vor-<ST>` (700/600) mit `data`, `zustand`, `.env`, Override; Summenvergleich | alter Stand wird gestartet (4, sonst 8) |
| 6 Wechsel | nur die image-Zeile; `haertung config`; Vermerk in `deploy-verwendet.txt`; `up --pull never --force-recreate` | vor `up`: alter Stand; ab `up`: Rückweg |
| 7 Nachprüfung | healthy, Bild-ID, `haertung container`, Smoke, öffentlich `/gesund` und Startseite, Log, keine Neustarts | **automatischer Rückweg** (1); nicht sicher: R0 bzw. sofort nachsehen (8) |
| 8 danach | `CENTRIC_PROD_IMAGE` umstellen, Sicherung und Probe; verschlüsselte Fassung des Rückwegsatzes, falls der Kopienschlüssel besteht; Löschvorschau | Bild bleibt, Nacharbeit (3) |

Der Rückweg setzt **nur `compose.override.yml`** zurück. `data/`, `zustand/` und `.env` werden nie zurückgespielt; das alte
Bild liest den Stand weiter, den die Probe in Schritt 3 vorab geprüft hat. Anders als `deploy.sh` verweigert dieser Weg den
Rückweg nicht, wenn das neue Bild schon geschrieben hat. Ändert eine Version das Ablageformat, ist er vorher neu zu bewerten.

**Signale.** `INT`/`TERM` an den Prozess **auf dem VPS** (Strg-C in einer dortigen Shell, `kill`) lösen denselben Rückweg
aus; `HUP` und `PIPE` werden ignoriert. Strg-C **am Arbeitsrechner** beendet nur das lokale Skript und `ssh`: Der Lauf auf
dem VPS erfährt davon nichts und geht weiter, sein Zustand ist dann unbekannt (Protokoll auf dem VPS lesen, nicht blind
wiederholen). Dass `sshd` ohne Terminal kein Signal schickt und `logind` (`KillUserProcesses`) den Prozess nicht beendet,
ist auf dem echten VPS **nicht belegt**.

**Sperrliste.** `FREIGEGEBENE-IMAGES.md` und die in `freigabe-lib.sh` eingebauten Sperren. Der Koordinator liest die Fassung
des Zielzweigs, `vps-deploy.sh` die Kopie neben `compose.yml`. Fehlt sie, ist sie leer oder ungültig, wird nicht
ausgeliefert. Die Kopie auf dem VPS muss vorhanden sein (vor dem ersten Einsatz prüfen) und wird nicht automatisch
nachgeführt. Gesperrt ist genau der genannte Commit, nicht seine Nachfolger.

**Rückwegsatz (F14d).** `.vor-<ST>` mit Verzeichnissen 700 und Dateien 600; Frist `CENTRIC_RUECKWEG_FRIST_TAGE` (14, wie die
Vorgabe der Löschvorschau), im Protokoll genannt. Besteht `~/.config/centric-sicherung/kopien.schluessel`, legt Schritt 8
zusätzlich `*.vor-<ST>.tar.gpg` an und prüft sie gegen den Klartext. Der Schlüssel wird nie automatisch angelegt.
**Offen:** Das Skript löscht nichts, auch nicht nach Fristablauf, weil F14d jede Löschung an Sicherungsnachweise **und die
Freigabe des Betreibers** bindet. Klartextsätze mit `.env` (Pfeffer) und Personendaten sammeln sich also weiter an, bis
der Betreiber löscht oder F14d ändert. Ohne Kopienschlüssel, nach einem Rückweg (Exit 1/8) und nach einem Abbruch beim
Anhalten (Exit 4/8) gibt es nur die Klartextfassung. Die verschlüsselten Kopien räumt ebenfalls niemand automatisch.

**Protokoll:** `<app>/deploy-protokoll-<ST>.txt` mit Commit, Archivsumme, Basisbild, Bild-IDs, „Registry-Digest: keiner“,
Schrittergebnissen. Keine Werte der `.env`, keine Logzeilen. Ausgaben der Unterprogramme: `~/deploy-logs/` (600).

## 3. Freigabe

**Dies ist KEINE technische Durchsetzung.** Die Prüfungen schützen gegen Versehen, nicht gegen Fehlverhalten,
Fehlbedienung oder eingeschleuste Anweisungen. Die Entscheidung über ein erzwungenes Freigabetor ist offen
([E-DEPLOY-1](FREIGABE-INFRASTRUKTUR-2026-12-07.md)); es ist hier **nicht** gebaut. Bis dahin: kein autonomer
Produktionseinsatz.

`--ausfuehren` verlangt in einer Datei `docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md` (nur direkt in diesem Ordner) auf dem
Zielzweig genau die Zeile

    DEPLOY-FREIGABE: <commit 40 hex> bis=JJJJ-MM-TT

Widerruf: `DEPLOY-FREIGABE-WIDERRUF: <commit>`. Die Zeile steht für die Freigabe des Betreibers **und** den bestandenen
Volllauf auf genau diesem Commit (E-8 Schritt 4a); das Skript prüft den Volllauf nicht selbst.

| Grenze | Wirkung | Was sie nicht leistet |
|---|---|---|
| `bis=` höchstens 72 h voraus (heute bis übermorgen, UTC) | weiter entfernte Daten gelten nicht | geprüft wird gegen den Zeitpunkt des Laufs, nicht der Ausstellung: Eine vordatierte Zeile wird erst kurz vor ihrem Datum gültig |
| einmalige Verwendung (`deploy-verwendet.txt` auf dem VPS, geschrieben vor dem Start) | auch nach einem Rückweg kein zweiter Lauf desselben Commits; neu nur, wenn jemand die Zeile in der Datei entfernt | die Datei ist für `admin` schreibbar |
| kein Vorfahre des laufenden Commits | kein Zurücksetzen auf Älteres über den Koordinator; unbekannter laufender Commit bricht ab | `vps-deploy.sh` direkt aufgerufen kennt keine Git-Geschichte und prüft das nicht |
| Sperrliste | gesperrte Commits und Bilder werden nicht ausgeliefert | siehe §2 |

Weiter gilt: Wer auf den Zweig schreiben darf (auch der Agent selbst), kann die Freigabezeile setzen; es gibt keine Bindung
an Urheber oder Signatur; `vps-deploy.sh` prüft keine Freigabezeile und lässt sich auf dem VPS direkt aufrufen; wer als
`admin` angemeldet ist, kommt auch ohne Skript an Docker. „Autonom“ heißt: keine Handlung des Betreibers während des
Laufs, nicht ohne Freigabe. Der Zweig mit der Freigabezeile liegt zwangsläufig nach dem freigegebenen Commit;
ausgeliefert wird der genannte Commit.

## 4. Belegt

- `pruefungen/w226-autonomes-deploy.test.js` mit Attrappen für `docker`, `curl`, `ssh` und die Sicherungsskripte
  (`haertung-pruefen.sh` und `abschalten.sh` laufen echt): Trockenläufe ändern nichts; Abbrüche vor dem Wechsel lassen den
  Dienst unberührt; jede fehlgeschlagene Nachprüfung und ein Abbruchsignal lösen den Rückweg aus; `zustand/` und `data/`
  bleiben dabei stehen; gescheiterter Rückweg führt zu R0; Freigabe fehlt, abgelaufen, zu weit voraus, widerrufen, fremd
  oder Commit gesperrt: kein `ssh`. Die Verschlüsselung des Rückwegsatzes läuft in der Prüfung mit echtem `gpg`.
- Lokal mit dem echten Server (synthetisch, leerer Datenbestand): Bereitschaftsmeldung, `deploy-smoke.mjs` und das Logmuster
  passen zusammen (0 Treffer, Exit 0). `bestand-lesen.mjs` läuft gegen die echte Ablage.
- Der Ablauf selbst wurde am 07.12. von Hand erfolgreich durchgeführt ([E8-PROTOKOLL](E8-PROTOKOLL-2026-12-07.md)).
  Das belegt das Vorgehen, **nicht** diese Skripte.
- Mit echtem Docker auf einem Wegwerf-Runner (W234, Zweig `w226/docker-erprobung`, synthetische Daten, restic lokal,
  [Lauf 47778146541](https://github.com/rinats-png/dienstplaner/actions/runs/47778146541)): Trockenlauf; Erfolg; ungesundes
  Bild mit Rückweg; `SIGTERM` in „angehalten“ und „gewechselt“; gesperrter Commit und gesperrtes Rückwegbild; zweiter Lauf
  desselben Commits. Fachbestand und `zustand/` blieben gleich; ausgenommen die zwei Laufvermerke, die der Server bei jedem
  Start selbst schreibt (`aufraeumen:letzter`, `datenschutzlauf:letzter`). Nicht der VPS: kein Caddy, kein `ssh`.
- Dabei festgestellt: `compose.yml` verlangt `IMAGE_DIGEST` auch bei überschriebenem Bild. Die `.env` muss die Zeile
  enthalten, sonst bricht schon die Vorprüfung ab. Der Rückweg nach `SIGTERM` in „gewechselt“ dauerte rund 80 s
  (Ursache nicht untersucht).

## 5. Weiter beim Betreiber

- Freigabe je Auslieferung (Abschnitt 3) und Entscheidung, ob die Freigabezeile als Form genügt.
- Modulprüfung mit Verwalterschlüssel und zweitem Faktor (verdeckte Eingabe, F14b; W-5 offen).
- Anmeldung in der Betreiberkonsole und die angemeldeten Teile der [Live-Prüfliste](LIVE-PRUEFLISTE-NACH-E8.md).
- Zugangserneuerung, Schlüsselverwahrung, `sudo`, Änderungen an `.env`, Caddy oder `compose.yml`, Schalteraktivierung.
- Löschen alter `.vor-<ST>`-Sätze, Kopien und Sicherungen (F14d); Anlegen und Verwahren des Kopienschlüssels.
- Entscheidung E-DEPLOY-1.

## 6. Fehlender Nachweis (in dieser Reihenfolge)

1. Review (Opus, sicherheitskritisch) und Integration.
2. Mit Freigabe für die VPS-Berührung: `--pruefen` gegen den VPS. Prüft `ssh`-Zugang ohne Rückfrage, Pfade, Werkzeuge und
   die Annahme `CENTRIC_PROD_IMAGE=<Bild-ID>`.
3. Mit Deploy-Freigabe: ein echter `--ausfuehren`-Lauf ohne Handeingriff, mit Protokoll. Erst damit ist die Auflage belegt.
4. Offen bleibt: `deploy-smoke.mjs` in der Probe mit der produktiven `.env`.

## 7. Grenzen

- `kill -9`, Neustart des Servers oder Ausfall von Docker mitten im Lauf: kein automatischer Rückweg, Probekopien in
  `~/deploy-arbeit.*` können liegen bleiben (enthalten Daten; entfernen). Von Hand: Override aus `.vor-<ST>`, Container neu
  erzeugen ([ABLAUF-E8-DEPLOY](ABLAUF-E8-DEPLOY.md), Compose-Aufruf); `zustand/` nie zurücksetzen.
- Exit 8 oder verlorene Verbindung: Protokoll lesen, nicht blind wiederholen.
- Nicht geprüft werden: neue Schalternamen in der `.env` (4h), Caddy-Log, Datenabgleich nach dem Wechsel, die
  Zugangskontrolle (`zugaenge-kontrolle.mjs`) in der Probe, fachliche Funktionen.
- Ein vorbestehend auffälliges `/gesund` (auch „warnung“) verhindert die Auslieferung; das ist gewollt.
- `~/build-*`, `~/deploy-logs`, `.vor-<ST>`, `*.vor-<ST>.tar.gpg` und alte Bilder sammeln sich an; nichts wird automatisch
  gelöscht.
- Der laufende Commit stammt aus dem Revision-Label bzw. dem Tag des Bilds. Zwischen Trockenlauf und Ausführung wird er
  nicht erneut mit der Git-Geschichte verglichen.

## 8. Modulprüfung vor dem Wechsel (Bewertung, nicht gebaut)

Frage: Kann `werkzeug/modulpruefung.mjs` vor dem Wechsel gegen das neue Bild laufen, ohne Netz, mit leerer Ablage und
Wegwerf-`CENTRIC_ADMIN`? **Nach Lage des Quelltexts ja; mit Docker nicht erprobt.**

- Das Werkzeug lässt `CENTRIC_ADMIN` aus der Umgebung nur gegen eine lokale Basis zu. Ein Lauf per `docker exec` im
  Probecontainer gegen `http://127.0.0.1:3000` ist lokal; `--network none` lässt die Schleifenadresse bestehen.
- `pruefungen/w64-modulpruefung.test.js` prüft diese Lage ohne Docker: frischer Server, Wegwerf-Ablage, synthetischer
  Verwalterschlüssel und Pfeffer; erwartet werden 106 bestanden, 2 übersprungen (in diesem Paket nicht erneut ausgeführt).
- Dem Bild fehlen `werkzeug/modulpruefung.mjs`, `werkzeug/verdeckte-eingabe.mjs` und `src/module/index.js`
  (`.dockerignore`, `Dockerfile`; `betreiber-faktor-vorlauf.mjs` und `server/lib` sind enthalten). Sie lassen sich aus dem
  geprüften Quellarchiv einzeln lesend an ihre Pfade unter `/app` einhängen; das Bild muss nicht geändert werden. Offen:
  ob das Einhängen mit `--read-only` so funktioniert und ob die Rechte für uid 1000 reichen.
- Aufbau: eigener Container, **nicht** die Probe aus Schritt 3. Keine produktive `.env`, keine Datenkopie; `CENTRIC_DATEN`
  und `CENTRIC_ZUSTAND` als `tmpfs` (für uid 1000 schreibbar), `CENTRIC_ADMIN` und `CENTRIC_PFEFFER` je Lauf zufällig,
  `NODE_ENV=production`, `--zustand` unter `/tmp`. Danach Container entfernen. Die Schlüssel stehen in `docker inspect`
  dieses Containers; sie sind wertlos, sobald er weg ist.
- Aussage: fachliche Abnahme des Bildes (Module, Rechte, Isolation, Schalter) mit Vorgabeschaltern. **Nicht** abgedeckt:
  die produktiven Schalter und Daten, Caddy, Browserbedienung („Maske“ prüft nur Registrierung und Startseite), die
  Produktion nach dem Wechsel.
- Aufwand grob ein halber Arbeitstag mit Prüfungen; vorher einmal lokal mit echtem Docker erproben (auch Laufzeit und
  Wartezeiten durch die Anfragebremse). Abbruchregel: Ein Exit ungleich 0 beendet die Auslieferung vor dem Anhalten (4).
