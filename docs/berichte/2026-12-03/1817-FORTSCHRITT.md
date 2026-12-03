# CENTRIC – Fortschrittsbericht 03.12.2026, 18:17 MEZ (Cron d8d6b32c)

Sollzeit 18:17 MEZ · Istzeit 18:17 MEZ · Zeitraum seit `1617-FORTSCHRITT.md` (16:17–18:17 MEZ).
Grundlage:
- `werkzeug/kennzahlen.mjs`;
- git-Historie `acc45/steuerung-archiv`;
- Worker-Rückmeldungen;
- Messung auf dem Lenovo und per SSH (centric-vps);
- Tokenauswertung der Sitzungsprotokolle.

## Kurz

- **Produktion:** unverändert `centric-dp:fff3cbf8`, healthy seit 15:22 MEZ, `/gesund` 200. In diesem Zeitraum gab es keine Produktionsänderung.
- **Website-Überarbeitung mit Hallmark:**
  - fertig, unabhängig reviewt und zusammengeführt;
  - Paket `813555b9` liegt auf dem VPS, die Prüfsummen stimmen (26 Dateien);
  - **die Auslieferung braucht deinen sudo-Befehl** (siehe unten).
- **Entwickelt und zusammengeführt:**
  - E-6-Rest: Moduleinstellungen, Anlagen, Kennzahlen;
  - Z10-Nachweis (drei von vier Sperrgründen waren schon erledigt, eine Prüflücke ist geschlossen);
  - E7-W-Nachbesserung (vier Low-Befunde, noch auf dem eigenen Zweig, dunkel).
- **Volllauf** auf `813555b9`: 742/742 Dateien, 19 447 Tests, Typen 0, Lint sauber, Verdrahtung und Kennzahlen ok.
- **Gesamtfortschritt:** 77,3 % (vorher 77,1 %). Funktionsfortschritt 74,9 %.

## 1. In diesem Zeitraum fertig

| Arbeit | Worker | Ergebnis | Stand |
|---|---|---|---|
| Sitzungsstart ergänzt statt überschreibt | Koordinator | `einhaengen.py an/aus/zeigen` mit Sicherung, Protokoll und gezieltem Rückbau; vier Fälle in einer Projekt-Attrappe erprobt | 2475ab55 |
| Repomix fest gepinnt | Koordinator | 1.19.0 (MIT), lokal in `.werkzeuge/rpx`, keine Telemetrie im Paket gefunden | 2475ab55 |
| E6-3 Moduleinstellungen | W15 | Parametermaske für Kontimodelle, nur `org.edit`, 11 Tests | f20be54c |
| E6-6 Anlagen | W15 | Leerer Zustand verweist auf „Anlagen pflegen“, Schild „Anlage“ | 453b7dfb |
| E6-7 Kennzahlen M1–M12/K1–K4 | W15 | Blocker sachlich, Status unverändert (keine Live-Prüfung ohne Paket im Prüfbetrieb) | f915e54b |
| E7-W Review | Opus (frisch) | keine High/Medium, 4 Low | – |
| E7-W Low L1–L4 und Testschwächen | W17 | je Befund vorher roter Test; verlorene Vertragsadress-Prüfung wiederhergestellt (vom Koordinator entdeckt) | `w17/e7w-nachbesserung` dbebb0f7, dunkel, nicht im Hauptstand |
| Z10 Sperrgründe | W18 | I.11, H1, O1 waren erledigt; Prüflücke O1 geschlossen (Gegenprobe: ohne Ablösebuch schlägt nur der neue Test fehl) | 47f60456, bf8e647f |
| NUL-Byte in `kontowiederherstellung-zugang.mjs` | Koordinator | als Escape geschrieben, Wert unverändert | 36fb4df1 |
| Website Hallmark-Redesign | W16 | drei Runden mit unabhängigem Review, siehe Abschnitt 4 | 7c39cd4f, 9fc52d72, c3b48435 |

**Nacharbeit:** Beim Umbau der E7-W-HTTP-Tests ging eine sicherheitsrelevante Assertion verloren (Zustellung nur an die Vertragsadresse). Der Koordinator hat sie beim Nachprüfen der entfernten `expect`-Zeilen gefunden. Sie ist jetzt schärfer wiederhergestellt; alle 31 entfernten Assertions haben gleichwertigen Ersatz.

## 2. Gesamtfortschritt und Berechnung

