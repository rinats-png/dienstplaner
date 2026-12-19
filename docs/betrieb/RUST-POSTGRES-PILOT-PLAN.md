# CENTRIC — P5-Pilotkonzept: Rust + PostgreSQL (Evaluierungsplan)

> **Status:** Konzept / Entscheidungsvorlage — **kein** produktiver Umbau, **keine** gemessenen Benchmarks vorab, **keine** Berührung von `srv-prod-01`.

## 1. Ziel & Leitplanken

Prüfen, ob ein schlanker Rust-Dienst mit PostgreSQL gegenüber dem aktuellen Node.js-/JSON-Bestandsstack reale Vorteile bei Latenz, Speicherverbrauch, Nebenläufigkeit und Betriebssicherheit liefert — bevor überhaupt über eine schrittweise Migration entschieden wird.

**Verbindliche Leitplanken:**
- **0 Berührung der Produktion (`srv-prod-01`):** eigener Branch, eigener Docker-Compose-Stack, eigene PostgreSQL-Instanz, synthetische Seed-Daten.
- **Keine erfundenen Messwerte:** alle Zielgrößen sind Messkategorien, keine Vorab-Versprechen.
- **Kein Big-Bang-Umbau:** ohne belastbare Messdaten und explizite Betreiberfreigabe bleibt der aktuelle Produktivstack unverändert.
- **Identische Fachlogik:** bestehende Node.js-Regelwerke (insbesondere ArbZG, Schichtrotation und Preisversionierung) bilden die verbindliche Referenz.

## 2. Isoliertes Vergleichsziel

| Komponente | Ist-Referenz (Node.js) | Pilot-Stack (Rust + PostgreSQL) |
|---|---|---|
| Laufzeit | Aktuelle Container-Baseline aus `deploy/` | Isolierter Container (`axum`/`tokio` + `sqlx`) |
| Datenhaltung | Dateibasierte Bestandsablage (wie in Prod) | PostgreSQL (eigene Instanz, RLS-fähiges Schema) |
| Mandantendaten | Identischer synthetischer Seed (`99` und `499` aktive MA) | Identischer Seed per deterministischem Importskript |
| Netzwerk / Secrets | Nur `127.0.0.1` / isoliertes Testnetz, keine Prod-Daten | Nur `127.0.0.1` / isoliertes Testnetz, keine Prod-Daten |
| Preisstand | Referenzversion zum Pilot-Stichtag (z. B. `2026-12-19`, sobald verabschiedet) | Exakt dieselbe Referenzversion als JSON-Fixture |

## 3. Definierter Pilot-Slice (minimal, repräsentativ)

Nur vier eng abgegrenzte Pfade werden doppelt implementiert und gegeneinander gemessen:

1. **Mandant lesen & Mandantentrennung (Read/Isolation)**
   - Mandanten-Stammdaten und Tarifkonfiguration je `mandant_id` lesen.
   - Negativtest: Cross-Tenant-Zugriff liefert durchgängig `403`/`404` (sowohl auf App-Ebene als auch über PostgreSQL Row-Level Security).
2. **Personal CRUD (Read/Write)**
   - Anlegen, Aktualisieren und Listen von `99` bzw. `499` aktiven Mitarbeitenden inkl. Qualifikationsverweisen.
   - Parallele Schreibzugriffe testen (Optimistic Locking / Transaktionssicherheit).
3. **Monatsplan-Prüfpfad (Rechenlast)**
   - Monatsplan für `99` bzw. `499` aktive MA gegen die bestehende Kern-Regelprüfung (Ruhezeit, Unterbesetzung, Schichtfolge) auswerten.
   - Byte-/Semantikvergleich der Prüfhinweise gegen den Node.js-Referenzoutput.
4. **Tarifberechnung (Referenz-Stichtag `2026-12-19`)**
   - Identische Eingabematrix (Tarifstufe, Standorte, aktive MA, Planer, Betriebsleiter, Inklusivpakete) gegen beide Stacks rechnen.
   - Exakte Cent-Genauigkeit (Ganzzahl-Cent-Arithmetik, keine Gleitkomma-Abweichung) als Pflichtkriterium.

**Ausdrücklich nicht im Pilot:** vollständige UI-Migration, KI-/Hilfe-Funktionen, Mailversand, Produktions-Datenübernahme, DSGVO-Löschvollzug, Abrechnungslauf-Versand.

