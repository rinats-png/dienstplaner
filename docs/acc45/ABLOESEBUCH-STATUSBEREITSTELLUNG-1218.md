# Statusbereitstellung für Ablösebuch und Kontowiederherstellung, Stand 18.12.2026

Zweig `lokal/phase-e-frontend`, Basis `cac62164d`. Kein Zugriff auf Produktion oder VPS; Aussagen zum Live-Stand sind nicht belegt. Die Schalter `CENTRIC_ABLOESEBUCH` und `CENTRIC_KONTOWIEDERHERSTELLUNG` bleiben im Quellcode aus.

## 1. Aufgabe

`CENTRIC_ABLOESEBUCH=true` und `CENTRIC_KONTOWIEDERHERSTELLUNG=1` verlangen `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS`: die Statusdatei der stündlichen Sicherung der Widerrufbücher, vom Container lesbar. Der Host schreibt sie nach `/home/admin/sicherung/`. Ein zusätzlicher Bind-Mount in den Container verstößt gegen `deploy/haertung-soll.json` und `deploy/haertung-pruefen.py` (erlaubt sind genau `data` und `zustand`; Pin `pruefungen/w88-f14e-haertung.test.js`). Härtungs-Soll und Härtungsprüfung sind unverändert.

## 2. Varianten

| Variante | Urteil |
|---|---|
| Zusätzlicher Mount `/sicherung-status:ro` | scheitert an der Härtung; wird nicht gelockert |
| Loopback-Endpunkt des Hosts | zusätzlicher Dienst und Angriffsfläche auf dem Host; unverhältnismäßig |
| Ungesiegelte Datei im Zustandsverzeichnis | die App schreibt dort selbst und könnte „gesund“ vortäuschen oder einen Rücksprung verbergen; abgelehnt |
| Asymmetrische Signatur (Host signiert, Dienst prüft mit öffentlichem Schlüssel) | braucht eine neue Variable und Schlüsselverwaltung; gegen eine App mit Codeausführung nicht stärker, weil sie den Pfeffer ohnehin kennt |
| **Gesiegelte Projektion im Zustandsverzeichnis (gewählt)** | kein neuer Mount, kein neues Geheimnis, kein neuer Variablenname |

## 3. Gewählte Variante

Der Host-Job legt nach jedem Lauf eine minimale Projektion unter `<zustand>/sicherung-status/` ab:

- `widerrufbuch-status.json` (Status des stündlichen Jobs), `widerrufbuch-probe-status.json` (Status der Wiederherstellungsprobe),
- `widerrufbuch-letzte/<Buch>.json` (Kopie der beiden Zugangsbücher) und `widerrufbuch-letzte/kopien.json` (Verzeichnis mit sha256 je Kopie).

Jede Datei trägt ein Siegel: HMAC-SHA256 über die kanonische Form (Schlüssel sortiert, ohne das Feld `siegel`), Schlüssel `sha256("centric-sicherungsstatus-v1:" + CENTRIC_PFEFFER)`. Das Siegel enthält die Art der Datei, damit ein Probestatus nicht als Jobstatus gilt. Die Projektion enthält nur eine feste Liste von Feldern (Zeit, Ergebnis, Schritt, Code, Zähler, gekürzte Kennungen); Host, Bild, Dauer, Pfade und Prüfsummenlisten fehlen.

Das Siegeln geschieht im Produktionsbild (`werkzeug/ablage-sicherung.mjs sicherungsstatus-veroeffentlichen`), mit dem Pfeffer aus der Dienst-`.env`, den der Host-Job ohnehin liest (`pfeffer_env_anlegen`). Schreibreihenfolge: Kopien, Verzeichnis, Status; alle Schreibvorgänge atomar (tmp, fsync, rename, Modus 0600). Der Job prüft sein Ergebnis anschließend selbst (`lesbar=ja kopienstand=ok`); sonst endet er mit Fehler (Schritt `veroeffentlichen`).

Leseseite (`server/lib/sicherungsstatus.mjs`, eingebunden in `widerrufbuchsicherung.mjs`): Außerhalb von development/test (NODE_ENV des laufenden Prozesses) gilt eine Datei nur mit gültigem Siegel; ein vorhandenes falsches Siegel wird immer abgelehnt. Fail-closed mit den Gründen `status-fehlt`, `status-siegel`, `probe-siegel`, `probe-fehlt`, `status-alt` (älter als 3 h), `status-nicht-ok`, `status-widerspruch`; die Probe gilt höchstens 35 Tage. Die Kopien müssen zum beglaubigten Verzeichnis passen (sha256), sonst gilt der Vergleich als nicht prüfbar. Meldet der Job beglaubigt `ruecksprung` (Vergleich gegen seine Sicherung außer Haus), gilt das im Dienst als Befund „Rücksprung des Zustands“ und die Vorprüfung ist nicht bereit, bis ein späterer Lauf wieder ok meldet.

## 4. Sicherheitsbewertung

Geschützt:

- beschädigte, halb geschriebene, fremde (anderer Pfeffer oder andere Umgebung) und von Hand veränderte Dateien werden abgelehnt;
- Überschreiben durch Dateizugriffsfehler der App;
- eine ältere, gültig gesiegelte Kopie anstelle der neuen (Prüfsumme im Verzeichnis, Verzeichnis im Status);
- ein Probestatus anstelle des Jobstatus (Art im Siegel);
- ein ungesiegelter Host-Status im Produktionsbetrieb wird nicht mehr akzeptiert (die bisherigen Tests wurden darauf umgestellt, nicht abgeschwächt);
- Löschen der Dateien durch die App führt zu fail-closed (nur Verfügbarkeit betroffen).

