# N-14: Vergleichsorakel des heutigen Speicherwegs (W216, 06.12.2026)

Grundlage: N-14 in `ENTSCHEIDUNG-BETREIBER-2026-12-06.md`, Stand F33 (`F33-NEUE-BASIS.md`, Grenze: Schichtverantwortung, Planung, Betriebsrat mit Person und mit
Einheit sind in der Oberflächenbasis nicht erfasst), `LASTABNAHME-VORMERKUNG.md` Abschnitt 4 Nr. 4 („Gleichwertigkeit gegen den Voll-Weg als Orakel“).
**Nur Tests und Prüfwerkzeuge. Kein Produktcode, keine Variante C, das E-8-Bündel bleibt unberührt.**

## 1. Was neu ist
`pruefungen/w216-orakel.test.js` hält das Verhalten des **heutigen** Speicherwegs fest, damit ein späteres Variante-C-Ergebnis byte-gleich dagegen verglichen werden kann.
Basis: `pruefungen/basis/orakel-2026-12-06.json` (66 Fälle, **additiv**; die Oberflächenbasen `vergleich.json` und `vergleich-2026-12-05.json` bleiben unverändert und gepinnt).

Elf Fälle (Rolle/Zugang) mal sechs Wege:

| Fall | Zugang |
|---|---|
| leitung | Leitung mit Person |
| planung | Planung (`planer`) |
| schichtverantwortung | `subplaner` mit Person |
| mitarbeiter | Beschäftigte |
| br-code | Betriebsrat/Mitarbeitervertretung, Code ohne Person, ohne Einheit |
| br-person | Betriebsrat/MAV personengebunden (mit Einheit) |
| br-einheit | Betriebsrat/MAV ohne Person, mit Einheitszuordnung |
| br-alle | Betriebsrat/MAV, betriebsweit eingeräumt („ALLE“) |
| br-code+f32, br-einheit+f32, br-alle+f32 | dieselben mit `CENTRIC_BR_GELTUNG_SERVER=true` (F32) |

Die Mitarbeitervertretung ist technisch die Rolle `betriebsrat` (Kennung unverändert); eigene Rolle gibt es nicht. Die Art der Vertretung (N-09) ändert nur die Anzeige.

| Weg | Was gemessen wird |
|---|---|
| get | `GET /api/bestand`: Status, Hash der Sicht, Schlüssel der Teilweg-Versionen, Hash des gespeicherten Betriebs (muss unverändert bleiben) |
| rueck | Voll-PUT mit der eigenen Sicht unverändert |
| person | Voll-PUT mit geändertem Nachnamen einer Person der Sicht |
| einstellung | Voll-PUT mit geänderter Einstellung (Ruhezeit 12) |
| plan | Voll-PUT mit Streichung eines künftigen Planeintrags einer Beschäftigten (ein erlaubter Planwechsel; Leitung und Planung 200) |
| teil | `POST /api/bestand/teile` (`kern:einstellungen`); Betriebsrat: „kein Teilweg“ |

Je Weg: HTTP-Status, Hash der Antwortsicht (oder der Fehlertext), Hash des **gespeicherten** Betriebs danach. Je Weg ein frischer Raum, damit sich Wege nicht beeinflussen.

## 2. Wie die Messung reproduzierbar ist
- Feste Uhr (`Date` auf 2026-09-29T07:00Z), Temp-Ordner, synthetische Daten (`demobestand`), `CENTRIC_TEILSPEICHERUNG=true`.
- Die Kennungen des Demobestands sind zufällig; gehasht wird nach **Normierung** (Kennungen werden nach der Reihenfolge ihres ersten Auftretens umbenannt). Ein Determinismustest
  (derselbe Fall zweimal) und der Lauf in einem zweiten Prozess gegen die gespeicherte Basis belegen die Reproduzierbarkeit.
