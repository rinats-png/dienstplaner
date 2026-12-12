# WP-23 Entwürfe nicht an Beschäftigte ausliefern: Nachweis

Branch `acc45/security/wp23-entwuerfe`, Basis `origin/integration/centric-complete` (5ddda3f).

## Befund

Ein Monatsplan ist ein Entwurf, bis die Planung ihn freigibt (`freigaben[JJJJ-MM]`). `GET /api/bestand` lieferte
Beschäftigten die Einteilungen (`abweichungen`) aller Monate, auch die eines Monats, an dem die Planung noch arbeitet.
Ein Dienst, den es morgen vielleicht nicht mehr gibt, stand auf dem Telefon.

## Umsetzung

`server/lib/sicht.mjs`, Katalog `BETRIEB`: `abweichungen` ist für Beschäftigte jetzt `R(planOhneEntwurf)`.

- **Sichtbar** sind für Beschäftigte die Einteilungen eines freigegebenen Monats und jedes Tages bis einschließlich
  heute (Berliner Zeit, `laufenderTag`). Was heute oder früher liegt, ist in Kraft und kein Entwurf mehr.
  **Warum nach Tag und nicht nach Monat:** Die erste Fassung schnitt nach Monaten. Die vorhandenen Render-Prüfungen
  (`oberflaeche-render`) zeigten sofort die Folge: In einem Monat ohne Freigabe verschwand der heutige Dienst, „Mein
  Dienst heute“ und damit das Einstempeln. Ein Betrieb, der die Freigabe nicht benutzt, hätte seinen Beschäftigten den
  ganzen laufenden Monat genommen. Ein Entwurf ist deshalb nur, was nach heute liegt und zu einem nicht freigegebenen
  Monat gehört.
- Ein Eintrag **ohne gültigen Tag** im Schlüssel (`Person|JJJJ-MM-TT`) geht nicht hinaus (fail-closed).
- **Nur Beschäftigte.** Der Betriebsrat behält den ganzen Plan: Die Mitbestimmung bei Beginn, Ende und Verteilung der
  Arbeitszeit setzt voraus, dass er den Entwurf vor der Freigabe prüfen kann. Schichtverantwortung, Planung, Leitung
  und Kundenrolle planen selbst und sehen den Entwurf. Diese Entscheidung ist in RECHTEMATRIX ²⁷ festgehalten und
  fachlich zu bestätigen.
- **Wann der Filter wirkt (Review, Punkt 3: Ausrollrisiko).** Die erste Fassung filterte immer. Ein bestehender Betrieb
  mit leerem `freigaben` hätte danach seinen Beschäftigten ab morgen jeden Einsatz verborgen. Jetzt entscheidet
  `server/lib/planfreigabe.mjs` (`planFreigabeAktiv`, eine Stelle für Server und Oberfläche): Der Filter wirkt, wenn der
  Betrieb mindestens einen Monat freigegeben hat **oder** `einstellungen.planFreigabePflicht === true` ist. Sonst bleibt
  das alte Verhalten (Beschäftigte sehen den ganzen Plan). Ein Nicht-Boolean zählt nicht.
  - **Schalter:** Betriebsverwaltung, Karte „Planfreigabe“ (`PlanFreigabeSchalter`). Schreiben darf nur `org.edit`;
    der Server prüft die Form (nur true/false, sonst 4xx), setzt `planFreigabePflichtGeaendertAm/Von` selbst und lässt
    den Wert bei anderen Rollen fallen. Ein unveränderter Wert lässt Wann/Wer unberührt.
  - **Neue Betriebe** (Selbststart, Erstbefüllung, Provisionierung, Testräume, Betrieb anlegen, Demo): `true`.
  - **Bestehende Betriebe ohne Freigabe:** altes Verhalten plus dringende Aufgabe für die Leitung „Planfreigabe
    aktivieren — Beschäftigte sehen sonst auch Entwürfe“ (nur `org.edit`), bis der Filter wirkt.
  - **Antwortmarke:** `sichtEntwuerfe: { heute }` (abgeleitet, nie gespeichert) nur bei Beschäftigten, nur wenn der
    Filter wirkt.
