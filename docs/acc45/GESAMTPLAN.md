# ACC45, WP-19 und Intelligence · Daten zur Ablaufsimulation

Die Modellannahmen stammen vom 03.11.2026. Die Zuordnungen und Termine sind Simulationsergebnisse ohne operative Wirkung. Die `AUTO`-Blöcke werden aus [`work-packages.json`](work-packages.json)
erzeugt (`node werkzeug/acc45-backlog.mjs status-schreiben`) und werden in CI gegen die Quelle geprüft
(`pruefungen/acc45-status.test.js`). Die Prosa erklärt Rechnung, Annahmen und Grenzen; sie nennt bewusst keine Zahlen,
die sich mit dem Backlog ändern.

## 1. Datengrundlage

- **Quelle:** `docs/acc45/work-packages.json`, Schema 2. Je Paket: `id`, `titel`, `strang`, `prio`, `aufwandPT {min,max}`,
  optional `restPT` (Rest bei laufenden Paketen), `wartezeitAT` (nur extern), `abhaengigkeiten`, `status`
  (BLOCKED · READY · IN_PROGRESS · REVIEW · INTEGRATED · DONE), sieben `stufen` mit `wert` (`true`/`false`/`"teilweise"`)
  und `beleg`, `branch`, `agent`, `modell`, `konfliktzonen`, `pr`, `nachweis`, `akzeptanz`, `tests`, `dateien`, `notiz`.
  Oben in der Datei: `annahmen` (Prognoseparameter und Durchsatzmessung) und erzeugte Kopfzahlen.
- **Erzeugt:** `DEPENDENCIES.md` (vollständig), AUTO-Blöcke in `STATUS.md`, in dieser Datei, in `ROADMAP.md` und in
  `../ROADMAP.md` (dort nur Zahlen und Verweise; Prosa bleibt).
- **Geprüft:** Schema, unbekannte Abhängigkeiten, Zyklen, Konfliktzonen, Ehrlichkeitsregeln (INTEGRATED nur mit Stufe
  `integriert = true` samt Beleg; `produktiv = true` nur bei DONE; jede erreichte Stufe mit Beleg; READY nur mit erfüllten
  Abhängigkeiten) und dass jede erzeugte Datei Zeichen für Zeichen zur Quelle passt.
- **Werkzeug:** `status-schreiben`, `pruefen`, `bereit [--alle]`, `brief <id>`, `fortschritt`, `kritischer-pfad [strang]`,
  `prognose`, `lokal`. Das frühere Array `P` wird nur noch aus der JSON erzeugt (lesend, kompatibel).

## 2. Kennzahlen und kritische Pfade

<!-- AUTO:BEGIN kennzahlen -->
Erzeugt aus `docs/acc45/work-packages.json` (Schema 2) mit `node werkzeug/acc45-backlog.mjs status-schreiben` — nicht von Hand ändern.

**Pakete gesamt:** 336 · BLOCKED 99 · READY 33 · IN_PROGRESS 33 · REVIEW 24 · INTEGRATED 139 · DONE 8

| Strang | Pakete | BLOCKED | READY | IN_PROGRESS | REVIEW | INTEGRATED | DONE | offener Aufwand PT |
|---|---|---|---|---|---|---|---|---|
| ACC45 | 184 | 43 | 13 | 11 | 12 | 100 | 5 | 100,03–183,05 |
| WP-19-Module | 15 | 6 | 0 | 8 | 0 | 1 | 0 | 62,5–97,5 |
| Intelligence | 40 | 16 | 1 | 9 | 0 | 14 | 0 | 166–292 |
| Folgepakete | 62 | 14 | 7 | 5 | 12 | 24 | 0 | 34,8–61,2 |
| Extern/Entscheidungen | 35 | 20 | 12 | 0 | 0 | 0 | 3 | 13,1–29,6 |

