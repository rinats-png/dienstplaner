# Variante C (inkrementeller Teil-PUT): Umsetzungsplan

Stand 09.12.2026, Zweig `variante-c/vorbereitung-0912` von `acc45/steuerung-archiv` @ `950971b0`. Nur Planung und ein
Charakterisierungstest (`pruefungen/varc-ausgangsstand.test.js`). Kein Produktcode, kein Schalter, keine Produktion,
keine Löschwirkung. `daten.mjs`, `bestand.mjs` und `speicher.js` sind unverändert.

Grundlage: `VARIANTE-C-ENTWURF.md` (W146, 05.12.), `TEILPUT-STUFE2.md`, `WP48-TEILSPEICHERUNG.md` 2.8/4.4,
`LASTGRENZEN-UEBERSICHT.md`, `LASTABNAHME-VORMERKUNG.md`, `N14-ORAKEL.md`, `wp48-nachweis.md` (W208),
`ENTSCHEIDUNG-BETREIBER-2026-12-06.md` (Reihenfolge, N-14, WP-48.9, F22) und `-2026-12-09.md` (Fertigstellungsmodus,
Priorität 2). Alle Teilschritte gehören zum bestehenden Paket „Variante C“; es entstehen keine neuen Hauptpakete.

Zeilenangaben beziehen sich auf `950971b0`: `daten.mjs` = `server/funktionen/daten.mjs` (6277 Zeilen),
`bestand.mjs` = `server/lib/bestand.mjs` (1381 Zeilen).

## 1. Abgleich des Entwurfs mit dem Code

### 1.1 Verweise aus Entwurf und TEILPUT-STUFE2, heute

| Gegenstand | Entwurf (05.12.) | heute | Änderung in der Sache |
|---|---|---|---|
| Raumsperre des Schreibwegs | `daten.mjs:1954` | `daten.mjs:2154` bis `2999` | Die Kette ist von ≈ 600 auf ≈ 850 Zeilen gewachsen, siehe 1.2 |
| strenges Lesen aller Scherben | `daten.mjs:1957` | `daten.mjs:2158` | gleich (`segmente: true`, im Teilweg `merken: false`) |
| virtueller Rumpf im Teilweg | `daten.mjs:1987–1991` | `daten.mjs:2192–2215` | Wiederholschutz (`anfragePruefen`, `2180`) davor, `gestaltVorab` danach |
| unveränderte Scherben | `daten.mjs:2081` | `daten.mjs:2311` | gleich |
| Stempel-Integrität, eigene Ist-Zeit, Abschluss | `daten.mjs:2095–2140` | `daten.mjs:2325–2376` | dazu W204 (siehe 1.2) |
| Rechte und Zusammenführen | `daten.mjs:2167` | `daten.mjs:2410` | davor Teilrollen-Sichtfenster (W201, `2393–2408`) |
| `stempelSichern` | `daten.mjs:2319–2321` | `daten.mjs:2647–2668` | gleich |
| Fachprüfung | `daten.mjs:2357` | `daten.mjs:2686–2716` | gleich, mit Nachtragsprotokoll (W189) |
| Gestalt | `daten.mjs:2489` | `daten.mjs:2860` | gleich |
| Schreiben | `daten.mjs:2554` | `daten.mjs:2926` | `bestandSchreiben` mit `gelesen`, `planProtokoll` (F36) |
| Antwort des Teilwegs | `daten.mjs:2595` | `daten.mjs:2989–2997` | gleich |
| `bestandLesenAuswahlStreng` | `bestand.mjs:1177` | `bestand.mjs:1235` | **hat jetzt Aufrufer**: Stempeln segmentweise (`daten.mjs:3172`), Abschluss segmentweise (`daten.mjs:4192`) |
| `teileSchreiben` | `bestand.mjs:1062`, „ohne Aufrufer“ | `bestand.mjs:1119` | **hat jetzt Aufrufer** (`daten.mjs:3187`, `4178`, `4213`); erprobt, aber ohne Plan-Invarianten, siehe 1.3 |
| Revisionsabgleich, Hash-Vermerk | `bestand.mjs:791–795` | `bestand.mjs:836–860` | gleich |
| Strukturhorizont | `schutzdurchsetzung.mjs:83`, `603` | `:83`, `:610`, `:634`, `:651` | gleich; **Bezug ist „heute“**, nicht die geänderte Zelle (Umfeld heute − 7 bis heute + 127 Tage) |
| Ursache Standort-Altlast | `stempelintegritaet.mjs:306–313`, `:299`, `:301` | `:292–326`, Ausnahme A1 `:316`, zweites Paar `:318` | gelöst über F23 (a) W183 (`standortLoeschen`, dunkel hinter `CENTRIC_LOESCHWEG_KONTROLLIERT`) |
| `stempelSichern` | `stempelintegritaet.mjs:342` | `:422` / Schritte `:427` | gleich |
| `stempelWiderspruch` / `selbstErfassungWiderspruch` | `:174` / `:146` | `:219`/`:224` / `:167`/`:172` | W204: „Weglassen ist Löschen“ auch für die eigene Ist-Zeit (`:191–200`) |
| Rückweg-Images im Entwurf | `73cb0ceb`, `5a1dca7b` | Produktion `b698166b`, Rückweg `f0d1e9c5` | Rückweg-Prüfung gegen die heutigen Images |

### 1.2 Was sich seit 05.12. geändert hat

- **Prüfnetz AP 1 fertig:** W147 (Rahmen) und W177 (Netz, 55 Tests, 9 `it.todo`) laufen in `pruefung:wp48-teilweg`.
- **N-14-Orakel:** W216 (66 Fälle, Rollen und Zugänge), W218 (38 Schreibwege mit Hash je Scherbe und Liste `geaendert`),
  W228 (Nebenspuren: Protokoll, Standvermerke, Zeiger, Metadaten, Importvorgang, Löschbuch), N14-REST bis 09.12.
  (409 nach verlorenem Schreiben, Größengrenzen, Abbrüche, Zugangsart Konto). Offen laut `N14-ORAKEL.md` §7: 409-Wege der
  Module, Zugangsart „Zugangscode“. Beide berühren den Teilweg nicht; das Netz für C gilt damit als vollständig im Sinne
  von N-14, sobald die beiden Reste geschlossen oder bewusst ausgenommen sind.
- **W204 ausgeliefert** (`W204-REL-AUSLIEFERUNG-2026-12-08.md`). Für C wichtig: frühere Personalnummern (Kern,
  `personalnummerVerlaufVoll`, `personalnummerFristNeu`) und „Weglassen ist Löschen“ für die eigene Ist-Zeit in
  unveränderten Monaten. Beides prüft heute gegen den ganzen Bestand.
- **Neu in der Kette** (alle für Voll- und Teilweg): Plan-Nachtrag (W189, dunkel), Dienstart-Archiv, Bedarf und
  Tageszuordnung je Einheit, Kalendertag- und Pausenprüfung, Austritt (W250), Modellkürzung, Ruhezeit-, Mindestgruppen-,
  Rufmerker-, Grenz- und Tarifbindungsprüfung, Betriebsliste (W225), Speicherweg-Anonymisierung (W248b),
  Protokollzeilen (Jugendschutz, Vertretung, Kontobeginn, Jahresübertrag, Startsaldo). Die vollständige Liste mit
  Einordnung steht in Anhang A und ist durch `varc-ausgangsstand` gepinnt.
