# Prüfbeleg Kontowiederherstellung: `WP:WR-5`, `WP:WR-7`, `WP:WR-8`

Stand: `2026-12-21` · Ausgangsbasis: `8352487b0` (Branch `ag/w11-wr-doc-rest`) · Nachgetragen für `cf8cd798f` (Wave 12, App `#42`, Fix `9bcdc1950` `W12-WR7-1`) auf `bd01b1a1e` (Branch `ag/w14-design-wr8-doc`) · Reine Review-/Prüf-/Dokumentationsarbeit (kein Produktcode, keine Aktivierung von Schaltern, keine Änderung an `docs/CENTRIC-FUNKTIONEN.md`, `docs/CENTRIC-STAND.md` oder `docs/BETRIEBSHANDBUCH.md`).

> **Abgrenzung:** Dieser Beleg ist eine interne Prüfung gegen den Repository-Stand `8352487b0` (mit Delta-Nachtrag für `9bcdc1950` / `cf8cd798f`). Er ersetzt **nicht** den externen Penetrationstest (`E-17`), **nicht** die rechtliche/fachliche Freigabe und belegt **keine** Produktionsausführung. Drift-Hinweis (`E-Z10-STAND`): `docs/CENTRIC-STAND.md` meldet `CENTRIC_KONTOWIEDERHERSTELLUNG=1`, `CENTRIC_ABLOESEBUCH=true` und `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true` seit `18.12.2026` als produktiv gesetzt, während `docs/kennzahlen/funktionen.json` (`Z10`) weiter `live: "nein"`, `geprueft: "nein"` führt (VPS-Nachweis `WR-3-NACHWEIS §12` / `B6` offen). Siehe auch [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md).

---

## 1. `WP:WR-5` — Exakter Abgleich von `T13, T15–T17, T19` (sowie Gesamtplan `T1–T20`)

**Befund:** `offen_befund` (Kernfälle `T13, T15, T16, T17, T19` sind **über Tests echt abgedeckt** — die ältere Notiz in `work-packages.json:5397` zu fehlenden Treffern für `T13, T15–T17` ist überholt —, aber das ursprüngliche Testplan-Dokument `docs/acc45/KONTO-WIEDERHERSTELLUNG.md` fehlt weiterhin im Repo und in der gesamten Git-Historie).

### 1.1 Prüfpunkte `T13, T15–T17` und `T19`

