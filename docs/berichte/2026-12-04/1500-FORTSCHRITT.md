# CENTRIC – Fortschrittsbericht 04.12.2026, 15:00 Uhr (Europe/Berlin)

Berichtszeitraum: 11:00–14:50 Uhr. Produktion unverändert: `centric-dp:5a1dca7b`, gesund, seit 08:23 UTC; Rückweg `.vor-20261204T082246Z`.
Alle Entwicklungen dieses Zeitraums sind **dunkel** (Schalter aus) oder nur im Repository; nichts davon ist ausgeliefert.

---

## 1. Dringende Meldungen und offene Betreiberhandlungen (Pflichtabschnitt)

| # | Zeitpunkt | Ursache | Auswirkung | Maßnahmen | Status | Nötige Betreiberhandlung |
|---|---|---|---|---|---|---|
| D1 – **E-8** Zugangserneuerung | offen seit 04.12. vormittags | Für den Wechsel der Betreiberzugänge fehlen die vier Kontrollzeilen aus Ihrem Termius-Lauf. | Solange E-8 offen ist: kein Entfernen von `CENTRIC_ADMIN`, kein gebündeltes Deploy, keine Modulprüfung gegen die Produktion, keine Live-Prüfung der heutigen Funktionen. „live“/„live geprüft“ bleiben eingefroren. | Skripte liegen geprüft auf dem VPS (`~/zugaenge-erneuern.py`, `~/zugaenge-kontrolle.mjs`); Deploy-Bündel, Rückweg-Prüfung (W68) und Modulprüfung (W64) sind vorbereitet. | **offen** | Lauf nach Blatt ausführen und die vier Kontrollzeilen (ohne Geheimnisse) zurückmelden. |
| D2 – CI „Sicherheit“ rot (Geheimnis-Scan) | 10:14 UTC | Der Scan fand in Commit d140a56c (`pruefungen/registrierung-bereit.test.js`) Zuweisungen an Geheimnis-Variablen. | CI-Pflichtcheck rot. | Ohne Ausgabe geprüft: der Pfeffer-Testwert ≠ Produktion, `RESEND_API_KEY` ist produktiv nicht gesetzt; erfundene Testwerte. Enge, commit-gebundene Freigabe in `werkzeug/sicherheit/geheimnisse.mjs`, Pin-Test nachgezogen. | **erledigt** (wiederholt zur Kenntnis) | keine |
| D3 – API-Überbrückung: Schlüssel nicht hinterlegt | seit Ihrem Auftrag (vormittags) | Der Schlüssel kann nur von Ihnen eingegeben werden. | Ausweichbetrieb bei erschöpftem Abo-Kontingent nicht startbereit. | Eingabe-, Helfer- und Startskript fertig (Abschnitt 8). | **offen** | 1) In eigenem Terminal `centric-api-schluessel` ausführen (verdeckte Eingabe). 2) „Schlüssel hinterlegt“ melden. 3) Ausdrücklich den Minimaltest freigeben (max. 0,60 USD). |
| D4 – Laufende CI-Rotphasen auf `acc45` | seit Lauf 47291364057 (vormittags) | Veraltete Testerwartungen/Testdaten (Details 4.3). | Pflicht-Checks auf dem Arbeitszweig rot. | W60 behoben, Opus geprüft, Nacharbeit geliefert; Zweig `w60/ci-rot` grün (Lauf 47342052532). Zusammenführung nach dem laufenden Volllauf. | **in Abschluss** | keine |

Keine fehlende Antwort wird als Zustimmung gewertet; alle Fragen aus Abschnitt 9 bleiben bis zur ausdrücklichen Entscheidung offen.

---

## 2. Kennzahlen (`node werkzeug/kennzahlen.mjs`)

Formel: Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft (ja = 1, teilweise = 0,5, nein = 0); Design je Ansicht = 0,5 · Umsetzung + 0,5 · Abnahme;
Gesamt = (Summe Funktionswerte + Summe Ansichtswerte) / (127 Funktionen + 47 Ansichten).