- **F36 (W188):** `bestandSchreiben` übernimmt Plandaten jenseits der Frist nicht, wenn sie gespeichert fehlen
  (`plandaten-frist.mjs`, aufgerufen in `bestand.mjs:704`). B-W177-1 ist damit erledigt.
- **WP-48.9:** Letzte Matrix ist W208 (05.12., lokal, Node 24): Teil-PUT p95 bei 400 × 36 = 7710 ms, Blockade 208 ms.
  Seitdem ist **keine** Messung gelaufen: weder der volle Matrixlauf mit `werkzeug/wp48-lastlauf.mjs` (je Zelle dreimal,
  Nr. 6/7; `BACKLOG-ABGLEICH-2026-12-07.md` Nr. 2) noch die produktionsnahe Messung nach W204. Die Kette ist seitdem
  gewachsen; W208 ist als Ausgangswert für C **veraltet** (Messplan M0).
- **Schalter:** `CENTRIC_TEILPUT_INKREMENTELL` ist nirgends registriert. Das ist richtig so bis C6.

### 1.3 Folgerungen für den Entwurf (Korrekturen)

1. **Schreiber-Parität fehlt.** `bestandSchreiben` und der Segmentschreiber `teileSchreiben` unterscheiden sich in
   mindestens folgenden Punkten. Die Liste ist aus dem Quelltext gelesen und **nicht als vollständig nachgewiesen**;
   C5 beginnt mit einem Zeile-für-Zeile-Abgleich beider Funktionen, und jede weitere Abweichung kommt hierher.
   - Ohne Entsprechung im Segmentschreiber: F36 (`plandatenFristSichern`, `bestand.mjs:704`) samt Protokollzeile
     `plan-verworfen` (`:628–631`), Löschbuch (`loeschungenVermerken`, `:638–640`), Art.-16-Nachträge
     (`berichtigungenAbgleichen`, `:667`), Mitwirkende einer laufenden Korrekturrevision (`korrekturMitwirkendeEintragen`,
     `:788–818`).
   - **Scherben-Löschung bei Weglassen:** Der volle Weg löscht jede gespeicherte Scherbe, die im neuen Stand fehlt
     (`schreibeAlles`, `:912–927`); der Segmentschreiber löscht nur ausdrücklich leer übergebene Scherben (`:1188–1195`)
     und lässt nicht genannte unberührt. **Festlegung für C5:** Jede Scherbe der Auswahl, die nach der Kette keine Einträge
     mehr hat, wird als leere Scherbe übergeben; Scherben außerhalb der Auswahl werden nie genannt.
   - **Wiederanlauf:** Der volle Weg schreibt ein liegendes Journal zu Ende und schreibt dann weiter; der Segmentschreiber
     schreibt es zu Ende und meldet bei unpassendem Zeiger, Vermerk oder Verzeichnis `unbestimmt` (`:1152–1169`).
   - **Altbestand:** Nur der volle Weg zerlegt einen unzerlegten Altbestand und sichert ihn vorher (`altbestandSichern`,
     `:960–990`); der Segmentschreiber meldet dann `unbestimmt`.
   - **Abgleich:** nur der volle Weg führt bei veraltetem Stand drei Wege zusammen (`:836–860`); der Segmentschreiber
     vergleicht streng.
   Seine heutigen Aufrufer (Stempeln, Abschluss) bauen die Teile selbst aus dem gespeicherten Stand und brauchen die
   Plan-Invarianten nicht. Der Teilweg dagegen schreibt Benutzerdaten; ohne sie wäre C nicht gleichwertig. Gepinnt in
   `varc-ausgangsstand` Teil 2 (nur Textpin der Funktionsnamen) und Teil 3 (Verhalten F36); Abhilfe in C5.
2. **Kein Drei-Wege-Rückfall nötig (AP 6 des Entwurfs).** Der Teilweg liest unter der Raumsperre und schreibt mit genau
   diesem Stand (`daten.mjs:2210`); alle Schreiber des Raums nehmen dieselbe Sperre. Ein Konflikt in `teileSchreiben`
   kann deshalb nur ein Fehler sein. Dasselbe gilt für `unbestimmt` und `epoche`: Die Auswahl wurde unter derselben Sperre
   streng gelesen, ein solches Ergebnis heißt, dass sich die Ablage widerspricht. C antwortet in allen drei Fällen
   fail-closed (503, nichts geschrieben, Protokoll) statt zusammenzuführen oder still auf Stufe 1 zu wechseln. Das `it.todo` in W177 (AP 6) wird zu „unter gehaltener Sperre entsteht kein Konflikt“.
3. **Horizont hängt an „heute“ und nicht nur an der Struktur.** Bei einer Strukturänderung braucht die Fachprüfung die
   Monate von heute − 7 bis heute + 127 Tage (5–6 Scherben), unabhängig von der geänderten Zelle. Dasselbe gilt beim
   Aufheben, Kürzen oder Ändern einer Abwesenheit: Die Fachprüfung prüft dann Tage von heute bis heute + 120 mit
   Monatsdaten (B-H5, `schutzdurchsetzung.mjs:602–627`), obwohl `strukturAenderung` (`planStrukturSchritte`, `:133–155`)
   Abwesenheiten gar nicht erfasst. Die Auswahl darf sich deshalb nicht auf `strukturAenderung` stützen (Abschnitt 2;
   gepinnt in `varc-ausgangsstand` Teil 5).
4. **Grenzen der Auswahl.** Ein Teil-PUT darf bis 5000 Zellen tragen (`TEILE_GRENZEN`). C braucht eine Obergrenze der
   Auswahl (Vorschlag 8 Scherben); darüber Stufe 1.
5. **Schrumpfung.** `schrumpfung` zählt Kernlisten und alle Einteilungen. Auf der Auswahl gerechnet ist der Anteil nie
   kleiner als auf dem ganzen Bestand (gleicher Verlust, kleinerer Nenner). Liegt er auf der Auswahl unter der Schwelle,
   liegt er es auch ganz; sonst Stufe 1 (dort genaue Rechnung und Sicherung vor Verlust aus dem ganzen Stand).
6. **Korrekturrevision.** Bei laufender Korrektur braucht der Mitwirkenden-Vermerk die Scherben des Jahres bis zum
   Korrekturmonat. Selten; Stufe 1. Die Bedingung wird **raumweit** geprüft wie in den bestehenden segmentweisen Wegen
   (`mandanten.some(hatLaufendeKorrektur)` auf dem Kern, `daten.mjs:3173`, `:4193`) und wie `bestandSchreiben`, das alle
   Betriebe des Raums durchgeht (`bestand.mjs:788`). Ein Betrieb mit laufender Korrektur schaltet damit C auch für die
   anderen Betriebe des Raums ab; das ist selten, gleich gebaut wie die vorhandenen Wege und damit einfacher zu prüfen.
