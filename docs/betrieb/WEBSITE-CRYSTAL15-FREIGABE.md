# Website Crystal 1.5 — Release-Checkliste (Deploy #17 Vorbereitung)

> **Status:** Bereit für den technischen Bau; **keine** Rechtsfreigabe erteilt, kostenpflichtige Online-Buchung bleibt **deaktiviert** (`SELBSTBUCHUNG_FREIGEGEBEN=false`, B-03 offen).

## 1. Vorbedingungen (bereits erfüllt)
- `website/assets/bild/` existiert nicht (`0` `see-*.webp`-Dateien); reine Crystal-1.5-CSS-Verläufe in `website/build.py` (`CRYSTAL["hell"/"dunkel"]["bild"]`).
- Schrift `website/assets/fonts/Geist.woff2` (OFL 1.1, `Geist-OFL.txt`) lokal eingebunden; `0` fremde CDN-Aufrufe.
- `website/DIST-SHA256` enthält exakt `26` Dateien (sortiert, LF).
- `deploy/website/*.sh` referenziert keine entfernten Schrift-/Bilddateien (`instrument-sans`, `see-*.webp`).

## 2. Variante A — Sofort-Deploy mit Bestandspreisen (`2026-12-11`)
1. Archiv bauen (lokal, deterministisch, ohne `CENTRIC_TARIFVORSCHAU`):
   ```bash
   python3 -B -I website/build.py
   ```
   bzw. über den bestehenden Archiv-Ablauf in `deploy/website/dist-bauen.md`.
2. `website/DIST-SHA256` und `deploy/website/DIST-SHA256.txt` gegen das neue `centric-website-dist.tgz` prüfen/aktualisieren.
3. Auslieferung über `deploy/website/website-konsole.sh` nach Betreiberfreigabe (kein automatischer Push/Deploy).

## 3. Variante B — Flip auf `CENTRIC_TARIFVORSCHAU=1` (vorläufige `79 € / 379 €`-Ansicht)
1. Nur wenn die Vorschaukarte öffentlich gezeigt werden soll (Online-Buchung bleibt weiter deaktiviert!):
   - `website/build.py` Zeile `1536`: Umschalter `CENTRIC_TARIFVORSCHAU=1` beim Bau setzen (oder nach Freigabe Vorgabe anpassen).
   - `website/tarife-vorschau.json` (Zeilen `2–44`): **Business/Pro** (`159 €`, `preisStatus: "offen"`) und `jahresvorauszahlungHinweis` erst nach Vorlage des Drive-Dokuments aktualisieren.
2. `website/DIST-SHA256` neu erzeugen und `pruefungen/website-quelle.test.js` + `pruefungen/website-crystal.test.js` + `npm run e2e:website` prüfen.
   - Hinweis: `pruefungen/website-crystal.test.js` prüft `Z5_TEXT_SHA["preise.html"]` — bei dauerhaft aktivierter Vorschau bewusst nachziehen.

## 4. Variante C — Endgültige Preisversion (sobald Drive-Dokument vorliegt)
1. **Neue** Preisversion an `server/lib/preise.mjs` anhängen (niemals `2026-12-11` rückwirkend ändern!):
   - `AKTUELLE_PREISVERSION` in `server/lib/preise.mjs` Zeile `37` erhöhen.
   - Tarifwerte (`basis: 79`, `pro: <aus Drive>`, `enterprise: 379`) und `rabatte.jahresvorauszahlungProzent` (`TODO_BETREIBERAUFTRAG_2026_12_19` in `server/lib/preise.mjs`, Zeilen `47–55` / `194`; historisch `2026-12-11` Zeile `143`) aus dem bestätigten Drive-Dokument übernehmen.
2. `website/preise.json` neu ableiten:
   ```bash
   node werkzeug/website-preise.mjs
   ```
3. `website/DIST-SHA256` neu erzeugen; `pruefungen/website-quelle.test.js`, `pruefungen/website-crystal.test.js` (`RECHNER` + `Z5_TEXT_SHA["preise.html"]`) und `npm run e2e:website` gegen den neuen Stand aktualisieren und grün laufen lassen.
4. `deploy/website/DIST-SHA256.txt` mit dem SHA-256 des neuen Archivs aktualisieren und nach Betreiberfreigabe über `deploy/website/website-konsole.sh` ausliefern.

## 5. Pflichtkontrollen vor jedem Go-Live
- `npx vitest run pruefungen/oeffentliche-angaben.test.js pruefungen/website-*.test.js` — 0 Fehler.
- `npm run e2e:website` — 0 Verstöße (axe hell/dunkel, 0px Overflow, 0 `pageerror`).
- `e2e/website-kontakt-fachablauf.spec.mjs` — Mail-Durchlauf grün (nur lokal gegen Attrappe).
- Live-Check nach Auslieferung: `/`, `/preise.html`, `/branchen.html`, `/kontakt.html`, `/impressum.html` (HTTP 200, `Geist.woff2`, 0 `see-*.webp`).
