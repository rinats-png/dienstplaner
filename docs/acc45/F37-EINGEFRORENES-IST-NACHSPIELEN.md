# F37 – Eingefrorenes Ist: Löschlauf der Leitung vs. Nachspielen nach einer Rücksicherung

Stand: 05.12.2026 · W194 · Konzept und synthetische Tests. **Keine Entscheidung.** Die rechtliche Prüfung steht aus
(Betreiberentscheidung [2026-12-05 11:00](ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md), F37). Es gibt keine produktive Löschung,
keinen neuen Schalter und keinen Produktcode. Tests: `pruefungen/w194-f37-konzept.test.js`, dazu die Probe über HTTP in
`pruefungen/w179-loeschbuch-ohne.test.js` (`it.fails`).

## 1. Befund

Ein Löschlauf ist eine von zwei Arten:

- **über die Schreibkette:** die Teilausführung der Leitung (`POST /api/loeschlauf`) oder das Speichern;
- **direkt mit `raeumen`:** der tägliche Datenschutzlauf im Modus „an“.

Beide buchen im Löschbuch denselben Eintrag `{ art: "loeschlauf", mandantId, tag }`. Mit `CENTRIC_LOESCHWEG_KONTROLLIERT`
kommt noch die Sperrmenge `ohne` dazu.

Nach einer Rücksicherung spielt `bestandBereinigen` (`server/lib/loeschbuch.mjs`) jeden Eintrag nach. Dafür ruft es `raeumen`
direkt auf, mit dem Tag des Eintrags.

Die Kette übernimmt `istEingefroren` nie aus dem Inhalt (`daten.mjs`, WP-16 N4; `rechte.mjs`). Sie behält den Serverstand.
Ein Löschlauf über die Kette löscht deshalb eingefrorenes Ist jenseits der Plandatenfrist **nicht**. Die Antwort sagt das
auch: „entfernt nur der tägliche Datenschutzlauf“. `raeumen` entfernt es dagegen.

**Folge:** Nach einer Rücksicherung fehlt eingefrorenes Ist, das im Original noch stand. Das Nachspielen löscht also mehr als
das Original. Das verletzt die Invariante aus F23 (d): „nie mehr als das Original“.

Was die Tests festhalten (rein, feste Uhr):

| Fall | Original | Nachspielen | Befund |
|---|---|---|---|
| Lauf über die Kette, nicht exportierter Monat jenseits der Frist | eingefrorenes Ist bleibt | entfernt | **ja**, genau dieser Schlüssel, alles andere gleich |
| Datenschutzlauf (`raeumen` direkt) | entfernt | entfernt | nein |
| Monat mit bestätigtem Lohnexport (Lohnunterlage, `lohn.bleibt`) | bleibt | bleibt | nein |
| Serverweg mit Sperre `plan` (vorläufige Frist, S-8) | bleibt | bleibt | nein |
| Eingefrorenes Ist innerhalb der Frist | bleibt | bleibt | nein |

Dazu kommt: Der Eintrag selbst unterscheidet die beiden Wege nicht. `OHNE_CODES` und `SPERR_CODES` kennen keinen Code für das
eingefrorene Ist.

**Wirkung heute:** keine. Das Nachspielen wirkt nur mit `CENTRIC_LOESCHBUCH=true`, und der Schalter ist live aus. Der
Datenschutzlauf steht live auf `vorschau`. Die betroffenen Daten sind nach der Plandatenfrist fällig.

## 2. Was rechtlich offen ist (nicht hier entschieden)

1. Ist das eingefrorene Ist eines abgeschlossenen, **nicht** exportierten Monats eine Zeitaufzeichnung mit der Plandatenfrist?
   Oder ist es eine Unterlage mit eigener, längerer Frist, etwa Nachweis nach § 16 Abs. 2 ArbZG oder Abrechnungsgrundlage?
2. Darf ein Löschlauf, den die Leitung auslöst, solche Unterlagen löschen, oder nur der Lauf des Betreibers?
3. Wenn die Daten fällig sind: Ist eine Löschung, die erst beim Nachspielen geschieht (früher als im Original), zulässig oder
   sogar geboten? Oder muss das Nachspielen den Stand des Originals genau treffen?

Die Antworten entscheiden zwischen den Varianten. Die Varianten unten sind dafür vorbereitet, keine ist vorgezogen.

## 3. Ziel für jede Variante

- Nach einer Rücksicherung ist der Stand jedes Betriebs gleich dem Original. Gelöschtes kehrt nicht zurück, und nichts wird
  über das Original hinaus gelöscht.
  - Test: `it.fails` „Lauf über die Kette: Nachspielen = Original“.
- Ohne Schalter bleibt alles bytegleich wie heute: Löschbuch, Bestände, Protokolle.
- Exportierte Monate bleiben bis zur eigenen Frist der Lohnunterlagen, wie bisher.

## 4. Varianten

### A – Marke im Eintrag (Sperrcode „istEingefroren“)

Läufe über die Kette buchen in `ohne` zusätzlich den Code `istEingefroren`. `raeumen` kennt die Sperre und behält das
eingefrorene Ist. Das Nachspielen trifft damit das Original. Der Datenschutzlauf bucht den Code nicht.

