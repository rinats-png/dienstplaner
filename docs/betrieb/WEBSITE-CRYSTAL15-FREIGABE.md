# Website Crystal 1.5 — Release-Checkliste (Stand `33719f45a`)

> **Status:** Technisch in `33719f45a` auf Preisversion **`2026-12-19`** (`79/199/379 €`, `10 %` Jahresrabatt, `20 %` Pilot, `standortStaffel: []`) synchronisiert (**noch nicht deployed**; Live-Website weiter Release `49301903f`). **Keine** Rechtsfreigabe erteilt; kostenpflichtige Online-Buchung bleibt **deaktiviert** (`buchungAktiv: false`, `SELBSTBUCHUNG_FREIGEGEBEN=false`, B-03 offen).

## 1. Vorbedingungen (erfüllt in `33719f45a`)
- `website/assets/bild/` existiert nicht (`0` `see-*.webp`-Dateien); reine Crystal-1.5-CSS-Verläufe in `website/build.py`.
- Schrift `website/assets/fonts/Geist.woff2` (OFL 1.1, `Geist-OFL.txt`) lokal eingebunden; `0` fremde CDN-Aufrufe.
- `website/preise.json` und `website/tarife-vorschau.json` sind paritätisch auf **`2026-12-19`** (`79/199/379 €`, `buchungAktiv: false`); historische Versionen `2026-11-24`, `2026-12-03`, `2026-12-11` unverändert in `server/lib/preise.mjs`.
- `website/DIST-SHA256` enthält exakt `26` Dateien (sortiert, LF).
- `deploy/website/*.sh` referenziert keine entfernten Schrift-/Bilddateien (`instrument-sans`, `see-*.webp`).

## 2. Bau & Auslieferung (`2026-12-19` / Crystal 1.5)
1. Archiv bauen (lokal, deterministisch):
   ```bash
   CENTRIC_OUT=/tmp/centric-dist python3 -B -I website/build.py
   ```
   bzw. `bash website/archiv-bauen.sh /tmp/centric-archiv` (prüft gegen `website/DIST-SHA256`).
2. Neue `ARCHIV_SHA256` in `deploy/website/DIST-SHA256.txt` prüfen/aktualisieren.
3. Auslieferung erst nach Betreiberfreigabe über `deploy/website/website-ausliefern.sh` bzw. `deploy/website/website-konsole.sh` (kein automatischer Push/Deploy).

## 3. Offene externe Freigaben vor Go-Live
- Google-Drive-Original `CENTRIC-Betreiberauftrag-2026-12-19.md` (`302 -> ServiceLogin`) zur finalen Gegenzeichnung.
- `barrierefreiheit.html`-Delta + `B7.1–B7.5` (`docs/betrieb/BARRIEREFREIHEIT-CRYSTAL15-ENTWURF.md`).
- `B-03` Rechtsprüfung (`rechtliches/*.md`); solange offen, bleibt `buchungAktiv: false` / `SELBSTBUCHUNG_FREIGEGEBEN=false`.

## 4. Pflichtkontrollen vor jedem Go-Live
- `npx vitest run pruefungen/oeffentliche-angaben.test.js pruefungen/website-*.test.js pruefungen/w72-preisparitaet-2026-12-19.test.js` — 0 Fehler.
- `npm run e2e:website` — 0 Verstöße (axe hell/dunkel, 0px Overflow, 0 `pageerror`).
- `e2e/website-kontakt-fachablauf.spec.mjs` — Mail-Durchlauf grün (nur lokal gegen Attrappe).
- Live-Check nach Auslieferung: `/`, `/preise.html`, `/branchen.html`, `/kontakt.html`, `/impressum.html` (HTTP 200, `Geist.woff2`, 0 `see-*.webp`).
