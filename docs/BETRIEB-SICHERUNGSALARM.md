# Betrieb: Alarmierung bei Sicherungsfehlern (Betreiberentscheidung 8)

Stand 15.12.2026. **Nur Code und Anleitung: Die Einrichtung ändert den Produktionsserver und braucht die Freigabe des Betreibers.**
Ergänzt `docs/BETRIEB-ALARMIERUNG.md` (Host-Skript für Gesundheit, Platte und Container), `docs/BETRIEB-SICHERUNG.md` und
`docs/INCIDENT-RUNBOOK.md`. Einzelheiten der Einrichtung und der Grenzen stehen in den vertraulichen Betreiberunterlagen.

## 1. Aufbau: zwei unabhängige Wege plus Selbstüberwachung

| Teil | Was |
|---|---|
| Serverlauf (`werkzeug/sicherung-alarm.mjs`, Hülle `werkzeug/sicherung-alarm/server-lauf.sh`) | Läuft regelmäßig (alle 15 Minuten), liest die Statusdateien der Sicherungen **nur lesend**, bewertet sie, entprellt und mailt über den **vorhandenen Versandweg des Produkts** (`server/lib/post-smtp.mjs`; keine neue Anbindung, kein neuer Anbieter). Läuft in einem kurzlebigen, gehärteten Behälter (schreibgeschützt, ohne Zusatzrechte, mit Grenzen für Speicher, Prozesse und CPU, ohne Docker-Socket und ohne Port). Schreibt außerdem einen Lagebericht. |
| Arbeitsplatzlauf (`werkzeug/sicherung-alarm/lenovo-lauf.sh`) | Läuft beim Betreiber lokal, holt den Lagebericht, prüft die eigene Seite der Sicherung und meldet lokal (Benachrichtigung, Meldungsdatei, Übersicht). Unabhängig vom Mailweg. |
| Selbstüberwachung | **Toter Mann:** Bleibt der Lagebericht aus, meldet das der Arbeitsplatzlauf. **Alarmweg gestört:** Fällt der Mailweg aus, erkennt es der Arbeitsplatzlauf; lokale Wege werden bei jedem Lauf still geprüft. Ein täglicher Lagebericht per Mail ist das Lebenszeichen des Mailwegs. Fällt der Serverlauf selbst aus (Konfiguration, Bild, Umgebung, Zeitüberschreitung), steht das als Meldung `serverlauf:…` im Lagebericht. |

Ohne Mailweg gehen Meldungen nicht verloren: Sie bleiben „ungemeldet“, werden bei jedem Lauf erneut versucht und stehen im
Lagebericht. Bei dauerhaft defektem Mailweg wird höchstens stündlich neu versucht (Schutz des Postfachs vor Sperre).

## 2. Meldungen und Handlung