| Kennzahl | 11:00 | 15:00 (lokaler Hauptstand inkl. W67) | Rechnung |
|---|---|---|---|
| Gesamt | 82,4 % | **83,5 %** | 145,23 / 174 |
| Funktion | 79,8 % | **81,2 %** | 103,1 / 127 |
| Design | 89,6 % | **89,6 %** | 47/47 umgesetzt; Abnahme 12 deckungsgleich · 33 geringe Abw. · 2 Abw. |

Gepushter Stand (`origin`, 58991a13, ohne W67): 83,2 / 80,9 / 89,6 %.

- entwickelt: ja 114 · teilweise 13 · nein 0 (11:00: 109 · 18 · 0)
- live: ja 92 · teilweise 25 · nein 10 (unverändert, siehe D1)
- live geprüft: ja 71 · teilweise 15 · nein 41 (unverändert)
- Blocker nach Art: extern/Betreiber 23 · entschieden, in Umsetzung 34 · intern 9 (11:00: 13 · 34 · 19)
- Bereiche mit Änderung: Zugang 63,9 → 64,8 · Planung 94,3 → 95,2 · Daten/Abschluss 87,0 → 89,0 · Branchenmodule 51,9 → 56,9 (W56 zusammengeführt).

Die Steigerung kommt ausschließlich aus „entwickelt“. Die nächsten großen Sprünge (live / live geprüft) hängen an E-8 und dem gebündelten Deploy.

---

## 3. Zeit und Leerlauf

- Aktive Entwicklungszeit 11:00–14:50: durchgehend, zwei Worker plus Koordinator.
- Leerlauf: Worker 48 wartete zweimal kurz (zusammen etwa 15 Min.), weil während der Opus-Reviews die Grenze von zwei Agenten erreicht war (Entscheidung Nr. 7). Kein Leerlauf aus fehlender Arbeit.
- Volllauf-Dauer jeweils etwa 25 Min.; in dieser Zeit wird nicht zusammengeführt.

---

## 4. Abgeschlossene Aufträge (11:00–14:50)

### 4.1 Worker 48
| Auftrag | Ergebnis | Status |
|---|---|---|
| W64 Modulprüfung (Nr. 3) | Werkzeug für 12 Module × 9 Prüfungen in 5 synthetischen Prüfbetrieben „ZZ-MODULPRUEFUNG“; Freischaltung über den Pilotweg ohne Buchung/Rechnung. Lokal bestanden 106 · fehlgeschlagen 0 · übersprungen 2; Negativprobe rot. | gepusht; Lauf gegen Produktion nach E-8 |
| W65 Nacharbeit W62/W63 (Opus) | Lohnfreigabe-Einzelrecht: Adressen auf Domain der Leitung/Vertragsadresse abgewiesen, Ausweisnachweis Pflicht, Konto und Bestätigung ≥ 30 Tage, `kw-` als HMAC mit Pfeffer, Bezugstext ohne Adressen/Nummern. Widerrufbuch: W-Geheimnis nur mit lesbarer Ablage-Konfiguration; Handprobe in `mktemp -d`. 520 · 0 · 0. | gepusht, dunkel |
| W66 Kennzahlen | `funktionen.json` an die Integrationen des Tages angepasst (nur „entwickelt“, Blocker mit Beleg). 570 · 0 · 0. | gepusht |
| W67 interne Blocker | Liste aller 17 internen Blocker (`docs/acc45/W67-INTERNE-BLOCKER.md`). **R9** Selbstfreigaben bei Stempelkorrekturen gezählt und der zweiten Person sichtbar (zwei Opus-Runden, s. 5). **R10** drei Vorgabe-Arten jetzt aktivierbar. **R13** Weg „eigenen Plan trotzdem übernehmen“ und Browser-E2E Übernahme/Rücknahme (8/8 Viewports). Sechs Blocker mit Beleg auf extern (Abschnitt 9). | lokal integriert, Volllauf läuft |
| W68 Auslieferungsbereitschaft | Änderungsübersicht 5a1dca7b → heute (94 Commits, 9 Bereiche, 2 neue Schalter, 12 neue Routen, keine Startmigration). Datenverträglichkeit ALT→NEU→ALT→NEU auf Wegwerfablage: 83 · 0 · 0; Rückweg ohne Datenverlust. Schalter-Register lückenlos (108), neue Schalter standardmäßig aus. | Zweig `w68/auslieferung`; Ergänzung läuft (Produktionsmodus, Konten/2FA, Lohnexport, Sicherung, `zustand/`) |

