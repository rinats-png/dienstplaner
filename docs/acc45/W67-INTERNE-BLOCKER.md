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
| R13 | Planer: Verbessern | WP-I9 | PR-C (Oberfläche, eingehängt) ist erledigt, C7 (Folge vor dem Schritt) auch. Offen: der Weg „eigenen Plan trotzdem“ über `bestaetigungen.mjs` (Sammelbestätigung 4.3), Übernahme und Rücknahme im Browser gegen den Testserver, die Messung an einem großen Betrieb und die Betreiberfragen (Varianten, BR/SV-Sicht). | M | keine (trotzdem-Weg, E2E); Produktion (Messung); Betreiber | **trotzdem-Weg erledigt (W67)**; Rest extern, lokale E2E offen |
| R14 | Planer-Aggregate | fachliche Abnahme offen | Die fachliche Abnahme der Budgets eigener Vorgaben fehlt. | – | Betreiber (Fach) | Blocker auf extern nachgezogen |
| S1 | Speichern | WP-48-GB | Der Befund ist behoben (#271, #365, #374); die e2e-Suite läuft ohne `workers: 1`. Offen sind die Produktfragen P2-9, P2-20 und P2-32 (Tourzustand im Kern) sowie ein unabhängiges Review. | S | Betreiber; Review | offen |
| S2 | Teilspeicherung | Messung WP-48.9 | Die Messung auf Staging (400 × 36) ist offen. | M | Produktion | offen |
| S4 | Monatsabschluss | WP-16 REVIEW | Der Code ist gebaut; A-6 ist durch A-5 ersetzt (S6, in Umsetzung). Der Status hängt am Statusentscheid des Koordinators (abnahmefähig mit WP-16c). | – | Statusfrage Koordinator | offen |
| S5 | Abschluss segmentweise | Messung WP-48.9 | wie S2 | M | Produktion | offen |
| B2 | Auskunft Art. 15 | WP-19-B6 | Die Berichtigung nach Art. 16 bei ausgeschaltetem Modul wartet auf die Entscheidung von Betreiber und Datenschutz; bis dahin keine Codeänderung (Paketnotiz). | S | Betreiber | Blocker auf extern nachgezogen **[S]** |
| B5 | Server-Sicherungen | WP-28b | Befund 6 ist behoben (#100, #110, #362). Offen ist der Nachlauf S2/S5 (E-20), der einen Handstart durch den Betreiber braucht. | S | Betreiber | Blocker auf extern nachgezogen |

Ohne Abhängigkeit umsetzbar sind R9 (erledigt), R10 (Beispielfälle, erledigt) und R13 (trotzdem-Weg erledigt; lokale Browser-E2E offen). Alle anderen hängen an Betreiber, Produktion, Design oder an einer Statusfrage des Koordinators.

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

**Restrisiko für das Opus-Review:**
- Eine Leitung im Einpersonenbetrieb sieht den Hinweis nur selbst.
- Ob die Planung die eigene Zeit überhaupt korrigieren darf, wäre eine neue Entscheidung (heute: erlaubt, gekennzeichnet).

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
- `blockerArt` ist deshalb jetzt extern. Ob die lokale E2E als interner Rest zählen soll, entscheidet der Koordinator.
