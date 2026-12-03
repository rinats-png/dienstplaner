# Erprobung Agent Browser (W9, 2026-12-03)

Nur lokal gegen einen eigenen Server (`server.mjs`, Port 4637, Wegwerf-`CENTRIC_DATEN`, Schalter wie die Produktion laut
`docs/CENTRIC-STAND.md`), erfundener Prüfbetrieb „PRUEFBETRIEB CENTRIC 2026-12-03 A-W9“. Kein Zugriff auf die Produktion.
Ergänzt die Werkzeugerprobung von W5 (`docs/acc45/WERKZEUG-ERPROBUNG-2026-12-03.md`), ersetzt sie nicht.

## 1. Werkzeug

| Punkt | Befund |
|---|---|
| Quelle | https://github.com/vercel-labs/agent-browser (npm `agent-browser`) |
| Version | 0.45.0 (npm, Stand 2026-11-25) |
| Lizenz | Apache-2.0 (Paket und Repository) |
| Art | Rust-Programm mit Node-Hülle; steuert Chromium über CDP; Seiten als Barrierebaum mit Verweisen (`@e1`), ein Befehl je Aufruf, Hintergrunddienst je `--session` |
| Installationsskript | `postinstall` (`scripts/postinstall.js`) verlinkt das native Programm aus dem Plattformpaket oder lädt es von GitHub Releases. Mit `--ignore-scripts` nicht nötig: `@agent-browser/cli-linux-x64-gnu` bringt das Programm mit |
| Was mitkommt | `skills/agent-browser` und `skill-data/` (core, dogfood, electron, slack, vercel, …) als Markdown. **Nicht installiert**: nur als Text gelesen |
| Browser | Vorgabe „Chrome for Testing“ über `agent-browser install`. Hier nicht geladen: `AGENT_BROWSER_EXECUTABLE_PATH` zeigt auf das Chromium von Playwright (`~/.cache/ms-playwright/chromium-1255`) |

**Installation (nur Wegwerfordner, nicht global, keine Hooks):**

```bash
mkdir proj && cd proj && echo '{"name":"ab-probe","private":true}' > package.json
npm install agent-browser@0.45.0 --ignore-scripts --no-audit --no-fund     # 2 s, 2 Pakete
# Aufruf über eine Hülle, die alles im Wegwerfordner hält:
HOME=<wegwerf>/home \
AGENT_BROWSER_EXECUTABLE_PATH=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome \
AGENT_BROWSER_ALLOWED_DOMAINS=127.0.0.1 \
AGENT_BROWSER_SESSION=w9 \
node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser <befehl>
```

- Eigenes `HOME`: Daemon-Sockets, Downloads (`~/Downloads`) und Sitzungszustand landen im Wegwerfordner.
- `--allowed-domains 127.0.0.1` sperrt jede andere Adresse, also auch die Produktion. Für W1 wäre es genau die Prüfadresse.
- Zugangscodes nur über eine Befehlsersetzung an `fill` (`fill 'input#code' "$(code.sh mitarbeiter)"`). Kein Bildschirmfoto,
  solange der Code im Feld steht. `--annotate`-Bilder und Videos des dogfood-Ablaufs erst nach der Anmeldung.
- Aufräumen: `agent-browser close --all`, danach den Wegwerfordner löschen.

## 2. Abläufe (explorativ)

| # | Ablauf | Ansicht | Dauer | Ergebnis |
|---|---|---|---|---|
| E1 | Anmeldung nur mit Tastatur (Tab, Code tippen, Enter), danach Querscrollen und Zielgrößen messen | Beschäftigte, 390 px | ≈ 6 s | Anmeldung per Tastatur möglich. Kein Querscrollen (`scrollWidth` 390). Kein Ziel unter 24 px in der Anwendung |
| E2 | Fokusreihenfolge „Heute“ (16 × Tab), Reiterwechsel per Enter | Beschäftigte, 390 px | ≈ 20 s | Jeder Halt hat eine sichtbare Fokusmarke (3 px). Reiter tragen `aria-current="page"`. Nach dem Reiterwechsel bleibt der Fokus auf dem Reiter; der nächste Tab verlässt die Seite (Befund AB-2) |
| E3 | „Kalender abonnieren“ per Tastatur | Beschäftigte, 390 px | ≈ 3 s | Meldung „Kalenderdatei erstellt.“, Datei `schichten_…_2026-12.ics`. Darin stehen die Termine im **Jahr 2053** (Befund W9-B1 in `W9-BEFUNDE-2026-12-03.md`) |
| E4 | Schnellsuche Strg K „Urlaub“, Enter | Leitung, 1440 px | ≈ 7 s | Erster Treffer „Jahresansicht · Urlaubsplanung“, nicht „Anträge“ wie in der Liveprüfliste D17 (Befund AB-1) |
| E5 | Anmeldeseite: Zielgrößen und Fehlermeldung bei falschem Code | öffentlich, 390 px | ≈ 4 s | Falscher Code: `alert` „Unbekannter Zugangscode.“. Vier Textknöpfe sind nur 15–16 px hoch (Befund AB-3) |
| E6 | Apple-Design-Prüfvorlage an drei Ansichten (Abschnitt 4) | Anmeldung 390, Heute 390, Jahresansicht 1440 | ≈ 10 s | Siehe Abschnitt 4 |

