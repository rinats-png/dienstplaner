# Betreiberaufgabe (prioritär): Branch-Schutz für main, integration/release-v4, koordination/lease

Stand 2026-11-30 (Live-Stand nur lesend belegt, siehe Abschnitt 0a; Ursprungsfassung 2026-11-10). Das Setzen ändert, wer was im Repository darf. Es ist
Betreiberaufgabe; Claude ändert keine GitHub-Berechtigungen und keine Rulesets.

## 0. Kurzfassung
- Ist-Stand 2026-11-10 (historisch): Für alle drei Branches war Force-Push und Löschen erlaubt, es gab weder klassischen Schutz noch Rulesets. Der heutige Stand steht in Abschnitt 0a.
- Folge, solange `koordination/lease` ungeschützt ist: Die Lease (`werkzeug/koordination.mjs`) ist nur ein **kooperativer** Schutz. Wer den Branch
  `koordination/lease` per Force-Push überschreibt oder löscht, setzt die Epoche zurück und umgeht ihn.
- Ziel: Je ein Ruleset je Branch (GitHub: *Settings → Rules → Rulesets*). Danach muss
  `node werkzeug/branchschutz-pruefen.mjs` mit **Exit 0** enden und der Wirkungstest (Abschnitt 6) bestanden sein.

## 0a. Live-Stand der Rulesets (Stand 2026-11-30, nur lesend: `rulesets` und `rules/branches/<Branch>`)
Drei aktive Rulesets. Das Maschinenkonto (Rolle `write`) sieht `bypass_actors` nicht (Antwort `null`) und hat selbst keinen Bypass.
Die Bypass-Listen sind daher **nicht belegt**; sie lassen sich nur durch Sichtprüfung des Betreibers bestätigen (Web: Settings, Rules, Rulesets, je Ruleset die Bypass-Liste).

| Ruleset (ID) | Ziel | Regeln |
|---|---|---|
| `CENTRIC-main-protection` (28069917) | Standardbranch (`~DEFAULT_BRANCH`, also `main`) | `deletion`, `non_fast_forward`, `pull_request`: 1 Freigabe, `require_code_owner_review: true`, `require_last_push_approval: true`, `dismiss_stale_reviews_on_push: true`, `required_review_thread_resolution: true` |
| `CENTRIC-integration-protection` (28416842) | `integration/release-v4` | `deletion`, `non_fast_forward`, `pull_request`: 0 Freigaben, `require_code_owner_review: true`, `require_last_push_approval: false`, `dismiss_stale_reviews_on_push: true`, `required_review_thread_resolution: false`; **keine** `required_status_checks` |
| `CENTRIC-main-operator-update` (28417099) | `refs/heads/main` | nur `update` (Merge-Sperre für das Maschinenkonto; Bypass-Modus laut Betreiberentscheidung, hier nicht belegbar) |

- Wirksame Regeln: `main` hat `update`, `deletion`, `non_fast_forward`, `pull_request` (aus den Rulesets 28417099 und 28069917); `integration/release-v4` hat `deletion`, `non_fast_forward`, `pull_request`. Die Regel `update` auf `main` stammt aus einem **eigenen** Ruleset; der Prüfer wertet die wirksamen Regeln aller Rulesets aus.
- `koordination/lease` hat **kein** Ruleset (offene Betreiberaufgabe, Abschnitt 3). Das ist der einzige Grund, warum `node werkzeug/branchschutz-pruefen.mjs --soll` mit Exit 1 endet.
- Soll des Gates E14 (`werkzeug/release-pruefung.mjs`): für `main` und `integration/release-v4` eine `pull_request`-Regel mit `require_code_owner_review: true`, für `main` zusätzlich `update`. `node werkzeug/branchschutz-pruefen.mjs --soll` prüft dasselbe (Zweigliste aus der Konfiguration des Gates) und mehr (Löschsperre, Force-Push-Sperre, Freigaben), aber **keinen Bypass**; er meldet ausdrücklich „Bypass NICHT LESBAR“, wenn `bypass_actors` fehlt.
- Die Abschnitte 4 und 5 unten zeigen die Zielform. Wo sie vom Live-Stand abweichen (Status-Checks, Namen), gilt für die Wirkung der Live-Stand hier.

