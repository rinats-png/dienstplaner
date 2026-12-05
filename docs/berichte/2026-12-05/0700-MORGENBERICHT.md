# CENTRIC – Morgenbericht 05.12.2026, 07:00 Uhr (Europe/Berlin)

**Berichtszeitraum:** 04.12. 19:00 bis 05.12. 06:50, einschließlich Nacht. Der 23:00-Bericht ist nach Ihrer Entscheidung entfallen.

**Produktion unverändert:** `centric-dp:5a1dca7b`, seit 04.12. 08:23 UTC.
- Nach Ihrer Anweisung gab es heute Nacht keine persönlichen Betreiberhandlungen.
- E-8 ist verschoben.
- Alle Ergebnisse dieses Zeitraums sind entweder **dunkel** (neue Schalter aus) oder nur im Repository; nichts davon ist ausgeliefert.

**Geprüfter Stand:** `origin/acc45/steuerung-archiv` = `b01905d8`. Der letzte Volllauf auf dem Code-Stand `ab031dbf` ist grün (Abschnitt 6). Danach kamen nur Doku-Commits.

---

## 1. Dringende Meldungen und offene Betreiberhandlungen (Pflichtabschnitt)

| # | Zeitpunkt | Ursache | Auswirkung | Maßnahmen | Status | Nötige Betreiberhandlung |
|---|---|---|---|---|---|---|
| D1 – **E-8** Zugangserneuerung und gebündelte Auslieferung | offen seit 04.12. vormittags, von Ihnen verschoben | Ihre persönliche Mitwirkung (Termius) steht aus. | Folgendes bleibt eingefroren: Entfernen von `CENTRIC_ADMIN`, das gebündelte Deploy, die Modul- und Live-Prüfung; live und live geprüft. | Vollständig vorbereitet: `docs/acc45/ABLAUF-E8-DEPLOY.md` §13. **Neu seit gestern:** §13.5 bis §13.8 decken alle Änderungen der Nacht ab, je mit Live-Probe im Prüfbetrieb W113 und Rückweg-Zeile (Abschnitt 4.4). Schritt 4h verlangt, dass alle neuen Schalter in der `.env` **fehlen**. | **offen** | Termin nach Ihrer Wahl; Lauf nach Blatt. |
| D3 – API-Schlüssel nicht hinterlegt | seit 04.12. | Nur Sie können ihn eingeben. | Der Ausweichbetrieb ist nicht startbereit. Bisheriger API-Verbrauch: 0,0033 USD. | Isolationszelle geprüft (Bericht 19:00, Abschnitt 8). | **offen** | `centric-api-schluessel` in einem eigenen Terminal ausführen, dann „Schlüssel hinterlegt“ melden. |
| D6 – Workspace-Ausgabenlimit | seit 04.12. 17:35 | Der Schlüssel ist in der Zelle lesbar, das Netz ist offen (Restrisiko). | Ein fehlerhafter Auftrag könnte den Schlüssel nach außen geben. | Budgetgrenzen je Auftrag; gesamt 190 USD. | **offen** | In der Anthropic-Console für den Workspace CENTRIC-Development ein Limit unter 200 USD setzen. |
| D7 – Absturz am Telefon im **laufenden Stand** | festgestellt 05.12. ca. 04:50 | In „Mein Plan“ als Liste stürzen die Filter „Nur frei“ und „Wochenende“ an jedem freien Tag ohne Abwesenheit ab (`mobil.jsx:352/354`, `abwArt(null)`). Lokal belegt in ALT `5a1dca7b` für alle drei Sichten. | Es erscheint die Fehlerseite mit „Neu laden“. **Kein Datenverlust.** Voreingestellt sind „Woche“ und „Alle“, also nur betroffen, wer diese Filter wählt. Wie oft das live vorkam, ist ohne Zugriff nicht feststellbar. | Im Repository behoben (W162; Opus: ja nach Korrektur, Korrektur erledigt). Eine Wache prüft alle Reiter, Ansichten und Filter am Telefon (W166). Kein weiterer Absturz dieses Musters gefunden. Die Behebung kommt mit E-8 (§13.8). | im Repo **erledigt**, live offen | Keine. Nicht als Sofortmeldung eingestuft, weil kein Datenverlust und kein Sicherheitsbezug besteht. Hinweis: Ein vorgezogenes Einzel-Deploy ist **nicht** empfohlen, weil es an E-8 hängt. |

