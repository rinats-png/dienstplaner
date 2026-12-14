# Zuordnung der Funktionen zu den Tarifen (Stand 03.12.2026, vom Koordinator angenommen)

Vorschlag von W8 für W12. Der Koordinator hat ihn am 03.12. angenommen (P-2: Die Zuordnung trifft der Koordinator) und die offenen Auslegungen entschieden (Abschnitt „Entscheidungen“).
Quellen: `docs/acc45/ENTSCHEIDUNG-PREISE-INTELLIGENCE-2026-12-03.md` (P-2, P-3, P-4, P-6, I-2) und der Wortlaut des Betreibers zum Leistungsumfang je Tarif. W12 hat ihn vom Koordinator übermittelt. Die Funktionsliste ist `docs/kennzahlen/funktionen.json` (127 Einträge).
Maschinenlesbar: `docs/acc45/TARIFZUORDNUNG-VORSCHLAG.json` mit den Tarif-ids der Preisquelle (`basis`, `pro` = Business, `enterprise`) sowie `alle`, `paket:<id>`, `intelligence` und `ohne`.

## Regeln

1. **Mindesttarif.** Eine Funktion gilt im genannten Tarif und in allen höheren Tarifen. `alle` heißt: in jedem Tarif, nach P-3 nie abwählbar.
2. **P-3 geht vor.** Sicherheit und Datenschutz stehen in jedem Tarif: Mandantentrennung, Rechte, 2FA, Datenschutz, AVV, Sicherung, gesetzliche Grundprüfungen sowie sichere Übertragung und Anmeldung.
3. **Wortlaut P-2.** Jede Zuordnung nennt die Zeile des Wortlauts, auf die sie sich stützt. „Erweitert“ im Wortlaut für Business oder Enterprise heißt: Die Grundfunktion liegt eine Stufe tiefer.
4. **Pakete und Intelligence sind keine Tarifstufe.** Für die Branchenmodule gilt P-4: Sie sind zubuchbar, in Enterprise ist ein Paket inklusive. Intelligence ist nach I-2 zu jedem Grundtarif zubuchbar.
5. **`ohne`.** Website, Betreiberkonsole, Betrieb, Demo und Testbetrieb sind keine Leistung eines Tarifs.
6. **Werbefähig** heißt: `entwickelt` = ja, `live` = ja und kein Blocker in funktionen.json. Ist eine Funktion nicht werbefähig, darf der Tarif sie nicht bewerben („Keine noch nicht vorhandenen Leistungen als bereits verfügbar bewerben“). Die Zuordnung gilt trotzdem.

## Wichtige Befunde

- **Heute ist keine Funktion technisch nach Tarif gesperrt.** Tarifabhängig sind nur die Kontingente (Planer, Standorte, Pakete), die Paketfreigaben (`kann()` bzw. `paketNutzbar`) und die Grenze für aktive Vorgaben (E-21: Basis 5, Business 25, Enterprise 50 seit F8 am 05.12.2026, `server/lib/vorgaben.mjs`). Eine Zuordnung nach Basis/Business/Enterprise ist deshalb zunächst eine Aussage über Angebot und Werbung. Soll sie technisch wirken, braucht es eine serverseitige Merkmalsprüfung je Tarif. Das ist ein eigenes Paket mit Rechtefolgen und braucht eine eigene Entscheidung. Dabei gilt: „Keine bestehenden Funktionen unnötig entfernen.“ Bestehende Betriebe sollten Funktionen nicht stillschweigend verlieren.
- **Alte Leistungstexte in `src/stufen.js` widersprechen dem Vorschlag:**
  - Business führt „Arbeitszeitprüfung“. Nach P-3 und Basis-Wortlaut gehört die Grundprüfung (R1) in jeden Tarif.
  - Enterprise führt „Auftragsverarbeitung nach Artikel 28“. Den AVV gibt es nach P-3 in jedem Tarif.
  - Enterprise führt „Zwei Branchenpakete“ und `paketeFrei: 2`. Nach P-2 und P-4 ist es ein Paket.
  - Die Grundpreise 89 und 279 stehen dort noch. Nach P-2 gelten 69 und 299; das löst W12 in der Preisquelle.
- **Ohne eigene Funktion in der Liste:** Standard-Support, priorisierter Support, persönliches Onboarding (Enterprise) und individuelle Zusatzleistungen. Das sind Dienstleistungen, keine Funktionen.

