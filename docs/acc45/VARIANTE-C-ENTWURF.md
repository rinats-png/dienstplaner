# Variante C (inkrementeller Teil-PUT): Entwurf zur Beschlussfassung (W146)

Stand 05.12.2026, Zweig `w146/variante-c` von `w145/lastgrenzen` (4b0689eb). Das ist nur ein Entwurf: kein Code, kein Schalter geändert.
Quellen: `TEILPUT-STUFE2.md` §2/§3 (W127, Profil 150 × 36), §5/§6 (W128/W131), `WP48-TEILSPEICHERUNG.md` 2.8/4.4, `LASTGRENZEN-UEBERSICHT.md` (W145).
Bis Opus W144 geprüft hat, bleiben `daten.mjs`, `bestand.mjs` und `speicher.js` unberührt. Die Umsetzung beginnt erst danach.

## 1. Zielbild
**Nur noch berührt** (Monatsscherben der geänderten Zellen, je Person und Tag):
- strenges Lesen und Parsen (`bestandLesenAuswahlStreng`, `bestand.mjs:1177`);
- Stempel-Integrität und eigene Ist-Zeit, `stempelSichern`, Abschluss und Freeze, Gestalt;
- `zerlegen`, Abdruck und Schreiben (`teileSchreiben`, `bestand.mjs:1062`);
- Antwort (Sicht und Versionen der berührten Segmente).

Unveränderte Scherben werden weder gelesen noch gezählt. Ihre Versionen stehen im Kern.

**Bleibt auf dem Gesamtstand bzw. Umfeld:**
- **Rechte und Sicht:** Kern mit Personen, Rollen und `imBereich`, immer ganz gelesen (0,64 MB, Parsen 2 ms).
- **ArbZG/Ruhezeit:** geänderte Zellen ± 7 Tage, also bei Bedarf der Nachbarmonat. Bei einer Strukturänderung (Dienstarten, Folge) gilt
  der Horizont von 120 Tagen (`schutzdurchsetzung.mjs:83`, `603`), das sind bis zu 5 Monate.
- **Revision:** Epoche, Stand, Versionen je Segment und Hash-Vermerk (`bestand.mjs:791–795`), unverändert unter der Raumsperre.
- **Kernprüfungen:** Personalnummer, Standorte, Schrumpfung, Tarif.

**Erwartete Werte bei 400 × 36 (begründete Schätzung, nicht gemessen).** Basis ist W131 mit Teil-PUT p95 = 7163 ms (ALT 8836 ms).
Die Anteile stammen aus dem W127-Profil. Angenommen ist ein Zellwechsel mit 1–2 berührten Scherben von 36 (je ≈ 3 MB, Parsen 17 ms).

| Schritt | heute ≈ | C ≈ |
|---|---|---|
| Lesen, Parsen, Zusammenbau, Freeze (25 %) | 1790 ms | 60–120 ms |
| Stempel-Integrität (23 %) und `stempelSichern` (19 %) | 3000 ms | 120–200 ms |
| `zerlegen` und Schreiben (17 %) | 1220 ms | 70–130 ms (fsync bleibt) |
| Gestalt (9 %), Antwort (3 %), unveränderte Scherben (4 %) | 1150 ms | 40–80 ms |
| Fachprüfung (1 %, schon Umfeld) | 70 ms | 70 ms |
| **Teil-PUT p95** | **7163 ms** | **≈ 0,4–0,7 s** (Ziel 4.4 Nr. 3: < 1 s) |
| p95 bei einer Strukturänderung (bis 5 Scherben) | – | **≈ 0,9–1,5 s** (Ziel möglicherweise knapp verfehlt) |
| Sperr-Haltezeit (Nr. 4) | ≈ p95 | ≈ p95 minus Antwort, also < 1 s |
| längste Blockade (Nr. 5, mit Häppchen aus W131) | – | < 200 ms; das größte Stück ist ein Scherben-Parse mit ≈ 17 ms |

