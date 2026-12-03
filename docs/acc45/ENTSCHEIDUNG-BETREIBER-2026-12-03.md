# Betreiberentscheidungen E-1 bis E-16 (verbindlich, 03.12.2026)

Quelle: Ergänzung des Betreibers zum Master Operator Mandate vom 03.12.2026 („Verbindliche Betreiberentscheidungen und
Umsetzungsfreigabe“). Für die hier entschiedenen Punkte ist keine weitere allgemeine Freigabe nötig. Die Grenzen zu Sicherheit,
Datenschutz, irreversiblen Datenänderungen, zusätzlichen Kosten und rechtlichen Freigaben bleiben bestehen.
Eine getroffene Entscheidung ist noch keine fertige Funktion; der Umsetzungsstand steht in der Tabelle unten und in
`docs/CENTRIC-STAND.md`.

## Entscheidungen (Kurzfassung, maßgeblich ist der Wortlaut des Betreibers)

| Nr. | Thema | Entscheidung |
|---|---|---|
| E-1 | Wachbuch: Einheit | Variante A: Einheit serverseitig aus dem Objekt/Posten; Einheitenzuordnung an Objekten/Posten, verwaltbar durch Leitung/Planung nach Rechten; nicht per Client umgehbar; Springer/Fremdeinsatz berücksichtigen; Alteinträge nicht ohne Grundlage ändern; alle Speicherwege gleiche Regeln. |
| E-2 | Archiv: endgültige Entfernung | Bleibt gesperrt (Oberfläche und Server, keine API-Umgehung). Export und nichtdestruktive Archivierung bleiben. Spätere Funktion vorbereiten (Dialog, Rechte, Nachweis). Gesetzliche Löschverfahren bleiben unberührt. Vergleichbare reine Client-Sperren suchen und schließen. |
| E-3 | Arbeitszeitgrenzen | Konfigurierbar (Höchstspanne geteilter Dienste; Höchstarbeitszeit inkl. Bereitschaft) mit Pflichtangabe der Grundlage (Tarifvertrag/BV, Fundstelle, Gültigkeit). Keine Unterschreitung zwingenden Gesetzes; nicht als allgemeiner gesetzlicher Wert darstellen. Vollständig in der Oberfläche. |
| E-4 | Wachbuch-Nachträge | Vollständig: Original bleibt unverändert; Nachtrag zu sichtbarem Ursprungseintrag mit Autor, Zeit, Bezug; keine verdeckte Änderung/Entfernung; Auswahl und Darstellung in der Oberfläche. |
| E-5 | Zeitachse | Wie HTML-Referenz (Woche waagerecht, Tag senkrecht), kein Umschalter. Bedienbarkeit, mobil, Funktion prüfen. |
| E-6 | Branchenpakete | Alle 4 Pakete (Sicherheit, Pflege, Klinik, Industrie) und alle 12 Module technisch vollständig, für autorisierte Testbetriebe freischaltbar und nutzbar; Freischaltung getrennt von der Buchung; sachliche Paketbeschreibungen für Website und App. Preise separat; keine automatische Buchung, keine fingierte Abnahme/Rechtsfreigabe. |
| E-7 | Kontowiederherstellung | Vier-Augen-Verfahren aktivieren, sobald Sicherheitsprüfung, Grenzwerte (I.12) und Missbrauchsschutz stehen; Trennung Kunden/Betreiber; SMTP nutzen; Ablauf inkl. Negativfälle prüfen. Nur echte Grenzwert-Entscheidungen mit Empfehlung vorlegen. |
| E-8 | Betreiber-Wiederherstellung | Ein personengebundener Betreiberzugang, sicheres servernahes Notfallverfahren, keine 2FA-Umgehung, keine Geheimnisse in Chat/Logs/Git; Verfahren in Betriebshandbuch/Incident-Runbook dokumentieren. |
| E-9 | Schichtmodellwirkung | Nur zukünftig, frühestens 01.01.2027, erster geeigneter nicht abgeschlossener und nicht freigegebener Monat; keine rückwirkenden Änderungen an Plänen/Konten; P2-28 Variante B; Vorprüfung auf Datenkopie; Abhängigkeiten zu P18/Freigaben beachten. |
| E-10 | Kontaktformular | Vollständig auf der Website (Kontakt, Vorführung), Validierung, Serverprüfung, Spam-/Missbrauchsschutz, Rate-Limit, Datensparsamkeit, Speicher-/Löschregeln, Zustellung über IONOS-Postfach; CENTRIC-Design, Desktop und Telefon; keine neuen kostenpflichtigen Dienste. |
| E-11 | Übergaben | Abgeschlossene Übergaben unveränderlich (Rückgängig entfernen, serverseitig erzwingen, keine Änderung über allgemeine Speicher-/Restore-/Rückgängig-Wege); nachvollziehbare Ergänzungen ohne Überschreiben; empfangende Dienstart = tatsächlich folgende Schicht; gesetzliche Löschung nur über kontrolliertes Verfahren. |
| E-12 | Bildmarke dunkel | Helles Markenquadrat, dunkles C, Akzentpunkt in Markenfarbe im dunklen Seitenkopf; Favicon, App-Symbol, Startsequenz unverändert. |
| E-13 | Planänderungsmitteilungen | Verbindliche/dringende Planänderungsmitteilungen nur Rollen mit Planfreigaberecht, serverseitig; vorläufige Änderungen eindeutig als vorläufig, ohne unzulässige Sichtbarkeit; verbindliche Mitteilung mit Freigabe/Veröffentlichung; Antragsablehnung als Antragsentscheidung; aktuelles Modell und P18 berücksichtigen; kein Verlust notwendiger Benachrichtigungen. (Deckt P18 I-10.) |
| E-14 | Resturlaub-Hinweise | Drei Betriebsmodi: nach Bestätigung (Vorgabe), automatisch, deaktiviert (mit Hinweis auf eigene Pflicht). Mehrfachversand verhindern; keine Nachrichten aus Demo-/Prüfbetrieben an echte Personen. |
| E-15 | Bereichsumschalter | Vollständig: Bedarf und Ist je Einheit, Verlauf, bereichsbezogene Auswertungen/Prüfungen, Kacheln, Umschaltung Gesamt/berechtigte Bereiche, Springer, Rollengrenzen; keine betriebsweiten Werte als Bereichswerte; fehlende Bedarfswerte transparent statt erfunden. |
| E-16 | 2FA-Pflicht | Pflicht für Betreiber/Verwalter, Leitung, Planung; optional sonst. Semantik von `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT` prüfen; sichere Einrichtung ohne dauerhafte Aussperrung, keine uneingeschränkte privilegierte Sitzung vor Einrichtung, Wiederherstellungscodes, Gerätewechsel, serverseitig. Danach öffentliche Registrierung und Mailbestätigung aktivieren und live prüfen (nach Zugangserneuerung und Bereitschaftsprüfung). |

