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
| Betreiber-`PUT` (Betriebe anlegen, löschen, sortieren) | `rechte.mjs` `SCHREIBEN_BETREIBER` | Reihenfolge aus der Übermittlung, Kennungen ungeprüft | **S4:** jeder Betrieb braucht eine nicht leere, eindeutige Kennung, sonst Absage |
| Betreiber-Sitzung | – | kein Betrieb | unverändert |
| Wiederherstellung eines Betriebs | `sicherungen.mjs` | über die Kennung, an der Stelle des Betriebs | sicher |
| Erstbefüllung/Provisionierung | `bestand-anlegen`, `provisionierung.mjs` | Code/Mitgliedschaft mit Kennung | sicher |

## Verhalten bei Änderungen der Betriebsliste (nach W225)

| Änderung durch den Betreiber | Code/Sitzung mit Kennung | Code/Sitzung ohne Kennung | Kontositzung |
|---|---|---|---|
| Betrieb hinten anhängen | unverändert | Raum mit vorher 1 Betrieb: Code wird abgewiesen, die Sitzung endet (fail-closed). Wiederherstellung: `/einrichten/bindung` | unverändert |
| Betrieb voranstellen / umsortieren | Anmeldung und Sitzung abgewiesen (`mandant-verschoben`), kein fremder Betrieb | abgewiesen (S1/S2) | abgewiesen (`mandant-verschoben`) |
| Betrieb löschen | eigener gelöscht: `mandant-fehlt`; andere verschoben: abgewiesen | abgewiesen; kein Rückfall auf `mandanten[0]` | wie Code mit Kennung |
| Betrieb aus Sicherung wiederherstellen | Stelle und Kennung bleiben | Stelle bleibt | unverändert |

Codes mit Kennung bleiben nach einem Umsortieren fail-closed gesperrt, bis die alte Reihenfolge zurück ist. Eine
Bindung allein über die Kennung (Position nur noch Hinweis) wäre der nächste Schritt; dafür müssten alle Stellen
nachgezogen werden, die `sitzung.betrieb` roh verwenden (Einladung, Kontowiederherstellung, Provisionierung). Das ist als
Betreiberentscheidung vorgeschlagen und nicht Teil von W225.

## Umstieg: welche heute funktionierenden Zugänge abgewiesen werden

| Art | Zahl (Stand E-8) | Wirkung nach Auslieferung | Wiederherstellung durch einen Menschen |
|---|---|---|---|
| Demozugänge im Demoraum (ohne Kennung, 3 Betriebe) | 3 | `/api/demo`, Code-Anmeldung und laufende Demositzungen abgewiesen | `GET /einrichten/bindung?bestand=<demoraum>` (Trockenlauf). Danach `POST` mit `zuordnung: [{kennung, mandantId, abweichend: true}]` für die vertauschten Zugänge (Lindenhof → `m-lindenhof`, Nordwacht → `m-nordwacht`, Steinbach wie gezeigt) |
| Echte Codes ohne Kennung, 1 Betrieb, Stelle 0 | 4 (Stelle laut E-8 nicht erhoben) | **nicht** abgewiesen; bei der nächsten Anmeldung wird die Kennung ergänzt (wie bisher) | – |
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

## Teilschritte

S1 `codeBindung` fail-closed · S2 laufende Sitzungen ohne Kennung · S3 `eigenerMandant`/`gespeicherterBetrieb`
(Kennung zuerst, kein Rückfall) · S4 Betreiber-`PUT` verlangt eindeutige Kennungen · S5 `/einrichten/bindung`
ausdrücklich umbinden · Regressionstests `pruefungen/w225-betriebsbindung.test.js`.
