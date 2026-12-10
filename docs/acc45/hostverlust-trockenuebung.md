# Trockenübung Hostverlust (AO-6, E-7, Rest von BETRIEB-1)

Stand: 2026-12-10 · lokal, isoliert, nur synthetische Daten · Werkzeug: `werkzeug/hostverlust-uebung/` · Anleitung: [`../RESTORE-ANLEITUNG.md`](../RESTORE-ANLEITUNG.md) Abschnitt 3a

## 1. Was diese Übung ist und was nicht

Sie übt den Wiederanlauf nach dem Totalverlust eines Hosts **am Datenstand**: Satz prüfen, auf einem leeren Ziel wiederherstellen, Manifest
abgleichen, Server starten, anmelden, Folgen für Widerrufbücher, Verlustbuch und Schlüsselepoche feststellen. Sie ist **keine Zusage** einer
Wiederherstellbarkeit im Betrieb und ersetzt weder die Probe auf einem neuen Host noch die monatliche Wiederherstellungsprobe.

Grundaussage, die die Übung sichtbar macht: **Wiederherstellung setzt eine Kopie außerhalb des Hosts voraus.** Was nur auf dem Host liegt (Ablage,
`zustand/`, lokale Sätze, ein dort liegendes Repository, `.env`), ist mit ihm verloren.

Modell: Der „alte Host“ ist ein Wegwerfordner mit Ablage, Zustand, `.env`, lokalen Sätzen und einem als Verzeichnis nachgebildeten Repository.
Die „Kopie außerhalb“ ist eine Byte-Kopie des Satzes in einem getrennten Ordner, die „Verwahrung“ eine getrennte Datei mit dem Wegwerf-Pfeffer.
restic ist auf dem Übungsrechner nicht installiert und nicht beteiligt (siehe Abschnitt 6).

## 2. Wiederholen

    werkzeug/isoliert.sh --zeit 600 -- bash werkzeug/hostverlust-uebung/lauf.sh

Das Skript legt alles unter einem eigenen Ordner in `/tmp` an (innerhalb von `isoliert.sh` ein Wegwerf-Dateisystem), nutzt Loopback und einen
Wegwerf-Pfeffer, startet nur eigene Server und räumt am Ende auf. Es liest keine `.env` und berührt keinen Betriebsbestand. Erwartung: Ausgang 0,
Gesamtdauer wenige Sekunden. Daten: `deploy/sicherung/ci/befuellte-testdaten.mjs` (3 Räume, 6 Konten, 6 Codezugänge, 5 zweite Faktoren) plus ein
Konto mit bekanntem Übungspasswort und ein Zugangscode (`werkzeug/hostverlust-uebung/ereignisse.mjs`).

## 3. Ablauf und Ergebnis

Lauf vom 2026-12-10, isoliert. Zeiten sind Rechenzeiten der Befehle auf einem lokalen Rechner (ohne Beschaffung eines Hosts, Bild, DNS,
Abruf der Kopie).

| Schritt | Ergebnis |
|---|---|
| 1 Alter Host aufbauen | 64 Dateien in der Ablage, Zustand mit Schlüsselepoche und Konto-Widerrufbuch |
| 2 Sicherung, Prüfung, Kopie außerhalb, Gegenprüfung dort | 63 Dateien, 31428 Bytes, „In Ordnung“, 1,2 s; Sitzungen sind bewusst nicht enthalten |
| 3 Ereignisse **nach** der Sicherung | Zugangscode widerrufen, Konto gesperrt, ein Verlustfall im Verlustbuch vermerkt, Einstellung geändert (Ruhezeit 11 auf 12) |
| 4 Hostverlust (alles auf dem Host gelöscht) | außerhalb der Kopie sind **0** Sätze auffindbar: ohne Kopie außerhalb ist nichts wiederherstellbar |
| 5 Negativfälle gegen die Kopie | falscher oder fehlender Pfeffer, veränderte Datei im Satz, fehlendes `FERTIG`: jeweils abgelehnt (Ausgang 1), Ziel bleibt leer |
| 6a Variante 1, `wiederherstellen --zustand` ohne Bücher | Ausgang 2, Konto-Widerrufbuch fehlt; Daten unangetastet (Zielordner leer), Schlüsselepoche aber schon erneuert |
| 6b Variante 1, ohne Zustand zurückspielen, dann Bücher neu | Manifest-Abgleich 63 gleich, 0 abweichend, 0 fehlend, 0 überzählig; Bestände 3 von 3 lesbar, 7 Konten, 7 Zugänge; Zeiten 0,4 s und 0,2 s; Server healthy nach 0,6 s |
| 6b Anmeldeprobe | Konto-Anmeldung 200 und Zugangscode 200, **obwohl beide nach der Sicherung gesperrt bzw. widerrufen worden waren** (Folge ohne Kopie der Widerrufbücher); Ruhezeit wieder 11 (Änderung nach dem Satz verloren) |
| 6b Verlustbuch | `verlustfaelle-pruefen` Ausgang 0 (kein Befund), obwohl ein Fall eingelöst war: der neue Host kennt ihn nicht |
| 6c Gegenprobe mit Kopie des Verlustbuchs im Zustand (hypothetisch) | Ausgang 2, Befund wird erkannt |
| 6d Bücher nicht neu angelegt | `/gesund` „warnung“ (200); Konto-Anmeldung 503 (fail-closed); Zugangscode 200 |
| 7 Variante 2 (Kopie der Widerrufbücher außerhalb, hypothetisch) | ein Schritt mit `--widerrufbuch-kopie`, 0,2 s; `/gesund` ok; Konto-Anmeldung 401, widerrufener Code 403; Ruhezeit wieder 11 |

