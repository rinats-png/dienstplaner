# E-15 Bereichsumschalter: Schnittplanung (W11, 03.12.2026)

Auftrag: Betreiberentscheidung E-15 (`ENTSCHEIDUNG-BETREIBER-2026-12-03.md`). Der Umschalter auf Start (Ansicht 00) muss
fachlich echt sein: Bedarf, Besetzung, Verlauf und Prüfung je Einheit. Betriebsweite Werte erscheinen nie als Bereichswerte;
fehlt ein Bedarf, steht „kein Bedarf hinterlegt“. Betriebe ohne Bedarfswerte arbeiten unverändert.

Begriffe: „Bereich“ in der Oberfläche ist die **Einheit** (`m.einheiten`, Beschriftung `m.einheitLabel`). Die Bereiche des
Branchenmoduls Bereichsplan (`einheiten[].bereiche`) sind Untergliederungen einer Einheit und bleiben unberührt.

## Datenmodell

- `einheiten[].bedarf`: `{ [dienstartId]: { mo_do, fr, sa, so } }`, je Feld ganze Zahl 0..999 (wie `dienstart.mindest`),
  geschlossenes Objekt. Feiertage heben auf den So-Wert an (wie `mindestFuer`, Bundesland der Einheit).
- Fehlt `bedarf` oder fehlt darin eine Dienstart, gilt für diese Einheit und Dienstart „kein Bedarf hinterlegt“ — nie 0,
  nie ein Anteil des Betriebsbedarfs. `{}` heißt ausdrücklich „kein Bedarf je Einheit“.
- Springerpool (`pool: true`) trägt keinen Bedarf (422).
- Der betriebsweite Bedarf (`dienstart.mindest`) bleibt die Grundlage für „Alle Bereiche“ und für alles Bisherige.

## Einsatzbereich am Tag (Zurechnung)

Eine Person zählt an einem Tag in genau einer Einheit, in dieser Reihenfolge:
1. ausdrückliche Tageszuordnung `einsatzbereiche["Person|Tag"]` (Springer, Aushilfe in einer anderen Einheit);
2. Einsatz aus dem Branchenmodul Rotation (nur bei aktivem Modul);
3. Zugehörigkeit am Tag (`einheitAm`).
Springer ohne Zuordnung gehören zum Pool: Sie zählen in „Alle Bereiche“, in keiner Einheit, und die Bereichsansicht
nennt sie als „ohne Einsatzbereich“. Die Regel steht nach Schritt 2 in `RECHTEMATRIX.md` und `docs/FACHLOGIK`-Abschnitt.

Die Tageszuordnung ist personenbezogen (Koordinator, 03.12.2026): Sie gehört in Löschlauf und Aufbewahrung und in den
Art.-17-Weg (Person löschen), wie die `abweichungen`. Sicht: Schichtverantwortung nur Einträge ihrer Einheit, Beschäftigte
nur die eigenen.

**Offene Schnittstelle zu P18 (W7, Entwurfsmodell):** Die Tageszuordnung bleibt bewusst außerhalb des Entwurfsmodells. Sie
gilt sofort und wird nicht mit einem Planentwurf veröffentlicht oder verworfen. Ob sie später mit den `abweichungen`
entwurfsfähig wird, entscheidet sich nach P18; bis dahin wird nichts umgebaut. Einzige Ausnahme (17.12.2026): Übernimmt die Planung einen
Planvorschlag in den Entwurf eines Monats mit Version, steht die vorgeschlagene Zuordnung eines Springerdiensts als `einheit` an der
Entwurfszelle (Vorschlag, nicht wirksam) und wird erst mit der Veröffentlichung des Entwurfs in `einsatzbereiche` geschrieben; der
veröffentlichte Stand ändert sich vorher nicht.

## Schritte (je einzeln auslieferbar)

