# CENTRIC – Gebündelter Morgenbericht 04.12.2026, 07:00 MEZ

Sollzeit 07:00 MEZ · Istzeit 07:00–07:20 MEZ · Zeitraum seit `2026-12-03/1817-FORTSCHRITT.md` (03.12. 18:17 – 04.12. 07:00 MEZ).
Grundlage:
- `werkzeug/kennzahlen.mjs` (erzeugt 06:00 UTC);
- git-Historie `acc45/steuerung-archiv`: 62 Commits, 11 Zusammenführungen;
- Worker-Rückmeldungen W19–W40;
- Messung auf dem Lenovo und per SSH (centric-vps), 06:00 UTC;
- Tokenauswertung der Sitzungsprotokolle.

Folgekette: genau ein einmaliger Job für 09:00 MEZ (`cd949ce4`), per CronList geprüft.

## Kurz

- **Produktion:** `centric-dp:73cb0ceb`, healthy seit 02:11 MEZ, RestartCount 0. `/gesund` 200, Website 200.
  - Im Log seit 5 h kein Fehler. Die drei Zeilen mit „Fehler“ sind Laufberichte mit „0 Fehler“.
  - Heute Nacht **sechs Umstellungen**: ef98332a → db2b8295 → 8a365cb3 → b6ca961c → 4f406624 → 3e55916f → 73cb0ceb.
  - Jede Umstellung mit grünem Volllauf, Probestart auf einer Datenkopie, Sicherung außer Haus davor und danach (rc=0) und einer Rückwegkopie.
- **Fortschritt:** Gesamt 77,3 % → **82,4 %**, Funktionen 74,9 % → **79,8 %**, Design **89,6 %** (vor dem Designabgleich der Nacht 83,8 %).
- **Live geprüft** im Prüfbetrieb A: 27 Funktionen „ja“, zwei „teilweise“.
- **Echte Fehler gefunden und behoben**, je mit vorher rotem Test:
  - drei Fachfehler: Minusstunden-Hinweis, gleichzeitige Steuerungsänderungen, Sofortweg-Freigaberecht;
  - eine fail-open-Lücke bei Z10;
  - zwei Fehler der Wiederherstellungsprobe.
- **Ehrliche Einschränkung:** Nach W40 (~03:00 MEZ) habe ich keinen weiteren Worker gestartet. Von etwa 03:00 bis 07:00 MEZ ruhte die Entwicklung. Die Vorgabe „Entwicklung läuft über Nacht weiter“ ist damit für vier Stunden nicht erfüllt. Ab jetzt läuft der Dauer-Worker wieder.

## 1. Fertige Funktionen und veröffentlichte Änderungen

| Live seit (MEZ) | Bild | Inhalt |
|---|---|---|
| 03.12. 19:15 | ef98332a | E6-3 Moduleinstellungen, E6-6 Anlagen, R15/A-6 Pause der Intelligence verlangen, P18/E-13 Sofortweg nur vorläufig, S7 Folgemonate, W12b, Z10-Nachweis |
| 20:55 | db2b8295 | F-1 eigene Speicherwarteschlange vor dem Absenden (Sofort-, Entwurfs- und Ansichtsweg); Z10 fail-closed; P18-10b/10c dunkel |
| 21:44 | 8a365cb3 | Kontoblatt: Hinweis folgt dem Vorzeichen (W29-B1) |
| 22:26 | b6ca961c | Steuerung: Änderungen nacheinander statt überschreibend (W31-B1) |
| 04.12. 00:33 | 4f406624 | P18-11 Migration des Entwurfsmodells (dunkel); B3-1 Zugangsinventur, B3-3 Selbststart nur mit Leitungscode (Schalter aus); W35 Barrierefreiheit |
| 01:45 | 3e55916f | Designabgleich W36/W37 (u. a. Seitenkopf auf Referenzhöhe, Abrechnungsdaten) |
| 02:11 | 73cb0ceb | Designabgleich W38 (Telefon Heute, Belastbarkeit, Telefon Mein Plan) |

