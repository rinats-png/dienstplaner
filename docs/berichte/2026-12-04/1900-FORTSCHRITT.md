# CENTRIC – Fortschrittsbericht 04.12.2026, 19:00 Uhr (Europe/Berlin)

Berichtszeitraum: 15:00–18:50 Uhr. Produktion unverändert: `centric-dp:5a1dca7b`, gesund, seit 08:23 UTC; Rückweg `.vor-20261204T082246Z`.
Alle Entwicklungen dieses Zeitraums sind **dunkel** (Schalter aus) oder nur im Repository; nichts davon ist ausgeliefert.
Grundlage der Arbeit seit ca. 17:15: Ihre Entscheidungen zum 15:00-Bericht (`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md`).

---

## 1. Dringende Meldungen und offene Betreiberhandlungen (Pflichtabschnitt)

| # | Zeitpunkt | Ursache | Auswirkung | Maßnahmen | Status | Nötige Betreiberhandlung |
|---|---|---|---|---|---|---|
| D1 – **E-8** Zugangserneuerung | offen seit 04.12. vormittags | Die vier Kontrollzeilen aus Ihrem Termius-Lauf fehlen. | Kein Entfernen von `CENTRIC_ADMIN`, kein gebündeltes Deploy, keine Modulprüfung gegen die Produktion, keine Live-Prüfung; „live“/„live geprüft“ bleiben eingefroren. | **Neu:** ein einziges Ablaufblatt `docs/acc45/ABLAUF-E8-DEPLOY.md` (9 Schritte; je Schritt wer, Befehl/Verweis, Erwartung, Abbruch, Rückweg). **Achtung neue Prüfsumme der Inventur-Konsole:** `778b823b…` (statt `b4660f85…`), Werte in `docs/acc45/INVENTUR-KONSOLE.md`. | **offen** | Lauf nach Blatt; vier Kontrollzeilen (ohne Geheimnisse) melden. |
| D3 – API-Schlüssel nicht hinterlegt | seit vormittags | Nur Sie können den Schlüssel eingeben. | Ausweichbetrieb nicht startbereit. | **Neu:** geprüfte Isolationszelle (Abschnitt 8). Minimaltest bleibt bis zu Ihrer Bestätigung gesperrt. | **offen** | `centric-api-schluessel` in eigenem Terminal; „Schlüssel hinterlegt“ melden. Freigabe des Tests liegt mit F11 vor. |
| D5 – Opus-Befund **High** in der API-Zelle | 17:35 | `.git` des API-Klons war in der Zelle beschreibbar; Hooks/Git-Einstellungen hätten später **außerhalb** der Zelle mit vollen Rechten laufen können. | Keine (es lief nie ein API-Auftrag, kein Schlüssel vorhanden). | `.git` nur lesend eingehängt, Gegenprobe bestanden; Host-Git nur ohne Hooks; Ergebnisse nur als Diff. | **erledigt** (zur Kenntnis) | keine |
| D6 – Empfehlung Workspace-Limit | 17:35 | Der eigene API-Schlüssel ist in der Zelle lesbar und das Netz offen (Restrisiko, Nr. 12 erlaubt den eigenen Zugang). | Ein fehlerhafter Auftrag könnte den Schlüssel nach außen geben. | Budgetgrenzen je Auftrag und 190 USD gesamt. | **offen** | In der Anthropic-Console für den Workspace CENTRIC-Development ein Ausgabenlimit < 200 USD setzen. |

D2 (Geheimnis-Scan) und D4 (CI rot) aus dem 15:00-Bericht sind erledigt. Eine fehlende Antwort gilt niemals als Zustimmung.

---

## 2. Kennzahlen (`node werkzeug/kennzahlen.mjs`, neu berechnet auf `7d72e260`)

Formel: Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft (ja = 1, teilweise = 0,5, nein = 0); Design je Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme;
Gesamt = (Summe Funktionswerte + Summe Ansichtswerte) / (127 + 47).

| Kennzahl | 15:00 | 19:00 | Rechnung |
|---|---|---|---|
| Gesamt | 83,5 % | **84,2 %** | 146,53 / 174 |
| Funktion | 81,2 % | **81,8 %** | 103,9 / 127 |
| Design | 89,6 % | **90,7 %** | 47/47 umgesetzt; Abnahme 12 deckungsgleich · 35 geringe Abweichung · 0 Abweichung |

