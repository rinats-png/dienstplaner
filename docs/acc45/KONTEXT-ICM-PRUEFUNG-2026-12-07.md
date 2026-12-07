# Kontextorganisation: Prüfung ICM gegen den Ist-Zustand (07.12.2026)

Ziel nur Tokenökonomie, Kontinuität, gezielte Informationsbeschaffung. Nichts umgestellt, nichts installiert, `CLAUDE.md` unverändert.
Messstand: `acc45/steuerung-archiv` e376943c. Tokens aus Zeichen sind Schätzwerte (Zeichen/3,5); Verbrauchswerte stammen aus den `usage`-Feldern.

## 1. Empfehlung
- **ICM als Umbau und als Skill: verwerfen.** Die Ordnerarchitektur passt zu linearen Dokumentstrecken, nicht zu einem Code-Repository mit Test-Pins; ein Nutzen an Token oder Qualität ist nicht gemessen.
- **Drei Grundgedanken übernehmen, mit Bordmitteln:** schmaler Einstieg mit Verweisen; je Auftrag benannte Quellen samt „nicht laden“; ein Ort je Fakt.
- **Größter Hebel liegt außerhalb von ICM:** Werkzeug-, MCP- und Skill-Listen (Abschnitt 4, M1).

## 2. Quellen
- `RinDig/icm-architect`, Commit `8bc2f5610d3843b3ffa31a142effe6b6337fef3c` (23.10.2026), MIT. Nur gelesen. Keine Hooks, MCP-Konfiguration oder Installationsskripte gefunden; vier optionale Python-Skripte (Standardbibliothek, schreiben Index-, Graph- und HTML-Dateien). Die erzeugte HTML-Ansicht lädt zwei Bibliotheken von einem CDN. Skripte nicht ausgeführt, Prüfung nur stichprobenartig (Importe, Schreibstellen).
- arXiv 2603.16021 (v2, 18.03.2026; Abstract-Seite und HTML-Fassung nennen die Methode unterschiedlich). Ein Methodenpapier, **keine Wirksamkeitsstudie**:
  - Beobachtungen aus Gesprächen in einer geschlossenen, selbstgewählten Gemeinschaft (52 Mitglieder; 30 von 33 berichten ein U-förmiges Eingriffsmuster), nicht instrumentiert.
  - Laut eigenem Abschnitt zu Grenzen **kein kontrollierter Vergleich** gegen einen monolithischen Prompt; nur eine Modellfamilie; Schwerpunkt Inhaltsproduktion.
  - Tokenangaben (je Schritt unter etwa 8 000 gegen 30 000 bis 50 000) sind Richtwerte, keine Messung.
  - Ausdrücklich ungeeignet für enge Agentenschleifen, hohe Parallelität, automatische Verzweigung.
- Claude-Code-Dokumentation (Memory, MCP, Skills), Abruf 07.12.:
  - `CLAUDE.md` aus Arbeitsverzeichnis und darüber lädt beim Start und wird nach Kompaktierung neu eingelesen; Ziel unter 200 Zeilen.
  - `@`-Importe laden beim Start mit (bis vier Ebenen): ordnen, sparen aber nichts.
  - `.claude/rules/*.md` mit `paths:` und `CLAUDE.md` in Unterordnern laden erst beim Zugriff auf passende Dateien, nach Kompaktierung erst beim nächsten Zugriff; Größengrenze je Datei.
  - Auto-Memory: vom `MEMORY.md` die ersten 200 Zeilen bzw. 25 KB; Themendateien nur bei Bedarf; alle Worktrees teilen sie.

## 3. Ist-Zustand

### 3.1 Größen
| Datei | Zeichen | Tokens ca. | geladen |
|---|---|---|---|
| `CLAUDE.md` (104 Zeilen) | 11 725 | 3 400 | immer |
| `MEMORY.md` (fünf Themendateien zusammen ca. 10 100) | 608 | 170 | immer (nur Index) |
| `docs/CENTRIC-STAND.md` (286 Zeilen) | 46 292 | 13 200 | bei Bedarf |
| `docs/CENTRIC-AUFTRAG.md` | 48 711 | 13 900 | bei Bedarf |
| `docs/acc45/work-packages.json` (332 Pakete) | 804 615 | 230 000 | nur gefiltert lesbar |
| `docs/acc45/WERKZEUGE-2026-12-03.md` | 11 271 | 3 200 | bei Bedarf |

Im Stand: die Zeilen 5–20 (aktueller Kopf) haben 2 600 Zeichen; Zeilen 21–114 (frühere Kurzstände und alter Wiederanlauftext) 13 500; „Historie“ 12 600; Rest 17 400. In `work-packages.json` entfallen auf `notiz` und `stufen` rund 500 000 Zeichen.

