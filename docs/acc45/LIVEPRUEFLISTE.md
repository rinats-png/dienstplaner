# Liveprüfliste — live = ja, geprüft ≠ ja (W8, 2026-12-03, für die erweiterte Live-Suite von W1)

Quelle: `docs/kennzahlen/funktionen.json` (Stand 35f776b9). Das sind 81 Funktionen mit live = „ja“ und geprueft = „nein“ oder „teilweise“.
Wege nach `src/app/navigation.js` (Bereich → Reiter).

**Regeln für jeden Schritt**
- Nur im Prüfbetrieb (heute „Prüfbetrieb A“), nur mit synthetischen Personen und Daten.
- Zugänge aus dem Prüfbetrieb. Keine Zugangsdaten in Logs oder Berichten.
- Was angelegt wird, trägt den Präfix `LIVEPRUEF-`. Es wird am Ende über die Oberfläche zurückgenommen (Rückgängig, Löschen des eigenen Eintrags, Wiederöffnen).
- Nie gegen einen Kundenbetrieb.

**Spalte „Live“**
- **ja** = gefahrloser Schritt.
- **nur lesen** = nur ansehen, nichts auslösen.
- **NICHT** = darf nicht live geprüft werden. Es folgt der Grund: destruktiv, kostenpflichtig oder echte Mails. Dann gilt eine lokale Prüfung oder eine Betreiberhandlung.

Rollen: LT Leitung, PL Planung, SV Schichtverantwortung, MA Beschäftigte, BR Betriebsrat, OP Betreiber (mit zweitem Faktor).

## Website (öffentlich, ohne Anmeldung)

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| W2 | Preise und Preisrechner | — | `/preise.html`, Rechner: Personenzahl 25 eingeben | Pakete zeigen „In Vorbereitung – noch nicht buchbar“ ohne Preis. Der Rechner zeigt einen Wert, es gibt keinen Absenden-Weg | ja |
| W3 | Kontakt, Vorführung anfragen | — | `/kontakt.html`, Knopf „Vorführung anfragen“ | `href` beginnt mit `mailto:` an die Kontaktadresse. **Nicht anklicken/senden** | nur lesen (echte Mail) |
| W5 | Website im neuen Design | — | Start, Funktionen, Branchen, Preise bei 1440 und 390, hell/dunkel | Keine Konsolenfehler, kein Querscrollen, Schrift Instrument Sans geladen | ja |

## Zugang

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| Z2 | Abmelden, Sitzungsende | MA | Konto-Menü → Abmelden, danach Zurück im Browser | Anmeldeseite. Zurück zeigt keine Daten; `/api/bestand` antwortet 401 | ja |
| Z7 | Einladungen | LT | Team → Personal → Person `LIVEPRUEF-Einladung` → Einladen (Link), Liste ansehen, Einladung widerrufen | Eintrag in der Liste. Nach dem Widerruf scheitert der Link mit einer Meldung. **Nur Link, keine Mail-Einladung** | ja (ohne Mailversand) |
| Z12 | Verwalterschlüssel: Übersicht, Bindung | OP | `/einrichten` → Übersicht | Stand und Bindung sichtbar. **Keinen Schlüssel erneuern** | nur lesen |
| Z13 | Umgebungsbericht „betriebsbereit“ | OP | Betreiberkonsole → Umgebung | Bericht ohne Fehler. Schalterwerte stimmen mit `docs/CENTRIC-STAND.md` überein | nur lesen |
| Z14 | Zugangscodes erzeugen, sperren | LT | Team → Personal → `LIVEPRUEF-Code` → Code erzeugen, dann sperren | Neuer Code meldet an. Nach der Sperre ist die Anmeldung abgewiesen. **Nur der eigene Wegwerfcode** | ja |
| Z15 | Betreiberkonsole | OP | Konsole → Mandanten, Selbststarts, Demozugänge, Adressänderungen | Listen laden, Prüfbetrieb erscheint. **Kein neuer Mandant, keine Adressänderung bestätigen** | nur lesen |
| Z16 | Rechnungen, Tarife, Rechner | OP | Konsole → Rechnungen, Tarife, Rechner | Liste und Rechner zeigen Werte | NICHT erzeugen/versenden (kostenpflichtig); nur lesen |
| Z18 | Datenraum löschen | OP | — | — | **NICHT** (destruktiv); höchstens den Dialog öffnen und abbrechen |