- Neue Basis nur bewusst: `W216_BASIS=1 npx vitest run pruefungen/w216-orakel.test.js` (schreibt nur diese Datei). **Eine Abweichung ist ein Befund, keine Basis zum Nachziehen;**
  ein Abweichungsgrund gehört in diese Datei und in die Entscheidung, bevor die Basis neu geschrieben wird. Die Abdeckungsprüfung stellt sicher, dass die Basis genau die Fälle der Datei enthält.

### Nachtrag 06.12. (abends): Ursache des Zeit-/Zeitzonenverhaltens
- **Zeitzone:** `demobestand()` und der Server schreiben lokale Zeitstrings („29.9.2026, 09:00:00“). Mit `TZ=UTC` oder `Pacific/Auckland` ändern sich diese Strings und damit alle Hashes (56 rot).
  Behoben im Test: `process.env.TZ = "Europe/Berlin"` vor jeder Zeitformatierung (die Basis ist unter Berlin entstanden).
- **Fall `plan` (Leitung, Planung):** Kein Uhr-, sondern ein **Testfehler**. Der Test wählte den zu streichenden Eintrag mit `Object.keys(...).sort()`, also nach der **zufälligen Kennung** der Person.
  Je Prozess wurde ein anderer „erster“ Eintrag gestrichen (z. B. `…|2026-10-05` gestrichen oder erhalten); das erklärt, warum dieselbe Zeile mal grün und mal rot war (scheinbar zeitabhängig). Belegt durch den Vergleich des
  gespeicherten Betriebs aus zwei Läufen (einziger Unterschied: der Schlüssel `<Person>|2026-10-05`). Die Auswahl richtet sich jetzt nach Tag und Reihenfolge der Person im Betrieb.
  Nur die Basiswerte `leitung/plan` und `planung/plan` änderten sich (Vergleich alt gegen neu: genau diese zwei von 66). **Kein Produktverhalten,** die Planwirkung hängt nicht an der echten Zeit.

## 3. Beobachtungen beim Aufbau (keine Befunde, nur festgehalten)
- Der Betriebsrat hat **keinen** Teilweg (keine Versionen) und kann weder Voll-PUT noch Teil-Schreiben (403 „Keine Schreibberechtigung.“); alle Betriebsratsfälle (auch personengebunden und ALLE) schreiben nichts.
- Die Schichtverantwortung kann nur lesen und mit der eigenen Sicht zurückschreiben (200); Person, Einstellung, Plan und Teilweg sind 403.
- Beschäftigte: ihre Voll-PUT sind 200 und ändern nur, was sie dürfen. **Auffällig (Beobachtung, kein Datenverlust):** schon das unveränderte Zurückschreiben der eigenen Sicht ändert den
  gespeicherten Betrieb byte-weise, denn die Liste `anfragen` wird neu geordnet (dieselben 7 Einträge, anderer Reihenfolge; kein anderes Feld). Leitung, Planung und Schichtverantwortung
  lassen den Betrieb beim unveränderten Zurückschreiben byte-gleich. Das ist im Orakel festgeschrieben; eine Variante C muss dieselbe Reihenfolge erzeugen oder die Abweichung begründen.
- Im Fall „mitarbeiter/plan“ und den Betriebsratsfällen mit F32 gibt es in der Sicht keinen künftigen Planeintrag; der Weg ist dort als „kein künftiger Planeintrag in der Sicht“ vermerkt (keine Messung).
- Das Ändern einer Person durch die Planung ist heute 200 (Stand festgeschrieben, nicht bewertet).

## 4. Was weiterhin fehlt
1. **Oberflächenbasis (Browser) für die vier Rollen.** *Nachgetragen 07.12. (W219): `N14-OBERFLAECHENBASIS.md`; der folgende Text beschreibt den Stand davor.* `pruefung:vergleich` kennt nur Leitung, Betriebsrat (Code ohne Person), Mitarbeiter, Betreiber; eine additive Browserbasis für Planung, Schichtverantwortung, Betriebsrat/MAV
   mit Person und mit Einheit braucht Rollenziele im Skript und einen Lauf (~6 min je Rolle) mit Vite und Server. Hier ist nur die **serverseitige Sicht** abgedeckt, nicht der Text der Oberfläche.