- **Oberfläche (Review, Punkt 5).** `personTag` rechnet bei fehlender Abweichung den Dienst aus der Schichtfolge. Für
  Beschäftigte an Entwurfstagen liefert es jetzt `quelle: "entwurf"` ohne Dienst und ohne Planwert. „Meine Schichten“
  zeigt dort „noch nicht veröffentlicht“, „Heute“ sagt „Der Plan für morgen ist noch nicht veröffentlicht.“ statt
  „Auch morgen kein Dienst.“. Planung und Leitung sehen unverändert.
- **Speichern bleibt gleich:** Beschäftigte schreiben `abweichungen` nicht (`eigenesZusammen`). Der gespeicherte
  Entwurf übersteht ihr Speichern (getestet).
- RECHTEMATRIX: neue Fußnote ²⁷.

## Tests

`pruefungen/entwuerfe.test.js` (27 Tests) und `pruefungen/entwuerfe-oberflaeche.test.js` (18 Tests),
`npm run pruefung:entwuerfe`, im CI-Gate. Der Server-Teil rechnet mit festen Monaten weit in der Zukunft bzw. Vergangenheit:

- Sonde je Rolle über `bestandFuerRolle`: Beschäftigte ohne eigenen und fremden Entwurf; Betriebsrat, Schichtverantwortung,
  Planung, Leitung und Kundenrolle mit Entwurf.
- **Fälle der Aktivierungsregel** (Betrieb ohne Freigabe/mit Freigabe/Pflicht an/Pflicht ausdrücklich aus/Pflicht kein
  Boolean): ohne Freigabe und ohne Pflicht ist alles sichtbar; Pflicht an oder eine Freigabe verbirgt den Entwurf; die
  Marke `sichtEntwuerfe` erscheint genau dann; Betriebsrat und Planung bekommen weder Filter noch Marke.
- **Schalter schreiben:** Planung und Beschäftigte können ihn nicht setzen; Nicht-Boolean wird abgelehnt; die Leitung
  setzt ihn, Wann/Wer kommt vom Server (vom Client geschickte Werte werden ignoriert); danach wirkt der Filter ohne
  Freigabe; die Planung kann ihn nicht zurücknehmen; unveränderter Wert lässt den Zeitstempel in Ruhe.
- **Neue Betriebe:** `baueLeerenBetrieb` setzt `planFreigabePflicht: true`, und die Beschäftigte dieses Betriebs sieht den
  Entwurf nicht.
- **Oberfläche gerendert (feste Uhr 2026-11-04):** `personTag` im Entwurf ohne Dienst/Planwert, heute und gestern nie
  Entwurf, freigegebener Folgemonat nicht; „Meine Schichten“ mit/ohne Filter und bei der Planung; „Heute“ zu morgen;
  Leitungsaufgabe in allen Fällen und für andere Rollen nicht; Schalter-Karte in drei Zuständen; Klick ruft
  `setzePlanFreigabePflicht` mit dem umgekehrten Wert (Aufnahme-Proxy, echte Verdrahtung).
- Gestern und heute sichtbar, morgen im nicht freigegebenen Monat nicht, im freigegebenen schon; Tageswechsel in
  Berliner Zeit.
- Die Eingabe wird nicht verändert.
- Über den Handler: `GET /api/bestand` ohne `2099-05` für Beschäftigte; Speichern einer Beschäftigten lässt den
  Entwurf unberührt; nach der Freigabe durch die Planung ist der Monat sichtbar.

**Rot vorher:** Gegen `sicht.mjs` ohne die Änderung 4 von 14 rot (Beschäftigte sehen den Entwurf in der Sicht, im
Handler und ohne Freigaben; `laufenderTag` fehlt). Zur Nachbesserung: Mutante im `personTag`-Zweig (Zweig abgeschaltet)
macht 4 der 18 Oberflächen-Tests rot (Entwurfstag liefert Dienst, „noch nicht veröffentlicht“ fehlt, „Heute“ sagt
„Auch morgen kein Dienst“); mit dem Zweig 18/18.

