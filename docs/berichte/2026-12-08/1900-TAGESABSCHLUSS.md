🔴 BETREIBERENTSCHEIDUNG ERFORDERLICH

# Tagesabschlussbericht Dienstag, 08.12.2026, 19:00 (seit 13:00, mit Tagesbilanz)

## 1. Management-Zusammenfassung
Zwei Website-Auslieferungen produktiv abgenommen, die offene Sammelintegration abgeschlossen, das nächste Anwendungs-Image gebaut und erprobt (wartet auf Freigabe), die Rechtstexte-Aufarbeitung (RECHT-1) begonnen und der abgesicherte Auslieferungsweg (E-DEPLOY) weitgehend gebaut, aber noch nicht erprobt oder installiert. Der Verbrauch liegt über dem Korridor.

## 2. Offene Betreiberentscheidungen und persönliche Handlungen
**W204-REL – neues Anwendungs-Image ausliefern** (offen, vorrangig)
- Sachverhalt: `centric-dp:99163582`, Digest `sha256:29b153a07688695af20c3f1a091dc4ac1a0ca65d1fa9c555bd9d0704fad93464`; grundsätzlich befürwortet, die ausdrückliche Freigabe fehlt.
- Optionen: ausliefern (Korrekturen kommen an; Rückweg mit bekannten, beschriebenen Einschränkungen) oder warten (Produktion bleibt unverändert).
- Empfehlung: ausliefern. Die Entwicklung führt Sicherung, Wechsel, Kontrollen, Rückweg und Dokumentation selbst aus; kein Termius nötig.
- Antwort: „W204-REL ja“.

**W247-2 – Prüfisolation integrieren** (offen, nicht dringend)
- Sachverhalt: Zusätzlich zur genehmigten Zeile muss die daraus erzeugte Datei `deploy/inventur-konsole.sh` neu gebaut werden (eine Zeile; neuer Prüfsummen-Sollwert in der Anleitung).
- Optionen: zustimmen (W247 kommt in die Linie) oder ablehnen (bleibt außerhalb; anderer Zuschnitt nötig).
- Empfehlung: zustimmen. Ohne Antwort läuft alles andere weiter. Antwort: „W247-2 ja“.

**RECHT-1 – Angaben, die nur du hast** (offen): zehn Punkte in der übergebenen Liste (lokal, vertraulich). Zuerst: Sicherungsplan beim Anbieter, Vertrag zur Auftragsverarbeitung, ob echte Beschäftigtendaten verarbeitet werden.

**BETRIEB-1 – Sicherungsweg belegen** (offen, wichtig): Betriebsrisiko, Einzelheiten vertraulich. Bitte im Anbieter-Kundenbereich Schutzplan, letzte erfolgreiche Sicherung, Speicherort und Aufbewahrung nachsehen.

**WZ-1 – Prüfwerkzeug SkillSpector abgeschottet erproben** (offen, nicht dringend): Ja = zusätzliche Prüfung in einem Container ohne Netz; Nein = nur dessen Regelkategorien als Checkliste. Empfehlung: ja. Antwort: „WZ-1 ja/nein“.

**Gebündelt, erst mit dem Einrichtungspaket E-DEPLOY** (noch nichts zu tun): Schlüsselrolle des Entwicklungsrechners, Pflichtprüfung durch Code-Eigentümer, Zuschnitt der Pull Requests, Serverzustand (Bestandsprüfung oder Neuaufsetzen), Umgang mit dem Administratorzugang, Übertragungsweg der Auslieferungsschlüssel, eine eingeschränkte zweite GitHub-Identität. Empfehlungen liegen vor.

**Später:** Bestätigung zweier Löschregeln und Umgang mit Push-Benachrichtigungen bis zur rechtlichen Klärung (Vorlagen vorbereitet); BD-4 (Berechnung der Wochenhöchstarbeitszeit; bis dahin wird sie nur erfasst).

**Persönliche Handlungen, nicht dringend:** mobile Push-Benachrichtigung in den Einstellungen aktivieren; beim geplanten Neustart eine Sitzung mit `claude --advisor opus` starten (Erprobung am E-DEPLOY-Installer).

## 3. Fortschritt seit 13:00
- WEB-2 (14:56) und WEB-3 (16:45) ausgeliefert und abgenommen, jeweils mit unabhängiger Gegenprobe (26 von 26 Dateien).
- RECHT-1: Abgleich von Rechtstexten und Programmverhalten (22 Befunde), Website-Teil veröffentlicht; Anwendungsteil und eine technische Maßnahme lokal vorbereitet. Rechtliche Prüfung offen.
- W204/W248: Leistungsrückgang beim Speichern gefunden und behoben; Endprüfung, Image, Startprobe, Rückweg- und Wiederherstellungsprobe, abgesichertes Auslieferungsskript.
- Sammelintegration `3d49dacd` (18:36).
- E-DEPLOY: Ausführer, Website-Weg, Freigabe-Workflows und Installer, mehrere Reviewrunden.
- Arbeitsweise, Modellverteilung und Werkzeug-Ergänzungen in den Projektregeln verankert.

## 4. Pakete
| Stand | Pakete |
|---|---|
| ausgeliefert und produktiv abgenommen | WEB-2, WEB-3 |
| integriert | W251, W248c, Lieferlinie W204/W245/W248, Website-Korrekturen, Abhängigkeitsupdate `cross-spawn` |
| geprüft, wartet auf Freigabe | W204-REL |
| implementiert, lokal geprüft | E-DEPLOY AP0–AP6, RECHT-1-Anwendungsteil |
| zurückgestellt | W247 (W247-2) |
| vorbereitet | RECHT-1-Prüfpaket für die externe Rechtsprüfung (Teile), RECHT-1b |

