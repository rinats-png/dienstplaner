# Release-Hinweis: Stundenkonto ab Kontobeginn und bis heute (ANW-T01-1)

Zweig `fix/stundenkonto`. Betrifft Anzeige, Hinweise, Lohnvorschau offener Monate und künftige Monatsabschlüsse.

## Was sich für bestehende Betriebe sichtbar ändert
- **Laufender Monat:** Das angezeigte Konto rechnet Soll und Ist nur noch bis heute. Bisher galt das ganze Monatsende,
  einschließlich künftiger Tage. Für den laufenden Monat ändert sich der angezeigte Wert deshalb nach der Auslieferung,
  auch ohne Kontobeginn. Abgeschlossene Monate ändern sich nicht.
- **Künftige Monate:** Sie zeigen den Stand von heute mit dem Vermerk „der Monat liegt nach heute“. Bisher zeigten sie eine Hochrechnung zum Monatsende.
- **Fragen an Daten (Intelligence):** „Stundenkonto im Monat …“ nennt den Stand am Fragetag.
- **Planung:** Planer, Reihung, Ersatzvorschläge, Belastung und „Konto danach etwa“ rechnen unverändert bis zum Monatsende (`kontoPrognose`).
- **Trend im Kontoblatt und in der Personalakte:** Er zählt nur Monate mit Konto im laufenden Jahr und lautet „seit &lt;Monat&gt;“ statt „in N Monaten“.

## Kontobeginn
- **Was er bewirkt:** Neue Einstellung `einstellungen.kontobeginn` (Tag), unter „Standorte und Schalter“ → „Beginn der Stundenkonten“. Vor diesem Tag gibt es kein Konto. Ohne Kontobeginn rechnet das Konto wie bisher ab 1. Januar.
- **Wer ihn setzt:** nur die Leitung (org.edit). Der Tag muss nach dem letzten abgeschlossenen, wiedergeöffneten, exportierten oder korrigierten Monat liegen; höchstens zehn Jahre zurück, höchstens ein Jahr voraus. Entfernen ist nicht möglich. Jede Änderung steht mit altem und neuem Tag im Protokoll.
- **Wo er automatisch gesetzt wird:** Neue Betriebe aus dem Selbststart erhalten den Tag der Anlage. Die Betreiber-Neuanlage und `/api/bestand-anlegen` übernehmen keinen mitgeschickten Kontobeginn. Dort setzt ihn die Leitung.
- **Bestandsbetriebe:** Sie bekommen keinen Kontobeginn automatisch. Die Anzeige nennt „Jahresbeginn, kein Kontobeginn festgelegt“.

## Monatsabschluss und Lohn
- **Eintrag am Abschluss:** Der Abschluss hält den verwendeten Kontobeginn am Monatseintrag fest (`kb`). Ohne Kontobeginn gibt es kein Feld, der Eintrag ist dann byte-gleich wie bisher.
- **Korrektur, Wiederöffnen und erneuter Abschluss:** Sie behalten die Grundlage des ersten Abschlusses. Ein später gesetzter Kontobeginn nimmt einem solchen Monat weder Konto noch Mehrarbeitszeile.
- **Altabschlüsse (Schema 1/2):** Sie rechnen ihr Konto wie bisher bis zum Monatsende, ohne den späteren Kontobeginn.
- **Monate, die nach dem Setzen erstmals abgeschlossen werden:**
  - Monate vor dem Kontobeginn: kein Konto, keine Mehrarbeitszeile, kein Prüffall.
  - Der Monat des Kontobeginns: Es zählt nur der Teil ab diesem Tag.

## Offene Betreiberentscheidungen
Kontobeginn für Bestandsbetriebe und Startsaldo sind am 09.12.2026 entschieden (E-KONTO-1 C: Aufgabe statt Automatik; E-KONTO-2 B: Startsaldo je Person), siehe `docs/acc45/E-KONTO-3-ENTWURF.md`, Abschnitt „Folge 09.12.2026“.
Der Jahreswechsel ist entschieden (E-KONTO-3 A), siehe `docs/acc45/E-KONTO-3-ENTWURF.md`.

**Im Dezember 2026 keinen erwarteten Saldo als Stundenübertrag nachpflegen:** Das Konto trägt den Saldo selbst ins Jahr 2027; ein
nachgetragener Wert wirkte doppelt.

**Rückweg und Startsaldo:** Der Rückweg dieses Releases ist `b698166b`; er ignoriert eingetragene Startsalden (es zählt wieder der Stundenübertrag, schon abgeschlossene Monate behalten ihr Konto). Der ältere Stand `f0d1e9c5` kennt Kontobeginn und Jahreswechsel nicht:
alle Konten mit Kontobeginn und ab 2027 die Jahresüberträge springen; er ist nur als zweite Stufe mit dieser dokumentierten Kontowirkung zu verwenden. Einzelheiten: `docs/acc45/E-KONTO-3-ENTWURF.md`.
