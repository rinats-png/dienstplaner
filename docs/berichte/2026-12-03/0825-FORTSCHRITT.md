# CENTRIC – Fortschritt 2026-12-03, 08:25 Europe/Berlin
Zeitraum: 08:05–08:25 | Solltermin: 08:17 (Cron d8d6b32c) | erstellt: 08:25

Der Bericht von 08:05 entstand zwölf Minuten vor dem Solltermin. Dieser Bericht deckt nur die Zeit danach ab. Er ist der erste mit den Pflichtangaben des Betreibers vom 03.12. Wo eine Zahl vorläufig ist, steht das ausdrücklich dabei.

## In diesem Zeitraum geliefert

- **App `609780b` live (07:07 UTC)**
  - Push-Klickziel öffnet die passende Ansicht.
  - Push umschalten ohne Konflikt.
  - Nach dem Import landet man bei „Personal“.
  - Die Verwaltung ist robust gegen fehlende optionale Listen.
  - „Importieren“ erscheint nur, wenn der Server es erlaubt.
  - Das Sicherheitsreview durch W6b ergab keinen Befund.
- **App und Website `cb6700b` live (07:17 UTC)**
  - Kontrast von `lesbar()` korrigiert: Statt 4,21:1 werden jetzt mindestens 4,5:1 erreicht, auch auf der eigenen Tönung.
  - SMTP-Mails tragen `Auto-Submitted`.
  - Neues Social-Vorschaubild.
  - Website: Schichtfarben der Referenz, Navigation als Pille. Alle 26 von 26 Dateien sind öffentlich byte-gleich.
- **SMTP-Diagnose**
  - Das Passwort kommt unverändert im Container an: gleicher Hash, 18 Zeichen, keine kritischen Sonderzeichen.
  - Konfiguration und das AUTH-Verfahren der App sind korrekt.
  - Ein unabhängiger Anmeldeversuch ergibt `535 Authentication credentials invalid`. Die Ursache liegt beim Postfach bzw. Passwort, nicht in CENTRIC.
- **Mail-Abläufe lokal Ende zu Ende geprüft (W5)**
  - Sechs Mail-Arten über echtes SMTP/TLS, mit Prüfung von Kopf, Links und Personendaten.
  - Die Liste der Live-Schritte liegt bereit.

## Stand und Restarbeit

Entwicklung: `1160294f` | App live: `centric-dp:cb6700b` (healthy) | Website live: Release `20261203T071640980677226Z-3259029`

### Funktionen (vorläufig)

Grundlage ist die Inventur `CENTRIC-FUNKTIONEN.md` mit 125 Funktionen; davon sind 114 entwickelt, 1 teilweise, 6 nicht, 4 ohne Angabe. Die Spalten „live“ und „live geprüft“ sind dort veraltet. W8 erstellt gerade `docs/kennzahlen/funktionen.json` mit getrennten Zahlen für live, geprüft, fehlerhaft, ungeprüft und blockiert; die Zahlen kommen bis zum nächsten Bericht.

Belastbar ist schon jetzt:
- **Blockiert:**
  - Mailweg (IONOS-Anmeldung)
  - öffentliche Registrierung (Mail, Betreiberzugänge)
  - Kontowiederherstellung (Freigabe des Betreibers)
  - Planwirkung der Schichtmodelle (Stichtag)
  - Paketbuchung (Paketentscheidung)
- **Live geprüft heute:**
  - Selbststart und Anmeldung aller fünf Rollen
  - Navigation bei 1440/390, hell/dunkel
  - Rechtliches ohne 404 (639 Proben, 0 Fehler)

### Gesamtfortschritt

Die Formel steht fest: je Funktion 40 % entwickelt, 30 % live, 30 % live geprüft, teilweise zählt halb. Den Wert berechnet `werkzeug/kennzahlen.mjs` (W8). Ohne die Live-/Prüfspalten wäre jede Prozentzahl geraten. Er fehlt deshalb hier bewusst und kommt im nächsten Bericht.

### Design

Die Referenz umfasst 94 Bilder, also 47 Ansichten in hell und dunkel.

Nach Referenz umgesetzt sind:
- Rahmen und Navigation (wirkt auf alle Ansichten)
- 00 Start
- 43 Telefon-Heute
- Teile von 08 Monatsplan (Panels, Schichtfarben)
- Tokens V3 (Farben, Schrift, Radien)

