# Planer und Berichtigungen aus Branchenmodulen (Betreiberauftrag Nr. 15, W97)

Stand: `acc45/steuerung-archiv` @ 8a7f987c, nur Analyse. Frage: Führen Nachträge nach Art. 16 (`modulBerichtigungen`,
`CENTRIC_BERICHTIGUNG_NACHTRAG`), die der Planer nicht sieht, zu falschen oder irreführenden Vorschlägen?

## 1. Was ist berichtigbar, was liest die Rechnung?

- **Berichtigbar** sind nur Personenfelder mit Wertschema (`modul-berichtigung.mjs:122`). Wirksam sind das `postenPlan`,
  `bereichsPlan` und `funktionsPlan` (`branchenmodule.mjs:190–191, 211–212, 249–250`). Bei `wachbuch`, `bereitschaft` und
  `rotationen` steht das Schema auf `() => false` (`:196–197, 224–225, 256–257`).
- **Nicht berichtigbar** sind Qualifikationen, Nachweise, Fristen, Einschränkungen, Ruhezeiten und alle ArbZG-Werte. Das sind
  Kerndaten und keine Moduldaten.
- **Wann ein Nachtrag entsteht und wann er wirkt:** Angelegt werden kann er nur bei ausgeschaltetem Modul (`:311`). Er wirkt aber
  weiter, wenn das Modul **wieder eingeschaltet** wird, solange der Datensatz unverändert bleibt (`:115–119`, `:241–251`). Erst
  eine gewöhnliche Änderung überholt ihn.
- **Wer die Felder liest:**
  - `postenPlan` liest nur `postenBefunde` (`modul-posten.mjs:320, 436–481`).
  - `bereichsPlan` liest nur `bereichsplanBefunde` (`modul-bereichsplan.mjs:101, 135–156`).
  - Beide liefern nur bei **aktivem** Modul (`:437` bzw. `:136`) und laufen nur über `branchenBefunde` (`branchenbefunde.mjs:40–58`).
  - Der Weg dorthin ist `einteilungsBefunde` (`fachpruefung.mjs:739`) aus `hindernisBefunde` (`engine/einsatz.mjs:131`), also in
    jeder Kandidatenprüfung.
  - `funktionsPlan` liest keine Rechnung und steht nicht in `FADEN_FELDER`. Dieses Feld ist **ohne Wirkung**.
- **Stufe:** Branchenbefunde sind `hinweis` und `sperrt: false` (`branchenkatalog.mjs:62`). Nur ein geprüfter Regelwert des
  Betriebs hebt sie auf `achtung` (`branchenmodule.mjs:712–718`). Höher geht es nie.
- **Wann ein Befund den Planer stoppt:** Er wirkt erst ab Rang 2, also `achtung` (`engine/einsatz.mjs:31`).
  - Kandidatensuche: `planer.mjs:308`, `einsatz.mjs:395–396`.
  - Aufbau: `planer.mjs:200–201`.
  - Übernahme: `planer-uebernahme.mjs:361`.
- **Welchen Stand der Planer bekommt:**
  - Vorschlag und Verbessern rechnen auf dem **Rohstand**, „nie die Sicht“ (`planer-aktion.mjs:169–172, 407–416`;
    `planer-verbessern-aktion.mjs:224–231`).
  - Der Faden bekommt dessen Projektion (`planer-auftrag.mjs:120–123, 214, 335`), ohne `modulBerichtigungen`.
  - Die Übernahme prüft ebenfalls auf dem Rohstand.
- **Was schon berichtigt rechnet:** Oberfläche (Warndialog, Ersatzliste, Schnellbesetzung), Klärung und Ausfallvorschlag
  arbeiten auf der Sicht (`rechte.mjs:751–755`; `ausfallvorschlag.mjs:78`; `klaerung.mjs:152`).
- **Server-Nachrechnung beim Speichern:** Sie rechnet keine Branchenbefunde (`branchenbefunde.mjs:13–17`).

## 2. Kann ein berichtigter Wert einen anderen Vorschlag ergeben?

Ja, aber nur, wenn **alle** der folgenden Bedingungen zusammentreffen:

- (a) Der Schalter ist an.
- (b) Das Modul `posten` oder `bereichsplan` wurde nach dem Nachtrag wieder eingeschaltet.
- (c) Der Datensatz ist seitdem unverändert, der Nachtrag wirkt also.
- (d) Der Nachtrag betrifft einen Personentag im geplanten Monat.
- (e) Der Betrieb hat für `POSTEN-*` bzw. `BEREICH-BESETZUNG-01` einen geprüften Regelwert `achtung` gesetzt. Ohne (e) bleibt alles
  Hinweis, und der Vorschlag ist gleich.

