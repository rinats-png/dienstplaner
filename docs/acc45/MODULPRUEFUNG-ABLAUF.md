# Modulprüfung der zwölf Branchenmodule – Ablauf nach E-8 (W64)

Grundlage: Betreiberentscheidung 04.12.2026 11:00, Nr. 3. Alle zwölf Branchenmodule werden in autorisierten, **synthetischen**
Prüfbetrieben geprüft: Rollen, Rechte, Datenisolation, Bedienabläufe, Modulschalter und Paketzuordnung. Die technische
Freischaltung aller vier Pakete ist für diese Prüfbetriebe genehmigt, aber **keine Buchung**, keine Rechnung und keine
kommerzielle Freigabe.

Werkzeug: `werkzeug/modulpruefung.mjs`. Lokale Abnahme: `pruefungen/w64-modulpruefung.test.js` (frischer `node server.mjs`,
Wegwerf-Ablage, synthetische Schlüssel).

**Gegen Staging oder Produktion führt das Werkzeug nur der Betreiber aus, und erst nach E-8.** Die Entwicklung hat es nur lokal
ausgeführt.

## 1. Was geprüft wird

Das Werkzeug legt fünf Prüfbetriebe an, jeweils mit den Personen Leitung, Planung und Beschäftigte und dem Namen
`ZZ-MODULPRUEFUNG <paket>`:

- je einen für Sicherheit, Pflege, Klinik und Industrie;
- einen ohne Paket, für Isolation und Paketgrenze. Das ist der eigene Raum des Prüfbetreibers.

Die Ausgabe ist eine Tabelle Modul × Prüfung mit den Werten `bestanden`, `FEHLGESCHLAGEN` und `übersprungen`. Der Exitcode ist 0
nur, wenn nichts fehlgeschlagen ist.

| Prüfung | Inhalt |
|---|---|
| Paket | Das Modul ist im Betrieb seines Pakets gebucht. Klinik enthält Pflege (P-4/W54): Die Pflegemodule laufen auch im Klinik-Betrieb, der „pflege“ nicht zusätzlich bucht. Klinik-Module wirken im Pflege-Betrieb auch eingeschaltet nicht (403). Im Betrieb ohne Paket wirkt kein Modul (403). |
| Aus vorher | Vor dem Einschalten werden Moduldaten mit 403 abgewiesen und nicht gespeichert; das Wachbuch (`POST /api/wachbuch`) antwortet mit 403. |
| Rollen | Planung und Beschäftigte schicken einen Schalter mit. Der gespeicherte Schalter bleibt unverändert. |
| Einschalten | Die Leitung schaltet ein: 200, `eingeschaltetAm` setzt der Server. Mitbestimmungspflichtige Module (Wachbuch, Objektbericht) werden ohne Grundlage abgewiesen; mit Grundlage ist die Bestätigung durch die Leitung vermerkt. |
| Daten | Bei wirkendem Modul wird eine synthetische Probe über den Schreibweg gespeichert. Beim Wachbuch trägt eine eingeteilte Beschäftigte über `POST /api/wachbuch` ein. |
| Sicht | Beschäftigte lesen den Betrieb (200), ohne die Mitbestimmungsgrundlage. |
| Isolation | Kein anderer Prüfbetrieb sieht Daten oder Namen dieses Betriebs. |
| Ausschalten | Die Leitung schaltet aus; in umgekehrter Reihenfolge, damit abhängige Module zuerst ausgehen. Eine neue Änderung an den Moduldaten wird danach mit 403 abgewiesen; was gespeichert ist, bleibt lesbar. |
| Maske | Die Oberfläche des Moduls ist im Quelltext dieses Stands registriert (`src/module/index.js`), und die App-Hülle unter der Basis-URL antwortet mit 200. Die Bedienung im Browser deckt `e2e/branchenmodule-ablauf.spec.mjs` und `e2e/branchenmodule-rest.spec.mjs` ab. |

**übersprungen** ist erwartet nur bei „Daten“ für Objektbericht und Kontimodelle. Beide haben keine eigenen Moduldaten: Sie
rechnen bzw. zeigen über vorhandene Daten. Lokal ergibt das 106 bestanden · 0 fehlgeschlagen · 2 übersprungen.