## 5. Produktive Auslieferungen
Nur die Website: WEB-2 (`69705b07`) und WEB-3 (`91a36328`, Fassung und Rückwegstempel `20261208T154528104757584Z-688373`). Die Anwendung ist unverändert (`centric-dp:5b70b60a`).

## 6. Sicherheit und Datenschutz
Falsche öffentliche Angaben zur Datenverarbeitung wurden berichtigt. GitHub: Geheimnis- und Push-Schutz aktiv. Eine Abhängigkeit mit Warnmeldungen ist in der Entwicklungslinie angehoben (nicht im Laufzeitbild). Offene Punkte werden bis zur Behebung nicht öffentlich beschrieben. Kein Hinweis auf einen Sicherheitsvorfall.

## 7. Tests und unabhängige Reviews
- W204-Kandidat: 21 068 Vitest-Tests, Sammelprüfung und Datenverträglichkeit bestanden; Browser 499 bestanden, 1 Fehlschlag aus dem Testaufbau (Datei einzeln 10/10).
- Integration: alle Stufen grün; Vorlauf 22 188 Tests, 0 rot.
- Website: 203 Tests und 31 Browsertests.
- E-DEPLOY: zuletzt 618 Tests, nur gegen Attrappen.
- Unabhängige Reviews vor allem mit Opus; sie fanden unter anderem zwei schwere Lücken im neuen Installer, bevor irgendetwas installiert war.

## 8. Fehlschläge, Fehler, Rückschritte
- Drei Integrationsläufe waren nötig: geschützte Pfade (korrekt angehalten), veraltete erzeugte Datei (führte zu W247-2), veralteter Vergleichswert nach einer berichtigten Textzeile (Ursache belegt, Rechte unberührt).
- Mein Fehler: Ich habe dir für die Anwendung Termius vorgeschlagen, obwohl der bewährte Weg ohne dich genügt.
- Leistungsrückgang zunächst fälschlich als Last gedeutet.
- Testerwartungen verlangten an zwei Stellen Aussagen, die nicht belegt waren.
- Ein Agent hat versehentlich einen älteren lokalen Commit verändert und wiederhergestellt (geprüft: Inhalt erhalten).
- GitHub-Prüfungen der Lieferlinie nicht grün (Gründe in der Freigabevorlage).

## 9. Entwicklungs- und Produktionsstand
Entwicklung `acc45/steuerung-archiv` `8fa14edb`. Produktion: Anwendung `5b70b60a`, Website WEB-3. E-DEPLOY nur lokal.

## 10. Blockaden und Risiken
W204-REL ohne Freigabe; BETRIEB-1; rechtliche Prüfung noch nicht beauftragt (bis dahin Empfehlung: keine neuen Kunden mit echten Beschäftigtendaten); E-DEPLOY ohne echte Erprobung; vor der nächsten App-Auslieferung aus der Entwicklungslinie sind Folgepunkte aus dem Integrationsreview zu bearbeiten; Berichts- und Arbeitstermine laufen nur in dieser Sitzung.

## 11. Werkzeuge und Nutzen
Playwright und Vitest (Abnahme; Browsertest deckte eine unbelegte Zusage auf), ESLint und ShellCheck (E-DEPLOY, Skripte), Haiku für die Auswertung eines großen Testprotokolls und das Lesen der Advisor-Dokumentation (beides brauchbar). Serena wurde nicht benötigt, Graphify nicht eingesetzt. Neu vorgemerkt: Playwright CLI/MCP, Firecrawl, PostHog, Perplexity, Composio; nichts davon installiert.

## 12. Kontingent, Ressourcen, Kosten
- Woche: 4 % verbraucht, 96 % Rest; Reset Di 15.12. 13:00 (162 h).
- Seit 13:00: rund 4 Prozentpunkte (um 13:00 lag nach dem Reset noch keine Messung vor).
- Rate 0,69 %/h, Prognose 115 % bei Reset, Erschöpfung etwa Mo 14.12. nachmittags; Prognosesicherheit mittel bei nur 6 h Daten.
- Agenten: viele, überwiegend kurze Läufe mit Sonnet und Opus, vereinzelt Haiku; nicht exakt gezählt.
- API: 0,0066 von 190 USD, Modus Abonnement; keine Käufe.
- **Status: oberhalb – Anpassung erforderlich.** Anpassung: abends und nachts höchstens ein bis zwei Agenten, keine doppelten Reviews, lange Läufe ohne Zwischenabfragen. Reserve 10–15 % wird gehalten.
- Wirkung der Modellverteilung: noch nicht belastbar messbar (erst wenige Stunden).

## 13. Nächste Schritte
Nacht, ohne dich: E-DEPLOY-Erprobung (AP7) vorbereiten, Folgepunkte aus dem Integrationsreview, Unterlagen zur neuen Datenart und Prüfpaket RECHT-1, soweit der Verbrauch es zulässt. Nach „W204-REL ja“: Auslieferung (nicht rund um die nächtliche Sicherung).

## 14. Gesamtfortschritt und Prognosen
Kritischer Pfad heute: W204-REL (eine Antwort), dann E-DEPLOY bis zur Einrichtung, parallel Rechtsprüfung. E-DEPLOY: Erprobung und Anleitung in den nächsten Tagen erreichbar; die Einrichtung hängt von deinen Entscheidungen ab. Ein Fertigstellungsgrad in Prozent wäre derzeit nicht seriös.