| Nr. | Inhalt | Aufwand |
|---|---|---|
| 1 | **Datenmodell und Server.** `server/lib/einheitsbedarf.mjs` (Form, Gleichheit, Angleichen, Fehler). Schreiben nur mit `org.edit` oder `pattern.edit` (wie `mindest`, WP-22); andere Rollen 403 bei Änderung, unveränderte Kopie und fehlendes Feld behalten den gespeicherten Stand. Alle Speicherwege: `PUT /api/bestand` voll und Einheit, Teilweg, `/api/wiederherstellen`, eigenes Inhalt beim Anlegen, Import (Einheiten bleiben samt Bedarf). Sicht: Planung, Leitung, Kundenrolle, Betriebsrat voll; Schichtverantwortung nur die eigene Einheit; Beschäftigte nicht. Tests test-first. | 1 PT |
| 2 | **Berechnung.** `server/lib/engine/bereich.mjs` (rein, Client und Server): `einsatzEinheitAm`, `bedarfEinheit`, `besetzungEinheit`, `besetzungsVerlaufEinheit`, `pruefenEinheit` (Befunde mit Person nach Einsatzbereich, betriebsweite Besetzungsbefunde ersetzt durch Befunde gegen den Einheitsbedarf, ohne Bedarf keiner). `tageslage` je Einheit. | 1 PT |
| 3 | **Tageszuordnung Springer** (`einsatzbereiche`, „Person\|Tag“ → Einheit): Form, Rechte (Planung/Leitung voll, Schichtverantwortung nur in die eigene Einheit und nur Personen aus Bereich und Pool), Sicht, Auskunft, Rückfüllung. | 1 PT |
| 4 | **Startseite und Umschalter.** Umschalter „Alle Bereiche“ / Einheiten nach Recht (`plan.view.all`: alle; sonst nur die eigene Einheit, ohne „Alle Bereiche“). Kacheln Heute im Dienst, Diese Woche, Prüfung, Intelligence bereichsbezogen; „kein Bedarf hinterlegt“ statt Ring. Pflege des Bedarfs je Einheit in der Dienstarten-Ansicht. Pins (`v4-3b-*`) begründet nachziehen. | 1–1,5 PT |
| 5 | **Auswertungen und Prüfungen.** Bereichsfilter im Lagebild-Verlauf und in der Prüfansicht, Befunde je Einheit, Dokumentation (RECHTEMATRIX, design.json Ansicht 00 von „Abweichung“ auf „umgesetzt“ nach Review). | 1 PT |

Summe etwa 5–5,5 PT. Reihenfolge 1 → 2 → 3 → 4 → 5; nach jedem Schritt Push auf `w11/bereiche` (vorher Merge von
`origin/acc45/steuerung-archiv`), Review W10. Koordination: W3 (Startseite, Schritt 4), W8 (`fachlogik.js`, nur neue
Exporte am Ende, keine Änderungen an `tagesaufgaben`).

## Stand

| Nr. | Stand | Nachweis |
|---|---|---|
| 1 | umgesetzt (`server/lib/einheitsbedarf.mjs`; Schreibweg in `rechte.mjs`, `daten.mjs`, `gestalt.mjs`; Sicht in `sicht.mjs`) | `pruefungen/e15-einheitsbedarf.test.js`, `rechtematrix-zeilen.test.js` |
| 2 | umgesetzt (`server/lib/engine/bereich.mjs`) | `pruefungen/e15-bereichsrechnung.test.js` |
| 3 | umgesetzt (`server/lib/einsatzbereiche.mjs`; Löschlauf `aufbewahrung.mjs` PLAN_FELDER, Selbstauskunft `auskunft.mjs`) | `pruefungen/e15-einsatzbereiche.test.js`, `rechtematrix-zeilen.test.js` |
| 4 | umgesetzt: Umschalter `StartBereich`/`bereichsAuswahl`, Kacheln je Einheit (`einheitsLage`, `DieseWoche`, `PruefungKachel`, `IntelligenceKachel` mit `einheit`/`bereich`) in `src/komponenten/startkacheln.jsx`, Zustand in `src/ansichten/prioritaeten.jsx`; Bedarfspflege `BedarfJeEinheit` in `src/ansichten/dienstarten.jsx` (Aktion `setzeEinheitBedarf`) | `pruefungen/e15-startseite.test.js`; `startseite.test.js` (Schichtverantwortung: Prüfzahl jetzt aus ihrer Einheit, begründet im Test) |
| 5 | umgesetzt: Bereichsfilter im Lagebild (`BereichsVerlauf` 14 Tage aus `besetzungsVerlaufEinheit`, Befunde der nächsten 14 Tage `befundeImBereich` aus `pruefenEinheit`) in `src/ansichten/lagebild.jsx`; Prüfansicht mit Umschalter und `pruefBefunde` je Einheit in `src/ansichten/pruefung.jsx`; Auswahl `bereichAusWahl` gemeinsam mit der Startseite. design.json Ansicht 00 nach Freigabe W14 auf „geringe Abweichung“ nachgeführt (aus dem Funktionsstand, kein neuer Bildabgleich). | `pruefungen/e15-auswertungen.test.js`; Pins der Lagebild-/Prüfansicht unverändert grün |