Sofortmeldungen über Nacht: **keine.** Es gab keinen dringenden Sicherheitsvorfall und keine Produktionsstörung, die eine sofortige Meldung erfordert hätte. D7 ist ein Bestandsfehler, kein neuer Vorfall. Eine fehlende Antwort gilt niemals als Zustimmung.

---

## 2. Kennzahlen (`node werkzeug/kennzahlen.mjs`, erzeugt 05:48 UTC)

**Formeln:**
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft (ja = 1, teilweise = 0,5, nein = 0).
- Design je Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme.
- Gesamt = (Summe Funktionswerte + Summe Ansichtswerte) / (127 + 47).

| Kennzahl | 19:00 | 07:00 | Rechnung |
|---|---|---|---|
| Gesamt | 84,2 % | **84,3 %** | 146,73 / 174 |
| Funktion | 81,8 % | **82,0 %** | 104,1 / 127 |
| Design | 90,7 % | **90,7 %** | 47/47 umgesetzt; Abnahme: 12 deckungsgleich · 35 geringe Abweichung · 0 Abweichung |

- **entwickelt:** ja 119 · teilweise 8 · nein 0 (19:00: 118 · 9 · 0). Der Zuwachs kommt aus F9 und P6 (4), Bewertung nach dem W66-Verfahren mit Beleg.
- **live und live geprüft:** unverändert, live 92 · 25 · 10, live geprüft 71 · 15 · 41 (D1).
- **Blocker nach Art:** extern bzw. Betreiber 24 · entschieden, in Umsetzung 34 · intern 8 (19:00: 23 · 34 · 9).
  - Ein interner Blocker wurde zu „extern bzw. Betreiber“, weil er an einer Ihrer Entscheidungen hängt.
  - **Umklassifizierte Blocker zählen nicht als erledigt.** Die Zahl der gelösten Punkte ist dadurch nicht gestiegen.
- **Design:** Die drei restlichen Designpunkte (24, 35, 15) sind umgesetzt. Die Abnahmestufe wurde jeweils **nicht** gehoben, weil der Bildabgleich das nicht trägt:

| Punkt | Abweichung vorher → nachher | Grund, warum die Stufe bleibt |
|---|---|---|
| 24 | 5,4 % → 4,9 % | inhaltliche Restabweichung |
| 35 | 17,7 % → 17,6 % | Korrelation schlechter |
| 15 | 8,1 % → 6,8 % | Wochentagsspalten gibt es im Produkt nicht |

**Erwartung:** Der Gesamtwert bleibt ohne E-8 praktisch stehen. „entwickelt“ ist mit 119 von 127 ausgeschöpft; der Rest liegt in live und live geprüft.

---

## 3. Zeit und Leerlauf (19:00–06:50)

- **Aktive Entwicklungszeit:** durchgehend über die ganze Nacht, zwei Worker (W46, W48) plus Koordinator, ohne Ruhephasen. Die Stundenwerte des Verbrauchs zeigen für 18–04 UTC ununterbrochene Arbeit.
- **Leerlauf:**
  - **Worker 46** ab ca. 03:25 nach W153 (axe Löschlauf). Ich habe ihn bewusst nicht neu beauftragt, aus zwei Gründen: Opus-Reviews liefen parallel (Grenze von zwei Agenten), und Worker 48 deckte die verbleibende kleinteilige Arbeit ab. Das sind gut 3 Stunden Leerlauf eines Workers, Ursache Koordinationsentscheidung.
  - **Worker 48:** kurze Wartezeiten bei Volllaufen, ca. 05:05–05:30 bewusst pausiert, um sechs gemergte Zweige erst durch den Volllauf zu bringen. Ab ca. 05:55 ohne Auftrag bis zum Bericht.
- **Volllaufe:** 11 Volllaufe à ca. 20–30 Min.; währenddessen keine Zusammenführung.

---

## 4. Abgeschlossene Aufträge (19:00–06:50)

**Gesamt:** 135 Commits ohne Merges auf dem Arbeitszweig, Aufträge W81–W168, alle integriert und gepusht, außer den unten ausdrücklich genannten.

### 4.1 Umsetzung Ihrer Entscheidungen F12–F19 (Stand)

