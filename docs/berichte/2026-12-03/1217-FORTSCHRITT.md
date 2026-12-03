# CENTRIC – Fortschrittsbericht 03.12.2026, 12:17 MEZ (Cron d8d6b32c)

Vorheriger Bericht: `1017-FORTSCHRITT.md`. Grundlage: `docs/CENTRIC-FUNKTIONEN.md` (aus `docs/kennzahlen/*.json`, `werkzeug/kennzahlen.mjs`),
`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`, git-Historie von `acc45/steuerung-archiv` und die Rückmeldungen der Worker.

## Kurz

- **Produktion:** `centric-dp:4f73ac9` (`sha256:60bc75076e68…`) läuft seit 11:41 MEZ, ist healthy, `/gesund` ok. Der Rückweg ist `5b590d9`. Vor und nach der Umstellung lief eine Sicherung.
- **Kalenderfehler:** behoben und **live geprüft**. Datei und Abo liefern dieselben Zeitpunkte wie der Plan. Abgedeckt sind Winterzeit, Sommerzeit, der Nachtdienst über Mitternacht, der Jahreswechsel 31.12.→01.01. und ein Gerät in fremder Zeitzone.
- **Zugangserneuerung:** Das verwaiste Skript aus der alten Termius-Sitzung hat nur auf Eingabe gewartet. Es wurde beendet. Es gab keine halbe Umstellung, die Zugangsdateien sind unverändert. Die Erneuerung selbst ist offen (siehe „Wartet auf dich“).
- **Gesamtfortschritt:** 75,8 % (10:17: 67,5 %).

## 1. Funktionen: entwickelt, live, live geprüft

Stand `docs/CENTRIC-FUNKTIONEN.md`, 127 Funktionen:

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 104 | 23 | 0 |
| live (Image und produktiv konfiguriert) | 92 | 25 | 10 |
| live geprüft | 41 | 24 | 62 |

**Neu live seit 10:17 mit 4f73ac9:**
- Kalenderfix W9-B1.
- E-2: Die Sperre der manuellen endgültigen Archiventfernung gilt serverseitig (423). Gesetzliche Löschläufe bleiben unberührt, siehe unten.
- E-12: helle Bildmarke im dunklen Kopf.
- Suche AB-1: „Urlaub“ wird gefunden.
- Mehrere Fehlerbehebungen von W7: Sofortweg, L-7, „Abwesenheit aufheben“ ohne Teilverlust.

**Neu live geprüft:**
- P20 Kalender-Feed, jetzt „ja“.
- Kalenderdatei auf drei Wegen (Telefon, Telefon mit Gerätezeitzone New York, Rechneransicht).

**Zu E-2, deine Prüfbitte:**
- Die Sperre betrifft nur den manuellen Entfernungsweg.
- Der kontrollierte Löschlauf löscht fristfällige Einträge weiter, sobald die Frist als geprüft gilt.
- Der Art.-17-Weg pseudonymisiert Protokollzeilen. Dabei gab es einen schweren Befund: Die Pseudonymisierung ließ sich vom Client auslösen. Er ist behoben und nachgeprüft.
- Offen bleibt nur die Frist FN-32. Sie steht als Vorlage V-FRIST bereit.

**Integriert (acc45), noch nicht live,** alles geprüft und gepusht, Kopf `45a85ee0`:
- E-13 Planänderungsmitteilungen: Die Schichtverantwortung schickt nur vorläufige Mitteilungen. Leitung bzw. Planung bestätigen über eine eigene Aufgabe.
- E-15 Bereichsumschalter, Schritte 1–3: Bedarf je Einheit, Rechnung je Einheit, Tageszuordnung, mit den Review-Fixes M-1/M-2.
- E-9 Wirkungsbeginn je Betrieb (M-6) und E-1/E-4 Wachbuch (Einheit vom Server, Nachträge), beide ohne Befund über Low freigegeben.
- E-16/E-7, Serverteil: Faktor-Code nie für die eigene Person, Benachrichtigung ohne Geheimnis, Gerätewechsel erst nach Vorprüfung.
- Barrierefreiheit:
  - Sprunglink und Fokus in der Telefonschale;
  - Mindesthöhe der Knöpfe beim Login;
  - Druckzustand;
  - Kapazitätsanzeige „0 %“ (echter Fehler).
