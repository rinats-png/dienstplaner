# Betreiberentscheidung Preise, Geschäftsmodell und Intelligence (verbindlich, 03.12.2026)

Quelle: Ergänzung des Betreibers zum Master Operator Mandate vom 03.12.2026, im Gespräch übermittelt. Hier steht eine Kurzfassung, maßgeblich ist der Wortlaut des Betreibers.
Der übermittelte Text endet in Teil D, Nr. 20 („Vollständig lokale Verarbeitung“), nach „Qualifikationsprüfung.“. Eine Fortsetzung ist angefragt; bis dahin gilt das Übermittelte.
E-1 bis E-16 bleiben unverändert. Es gibt keine neue allgemeine Freigabephase.

## Teil A – Preise (P-Nummern)

| Nr. | Inhalt |
|---|---|
| P-1 | Bezahlt wird, wer plant. Keine Kopfgebühr je Beschäftigten, keine künstliche Begrenzung der Beschäftigtenzahl. |
| P-2 | Grundtarife monatlich netto: Basis 69 € (1 Planer, 1 Standort, 0 Pakete), Business 159 € (3, 2, 0), Enterprise 299 € (8, 4, 1 Paket inklusive). Der Leistungsumfang je Tarif ist im Wortlaut festgelegt; die Zuordnung der Funktionen trifft der Koordinator. Nichts Unfertiges wird beworben. |
| P-3 | Sicherheit und Datenschutz in jedem Tarif: Mandantentrennung, Rechte, 2FA, Datenschutz, AVV, Sicherung, gesetzliche Grundprüfungen, sichere Übertragung und Anmeldung. |
| P-4 | Branchenpakete monatlich: Sicherheit 79 €, Pflege 39 €, Klinik 129 €, Industrie 59 €. Alle 4 Pakete und 12 Module vollständig. Bei Enterprise ist ein gebuchtes Paket inklusive, standardmäßig das teuerste. Klinik enthält Pflege ohne Doppelberechnung. Intelligence ist kein Branchenpaket. |
| P-5 | Zusätzlicher Planer 25 €. Zusätzliche Standorte nach ihrer tatsächlichen Größe: bis 14 Beschäftigte 0 €, 15–40 29 €, 41–80 49 €, 81–150 79 €, über 150 119 €. Standorte im Kontingent sind frei. Individuelles Angebot ab 16 Planern oder ab 9 zuschlagspflichtigen Zusatzstandorten; der Rechner rechnet auch darüber hinaus korrekt. |
| P-6 | Demo frei ohne Registrierung. Testbetrieb 30 Tage frei, ohne Zahlungsdaten, ohne automatische Verlängerung. Monatlich kündbar. 10 % Rabatt bei Jahresvorauszahlung. Selbsteinrichtung frei, persönliche Einrichtung ab 199 € einmalig, Migration nach Angebot. Für die ersten 10 Pilotkunden 20 % für 12 Monate. Keine lebenslangen Rabatte, keine ungewollte Kombination von Rabatten. |
| P-7 | Eine gemeinsame, versionierte Preisquelle für Website, Rechner, Betreiberkonsole, Abrechnung und Doku. Keine rückwirkenden Preisänderungen. Kostenpflichtiges nur mit ausdrücklicher Zustimmung. Die Darstellung unterscheidet geplant, technisch verfügbar, freigegeben und buchbar. |

## Teil B – Intelligence (I-Nummern)

| Nr. | Inhalt |
|---|---|
| I-1 | Integrierter Assistent, kein bloßes Chatfenster. Fakten kommen aus der CENTRIC-Fachlogik, das Modell erklärt sie. Er veröffentlicht nie unbemerkt, ändert keine Personaldaten und löst keine Kosten aus. |
| I-2 | Tarife (netto/Monat · Credits · hartes API-Budget): Intelligence 19 € · 1.000 · 8 €; Plus 39 € · 2.500 · 20 €; Max 89 € · 5.000 · 35 €. Credits gelten je Betrieb. Alle Tarife nutzen alle drei Modellklassen. Zubuchbar zu jedem Grundtarif. |
| I-3 | Credits: lokal 0, einfach 1, erweitert 8, Tiefenanalyse 40. Verbrauchsanzeige und Restguthaben; der Verbrauch wird vor größeren Analysen angezeigt. Warnungen bei 70/90/100 %. Monatliche Erneuerung, kein Übertrag, keine automatische Überschreitung. Zusatzpaket 500 Credits für 15 €; die zugehörige Budgeterhöhung ist begrenzt und dokumentiert. Die bisherigen Einheiten werden ins Credit-System überführt, keine zweite Währung. |
| I-4 | Ausschließlich Anthropic Claude (Haiku, Sonnet, Opus) über die kommerzielle API. Modellkennungen, Preise und Tokengrenzen zentral konfigurierbar und geprüft, nicht erfunden. Kein anderer Anbieter als Ersatz. |
| I-5 | Routing nach Qualität: direkt das geeignete Modell, Eskalation bei fachlichem Bedarf. Kein heimliches Herabstufen. Prüfung mit deutschsprachigen CENTRIC-Testfällen. |
| I-6 | Die vorhandene Architektur `server/lib/intelligence/` bleibt (Gateway, Router, Registry, Faktenpaket, Alias, Prüfer, Budget, Audit, Notschalter). Ergänzt werden der Anthropic-Adapter, die Verdrahtung, die Oberfläche, Tarif und Credits, die Kostenerfassung und die sichere Rückübersetzung. Keine zweite Engine. |

