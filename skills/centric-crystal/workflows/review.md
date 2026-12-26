# Workflow: Diff- & PR-Review (`review.md`)

Geeignet für Modus `REVIEW` (isoliertes Diff-Review **ohne Cache** und ohne Mutationen am geprüften Diff).

## Grundregeln für `MODE: REVIEW`

- **Kein Cache:** Immer frischen Diff (`git diff HEAD` bzw. Ziel-Range) und aktuelle Quelldateien lesen; keine Annahmen aus früheren Durchläufen übernehmen.
- **Evidenzpflicht:** Jeder Befund benötigt exakt `pfad:zeile` und die konkrete Abweichung; „Not reviewed“ / `NOT_RUN` ehrlich benennen.
- **Trennung Neu vs. Alt:** `Introduced` (im Diff neu) gegen `Pre-existing` (`rules/baseline-existing.json`) abgrenzen.
- **False-Positive-Schutz:** Keine Geschmacksurteile über Crystal 1.5, Schichtfarben, statisches Glas oder dichte Planraster (§ 7 Dichteschutz).

## Prüfschritte

1. Triage (`NONE` / `INDIRECT` / `DIRECT`) prüfen; bei `NONE` frühzeitig `NOT_APPLICABLE` melden.
2. Guard laufen lassen:
   ```bash
   npm run crystal:guard -- --mode REVIEW --diff HEAD --json
   ```
3. Diff gegen `CC-M01`–`CC-M13` (`BLOCKER` -> Verdict `FAIL`) und `CC-A01`–`CC-A10` (`WARNING`) prüfen.
4. Betroffene Tests (`cr14-crystal-waechter.test.js`, `crystal15-designsystem.test.js`, `oeffentliche-angaben.test.js`, `v4-3b-*`) verifizieren; fehlende Browserläufe als `NOT_RUN` ausweisen.

## Übergabeblock-Vorlage

```text
TRIAGE: <NONE|INDIRECT|DIRECT> | MODUS: REVIEW | STATUS: <PASS|FAIL|WARNING|NOT_RUN|BLOCKED|NOT_APPLICABLE>
REFS: <geladene references/*.md oder none>
GUARD: `npm run crystal:guard -- --mode REVIEW --diff HEAD --json` -> <Status>
BEFUNDE:
- [BLOCKER|WARNING|INFO] <pfad:zeile> (<Regel-ID>): <knappe Beschreibung>
OFFEN: <NOT_RUN-Checks, ungeklaerte E1..E7, Empfehlung>
```
