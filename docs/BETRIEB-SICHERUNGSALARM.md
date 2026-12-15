# Betrieb: Alarmierung bei Sicherungsfehlern (Betreiberentscheidung 8)

Stand 15.12.2026. **Nur Code und Anleitung: nichts ist auf dem Server oder dem Lenovo eingerichtet, nichts wird versendet.**
Die Einrichtung auf dem Server ändert den Produktionsserver (Cron, Dateien im Heimverzeichnis) und braucht die Freigabe des
Betreibers. Ergänzt `docs/BETRIEB-ALARMIERUNG.md` (Host-Skript `deploy/alarm/alarm.sh`: Gesundheit, Platte, Container;
dort ist ein neuer Mailanbieter vorgesehen, hier nicht), `docs/BETRIEB-SICHERUNG.md` und `docs/INCIDENT-RUNBOOK.md`.

## 1. Aufbau: zwei unabhängige Wege plus Selbstüberwachung

| Teil | Wo | Was |
|---|---|---|
| Serverlauf | Cron auf dem VPS, alle 15 Minuten (`werkzeug/sicherung-alarm/server-lauf.sh`) | Liest die Statusdateien unter `~/sicherung` **nur lesend**, bewertet sie, entprellt, mailt über den **vorhandenen Versandweg des Produkts** (`server/lib/post-smtp.mjs`, dieselben Zugangsdaten wie die Anwendung; nichts wird kopiert, keine neue Anbindung) und schreibt einen Lagebericht. Läuft in einem kurzlebigen, gehärteten Behälter aus dem Bild der laufenden Anwendung, unabhängig von deren Gesundheit. |
| Lenovo-Lauf | systemd-Nutzerzeitgeber alle 15 Minuten (`lenovo-lauf.sh`) | Holt den Lagebericht über den **bestehenden, lesenden Abholweg** (derselbe Schlüssel, nur lesend), prüft die eigene Abholung, meldet lokal: Windows-Benachrichtigung, Meldungsdatei `meldungen.log`, `OFFEN.md`, `betriebsstatus.json`. |
| Selbstüberwachung | beide | **Toter Mann:** Bleibt der Lagebericht länger als 45 Minuten aus oder ist er nicht abholbar, meldet der Lenovo das. **Alarmweg gestört:** Fällt der Mailweg aus (Fehler in Folge, ungemeldete Meldungen), erkennt der Lenovo es am Lagebericht; fällt ein lokaler Weg aus, wird das über den anderen gemeldet. Je ein stiller Test der lokalen Wege bei jedem Lauf; der Mailweg hat den täglichen Lagebericht als Lebenszeichen. |

Ohne Mailweg gehen Meldungen nicht verloren: Sie bleiben „ungemeldet“, werden bei jedem Lauf erneut versucht und stehen im
Lagebericht, den der Lenovo ausgibt. Ohne Lenovo (aus, schläft) meldet weiter die Mail.

## 2. Gemeldet wird

