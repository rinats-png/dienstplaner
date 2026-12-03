# Fortschrittsbericht 2026-12-03, 08:05 MEZ (07:05 UTC)

Auftrag: `docs/CENTRIC-AUFTRAG.md`. Laufender Stand: `docs/CENTRIC-STAND.md`.

Hinweis: Das ist der erste Bericht in `docs/berichte/`. Die vorgeschriebenen Zweistundenberichte seit Auftragsbeginn wurden nicht abgelegt. Der Fortschritt steht lückenlos in `CENTRIC-STAND.md` und im Git-Verlauf. Ab jetzt kommt alle zwei Stunden ein Bericht.

## Produktion

| | Stand |
|---|---|
| App live | `centric-dp:3f96696`, Image-ID `sha256:bf8397dbbaf6…`, healthy seit 07:00 UTC |
| Rückweg | `centric-dp:ccdf15e`, Anker `*.vor-20261203T070018Z` |
| Website | Release `20261203T061831488452588Z-3234264`, 26 von 26 Dateien öffentlich byte-gleich |
| Sicherung | außer Haus, ok, 07:00 UTC, gebunden an das laufende Image |

Heute gingen sieben App-Images live: fcf7195, d6556c8, 722d247, 0db7ee1, ccdf15e und 3f96696 nach 35e335f. Jede Umstellung lief so ab: Sicherung, Anker, Gesundheitsprüfung, erneute Sicherung mit dem neuen Image.

Inhaltlich ist seit Auftragsbeginn hinzugekommen:
- Design nach Referenz:
  - Tokens V2/V3 und Instrument Sans,
  - Pillen-Navigation und Telefon-Reiter,
  - Startseiten 00/43,
  - Schichtfarben,
  - Planer-Panels als Karten.
- Push-Anmeldung repariert.
- Import-Grenzen.
- Selbststart-Codes öffnen die App; Selbststart gehärtet.
- Registrierung technisch fertig:
  - unbestätigte Konten werden nach 7 Tagen gelöscht,
  - ein Testbetrieb je Postfach,
  - höchstens 50 pro Tag.

## Prüfungen

- Vitest-Volllauf (W2): 17 431 grün. Der einzige rote Fall kommt aus der Umgebung (Symlink).
- Danach behoben:
  - `prozess-wachen` (freie Uhr),
  - `sicherungsschluessel-wiederherstellung` (Textpin nach f5bb34e0).
- Playwright-Volllauf (W2, Stand 515db26c): 442 grün, 3 rot, 1031 berechtigt übersprungen.
  - Zwei der roten Fälle gehen an W4: Kontrast `.rubrik` 4,21:1 und die Radius-Spec.
  - Der dritte (v4-visuell Beschäftigte, `nurLeser`) geht an W3.
  - Der Nachlauf auf dem aktuellen Kopf läuft.
- Live-Suite gegen Produktion (W1, 0db7ee1): 12 grün, 639 Proben ohne Fehler. Der Befund W1-L3 (Telefon-Reiter für Beschäftigte) ist behoben und live. Den Nachlauf A2 hat die Selbststart-Bremse (429) verzögert; er folgt nach Ablauf des Fensters.
- Sicherheitsreview (W6b) aller heutigen Zusammenführungen: kein Befund, 4531 von 4531 grün, dazu der neue Angriffstest Selbststart.

## Worker

| Worker | Modell | Aufgabe |
|---|---|---|
| W1 | Sonnet | Live-Suite A2 gegen Produktion |
| W2 | Opus | Playwright-Nachlauf auf dem aktuellen Kopf |
| W3 | Sonnet | v4-visuell Beschäftigte; Monatsplan: KPI-Kacheln und Aktionsleiste nach Referenz 08 |
| W4 | Sonnet | Kontrast `.rubrik`, Radius-Spec, danach Website gegen Referenz |
| W5 | Sonnet | Mail-Abläufe für die SMTP-Freigabe vorbereiten |
| W6b | Opus | Review W5 (Push-Umschaltweg, Klickziel, Import-Recht), dann Auslieferung von 091f81c8 |

## Blocker (beim Betreiber)

1. **SMTP-Passwort:** Die Anmeldung bei IONOS scheitert (535). Ein gültiges Passwort ist unter `/home/admin/.centric-smtp-passwort` neu abzulegen.
2. **Betreiber-Zugangsdaten erneuern:**
   - Authenticator in der Anmeldemaske einrichten,
   - dann `ssh -t centric-vps python3 ~/verwalter-erneuern.py`.
3. **Öffentliche Registrierung:** wird erst eingeschaltet, wenn 1 und 2 erledigt sind und die Mail-Abläufe live geprüft sind.
4. **Offene Entscheidungen:**
   - Paketbeschreibungen,
   - Grenzen der Kontowiederherstellung,
   - Stichtag der Planwirkung,
   - Aufbewahrungsfrist des Testbetrieb-Anspruchs.

## Kapazität

| | Lenovo | VPS |
|---|---|---|
| Kerne | 14 | – |
| RAM | 47 G, davon 42 G frei | 6 G frei |
| Last | 5,9 | 0,2 |
| Platte frei | 947 G | 214 G |

Auf dem VPS liegen 13 Daten-Anker; das ist unkritisch.

Entscheidung: Es bleibt bei sechs Workern. Die Playwright-Läufe laufen mit `workers=2` und eigenen Ports, damit die Läufe einander nicht stören. Weitere Worker sind nicht nötig, weil Mail und Registrierung beim Betreiber blockiert sind und nicht an Kapazität hängen.