- entwickelt: ja 118 · teilweise 9 · nein 0 (15:00: 114 · 13 · 0) – Zuwachs aus W67/W71 (vor 15:00 begonnen, jetzt integriert).
- live 92 · 25 · 10 und live geprüft 71 · 15 · 41: **unverändert** (D1).
- Design: Die zwei Abweichungen wurden durch W70 (Designabnahme) auf „gering“ gebracht.
- Blocker nach Art: extern/Betreiber 23 · entschieden, in Umsetzung 34 · intern 9 (unverändert).
- **Nr. 15 beachtet:** Umklassifizierte Blocker zählen nicht als erledigt. Die heute nach Ihren Entscheidungen gebauten Punkte (F1, F4, F6, F7, Rücksicherung) sind in `funktionen.json` **noch nicht** höher bewertet; das geschieht erst mit Beleg (W66-Verfahren) und frühestens nach E-8 für live/live geprüft.

---

## 3. Zeit und Leerlauf

- Aktive Entwicklungszeit 15:00–18:50: durchgehend, zwei Worker plus Koordinator.
- Leerlauf: Worker 48 wartete etwa 25 Min. und Worker 46 etwa 10 Min., weil während der Opus-Reviews die Grenze von zwei Agenten galt (Nr. 7); ich habe Reviews gebündelt (F1 + Rücksicherung + API-Zelle in einem Durchgang).
- Vier Volllaufe à ca. 25 Min.; währenddessen keine Zusammenführung.

---

## 4. Abgeschlossene Aufträge (15:00–18:50)

### 4.1 Nach Ihren Entscheidungen von 17:15 (alle dunkel bzw. nur Code)
| Nr. | Ergebnis | Opus | Status |
|---|---|---|---|
| F1 Monatsabschluss | Abschluss über Platzhalter, Code ohne Merkmal oder Sitzung ohne Person → 403 `ABSCHLUSS_PERSON_FEHLT`, auf allen drei Abschlusswegen; andere Speicherwege setzen keinen Abschluss. Bestehende Abschlüsse unverändert. | ja | gepusht |
| F4 Eigene Stempelkorrekturen | Selbstgenehmigung gesperrt (403 `SELBSTKORREKTUR`) für eigene Person, Zweitidentität, andere Rolle, Zugang ohne Person – direkte Korrektur, Genehmigung, Speichern, Teilweg, Stapel. Antrag bleibt erlaubt. **Entscheidend ist nur, wessen Person und eigener Zugang mit Faktor ≥ 30 Tage alt sind** (Opus-Befund: neu angelegte Zweitidentität). Ein-Personen-Betrieb: Antrag „offen – Klärung“, Originalwert zählt, Prüffall im Monatsabschluss; Genehmigung nur durch Sie (frischer Code, Grund, einmalig, sichtbar). Gilt auch für die Selbstauskunft. | ja (zwei Runden) | gepusht |
| F4-Rest | Rollenwechsel zu Leitung/Planung startet die 30-Tage-Frist neu (auch Lohnfreigabe); Browserprobe abnahme-b prüft die Korrektur jetzt wirklich. | folgt | Zweig `w82/f4-rest` |
| F6 Kalender-Feeds | Stichtag je Betrieb (nie vor 01.02.2027), Hinweis mit Datum und drei Schritten, „Neuen Link erzeugen“ sperrt den alten sofort; ab Stichtag antworten Altlinks wie unbekannte Links; nichts gelöscht, nichts rückwirkend. Warnung bei Tippfehlern im Schalter, Bremse. | ja | gepusht (Nacharbeit lokal integriert) |
| F7 Ampel | „Bedarf nicht festgelegt“ grau, Status „offen“; Unterscheidung ausreichend · Unterbesetzung · ohne Grundlage; zählt nirgends als erfüllt (Kennzahlen, Export, Wochenraster, Dashboard, Intelligence, Startkachel „gedeckt · 3 Tage ohne Bedarf“). | ja (mit F6) | gepusht |
| F9 Berichtigung | Plan freigegeben, Bau läuft (Abschnitt 4.3). | folgt | in Arbeit |
| 12 API-Isolation | bubblewrap-Zelle, geprüft (Abschnitt 8). | ja nach Korrektur (erledigt) | eingerichtet |
| 13 Werkzeuge | Bestand korrigiert (Abschnitt 11). | – | erledigt |

