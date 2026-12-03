# CENTRIC – Fortschrittsbericht 03.12.2026, 14:17 MEZ (Cron d8d6b32c)

Sollzeit 14:17 MEZ · Istzeit 14:17 MEZ · Zeitraum seit `1217-FORTSCHRITT.md` (12:17–14:17 MEZ).
Grundlage: `docs/CENTRIC-FUNKTIONEN.md` (aus `docs/kennzahlen/*.json`, `werkzeug/kennzahlen.mjs`), git-Historie von `acc45/steuerung-archiv`, Rückmeldungen der Worker, Messung auf dem Lenovo und lesend per SSH auf dem VPS.

## Kurz

- **Produktion:** `centric-dp:ba1ceff` läuft healthy seit 12:49 MEZ. `/gesund` gibt 200, die Website gibt 200. Die letzte Sicherung lief 11:49 UTC, Ergebnis ok. In diesem Zeitraum gab es keine Produktionsänderung.
- **acc45 war rot und ist eingegrenzt:**
  - Seit dem Merge der Preisquelle (W12, 97890c35) waren 111 Tests rot. Ursache waren zwei neue Serverfelder in der Differenzbasis und ein Quelltext-Pin. Die Abweichung ist gewollt; die Basis wurde mit Begründung nachgeführt, nichts entschärft (28f08abe).
  - Dazu kamen sechs ältere rote Dateien. Zwei sind behoben (W3 a8090e44, W4 fb9ff448), drei zieht W3 gerade nach (inventur-konsole-Neubau, zwei Pins), eine ist reine Last (wp48-6, einzeln grün).
  - Prozessfehler des Koordinators: 48e94071 wurde ohne vollen Lauf gepusht. Ab jetzt wird erst nach vollem Lauf gepusht.
- **Lokal integriert, noch nicht gepusht:**
  - Fixe von W12, W4 und W3;
  - W8 Rechtsprüfungsbündel und A-4-Routen;
  - W4 S-7 Raumkennungen;
  - W6b Intelligence Stufe 2;
  - W11 E7-1 Ablösebuch, Schalter aus;
  - W5 S-6, S-2 und S-1 (Verschlüsselung, Löschvorschau, Konzept; alles hinter Schaltern, Vorgabe aus).
  - Typen, Lint, Verdrahtung (739) und Kennzahlen sind sauber. Der volle Lauf läuft, gepusht wird erst danach.
- **Gesamtfortschritt:** 77,1 % (12:17: 75,8 %).

## 1. Funktionen: entwickelt, live, live geprüft

127 Funktionen (`docs/CENTRIC-FUNKTIONEN.md`):

| Spalte | ja | teilweise | nein |
|---|---|---|---|
| entwickelt | 104 | 23 | 0 |
| live geprüft | 42 | 31 | 54 |

- Blockiert: 66, davon extern bzw. beim Betreiber 12, entschieden und in Umsetzung 35, interne Arbeit oder Prüfung 19.
- Fehlerhaft: 0.
- Seit 12:17 ist nichts neu live; der nächste Deploy folgt nach dem grünen Push.

**In diesem Zeitraum fertig und geprüft (Review ohne High oder Medium bzw. Befunde behoben):**
- **W7 Zusage-Mitteilung:** eigener Typ `einsatzZugesagt`, nicht dringend, nur an Personen mit Planrechten.
- **W7 P18 (dunkel):**
  - Erstveröffentlichung benachrichtigt alle Eingeplanten.
  - KI-Kennzeichnung gezählt, der Hinweis bleibt aus.
  - Eine Migration überschreibt keine Veröffentlichung.
  - Die Wiederherstellung ist eine geprüfte Fassung: Bei sperrenden Befunden landet sie als Entwurf (Entscheidung des Koordinators E-1), heute bleibt veröffentlicht.
  - Die Entwurfsansicht (10b) ist gebaut, noch nicht eingehängt.
- **W9 Lohn (dunkel):**
  - Aufbewahrung der Lohnunterlagen;
  - Lohnarten-Editor;
  - Lohnart 1200 als Konto oder Zuwachs (Zuwachs = Ist − Soll);
  - Zuschlagsbasis je Art, Pausenverteilung als Annahme gekennzeichnet;
  - zweite Freigabe beim ersten Export, mit Ausnahmeweg bei nur einer berechtigten Person (Pflichtbegründung, Vermerk).
