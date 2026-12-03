# Offene Entscheidungen — Konsolidierung (W8, 2026-12-03)

Grundlage: `docs/kennzahlen/funktionen.json` (24 Funktionen mit entwickelt = „teilweise“), `docs/acc45/SCHALTERPLAN.md` §6,
`docs/acc45/ENTSCHEIDUNGSLISTE.md`, WP-19-Nachweise (W7), `docs/acc45/work-packages.json`. Keine Produktion angefasst.
Jede Frage nennt eine Empfehlung. Entschieden ist erst, was der Betreiber hier oder in der Entscheidungsliste festhält.

## 1. Sortierung der 24 Funktionen

**(a) Es fehlt nur Bauarbeit, ohne offene Betreiberentscheidung**

| Nr | Funktion | Was fehlt | Zuständig | Stand |
|---|---|---|---|---|
| D14 | Neues Design | 37 Betrieb (dunkle Betriebskarte, Wohnbereichsliste) | W3 (App.jsx) | 04 Übergabe am 2026-12-03 gebaut (W8, test-first: `pruefungen/w8-uebersichten-3.test.js`); Design 46/47 |
| P18 | Planfreigabe, Entwürfe nicht an Beschäftigte | WP-23 Option C (veröffentlichter Plan getrennt vom Entwurf), am 2026-11-29 entschieden; geschätzt 21–36 PT | eigenes Paket (Planer- und Speicherkern), nicht W8 | zu groß für einen Schnitt; Teile T0/T5 hängen an WP-I7/WP-I9 |

**(b) Wartet auf eine Entscheidung oder einen äußeren Blocker**

| Nr | Funktion | Blocker | Art | Frage unten |
|---|---|---|---|---|
| W2 | Preise und Preisrechner | Pakete Zustand 3, kein Preis (WEBSITE-W4/W7) | Entscheidung | E-6 |
| W3 | Kontakt, Vorführung anfragen | nur `mailto`; ein Serverformular braucht den Mailweg (D5, SMTP 535) | Entscheidung, Betrieb | E-10 |
| W4 | Rechtsseiten | Rechtsfreigabe (E-18, WP-36) | extern | — |
| D13 | Rechtliches in der Anwendung | Platzhalter, WP-36 | extern | — |
| Z10 | Kontowiederherstellung Zugangscode | WR-4, Mailweg, Grenzwerte | Entscheidung | E-7 |
| Z11 | Betreiber-Wiederherstellung | I.5/I.6 (SCHALTERPLAN §6 B1/B2) | Entscheidung | E-8 |
| Z22 | Zweiter Faktor am Konto | OPT-4 (E1–E4); Konten erst mit Registrierung (Mailweg) | Entscheidung, Betrieb | — |
| P6 | Planwirkung der Schichtmodelle | Stichtag, P2-24 b, P2-28 bis P2-31 | Entscheidung | E-9 |
| K1–K4 | Pakete Sicherheit, Pflege, Klinik, Industrie | Paketbeschreibung, `PAKET_FREIGABEN` leer | Entscheidung, kostenpflichtig | E-6 |
| R10 | Interne Vorgaben, Tarifwerk | WP-I4 Fragen 1, 3, 4, 5 und Betriebsratssicht | Entscheidung | — (Liste in WP-I4) |
| R13 | Planer: Verbessern | WP-I9 Review #621 ohne Freigabe | Review, Entscheidung | — |
| R15 | Intelligence-Steuerung | WP-I16: neues Schreibrecht des Betriebsrats (`CENTRIC_KI_BR_PAUSE`) rechtlich nicht freigegeben | Rechtsprüfung | — |
| R16 | Intelligence mit Sprachmodell | Anbieter, AVV, Gateway (E-25 bis E-28) | Entscheidung, kostenpflichtig | — |
| R17 | Hilfe-Assistent | „an“ braucht einen Antwortdienst (E-25/E-26) | wie R16 | — |
| S6 | Lohnexport | WP16C-Q10, LOHN-A-6 (Fachfragen), kein amtliches Format | Fachentscheidung | — |
| S7 | Korrekturrevisionen | E-29 externe Prüfung | extern | — |
| D11 | Telefonschale | echte Geräte (E-2, E-3, E-5), Kartenansicht (wp40-Frage 6) | Geräte, Entscheidung | — |
| D15 | WCAG 2.2 AA | SCHALTERPLAN §6 B3 bis B8, Geräte- und Screenreaderprüfungen, axe als CI-Pflicht | Entscheidung, Geräte | — |
| B8 | Externer Alarm | Dienst wählen (E-8), dann nur `CENTRIC_ALARM_WEBHOOK` setzen | Entscheidung | — |