### 4.2 Weitere Aufträge
| Auftrag | Ergebnis | Status |
|---|---|---|
| W71 Planwirkung im Planer | Planer-Thread rechnet Vorschläge mit dem wirksamen Zustand je Betrieb (bisher immer „aus“); Nachweis mit Name/Rolle verlässt den Hauptprozess nicht mehr. Opus: ja. | gepusht |
| P6 (7) Lage-Art Teilrollen | Teilrollen sehen nur Kennzeichen, nie Modell, Zuordnung oder Grund. Opus: ja. | gepusht |
| P6 (5) Rücksicherung | Festgeschriebener Wirkungsbeginn und Nachweis bleiben immer erhalten; nicht sicher zusammensetzbar → nichts zurückgespielt. Ausnahmeweg Datenrettung nur Verwalter mit zweitem Faktor, 1 h, einmalig, vor dem Schreiben verbraucht. Opus: ja. | gepusht |
| W74/W75 Bereiche | Selbststart-Oberfläche, Probealarm-Werkzeug (sendet nur mit `--senden`), Kleingruppe K nur ganze Zahl 5–1000. Branchenmodule sowie Prüfung und Planer intern ausgeschöpft; Rest in der Live-Prüfliste. | gepusht |
| W76 Bildprobe | Ersatzprobe ohne Docker (p15 nicht in der Gruppe docker; nicht umgangen), Node 22: Rundgang 51 · 0 · 0, Modulprüfung 106 · 0 · 2, Datenverträglichkeit 125 · 0 · 0. Offen nur read-only-Wurzel, cap_drop, Alpine. | gepusht |
| W77 Ablaufblatt E-8/Deploy | Ein Blatt statt verstreuter Schritte; Kontrollskript-Wechsel **nach** dem Deploy (braucht Funktionen, die im laufenden Stand fehlen). Widersprüche benannt (Abschnitt 9, F14). | Zweig `w77/ablauf-e8` |

### 4.3 In Arbeit
- Worker 46: F9 Berichtigung bei ausgeschaltetem Modul (Nachtrag statt Überschreiben, Original byte-gleich, wirkt in Anzeige/Export/Auskunft, nur Leitung mit zweitem Faktor, eigener Schalter).
- Worker 48: P6 (4) versionierte Schichtmodell-Fassungen. Opus-freier Vorabbefund: Der laufende Stand `5a1dca7b` würde ein neues Feld am Modell abweisen bzw. verlieren; daher Speicherung auf Betriebsebene, **erst nach Testbeleg**, dass ALT es unverändert lässt.

---

## 5. Opus-Reviews (15:00–18:50)
| Gegenstand | Befunde | Ergebnis |
|---|---|---|
| Planwirkung im Planer, P6 (7) | keine ≥ mittel; Nachweis-Minimierung empfohlen (umgesetzt) | ja |
| F1, P6 (5), API-Zelle (gebündelt) | F1/P6 (5): keine ≥ mittel; **Zelle: High** (`.git` beschreibbar, behoben), Medium Schlüssel lesbar (Restrisiko, D6) | ja / ja / ja nach Korrektur |
| F6 + F7-Rest | 2 × niedrig (Warnung, Bremse; umgesetzt) | ja |
| F4 Runde 1 | 2 × Medium (neue Zweitidentität; Selbstauskunft ohne Klärungsweg) | ja nach Korrektur |
| F4 Runde 2 | behoben; Low Rollenwechsel (umgesetzt in `w82`) | ja |

Alle geänderten alten Tests wurden einzeln bewertet: an die neue Vorgabe angepasst, nichts entschärft.

---

## 6. Testzahlen (bestanden · fehlgeschlagen · übersprungen)

Volllaufe auf dem Hauptstand (Typen 0 Fehler, eslint ohne Fehler, Kennzahlen/Doku in Ordnung):
| Lauf | Stand | Ergebnis |
|---|---|---|
| 16:47 | W71-Raumbindung, Kalender-Fix, W73 | 20 266 · 0 · 9 (809 Dateien) → gepusht |
| 17:15 | + W71 komplett, W74, W75, W76 | 20 316 · 0 · 9 (814) → gepusht |
| 17:40 | + F1, F7, P6 (5) | 20 351 · 0 · 9 (817) → gepusht |
| 18:10 | + F6, F7-Rest | 20 363 · **3** · 9 (819) – **Ursache geklärt:** Inventur-Konsole nach den neuen Kalenderschaltern nicht neu erzeugt; neu erzeugt (Prüfsumme `778b823b…`), Datei danach 120 · 0 · 0 |
| 18:30 | + F4, Inventur neu | **20 391 · 0 · 9** (820) → gepusht (`7d72e260`) |