- Gesamtfortschritt **77,3 %** (134,53 von 174 Einheiten).
- Funktionsfortschritt **74,9 %**: 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft, gemittelt über 127 Funktionen.
- Designfortschritt **83,8 %**.

| | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 105 | 22 | 0 |
| live | 92 | 25 | 10 |
| live geprüft | 43 | 30 | 54 |

- Die Website-Überarbeitung zählt erst nach Auslieferung und Live-Prüfung.
- Moduleinstellungen und Anlagen gehen mit dem nächsten App-Deploy live.

## 3. Prognose

- Nach der Website-Auslieferung und der Live-Prüfung steigt Website (86,0 %) um den Live-Anteil der Paketseiten.
- Der nächste App-Deploy bündelt E6-3/E6-6 und Z10-Nachweis.
- Die Module M1–M12/K1–K4 werden erst live geprüft, wenn ein Paket in einem Prüfbetrieb freigeschaltet ist. Das braucht den Betreiberzugang mit zweitem Faktor (Zugangserneuerung).

## 4. Design: Website mit Hallmark

**Werkzeug:** Hallmark 2.0.0 (Commit 04977e15f3df, MIT), projektlokal unter `.werkzeuge/hallmark`.
- Sloplint mit Browser über `.werkzeuge/bin/sloplint`: lokales Chromium, puppeteer-core 24.43.1 lokal.
- Kein Modellaufruf: Die Bildgenerierung `imagegen.mjs` über die kostenpflichtige Together-API wird nicht benutzt.

**Ablauf nach Hallmark `redesign.md`:**
1. Before-Erfassung aller 14 Seiten, Audit.
2. Picks-Plan, Custom-Richtung „der Plan als Bogen“: Linien und Weißraum statt Karten, Petrol als einziger Akzent, 400/600, eine Spaltenlücke, 4px-Raster.
3. Redesign allein in `website/build.py`.
4. Kept-Prüfung.

**Sloplint:**
- vorher 203 FAIL, 122 REFLEX, 74 WARN;
- nachher 0 FAIL, 0 REFLEX;
- sechs REFLEX-Gates begründet ausgesetzt; die Begründungen stehen im Stilblock.

**Kept:** Links 37/37, Felder 9/9, Skript-Anknüpfungen 61/61. Der Rechner liefert bei 12 Kombinationen dieselben Werte wie vorher.

**Unabhängiger Designreview** (Opus, frischer Kontext, eigene Aufnahmen bei 320/390/1440 px, hell und dunkel):

| Runde | Urteil | Befunde | Kategorien |
|---|---|---|---|
| 1 (7c39cd4f) | nicht reif | 1 Blocker (abgeschnittene Zuschlagstabelle), 7 Major, 4 Minor, 3 Desktop-Rückschritte | meist 3/5, Abstände, Konsistenz und Detail 2/5 |
| 2 (9fc52d72) | nicht reif | Branchenseite: Status so groß wie Preis; lose Statuszeilen; Leerstreifen unter dem Plan | meist 4/5 |
| 3 (c3b48435) | vom Koordinator an Aufnahmen nachgeprüft | alle drei Pflichtpunkte und drei Restpunkte behoben | – |

**Ergänzend eingesetzt, ohne eigenen Designprozess:**
- Apple Design und Taste Skill als Leitlinien;
- MWG für CSS, Responsive und a11y;
- Playwright und axe: `e2e/website-pruefsatz` 31/31, axe 0 bei 320/390/768/1280 hell und dunkel.

**Erhalten bleiben:**
- Preise und Rechenlogik;
- Stufenkennzeichnung je Betrag;
- CSP und Schalter.

**Branchenstatus:** jetzt sachlich „technisch fertig, im Testbetrieb freischaltbar“. Beim Bereitschaftsdienst steht, dass die Anrechnung noch nicht ins Stundenkonto fließt.

**Grenze:** Geprüft ist nur in Chromium; Firefox und WebKit sind lokal nicht installiert.

## 5. Externe Werkzeuge (tatsächlicher Einsatz)