2. **Lastgrößen.** Das Orakel läuft auf dem Demobestand (ein Betrieb); die Matrix 60/150/400 mal 12/24/36 und 50 parallele Stempel (Lastabnahme Nr. 3/4) sind weiter getrennt zu messen.
3. **Weitere Schreibwege.** Grundfälle seit W218 erfasst (Abschnitt 5). Offen: Selbstauskunft entscheiden, Korrektur nach dem Lohnexport (Revision), Klärungsweg, Schichtmodell-Import, Krankmeldung, Wachbuch, Lohnarten/Zuschläge, übrige Serverwege.
4. **Fehl- und Konfliktwege.** 409 und Teilweg mit mehreren Teilen seit W218 erfasst (Abschnitt 5). Offen: die 409 nach verlorenem Schreiben (`STEMPEL_KONFLIKT`, „Gerade wurde gleichzeitig gespeichert“; nur mit eingeschleustem Konflikt messbar), Größenobergrenzen, abgebrochene Schreibvorgänge.
5. **Weitere Rollen.** Betreiber, Kundenrolle, Sicherungssitzung und die Zugangsarten „Konto“ und „Zugangscode“ als getrennte Fälle.
6. **Schalterkombinationen.** Nur F32 ist als zweite Stufe geführt; weitere Schalter (Verträge, Dienstarten, Entwurfsmodell) sind nicht als Zeilen der Basis geführt.
7. **Hash statt Klartext.** Ein Unterschied wird als Abweichung eines Fall/Weges gemeldet, nicht als Feldunterschied; zur Ursachensuche muss der Fall mit Klartextausgabe lokal wiederholt werden.

## 5. Weitere Schreibwege (W218, 07.12.2026)
`pruefungen/w218-orakel-schreibwege.test.js`, Basis `pruefungen/basis/orakel-schreibwege-2026-12-07.json` (38 Fälle, **additiv**; die W216-Basis bleibt unverändert). Nur Tests, kein Produktcode.

**Messverfahren** wie Abschnitt 2, mit zwei Unterschieden: ein fester Datenstand mit festen Kennungen (zwei Betriebe, Monate 2023-03 und 2026-09 bis 2026-12) statt `demobestand`, und je Fall
wird nur die letzte Anfrage gemessen: Status, Code, Hash der Antwort, Hash von Kern und **jeder Scherbe** sowie die Liste `geaendert` (welche Teile diese Anfrage geschrieben oder entfernt hat).
Zufällige Serverkennungen (`ma-`, `ka-`, `k-`, Protokolleintrag des Löschlaufs, neue Person beim Import, Epoche) werden normiert. Alle `CENTRIC_`-Variablen der Umgebung werden vor dem Lauf entfernt;
an sind nur `CENTRIC_TEILSPEICHERUNG` und in den Importfällen `CENTRIC_IMPORT_AKTIV`. Die segmentweisen Wege (Stempel, Abschluss) sind damit **aus** (ihre Gleichheit prüfen `w136` und `wp48-7`).

