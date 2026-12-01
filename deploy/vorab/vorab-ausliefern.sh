#!/usr/bin/env bash
# =====================================================================
#  vorab-ausliefern.sh — Modell C: autonome Auslieferung NUR in der
#  Vorveröffentlichungsphase (eine App, eine Website, ein Server)
#
#  VORBEREITET, NICHT AKTIV. Wirkt erst nach den Betreiberhandlungen
#  (docs/acc45/modell-c/BETREIBERHANDLUNGEN.md) und der Erklärung
#  „Modell C aktiv“.
#
#  Ort auf dem Server (fest, root-eigen, nicht beschreibbar für admin):
#    /usr/local/lib/centric/vorab/vorab-ausliefern.sh
#  Forced Command eines eigenen Schlüssels in ~admin/.ssh/authorized_keys:
#    restrict,command="/usr/local/lib/centric/vorab/vorab-ausliefern.sh --ssh" ssh-ed25519 … centric-vorab
#
#  Erlaubt ist genau (SSH_ORIGINAL_COMMAND bzw. Argumente von Hand):
#    app sha256:<64 hex> <40 hex> [--trocken]
#                                      App über die UNVERÄNDERTE deploy.sh;
#                                      das Label revision des Bilds muss genau
#                                      dieser Commit sein (Bindung Lauf ↔
#                                      Commit ↔ Digest)
#    website <64 hex> [--trocken]      Website über vorab-website.sh (sudo, root)
#    phase                             nur lesen: aktuelle Phase ausgeben
#
#  Phasen-Schloss (serverseitig): Die Datei /etc/centric/phase gehört root,
#  ist für niemanden sonst beschreibbar und enthält genau
#  „vorveroeffentlichung“ — sonst (fehlt, „kunde“, anderer Inhalt,
#  Verknüpfung, falscher Eigentümer) wird NICHTS ausgeliefert (Exit 9).
#  Der Betreiber entzieht die Autonomie mit
#    echo kunde | sudo tee /etc/centric/phase
#  oder durch Entfernen der Schlüsselzeile. Dieses Skript kann die Phase
#  nicht ändern; es liest sie nur.
#
#  App: Sperren (fest eingebaut + gesperrte Zeilen der Handliste
#  FREIGEGEBENE-IMAGES.md des Betreibers + Vorab-Liste) bleiben wirksam;
#  Label org.opencontainers.image.revision = 40 Hex Pflicht; die Vorab-Liste
#  VORAB-FREIGABEN.md (Format der Handliste) führt dieses Skript selbst
#  (aktiv → vorherig → gesperrt „überholt“). deploy.sh läuft mit
#  CENTRIC_FREIGABEN=VORAB-FREIGABEN.md in leerer Umgebung (env -i), immer
#  --bei-fehler=r0. Die Handliste wird nur gelesen, nie geschrieben.
#
#  Phasen-Schloss auch WÄHREND des Laufs: erneut vor dem Pull, nach dem
#  Pull, vor dem Schreiben der Vorab-Liste, unmittelbar vor deploy.sh und
#  nach deploy.sh. Wird die Phase während deploy.sh entzogen (deploy.sh
#  bleibt unverändert und läuft bis zu seinem eigenen Ende), stellt der
#  Wrapper danach R0 her (abschalten.sh) und die vorige Vorab-Liste wieder.
#
#  Rückgabe: 0 in Ordnung · 2 Aufruf · 3 gesperrt · 4 Liste, Label,
#  Konfiguration · 5 Bild nicht zu beschaffen · 6 Selbstschutz
#  (Ort/Eigentümer/Verknüpfung) · 7 Docker · 9 Phase erlaubt keine
#  Autonomie · sonst Rückgabewert von deploy.sh bzw. vorab-website.sh
#
#  Enthält keine Geheimnisse.
# =====================================================================
set -euo pipefail

# Feste Werte (keine Umgebung, keine Argumente). Die Prüfungen ersetzen in
# einer Wegwerfkopie genau diese Zeilen.
LIB_VERZ="/usr/local/lib/centric/vorab"
PHASE_DATEI="/etc/centric/phase"
PROD_VERZ="/opt/apps/centric-dienstplanung"
EIGENTUEMER="root"
DIENST="centric-dp-web"
BILD_REPO="ghcr.io/rinats-png/dienstplaner"
PHASE_AUTONOM="vorveroeffentlichung"