Dazu kommen Punkte, die keine eigene „teilweise“-Zeile haben, aber die Module M1–M12 und K1–K4 betreffen (W7). Sie stehen
unten als E-1 bis E-4. E-5 betrifft die Zeitachse 07 (D14).

## 2. Entscheidungen mit Empfehlung

**E-1 Wachbuch: Einheit eines Eintrags (WP-19.2, M-WB1, R-10).** Stand des Codes (geprüft W7, 2026-12-03):
- Die Maske schreibt über `POST /api/wachbuch` (`modul-wachbuchweg.mjs`). Dieser Weg nimmt **keine** Einheit an (`einheitId` im Rumpf
  → 400). Alle Einträge aus der Oberfläche sind ohne Einheit.
- Die Schichtverantwortung sieht nur Einträge mit ihrer Einheit (`WACHBUCH_ZUGRIFF` SV = „einheit“; der Server filtert in `sicht.mjs` nach `eigeneEinheit` aus `rechte.mjs`, nie Pool, nie ohne Einheit).
  Folge: Sie sieht heute **keinen** Eintrag aus der Oberfläche. Ihre Wachbuch-Liste bleibt leer. Ein Eintrag landet also nicht bei der
  falschen, sondern bei gar keiner Schichtverantwortung.
- Nur der volle Speicherweg (`PUT /api/bestand`, Recht „planung“, ohne Maske) nimmt noch eine frei gewählte Einheit des Betriebs an.
- Die Schichtverantwortung selbst trägt nicht ein (`WACHBUCH_EINTRAG_ROLLEN` ohne SV; Frage R-1 an den Betreiber).
- Objekte und Posten haben heute **kein** Einheitsfeld (`modul-posten.mjs`). Eine Ableitung „aus dem Posten“ braucht also ein neues
  Sachfeld.
- Empfehlung: Der Server setzt die Einheit selbst, keine freie Wahl. Quelle entweder (a) ein neues Feld „Einheit“ am Objekt
  (Sachfeld, pflegen Leitung und Planung) oder (b) die eigene Einheit der schreibenden Person (`eigeneEinheit`). (a) ist fachlich genauer:
  Ein Springer schreibt für das Objekt, nicht für seine Stammeinheit. Bestehende Einträge ohne Einheit bleiben so; ein Nachtragen der
  Einheit wäre eine Änderung gespeicherter Einträge und ist ausgeschlossen (W2 a). Den vollen Speicherweg dabei auf dieselbe Regel stellen.
- Bauarbeit danach: W7, `modul-wachbuchweg.mjs`, `modul-wege.mjs`, bei (a) zusätzlich `modul-posten.mjs` und Posten-Maske, etwa 1 PT
  (b) bzw. 1,5–2 PT (a).

**E-2 Archiv der Bereichszuordnungen: Entfernen freigeben? (`ARCHIV_ENTFERNEN_FREIGEGEBEN = false`, E8, E10, E11).**
- In der Oberfläche gibt es heute nur den Export (JSON mit Anzahl, Bytes, SHA-256-Prüfsumme). Die Schaltfläche „Archivieren und
  entfernen“ ist gesperrt. Vor der Freigabe heißt der Hinweis „Archivieren ist noch nicht freigegeben – bitte den Betreiber
  ansprechen“, erst danach „Bitte archivieren“ (W7-6).
- Der Server ist fertig und **nicht** an die Konstante gebunden: `POST /api/bereichsprotokoll-archivieren` (nur Leitung, frisch
  angemeldet, Modul wirkt, Anzahl/Bytes/Prüfsumme müssen zum gelesenen Stand passen, Vermerk im selben Schreiben; Entscheidung
  2026-11-26, A1–A12). Die Sperre sitzt nur in der Oberfläche (`bereichsArchivEntfernen`).
- Empfehlung: Gesperrt lassen, bis Ablageort (DMS des Kunden), Aufbewahrungsfrist und Auskunfts-/Löschweg schriftlich
  festgelegt sind.
- Nach der Freigabe reicht die Konstante allein **nicht**: Die Maske ruft `bereichsArchivEntfernen` heute ohne `bestaetigt: true` auf,
  das Entfernen würde also abgewiesen. Es fehlt der Bestätigungsdialog („Export ist an einem geeigneten Ort abgelegt“). Bauarbeit danach:
  W7, etwa 0,5 PT mit Test und Browserprobe.

