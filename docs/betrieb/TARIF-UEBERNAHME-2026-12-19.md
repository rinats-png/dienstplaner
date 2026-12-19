# CENTRIC — Tarif-Übernahme `2026-12-19` (Übergabe-Leitfaden)

> **Status:** Bereit zur Ein-Schritt-Übernahme sobald `CENTRIC-Betreiberauftrag-2026-12-19.md` vorliegt.
> **Grundsatz:** Die aktive Preisversion `2026-12-11` (sowie `2026-12-03` und `2026-11-24`) wird **niemals** verändert. Keine erfundenen Preise, Grenzen oder Rabattsätze. Keine Geheimnisse, keine lokalen Pfade.

---

## 1. Bereits bestätigte Eckwerte (`PREISVERSION_1219 = "2026-12-19"`)

| Tarif | Grundpreis netto/Monat | Standorte inkl. | Aktive MA max. | Planer inkl. | Zusätzl. Betriebsleiter inkl. | Inklusivpakete |
|---|---:|---:|---:|---:|---:|---:|
| **Basis** | `79 €` | `1` | `100` | `2` | `1` | `0` |
| **Enterprise** | `379 €` | `4` | `500` | `6` | `1` | `2` (frei wählbar, `klinik` enthält `pflege`) |
| **Großkunden** | auf Anfrage | `> 4` | `> 500` | individuell | individuell | individuell |

---

## 2. Exakte Fundstellen aller offenen `TODO_BETREIBERAUFTRAG_2026_12_19`-Parameter

| Parameter | Aktueller Platzhalter-Default | Quelle / Bedeutung | Fundstellen im Repo |
|---|---|---|---|
| `proNeupreisNetto` | `159` *(Bestandsreferenz `2026-12-11`)* | Neuer Business/Pro-Monatspreis (netto) | `server/lib/preise.mjs:48`, `:57`, `:169` |
| `proMaxMitarbeiter` | `null` *(offen)* | Maximale aktive MA im Business/Pro-Tarif | `server/lib/preise.mjs:49`, `:173`, `:860` |
| `proPlanerInklusive` | `3` *(Bestandsreferenz `2026-12-11`)* | Inklusive Planer in Business/Pro | `server/lib/preise.mjs:50`, `:170` |
| `proStandorteInklusive` | `2` *(Bestandsreferenz `2026-12-11`)* | Inklusive Standorte in Business/Pro | `server/lib/preise.mjs:51`, `:171` |
| `zusatzPlanerNetto` | `25` *(Bestandsreferenz `2026-12-11`)* | Aufpreis je zusätzlichem Planer (netto/Monat) | `server/lib/preise.mjs:52`, `:184` |
| `standortStaffel` | `STAFFEL` *(Bestandsreferenz `2026-12-11`)* | Staffelzuschläge je zusätzlichem Standort | `server/lib/preise.mjs:53`, `:185` |
| `jahresvorauszahlungProzent` | `0` *(konservativ, kein erfundener Rabatt)* | Rabattsatz Jahresvorauszahlung in `%` (0–100) | `server/lib/preise.mjs:54`, `:194`, `:1019`; `src/komponenten/tarifwechsel-karte.jsx:347` |

**Zentraler Re-Export (keine eigene Arithmetik):**
- `src/stufen.js:42,58` → re-exportiert `TODO_BETREIBERAUFTRAG_2026_12_19` und `PRO_NEUPREIS_AUS_AUFTRAG`.
- `src/preisgestaltung.js:44` → re-exportiert Tarifwechsel- & Jahresvorauszahlungs-Funktionen.
- `server/funktionen/tarifwechsel.mjs` → liest `PREISVERSION_1219` und `tarifWechselVorschau` direkt aus `server/lib/preise.mjs`.
- `server/lib/rechnungsausgang.mjs` → prüft Doppelberechnung (`klinik` enthält `pflege`) und Inklusivpakete über `enthaltendePaketeImMonat`.
- `src/lib/testrechnung-html.js` → Re-Export von `server/lib/testrechnung-html.mjs` (Cent-sicher, `klinik` enthält `pflege` → `0,00 €`).

---

## 3. JSON-Vorlage für den Betreiberauftrag (nach Eingang ausfüllen)

```json
{
  "version": "2026-12-19",
  "proNeupreisNetto": null,
  "proMaxMitarbeiter": null,
  "proPlanerInklusive": null,
  "proStandorteInklusive": null,
  "zusatzPlanerNetto": null,
  "standortStaffel": [
    { "bis": 14, "zuschlag": null, "label": "bis 14 Personen" },
    { "bis": 40, "zuschlag": null, "label": "15 – 40 Personen" },
    { "bis": 80, "zuschlag": null, "label": "41 – 80 Personen" },
    { "bis": 150, "zuschlag": null, "label": "81 – 150 Personen" },
    { "bis": null, "zuschlag": null, "label": "über 150 Personen" }
  ],
  "jahresvorauszahlungProzent": null,
  "hinweis": "Alle null-Felder ausschließlich mit den bestätigten Werten aus CENTRIC-Betreiberauftrag-2026-12-19.md ersetzen."
}
```

---

## 4. Ein-Schritt-Übernahme & Validierung

1. **Nur `TODO_BETREIBERAUFTRAG_2026_12_19` in `server/lib/preise.mjs:47–55` befüllen** (alternativ bei abweichendem Stichtag eine neue Version an `PREISVERSIONEN` anhängen). `PREISVERSIONEN["2026-12-11"]` **nie** verändern!
2. **Erwartungswerte in `pruefungen/w62-tarif-engine.test.js:113–119`** bewusst an die bestätigten Auftragswerte anpassen (nicht abschwächen!).
3. **Optional Website-Tarifvorschau abgleichen:** `website/tarife-vorschau.json` aktualisieren und mit `node werkzeug/website-preise.mjs --pruefen` prüfen.
4. **Pflicht-Checks ausführen:**
   ```bash
   npx vitest run --maxWorkers=1 pruefungen/preise-verdrahtung.test.js pruefungen/w21-i-preislogik-randfaelle.test.js pruefungen/w62-tarif-engine.test.js pruefungen/w63-tarifwechsel-karte.test.js pruefungen/w64-tarifwechsel-server.test.js pruefungen/w65-tarifwechsel-komplett.test.js pruefungen/w69-tarif-parity.test.js
   npm run pruefung:typen
   npm run sicherheit:geheimnisse -- --nur-arbeitsstand
   ```
5. **Freigabeschalter unverändert lassen**, bis `B-03` schriftlich freigegeben ist (`SELBSTBUCHUNG_FREIGEGEBEN=false`).

---

## 5. Bestandsschutz-Hinweis (`W69-TARIF-PARITY`)

In `server/lib/preise.mjs` (`tarifWechselVorschau`) lösen Altversionen ohne `maxMitarbeiter` (insbesondere `2026-12-11`) **keine** harten `standort_grenze`- oder `grosskundengrenze`-Wechsel mehr aus, weil Zusatzstandorte dort regulär über `standortStaffel` abgerechnet werden. Für `2026-12-19` gelten sämtliche Grenzen (`100→101 MA`, `500→501 MA`, `1→2 Standorte`, `4→5 Standorte`) unverändert.