| Kennung (Anfang) | Stufe | Bedeutung | Handlung |
|---|---|---|---|
| `sicherung:fehlgeschlagen` / `:warnung` | kritisch / Warnung | Serversicherung gescheitert bzw. mit Warnung (Schritt genannt) | `~/sicherung/cron.log` und `log/` ansehen, `docs/BETRIEB-SICHERUNG.md` Abschnitt 3 |
| `sicherung:ueberfaellig` | kritisch | Letzter Erfolg älter als 30 Stunden (Cron steht, Host aus) | Lauf von Hand, Cron prüfen |
| `sicherung:integritaet` | kritisch | „ok“, aber ohne Dateien, Größe oder Sicherungskennung | Sicherung nicht vertrauen, Wiederherstellungsprobe |
| `widerrufbuch:fehlgeschlagen` / `:ueberfaellig` | kritisch | Stündliche Sicherung der Widerrufbücher scheitert bzw. ist über 150 Minuten alt | `docs/INCIDENT-RUNBOOK.md` (Widerrufbuch-Sicherung) |
| `widerrufbuch:ruecksprung` / `:vergleich-fehlt` | kritisch | Rücksprung erkannt, Sicherung pausiert | Stand prüfen, **nicht** zurückspielen |
| `widerrufbuch:integritaet` | kritisch | Fehlende Bücher, unvollständiger Nachweis | wie oben |
| `wiederherstellungsprobe:*`, `widerrufbuch-probe:*` | kritisch / Warnung | Probe gescheitert, mit Abweichungen, Rücksprung, oder über 35 Tage alt | `docs/RESTORE-ANLEITUNG.md` |
| `abholung:fehlgeschlagen` / `:veraltet` / `:ueberfaellig` / `:timer-aus` / `:status-*` | kritisch / Warnung | Abholung auf dem Lenovo scheitert (zwei Läufe), geholter Stand älter als 150 Minuten (zwei Läufe), seit 6 Stunden ohne Erfolg, Zeitgeber aus, Statusdatei fehlt oder unbrauchbar | Netz, Schlüssel, `abholung.log` |
| `abholung:integritaet` | kritisch | Falsche Prüfsumme oder Abweichung gegenüber dem Server | Nicht zurückspielen; Ursache klären |
| `sk:ablauf:…` | Warnung (30 Tage) / kritisch (7 Tage) | Sicherungsschlüssel eines Betriebs läuft ab | Erneuerung nach BEREITSTELLUNG 5.3 |
| `sk:unterbrochen:…` | kritisch | Kein wirksamer Sicherungsschlüssel mehr (fehlt, abgelaufen, nach Wiederherstellung) | Leitung des Betriebs informieren |
| `sk:blockiert:…`, `sk:unbekannt:…`, `sk:ablage-unbekannt` | Warnung | Erneuerung blockiert (Höchstzahl), Ablauf nicht feststellbar | siehe BEREITSTELLUNG 5.3 |
| `sk:pruefung-nicht-verfuegbar` | Hinweis | Das Bild enthält die Schlüsselprüfung noch nicht | wirkt nach der Auslieferung des Kandidaten mit `sicherungsschluessel-ablauf.mjs` |
| `lagebericht:ausgeblieben` / `:abruf-fehlgeschlagen` / `:fehlt` / `:ungueltig` | kritisch | Der Serverlauf meldet nicht (Cron, Docker, Server, Abholweg) oder der Bericht ist unbrauchbar | `~/centric-alarm/alarm.log`, Server erreichbar? |
| `alarmweg:mail-gestoert` / `:mail-ohne-erfolg` / `:mail-begrenzt` | kritisch / Warnung | Mailweg des Servers gestört, seit 26 Stunden ohne Zustellung, Tagesgrenze erreicht | `docs/MAIL-SMTP-IONOS.md`, Passwort/Postfach |
| `alarmweg:fenster-gestoert`, `alarmweg:datei-gestoert` | Warnung / kritisch | Lokaler Meldeweg ausgefallen | Windows-Benachrichtigungen, Platz |

Eine Meldung enthält nur Stufe, festen Text, Kennung, UTC-Zeit, bei Schlüsseln die achtstellige Kennung der Liste und einen
Betriebsverweis (Hash, kein Klartext). **Nie** Geheimnisse, Adressen, Pfade, Betriebsnamen, Sicherungskennungen oder Fehlertexte.

## 3. Wiederholungen

- Kritisch: sofort. Warnung: nach zwei Beobachtungen in Folge (ungefähr 30 Minuten; bei Statusdateien zählt jeder neue Stand einmal).
- Fortbestehend: **Erinnerung nach 24 Stunden**, außerdem der **Tageslagebericht** (ab 06:00 UTC, eine Mail je Tag, auch bei Ruhe) mit allen offenen Störungen. Eine fortbestehende Störung wird nie verschwiegen.
- Entwarnung einmal, nach zwei ruhigen Läufen und frühestens eine Stunde nach der Meldung. Flattern: dieselbe Kennung höchstens einmal je Stunde.
- Mails je Tag höchstens 24; darüber bleibt alles ungemeldet und der Lenovo meldet „Tagesgrenze erreicht“.
- Verschärfung (zum Beispiel Schlüssel läuft in 7 statt 30 Tagen ab) meldet sofort.
- Schlägt der Versand fehl, gilt nichts als gemeldet; der nächste Lauf versucht es erneut.

