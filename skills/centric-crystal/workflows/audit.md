# Workflow: Bestands-Audit (`audit.md`)

Geeignet für Modus `AUDIT` (standardmäßig **read-only**, keine Code-Mutationen ohne ausdrücklichen Auftrag).

## 4-Pass-Prüfung

1. **Pass 1 — Scope & Bestandsschutz (`crystal-system.md`, `protected-design.json`):**
   - Prüfbereich definieren (inkl. Light & Midnight Amber, `.dicht`, `feldmodus`, Smartphone `320px` & Landscape `max-height: 500px`).
   - Geschützte Designentscheidungen (Soft Apricot, Midnight Amber, WebGL-Hybrid-Glas, Dienstplan-Dichte, `Geist` + `Instrument Sans`, 103 Tabler-Icons) explizit **nicht** als Mängel werten.
   - Offene Konflikte `E1`–`E7` mit `INFO` / `ungeklaert` ausweisen.
2. **Pass 2 — Deterministischer Guard & Statik:**
   ```bash
   npm run crystal:guard -- --mode AUDIT --diff HEAD --json
   ```
   Alle `BLOCKER` (`CC-M01..CC-M13`) und `WARNING` (`CC-A01..CC-A10`) gegen `rules/baseline-existing.json` abgleichen (Neuverstoß vs. dokumentierter Altbestand).
3. **Pass 3 — Domänen- & Zustandsprüfung (mit Evidenz `pfad:zeile`):**
   - A11y (`accessibility.md`): `:focus-visible`, `inert`, `2.5.8` Zielgröße, Kontrast über Glas (`grundStuetzen`), 5 Opak-Rückfälle.
   - Layout & Responsive (`responsive.md`, `tables.md`): `320px` Reflow, `min-width: 0`, `100dvh`, Landscape-Kopfzeile & -Dialoge.
   - Motion & Performance (`motion.md`, `performance.md`): Frequenz-Gate `0 ms`, kein `transition: all`, kein animiertes `backdrop-filter`, kein `setState` in `rAF`, `App.jsx:650-657` Kill-Switch.
4. **Pass 4 — Laufzeit / Browser (optional):**
   - Nur bei verfügbarem Browser (`e2e/wcag-matrix.spec.mjs`, `e2e/v4-visuell.spec.mjs`, `werkzeug/isoliert.sh`). Ohne Browserlauf **zwingend `NOT_RUN`** melden, niemals `PASS`.