| Gruppe | Fälle | Geschrieben wird heute |
|---|---|---|
| Monatsscherben | Teilweg: eine Zelle, zwei Monate, neuer Monat, Zelle löschen, Kern und Zelle; Voll-PUT eine Zelle und mit veraltetem ETag bei fremdem Monat; Zeiten bestätigen | nur die berührten Monate (bei Kernfeld zusätzlich der Kern) |
| Stempelscherben | Start, Ende, Ende über die Monatsgrenze, Wiederholung, Stempelkorrektur, Korrekturantrag, Genehmigung | nur der Monat des Stempeltags; Wiederholung nichts |
| Abschlussscherben | Abschließen, Wiederöffnen, Lohnexport bestätigen | Kern und Monat; Lohnexport nur Kern |
| 409 | Voll-PUT (ETag veraltet im selben Monat, ohne ETag), Teilweg (Epoche, Zelle, Kern), Stempel (fremde Sitzung, schon eingestempelt, Monat abgeschlossen), Korrekturantrag (offen, abgeschlossen), Stempelkorrektur, Zeiten bestätigen, Abschluss doppelt, Lohnexport (Vormonat offen, ohne Exportstand), Löschlauf (Vorschau veraltet), Import (bereits übernommen) | nichts, mit einer Ausnahme (unten) |
| Löschlauf | Vorschau, Ausführung (nur Temp-Raum) | Vorschau nichts; Ausführung Kern, Scherbe 2023-03 des eigenen Betriebs entfällt, fremder Betrieb unberührt |
| Import | Übernahme von zwei Personen | nur Kern |

**Reproduzierbarkeit:** vier Läufe in getrennten Prozessen gegen die gespeicherte Basis grün (ohne Vorgabe zusammen mit W216; `TZ=Pacific/Auckland`; `TZ=UTC LANG=C` mit gemischter Reihenfolge und gesetztem
`CENTRIC_STEMPEL_SEGMENTWEISE`, das der Test entfernt). Neue Basis nur bewusst: `W218_BASIS=1 npx vitest run pruefungen/w218-orakel-schreibwege.test.js`. Ursachensuche: `W218_KLARTEXT=<Ordner>` schreibt je Fall
Status, Antwort und Platte im Klartext.

**Nachtrag 14.12.2026 (Entscheidung P8, Prüfzustand der Ist-Zeit):** Neu geschriebene Ist-Zeiten tragen das Feld `pruefstand`. Basis neu geschrieben; geändert haben sich genau vier Fälle
(`stempel/ende`, `stempel/ende-ueber-monatsgrenze`, `stempel/korrektur`, `korrektur/genehmigt`), je die Antwort und eine Monatsscherbe. Gegenprobe: Ohne das Feld stimmt die alte Basis in allen
Fällen. Die Nebenspuren-Basis (W228) ist unverändert.

**Festgehaltenes Verhalten (keine Befunde):**
- `409 MONAT_ABGESCHLOSSEN` beim Stempeln schreibt trotz Absage den Kern (Vermerk des abgewiesenen Stempels am Abschluss). So gewollt (WP-16); eine Variante C muss das mitführen.
- Ein Voll-PUT mit veraltetem ETag wird angenommen, wenn nur Monate betroffen sind, die der andere Schreiber nicht berührt hat; die fremde Änderung bleibt erhalten (im Test ausdrücklich geprüft).
- Eine Ist-Zeit eines gestempelten Tages lässt sich über den Teilweg nicht ändern (403 `STEMPEL_UNVERAENDERLICH`); beim Aufbau gesehen, nicht Teil der Basis.

**Nicht gemessen (Opus-Review 07.12.2026; vor Variante C zu schließen oder bewusst zu entscheiden):** Das Orakel liest nur `kern:` und `scherbe:`.
Nicht erfasst sind das Protokoll (Prüfspur), die Stand-Vermerke `stand:<raum>:<n>` und der Stand-Zeiger (Grundlage der Drei-Wege-Zusammenführung),
die Metadaten (Standnummer), Importvorgang, Löschbuch und Sicherungen. Eine entfernte Protokollzeile „abgewiesen“ blieb in einer Mutation unentdeckt.
*Nachtrag W228: bis auf die Sicherungen in Abschnitt 6 geschlossen.*

## 6. Nebenspuren (W228, 07.12.2026)
`pruefungen/w218-orakel-schreibwege.test.js` misst je Fall zusätzlich die Nebenspuren (`pruefungen/hilfen/w228-nebenspuren.mjs`) gegen die **additive** Basis
`pruefungen/basis/orakel-nebenspuren-2026-12-07.json` (dieselben 38 Fälle; die Basen aus W216 und W218 bleiben unverändert). Nur Tests, kein Produktcode.
Gemessen wird, was die letzte Anfrage hinterlässt; die Basis steht im Klartext, eine Abweichung ist damit als Feld lesbar.

