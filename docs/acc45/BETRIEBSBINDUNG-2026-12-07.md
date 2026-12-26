# W225 – Betriebsbindung der Zugänge (Analyse, 07.12.2026)

Anlass: E-8-Befund „Demozuordnung“ (`docs/acc45/E8-PROTOKOLL-2026-12-07.md`). Im Demoraum öffnen zwei Demozugänge
den jeweils anderen Betrieb. Ursache: Zugänge ohne Betriebskennung (`mandantId`) finden ihren Betrieb nur über die
Position `betrieb` in `bestand.mandanten`. Stand des Codes: `acc45/steuerung-archiv` 62239724.

## Kernbefund

1. `codeBindung` (`server/lib/erstbefuellung.mjs`) gibt für einen Code ohne Kennung in einem Raum mit mehreren
   Betrieben `ok: true, mandantId: null` zurück: Die Sitzung entsteht ohne Kennung und findet ihren Betrieb über die
   Position.
2. `arbeitssitzungPruefen` (`server/lib/arbeitssitzung.mjs`, Codezweig „legacy“) prüft eine Code-Sitzung ohne Kennung
   und ohne Person nie gegen den Bestand. Was der Index heute zeigt, gilt.
3. `eigenerMandant` und `gespeicherterBetrieb` (`server/lib/rechte.mjs`) lösen nur über den Index auf. Ein Index
   außerhalb der Liste fällt still auf `mandanten[0]` zurück. Nach dem Löschen eines Betriebs öffnet so ein Code ohne
   Kennung, dessen Stelle es nicht mehr gibt, den ersten Betrieb des Raums.
4. Die Betriebsliste eines Raums ändert nur der Betreiber, und zwar über `PUT` aus der Konsole
   (`zusammenfuehren`, `SCHREIBEN_BETREIBER`). Dabei kann er Betriebe anlegen, löschen und umsortieren. Die Reihenfolge
   kommt aus der Übermittlung, und eindeutige Kennungen werden nicht verlangt. Kundenrollen können die Gestalt nicht
   ändern (`einzigerEigenerBetrieb`), Wiederherstellungen arbeiten je Kennung an der alten Stelle
   (`sicherungen.mjs`).

**Bewertung:** Für echte Betriebe ist kein Weg belegt, auf dem ein Zugang **heute** Daten eines anderen echten Betriebs
oder Raums erreicht. Räume sind nie über einen Index verbunden. Codes mit Kennung werden bei jeder Anmeldung und
Anfrage gegen die Position geprüft (fail-closed). Die 4 echten Zugänge ohne Kennung liegen laut E-8 in Räumen mit genau
einem Betrieb.

Latent besteht die Lücke trotzdem. Ein Betreiber-`PUT`, der einem solchen Raum einen Betrieb voranstellt oder Betriebe
löscht oder umsortiert, lenkt Codes ohne Kennung (und ihre laufenden Sitzungen) auf einen anderen Betrieb desselben
Raums. Der Rückfall auf `mandanten[0]` verschärft das.

## Wegetabelle

Legende: **K** = entscheidet über die Kennung; **P+K** = Position, gegen die Kennung geprüft (fail-closed);
**P** = nur Position (Lücke).