**E-3 Modulgrenzen in der Oberfläche (FN-21).** Betrifft **zwei** Parameter, beide `vorlaeufig`, Vorgabe 0 = keine Prüfung:
- Geteilte Dienste: `hoechstSpanneStunden` (0–24 h, Regel GETEILT-SPANNE-01, Matrix T2 b).
- Bereitschaftsdienst: `hoechstArbeitszeitStunden` (0–168 h je Woche einschließlich Bereitschaft, Regel BEREIT-HOECHST-01, R4 offen).
- Die Prüfungen sind gebaut. Der Server nimmt die Werte schon an (Moduleinstellung `parameter`, Bereichsprüfung, Eintrag im
  Modulprotokoll). Es fehlt nur die Maske. Eine Quellenangabe zum Parameter kennt der Server **nicht**; die gibt es heute nur
  bei Regelwerten (`REGELWERT_FELDER`: quelle, fundstelle, version …).
- Empfehlung: Die Grenzen nur mit Quelle einstellbar machen (Tarif oder Betriebsvereinbarung als Pflichtangabe, über Q-5). Es gibt keine
  gesetzliche Vorgabezahl.
- Bauarbeit danach: W7, Einstellmaske in `src/module/kern.jsx` für beide Parameter, Quellenfeld am Server (`branchenmodule.mjs`),
  etwa 1 PT. Nur die Maske ohne Quelle wäre etwa 0,5 PT.

**E-4 Wachbuch: Nachtrag zu einem Eintrag (WP-19.2, M-WB2, PS-S-07).**
- Der Server kennt `nachtragZu`, auch über `POST /api/wachbuch`. Er prüft: Ziel muss für die Rolle sichtbar sein (Beschäftigte nur
  eigene), kein Nachtrag zu einem Nachtrag. Die Leseansicht zeigt Nachträge schon unter dem Ursprungseintrag (`wachbuch.jsx`).
- Die Maske (`wachbuch-eintrag.js`) hat keinen Nachtragsbezug. Korrekturen sind heute neue Einträge, der Hinweis in der Maske sagt das.
- Der Schreibweg für Beschäftigte ist **schon offen** (WB-1, Betreiberentscheidung 2026-11-30): `WACHBUCH_EINTRAG_ROLLEN` =
  Leitung, Planung, Beschäftigte, jeweils nur mit Posten-Einteilung am Tag (R-2), nur heute oder gestern (`WACHBUCH_RUECKTAGE = 1`).
  Der Hinweis gegen Gesundheitsdaten (Art. 9) steht schon an der Maske (`WACHBUCH_FREITEXT_HINWEIS`).
- Offen ist nur der Nachtragsbezug in der Maske. Dazu gehört die Frage, ob ein Nachtrag an dieselbe Frist (heute/gestern) gebunden ist:
  Heute gilt die Frist für das Datum des Nachtrags, nicht für den Ursprungseintrag.
- Empfehlung: In der Maske „Nachtrag zu …“ mit Auswahl unter den eigenen sichtbaren Einträgen anbieten, unveränderlich wie die
  Übergabe.
- Bauarbeit danach: W7, nur Oberfläche und Test, etwa 0,5–1 PT.

**E-5 Zeitachse 07 (SCHALTERPLAN §6 B9).**
- Am 2026-12-03 nach der Referenz gebaut: Die Woche ist waagerecht (eine Zeile je Tag, Achse 0–24), die Tagesansicht bleibt senkrecht. Das ist
  die umgekehrte Zuordnung der Empfehlung in B9.
- Empfehlung: So belassen, weil die Referenz die Woche waagerecht zeigt. Die senkrechte Woche ist nicht mehr erreichbar. Bitte bestätigen
  oder einen Umschalter verlangen (etwa 0,5 PT, W8).

**E-6 Paketbeschreibungen und Preise (K1–K4, W2, Z17; WEBSITE-W4/W7).**
- Ohne Beschreibung und Preis bleiben die Pakete bei Zustand 3 („in Vorbereitung“). `PAKET_FREIGABEN` bleibt leer.
- Empfehlung: Zuerst ein Paket im Pilot beschreiben (Sicherheit, dort sind die Module am weitesten). Dazu einen Preis je Modul oder Paket festlegen,
  danach Zustand 4 setzen. Die übrigen Pakete erst nach dem Pilot.
- Website und App lesen den Zustand schon. Danach ist nur Text- und Datenpflege nötig.

**E-7 Kontowiederherstellung Zugangscode (Z10; WR-4, WR-5, WR-7, I.2, I.3, I.12).**
- Der Vier-Augen-Weg ist gebaut und lokal grün.
- Es fehlen der Mailweg (D5), die Abgrenzung zum Betreiber (WR-4) und die Grenzwerte (I.12).
- Empfehlung: Erst nach funktionierendem Mailweg einschalten. Die Grenzwerte aus I.12 bestätigen oder anpassen. Den Offline-Rückweg des Betreibers auf den
  servernahen Weg beschränken (wie Z11 B1).

