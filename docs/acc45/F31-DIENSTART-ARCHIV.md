# F31: vergangene Abweichungen und Archivierung von Dienstarten (W189)

Grundlage: `ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md` (F31). Für (b) hat der Koordinator Variante 2 gewählt. Sie wird dem Betreiber um 15:00 zur Bestätigung vorgelegt.

## (b) Vergangene Abweichungen

### Bestand vor W189

- **Schutzdurchsetzung** (`server/lib/schutzdurchsetzung.mjs`): Regeln gelten für Einteilungen ab heute. Tage vor heute bleiben ausgenommen (B-H5), damit Löschlauf und Aufbewahrung nicht blockieren.
- **Monatsabschluss** (`abschlussWiderspruch`, `IST_FELDER`): Er sperrt nur Ist-Daten (`einstempeln`, `erfassung`, `istEingefroren`), keine Plandaten (`abweichungen`).
- **Korrekturweg:** Es gibt ihn nur für Ist-Daten, als Stempelkorrektur (WP-06) und als Korrekturrevision (WP-16c).
- **Entwurfsmodell:** Ein `nachtrag` im Verlauf der Version (`plan-entwurf.mjs`) zählt rückwirkende Zellen nur. Er sperrt nichts.
- **Folge:** Vergangene Abweichungen waren über Voll-PUT und Teilweg frei änderbar, auch in abgeschlossenen Monaten. Lohnzeilen folgen dem Plan (Zuschläge).

### Umgehung beim Löschen einer Dienstart (ohne Schalter, reine Verschärfung)

`DIENSTART_VERWENDET` zählte nur Bezüge im **neuen** Stand. Wurden die vergangene Abweichung und die Dienstart im selben Speichervorgang gelöscht, verschwand der historische Dienst.

Jetzt zählen für vergangene Tage auch die Bezüge des **alten** Stands. Künftige Einteilungen dürfen weiter im selben Schritt umgeplant werden (W167).

Tests: `pruefungen/w167-dienstart-loeschen.test.js` (Voll-PUT und Teilweg).

### Plan-Nachtrag (dunkel hinter `CENTRIC_PLAN_NACHTRAG`, Vorgabe aus)

Bibliothek: `server/lib/plan-nachtrag.mjs`. Durchsetzung in `server/funktionen/daten.mjs`, nach der Rechtezusammenführung (gegen das, was wirklich gespeichert würde; eine gekürzte Sicht erscheint so nicht als Löschung).

- **„Vergangen“** heißt: vor gestern. Heute und gestern bleiben frei, wegen Nachtdiensten und Sofortweg.
- **Abgeschlossener Monat:** Eine Änderung geht nur über die Korrekturrevision. Läuft sie (`korrektur.offen`), ist die Zelle frei.
- **Offener Monat:** Eine Änderung braucht einen Plan-Nachtrag im Rumpf: `nachtrag: { "<person>|<tag>": "Grund" }`.
  - Der Grund ist je Zelle Pflicht und wird auf 200 Zeichen gekürzt.
  - Fehlt er, antwortet der Server mit 409 `ABWEICHUNG_VERGANGEN` (mit `tag`, im abgeschlossenen Monat zusätzlich `monat`).
  - Ist die Form ungültig, antwortet er mit 422 `NACHTRAG_UNGUELTIG`.
- **Nachtragsprotokoll:** `planNachtraege` am Betrieb, höchstens 2000 Einträge.
  - Ein Eintrag enthält: `am`, `von` (Personenkennung), `k`, `alt` → `neu` (nur Dienstart bzw. Code, Objekte als „(Eintrag)“) und `grund`.
  - Es ist ein reines Serverfeld und kommt beim Speichern immer aus dem gespeicherten Stand, auch bei Schalter aus.
  - Lesen dürfen es nur Rollen mit `org.edit` oder `pattern.edit`, und nur bei Schalter an.
- **Schreibwege:**
  - Voll-PUT, Teilweg (`nachtrag` ist als oberstes Feld nur bei Schalter an zulässig) und Stapel (mehrere Zellen in einem Vorgang; fehlt ein Grund, wird der ganze Vorgang abgelehnt).
  - Import (`lib/import/uebernahme.mjs`) schreibt keine Abweichungen.
  - Die Schichtmodell-Übernahme sperrt Rückwirkung selbst (`historischeSperre`).
  - Sofortweg und Entwurfsweg ändern nur heute bzw. gestern oder künftige Tage.