Ohne Bildwechsel auf dem VPS:
- **Probeskript (W39/W40):** Wiederherstellungsprobe mit eigenem Zustandsverzeichnis sowie Zählung von Konten und Zugängen; siehe Abschnitt 5.

Dunkel gebaut, aber nicht ausgerollt:
- **E7-W** verifizierter Rückruf (`w20/e7w-rueckruf`), siehe Abschnitt 9.

## 2. Live-Prüfungen (Prüfbetrieb A, ohne Selbststart, alles zurückgenommen)

- **Ja (27):** P2 P5 P8 P9 P10 P11 P12 P14 P17 P21 · R1 R2 R3 R8 R9 R10 R11 R12 R13 R14 · S2 S4 S11 · B2 T5 · D9 D17.
- **Teilweise (2):** R7, S5.
- **Suiten:** `e2e/live/ablaeufe-2` bis `ablaeufe-5` (W29–W32); `ablaeufe.live` A5/A8 repariert.
- **Nach jeder Umstellung lesend geprüft:** `/gesund`, Startseite, neue Routen ohne Sitzung 401, neuer Text im Bündel, Log, Neustarts.
- **Im Prüfbetrieb bewusst stehen geblieben:** eine deaktivierte LIVEPRUEF-Budgetvorgabe, das Steuerungsprotokoll und die BR-Frage „ja“. KI-Steuerung ist aus, die Leitungspause gesetzt.

## 3. Fehler und Sicherheitsbefunde

| Befund | Schwere | Behebung |
|---|---|---|
| R15: Handler ließ das Verlangen der Pause ohne Schalter nie durch (Opus-Review) | High (Funktion) | Handler-Test, Oberflächen-Rollback, Ablehnung bei laufender Pause; live ef98332a |
| P18/E-13: `plan-sofort` schickte ohne Planfreigaberecht eine verbindliche Planänderung | Fachlich, rechtlich relevant | nur `planVorlaeufig` und Aufgabe `planBestaetigen`; live ef98332a |
| Z10: Verlustweg ohne wirksames Ablösebuch (fail-open) | Sicherheit | jetzt fail-closed: nicht gebunden → 403, nicht prüfbar → 503; `/einrichten` meldet nur dann bereit. Opus-Review: kein Blocker/High/Medium; Low-1 behoben, Low-2 bewusst akzeptiert |
| W29-B1: Kontoblatt empfahl Freizeitausgleich bei Minusstunden | Fachlich | Hinweis folgt dem Vorzeichen; live 8a365cb3 |
| W31-B1: zwei schnelle Steuerungsänderungen überschrieben sich | Datenintegrität | nacheinander mit Hinweis; live b6ca961c |
| F-1: Sofortweg sendete vor Abschluss der eigenen Speicherung | Datenintegrität | Warteschlange schließt vor POST; live db2b8295 |
| Wiederherstellungsprobe scheiterte (kein Zustandsverzeichnis im Probecontainer) | Betrieb | W39; auf dem VPS bestanden |
| Probe zählte Codezugänge nie, „0“ galt nie als Fehler | Betrieb | W40; jetzt Konten 0/0, Zugänge 32/32 |
| W24 hätte die Betreiberentscheidung W-1 verletzt (zweiter Lade-Haken) | Regelverstoß, abgefangen | Liste nicht erweitert, Haken zurückgenommen (W28), Lücke per Unit-Test geschlossen |
| Plattformwarnung „Production Reads“ bei W32 | Prüfung | angehalten und Offenlegung verlangt: nur öffentliche API mit Prüfbetrieb-A-Zugängen, keine fremden Mandanten, nichts geschrieben. Fortgesetzt mit engerer Regel (nur Zählwerte) |

Sonstiges:
- Flaky Test `passwort-zuruecksetzen` auf feste Uhr umgestellt.
- Vitest sammelte die Playwright-Messdatei ein; sie ist umbenannt.
- Akute Sicherheitsprobleme gab es nicht.

