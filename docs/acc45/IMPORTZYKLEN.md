# Importzyklen (Stand 03.12.2026, W5)

## Werkzeug

`node werkzeug/importzyklen.mjs` (mit `--json` maschinenlesbar). Das Werkzeug ist ein zweites Mittel neben Graphify.

- Es liest alle `.js`, `.mjs` und `.jsx` unter `src/` und `server/` sowie `server.mjs`.
- Als Kanten zählen nur statische, relative Importe (`import … from "./x"`, `import "./x"`, `export … from "./x"`).
- Dynamische `import()` laden erst beim Aufruf. Sie gehören nicht zur Ladereihenfolge und zählen deshalb nicht.
- Die Zyklen findet es als stark zusammenhängende Komponenten (Tarjan).
- Ausgabe: je Zyklus die Dateien und die Kanten innerhalb des Zyklus.

## Wächter

`pruefungen/importzyklen.test.js` (in `pruefung:acc45-werkzeuge`):

- Ein neuer Zyklus lässt den Wächter rot werden.
- Ein veränderter Altzyklus ebenfalls, also wenn eine Datei hinzukommt oder wegfällt.

Dann gibt es zwei Wege:

- den Zyklus auflösen, oder
- nach der Prüfung unten die Ausnahmeliste `ALTZYKLEN` im Test und die Tabelle hier ergänzen.

## Bewertete Altzyklen

| Nr. | Dateien | Bewertung |
|---|---|---|
| 1 | `server/lib/` accountanmeldung, arbeitssitzung, betreiber-zweifaktor, kontofaktor-benachrichtigung, kontowiederherstellung-zugang, passwortzuruecksetzen, verlustbenachrichtigung | kein Risiko |
| 2 | `server/lib/` aufraeumen, provisionierung, registrierung-lage | kein Risiko |
| 3 | `server/lib/` branchenkatalog, branchenmodule, modul-altwege, modul-posten, paketstand (Stand 2026-12-22: `modulGebucht`/`modulAktiv` prüfen `!paketGekuendigtZum` direkt über `paketstand.mjs`) | kein Risiko |
| 4 | `src/ansichten/` korrekturen.jsx, korrekturoffene.jsx | kein Risiko |

Begründung für alle vier:

- Die zyklischen Bindungen werden nur in Funktionen benutzt.
- Beim Laden eines Moduls wird keine davon ausgewertet, also keine Konstante aus einem Aufruf über die Kante und kein `extends`.
- Deshalb lädt jede Datei von jedem Einstiegspunkt aus, und die Reihenfolge der Auswertung spielt keine Rolle.

Eine Umstellung bringt fachlich nichts und wird nicht vorgeschlagen.

## Prüfung bei einem neuen Zyklus

1. Wird eine importierte Bindung beim Laden ausgewertet (oberste Ebene, Standardwert, Klassenrumpf)? Dann gibt es ein Risiko (TDZ-Fehler, `undefined`): den Zyklus auflösen, etwa mit einem gemeinsamen Hilfsmodul oder einem dynamischen `import()`.
2. Sonst: die Ausnahmeliste und diese Tabelle ergänzen, mit Datum und Begründung.