## 4. Messaufbau & Vergleichsmetriken

Beide Stacks laufen auf derselben Host-Hardware mit identischen Container-Limits (CPU/RAM), nach festem Aufwärmlauf (Warmup) und identischer Lastkurve (`k6` oder `oha`):

| Kategorie | Metrik | Erhebung |
|---|---|---|
| Latenz | p50, p95, p99 (ms) je Endpoint | `99` MA & `499` MA, sequenziell + parallel |
| Arbeitsspeicher | RSS im Leerlauf, unter Last, Peak (MB) | `docker stats` / cgroup v2 `memory.current` |
| CPU | CPU-% & Zeit je 1 000 Anfragen | cgroup v2 `cpu.stat` |
| Artefakt / Speicher | Image-Größe, DB-Dateigröße auf Platte (MB) | `docker image ls`, `pg_database_size` |
| Kaltstart | Zeit bis `/gesund` HTTP 200 (ms) | 5 kalte Containerstarts (Median) |
| Korrektheit / Parität | Abweichungen JSON/Cent/Prüfhinweise | Automatisierter Differential-Test (Soll: 0) |
| Sicherheit | Cross-Tenant-Treffer, SQL-Injection-Proben | Pflicht-Testsuite (Soll: 0 Treffer) |
| Betrieb & Backup | Dump-/Restore-Dauer & Migrationsaufwand | `pg_dump` / `pg_restore` mit Hash-Prüfung |

## 5. Zeitrahmen & Phasen (ohne Prod-Risiko)

1. **Phase A — Schema & Seed:** PostgreSQL-Schema mit RLS, deterministischer Seed (`99` und `499` MA), Referenz-JSON-Fixtures aus Node.js.
2. **Phase B — Pilot-Slice:** Implementierung der 4 Endpunkte in Rust + Differential-Test-Harness gegen Node.js.
3. **Phase C — Last- & Betriebsmessung:** Wiederholbare Messung aller 8 Kategorien aus Abschnitt 4, Rohdaten-Ablage außerhalb von Prod.
4. **Phase D — Entscheidungsbericht:** Gegenüberstellung *Vorteile vs. Pflege-, Lern- und Migrationskosten* für den Betreiber.

## 6. Verbindliche Abbruchkriterien (Stop-Gates)

Der Pilot wird **sofort gestoppt bzw. verworfen**, wenn eines der folgenden Kriterien eintritt:
- **Paritätsbruch:** Fachlogik- oder Cent-Abweichungen lassen sich nicht deterministisch auf 0 reduzieren.
- **Sicherheitslücke:** ein Cross-Tenant-Leak oder umgehbare RLS-Policy tritt auf und ist nicht sauber behebbar.
- **Betriebsnachteil:** Backup-/Restore-Prozess, Observability oder Schema-Migrationen werden deutlich komplexer oder fehleranfälliger als der heutige V2-Betrieb.
- **Geringer Realgewinn:** bei `499` aktiven MA liegt kein klarer, praxisrelevanter Vorteil bei Latenz (p95/p99), RAM oder Nebenläufigkeit vor, der die Zweitsprache Rust und eine Migration rechtfertigen würde.
- **Wartungsrisiko:** fehlende nachhaltige Betreubarkeit für Änderungen an Arbeitszeit- und Tarifregeln durch das kleine Team.

## 7. Entscheidungsgate für den Betreiber

Nach Abschluss von Phase C erhält der Betreiber einen nüchternen Messbericht und wählt explizit genau eine Option:

1. **Verwerfen (Option A):** Bei Node.js bleiben; Pilot-Branch archivieren, nur ggf. einzelne Learnings (z. B. Indizes/Caching) übernehmen.
2. **Hybrid (Option B):** Nur gezielte Engpass-Komponenten (z. B. PostgreSQL-Anbindung oder Rechenkern) isoliert weiter evaluieren.
3. **Stufenmigration (Option C):** Erst nach nachgewiesenem Messvorteil, geschlossener Sicherheitsabnahme und eigenem Rollback-Plan weiterplanen.

**Keine Architekturumstellung ohne reale Messzahlen aus Phase C und schriftliche Betreiberfreigabe.**
