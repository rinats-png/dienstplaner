# Start-Checkliste: Isolierte QA-Abnahmeumgebung (`deploy/qa-abnahme/`)

Ausführliches Betriebs-Runbook: [RUNBOOK.md](RUNBOOK.md).

> **Wichtige Sperren vor dem Start:**
> - **DNS fehlt noch:** Der DNS-A-Record für `qa.centric-dienstplanung.de` → `31.70.142.71` ist aktuell **noch nicht** angelegt. Vor Aktivierung in Caddy anlegen und mit `dig +short qa.centric-dienstplanung.de` prüfen.
> - **`staging.centric-dienstplanung.de` NICHT überschreiben ohne ausdrückliche Betreiberfreigabe.**
> - **Keine Produktionsberührung:** Weder `/opt/apps/centric-dienstplanung` noch Produktions-Secrets, SMTP, Push oder PSP verwenden.
> - **Deployments & Sicherungs-Koordination:** 24/7/365 zulässig (Betreiberbeschluss 01.01.2027 § 3); Koordination ausschließlich mit tatsächlich laufenden Sicherungs-, Wiederherstellungs-, DB- oder Lock-Prozessen (`flock`/laufende `restic`-/`acronis`-/`OP-05`-Vorgänge), keine pauschale Uhrzeitsperre.

## 7 zurücksetzbare Testbetriebe (Preisversion `2026-12-19`)

| # | Mandanten-ID | Tarif / Preis (netto) | Umfang |
|---:|---|---|---|
| 1 | `qa-leer-2026` | `basis` (`79 €`) | 0 MA, vollständig leer (Setup/Import) |
| 2 | `qa-sicherheit-99` | `basis` (`79 €`) | 99 aktive MA, Paket `sicherheit`, § 34a GewO |
| 3 | `qa-pflege-199` | `pro` / Business (`199 €`) | 199 aktive MA, 2 Standorte (`100 + 99`), Paket `pflege`, Fachkraftquote ≥ 50 % |
| 4 | `qa-klinik-499` | `enterprise` (`379 €`) | 499 aktive MA, 4 Standorte, Paket `klinik` inkl. `pflege` + 12/12 Branchenmodule |
| 5 | `qa-industrie-1000` | Großkunde (`>= 501 MA`) | 1.000 aktive MA, 5 Werke, Paket `industrie`, 3-Schicht/Vollkonti |
| 6 | `qa-referenz-75` | `basis` (`79 €`) | 5 Dienstgruppen × 14 MA = 70 + 5 Reserven = 75 aktive MA, 41 h/Woche, gültige §-34a-Nachweise (P0-A/B/C) |
| 7 | `qa-referenz-75-negativ` | `basis` (`79 €`) | 5 Dienstgruppen × 14 MA = 70 + 5 Reserven = 75 aktive MA, fehlende/abgelaufene Nachweise (fail-closed) |

## 10 getrennte temporäre Testidentitäten (`chmod 0600`, Laufzeit-`crypto.randomBytes`)

1. Betreiber (strikt auf Raum `qa-abnahme` gebunden) · 2. Betriebsleitung (`qa-klinik-499`) · 3. Planer · 4. SUB-Planer · 5.–8. Mitarbeiter 1–4 · 9. Betriebsrat · 10. Benutzer zweites isoliertes Unternehmen (`qa-sicherheit-99`, Mandantentrennung).

## Start-, Reset- und Abschaltbefehle

1. **`.env` vorbereiten** (`/opt/apps/centric-qa/.env`, `chmod 600`, identischer Prod-`IMAGE_DIGEST` als `sha256`).
2. **Synthetischen QA-Bestand erzeugen:**
   `node werkzeug/qa-abnahme/seed-qa.mjs --ziel /opt/apps/centric-qa/data --zugaenge /opt/apps/centric-qa/qa-zugaenge.json --stichtag 2026-12-20`
3. **Start & Gesundheit:** `./qa-starten.sh` (prüft `600`, `sha256`-Digest, `.centric-qa-umgebung`, verweigert Produktions-URLs).
4. **Kontrollierter Reset:** `./qa-reset.sh --bestaetigt` (fail-closed gegen Produktions-/Stagingpfade; blockiert bei aktiver Sperrdatei `.qa-abnahme-laeuft`).
5. **Abschaltung:** `./qa-abschalten.sh --loeschen`, Caddy-Route entfernen, `qa-zugaenge.json` sicher löschen.