### 4.2 Worker 46
| Auftrag | Ergebnis | Status |
|---|---|---|
| W60 CI rot | Alle Pflicht-Jobs grün (Lauf 47342052532: pruefen-a/b/c, browser-abnahme, wcag-matrix, Sicherheit, Lieferkette, Deploy-Skripte). Ursachen: veraltete Erwartungen (BR-Pause bleibt aus laut Entscheidung 03.12. §6; „Mein Plan“ öffnet in der Woche, Design Nr. 44), echter Fehler Begrüßung nach Gerätezeit statt Berliner Zeit (behoben), Testdaten nach S-7 L-1/I-1. Opus: keine Assertion abgeschwächt; Wochenprüfung nachgeschärft (s. 5). | Zusammenführung nach Volllauf |

### 4.3 Koordinator
- W64, W65, W66 zusammengeführt und gepusht; `pruefung:modulpruefung` in Sammelkette und Prüf-Gate verdrahtet (CI-Abdeckung war rot).
- Nach Zusammenführung von W60 war der Modulprüfungsschritt doppelt (beide Seiten hatten ihn eingetragen) → `ci-aufteilung` rot → bereinigt (19 · 0 · 0).

---

## 5. Opus-Reviews (11:00–14:50)

| Review | Befunde | Folge |
|---|---|---|
| W62/W63 | MITTEL: Eigenkontakt für Planer in Produktion nicht erreichbar (fail-closed). Restrisiko Postfach ≠ Identität. NIEDRIG: ungesalzener `kw-`-Hash, Freitext, Handprobe `/tmp`. Widerrufbuch: Z10 in allen Fällen fail-closed; **Restrisiko** Statusdatei unsigniert, Container-UID = admin-UID. | W65 behoben; A1 als Betreiberfrage (F3), B8 dokumentiert |
| W60 + R9 (Runde 1) | W60: keine abgeschwächte Assertion; MITTEL Wochenansicht prüfte nichts → nachgeschärft (Sprung zur richtigen Woche, Gegenprobe Schritt 4). R9: HOCH Platzhalter-Weg, HOCH Zweitidentität, MITTEL Hinweis nur für die abschließende Person. | W60 df6995fc, R9 14638400 |
| R9 (Runde 2) | HOCH Zweitidentität über Korrekturantrag, MITTEL Selbstauskunft-Vier-Augen ohne Identitätsabgleich; Tests nur wegen Import rot. | 32ae85e8: alle Freigabewege erkennen die Zweitidentität; HTTP-Tests, mit zurückgenommenem Fix 4/6 rot |

Grenze, dokumentiert: Fehlende oder abweichend geschriebene Personalnummer („04711“/„4711“) erkennt keine Zweitperson; die Leitung pflegt die Nummer selbst.

---

## 6. Testzahlen (bestanden · fehlgeschlagen · übersprungen)