Regression lokal (Nachbesserung): 14 Dateien, 909 Tests grün (`entwuerfe*`, `oberflaeche-render`, `erstbefuellung`,
`provisionierung`, `rechtematrix`, `rechtematrix-zeilen`, `sicht*`, `gestalt`, `auslieferung`, `schutzmerkmale-sicht`).
Frühere Regression: `rechtematrix`, `rechtematrix-zeilen`, `sicht`, `sicht-tagesgenau`, `sicht-planung-leitung`,
`sicht-schichtverantwortung`, `kette-a-rundreise`, `review-wp10`, `personendaten`, `oberflaeche-render`,
`oberflaeche-selbstservice`, `zeiterfassung`, `stempeln`, `stempeldaten` — ohne eine Anpassung bestehender Tests.
Die erste, monatsgenaue Fassung machte 5 Fälle in `oberflaeche-render` rot (heutiger Dienst fehlt); die tagesgenaue
Regel hält sie grün. eslint ohne Befund.

**Wiederherstellen (Nachprüfung):** `betriebWiederherstellen` (`server/lib/sicherungen.mjs`) nahm `einstellungen` und
`freigaben` aus der Sicherung. Eine alte Sicherung (vor WP-23 oder vor der Aktivierung) hätte die Pflicht samt Wann/Wer
still ausgeschaltet und, ohne Freigabe in der Sicherung, den Entwurfsfilter mit. Jetzt bleibt
`planFreigabePflicht` mit `…GeaendertAm/Von` aus dem jetzigen Stand (wie die Vertragsfelder). Wirkte der Filter bisher nur
über Freigaben und hat die Sicherung keine, werden die jetzigen Freigaben vereinigt, damit der Filter wirkt; hat die
Sicherung eigene Freigaben und der Filter wirkt ohnehin, kommen sie mit dem Plan zurück. Ein Betrieb ohne Filter bekommt
keinen aufgezwungen. 5 Tests in `entwuerfe.test.js`, vorher 3 rot (Pflicht fehlt, Pflicht „aus“ aus der Sicherung,
Freigaben fehlen); ohne die Übernahme wieder rot. Hinweis für den Dialogtext der Wiederherstellung (WP-25): „bleibt“
gehört um die Planfreigabe-Pflicht ergänzt.

**Testanpassungen (begründet, nichts abgeschwächt):** In `entwuerfe.test.js` (eigener WP-23-Test) ersetzt die Tabelle der
Aktivierungsregel den Einzelfall „ohne freigaben im Betrieb: Zukunft verborgen“, der mit der Regel aus Punkt 3 nicht mehr
gilt (ohne Freigabe und ohne Pflicht ist jetzt alles sichtbar; mit Pflicht bleibt der Fall abgedeckt). Der Test „heute und
früher sind in Kraft“ trägt `planFreigabePflicht: true`, weil er den Filter ohne Freigabe prüft. Kein Test fremder Dateien
wurde geändert.

## Nachbesserung nach dem Sonnet-Review

- **M1 Posten- und Bereichsplan.** `postenPlan`, `bereichsPlan` und die daraus abgeleiteten `objekte` liefen für
  Beschäftigte am Entwurfsfilter vorbei. Jetzt `eigenOhneEntwurf` (nur eigene Schlüssel, dann `planOhneEntwurf`) und `objekteEigene`
  rechnet über den gefilterten Posten-Plan. 5 neue Tests in `entwuerfe.test.js` (4 rot vorher: Entwurfsschlüssel in beiden Plänen,
  Objekt, Pflicht ohne Freigabe), Mutant (Filter in beiden Funktionen entfernt) ⇒ dieselben 4 rot. Planung/Leitung sehen alles, der
  Betriebsrat bekommt Posten und Bereiche weiter nicht; Filter aus ⇒ unverändert.
