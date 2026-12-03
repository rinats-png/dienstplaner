# CENTRIC – Fortschrittsbericht 03.12.2026, 16:17 MEZ (Cron d8d6b32c)

Sollzeit 16:17 MEZ · Istzeit 16:17 MEZ · Zeitraum seit `1417-FORTSCHRITT.md` (14:17–16:17 MEZ), erster Zeitraum im kontingentoptimierten Betrieb.
Grundlage: `werkzeug/kennzahlen.mjs`, git-Historie `acc45/steuerung-archiv`, Worker-Rückmeldungen, Messung auf dem Lenovo und per SSH (centric-vps), Tokenauswertung der Sitzungsprotokolle.

## Kurz

- **Produktion:** `centric-dp:fff3cbf8` live seit 15:22 MEZ, healthy. Live-Prüfung durch W1: 5/5 bestanden. Sicherung außer Haus vor und nach der Umstellung erfolgreich. Rückweg: `.vor-20261203T142106Z`, ALT in `~/letzte-umstellung.txt`.
- **Neu live gegenüber ba1ceff:**
  - Preise P-1 bis P-7 in App und Betreiberkonsole, jeder Betrag mit Stufenkennzeichnung;
  - die Leitung bekommt keine Tarifkopie mehr;
  - Löschregeln bestätigt/vorläufig, Spur datensparsam;
  - Deploy-Altersgrenze der Sicherung;
  - Freigabeleiste ohne „durch null“, IME-sichere Enter-Taste an 6 Stellen;
  - M-15/M-16;
  - Löschbuch und zweite Lohnfreigabe: dunkel.
- **Website:** Paket gebaut und geprüft (26 Dateien = DIST-SHA256). Die Auslieferung braucht dein `sudo` (ein Befehl, siehe unten).
- **Gesamtfortschritt:** 77,1 % (unverändert). `funktionen.json` ist auf die neue Version noch nicht nachgezogen; die neuen Live-Prüfungen werden dort im nächsten Zeitraum eingetragen.
- **Verbrauch:** Die Ausgabetokens je Stunde sind nach der Umstellung um mehr als 95 % gefallen (Tabelle in Abschnitt 6).

## 1. Funktionen: entwickelt, live, live geprüft

127 Funktionen:

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 104 | 23 | 0 |
| live | 92 | 25 | 10 |
| live geprüft | 42 | 31 | 54 |

Blockiert 66 (Betreiber/extern 12, entschieden in Umsetzung 35, intern 19), fehlerhaft 0. Stand der Kennzahlen: ba1ceff. Die Live-Prüfung von fff3cbf8 (Preise mit Kennzeichnung, I-1, Freigabeleiste, Schnellsuche) ist noch nicht in die Kennzahlen eingetragen.

**In diesem Zeitraum fertig:**
- **Deploy-Block** zusammengeführt (W12, W5, W7 ohne I-10, W3 mit W9, W11). Volllauf 740/740 Dateien, 19 424 Tests, Typen 0, Lint sauber.
- **Review (frisch, Opus, nur Diff):** keine High, 1 Medium (M1: Klarname des Verwalters in der Spur bei „nicht prüfbar“), vor dem Deploy behoben. 4 Low gehen nach dem Deploy an einen frischen Worker; keiner wirkt heute live.
- **Tarifkopie** gegen die Altversion, nur lesend im neuen Image ohne Netz: keine Abweichung, alle 3 Betriebe rechnen mit der Altversion.
- **W3:** IME-sichere Enter-Taste (c64489f2, 9b92f4db), Freigabeleiste (de31c56b), Lohnhinweise (6282d98f).
- **W7 I-10 (aae7c59b):** nicht übernommen; E-13 von W8 setzt dieselbe Regel schon ohne Schalter um.
- **W11b E7-W:** Vertretung bei nur einer Leitung (origin/w11/e7w), dunkel, 47 Tests. Noch nicht integriert: Review und Volllauf stehen aus.
- **W12:** fast-check-Eigenschaftstests für die Preisberechnung (b72fea87).

