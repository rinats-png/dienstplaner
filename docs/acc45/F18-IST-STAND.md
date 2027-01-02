# F18: Lesezugriffe des Betriebsrats, Ist-Stand (W170)

Die Betreiberentscheidung F18 lautet: Fachliche Lesezugriffe des Betriebsrats werden nicht routinemäßig personenbezogen
protokolliert, vor allem nicht so, dass die Leitung es einsehen kann. Technische Sicherheitsprotokolle, fehlgeschlagene
Zugriffe und die Missbrauchserkennung bleiben bestehen, getrennt davon.

**Ergebnis:** Der heutige Stand verstößt nicht gegen F18. Es gab nichts zu beheben. Den Stand pinnt
`pruefungen/w170-f18-br-lesen.test.js` (`pruefung:br-auswertung`).

## 1. Was schreibt der Server beim Lesen des Betriebsrats?

| Lesezugriff | Spur (`centric-spur`) | Zähler und Bremsen | Sonst |
|---|---|---|---|
| `GET /api/bestand`: Plan, Personaleinsatz, Prüfungen und Module. Alles wird aus der Sicht der Rolle in der Oberfläche gerechnet (`daten.mjs:1790`) | nichts | Bremse `bestandlesen` je Person (`daten.mjs:1792`). Der Schlüssel `kennungPerson` ist ein gekürzter SHA-256 (`schutz.mjs:614`, `:23`), das Fenster 60 s (`schutz.mjs:403`). Dazu `lesen-raum` je Raum | kein Schreibvorgang beim Lesen |
| `GET /api/br-auswertung`, Erfolg oder „wird berechnet“ (`daten.mjs:1864`) | nichts | Bremse `auswertung` je Raum, 60 s (`daten.mjs:1865`, `schutz.mjs:410`) | siehe Abschnitt 4, `brist:` |
| `GET /api/br-auswertung`, Absage an eine andere Rolle | `lesen · abgewiesen · Auswertung Betriebsrat, Rolle …` mit Rolle und Person der abgewiesenen Sitzung (`daten.mjs:1868`) | wie oben | gilt als fehlgeschlagener Zugriff und bleibt |
| `GET /api/auskunft`, eigene Auskunft nach Art. 15 (`daten.mjs:4823`) | `auskunft · erfolg · selbst · Person <id>` (`daten.mjs:4878`) | Bremse `auskunft`, eine Stunde (`schutz.mjs:458`) | Das ist ein Datenschutzvorgang der Person, kein fachliches Lesen |
| CSV-Export der Auswertung | nichts | – | entsteht im Browser aus derselben Antwort |
| Anmeldung | `anmelden`/`anmelden-konto` (Sicherheitsprotokoll) und `letzteAnmeldung` am Konto (`accounts.mjs:780`) | Anmeldebremsen | technisch; misst keine Lesezugriffe |
| Sitzung | – | Aktivität `zuletzt` der Sitzung für die Ruhezeit (`accountsitzungen.mjs:363`) | technisch; die Leitung hat keinen Weg dahin |

Ein Zugriffsprotokoll je Anfrage gibt es nicht. `server.mjs` zählt nur Fehler mit Status 5xx und das ohne Person
(`server.mjs:569`). Die Zähler in `/gesund` (`5xx`, `unlesbar` usw.) kennen keine Person.

## 2. Wer kann es lesen?

- **Leitung:** keine Zeile der Spur.
  - Einzige Leser der Spur sind die Betreiber-Lage und die eigene Auskunft (vom Test gepinnt).
  - In der Auskunft, die die Leitung über eine andere Person erstellt (`AUSKUNFT_FUER_ANDERE`, `auskunft.mjs:83`), steht
    kein Protokoll. `protokollZurPerson` läuft nur im Zweig `selbst` (`daten.mjs:4856–4858`).
- **Person selbst:** In der eigenen Auskunft stehen ihre eigenen Zeilen der letzten 30 Tage (`auskunft.mjs:385`). Dazu
  kommen Auskünfte, die die Leitung über sie erstellt hat, nur mit Zeit, Art und Rolle (`auskunft.mjs:414`).
- **Betreiber:** Die Lage (`lage.mjs:30`, `:71`) liest nur die Arten der Liste in `spurLesen` (`schutz.mjs:1370`). `lesen`
  und `auskunft` gehören **nicht** dazu. Was sie zeigt, erscheint ohne Personenkennung, Tage und Uhrzeiten
  (`spurFuerBetreiber`, `schutz.mjs:1404`).
- **Export und Vollausgabe:** enthalten den Bestand. Die Spur liegt in einer eigenen Ablage (`centric-spur`) und gehört
  nicht dazu. In der Sicherung des Servers (restic) liegt sie mit dem Datenordner. Lesen kann sie dort nur der Betreiber
  im Wiederherstellungsfall.

## 3. Aufbewahrung

- Spur: 30 Tage (`SPUR_TAGE`, `schutz.mjs:1293`). `spurAufraeumen` (`schutz.mjs:1423`) entfernt ältere Tage. Die
  Auskunft liest dasselbe Fenster (`PROTOKOLL_TAGE`, `auskunft.mjs:86`).
- Bremsen: nur für die Dauer ihres Fensters (60 s, bei `auskunft` eine Stunde).
- Sitzungsaktivität: endet mit der Sitzung.

## 4. Hinweise, kein Verstoß

- **`brist:`** (`br-auswertung.mjs:316`): Beim ersten Rechnen eines Monats wird das Ist eingefroren. Gespeichert wird es
  mit `am`, dem Zeitpunkt dieses ersten Rechnens, je Raum, Betrieb und Monat und ohne Person. Daraus lässt sich nur
  ablesen, dass die Auswertung des Monats irgendwann zum ersten Mal abgerufen wurde. Die Leitung erreicht den Wert nicht.
  Er dient dem Schutz vor Differenzbildung (WP-27b) und wird mit dem Raum gelöscht. Hat ein Betriebsrat nur ein
  Mitglied, ist `am` mittelbar einer Person zuzuordnen. **Umgesetzt (F38, W187):** Neue Rahmen tragen `am` nur noch als
  Monat (`JJJJ-MM`), ohne Schalter, da es keinen Leser gibt. Ältere Rahmen mit vollem Zeitstempel werden beim nächsten
  Lesen einmalig vergröbert (F38-Nachtrag, Weg 1): unter der Raumsperre, nur solange der Raum besteht, die Zeilen bytegleich,
  nur `am` wird zu `JJJJ-MM`. Ein unlesbares oder fehlendes `am` bleibt unberührt. Scheitert das Zurückschreiben (Sperre
  länger als 1 s belegt, Ablagefehler), rechnet die Auswertung unverändert weiter, ohne Fehler für den Nutzer; das nächste
  Lesen versucht es erneut. Nie gelesene Altrahmen verschwinden mit dem gezielten Aufräumen (`BR_AUFRAEUMEN_MONATE`) oder
  mit dem Raum.
  Sicherheitsprotokolle sind davon nicht berührt.
- **Fehlgeschlagene Zugriffe** (`lesen · abgewiesen`, `auskunft · abgewiesen`): Sie tragen Rolle und Person der
  abgewiesenen Sitzung. F18 lässt sie ausdrücklich zu. Die Leitung kann sie nicht lesen.