Offener Entwicklungsaufwand (ohne extern, ohne bedingtes WP-I35): **363,33–633,75 PT**. Integrierte Pakete zählen nicht mehr mit (bis 2026-11-03 zählten sie bis DONE weiter); was ihnen fehlt, steht als Statusstufe und in den externen Paketen.

**Kritische Pfade** (offener Aufwand, Mitte der Spanne maßgeblich):

- gemeinsam: WP-I4 → WP-I7 → WP-I8 → WP-I9 → WP-I34 → WP-I37 = **39–69 PT**
- ohne Intelligence: WP-23 = **21–36 PT**
- ACC45: WP-23 = **21–36 PT**
- Folgepakete: V4-1 → V4-3a → V4-3b → V4-3d = **5,2–10,3 PT**
- WP-19: WP-19.1 → WP-19.2 → WP-19.3 → WP-19.13 = **16,5–25,5 PT**
- Intelligence: WP-I4 → WP-I7 → WP-I8 → WP-I9 → WP-I34 → WP-I37 = **39–69 PT**
<!-- AUTO:END kennzahlen -->

## 3. Abhängigkeitsgraph (Überblick)

Der vollständige Graph aller offenen Pakete steht als Mermaid in [`DEPENDENCIES.md`](DEPENDENCIES.md). Auf Strang-Ebene:

```
 ACC45 (integriert: Daten, Rechte, Zeit, Geo, Betrieb)
   │
   ├─ WP-16 (Review) ──┬─ WP-14c, WP-07b, WP-16b (Stempelpfade, nacheinander)
   │                   ├─ WP-19.7 Geteilter Dienst ─ WP-19.6 Bereitschaft ─┐
   │                   └─ WP-19.3 Objektbericht ────────────────────────────┤
   ├─ WP-19.0 Kern ─┬─ 19.1 ─ 19.2 Wachbuch ─ 19.3 ─────────────────────────┤
   │                ├─ 19.4 ─ 19.5 / 19.8 ─ 19.9                            ├─ 19.13 Abnahme ─┐
   │                └─ 19.10 ─ 19.11 · 19.12 ────────────────────────────────┘                 │
   ├─ WP-39 App.jsx modularisieren ─ WP-21 Smartphone ─ WP-35 / WP-40 ──────────────────────────┤
   ├─ WP-15, WP-33, WP-38, Folgepakete ───────────────────────────────────────────────────────────┤
   │   (WP-18 ← WP-30 ← E-9 Mail/Push: kein Release-Blocker)                                      ▼
   │                                       WP-42a Release-Kandidat ─► E-16 ─► E-1 Staging (eingefrorener Stand)
   │                                                                   ├─► E-2…E-6 Geräte, Viewports, Offline, Geo
   │                                       E-17a Pentest-Vorlauf ──────┴─► E-17 Pentest
   │  E-7 Restore, E-8 Alarm, E-11/E-12 Deploy-Gates, E-13 ─► E-14 Rücksprung, E-15 Codes,          ▼
   │  E-18 Rechtstexte (← WP-36), E-21 Entscheidungen, E-22 Fachnachweise WP-19 ───────────► WP-42 Endabnahme
   │                                                                                 ─► E-23 Deploy ─► E-24 Pilot
 E-21i Freigabe Intelligence ─► Block K (I1–I9) · Block P (I10–I17) ─► Block 2/2b/3 (I18–I36) ─► WP-I37
          E-25 Anbieter/AVV ─► I18, I27 · E-26 DSFA ─► I27 · E-27 KI-VO ─► I34 · E-28 Muster-BV ─► I37
          E-24i Intelligence-Piloten (← E-24) ─► I21
```

## 4. Abhängigkeiten gemeinsamer Dateien

Die Simulation berücksichtigt die in `konfliktzonen` geführten Überschneidungen, darunter `src/App.jsx`, `server/funktionen/daten.mjs`, `server/lib/rechte.mjs`, `server/lib/sicht.mjs`, `package.json` und `server/lib/stempelintegritaet.mjs`.