## Entscheidungen (Koordinator 03.12.)

- **R2 (PpUGV, PPP-RL) und R3 (Lenkzeiten): alle.** Das sind gesetzliche Schutzprüfungen nach P-3; sie stehen hinter keiner Tarifschranke. Wo eine Prüfung branchenspezifisch ist, läuft sie über das Paket, in dem sie liegt.
- **P5 (Schichtmodelle je Person): Basis**, nach dem Wortlaut „Rotations- und Schichtmodelle“.
- **T6 (Betriebsmittel): Business** (Basis nein, Business ja, Enterprise ja). **R7 und R8 (Zeiterfassung, Stempelkorrekturen): Basis, also in allen Tarifen.** Der Betreiber hat das am 11.12.2026 entschieden (Beschluss Nr. 55, Preisversion 2026-12-11); es ist eine Tarifentscheidung und keine Aktivierung noch ungeprüfter Funktionen, die technischen, fachlichen und datenschutzrechtlichen Abnahmen bleiben bestehen. Für Verträge unter den Preisversionen 2026-11-24 und 2026-12-03 gilt weiter die Auslegung vom 03.12. (alle drei ab Business). Die Zuordnung steht versioniert in `server/lib/preise.mjs` (`funktionen`, `tarifHatFunktion`); eine technische Sperre nach Tarif gibt es weiterhin nicht.
- **Keine technische Tarifsperre.** Die Zuordnung wirkt vorerst nur auf Angebot und Werbung. Eine technische Sperre baut niemand ohne eigene Entscheidung.
- **Widerspruch in `src/stufen.js`.** Die Korrektur ist Pflichtteil der Preisquelle (W12): Arbeitszeitprüfung ab Basis, AVV in allen Tarifen, Enterprise mit 1 Paket.

## Zählung

Basis: 41, alle (P-3): 26, ohne Tarif: 22, Business: 18, Pakete: 16, Enterprise: 2, Intelligence (Zusatz): 2; werbefähig heute 61 von 127.

## Tabelle