Der Prototyp aus 2.8 (0,3–0,7 s bei 150 × 12) passt dazu. Eine Scherbe bei 400 Personen ist allerdings ≈ 2,7-mal so groß, daher die
obere Spanne. Anfragen anderer Betriebe (B) sollten etwa um die verkürzte Dauer von A schneller werden.
Unverändert bleiben GET (siehe W144-Strom) und `POST /stempeln`, Korrektur, Krankmeldung und Wachbuch. Sie lesen weiter den ganzen Bestand.

## 2. Die zwei Betreiberfragen (aus W127)
**Frage 1: Sollen Fehler in alten, nicht bearbeiteten Monaten das Speichern weiter verhindern?**
Heute prüft der Server bei jedem Speichern den ganzen Plan. Steckt in einem alten Monat ein Fehler, zum Beispiel aus der Zeit vor
einer neuen Regel, kann niemand mehr speichern, bis der Fehler behoben ist. C prüft nur, was gerade geändert wird.
- **1a, nur Geändertes prüfen:** Alte Fehler sperren nicht mehr. Sie bleiben unbemerkt, bis jemand den Monat öffnet.
  Das ist am schnellsten und hat keinen Mehraufwand.
- **1b, wie 1a, dazu eine Hinweisliste:** Ein nächtlicher Prüflauf meldet alte Fehler der Leitung, sperrt aber nicht.
  Mehraufwand ≈ 0,5–1 PT. **Empfehlung.**
- **1c, alles wie heute:** Der ganze Plan wird weiter geprüft. Dann fällt Gestalt nicht weg, und der Gewinn sinkt um ≈ 9 %
  (≈ 650 ms). Das Ziel < 1 s ist dann kaum erreichbar.

**Frage 2: Reicht es, wenn abgelaufene Daten vom nächtlichen Löschlauf entfernt werden statt bei jedem Speichern?**
Heute achtet jedes Speichern auch darauf, dass Stempel und Ortsangaben jenseits der Aufbewahrungsfrist nicht wiederhergestellt
werden (Löschfrist und Standort-Stichtag in `stempelSichern`). C fasst alte Monate beim Speichern nicht mehr an.
- **2a, nur der Löschlauf:** Abgelaufenes verschwindet beim nächsten Lauf. Bis dahin bleibt es höchstens einen Tag länger liegen,
  wird aber auch nicht neu geschrieben. Voraussetzung: Der Löschlauf (`CENTRIC_DATENSCHUTZLAUF`) steht auf „an“. Das entscheidet
  der Betreiber; dieser Entwurf ändert ihn nicht.
- **2b, Grenzmonat immer mitnehmen:** Speichern liest zusätzlich den Monat, in dem die Frist gerade endet, und behandelt ihn wie
  heute. Das kostet ≈ 20–40 ms je Speichern und hält das heutige Verhalten genau. **Empfehlung**, solange der Löschlauf nicht sicher an ist.
- **2c, alle Monate wie heute:** Fachlich sicher, aber der Anteil von `stempelSichern` (≈ 19 %) bleibt, und das Ziel ist verfehlt.

**Nachtrag W149, Frage 2a: Darf der Löschlauf der Leitung Ortsangaben aus Stempeln entfernen?** Ortsangaben eines Stempels
sind nach 3 Monaten fällig (Frist der Gründe), die Zeiten erst nach 24.

Heute nimmt **niemand** die Ortsangaben heraus. Der nächtliche Datenschutzlauf könnte es, aber `CENTRIC_DATENSCHUTZLAUF`
steht per Vorgabe auf `vorschau`: Er zählt nur und löscht nichts (`schalter.mjs`, BETRIEBSHANDBUCH). Der Löschlauf der
Leitung kündigte das Entfernen an und wurde dann abgewiesen; seit W149 sagt die Vorschau „Nicht ausführbar“.