## Planung

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| P1 | Monatsplan | PL | Planen → Monatsplan, eine Zelle einer synthetischen Person setzen, neu laden, zurücksetzen | Wert bleibt nach dem Neuladen, Prüfung reagiert. Nach dem Zurücksetzen ist der alte Stand wieder da | ja |
| P2 | Jahresansicht | PL | Planen → Jahresansicht, Säulen/Abweichung umschalten | Karten je Person mit zwölf Säulen, kein Fehler | ja |
| P3 | Personaleinsatz | PL | Planen → Personaleinsatz, Woche blättern | Einteilungen wie im Monatsplan | ja |
| P4 | Schichtfolge | LT | Planen → Schichtfolge ansehen, Vorschau öffnen | Vorschau ohne Speichern. **Nicht übernehmen** | nur lesen |
| P5 | Schichtmodelle je Person (Pflege) | LT | Team → Personal → Person → Schichtmodell | Modell sichtbar. Keine Planwirkung (P6 aus) | nur lesen |
| P8 | Bereitschaft | PL | Planen → Bereitschaft | Übersicht lädt | ja |
| P9 | Selbstplanung | PL, MA | PL öffnet die Runde `LIVEPRUEF`, MA trägt einen Wunsch ein, PL schließt die Runde | Wunsch bei PL sichtbar, Runde geschlossen | ja |
| P10 | Sondereinsätze | PL | Planen → Sondereinsätze → „Ersten Einsatz anlegen“ `LIVEPRUEF`, danach löschen | Kennzahlreihe zählt +1, dann wieder −1 | ja |
| P11 | Offene Schichten | PL, MA | PL bietet eine Schicht an, MA meldet sich, PL zieht das Angebot zurück | Meldung bei PL, Zähler stimmt | ja |
| P12 | Tauschbörse | MA (2 Personen) | Entscheiden → Tauschbörse: Angebot, Annahme durch die zweite, Rücknahme | Status je Schritt | ja |
| P13 | Wunschdienste | MA | Entscheiden → Wunschdienste: Wunsch eintragen, löschen | Wunsch sichtbar, danach weg | ja |
| P14 | Anträge, Urlaubsrunde, Kapazitätsvorschau | MA, LT | MA stellt Urlaub `LIVEPRUEF`, LT sieht Kapazitätsvorschau und lehnt ab | Antrag erscheint, Vorschau zeigt den Tag, abgelehnt | ja |
| P15 | Abwesenheiten, Krankmeldung | LT | Heute → Schnellweg „Krank melden“ für eine synthetische Person, Ersatzvorschlag ansehen, Krankmeldung zurücknehmen | Lücke und Vorschlag sichtbar. **Mail geht nicht (SMTP 535), Push nur an Testgeräte** | ja |
| P16 | Notrufe | LT | Entscheiden → Notrufe: Notruf `LIVEPRUEF` an **eine** Testperson mit Testgerät | Notruf erscheint, Push am Testgerät. **Nie an alle** | ja (eng begrenzt) |
| P17 | Meine Schichten | MA | Heute → Meine Schichten, Telefon: Reiter Plan, Liste/Woche/Monat | Eigene Dienste, Woche blättert nach KW | ja |
| P18 | Planfreigabe | PL, MA | PL gibt einen Monat **nur im Prüfbetrieb A** frei (Auftrag des Koordinators an W1); MA (Telefon) prüft, dass nicht freigegebene Monate fehlen | MA sieht freigegebene, nicht die übrigen Monate. **Nie einen Kundenmonat** | ja (nur Prüfbetrieb A) |
| P19 | Dienstarten | LT | Verwaltung → Dienstarten: `LIVEPRUEF` anlegen, löschen | Liste +1/−1 | ja |
| P20 | Kalender-Feed (ICS) | MA | Einstellungen → Kalender → Feed-Adresse abrufen (curl) | `text/calendar`, eigene Dienste. Danach Feed-Adresse erneuern | ja |
| P21 | Ausgleich planen | PL | Planen → Monatsplan → Ausgleich einer Person | Vorschlag sichtbar. **Nicht übernehmen** | nur lesen |

## Team

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| T1 | Personal, Personalakte, Einwilligungen | LT | Team → Personal → `LIVEPRUEF-Person` anlegen, Einwilligung setzen, Person ausscheiden lassen | Akte zeigt Einträge | ja |
| T2 | Qualifikationen | LT | Team → Qualifikationen, Häkchen bei `LIVEPRUEF-Person` | Matrix zeigt es nach dem Neuladen | ja |
| T3 | Nachweise | LT | Team → Nachweise: Nachweis mit Ablaufdatum für `LIVEPRUEF-Person` | Status „gültig“/„läuft ab“ | ja |
| T4 | Kompetenzen | LT | Team → Kompetenzen | Liste lädt | nur lesen |
| T5 | Einarbeitung | LT | Team → Einarbeitung: Plan für `LIVEPRUEF-Person` | Schritte sichtbar | ja |
| T6 | Betriebsmittel | LT | Team → Betriebsmittel: `LIVEPRUEF`-Mittel anlegen, löschen | +1/−1 | ja |
| T7 | Verteilung | LT, SV, BR | Team → Verteilung je Rolle | LT mit Rangfolge, SV nur eigener Bereich ohne Rangfolge, BR kein Reiter | nur lesen |
| T8 | Betrieb: Einheiten, Standorte, Jugendschutz, Geo | LT | Verwaltung → Betrieb ansehen | Werte sichtbar. **Geo-Schalter nicht umstellen** | nur lesen |