## 1. Rechte: Wer braucht was
| Wer | Heute | Nach der Einrichtung nötig |
|---|---|---|
| Betreiber (Inhaber) | Administrator | Administrator, nur zum Setzen und Ändern der Rulesets |
| Claude (Werkzeug `gh`, Konto `rinats-png`) | **Administrator** des Repositories, Token-Scopes `repo`, `workflow` | Schreibrecht (`push`): Branches pushen, Pull Requests anlegen und mergen, Checks lesen |

Konsequenzen:
- Claude braucht **kein** Administratorrecht. Empfehlung: ein eigener Zugang oder feingranulares Token für Claude
  mit *Contents: write, Pull requests: write, Actions: read, Checks: read, Metadata: read* und **ohne**
  *Administration*. Dann kann Claude Schutzregeln weder abschalten noch versehentlich ändern. Das ist eine
  Betreiberentscheidung; bis dahin läuft Claude mit dem Admin-Token des Inhabers.
- Rulesets mit **leerer Bypass-Liste** gelten auch für Administratoren. Das ist gewollt: Auch ein Fehlgriff mit dem
  Admin-Token kann dann weder die Lease noch die Integration überschreiben oder löschen.
- Der Prüfer liest Rulesets über `rules/branches/<Branch>`. Fehlt ihm eine Berechtigung, meldet er Exit 2
  (nicht belegbar, gilt als ungeschützt), nie fälschlich „geschützt“.

## 2. Gemeinsame Regeln für alle drei Branches
Aktivieren: **Restrict deletions**, **Block force pushes**. Bypass-Liste: **leer**. Enforcement: **Active**.

**Nicht aktivieren** (blockiert die Arbeit, bringt hier nichts):
- *Require linear history*: Die Integration besteht aus Merge-Commits (`gh pr merge --merge`).
- *Require signed commits*: Agentenbranches und die Lease-Commits (`git commit-tree`, Autor
  `koordination@centric.invalid`) sind nicht signiert.
- *Restrict creations*, *Restrict updates*, *Require merge queue*, *Require deployments*.
- *Require status checks* oder *Require a pull request* auf `koordination/lease` (siehe 3).

## 3. koordination/lease
| Einstellung | Wert |
|---|---|
| Ruleset-Name | `koordination-lease` |
| Target | *Include by pattern* `koordination/lease` |
| Restrict deletions | an |
| Block force pushes | an |
| Require a pull request | **aus** (Lease wird absichtlich per direktem Push ohne Force geschrieben) |
| Require status checks | **aus** (auf dem Branch läuft keine CI; er enthält nur `lease.json`, keine Workflow-Datei) |
| Erforderliche CI-Checks | **keine** |
| Bypass-Liste | leer |

```bash
gh api -X POST repos/rinats-png/dienstplaner/rulesets --input - <<'JSON'
{
  "name": "koordination-lease",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/koordination/lease"], "exclude": [] } },
  "rules": [ { "type": "deletion" }, { "type": "non_fast_forward" } ]
}
JSON
```
Claude braucht hier: **direkter Push ohne Force** auf diesen Branch (Werkzeug `werkzeug/koordination.mjs`:
`uebernehmen`, `erneuern`, `freigeben`, `push`). Das Werkzeug verwendet nie Force und löscht den Branch nie
(durch Tests belegt, `pruefungen/koordination.test.js`).

## 4. integration/release-v4
| Einstellung | Wert |
|---|---|
| Ruleset-Name | `integration-release-v4` (live: `CENTRIC-integration-protection`, Abschnitt 0a) |
| Target | *Include by pattern* `integration/release-v4` |
| Restrict deletions / Block force pushes | an / an |
| Require a pull request | an, **0** erforderliche Freigaben (ein Inhaber kann die eigene Freigabe nicht geben), **Code-Owner-Review an** (Gate E14 verlangt `require_code_owner_review: true`) |
| Require status checks | Zielform: an, *Require branches to be up to date* **aus** (sonst muss jeder PR nach jedem anderen neu gebaut werden). **Live nicht gesetzt** (Abschnitt 0a) |
| Bypass-Liste | leer (live nicht lesbar, Abschnitt 0a) |

**Erforderliche CI-Checks** (Zielform, live noch nicht gesetzt) (Name = Job-Kennung; Quelle: GitHub Actions, `integration_id` 15368). Alle laufen
bei jedem Pull Request und bei jedem Push (`.github/workflows/*.yml`: `pull_request`, `push: ["**"]`):

