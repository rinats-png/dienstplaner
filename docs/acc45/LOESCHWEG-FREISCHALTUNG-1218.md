# Löschweg, Datenschutzlauf und Planhistorie: Freischaltung für die Demobetriebe (Stand 18.12.2026)

Zweig `lokal/phase-e-plan`. Grundlage: Betreiberauftrag vom 18.12.2026. Die Produktion enthält nur Demobetriebe mit synthetischen Daten; offene Rechts- und Fristenfragen
halten die technische Umsetzung deshalb nicht auf. Es gelten **vorläufige, einstellbare und umkehrbare Fristen** (Abschnitt 2); sie sind keine rechtliche Freigabe und werden
nicht als solche ausgegeben (F23-LOESCHWEG.md Abschnitt 6, R-1 bis R-10, bleibt für echte Kunden offen). Kein Zugriff auf Produktion oder VPS: Aussagen zum Live-Stand sind nicht belegt;
die Prüfungen dafür stehen in Abschnitt 4.

Leitlinie: Der Betrieb soll **bedienbar und erprobbar** sein, nicht automatisch löschen. Nichts in diesem Paket schaltet eine selbsttätige Löschung ein.

## 1. Bestandsaufnahme: was blockierte, was blockiert noch

| Funktion | Schalter / Konstante | Was blockierte | Stand nach diesem Paket |
|---|---|---|---|
| Kontrollierter Löschweg (F23) | `CENTRIC_LOESCHWEG_KONTROLLIERT` (nur genau `true`, `schalter.mjs`) | Kein Codeblocker, keine Fail-closed-Bedingung des Schalters selbst. Es fehlten (1) die Entscheidung (PRODUKTIV-SCHALTER-1217: „rechtlich gesperrt“), (2) Stufe 0 der Einschaltfolge (F23 §8e: W179, W183 und W185 zusammen im ausgelieferten Bild; `CENTRIC_TEILSPEICHERUNG=true`, denn der Weg `POST /api/loeschlauf` braucht es), (3) eine Bedienung je Kategorie (der Lauf war „alles oder nichts“ bzw. nur automatisch zerlegt), (4) acht Prüfungen, die den Zustand „Schalter nicht gesetzt“ festhalten (rot, wenn die Umgebung der Prüfung den Schalter setzt; sie sind Pins der Vorgabe, keine Befunde, und laufen ohne den Schalter grün) | (1) durch den Betreiberauftrag; (3) gebaut (Abschnitt 3); (2) und die Auslieferung des Stands bleiben Betreiberschritte (Abschnitt 4). Weiter offen, nicht blockierend: `it.fails` Y.3 (Löschlauf über das Speichern am selben Tag nach einer Teilausführung bleibt ungebucht) und (d) (Nachspielen entfernt eingefrorenes Ist, das die Kette behielt); Anonymisierung in abgeschlossenen Monaten (F23 (b)) ist nicht gebaut: dort hält die Teilausführung die Kategorie `stamm` zurück und meldet sie |
| Datenschutzlauf (täglich) | `CENTRIC_DATENSCHUTZLAUF` = `aus`, `vorschau` (Vorgabe), `an` (`aufbewahrung.mjs` `datenschutzModus`) | Kein Codeblocker. `an` verlangt nach F23 §8e Stufe 1 (sonst bricht der Lauf still die Prüfsumme abgeschlossener Monate, T-a4) und empfiehlt Stufe 2 (Löschbuch); dazu die ausdrückliche Freigabe (R-7, R-10). Er hat **keinen Raumfilter**: `an` löscht in jedem Raum, was an bestätigten Regeln (Plan, Stamm, Gründe, Vorlaufkopien, alte Kalendertermine, Kalender-Altlinks) fällig ist | **Bleibt `vorschau`** (vorläufige Entscheidung, Abschnitt 2): gerechnet, protokolliert, nichts gelöscht. Erprobbar ist `an` in der Probe (Abschnitt 5) und über die Zählvorschau auf einer Kopie; auf Anforderung löscht der Löschlauf der Leitung dieselbe Rechnung je Betrieb und Kategorie |
| Planhistorie (IMP-7, 1B) | Code-Konstante `PLANHISTORIE_FREIGEGEBEN` (`planhistorie.mjs`), kein Umgebungsschalter; Speichern zusätzlich nur mit `CENTRIC_IMPORT_AKTIV` und `CENTRIC_IMPORT_PLANMUSTER` | Die Konstante war `false` (Aufbewahrungsentscheidung offen); die Ansicht erschien nur im Importdialog | Konstante `true` (Betreiberauftrag); Speichern bleibt an die beiden Importschalter gebunden, Lesen, Auskunft, Ausgabe und Löschen gehen immer. Die Leitung findet die Pläne jetzt unter Verwaltung > Datenschutz (ansehen, als Datei ausgeben, Löschvorschau der Einträge am Prüftermin, Prüffrist einstellen). Der Löschbuch-Eintrag `planhistorie` besteht seit 13.12. |
| Löschbuch | `CENTRIC_LOESCHBUCH=true`, in der Produktion **an** (Startprotokoll „Löschbuch: 10 Räume geprüft, 0 Löschungen“) | – | unverändert; der Löschweg ist davon unabhängig, wirkt aber mit ihm zusammen (Sperrmengen, Nachspielen) |

