# Betrieb: Alarmierung (W227)

> **D-14 (verbindlich):** Resend ist für Alarmierung **nicht zulässig / nicht eingesetzt**. Ausschließlich kostenfreie Webhook-/Totmann-Kanäle ohne Resend nutzen (`docs/BETRIEB-UEBERWACHUNG.md`, `docs/BETRIEB-SICHERUNGSALARM.md`); die nachfolgenden `Resend`-/`resend.key`-Abschnitte (Abschnitt 2 Schritte 2/4/6, Resend-Zeile in Abschnitt 3 sowie Hinweise in Abschnitt 4/5) sind historisch bzw. gesperrt.

Stand 07.12.2026 · D-14-Abgleich 23.12.2026. **Nur Code und Anleitung: nichts ist auf dem VPS installiert, kein externes Monitoring-/Totmann-Konto angelegt.**
Ergänzt `docs/BETRIEB-UEBERWACHUNG.md` (`/gesund`, `CENTRIC_ALARM_WEBHOOK`, `D-14`-4-Ebenen-Konzept) und `docs/BETRIEB-SICHERUNGSALARM.md` (IONOS-SMTP). `deploy/alarm/alarm.sh` läuft auf dem Host
(Benutzer `admin`, ohne sudo), unabhängig vom Anwendungscontainer. Benötigt: bash, curl, flock, docker, GNU date/df/stat.

## 1. Was gemeldet wird

| Anlass | Quelle | Kennungen |
|---|---|---|
| Produktionsausfall | öffentliche Adresse `/gesund` nicht 200 | `produktion-ausfall` |
| Gesundheitsprüfungen | `?detail=1` per `docker exec` | `gesund-*`, `fehler-*`, `daten-*`, `gesundheit-nicht-lesbar` |
| Container | `docker inspect` | `container-nicht-aktiv`, `-unhealthy`, `-neustart`, `speicher-oom` |
| Ressourcen | `df` (Platz, Inodes; 85/95 %), `/proc/meminfo` (unter 7 %) | `platte-*`, `speicher-knapp` |
| Sicherung | `letzte-erfolgreiche.json` (über 30 h), `status.json`, Umschlag | `sicherung-*` |
| Auslieferung, Rückweg | Rückgabewert von `deploy.sh` (Umschlag) | `deploy-abgebrochen` (3, 4, 5, 7: nichts verändert, auch „läuft bereits“), `deploy-fehlgeschlagen`, `rueckweg`, `rueckweg-fehlgeschlagen` |
| Sicherheit | Zähler und Bücher aus der Detailprüfung | `sicherheit-*`, `daten-unlesbar` |

Eine Meldung enthält nur Stufe, Kennung, festen Text und UTC-Zeit: keine Ausgaben, Pfade, Hostnamen, Raum- oder Personendaten.
Ein etwaiger Mail-Anbieter (Resend — gemäß `D-14` nicht eingesetzt und nicht zulässig) erhielte zusätzlich Absender- und Empfängeradresse.

**Entprellung:** Zustände melden nach 2 Läufen in Folge (rund 5 bis 10 min), bei Fortbestand erneut nach 6 h, nach Wiederkehr
frühestens 30 min nach der letzten Meldung. Flattern meldet ebenfalls (3 Treffer in den letzten 6 Läufen). Entwarnung einmal,
nach 2 unauffälligen Läufen in Folge. `speicher-oom`, `sicherung-letzter-lauf` und `sicherung-warnung` melden sofort.
Ereignisse melden sofort, gleiche Kennung höchstens alle 10 min; scheitert der Versand oder ist die Sperre belegt, holt der
nächste Lauf die Meldung nach. Der Umschlag wartet höchstens 5 s auf die Sperre und 8 s je Versand, reicht TERM, INT und HUP
an den Befehl weiter und lässt umask, Sprache, Eingabe und Rückgabewert unverändert.
Schwellen sind in `alarm.env` änderbar. Erlaubt sind nur ganze Zahlen in diesen Bereichen:

| Name (Vorgabe) | Bereich |
|---|---|
| `ALARM_SCHWELLE` (2), `ALARM_FLATTER_FENSTER` (6), `ALARM_FLATTER_TREFFER` (3) | 1 bis 30; Schwelle und Treffer höchstens so groß wie das Fenster |
| `ALARM_WIEDERHOLUNG_S` (21600), `ALARM_MINDESTABSTAND_S` (1800) | 1 bis 604800 |
| `ALARM_EREIGNIS_SPERRE_S` (600) | 1 bis 86400 |
| `ALARM_SICHERUNG_MAX_H` (30) | 1 bis 720 |
| `ALARM_PLATTE_WARNUNG` (85), `ALARM_PLATTE_KRITISCH` (95) | 1 bis 100; Warnung kleiner als Kritisch |
| `ALARM_SPEICHER_MIN_PROZENT` (7) | 1 bis 99 |
| `ALARM_SPERRE_S` (5) | 1 bis 60 |

**Ungültige Werte** (leer, nicht ganzzahlig, 0, negativ, zu groß, unzulässige Kombination, Zeile nicht in der Form
`NAME=Wert`) werden nicht korrigiert: Die Meldung `Konfiguration abgewiesen: <Name> …` steht im Protokoll, `pruefen` und
`ereignis` enden ungleich 0, es wird nichts geprüft, gesendet oder als Lebenszeichen gemeldet. Dadurch schlägt die
Außenüberwachung an (nur wenn eingerichtet). Ein umschlossener Befehl läuft unverändert mit seinem Rückgabewert; seine
Meldung bleibt vorgemerkt und geht beim ersten Lauf mit gültiger Konfiguration hinaus. Nach jeder Änderung einmal
`alarm.sh pruefen` ausführen.

## 2. Einrichtung (Betreiber) & `D-14`-Hinweis zu Resend

> **Produktionsstand & `D-14`-Leitplanke (`23.12.2026`):** In der Produktion ist der E-Mail-Versand über **IONOS-SMTP** (`CENTRIC_MAIL_WEG=smtp`) eingerichtet; **Resend** ist laut `rechtliches/auftragsverarbeitung.md` (Anlage 2) **nicht eingesetzt und nicht genehmigt**. `deploy/alarm/alarm.sh` sendet E-Mail-Meldungen im aktuellen Code ausschließlich an `https://api.resend.com/emails` (und `lebenszeichen()` pingt nur bei `ALARM_SENDEN=ja` ohne Versandfehler). Solange keine gesonderte AVV-/Drittlandprüfung für Resend (`BE-03`) freigegeben ist, darf kein produktiver Resend-Schlüssel eingesetzt werden. Der kostenfreie `0 €`-Pfad nach **`D-14`** nutzt ohne Resend: IONOS-Server-Monitoring + kostenlosen externen Uptime-/Keyword-Monitor + Healthchecks.io Free + in-App `CENTRIC_ALARM_WEBHOOK` (`docs/BETRIEB-UEBERWACHUNG.md`) sowie für Sicherungsalarme den IONOS-SMTP-Weg (`docs/BETRIEB-SICHERUNGSALARM.md`).

1. **Nur falls Resend ausdrücklich freigegeben wird** (sonst Punkte 2, 4, 6 und `ALARM_SENDEN=ja` mit Resend überspringen): Vertrag zur Auftragsverarbeitung, Drittlandgrundlage und Eintrag in `rechtliches/auftragsverarbeitung.md` / `docs/legal/` vorher prüfen (`BE-03`).
2. Bei Resend Konto anlegen, Absenderdomain bestätigen (DNS-Einträge), API-Schlüssel mit **nur Senderecht** („Sending access“),
   auf diese Domain beschränkt, erzeugen. Eigener Schlüssel, nicht mit der Anwendung geteilt.
3. Auf dem Server: `mkdir -p -m 700 ~/centric-alarm`; `alarm.sh` (700), `alarm.env.beispiel` als `alarm.env` (600) dorthin.
4. *(Gesperrt gemäß `D-14` — nur bei ausdrücklicher künftiger Freigabe)* Schlüssel in `~/centric-alarm/resend.key` ablegen, ohne dass er in der Shell-Historie landet:
   `(umask 077; read -rs K && printf '%s\n' "$K" > ~/centric-alarm/resend.key)`. Das Skript verlangt Rechte 600.
