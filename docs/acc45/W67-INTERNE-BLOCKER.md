# W67 Interne Blocker (`blockerArt` intern) – Liste und Abarbeitung

Grundlage: `docs/kennzahlen/funktionen.json` auf `origin/w66/kennzahlen` (5793005a). Stand: 17 Zeilen mit `blockerArt` intern.

Aufwand: S bis ½ Tag, M bis 2 Tage, L mehr.
Abhängigkeit: Betreiber, E-8, Produktion, Mitbestimmung, Design. „keine“ heißt: intern umsetzbar.
Sicherheits- oder Rechtebezug ist mit **[S]** markiert; diese Punkte prüft Opus.

| Nr. | Funktion | Blocker | Restarbeit (geprüft im Code bzw. in den Nachweisen) | Aufwand | Abhängigkeit | Ergebnis W67 |
|---|---|---|---|---|---|---|
| Z7 | Einladungen | ABN-S2-b | Die eigene Bremsart `einladung-annehmen` ist gebaut, mit Gesamtgrenze 200 je 300 s (`server/lib/schutz.mjs:515`, 38b99cf5; `abn-a2-s2-sicherheit.test.js`). Offen ist der Grenzwert: Den entscheidet laut Paket der Betreiber. Das Opus-Review ist ebenfalls offen. | – | Betreiber | Blocker auf extern nachgezogen **[S]** |
| Z14 | Zugangscodes | B-3 (Selbststart-Oberfläche) | B3-3: Die Rollenauswahl im Selbststart ist noch nicht angepasst (`src/main.jsx`, gepinnt v4-3b). Dafür gibt es keine Designreferenz. | S–M | Design | offen |
| P15 | Abwesenheiten | Mail live nicht geprüft | Die Mail an Beschäftigte ist nur live zu prüfen. | S | Produktion | offen |
| P20 | Kalender-Feed | WP-24b | Die Altfeeds ohne Herkunft warten auf die Entscheidung E-21 (Stichtag, Passwortwechsel). | M | Betreiber | Blocker auf extern nachgezogen **[S]** |
| R1 | Prüfung | RB-P217 | P2-17 (Ampel bei nicht festgelegtem Bedarf) ist seit 24.11. als Kategorie C beim Betreiber; bis dahin bleibt das gebaute Verhalten. | M | Betreiber | Blocker auf extern nachgezogen |
| R8 | Stempelkorrektur | WP-14c, WP-07b REVIEW | WP-07b: Alle sechs Szenarien sind belegt; offen bleibt der echte Last-500 auf Staging/VPS. WP-14c: F6/F2 sind entschieden (29.11.). Die Restrisiken A1 bis A4 und N3 sind dokumentiert. Der Status hängt am fehlenden PR-Beleg des Direkt-Merges (Koordinator). | S | Produktion; Statusfrage Koordinator | offen |
| R9 | Selbstauskunft | WP-15 REVIEW | Der Prüfauftrag F15-2 lautet: Umgehen gekennzeichnete Stempelkorrekturen unbemerkt die Freigabesicherheit? Befund und Behebung stehen unten. | S | keine | **erledigt (W67)** **[S]** |
| R10 | Regelwerk, Vorgaben | WP-I4 | Die Entscheidungen 1.1, 1.3 und 1.5 sind gebaut (Teil 3). Offen: Für Regelarten ohne Beispielfälle („Anteil mit Merkmal“), Zählregeln mit Grenze über 31 und Muster „höchstens in Folge“ besteht der Pflicht-Testlauf nicht, solche Vorgaben sind also nicht aktivierbar. Die Betriebsratssicht wartet auf die rechtliche Rückmeldung. | M | keine (Beispielfälle); Betreiber (Betriebsratssicht) | **Beispielfälle erledigt (W67)**; Rest extern |
| R12 | Planer: Vorschlag | RECHENPOOL_FREIGABE vorläufig; WP-I7 | Die Kapazitätsgrenzen kommen erst nach einer Messung auf einer produktionsnahen Umgebung (FREIGABE OFFEN). | M | Produktion | offen |
| R13 | Planer: Verbessern | WP-I9 | PR-C (Oberfläche, eingehängt) ist erledigt, C7 (Folge vor dem Schritt) auch. Offen: der Weg „eigenen Plan trotzdem“ über `bestaetigungen.mjs` (Sammelbestätigung 4.3), Übernahme und Rücknahme im Browser gegen den Testserver, die Messung an einem großen Betrieb und die Betreiberfragen (Varianten, BR/SV-Sicht). | M | keine (trotzdem-Weg, E2E); Produktion (Messung); Betreiber | **trotzdem-Weg und lokale E2E erledigt (W67)**; Rest extern |
| R14 | Planer-Aggregate | fachliche Abnahme offen | Die fachliche Abnahme der Budgets eigener Vorgaben fehlt. | – | Betreiber (Fach) | Blocker auf extern nachgezogen |
| S1 | Speichern | WP-48-GB | Der Befund ist behoben (#271, #365, #374); die e2e-Suite läuft ohne `workers: 1`. Offen sind die Produktfragen P2-9, P2-20 und P2-32 (Tourzustand im Kern) sowie ein unabhängiges Review. | S | Betreiber; Review | offen |
| S2 | Teilspeicherung | Messung WP-48.9 | Die Messung auf Staging (400 × 36) ist offen. | M | Produktion | offen |
| S4 | Monatsabschluss | WP-16 REVIEW | Der Code ist gebaut; A-6 ist durch A-5 ersetzt (S6, in Umsetzung). Der Status hängt am Statusentscheid des Koordinators (abnahmefähig mit WP-16c). | – | Statusfrage Koordinator | offen |
| S5 | Abschluss segmentweise | Messung WP-48.9 | wie S2 | M | Produktion | offen |
| B2 | Auskunft Art. 15 | WP-19-B6 | Die Berichtigung nach Art. 16 bei ausgeschaltetem Modul wartet auf die Entscheidung von Betreiber und Datenschutz; bis dahin keine Codeänderung (Paketnotiz). | S | Betreiber | Blocker auf extern nachgezogen **[S]** |
| B5 | Server-Sicherungen | WP-28b | Befund 6 ist behoben (#100, #110, #362). Offen ist der Nachlauf S2/S5 (E-20), der einen Handstart durch den Betreiber braucht. | S | Betreiber | Blocker auf extern nachgezogen |

Ohne Abhängigkeit umsetzbar sind R9 (erledigt), R10 (Beispielfälle, erledigt) und R13 (trotzdem-Weg und Browser-E2E erledigt). Alle anderen hängen an Betreiber, Produktion, Design oder an einer Statusfrage des Koordinators.

## R9 (WP15-F15-2) – Befund und Behebung **[S]**

**Befund:**
- Leitung **und Planung** (`staff.edit`) können die eigene Zeit über `POST /api/stempel-korrektur` ohne zweite Person ändern.
- Gekennzeichnet wird das nur am Stempelereignis (`selbstfreigabe: true`, `server/lib/stempelintegritaet.mjs`) und in der Spur.
- Die Spur liest nur der Betreiber. Im Betrieb blieb die Korrektur deshalb unbemerkt.
- Die Selbstauskunft verlangt dagegen Vier-Augen (403).

**Behebung** (Entscheidung 29.11. Nr. 4, Option A: die Korrekturen bleiben erlaubt, keine Sperre):
- `selbstfreigabenImMonat` zählt die Selbstfreigaben je Monat (`server/lib/monatsabschluss.mjs`).
- Der Monatsabschluss vermerkt die Zahl im Verlauf (`selbstfreigaben`).
- Die abschließende Person bekommt einen Hinweis; die Oberfläche zeigt Abschlusshinweise schon an (`src/app/aktionen/plan.js`).
- Weitergegeben werden nur Zahlen, keine Personen und keine Tage.
- Test: `pruefungen/w67-selbstfreigabe-abschluss.test.js` (4 Tests, vor dem Code 2 rot).

**Nachbesserung nach dem Opus-Review („ja nach Korrektur“)** [S]:
1. HOCH, Platzhaltersitzung: `POST /api/stempel-korrektur` weist Platzhaltersitzungen jetzt mit 403 `platzhalter-zugang` ab, wie `korrektur-entscheiden` (W57). Test: `pruefungen/w57-b3-platzhalter.test.js`.
2. HOCH, Zweitidentität:
   - Gleiche Personalnummer bei anderer Kennung zählt als Selbstfreigabe (`gleicheIdentitaet` in `server/lib/lohnfreigabe-vergabe.mjs`, auf Basis von `selbeIdentitaet` der Lohnfreigabe). Die Prüfung macht der Handler, `korrekturAnhaengen` bekommt nur das Ergebnis; so liest der Importbaum des Planers weiter keine Personalnummer.
   - Zugänge ohne Person tragen `selbstfreigabeMoeglich` und werden mitgezählt.
3. MITTEL, „unbemerkt“: Die Monatsabschluss-Oberfläche zeigt die Zahl jetzt allen mit Zugriff auf den Abschluss.
   - Das schließt die zweite Person ein, die dort den Lohnexport bestätigt: `data-vermerk="selbstfreigaben"` (Muster wie die übrigen Vermerke) und ein Vermerk in der Verlaufszeile.
   - Keine neue Komponente. Der `v4-3b`-Pin der Datei (Rückfrage-Kasten) bleibt unverändert.
4. Offen, nicht gebaut (Betreiberentscheidung): Ob die Planung die eigene Zeit überhaupt korrigieren darf. Heute ist das erlaubt und gekennzeichnet.
5. Kein Leck: Beschäftigte und Betriebsrat sehen den Monatsabschluss nur als Status, ohne Verlauf und ohne Zahl. Dazu gibt es einen Test mit Gegenprobe für die Leitung.

Tests: `pruefungen/w67-selbstfreigabe-nachbesserung.test.js` (12 Tests, vor dem Code 7 rot); in `w57-b3-platzhalter` ein neuer Test (vor dem Code rot, 404 statt 403).

**Zweite Opus-Nachprüfung (14638400, „ja nach Korrektur“)** [S]:
1. HOCH: Beim Genehmigen eines Korrekturantrags (`korrektur-entscheiden`) reicht der Handler jetzt `gleicheIdentitaet` durch. Genehmigt die Zweitperson (gleiche Personalnummer) den Antrag der Person, trägt das Ereignis `selbstfreigabe: true`.
2. MITTEL: `selbstauskunft-entscheiden` sperrt Freigabe und Ablehnung auch bei gleicher Identität (403 `VIER_AUGEN`), wie bei gleicher Kennung. Das Zurückziehen bleibt an die Kennung gebunden.
3. Testechtheit: `pruefungen/w67-zweitidentitaet-http.test.js` prüft alle Fälle über die echten HTTP-Wege.
   - Fälle: Antrag, direkte Korrektur, Zugang ohne Person, Selbstauskunft, jeweils mit Gegenprobe.
   - Am alten Code fachlich rot: Mit testweise zurückgenommenen Fixes (Handler und Kennzeichen) waren 4 von 6 Tests rot, dazu der Platzhaltertest in `w57-b3-platzhalter` (geprüft in zwei Durchgängen). Grün blieben nur die beiden Tests, die das unveränderte Verhalten belegen (Gegenprobe und die dokumentierte Grenze). Nach der Wiederherstellung sind alle grün.
4. Grenze, nur dokumentiert: Der Abgleich vergleicht Personalnummern nur ohne Leerzeichen am Rand.
   - Fehlt die Nummer oder ist sie anders geschrieben („04711“ statt „4711“), wird die Zweitperson nicht erkannt.
   - Die Personalnummer pflegt die Leitung selbst und einheitlich. Führende Nullen werden nicht normiert (bewusst nicht gebaut).
   - Ein Test belegt die Grenze.

**Restrisiko für das Opus-Review:**
- Eine Leitung im Einpersonenbetrieb sieht den Hinweis nur selbst.
- Ob die Planung die eigene Zeit überhaupt korrigieren darf: offene Betreiberentscheidung (heute erlaubt und gekennzeichnet).

### W204: Opus-Nachprüfung auf 8367946b

Beide Befunde sind behoben, die Tests stehen in `pruefungen/w78-f4-selbstkorrektur.test.js` (S7, S8, R1–R4).

1. **HOCH, Zweitidentität durch Umnummerieren oder Leeren der Nummer.**
   - Der Server hält je Person die früheren Nummern fest, normalisiert (`frueherePersonalnummern`, `server/lib/personalnummer.mjs`).
   - Das Feld kommt nur aus dem gespeicherten Stand; ein Client-Wert zählt nie.
   - `selbeIdentitaet` gilt auch bei einer gemeinsamen früheren Nummer.
   - Das Feld ist so sichtbar wie die Personalnummer und steht in der Auskunft nach Art. 15 (eigene Daten).
2. **MITTEL, Weglassen ist Löschen.** Fehlt im Voll-PUT ein eigener Eintrag der Ist-Zeit, obwohl sich der Monat seit dem Stand
   der Übermittlung nicht geändert hat, gibt es 403 `SELBSTKORREKTUR` (`stempelintegritaet.mjs`).
3. **Nachprüfung W204, „ja nach 2 Punkten“.**
   - Eine volle Liste (200) verdrängt keine Nummer mehr. Eine weitere Änderung der Nummer wird mit 409
     `PERSONALNUMMER_VERLAUF_VOLL` abgewiesen.
   - Der Löschlauf (`anonymisiere`) leert Nummer und Liste. Anonymisierte Personen werden nicht nachgeführt.
4. **Nachprüfung 3c546cf2, HOCH: „Integrieren: nein“.** Die Ausnahme für anonyme Personen las den gesendeten Stand. Ein
   `anonym: true` per PUT löschte so die Liste.
   - Jetzt zählt `anonym` nur aus dem gespeicherten Stand, und das Speichern leert die Liste nie, auch nicht in zwei Schritten.
   - Allein der Server-Löschlauf (`anonymisiere`) entfernt sie.
   - Test R5: anonym und Leeren der Nummer über zwei PUTs; danach bekommt l2 403 bei Korrektur und PUT.
   - Eine andere Stelle, die `anonym` aus dem gesendeten Stand für die Identität auswertet, gibt es nicht: `selbeIdentitaet`
     liest den gespeicherten Betrieb, `personAktiv` und `entscheidetKorrekturen` zählen nur Entscheidende.

**Restrisiko:**
- Wird eine frühere Nummer neu an eine andere Person vergeben, gilt diese als dieselbe Person. Das ist fail-closed, kann aber
  eine Klärung auslösen (Ein-Personen-Erkennung, 403 bei gegenseitigen Korrekturen).
- Nach 200 Umnummerierungen derselben Person ist die Nummer gesperrt; die Klärung läuft über den Betreiber.
- Nach dem Server-Löschlauf hat eine anonymisierte Person keine Liste mehr. Ihre Zweitidentität wird danach nicht mehr erkannt;
  der Löschlauf geht vor (er erfasst nur fällige Personen, nicht per Speichern Anonymisierte).
- Datenschutz: Wer über das Speichern anonymisiert wird (Einzelanonymisierung der Oberfläche), behält die Liste früherer
  Nummern, bis der Server-Löschlauf die Person erfasst. Das ist bewusst fail-closed und zur Entscheidung gesammelt.
- Eine Wiederherstellung übernimmt den Stand des Feldes aus der Sicherung.
- Umnummerierungen vor W204 sind nicht nachträglich erkennbar.
5. **W248 (Datenschutz, MITTEL).** `POST /loeschlauf` stellte die Liste samt gelöschter Nummer wieder her.
   - Jetzt entfernt er sie bei den Personen, die der Server selbst anonymisiert; `angelegtAm` bleibt.
   - Gespeichert anonyme Personen mit Liste sind nach Ablauf der Stammdatenfrist erneut fällig (Löschlauf, Datenschutzlauf im Modus „an“).
   - W248b: Das Speichern der Leitung und der Kundenrolle (PUT, Teilweg; Einzelanonymisierung, Löschlauf ohne eigenen Weg) entfernt
     die Liste, wenn die Person schon am gespeicherten Stand fällig ist (`vorschau`, gespeicherter Austritt und gespeicherte Fristen)
     und im neuen Stand anonym und ohne Nummer ist. Das gilt auch für gespeichert anonyme, fällige Personen beim nächsten Speichern.
   - Austritt und Anonymisierung in derselben Anfrage entfernen nichts. Ist der Austritt danach gespeichert und fällig, entfernt das
     nächste Speichern oder der Löschlauf die Liste (nicht mehr als `POST /loeschlauf` bei diesem Stand).
   - Offen, bewusst fail-closed: nicht fällig, ohne Austrittsdatum, ungültige Fristen oder andere Rolle (Planung) – die Liste bleibt.

## R10 (WP-I4) – Beispielfälle

**Befund:**
- Seit Entscheidung 1.5 muss jede aktive Vorgabe ihren Testlauf bestehen.
- Drei Arten gültiger Vorgaben konnten den Testlauf nie bestehen und waren deshalb nicht aktivierbar:
  - Zählregeln mit Grenze über 31 oder mit rollierendem Fenster: Die Ereignisse lagen fest ab dem 01.03.
  - Muster „höchstens in Folge“: Der Block lag am Zeitraumanfang und wurde deshalb als „offen“ gewertet.
  - „Anteil mit Merkmal“: Dafür gab es gar kein Beispiel.

**Behebung** (nur `beispielFaelle` und `vorgabeTestAufwand`, der Rechenweg im Baukasten bleibt unverändert):
- Zählregel: Die Ereignisse liegen im Fenster der Regel.
  - Bei „höchstens“ fehlt der verletzende Fall, wenn das Fenster keinen Verstoß zulässt.
  - Bei „mindestens“ über der Fenstergröße gibt es kein Beispiel; die Vorgabe ist nie erfüllbar und bleibt deshalb nicht aktivierbar.
- Muster „höchstens in Folge“: Vor dem Block steht ein freier Tag.
- Anteil mit Merkmal: 100 synthetische Personen, an der Grenze und eine Person daneben. Die Aufwandsschätzung ist mitgeführt.

**Tests:**
- `pruefungen/w67-vorgaben-beispielfaelle.test.js` (25 Tests, vor dem Code 16 bzw. 2 rot).
- Zwei bestehende Tests nahmen „quoteMit“ als Beispiel für „ohne bestehbaren Test“. Sie nehmen jetzt „verhaeltnis“ (weiter ohne Beispiel); die Abweisung selbst prüfen sie unverändert (`intelligence-vorgaben-teil3`, `intelligence-vorgaben-wege`).

**Bezug zu Rechten:** Die Funktion betrifft Schreibrechte nur mittelbar (Aktivieren mit `org.edit`). An Rechten und Schutzregeln ändert sich nichts; das Aufwandsbudget je Anfrage gilt weiter.

## R13 (WP-I9) – Weg „eigenen Plan trotzdem übernehmen“

**Befund:**
- Der Weg ist funktional gebaut:
  - „Alle ablehnen“ lässt den Plan unverändert und protokolliert die Ablehnung.
  - Speichern und Freigeben laufen über die Bestätigungsfrage mit Sammelbestätigung (`src/App.jsx`, Plan-Warnen 4.3; die Freigabe ist immer möglich).
- Die Fläche „Plan verbessern“ nannte diesen Weg aber nicht.

**Behebung:**
- Ein Absatz unter dem Hinweis zur Ablehnung (`VERBESSERN_TEXTE.trotzdem`).
- Kein neuer Knopf, keine neue Komponente, keine Änderung an Rechten oder Schreibwegen.
- Test: `pruefungen/w67-verbessern-trotzdem.test.js` (3 Tests, vor dem Code 3 rot).

**Offen:**
- Messung an einem großen Betrieb: braucht eine produktionsnahe Umgebung.
- Betreiberfragen: Varianten, BR/SV-Sicht.
- Übernahme und Rücknahme im Browser sind live belegt (W32 P5). Eine lokale Testserver-E2E dazu fehlt noch. Sie wäre Regressionsschutz, kein Funktionsrest. Dafür bräuchte es einen eigenen Seed-Raum mit sicherem Vorschlag (`e2e/planer-testumgebung.mjs`, `e2e/planer-seed.mjs`).
- Nachtrag (Koordinator): Die lokale E2E war interne Arbeit und ist jetzt erledigt.
  - Spec: `e2e/intelligence-planer-verbessern-uebernahme.spec.mjs`.
  - Eigener Raum je Viewport (`planerRaumVerbessern`); der Seed setzt dort sieben Frühdienste in Folge (`VERBESSERN_FOLGE`).
  - Ablauf: begutachten, die Ersetzung der Testperson auswählen, prüfen (schreibt nichts), übernehmen. Am Server ändern sich genau zwei Zellen. Danach Rücknahme bis zum alten Stand; nach dem Neuladen ist nichts mehr zurückzunehmen.
  - Chromium, 8 von 8 Viewports grün.
  - Offen bleiben nur Messung und Betreiberfragen (extern).