| Check | Workflow |
|---|---|
| `pruefen-a` | Prüfung (Pilot f1: früher ein Job `pruefen`, siehe QS-CI-AUFTEILUNG-PILOT-2026-11-24.md) |
| `pruefen-b` | Prüfung |
| `pruefen-c` | Prüfung |
| `browser-abnahme` | Prüfung (fehlte hier bis 2026-11-24; G1 führt ihn schon als Pflicht) |
| `abhaengigkeiten` | Sicherheit |
| `geheimnisse` | Sicherheit |
| `interne-pruefung` | Sicherheit |
| `muster` | Sicherheit |
| `bild-scan` | Lieferkette |
| `caddy-vorlage` | Lieferkette |
| `shellcheck` | Betrieb: Deploy-Skripte |
| `compose` | Betrieb: Deploy-Skripte |
| `skripte` | Betrieb: Deploy-Skripte |

**Nicht eintragen:** `sicherung` (Workflow „Betrieb Sicherung“ läuft nur bei Änderungen an bestimmten Pfaden; ein
Pflicht-Check, der nicht startet, blockiert jeden anderen PR dauerhaft), `Auslieferung` und `Lasttest` (nur von Hand).
Wird ein Job umbenannt, muss dieses Ruleset mitgezogen werden, sonst wartet jeder PR auf einen Check, den es
nicht mehr gibt. `bild-scan` kann ohne Codeänderung rot werden (neue Schwachstellenmeldung); die Antwort ist ein
Fix oder eine begründete, befristete Zeile in `.trivyignore`, nicht das Abschalten.

```bash
gh api -X POST repos/rinats-png/dienstplaner/rulesets --input - <<'JSON'
{
  "name": "integration-release-v4",
  "target": "branch",
  "enforcement": "active",
  "bypass_actors": [],
  "conditions": { "ref_name": { "include": ["refs/heads/integration/release-v4"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0, "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": true, "require_last_push_approval": false,
        "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
          { "context": "pruefen-a",        "integration_id": 15368 },
          { "context": "pruefen-b",        "integration_id": 15368 },
          { "context": "pruefen-c",        "integration_id": 15368 },
          { "context": "browser-abnahme",  "integration_id": 15368 },
          { "context": "abhaengigkeiten",  "integration_id": 15368 },
          { "context": "geheimnisse",      "integration_id": 15368 },
          { "context": "interne-pruefung", "integration_id": 15368 },
          { "context": "muster",           "integration_id": 15368 },
          { "context": "bild-scan",        "integration_id": 15368 },
          { "context": "caddy-vorlage",    "integration_id": 15368 },
          { "context": "shellcheck",       "integration_id": 15368 },
          { "context": "compose",          "integration_id": 15368 },
          { "context": "skripte",          "integration_id": 15368 } ] } }
  ]
}
JSON
```
(Schemafehler meldet `gh` sofort; dann ist nichts gesetzt.)

Claude braucht hier: **PRs mergen** (`gh pr merge --merge --match-head-commit <SHA>`), Branches der PRs pushen,
Checks lesen. Claude braucht **nicht**: direkten Push auf `integration/release-v4`. Danach sind direkte Pushes dort
nicht mehr möglich, auch nicht für den Inhaber. Vorher prüfen, dass kein Skript direkt dorthin pusht (die
SSOT-Werkzeuge schreiben auf PR-Branches).

## 5. main
| Einstellung | Wert |
|---|---|
| Ruleset-Name | `main-schutz` (live: `CENTRIC-main-protection` und `CENTRIC-main-operator-update`, Abschnitt 0a) |
| Target | *Include by pattern* `main` |
| Restrict deletions / Block force pushes | an / an |
| Require a pull request | an. Freigaben: 0, oder 1 mit Bypass nur für Administratoren im Modus *pull request* (`bypass_actors`: `RepositoryRole` Administrator, `bypass_mode: pull_request`), damit der Inhaber die eigene Änderung mergen kann |
| Require status checks | Zielform wie in 4, dieselbe Liste (live nicht gesetzt) |
| Code-Owner-Review | an (`require_code_owner_review: true`, E14) |
| Regel `update` | an, in einem eigenen Ruleset (live: `CENTRIC-main-operator-update`); E14 und WH8 verlangen sie als Merge-Sperre für das Maschinenkonto. Ein Bypass dafür ist nur im Modus *pull request* für Administratoren vorgesehen; ob und wie er gesetzt ist, ist für das Maschinenkonto nicht lesbar |
| Bypass-Liste | leer oder nur der genannte Admin-Eintrag im Modus *pull request* (live nicht lesbar) |

