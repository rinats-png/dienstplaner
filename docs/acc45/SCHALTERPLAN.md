# Schalterplan — was vor dem Einschalten fehlt (W5, 2026-12-03)

Quelle der Funktionen: `docs/kennzahlen/funktionen.json` (11 × live „nein“, 26 × „teilweise“). Schalter und Klassen:
`docs/acc45/RELEASE-SCHALTER.json`, `server/lib/schalter.mjs`, `docs/acc45/RELEASE-UNFERTIG.json`. Stand der Produktion laut
`docs/CENTRIC-STAND.md`. Basis: `acc45/steuerung-archiv` @ b8090f50 (in w5/integrationen gemergt). Keine Produktion angefasst.

**Klassen** (Auftrag § „nicht blind aktivieren“):
- **normal**: Einschalten ist eine reine Freischaltung ohne Datenwirkung auf Bestehendes; nach erfüllter Abhängigkeit
  ohne weitere Entscheidung möglich.
- **Betreiberfreigabe**: wirkt auf bestehende Daten, Rechte oder Zugänge, oder eine fachliche Entscheidung ist offen.
- **Notfall/destruktiv**: löscht oder schaltet Schutz ab; nie als Freischaltung.
- **kostenpflichtig**: Buchung, Abrechnung oder externer bezahlter Dienst.
- **kein Schalter**: Blocker ist Arbeit oder Betrieb, nicht eine Variable.

„Lokal grün“ heißt: auf diesem Stand mit dem Schalter im eingeschalteten Zustand geprüft (Vitest-Skripte, die beide
Zustände anfahren, und wo genannt Browser Ende zu Ende). Ein lokaler Lauf ersetzt die Live-Prüfung nicht.

## 1. Kurzfassung für die Produktion

| Schalter (Wert) | Klasse | Heute einschaltbar? | Was zuerst |
|---|---|---|---|
| `CENTRIC_ALARM_WEBHOOK=https://…` | normal (Konfiguration) | ja, sobald ein Ziel feststeht | Betreiber wählt den Dienst (E-8); Ziel muss `https://` sein |
| `CENTRIC_PUBLIC_REGISTRATION=true` | normal | **nein** | Mailweg (D5, SMTP 535) und `registrierung-bereit` = bereit (Z9) |
| `CENTRIC_MAILBESTAETIGUNG=angebot` | normal | **nein** | Mailweg (D5); ohne ihn bekommt jede Anforderung „versand“ |
| `CENTRIC_MAILBESTAETIGUNG=pflicht` | Betreiberfreigabe | nein | erst `angebot`, Quote der bestätigten Adressen ansehen |
| `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` | Betreiberfreigabe | nein | Bestand der Codes ohne Faktor, Ankündigung, Rückweg (OPT-2) |
| `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT=1` | sicher-aktiv, Betreiberhandlung | nach Z9 | Betreiber hat Faktor, Verwalterschlüssel erneuert |
| `CENTRIC_KONTOWIEDERHERSTELLUNG=1` | Betreiberfreigabe | nein | Mailweg (I.11 braucht ihn), WR-5/WR-7, Grenzwerte I.12 |
| `CENTRIC_SCHICHTMODELL_WIRKUNG=true` + `_AB` | Betreiberfreigabe | nein | P2-24 b, P2-28 bis P2-31, Review #431 Befund 4/5, Stichtag |
| `CENTRIC_HILFE_ASSISTENT=an` | normal, ohne Wirkung | wirkungslos | ohne eingehängtes Gateway gleich `suche` (E-25/E-26) |
| `CENTRIC_DATENSCHUTZLAUF=an` | **destruktiv** | nein | Betreiberentscheidung W-8, Sicherung, Vorschau auf Kopie |
| `PAKET_FREIGABEN` (Code) | **kostenpflichtig** | nein | Paketbeschreibung (Betreiber), Fachabnahmen WP-19.x |