Wo die Absicherungen liegen: Alle Löschwege bleiben serverseitig an die Leitung des eigenen Betriebs gebunden (`loeschlaufRecht`: `org.edit`, Vollschreibrecht; Betreiber, Planung, Beschäftigte,
Betriebsrat: 403). Vorschau schreibt nichts; die Bestätigung braucht die Kennung der Vorschau (409 bei Änderung). Vor dem löschenden Schreiben entsteht beim Datenschutzlauf eine Vorlaufkopie
(7 Tage); die Leitung kann „Vorher sichern“ wählen.

## 2. Vorläufige Entscheidungen (einstellbar, umkehrbar)

| Gegenstand | Vorläufig | Wo einstellbar / Rückweg |
|---|---|---|
| Aufbewahrung historischer Pläne | 24 Monate ab dem letzten Plantag (Annahme); **kennzeichnet nur**, löscht nie von selbst | je Betrieb `aufbewahrung.planhistorieMonate` (Verwaltung > Datenschutz, 1 bis 600; leer: Annahme 24) |
| Fristen des Löschlaufs | unverändert: Plandaten 24 Monate (harte Untergrenze), Stammdaten 6 Monate nach Austritt, Gründe und Ortsangaben 3 Monate | je Betrieb in Verwaltung > Datenschutz (Fristkacheln) |
| Datenschutzlauf | `vorschau` (Vorgabe, keine Zeile in der `.env` nötig; ausdrücklich `CENTRIC_DATENSCHUTZLAUF=vorschau` ist gleichwertig) | `an` nur auf eigene ausdrückliche Anweisung, Rückweg `vorschau` |
| Löschlauf je Kategorie | Kategorien `plan`, `stamm`, `grund`; Auswahl in der Oberfläche, Vorgabe alle drei | Schalter `CENTRIC_LOESCHWEG_KONTROLLIERT` entfernen |
| Gelöschte Daten in Sicherungen (R-6) | unverändert: In-App 90 Tage, restic nach BETRIEB-SICHERUNG; eine Wiederherstellung bringt Gelöschtes nicht zurück (Löschbuch) | – |
| Ortsangaben nach Frist (R-1) | Frist der Gründe (3 Monate), Prüfvermerk am Stempel | – |

## 3. Was gebaut wurde (alle mit Tests)

