# Schema der JSON-Vollausgabe (Exportformat, Ist-Stand)

Stand: 2026-12-23 (Basis `3f35716a0`, technische Folgeaufgabe `T-09` / Rechtsabgleich `L-11`).
Diese Seite beschreibt ausschließlich das **technische Exportformat** aus dem Quelltext ([sicherungen.mjs](../../server/lib/sicherungen.mjs), [sicht.mjs](../../server/lib/sicht.mjs), [daten.mjs](../../server/funktionen/daten.mjs), [fachlogik.js](../../src/lib/fachlogik.js)).
Vorläufer-Entwurf: [EXPORT-FORMAT.md](../legal/EXPORT-FORMAT.md) (Stand 2026-11-07). Rechtlicher Entwurfsrahmen: [data-act-wechsel-export.md](../../rechtliches/data-act-wechsel-export.md).

> **Hinweis (offene Rechts- und Vertragsfragen):** Dies ist keine Rechtsauskunft. Ob und in welchem Umfang der EU Data Act (Verordnung (EU) 2023/2854, Kapitel VI) auf CENTRIC anwendbar ist, sowie vertragliche Wechselfristen, Entgeltfragen, Abrufzeiträume nach Vertragsende und Löschprozesse sind **offen** (`O-15` / `E-30`). Dieses Dokument behauptet keine gesetzlichen oder vertraglichen Fristen und keine Entgeltregeln.
>
> **Kein Wiederherstellungsformat:** Die JSON-Vollausgabe ist ausdrücklich ein **Datenexport**, kein Format zur Rückspielung in CENTRIC. Die Wiederherstellung erfolgt ausschließlich über serverseitige Sicherungen (`server/lib/sicherungen.mjs`) bzw. `werkzeug/ablage-sicherung.mjs`.

## 1. Endpunkt und Zugriff (`GET /api/vollausgabe`)

Quelle: `server/funktionen/daten.mjs` (Zeilen 7952–7995) und `server/lib/sicherungen.mjs` (`vollausgabeBetrieb`, `exportBetrieb`).

- **Organisationsleitung (`rolle: "leitung"`, nicht Demo):** benötigt eine frische Anmeldung (jünger als 20 Minuten, `frisch(s)`). Erhält den Exportkatalog `leitung`.
- **Sicherungsschlüssel (`nurSicherung: true`, nicht Demo):** darf ausschließlich `GET /api/vollausgabe` aufrufen (rein lesend).
  - Schlüssel mit `umfang: "betrieb"` → Exportkatalog `leitung` (mit `an: false`, ohne `EXPORT_ENTWURFSMODELL`).
  - Älterer Schlüssel ohne Umfangsangabe bzw. Schlüssel mit Personaldaten-Umfang → Exportkatalog `sicherung`. Zusätzlich wird das Recht `export.data` der Rolle des Schlüssels geprüft (`403`, wenn es fehlt). Ein älterer Schlüssel ohne `mandantId` gilt nur in Räumen mit genau einem Betrieb (`403` sonst).
- **Alle übrigen Rollen, Betreiber und Demo-Sitzungen:** `403`.
- **Drosselung und Protokoll:** Mengenbremse `vollausgabe` und Protokolleintrag (`vollausgabe`).
- **Antwort-Header:** `content-disposition: attachment; filename="centric-<raum>-<zeitstempel>.json"`.

## 2. Versioniertes Hüllschema (`fassung: 2`, `umfang: "betrieb"`)

Intern liefert `vollausgabeBetrieb(bestand, sitzung)` entweder `{ betrieb, modus }` mit `modus: "leitung" | "sicherung"` oder `{ verweigert, status }`. In der HTTP-Antwort von `GET /api/vollausgabe` wird `modus` im Feld `inhalt` ausgegeben:

| Feld | Typ / Wert | Bedingung | Bedeutung |
|---|---|---|---|
| `centric` | `"vollausgabe"` | immer | Dateikennung |
| `fassung` | `2` | immer | Formatversion (Ganzzahl) |
| `umfang` | `"betrieb"` | immer | Exportumfang: genau ein Betrieb, nie der ganze Raum |
| `inhalt` | `"leitung"` \| `"sicherung"` | immer | Exportkatalog (entspricht internem `modus` aus `vollausgabeBetrieb`) |
| `personaldaten` | `boolean` | immer | `true` genau bei `inhalt === "sicherung"`, sonst `false` |
| `zweck` | `string` \| `null` | nur bei `nurSicherung` | hinterlegter Zweck des Sicherungsschlüssels |
| `erzeugt` | `string` (ISO-8601, UTC) | immer | Erzeugungszeitpunkt |
| `raum` | `string` | immer | Raumkennung (`s.bestand`) |
| `mandantId` | `string` | immer | Kennung des ausgegebenen Betriebs |
| `stand` | `number` | immer | Speicherstand (Konfliktzähler) |
| `bestand` | `{ version, stand, mandanten: [ <Betrieb> ] }` | immer | Bestands-Hülle mit genau einem gefilterten Betriebsobjekt |
| `einsatzNachweise` | `Array` | nur wenn nicht leer | Einsatz-Nachweise neben dem Bestand (`nachweiseLesenStreng`) |
| `planhistorie` | `Array` | nur wenn nicht leer | gefilterte Planhistorie (`planhistorieSicht`) |

## 3. Betriebsfelder (`VOLL_BETRIEB`)

`EXPORT_BETRIEB` entspricht exakt dem Positivkatalog `VOLL_BETRIEB` aus `server/lib/sicht.mjs` (`Object.keys(BETRIEB)` ohne `VOLL_BETRIEB_WEG`). Nicht enthaltene oder unbekannte Felder werden nicht ausgegeben.

### Stammdaten, Organisation und Regelwerk

`id`, `name`, `branche`, `bundesland`, `einheitLabel`, `einheiten`, `dienstarten`, `zyklus`, `anker`, `zyklusLaenge`, `gruppen`, `versatzTageVon`, `zuschlaege`, `rollennamen`, `einstellungen`, `matrix`, `briefing`, `aufgaben`, `qualifikationen`, `genehmigungsstufen`, `tarifwerk`, `version`, `stand`, `pakete`, `status`, `stichtag`, `laeuftAb`

### Planung, Orte und Belegung

`abweichungen`, `planstaende`, `freigaben`, `unterschreitungen`, `belegung`, `therapie`, `aushang`, `standorte`, `einsatzorte`, `einsatzortAm`, `einsatzorteGeaendertAm`, `einsatzorteGeaendertVon`

### Personen, Abwesenheiten, Anträge und Kommunikation

`personen` (gefiltert nach `EXPORT_PERSON`, siehe Abschnitt 4), `abwesenheiten`, `krankmeldungen`, `anfragen`, `wuensche`, `einspruenge`, `ausschreibungen`, `urlaubsrunde`, `selbstplanung`, `nachrichten`, `notrufe`

### Zeiterfassung, Abschluss, Urlaubskonten und Kompetenzen

`erfassung`, `einstempeln`, `monatsabschluss`, `urlaubskonten`, `istEingefroren`, `fahrzeiten`, `checks`, `ansichten`, `kompetenzen`, `einarbeitung`

### Branchenmodul-Sammlungen (20 Felder)

`objekte`, `postenPlan`, `bereichsPlan`, `wachbuch`, `bereitschaftStufen`, `bereitschaft`, `funktionsbereiche`, `funktionsPlan`, `rotationen`, `pflegeNiveaus`, `betriebsmittel`, `sondereinsaetze`, `touren`, `tourenPlan`, `lagerbereiche`, `wellenPlan`, `reviere`, `revierPlan`, `wechselgruppen`, `wechselPlan`

### Weitere Planungs-, Vorgaben- und Modellfelder

`einsatzbereiche`, `vorgaben`, `angeheftet`, `schichtmodelle`, `schichtmodellFassungen`

### Protokolle, Berichte, Abrechnung und Aufbewahrung

`aenderungen`, `bestaetigungen`, `dienstbuch`, `uebergaben`, `protokoll`, `notizen`, `tagesnotizen`, `adressAenderungen`, `lohnarten`, `aufbewahrung`, `zuschlagsbasis`, `zuschlaegeVerlauf`

### Altnamen aus früheren Fassungen

`aushaenge`, `checklisten`, `listeneintraege`

### Bedingte Zusatzfelder (`EXPORT_ENTWURFSMODELL`)

Nur im Modus `leitung`, nur bei aktiviertem Entwurfsmodell (`an === true`) und nur bei entsprechend markiertem Betrieb (`betriebMarkiert(m)`). Im Modus `sicherung` sowie bei Sicherungsschlüsseln mit `umfang: "betrieb"` (`an: false`) werden diese Felder nicht ausgegeben:

