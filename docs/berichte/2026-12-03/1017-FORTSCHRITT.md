# CENTRIC – Fortschritt 2026-12-03, 10:17 Europe/Berlin
Zeitraum: 08:25–10:17 | Solltermin: 10:17 (Cron d8d6b32c) | Entwicklung: `acc45/steuerung-archiv@53b23032`

## In diesem Zeitraum geliefert

- **SMTP live.** Das neue IONOS-Postfachpasswort (19 Zeichen) wurde um 09:12 übernommen. Die SMTP-Anmeldung ist in Ordnung, die Zustellung an info@ ist per IMAP belegt, und die temporäre Passwortdatei ist geshreddert.
- **Mailabhängige Abläufe Ende zu Ende grün.** Geprüft im isolierten Probecontainer mit gleichem Image und gleicher Konfiguration, eigenen leeren Daten und Empfänger nur info@. Der Container ist danach entfernt.
  - Ablauf A: Registrierung → Bestätigungsmail → Verifizieren → erstes Passwort.
  - Ablauf B: Passwort vergessen → Rücksetzmail → neues Passwort → Anmeldung; das alte Passwort wird abgewiesen.
  - Ablauf C (Mailbestätigung): Code anfordern → Code-Mail → einlösen; ein zweites Einlösen wird abgewiesen.
  - Ablauf D: Eine Benachrichtigung wird zugestellt, ihr Status ist „zugestellt“.
  - Die Mailinhalte enthalten keine Namen, keinen Mitteilungstext und keine Codes oder Token. 27/27 Prüfzeilen sind JA.
  - IONOS lehnt `+`-Adressen ab. Für getrennte Testadressen wären Aliasse nötig.
- **App `centric-dp:0ed91cc` live (09:42).**
  - Neu: 37 Betrieb und der Monatsknopf in 34 (W3), 04 Übergabe (W8), der Fix für Offene Schichten (W4).
  - Vor und nach der Umstellung lief eine Sicherung. Der Rückweg ist `7fdcb2d`.
  - Die Website ist unverändert und alle 26 Dateien sind byte-gleich mit dem Build.
- **Sicherheitsreview** von `7fdcb2d..0ed91cc` (W6b): kein Befund. Auf dem Server hat sich nur ein Hilfetext geändert; Rechte und Sicht sind unverändert.
- **Browser-Volllauf** (W2): 447 grün / 3 rot / 1090 übersprungen. Die 3 Rotfälle waren veraltete Tests nach belegten UI-Änderungen. Sie sind behoben und gezielt nachgeprüft grün.
- **Betriebsfund behoben** (W2, test-first): Ohne beschreibbares `CENTRIC_ZUSTAND` lief der Server bisher still weiter und verschickte ungültige Links. Jetzt meldet `/gesund` 503 und es werden keine Registrierungen angenommen. Die Produktion ist geprüft: `/zustand` ist beschreibbar.
- **P18 Entwurfsmodell (W7).** Bausteine P18-1 bis P18-3 sind dunkel gebaut, hinter der Konstante `ENTWURFSMODELL_AN = false`.
  - W6b fand in P18-1 die Befunde M-1 (Medium) und L-1 (Low). Beide sind behoben und nachgeprüft ohne Rest; P18-2 ist ohne Befund.
  - Neue Regel: Der Löschlauf erfasst Entwurfsdaten, bevor irgendetwas sie schreibt (P18-3b vor P18-4).
- **Entscheidungsliste** `docs/acc45/ENTSCHEIDUNGEN-OFFEN.md` mit E-1 bis E-11, jeweils mit Empfehlung. W7 hat E-1 bis E-4 gegen den Code korrigiert.
- **Designabnahme (neu).** Lokal gegen den Live-Codestand, alle 47 Ansichten hell und dunkel bei 1440 und 390 px (W3: 00–23, W4: 24–46). Die Abweichungen wurden sofort verteilt, ein Teil ist schon behoben (27, 32, 35, 43, 44, 45, Telefontitel).

## 1. Funktionen (127, Quelle `docs/kennzahlen/funktionen.json`, Produktion 0ed91cc)

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 104 | 23 | 0 |
| live | 92 | 25 | 10 |
| live geprüft | 9 | 15 | 103 |

- Fehlerhaft: 0. Blockiert: 66, davon 40 durch eine Entscheidung, 10 extern und 15 durch Bau oder Review.
- 83 Funktionen sind live, aber noch nicht voll live geprüft. 9 davon dürfen nicht live geprüft werden (destruktiv, kostenpflichtig oder mit echter Mail).
- Die Mailabläufe zählen weiterhin nicht als „live geprüft“, weil sie nicht am laufenden Produkt geprüft wurden.

## 2. Gesamtfortschritt

**Formel.**
- Je Funktion zählt 0,4 × entwickelt + 0,3 × live + 0,3 × live geprüft; „teilweise“ zählt halb.
- Je Ansicht zählt umgesetzt = 1, teilweise = 0,5.
- Gesamtwert = (Summe der Funktionswerte + Summe der Ansichtswerte) / (127 + 47).