- **Ausnahmen:**
  - Löschlauf nach Fristablauf (volle Rolle, `loeschStichtag`): nur Löschen, kein Ändern.
  - Löschweg (F23, `POST /api/loeschlauf`).
  - Laufende Korrekturrevision.
  - Wiederherstellen einer Sicherung (Datenrettungsweg, F36).
- **Schalter aus:** keine Prüfung und kein neues Feld. Das Speichern ist unverändert.

Tests: `pruefungen/w189-plan-nachtrag.test.js`.

**Offen:** Die Oberfläche für (b) fehlt noch. Gemeint ist ein Grundfeld, wenn der Server mit `ABWEICHUNG_VERGANGEN` antwortet; es ist nicht an einen Oberflächenschalter gekoppelt.

## (a) Archivierung (ohne Schalter, rein additiv; Betreiber bestätigt)

Server: `server/lib/dienstart-archiv.mjs`. Durchsetzung in `server/funktionen/daten.mjs` (nach der Rechtezusammenführung, Voll-PUT und Teilweg) und in `server/lib/schutzdurchsetzung.mjs` (jede neue Einteilung, auf allen Wegen, die dort prüfen).

- **Feld:** `archiviert: true` an der Dienstart. Andere Werte werden entfernt.
- **Weg und Recht:** Gesetzt wird das Feld über den gewöhnlichen Schreibweg der Dienstarten (Voll-PUT oder Teilweg `kern:dienstarten`).
  - Ändert ein Vorgang `archiviert`, prüft der Server dort ausdrücklich `org.edit` oder `pattern.edit`. Ohne das Recht antwortet er mit 403 `DIENSTART_ARCHIV_RECHT`.
  - Fremde Betriebe sind ausgeschlossen, weil die Zusammenführung nur den eigenen Betrieb schreibt.
  - Beschäftigte schreiben Dienstarten nie; ihre Änderung verwirft die Zusammenführung.
- **Verlauf:** `archivVerlauf` (`aktion` archiviert/reaktiviert, `am`, `von`) setzt nur der Server.
  - Der übermittelte Verlauf zählt nicht.
  - Jede Änderung von `archiviert` hängt einen Eintrag an, auch die Reaktivierung.
- **Sperren** (409 `DIENSTART_ARCHIVIERT`):
  - Archivieren, solange die Dienstart in der Schichtfolge steht oder ab heute eingeteilt ist („Erst umplanen, dann archivieren“).
  - Eine neue oder geänderte Einteilung mit einer archivierten Dienstart.
  - Eine Schichtfolge mit einer archivierten Dienstart.
  - Archivieren, solange ein Schichtmodell (IMP-6) die Dienstart mit Wirkung heute oder künftig nennt (die heute geltende Folge, also die letzte Fassung mit `gueltigAb` ≤ heute oder sonst die Grundfassung, und jede künftige Fassung). Abgelöste Fassungen und eine abgelöste Grundfassung sperren nicht; sie behalten den Bezug; die Absage nennt die Modelle (`modelle`: Kennung und Name). Ebenso kann ein Modell bzw. eine Fassung keine archivierte Dienstart neu aufnehmen. Die Modelle liest `schichtzuordnung.mjs` (`modelleMitDienstartBetrieb`).
- **Unverändert:** bestehende Einteilungen, Auswertungen, Abrechnung und Export. Die Dienstart bleibt mit allen Angaben gespeichert.
- **`DIENSTART_VERWENDET`:** Sind nur noch vergangene Bezüge da, verweist die Absage auf das Archivieren (Text, `archivierbar: true`).
- **Oberfläche:**
  - Knopf „Archivieren“ bzw. „Reaktivieren“ und Kennzeichen „archiviert“ (`dienstarten.jsx`).
  - Pinsel im Einsatzplan, Mehrfacheintrag und Selbstplanung bieten archivierte Dienstarten nicht an (`src/lib/dienstart-archiv.js`).
  - Historische Anzeigen (Einsatzplan-Zelle, Meine Schichten, Wochenliste) nennen den Namen mit dem Zusatz „(archiviert)“.
  - Die Löschmeldung verweist auf das Archivieren.
- **Noch offen:**
  - Vorschläge des Planers mit einer archivierten Dienstart scheitern erst bei der Übernahme (Schutzdurchsetzung).

Tests: `pruefungen/w189-plan-nachtrag.test.js` (Abschnitte „W189 (a)“).