Davor prüft der Abschnitt „Vorbereitung“:

- Anlage und Anmeldung;
- Freischaltung: `pakete = [paket]`, ohne `paketZustimmungen` und ohne `paketGrundlage`;
- der Betrieb ohne Pilot bucht nichts;
- Klinik bucht Pflege nicht zusätzlich;
- die Preisquelle rechnet Klinik + Pflege wie Klinik allein;
- kein Paket ist buchbar.

## 2. Freischaltung ohne Buchung (E-6, W12/W13)

Die Pakete stehen in Zustand 3, und `PAKET_FREIGABEN` ist leer. Zubuchen geht nur mit **Pilot**: `preisgestaltung.pilot` mit
Grund, gesetzt nur vom Betreiber. Das bedeutet „freigeschaltet, nicht berechnet“. Das Werkzeug gibt `pakete` und den Pilot beim
Anlegen des Prüfbetriebs mit (`POST /api/bestand-anlegen`). Dort gilt dieselbe Paketregel wie beim Betreiber-PUT
(`paketfelderGeprueft`, G9), und Pilot-Tag und -Herkunft setzt der Server.

Das Werkzeug legt nichts davon an:

- keine `paketZustimmungen`;
- keine `paketGrundlage`;
- keinen Wechsel der Preisversion;
- keine Rechnung.

Ein Weg, der nur über eine Buchung freischaltet, wurde nicht gebraucht.

## 3. Benötigte Zugänge (keine Werte in Dokumenten, Tickets oder Protokollen)

| Variable | Wofür |
|---|---|
| Verwalterschlüssel | Legt den Betreiberzugang der Prüfung über `/einrichten` an (eigener neuer Raum `r-…`). Gegen Staging oder Produktion **nur** verdeckt über `--schluessel-stdin` (F14b, unten). `CENTRIC_ADMIN` aus der Umgebung nimmt das Werkzeug nur gegen 127.0.0.1/localhost an. |
| `CENTRIC_ZWEIFAKTOR_NACHWEIS` | Nur in production: Nachweis des Verwalterfaktors, 15 Minuten gültig. Holen mit `POST /einrichten/zweifaktor {aktion:"nachweis", zweifaktor:"<Code>"}`. |
| `MODULPRUEFUNG_BESTAETIGT` | Muss genau den Host der Basis-URL nennen (z. B. `app.centric-dienstplanung.de`). Ohne diese Bestätigung läuft das Werkzeug nur gegen 127.0.0.1/localhost. |
| `MODULPRUEFUNG_BETREIBERCODE` | Nur zum Aufräumen: ein Betreiberzugang des Betreibers. Dazu `MODULPRUEFUNG_ZWEIFAKTOR`, der aktuelle Code seines zweiten Faktors. |

Den zweiten Faktor des frisch angelegten Prüf-Betreiberzugangs richtet `werkzeug/betreiber-faktor-vorlauf.mjs` beim ersten
Anmelden ein; das Werkzeug importiert ihn selbst. Das Geheimnis bleibt im Speicher des Laufs. Nach dem Aufräumen gibt es den
Zugang nicht mehr.

Codes, Token und Schlüssel erscheinen weder in der Ausgabe noch in der Zustandsdatei; sie werden geschwärzt. In der
Zustandsdatei stehen nur Basis, Zeitpunkt und Raumkennungen.

**Eingabeweg des Verwalterschlüssels (F14b, [ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md](ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md)):**
`--schluessel-stdin` liest den Schlüssel am Terminal verdeckt (Rohmodus, kein Echo; Aufforderung auf stderr). Ohne Terminal
gilt die erste Zeile von stdin, etwa aus dem Passwortmanager per Pipe oder über einen Dateideskriptor (`0<&3`). Der Schlüssel
bleibt nur im Speicher des Prozesses. Er steht nie in einem Argument, nie in einer Umgebungsvariable der Shell, nie in der
Shell-Historie, nie in Ausgabe, Zustandsdatei, Protokoll, Chat oder Projektdatei. Gegen eine fremde Basis bricht das Werkzeug
mit `CENTRIC_ADMIN` in der Umgebung ab (Exit 2). Es bleibt bei synthetischen Prüfbetrieben (`ZZ-MODULPRUEFUNG`) und der
Bestätigung des Hosts. Fehlendes Staging wird nicht durch unkontrollierte Produktionsprüfungen ersetzt.

