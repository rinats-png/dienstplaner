# WP-I24 Teil 1 — F15 Änderungsübersicht (deterministisch, Schalter aus)

Stand: Teil 1 implementiert und lokal getestet. Nicht integriert, nicht auf Staging geprüft, nicht fachlich freigegeben.
Echte Modellaufrufe mit Personendaten bleiben hinter E-25/E-26; es gibt in diesem Stand **keinen** Modellaufruf.

## Was es ist

Die Liste „Was hat sich im Plan zwischen zwei Ständen geändert" je Person und Tag: neu eingeplant, geändert
(anderer Dienst oder geänderte Dienstzeiten), nicht mehr eingeplant. Reine Rechnung, kein Sprachmodell.

| Teil | Datei |
|---|---|
| Vergleich (rein) | `server/lib/engine/aenderungen.mjs` (`planAenderungen`) |
| Serverseitiger Kern (Schalter, Rolle, Freigabe, Sicht, Ausgabe) | `server/lib/intelligence/funktionen/aenderungsuebersicht.mjs` (`aenderungsuebersicht`) |
| Ansicht für Planung/Leitung (nicht eingehängt) | `src/ansichten/intelligence/Aenderungsuebersicht.jsx` |
| Tests | `pruefungen/intelligence-aenderungsuebersicht.test.js` (läuft in `pruefung:intelligence`) |

## Regeln (per Test belegt)

- **Schalter aus (Vorgabe):** wie das Gateway `gatewayAn(schalter)`; beide Ebenen müssen `"an"` sein, sonst `KI_AUS`, bevor irgendetwas geladen wird.
- **Rollen** (Positivliste F15): nur `leitung` und `planer`. Betriebsrat, Betreiber, Schichtverantwortung, Kunde, Beschäftigte: `KI_ROLLE`, ohne dass ein Bestand geladen wird. Die Positivliste nennt für F15 keine Beschäftigten; ihr veröffentlichter Plan bleibt wie in `planfreigabe.mjs` unverändert, sie bekommen keine Änderungsübersicht und keine neue Berechtigung.
- **Sicht:** beide Stände nur über `bestandFuerRolle` (Rollensicht). Die Planung hat die Rechte der Planung (alle Einheiten des Betriebs); die Bereichsgrenze der Schichtverantwortung greift hier nicht, weil sie F15 nicht auslösen darf.
- **Gesundheitsdaten:** Abwesenheiten (und damit Krankmeldungen, Gründe, Notizen) werden für den Vergleich ausgeblendet; eine Abwesenheit ist nie eine Planänderung. Belegt durch exakte Ereignislisten (Ergebnis mit Abwesenheiten gleich Ergebnis ohne) und durch Mutationsprüfung: wird die Ausblendung entfernt, schlagen drei Tests an. Ausgegeben werden nur Kennung, Name aus der Sicht, Art, Tag, Dienstkurzname, Dienstzeiten, Entwurfskennzeichen.
- **Entwurf:** Tage nach heute in nicht freigegebenen Monaten tragen `entwurf: true` (`istEntwurfstag`).
- **Begrenzung:** Zeitraum höchstens 62 Tage, höchstens 400 Personen je Stand, höchstens 5000 Ereignisse (dann `gekuerzt`).
- **Anfrage:** nur `{ zeitraum: { von, bis } }`; Rolle, Raum, Betrieb kommen aus der Sitzung.
- **Zusammenfassungstext:** in diesem Stand immer „nicht verfügbar" (`zusammenfassung.verfuegbar === false`); kein Gateway-, kein Anbieteraufruf: die Funktion nimmt kein Gateway entgegen und importiert keines (Quelltext- und Importprüfung im Test, kein Spy). Die Ansicht behauptet keine KI.
- Keine neue Route, kein neues Recht: `RECHTEMATRIX.md` und das Routeninventar bleiben unverändert.

## Offene Fragen (Produktentscheidung nötig)

