# CENTRIC – Fortschrittsbericht 04.12.2026, 09:00

- Sollzeit: 09:00 MEZ · Istzeit: ~08:50 MEZ (vorgezogen geschrieben, Push vor 09:00)
- Zeitraum: 07:00–09:00 MEZ (nach dem Morgenbericht 0700)

## 1. Kurzfassung
- **E-8 ist bereit für dich.** Die beiden Dateien liegen auf dem VPS, die Prüfsummen sind abgeglichen. Den Start gebe ich frei, sobald das neue App-Bild läuft (Abschnitt 5).
- Die Paketbeschreibungen sind an den tatsächlichen Umfang angepasst (Nr. 13). Sie sind im Hauptstand und noch nicht live; die Auslieferung folgt nach dem laufenden Volllauf.
- **S7 nach Nr. 8** ist umgesetzt, zweimal von Opus geprüft und ausgeschaltet im Hauptstand. In der Produktion ändert sich heute nichts.
- **E7-W nach Nr. 1:** Die Opus-Prüfung fand einen hohen Befund, er ist behoben. Die Nachprüfung empfiehlt die Integration (ausgeschaltet), vorher folgt noch eine kleine Nacharbeit.
- SMTP ist geklärt (AUTH 235, siehe Nachtrag im Bericht 0700). Die Sicherungsskripte auf dem VPS sind abgeglichen (06:47 UTC).
- Den Leerlauf aus der Nacht gab es nicht mehr: Seit 07:00 waren durchgehend zwei Agenten aktiv.

## 2. Produktion
- Live ist `centric-dp:73cb0ceb`, healthy seit 02:11 MEZ. `/gesund` antwortet mit 200.
- Die Staging-Instanz ist healthy. Die Platte ist zu 12 % belegt, die Last ist minimal.
- Seit 07:00 gab es keine Umstellung. Kein Schalter wurde geändert, keine Rückwegkopie gelöscht.

## 3. Ergebnisse 07:00–09:00
| Thema | Ergebnis | Prüfung |
|---|---|---|
| Paketbeschreibungen (W44, Nr. 13) | Website, `preise.json`, Paketliste und Handbuch zeigen nur noch den tatsächlichen Umfang. Bei Sicherheit sind keine Funktionen mehr angekündigt, die nicht verfügbar sind (Geofence entfernt). | Volllauf 763/763 grün |
| E-8 Review-Korrekturen (W45) | M1 und L1–L4 behoben. Opus-Nachprüfung: „Bereitstellen: ja“. Beide Doku-Hinweise sind eingearbeitet (5a1dca7b). | Volllauf grün, Doku-Prüfungen grün |
| Instabiler Test `intelligence-gateway-kern` | Unter Last rissen 250 ms Vorgabefrist, die Testfristen sind angehoben. Assertions und Zeitüberschreitungs-Tests sind unverändert. Das betrifft vermutlich auch den Vermerk zu `intelligence-*` in CLAUDE.md, W48 prüft die übrigen zehn Dateien. | einzeln 3×, Volllauf grün |
| S7 Lohnfreigaben (W47, Nr. 8) | Allgemeiner Ausnahmeweg ohne zweite Freigabe entfernt (409). Neuer Ausnahmeweg nur bei gesetzlichem Anlass, genau einer Leitung, Begründung, Protokoll und ohne eigene Zeilen. Standard über einen Stichtag, der festgeschrieben wird und nicht rückwirkend gilt. | 2 Opus-Reviews; Nachprüfung „integrieren: ja“; Test s7-nr8 17/17 |
| E7-W Rückruf (W46, Nr. 1) | Gefunden: HOCH, das Vier-Augen-Prinzip fiel über den Vertretungscode auf eine Person; MITTEL, Benennen war ohne Personenbindung möglich. Beides behoben. Nachprüfung: keine Selbstfreigabe mehr. | 2 Opus-Reviews; 2185 Tests der betroffenen Gruppen |
| E-8 auf dem VPS | `~/zugaenge-erneuern.py` (7d63626f…) und `~/zugaenge-kontrolle.mjs` (aef7f09e…) abgelegt, mit `~/E8-SHA256SUMS` und `~/E8-HERKUNFT`. Alte Fassung und `verwalter-erneuern.py` liegen in `~/e8-beiseite-20261204T074124Z/`, nicht gelöscht. | sha256 vor Ort |

## 4. Agenten und Ressourcen
- Aktiv sind höchstens zwei Agenten:
  - W46, Nacharbeit E7-W;
  - W48 (Fortsetzung von W47), Intelligence-Testfristen, danach P18 Nr. 4.
- Opus kam nur für die vier gezielten Reviews zum Einsatz.
- Lenovo: Last etwa 6, Speicher 41 GB frei.
- Token 07:00–09:00 MEZ:

| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet | 757 | 0,69 M | 156 M | 2,3 M |
| Opus | 150 | 0,13 M | 18 M | 1,1 M |

## 5. Nächste Schritte
1. Volllauf nach dem Merge von S7 abwarten. Danach das App-Bild mit den Paketbeschreibungen bauen, auf einer Kopie erproben, umstellen und live prüfen.
2. Danach melde ich im Chat, dass du mit E-8 beginnen kannst, nach dem Blatt `docs/acc45/E8-ZUGANGSERNEUERUNG-ABLAUF.md` (Termius, tmux, Authenticator-App). Danach entferne ich `CENTRIC_ADMIN` und prüfe.
3. E7-W nach der Nacharbeit integrieren, ausgeschaltet.
4. Warteschlange: P18-13 E2E (Nr. 3), P18-11 (a), wcag-matrix CI, S-6 mit Schlüsselverwahrung, Widerrufbuch-Sicherung.

## 6. Für dich zu entscheiden (neu)
1. **S7: Betrieb mit nur einer Leitung.** Ab dem Stichtag kann ein solcher Betrieb den ersten Lohnexport nicht mehr allein bestätigen, bis eine zweite Leitung eingerichtet ist. Das folgt nach Opus wörtlich aus Nr. 8, ist aber hart. Vorschlag: so bestätigen, die Betriebe mindestens einen Monat vorher ankündigen, Stichtag frühestens 2027-02. Bitte Ja/Nein und den Stichtag.
2. **E7-W: Betrieb mit nur einer Leitung.** Dort kann niemand die erste Benennung gegenzeichnen, also bleibt der Vertretungsweg dort gesperrt. Es bleibt nur der Betreiberweg. Vorschlag: so lassen, denn jeder andere Weg wäre eine Selbstfreigabe.
3. **Widerrufbuch-Sicherung** (Voraussetzung für Z10 nach Nr. 2): Auf dem VPS ist sie nicht eingerichtet. Sie braucht ein eigenes restic-Repository mit eigenem Passwort. Vorschlag: Ich bereite alles vor, das Passwort legst du selbst an, nach dem kurzen Ablauf, den ich mit S-6 vorlege.
4. **Klinik-Paket:** Der Hinweis „Klinik enthält Pflege ohne Doppelberechnung“ (`stufen.js:72`) ist irreführend, denn Klinik allein enthält die Pflegemodule nicht. Vorschlag: Ich korrigiere den Text, am Umfang ändere ich nichts.
5. **Gültigkeit des Verwalterschlüssels:** Im Code sind es 365 Tage, im Handbuch 90. Vorschlag: 90 Tage im Code, wirksam ab der nächsten Ausstellung.

## 7. Offene Übermittlungen (Nr. 14)
Unverändert. Es fehlen:
- der Rest von Teil D Nr. 20 und alles danach (Preise und Intelligence);
- der Rest von Abschnitt 9 und alles danach (Abschluss).
