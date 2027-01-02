# Workflow: UI-Implementierung (`implementation.md`)

Geeignet für Modus `QUICK`, `STANDARD`, `DEEP` und `MOTION`.

## 1. Vorab-Check (`Recon`)
- Bestehende Crystal-1.5-Bausteine (`src/ui/bausteine.jsx`, `src/icons/register.js`, `src/ui/rueckfrage.jsx`, `src/ui/dialogfokus.js`) wiederverwenden (Reihenfolge: Löschen -> Native HTML -> Bestehendes Crystal-Component/Token -> Wert korrigieren -> Neu bauen).
- Tokens aus `src/v4/tokens.js` über `--v4-*` / `--c15-*` nutzen; sowohl **Crystal 1.5 Light (`hell`)** als auch **Midnight Amber (`dunkel`)** mitdenken.
- Für Dienstplan-/Tabellenansichten § 7 Dichteschutz beachten (`tables.md`, `24×24px` Raster-Baseline, `tabular-nums`, keine Weißraum-Inflation).

## 2. Pflichtzustände & Barrierefreiheit
- Alle 5 Zustände abdecken: Leer (`Leer`), Laden (`Laden` + `aria-busy`), Fehler (`Feldfehler`/`V4Hinweis` + Recovery-Pfad), Fokus (`:focus-visible`, Dialog-Trap + `inert`), Deaktiviert (`disabled` / `aria-disabled`).
- Status/Fehler nie allein durch Farbe ausdrücken (Symbol/Icon + Text).
- Bei neuen Bestätigungsdialogen `Rueckfrage` verwenden (`CC-M13`), Paste niemals blockieren (`CC-M09`).
- Bei Motion-Änderungen (`motion.md`): `100+/Tag -> 0 ms`, nur `transform`/`opacity`, `transition: none` beim Drag, `prefers-reduced-motion`-Schutz (`CC-M12`).

## 3. Verifikation vor Abschluss
1. Guard ausführen:
   ```bash
   npm run crystal:guard -- --mode STANDARD --diff HEAD --json
   ```
2. Betroffene Tests laufen lassen (`npx vitest run pruefungen/crystal15-designsystem.test.js pruefungen/cr14-crystal-waechter.test.js`, ggf. `pruefung:v4-tokens`, `pruefung:centric-crystal`, `npm run lint`).
3. Browser-/E2E-Checks (`e2e/wcag-matrix.spec.mjs`, `e2e/v4-visuell.spec.mjs`) nur isoliert per `werkzeug/isoliert.sh` ausführen; falls kein Browser ausgeführt wurde, strikt als `NOT_RUN` dokumentieren.
4. Übergabeblock ausfüllen (`workflows/review.md`).