| Werkzeug | Einsatz in diesem Zeitraum | Nutzen |
|---|---|---|
| Hallmark + Sloplint | Audit, Redesign, Gates, Kept-Prüfung | 203 → 0 FAIL; gefundene Muster: Glas-Kopf, Kartenrezept auf 9 Selektoren, 5 Spaltenlücken |
| Repomix 1.19.0 (gepinnt) | kompakte Kontexte für Worker | kein `npx @latest` mehr |
| graphify | Betroffenheitsanalyse W15/W17 | gezielte Tests statt Volllauf je Worker |
| MWG | CSS/a11y-Abfragen W16 | – |
| fast-check | im Volllauf (Preisberechnung) | – |
| Playwright/axe | Vorher-Nachher-Bilder, e2e-Prüfsatz | Grundlage des Designreviews |
| Context Mode, Serena, Ponytail-/ECC-Plugins | vorbereitet, Einhängen erst beim nächsten Sitzungsstart | – |
| Cua Driver | Erprobung nach Dienstag geplant | – |

## 6. Ressourcen, Workerzahl, Modelle, Verbrauch

**Lenovo (18:17):**
- Last 0,27 / 0,50 / 1,72.
- RAM 1,9 von 48 GB belegt, 46 GB verfügbar. Swap 0.
- Platte 18 von 1007 GB. I/O ruhig (98 % idle).
- Ein liegengebliebener `http.server` aus einer früheren Prüfung wurde beendet. Sonst laufen keine Test- oder Browserprozesse.

**VPS:**
- `centric-dp:fff3cbf8` healthy (3 h), Caddy healthy.
- Last 0,01. Platte 24 von 232 GB.

**Worker (§8):**
- Im Moment arbeitet keiner. W15–W18 und beide Reviews sind abgeschlossen.
- Rahmen nach der Betreibervorgabe von 16:45: ein dauerhaft arbeitender Sonnet-Worker, bei Bedarf ein zweiter, höchstens zwei gleichzeitig einschließlich Reviewer. Opus nur gezielt. Das wurde eingehalten; gleichzeitig waren nie mehr als zwei aktiv.

**Modelle:**
- Sonnet für W15–W18.
- Opus zweimal gezielt: E7-W-Sicherheitsreview und Designreview mit Nachprüfung.

**Verbrauch je Stunde, gemessen** (dedupliziert, alle Agenten, UTC):

| Stunde | Ausgabe | Cache gelesen |
|---|---|---|
| 12 (vor dem Sparbetrieb) | 1,85 M | 574 M |
| 13 | 1,48 M | 452 M |
| 14 | 0,03 M | 15 M |
| 15 | 0,10 M | 34 M |
| 16 | 0,39 M | 104 M |
| 17 (bis 17:17) | 0,00 M | 1 M |

- Seit der Freigabe des Dauer-Workers (16:45) steigt der Verbrauch wieder. Er bleibt aber bei rund 20 % des Niveaus vor dem Sparbetrieb, obwohl in diesem Zeitraum fünf Aufträge und drei Reviewrunden abgeschlossen wurden.

**Reviewdauer:** E7-W 2 min 49 s; Design 3 min 56 s, Nachprüfung 1 min 56 s.

## 7. Wartet auf den Betreiber

1. **Website ausliefern** (Termius, sudo):
   `cd ~/build/813555b9/deploy/website && sudo -E ./website-ausliefern.sh ~/build/website-813555b9/dist`
   Danach live prüfen: 14 Seiten, Breiten, hell und dunkel, axe, Rechner, www.
2. **E7-W:** Bestätigungscode an die Vertragsadresse oder Rückruf? Bis dahin dunkel, nicht integriert.
3. **WR-4 (I.6):** Zweitfreigabe für das Zurücksetzen eines Betreiber-Faktors – ein zweiter personengebundener Betreiberzugang oder eine externe Instanz? Und ist das Voraussetzung für Z10, obwohl der Verlustweg Betreibercodes ausschließt?
4. Unverändert:
   - Zugangserneuerung und zweiter Faktor (Voraussetzung für die Live-Prüfung der Module);
   - Rechtsfreigabe der Vertrags- und AGB-Texte;
   - Acronis/Object Storage;
   - Anthropic-Schlüssel und AVV.

## 8. Nächste Schritte

- Nach der Website-Auslieferung: Live-Prüfung, dann Kennzahlen und Stand nachziehen.
- Nächster App-Deploy, gebündelt: E6-3, E6-6, Z10-Nachweis. Danach Live-Prüfung durch einen frischen Worker.
- Dauer-Worker: nächste begonnene Funktion aus `funktionen.json` (Status „entschieden, in Umsetzung“), ohne Betreiberentscheidung umsetzbar.