7. **Speicherweg-Anonymisierung (W248b).** Fällige Anonymisierungen beim Speichern können Monatsdaten außerhalb der
   Auswahl betreffen (eingefrorenes Ist). Stufe 1, solange `speicherwegAnonym` etwas liefert.
8. **Löschweg** (`POST /api/loeschlauf`) bleibt Stufe 1: selten, braucht alle fälligen Monate.
9. **Gestalt:** Die Längen- und Tiefenprüfung läuft heute über den ganzen Bestand. Ein solcher Altfehler in einem
   unveränderten Monat würde unter C nicht mehr sperren. Das ist die beschlossene Folge von 1b; C4 nimmt ihn in
   `KUENFTIG_1B` auf.
10. **Startsaldo je Person (E-KONTO, nach `950971b0` auf acc45).** Die Protokollzeilen
    (`startsaldoEintragProtokollZeilen`, `daten.mjs:2976`) lesen nur `personen[].startsaldo` im Kern und schreiben nichts
    in den Bestand (Klasse K). Für C5 heißt das nur: Die Zeile muss auch auf dem C-Weg nach dem Schreiben entstehen (I9,
    W228). Wichtiger ist die Annahmeprüfung in `zusammenfuehren` (`startsaldoZusammen`, `rechte.mjs`): Über
    `startsaldoWirkung` → `fruehereKontoMonate` (`stundenkonto-uebertrag.mjs:211–212`) liest sie das eingefrorene Ist,
    also **Monatsdaten früherer Jahre**. Auf einer Auswahl ohne diese Monate könnte ein Startsaldo angenommen werden, den
    Stufe 1 abweist (fail-open). Festlegung: Ändert die Anfrage einen Startsaldo, gilt Stufe 1 (selten, nur Leitung).
    Allgemein prüft C2 jede Regel in `zusammenfuehren` (Klasse G) auf Zugriffe auf Monatsfelder.
11. **Gewinnschätzung.** Die meisten neuen Schritte arbeiten auf dem Kern und sind billig. Neu über alle Monate laufen
    Kalendertag- und Pausenprüfung, F36 und die W204-Prüfung. Die Schätzung des Entwurfs (≈ 0,4–0,7 s bei 400 × 36)
    bleibt plausibel, ist aber erst nach M0 belastbar.

## 2. Zielbild und Auswahlregel

**C, wenn alle Bedingungen gelten** (sonst Stufe 1 wie heute, gezählt im Protokoll als `teilweg-stufe1:<Grund>`):
`CENTRIC_TEILSPEICHERUNG` und `CENTRIC_TEILPUT_INKREMENTELL` genau `true`; Weg ist der Teilweg (nicht Voll-PUT, nicht
Löschweg); Rolle mit Teilweg; `bestandLesenAuswahlStreng` liefert einen Stand (kein Journal, Zeiger und Vermerk passen);
Auswahl ≤ 8 Scherben; keine laufende Korrektur im Raum (raumweit, siehe 1.3 Nr. 6); `speicherwegAnonym` leer; kein geänderter Startsaldo (1.3 Nr. 10); Schrumpfung auf der Auswahl unter
`SICHERUNGSSCHWELLE`.

**Auswahl** (nur Scherben des eigenen Betriebs, Kennung `betriebId::JJJJ-MM`, analog `stempelAuswahl` und
`abschlussAuswahl`):
- Monat jeder geänderten Zelle;
- Nachbarmonat, wenn eine Zelle ≤ 7 Tage vom Monatsrand liegt (Ruhezeit, Wochenhöchstzeit);
- **bei jeder Kernänderung** alle Monate von heute − 7 bis heute + 127 Tage. Ausgenommen sind nur Kernfelder einer
  ausdrücklichen, geprüften Liste ohne Wirkung auf die Fachprüfung (C1 legt sie an; jedes Feld darin braucht einen
  Test, dass die Fachprüfung es nicht auswertet). Nicht ausreichend ist `strukturAenderung`: sie erfasst zum Beispiel
  Abwesenheiten nicht (1.3 Nr. 3). Unbekanntes Kernfeld = Horizont (fail-closed);
- nach F22 2b der Grenzmonat des Plan-Stichtags und des Standort-Stichtags, wenn er Einträge hat;
- der Kern immer ganz (Rechte, Sicht, `imBereich`, Kernprüfungen).

Gelesen, geprüft, zerlegt und geschrieben wird nur die Auswahl; die Abdrücke aller übrigen Scherben übernimmt der
Segmentschreiber aus dem Vermerk. Datenformat, Scherbenschlüssel und Hash-Vermerk bleiben gleich.

## 3. Invarianten (Datenintegrität und Mandantentrennung)

| Nr. | Invariante | Nachweis |
|---|---|---|
| I1 | **Gleichwertigkeit:** Für jede Anfrage gleicher Status, Code, Text, gleiche Ablage und gleiche Nebenspuren wie Stufe 1; Ausnahmen nur benannt (`HEUTE_ANDERS`, `KUENFTIG_1B`) | W177, W216/W218/W228 mit Schalter an (C6) |
| I2 | **Mandantentrennung:** Scherben anderer Betriebe werden weder gelesen noch geschrieben noch gelöscht; die Auswahl entsteht nur aus dem Betrieb der Sitzung | `varc-ausgangsstand` Teil 4 (heute: liest alle, auch m2), umgestellt in C1 |
| I3 | Kern immer ganz und streng gelesen; Rechte, Sicht und Kernprüfungen aus dem ganzen Kern | W177 Schutzfälle |
| I4 | **Gleiche Auswahl auf allen Seiten:** gespeicherter Stand, virtueller Rumpf und `unveraendert` decken dieselben Monate; „Weglassen ist Löschen“ (W204) und Stempel-Integrität gelten nur innerhalb der Auswahl | Mutante „Auswahl nur einseitig“ muss rot werden |
| I5 | Stand compare-and-set unter derselben Sperre, Epoche Pflicht; `konflikt`, `unbestimmt` und `epoche` aus dem Segmentschreiber = 503 ohne Schreiben, nie still zusammengeführt oder umgeleitet | W177 Parallelität, neue Fälle C5 (alle drei Ergebnisse eingeschleust) |
| I6 | **Schreiber-Parität:** alle Punkte aus 1.3 Nr. 1 auf dem C-Weg (F36 mit Protokollzeile, Löschbuch, Art.-16-Nachträge, Korrektur über Rückfall, leer gewordene Scherbe der Auswahl als leere Scherbe); Liste erst nach dem Abgleich in C5 als vollständig zu betrachten | `varc-ausgangsstand` Teil 2 (Text) und 3 (Verhalten), umgestellt in C5; W218/W228 mit Schalter an |
| I7 | Kein neues Datenformat; ältere Images lesen den Stand | W177 Rückweg, Datenverträglichkeit hin und zurück |
| I8 | Fail-closed: jede Unsicherheit (Auswahl leer, unlesbare Scherbe, Grenze, unbekannter Fall) führt zu Stufe 1 oder 503, nie zum Überspringen einer Prüfung | Mutanten, Grenzfälle |
| I9 | Protokoll, Standvermerk, Zeiger, Metadaten und Löschbuch wie Stufe 1 | W228-Nebenspuren mit Schalter an |
| I10 | Rechte nie weiter als heute: Teilrollen-Sichtfenster, Betriebsrat ohne Teilweg, Beschäftigte nur eigene Zellen | W216 (11 Zugänge), W177 Schutzfälle |

