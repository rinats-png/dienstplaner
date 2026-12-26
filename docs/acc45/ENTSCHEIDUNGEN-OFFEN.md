# Offene Entscheidungen — Konsolidierung (W8, 2026-12-03)

Grundlage: `docs/kennzahlen/funktionen.json` (24 Funktionen mit entwickelt = „teilweise“), `docs/acc45/SCHALTERPLAN.md` §6,
`docs/acc45/ENTSCHEIDUNGSLISTE.md`, WP-19-Nachweise (W7), `docs/acc45/work-packages.json`. Keine Produktion angefasst.
Jede Frage nennt eine Empfehlung. **E-1 bis E-15 sind am 03.12.2026 entschieden** (`docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`;
maßgeblich ist dort der Wortlaut des Betreibers, der Umsetzungsstand steht ebenda). Was weiterhin offen ist, steht in Abschnitt 3.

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
| W3 | Kontakt, Vorführung anfragen | nur `mailto`; ein Serverformular braucht den Mailweg (D5; SMTP funktioniert seit 03.12., Anmeldeprobe 04.12. AUTH 235) | Entscheidung, Betrieb | E-10 |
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
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Variante A: Einheit serverseitig aus Objekt/Posten, Zuordnung an Objekten/Posten nach Rechten pflegbar, Springer und Fremdeinsatz berücksichtigt, Alteinträge bleiben, alle Speicherwege mit derselben Regel. **Umgesetzt 2026-12-03 (W5, w5/wachbuch):** `wachbuchEinheit` in `modul-wachbuch.mjs`, `objektEinheitenSchutz` in `modul-posten.mjs`, Pflege in `posten-pflege.js`. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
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
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Entfernen bleibt gesperrt (Oberfläche und Server); Export und nichtdestruktive Archivierung bleiben; spätere Funktion vorbereiten; vergleichbare reine Client-Sperren suchen und schließen. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- In der Oberfläche gibt es heute nur den Export (JSON mit Anzahl, Bytes, SHA-256-Prüfsumme). Die Schaltfläche „Archivieren und
  entfernen“ ist gesperrt. Vor der Freigabe heißt der Hinweis „Archivieren ist noch nicht freigegeben – bitte den Betreiber
  ansprechen“, erst danach „Bitte archivieren“ (W7-6).
- Der Server ist fertig und seit 2026-12-03 **an die Konstante gebunden**: `POST /api/bereichsprotokoll-archivieren` (nur Leitung,
  frisch angemeldet, Modul wirkt, Anzahl/Bytes/Prüfsumme müssen zum gelesenen Stand passen, Vermerk im selben Schreiben; Entscheidung
  2026-11-26, A1–A12) antwortet ohne Freigabe mit 423 `archiv-entfernen-nicht-freigegeben` und entfernt nichts. Die Konstante steht in
  `server/lib/branchenmodule.mjs`; Oberfläche (`bereichsArchivEntfernen`) und Server lesen dieselbe. Die Sperre gilt nur für
  diesen manuellen Weg (Betreiberklarstellung zu E-2, 2026-12-03): Der Löschlauf nach der geprüften Aufbewahrungsregel entfernt
  fristfällige Zuordnungseinträge wie andere Modulprotokolleinträge und nennt die Zahl im Bericht; Archiv- und Lückenvermerke werden
  nach A4 nie fristfällig.
- Empfehlung: Gesperrt lassen, bis Ablageort (DMS des Kunden), Aufbewahrungsfrist und Auskunfts-/Löschweg schriftlich
  festgelegt sind.
- Nach der Freigabe reicht die Konstante allein **nicht**: Die Maske ruft `bereichsArchivEntfernen` heute ohne `bestaetigt: true` auf,
  das Entfernen würde also abgewiesen. Es fehlt der Bestätigungsdialog („Export ist an einem geeigneten Ort abgelegt“). Bauarbeit danach:
  W7, etwa 0,5 PT mit Test und Browserprobe.