| Weg | Stelle | Bindung vorher | Bewertung / Änderung W225 |
|---|---|---|---|
| Code-Anmeldung `/api/anmelden` | `daten.mjs` → `codeBindung` | mit Kennung P+K; ohne Kennung, 1 Betrieb an Stelle 0: migriert zu K; ohne Kennung sonst: **P** | **S1:** ohne Kennung und nicht eindeutig → abgewiesen (`ohne-kennung-mehrdeutig`) |
| Demo `/api/demo` | `daten.mjs` → `codeBindung` | wie oben; Demoraum hat 3 Betriebe → **P** | S1 wirkt gleich. Zusätzlich prüft `/api/demo` jetzt wie die Anmeldung `laeuftAb` |
| Laufende Code-/Demo-Sitzung | `arbeitssitzungPruefen` (legacy) | mit Kennung P+K je Anfrage; ohne Kennung und ohne Person **P**, ungeprüft | **S2:** ohne Kennung nur gültig, wenn der Raum genau einen Betrieb hat und die Stelle 0 ist; sonst Sitzung beendet |
| Auflösung in allen Fachwegen (Lesen, Schreiben, Kalender, Push, Import, Planer, Abschluss …) | `eigenerMandant`, `gespeicherterBetrieb` | **P**, Rückfall auf `mandanten[0]` | **S3:** mit Kennung K (genau ein Treffer, sonst null); ohne Kennung P ohne Rückfall (außerhalb → null) |
| Konto/Mitgliedschaft (Betriebsauswahl) | `betriebsauswahl.mjs` | P+K (Mitgliedschaft trägt beides) | unverändert sicher. Funktionsrollen tragen die Kennung in der Sitzung, Mitarbeitende und Betriebsrat nicht. Je Anfrage prüft `arbeitssitzungPruefen` Position = Mitgliedschaftskennung |
| Laufende Kontositzung | `arbeitssitzungPruefen` Schritt 5 | P+K | unverändert; mit S3 zusätzlich K bei Sitzungen mit Kennung |
| Einladung ausstellen/einlösen | `einladungen.mjs` | Ausstellen nur mit Sitzungskennung = Betrieb; Einlösen P+K | sicher (fail-closed). Nach Umsortieren muss neu eingeladen werden |
| Sicherungsschlüssel | `sicherungsschluesselPruefen` | Kennung Pflicht, P+K; Ersteller-Code ohne Kennung: Index-Gleichheit | sicher (fail-closed) |
| Kalender-/Feed | `kalender.mjs` (`feedPersonGilt`) | Feed K; Einrichtung über `eigenerMandant` der Sitzung | folgt S2/S3 |
| Kontowiederherstellung (Verlustweg, Vier Augen) | `kontowiederherstellung-zugang.mjs` | `codeBindung` + Kennung Pflicht; sonst P+K | sicher; mit S1 fallen Codes ohne Kennung in Mehrbetriebsräumen ausdrücklich heraus (vorher schon durch `leer(mandantId)`) |
| Verwalter `/einrichten` (neuer Code) | `betriebFuerNeuenCode` | P+K, Kennung eindeutig Pflicht | sicher |
| Verwalter `/einrichten/bindung` | `einrichten.mjs` | bindet nur, wenn die Position auf die genannte Kennung zeigt | **S5:** ausdrückliche Umbindung auf eine andere Kennung, nur mit `abweichend: true`. Das ist der Weg zur Wiederherstellung durch einen Menschen |
| Betreiber-`PUT` (Betriebe anlegen, löschen, sortieren) | `rechte.mjs` `SCHREIBEN_BETREIBER`, `daten.mjs` | Reihenfolge aus der Übermittlung, Kennungen ungeprüft | **S4** (`betriebslisteAenderung`): Ändert sich die Folge der Kennungen, braucht jeder Betrieb eine eindeutige Kennung, und im Raum darf kein nicht gesperrter Zugang ohne Kennung liegen. Sonst 409 `BETRIEBSLISTE_BINDUNG`, nichts geändert |
| Betreiber-Sitzung | – | kein Betrieb | unverändert |
| Wiederherstellung eines Betriebs | `sicherungen.mjs` | über die Kennung, an der Stelle des Betriebs | sicher |
| Erstbefüllung/Provisionierung | `bestand-anlegen`, `provisionierung.mjs` | Code/Mitgliedschaft mit Kennung | sicher |

## Verhalten bei Änderungen der Betriebsliste (nach W225, belegt in `pruefungen/w225-betriebsbindung.test.js`)

| Änderung durch den Betreiber | Raum mit ungebundenem Zugang (ohne Kennung) | Code/Sitzung mit Kennung | Kontositzung |
|---|---|---|---|
| Betrieb anlegen (hinten oder vorn) | **abgewiesen** (409), nichts geändert, niemand ausgesperrt | unverändert bzw. bei verschobener Stelle abgewiesen | wie Code mit Kennung |
| Umsortieren | abgewiesen (409) | Anmeldung 403, laufende Sitzung 401 (`mandant-verschoben`), kein fremder Betrieb. Alte Folge zurück: gilt wieder, nichts gesperrt | abgewiesen (`mandant-verschoben`) |
| Betrieb löschen | abgewiesen (409); vorher hätte ein Code ohne Kennung nach Löschen bis auf einen Betrieb sich eindeutig an den **falschen** gebunden | eigener gelöscht: 403, kein Rückfall auf den verbleibenden Betrieb; eigener verbleibt: weiter der eigene | wie Code mit Kennung |
| doppelte oder fehlende Kennung | abgewiesen (422 durch bestehende Prüfung bzw. 409) | – | – |
| Betrieb aus Sicherung wiederherstellen | Stelle und Kennung bleiben (je Kennung) | unverändert | unverändert |
| Bearbeiten ohne Änderung der Folge | erlaubt (auch Räume mit einem Betrieb ohne Kennung) | – | – |

