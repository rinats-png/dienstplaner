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
entwurfsfähig wird, entscheidet sich nach P18; bis dahin wird nichts umgebaut.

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

Festlegungen aus der Umsetzung:
- Prüfung je Einheit: Fachkraftquote, Qualifikation je Dienst und vorbehaltene Aufgaben hängen am betriebsweiten Dienst
  (`mindestQual`, `aufgaben`) und erscheinen in der Bereichsansicht nicht. Personenbezogene Befunde (Ruhezeit, Folge,
  Dienst trotz Abwesenheit …) zählen in der Einheit, in der die Person am Befundtag eingesetzt ist.
- Dokumentierte Unterschreitung je Einheit: `unterschreitungen[]` mit `einheitId` macht aus dem Befund einen Hinweis.
- Anonymisierung (Art. 17 über den Löschlauf) lässt Schlüssel in `einsatzbereiche` pseudonym, wie in `abweichungen`;
  nach der Plandatenfrist löscht der Löschlauf die Einträge.
