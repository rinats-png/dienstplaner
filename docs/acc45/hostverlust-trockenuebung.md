# Trockenübung Hostverlust (AO-6, E-7, Rest von BETRIEB-1)

Stand: 2026-12-10 · lokal, isoliert, nur synthetische Daten · Werkzeug: `werkzeug/hostverlust-uebung/` · Reihenfolge der Schritte: [`../RESTORE-ANLEITUNG.md`](../RESTORE-ANLEITUNG.md) Abschnitt 3a

## 1. Zweck

Die Übung probt das Verfahren des Wiederanlaufs auf einem neuen, leeren Host am Datenstand: Satz prüfen, wiederherstellen, Manifest abgleichen,
Server starten, anmelden. Sie ist keine Zusage und ersetzt weder die Probe auf einem neuen Host noch die monatliche Wiederherstellungsprobe.
Grundsatz: Wiederherstellung setzt aktuelle Kopien der Sicherungssätze und aller Zustandsbücher außerhalb des Hosts voraus.

Modell: Der Ausgangshost ist ein Wegwerfordner (Ablage, Zustand, lokale Sätze, als Verzeichnis nachgebildetes Repository). Die Kopie außerhalb ist
eine Byte-Kopie des Satzes in einem getrennten Ordner, die Verwahrung eine getrennte Datei mit einem Wegwerf-Pfeffer. restic ist auf dem Übungsrechner
nicht installiert und nicht beteiligt.

## 2. Wiederholen

    werkzeug/isoliert.sh --zeit 600 -- bash werkzeug/hostverlust-uebung/lauf.sh

Alles liegt in einem eigenen Ordner unter `/tmp` (innerhalb von `isoliert.sh` ein Wegwerf-Dateisystem), nur Loopback, Wegwerf-Pfeffer. Das Skript liest
keine `.env`, berührt keinen Betriebsbestand, startet nur eigene Server und räumt am Ende auf. Erwartung: Ausgang 0, wenige Sekunden. Daten:
`deploy/sicherung/ci/befuellte-testdaten.mjs` (3 Räume, 6 Konten, 6 Codezugänge, 5 zweite Faktoren) plus ein Konto und ein Zugangscode für die
Anmeldeprobe (`testdaten-zusatz.mjs`).

## 3. Ablauf und Prüfungen

| Schritt | Prüfung |
|---|---|
| 1 Ausgangshost aufbauen | Testdaten und Zusatzdaten angelegt |
| 2 Sicherung erzeugen, prüfen, Kopie außerhalb ablegen, dort gegenprüfen | „In Ordnung“ (63 Dateien, 31428 Bytes) |
| 3 Hostverlust | Ausgangshost entfernt; Kontrolle, dass nur die Kopie außerhalb bleibt |
| 4 Abgelehnte Eingaben | falscher Pfeffer, fehlender Pfeffer, veränderte Datei im Satz, fehlendes `FERTIG`: jeweils Ausgang 1, Zielverzeichnis bleibt leer; das Skript bricht mit Ausgang 1 ab, wenn eine dieser Eingaben angenommen wird |
| 5 Durchlauf A (Satz und Pfeffer) | ohne Zustand zurückspielen; Manifest-Abgleich 63 gleich, 0 abweichend, 0 fehlend, 0 überzählig; Bestände 3 von 3 lesbar; Bücher und Schlüsselepoche anlegen; Server healthy; Anmeldeprobe Konto und Zugangscode muss je HTTP 200 ergeben, sonst bricht das Skript ab |
| 6 Durchlauf B (zusätzlich Kopie der Bücher) | ein Schritt mit `--zustand` und `--widerrufbuch-kopie`; Server healthy; Anmeldeprobe wie in Durchlauf A |

Gemessen (lokal, ohne Beschaffung eines Hosts, Bild, DNS und Abruf der Kopie): Sicherung 1,2 s, Wiederherstellung 0,1 s, Bücher und Epoche 0,3 s, Server
bereit nach 0,8 s; Gesamtdauer etwa 4 s.

## 4. Nur auf einem neuen Host beweisbar

- Docker und Compose aus Repository und Anleitung auf einem frischen Host; Bezug oder Neubau des Bilds per Digest.
- Echte Dateirechte und Besitzer der Einhängungen (Benutzer 1000, Modus 700, schreibgeschütztes Wurzelsystem).
- Caddy, Zertifikate, DNS-Umschaltung als letzte Handlung.
- Auffinden des Pfeffers in seiner Verwahrung und Gleichheit mit dem Prüfwert der Sicherung.
- Abruf der Kopie außerhalb aus dem echten Ziel (Zugang, Entschlüsselung, Dauer) und Gegenprüfung dort.
- Echte Zeitmessung bis zum Betrieb; Übung mit einer Person, die den Aufbau nicht kennt.
- restic gegen ein echtes Ziel.

## 5. Grenzen

- Modell statt Betrieb: Orte sind Verzeichnisse; die Übung sagt nichts über die tatsächlich vorhandenen Kopien.
- Ohne restic, Container, Netz und Proxy; Server als Node-Prozess auf Loopback.
- Das Löschbuch (`loeschungen.json`) ist nicht Teil dieser Übung.
