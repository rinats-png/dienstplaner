# FACH-MIX: technische Punkte, Entscheidungen des Koordinators (2026-12-11)

Grundlage: Sammeleintrag FACH-MIX (`ENTSCHEIDUNGSLISTE.md`, Kategorie C, Stand November) und CLAUDE.md („Arbeitsweise und
Eigenverantwortung“). Entschieden wird nur Rein-Technisches und Rechtekonformes; nichts Bestehendes wird abgeschwächt.
Nicht angefasst: P2-23, P2-28, P2-33, BD-4, alles zu Abrechnung, Löhnen und Zuschlägen, Rechtsfragen, Preise, Rechtstexte,
Rechte- und Sicherheitsgrenzen. Zweig `fachmix/technisch-1112` (nicht nach `acc45` gemergt).

| Punkt | Ergebnis |
|---|---|
| P2-15 | erledigt (Betreiber hat A entschieden) |
| P2-16 | erledigt (Betreiber hat A entschieden); Vorbedingung „Erkennungslauf“ als lesendes Werkzeug umgesetzt |
| P2-20 | entschieden: A bleibt, keine Codeänderung; B als eigenes Paket empfohlen |
| P2-22 | offen für den Betreiber (Rechtegrenze) |
| P2-30 | erledigt (B gebaut) |
| P2-31 | erledigt (B gebaut) |
| P2-32 | entschieden für die Zwischenzeit: so lassen; Wahl zwischen A und B offen für den Betreiber |
| RB-P217 (NaN in `selbstplanung.js`) | entschieden und umgesetzt; die Ampel-Frage P2-17 bleibt offen |

## P2-15 Sichtfenster der Schichtverantwortung für neue Einträge

- **Entscheidung:** erledigt. Der Betreiber hat am 2026-11-25 **A** entschieden („Weitere Produktentscheidungen: P2-15 A“,
  `ENTSCHEIDUNGSLISTE.md`, Nachtrag 2026-11-25 (b), Commit `6ea961c2`). Verhalten unverändert: neue Einträge prüft der
  Schreibweg weiter nur mit der Bereichsregel am Tag.
- **Begründung:** B und C ändern die Sichtgrenze der Schichtverantwortung (Rechte/Orakel); das liegt nicht beim Koordinator.
  Eine Änderung ist ohnehin nicht nötig.
- **Beleg:** `RECHTEMATRIX.md` (Absatz „Sichtregel im Schreibweg der Schichtverantwortung“); `pruefungen/sv-orakel-schreibweg.test.js`.
- **Hinweis:** Das Zugehörigkeits-Orakel (200 gegen 403 bei früherer Zugehörigkeit) bleibt nach A bewusst bestehen.

## P2-16 Ist-Zeiten mit ungültiger Pause (Altbestand)

- **Entscheidung:** erledigt. Betreiber 2026-11-25: **A**, keine automatische Änderung historischer Stunden
  (`ENTSCHEIDUNGSLISTE.md`, Nachtrag 2026-11-25 (b)). Neue und geänderte Einträge sind seit der WP-14c-Nachbesserung 422
  `PAUSE_UNGUELTIG` (`erfassungPauseFehler`, `server/lib/gestalt.mjs`); gespeicherte Alteinträge bleiben byte-gleich.
- **Umgesetzt (neu, nur lesend):** Die Entscheidungsliste verlangt vor jeder Variante einen Erkennungslauf auf einer
  Sicherungskopie. `werkzeug/erkennung-pause-altbestand.mjs` zählt je Raum (Pseudonym, keine Namen, keine Zeiten) gespeicherte
  Ist-Zeiten mit leerer, negativer, ungültiger oder nicht kürzer-als-Anwesenheit-Pause und die betroffenen Monate. Gleiche
  Schutzmerkmale wie `erkennung-lohnexport.mjs`: nur Kopien, Abdruck vor und nach dem Lauf, kein Netz, nichts geschrieben.
  Ausgang 0 nichts, 2 Fund, 1 Fehler.
- **Begründung:** Das Werkzeug ändert keine Stunden und keine Daten; es liefert dem Betreiber die Zahl, die er für jede spätere
  Entscheidung braucht.
- **Folgen:** Die Kennzeichnung in Abrechnungsdaten, Lohnausgabe, Export-Rückfrage und Monatsabschluss gehört zu Abrechnung und
  wurde nicht angefasst. Bis dahin zählen gespeicherte negative und leere Pausen wie gerechnet (siehe Freigabe-Hinweis WP-14c in
  der Entscheidungsliste).
- **Test:** `pruefungen/erkennungslauf-pause-altbestand.test.js` (Regression: sauber ⇒ 0, Eingabe unverändert; Negativfälle:
  leer, negativ, ungültig, zu lang ⇒ 2; keine Personendaten in der Ausgabe; unlesbare Datei ⇒ 1; Mutation). Eingetragen in
  `pruefung:erkennung`. Commit `8c9d0892`.