**Folge für die Löschpflicht (W151):** Die Standort-Altlast sperrt den **ganzen** Löschlauf der Leitung, nicht nur die
Ortsangaben. Solange auch nur ein Stempel fällige Ortsangaben trägt, bleibt auch der übrige fällige Plan liegen, also
alte Einteilungen, Ist-Zeiten, Änderungsvermerke und die Anonymisierung ausgeschiedener Personen. Bei Vorgabe `vorschau`
gibt es damit keinen Weg, der die Löschpflicht für diese Daten erfüllt. Die Betreiberfrage 2a ist darum nicht nur eine
Frage zu den Ortsangaben, sondern zur Löschpflicht des ganzen Betriebs.

- **Ursache:** `stempelintegritaet.mjs:306–313`. Fehlt dem Rumpf ein gespeichertes Feld, gilt das als Löschen eines Belegs.
  Die Ausnahme für verfallene Ortsangaben (`:299`, WP-20 A1) deckt nur die Gegenrichtung, also eine alte Kopie, die
  Gelöschtes noch trägt. Am zweiten Stempelpaar (`abschnitt2`, `:301`) ist es ebenso.
- **Belege für die Löschpflicht:** AUFB-GRUND-01 „Standort-Ergebnisse“ ist bestätigt (`BETRIEB-SICHERUNG-KONZEPT.md:235`).
  WP-20 sagt: „Vorschau und Löschlauf zählen und entfernen sie“ (`wp20-nachweis.md:55–59`; § 16 ArbZG verlangt die Zeiten,
  nicht den Ort).
- **Beleg für die Unveränderlichkeit:** Der Kopf von `stempelintegritaet.mjs:3–10` nennt die Löschpflicht als einzige
  Ausnahme, allerdings nur für den Datenschutzlauf.
- **Seit W149** sagt die Vorschau ehrlich „Nicht ausführbar … es wird nichts gelöscht“ und nennt das Gesperrte.
  Die Ausführung ist unverändert.
- **In ALT `5a1dca7b` gilt dasselbe** für Ortsangaben am Stempel selbst. Das zweite Stempelpaar kennt ALT noch nicht.
- **Optionen:**
  - **(a)** Die Ausnahme auf das Entfernen von Ortsangaben durch den Löschlauf erweitern. Nur Ortsfelder, nur vor dem
    Stichtag, Zeiten unberührt. Das ist eine kleine Änderung in `stempelintegritaet.mjs` mit Test.
  - **(b)** Es bleibt beim nächtlichen Löschlauf. Dazu muss `CENTRIC_DATENSCHUTZLAUF` auf „an“ stehen (heute `vorschau`).
    Der Löschlauf der Leitung bleibt gesperrt, solange Ortsangaben fällig sind, und damit auch für den übrigen Plan.
  - W151 hat einen zweiten Sperrgrund derselben Art gefunden: Die Anonymisierung einer ausgeschiedenen Person ändert den
    Namen (`nm`) im eingefrorenen Ist eines abgeschlossenen, exportierten Monats. `abschlussWiderspruch` weist das mit
    403 `MONAT_ABGESCHLOSSEN` ab, auch hier für den ganzen Lauf. Die Vorschau sagt es seit W151, die Ausführung ist
    unverändert. Auch das gehört zur Entscheidung.
  - Empfehlung: (a), weil die Löschpflicht und die bestätigte Regel dafür sprechen. Die Entscheidung liegt beim Betreiber.

## 3. Arbeitspakete (Reihenfolge = Nummer; PT geschätzt; Datenformat bei allen **nein**)
Für alle Pakete gilt:
- **Rückweg:** Schalter aus heißt Stufe 1 wie heute. Ein Image-Wechsel auf ALT (`73cb0ceb`) oder `5a1dca7b` liest den Stand unverändert,
  weil Scherben und Hash-Vermerk gleich bleiben.
- **Schalter:** neuer Schalter `CENTRIC_TEILPUT_INKREMENTELL`, Vorgabe aus, gilt nur bei genau `true`. Er ist voll registriert wie
  W144: `schalter.mjs`, `.env.example`, `haertung-soll.json`, `RELEASE-SCHALTER.json`, Handbuch und Inventurkonsole.
  Er wirkt nur zusammen mit `CENTRIC_TEILSPEICHERUNG`.