Codes mit Kennung bleiben nach einem Umsortieren fail-closed gesperrt, bis die alte Folge zurück ist. Eine Bindung
allein über die Kennung (Position nur noch Hinweis) wäre der nächste Schritt. Dafür müssten alle Stellen nachgezogen
werden, die `betrieb` roh verwenden (Einladung, Kontowiederherstellung, Provisionierung, Mitgliedschaft). Das ist als
Betreiberentscheidung vorgeschlagen und nicht Teil von W225.

## Umstieg: welche heute funktionierenden Zugänge abgewiesen werden

| Art | Zahl (Stand E-8) | Wirkung nach Auslieferung | Wiederherstellung durch einen Menschen |
|---|---|---|---|
| Demozugänge im Demoraum (ohne Kennung, 3 Betriebe) | 3 | `/api/demo`, Code-Anmeldung und laufende Demositzungen abgewiesen | `GET /einrichten/bindung?bestand=<demoraum>` (Trockenlauf). Danach `POST` mit `zuordnung: [{kennung, mandantId, abweichend: true}]` für die vertauschten Zugänge (Lindenhof → `m-lindenhof`, Nordwacht → `m-nordwacht`, Steinbach wie gezeigt) |
| Echte Codes ohne Kennung, 1 Betrieb, Stelle 0 | 4 (Stelle laut E-8 nicht erhoben) | **nicht** abgewiesen; bei der nächsten Anmeldung wird die Kennung ergänzt (wie bisher). Bis dahin weist S4 Änderungen der Betriebsliste dieses Raums ab | – |
| Echte Codes ohne Kennung, 1 Betrieb, Stelle ≠ 0 | unbekannt, vermutlich 0 | abgewiesen (vorher Rückfall auf `mandanten[0]`) | `/einrichten/bindung` mit `abweichend: true` |
| Echte Codes ohne Kennung in Räumen mit mehreren Betrieben | laut E-8: 0 | abgewiesen | `/einrichten/bindung` |

**Vor der Auslieferung prüfen** (nur lesend, Betreiber): `GET /einrichten/bindung` für die Räume der 4 echten Zugänge
ohne Kennung. Alle müssen `betrieb: 0` zeigen und der Raum genau einen Betrieb haben. Dann wird niemand ausgesperrt.

## Demozugänge reversibel deaktivieren (nur geprüft, nicht ausgeführt)

- **Sperren** (`/api/zugang-sperren`, Konsole „zurückziehen“) trägt den Zugang ins Widerrufbuch ein. Das ist dauerhaft
  (E-M6) und deshalb **nicht reversibel**. Nicht verwenden.
- **`CENTRIC_DEMO`** (`server/lib/schalter.mjs`, `demoAn`) wirkt **nur** auf `POST /api/demo` (403) und `GET /api/demos`
  (leere Liste). Er wirkt **nicht** auf die Code-Anmeldung mit einem Democode und **nicht** auf laufende Demositzungen
  (bis zu 12 h, `arbeitssitzungPruefen` fragt den Schalter nicht). Reversibel: `.env` ändern und den Container neu
  erzeugen.
- **Vor der Korrektur, reversibel:** `CENTRIC_DEMO` entfernen (Kopie der `.env` vorher), Container neu erzeugen. Danach
  laufende Demositzungen auslaufen lassen (höchstens 12 h). Die Democodes kennt nur, wer sie angelegt hat. Die Daten sind
  synthetisch, deshalb ist das Restrisiko gering. Rückweg: Zeile wieder setzen, neu erzeugen.
- **Mit der Korrektur (W225):** Die 3 Demozugänge sind ohne weiteren Eingriff fail-closed abgewiesen, auch die
  laufenden Sitzungen. Reaktivierung über `/einrichten/bindung` (S5), ohne Widerrufbuch und vollständig reversibel.
