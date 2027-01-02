# Entscheidungsvorlage: `CENTRIC_STEMPEL_SEGMENTWEISE` einschalten (W140)

Stand 05.12.2026, nur Doku. Grundlage: W136 a2 (Segmentweg, `server/lib/stempel-segmentweise.mjs`, Handler in
`server/funktionen/daten.mjs`), die Befunde aus W138 (Opus, Commit 92f3c757) und die Messung im W136-Nachtrag von
`wp48-nachweis.md`: mit Schalter an 100 % der Stempel 200 (vorher 6–18 %), Haltezeit ≈ 0,1 s je Stempel.
Der Schalter ist heute aus und bleibt aus, bis über diese Vorlage entschieden ist.

## (a) Eine Wiederholung mehr, wenn sich ein anderer Monat ändert (Protokolltest 11 statt 10)

**Ursache.** `teileSchreiben` vergleicht den Stand des ganzen Raums streng (`bestand.mjs`, `teileSchreibenGesperrt`:
Stand ungleich → `konflikt`). Der volle Weg macht bei veraltetem Stand einen Drei-Wege-Abgleich und scheitert nur,
wenn dieselben Teile berührt sind. Ändert jemand zwischen Lesen und Schreiben einen fremden Monat, zählt der
Segmentweg einen Versuch und schreibt die Zeile „wiederholt“. Der volle Weg schreibt in diesem Fall durch.

**Folgen.** Der Stempel liest und schreibt unter der Raumsperre, und `bestandSchreiben` und `teileSchreiben` nehmen
dieselbe Sperre. Im Prozess kann sich der Stand dazwischen also nicht ändern. Der Fall entsteht nur künstlich (im
Test eingeschleust) oder durch einen Schreiber außerhalb der Sperre. Ein solcher Schreiber ist im Code nicht bekannt.
- **Nutzer:** Eine Wiederholung kostet ≈ 0,1 s. Erst nach vier gescheiterten Versuchen kommt 409
  `STEMPEL_KONFLIKT` („bitte noch einmal stempeln“). Diesen Fall hätte der volle Weg zusammengeführt.
- **Betrieb und Last:** keine zusätzliche Last, weil die Sperre die Schreiber ohnehin reiht. Im Protokoll steht eine
  Zeile „wiederholt“ mehr, die der Betrieb als Gleichzeitigkeit liest, obwohl keine Gleichzeitigkeit vorlag.

**Varianten.**
- **Angleichen:** Ein `konflikt` auf dem Segmentweg führt einmal auf den vollen Weg zurück, wie die übrigen
  Zweifelsfälle (`rueckfall`). Dieser Rückfall zählt nicht als Versuch. Der volle Weg gleicht dann ab oder meldet den
  echten Konflikt, das Verhalten ist also gleich. Aufwand: eine Bedingung im Handler und der Protokolltest mit
  Schalter an, der unverändert 10 erwartet. Klein.
- **Als Soll festlegen:** Den Test auf 11 setzen und die Abweichung im Commit begründen. Aufwand: sehr klein. Aber der
  Protokolltest prüfte dann zwei Wahrheiten, und eine Zeile „wiederholt“ ohne echten Konflikt bliebe stehen.

**Empfehlung: angleichen.** Der Fall ist selten, deshalb kostet der Rückfall praktisch nichts, und kein bestehender
Test muss geändert werden. Umsetzung erst nach dem Opus-Review von W139, weil die Änderung in `daten.mjs` liegt.

## (b) Beschädigte Scherbe eines fremden Monats: 200 statt 503

**Ursache.** Der Segmentweg liest nur den Kern und die Monate des Stempelfensters (`bestandLesenAuswahlStreng`). Eine
beschädigte Scherbe außerhalb des Fensters liest er nie, deshalb wirft er auch kein `BESTAND_UNLESBAR`. W138 hat
geprüft, dass die Datei unverändert bleibt.

**Folgen.** Es gehen keine Daten verloren. Das 503 sollte verhindern, dass ein Bestand ohne die fehlende Scherbe
geschrieben wird. Der Segmentweg schreibt nur berührte Scherben und den Kern, diese Gefahr besteht dort also nicht.
- **Nutzer:** Stempeln geht weiter. Das ist besser als heute: Mit Schalter aus legt eine einzige kaputte
  Oktober-Scherbe jedes Stempeln des Raums mit 503 lahm.
- **Betrieb:** Ein Schaden wird später bemerkt. Heute ist jeder Stempel ein Melder (siehe unten). Mit Schalter an
  melden nur noch andere schreibende Wege wie Plan speichern oder Abschluss. In einem Raum, in dem tagelang nur
  gestempelt wird, bleibt ein Plattenschaden unbemerkt, und die nächste Sicherung nimmt die kaputte Datei mit.
  Unter Last ändert sich daran nichts.