## 4. Ablauf (Betreiber, nach E-8)

1. Prüfen, dass die Sicherung des Tages gelaufen ist (`docs/BETRIEB-SICHERUNG.md`). Das Werkzeug legt nur neue Räume an und
   ändert keine bestehenden. Einen Rückweg gibt es trotzdem.
2. Arbeitsstand: derselbe Commit wie das ausgelieferte Bild. Die Maskenprüfung liest den Quelltext.
3. Staging zuerst, dann die Produktion; je Ziel ein eigener Lauf:

   ```sh
   export CENTRIC_ZWEIFAKTOR_NACHWEIS=…        # frisch, 15 Minuten
   export MODULPRUEFUNG_BESTAETIGT=app.centric-dienstplanung.de
   node werkzeug/modulpruefung.mjs --basis https://app.centric-dienstplanung.de --schluessel-stdin \
     --zustand ~/modulpruefung-$(date +%F).json
   # fragt: „Verwalterschlüssel (verdeckt …)“ — aus dem Passwortmanager einfügen, Enter; danach Zwischenablage leeren
   ```

4. Die Tabelle ablegen; es sind keine Werte enthalten. Erwartet werden 0 `FEHLGESCHLAGEN`; `übersprungen` nur wie in
   Abschnitt 1.
5. Die Variablen wieder entfernen: `unset CENTRIC_ZWEIFAKTOR_NACHWEIS MODULPRUEFUNG_BESTAETIGT`. Der Verwalterschlüssel
   war nie eine Variable.

Das Werkzeug geht mit den Bremsen des Servers um. Bei 429 wartet es die angesagte Zeit ab, höchstens dreimal je 120 s, statt
sie zu umgehen. Ein Lauf braucht 20 Minuten oder weniger; sonst muss sich der Betreiber zum Löschen neu anmelden (Frische der
Sitzung).

## 5. Aufräumen

- Am Ende eines Laufs löscht das Werkzeug die vier Paket-Prüfbetriebe (`POST /api/raum-loeschen`). Dabei fallen auch deren
  Zugänge und Sitzungen weg. Danach steht in der Zustandsdatei nur noch der eigene Raum des Prüfbetreibers (Paket „ohne“). Den
  kann ein Betreiber nicht selbst löschen.
- Löschen mit einem Betreiberzugang des Betreibers:

  ```sh
  export MODULPRUEFUNG_BETREIBERCODE=… MODULPRUEFUNG_ZWEIFAKTOR=…
  node werkzeug/modulpruefung.mjs --basis https://app.centric-dienstplanung.de --aufraeumen ~/modulpruefung-<Tag>.json
  unset MODULPRUEFUNG_BETREIBERCODE MODULPRUEFUNG_ZWEIFAKTOR
  ```

  Damit sind auch der Prüf-Betreiberzugang und sein Faktor gelöscht. Alternativ geht das in der Betreiberkonsole
  („Raum löschen“ mit der Raumkennung aus der Zustandsdatei).
- Bricht ein Lauf ab, stehen alle schon angelegten Räume in der Zustandsdatei; `--aufraeumen` löscht sie. Mit `--behalten`
  bleiben alle fünf Räume für eine Sichtprüfung im Browser stehen; danach `--aufraeumen`.
- Kontrolle: Die Betreiberkonsole zeigt keinen Raum mit `ZZ-MODULPRUEFUNG` mehr.

## 6. Grenzen

- Nur synthetische Namen (`ZZ-MODULPRUEFUNG …`, Personen `ZZ Pruefung-…`). Keine echten Personen, keine E-Mail-Adressen, keine
  E-Mail an Kunden.
- Kein Live-Schalter wird geändert; alle Schalter bleiben, wie sie sind. Der Modulstatus in der Registry ist „vorläufig“, und das
  Werkzeug setzt ihn nicht.
- Kein realer Vertrag wird berührt: nur eigens angelegte Räume, keine Buchung, keine Preisversion, keine Rechnung.
- Ohne `MODULPRUEFUNG_BESTAETIGT` ist eine fremde Basis gesperrt (Exitcode 2).