- Hinweis: `laeuftAb` an einem Demozugang wirkte bisher nicht auf `/api/demo` (nur auf `/anmelden`). Mit W225 wirkt es
  auf beiden Wegen, ist aber eine Datenänderung und nicht empfohlen.

## Restrisiken und offene Punkte

- Kontositzungen von Mitarbeitenden und Betriebsrat tragen bewusst keine Kennung (`kennungZulaessig`). Sie werden bei
  jeder Anfrage gegen die Mitgliedschaft geprüft (Position = Kennung) und sind damit fail-closed. Zwischen dieser
  Prüfung und einem erneuten Lesen des Bestands innerhalb derselben Anfrage löst `eigenerMandant` für sie weiter über die
  Position auf. Ein Fenster besteht nur, wenn der Betreiber genau dann umsortiert.
- Die Umbindung mit `abweichend: true` ist eine starke Verwalterhandlung (Verwalterschlüssel). Sie wird protokolliert
  (`umgebundenVon` am Zugang). Für echte Kundenzugänge nur nach Rückfrage beim Kunden verwenden.
- Den Bestand außerhalb der Anwendung zurückzuspielen (restic) ändert die Folge an S4 vorbei. Ungebundene Codes sind
  dann über S1/S2 trotzdem fail-closed, außer im Fall „ein Betrieb, Stelle 0“.
- Mehrere Stellen prüfen Position und Kennung noch einzeln, statt `eigenerMandant` zu nutzen (`mandantPruefen`,
  `betriebsauswahl`, Kontowiederherstellung). Alle sind fail-closed.

## Teilschritte

S1 `codeBindung` fail-closed · S2 laufende Sitzungen ohne Kennung · S3 `eigenerMandant`/`gespeicherterBetrieb`
(Kennung zuerst, kein Rückfall) · S4 Betreiber-`PUT` verlangt eindeutige Kennungen · S5 `/einrichten/bindung`
ausdrücklich umbinden · Regressionstests `pruefungen/w225-betriebsbindung.test.js`.

## Nachtrag Opus-Review (Integration mit Auflagen, 07.12.2026)

- **Auflage 1:** Der Betreiber-PUT erlaubt bei geänderter Folge nur noch das **Anhängen am Ende**. Löschen, Umsortieren und
  Voranstellen werden mit 409 `BETRIEBSLISTE_BINDUNG` abgewiesen. Vorher hätte das Löschen von „a“ (a, b, c gebunden) die
  gebundenen Zugänge von b und c ausgesperrt. Damit gelten die Zeilen „Umsortieren“ und „Löschen“ der Tabelle oben nur
  noch für eine Änderung außerhalb der Anwendung (Rückspielen). Auch dort bleibt alles fail-closed (Test).
  **Für eine Bindung allein über die Kennung bleibt offen:** `mandantPruefen` sowie die Stellenprüfung in
  `betriebsauswahl` und `sicherungsschluesselPruefen` müssten über die Kennung entscheiden. Einladungen
  (`betriebFuerNeuenCode(e.betrieb)`), Kontowiederherstellung (`{betrieb: t.betrieb}`), Provisionierung
  (`mandanten[m.betrieb]`) und die Intelligence-Schlüssel (unten) müssten die Stelle aus der Kennung ableiten. Danach
  ließen sich Löschen und Umsortieren wieder freigeben.
- **Auflage 2:** `abweichend: true` prüft `neueZugaengeErlaubt` (Kundenraumschutz) wie das Anlegen, außerdem die Rolle
  und eine genannte Person (aktiv im Zielbetrieb, gleiche Rolle). Alte und neue Stelle stehen im Protokoll. Eine im Raum
  doppelte Kennung bindet nie.
- **Auflage 3:** Stempelweg (`daten.mjs`, `stempelBetrieb`) über `eigenerMandant`, ohne Rückfall.
  **Intelligence** (`intelligence/gateway/gateway.mjs`, `funktionen/batch-lauf.mjs`): Kontingentschlüssel, Audit-Kennung und
  Hashes hängen an `raum|stelle`. Sie öffnen keine Daten, würden nach einem Umsortieren aber Verbrauch und Audit dem
  falschen Betrieb zurechnen. Mit Auflage 1 verschiebt sich keine Stelle, deshalb gibt es keine Änderung im Hotfix.
  Gehört zur Bindung allein über die Kennung (Umstellung setzt Zähler zurück).