Damit ist **keiner** der Schalter der 37 Funktionen heute sinnvoll einschaltbar außer dem Alarm-Webhook (sobald ein
Ziel feststeht). Der Engpass für sechs Funktionen (Z3, Z4, Z19, Z20, Z21, Z22) und D5 ist allein das SMTP-Postfach.
Nach dessen Freigabe ist die Reihenfolge: D5 live prüfen (Schrittliste aus W5-Auftrag 8) → `registrierung-bereit` →
`CENTRIC_PUBLIC_REGISTRATION=true` → `CENTRIC_MAILBESTAETIGUNG=angebot`.

## 2. Je Funktion

| Nr | Funktion (live) | Schalter / Blocker | Klasse | Abhängig von | Vor dem Einschalten lokal geprüft sein muss | Lokal Ende zu Ende |
|---|---|---|---|---|---|---|
| Z3 | Konto-Anmeldung E-Mail/Passwort (teilweise) | kein eigener; Konten entstehen erst mit Z4 | folgt Z4 | Z4 | Anmeldung, falsches/altes Passwort, Konto ohne Betrieb, Betrieb öffnen | **grün**: Browser `schalter-registrierung-w5` @1440/@390; Vitest `konto-anmeldeweg` |
| Z4 | Öffentliche Registrierung (nein) | `CENTRIC_PUBLIC_REGISTRATION=true` (nur genau `true`) | normal | D5 Mailweg; Z9 (Bereitschaft verlangt Verwalterschlüssel mit Faktor) | Registrierung → Mail → Link (Token nur im Fragment) → Passwort; Missbrauchsgrenzen; `werkzeug/registrierung-bereit.mjs` | **grün**: Browser (lokaler TLS-SMTP) @1440/@390; Vitest `registrierung`, `-schalter`, `-http`, `mail-ablaeufe-smtp-w5` |
| Z8 | Zweiter Faktor Leitung/Planung (teilweise) | `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` (nur genau `1`) | Betreiberfreigabe | Zugänge ohne Faktor müssen einrichten können (Ersteinrichtung, Rückweg neuer Code; OPT-2 für Konto-Betriebe) | Codes ohne Faktor zählen, Ersteinrichtung je Rolle, Demo-Ausnahme | **grün** (Konto-Weg mit Pflicht: Browser @1440/@390); Vitest `betreiber-zweifaktor`, `konto-faktor-pflicht`, `be2-a1-zweiter-faktor` |
| Z9 | Betreiber-Anmeldung mit 2FA (teilweise) | kein Schalter: Betreiber richtet Faktor ein, dann `verwalter-erneuern.py`; danach `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT=1` | Betreiberhandlung | — | `pruefung:betreiber-zweifaktor` | Vitest grün; Live-Schritt beim Betreiber |
| Z10 | Kontowiederherstellung Zugangscode (nein) | `CENTRIC_KONTOWIEDERHERSTELLUNG=1` | Betreiberfreigabe | D5 (Trägerbenachrichtigung I.11, gebaut); WR-4 (Offline-Werkzeug), WR-5/WR-7; I.2, I.3, I.12 offen | Verlust melden → zwei Leitungen → Einlösen; Mail „Verlust gemeldet“/„Faktor ersetzt“; Ausschalten bei laufendem Fall | Vitest `kontowiederherstellung-verlust` (siehe 3), Mails über SMTP in `mail-ablaeufe-smtp-w5` grün; Oberfläche nicht im Browser geprüft |
| Z11 | Betreiber-Wiederherstellung (nein) | nicht gebaut (WR-BETREIBER) | kein Schalter | Betreiberentscheidung | — | — |
| Z17 | Pakete zubuchen (teilweise) | `PAKET_FREIGABEN` in `server/lib/paketstand.mjs` (Code, leer); Pilot je Betrieb | kostenpflichtig | Paketbeschreibung (Betreiber), Zustand ≥ 4 je Paket | Freigabe mit Datum/Person/Nachweis, Abrechnung `pilotImZeitraum` | Vitest `modulaktiv`, `branchenmodule` (siehe 3) |
| Z19 | Bestätigung der Mailadresse (nein) | `CENTRIC_MAILBESTAETIGUNG=angebot` (später `pflicht`) | `angebot` normal, `pflicht` Betreiberfreigabe | D5 | Code anfordern → Mail → einlösen; Tagesgrenzen; Demo-/Testräume nur mit `CENTRIC_TESTRAUM_MAIL` | **grün**: Browser Z19 @390 (Beschäftigte, Mehr → Benachrichtigungen); Vitest `mail-push-handler` |
| Z20 | Passwort zurücksetzen (nein) | kein eigener | folgt Z4 | D5, Z4 | vergessen → Mail → Link → neues Passwort; altes gilt nicht mehr | **grün**: Browser @1440/@390; Vitest `registrierung-http`, SMTP-Mails |
| Z21 | Konto ohne Betrieb: Testbetrieb (nein) | kein eigener | folgt Z4 | Z4; mit Z8-Pflicht Ersteinrichtung des Faktors | ein Testbetrieb je Postfach (Plus-Adressen teilen ihn, W6e) | **grün**: Browser ohne und mit Rollenpflicht @1440/@390 |
| Z22 | Zweiter Faktor am Konto (nein) | kein eigener (OPT-4) | folgt Z4 | Z4 | Einrichtung mit Ersteinrichtungscode, Wiederherstellungscodes, Anmeldung mit TOTP | **grün**: Browser mit `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` @1440/@390 |
| P6 | Planwirkung der Schichtmodelle (nein) | `CENTRIC_SCHICHTMODELL_WIRKUNG=true` + `CENTRIC_SCHICHTMODELL_WIRKUNG_AB` (ohne gültigen Stichtag wirkungslos) | Betreiberfreigabe | P2-24 b, P2-28 Teilzeitprofil, P2-29 bis P2-31; Review #431 Befund 4/5; Deploy-Hinweis „Clients neu laden“ | Vorprüfung ab Stichtag (gebaut, 3cfddc67), Teilrollen, Wiederherstellen | Vitest `imp6-mehrfachmodelle`, `import-schichtmodell-vorschau` (siehe 3); nicht als normal behandelt |
| T11 | Schichtzyklus-Import (teilweise) | Import live; Wirkung = P6 | wie P6 | P6 | wie P6 | wie P6 |
| M1–M12 | Branchenmodule (teilweise) | Paket nur im Pilot (`PAKET_FREIGABEN` leer) | kostenpflichtig | Fachabnahmen WP-19.1 bis 19.12, Mitbestimmung (M2) | Modul je Paket aktivierbar, inert ohne Freigabe | Vitest `branchenmodule`, `modulabnahme`, `modulaktiv` (siehe 3); Browser bei W7 |
| K1–K4 | Pakete Sicherheit/Pflege/Klinik/Industrie (teilweise) | Zustand 3, `PAKET_FREIGABEN` leer | kostenpflichtig | Paketbeschreibung (Betreiberentscheidung) | wie Z17 | wie Z17 |
| D3 | Schichtübergabe (teilweise) | Paket Pflege/Klinik nur im Pilot | kostenpflichtig | K2/K3 | wie M | wie M |
| R16 | Intelligence mit Sprachmodell (nein) | nicht eingehängt; kein Anbieter (E-25 bis E-28) | kostenpflichtig (externer Dienst) | Entscheidung Anbieter/Gateway | — | — |
| R17 | Hilfe-Suche und Hilfe-Assistent (teilweise) | `CENTRIC_HILFE_ASSISTENT=an` (heute `suche`) | normal, aber ohne Gateway wirkungslos | E-25/E-26 (Antwortdienst) | `an` ohne Gateway antwortet wie `suche` | Vitest `hilfe-assistent` (siehe 3) |
| D5 | Mailzustellung (nein) | `CENTRIC_MAIL_WEG=smtp` gesetzt; IONOS lehnt Anmeldung ab (535) | Konfiguration | Betreiber prüft Postfachpasswort | jede Mail-Art einmal über TLS-SMTP, Auto-Submitted, keine Personendaten | **grün**: `mail-ablaeufe-smtp-w5` (Auftrag 8), Browser-Kette oben |
| D14 | Neues Design (teilweise) | kein Schalter (`docs/kennzahlen/design.json`) | kein Schalter | W3/W4 | — | — |
| D15 | Barrierefreiheit WCAG 2.2 AA (teilweise) | kein Schalter (WP-40) | kein Schalter | — | — | — |
| B1 | Aufbewahrung, Löschlauf (teilweise) | `CENTRIC_DATENSCHUTZLAUF=an` (heute `vorschau`) | **destruktiv** | Betreiberentscheidung W-8, Sicherung mit Rückweg | Vorschau auf einer Datenkopie, Löschlauf-Bericht | Vitest `aufbewahrung`, `wp48-loeschlauf` (siehe 3); bewusst nicht mit `an` gegen Bestand gefahren |
| B8 | Überwachung mit externem Alarm (nein) | `CENTRIC_ALARM_WEBHOOK=https://…` | normal (Konfiguration) | Betreiber wählt Dienst (E-8) | Alarm kommt an; `http://` schaltet aus; keine Umleitung | **grün, neu**: `pruefungen/alarm-webhook-w5.test.js` (echter Server → lokaler HTTPS-Empfänger) |