**E-3 Modulgrenzen in der Oberfläche (FN-21).** Betrifft **zwei** Parameter, beide `vorlaeufig`, Vorgabe 0 = keine Prüfung:
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Beide Grenzen konfigurierbar, nur mit Pflichtangabe der Grundlage (Tarifvertrag/BV, Fundstelle, Gültigkeit); keine Unterschreitung zwingenden Gesetzes, nicht als gesetzlicher Wert dargestellt; vollständig in der Oberfläche. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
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
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Nachträge vollständig: Original unverändert, Nachtrag zu sichtbarem Ursprungseintrag mit Autor, Zeit und Bezug, Auswahl und Darstellung in der Oberfläche. **Umgesetzt 2026-12-03 (W5, w5/wachbuch):** Feld „Bezug“ in `wachbuch-eintrag.js`, Ansicht `wachbuch-ansicht.js`. Die Frist (heute/gestern) gilt weiter für das Datum des Ursprungs; ältere Einträge bekommen keinen Nachtrag (Frage an den Betreiber). Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Der Server kennt `nachtragZu`, auch über `POST /api/wachbuch`. Er prüft: Ziel muss für die Rolle sichtbar sein (Beschäftigte nur
  eigene), kein Nachtrag zu einem Nachtrag. Die Leseansicht zeigt Nachträge schon unter dem Ursprungseintrag (`wachbuch.jsx`).
- Die Maske (`wachbuch-eintrag.js`) hat keinen Nachtragsbezug. Korrekturen sind heute neue Einträge, der Hinweis in der Maske sagt das.
- Der Schreibweg für Beschäftigte ist **schon offen** (WB-1, Betreiberentscheidung 2026-11-30): `WACHBUCH_EINTRAG_ROLLEN` =
  Leitung, Planung, Beschäftigte, jeweils nur mit Posten-Einteilung am Tag (R-2), nur heute oder gestern (`WACHBUCH_RUECKTAGE = 1`).
  Nachträge: bis einschließlich 7 Kalendertage nach dem Ursprung, danach nur die Leitung mit Pflichtbegründung — verbindlich
  entschieden (Betreiber 2026-12-03, `ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md` §2), fest ohne Schalter, beide Schreibwege.
  Der Hinweis gegen Gesundheitsdaten (Art. 9) steht schon an der Maske (`WACHBUCH_FREITEXT_HINWEIS`).
- Offen ist nur der Nachtragsbezug in der Maske. Dazu gehört die Frage, ob ein Nachtrag an dieselbe Frist (heute/gestern) gebunden ist:
  Heute gilt die Frist für das Datum des Nachtrags, nicht für den Ursprungseintrag.
- Empfehlung: In der Maske „Nachtrag zu …“ mit Auswahl unter den eigenen sichtbaren Einträgen anbieten, unveränderlich wie die
  Übergabe.
- Bauarbeit danach: W7, nur Oberfläche und Test, etwa 0,5–1 PT.

**E-5 Zeitachse 07 (SCHALTERPLAN §6 B9).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Wie die HTML-Referenz (Woche waagerecht, Tag senkrecht), kein Umschalter; Bedienbarkeit und mobil prüfen. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Am 2026-12-03 nach der Referenz gebaut: Die Woche ist waagerecht (eine Zeile je Tag, Achse 0–24), die Tagesansicht bleibt senkrecht. Das ist
  die umgekehrte Zuordnung der Empfehlung in B9.
- Empfehlung: So belassen, weil die Referenz die Woche waagerecht zeigt. Die senkrechte Woche ist nicht mehr erreichbar. Bitte bestätigen
  oder einen Umschalter verlangen (etwa 0,5 PT, W8).

**E-6 Paketbeschreibungen und Preise (K1–K4, W2, Z17; WEBSITE-W4/W7).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Alle vier Pakete und zwölf Module technisch vollständig, für autorisierte Testbetriebe freischaltbar, Freischaltung getrennt von der Buchung, sachliche Paketbeschreibungen; Preise separat (weiterhin offen). Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Ohne Beschreibung und Preis bleiben die Pakete bei Zustand 3 („in Vorbereitung“). `PAKET_FREIGABEN` bleibt leer.
- Empfehlung: Zuerst ein Paket im Pilot beschreiben (Sicherheit, dort sind die Module am weitesten). Dazu einen Preis je Modul oder Paket festlegen,
  danach Zustand 4 setzen. Die übrigen Pakete erst nach dem Pilot.
- Website und App lesen den Zustand schon. Danach ist nur Text- und Datenpflege nötig.

