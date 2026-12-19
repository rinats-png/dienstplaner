# F8 – Abnahmeunterlage: Budgets eigener Vorgaben

Stand 04.12.2026 (W84, Zweig `w84/f2-f5-f8` von `origin/acc45/steuerung-archiv`). Grundlage: Betreiberentscheidung 04.12.2026 15:00, F8
(`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1500.md`). Dies ist nur eine Prüfung und Unterlage: kein Bau, keine neue Planungsphase, keine Codeänderung.
Alle Fälle sind synthetisch.

## Die Budgets im Code

| Budget | Wert | Wirkung | Fundstelle |
|---|---|---|---|
| Aktive Vorgaben je Preisstufe | Basis 5 · Pro („Business“) 25 · Enterprise unbegrenzt; eine unbekannte Stufe zählt wie Basis | Speichern abgewiesen | `server/lib/vorgaben.mjs:54-58`, Prüfung `:328-331` |
| Länge der Liste | höchstens 200 Vorgaben | Speichern abgewiesen | `vorgaben.mjs:34-37`, `:283` |
| Aufwand der Testläufe je Anfrage | 50 000 Einheiten (eine größte Vorgabe kostet rund 1 500) | Speichern abgewiesen, mit Text | `vorgaben.mjs:45`, `:304-306` |
| Zeitbudget der Testläufe | 2 000 ms | Speichern abgewiesen („dauern zu lange“) | `vorgaben.mjs:47`, `:307` |
| Wirkung im Plan | 50 aktive Vorgaben je Prüfung, Zeitraum bis 62 Tage, 200 000 Tagesabfragen je Anfrage | Hinweis „offen“, kein stilles Auslassen | `vorgaben.mjs:51`, `server/lib/vorgabenwirkung.mjs:509`, `:536`, `:685` |

**Testlauf (Beleg):**

```
npx vitest run pruefungen/intelligence-vorgaben.test.js pruefungen/intelligence-vorgaben-aufwand.test.js \
  pruefungen/intelligence-vorgaben-wirkung.test.js pruefungen/intelligence-planer-aggregate.test.js --maxWorkers=2
```

Ergebnis am 04.12.2026: 4 Dateien, 158 bestanden, 0 fehlgeschlagen, 0 übersprungen. Die Fälle unten nennen jeweils den Test, der das Verhalten belegt.

## Fälle

### Fall 1 – Kleiner ambulanter Pflegedienst in Basis braucht eine sechste Regel
- **Ausgangslage:** Tarif `basis`, 5 aktive Hausregeln, dazu mehrere Entwürfe.
- **Vorgabe:** Die Leitung aktiviert eine sechste Regel („nach Nachtdienst kein Frühdienst“).
- **Erwartet:** Die Aktivierung wird abgewiesen, und der Text nennt die Grenze. Entwürfe zählen nicht.
- **Tatsächlich:** Die Aktivierung wird abgewiesen: „In dieser Preisstufe sind höchstens 5 aktive Vorgaben möglich (derzeit 6).“ 20 Entwürfe gehen durch.
  Beleg: `intelligence-vorgaben.test.js` › Stufengrenzen › „die sechste aktive Vorgabe wird in Basis abgewiesen …“ ✓
- **Offene fachliche Entscheidung:**
  - Reichen 5 für Basis, wenn ein Betrieb mehrere Einheiten hat? Jede Einheit mit eigener Regel verbraucht einen Platz.
  - Im Code heißt die Stufe `pro`, in Test und Plan „Business“. Welche Bezeichnung soll in Angebot und Oberfläche stehen?

### Fall 2 – Wechsel von Enterprise auf Basis mit 8 aktiven Vorgaben
- **Ausgangslage:** Ein Betrieb hat unter Enterprise 8 aktive Vorgaben und wird auf `basis` umgestellt.
- **Vorgabe:** Danach wird eine neunte Vorgabe aktiviert; eine andere wird deaktiviert.
- **Erwartet:** Die vorhandenen 8 Vorgaben bleiben, die neunte nicht. Deaktivieren bleibt möglich, Löschen nicht (Nachweis).
- **Tatsächlich:**
  - Bestand unverändert: ok.
  - Eine Vorgabe deaktivieren: ok.
  - Eine weitere aktivieren: abgewiesen („höchstens 5“).
  - Beleg: `intelligence-vorgaben.test.js` › „Stufenwechsel nach unten: Bestand bleibt, aber keine weitere aktive Vorgabe“ ✓
- **Offene fachliche Entscheidung:**
  - Soll ein Betrieb über der Grenze nur einen Hinweis bekommen, oder eine Frist, bis zu der er auf 5 reduziert?
  - Zusammenhang mit F2: Ein Tarifwechsel braucht heute keine Zustimmung. Er senkt diese Grenze also ohne Nachweis.