| ID | Gegenstand | `kontowiederherstellung-http.test.js` | Weitere WR-Tests (exakte Fundstelle) | Was echt abgedeckt ist / was fehlt |
|---|---|---|---|---|
| **T13** | Einlösen ohne Lücke (nach Einlösen nie „kein Faktor, Einrichtung frei“) | Teilaspekt in Z. 275–285 (ohne expliziten Marker `T13`) | [`pruefungen/kontowiederherstellung-missbrauch.test.js:503-542`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L503-L542) (`WR-5 M8 (T13)`) | **Abgedeckt (HTTP über `/api/anmelden`):** nach Einlösen mit Pflichtschalter aus und an keine Sitzung/kein `beginnen`; auch nach Ablauf von `EINRICHTUNG_FRIST_MS`; Rennen aus Einlösen + 5× Anmelden + 5× `beginnen`. *Fehlt:* kein eigener `T13`-Block in `http.test.js`. |
| **T15** | Träger gibt eigenen Fall nicht frei / lehnt nicht ab | Z. 374 (`T4`), Z. 403–413 (`T1`/`TB`, ohne expliziten Marker `T15`) | [`pruefungen/kontowiederherstellung-missbrauch.test.js:544-565`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L544-L565) (`WR-5 M9 (T15)`) | **Abgedeckt (HTTP):** eigenes und zweites Konto derselben Person (`T6`/`T6B`), vor und nach erster Freigabe, Freigeben und Ablehnen byte-gleich 403. *Abgrenzung:* stellvertretender Antrag ist nicht gebaut (`kontowiederherstellung.mjs:322`). |
| **T16** | Unberechtigte Freigebende | Z. 322–365 (frischer TOTP) und Z. 367–401 (Rolle/Mandant/Raum/Einheit; ohne Marker `T16`) | [`pruefungen/kontowiederherstellung-missbrauch.test.js:567-607`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L567-L607) (`WR-5 M10 (T16)`) | **Abgedeckt (HTTP):** fremder Mandant `X1`, fremder Raum `Y1`, Planung `P1`, Mitarbeiter `MA` (400), ohne Code / Wiederherstellungscode / verbrauchter TOTP / veralteter TOTP; byte-gleiche Antworten ohne Auskunft. |
| **T17** | Erste Freigebende verliert vor zweiter Freigabe ihre Berechtigung | **nicht enthalten** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:609-638`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L609-L638) (`WR-5 M11 (T17)`) | **Abgedeckt (HTTP):** `it.each` für Rollenentzug (`L4` → `mitarbeiter`) und Zugangssperre (`L3` `gesperrt: true`); erste Freigabe verfällt, kein Token, erst zweite noch berechtigte Leitung erzeugt Token. *Fehlt:* nicht in `http.test.js` gespiegelt (nur `missbrauch.test.js`). |
| **T19** | Betrieb mit weniger als zwei Berechtigten | [`pruefungen/kontowiederherstellung-http.test.js:640-716`](../../pruefungen/kontowiederherstellung-http.test.js#L640-L716) (`WR-5 T19`) | — | **Abgedeckt (HTTP):** Betrieb `m3` mit alleiniger Leitung `S1` (+ Planung `SP`), Vertretungsschalter aus, Betreiber 403 `gesperrt`, byte-gleiche 403-Antworten, Ablauf nach 24 h → `abgelaufen`, kein Token, kein `betreiberprozess`, Protokoll ohne Geheimnisse. |

### 1.2 Was bei `WP:WR-5` tatsächlich noch fehlt

1. **Referenzdokument fehlt:** `docs/acc45/KONTO-WIEDERHERSTELLUNG.md` (ursprünglicher Testplan `T1–T20`) existiert weder auf `8352487b0` noch in der Git-Historie (`git log --all --oneline -- "docs/acc45/KONTO-WIEDERHERSTELLUNG*"` → 0 Treffer; ebenso dokumentiert in [`OPT-1-NACHWEIS.md`](OPT-1-NACHWEIS.md#L21)).
2. **Fehlende explizite Marker `T8`, `T11`, `T12`, `T14`, `T18`:** Ohne den Originaltestplan lässt sich die exakte Soll-Definition dieser Nummern nicht gegen die Tests prüfen (Kopfkommentare in `missbrauch.test.js:5-6` und `BEREITSCHAFTSANALYSE-2026-11-12.md:212` behaupten Abdeckung pauschal). Vorhandene explizite Marker in `pruefungen/konto*`: `T1–T4, T10` (`konto-wiederherstellung-kern.test.js`), `T1–T7, T9, T13, T15–T17, T20` (`kontowiederherstellung-missbrauch.test.js`), `T19` (`kontowiederherstellung-http.test.js`).
3. **Historischer „rot vor grün“-Beleg:** Nur als Kommentar in Testdateiköpfen vermerkt (`kontowiederherstellung-http.test.js:30-31`, `konto-wiederherstellung-kern.test.js:21-22`, `kontowiederherstellung-kern.test.js:19-20`), nicht als eigenständiges Rot-Laufprotokoll.
4. **HTTP-Test für Verlustbuch-Schreibfehler (`r.grund === "buch"`):** *Auf Ausgangsbasis `8352487b0` noch offen; inzwischen behoben und getestet* in Commit `9bcdc1950` (`W12-WR7-1`, App `#42` / `cf8cd798f`): [`pruefungen/kontowiederherstellung-http.test.js:544-574`](../../pruefungen/kontowiederherstellung-http.test.js#L544-L574) (siehe [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md)).

---

## 2. `WP:WR-7` — Unabhängiges internes Sicherheits-Codereview (Kontowiederherstellung)

**Befund (Ausgangsbasis `8352487b0`):** `offen_befund` (0 kritisch, 0 hoch, 0 mittel, 1 niedrig, 3 informatorisch).
**Delta-Nachtrag (`cf8cd798f` / App `#42`, Fix `9bcdc1950` `W12-WR7-1`):** **`REVIEW_GO` — technisch abgeschlossen** (0 kritisch, 0 hoch, 0 mittel, **0 offene niedrige Befunde**, 3 informatorisch). Unabhängiges Delta-Review `W14-WR7-DELTA-REVIEW`, Nachweis in [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md).

