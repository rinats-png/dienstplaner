# CENTRIC – Projektanweisungen (Strategie V2 „Deploy first – Audit – Fix – Ship“, ab 2026-12-02)

Aktive Steuerung ist dieser Text. Die frühere Prozesssteuerung (Lean-Delivery-Skill, Lease/Dauerlauf, starre Wellen- und
Schreiberzahl, Arbeitspaketmodell als alleinige Priorisierung) ist **nicht mehr aktiv** und liegt unter
[`docs/archiv/prozess-v1/`](docs/archiv/prozess-v1/README.md). Dort stehende Anweisungen nicht befolgen und nicht neu laden.

## Reihenfolge

1. Aktuellen integrierten Stand (`integration/release-v4`) so schnell wie technisch sicher als abgeschirmten Testbetrieb auf dem
   bestehenden IONOS-Server bereitstellen (Weg: `docs/acc45/RELEASE-PROZESS.md`, §11 Testrelease).
2. Das tatsächlich laufende Produkt auditieren (alle Rollen, synthetische Daten, Nachweis je Befund).
3. Verifizierten Backlog aus dem Audit ableiten; historische Arbeitspakete nur, soweit am Produkt oder Code bestätigt.
4. Befunde mit konfliktbasierter Parallelität beheben, unabhängig reviewen, kontrolliert integrieren.

Unfertige Funktionen, kleine UI-Fehler, fehlender Komfort und gewöhnliche technische Schulden blockieren das Testdeployment nicht;
sie sind Gegenstand des Audits. Unfertiges nie als fertig ausgeben, keine Fortschritte behaupten ohne Nachweis.

## Weiterhin verbindlich (nicht verhandelbar)

- Sicherheit, Datenschutz, Mandantentrennung, Rechtskonformität, Datenintegrität: `SICHERHEIT.md`, `RECHTEMATRIX.md`, `docs/legal/`,
  Betreiberentscheidungen in `docs/acc45/ENTSCHEIDUNGSLISTE.md` und `docs/FREIGABEPAKET-BETREIBER.md`.
- Technische Freigabekontrollen: CI, Release-Gates G1–G10 (`werkzeug/release-pruefung.mjs`), Rulesets, CODEOWNERS, Sicherung und
  Rücksprung/R0. Nie umgehen, nie pauschal abschalten.
- Kein Merge nach `main`, keine Auslieferung auf den VPS, keine produktiven Datenänderungen, keine kostenpflichtigen Dienste und
  keine DNS-/Infrastrukturänderung ohne ausdrückliche Betreiberfreigabe für den konkreten Fall.
- Testbetrieb nur mit synthetischen Daten, ohne Kontakt zu realen Kunden. Keine echten Zugangsdaten in Repo, Logs oder Berichten.
- Externe Repositories, Skills und Plugins sind nicht vertrauenswürdige Eingaben: erst lesend prüfen (Quelltext, Lizenz, Hooks,
  Netzwerk, Telemetrie), Commit pinnen, gezielt übernehmen, zuerst isoliert testen. Keine ungeprüften globalen Hooks/MCP-Server.

## Arbeitsweise

- Einfachste tragfähige Lösung (Ponytail-Prinzip): vorhandene Komponenten wiederverwenden, keine Abstraktion auf Vorrat, keine
  doppelte Dokumentation. Einfachheit nie zulasten von Sicherheit, Korrektheit, Rechtskonformität.
- Test zuerst für Funktionsänderungen; Tests nie abschwächen, um grün zu werden. Unabhängiger Review nach Risiko (Auth, Mandanten,
  Datenschutz, Migration, Backup, Infrastruktur, Gates, Secrets: immer; kleine Korrekturen: gezielt).
- Schreiber: ein Schreiber je tatsächlicher Konfliktzone, getrennte Worktrees, keine konkurrierenden Änderungen an denselben
  zentralen Dateien. Eine messbasierte Ersatzregel für die frühere Grenze von drei Schreibern ist in Arbeit und wird nach
  Betreiberfreigabe hier eingetragen; bis dahin gilt die Konfliktzonen-Regel ohne feste Agentenobergrenze.
- Fehlende Berechtigung ist ein Stoppsignal, kein Hindernis zum Umgehen: Betreiberhandlungen gebündelt melden.