# Trennt der Client (ssh) die Verbindung, läuft die Auslieferung zu Ende (kein halber Wechsel).
trap '' HUP PIPE
# Nur von Hand (Prüfungen unter Windows ohne flock) und nie im Forced Command.
ohne_flock=0
[[ "${CENTRIC_OHNE_FLOCK:-}" == "1" && "${1:-}" != "--ssh" ]] && ohne_flock=1
while IFS= read -r v; do unset "$v"; done < <(compgen -v CENTRIC_ || true)
unset IMAGE_DIGEST IMAGE_TAG BASH_ENV ENV

# Ausgaben dürfen nie den Lauf beenden (getrennte Verbindung ⇒ EPIPE).
fehler() { printf 'FEHLER: %s\n' "$*" >&2 || true; }
hinweis() { printf '%s\n' "$*" || true; }
selbstschutz() { fehler "SELBSTSCHUTZ: $* — nichts verändert."; exit 6; }

# --- 1. Aufruf -----------------------------------------------------------
if [[ "${1:-}" == "--ssh" ]]; then
  (($# == 1)) || { fehler "--ssh nimmt keine weiteren Argumente"; exit 2; }
  befehl="${SSH_ORIGINAL_COMMAND:-}"
else
  befehl="$*"
fi
commit_soll=""
if [[ "$befehl" =~ ^app\ (sha256:[0-9a-f]{64})\ ([0-9a-f]{40})(\ --trocken)?$ ]]; then
  art="app"; ziel="${BASH_REMATCH[1]}"; commit_soll="${BASH_REMATCH[2]}"; trocken=0; [[ -n "${BASH_REMATCH[3]}" ]] && trocken=1
elif [[ "$befehl" =~ ^website\ ([0-9a-f]{64})(\ --trocken)?$ ]]; then
  art="website"; ziel="${BASH_REMATCH[1]}"; trocken=0; [[ -n "${BASH_REMATCH[2]}" ]] && trocken=1
elif [[ "$befehl" == "phase" ]]; then
  art="phase"; ziel=""; trocken=1
else
  fehler "nicht erlaubter Befehl: '${befehl:0:200}' (erlaubt: app sha256:<64 hex> <40 hex> [--trocken] | website <64 hex> [--trocken] | phase)"
  exit 2
fi

# --- 2. Selbstschutz: Ort und Eigentum ------------------------------------
# Skript, Verzeichnis und Phasendatei gehören EIGENTUEMER und sind für
# Gruppe/andere nicht beschreibbar; keine Verknüpfungen. Sonst könnte der
# aufrufende Benutzer (admin) das Schloss selbst verschieben.
nur_eigentuemer() { # $1 Pfad: Eigentümer und keine Schreibrechte für Gruppe/andere
  [[ -e "$1" && ! -L "$1" ]] || return 1
  [[ "$(stat -c %U "$1" 2>/dev/null)" == "$EIGENTUEMER" ]] || return 1
  [[ -z "$(find "$1" -maxdepth 0 -perm /022 2>/dev/null)" ]]
}
skript_verz="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
[[ "$skript_verz" == "$LIB_VERZ" ]] || selbstschutz "Skript liegt nicht in $LIB_VERZ, sondern in $skript_verz"
[[ ! -L "${BASH_SOURCE[0]}" ]] || selbstschutz "Skript ist eine Verknüpfung"
nur_eigentuemer "$LIB_VERZ" || selbstschutz "$LIB_VERZ gehört nicht $EIGENTUEMER oder ist für andere beschreibbar"
# Auch die Elternverzeichnisse von Skript und Phase (sonst ließe sich der Ordner austauschen).
for eltern in "$(dirname "$LIB_VERZ")" "$(dirname "$PHASE_DATEI")"; do
  nur_eigentuemer "$eltern" || selbstschutz "$eltern gehört nicht $EIGENTUEMER oder ist für andere beschreibbar"
done
nur_eigentuemer "$LIB_VERZ/$(basename "${BASH_SOURCE[0]}")" || selbstschutz "Skript gehört nicht $EIGENTUEMER oder ist für andere beschreibbar"

# --- 3. Phasen-Schloss -----------------------------------------------------
phase_lesen() {
  if nur_eigentuemer "$PHASE_DATEI" && [[ -f "$PHASE_DATEI" ]]; then
    head -c 64 "$PHASE_DATEI" | sed -n '1p' | tr -d '[:space:]'
  elif [[ -e "$PHASE_DATEI" || -L "$PHASE_DATEI" ]]; then
    printf '%s' "(ungültig: Eigentümer, Rechte oder Verknüpfung)"
  else
    printf '%s' "(fehlt)"
  fi
}
# Erneute Prüfung während des Laufs ($1 = Ort); 1 = entzogen.
phase_noch() {
  local p; p="$(phase_lesen)"
  [[ "$p" == "$PHASE_AUTONOM" ]] && return 0
  fehler "Phase während des Laufs entzogen ($1: '$p')."
  return 1
}
phase="$(phase_lesen)"
if [[ "$art" == "phase" ]]; then
  hinweis "Phase: $phase"
  [[ "$phase" == "$PHASE_AUTONOM" ]] && hinweis "Autonome Auslieferung: erlaubt" || hinweis "Autonome Auslieferung: ENTZOGEN"
  # Aktiver Commit der Vorab-Liste (für die Downgrade-Prüfung im Workflow); nur lesen.
  aktiv_commit="$(awk -F'|' '/^\|[[:space:]]*`sha256:[0-9a-f]{64}`/ && $6 ~ /^[[:space:]]*aktiv[[:space:]]*$/ { c = $3; gsub(/[` ]/, "", c); print c; exit }' "$PROD_VERZ/VORAB-FREIGABEN.md" 2>/dev/null || true)"
  [[ "$aktiv_commit" =~ ^[0-9a-f]{40}$ ]] || aktiv_commit="keiner"
  hinweis "Aktiv-Commit: $aktiv_commit"
  exit 0
fi
if [[ "$phase" != "$PHASE_AUTONOM" ]]; then
  fehler "Phase '$phase' ≠ $PHASE_AUTONOM — autonome Auslieferung ist entzogen. Nichts verändert."
  exit 9
fi

# --- Website: an vorab-website.sh (root über sudo, prüft Phase erneut) ----
if [[ "$art" == "website" ]]; then
  nur_eigentuemer "$LIB_VERZ/vorab-website.sh" || selbstschutz "vorab-website.sh gehört nicht $EIGENTUEMER oder ist für andere beschreibbar"
  w_args=("$ziel"); ((trocken)) && w_args+=(--trocken)
  exec sudo -n "$LIB_VERZ/vorab-website.sh" "${w_args[@]}"
fi

# --- App -------------------------------------------------------------------
VORAB_LISTE="$PROD_VERZ/VORAB-FREIGABEN.md"
HAND_LISTE="$PROD_VERZ/FREIGEGEBENE-IMAGES.md"
for n in "$VORAB_LISTE" "$HAND_LISTE" "$PROD_VERZ/deploy.sh" "$PROD_VERZ/freigabe-lib.sh" "$PROD_VERZ/compose.yml"; do
  [[ ! -L "$n" ]] || selbstschutz "$n ist eine Verknüpfung"
  [[ -f "$n" ]] || { fehler "$n fehlt"; exit 4; }
done
CENTRIC_VERZ="$PROD_VERZ"
CENTRIC_FREIGABEN="$VORAB_LISTE"
CENTRIC_BILD_REPO="$BILD_REPO"
CENTRIC_DIENST="$DIENST"
CENTRIC_PROTOKOLL="$PROD_VERZ/betrieb-protokoll.log"
# shellcheck source=deploy/freigabe-lib.sh
source "$PROD_VERZ/freigabe-lib.sh"
# freigabe-lib.sh definiert fehler/hinweis neu; robust gegen getrennte Verbindung bleiben.
fehler() { printf 'FEHLER: %s\n' "$*" >&2 || true; }
hinweis() { printf '%s\n' "$*" || true; }

freigaben_pruefen || { fehler "Vorab-Liste $VORAB_LISTE ist fehlerhaft — nichts verändert"; exit 4; }
# Die Handliste des Betreibers muss lesbar und gültig sein (sonst wären ihre Sperren unsichtbar).
CENTRIC_FREIGABEN="$HAND_LISTE" freigaben_pruefen || { fehler "Handliste $HAND_LISTE ist nicht gültig — ihre Sperren wären nicht prüfbar. Nichts verändert."; exit 4; }
hand() { CENTRIC_FREIGABEN="$HAND_LISTE" "$@"; }
if grund="$(gesperrt_grund "$ziel")"; then fehler "Digest ist GESPERRT: $grund"; exit 3; fi
if grund="$(hand gesperrt_grund "$ziel")"; then fehler "Digest ist in der Handliste GESPERRT: $grund"; exit 3; fi

ref="$BILD_REPO@$ziel"
docker_erreichbar || { fehler "Docker antwortet nicht (docker info)"; exit 7; }
if [[ -z "$(bild_id "$ref")" ]]; then
  if ((trocken)); then
    hinweis "TROCKENLAUF — Bild liegt lokal nicht vor; würde geholt: docker pull $ref (Dienst $DIENST). Nichts verändert."
    exit 0
  fi
  phase_noch "vor dem Pull" || exit 9
  docker pull "$ref" >/dev/null || { fehler "docker pull $ref scheiterte"; exit 5; }
  [[ -n "$(bild_id "$ref")" ]] || { fehler "nach dem Pull liegt $ref nicht vor"; exit 5; }
  phase_noch "nach dem Pull" || exit 9
fi
label="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$ref" 2>/dev/null || true)"
[[ "$label" =~ ^[0-9a-f]{40}$ ]] || { fehler "Bild $ref hat kein gültiges Label org.opencontainers.image.revision ('${label:0:60}')"; exit 4; }
[[ "$label" == "$commit_soll" ]] || { fehler "Label revision $label ≠ angeforderter Commit $commit_soll — Bild gehört nicht zu diesem Lauf. Nichts verändert."; exit 4; }
if grund="$(commit_gesperrt_grund "$label")"; then fehler "Commit $label ist GESPERRT: $grund"; exit 3; fi
if grund="$(hand commit_gesperrt_grund "$label")"; then fehler "Commit $label ist in der Handliste GESPERRT: $grund"; exit 3; fi

if ((!trocken)); then
  if command -v flock >/dev/null 2>&1; then
    exec 8>"$PROD_VERZ/.vorab.lock"
    flock -n 8 || { fehler "Eine andere Vorab-Auslieferung läuft bereits — nichts verändert."; exit 4; }
  elif ((!ohne_flock)); then
    fehler "flock fehlt — ohne Sperre wird nicht ausgeliefert."; exit 4
  fi
fi

neu="$(mktemp "$PROD_VERZ/.VORAB-FREIGABEN.neu.XXXXXX")"
vorher="$(mktemp "$PROD_VERZ/.VORAB-FREIGABEN.vorher.XXXXXX")"
trap 'rm -f "$neu" "$vorher"' EXIT
cp -p "$VORAB_LISTE" "$vorher"
heute="$(date -u +%Y-%m-%d)"
ziel_status="$(eintrag_zu_digest "$ziel" | cut -f5)" || ziel_status=""
{
  printf '%s\n' "# Vorab-Liste (Modell C, Vorveroeffentlichungsphase)" ""
  printf '%s\n' "Gefuehrt von vorab-ausliefern.sh. Gilt nur in der Phase vorveroeffentlichung; die Handliste FREIGEGEBENE-IMAGES.md bleibt unberuehrt."
  printf '%s\n' "Format wie FREIGEGEBENE-IMAGES.md. Eintraege werden nur gesperrt, nicht geloescht." ""
  printf '%s\n' "| Digest | Commit | Datum | Abnahmebericht | Status | Grund |" "|---|---|---|---|---|---|"
  while IFS=$'\t' read -r d c dat ber st gr; do
    if [[ "$ziel_status" != "aktiv" ]]; then
      [[ "$d" == "$ziel" ]] && continue
      case "$st" in
        aktiv) st="vorherig" ;;
        # Nur der Digest wird gesperrt, nicht der Commit (Neubau desselben Commits bleibt möglich).
        vorherig) st="gesperrt"; gr="überholt (Vorveröffentlichung), Commit $c"; c="" ;;
      esac
    fi
    [[ "$gr" == "-" ]] && gr=""
    [[ "$ber" == "-" ]] && ber=""
    [[ "$c" == "-" ]] && c=""
    if [[ -n "$c" ]]; then
      printf '| `%s` | `%s` | %s | %s | %s | %s |\n' "$d" "$c" "$dat" "$ber" "$st" "$gr"
    else
      printf '| `%s` |  | %s | %s | %s | %s |\n' "$d" "$dat" "$ber" "$st" "$gr"
    fi
  done < <(freigaben_lesen)
  if [[ "$ziel_status" != "aktiv" ]]; then
    printf '| `%s` | `%s` | %s | vorveroeffentlichung | aktiv | Modell C (autonom) |\n' "$ziel" "$label" "$heute"
  fi
} >"$neu"
CENTRIC_FREIGABEN="$neu" freigaben_pruefen || { fehler "fortgeschriebene Vorab-Liste wäre fehlerhaft — nichts verändert"; exit 4; }
if [[ "$(CENTRIC_FREIGABEN="$neu" eintrag_zu_digest "$ziel" | cut -f2,5)" != "$label"$'\t'"aktiv" ]]; then
  fehler "Vorab-Liste: $ziel steht schon mit anderem Commit — nichts verändert"; exit 4