## 4. Teilschritte

Reihenfolge = Nummer. Jeder Schritt wird committet und gepusht, bevor der nächste beginnt. Modell: Opus für C2, C3, C5
und die unabhängigen Reviews (Datenintegrität, Mandantentrennung); Sonnet für C0, C1, C4, C6.

| Schritt | Inhalt | Dateien | Prüfung (rot vorher, grün nachher) | PT |
|---|---|---|---|---|
| **C0** | Ausgangsstand pinnen (dieser Zweig); Ausgangsmessung M0 | Test, Doku | `varc-ausgangsstand` grün; M0 im Nachweis | 0,5 |
| **C1** | `teilwegAuswahl(kern, rumpf, sitzung, heute)` als reine Funktion; Lesen mit `bestandLesenAuswahlStreng`; Liste wirkungsloser Kernfelder; Rückfallgründe | neue `server/lib/teilweg-auswahl.mjs`, `daten.mjs` hinter Schalter | Einheitstests Monats-/Jahresgrenze, Horizont bei Struktur- **und** Abwesenheitsänderung, Grenzmonat, Obergrenze; Teil 4 umgestellt (nur Auswahl von m1) | 1–1,5 |
| **C2** | Prüfungen auf der Auswahl (Klassen M und U), Kernprüfungen ganz (K); I4 | `daten.mjs` | W177 Orakel und Schutzfälle mit Schalter an; Mutanten (I4) | 1,5–2 |
| **C3** | `stempelSichern` und Fristen nach F22 2b (Grenzmonat) | `daten.mjs` | W177 Teil 3 und die zwei `it.todo` AP 4 | 1 |
| **C4** | Gestalt auf der Auswahl nach 1b; nächtlicher Hinweislauf für Altfehler (nur Meldung an die Leitung des Betriebs, ändert und sperrt nichts) | `daten.mjs`, Hinweislauf im täglichen Lauf | `KUENFTIG_1B` (4 `it.todo`) erfüllt; Längenprüfung als benannte Abweichung | 1 |
| **C5** | Zeile-für-Zeile-Abgleich `bestandSchreiben`/`teileSchreiben`; Schreiben über `teileSchreiben` mit Parität (1.3 Nr. 1: F36 mit Protokollzeile, Löschbuch, Berichtigungen, leere Scherben der Auswahl; Korrektur über Rückfall); `konflikt`/`unbestimmt`/`epoche` = 503 | `bestand.mjs` (Option des Segmentschreibers, ohne Wirkung auf Stempeln und Abschluss), `daten.mjs` | Teil 2/3 umgestellt; W136/WP-48.7 unverändert grün; W218/W228 mit Schalter an | 1–1,5 |
| **C6** | Schalter voll registrieren (`schalter.mjs`, `.env.example`, `haertung-soll.json`, `RELEASE-SCHALTER.json`, Handbuch, Inventurkonsole); W177-NEU auf Schalter an; N-14-Orakel mit Schalter an als Gegenprobe; Mutanten | Registerdateien, Tests | `w71`, Härtung, W177, W216/W218/W228 | 1 |
| **C7** | Messung M2, unabhängiges Opus-Review, Volllauf durch den Koordinator, Lastabnahme und Vorlage zur Aktivierung | Nachweis | Messplan, Abnahme 4.4 | 0,5–1 + Betreiber |
| | **Summe** | | | **7,5–9,5** |

**Stand 13.12.2026 (Zweig `lokal/variantec-1213`):** C1 als reine Auswahl gebaut (`server/lib/teilweg-auswahl.mjs`,
`pruefungen/varc-c1-auswahl.test.js`), noch ohne Aufrufer in `daten.mjs`: Die Verdrahtung kommt zusammen mit C2, weil die
Prüfungen auf einer kleineren Lesemenge erst dort gleichwertig gemacht werden. Teil 4 des Ausgangsstands bleibt deshalb
unverändert. Liste wirkungsloser Kernfelder leer (jede Kernänderung = Horizont), Grenzmonate immer in der Auswahl.

C5 (Schreiber-Parität) ebenda: Zeile-für-Zeile-Abgleich ergab neben den vier Punkten aus 1.3 Nr. 1 einen fünften, seit
dem Plan neuen: Personenverknüpfungen (`verknuepfungenMerken`, Variante A vom 12.12.) fehlten im Segmentschreiber; jetzt im
Pin. `teileSchreiben` hat die Option `paritaet` (nur für C; Stempeln, Abschluss und Wirkungsbeginn ohne Option unverändert):
Art.-16-Nachträge, F36 samt Protokollzeile, leer gewordene Scherbe der Auswahl, Löschbuch und Verknüpfungen über dieselbe
Hilfe wie `bestandSchreiben` (`nebenspurenNachSchreiben`). Mitwirkende einer Korrektur bleiben Rückfall (C1). Fail-closed
`unbestimmt` bei einem Nachtrag auf einem Monatsfeld. Gleichwertigkeit gegen `bestandSchreiben` in
`pruefungen/varc-c5-paritaet.test.js` (Bestand und Abdrücke gleich). Offen in C5: Aufruf vom Teilweg aus und 503 bei
`konflikt`/`unbestimmt`/`epoche` (mit C2).