Die 37 Einträge: 11 × „nein“ (Z4, Z10, Z11, Z19, Z20, Z21, Z22, P6, R16, D5, B8), 26 × „teilweise“ (Z3, Z8, Z9, Z17,
T11, M1–M12, K1–K4, R17, D3, D14, D15, B1).

## 3. Lokale Läufe (2026-12-03, Node 22, `--maxWorkers=2`)

Browser (Playwright, `--workers=2`, eigener Port 3298, Breiten 1440 und 390 aus der Spec):
- `E2E_PORT=3298 node e2e/schalter-lauf.mjs` — startet einen lokalen SMTP-Empfänger mit TLS, dann
  `e2e/schalter-registrierung-w5.spec.mjs` mit `CENTRIC_PUBLIC_REGISTRATION=true`, `CENTRIC_MAIL_WEG=smtp` (localhost),
  `CENTRIC_MAILBESTAETIGUNG=angebot`, `CENTRIC_TESTRAUM_MAIL=ja`: **3/3 grün** (Kette @1440, @390; Z19 @390).
- Dasselbe mit `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` und `CENTRIC_MAILBESTAETIGUNG=pflicht`: **3/3 grün** (Kette mit
  Ersteinrichtung des Faktors am Konto; Z19 unter Pflicht).
- Ohne `schalter-lauf.mjs` überspringt die Spec sich selbst (normale Läufe bleiben unberührt).

