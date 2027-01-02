# Kontowiederherstellung — Zuordnung der Testplan-Marker (`T1–T20`, `WP:WR-5`)

Stand: `2026-12-21` · Erstellt im Rahmen von `W20` als ehrliche Einzelübersicht der tatsächlich im Repository vorhandenen expliziten `T1–T20`-Testmarker.

> [!IMPORTANT]
> **Ehrliche Abgrenzung (keine Rekonstruktion der fehlenden Originalspezifikation):**
> Das ursprüngliche Testplan-Dokument `docs/acc45/KONTO-WIEDERHERSTELLUNG.md` (Abschnitte C, E, G und J.8) fehlt im Repository und in der gesamten Git-Historie (`git log --all --oneline -- "docs/acc45/KONTO-WIEDERHERSTELLUNG*"` liefert 0 Treffer).
> Diese Datei **rekonstruiert keine** Soll-Definitionen für fehlende Marker und behauptet **keine** vollständige `T1–T20`-Abdeckung. Sie dokumentiert ausschließlich die aktuell in den Prüfdateien explizit referenzierten `T`-Marker.
>
> Siehe außerdem den internen Review- und Nachweisstand in:
> - [`WR-5-7-8-PRUEFBELEG-2026-12-21.md`](WR-5-7-8-PRUEFBELEG-2026-12-21.md)
> - [`KONTO-WIEDERHERSTELLUNG-NACHWEIS.md`](KONTO-WIEDERHERSTELLUNG-NACHWEIS.md)

## Zuordnung `T1–T20` zu expliziten Testmarkern

| Marker | Explizite Testdatei(en) & Fundstelle | Status |
|---|---|---|
| **T1** | [`pruefungen/konto-wiederherstellung-kern.test.js:186`](../../pruefungen/konto-wiederherstellung-kern.test.js#L186), [`pruefungen/kontowiederherstellung-missbrauch.test.js:214`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L214) | Expliziter Marker vorhanden (Einmaligkeit Code) |
| **T2** | [`pruefungen/konto-wiederherstellung-kern.test.js:198`](../../pruefungen/konto-wiederherstellung-kern.test.js#L198), [`pruefungen/kontowiederherstellung-missbrauch.test.js:214`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L214) | Expliziter Marker vorhanden (Wiederverwendung abgewiesen) |
| **T3** | [`pruefungen/konto-wiederherstellung-kern.test.js:207`](../../pruefungen/konto-wiederherstellung-kern.test.js#L207), [`pruefungen/kontowiederherstellung-missbrauch.test.js:214`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L214) | Expliziter Marker vorhanden (falscher Prüfteil / Form / fremde ID) |
| **T4** | [`pruefungen/konto-wiederherstellung-kern.test.js:240`](../../pruefungen/konto-wiederherstellung-kern.test.js#L240), [`pruefungen/kontowiederherstellung-missbrauch.test.js:250`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L250) | Expliziter Marker vorhanden (Gleichzeitigkeit / 10 parallele Versuche) |
| **T5** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:271`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L271) | Expliziter Marker vorhanden (Rate-Limit & Zählerausfall) |
| **T6** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:313`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L313) | Expliziter Marker vorhanden (Mandantentrennung) |
| **T7** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:358`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L358) | Expliziter Marker vorhanden (Rollenprüfung) |
| **T8** | — | **Kein expliziter Marker** in den Prüfdateien (Soll-Definition fehlt mit Originalplan) |
| **T9** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:390`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L390) | Expliziter Marker vorhanden (Protokoll ohne Geheimnisse) |
| **T10** | [`pruefungen/konto-wiederherstellung-kern.test.js:271`](../../pruefungen/konto-wiederherstellung-kern.test.js#L271) | Expliziter Marker vorhanden (Neugenerierung) |
| **T11** | — | **Kein expliziter Marker** in den Prüfdateien (pauschaler Verweis im Kopfkommentar von `missbrauch.test.js:5`; Soll-Definition fehlt) |
| **T12** | — | **Kein expliziter Marker** in den Prüfdateien (pauschaler Verweis im Kopfkommentar von `kern.test.js:5` / `missbrauch.test.js:5`; Soll-Definition fehlt) |
| **T13** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:503`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L503) | Expliziter Marker vorhanden (Einlösen ohne Lücke) |
| **T14** | — | **Kein expliziter Marker** in den Prüfdateien (pauschaler Verweis im Kopfkommentar von `missbrauch.test.js:5`; Soll-Definition fehlt) |
| **T15** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:544`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L544) | Expliziter Marker vorhanden (Träger gibt eigenen Fall nicht frei / lehnt nicht ab) |
| **T16** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:567`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L567) | Expliziter Marker vorhanden (unberechtigte Freigebende) |
| **T17** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:609`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L609) | Expliziter Marker vorhanden (Verlust der Berechtigung vor zweiter Freigabe) |
| **T18** | — | **Kein expliziter Marker** in den Prüfdateien (pauschaler Verweis im Kopfkommentar von `missbrauch.test.js:5`; Soll-Definition fehlt) |
| **T19** | [`pruefungen/kontowiederherstellung-http.test.js:671`](../../pruefungen/kontowiederherstellung-http.test.js#L671) | Expliziter Marker vorhanden (Betrieb mit weniger als zwei Berechtigten) |
| **T20** | [`pruefungen/kontowiederherstellung-missbrauch.test.js:413`](../../pruefungen/kontowiederherstellung-missbrauch.test.js#L413) | Expliziter Marker vorhanden (Protokoll eines Vier-Augen-Ablaufs) |

## Offene Punkte

- **`E-WR5-T19`:** Explizite Soll-Definitionen und Testmarker für **`T8, T11, T12, T14, T18`** fehlen (Originaltestplan nicht im Repo/Git-Verlauf). Erst nach Produkt-/Rechtsabnahme bzw. Auffinden der Originalspezifikation können diese fünf Nummern verbindlich zugeordnet oder durch einen neu verabschiedeten Testplan ersetzt werden.
- **`E-Z10-STAND`:** Weiterhin offener 3-Wege-Drift zwischen `docs/CENTRIC-STAND.md`, `docs/acc45/WR-5-7-8-PRUEFBELEG-2026-12-21.md` und `docs/kennzahlen/funktionen.json` (`Z10`) bis zur Live-VPS-Verifikation.
- **Externer Pentest (`E-17`):** Nicht durch interne Reviews oder diese Zuordnung ersetzt.