Claude merkt **nie** nach `main` (verbindliche Vorgabe). Claude braucht hier kein Recht außer Lesen. Ältere
Empfehlung für `main` und `integration/centric-complete`: `docs/BRANCH-SCHUTZ.md` (klassischer Schutz). Ihre
Check-Liste ist nach #514 auf denselben Stand gezogen (`pruefen-a/-b/-c`, `browser-abnahme`, `interne-pruefung`);
diese Datei hat Vorrang, wo sie abweicht. Wer ein älteres JSON mit dem Check `pruefen` setzt, lässt jeden PR
dauerhaft auf einen Check warten, den es nicht mehr gibt.

## 6. Gefahrlos testen (nie gegen die echten Branches)
Wegwerf-Branches unter `schutztest/`. Ein Fehlschlag kann nichts zerstören.

1. **Force-Push und Löschen (Form der Lease/Integration):** Zweites Ruleset `schutztest-force`, Target
   `schutztest/*`, Regeln `deletion` und `non_fast_forward`, Bypass leer.
   ```bash
   git push origin HEAD:refs/heads/schutztest/probe                    # anlegen: erlaubt
   git commit --allow-empty -m probe && git push origin HEAD:refs/heads/schutztest/probe   # vorwärts: erlaubt
   git push --force origin HEAD~1:refs/heads/schutztest/probe          # erwartet: abgelehnt (GH013)
   git push origin :refs/heads/schutztest/probe                        # erwartet: abgelehnt (GH013)
   ```
2. **PR-Pflicht und Checks (Form der Integration/main):** Drittes Ruleset `schutztest-pr`, Target `schutztest-pr/*`,
   Regeln `pull_request` (0 Freigaben) und `required_status_checks` mit `pruefen-a`.
   `git push origin HEAD:refs/heads/schutztest-pr/probe` **erwartet: abgelehnt** (Änderung nur per Pull Request).
3. **Aufräumen:** beide Test-Rulesets auf *Disabled* stellen, Branches löschen
   (`git push origin :refs/heads/schutztest/probe`), Test-Rulesets löschen.
4. **Echte Rulesets belegen (lesend):** `node werkzeug/branchschutz-pruefen.mjs` muss alle drei Zeilen
   `GESCHUETZT` und Exit 0 zeigen.
5. **Integration funktional:** Der nächste reguläre PR nach der Einrichtung wird von Claude wie gewohnt mit grünem CI
   gemergt. Gelingt das, ist die PR-/Check-Regel richtig dimensioniert. Meldet GitHub einen fehlenden oder
   „erwarteten“ Check, stimmt die Check-Liste nicht (Abschnitt 4).

### 6a. Wirkungstest Code-Owner-Review (Zielform Integration, Testbranch `testschutz/ziel`)
Vorschlag, keine Einstellung. CODEOWNERS gilt nur Pfaden der Release-Kette (Quelle: `codeOwnerPfade` in `werkzeug/release-pruefung.mjs`, Gate E14 b). Der Betreiber legt `testschutz/ziel` (mit Kopie von `.github/CODEOWNERS`) an und wendet ein Test-Ruleset an: PR-Pflicht, `require_code_owner_review: true`, `required_approving_review_count: 0`, Pflicht-Check `pruefen-a`, Löschen/Force-Push gesperrt, Bypass leer. Ob GitHub Code-Owner-Review bei 0 Freigaben erzwingt, ist UNBEKANNT und wird mit Test 2 geklärt. Gemergt wird nur auf `testschutz/ziel`.

| Nr. | Test | Befehl (Beispiel) | Erwartet |
|---|---|---|---|
| 1 | Gewöhnlicher PR (Doku außerhalb der Pfade) | `gh pr create --base testschutz/ziel`, danach `gh pr merge --squash` nach grüner CI | ohne Betreiberfreigabe integrierbar |
| 2 | PR mit Kommentarzeile in `deploy/` oder `.github/CODEOWNERS` | wie 1; danach Freigabe durch `rinats-png` (Autor ≠ Inhaber) | ohne Freigabe NICHT integrierbar; mit Freigabe integrierbar |
| 3 | Maschinenkonto ändert Ruleset | `gh api -X PUT repos/rinats-png/dienstplaner/rulesets/<id>`, `-X DELETE` als `centric-dev-bot` | 403/404; kein Bypass |
| 4 | Änderung von `.github/CODEOWNERS` selbst | PR nur mit dieser Datei | unterliegt Test-2-Schutz (durch `/.github/`) |
| 5 | E14-Nachweis | `TZ=UTC npx vitest run pruefungen/release-pruefung.test.js --maxWorkers=1`; `node werkzeug/release-pruefung.mjs` (E14-Teil) | Pflichtpfade einzeln gedeckt, alle Regeln allein `@rinats-png` |
| 6 | Reine SSOT-Pflege (`docs/acc45/work-packages.json`, `STATUS.md`) | wie 1 | ohne Betreiberfreigabe integrierbar |

