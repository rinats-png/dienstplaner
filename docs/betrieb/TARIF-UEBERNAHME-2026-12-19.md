# CENTRIC — Tarif-Übernahme `2026-12-19` (Stand `33719f45a`)

> **Status:** In `33719f45a` lokal integriert (`PREISVERSION_1219 = "2026-12-19"`, `AKTUELLE_PREISVERSION = "2026-12-19"`, **noch nicht deployed**; Live-Stand `srv-prod-01` ist Deploy #28 `354a2f675` mit `2026-12-11`).
> **Grundsatz:** Die historischen Preisversionen `2026-12-11`, `2026-12-03` und `2026-11-24` sind bytegenau unverändert (`pruefungen/w72-preisparitaet-2026-12-19.test.js:130–132`). Kostenpflichtige Online-Buchung bleibt **deaktiviert** (`buchungAktiv: false`, `SELBSTBUCHUNG_FREIGEGEBEN=false`).

---

## 1. Integrierte Tariftabelle (`PREISVERSION_1219 = "2026-12-19"`)

| Tarif | Grundpreis netto/Monat | Standorte inkl. | Aktive MA max. | Planer inkl. | Zusätzl. Betriebsleiter inkl. | Inklusivpakete |
|---|---:|---:|---:|---:|---:|---:|
| **Basis** | `79 €` | `1` | `100` | `2` | `1` | `0` |
| **Business (`pro`)** | `199 €` | `2` | `200` | `3` | `1` | `0` |
| **Enterprise** | `379 €` | `4` | `500` | `6` | `1` | `2` (frei wählbar, `klinik` enthält `pflege`) |
| **Großkunden** | auf Anfrage | `> 4` | `> 500` | `>= 16` gezählte Planer | individuell | individuell |

Weitere Parameter in `server/lib/preise.mjs` (`PREISVERSION_1219`, Z. `39–54`, `158–194`):
- `standortStaffel: []` (keine zusätzlichen Standortpauschalen in `2026-12-19`; Altversionen behalten `STAFFEL`).
- `zusatzPlanerNetto`: `25 €` netto/Monat (1. Betriebsleiter zusätzlich inklusive).
- `jahresvorauszahlungProzent`: `10 %` (Basis-Jahr: `853,20 €`; Upgrade 6 Restmonate auf Business: `648,00 €` Differenz, Ganzzahl-Cent).
- `pilot`: `20 %` (nicht kumulierbar; individueller Rabatt konkurriert, höherer gilt; Intelligence nicht rabattfähig).
- `einrichtung`: selbst `0 €`, persönlich ab `199 €`, Migration nach Angebot; `testbetrieb`: `30` Tage, `0 €`, ohne Zahlungsdaten/automatische Verlängerung.

*(Hinweis: Das externe Google-Drive-Original `CENTRIC-Betreiberauftrag-2026-12-19.md` liefert weiterhin `302 -> ServiceLogin` und ist zur finalen Gegenzeichnung offen.)*

---

## 2. Parität & Pflicht-Checks (bereits in `33719f45a` verdrahtet)

- `pruefungen/w72-preisparitaet-2026-12-19.test.js` prüft alle `14` Grenzfälle, alle `11/11` §-8-Pflichtreferenzen, SHA-256-Unveränderlichkeit der Altversionen sowie Parität Server ↔ Website (`website/preise.json`, `tarife-vorschau.json`, `site.js`, `preise.html`, `faq.html`) ↔ App (`src/stufen.js`) ↔ Betreiberkonsole ↔ Angebot ↔ Rechnung/PDF/HTML.
- `node werkzeug/website-preise.mjs --pruefen` prüft Synchronität zwischen `server/lib/preise.mjs` und `website/preise.json`.
- **Freigabeschalter unverändert lassen**, bis `B-03` schriftlich freigegeben ist (`FREIGEGEBENER_STAND=null`, `FREIGEGEBENE_UNTERLAGEN=null`, `SELBSTBUCHUNG_FREIGEGEBEN=false`).

---

## 3. Bestandsschutz-Hinweis (`W69-TARIF-PARITY`)

In `server/lib/preise.mjs` (`tarifWechselVorschau`) lösen Altversionen ohne `maxMitarbeiter` (insbesondere `2026-12-11`) **keine** harten `standort_grenze`- oder `grosskundengrenze`-Wechsel aus, weil Zusatzstandorte dort regulär über `standortStaffel` abgerechnet werden. Für `2026-12-19` gelten sämtliche Grenzen (`100→101 MA`, `200→201 MA`, `500→501 MA`, `1→2 Standorte`, `4→5 Standorte`) unverändert.