| AP | Inhalt | PT | Testweg (alt gegen neu, ohne Maske) |
|---|---|---|---|
| 0 | Betreiberentscheidung zu Frage 1 und Frage 2 | – | – |
| 1 | **Prüfnetz zuerst:** Referenzkopie des Stufe-1-Handlers einfrieren (wie `pruefungen/hilfen/w139-alt/`). Erzeuger synthetischer Folgen: Zellwechsel, Monats- und Jahresgrenze, Strukturänderung, Stempel und Korrektur, Löschrolle, veralteter Stand, zwei Betriebe | 2 | Antwort und gespeicherte Scherben deep-equal und als Text gleich, Häppchenbudget 0 und ∞, dann Ende-zu-Ende über den Handler. Rot vor AP 2 |
| 2 | Auswahl lesen: berührte Monate und Umfeld (± 7 Tage bzw. 120 Tage) aus der Anfrage bestimmen, Kern ganz | 1–1,5 | AP-1-Netz; zusätzlich Zähler „gelesene Scherben“ |
| 3 | Prüfungen nur berührt: Stempel-Integrität, Ist-Zeit, Abschluss, Freeze; Kernprüfungen ganz; Fachprüfung im Umfeld | 1,5–2 | AP-1-Netz; Fälle, die heute abgewiesen werden, müssen gleich abgewiesen werden (Code und Feld) |
| 4 | `stempelSichern` mit Löschfrist und Standort-Stichtag nach Frage 2 | 1–1,5 | Orakel mit fester Uhr an der Fristgrenze (Tag davor, Tag selbst, Tag danach) |
| 5 | Gestalt nach Frage 1, bei 1b mit Hinweislauf | 0,5–1 | Orakel; bewusste Abweichung bei Altfehlern als eigene, benannte Erwartung |
| 6 | Schreiben über `teileSchreiben` (strenger Stand-Vergleich). Bei veraltetem Stand Rückfall auf den Stufe-1-Weg, also Drei-Wege-Abgleich wie heute (Muster W140 a), und Zählung im Protokoll | 0,5–1 | Gleichzeitigkeit wie W128 (Teil-PUT + Stempel, Voll-PUT + Stempel): beide gespeichert oder sauberer 409, Bestand gleich |
| 7 | Schalter registrieren, Messung `wp48-messung --abnahme` bei 150 × 36 und 400 × 36 (Ziel 4.4 Nr. 3–5), Pins prüfen | 0,5–1 | Schalter-Pins (`w71`, Härtung), Messprotokoll |
| | **Summe** | **7–10** | Volllauf durch den Koordinator |

## 4. Risiken
| Risiko | Gegenmaßnahme | Zeitpunkt |
|---|---|---|
| Altfehler bleiben unbemerkt (Frage 1) | Entscheidung, Variante 1b als Hinweislauf | Entscheidung **vor E-8**, weil der Betreiber dann ohnehin mitwirkt |
| Abgelaufene Daten bleiben länger liegen (Frage 2) | Entscheidung 2b, Grenzmonat; Prüfung des Löschlauf-Schalters (lesend, Koordinator) | Entscheidung **vor E-8** |
| Zwei Wege laufen auseinander | AP-1-Netz dauerhaft in `pruefung:wp48-teilweg`; Schalter bleibt aus, bis die Messung und der Volllauf grün sind | AP 1 **vor E-8** möglich (nur Tests) |
| Umfeld über Monats- und Jahresgrenzen oder 120-Tage-Horizont zu klein gewählt | Orakelfälle an den Grenzen; über 5 Monaten Rückfall auf Stufe 1 | danach |
| Mehr 409 durch strengen Stand-Vergleich | Rückfall auf den Drei-Wege-Weg (AP 6), Zählung im Protokoll | danach |
| Konflikte mit laufender Arbeit in `bestand.mjs`/`daten.mjs` (W46/W142, Opus-Prüfung W144) | Beginn erst nach der Freigabe, vor jedem Push `acc45/steuerung-archiv` hereinholen | danach |
| Das E-8-Deploy wird größer und riskanter | C-Code **nicht** in das E-8-Bündel. Eigenes Deploy mit Sicherung vor und nach, Schalter zuerst aus | **erst nach E-8** |
| Schätzung zu optimistisch (VPS langsamer, echte Betriebsgröße unbekannt) | Messung AP 7 lokal; Betriebsgröße über `/gesund` (`bestandgroesse`) lesend durch den Koordinator; Einschalten erst je Größe nach W145-Empfehlung | Ablesen bei E-8, Einschalten danach |
| `/stempeln`, Korrektur, Krankmeldung blockieren weiter (nicht gemessen) | Nicht Teil von C. Gleiches Muster als Folgepaket, erst messen | danach |

