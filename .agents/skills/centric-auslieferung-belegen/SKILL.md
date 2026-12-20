---
name: centric-auslieferung-belegen
description: >-
  Use when verifying, comparing, or reporting CENTRIC production or staging
  deployment state across target commit, live Docker image/digest, website
  DIST-SHA256, release switches, and visual UI evidence.
---

# CENTRIC — Auslieferung belegen

## Grundsatz: Messen, niemals raten
- Produktionsstand nie aus alten Berichten oder PR-Texten übernehmen.
- Jede nicht unmittelbar belegte Spalte wird ausdrücklich als **`OFFEN`** ausgewiesen.
- Aktive Preisversion für neue Deployments prüfen: **`2026-12-19`** (Vorrang vor `2026-12-11`); Sperrschalter (`buchungAktiv: false`, `SELBSTBUCHUNG_FREIGEGEBEN: false`) unverändert.
- Kein Deployment im Sicherungsfenster (`01:30–04:00 CET` bzw. `01:30–03:00 UTC`). Keine Geheimwerte (`.env`-Secrets, `CENTRIC_PFEFFER`, Tokens) ausgeben.

## Vergleichs- & Prüfwerkzeug
```bash
node werkzeug/pruefung/auslieferung-belegen.mjs \
  --produktiv-json <pfad/PRODUKTION.json> \
  --ziel-sha <40-zeichen-sha> \
  --website-soll-sha256 <hex>
```
- Optionale Direktwerte aus frischer Messung: `--live-image`, `--live-digest`, `--live-rev`, `--website-dist-sha256`, `--schalter-json`, `--ui-beleg`, `--json`.
- Strenger Gate-Modus (Exit `1` bei `OFFEN` oder `ABWEICHUNG`): `--streng`.

## Referenzen im Repository
- App-Auslieferung: `werkzeug/ausliefern/erzeugen.sh`, `deploy/haertung-soll.json` (genau `data`/`zustand` Mounts, `read-only`, `1000:1000`).
- Website-Auslieferung: `docs/betrieb/WEBSITE-DEPLOY-17-RUNBOOK.md`, `deploy/website/website-ausliefern.sh`, `website/DIST-SHA256`, `deploy/website/DIST-SHA256.txt`.
- Schalterliste: `docs/acc45/RELEASE-SCHALTER.json`, `server/lib/schalter.mjs` (Schalter wirken nur bei genau `true`, Ausnahmen in `NICHT_BOOLESCHE_SCHALTER`).

## Pflichtangaben für jeden Beleg
1. Ziel-Commit vs. laufende App-Revision (`org.opencontainers.image.revision`) + Image + Digest.
2. Website-Release + Live-`DIST-SHA256` vs. Soll-`DIST-SHA256`.
3. Aktive/deaktivierte Release-Schalter (nur Namen & Nicht-Geheimwerte).
4. UI-Nachweis (HTTP-Status + geprüfte Screenshots Light/Midnight, Desktop/Tablet/Mobil) — fehlt er: `OFFEN`.
5. Lokal fertig / integriert / produktiv ausgeliefert / tatsächlich nutzbar stets getrennt ausweisen.
