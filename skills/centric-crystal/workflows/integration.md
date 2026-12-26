# Workflow: Integration & Abnahme (`integration.md`)

Für die Zusammenführung von UI-Änderungen aus Worktrees oder Teilschritten in den Integrationsbranch.

## 1. Vor der Integration
- Alle Worker-Übergaben im kompakten Format einsammeln (`STATUS` muss `PASS` oder begründetes `WARNING`/`NOT_RUN` sein; kein offenes `FAIL`/`BLOCKED`).
- Prüfen, dass keine geschützte Datei (`rules/protected-design.json`) ohne explizite Betreiberfreigabe verändert wurde (`V4_TOKENS_VERSION === 4`).
- Prüfen, dass `rules/baseline-existing.json` nicht stillschweigend erweitert wurde (`auto_update_forbidden: true`).

## 2. Gemeinsame Endprüfung nach Integration
1. Guard auf dem integrierten Stand ausführen:
   ```bash
   npm run crystal:guard -- --mode GUARD --diff HEAD --json
   ```
2. Skill-, Token-, Designsystem- und Öffentlichkeitsprüfungen ausführen:
   - `npm run pruefung:centric-crystal`
   - `npm run pruefung:crystal-designsystem`
   - `npm run pruefung:v4-tokens`
   - `npx vitest run pruefungen/oeffentliche-angaben.test.js`
   - `npm run lint` & `npm run build`
3. Bei relevanten Layout-/A11y-Änderungen isolierte Playwright-Läufe (`e2e/wcag-matrix.spec.mjs`, `e2e/v4-visuell.spec.mjs`) über `werkzeug/isoliert.sh` durchführen; falls nicht gelaufen, ehrlich `NOT_RUN` dokumentieren.
4. Keine lokalen Pfade, keine geheimen Ablagen, keine Betriebsgrößenmuster in Commit-Texten oder Dateien hinterlassen.