**dogfood-Ablauf** (`skill-data/dogfood/SKILL.md`): nur als Vorlage gelesen und in E1–E6 befolgt: Sitzung, `snapshot -i`,
`errors`/`console` je Seite, Belege. Die Vorgabe „5–10 Befunde finden“ habe ich bewusst nicht übernommen (keine künstliche
Fehlerquote): Gemeldet ist nur, was sich wiederholen ließ. `record`-Videos habe ich nicht genutzt, weil Bild und Video sonst die
Anmeldung mit Code zeigen könnten.

## 3. Nutzen gegenüber Playwright

| Kriterium | Agent Browser | Playwright (e2e/live/ablaeufe.live.mjs) |
|---|---|---|
| Einstieg | 2 s Installation, Browser von Playwright mitgenutzt, sofort bedienbar | Projekt hat Playwright schon. Ein neuer Ablauf mit Hilfen kostete ≈ 2 h für 10 Abläufe (Selektoren, Wartebedingungen) |
| Erkunden | Sehr gut: Barrierebaum mit Verweisen. Jeder Schritt einzeln, Ergebnis sofort | Mittel: erst Spec schreiben, dann laufen lassen; ich habe dafür ein eigenes Erkundungsskript gebraucht |
| Wiederholbarkeit, CI, Übergabe an W1 | Schwach: Befehlsfolgen in Shell, Verweise veralten nach jeder DOM-Änderung, keine Assertions | Stark: Proben mit erwartet/tatsächlich, Befundbericht, Bilder, `CENTRIC_LIVE_BASIS` |
| Zwei Rollen gleichzeitig | Möglich mit zwei `--session`, aber von Hand abzustimmen | Zwei Kontexte in einem Test, Serverstand dazwischen über die API |
| Tastatur, Fokus, Telefonbreite | Schnell und direkt (`press Tab`, `eval`, `set viewport`) | Möglich, aber umständlicher zu erkunden |
| Gefundene Befunde (dieser Lauf) | AB-1 Schnellsuche, AB-2 Fokus nach Reiterwechsel, AB-3 Zielgrößen Anmeldung, dazu B1 (ICS 2053) bestätigt | B1 ICS 2053, B2 „Abonnieren“ ist nur eine Monatsdatei, B3 Personen mit Eintritt im Monat fehlen im Plan, B4 Sondereinsatz nicht löschbar, Listenbefunde L1–L3 |
| Risiko | Hintergrunddienst je Sitzung (Leerlauf 1 h); `eval` führt beliebigen Code aus; Skills/Hooks würden sich bei globaler Nutzung einklinken (hier nicht installiert) | bekannt, im Projekt eingehegt |

**Empfehlung:** Agent Browser als Erkundungswerkzeug für Telefonbreite, Tastatur und schnelle Einzelfragen eignet sich, nur
projektlokal mit eigenem `HOME` und `--allowed-domains`. Wiederholbare Prüfungen und alles, was W1 auf den Prüfbetrieb
überträgt, bleiben bei Playwright. Nicht global installieren, die mitgelieferten Skills nicht aktivieren.

## 4. Apple-Design-Prüfung (Vorlage: emilkowalski/skills, apple-design/SKILL.md, nur gelesen)

Gemessen über berechnete Stile und Stilregeln (`design.js` im Wegwerfordner), drei Ansichten: Anmeldung (390), Heute der
Beschäftigten (390), Jahresansicht der Leitung (1440).