**E-8 Betreiber-Wiederherstellung (Z11).** Siehe SCHALTERPLAN §6 B1 und B2.
- Empfehlung: Vorerst bleibt es bei einem einzigen Betreiberkonto mit servernahem Rückweg (B1). Das gehört als Entscheidung in die Akten, mit einem Hinweis im INCIDENT-RUNBOOK.
- Einen zweiten personengebundenen Zugang (B2) erst bauen, wenn die zweite Person benannt ist.

**E-9 Stichtag der Schichtmodellwirkung (P6; `CENTRIC_SCHICHTMODELL_WIRKUNG_AB`).**
- Ohne gültigen Stichtag ist die Wirkung aus. Offen sind P2-24 b, P2-28 (Teilzeit und Urlaubskonto im eigenen Modell, berührt die Abrechnung offener
  Monate), P2-29 bis P2-31 und Review #431 Befund 4/5.
- Empfehlung: Stichtag zum ersten Tag eines noch nicht abgeschlossenen, nicht freigegebenen Monats (frühestens der Folgemonat).
- P2-28 nach Variante B (nur ab Stichtag, keine Rückwirkung auf offene Monate).
- Vorher die Vorprüfung ab Stichtag auf einer Datenkopie laufen lassen.

**E-10 Kontaktformular auf der Website (W3).**
- Empfehlung: Bei `mailto` bleiben, bis der Mailweg steht. Ein Serverformular braucht Spamschutz und Speicherfristen, ist also eine neue
  Datenverarbeitung mit eigener Datenschutzangabe. Erst danach bauen.

**E-11 Übergabe: „unveränderlich“ und trotzdem „Rückgängig“ (gefunden in der Sichtprobe 04, 2026-12-03).**
- **Was man sieht:** Nach „Übergabe abschließen“ meldet die App „Übergabe abgeschlossen. Sie ist ab jetzt unveränderlich.“
  Daneben steht im Hinweis der Knopf „Rückgängig“.
- **Fundstellen:**
  - `src/app/aktionen/stammdaten.js` Z. 123–137: `uebergabeSpeichern` schreibt über `mUpd` und ruft `melde(…)` auf.
  - `src/App.jsx` Z. 1453: `upd` legt vor jeder Änderung den ganzen Bestand auf den Stapel `verlauf` (Tiefe 3–20).
  - `src/App.jsx` Z. 1605–1606: `akt.zurueck` setzt den letzten Stand zurück.
  - `src/App.jsx` Z. 2126–2132: Jeder Hinweis zeigt „Rückgängig“, sobald der Stapel nicht leer ist, also nach jeder Änderung.
- **Was Rückgängig technisch tut (gelesen, nicht im Browser nachgestellt):**
  - Es stellt den Bestand von vor dem Abschluss wieder her. Die Übergabe ist damit lokal weg.
  - Beim nächsten Speichern geht der Bestand ohne sie an den Server.
  - Der Server lehnt nur doppelte Übergaben ab (gleicher Tag, Dienst und Einheit; `server/lib/rechte.mjs` `einheitsbezugVoll`, Z. 2058–2091). Das Entfernen oder Ändern einer gespeicherten Übergabe lehnt er dort nicht ab.
  - Die Unveränderlichkeit sichert heute also nur die Oberfläche (Felder gesperrt), nicht der Server.
- **Nebenbefund:** Der Server speichert als Empfänger `an` die erste andere Dienstart (`stammdaten.js` Z. 129). Die Ansicht nennt
  seit W8 die nächste Schicht nach Beginn (`folgeDienst`). Bei mehr als zwei Dienstarten können die beiden auseinanderfallen.
- **Empfehlung:**
  1. Beim Abschluss einer Übergabe kein „Rückgängig“ anbieten: ein Hinweis ohne Rücknahme, wie bei anderen endgültigen Schritten. Kleiner Bau in `App.jsx`/`stammdaten.js` (W3, etwa 0,5 PT).
  2. Serverseitig nur Anhängen zulassen: Felder bestehender Übergaben unveränderlich, nur `ergaenzungen` dürfen wachsen. Ausnahme ist allein der Löschlauf bzw. Art. 17 über den Ausnahmeweg. Etwa 1 PT, mit Test (W6b/Sicherheit). Die Ausnahme muss der Betreiber festlegen.
  3. Den Empfänger `an` mit `folgeDienst` berechnen, damit Anzeige und gespeicherter Wert übereinstimmen (W8, klein).