- **N3 Matrix.** Fußnote ²⁷ hat Anker in den Zeilen Posten und Bereiche (die Zeile „Plan“ gibt es als eigene Zeile nicht, `abweichungen`
  ist VOLL). `rechtematrix.test.js` hat eine zweite Sonde bei eingeschalteter Pflicht (fremder und eigener Entwurf, Posten, Bereiche;
  weit in der Zukunft, uhrunabhängig); die bestehende Sonde läuft ohne Pflicht (Filter aus) unverändert weiter.
- **N4 Tests.** Ein ausdrückliches `null` in `planFreigabePflicht` ändert nichts (Wert, Wann, Wer bleiben). Beim Wiederherstellen
  bleiben Wann/Wer des jetzigen Stands, auch wenn die Sicherung andere Werte trägt.
- **N2 Übergangsregel.** Nimmt die Planung in einem Betrieb ohne Pflicht die letzte Freigabe zurück, schaltet das den Schutz ab
  (`planFreigabeAktiv` ist dann falsch). Heute gibt es keine Rücknahme; kommt sie, muss die Rücknahme die Pflicht setzen oder der
  Filter darf nicht an „mindestens eine Freigabe“ hängen. Dokumentiert in RECHTEMATRIX ²⁷.
- **Testanpassung in `wiederherstellen-ui.test.js` (WP-25), begründet:** „GEHT ZURÜCK“ erwartete `freigaben` nach dem Zurückspielen
  als `{}`. Mit der Vereinigung der Freigaben (Auflage der Nachprüfung) bleiben die jetzigen Freigaben, wenn der Betrieb sie benutzt
  und die Sicherung keine hat; die Erwartung nennt jetzt `{ "2026-11": { stand: 2 } }`. Nichts abgeschwächt: Die Aussage ist genauer,
  und der Bestätigungsdialog nennt es unter „Das bleibt“ (neuer Satz, im Dialogtest geprüft).
- **M2 (Betriebsrat/Schichtverantwortung sehen den Entwurf)** bleibt Nutzerentscheidung, unverändert.

## Offen und bewusst entschieden

- **Selbstauskunft Art. 15 (bewusst unverändert).** `auskunft.mjs` (Zeilen ca. 105–114) liefert der Person ihre eigenen
  Abweichungen und den Plan der nächsten 62 Tage, auch aus Entwurfsmonaten (`daten.mjs`, Selbstauskunft). Begründung: Es
  sind ihre eigenen personenbezogenen Daten; der Auskunftsanspruch kennt die Unterscheidung Entwurf/freigegeben nicht,
  und die Auskunft ist keine Planansicht. **Alternative**, falls fachlich gewünscht: in `auskunft.mjs` dieselbe
  `istEntwurfstag`-Entscheidung anwenden und Entwurfstage mit dem Vermerk „noch nicht veröffentlicht“ aufführen. Kostet
  einen Test je Pfad und nimmt der Person Daten, die über das Konto ohnehin bald sichtbar werden. Entscheidung offen.
- **Kalender-Feed (Folgepunkt WP-24).** `kalender.mjs` (Zeilen ca. 410–433) hat keine Serversperre: Der Client rechnet
  die Termine aus dem, was er hat. Sobald der Feed Einteilungen liefert, muss er `istEntwurfstag` serverseitig anwenden
  (nicht freigegebene Monate nach heute gehen nicht an die Person). Diese Zeile gehört in die WP-24-Abnahme; WP-24 selbst
  baut ein anderer Strang.
- **„Freigabe zurückgenommen“ (künftiges Feature).** Nimmt die Planung eine Freigabe zurück, wird der Monat wieder zum
  Entwurf: Beschäftigte verlieren die Einteilungen, die sie schon gesehen haben. Das Verfahren braucht dann eine
  Mitteilung an die Betroffenen („Plan für Monat X wird überarbeitet“) und eine Regel, ob schon gesehene Dienste in
  Kraft bleiben. Heute gibt es keine Rücknahme; der Filter ist darauf nicht vorbereitet.
- **Betriebsrat sieht den ganzen Plan (fachlich offen, Punkt 7).** Begründet mit der Mitbestimmung nach § 87 BetrVG
  (Beginn, Ende, Verteilung der Arbeitszeit). Ob der Betriebsrat Entwürfe sehen darf oder erst den freigegebenen Stand,
  und ob dann ein getrennter Prüfstand nötig ist, entscheidet das Fachliche; der Code folgt der Rechtematrix ²⁷.