1. **Vergleichsstand „seit deinem letzten Besuch":** Wo wird der Planstand je Nutzer gespeichert (Schnappschuss je Person und Monat, Aufbewahrung, Löschfrist, Sicherungsklasse)? Ohne Speicher liefert der Kern `kein_vergleich`. Alternativ der Änderungsjournal `m.aenderungen`: dessen Zeitstempel ist ein Ortszeit-Text (`toLocaleString`), nicht sortierbar.
2. **HTTP-Weg:** Der Gateway-Weg `/ki` ist nicht eingehängt. Der Kern ist eine Funktion; eine Route braucht Einhängung in `server/funktionen/`, Eintrag in `RECHTEMATRIX.md`, Routeninventar und Betreiberfreigabe.
3. **Beschäftigte:** Eigene Änderungen für Beschäftigte sind in der Positivliste nicht vorgesehen. Wenn gewünscht: eigene Funktion mit Rolle `mitarbeiter`, nur veröffentlichte Monate, nur eigene Person.
4. **Textzusammenfassung:** Gateway-Funktion F15 (Schema, Prompt, Prüfer, Klasse C, nachts) fehlt; `aenderung.art` wird vom Rechenkern (`rechenkern.mjs`) noch nicht geliefert, dafür braucht er den Vergleichsstand.
5. **Entwurfstage:** Sollen Änderungen in nicht freigegebenen Monaten für die Planung gezeigt werden (jetzt ja, gekennzeichnet)?
6. **Personen nur in einem Stand** (Ein-/Austritt): jetzt nicht verglichen, nur gezählt (`ohneVergleich`).
7. **Grenze 400 Personen:** Überschreitet ein Stand sie, scheitert der ganze Aufruf mit `KI_EINGABE` statt zu kürzen. Produktfrage: kürzen, nach Einheit aufteilen oder Grenze anheben?
8. **"Planer nur eigener Bereich"** (Plan-Zeile I24): Die Planung sieht über die Rechte den ganzen Betrieb (`plan.view.all`); nur die Schichtverantwortung ist auf den Bereich begrenzt und darf F15 nicht auslösen. Soll die Planung hier enger geführt werden?

---

# WP-I24 Rest — Ablage, Weg, Sicht für Beschäftigte, Gateway-Text, `aenderung.art`, Oberfläche

Stand: implementiert und lokal getestet (gegen die Attrappe; kein Live-Anbieter, keine externen Aufrufe). Nicht integriert, nicht auf Staging
geprüft, nicht produktiv. In der Produktion AUS: der neue Weg antwortet 404, solange die Konstante `AENDERUNGEN_AN` im Code `false` ist (Vorgabe).

| Teil | Datei |
|---|---|
| Zellenschnappschuss (je Person und Tag nur die Dienstart-Kennung) | `server/lib/engine/aenderungen.mjs` (`planZellen`, `zellenVergleichen`, `zellenGueltig`; `planAenderungen` rechnet jetzt darüber, gleiche Ausgabe) |
| Ablage „seit letztem Besuch“ (je Raum und Person) | `server/lib/aenderungsstand.mjs`, Schlüssel `aenderungsstand:<raum>:<person>`; Löschung mit dem Raum in `server/lib/raumloeschung.mjs` |
| Kern: Ablage-Vergleich, Sicht für Beschäftigte, optionaler Text | `server/lib/intelligence/funktionen/aenderungsuebersicht.mjs` (`aenderungsuebersicht`, `meineAenderungen`, `aenderungsstandErzeugen`) |
| Vergleichsstand im Lauf (für den Gateway-Text) | `server/lib/intelligence/funktionen/aenderungs-kontext.mjs` |
| `aenderung.art` im Rechenkern | `server/lib/engine/rechenkern.mjs` (Option `vergleich`, Obergrenze 200 Fakten) |
| Weg | `server/funktionen/planaenderungen.mjs`: `GET /api/planaenderungen/status`, `POST /api/planaenderungen`, `POST /api/planaenderungen/gesehen` |
| Schalter (erste Ebene) | Konstante `AENDERUNGEN_AN` in `server/funktionen/planaenderungen.mjs`, Vorgabe `false`, nach dem Muster von `ENTWURFSMODELL_AN`/`PLANER_AN`: nicht über die Umgebung schaltbar, keine neue Umgebungsvariable; nur die Prüfungen schalten über den Parameter `an` von `planaenderungenBehandeln` |
| Oberfläche | `src/ansichten/intelligence/Aenderungsuebersicht.jsx` (`MeineAenderungen`, `AenderungenKarte`), eingehängt in `src/ansichten/prioritaeten.jsx`; Abrufe in `src/speicher.js` |
| Tests | `intelligence-aenderungsuebersicht-rest.test.js`, `intelligence-aenderungen-http.test.js`, `intelligence-aenderungen-ui.test.js`; Anpassungen in `intelligence-aenderungsuebersicht.test.js`, `aufraeumen.test.js`, `routen-inventar.test.js` (`w71-schalter-ausnahmen.test.js` bleibt unverändert: es gibt keine neue Umgebungsvariable) |