| Lauf | Ergebnis | Fehlschläge – Ursache und Stand |
|---|---|---|
| Volllauf 13:45 (nach W65) | 20098 · 1 · 9 | `ci-abdeckung`: Modulprüfungsskript nicht in CI/Doku → in Kette und Prüf-Gate aufgenommen (59 · 0 · 1) |
| Volllauf 14:10 (nach W60) | 20099 · 1 · 9 | `ci-aufteilung`: Schritt doppelt nach Merge → bereinigt (19 · 0 · 0) |
| Volllauf 14:40 (nach W67) | **läuft** | Ergebnis im 19:00-Bericht; Push erst bei grün |
| W64 lokal | 106 · 0 · 2 | 2 übersprungen = Module ohne eigene Daten |
| W65 | 520 · 0 · 0 | – |
| W66 | 570 · 0 · 0 | – |
| W67 gesamt (Worker-Worktree) | Vitest 3646 · 1 · 0 | `release-pruefung` „Repository-Stand“: `node_modules`-Symlink im Worker-Worktree, im Hauptstand grün |
| W67 Playwright | 45 · 2 · 3 | `ki-grundlagen` „Betriebsrat sieht …“: veraltete Erwartung, in W60 behoben, noch nicht im Worker-Stand |
| W60 CI Browser | 468 · 0 · 1160 | übersprungen = Viewport-/Rollenkombinationen ohne Bezug |
| W68 | 83 · 0 · 0 (Verträglichkeit), 13 · 0 · 0 (Schalter), Werkzeuge 656 · 1 · 1 | 1 = derselbe Worktree-Symlink |

Kein Fehlschlag ist als grün gewertet.

---

## 7. Token seit 11:00 (10:00 UTC, `scratchpad/tokens.py`)

| Modell | Anfragen | Output | Cache-Lesen | Cache-Schreiben |
|---|---|---|---|---|
| claude-sonnet-5-5 | 1485 | 1,08 M | 361,8 M | 7,40 M |
| claude-opus-5-5 | 137 | 0,07 M | 18,8 M | 0,74 M |
| Summe | 1622 | 1,15 M | 380,6 M | 8,14 M |

Je Stunde etwa 0,28–0,32 M Output. Verhältnis: 9 abgeschlossene Aufträge/Nacharbeiten und 4 Opus-Reviews in knapp 4 Stunden; Funktionsfortschritt +1,4 Punkte, interne Blocker 19 → 9.
Opus-Anteil gering (6 % Output), aber jede Runde fand echte Sicherheitslücken (R9 zweimal HOCH).

---

## 8. API-Überbrückungsbetrieb (Vorbereitung)

- Fertig (außerhalb des Repos, Rechte 700/600): `centric-api-schluessel` (verdeckte Eingabe), `centric-api-helfer` (`apiKeyHelper`), `~/.config/centric-api/settings.json` (Sperrliste u. a. ssh/scp/docker/git push/gh/curl/sudo), Startskript `centric-api status | test | start | auftrag <sonnet|opus> <usd> <datei> | zurueck`.
- Aufruf: `claude -p --bare` mit `--settings` (nur `apiKeyHelper`, kein OAuth/Keychain), `--model` nur `claude-sonnet-5-5`/`claude-opus-5-5`, `--max-budget-usd` je Auftrag, `--output-format json` (Kosten aus `total_cost_usd` ins Verbrauchsbuch), `--no-session-persistence`.
  Gesamtdeckel 190 USD; ist das Verbrauchsbuch unlesbar, bricht der Start ab. Eigener Worktree `dienstplaner-api`, Zweig `api/ueberbrueckung`, Sperrdatei gegen gleichzeitiges Schreiben.
- Werkzeuge im nicht-interaktiven Betrieb: Context Mode, Serena, RTK, Graphify, Repomix, Ponytail und ECC sind auf dem Lenovo **nicht installiert**; `--bare` lädt ohnehin keine Plugins/MCP-Server. Es wird nichts nachinstalliert; Git, Node, Vitest und ripgrep genügen.
- **Ehrliches Restrisiko:** Die Bash-Sperrliste ist musterbasiert und umgehbar; `~/.ssh` ist für einen API-Worker lesbar. Daher Start nur auf Ihren ausdrücklichen Befehl, ein Worker, Ergebnisse prüfe ich vor jeder Zusammenführung.
- Rückkehr nach Wochenreset: `centric-api zurueck` sperrt den Modus; ich prüfe `api/ueberbrueckung` und führe zusammen.
- Status: Schlüssel nicht hinterlegt (D3); kein Test, keine Kosten.