## 4. Einrichtung (nur mit Freigabe)

Das Paket (`werkzeug/sicherung-alarm.mjs`, `werkzeug/sicherung-alarm/*`) wird mit der Prüfsummendatei übergeben. Reihenfolge,
mit Trockenlauf und Probe vor dem scharfen Betrieb:

1. **Lenovo**: `installieren-lenovo.sh --pruefen`, `--installieren`, `--abholung-anpassen` (nimmt `lagebericht.json` aus dem
   Integritätsabgleich der Abholung aus, Sicherung der alten Datei), Trockenlauf von Hand, `--aktivieren`.
2. **Server**: Dateien nach `~/centric-alarm`, `alarm.env` (600) aus `alarm-server.env.beispiel`, `server-lauf.sh` im Trockenlauf
   (`ALARM_SENDEN=nein`), dann `server-lauf.sh probe` (eine gekennzeichnete Probemail), dann `ALARM_SENDEN=ja`,
   `ALARM_LAGEBERICHT_VEROEFFENTLICHEN=ja`, Cron-Zeile, im Lenovo `ALARM_ERWARTET=ja`. Wörtliche Schritte: Betreibervorlage.
3. **Schlüsselprüfung** (`ALARM_SCHLUESSEL=ja`) erst, wenn das laufende Bild `server/lib/sicherungsschluessel-ablauf.mjs` enthält.

Der Behälter des Serverlaufs ist schreibgeschützt, ohne Rechte (`--cap-drop ALL`, `no-new-privileges`), mit Speicher-, Prozess-
und CPU-Grenze, ohne Docker-Socket und ohne Portfreigabe; das Statusverzeichnis, die Daten und der Zustand der Anwendung sind
nur lesend eingehängt. Zugangsdaten stehen nur in der Umgebung des Aufrufs (`-e NAME`), nie in der Befehlszeile.

## 5. Prüfen und Tagesbericht

`node werkzeug/sicherung-alarm.mjs tagesbericht --zustand-verz <Verzeichnis>` druckt Zeilen für Tagesbericht und Betriebsstatus
(offene Störungen, Stand der Meldewege); auf dem Lenovo außerdem `OFFEN.md`. Tests: `npm run pruefung:sicherung-alarm`.

## 6. Grenzen

- Fallen Server **und** Lenovo **und** das Postfach zugleich aus, meldet niemand; eine unabhängige Außenüberwachung bleibt
  Betreiberentscheidung (`docs/BETRIEB-ALARMIERUNG.md` Abschnitt 3).
- Ein Ausfall des **Lenovo** (aus, WSL beendet, Abholung gescheitert) wird nur lokal gemeldet. Der Server sieht den Zugriff des
  Lenovo nicht (kein lesbares SSH-Protokoll, kein Schreibweg). Ein Rückmeldeweg Lenovo zum Server wäre ein neuer, eigens zu
  genehmigender Zugang.
- Der Prüftakt ist 15 Minuten; kürzere Störungen werden nicht gesehen. Der Lagebericht wird bei jedem Lauf erneuert.
- Die Schlüsselprüfung sieht nur Sicherungsschlüssel der Betriebe (Datensicherung, Lohnabrechnung), nicht die Schlüssel des
  Betreibers (restic, Abholung).
- Zeit: alle Grenzen rechnen in UTC; die Statusdateien tragen UTC.

## 7. Rückweg

Server: Cron-Zeile entfernen, `~/centric-alarm` löschen, `lagebericht.json` im Repository der Widerrufbuch-Sicherung löschen.
Lenovo: `systemctl --user disable --now centric-alarm.timer`, Einheiten und `~/.local/share/centric-alarm` löschen, `abholen.sh`
aus `abholen.sh.vor-*` zurück. Anwendung, Daten und Sicherungen sind nicht betroffen.
