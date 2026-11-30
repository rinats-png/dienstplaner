# WP-22 — Fachprüfungen auf dem Server: Nachweis

Branch `acc45/rules/wp22-fachpruefungen-server`, nachgezogen auf `acc45/rules/wp11-regelregister` (948a4ba: U1,
Einwilligung MuSchG, M1/M2/N1, Nachprüfung 9717ddf). Stand nach Review WP-22 (B1–B4) und den Nutzerentscheidungen
vom 3. November 2026 (Planung behält die Einrichtung; lange Dienste automatisch erlaubt).

## Was umgesetzt ist

**Eine Prüflogik.** Die Prüfung einer Einteilung steht in `server/lib/fachpruefung.mjs` (`einteilungsBefunde`).
Oberfläche (`hindernisBefunde` in `src/App.jsx`, mit `personTag` und `besetzung`) und Server
(`server/lib/schutzdurchsetzung.mjs`, eigene Planrechnung aus Abweichungen, Schichtfolge, Teilzeit und Abwesenheiten)
rufen dieselbe Funktion; darin die eine Schutzprüfung `schutzEinsatz`. Das Regelwerk liegt in `server/lib/regelwerk.mjs`,
`src/regelwerk.js` reicht es weiter. Planrechnung, Nachtfenster, Nachweise und Ruhezeitstufe nimmt die Oberfläche von dort.

**Geprüfte Regeln** (Stufe und `sperrt` aus `BEFUND_KATALOG`, `server/lib/bestaetigungen.mjs`):

| Regel | Katalog | Server |
|---|---|---|
| nicht im Bestand, harte Schutzregel, keine Nacht, kein Alleindienst, Höchstzahl je Woche, gesetzliche Qualifikation, Einweisung, Ruhezeit unter 11 h | `bestand`, `schutz`, `keineNacht`, `keinAlleindienst`, `maxDiensteWoche`, `qualifikationGesetzlich`, `kompetenz`, `ruhezeitGesetz` | sperrt (403) |
| weiche Schutzregel, betriebliche Qualifikation, Ruhezeit unter der Vorgabe des Betriebs, Mindestbesetzung | `schutzWeich`, `qualifikationBetrieblich`, `ruhezeitBetrieb`, `untergrenze` | Bestätigung im selben Speichervorgang, sonst 409 |
| Dienst über zehn Stunden | `tagesgrenze` (Hinweis) | nichts — Nutzerentscheidung, § 7 ArbZG verantwortet der Betrieb |

Rufbereitschaft (`form: "ruf"`, `ruhezeitNeutral`) ist keine Arbeitszeit: kein Befund über zehn Stunden, keine
Ruhezeitprüfung zu oder von ihr. Tatsächliche Einsätze aus der Rufbereitschaft kennt die Planung nicht (Grenze).

**Nur neue Befunde, ausdrücklich und mittelbar.** Mittelbar bei Änderungen an Dienstarten, Schichtfolge, Anker,
Einheiten und Personen (neu angelegt, Zugehörigkeit, Springer, Schichtdienst, Teilzeit, Wochenstunden, Ein-/Austritt,
Status, Schutzangaben) — 120 Tage, nur Einteilungen, an denen sich etwas geändert haben kann.

**Gelöschte Abweichungen und aufgehobene Abwesenheiten (B-H5, 2026-11-19).** Wird eine Abweichung ab heute
gelöscht, gilt am Tag wieder der Dienst aus der Schichtfolge; der Server prüft ihn wie einen gesetzten (dieselben
Antworten 403/409, Partner für „kein Alleindienst“, Mindestbesetzung, Bereich der Schichtverantwortung). Ebenso die
Tage ab heute bis zum Ende des Horizonts, die eine gelöschte, verkürzte oder aufgehobene Abwesenheit wieder
dienstpflichtig macht (höchstens `ABWESENHEIT_TAGE_MAX` = 2 000 je Übermittlung, sonst Absage). Das ist eine bewusste Mengensperre
(Kategorie B), die auch ohne Befund greift: Betriebsferien von 150 Personen × 14 Tagen auf einmal aufheben ergibt
2 100 Tage und damit 403 „bitte in kleineren Schritten“. Vergangene Tage
nicht: Löschlauf und Aufbewahrung bleiben frei. Altbestände bleiben unverändert; nur neue Befunde zählen.

**Schutzangaben immer speichern (Nachprüfung 9717ddf, M2).** Ändern sich nur Mutterschutz, Einwilligung,
Geburtsdatum (oder Schwerbehinderung, Vorsorge) einer Person, wird gespeichert; bestehende widersprechende
Einteilungen kommen als Konflikt zurück und Planung und Leitung bekommen eine dringende, neutrale Mitteilung. Neue
widersprechende Einteilungen bleiben gesperrt.