- W9-B5/B6: Die zweite Selbstplanungsrunde ist mit klarer Meldung gesperrt. Der Fehler „Ende in der Zukunft“ steht am Feld.
- P18-10a Lesesicht der Entwürfe (dunkel): Die Schichtverantwortung bekommt statt des Inhaltshashes eine undurchsichtige Marke. Der Inhaltshash hätte ein Erraten fremder Zellen erlaubt.

**Nächste Auslieferung:** Die Integration ist grün, auch der Strukturtest G10, den E-15 rot gemacht hatte. Als Nächstes baue ich das Image aus `acc45`, probe es im Container und stelle um. Danach folgt die Live-Prüfung durch W1.

## 2. Gesamtfortschritt

| | 08:25 | 10:17 | 12:17 |
|---|---|---|---|
| Funktionsfortschritt | – | 65,0 % | **73,6 %** |
| Designfortschritt | – | 74,2 % | **81,6 %** |
| **Gesamt** | – | 67,5 % | **75,8 %** |

**Basis:**
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft (ja = 1, teilweise = 0,5).
- Design = 0,5 · Umsetzung + 0,5 · Abnahme.
- Gesamt = (Funktionswerte + Ansichtswerte) / (127 + 47).

Die integrierten Stände, die noch nicht live sind, zählen erst mit der Auslieferung. Die Zahl steigt also mit dem nächsten Image sprunghaft.

## 3. Prognose (Spanne und Datum)

Der Umfang ist seit 10:17 gewachsen: Die 16 Betreiberentscheidungen E-1 bis E-16 sind jetzt Bauaufträge.

| Teil | Rest | Spanne |
|---|---|---|
| Entscheidungen E-1…E-16 implementiert | E-15 Schritte 4–5 (Startseite, Kacheln, Verlauf); E-3 (W2 beginnt jetzt); E-6 (E6-2 bis E6-5); E-1/E-4, E-9, E-10, E-11, E-14 liegen im Review | **04.12. abends bis 05.12.** |
| live und live geprüft | 2–3 weitere Auslieferungen, W1-Läufe je etwa 30 min | **05.12. bis 06.12.** |
| Design (Abweichung 8, gering 21) | W3: 02, 08; W4: 36, 41, 42, 38 | **04.12.** |
| P18 dunkel fertig | Entwurfsschreiber, einsatz-zusagen, Anbindung E-13 | **06.12. bis 09.12.** |
| P18 live, Registrierung, Kontaktformular live | hängen an dir, der Rechtsprüfung bzw. der Zugangserneuerung | nicht seriös datierbar |

**Abschluss ohne P18-Freischaltung:** 05.12. bis 06.12.

## 4. Design (94 Bilder = 47 Ansichten × hell/dunkel)

- Umgesetzt 47/47.
- Abnahme: 12 deckungsgleich, 21 gering, 8 Abweichung, 6 nicht vergleichbar. Um 10:17 waren es 12 / 8 / 19 / 8.
- Neu angeglichen sind:
  - 43 Telefon Heute (W3, im Review mit H-2);
  - 06, 13, 16 und 18 Kopfknopf (W4).
- E-12, die helle Bildmarke im Dunkelmodus, ist live.
- E-5 Zeitachse in der Referenzdarstellung ist implementiert. Die Bedienprüfung bei 390 und 1440 px läuft (W9).

## 5. Externe Repositories

Keine eingesetzt, daher auch kein Nutzen. Werkzeugerprobung W5: Für unsere Größe reichen git, `kennzahlen.mjs` und die eigenen Prüfwerkzeuge. Ein externes Graph- oder Memory-Werkzeug brächte keinen messbaren Vorteil und hätte Datenschutzrisiken, weil Code und Befunde nach außen gingen. Unabhängige Reviews laufen mit frischem Opus-Kontext (W10, W13, W14).

## 6. Token, Modelle, Quoten

- Messbar sind nur die Kontextgrößen, die der Harness je Worker meldet. Kumulierte Kosten und Quotenstände sind nicht abrufbar.