---

## 9. Betreiberfragen (gebündelt)

| Nr. | Frage | Hintergrund | Vorschlag |
|---|---|---|---|
| F1 | Monatsabschluss über einen Platzhalter-Planungscode: sperren oder weiter nur als „Platzhalterzugang“ protokollieren? | Stempelkorrekturen über Platzhalter sind seit R9 gesperrt; der Abschluss selbst nicht. | sperren (wie Korrekturantrag) |
| F2 | Gilt ein Tarifwechsel als „neue Buchung“ im Sinne von Nr. 2 (nur aktuelle Preisversion)? | Bisher konservativ so umgesetzt. | bestätigen |
| F3 | Sollen planende Beschäftigte ein eigenes Konto mit selbst bestätigter Adresse bekommen? | Einziger Weg, das Einzelrecht „Lohnfreigabe“ in Betrieben mit nur einer Leitung überhaupt vergeben zu können (sonst nur zweite Leitung). | ja, mit 30-Tage-Frist und Ausweisnachweis (gebaut, dunkel) |
| F4 | Dürfen Leitung/Planung die **eigene** Stempelzeit selbst korrigieren? | Entscheidung 29.11. Nr. 4: Vier-Augen bleibt. R9 zählt und zeigt Selbstfreigaben der zweiten Person, sperrt aber nicht. | Zählung + Sichtbarkeit genügt, oder Sperre (Ihre Wahl) |
| F5 | Z7: Grenzwert der Bremse `einladung-annehmen` (gebaut: 200 je 300 s). | Paket sieht Betreiberentscheidung vor. | 200/300 s bestätigen |
| F6 | P20 / E-21: Stichtag und Passwortwechsel für alte Kalender-Feeds ohne Herkunft. | Altfeeds laufen weiter. | Stichtag 01.02.2027 |
| F7 | R1 / P2-17: Ampel bei nicht festgelegtem Bedarf (Kategorie C seit 24.11.). | Gebautes Verhalten bleibt bis dahin. | gebautes Verhalten bestätigen |
| F8 | R14: fachliche Abnahme der Budgets eigener Vorgaben. | Fachliche Prüfung durch Sie. | Abnahmetermin nennen |
| F9 | B2: Berichtigung nach Art. 16 bei ausgeschaltetem Modul (mit Datenschutz). | Bis dahin keine Codeänderung. | Entscheidung mit Datenschutz |
| F10 | B5 / E-20: Nachlauf S2/S5 der Serversicherung braucht Ihren Handstart. | – | Termin nach E-8 |
| F11 | API-Minimaltest freigeben (max. 0,60 USD, keine Projektänderung). | Erst nach D3. | – |

---

## 10. Prognosen

- Nach E-8 und gebündeltem Deploy (vorbereitet, Rückweg belegt): live / live geprüft steigen voraussichtlich um 15–20 Funktionen → Funktion etwa 86–88 %, Gesamt etwa 87–89 %.
- Ohne E-8 ist der Zuwachs auf „entwickelt“ begrenzt (13 teilweise; Rest überwiegend Betreiber/Produktion): höchstens etwa +2 Punkte.
- Heute bis 19:00: W60 und W67 auf `origin`, W68 abgeschlossen (inkl. `zustand/`-Verträglichkeit), W69 Browser-/WCAG-Prüfung der dunklen Flächen (Worker 46, läuft).

---

## 11. Nutzen externer Repositories

- mattpocock/skills: nur Prinzipien (kleine, prüfbare Aufträge; test-first) – angewandt in jeder Worker-Anweisung; nichts installiert.
- coreyhaines31/marketingskills: für die kommerzielle Phase vorgemerkt; nicht genutzt.
- TokenEconomizer, Cua Driver: vorgemerkt, nicht installiert. Keine neue Architektur, keine kostenpflichtigen Dienste.

---

Nächster regulärer Bericht: **19:00 Uhr**.
