#!/usr/bin/env bash
# =====================================================================
#  betreiberpaket.sh — Modell C: EIN Betreiberpaket (einmalig)
#
#  VORBEREITET. Führt NUR der Betreiber aus, auf seinem Rechner, mit
#  seiner eigenen gh-Anmeldung (Inhaber, Scope „workflow“) und seinem
#  eigenen SSH-Zugang zum Server. Claude führt es nie aus.
#
#    bash deploy/vorab/betreiberpaket.sh --ziel admin@<host> --kopf <PR-Kopf> --trocken
#    bash deploy/vorab/betreiberpaket.sh --ziel admin@<host> --kopf <PR-Kopf>
#
#  --kopf ist der 40-stellige Kopf des PR acc45/modell-c-vorbereitung,
#  den der Betreiber geprüft hat; weicht der PR davon ab, bricht das Paket
#  ab. --trocken liest nur (Anmeldung, PR, Klon, git apply --check,
#  Soll-Prüfung) und zeigt jeden schreibenden Schritt, ohne ihn auszuführen.
#
#  Schritte (jeder prüft vorher/nachher; idempotent, wo möglich):
#    P-0 Erstwechsel-Erklärung (JA)
#    P-1 Workflow-Patch + CODEOWNERS-Zusatz + Erklärung als EIN Commit des
#        Betreibers auf den PR-Zweig (braucht den workflow-Scope)
#    P-2 CI abwarten, PR am neuen Kopf freigeben und mergen (--match-head-commit)
#    P-3 GitHub: Umgebung vorveroeffentlichung (kein Prüfer, nur
#        integration/release-v4), Variable, Secrets (Schlüssel V neu,
#        Host-Schlüssel gegen den Server abgeglichen); Soll-Prüfung
#    P-4 Server über den eigenen Zugang: Klon am Merge-Commit, Prüfsummen,
#        sudo einrichten.sh (Phase = kunde), Schlüsselzeile V; Selbsttest
#        „Entzug wirkt“ (Exit 9)
#    P-5 Phase vorveroeffentlichung setzen; Selbsttest (Trockenlauf, Shell abgewiesen)
#    P-6 Actions-Einstellungen: Workflow-Rechte read, Actions dürfen keine PRs freigeben
#    P-7 Erlaubnis für die Bot-Wirkungstests T-C9/T-C10 (JA)
#
#  Protokoll (ohne Werte): ./modell-c-paket-<UTC>.log
#  Rückgabe: 0 · 2 Aufruf/Voraussetzung · 4 Prüfung gescheitert · 5 Selbsttest gescheitert
# =====================================================================
set -euo pipefail

REPO="rinats-png/dienstplaner"
BETREIBER="rinats-png"
PR_ZWEIG="acc45/modell-c-vorbereitung"
BASIS="integration/release-v4"
UMGEBUNG="vorveroeffentlichung"
KANDIDAT="cd8a8fe25a3a62758d0124c27d54fccc5d942794"
FORCED='restrict,command="/usr/local/lib/centric/vorab/vorab-ausliefern.sh --ssh"'

fehler() { printf 'FEHLER: %s\n' "$*" >&2; }
hinweis() { printf '%s\n' "$*"; }
abbruch() { local c="$1"; shift; fehler "$*"; fehler "Paket angehalten. Bereits erledigte Schritte bleiben; erneuter Lauf setzt fort (idempotent)."; exit "$c"; }

