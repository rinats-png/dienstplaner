# Rückweg auf centric-dp:b698166b: Startsaldo bleibt erhalten (Nachweis 10.12.2026)

Frage (REL-APP-3, Rückwegnachweis): Behält ein nach der Auslieferung gesetzter Startsaldo (`person.startsaldo`) seinen Wert, wenn nach einem Rückweg
auf `b698166b` ein voll gespeicherter Personeneintrag über den alten Speicherweg geschrieben wird?

Verfahren: Prüfskript `werkzeug/rueckweg-startsaldo-b698166b.probe.js` in einem Checkout von `b698166b` (Datei nach `pruefungen/` kopieren, `npx vitest run
<Datei> --disable-console-intercept`). Es ruft `zusammenfuehren` (derselbe Weg wie Voll- und Teilspeicherung) des alten Stands mit erfundenen Daten auf.
`b698166b` kennt das Feld nicht (kein Treffer in dessen Regeln); es wird als unbekanntes Personenfeld durchgereicht.

Ergebnis (alle Fälle, Wert `{ab, stunden: 20, von, am}` danach unverändert):
- Leitung, Vollspeicherung mit geändertem Eintrag, Feld mitgeschickt: erhalten.
- Leitung, Feld in der Übermittlung nicht enthalten: erhalten (Altwert bleibt).
- Leitung, Feld abweichend (99 h) geschickt: Altwert 20 bleibt, kein Überschreiben.
- Planer und Beschäftigte mit abweichendem Feld: Altwert bleibt.

Grenze: geprüft ist die Zusammenführung der Speicherung (Server). Nicht geprüft: Browserverhalten der Oberfläche von `b698166b` (sie zeigt den Startsaldo nicht an)
und Rechenwerte des Kontos im alten Stand (er rechnet mit `stundenuebertrag`, nicht mit dem Startsaldo). Der Rückweg bleibt damit datenverlustfrei, der Startsaldo
wirkt aber erst wieder nach erneuter Auslieferung des neueren Stands.
