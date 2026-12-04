# CENTRIC – Funktionsübersicht mit Belegen (Stand 2026-12-03)

## 0. Aktueller Stand (Produktion `centric-dp:0ed91cc`, 08:42 UTC) und Kennzahlen

Maßgeblich für Status und Zählung ist dieser Abschnitt; er wird aus `docs/kennzahlen/funktionen.json` erzeugt
(`node werkzeug/kennzahlen.mjs schreiben`, geprüft von `pruefungen/kennzahlen.test.js`). Bericht für den Zweistundenbericht:
`node werkzeug/kennzahlen.mjs` (Funktionen, Design aus `docs/kennzahlen/design.json`, Gesamtfortschritt mit Formel).

Änderungen gegenüber der Fassung `b4c347a3` unten:
- Fortgeschrieben auf `centric-dp:0ed91cc` (08:42 UTC, Website-Release 20261203T080556600104308Z-3279282): Mailweg (SMTP) live,
  Registrierungs- und Rücksetzmail Ende zu Ende im isolierten Probecontainer mit gleicher Konfiguration geprüft (Koordinator). D5 → live *ja*,
  geprüft *teilweise*; Registrierung (Z4) bleibt aus, Mailbestätigung (Z19) nicht gesetzt, Z20 ohne Konten weiter *nein*.
  Der Absatz zu SMTP 535 unten ist damit überholt.
- *live* = im Image (Stand `609780b`, seit 0ed91cc fortgeschrieben) und produktiv konfiguriert. Neu wirksam: Selbststart, Demo, Teilspeicherung, Abschluss segmentweise/ohne Sperre,
  Import, Schichtmodell-Pflege, Hilfe-Suche, Web-Push (VAPID), Planer/Intelligence-Steuerung (`KI_STEUERUNG_PROZESS = "an"`), Betrieb für die Planung,
  persönliche Wirkung. Weiter aus: Schichtmodell-Wirkung, Kontowiederherstellung, öffentliche Registrierung; Mail konfiguriert, aber IONOS lehnt
  die Anmeldung ab (SMTP 535) → *nein*. Branchenmodule und Pakete: nur im Pilot je Mandant → *teilweise*.
- *live geprüft* nur mit Beleg am laufenden Produkt (Live-Suite `e2e/live`, Selbststart, Anmeldung aller fünf Rollen, Navigation hell/dunkel,
  Rechtliches ohne 404; Website byte-gleich; Gesundheit; Sicherungslauf). Lokale Ende-zu-Ende-Prüfungen (Push, Import) stehen nur im Beleg.
- Neu in der Liste: Z20 Passwort zurücksetzen, Z21 Konto-Testbetrieb, Z22 zweiter Faktor am Konto, D16 Navigation, D17 Schnellsuche. Die Verweiszeilen
  P7, T9, S9 (ohne eigenen Status) entfallen.
- Die Tabellen ab Abschnitt 1 bleiben als Fundstellenverzeichnis (Ort im Code, Rollen, Schalter); ihre Statusspalten sind vom Stand `b4c347a3`.

<!-- KENNZAHLEN:ANFANG (erzeugt: node werkzeug/kennzahlen.mjs schreiben; nicht von Hand ändern) -->

Stand 2026-12-03 · Entwicklung `acc45/steuerung-archiv@73cb0ceb` · Produktion `centric-dp:73cb0ceb (01:11 UTC)` · Quelle `docs/kennzahlen/funktionen.json`

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 109 | 18 | 0 |
| live (Image und produktiv konfiguriert) | 92 | 25 | 10 |
| live geprüft | 71 | 15 | 41 |

127 Funktionen · blockiert 66 (extern bzw. Betreiber offen 13 · entschieden, in Umsetzung 34 · interne Arbeit oder Prüfung offen 19) · fehlerhaft 0 · Funktionsfortschritt 80,4 % · Design 47/47 umgesetzt, abgenommen deckungsgleich 12 · gering 33 · Abweichung 2 · nicht vergleichbar 0 · nicht abgenommen 0 (Designfortschritt 89,6 %, `docs/kennzahlen/design.json`) · Gesamtfortschritt 82,9 %

- Wert je Spalte: ja = 1, teilweise = 0,5, nein = 0.
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft; Funktionsfortschritt = Mittel über alle Funktionen.
- Designansicht = 0,5 · Umsetzung + 0,5 · Abnahme. Umsetzung: umgesetzt = 1, teilweise = 0,5, offen = 0; „nicht zutreffend“ fällt aus dem Nenner.
- Abnahme (Bildvergleich mit der Referenz): deckungsgleich = 1, geringe Abweichung = 0,75, Abweichung = 0,25, nicht vergleichbar oder nicht abgenommen = 0.
- Gesamtfortschritt = (Summe Funktionswerte + Summe Ansichtswerte) / (Funktionen + zutreffende Ansichten).