Vorläufig sind damit etwa 3 von 47 Ansichten vollständig umgesetzt. Die Zählung je Ansicht liefert W8 (`design.json`).

### Kritischer Weg

1. Mail: IONOS-Postfach.
2. Erneuerung der Betreiberzugänge (Skript von W6b in Arbeit).
3. Registrierung live.
4. Designumsetzung der verbleibenden rund 40 Ansichten (W3, W4, W7).

## Agenten (tatsächlich aktiv: 8)

| Worker | Modell | Aufgabe | letztes Ergebnis |
|---|---|---|---|
| W1 | Sonnet | Live-Suite A2 gegen Produktion | wartet das Selbststart-Fenster (429) ab |
| W2 | Opus | Playwright-Volllauf auf aktuellem Kopf | 442 grün / 3 rot (W4/W3 zugeordnet) |
| W3 | Sonnet | v4-visuell `nurLeser`, Monatsplan KPI + Aktionsleiste | Startseiten live |
| W4 | Sonnet | Entscheiden / Team / Prüfung nach Referenz | Kontrast + Website live |
| W5 | Sonnet | Exportwege Ende zu Ende | Mail-Abläufe geprüft |
| W6b | Opus | Skript + Smartphone-Anleitung Betreiberzugänge | Review Push/Import ohne Befund |
| W7 | Sonnet | Branchenmodule Ende zu Ende (neu 08:25) | – |
| W8 | Sonnet | Funktions- und Designinventur (neu 08:25) | – |

## Ressourcen und Anpassung

**Lenovo**

| | Messwert |
|---|---|
| CPU | 14 logische Prozessoren, 88 % idle, Last etwa 5–6 |
| RAM | 47 GiB, davon 42 GiB verfügbar |
| Swap | 0 von 16 GiB |
| I/O-Wait | 0 % |
| Platte frei | 946 G |
| Test- und Browserprozesse | 37 |

**VPS:** Last 0,2, Platte 214 G frei.

**Workerzahl:** von 6 auf 8 erhöht. Die neuen Worker übernehmen Branchenmodule und die Inventur. Sie sind unabhängig von den Mail-Blockern, und die Ressourcen reichen.

**Quoten und Token:** Für die Worker sind nur Kontextgrößen je Lauf messbar, keine kumulierten Kosten und keine Quotenstände. Letzte Werte:
- W1 283k
- W2 240k (Opus)
- W3 352k
- W4 332k
- W5 218k
- W6b 315k (Opus)

**Modellverteilung:** 2 Opus, 6 Sonnet; der Koordinator ist Sonnet.

**Externe Repositories (Auftrag §9):** bisher nicht eingesetzt.
- Ponytail, ECC, Graphify, Ponytail-Graphify: nicht eingesetzt.
- Elephant-Goldfish: nicht eingesetzt; unabhängige Reviews liefen mit frischen Opus-Kontexten (W6b).
- Nutzen bisher: keiner.
- Geplant: Graphify code-only für die Inventur und die Wiederverwendung im Design.

## Prognose (erste, grob)

- **Bis alle Funktionen live sind, ohne externe Wartezeit:** etwa 1–2 Arbeitstage. Annahme: Die Mail-Freigabe und die Betreiberzugänge kommen heute.
- **Bis zur vollständigen Funktions- und Designprüfung samt Reparaturen:** etwa 3–5 Arbeitstage. Treiber sind die rund 40 offenen Referenzansichten, mit gemessen etwa 2–3 umgesetzten Ansichten pro Stunde im Team, plus Nacharbeit.
- **Voraussichtlicher Abschluss:** 2026-12-05 bis 2026-12-09, abhängig von den externen Schritten des Betreibers.
- **Gegenüber dem vorigen Bericht:** Es ist die erste Prognose; der Bericht von 08:05 enthielt keine.

## Nächster Arbeitsabschnitt

- Inventur und Kennzahlen (W8).
- Skript und Anleitung für die Betreiberzugänge (W6b) prüfen und auf den VPS bringen.
- Nach dem SMTP-Fix die Mail-Abläufe live prüfen und danach die Registrierung einschalten.
- Laufende Integration und Auslieferung der Design-Ergebnisse von W3, W4 und W7.