- `POST /api/loeschlauf` nimmt optional `kategorien` (Teilmenge von `plan`, `stamm`, `grund`; sonst 422). Ohne den Schalter weist der Server die Auswahl ab (422), nichts wird gelöscht.
  Nicht gewählte Kategorien sind von Anfang an gesperrt; die Kennung der Vorschau bindet die Auswahl (andere Auswahl bei der Bestätigung: 409). Die Sperrmenge geht ins Löschbuch (`ohne`),
  damit eine Wiederherstellung nie mehr löscht als der ursprüngliche Lauf; mehrere Läufe desselben Tages ergeben zusammen die Vereinigung der gelöschten Kategorien. Betriebsprotokoll und
  Serverprotokoll nennen „Nur gewählt: …“. Test `pruefungen/f-loeschlauf-kategorien.test.js` (Mutant: Auswahl ignoriert, vier Fälle rot).
- Bestandsantwort der Leitung `loeschlaufKategorien` (nur mit Schalter); Oberfläche `src/komponenten/datenschutz-zusatz.jsx`: Kategorienauswahl mit den Zahlen der Vorschau,
  Löschprotokoll („Löschlauf: …“ aus dem Betriebsprotokoll), historische Pläne (Ansicht, CSV-Ausgabe mit Formelschutz, Löschvorschau am Prüftermin mit zweiter Bestätigung, Prüffrist).
  Eine Auswahl ohne Weg über den Server wird nie als „alles löschen“ ausgeführt (`ausgaben.js`). Test `pruefungen/f-datenschutz-zusatz.test.js`.
- Prüffrist der Planhistorie je Betrieb (`aufbewahrung.planhistorieMonate`), in Ansicht und Auskunft genannt. Test `pruefungen/planhistorie-1b.test.js`.
- Probe mit Wegwerfserver: `werkzeug/loeschweg-demo-probe.mjs` (Abschnitt 5).

## 4. Produktionsschritte (Reihenfolge einhalten; jeder Schritt einzeln, Beobachtung vor dem nächsten)

Voraussetzung ist die **Auslieferung dieses Stands** (neues Bild, Digestbindung, Rückwegsatz wie in BETRIEBSHANDBUCH und DEPLOY-AUTOMATISIERUNG), weil die Auswahl je Kategorie, die Ansicht und die Konstante
der Planhistorie im Bild stehen. Mit dem neuen Bild und **ohne** neue `.env`-Zeile ändert sich im Betrieb nichts außer: die Leitung sieht „Historische Dienstpläne“ (leer) unter Verwaltung > Datenschutz.

**A. Vor der Auslieferung (lesend, ohne Dienststopp)**

1. Stand der Schalter: `grep -E '^CENTRIC_(LOESCHBUCH|LOESCHWEG_KONTROLLIERT|DATENSCHUTZLAUF|TEILSPEICHERUNG|IMPORT_AKTIV|IMPORT_PLANMUSTER)=' /opt/apps/centric-dienstplanung/.env`
   (Erwartung: `LOESCHBUCH=true`, `TEILSPEICHERUNG=true`, `IMPORT_AKTIV=true`; `LOESCHWEG_KONTROLLIERT` und `DATENSCHUTZLAUF` nicht gesetzt). Fehlt `CENTRIC_IMPORT_PLANMUSTER=true`, bleibt das Speichern historischer Pläne aus; Ansicht und Löschen gehen trotzdem.
2. `/gesund` im Container (BETRIEBSHANDBUCH §5.4 Regel 8):
   `docker exec <Container> node -e 'fetch("http://127.0.0.1:3000/gesund?detail=1").then(r=>r.json()).then(j=>console.log(JSON.stringify(j.pruefungen.loeschbuch)))'`
   Erwartung: `stufe` ok, `bereit` true, `gesperrtVorhersage` 0. Dazu `widerrufbuch`, `kontowiderrufbuch`, `widerrufbuchsicherung` ohne Warnung.
