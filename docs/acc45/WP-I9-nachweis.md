# WP-I9 — Verbessern-Modus, Änderungsliste, Übernahme

Basis: `integration/release-v4` (1174cae0, enthält #612–#619; #620 berührt diese Dateien nicht). Nicht produktiv: keine Route, keine Oberfläche, kein Schreibweg, kein Schalter berührt (`PLANER_AN` und `PLANER_AGGREGATE_AN` bleiben AUS; Grenzen 40 Mio Personentage / 1 Mio Personenprüfungen / 372 Tage unverändert). Nur synthetische Testdaten.

## PR-A Verbessern-Engine

### Ausgangslage (selbst geprüft)

Der eigene Planer (`server/lib/engine/planer.mjs`, Kopf Z. 6–14) ändert oder entfernt nie einen Eintrag des Bestands; seine Phase „Verbessern“ (Z. 402–463) verschiebt nur eigene, im selben Lauf gesetzte Einteilungen auf offene Stellen. Einen Modus „bestehenden Plan begutachten, Verbesserungen als Änderungsliste mit Grund vorschlagen“ (Akzeptanz WP-I9, INTELLIGENCE-ENTWICKLUNGSPLAN.md Block K; Plan 7.4 „Verbessern-Modus für das Gutachten“, 7.6 „Einzelne Änderungen“) gab es nicht.

### Umfang

| Datei | Inhalt |
|---|---|
| `server/lib/engine/planer-verbessern.mjs` (neu) | `planVerbessern(m, ym, { heute, startwert?, aufwand?, planbefundAufwand?, vorgabenAufwand? })`, `verbesserungAbgleich(m, ym, ergebnis, { heute })`, `verbessernRangVergleich(a, b)`, Konstanten `VERBESSERN_TYPEN`, `VERBESSERN_RANGFOLGE`, `VERBESSERN_GRUENDE`, `VERBESSERN_GRENZE`, `VERBESSERN_SCHLUESSEL`, `VERBESSERN_NICHT_BEWERTET` |
| `pruefungen/intelligence-planer-verbessern.test.js` (neu, 43 Tests) | V1–V8 und Nachbesserung #621 (A1–A3, B3–B7), siehe unten; Präfix `intelligence-` ⇒ in `pruefung:intelligence` |

`befunde.mjs`, `fachpruefung.mjs`, `einsatz.mjs`, `planer.mjs` und alle anderen Engine-Dateien sind **unverändert**; es war kein zusätzlicher Export nötig. Wiederverwendet (nur Importe): `pruefen`, `ersatzruheBefunde`, `sonntagsArbeit` (befunde.mjs), `ersatzVorschlaege` (nur `moeglich`), `hindernisBefunde`, `verdraengt`, `planbefundAufwandHoechst`, `PLANBEFUND_GRENZE` (einsatz.mjs), `nachpruefen`, `PLANER_GRENZE`, `PLANER_STANDARD` (planer.mjs; `nachpruefen` enthält Anheften, `folgeVorwaerts`, `planbefundeNeu`, Bestandspersonen), `RUHEZEIT_GESETZ`, `einheitAm`, `imDienst` (fachpruefung.mjs), `aktiveVorgaben`, Anheften, Verteilung, `monatAbgeschlossen`, `freigegebeneMonate`, `mitTagesdatum`.

### Format

```
{ ok: true, ym, startwert, monatFreigegeben,
  aenderungen: [{ typ: "ersetzen", datum, dienstId, vonPersonId, nachPersonId, grund,
                  wirkung: { vorher: {gesetz, qualifikation, besetzung, muss, soll, verteilung},
                             nachher: {…} } }],
  konflikte, konflikteAbgeschnitten, unveraendert, mitgeloest, ungeprueft, angeheftet,
  nichtBewertet: ["soll"?, "verteilung"?, "ausgleichszeitraum", "wunsch"],
  aufwand: { grenze, verbraucht, ausgeschoepft, planbefund: { grenze, verbraucht, ausgeschoepft } } }
| { ok: false, grund, pruefung? }
```

- Ersetzung: `vonPersonId|datum` hat im Bestand genau `dienstId` und wird „-“ (frei, nicht gelöscht: sonst griffe ggf. die Schichtfolge); `nachPersonId|datum` ist leer oder „-“, die Person dienstfrei, und bekommt `dienstId`. Sonst wird nichts berührt (keine Abwesenheiten, keine Folge, keine Anheftungen, keine Profile).
- `grund`: Werteliste `VERBESSERN_GRUENDE` (abwesend, sperre, schutz, nachweis, einschraenkung, ruhezeit, sonntagsfrei, ersatzruhe, nachtfolge, folge; am Dienst: qualifikation, fachkraft, aufgabe). Mehrere Befunde an derselben Einteilung: Gesetz/Qualifikation vor Muss, dann Reihenfolge der Liste.
- Zähler: `konflikte = aenderungen.length + unveraendert + mitgeloest + ungeprueft + konflikteAbgeschnitten`; `angeheftet` ist Teil von `unveraendert`. `mitgeloest`: Befund war im selben Prüfzeitraum durch eine frühere Änderung schon weg (ohne frühere Änderung nie „mitgelöst“, sondern `unveraendert`). `ungeprueft`: Aufwand oder Vorgaben-Budget erschöpft (dann `aufwand.ausgeschoepft: true`). `konflikteAbgeschnitten`: über der Grenze von 500 Konflikten, nicht untersucht.
- `monatFreigegeben`: nur Information für die spätere Übernahme; die Engine schlägt unabhängig davon vor.

### Entscheidungen

1. **Nur Ersetzen** im ersten Wurf (kein Tauschen, Verschieben, Entfernen, Hinzufügen).
2. **Zeitraum:** nur Tage NACH `opt.heute` (heute nie: der Dienst kann begonnen oder gestempelt sein; aus `m` ist das nicht sicher erkennbar), abgeschlossener Monat ⇒ `monat_abgeschlossen`. Keine Uhr: `heute` ist Pflicht.
3. **Prüfstand Ruhezeit 11 h (Betreiberentscheidung zu #621):** Alle Prüfungen laufen auf einem Stand mit `ruhezeit = max(11, Einstellung)`. Eine Einstellung unter 11 h ist **keine belegte Ausnahme** (es gibt kein Datenmodell für § 5 Abs. 2 / § 7 ArbZG mit Grundlage, Voraussetzungen und Ausgleich). Folgen: Keine Ersatzperson und kein Dritter bekommt eine Ruhe unter 11 h, auch wenn die Planprüfung des Betriebs (Einstellung 10) schweigt; und der Modus sieht eine Ruhe unter 11 h als Konflikt, den die Planprüfung des Betriebs nicht meldet (Test A2).
4. **Rechtsstufe statt Schwere (A2):** Quelle ist die Befundart, nicht die Darstellungsschwere. Abbildung in `planer-verbessern.mjs` (`stufeVon`), keine Änderung an `befunde.mjs`:
   - **gesetz:** Ruhezeit unter 11 h (Rechnung wie `ruhezeitStufe`, fachpruefung.mjs: Planprüfung desselben Stands mit `ruhezeit = 11`; was dort als Ruhezeit-Befund erscheint, ist unter dem Gesetz), Ersatzruhe (§ 11 Abs. 3, in `pruefen` immer „warn“), Sonntagsfrei verletzt (§ 11 Abs. 1; „danger“ ist dort genau `verletzt`), Abwesenheit, Sperre gesetzlich („danger“ ist dort genau `verbindlichkeit().gesetzlich`), Schutz, Nachweis, Einschränkung, Pause, jede unbekannte Art (im Zweifel strenger).
   - **muss:** Ruhezeit ab 11 h bis zur Einstellung (betrieblich/tariflich), Folge, Nachtfolge, Sperre betrieblich, Sonntagsfrei knapp, Überlappung, dazu Muss- und ungeprüfte Vorgaben der Einteilung.
   - **qualifikation:** Qualifikation, Fachkraftquote, vorbehaltene Aufgabe (am Dienst).
5. **Behalten** nur, wenn alles gilt: Ersatzperson `moeglich`; `nachpruefen` bestanden; Bestandspersonen unverändert; entfernte Person ohne wirkende Vorgabe, die Entfernen verletzt (A1), und ohne neue Ersatzruhe-Lücke in einer Monatsansicht (B6); in Umgebung (Tag ± R, ganze Woche) UND Prüfzeitraum (Monat ab morgen) kein Befund neu oder in höherer Stufe (auch Dritte); Ist-Daten bewertbar; mindestens ein Befund des Grunds im Prüfzeitraum weg; **keine der Stufen gesetz, qualifikation, besetzung, muss schlechter** und Rangvektor strikt besser.
6. **Der strikte Rangvorteil entscheidet nur die Wahl zwischen Kandidaten** (C8); er ist keine eigene Schutzschicht. Mit „kein neuer Befund“ und „Befund weg“ ist er in allen bisher gebauten Fällen schon erfüllt (Mutation B5-M1 überlebt, siehe unten). **„Deutlich besser“ und ein Stabilitätsgewicht** (Plan 7.4 „Jede Änderung hat einen Preis“) bleiben **offen** (C10).
7. **Nicht bewertet (A3):** `ausgleichszeitraum` (§ 3 ArbZG, Durchschnitt über 6 Monate/24 Wochen) und `wunsch` stehen immer in `nichtBewertet`; `soll`/`verteilung`, wenn unvollständig. Nicht bewertet zählt nie als Vorteil (`null` beendet den Rangvergleich). Ein Dienst über 10 h für die Ersatzperson (ohne belegte § 7-Regelung nicht bewertbar) ist nie „neu“ erlaubt ⇒ keine Änderung. Ist-Daten nicht bewertbar (Befund `istdaten`) ⇒ keine Änderung.
8. **Vorgaben der entfernten Person (A1):** `vorgabenwirkung` meldet nur, was eine Einteilung herbeiführt. Übergangsweise fail closed: Zählregel (siehe unten), Block- und Musterregel, deren Geltung die Person nicht sicher ausschließt (gültig ab/bis, Ausnahmen, Geltung Personen/Einheit), gelten als wirkend: Muss ⇒ keine Änderung (`unveraendert`, im Abgleich `pruefung: "vorgabe"`), Soll ⇒ Soll nicht bewertet. Das Fenster wird nicht ausgewertet (immer als d enthaltend angenommen).
   **Zählregel je Richtung und Ereignis (Delta-Review #621):** Entfernen macht aus dem Tag der Person genau „Dienst X“ → „frei“ (Tagesklasse in `vorgabenwirkung.mjs`: Dienstkennung oder „frei“; Ereignisse werden über Kennung, Kürzel oder Name eines Dienstes bzw. „frei“ zugeordnet). Die Zahl der Dienste X sinkt um 1, die Zahl freier Tage steigt um 1, nichts sonst ändert sich. Verletzbar: „mindestens“ × Dienst, „höchstens“ × frei (z. B. BV „höchstens 8 freie Tage je Kalendermonat“). Nicht verletzbar: „höchstens“ × bekannter Dienst, „mindestens“ × frei. Jede andere Kombination (unbekanntes Ereignis wie „wochenende“, unbekannte Richtung) gilt als verletzbar.
9. **Ersatzruhe der entfernten Person (B6):** je Monatsansicht um d (± 111 Tage, wie `planbefundeNeu`), Ersatzruhe-Befunde nachher ⊆ vorher; sonst keine Änderung. **Beweisskizze, dass Entfernen hier nie schadet:** `ersatzruhetage` (regelwerk.mjs) arbeitet die Ansprüche in fester Reihenfolge ab (Frist, dann Datum) und gibt jedem den ersten freien, noch nicht belegten Tag in fester Suchreihenfolge. Entfernen ändert nur einen Tag t0: Er wird frei (zusätzlicher Kandidat, außer an einem Sonntag), und ist t0 ein Sonn- oder Feiertag, fällt sein Anspruch weg; die Reihenfolge der übrigen Ansprüche bleibt. Induktion über die Ansprüche: Die Menge R′ der danach noch verfügbaren Tage ist vor jedem Anspruch eine Obermenge von R (vorher). Fand ein Anspruch vorher g, findet er danach g oder einen Tag g′ vor g in der Suchreihenfolge; g′ lag dann nicht in R (sonst hätte er vorher g′ genommen), also gilt R′ \ {g′} ⊇ R \ {g}. Fand er vorher nichts und danach g′, liegt g′ ebenfalls nicht in R. Ein weggefallener Anspruch belegt nichts. Damit findet jeder Anspruch, der vorher einen Ersatztag fand, auch danach einen: Die offenen Ansprüche danach sind eine Teilmenge der offenen vorher. Die Mutation B6 ist deshalb **gleichwertig**; die Prüfung bleibt als fail-closed-Schicht gegen spätere Änderungen an `ersatzruhetage`.
10. **Neutrale Reihenfolge (B7):** Von `ersatzVorschlaege` wird nur `moeglich` benutzt, mit einem Kontext ohne Stundenkonten, Einsprünge und Nächte. Reihenfolge: mehr Qualifikationen des Dienstes zuerst, dann Kennung, innerhalb gleicher Zahl um den Startwert rotiert. Höchstens 3 Kandidaten je Konflikt voll geprüft.
11. **Wechselwirkung:** feste Reihenfolge (Tag, Dienst, Person); jede Änderung auf dem Stand mit allen früheren; zum Schluss `verbesserungAbgleich` über die ganze Liste. Die Reihenfolge der Ergebnisse hängt davon ab (C3: umsortierte Eingabe kann eine andere, ebenfalls gültige Liste ergeben).
12. **Aufwand:** Grenzen des Planers, vorab angemeldet, Schlussprüfung reserviert. Laufzeit nur formelmäßig begrenzt, nicht gemessen. Nominal reicht das Budget von 1 Mio Personenprüfungen bei 80 Personen nur für etwa 1–2 Konflikte je Lauf (je Konflikt mehrere Planprüfungen über Umgebung und Monat, jeweils doppelt wegen der 11-h-Grenze, dazu die reservierte Schlussprüfung); der Rest wird `ungeprueft`. **Vor PR-B/PR-C an einem großen Betrieb messen** (Delta-Review C1).
13. **Posten (C9):** Ersetzen auf einem Posten, den der Pool auffüllt, wird immer abgelehnt: `nachpruefen` vergleicht die Bestandspersonen gegen den Zwischenstand ohne die alte Einteilung, in dem der Pool die Lücke auffüllt. Konservativ, dokumentierte Einschränkung.
14. **Abgleich** rechnet den Rang nicht nach (C6); er prüft Form, Bestand, gemeinsame Nachprüfung, Neubefund, Auslöser und die Regel „nie schlechter, strikt besser“ der behaupteten Wirkung. **Pflicht für PR-B (Delta C4):** Am Server den Rang neu rechnen oder nur einen serverseitig gehaltenen Vorschlag annehmen; eine vom Client gelieferte `wirkung` ist nie Grundlage.
15. **Abstufung Sonntagsfrei (Delta C3):** Wird „verletzt“ (gesetz) durch die Ersetzung zu „knapp“ (muss), zählt der Befund mit gleicher Kennung als muss +1; damit ist muss schlechter und die Änderung wird abgelehnt, obwohl der Gesetzesbefund beseitigt ist. Konservativ, dokumentiert; eine Abwägung „gesetz −1 gegen muss +1“ wäre eine Fachentscheidung.

### Datenschutz und Rechte

- Positivliste der Schlüssel, Werte Zahlen, Wahrheitswerte, null, Kennungen (`/^[A-Za-z0-9_.-]{1,64}$/`) und Wertelisten. Keine Namen, Texte, Punkte/Scores, Prozent, Schlüssel „Person|Tag“. Personen mit Kennung außerhalb des Musters werden nie vorgeschlagen.
- **Personenkennungen sind enthalten**, nur in `vonPersonId`/`nachPersonId` (die Übernahme braucht sie).
- **Nur für Leitung/Planung (B8, C7):** `grund` „schutz“, „einschraenkung“, „sperre“, „nachweis“, „abwesend“ zusammen mit einer Personenkennung deuten auf Daten besonderer Kategorien (Art. 9 DSGVO); die Zählwerte in `wirkung` sind in kleinen Einheiten personenbeziehbar (z. B. „gesetz 2 → 1“ in einer Woche mit drei Personen). Eine Mindestgruppengröße beweist hier keine Anonymität. Andere Sichten (Schichtverantwortung, Betriebsrat, Beschäftigte) bekommen `wirkung` und `grund` nicht oder nur grob; die BR-/SV-Personensicht bleibt deaktiviert. Pflicht für PR-B/PR-C.
- Die frühere Reihenfolge der Ersatzsuche (Stundenkonto, Einsprünge) wäre eine personenbezogene Bewertung (§ 87 Abs. 1 Nr. 6 BetrVG mitbestimmungspflichtig) — deshalb im Verbessern neutral (Entscheidung 10). KI-VO-Einordnung: deterministische Regelprüfung ohne Lernen, Profile oder Wünsche; die Einordnung steht weiter unter dem externen Vorbehalt aus dem Entwicklungsplan (I34).

### Tests (`pruefungen/intelligence-planer-verbessern.test.js`, 43 Tests)

| Gruppe | Inhalt |
|---|---|
| Schalter/Grenzen | PLANER_AN/AGGREGATE AUS, 40 Mio, 1 Mio, 372 Tage, nur „ersetzen“, Rangfolge |
| V1 | Ruhezeit (8 h ⇒ gesetz), rot ohne Konflikt; Abwesenheit (Besetzung besser); Qualifikation am Dienst |
| V2 | kein Rangvorteil ⇒ keine Änderung; Rangvergleich mit null |
| V3 | angeheftet; unlesbare Karte; Vergangenheit, **heute nie**, morgen ja; abgeschlossener Monat; Bestand wörtlich unverändert |
| V4 | Folgebefund Ruhezeit und Nachtfolge verworfen; Qualifikation bleibt erfüllt (Abgleich `neuer_befund`); Alleindienst |
| V5 | zwei Änderungen, eine Ersatzperson; gleicher Tag/Dienst; mitgelöst |
| V6 | Abgleich mit 27 Verfälschungen (u. a. `vorwert`, `dublette`, `bestand`, `kennung`, `wirkung`, `form` für startwert/aufwand/nichtBewertet/Zähler, `tag`), belegt/angeheftet/`nachpruefung`; ungültige Eingaben; Aufwand |
| V7 | Positivliste, Kennungen, Personenkennung nur in von/nach |
| V8 | Determinismus, Startwert, eingefrorene Eingabe, Monats-/Jahreswechsel, 29.02.2028, Zeitumstellung März 7 h und Oktober 9 h (beide gesetz) |
| A1 | Zählregeln je Richtung × Ereignis (höchstens×frei, mindestens×Dienst, unbekannt wirken; höchstens×Dienst, mindestens×frei nicht), Abgleich `vorgabe`; Muss „mindestens“ ⇒ keine Änderung, Abgleich `vorgabe`; Geltung für andere Person wirkt nicht; Soll ⇒ Soll null; Blockregel |
| A2 | Einstellung 10: Ersatz mit 10,5 h nie vorgeschlagen, 10,5 h als Konflikt (gesetz); Einstellung 12: 11,5 h muss, 8 h gesetz; Ersatzruhe gesetz |
| A3 | `ausgleichszeitraum` immer ausgewiesen; Dienst über 10 h für Ersatz ⇒ keine Änderung |
| B3 | Sonntagsfrei am letzten Sonntag des Jahres (Umgebung bis 03.01.2027): Änderung mit Grund sonntagsfrei, nicht mitgelöst |
| B5 | (a) Posten mit Pool ⇒ keine Änderung, Abgleich `nachpruefung`; (b) nur Umgebungsprüfung; (c) nur „Befund weg“; (d) nur Nachprüfung (Feiertag 03.10., Ersatzruhetag außerhalb der Umgebung) |
| B7 | Ergebnis unabhängig von Einsprüngen, Springerpool, Teilzeitkennzeichen |

### Mutationen (je einzeln, danach zurückgesetzt; Werkzeug im Scratchpad)

Erster Stand (9fbc660e): 22 Mutationen, 15 getötet. Nach der Nachbesserung #621 (6b03de75, 25 Mutationen): 22 getötet, 3 überlebend. Delta-Review (5 weitere zu Zählregeln beim Entfernen): **5 getötet.** Überlebend insgesamt 3, davon B5-M5 und B6 gleichwertig.

| Nr. | Mutation | Ergebnis |
|---|---|---|
| A1a | Muss-Vorgabe beim Entfernen ignoriert (Schleife) | rot: A1 |
| A1b | Abgleich: Vorgabe beim Entfernen ignoriert | rot: A1 |
| A1c | Soll beim Entfernen als bewertet gezählt | rot: A1 |
| A2a | Prüfstand ohne 11-h-Untergrenze | rot: A2 (2 Tests) |
| A2b | Ruhezeit immer muss | rot: 4 Tests (V1, V8, A2) |
| A2c | Ruhezeit immer gesetz | rot: A2 Einstellung 12 |
| A2d | Ersatzruhe als muss | rot: A2 Ersatzruhe |
| A2e | Sonntagsfrei immer muss | rot: B3 |
| A3a | Tagesgrenze über 10 h neutral | rot: A3 |
| A3b | Ausgleichszeitraum nicht ausgewiesen | rot: A3, V6 |
| B3a | Auslöser in der Umgebung statt im Prüfzeitraum gesucht | rot: B3 |
| B3b | Rang/Neubefund nur über die Umgebung | rot: B3 |
| B4a–c | Abgleich: startwert / aufwand / Dubletten in nichtBewertet ungeprüft | rot: V6 (je) |
| B5-M2 | neuer Befund (Schleife) ignoriert | rot: B5(b), A3 |
| B5-M3 | „Befund weg“ (Schleife) ignoriert | rot: B5(c) |
| B5-M4 | Nachprüfung (Schleife) ignoriert | rot: B5(a), B5(d) |
| B5-M5+ | `verdraengt` in Schleife und Abgleich **und** Verdrängung in `nachpruefen` (planer.mjs, nur für den Lauf) entfernt | rot: B5(a) |
| B7 | bewertete statt neutrale Reihenfolge | rot: B7 |
| NIE | nur strikter Rang ohne „nie schlechter“ | rot: V6 (`wirkung`) |
| C5 | heute zugelassen | rot: V3 |
| D1 | alter Stand: nur Zählregel „mindestens“ wirkt beim Entfernen | rot: A1 (Delta) |
| D2 | Ausnahme „mindestens“ × frei entfernt | rot: A1 (Delta) |
| D3 | Ausnahme „höchstens“ × Dienst entfernt | rot: A1 (Delta) |
| D4 | Dienst nur über die Kennung erkannt (nicht Kürzel/Name) | rot: A1 (Delta) |
| D5 | „höchstens“ × frei als nicht verletzbar | rot: A1 (Delta) |

Überlebend, begründet:

| Nr. | Mutation | Begründung |
|---|---|---|
| B5-M1 | strikter Rang / „nie schlechter“ in der Schleife entfernt | Mit „kein neuer oder höher eingestufter Befund“ und „Befund des Grunds weg“ ist der Rang in jedem gebauten Fall schon strikt besser; er entscheidet nur die Wahl zwischen Kandidaten (Entscheidung 6). Die Regel ist im Abgleich getötet (NIE). |
| B5-M5 | `verdraengt` (Schleife) allein entfernt | Nicht erreichbar: Ein Ersetzen tauscht eine manuelle Einteilung gegen eine manuelle; die Postenbesetzung zählt beide gleich. Die strengere Prüfung liegt in `nachpruefen` (Zwischenstand ohne die alte Einteilung, C9); entfernt man beide, wird B5(a) rot (B5-M5+). |
| B6 | Ersatzruhe der entfernten Person nicht geprüft | **Gleichwertig:** Entfernen kann die gierige Zuordnung nie verschlechtern (Beweisskizze in Entscheidung 9). Die Prüfung bleibt als fail-closed-Schicht. |

### Offen / folgt

- **PR-B Übernahme mit Überschreiben** (umgesetzt, Abschnitt „PR-B Übernahme (Server)“ unten): Verallgemeinerung von Vorwert/Rückgängig in `planer-uebernahme.mjs` (heute nur Vorwert null/„-“), Basis-Fingerprint, `verbesserungAbgleich` vor dem Schreiben auf dem echten Stand, einzelne Änderungen, freigegebener Monat, Provenienz „vorgeschlagen von CENTRIC, übernommen von …“, Protokoll (abgelehnt/angenommen/Variante, wer bestätigt). **Pflichten für PR-B:** Rangabbildung (Entscheidung 4) und Ausweisung des nicht Bewerteten (Entscheidung 7) aus dieser Datei übernehmen, keine eigene Logik; Übernahme nur, wenn alle verbindlichen Stufen bewertet oder ausdrücklich als „nicht bewertet“ bestätigt sind (`ausgleichszeitraum` ist es immer), sonst fail closed; Ruhezeit-Ausnahme nur mit belegter Grundlage samt Voraussetzungen/Ausgleich; Ergebnis nur an Leitung/Planung.
- **PR-C Oberfläche** und der Weg „eigenen Plan trotzdem“ über `bestaetigungen.mjs` (Sammelbestätigung 4.3).
- Weitere Änderungstypen (Tauschen, Verschieben), Teilverbesserung am Dienst, Fensterauswertung der Vorgaben beim Entfernen statt pauschal fail closed (A1; Delta C2: heute sperrt jede wirkende Muss-Musterregel alle Ersetzungen der Person, obwohl z. B. `montagFrei`, `hoechstensFolge`, `verbotenFolge` mit Diensten durch Entfernen nicht verletzt werden können — Eingrenzung je Musterart folgt), Ersetzen auf Posten mit Pool (C9).
- **Vorbestehend, außerhalb dieses PR (OFFEN):** `einstellungen.ruhezeit` unter 11 h ist keine belegte Ausnahme; die Planprüfung (`pruefen`, `ruhezeitStufe`) behandelt sie heute als Grenze. Braucht ein eigenes Datenmodell (Grundlage Gesetz/Tarif/BV, Voraussetzungen, Ausgleich). Ausgleichszeitraum § 3 ArbZG wird nirgends im Verbessern bewertet.

### Betreiberentscheidungen offen

1. ~~Dürfen bereits **veröffentlichte** Einteilungen geändert werden, und mit welcher Benachrichtigung?~~ Entschieden 2026-11-28 (b), umgesetzt in PR-B (siehe unten).
2. ~~**Provenienz:** Rolle oder Person, Sichtbarkeit (Beschäftigte, BR), Aufbewahrung.~~ Entschieden 2026-11-28 (c, d), umgesetzt in PR-B; Aufbewahrung der Änderungseinträge folgt den bestehenden Fristen.
3. **Varianten:** mehrere Änderungslisten zur Auswahl oder eine.
4. Sicht von SV/BR auf die Änderungsliste (heute: nur Leitung/Planung).
5. „Deutlich besser“ / Stabilitätsgewicht (Preis einer Änderung über den strikten Vorteil hinaus).
6. Datenmodell für Ruhezeit-Ausnahmen (§ 5 Abs. 2, § 7 ArbZG) und für den Ausgleichszeitraum.

### Risiken für den Review

- Algorithmik: überlappende Schutzschichten (Tabelle oben); Befundgleichheit über `art|datum|ref` (Kennungen hängen am Zeitraum, daher Umgebung UND Prüfzeitraum); Ersatzruhe ± 55 Tage für die Ersatzperson nur über `planbefundeNeu`, für die entfernte Person über B6 (Beweisskizze, kein roter Fall möglich); A1 bei Block-/Musterregeln pauschal fail closed (kann sinnvolle Änderungen verhindern); Abstufung Sonntagsfrei konservativ (Entscheidung 15); Laufzeit (Entscheidung 12).
- Rechtsstufe: Abbildung je Art in `stufeVon`; Sonntagsfrei und Sperre lesen dafür das Feld `schwere`, das dort genau `verletzt` bzw. `gesetzlich` trägt.
- Datenschutz: Personenkennungen, Gründe besonderer Kategorien, personenbeziehbare Zählwerte — nur Leitung/Planung.
- Laufzeit: je Konflikt bis zu vier Planprüfungen von Umgebung und Monat mit Gesetzesstand; durch das Budget begrenzt, nicht gemessen.

## PR-B Übernahme (Server)

Basis: `integration/release-v4` (06c19a6b, enthält #612–#621). Keine Oberfläche (PR-C), kein Deploy; `PLANER_AN`/`PLANER_AGGREGATE_AN` bleiben AUS, Rechenbudget (40 Mio Personentage / 1 Mio Personenprüfungen / 372 Tage) unverändert. `planer.mjs`, `befunde.mjs`, `fachpruefung.mjs`, `einsatz.mjs` unverändert. Status WP-I9 bleibt BLOCKED bis PR-C.

### Betreiberentscheidungen 2026-11-28 (umgesetzt, nicht abgeschwächt)

| | Entscheidung | Umsetzung |
|---|---|---|
| a | Rückgängig: Monatsende + 7 Tage, ≤ 10 je Betrieb, einmalig, auf dem AKTUELLEN Stand neu geprüft, spätere unabhängige Änderungen nie überschrieben, nach Wiederherstellung nicht mehr anwendbar | Datensatz im bestehenden Feld `planerRueckgaengig` (NUR_SERVER, Muster #614), Art `verbessern-uebernahme`; Rücknahme nur, wenn JEDER Schlüssel genau seinen Nachher-Wert hat; Datensatz im selben Schreiben entfernt; `betriebWiederherstellen` verwirft das Feld (auch für Planvorschlag-Datensätze) |
| b | Entwürfe ohne automatische Benachrichtigung; veröffentlichte Einteilungen nie automatisch geändert oder neu veröffentlicht; Änderung nur über den kontrollierten Entwurfsweg; Mitteilungen nur über eigene Änderungen | `monat-veroeffentlicht` (Hinweis `entwurfsweg`) für Liste, Übernahme und Rücknahme, nichts geschrieben; `mitteilungen.versandt: false`; kein Mitteilungsversand gebaut (PR-C/Betreiber) |
| c | Herkunft nachvollziehbar; bestätigende Person über stabile Benutzerkennung, keine Klarnamen; Beschäftigte ohne zusätzliche Rechte | `herkunft`, `variante`, `uebernommenVon` (Kennung) je Änderungseintrag; Modulprotokoll mit `von` (Kennung), `rolle`, `variante`, `vorgang`; Sichten und Auskunft siehe unten |
| d | BR/SV ohne Rechteerweiterung, BR-Personensicht aus | Wege nur Leitung/Planung; Modul „planer“ für den Betriebsrat weiter ausgefiltert (`branchenmodule.mjs`); BR/SV sehen an Änderungseinträgen nur die Standardfelder (`AENDERUNG`) |
| e | Vorschlag nur bei belegtem Vorteil, nie verschlechtern, nur Leitung/Planung | Übernahme rechnet Bestand, Regeln und Rang am Server neu (`verbesserungNachrechnen`); Antworten nur an Leitung/Planung |

### Wege (`server/lib/planer-verbessern-aktion.mjs`, Registrierung `server/funktionen/daten.mjs`)

| Weg | Rumpf (Positivliste) | Ergebnis |
|---|---|---|
| `POST /api/planer-verbessern` | `{ ym }` | `planVerbessern` auf dem ROHEN gespeicherten Bestand mit `heute = betriebstag(Serveruhr)`; Liste im Arbeitsspeicher gehalten (`vv-…`, 24 h, Besitzer Raum + Betrieb + Person, ≤ 5 je Besitzer mit Verdrängung der ältesten eigenen, ≤ 30 bzw. 5000 Änderungen je Raum, ≤ 2000 bzw. 50000 gesamt). Antwort: Kennung, Änderungen (Index, Kennungen, Grund, Wirkung als Zähler), Zähler, `nichtBewertet`, `aufwand`, `ungeprueft`, `konflikteAbgeschnitten`, `mitteilungen: { versandt: false }` |
| `POST /api/planer-verbessern-uebernahme` | `{ vorschlag, auswahl: [Index], bestaetigt }` | ohne `bestaetigt: true` nur Prüfung (nichts geschrieben); mit: unter der Raumsperre auf frisch gelesenem Rohstand Abschluss, Veröffentlichung, Planer-Sperre, Benutzer, Tage nach heute, Basis-Fingerprint, `verbesserungNachrechnen` für genau die Teilmenge, dann EIN `bestandSchreiben` (erwarteter Stand): Patch, Änderungseinträge, Protokoll (`verbessern-uebernommen`, für nicht Gewähltes `verbessern-abgelehnt`), Rückgängig-Datensatz |
| `POST /api/planer-verbessern-rueckgaengig` | `{ uebernahme, bestaetigt }` | ohne Bestätigung nur Prüfung; mit: exakte Vorwerte zurück, Protokoll `verbessern-rueckgaengig`, Datensatz entfernt. Nur die Rechte (keine Planer-Freigabe, wie C-4) |
| `POST /api/planer-verbessern-ablehnen` | `{ vorschlag }` | `verbessern-abgelehnt` (Anzahl, Zeitraum) atomar ins Protokoll, Liste entwertet. Nur die Rechte |

- **Rechte:** dieselbe Prüfung wie die Übernahme (`planerAktionErlaubt`: Leitung/Planung mit `plan.edit.all`, nie Demo, nie Sicherungsschlüssel; Kundenrolle, Schichtverantwortung, Betriebsrat, Beschäftigte 403). In `daten.mjs`: Rolle → Bremse „schreiben“ → Aktion → Spur ohne Person/Tag/Namen. `kontext` nur aus Sitzung, Serveruhr und Schalter (`kontextAus`).
- **Fail closed:** `PLANER_AN` aus ⇒ Liste und Übernahme `planer-nicht-freigegeben` vor jedem Lesen und Rechnen; Pause, Planer-Schalter, Hauptschalter, Mitbestimmungsfrage, Modus über `planerSperre` (aus `planer-uebernahme.mjs`, jetzt exportiert). Unbekannte Felder (`aenderungen`, `wirkung`, `basis`, `freigabe`, `rolle`, `demo`, …) 400. Engine-Fehler werden auf feste Kennungen abgebildet (`verbesserung-abgelehnt` mit Prüfkennung aus einer Werteliste, `aufwand-erschoepft`, …), nie ein Text des Kerns.
- **Schreiben:** dieselben Hilfen wie die Planvorschlag-Aktion (`planerSchreiben`, `planerProtokoll`, `planerAenderungen`, aus `planer-aktion.mjs` exportiert): Gestaltprüfung, EIN `bestandSchreiben` mit erwartetem Stand, 409 `konflikt`, bei Ausnahme Nachlesen über ein Merkmal. Mehrfachklick: Laufmarke vor dem ersten `await` und Zustand der Liste unter der Raumsperre.

### Entscheidungen und Annahmen dieses Schritts

1. **Stabile Benutzerkennung = Personenkennung der Sitzung** (`sitzung.person`, Kennungsmuster `/^[A-Za-z0-9_.-]{1,64}$/`, Person im Betrieb vorhanden). Die Sitzung trägt sonst nur `name` (Klarname, ausgeschlossen), `konto` (aus dem Zugangscode abgeleiteter Ablageschlüssel, kein Protokollwert) und bei Kontositzungen `herkunft.accountId` (betriebsübergreifende Kennung, im Betrieb unnötig). **Ohne Personenkennung: fail closed** — das betrifft Zugänge ohne Person: Selbststart-Leitungs-/Planungscodes (`starten.mjs`, `person: null`) und Altcodes; Kontositzungen tragen immer eine Person. (`benutzerkennung-fehlt`, alle vier Wege), weil die Betreiberentscheidung c die bestätigende PERSON nachvollziehbar verlangt; eine Rolle allein genügt nicht. Restrisiko: Eine Personenkennung, die selbst einen Namen enthält, wäre ein Klarname — Kennungen vergibt die Anwendung; nicht weiter geprüft.
2. **Rang am Server (Delta C4):** neue Engine-Funktion `verbesserungNachrechnen(m, ym, aenderungen, { heute })` in `planer-verbessern.mjs`: derselbe Bestandsabgleich wie `verbesserungAbgleich` (jetzt gemeinsamer Kern `bestandAbgleich`), aber Änderungen OHNE `wirkung` (mit `wirkung`: `form`), gemeinsam für die ganze Teilmenge (Wechselwirkungen), und am Ende der Rangvektor vorher/nachher über die vereinigte Umgebung mit derselben Abbildung wie im Lauf (`stufeVon`, `rangUmgebung`, Vorgabenbefunde, Verteilung) neu gerechnet; „nie schlechter, strikt besser“, sonst `wirkung`. Vorgaben-Budget erschöpft ⇒ `aufwand` (fail closed). Kosten doppelt angemeldet. Die Antwort trägt diese Server-Wirkung; die gehaltene Wirkung wird nur angezeigt.
3. **Nicht bewertet (Review #623 C6):** Schreiben verlangt zusätzlich zu `bestaetigt: true` das eigene Feld `nichtBewertetBestaetigt: true` (sonst 409 `bestaetigung-fehlt` mit der Liste `nichtBewertet`; nicht Boolean: 400). Kein API-Bruch: Es gibt noch keinen Client. **Pflicht für PR-C:** Die Oberfläche zeigt `nichtBewertet` (`ausgleichszeitraum`, `wunsch` immer) vor der Bestätigung und setzt das Feld nur nach ausdrücklicher Bestätigung. Weist die Nachrechnung der Teilmenge etwas zusätzlich als nicht bewertet aus: `nicht-bewertet-unbestaetigt` (409), fail closed.
4. **Für Beschäftigte sichtbare Tage (Review #623 A1):** Maßgeblich ist nicht nur `freigegebeneMonate`, sondern die Sicht der Beschäftigten: `istEntwurfstag` (`planfreigabe.mjs`) — ein Tag nach heute ist nur Entwurf, wenn die Planfreigabe im Betrieb WIRKT (`planFreigabeAktiv`: Pflicht oder mindestens ein freigegebener Monat) UND sein Monat nicht freigegeben ist. Geprüft tagesgenau für jeden zu ändernden Tag (Übernahme, Rücknahme; beim Erzeugen alle Tage des Monats), bei Übernahme und Rücknahme unter der Sperre auf dem frisch gelesenen Stand (`vorschlagBasis` enthält `freigaben` nicht). Absagen: `monat-veroeffentlicht` (Monat freigegeben, Hinweis `entwurfsweg`) und `plan-sichtbar` (Betrieb nutzt die Planfreigabe nicht, Hinweis `planfreigabe`). Ein „gemischter“ Monat kommt im Datenmodell nicht vor (Freigabe je Monat); Tage bis heute sind ohnehin gesperrt. **Folge, ehrlich benannt:** Für Betriebe ohne Planfreigabe-Nutzung (keine Pflicht, kein freigegebener Monat) ist Verbessern praktisch gesperrt, bis sie die Planfreigabe nutzen — **Betreiberentscheidung offen**, ob solche Betriebe anders behandelt werden sollen (hier nicht entschieden). Ablehnen schreibt nur das Protokoll und ändert keinen Tag; dort keine Sichtprüfung (bewertet, nicht nötig).
4a. **Rücknahme: warnen, nicht sperren (Review #623 B1):** Die Rücknahme stellt den Ausgangsstand her — also auch den Konflikt, den der Server als schlechter bewertet hatte; spätere unabhängige Änderungen an anderen Schlüsseln können weitere Befunde ergeben. Prüfung (VOR der Bestätigung, Antwort ohne `bestaetigt`) und Ergebnis tragen deshalb `warnung: { befunde: { gesetz, qualifikation, muss, sonstige, nichtBewertbar } | null, unterbesetzt: [...] | null, vollstaendigBewertbar: false, nichtBewertet: ["ausgleichszeitraum", "wunsch"] }`. Umgesetzt nach dem Betreiberauftrag 2026-11-28 zu B1 (Delta-Review #623: die erste Fassung zählte nur Befunde mit dem Datum der Datensatztage und übersah z. B. den Ruhezeitbefund am Folgetag) in `verbessernNeueBefunde` (`engine/planer-verbessern.mjs`):
   1. **Prüfbereich vorher UND nachher gleich:** je wiederhergestellter Ersetzung die Umgebung wie im Lauf (Tag ± R, R aus `maxFolge`/`maxNachtFolge`, mindestens 7, ganze Kalenderwoche ⇒ Folgetage, Monats- und Jahreswechsel), vereinigt über alle Paare; der jetzige Stand (vorher) und der Stand mit der Rücknahme (nachher) werden über GENAU denselben Bereich geprüft (Kennungen hängen am Bereich).
   2. **Personen:** alle Personen der Umgebung — die wiederhergestellte, die frei werdende und Dritte am selben Dienst/Tag (Besetzung, Qualifikation, Fachkraftquote, vorbehaltene Aufgabe sind Befunde am Dienst).
   3. **Ersatzruhe:** für beide betroffenen Personen in jeder Monatsansicht, die den Tag lesen kann (± 111 Tage wie `planbefundeNeu`).
   4. **Fachliche Identität statt Datum:** Art + Person/Bezug + Bezugstag (bei Ruhezeit/Folge der spätere Dienst) + Regel/Bezug; Ersatzruhe als Art + Person + Tag (gleich aus Umgebung und Monatsrechnung ⇒ keine Doppelzählung).
   5. **Nur tatsächlich neu:** gezählt wird eine Identität höchstens einmal, und nur wenn sie vorher fehlte oder in niedrigerer Stufe stand.
   6. **Stufen:** gesetz, qualifikation, muss (auch Muss- und ungeprüfte Vorgabenbefunde der wiederhergestellten Einteilung), sonstige (Konflikte ohne Rechtsstufe: Besetzung, Urlaubsobergrenze …), nichtBewertbar (Dienst über 10 h ohne belegte § 7-Regelung, Ist-Daten offen, Zähl-/Block-/Musterregel beim Freiwerden der Ersatzperson — nur pauschal bewertbar —, erschöpftes Vorgaben-Budget). `null` = gar nicht bewertbar. Ausgleichszeitraum und Wunsch sind nie bewertet; die Warnung trägt deshalb immer `vollstaendigBewertbar: false` und behauptet nie „unbedenklich“. Im Rohstand gibt es keine gekürzten Ist-Daten (`istdaten` entsteht nur in einer gefilterten Sicht, die der Kern ablehnt: `null`).
   7. **Warnen, nicht sperren.**
   8. **Schwere (Delta-Review #623 D1):** Konflikte ohne Rechtsstufe werden auch dann als neu gezählt, wenn nur ihre Schwere steigt (z. B. Unterbesetzung warn → danger).
   Tests (Engine): d/d+1 (genau ein neuer Verstoß, ohne Folgetag keiner), 31.12./01.01., neues Ersatzruheproblem, Freiwerden unter „höchstens N freie Tage“ und Blockregel, Dienst über 10 h, Qualifikation am Dienst (Dritte), unverändert ⇒ 0, gekürzte Ist-Sicht ⇒ null; (Aktion): Folgetag über den echten Weg (Qualifikationsfall, Spätdienst → Frühdienst), Prüf-Antwort vor der Bestätigung, einmalig/bereits verwendet (404), unverändert. Gesperrt wird nicht: Betreiberentscheidung a verlangt „auf dem aktuellen Stand neu geprüft“ und „nie spätere Änderungen überschreiben“ — beides gilt; eine Sperre würde den Menschenstand unwiederbringlich machen. Nur Zahlen, keine Personen.
4b. **Kleinere Punkte (Review #623):** Ablehnen an der Protokollgrenze `protokoll-voll` (nicht mehr über die Grenze hinaus, C1); eine während des Wartens verdrängte Liste meldet `vorschlag-unbekannt` (D1); `listeHolen` vergleicht den Betrieb der Sitzung (`mandantId`) vor allem anderen (D2); Aufbewahrungsbericht nennt beide Arten von Rückgängig-Datensätzen, die Zehnergrenze je Betrieb gilt GEMEINSAM für Planvorschlag- und Verbessern-Datensätze (D3); `__proto__` im Rumpf ist ein unbekanntes Feld (D4). UI-Texte (`src/lib/planer-oberflaeche.js`, nur Texttabelle) für alle neuen Kennungen; der Drift-Test in `intelligence-planer-uebernahme-ui.test.js` liest jetzt auch `planer-verbessern-aktion.mjs`.
5. **Rückgängig verallgemeinert** (`planer-uebernahme.mjs`: `ersetzenAnwenden`, `ersetzenRueckgaengigPruefen`, `ersetzenRueckgaengigAnwenden`, `ersetzenZustand`; der strenge Planvorschlag-Leser `rueckLesen` bleibt unverändert), siehe nächster Abschnitt.
6. **Ablehnung:** eigener Weg für die ganze Liste; bei einer Übernahme zählen die nicht gewählten Indizes als abgelehnt (zweiter Protokolleintrag im selben Schreiben). Protokolleinträge tragen `vorgang` (Kennung der Liste bzw. des Datensatzes), damit Übernahme, Ablehnung und Rücknahme zusammen nachvollziehbar sind.
7. **Planvorschlag-Liste (`/api/planer-rueckgaengig-liste`)** nennt nur noch Datensätze der Art `planer-uebernahme`; der Planvorschlag-Weg lehnt Verbessern-Datensätze ohnehin ab (`rueckgaengig-ungueltig`), der Verbessern-Weg Planvorschlag-Datensätze (`rueckgaengig-unbekannt`). Eine Liste der Verbessern-Datensätze für die Oberfläche folgt mit PR-C.

### Rückgängig: Schlüsselpaar, exakte Vorwerte, Beweis „unverändert seit Übernahme“

Eine Ersetzung schreibt genau zwei Schlüssel in EINEM Patch (`patchAnwenden`, nur `abweichungen`, nie ganz überschrieben): `von|Tag`: D → „-“ und `nach|Tag`: fehlt/„-“ → D. Der Datensatz speichert je Schlüssel `{ schluessel, vorher, nachher }` in fester Paarfolge; `vorher` ist exakt: `null` = Schlüssel fehlte (die Rücknahme ENTFERNT ihn, die Schichtfolge greift wieder), „-“ = ausdrücklich frei, sonst der Dienst. Dazu `zustand` = SHA-256 über Art, Monat und alle (Schlüssel, Vorwert, Nachwert); der Leser verlangt Paarform (von: Dienst → „-“, nach: fehlt/„-“ → derselbe Dienst, gleicher Tag) und passenden Zustand, sonst `rueckgaengig-ungueltig`. **Einordnung (C4):** Der Zustand ist eine Prüfsumme gegen kaputte oder unvollständige Datensätze, KEIN Schutz gegen gezielte Fälschung (kein Geheimnis im Hash); er schützt nur zusammen mit NUR_SERVER (Feld nie aus der Anfrage, `bestand-anlegen` verwirft) und der Rückfüllung beim PUT.

**Behauptung:** Eine Rücknahme überschreibt nie eine Änderung, die nach der Übernahme an einem ihrer Schlüssel gemacht wurde. **Begründung:** (1) Die Rücknahme liest den Bestand unter der Raumsperre frisch und schreibt mit diesem Stand als erwartetem Stand (sonst 409) — zwischen Prüfung und Schreiben ändert sich nichts. (2) Geprüft wird je Schlüssel `hat(ab, k) && ab[k] === nachher` (der Nachwert ist nie `null`); jede spätere Änderung des Schlüssels — anderer Wert, „-“, Entfernen — macht die Bedingung falsch, und ein abgelehnter Schlüssel lehnt die ganze Rücknahme ab. (3) Der Patch nennt nur die Schlüssel des Datensatzes; andere Schlüssel bleiben. (4) Derselbe Wert nach einer späteren Änderung (A → B → A) ist vom Stand nicht unterscheidbar und gilt als unverändert — der Plan ist dann derselbe, nichts Späteres geht verloren. Tests: `von` geändert, `von` gelöscht, `nach` geändert — je abgelehnt, nichts geschrieben, Datensatz bleibt.

### Sicherung und Wiederherstellung

`betriebWiederherstellen` (`sicherungen.mjs`) holte bisher alles außerhalb `VOLL_BETRIEB` aus dem AKTUELLEN Stand — also auch `planerRueckgaengig`, während `abweichungen` aus der Sicherung kamen. Ein Datensatz aus der Zeit vor dem Rückspiel hätte so auf den zurückgespielten Plan gepasst, sobald die Sicherung nach der Übernahme entstand (Schlüssel = Nachwerte). **Jetzt verwirft die Wiederherstellung das Feld ganz** (beide Arten). Test: Sicherung vor UND nach der Übernahme, Wiederherstellung, Rücknahme mit und ohne Bestätigung `rueckgaengig-unbekannt`, nichts geschrieben. Restrisiko: Eine raumweite Wiederherstellung durch den Betreiber (`werkzeug/ablage-sicherung.mjs`, ganzer Bestand) bringt Datensätze zusammen mit genau dem Plan zurück, zu dem sie gehören; dort greift weiter die Prüfung „unverändert seit Übernahme“ (Betreiberweg, nicht geändert).

### Entwurfsweg für veröffentlichte Monate (bestehende Funktion, nicht neu gebaut)

1. Die Leitung nimmt die Freigabe des Monats zurück (`PUT /api/bestand`, `freigaben` ohne den Monat; nur `org.edit`, RECHTEMATRIX Zeile „Planfreigabe“, WP-23b; der Server vermerkt die Rücknahme im Betriebsprotokoll und rastet die Pflicht ein).
2. Der Monat ist wieder Entwurf: Verbessern-Liste, Prüfung und Übernahme wie oben.
3. Ausdrückliche erneute Freigabe durch Leitung/Planung (`plan.publish`).

Kehrseite (offen, Betreiber/PR-C): Nach der Rücknahme der Freigabe sehen Beschäftigte die Tage des Monats nach heute nicht mehr (Entwurfsfilter, RECHTEMATRIX ²⁷: „Ob ein Monat nach der Rücknahme … wieder Entwurf wird, ist fachlich offen“). Einen Entwurf NEBEN einem sichtbar bleibenden veröffentlichten Stand gibt es im Datenmodell nicht. Mitteilungen an Beschäftigte bei der erneuten Freigabe (nur die eigenen Änderungen, ohne Gründe, ohne Daten anderer) sind nicht gebaut.

### Provenienz, Protokoll, Sichten

- Änderungseinträge (`aenderungen`, bestehendes Format `id, personId, datum, von, nach, zeit, vorlauf, quelle`) je Schlüssel: `quelle: "planer-verbessern"` bzw. `"planer-verbessern-rueckgaengig"`, dazu `herkunft: "centric-verbessern"` (vorgeschlagen von CENTRIC, Verbessern), `variante: "standard"`, `uebernommenVon: <Kennung>`. Kein Grund, keine Wirkung, kein Name.
- Sichten: Leitung/Planung vollständig; Betriebsrat und Schichtverantwortung nur die Standardfelder (`AENDERUNG`-Positivliste, `sicht.mjs`) — keine Herkunft, keine Kennung; Beschäftigte bekommen keine Änderungseinträge (`WEG`). Art.-15-Auskunft: eigene Änderungseinträge mit Herkunft, aber ohne `uebernommenVon` (`auskunft.mjs`). Begründung (C3): Die Kennung der bestätigenden Person ist eine Angabe über eine DRITTE Person; nach EuGH C-579/21 („Pankki S“) umfasst das Auskunftsrecht grundsätzlich nicht die Identität der Beschäftigten, die die Daten verarbeitet haben. **Kehrseite (offen, Betreiber-/Rechtsfrage):** In der Auskunft der bestätigenden Person selbst fehlen damit auch ihre eigenen `uebernommenVon`-Einträge und die Protokoll-`von`-Einträge (Modulprotokoll ist ohnehin nicht Teil der Auskunft).
- Modulprotokoll (`modul: "planer"`): `verbessern-uebernommen`, `verbessern-abgelehnt`, `verbessern-rueckgaengig` mit genau `modul, art, am, von (Kennung), rolle, variante, anzahl, zeitraum, vorgang` — nie Person|Tag, Namen, Gründe („schutz“, „einschraenkung“ …). Betriebsrat: Modul „planer“ weiter ausgefiltert; Beschäftigte/Schichtverantwortung: kein Protokoll.

### Laufzeit

Gemessen lokal (Windows, Node 24, ein Prozess, synthetisch; Skript im Scratchpad, nicht im Repo): Betrieb mit **80 Personen**, Dezember voll belegt (F/F/S/S/N/-/- rotierend, Bedarf je Dienst), dazu 2 bzw. 8 gebaute Ruhezeitkonflikte.

| Fall | Konflikte gefunden | untersucht | `ungeprueft` | Aufwand verbraucht | Laufzeit `planVerbessern` |
|---|---|---|---|---|---|
| 80 P., 2 gebaut | 82 | 1 (unverändert, kein freier Ersatz im voll belegten Plan) | 81 | 906 134 von 1 000 000, `ausgeschoepft: true` | 1,17 s |
| 80 P., 8 gebaut | 89 | 1 | 88 | 906 134, `ausgeschoepft: true` | 0,94 s |
| (Vorlauf mit konfliktreicher Rotation) | 423 | 1 | 422 | 906 134, `ausgeschoepft: true` | 1,49 s |
| Prüfbetrieb der Aktion (5 + 7 Personen, 2 Konflikte) | 4 | 4 | 0 | — | rund 0,25 s |

Ehrliche Lesart: Das Budget (1 Mio Personenprüfungen, unverändert) reicht bei 80 Personen für **einen** Konflikt je Lauf (die Schlussprüfung ist vorab reserviert), der Rest wird `ungeprueft` ausgewiesen, Laufzeit rund 1–1,5 s synchron im Anfrageprozess. Der Weg bricht nie mitten im Schreiben ab: gerechnet wird vor dem Schreiben; die Übernahme rechnet `verbesserungNachrechnen` (doppelt angemeldete Schlusskosten) ebenfalls vor dem einen Schreibvorgang. `verbesserungNachrechnen` bei 80 Personen ist **ungemessen** (der Messbetrieb lieferte keine Änderung); nach der Kostenformel liegt es in derselben Größenordnung wie die Schlussprüfung. Ein großer Betrieb mit vielen Konflikten bekommt also nur sehr kleine Listen; eine Zeitgrenze (statt nur der Aufwandsgrenze) und ein Abbruch außerhalb des Anfrageprozesses sind vor der Freigabe von `PLANER_AN` offen.

### Tests (`pruefungen/intelligence-planer-verbessern-aktion.test.js`, 34 Tests; Engine-Ergänzungen in `intelligence-planer-verbessern.test.js`, 3 Tests)

| Gruppe | Inhalt |
|---|---|
| 0 | `PLANER_AN` im Code AUS; Liste mit zwei Ersetzungen nur Kennungen/Zähler, keine Namen, kein Person\|Tag, nichts geschrieben |
| 1 | Planer aus: nichts gerechnet (Zähler `planVerbessern` und `verbesserungNachrechnen`), nichts geschrieben; gehaltene Liste nach dem Ausschalten nicht übernehmbar; Rücknahme und Ablehnung gehen; Planer-Schalter im Betrieb aus |
| 2 | Rollenmatrix (Leitung, Planung ja; SV, Beschäftigte, BR, Kundenrolle, Demo-Leitung, Demo-Planung 403; ohne Sitzung 401) über alle vier Wege; Leitung ohne Personenkennung `benutzerkennung-fehlt`; Rumpf-Positivliste (u. a. `aenderungen`, `wirkung`, `basis`, `freigabe`, `rolle`, `demo`, `patch`, falsche Bestätigung) und ungültige Auswahl |
| 3 | veröffentlichter Monat (Liste, Übernahme mit/ohne Bestätigung, Rücknahme): `monat-veroeffentlicht` + `entwurfsweg`, nichts gerechnet/geschrieben, keine Mitteilung; vergangener Monat; Tag der Änderung inzwischen heute (Berlin 00:30); abgeschlossener Monat |
| 4 | Teilmenge (nur gewählte Schlüsselpaare, Rest als abgelehnt protokolliert, Nachrechnung mit genau der Teilmenge, Anheftungen byte-gleich, Prüfen schreibt nichts, zweiter Versuch `bereits-uebernommen`); Wechselwirkung (zwei je gültige Änderungen, gleiche Ersatzperson an Folgetagen: gemeinsam abgelehnt, einzeln übernommen); Rang am Server (verfälschte gehaltene Wirkung wirkt nie, Antwort = Server-Nachrechnung; Änderung ohne Auslöser abgelehnt); Basis geändert (Einteilung, Anheftung); Doppelklick; ETag-Konflikt und neuer Versuch; Fehler beim 1./2./3./4./6. Schreibzugriff: alles oder nichts |
| 5 | Vorwert „fehlte“ vs. „-“ exakt (Datensatz und Rückstand), einmalig, Protokoll; unabhängige Änderung je Schlüssel (von geändert, von gelöscht, nach geändert) abgelehnt; Frist (08.01.2027: 410) und Zehnergrenze mit Verdrängung; Sicherung vor/nach der Übernahme + Wiederherstellung: Datensatz greift nie; Zustandsnachweis (verfälschter Vorwert, verfälschtes Paar, Hash, halbes Paar), Kreuzung mit dem Planvorschlag-Weg und seiner Liste |
| 6 | Provenienz (Herkunft, Variante, Kennung, keine Namen) und Sichten (Beschäftigte, BR, SV ohne Herkunft/Kennung/Protokoll/Datensatz; Auskunft ohne Kennung Dritter); Ablehnen (Protokoll, Liste entwertet, keine Planänderung/Mitteilung, Schreibfehler: nichts); Mandantentrennung (anderer Raum, zweiter Betrieb im selben Raum mit gleicher Personenkennung); PUT mit mitgeschickten Rückgängig-Daten wirkungslos |
| 7 | Kalender: Liste im Dezember für Januar 2027 (Frist 07.02.2027), 29.02.2028 (Frist 07.03.2028), je Übernahme und Rücknahme bis zum Ausgangsstand |
| 8 (Review #623) | A1: Betrieb ohne Planfreigabe-Nutzung ⇒ Liste, Übernahme (mit/ohne Bestätigung), Rücknahme (mit/ohne) `plan-sichtbar`, nichts gerechnet/geschrieben; Freigabe genutzt ohne Pflicht: Entwurfsmonat erlaubt, freigegebener Monat gesperrt, Jahreswechsel (Januar nach der Liste freigegeben ⇒ gesperrt); B1: Warnung in Prüfung und Ergebnis der Rücknahme (Befunde je Stufe, Unterbesetzung, keine Personen); C6/M24: eigene Bestätigung des nicht Bewerteten, neu nicht Bewertetes; M20: Ablehnen während laufender Übernahme `uebernahme-laeuft`; C1: Ablehnen und Übernahme an der Protokollgrenze `protokoll-voll`; D1: während des Wartens verdrängte Liste `vorschlag-unbekannt`; D2: zweiter Betrieb im selben Raum unterscheidet abgelaufen nie von unbekannt, keine Laufmarke; D4: `__proto__` im Rumpf 400 |
| Engine | C1: Dienstart „Frei“ (Name) bzw. Kürzel „frei“ ⇒ „mindestens“ × frei verletzbar; `verbesserungNachrechnen` (Rang je Einzeländerung, `form` mit Wirkung und leer, beide gemeinsam, Wechselwirkung, ohne Auslöser, Tag heute) |

### Review #621 C1 (mitgenommen)

`zaehlregelWirktBeimEntfernen` gleicht das Ereignis zuerst gegen Kennung, Kürzel und Name der Dienstarten ab; trifft es eine Dienstart UND ist es „frei“, ist es mehrdeutig ⇒ verletzbar (fail closed). Vorher galt „frei“ immer als freier Tag, und „mindestens N freie Tage“ wurde mit einer Dienstart „Frei“ als nicht verletzbar übergangen.

### Mutationen (je einzeln, danach zurückgesetzt; Werkzeug im Scratchpad, Lauf der genannten Prüfdatei je Mutation)

Erster Lauf (Kopf d50499ea, Serie): M1–M17, 16 getötet, 1 überlebend (M13, gleichwertig); M18 brach wegen Speichermangels ab (ohne Ergebnis), danach Ausgangsstand per Skript geprüft. Nachbesserung Review #623: M18–M24 und N1–N8 **einzeln** (je Mutation Sicherung der Datei, Prüfsumme vor/nach — jeweils gleich —, ganze Aktionsprüfdatei, Wiederherstellung auch bei Fehler; danach Lauf der Prüfdatei auf dem Ausgangsstand grün): **14 getötet, 1 überlebend (M21, gleichwertig)**. Delta-Review #623 (Warnung): N9 (alte Fassung), N9b–N17 einzeln; alle getötet (N10 nach dem Fall des Reviewers). Gesamt 42 Mutationen, 40 getötet, 2 gleichwertig überlebend (M13, M21).

| Nr. | Mutation | Ergebnis |
|---|---|---|
| M1 | Veröffentlicht-Prüfung beim Erzeugen entfernt | rot: 3 (veröffentlichter Monat) |
| M2 | Veröffentlicht-Prüfung in der Übernahme entfernt | rot: 3 |
| M3 | Basis-Fingerprint nicht verglichen | rot: 4 (seit der Liste geändert) |
| M4 | Ergebnis der Nachrechnung ignoriert | rot: 4 (Wechselwirkung, Rang am Server) |
| M5 | Sitzung ohne Person gilt als Benutzer („null“) | rot: 2 (ohne Personenkennung) |
| M6 | nicht Gewähltes nicht als abgelehnt protokolliert | rot: 4 (Teilmenge) |
| M7 | Planer-Freigabe in der Übernahme nicht geprüft | rot: 1 |
| M8 | Vorwert „fehlte“ als „-“ gespeichert | rot: 3 Tests (5, 7) |
| M9 | Rücknahme prüft nur den von-Schlüssel | rot: 5 (nach geändert) |
| M10 | fehlender Schlüssel gilt als „-“ | rot: 5 (von gelöscht) |
| M11 | Rückgängig-Daten beim Wiederherstellen behalten | rot: 5 (Wiederherstellung) |
| M12 | Zustandsnachweis nicht geprüft | rot: 5 (Zustandsnachweis) |
| M13 | Rangregel „nie schlechter, strikt besser“ in der Nachrechnung entfernt | **überlebt** (Engine- und Aktionsdatei, 71/71 grün) |
| M14 | keine Nachrechnung (gehaltener Liste vertraut) | rot: 3 Tests (4) |
| M15 | C1: Dienstart „Frei“ nicht als mehrdeutig erkannt | rot: Engine C1 |
| M16 | Auskunft gibt die Kennung der bestätigenden Person heraus | rot: 6 (Provenienz) |
| M17 | Planvorschlag-Liste nennt Verbessern-Datensätze | rot: 5 (Zustandsnachweis/Kreuzung) |
| M18 | Mitteilungshinweis `planFreigegeben` verfälscht | rot: 4 (Teilmenge) |
| M19 | Vergangen-Prüfung der Aktion entfernt | rot: 3 (Tag inzwischen heute: Kennung `vergangen`) |
| M20 | Laufmarke entfernt | rot: 8 (M20 Ablehnen während Übernahme, D1) |
| M21 | `ersetzenAnwenden` prüft den von-Schlüssel nicht | **überlebt**, gleichwertig (siehe unten) |
| M22 | Ablehnung nicht protokolliert | rot: 6 (Ablehnen), 8 (C1) |
| M23 | keine Provenienz in den Änderungseinträgen | rot: 6 (Provenienz) |
| M24 | neu nicht Bewertetes nicht verlangt | rot: 8 (C6/M24) |
| N1 | Sichtprüfung alter Stand (nur freigegebene Monate) | rot: 8 (A1 ohne Planfreigabe) |
| N2 | keine Warnung im Ergebnis der Rücknahme | rot: 8 (B1) |
| N3 | Ablehnung über die Protokollgrenze hinaus | rot: 8 (C1) |
| N4 | nicht Bewertetes ohne eigene Bestätigung | rot: 8 (C6) |
| N5 | verdrängte Liste als „bereits übernommen“ | rot: 8 (D1) |
| N6 | Betrieb der Sitzung nicht früh verglichen | rot: 8 (D2) |
| N7 | Sichtprüfung der Rücknahme entfernt | rot: 3, 8 (2 Tests) |
| N8 | Sichtprüfung der Übernahme entfernt | rot: 3, 8 (3 Tests) |
| N9 | (Kopf faa9fb30) Warnung zählt nur Befunde mit Datum der Datensatztage | rot: B1 (Delta) über den Weg |
| N9b | Warnung (neu) zählt nur Befunde mit Datum der Rücknahmetage | rot: Engine d/d+1 und 31.12./01.01. |
| N10 | Ersatzruhe ± 111 Tage nicht eigens geprüft | zuerst überlebt; mit dem Fall des Reviewers (Delta-Review #623 auf 30679267) **rot**: Engine „N10-Fall“ |
| N15 | gestiegene Schwere eines Konflikts ohne Rechtsstufe nicht als neu | rot: Engine D1 |
| N16 | Paargrenze der Warnung entfernt | rot: Engine C1 |
| N17 | Personentagegrenze der Warnung entfernt | rot: Engine C1 |
| N11 | Freiwerden unter Vorgaben nicht als nicht bewertbar | rot: Engine Muss-Vorgaben |
| N12 | Doppelzählung nicht verhindert | rot: Engine Ersatzruhe (genau einmal) |
| N13 | kein Vergleich mit vorher | rot: Engine unverändert ⇒ 0 |
| N14 | Warnung behauptet vollständig bewertbar | rot: 8 (B1) |

Überlebend, begründet: **M13** — wie B5-M1 in PR-A: Die Nachrechnung verlangt vorher schon „Befund des Grunds weg“ und „kein neuer oder höher eingestufter Befund“ (Umgebung und Prüfzeitraum); damit sinkt mindestens eine verbindliche Stufe strikt und keine steigt — die Rangregel ist in allen gebauten Fällen schon erfüllt. Sie bleibt als fail-closed-Schicht. **M21** — `ersetzenAnwenden` läuft unter derselben Sperre auf demselben frisch gelesenen Stand direkt nach `verbesserungNachrechnen`, und deren Bestandsabgleich verlangt schon `basis[von|Tag] === Dienst` (Prüfkennung `vorwert`) und `nach|Tag` fehlt/„-“ (`nachwert`); die Prüfung in `ersetzenAnwenden` ist deshalb über die Aktion nicht erreichbar und bleibt als Schicht für einen künftigen anderen Aufrufer. **N10** ist NICHT gleichwertig (meine erste Einschätzung war falsch): Fall des Reviewers, d = So 07.02.2027, Arbeit an jedem Tag d−13 … d+27 außer d−9, d+12, d+20, d+21 (Sonntag, nie Ersatztag); vorher sind die Ansprüche d−7, d+7, d+14 erfüllt, nach der Rücknahme (Anspruch d dazu) bleibt d+14 offen — Datum außerhalb der Umgebung [d−7, d+7], nur die Monatsrechnung findet ihn. Als Engine-Test aufgenommen (mit Gegenprobe über `pruefen`: vorher kein, nachher genau ein Ersatzruhebefund am 21.02.2027), genau einmal gezählt; N10 jetzt rot.

### Offen für PR-C und Betreiber

- **Betreiberentscheidung offen (vor PR-C):** Das Wiederöffnen der Freigabe als Entwurfsweg lässt Beschäftigte die künftigen Tage des Monats bis zur erneuten Freigabe NICHT sehen — einen Entwurf neben einem sichtbar bleibenden veröffentlichten Stand gibt es im Datenmodell nicht. Ebenso offen: Behandlung von Betrieben ohne Planfreigabe-Nutzung (für sie ist Verbessern gesperrt, siehe Entscheidung 4).
- **PR-C, Folgen vor dem Schritt anzeigen (Delta-Review #623 C7):** Die Texte zu `plan-sichtbar` und `monat-veroeffentlicht` fordern Schritte mit erheblicher Nebenwirkung — Freigabe der Monatspläne aktivieren ⇒ Beschäftigte sehen künftige Tage ALLER nicht freigegebenen Monate nicht mehr; Freigabe zurücknehmen ⇒ künftige Tage des Monats bis zur erneuten Freigabe verborgen. Die Oberfläche muss diese Folge VOR dem Schritt anzeigen.
- **Laufzeit der Rücknahme-Warnung (Delta-Review #623 C1):** `verbessernNeueBefunde` rechnet synchron unter der Raumsperre (etwa sechs volle Planprüfungen über die Umgebung und `ersatzruheBefunde` je Paar × 2 Personen × rund 8 Monatsansichten × 2 Stände). Gebaut ist jetzt eine einfache Kostengrenze: höchstens `WARNUNG_GRENZE.paare` = 50 Paare und 20 000 Personentage je Prüfung, darüber `befunde: null` (nicht bewertbar, fail closed; Test + Mutationen N16/N17). Eine Rücknahme mit mehr als 50 Ersetzungen bekommt damit keine Befundzahl, nur „nicht bewertbar“. **Vor `PLANER_AN` Pflicht:** Person × Monat zusammenfassen (Ersatzruhe je Person und Monatsansicht nur einmal), Kostengrenze am Aufwandsmodell des Laufs ausrichten, messen.
- **Laufzeit (C5):** Messung an einem großen Betrieb und eine Zeitgrenze (nicht nur die Aufwandsgrenze) sind vor `PLANER_AN` Pflicht.

- **PR-C:** Oberfläche (Liste, Auswahl, Prüfen, Bestätigen, Ablehnen, Rücknahme samt Liste der Verbessern-Datensätze nach dem Neuladen), „trotzdem“-Weg über `bestaetigungen.mjs`, Mitteilungen bei tatsächlicher Veröffentlichung nur über eigene Änderungen (ohne interne Gründe, Bewertungen, Daten anderer; Versand selbst nicht gebaut).
- **Betreiber:** Varianten (heute eine Liste `standard`); Eingrenzung A1 (Muster-/Blockregeln beim Entfernen pauschal fail closed); BR/SV-Sicht auf Liste und Protokoll (heute keine); Entwurf neben sichtbarem veröffentlichtem Stand (siehe Entwurfsweg); „deutlich besser“/Stabilitätsgewicht; Ruhezeit-Ausnahmen und Ausgleichszeitraum (unverändert offen aus PR-A).
- Vor Freigabe von `PLANER_AN`: Messung an einem großen Betrieb mit vielen Konflikten (siehe Laufzeit), Zeitlimit/Abbruch des synchronen Laufs (heute nur Aufwandsgrenze).

### Risiken für den unabhängigen Review

- **Rechte:** Wege nur über `planerAktionErlaubt` (daten.mjs und Aktion); Benutzerkennung aus `sitzung.person` — Annahme, dass die Personenkennung stabil und namensfrei ist; Leitung ohne Person kann Verbessern nicht nutzen (gewollt, fail closed).
- **Datenintegrität:** Rücknahme verlangt alle Schlüssel exakt; der Datensatz liegt am Betrieb und wird nur von dieser Aktion geschrieben (NUR_SERVER, `bestand-anlegen` verwirft, PUT füllt zurück); die Wiederherstellung verwirft ihn jetzt auch für Planvorschlag-Datensätze (Verhaltensänderung gegenüber #614). Zwischen Liste und Übernahme schützt der Basis-Fingerprint (Monat ± 31 Tage); `freigaben` ist nicht Teil der Basis, darum eigene Prüfung.
- **Veröffentlichung:** Prüfung über `freigegebeneMonate` je Weg; der Entwurfsweg ist die bestehende Rücknahme der Freigabe (Kehrseite oben). Die Rangregel in der Nachrechnung ist wie B5-M1 in PR-A in allen gebauten Fällen durch „Befund weg“ und „kein neuer Befund“ schon erfüllt (siehe Mutation M13).

## PR-C (Teil 1) Oberfläche: Aktionen, Liste der Rücknahmen, Komponente (eingehängt in Teil 2, siehe unten)

Stand von Teil 1: Komponente und Aktionen waren fertig und geprüft, aber noch NICHT in eine Ansicht eingehängt (eingehängt in Teil 2). Das Einhängen verändert gepinnte Dateien (`src/ansichten/planer-vorschlag.jsx`, `monatsplan.jsx`) und braucht eine ausdrückliche Pin-Freigabe des Betreibers.

| Teil | Datei | Inhalt |
|---|---|---|
| Server | `server/lib/planer-verbessern-aktion.mjs`, `server/funktionen/daten.mjs` | neuer Weg `POST /api/planer-verbessern-rueckgaengig-liste { ym }` (nur lesen, Leitung/Planung, Bremse „lesen“): offene Verbessern-Datensätze des Monats im eigenen Betrieb; je Eintrag Kennung, Monat, Zahl, Zeitraum, Frist und `gesperrt` (T0-Sichtbarkeitssperre je Eintrag, dieselbe Prüfung wie die Rücknahme); nie Person|Tag, Namen, Vorwerte, Zeitpunkt; Planvorschlag-Datensätze erscheinen nicht (und die Planvorschlag-Liste zeigt keine Verbessern-Datensätze) |
| Client | `src/lib/planer-aktionen.js`, `src/speicher.js` | sieben Aktionen `planerVerbessernErzeugen` (Hintergrundauftrag mit Abfrage, Fortschritt, Abbruch), `…Pruefen`, `…Uebernehmen` (sendet `nichtBewertetBestaetigt` nur auf ausdrückliche Meldung), `…Ablehnen`, `…RueckgaengigListe`, `…RueckgaengigPruefen`, `…RueckgaengigAusfuehren`; Wege-Positivliste des Clients um die fünf Wege erweitert |
| Texte | `src/lib/planer-oberflaeche.js` | Kennung `angeheftet` ergänzt; `bereits-abgelehnt` macht die gehaltene Liste unbrauchbar; Anzeigehilfen `verbessernZeilen`, `verbessernWirkungText`, `verbessernWarnungAnzeige`, `verbessernNichtBewertetTexte` |
| Komponente | `src/komponenten/planer-verbessern.jsx` (`PlanerVerbessern`, `PlanerVerbessernAnsicht`) | Liste mit Auswahl, Prüfen, Nicht-Bewertetes ausdrücklich bestätigen (Pflicht aus Review #623 C6), Übernehmen, Alle ablehnen, Liste der Rücknahmen (gesperrte Einträge aus, mit Grund und Folge, C7), Rücknahme-Prüfung mit Warnung, Bestätigung; Lade-, Fehler-, Leerzustand; Monatsbindung; nur Leitung/Planung |
| Prüfungen | `pruefungen/intelligence-planer-verbessern-rueckliste.test.js` (Server), `…-aktionen.test.js` (Client), `…-ui.test.js` (Komponente) | Rollen, Rumpf, Inhalt ohne Personendaten, Trennung der Listen und Betriebe, T0-Sperre, Frist; Wege/Felder/Fehlerfälle 409/410/422/429/503, Hintergrundauftrag; Ablauf, Fehler, Rücknahme, Monatswechsel, Mehrfachklick |

Ablage: Die Komponente liegt bewusst in `src/komponenten/` und nicht in `src/ansichten/`: Eine neue Datei unter `src/ansichten/` würde die Kennzahlen der V4-Wächter (`v4-3b-querschnitt-1/-2`: Dateien 37, Zeilen 7266, farbrein 23, …) ändern. Beim Einhängen entscheidet der Betreiber, ob die Datei dorthin umzieht und die Pins folgen.

## PR-C (Teil 2) Einhängen im Monatsplan (Branch `acc45/verbessern-einhaengen`)

**Pin-Freigabe:** vom Betreiber genehmigt 30.11.2026 13:13: `src/ansichten/monatsplan.jsx` 225 → 227 Zeilen, nur für das Einhängen (ein Import, eine Einsatzzeile), nichts sonst. `src/ansichten/planer-vorschlag.jsx` bleibt 419 Zeilen (Querschnitt 7266 unverändert, die Komponente liegt weiter unter `src/komponenten/`). Die Fixture `pruefungen/fixtures/v4-radiusstufen-basis.json` bleibt unverändert: sie hält die Basis (git show) der Radius-Literale, nicht den aktuellen Stand (die Zeilenzahl 225 steht in keiner Fixture; die neue Prüfung hält jetzt 227).

| Teil | Datei | Inhalt |
|---|---|---|
| Einsatz | `src/ansichten/monatsplan.jsx` | `import { PlanerVerbessern } from "../komponenten/planer-verbessern.jsx";` und `{PLANER_AN && <PlanerVerbessern m={m} ym={ym} sitz={sitz} akt={akt} />}` unter dem Planvorschlag; ohne Freigabe des Planers (`PLANER_AN`) keine Fläche; Leitung und Planung (nicht Demo, nicht ohne Aktion) sehen sie geschlossen; es wird erst nach „Verbessern anzeigen“ und „Plan begutachten“ gerechnet |
| Prüfung | `pruefungen/intelligence-planer-verbessern-einbindung.test.js` | Quelltext (ein Import, eine Zeile, hinter `PLANER_AN`, Pins 227/419), gerenderter Monatsplan je Rolle (Leitung/Planung ja; Schichtverantwortung, Betriebsrat, Beschäftigte, Demo, fehlende Aktion nein; Planvorschlag bleibt), Flächennamen der Browserprobe |
| Browser | `e2e/intelligence-planer-verbessern.spec.mjs` | Testumgebung wie `intelligence-planer.spec.mjs`: geschlossene Fläche (axe), „Plan begutachten“ → 202 → Ergebnis, nichts übernommen (axe), Tastatur, Rollen ohne Fläche, dunkles Thema (axe); Flächen `verbessern-geschlossen`, `verbessern-begutachtet`, `verbessern-dunkel-offen`, keine Ausnahmen |

**Nicht Teil dieses PR:** Übernahme und Rücknahme im Browser gegen den Testserver (nur Komponententest `…-ui.test.js` und Servertests); fachliche Abnahme der Verbesserungen; die Karte der Intelligence-Steuerung (Hauptschalter, Frage) bleibt wie bei B1.

## PR-C (Teil 3) Ziel der Übernahme: Entwurf oder Plan, Oberfläche nennt es (Branch `i9/verbessern-oberflaeche`)

Nur hinter dem bestehenden Planer-Schalter (`PLANER_AN`) und dem Entwurfsmodell (`ENTWURFSMODELL_AN`, Marke je Betrieb); in Produktion bleibt alles AUS. Keine Datei unter `server/lib/engine/`, `deploy/`, `.github/workflows/` berührt. Nur synthetische Daten.

**Lücke:** Seit P18-12 schreibt die Übernahme im Monat mit Version in den Entwurf, die Oberfläche sagte aber nur „Übernahme gespeichert“ und (bei `planFreigegeben`) „Beschäftigte sehen die Änderung“. Das Ziel stand nirgends in der Antwort.

| Teil | Datei | Inhalt |
|---|---|---|
| Server (additiv) | `server/lib/planer-verbessern-aktion.mjs` | Feld `ziel` (`entwurf` oder `plan`, nur diese zwei Werte, EINE Quelle `entwurfsziel`) in der Antwort von `planer-verbessern` (Liste), `planer-verbessern-uebernahme` (Prüfung und Schreiben), `planer-verbessern-rueckgaengig` (Prüfung und Schreiben) und je Eintrag von `planer-verbessern-rueckgaengig-liste` (dort das Ziel des Datensatzes, auch wenn gesperrt). Wechselt das Ziel zwischen Start und Abschluss der Berechnung, gilt die Liste als veraltet (`seit-vorschlag-geaendert`). Absagen tragen kein `ziel`. Keine Änderung an Rechten, Rumpf, Sperren, Mitteilungen (`versandt: false` unverändert) |
| Oberfläche | `src/komponenten/planer-verbessern.jsx` | Liste nennt das Ziel („nichts automatisch veröffentlicht“, Veröffentlichen ist der eigene Schritt „Veröffentlichen …“ im Monatsplan); Bestätigungshinweis, Ergebnis („Übernahme im Entwurf gespeichert“, „veröffentlichter Plan unverändert“), Eintrag der Rücknahme-Liste („im Entwurf“) und Rücknahme-Hinweis je Ziel; Weg „eigenen Plan behalten/trotzdem“ spricht im Entwurf von „Veröffentlichen …“ (der Wortlaut aus W67 bleibt unverändert und gepinnt). Unbekanntes oder fehlendes Ziel: keine Aussage zum Ziel, nie die Behauptung „Entwurf“; der Satz „Beschäftigte sehen die Änderung“ entfällt im Entwurf |
| Tests | `pruefungen/intelligence-planer-verbessern-ui.test.js` (Abschnitt 7, 6 Tests), `pruefungen/entwuerfe-p18-12-ki-herkunft.test.js` (3 Tests: Ziel je Weg, gesperrter Eintrag, Negativ Betriebsrat/Kunde/Beschäftigte/Schichtleitung 403 ohne `ziel` und fremder Betrieb `vorschlag-unbekannt`), angepasst `…-aktion.test.js`, `…-rueckliste.test.js` | Mutationen UI: M1 Ziel immer „entwurf“, M2 Ergebnis ohne Ziel, M3 `planFreigegeben` im Entwurf, M4 Rücknahme-Hinweis, M5 Liste ohne Ziel, M7 Bestätigungshinweis: alle rot; M6 (Ziel je Eintrag nicht durch `zielVon` gereicht): gleichwertig, weil `...e` das Feld ohnehin trägt und nur der exakte Wert `entwurf` ausgewertet wird |
| Browser | `e2e/intelligence-planer-verbessern-uebernahme.spec.mjs` | zusätzlich: Ziel-Absatz sichtbar, Ziel `plan` und `versandt: false` vom Server, Fokus auf der Ergebnisüberschrift, Tastatur auf „Übernahme bestätigen“, axe auf „geprüft“, „übernommen“ und „Rücknahme geprüft“ (`verbessern-geprueft`, `verbessern-uebernommen`, `verbessern-rueck-geprueft`); 8 Viewports einschließlich 360×740, 390×844, 430×932, isoliert grün |

### Konservative Annahme und was die Entscheidungen später ändern

Gebaut ist der konservative Weg: Übernahme nur als Entwurf bzw. nur in nicht sichtbare Tage, keine automatische Veröffentlichung, keine Mitteilung, Rücknahme nur bis zur Veröffentlichung, persönliche Benutzerkennung Pflicht. Jede der offenen Entscheidungen ändert genau einen Schalter oder Parameter, die Oberfläche folgt dem `ziel` des Servers und braucht keine Änderung:

- **B-1 (Option C, getrennter Entwurf):** `ENTWURFSMODELL_AN` (Code-Konstante) plus Marke im Betrieb. Aus: Verbessern nur in nie sichtbare Monate (`monat-veroeffentlicht`/`plan-sichtbar`, `ziel: plan`). An: Übernahme im Monat mit Version schreibt in den Entwurf (`ziel: entwurf`).
- **B-2 (Migration/Aktivierung je Betrieb):** Marke im Betrieb (`betriebMarkiert`); ohne sie bleibt der Betrieb bei der Sichtbarkeitssperre.
- **B-3 (persönliche Benutzerkennung):** `benutzerAus` (Personenkennung der Sitzung, sonst `benutzerkennung-fehlt`); die Übergangsfrist ist Sache der Zugangsverwaltung, nicht dieses Pfads.
- **B-4 (Lastgrenzwerte):** `VERBESSERN_GRENZE`, `PLANER_STANDARD.aufwand` und die Grenzen des Auftragswegs; die Oberfläche meldet die Aufwandsgrenze bereits („weitere Verbesserungen möglich“).

### Offen

- **Varianten (WP-I8):** nicht gebaut (Begründung im Nachweis WP-I8: wunschnah braucht Wunschbewertung, stabil ein Stabilitätsgewicht im Planer-Kern; Betreiberentscheidung 3 offen).
- **Mitteilungen bei tatsächlicher Veröffentlichung:** nicht Teil dieses Pfads (Veröffentlichen und Mitteilungen liegen in `plan-veroeffentlichen.mjs`/`plan-mitteilungen.mjs`); der Hinweis auf die Mitwirkung von CENTRIC bleibt wie dort ausgeschaltet (externe Bestätigung offen).
- **Planvorschlag (`planer-aktion.mjs`):** gleiches `ziel` und gleiche Texte in der Übernahme-Oberfläche wären sinnvoll; nicht angefasst (Datei im Schreibbereich des Planer-Kerns, WP-I7-Rest).
- Browserprobe des Entwurfswegs (`ziel: entwurf`) ist in der Testumgebung nicht möglich: der Schalter ist eine Code-Konstante und wirkt nur unter Vitest. Abgedeckt sind Server (Vitest, Prüfhaken) und Oberfläche (Komponententest).

## Nachtrag 2026-12-13: Tauschen, Verschieben, Posten mit Pool

Ersetzt Entscheidung 1 („nur Ersetzen“) und 13 (C9). Die Abschnitte davor beschreiben den früheren Stand.

- **Zweiter Durchgang** nur für Konflikte ohne Ersetzung; die Ersetzungen und ihr Budget bleiben unverändert. Höchstens 3 Versuche je Konflikt und Art.
- **Tauschen:** zwei Personen, derselbe Tag, zwei verschiedene eingetragene Dienste. Keine Einteilung aus der Schichtfolge als Gegenseite.
- **Verschieben:** dieselbe Person und derselbe Dienst, von einem überbesetzten Tag (Bedarf festgelegt und größer 0) auf eine offene Stelle an einem freien Tag derselben Kalenderwoche und desselben Monats. Abwesende Einteilungen werden nicht verschoben.
- Beide bestehen dieselben Prüfungen wie Ersetzen (Nachprüfung, kein neuer Befund, Rang strikt besser, Vorgaben beim Entfernen, Ersatzruhe); zusätzlich wird an keinem Tag ein Dienst schlechter besetzt. Übernahme, Sichtbarkeitssperre und Rücknahme prüfen beide Tage.
- **Posten mit Pool:** Ersetzen ist möglich, wenn sich außer den beiden Personen niemand ändert.
- **Offen (Betreiber):** A1, feinere Blockregel beim Entfernen (heute pauschal fail closed). Kein neuer Schalter; es gilt `PLANER_AN`.
- Nicht gelaufen: Browserprobe mit den neuen Typen; Laufzeit an einem großen Betrieb ungemessen.