- **Nachprüfung W10 (14:20):** Zwei neue Medium, beide mit Probe belegt; die Fixe sind beauftragt, nichts davon ist integriert.
  - **M-15 (W9):** Die einzige Leitung kann die Zählung für den Ausnahmeweg selbst herbeiführen. Sie setzt den Austritt der zweiten Leitung und bestätigt dann allein.
  - **M-16 (W7):** Am Monatsletzten wird der heutige Tag nicht gepinnt.
  - Dazu zwei Low: L-37 (zwei Schutzaussagen in den Tests verloren) und L-38.
- **W11 E7-1 Ablösebuch:**
  - zweiphasig (Vormerkung);
  - Rücksprung des Zustands wird bei Start und in `/gesund` erkannt;
  - ausstehende Einrichtungen sind erfasst.
  - Offen vor dem Einschalten: B1. Variable und Volume `widerrufbuch-letzte` fehlen in der Produktion (vom Koordinator geprüft).
- **W6b Intelligence Stufe 2 (dunkel):** Kostenbuchung fail-closed, Wiederholungen werden nachreserviert, echte Eingabeobergrenze, Modellkatalog gegen die offizielle Doku geprüft.
- **W4 S-7:** zufällige Raumkennungen. Eine explizite Kennung mit Namensteil wird außerhalb der Tests abgewiesen.
- **W5 S-6, S-2:** gpg-Verschlüsselung lokaler Kopien und der Rückwegkopien. Zustand wird nie zurückgetauscht. Die restic-Löschvorschau macht nur `--dry-run`.

## 2. Gesamtfortschritt und Berechnung

77,1 %. Formel nach `werkzeug/kennzahlen.mjs`:
- Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · live geprüft;
- Gesamtfortschritt = (Funktionswerte + Ansichtswerte) / (Funktionen + zutreffende Ansichten).
- Funktionsfortschritt 74,6 %, Design 83,8 %.

## 3. Prognose

- Unverändert: Die technische Fertigstellung der entschiedenen Punkte (E-1 bis E-16, Abschluss §1–8, S-1 bis S-10) liegt im Bereich 05.–12.12.2026.
- Die volle Live-Prüfung hängt an den Betreiberpunkten unten. Das Abschlussdatum hängt daran und an der Rechtsprüfung.

## 4. Design

47/47 Ansichten umgesetzt, 12 deckungsgleich abgenommen, 25 mit geringer Abweichung, 4 mit Abweichung, 6 nicht vergleichbar. Designfortschritt 83,8 %.

## 5. Externe Repositories

Wie zuvor: nicht eingesetzt, kein Bedarf in diesem Zeitraum.

## 6. Ressourcen, Workerzahl, Modelle

- **Lenovo:** 14 Kerne, Last 15,0 / 16,7 / 21,2. RAM 48 GB, davon 42 GB verfügbar, Swap 0 von 16 GB. Platte 2 % belegt (938 GB frei). I/O-Wartezeit 3 %. 57 vitest-Prozesse (voller Lauf des Koordinators plus Worker-Läufe), keine Browserprozesse.
- **VPS:** Platte 11 % belegt, Container healthy.
- **Workerzahl (§8):** bleibt bei 14. RAM und Swap haben Reserve. Die CPU ist während voller Läufe ausgelastet, das zeigt sich als Last-Timeouts einzelner Tests. Deshalb laufen volle Läufe mit `--maxWorkers=4`, und Timeouts werden einzeln gegengeprüft.
- **Aktive Worker:**

| Worker | Auftrag |
|---|---|
| W3 | Pins und Neubau, danach Entwurfsansicht einhängen |
| W4 | Website-Preise aus der Preisquelle |
| W5 | S-1-Nachzug D-1/D-2, danach S-8 |
| W7 | P18-12 |
| W9 | Lohn Punkt 6–8 |
| W10 | Nachprüfung W9/W7 |
| W11 | E7-1 B1/B2, danach S-4/S-5 |
| W12 | M-1/M-2 Preise |

  Wartend: W6b, W8, W13, W14, W1 (Live-Prüfung erst nach dem Deploy). W2 läuft im Hintergrund.