## Regeln (per Test belegt)

- **Zwei Ebenen, beide serverseitig:** Konstante `AENDERUNGEN_AN` (Vorgabe aus, 404 an allen drei Wegen, auch mit Umgebungswert) und Betrieb (`kiBetriebsEntscheidung` für F15: Hauptschalter, Pause, Betriebsratsfrage, Funktionsschalter). Fehlt die Freigabe, meldet `status` `verfuegbar: false`, Liste und „gesehen“ 404. Der Betriebszustand wird bei jeder Anfrage gelesen.
- **Rollen:** Leitung und Planung: Planungssicht; Beschäftigte (wirksame Rolle `mitarbeiter`): nur die eigene Sicht. Schichtverantwortung, Betriebsrat, Betreiber, Kunde, Demo, Sicherungs-/Intelligence-/Platzhalterkonten und Zugänge ohne Person: 403. Maßgeblich ist die wirksame Rolle der Person im Betrieb, nicht die des Zugangscodes (ein Zugangscode „Leitung“ für eine Beschäftigte ergibt die eigene Sicht).
- **Sicht für Beschäftigte:** nur die eigene Person (Der Server reduziert den Bestand auf sie; die Sicht der Rolle enthält sonst den ganzen Plan). Nur veröffentlichte Tage (Entwurfstage sind leer, auch im abgelegten Stand). Keine Namen, keine Abwesenheiten oder Gründe, keine fremden Kennungen, kein Modelltext, kein Gateway-Aufruf. Der abgelegte Stand der Beschäftigten enthält nur ihre Person; ein untergeschobener Stand mit fremden Personen verrät nichts, weil nur die eigene Person verglichen wird.
- **Mandantentrennung:** die Anfrage trägt nur den Zeitraum (jedes weitere Feld ist 400). Der Stand liegt je Raum und Person; er trägt Raum, Person, Betrieb, Art und Zeit und gilt nur, wenn alle zur Anfrage passen. Umkopierte oder manipulierte Einträge (andere Art, anderer Betrieb, Raum oder Person, abgelaufen, aus der Zukunft, beschädigt) gelten als kein Stand (`kein_vergleich`).
- **Datensparsamkeit der Ablage:** nur Kennung, Tag, Dienstart-Kennung und Kurzdaten der Dienstarten; keine Namen, keine Abwesenheiten. Aufbewahrung 60 Tage: danach gilt ein Eintrag beim Lesen als nicht vorhanden; gelöscht wird er vom täglichen Aufräumlauf (`server/lib/aufraeumen.mjs` ruft `standBereinigen`; im Vermerk nur Anzahlen unter `aenderungsstand`, ein Lesefehler löscht nie). Höchstens 30000 Zellen.
- **Gateway-Text (nur Planung):** optional, nur wenn Änderungen vorliegen und ein Gateway übergeben ist; Antwort ohne Kennzeichnung oder jeder Fehler ergibt „nicht verfügbar“, die Liste bleibt gleich. Gegen die Attrappe geprüft (Faktenpaket mit `aenderung.art`, Alias statt Kennungen, keine Namen). Der Weg übergibt im Server derzeit KEIN Gateway (Live-Anbindung gesperrt); der Text bleibt dort „nicht verfügbar“.
- **`aenderung.art`:** Fakten je Person und Tag (neu, geändert, entfernt); Abwesenheiten sind nie eine Änderung; nur mit Vergleichsstand; deckt er den Zeitraum nicht, ist es „nicht berechenbar“; Gegenrechnung bestätigt.
- **Grenzen:** Rumpf höchstens 1 KiB, Häufigkeitsgrenze 30 je Minute und Person, Zeitraum höchstens 62 Tage, Herkunftsprüfung.
- **„Gesehen“ nur für die gezeigte Liste:** die Liste trägt einen Abdruck (`stand`) der Zellen, auf denen sie beruht; `gesehen` verlangt ihn und legt nur ab, wenn der Plan der Person noch genau diesem Abdruck entspricht, sonst 409 (nichts abgelegt). So wird nie etwas als gesehen markiert, was die Person nicht gezeigt bekam. Die Oberfläche lädt nach 200 und 409 neu und sagt jedes Ergebnis (auch 422, 429, Fehler) über einen Statusbereich an.
- **Texte:** „zuletzt als gesehen markiert“ statt „letzter Besuch“; die Oberfläche nennt den Vergleichsstand (`seit`) und, wenn er nur einen Teil des Zeitraums deckt, den verglichenen Zeitraum; der Ersatztext sagt nicht mehr „vollständig“.
- **Oberfläche:** zeigt nichts, solange der Server nicht `verfuegbar: true` meldet (auch kein Platzhalter); kein Wort „KI“; Texte nur als Text.