| | Wert |
|---|---|
| Funktionsfortschritt | **65,0 %** (82,5/127), vorher 64,2 % |
| Design „umgesetzt“ | 47/47 = 100 % |
| **Gesamt (Werkzeugformel)** | **74,4 %** (129,5/174) |

**Ehrliche Lesart Design.** „Umgesetzt“ heißt: Die Ansicht ist nach der Referenz gebaut. Die Abnahme hat seitdem gezeigt, dass sie noch nicht deckungsgleich ist. Stand vor den Korrekturen der letzten Stunde:

| Abnahme | Anzahl |
|---|---|
| deckungsgleich | 11 |
| geringe Abweichung | 6 |
| Abweichung | 28 (darunter 8, die nur an fehlenden Demodaten hängen) |
| nicht vergleichbar | 2 |

Mit der Gewichtung deckungsgleich 1, gering 0,75 und Abweichung oder nicht vergleichbar 0,5 ergibt sich ein Design-Abnahmewert von 30,5/47 = 64,9 %. Damit läge der Gesamtwert bei **64,9 %** (113/174). W8 stellt das Werkzeug gerade auf getrennte Werte für „umgesetzt“ und „abgenommen“ um. Ab dem nächsten Bericht kommen beide Zahlen aus dem Werkzeug.

## 3. Prognose

Es gibt drei getrennte Teile. Quelle ist `docs/kennzahlen/prognose.md`; dort sind die Zahlen belegt.

**Bau-Rest.**
- Design-Abweichungen: Am Vormittag lag der gemessene Durchsatz bei etwa 25 Ansichten pro Stunde. Für die Angleichung der 28 abweichenden Ansichten schätze ich **0,5 bis 1 Arbeitstag**. Ein Teil hängt an Entscheidungen: Kopfknopf, Markenfarbe dunkel, E-5.
- Bauarbeit ohne Entscheidung: P18. Die Schätzung liegt bei 21–36 PT Menschenaufwand. Belegt ist bisher ein Agententempo von 3 Bausteinen plus 1 Review-Runde in etwa 1,5 h, bei 13 Bausteinen insgesamt. Für den dunklen Bau rechne ich mit **1 bis 3 Arbeitstagen**. Einschalten setzt eine rechtliche Prüfung (H-32) und deine Freigabe (H-33) voraus.

**Liveprüf-Rest.** Prüfbar sind 74 Funktionen. Dafür braucht es 5 bis 8 Läufe zu je etwa 11 Minuten, dazu das Schreiben von 59 Prüfschritten. Ich rechne mit **0,5 bis 1 Arbeitstag**. W1 läuft gerade die erweiterte Suite gegen 0ed91cc.

**Externe Wartezeit.**
- 35 Funktionen sind nicht live. Bei 32 davon hängt es an einer Entscheidung, bei 3 an etwas Externem.
- Die größten Hebel: E-6 (Pakete und Preise) gibt allein 19 Funktionen frei. Die Erneuerung der Betreiberzugänge gibt die Registrierung frei, und mit ihr Z3, Z20, Z21 und die Mailbestätigung.

**Abschluss.**
- Ohne P18 und mit den Entscheidungen bis Freitag: **2026-12-04 bis 2026-12-05**.
- Mit P18 dunkel fertig: **2026-12-05 bis 2026-12-08**.
- Vollständig, also mit P18 live und allen Entscheidungen: Das hängt an der Rechtsprüfung H-32 und lässt sich nicht seriös datieren.

## 4. Design (94 Bilder = 47 Ansichten × hell/dunkel)

- Umgesetzt sind 47/47 (vorher etwa 38). Abgenommen und deckungsgleich sind 11/47, siehe Abschnitt 2.
- Jetzt in Arbeit:
  - W4: Kopfknopf als dunkle Pille, außerdem 36, 38, 41, 42.
  - W8: 33, außerdem Vergleichsdaten für 30 und 31 und das zweistufige Kennzahlwerkzeug.
- Neu zu entscheiden: Die Markenfarbe im Dunkelmodus. Die Marke ist auf dem dunklen Kopf kaum sichtbar, in der Referenz hat sie ein helles Quadrat.

## 5. Externe Repositories

Keine eingesetzt, daher auch kein Nutzen. Ponytail, ECC, Graphify, Ponytail-Graphify und Elephant-Goldfish wurden nicht verwendet. Unabhängige Reviews laufen weiterhin mit einem frischen Opus-Kontext (W6b). Für die Inventur hat sich git plus `kennzahlen.mjs` als ausreichend erwiesen; ein Graph-Werkzeug war bisher nicht nötig.

## 6. Token, Modelle, Quoten

- Messbar sind nur die Kontextgrößen je Worker-Lauf, die der Harness meldet. Kumulierte Kosten und Quotenstände sind nicht abrufbar.
- Letzte Werte (Tokens im Kontext):

| Worker | Kontext |
|---|---|
| W1 | 322k |
| W2 (Opus) | 199k |
| W3 | 267k |
| W4 | 369k |
| W5 | 233k |
| W6b (Opus) | 246k |
| W7 | 170k |
| W8 | 314k |