**E-7 Kontowiederherstellung Zugangscode (Z10; WR-4, WR-5, WR-7, I.2, I.3, I.12).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Vier-Augen-Verfahren aktivieren, sobald Sicherheitsprüfung, Grenzwerte (I.12) und Missbrauchsschutz stehen; die konkreten Grenzwerte sind weiterhin offen (Vorlage folgt). Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Der Vier-Augen-Weg ist gebaut und lokal grün.
- Es fehlen der Mailweg (D5), die Abgrenzung zum Betreiber (WR-4) und die Grenzwerte (I.12).
- Empfehlung: Erst nach funktionierendem Mailweg einschalten. Die Grenzwerte aus I.12 bestätigen oder anpassen. Den Offline-Rückweg des Betreibers auf den
  servernahen Weg beschränken (wie Z11 B1).

**E-8 Betreiber-Wiederherstellung (Z11).** Siehe SCHALTERPLAN §6 B1 und B2.
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Ein personengebundener Betreiberzugang mit sicherem servernahem Notfallverfahren, ohne 2FA-Umgehung; Verfahren in Betriebshandbuch und Incident-Runbook. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Empfehlung: Vorerst bleibt es bei einem einzigen Betreiberkonto mit servernahem Rückweg (B1). Das gehört als Entscheidung in die Akten, mit einem Hinweis im INCIDENT-RUNBOOK.
- Einen zweiten personengebundenen Zugang (B2) erst bauen, wenn die zweite Person benannt ist.

**E-9 Stichtag der Schichtmodellwirkung (P6; `CENTRIC_SCHICHTMODELL_WIRKUNG_AB`).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Nur zukünftig, frühestens 01.01.2027, erster geeigneter nicht abgeschlossener und nicht freigegebener Monat; P2-28 Variante B; Vorprüfung auf Datenkopie. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Ohne gültigen Stichtag ist die Wirkung aus. Offen sind P2-24 b, P2-28 (Teilzeit und Urlaubskonto im eigenen Modell, berührt die Abrechnung offener
  Monate), P2-29 bis P2-31 und Review #431 Befund 4/5.
- Empfehlung: Stichtag zum ersten Tag eines noch nicht abgeschlossenen, nicht freigegebenen Monats (frühestens der Folgemonat).
- P2-28 nach Variante B (nur ab Stichtag, keine Rückwirkung auf offene Monate).
- Vorher die Vorprüfung ab Stichtag auf einer Datenkopie laufen lassen.

**E-10 Kontaktformular auf der Website (W3).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Kontaktformular vollständig auf der Website (Kontakt, Vorführung) mit Serverprüfung, Spam- und Missbrauchsschutz, Rate-Limit, Speicher- und Löschregeln, Zustellung über das IONOS-Postfach. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- Empfehlung: Bei `mailto` bleiben, bis der Mailweg steht. Ein Serverformular braucht Spamschutz und Speicherfristen, ist also eine neue
  Datenverarbeitung mit eigener Datenschutzangabe. Erst danach bauen.

**E-11 Übergabe: „unveränderlich“ und trotzdem „Rückgängig“ (gefunden in der Sichtprobe 04, 2026-12-03).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Abgeschlossene Übergaben unveränderlich, serverseitig erzwungen, „Rückgängig“ entfällt; Ergänzungen nur anhängend; Empfänger = tatsächlich folgende Schicht. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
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

**E-12 Markenfarbe der Bildmarke im Dunkelthema (Abgleich Design, 2026-12-03).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Im dunklen Seitenkopf helles Markenquadrat, dunkles C, Punkt in Markenfarbe; Favicon, App-Symbol und Startsequenz unverändert. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- **Was man sieht:** Die Bildmarke im Seitenkopf ist auch im Dunkelthema ein dunkles Quadrat (`#10222A`) mit weißem C. Auf der dunklen
  Kopfzeile verliert sie dadurch ihren Umriss. Die Referenz zeigt dort ein helles Quadrat.