**Bestätigung (Review B1).** Je Einteilung (Person, Tag, Regel) oder — für Planung, Leitung und Kundenrolle — als
Sammelbestätigung je Regel, Einheit und Zeitraum (`art: "sammel"`). Der Server zählt, wie viele Einteilungen sie deckt
(`anzahl`); sie zählt gegen die Grenzen 50/200/5000 wie ein Eintrag; der Betriebsrat sieht die gedeckte Anzahl in den
Zählwerten. Die 409 liefert `sammelVorschlag`; die Oberfläche bietet ab elf Einteilungen „Gesammelt bestätigen“ an.
Sperrende Regeln lassen sich auch gesammelt nicht bestätigen; Schutzregeln (`schutz: true` im Katalog) nur einzeln; die Einheit ist Pflicht; der gespeicherte Zeitraum schrumpft auf die tatsächlich betroffenen Tage, eine Sammelbestätigung ohne Treffer wird nicht gespeichert (Review S1); die Schichtverantwortung sammelt nicht.

**Kein Block (Review B2).** Der Server prüft in Häppchen (`fachpruefungUebermittlungAsync`) — auch den Aufbau der Planrechnung (Verzeichnisse über Abweichungen) und die Durchläufe über Abweichungen —: höchstens 15 ms am Stück,
dann `setImmediate`; nach 8 s Abbruch mit 503 und dem Hinweis, die Strukturänderung in kleineren Schritten zu speichern. Strukturänderungen sind je Raum und Betrieb auf 10 je
Minute gebremst (429). Laufzeit und längster Block werden ohne Personenbezug protokolliert. Prüfungen und kleine
Bestände nutzen die synchrone Fassung derselben Rechnung (`fachpruefungUebermittlung`).

**Dienstarten (Review B3, Nutzerentscheidung).** Anlegen, ändern, löschen: Leitung, Kundenrolle und Planung
(`org.edit` oder `pattern.edit`) — die Planung behält die Einrichtung (Assistent, Zeiten, Mindestbesetzung,
Vorlagenzeiten, Checkliste). Alle anderen Rollen weist der Server ab (403). Ein Schalter „nur org.edit“ ist nach der
Entscheidung nicht nötig.

**Schichtverantwortung und fremde Bereiche (Review B4).** Der Server kennt ihren Schreibumfang (eigene Person,
eigener Bereich am Tag). Entsteht durch ihre Änderung ein Befund außerhalb davon, sperrt sie — ohne Person, Tag,
Regel oder Kennung aus dem fremden Bereich.

## Prüfungen

| Datei | Inhalt |
|---|---|
| `pruefungen/fachpruefung-server.test.js` | Qualifikation, Ruhezeit, lange Dienste und Rufbereitschaft, Mindestbesetzung, nur neue Befunde, mittelbar, fail-closed, neutrale Texte, Dienstarten je Rolle, Sammelbestätigung (B1), fremder Bereich (B4) |
| `pruefungen/fachpruefung-server.mjs` (HTTP) | Dienstarten (Planung 200, Leitung 200, Schichtverantwortung 403), sperrend 403, langer Dienst 200, warnend 409 → mit Bestätigung 200 (Wer/Zeit vom Server), Mutterschutz bei geplantem Nachtdienst gespeichert + Mitteilung, Schichtverantwortung 409 neutral |
| `pruefungen/nachpruefung-wp11.test.js` | WP-11-Nachprüfungen in WP-22-Semantik; Laufzeit (300 Personen < 300 ms; 2000/300 gemessen); B2: Event-Loop (`perf_hooks.monitorEventLoopDelay`), längster Block ≤ 50 ms, Zeitbudget, Bremse |
| `pruefungen/rechtematrix-zeilen.test.js` | Abschnitt 2: Dienstarten — MA, BR, SV abgewiesen oder wirkungslos; PL, LT, Kunde gespeichert |
| `pruefungen/fachpruefung-server.test.js` (Block B-H5) | gelöschte Abweichung: 403 Ruhezeit, 409/200 mit Bestätigung (auch in der Form der Oberfläche), Mutterschutz neutral, vor heute 200, Mindestbesetzung, kein Alleindienst, Schichtverantwortung und fremder Bereich; Abwesenheit verkürzt/gelöscht 403, vergangen 200, Obergrenze; feste Uhr. 10 von 16 Fällen rot ohne B-H5 (grün bleiben die „bleibt 200“-Fälle, das Orakel und die Uhr) |
| `pruefungen/b-h5-teilweg.test.js` | Voll-PUT und `POST /api/bestand/teile` geben bei gelöschter Abweichung dieselbe Antwort (403, 409/200, vor heute 200); 2 von 3 rot ohne B-H5 |

Rot → grün: gegen den WP-11-Stand ohne WP-22 sind die Regel-, Bestätigungs-, Datenschutz- und Rollenfälle rot
(erste Fassung: 12 von 18); die neuen Fälle zu B1–B4 sind ohne die jeweilige Änderung rot (Sammelbestätigung wird
abgewiesen, keine Async-Fassung/Bremse, fremde Kennungen in der 409). Die Testanpassungen „Planung → Leitung“ aus der
ersten Fassung sind zurückgenommen.

## Laufzeit

