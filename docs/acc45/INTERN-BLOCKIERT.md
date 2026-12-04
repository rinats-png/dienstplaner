# Intern blockierte Punkte und Umsetzungsblocker (W121)

Stand 04.12.2026, `node werkzeug/kennzahlen.mjs` auf `acc45/steuerung-archiv`: 8 intern blockiert, 34 „entschieden, in Umsetzung“, 24 extern. Nur Analyse; gebaut wurde nichts.
Die Vorarbeit steht in `W67-INTERNE-BLOCKER.md` (damals 17 interne Punkte). Produktion: `centric-dp:5a1dca7b`.
Prüffrage: Lässt sich der Punkt **ohne** Betreiberentscheidung, ohne VPS und ohne Erweiterung des Produktumfangs schließen?

## Die 8 intern blockierten Punkte
| Nr. | Funktion | Blocker (`funktionen.json`) | Was wirklich offen ist | Ohne Betreiber/VPS/Erweiterung? |
|---|---|---|---|---|
| P15 | Krankmeldung, Lücke, Ersatz | Mail live nicht geprüft | Zustellung der Mail an die Beschäftigte, live; lokal ist sie belegt. | **nein**, braucht Produktion bzw. Prüfpostfach |
| R8 | Stempelkorrektur | WP-14c, WP-07b REVIEW | WP-07b: Die 6 Szenarien sind belegt, offen ist der echte Last-500 auf Staging. WP-14c: Restrisiken A1–A4 und N3 sind dokumentiert. Dazu fehlt der PR-Beleg des Direkt-Merges. | **teilweise**: Statusentscheid und Beleg ja, Last-500 nein (VPS) |
| R9 | Selbstauskunft | Opus-Nachprüfung W67, F12 offen, PR-Beleg WP-15 | Opus-Nachprüfung der Nachbesserung (F15-2). F12 (Ausnahmeweg) ist eine Betreiberfrage. | **teilweise**: Review ja, F12 nein |
| R12 | Planer: Vorschlag | RECHENPOOL_FREIGABE vorläufig; WP-I7 | Endgültige Grenzen erst nach einer Messung auf einer produktionsnahen Umgebung (`planer-rechenpool.mjs:63`). | **nein**; eine lokale Vormessung ist möglich, die Freigabe nicht |
| S1 | Speichern (Voll-PUT) | WP-48-GB | Der Befund ist behoben. Offen sind die Produktfragen P2-9, P2-20 und P2-32 (Betreiber) sowie ein unabhängiges Review. | **teilweise**: Review ja, Produktfragen nein |
| S2 | Teilspeicherung | Messung WP-48.9 | Matrix über HTTP mit den Abnahmekriterien 4.4 (`WP48-TEILSPEICHERUNG.md:421-437`). `wp48-nachweis.md` gibt es noch nicht. | **ja**, lokal mit Wegwerfablage; offen bleibt nur die Staging-Bestätigung |
| S4 | Monatsabschluss | WP-16 REVIEW | Der Code ist gebaut. F1 (W91) ist lokal erledigt. Offen ist nur der Statusentscheid „abnahmefähig mit WP-16c“. | **ja**, Entscheid des Koordinators |
| S5 | Abschluss segmentweise | Messung WP-48.9 | wie S2: Raumsperre unter 2 s bei 400 × 36 (`--abschluss` im Messskript vorhanden) | **ja**, wie S2 |

Ziel je Punkt: schließen, oder den Restblocker ehrlich auf „extern“ umschreiben. Das betrifft R8 (Last-500), R9 (F12), R12 (Messung) und S1 (P2-Fragen). Damit misst „intern“ nur noch eigene Arbeit.

