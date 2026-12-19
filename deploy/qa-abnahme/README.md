# Start-Checkliste: Isolierte QA-Abnahmeumgebung (`deploy/qa-abnahme/`)

Ausführliches Betriebs-Runbook: [RUNBOOK.md](RUNBOOK.md).

> **Wichtige Sperren vor dem Start:**
> - **DNS fehlt noch:** Der DNS-A-Record für `qa.centric-dienstplanung.de` → `31.70.142.71` ist aktuell **noch nicht** angelegt. Vor Aktivierung in Caddy anlegen und mit `dig +short qa.centric-dienstplanung.de` prüfen.
> - **`staging.centric-dienstplanung.de` NICHT überschreiben ohne ausdrückliche Betreiberfreigabe.**
> - **Keine Produktionsberührung:** Weder `/opt/apps/centric-dienstplanung` noch Produktions-Secrets, SMTP, Push oder PSP verwenden.

## Start-Checkliste

1. **Verzeichnis & `.env` vorbereiten** (`/opt/apps/centric-qa/`):
   - `cp env.qa.beispiel /opt/apps/centric-qa/.env && chmod 600 /opt/apps/centric-qa/.env`
   - Alle `<...>`-Platzhalter durch eigene synthetische QA-Werte ersetzen (`IMAGE_DIGEST`, `QA_ERLAUBT`, `CENTRIC_ADMIN`, `CENTRIC_PFEFFER`).
   - Sicherstellen, dass `CENTRIC_QA_MODUS=1` nur im isolierten QA-Container gesetzt ist (in `compose.yml` fest eingetragen; **niemals** in der Produktion).
2. **Synthetischen QA-Bestand erzeugen** (`seed-qa.mjs`):
   - `set -a && source /opt/apps/centric-qa/.env && set +a`
   - `node werkzeug/qa-abnahme/seed-qa.mjs --ziel /opt/apps/centric-qa/data --zugaenge /opt/apps/centric-qa/qa-zugaenge.json --stichtag 2026-12-20`
   - Beide QA-Mandanten nutzen opt-in `preisversion: "2026-12-19"` (`79 €` Basis / `379 €` Enterprise, `100`/`500` MA-Grenzen); `server/lib/preise.mjs` bleibt unverändert auf `AKTUELLE_PREISVERSION=2026-12-11`.
3. **Container starten & Gesundheit prüfen**:
   - `./qa-starten.sh` (prüft `.env`-Rechte `600`, vollständigen `sha256`-Digest, QA-Marke `.centric-qa-umgebung` und verweigert Produktions-URLs).
   - `curl -fsS http://127.0.0.1:3099/gesund` liefert `200 {"status":"ok"}`.
   - `caddy validate --config /etc/caddy/Caddyfile` (inkl. `X-Robots-Tag: noindex, nofollow, noarchive` und `QA_ERLAUBT`-Allowlist).
4. **Vorab-Funktionsprobe (Rollen A / B / C)**:
   - **Rolle A (`CENTRIC QA – Basisbetrieb`):** `79 €`, `1` Standort, `99` aktive MA, `2` Planer + `1` BL; `99→101 MA` Tarifwechsel-Vorschau zeigt Hochstufung auf `pro` (`ma_grenze`).
   - **Rolle B (`CENTRIC QA – Enterprisebetrieb`):** `379 €`, `4` Standorte, `499` aktive MA, `6` Planer + `1` BL, `12/12` Branchenmodule aktiv; Ladezeit `< 6 s`; `499→501 MA` zeigt Großkunden-Hinweis (`istGrosskunde: true`).
   - **Rolle C (`CENTRIC QA – Testbetreiber`):** TOTP-Einrichtung in `NODE_ENV=production` abschließen; strikt isoliert auf den Raum `qa-abnahme` (exakt diese `2` synthetischen Betriebe; kein Fremdraum im Datenverzeichnis).
     - Hinweis: Im QA-Modus (`CENTRIC_QA_MODUS=1`) bindet `server/lib/qa-raum.mjs` raumgebundene Betreibersitzungen (`s.bestand`) fail-closed in `qa-testausgang.mjs`, `einrichtungszugriff.mjs`, `tarifwechsel.mjs`, `rabatte.mjs`, `zahlungsstatus.mjs` und `grosskunden.mjs` hart auf ihren eigenen Datenraum (`403`); ohne `CENTRIC_QA_MODUS=1` bleibt das reguläre Betreiberverhalten unverändert.
   - **16-Schritte-Einrichtungszugriff & QA-Testausgang:** Alle Schritte inkl. Widerruf & Idempotenz (`409 BEREITS_UEBERNOMMEN`), 0 echte SMTP-/Push-/PSP-Aufrufe, 0 Geheimnis-Leaks.
   - **Gegenprobe ohne `CENTRIC_QA_MODUS`:** Alle `/api/qa/testausgang*`-Endpunkte liefern strikt `404`.
5. **Abschaltung nach Abnahmeende**:
   - `./qa-abschalten.sh --loeschen`, Caddy-Route entfernen & neu laden, `qa-zugaenge.json` sicher löschen.