- **Anzeige „Kommende Dienste“:** erledigt — Beschäftigte sehen im Entwurf „noch nicht veröffentlicht“.
- **Mitteilungen:** Wer die Planung vor der Freigabe an einem Entwurf ändert, erzeugt dabei unter Umständen schon
  Mitteilungen an Betroffene (`planGeaendert`, z. B. beim Einspringen). Das gehört zur Freigabelogik und ist nicht Teil
  von WP-23.

## Nachtrag WP-23b (Befunde der unabhängigen Nachprüfung)

Branch `acc45/security/wp23b-nachtrag`. Je Befund zuerst rot (Sonde gegen `bestandFuerRolle`/Handler), dann Fix, dann Mutant.

- **M1 (Leck, Ausschreibungen).** `ausschreibungen` filterte nur `bewerbungen`; `vergebenAn` und `vergebenZeit` verrieten
  die Einteilung eines Entwurfstags, die `abweichungen` verbergen. Jetzt für Beschäftigte nur die eigene Vergabe, sonst
  `null` (immer, nicht nur an Entwurfstagen; die Oberfläche kennt `null`). Pflicht-Sonde in `rechtematrix.test.js`
  (Ausschreibung 2099-01-03, an eine Fremde vergeben): rot vorher.
- **M2 (Schutz abschaltbar, API).** Korrektur der früheren Aussage N2: Die Oberfläche hat keine Rücknahme, die **API erlaubte
  sie** — Planung (ohne `org.edit`) konnte mit `freigaben: {}`, `[]` oder ohne das Feld den Filter eines Betriebs ohne
  Pflicht ausschalten. Neu (`freigabenZusammen`, `server/lib/rechte.mjs`, nach `planFreigabeZusammen`): Form geprüft
  (Objekt; neue oder geänderte Schlüssel `JJJJ-MM` mit Objekt als Wert, sonst 403 „abgewiesen“); fehlendes Feld oder `null`
  = gespeicherter Stand; entfernte Freigaben kommen für alle ohne `org.edit` stillschweigend zurück; verliert ein Betrieb
  mit der Rücknahme durch die Leitung seine letzte Freigabe, setzt der Server `planFreigabePflicht` auf true (Wann/Wer vom
  Server). Die Rücknahme steht im Betriebsprotokoll (`freigabe-zurueckgenommen`, nur die Zahl). Tests (12 vorher rot):
  `{}`, `[]`, Feld weggelassen, `null`, Wert `false`, ungültige Schlüssel, einer von zwei Monaten, Pflicht an; Schichtverantwortung
  und Beschäftigte wirkungslos; Leitung rastet ein; Betrieb ohne Filter bekommt keine Pflicht aufgezwungen. RECHTEMATRIX ²⁷
  entsprechend richtiggestellt. Folge: Solange ein Monat freigegeben ist, wirkt der Filter, auch wenn die Leitung die Pflicht
  auf `false` setzt, und eine Rücknahme der letzten Freigabe schaltet ihn nicht ab, sondern setzt die Pflicht (gewollt:
  der Filter hängt an „der Betrieb benutzt die Freigabe“).
- **N1 (Sondereinsatz).** `zugeteilt` enthielt alle Zugeteilten samt fremden Personen-IDs; jetzt nur die eigene Person
  (immer). **Nutzerentscheidung offen:** Unterliegen Sondereinsätze der Planfreigabe (Entwurfstage verbergen)? Nicht
  entschieden und nicht umgesetzt. Testanpassung in `sicht.test.js` (Zeile 401), begründet: Die Erwartung `zugeteilt: [0, 1]`
  hielt die fremde Zuteilung fest; jetzt `[0]` (die Aussage ist genauer, nichts abgeschwächt).