## 2. Gesamtfortschritt und Berechnung

77,1 %. Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft. Funktionsfortschritt 74,6 %, Design 83,8 %.

## 3. Prognose

Unverändert 05.–12.12.2026 für die entschiedenen Punkte. Im Sparbetrieb gehen weniger Punkte parallel; vorrangig sind live-wirksame Abschlüsse statt neuer dunkler Funktionen.

## 4. Design

47/47 umgesetzt, 12 deckungsgleich, 25 geringe Abweichung, 4 Abweichung, 6 nicht vergleichbar (83,8 %). Neu aus der Live-Prüfung (kosmetisch): Der Stufenhinweis an den Standortzuschlägen ist so groß und fett wie der Betrag und bricht unter der Summe um.

## 5. Externe Werkzeuge

| Werkzeug | Status | Tatsächlicher Einsatz | Gemessener Nutzen | Weiteres Vorgehen |
|---|---|---|---|---|
| Modern Web Guidance 1.0.3 | tatsächlich eingesetzt | Feste Version, lokal. Telemetrie per Startbefehl aus; die Suche läuft ohne Netz. Legacy-Scan: `src` 37 Treffer, `website` 0, `server/lib` 31. | 1 echter Fehler (Enter ohne IME-Prüfung) gefunden. Er war an 2 gemeldeten und 4 weiteren Stellen vorhanden; alle 6 sind behoben, mit Tests, und live. Die übrigen Treffer sind nur Stil und bewusst nicht geändert. | `search`/`retrieve` bei UI-Aufgaben; Scan nach UI-Blöcken |
| Graphify | dauerhaft übernommen | Codegraph `server/` | Wirkungsnachweise mit 1 Aufruf | Update nach Merge-Blöcken |
| RTK | tatsächlich eingesetzt | git log/status | −71 % / −77 % Bytes | weiter für git |
| Repomix | tatsächlich eingesetzt | Brief für W11b (E7-W) | −55 % Bytes | für frische Briefs |
| dependency-cruiser | tatsächlich eingesetzt | `src` geprüft | 0 Verstöße | nach Dienstag Zyklen |
| fast-check | tatsächlich eingesetzt | Preis-Eigenschaftstests (W12) | Eigenschaften mit festem Seed, im Volllauf grün | Lohn/Zeit bei anstehender Arbeit |
| Elephant-Goldfish (Methode) | dauerhaft übernommen | 1 frischer Reviewer, nur Diff | 133 s, 24 Werkzeugaufrufe; 1 Medium gefunden und vor dem Deploy behoben | für jeden Deploy-Block |
| Playwright/axe | dauerhaft (Bestand) | W1 Live-Prüfung | 5/5 | – |
| ccusage (eigene Auswertung) | dauerhaft übernommen | Stundenwerte unten | – | – |
| Context Mode, Serena, Ponytail/ECC-Plugins | geprüft | Erst ab dem nächsten Sitzungsstart wirksam | – | Projekt-Aktivierung beim nächsten Start |
| Claude-Mem | begründet verworfen (vorerst) | – | – | Beobachter kostet Kontingent |
| GitNexus | begründet verworfen | – | – | Lizenz |
| Übrige (MSW, Promptfoo, Designwerkzeuge, Storybook …) | noch nicht geprüft / geprüft | – | – | nach Dienstag, siehe `docs/acc45/WERKZEUGE-2026-12-03.md` |

## 6. Ressourcen, Workerzahl, Modelle, Verbrauch

**Lenovo (16:17):**
- Last 0,50, RAM 1,9 von 48 GB, Swap 0, I/O ruhig, Platte 2 %.
- Kein Test- oder Browserprozess läuft; es gibt 36 ruhende Shell-Hüllen früherer Hintergrundbefehle, zusammen etwa 130 MB.

**VPS:**
- Last 0,08, RAM 1,5 von 7,9 GB, Platte 11 %.
- `centric-dp-web` und Staging healthy.