`veroeffentlichung`, `entwuerfe`, `entwurfAbweichungen`

## 4. Personenfelder (`EXPORT_PERSON`)

Die Einträge von `bestand.mandanten[0].personen` werden über eine Positivliste je Modus gefiltert — für alle Personen gleich, einschließlich der eigenen Person.

### Umfang `leitung` (`EXPORT_PERSON.leitung`)

Entspricht `VOLL_PERSON` ohne `EXPORT_GEHEIMNISSE` (identisch mit der Lesesicht der Leitung auf fremde Personen, ohne Zustellgeheimnisse):

- **Planungs- und Stammdaten (Kern):** `id`, `vorname`, `nachname`, `funktion`, `rolle`, `zugehoerigkeit`, `eintritt`, `austritt`, `unterbrechungen`, `status`, `imSchichtdienst`, `schichtdienstAb`, `springer`, `teilzeit`, `wochenstunden`, `qualifikationen`, `anonym`
- **Einsatz, Nachweise, Konten und Kontakt:** `bereich`, `qualNachweise`, `kompetenzNachweise`, `einschraenkungen`, `verfuegbarkeit`, `wunschfrei`, `stundenuebertrag`, `startsaldo`, `kontobuchungen`, `urlaubsanspruch`, `urlaubsanspruchJahr`, `urlaubsuebertrag`, `urlaubFrueher`, `arbeitszeitverteilung`, `email`, `telefon`, `mobil`, `anschrift`, `beschaeftigungsmodell`, `stundenGrenzeMonat`, `mutterschutzEinwilligungen`, `bereitschaftOptOut`
- **Weitere Leitungs- und Planungsfelder:** `mutterschutz`, `schwerbehindert`, `notiz`, `notizen`, `nachtvorsorge`, `rolleSeit`, `rolleVerlauf`, `urlaubshinweis`, `geburtstag`, `geburtsdatum`, `personalnummer`, `frueherePersonalnummern`, `zuschlaege`, `einarbeitung`, `nachweise`, `neuerZugang`, `anonymSeit`, `schutz`, `sichtbereich`, `s34aRuht`, `schichtmodellZuordnungen`

### Umfang `sicherung` (`EXPORT_PERSON.sicherung`)

Enthält **alle Felder aus `EXPORT_PERSON.leitung`** zuzüglich folgender Differenzfelder (`PERSONENFELDER` ohne `EXPORT_GEHEIMNISSE` zuzüglich `NUR_LEITUNG_FELDER`):

- **Personaldaten (Bank, Steuer, Sozialversicherung, Lohn, Notfall, frühere Anmeldeadresse):** `iban`, `steuerId`, `sozialversicherung`, `lohn`, `gehalt`, `notfallkontakt`, `notfall`, `emailVorher`, `emailGeaendert`
- **Nur-Leitung-Urlaubsfelder (`NUR_LEITUNG_FELDER`, nicht in `PERSONENFELDER`):** `zusatzurlaubSbv`, `urlaubVorarbeitgeber`
- **Persönliche Anzeige- und Benachrichtigungseinstellungen (`EIGENE_EINSTELLUNGEN`):** `kontrastmodus`, `feldmodus`, `thema`, `glasIntensitaet`, `dichte`, `tour`, `einfuehrung`, `handbuch`, `startansicht`, `wenigerBewegung`, `weckzeit`, `benachrichtigung`

## 5. Ausdrücklich ausgeschlossene Felder

### Technische Geheimnisse (`EXPORT_GEHEIMNISSE`)

Nie enthalten — weder in `leitung` noch in `sicherung`, auch nicht für die eigene Person:

`kalenderGeheim`, `kalenderVerweis`, `kalenderStand`, `pushSchluessel`, `zustellung`

### Ausgeschlossene Betreiberinterna und Nicht-Bestandsfelder (`VOLL_BETRIEB_WEG`)

Nie in `EXPORT_BETRIEB` / der Vollausgabe enthalten:

- **Vertrags-, Preis- und Betreiberangaben:** `tarif`, `preisgestaltung`, `preisversion`, `preisversionZustimmungen`, `istNeukunde`, `rabattGrund`, `seit`, `bis`, `testTage`, `selbstAngelegt`, `kontakt`, `kontaktName`, `anschrift`, `ustId`, `notiz`, `raum`
- **Kein Bestandsfeld:** `session`
- **Nur in separater Leitungs-Lesesicht (`betriebSichtVoll`):** `lohnfreigabeVerlauf`

