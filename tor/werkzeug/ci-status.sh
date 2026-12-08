#!/bin/bash
# =====================================================================
#  ci-status.sh <eigentümer/repository> <commit> — sind die Pflicht-Checks dieses Commits grün? (E-DEPLOY-1a, N-3)
#  Für die Workflows des Tors (Job ohne Geheimnisse). Nur lesend über die API (gh, Token mit checks: read und actions: read).
#  Jeder Pflicht-Check muss mindestens einen Lauf der GitHub-Actions-App aus einem push auf main haben (N-6: Läufe aus
#  Pull Requests hängen am selben Commit und könnten einen fehlenden Check nachliefern), und JEDER Lauf dieses Namens
#  (filter=all, auch wiederholte) muss completed/success sein. Ein Lauf eines anderen Werkzeugs zählt nicht.
#  Ausgabe: genau eine Zeile aus festen Wörtern: „CI gruen checks=<n>“, „CI fehlt <name>“, „CI nicht-gruen <name>“,
#  „CI fehler api“. Rückgabe: 0 grün · 1 fehlt oder nicht grün · 2 Aufruf oder API nicht lesbar.
#  Die Liste ist die von KONFIG_STANDARD.pflichtChecks (werkzeug/release-pruefung.mjs); ein Test hält beide gleich.
# =====================================================================
# „A && B || abbrechen“ ist gewollt (der Abbruch endet immer).
# shellcheck disable=SC2015
set -uo pipefail
export LC_ALL=C
PFLICHT=(pruefen-a pruefen-b pruefen-c browser-abnahme abhaengigkeiten geheimnisse interne-pruefung muster
  shellcheck compose caddy-vorlage skripte bild-scan wcag-matrix)
ACTIONS_APP=15368
(($# == 2)) && [[ "$1" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ && "$2" =~ ^[0-9a-f]{40}$ ]] || { echo "CI fehler aufruf"; exit 2; }
# Check-Suites der Workflow-Läufe, die ein push auf main für genau diesen Commit ausgelöst hat.
suites="$(gh api --paginate "repos/$1/actions/runs?head_sha=$2&event=push&branch=main&per_page=100" \
  --jq ".workflow_runs[] | select(.head_sha == \"$2\" and .event == \"push\" and .head_branch == \"main\") | .check_suite_id" 2>/dev/null)" ||
  { echo "CI fehler api"; exit 2; }
roh="$(gh api --paginate "repos/$1/commits/$2/check-runs?per_page=100&filter=all" \
  --jq '.check_runs[] | [.name, (.app.id | tostring), .status, (.conclusion // "-"), (.check_suite.id // 0 | tostring)] | @tsv' 2>/dev/null)" ||
  { echo "CI fehler api"; exit 2; }
for n in "${PFLICHT[@]}"; do
  laeufe=0
  while IFS=$'\t' read -r name app status ergebnis suite; do
    [[ "$name" == "$n" && "$app" == "$ACTIONS_APP" ]] || continue
    [[ "$status" == completed && "$ergebnis" == success ]] || { echo "CI nicht-gruen $n"; exit 1; }
    # Fehlschläge zählen aus jedem Lauf; als Nachweis zählt nur ein Lauf aus dem push auf main.
    [[ ! "$suite" =~ ^[1-9][0-9]*$ ]] || ! grep -qxF -- "$suite" <<<"$suites" || laeufe=$((laeufe + 1))
  done <<<"$roh"
  ((laeufe > 0)) || { echo "CI fehlt $n"; exit 1; }
done
echo "CI gruen checks=${#PFLICHT[@]}"