- **Auflage 4:** Abgelaufene Codes ohne Kennung blockieren das Anhängen nicht.
- **Auflage 5:** Mutationstests für die Doppelkennungszeile, `rollenwechselErlaubt` und S5 bei doppelten Kennungen.

## Nachtrag 2: Löschen wieder möglich, aber ohne Stellenverschiebung betroffener Betriebe (durch Nachtrag 3 abgelöst)

Die Regel „nur Anhängen“ hatte jedes Löschen gesperrt (KIPP-4 in `erstleitung-bestand-differenz` rot). Legitime Wege, die
Betriebe aus einer Liste entfernen:

- Betreiberkonsole „Mandant löschen“ (`src/app/aktionen/betreiber.js`): erst `raumLoeschen` des Kundenraums, dann wird
  der Eintrag aus der Konsolenliste entfernt, auch mitten in der Liste. Unter „nur Anhängen“ war dieser letzte Schritt
  blockiert.
- Ein Betrieb in einem Mehrbetriebsraum wird entfernt, auch zum Wiedereinfügen (KIPP-4).
- Löschlauf und DSGVO-Löschung arbeiten über `raumLoeschen` (ganzer Raum) bzw. innerhalb eines Betriebs, nicht über die
  Liste. Ein Vertragsende ändert den Status, nicht die Liste. Diese Wege sind nicht betroffen.

Neue Regel (`betriebslisteAenderung`): Eine Änderung der Folge ist frei, solange kein **bleibender** Betrieb seine Stelle
wechselt. Das gilt für Anhängen und Löschen am Ende. Wechselt ein Betrieb seine Stelle, ist die Änderung nur frei, wenn
auf ihn kein nutzbarer Zugang (nicht gesperrt, nicht abgelaufen) und keine aktive Mitgliedschaft zeigt. Beispiele:
mittleres Löschen in der Konsolenliste, ein Raum ohne Kundenzugänge. Sonst 409.

Nutzbare Zugänge ohne Kennung im Raum sperren weiterhin jede Änderung der Folge. Zugänge und Mitgliedschaften werden
streng gelesen (`alleKontenStreng`, `mitgliedschaftenDesRaumsStreng`): ein Lesefehler ergibt 5xx, nichts wird
geschrieben. Der KIPP-4-Test war fachlich richtig und bleibt unverändert grün.

Offen bis zur Bindung allein über die Kennung: In einem Kundenraum mit mehreren Betrieben lässt sich ein Betrieb vor
einem Betrieb mit aktiven Zugängen nicht löschen. Umweg: den Betrieb ans Ende sortieren ist ebenfalls gesperrt. Also
Zugänge des verschobenen Betriebs vorher sperren (das ist unumkehrbar) oder die Kennungsbindung abwarten.

## Nachtrag 3: Betreibervorgabe 07.12. — Entfernen, Wiedereinfügen, Umsortieren frei; kein Fremdzugriff, kein Erbe

Vorgabe: Entfernen und Wiedereinfügen von Betrieben muss für berechtigte Abläufe gehen; gefährlich ist nur, dass ein
Zugang danach auf einen anderen Betrieb zeigt oder ein entfernter/neu eingefügter Betrieb alte Bindungen erbt — auch
für Demozugänge ohne Kennung und bei gleichzeitigen Schreibvorgängen. Beides ist zugleich erreicht:

1. **Bindung allein über die Kennung.** `codeBindung` (Code-Anmeldung, `/api/demo`) und `betriebWaehlen`
   (Kontositzung) nehmen die JETZIGE Stelle der im Raum genau einmal vorkommenden Kennung. Die gespeicherte Stelle ist
   nur noch Hinweis; am Code wird sie beim Anmelden nachgetragen (`stelleNachgetragen`). Rolle, zweiter Faktor und
   Sitzung rechnen ab dort mit der neuen Stelle. Eine laufende Sitzung mit veralteter Stelle endet bei der nächsten
   Anfrage (`mandantPruefen`, 401) und entsteht beim Anmelden richtig neu. Einladungen lösen ebenso über die Kennung auf.
2. **Verlauf der Betriebsliste** (`server/lib/betriebsfolge.mjs`, Feld `betriebsfolge` im Kern): `geaendert` (letzte
   Änderung der Folge) und `entfernt[Kennung]` (letzte Entfernung). Allein der Server schreibt ihn, in
   `bestandSchreiben` und `teileSchreiben`, aus dem GESPEICHERTEN Stand unter der Raumsperre. Ein Wert aus der Anfrage
   oder einer zurückgespielten Sicherung zählt nicht, nichts wird gekürzt. Nicht in der Sicht.