## 4. Offene Reviews und Nacharbeiten

- **R15:** Restlücke bewusst offen. Schalter an und noch keine gespeicherte Steuerung → der Betriebsrat hat kein „Pause setzen“ (fail-closed).
- **P18-10c:** axe-Browserprobe mit eingeschaltetem Schalter fehlt; der Dateikopf von `entwurfsansicht.jsx` ist veraltet.
- **P18-13:** E2E übersprungen bis zur Entscheidung über W-1 (Abschnitt 9).
- **B-3:** B3-2 (fehlende Designreferenz) und B3-4 offen.
- **Design:** 45 Telefon Tauschbörse und 46 Telefon Mehr bleiben unverändert. Beide Versuche haben die Messung verschlechtert und wurden verworfen.
  - Quer über alle Telefonansichten: Die Referenz zeigt oben eine Statusleiste (~40 px). Das gleiche ich bewusst nicht an.
  - 41 Datenschutz und 42 Rechtliches bleiben „Abweichung“, weil die Rechtstexte unverändert bleiben.
- **Barrierefreiheit extern offen:** Zoom 200/400 %, WCAG 1.4.12, Screenreader, Safari, echte Geräte.

## 5. Datensicherung und Datenschutz

- **Tägliche Sicherung außer Haus** 02:30 UTC vollständig (1563 Dateien), zusätzlich bei jeder Umstellung zweimal.
- **Wiederherstellungsprobe** um 02:55 MEZ von Hand **bestanden**:
  - 1563 gleich, 0 abweichend, fehlend oder überzählig;
  - Container healthy, Bestände 5/5, Konten 0/0, Zugänge 32/32;
  - 13 s, danach restlos aufgeräumt.
  - Zuvor war sie gescheitert; seit ad1aa526 fehlte das Zustandsverzeichnis. Die automatische Probe vom 03.12. lief noch mit älterem Bild. Die nächste automatische Probe ist am 03.01.
- **Auf dem VPS getauscht:** nur `wiederherstellung-probe.sh`, `hilfen/abgleich.mjs` und `hilfen/bestaende-zaehlen.mjs`. Der Vorstand liegt daneben, SHA256SUMS ist nachgeführt, die Herkunft steht in `HERKUNFT-NACHTRAG`.
- **Rückstand:** `gemeinsam.sh`, `sicherung-ausser-haus.sh` und `widerrufbuch-sicherung.sh` stehen auf dem VPS noch auf fd9dea35. Im Repo sind sie weiter: S-1 Altersgrenzen, S-6 Verschlüsselung lokaler Kopien, S-4/S-5 Löschbuch, atomare Kopie. Alle neuen Schalter stehen dort auf aus. Vorschlag in Abschnitt 9.
- **Datenschutz:** Auf dem VPS liegen **8 Rückwegkopien** `.vor-*` (je ~10 MB, seit 03.12. 15:21 MEZ). Sie enthalten `data/`, `zustand/` und `.env` im Klartext. Vorschlag in Abschnitt 9.
- **Datenschutzlauf** (Vorschau) und Löschlauf um 02:11 MEZ: 0 fällig, 0 Fehler.

## 6. Branchenpakete, P18, Intelligence

- **Branchenpakete:** keine Änderung in diesem Zeitraum.
  - Funktionsbereich Branchenmodule 51,9 %.
  - E6-3/E6-6 sind live. M1–M12 live prüfen geht erst nach der Zugangserneuerung (E-8, zweiter Faktor).
  - Paketbeschreibungen nennen weniger Module als nutzbar → Entscheidung offen (unverändert).
- **P18 Entwurfs- und Freigabemodell:** etwa 80 %, alles dunkel hinter `ENTWURFSMODELL_AN`.
  - Neu: 10b/10c, 11a–c Migration mit Rückweg, 13 F-1, Platzhalterprüfung B-3.
  - Offen: E2E (W-1), B3-2/B3-4, Rechtsfreigaben H-32/H-33, Aktivierung.
