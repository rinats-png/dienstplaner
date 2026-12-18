# N-14: Oberflächenbasis für die vier fehlenden Rollen (W219, 07.12.2026)

Zu `N14-ORAKEL.md` Abschnitt 4 Nr. 1. Nur Prüfwerkzeug, Test, Basis und Doku; kein Produktcode. `basis/vergleich.json` und
`basis/vergleich-2026-12-05.json` sind unverändert.

## 1. Basis und Rollen
`pruefungen/basis/vergleich-n14-2026-12-07.json` (SHA-256 `65655bc92062d19d1702c355718aba83e0cf5ea477328c9f2c4b6b02d59f1c6d`),
gehalten von `pruefungen/w219-n14-oberflaechenbasis.test.js`.

| Rolle in der Basis | Zugang | erreichbare Ansichten | Blätter |
|---|---|---|---|
| planung | `planer` mit Person | 38 von 46 | 29 |
| schichtverantwortung | `subplaner` mit Person | 36 von 46 | 29 |
| betriebsrat-person | `betriebsrat` mit Person und Einheit | 28 von 46 | 15 |
| mav-einheit | `betriebsrat` ohne Person mit Einheit | 28 von 46 | 9 |

Personen und Einheit wie im serverseitigen Orakel (erste aktive Person der Rolle, `einheiten[1]` = Schichtgruppe 2). Verfahren wie die
F33-Basis: Desktop 1440×900, Festzeit 29.09.2026 09:00, gesäte Zufallszahlen, Schreibzugriffe in der Blattphase abgewiesen, alle
Feature-Schalter aus. Damit sind `CENTRIC_BR_GELTUNG_SERVER` (F32) und die Art der Vertretung (N-09) **nicht** erfasst; „MAV“ ist die
Rolle `betriebsrat`, die Oberfläche sagt „Betriebsrat“.

## 2. Lauf
```
node werkzeug/vergleich-lauf.mjs --ordner=<leerer Ordner> --port=3919 --vite=5919 --satz=n14
node pruefungen/vergleich.mjs --satz=n14 --vergleiche=<ordner>/stand.json    # ohne Browser
```
Server und Vite nur auf 127.0.0.1 (`werkzeug/nur-lokal.mjs`), Verwalterschlüssel und Pfeffer je Lauf zufällig, Wegwerfablage, synthetischer
Beispielbetrieb. Das Skript nutzt `playwright-core` ohne Trace und ohne Playwright-Testläufer. Dauer rund 10½ Minuten.
Die Basis entsteht aus `stand.json` eines Laufs (Datei kopieren) oder mit `vergleich.mjs --satz=n14 --basis`.
Eine Abweichung ist ein Befund, keine Basis zum Nachziehen.

## 3. Reproduzierbarkeit
| Lauf | Commit | Dauer | Ergebnis | `stand.json` SHA-256 |
|---|---|---|---|---|
| 1 (erzeugt die Basis) | `fb39fcc5` | 625 s | Exit 2 „Keine Basis“ (erwartet), Stand vollständig | `65655bc9…1c6d` |
| 2 (gegen die Basis) | `8b14f525` | 595 s | Exit 0, 266 Ansichten/Blätter geprüft, 0 Unterschiede | `65655bc9…1c6d` |

Beide Läufe mit sauberem Arbeitsbaum, eigener Ablage und neuen Zufallsgeheimnissen; die Ergebnisse sind byte-gleich. Maskiert wurde nur
`<BERECHNET>` (zweimal je Lauf).

## 4. Beobachtungen (festgehalten, nichts geändert)
1. **Schichtverantwortung, Personalakte im eigenen Bereich:** Die Oberfläche bietet „Versetzen“ und „Austritt eintragen“ an
   (`src/ansichten/personalakte.jsx`, `editierbar` über `darfEinheit`). Der Server weist Austritt, Versetzung und Notiz mit 403
   „Keine Schreibberechtigung.“ ab und speichert nichts (einmalig mit einem Wegwerftest auf dem Orakelaufbau geprüft, nicht Teil der
   Sammelprüfung). Kein Rechteleck, aber Bedienelemente ohne Wirkung.
2. **Betriebsrat/MAV ohne Person:** „Meine Schichten“ zeigt Namen, Einheit und Dienste der ersten Betriebsratsperson, als wären es die
   eigenen, mit „Krank melden“, „Verfügbarkeit“, „Wunschdienste“. Dasselbe steht schon in der F33-Basis (Rolle `betriebsrat`); Ursache wie
   in `F33-NEUE-BASIS.md` B3 beschrieben (`sitz.person` ist die erste Person der Rolle). Stundenkonto und Resturlaub bleiben leer („–“).
3. **Einheitszuordnung wirkt bei ausgeschaltetem F32 nur teilweise:** `mav-einheit` sieht in Personaleinsatz und Jahresansicht die
   eingeräumte Einheit, in Monatsplan, Personal, Nachweisen und Belastung alle 86 Personen (wie nach F32-Stand erwartet).
4. **Einheit an einem personengebundenen Zugang:** `betriebsrat-person` zeigt im Personaleinsatz Schichtgruppe 1 mit Einheitenwahl,
   nicht die am Zugang eingetragene Schichtgruppe 2. Die Personensicht gilt, der Zugangswert wirkt nicht (F32 betrifft nur Zugänge ohne Person).
5. **Schichtverantwortung, betriebsweite Listen:** Personal, Nachweise (Qualifikation und Ablauf), Belastung (Dienste, Nachtanteil, Serie)
   und Lenkzeiten nennen auch Personen fremder Einheiten. Namen und Qualifikationsablauf deckt `RECHTEMATRIX.md`; ob die Kennzahlen in
   „Belastung“ für fremde Einheiten gewollt sind, ist dort nicht ausdrücklich geregelt (zur fachlichen Prüfung).

## 5. Grenzen
Nicht erfasst: Telefonschale für diese vier Rollen, Schalterkombinationen, `br-alle`, Zugangsart „Konto“. Die Beobachtungen stammen aus
einer Stichprobe (Namen und Stichwörter) und den genannten Blöcken, nicht aus einer vollständigen Rechteprüfung der Texte.