3. **Kein Erbe.** Eine Bindung mit Kennung, die nicht jünger ist als die Entfernung ihres Betriebs, gilt nicht mehr,
   auch nach Wiedereinfügen mit derselben Kennung: Code, Demo, laufende Sitzung, Mitgliedschaft (`eingeladenAm`/
   `aktiviertAm`), Sicherungsschlüssel, Einladung. Eine Bindung ohne Kennung (Demo, Altcode) gilt nach jeder Änderung
   der Folge nicht mehr, auch wenn danach wieder genau ein Betrieb da ist. Ohne Zeitangabe gilt eine Bindung als älter
   (fail-closed).
4. **`betriebslisteAenderung`** weist nur noch fehlende oder doppelte Kennungen ab; die 409-Sperren aus Nachtrag 1/2
   entfallen. KIPP-4 und KIPP-5 grün. Die Golden-Datei (A-3) blendet das neue Serverfeld vor dem Verdichten aus; es
   liegt außerhalb der Differenzgarantie und ist in `w225-betriebsbindung.test.js` geprüft.
5. **Gleichzeitige Schreibvorgänge:** Der Verlauf entsteht unter der Raumsperre je Schreibvorgang aus dem gespeicherten
   Stand; eine Entfernung geht nie verloren, gleich welcher PUT gewinnt oder zusammengeführt wird (Test).

| Änderung | Code/Sitzung/Mitgliedschaft mit Kennung | ohne Kennung (Demo, Altcode) |
|---|---|---|
| Anlegen, Voranstellen, Umsortieren, Löschen davor | erlaubt; Anmeldung öffnet den eigenen Betrieb an der neuen Stelle; alte Sitzung 401, neu anmelden | erlaubt; Zugang gilt nicht mehr (403/401) |
| eigener Betrieb entfernt | 403/401 | 403/401 |
| eigener Betrieb mit derselben Kennung wieder eingefügt | **bleibt** 403/401 (kein Erbe) | bleibt 403/401 |
| Rückspielen außerhalb der Anwendung | wie oben (Verlauf wird beim Schreiben fortgeschrieben) | wie oben |

**Wer dadurch ausgesperrt wird und wie ein Mensch es behebt:** nur Zugänge, deren eigener Betrieb entfernt wurde (auch
wenn er zurückkam), und Zugänge ohne Kennung nach einer Änderung der Folge. Die Auslieferung selbst sperrt niemanden
zusätzlich aus: Der Verlauf beginnt leer und entsteht erst mit der nächsten Änderung der Folge (gegenüber Nachtrag 1
bleiben es die 3 Demozugänge). Die 4 echten Codes ohne Kennung werden bei ihrer nächsten Anmeldung gebunden; ändert der
Betreiber vorher die Folge ihres Raums, gelten sie nicht mehr. Behebung: neuer Code bzw. neue Einladung/Mitgliedschaft bzw. neuer Sicherungsschlüssel;
für einen Code ohne Kennung `/einrichten/bindung` (setzt `gebunden` neu). Ein Code mit Kennung, dessen Betrieb entfernt
und wieder eingefügt wurde, lässt sich dort nicht neu binden („schon gebunden“): neuen Code ausgeben.

**Restrisiken:**
- Kontowiederherstellung, Verlustbenachrichtigung und Lohnfreigabe-Eigenkontakt vergleichen noch die gespeicherte Stelle
  des Codes bzw. der Mitgliedschaft: nach einer Verschiebung übergehen sie diese Personen (fail-closed), bis der Code
  sich neu angemeldet hat (Stelle nachgetragen).
- Intelligence-Kontingent und Audit hängen weiter an `raum|stelle`: nach einem Umsortieren werden Verbrauch und Audit
  der neuen Stelle zugerechnet (keine Daten). Umstellung auf die Kennung setzt Zähler zurück; offen.
- Gleichzeitig mit einer Entfernung ausgegebener Code (Bestand vor der Entfernung gelesen, Zeitstempel danach) würde bei
  späterem Wiedereinfügen gelten. Fenster: Millisekunden, setzt Wiedereinfügen derselben Kennung voraus.
