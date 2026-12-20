# Runbook: Isolierte QA-Abnahmeumgebung (20.12.2026)

Zweck: Vorbereitung, kontrollierter Start, Betrieb und sichere Abschaltung der isolierten QA-Umgebung für die externe ChatGPT/Codex-Abnahme am **20.12.2026 ab 07:00 CET** (Abschaltung nach **15:00 CET**).

> **Wichtig:** Dieses Dokument beschreibt ausschließlich die **Vorbereitung**. Es wurde **kein** Deployment auf `srv-prod-01` ausgeführt, **kein** Produktionscontainer berührt und **keine** produktiven Daten oder Schlüssel verwendet.

> **Update 7 Betriebe / 10 Rollen / Preisversion `2026-12-19`:**
> - **7 zurücksetzbare Betriebe:** `qa-leer-2026` (0 MA), `qa-sicherheit-99` (99 MA, Basis `79 €`, § 34a), `qa-pflege-199` (199 MA, Business `199 €`, 2 Standorte `100+99`, Fachkraftquote ≥ 50 %), `qa-klinik-499` (499 MA, Enterprise `379 €`, 4 Standorte, 12/12 Module), `qa-industrie-1000` (1.000 MA, 5 Werke, Großkunde), `qa-referenz-75` (5×14 + 5 Reserven = 75 MA, 41 h/Woche, gültige §-34a-Nachweise), `qa-referenz-75-negativ` (75 MA, fehlende/abgelaufene Nachweise, fail-closed).
> - **10 getrennte temporäre Testidentitäten (`chmod 0600`):** (1) Betreiber (`qa-abnahme`), (2) Betriebsleitung, (3) Planer, (4) SUB-Planer, (5–8) Mitarbeiter 1–4, (9) Betriebsrat, (10) Benutzer eines zweiten isolierten Unternehmens (`qa-sicherheit-99`).
> - **Kontrollierter Reset:** `./qa-reset.sh --bestaetigt` (fail-closed gegen Produktions-/Stagingpfade; blockiert bei aktiver Sperrdatei `.qa-abnahme-laeuft`).
> - **Termius-Anleitung (`qa.centric-dienstplanung.de`):** SSH via Termius → `/opt/apps/centric-qa/.env` (`0600`, identischer Prod-`IMAGE_DIGEST`) → `Caddyfile.vorlage` mit BasicAuth/IP-Allowlist (`QA_ERLAUBT`) → `caddy validate` → erst außerhalb des Sicherungsfensters `01:30–04:00 CET` und nach Betreiberfreigabe starten.

## 1. Zeitplan (CET, 20.12.2026)

| Uhrzeit | Schritt | Verantwortlich / Prüfung |
| --- | --- | --- |
| `06:00` | Server-Vorbereitung auf `srv-prod-01`: `/opt/apps/centric-qa/` anlegen, `.env` (`chmod 600`) befüllen, Release-Bild per Digest prüfen (`docker image inspect`), `seed-qa.mjs` gegen `/opt/apps/centric-qa/data` ausführen | SHA-256 Digest, `qa-zugaenge.json` (`0600`), 0 Berührung von `/opt/apps/centric-dienstplanung` |
| `06:45` | `qa-starten.sh` ausführen, Caddy-Route validieren (`caddy validate`), Smoke-Check (`127.0.0.1:3099/gesund`, `X-Robots-Tag: noindex, nofollow`), Login-Probe Rollen A / B / C + TOTP-Setup | Alle 3 Testrollen erreichbar, 0 SMTP-/Push-/Zahlungsanbieter aktiv |
| `07:00` | Übergabe der Laufzeit-Zugangsdaten (`qa-zugaenge.json` über sicheren Kanal) und der `CENTRIC-QA-TESTDATEN-2026-12-20.zip` für die Abnahme | Abnahme-Start Basis (99 MA), Enterprise (499 MA, 12 Module), Testbetreiber |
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

- **Testzugang A — `CENTRIC QA – Basisbetrieb`:** Tarif `basis` (Zielpreis `79 €` netto/Monat, Preisversion `2026-12-19` vorbereitet), `1` Standort, **exakt `99` aktive Mitarbeiter**, `2` enthaltene Planer + `1` zusätzlicher kostenloser Betriebsleiter (`leitung`), Voll-/Teilzeit, Urlaub, Zeitkonten, Qualifikationen, 3 Schichtmodelle, veröffentlichte (`2026-11`, `2026-12`) & unveröffentlichte Pläne (`2027-01`), offene Anträge, diverse Abwesenheiten.
- **Testzugang B — `CENTRIC QA – Enterprisebetrieb`:** Tarif `enterprise` (Zielpreis `379 €` netto/Monat), **`4` Standorte**, **exakt `499` aktive Mitarbeiter**, `6` enthaltene Planer + `1` zusätzlicher kostenloser Betriebsleiter (`leitung`), Monats- & Jahresplanung (`2026-11`..`2027-03`), Monatsabschlüsse (`2026-10`, `2026-11`), Zeitkonten, Rechnungen & Vertragsdaten sowie **alle `12` Branchenmodule** aktiv mit synthetischen Beispieldaten (`posten`, `wachbuch`, `objektbericht`, `bereichsplan`, `pflegequal`, `bereitschaftsdienst`, `geteilterdienst`, `funktionsdienst`, `rotation`, `anlagen`, `maschinenqual`, `kontimodelle`).
- **Testzugang C — `CENTRIC QA – Testbetreiber`:** Rolle `betreiber`, ausschließlich im isolierten QA-Raum (`qa-abnahme`) = exakt diese `2` synthetischen Betriebe sichtbar; 0 Produktionsrechte, 0 Infrastruktur-/Deployment-/Sicherungsrechte.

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
| Preisversion | `server/lib/preise.mjs` unverändert (`AKTUELLE_PREISVERSION=2026-12-11`) | `seed-qa.mjs` setzt auf beiden synthetischen QA-Mandanten opt-in `preisversion: "2026-12-19"` (`79 €` / `379 €`, 100/500 MA-Grenzen) |
| Import-Schalter | Standardmäßig aus, nur per Betreiber-Env | `CENTRIC_IMPORT_AKTIV=true` und `CENTRIC_IMPORT_PLANMUSTER=true` für Abnahmetests |
| 2FA (TOTP) | Pflicht in `NODE_ENV=production` unverändert | Einrichtung im Vorbereitungsfenster `06:00–06:45 CET`, keinerlei Abschaltung im Code |
| Demo / Selbststart | AUS (wie Produktion) | AUS (synthetischer Bestand kommt deterministisch aus `seed-qa.mjs`) |
| Testzeit | Echte Serveruhr | Optional dokumentierbar via `CENTRIC_QA_TESTZEIT` (Standard: aus) |

## 5. Rückbau und Nachweis

```bash
cd /opt/apps/centric-qa
./qa-abschalten.sh --loeschen
docker ps --format '{{.Names}}\t{{.Status}}' | grep -E 'centric-'
```

Nach dem Rückbau muss ausschließlich der Produktionscontainer weiterlaufen; `centric-qa-web` und `qa-zugaenge.json` dürfen nicht mehr existieren.