**C2 (Zweig `lokal/variantec2-1213`, 13.12.):** Aufruf im Teilweg hinter `CENTRIC_TEILPUT_INKREMENTELL` (nur mit
`CENTRIC_TEILSPEICHERUNG`, `teilputInkrementellAn` in `schalter.mjs`). Die Kette ist die Funktion `kette` in `daten.mjs`;
mit Schalter läuft sie zuerst als Versuch auf Kern und Auswahl, schreibt über `teileSchreiben` mit Parität (dazu
`nachweisDurch` und die Zählung `geschrieben` wie `bestandSchreiben`) und meldet sonst vor dem Schreiben `{ stufe1: Grund }`;
dann läuft dieselbe Anfrage unter derselben Sperre den heutigen Weg. Protokollzeilen des Versuchs warten bis zum Schreiben
bzw. zur Antwort (ein Rückfall hinterlässt keine). Rückfälle: Kernänderung (`kern`, vor dem Lesen: Löschen einer Dienstart
liest alle vergangenen Einteilungen, Schutzangaben und § 34a Tage hinter dem Horizont, Startsaldo frühere Konto-Monate),
Auswahl nicht lesbar oder zu groß (Gründe aus C1), Konflikt oder fehlender Betrieb beim Abgleich (die Absage nennt die
Versionen aller Monate), fällige Anonymisierung beim Speichern, `strukturAenderung`, Schrumpfung ab der Schwelle,
Monatsdaten außerhalb der Auswahl. Gezählt je Grund im Arbeitsspeicher (`rueckfaelle()`), nicht im Betriebsprotokoll
(sonst wiche die Nebenspur vom heutigen Weg ab, I9). `konflikt`/`unbestimmt`/`epoche` des Segmentschreibers: 503
`TEILWEG_ABLAGE`, nichts geschrieben, eine Protokollzeile. **Umfeld korrigiert:** ± 65 Tage um jede Zelle statt ± 7 (die
Fachprüfung je Einteilung liest für § 5 Abs. 2 ArbZG 64 Tage, `ruhezeit-ausnahme.mjs`), alle Monate dazwischen.
Nachweis `pruefungen/varc-c2-kette.test.js` (in `pruefung:wp48-teilweg`): Schalter aus (fünf Werte; „true“ ohne
Teilspeicherung) byte-gleich und ohne Lesen der Auswahl; Schalter an je Rolle (Leitung, Planung, Beschäftigte, Leitung
Betrieb 2, Betriebsrat) für Plan, Ist, Abschluss, Umfeld über die Monatsgrenze, neue und entfallende Scherbe,
Kernänderung und Konflikt: Antworten byte-gleich, Ablage und Protokoll inhaltlich gleich (der Standvermerk trägt die
Abdrücke in anderer Schlüsselfolge); Mutante „Umfeld 0 Tage“ wird rot. Benannte Abweichungen unter C: eine unlesbare
Scherbe außerhalb der Auswahl sperrt nicht mehr (sie wird nicht gelesen); ein Gestalt-Altfehler außerhalb der Auswahl
sperrt nicht mehr (F22 1b, C4). Offen in C2: Durchsicht der Regeln in `zusammenfuehren` (Klasse G) und der Branchenmodule
auf Fenster über ± 65 Tage hinaus (bisher nur durch das Orakel abgedeckt), weitere Mutanten aus §6 Nr. 4. Der
Schalter ist registriert (13.12.: `.env.example`, `haertung-soll.json`, `RELEASE-SCHALTER.json`, Handbuch,
Inventurkonsole; Vorgabe aus). Aus C6 offen: W177-NEU und das N-14-Orakel mit Schalter an.

**C4 (13.12.):** Die Gestaltprüfung läuft auf dem C-Weg auf Kern und Auswahl (mit C2); ein überlanger Altwert außerhalb
der Auswahl sperrt nicht (benannte Abweichung 1b). Hinweislauf `server/lib/altfehler-hinweis.mjs` im täglichen Lauf, nur
mit Schalter: Form- und Bezugsfehler in früheren Monaten an die Leitung des eigenen Betriebs, nur in der App, ohne
Personenangaben, je Befundstand einmal. Nicht geprüft: Regelverstöße (Ruhezeit u. a.) und der Vergleich mit dem
eingefrorenen Ist. Nachweis `pruefungen/varc-c4-hinweis.test.js`.

**C6, Prüfteil (Zweig `lokal/vc-netz-1213`, 13.12.):** W177-NEU läuft mit Schalter an; W216, W218 (mit W228) laufen als
Gegenprobe über `varc-c6-gegenprobe-*` unverändert gegen dieselben Basen. W216 ändert nur Kernfelder und prüft damit nur
den Rückfall. Benannte Ausnahme: „jedes Schreiben verliert“ auf dem Teilweg ist unter C 503 `TEILWEG_ABLAGE` statt 409
(1.3 Nr. 2). Durchsicht `zusammenfuehren`, Fachprüfung und Branchenmodule: ein Befund — Anheftungen außerhalb der Auswahl
wären als verwaist aufgehoben worden; jetzt Rückfall `anheftung`. Sonst kein Lesen von Monatsdaten außerhalb der Auswahl
gefunden, das eine Zellenänderung anders entscheidet. Mutanten VC1–VC14 in `werkzeug/wp48-mutanten.mjs` (VC15–VC18 mit C5, unten).

**C3 (Zweig `lokal/vc-c3-1213`, 13.12.):** Ohne Änderung am Produktcode: Die Grenzmonate (Plan- und Standort-Stichtag)
stehen seit C1 immer in der Auswahl, und `stempelSichern` sowie die Fristprüfungen (`loeschStichtag`, `standortStichtag`,
verworfene Kopien) rechnen auf Kern und Auswahl. Der Teilweg schickt nur gespeicherte Einträge und geänderte Zellen, deren
Monate stets in der Auswahl liegen; damit ist das Ergebnis gleich dem Vollweg. Die beiden `it.todo` (AP 4) in W177 sind
Tests: Auswahl = Umfeld der Zelle und Grenzmonate, sonst keine alten Monate; feste Uhr am 30.11., 01.12. und 02.12.2026
(Plan-Stichtag wandert von 2024-11 nach 2024-12, Standort von 2026-08 nach 2026-09) mit Löschen einer abgelaufenen
Ist-Zeit eines gestempelten Tags und Absage am Stichtag selbst, Antworten und Ablage gleich dem Vollweg. Mutante VC6
(Grenzmonat fehlt) macht beide rot; sichtbar ist sie nur im Scherbenzähler, weil der Teilweg den Grenzmonat inhaltlich
nicht verändert (2b hält das heutige Verhalten, Plan Entwurf §2).

**C5, Rest (Zweig `lokal/vc-c3-1213`, 13.12.):** Aufruf vom Teilweg und 503 `TEILWEG_ABLAGE` bei
`konflikt`/`unbestimmt`/`epoche` waren mit C2 gebaut und geprüft. Neu: Rückfall `veraltet` in `konfliktAntwort` (409 der
Stempel-Integrität bei veraltetem Stand trüge den gelesenen Stand; auf dem C-Weg nur Kern und Auswahl). Auf dem Teilweg
heute nicht erreichbar (`etag = jetzt.stand`), daher nur Textpin. Tests in `varc-c2-kette` für die Rückfälle `anonym`
(fällige Person im Betrieb), `struktur` (erzwungen; mit reinen Zellen nicht erreichbar, weil jede Kernänderung schon vor
dem Lesen zurückfällt) und `ausserhalb` (zusätzlich gelesene Scherbe außerhalb der Auswahl): Antworten und Ablage wie
Stufe 1, Segmentschreiber nicht gerufen. Mutanten VC15–VC18 werden rot (VC17: ohne Rückfall schriebe `bestandSchreiben` den
Teilbestand).

**W177 AP 6/AP 7 (Zweig `lokal/vc-ap67-1213`, 13.12.):** Die drei restlichen `it.todo` sind Tests. AP 6 (nach 1.3 Nr. 2
ohne eigenen Drei-Wege-Abgleich): Ein veralteter Stand mit anderer Zelle wird unter C geschrieben, dieselbe Zelle fällt
als `abgleich` auf Stufe 1 (409); gezählt in `rueckfaelle()`, nicht im Betriebsprotokoll (I9); Ablage gleich dem Vollweg,
der selbst jeden veralteten Stand abweist (die Referenz lädt vor der fremden Zelle neu). AP 7: Schalter `true` ohne
Teilspeicherung ist byte-gleich zum Server ohne Teilweg. Image-Wechsel: **abweichend vom Stand 05.12. (73cb0ceb,
5a1dca7b, nicht mehr in der Rückwegkette) ist der Bezug `f8adcaca`**, Rückweg der Auslieferung 4bf. Die CI checkt flach
aus, deshalb dort: dieselben Dateien mit demselben Inhalt wie nach Stufe 1, und ein frischer Prozess mit Schalter aus
liest sie streng und schreibt darauf (`pruefungen/hilfen/w177-vorstand-lesen.mjs`). Mit voller Historie läuft dasselbe
zusätzlich mit dem Servercode aus `f8adcaca` (sonst übersprungen). Bei einem neuen Rückweg-Image `VORSTAND` nachführen.

