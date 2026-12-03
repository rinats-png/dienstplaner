# WB-1 — Eigener Wachbuch-Schreibweg `POST /api/wachbuch`

Stand 2026-11-30. Betreiberentscheidung 2026-11-30 (R2): eigener, abgesicherter Endpunkt für das Wachbuch, damit auch
die Wachleute (Beschäftigte) eintragen können. Dieses Dokument belegt die Rechtematrix aus den **vorhandenen**
Fachentscheidungen. Es erweitert keine Rechte darüber hinaus; wo eine Entscheidung fehlt, gilt die konservativste
Variante, und die Frage steht unten (Abschnitt 5).

**Modulstatus unverändert:** Das Wachbuch bleibt in der Registry `geplant`, ohne `abnahme` (G8, WP-19.13). Der neue Weg
prüft `modulAktiv` und ist deshalb heute für **jede** Rolle geschlossen (403 `MODUL_WIRKT_NICHT`, bis W14 L-2 am 03.12.2026 `WACHBUCH_MODUL_WIRKT_NICHT`; geprüft in
`pruefungen/wachbuch-endpunkt-registry.test.js`). Er öffnet sich erst mit dem Statuswechsel durch den Betreiber.

## 1. Code

| Teil | Datei |
|---|---|
| Kern (rein): Rollen, Form, Serverfelder, Tag, Posten-Bindung, Nachtrag, Wiederholung — als Moduldatei benannt, weil nur Kern und Module ein Modul abfragen dürfen (G10, Wächter N7 in `pruefungen/modul-kern-nachtrag.test.js`) | `server/lib/modul-wachbuchweg.mjs` |
| Handler (Bremse, Rumpfgrenze, Raumsperre, erwarteter Stand, Protokoll) | `server/funktionen/daten.mjs` (`pfad === "wachbuch"`) |
| Client-Weg | `src/speicher.js` `wachbuchEintragen` |
| Aktion (Serverstand nachladen oder genau den gespeicherten Eintrag spiegeln) | `src/app/aktionen/branchen.js` `wachbuchEintragen` |
| Oberfläche (Formular) | `src/module/wachbuch-eintrag.js` (neu, ungepinnt), eingehängt in `src/module/index.js` unter `WachbuchTages` |
| Rolle der Oberfläche | `src/module/zugriff.js` `wachbuchEintragenFuer`, `modulKontext().wachbuchEintragen` |
| Rechtematrix | `RECHTEMATRIX.md` Abschnitt 2 (neue Zeile), Fließtext Abschnitt 1 (Wachbuch) |
| Routeninventar | `pruefungen/routen-inventar.test.js` (`/api/wachbuch`) |

`src/module/wachbuch.jsx` ist gepinnt (`pruefungen/fixtures/v4-radiusstufen-basis.json`) und bleibt **unverändert**;
`kern.jsx` (gepinnt) ebenfalls. Kein Pin-Antrag nötig.

## 2. Rechtematrix `POST /api/wachbuch` (belegt)

