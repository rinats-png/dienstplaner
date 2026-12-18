# N-13: Entlastung von GitHub Actions (umgesetzt auf Zweig `n13/actions-entlastung`, NICHT in acc45 integriert)

Stand 06.12.2026 (abends). **Umsetzung** auf `n13/actions-entlastung` (Betreiberfreigabe zur Umsetzung im isolierten Zweig vom 06.12.). Die **Integration in `acc45`/`main` ist nicht freigegeben**
(der Push-Filter würde nach der Integration sofort für alle abgeleiteten Zweige gelten); sie bleibt eine Betreiberentscheidung. Opus-Review 06.12.: „nein, vorerst“ wegen eines roten Pins
(`release-kandidat.test.js`) und des Präfixes bei `workflow_call`; beides behoben. Ein Zweig ohne PR bekommt künftig keinen CI-Lauf mehr (nur lokale Prüfung); `release/rc-*` läuft über den Entwurfs-PR.
`betrieb-deploy.yml` bleibt auf `push: **` (doppelter Lauf je PR bleibt dort bestehen, bewusst nicht angefasst). Gruppen: festes Präfix je Datei statt `github.workflow`. Grundlage: `ENTSCHEIDUNG-BETREIBER-2026-12-06.md` N-13, `F39-PRIVATES-REPO.md`. **Keine** Änderung an Workflows, Rulesets oder Pflichtprüfungen,
keine Privatisierung von Repository oder Registry (nur mit gesonderter Betreiberbestätigung).

## 1. Ist
- `pruefung.yml`, `sicherheit.yml`, `lieferkette.yml`: Auslöser `push` auf `**` **und** `pull_request`. Ein Arbeitszweig mit offenem PR läuft damit doppelt (Push + PR), jeder weitere Push startet
  die Läufe erneut, ohne dass die älteren abgebrochen werden. Keine Datei außer `deploy.yml` (Produktionsgruppe, `cancel-in-progress: false`) setzt `concurrency`.
- Die Pflicht-Checks der Rulesets (`main`, `integration/release-v4`) bleiben unabhängig davon verbindlich.
- GHCR-Paket `rinats-png/dienstplaner`: **öffentlich** (anonymer Abruf der Tag-Liste am 06.12.2026: 200). Ältere Aussage „nicht ermittelbar“ in `ENTSCHEIDUNGSLISTE.md` ist korrigiert.

## 2. Vorschlag (noch nicht umgesetzt)
| Nr. | Maßnahme | Wirkung | Risiko | Prüfung vor Umsetzung |
|---|---|---|---|---|
| 1 | `concurrency: { group: ${{ github.workflow }}-${{ github.ref }}, cancel-in-progress: ${{ github.event_name != 'workflow_call' && github.ref != 'refs/heads/main' && !startsWith(github.ref, 'refs/heads/integration/') }} }` in `pruefung.yml`, `sicherheit.yml`, `lieferkette.yml` | veraltete Läufe auf Arbeitszweigen werden beim nächsten Push abgebrochen; `main`, Integrationszweige und `workflow_call` (Auslieferung) nie | Ein abgebrochener Lauf darf nie der letzte Stand eines Pflicht-Checks sein; Gruppen von `workflow_call` und Direktlauf dürfen sich nicht gegenseitig abbrechen | `pruefungen/workflow-haertung.test.js`, `ci-aufteilung.test.js`, `ci-abdeckung.test.js` anpassen und grün; Probe auf einem Wegwerfzweig |
| 2 | `push` nur für `main`, `integration/**`, `acc45/**`; für Arbeitszweige genügt `pull_request` | halbiert die Läufe je PR-Zweig | Zweige ohne PR bekommen keinen Lauf (lokal prüfen, Lenovo) | Ruleset-Pflichtchecks heißen unverändert; Vorher-/Nachher-Zählung der Läufe |
| 3 | Lokal auf dem Lenovo prüfen (`npm run pruefung`, Volllauf) vor dem Push; CI nur als Bestätigung | weniger Minuten | keine; Praxis besteht schon | – |
| 4 | Eigene isolierte Runner untersuchen (nur Untersuchung): Netzzugang, Geheimnisse, Isolation, Pflege | Kostenkontrolle | hoch bei öffentlichen Läufen mit Geheimnissen; Runner-Kompromittierung | eigene Sicherheitsprüfung, kein Betrieb ohne Freigabe |
| 5 | GitHub-Plan, Kontingent, tatsächliche Kosten und Ausgabenlimit prüfen | Entscheidungsgrundlage | – | Betreiberangaben (Abrechnung) nötig |

## 3. Nicht Teil dieses Vorschlags
Änderung von Pflichtprüfungen, Rulesets, Schwellen, Testumfang; Sichtbarkeit von Repository und Paket; Abschaffung von Prüfungen aus Kostengründen.

## 4. GHCR-Privatisierung (Vorbereitung)
Nachweise vor einer späteren Umstellung (jeweils auf Staging bzw. Wegwerfpaket, nie auf der Produktion): authentifizierter Abruf mit minimalem Token (`read:packages`), VPS-Abruf per Digest mit Anmeldung,
Rückweg auf den öffentlichen Abruf, Wirkung auf `staging-gate.yml` (`packages: read`) und `deploy.sh`. Umstellung und Zeitpunkt bestimmt der Betreiber.

## 5. Entscheidungen beim Betreiber
(a) Vorschlag 1 und 2 zur Umsetzung freigeben; (b) Plan- und Kostenangaben für Nr. 5; (c) Untersuchung eigener Runner beauftragen.