**Wird eine beschädigte Scherbe heute sichtbar?** Nur über ein strenges Lesen.
- **`/gesund`:** Der Zähler `unlesbar` (`bestand.mjs` `unlesbar()` → `ereignis`, Fenster 15 Minuten) stellt `fehler`
  auf Warnung. Er zählt nur beim strengen Lesen. Das milde Lesen (`bestandLesen`, Anzeige und GET) übergeht die Lücke
  ohne Zählung. Eine eigene Prüfung, ob alle Scherben lesbar sind, gibt es nicht.
- **`/lage`:** Die Zahl `fehler` steigt nur, wenn ein 503 `BESTAND_UNLESBAR` ins Protokoll geschrieben wird.
- **Selbststart:** nein. `/lage` listet dort nur die Selbstanmeldungen, Daten werden nicht geprüft.
- **Datenrettung:** nein. `/einrichten` (`datenrettung`) gibt nur eine Wiederherstellung frei. Finden würde die
  beschädigte Scherbe nur `werkzeug/ablage-pruefen.mjs` (BETRIEB-SICHERUNG §4a), und das läuft nur von Hand.

**Kleinster ehrlicher Hinweis.** Das milde Lesen zählt eine übergangene Scherbe ebenfalls als `ereignis("unlesbar")`,
ohne Raumnamen wie bisher. Die Antwort an den Nutzer bleibt gleich. Dann warnt `/gesund` beim nächsten
ungecachten Öffnen des Raums, auch wenn nur gestempelt wird. Dazu kommt in INCIDENT-RUNBOOK §8 ein Satz: „Mit
`CENTRIC_STEMPEL_SEGMENTWEISE` stempelt der Raum weiter. Erkennen über Zähler `unlesbar`, nicht über 503.“
Aufwand: eine Zeile in `bestand.mjs`, ein Test und ein Satz Doku. Die Zeile kommt erst nach dem Opus-Review von W139.

**Varianten.**
- **Angleichen:** Der Segmentweg prüft auch alle fremden Scherben. Das hebt den Gewinn auf, denn das Lesen aller
  Scherben war genau die Last, die der Segmentweg vermeidet. Aufwand mittel.
- **Als Soll festlegen:** 200 ist richtig, weil nichts verloren geht und nichts Falsches geschrieben wird. Dazu kommt
  der Hinweis oben.

**Empfehlung: als Soll festlegen, mit dem Hinweis.** Den Test `lesefehler` für den Schalter an mit begründetem Soll
200 ergänzen. Dabei auch prüfen, dass die Datei unverändert bleibt und dass `unlesbar` steigt, sobald der Raum
geöffnet wird.

## Voraussetzungen für das Einschalten

1. **Vorarbeiten erledigt:** Das Opus-Review von W139 ist abgeschlossen. (a) ist angeglichen, und `stempeln.test.js`
   läuft mit Schalter an unverändert grün. (b) hat Soll-Test, Hinweis und Runbook-Satz. Der Volllauf durch den
   Koordinator ist grün, einschließlich `w136-*` und `w138-*`.
2. **Messung:** `--stempel` bei 400×36, Schalter an gegen aus, im gebauten Bild und mit höchstens 2 Workern. Kennzahlen:
   Anteil 200, p95 der Antwortzeit, Haltezeit, Zeilen „wiederholt“ und Zähler `unlesbar`. Zielwerte wie W136: 100 %
   200 und Haltezeit ≈ 0,1 s.
3. **Sicherung:** frische Sicherung außer Haus vor der Änderung, Wiederherstellungsprobe nicht älter als ein Monat.
4. **Live-Probe** (Betreiber): `CENTRIC_STEMPEL_SEGMENTWEISE=true` in die `.env` eintragen und den Container neu
   erzeugen. Dann in einem synthetischen Testraum ein- und ausstempeln. Erwartet: 200, korrekte Protokollzeilen,
   `/gesund` ohne Warnung, und der Plan zeigt den Stempel. Danach 24 h `/gesund`, `/lage` und den Zähler `429-last`
   beobachten.
5. **Rückweg:** Den Schalter auf einen anderen Wert als `true` setzen oder die Zeile entfernen, dann den Container neu
   erzeugen. Daten müssen nicht zurückgespielt werden, denn der Segmentweg schreibt dieselben Dateien (Kern und
   Scherben, derselbe Standzähler), und der volle Weg liest sie unverändert. Den Rückweg auslösen bei: Anteil 200 unter
   dem Wert mit Schalter aus, Warnung `unlesbar`, oder einem Stempel, der im Plan fehlt.
6. **Register:** Klasse in `RELEASE-SCHALTER.json` und die Zeile im BETRIEBSHANDBUCH erst mit der Entscheidung
   umstellen, nicht vorher.