- Ein Betrieb ohne Kennung, ersetzt durch einen anderen ohne Kennung an derselben Stelle, wird nicht als Änderung
  erkannt; neue Betriebe bekommen eine Kennung (`betriebslisteAenderung`).

### Nachtrag 3a (Review zu d6b130d9)

- **Sicherungsschlüssel** folgen ihrer Kennung wie Codes: Bei jeder Anfrage gilt die jetzige Stelle der Kennung
  (`arbeitssitzungPruefen` → `betrieb`, von `anfragePruefen` übernommen). Vorher wurde ein Schlüssel nach jeder
  Verschiebung endgültig widerrufen. Ohne Erbe nach Entfernen (`sk.angelegt` bzw. `seit`). Schlüssel ohne Kennung waren
  schon vor W225 ungültig (`sk-ohne-betrieb`); es gibt keine Bestandsschlüssel, die so nicht abgedeckt wären.
- **Wettlauf beim Anmelden:** Sitzungen tragen `bindungSeit` = Zeitpunkt, zu dem der Bestand gelesen wurde (Code,
  Demo, Betriebsauswahl). Maßgeblich ist der frühere Wert von `bindungSeit` und `seit`.
- **Mitgliedschaft:** maßgeblich ist `eingeladenAm` (eine vor der Entfernung ausgesprochene, danach aktivierte
  Mitgliedschaft erbt nicht).
- **Einzeltests je Sperre** (`pruefungen/w225-entfernt.test.js`, Entfernen und Wiedereinfügen an derselben Stelle):
  Code-Sitzung, Betriebsauswahl, Konto-Sitzungsweg, Einladung, Sicherungsschlüssel, Teile-Schreibweg; dazu Schlüssel
  nach Verschieben, `bindungSeit`, `eingeladenAm`. Mutation je Sperre (Prüfung entfernt bzw. alte Zeitquelle): alle 9
  Fälle rot.

## Demozugänge neu binden nach der Auslieferung (W237, `werkzeug/demo-bindung.py`)

Vorher (Koordinator): Sicherung von Hand (`~/centric-sicherung/sicherung-ausser-haus.sh`, Exit 0), Skript nach `~/` auf den
VPS kopieren. Prüfsumme: `5260a40e0f44a9fb48d67c4d84393284abc3e21f528153d4fe0b0fdb4a8135a9`.
Erster Lauf 07.12. mit Fassung 8737d570: Abbruch ohne Änderung, weil der Produktionsraum andere Betriebskennungen trägt
als die Vorlage (`m_f8bqn8d` Nordwacht, `m_sifilei` Lindenhof, `m_79ns414` Steinbach). Die Zuordnung ist seither auf
Kennung, exakten Betriebsnamen und Zugangskennung festgelegt.

Betreiber (Termius, Sitzungsprotokoll aus):

1. `sha256sum ~/demo-bindung.py` mit der Prüfsumme oben vergleichen.
2. `python3 ~/demo-bindung.py`
3. Verwalterschlüssel einfügen, dann den Code aus der App (beides bleibt unsichtbar).
4. Tabelle und Plan prüfen: Nordwacht, Lindenhof, Steinbach je auf ihre Kennung. Dann `binden` eingeben (alles andere ändert nichts).
5. Dreimal `JA` und „Fertig“ an den Koordinator melden, Zwischenablage leeren.

Bei `ABBRUCH`: die Zeile melden. Neustart ist jederzeit möglich; schon Gebundenes bleibt, geändert wird nur Fehlendes.
Die Kontrolle braucht `CENTRIC_DEMO=true`. Eine falsche Bindung ändert das Skript nicht (der Server bindet nur Ungebundenes).

## Übernahme nach acc45 (neuere Wege)

Die Betriebsrat-Wege aus W198/W213 (`zugang-br-einheit`, `zugang-br-zustaendigkeit`, BR-Inventuren) ordneten Zugänge ohne
Kennung allein über die Stelle zu. Sie zählen solche Zugänge nur noch, wenn `codeBindung` sie eindeutig zuordnet
(`brKontenGebunden`). Unverändert wie im Hotfix: `zugaenge-gemeinsam` (Liste `codes`) und `zugang-sperren` vergleichen bei
Zugängen ohne Kennung weiter die Stelle (nur Ansicht gekürzter Kennungen und Sperren, kein Datenzugang).