C1–C6 bleiben hinter dem Schalter (Vorgabe aus). Ausgeliefert wird C wie jede Änderung nur mit Freigabe des Images;
eingeschaltet wird erst nach Lastabnahme und gesonderter Freigabe (Betreiber 06.12., Freigaben).

## 5. Rückweg

- **Schalter aus** (jeder Wert außer genau `true`): Stufe 1, byte-gleich zu heute (W177 Rückweg: 4 Folgen × 5 Werte).
- **Image-Wechsel:** kein neues Datenformat, gleiche Scherben und Vermerke. Geprüft in W177 (Image-Wechsel, Bezug
  `f8adcaca`); vor der Aktivierung zusätzlich `datenvertraeglichkeit.mjs` hin und zurück gegen die dann laufenden Images.
- **Sicherung** vor und nach der Auslieferung; Schalter erst nach der Startprobe und nur für einzelne Betriebsgrößen.
- Fällt im Betrieb ein Fall auf, der nur auf C anders ist: Schalter aus (Neuerzeugung des Containers), Fall ins Orakel.

## 6. Testplan

1. **Prüfnetz W147/W177** dauerhaft in `pruefung:wp48-teilweg`; ab C6 läuft NEU mit Schalter an. Die `it.todo`
   (AP 4–7) sind zu Tests geworden; keine neue Abweichung ohne Eintrag mit Grund.
2. **Vergleichsorakel N-14 als Gegenprobe:** W216, W218 und W228 laufen zusätzlich mit `CENTRIC_TEILPUT_INKREMENTELL=true`
   gegen **dieselben** Basen. Eine Abweichung ist ein Befund, keine neue Basis (`N14-ORAKEL.md` §2). Dafür lassen die
   Tests den Schalter in einem zweiten Durchgang zu (sie entfernen heute alle `CENTRIC_`-Variablen).
3. **Ausgangsstand** `varc-ausgangsstand`: Kette eingeordnet (Textpin), Schreiber-Parität (Textpin), F36 auf beiden
   Schreibern (Verhalten), Lesemenge (Verhalten), Horizont bei Abwesenheiten (Verhalten). Teil 2–4 werden in C1/C5
   bewusst umgestellt.
4. **Mutanten** (`werkzeug/wp48-mutanten.mjs` erweitern): Nachbarmonat fehlt, Strukturhorizont fehlt, **Horizont nur
   bei `strukturAenderung`** (Abwesenheitsänderung ohne Horizont), leer gewordene Scherbe nicht übergeben, Startsaldo ohne Rückfall (Annahme ohne frühere Konto-Monate), Grenzmonat fehlt,
   Auswahl nur auf einer Seite (I4), Scherbe des anderen Betriebs in der Auswahl (I2), F36 bzw. Löschbuch auf dem C-Weg
   ausgelassen (I6), Rückfallbedingung ausgelassen. Jede Mutante muss mindestens einen Test rot machen.
5. **Grenzfälle mit fester Uhr:** Abwesenheit aufheben, wodurch in einem Monat ohne geänderte Zelle (heute + 60 Tage) eine
   Ruhezeitverletzung entsteht (heute abgewiesen, unter C ebenso); Einteilungen eines Monats vollständig löschen (Scherbe
   entfällt auf beiden Wegen); Monats- und Jahresgrenze, Tag vor/an/nach dem Fristwechsel, Zeitumstellung, Nachtdienst
   über den Monatswechsel, 5000 Zellen, zwei Betriebe im selben Raum.
6. **Parallelität:** Teil-PUT neben Stempeln (segmentweise an und aus), Abschluss, Voll-PUT und zweitem Teil-PUT; beide
   gespeichert oder sauber abgewiesen, nichts still verloren.
7. **Ausführung:** gezielte Tests mit `--maxWorkers=2`; Volllauf nur durch den Koordinator vor der Integration;
   Browser- und Lastläufe nur über `werkzeug/isoliert.sh` (Loopback, kein externes Netz, Prozessbereinigung).

## 7. Messplan

| Messung | Wann | Stand | Was |
|---|---|---|---|
| **M0** lokal | vor C1 | `acc45` heute, Schalter aus | `wp48-lastlauf.mjs --aus <Ordner>`: Matrix 60/150/400 × 12/24/36, je Zelle dreimal, Nr. 6/7, B mit Oberflächenrate und Dauerlast getrennt |
| **M1** produktionsnah | vor Aktivierung, nach Entscheidung VARC-1 | Image mit C, Schalter aus | wie M0 unter Produktionsbedingungen (Node 22, Containergrenzen) |
| **M2** | nach C6 | dasselbe Image, Schalter an | wie M1, vergleichbare Bedingungen; dazu Nr. 4 (50 parallele Stempel) |

- **Kennzahlen:** Teil-PUT Median und p95, Sperr-Haltezeit (Nr. 4), längste Blockade der Ereignisschleife (Nr. 5),
  B Median und max (anderer Betrieb), **gelesene Scherben je Teil-PUT** (neu, wie Teil 4 des Ausgangsstands), Anteil
  der Rückfälle auf Stufe 1 nach Grund, RSS, Fehlerstatus (429/503), Plattengröße (Nr. 7), Gleichwertigkeit (Nr. 6).
- **Ziele (4.4, unverändert):** bei 400 × 36 Teil-PUT p95 < 1 s, Haltezeit < 1 s, Blockade < 200 ms; bei Strukturänderung
  wird p95 getrennt ausgewiesen (Erwartung 0,9–1,5 s).
- **Bedingungen:** ruhiger Rechner (kein paralleler Vitest), Node-Version und Last notiert, synthetische Daten aus dem
  Generator, Ergebnis in `wp48-nachweis.md`. Lokale Werte sind kein Produktionsnachweis.

## 8. Betreiberentscheidungen

**Entschieden, nicht erneut vorlegen:** F22 (05.12.): Frage 1 = **1b** (nur Geändertes prüfen, nächtliche Hinweisliste),
Frage 2 = **2b** (Grenzmonat mitnehmen), C separat nach E-8 mit eigenem Schalter. F36 (Plandaten kommen nicht zurück).
F25 (keine pauschale Freigabe großer Betriebe auf Grundlage lokaler Tests). N-14 und WP-48.9 vor C (06.12.).
Die Aktivierung von C nach Lastabnahme steht bereits in der Liste der Freigaben vom 06.12.

