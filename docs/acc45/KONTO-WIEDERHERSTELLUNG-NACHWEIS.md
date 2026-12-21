# Nachweis Kontowiederherstellung (`WP:WR-7`, `WP:WR-8`, Stand `WP:WR-5`)

Stand: `2026-12-21` · Prüfbasis: `cf8cd798fafe15412fb80e1552320d988eb752ef` (Wave 12, Branch `ag/pr777-wave12`, **LIVE als App `#42`**, Abbild `centric-dp:cf8cd798`) · Dokumentationsstand auf `bd01b1a1e` (`ag/w14-design-wr8-doc`; kein Diff an WR-Server-/Testdateien zwischen `cf8cd798f` und `bd01b1a1e`).
Enthaltener Fix-Commit: `9bcdc1950` (`W12-WR7-1`).

> **Abgrenzung:** Dieser Nachweis dokumentiert interne Prüf- und Reviewergebnisse. Er enthält keine Geheimnisse, Tokens oder Produktivdaten, ersetzt **nicht** den externen Penetrationstest (`E-17`), ersetzt **nicht** die rechtliche/fachliche Freigabe und belegt **keine** Aktivierung oder Produktivabnahme von Schaltern. Siehe auch den ausführlichen Einzelbeleg [`WR-5-7-8-PRUEFBELEG-2026-12-21.md`](WR-5-7-8-PRUEFBELEG-2026-12-21.md).

---

## 1. `WP:WR-7` — Unabhängiges Sicherheits-Delta-Review: **`REVIEW_GO`**

