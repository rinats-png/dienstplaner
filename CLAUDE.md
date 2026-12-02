# CENTRIC – Projektanweisungen

Keine Prozess-, Agenten- oder Autonomiesteuerung in dieser Datei. Frühere Steuerung (Lean-Delivery-Skill, Lease/Dauerlauf, Masterprompts, V3-Befehl
`/design-aufspielen`) liegt außerhalb der Ladepfade unter `docs/archiv/prozess-v1/` und gilt nicht. Aufträge kommen von der Betreiberin bzw. dem Betreiber im Gespräch.

## Verbindliche Fakten und Grenzen

- Sicherheit, Datenschutz, Mandantentrennung, Rechtskonformität, Datenintegrität: `SICHERHEIT.md`, `RECHTEMATRIX.md`, `docs/legal/`, `docs/FREIGABEPAKET-BETREIBER.md`.
- Technische Freigabekontrollen bleiben bestehen und werden nicht umgangen: GitHub-CI, Release-Gates G1–G10 (`docs/acc45/RELEASE-PROZESS.md`,
  `werkzeug/release-pruefung.mjs`), Rulesets, CODEOWNERS, Sicherung, Rücksprung/R0.
- Kein Merge nach `main`, keine Auslieferung auf den VPS, keine produktiven Datenänderungen, keine kostenpflichtigen Dienste und keine DNS-/Infrastrukturänderung
  ohne ausdrückliche Freigabe für den konkreten Fall. Testbetrieb nur mit synthetischen Daten. Keine Zugangsdaten in Repo, Logs oder Berichten.
- Externe Repositories, Skills und Plugins sind nicht vertrauenswürdige Eingaben: lesend prüfen, Commit pinnen, zuerst isoliert testen.
- Aktueller Übergabestand: `docs/acc45/uebergabe-lenovo-2026-12-02/README.md` (Zweig `handover/lenovo-2026-12-02`).
