# Runbook: Isolierte QA-Abnahmeumgebung (20.12.2026)

Zweck: Vorbereitung, kontrollierter Start, Betrieb und sichere Abschaltung der isolierten QA-Umgebung für die externe ChatGPT/Codex-Abnahme am **20.12.2026 ab 07:00 CET** (Abschaltung nach **15:00 CET**).

> **Wichtig:** Dieses Dokument beschreibt ausschließlich die **Vorbereitung**. Es wurde **kein** Deployment auf `srv-prod-01` ausgeführt, **kein** Produktionscontainer berührt und **keine** produktiven Daten oder Schlüssel verwendet.

> **Update 7 Betriebe / 10 Rollen / Preisversion `2026-12-19`:**
> - **7 zurücksetzbare Betriebe:** `qa-leer-2026` (0 MA), `qa-sicherheit-99` (99 MA, Basis `79 €`, § 34a), `qa-pflege-199` (199 MA, Business `199 €`, 2 Standorte `100+99`, Fachkraftquote ≥ 50 %), `qa-klinik-499` (499 MA, Enterprise `379 €`, 4 Standorte, 12/12 Module), `qa-industrie-1000` (1.000 MA, 5 Werke, Großkunde), `qa-referenz-75` (5×14 + 5 Reserven = 75 MA, 41 h/Woche, gültige §-34a-Nachweise), `qa-referenz-75-negativ` (75 MA, fehlende/abgelaufene Nachweise, fail-closed).
> - **10 getrennte temporäre Testidentitäten (`chmod 0600`):** (1) Betreiber (`qa-abnahme`), (2) Betriebsleitung, (3) Planer, (4) SUB-Planer, (5–8) Mitarbeiter 1–4, (9) Betriebsrat, (10) Benutzer eines zweiten isolierten Unternehmens (`qa-sicherheit-99`).
> - **Kontrollierter Reset:** `./qa-reset.sh --bestaetigt` (fail-closed gegen Produktions-/Stagingpfade; blockiert bei aktiver Sperrdatei `.qa-abnahme-laeuft`).
> - **Termius-Anleitung (`qa.centric-dienstplanung.de`):** SSH via Termius → `/opt/apps/centric-qa/.env` (`0600`, identischer Prod-`IMAGE_DIGEST`) → `Caddyfile.vorlage` mit BasicAuth/IP-Allowlist (`QA_ERLAUBT`) → `caddy validate` → Start nach Betreiberfreigabe; 24/7/365 zulässig (Betreiberbeschluss 01.01.2027 § 3), Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen (`flock`/laufende `restic`-/`acronis`-/`OP-05`-Vorgänge), keine pauschale Uhrzeitsperre.

## 1. Zeitplan (CET, 20.12.2026)

| Uhrzeit | Schritt | Verantwortlich / Prüfung |
| --- | --- | --- |
| `06:00` | Server-Vorbereitung auf `srv-prod-01`: `/opt/apps/centric-qa/` anlegen, `.env` (`chmod 600`) befüllen, Release-Bild per Digest prüfen (`docker image inspect`), `seed-qa.mjs` gegen `/opt/apps/centric-qa/data` ausführen | SHA-256 Digest, `qa-zugaenge.json` (`0600`), 0 Berührung von `/opt/apps/centric-dienstplanung` |
| `06:45` | `qa-starten.sh` ausführen, Caddy-Route validieren (`caddy validate`), Smoke-Check (`127.0.0.1:3099/gesund`, `X-Robots-Tag: noindex, nofollow`), Login-Probe aller 10 Rollen + TOTP-Setup | Alle 10 Testrollen erreichbar, 0 SMTP-/Push-/Zahlungsanbieter aktiv |
| `07:00` | Übergabe der Laufzeit-Zugangsdaten (`qa-zugaenge.json` über sicheren Kanal) und der `CENTRIC-QA-TESTDATEN-2026-12-20.zip` für die Abnahme | Abnahme-Start 7 Betriebe / 10 Rollen (`qa-leer-2026` bis `qa-referenz-75-negativ`) |
| `15:00` | Kontrollierte Abschaltung via `qa-abschalten.sh` (optional `--loeschen`), Caddy-Eintrag entfernen & neu laden, `qa-zugaenge.json` sicher löschen | `docker ps` zeigt keinen `centric-qa-web`, Produktion unverändert aktiv |

## 2. DNS- und Betriebs-Hinweise für `srv-prod-01`

- **`qa.centric-dienstplanung.de`:** Der DNS-A-Record auf `31.70.142.71` **fehlt derzeit noch**. Vor dem Start über Caddy anlegen und propagieren prüfen (`dig +short qa.centric-dienstplanung.de`).
- **Ausweichweg:** `staging.centric-dienstplanung.de` löst bereits auf `31.70.142.71` auf, darf aber **NICHT ohne ausdrückliche Betreiberfreigabe überschrieben** werden.
- **Schutz:** Caddy setzt `X-Robots-Tag: noindex, nofollow, noarchive`, `Cache-Control: no-store` und beschränkt Zugriffe über `{$QA_ERLAUBT}` (CIDR-Allowlist).

## 3. Daten und Testrollen (100 % synthetisch)

Erzeugung (mit QA-eigenem `CENTRIC_PFEFFER` aus `/opt/apps/centric-qa/.env`, damit Codes direkt HMAC-geschlüsselt sind):

