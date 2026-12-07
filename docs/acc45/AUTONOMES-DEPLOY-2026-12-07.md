# Autonomes Deployment für lokal gebaute Bilder (W226)

Stand 07.12.2026, Zweig `w226/autonomes-deploy`. **Noch nie gegen den VPS gelaufen.** Die Betreiberauflage zu E-8
(„Nachweis der künftigen autonomen Deploymentfähigkeit“) ist damit **vorbereitet, aber nicht erfüllt**.

## 1. Was es schon gab und weiter gilt

| Vorhanden | Verwendung hier |
|---|---|
| `deploy.sh`, `ruecksprung.sh`, `digest-pruefen.sh`, Freigabeliste, GitHub-Weg ([DEPLOY-AUTOMATISIERUNG.md](../DEPLOY-AUTOMATISIERUNG.md)) | Weg für Registry-Digests. Nicht nutzbar, solange F14a (Bau auf dem VPS, Bild-Tag in `compose.override.yml`) gilt. Unverändert. |
| `freigabe-lib.sh` (`compose()`, `env_wert`, Protokoll), Sperre `.deploy.lock` | wiederverwendet |
| `haertung-pruefen.sh config/container`, `deploy-smoke.mjs`, `abschalten.sh` (R0) | wiederverwendet |
| `sicherung-ausser-haus.sh`, `wiederherstellung-probe.sh` (installiert in `~/centric-sicherung`) | wiederverwendet |
| Handskripte vom 07.12. (Probe, Wechsel; nur im Sitzungsverzeichnis) | Vorlage, jetzt versioniert in `deploy/autonom/` |

## 2. Ablauf

Auf dem Arbeitsrechner:

    deploy/autonom/koordinator.sh <commit 40 hex>                 # Trockenlauf (Vorgabe): kein fetch, kein ssh, keine Datei
    CENTRIC_DEPLOY_ZIEL=<ssh-Ziel> deploy/autonom/koordinator.sh <commit> --pruefen      # Quelle übertragen, Trockenlauf auf dem VPS
    CENTRIC_DEPLOY_ZIEL=<ssh-Ziel> deploy/autonom/koordinator.sh <commit> --ausfuehren   # nur mit Freigabezeile

`--pruefen` legt auf dem VPS nur ein neues `~/build-<sha8>.XXXXXX` an. `vps-deploy.sh` ohne `--ausfuehren` liest nur.

| Schritt | Inhalt | Bei Fehler |
|---|---|---|
| 0 | Commit auf `origin/acc45/steuerung-archiv`; gültige Freigabezeile; `git archive`, Prüfsumme auf beiden Seiten | nichts verändert (4) |
| 1 Vorprüfung | Dateien, Werkzeuge, Pfeffer und Proxyliste gesetzt, genau eine `image: centric-dp:<tag>`-Zeile, altes Bild lokal und laufend, Dienst healthy und öffentlich ok, `CENTRIC_PROD_IMAGE` = laufendes Bild, Härtung, Platz, Sperre | 4 |
| 2 Bau | nur aus dem geprüften Archiv in ein leeres Verzeichnis; Revision-Label = Commit; vorhandenes Tag mit anderer Revision wird nicht überschrieben | 4 |
| 3 Probe auf Kopien | neues Bild, danach altes Bild auf demselben Stand (Rückwegtauglichkeit), ohne Netz, gehärtet; Wartezeit bis 120 s (`.prozess`); Smoke, alle Bestände lesbar, Log, Exit 0; Kopien werden entfernt | 4 |
| 4 Sicherung | Sicherung außer Haus und Wiederherstellungsprobe | 4 |
| 5 Rückwegsatz | Dienst anhalten; `.vor-<ST>` (700/600) mit `data`, `zustand`, `.env`, Override; Summenvergleich | alter Stand wird gestartet (4, sonst 8) |
| 6 Wechsel | nur die image-Zeile; `haertung config`; `up --pull never --force-recreate` | vor `up`: alter Stand; ab `up`: Rückweg |
| 7 Nachprüfung | healthy, Bild-ID, `haertung container`, Smoke, öffentlich `/gesund` und Startseite, Log, keine Neustarts | **automatischer Rückweg** (1); nicht sicher: R0 bzw. sofort nachsehen (8) |
| 8 danach | `CENTRIC_PROD_IMAGE` umstellen, Sicherung und Probe | Bild bleibt, Nacharbeit (3) |

Der Rückweg setzt **nur `compose.override.yml`** zurück. `data/`, `zustand/` und `.env` werden nie zurückgespielt; das alte
Bild liest den Stand weiter, den die Probe in Schritt 3 vorab geprüft hat. Anders als `deploy.sh` verweigert dieser Weg den
Rückweg nicht, wenn das neue Bild schon geschrieben hat. Ändert eine Version das Ablageformat, ist er vorher neu zu bewerten.

Signale (Strg-C, `kill`) lösen denselben Rückweg aus; eine abgerissene SSH-Verbindung bricht den Lauf nicht ab.

**Protokoll:** `<app>/deploy-protokoll-<ST>.txt` mit Commit, Archivsumme, Basisbild, Bild-IDs, „Registry-Digest: keiner“,
Schrittergebnissen. Keine Werte der `.env`, keine Logzeilen. Ausgaben der Unterprogramme: `~/deploy-logs/` (600).