Vitest (Skripte fahren den Schalter selbst in beiden Zuständen an):

| Skript | Tests | Funktionen |
|---|---|---|
| `pruefung:registrierung` / `-schalter` / `-http` | 63 / 14 / 124 grün | Z3, Z4, Z20, Z21, Z22 |
| `pruefung:konto-anmeldeweg` | 21 grün | Z3 |
| `pruefung:mail-push-anbieter` (mit `mail-ablaeufe-smtp-w5`) / `-handler` / `-produktion` | 82 / 84 / 75 grün | D5, Z19, Z10-Mails |
| `pruefung:testraum-mail` | 16 grün | Z19 in Demo-/Testräumen |
| `pruefung:betreiber-zweifaktor` / `konto-faktor-pflicht` / `be2-a1-zweiter-faktor` | 95 / 8 / 14 grün | Z8, Z9, Z22 |
| `pruefung:kontowiederherstellung-verlust` | 65 grün | Z10 |
| `pruefung:hilfe-assistent` | 55 grün | R17 |
| `pruefung:imp6-mehrfachmodelle` / `import-schichtmodell-vorschau` | 412 / 44 grün | P6, T11 |
| `pruefung:aufbewahrung` / `wp48-loeschlauf` | 42 / 39 grün | B1 |
| `pruefung:gesund` (mit `alarm-webhook-w5`, neu) | 28 grün | B8 |
| `pruefung:modulaktiv` / `branchenmodule` / `modulabnahme` | 889 / 1390 / 113 grün | Z17, M1–M12, K1–K4, D3 |