5. `ALARM_VON`, `ALARM_AN` eintragen. `~/centric-alarm/alarm.sh pruefen` ausführen: Trockenlauf, zeigt nur, was gemeldet würde.
   Auch der Trockenlauf fragt die öffentliche Adresse `/gesund` ab und liest per `docker inspect`/`docker exec`; er sendet
   weder Mails noch Lebenszeichen. `alarm.env` muss dem Benutzer gehören und Rechte 600 haben, sonst wird sie verworfen.
6. `ALARM_SENDEN=ja` setzen (nur mit freigegebenem Versandweg!), `~/centric-alarm/alarm.sh ereignis probe`: genau eine Probemail muss ankommen.
7. Zeile aus `deploy/alarm/crontab.beispiel` in `crontab -e` übernehmen.
8. Sicherung umschließen (in der bestehenden Crontab-Zeile):
   `~/centric-alarm/alarm.sh umschliessen sicherung -- ~/centric-sicherung/sicherung-ausser-haus.sh`
9. Auslieferung umschließen: im Aufruf bzw. Forced Command vor `deploy.sh` setzen:
   `~/centric-alarm/alarm.sh umschliessen deploy -- <bisheriger Pfad>/deploy.sh --ssh`.
   Rückgabewert und Ausgabe bleiben unverändert. Änderung am Forced Command nur mit zweiter offener Sitzung.
10. Externe Überwachung einrichten (3) und `ALARM_LEBENSZEICHEN_URL` eintragen (Takt 5 min, Karenz 15 min).

Bei Schritt 8 kann ein Fehlschlag zwei Meldungen erzeugen (`sicherung-fehlgeschlagen` und `sicherung-letzter-lauf`). Das ist
gewollt: Der Umschlag erfasst auch Abbrüche, bevor eine Statusdatei geschrieben wird.

## 3. Externe Überwachung (unabhängig vom VPS, `D-14`-Abgleich `23.12.2026`)

Zwei Dinge werden gebraucht: **Erreichbarkeit** (Abfrage von `https://centric-dienstplanung.de/`, `https://app.centric-dienstplanung.de/` und `https://app.centric-dienstplanung.de/gesund` inkl. Keyword `"status":"ok"` von außen) und
**Dead-man-Schalter** (Alarm, wenn das Lebenszeichen ausbleibt). Die Benachrichtigung läuft über den Dienst selbst, nicht über Resend — **wichtig:** als Alarm-Empfängeradresse nicht ausschließlich ein Postfach auf derselben IONOS-Domain hinterlegen, falls die IONOS-Mailinfrastruktur selbst ausfällt.

Angaben von den Preisseiten der Anbieter (erstabgerufen 07.12.2026, gegengeprüft `22.12.2026` für `D-14`; vollständige Nutzungsbedingungen vor Kontoanlage prüfen, `0` Kundendaten / `0` Beschäftigtendaten übermitteln):