| Bereich | Vorlage | Gemessen | Bewertung |
|---|---|---|---|
| Interaktion: Druckzustand | `:active` mit `scale(0.97)`, 100 ms `ease-out`, Reaktion beim Drücken | Einzige `:active`-Regel: `.btn:active { transform: translateY(0.5px) }`. Karten und Reiter der Telefonschale (`.m-tabs button`, Kacheln „Mehr“) haben keinen Druckzustand | **abweichend**: Auf dem Telefon fehlt eine Rückmeldung beim Antippen der Kacheln und Reiter |
| Interaktion: Zielgrößen | ≈ 44 pt, Trefferfläche ~10 px um Ziele | Anwendung: keine Ziele unter 24 px; Heute (390) 1 von 15 unter 44 px; Jahresansicht 20 von 22 unter 44 px (Desktop, unkritisch). Anmeldung: 4 Textknöpfe 15–16 px hoch | Anmeldung abweichend (AB-3); WCAG 2.5.8 hält über den Abstand (≈ 35 px zwischen den Mitten) |
| Rückmeldung | Status, Abschluss, Warnung, Fehler; Prüfung am Feld | Statuszeile nach Aktionen („Zeit freigegeben.“, „Ausgeschrieben · 5 Personen unterrichtet.“ mit „Rückgängig“), Feldfehler mit `role=alert` und `aria-invalid` (R8), falscher Code als `alert` | **gut**. Rückgängig ist vorhanden (Vorlage: „Agency“) |
| Typografie | Systemschrift oder bewusst gewählt; Fließtext Zeilenhöhe ≈ 1.5; große Schrift enges Spacing; `rem`/`em` | Instrument Sans mit Systemersatz. H1 26 px/600, −0,52 px (390) bzw. 32 px/640, −0,96 px (1440): passt. Fließtext 14,5 px mit `line-height: normal` (≈ 1,2). Schriftgrößen in px, Wurzel 16 px | **teilweise**: Fließtext zu eng gesetzt; px-Größen folgen keiner größeren Systemschrift |
| Bewegung | Federn ohne Nachschwingen, 100–400 ms, nur `transform`/`opacity`; reduzierte Bewegung als Überblendung | Übergänge 0,14–0,24 s, `cubic-bezier(.4,0,.2,1)`. Eine Endlosanimation `pulsieren` 1,6 s. `prefers-reduced-motion` greift für alle Elemente, Toast, Blatt und Seitenleiste. 27 Regeln mit `backdrop-filter`, 7 Regeln für `prefers-contrast`/`prefers-reduced-transparency` | **gut**. Hinweis: Einige Übergänge animieren `background`/`border-color`/`box-shadow` statt nur `transform`/`opacity` (unkritisch bei 0,14 s) |

## 5. Befunde aus der Erprobung

| Nr | Befund | Repro | Schwere |
|---|---|---|---|
| AB-1 | Schnellsuche „Urlaub“: Der erste Treffer ist „Jahresansicht · Urlaubsplanung“, „Anträge“ steht an zweiter Stelle. Die Liveprüfliste D17 erwartet „Sprungziel öffnet Anträge“ | Leitung, 1440: Strg K, „Urlaub“ tippen, Enter → Jahresansicht | gering (Liste oder Suchwörter angleichen; W3 hat die Suchwörter heute geändert) |
| AB-2 | Telefonschale: Nach einem Reiterwechsel per Tastatur bleibt der Fokus auf dem Reiter unten; der nächste Tab verlässt die Seite. Der neue Inhalt ist erst nach einem Umlauf erreichbar. Einen Sprunglink „Zum Inhalt springen“ hat die Telefonschale nicht (der V4-Rahmen hat ihn) | Beschäftigte, 390: Shift+Tab bis „Mehr“, Enter, Tab → `BODY` | gering (WCAG 2.4.3 und 2.4.1 nicht verletzt, nur unbequem) |
| AB-3 | Anmeldeseite 390 px: „Ich habe eine Einladung“, „Mit E-Mail und Passwort anmelden“, „Konto registrieren“ und „Betreiberkonsole“ sind 15–16 px hohe Textknöpfe | `/` bei 390 px, Maße über `getBoundingClientRect` | gering (WCAG 2.5.8 über den Abstand erfüllt; Apple-Vorlage nicht) |