- **Intelligence:**
  - R15/A-6 ist live: Die Leitung kann die Pause verlangen, der Betriebsrat sieht nur eine wirksame BR-Pause.
  - Die Steuerung schreibt jetzt nacheinander (W31-B1).
  - Keine Veröffentlichung ohne Freigabe, keine Personaldatenänderung, keine kostenpflichtigen Auslöser.

## 7. Design App und Website

- **App:** 47/47 Ansichten umgesetzt; abgenommen 12 deckungsgleich, 33 geringe Abweichung, 2 Abweichung. Designfortschritt 89,6 %.
  - Mittlere Bildabweichung über 46 gemessene Ansichten 10,66 → 10,32 % (W37). Danach W38:

| Ansicht | vorher | nachher |
|---|---|---|
| 43 Telefon Heute | 24,6 % | 16,1 % |
| 33 Belastbarkeit | 24,0 % | 19,4 % |

  - Ursache des durchgehenden 16-px-Versatzes: oberer Innenabstand des Inhaltsbereichs (32 statt 14 px).
  - Messwerkzeug: `design/werkzeug/bildabgleich/`, gleiche Seed-Daten vorher und nachher.
- **Website:** seit 03.12. live (Release 813555b9), live geprüft; nachts unverändert, 200.

## 8. Ressourcen, Token, Modelle, Worker

**Lenovo** (07:00 MEZ):
- 14 Kerne, Last 0,01;
- RAM 2 von 47 GB belegt;
- Platte 3 % (23 von 1007 GB).

**VPS:**
- Last 0,01, RAM 1,5 von 7,7 GB, Platte 12 %;
- `centric-dp-web` 46 MB von 512 MB, Staging 45 MB, Caddy 20 MB.

**Token seit 18:17 MEZ** (dedupliziert nach Nachricht und Anfrage):

| Modell | Anfragen | Ausgabe | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| Sonnet 5.5 | 2 219 (98,0 %) | 1,58 M | 454,9 M | 7,53 M |
| Opus 5.5 (nur gezielte Reviews) | 45 (2,0 %) | 0,02 M | 5,3 M | 0,29 M |
| **Summe** | **2 264** | **1,61 M** | **460,2 M** | **7,82 M** |

**Je Stunde (UTC)**, Ausgabe / Cache-Lesen:

| Stunde | Ausgabe | Cache-Lesen |
|---|---|---|
| 17 | 0,30 M | 64 M |
| 18 | 0,15 M | 52 M |
| 19 | 0,23 M | 59 M |
| 20 | 0,23 M | 72 M |
| 21 | 0,15 M | 43 M |
| 22 | 0,25 M | 69 M |
| 23 | 0,12 M | 44 M |
| 00 | 0,09 M | 38 M |
| 01 | 0,09 M | 19 M |
| 02–04 | 0 | 0 (Leerlauf) |
| 05 | 0,00 M | 1 M |

Das Niveau liegt weiter bei etwa 10–15 % der Stunden vor dem Sparbetrieb (12 UTC am 03.12.: 1,85 M / 574 M).

**Worker:**
- 22 Sonnet-Aufträge W19–W40, durchgehend höchstens zwei gleichzeitig. Opus kam nur für die Reviews R15 und Z10 zum Einsatz.
- Typische Laufzeit 5–26 min je Auftrag (W39 6 min, W40 5 min, W36–W38 17–26 min).
- Jeder Merge mit eigenem Volllauf; zuletzt 761/761 Dateien, 19 591 Tests, Typen 0, Lint sauber.
- Ein Worker-Ergebnis wurde wegen eines Regelverstoßes zurückgenommen (W24, W-1).

## 9. Offene Betreiberentscheidungen mit Vorschlag