## P2-20 Reichweite von „Meinen Stand übernehmen“

- **Optionen:** A so lassen (Rückfragetext ergänzt), B „meins“ nur für streitige Teile (Drei-Wege im Server), C Wahl entfällt.
- **Entscheidung:** **A bleibt**, keine Codeänderung in diesem Lauf. B wird als eigenes Paket mit Review empfohlen.
- **Begründung:** Der Teil, der ohne Schreibwegänderung möglich ist, ist gebaut: Hinweistext nennt Änderungen anderer in anderen
  Monaten und in den Stammdaten; die Wahl verlangt eine ausdrückliche Bestätigung („Das lässt sich nicht rückgängig machen.“);
  nach einem 409 sendet die Oberfläche nichts mehr, bis entschieden ist (`pruefungen/speicher-409-konfliktsperre.test.js`).
  B ändert den Schreibweg (`server/lib/bestand.mjs`) und braucht einen Basis-Stand, einen eigenen Review und Prüfungen gegen
  Datenverlust; das ist kein kleiner Schritt. C nähme Personen einen heute möglichen Ausweg und schwächte Bestehendes ab.
- **Folgen:** Der Dialog kann bei ausdrücklicher Bestätigung fremde Änderungen in nicht genannten Monaten ersetzen; mit
  Teilweg (`CENTRIC_TEILSPEICHERUNG`) gibt es das Übernehmen ohnehin nicht (Entscheidung 6.4).
