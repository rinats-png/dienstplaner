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
3. **Weitere Schreibwege.** Nicht erfasst: Segmente außer `kern:einstellungen` (Monats-, Stempel-, Abschlussscherben), Stempelschreiben, Korrekturanträge, Löschlauf, Import. Die Entscheidung für Variante C bräuchte je Scherbenart einen Fall.
4. **Fehl- und Konfliktwege.** 409 (Etag/Basis veraltet), Teilweg mit mehreren Segmenten gleichzeitig, Größenobergrenzen, abgebrochene Schreibvorgänge.
5. **Weitere Rollen.** Betreiber, Kundenrolle, Sicherungssitzung und die Zugangsarten „Konto“ und „Zugangscode“ als getrennte Fälle.
6. **Schalterkombinationen.** Nur F32 ist als zweite Stufe geführt; weitere Schalter (Verträge, Dienstarten, Entwurfsmodell) sind nicht als Zeilen der Basis geführt.
7. **Hash statt Klartext.** Ein Unterschied wird als Abweichung eines Fall/Weges gemeldet, nicht als Feldunterschied; zur Ursachensuche muss der Fall mit Klartextausgabe lokal wiederholt werden.