| Rolle (Server) | Ergebnis | Beleg |
|---|---|---|
| Leitung (`leitung`) | eintragen **nur** mit Posten-Einteilung am Tag auf einem Posten des Objekts | R-2 („Planung und Leitung tragen nur dann ein, sonst nicht“), `docs/acc45/wp19-offene-fragen-agent.md`; W2 a |
| Planung (`planer`) | wie Leitung | R-2 |
| Beschäftigte (`mitarbeiter`) | eintragen **nur** mit Posten-Einteilung am Tag | WB-1 (Betreiberentscheidung 2026-11-30: eigener Weg für Wachleute); R-2 Spalte „Offen“: „Eigener Endpunkt für Wachleute (WB-1)“; Befund M-WB2 (`NACHHOLREVIEW-WP19-MODULE-2026-11-13.md`) |
| Schichtverantwortung (`subplaner`) | **403** | R-1 („Beschäftigte, Schichtverantwortung, Betriebsrat schreiben keines der Module“); WB-1 nennt nur die Wachleute; konservativ → Frage F-1 |
| Betriebsrat (`betriebsrat`) | **403** | W4 („Betriebsrat nichts“), R-1, R-3; `darf()` sperrt jede Änderung des Betriebsrats |
| Kundenrolle (`kunde`, Altrolle) | **403** | R-4: in `WACHBUCH_ZUGRIFF` „keiner“, Rolle wird nicht mehr vergeben; konservativ → Frage F-3 |
| Betreiber | **401/403** | keine Betriebsrolle (AV-Vertrag § 3, `rechte.mjs` `schreibumfang`) |
| Demo-Sitzung (jede Rolle mit `demo: true`) | **403** | wie Postenwechsel (`zugriff.js`: „nie in einer Demo-Sitzung“) |
| ohne Person / inaktive oder unbekannte Person | 400 / 403 | `aktivePerson` (SI-P2) |

Zusätzlich für **alle** eintragenden Rollen:

| Regel | Beleg |
|---|---|
| Modul wirkt (gebucht, eingeschaltet, nicht `geplant`, Mitbestimmung mit Grundlage bestätigt), sonst 403 | G6, R-9 (`modulAktiv`, `branchenmodule.mjs`) |
| Posten-Bindung am **gespeicherten** Postenplan (im selben Aufruf mitgeschickte Einteilung zählt nicht) | R-2, R-10 (`darfEintragen`, `modul-wege.mjs`) |
| `vonId`, `erfasst` setzt nur der Server; stehen sie im Rumpf → 400 `WACHBUCH_SERVERFELD` | W2 a („Verfasser und Erfassungszeit setzt der Server“) |
| keine `einheitId` über diesen Weg (→ 400); Einträge ohne Einheit | Befund M-WB1 (frei gewählte Einheit legt Freitext einer fremden Schichtverantwortung offen), R-10 offen; W4 a („nie Einträge ohne Einheit“ für SV) → Frage F-2 |
| nur anhängen; gespeicherte Einträge byte-gleich; Löschung nur über den Ausnahmeweg Art. 17 (`PUT /api/bestand` mit `moduldatenAusnahme`, unverändert) | W2 a, R-7, R-9 |
| Nachtrag nur zu einem Eintrag, den die Rolle sieht (Beschäftigte nur eigene, sonst „unbekannt“) | W4 b (Beschäftigte nur eigene Einträge, keine Offenlegung anderer) |
| nur heute oder gestern (Europe/Berlin) | entschieden (Betreiber 2026-12-03, `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` §2): gewöhnliche Einträge heute/gestern; Nachträge bis 7 Tage nach dem Ursprung, danach nur die Leitung mit Begründung |
| Mandant nur aus der Sitzung (`eigenerMandant`); jedes Feld außer den sieben erlaubten → 400 | R-8 |
| Rumpf ≤ 8 KB (413), Text ≤ 1000 Zeichen (422), Wachbuch ≤ 20 000 Einträge | `WACHBUCH_GRENZEN` |
| Bremse „schreiben“ vor jedem Protokolleintrag; Raumsperre + erwarteter Stand | Muster `POST /api/krankmeldung` (RB-2), WP-02/WP-45 |
| Protokoll: nur Kennung des Eintrags, Rolle bzw. Absagecode (dazu wie überall die handelnde Sitzung) — kein Text, kein Objekt, kein Tag, keine Uhrzeit | WP-14b (M1), Modulplan 2 (e) |

Lesen ist unverändert (W4 a+b, `sicht.mjs`): Planung/Leitung alles, Beschäftigte nur selbst Verfasstes, Schicht-
verantwortung nur die eigene Einheit (Einträge dieses Wegs haben keine Einheit → sieht sie nicht), Betriebsrat nichts.

## 3. Ablauf in der Oberfläche

