---
name: centric-kundenweg-nach-rolle
description: >-
  Use when verifying end-to-end CENTRIC user journeys by role (betreiber,
  leitung, planer, subplaner, mitarbeiter, betriebsrat, tenant isolation)
  with real server sessions, auth checks, persistence, and Playwright specs.
---

# CENTRIC — Kundenweg nach Rolle prüfen

## Rollen & Schutzgrenzen
- Rollenquelle: `RECHTEMATRIX.md`, `server/lib/rechte.mjs`, `server/lib/sicht.mjs`, Navigation `src/app/navigation.js`.
- Rollen: `betreiber` (nur mit TOTP), `leitung`/`kunde`, `planer`, `subplaner` (Standardrecht `plan.edit.unit`), `mitarbeiter`, `betriebsrat`.
- Mandantentrennung strikt prüfen: fremder Mandant muss `403`/`404` liefern, fehlende Sitzung `401`.
- Preisdarstellung und Buchungsvorschau auf **`2026-12-19`** prüfen (Vorrang vor `2026-12-11`; `buchungAktiv: false`, `SELBSTBUCHUNG_FREIGEGEBEN: false`).

## Nachweisregel (keine rein gemockten Beweise)
- Für neue oder wesentlich geänderte Abläufe mind. einen echten Benutzerlauf nachweisen:
  - gültige Sitzung / Bearer-Auth → `200`, echte Serverdaten, Aktion, Reload-Persistenz;
  - unberechtigte Rolle bzw. fehlende Anmeldung → `401` oder `403`.
- Ausschließlich synthetische Daten auf Loopback verwenden; niemals reale Kundendaten oder Produktionsendpunkte mutieren.

## Vorhandene Werkzeuge & Tests
1. **Isolierter Einrichtungs- & Kundenweg-Lauf (Wegwerfserver + lokale Mail-Attrappe):**
   ```bash
   werkzeug/isoliert.sh --zeit 300 -- node werkzeug/kundenweg-lauf.mjs
   ```
2. **Gezielte Rollen-, Rechte- und Kundenweg-Suiten (Vitest):**
   - `npm run pruefung:rechtematrix`
   - `npm run pruefung:mandanten`
   - `npm run pruefung:w73-kundenweg`
3. **Echte Chromium-E2E-Abläufe (isoliert):**
   - `e2e/w32-kundenablauf-gesamt.spec.mjs` (12-Schritte-Kundenweg)
   - `e2e/w33-sicherheit-klinik-z5-ablauf.spec.mjs`
   - `e2e/w34-pakete-kanten-pflege-industrie.spec.mjs`
   - `e2e/w39-enterprise-inklusiv-ui.spec.mjs` (2 Inklusivpakete Desktop+Mobil)

## Abschlusskontrolle
- Pro geprüfter Rolle dokumentieren: Pfad/Ansicht, HTTP-Status berechtigt vs. unberechtigt, Reload-Ergebnis, offene Blocker.
- Bei `fetch()`-Aufrufen in `src/`: Authentifizierungskopf und Fehlerpfad explizit gegenprüfen.