Fälle:

- **Fälschlich nicht einsetzbar.** Roh steht die Person auf Posten A, der eine Qualifikation verlangt, die ihr fehlt
  (POSTEN-QUAL-01). Berichtigt steht sie auf Posten B ohne Anforderung. Der Planer schließt sie aus, die Ersatzliste der
  Oberfläche zeigt sie als möglich. Das gleiche Muster gilt für die Sollbesetzung eines Bereichs. Folge: ein schlechterer
  Vorschlag, aber kein unzulässiger.
- **Fälschlich einsetzbar.** Roh ergibt sich kein Befund, berichtigt eine Unterbesetzung oder eine fehlende Postenqualifikation
  auf `achtung`. Der Planer schlägt die Person vor, die Übernahme nimmt sie an (Rohstand). Danach zeigt die Prüfansicht der
  Oberfläche das „Achtung“. Es entsteht eine automatische Einteilung, die ein Mensch nur nach „dennoch“ setzen würde.
- **Regelverstoß übersehen:** Ein gesetzlicher Verstoß (`recht`) oder eine Sperre wird nicht übersehen. Branchenbefunde sperren
  nie und erreichen höchstens `achtung`. Ruhezeit, ArbZG, Qualifikationsnachweise und Einschränkungen hängen nicht an
  berichtigbaren Feldern.

## 3. Bewertung

- **Korrektheitslücke, eng begrenzt.** Planer und Übernahme rechnen mit dem Original, obwohl der berichtigte Wert der rechtlich
  maßgebliche ist. Es gibt keine serverseitige Prüfung mit Nachträgen, bevor der Vorschlag wirkt. Eine reine Anzeigeabweichung
  liegt deshalb nicht vor.
- **Schwere niedrig.** Betroffen ist nur die Stufe `achtung` von Branchenregeln, unter (a) bis (e). Es ist kein unzulässiger
  (sperrender oder gesetzlicher) Vorschlag möglich. Nach der Übernahme ist die Abweichung in der Prüfansicht sichtbar.
- **Ohne Wirkung:** `funktionsPlan` sowie `wachbuch`, `bereitschaft` und `rotationen` (nicht berichtigbar). Ebenso jeder Nachtrag
  zu einem ausgeschalteten Modul, solange es aus bleibt.

## 4. Vorschlag (nicht gebaut)

- **Am Rand statt im Faden:** In `vorschlagVorpruefen`, in der Vorprüfung von Verbessern und in `uebernahmePruefen`
  **zum Rechnen** `m = modulBerichtigungAn() ? berichtigungenWirken(roh) : roh` verwenden. `berichtigungenWirken` ist rein und
  wendet nur wirkende Nachträge an. Geschrieben wird weiter auf `roh`.
- **`FADEN_FELDER` bleibt unverändert.** `modulBerichtigungen` (mit Aktenzeichen, `von`, Grund, Prüfwert) geht nie an den Faden.
  Er bekommt nur die schon berichtigten Werte in `postenPlan` und `bereichsPlan`, also dieselben Felder in derselben Form.
  Keine pauschale Erweiterung.
- **Berechtigung:** Es entsteht keine neue Offenlegung. Planung und Leitung sehen diese Werte in ihrer Sicht ohnehin berichtigt
  (`rechte.mjs:751–755`). Planerweg und Rechteprüfung (`darfUebernehmen`) bleiben unverändert. Nur der eigene Betrieb (`eigener`).
- **Basis:** `vorschlagBasis` aus demselben berichtigten Stand bilden. Ein Nachtrag zwischen Vorschlag und Übernahme ergibt dann
  „veraltet“ statt einer stillen Übernahme.
- **Negativtests:**
  1. Ohne Schalter ist die Faden-Eingabe byte-gleich wie heute.
  2. Die Projektion enthält nie `modulBerichtigungen`, `aktenzeichen`, `grund` oder `originalPruef`. Die feste Liste in
     `intelligence-planer-projektion.test.js` bleibt grün.
  3. Ein überholter oder nicht prüfbarer Nachtrag wirkt nicht.
  4. Ein Nachtrag zu einem ausgeschalteten Modul ergibt einen identischen Vorschlag.
  5. Nach der Übernahme ist das rohe `postenPlan`/`bereichsPlan` byte-gleich (das Original bleibt Nachweis).
  6. Ein per PUT untergeschobener Nachtrag ist wirkungslos, auch im Planer.
  7. Ein Nachtrag nach dem Vorschlag führt zu „veraltet“.
  8. Nachträge eines fremden Betriebs wirken nie.
  9. Positiv, zum Nachweis rot vorher: Fälle 2a und 2b mit Regelwert `achtung`.