| Spur | Festgehalten |
|---|---|
| Protokoll (`centric-spur`) | jede neue, geänderte oder entfernte Zeile im Wortlaut (ohne Zufallsmarke im Schlüssel, Reihenfolge nicht gewertet) |
| Standvermerke `stand:<raum>:<n>` | neu/geändert/entfernt, vorhandene Nummern, Zeit und Urheber; je Segment, ob der Abdruck zur Datei passt |
| Stand-Zeiger | Nummer, Zeit, Epoche gleich der des Kerns |
| Metadaten | Kern: Standnummer, Zeit, Urheber, Epoche unverändert/gewechselt; Scherben: vorhandene Metadaten |
| Importvorgang | Zustand, `laeuft`, Ergebnis, noch gehaltene Inhalte vorher/nachher, Zahl offener Vorgänge; Wiederholschutz `importerledigt:` |
| Löschbuch | Datei (Kette und Siegel geprüft): neue Einträge mit Art, Tag, Sperrmenge, passende Kennungen für Raum, Betrieb, Ziel; `loeschbuch:stand:<raum>` |
| Übrige Ablage | jeder weitere geänderte Schlüssel in `centric`, `centric-sitzungen`, `centric-accountsitzungen` (auch Sicherungen oder ein liegengebliebenes Journal) |

**Messbedingungen:** Das Löschbuch wird wie im Betrieb erfasst (`loeschbuchErfassungSetzen(true)`, unter `NODE_ENV=test` sonst aus), Buch und Anker entstehen vor dem ersten Fall;
`CENTRIC_ZUSTAND` ist ein eigener Temp-Ordner. Die Herkunftsadresse der Anfragen beginnt je Fall gleich, damit das Protokoll nicht an der Reihenfolge der Fälle hängt.
Neue Basis nur bewusst: `W228_BASIS=1 npx vitest run pruefungen/w218-orakel-schreibwege.test.js`.

**Reproduzierbarkeit:** getrennte Prozesse mit `TZ=Pacific/Auckland` und `TZ=UTC` (`LANG=C`, gemischte Reihenfolge) grün; der Determinismusfall vergleicht auch die Nebenspuren.

**Gegenprobe (Mutationen am Produktcode, nur lokal, zurückgenommen):** alle sieben wurden erkannt.

| Mutation | Nebenspuren rot | W218-Basis rot |
|---|---|---|
| Protokollzeile „abgewiesen“ beim Stempeln im abgeschlossenen Monat entfernt (Lücke aus dem Review) | 1 | 0 |
| Stand-Zeiger nicht geschrieben | 38 | 0 |
| Standvermerk ohne Urheber | 38 | 0 |
| Kern-Metadaten ohne Urheber | 38 | 2 |
| Importvorgang bleibt offen | 2 | 1 |
| Wiederholschutz `importerledigt:` fehlt | 1 | 0 |
| Löschbuch nicht beschrieben | 1 | 0 |

**Festgehaltenes Verhalten (keine Befunde):**
- Die Absage einer schon übernommenen Datei (`409/import-bereits-uebernommen`) hinterlässt keine Protokollzeile.
- `409 MONAT_ABGESCHLOSSEN` beim Stempeln erzeugt neben der Protokollzeile `abgewiesen` auch einen neuen Standvermerk und Zeiger.