| Nr | Bereich | Funktion | entwickelt | live | live geprüft | Blocker | Beleg |
|---|---|---|---|---|---|---|---|
| W1 | Website | Inhaltsseiten (Start, Funktionen, Branchen, Sicherheit, Über uns, Wissen, Rotation, FAQ, 404) | ja | ja | ja |  | Release 20261203T172920280918886Z-3416517 (Quelle 813555b9, Hallmark-Überarbeitung, Betreiber 18:29 MEZ): 26/26 Dateien öffentlich byte-gleich mit DIST-SHA256; 15 Seiten × 320/390/768/1440 × hell/dunkel (120 Aufrufe): 200, ohne Überlauf, ohne Konsolenfehler, axe 0; Fokusring 15/15 (Koordinator 03.12. 18:5x) |
| W2 | Website | Preise und Preisrechner | ja | ja | ja | Preise gelten öffentlich erst mit der Rechtsfreigabe der Vertrags-/AGB-Texte; bis dahin Stufenhinweis „noch nicht buchbar“ (P-1…P-7) | Release 20261203T172920280918886Z-3416517 (Quelle 813555b9, Hallmark-Überarbeitung, Betreiber 18:29 MEZ): Preise 69/159/299, Pakete 79/39/129/59, Zusatzstandort 49, 30 Tage, 24× „noch nicht buchbar“ je Betrag; Rechner live: 167,00 → 208,00 (Business) → 257,00 € rechnerisch richtig, 6 Stepper mit Feldnamen |
| W3 | Website | Kontakt, Vorführung/Test anfragen | teilweise | ja | teilweise | entschieden E-10 (Betreiber 03.12.2026): Serverformular im Image, dunkel bis CENTRIC_KONTAKTFORMULAR und Postfach gesetzt sind (dce37e59, 5547e0ed) | ausgeliefert byte-gleich; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-10: Kontaktformular aus — POST/GET /api/kontakt und /api/kontakt/marke auf app.centric-dienstplanung.de und centric-dienstplanung.de je 404; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): POST /api/kontakt und GET /api/kontakt/marke weiter 404 |
| W4 | Website | Rechtsseiten (Impressum, Datenschutz, AGB, Barrierefreiheit) | teilweise | ja | ja | Rechtsfreigabe fehlt (WP-36, E-18) | ausgeliefert, ohne 404 |
| W5 | Website | Website im neuen Design (Referenz) | ja | ja | ja |  | Release 20261203T172920280918886Z-3416517 (Quelle 813555b9, Hallmark-Überarbeitung, Betreiber 18:29 MEZ): Hallmark redesign (Sloplint 203→0 FAIL), unabhängiger Designreview in drei Runden, Pflichtpunkte erfüllt; Kept 37/37 Links, 9/9 Felder, 61/61 Hooks; live wie W1 geprüft; nur Chromium (Firefox/WebKit lokal nicht vorhanden) |
| Z1 | Zugang | Anmeldung per Zugangscode | ja | ja | ja |  | Live-Suite gegen centric-dp:7fdcb2d (2026-12-03, Prüfbetrieb A gum3g), L3: alle fünf Rollen in der Oberfläche und über die API (Sitzung mit Person) |
| Z2 | Zugang | Abmelden, Sitzungsende | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q3: Abmelden am Telefon → Anmeldeseite; Zurück zeigt keine Anwendung; alte Sitzung 401 |
| Z3 | Zugang | Konto-Anmeldung mit E-Mail und Passwort (Oberfläche und Server) | ja | teilweise | nein | entschieden E-16 (Betreiber 03.12.2026): Registrierung nach 2FA-Pflicht, Zugangserneuerung und Bereitschaftsprüfung einschalten | Oberfläche seit 0f561751 |
| Z4 | Zugang | Öffentliche Registrierung | ja | nein | nein | entschieden E-16 (Betreiber 03.12.2026): CENTRIC_PUBLIC_REGISTRATION erst nach 2FA-Pflicht, Zugangserneuerung und Bereitschaftsprüfung; Mailweg erledigt | Oberfläche 0f561751, Härtung ea3c52e7/a6b4cf02 |
| Z5 | Zugang | Selbststart (Testbetrieb anlegen) | ja | ja | ja |  | Live-Suite L1 (Oberfläche), L2 (POST /starten) |
| Z6 | Zugang | Öffentlicher Demozugang | ja | ja | ja |  | Live-Suite gegen centric-dp:7fdcb2d (2026-12-03, Prüfbetrieb A gum3g), L9: Demo „Steinbach Fertigung“, Rollenwähler, Organisationsleitung öffnet; Demo-Betreiberkonsole ohne echte Daten |
| Z7 | Zugang | Einladungen (einladen, Liste, Widerruf, Einlösen) | ja | ja | ja | ABN-S2-b | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B5: Einladung (nur Link) für „LIVEPRUEF-Einladung-…“, in der Liste offen, widerrufen (Status widerrufen), kein Mailversand |
| Z8 | Zugang | Zweiter Faktor für Leitung/Planung (TOTP, Wiederherstellungscodes) | ja | teilweise | teilweise | entschieden E-16 (Betreiber 03.12.2026): 2FA-Pflicht für Betreiber/Verwalter, Leitung, Planung bauen und einschalten (W6b) | Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-16: Anmeldeseite › „Zweiten Faktor einrichten oder verwalten“ mit dem Planungscode: Stand abfragen → Einrichten zeigt Geheimnis und „Mit Code bestätigen“, Stand danach „begonnen, nicht bestätigt“; nicht bestätigt; Anmeldung mit dem Code allein weiter möglich (Pflicht nicht eingeschaltet). Bestätigen, Wiederherstellungscodes und Pflicht nicht live geprüft |
| Z9 | Zugang | Betreiber-Anmeldung mit 2FA und Ersteinrichtung | ja | teilweise | nein | entschieden E-8 (Betreiber 03.12.2026): Zugangserneuerung läuft (Koordinator), danach Faktor einrichten | 77c15042 |
| Z10 | Zugang | Kontowiederherstellung Zugangscode (Vier-Augen) | teilweise | nein | nein | entschieden A-1 (Betreiber 03.12.2026, ENTSCHEIDUNG-ABSCHLUSS; Lücken in docs/acc45/ABSCHLUSS-ABGLEICH.md): Grenzwerte G-1 bis G-3 bestätigt und gebaut; offen Einzelleitungsverfahren (E7-W), Aktivierung nach Sicherheitsprüfung (E7-A, W11) | I.11 und H1 gebaut (375101db) |
| Z11 | Zugang | Betreiber-Wiederherstellung | teilweise | nein | nein | entschieden E-8 (Betreiber 03.12.2026): ein personengebundener Zugang, servernahes Notfallverfahren; Doku folgt | Servernaher Rückweg für den zweiten Faktor vorhanden (werkzeug/betreiber-2fa-zuruecksetzen.mjs, WP-32d, pruefungen/betreiber-zweifaktor-pflicht.test.js, docs/BETREIBER-ZUGAENGE-ERNEUERN.md); Wiederherstellung über das Netz bewusst nicht gebaut |
| Z12 | Zugang | Einrichtung Verwalterschlüssel, Übersicht, Bindung | ja | ja | nein |  |  |
| Z13 | Zugang | Umgebungsbericht mit „betriebsbereit“ | ja | ja | nein |  |  |
| Z14 | Zugang | Zugangscodes erzeugen, Übersicht, sperren | ja | ja | ja | WP-44/E-15 Code-Rotation | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q2: Einladung (nur Link) → persönlicher Code → Anmeldung 200; Sperre dieses Codes (API der Leitung) → Anmeldung 403, alte Sitzung 401 |
| Z15 | Zugang | Betreiberkonsole: Mandanten, Neuer Mandant, Selbststarts, Demozugänge, Adressänderungen | ja | ja | nein |  |  |
| Z16 | Zugang | Betreiber: Rechnungen, Tarife, Rechner | ja | ja | nein |  |  |
| Z17 | Zugang | Betreiber: Pakete zubuchen | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Freischaltung für autorisierte Testbetriebe getrennt von der Buchung bauen (W12); Preise entschieden P-4 (Betreiber 03.12.2026) |  |
| Z18 | Zugang | Datenraum löschen | ja | ja | nein |  |  |
| Z19 | Zugang | Bestätigung der Mailadresse | ja | nein | nein | entschieden E-16 (Betreiber 03.12.2026): CENTRIC_MAILBESTAETIGUNG mit der Registrierung einschalten und live prüfen; Mailweg erledigt |  |
| Z20 | Zugang | Passwort zurücksetzen für Konten (Anfrage, Mail-Link, Einlösen) | ja | nein | nein | entschieden E-16 (Betreiber 03.12.2026): keine Konten, bis die Registrierung eingeschaltet ist (Z4); Mailweg erledigt | cf24dd44 (neu seit b4c347a3); Mailweg SMTP live (0ed91cc); Registrierungs- und Rücksetzmail Ende zu Ende im isolierten Probecontainer mit gleicher Konfiguration geprüft (Koordinator 2026-12-03) |
| Z21 | Zugang | Konto ohne Betrieb: Testbetrieb anlegen | ja | nein | nein | entschieden E-16 (Betreiber 03.12.2026): keine Konten, bis die Registrierung eingeschaltet ist (Z4) | a8331cc6 (neu) |
| Z22 | Zugang | Zweiter Faktor am Konto in der Oberfläche, neue Wiederherstellungscodes | teilweise | nein | nein | entschieden E-16 (Betreiber 03.12.2026): 2FA optional für übrige Rollen; Konten erst mit Registrierung (Z4) | c7d0605b, 8833b9be (neu) |
| P1 | Planung | Monatsplan | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F1/F2/F12: Einteilung gesetzt, geändert (N→F), nach Neuladen gelesen, über die Oberfläche entfernt; Ist/Soll gerechnet |
| P2 | Planung | Jahresansicht | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J2 (Säulen, Abweichung, Folgejahr mit Person, Karte der Person öffnet das Blatt) |
| P3 | Planung | Personaleinsatz | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F1/F12: Zellen im Personaleinsatz setzen, ändern, entfernen, je Server und Neuladen; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), W9-B7: Leitung › Personaleinsatz, N am 16.12. und F am 17.12. → 403, Hinweis „Nicht gespeichert — <Person> am 16.12.: … Ruhezeit unter 11 Stunden …“, die N-Zelle rot umrandet mit aria-describedby und „— nicht gespeichert, Regel verletzt“; kein „mit deiner Rolle nicht zulässig“, kein „Lade die Seite neu“; nichts gespeichert |
| P4 | Planung | Schichtfolge (Schichtmodell des Betriebs) | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Schichtfolge lädt mit Modellen, ohne Fehler (Vorschau/Übernahme bewusst nicht ausgelöst) |
| P5 | Planung | Schichtmodelle je Person (Pflege) | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J5 (Modell angelegt, Zuordnung ab 01.02.2027 nach freigegebenem Januar, keine Planwirkung, zurückgenommen, Modell entfernt) |
| P6 | Planung | Planwirkung der Schichtmodelle je Person | teilweise | nein | nein | entschieden E-9 (Betreiber 03.12.2026): Stichtag frühestens 01.01.2027, P2-28 Variante B, Vorprüfung auf Datenkopie (W1); präzisiert A-3: Stichtag je Betrieb, 01.02.2027 nur Prüfbetrieb A, versionierte Fassungen (W2) | Stichtag gebaut (8cdae4b4); Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-9: Schalter aus (keine Angabe schichtmodellWirkung/Wirkungsbeginn in GET /api/bestand), PUT mit schichtmodellWirkungAb 2026-12-01 wirkungslos (Feld danach nicht vorhanden); kein Wirkungsbeginn festgeschrieben. Der festgeschriebene Wert je Betrieb ist nur über /einrichten/wirkungsbeginn (Verwalterschlüssel) einsehbar und wurde nicht abgefragt |
| P8 | Planung | Bereitschaft (Ansicht) | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J3 (Dienstart Rufbereitschaft angelegt, Bereitschaft listet „nicht besetzt“, gelöscht, Leerhinweis) |
| P9 | Planung | Selbstplanung | ja | ja | ja |  | Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), W9-B5: Planung › Selbstplanung › Runde öffnen für einen Monat mit geschlossener Runde (2027-03) → Hinweis am Monatsfeld (role=alert, aria-invalid) „Für März 2027 gab es schon eine Runde (geschlossen) …“, keine zweite Runde gespeichert; Runde danach per Wiederherstellung zurückgenommen. Eintragen der Beschäftigten nicht live geprüft; W30 Live 03.12. db2b8295, e2e/live/ablaeufe.live.mjs:A7 (Leitung öffnet die Runde Februar 2027, Beschäftigte trägt am Telefon über Mehr › Selbstplanung einen Frühdienst ein, Eintrag auf dem Server und bei der Leitung, Runde geschlossen) |
| P10 | Planung | Sondereinsätze | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B3: Sondereinsatz angelegt, auf dem Server und in der Liste; in der Oberfläche nicht löschbar oder absagbar (Befund), Prüfeintrag per PUT mit ETag zurückgenommen; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), W2 (d9c87b96): Schichtverantwortung legt per PUT keinen Sondereinsatz an (403 „… der Leitung vorbehalten“), in ihrer Oberfläche (Planen › Sondereinsätze, 1440) kein Anlegen/Löschen; Löschen mit Bestätigung durch die Leitung nicht live geprüft; W30 Live 03.12. db2b8295, e2e/live/ablaeufe-3.live.mjs:K2 (Sondereinsatz LIVEPRUEF angelegt, Kennzahl 0 → 1; Löschen in der Zeile, Rückfrage nennt Einsatz und Tag, Kennzahl 1 → 0, nicht mehr im Bestand); W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe.live.mjs:A8 (Löschen in der Zeile mit Rückfrage wie K2, Kennzahl 0 → 1 → 0, nicht mehr im Bestand) |
| P11 | Planung | Offene Schichten | ja | ja | ja |  | W30 Live 03.12. db2b8295, e2e/live/ablaeufe.live.mjs:A9 (Mindestbesetzung Frühdienst auf 1, Lücke am 06.12. ausgeschrieben, Beschäftigte meldet sich am Telefon, Leitung sieht die Meldung und zieht zurück, keine offene Ausschreibung, Mindestbesetzung zurück auf 0) |
| P12 | Planung | Tauschbörse | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J6 (zweite Person meldet sich „Ich übernehme“, Leitung sieht „1 Meldung“, Rücknahme, Gesuch zurückgezogen, Wegwerfcode gesperrt) |
| P13 | Planung | Wunschdienste | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F6: „möchte“ und „lieber nicht“ eingetragen (Server), danach beide Tage geleert |
| P14 | Planung | Anträge, Urlaubsrunde, Kapazitätsvorschau | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J7 (Urlaubsantrag am Telefon, Kapazität acht Wochen „mit Antrag“, Ablehnung ohne Abwesenheit; Urlaubsrunde 2027 eröffnet, Wunsch ein/aus, geschlossen) |
| P15 | Planung | Abwesenheiten, Krankmeldung mit Lücke und Ersatzvorschlag | ja | ja | teilweise | Mailbenachrichtigung live nicht geprüft (Mailweg seit 0ed91cc live) | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F4: Krankmeldung am Telefon, Lücke und Ersatzvorschlag im Lagebild, Rückzug durch die Person (Plan unverändert); endgültige Bestätigung nur lokal belegt; Mail fehlt; W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M2 (Leitung: Krankmeldung erfasst, „Lücke 1 von 1“ mit Ersatzvorschlag „Einteilen“, nichts eingeteilt, Abwesenheit krank am Server; in der Personalakte gelöscht, Einteilung wie vorher; endgültige Bestätigung damit live belegt, Mail weiter offen) |
| P16 | Planung | Notrufe | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F8: Hilfe anfordern (Technischer Ausfall) an die drei Empfänger des Prüfbetriebs (ohne Mail/Push-Abo), „Übernehme ich“, Quittung für die meldende Person sichtbar |
| P17 | Planung | Meine Schichten | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J1 (Telefon Mein Plan: Liste, Woche bis KW 2, Monat; Rechneransicht › Heute › Meine Schichten) |
| P18 | Planung | Planfreigabe, Entwürfe nicht an Beschäftigte | teilweise | ja | ja | WP-23 IN_PROGRESS | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F1: Entwurf für Beschäftigte unsichtbar, Monat im Prüfbetrieb freigegeben, danach sichtbar (API und Mein Plan am Telefon). Entwurfsmodell (WP-23 Option C), dunkel hinter Schalter: P18-1 bis P18-4 und P18-6 auf acc45 (a99f9cd3, 053d33eb/71c3ef51, 0de85435, 72f90dde/e9d5bb1f, 0f48345e/01e07d25, 2f2b511f), P18-5 Mitteilungen auf w7/module (2f19a096, P18-5b ca0b7f8d mit L-2 behoben, noch nicht auf acc45); Reviews W6b ohne offenen Befund außer L-2 (in P18-5b behoben); offen P18-7 bis P18-13 (Schreibweg Entwurf, Sofortänderung, Oberfläche, Migration, E2E) sowie Entscheidungen I-10/I-11 (E-13); Image d0c5345 (acc45 d0c53455, live 11:12 UTC): P18-10a Lesesicht mit undurchsichtiger Entwurfsmarke (36e06f93, dc61659e, 41bebf39), dunkel |
| P19 | Planung | Dienstarten | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B1: Dienstart „LIVEPRUEF-Dienst-…“ angelegt (Mindestbesetzung 0), auf dem Server und nach Neuladen, gelöscht |
| P20 | Planung | Kalender-Feed (ICS) | ja | ja | ja | WP-24b (Altfeeds) | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B6: „Kalender abonnieren“ am Telefon liefert eine gültige .ics (VCALENDAR) des laufenden Monats; kein Abo/Feed mit laufender Aktualisierung; Live-Kalenderprüfung W1 gegen centric-dp:4f73ac9 (2026-12-03, Prüfbetrieb A): Datei (Telefon, Telefon mit Gerätezone New York, Rechneransicht) und Feed – Frühdienst, Nacht über Mitternacht (Winterzeit), Sommerzeit 04/2027 und 07/2027, 31.12.→01.01. – DTSTART/DTEND exakt, Datei = Feed; W9-B1 (falsches Datum in der Datei) behoben |
| P21 | Planung | Ausgleich planen | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J8 (Abrechnungsdaten › Freizeitausgleich lädt; kein Konto über der Grenze, Freischicht-Vorschlag nicht erreichbar); W30 Live 03.12. db2b8295, e2e/live/ablaeufe-3.live.mjs:K3 (zweite Beschäftigte mit erfundenen Zeiten über die Grenze: Wochenstunden 1, sieben Frühdienste; Abrechnungsdaten › Freizeitausgleich +44,1 h, 4,1 h über der Grenze; Freischicht planen zeigt Geeignete Tage, Freischicht eingetragen und in der Personalakte gelöscht; Dienste und Wochenstunden zurück) |
| T1 | Team | Personal, Personalakte, Einwilligungen | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F10 und L5: Person angelegt, Personalakte, Mutterschutz-Einwilligung mit Zeitraum und Genehmigung gespeichert und nach Neuladen angezeigt |
| T2 | Team | Qualifikationen (Matrix) | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B4: Qualifikation „Erste Hilfe“ in der Personalakte an und wieder ab (Server) |
| T3 | Team | Nachweise und Nachweispflege | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B4: Nachweis mit Ablauf in 30 Tagen hinterlegt, Reiter „Bald“ zählt ihn; danach auf den Vorstand zurückgesetzt |
| T4 | Team | Kompetenzen | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Kompetenzen mit Arten (Gerät, Anlage), ohne Fehler |
| T5 | Team | Einarbeitung | ja | ja | ja |  | W29 Live 2026-12-03 db2b8295, e2e/live/ablaeufe-2.live.mjs:J4 (Einarbeitung angelegt, Paarkarte „Woche 1 von 9“, beendet) |
| T6 | Team | Betriebsmittel | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 2 anlegen und zurücknehmen, B2: Gerät „LIVEPRUEF-Mittel-…“ angelegt und an die Beschäftigte ausgegeben, zurück in den Bestand, entfernt (je Server) |
| T7 | Team | Verteilung der Belastung je Person | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Verteilung nennt die Person; Diagramm/Tabelle, 90 Tage/6 Monate umschaltbar |
| T8 | Team | Betrieb: Einheiten, Standorte, Einsatzorte, Jugendschutz, Geo-Schalter | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Betrieb mit Einheiten/Standorten lesbar (Geo-Schalter nicht berührt); Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-15 Schritt 1–3: Schichtverantwortung sieht den Bedarf fremder Einheiten nicht, Tageszuordnungen nur ihrer Einheit (eigene Person in fremder Einheit als „~andere-einheit“), Personen fremder Einheiten nur in der Kollegensicht (sichtbereich fremd); einsatzbereiche: fremde Person in die eigene Einheit 403, eigene Person in die fremde Einheit 403, eigene Person in die eigene Einheit 200; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), E-15: Bereichsperson an einem Tag in einer anderen Einheit → Sicht der SV „~andere-einheit“, unverändert zurückgeschickt 200 (Eintrag bleibt), Überschreiben mit der eigenen Einheit 403. W5: Planung setzt PpUG/PPP-Einstufung der Einheit → 200 wirkungslos (gespeicherter Stand bleibt, kein 403) |
| T10 | Team | Personalimport aus Datei | ja | ja | ja |  | Live-Suite gegen centric-dp:7fdcb2d (2026-12-03, Prüfbetrieb A gum3g), L6: CSV hochgeladen, Vorschau, Übernahme, Person auf dem Server |
| T11 | Team | Schichtzyklus-Import | ja | teilweise | nein | entschieden E-9 (Betreiber 03.12.2026): Planwirkung erst mit CENTRIC_SCHICHTMODELL_WIRKUNG ab Stichtag (P6) | Image d0c5345 (acc45 d0c53455, live 11:12 UTC): Planwirkung weiter aus (wie P6) |
| M1 | Branchenmodule | Posten (Sicherheit) | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.1; technisch nichts offen; fachlich offen: § 34a-Zuordnung P3 (Fachberater), Status vorläufig, Fachabnahme FN offen; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-posten-* (4 Dateien), e2e/branchenmodule-ablauf.spec.mjs |
| M2 | Branchenmodule | Wachbuch | ja | teilweise | teilweise | Mitbestimmung weiter offen (Betreiber); Freischaltung entschieden E-6 (Betreiber 03.12.2026); Einheit E-1 (Variante A) und Nachtrag E-4 im Image d0c5345; WP-19.2; Kontrollintervall in der Maske und Kontrollgang-Lücken in der Tagesansicht gebaut (W56, W5-b, Vorgabe 0 = aus); offen: BewachV-Frist FN-01/02, SV-Eintragsrecht R-1, Stufe der Regel im Regelregister (WB-6) | für Beschäftigte erreichbar (b1746c92); Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-1/E-4: POST /api/wachbuch mit gefälschter einheitId → 403 WACHBUCH_MODUL_WIRKT_NICHT, nichts gespeichert. Einheit vom Server und Nachtrag mit Bezug live nicht prüfbar: Paket Sicherheit im Prüfbetrieb nicht gebucht (Betreiber); Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): POST /api/wachbuch (Beschäftigte und Leitung) weiter 403 WACHBUCH_MODUL_WIRKT_NICHT, nichts gespeichert; lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-wachbuch-* |
| M3 | Branchenmodule | Objektbericht | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.3; technisch nichts offen (hängt an Posten, liest Wachbuchereignisse, wenn vorhanden); rechtlich offen: Weitergabe an Auftraggeber OB-1/3/4; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | CSV-Ausgabe c9cc28c8; lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-objektbericht-*, e2e/branchenmodule-ablauf.spec.mjs |
| M4 | Branchenmodule | Bereichs- und Wachabteilungsplanung | ja | teilweise | teilweise | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.4; technisch nichts offen; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) (E-2-Sperre live belegt) | Live-Prüfung W1 gegen centric-dp:4f73ac9 (2026-12-03, Prüfbetrieb A, e2e/live/archiv-marke.live.mjs), E-2: endgültige Entfernung archivierter Bereiche gesperrt — API 423 für die Leitung (ETag unverändert), 403 für die Planung, Sperre im ausgelieferten Bündel; Oberfläche im Prüfbetrieb nicht erreichbar (Modul ohne gebuchtes Paket). Übrige Bereichsplanung nicht live geprüft; lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-bereichsplan-* (6 Dateien), e2e/branchenmodule-rest.spec.mjs |
| M5 | Branchenmodule | Pflegequalifikationen | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.5; technisch nichts offen (Niveaus und Betreuungskräfte getrennt, M-PQ1 behoben); fachlich offen: Besetzungswerte je Niveau Q3 b, geprüfte Vorlagen Q1; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-pflegequal-* (4 Dateien), e2e/branchenmodule-rest.spec.mjs |
| M6 | Branchenmodule | Bereitschaftsdienst und Rufbereitschaft mit Anrechnung | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.6; Grenze hoechstArbeitszeitStunden mit Pflichtgrundlage in der Oberfläche (E-3, W2, übernommen W56); fachlich offen: Übernahme ins Stundenkonto WP-22, Opt-out R3, Ruhezeit R4; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-bereitschaft* (2 Dateien), e2e/branchenmodule-rest.spec.mjs |
| M7 | Branchenmodule | Geteilte Dienste | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.7; Stunden beider Abschnitte (D-1, D-1b, D-1c, M-1, L-1 bis L-3) umgesetzt; Grenze hoechstSpanneStunden mit Pflichtgrundlage in der Oberfläche (E-3, W2, übernommen W56); Stempeln je Abschnitt D-2 gebaut samt Korrektur der Leitung (W56, dunkel hinter dem Modul); ein einziges Paar über die Lücke ist ein Prüffall (Betreiberentscheidung 04.12.2026 11:00 Nr. 3, gebaut W56: Original unverändert, keine Kürzung, Klärung über die Korrektur); Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): ohne gebuchtes Paket Dienstart mit zweitem Abschnitt → 403 (Modul wirkt nicht); Pausenbefund W12 deshalb nur in den Tests belegt; lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-geteilterdienst-* (5 Dateien: Stunden, Zuschläge, Rechenstand, Modul aus) |
| M8 | Branchenmodule | Funktionsdienste | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.8; technisch nichts offen; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-funktionsdienst-*, e2e/branchenmodule-rest.spec.mjs |
| M9 | Branchenmodule | Rotationen | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.9; technisch nichts offen; offen: Versetzung § 99 BetrVG RO-1/RO-2 und tagesgenaue Sicht RO-3 (Betriebsratsrechte); Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-rotation-*, e2e/branchenmodule-rest.spec.mjs |
| M10 | Branchenmodule | Anlagenbindung | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.10; technisch nichts offen (Übersichtstext und Artenschild E6-6 berichtigt); Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-anlagen-*, modul-e6-anlagen-text.test.js (453b7dfb), e2e/branchenmodule-ablauf.spec.mjs |
| M11 | Branchenmodule | Maschinenqualifikationen | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.11; technisch nichts offen; fachlich offen: BetrSichV/TRBS M2 a/M3 a; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-maschinenqual-*, e2e/branchenmodule-ablauf.spec.mjs |
| M12 | Branchenmodule | Kontischichtmodelle mit Stufenversatz | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freischaltbar (W12, E6-1/E6-2 umgesetzt); WP-19.12; technisch nichts offen (Parametermaske sollWochenstunden/stundenJeFreischicht E6-3, nur Leitung); Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js und modul-e6-schreibweg.test.js (bd91e55a, 432678b7: Pilot bucht, Leitung schaltet ein, Modul wirkt, Planung schaltet nicht), modul-kontimodelle-* (2 Dateien), modul-e6-parameter.test.js (f20be54c: Leitung 200/403, Planung und Beschäftigte verworfen) |
| K1 | Branchenmodule | Paket Sicherheit | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): Paket technisch vollständig (Posten, Wachbuch, Objektbericht), Freischaltung für Testbetriebe nur im Pilot, App-Beschreibung aus der Registry (E6-2); Website-Paketseiten zeigen „Technisch fertig, im Testbetrieb freischaltbar“ (E6-4, website/build.py), Wachbuch W5-b gebaut und in der Oberfläche des Wachbuchs eingehängt (W56, Review Nr. 4), technisch nichts offen; Paketpreise entschieden P-4 (Betreiber 03.12.2026), Paket nicht buchbar (PAKET_FREIGABEN leer, Betreiber); Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal (zählt nicht als geprüft): modul-e6-pakete.test.js, modul-e6-paketstand.test.js, modul-e6-aufpreis.test.js (Zustand 3, nichts berechnet oder automatisch gebucht) |
| K2 | Branchenmodule | Paket Pflege | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): wie K1 (Bereichsplan, Pflegequalifikationen); Website-Paketseiten wie K1; offen: nicht buchbar; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal: wie K1 |
| K3 | Branchenmodule | Paket Klinik | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): wie K1 (Bereitschaft, geteilte Dienste, Funktionsdienste, Rotationen); Grenzen E-3 übernommen und Stempeln je Abschnitt D-2 gebaut (W56); offen: nicht buchbar; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal: wie K1 |
| K4 | Branchenmodule | Paket Industrie | ja | teilweise | nein | entschieden E-6 (Betreiber 03.12.2026): wie K1 (Anlagen, Maschinenqualifikationen, Kontimodelle mit Parametermaske); Website-Paketseiten wie K1; offen: nicht buchbar; Live-Prüfung offen: im Prüfbetrieb ist kein Paket gebucht (Pilot nur über den Betreiber) | lokal: wie K1 |
| R1 | Prüfung und Planer | Prüfung (ArbZG, Schutzvorschriften, Ruhezeit) | ja | ja | ja | RB-P217 | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F2: Ruhezeit 0 h (N→F) als Befund in der Prüfung, Server weist die Speicherung als sperrende Regel ab, nach Neuladen weg; übrige ArbZG-/Schutzregeln nicht live geprüft; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), W2-Befund 5: Nacht → Früh (Ruhezeit < 11 h) durch die Planung → 403 REGEL_SPERRE „Eine Regel lässt diese Änderung nicht zu.“ mit Regeltext, nichts gespeichert; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), W9-B7 (Regelsperre am Eintrag, s. P3); W12 Pausenregel geteilter Dienst live nicht prüfbar: Dienstart mit zweitem Abschnitt im Prüfbetrieb → 403 „Branchenmodul geteilterdienst wirkt in diesem Betrieb nicht“ (kein Paket); W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P1 (Prüfmonat: N am Montag, F am Dienstag → 403 „Ruhezeit unter 11 Stunden“, nicht gespeichert, zurückgenommen; Mutterschutz an der Prüfperson, F am Sonntag → abgewiesen als sperrende „Schutz- oder Einsatzregel der Person“, Gegenprobe F am Freitag gespeichert und entfernt, Mutterschutz zurück; Dienst 06–18 Uhr → Prüfung „Über zehn Stunden“ mit § 3 ArbZG und AZ-TAG-01, nach Entfernen 0 Befunde, Dienstart gelöscht) |
| R2 | Prüfung und Planer | Untergrenzen (PpUGV, PPP-RL, Therapieminuten) | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Untergrenzen (PpUGV, PPP-RL) laden und schalten; im Prüfbetrieb kein pflegesensitiver Bereich, daher keine Bewertung; W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P2 (Untergrenzen: pflegesensitiver Bereich gewählt, Patientenzahl heute Tag = 30 gespeichert, Zeile mit Urteil; Zahl geleert, Bereich wieder keiner) |
| R3 | Prüfung und Planer | Lenkzeiten | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Lenkzeiten laden ohne Fehler; keine Fahrdaten im Prüfbetrieb; W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P3 (Lenkzeiten ohne Modul: 660 Minuten heute gespeichert, Tageszeile „unzulässig“ mit Begründung; geleert) |
| R4 | Prüfung und Planer | Belastung, Belastbarkeit | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Belastung (14 Tage/28 Tage/8 Wochen) und Belastbarkeit (8 Wochen/Quartal, Krankheitswelle) ohne Fehler |
| R5 | Prüfung und Planer | Besetzung: Lagebild, Zeitachse, Start/Prioritäten, Planstand | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Lagebild (Besetzung heute), Zeitachse (Tag/Woche/Personen), Planstand ohne Fehler; Start in L4; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-5: Zeitachse (Woche) als Planung bei 1440 und 390 px: 7 Tageszeilen, Achse 00–24, 35 Bänder (7 Fortsetzungen über Mitternacht), Klickziel 40 px, Klick öffnet den Tag, kein Seitenüberlauf, keine Konsolen-/HTTP-Fehler (bekannte W9-B8 bis B10 nicht neu bewertet); Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), E-15 Schritt 4–5: Bereichsumschalter Leitung auf Startseite, Lagebild und Prüfung „Alle Bereiche \| Schichtgruppe 1 \| Prüfeinheit“, Prüfeinheit ohne Bedarf → „Für diesen Bereich ist kein Bedarf hinterlegt.“; Schichtverantwortung nur „Schichtgruppe 1“ ohne „Alle Bereiche“ (Startseite, Lagebild), Prüfung nicht erreichbar; keine Konsolenfehler. Zeitachse (Woche, Planung) bei 1440/390: B8 keine Dienstartenliste unter der Woche, B10 Spur 520 px am Telefon (1264 px am Rechner), Tagesspalte sticky, kein Seitenüberlauf; Sonntagsnacht: 1 Fortsetzung am Montag = 1 Nachtband am Sonntag der Vorwoche; Jetzt-Linie 12:57 = Berliner Zeit, auch mit Gerätezeitzone New York (06:57) |
| R6 | Prüfung und Planer | Auswertung für den Betriebsrat | ja | ja | ja | E-30 Rechtsprüfung | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A2: Betriebsrat öffnet „Auswertung (Betriebsrat)“, Server-Rechnung abgeschlossen, Inhalt ohne Fehler |
| R7 | Prüfung und Planer | Zeiterfassung: Stempeln, Puffer, Offline, Standortprüfung | ja | ja | teilweise | externe Abnahmen E-4 (Geo/GPS am Einsatzort) und E-6 (Offline- und Wiederanlauf-Tests) auf echten Geräten, Quelle docs/acc45/EXTERNE-ABNAHMEN-UEBERGABE.md (Register der externen Abnahmen, nicht die Betreiberentscheidungen E-1 bis E-16) | W30 Live 03.12. db2b8295, e2e/live/ablaeufe-3.live.mjs:K1 (zweite Beschäftigte über Einladungslink, Telefon mit emuliertem Standort: Einstempeln mit gespeichertem Ort, Ausstempeln „Dienst erfasst“, Server start/ende; Wegwerfcode gesperrt). Echtes GPS am Einsatzort und Offline nicht live geprüft (E-4, E-6) |
| R8 | Prüfung und Planer | Stempelkorrektur, Korrekturanträge, Zeit bestätigen | ja | ja | ja | WP-14c, WP-07b REVIEW | Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), W9-B6: Beschäftigte › Meine Stempel › Korrektur beantragen, Ende 23:59 heute → Fehler am Feld Ende (aria-invalid, role=alert „Das Ende liegt in der Zukunft …“), kein Aufruf von /api/stempel-korrektur. Genehmigen/Ablehnen und Zeit bestätigen nicht live geprüft; W30 Live 03.12. db2b8295, e2e/live/ablaeufe.live.mjs:A3 (Korrektur ohne Grund → Fehler am Feld Grund, role=alert, aria-invalid; Antrag offen; Leitung lehnt unter Abrechnungsdaten › Stempel mit Begründung ab; Beschäftigte sieht „Antrag abgelehnt“ mit Begründung), A4 (Zeiten bestätigen) |
| R9 | Prüfung und Planer | Selbstauskunft mit Freigabe | ja | ja | ja | WP-15 REVIEW | W30 Live 03.12. db2b8295, e2e/live/ablaeufe.live.mjs:A4 (Mein Plan › Zeiten bestätigen › Wie geplant für gestern, Selbstauskunft offen; Leitung gibt unter Selbstauskünfte zur Freigabe frei, Server genehmigt; Beschäftigte sieht „freigegeben“) |
| R10 | Prüfung und Planer | Regelwerk, interne Vorgaben, Tarifwerk | teilweise | ja | ja | WP-I4 | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Einstellungen mit Vorgaben/Regelwerk lesbar; Inhalte nicht einzeln geprüft; W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P4 (Interne Vorgabe als Zählregel angelegt, „Test bestanden“, Entwurf gelöscht); e2e/live/ablaeufe-5.live.mjs:P5 (Muss-Vorgabe aktiviert und wieder deaktiviert; aktive Vorgaben lassen sich nur deaktivieren, eine inaktive LIVEPRUEF-Vorgabe bleibt als Nachweis) |
| R11 | Prüfung und Planer | Planungsassistent (regelbasiert) | ja | ja | ja |  | W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M1 (Monatsplan › Planungsassistent mit Leitung: 6 Vorschläge mit Begründung je Karte, Verwerfen, Server unverändert) |
| R12 | Prüfung und Planer | Planer: Planvorschlag, Übernahme, Rücknahme | ja | ja | ja | RECHENPOOL_FREIGABE vorläufig; WP-I7 | KI_STEUERUNG_PROZESS = "an" im Image (Bedienweg vorhanden). Live-Suite C3 (zusammenspiel.live.mjs, bisher lokal gegen Wegwerfserver, Prüfbetrieb): Planvorschlag-Fläche mit „Planer im Betrieb aus“ und Rücknahmebereich. Vorschlag, Übernahme und Rücknahme nicht geprüft, weil der Planer erst nach formalen Erklärungen der Leitung (Frage nach der Arbeitnehmervertretung, Hauptschalter Intelligence) rechnet; diese Erklärungen werden für Tests nicht abgegeben (Entscheidung der Koordination 2026-12-03); W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M1 (Prüfbetrieb A: Leitung richtet über die Oberfläche Frage, Hauptschalter, Planer und Modus „Auf Knopfdruck“ ein; Planvorschlag, eine Einteilung gewählt, geprüft und übernommen, „keine Benachrichtigung“, genau eine Einteilung am Server; Rücknahme, Server wie vorher; danach Modus AUS, Planer aus, Hauptschalter aus, Pause der Leitung gesetzt) |
| R13 | Prüfung und Planer | Planer: Verbessern | teilweise | ja | ja | WP-I9 | W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M1 (Verbessern anzeigen und Plan begutachten laufen; im Prüfbetrieb „keine Verbesserung gefunden“, Server unverändert; Annehmen eines Verbesserungsvorschlags live nicht geprüft); W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P5 (Prüfperson 7 × F in Folge; Verbessern: „1 Änderung vorgeschlagen“, ausgewählt, geprüft, bestätigt: „Übernahme gespeichert … keine Benachrichtigung“, Prüfperson frei, andere Person F; Rücknahme bestätigt, Server wie vorher; Folge entfernt; KI-Steuerung über die Oberfläche ein- und zurückgestellt) |
| R14 | Prüfung und Planer | Planer-Aggregate (Vorgabenbudgets) | ja | ja | ja | fachliche Abnahme offen | W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M1 (Erfüllungsbericht zum Vorschlag mit den fünf Kategorien Gesetz, Qualifikation, Besetzung, Muss-, Soll-Vorgaben; Budgets eigener Vorgaben live nicht geprüft); W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P5 (Muss-Vorgabe „höchstens 1 je Kalendermonat“ auf eine Prüf-Dienstart mit Bedarf aktiv; Planvorschlag: Erfüllungsbericht „Muss-Vorgaben: Im Vorschlag ohne Befund … Aktive Vorgaben dieser Art: 1“, Vorschlag nicht übernommen, Server unverändert) |
| R15 | Prüfung und Planer | Intelligence-Steuerung (Hauptschalter, Frage zur Vertretung, Pause, Transparenz) | teilweise | ja | teilweise | entschieden A-6 (Betreiber 03.12.2026, ENTSCHEIDUNG-ABSCHLUSS; Lücken in docs/acc45/ABSCHLUSS-ABGLEICH.md): CENTRIC_KI_BR_PAUSE bleibt aus; Weg „Pausierung bei der Leitung verlangen“ bauen; WP-I16 | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Abschnitt CENTRIC Intelligence in den Einstellungen sichtbar; nichts umgeschaltet |
| R16 | Prüfung und Planer | Intelligence-Funktionen mit Sprachmodell (F3, F5, F6, F7A, F15, Batch) | teilweise | nein | nein | kein Anbieter/Gateway (E-25…E-28), nicht eingehängt |  |
| R17 | Prüfung und Planer | Hilfe-Suche und Hilfe-Assistent | teilweise | teilweise | nein | „an“ ohne Antwortdienst (E-25/E-26) | CENTRIC_HILFE_ASSISTENT=suche |
| S1 | Daten und Abschluss | Speichern des Bestands (Voll-PUT mit Konfliktschutz) | ja | ja | ja | WP-48-GB | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q1: zweite Speicherung mit veraltetem ETag auf dieselbe Zelle → 409, erster Wert bleibt; Rücknahme 200; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), H-2-Regressionsfix: Voll-PUT ohne Änderung 200 für Leitung und Planung (Stand gleich); PUT ohne zuschlaege, dienstbuch, kompetenzen, betriebsmittel 200, alle vier Felder unverändert (beide Rollen) |
| S2 | Daten und Abschluss | Teilspeicherung je Segment | ja | ja | ja | Messung WP-48.9 | CENTRIC_TEILSPEICHERUNG an; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs): POST /api/bestand/teile (kern:uebergaben) live angenommen und mit 403 nach derselben Regel wie der Voll-PUT abgewiesen (E-11); W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P1 (jede Zelländerung im Personaleinsatz geht als POST /api/bestand/teile mit kern und zellen, kein Voll-PUT; Dienstarten anlegen/löschen weiter als Voll-PUT) |
| S3 | Daten und Abschluss | Löschlauf der Leitung als eigener Weg | ja | ja | nein |  | über Teilspeicherung |
| S4 | Daten und Abschluss | Monatsabschluss und Wiederöffnen | ja | ja | ja | WP-16 REVIEW | W30 Live 03.12. db2b8295, e2e/live/ablaeufe.live.mjs:A6 (Vormonat 2026-11 ohne Lohnexport abgeschlossen, auf dem Server und in der Sicht der Beschäftigten gesperrt; Wiederöffnen bei Grund unter 10 Zeichen gesperrt, mit Grund wieder offen, Verlauf 2 Einträge) |
| S5 | Daten und Abschluss | Abschluss segmentweise / ohne Sperre | ja | ja | teilweise | Messung WP-48.9 | beide Schalter an; W32 Live 03.12. b6ca961c, e2e/live/ablaeufe.live.mjs:A6 (Vormonat abgeschlossen und wieder geöffnet; segmentweiser Abschluss hängt an Serverschaltern und ist von außen nicht unterscheidbar, Ergebnis wie S4) |
| S6 | Daten und Abschluss | Lohnexport | teilweise | ja | teilweise | entschieden A-5 (Betreiber 03.12.2026, ENTSCHEIDUNG-ABSCHLUSS; Lücken in docs/acc45/ABSCHLUSS-ABGLEICH.md): Lohnvorbereitung mit konfigurierbaren Lohnarten, Lohnart 1200 wählbar, Zuschlagsbasis; keine erfundenen DATEV-Vorgaben, Kompatibilität erst nach echtem Import bewerben; WP16C-Q10, LOHN-A-6 | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Abrechnungsdaten mit Reitern Lohnausgabe, Freizeitausgleich, Stempelbefunde, Zuschläge ohne Fehler; Lohnexport-Vorschau nicht ausgelöst |
| S7 | Daten und Abschluss | Korrekturrevisionen nach bestätigtem Lohnexport | teilweise | ja | nein | entschieden A-5 (Betreiber 03.12.2026, ENTSCHEIDUNG-ABSCHLUSS; Lücken in docs/acc45/ABSCHLUSS-ABGLEICH.md): Differenz ±, Storno/Neubuchung, Korrekturfassungen, Kennzeichnung veralteter Folgemonate, zweite Freigabe als Standard; ersetzt die externe Prüfung E-29 |  |
| S8 | Daten und Abschluss | Abrechnungsdaten (Zuschläge, Stunden, CSV) | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F3: Abrechnungsdaten des Monats nennen die Person mit Stunden, Export zuschlaege_JJJJ-MM.csv mit der Person; Ist/Soll im Personaleinsatz; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), W5: Planung ändert oder leert Zuschlagsregeln → 200 wirkungslos (gespeicherter Stand bleibt, kein 403); 36 Abrechnungsdaten erreichbar ohne Konsolenfehler |
| S10 | Daten und Abschluss | Exporte (Plan, Auswertungen, Zuschlags-CSV) | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F3: Zuschlags-CSV, Personalstamm-CSV, Dienstplan-CSV (Datenmitnahme) mit Inhalt; dazu L7 (Downloads aller Ansichten) |
| S11 | Daten und Abschluss | Leistungsnachweis für Auftraggeber | ja | ja | ja |  | Live-Suite gegen centric-dp:5b590d9 (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Block 1 nur lesen, A1: Leistungsnachweis lädt ohne Fehler; Nachweis für einen Tag nicht erzeugt; W32 Live 03.12. b6ca961c, e2e/live/ablaeufe-5.live.mjs:P6 (Leistungsnachweis für einen Tag mit Anmerkung heruntergeladen: Kopf, Zeitraum, Besetzung, Anmerkung unter eigener Überschrift, „Personenbezogene Angaben sind nicht enthalten“, keine Namen, nichts versandt, Server unverändert) |
| D1 | Kommunikation und Oberfläche | Dienstbuch | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F9: Prüfeintrag „LIVEPRUEF-Dienstbuch-…“ auf dem Server und nach Neuladen sichtbar; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), M-8: Leitung ändert/entfernt einen Eintrag → 403 DIENSTBUCH_UNVERAENDERLICH, Eintrag gleich; neuer Eintrag heute 200 mit durch/vonId/zeit vom Server; Datum heute−8 → 403 DIENSTBUCH_EINTRAG_UNGUELTIG; Berichtigung mit Bezug 200; Schichtverantwortung: heute und heute−7 200, heute−8 403 DIENSTBUCH_EINTRAG_UNGUELTIG, eigenen Eintrag ändern 403 DIENSTBUCH_UNVERAENDERLICH (kein „Keine Schreibberechtigung“ als Code); M-8b: Wiederherstellen einer Sicherung von vor den Einträgen 200, Dienstbuch danach wie heute (5 Einträge) |
| D2 | Kommunikation und Oberfläche | Schwarzes Brett | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F9/F12: Aushang angeschlagen, am Telefon sichtbar, danach abgenommen |
| D3 | Kommunikation und Oberfläche | Schichtübergabe | ja | teilweise | teilweise | entschieden E-6 (Betreiber 03.12.2026): Paket pflege/klinik für Testbetriebe freischaltbar machen (W12) | Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-11: abgeschlossene Übergabe unveränderlich — Voll-PUT (Inhalt, Empfänger, Entfernen, Liste leeren, Gebilde statt Liste, Ergänzung umschreiben) und Teilweg (Inhalt, Entfernen) je 403 „Abgeschlossene Übergaben sind unveränderlich …“, Übergabe byte-gleich; Wiederherstellen einer Sicherung von vor der Übergabe (200) lässt sie samt Ergänzungen unverändert; Ergänzung anhängen 200 mit Wer/Wann vom Server; empfangende Dienstart = tatsächlich folgende Schicht (vom Server gesetzt, gefälschtes „an“/„von“/„zeit“ wirkungslos). Oberfläche (Übergabemaske ohne Rückgängig) im Prüfbetrieb nicht erreichbar, weil kein Paket Pflege/Klinik gebucht ist; im ausgelieferten Bündel steht „Sie ist ab jetzt unveränderlich“; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): abgeschlossene Übergabe ändern → 403 mit Code UEBERGABE_UNVERAENDERLICH |
| D4 | Kommunikation und Oberfläche | Mitteilungen in der Anwendung | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q4 (Nachlauf): Mitteilungen „Dienst am … geändert“ nach Änderung im freigegebenen Monat bei der Person; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-13: Planänderung + „Dienst geändert“ der Schichtverantwortung → gespeichert als planVorlaeufig („Dienstplan geändert (vorläufig)“, nicht dringend), bei der Beschäftigten sichtbar; je eine Aufgabe planBestaetigen für Planung und Leitung; Bestätigen durch die Schichtverantwortung 403, durch die Planung 200 → verbindliche planGeaendert (dringend) bei der Person, Aufgabe der Leitung erledigt; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), E-14: Resturlaub-Modus „aus“ durch die Planung 200 wirkungslos, durch die Schichtverantwortung 403 („Änderungen an einstellungen sind der Leitung vorbehalten“), gefälschtes Am/Von nie übernommen; Leitung 200, Am = Serverzeit, Von = Leitung; bei „aus“ neue urlaubVerfaellt nicht gespeichert, keine Marke urlaubshinweis; Karte mit Schaltknöpfen nur für die Leitung (Verwaltung › Betrieb), die Planung sieht keine Knöpfe |
| D5 | Kommunikation und Oberfläche | Mailzustellung | ja | ja | teilweise |  | Mailweg SMTP live (0ed91cc); Registrierungs- und Rücksetzmail Ende zu Ende im isolierten Probecontainer mit gleicher Konfiguration geprüft (Koordinator 2026-12-03); am laufenden Produkt nicht geprüft |
| D6 | Kommunikation und Oberfläche | Web-Push | ja | ja | nein |  | VAPID gesetzt; lokal Ende zu Ende geprüft (W5, c85d520f), live nicht |
| D7 | Kommunikation und Oberfläche | Hilfe (feste Texte) | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q9: Hilfe lädt ohne Fehler, Kopfkarten vorhanden |
| D8 | Kommunikation und Oberfläche | Handbuch | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q6: Abschnitt als erledigt markiert (0→1) und zurück (→0) |
| D9 | Kommunikation und Oberfläche | Geführte Tour je Rolle | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q8: am Rechner (Ablauf › Rundgang starten) startet und schließt die Tour; am Telefon (Mehr › Rundgang wiederholen) startet sie nicht (Befund); W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M3 (Tour startet und schließt für Leitung, Planung, Schichtverantwortung, Betriebsrat am Rechner und für die Beschäftigte am Telefon über Mehr › Rundgang wiederholen) |
| D10 | Kommunikation und Oberfläche | Einstellungen inkl. persönliche Wirkung | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q7: Dichte „Kompakt“ nach Neuladen erhalten, zurück auf „Komfortabel“ |
| D11 | Kommunikation und Oberfläche | Mobile Ansicht (Telefonschale) | teilweise | ja | teilweise | WP-21; externe Abnahmen E-2/E-3/E-5 (Android, iOS, Tablet/Desktop/Viewports 360–430 px), Quelle docs/acc45/EXTERNE-ABNAHMEN-UEBERGABE.md (Register der externen Abnahmen, nicht die Betreiberentscheidungen E-1 bis E-16) | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q10: Reiter Heute, Plan, Anliegen, Mehr bei 390 px ohne Querscrollen, Reiter ≥ 24 px; dazu L4 (7fdcb2d); Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-5: Zeitachse (Woche) bei 390 px ohne Seitenüberlauf, Tag per Klick erreichbar; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): Zeitachse (Woche) bei 390 px Spur 520 px, 14 von 35 Bändern ohne Wischen ganz sichtbar, Tagesspalte fixiert |
| D12 | Kommunikation und Oberfläche | PWA, Offline-Lesestand | ja | ja | ja | externe Abnahmen E-2/E-3 (PWA und Offline auf Android/iOS), Quelle docs/acc45/EXTERNE-ABNAHMEN-UEBERGABE.md (Register der externen Abnahmen, nicht die Betreiberentscheidungen E-1 bis E-16) | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q11: Service Worker aktiv; offline neu geladen zeigt die Anwendung den letzten Stand mit „Keine Verbindung — Der Plan ist lesbar …“ |
| D13 | Kommunikation und Oberfläche | Rechtliches in der Anwendung | teilweise | ja | ja | Platzhalter, WP-36 | live ohne 404 |
| D14 | Kommunikation und Oberfläche | Neues Design der Anwendung (Referenz, 47 Ansichten) | ja | ja | teilweise | entschieden E-5 (Betreiber 03.12.2026): Zeitachse wie Referenz, kein Umschalter; mobil und Bedienbarkeit prüfen (W3) | Tokens V3, Rahmen, Startseiten live; L4 hell/dunkel; W5 2026-12-03: Ansicht 13 Sondereinsätze (pruefungen/w5-sondereinsaetze-13.test.js); W8 2026-12-03: 02, 03, 07, 39, 44 (acfe7e40) und 04 Übergabe (pruefungen/w8-uebersichten-3.test.js), Design 46/47; 37 Betrieb nach Referenz (W3, 1e7c6381), im Image 0ed91cc; Design 47/47; Live-Prüfung W1 gegen centric-dp:4f73ac9 (2026-12-03, Prüfbetrieb A, e2e/live/archiv-marke.live.mjs), E-12: Bildmarke im dunklen Seitenkopf (helles Quadrat, dunkles C, Akzentpunkt) in hell/dunkel bei 1440 und 390 nach Token und Referenz, Favicon/App-Symbole byte-gleich; Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs), E-5: Zeitachse Woche wie Referenz (1440/390); Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs), W4: 35 Leistungsnachweis, 36 Abrechnungsdaten, 37 Betrieb, 38 Dienstarten, 40 Datenmitnahme, 41 Datenschutz, 42 Rechtliches (Leitung, 1440) erreichbar, keine Konsolenfehler, jede sichtbare Sel mit Aufklapppfeil (35: 1/1, 37: 4/4, 41: 1/1) |
| D15 | Kommunikation und Oberfläche | Barrierefreiheit WCAG 2.2 AA | teilweise | teilweise | teilweise | WP-40 (offene Prüfungen und Betreiberfragen B3–B8 in docs/acc45/SCHALTERPLAN.md §6) | pruefungen/wcag-wp40.test.js, pruefungen/wp40-zugaenglichkeit.test.js, e2e/wcag-320.spec.mjs; W5 2026-12-03: WP-40 Befund 2 behoben (ZeitFormular, pruefungen/korrektur-oberflaeche.test.js); Image d0c5345 (acc45 d0c53455, live 11:12 UTC): AB-2 Sprunglink und Fokus, AB-3 Zielgrößen (de05d2d9); W35 2026-12-04 lokal (nicht live): e2e/wcag-matrix.spec.mjs grün — Leitung, Planung, Beschäftigte, Betriebsrat × Hauptansichten (16) × 320/390/768/1440 px × hell/dunkel, axe wcag2a/2aa/21a/21aa/22a/22aa (128 Läufe ohne serious/critical), eigene Proben 2.5.8 Zielgröße, 2.4.11 Fokus nicht verdeckt (Tab, 50 Stopps je Ansicht), 1.4.10 kein Querscrollen der Seite; behoben: Fokus unter Kopfblock (src/app/rahmen-stil.js scroll-padding-top), Fokus unter klebender Personenspalte (src/ui/scrollbereich.jsx scroll-padding-left), Antragsinhalt bei 320 px 6 px schmal (src/ansichten/antraegegeteilt.jsx); offen: 1.4.12, Zoom 200/400 %, Screenreader, Safari, echte Geräte, axe als CI-Pflicht |
| D16 | Kommunikation und Oberfläche | Navigation in sechs Bereichen (Pillen, Unterreiter, Telefonreiter) | ja | ja | ja |  | L4: alle fünf Rollen, hell/dunkel, jede Ansicht öffnet ohne Fehlerseite (neu seit 4f142b3a); Live-Suite gegen centric-dp:7fdcb2d (2026-12-03, Prüfbetrieb A gum3g), L4: alle fünf Rollen bei 1440/390, hell/dunkel, jede Ansicht ohne Fehlerseite, Konsolen- oder Netzfehler; Form der Navigation je Rolle (Pillen breit, Menü schmal, Reiter Beschäftigte) |
| D17 | Kommunikation und Oberfläche | Schnellsuche mit Sprungzielen | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), Q5: Strg K „Anträge“ öffnet Anträge; „Urlaub“ findet nichts (Befund); W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe-4.live.mjs:M4 (Schnellsuche: „Urlaub“ → Anträge, Nachname → Personalakte, Dienstkürzel → Tagesdetail, „krank“ → Krankmeldung erfassen) |
| B1 | Datenschutz und Betrieb | Datenschutz: Aufbewahrungsfristen, Löschlauf-Vorschau | ja | teilweise | nein | Löschen (an) erst nach fachlicher und rechtlicher Bestätigung der Fristen (A-8, FN-32 vorläufig 24 Monate; Betreiber 03.12.2026) | Image d0c5345 (acc45 d0c53455, live 11:12 UTC): Art. 17 Pseudonymisierung im Bereichsprotokoll mit H-1/L-12-Fix (2d38d079, 379b019f) wirksam; Löschen (an) weiter aus |
| B2 | Datenschutz und Betrieb | Auskunft nach Art. 15 | ja | ja | ja | WP-19-B6 | W30 Live 03.12. db2b8295, e2e/live/ablaeufe-3.live.mjs:K4 (Verwaltung › Datenschutz › Auskunft für die Beschäftigte: JSON mit Name und Stempel von heute; andere Personen nur in einer Mitteilung an sie (Tauschangebot), sonst nirgends); W31 Live 03.12. 8a365cb3, e2e/live/ablaeufe.live.mjs:A5 (nach der Regel von K4 umgestellt: Dritte nur in Mitteilungen an die Person und in ihren eigenen Anträgen; grün) |
| B3 | Datenschutz und Betrieb | Datenmitnahme (Vollausgabe) | ja | ja | ja |  | Live-Suite gegen centric-dp:0ed91cc (2026-12-03, Prüfbetrieb A gum3g, ohne Selbststart), F11: Vollausgabe (JSON) enthält alle Bereiche des Bestands außer den bewusst ausgenommenen Vertragsfeldern und „klaerung“, dazu alle Einträge des Laufs |
| B4 | Datenschutz und Betrieb | Sicherung außer Haus mit Sicherungsschlüssel | ja | ja | nein |  |  |
| B5 | Datenschutz und Betrieb | Server-Sicherungen im Produkt | ja | ja | ja | WP-28b | Live-Prüfung W1 gegen centric-dp:d0c5345 (2026-12-03 11:21–11:29 UTC, Prüfbetrieb A, erfundene Daten, e2e/live/abnahme-d0c5345.live.mjs): POST /api/sicherung (Leitung) 200, POST /api/wiederherstellen auf diese Sicherung 200 (dreimal); Betrieb danach wie vorher außer dem, was bewusst bleibt (Protokoll, Änderungsspur, Übergaben, Stempel: „1 Stempel aus dem aktuellen Stand behalten“); Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): Sicherung 200, Wiederherstellen 200 (Dienstbuch bleibt wie heute, M-8b); ein zweites Wiederherstellen vier Minuten später → 429 „Bitte in 60 Minuten erneut versuchen“ (Bremse; Stand war ohnehin unverändert) |
| B6 | Datenschutz und Betrieb | Host-Sicherung des Servers (täglich, Wiederherstellungsprobe) | ja | ja | teilweise | BE-3 | Lauf 07:07 UTC ok, Ablage-Prüfung auf Datenkopie ohne Befund; Wiederherstellungsprobe heute nicht |
| B7 | Datenschutz und Betrieb | Gesundheitsendpunkt | ja | ja | ja |  | Container healthy, L0 GET /gesund; Live-Prüfung W1 gegen centric-dp:ba1ceff (2026-12-03 11:55–12:00 UTC, Prüfbetrieb A, erfundene Daten, keine Mails, e2e/live/abnahme-ba1ceff.live.mjs): GET /gesund 200 nur mit Feld status, kein Feld zum Probecontainer |
| B8 | Datenschutz und Betrieb | Überwachung mit externem Alarm | teilweise | nein | nein | Alarm-Webhook nicht belegt (E-8) |  |
| B9 | Datenschutz und Betrieb | Betriebslage für den Betreiber | ja | ja | nein |  |  |
| B10 | Datenschutz und Betrieb | Speicherlage/Bestandsgröße | ja | ja | nein |  |  |