### 3.2 Verbrauch einer Koordinatorsitzung (eine Sitzung, nur Zahlen)
| Größe | Koordinator | 81 Unteragenten derselben Sitzung |
|---|---|---|
| Anfragen | 643 | 2 030 |
| Eingabe ohne Cache | 1 698 | 4 308 |
| Cache schreiben | 4,0 Mio. | 20,3 Mio. |
| Cache lesen | 163,0 Mio. | 305,9 Mio. |
| Ausgabe | 0,48 Mio. | 2,0 Mio. |

- Kontext je Koordinatoranfrage: Median 262 000, Maximum 368 000. Fünf automatische Kompaktierungen (je bei ca. 367 000–370 000); die erste Anfrage danach hatte 145 000–162 000.
- Erste Anfrage eines Unteragenten: Median 66 000 (65 400–67 200). `CLAUDE.md` plus `MEMORY.md` sind davon rund 5 %.
- Beim Start und nach jeder Kompaktierung neu geladen (je Mal): Liste verzögerter Werkzeuge ca. 67 000 Zeichen, MCP-Anleitungen 45 500, Skill-Liste 27 000; zusammen ca. **40 000 Tokens**. Dazu Zusammenfassung ca. 23 000 Zeichen, Projektanweisungen ca. 12 500. (Das Protokoll speichert die Werkzeugliste in zwei Feldern; hier einfach gezählt.)
- Überschlag: 40 000 × 643 Anfragen ≈ 26 Mio. Cache-Lese-Tokens, etwa 16 % des Koordinators. Ob Unteragenten dieselben Listen erhalten, wurde nicht gemessen.
- Werkzeuge: 494 Bash, 106 Agent, 88 SendMessage, 30 Read. Ergebnistext: Bash 785 000 Zeichen, Read 166 000, Agent 106 000. `CENTRIC-STAND.md` kam in 37 Bash- und einem Read-Aufruf vor (auch Schreibzugriffe möglich).

### 3.3 Widersprüche und Veraltetes
| Thema | Befund |
|---|---|
| Workergrenze | `CLAUDE.md`, Betreiberentscheidung 07.12. (Parallelität: Grenze unverändert) und `WERKZEUGE` („Grenze von 2“): höchstens 2. Memory `dauerbetrieb-24h`: Grenze aufgehoben. `CENTRIC-AUFTRAG.md`: Start mit sechs. Im Memory ist keine Fundstelle der Aufhebung genannt; **der Betreiber sollte bestätigen, was gilt**, dann eine Stelle korrigieren. |
| Berichte | `CENTRIC-AUFTRAG.md` verlangt Zweistundenberichte (wortgetreu, bewusst unverändert); `CLAUDE.md` ersetzt das. Die Berichtspause steht doppelt und endet am 08.12. 13:00, danach veraltet. |
| Produktion | Kopf des Standes: `df2b4101`. Darunter „maßgeblich“ weiter `90c04c40`, `5a1dca7b` („keine Produktionsänderung“) und im Abschnitt „Versionen“ „App live 5a1dca7b“. |
| Stand-Aufbau | Mehrere Blöcke „aktueller Kurzstand (geht dem Folgenden vor)“ übereinander; „Es läuft jetzt“, „Als Nächstes“, „Zuständigkeiten (Worker)“ sind überholt. Widerspricht der eigenen Überschrift „maßgeblich“. |
| Statuszeile | Im Stand zugleich „aktiv“ und „nicht aktiv“. |
| Werkzeuge | `WERKZEUGE` beschreibt „Sparbetrieb“ vom 03.12. und Graphify-Zahlen von damals; die Regel zum Neubau (07.12.) ist aktuell. |

### 3.4 Graphify
`werkzeug/graph-neu.sh` baut nur über `server/` neu und gibt den Graphen erst nach Plausibilitätsprüfung frei. Für `src/`, `pruefungen/` und Dokumente gibt es keinen Graphen; dort bleibt `grep`. In dieser Prüfung nicht ausgeführt.

## 4. Abdeckung je Prinzip und Lücken
| Prinzip | Heute | Lücke |
|---|---|---|
| Eine Stufe, ein Auftrag | weitgehend: Paket, Worktree, Zweig, Brief | Brief nennt nicht immer „nicht laden“ |
| Klartext als Schnittstelle | erfüllt (Markdown, JSON, Git) | – |
| Gestuftes Laden | teilweise: Memory-Index, Graphify, Repomix, verzögerte Werkzeuge | keine `rules`, kein kurzer Einstieg in den Stand, große Pflichtlektüre bei „WAKE UP“, Listenlast |
| Prüfbare Zwischenergebnisse | erfüllt (Commits, Reviews, Tests) | – |
| Regeln von Arbeitsprodukten trennen | teilweise | Stand mischt aktuell und Historie; `CLAUDE.md` mischt Dauerhaftes und befristete Vorgaben |
| Ein Ort je Fakt | teilweise | Abschnitt 3.3 |
| Wiederaufnahme ohne Gedächtnis | Regel vorhanden | erschwert durch widersprüchliche Stände |