- **Für:** genaue Integrität; folgt dem bestehenden Muster aus F23 (d) (`ohne`, Schnittmenge je Tag); der Datenschutzlauf
  bleibt der einzige Weg, der eingefrorenes Ist entfernt.
- **Gegen:**
  - Das Löschbuchformat wird erweitert (neuer Code im MAC).
  - Ein älteres Bild weist einen solchen Eintrag ab (fail-closed 503). Das betrifft den Rückweg nach einem Rollback und muss
    dokumentiert werden.
  - Einträge vor der Änderung bleiben mehrdeutig; sie werden wie heute nachgespielt.
- **Umfang:**
  - `SPERR_CODES`/`OHNE_CODES` um einen Code ergänzen.
  - `raeumen`: Sperre für das eingefrorene Ist.
  - `daten.mjs`: die Teilausführung setzt den Code in die Sperrmenge.
  - Speichern über PUT: als Serverweg buchen, so wie in F23 Korrektur Y (offen, NIEDRIG).
  - Alles nur hinter einem **dunklen** Schalter. Er wird erst nach der Entscheidung angelegt, nicht in W194.
- **Tests:** `it.fails` „A: Sperrcode bekannt“, `it.fails` „A: raeumen mit der Sperre behält“, `it.todo` für Buchung und
  Rückweg.

### B – Original angleichen (die Kette löscht auch)

Der Löschlauf der Leitung entfernt eingefrorenes Ist nicht exportierter Monate jenseits der Frist selbst, als Serveraktion
nach der Kette, wie der Standort-Schritt aus F23 (a). Vorschau und Bericht nennen die Zahl.

- **Für:** Original und Nachspielen sind gleich, ohne Formatänderung im Löschbuch. Fällige Daten gehen früher.
- **Gegen:** Das setzt voraus, dass die rechtliche Prüfung Frage 1 und 2 im Sinn der Plandatenfrist beantwortet. Die Leitung
  löscht dann Unterlagen eines abgeschlossenen Monats, und die Prüfsumme des Abschlusses muss neu gebunden werden (wie beim
  Standort).
- **Tests:** `it.todo` B.

### C – Eigene Eintragsart für den Datenschutzlauf

Der Datenschutzlauf bucht `{ art: "datenschutzlauf" }`. Beim Nachspielen entfernt nur diese Art eingefrorenes Ist; ein
`loeschlauf` behält es.

- **Für:** klare Trennung der Wege, ohne Code in `ohne`.
- **Gegen:**
  - neue Eintragsart (Formatänderung wie A);
  - Altbestand: Einträge alter Form könnten Datenschutzläufe sein. Behielte das Nachspielen dort das eingefrorene Ist, käme
    Gelöschtes zurück. Das ist datenschutzrechtlich schlechter als der Befund. Alte Einträge werden deshalb wie heute
    nachgespielt.
- **Tests:** `it.todo` C.

### D – Status quo, dokumentiert

Das Nachspielen entfernt weiter überfälliges eingefrorenes Ist. Die Abweichung wird als bewusste Ausnahme der Invariante
festgehalten. Das Restore-Protokoll nennt die Zahl der Tage, die über das Original hinaus entfernt wurden.

- **Für:** kein Formatwechsel, keine neue Logik. Die Daten sind fällig.
- **Gegen:** Die Invariante gilt nicht mehr uneingeschränkt. Das ist nur tragbar, wenn die rechtliche Prüfung sagt, dass fällige
  Zeitaufzeichnungen auch früher als im Original gelöscht werden dürfen.
- **Tests:** `it.todo` D. Der Test der Invariante bliebe dann als dokumentierte Ausnahme rot (`it.fails`).

## 5. Gegenüberstellung

| | A Marke | B Angleichen | C Eintragsart | D Status quo |
|---|---|---|---|---|
| Invariante „nie mehr als das Original“ | erfüllt | erfüllt | erfüllt (neue Einträge) | Ausnahme |
| Gelöschtes kehrt zurück | nein | nein | nein, solange alte Einträge wie heute | nein |
| Formatänderung Löschbuch | ja (Code) | nein | ja (Art) | nein |
| Rückweg auf ein älteres Bild | 503 bei neuen Einträgen | frei | 503 bei neuen Einträgen | frei |
| setzt rechtliche Einordnung voraus | nein (behält) | ja (löscht früher) | nein (behält) | ja (löscht früher) |
| Aufwand | mittel | mittel | mittel | klein |

Die Varianten A und C behalten Daten bis zum Datenschutzlauf. Sie greifen der rechtlichen Prüfung am wenigsten vor. B und D
setzen voraus, dass frühere Löschung fälliger Daten zulässig ist.

## 6. Nächste Schritte (nach der rechtlichen Prüfung)

1. Variante entscheiden (Betreiber).
2. Je nach Variante die passenden `it.todo` in Tests umwandeln und die `it.fails` grün machen.
   - Das betrifft auch das `it.fails` in `w179-loeschbuch-ohne.test.js`.
3. Umsetzung zuerst dunkel hinter einem neuen Schalter (A/C) bzw. als Serveraktion mit Vorschau (B). Den Rückweg in
   `F23-LOESCHWEG.md` ergänzen.
4. `CENTRIC_LOESCHBUCH` und `CENTRIC_DATENSCHUTZLAUF` bleiben bis dahin unverändert (aus bzw. `vorschau`).