Nicht geschützt:

- eine App mit Codeausführung: sie kennt den Pfeffer und könnte Siegel fälschen;
- ein kompromittierter Host;
- das Wiedereinspielen einer älteren gültigen Datei; begrenzt nur durch das Alter (Status 3 h, Probe 35 Tage);
- das Siegel beweist nicht, dass die Sicherung außer Haus existiert; das belegen der Host-Job (restic check, Rückholung) und die Probe;
- ein Rücksprung des gesamten Zustandsverzeichnisses (Schnappschuss über Ablage und Zustand) nimmt Kopie und Status mit zurück. Erkannt wird er vom stündlichen Job (Vergleich gegen restic, Meldung `ruecksprung`, siehe oben) und vom Höchststand in der Ablage; die Erkennung kann bis zu etwa eine Stunde dauern, ein stehengebliebener alter Status wird nach 3 h abgelehnt.

## 5. Beigefundener Fehler

Der Probelauf des Verlustwegs zeigte einen Wettlauf in der laufenden Rücksprungprüfung (`widerrufstandRuecksprungPruefen`): Die Prüfung las die Bücher, dann den Höchststand; wurde ein Buch dazwischen fortgeschrieben (mehrstufiges Schreiben bei `verlust-einloesen`), sah das gelesene Buch kürzer aus als der Höchststand, und der Dienst sperrte fälschlich, auch über einen Neustart. Vor dem Sperren wird nun einmal nach 300 ms frisch gelesen (Bücher und Höchststand); ein echter Rücksprung bleibt dabei bestehen und sperrt wie bisher. Test: `pruefungen/sicherungsstatus-bereitstellung.test.js` (gleichzeitiges Schreiben sperrt nicht, echter Rücksprung sperrt; Mutant ohne zweites Lesen rot).

## 6. Produktionsschritte (Betreiber führt aus)

1. Neues Bild über das vorhandene Auslieferungsskript ausliefern.
2. Auf dem Host: aktualisierte `gemeinsam.sh`, `widerrufbuch-sicherung.sh`, `widerrufbuch-probe.sh` aus `deploy/sicherung/` nach `~/centric-sicherung/` kopieren; in `~/.config/centric-sicherung/widerrufbuch.env` `CENTRIC_PROD_IMAGE` auf den neuen Digest setzen. Die Cronzeilen bleiben (`17 * * * *` Job, `45 4 5 * *` Probe).
3. Job einmal von Hand, danach die Probe einmal von Hand laufen lassen (die Probe braucht mindestens zwei Snapshots). Prüfen: `sicherungsstatus-pruefen` im Bild, Ausgabe `job=ok probe=ok kopien=ok bereit=ja`.
4. `.env` des Dienstes, in dieser Reihenfolge, jeweils Container neu erzeugen:
   1. `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS=/zustand/sicherung-status/widerrufbuch-status.json`; prüfen: `/gesund?detail=1` zeigt `widerrufbuchsicherung ok`;
   2. `CENTRIC_ABLOESEBUCH=true`; danach Vorprüfung `docker exec -i centric-dp-web node --input-type=module < werkzeug/abloesebuch-vorpruefung.mjs`;
   3. `CENTRIC_KONTOWIEDERHERSTELLUNG=1` nur, wenn die Vorprüfung mit Ausgang 0 („Verlustweg bereit“) endet.
5. Rückweg: zuerst `CENTRIC_KONTOWIEDERHERSTELLUNG`, dann `CENTRIC_ABLOESEBUCH`, dann `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` entfernen, Container neu erzeugen. Die Projektionsdateien bleiben unschädlich liegen. Bei einem Bild-Rückweg zuerst die Schalter entfernen; das alte Bild erwartet den alten Statuspfad, den die Härtung nicht zulässt, die Variable bleibt dort ungesetzt.

## 7. Ausprobieren mit Demo-Betrieb

Demo-Sitzungen aus `/api/demo` haben keinen zweiten Faktor und sind vom Verlustweg ausgenommen. Ausprobierbar ist der Ablauf mit einem Test- oder Demobetrieb mit mindestens drei Leitungen (Träger plus zwei Freigebende aus verschiedenen Einheiten, keiner in der Einheit des Trägers), jede mit Zugangscode und eigenem zweiten Faktor, angelegt über die Betreiberkonsole. Ablauf über `/api/anmelden` (Oberfläche `src/lib/verlustweg.js` auf der Anmeldeseite): `verlust-melden`, zwei Freigaben (`persoenlich` und `rueckruf` mit Aktenzeichen, je eigener Code des zweiten Faktors), `verlust-einloesen`, `bestaetigen` mit dem neuen Faktor, danach Anmeldung mit der neuen App; der Code der alten App gilt nicht mehr.

Isolierter Probelauf (Wegwerfserver, Loopback, Produktionsmodus, beide Schalter an): `werkzeug/isoliert.sh --zeit 600 -- node werkzeug/verlustweg-probelauf.mjs`. Er prüft: ohne Statusbereitstellung 503; Host-Status ohne Siegel 503; nach dem Veröffentlichen Vorprüfung Ausgang 0 und `/gesund` ok; der volle Verlustweg; verändertes Siegel danach wieder 503. Stand 18.12.2026: bestanden.