- **Modelle:** Reviews mit Opus (W10, W13, W14, W6b); Umsetzung mit Sonnet und Opus. Genaue Token-Zahlen sind nur je Agentenlauf sichtbar, eine Gesamtquote ist nicht messbar.

## 7. Entscheidungen des Koordinators in diesem Zeitraum

- **P18 Wiederherstellung (E-1):** Sperrende Befunde machen künftige Tage zum Entwurf, heute bleibt veröffentlicht. Zurückgespielte Stammdaten sind als Notweg zulässig, werden aber mit Person und Tag als „wirkt sofort“ gemeldet.
- **Preise:** Die zentrale Konstante `FREIGABE_STAND.grundtarife` steht auf „technisch verfügbar“. Website und App-Rechner zeigen die Preise P-2 bis P-6 mit Stufenhinweis („noch nicht buchbar“); „freigegeben“ erst nach der Rechtsprüfung von Vertrag und AGB. „Kalender-Feed“ und „Mobile Ansicht“ stehen als „in Vorbereitung“.
- **Lohn:** Bei nur einer freigabeberechtigten Person ist eine Selbstbestätigung erlaubt, mit Pflichtbegründung und sichtbarem Vermerk.
- **S-7:** „Betreiber“ und „Betrieb“ gelten als Gattungswörter, nicht als Namensteil.

## Wartet auf dich

Unverändert seit 12:17:
- Fortsetzung Abschnitt 9 der Abschlussentscheidung und Teil D der Preisentscheidung.
- Im IONOS-Kundenbereich nachsehen:
  - Acronis-Plan und Aufbewahrung;
  - Versionierung und Lifecycle des Object Storage.
  - Daraus ergibt sich, welche Sicherungsvariante tragbar ist.
- Zugangserneuerung (Authenticator); danach wird der Ursprungsschlüssel entfernt.
- Anthropic-Schlüssel und AVV für Intelligence.
- Pakete in Prüfbetrieb A, T6/R7/R8 Business, Kundenrolle-Anonymisierung (a/b/c).

Neu:
- **Freigabevorlage Sicherungen (S-2) mit Variantenwahl.** Kommt, sobald W5 D-1/D-2 nachgezogen hat und die Löschvorschau auf dem VPS gelaufen ist.
- **Kopienschlüssel.** Erst bei Aktivierung der Verschlüsselung: den Kopienschlüssel zusätzlich in deiner Passwortverwaltung ablegen.

## Nachtrag 14:55: Kontingent, Tokenverbrauch, RTK / Context Mode / ccusage

Anlass: Laut Betreiber reicht das Wochenkontingent beim derzeitigen Verbrauch voraussichtlich bis Samstagabend; zurückgesetzt wird Dienstagmittag. Eine weitere Erhöhung der Workerzahl ist ausgeschlossen, und ab jetzt gilt kontingentoptimierter Dauerbetrieb.

**Cron d8d6b32c:**
- Er ist aktiv (`47 7,9,…,5 * * *` in der Sitzungszeit). Um 14:17 hat er ausgelöst, der Bericht wurde geschrieben.
- Er lag nur lokal: Gepusht wird nach Regel erst nach einem grünen Volllauf, und der Lauf des integrierten Stands war noch nicht fertig.
- Ab jetzt werden Berichte unabhängig davon sofort als eigener Doku-Commit auf `origin` gepusht. Dieser hier ist `e9194a67`.

**Tokenverbrauch 03.12. bis 14:00 MEZ, gemessen:**
- Methode: Auswertung der lokalen Claude-Code-Protokolle (`~/.claude/projects/…/*.jsonl`, 25 Dateien: Koordinator und alle Worker), dedupliziert nach Nachrichten- und Request-ID. Das ist dieselbe Datenquelle, die ccusage liest.
- Wie viel davon auf das Wochenkontingent angerechnet wird, legt Anthropic nicht offen. Die Zahlen sind Rohtokens, keine Kontingentprozente.