fi
liste_fuer_lauf="$neu"
phase_noch "vor dem Schreiben der Vorab-Liste" || exit 9
if ((!trocken)); then
  chmod 600 "$neu"
  mv -f "$neu" "$VORAB_LISTE"
  liste_fuer_lauf="$VORAB_LISTE"
  protokoll "vorab liste digest=$ziel commit=$label phase=$phase"
fi

lauf=(env -i "PATH=$PATH" "HOME=${HOME:-/}" "LANG=C.UTF-8"
  "CENTRIC_VERZ=$PROD_VERZ" "CENTRIC_DIENST=$DIENST" "CENTRIC_FREIGABEN=$liste_fuer_lauf" "CENTRIC_BILD_REPO=$BILD_REPO")
((ohne_flock)) && lauf+=("CENTRIC_OHNE_FLOCK=1")
d_args=("$ziel"); ((trocken)) && d_args+=(--trocken); d_args+=(--bei-fehler=r0)
hinweis "Vorveröffentlichung: $DIENST ← $ziel (Commit $label)"
liste_zurueck() {
  cp -p "$vorher" "$VORAB_LISTE.zurueck" && mv -f "$VORAB_LISTE.zurueck" "$VORAB_LISTE" &&
    protokoll "vorab liste zurueck digest=$ziel grund=$1"
}
if ! phase_noch "unmittelbar vor deploy.sh"; then
  ((trocken)) || liste_zurueck "phase-vor-deploy"
  exit 9