- **Beleg:** Commit `da2d086a` (Review #376), `src/ansichten/speicherlage.jsx` (`Konfliktfenster`), `WP-48-GB-ANALYSE.md` §6.

## P2-22 `org.edit` beim Anlegen von Einheiten und Qualifikationen im allgemeinen Speichern

- **Entscheidung:** nicht entschieden und nicht umgesetzt: Es geht um die Rechtegrenze der Planung (wer darf welche Stammdaten
  anlegen). Siehe „Offen für den Betreiber“.
- **Stand:** Der Textimport ist serverseitig auf `org.edit` begrenzt (`textimportOrgVerweigert`, `server/lib/import/org.mjs`;
  Test Block P2-22 in `pruefungen/fachpruefung-server.test.js`, grün). Der allgemeine Speicherweg ist unverändert (Option A).

## P2-30 Ersatzvorschlag für Teilrollen an Tagen ohne eindeutiges Modell

- **Entscheidung:** erledigt, **B gebaut** (neutral wie volle Rollen, Lage-Art je Tag vom Server). Das entspricht der
  Empfehlung und der Betreiberentscheidung vom 2026-12-03 („unklare Zuordnung → neutraler Klärungsfall“).
- **Beleg:** Commit `c21af0e8` (W71), `server/lib/schichtfolge-teilrollen.mjs`, `server/lib/engine/einsatz.mjs`,
  `server/lib/fachpruefung.mjs`; `ABSCHLUSS-ABGLEICH.md` (Zeile P2-30). Wirkt nur bei eingeschalteter Planwirkung (Schalter AUS).
- **Test:** `pruefungen/w71-p6-lage-teilrollen.test.js` (grün).

## P2-31 Modelldienst an Entwurfstagen für Teilrollen

- **Entscheidung:** erledigt, **B gebaut** (Entwurfstage gehen für Beschäftigte als `null`, wie `planOhneEntwurf`;
  `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` Abschnitt 3: keine Offenlegung unveröffentlichter Entwürfe).
- **Beleg:** Commit `3806dac5` (W71), `server/lib/schichtfolge-teilrollen.mjs` (`entwurfVerbergen`), `server/funktionen/daten.mjs`
  (P2-31 B, mit der Rolle).
- **Test:** `pruefungen/imp6-teilrollen.test.js` Block E (grün).

## P2-32 Tourzustand im Kern des Bestands

- **Optionen:** A Tourzustand aus dem Kern lösen (eigener Speicher oder Endpunkt ohne Kern-ETag), B Teilweg einschalten,
  C so lassen.
- **Entscheidung für die Zwischenzeit:** **C** (so lassen), keine Codeänderung. Die Wahl zwischen A und B bleibt beim Betreiber.
- **Begründung:** A schafft einen neuen Schreibweg mit eigener Autorisierung und Mandantenbindung (Rechte- und Sicherheitsgrenze);
  B schaltet den Teilweg ein, was eine Betreiberfreigabe braucht. Die Folge von C ist gering: Der Konflikt wird gemeldet, es geht
  keine Eingabe verloren (der Tour-Selbststart schreibt seit WP-48-GB nicht mehr, `WP-48-GB-ANALYSE.md`).
- **Empfehlung:** A als Ziel (eigener, nur der eigenen Person zugänglicher Speicher), vom Koordinator als eigenes Paket mit
  Sicherheitsreview, sobald der Betreiber zustimmt.

## RB-P217 NaN-Stellen in `src/lib/selbstplanung.js`

- **Befund:** `mindestFuer` (`server/lib/isteinfrieren.mjs`) liefert bei Altdaten mit fehlendem Tagesfeld in `mindest` NaN.
  Die Selbstplanung reichte das weiter: `offen` der Eintragsprüfung (`darfSelbstEintragen`), `soll`, `fehlt` und `offen` der
  Lagekarte (`selbstplanLage`) und damit `gesamt`, `offen`, `anteil` des Fortschritts (`selbstplanFortschritt`) wurden NaN
  (Opus-Review #530 H-1, Zeilen 155 und 179 der damaligen Fassung).
- **Entscheidung:** Option „lokal neutralisieren“: Ein nicht festgelegter oder nicht endlicher Bedarf zählt in der Selbstplanung
  als 0 (`sollTag`), kein Ersatzwert wird erfunden. Zusätzlich trägt jeder Eintrag der Lage `bedarfOffen`
  (`mindestTagOffen`), rein zur Kennzeichnung.
- **Begründung:** Beseitigt NaN dort, ohne die Besetzungsrechnung des Servers (`plan.mjs`, `befunde.mjs`, `kennzahlen.mjs`)
  anzufassen; gültige Dienstarten rechnen bit-gleich. `mindestFuer` selbst bleibt unverändert, weil es Planung, Monatsabschluss
  und Prüfung gemeinsam nutzen.
- **Folgen:** Eine Dienstart mit fehlendem Bedarf zeigt in der Selbstplanung wie bisher keinen Fehlbedarf und gilt nicht als
  „bereits gedeckt“. Die Oberfläche kann `bedarfOffen` nutzen; das ist hier nicht verdrahtet (additiv).
- **Nicht Teil dieses Punkts:** Die Frage P2-17 (Ampel und Befundliste bei fehlendem Bedarf als Hinweis oder Warnung, Variante B)
  ist eine Produktfrage mit Wirkung auf die Besetzungsprüfung und bleibt offen (siehe unten). Ebenso die weiteren Stellen aus
  der Notiz von RB-P217 (`plan.mjs:88-94`, `befunde.mjs:50`, `kennzahlen.mjs:58`, `isteinfrieren.mjs:92/143`, Gestalt-Protokoll
  H-3). Die Doppelung in `src/pruefung.jsx` (Prüfseite) ist nicht angepasst.
- **Test:** `pruefungen/rb-p217-selbstplanung-nan.test.js` (8 Tests: Lage, Fortschritt, Eintragsprüfung; Regression gültiger
  Dienstarten; Negativfälle fehlendes Tagesfeld, fehlendes `mindest`, Text; feste Daten 2027-03). Ohne die Änderung sind 6 davon
  rot. Eingetragen in `pruefung:selbstservice`. Commit `d2170a7b`.

## Offen für den Betreiber

1. **P2-22 (Rechte):** Soll der allgemeine Speicherweg neue Qualifikationen nur mit `org.edit` annehmen? Optionen A (so lassen),
   B (Einheiten, Qualifikationen, Standorte nur mit `org.edit`; bricht die Einrichtung durch die Planung), B2 (nur Qualifikationen),
   C (Textimport über den Import-Endpunkt). **Empfehlung B2**; Einheiten und Standorte bleiben Rechte der Planung, mittelfristig C.
   Ohne Antwort gilt A (gebaut); ein manipulierter Client der Planung kann weiter über das allgemeine Speichern anlegen
   (keine Mandantenüberschreitung).
2. **P2-32 (Produkt, Schreibweg):** A (Tourzustand aus dem Kern lösen, Empfehlung) oder B (Teilweg einschalten). Ohne Antwort gilt
   C (so lassen).
3. **P2-20 (Datenverlust, Schreibweg):** Freigabe für Paket B (Drei-Wege mit Vorrang des Absenders nur bei Streit)? Empfehlung B
   als eigenes Paket mit Review; bis dahin A.
4. **P2-17 (Ampel bei fehlendem Bedarf):** weiter offen (A nur kennzeichnen, B Ampel gelb mit „Bedarf offen“, C zusätzlich
   Planfreigabe sperren). Empfehlung B. Die NaN-Beseitigung in der Selbstplanung greift dem nicht vor.
5. **P2-16 (nur falls gewünscht):** Der Betreiber kann den neuen Erkennungslauf auf einer Sicherungskopie ausführen lassen
   (`node werkzeug/erkennung-pause-altbestand.mjs <Kopie>`) und das Ergebnis für eine spätere Kennzeichnung nutzen; die
   Kennzeichnung selbst gehört zu Abrechnung und wurde nicht begonnen.