| Modell | Anfragen | Ausgabe | Cache geschrieben | Cache gelesen | Eingabe ungecacht |
|---|---|---|---|---|---|
| Sonnet 5.5 | 11 438 | 8,12 Mio. | 42,2 Mio. | 2 801 Mio. | 24 462 |
| Opus 5.5 | 6 275 | 4,69 Mio. | 29,3 Mio. | 1 458 Mio. | 13 224 |

- Modellquote nach Ausgabe: Sonnet 63 %, Opus 37 %.
- Ausgabe je Stunde (UTC):
  - 03–07 Uhr: 0,04 bis 1,2 Mio.
  - Spitze 10–12 Uhr: 2,1 bzw. 2,5 Mio.
  - 13 Uhr: 0,9 Mio.
- Befund: Rund 98 % aller verarbeiteten Tokens sind **Cache-Lesezugriffe**. Jede Runde eines Workers liest seinen ganzen bisherigen Kontext erneut. Der Verbrauch hängt also vor allem an der **Zahl gleichzeitig laufender Worker × Länge ihres Kontexts × Zahl ihrer Runden**. Die Ausgabelänge spielt dagegen kaum eine Rolle.

**RTK, Context Mode, ccusage: tatsächlicher Einsatz (ehrlich):**

| Werkzeug | Installiert | Eingesetzt | Gemessene Einsparung | Grund |
|---|---|---|---|---|
| RTK | nein | nein | 0 (nicht gemessen) | Der Einsatz braucht einen Hook in den globalen Claude-Code-Einstellungen. Globale Einstellungen ändern ist untersagt. |
| Context Mode | nein | nein | 0 (nicht gemessen) | Es braucht Node ≥ 24.15 und eine MCP-Registrierung, also eine Konfigurationsänderung. Bisher kein Einsatz. |
| ccusage | nein | nein, ersetzt durch eigene Auswertung derselben Protokolle | – | Die Messung oben liefert dieselben Rohdaten ohne Installation. |

Damit gibt es **keine messbare Einsparung durch diese Werkzeuge**. Bisherige Berichte führten sie unter „nicht eingesetzt“; das bleibt so.

Hinzu kommt: RTK und Context Mode setzen bei der Shell- bzw. Tool-Ausgabe an, also beim ungecachten Eingabeanteil. Der ist hier mit unter 0,1 % verschwindend klein. Auch richtig eingesetzt wäre ihr Hebel klein gegenüber dem Cache-Lesen langer Worker-Kontexte. Das ist eine Abschätzung, keine Messung.

**Kontingentoptimierter Dauerbetrieb, ab sofort:**
1. **Aktive Worker 14 → 6.** Es bleiben W3 (App/P18-Einhängen), W5 (Sicherung), W7 (P18), W9 (Lohn), W11 (E7-1/S-4) und W12 (Pakete). Alle laufen mit Sonnet.
2. **Pausiert:** W1, W2, W4 (nach dem laufenden a11y-Lauf), W6b, W8 und W13. Sie bekommen keine neuen Aufträge, nur nach Bedarf einzelne.
3. **Reviews:** Es gibt nur noch einen Opus-Reviewer im Wechsel (W10, W14 beendet seinen laufenden Review). Reviews werden gebündelt statt je Commit, nur bei Sicherheits-, Daten- und Geldwirkung. Reine Pin- und Text-Nachzüge prüft der Koordinator selbst.
4. **Worker arbeiten Punkt für Punkt** mit einer kurzen Meldung je Hash. Sie warten nicht mit Abfrageschleifen auf eigene Testläufe, und ihre Zusammenfassungen werden nicht wiederholt.
5. **Koordinator:** Integration in größeren Blöcken, weniger Zwischennachrichten. Die Zweistundenberichte bleiben, aber kompakt.
6. **Vorrang bis Samstagabend:** Grünen Stand pushen und deployen. Nach Prüfung live gehen: Intelligence-Stufe-2 dunkel, S-7, Rechtsprüfungsbündel, Preise mit Stufenhinweis (App und Website). Dazu W1 einmal für die Live-Prüfung. Alles, was danach offen bleibt, steht in `CENTRIC-STAND.md`, damit es nach der Zurücksetzung am Dienstag ohne Neuplanung weitergeht.