> **Wichtig:** Dieses Review ist ein **internes Sicherheits-Codereview** auf Basis `8352487b0`. Es ist ausdrücklich **getrennt vom externen Penetrationstest (`E-17`)** und stellt keine Produktionsfreigabe dar.

### 2.1 Geprüfter Umfang

- [`server/lib/kontowiederherstellung.mjs`](../../server/lib/kontowiederherstellung.mjs) (Vier-Augen-Kern, Fristen, Epochenbindung, Sperre, Token-Hashing, Einlösen, E7-W-Regeln)
- [`server/lib/kontowiederherstellung-zugang.mjs`](../../server/lib/kontowiederherstellung-zugang.mjs) (HTTP-Adapter über `/api/anmelden`, Schalter/Ablösebuch/Sicherungsnachweis, Ratenbremse, Personalnummerprüfung, Protokoll)
- [`server/lib/kontowiederherstellung-vertretung.mjs`](../../server/lib/kontowiederherstellung-vertretung.mjs) und [`server/funktionen/vertretung.mjs`](../../server/funktionen/vertretung.mjs) (hinterlegte Vertretung, Rückrufwege, 7-Tage-Karenz, Betreiber-Vier-Augen)
- [`server/lib/verlustbuch.mjs`](../../server/lib/verlustbuch.mjs) und [`werkzeug/verlustfaelle-pruefen.mjs`](../../werkzeug/verlustfaelle-pruefen.mjs) sowie Startprüfung in [`server.mjs:912-920`](../../server.mjs#L912-L920)
- [`server/lib/verlustbenachrichtigung.mjs`](../../server/lib/verlustbenachrichtigung.mjs) (nur bestätigte Kontoadressen/Push, nie `person.email`, kein Link/Code/Token)
- [`server/lib/betreiber-zweifaktor.mjs`](../../server/lib/betreiber-zweifaktor.mjs) (Einbindung in `/api/anmelden`, Verweigerung für Betreiber, `ausVerlust`-Sperre, Rennen Anmeldung vs. Einlösen)
- [`server/lib/zweifaktor.mjs`](../../server/lib/zweifaktor.mjs) (TOTP, Wiederherstellungscodes v2 `scrypt`+HKDF+Salz+Epoche, Ablösebuch-Kopplung, `zweifaktorNachVerlustNeu`)
- [`server/lib/kontowiderrufbuch.mjs`](../../server/lib/kontowiderrufbuch.mjs), [`server/lib/widerrufbuchsicherung.mjs`](../../server/lib/widerrufbuchsicherung.mjs), [`server/lib/schutz.mjs:629,1197-1260`](../../server/lib/schutz.mjs#L629), [`server/lib/schalter.mjs:35,698-699`](../../server/lib/schalter.mjs#L35), [`server/funktionen/daten.mjs:2120-2145`](../../server/funktionen/daten.mjs#L2120-L2145), [`server/lib/schluesselepoche.mjs:89-95`](../../server/lib/schluesselepoche.mjs#L89-L95)

### 2.2 Konkrete Befunde

| ID | Schwere | Datei:Zeile | Beschreibung | Auswirkung / Empfehlung (nicht umgesetzt, da reines Review-Paket) |
|---|---|---|---|---|
| **WR7-1** | **NIEDRIG** *(behoben)* | [`server/lib/kontowiederherstellung-zugang.mjs:574`](../../server/lib/kontowiederherstellung-zugang.mjs#L574) vs. [`kontowiederherstellung.mjs:626-633`](../../server/lib/kontowiederherstellung.mjs#L626-L633) | Auf `8352487b0` prüfte `einloesen()` nur `r.grund === "epoche"`, nicht `r.grund === "buch"` (Schreibfehler in `verlustVermerken()` lieferte `401 FALSCH` statt `503 nichtPruefbar`, blieb fail-closed). | **Behoben in `9bcdc1950` (`W12-WR7-1`, App `#42` / `cf8cd798f`) & delta-geprüft (`REVIEW_GO`):** `r.grund === "epoche" || r.grund === "buch"` liefert statisches `503 nichtPruefbar()` ohne Informationsleck; Token bleibt unverbraucht; HTTP-Test in [`pruefungen/kontowiederherstellung-http.test.js:544-574`](../../pruefungen/kontowiederherstellung-http.test.js#L544-L574). |
| **WR7-2** | INFO | [`server/lib/kontowiederherstellung.mjs:532-533`](../../server/lib/kontowiederherstellung.mjs#L532-L533) | `fallAblehnen()` filtert `z.ablehnungen` nur nach Zeitfenster (`SPERRE_NACH_ABLEHNUNG_MS`), nicht wie `juengereAblehnungen()` (Z. 294) zusätzlich nach `ep.epoche`. | Keine Sicherheitslücke (Sperrprüfung in `fallEroeffnen` nutzt `juengereAblehnungen` mit Epochenfilter). Nur Bereinigung/Hygiene. |
| **WR7-3** | INFO | [`server/lib/kontowiderrufbuch.mjs:198-201`](../../server/lib/kontowiderrufbuch.mjs#L198-L201) | `pfefferJetzt()` fällt ohne `CENTRIC_PFEFFER` auf `""` zurück (bekannter historischer Hinweis NIEDRIG-2 aus `WIEDERAUFNAHME.md:77-80`). | In Produktion durch `ABN-C1` ([`server.mjs:106-107`](../../server.mjs#L106-L107), [`server/lib/umgebung.mjs:14-15`](../../server/lib/umgebung.mjs#L14-L15)) beim Start hart verweigert. |
| **WR7-4** | INFO | [`server/lib/kontowiederherstellung.mjs:189`](../../server/lib/kontowiederherstellung.mjs#L189), [`zweifaktor.mjs:503`](../../server/lib/zweifaktor.mjs#L503), [`kontowiederherstellung-vertretung.mjs:92`](../../server/lib/kontowiederherstellung-vertretung.mjs#L92) | `unterSperre` wirkt prozesslokal (dokumentierte Grenze H1: genau ein Prozess je Ablage). | Bei unverändertem Einzelprozess-Container wirksam; Mehrfach-Instanzen erfordern atomares CAS der Ablage. |

### 2.3 Geprüfte positive Sicherheitskontrollen (kein Befund)

- **Fail-closed-Schalterkette:** `verlustwegAn()` verlangt `CENTRIC_KONTOWIEDERHERSTELLUNG=1` (getrimmt) **und** `CENTRIC_ABLOESEBUCH === "true"`; zusätzlich prüfen `abloesebuchWirksam(store)` und `z10Sicherungsnachweis()` (Job ≤ 3 h, Probe ≤ 35 d, gleiches getrenntes Repo `repo+passwort`, `read-data`, `NODE_ENV=test`-Sperre für `nachweisLeserFn`).
- **Vier-Augen & Unabhängigkeit:** Zwei verschiedene Kennungen **und** Personen, gleicher Raum und `mandantId`, wirksame Rolle `leitung` (bzw. `freigabe` nur bei aktivem Vertretungsschalter und Benennung vor Eröffnung), keine Selbstfreigabe (inkl. Zweitkonto / Benenner), Einheitsregel am Betriebsdatum Berlin, Frischprüfung früherer Freigaben, Faktor muss vor Falleröffnung aktiviert worden sein.
- **Kryptografie & Einmaligkeit:** Abschlusstoken 256 Bit (`randomBytes(32)`), nur als gebundener SHA-256 gespeichert, `timingSafeEqual`; Wiederherstellungscodes v2 aus 32er-Alphabet ohne Modulo-Bias, `scrypt` (`N=32768, r=8, p=1`) über HKDF-HMAC mit eigenem Salz und Epochenbindung; TOTP-Geheimnis AES-256-GCM mit AAD (`zweifaktor:${id}`).
- **Orakel-/Ratenbremsschutz:** Unbekannte, fremde, unzulässige Fälle liefern byte-gleiche `403 NEIN` (400 ms Wartezeit); `GRENZEN.verlust` (3/3600 s, steigend bis 24 h, `failClosed: true`) und gemeinsames TOTP-Budget (`zfKennungen` aus `betreiber-zweifaktor.mjs`); Rückzug eigener Zähler (`vz:`).
- **Kein Betreiberweg übers Netz:** Betreibercodes und Verwalterschlüssel in `verlustAktion()` hart `403 gesperrt` (`vermerk === false`); in `vertretung.mjs` nur genau ein aktiver Betreibercode mit frischem 6-stelligem TOTP; `/api/vertretung/bestaetigen` dauerhaft `409 rueckruf-erforderlich`.
- **Protokoll & Benachrichtigung:** Keine Tokens, Codes, Zugangscodes, Geheimnisse oder Klartextnamen in `centric-spur`, `verlust-eingeloest.jsonl` oder Verlustmails; Mails nur an aktive, bestätigte, nicht im Widerrufbuch gesperrte Kontoadressen (nie `person.email`).

---

## 3. `WP:WR-8` — Routine-Nachweisvorlage / Abhakliste (ohne Produktivdaten)

**Befund:** `erledigt` als **Vorlage** (keine echten Zugangsdaten, keine Produktionsausführung, keine Aktivierung). Basis: Abschnitte 1 und 2. Ausgefüllter ungefilterter Test- und Delta-Review-Nachweis auf `cf8cd798f` (App `#42`): [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md).

```markdown
# Nachweisvorlage Kontowiederherstellung (Z10 / WR-8) — UNAUSGEFÜLLT

- Release / Commit-SHA: `<COMMIT_SHA>`
- Umgebung: `<lokal | staging | produktion>` (Nie Geheimnisse, Tokens, IPs oder Klartextcodes eintragen!)
- Durchgeführt von / Datum (UTC): `<NAME_ODER_ROLLE>` / `<YYYY-MM-DD>`
- Schalterzustand (Soll vor Freigabe: `aus`):
  - `CENTRIC_KONTOWIEDERHERSTELLUNG`: `<aus | 1>`
  - `CENTRIC_ABLOESEBUCH`: `<aus | true>`
  - `CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG`: `<aus | true>`

## A. Automatisierte Prüfnachweise (Basis `WR-5`)
- [ ] `node werkzeug/verdrahtung-pruefen.mjs` — Exit `0`
- [ ] `npx vitest run pruefungen/konto-wiederherstellung-kern.test.js` — `<N/N grün>`
- [ ] `npx vitest run pruefungen/kontowiederherstellung-kern.test.js` — `<N/N grün>`
- [ ] `npx vitest run pruefungen/kontowiederherstellung-http.test.js` — `<N/N grün>` (inkl. `T19`)
- [ ] `npx vitest run pruefungen/kontowiederherstellung-missbrauch.test.js` — `<N/N grün>` (inkl. `T13, T15–T17, T20`)
- [ ] `npx vitest run pruefungen/kontowiederherstellung-angriffe.test.js` — `<N/N grün>` (`S1`, `S2`)
- [ ] `npx vitest run pruefungen/verlustbuch-ruecksprung.test.js` — `<N/N grün>`
- [ ] `npx vitest run pruefungen/z10-nachweis.test.js` — `<N/N grün>`
- [ ] `npx vitest run pruefungen/e7-kontowiederherstellung-pruefung.test.js` — `<N/N grün>`
- [ ] `npx vitest run pruefungen/doku.test.js` — `<N/N grün>`

## B. Offene Vorbedingungen aus `WR-5` & `WR-7`
- [x] Befund `WR7-1` (`server/lib/kontowiederherstellung-zugang.mjs:574`: `r.grund === "buch"` → 503 statt 401) behoben in `9bcdc1950` (`W12-WR7-1`, App `#42` / `cf8cd798f`), delta-geprüft (`REVIEW_GO`, `W14-WR7-DELTA-REVIEW`) und per HTTP-Test belegt (`pruefungen/kontowiederherstellung-http.test.js:544-574`; Nachweis: `docs/acc45/KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`)
- [ ] `E-WR5-T19`: Referenzdokument `KONTO-WIEDERHERSTELLUNG.md` (Soll-Liste `T8, T11, T12, T14, T18`) nachgeführt ODER durch neue Einzelquelle abgelöst
- [ ] `E-Z10-STAND`: 3-Wege-Drift (`docs/CENTRIC-STAND.md` vs. `WR-5-7-8-PRUEFBELEG-2026-12-21.md` vs. `docs/kennzahlen/funktionen.json`) bereinigt
- [ ] Historische Rot-vor-Grün-Nachweise vermerkt (falls gefordert)
- [ ] Externer Penetrationstest `E-17` abgeschlossen (getrennt vom internen Review `WR-7`!)

## C. Betriebsvorbedingungen (nur vor produktivem Einschalten, separate Betreiberfreigabe!)
- [ ] `NODE_ENV=production`, `CENTRIC_PFEFFER` gesetzt (`ABN-C1`)
- [ ] `CENTRIC_ZUSTAND` liegt außerhalb von `CENTRIC_DATEN` und wird nie mit der Ablage zurückgespielt
- [ ] `CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS` zeigt Job `ok` (< 3 h) und Probe `ok` (< 35 d, `read-data`, `repo+passwort`)
- [ ] Verfahrensvorgabe Personalnummer (eigene Unterlagen, nie vom Antragsteller) & Regel für Personen ohne Personalnummer bestätigt
- [ ] Mail-/Push-Versandweg real abgenommen (ohne Trockenlauf) und Warnhinweis für fehlende Zustellung bekannt
- [ ] Nach Aktivierung: Startlog (`Verlustbuch: ...`) und `/gesund` geprüft (keine Geheimnisse ins Repo!)
- [ ] Betreiberfreigabe für Einschalten liegt schriftlich vor: `<VERWEIS_OHNE_GEHEIMNISSE>`

## D. Restrisiken
- Einzelprozess-Sperre (H1): nur ein Prozess je Ablage.
- Kein Betreiberweg übers Netz (D8 gesperrt); Betriebe mit < 2 Leitungen ohne aktiviertes `E7-W` laufen nach 24 h ab (`T19`).
- `WR7-1` ist in `9bcdc1950` behoben und unabhängig delta-geprüft (`REVIEW_GO`, 0 offene niedrige Befunde); `WR7-2..WR7-4` bleiben informatorisch.
- `E-WR5-T19`: `WR-5`-Originaltestplan (`docs/acc45/KONTO-WIEDERHERSTELLUNG.md`) fehlt weiterhin im Repository und in der Git-Historie.
- `E-Z10-STAND`: 3-Wege-Drift zwischen `docs/CENTRIC-STAND.md`, diesem Prüfbeleg und `docs/kennzahlen/funktionen.json` (`Z10`).
- Ausstehender externer Pentest (`E-17`).
```

---

## 4. Verifikation (Basis `8352487b0`, `2026-12-21`)

*Hinweis:* `centric-slot.sh` war in `PATH` nicht vorhanden; die Tests liefen direkt mit `npx vitest run` (über den temporären `node_modules`-Symlink, vor dem Commit entfernt).

| Prüfung | Ergebnis |
|---|---|
| `node werkzeug/verdrahtung-pruefen.mjs` | Exit `0` (`Verdrahtung ok: 1653 Prüfdateien geprüft.`; nur bestehende `WARNUNG`-Meldungen zu DONE/INTEGRATED-Paketen ohne `branch`/`pr`) |
| `npx vitest run pruefungen/kontowiederherstellung-http.test.js pruefungen/doku.test.js pruefungen/kontowiederherstellung-missbrauch.test.js` | **3/3 Dateien, 42/42 Tests grün** (40,38 s): `doku.test.js` 7/7, `kontowiederherstellung-http.test.js` 18/18 (inkl. `WR-5 T19`), `kontowiederherstellung-missbrauch.test.js` 17/17 (inkl. `T13, T15–T17, T20`) |
| Ergänzend (Teil-Lauf mit `-t`-Filter): `kontowiederherstellung-kern.test.js`, `kontowiederherstellung-angriffe.test.js`, `konto-wiederherstellung-kern.test.js`, `verlustbuch-ruecksprung.test.js` | `kontowiederherstellung-kern.test.js` 33/33 grün, `kontowiederherstellung-angriffe.test.js` 3/3 grün, `konto-wiederherstellung-kern.test.js` 10 grün / 14 übersprungen (Filter), `verlustbuch-ruecksprung.test.js` 4 grün / 2 übersprungen (Filter; inkl. `Buch nicht schreibbar`) |
| Nachtrag `cf8cd798f` (App `#42`, inkl. `9bcdc1950` `W12-WR7-1`, ungefiltert über `centric-slot.sh vitest`, siehe [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md)) | **5/5 Dateien, 75/75 Tests ungefiltert grün** (`36,00 s`): `kontowiederherstellung-http.test.js` (inkl. `WR-5 T19` und `WR7-1` HTTP-503-Test), `konto-wiederherstellung-kern.test.js`, `verlustbuch-ruecksprung.test.js`, `z10-nachweis.test.js`, `e7-kontowiederherstellung-pruefung.test.js` |