## 4. Befunde

- Keine Fehler im Produktcode gefunden. Zwei Annahmen der neuen Spec waren falsch und sind dort berichtigt:
  (1) Plus-Adressen derselben Adresse teilen sich den einen Testbetrieb (W6e, gewollt); (2) die Antwort von
  `POST /api/registrierung` trägt nie einen Prüflink (gleichförmige Antwort, Versand nach der Antwort) — der Test liest
  den Link deshalb aus der lokal empfangenen Mail.
- Abhängigkeit, die im Betrieb leicht übersehen wird: Ein Testbetrieb aus der Selbstregistrierung (Z21) bekommt nur
  unter `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1` einen Ersteinrichtungscode für den zweiten Faktor. Ohne diesen Schalter
  öffnet die Leitung des Testbetriebs ihn ohne zweiten Faktor (`server/funktionen/anmeldung.mjs`, dokumentiert in
  BETRIEBSHANDBUCH/OPT-1). Wer Z4 einschaltet, sollte Z8 mitentscheiden.
- B8 war nur als Zustandsmaschine geprüft; der Weg über den echten Server zum Webhook ist jetzt Ende zu Ende geprüft.

## 5. Weitere Aus-Schalter (keiner der 37 Funktionen zugeordnet)

| Schalter | Klasse | Bemerkung |
|---|---|---|
| `CENTRIC_KETTE_AUS=1` | Notfall | Notfall-Rückfall der Kette; nie als Freischaltung |
| `CENTRIC_ZUSTELL_SPERREN_AUFHEBEN=ja` | Wartung, einmalig | hebt Empfängersperren auf; danach wieder entfernen |
| `CENTRIC_KI_BR_PAUSE=true` | Betreiberfreigabe | neues Schreibrecht des Betriebsrats (Pause der Intelligence) |
| `CENTRIC_ERSTLEITUNG_STRENG` | freigabepflichtig | nur nach Bestandsanalyse und Betreiberfreigabe |
| `CENTRIC_TESTRAUM_MAIL=ja` | Betreiberfreigabe | Mails aus Demo- und Testräumen (mit Tagesgrenzen); lokal im Schalterlauf an |
| `CENTRIC_PRUEFLINK=ja` | nie in der Produktion | wirkt unter `NODE_ENV=production` ohnehin nicht |
| `CENTRIC_ZWEIFAKTOR_PFLICHT=1` | sicher-aktiv | in der Produktion durch `NODE_ENV=production` schon wirksam |

## 6. Funktionen ohne Schalter: Z11, D14, D15 (Stand 2026-12-03, W5)

Diese drei Funktionen haben keinen Schalter: Was fehlt, ist entweder Bauarbeit oder eine Entscheidung. Gebaut wurde nur,
wo die Fachgrundlage eindeutig ist. Wo eine Entscheidung fehlt, steht unten eine Frage mit Empfehlung. Nichts davon ist
produktiv geändert worden.

### 6.1 Gebaut (test-first)