- **N3 (Unterdeckung).** `unterschreitungen` (Datum, Dienst, freier Grund mit möglichen Namen) gingen für Entwurfstage an alle
  Beschäftigten. Jetzt fehlen für Beschäftigte die Einträge der Entwurfstage (ungültiges Datum fail-closed). Betriebsrat
  unverändert (VOLL; gehört zur offenen BR/SV-Entscheidung).
- **Pflicht-Sonde über alle Sammlungen mit Datum** (`rechtematrix.test.js`, Pflicht an, Entwurfstage 2099): `ausschreibungen`,
  `sondereinsaetze`, `unterschreitungen` gefiltert wie oben; `einspruenge` und `selbstplanung` (nur eigene, bei
  Selbstplanung fremde Einträge ohne Person und Zeit, nur Datum und Dienst für die Deckelung) **bewusst** auch an
  Entwurfstagen — keine Planung, sondern Äußerung der Person.

- **Delta-Review (mittel): Schutz über `einstellungen` abschaltbar.** `planFreigabeZusammen` gab `neuM` unverändert zurück,
  wenn `einstellungen` fehlte oder kein Objekt war (null, Text, Zahl): Planung und Leitung konnten damit die Pflicht
  (bei Leitung ohne Wann/Wer) entfernen; ein Betrieb ohne Freigabe zeigte danach fremde Entwürfe. Jetzt gilt in diesem Fall
  der gespeicherte Stand der Einstellungen (Kopie von `altE`, nichts wird abgelehnt oder gelöscht). Tests in
  `entwuerfe.test.js` je Variante (weggelassen, null, String, Zahl, Array) für Planung und Leitung über den echten Handler;
  Schichtverantwortung und Beschäftigte wirkungslos. Vorher rot (8 Fälle: alle Varianten außer Array, je Planung und
  Leitung), Mutant (Rückschreiben entfernt) wieder 8 rot.
- **N1 (Delta-Review), bewusste Ausnahme, Entscheidung offen:** Die eigene Vergabe (`vergebenAn`/`vergebenZeit`) einer
  Ausschreibung bleibt für die betroffene Person an Entwurfstagen sichtbar (Sonde MK-VERGEBEN-EIGEN, MA:1). Das passt nicht zu
  ²⁷ („weder eigenen noch fremden Entwurf“). Nicht geändert; RECHTEMATRIX ²⁷ vermerkt es.
- **N2 (Delta-Review):** Das Protokoll „freigabe-zurueckgenommen“ steht jetzt nach dem erfolgreichen Schreiben (vorher vor
  `pruefeGestalt`/`bestandSchreiben`, die noch abweisen konnten).

**Offene Entscheidungen (nicht entschieden, nur dokumentiert):**

- **Selbstauskunft Art. 15** liefert zusätzlich zu den Abweichungen auch `postenzuordnungen`, `bereichszuordnungen` und
  `planaenderungen` (von/nach/Zeit) aus Entwurfsmonaten — nur die eigenen, vertretbar (eigene Daten); Entscheidung wie bei den
  Abweichungen offen.
- **N2 Mitteilungen/Einsprüche:** Eigene Einsprüche und Mitteilungen an Entwurfstagen bleiben bewusst sichtbar.
- **I2 Betriebsrat/Schichtverantwortung sehen den Entwurf (M2 des ersten Reviews).** Fällt die Entscheidung restriktiv aus,
  müssen mitgezogen werden: `server/lib/br-auswertung.mjs` (`BR_MONATE_VORAUS = 2` rechnet Entwurfsmonate), `kalenderfeed.mjs`
  (Zeilen 78–79 nehmen `p.rolle` statt der Sitzungsrolle) und der Katalog `SCHICHT` in `sicht.mjs`. Nichts davon geändert.
- **Sondereinsätze und Planfreigabe** (N1, siehe oben).
- **Wirkung einer Rücknahme auf schon gesehene Monate** (Mitteilung an Betroffene, Regel für „in Kraft“) bleibt offen; die
  Leitung kann eine Freigabe über die API zurücknehmen, die Oberfläche bietet es nicht an.

## Nachtrag Option C, Auslieferungswege (2026-12-12)