## Die 3 mit dem besten Verhältnis von Nutzen zu Aufwand
1. **S2 und S5, Messung WP-48.9 lokal.** Das sind 2 Punkte für rund 1–1,5 Tage (Planwert WP-48.9).
   - Werkzeug: `werkzeug/wp48-messung.mjs` um die HTTP-Matrix 60/150/400 × 12/24/36 erweitern und gegen den echten Handler auf einer Wegwerfablage laufen lassen. Gemessen werden Teil-PUT p95 (Ziel unter 1 s bei 400 × 36) und die Haltezeit der Raumsperre (Speichern unter 1 s, Abschluss unter 2 s). `--abschluss` gibt es schon.
   - Nachweis: neu `docs/acc45/wp48-nachweis.md`.
   - Test: `pruefungen/wp48-messung-werkzeug.test.js` (Rauchtest 60 × 12, Form der Ausgabe), verdrahtet. Höchstens `--maxWorkers=2`, Messung ohne Parallellauf.
   - Danach bleibt als Blocker nur „Staging-Bestätigung“ (extern).
2. **S4, Statusentscheid WP-16.** Ein Punkt für wenige Stunden.
   - Der Koordinator entscheidet „abnahmefähig mit WP-16c“, gestützt auf `wp16-nachweis.md`, `wp16c-nachweis.md`, `EINZELANNAHME-WP16-WP16C.md` und W91 (`w79-f1-abschluss-platzhalter.test.js`).
   - Danach in `funktionen.json` den Blocker leeren, live erst nach E-8. `kennzahlen.test.js` bleibt grün.
3. **R9, Opus-Nachprüfung der W67-Nachbesserung.** Hoher Nutzen, weil es um Sicherheit und Rechte geht; kleiner Aufwand.
   - Gegenstand des Reviews: `w67-selbstfreigabe-nachbesserung.test.js`, `w67-zweitidentitaet-http.test.js`, `w57-b3-platzhalter.test.js` und `server/lib/lohnfreigabe-vergabe.mjs`.
   - Danach den Restblocker auf F12 (extern) umschreiben und den PR-Beleg WP-15 nachtragen.

Knapp dahinter liegt **R8**: Statusentscheid und PR-Beleg; Last-500 wird als externer Restblocker benannt.

## Die 34 Punkte „entschieden, in Umsetzung“, gruppiert
| Gruppe | Punkte | Anzahl | Live erst nach E-8? |
|---|---|---|---|
| E-16 Konten, Registrierung, 2FA | Z3, Z4, Z8, Z19, Z20, Z21, Z22 | 7 | **ja**: 2FA-Pflicht und Zugangserneuerung gehen voraus |
| E-8 Betreiberzugang | Z9, Z11 | 2 | **ja**, sie sind E-8 |
| A-1 Kontowiederherstellung | Z10 | 1 | **ja**: Schalter aus, braucht Betreiber mit 2FA |
| E-6 Branchenmodule und Pakete | M1, M3–M12, K1–K4, D3, Z17 | 17 | **ja** für die Live-Prüfung, denn Freischalten im Pilot braucht den Betreiberzugang. Technisch ist nichts offen. |
| E-9 Schichtmodelle | P6, T11 | 2 | **ja** (Image), zusätzlich an den Stichtag gebunden (01.01. bzw. 01.02.2027 je Betrieb) |
| A-5 Lohn | S6, S7 | 2 | **ja**: Die Lohnvorbereitung steht im neuen Image; live ist der heutige Stand |
| A-6 Intelligence-Steuerung | R15 | 1 | **ja** (Image); `CENTRIC_KI_BR_PAUSE` bleibt aus |
| E-10 Kontaktformular | W3 | 1 | **nein**: Es ist im Image, braucht aber Postfach und Schalter vom Betreiber |
| E-5 Design | D14 | 1 | **ja**: Die Nacharbeiten W108–W112 kommen mit dem nächsten Image |

Zusammengefasst warten 33 von 34 Punkten auf E-8, also auf das neue Image oder den Betreiberzugang. W3 hängt nur an Postfach und Schalter.

**Betreiberfrage:** keine neue. Die Restblocker von R8, R9, R12 und S1 sind schon bekannte Betreiber- bzw. Produktionspunkte.