| Worker | Rolle | Modell | Kontext (letzter Lauf) |
|---|---|---|---|
| W1 | Auslieferung, Live-Prüfung, E-9 | Sonnet | 295k |
| W2 | Server, E-3 | Opus | 245k |
| W3 | App, E-11, E-5, Design | Sonnet | 140k |
| W4 | Website, Barrierefreiheit, E-10, Design | Sonnet | 354k |
| W5 | Archiv E-2, Wachbuch E-1/E-4 | Sonnet | 265k |
| W6b | E-16/E-7 | Opus | 229k |
| W7 | P18, Module | Sonnet | 139k |
| W8 | Inventur, E-13, E-14 | Sonnet | – |
| W9 | Funktions- und Browserprüfung | Sonnet | – |
| W10 | Review | Opus | 354k |
| W11 | E-15 | Sonnet | 244k |
| W12 | E-6 | Sonnet | – |
| W13 | Review (neu 11:30) | Opus | 301k |
| W14 | Review (neu 12:02) | Opus | – |

- Modellverteilung: 5 Opus (W2, W6b, W10, W13, W14), 9 Sonnet, dazu der Koordinator.

## 7. Prognose gegenüber 10:17

| | 10:17 | 12:17 | Grund |
|---|---|---|---|
| Abschluss ohne P18 | 04.–05.12. | **05.–06.12.** | Der Umfang ist um E-1…E-16 gewachsen; E-15 und E-6 sind die größten Blöcke. Das Tempo ist eher gestiegen. |
| P18 dunkel | 05.–08.12. | **06.–09.12.** | Lesesicht fertig, Hash-Leck behoben; dazu kommt die E-13-Anbindung. |
| Liveprüfung | 0,5–1 AT | unverändert | Die Kalenderprüfung lief in rund 30 min. |

## Kennzahlen aus dem Betreiberauftrag

**Blockierte Funktionen:**
- 30 der 66 sind durch E-1…E-16 jetzt bearbeitbar, 3 teilweise; 33 bleiben blockiert (Auswertung W8).
- Die 33 hängen an Preisen, der Rechtsprüfung, P18-Freischaltung, Zugangserneuerung bzw. Registrierung, Betriebsrat und KI-Anbieter.

**Stand der Entscheidungen:**

| Stand | Entscheidungen |
|---|---|
| live | E-2 (Sperre), E-12 |
| implementiert (acc45, nicht live) | E-1, E-4, E-9, E-13, E-15 (Schritte 1–3), E-16 bzw. E-7 Server |
| im Review bzw. in Nacharbeit | E-5/E-11 (W3, nach H-2-Fix), E-10 (M-1 in Arbeit), E-14, E-6 D-1 (M-1/L-1 in Arbeit) |
| in Arbeit | E-3, E-6 E6-2…, E-15 Schritt 4, E-16 UI, E-8 |

**Live geprüft:** Kalender (W9-B1, P20). E-2 und E-12 prüft W1 gerade live.

**Externe Blocker:**
- deine Mitwirkung bei der Zugangserneuerung;
- Preise und Buchungsbedingungen;
- Rechtsprüfung P18 (H-32/H-33);
- Rechtsfreigabe des Datenschutzabschnitts zum Kontaktformular (E-10);
- Frist FN-32;
- Betriebsratsrechte;
- KI-Anbieter.

**Kritischer Weg:**
- E-15 ist der längste Bauteil, aber nicht mehr kritisch: Schritte 1–3 sind integriert, die Review-Befunde M-1 und M-2 sind behoben.
- P18 ist abgeschaltet und läuft parallel. Seine Freischaltung hängt nur an der Rechtsprüfung, nicht am Bau.
- Kritisch ist jetzt der **Review-Durchsatz**. Deshalb gibt es W13 und W14.

## Workerleistung um 12:17 (Auftrag: prüfen, bei Nutzen auf 14 erhöhen)