## Prüfung und Planer

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| R1 | Prüfung (ArbZG, Ruhezeit) | PL | Prüfung → Prüfung; im Monatsplan Ruhezeitverstoß bei `LIVEPRUEF-Person` setzen, zurücksetzen | Befund erscheint und verschwindet | ja |
| R2 | Untergrenzen | LT | Prüfung → Untergrenzen | Ringe und Werte | nur lesen |
| R3 | Lenkzeiten | LT | Prüfung → Lenkzeiten | Diagramm je Tag | nur lesen |
| R4 | Belastung, Belastbarkeit | LT | Prüfung → Belastung, Belastbarkeit | Werte | nur lesen |
| R5 | Lagebild, Zeitachse, Start, Planstand | LT | Heute → Lagebild, Zeitachse (Woche, Tag), Start; Prüfung → Planstand | Bänder, rote Jetzt-Linie, Kennzahlen | nur lesen |
| R6 | Auswertung für den Betriebsrat | BR | Prüfung → Auswertung (Betriebsrat) | Nur Summen, Kleingruppen ausgeblendet (k = 5) | nur lesen |
| R7 | Zeiterfassung, Stempeln, Standort | MA (Telefon) | Heute → Einstempeln, Ausstempeln (Geolocation emuliert) | Zeiten gebucht. Standortprüfung nach Betriebseinstellung | ja |
| R8 | Stempelkorrektur, Korrekturanträge | MA, LT | MA stellt Korrektur `LIVEPRUEF`, LT lehnt ab | Formularfehler am Feld bei leerem Grund. Antrag bei LT | ja |
| R9 | Selbstauskunft mit Freigabe | MA, LT | MA fordert Selbstauskunft an, LT gibt frei | Datei für MA verfügbar | ja |
| R10 | Regelwerk, Vorgaben, Tarifwerk | LT | Einstellungen → Interne Vorgaben | Liste lädt. **Nicht ändern** | nur lesen |
| R11 | Planungsassistent (regelbasiert) | PL | Planen → Monatsplan → Assistent: Vorschlag für einen Tag | Vorschlag mit Begründung. **Nicht übernehmen** | nur lesen |
| R12 | Planer: Vorschlag, Übernahme, Rücknahme | PL | Planer für einen Prüfmonat `LIVEPRUEF`: Vorschlag, Übernahme, Rücknahme | Nach der Rücknahme gilt der alte Stand. Nur im Prüfbetrieb | ja |
| R13 | Planer: Verbessern | PL | — | — | nur lesen (nicht eingehängt, WP-I9) |
| R14 | Planer-Aggregate | PL | Planer-Vorschlag: Budgets angezeigt | Budgets sichtbar | nur lesen |
| R15 | Intelligence-Steuerung | LT | Einstellungen → CENTRIC Intelligence | Hauptschalter, Frage zur Vertretung, Transparenz. **Nichts umschalten** | nur lesen |

## Daten und Abschluss

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| S1 | Speichern mit Konfliktschutz | PL (2 Sitzungen) | Gleiche Zelle in zwei Fenstern ändern | Zweite Speicherung meldet einen Konflikt, nichts überschrieben | ja |
| S2 | Teilspeicherung | PL | Eine Zelle ändern, Netzwerk beobachten | Segment-PUT statt Voll-PUT | ja |
| S3 | Löschlauf der Leitung | LT | — | — | **NICHT** (destruktiv); nur Vorschau unter Verwaltung → Datenschutz |
| S4 | Monatsabschluss, Wiederöffnen | LT | Prüfmonat `LIVEPRUEF` abschließen, wieder öffnen | Sperre aktiv, danach offen. Nur ein Monat ohne Lohnexport | ja (nur Prüfbetrieb) |
| S5 | Abschluss segmentweise | LT | Wie S4 je Segment | Wie S4 | ja (nur Prüfbetrieb) |
| S6 | Lohnexport | LT | Prüfung → Abrechnungsdaten → Lohnexport-Vorschau | Datei als „vorläufig“ gekennzeichnet. **Export nicht bestätigen** | nur lesen |
| S7 | Korrekturrevisionen | — | — | — | **NICHT** (setzt bestätigten Lohnexport voraus) |
| S8 | Abrechnungsdaten | LT | Prüfung → Abrechnungsdaten → CSV | Datei mit Kopfzeile, Summen wie Anzeige | ja |
| S10 | Exporte | LT | Plan-Export (PDF/CSV), Auswertungsexport | Dateien öffnen, Inhalte synthetisch | ja |
| S11 | Leistungsnachweis | LT | Prüfung → Leistungsnachweis für einen Tag | Nachweis mit Übergaben/Einsätzen | nur lesen |