<!-- KENNZAHLEN:ENDE -->

---

## Fassung `b4c347a3` (Fundstellen; Statusspalten veraltet)

**Geprüfter Stand:** Commit `b4c347a3` (Zweig `acc45/steuerung-archiv`). Produktion laut `docs/UEBERGABE-STAND-2026-12-03.md` §2: Image `centric-dp:053e668`, `.env` nur mit Basisvariablen, **keine Feature-Schalter, kein Mailweg, keine VAPID-Schlüssel**. Die Produktion wurde für diese Übersicht nicht angesehen (kein Zugriff).
**Methode:** nur Lesen von Code und Doku. Jede Zeile nennt die Fundstelle. Es liefen keine Tests. Code-Unterschied Produktion → dieser Commit: `git diff --stat 053e668 b4c347a3 -- src server server.mjs website/build.py public` (29 Dateien, u. a. Modulstatus, Modulmasken, Betreiber-2FA, persönliche Einstellungen, Import-Hinweise, Website-Texte).

**Spalten**
- *implementiert*: ja / teilweise / nein, jeweils mit Beleg (Datei, Konstante, Weg).
- *integriert*: Code und Oberfläche sind auf `b4c347a3` erreichbar eingehängt (ja / teilweise / nein).
- *produktiv konfiguriert*: Wirkt die Funktion mit dem Produktionsstand (Image `053e668`, nur Basis-`.env`)? Funktionen mit Schalter, Mailweg, VAPID oder Code, der erst nach `053e668` kam: **nein**.
- *live geprüft*: In dieser Übersicht für keine Funktion geprüft („ungeprüft“).
- Rollenkürzel: BE Betreiber, OL Leitung, PL Planung, SP Sub-Planung/Schichtverantwortung, MA Beschäftigte, BR Betriebsrat. Rechte nach `server/lib/rechte.mjs` (`MATRIX`), Ansichtsrechte nach `src/app/navigation.js` (`BEREICHE`, dritte Spalte).

