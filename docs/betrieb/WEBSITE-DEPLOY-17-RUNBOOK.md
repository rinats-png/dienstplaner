# Website Deploy #17 — Einseitiges Auslieferungs-Runbook

> **Status:** Technisch bereit für den Bau. Keine Rechtsfreigabe erteilt; kostenpflichtige Online-Buchung bleibt deaktiviert (`buchungAktiv: false`, `SELBSTBUCHUNG_FREIGEGEBEN=false`).

## 1. Baumodi: Standard vs. `--tarifvorschau`

| Modus | Befehl | Wann nutzen |
|---|---|---|
| **Standard** | `CENTRIC_OUT=/tmp/centric-dist python3 -B -I website/build.py` | Sofort-Deploy mit aktiver Preisquelle `website/preise.json` (Version `2026-12-11` aus `server/lib/preise.mjs`). `website/DIST-SHA256` prüft diesen Stand. |
| **Tarifvorschau** | `CENTRIC_OUT=/tmp/centric-dist python3 -B -I website/build.py --tarifvorschau` *(äquivalent: `CENTRIC_TARIFVORSCHAU=1`)* | Zeigt zusätzlich den Abschnitt `#tarifstruktur-vorschau` auf `preise.html` (Basis `79 €`, Enterprise `379 €` mit 2 Inklusivpaketen, Business/Pro bis Drive-Dokument offen, Online-Buchung deaktiviert). |

## 2. Tarifwerte aus `CENTRIC-Betreiberauftrag-2026-12-19.md` übernehmen

1. **Aktuellen Stand prüfen (Dry-Run, schreibt nichts ins Repo):**
   ```bash
   node werkzeug/website-tarif-aktualisieren.mjs --pruefen
   ```
   Prüft Standard- und Vorschau-Bau (`26` Dateien), `DIST-SHA256`, `buchungAktiv=false`, `0` `see-*.webp`, `0` Secrets/lokale Pfade und listet die noch offenen Drive-Felder (`pro.*`, `zusatzPlanerNetto`, `standortStaffel`, `jahresvorauszahlungProzent`).
2. **Vollständige Übergabe-JSON trocken prüfen (fail-closed bei fehlenden/Platzhalter-Werten):**
   ```bash
   node werkzeug/website-tarif-aktualisieren.mjs --eingabe /pfad/zur/tarife-bestaetigt.json --dry-run
   ```
3. **Übernehmen (nur nach Bestätigung aller offenen Felder):**
   ```bash
   node werkzeug/website-tarif-aktualisieren.mjs --eingabe /pfad/zur/tarife-bestaetigt.json --anwenden
   ```
   *Hinweis:* `website/preise.json` wird dabei bewusst nicht umgangen. Parallel `server/lib/preise.mjs` (`PREISVERSION_1219` / `TODO_BETREIBERAUFTRAG_2026_12_19`) aktualisieren und anschließend `node werkzeug/website-preise.mjs` ausführen.

## 3. Pflichtprüfungen vor dem Archivbau

```bash
npx vitest run --maxWorkers=1 \
  pruefungen/website-seo-a11y.test.js \
  pruefungen/website-seo.test.js \
  pruefungen/website-quelle.test.js \
  pruefungen/website-crystal.test.js \
  pruefungen/website-tarif-aktualisieren.test.js \
  pruefungen/website-kopfzeilen.test.js \
  pruefungen/website-archiv.test.js \
  pruefungen/oeffentliche-angaben.test.js
```

## 4. Deterministisches Archiv & Auslieferung (VPS)

1. Aus einem sauberen Commit bauen (prüft automatisch gegen `website/DIST-SHA256`):
   ```bash
   bash website/archiv-bauen.sh /tmp/centric-archiv
   ```
   Neue `ARCHIV_SHA256` in `deploy/website/DIST-SHA256.txt` eintragen und committen (kein ungeprüfter Branch).
2. Auf dem VPS mit **`deploy/website/website-ausliefern.sh`** *(Hinweis: Dateiname im Repo ist `website-ausliefern.sh`, nicht `centric-website-ausliefern.sh`)* ausliefern:
   ```bash
   sudo -E bash deploy/website/website-ausliefern.sh <entpackter-dist-ordner>
   ```
   *Alternativ über die Remotekonsole:* `bash deploy/website/website-konsole.sh` (prüft `DIST-SHA256.txt` vorab).
   **Eingebaute Nachkontrolle & Rollback:** `website-ausliefern.sh` sichert die Caddy-Konfiguration, validiert mit `caddy validate`, führt `caddy reload` ohne Container-Neustart aus und prüft gegen `127.0.0.1` Hauptdomain (`HTTP 200`), App (`HTTP 200`) und unbekannte Seite (`HTTP 404`); bei jedem Fehler erfolgt automatischer Rollback (`website-zurueck.sh` steht zusätzlich für manuelles Zurückrollen bereit).

## 5. Stichprobe nach Live-Schaltung

- `https://centric-dienstplanung.de/` (`200`), `/preise.html` (`200`), `/kontakt.html` (`200`), `/impressum.html` (`200`), `/robots.txt` (`200`), `/sitemap.xml` (`200`), `/nicht-vorhanden` (`404` mit eigener `404.html`).
- Kopfzeilen (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Content-Security-Policy`, kein `Server`-Header).
- Im Browser-Netzwerktab: `assets/fonts/Geist.woff2` lokal geladen, `0` fremde CDN-Aufrufe, `0` `see-*.webp`.
