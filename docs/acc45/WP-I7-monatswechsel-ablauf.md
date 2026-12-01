# WP-I7/WP-I9 — Planvorschlag und Verbessern über den Monatswechsel: Ablaufprüfung

Stand: 2026-12-01, Basis `origin/integration/release-v4` @ `aff1f22c`, Zweig `acc45/planer-monatswechsel`.
Auftrag R2 (Intelligence-/Produktkern): Den Nutzerablauf Erstellen → Auswahl → Prüfen → Übernahme → Rücknahme (und Verbessern)
über Monatswechsel, Jahreswechsel, abgeschlossenen Vormonat, Ruhezeit/Nachtdienst über die Monatsgrenze und Zeitumstellung
systematisch prüfen, Lücken belegen und schließen.

## Vorgehen

1. Bestand gelesen: `src/ansichten/planer-vorschlag.jsx` (gepinnt), `src/komponenten/planer-verbessern.jsx`, `src/lib/planer-aktionen.js`,
   `src/lib/planer-oberflaeche.js`, `server/lib/planer-aktion.mjs`, `planer-auftrag.mjs`, `planer-rueckgaengig.mjs`,
   `planer-verbessern-aktion.mjs`, `engine/planer.mjs`, `engine/planer-uebernahme.mjs`, `fachpruefung.mjs` (Ruhezeit ± 2 Tage mit
   `uhrversatz`), `docs/acc45/WP-I7-nachweis.md`, `WP-I8-nachweis.md`, `WP-I9-nachweis.md`.
2. Vorhandene Prüfungen den Feldern der Matrix zugeordnet (Spalte „Beleg“).
3. Nicht abgedeckte Wege als Lücke L-n benannt, mit Test belegt, wo möglich minimal behoben.