## 3. Freigabe

`--ausfuehren` verlangt in einer `docs/acc45/ENTSCHEIDUNG-BETREIBER-*.md` auf dem Zielzweig genau die Zeile

    DEPLOY-FREIGABE: <commit 40 hex> bis=JJJJ-MM-TT

Widerruf: `DEPLOY-FREIGABE-WIDERRUF: <commit>`. Die Zeile steht für die Freigabe des Betreibers **und** den bestandenen
Volllauf auf genau diesem Commit (E-8 Schritt 4a); das Skript prüft den Volllauf nicht selbst. Sie ist eine nachvollziehbare
Aufzeichnung, **keine technische Sperre**: Wer auf den Zweig schreiben darf, kann sie setzen, und `vps-deploy.sh` lässt sich
auf dem VPS auch direkt aufrufen. „Autonom“ heißt: keine Handlung des Betreibers während des Laufs, nicht ohne Freigabe.
Der Zweig mit der Freigabezeile liegt zwangsläufig nach dem freigegebenen Commit; ausgeliefert wird der genannte Commit.

## 4. Belegt

- `pruefungen/w226-autonomes-deploy.test.js` mit Attrappen für `docker`, `curl`, `ssh` und die Sicherungsskripte
  (`haertung-pruefen.sh` und `abschalten.sh` laufen echt): Trockenläufe ändern nichts; Abbrüche vor dem Wechsel lassen den
  Dienst unberührt; jede fehlgeschlagene Nachprüfung und ein Abbruchsignal lösen den Rückweg aus; `zustand/` und `data/`
  bleiben dabei stehen; gescheiterter Rückweg führt zu R0; Freigabe fehlt, abgelaufen, widerrufen, fremd: kein `ssh`.
- Lokal mit dem echten Server (synthetisch, leerer Datenbestand): Bereitschaftsmeldung, `deploy-smoke.mjs` und das Logmuster
  passen zusammen (0 Treffer, Exit 0). `bestand-lesen.mjs` läuft gegen die echte Ablage.
- Der Ablauf selbst wurde am 07.12. von Hand erfolgreich durchgeführt ([E8-PROTOKOLL](E8-PROTOKOLL-2026-12-07.md)).
  Das belegt das Vorgehen, **nicht** diese Skripte.

## 5. Weiter beim Betreiber

- Freigabe je Auslieferung (Abschnitt 3) und Entscheidung, ob die Freigabezeile als Form genügt.
- Modulprüfung mit Verwalterschlüssel und zweitem Faktor (verdeckte Eingabe, F14b; W-5 offen).
- Anmeldung in der Betreiberkonsole und die angemeldeten Teile der [Live-Prüfliste](LIVE-PRUEFLISTE-NACH-E8.md).
- Zugangserneuerung, Schlüsselverwahrung, `sudo`, Änderungen an `.env`, Caddy oder `compose.yml`, Schalteraktivierung.
- Löschen alter `.vor-<ST>`-Sätze, Kopien und Sicherungen (F14d).

## 6. Fehlender Nachweis (in dieser Reihenfolge)

1. Review (Opus, sicherheitskritisch) und Integration.
2. Mit Freigabe für die VPS-Berührung: `--pruefen` gegen den VPS. Prüft `ssh`-Zugang ohne Rückfrage, Pfade, Werkzeuge und
   die Annahme `CENTRIC_PROD_IMAGE=<Bild-ID>`.
3. Mit Deploy-Freigabe: ein echter `--ausfuehren`-Lauf ohne Handeingriff, mit Protokoll. Erst damit ist die Auflage belegt.
4. Ein Rückweg mit echtem Docker (etwa auf einem Staging- oder lokalen Compose-Aufbau mit absichtlich fehlerhaftem Bild);
   bisher nur mit Attrappen belegt. Ebenso offen: `deploy-smoke.mjs` in der Probe mit der produktiven `.env`.

## 7. Grenzen

- `kill -9`, Neustart des Servers oder Ausfall von Docker mitten im Lauf: kein automatischer Rückweg, Probekopien in
  `~/deploy-arbeit.*` können liegen bleiben (enthalten Daten; entfernen). Von Hand: Override aus `.vor-<ST>`, Container neu
  erzeugen ([ABLAUF-E8-DEPLOY](ABLAUF-E8-DEPLOY.md), Compose-Aufruf); `zustand/` nie zurücksetzen.
- Exit 8 oder verlorene Verbindung: Protokoll lesen, nicht blind wiederholen.
- Nicht geprüft werden: neue Schalternamen in der `.env` (4h), Caddy-Log, Datenabgleich nach dem Wechsel, die
  Zugangskontrolle (`zugaenge-kontrolle.mjs`) in der Probe, fachliche Funktionen.
- Ein vorbestehend auffälliges `/gesund` (auch „warnung“) verhindert die Auslieferung; das ist gewollt.
- `~/build-*`, `~/deploy-logs`, `.vor-<ST>` und alte Bilder sammeln sich an; nichts wird automatisch gelöscht.