## Teil C – Datenschutz (D-Nummern)

| Nr. | Inhalt |
|---|---|
| D-1 | Klarnamen nur in CENTRIC. An Claude gehen nur minimierte, pseudonymisierte Daten. Die Alias-Zuordnung bleibt auf dem IONOS-Server. |
| D-2 | Datenfluss in 12 Schritten: Rechteprüfung → lokale Fakten → Positivliste → Alias → Paketprüfung → Versand → strukturierte Antwort → Prüfung (Struktur, Fakten, Rechte, Referenzen) → serverseitige Rückübersetzung → Antwort. Übernahme in den Plan nur über die bestehenden geprüften Speicherwege. |
| D-3 | Aliasse sind zufällig und gelten nur im Anfrage- bzw. Gesprächskontext, getrennt nach Mandant, Sitzung und Nutzerrechten. Strukturierte Referenzen statt Textersetzung. Unbekannte, fremde, abgelaufene oder erfundene Aliasse werden abgewiesen. Vor der Rückübersetzung werden die Rechte erneut geprüft. Gleichnamige Personen löst CENTRIC auf. |
| D-4 | Nie ungefiltert übertragen werden: Namen, Personalnummern, Kontaktdaten, Geburtsdaten, Gesundheitsdaten und Krankheitsgründe, Zugangsdaten, Geheimnisse, Codes, Akten, Verträge, ungeprüfte Dokumente, Gesamtbestände und Zuordnungstabellen. Nur wenn nötig: Verfügbarkeit, Soll- und Ist-Stunden, Qualifikationen, Ruhezeitergebnisse, pseudonymisierte Pläne, Kennzahlen. Abwesenheit wird als Verfügbarkeit übertragen, ohne Grund. Auf indirekte Identifizierbarkeit ist zu achten. |
| D-5 | Ein Freitext mit Klarnamen wird zuerst lokal aufgelöst; eine Namensliste mit Textersetzung reicht nicht. Lässt er sich nicht sicher bereinigen, wird nichts gesendet und der Nutzer gebeten, die Frage zu präzisieren. |
| D-6 | Ausgaben werden geprüft: Struktur, Fakten, Personen, Zahlen, Datenversion, Rechte, Prompt Injection, HTML und Script, fehlerhafte Ausgaben. Nichts geht roh an den Browser. KI-Vorschläge sind als solche gekennzeichnet. |

## Teil D – Lokale Fachlogik (Fragment)

Lokal bleiben mindestens: Dienstplan- und Schichtmodellberechnung, Arbeitszeit-, Ruhezeit- und Qualifikationsprüfung (der Rest folgt mit der Fortsetzung).

## Grenzen der Umsetzung (Koordinator)

- Der produktive Anthropic-API-Schlüssel ist ein Geheimnis. Der Betreiber legt ihn selbst in die `.env` des VPS (z. B. über Termius); er erscheint nie im Chat, in Logs oder in Git. Bis dahin läuft Intelligence nur mit dem Prüfadapter (ohne externen Aufruf).
- Ein AVV mit Anthropic bzw. die Datenschutzhinweise sind rechtliche Voraussetzungen und bleiben beim Betreiber. Produktiv wird erst nach dieser Freigabe eingeschaltet.
- Preise erscheinen öffentlich erst mit der Rechtsfreigabe der Vertrags- bzw. AGB-Texte. Bis dahin sind sie in Rechner und Konsole vorbereitet, und die Website zeigt sie mit dem Stufenhinweis.
- Echte Zahlungen und Buchungen werden nicht ausgelöst oder fingiert.

## Umsetzungsstand

| Bereich | Stand | Zuständig |
|---|---|---|
| Preisquelle (server, versioniert), Rechner, Betreiberkonsole, Abrechnung | in Umsetzung | W12 |
| Website Tarife und Rechner aus der Preisquelle | in Umsetzung (nach W12) | W4 |
| Intelligence: Anthropic-Adapter, Credits, Routing, Alias/Rückübersetzung, Prüfer, UI | in Umsetzung | W6b (Server/Datenschutz), Review W10 |