**Selbst entschieden (innerhalb der Genehmigungen):** Rückfallregeln (Abschnitt 2), Obergrenze der Auswahl, Löschweg
bleibt Stufe 1, Konflikt im Segmentschreiber = 503, Hinweislauf zu 1b nur als Meldung an die Leitung des eigenen
Betriebs (keine Sperre, keine Mitteilung an Beschäftigte).

**Offen:**

**VARC-1 Ort der produktionsnahen Messung (M1/M2)** – Status: offen.
- Sachverhalt: WP-48.9 verlangt eine produktionsnahe Messung vor und nach C. Auf dem Lenovo gibt es für den
  Entwicklungsbenutzer kein Docker; Node 22 ist dort verfügbar, die Containergrenzen der Produktion nicht.
- Warum der Betreiber: Option A belastet den Produktionsrechner.
- Optionen: **A** eigener Messcontainer auf dem VPS mit synthetischen Daten, eigenem Datenverzeichnis und Abbruch bei
  Last, in einem ruhigen Zeitfenster; Vorteil: echte Hardware und Grenzen; Nachteil: kurzzeitig Last neben der
  Produktion. **B** nur lokal mit Node 22 ohne Container; keine Kosten, kein Produktionsrisiko, aber kein
  Produktionsnachweis. **C** gleichartiger Miet-VPS für einen Tag; sauber getrennt, aber Kosten außerhalb des Budgets.
- Empfehlung: **B** für M0 und die Entwicklung sofort, **A** einmalig für M1 und M2 mit Sicherung vorher, festem
  Zeitfenster und Abbruchkriterium (Antwortzeit der Produktion).
- Ohne Antwort läuft weiter: C0–C6 mit lokalen Messungen. Aktivierung bleibt ohne M1/M2 ausgeschlossen.
- Dringlichkeit: mittel, vor C7. Antwortform: „VARC-1 A“, „VARC-1 B“ oder „VARC-1 C“.

**VARC-2 Ablesen der echten Raumgröße** (aus `LASTGRENZEN-UEBERSICHT.md` Nr. 5) – Status: offen.
- Sachverhalt: Welche Betriebsgröße live vorkommt, ist unbekannt; `/gesund` meldet nur Räume ab 4,5 MB und den
  Höchstwert in Prozent (keine Personendaten). Ohne diese Zahl lässt sich nicht sagen, ab wann C nötig ist.
- Warum der Betreiber: lesender Zugriff auf die Produktion.
- Optionen: **A** der Koordinator liest `bestandgroesse` aus `/gesund` bei der nächsten ohnehin anstehenden
  Auslieferung mit und trägt nur Größenklassen ein; **B** nicht ablesen, C nach Lastabnahme für alle Größen vorlegen.
- Empfehlung: **A** (keine Personendaten, kein Zusatzaufwand).
- Dringlichkeit: niedrig, vor C7. Antwortform: „VARC-2 A“ oder „VARC-2 B“.

**Abhängigkeit, keine neue Entscheidung:** 2b bleibt nötig, solange `CENTRIC_DATENSCHUTZLAUF` nicht auf „an“ steht.
Das hängt an der Freigabe produktiver Löschwirkung (N-07), nicht an C.

## 9. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| Eine neue Prüfung der Kette wird in C vergessen | Kettenpin in `varc-ausgangsstand` (rot, bis eingeordnet); erfasst nur direkte Aufrufe, transitive über die Klasse der Hülle und den Abgleich in C2 |
| Auswahl zu klein (Umfeld, Horizont, Grenzmonat) | Grenzfälle, Mutanten, Obergrenze mit Rückfall |
| Segmentschreiber ohne Plan-Invarianten | C5 mit Parität; Teil 2/3 des Ausgangsstands |
| Konflikte mit laufender Arbeit in `daten.mjs`/`bestand.mjs` | vor jedem Push `acc45/steuerung-archiv` hereinholen; C5 als kleiner, eigener Schritt |
| Schätzung zu optimistisch | M0 vor C1, M1/M2 produktionsnah (VARC-1) |
| Stempeln, Korrektur, Krankmeldung lesen weiter den ganzen Bestand | nicht Teil von C; Stempeln segmentweise existiert (N-02, aus bis Lastabnahme) |

## Anhang A: Klassifikation der Schreibkette (`daten.mjs:2154–2998`)

Gepinnt durch `pruefungen/varc-ausgangsstand.test.js` (`KETTE`). Eine neue oder entfallene Funktion ist dort rot, bis sie
hier und im Test eingeordnet ist. **Grenze des Pins:** erfasst werden nur Funktionen, die im Sperrblock direkt aufgerufen
werden (aus `../lib/` importiert oder in `daten.mjs` definiert, auch Hüllen wie `gestaltVorab`). Was diese Funktionen
selbst aufrufen, wird nicht verfolgt; dafür steht die Klasse der aufrufenden Funktion, und C2 prüft die Hüllen einzeln.

- **R, Rahmen** (kein Datenumfang): `absageText`, `betriebstag`, `darf`, `eintragFestFehler`, `heuteBerlin`,
  `inHaeppchen`, `istAnlage` (PROD-10: reines Prädikat für Anlagenbindung auf einem Betriebsmittel-Eintrag), `loeschwegKontrolliertAn`, `nachgeben`, `personalnummerText`, `planNachtragAn`, `protokoll`,
  `schichtmodellWirkungWirksam`, `schreibumfang`, `letzteSpeicherung` (Antworttext), `sperreAntwort`, `tarifbindungDarfAendern` (E7.1: reines Rollen-/Sitzungsprädikat), `unterRaumsperre`, `vollsichtSchichtmodelle`,
  `vorgangAusKopf`, `zuVielAntwort`, `tarifAntwortAus` (M22 W4+W5: HTTP-Antwort aus Tarifprüfung); seit C2 `c2Rueckfall` (Kernänderung → Stufe 1), `protokollDirekt` und `cFreigeben`
  (Protokollzeilen des Versuchs auf der Auswahl warten bis zum Schreiben bzw. zur Antwort).
- **A, Ablage** (in C ersetzt oder auf die Auswahl beschränkt): `anfrageMerken`, `anfragePruefen`,
  `bestandLesenStreng` (→ `bestandLesenAuswahlStreng`), `bestandSchreiben` (→ `teileSchreiben` mit Parität),
  `erstleitungRegimeVermerken`, `platzhalterPersonen`, `pruefePersonalzuwachs` (OP-09 BE-27: liest `preisverwaltung:wachstumsschutz:<raum>:<mandantId>` im Store und führt es nach dem Speichern nach, kein Scherbenzugriff), `sicherungAnlegen` (nur Stufe 1), `unveraenderteScherben`
  (auf die Auswahl beschränkt), `istNachfolger`, `schreibvorgangMerken` (Vermerk im Arbeitsspeicher, `put-vermerk.mjs`);
  seit C2 `teilwegAuswahl`, `bestandLesenAuswahlStreng`, `teilwegTeile` und `teileSchreiben` (mit Parität); `pilotNummernGlobalPruefen` (Helfer in `daten.mjs`, Klasse `A`, kapselt `bestandKernLesenStreng` + `pilotNummernDoppeltGlobal` auf fremden Raumkernen `kern:*` ausschließlich auf Betreiber-Vollweg bei geänderter Pilotnummer, nie auf Teil-PUT); `zustellpruefungImStoreBelegt` (D-01/L1: liest `zustellung:<raum>:<mandantId>:*` im Store ausschließlich bei Aktivierung oder Änderung der Ausfallketten-Zustellprüfung, kein Scherbenzugriff).