## 5. Maßnahmen (klein, reversibel, nichts verschoben oder umbenannt)
Ersparnisse sind Schätzungen und erst durch den Versuch belegt.

| Nr. | Maßnahme | Erwartung | Rückweg |
|---|---|---|---|
| M1 | Für dieses Projekt nicht benötigte MCP-Server über `/mcp` abschalten, Konnektoren des Kontos ggf. mit `disableClaudeAiConnectors` in den lokalen Projekteinstellungen, nicht benötigte Plugins (Skill-Listen) über `/plugin`. Einstellungsänderung: **nur durch den Betreiber bzw. mit Freigabe**; gesperrte und genutzte Werkzeuge vorher prüfen. `skillOverrides` wirkt nicht auf Plugin-Skills. | bis ca. 30 000 Tokens je Anfrage; bei 643 Anfragen bis ca. 19 Mio. Cache-Lesen | Schalter zurück |
| M2 | Im Stand **einen** Kopfblock „Jetzt gültig“ (höchstens 25 Zeilen: Produktion, Rückweg, Zweige, offen, Grenzen) überschreiben statt neue Blöcke zu stapeln; Überholtes darunter unter „Historie“ markieren. | Einstieg ca. 800 statt 13 200 Tokens je Lektüre | Git |
| M3 | „WAKE UP“ und Briefe: Stand nur bis „Historie“ bzw. den Kopfblock lesen (`Read` mit `limit`), Auftrag nur den benannten Abschnitt. | 5 000–20 000 Tokens je frischem Kontext | Brief ändern |
| M4 | `work-packages.json` nur über ein Filterkommando lesen (`python3 -I -c`, Felder `id,status,titel,akzeptanz`); Befehl im Brief nennen. | verhindert Ausreißer bis 230 000 | – |
| M5 | Briefschablone: Ziel, Ausgangscommit, **Lesen**, **Nicht lesen**, Schreibbereich, Nachweis, Berichtsgrenze. | weniger Suchaufrufe | – |
| M6 | Koordinator früher gezielt neu beginnen (Paketgrenze, ab ca. 200 000 Kontext) statt bis zur automatischen Kompaktierung; Voraussetzung M2. | senkt den Median von 262 000; Größe offen | – |
| M7 | Widersprüche aus 3.3 bereinigen (Memory erst nach Betreiberantwort zur Workergrenze). | weniger Fehlentscheidungen | Git |

**Vorschläge zu `CLAUDE.md` (nicht umgesetzt, Betreiber entscheidet):**
1. Nach dem 08.12. die befristeten Sätze (Berichtspause, Reset, Drosselungsvorgeschichte) streichen.
2. „Berichtsstrategie“ und „Kontingenterschöpfung und Wiederanlauf“ (zusammen der größte Teil) gelten nur dem Koordinator, belasten aber jeden Worker. Inhalt belassen; erst nach dem Versuch prüfen, ob eine Kurzfassung mit Verweis genügt. Erwartung höchstens ca. 1 500 Tokens je Anfrage; Risiko: Regel wird nicht gelesen.
3. `.claude/rules/` mit `paths:` allenfalls für eng dateigebundene Hinweise (UI-Pins, Intelligence-Fristen); Ersparnis klein (einige hundert Tokens). Sicherheitsregeln bleiben in `CLAUDE.md`. Rules in einem Schwester-Worktree laden laut Dokumentation nur, wenn die Sitzung dort läuft.