**Kurz:** Vor E-8 sinnvoll sind die beiden Entscheidungen, AP 1 (nur Tests) und das Ablesen der Betriebsgröße.
Erst danach kommen AP 2–7, das Deploy und das Einschalten.

**Entschieden (F22, 05.12.2026):** Für Frage 1 gilt 1b, für Frage 2 gilt 2b. Variante C wird separat umgesetzt: neuer
Schalter, Vorgabe aus, erst nach E-8. Das E-8-Bündel wird nicht vergrößert.

## 5. Prüfnetz (W177, F22)
`pruefungen/w177-variante-c-netz.test.js`; Läufer und Vergleiche in `pruefungen/hilfen/w177-orakel.mjs`.
- **Verdrahtung:** `pruefung:wp48-teilweg`, neben dem Rahmen W147.
- **Umfang:** nur Tests und Hilfen. Kein Produktcode, kein Schalter. `CENTRIC_TEILPUT_INKREMENTELL` setzt das Netz nie auf
  `true`.
- **Messung:** NEU ist heute der Teilweg Stufe 1. Ab AP 7 setzt NEU den Schalter, und an diesem Netz wird die
  Umsetzung gemessen.
- **Lauf:** etwa 70 s, 55 Tests und 9 `it.todo`.

| Teil | Fälle | Was geprüft wird | Stand W177 |
|---|---|---|---|
| 1 Orakel | 6 Änderungsarten (Plan bzw. Struktur, Abweichung, Stempel, Ist, Abschluss, Löschlauf) × 5 Rollen (Leitung, Planung, Beschäftigte, Leitung des zweiten Betriebs, Betriebsrat), 42 Schritte | Referenz ist der Vollweg. Für jeden Schritt gilt: gleicher Status, gleicher Fehlercode, gleicher Fehlertext. Danach gleiche Ablage (streng gelesen, feldweise, ohne Maske). Die Statusfolge des Vollwegs ist gepinnt. | grün |
| 1 heute anders | `HEUTE_ANDERS`, 2 Einträge mit Grund | (a) Beschäftigte ändern eine fremde Zelle: Der Vollweg verwirft still (200), der Teilweg antwortet 403 `TEILE_FREMD`. (b) Stempel: Der Vollweg antwortet 403 `STEMPEL_UNVERAENDERLICH`, der Teilweg 422 `TEILE_UNGUELTIG`. Die Ablage ist in beiden Fällen gleich. Jede weitere Abweichung ist rot. | gepinnt |
| 2 zu 1b | 11 Altfehlerarten in unveränderten Monaten 2025-02 bis -05, einzeln und zusammen (Ruhezeit, unbekannte Dienstart, Pause 999, falscher Typ, ungültiger Kalendertag, Ist 25:99, Pause als Text, unbekannte Person, Widerspruch zum eingefrorenen Ist, Ist ohne Ende, Stempel Ende vor Beginn) | Gewöhnliche Änderungen (Zelle, Ist, Dienstart) werden auf beiden Wegen angenommen, die Ablage ist gleich, die Altfehler bleiben unverändert. | **heute schon erfüllt**, grün |
| 2 künftig | `KUENFTIG_1B`, 4 × `it.todo` | Prüflauf meldet Altfehler nur der berechtigten Leitung des eigenen Betriebs, ändert nichts, blockiert nichts; C liest die Altfehler-Monate nicht. | AP 5 |
| 2 Schutz | 12 Fälle × (ohne und mit allen Altfehlern) × beide Wege: Rechte (Betriebsrat, fremde Zelle, Struktur und Ist durch Beschäftigte), Mandant (zweiter Betrieb schreibt in den ersten), Integrität (Stempel, Ist eines gestempelten Tages, veralteter Stand 409, abgeschlossener Monat `MONAT_ABGESCHLOSSEN`, unbekannte Dienstart), Sicherheit (Ruhezeit, Strukturänderung im 120-Tage-Horizont) | Status und Code je Weg. Die geschützte Angabe ist unverändert, der zweite Betrieb unberührt. | grün, bleibt immer blockierend |
| 3 zu 2b | Plan-Stichtag 2024-12-03 und Standort-Stichtag 2026-09-03, jeweils Tag davor, Tag selbst, Tag danach; dazu ältere Monate (2024-09 bis -11) | Der Löschlauf entfernt alles vor dem Stichtag, auch alle älteren Monate, und behält den Tag selbst und danach. Ist und Stempel kommen nach dem Löschlauf über keinen Weg zurück. Ortsangaben kommen vor dem Standort-Stichtag nie dazu (Vollweg 200 ohne Wirkung), ab dem Stichtag gilt das als Stempeländerung (403). | grün; 2 × `it.todo` (AP 4: Grenzmonat im Scherbenzähler, Fristwechsel am Monatsanfang) |
| 4 Parallelität | 6 Fälle: zwei Teiländerungen verschiedener Zellen und derselben Zelle; Teiländerung mit Stempel; Teiländerung mit Abschluss eines anderen Monats; Ist-Änderung mit Abschluss desselben Monats; Vollweg mit Stempel | Jede Anfrage endet mit 200 oder sauberem 409. Wirksam ist genau, was angenommen wurde. Ein abgeschlossener Monat mit neuer Ist-Zeit hat sie eingefroren. Die Ablage ist streng lesbar. | grün; `it.todo` AP 6 (Drei-Wege-Rückfall) |
| 4 Rückweg | 4 Folgen aus W147 × 5 Werte, die nicht „an“ sind (`false`, `1`, `TRUE`, ` true`, `ja`) | Antworten mit Kopfzeilen und alle Dateien sind byte-gleich zu heute. Ein Selbsttest erkennt eine echte Abweichung. | grün; 2 × `it.todo` AP 7 (Schalter ohne Teilweg, Image-Wechsel) |