Bereits gelöst laut Nachweis und Tests (nicht neu gebaut): Monatsbindung jeder Antwort (`ymRef`, `epoche`, `gilt()`), ehrliche Meldung
einer bestätigten Übernahme/Rücknahme nach dem Wechsel (`andererMonatHinweis`), Abbruch der eigenen Berechnung bei Monatswechsel und
Verlassen (Review #616, B-4 Schritt 2), späte Liste des alten Monats überschreibt die neue nicht, Basis-Fingerprint mit Fenster ± 31 Tage
(Änderungen im Nachbarmonat machen den Vorschlag ungültig).

## Matrix: Ablaufschritt × Monatswechsel-Variante

Legende: **A** = abgedeckt (vorhandener Test), **B** = behoben/neu belegt in diesem Zweig, **L** = Lücke offen (Entscheidung), — = nicht anwendbar.

Varianten:
V1 Wechsel M → M+1 während der Anfrage · V2 M → M+1 → M (Rückkehr) · V3 Jahreswechsel 12 → 01 · V4 Verlassen der Ansicht ·
V5 Vormonat abgeschlossen · V6 Ruhezeit/Nachtdienst über die Monatsgrenze · V7 Zeitumstellung (28.03./31.10.2027) ·
V8 Rücknahme im Folgemonat (Nachfrist) · V9 Abbruch/429/Neustart

| Schritt | V1 | V2 | V3 | V4 | V5 | V6 | V7 | V8 | V9 |
|---|---|---|---|---|---|---|---|---|---|
| Öffnen, Rücknahme-Liste laden | A (K1) | A (K1) | A (E1) | — | A (S3) | — | — | **B** (N5) | A (S1) |
| Vorschlag erstellen, Berechnung läuft | A (K1, K2) | A (K1) | **B** (E2: Abbruch im Browser, Januar rechnet nur Januar) | A (K2) | **B** (N1) | **B** (N1, N2) | **B** (N3) | — | **B** (C1: Abbruch im 429-Rückzug, L-3); A (S2 Neustart/veraltet/ausgelastet) |
| Ergebnis (Vorschlag + Erfüllungsbericht) | A (K1, E1) | A (K1, E1) | A (E1); **B** (N4) | A (K2) | **B** (N1) | **B** (N1, N2) | **B** (N3) | — | — |
| Auswahl prüfen | A (K1) | A (K1) | **B** (N4 Monatsfremde Auswahl) | A (K2) | — | **B** (N1, N2) | **B** (N3) | — | A (S2) |
| Übernahme bestätigen | A (K1) | A (K1); **B** (E3 Browser) | **B** (E3) | A (K1 Hinweis) | **B** (N1 nur offener Monat) | **B** (N1, N2) | **B** (N3) | — | A (S2) |
| Rücknahme prüfen | A (K1) | A (K1); **B** (E3) | **B** (E3) | — | A (S3) | — | — | **L-2** (N5 belegt) | — |
| Rücknahme bestätigen | A (K1) | A (K1); **B** (E3) | **B** (E3) | — | A (S3) | — | — | **L-2** (N5) | — |
| Verbessern: begutachten | A (K3) | A (K3) | A (V-E2E nur 12/2026) | A (K3) | A (S4) | A (S4 Ruhezeit) | — | — | **B** (C1) |
| Verbessern: übernehmen | A (K3) | A (K3) | — | — | A (S4) | A (S4) | — | — | A (S4) |
| Verbessern: alle ablehnen | **B** (K3+, L-4) | **B** (K3+) | — | — | — | — | — | — | — |
| Verbessern: Rücknahme | A (K3, Code wie Planvorschlag) | A | — | — | A (S4) | — | — | **L-2** | — |
| Rollen (Leitung/Planung ja; SV/BR/MA nichts) | A (E1, S1, K3) | — | — | — | — | — | — | — | — |
| axe der Zustände | A (E1: geschlossen, offen, geprüft, Rücknahme, dunkel) | — | **B** (E2: `planer-folgemonat-vorschlag`) | — | — | — | — | — | — |

Belege (Dateien):
- K1 `pruefungen/intelligence-planer-monatswechsel.test.js` (echte Behälter-Komponente, Hook-Ersatz) — erweitert um den Hinweis „Ablehnung“.
- K2 `pruefungen/intelligence-planer-lauf-ui.test.js` (Abbruch bei Monatswechsel/Verlassen, Fortschritt nach Wechsel).
- K3 `pruefungen/intelligence-planer-verbessern-ui.test.js` Abschnitt 6 — K3+ neu: „Alle ablehnen“ nach dem Wechsel.
- S1 `pruefungen/intelligence-planer-rueckgaengig-liste.test.js`, S2 `pruefungen/intelligence-planer-auftrag.test.js`,
  S3 `pruefungen/intelligence-planer-uebernahme-aktion.test.js` / `-uebernahme.test.js`, S4 `pruefungen/intelligence-planer-verbessern-aktion.test.js`.
- E1 `e2e/intelligence-planer.spec.mjs` (Monatswechsel nach fertigem Vorschlag, Rollen, Mandant, axe).
- **N1–N5 neu** `pruefungen/intelligence-planer-monatsgrenze.test.js` (Kern: Ruhezeit Vormonat → 1., 31.12. → 1.1., abgeschlossener
  Vormonat, Zeitumstellung, Januar als Planungsmonat, Rücknahme über die Grenze).
- **C1 neu** `pruefungen/intelligence-planer-abbruch-rueckzug.test.js` (Client: Abbruch während des 429-Rückzugs).
- **E2/E3 neu** `e2e/intelligence-planer-monatswechsel.spec.mjs` (Browser: Wechsel während der Berechnung mit Abbruch am Server und
  Januar-Vorschlag samt axe; Wechsel nach Übernahme und nach Rücknahme).

## Lücken

| Nr. | Befund | Beleg | Status |
|---|---|---|---|
| L-1 | Keine Prüfung, dass Planer und Übernahme über die Monatsgrenze sehen (Spätdienst/Nachtdienst am letzten Tag des Vormonats, auch abgeschlossen; Frühdienst am 1.1. nach Spätdienst am 31.12.; Zeitumstellung März/Oktober). Verhalten war richtig (Ruhezeitprüfung ± 2 Tage mit `uhrversatz`, Projektion des Fadens ohne Datumsfenster). | N1–N3 | **B** (nur Tests, kein Produktfehler) |
| L-2 | Rücknahme-Listen (Planvorschlag und Verbessern) bieten Datensätze an, die sicher abgelehnt werden: sobald ein Tag des Datensatzes vergangen ist (atomar, `vergangen`), und in der ganzen Nachfrist (1.–7. des Folgemonats) jeden Dezember-Datensatz. Nichts wird falsch geschrieben (409 `vergangen`, Text „Rückwirkend wird nichts geändert“), aber der Knopf führt immer in eine Absage. Die Nachfrist ist laut `planer-rueckgaengig.mjs` eine **ANNAHME, Betreiberentscheidung offen**; `rueckgaengig-liste.test.js` hält die Anzeige in der Nachfrist ausdrücklich fest. | N5 | **L — Entscheidung E-1** |
| L-3 | Abbruch (Monatswechsel, Verlassen, Knopf) während des Rückzugs nach 429/503 beim Abfragen: die Abfrageschleife sah den Abbruch erst nach dem laufenden Abstand (bis 30 s). So lange blieben Planer-Sperre und `beschaeftigt` bestehen — im NEUEN Monat waren „Vorschlag erstellen“/„Plan begutachten“ aus bzw. meldeten „Es läuft gerade schon eine Anfrage“. | C1 (rot ohne Korrektur) | **B** `src/lib/planer-aktionen.js`: Warten zwischen Abfragen ist weckbar, der Abbruch weckt sofort |
| L-4 | Verbessern „Alle ablehnen“ (schreibend: Ablehnung wird protokolliert), dessen Antwort erst nach dem Monatswechsel kam, wurde still verworfen — anders als Übernahme/Rücknahme („nie still verwerfen“). | K3+ (rot ohne Korrektur) | **B** `src/komponenten/planer-verbessern.jsx` + `andererMonatHinweis("ablehnung", …)` |
| L-5 | Browserweg „Wechsel während der Berechnung“ (Server-Abbruch, Folgemonat sofort bedienbar, Januar-Vorschlag) und „Wechsel nach Übernahme/Rücknahme“ nur in Komponententests, nicht im Browser. | E2/E3 | **B** (neue Spec) |
| L-6 | Uneinheitliche Grenze „vergangen“: Planvorschlag-Rücknahme lehnt Tage **vor** heute ab, Verbessern-Rücknahme Tage **bis einschließlich** heute (`ersetzenRueckgaengigPruefen`). Kein Monatswechsel-Fehler, aber am Monatsende/-anfang sichtbar unterschiedlich. | Code | **L — Entscheidung E-2** |
| L-7 | Verbessern über den Jahreswechsel im Browser (Folgemonat 01/2027) und axe des Verbessern-Zustands nach dem Monatswechsel nicht im Browser geprüft (Komponententests decken den Zustand ab). | — | **L** (niedrig, nächster Schritt) |

## Entscheidungen (Vorschlag, nicht umgesetzt)

- **E-1 (zu L-2):** Datensätze, die nicht mehr zurückgenommen werden können (ein Tag vergangen), (a) nicht mehr anbieten — wie schon
  „unbrauchbare“ Datensätze — oder (b) mit Sperre „vergangen“ anzeigen (Verbessern hat dafür `gesperrt`, die gepinnte
  Planvorschlag-Fläche nicht: Pin-Antrag nötig). Damit verbunden: Zweck der Nachfrist von 7 Tagen klären (heute ohne Wirkung).
  Empfehlung: (b) für beide Listen, Server setzt `gesperrt: "vergangen"`; für den Planvorschlag Pin-Antrag für ca. 2 Zeilen in
  `src/ansichten/planer-vorschlag.jsx` (Anzeige des Sperrtexts, Knopf aus).
- **E-2 (zu L-6):** eine Grenze für beide Rücknahmen (heute zählt als vergangen oder nicht).

## Pin-Anträge

Keine Änderung an gepinnten Dateien in diesem Zweig. Nur im Fall E-1 (b): `src/ansichten/planer-vorschlag.jsx` (+2 Zeilen, 419 → 421).

## Reale Läufe

Lokal 2026-12-01, `TZ=UTC`, `--maxWorkers=1`, ein Prozess (Vitest); Playwright-Worker je Lauf angegeben.
- Vitest, 11 Dateien (`intelligence-planer-monatsgrenze`, `-abbruch-rueckzug`, `-monatswechsel`, `-verbessern-ui`, `-verbessern-aktionen`,
  `-lauf-ui`, `-oberflaeche`, `-uebernahme-ui`, `-verbessern-einbindung`, `-testumgebung`, `e2e-flaechen`): **240/240 grün**.
- Gegenproben ohne Korrektur: `intelligence-planer-abbruch-rueckzug` rot („die Aktion endet ohne den Rest des Rückzugs abzuwarten:
  expected false to be true“); `intelligence-planer-verbessern-ui` 1 rot (L-4-Fall), 35 grün.
- Erster Stand (Kopf `5b4272cb`, nur **1 Worker**): Projekt `1024x768` Monatswechsel-Spec + `intelligence-planer.spec.mjs` 11/11 grün;
  Projekt `360x740` Monatswechsel-Spec + Verbessern-Spec 6 grün, 3 übersprungen (Rollen nur an zwei Geräten). Ein Lauf mit 1 Worker
  kann Überschneidungen zwischen Spec-Dateien nicht zeigen.
- Review #710 B-1: Die Monatswechsel-Spec schrieb in denselben Raum wie `intelligence-planer.spec.mjs` (Raum je Projekt, nicht je Arbeiter;
  verschiedene Dateien desselben Projekts laufen bei 2 Arbeitern parallel). Behoben: eigener Raum je Projekt `e2e-planer-monat-<Projekt>`
  (`planerRaumMonatswechsel` in `e2e/planer-testumgebung.mjs`, gleicher Seed samt Aufbau-Übernahme, Umgebung `raeumeMonatswechsel`); die
  übrigen Planer-Specs unverändert; Vertragstest in `pruefungen/intelligence-planer-testumgebung.test.js`.
- Nach der Korrektur, **2 Worker** (`E2E_WORKERS=2`), Projekt `1024x768`, alle drei Planer-Specs im selben Lauf
  (`intelligence-planer-monatswechsel`, `intelligence-planer`, `intelligence-planer-verbessern`): Lauf 1 **18/18 grün** (2,9 min),
  Lauf 2 **18/18 grün** (2,8 min).
- Vitest `intelligence-planer-testumgebung` + `intelligence-planer-monatsgrenze` nach der Korrektur: **29/29 grün**; ESLint ohne Befund.
