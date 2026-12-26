# W242 – Demoraum `demo-schau`: abweichende Betriebskennungen (Analyse, 07.12.2026)

Code-Stand: `origin/w225/hotfix-90c04c40` (df2b4101). Nur gelesen und lokal synthetisch nachgestellt (Dateiablage im
Wegwerfordner, Handler `daten.mjs` und `einrichten.mjs`). Kein ssh, kein Produktionszugriff, keine Codeänderung. Den
Produktionsstand (Reihenfolge, Kennungen, Bindungen) gibt der Auftrag vor; er wurde nicht selbst geprüft.

| Stelle | Produktion | Code erwartet (`DEMO_KENNUNGEN`) |
|---|---|---|
| 0 | Lindenhof `m_sifilei` | `m-nordwacht` |
| 1 | Nordwacht `m_f8bqn8d` | `m-lindenhof` |
| 2 | Steinbach `m_79ns414` | `m-steinbach` |

## Ergebnis

Im laufenden Betrieb schadet die Abweichung nicht. `DEMO_KENNUNGEN` wirkt serverseitig nur in `demoGestaltPruefen`,
also beim Anlegen eines **leeren** Raums mit Vorlage `demo`. Die drei gebundenen Zugänge öffnen jeweils ihren Betrieb
(nachgestellt). Gefährlich sind zwei Bedienwege: das Bereitstellungsskript (Reihenfolge) und jede Änderung an den
Kennungen oder Betrieben (Entwertung).

## Verhalten je Funktion

| Funktion | Verhalten bei der Abweichung |
|---|---|
| `/api/demo`, `/api/demos`, Code-Anmeldung, laufende Sitzung | unverändert in Ordnung; Bindung allein über die Kennung |
| „Demo neu befüllen / zurücksetzen“ | **gibt es nicht.** `/api/bestand-anlegen` auf den belegten Raum: 409. `/api/raum-loeschen` auf den eigenen Raum der Betreibersitzung: 400. Die Schaltfläche „Demo-Bestand anlegen“ erscheint nur bei leerem Raum |
| Vorlagen (`leer`, `test`, `demo`) | nur für neue Räume; ein neu angelegter Demoraum bekäme die Code-Kennungen. `demo-schau` bleibt unberührt |
| Geplante Läufe (Datenschutz, Übergang, Verfall, Aufräumen) | kein Bezug auf die festen Kennungen (Suche im Servercode); Demo-Sonderregeln hängen am Raumnamen `demo-` |
| Mail, Zweitfaktor-Ausnahme, Kundenraumschutz | hängen am Raumnamen bzw. am Merkmal `demo`, nicht an Kennungen |
| Oberfläche | `DEMO_KENNUNGEN` nur in `demobestand()` (Erstbefüllung). Startseite ordnet nach `gruppe`; keine Abhängigkeit von Kennungen |
| `/einrichten` (neuer Code) | nimmt die **Stelle**, nicht die Kennung, und bindet an das, was dort steht |
| `werkzeug/zugaenge-anlegen.sh` | **fehlerhaft für diesen Raum** (siehe R1) |
| Betreiberkonsole „Löschen“ am Betrieb | entwertet dessen Demozugang dauerhaft (siehe R2) |

## Risiken

**R1 – fremde Zuordnung durch das Skript (mittel; nur Demodaten).** Das Skript legt fest `0 = Nordwacht`,
`1 = Lindenhof`, `2 = Steinbach` an. In Produktion ist 0 Lindenhof und 1 Nordwacht. Solange alle drei Zugänge aktiv
sind, überspringt es sie. Wird der Zugang an Stelle 0 oder 1 zurückgezogen und das Skript erneut ausgeführt, entsteht
ein Zugang mit dem Namen des anderen Betriebs. Nachgestellt: „Nordwacht“ an Stelle 0 wird an `m_sifilei` (Lindenhof)
gebunden und öffnet Lindenhof. Der zurückgezogene Betrieb bekommt so keinen richtig benannten Ersatz.

**R2 – Entwertung durch Änderung der Kennungen (mittel).** Eine „Neubefüllung“ ist nur über ein Betreiber-`PUT` auf
`/api/bestand` (oder Löschen und Neuanlegen in der Konsole) denkbar. Neue Kennungen gelten als Entfernen plus Anlegen:
`betriebsfolge.entfernt` erhält alle alten Kennungen. Nachgestellt:

- `PUT` mit den Code-Kennungen wird angenommen (200); alle drei Demozugänge antworten danach 403.
- `/api/demos` zeigt die drei toten Karten weiter an.
- `/einrichten/bindung` bindet nicht neu („schon gebunden“).
- Neue Zugänge scheitern mit 409, solange die alten nicht zurückgezogen sind. Die Doppelprüfung vergleicht die
  gespeicherte Stelle, auch bei toten Zugängen.
- Zurückbenennen auf die alten Kennungen belebt nichts.

Fremdzugriff entsteht dabei nicht (fail-closed). Eine Entwertung durch `betriebsfolge` ist endgültig.

**R3 – Umsortieren allein (niedrig).** Erlaubt (200), die gebundenen Zugänge folgen ihrer Kennung. Die in den Konten
gespeicherte Stelle `betrieb` wird aber nicht nachgeführt. `/api/demos`, die Doppelanzeige der Konsole, die
409-Doppelprüfung, `kunde-abloesung.mjs` und das Skript rechnen mit dieser Stelle. Sie wäre danach veraltet
(nachgestellt: `/api/demos` liefert die alten Stellen). Umsortieren allein behebt also nichts.

## Weiterleben ohne Datenänderung (Empfehlung)

1. `demo-schau` so lassen. Funktional fehlt nichts.
2. `zugaenge-anlegen.sh` **nicht** zum Ersetzen von Demozugängen in diesem Raum verwenden. Ersatz von Hand: erst
   `GET /einrichten/bindung?bestand=demo-schau`, dann `POST /einrichten` mit der dort gezeigten Stelle
   (Lindenhof 0, Nordwacht 1, Steinbach 2), `demo: true`, passendem Namen und Gruppe; danach die Bindung erneut ansehen.
3. In `demo-schau` keine Betriebe löschen, umbenannt neu anlegen oder umsortieren.
4. Folgepaket (Code, nicht Teil von W242): Skript soll die Stelle über den Betriebsnamen aus dem Trockenlauf bestimmen
   und bei Abweichung abbrechen; der Kommentar dort zu den festen Kennungen gilt für Altbestände nicht.

## Möglicher Angleich (nur falls gewünscht; Betreiberentscheidung)

Nutzen gering: nur Gleichlauf mit Code und Skript. Ablauf, alles auf synthetischen Daten:

1. Sicherung ziehen und prüfen.
2. Alle drei Demozugänge zurückziehen (Konsole „Demozugänge“).
3. Betreiber-`PUT`: Reihenfolge Nordwacht, Lindenhof, Steinbach und Kennungen `m-nordwacht`, `m-lindenhof`,
   `m-steinbach`. Dafür gibt es keine Oberfläche; es wäre ein gezielter API-Aufruf.
4. Drei neue Demozugänge (Stellen 0, 1, 2) mit dem Skript. Nachgestellt: jeder öffnet seinen Betrieb.
5. Live prüfen: drei Karten, jede im richtigen Betrieb.

Folgen: neue Zugangs-Kennungen, offene Demositzungen enden, `betriebsfolge` führt die alten Kennungen dauerhaft.
**Nicht geprüft:** Nebenablagen je Kennung (Veröffentlichungsstand, Zustellung, Push, Erstanmeldemarken, Kalenderfeeds
u. a.) bleiben unter der alten Kennung zurück; ob Pläne und Monatsstände beim Umbenennen vollständig mitgehen, ist vor
einem Angleich an einer Wegwerfkopie des Raums zu prüfen. Rückweg ist die Wiederherstellung der Dateiablage aus der
Sicherung, nicht das Zurückbenennen (siehe R2).

Alternative ohne Umbenennen: ein zweiter, neuer Demoraum (`demo-…`) mit Vorlage `demo` und eigenen Zugängen, danach die
alten Demozugänge zurückziehen. `demo-schau` bleibt für den Betreiberzugang bestehen. Nicht nachgestellt.
`demo-schau` selbst zu löschen, scheidet aus: Die Löschung nimmt alle Konten des Raums mit, auch Betreibercodes.

## Nachweis

Einmaliger Vitest-Lauf gegen den Hotfix-Stand (1 Test bestanden, Ausgabe als Protokoll ausgewertet). Der Test ist
nicht eingecheckt: Der Basiszweig dieser Unterlage enthält den W225-Code noch nicht.