| Kennung (Anfang) | Stufe | Bedeutung | Handlung |
|---|---|---|---|
| `sicherung:fehlgeschlagen` / `:warnung` | kritisch / Warnung | Serversicherung gescheitert bzw. mit Warnung (Schritt genannt) | Protokoll der Sicherung ansehen, `docs/BETRIEB-SICHERUNG.md` |
| `sicherung:ueberfaellig` | kritisch | Letzter Erfolg älter als 30 Stunden | Lauf von Hand, Zeitplan prüfen |
| `sicherung:integritaet` | kritisch | „ok“, aber ohne Dateien, Größe oder Sicherungskennung | Sicherung nicht vertrauen, Wiederherstellungsprobe |
| `widerrufbuch:fehlgeschlagen` / `:ueberfaellig` | kritisch | Stündliche Sicherung der Widerrufbücher scheitert bzw. ist über 150 Minuten alt | `docs/INCIDENT-RUNBOOK.md` |
| `widerrufbuch:ruecksprung` / `:vergleich-fehlt` | kritisch | Rücksprung erkannt, Sicherung pausiert | Stand prüfen, **nicht** zurückspielen |
| `widerrufbuch:integritaet` | kritisch | Fehlende Bücher, unvollständiger Nachweis | wie oben |
| `wiederherstellungsprobe:*`, `widerrufbuch-probe:*` | kritisch / Warnung | Probe gescheitert, mit Abweichungen, Rücksprung, oder über 35 Tage alt | `docs/RESTORE-ANLEITUNG.md` |
| `abholung:*` | kritisch / Warnung | Die externe Kopie der Widerrufbuch-Sicherung ist fehlgeschlagen, veraltet oder überfällig, ihr Zeitgeber ist aus, ihr Status fehlt, oder ihre Prüfsummen weichen ab | `docs/BETRIEB-SICHERUNG.md`, Betreiberunterlagen |
| `*:status-fehlt`, `*:status-unlesbar`, `*:status-zeit` | kritisch (Proben: fehlend nur Warnung) | Eine Statusdatei fehlt, ist unlesbar oder trägt eine unbrauchbare Zeit (Zeitfehler erst bei der zweiten Beobachtung) | Ursache klären; nie als „alles in Ordnung“ lesen |
| `sk:ablauf:…` | Warnung (30 Tage) / kritisch (7 Tage) | Sicherungsschlüssel eines Betriebs läuft ab | Erneuerung nach `BEREITSTELLUNG.md` 5.3 |
| `sk:unterbrochen:…` | kritisch | Kein wirksamer Sicherungsschlüssel mehr (fehlt, abgelaufen, nach Wiederherstellung) | Leitung des Betriebs informieren |
| `sk:blockiert:…`, `sk:unbekannt:…`, `sk:ablage-unbekannt`, `sk:pruefung-fehlgeschlagen` | Warnung | Erneuerung blockiert (Höchstzahl), Ablauf nicht feststellbar, Prüfung gestört | `BEREITSTELLUNG.md` 5.3 |
| `sk:epoche-nicht-lesbar` | Warnung (mit Erinnerung) | Das Prüfmodul läuft, kann aber die Schlüsselepoche nicht lesen (Daten oder Zustand der Anwendung nicht eingehängt oder falscher Pfad, frische Ablage). „Keine Meldungen“ der Prüfung wären dann nicht aussagekräftig. | Einhängung und Pfade des Serverlaufs prüfen (Protokoll nennt den Grund) |
| `sk:pruefung-nicht-verfuegbar` | Warnung | **Bekannte Einschränkung (Übergang):** Das Prüfmodul fehlt im Abbild, solange noch kein Abbild damit ausgeliefert wurde. Wird einmal gemeldet, nicht erinnert, steht im Tageslagebericht unter „Bekannte Einschränkungen“. Ab dem Abbild mit Modul gilt ein späteres Fehlen (zum Beispiel Rückweg auf ein älteres Abbild) als gewöhnliche Warnung mit Erinnerung. | Schlüsselablauf bis dahin von Hand im Kalender führen |
| `lagebericht:*` | kritisch / Warnung | Lagebericht des Servers bleibt aus, ist unlesbar, ungültig oder gekürzt | Serverlauf und Abholweg prüfen |
| `serverlauf:*` | kritisch | Der Serverlauf selbst läuft nicht (Konfiguration, Bild, Umgebung, Zeitüberschreitung, Werkzeug, Zustand) | Protokoll des Serverlaufs, Betreiberunterlagen |
| `alarmweg:mail-gestoert` / `:mail-ohne-erfolg` / `:mail-begrenzt` | kritisch / Warnung | Mailweg gestört, 26 Stunden ohne Zustellung, Tagesgrenze erreicht | `docs/MAIL-SMTP-IONOS.md`, Zugangsdaten und Postfach |
| `alarmweg:fenster-gestoert`, `alarmweg:datei-gestoert` | Warnung / kritisch | Lokaler Meldeweg ausgefallen | Benachrichtigungen des Arbeitsplatzes, freier Platz |

Eine Meldung enthält nur Stufe, festen Text, Kennung, UTC-Zeit, bei Schlüsseln die achtstellige Kennung der Liste und einen
Betriebsverweis (Hash, kein Klartext). **Nie** Geheimnisse, Adressen, Pfade, Betriebsnamen, Sicherungskennungen oder Fehlertexte.

## 3. Wiederholungen

