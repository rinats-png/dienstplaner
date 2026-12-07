# E-DEPLOY-1: Technisch erzwungene Deploy-Freigabe (Vorlage 07.12.2026, Entscheidung offen)

## Ausgangslage (07.12. geprüft)
- Der Agent pusht mit dem GitHub-Konto des Betreibers (`rinats-png`, Adminrechte). Er könnte Rulesets ändern; `acc45/steuerung-archiv` hat keine.
- Der Agent meldet sich auf dem VPS als `admin` an. `admin` ist in der Gruppe `docker` (faktisch Root), `sudo` verlangt ein Passwort.
- Folge: Jede Prüfung in Repository oder Skript ist nur eine Selbstverpflichtung. Sie schützt gegen Versehen, nicht gegen Fehlverhalten, Fehlbedienung oder eingeschleuste Anweisungen. Das Opus-Review (W226, Befund 1) deckt nur den Skriptweg ab; der direkte SSH-Weg daneben wiegt schwerer.

## Optionen
| | Inhalt | Bewertung |
|---|---|---|
| A | Freigabe über geschützten Zweig oder GitHub-Environment, Auslieferung durch GitHub Actions | bequem am Telefon; wirkt nur mit eigener Agentenkennung ohne Adminrechte; Environment-Prüfer bei privaten Repositories je nach Tarif nicht verfügbar (vor Wahl prüfen); VPS-Schlüssel liegt bei GitHub |
| **B (Empfehlung)** | Freigabetor auf dem VPS mit signierter Freigabe des Betreibers | keine Zusatzkosten, Durchsetzung dort, wo geschaltet wird |
| C | wie heute plus Skriptprüfungen | keine technische Durchsetzung |

## Empfehlung B
1. **Agentenzugang beschneiden:** eigener VPS-Benutzer ohne `docker`/`sudo`; SSH-Schlüssel mit erzwungenem Befehl. Erlaubt nur: Status, Vorprüfung, Ausliefern, Rückweg, geschwärzte Logs. Der `admin`-Schlüssel verschwindet vom Entwicklungsrechner.
2. **Tor gehört root:** Skripte, Sperrliste, öffentlicher Schlüssel und Protokoll sind für den Agenten nicht schreibbar.
3. **Freigabe signiert** (`ssh-keygen -Y sign`, privater Schlüssel nur beim Betreiber, nie auf dem Entwicklungsrechner): Commit, Prüfsumme des Quellarchivs, gültig höchstens 72 h, laufende Nummer (einmalig, kein Zurücksetzen auf Älteres).
4. **Tor prüft und handelt selbst:** Signatur, Frist, Nummer, Sperrliste, Prüfsumme; dann Bau, Probe, Sicherung, Wiederherstellungsprobe, Wechsel, Nachprüfung, automatischer Rückweg. Rückweg auf den unmittelbar vorigen Stand ohne neue Freigabe.
5. **GitHub:** eigene Agentenkennung ohne Adminrechte.
6. **Abnahme ohne Betreibergeheimnisse:** Die Modulprüfung (106 Prüfungen) läuft vor dem Wechsel gegen das neue Bild in einem netzlosen Container mit leerer Ablage und Wegwerf-Verwalterschlüssel (das Werkzeug erlaubt das nur lokal). Nach dem Wechsel Rauchprüfung über öffentliche und Demo-Wege. Der Verwalterschlüssel der Produktion bleibt beim Betreiber.
7. **Stufe 2 (später):** signierte Dauerregel mit Grenzen (z. B. 7 Tage, grüner Volllauf, nicht bei Änderungen an Anmeldung, Rechten, Datenformat) für Auslieferungen ohne Einzelfreigabe.

## Aufwand und Folgen
- Agent: Tor, Tests, Review; grob 1 bis 2 Arbeitstage. Betreiber: einmalig etwa 45 Minuten (Signaturschlüssel, Benutzer, Schlüsseltausch; braucht Root).
- Grenzen: Die Signatur schützt, **was** ausgeliefert wird, nicht die Qualität des Inhalts; unabhängiges Review bleibt. Wer blind signiert, hebt den Schutz auf.
- Ohne Entscheidung: kein autonomer Produktionseinsatz; Auslieferungen wie heute mit ausdrücklicher Freigabe im Gespräch. E-8 bleibt offen (Auflage „Nachweis autonomer Deploymentfähigkeit“).