## Weiterhin offen (Betreiber)

Preise und Buchungsbedingungen; konkrete Grenzwerte der Kontowiederherstellung (Vorlage folgt); KI-Anbieter, Modell, AVV, Kosten;
rechtliche Voraussetzungen der P18-Aktivierung (H-32/H-33, 8a); Fachfragen Lohnexport; Betriebsratsrechte und Mitbestimmung;
rechtliche Freigabe der Rechtstexte; ggf. externer Alarmierungsdienst. Zu jedem Thema wird eine Vorlage mit Optionen und Empfehlung erstellt.

## Umsetzungsstand (Koordinator, fortgeschrieben)

Stufen: entschieden → in Umsetzung → implementiert (acc45) → live → live geprüft. Stand 03.12.2026 11:55 MEZ.

| Nr. | Stand | Zuständig | Bemerkung |
|---|---|---|---|
| E-1 | implementiert (acc45, Review W13 ohne Befund über Low), noch nicht live | W5, Review W13 | Einheit nur vom Server aus Posten/Objekt (POST und PUT/Teilweg); `einheitId` an Objekt/Posten (Pflege Leitung/Planung), Verweis nur auf Einheiten des Betriebs, Löschschutz; Restore spielt gespeicherte Einträge byte-gleich zurück, Importe berühren Wachbuch/Objekte nicht; Alteinträge „ohne Einheit“. Tests `wachbuch-einheit` G1–G6, G5b |
| E-2 | live (centric-dp:4f73ac9, 03.12.2026 11:50 MEZ), Live-Prüfung offen | W5, Review W10 | Serversperre 423 nur für den manuellen Entfernungsweg; der kontrollierte Löschlauf löscht fristfällige Zuordnungen nach geprüfter Regel wieder (Bericht nur mit Zahl), Verdrängung nie; Vermerke dauerhaft (A4); Archivvermerke unter eigener Grenze (L-6). Art.-17-Weg pseudonymisiert Protokollzeilen (acc45, H-1/L-12 behoben, Review W10). Offen; Frist FN-32 (Betreiber); Vorbereitung der späteren Funktion |
| E-3 | in Umsetzung | W2 (nach Befunden 3–8) | |
| E-4 | implementiert (acc45, Review W13), noch nicht live | W5 (mit E-1) | Maske: Feld „Bezug“ (sichtbare Ursprungseinträge desselben Objekts/Tages); Ansicht `wachbuch-ansicht.js` mit Verfasser, Zeit, Bezug, Einheit. Server unverändert streng (Original byte-gleich, kein Nachtrag zum Nachtrag, Ziel sichtbar). Offen: Nachtrag zu Einträgen älter als gestern (Frist gilt für das Datum des Ursprungs) |
| E-5 | implementiert (Referenzdarstellung), Prüfung offen | W3 | mobil/Bedienbarkeit prüfen |
| E-6 | in Umsetzung | W12 (neu) | |
| E-7 | in Umsetzung (Sicherheitsprüfung, Grenzwertvorlage) | W6b | |
| E-8 | in Umsetzung | Koordinator | Server vorbereitet (vorübergehender Ursprungsschlüssel in der .env, nicht ausgegeben). Ein verwaistes Erneuerungsskript aus einer alten Sitzung (wartete nur auf Eingabe, keine Zugangsänderung erfolgt) am 03.12. beendet. Durchführung mit Mitwirkung des Betreibers offen; Doku folgt nach Abschluss |
| E-9 | implementiert (acc45, Review W10 ohne Befund über Low, M-6 Laufzeitsperre je Betrieb), noch nicht live; Vorprüfung auf Sicherungskopie erledigt (03.12. 12:05 MEZ: frühester zulässiger Stichtag 2027-02-01, 0 Personen mit Änderungen an geschützten Tagen) | W1, Review W10 | Stichtag nur Monatserster ≥ 2027-01-01 (sonst AUS); Wirkungsbeginn je Betrieb festgeschrieben bei erster Beobachtung, fail-closed; P2-28 B gebaut; L-16 offen (W1) |
| E-10 | in Umsetzung | W4 | |
| E-11 | in Umsetzung | W3 | |
| E-12 | live (4f73ac9), Live-Sichtprüfung offen | W3 | |
| E-13 | implementiert (acc45, nach Review W10 ohne Befund), noch nicht live; Anbindung an Sofortweg/Veröffentlichen (W7) offen | W8, W7, Review W10 | `planGeaendert` nur mit Planfreigaberecht, sonst `planVorlaeufig` (Mail und Push, nicht dringend) plus Aufgabe für Leitung/Planung (POST /api/plan-mitteilung-bestaetigen); die Altrolle `kunde` (ohne `plan.publish`) wird ebenfalls herabgestuft — Folge von RB-1/RB-3, Koordinator 03.12.2026 |
| E-14 | implementiert (b2950b7e), Review W13 offen | W8, Review W13 | `einstellungen.resturlaubHinweise` = bestaetigung (Vorgabe) / automatisch / aus, schalten nur org.edit (Wann/Wer vom Server); Band „N Hinweise fällig – Jetzt verschicken“; bei „aus“ Hinweis auf die eigene Pflicht (EuGH C-684/16). Server: bei „aus“ keine neuen `urlaubVerfaellt`, höchstens einer je Person und Jahr; aus Test-/Demoräumen nie Mail oder Push, auch nicht mit `CENTRIC_TESTRAUM_MAIL` (`server/lib/resturlaub-hinweise.mjs`, `pruefungen/w8-e14-resturlaub.test.js`). |
| E-15 | in Umsetzung | W11 (neu) | größter Restaufwand, kritischer Weg |
| E-16 | in Umsetzung | W6b → Review W10 | |