**Messung 10:17 bis 12:05** (W8, Quelle git und `kennzahlen.mjs`):
- 95 Arbeitscommits auf allen Zweigen, davon 65 in acc45 integriert. Von 08:25 bis 10:17 waren es 59.
- 41 Merges.
- 36 Befunde mit Bezug in Commits: 5 High, 7 Medium, 19 Low, 5 Info. Alle High sind behoben, keiner ist offen in acc45.
- Live geprüft ja: von 9 auf 41.
- Die stärksten Zweige: W7 mit 27 Commits und +5205 Zeilen, W2 mit 12 und +4456, E-15/E-6 lokal mit 16 Commits.
- Tests wachsen mit: rund 12 000 neue Testzeilen, 53 neue Testdateien.

**Engpass:**
- Um 11:45 warteten 6 Stände gleichzeitig auf W10.
- W13 (Opus, ab 11:30) hat in 45 Minuten drei Reviews geliefert. Dabei hat er je einen Medium-Befund in E-15 und im geteilten Dienst sowie das Entwurfs-Hash-Leck gefunden.
- Der Nutzen ist damit belegt. Deshalb kam um 12:02 **W14** als dritter Reviewer dazu: **14 Worker**.

**Rechner:**
- Die Last lag um 11:30 bei 50–55 auf 14 logischen Prozessoren. Ursache waren gleichzeitige Vollläufe der Testsuite mit vielen 5-s-Zeitüberschreitungen.
- Seit der Anweisung „nur gezielte Testläufe“ ist die Last gesunken: 12:03 waren es 5,2 / 13,2 / 27,1 (1/5/15 min). Die CPU war zu 33 % frei, belegt waren 5 von 48 GB RAM, Swap 0. Die Zeitüberschreitungen sind fast verschwunden.

**Weitere Erhöhung:**
- Weitere Entwickler-Worker brächten derzeit nichts. Der Engpass ist Review → Integration → Auslieferung.
- Mehr Entwickler würden mehr Merge-Konflikte in gemeinsamen Dateien erzeugen (rechte.mjs, package.json und die Pin-Tests waren heute die häufigsten Konflikte).
- Nächste Messung 14:17. Bleibt die Review-Reihe trotz drei Reviewern länger als 30 Minuten, kommt ein vierter dazu.

## E-9-Vorprüfung auf der echten Sicherung

**Ablauf:**
- Die letzte Sicherung (Snapshot vom 03.12., 10:41 UTC) habe ich in ein Wegwerfverzeichnis auf dem VPS wiederhergestellt.
- Das Werkzeug lief nur lesend, ohne Netz, in einem schreibgeschützten Container.
- Ausgabe nur als Zahlen und Pseudonyme. Danach wurde alles gelöscht.

**Ergebnis:**
- 5 Räume, 7 Betriebe.
- Frühester zulässiger Stichtag: **01.02.2027**, weil im Prüfbetrieb A der Januar 2027 freigegeben ist. Ein Stichtag 01.01.2027 würde abgelehnt.
- Personen mit Änderungen an geschützten Tagen: 0.
- Geteilte Dienste: 0 abgeschlossene Monate müssten neu gerechnet werden.

## Wartet auf dich

1. **Zugangserneuerung (E-8):** Die technische Vorbereitung ist fertig. Nötig ist nur deine persönliche Mitwirkung am Authenticator, etwa 5 Minuten am Telefon in Termius. Ich melde mich mit der genauen Anleitung, sobald du sagst, dass du Zeit hast. Bis dahin läuft alles andere weiter. Danach schalte ich die Registrierung und die Mailbestätigung ein (E-16).
2. **E-7, Grenzwerte der Kontowiederherstellung.** Der Schalter bleibt aus, bis du entschieden hast. Die Vorlage steht in `docs/acc45/E7-GRENZWERTE-VORLAGE.md`.

   | Grenzwert | Empfehlung |
   |---|---|
   | G-1, Eröffnen je Zugang | 3 pro Stunde beibehalten. Die Sperre steigt bis 24 h. Nach Erfolg wird nicht entlastet. |
   | G-2, je Herkunft | 3 pro Stunde beibehalten. Auf 10 pro Stunde nur erhöhen, wenn im Pilot echte Aussperrungen auftreten. |
   | G-3, Freigabe ohne zugestellte Benachrichtigung | Nur „persönlich“ oder „Rückruf“ zulassen; „schriftlich“ wird abgewiesen. Vorbehaltlich deiner Zustimmung ist das schon so gebaut. |

   Eine kurze Antwort wie „G-1 bis G-3 wie empfohlen“ genügt.