fi
# Ausgabe in eine Logdatei im App-Verzeichnis und danach anzeigen: Bricht die ssh-Verbindung ab,
# läuft deploy.sh trotzdem zu Ende (HUP/PIPE ignoriert, kein Schreiben in eine tote Verbindung).
rc=0
if ((trocken)); then
  lauflog=/dev/null
  "${lauf[@]}" bash "$PROD_VERZ/deploy.sh" "${d_args[@]}" || rc=$?
else
  lauflog="$PROD_VERZ/vorab-lauf-$(date -u +%Y%m%dT%H%M%SZ).log"
  "${lauf[@]}" bash "$PROD_VERZ/deploy.sh" "${d_args[@]}" >"$lauflog" 2>&1 || rc=$?
  cat "$lauflog" 2>/dev/null || true
fi
if ((!trocken)) && ! phase_noch "während deploy.sh"; then
  # Entzug während des Wechsels: konsistent auf R0 (Dienst angehalten) und vorige Liste.
  r0=0
  "${lauf[@]}" bash "$PROD_VERZ/abschalten.sh" >>"$lauflog" 2>&1 || r0=$?
  liste_zurueck "phase-waehrend-deploy rc=$rc r0=$r0"
  protokoll "vorab phase entzogen waehrend deploy.sh digest=$ziel r0=$r0"
  ((r0 == 0)) || exit 8
  exit 9
fi
if ((rc != 0 && !trocken)); then liste_zurueck "rc=$rc"; fi
exit "$rc"
