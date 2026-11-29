# WP-19.1 – Modul Posten (Sicherheitsdienst) – Nachweis

Branch `acc45/frontend/wp19-1-posten`, Basis `origin/integration/release-v4` @ `51a6dfc0`. Prozessstufe L3, SICHERHEIT-QUALITAET.

## Blocker-Klassifikation

Status BLOCKED, `pr: []`. Die einzige Abhängigkeit WP-19.0 ist INTEGRATED (#82), der Einhängepunkt `src/module/index.js` steht.
Der Blocker ist **bereits aufgehoben** (technische Voraussetzung erledigt); es blieb **echte Implementierung** (Plan Abschnitt 1:
Pflege, Einteilungsoberfläche, Alleinarbeit, Übernahme Bestand). Ein Teil bleibt **Betreiberentscheidung** (siehe Rückfragen).

## Abgleich Plan ↔ Repo-Ist

| Plan „Fehlt" | Ist vorher | Jetzt |
|---|---|---|
| Pflege Objekte/Posten | nur Server-Datenmodell | `PostenPflege` (`src/module/posten-pflege.js`, am Ort `tag` unter der Übersicht), Entwurf, `pruefeObjekte` vor Übernahme |
| Einteilungsoberfläche | nur Übersicht | Auswahlfeld je Person im Tagesbereich (nur mit Schreibweg) |
| Alleinarbeit (P4) | Feld fehlte | `alleinarbeit`, `gefaehrdungsbeurteilung` (Verweistext), Hinweis bei Einzelbesetzung, ohne Namen, ohne Notsignal-Zusage |
| Übernahme Bestand (G10 a) | fehlte | `objekteAusDienstarten`: nur Vorschlag, wiederholbar, ohne Pflicht |
| unbekannter Posten (Negativtest Plan) | Server prüfte nur Kennungsform | neue/geänderte Einträge müssen auf einen Posten der Objekte zeigen; Altbestand blockiert nicht; nicht auf dem Ausnahmeweg Art. 16/17 (dort prüft das Wertschema, F6) |
| verwaiste Einteilung | Entfernen eines Posten über `objekte` ließ Einteilungen zurück | Server: ein Posten, der in diesem Schreibvorgang entfällt, darf keine Einteilung behalten (Review-Hinweis, billig) |
| Aufwandsbudget (#561/#563/#566) | `postenLage` je Posten ein Durchlauf über alle Personen | ein Durchlauf über die Personen |
| Postenwechsel im Dienst | fehlte | **gebaut 2026-11-27** (Betreiberentscheidung 26.11., WP19-MODULPLAN.md § 18) |
| SV schreibt Einteilung im Bereich | Server: Leitung vorbehalten | **unverändert geschlossen** (Rückfrage 2) |
| E2E | – | gehört zu WP-19.13 (SSOT-Feld `tests`), hier nicht |

## Sicherheit

- Schreibweg der Oberfläche nur für Leitung und Planung (`postenSchreibenFuer`, fail-closed), nur die Felder `objekte` und `postenPlan`; der Server prüft unverändert (SV/MA/BR: abgewiesen).
- Sicht unverändert (Positivkatalog): Beschäftigte nur eigene Einteilung und Objekte mit Einteilung, BR nichts. Einteilungsfelder stehen nur dort, wo Namen ohnehin sichtbar sind.
- Kein neuer Import-/Wiederherstellungsweg: die Übernahme läuft über den gewöhnlichen, geprüften Speicherweg (`postenZusammen`).
- Modul bleibt `geplant`/Vorgabe AUS; nichts aktiviert. Keine Registerregel, keine Workflow-Änderung.

## Rückfragen an den Betreiber

1. **(Entschieden 2026-11-26: Marktumfang; gebaut, siehe unten.)** **Postenwechsel innerhalb eines Dienstes (06–14 erst Pforte, ab 10 Uhr Streife)?** Heute ein Posten je Person und Tag (`Person|Tag`). Zeitabschnitte brauchen ein neues Datenmodell mit Folgen für Sicht, Auskunft, Wachbuch, Objektbericht (Opus-Review). Empfehlung: erst nach Pilot-Bedarf; bis dahin zwei Tagesposten nicht abbildbar. Alternative: Abschnitte als zweite Einteilungsebene `Person|Tag|Abschnitt` (abwärtskompatibel). Ersparnis ohne: ca. 1 PT.
2. **Darf die Schichtverantwortung im eigenen Bereich am Tag einteilen?** Plan-Lesart ja, Rechtematrix und Test: nein. Empfehlung: geschlossen lassen (Aufenthaltsort-Schutz). Alternative: wie `bereichsPlanSchicht` (nur eigener Bereich am Tag).
3. P3-Aufwertung der Qualifikationshinweise und § 34a-Zuordnung bleiben bei Rechts-/Fachprüfung (unverändert).

## Aufbau nach Review #569 (V4-Pins)

`pruefungen/v4-3b-branchenmodule.test.js` fixiert `kern.jsx` und `posten.jsx` byte-genau gegen die Basis. Deshalb:
- `posten.jsx` ist **unverändert** (Basis). Alleinarbeit, Einteilung und Pflege stehen in der neuen Datei `src/module/posten-pflege.js` (kein JSX, zählt nicht zu den 13 Ansichtsdateien des V4-Inventars; nur Token `var(--v4-r-klein)`).
- `kern.jsx` hat drei Ein-Zeilen-Änderungen (das Aktionsobjekt `akt` an die Oberflächen durchreichen). Der Test setzt genau diese Stellen in der Rückrechnung auf den Basistext zurück (`WP191_RUECK`, je genau einmal): Der Beleg „sonst byte-gleich zur Basis“ bleibt voll; Messwerte (876 Zeilen, 115 Inline-Stile, 13 Dateien) sind unverändert. Das ist die einzige Änderung an dieser Testdatei, nichts abgeschwächt.
- Die Prüfung „bekannter Posten“ greift nicht auf dem Ausnahmeweg Art. 16/17 (`rechte.mjs`: `postenZusammen(…, { bekannt: moduldatenAusnahme === undefined })`). `modul-kern-nachtrag3` (F6) bleibt unverändert grün.

## Tests (TZ=UTC, `--maxWorkers=1`, einzeln, Ausgabe je Datei)

Rot vor dem Code: `modul-posten-pflege.test.js` 23 von 25 rot.

Alle `pruefungen/v4-3b-*.test.js` einzeln gelaufen, alle grün (betreiber 12, branchenmodule 12, einstellungen 10, einstieg 14, import 13, lage 8, personal 21, plan 11, querschnitt-1 14, querschnitt-2 14, selbsttest 14, speicherlage 12, telefonschale 13, zeit 8; `v4-3b-branchenmodule` zuvor 4 rot in CI, jetzt 12/12).
Weiter grün: modul-kern-nachtrag 41, -2 37, -3 25 (F6 unverändert), -handler 3, -4 17, -4-handler 2, -5-handler 5, -5-speicher 6; modul-posten-pflege 28 (neu); modul-posten 20; modul-kern-oberflaeche 14; prozess-wachen 15; modul-rechte-wp19 54; modul-b1-schreibweg 16, modul-wachbuch 35, modul-objektbericht 17, branchen-app 3 (frühere Läufe). `modul-inert`: nur teilweise (Zeitgrenze, kein Fehlschlag), Rest CI. eslint, `tsc -p jsconfig.json`, `verdrahtung-pruefen`, `acc45-backlog pruefen` sauber.

Angepasste bestehende Tests (Begründung):
- `modul-posten.test.js`, Fall „WP-19 B1 … speichert keine Rolle“: der Fall „nur Postenplan“ trägt `m.objekte = OBJEKTE`. Grund: Ein Eintrag auf einen unbekannten Posten wird nun vor der Modulsperre abgewiesen; die Testabsicht (Modulsperre bei Status geplant) bleibt.
- `v4-3b-branchenmodule.test.js`: Rückrechnung um die drei kern.jsx-Stellen erweitert (oben).

## Mutationen (je Schutz einzeln, Datei danach wiederhergestellt)

| Nr | Schutz | Mutation | Ergebnis |
|---|---|---|---|
| 1 | unbekannter Posten (Server) | Prüfung abgeschaltet | 4 Tests rot |
| 2 | Schreibweg nur Leitung/Planung | `subplaner` erlaubt | 1 rot |
| 3 | Entfernen nur ohne Einteilung | Sperre aus | 1 rot |
| 4 | Alleinarbeit ist Wahrheitswert | Prüfung aus | 1 rot |
| 5 | Hinweis nur bei genau einer Person | `anzahl < 1` | 1 rot |
| 6 | Einteilungsfelder nur mit Schreibweg | Bedingung entfernt | 2 rot |
| 7 | verwaiste Einteilung beim Entfernen eines Posten (Review-Hinweis) | Prüfung aus | 1 rot |
Ausnahmeweg-Umgehung der Bekannt-Prüfung: durch den unveränderten F6-Test und den neuen Fall `bekannt: false` belegt.

Nicht blockierende Hinweise des Reviews: E2E und Postenwechsel/SV-Schreibweg bleiben offen (Rückfragen unverändert).

## Postenwechsel innerhalb eines Dienstes (2026-11-27)

Betreiberentscheidung 26.11.: Postenwechsel gehört zum Marktumfang; SV-Schreibweg für Posten bleibt geschlossen. Branch `acc45/wp19-1-postenwechsel`,
Basis `origin/integration/release-v4` @ `3dc9da2d`. Invarianten W1–W13 vor der Umsetzung in `docs/acc45/WP19-MODULPLAN.md` § 18; dort auch Annahmen
und Fachfragen PW-1…PW-5.

**Gebaut.** Datenmodell ohne neues Feld: Wert im `postenPlan` ist Kennung (Bestand) oder Liste zeitlich abgegrenzter Abschnitte
(`server/lib/modul-posten.mjs`: `postenAbschnitte`, `postenIdsVon`, `dienstFenster`, `postenZeitraeume`, `postenBesetzung`, `wechselSetzen`,
`wechselEntfernen`, `postenWechselZusammen`; `pruefePostenPlan`, `postenLage`, `postenBefunde`, `postenZusammen`, `einteilungSetzen` angepasst).
Server-Rechte in `rechte.mjs` (eine Prüfung im Voll-Weg). Sicht der Objekte über alle Abschnitte (`sicht.mjs`), Wachbuch-Berechtigung
(`modul-wege.mjs`, `darfEintragen` exportiert für den Test), Objektbericht zeitanteilig/„ungeklärt“ (`modul-objektbericht.mjs`). Oberfläche
`src/module/posten-wechsel.js` (neu), eine Einhängezeile in `posten-pflege.js`; `posten.jsx`/`kern.jsx` (V4-Pins) unverändert. `RECHTEMATRIX.md`:
ein Absatz zu den Schreibrechten. Keine Workflow-Änderung, Modul bleibt `geplant`.

**Tests (TZ=UTC, ein vitest-Prozess, `--maxWorkers=1`).** Neu `pruefungen/modul-posten-wechsel.test.js` (36 Fälle: Form, Zeiträume, Zählung mit
Zufallsvergleich gegen naive Minutenreferenz – 250 Läufe, fester Startwert, begrenzte Schleifen –, Befunde, Objektbericht, Wachbuch,
Pflegefunktionen, Server-Rechte/Sicht/Ausnahmeweg/Quelltextwache Planer, echte Handler PUT und Teilweg mit 409 und SV 403, Oberfläche).
Regression in einem Lauf: alle `modul-*`, `objektbericht-*`, `v4-3b-*`, `v4-3c-branchenmodule`, `v4-ist-stand`, `v4-inventar`, `rechtematrix*`,
`sicht*`, `prozess-wachen`, `ci-abdeckung`, `routen-inventar`, `wp48-rundweg`, `vollausgabe`, `entwuerfe`, `aufbewahrung`, `selbstauskunft`,
`art9-katalog`, `pilot-seeds`, `abnahme-c-module`, `branchenmodule`, `branchen-*`, `rollen-failclosed`, `speicher-403/409`, `sv-orakel-schreibweg`,
`schichtverantwortung`, `leserechte`, `intelligence-planer-kern`, `kunde-abloesung`, `datenschutz-schutz`, `schutzmerkmale-sicht`
(91 Dateien, 2995 Tests) grün. Bestehende Tests unverändert. eslint auf die geänderten Dateien, `tsc -p jsconfig.json` sauber.

**Mutationen** (`p191-mutiere.mjs`, je einzeln, Quelle danach byte-gleich, `git diff` unverändert): gleicher Folgeposten (3 rot), Reihenfolge (1),
Altbestand nur referenzgleich (2), bekannt nur Anfangsposten (3), Wechsel am Dienstbeginn (1), nicht bewertbar still in der Lage (1),
Doppelzählung (5), Alleinarbeit (1), Kundenrolle darf (1), Demo darf (1), Serverprüfung fehlt (1), Sicht Objekte (1), Wachbuch (1),
Objektbericht (1), Befund still (1), Auswahl verwirft Wechsel (1), Oberfläche ohne Meldung (1), verwaiste Einteilung (1) – 18 von 18 erkannt.

**Nicht belegt / offen.** Unabhängiges Review (Opus: Datenmodell, Rechte), E2E (WP-19.13), Fachfragen PW-1…PW-5.

### Nachtrag Review #604 (Opus: Freigabe; Kopf vorher 2f0040d6)

- **(a)** Neuer Fall: Kundenrolle und Demo ändern eine **bestehende** Liste (gleicher Schlüssel, andere Uhrzeit) → abgewiesen, gespeicherter Wechsel unverändert. Mutation M11 (`!hat(alt, k)` statt Wertvergleich) ist jetzt rot.
- **(b)** Neuer Fall Alleinarbeit: Zum knappsten Zeitpunkt ist niemand auf dem Posten, zu einem anderen genau eine Person → Hinweis. Gegenprobe: knappster Zeitpunkt zwei Personen, nie genau eine → kein Hinweis. Mutation M9 (Hinweis nur nach `ist.length`) ist jetzt rot.
- **(c)** `postenWechselZusammen` weist die Rolle `subplaner` ab; Unverändertes lässt es durch.
- **(C2)** Formulierung präzisiert (W2, W7, Testname): Der Planer **schreibt** `postenPlan` nie. Fachprüfung (`fachpruefung.mjs`, Andockpunkt A2) und Einsatzprüfung (`engine/einsatz.mjs`) lesen ihn **indirekt** über `branchenBefunde` → `postenBefunde`, nur als Befundart „branche“ (Hinweis, `sperrtBefund` = false). Der Test belegt genau das: kein Vorkommen des Feldes in Planer, Fachprüfung und Zeiterfassung (also kein Schreiben); der Leseweg über `branchenBefunde`; für alle Fallarten (Wechsel, nicht bewertbar, Einzelkennung, unlesbar) nur Befunde der Art „branche“, die nie sperren.
- **(C6)** Oberfläche: Kontextfeld `postenWechsel` (`src/module/zugriff.js`): Leitung/Planung und nie in einer Demo-Sitzung. In der Demo sind die Felder „Wechsel hinzufügen“/„entfernen“ ausgeblendet, die Abschnitte bleiben lesbar. Die Einteilung des Anfangspostens bleibt wie bisher. Der Server bleibt maßgeblich (Demo → abgewiesen). Tests „Kontext“ und „eingehängt … Demo“.
- **(C4) Bekannte Grenzen, dokumentiert, nicht geändert:**
  - *Zeitumstellung:* Wechselzeitpunkte und Dienstfenster rechnen mit der Uhrzeit (nominale Minuten), wie die Dienstarten selbst. In der Nacht der Umstellung ist eine Uhrzeit in der doppelten Stunde (Ende Oktober, 02:00–03:00) nicht eindeutig: Sie gilt nominal, und welche der beiden realen Stunden gemeint ist, bildet das Modell nicht ab. In der fehlenden Stunde (Ende März) entsteht ein nominaler Abschnitt ohne reale Dauer. Die Zählung bleibt nominal und konsistent, die reale Dauer weicht dort um eine Stunde ab.
  - *Pause als Postenzeit:* Die Abschnitte decken den ganzen Dienst einschließlich Pause (es gibt kein Pausenmodell je Posten). Die Besetzung während der Pause wird nicht abgezogen.
- **C3, C5, C7, D:** laut Koordinator nicht merge-blockierend, hier nur benannt. Der Wortlaut lag diesem Schreiber nicht vor (kein Review-Kommentar im PR), daher keine Änderung.

**Belege (lokal, TZ=UTC, ein vitest-Prozess).** `modul-posten-wechsel` 39 Fälle (vorher 36). Regression: dieselbe Gruppe wie oben plus `intelligence-anheften`, `acc45-status`, `doku` (94 Dateien, 3048 Tests) grün. Mutationen `p191-mutiere.mjs` jetzt 23 (neu: M9, M11, C6 Kontext, C6 Einhängung, C2 Posten-Befund sperrt): 23 von 23 erkannt, Quelle danach byte-gleich, `git diff` unverändert. eslint, tsc sauber.

## PW-4 Serverprüfung (2026-11-29)

Betreiberentscheidung PW-4 (`BETREIBERAUFGABEN.md`): serverseitige Datenintegrität ist verbindlich; kleinste Validierung gegen den aktuellen Dienststand. Branch `acc45/wp19-1-pw4-serverpruefung`, Basis `origin/integration/release-v4` @ `c6063fb6`.

**Befund.** Vorher prüfte der Server nur die Form eines Wechsels (`pruefePostenPlan`); dass der Zeitpunkt zum Dienst der Person passt, sicherte allein die Oberfläche (`wechselSetzen`). Ein Schreiben am Client vorbei konnte also einen Wechsel auf einen Tag ohne Dienst oder außerhalb des Dienstes speichern (er wäre dann „nicht bewertbar“, W5, aber gespeichert).

**Regel.** `postenWechselImDienst` (`server/lib/modul-posten.mjs`), aufgerufen aus `postenZusammen` (Schreibweg `rechte.mjs`, Voll- und Teilweg gemeinsam; der Dienststand kommt aus `dienstAm` von `fachpruefung.mjs`, übergeben als Option, damit `modul-posten.mjs` rein bleibt): Für jeden **neuen oder geänderten** Wechsel (Liste im Postenplan) hat die Person an dem Tag einen Dienst (Abweichung, sonst Schichtfolge; nicht bei Abwesenheit, Austritt, gesperrt) mit bekannten Zeiten bis 24 Stunden, und `postenZeitraeume` gibt ein Ergebnis (jeder Zeitpunkt echt nach Beginn und vor Ende, auch über Mitternacht, in Dienstreihenfolge). Keine neue Zeitlogik. Ergebnis wie die übrigen Modulprüfungen: `{ verweigert: "Postenwechsel am <Tag>: …" }` (Text, kein eigener Code, kein Name).

**Grenzen/Entscheidungen.**
- *Beginn und Ende selbst* sind **kein** gültiger Wechselzeitpunkt (Abschnitt der Länge null; wie `wechselSetzen`: `r <= 0 || r >= dauer`). Gültig sind Beginn + 1 min bis Ende − 1 min. Das weicht von der Lesart „Beginn ≤ t“ ab (offene Frage unten).
- *Altdaten* (unveränderter Wert nach Wert) und *Einzelkennungen* blockieren nie. Ändert sich nur der Dienst nach dem Speichern, bleibt W5 (nicht bewertbar, sichtbar).
- *Dienststand* ist der geschickte Stand: Abweichung und Wechsel im selben Schreibvorgang zählen zusammen.
- *Ausnahmeweg Art. 16/17* (`bekannt: false`) und Aufrufer ohne `dienstAm` unverändert. Modul-Registry unverändert „geplant“; Schreibwege anderer Module nicht berührt.
- *Zeitumstellung:* nominale Uhrzeiten wie die Dienstart (C4): Nachtdienst 22:00–06:00 hat in beiden Umstellungsnächten (28.→29.03.2026, 24.→25.10.2026) dasselbe Fenster; 02:30 gilt nominal.
- Nicht erfasst: Dienstarten des Typs `posten` (aus einem Gruppendienst besetzt) rechnet nur die Oberfläche (`dienstAm` kennt sie nicht); es gilt die Dienstkennung der Abweichung.

**Tests (TZ=UTC, `--maxWorkers=1`, einzeln).** Neu `pruefungen/wp19-1-pw4-wechselzeit.test.js`, 17 Fälle (feste Uhr 2026-11-20, feste Tage): im Dienst, Randwerte (Beginn, Ende, ±1 min), mehrere Wechsel/Reihenfolge, Nachtdienst über Mitternacht, Umstellungsnächte 29.03. und 25.10.2026, Person ohne Dienst (frei, Betriebsfolge, Abwesenheit, unbekannt), Dienst ohne Zeiten/über 24 h/unbekannte Kennung, Altdaten, Einzelkennung, ohne `dienstAm`, Ausnahmeweg, echter Schreibweg (Leitung, Planung, gleicher Schreibvorgang, Modul „geplant“). Verdrahtet in `pruefung:wp-nachtraege`. Bestehend unverändert grün: `modul-posten-wechsel` 39, `modul-posten` 20, `modul-posten-pflege` 28, `modul-kern-nachtrag3` 25, `modul-b1-schreibweg` 16, `pilot-seeds` 43. Einzige Änderung am bestehenden Test: `T` in `modul-posten-wechsel.test.js` ist jetzt ein Werktag (Testbetrieb: Früh Mo–Fr), weil der Server nun den Dienst prüft; keine Aussage abgeschwächt.

**Folgepunkte C4/C5 (2026-11-29, Review #657).** Performance: Maps statt Suche je Eintrag (gemessen mit 400 Personen, 4.000 Abwesenheiten, 20.000 neuen Wechseln: Dienstprüfung vorher rund 4,5–6,5 s gegenüber rund 0,4–0,6 s ohne sie, jetzt rund 0,6–0,8 s); HTTP-Negativtest Teilweg (`modul-b1-schreibweg.test.js`, Abschnitt PW-4: Wechsel außerhalb des Dienstes und ohne Dienst abgewiesen mit „Postenwechsel am <Tag>: …“, Gegenprobe im Dienst gespeichert).

**Mutationen** (je einzeln, Quelle danach byte-gleich): Prüfung entfernt (12 rot), Person ohne Dienst durchgelassen (4), Altdaten mitgeprüft (2), Grenze `bis <= von` → `<` (Beginn/Ende zulässig, 7), `rechte.mjs` ohne `dienstAm` (3), Ausnahmeweg mitgeprüft (1), kein Umlauf über Mitternacht (4), Dienst ohne Zeiten durchgelassen (1) – 8 von 8 erkannt.

**Offen.** (1) Soll der Wechsel genau zum Dienstbeginn zulässig sein (Beginn ≤ t)? Aktuell nein, weil der erste Abschnitt dann die Länge null hätte und „nicht bewertbar“ wäre. (2) Review, E2E (WP-19.13) und die Stufen im SSOT bleiben unverändert; Modul bleibt `geplant`.