| Dienst (kostenfreie Stufe) | Erreichbarkeit | Lebenszeichen | Gewerbliche Nutzung / Besonderheiten |
|---|---|---|---|
| UptimeRobot ([Preise](https://uptimerobot.com/pricing/)) | 50 Monitore, 5 min, Schlüsselwort, E-Mail | nicht über diesen Weg | laut Preisseite auch für gewerbliche Projekte zulässig (`D-14`-Primärempfehlung) |
| HetrixTools ([Preise](https://hetrixtools.com/pricing/)) | 15 Monitore, 1 min, Schlüsselwort, integrierter SSL-/TLS-Ablaufcheck | nicht über diesen Weg | kostenfreie Stufe; Hinweis: Login mindestens alle `90 Tage` nötig, sonst Pausierung |
| Healthchecks.io ([Preise](https://healthchecks.io/pricing/)) | nein (nur Eingang anonymer Pings) | 20 Prüfungen, 0 USD (`ALARM_LEBENSZEICHEN_URL`, `ALARM_PING_URL`, `PROBE_PING_URL`, `widerrufbuch-sicherung.sh`) | keine Einschränkung auf der Preisseite (`D-14`-Totmannschalter) |
| Better Stack ([Preise](https://betterstack.com/pricing)) | 10 Monitore, ab 30 s | 10 | Seite nennt „Free for personal use“: für CENTRIC **nicht** empfohlen |

Resend, freie Stufe ([Preise](https://resend.com/pricing)): 100 Mails je Tag, 3000 je Monat, 3 Domains — in Produktion nicht eingesetzt und nicht in Anlage 2 genehmigt (siehe Abschnitt 2).

`D-14`-Empfehlung (`0 €` laufende Zusatzkosten): **UptimeRobot Free** (oder ergänzend **HetrixTools Free** für `1-min`-Takt und TLS-Ablaufcheck) für die Erreichbarkeit, **Healthchecks.io Free** für alle Totmann-Pings und **IONOS-Server-Monitoring** für die Host-Ebene. Auswahl, Konten, Datenschutzprüfung (`BE-03`, rein technische `0-PII`-Meldungen) und spätere Umschreibung auf die gegründete Gesellschaft (`D-13`) liegen beim Betreiber.

## 4. Grenzen und Lücken

- Fällt der VPS aus, meldet nur die externe Überwachung. Ohne Schritt 10 bleibt ein Totalausfall unbemerkt.
- Das Lebenszeichen bleibt bei Versandfehlern aus; ein ungültiger Schlüssel fällt sonst erst beim ersten Alarm auf.
- Prüftakt 5 min: kürzere Störungen werden nicht gesehen. Als Neustart zählen ein höherer
  `RestartCount` und eine neue Startzeit (auch Hochfahren des Hosts, manueller `docker restart`); die Neuerzeugung des
  Containers zählt nicht. Ein Speichermangel unmittelbar vor einem Neustart des Hosts oder von Docker geht verloren
  (Docker-Ereignisse liegen nur im Arbeitsspeicher).
- Ist das Zustandsverzeichnis nicht schreibbar (Platte voll), läuft der Zustand in `ALARM_ERSATZ_VERZ`
  (`/dev/shm/centric-alarm-<uid>`) weiter; das Lebenszeichen bleibt dann aus.
- Auslieferungen am Umschlag vorbei (direkter Aufruf, `ruecksprung.sh` von Hand) melden nichts. `--trocken` meldet nie.
- *(Nur historisch — Resend gemäß `D-14` nicht eingesetzt:)* Mehr als 100 Mails je Tag nimmt die freie Resend-Stufe nicht an.
- **Sicherheit, vorhanden:** Ausfall der Anfragebremse, Widerrufbücher einschließlich Rücksprung, unlesbare Bestände,
  abgelehnte Zustellschlüssel, gehäufte 5xx/Lastabweisungen.
- **Sicherheit, nicht erfasst** (kein Zähler oder Signal vorhanden bzw. nicht ausgewertet): gehäufte Fehlanmeldungen und
  falsche zweite Faktoren, Abweisungen der Anmeldebremse (Ausnahme: Gesamtgrenze der Anmeldung mit Zugangscode, wenn
  `CENTRIC_ALARM_ANMELDEBREMSE=true`; dieses Skript meldet sie als `gesund-sonstige`), Betreiber- und Verwalteranmeldungen, Rechteverletzungen (403),
  SSH-Anmeldungen am Host, Dateiintegrität, Zertifikatsablauf (nur indirekt über die externe Abfrage), verfügbare
  Sicherheitsupdates. Das braucht eigene Pakete (Zähler in der Anwendung bzw. Host-Härtung).
- Die Wiederherstellungsprobe wird nicht über dieses Skript gemeldet (eigener Ping, `docs/BETRIEB-SICHERUNG.md`).

## 5. Rückweg

Sofort stumm: `ALARM_SENDEN=nein`. Vollständig: Crontab-Zeile entfernen, Umschläge aus Crontab und Forced Command nehmen,
externe Prüfungen pausieren, *(falls jemals angelegt)* bei Resend den Schlüssel widerrufen, `~/centric-alarm` löschen. Anwendung, Daten und
Container sind nicht betroffen.
