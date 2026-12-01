# Modell C — Workflow `vorveroeffentlichung.yml` (nur Text)

**Status:** vorbereitet, **nicht** übernommen. Claude ändert keine Datei unter `.github/workflows/` (kein `workflow`-Scope).
**Der Betreiber übernimmt** die Datei als eigenen PR gegen `integration/release-v4` (Betreiberhandlung G-2,
[BETREIBERHANDLUNGEN.md](../../modell-c/BETREIBERHANDLUNGEN.md)). Wirksam wird sie erst mit der Umgebung
`vorveroeffentlichung`, der Einrichtung am Server, der Phase `vorveroeffentlichung` und der Erklärung „Modell C aktiv“.

| Datei | Inhalt |
|---|---|
| `vorveroeffentlichung.patch` | Unified Diff (neue Datei `.github/workflows/vorveroeffentlichung.yml`), anwendbar mit `git apply` |
| `vorveroeffentlichung.yml.txt` | dieselbe Datei vollständig (Endung `.txt`, damit nichts sie als Workflow liest) |
| [TESTPLAN.md](TESTPLAN.md) | Läufe nach der Übernahme |
| [RUECKBAU.md](RUECKBAU.md) | Rückbau und Entzug der Autonomie |

Geprüft bei jedem CI-Lauf durch `pruefungen/modell-c-workflow.test.js` (über `npm run pruefung:staging-o2`).

## Aufbau

| Job | Bedingung | Rechte | Umgebung | Inhalt |
|---|---|---|---|---|
| `pruefung`, `sicherheit` | immer | wie aufgerufen | – | dasselbe Gate wie `deploy.yml` |
| `bild-vorab` | `inputs.bauen` und Ref = `integration/release-v4` | `contents: read`, `packages: write`, `checks: read` | – | Quelle `quelle_commit` (40 hex, enthalten in `integration/release-v4` oder `release/rc-*`), CI des Quell-Commits grün, Bau mit Label revision = Quelle (nachgeprüft), Rechteprüfung, Push (`vorab-<commit>`, kein `latest`) |
| `ausliefern-vorab` | Gate grün, Bau grün oder übersprungen, nur `integration/release-v4` | `contents: read` | `vorveroeffentlichung` | **kein Checkout, kein npm, kein `uses:`**; Eingaben nur über `env:`; schickt `phase`, dann `app sha256:<64> <commit> [--trocken]` (nur der im SELBEN Lauf gebaute Digest, kein frei wählbarer Digest) und/oder `website <64> [--trocken]` an das Forced Command `vorab-ausliefern.sh --ssh` |
| `smoke-vorab` | kein Trockenlauf, App ausgeliefert, nur `integration/release-v4` | `contents: read` | `vorveroeffentlichung` | nur `deploy/deploy-smoke.mjs` (sparse checkout), Außen-Smoke mit dem Zugangswert der geschlossenen Phase |

Namen in der Umgebung `vorveroeffentlichung` (bewusst andere als in `produktion`): Variable `VORAB_USER`; Secrets `VORAB_HOST`,
`VORAB_SSH_KEY`, `VORAB_KNOWN_HOSTS`, `VORAB_APP_ZUGANG`.

## Was der Workflow nicht kann

- keine Umgebung `produktion`, keine `DEPLOY_*`-Namen; kein `${{` in `run:`; keine Schreibrechte außer `bild-vorab`/`packages`;
  kein `id-token`; keine neue Action (gleiche SHAs wie `deploy.yml`); nur `workflow_dispatch`;
- am Server nichts außer den drei Befehlen des Forced Command — und auch die nur, solange `/etc/centric/phase`
  (root-eigen) `vorveroeffentlichung` enthält.

## Übernahme durch den Betreiber

```
git switch -c betreiber/workflow-vorveroeffentlichung origin/integration/release-v4
git apply --check docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.patch
git apply docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.patch
git add .github/workflows/vorveroeffentlichung.yml && git commit -m "Modell C: Workflow vorveroeffentlichung.yml"
```

Im PR darf nur `.github/workflows/vorveroeffentlichung.yml` stehen. Ob `workflow_dispatch` aus `integration/release-v4` ohne
Fassung auf `main` startet, belegt T-C0; falls nicht, kommt die Datei mit dem nächsten rc-PR nach `main`.