**Weiterhin nicht gemessen:**
- Sicherungen: Kein Fall legt eine an; eine neu entstehende fiele unter „Übrige Ablage“, Anlass und Inhalt der Sicherungswege bleiben ungemessen.
- Löschbuch-Arten `person`, `konto`, `raum`, Nachtrag bei nicht schreibbarem Buch und die Sperrmenge `ohne` (kein Fall dafür; nur `loeschlauf`).
- `centric-takt` (Zähler der Ratenbremsen), Konsolen- und Mailausgaben, Reihenfolge der Schreibschritte und abgebrochene Schreibvorgänge.
- Die Nebenspuren gelten für die Fälle aus W218, nicht für die 66 Fälle aus W216.

## 7. Rest aus Abschnitt 4 Nr. 4 und 5 (N14-REST, 07.12.2026)
`pruefungen/w218-orakel-rest.test.js`, ausdrückliche Erwartungen statt Hash-Basis; die Basen aus W216, W218 und W228 bleiben unverändert. Nur Tests.
- **409 nach verlorenem Schreiben** (eingeschleust): Voll-PUT, Teilweg, Stempeln (`STEMPEL_KONFLIKT` nach vier Versuchen), Stempelkorrektur, Korrekturantrag, Entscheidung, Zeiten bestätigen, Monatsabschluss; Kern und Scherben unverändert.
- **Größengrenzen:** Voll-PUT über 6 MiB (Angabe und tatsächliche Länge), Teilweg (Zellenzahl, Zellwert, Kernfeld, Rumpf): 413, nichts geschrieben.
- **Abbrüche:** abgerissener Rumpf auf neun Schreibwegen schreibt nichts; Plattenausfall vor dem Journal lässt den alten Stand; zwischen zwei Monaten sehen Leser den neuen Stand ganz, der nächste Schreiber schließt das Journal ab.
- **Rollen:** Betreiber, Kundenrolle, Sicherungsschlüssel mit festen Statuswerten.
- **Nachtrag 09.12. (N14-REST, Zweig `n14/rest-0912`):** 409 nach verlorenem Schreiben auch für `selbstauskunft-entscheiden` und `krankmeldung` (Platte unverändert; Gegenprobe ohne Konflikt 200);
  Zugangsart „Konto“ für Leitung und Beschäftigte als eigener Fall, mit gleichen Statuswerten wie die Sitzung ohne Konto. Kein Produktcode geändert, kein Befund.
- **Nachtrag 20.12. (W3B-N14-REST):** Reale Fehler-/Edge-Lücken behoben (fail-closed, keine Sperre gelockert) und alle vier Bereiche ergänzt:
  - Abgebrochene Anfragekörper (`req.text()` wirft) geben in `daten.mjs`, `kalender.mjs`, `anmeldung.mjs`, `vertretung.mjs` und `einladung-stapel.mjs` jetzt 400 statt stilles `{}` (verhindert u. a. versehentliches Anlegen von Sicherungen/Sicherungsschlüsseln bzw. Kalender-Einrichten/-Löschen bei abgerissenem Strom). Ein regulär leerer Rumpf bleibt `{}`.
  - Größengrenzen in denselben `rumpfLesen`-Pfaden zählen UTF-8-Bytes (`Buffer.byteLength`) statt UTF-16-Zeichen; `daten.mjs` prüft `behalten` (`STEMPEL_RUMPF_MAX`) vor dem Parsen und auf `content-length`.
  - `vorgangWer` (`server/funktionen/daten.mjs`) bindet zusätzlich `mandantId` und `einheit` (kein seitenübergreifendes Übernehmen zwischen Betrieben/Einheiten bei `kunde`/`subplaner`). `server/lib/put-vermerk.mjs` bleibt unverändert (nutzt `wer` nur als opaken Schlüssel).
  - `src/speicher.js`: `kontoSitzungUebernehmen` gibt ohne gültigen `inhaber` fail-closed `"unklar"` statt `"fremd"` zurück; `teilwegSchreiben` behandelt `STARTSALDO_ABGEWIESEN` wie den Voll-PUT; `429` zeigt in `zuViel` die Wartezeit des Servers (`e.text`) statt nur `"zu viele Anfragen"`.
  - Neue Regressionen in `w218-orakel-rest.test.js` (auch über `varc-c6-gegenprobe-w218-orakel-rest.test.js`), `put-vorgang-n14.test.js` und `speicherfaelle-n14.test.js`: verlorenes Schreiben für `loeschlauf` und `import/uebernahme`, fachliche 409 (`korrektur-entscheiden`, `selbstauskunft-entscheiden`, `sicherungsschluessel`-Grenze, Eintrags-Konflikt `personen`), `429 TEILANFRAGEN_VOLL`, UTF-8-Größengrenzen (`bestand`, `stempeln`, `wachbuch`, `teilweg` inkl. `zellwert alt`, `kernfelder`, `eintraege`, `anhaengen`, `tiefe`), Abbrüche (`sicherung`, `sicherungsschluessel`, `kalender`, `anmeldung`, `vertretung`, `einladung-stapel`, Voll-PUT vor Journal, `teilanfrage:`-Vermerk), weitere Rollen (`betreiber`/`kunde` je mit und ohne Faktor, `sicherung` auf übrigen Schreibwegen, `Konto` für `planer`/`subplaner`/`betriebsrat`).