- Modellverteilung: 2 Opus (W2, W6b), 6 Sonnet und der Koordinator auf Sonnet.
- Kapazität:
  - Lenovo: 14 logische Prozessoren, Last etwa 4, 43 GiB RAM frei, 945 G Platte frei, 22 Test- und Browserprozesse.
  - VPS: Last 0,03, 6,4 GiB RAM verfügbar, 211 G Platte frei.
- Parallelität: Es bleibt bei 8 Workern. Engpass ist nicht die Rechenleistung, sondern die Reihenfolge Integration → Auslieferung → Liveprüfung und die offenen Entscheidungen. Mehr Worker würden mehr Merge-Konflikte erzeugen, aber nicht mehr Durchsatz.

## 7. Prognose gegenüber dem vorigen Bericht (08:25)

| | 08:25 | 10:17 | Grund |
|---|---|---|---|
| Alle Funktionen live, ohne externe Wartezeit | 1–2 AT | 0,5–1 AT für Liveprüfung + 0,5–1 AT Design | Mail ist erledigt, die Design-Umsetzung ging viel schneller als erwartet |
| Abschluss | 05.–09.12. | 04.–05.12. ohne P18 / 05.–08.12. mit P18 dunkel | Design-Umsetzung 25 statt 2–3 Ansichten/h. P18 neu als eigener Block eingerechnet. Die Abnahme deckt Restarbeit auf, die vorher nicht sichtbar war |

## Wartet auf dich

1. `python3 ~/zugaenge-erneuern.py` auf dem VPS, Raum `demo-schau`. Danach schalte ich die Registrierung und die Mailbestätigung ein.
2. Dazu die Frage, ob ein zweiter Faktor für Leitung und Planung Pflicht werden soll (`CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT`).
3. Die Entscheidungsliste E-1 bis E-11 in `docs/acc45/ENTSCHEIDUNGEN-OFFEN.md`, vor allem E-6 (Pakete und Preise, 19 Funktionen) und E-11 (Übergabe „unveränderlich“, bietet aber „Rückgängig“ an). Neu dazu kommt die Markenfarbe im Dunkelmodus.

---

## Nachtrag zur Istzeit 10:17 (Cron d8d6b32c)

Der Bericht oben wurde um 10:10 vorgezogen. Damit es keinen Doppelbericht gibt, steht hier nur, was sich bis zur Sollzeit geändert hat.

**Live:** Die App `centric-dp:5b590d9` (`sha256:e9c6c88e14e5…`) läuft seit 10:17 und ist healthy. `/gesund` meldet „ok“, die neue Zustandsprüfung von W2 ist in der Produktion grün. Vor und nach der Umstellung lief eine Sicherung, der Rückweg ist `0ed91cc`. Die Website ist unverändert.
- Neu im Live-Stand:
  - Säulendiagramme und uv-Warn-/Rotfarben repariert, die auch in der Produktion falsch waren (W8).
  - Ansichten 33, 30 und 31 angeglichen (W8), dazu 27, 32 und 35 (W4) sowie 43–45 (W3).
  - I-1 und I-2 (W3).
  - `/gesund` 503 bei nicht schreibbarem Zustand (W2).
  - P18-1 bis P18-3b, dunkel.

**Live-Lauf W1 gegen 0ed91cc:** 19 Tests mit 57 Proben, 2 Produktbefunde. Die Schnellsuche findet „Urlaub“ nicht, und „Rundgang wiederholen“ wirkt im Telefon nicht. Beide sind an W3 vergeben. W1 trägt die Ergebnisse gerade in funktionen.json ein.

**P18:** W6b fand in P18-4 den Befund H-1 (High, dunkel): Das Veröffentlichen umging die Fachprüfung (ArbZG/Schutzregeln). P18-4 wurde deshalb nicht integriert. W7 hat den Befund in 01e07d25 behoben, die Nachprüfung durch W6b läuft.

**Kennzahlen jetzt** (Werkzeug mit Abnahme, Formel siehe oben bzw. `werkzeug/kennzahlen.mjs`):

| | Wert |
|---|---|
| Funktionsfortschritt | 65,0 % |
| Designfortschritt | 74,2 % (Umsetzung allein 100 %) |
| Abnahme | 12 deckungsgleich, 8 gering, 19 Abweichung, 8 nicht vergleichbar |
| **Gesamt** | **67,5 %**, ersetzt die vorläufige Lesart von 64,9 % oben |

Die Live-Ergebnisse von W1 sind darin noch nicht enthalten.

**Ressourcen**

| | Messwert |
|---|---|
| Lenovo | Last 4,9 bei 14 logischen Prozessoren, 60 % idle, I/O-Wait 5 % |
| RAM / Swap | 43 GiB von 47 verfügbar, Swap 0 |
| Platte | 944 G frei |
| Test- und Browserprozesse | 11 |
| VPS | Last 0,3, 6,4 GiB verfügbar |

**Workerzahl:** Es bleibt bei 8. Begründung wie oben: Der Engpass ist die Reihenfolge Integration → Review → Auslieferung → Liveprüfung, nicht die Rechenleistung.