Worker-Läufe (Ausschnitte): einzige Fehlschläge dort jeweils `release-pruefung` „Repository-Stand“ – Ursache bekannt (Symlink von `node_modules` in Worker-Arbeitsordnern), auf dem Hauptstand grün. Kein ungeklärter Fehlschlag.

---

## 7. Token seit 15:00 (14:00 UTC, `scratchpad/tokens.py`)

| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet 5.5 | 1 745 | 1,31 M | 414,9 M | 8,52 M |
| Opus 5.5 | 255 | 0,14 M | 33,1 M | 1,54 M |
| Summe | 2 000 | 1,45 M | 447,9 M | 10,05 M |

Verhältnis zu Ergebnissen: 55 Commits auf dem Arbeitszweig; fünf Betreiberpunkte umgesetzt (F1, F4, F6, F7, Nr. 12) plus vier Folgearbeiten; sechs Opus-Reviews mit 1 High und 3 Medium, alle vor der Integration behoben. Der Opus-Anteil (10 % der Ausgabe) hat die zwei sicherheitsrelevantesten Fehler des Tages verhindert.

---

## 8. API-Überbrückungsbetrieb (Nr. 11, 12)

- **Isolation:** Jeder Aufruf läuft in einer bubblewrap-Zelle (Erlaubnisliste, kein `sudo`). Sichtbar: Systemprogramme, Node 22, Claude-CLI (lesend), eigenständiger Projektklon (Arbeitsdateien schreibbar, `.git` nur lesend), `node_modules` (lesend), eigener Schlüssel (lesend). HOME, `/tmp`, `/run` leer.
- **Gegenproben bestanden:** kein `~/.ssh`, kein SSH-Agent, keine gh-Anmeldung, keine Zugangsdaten dieser Sitzung, keine `.gitconfig`, kein Docker, kein Hauptrepo (`.env`, `data/`), keine anderen Projekte, kein Windows-Laufwerk; SSH-Anmeldung am VPS und `git push` scheitern; fremde Prozesse unsichtbar; Schreiben außerhalb des Klons verweigert.
- **Restrisiken:** offenes Netz (Filter bräuchte Root), eigener Schlüssel lesbar (D6), gleiche Benutzerkennung (Namensräume statt zweitem Benutzer).
- **Minimaltest (F11):** freigegeben nach Ihrer Bestätigung der Hinterlegung. Kostenschätzung: zwei Aufrufe ohne Werkzeuge, je eine Zeile Antwort; konservativ < 0,10 USD zusammen; harte Grenze 0,30 USD je Aufruf, 0,60 USD gesamt. Keine weiteren Aufrufe, keine Aktivierung.
- Doku: `docs/acc45/API-UEBERBRUECKUNG-ISOLATION.md`.

---

## 9. Betreiberfragen (gebündelt, neu bzw. offen)