- **Offen nach diesem Stand:** Abschnitt 4 Nr. 6 (weitere Schalterkombinationen). Die 409-Wege der Module und die Zugangsart „Zugangscode“ sind seit 13.12. erfasst (Abschnitt 8).

## 8. Module und Zugangsart „Zugangscode“ (13.12.2026)
`pruefungen/n14-orakel-module-zugang.test.js`, ausdrückliche Erwartungen; die Basen aus W216/W218/W228 bleiben unverändert. Nur Tests, kein Produktcode.

- **Matrix:** 43 Wege (Grundwege, Wachbuch, Objektbericht, Modulberichtigung, Bereichsprotokoll, Lohnarten, Zuschlagsbasis/-regeln, Monatsabschluss samt Korrektur und
  Klärungsweg, Lohnfreigabe-Wege, Betreiberwege) × Leitung, Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle, Betreiber (mit und ohne zweiten Faktor)
  × Sitzung ohne Anmeldung / echte Anmeldung mit Zugangscode (`POST /api/anmelden`) × Teilweg (ohne Schalter nur die sechs Wege, die ihn fragen: die übrigen fragen ihn nicht). Zugangscode und Sitzung verhalten sich in jeder Zelle gleich.
- **409 bei verlorenem Schreiben:** Jede Zelle, die schreibt, wird mit eingeschleustem Konflikt wiederholt: 409, Kern und Scherben unverändert. Abweisungen ändern nichts.
- **Echter Konflikt:** je Datenfeld der zwölf Branchenmodule (Teilweg und Voll-PUT mit alter Basis; die fremde Änderung bleibt) und am Postenplan als Voll-PUT mit zwei zulässigen Werten (409).
- **Fachliche 409:** Wiederholung derselben Anfrage, ungeeignete Person, Modul eingeschaltet, Klärungsfrist aus, Betreiberfreigabe zum Klärungsfall.
- **CENTRIC_TEILPUT_INKREMENTELL:** auf diesem Stand serverseitig nicht vorhanden; der dritte Schalterstand läuft in der Datei selbsttätig, sobald `schalter.mjs` den Namen führt.

**Festgehaltenes Verhalten (keine Befunde):**
- Entzug, Ablehnung der Lohnfreigabe und Rücknahme des Lohn-Standards stehen zuerst im Widerrufbuch; geht danach das Schreiben verloren (409), gelingt die Wiederholung.
- `lohnfreigabe-recht` darf auch bei einer Absage fehlende Personenstempel des Altbestands nachtragen (so gewollt).
- Beschäftigte bekommen auf unzulässige Plan- oder Einstellungsänderungen 200 ohne Wirkung.

**Hier nicht gemessen:** Nebenspuren (Abschnitt 6) für diese Wege; die segmentweisen Schalter (Stempel, Abschluss); Import.