## Kommunikation und Oberfläche

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| D1 | Dienstbuch | SV | Entscheiden → Dienstbuch: Eintrag `LIVEPRUEF` | Eintrag sichtbar, unveränderlich | ja (Eintrag bleibt; als Prüfeintrag kennzeichnen) |
| D2 | Schwarzes Brett | LT | Aushang `LIVEPRUEF` anlegen, entfernen | MA sieht ihn, danach weg | ja |
| D4 | Mitteilungen | LT, MA | Mitteilung an eine Testperson | Erscheint in der Glocke | ja |
| D6 | Web-Push | MA (Testbrowser) | Einstellungen → Mitteilungen auf diesem Gerät an, dann Test aus D4 | Push kommt an. **Nur Testbrowser-Abo** | ja |
| D7 | Hilfe | MA | Heute → Hilfe: drei Kopfkarten | Ziele öffnen sich. **Keine E-Mail senden** | ja |
| D8 | Handbuch | LT | Heute → Handbuch: Kachel wählen, Haken setzen, wieder entfernen | „x von y erledigt“ ändert sich | ja |
| D9 | Geführte Tour | MA | Konto → Tour starten, abbrechen | Tour startet und endet | ja |
| D10 | Einstellungen, persönliche Wirkung | MA | Verwaltung → Einstellungen: Dichte Kompakt, zurück | Wirkung sofort, nach dem Neuladen erhalten | ja |
| D11 | Telefonschale | MA, SV | 390 px: Heute, Plan, Anliegen, Mehr | Kein Querscrollen, Ziele ≥ 24 px | ja |
| D12 | PWA, Offline-Lesestand | MA | Seite laden, offline schalten, neu laden | Lesestand sichtbar, Hinweis offline | ja |
| D17 | Schnellsuche | LT | Strg K, „Urlaub“ | Sprungziel öffnet Anträge | ja |

## Datenschutz und Betrieb

| Nr | Funktion | Rolle | Weg | Erwartet | Live |
|---|---|---|---|---|---|
| B2 | Auskunft Art. 15 | LT | Verwaltung → Datenschutz → Auskunft für `LIVEPRUEF-Person` | Datei mit Daten nur dieser Person | ja |
| B3 | Datenmitnahme | LT | Verwaltung → Datenmitnahme → eine Tabelle CSV, dann „Alles herunterladen“ | Dateien vollständig, Zeilenzahl wie Kachel | ja |
| B4 | Sicherung außer Haus | OP | — | — | **NICHT** in der Suite (Host, Sicherungsschlüssel); Betreiber prüft `restic snapshots` |
| B5 | Server-Sicherungen im Produkt | LT/OP | Liste der Sicherungen ansehen | Liste lädt. **Nicht wiederherstellen** | nur lesen |
| B6 | Host-Sicherung, Wiederherstellungsprobe | OP | — | — | **NICHT** in der Suite (nur auf Datenkopie, `docs/RESTORE-ANLEITUNG.md`) |
| B9 | Betriebslage für den Betreiber | OP | Konsole → Betriebslage | Kennzahlen ohne Fehler | nur lesen |
| B10 | Speicherlage, Bestandsgröße | OP | Konsole → Speicherlage | Größen je Raum | nur lesen |

## Zusammenfassung „NICHT live“

| Grund | Nr |
|---|---|
| destruktiv | Z18, S3, B4, B6 |
| kostenpflichtig | Z16 (Rechnungen erzeugen) |
| echte Mails | W3 (Kontakt senden), Z7 (Mail-Einladung). SMTP funktioniert (Anmeldeprobe 04.12. AUTH 235); echte Mails nur an synthetische bzw. eigene Adressen. |
| setzt Verbotenes voraus | S7 (bestätigter Lohnexport) |
| nicht eingehängt | R13 |

## Abdeckung durch W1 (e2e/live/funktionen.live.mjs, Stand 2026-12-03)

Abgedeckt: P1, P3, P12, P13, P14, P15, P16 (an Platzhalterpersonen ohne Mail und Push), D1 (Prüfeintrag), D2, R1, S8, S10, T1, B3, P18 (wie oben).
Noch offen, nach Auftrag des Koordinators: S1, Z2, Z14, D4, D6–D12, D17.