Festlegungen aus der Umsetzung:
- Prüfung je Einheit: Fachkraftquote, Qualifikation je Dienst und vorbehaltene Aufgaben hängen am betriebsweiten Dienst
  (`mindestQual`, `aufgaben`) und erscheinen in der Bereichsansicht nicht. Personenbezogene Befunde (Ruhezeit, Folge,
  Dienst trotz Abwesenheit …) zählen in der Einheit, in der die Person am Befundtag eingesetzt ist.
- Dokumentierte Unterschreitung je Einheit: `unterschreitungen[]` mit `einheitId` macht aus dem Befund einen Hinweis.
- Anonymisierung (Art. 17 über den Löschlauf) lässt Schlüssel in `einsatzbereiche` pseudonym, wie in `abweichungen`;
  nach der Plandatenfrist löscht der Löschlauf die Einträge.
- Weglassen löscht nichts (W10 H-2): Fehlt `bedarf` an einer gespeicherten Einheit oder fehlt `einsatzbereiche` ganz (auch
  `null`), bleibt auf allen Speicherwegen der gespeicherte Stand: Vollweg (`einheitenBedarfAngleichen`,
  `einsatzbereicheAngleichen` in `daten.mjs`), Einheitsweg der Schichtverantwortung (`einsatzbereicheSchicht`), Teilweg
  (`wert: null`) und Wiederherstellen aus einer Sicherung, die älter als E-15 ist. Geleert wird nur ausdrücklich (`{}`); so
  steht es dann auch in jeder späteren Sicherung. Import und Planwege bauen auf dem gespeicherten Betrieb auf und lassen
  beide Felder unberührt (Import: `nurGeplant`).
- Review W13 zu 49d65287 (ohne High), behoben test-first:
  - M-1/L-1: Die Schichtverantwortung sieht für Personen ihres Bereichs am Tag einen Einsatz in einer anderen Einheit als
    Marker `~andere-einheit` (`EINSATZ_ANDERE`), ohne die fremde Einheit; Einsätze in ihre Einheit sieht sie mit Wert. So
    rechnet sie ihre Einheit aus ihrer Sicht wie die Planung (`einsatzZurechnungAm`: Marker → in keiner eigenen Einheit).
    Beim Speichern wird der Marker wieder der gespeicherte Wert; ändern oder löschen kann sie einen solchen Eintrag nicht.
    Den Tagesdienst einer Person, die aus einer fremden Einheit in ihre gezogen ist, sieht sie über den Plan ohnehin
    (`abweichungen` in der Sicht der Beschäftigten); die Bereichsrechnung zählt sie über den sichtbaren Eintrag mit.
  - M-2: Weglassen und `null` wie beim Bedarf (siehe oben).
  - L-2: `einsatzZurechnungAm` liefert den Grund (`einheit`, `pool`, `andere`, `keine`); `ohneEinsatzbereichNachGrund`
    trennt Springerpool von „ohne Zuordnung“.
  - L-3: Der Urlaubsbefund einer Einheit (`ref` = Einheit) erscheint in deren Bereichsprüfung.
  - L-4: `bereichsLageTag` liefert ohne Bedarf `soll` und `ist` als null, nie 0.
  - Info: Die Schichtverantwortung ordnet ab heute zu (auch Löschen); Vergangenes bleibt der Planung.