Strukturelle Änderung der Schichtfolge (ungünstigster Fall), warm, Minimum aus drei Läufen:

| Fall | lokal (Windows, belastet) | CI |
|---|---|---|
| 300 Personen, 121 Tage | 330–520 ms | **71,3 ms** warm, 136,9 ms kalt (20 520 Einteilungen) |
| 2 000 Personen, 300 geschützt, 20 000 Abweichungen | 1,5–2,5 s | 429,8 ms warm, 448,4 ms kalt (136 800 Einteilungen) — synchron gerechnet |
| Event-Loop bei 2 000 Personen (asynchron, wie der Server) | längster Block ≤ 50 ms | längste Verzögerung **23,7 ms**, längster Rechenblock 23 ms, gesamt 413 ms |

## Grenzen

- Posten und die Feiertagsanhebung der Mindestbesetzung rechnet nur die Oberfläche.
- Der Durchschnitt nach § 3 Satz 2 ArbZG wird nicht je Einteilung geprüft; lange Dienste sind nur ein Hinweis.
- Rufbereitschaft zählt nicht; tatsächliche Einsätze daraus kennt die Planung nicht.
- Dienste in Folge, Verfügbarkeit und Teilzeit-Wochentage bleiben Hinweise der Oberfläche.
- Aufgehobene Abwesenheiten nur 120 Tage voraus (B-H5); spätere Tage zeigt die Planprüfung.
- B-H5, Tage vor heute ausgenommen: Wer die Abweichung von **gestern** löscht, verändert damit auch die Ruhezeit zum
  Dienst von heute; das prüft der Server nicht.
- B-H5, Altbefund der Schichtfolge: Verletzt schon der Dienst aus der Schichtfolge eine Regel, geht „zurück zur
  Schichtfolge“ nicht (403). Ausweg: den Tag ausdrücklich auf „-“ oder einen anderen Dienst setzen.
- Die Oberfläche zeigt den Text einer 403 der Fachprüfung (`text`) nicht an: `src/speicher.js` wirft nur `fehler`,
  `fehlerart` macht daraus „nicht zulässig“. Folgepaket (Kategorie B), nicht Teil von B-H5.
- `/api/wiederherstellen` (nur Leitung) prüft seit P2-21 mit derselben Rechnung, sperrt aber nicht (Empfehlung B:
  Bericht mit Anzahl neuer Befunde je Regel in Antwort, Betriebs- und Serverprotokoll; ohne abgeschlossene Prüfung
  503, nichts zurückgespielt). Sperren wie beim Speichern bleibt Betreiberentscheidung (Entscheidungsliste P2-21, Option C).
- Mittelbar nur 120 Tage voraus. Ändern sich nur Vorgaben des Betriebs, prüft der Server bestehende Einteilungen nicht nach.
- Die Bremse für Strukturänderungen lebt im Speicher des einen Serverprozesses.

## Nachtrag 2026-11-29: Ruhezeit-Einstellung abgesichert (fail-closed)