## 4. Befunde und Korrekturen

| Nr | Befund | Behandlung |
|---|---|---|
| 1 | Ohne Kopie der Widerrufbücher bricht der naheliegende Weg (`wiederherstellen --zustand`) ab; die Anleitung nannte für den Hostverlust diese Reihenfolge nicht | `RESTORE-ANLEITUNG.md` Abschnitt 3a: Reihenfolge ohne Zustand, dann Bücher neu, dann Start |
| 2 | Wer `kontowiderrufbuch-neu` **vor** dem Zurückspielen auf ein leeres `data/` aufruft, erzeugt einen fremden Anker; das Zurückspielen bricht danach ab | Abschnitt 3a: ausdrücklich nicht in dieser Reihenfolge |
| 3 | Mit gesetztem `CENTRIC_ZUSTAND` in der Umgebung gilt es als Zustandsverzeichnis, auch ohne Parameter | Abschnitt 3a Schritt 3.1 |
| 4 | Nach Hostverlust gelten ohne Kopie der Widerrufbücher nach dem Sicherungsstand widerrufene Codes und gesperrte Konten wieder (so schon in `BEREITSTELLUNG.md` §5.4 beschrieben); die Liste „aus Protokollen“ ist verloren, weil auch die Protokolle des Hosts weg sind | Abschnitt 3a Schritt 5; §3 ergänzt; Server erst nach Abarbeiten der Liste erreichbar machen |
| 5 | „Kein Befund“ von `verlustfaelle-pruefen` beweist nach Hostverlust nichts: das Verlustbuch liegt im Zustandsverzeichnis, das ein neuer Host leer anlegt | `RESTORE-ANLEITUNG.md` Abschnitt 3 ergänzt |
| 6 | Die Datei `lohnfreigabe-widerruf.json` entsteht erst beim ersten Zugriff auf die Lohnfreigabe, nicht beim Start; die Anleitung ließ das als Startprüfung lesen | `RESTORE-ANLEITUNG.md` Abschnitt 3 Hostverlust Schritt 1 korrigiert |
| 7 | Die Entscheidungsübersicht nannte „lokale Sicherung vorhanden“ als Voraussetzung von Weg C, ohne dass sie einen Hostverlust übersteht | Voraussetzungssatz unter der Wegetabelle |

Weitere Folgerungen aus Befund 5 werden außerhalb dieses Repositorys geführt.

## 5. Nur auf einem neuen Host beweisbar (Liste für den Betreiber)

- Docker und Compose aus Repository und Anleitung auf einem frischen Host; Bezug oder Neubau des Bilds per Digest.
- Echte Dateirechte und Besitzer der Einhängungen (Benutzer 1000, Modus 700, schreibgeschütztes Wurzelsystem).
- Caddy, Zertifikate, DNS-Umschaltung als bewusste letzte Handlung.
- Verwahrung des Pfeffers: tatsächliches Auffinden und Gleichheit mit dem Prüfwert der Sicherung (die Übung nutzt eine Wegwerf-Datei).
- Abruf der Kopie außerhalb aus dem echten Ziel (Zugang, Entschlüsselung, Dauer) und Gegenprüfung dort.
- Echte Zeitmessung bis zum Betrieb (RTO), Übung mit einer Person, die den Aufbau nicht kennt.
- restic gegen ein echtes Ziel (Passwort, Zugang); hier nicht geübt.
- Löschbuch (`CENTRIC_LOESCHBUCH=true`): bei eingeschaltetem Buch hängt die Rückkehr gelöschter Daten an einer Kopie von `loeschungen.json`; ausgeschaltet nicht geübt.

## 6. Grenzen der Übung

- Modell statt Betrieb: Orte sind Verzeichnisse; keine Aussage, ob und wo im Betrieb Kopien liegen oder wie aktuell sie sind.
- Ohne restic, ohne Container, ohne Netz, ohne Proxy; Server als Node-Prozess auf Loopback.
- Varianten 1 und 2 sind Fallunterscheidungen („wenn nur der Satz außerhalb liegt“ bzw. „wenn zusätzlich eine Kopie der Widerrufbücher“); welche im Betrieb
  zutrifft, steht nicht hier.
- Der Verlustfall ist nur als Buchzeile nachgebildet (der Faktorwechsel selbst ist durch die Prüfungen des Verlustwegs abgedeckt).
- Gerätewechsel und neue Wiederherstellungscodes seit dem Sicherungsstand (Restrisiko E-16) sind nicht neu geübt.