| Nr. | Entscheidung | Stand |
|---|---|---|
| F12 | 30-Tage-Regel bestätigt; kontrollierten Ausnahmeweg prüfen; bis dahin Klärungsfall | **Konzept noch nicht vorgelegt.** Der Klärungsfall gilt unverändert (F4). Das ist ein Versäumnis der Nacht; es kommt als Nächstes. |
| F13 | Leitung bzw. Planung erfassen und beantragen eigene Zeit, genehmigen sie nicht selbst | **umgesetzt und belegt** (W92: Nachweistests einschließlich Restore-Umgehung rot; W94: Rücksicherung dreht keine Ist-Zeiten zurück). Opus: ja. |
| F14a–e | Deploy-Vorbereitung | **im Repository vorbereitet** (W88): Doku Digest ausgesetzt bzw. Protokollvorlage, verdeckter Eingabeweg für den Verwalterschlüssel, Sicherungszwecke, Klartextkopie unter Schutzbedingungen, Override-Korrektur mit Prüfschritt der aufgelösten Konfiguration. Wirksam erst mit E-8. |
| F15 | Betriebsfolge bei Rücksicherung schützen | **umgesetzt, dunkel** (W87). Opus: ja. |
| F16 | Kalender-Altlinks 90 Tage nach Sperrung bereinigen | **umgesetzt, dunkel** (W87, W89, Nacharbeit nach Opus). Rücksicherung macht gesperrte Links nicht wieder gültig. |
| F17 | Überschreibender Weg entfällt nach Freigabe | **wartet auf fachliche und Datenschutzfreigabe** des Nachtragswegs (F9, W81/W86, dunkel). |
| F18 | keine personenbezogene Protokollierung der BR-Lesezugriffe | **Ist-Stand noch nicht schriftlich geprüft.** Gebaut wurde nichts, das solche Zeilen schreibt. Die Prüfung kommt als Nächstes. |
| F19 | p15 nicht in der Gruppe docker | **eingehalten.** Ersatzprüfung ohne Docker; die Bildprüfung läuft auf dem VPS mit E-8. |

Außerdem umgesetzt: F2 Tarifwechsel mit Zustimmung (W85, dunkel), F5 und F8 geprüft (W84, Abnahmeunterlage), P6 (4) Fassungen (W83).

### 4.2 Last, Stempeln, Abschluss (nur lokal gemessen auf WSL2, nicht produktionsgleich)

| Auftrag | Ergebnis | Status |
|---|---|---|
| W118–W126 Bremse | Das Gleitfenster ist exakt. Code-Raten ist dokumentiert: 17 je Sperre, Codes ≈ 56 Bit. **Lücke geschlossen:** Eine einzelne Quelle konnte über den Dienstdeckel die Code-Anmeldung für alle sperren; jetzt gilt eine Mindestsperre von 300 s je Quelle. | gepusht, Opus ja |
| W128/W131/W139/W142 Häppchen | Teil-PUT bei 400×36: Blockade anderer Betriebe 2319 → 219 ms; Abschluss 4012 → 196 ms. Ohne Schalter wirksam. | gepusht, Opus ja |
| W136 Stempelpfad (Schalter `CENTRIC_STEMPEL_SEGMENTWEISE`, **aus**) | Bei 50 parallelen Stempeln: Erfolg 18 % bzw. 6 % → 100 %. | gepusht, dunkel |
| W144 Strom-GET (Schalter `CENTRIC_BESTAND_STROM`, **aus**) | Blockade 532 → 82 ms; der GET selbst dauert 3,7 → 6,3 s. | gepusht, dunkel |
| W150 Scherben parallel | B max **steigt** unter Last (≈ 1,2–1,3 → 1,6–1,8 s). | **nicht übernommen**, Zweig geparkt |
| W152 Abschluss unter Stempellast | Im laufenden Stand bekam der Abschluss in 4 von 12 Läufen 503. Bei 503 wird nichts geschrieben, eine Wiederholung ist sicher. Jetzt gibt es eine ehrliche Meldung „nicht abgeschlossen, nichts geändert“. Mit dem Stempel-Schalter: 0 von 12. | gepusht, Opus ja |

### 4.3 Löschlauf, Oberfläche, Telefon