## Konservative Annahmen (Produktentscheidung fehlte)

1. Beschäftigte sehen nur ihre eigenen, veröffentlichten Änderungen, ohne Textzusammenfassung. Sie fallen unter dieselben zwei Schalterebenen wie die Planung (Betrieb muss F15 freigegeben haben).
2. Betriebsrat, Schichtverantwortung, Kunde und Demo sind ausgeschlossen (Positivliste unverändert).
3. Der Vergleichsstand ist der Stand beim letzten „Gesehen“ der Person, 60 Tage gültig, ein Eintrag je Person (kein Verlauf).
4. Der Weg heißt `/api/planaenderungen` und nicht `/api/ki/…`: die Wächtertests der Auslieferung (Startzeile ohne „ki“, Gateway nicht im Servergraphen) erzwingen das. Die Positivliste ist unverändert.
5. Der Zeitraum der Karte ist heute bis in vier Wochen.

## Offen

- Löschung einer Person: ihr Stand (`aenderungsstand:<raum>:<person>`) wird mit dem Raum gelöscht und verfällt sonst nach 60 Tagen. Ein Abräumen bei der Löschung einer einzelnen Person ist nicht verdrahtet: es gibt keine zentrale Stelle für die Personenlöschung (Löschlauf anonymisiert im Bestand, Konten werden getrennt entfernt); das ist nicht klein und bleibt offen. Der Stand enthält nur Kennungen und Dienstart-Kennungen, keine Namen.
- Auskunft (Art. 15): umgesetzt (S3). Die Selbstauskunft enthält `aenderungsstand` { art, gemerktAm, loeschtSpaetestensAm } (keine Zellen), nur für die eigene Person und nur, wenn ein gültiger Eintrag vorliegt (`standFuerAuskunft`, Test `pruefungen/wp-i24-auskunft.test.js`); Format-Fassung unverändert, da das Feld sonst fehlt. `standFuerAuskunft` prüft Raum, Person, Betrieb (Mandant), Art und Fassung des Eintrags, nicht nur den Schlüssel; die Leitungsauskunft enthält den Stand nie (Test: Handler `?person=` mit vorhandenem Eintrag, Mutationsprobe der Prüfungen belegt). `zwecke` nennt die Änderungsübersicht nur, wenn der Stand in der Auskunft steht; der Hinweis der Leitungsauskunft benennt, dass die Änderungsübersicht nur die Person selbst sieht. Bei Art „eigen“ fehlen die eigenen Dienstkennungen des Stands bewusst: sie stehen ohnehin im Plan der Auskunft. Bekannt: ein Lesefehler der Ablage beim Stand lässt das Feld ohne Lückenvermerk weg (`.catch(() => null)` wie bei den übrigen Zusatzfeldern der Selbstauskunft; ein einheitlicher Lückenvermerk je Feld wäre ein neues Muster und ist nicht verdrahtet). Der Export der Leitung enthält den Stand weiterhin nicht. Rechtstexte, Löschkonzept und Verzeichnis (siehe Auflagen) bleiben offen.
- Kein Nachtlauf (Klasse C), kein Gateway im Server verdrahtet (Live-Anbindung gesperrt).

## Vor einer Aktivierung (Auflagen, nicht umgesetzt)