**Worker:** Im Moment arbeitet keiner. W1 (Live-Prüfung), W3, W7 und W11b haben abgeschlossen und sind pausiert; das Opus-Review ist beendet. Die Höchstgrenze bleibt 6 Sonnet-Entwicklungsworker, 1 gezielter Opus-Reviewer und der Koordinator; sie wird bewusst nicht ausgeschöpft.

**Verbrauch je Stunde, gemessen** (Sitzungsprotokolle, dedupliziert nach Nachrichten- und Anfrage-ID, alle Agenten, UTC):

| Stunde (UTC) | Anfragen S/O | Ausgabe | Cache geschrieben | Cache gelesen |
|---|---|---|---|---|
| 10 (vorher) | 1 581 / 1 195 | 2,08 M | 10,4 M | 669 M |
| 11 (vorher) | 1 716 / 1 678 | 2,53 M | 13,6 M | 797 M |
| 12 (vorher) | 1 173 / 1 173 | 1,85 M | 10,8 M | 574 M |
| 13 (Übergang: Merge-Block, Review) | 1 164 / 733 | 1,48 M | 7,5 M | 452 M |
| 14 (nachher: Deploy) | 68 / 0 | 0,03 M | 0,3 M | 15 M |
| 15 (nachher, bis 15:17) | 3 / 0 | 0,001 M | 0,0 M | 1 M |

- **Vorher (10–12 UTC):** Schnitt 2,15 M Ausgabe, 11,6 M Cache geschrieben und 680 M Cache gelesen je Stunde. Opus hatte rund 45 % der Anfragen.
- **Nachher (14 UTC):** 0,03 M Ausgabe, 0,3 M Cache geschrieben und 15 M Cache gelesen; das sind jeweils rund 97–99 % weniger. Opus nur noch gezielt (1 Review, 13 UTC).
- Der Rückgang kommt vor allem aus weniger gleichzeitigen Workern und kürzeren Kontexten (Pausen, frische Briefs), nicht aus RTK. Die RTK-Einsparung betrifft einzelne git-Ausgaben und ist in der Summe nicht abtrennbar.
- **Erledigt nachher:**
  - 1 Deploy-Block mit Live-Prüfung;
  - 6 IME-Stellen;
  - 1 Review mit behobenem Medium;
  - 13 Merge-Fehler behoben.
- **Nacharbeit:** 13 Fehler nach dem Merge. Darunter Website-Lohntexte, die beim Konfliktauflösen kurz verloren gingen; vor dem Deploy bemerkt und behoben.
- **Reviewdauer:** 2 min 13 s (früher Dauer-Reviewer mit wachsendem Kontext: 10–30 min je Durchgang).

## 7. Entscheidungen des Koordinators in diesem Zeitraum

- W7 I-10 nicht integriert: doppelte Umsetzung von E-13.
- Review-Low L1–L4 nach dem Deploy: kein Live-Effekt, solange kein Paket buchbar ist und die Grundtarife nicht als buchbar gelten. L4 betrifft nur die Anzeige; gespeichert wird nur bei bewusster Auswahl.
- E7-W bleibt auf seinem Zweig, bis ein eigenes Review und ein Volllauf gelaufen sind.
- Die Website-Auslieferung braucht `sudo` mit Passwort. Das wird nicht umgangen; Paket und Befehl liegen bereit.

## Wartet auf dich

1. Website-Auslieferung in Termius:
   `cd ~/build/fff3cbf8/deploy/website && sudo -E ./website-ausliefern.sh ~/build/website-fff3cbf8/dist`
2. E7-W, nicht eilig: Soll die Vertretung über die Vertragsadresse (heute) oder per Rückruf bestätigt werden? Restrisiko: Eine einzelne Leitung mit Zugriff auf die Vertragsadresse kann sich selbst eintragen. Das wird sichtbar (Mail, 72 h Widerspruch, Protokoll), aber nicht verhindert.
3. Unverändert: Abschnitt 9 / Teil D, Acronis/Object Storage, Zugangserneuerung, Anthropic-Key/AVV, Freigabevorlage Sicherungslöschung.