- **Fundstellen:**
  - `src/marke.jsx` Z. 16–19: `MARKENFARBE = { grund: "#10222A", c: "#FFFFFF", punkt: "#0B7C7C" }`. Der Kommentar legt fest:
    „Die Markenfarben sind fest und folgen nicht dem Farbschema der Oberfläche.“
  - Dieselben Farben zeichnet die Canvas-Fassung für die Startsequenz (`src/marke.jsx` Z. 88–100). Laut Kopfkommentar Z. 8–12
    müssen beide Fassungen gleich zeichnen, sonst ruckt der Übergang.
  - Für die Wortmarke gibt es schon eine helle Fassung (`src/marke.jsx` Z. 46–58, `centric-wortmarke-hell.svg`).
  - Verwendet wird die Bildmarke in `src/gestalt/rahmen.jsx` (Z. 5, 29), `src/App.jsx`, `src/main.jsx`, `src/startbild.jsx` und `src/ui/logo.jsx`.
- **Zu entscheiden:** Darf die Bildmarke je nach Thema die Farbe wechseln? Das ist eine Markenfrage, keine technische.
- **Empfehlung:**
  - Eine zweite, freigegebene Farbstellung für dunkle Flächen anlegen: helles Quadrat, dunkles C, Punkt in Markengrün. Sie wird nur im
    Dunkelthema im Seitenkopf verwendet.
  - Technisch geht das über die Eigenschaft `hell` an `Marke`, wie bei der Wortmarke. Die Canvas-Fassung bekommt dieselbe Eigenschaft.
  - Favicon, App-Symbol und Startsequenz behalten die feste Farbstellung.
  - Aufwand etwa 0,5 PT (W3, mit Pin-Nachzug).
  - Bis zur Freigabe der Marke gilt der Punkt als bekannte Abweichung.

**E-13 Mitteilungsart `planGeaendert` nur für Rollen mit Planfreigabe (Review W6b, Befund I-10).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Verbindliche/dringende Planänderungsmitteilungen nur für Rollen mit Planfreigaberecht, serverseitig; vorläufige Änderungen eindeutig als vorläufig; Antragsablehnung als Antragsentscheidung; kein Verlust notwendiger Benachrichtigungen (deckt P18 I-10). Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- **Was gilt heute:** `planGeaendert` ist die stärkste Mitteilungsart, mit Mail, Push und „dringend“ (`server/lib/mitteilungen.mjs` Z. 36).
  Der Server nimmt neue Mitteilungen an, wenn:
  - die Person bekannt und eigen oder im Bereich ist,
  - Titel und Text die erlaubte Länge haben (`server/lib/rechte.mjs` Z. 2589–2603, `neuerEintrag`).
  Die Art beschränkt nur der Vorfilter, und der nur für `planFreigegeben` (RB-1):
  - `server/lib/mitteilungen.mjs` Z. 100–101 und 131: `planFreigegeben` wird ohne `planFreigegebenErlaubt` verworfen;
  - `server/lib/rechte.mjs` Z. 1687: `planFreigegebenErlaubt: darfPlanFreigeben(rolle)`.
  Für `planGeaendert` gibt es keine solche Schranke. Jede Rolle, die Mitteilungen für ihren Bereich anlegen darf, kann also
  „Dienst geändert“ mit Mail und Push auslösen, auch ohne Recht zur Planfreigabe. Mit eingeschaltetem Entwurfsmodell (P18) wird
  `planGeaendert` zur amtlichen Änderungsmitteilung. Das hebt das Gewicht des Befunds.
  Quelle des Befunds: `docs/acc45/P18-SCHNITT.md` auf `w7/module` (ca0b7f8d, Z. 134–137). Er ist dort ausdrücklich „nicht vorweggenommen“.
- **Fundstellen der Erzeuger in der Oberfläche:**
  - `src/app/aktionen/plan.js` Z. 66, 106, 154: Dienst geändert, Planänderung, Zusatzdienst.
  - `src/app/aktionen/plan.js` Z. 474: Antrag abgelehnt. Hier passt die Art nicht; `antragEntschieden` gibt es schon.
  - `src/app/aktionen/ausschreibung.js` Z. 87.
  - `src/app/aktionen/assistenz.js` Z. 66, 110.