- Startseite (Schritt 4): Leitung und Planung (`plan.view.all`) beginnen mit „Alle Bereiche“ (betriebsweit wie bisher) und
  wählen jede Einheit außer dem Springerpool; die Schichtverantwortung sieht nur ihre Einheit, ohne „Alle Bereiche“;
  Beschäftigte und Betriebsrat ohne `plan.view.all` haben keinen Umschalter (Startseite unverändert). Mit Einheit fehlen
  betriebsweite Werte (Belastbarkeit/Puffer); ohne Bedarf steht „Für diesen Bereich ist kein Bedarf hinterlegt.“ ohne Ring.
  „Heute zu erledigen“ bleibt eine Aufgabenliste der Rolle und ist kein Bereichswert. Das fehlende Bedarf je Einheit ist kein
  Befund (`data-bedarf="offen"`, nicht `data-befund`): Betriebe ohne Bedarf bleiben ohne Hinweis.
- Nachprüfung W13 zu 1d0a0d51, behoben test-first:
  - L-1 (Rest): Der Marker gilt beim Speichern nur, wo die Sicht ihn zeigt (Person im eigenen Bereich am Tag und
    gespeicherter Wert einer anderen Einheit). Sonst lautet die Antwort wie bei jeder unbekannten Einheit („die Einheit ist
    unbekannt“, 403), egal ob es einen verborgenen Eintrag gibt; die Einheit wird vor Person und Tag geprüft.
  - L-2: `pruefenEinheit` rechnet über `einsatzZurechnungAm`: Springerpool und „anderswo“ zählen in keiner Einheit, ein
    Rückfall auf die Zugehörigkeit nur ohne jede Zurechnung. SV-Sicht und volle Sicht ergeben dieselben Personenbefunde.
  - L-5: Neue Einheiten-Kennungen mit führendem „~“ weist `pruefeGestalt` ab (`einsatzbereicheBestandFehler`); ein
    Wert mit „~“ in `einsatzbereiche` ist immer unbekannt.
  - Wiederherstellen: `einsatzbereicheAngleichen(…, { nurBekannte: true })` übernimmt nur Einträge, deren Person und
    Einheit es im wiederhergestellten Bestand gibt.
- Review W14 zu 4a208ab4, behoben test-first:
  - L-1: Eine Schichtverantwortung ohne gültige eigene Einheit am Tag (Pool oder unbekannt) fällt nicht mehr auf die
    betriebsweite Startansicht zurück. `bereichsAuswahl` liefert `ohneBereich`; die Startseite zeigt „Kein Bereich
    zugeordnet“ und nur „Heute zu erledigen“, ohne Umschalter und ohne Kacheln für Bedarf, Besetzung, Woche, Prüfung,
    Intelligence. Lagebild und Prüfansicht zeigen für sie keinen Umschalter (Stand wie vor E-15, ihre Sicht).
- Nachprüfung W13 zu 0935dafa, behoben test-first:
  - L-1-Rest D/E: Mitgeschickte Tageszuordnungen, die die Sicht der Schichtverantwortung nicht zeigt, aber gespeichert
    sind, werden vor der Rückfüllung bestimmt (`einsatzbereicheVerborgenGeschickt`) und in `einsatzbereicheSchicht`
    beurteilt, als gäbe es keinen Eintrag (`verborgen`); auch ein sonst gleich aussehendes Feld wird dann geprüft. Mit und
    ohne gespeicherten Eintrag dieselbe 403-Antwort.
  - Fall B (Koordinatorentscheidung): Der Marker „~andere-einheit“ erscheint auch für Springer und Pool-Personen, die am
    Tag anderswo eingesetzt sind (`zeigeAnders` in Sicht und Schreibweg gleich). Zurückgeschickt ist er keine Änderung;
    ein Eintrag in die eigene Einheit überschreibt den Fremdeintrag nicht (403). RECHTEMATRIX-Zelle angepasst.
  - Info: `ausgleichSpitze` mit Einheit zählt eine im Zeitraum ausgetretene Person in ihrer Einheit (Test).
- Review W14 zu 09bb0fa8/ae5c84c9, behoben test-first:
  - L-2: `rechtematrix-zeilen` prüft den Springer (Pool, anderswo eingesetzt) als Marker; rot, wenn Fall B zurückgedreht
    wird (gegengeprüft).
  - L-3: Lagebild (`befundeImBereich`) und Prüfansicht (`pruefBefunde`) werten `ohneBereich` aus: „Kein Bereich
    zugeordnet“ (`KeinBereich`), keine betriebsweiten Befunde, kein Ausblick, keine Besetzung.