Das Formular erscheint unter der Tagesansicht des Wachbuchs nur, wenn die Rolle eintragen darf (nicht Demo), eine Person
und die Aktion vorhanden sind, die Person am Tag auf einem Posten eines Objekts eingeteilt ist und der Tag heute oder
gestern ist; angeboten werden nur diese Objekte. Hinweis zum Freitext (keine Gesundheitsdaten, Dritte nur soweit nötig,
Modulplan 2 (e)). Nach Erfolg lädt die App den Serverstand nach (`serverstandNachladen`); gibt es ungespeicherte Arbeit,
übernimmt sie **genau den gespeicherten Eintrag der Antwort** (mit `vonId`/`erfasst`). Damit schickt das nächste Speichern
über `PUT /api/bestand` ihn byte-gleich mit — der vom Vorgänger beschriebene Fehler (lokal gebauter Eintrag ohne
Serverfelder → nächstes Speichern abgewiesen) tritt auf diesem Weg nicht auf (geprüft in
`pruefungen/wachbuch-eintrag-ui.test.js`). Den `etag` der Antwort übernimmt die Oberfläche nicht. Eine Kennung bleibt bis
zum Erfolg gleich: eine Wiederholung nach Verbindungsabbruch ergibt `wiederholt: true`, keinen zweiten Eintrag.

**Grenze (Befund B3, unverändert):** Die Moduloberflächen hängen in der Betriebsverwaltung (nur `org.edit` oder Planung),
und die Sicht der Beschäftigten enthält die Mitbestimmungsbestätigung nicht (Oberfläche: `modulAktiv` falsch). Beschäftigte
haben damit den **Serverweg**, aber noch **keinen Einstieg in der Oberfläche** → Frage F-5.

## 4. Nachweise

- `pruefungen/wachbuch-endpunkt.test.js` — Kern und HTTP über den Handler (Registry nur in dieser Datei per `vi.mock` auf
  `vorlaeufig`, wie der Lade-Haken der Browser-E2E; Mitbestimmungspflicht bleibt).
- `pruefungen/wachbuch-endpunkt-registry.test.js` — echte Registry: jede Rolle 403, nichts gespeichert.
- `pruefungen/wachbuch-eintrag-ui.test.js` — Oberfläche, Rollen gleich Server, Spiegeln der Serverfelder.
- Browser-E2E: nach dem Merge von #694 im Modul-Testserver-Muster (offen).

## 5. Fragen an den Betreiber

- **F-1 Schichtverantwortung:** Darf eine eingeteilte Schichtverantwortung (Schichtführer auf einem Posten) eintragen?
  Heute 403 (R-1; WB-1 nennt nur die Wachleute).
- **F-2 Einheit:** Soll der Server die Einheit des Eintrags aus der Zugehörigkeit der verfassenden Person am Tag ableiten
  (R-10, M-WB1), damit die zuständige Schichtverantwortung ihn sieht? Heute ohne Einheit (SV sieht ihn nicht).
- **F-3 Kundenrolle:** Bleibt die Altrolle `kunde` vom Wachbuch-Weg ausgeschlossen (R-4)? Heute 403.
- **F-4 Zeitfenster:** Wie weit darf ein Eintrag zurückreichen (heute nur heute/gestern), und gilt für Nachträge zu
  älteren Einträgen ein eigenes Fenster?
- **F-5 Einstieg für Beschäftigte:** Wo sollen Beschäftigte das Formular finden (eigene Ansicht „Mein Dienst“), und darf
  ihre Sicht dafür erfahren, dass das Wachbuch wirkt (nur „wirkt ja/nein“, ohne Grundlage und Bestätigende, B3)?
- **F-6 PUT-Weg:** Soll der bisherige Weg über `PUT /api/bestand` (Planung/Leitung/Kundenrolle mit Einteilung) für
  das Wachbuch bestehen bleiben oder zugunsten dieses Endpunkts geschlossen werden? Unverändert gelassen.