3. Zählvorschau, **was ein Datenschutzlauf im Modus `an` heute löschen würde** (rein lesend, auf einer Kopie der letzten Sicherung, nie auf der Ablage in Benutzung):
   `node werkzeug/datenschutzlauf-zaehlvorschau.mjs <entpackte Sicherung>` (Ausgabe nur Zahlen je Regel). Sie beantwortet, welche Demobetriebe von einem Löschlauf getroffen wären (Abschnitt 6).
4. Sicherung außer Haus (restic) mit Wiederherstellungsprobe nach BETRIEB-SICHERUNG; Rückwegsatz der Auslieferung bereithalten. Die Sicherung der Widerrufbücher (stündlich) ist aktuell.

**B. Auslieferung dieses Stands, `.env` unverändert.** Startprotokoll: `Löschbuch: 10 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt` (Räume: tatsächliche Zahl), kein `FEHLER Löschbuch`.
Als Leitung eines Demobetriebs „Verwaltung > Datenschutz“ öffnen: Karte „Historische Dienstpläne“ (leer), unveränderte Löschlauf-Karte (ohne Kategorienauswahl, da der Schalter noch aus ist). 24 Stunden beobachten.

**C. Löschweg einschalten** (erst nach B):

1. Sicherung wie A.4 (frisch).
2. `.env`: eine Zeile ergänzen: `CENTRIC_LOESCHWEG_KONTROLLIERT=true`. Neu erzeugen: `docker compose -f compose.yml -f compose.override.yml up -d --pull never --force-recreate centric-dp-web`.
3. Erwartete Startprotokollzeile (unverändert zu vorher, **kein** „Stand-Marken einmalig neu aufgebaut“, das gab es nur beim ersten Start mit dem Löschbuch):
   `Löschbuch: 10 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt`. Kein `FEHLER Löschbuch`, kein `WARNUNG Löschbuch`. `/gesund` ohne Warnung.
4. Als Leitung eines **Demobetriebs**: Verwaltung > Datenschutz zeigt in der Karte „Löschlauf“ (wenn etwas fällig ist) die Auswahl der Kategorien. Erst **Vorschau** ansehen (nichts ist gelöscht), dann nur die gewünschte Kategorie ausführen. Danach steht „Löschlauf: … Nur gewählt: …“ im Löschprotokoll derselben Ansicht.
5. Beobachtung 24 Stunden: keine Warnung `loeschbuch`, keine 503 `LOESCHBUCH`.

**D. Datenschutzlauf:** keine Änderung (Vorgabe `vorschau`). Der tägliche Lauf (60 Sekunden nach dem Start und alle 24 Stunden) schreibt
`Datenschutzlauf (vorschau): N Räume, 0 Betriebe bereinigt, K fällig (Vorschau), …` und löscht nichts. Auf `an` nur nach A.3 und auf ausdrückliche Anweisung.

**E. Planhistorie:** nichts zu schalten. Speichern: Team > Personal > „Personal importieren“ > „Alte Dienstpläne auswerten“ (nur Leitung/Planung, beide Importschalter an); Ansicht, Ausgabe und Löschen: Verwaltung > Datenschutz.

## 5. Nachweis: Probe mit Wegwerfserver

`werkzeug/isoliert.sh --zeit 900 -- node werkzeug/loeschweg-demo-probe.mjs` (Loopback, eigene Wegwerf-Ablage, drei synthetische Räume: ein Demobetrieb mit Fälligem, ein unberührter Demobetrieb,
ein nicht abgelaufener Testraum; NODE_ENV=production, Schalter der Produktion plus der neuen). Ergebnis (Lauf vom 18.12.2026) siehe Abschnitt 8. Die Probe prüft: Startprotokoll und `/gesund` je Schritt, Angebot an die Leitung,
Vorschauen je Kategorie, die drei Läufe, Protokoll, historische Pläne samt Auskunft nach Art. 15, **Wiederherstellung der Ablage aus der Sicherung mit anschließendem Neustart** (das Löschbuch wendet die Löschungen an; nichts kommt zurück),
Rückweg (Schalter entfernt), Kontrollräume byte-gleich, Datenschutzlauf `vorschau` (löscht nichts) und `an` auf einer Kopie (nur der Demobetrieb mit Fälligem wird bereinigt, dieselbe Wirkung wie die Läufe der Leitung).