## 5. Wellen (Ablaufsimulation, realistisches Szenario, Umfang C)

Die Tabelle zeigt die rechnerische Startwoche je Paket im damaligen Modell. Sie legt weder Arbeitsaufträge noch Personal, Werkzeuge, Freigaben oder externe Bestellungen fest.

<!-- AUTO:BEGIN wellen -->
| Welle (5 AT) | ab | Entwicklung (Start, Modell, Konfliktzonen) | extern / Entscheidungen (Start) |
|---|---|---|---|
| 1 | 2026-11-04 | ABN-A2 (opus) · WEBSITE-W3b (sonnet) · WP-48-GB (opus; daten.mjs, App.jsx) · V4-1 (opus; package.json) · WP-23 (opus) · WP48-9-MATRIX (sonnet) · ABN-S2 (opus) · OPT-4 (opus; daten.mjs) · WP-28b (sonnet) · WP-16 (opus; App.jsx, daten.mjs, stempelintegritaet.mjs, package.json) · WP-19.1 (sonnet + opus-review; rechte.mjs, sicht.mjs) · WP-19.7 (opus; daten.mjs, stempelintegritaet.mjs) · WP-19.4 (sonnet + opus-review) · WP-19.2 (opus; rechte.mjs) · WP-19.8 (sonnet) · WP-19.6 (opus; daten.mjs) | E-15 · E-19 · E-20 · E-22 · E-31 · E-32 · E-9 · E-12 · E-13 · E-25 · E-26 · E-7 · E-10 · E-16 · E-14 |
| 2 | 2026-11-11 | WP-21 (sonnet; App.jsx) · WP-19.9 (opus; sicht.mjs, rechte.mjs) · WP-19.3 (opus) · WP-19.10 (sonnet) · WP-19.5 (sonnet + opus-review) · WP-19.11 (sonnet) · WP-19.12 (sonnet; App.jsx) · WP-16b (opus; daten.mjs) · WP-40 (sonnet; App.jsx) · WP-19.13 (opus (Rechte/Daten) / sonnet) · WP-44 (opus) · WP-14c (opus; App.jsx, daten.mjs) · WP-19.R (sonnet + opus-review) · WP-30 (sonnet) · WP-15 (opus; App.jsx, daten.mjs) · IMP-6 (sonnet) · WP-16c (opus; App.jsx, daten.mjs, stempelintegritaet.mjs) · E-DEPLOY-1 (opus) · WP-42a (opus) · WP-48 (opus; daten.mjs, rechte.mjs, App.jsx, stempelintegritaet.mjs) | E-8 |
| 3 | 2026-11-18 | GATE-EW3 (sonnet) · K4-P1 (sonnet) · RECHT-1 (opus) · REL-2 (opus) · REL-3 (opus) · RST-2 (opus) · RST-5 (opus) · V4-3a (opus; App.jsx) · WR-5 (sonnet; daten.mjs) · SSOT-UK1 (sonnet) · V4-3b (sonnet; src/ansichten) · V4-3 (opus; App.jsx) · V4-3c (sonnet) · V4-4 (opus) · WEBSITE-W4 (sonnet) · WP-ZEIT (opus; daten.mjs, rechte.mjs) · IMP-7 (sonnet) · VARIANTE-C (sonnet) · DEP-3 (opus) · V4-5 (opus) · WR-7 (opus; daten.mjs) · WEBSITE-W5 (sonnet) · V4-3d (sonnet; src/ansichten) · WP-ST1 (opus) | E-1 · E-2 · E-3 · E-4 · E-5 · E-6 |
| 4 | 2026-11-25 | A-AUSLEGUNG (sonnet) · ABN-A2-Folge (opus) · ABN-A3 (opus) · ABN-S2-b (opus) · ABN-S2-de (haiku) · ABN-S2-H (haiku) · AKTIVIERUNGEN (sonnet) · BE-3 (sonnet) · BETREIBER-NACHWEISE (sonnet) · BETREIBERSITZUNG (sonnet) · DEP-1 (opus) · DEP-2 (opus) · DEP-4 (opus) · E-DEPLOY-3 (sonnet) · E7W-LISTE (sonnet) · E8-ABNAHME (sonnet) · EXTERNE-PRUEFUNG (sonnet) · FREIGABE-S2 (sonnet) · GATE-DEPLOY-DIGEST (opus) · GATE-EW6 (sonnet) · GATE-RUECKHALT-AU6 (opus) · GATE-VPS-SIGNATUR (opus) · IMP-8 (haiku) · K4-P2 (sonnet) · K4-P5 (sonnet) · K4-P6 (haiku) · K4-P8 (opus) · MEHRSCHICHTIG-BETREIBER (sonnet) · MODINERT-L3 (sonnet) · N04-UI (sonnet) | – |
| 5 | 2026-12-02 | N08C-EINSAETZE (sonnet) · N13-ENTLASTUNG (sonnet) · N14-REST (sonnet) · OPT-2 (opus; daten.mjs) · P2-38 (sonnet) · RB-P217 (sonnet + opus) · RC-WECHSEL (opus) · RECHT-1b (sonnet) · REL-0c (opus) · REL-4 (sonnet) · RST-1 (sonnet (Text) + opus (Gegenlesen)) · RST-3 (sonnet) · RST-4 (sonnet) · RST-6 (opus) · RST-8 (opus) · RST-9 (sonnet) · SI-P6b (opus; daten.mjs) · SSOT-UK2 (sonnet) · V4-4c (sonnet) · V4-4d (sonnet) · V4-6 (opus) · W225-LIEFERUNG (sonnet) · W226 (sonnet) · W227-BETRIEB (sonnet) · W234 (sonnet) · WEBSITE-W6 (opus) · WEBSITE-W7 (sonnet) · WEBSITE-W8 (sonnet) · WP-09 (opus) · WP-34 (sonnet) | – |
| 6 | 2026-12-09 | WP-36 (sonnet) · WP40-TEXTABSTAND (sonnet) · WR-4 (opus; daten.mjs) · WP-I4 (sonnet + opus-review; App.jsx, rechte.mjs) · WP-I31 (sonnet + opus-review) · WR-8 (sonnet; daten.mjs) · WR-9 (opus; daten.mjs) · WP-I19 (sonnet + opus-review; App.jsx) · WP-I7 (sonnet) · WP-I25 (sonnet) · WP-I23 (haiku + sonnet) · WP-I1 (sonnet + opus-review) · WP-I16 (opus; App.jsx, rechte.mjs) · WP-I8 (sonnet; App.jsx) | – |
| 7 | 2026-12-16 | WP-42 (opus) · WP-PILOT (sonnet) · WP-I26 (sonnet) · WP-I28 (sonnet; App.jsx) · WP-I20 (sonnet + opus-review; App.jsx) | E-23 · E-24 |
| 8 | 2026-12-23 | WP-I9 (sonnet + opus-review; App.jsx) · WP-I29 (sonnet; App.jsx) · WP-I34 (sonnet + opus-review) · WP-I27 (opus) · WP-I18 (sonnet) · WP-I22 (sonnet; App.jsx) | – |
| 9 | 2027-01-05 | WP-I33 (sonnet; App.jsx) · WP-I32 (sonnet; App.jsx) · WP-I36 (sonnet; App.jsx) | – |
| 10 | 2027-01-12 | WP-I24 (sonnet; App.jsx) · WP-I30 (sonnet; App.jsx) | E-24i |
| 18 | 2027-03-09 | WP-I21 (sonnet) · WP-I37 (opus (Review) / sonnet) | – |
<!-- AUTO:END wellen -->