Prüfung aller Wege, auf denen ein Entwurfstag (nach heute, Monat nicht freigegeben) an Beschäftigte, Betriebsrat oder Kundenrolle
gehen könnte. Basis: `rel4/kandidat-1112`, Zweig `fertig/wp23-1212`.

| Weg | Beschäftigte vorher | jetzt |
|---|---|---|
| `GET /api/bestand`: `abweichungen`, `postenPlan`, `bereichsPlan`, `bereitschaft`, `funktionsPlan`, `objekte`, `unterschreitungen` | gefiltert (WP-23, 23b) | unverändert |
| `einsatzbereiche` (Tageszuordnung, eigene Einträge) | Entwurfstage gingen hinaus | gefiltert (`eigenOhneEntwurf`) |
| `ausschreibungen`: eigene Vergabe (`vergebenAn`, `vergebenZeit`) | ging hinaus (N1, offen) | am Entwurfstag `null` |
| `sondereinsaetze` (eigene Zuteilung) | ging hinaus (N1, offen) | Entwurfstage fehlen (ohne gültiges `datum` unverändert) |
| `nachrichten` mit Tag eines Entwurfs oder Planmitteilung ohne Veröffentlichungsbezug (Freigabemodell) | gingen in der Sicht hinaus (nur Push/Mail waren gesperrt) | gefiltert, Regel `betrifftEntwurf` wie Zustellung |
| Kalender-Feed, `bestand/teile`, `bestand/monat`, Fenster, vom Server gerechneter Dienst | auf der Sicht gerechnet | unverändert (bereits dicht); Entscheidung jetzt zentral `entwurfVerbergenFuer` |
| Push/Mail | allgemeiner Text ohne Tag/Dienst, Entwurfstage übersprungen | unverändert |
| Selbstauskunft, Export, Sicherung | eigene Daten bzw. Leitung (Beschluss 04.12.2026 Nr. 4) | unverändert |
| `rotationen` (eigene Einträge) | nicht gefiltert | unverändert; am Code geprüft, kein Entwurfsinhalt (siehe unten) |

**Rotationen (Prüfung 2026-12-12).** Die Einträge sind Zuordnungen zur Organisationseinheit über einen Zeitraum (wie eine
künftige `zugehoerigkeit`): Sie gehören zu keinem Monatsplan, kennen keinen Entwurfsstand und gelten mit dem Speichern.
Einziger Pflegeweg ist die Rotationsmaske der Leitung (`rotation-pflege.js`). In der Sicht für Beschäftigte ändert eine
Rotation nur das Feld `rotationen` (eigene Einträge, RECHTEMATRIX „Rotationen“); `abweichungen`, `einsatzbereiche` und die
Zugehörigkeit bleiben gleich, die Überlagerung (`betriebMitEinsatz`) wirkt nur für Schichtverantwortung und Schreibgrenzen.
Keine Codeänderung. Die tagesgenaue Sicht (RO-3) ist davon unberührt.

**Betriebsrat.** `BR_ENTWURF_VERBERGEN = false` (`planfreigabe.mjs`): bis zur Rechtsentscheidung (H-32, Mitbestimmung
§ 87 BetrVG) unverändert. Mit `true` gilt für ihn dieselbe Regel in Sicht (`abweichungen`, `einsatzbereiche`,
`unterschreitungen`, `aenderungen`, Vergabe), `sichtEntwuerfe`, Kalender-Feed, vom Server gerechneten Dienst und
Betriebsrat-Auswertung. Keine Umgebungsvariable.
**Kundenrolle** (Altrolle, Vollschreibweg) plant selbst und sieht den Entwurf (Vorlage 2.7).

Tests: `pruefungen/wp23-option-c.test.js` (15, in `pruefung:entwuerfe`), feste Uhr. Gegen den Stand ohne Änderung 9 von 15 rot
(je Weg); angepasst und begründet: `rechtematrix.test.js` (eigene Vergabe und Sondereinsatz am Entwurfstag jetzt nicht mehr
sichtbar, vergangener Sondereinsatz als Gegenprobe), `kalender-feed-live.test.js` (Quellprüfung nennt `entwurfVerbergenFuer`).
