# Betreiberentscheidungen zum Morgenbericht vom 05.12.2026

Eingegangen am 05.12.2026 im Anschluss an den 07:00-Bericht und hier sinngemäß festgehalten. Maßgeblich ist der Wortlaut der Betreibernachricht.

| Nr. | Entscheidung | Umsetzung |
|---|---|---|
| F20 | `CENTRIC_STEMPEL_SEGMENTWEISE` grundsätzlich bestätigt. Aktivierung **nach** E-8, erfolgreichem Deployment und kontrollierter Live-Probe im synthetischen Prüfbetrieb. **Deployment und Schalteraktivierung sind getrennte Schritte.** Vor der Aktivierung zu prüfen: gleichzeitige Stempel, gleichzeitige Monatsabschlüsse, keine verlorenen bzw. doppelten Stempelereignisse, Integrität bei Abbrüchen, Wiederholbarkeit, Rückweg bei ausgeschaltetem Schalter. Keine Lasttests gegen reale Kundenbetriebe. | eigener Abschnitt im Ablaufblatt (nach E-8), Prüfliste mit lokalem Beleg |
| F21 | `CENTRIC_BESTAND_STROM` vorerst **nicht** aktivieren. Bleibt als optionale Optimierung erhalten; Neubewertung mit produktionsnahen Messungen. | keine Änderung |
| F22 | Variante C: 1b und 2b bestätigt; wird umgesetzt. **1b:** Fehler in unveränderten historischen Monaten blockieren gewöhnliche Änderungen nicht; ein kontrollierter Prüflauf meldet sie der berechtigten Leitung. Sicherheits-, Integritäts-, Berechtigungs- und Mandantenschutz werden nicht geschwächt. **2b:** Grenzmonat für Aufbewahrungs- und Löschfristen zusätzlich berücksichtigen; ältere, bereits fällige Löschungen müssen weiter zuverlässig abgearbeitet werden. **Reihenfolge:** Prüfnetz und Vergleichsorakel → E-8 und Auslieferungsbündel → Variante C separat, neuer Schalter aus, volle Vergleichs-, Integritäts-, Rechte-, Parallelitäts- und Rückwegprüfung, produktionsnahe Lastabnahme vor der Aktivierung. **Das E-8-Bündel wird nicht vergrößert.** | Bündel eingefroren (siehe unten); jetzt nur Prüfnetz bzw. Orakel |
| F23 | Option a grundsätzlich bestätigt: kontrollierter Löschweg für abgelaufene Ortsinformationen, wenn keine Aufbewahrungspflicht bzw. -sperre entgegensteht; Stempelzeiten, abrechnungsrelevante Werte und Nachweise bleiben unverändert. Die Anonymisierung ausgeschiedener Personen muss auch in abgeschlossenen Zeiträumen möglich sein, soweit Aufbewahrungspflichten nicht entgegenstehen. Keine unbemerkte Änderung historischer Abrechnungsergebnisse; zweckgebundene, datensparsame Prüfvermerke; keine Rekonstruktion aus Prüfprotokollen; Schutz vor Wiederherstellung; einzelne gesperrte Kategorien verhindern nicht den übrigen zulässigen Löschlauf. **Technisch vorbereiten und rechtlich prüfen lassen**; Fristen nicht als abschließend bestätigt behandeln. **`CENTRIC_DATENSCHUTZLAUF` nicht ohne ausdrückliche Freigabe von `vorschau` auf aktive Löschung umstellen.** | vorbereiten, dunkel, rechtliche Prüfvorlage |
| F24 | Die Dauerwarnung wird nicht dauerhaft akzeptiert. Eine bekannte beschädigte Scherbe darf neue gleichrangige oder schwerere Warnungen nicht verdecken. Warnungen werden nach Ursache und Identität unterschieden; neue Ursachen werden sofort gemeldet; Wiederholungen derselben Warnung dürfen begrenzt bleiben. Kleine, nachvollziehbare Lösung, kein neues Überwachungssystem. | bauen |
| F25 | Keine pauschale Freigabe großer Betriebe auf Basis lokaler Tests. Produktionsnahe Prüfung: Schichtwechsel und Stempel, Monatsabschlüsse, parallele Planung mehrerer Betriebe, große Historie, Speicher und CPU, Antwortzeiten, Fehlerquoten, Integrität. Zielgrößen 150 × 36 und 400 × 36. Freigabe nach nachgewiesener Kapazität; keine unbewiesenen Leistungsversprechen. | Lastabnahme-Plan |
| F26 | B1 beheben: Der Geltungsbereich eines BR-Zugangs ohne Personenbindung wird serverseitig aus den tatsächlich eingeräumten Berechtigungen bestimmt. **Keine automatische Erweiterung auf den ganzen Betrieb.** Ist er nicht eindeutig, erscheint ein verständlicher Hinweis. Datenschutz- und Sichtbarkeitsregeln bleiben. Der erwartete Fehlschlag B1 wird durch einen bestandenen Regressionstest ersetzt. | bauen |
| F27 | Bestätigt: Der Server lehnt das Löschen einer Dienstart mit relevanten historischen oder aktuellen Bezügen ab; Oberfläche und Server stimmen überein; historische Dienste erscheinen nie als „frei“. Prüfen, ob die bestehende Archivierung bzw. Deaktivierung genügt (historische Bezüge erhalten, keine neue Verwendung). | bauen |
| F28 | Basis **nicht** erneuern. Vorher: B1 beheben, die 18 nicht einzeln belegten Blöcke prüfen, Daten- und Zahlenabweichungen fachlich einordnen, bewusste Änderungen dokumentieren, erneuter reproduzierbarer Lauf. Keine Regressionen legitimieren; die alte Basis bleibt; die neue erst nach Nachweis und gesonderter Freigabe. | nach F26 |
| F29 | Statuszeile freigegeben: nur lesend und datensparsam; keine Zugangsdaten oder Inhalte übermitteln; keine zusätzlichen Modellaufrufe. Wochenkontingent getrennt von Output- bzw. Cache-Messungen ausweisen. Reduzierung um ca. 10 % bleibt. Zweiter Worker nach Verbrauch, Aufgaben und Reviews: keine künstliche Beschäftigung, aber keine vermeidbaren mehrstündigen Wartezeiten bei sinnvoller Arbeit. | eingerichtet (projektlokal) |
| – | F12 und F18 wie angekündigt abschließen. F5 und F8 kompakt erneut vorlegen. API-Verbrauch 0,0033 USD zuordnen (Herkunft, Guthaben bzw. Workspace). API-Minimaltests und Überbrückung unterliegen weiter den Freigaberegeln. | Bericht 11:00 |
| – | Werkzeug-Roadmap: Die strikte Projekttrennung ist bestätigt; die fünf Phasen bleiben unverändert. | – |