## 6. Unsicherheiten des Modells

Die damals gemessenen Review-Auflagen erhöhten die Bearbeitungszeit. Für die damalige Rechnung kamen Annahmen zu Code-Rotation, Korrekturrevisionen nach Lohnexport, Zwei-Faktor-Schutz, Zustellung, Geräteprüfungen, Rechtsprüfung und fachlicher Abnahme hinzu.

## 7. Zeitprognosen

### 7.1 Gemessener Durchsatz (Git-Historie)

Gemessen mit `git log origin/integration/centric-complete --first-parent --merges` und
`gh pr list --state merged --base integration/centric-complete`, Werte in `annahmen.messung` der Quelle:

- **Zeitraum:** 2026-11-02 16:51 (Merge #20, H8+) bis 2026-11-03 18:26 (Merge #66) = 2 Arbeitstage mit rund 22 Stunden
  Commit-Aktivität (11-02 16–24 Uhr, 11-03 05–19 Uhr; Agenten liefen auch nachts in der Sitzung).
- **Merges in die Integration:** 46 PRs (#21–#66). Davon 30 Erstlieferungen von Paketen (inkl. #48 Werkzeuge) und
  **16 reine Nacharbeiten** nach Reviews (Nachträge b/c/d, Flake-Fix) = **35 %**; drei weitere Erstlieferungen enthielten
  bereits Nachträge (#32, #42, #51).
- **Integriert:** 29 ACC45-Pakete plus der Server-Teilumfang von sechs WP-19-Modulen, zusammen **92 PT** nominal
  (alte Einzelwerte). Ohne WP-10/11, die über Wochen vorbereiteten Code aus #6/#7 portierten: **82 PT in 2 AT ≈ 41 PT je AT**.
- **Review-Schleifen:** von 28 Nachweisen nennen 19 Auflagen und 10 eine Ablehnung mit Nachbesserung.
- **Latenz** erster eigener Commit → Merge: Median 2,3 h, 75 % unter 5,1 h (ohne #20/#31). Das unterschätzt die
  Bearbeitungszeit, weil Agenten oft erst am Ende committen; ein Paket mit Review und Nachtrag brauchte typisch einen
  halben bis ganzen AT (WP-14 → 14b, WP-26, WP-16).
- **Verzerrung nach oben:** Die ersten Pakete waren klar umrissen (P0, Server, wenig `App.jsx`), teils vorbereitet; die
  Restarbeit liegt stärker in `App.jsx`, in neuen Algorithmen (WP-I7/I8/I12/I19/I20) und hängt an Entscheidungen.

### 7.2 Rechnung

Je Szenario wird der Ablauf mit den Paketen der Quelle **simuliert** (keine Schätzung nach Paketanzahl):

1. **Rest-PT je Paket** aus `aufwandPT` (optimistisch `min`, realistisch Mitte, Probleme `max` × 1,25 Nacharbeit);
   laufende Pakete mit `restPT` oder Anteil (IN_PROGRESS 0,5, REVIEW 0,2); integrierte Pakete 0. Die Spannen der
   ACC45-Altpakete sind Altwert bis +35 % (gemessene Nacharbeitsquote), WP-19 und Intelligence übernehmen die Spannen
   ihrer Pläne (dort ist ein Review-Anteil enthalten).
2. **Dauer je Entwicklungspaket** in AT = max(Mindestdauer, Rest-PT ÷ PT je Agent und AT). Die Mindestdauer bildet die
   Review-Schleife ab (ein Paket wird nicht schneller als ein Review-Durchgang integriert).
3. **Kapazität:** optimistisch 4 Agenten × 10 PT ≈ gemessene 41 PT/AT; realistisch 3 × 6 = 18 PT/AT (Abschläge für
   kürzere Sitzungstage, `App.jsx`-Serialisierung, schwierigere Pakete); Probleme 3 × 3,5 = 10,5 PT/AT.
4. **Ablauf:** Listenplanung — sobald Abhängigkeiten erfüllt sind und ein Agent frei ist, startet ein Paket, sofern
   keine seiner Konfliktzonen belegt ist; Vorrang haben ACC45, Folgepakete und WP-19 vor Intelligence, darin die
   längste Restkette. Die **Treiberkette** unter jeder Tabelle zeigt rückwärts, worauf das letzte Paket gewartet hat. WP-09 zählt nur als Livegang-Reihenfolge.
5. **Extern:** Pakete `E-*` belegen keinen Agenten und dauern ihre `wartezeitAT` (min / Mitte / max). Ihr eigener
   `aufwandPT` ist Begleitaufwand (Betreiber), nicht Entwicklungszeit, und steht nicht in der Rest-PT-Spalte.
6. **Kalender:** Tag 1 = 2026-11-04, Arbeitstage Mo–Fr ohne bundesweite Feiertage (Liste in `annahmen.feiertage`).

Zur Kontrolle steht neben der Simulation die **Untergrenze Arbeit ÷ Kapazität**; die Simulation liegt darüber, wenn
Abhängigkeiten oder Konfliktzonen die Agenten nicht auslasten.

### 7.3 Ergebnis

<!-- AUTO:BEGIN prognose -->
**A – ACC45-Backlog (WP-01…WP-47 + Folgepakete, ohne WP-19-Module, ohne Intelligence, ohne Release WP-42/42a)**

| Szenario | Rest-PT (Entwicklung) | Untergrenze Arbeit ÷ Kapazität | Simulierte Dauer | fertig am |
|---|---|---|---|---|
| optimistisch | 130,8 | 3,3 AT | **9 AT** | **2026-11-16** |
| realistisch | 184,3 | 10,2 AT | **23 AT** | **2026-12-04** |
| bei Problemen | 297,2 | 28,3 AT | **50 AT** | **2027-01-18** |

Treiberkette A (realistisch): OPT-4 (wartet auf Zone daten.mjs) → WR-9 (wartet auf Zone daten.mjs)

**B – Technische Vollumsetzung (ACC45 + WP-19 + Intelligence, integriert und reviewt, ohne externe Freigaben, ohne Rollout WP-42)**

| Szenario | Rest-PT (Entwicklung) | Untergrenze Arbeit ÷ Kapazität | Simulierte Dauer | fertig am |
|---|---|---|---|---|
| optimistisch | 360,3 | 9 AT | **15 AT** | **2026-11-24** |
| realistisch | 494,8 | 27,5 AT | **48 AT** | **2027-01-14** |
| bei Problemen | 786,6 | 74,9 AT | **119 AT** | **2027-04-27** |

Treiberkette B (realistisch): WP-I30 (wartet auf Zone App.jsx) → WP-I37

**C – Produktionsreife (B + externe Abnahmen, Freigaben und Wartezeiten, Rollout)**

| Szenario | Rest-PT (Entwicklung) | Untergrenze Arbeit ÷ Kapazität | Simulierte Dauer | fertig am |
|---|---|---|---|---|
| optimistisch | 363,3 | 9,1 AT | **48 AT** | **2027-01-14** |
| realistisch | 498,5 | 27,7 AT | **89 AT** | **2027-03-12** |
| bei Problemen | 792,2 | 75,4 AT | **134 AT** | **2027-05-20** |

| Szenario | Produktiv-Deploy (E-23) | C1: ACC45 + WP-19 produktionsreif (Pilot E-24 bestanden) | C2: Intelligence produktionsreif (WP-I37) |
|---|---|---|---|
| optimistisch | 17 AT → 2026-11-26 | 27 AT → 2026-12-10 | 48 AT → 2027-01-14 |
| realistisch | 33 AT → 2026-12-18 | 46 AT → 2027-01-12 | 89 AT → 2027-03-12 |
| bei Problemen | 51 AT → 2027-01-19 | 66 AT → 2027-02-09 | 134 AT → 2027-05-20 |

Treiberkette C1 (realistisch): E-22 → WP-42 → E-23 → E-24

Treiberkette C2 (realistisch): E-22 → WP-42 → E-23 → E-24 → E-24i → WP-I21 → WP-I37

| Parameter | optimistisch | realistisch | bei Problemen |
|---|---|---|---|
| gleichzeitige Entwicklungsagenten | 4 | 3 | 3 |
| PT-Äquivalent je Agent und Arbeitstag | 10 | 6 | 3,5 |
| Kapazität PT je Arbeitstag | 40 | 18 | 10,5 |
| Mindestdauer je Paket (Review-Schleife) | 0,25 AT | 0,5 AT | 1 AT |
| PT aus der Spanne | min | Mitte | max |
| Aufschlag Nacharbeit | × 1 | × 1 | × 1,25 |
| externe Wartezeit aus der Spanne | min | Mitte | max |
| App.jsx nach WP-39 frei | ja | nein | nein |

Rest-Anteil laufender Pakete ohne eigenes `restPT`: IN_PROGRESS 0,5, REVIEW 0,2. Tag 1 = 2026-11-04; Arbeitstage Mo–Fr ohne 2026-12-24, 2026-12-25, 2026-12-31, 2027-01-01, 2027-03-26, 2027-03-29, 2027-05-06, 2027-05-17, 2027-10-03, 2027-12-24.
<!-- AUTO:END prognose -->

**Lesart.** A ist reine Entwicklungszeit für den bisherigen ACC45-Backlog samt Folgepaketen; Pakete, die auf
Betreiberhandlungen warten (WP-30, WP-36, WP-44), sind darin nur mit ihrem Agentenanteil enthalten. B enthält
Intelligence-Pakete, die real ohne externe Voraussetzungen nicht fertig werden (WP-I18 ohne Anbieterzugang, WP-I21 ohne
Pilotdaten, WP-I27 ohne DSFA); B ist für diese Pakete eine Untergrenze. C trennt den **Produktiv-Deploy** (E-23), **C1** (ACC45 + WP-19
produktionsreif: Pilot E-24 zwei Wochen ohne P0/P1 bestanden) und **C2** (Intelligence produktionsreif, WP-I37). C2
wartet auf Intelligence-Piloten (E-24i), die eine laufende Produktion voraussetzen. In der realistischen Rechnung
bestimmte die im Modell angesetzte Wartezeit für E-17a und E-17 den berechneten Auslieferungstermin. Ein zweiter
Pfad führte von WP-16 über WP-16c und E-29 zu WP-42.

### 7.4 Annahmen und Unsicherheiten

- **Zeitarten:** Die Rest-PT-Spalte enthält Entwicklung. Die historischen Wartezeiten `wartezeitAT` beruhen auf Annahmen der Simulation.
- **PT-Schätzungen** der Folgepakete sind eigene Schätzungen dieses Plans; WP-19 und Intelligence stammen aus ihren
  Plänen und sind dort als „nicht belegt“ markiert. Größte Einzelunsicherheiten: WP-I7/I8 (Planungsalgorithmus),
  WP-I12 (Extraktion aus `App.jsx`), WP-I19/I20 (reale Altpläne, neue Lösungswege), WP-21 (Gerätematrix).
- **Durchsatz:** Die zwei Messtage aus Abschnitt 7.1 überschätzen den längerfristigen Durchsatz.
- **Keine Statusschönung:** WP-16 (REVIEW), WP-09 (Staging/main offen), WP-33 (veralteter Branch) und die teilweise
  integrierten WP-19-Module zählen mit ihrem Rest; „geplant“, „vorbereitet“, „spezifiziert“ zählt nie als fertig.
- **Nicht modelliert:** Ausfälle der CI, Flakes (bisher einzeln behoben, `ci-flakes-nachweis.md`), Rebase-Kosten langer
  Branches, Urlaubs- und Krankheitstage des Betreibers.