| # | Frage | Hintergrund | Vorschlag |
|---|---|---|---|
| F12 | 30-Tage-Regel für **entscheidende** Personen bei Korrekturen (Person und eigener Zugang mit Faktor ≥ 30 Tage, Neubeginn bei Rollenwechsel/Nummernänderung) bestätigen? | Gebaut, strenger als bisher; verhindert Selbstgenehmigung über neu angelegte Zweitidentitäten. Folge: In den ersten 30 Tagen gehen Korrekturen von Leitung/Planung an Sie. | bestätigen |
| F13 | Leitung kann **ungestempelte eigene Zeit** nicht mehr selbst speichern (nur über Antrag/Selbstauskunft). | Folge aus F4. | bestätigen |
| F14 | Ablaufblatt E-8/Deploy, offene Widersprüche: (a) Bau auf dem VPS gegen ältere Regel „nur per Digest“; (b) Modulprüfung braucht den neuen Verwalterschlüssel als Shell-Variable; wer führt sie aus, gibt es ein Staging; (c) darf eine Sicherung mehrere Zwecke abdecken; (d) verschlüsselter Rückweg erst nach Deploy möglich, davor nur Klartextkopie `.vor-…`; (e) `deploy/freigabe-lib.sh` lädt `compose.override.yml` nicht. | W77 | (a) Bau auf dem VPS wie bisher, Image-ID + Digest im Protokoll; (b) Koordinator, kein Staging; (c) ja, wenn Zweck dokumentiert; (d) hinnehmen; (e) Korrektur vor dem nächsten Deploy |
| F15 | Rücksicherung übernimmt die **Betriebsfolge** (Zyklus, Anker) ganz aus der Sicherung; das kann vergangene Tage von Personen ohne eigenes Modell ändern. Ebenfalls unter Variante B schützen? | Opus-Low zu P6 (5). | ja, schützen |
| F16 | Gesperrte Kalender-Altfeeds später **löschen** (z. B. 90 Tage nach Stichtag) oder nur gesperrt lassen? | F6 sperrt nur. | nach 90 Tagen löschen |
| F17 | Bisheriger Berichtigungsweg bei ausgeschaltetem Modul **überschreibt** das Original (mit Protokoll). Mit dem neuen Schalter (F9) Nachtrag statt Überschreiben – soll der alte Weg danach entfallen? | F9 | ja, nach Datenschutzprüfung |
| F18 | Protokollierung von **Lesezugriffen des Betriebsrats** auf Auswertungen? | A-6 verlangt nur „verhältnismäßige Protokollierung ohne Ergebniswerte“; Leitung könnte solche Zeilen über die Auskunft lesen (Mitbestimmung/Datenschutz). Nicht gebaut. | nicht protokollieren |
| F19 | Lokale Docker-Bildprobe: `p15` in die Gruppe docker? | Gruppe docker = faktisch Root auf dem Lenovo; die echte Bildprobe läuft ohnehin auf dem VPS. | nein |

Aus Ihren Entscheidungen noch nicht vergeben (folgen nach F9): F2 Tarifwechsel prüfen, F5 große Einladungsaktionen prüfen, F8 Abnahmeunterlage mit Praxisfällen. F10 (Sicherungsnachlauf) nach E-8.

---

## 10. Prognosen
- Ohne E-8 bleibt der Gesamtfortschritt bei etwa 84–85 %: „entwickelt“ ist mit 118/127 nahezu ausgeschöpft, die restlichen Punkte liegen in live/live geprüft.
- Nach E-8 und dem gebündelten Deploy (Ablaufblatt, ca. 2–3 Stunden mit Prüfungen): erwarteter Sprung um 8–12 Prozentpunkte durch Live-Prüfliste und Modulprüfung.
- Bis zum Tagesabschluss 23:00: F9 mit Opus, P6 (4) mit Testbeleg, F2/F5/F8.

---

## 11. Externe Werkzeuge (Nr. 13, Korrektur des 15:00-Berichts)

Die Aussage „nicht installiert“ war falsch: Geprüft hatte ich nur die globalen Programmpfade, die Werkzeuge liegen im Projekt unter `.werkzeuge/`.

| Einordnung | Werkzeuge |
|---|---|
| Installiert und aktiv | RTK 1.3.0, Repomix 1.19.0, Graphify (Projektordner; Worker nutzen sie) |
| Installiert, nicht aktiviert | Serena 2.1.0, Context Mode 2.2.6 |
| Für den nächsten Sitzungsstart vorbereitet | Hooks und Server-Einträge für Serena und Context Mode (`.werkzeuge/sitzungsstart/`, `docs/acc45/SITZUNGSSTART-WERKZEUGE.md`) |
| Nur methodisch übernommen | Ponytail, ECC |
| Tatsächlich nicht installiert | Ponytail und ECC als Plugins |
| Im API-Modus nicht verfügbar | Serena, Context Mode (`--bare` lädt keine Plugins/Hooks/MCP) |

Im isolierten API-Betrieb sinnvoll und sicher wären RTK, Repomix und Graphify (eigenständige Programme ohne Zugangsdaten), nur lesend eingehängt. Derzeit nicht eingehängt; erst bei konkretem Bedarf.

Vertriebs- und Kundenpflegebereich (Nr. 14): vorgemerkt, keine Arbeit, keine Installation.

Nächster Bericht: 23:00 Uhr (Tagesabschluss).