- **K, nur Kern** (bleibt ganz): `archivAngleichen`, `archivFehler`, `archivGeaendert`, `aufgabenOhnePlatzhalter`,
  `austrittFehler`, `letzteLeitungFehler`, `austrittProtokollZeilen`, `bestandDienstartOrtFehler`, `bestandEinsatzortAmFehler` (ISSUE:12: prüft tages-/dienstbezogene Einsatzorte `einsatzortAm` auf dem Mandantenkern), `bestandFachkraftquoteFehler` (seit 17.12.2026: Mindestanteil Fachkräfte je Dienstart, 0 bis 100 %, `fachkraftquote.mjs`), `bestandKontoregelnFehler` (seit 17.12.2026: Kontogrenzen warn/hart, `kontogrenzen.mjs`), `bestandGrenzenFehler`,
  `bestandKleingruppeFehler`, `bestandRufmerkerFehler`, `bestandRuhezeitFehler`, `bestandStandorteFehler`,
  `bestandTarifbindungFehler`, `tarifbindungGeaendert` (E7.1: Änderungserkennung auf `einstellungen.tarifbindung`), `betriebslisteAendernPruefen`, `betriebsratKontenZeilen`, `dienstartenAngleichen`,
  `dienstartenFehler`, `eigenerMandant`, `einheitenBedarfAngleichen`, `einheitenBedarfFehler`,
  `einsatzbereicheAngleichen`, `einsatzortAmAngleichen` (ISSUE:12: bereinigt/gleicht `einsatzortAm` gegen Personen/Dienstarten/Einsatzorte an), `einwilligungsAenderungen`, `freigabeRuecknahmen`, `gleicheIdentitaet`, `eigenIdentitaeten`,
  `jugendschutzProtokollZeilen`, `kiSteuerungProtokollZeilen`, `kontobeginnProtokollZeilen`,
  `krankBenachrichtigungZeilen`, `krankProtokollZeilen`, `modellKuerzungFehlerBestand`, `modelleMitDienstartBetrieb`,
  `modulProtokollZeilen`, `neueBetriebsKennungen`, `personalnummerFristNeu`, `personalnummerKonflikt`,
  `personalnummerVerlaufVoll`, `paketKuendigungenFehler` (W26-CANCEL: prüft `preisgestaltung.paketKuendigungen` auf dem Mandantenkern), `rechnungenPruefen`, `schichtzuordnungProtokollZeilen`, `startsaldoEintragProtokollZeilen` (nur Protokollzeilen aus
  `personen[].startsaldo`, schreibt nichts in den Bestand), `startsaldoProtokollZeilen`,
  `uebertragProtokollZeilen`, `vertretungArtProtokollZeilen`, `kontobuchungProtokollZeilen`,
  `kiSteuerungNurEntfernt`, `listeNurEntfernt`, `tarifZugriffListePruefen` (M22 W4+W5: reine Kern-/Tarifprüfungen),
  `arrayFeldTarifModus`, `personenListenTarifModus`, `schichtmodellFassungenTarifModus`, `selbstplanungNurEntfernt` (W-B17 / 08.03: reine Kern-/Tarifzugriff-Diffprüfungen für T3/T4/T5/P6/P9).
- **M, Monatsdaten der Änderung** (Auswahl, I4): `abschlussWiderspruch`, `abweichungenTeilrollen`,
  `aenderungAusserhalbFenster`, `anonymeKennungen`, `beruehrteVersionenSchritte`, `direkteAenderungGesperrt`,
  `erfassungPauseFehlerSchritte`, `erfassungZweiterAbschnittFehlerSchritte`, `kalendertagFehlerSchritte`, `nachtraegeKuerzen`, `nachtragFormFehler`,
  `nachtragVermerken`, `nachtragsfeldSetzen`, `planNachtragPruefen`, `selbstErfassungWiderspruchSchritte`,
  `sichtBetrieb`, `antragTagFehltSchritte`, `veraltet`, `veraltetIn`, `stempelSichernSchritte`, `stempelWiderspruchSchritte`, `teileAnwenden`, `teileVersionenSchritte`, `teilVersion` (Hash über die rollengefilterte Sicht `einsatzbereiche` vor Bereinigung, `vorherVersion` in `teilBereinigt`),
  `bestandZuordnungenBereinigen` (nimmt die Tageszuordnung `einsatzbereiche` einer Person mit, deren Dienst im selben Schreiben entfällt; vergleicht nur die
  Schlüssel, deren `abweichungen` sich zwischen gespeichertem und neuem Stand unterscheiden — alt und neu mit derselben Auswahl).
- **U, Umfeld der Fachprüfung** (Auswahl enthält ± 7 Tage bzw. Strukturhorizont): `fachpruefungOffen`,
  `fachpruefungUebermittlungAsync`, `sammelAnzahlSetzen`, `schutzEntferntAnzahl`, `schutzKonfliktMitteilungen`,
  `strukturAenderung`, `strukturBremse`.
- **G, heute ganzer Bestand mit Wirkung** (Regel in C): `bestandFuerAntwort` und `personenAngleichen` (auf Kern und
  Auswahl; Sicht der Antwort nur berührte Segmente wie heute), `pruefeGestaltSchritte` (F22 1b, C4), `schrumpfung`
  (Auswahl, sonst Stufe 1), `speicherwegAnonym` (nicht leer: Stufe 1), `uebergabenAngleichen` (Kernliste),
  `zusammenfuehren` (Rechte auf Kern und Auswahl, I10), `konfliktAntwort` (die Antwort trägt den ganzen Bestand; auf der
  Auswahl daher Rückfall auf Stufe 1, nie ein Teilbestand in der Antwort).
- **L, nur Löschweg** (bleibt Stufe 1): `loeschfreigabePruefen`, `loeschlaufVorbereiten`, `nachweiseFaellig`, `ohneWirkung`, `pilotRichtlinieLesen`, `standortLoeschen`, `stichtage`.
- **Helfer aus `daten.mjs`** (direkt aufgerufen, Inhalt nicht verfolgt): `antwort` und `groesseMerken` (R; zählt Personen
  des Kerns), `sicherungenAusduennen` (A, nur Stufe 1), `gestaltVorab` (K; Betriebskennungen und Personenform des Rumpfs)
  und `altZu` (K), `pilotNrGeaendert` (K; vergleicht `preisgestaltung.pilotrabatt.nummer` zwischen Alt- und Neubestand auf dem Kern), `sichtbarIn` (M; Sicht der Rolle für die Stempel-Integrität, in C aus Kern und Auswahl),
  `entscheidetKorrekturen`, `entscheidetL`, `entscheidetSE`, `finde` und `sitzungEntscheidetAlt` (L).