| Nr. | Funktion | Mindesttarif | Begründung | Werbefähig heute |
|---|---|---|---|---|
| W1 | Inhaltsseiten (Start, Funktionen, Branchen, Sicherheit, Über uns, Wissen, Rotation, FAQ, 404) | ohne Tarif | Website, kein Leistungsmerkmal eines Tarifs | ja |
| W2 | Preise und Preisrechner | ohne Tarif | Website (Preisrechner aus der Preisquelle, P-7) | nein (entwickelt teilweise; Blocker: Preise und Buchungsbedingungen weiter offen (Betreiber); Paketbeschrei…) |
| W3 | Kontakt, Vorführung/Test anfragen | ohne Tarif | Website, Vertriebsweg | nein (entwickelt teilweise; Blocker: entschieden E-10 (Betreiber 03.12.2026): Serverformular im Image, dunk…) |
| W4 | Rechtsseiten (Impressum, Datenschutz, AGB, Barrierefreiheit) | ohne Tarif | Website, Rechtstexte | nein (entwickelt teilweise; Blocker: Rechtsfreigabe fehlt (WP-36, E-18)) |
| W5 | Website im neuen Design (Referenz) | ohne Tarif | Website, Design | ja |
| Z1 | Anmeldung per Zugangscode | alle (P-3) | P-3: sichere Anmeldung | ja |
| Z2 | Abmelden, Sitzungsende | alle (P-3) | P-3: sichere Anmeldung (Sitzungsende) | ja |
| Z3 | Konto-Anmeldung mit E-Mail und Passwort (Oberfläche und Server) | alle (P-3) | P-3: sichere Anmeldung | nein (live teilweise; Blocker: entschieden E-16 (Betreiber 03.12.2026): Registrierung nach 2FA-Pflich…) |
| Z4 | Öffentliche Registrierung | ohne Tarif | Vertriebsweg vor dem Vertrag (P-6), kein Tarifmerkmal | nein (live nein; Blocker: entschieden E-16 (Betreiber 03.12.2026): CENTRIC_PUBLIC_REGISTRATION e…) |
| Z5 | Selbststart (Testbetrieb anlegen) | ohne Tarif | Testbetrieb 30 Tage (P-6), kein Tarifmerkmal | ja |
| Z6 | Öffentlicher Demozugang | ohne Tarif | Demo ohne Registrierung (P-6), kein Tarifmerkmal | ja |
| Z7 | Einladungen (einladen, Liste, Widerruf, Einlösen) | alle (P-3) | P-3: Rechte und sichere Anmeldung; ohne Einladung kein Zugang für Beschäftigte | nein (Blocker: ABN-S2-b) |
| Z8 | Zweiter Faktor für Leitung/Planung (TOTP, Wiederherstellungscodes) | alle (P-3) | P-3: 2FA | nein (live teilweise; Blocker: entschieden E-16 (Betreiber 03.12.2026): 2FA-Pflicht für Betreiber/Ver…) |
| Z9 | Betreiber-Anmeldung mit 2FA und Ersteinrichtung | ohne Tarif | Betreiberfunktion | nein (live teilweise; Blocker: entschieden E-8 (Betreiber 03.12.2026): Zugangserneuerung läuft (Koord…) |
| Z10 | Kontowiederherstellung Zugangscode (Vier-Augen) | alle (P-3) | P-3: sichere Anmeldung (Wiederherstellung mit Vier-Augen) | nein (entwickelt teilweise; live nein; Blocker: Grenzwerte der Kontowiederherstellung weiter offen (Betreiber, Vorlage…) |
| Z11 | Betreiber-Wiederherstellung | ohne Tarif | Betreiberfunktion | nein (entwickelt teilweise; live nein; Blocker: entschieden E-8 (Betreiber 03.12.2026): ein personengebundener Zugang,…) |
| Z12 | Einrichtung Verwalterschlüssel, Übersicht, Bindung | ohne Tarif | Betreiberfunktion (Einrichtung des Servers) | ja |
| Z13 | Umgebungsbericht mit „betriebsbereit“ | ohne Tarif | Betreiberfunktion | ja |
| Z14 | Zugangscodes erzeugen, Übersicht, sperren | alle (P-3) | P-3: Rechte und sichere Anmeldung (Zugangscodes sperren) | nein (Blocker: WP-44/E-15 Code-Rotation) |
| Z15 | Betreiberkonsole: Mandanten, Neuer Mandant, Selbststarts, Demozugänge, Adressänderungen | ohne Tarif | Betreiberkonsole | ja |
| Z16 | Betreiber: Rechnungen, Tarife, Rechner | ohne Tarif | Betreiberkonsole (Abrechnung) | ja |
| Z17 | Betreiber: Pakete zubuchen | ohne Tarif | Betreiberkonsole (Buchung der Pakete) | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Freischaltung für autorisierte…) |
| Z18 | Datenraum löschen | alle (P-3) | P-3: Datenschutz (Löschung des Datenraums) | ja |
| Z19 | Bestätigung der Mailadresse | alle (P-3) | P-3: sichere Anmeldung | nein (live nein; Blocker: entschieden E-16 (Betreiber 03.12.2026): CENTRIC_MAILBESTAETIGUNG mit …) |
| Z20 | Passwort zurücksetzen für Konten (Anfrage, Mail-Link, Einlösen) | alle (P-3) | P-3: sichere Anmeldung | nein (live nein; Blocker: entschieden E-16 (Betreiber 03.12.2026): keine Konten, bis die Registr…) |
| Z21 | Konto ohne Betrieb: Testbetrieb anlegen | ohne Tarif | Testbetrieb (P-6) | nein (live nein; Blocker: entschieden E-16 (Betreiber 03.12.2026): keine Konten, bis die Registr…) |
| Z22 | Zweiter Faktor am Konto in der Oberfläche, neue Wiederherstellungscodes | alle (P-3) | P-3: 2FA | nein (entwickelt teilweise; live nein; Blocker: entschieden E-16 (Betreiber 03.12.2026): 2FA optional für übrige Rolle…) |
| P1 | Monatsplan | Basis | P-2 Basis: Dienst- und Schichtplanung | ja |
| P2 | Jahresansicht | Basis | P-2 Basis: Dienst- und Schichtplanung | ja |
| P3 | Personaleinsatz | Basis | P-2 Basis: Dienst- und Schichtplanung | ja |
| P4 | Schichtfolge (Schichtmodell des Betriebs) | Basis | P-2 Basis: Rotations- und Schichtmodelle | ja |
| P5 | Schichtmodelle je Person (Pflege) | Basis | P-2 Basis: Rotations- und Schichtmodelle (je Person) (entschieden, Koordinator 03.12.) | ja |
| P6 | Planwirkung der Schichtmodelle je Person | Business | P-2 Business: erweiterte Arbeitszeitmodelle (Planwirkung individueller Modelle) | nein (entwickelt teilweise; live nein; Blocker: entschieden E-9 (Betreiber 03.12.2026): Stichtag frühestens 01.01.2027…) |
| P8 | Bereitschaft (Ansicht) | Basis | P-2 Basis: Dienst- und Schichtplanung (Ansicht); Anrechnung ist M6 im Paket | ja |
| P9 | Selbstplanung | Business | P-2 Business: erweiterte Planungs- und Prüfengine (Selbstplanung mit Runden) | ja |
| P10 | Sondereinsätze | Business | P-2 Business: erweiterte Planungs- und Prüfengine | ja |
| P11 | Offene Schichten | Basis | P-2 Basis: Anträge, Wünsche und Schichttausch | ja |
| P12 | Tauschbörse | Basis | P-2 Basis: Anträge, Wünsche und Schichttausch | ja |
| P13 | Wunschdienste | Basis | P-2 Basis: Anträge, Wünsche und Schichttausch | ja |
| P14 | Anträge, Urlaubsrunde, Kapazitätsvorschau | Basis | P-2 Basis: Anträge, Urlaubs- und Abwesenheitsverwaltung | ja |
| P15 | Abwesenheiten, Krankmeldung mit Lücke und Ersatzvorschlag | Basis | P-2 Basis: Urlaubs- und Abwesenheitsverwaltung | nein (Blocker: Mailbenachrichtigung live nicht geprüft (Mailweg seit 0ed91cc live)) |
| P16 | Notrufe | Basis | P-2 Basis: Dienst- und Schichtplanung (kurzfristige Besetzung) | ja |
| P17 | Meine Schichten | Basis | P-2 Basis: mobile Mitarbeiteroberfläche | ja |
| P18 | Planfreigabe, Entwürfe nicht an Beschäftigte | Basis | P-2 Basis: Dienst- und Schichtplanung; Entwürfe nicht an Beschäftigte ist zugleich Datenschutz | nein (entwickelt teilweise; Blocker: WP-23 IN_PROGRESS) |
| P19 | Dienstarten | Basis | P-2 Basis: Dienst- und Schichtplanung | ja |
| P20 | Kalender-Feed (ICS) | Basis | P-2 Basis: Kalenderintegration | nein (Blocker: WP-24b (Altfeeds)) |
| P21 | Ausgleich planen | Business | P-2 Business: erweiterte Arbeitszeitmodelle (Ausgleich) | ja |
| T1 | Personal, Personalakte, Einwilligungen | Basis | P-2 Basis: Personalverwaltung; Einwilligungen zugleich P-3 | ja |
| T2 | Qualifikationen (Matrix) | Basis | P-2 Basis: Grundfunktion Qualifikationen (Qualifikationsprüfung ist lokale Fachlogik, Teil D); erweitert siehe T3–T5 | ja |
| T3 | Nachweise und Nachweispflege | Business | P-2 Business: erweiterte Qualifikations- und Kompetenzverwaltung (Nachweise mit Ablauf) | ja |
| T4 | Kompetenzen | Business | P-2 Business: erweiterte Qualifikations- und Kompetenzverwaltung | ja |
| T5 | Einarbeitung | Business | P-2 Business: erweiterte Qualifikations- und Kompetenzverwaltung | ja |
| T6 | Betriebsmittel | Business | Betreiberbeschluss 11.12.2026 Nr. 55: Basis nein, Business ja, Enterprise ja | ja |
| T7 | Verteilung der Belastung je Person | Business | P-2 Business: Belastungs- und Belastbarkeitsanalysen | ja |
| T8 | Betrieb: Einheiten, Standorte, Einsatzorte, Jugendschutz, Geo-Schalter | Basis | P-2 Basis: Personalverwaltung/Betrieb; Jugendschutz zugleich gesetzliche Grundprüfung (P-3); Zahl der Standorte über das Kontingent | ja |
| T10 | Personalimport aus Datei | Basis | P-2 Basis: Datenimport | ja |
| T11 | Schichtzyklus-Import | Basis | P-2 Basis: Datenimport | nein (live teilweise; Blocker: entschieden E-9 (Betreiber 03.12.2026): Planwirkung erst mit CENTRIC_S…) |
| M1 | Posten (Sicherheit) | Paket Sicherheit | P-4, Modul des Pakets Sicherheit | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M2 | Wachbuch | Paket Sicherheit | P-4, Modul des Pakets Sicherheit | nein (live teilweise; Blocker: Mitbestimmung weiter offen (Betreiber); Freischaltung entschieden E-6 …) |
| M3 | Objektbericht | Paket Sicherheit | P-4, Modul des Pakets Sicherheit | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M4 | Bereichs- und Wachabteilungsplanung | Paket Pflege | P-4, Modul des Pakets Pflege (in Klinik enthalten) | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M5 | Pflegequalifikationen | Paket Pflege | P-4, Modul des Pakets Pflege (in Klinik enthalten) | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M6 | Bereitschaftsdienst und Rufbereitschaft mit Anrechnung | Paket Klinik | P-4, Modul des Pakets Klinik | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M7 | Geteilte Dienste | Paket Klinik | P-4, Modul des Pakets Klinik | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M8 | Funktionsdienste | Paket Klinik | P-4, Modul des Pakets Klinik | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M9 | Rotationen | Paket Klinik | P-4, Modul des Pakets Klinik | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M10 | Anlagenbindung | Paket Industrie | P-4, Modul des Pakets Industrie | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M11 | Maschinenqualifikationen | Paket Industrie | P-4, Modul des Pakets Industrie | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| M12 | Kontischichtmodelle mit Stufenversatz | Paket Industrie | P-4, Modul des Pakets Industrie | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Modul für Testbetriebe freisch…) |
| K1 | Paket Sicherheit | Paket Sicherheit | P-4; in Enterprise ein Paket inklusive | nein (entwickelt teilweise; live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Paket technisch vollständig, F…) |
| K2 | Paket Pflege | Paket Pflege | P-4; in Enterprise ein Paket inklusive | nein (entwickelt teilweise; live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): wie K1) |
| K3 | Paket Klinik | Paket Klinik | P-4, enthält Pflege; in Enterprise ein Paket inklusive | nein (entwickelt teilweise; live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): wie K1) |
| K4 | Paket Industrie | Paket Industrie | P-4; in Enterprise ein Paket inklusive | nein (entwickelt teilweise; live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): wie K1) |
| R1 | Prüfung (ArbZG, Schutzvorschriften, Ruhezeit) | alle (P-3) | P-3: gesetzliche Grundprüfungen; zugleich Basis „Arbeitszeit- und Ruhezeitgrundprüfung“ | nein (Blocker: RB-P217) |
| R2 | Untergrenzen (PpUGV, PPP-RL, Therapieminuten) | alle (P-3) | P-3: gesetzliche Schutzprüfung, hinter keiner Tarifschranke (entschieden, Koordinator 03.12.) | ja |
| R3 | Lenkzeiten | alle (P-3) | P-3: gesetzliche Schutzprüfung, hinter keiner Tarifschranke (entschieden, Koordinator 03.12.) | ja |
| R4 | Belastung, Belastbarkeit | Business | P-2 Business: Belastungs- und Belastbarkeitsanalysen | ja |
| R5 | Besetzung: Lagebild, Zeitachse, Start/Prioritäten, Planstand | Basis | P-2 Basis: Dienst- und Schichtplanung (Besetzung sehen); standortübergreifendes Lagebild über das Kontingent | ja |
| R6 | Auswertung für den Betriebsrat | Business | P-2 Business: erweiterte Auswertungen; der Zugang des Betriebsrats bleibt in jeder Stufe frei | nein (Blocker: E-30 Rechtsprüfung) |
| R7 | Zeiterfassung: Stempeln, Puffer, Offline, Standortprüfung | Basis | Betreiberbeschluss 11.12.2026 Nr. 55: in allen Tarifen (Tarifentscheidung, keine Aktivierung) | nein (Blocker: externe Abnahmen E-4 (Geo/GPS am Einsatzort) und E-6 (Offline- und Wie…) |
| R8 | Stempelkorrektur, Korrekturanträge, Zeit bestätigen | Basis | Betreiberbeschluss 11.12.2026 Nr. 55: in allen Tarifen (Tarifentscheidung, keine Aktivierung) | nein (Blocker: WP-14c, WP-07b REVIEW) |
| R9 | Selbstauskunft mit Freigabe | alle (P-3) | P-3: Datenschutz (Selbstauskunft) | nein (Blocker: WP-15 REVIEW) |
| R10 | Regelwerk, interne Vorgaben, Tarifwerk | Basis | P-2 Basis: regelbasierte Kernfunktionen; Grenze aktiver Vorgaben je Stufe bleibt E-21 (5/25/50, F8) | nein (entwickelt teilweise; Blocker: WP-I4) |
| R11 | Planungsassistent (regelbasiert) | Basis | P-2 Basis: regelbasierte Kernfunktionen (Assistent ohne Sprachmodell) | ja |
| R12 | Planer: Planvorschlag, Übernahme, Rücknahme | Business | P-2 Business: erweiterte regelbasierte Planungsassistenz | nein (Blocker: RECHENPOOL_FREIGABE vorläufig; WP-I7) |
| R13 | Planer: Verbessern | Business | P-2 Business: erweiterte regelbasierte Planungsassistenz | nein (entwickelt teilweise; Blocker: WP-I9) |
| R14 | Planer-Aggregate (Vorgabenbudgets) | Enterprise | P-2 Enterprise: erweiterte standort- und bereichsübergreifende Planung, erweiterte Administration | nein (Blocker: fachliche Abnahme offen) |
| R15 | Intelligence-Steuerung (Hauptschalter, Frage zur Vertretung, Pause, Transparenz) | Intelligence (Zusatz) | I-2: Intelligence zubuchbar zu jedem Grundtarif; die Steuerung gehört zum Zusatz | nein (entwickelt teilweise; Blocker: WP-I16; CENTRIC_KI_BR_PAUSE rechtlich nicht freigegeben) |
| R16 | Intelligence-Funktionen mit Sprachmodell (F3, F5, F6, F7A, F15, Batch) | Intelligence (Zusatz) | I-2: Intelligence zubuchbar zu jedem Grundtarif | nein (entwickelt teilweise; live nein; Blocker: kein Anbieter/Gateway (E-25…E-28), nicht eingehängt) |
| R17 | Hilfe-Suche und Hilfe-Assistent | Basis | P-2 Basis: Standard-Support (Hilfe-Suche, lokal); der Hilfe-Assistent mit Sprachmodell ist Intelligence (I-2) | nein (entwickelt teilweise; live teilweise; Blocker: „an“ ohne Antwortdienst (E-25/E-26)) |
| S1 | Speichern des Bestands (Voll-PUT mit Konfliktschutz) | alle (P-3) | technische Grundlage jedes Tarifs (Speichern mit Konfliktschutz) | nein (Blocker: WP-48-GB) |
| S2 | Teilspeicherung je Segment | alle (P-3) | technische Grundlage jedes Tarifs | nein (Blocker: Messung WP-48.9) |
| S3 | Löschlauf der Leitung als eigener Weg | alle (P-3) | P-3: Datenschutz (Löschlauf) | ja |
| S4 | Monatsabschluss und Wiederöffnen | Business | P-2 Business: lohnvorbereitende Exporte (Monatsabschluss ist deren Voraussetzung) | nein (Blocker: WP-16 REVIEW) |
| S5 | Abschluss segmentweise / ohne Sperre | Business | P-2 Business: lohnvorbereitende Exporte | nein (Blocker: Messung WP-48.9) |
| S6 | Lohnexport | Business | P-2 Business: lohnvorbereitende Exporte | nein (entwickelt teilweise; Blocker: WP16C-Q10, LOHN-A-6; kein amtliches DATEV-Format) |
| S7 | Korrekturrevisionen nach bestätigtem Lohnexport | Business | P-2 Business: lohnvorbereitende Exporte | nein (entwickelt teilweise; Blocker: E-29 externe Prüfung) |
| S8 | Abrechnungsdaten (Zuschläge, Stunden, CSV) | Business | P-2 Business: lohnvorbereitende Exporte | ja |
| S10 | Exporte (Plan, Auswertungen, Zuschlags-CSV) | Basis | P-2 Basis: Standardexport (Plan, Personalstamm); die Zuschlags-CSV gehört zu S8 (Business) | ja |
| S11 | Leistungsnachweis für Auftraggeber | Enterprise | P-2 Enterprise: erweiterte Leistungsnachweise | ja |
| D1 | Dienstbuch | Basis | P-2 Basis: Dienst- und Schichtplanung (Dokumentation des Dienstes) | ja |
| D2 | Schwarzes Brett | Basis | P-2 Basis: E-Mail- und Push-Benachrichtigungen (Kommunikation im Betrieb) | ja |
| D3 | Schichtübergabe | Basis | P-2 Basis: Dienst- und Schichtplanung (Übergabe) | nein (live teilweise; Blocker: entschieden E-6 (Betreiber 03.12.2026): Paket pflege/klinik für Testbe…) |
| D4 | Mitteilungen in der Anwendung | Basis | P-2 Basis: Benachrichtigungen | ja |
| D5 | Mailzustellung | Basis | P-2 Basis: E-Mail-Benachrichtigungen | ja |
| D6 | Web-Push | Basis | P-2 Basis: Push-Benachrichtigungen | ja |
| D7 | Hilfe (feste Texte) | Basis | P-2 Basis: Standard-Support | ja |
| D8 | Handbuch | Basis | P-2 Basis: Standard-Support | ja |
| D9 | Geführte Tour je Rolle | Basis | P-2 Basis: Standard-Support | ja |
| D10 | Einstellungen inkl. persönliche Wirkung | Basis | P-2 Basis: Grundfunktion der Oberfläche | ja |
| D11 | Mobile Ansicht (Telefonschale) | Basis | P-2 Basis: mobile Mitarbeiteroberfläche | nein (entwickelt teilweise; Blocker: WP-21; externe Abnahmen E-2/E-3/E-5 (Android, iOS, Tablet/Desktop/View…) |
| D12 | PWA, Offline-Lesestand | Basis | P-2 Basis: mobile Mitarbeiteroberfläche | nein (Blocker: externe Abnahmen E-2/E-3 (PWA und Offline auf Android/iOS), Quelle doc…) |
| D13 | Rechtliches in der Anwendung | alle (P-3) | P-3: Datenschutz, AVV, Rechtstexte | nein (entwickelt teilweise; Blocker: Platzhalter, WP-36) |
| D14 | Neues Design der Anwendung (Referenz, 47 Ansichten) | ohne Tarif | Design der Oberfläche, kein Tarifmerkmal | nein (Blocker: entschieden E-5 (Betreiber 03.12.2026): Zeitachse wie Referenz, kein U…) |
| D15 | Barrierefreiheit WCAG 2.2 AA | alle (P-3) | Barrierefreiheit gilt für alle Nutzer; nicht nach Tarif teilbar | nein (entwickelt teilweise; live teilweise; Blocker: WP-40 (offene Prüfungen und Betreiberfragen B3–B8 in docs/acc45/SCHALT…) |
| D16 | Navigation in sechs Bereichen (Pillen, Unterreiter, Telefonreiter) | ohne Tarif | Navigation, kein Tarifmerkmal | ja |
| D17 | Schnellsuche mit Sprungzielen | Basis | P-2 Basis: Grundfunktion der Oberfläche | ja |
| B1 | Datenschutz: Aufbewahrungsfristen, Löschlauf-Vorschau | alle (P-3) | P-3: Datenschutz (Aufbewahrung, Löschlauf) | nein (live teilweise; Blocker: Löschen (an) nur mit Betreiberentscheidung) |
| B2 | Auskunft nach Art. 15 | alle (P-3) | P-3: Datenschutz (Art. 15) | nein (Blocker: WP-19-B6) |
| B3 | Datenmitnahme (Vollausgabe) | alle (P-3) | P-3: Datenschutz (Datenmitnahme); zugleich Basis „Standardexport“ | ja |
| B4 | Sicherung außer Haus mit Sicherungsschlüssel | alle (P-3) | P-3: Sicherung | ja |
| B5 | Server-Sicherungen im Produkt | alle (P-3) | P-3: Sicherung | nein (Blocker: WP-28b) |
| B6 | Host-Sicherung des Servers (täglich, Wiederherstellungsprobe) | alle (P-3) | P-3: Sicherung (Server) | nein (Blocker: BE-3) |
| B7 | Gesundheitsendpunkt | ohne Tarif | Betrieb, kein Tarifmerkmal | ja |
| B8 | Überwachung mit externem Alarm | ohne Tarif | Betrieb, kein Tarifmerkmal | nein (entwickelt teilweise; live nein; Blocker: Alarm-Webhook nicht belegt (E-8)) |
| B9 | Betriebslage für den Betreiber | ohne Tarif | Betreiberfunktion | ja |
| B10 | Speicherlage/Bestandsgröße | ohne Tarif | Betreiberfunktion | ja |