trocken=0 ziel="" kopf=""
while (($#)); do
  case "$1" in
    --trocken) trocken=1; shift ;;
    --ziel) [[ $# -ge 2 ]] || abbruch 2 "--ziel braucht admin@<host>"; ziel="$2"; shift 2 ;;
    --kopf) [[ $# -ge 2 ]] || abbruch 2 "--kopf braucht den PR-Kopf"; kopf="$2"; shift 2 ;;
    *) abbruch 2 "unbekanntes Argument: $1" ;;
  esac
done
[[ "$ziel" =~ ^([a-z_][a-z0-9_-]{0,31})@([A-Za-z0-9.-]+)$ ]] || abbruch 2 "--ziel muss <benutzer>@<host> sein"
benutzer="${BASH_REMATCH[1]}" host="${BASH_REMATCH[2]}"
[[ "$kopf" =~ ^[0-9a-f]{40}$ ]] || abbruch 2 "--kopf muss der volle PR-Kopf (40 hex) sein"

protokoll="$PWD/modell-c-paket-$(date -u +%Y%m%dT%H%M%SZ).log"
((trocken)) || exec > >(tee -a "$protokoll") 2>&1

# Schreibende Schritte nur über tun: im Trockenlauf nur anzeigen.
tun() {
  # Anzeige auf stderr: eine Umleitung der Ausgabe des Befehls (>/dev/null) verschluckt sie nicht.
  if ((trocken)); then printf 'WÜRDE:  %s\n' "$*" >&2; return 0; fi
  printf 'AUS:    %s\n' "$*" >&2; "$@"
}
ja() { # $1 Frage
  ((trocken)) && { hinweis "(Trockenlauf: Rückfrage „$1“ übersprungen)"; return 0; }
  local a; read -r -p "$1 — zum Bestätigen JA tippen: " a </dev/tty
  [[ "$a" == "JA" ]] || abbruch 2 "nicht bestätigt"
}

# --- Voraussetzungen ----------------------------------------------------------
for w in gh git ssh ssh-keygen ssh-keyscan sha256sum node; do command -v "$w" >/dev/null 2>&1 || abbruch 2 "$w fehlt"; done
login="$(gh api user -q .login 2>/dev/null || true)"
[[ "$login" == "$BETREIBER" ]] || abbruch 2 "gh ist nicht als $BETREIBER angemeldet (sondern '${login:-keiner}'). Das Paket gehört dem Inhaber, nicht dem Bot."
gh auth status 2>&1 | grep -F "'workflow'" >/dev/null || abbruch 2 "gh-Anmeldung ohne Scope workflow: gh auth refresh -s workflow"
pr="$(gh pr list --repo "$REPO" --head "$PR_ZWEIG" --state open --json number,headRefOid,baseRefName \
  -q '.[0] | "\(.number) \(.headRefOid) \(.baseRefName)"')" || abbruch 4 "PR nicht lesbar"
read -r nr pr_kopf pr_basis <<<"$pr"
[[ "$nr" =~ ^[0-9]+$ && "$pr_basis" == "$BASIS" ]] || abbruch 4 "kein offener PR $PR_ZWEIG → $BASIS"
[[ "$pr_kopf" == "$kopf" ]] || abbruch 4 "PR-Kopf $pr_kopf ≠ geprüfter Kopf $kopf — erst den neuen Kopf prüfen"
hinweis "PR #$nr, Kopf $kopf (= geprüft), Basis $BASIS"

arbeit="$(mktemp -d "${TMPDIR:-/tmp}/modell-c-paket.XXXXXX")"
aufraeumen() {
  if [[ -f "$arbeit/centric-vorab" ]]; then
    command -v shred >/dev/null 2>&1 && shred -u "$arbeit/centric-vorab" 2>/dev/null || rm -f "$arbeit/centric-vorab"
  fi
  rm -rf "$arbeit"
}
trap aufraeumen EXIT
gh repo clone "$REPO" "$arbeit/repo" -- --quiet --branch "$PR_ZWEIG" >/dev/null 2>&1 || abbruch 4 "Klon scheiterte"
cd "$arbeit/repo"
[[ "$(git rev-parse HEAD)" == "$kopf" ]] || abbruch 4 "Klon steht nicht auf $kopf"
hinweis "Prüfsumme dieses Pakets im PR-Stand: $(sha256sum deploy/vorab/betreiberpaket.sh | cut -d' ' -f1)"
PATCH="docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.patch"
ZUSATZ="docs/acc45/workflow-patches/modell-c/codeowners-zusatz.txt"
ERKLAERUNG="docs/acc45/releases/v4-r1.vorab-erklaerung.md"
uebernommen=0
[[ -f .github/workflows/vorveroeffentlichung.yml ]] && uebernommen=1
((uebernommen)) || git apply --check "$PATCH" || abbruch 4 "Workflow-Patch passt nicht"

hinweis "== Soll-Prüfung vorher (erwartet: Umgebung fehlt) =="
node werkzeug/modell-c-soll.mjs || true

# --- P-0 Erstwechsel-Erklärung --------------------------------------------------
erklaerung="Erstwechsel v4-r1 in der Vorveroeffentlichungsphase: Kandidat $KANDIDAT (PR #717, unveraendert) ist freigegeben (Allowlist docs/acc45/releases/vorab-quellen.txt).
Pfad 0: Dienst anhalten, data/ und zustand/ datiert beiseitelegen (nur synthetische Testdaten, nichts geloescht), leer neu anlegen (Schritt P-4b).
Rueckweg: Sicherung vor jedem Wechsel (deploy.sh) und R0; kein Ruecksprung auf gesperrte Staende.
G1-G10, Freigabedatei und T0-Pflichten N0-N3 gelten fuer den Kundenbetrieb (Phase kunde) und werden vor dessen Beginn erfuellt."
hinweis "== P-0 Erstwechsel-Erklärung =="; hinweis "$erklaerung"
ja "Erklärung P-0"

# --- P-1 ein Commit des Betreibers auf den PR-Zweig ----------------------------
hinweis "== P-1 Workflow, CODEOWNERS-Zusatz, Erklärung =="
if ((uebernommen)); then hinweis "Workflow bereits im Zweig"; else tun git apply "$PATCH"; fi
grep -qF "/werkzeug/modell-c-*.mjs" .github/CODEOWNERS || { ((trocken)) && hinweis "WÜRDE:  CODEOWNERS-Zusatz anhängen" || cat "$ZUSATZ" >>.github/CODEOWNERS; }
if [[ ! -f "$ERKLAERUNG" ]]; then
  if ((trocken)); then hinweis "WÜRDE:  $ERKLAERUNG schreiben"; else
    printf '# Erklärung des Betreibers (Modell C, P-0)\n\nDatum (UTC): %s · Paket-Kopf: %s\n\n%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$kopf" "$erklaerung" >"$ERKLAERUNG"
  fi
fi
if ((!trocken)) && [[ -n "$(git status --porcelain)" ]]; then
  git add .github/workflows/vorveroeffentlichung.yml .github/CODEOWNERS "$ERKLAERUNG"
  [[ -z "$(git status --porcelain | grep -v '^[AM]  \(.github/workflows/vorveroeffentlichung.yml\|.github/CODEOWNERS\|docs/acc45/releases/v4-r1.vorab-erklaerung.md\)$' || true)" ]] ||
    abbruch 4 "unerwartete Änderungen im Klon"
  tun git commit -q -m "Modell C: Workflow vorveroeffentlichung.yml, CODEOWNERS-Zusatz, Erklaerung P-0 (Betreiber)"
  tun git push -q origin "HEAD:$PR_ZWEIG"
fi
neu="$(git rev-parse HEAD)"

# --- P-2 CI, Freigabe, Merge --------------------------------------------------------
hinweis "== P-2 PR #$nr am Kopf $neu =="
ci_abwarten() { # Checks erscheinen erst kurz nach dem Push
  local i
  for i in $(seq 1 30); do gh pr checks "$nr" --repo "$REPO" >/dev/null 2>&1 && break; sleep 10; done
  gh pr checks "$nr" --repo "$REPO" --watch --fail-fast
}
tun ci_abwarten
tun gh pr review "$nr" --repo "$REPO" --approve --body "Betreiberpaket Modell C: geprüft am Kopf $kopf, eigener Commit $neu."
tun gh pr merge "$nr" --repo "$REPO" --merge --match-head-commit "$neu"
merge="<merge-commit>"
if ((!trocken)); then
  merge="$(gh pr view "$nr" --repo "$REPO" --json mergeCommit -q .mergeCommit.oid)"
  [[ "$merge" =~ ^[0-9a-f]{40}$ ]] || abbruch 4 "Merge-Commit nicht lesbar"
  git fetch -q origin "$merge" && git checkout -q --detach "$merge"
  # Die Server-Skripte am Merge-Commit müssen genau die geprüften des Kopfs sein.
  git diff --quiet "$kopf" "$merge" -- deploy/vorab deploy/website docs/acc45/releases/vorab-quellen.txt ||
    abbruch 4 "deploy/vorab, deploy/website oder die Allowlist weichen zwischen geprüftem Kopf und Merge-Commit ab"
fi
sha_einr="$(sha256sum deploy/vorab/einrichten.sh | cut -d' ' -f1)"
sha_man="$(sha256sum deploy/vorab/MANIFEST.sha256 | cut -d' ' -f1)"

# --- P-3 GitHub-Umgebung -------------------------------------------------------------
hinweis "== P-3 Umgebung $UMGEBUNG =="
umg="repos/$REPO/environments/$UMGEBUNG"
printf '%s' '{"wait_timer":0,"reviewers":[],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' >"$arbeit/umgebung.json"
tun gh api -X PUT "$umg" --input "$arbeit/umgebung.json" >/dev/null
if ! gh api "$umg/deployment-branch-policies" -q '.branch_policies[].name' 2>/dev/null | grep -Fx -- "$BASIS" >/dev/null; then
  tun gh api -X POST "$umg/deployment-branch-policies" -f name="$BASIS" -f type=branch >/dev/null
fi
tun gh variable set VORAB_USER --env "$UMGEBUNG" --repo "$REPO" --body "$benutzer"
tun ssh-keygen -q -t ed25519 -N '' -C centric-vorab -f "$arbeit/centric-vorab"
if ((trocken)); then
  hinweis "WÜRDE:  ssh-keyscan $host und Fingerabdruck mit dem Server abgleichen (über $ziel)"
else
  ssh-keyscan -t ed25519 "$host" 2>/dev/null >"$arbeit/known_hosts" || abbruch 4 "ssh-keyscan scheiterte"
  fp_scan="$(ssh-keygen -lf "$arbeit/known_hosts" | awk '{print $2}')"
  fp_server="$(ssh "$ziel" 'ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub' | awk '{print $2}')"
  [[ -n "$fp_scan" && "$fp_scan" == "$fp_server" ]] || abbruch 4 "Host-Schlüssel: Scan $fp_scan ≠ Server $fp_server"
  hinweis "Host-Schlüssel abgeglichen: $fp_scan"
fi
tun gh secret set VORAB_HOST --env "$UMGEBUNG" --repo "$REPO" --body "$host"
if ((!trocken)); then
  gh secret set VORAB_SSH_KEY --env "$UMGEBUNG" --repo "$REPO" <"$arbeit/centric-vorab"
  gh secret set VORAB_KNOWN_HOSTS --env "$UMGEBUNG" --repo "$REPO" <"$arbeit/known_hosts"
  hinweis "Zugangswert der App (64 hex, aus dem Passwortmanager) für VORAB_APP_ZUGANG:"
  gh secret set VORAB_APP_ZUGANG --env "$UMGEBUNG" --repo "$REPO"
else
  hinweis "WÜRDE:  gh secret set VORAB_SSH_KEY / VORAB_KNOWN_HOSTS (aus Dateien) / VORAB_APP_ZUGANG (Eingabe)"
fi
hinweis "== Soll-Prüfung nachher (erwartet Exit 0; Werkzeug aus dem geprüften Kopf) =="
if ((!trocken)); then
  git show "$kopf:werkzeug/modell-c-soll.mjs" >"$arbeit/modell-c-soll.mjs"
  node "$arbeit/modell-c-soll.mjs" || abbruch 4 "Soll nach P-3 nicht erfüllt"   # im Klon: gh kennt das Repository
fi

# --- P-4 Server: Einrichtung, Schlüsselzeile, Selbsttest „Entzug wirkt“ ------------------
hinweis "== P-4 Server $ziel =="
pub="$(cat "$arbeit/centric-vorab.pub" 2>/dev/null || echo "ssh-ed25519 <neu> centric-vorab")"
zeile="$FORCED $pub"
{
  printf 'set -euo pipefail\n'
  printf 'merge=%q; sha_einr=%q; sha_man=%q; zeile=%q\n' "$merge" "$sha_einr" "$sha_man" "$zeile"
  cat <<'FERN'
q="$HOME/centric-quelle-modell-c-${merge:0:12}"
[[ -d "$q/.git" ]] || git clone -q https://github.com/rinats-png/dienstplaner.git "$q"
git -C "$q" fetch -q origin "$merge" && git -C "$q" checkout -q --detach "$merge"
[[ "$(sha256sum "$q/deploy/vorab/einrichten.sh" | cut -d' ' -f1)" == "$sha_einr" ]] || { echo "Prüfsumme einrichten.sh weicht ab"; exit 4; }
[[ "$(sha256sum "$q/deploy/vorab/MANIFEST.sha256" | cut -d' ' -f1)" == "$sha_man" ]] || { echo "Prüfsumme MANIFEST weicht ab"; exit 4; }
# Prüfzeile (nur lesen): darf der Betriebsbenutzer Docker ohne sudo bedienen (deploy.sh, P-4b)?
id -nG | grep -w docker >/dev/null || { echo "$(id -un) ist nicht in der Gruppe docker — docker compose ohne sudo nicht möglich"; exit 5; }
docker ps >/dev/null || { echo "docker ps scheitert"; exit 5; }
sudo bash "$q/deploy/vorab/einrichten.sh" --quelle "$q"
# Zugangswert der App (root, 0600) für die Website-Gegenprobe; Eingabe verdeckt, nie ausgegeben.
read -r -s -p "Zugangswert der App (64 hex) für /etc/centric/app-zugang: " wert </dev/tty; echo
[[ "$wert" =~ ^[0-9a-f]{64}$ ]] || { echo "Zugangswert ungültig"; exit 4; }
printf '%s\n' "$wert" | sudo install -o root -g root -m 600 /dev/stdin /etc/centric/app-zugang
unset wert
# Schlüsselzeile: alte centric-vorab-Zeilen entfernen, genau eine neue (C-4).
umask 077; mkdir -p "$HOME/.ssh"; touch "$HOME/.ssh/authorized_keys"
grep -v ' centric-vorab$' "$HOME/.ssh/authorized_keys" >"$HOME/.ssh/authorized_keys.neu" || true
printf '%s\n' "$zeile" >>"$HOME/.ssh/authorized_keys.neu"
mv -f "$HOME/.ssh/authorized_keys.neu" "$HOME/.ssh/authorized_keys"
echo "P-4 am Server erledigt"
FERN
} >"$arbeit/p4.sh"
tun ssh "$ziel" "cat > ~/.modell-c-p4.sh" <"$arbeit/p4.sh"
tun ssh -t "$ziel" "bash ~/.modell-c-p4.sh && rm -f ~/.modell-c-p4.sh"

v() { ssh -i "$arbeit/centric-vorab" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$arbeit/known_hosts" -o BatchMode=yes "$ziel" "$1"; }
NULL="sha256:$(printf '0%.0s' $(seq 1 64)) $(printf '0%.0s' $(seq 1 40))"
if ((!trocken)); then
  v phase | grep -F "ENTZOGEN" >/dev/null || abbruch 5 "Selbsttest: Phase sollte nach der Einrichtung entzogen (kunde) sein"
  rc=0; v "app $NULL" >/dev/null 2>&1 || rc=$?
  ((rc == 9)) || abbruch 5 "Selbsttest Entzug: erwartet Exit 9, erhalten $rc"
  hinweis "Selbsttest: Phase kunde ⇒ Exit 9 (Entzug wirkt)"
else hinweis "WÜRDE:  Selbsttest mit Schlüssel V: phase ⇒ ENTZOGEN, app <0…0> ⇒ Exit 9"; fi

# --- P-4b Pfad 0: Dienst anhalten, Daten datiert beiseitelegen, leer neu anlegen ------------
hinweis "== P-4b Pfad 0 (nur synthetische Testdaten; nichts wird gelöscht) =="
ja "Pfad 0: centric-dp-web anhalten, data/ und zustand/ datiert beiseitelegen und leer neu anlegen"
pfad0='set -euo pipefail
cd /opt/apps/centric-dienstplanung
s="$(date -u +%Y%m%dT%H%M%SZ)"
docker compose stop centric-dp-web
for d in data zustand; do
  if [[ -d "$d" ]]; then sudo mv "$d" "$d.pfad0-$s"; fi
  sudo install -d -m 700 -o 1000 -g 1000 "$d"
done
printf "%s betreiberpaket pfad0 data,zustand beiseite: *.pfad0-%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$s" >>betrieb-protokoll.log
[[ -z "$(ls -A data)" && "$(stat -c %u data)" == 1000 && "$(stat -c %u zustand)" == 1000 ]] || { echo "Pfad 0 nicht wie erwartet"; exit 5; }
echo "Pfad 0 erledigt: data.pfad0-$s, zustand.pfad0-$s"'
tun ssh -t "$ziel" "bash -c $(printf '%q' "$pfad0")"

# --- P-5 Phase setzen, Selbsttest ---------------------------------------------------------
hinweis "== P-5 Phase vorveroeffentlichung =="
ja "Autonome Auslieferung für die Vorveröffentlichungsphase einschalten (Phase vorveroeffentlichung)"
tun ssh -t "$ziel" "echo vorveroeffentlichung | sudo tee /etc/centric/phase >/dev/null"
if ((!trocken)); then
  v phase | grep -F "erlaubt" >/dev/null || abbruch 5 "Selbsttest: Phase nicht erlaubt"
  rc=0; v "app $NULL --trocken" >/dev/null 2>&1 || rc=$?
  ((rc == 0)) || abbruch 5 "Selbsttest Trockenlauf: erwartet 0, erhalten $rc"
  rc=0; v "bash" >/dev/null 2>&1 || rc=$?
  ((rc == 2)) || abbruch 5 "Selbsttest Shell: erwartet Abweisung (2), erhalten $rc"
  hinweis "Selbsttest: Trockenlauf 0, Shell abgewiesen"
fi

# --- P-6 Actions-Einstellungen ----------------------------------------------------------------
hinweis "== P-6 Actions-Einstellungen =="
gh api "repos/$REPO/actions/permissions/workflow" -q '"Workflow-Rechte: \(.default_workflow_permissions), Actions dürfen PRs freigeben: \(.can_approve_pull_request_reviews)"' || true
tun gh api -X PUT "repos/$REPO/actions/permissions/workflow" -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false

# --- P-7 Erlaubnis Wirkungstests --------------------------------------------------------------
hinweis "== P-7 Erlaubnis für T-C9/T-C10 (je ein Schreibversuch des Bots auf Umgebungswerte; Erfolg = Befund, sofort zurück) =="
ja "Erlaubnis T-C9/T-C10"
((trocken)) || hinweis "ERLAUBNIS T-C9/T-C10 erteilt $(date -u +%Y-%m-%dT%H:%M:%SZ)"

hinweis "FERTIG. Merge-Commit $merge. Claude weist nach: node werkzeug/modell-c-pruefen.mjs (danach erste Lieferung $KANDIDAT)."
hinweis "Rückweg jederzeit: ssh $ziel 'echo kunde | sudo tee /etc/centric/phase'  ·  Schlüsselzeile centric-vorab entfernen  ·  gh api -X DELETE $umg"
((trocken)) || hinweis "Protokoll: $protokoll"