Bereits entschieden und hier nicht erneut vorgelegt: Website, E7-W-Grundsatz, WR-4 (E-8 maßgeblich).

1. **E7-W, Umsetzung des Rückrufs:**
   - Wer hinterlegt die Rückrufwege, und wer vermerkt den Rückruf? W20 schlug ein zweites Betreiberkonto vor; das widerspricht E-8 und ist verworfen.
   - Vorschlag: Der einzige Betreiber vermerkt den Rückruf mit frischem zweitem Faktor. Hinterlegt wird nur ein Rückrufweg, der unabhängig bestätigt wurde und schon vor dem Vorfall bekannt war. Eine im Betrieb berechtigte andere Person (Leitung oder Freigabe, nicht der Träger selbst) zeichnet gegen. Ohne Gegenzeichnung gibt es keine Freigabe.
2. **Z10 aktivieren:** Schritte nach `docs/acc45/WR-3-NACHWEIS.md` §12 (`CENTRIC_ABLOESEBUCH=true`, dann `CENTRIC_KONTOWIEDERHERSTELLUNG=1`). Vorschlag: nach der Zugangserneuerung (E-8) in genau dieser Reihenfolge; ich führe sie aus, wenn du zustimmst.
3. **W-1-Ausnahme für den Entwurfs-Haken (P18-13):**
   - Vorschlag: ja, eng begrenzt: nur Ziel `ENTWURFSMODELL_AN`, gleiche Textprüfungen und Mutationsprobe wie beim Modul-Haken.
   - Ohne Ausnahme bleibt die E2E für P18 übersprungen.
4. **P18-Fragen:**
   - (a) Die Selbstauskunft zeigt eigene Entwurfszellen gekennzeichnet. Vorschlag: bestätigen.
   - (b) Plan-Mitteilungen ohne Tag im Freigabemodell zurückhalten. Vorschlag: ja.
5. **P18-11 Migration:**
   - (a) Eine Schichtfolge jenseits des 13-Monats-Fensters erzeugt nur einen Hinweis statt einer Sperre.
   - (b) „Version > 1“ bedeutet die Version nach der Migration.
   - (c) Reihenfolge: Nachweis → Aktivierung → Migration.
   - Vorschlag: alle drei so bestätigen.
6. **B-3:**
   - (a) Eine Platzhalterperson gilt nicht als personengebunden (`platzhalter: true`).
   - (b) Tag 61 nach der Aktivierung: nichts entziehen, nur ein Hinweis an die Leitung und Ausweis in der Inventur.
   - Vorschlag: beides so bestätigen.
7. **A5-Regel (Art. 15):** Dritte erscheinen in der Auskunft nur in Mitteilungen an die Person und in ihren eigenen Anträgen. Vorschlag: bestätigen.
8. **S7:**
   - (a) Die zweite Freigabe (A-5) wird Standard. Vorschlag: ja, für Lohnfreigabe, Storno und Folgemonate.
   - (b) Ausnahmeweg für Betriebe mit nur einer Leitung: nur Anlass „gesetzlich“, Pflichtbegründung und Protokoll. Vorschlag: übernehmen.
9. **wcag-matrix als CI-Pflichtjob** (~6 min). Vorschlag: ja.
10. **Sicherungsskripte auf dem VPS nachziehen (neu):**
    - Vorschlag: heute tagsüber als eigener Schritt `gemeinsam.sh`, `sicherung-ausser-haus.sh` und `widerrufbuch-sicherung.sh` auf den Repostand bringen. Ablauf: Diff durchsehen, Probelauf, Sicherung, Prüfsummen, Vermerk. Alle neuen Schalter bleiben aus, das Verhalten bleibt gleich.
    - Erst danach und mit deiner Freigabe aktivieren:
      - S-6, verschlüsselte lokale Kopien: Den Schlüssel musst du **außerhalb des VPS** verwahren.
      - S-2, neue Aufbewahrung: erst nach Freigabe der Löschvorschau.