```bash
set -a && source /opt/apps/centric-qa/.env && set +a
node werkzeug/qa-abnahme/seed-qa.mjs \
  --ziel /opt/apps/centric-qa/data \
  --zugaenge /opt/apps/centric-qa/qa-zugaenge.json \
  --stichtag 2026-12-20
```

- **7 synthetische Testbetriebe** (`preisversion: "2026-12-19"`):
  1. `qa-leer-2026` — `0` MA, Tarif `basis` (`79 €`).
  2. `qa-sicherheit-99` — `99` aktive MA, `1` Standort, Tarif `basis` (`79 €`), `2` Planer + `1` Betriebsleiter, §-34a gültig.
  3. `qa-pflege-199` — `199` aktive MA (`100+99`), `2` Standorte, Tarif `pro` / Business (`199 €`), Fachkraftquote ≥ 50 %.
  4. `qa-klinik-499` — `499` aktive MA, `4` Standorte, Tarif `enterprise` (`379 €`), `6` Planer + `1` Betriebsleiter, Monatsabschlüsse (`2026-10`, `2026-11`) & **alle `12` Branchenmodule** aktiv.
  5. `qa-industrie-1000` — `1.000` aktive MA, `5` Werke, Großkunde.
  6. `qa-referenz-75` — `75` aktive MA (`5×14+5` Reserve), `41 h/Woche`, gültige §-34a-Nachweise.
  7. `qa-referenz-75-negativ` — `75` aktive MA, fehlende/abgelaufene Nachweise (fail-closed).
- **10 getrennte temporäre Testidentitäten (`qa-zugaenge.json`, `chmod 0600`):** `1.betreiber` (nur Raum `qa-abnahme`, exakt diese `7` Betriebe sichtbar, 0 Produktionsrechte), `2.betriebsleitung`, `3.planer`, `4.subplaner`, `5.mitarbeiter_1`..`8.mitarbeiter_4`, `9.betriebsrat` (alle in `qa-klinik-499`) sowie `10.fremdunternehmen` (Leitung in `qa-sicherheit-99` für Mandantentrennung).

Import-Testdaten (`werkzeug/qa-abnahme/testdaten/` / `CENTRIC-QA-TESTDATEN-2026-12-20.zip`):
- `personal-basis-100-101.csv` / `.json` (100. & 101. MA)
- `personal-enterprise-500-501.csv` / `.json` (500. & 501. MA)
- `personal-einrichtung-mit-konflikten.csv` / `.json` (Dubletten, fehlende Pflichtfelder, Datumsfehler, gemischte Rollen)
- `schichtplan-beispiel.csv` / `.json` (Früh/Spät/Nacht/Bereitschaft + Konfliktfälle)

## 4. Trennung: Produktionsparität vs. bewusste Testfreischaltungen

| Bereich | Produktionsparität (identisch) | QA-Abweichung (nur in `centric-qa-web`) |
| --- | --- | --- |
| Docker-Image & Laufzeit | Identisches Release-Image per `sha256`-Digest, `NODE_ENV=production`, `read_only: true`, `cap_drop: ALL`, `no-new-privileges`, `user: 1000:1000` | Eigenes Compose-Projekt `centric-qa`, eigenes Netz `172.31.0.0/24`, eigenes Datenverzeichnis `/opt/apps/centric-qa/data`, Ressourcenlimit `1g / 1.5 CPU` |
| Geheimnisse & Pfeffer | Kein Code-Bypass, HMAC-SHA256-Hashing aktiv | Eigener synthetischer QA-`CENTRIC_PFEFFER` & QA-`CENTRIC_ADMIN` (nie Produktionswerte) |
| Externe Kanäle | Keine Produktivkonten | Isolierter Testausgang: `CENTRIC_QA_MODUS=1`, `SMTP_HOST`, `VAPID_*`, `STRIPE_*` leer, `CENTRIC_TESTRAUM_MAIL=nein` (ohne `CENTRIC_QA_MODUS=1` liefern alle `/api/qa/testausgang`-Endpunkte 404) |
| Preisversion | `server/lib/preise.mjs` (`AKTUELLE_PREISVERSION=2026-12-19`) | `seed-qa.mjs` setzt auf allen 7 synthetischen QA-Mandanten `preisversion: "2026-12-19"` (`79 €` / `199 €` / `379 €`, 100/200/500 MA-Grenzen) |
| Import-Schalter | Standardmäßig aus, nur per Betreiber-Env | `CENTRIC_IMPORT_AKTIV=true` und `CENTRIC_IMPORT_PLANMUSTER=true` für Abnahmetests |
| 2FA (TOTP) | Pflicht in `NODE_ENV=production` unverändert | Einrichtung im Vorbereitungsfenster `06:00–06:45 CET`, keinerlei Abschaltung im Code |
| Demo / Selbststart | AUS (wie Produktion) | AUS (synthetischer Bestand kommt deterministisch aus `seed-qa.mjs`) |

## 5. Rückbau und Nachweis

```bash
cd /opt/apps/centric-qa
./qa-abschalten.sh --loeschen
docker ps --format '{{.Names}}\t{{.Status}}' | grep -E 'centric-'
```

Nach dem Rückbau muss ausschließlich der Produktionscontainer weiterlaufen; `centric-qa-web` und `qa-zugaenge.json` dürfen nicht mehr existieren.
