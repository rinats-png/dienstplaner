# CENTRIC – Morgenbericht 08.12.2026, 07:00

Zeitraum: seit dem Abend des 07.12. (erster regulärer Bericht nach neuer Berichtsstrategie).

## 1. Management-Zusammenfassung
Produktion läuft unverändert und gesund. Die Auslieferung W204/W248 ist geprüft, aber **noch nicht freigabereif**. In der Nacht lief praktisch keine Entwicklung: Kontingent erschöpft, Arbeitstakt zum Sparen abgeschaltet.

## 2. Ergebnisse
- Endprüfung der Lieferlinie (Commit `ac344e3b`) abgeschlossen (Punkt 5).
- API-Überbrückung getestet (Sonnet, Opus), lokale Obergrenze 190 USD, Einstellungen für eine native API-Sitzung angelegt (unerprobt).
- Werkzeug-Roadmap um den Prüfauftrag externe Werkzeuge ergänzt (vorgemerkt, nichts geprüft).
- W251 geprüft (integrierbar), noch nicht integriert.

## 3. Produktive Auslieferungen
Keine. Produktion `centric-dp:5b70b60a`, healthy; Website und Anwendung antworten mit 200.

## 4. Sicherheit und Datenschutz
Keine neuen Befunde. Offen: unbelegte Aussagen auf der Live-Website (siehe WEB-1).

## 5. Tests
Lint, Typen, Build grün; Datenverträglichkeit in vier Profilen ohne Fehlschlag (je 2 bekannte Rückweg-Risiken).
Vitest 21 049 bestanden, 1 fehlgeschlagen (Zeitgrenze `w131`, einzeln je 3x grün; Last nur vermutet).
Browser 496 bestanden, **5 fehlgeschlagen**, 1 399 übersprungen oder nicht gelaufen. Alle 5 scheitern auch auf dem Produktionsstand; drei Ursachen nur vermutet (Netzabschottung), zwei ungeklärt.
Nicht gelaufen: Sammelprüfung, Schalterlauf, Echtserver, Node 22/Image.

## 6. Entwicklungs- und Produktionsstand
- Geprüft, nicht ausgeliefert: Lieferlinie W204/W245/W248; Website-Korrektur (`9dcf6ae1`).
- Integriert, nicht ausgeliefert: Sammel f (`f11e25a1`).
- Geprüft, nicht integriert: `w248c/acc45`, W251, W247 (wartet auf W247-1).

## 7. Kontingent und Kosten
Abo-Woche 100 %, Reset heute 13:00. API verbraucht 0,0066 von 190 USD. Stand des Zusatzguthabens von hier nicht messbar; am 07.12. hoher Tokenverbrauch durch parallele Agenten.

## 8. Probleme und Risiken
- Kein automatischer Wechsel auf API; voller API-Betrieb braucht Neustart am Lenovo, ohne Remote Control.
- Berichtsaufträge gelten nur für die laufende Sitzung.
- Freigabegrenze für Auslieferungen ist technisch noch nicht erzwungen (E-DEPLOY).

## 9. Offene Betreiberentscheidungen
| Kennung | Empfehlung | Alternative und Folge |
|---|---|---|
| WEB-1 | kleine geprüfte Korrektur jetzt, Weiteres danach | gemeinsame neue Lieferung; falsche Angaben bleiben länger online |
| Website-Freigabe | Commit `9dcf6ae1` freigeben und per Termius ausliefern | warten; Aussagen bleiben |
| W204-Image | noch nicht entscheiden, Freigabebericht folgt | – |
| W247-1 | ja (eine Zeile `deploy/haertung-soll.json`) | nein: Testisolation bleibt unintegriert |
| Neustart Claude Code | nach dem Reset | ohne Neustart keine Messung der Werkzeugbereinigung |
| E-DEPLOY-Paket | nach Review der Zweige | bis dahin Freigabegrenze nur Selbstbindung |
| BD-4 (mit BD-2/3/6) | Zählregeln der Wochenhöchstzeit festlegen | bis dahin nur Erfassung |

Weitere ältere Punkte stehen unverändert in der lokalen Entscheidungsliste.

## 10. Nächste Schritte (Vormittag)
Wegen des Kontingents nur Sparbetrieb. Ab 13:00: Wiederanlauf, die 5 Browserfälle klären, restliche Prüfläufe, Image, Startprobe, Sicherung/Wiederherstellung, Freigabebericht; Sammelintegration; Arbeitstakt neu anlegen; danach SkillSpector.

## 11. Gesamtfortschritt
Keine belastbare Prozentzahl. Kritischer Pfad: W204-Nachweise, dann deine Freigabe. Eine Terminprognose gebe ich erst nach geklärten Browserfällen.