11. **Rückwegkopien im Klartext (neu):**
    - Vorschlag: künftig nur die drei jüngsten `.vor-*` behalten. Die fünf älteren lösche ich erst nach deiner Zustimmung, denn das ist ein Löschschritt auf der Produktion. Bis dahin bleiben alle acht liegen.
    - Mittelfristig: S-6 (verschlüsselte Rückwegkopien) mit dem Schlüssel aus Punkt 10.

Unverändert offen:
- Zugangserneuerung mit zweitem Faktor (E-8);
- Rechtsfreigabe der Vertrags- und AGB-Texte sowie H-32/H-33;
- Antwortdienst für den Hilfe-Assistenten (E-25/E-26);
- Paketbeschreibungen;
- Acronis/Object Storage;
- Anthropic-Schlüssel und AVV.

## 10. Gesamtfortschritt und Prognose

**Rechnung:**
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft.
- Gesamt = (Funktionswerte + Ansichtswerte) / (127 Funktionen + 47 Ansichten) = 143,43 / 174 = **82,4 %**.
- Design-Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme.

**Funktionen:**
- entwickelt: 105 ja, 22 teilweise;
- live: 92 ja, 25 teilweise, 10 nein;
- live geprüft: 71 ja, 15 teilweise, 41 nein.

**Blockiert (66):**
- 13 durch Betreiber oder Extern;
- 34 entschieden und in Umsetzung;
- 19 durch interne Arbeit oder Prüfung.

**Durchsatz im Sparbetrieb:**
- 18:17–02:55 MEZ (8,6 h aktive Arbeit): +5,1 Punkte gesamt, also etwa 0,6 Punkte je aktive Stunde. Dabei wurden 1,6 M Ausgabe-Token verbraucht.
- Die 19 intern blockierten Funktionen und die übrigen Live-Prüfungen ohne Zugangserneuerung bringen nach dieser Rate noch etwa 4–6 Punkte.
- Erwartung: rund **86–88 % in etwa zwei Arbeitstagen** im Sparbetrieb.

**Darüber hinaus** braucht es die Betreiberpunkte, vor allem:
- E-8 für Module, Zugang und Z8/Z10;
- SMTP für die Registrierung;
- die Rechtsfreigaben.

Branchenmodule (51,9 %) und Zugang (63,9 %) sind die größten Hebel und hängen überwiegend daran.

## 11. Externe Repositories

- In diesem Zeitraum keine neuen.
- Repomix 1.19.0 (gepinnt am 03.12.) wurde nachts nicht genutzt, daher gibt es keinen neuen Messwert.
- Hallmark wurde nur für die Website genutzt (03.12.). `imagegen.mjs` wurde nicht verwendet.

## 12. Nächste Schritte

- Dauer-Worker wieder starten. Nächster Auftrag: P18-10c axe-Probe mit Schalter an und Dateikopf, danach R7/S5 live nachprüfen. Alles ohne Betreiberentscheidung umsetzbar.
- Punkt 10 (Sicherungsskripte) vorbereiten: Diff und Probelauf. Ausrollen nur, wenn du nicht widersprichst.
- Nächster Bericht 09:00 MEZ.

## Nachtrag 04.12. ~08:00 MEZ: Berichtigung Mailweg

Der Punkt „IONOS-Postfachpasswort (SMTP 535)“ unter „Unverändert offen“ war veraltet und ist gestrichen. Der Mailweg funktioniert seit 03.12. 09:12 MEZ (Bericht 1017, `funktionen.json` D5). Aktueller Beleg: SMTP-Anmeldeprobe 04.12. ~07:55 MEZ aus dem Produktionscontainer (nur EHLO/AUTH/QUIT, keine Zustellung, keine Werte ausgegeben): AUTH 235. Der veraltete Blocker stand noch in `CENTRIC-STAND.md`, `ENTSCHEIDUNGEN-OFFEN.md` und `LIVEPRUEFLISTE.md`; dort ist er berichtigt.