- **Fundstellen der Erzeuger im Server:** `server/lib/bestaetigungen.mjs` Z. 151, 188, 208, 247. Diese sind nicht betroffen, weil der Server sie selbst schreibt.
- **Recht:** `darfPlanFreigeben(rolle)` = `plan.publish` mit vollem Schreibumfang (`server/lib/rechte.mjs` Z. 108–111).
- **Empfehlung:**
  1. Den bestehenden Vorfilter erweitern: `planGeaendert` wie `planFreigegeben` nur mit `darfPlanFreigeben(rolle)`, sonst still
     verwerfen. Das ist dieselbe Stelle (`mitteilungen.mjs` Z. 131, `rechte.mjs` Z. 1687), also etwa 0,5 PT mit Test (W6b).
     **Folge:** Ändert eine Rolle ohne Freigaberecht einen Dienst, zum Beispiel die Schichtverantwortung, bekommt die betroffene
     Person keine Mitteilung mehr. Will der Betreiber das nicht, dann gilt die Variante:
     - Für diese Rollen wird die Art auf eine nicht dringende Form herabgestuft, zum Beispiel `planGeaendert` ohne Mail;
     - verbindlich mitgeteilt wird erst mit der Veröffentlichung (P18-5).
     Empfohlen wird die Variante, sobald das Entwurfsmodell eingeschaltet ist. Vorher reicht Punkt 1.
  2. **Erledigt (W8, 2026-12-03, `pruefungen/w8-antrag-abgelehnt.test.js`):** Die Ablehnung eines Antrags (`plan.js` Z. 474) auf `antragEntschieden` umstellen. Diese Art ist auch nicht als dringend
     eingestuft. Klein, W3/W8.
  3. Die Spiegelliste `ZUSTELLARTEN` in `src/pruefung.jsx` bleibt unverändert. `pruefungen/zustellung-rechte.test.js` sichert den Gleichstand.

**E-14 Automatische Resturlaub-Hinweise beim Öffnen durch Leitung oder Planung (Sichtprobe, 2026-12-03).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Drei Betriebsmodi: nach Bestätigung (Vorgabe), automatisch, aus (mit Hinweis auf die eigene Pflicht); kein Mehrfachversand, keine Nachrichten aus Demo- oder Prüfbetrieben an echte Personen. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- **Was man sieht:** Beim ersten Öffnen ab Oktober meldet die App „N Hinweise zum Resturlaub verschickt.“ Das gilt für jede Person
  mit vollem Schreibumfang und `req.approve.unit` oder `org.edit`. Bestätigt wird nichts, und es gibt keinen Schalter. Im Dezember
  ist der Lauf in der Sichtprobe aufgefallen.
- **Fundstellen:**
  - `src/App.jsx` Z. 1376–1407: Der Effekt läuft einmal je Sitzung und ruft `urlaubshinweiseAnwenden` und `melde(…)` auf.
  - `src/app/navigation.js` Z. 163–166, `urlaubshinweiseAnlegen`: Hier steht, wer den Lauf auslöst. Betreiber nie, sonst voller
    Schreibumfang mit `req.approve.unit` oder `org.edit`.
  - `server/lib/regelwerk.mjs` Z. 945–989, `urlaubshinweisFaellig`: Fällig ab 1. Oktober bei offenem Resturlaub. Je Person einmal
    im Jahr, gemerkt an `urlaubshinweis` der Person.
  - `src/lib/zustellung.js` Z. 126–136 und `src/app/oeffnen.js` Z. 76 ff.: Die Hinweise gehen an alle aktiven Personen.
  - `server/lib/mitteilungen.mjs` Z. 41: Die Art ist `urlaubVerfaellt`, mit Mail, ohne Push.
- **Bewertung:** Fachlich ist das gewollt. Der Kommentar in `App.jsx` Z. 1376–1380 und die Rechtsprechung in `regelwerk.mjs` Z. 949, nach der der Arbeitgeber auf den Verfall
  hinweisen muss (EuGH C-684/16, BAG 9 AZR 541/15), stützen den Hinweis selbst. Offen ist nur, dass er still verschickt wird:
  - Die Person, die gerade öffnet, löst Mails an die ganze Belegschaft aus, ohne es zu wissen.
  - In Test- und Demobetrieben läuft dasselbe.
  - Abschalten kann man es nicht.