- **Prüfer:** `W14-WR7-DELTA-REVIEW` (unabhängiges Read-only-Review).
- **Geprüfte Änderungen (`9bcdc1950`, `W12-WR7-1`):**
  - [`server/lib/kontowiederherstellung-zugang.mjs:574`](../../server/lib/kontowiederherstellung-zugang.mjs#L574): `if (r.grund === "epoche" || r.grund === "buch") return nichtPruefbar();` → liefert HTTP `503` (statisches `nichtPruefbar()`, konsistent mit `melden()` Z. 379 und `freigeben()` Z. 466) statt `401 FALSCH`.
  - [`server/lib/kontowiederherstellung.mjs:626-633`](../../server/lib/kontowiederherstellung.mjs#L626-L633): `verlustVermerken(...)` läuft **vor** `store.setJSON(FALL(f.fall), eingeloest)` und `wirkung(f.fall)` → das Abschlusstoken bleibt bei Buchfehler garantiert unverbraucht.
  - **Keine Informationslecks / kein neues Fehler-Oracle:** statischer Antworttext ohne Pfad, `errno` oder Interna; `verlustVermerken` erst nach `timingSafeEqual`.
  - **Keine Nebenwirkungen auf andere `r.grund`-Werte:** strikter Vergleich `=== "buch"`.
  - [`pruefungen/kontowiederherstellung-http.test.js:544-574`](../../pruefungen/kontowiederherstellung-http.test.js#L544-L574): echter HTTP-Test (`mkdir(datei)` → `EISDIR`, prüft HTTP `503` ohne `verlust`/`geheimnis`, danach erneute Einlösung `200` mit demselben Token).
- **Befundlage gesamt:** `0` kritisch, `0` hoch, `0` mittel, **`0` offene niedrige Befunde** (`WR7-1` behoben und delta-geprüft; `WR7-2` bis `WR7-4` informatorisch, siehe [`WR-5-7-8-PRUEFBELEG-2026-12-21.md`](WR-5-7-8-PRUEFBELEG-2026-12-21.md#L55-L57)).
- **Einordnung `WP:WR-7`:** **`technisch_abgeschlossen`** (`REVIEW_GO`). Externer Penetrationstest (`E-17`) bleibt getrennt offen.

---

## 2. `WP:WR-8` — Ungefilterter Testlauf auf `cf8cd798f` (App `#42`)

- **Zeitpunkt des Laufs:** `2026-12-21T11:41+01:00` (lokal über Slot-Wrapper `centric-slot.sh vitest`).
- **Aufruf:**
  ```text
  npx vitest run pruefungen/kontowiederherstellung-http.test.js pruefungen/konto-wiederherstellung-kern.test.js pruefungen/verlustbuch-ruecksprung.test.js pruefungen/z10-nachweis.test.js pruefungen/e7-kontowiederherstellung-pruefung.test.js
  ```
- **Ergebnis:** **Exit `0` — `5/5` Testdateien, `75/75` Tests ungefiltert bestanden** (`36.00 s`), inkl.:
  - `WR-5 T19` (`4043 ms`, [`pruefungen/kontowiederherstellung-http.test.js:671-748`](../../pruefungen/kontowiederherstellung-http.test.js#L671-L748))
  - `WR7-1` HTTP-503-Test ([`pruefungen/kontowiederherstellung-http.test.js:544-574`](../../pruefungen/kontowiederherstellung-http.test.js#L544-L574))
- **Ergänzende Belege aus dem vorherigen Lauf (`8352487b0`, siehe [`WR-5-7-8-PRUEFBELEG-2026-12-21.md`](WR-5-7-8-PRUEFBELEG-2026-12-21.md#L131-L132)):** `kontowiederherstellung-missbrauch.test.js` (`17/17`, inkl. `T13, T15–T17, T20`), `kontowiederherstellung-kern.test.js` (`33/33`), `kontowiederherstellung-angriffe.test.js` (`3/3`).

---

## 3. Offene Punkte und Restrisiken (`WP:WR-5`, `WP:WR-8`, Betrieb)

1. **`E-WR5-T19` (offen — `WP:WR-5` bleibt `intern_offen`):** `T19` ist real per HTTP geprüft (`kontowiederherstellung-http.test.js:671-748`), und `T13, T15–T17` sind in `kontowiederherstellung-missbrauch.test.js` abgedeckt. Das ursprüngliche Referenzdokument `docs/acc45/KONTO-WIEDERHERSTELLUNG.md` (Testplan `T1–T20`) fehlt jedoch weiterhin im Repository und in der Git-Historie; damit sind die Soll-Definitionen für `T8, T11, T12, T14, T18` sowie ein eigenständiges historisches Rot-vor-Grün-Protokoll formell offen.
2. **`E-Z10-STAND` (offen — 3-Wege-Dokumentationsdrift):**
   - [`docs/CENTRIC-STAND.md`](../CENTRIC-STAND.md#L10-L15) meldet seit `18.12.2026` `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, `CENTRIC_ABLOESEBUCH=true` und `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true` als produktiv gesetzt.
   - [`WR-5-7-8-PRUEFBELEG-2026-12-21.md`](WR-5-7-8-PRUEFBELEG-2026-12-21.md#L5) beschreibt eine interne Prüfung ohne Produktionsausführung oder Schalteraktivierung.
   - [`docs/kennzahlen/funktionen.json`](../kennzahlen/funktionen.json) führt `Z10` weiterhin mit `live: "nein"`, `geprueft: "nein"` (VPS-Nachweis `WR-3-NACHWEIS §12` / `B6` Widerrufbuch-Sicherung offen; siehe auch [`fn-abnahme-w13-s3-s5-z10-t11.md`](fn-abnahme-w13-s3-s5-z10-t11.md#L14)). Der dort genannte `w52-e7w-notwege-mobil`-A11y-Befund (`b83a6a48a`) wurde in `bd01b1a1e` (`5584d4417`, `W13-Z10-FIX`) behoben.
3. **Externer Penetrationstest (`E-17`, offen):** ausdrücklich getrennt vom internen Sicherheits-Codereview `WP:WR-7`.
4. **Technische Restgrenzen:** Einzelprozess-Sperre (`H1`: genau ein Prozess je Ablage); kein Betreiberweg übers Netz (`D8` hart `403 gesperrt`); Betriebe mit weniger als zwei Leitungen ohne aktiviertes `E7-W` laufen nach `24 h` ab (`T19`).