**Prioritäten:**
1. E-8 und das bestehende Auslieferungsbündel.
2. Live-Prüfungen und Branchenmodulabnahme.
3. Bestehende Sicherheits- und Datenschutzbefunde schließen.
4. Skalierbarkeit über Variante C.
5. Übrige Fertigstellung und Abnahmen.

Keine unnötigen Funktionserweiterungen.

## Eingefrorenes E-8-Auslieferungsbündel

- **Tag `e8-buendel-2026-12-05` = `90c04c40`.** Der Produktcode (`src/`, `server/`, `server.mjs`, `Dockerfile`, `deploy/`) ist identisch mit `ab031dbf`, dem letzten Volllauf 20 985 · 0 · 19 + 1 erwartet. Gegenüber `ab031dbf` sind nur Doku, Tests und die Testliste in `package.json` dazugekommen.
- Das Ablaufblatt §13 beschreibt genau dieses Bündel.
- Alles, was danach auf `acc45/steuerung-archiv` integriert wird (F24, F26, F27, F23-Vorbereitung, Variante C usw.), gehört **nicht** zu E-8. Es folgt in einer späteren, eigenen Auslieferung.

## Planung bis E-8 (Betreibernachricht 05.12., vormittags)

E-8 findet voraussichtlich **am Montag, 07.12.2026**, statt, über Termius auf dem Smartphone. Die Uhrzeit bestätigt der Betreiber gesondert. Bis dahin gilt:
- Alle von E-8 unabhängigen Entwicklungs-, Sicherheits- und Abnahmearbeiten laufen weiter.
- Betreiberentscheidungen und fachliche Abnahmen werden vorbereitet.
- Das Prüfnetz für Variante C wird vorbereitet.
- **Der Auslieferungskandidat bleibt stabil:** Tag `e8-buendel-2026-12-05`. Neue Änderungen bleiben getrennt für eine nachgelagerte Auslieferung.
- Das Ablaufblatt wird mit Prüfsummen, Voraussetzungen und Rückwegen aktuell gehalten.
- Für Montag entsteht eine smartphonegerechte Anleitung, die nur die persönlichen Betreiberhandlungen enthält: `docs/acc45/E8-SMARTPHONE-ANLEITUNG.md` (W175).
- Keine eigenmächtige Durchführung von E-8, keine Umgehung von Sicherheitsvorgaben. Dringende Produktions- und Sicherheitsprobleme werden sofort gemeldet.
- Keine künstliche Beschäftigung; Kontingentsteuerung und Berichtsrhythmus bleiben unverändert.