**Falls GitHub bei 0 Freigaben keine Code-Owner-Review erzwingt (Test 2 schlägt fehl):** kleinste sichere Alternative (nur Vorschlag): ein Pflicht-Check `release-pfade` als CI-Job, der bei Änderungen in den `codeOwnerPfade` ohne `APPROVED` des Inhabers (Autor ≠ Inhaber, letzter Kopf) rot wird; der Betreiber spielt ihn als Workflow-Patch ein. Eine Freigabezahl pro Pfad kennt GitHub nicht.

**Skript-Ernstprüfung (neu):** `pruefungen/release-skripte-ernst.test.js` (unter CODEOWNERS, Betreiber-Freigabe nötig, gewollt) liest die aus den Workflows aufgerufenen `npm run`-Skripte und wird rot, wenn ein Skript entwertet ist (`|| true`, `;`, `echo`, `exit`, `--passWithNoTests`, `--bail`, `-t`, geleerte Dateiliste, unbekannte Form) oder die Zahl der Testdateien unter die dort eingetragene Mindestzahl fällt (Erhöhung erlaubt). Zusätzlich stehen die Wächter `ci-abdeckung`, `ci-aufteilung`, `verdrahtung`, `sammelpruefung` unter CODEOWNERS. Das Restrisiko unten bleibt für `package.json` selbst: eine Skriptänderung allein macht den Test rot, sobald Form, Optionen (Weißliste, jedes Token streng klassifiziert; Anführungszeichen, `$`, `Datei:Zeile` verboten; `--import` nur mit der Datei aus der Positivliste im Test) oder Dateizahl verletzt sind; nur eine Änderung, die Skript UND Mindestzahl-Tabelle zugleich senkt, berührt den geschützten Test und braucht die Inhaber-Freigabe. Die `--import`-Datei `werkzeug/betreiber-faktor-vorlauf.mjs` (Vorlauf der `pruefung:*-http`-Skripte) steht unter CODEOWNERS. Erlaubte Argumentwörter bei node-Skripten (`--trocken`, `--pruefen`) sind ein bekanntes Restrisiko: im Bestand nutzt nur `pruefung:sammelpruefung` `--trocken` (das Werkzeug ist geschützt). Nicht erfasst (bekanntes Restrisiko, durch Betreibersicht und Review begrenzt): ausgehöhlte oder leere Testdateien (`it.skip`, leerer Inhalt), neue leere `werkzeug/*.mjs` und direkte `npx vitest`-Aufrufe in `betrieb-deploy.yml`, `lieferkette.yml`, `betrieb-sicherung.yml` (deren Tests, z. B. `deploy-skripte.test.js`, sind nicht geschützt).

**Restrisiko:** `package.json` (Test-Skripte), `server.mjs` und `server/lib/schalter.mjs` sind bewusst keine Owner-Pfade. Die Pflicht-Checks hängen an `.github/` (geschützt); ein ausgehöhltes Skript bliebe durch CI-Tests und Review begrenzt. Der Betreiber kann sie später aufnehmen (kostet Freigaben bei vielen PRs).

**Wirkung (Nachrechnung 2026-11-29 an den letzten 60 Merges in `integration/release-v4`):** 34 von 60 berührten einen CODEOWNERS-Pfad, überwiegend `docs/acc45/RELEASE-PROZESS.md`, und brauchen damit die Freigabe des Inhabers. Die frühere Angabe „5 von 40“ ist überholt. Folge: deutlich mehr Inhaber-Freigaben; jeder weitere Push verwirft die Freigabe (`dismiss_stale_reviews_on_push: true`).