- **Auskunft (Art. 15):** Der Stand ist eine personenbezogene Verhaltensangabe (`am` = wann die Person den Plan zuletzt angesehen hat; dazu die Dienstkennungen ihres Plans). Die Datenauskunft (`server/lib/auskunft.mjs`, Aufruf in `daten.mjs`) enthält ihn noch nicht. Das Nachrüsten berührt das gepinnte Auskunftsformat und ist nicht klein. Vor der Aktivierung nötig: Auskunft um den eigenen Eintrag (`aenderungsstand:<raum>:<person>`, nur `am` und Art) erweitern oder die Auskunftsaussage (Löschkonzept, Verzeichnis der Verarbeitungstätigkeiten, Datenschutzhinweis) ausdrücklich darauf abstimmen. Rechtstexte sind hier nicht verändert.
- **Löschkonzept / Verzeichnis / Hinweis:** Zweck (Änderungsübersicht), Kategorien (Personenkennung, Tag, Dienstkennung, Zeit des Merkens), Frist (60 Tage, danach Löschung im täglichen Lauf) und Löschwege (Raumlöschung, Aufräumlauf) eintragen. Bei der Löschung einer einzelnen Person bleibt ihr Eintrag bis zu 60 Tage (bis zum Aufräumlauf) liegen; die Restfrist ist im Löschkonzept auszuweisen oder das Abräumen bei der Personenlöschung nachzurüsten (keine zentrale Stelle, nicht klein).
- **Hinweise aus dem Review (Inhalt von N3 bis N5 lag dieser Arbeit nicht im Wortlaut vor; hier stehen die bekannten Einschränkungen):** ein Eintrag je Person, nicht je Gerät (zwei Geräte teilen den Stand; „Gesehen“ auf dem einen gilt für das andere); die Liste berechnet die Zellen je Anfrage zweimal (Liste und Abdruck), bei 400 Personen und 62 Tagen noch im Rahmen, aber bei Lastprüfung zu beobachten; die Karte fragt einen festen Zeitraum von 28 Tagen ab, Änderungen weiter in der Zukunft erscheinen erst, wenn sie in den Zeitraum rücken; kein Verlauf („was war vorletztes Mal“); Text nur für die Planung und derzeit „nicht verfügbar“. Vor der Aktivierung gegen den Wortlaut von N3 bis N5 abgleichen.

## Nachtrag 2026-12-12 — Abräumen des Standes bei Löschung oder Anonymisierung einer einzelnen Person

Die Aussage oben („nicht verdrahtet, keine zentrale Stelle“) ist überholt. Die Stellen, an denen eine Person aus dem Betrieb verschwindet oder anonymisiert wird, sind dieselben, an denen schon die Mailbestätigung (E-9) und die Zustellreste (WP-30) abgeräumt werden; dort steht jetzt auch `standEntfernen` (`server/lib/aenderungsstand.mjs`):

- Speichern des Bestands (`server/funktionen/daten.mjs`): Person anonymisiert (neben `bestaetigungEntfernen`) und Person entfernt (neben `personBereinigen`).
- Datenschutzlauf (`server/lib/datenschutzlauf.mjs`): Person durch den Löschlauf anonymisiert.
- `standEntfernen(store, raum, person, betrieb)` löscht nur den Eintrag dieses Betriebs oder einen unlesbaren; ein Eintrag mit gleicher Personenkennung in einem anderen Betrieb desselben Raums bleibt. Ein Ablagefehler hält die Löschung der Person nicht auf (Rückgabe `false`, der tägliche Aufräumlauf fängt den Rest, spätestens nach 60 Tagen).
- Tests: `wp-i24-auskunft.test.js` (3 neue, Einheit und Verdrahtung), `dsgvo-server.test.js` (Löschlauf über `datenschutzLauf`; Mutation „Aufruf entfernt“: Test rot). Der Weg über das Speichern des Bestands in `daten.mjs` ist nur über die Quelltextprobe (zwei Aufrufstellen) belegt, nicht durch einen Lauf der Speicherroute.

Weiter offen und nicht technisch: Einträge in Löschkonzept, Verzeichnis der Verarbeitungstätigkeiten und Datenschutzhinweis (`rechtliches/loeschkonzept.md`, `verarbeitungsverzeichnis.md`, `datenschutz.md`; Rechtstexte, Betreiber-/Rechtsentscheidung; Inhalt: Zweck Änderungsübersicht, Kategorien Personenkennung/Tag/Dienstkennung/Zeit des Merkens, Frist 60 Tage, Löschwege Aufräumlauf, Raumlöschung, Personenlöschung und Anonymisierung), Gateway-Text im Server (Live-Anbindung gesperrt, E-25), Aktivierung (`AENDERUNGEN_AN`, Betreiber) und Plan-Freigabe E-21i.