Fertig heißt hier: Code vorhanden und eingehängt. Fachlich abgenommen, freigegeben oder live geprüft ist damit **keine** Funktion.

---

## 1. Website (`website/build.py`)

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| W1 | Inhaltsseiten (Start, Funktionen, Branchen, Sicherheit, Über uns, Wissen, Rotation, FAQ, 404) | `website/build.py` `seiten[...]` (Z. 647, 838, 990, 1139, 1242, 1344, 1366, 1449, 1823) | öffentlich | keine | ja (statische Seiten aus `build.py`) | ja | unklar: Startseite antwortet 200 (Übergabe §2), Stand der ausgelieferten Website nicht mit dem Commit abgeglichen | ungeprüft | Website-Texte (#729) sind auf diesem Commit, Auslieferung unbekannt |
| W2 | Preise und Preisrechner | `build.py` `seiten["preise.html"]` (Z. 1013), Formular `preisrechner` (Z. 1038), `PAKET_ZUSTAND` (Z. 91) | öffentlich | Paket nur ab Zustand 5 mit Preis | ja (Pakete Zustand 3: „In Vorbereitung – noch nicht buchbar“, ohne Preis) | ja | unklar (siehe W1) | ungeprüft | WEBSITE-W4/W7 BLOCKED |
| W3 | Kontakt, Vorführung/Test anfragen | `build.py` `seiten["kontakt.html"]` (Z. 1529) | öffentlich | keine | teilweise (öffnet nur das Mailprogramm, keine Übertragung an den Server) | ja | unklar | ungeprüft | kein Server-Formular |
| W4 | Rechtsseiten (Impressum, Datenschutz, AGB, Barrierefreiheit) | `build.py` Z. 1602, 1628, 1712, 1782 | öffentlich | keine | teilweise (Texte vorhanden, Rechtsfreigabe fehlt) | ja | unklar | ungeprüft | WP-36, E-18, WEBSITE-W6 BLOCKED |
| W5 | Website im neuen Design (Referenz „CENTRIC – Neues Design“) | – | öffentlich | Referenzdateien (nicht im Repo) | nein | nein | nein | ungeprüft | Übergabe §4.1; V4-5/WEBSITE-W5 BLOCKED |

## 2. Anmeldung, Registrierung, Selbststart, Demo, Betreiber, 2FA, Wiederherstellung, Verwaltung

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| Z1 | Anmeldung per Zugangscode | `POST /api/anmelden` (`server/funktionen/daten.mjs`), `src/speicher.js:206`, `src/main.jsx` | alle Betriebsrollen, BE | keine | ja | ja | ja (Code in `053e668`, kein Schalter) | ungeprüft | |
| Z2 | Abmelden, Sitzungsende | `/api/abmelden` (`daten.mjs`), `src/app/abmelden.js`, `src/app/sitzungsende.js` | alle | keine | ja | ja | ja | ungeprüft | |
| Z3 | Konto-Anmeldung mit E-Mail und Passwort | `server/funktionen/anmeldung.mjs` (`/api/account/anmelden`, `sitzung`, `abmelden`, `mitgliedschaften`, `betrieb`) | Kontoinhaber | Konto aus Registrierung | teilweise (nur Server; kein Aufruf von `/api/account/*` in `src/`) | nein | nein | ungeprüft | PR #175 (OPT-1-F) offen; OPT-4/WR-9 BLOCKED |
| Z4 | Öffentliche Registrierung | `server/funktionen/registrierung.mjs` (`/api/registrierung`, `/verifizieren`, `/passwort`) | öffentlich | `CENTRIC_PUBLIC_REGISTRATION=true` (`registrierung.mjs:78`) und Mailweg | teilweise (nur Server; kein Aufruf in `src/`) | nein | nein | ungeprüft | „betriebsbereit“ erst mit Mailweg (`einrichten.mjs:391`) |
| Z5 | Selbststart (Testbetrieb anlegen) | `server/funktionen/starten.mjs` (`/starten`), `src/main.jsx:444` | öffentlich | `CENTRIC_SELBSTSTART=true` (`starten.mjs:60`) | ja (30 Tage befristet, gebremst, bucht nie ein Paket: `paketstand.mjs:58`) | ja | nein | ungeprüft | |
| Z6 | Öffentlicher Demozugang | `GET /api/demos`, `POST /api/demo` (`daten.mjs:974, 999`), `src/speicher.js:227, 235` | öffentlich | `CENTRIC_DEMO=true` (`schalter.mjs:demoAn`) | ja | ja | nein | ungeprüft | |
| Z7 | Einladungen (Person einladen, Liste, Widerruf, Einlösen) | `server/funktionen/einladung.mjs`, `src/ansichten/einladungen.jsx` (App.jsx, Ansicht Personal) | OL (`roles.assign`); Einlösen ohne Sitzung | frische Bestätigung (2FA, Code oder Passwort) | ja | ja | ja (kein Schalter; Link wird ohne Mail weitergegeben) | ungeprüft | ABN-S2-b BLOCKED (eigene Bremse fürs Einlösen) |
| Z8 | Zweiter Faktor für Leitung/Planung (TOTP, Wiederherstellungscodes) | `server/lib/zweifaktor.mjs`, `kontofaktor.mjs`, `betreiber-zweifaktor.mjs` (`rollenSitzungOhneFaktor`) | OL, PL, Kunde | Pflicht nur mit `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` (sicher-aktiv) | ja | ja | teilweise (Code in `053e668`; Pflicht-Schalter nicht gesetzt) | ungeprüft | OPT-2 BLOCKED |
| Z9 | Betreiber-Anmeldung mit 2FA und Ersteinrichtung des Authenticators | `src/betreiber-2fa.jsx`, `/einrichten/zweifaktor` (`einrichten.mjs:111`), `server/lib/betreiber-zweifaktor.mjs` | BE | `CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT` (sicher-aktiv) | ja | ja | nein (Ersteinrichtung erst nach `053e668`; Live-Fehler laut Übergabe §5) | ungeprüft | E-10 READY; Betreiber-Zugangsdaten erneuern (Übergabe §6) |
| Z10 | Kontowiederherstellung Zugangscode (Verlustfall, Vier-Augen-Freigabe) | `server/lib/kontowiederherstellung-zugang.mjs` (über `/api/anmelden`), `src/lib/verlustweg.js`, `src/verlustweg.jsx` | Träger; Freigabe durch zwei Leitungen | `CENTRIC_KONTOWIEDERHERSTELLUNG=1`; „betriebsbereit“ nur mit Mailweg | teilweise (WR-3 gebaut; WR-4, WR-5, WR-7, WR-8, WR-9 BLOCKED) | ja | nein | ungeprüft | |
| Z11 | Betreiber-Wiederherstellung | – (Betreibercodes antworten 403 „gesperrt“, `kontowiederherstellung-zugang.mjs` Kopf) | BE | Betreiberentscheidung | nein | nein | nein | ungeprüft | WR-BETREIBER BLOCKED |
| Z12 | Einrichtung Verwalterschlüssel, Übersicht, Bindung | `server/funktionen/einrichten.mjs` (`verwalter` Z. 116/304, `uebersicht` Z. 439, `bindung` Z. 455) | BE | `CENTRIC_ADMIN` | ja | ja | ja (Code in `053e668`) | ungeprüft | Erneuerung von Betreibercode/Verwalterschlüssel offen (Übergabe §4.4) |
| Z13 | Umgebungsbericht mit „betriebsbereit“ für Registrierung/Wiederherstellung | `/einrichten/umgebung` (`einrichten.mjs:350`, Block Z. 388–400) | BE | keine | ja | ja | nein (Anzeige `betriebsbereit` erst nach `053e668`) | ungeprüft | |
| Z14 | Zugangscodes erzeugen, Übersicht, sperren | `/api/zugaenge` (`daten.mjs:381`, nur BE), `/api/zugaenge-uebersicht` (Z. 563), `/api/zugang-sperren` (Z. 592, BE oder OL) | BE, OL | frische Anmeldung und 2FA (SI-P6) | ja | ja | ja | ungeprüft | WP-44/E-15: Code-Rotation offen |
| Z15 | Betreiberkonsole: Mandanten, Neuer Mandant, Selbststarts, Demozugänge, Adressänderungen | `NAV_BETREIBER` (`src/app/navigation.js:7`); `betreibermandanten.jsx`, `mandantneuanlegen.jsx`, `selbststarts.jsx`, `demozugaenge.jsx`, `adressaenderungen.jsx` | BE | keine | ja | ja | ja | ungeprüft | Selbststart-/Demolisten leer ohne Z5/Z6 |
| Z16 | Betreiber: Rechnungen, Tarife, Rechner | `betreiberrechnungen.jsx`, `betreiber-tarife.jsx`, `mandantenrechner.jsx`; `server/lib/rechnungsausgang.mjs` | BE | keine | ja | ja | ja | ungeprüft | |
| Z17 | Betreiber: Pakete zubuchen | `src/ansichten/pakete.jsx`; `server/lib/paketstand.mjs` (`PAKET_FREIGABEN` leer, Z. 104; zubuchbar bei Zustand 5 oder Pilot, Z. 327) | BE | Paket im Zustand 5 oder Pilot je Mandant (`pilotAktiv`, Z. 176) | ja | ja | nein (in `053e668` alle Module „geplant“: Branchenpakete ohne Wirkung) | ungeprüft | Übergabe §4.3 |
| Z18 | Datenraum löschen | `/api/raum-loeschen` (`daten.mjs:513`), `server/lib/raumloeschung.mjs` | BE | keine | ja | ja | ja | ungeprüft | |
| Z19 | Bestätigung der Mailadresse | `/zustellung/mailbestaetigung*` (`zustellung.mjs:185`), `src/ansichten/mailbestaetigung.jsx` | alle mit Adresse | `CENTRIC_MAILBESTAETIGUNG` (`angebot`/`pflicht`) und Mailweg | ja | ja | nein | ungeprüft | E-9 READY |

## 3. Planung

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| P1 | Monatsplan | `src/ansichten/monatsplan.jsx`, `wochenliste.jsx`; Ansicht `plan` (`plan.view.all`) | OL, PL, BR (lesen), Kunde | keine | ja | ja | ja | ungeprüft | |
| P2 | Jahresansicht | `src/ansichten/jahresansicht.jsx`; Ansicht `jahr` (`plan.view.unit`) | OL, PL, SP, MA, BR | keine | ja | ja | ja | ungeprüft | |
| P3 | Personaleinsatz | `src/ansichten/einsatzplan.jsx`; Ansicht `einsatz` | wie P2 | keine | ja | ja | ja | ungeprüft | |
| P4 | Schichtfolge (Schichtmodell des Betriebs) | `src/ansichten/schichtfolge.jsx`; Ansicht `folge` (`pattern.edit`) | OL, PL | keine | ja | ja | ja | ungeprüft | |
| P5 | Schichtmodelle je Person (Pflege) | `src/ansichten/schichtmodelle.jsx` (in `schichtfolge.jsx`), `src/lib/schichtmodelle-pflege.js` | OL, PL | `CENTRIC_SCHICHTMODELL_PFLEGE=true` (`schalter.mjs`) | ja | ja | nein | ungeprüft | IMP-6 IN_PROGRESS |
| P6 | Planwirkung der Schichtmodelle je Person | `server/lib/schichtmodell-wirkung.mjs`, `fachpruefung.mjs` (`planDienst`) | OL, PL, Kunde | `CENTRIC_SCHICHTMODELL_WIRKUNG=true` | teilweise (Sicht der Beschäftigten auf fremde Pläne nicht gebaut, `schalter.mjs` Kommentar) | ja | nein | ungeprüft | Entscheidungen P2-26, P2-27 offen |
| P7 | Kontischichtmodelle | siehe Modul M12 | | | | | | | |
| P8 | Bereitschaft (Ansicht) | `src/ansichten/bereitschaft.jsx`; Ansicht `bereitschaft` | OL, PL, SP, MA, BR | keine | ja | ja | ja | ungeprüft | Anrechnung: Modul M6 |
| P9 | Selbstplanung | `src/ansichten/selbstplanung.jsx`, `src/lib/selbstplanung.js`; Ansicht `selbstplan` (`plan.edit.unit`) | OL, PL, SP | keine | ja | ja | ja | ungeprüft | |
| P10 | Sondereinsätze | `src/ansichten/sondereinsaetze.jsx`; `OHNE_BR:plan.view.unit` | OL, PL, SP, MA | keine | ja | ja | ja | ungeprüft | |
| P11 | Offene Schichten | `src/ansichten/offeneschichten.jsx`, `src/lib/offene-schichten.js` | alle | keine | ja | ja | ja | ungeprüft | |
| P12 | Tauschbörse | `src/ansichten/tauschboerse.jsx`; `req.create` | OL, PL, SP, MA | keine | ja | ja | ja | ungeprüft | |
| P13 | Wunschdienste | `src/ansichten/wunschdienste.jsx`; `SCHICHT` | alle im Schichtdienst | keine | ja | ja | ja | ungeprüft | |
| P14 | Anträge (Urlaub u. a.), Urlaubsrunde, Kapazitätsvorschau | `antraegegeteilt.jsx`, `antraege.jsx`, `urlaubsrunde.jsx`, `kapazitaetsvorschau.jsx`; `req.approve.unit` | Stellen: alle; Entscheiden: OL, PL, SP | keine | ja | ja | ja | ungeprüft | |
| P15 | Abwesenheiten, Krankmeldung mit Lücke und Ersatzvorschlag | `src/abwesenheitsarten.js`, `src/ansichten/krankmeldung.jsx`, `krankmeldungen-offen.jsx`, `POST /api/krankmeldung` (`daten.mjs:2872`), `server/lib/krankmeldung.mjs` | MA melden; OL/PL entscheiden | Benachrichtigung per Push/Mail nur mit H5/H6 | ja | ja | ja (ohne Push/Mail) | ungeprüft | |
| P16 | Notrufe | `src/ansichten/notrufe.jsx`, `src/lib/notrufe.js`; `CENTRIC_NOTRUF_JE_STUNDE` (Grenze) | OL, PL, SP, MA | Push nur mit VAPID | ja | ja | teilweise (nur in der App, kein Push) | ungeprüft | |
| P17 | Meine Schichten | `src/ansichten/meineschichten.jsx`; `SCHICHT` | alle im Schichtdienst | keine | ja | ja | ja | ungeprüft | |
| P18 | Planfreigabe, Entwürfe nicht an Beschäftigte | `planfreigabeschalter.jsx`, `freigabeleiste.jsx`; Recht `plan.publish` | OL, PL | keine | teilweise (WP-23 IN_PROGRESS) | ja | ja | ungeprüft | |
| P19 | Dienstarten | `src/ansichten/dienstarten.jsx`; `org.edit` | OL | keine | ja | ja | ja | ungeprüft | |
| P20 | Kalender-Feed (ICS) | `server/funktionen/kalender.mjs` (`/kalender/einrichten`, `daten`, `loeschen`), `server/lib/kalenderfeed.mjs`, `src/speicher.js:1979` | eigene Person | keine | ja | ja | ja | ungeprüft | WP-24b BLOCKED (Altfeeds) |
| P21 | Ausgleich planen | `src/ansichten/ausgleichplanen.jsx` (App.jsx) | OL, PL | keine | ja | ja | ja | ungeprüft | |

## 4. Personal, Qualifikationen, Nachweise, Einarbeitung, Betriebsmittel, Bereiche, Anlagen

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Personal, Personalakte, Einwilligungen | `personal.jsx`, `personalakte.jsx`, `einwilligungen.jsx`; `staff.view`/`staff.edit` | OL, PL, SP (lesen), BR (lesen) | keine | ja | ja | ja | ungeprüft | |
| T2 | Qualifikationen (Matrix) | `qualifikationsmatrix.jsx`; `staff.view` | wie T1 | keine | ja | ja | ja | ungeprüft | |
| T3 | Nachweise und Nachweispflege | `nachweise.jsx`, `nachweispflege.jsx` | wie T1 | keine | ja | ja | ja | ungeprüft | |
| T4 | Kompetenzen | `kompetenzen.jsx` | wie T1 | keine | ja | ja | ja | ungeprüft | |
| T5 | Einarbeitung | `einarbeitung.jsx` | wie T1 | keine | ja | ja | ja | ungeprüft | |
| T6 | Betriebsmittel | `betriebsmittel.jsx`; `OHNE_BR:plan.view.unit` | OL, PL, SP, MA | keine | ja | ja | ja | ungeprüft | |
| T7 | Verteilung der Belastung je Person | `verteilung.jsx`; `OHNE_BR_KUNDE:staff.view` | OL, PL, SP (nur eigener Bereich) | keine | ja | ja | ja | ungeprüft | |
| T8 | Betrieb: Einheiten/Bereiche, Standorte, Einsatzorte, Jugendschutz, Geo-Schalter | App.jsx Ansicht `betrieb` (`BETRIEB`, `navigation.js:betriebAnsichtErlaubt`); `standorte.jsx`, `einsatzorte.jsx`, `jugendschutz-schalter.jsx`, `geo-schalter.jsx` | OL; PL (schmale Ansicht) | keine | ja | ja | teilweise (Ansicht für die Planung erst nach `053e668`) | ungeprüft | |
| T9 | Anlagen und Maschinenqualifikationen | siehe Module M10, M11 | | | | | | | |
| T10 | Personalimport aus Datei | `src/ansichten/import.jsx`, `import-datei.jsx`, `server/funktionen/import.mjs` (`/api/import/*`); Oberfläche `IMPORT_DATEI_AKTIV = true` | OL, PL (`staff.edit`) | `CENTRIC_IMPORT_AKTIV=true` (sonst 404, `server.mjs` `aktiv`) | ja | ja | nein | ungeprüft | Datei-Hinweise (#718) erst nach `053e668` |
| T11 | Schichtzyklus-Import | `src/ansichten/import-schicht.jsx` (in `import.jsx:63`), `src/lib/import-schicht-ablauf.js`, `server/lib/import/schichtuebernahme.mjs` | OL, PL (`org.edit` oder `pattern.edit`) | `CENTRIC_IMPORT_AKTIV`; Planwirkung `CENTRIC_SCHICHTMODELL_WIRKUNG` | ja | ja | nein | ungeprüft | Prüfung `import-schichtzyklus-uebernahme` scheiterte schon auf `053e668` (Übergabe §1) |

## 5. Branchenmodule (12) und Pakete (4)

Gemeinsam für M1–M12: Register `server/lib/branchenmodule.mjs` (`BRANCHENMODULE`, Z. 180; auf diesem Commit alle `status: "vorlaeufig"`, `abnahme` 2026-12-02 = technische Freigabe, **keine fachliche Abnahme**), Oberflächen-Einhängung `src/module/index.js` über `src/module/kern.jsx`. Wirkung je Betrieb nur mit gebuchtem Paket (Zustand 5 oder Pilot), vom Betrieb eingeschaltetem Modul und bei Wachbuch/Objektbericht bestätigter Mitbestimmung. Einschalten: OL (`org.edit`). In `053e668` stehen alle zwölf auf „geplant“ (ohne Wirkung), die Masken der Module M5–M11 fehlen dort. Fachnachweise FN-01…FN-34 offen (E-22 READY).

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| M1 | Posten (Sicherheit) | `server/lib/modul-posten.mjs`; `src/module/posten.jsx`, `posten-pflege.js`, `posten-wechsel.js` | OL, PL (Pflege), Nutzung nach Rollenmatrix | Paket `sicherheit` | ja | ja | nein | ungeprüft | WP-19.1 IN_PROGRESS |
| M2 | Wachbuch | `server/lib/modul-wachbuch.mjs`, `modul-wachbuchweg.mjs`, `POST /api/wachbuch` (`daten.mjs:2944`); `src/module/wachbuch.jsx`, `wachbuch-eintrag.js` | Eintrag laut `wachbuchEintragRolle` | Paket `sicherheit`, Mitbestimmung bestätigt | ja | ja | nein | ungeprüft | WP-19.2 BLOCKED |
| M3 | Objektbericht | `server/lib/modul-objektbericht.mjs`; `src/module/objektbericht.jsx`, `objektbericht-ausgabe.js` | OL, PL | Paket `sicherheit`, Mitbestimmung, Modul `posten` | ja (Vorschau; CSV-Ausgabe je Objekt und Zeitraum eingehängt, `pruefungen/objektbericht-ausgabe.test.js`) | ja | nein | ungeprüft | WP-19.3 BLOCKED |
| M4 | Bereichs- und Wachabteilungsplanung | `server/lib/modul-bereichsplan.mjs`, `POST /api/bereichsprotokoll-archivieren` (`daten.mjs:3260`, ohne Freigabe 423); `src/module/bereichsplan.jsx`, `bereichsplan-pflege.js`, `bereichsplan-archiv.js` | OL, PL, SP (Zuordnung) | Paket `pflege` | ja | ja | nein | ungeprüft | WP-19.4 BLOCKED |
| M5 | Pflegequalifikationen | `server/lib/modul-pflegequal.mjs`; `src/module/pflegequal.jsx`, `pflegequal-pflege.js` | OL, PL | Paket `pflege` | ja | ja | nein | ungeprüft | WP-19.5 BLOCKED (u. a. M-PQ1) |
| M6 | Bereitschaftsdienst und Rufbereitschaft mit Anrechnung | `server/lib/modul-bereitschaftsdienst.mjs`; `src/module/bereitschaftsdienst.jsx`, `bereitschaft-pflege.js` | OL, PL | Paket `klinik` | ja | ja | nein | ungeprüft | WP-19.6 BLOCKED |
| M7 | Geteilte Dienste | `server/lib/modul-geteilterdienst.mjs`; `src/module/geteilterdienst.jsx`, `geteilterdienst-pflege.js` | OL, PL | Paket `klinik` | ja | ja | nein | ungeprüft | WP-19.7 BLOCKED (Stempelpfade) |
| M8 | Funktionsdienste | `server/lib/modul-funktionsdienst.mjs`; `src/module/funktionsdienst.jsx`, `funktionsdienst-pflege.js` | OL, PL | Paket `klinik` | ja | ja | nein | ungeprüft | WP-19.8 BLOCKED |
| M9 | Rotationen | `server/lib/modul-rotation.mjs`; `src/module/rotation.jsx`, `rotation-pflege.js` | OL, PL | Paket `klinik` | ja | ja | nein | ungeprüft | WP-19.9 BLOCKED |
| M10 | Anlagenbindung | `server/lib/modul-anlagen.mjs`; `src/module/anlagen.jsx`, `anlagen-pflege.js` | OL, PL | Paket `industrie` | ja | ja | nein | ungeprüft | WP-19.10 BLOCKED |
| M11 | Maschinenqualifikationen | `server/lib/modul-maschinenqual.mjs`; `src/module/maschinenqual.jsx`, `maschinenqual-pflege.js` | OL, PL | Paket `industrie`, Modul `anlagen` | ja | ja | nein | ungeprüft | WP-19.11 BLOCKED |
| M12 | Kontischichtmodelle mit Stufenversatz | `server/lib/modul-kontimodelle.mjs`; `src/module/kontimodelle.jsx`, `kontimodelle-uebernehmen.js` | OL, PL | Paket `industrie` | ja | ja | nein | ungeprüft | WP-19.12 BLOCKED |
| K1 | Paket Sicherheit (posten, wachbuch, sperreEigen, geofence, objektbericht) | `server/lib/paketstand.mjs` `PAKET_MERKMALE` (Z. 24) | BE bucht | Zustand 5 oder Pilot | teilweise (Zustand 3; `PAKET_FREIGABEN` leer) | ja | nein | ungeprüft | WP-19 IN_PROGRESS, WP-19.13 IN_PROGRESS |
| K2 | Paket Pflege (fachkraftquote, uebergabe, bereichsplan, pflegequal) | wie K1 | BE bucht | wie K1 | teilweise (Zustand 3) | ja | nein | ungeprüft | |
| K3 | Paket Klinik (bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation, uebergabe, fachkraftquote) | wie K1 | BE bucht | wie K1 | teilweise (Zustand 3) | ja | nein | ungeprüft | |
| K4 | Paket Industrie (anlagen, maschinenqual, kontimodelle) | wie K1 | BE bucht | wie K1 | teilweise (Zustand 3) | ja | nein | ungeprüft | |

## 6. Prüfung, Arbeitszeit, Besetzung, Belastung, Planer, Intelligence, Assistenz

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| R1 | Prüfung (ArbZG, Schutzvorschriften, Ruhezeit) | `src/ansichten/pruefung.jsx`, `src/pruefung.jsx`, `src/regelwerk.js`, `server/lib/fachpruefung.mjs`; `plan.view.all` | OL, PL, BR | keine | ja | ja | ja | ungeprüft | RB-P217 BLOCKED (Ampel ohne Bedarf) |
| R2 | Untergrenzen (PpUGV, PPP-RL, Therapieminuten) | `untergrenzen.jsx`, `therapieminuten.jsx`, `src/ppugv.js`, `src/ppprl.js` | OL, PL, SP, MA, BR | keine | ja | ja | ja | ungeprüft | |
| R3 | Lenkzeiten | `lenkzeiten.jsx`; `OHNE_BR:plan.view.unit` | OL, PL, SP, MA | keine | ja | ja | ja | ungeprüft | |
| R4 | Belastung, Belastbarkeit | `belastung.jsx` (`plan.view.unit`), `belastbarkeit.jsx` (`plan.edit.unit`), `src/lib/belastung.js` | OL, PL, SP | keine | ja | ja | ja | ungeprüft | |
| R5 | Besetzung: Lagebild, Zeitachse, Start/Prioritäten, Planstand | `lagebild.jsx`, `zeitachse.jsx`, `prioritaeten.jsx`, `planstand.jsx` | je Ansicht `plan.view.unit` | keine | ja | ja | ja | ungeprüft | |
| R6 | Auswertung für den Betriebsrat (Aggregate mit Kleingruppenschutz) | `GET /api/br-auswertung` (`daten.mjs:1607`), `server/lib/br-auswertung.mjs`; Ansicht `brauswertung` (`BR:audit.view`) | BR | keine | ja | ja | ja | ungeprüft | E-30 READY (Rechtsprüfung) |
| R7 | Zeiterfassung: Stempeln, Stempelpuffer, Offline-Stempeln, Standortprüfung | `stempeluhr.jsx`, `src/stempelvorgang.js`, `src/stempelpuffer.js`, `offline-schalter.jsx`, `POST /api/stempeln` (`daten.mjs:2342`) | MA, alle im Schichtdienst | Offline und Geo je Betrieb einstellbar | ja | ja | ja | ungeprüft | E-4 (Geo), E-6 (Offline) BLOCKED |
| R8 | Stempelkorrektur, Korrekturanträge, Zeit bestätigen | `/api/stempel-korrektur`, `korrektur-antrag`, `korrektur-entscheiden`, `zeit-bestaetigen` (`daten.mjs:2727–3125`); `korrekturen.jsx`, `korrekturantraege.jsx` | MA stellen; OL/PL entscheiden | keine | ja | ja | ja | ungeprüft | WP-14c, WP-07b REVIEW |
| R9 | Selbstauskunft mit Freigabe | `selbstauskunft.jsx`, `POST /api/selbstauskunft-entscheiden` (`daten.mjs:3188`), `server/lib/selbstauskunft.mjs` | MA; OL/PL entscheiden | keine | ja | ja | ja | ungeprüft | WP-15 REVIEW |
| R10 | Regelwerk, interne Vorgaben, Tarifwerk | `regelwerk.jsx`, `vorgaben.jsx` (in `einstellungen.jsx`), `tarifwerk.jsx`, `src/regelregister.js`, `src/tarifwerke.js` | OL | keine | teilweise (WP-I4 IN_PROGRESS, PR #177 offen) | ja | ja | ungeprüft | |
| R11 | Planungsassistent (regelbasiert, Vorschläge mit Freigabe) | `src/ansichten/assistent.jsx` (`planeMonat`), `assistent2.jsx`, `src/app/aktionen/assistenz.js` | OL, PL | keine | ja | ja | ja | ungeprüft | |
| R12 | Planer: Planvorschlag, Übernahme, Rücknahme (Rechenpool, 202/`auftragId`) | `src/ansichten/planer-vorschlag.jsx` (in `monatsplan.jsx`), `POST /api/planer-vorschlag`, `planer-uebernahme`, `planer-rueckgaengig*`, `GET /api/planer-auftrag/<id>` (`daten.mjs:3278–3341`); `server/lib/engine/planer.mjs` (`PLANER_AN = true`), `planer-rechenpool.mjs` | OL, PL | je Betrieb: Hauptschalter, Antwort zur Mitbestimmungsvertretung, Planerschalter, keine Pause, Planungsreife | ja | ja | nein (in `053e668` ist `KI_STEUERUNG_PROZESS = "aus"`: kein Bedienweg für Hauptschalter und Frage) | ungeprüft | `RECHENPOOL_FREIGABE = "vorläufig, FREIGABE OFFEN"`; WP-I7 IN_PROGRESS |
| R13 | Planer: Verbessern (begutachten, Teilübernahme, Rücknahme, Ablehnen) | `src/komponenten/planer-verbessern.jsx` (in `monatsplan.jsx`), `server/lib/planer-verbessern-aktion.mjs` (`daten.mjs:3296`) | OL, PL | wie R12 | teilweise (Übernahme/Rücknahme im Browser nicht geprüft; RELEASE-PROZESS §10.1 B3) | ja | nein | ungeprüft | WP-I9 BLOCKED |
| R14 | Planer-Aggregate (Vorgabenbudgets) | `server/lib/engine/planeraggregate.mjs` (`PLANER_AGGREGATE_AN = true`), `server/lib/vorgabenwirkung.mjs` | OL, PL | ruht bei Pause | ja | ja | nein (hängt an R12) | ungeprüft | fachliche Abnahme offen |
| R15 | Intelligence-Steuerung (Hauptschalter, Frage zur Vertretung, Pause, Transparenz) | `src/ansichten/ki-steuerung.jsx` (`KI_STEUERUNG_PROZESS = "an"`, in `einstellungen.jsx`), `server/lib/ki-steuerung.mjs`, `server/lib/intelligence/transparenz.mjs` | OL bedient; Transparenz je Rolle; BR-Pause nur mit `CENTRIC_KI_BR_PAUSE` | `CENTRIC_KI_BR_PAUSE` bleibt aus (rechtlich nicht freigegeben) | teilweise (Karte zeigt auch Schalter F1–F18 ohne Serververbraucher, RELEASE-PROZESS §10.1 F1) | ja | nein (in `053e668` „aus“) | ungeprüft | WP-I16 IN_PROGRESS |
| R16 | Intelligence-Funktionen mit Sprachmodell (F3 Ausfallvorschlag, F5 Nachrichten, F6 Fragen an Daten, F7A Altplan, F15 Änderungsübersicht, Batch) | `server/lib/intelligence/funktionen/*.mjs`, `server/lib/intelligence/gateway/*` (`attrappe.mjs`), `src/ansichten/intelligence/*` | OL, PL | Gateway-Schalter `CENTRIC_KI_MODUS` (in keinem Serverweg verdrahtet, `gateway/schalter.mjs` Kopf), Anbieter | teilweise (Bibliotheken; kein Anbieter angebunden) | nein (kein Weg in `server/funktionen`, Ansichten nicht eingehängt: `Aenderungsuebersicht.jsx` Kopf) | nein | ungeprüft | WP-I18…WP-I37, E-25…E-28 |
| R17 | Hilfe-Suche und Hilfe-Assistent | `server/funktionen/hilfe.mjs` (`/api/hilfe/status`, `/api/hilfe/frage`), `server/lib/intelligence/hilfe/assistent.mjs`, `src/ansichten/hilfe-frage.jsx` (in `hilfe.jsx`) | alle | `CENTRIC_HILFE_ASSISTENT=suche` oder `an`; `an` braucht ein Gateway (heute keines) | teilweise (`suche` ja; `an` ohne Gateway wirkungslos) | ja | nein | ungeprüft | WP-I23 BLOCKED |

## 7. Speichern, Teilspeicherung, Abschluss, Import, Export, Leistungsnachweis, Lohn

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| S1 | Speichern des Bestands (Voll-PUT mit Konfliktschutz) | `GET/PUT /api/bestand` (`daten.mjs`), `src/speicher.js` | schreibende Rollen | keine | ja | ja | ja | ungeprüft | WP-48-GB IN_PROGRESS (Öffnen schreibt) |
| S2 | Teilspeicherung je Segment | `POST /api/bestand/teile` (`daten.mjs`), `server/lib/teilweg.mjs`, `src/app/teilweg-steuerung.js`, `src/app/teilkonflikt.js` | schreibende Rollen | `CENTRIC_TEILSPEICHERUNG=true` | ja | ja | nein | ungeprüft | Messung WP-48.9 offen; WP-48 IN_PROGRESS |
| S3 | Löschlauf der Leitung als eigener Weg | `POST /api/loeschlauf` (`daten.mjs`), `server/lib/loeschlauf.mjs` | OL | `CENTRIC_TEILSPEICHERUNG=true` (sonst über Voll-PUT) | ja | ja | teilweise (Weg über Voll-PUT ja, eigener Weg nein) | ungeprüft | |
| S4 | Monatsabschluss und Wiederöffnen | `POST /api/monatsabschluss` (`daten.mjs:2991`), `server/lib/monatsabschluss.mjs`, `src/ansichten/monatsabschluss.jsx`, `monatskorrektur.jsx` | OL, PL | keine | ja | ja | ja | ungeprüft | WP-16 REVIEW |
| S5 | Abschluss segmentweise / ohne Sperre | `server/lib/abschluss-segmentweise.mjs` | OL, PL | `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_ABSCHLUSS_OHNE_SPERRE` | ja | ja | nein | ungeprüft | Messung WP-48.9 offen |
| S6 | Lohnexport (Datei für die Lohnbuchhaltung) | Aktion `lohnexport` in `/api/monatsabschluss`; `LOHNEXPORT_AN = true` (`monatsabschluss.mjs:86`); `src/ansichten/lohnausgabe.jsx`, `server/lib/lohnrechnung.mjs` | OL, PL | keine (Konstante) | teilweise (als vorläufig gekennzeichnet; Fachfragen WP16C-Q10, LOHN-A-6 offen; kein amtliches DATEV-Format) | ja | ja (Konstante auch in `053e668`) | ungeprüft | |
| S7 | Korrekturrevisionen nach bestätigtem Lohnexport | Aktionen `korrektur-beginnen/-freigeben/-verwerfen` in `/api/monatsabschluss` | OL, PL | wie S6 | teilweise (WP-16c REVIEW) | ja | ja (Konstante) | ungeprüft | E-29 BLOCKED (externe Prüfung) |
| S8 | Abrechnungsdaten (Zuschläge, Stunden, CSV) | `src/ansichten/abrechnungsdaten.jsx`; Ansicht `abrechnung` (`account.view.all`) | OL, PL, SP | keine | ja | ja | ja | ungeprüft | |
| S9 | Import | siehe T10, T11 | | | | | | | |
| S10 | Exporte (Plan, Auswertungen, Zuschlags-CSV) | `src/app/aktionen/ausgaben.js`, `src/lib/download.js`; Recht `export.data` | OL, PL, BR | keine | ja | ja | ja | ungeprüft | |
| S11 | Leistungsnachweis für Auftraggeber | `src/ansichten/auftraggeberbericht.jsx`, `src/lib/auftraggeber.js`; Ansicht `nachweis` (`OHNE_BR:plan.view.unit`) | OL, PL, SP, MA | keine | ja | ja | ja | ungeprüft | |

## 8. Dienstbuch, Brett, Übergabe, Benachrichtigungen, Hilfe, Handbuch, Einstellungen, Mobil, PWA

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Dienstbuch | `src/ansichten/dienstbuch.jsx`; Ansicht `buch` (`plan.edit.unit`) | OL, PL, SP | keine | ja | ja | ja | ungeprüft | |
| D2 | Schwarzes Brett | `schwarzesbrett.jsx`, `src/lib/aushang.js` | alle | keine | ja | ja | ja | ungeprüft | |
| D3 | Schichtübergabe | `schichtuebergabe.jsx`; Ansicht `uebergabe` (`PAKET:uebergabe|plan.edit.unit`) | OL, PL, SP | Paket `pflege` oder `klinik` gebucht | ja | ja | nein (Paket nicht zubuchbar ohne Zustand 5/Pilot) | ungeprüft | |
| D4 | Mitteilungen in der Anwendung | `src/ansichten/nachrichten.jsx`, `server/lib/mitteilungen.mjs` | alle | keine | ja | ja | ja | ungeprüft | |
| D5 | Mailzustellung | `server/lib/versand.mjs`, `server/funktionen/zustellung.mjs` | alle | SMTP (`CENTRIC_SMTP_*`) oder `RESEND_API_KEY` mit `CENTRIC_ABSENDER` | ja | ja | nein (kein Mailweg) | ungeprüft | WP-30 BLOCKED, E-9 READY |
| D6 | Web-Push | `server/lib/webpush.mjs`, `/zustellung/schluessel`, `anmelden`, `abmelden`, `senden` (`zustellung.mjs`), `src/speicher.js:1587` | alle | `VAPID_PUBLIC`/`VAPID_PRIVATE` | ja | ja | nein (keine VAPID-Schlüssel) | ungeprüft | DEP-1 REVIEW (web-push 4) |
| D7 | Hilfe (feste Texte) | `src/ansichten/hilfe.jsx` | alle | keine | ja | ja | ja | ungeprüft | Hilfe-Frage: R17 |
| D8 | Handbuch | `src/ansichten/handbuch.jsx`, `src/handbuch-inhalt.js`, `src/lib/handbuch.js` | alle | keine | ja | ja | ja | ungeprüft | |
| D9 | Geführte Tour je Rolle | `src/ansichten/tourleiste.jsx`, `src/tour-inhalt.js`, `src/lib/tour.js` | alle | keine | ja | ja | ja | ungeprüft | |
| D10 | Einstellungen inkl. persönliche Wirkung (Startansicht, Bewegung reduzieren) | `src/ansichten/einstellungen.jsx`, `src/app/persoenliche-wirkung.js` (#731) | alle | keine | ja | ja | teilweise (persönliche Wirkung erst nach `053e668`) | ungeprüft | |
| D11 | Mobile Ansicht für Beschäftigte | `src/ansichten/mobil.jsx` (App.jsx) | MA, alle | keine | teilweise (WP-21 BLOCKED: Smartphone/Tablet für alle Rollen) | ja | ja | ungeprüft | E-2, E-3, E-5 BLOCKED |
| D12 | PWA, Offline-Lesestand | `public/manifest.webmanifest`, `public/sw.js`, `offline-schalter.jsx` | alle | keine | ja | ja | ja | ungeprüft | E-2/E-3 (Android/iOS) BLOCKED |
| D13 | Rechtliches in der Anwendung | `src/rechtstexte.jsx`; Ansicht `rechtliches` | alle | keine | teilweise (Platzhalter, WP-36 BLOCKED) | ja | ja | ungeprüft | |
| D14 | Neues Design der Anwendung (Referenz, 47 Ansichten) | `src/v4/`, `src/ui/` (älteres V4-Glass-System) | alle | Referenzdateien (nicht im Repo) | nein (laufende Oberfläche weicht ab, Übergabe §4.1) | nein | nein | ungeprüft | V4-3b/V4-4 IN_PROGRESS, V4-3c/V4-3d/V4-6 BLOCKED |
| D15 | Barrierefreiheit WCAG 2.2 AA | quer (axe-Prüfungen in `e2e/`) | alle | keine | teilweise (WP-40 IN_PROGRESS) | teilweise | teilweise | ungeprüft | |

## 9. Datenschutz, Datenmitnahme, Sicherung, Betriebsanzeigen

| Nr | Funktion | Ort im Code | Rolle(n) | Schalter/Voraussetzung | implementiert | integriert | produktiv konfiguriert | live geprüft | Bemerkung/Blocker |
|---|---|---|---|---|---|---|---|---|---|
| B1 | Datenschutz: Aufbewahrungsfristen, Löschlauf-Vorschau | `src/ansichten/datenschutz.jsx`, `server/lib/aufbewahrung.mjs` (`datenschutzModus`, Z. 183), `server/lib/datenschutzlauf.mjs` | OL (`org.edit`) | `CENTRIC_DATENSCHUTZLAUF` (Vorgabe `vorschau`; `an` löscht) | ja | ja | teilweise (Vorschau ja; Löschen bewusst aus) | ungeprüft | `an` nur mit Betreiberentscheidung |
| B2 | Auskunft nach Art. 15 | `GET /api/auskunft` (`daten.mjs:3383`), `server/lib/auskunft.mjs` | OL; eigene Person | keine | ja | ja | ja | ungeprüft | WP-19-B6 BLOCKED (Berichtigung bei ausgeschaltetem Modul) |
| B3 | Datenmitnahme (Vollausgabe) | `src/ansichten/datenmitnahme.jsx`, `GET /api/vollausgabe` (`daten.mjs:3448`) | OL (`org.edit`) | keine | ja | ja | ja | ungeprüft | |
| B4 | Sicherung außer Haus mit Sicherungsschlüssel | `sicherungausserhaus.jsx` (in `datenmitnahme.jsx`), `/api/sicherungsschluessel` GET/POST/DELETE (`daten.mjs:3485–3662`) | OL | keine | ja | ja | ja | ungeprüft | |
| B5 | Server-Sicherungen im Produkt (anlegen, Liste, Wiederherstellen) | `sicherungenverwalten.jsx`, `POST /api/sicherung`, `GET /api/sicherungen`, `POST /api/wiederherstellen` (`daten.mjs:3692–3760`), `server/lib/sicherungen.mjs` | OL | keine | ja | ja | ja | ungeprüft | WP-28b IN_PROGRESS (ENOENT unter Last) |
| B6 | Host-Sicherung des Servers (täglich, Wiederherstellungsprobe) | `docs/BETRIEB-SICHERUNG.md`, `docs/RESTORE-ANLEITUNG.md` (Betrieb, keine Produktfunktion) | BE | Sicherungskonfiguration auf dem VPS | ja | – | ja laut Übergabe §2 (`CENTRIC_PROD_IMAGE` noch nicht auf `053e668`) | ungeprüft | E-7 READY; BE-3 BLOCKED (Widerrufbücher) |
| B7 | Gesundheitsendpunkt | `GET /gesund` (`server.mjs:495`), `server/lib/gesund.mjs` | öffentlich | keine | ja | ja | ja (laut Übergabe 200) | ungeprüft | |
| B8 | Überwachung mit externem Alarm | `server/lib/gesund.mjs`, `CENTRIC_UEBERWACHUNG` (standard-an), `CENTRIC_ALARM_WEBHOOK` | BE | Alarm-Webhook | teilweise (Alarm nur mit Webhook) | ja | nein (kein Webhook in der Basis-`.env`) | ungeprüft | E-8 READY |
| B9 | Betriebslage für den Betreiber | `GET /lage` (`server/funktionen/lage.mjs`), `src/speicher.js:2009` | BE | keine | ja | ja | ja | ungeprüft | |
| B10 | Speicherlage/Bestandsgröße | `src/ansichten/speicherlage.jsx`, `server/lib/bestandgroesse.mjs` | OL | keine | ja | ja | ja | ungeprüft | |

---

## 10. Zählung

| Spalte | ja | teilweise | nein | sonst |
|---|---|---|---|---|
| implementiert | 97 | 22 | 3 | – |
| integriert | 114 | 1 | 6 | 1 („–“, Host-Sicherung ist Betrieb) |
| produktiv konfiguriert | 67 | 7 | 44 | 4 („unklar“, Website) |
| live geprüft | 0 | – | – | 122 ungeprüft |

Gezählt über 122 Funktionszeilen mit Status. Die drei Verweiszeilen P7, T9 und S9 haben keinen eigenen Status. Gezählt wird jeweils das erste Wort der Spalte.

## 11. Offene fachliche Anforderungen (`docs/acc45/work-packages.json`, Status ≠ DONE/INTEGRATED/VERIFIED)

172 Einträge, mit der Datei abgeglichen (IDs, Status, Prio). Statuszählung der Datei: INTEGRATED 120, BLOCKED 112, IN_PROGRESS 24, READY 23, REVIEW 13, DONE 3.

| ID | Titel | Prio | Status |
|---|---|---|---|
| WP-09 | Kette B nach main | P1 | BLOCKED |
| WP-15 | Selbstauskunft mit Freigabe und Stempelabgleich | P1 | REVIEW |
| WP-16 | Pausen und Monatsabschluss | P1 | REVIEW |
| WP-19 | Branchenpakete (12 Module) | P1 | IN_PROGRESS |
| WP-21 | Smartphone/Tablet für alle Rollen | P1 | BLOCKED |
| WP-23 | Entwürfe nicht an Beschäftigte ausliefern | P2 | IN_PROGRESS |
| WP-30 | Mail und Push in Produktion | P2 | BLOCKED |
| WP-34 | Branches aufräumen, Spezifikationen integrieren | P2 | BLOCKED |
| WP-36 | Rechtstexte ohne Platzhalter | P3 | BLOCKED |
| WP-40 | Barrierefreiheit WCAG 2.2 AA | P3 | IN_PROGRESS |
| WP-42 | Endabnahme und Produktions-Rollout | P1 | BLOCKED |
| WP-44 | Zugangscodes bewerten, rotieren, Klartext beseitigen (A9) | P0 | BLOCKED |
| WP-16c | Monatsabschluss: Korrekturrevisionen nach bestätigtem Lohnexport | P0 | REVIEW |
| WP-42a | Release-Kandidat ACC45 + WP-19 (technischer Teil von WP-42) | P1 | BLOCKED |
| WP-48 | Sichere Teilspeicherung und kurze Raumsperre beim Monatsabschluss | P0 | IN_PROGRESS |
| WP-14c | Stempel-/Korrekturkette: Folgebefunde F2, F4–F8 | P1 | REVIEW |
| WP-16b | Spur: ältere Spur-Zeilen nennen noch den Tag | P2 | REVIEW |
| WP-24b | Kalender: Altfeeds ohne Herkunft, Bereinigung, Umschlüsselung | P2 | BLOCKED |
| WP-28b | Lasttest-Befund 6: Sicherung bricht unter Last ab | P2 | IN_PROGRESS |
| WP-07b | Stempel-Sonderfall „500 nach Speicherung“ | P1 | REVIEW |
| WP-19.1 | Modul Posten | P1 | IN_PROGRESS |
| WP-19.2 | Modul Wachbuch | P1 | BLOCKED |
| WP-19.3 | Modul Objektbericht | P1 | BLOCKED |
| WP-19.4 | Modul Bereichsplan + Zuordnungskern | P1 | BLOCKED |
| WP-19.5 | Modul Pflegequalifikation | P1 | BLOCKED |
| WP-19.6 | Modul Bereitschaftsdienst | P1 | BLOCKED |
| WP-19.7 | Modul Geteilter Dienst (Stempelpfade) | P1 | BLOCKED |
| WP-19.8 | Modul Funktionsdienst | P1 | BLOCKED |
| WP-19.9 | Modul Rotation | P1 | BLOCKED |
| WP-19.10 | Modul Anlagen | P1 | BLOCKED |
| WP-19.11 | Modul Maschinenqualifikation | P1 | BLOCKED |
| WP-19.12 | Modul Kontinuierliche Schichtmodelle | P1 | BLOCKED |
| WP-19.13 | WP-19 Modulabnahme (E2E, Viewports, Rollenmatrix, Status „vorlaeufig“) | P1 | IN_PROGRESS |
| WP-19.R | Rettungsdienst-Branchenprofil | P1 | BLOCKED |
| WP-19-B6 | Berichtigung nach Art. 16 bei ausgeschaltetem Modul | P3 | BLOCKED |
| WP-I1 | Warnen-oder-Sperren abschließen | P2 | BLOCKED |
| WP-I4 | Interne Vorgaben: Verwaltung | P2 | IN_PROGRESS |
| WP-I7 | Planer-Kern (Rechnung) | P2 | IN_PROGRESS |
| WP-I8 | Varianten, Erfüllungsbericht, Konflikte mit Ursache | P2 | BLOCKED |
| WP-I9 | Verbessern-Modus, Änderungsliste, Übernahme | P2 | BLOCKED |
| WP-I16 | Betriebssteuerung und Transparenz (Schalter, BR-Pausierung, Notschalter) | P3 | IN_PROGRESS |
| WP-I18 | Anbieter live anbinden (technisch) | P3 | BLOCKED |
| WP-I19 | Altplan-Übernahme (F7A) | P3 | IN_PROGRESS |
| WP-I20 | Ausfall-Vorschlag (F3) | P3 | IN_PROGRESS |
| WP-I21 | Testsätze, Schattenbetrieb, Regression-Gate | P3 | BLOCKED |
| WP-I22 | F1 Plan-Erklärer + F2 KI-Ausbau | P3 | BLOCKED |
| WP-I23 | F9 Hilfe-Assistent | P3 | BLOCKED |
| WP-I24 | F15 Änderungsübersicht | P3 | IN_PROGRESS |
| WP-I25 | F16 Regel-Übersetzer | P3 | BLOCKED |
| WP-I26 | F17 Regel-Konflikte erklären | P3 | BLOCKED |
| WP-I27 | F7B Scan/PDF/Foto | P3 | BLOCKED |
| WP-I28 | F8 Schichtmodell-Analyse | P3 | BLOCKED |
| WP-I29 | Batch-Infrastruktur + F4, F11, F12 | P3 | IN_PROGRESS |
| WP-I30 | F5 Nachrichten-Werkstatt | P3 | IN_PROGRESS |
| WP-I31 | F6 Fragen an Daten | P3 | IN_PROGRESS |
| WP-I32 | F10 Personalansatz | P3 | BLOCKED |
| WP-I33 | F14 Was-wäre-wenn | P3 | BLOCKED |
| WP-I34 | F18 Plan-Gutachten + F13 Planvorschlag (Texte) | P3 | BLOCKED |
| WP-I35 | Kontingent, Preise, Zukauf (bedingt) | P3 | BLOCKED |
| WP-I36 | Governance-Ansichten | P3 | BLOCKED |
| WP-I37 | Intelligence-Abnahme und Rollout | P3 | BLOCKED |
| E-1 | Staging-Abnahme Integrationsstand inkl. WP-12 Prüfpunkte 3.1–3.4 | P1 | BLOCKED |
| E-2 | Android: PWA (WP-37), Offline-Stempeln (WP-07) | P1 | BLOCKED |
| E-3 | iOS: PWA, Offline-Stempeln | P1 | BLOCKED |
| E-4 | Geo/GPS am Einsatzort (WP-20/29) | P1 | BLOCKED |
| E-5 | Tablet, Desktop, Viewports 360/390/430 px | P1 | BLOCKED |
| E-6 | Offline- und Wiederanlauf-Tests | P1 | BLOCKED |
| E-7 | Backup außer Haus und tatsächlicher Restore (WP-04) | P1 | READY |
| E-8 | Monitoring, externe Alarmierung (WP-05) | P1 | READY |
| E-9 | E-Mail und Push (WP-30) | P1 | READY |
| E-10 | Betreiber-2FA einrichten (WP-32c) | P1 | READY |
| E-11 | GitHub-Umgebung produktion, Forced-Command-Schlüssel (WP-31) | P1 | READY |
| E-12 | CENTRIC_VERTRAUTE_PROXYS, Caddy, Branch-Schutz (WP-32b) | P1 | READY |
| E-13 | Produktions-.env migrieren, gesperrte Bilder/Tags entfernen (WP-03) | P1 | READY |
| E-14 | Rücksprung-Probe A→B→A (WP-03) | P1 | BLOCKED |
| E-15 | Code-Rotation Z1–Z7 (WP-44) | P2 | READY |
| E-16 | brist:-Schlüssel auf Staging löschen vor WP-27b | P2 | READY |
| E-17a | Pentest: Anbieter anfragen, auswählen, beauftragen, Scope | P1 | READY |
| E-17 | Externe Sicherheitsprüfung (Pentest) | P1 | BLOCKED |
| E-18 | Rechtstexte: externe Rechtsfreigabe durch die Kanzlei | P1 | BLOCKED |
| E-19 | Mitbestimmung, Betriebsvereinbarungen | P2 | READY |
| E-20 | Lasttest-Nachlauf S2/S5 (Linux, nach WP-47) | P2 | BLOCKED |
| E-21 | Fachliche Entscheidungen aus STATUS.md (warnen/sperren, Mindestbesetzung, Alarmweg, Vier-Augen, Feeds, WP-24-S…) | P2 | READY |
| E-22 | WP-19 Fachnachweise FN-01 bis FN-34 | P2 | READY |
| E-23 | Produktions-Deployment mit Freigabe-Checkliste und Rücksprung | P2 | BLOCKED |
| E-24 | Pilot nach Endabnahme (2 Wochen ohne P0/P1) | P2 | BLOCKED |
| E-24i | Intelligence-Piloten | P2 | BLOCKED |
| E-25 | Intelligence: Anbieter, AVV, Zero-Data-Retention | P2 | BLOCKED |
| E-26 | Intelligence: DSFA (F7B) | P2 | BLOCKED |
| E-27 | Intelligence: externe KI-VO-Einordnung, Art. 22 DSGVO | P2 | BLOCKED |
| E-28 | Intelligence: Anwaltsprüfung Muster-BV | P2 | BLOCKED |
| E-29 | Monatsabschluss-Korrekturrevisionen (WP-16c): externe Prüfung | P0 | BLOCKED |
| E-30 | Arbeits- und datenschutzrechtliche Gesamtprüfung | P1 | READY |
| E-31 | Pilotvereinbarung und Testdatenschutz | P1 | READY |
| E-32 | Betriebsdienstleister: Auswahl und AV-Verträge | P1 | READY |
| WP-PILOT | Pilotbetriebe A (Pflege) und B (Sicherheitsdienst) | P2 | IN_PROGRESS |
| SI-P6b | Kundenzustimmung und Notfall-Wiederherstellung für Leitungszugänge | P1 | BLOCKED |
| WP-42R1 | Release-Gate R1: interner Testbetrieb auf isolierter Staging-Umgebung | P1 | BLOCKED |
| WP-42R2 | Release-Gate R2: begrenzter Pilot mit echten Nutzern | P1 | BLOCKED |
| IMP-6 | Schichtmodelle und Schichtzyklen: mehrere Modelle, Zykluslängen | P2 | IN_PROGRESS |
| IMP-7 | Historische Dienstpläne: Musteranalyse und Import mit Vorschau | P2 | BLOCKED |
| IMP-8 | Synthetische Testdateien und Testmatrix (20 Fälle) | P2 | IN_PROGRESS |
| OPT-2 | SI-P4 Option 2: nachträglicher Ersteinrichtungsweg für Konto-Betriebe | P1 | BLOCKED |
| OPT-4 | SI-P4 Option 4: zweiter Faktor (TOTP) für Benutzerkonten | P1 | BLOCKED |
| WR-4 | Kontowiederherstellung: Betreiber-Abgrenzung, Offline-Werkzeug | P1 | BLOCKED |
| WR-5 | Kontowiederherstellung: Regressions- und Missbrauchstests | P1 | BLOCKED |
| WR-7 | Kontowiederherstellung: unabhängiges Sicherheitsreview | P1 | BLOCKED |
| WR-8 | Kontowiederherstellung: Nachweis | P2 | BLOCKED |
| WR-9 | Kontowiederherstellung für E-Mail/Passwort-Konten | P1 | BLOCKED |
| WR-BETREIBER | Betreiber-Wiederherstellung für alleiniges Betreiberkonto | P1 | BLOCKED |
| WP-48-GB | Lesen des Plans schreibt: Dialog „Gleichzeitig bearbeitet“ beim Öffnen | P2 | IN_PROGRESS |
| WP-ST1 | Automatisiertes Staging-Gate auf GitHub-Runner und Staging-VM | P1 | BLOCKED |
| ABN-A2 | Einladungsbremse sperrt die Leitung nicht mehr aus | P1 | BLOCKED |
| ABN-A2-Folge | Rest aus PR #277 (Rateschutz je Person, Kontingente …) | P2 | BLOCKED |
| ABN-A3 | Leitungscode ohne Person zeigt nicht den Vorführ-Rollenwähler | P2 | BLOCKED |
| ABN-S2 | Flut aus ca. 45 Herkünften sperrt Betreiber-Neuanmeldung und Einladungseinlösung | P1 | BLOCKED |
| ABN-S2-b | Eigene Bremsart für das Einlösen von Einladungen | P1 | BLOCKED |
| ABN-S2-de | Auflagen für Pilot Form I (Alarm, Betriebsregel) | P1 | READY |
| ABN-S2-H | Produktions-Betreiberhandlungen H1–H4 (Caddy, X-Forwarded-For) | P2 | READY |
| ABN-C1 | Produktionsstart ohne CENTRIC_PFEFFER wird nicht verweigert | P3 | BLOCKED |
| RB-P217 | Ampel/Befundliste bei fehlendem Besetzungsbedarf | P1 | BLOCKED |
| WP-ZEIT | Betriebstag und Zeitzone, Zuschläge in Umstellungsnächten | P2 | IN_PROGRESS |
| BE-3 | Sicherung der Widerrufbücher | P2 | BLOCKED |
| MODINERT-L3 | Modul-inert L-3: lesender Erkennungslauf auf einer Sicherungskopie | P2 | READY |
| V4-1 | V4: Inventar und Screenshot-Baseline | P2 | IN_PROGRESS |
| V4-3 | V4: V4Feld/V4Dialog/V4Hinweis, wo Zugänglichkeit fehlt | P2 | BLOCKED |
| V4-3a | V4: Altstil der Querschnittsklassen auf Tokens | P2 | REVIEW |
| V4-3b | V4: Form-Literale der Ansichten auf Tokens | P2 | IN_PROGRESS |
| V4-3c | V4: Dateien ohne V4-Form auf Bausteine (Branchenmodule, KI, Einstieg) | P2 | BLOCKED |
| V4-3d | V4: Inline-Layoutstile und Rest-Formwerte | P3 | BLOCKED |
| V4-4 | V4: Visuelle QA hell/dunkel in der CI | P2 | IN_PROGRESS |
| V4-4c | V4: Bildvergleich in der CI | P2 | BLOCKED |
| V4-4d | V4: Rechneransicht der Beschäftigten, 1024 px für die Leitung | P2 | BLOCKED |
| V4-5 | V4: Website auf V4 | P2 | BLOCKED |
| V4-6 | V4: Weg nach main und Freigabe | P2 | BLOCKED |
| WEBSITE-W3b | Nacharbeit Review #519: CI-Verdrahtung website-caddy.sh | P1 | READY |
| WEBSITE-W4 | Preiskennzeichnung F1: Branchenpakete in Vorbereitung ohne Preis | P1 | BLOCKED |
| WEBSITE-W5 | V4-Umstellung der Website | P2 | BLOCKED |
| WEBSITE-W6 | Rechtsabgleich der Website | P2 | BLOCKED |
| WEBSITE-W7 | Preisprüfsatz EUR je Modul und Hinweis auf den Paketkarten | P2 | BLOCKED |
| WEBSITE-W8 | Betreiberfragen W8-6 (Tarife und Selbststart live?) und W8-7 (AGB) | P2 | BLOCKED |
| WEBSITE-W8-1 | Kundenzitate „Aus dem Betrieb“ ohne Kennzeichnung | P1 | BLOCKED |
| DEP-1 | Abhängigkeit: web-push 4 Migration | P2 | REVIEW |
| DEP-2 | Abhängigkeit: Vitest 5 Migration | P3 | REVIEW |
| DEP-3 | Abhängigkeit: React 19 Migration | P3 | BLOCKED |
| DEP-4 | Abhängigkeit: ESLint 10 Migration | P3 | BLOCKED |
| REL-0c | Handy-SSH-Zugang (geparkt) | P2 | BLOCKED |
| REL-2 | Release-Automatisierung Stufe 2: Workflow-Härtung | P1 | BLOCKED |
| REL-3 | Release-Automatisierung Stufe 3: erstes Release-Bild aus main | P1 | BLOCKED |
| REL-4 | Release-Automatisierung Stufe 4: Live-Abnahme und Überwachung | P1 | BLOCKED |
| RST-1 | Release-Strang-Kadenz und Routine | P2 | REVIEW |
| RST-2 | Kandidaten-Werkzeug `werkzeug/release-kandidat.mjs` | P2 | REVIEW |
| RST-3 | REVIEW-NACHWEIS je Merge automatisch und G2-Sammelbelegliste | P1 | READY |
| RST-4 | Release-Notes-Generator | P3 | BLOCKED |
| RST-5 | Staging-Gate: Migrationsprobe mit synthetischem 274bfa0-Bestand | P1 | REVIEW |
| RST-6 | Digest-Promotion Staging zu Produktion und Gate-Job | P2 | BLOCKED |
| RST-8 | Hotfix-Regel (nur Vorlage) | P3 | BLOCKED |
| RST-9 | Release-Stand-Bericht `werkzeug/release-stand.mjs` | P3 | READY |
| FREIGABE-S2 | Lesendes Prüfwerkzeug freigabemodell-pruefen | P2 | READY |
| GATE-EW3 | Staging-Gate-Patch (Workflow-Änderung als Patch-Datei) | P1 | BLOCKED |
| GATE-EW6 | Folge-PR nach Übernahme von GATE-EW3 | P2 | BLOCKED |
| GATE-DEPLOY-DIGEST | Digest-Bindung in deploy.sh | P2 | BLOCKED |
| GATE-RUECKHALT-AU6 | Rückhalt-Lücke AU-6 | P2 | BLOCKED |
| GATE-VPS-SIGNATUR | Signierte VPS-Ausgabe | P2 | BLOCKED |
| SSOT-UK1 | SSOT: Feld Umfangsklasse im Schema (nur Vorschlag) | P2 | BLOCKED |
| SSOT-UK2 | SSOT: Messung der Umfangsklassen | P2 | BLOCKED |
| RC-WECHSEL | Neuer Release-Kandidat nach Option B | P1 | BLOCKED |
| K4-P1 | K4 P-1: Schwärzungs-Wrapper `werkzeug/k4-bericht.mjs` | P1 | BLOCKED |
| K4-P2 | K4 P-2: Heuristik-Zähler Z-2 | P2 | REVIEW |
| K4-P5 | K4 P-5: Ablaufskript K0–K11 | P2 | BLOCKED |
| K4-P6 | K4 P-6: Berichtsvorlage migration.bericht | P2 | BLOCKED |
| K4-P8 | K4 P-8: Vorschlag Gate-Felder (A.8) | P2 | BLOCKED |

Hinweis: Die Datei enthält neben Produktanforderungen auch Betriebs-, Release- und Prozesspakete (E-*, REL-*, RST-*, GATE-*, K4-*, SSOT-*). Sie sind vollständig aufgeführt, damit die Liste mit der Datei übereinstimmt.

## 12. Offene PRs mit Funktionscode, die auf `b4c347a3` nicht enthalten sind

Abgefragt mit `gh api 'repos/rinats-png/dienstplaner/pulls?state=open&per_page=100'` (44 offene PRs) und `git for-each-ref --no-merged=b4c347a3 refs/pr`. Ohne Release-, Prozess-, Doku-, CI- und Dependabot-PRs.

| PR | Titel (gekürzt) | Ziel | Code (gegen Merge-Basis) | Bezug |
|---|---|---|---|---|
| #727 | CP-717-C2: Modulstatus trennt technische Freigabe und fachliche Abnahme | `acc45/modul-haken-g3-anpassung` | `server/lib/branchenmodule.mjs`, `paketstand.mjs`, `src/module/kern.jsx` | Module M1–M12, Pakete K1–K4 |
| #699 | G3-Sollwerte je Branchenmodul (Status als gebundene Konstante) | `integration/release-v4` | `server/lib/branchenmodule.mjs` | Module; teils Gate-Bezug |
| #175 | OPT-1-F: Anmeldeweg für Leitungskonten nach der Ersteinrichtung (Entwurf) | `integration/release-v4` | `anmeldung.mjs`, `daten.mjs`, `betreiber-zweifaktor.mjs`, `betriebsauswahl.mjs`, `provisionierung.mjs`, `zugangscode-ersteinrichtung.mjs` | Z3, Z8 |
| #177 | WP-I4 Interne Vorgaben Verwaltung (Entwurf, BR-Sicht offen) | `integration/release-v4` | `server/lib/vorgaben.mjs`, `rechte.mjs`, `sicht.mjs`, `src/ansichten/vorgaben.jsx`, `App.jsx`, `stammdaten.js`, `stufen.js` | R10 (alt; `vorgaben.jsx` existiert inzwischen auf dem Commit) |
| #139 | WP-I12c: planKennzahlen liefert keine Fehlwerte mehr | `integration/release-v4` | `server/lib/engine/kennzahlen.mjs`, `rechenkern.mjs` | R12 |
| #96 | Aufbewahrung: Bestätigungsprotokoll im Datenschutzlauf (Entwurf) | `integration/centric-complete` (veraltetes Ziel) | `server/lib/aufbewahrung.mjs`, `rechte.mjs` | B1 |

Offen, aber bereits im Commit enthalten (Vorfahren von `b4c347a3`): #6, #15, #17, #18, #91, #92, #694, #701, #718, #722, #723, #729, #731. Diese PRs könnten geschlossen werden; das ist eine Betreiberentscheidung.

## 13. Wichtigste Lücken

1. **Produktion hat keine Schalter, keinen Mailweg, kein VAPID:** 44 Funktionen wirken dort nicht, u. a. Demo, Selbststart, Registrierung, Import, Teilspeicherung, segmentweiser Abschluss, Schichtmodelle je Person, Hilfe-Suche, Kontowiederherstellung, Mail, Push, externer Alarm.
2. **Branchenmodule und Pakete:** In `053e668` stehen alle zwölf Module auf „geplant“. Auf dem Commit sind sie nur technisch freigegeben („vorlaeufig“), fachlich nicht abgenommen. `PAKET_FREIGABEN` ist leer, kein Paket ist im Zustand 5, zubuchen geht nur per Pilot. Davon hängt auch die Schichtübergabe ab. WP-19.2…19.12 sind BLOCKED, FN-01…FN-34 offen.
3. **Planer und Intelligence:** Der Planer ist im Code aktiv, in `053e668` fehlt aber die Bedienung des Hauptschalters. Die Karte auf dem Commit zeigt die Schalter F1–F18, für die es keinen Serververbraucher gibt. Die Sprachmodell-Funktionen sind nicht verdrahtet: kein Gateway, kein Anbieter, keine eingehängte Ansicht.
4. **Konto-Anmeldung und Registrierung haben keine Oberfläche:** Es gibt nur die Serverwege. Die Kontowiederherstellung ist ohne WR-4…WR-9 nicht fertig, eine Betreiber-Wiederherstellung fehlt.
5. **Betreiber-2FA-Ersteinrichtung:** Die Korrektur liegt im Code, ist aber nicht ausgeliefert. Laut Übergabe §5 tritt der Live-Fehler weiter auf.
6. **Lohnexport ist nur vorläufig:** WP16C-Q10 und LOHN-A-6 sind offen, WP-16c steht auf REVIEW (E-29 extern). Ein amtliches DATEV-Format gibt es nicht.
7. **Neues Design:** Die Referenzdateien liegen nicht im Repo. Weder App noch Website sind umgestellt.
8. **Rechtstexte und Mitbestimmung:** WP-36, E-18, E-19 und E-30 sind offen. Ohne sie bleiben `CENTRIC_KI_BR_PAUSE` und `CENTRIC_DATENSCHUTZLAUF=an` aus.
9. **Mobil/PWA auf Geräten ungeprüft:** WP-21, E-2, E-3, E-5 und E-6 sind BLOCKED.
10. **Nichts ist live geprüft:** Jede Zeile steht auf „ungeprüft“. Ein vollständiger Testlauf auf dem Commit steht laut Übergabe §1 aus.