- Kritisch: sofort. Warnung: nach zwei Beobachtungen in Folge (ungefähr 30 Minuten; bei Statusdateien zählt jeder neue Stand einmal).
- Fortbestehend: **Erinnerung nach 24 Stunden**, außerdem der **Tageslagebericht** (ab 06:00 UTC, eine Mail je Tag, auch bei Ruhe) mit allen offenen Störungen. Eine fortbestehende Störung wird nie verschwiegen. Bekannte Einschränkungen werden einmal gemeldet und danach nur im Tageslagebericht geführt.
- Entwarnung einmal, nach zwei ruhigen Läufen und frühestens eine Stunde nach der Meldung. Flattern: dieselbe Kennung höchstens einmal je Stunde.
- Mails je Tag höchstens 24; die letzten vier Plätze sind neuen oder verschärften kritischen Meldungen vorbehalten. In der Reservezone (ab dem 21. Mail) meldet der Arbeitsplatzlauf „Tagesgrenze fast erreicht“, bei erschöpftem Kontingent „Tagesgrenze erreicht“; was nicht hinausgeht, bleibt ungemeldet.
- Verschärfung (zum Beispiel Schlüssel läuft in 7 statt 30 Tagen ab) meldet sofort.
- Schlägt der Versand fehl, gilt nichts als gemeldet; der nächste Lauf versucht es erneut.
- `ALARM_AN` akzeptiert 1 bis 5 kommagetrennte Adressen (Reihenfolge bleibt erhalten, Dubletten werden ignoriert). Jede Adresse wird einzeln über `sendeSmtp` zugestellt (keine Weitergabe fremder Adressen im `To:`-Header). Bei Teilausfall merkt sich `zustand.json` nur Hash-Werte der bereits erreichten Empfänger für denselben Meldungssatz, damit beim Wiederholungsversuch keine Dubletten entstehen; `mails.n` zählt jede tatsächlich angenommene Einzelmail.

## 4. Einrichtung (nur mit Freigabe)

Die Einrichtung folgt der Betreibervorlage, in dieser Reihenfolge: Trockenlauf (`ALARM_SENDEN=nein`, schreibt nur Zustand und
Lagebericht), Probemeldung (`server-lauf.sh probe`), scharfer Betrieb. Konfigurationsvorlagen: `werkzeug/sicherung-alarm/alarm-server.env.beispiel`
(Server: `~/centric-alarm/sicherung-alarm.env`, Zustand: `~/centric-alarm/sicherung-zustand` — bewusst getrennt von `deploy/alarm/alarm.sh`)
und `alarm-lenovo.env.beispiel`; der Arbeitsplatz wird mit `werkzeug/sicherung-alarm/installieren-lenovo.sh` (`--pruefen`,
`--installieren`, `--aktivieren`) eingerichtet. Die Schlüsselprüfung ist Standard (`ALARM_SCHLUESSEL=ja`) und mit Pflicht
(`--schluessel-pflicht`): Ein fehlendes Prüfmodul ist eine Meldung, nie Schweigen. Daten und Zustand der Anwendung werden nur dann
(und nur lesend) in den Behälter eingehängt, wenn das Abbild das Modul enthält.

Der Behälter des Serverlaufs ist schreibgeschützt, ohne Rechte (`--cap-drop ALL`, `no-new-privileges`), mit Speicher-, Prozess-
und CPU-Grenze, ohne Docker-Socket und ohne Portfreigabe. Zugangsdaten stehen nur in der Umgebung des Aufrufs (`-e NAME`),
nie in der Befehlszeile.

## 5. Prüfen und Tagesbericht

`node werkzeug/sicherung-alarm.mjs tagesbericht --zustand-verz <Verzeichnis>` druckt Zeilen für Tagesbericht und Betriebsstatus
(offene Störungen, Stand der Meldewege). Tests: `npm run pruefung:sicherung-alarm`.

## 6. Grenzen

- Der Prüftakt ist 15 Minuten; kürzere Störungen werden nicht gesehen. Alle Grenzen rechnen in UTC.
- Die Schlüsselprüfung sieht nur Sicherungsschlüssel der Betriebe (Datensicherung, Lohnabrechnung), nicht die Schlüssel des Betreibers.
- Weitere Grenzen der Überwachung und ihre Abdeckung: vertrauliche Betreiberunterlagen.

## 7. Rückweg

Die Einrichtung ist stufenweise und einzeln rückbaubar (Zeitplan-Eintrag entfernen, Arbeitsverzeichnis löschen, lokalen Zeitgeber
abschalten; Schritte in der Betreibervorlage). Anwendung, Daten und Sicherungen sind nicht betroffen.