- **Empfehlung:**
  - Den Hinweis behalten, aber nicht mehr still verschicken. In der Oberfläche erscheint ein Band „N Resturlaub-Hinweise fällig“
    mit „Jetzt verschicken“ für die berechtigte Rolle.
  - Dazu eine Betriebseinstellung „Resturlaub-Hinweise: nach Bestätigung (Vorgabe) | automatisch | aus“.
  - Wer „aus“ wählt, sieht einen deutlichen Hinweis, dass der Betrieb die Hinweispflicht dann selbst erfüllen muss.
  - Aufwand etwa 1 PT (W3 Oberfläche, W8 Einstellung und Test).
  - Bis dahin kein Eingriff: Der heutige Lauf erfüllt die Pflicht.

**E-15 Bereichsumschalter auf Start (00) (Abgleich W3, 2026-12-03).**
- **Entschieden am 03.12.2026** (siehe `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`): Bereichsumschalter vollständig bauen: Bedarf und Ist je Einheit, Verlauf, bereichsbezogene Auswertungen und Prüfungen, keine betriebsweiten Werte als Bereichswerte, fehlende Bedarfswerte transparent. Die Empfehlung unten („Abweichung annehmen“) ist damit überholt. Empfehlung und Fundstellen unten bleiben als Herleitung stehen.
- **Was die Referenz zeigt:** Oben rechts auf Start steht ein Umschalter, der die Kacheln auf eine Einheit begrenzt.
- **Was gebaut ist:** Bedarf und Besetzung gibt es nur betriebsweit je Dienstart, nicht je Einheit. Das betrifft:
  - Heute im Dienst mit Ring,
  - Diese Woche,
  - Prüfung.
  Ein Feld für den Bedarf je Einheit gibt es im Bestand nicht; `src/lib/fachlogik.js` kennt nur `besetzungsVerlauf(m, ab, tage)`
  (Z. 2952). Der Umschalter bräuchte also eine neue Funktion: Bedarf je Einheit, Besetzung je Einheit, Prüfung je Einheit.
- **Fundstellen:**
  - `src/komponenten/startkacheln.jsx`: die Kacheln.
  - `docs/kennzahlen/design.json`, Ansicht 00, `abnahmeBeleg` (W3, nach 7babdbeb): Abnahme „Abweichung“.
- **Empfehlung:** Abweichung annehmen und den Umschalter nicht als Attrappe bauen. Ein Umschalter ohne Bedarf je Einheit würde nur
  die Namensliste filtern, während Ring und Zahlen betriebsweit blieben. Das wäre irreführend.
  - Besetzung je Einheit erst bauen, wenn Kunden mit mehreren Einheiten sie fordern: Datenmodell, Engine, Prüfung und Oberfläche,
    grob 3–5 PT, eigener Auftrag mit Review.
  - Bis dahin bleibt 00 in `design.json` bei „Abweichung“, mit diesem Verweis.

## 3. Noch offen

Stand 03.12.2026, aus „Weiterhin offen (Betreiber)“ in `docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-03.md`. Zu jedem Thema folgt eine
Vorlage mit Optionen und Empfehlung.

- Preise und Buchungsbedingungen (W2, Z17; zu E-6)
- konkrete Grenzwerte der Kontowiederherstellung, Vorlage folgt (Z10; zu E-7)
- KI-Anbieter, Modell, AVV, Kosten (R16, R17)
- rechtliche Voraussetzungen der P18-Aktivierung (H-32/H-33, 8a)
- Fachfragen Lohnexport (S6)
- Betriebsratsrechte und Mitbestimmung (M2, R10, R15)
- rechtliche Freigabe der Rechtstexte (W4, D13)
- externer Alarmierungsdienst, falls gewünscht (B8)

Weitere Betreiberfrage außerhalb der Liste „Weiterhin offen“ (Koordinator):

**BF Anonymisieren durch die Altrolle Kundenrolle:** Über `PUT /api/bestand` darf sie anonymisieren (Löschlauf, Einzelanonymisierung; unumkehrbar, Art. 17), über `POST /api/loeschlauf` nicht (RECHTEMATRIX). Optionen: (a) so lassen, bis die Altrolle abgelöst ist; (b) auch über PUT nur die Leitung (`anonymWechselFehler`, Kundenrolle verliert den Löschlauf); (c) Kundenrolle auch für `/api/loeschlauf` zulassen. Empfehlung: (b) mit der Ablösung der Altrolle. Bis zur Entscheidung gepinnt (`pruefungen/anonym-kundenrolle-pin.test.js`; Koordinator 2026-12-03)