**CODEOWNERS auf main:** GitHub bewertet einen Release-PR `integration/release-v4` nach `main` gegen die CODEOWNERS des Zielbranches `main`. Dort liegt aktuell keine Datei. **Entschieden 2026-11-30 (Weg C):** kein eigener Vorab-PR (#658 geparkt); `.github/CODEOWNERS` kommen zusammen mit dem ersten Release-PR (`release/rc-v4-r1` nach `main`) nach `main`. Wirkung: Beim Erstwechsel erzwingt GitHub beim Release-PR selbst **keine** Code-Owner-Freigabe (die Datei fehlt auf `main`, solange er offen ist). `main` verlangt live 1 Freigabe und die Freigabe des letzten Pushs (Abschnitt 0a); der rc-PR braucht also trotzdem eine Freigabe, nur eben nicht als Code-Owner-Freigabe. Die Bypass-Listen sind für das Maschinenkonto nicht lesbar und damit nicht belegt. Den Vier-Augen-Schritt ersetzen die unabhängige Prüfung und die ausdrückliche Betreiberfreigabe des **exakten Release-Kopfs** (voller SHA) vor dem Merge: Das ist **Verfahren, nicht technisch erzwungen**. Die SHA-Bindung (`gh pr merge <pr> --merge --match-head-commit <sha>`) bindet nur den Kopf-SHA; sie erzwingt weder Prüfung noch Freigabe. Kein Admin-Override, keine Abschwächung von Ruleset oder CI. Der PR der Freigabedatei und der Listen-PR folgen erst nach dem rc-Merge; ab dann wirkt `CODEOWNERS` auf `main`: GitHub wertet die `CODEOWNERS` des Zielbranches aus. Das Gate E14 liest die Datei dagegen aus dem Kandidaten-Baum. Ablauf: [BETREIBER-ANLEITUNG-ERSTRELEASE.md](BETREIBER-ANLEITUNG-ERSTRELEASE.md) 5.2, 7.1, 7.2, OF-6.

## 7. Lease nicht blockieren
Vor dem Setzen: `node werkzeug/koordination.mjs status` (Halter und Epoche notieren). **Nach** dem Setzen von
`koordination-lease`, mit dem echten Halter:
```bash
node werkzeug/koordination.mjs erneuern --halter <Halter> --epoche <Epoche>     # erwartet: OK
node werkzeug/koordination.mjs pruefen  --halter <Halter> --epoche <Epoche>     # erwartet: Exit 0
```
`erneuern` ist ein normaler Push ohne Force auf den echten Lease-Branch und beweist, dass die Regeln die
Lease-Verwaltung nicht blockieren. Er ändert nur `erneuert_am` und `gueltig_bis` des Halters.
Blockieren würden nur: Pull-Request-Pflicht, Statuscheck-Pflicht, Signaturpflicht, *Restrict updates* oder ein
Eintrag, der Pushes auf bestimmte Personen einschränkt, jeweils auf `koordination/lease`. Keine davon setzen.

**Notausstieg** (ändert nur die Regel, nie Daten): Ruleset-ID mit
`gh api repos/rinats-png/dienstplaner/rulesets --jq '.[] | {id,name,enforcement}'` lesen, dann
`gh api -X PUT repos/rinats-png/dienstplaner/rulesets/<id> -f enforcement=disabled`. Danach Ursache klären und
wieder auf `active` stellen.

## 8. Eintrag des Betreibers
- Rulesets gesetzt: `CENTRIC-main-protection` (28069917), `CENTRIC-integration-protection` (28416842), `CENTRIC-main-operator-update` (28417099) laut Abschnitt 0a (lesend belegt 2026-11-30); `koordination-lease`: _offen_
- `branchschutz-pruefen` Exit: 1 (2026-11-30, nur wegen `koordination/lease` ohne Ruleset; Soll für `main`, `integration/release-v4` und Umgebung `produktion` erfüllt; Bypass-Listen nicht lesbar)
- Wirkungstest (Abschnitt 6, Schritte 1 und 2) bestanden: _offen_
- Lease-Erneuerung nach Setzen (Abschnitt 7) OK: _offen_
- Claude-Zugang ohne Administratorrecht eingerichtet: _offen_ (Entscheidung)

## 9. Bis dahin gilt
- Die Lease schützt nur kooperativ (versehentliche Doppel-Schreiber), nicht gegen Überschreiben des Branches.
- Ein gelöschter Lease-Branch zählt als „keine Lease“, die Epoche beginnt wieder bei 1. Koordinatoren arbeiten
  nach einem unerklärten Epochensprung nach unten nicht weiter, bis der Zustand geklärt ist.
- Kein Merge nach `main`, kein produktives Deployment ohne Betreiberfreigabe, keine Änderung von
  GitHub-Berechtigungen durch Claude.