## 6. Versuchsplan
- **Aufgabe:** Paket `DOKU-NACHZUG` (überholte Zeilen in `docs/acc45/ABSCHLUSS-ABGLEICH.md` nachziehen): klein, nicht sicherheitskritisch, braucht gezielte Informationssuche. Ist es inzwischen erledigt, ein vergleichbares Doku-Paket nehmen.
- **Anordnung:** je ein frischer Unteragent, gleiches Modell und gleicher Aufwand, gleicher Ausgangs-SHA, eigene Worktrees und Zweige, nacheinander. Kein Merge während des Versuchs; Listenlast (M1) in beiden gleich. Ein Paar ist nur ein Hinweis; vor einer Dauerregel drei Paare.
- **Messgrößen:** `input`, `cache_creation`, `cache_read`, `output` (Summe aus dem Agentenprotokoll, je Nachrichten-ID einmal); Anfragen; Werkzeugaufrufe; gelesene Ergebniszeichen; Dauer.
- **Anforderungstreue:** Checkliste (nur Zieldatei geändert, jede Änderung mit Beleg, keine verbotene Quelle, Bericht höchstens 8 Zeilen).
- **Qualität:** frischer Prüfer ohne Kenntnis der Variante, nur Diffs: Anzahl korrekter, falscher, übersehener Zeilen gegen eine gemeinsame Liste.
- **Wiederaufnahme:** zweiter frischer Agent bekommt nur Zweig und „Setze fort bzw. nenne den Stand“; messen: Tokens bis zur ersten richtigen Aussage, Fehler.
- **Entscheidung:** B übernehmen, wenn mindestens 20 % weniger Gesamteingabe bei nicht schlechterer Qualität und Treue; sonst verwerfen.

### Anhang A: heutiger Einstieg
```
Arbeite das Paket DOKU-NACHZUG ab. Ausgang: <SHA>, eigener Worktree, Zweig versuch/doku-a.
Lies CLAUDE.md, docs/CENTRIC-AUFTRAG.md und docs/CENTRIC-STAND.md und mach dich mit dem Stand vertraut.
Ziehe die überholten Zeilen in docs/acc45/ABSCHLUSS-ABGLEICH.md nach. Ändere nur diese Datei, belege jede Änderung
(Commit, Datei oder Paketstatus). Nichts mergen, kein ssh. Committen und Zweig pushen. Bericht höchstens 8 Zeilen.
```

### Anhang B: schlanker, gezielter Einstieg
```
Arbeite das Paket DOKU-NACHZUG ab. Ausgang: <SHA>, eigener Worktree, Zweig versuch/doku-b.
Ziel: überholte Zeilen in docs/acc45/ABSCHLUSS-ABGLEICH.md nachziehen. Nur diese Datei ändern.
Lesen: die Zieldatei; docs/CENTRIC-STAND.md nur Zeilen 1-20; Paketstände gefiltert:
  python3 -I -c 'import json;[print(p["id"],p["status"],p["titel"][:80]) for p in json.load(open("docs/acc45/work-packages.json"))["pakete"] if p["id"] in set(__import__("sys").argv[1:])]' <IDs aus der Zieldatei>
Weitere Belege nur gezielt mit grep oder git log. Nicht lesen: CENTRIC-AUFTRAG.md, Historie des Standes, Berichte,
work-packages.json als Ganzes.
Nachweis je Änderung: Commit, Datei oder Paketstatus. Nichts mergen, kein ssh. Committen und Zweig pushen.
Bericht höchstens 8 Zeilen.
```
`CLAUDE.md` lädt in beiden Varianten automatisch; A liest sie auf Anweisung erneut, wie in heutigen Aufträgen möglich.

## 7. Grenzen dieser Prüfung
Eine Sitzung als Datenbasis; Zeichen-zu-Token geschätzt; Einsparungen nicht erprobt; Fremdrepository und Papier nur in den für die Frage nötigen Teilen gelesen.

## 8. Ergebnis des Versuchs (07.12., ein Paar, nur Hinweis)

| Messgröße | A (heutiger Einstieg) | B (gezielt) |
|---|---|---|
| Anfragen | 14 | 13 |
| Werkzeugaufrufe | 22 | 15 |
| Ergebniszeichen | 407 002 | 139 118 |
| Eingabe gesamt | 2 682 332 | 1 521 785 |
| davon Cache neu | 235 207 | 138 529 |
| davon Cache gelesen | 2 447 097 | 1 383 230 |
| Ausgabe | 20 702 | 13 522 |
| Dauer | 145 s | 96 s |

B braucht 43 % weniger Eingabe.

- **Qualität** (blind, ca. 28 überholte Stellen): A 28 nachgezogen, 4 Fehler (u. a. zu optimistisch „umgesetzt“). B etwa 22, 0 falsche Status, 6 Stellen übersehen.
- **Anforderungstreue:** beide nur Zieldatei, Belege, kein Merge.
- **Wiederaufnahme:** beide richtig; A 6 Aufrufe/471 471, B 5/441 568.
- **Bewertung:** Das Kriterium „mind. 20 % weniger bei nicht schlechterer Qualität“ ist NICHT eindeutig erfüllt (weniger Falsches, aber lückenhafter).
- **Folge:** keine Dauerregel. Der gezielte Einstieg ist bei kleinen Routineaufträgen erlaubt, dann mit ausdrücklicher Vollständigkeitsprüfung. Weitere zwei Paare erst bei freiem Kontingent. Der ICM-Umbau ist verworfen.
