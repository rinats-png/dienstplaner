---
name: centric-kundenstart-pruefen
description: >-
  Use when running a read-only go-live or customer launch readiness check before
  opening registration, self-booking, or paid onboarding in CENTRIC.
---

# CENTRIC — Kundenstart prüfen (Go-Live-Tor)

## Verbindliche Sperren (ohne Betreiberfreigabe nicht öffnen)
- `FREIGEGEBENER_STAND: null`, `SELBSTBUCHUNG_FREIGEGEBEN: false`, `buchungAktiv: false`, `LOESCHWIRKUNG_FREIGEGEBEN: false`.
- Öffentliche Zugangs-Schalter (Vorgabe AUS, Details `docs/acc45/RELEASE-SCHALTER.json`, `server/lib/schalter.mjs`): `CENTRIC_PUBLIC_REGISTRATION`, `CENTRIC_SELBSTSTART`, `CENTRIC_DEMO_REGISTRIERUNG`.
- Verbindlicher Tarifstand für Kundenstart: **`2026-12-19`** (Vorrang vor `2026-12-11`; Altversionen `2026-11-24`/`12-03`/`12-11` unverändert).

## Lese-Prüfungen (in dieser Reihenfolge)
1. **Registrierungs- & Tarifbereitschaft:**
   ```bash
   node werkzeug/registrierung-bereit.mjs
   node werkzeug/website-preise.mjs --pruefen
   node werkzeug/pruefung/tarife-18-faelle-abgleich.mjs
   ```
2. **Auslieferungsbeleg (keine ungeprüften Annahmen):**
   ```bash
   node werkzeug/pruefung/auslieferung-belegen.mjs --produktiv-json <pfad/PRODUKTION.json> --streng
   ```
3. **Gezielte Gate-Tests (Vitest):**
   - `npm run pruefung:rechtstexte` (Entwurfs-Hinweis erhalten, keine erfundenen Freigaben)
   - `npm run pruefung:registrierung-schalter`
   - `npm run pruefung:selbststart-schalter`
   - `npm run pruefung:doku` (inkl. `pruefungen/oeffentliche-angaben.test.js`)

## Inhaltliche Endkontrolle
- Rechtstexte (`src/rechtstexte.jsx`, `rechtliches/`, `website/agb.html`, `impressum.html`, `faq.html`, `barrierefreiheit.html`): `Status: ENTWURF` solange `FREIGEGEBENER_STAND: null`; keine internen Prüflisten/Betreiber-IDs in kundenorientierten Texten; Preise synchron zu `2026-12-19`.
- Datenschutz & Betrieb: `0` echte Personendaten in Demobetrieben, Rückfall-Image & Restore-Probe dokumentiert, `0` `see-*.webp` auf der Website.
- Ergebnis streng dreistufig melden: **bereit**, **blockiert (konkrete Ursache)** oder **OFFEN (unbelegt)** — niemals still freigeben.