**Befund (Review #621).** Die Einstellung `einstellungen.ruhezeit` (Stunden) senkte still die gesetzliche Grenze,
wenn sie unter 11 lag — ohne belegte Ausnahme (Grundlage, Voraussetzungen, Ausgleich). Fehlte sie oder war sie
ungültig, meldete die Planprüfung (`server/lib/engine/befunde.mjs`) **gar keinen** Ruhezeitbefund; mit `-1` auch die
Einsatzprüfung nicht. Nur der Verbessern-Prüfstand rechnete schon mit `max(11, Einstellung)`.

**Entscheidung (Betreiberentscheidung 2026-11-29).** Eine Rechnung `ruhezeitLage` / `ruhezeitWirksam` in
`server/lib/regelwerk.mjs` (dort jetzt auch `RUHEZEIT_GESETZ`, `fachpruefung.mjs` reicht beide weiter) für jede
Ruhezeitprüfung: Planprüfung (Befund), Einsatzprüfung (`ruhezeitStufe`, damit Server-Fachprüfung beim Speichern,
Planer-Prüfstand `nachpruefen`, Planungshilfen und Selbstplanung der Oberfläche), Verbessern-Prüfstand, Ersatzsuche
(Near-Miss-Spielraum), Ist-Zeit-Hinweise (`zeitregeln.mjs`), `ruhezeitVerletzt`, Schichtmuster-Prüfung (`fachlogik.js`),
Anzeige der Grenze in der Prüfansicht.

| Einstellung | wirksam | Hinweis im Befund |
|---|---|---|
| fehlt (`undefined`, `null`, leer) | 11 h | „Einstellung Ruhezeit fehlt; gesetzliche 11 h angewendet“ |
| nicht numerisch, nicht endlich, ≤ 0, **über 24** | 11 h | „Einstellung Ruhezeit [Wert h] ungültig; gesetzliche 11 h angewendet“ |
| unter 11 | 11 h | „Einstellung Ruhezeit <Wert> h unter 11 h; gesetzliche 11 h angewendet“ |
| 11 bis 24 | Einstellung | kein Zusatz (strenger darf der Betrieb sein) |

Obergrenze 24 h: Die tägliche Ruhezeit liegt zwischen zwei Arbeitstagen im 24-Stunden-Rhythmus; ein größerer Wert
ist ein Eingabefehler (etwa Minuten statt Stunden). Klemmen auf 24 würde eine Betriebsregel erfinden, die niemand
gesetzt hat, und jeden Dienst an Folgetagen als „Achtung“ melden; die gesetzliche Grenze gilt in beiden Fällen.
Der Hinweis hängt sachlich am Befundtext (ohne Namen oder personenbezogene Zusätze).

**Verhaltensänderung für Betriebe mit Einstellung unter 11 (oder fehlend/ungültig).** Ruhezeiten zwischen der
Einstellung und 11 h sind jetzt ein **Rechtsverstoß** (`ruhezeitGesetz`, sperrt): Die Server-Fachprüfung weist solche
Einteilungen mit 403 ab, Planprüfung, Planer und Verbessern melden sie, die Ersatzsuche schlägt solche Personen nicht
mehr direkt vor (Near-Miss mit Spielraum bis 11 h). Fehlte die Einstellung, erscheinen erstmals Ruhezeitbefunde in
der Planprüfung. Werte über 24 h gelten als 11 h (vorher: jede Ruhe darunter „Achtung“).

**Vor Produktivaktivierung ist eine gesonderte fachliche Prüfung nötig** (rechtlich/betrieblich erhebliche Änderung:
Betriebe, die bisher mit Einstellung 10 h planten, sehen neue sperrende Befunde). Belegte Ausnahmen (§ 5 Abs. 2,
§ 7 ArbZG, Tarif) samt Voraussetzungen und Ausgleich sind ein **eigenes Konzept**:
`docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md` (#625; E-A1…E-A5, R-1…R-10 FREIGABE OFFEN; keine Migrationsentscheidung
M1/M2/M3 in diesem Nachtrag).

**Prüfungen.** `pruefungen/ruhezeit-einstellung.test.js` (in `pruefung:fachpruefung`): Matrix der Einstellungen
(fehlt, leer, 0, −1, NaN, „abc“, ∞, 8, 10, 10,99, 11, 12, 24, 24,5, 100, 660), Gleichlauf derselben Schichtfolge
(Ruhe 8 / 10,5 / 11,5 / 12,5 h) durch Befund, Einsatzprüfung, Planer-Prüfstand, Verbessern und Ersatzsuche, Hinweistext,
Ist-Zeiten und `ruhezeitVerletzt`. Mutationen: Helfer als Identität 38 von 59 rot; `max` entfernt (Einstellung unter
11 wirkt) 11 rot; Obergrenze entfernt 5 rot; Planprüfung am Helfer vorbei 15 rot; Ersatzsuche mit alter Grenze 4 rot.

**Angepasste Tests (bewusst, altes Verhalten festgeschrieben).**
- `pruefungen/regelwerk.test.js` „berücksichtigt die verkürzte Ruhezeit der Pflege“: verlangte mit `ruhezeit: 8` keine
  Verletzung bei 9 h; jetzt Verletzung (auch ohne Einstellung).
- `pruefungen/import-schichtmodelle-imp6.test.js` „Ruhezeit 8 h → kein Befund“: jetzt Befund mit Hinweis.
- `pruefungen/intelligence-planer-verbessern.test.js` (A2) „… obwohl die Planprüfung des Betriebs schweigt“: verlangte,
  dass die Planprüfung bei Einstellung 10 h eine Ruhe von 10,5 h nicht meldet; jetzt meldet sie sie (Verbessern
  unverändert). Titel des Nachbartests angepasst (nur Text).
- `pruefungen/warnen.test.js` „Ruhezeit: unter 11 h Rechtsverstoß …“: verlangte `ruhezeitStufe(10.5, 10) === null`;
  jetzt `"recht"`.

**Offen (nicht Teil dieses Nachtrags).** Die Einsatzprüfung (`einteilungsBefunde`) und die Ersatzsuche rechnen die
Ruhezeit ohne Zeitumstellung, die Planprüfung mit (eigene Sicherheitspriorität, folgt separat). Beim Schreiben der
Einstellung prüft der Server den Wert nicht (nur die Anlage-Maske setzt 11 vor); der Befundhinweis macht einen
ungültigen Wert sichtbar. *(Erledigt im folgenden Nachtrag „Validierung/Rückmeldung“.)*

## Nachtrag 2026-11-29: Validierung/Rückmeldung (Review B zu #631)

Betreibervorgabe 2026-11-29: „Keine unbelegte Ruhezeitverkürzung als zulässig behandeln.“ Das Ausnahmemodell bleibt
getrennt (`docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md`, nicht vorweggenommen, **kein** Ausnahme-Schalter). Die
Zeitumstellung folgt gesondert (nicht Teil dieses Nachtrags).

**(1) Serverseitige Validierung beim Schreiben.** `bestandRuhezeitFehler` / `ruhezeitEinstellungFehler`
(`server/lib/regelwerk.mjs`), aufgerufen in `server/funktionen/daten.mjs` im Schreibweg `PUT /api/bestand` (Voll- und
Teilweg laufen durch dieselbe Kette, jede Rolle) und beim Anlegen (`/api/bestand-anlegen`, ohne Vorgänger: jeder Wert
zählt als neu). Abgewiesen (422, Kennung `RUHEZEIT_EINSTELLUNG_UNGUELTIG`, `feld`, Text mit „Es wurde nichts
geändert.“; Protokoll ohne Wert und Person) wird ein **neuer oder geänderter** Wert, der keine endliche Zahl (Typ
number) von 11 bis 24 h ist — also unter 11, über 24, `NaN`/∞, Text (auch `"12"`), `null`. **Unverändert** (derselbe
Wert wie gespeichert, auch ein ungültiger oder einer unter 11) blockiert nie das Speichern anderer Felder. Das
Entfernen des Felds ist erlaubt (wirksam 11 h). `POST /api/wiederherstellen` prüft bewusst nicht (eine Sicherung
bringt ihren damaligen Wert zurück; er wirkt über `ruhezeitLage` als 11 h und wird gekennzeichnet). Keine neue Route,
keine Rechteänderung.

**(2) Kennzeichnung ungültiger Bestandseinstellungen, Eingabe.** `src/lib/ruhezeit-hinweis.js` (Texte) und
`RuhezeitFeld` in `src/ansichten/regelwerk.jsx`: Fehlt die gespeicherte Einstellung, ist sie ungültig oder unter 11,
steht unter dem Feld sichtbar (`role="status"`, per `aria-describedby` am Feld): „Gespeicherte Mindestruhezeit wird
nicht angewendet. Gespeichert: <Wert|fehlt|ungültiger Wert>; wirksam: 11 h, gesetzliche Mindestruhezeit (§ 5 Abs. 1
ArbZG). Eine Verkürzung ist nur mit belegter Ausnahme zulässig. …“. Das Feld hat `min=11`, `max=24` und den Hinweis
„Erlaubt sind 11 bis 24 Stunden.“; eine ungültige Eingabe wird **nicht übernommen**, sondern am Feld erklärt
(`Feldfehler`, `role="alert"`, `aria-invalid`) — dieselbe Regel wie der Server. Damit entsteht für Werte unter 11 kein
„gelockert“-Hinweis mehr (der Vergleich nutzt für die Ruhezeit die wirksame Grenze). Die Betreiber-Anlage
(`src/ansichten/mandantanlegen.jsx`) bleibt unverändert (V4-3b-Schnitt Betreiberkonsole eingefroren,
`pruefungen/v4-3b-betreiber.test.js`): Ein dort eingetragener Wert unter 11 wird vom Server abgewiesen (Begründung in
der Leiste); eine Feldprüfung in der Maske ist ein offener Punkt.
**Rückmeldung bei Absage:** `src/speicher.js` erkennt die Absage nur am Code (Lage „ruhezeit“, Voll-PUT und Teilweg)
und reicht den Text des Servers als „Begründung“ in die Leiste „Nicht gespeichert“ — nie den Code.
*Grenze:* `src/ansichten/speicherlage.jsx` ist als V4-3b-Schnitt eingefroren (`pruefungen/v4-3b-speicherlage.test.js`,
Rückrechnung byte-gleich); eine eigene Lage mit eigenem Titel und Verwerfen-Weg bräuchte einen Nachzug dieses Schnitts
(offener Punkt). Bis dahin: allgemeiner Titel, darunter der verständliche Grund.

**(3) Schwere/Sperrwirkung konsistent.** Regel: Der Planbefund `ruhezeit` (`server/lib/engine/befunde.mjs`) trägt
dieselbe Stufe wie die Einsatzprüfung (`ruhezeitStufe`, `BEFUND_KATALOG`): Ruhe **unter 11 h** → `danger` =
`ruhezeitGesetz` (Rechtsstufe „recht“, **sperrt**) = Planer/Verbessern „gesetz“ (`stufeVon` rechnet unverändert auf dem
Stand mit 11 h); Ruhe **ab 11 h unter einer strengeren Betriebsgrenze** → `warn` = `ruhezeitBetrieb` („achtung“, sperrt
nicht) = „muss“. Bis hier war erst unter 8 h `danger`; 8 bis unter 11 h erschienen als Warnung, obwohl sie sperrten.
`stufeVon`, Katalog und Einsatzprüfung blieben unverändert.

**(4) Rufbereitschaft — eine Funktion.** `ruhezeitAusgenommen` (`server/lib/regelwerk.mjs`); `rufbereitschaft`
(`fachpruefung.mjs`) ist dieselbe Funktion, `befunde.mjs` und `modul-geteilterdienst.mjs` nutzen sie (keine eigene
Fassung mehr). Ausgenommen sind Dienstarten mit `form: "ruf"`, `rufbereitschaft === true` oder `ruhezeitNeutral ===
true` — der bisherige Maßstab der Einsatzprüfung (keine Abschwächung dort). Nicht ausgenommen: Bereitschaftsdienst und
jede andere Form. Wirkung: Die Planprüfung nimmt jetzt auch Dienste mit nur `form: "ruf"` oder nur `rufbereitschaft`
aus (vorher nur `ruhezeitNeutral`); Plan- und Einsatzprüfung entscheiden gleich. Nicht angefasst (strenger, eigener
Weg): Selbstplanung (`src/lib/selbstplanung.js`), `ruhezeitVerletzt`, Ist-Zeiten (`zeitregeln.mjs`).
**Hinweis für die fachliche Prüfung (nicht entschieden):** Rufbereitschaft gilt als Ruhezeit, solange kein Einsatz
erfolgt; Einsätze aus der Rufbereitschaft unterbrechen die Ruhezeit und werden von der Planung nicht erfasst (Ausgleich
in Krankenhäusern/Pflege § 5 Abs. 3 ArbZG). Ob ein reiner Merker `ruhezeitNeutral` ohne `form: "ruf"` genügen soll und
wie Einsätze zu erfassen sind, ist eine offene Rechtsfrage.

**(5) Folgen für bestehende Betriebe.** Betroffen sind Betriebe mit gespeicherter Einstellung unter 11, fehlend oder
ungültig. Die Bestandseinstellung wird **nicht** automatisch geändert (keine Migration; M1–M3 im Ausnahmekonzept
weiter FREIGABE OFFEN): Sie wirkt als 11 h (seit #631), die Regelwerk-Maske kennzeichnet sie, und das Speichern
anderer Felder bleibt möglich. Erst wer den Wert ändert, muss 11 bis 24 h eintragen. Hinweise statt Umschreiben.
Demo-, Leer-, Pilot- und Anlage-Vorlagen setzen 11 (`src/lib/fachlogik.js`, `server/lib/leerbetrieb.mjs`, `werkzeug/pilot-seeds.mjs`,
`src/lib/mandant-anlage.js`, `src/tarifwerke.js`, Import-Grundwerte `schichtpruefung.mjs`). Planbefunde mit Ruhe 8 bis
unter 11 h erscheinen jetzt als `danger` (Zählung „schwer“ in Kennzahlen, Sortierung, Raster-Zusammenfassung).

**Prüfungen.** `pruefungen/ruhezeit-einstellung.test.js` R5–R8 (Validierung, Schwere = Sperre für jede Einstellung und
jeden Ruhewert, Rufbereitschaft-Merker in Plan- und Einsatzprüfung, Oberfläche) und
`pruefungen/ruhezeit-einstellung-schreibweg.test.js` (HTTP: unverändert 10 h + andere Änderung 200; geändert auf 10,5 /
9 / 0 / −1 / 25 / 100 / „12“ / null / Text 422 und nichts gespeichert; 11 / 12,5 / 24 200; Feld entfernt 200), beide in
`pruefung:fachpruefung`. Mutationen (je rot): Validierung im PUT entfernt (9 von 14 rot); Wertänderungs-Bedingung
entfernt (3 rot); Schwere zurück auf „unter 8 h“ (11 rot); Planprüfung wieder nur `ruhezeitNeutral` (3 rot); Merker
`form: "ruf"` aus der Funktion entfernt (2 rot). Angepasst (altes Verhalten festgeschrieben): `ki-schichtfolge-live`
(8 h Ruhe → `danger`, zwei Stellen), `intelligence-altplan` (Konflikt Spät→Früh `danger`), `import-schichtmodelle-imp6`
(Modellbefund 8 h → `danger`).

## Nachtrag 2026-11-29: Rufbereitschaft nur über die Form (P5) und Zeitumstellung in Sperre und Ersatzsuche

Branch `hotfix/v40-br-verteilung-rufmerker`, PR offen, integriert erst mit dessen Merge. Status unverändert.

**Entscheidung (Betreiber, 2026-11-29, P5):** „Ein bloßer Merker ‚Rufbereitschaft‘ reicht nicht aus, um tatsächlich
geleistete Arbeit aus einer Ruhezeitprüfung auszunehmen.“ Die bisherige Sonderbehandlung der Einsatzprüfung bleibt
Maßstab, keine Abschwächung; die Rechtsfrage Rufbereitschaft bleibt extern offen.

**Befund.** `ruhezeitAusgenommen` (`server/lib/regelwerk.mjs`) nahm seit #635 jede Dienstart mit `form: "ruf"`,
`rufbereitschaft === true` **oder** `ruhezeitNeutral === true` aus. Wirkung in Einsatzprüfung/Sperre
(`fachpruefung.mjs`, Ruhezeit und Tagesgrenze), Planprüfung (`engine/befunde.mjs`), Ersatzsuche
(`engine/ersatzfakten.mjs`), geteiltem Dienst (`modul-geteilterdienst.mjs`) und BR-Zählung (`br-auswertung.mjs`).
Der Server prüfte nicht, ob der Merker zur Form passt — ein Regeldienst mit Merker (API, Altdaten) hebelte bei
geplanten Diensten Ruhezeit, Tagesgrenze über zehn Stunden und BR-Zählung aus.

**Prüfung `ruhezeitNeutral`.** Der Merker ist eine Ableitung der Form: `DIENSTFORMEN` (`server/lib/lohnrechnung.mjs`)
setzt `ruhezeitNeutral: true` nur bei „ruf“; die Maske (`src/ansichten/dienstarten.jsx`) setzt beide Merker aus der Form;
Demo (`src/lib/fachlogik.js`, Rufbereitschaft „RB“ mit `form: "ruf"`), Leer-, Pilot- und Anlage-Vorlagen setzen sie
`false`. Eine legitime nicht arbeitende Form außer „ruf“ gibt es nicht (Frei/Urlaub sind keine Dienstarten). Daher:
an die Form gebunden statt eigener Ausnahme.

**Maßnahmen.** (1) `ruhezeitAusgenommen = (da) => !!da && da.form === "ruf"` — eine Funktion für alle Pfade, ein Merker
allein wirkt nicht. (2) Schreibweg: `bestandRufmerkerFehler` (`regelwerk.mjs`), aufgerufen in PUT `/api/bestand` (Voll-
und Teilweg) und beim Anlegen (`server/funktionen/daten.mjs`): eine NEUE oder in Form/Merker GEÄNDERTE Dienstart mit
Merker ohne Form „ruf“ → 422 `DIENSTART_RUFMERKER_OHNE_FORM` mit Grund, Abhilfe und Feld; nichts gespeichert. Eine
unveränderte gespeicherte Dienstart blockiert nie (auch nicht bei Umbenennung). (3) Maske: ein gespeicherter Merker ohne
Form steht sichtbar als unwirksam im Hinweis zu „Art des Dienstes“ (`rufmerkerOhneForm`).
**Ist-Zeiten (belegt, nicht erweitert):** Tatsächlich geleistete Zeit — bestätigte Ist-Zeiten aus Stempeln, auch Einsätze
während einer Rufbereitschaft — prüfen die Ist-Hinweise ohne Ruf-Ausnahme (`server/lib/zeitregeln.mjs` Z. 109–132:
`TAGESGRENZE`, `RUHEZEIT` gegen bestätigte Zeiten von Vor- und Folgetag). Ob Einsätze aus der Rufbereitschaft als eigener
Prüffall erfasst werden sollen, bleibt offen (Rechtsfrage).
**Nicht angefasst:** `src/pruefung.jsx` (Selbsttest-Kopie, nur auf Anforderung geladen, Z. 920 `!da.ruhezeitNeutral`);
Zählung der Rufbereitschaftsstunden in `isteinfrieren.mjs` Z. 512 und `src/lib/fachlogik.js` Z. 2988 (Anrechnung, keine
Ruhezeitprüfung); Leiste „Nicht gespeichert“ zeigt für den neuen 422 den allgemeinen Titel (die Oberfläche erzeugt den
Widerspruch nie, sie setzt die Merker aus der Form).

**Verhaltensänderung für Bestandsbetriebe (deutlich).** Dienstarten mit Merker (`rufbereitschaft` oder
`ruhezeitNeutral`), aber Form ≠ „ruf“ (oder ohne Form), werden jetzt geprüft wie ein Regeldienst: neue sperrende
Ruhezeitbefunde (unter 11 h), Hinweis Tagesgrenze über zehn Stunden, Zählung in der BR-Auswertung. Keine automatische
Umschreibung gespeicherter Dienstarten, keine Migration; die Maske kennzeichnet den Fall, wer die Form auf
„Rufbereitschaft“ stellt, hat die Ausnahme wieder. Demo-, Leer-, Pilot- und Tarifvorlagen sind nicht betroffen (geprüft:
R10 „Vorlagen sind stimmig“).

**Zeitumstellung (Zusatzauftrag, termingebunden).** Planprüfung (`befunde.mjs` Z. 111), Planer-Kern (`rechenkern.mjs`
Z. 135) und Ist/Lohn rechneten die Umstellung ein (`uhrversatz`, Sprungpunkt 02:00), die Sperre beim Speichern
(`einteilungsBefunde`, `fachpruefung.mjs`) und Ersatzsuche/Near-Miss/Ausfall-Vorschlag (`ruheZuNachbarn`/`ruheIst`,
Vorgabe `zeitumstellung = false`) nicht. Korrektur: `fachpruefung.mjs` Ruhe `+ uhrversatz(…)` (dieselbe Funktion wie
`befunde.mjs`); `ersatzfakten.mjs` Vorgabe `zeitumstellung = true` (ist + Spielraum = Grenze bleibt); BR-Zählung
„Ruhezeit unter 11 h“ ebenso mit `uhrversatz`. **Verhaltensänderung:** März (Nacht zum letzten Sonntag, 23 h): eine
Folge mit 11 h nach Uhr (tatsächlich 10 h) sperrt jetzt beim Speichern und wird nicht mehr als Ersatz angeboten —
Planungen, die vorher durchgingen, erhalten eine **neue Sperre** (Risiko ab Speichern der Märzpläne). Oktober (25 h):
10 h nach Uhr (tatsächlich 11 h) sperren nicht mehr; die BR-Zählung zählt dort einen Fall weniger.
Nachentscheidung (Betreiber, 2026-11-29, B): auch die Tagesgrenze der Einsatzprüfung (`fachpruefung.mjs`, Hinweis
„Dienst über 10 Stunden“) und die BR-Zählung „Dienste über zehn Stunden“ rechnen mit `dauerAm` (vorhandene
Umstellungsrechnung): März — ein Nachtdienst mit 10,5 h nach Uhr (tatsächlich 9,5 h) ist kein Hinweis mehr; Oktober —
10 h nach Uhr (tatsächlich 11 h) ist einer. **Vergangenheit:** Die Sperre wirkt nicht rückwirkend — der Schreibweg prüft
nur neue oder geänderte Einteilungen; ein gespeicherter Märzplan 2026 bleibt stehen und blockiert andere Änderungen
nicht (geprüft); Planprüfung und BR-Auswertung zeigen abgelaufene Monate mit der richtigen Rechnung.
**Bekannte Lücke (nicht korrigiert, nicht als zweifelsfrei dargestellt):** Ältere Stempel ohne `startAm` in der doppelten
Herbststunde (02:00–02:59) gelten als die spätere Stunde (`server/lib/zeiterfassung.mjs` Z. 83–87); ein Beginn in der
ersten Stunde wird eine Stunde zu kurz gerechnet. Diese Altdaten werden nicht still umgedeutet; eine Kennzeichnung als
Prüffall ist ein eigener Folgepunkt (Ist-Weg, nicht Teil dieses Schnitts).

**Prüfungen.** `pruefungen/ruhezeit-einstellung.test.js` R7 (angepasst: Merker allein nimmt nicht aus, bis 2026-11-29
erwartet), R9 (Gleichlauf Planprüfung = Sperre = Planer-Prüfstand = Ersatzsuche = Tagesgrenze = BR-Zählung für
Regeldienst mit Merker; Form „ruf“ ausgenommen), R10 (Schreibweg-Regel, Vorlagen, Maske), R11 (März 2027 Sperre,
Oktober 2027 keine Sperre, Gegenprobe gewöhnliches Wochenende, BR-Zählung), R12 (Tagesgrenze März/Oktober,
BR-Zählung lange Dienste, abgelaufene Monate 2026 in Planprüfung und BR-Auswertung);
`pruefungen/ruhezeit-einstellung-schreibweg.test.js` S6a–S6c (HTTP: unveränderte Altdaten-Dienstart 200, neue/geänderte
widersprüchliche 422 ohne Speichern, stimmig 200) und Z1–Z4 (HTTP: gespeicherter Märzplan 2026 blockiert nichts;
März 2027 403 „Ruhezeit unter 11 Stunden“, nichts gespeichert; Oktober 2027 mit Dienst bis Mitternacht 200; gewöhnliches
Wochenende 403); `fachpruefung-server.test.js` (Merker allein: Sperre). Mutationen siehe PR-Beschreibung.

## Nachtrag 2026-11-29: Anlage: Rückmeldung (Review zu #635)

Die Betreiber-Anlage (`MandantAnlegen`) lässt die Ruhezeit frei eintippen. Ein Wert außerhalb 11 bis 24 h hätte den Betrieb
zuerst im Browser angelegt und wäre dann am Server mit 422 gescheitert (Leiste „unbekannt“, nur „Noch einmal senden“).
Jetzt prüft `akt.neuerMandant` (`src/app/aktionen/betreiber.js`) mit `anlageRuhezeitFehler` (`src/lib/mandant-anlage.js`,
dieselbe Regel `ruhezeitEinstellungFehler`) VOR dem Anlegen: Bei einem ungültigen Wert (10, 25, Text, leer, NaN) entsteht
kein Betrieb, die Meldung nennt den Grund („Betrieb nicht angelegt. Die Mindestruhezeit …“); es liegt nie ein abgewiesener
Bestand in der Warteschlange. Die eingefrorenen Dateien (`speicherlage.jsx`, `mandantanlegen.jsx`) blieben unberührt.
Restpunkte: (a) Maske schließt bei Ablehnung: optional, vor Betreiber-Aktivierung nachziehen. (b) aria-Feldfehler am
Eingabefeld: optional (beides bräuchte eine Änderung der eingefrorenen `mandantanlegen.jsx`). (c) Abgelehnter Bestand ohne
Verwerfen-Weg in `speicherlage.jsx` (eingefroren): für die Betreiber-Anlage nicht mehr erreichbar; generell
releaseblockierend, falls ein anderer Weg zu einem abgelehnten Bestand besteht.
Prüfung: `pruefungen/ruhezeit-anlage-rueckmeldung.test.js` (14 Fälle; Mutation Prüfung entfernt: 9 rot).