| Funktion | Was | Grundlage | Test |
|---|---|---|---|
| D15 | Korrekturformular (`ZeitFormular`, `src/ansichten/korrekturen.jsx`): Der Knopf „Antrag stellen“/„Korrigieren“ bleibt bedienbar. Die Bedingung „mindestens 10 Zeichen“ steht als Hinweis am Grund-Feld (`aria-describedby`). Wer ohne gültige Angaben sendet, sendet nichts und sieht den Fehler (`role="alert"`, `aria-invalid` am betroffenen Feld). | WP-40 Befund 2 (`docs/acc45/WP-40-BEFUNDE.md`, WCAG 3.3.1/3.3.3), dort als Lösung beschrieben | `pruefungen/korrektur-oberflaeche.test.js` (Pin „disabled“ mit Begründung geändert, neuer Test `zeitFormularFehler`) |
| D14 | Ansicht 13 Sondereinsätze nach der Referenz: Kennzahlreihe (Zeitraum mit Von/Bis, Anzahl, Stunden gesondert im Nachweis), Leerzustand mit „Ersten Einsatz anlegen“, Karte „Typische Sondereinsätze — zum Übernehmen“ (füllt nur das Formular vor; nur mit Recht zum Anlegen sichtbar) | `design/referenz/ansichten/hell/13_Sondereinsätze_1440x1024.png`, `docs/kennzahlen/design.json` (fehlende Blöcke waren benannt) | `pruefungen/w5-sondereinsaetze-13.test.js` (7 Tests, in `pruefung:querschnitt`) |

Kennzahlen danach: entwickelt 103/24/0 (vorher 103/23/1). Design 39/47 umgesetzt. `node werkzeug/kennzahlen.mjs pruefen` ist grün.

### 6.2 Fragen an den Betreiber (mit Empfehlung)

**Z11 Betreiber-Wiederherstellung.** Grundlage: WR-BETREIBER (`docs/acc45/work-packages.json`, BLOCKED). Die Akzeptanz
verlangt: keine Aktivierung, bevor zweite Vertrauensperson, Identitätsprüfung und Schutzmaßnahmen festgelegt sind. Keine
Mastercodes, kein universelles Notfallpasswort, keine Wiederherstellung nur über E-Mail. Dazu kommen
`docs/acc45/ENTSCHEIDUNGSLISTE.md` I.5 und I.6. Heute vorhanden ist nur der servernahe Rückweg
`werkzeug/betreiber-2fa-zuruecksetzen.mjs` (WP-32d). Er braucht einen gestoppten Server, Zugriff auf die Daten und den
Betreibercode. Er löscht den alten Faktor und startet die Ersteinrichtung neu. Deshalb steht Z11 jetzt auf entwickelt = teilweise.

- **B1 (I.5): Bleibt es bei einem einzigen Betreiberkonto?**
  - Empfehlung: Ja, vorerst. Die Wiederherstellung läuft dann ausschließlich über den servernahen Rückweg (SSH-Zugang zum VPS + Betreibercode).
  - Es gibt keinen Weg über das Netz.
  - Das ist der Zustand heute. Er muss nur als Entscheidung festgehalten werden (`BETREIBER-ENTSCHEIDUNG-KONTO.md`).
  - Risiko: Verliert die eine Person SSH-Zugang und Faktor zugleich, hilft nur der Hoster (IONOS-Konsole). Das sollte im INCIDENT-RUNBOOK stehen.
- **B2 (I.6): Welche Zweitfreigabe gilt, sobald es eine Wiederherstellung über das Netz geben soll?**
  - Empfehlung: Option „zweiter personengebundener Betreiberzugang“ (eigene Anmeldung mit eigenem zweitem Faktor, Freigabe im Vier-Augen-Verfahren wie bei Z10), keine externe Instanz.
  - Begründung: Das Muster ist in Z10 schon gebaut und geprüft.
  - Bauen erst, wenn diese zweite Person benannt ist. Eine selbst erfundene Zweitfreigabe ist laut I.6 unzulässig.