## 6. Welche Räume sind betroffen, wie bleiben Testbetriebe und Betreiberzugänge unberührt

- **Löschlauf der Leitung:** wirkt nur auf den **eigenen Betrieb der Sitzung**. Ausgelöst wird er ausschließlich von einer Leitung auf Anforderung (Vorschau, dann Bestätigung, je Kategorie). Ein Betreiberzugang hat keinen Raum und
  bekommt 403; die Betreiberkonten, Zugangscodes und Schlüssel liegen in eigenen Namensräumen, die der Löschlauf nie anfasst. Fällig werden nur: Plan-, Zeit- und Stempeldaten jenseits der Plandatenfrist (mindestens 24 Monate),
  ausgeschiedene Personen jenseits der Stammdatenfrist (Anonymisierung), Abwesenheitsgründe und Ortsangaben jenseits von 3 Monaten (Art und Zeitraum bleiben). **Bei Demobetrieben mit Seed-Abwesenheiten älter als 3 Monate sind Gründe
  der wahrscheinlichste Fund**; die genaue Zahl liefert A.3.
- **Datenschutzlauf `vorschau`:** nichts wird gelöscht, in keinem Raum.
- **Datenschutzlauf `an` (nicht empfohlen ohne Entscheidung):** alle Räume mit Fälligem, mit Vorlaufkopie je Betrieb; in der Probe blieben Räume ohne Fälliges byte-gleich. Testräume `t-…` ändert er nur, wenn selbst etwas fällig ist.
- **Bestehender Lauf, nicht Teil dieses Pakets:** `testbetriebeAufraeumen` (Vorgabe an) löscht Räume mit Präfix `t-` nur, wenn jeder Betrieb darin selbst angelegt, Status `test` und 30 + 90 Tage abgelaufen ist. Er hängt an keinem der drei Schalter.
- **Planhistorie:** nur die Leitung des eigenen Betriebs; Löschen einzeln oder je Person; nichts automatisch.
- Keine neue automatische Löschung entsteht durch `CENTRIC_LOESCHWEG_KONTROLLIERT`: gelöscht wird nur im Löschlauf der Leitung und, wenn der Datenschutzlauf auf `an` steht, dort.

## 7. Rückweg

1. **Löschweg:** Zeile `CENTRIC_LOESCHWEG_KONTROLLIERT` entfernen, neu erzeugen. Der Lauf ist wieder „alles oder nichts“; Auswahl wird mit 422 abgewiesen; Geschriebenes bleibt gültig (Probe Schritt 7). Das Löschbuch bleibt lesbar.
2. **Rückweg des Bildes** (auf ein Bild vor W179 oder ohne die Löschbuch-Art `planhistorie`): **zuerst** `CENTRIC_LOESCHBUCH` aus der `.env` entfernen und neu erzeugen, dann das Bild zurück (LOESCHBUCH-AKTIVIERUNG-1217 Abschnitt 3,
   F23 §8e „ALT-Grenzen“): Ein Bild ohne die neuen Eintragsarten (`ohne`, `planhistorie`) hält das Buch sonst für beschädigt und sperrt jeden Raum (503). Ein Löschlauf mit Auswahl hat `ohne`-Einträge geschrieben.
3. **Planhistorie:** `CENTRIC_IMPORT_PLANMUSTER` entfernen (Speichern aus); die Konstante ist Teil des Bildes (Rückweg des Bildes oder Löschen der Einträge durch die Leitung).
4. **Datenschutzlauf:** unverändert `vorschau`; nach einem Versehen auf `an` Zeile entfernen und neu erzeugen. Gelöschtes kommt nur über die Wiederherstellung zurück, und die wendet das Löschbuch erneut an.
5. Wiederherstellung einer Sicherung: Dienst stoppen, `data/` zurückspielen (nie `zustand/`), neu starten, Startprotokoll lesen (RESTORE-ANLEITUNG §3).