| Auftrag | Ergebnis | Status |
|---|---|---|
| W149/W151/W153 Löschlauf-Vorschau | Bisher kündigte die Vorschau Löschungen an, die die Ausführung mit 403 abwies (Ortsangaben an Stempeln, abgeschlossener Monat). Jetzt sagt sie ehrlich „Nicht ausführbar … es wird nichts gelöscht“ und nennt den Grund, ohne Bestätigungsknopf. Die Ausführung ist unverändert. axe ist sauber. | gepusht, Opus ja |
| W155–W157 Design 24, 35, 15 | nur vorhandene Bausteine; Weggelassenes ist benannt | gepusht |
| W158–W161 Oberflächenvergleich | Das Skript war seit 09.11. defekt; es ist repariert und strenger. Voller Lauf: 0 unerklärte Abweichungen. Die Basis wurde **nicht** erneuert. Behoben wurde B2: Die Telefonwoche bzw. der Monat zeigte Entwurfstage als „frei“. | gepusht, Opus ja |
| W162/W164/W166/W168 Telefon | Absturz „Nur frei“ bzw. „Wochenende“ behoben (D7); ehrliche Texte („nicht beschäftigt“, „noch nicht veröffentlicht“); Wache für alle Filter | gepusht, Opus ja |
| W167 Dienstart löschen | Der Server schützt alle Bezüge ab heute; die Lücke bei vergangenen Abweichungen ist festgehalten (Frage F27) | gepusht (nur Test) |

### 4.4 E-8 vorbereitet (ohne Ausführung)

Das Ablaufblatt `docs/acc45/ABLAUF-E8-DEPLOY.md` hat jetzt §13.5 bis §13.8, mit 6 und mehr neuen Zeilen.
- **Neue Schalter (müssen fehlen):** `CENTRIC_STEMPEL_SEGMENTWEISE` und `CENTRIC_BESTAND_STROM`.
- **Ohne Schalter wirksame Änderungen:** Häppchen, Meldungen, Löschlauf-Vorschau, Telefon-Fixes, Design.

Für jede Zeile gibt es eine Live-Probe im Prüfbetrieb W113 und eine Rückweg-Zeile.
- Die Stempel-Lastprobe läuft **nicht** live; sie ist nur lokal belegt.
- `w113-auslieferung.test.js` prüft das Blatt.

### 4.5 Werkzeug-Roadmap

Ihre Werkzeug-Roadmap ist dokumentiert, einschließlich der Korrektur zur strikten Projekttrennung.
- **Dokument:** `docs/acc45/WERKZEUG-ROADMAP.md`.
- **Phasen:** 1 bis 5. Shotloom und Kordant sind entfernt.
- **Ausschlussregel:** steht in `CLAUDE.md`, im Werkzeugkatalog und in der Anleitung zum Sitzungsstart.

Installiert wurde nichts.

---

## 5. Opus-Reviews (19:00–06:50)

| Gegenstand | Befunde ≥ mittel | Ergebnis |
|---|---|---|
| Bremse, Deckel-Herkunft (W123–W126) | Zahlen in der Doku falsch (korrigiert); Deckel-Lücke (behoben) | ja nach Korrektur |
| W142 Häppchen bzw. Stempel-Rückfall, W148 Mutanten, W149 Löschlauf | 1 × mittel: Eine beschädigte Scherbe hält `/gesund` dauerhaft auf Warnung und verdeckt gleichrangige neue Warnungen bis zur 6-h-Erinnerung. Ins Runbook §8 aufgenommen. | ja |
| W152 Abschluss-503, W153 Oberfläche bzw. Testumgebung | keine | ja |
| W158/W160 Vergleich, B2 | keine; Doku „0 durch Aufbau“ war geschönt (präzisiert) | ja |
| W161/W162 Telefon | 1 × mittel: Der Filter blendete Entwurfstage **mit Urlaub** aus (korrigiert, Test) | ja nach Korrektur |
| W162-Korrektur, W164 | keine | ja |

Geänderte alte Tests wurden einzeln bewertet und an das neue Verhalten angepasst; nichts wurde entschärft. Es gibt einen bewusst als erwarteten Fehlschlag markierten Test (B1, F26).

---

## 6. Testzahlen (bestanden · fehlgeschlagen · übersprungen)

Volllaufe auf dem Hauptstand: Typen 0 Fehler, eslint ohne Fehler, Kennzahlen bzw. Doku in Ordnung, Inventur-Konsole und `v4-inventar --streng` in Ordnung.

