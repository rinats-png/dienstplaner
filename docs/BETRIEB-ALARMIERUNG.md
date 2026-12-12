# Betrieb: Alarmierung (W227)

Stand 07.12.2026. **Nur Code und Anleitung: nichts ist installiert, kein Konto angelegt, nichts versendet.**
Ergänzt `docs/BETRIEB-UEBERWACHUNG.md` (/gesund, `CENTRIC_ALARM_WEBHOOK`). `deploy/alarm/alarm.sh` läuft auf dem Host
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
Der Anbieter (Resend) erhält zusätzlich Absender- und Empfängeradresse.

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

## 2. Einrichtung (Betreiber)

1. Entscheiden, ob Resend genutzt wird (neuer Auftragsverarbeiter: Vertrag zur Auftragsverarbeitung und Eintrag in `docs/legal/` prüfen).
2. Bei Resend Konto anlegen, Absenderdomain bestätigen (DNS-Einträge), API-Schlüssel mit **nur Senderecht** („Sending access“),
   auf diese Domain beschränkt, erzeugen. Eigener Schlüssel, nicht mit der Anwendung geteilt.
3. Auf dem Server: `mkdir -p -m 700 ~/centric-alarm`; `alarm.sh` (700), `alarm.env.beispiel` als `alarm.env` (600) dorthin.
4. Schlüssel in `~/centric-alarm/resend.key` ablegen, ohne dass er in der Shell-Historie landet:
   `(umask 077; read -rs K && printf '%s\n' "$K" > ~/centric-alarm/resend.key)`. Das Skript verlangt Rechte 600.
5. `ALARM_VON`, `ALARM_AN` eintragen. `~/centric-alarm/alarm.sh pruefen` ausführen: Trockenlauf, zeigt nur, was gemeldet würde.
   Auch der Trockenlauf fragt die öffentliche Adresse `/gesund` ab und liest per `docker inspect`/`docker exec`; er sendet
   weder Mails noch Lebenszeichen. `alarm.env` muss dem Benutzer gehören und Rechte 600 haben, sonst wird sie verworfen.
6. `ALARM_SENDEN=ja` setzen, `~/centric-alarm/alarm.sh ereignis probe`: genau eine Probemail muss ankommen.
7. Zeile aus `deploy/alarm/crontab.beispiel` in `crontab -e` übernehmen.
8. Sicherung umschließen (in der bestehenden Crontab-Zeile):
   `/home/admin/centric-alarm/alarm.sh umschliessen sicherung -- /home/admin/centric-sicherung/sicherung-ausser-haus.sh`
9. Auslieferung umschließen: im Aufruf bzw. Forced Command vor `deploy.sh` setzen:
   `/home/admin/centric-alarm/alarm.sh umschliessen deploy -- <bisheriger Pfad>/deploy.sh --ssh`.
   Rückgabewert und Ausgabe bleiben unverändert. Änderung am Forced Command nur mit zweiter offener Sitzung.
10. Externe Überwachung einrichten (3) und `ALARM_LEBENSZEICHEN_URL` eintragen (Takt 5 min, Karenz 15 min).

Bei Schritt 8 kann ein Fehlschlag zwei Meldungen erzeugen (`sicherung-fehlgeschlagen` und `sicherung-letzter-lauf`). Das ist
gewollt: Der Umschlag erfasst auch Abbrüche, bevor eine Statusdatei geschrieben wird.

## 3. Externe Überwachung (unabhängig vom VPS)

Zwei Dinge werden gebraucht: **Erreichbarkeit** (Abfrage von `https://app.centric-dienstplanung.de/gesund` von außen) und
**Dead-man-Schalter** (Alarm, wenn das Lebenszeichen ausbleibt). Die Benachrichtigung läuft über den Dienst selbst, nicht über Resend.

Angaben von den Preisseiten der Anbieter, abgerufen am 07.12.2026 als automatische Zusammenfassung; Nutzungsbedingungen
**nicht** gelesen. Vor der Wahl selbst prüfen.

| Dienst (kostenfreie Stufe) | Erreichbarkeit | Lebenszeichen | Gewerbliche Nutzung |
|---|---|---|---|
| UptimeRobot ([Preise](https://uptimerobot.com/pricing/)) | 50 Monitore, 5 min, Schlüsselwort, E-Mail | für die freie Stufe nicht erkennbar | laut Seite auch für gewerbliche Projekte; Bedingungen ungeprüft |
| Healthchecks.io ([Preise](https://healthchecks.io/pricing/)) | nein (nur Eingang von Pings; ungeprüft) | 20 Prüfungen, 0 USD | keine Einschränkung auf der Preisseite; ungeprüft |
| Better Stack ([Preise](https://betterstack.com/pricing)) | 10 Monitore, ab 30 s | 10 | Seite nennt „Free for personal use“: für CENTRIC voraussichtlich ungeeignet |

Resend, freie Stufe ([Preise](https://resend.com/pricing)): 100 Mails je Tag, 3000 je Monat, 3 Domains.

Vorschlag: UptimeRobot für die Erreichbarkeit, Healthchecks.io für das Lebenszeichen. Die Wahl, Konten und Datenschutzprüfung
sind Entscheidungen des Betreibers.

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
- Mehr als 100 Mails je Tag nimmt die freie Resend-Stufe nicht an.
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
externe Prüfungen pausieren, bei Resend den Schlüssel widerrufen, `~/centric-alarm` löschen. Anwendung, Daten und
Container sind nicht betroffen.