## 8. Ergebnis der Probe vom 18.12.2026

Lauf 18.12.2026, Ausgang 0, „Alles wie erwartet“, 42 Prüfpunkte ohne Abweichung (Wegwerfserver, NODE_ENV=production, Schalter der Produktion: `CENTRIC_TEILSPEICHERUNG`, `CENTRIC_ABSCHLUSS_SEGMENTWEISE`, `CENTRIC_IMPORT_AKTIV`, `CENTRIC_IMPORT_PLANMUSTER`, `CENTRIC_SCHICHTMODELL_PFLEGE`, `CENTRIC_PLAN_NACHTRAG`, `CENTRIC_LOESCHBUCH`, danach zusätzlich `CENTRIC_LOESCHWEG_KONTROLLIERT`; Dauer rund 2,5 Minuten, davon eine Minute Wartezeit wegen der Bremse des Löschlaufs):

- Start 1: „Löschbuch: 0 Stand-Marken einmalig neu aufgebaut“ und „Löschbuch: 3 Räume geprüft, 0 Löschungen nach Wiederherstellung angewandt“, kein `FEHLER Löschbuch`, `/gesund` 200; ohne Löschweg kein Angebot „je Kategorie“, Auswahl 422.
- Start 2 (Löschweg an): gleiche Startzeile ohne Neuaufbau der Marken; Angebot erscheint.
- Vorschau je Kategorie: `plan` 2 Einträge, `stamm` 1 Person, `grund` 1 Grund, jeweils nur diese; nach den Vorschauen nichts gelöscht.
- Drei Läufe getrennt (plan, dann stamm, dann grund): jeweils nur die gewählte Kategorie; drei Einträge „Löschlauf: …“ im Betriebsprotokoll; danach nichts mehr fällig; das Widerrufbuch (Konten, Zugangscodes) bleibt von den Läufen unberührt.
- Planhistorie: Upload, Analyse, Speichern (1 Person, 3 Tage), Ansicht mit Prüffrist 24 Monate (vorläufig), Auskunft nach Art. 15 enthält sie, Löschen, erneutes Speichern.
- Wiederherstellung von `daten/` aus der Sicherung vor den Läufen, `zustand/` bleibt: Startzeile „Löschbuch: 3 Räume geprüft, 1 Löschungen nach Wiederherstellung angewandt“; der Stand ist wie nach den Läufen, die Planhistorie nach dem Löschbuch-Eintrag wieder entfernt.
- Rückweg (Löschweg-Zeile entfernt): Start ohne Fehler, Angebot weg, Auswahl 422, Löschlauf ohne Auswahl wie bisher.
- Kontrollbetrieb und nicht abgelaufener Testraum byte-gleich; alle Schlüssel außerhalb des Demobetriebs unverändert (ausgenommen die flüchtigen Marken und das Widerrufbuch der Anmeldungen).
- Datenschutzlauf: ohne Einstellung Modus `vorschau` (1 fällig, nichts gelöscht); auf einer Kopie mit `an`: genau ein Betrieb bereinigt, dieselbe Wirkung wie die drei Läufe, Kontrollräume unverändert.

## 9. Offen (Betreiber oder Recht, nicht vorgetäuscht)

R-1 bis R-10 aus F23 §6 (Frist der Ortsangaben, Lohnunterlagen, Prüfwert, Sicherungsfristen, Datenschutzlauf `an`) gelten für echte Kunden weiter; E7c (Sicherungsweg) und 7d (Konto-Entzug) sind unverändert. Die Vorläufigkeit der Fristen steht in Oberfläche
(„vorläufige Annahme, rechtlich nicht bestätigt“) und in diesem Papier. Ein späterer Kundenbetrieb braucht vor dem ersten Löschlauf die Bestätigung der Fristen je Betrieb.