| Lauf (Ortszeit) | Stand | Ergebnis |
|---|---|---|
| ca. 02:30 | Häppchen, Bremse | 20 814 · 0 · 19 (856 Dateien) → gepusht |
| ca. 03:00 | Zwischenstand | 20 755 · **1** · 19. **Ursache geklärt:** `verdrahtung`; der W135-Test war unverdrahtet, die Merge-Reihenfolge falsch. Behoben durch W138. |
| ca. 03:30 | + W149 | 20 880 · 0 · 19 (859) → gepusht |
| ca. 04:00 | + W142/W148/W151 | 20 911 · 0 · 19 (861) → gepusht |
| ca. 04:45 | + W152–W154 | 20 924 · 0 · 19 (863) → gepusht |
| ca. 05:00 | + Design W155–W157 | 20 932 · **2** · 19. **Ursache geklärt:** `prozess-wachen`; die neuen Designtests hatten eine freie Uhr bzw. ein Kurzliteral. Behoben in `4bbf2b50`, ohne Ausnahmekommentar. |
| ca. 05:30 | Korrektur | 20 934 · 0 · 19 (866) → gepusht |
| ca. 05:55 | + W158–W161 | 20 950 · 0 · 19 + 1 erwarteter Fehlschlag (871) → gepusht |
| ca. 06:10 | + W162–W167 | 20 981 · 0 · 19 + 1 erwartet (875) → gepusht |
| ca. 06:40 | + W168 | **20 985 · 0 · 19 + 1 erwartet** (875 Dateien) → gepusht `ab031dbf` |

Der erwartete Fehlschlag ist der Befund B1 (Frage F26), offen markiert mit `it.fails`; das ist kein grün gefärbter Fehler.

**Gelegentliche Lastfehler, geklärt:**
- `w144-get-strom` (Zeitgeber): einmal unter Parallellast gerissen. Mit virtueller Uhr deterministisch gemacht (W149), 10/10 unter Last.
- `be2-a1-zweiter-faktor` und `w80-f6-kalender-umstellung`: einmal in einem gefilterten Sammellauf gerissen. Einzeln mit und ohne Doku-Änderung 27 · 0 · 0.

---

## 7. Token seit 04.12. 18:00 UTC (`scratchpad/tokens.py`)

| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet 5.5 | 4 539 | 3,10 M | 1 092,6 M | 15,42 M |
| Opus 5.5 | 498 | 0,32 M | 63,8 M | 3,18 M |
| Summe | 5 037 | 3,42 M | 1 156,5 M | 18,60 M |

**Vorgabe „ca. 10 % weniger Verbrauch“:** Je Stunde liegt der Verbrauch deutlich unter dem 19:00-Zeitraum (15:00–18:50, 3,8 h):

| Größe | 19:00-Zeitraum | Nacht (11,8 h) | Änderung |
|---|---|---|---|
| Output je Stunde | 0,38 M | 0,29 M | **−24 %** |
| Cache-Lesen je Stunde | 117 M | 98 M | **−16 %** |

Der Opus-Anteil an der Ausgabe liegt bei 9 %.

**Verhältnis zu Ergebnissen:**
- 135 Commits und rund 80 Aufträge (W81–W168).
- Ihre Entscheidungen F13–F16 und F19 sowie F2 umgesetzt bzw. vorbereitet; F12 und F18 noch offen (Abschnitt 4.1).
- 1 Bestandsfehler mit Wirkung auf Nutzer gefunden und behoben (D7).
- 2 mittlere Opus-Befunde vor der Integration behoben.

**Kontingentsteuerung:** Die Statuszeile ist nicht aktiv (Ihre Freigabe steht aus), deshalb gibt es keine Messwerte zum Wochenkorridor. Die Console-Werte sind nicht eingetragen. API: 0,0033 USD, unverändert; die Gesamtgrenze von 190 USD und die Reserve von 10 USD sind unberührt.

---

## 8. Prognosen