3. **Offene Betreiberthemen mit Optionen und Empfehlung** in `docs/acc45/VORLAGEN-OFFENE-BETREIBERTHEMEN.md`:
   - V-PREIS (Preise);
   - V-KI (KI-Anbieter);
   - V-P18 (Rechtsweg P18);
   - V-LOHN (Lohnexport);
   - V-BR (Betriebsrat);
   - V-RT (Rechtstexte);
   - V-ALARM (Alarmdienst);
   - V-FRIST (FN-32 und Übergaben).
4. **Neu:**
   - Wachbuch-Nachträge sind bisher nur zu Einträgen von heute oder gestern möglich, weil die Nachtragsfrist am Datum des Ursprungs hängt. Soll ein Nachtrag auch zu älteren Einträgen möglich sein? Meine Empfehlung: bis 7 Tage, ältere nur durch die Leitung.
   - Das Kontaktformular (E-10) ist fertig gebaut und abgeschaltet. Es geht erst live, wenn der Datenschutzabschnitt rechtlich freigegeben ist. Der Entwurf liegt in `docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md`.

## Nachtrag 12:20 MEZ (gleicher Cron-Slot, kein neuer Bericht)

Der Cron-Aufruf für diesen Slot kam erst um 12:20 an. Damit es keinen Doppelbericht gibt, steht der Stand hier als Nachtrag.

- **Produktion umgestellt:** Seit 12:12 MEZ läuft `centric-dp:d0c5345` (acc45 d0c53455), healthy; App und Website antworten mit 200. Der Rückweg ist `4f73ac9`, die Anker heißen `*.vor-20261203T111217Z`. Die Sicherung lief vorher und nachher.
  - Korrektur: `CENTRIC_PROD_IMAGE` stand nach der Umstellung kurz als Tag statt als Digest; die Sicherung brach deshalb ab. Jetzt steht dort `centric-dp@sha256:99b3f6d4…`, und die Sicherung ist ok.
- **Neu live, Live-Prüfung W1 läuft:** E-1/E-4, E-9 (Stichtag frühestens 2027-02-01, fail-closed), E-11, E-13, E-15 Schritt 1–3, E-5, E-16-Oberfläche, W2-Befunde, W9-B5/B6, Kontaktformular (aus).
- **Neue Betreiberentscheidung** zu Preisen, Geschäftsmodell und Intelligence (`docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md`):
  - Preisquelle: W12. Website: W4, sobald die Preisquelle steht. Intelligence: W6b, Review W10.
  - Der übermittelte Text endet in Teil D Nr. 20; die Fortsetzung ist angefragt.
- **Regression in Untersuchung:** Auf acc45 sind 6 Modultests rot (modul-inert, modul-kern-nachtrag2, modul-integritaet-quer, modul-bereichsplan-protokoll); das betrifft auch das live laufende d0c53455. Auf dem W12-Stand 16bcff15 sind sie grün. Die Bisektion läuft. Ob ein Rückweg nötig ist, entscheidet sich nach dem Befund.
- **Lenovo:** Last 31/25/24 bei 24 Threads, RAM 8,7 von 48 GB belegt, Swap 0, Platte 2 %, 65 Vitest- und 8 Browserprozesse. Die Last ist hoch, aber es wird nicht geswappt.
  - Entscheidung zur Workerzahl (§8): Es bleiben 14. Die Reviewer W13 und W14 waren zeitweise ohne Reihe, ein weiterer Worker bringt also keinen Nutzen.
- **VPS:** Last 0,03, 1,5 von 7,9 GB belegt, Platte 10 %.
- **Reviews seit 12:17:**
  - Ohne High: W11 Schritt 4 und Fixes, W12 E6-2 und D-1, W4 E-10 M-1-Rest, W1 L-16, W5 importzyklen.
  - Mit offenem Medium, nicht integriert: W8 E-14 (behoben, Nachprüfung W13), W7 P18-9b-2/-4 (M-9, M-10, M-11) und W5 Mailprobe (M-1).
- Nächster Bericht: 14:17 MEZ.