**D15 Barrierefreiheit.** Die offenen Punkte aus `docs/acc45/wp40-fragen.md` sind Gestaltungsentscheidungen, keine
Fehler mit eindeutiger Lösung. Deshalb sind sie nicht gebaut.

- **B3 (Frage 1, 2.5.8 Zielgrößen):**
  - Empfehlung: Die Planzellen (34 px) bleiben. 2.5.8 verlangt 24 px oder genügend Abstand; nach der Höhe ist das erfüllt, die Breite ist nicht gemessen.
  - Auf dem Telefon nur über die Telefonschale arbeiten (Ziele ≥ 44 px).
  - Messung auf einem echten Gerät beauftragen.
- **B4 (Frage 2, Fehlertext am Feld):**
  - Empfehlung: Nur die Formulare mit Pflichtfeldern umbauen (Anmeldung, Konto, Antrag, Korrektur, Abwesenheit, Person anlegen), nicht alle rund 40.
  - Vorbilder sind das Muster aus `ZeitFormular` (oben) und `hilfe-frage.jsx`.
  - Die Konto-Formulare (`src/konto.jsx`, W5) wären der nächste Schnitt.
- **B5 (Frage 3, `Seg` als Tabs):**
  - Empfehlung: Umstellen auf `aria-pressed`, ohne Tablist-Rolle. Das ist das ehrlichere Muster ohne Tafelbereich und Pfeiltasten.
  - Betrifft `pruefungen/bildersatz.mjs` und viele e2e-Selektoren (`getByRole("tab")`). Deshalb als eigener Schnitt mit W3.
- **B6 (Frage 4, Gruppe in main.jsx):**
  - Empfehlung: `role="group"` mit `aria-labelledby` wie bei der Branchenauswahl.
  - Klein, aber `src/main.jsx` ist gepinnt (v4-3b) und gehört W6b/W1. Bitte dort beauftragen.
- **B7 (Frage 5, Geo-Schalter „sofort“):**
  - Empfehlung: „Sofort“ meint die Anzeige (so umgesetzt). Die Serverbestätigung folgt.
  - Nur im Browser gegenprüfen, keine Änderung.
- **B8 (Frage 6, Abrechnungsdaten bei 430 px):**
  - Empfehlung: Querscrollen innerhalb der Datentabelle zulassen (1.4.10 nimmt Datentabellen aus).
  - Den Akzeptanztext auf „kein Querscrollen der Seite“ präzisieren, keine Kartenansicht bauen.

Weiter offen in WP-40, unabhängig von diesen Fragen:
- Prüfungen: 1.4.12 Textabstände, Zoom 200/400 %, Screenreader (NVDA/VoiceOver), Safari, echte Geräte.
- axe als CI-Pflichtprüfung.
- Diese Prüfungen brauchen Geräte bzw. eine Entscheidung zur CI und gehören nicht in einen W5-Schnitt.

**D14 Design.** Danach offen (teilweise):
- 02 Handbuch, 03 Hilfe, 04 Übergabe (nur mit Paket pflege/klinik erreichbar, Seed fehlt), 07 Zeitachse.
- 08 Monatsplan (W3/W4), 37 Betrieb, 39 Einstellungen, 44 Telefon Mein Plan.

Eine Betreiberfrage gibt es hier nur bei 07:
- **B9 (07 Zeitachse):** Die Referenz zeigt die Achse waagerecht je Tag, die App senkrecht mit Stunden links.
  - Empfehlung: waagerecht nach Referenz für die Tagesansicht, senkrecht für die Woche behalten.
  - Bitte bestätigen, denn das ändert die Bedienung.

Die übrigen Ansichten sind reine Bauarbeit nach Referenz. Zuständig sind W3/W8 (Rahmen und Ansichten bzw. Designumsetzung).
Bei 44 (Kalenderwochen-Blättern in `src/ansichten/mobil.jsx`) sind W3 (Telefonschale, gepinnt in
`v4-3b-telefonschale`) und W8 (46 Telefon Mehr) zuständig.