**Befund B-W177-1 (gemeldet, kein Fix in W177):** Nach dem Löschlauf lässt sich eine Einteilung (`abweichungen`) jenseits
der Plandatenfrist wieder speichern. Das gilt für den Vollweg und den Teilweg gleich, auch aus einer alten Kopie. Ist-Zeiten
und Stempel kommen dagegen nicht zurück (`stempelSichern`, B1). Der nächste Löschlauf räumt die Einteilung wieder ab. Das
Netz pinnt das heutige Verhalten, damit C nicht davon abweicht. Ob sich das fachlich ändern soll, ist eine eigene Entscheidung. **Behoben mit F36 (W188):** Der Server übernimmt solche Einteilungen nicht mehr (`plandaten-frist.mjs`, `F36-PLANDATEN-FRIST.md`); der Pin steht jetzt auf „kommt nicht zurück“.

**Hinweis zu 1b:** In den geprüften Fällen blockieren Altfehler in unveränderten Monaten heute schon nicht. Die Gestalt- und
Fachprüfungen vergleichen mit dem gespeicherten Stand. Die Annahme aus Frage 1 („kann niemand mehr speichern“) trifft für
diese Fälle nicht mehr zu. Was 1b noch fehlt, ist der Prüflauf mit Meldung an die Leitung (`KUENFTIG_1B`).