### Fall 3 – Großer Sicherheitsdienst (Enterprise) mit 55 aktiven Vorgaben
- **Ausgangslage:** Enterprise, 55 aktive Muss-Vorgaben (je Objekt, Kunde und Einsatzort). Gespeichert werden dürfen sie, weil Enterprise unbegrenzt ist.
- **Vorgabe:** Prüfung einer Einteilung im Plan.
- **Erwartet:** Alle Vorgaben wirken, oder der Rest wird sichtbar als nicht geprüft gemeldet.
- **Tatsächlich:** Geprüft werden die ersten 50 Vorgaben nach Priorität und Kennung. Für die übrigen 5 kommt ein Hinweis „offen“ (`vorgabeOffen`), aber kein Befund.
  Beleg: `intelligence-vorgaben-wirkung.test.js` › 3. Rechenlast › „mehr aktive Vorgaben als die Obergrenze …“ ✓
- **Offene fachliche Entscheidung:** **„Unbegrenzt“ in Enterprise und die technische Wirkgrenze von 50 widersprechen sich.**
  - Entweder wird Enterprise auf 50 Vorgaben begrenzt,
  - oder die Wirkgrenze wird für Enterprise angehoben, mit neuer Lastmessung,
  - oder die Grenze bleibt und wird im Angebot genannt.

  Eine Werbeaussage „unbegrenzt“ wurde in `website/` und `server/lib/preise.mjs` nicht gefunden.

### Fall 4 – Klinik aktiviert viele große Besetzungsvorgaben auf einmal
- **Ausgangslage:** Klinik mit großen Stationen. Die Vorgaben haben je 300 Personen, die größte Form, die den Testlauf noch besteht.
- **Vorgabe:** Rund 90 solche Vorgaben werden in **einer** Speicherung aktiviert.
- **Erwartet:**
  - Eine Speicherung mit zu viel Rechenlast wird mit Text abgewiesen, und es wird nichts gespeichert.
  - In kleinen Schritten geht es durch.
  - Entwürfe kosten nichts.
- **Tatsächlich:**
  - Die große Speicherung wird abgewiesen: „Der Rechenaufwand für die Tests ist in einer Anfrage zu groß (Grenze 50000) …“, und der Betrieb bleibt unverändert. Das dauert unter 500 ms.
  - Zwei Vorgaben derselben Größe gehen durch.
  - Ein Zeitbudget von 0 ms bricht vor dem nächsten Testlauf ab.
  - 100 Entwürfe gehen durch.
  - Beleg: `intelligence-vorgaben-aufwand.test.js` › „Befund 1: kumuliertes Budget je Anfrage“ (4 Tests) ✓
- **Offene fachliche Entscheidung:**
  - Soll die Oberfläche große Aktivierungen selbst in Schritten speichern?
  - Oder genügt der Hinweis „bitte weniger auf einmal“? Heute muss das die Leitung selbst tun.

### Fall 5 – Jahreszählregel in der automatischen Planung bei knappem Budget
- **Ausgangslage:** Muss-Vorgabe „höchstens N Nachtdienste im Kalenderjahr“; die automatische Planung (Planer) läuft.
- **Vorgabe:** Das Rechenbudget der Anfrage reicht für die Jahreszählung nicht.
- **Erwartet:** Es gibt keinen stillen „bestanden“-Befund und keinen Absturz. Die Vorgabe wird als offen mit Grund gemeldet. Bei Muss setzt die Automatik nicht ein.
- **Tatsächlich:** Ergebnis `[vorgabeOffen, achtung]` mit dem Text „Rechenbudget aufgebraucht“. Es bleibt kein halber Block liegen, es gibt keinen Wurf, und gleiche Eingaben geben das gleiche Ergebnis.
  Beleg: `intelligence-planer-aggregate.test.js` › 4. › „Budget aufgebraucht: offen mit Grund, in der Automatik bei Muss Achtung …“ ✓
  und `intelligence-vorgaben-wirkung.test.js` › „Budget aufgebraucht: Hinweis statt Befund …“ ✓
- **Offene fachliche Entscheidung:**
  - Soll die Planung in diesem Fall Personen mit offener Muss-Vorgabe ganz auslassen (heute: Achtung), oder einen erneuten Lauf mit mehr Budget anbieten?
  - Die Wirkung ist auf einen Zeitraum von 62 Tagen begrenzt, die Aggregate auf 372. Ist das für Jahresregeln ausreichend erklärt?

## Zusammenfassung für die Abnahme

Alle fünf Fälle verhalten sich wie erwartet. Kein Budget lässt eine Vorgabe still durch; jede Abweisung nennt einen Grund. Offen sind nur fachliche Entscheidungen. Die wichtigste ist Fall 3, der Widerspruch zwischen „Enterprise unbegrenzt“ und der Wirkgrenze von 50 Vorgaben.