- **Ohne E-8:** Der Gesamtwert bleibt bei 84–85 %. Weitere Arbeit verbessert Qualität und Sicherheit, aber kaum noch die Kennzahl.
- **Nach E-8 und gebündeltem Deploy:** Das Ablaufblatt braucht mit Prüfungen ca. 2–3 Stunden. Erwartet wird ein Sprung um 8–12 Prozentpunkte durch die Live-Prüfliste und die Modulprüfung.
- **Große Betriebe (≥ 150 × 36):** ohne Variante C bzw. den Stempel-Schalter nicht freigabereif (Abschnitt 4.2). Variante C kostet 7–10 PT nach Ihrer Entscheidung zu den Fragen 1b und 2b.
- **Nächste Schritte bis 11:00:**
  - F12-Konzept (Ausnahmeweg);
  - Ist-Prüfung zu F18;
  - danach nach Ihren Antworten (Abschnitt 9).

---

## 9. Betreiberfragen (gebündelt, neu bzw. offen)

| # | Frage | Hintergrund | Vorschlag |
|---|---|---|---|
| F20 | `CENTRIC_STEMPEL_SEGMENTWEISE` mit E-8 einschalten? | Mit dem Schalter kein Abschluss-503, alle Stempel erfolgreich. Ohne ihn scheitern unter Last 82–95 % der Stempel. Dunkel gebaut, Opus geprüft. | ja, nach der Live-Probe in einem Prüfbetrieb |
| F21 | `CENTRIC_BESTAND_STROM` einschalten? | Weniger Blockade für andere (532 → 82 ms), aber der eigene GET wird langsamer (3,7 → 6,3 s). | vorerst nein |
| F22 | Variante C, Fragen 1b und 2b (`docs/acc45/VARIANTE-C-ENTWURF.md`) | 7–10 PT; Voraussetzung für große Betriebe | 1b und 2b |
| F23 | **Frage 2a – Löschpflicht gegen Unveränderlichkeit:** Ortsangaben an Stempeln jenseits der Gründe-Frist sowie die Anonymisierung ausgeschiedener Personen in abgeschlossenen, exportierten Monaten **sperren den gesamten Löschlauf der Leitung** (403). Dadurch wird auch die Löschpflicht für den übrigen Plan nicht erfüllt. | Die Vorschau sagt das jetzt ehrlich; gelöst ist es damit nicht. `CENTRIC_DATENSCHUTZLAUF` steht auf `vorschau`, also entfernt heute niemand die Ortsangaben. | (a) Ortsangaben nach Fristablauf entfernen dürfen, mit Nachweis; Anonymisierung als zulässige Änderung im abgeschlossenen Monat, mit Prüfwert. Rechtlich prüfen lassen. |
| F24 | `/gesund`-Dauerwarnung bei beschädigter Scherbe: so lassen? | Kein Ausfall; verdeckt aber neue gleichrangige Warnungen bis zur 6-h-Erinnerung. Runbook §8 beschreibt das Beiseitelegen. | so lassen; Runbook genügt |
| F25 | Freigabe für große Betriebe | ab 150 × 36 erst mit F20 bzw. F22 | erst nach F20 |
| F26 | **B1:** Betriebsrat mit Code ohne Personenbindung sieht einen **leeren** Personaleinsatz | Die Einheit wird über die Person gewählt. Als erwarteter Fehlschlag festgehalten. | Einheit dann aus dem Code bzw. Betrieb ableiten; bauen |
| F27 | Dienstart, die nur noch in **vergangenen** Abweichungen steht: Darf der Server sie löschen? | Die Oberfläche verbietet es, der Server erlaubt es (200). Danach zeigt der alte Eintrag eine unbekannte Dienstart, am Telefon „frei“. | Server wie Oberfläche: ablehnen (409 mit Liste) |
| F28 | Basis des Oberflächenvergleichs erneuern? | Lauf ohne unerklärte Abweichung; Vorschlag liegt lokal, nicht gepusht. | ja, nach Ihrer Durchsicht von `docs/acc45/VERGLEICH-2026-12-05.md` |
| F29 | Statuszeile für die Kontingentmessung freigeben; Console-Werte eintragen | ohne beides keine belastbare Wochensteuerung | freigeben |
| – | weiter offen: F5, F8 (a+c oder b), F12-Ausnahmeweg (Konzept folgt), S4-Status bzw. Umklassifizierung R8/R9/R12/S1 als extern, Parallelität (bleibt bei 2), Untertitel-Konflikt der Designreferenz | siehe vorherige Berichte | – |

---

Nächster Bericht: 11:00 Uhr.