### Sonstige nicht exportierte Daten

Ebenfalls nie Teil der Vollausgabe sind: Daten anderer Betriebe desselben Raums, Betreiber-Stammdaten (`betreiber`), `tarife`, `rechnungen`, Konten/Passwort-Hashes, Zugangscodes, aktive Sitzungen, serverseitige Protokoll- und Zustellspuren sowie unbekannte Felder außerhalb der Positivlisten.

## 6. CSV-Export in der Oberfläche (`vollExport`, beschreibend)

Die Datenmitnahme im Browser (`src/lib/fachlogik.js`, `vollExport` und `tabelleCSV`) erzeugt CSV-Tabellen aus dem jeweils in der Sitzung sichtbaren Betriebsobjekt. Format: UTF-8 mit BOM (`\uFEFF`), Trennzeichen `;`, Zeilenende `\r\n`, Schutz vor Formel-Injection für Textwerte (`csvText`; Zahlen unverändert über `csvFeld`).

| Tabelle | Spalten (Reihenfolge aus `vollExport`) | Hinweis |
|---|---|---|
| `personen` | `id`, `personalnummer`, `nachname`, `vorname`, `funktion`, `email`, `eintritt`, `austritt`, `wochenstunden`, `urlaubsanspruch`, `einheit`, `rolle`, `springer`, `qualifikationen` | `qualifikationen` als kommagetrennte Namen |
| `dienstplan` | `personId`, `nachname`, `vorname`, `datum`, `dienst`, `kurz`, `start`, `ende`, optional `zweiterStart`/`zweiterEnde`, `stunden`, `abwesenheit`, `quelle` | gerechneter Plan des aktuellen Kalenderjahrs (`01-01` bis `12-31`); zweite Abschnittsspalten nur bei Bedarf |
| `abwesenheiten` | `personId`, `nachname`, `vorname`, `art`, `von`, `bis`, `tage`, `notiz` | `tage` inkl. Start- und Endtag |
| `erfassung` | `personId`, `nachname`, `datum`, `start`, `ende`, optional `zweiterStart`/`zweiterEnde`, `stunden`, `notiz`, `status` | zweite Abschnittsspalten nur bei geteiltem Dienst |
| `anfragen` | `id`, `personId`, `nachname`, `typ`, `art`, `von`, `bis`, `status`, `erstellt`, `entschieden`, `durch`, `antwort` | Antragshistorie |
| `qualifikationen` | `personId`, `nachname`, `vorname`, `qualifikation`, `gueltigBis`, `stand` | eine Zeile je Personen-Qualifikation |
| `protokoll` | `zeit`, `wer`, `was` | bei übersprungenen Nicht-Objekt-Einträgen wird am Ende eine Zeile mit `wer: "Export-Hinweis"` angehängt |

Der CSV-Export ist eine Teilausgabe und bildet weder die 12 Branchenmodul-Sammlungen noch die Personaldaten (`iban`, `steuerId`, `lohn`, `gehalt`, etc.) aus `EXPORT_PERSON.sicherung` ab.

## 7. Automatischer Schema-Drift-Wächter und offene Grenzen

- **Drift-Prüfung:** `pruefungen/vollausgabe.test.js` liest diese Datei ein und prüft automatisch, dass jedes Feld aus `VOLL_BETRIEB` (inklusive der 12 Branchenmodul-Sammlungen), `EXPORT_ENTWURFSMODELL`, `EXPORT_PERSON.leitung`, `EXPORT_PERSON.sicherung` (über `leitung` plus Differenz), `EXPORT_GEHEIMNISSE` und `VOLL_BETRIEB_WEG` im jeweiligen Abschnitt namentlich in Backticks aufgeführt ist.
- **Bekannte technische Grenzen:** kein maschinenlesbares JSON-Schema (z. B. Typen/Pflichtfelder je Unterobjekt), kein Importwerkzeug für Drittanbieter, Einzelantwort ohne Streaming/Paginierung.
- **Offene rechtliche/vertragliche Klärungen (`O-15` / `E-30`):** Data-Act-Einordnung, Wechselfristen, Entgeltregeln, Abrufzeit und Löschprozess nach Vertragsende sowie ein Notweg ohne aktives Leitungs- oder Schlüsselkonto.
