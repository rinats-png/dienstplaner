#!/bin/bash -p
# =====================================================================
#  tor.sh — Freigabetor (E-DEPLOY-1 / 1a; lokal und isoliert; nicht installiert)
#  Liegt bewusst außerhalb von deploy/: Das Tor ist nicht Teil des Release und wird nie mit ihm ausgeliefert.
#
#  Zwei Modi, fest in der root-eigenen tor.conf (nie durch den Aufrufer wählbar):
#
#  MODUS=ausfuehrer (E-DEPLOY-1a, Zielbild): Code root:root unter /opt/centric-tor, ausgeführt als Betriebskonto
#  (nie root), Aufruf über den SSH-Zwangsbefehl tor-ssh. Die Freigabe geschieht in GitHub (Umgebungen); hier kommen
#  nur geprüfte Argumente an, und gebaut wird nur ein Commit auf der ersten Elternlinie von main im öffentlichen Repository.
#    status                                         nur lesend
#    kandidat <commit>                              Stufe A: eigenen Spiegel holen, git archive, Bau mit dem Dockerfile DES TORS
#    abnahme                                        Stufe A: aktuellen Kandidaten isoliert prüfen
#    ausliefern <commit> sha256:<bild> rueckweg=erlaubt|gesperrt   Stufe C
#    rueckweg                                       Stufe A: auf den vorigen Stand, höchstens einmal, nie weg von „gesperrt“
#    neustart                                       Stufe A: laufenden Dienst neu starten (gleicher Container)
#    website <sha256>                               Website-Archiv über stdin; nur Inhalt (lib/website.sh)
#    quittieren                                     NUR Betreiber direkt (steht nicht in der Grammatik von tor-ssh)
#
#  ohne MODUS (Variante B, geparkt, wird nicht installiert): als root über sudo (sudoers.beispiel), genau ein
#  Argument, Eingaben als Dateien aus EINGANG, Auslieferung nur mit signierter Sammelfreigabe.
#
#  fail-closed: Jede unbekannte, unlesbare, unsichere oder mehrdeutige Lage ⇒ Ablehnung.
#  Ausgabe (U13): genau eine Zeile „TOR <aktion> <ERGEBNIS> <grund> [schlüssel=wert …]“ aus festen
#  Wörtern und geprüften Hexwerten; Werkzeugausgaben nur in ZUSTAND/logs (600), nie nach außen.
#  Rückgabe: 0 erledigt · 2 Aufruf/Eingabe ungültig · 3 abgelehnt · 4 Tor/Umgebung unsicher
#            · 5 Ausführung gescheitert (alter Stand) · 8 sofort von Hand nachsehen
# =====================================================================
# shellcheck disable=SC2317,SC2329,SC2015,SC1091,SC2174

# --- 0. saubere Umgebung: nichts aus dem Aufrufer gilt ------------------
if [[ "${TOR_SAUBER:-}" != 1 ]]; then
  exec /usr/bin/env -i TOR_SAUBER=1 /bin/bash --noprofile --norc -p "$0" "$@"
  exit 4
fi
for _v in $(compgen -e); do
  case "$_v" in TOR_SAUBER | PWD | OLDPWD | SHLVL | _) ;; *) printf 'TOR - FEHLER umgebung\n'; exit 4 ;; esac
done
unset _v
set -uo pipefail
umask 077
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin
WURZEL="$(cd "$(dirname -- "$0")" && pwd -P)" || { printf 'TOR - FEHLER wurzel\n'; exit 4; }
cd / || exit 4

AKTION="-"
PROTOKOLL="" LAUFLOG=/dev/null ARBEIT="" NAME=""
aufraeumen() {
  [[ -z "$NAME" ]] || "$DOCKER" rm -f "$NAME" >>"$LAUFLOG" 2>&1
  [[ -z "$ARBEIT" ]] || rm -rf -- "$ARBEIT"
}
trap aufraeumen EXIT
trap 'exit 143' INT TERM HUP

antwort() { # $1 Code, $2 ERGEBNIS, $3 Grund, Rest: schlüssel=wert (nur geprüfte Werte)
  local code="$1" erg="$2" grund="$3"
  shift 3
  printf 'TOR %s %s %s%s\n' "$AKTION" "$erg" "$grund" "${*:+ $*}"
  [[ -z "$PROTOKOLL" ]] || printf '%s %s %s %s%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$AKTION" "$erg" "$grund" "${*:+ $*}" >>"$PROTOKOLL" 2>/dev/null
  exit "$code"
}
ungueltig() { antwort 2 UNGUELTIG "$1"; }
ablehnen() { antwort 3 ABGELEHNT "$1" "${@:2}"; }
unsicher() { antwort 4 FEHLER "$1" "${@:2}"; }

(($# >= 1 && $# <= 4)) || ungueltig aufruf
case "$1" in status | kandidat | abnahme | ausliefern | rueckweg | neustart | website | quittieren) AKTION="$1" ;; *) ungueltig aufruf ;; esac
ARGS=("${@:2}")

# Eigentum und Rechte, nie ein symbolischer Verweis, für andere nie schreibbar. Zwei Arten:
#   Code (Baum des Tors, Sicherungsskripte, Werkzeuge): gehört EIGNER, dem Eigentümer des Tors. Im Ausführer-Modus
#     muss das CODE_UID (root) sein, obwohl ein anderes Konto ausführt; geparkt gilt EIGNER = ausführender Benutzer.
#   Zustand und Betriebsdaten: gehören dem ausführenden Benutzer (vertraut).
CODE_UID=0
EIGNER="$(stat -c %u -- "$WURZEL" 2>/dev/null)" || unsicher wurzel
[[ "$EIGNER" == "$EUID" || "$EIGNER" == "$CODE_UID" ]] || unsicher wurzel
code_vertraut() { # $1 Pfad, $2 f|d|x, $3 Eigentümer (Vorgabe EIGNER)
  local p="$1" u="${3:-$EIGNER}" a
  [[ "$p" == /* && ! -L "$p" ]] || return 1
  case "$2" in f) [[ -f "$p" ]] ;; d) [[ -d "$p" ]] ;; x) [[ -f "$p" && -x "$p" ]] ;; esac || return 1
  a="$(stat -c '%u %a' -- "$p" 2>/dev/null)" || return 1
  [[ "${a%% *}" == "$u" || ("$2" == x && "${a%% *}" == 0) ]] || return 1
  (((8#${a##* } & 8#022) == 0))
}
vertraut() { code_vertraut "$1" "$2" "$EUID"; }
# Zustand im Ausführer-Modus: zusätzlich keinerlei Rechte für Gruppe und andere (0700/0600).
zustand_vertraut() { vertraut "$1" "$2" && (((8#$(stat -c %a -- "$1") & 8#077) == 0)); }
vertraut_datei() { vertraut "$1" f; }

# Alle Vorfahren: Eigentümer root oder $2 (Vorgabe: der ausführende Benutzer), für andere nicht schreibbar (Ausnahme: Sticky-Bit
# wie /tmp, dort kann niemand fremde Einträge umbenennen). Kein Verweis im Pfad.
vorfahren_vertraut() { # $1 absoluter Pfad, $2 zulässiger Eigentümer neben root
  local d="$1" u="${2:-$EUID}" a m
  [[ "$d" == /* ]] || return 1
  while [[ "$d" != / ]]; do
    d="$(dirname -- "$d")"
    [[ ! -L "$d" && -d "$d" ]] || return 1
    a="$(stat -c '%u %a' -- "$d" 2>/dev/null)" || return 1
    [[ "${a%% *}" == 0 || "${a%% *}" == "$u" ]] || return 1
    m=$((8#${a##* }))
    (((m & 8#022) == 0 || (m & 8#1000) != 0)) || return 1
  done
}
# Ganzer Baum (Code): nur Dateien und Verzeichnisse, keine Verweise, Geräte oder FIFOs, alles EIGNER, nichts für
# andere schreibbar; die Vorfahren gehören root oder EIGNER.
baum_vertraut() { # $1 Verzeichnis
  local x
  code_vertraut "$1" d && vorfahren_vertraut "$1" "$EIGNER" || return 1
  x="$(find "$1" -xdev \( \( ! -type f ! -type d \) -o ! -uid "$EIGNER" -o -perm /022 \) -print -quit 2>/dev/null)" || return 1
  [[ -z "$x" ]]
}

baum_vertraut "$WURZEL" || unsicher wurzel
for _f in tor.sh tor.conf lib/lockfile.py Dockerfile Dockerfile.dockerignore compose.yml pruefung/smoke.mjs pruefung/abbild.mjs; do
  code_vertraut "$WURZEL/$_f" f || unsicher wurzel
done
unset _f

# --- Konfiguration: feste Schlüssel, je genau einmal, geprüfte Werte -----
PFAD_RE='^/[A-Za-z0-9._/-]+$'
# Quelle im Ausführer-Modus: nur das öffentliche Repository über https.
QUELLE_RE='^https://github\.com/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.git$'
declare -A KONF=()
while IFS= read -r _z || [[ -n "$_z" ]]; do
  [[ -z "$_z" || "$_z" == \#* ]] && continue
  [[ "$_z" =~ ^([A-Z_]+)=(.+)$ ]] || unsicher konfiguration
  _k="${BASH_REMATCH[1]}" _w="${BASH_REMATCH[2]}"
  case "$_k" in
    MODUS) [[ "$_w" == ausfuehrer ]] || unsicher konfiguration ;;
    WEB_HOST) [[ "$_w" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ && "$_w" != *..* ]] || unsicher konfiguration ;;
    QUELLE_URL) [[ "$_w" =~ $QUELLE_RE && "$_w" != *..* ]] || unsicher konfiguration ;;
    ZUGANG_DATEIEN) [[ "$_w" =~ ^/[A-Za-z0-9._/-]+(:/[A-Za-z0-9._/-]+){0,3}$ && "$_w" != *..* ]] || unsicher konfiguration ;;
    SSHD_STAND) [[ "$_w" =~ ^[0-9a-f]{64}$ ]] || unsicher konfiguration ;;
    AGENT_KONTO | SICHERUNG_BENUTZER) [[ "$_w" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || unsicher konfiguration ;;
    DIENST_UID) [[ "$_w" =~ ^[1-9][0-9]{0,9}$ ]] || unsicher konfiguration ;;
    CURL | WEB_DIR | GIT | HEIM | DOCKER | SSH_KEYGEN | SCHALTER | EINGANG | ZUSTAND | VERZ | SICHERUNG_VERZ | SICHERUNG_KONFIG | FREIGABEN | KONTEN_PASSWD | KONTEN_GROUP)
      [[ "$_w" =~ $PFAD_RE && "$_w" != *..* ]] || unsicher konfiguration ;;
    ANWENDUNG_URL) [[ "$_w" =~ ^https://[a-z0-9.-]+$ && "$_w" != *..* ]] || unsicher konfiguration ;;
    KONTAKT_MAIL) [[ "$_w" =~ ^[a-z0-9._-]+@[a-z0-9.-]+$ && "$_w" != *..* ]] || unsicher konfiguration ;;
    PRUEFER) [[ "$_w" == ssh ]] || unsicher konfiguration ;;
    SCHLUESSELART) [[ "$_w" == sk-ssh-ed25519@openssh.com || "$_w" == ssh-ed25519 ]] || unsicher konfiguration ;;
    *) unsicher konfiguration ;;
  esac
  [[ -z "${KONF[$_k]+x}" ]] || unsicher konfiguration
  KONF[$_k]="$_w"
done <"$WURZEL/tor.conf"
MODUS="${KONF[MODUS]:-signatur}"
GEMEINSAM="DOCKER SSH_KEYGEN SCHALTER ZUSTAND VERZ SICHERUNG_VERZ SICHERUNG_KONFIG FREIGABEN ANWENDUNG_URL KONTAKT_MAIL"
if [[ "$MODUS" == ausfuehrer ]]; then
  PFLICHT="$GEMEINSAM MODUS GIT QUELLE_URL HEIM ZUGANG_DATEIEN CURL WEB_DIR WEB_HOST"
else
  PFLICHT="$GEMEINSAM EINGANG PRUEFER SCHLUESSELART AGENT_KONTO SICHERUNG_BENUTZER DIENST_UID KONTEN_PASSWD KONTEN_GROUP"
fi
# Genau die Schlüssel des Modus: keiner fehlt, keiner des anderen Modus steht darin.
for _k in $PFLICHT; do [[ -n "${KONF[$_k]+x}" ]] || unsicher konfiguration; done
# M-2b: SSHD_STAND (Bindung an die gesperrte root-Anmeldung) gibt es nur im Ausführer-Modus und nur zusammen mit genau
# einer Zugangsdatei; ohne Bindung bleiben mindestens zwei (Betriebskonto und root) Pflicht.
if [[ "$MODUS" == ausfuehrer ]]; then
  if [[ -n "${KONF[SSHD_STAND]+x}" ]]; then
    PFLICHT+=" SSHD_STAND"
    [[ "${KONF[ZUGANG_DATEIEN]}" != *:* ]] || unsicher konfiguration
  else
    [[ "${KONF[ZUGANG_DATEIEN]}" == *:* ]] || unsicher konfiguration
  fi
fi
for _k in "${!KONF[@]}"; do [[ " $PFLICHT " == *" $_k "* ]] || unsicher konfiguration; done
unset _z _k _w PFLICHT GEMEINSAM

# Aufruf je Modus. tor-ssh prüft dieselbe Grammatik; hier wird jedes Argument noch einmal selbst geprüft.
aufruf_ungueltig() { AKTION="-"; ungueltig aufruf; }
if [[ "$MODUS" == ausfuehrer ]]; then
  case "$AKTION" in
    kandidat) ((${#ARGS[@]} == 1)) && [[ "${ARGS[0]}" =~ ^[0-9a-f]{40}$ ]] || aufruf_ungueltig ;;
    ausliefern) ((${#ARGS[@]} == 3)) && [[ "${ARGS[0]}" =~ ^[0-9a-f]{40}$ && "${ARGS[1]}" =~ ^sha256:[0-9a-f]{64}$ &&
      "${ARGS[2]}" =~ ^rueckweg=(erlaubt|gesperrt)$ ]] || aufruf_ungueltig ;;
    website) ((${#ARGS[@]} == 1)) && [[ "${ARGS[0]}" =~ ^[0-9a-f]{64}$ ]] || aufruf_ungueltig ;;
    *) ((${#ARGS[@]} == 0)) || aufruf_ungueltig ;;
  esac
  # Code gehört root (CODE_UID); ausgeführt wird nie als root.
  [[ "$EIGNER" == "$CODE_UID" ]] || unsicher wurzel
  ((EUID != 0)) || unsicher konto
  for _f in tor-ssh lib/ausfuehrer.sh lib/baum-hash.sh lib/website.sh lib/website-tar.py; do code_vertraut "$WURZEL/$_f" f || unsicher wurzel; done
else
  ((${#ARGS[@]} == 0)) && [[ "$AKTION" != neustart && "$AKTION" != website ]] || aufruf_ungueltig
  [[ "$EIGNER" == "$EUID" ]] || unsicher wurzel
  for _f in lib/pruefer-ssh.sh lib/einlesen.py; do code_vertraut "$WURZEL/$_f" f || unsicher wurzel; done
fi
unset _f
DOCKER="${KONF[DOCKER]}" SSH_KEYGEN="${KONF[SSH_KEYGEN]}" SCHALTER="${KONF[SCHALTER]}" ZUSTAND="${KONF[ZUSTAND]}"
EINGANG="${KONF[EINGANG]:-}" SCHLUESSELART="${KONF[SCHLUESSELART]:-}"
# /usr/bin/python3 ist meist ein Verweis in einem root-eigenen Verzeichnis: geprüft wird das Ziel samt Vorfahren.
PYTHON="$(realpath -e /usr/bin/python3 2>/dev/null)" || unsicher werkzeug
WERKZEUGE=("$DOCKER" "$SSH_KEYGEN" "$PYTHON")
[[ "$MODUS" != ausfuehrer ]] || WERKZEUGE+=("${KONF[GIT]}" "${KONF[CURL]}")
for _f in "${WERKZEUGE[@]}"; do code_vertraut "$_f" x && vorfahren_vertraut "$_f" "$EIGNER" || unsicher werkzeug; done
# M-3: Was die Docker-CLI nachlädt, bestimmt nicht das Heim des Betriebskontos. Konfiguration: nur die leere des Tors
# (Teil des Code-Baums). Plugins: nur aus den Systemverzeichnissen, und jedes davon geprüft wie ein Werkzeug.
PLUGIN_VERZ="/usr/local/lib/docker/cli-plugins /usr/local/libexec/docker/cli-plugins /usr/lib/docker/cli-plugins /usr/libexec/docker/cli-plugins"
docker_konfig_leer() {
  local d="$WURZEL/docker-config" x
  code_vertraut "$d" d && code_vertraut "$d/config.json" f || return 1
  [[ "$(cat -- "$d/config.json")" == '{}' ]] || return 1
  x="$(find "$d" -mindepth 1 ! -path "$d/config.json" -print -quit 2>/dev/null)" || return 1
  [[ -z "$x" ]]
}
plugins_vertraut() {
  local d p z
  for d in $PLUGIN_VERZ; do
    [[ -e "$d" || -L "$d" ]] || continue
    code_vertraut "$d" d && vorfahren_vertraut "$d" "$EIGNER" || return 1
    for p in "$d"/* "$d"/.[!.]*; do
      [[ -e "$p" || -L "$p" ]] || continue
      # Verweise (üblich bei Plugins) gelten über ihr Ziel samt dessen Vorfahren.
      z="$(realpath -e -- "$p" 2>/dev/null)" || return 1
      code_vertraut "$z" x && vorfahren_vertraut "$z" "$EIGNER" || return 1
    done
  done
}
if [[ "$MODUS" == ausfuehrer ]]; then
  docker_konfig_leer || unsicher docker-konfig
  plugins_vertraut || unsicher docker-plugin
fi
# Der Schalter samt Hilfsskripten liegt im Baum des Tors (oben rekursiv geprüft).
[[ "$SCHALTER" == "$WURZEL"/* ]] && code_vertraut "$SCHALTER" x || unsicher werkzeug
baum_vertraut "${KONF[SICHERUNG_VERZ]}" || unsicher sicherung
# Die eine Sicherungskonfiguration gehört dem Betriebskonto (Cron); das Tor liest sie nie, der Schalter fasst sie
# nur als dieses Konto an.
vertraut "${KONF[FREIGABEN]}" f && vorfahren_vertraut "${KONF[FREIGABEN]}" || unsicher sicherung
vertraut "$ZUSTAND" d && vorfahren_vertraut "$ZUSTAND" || unsicher zustand
if [[ "$MODUS" == ausfuehrer ]]; then
  zustand_vertraut "$ZUSTAND" d || unsicher zustand
  vertraut "${KONF[HEIM]}" d && vorfahren_vertraut "${KONF[HEIM]}" || unsicher heim
fi

# --- Konten (Befund 1): Der Agent ist weder root noch Betriebskonto noch Dienstkonto, in keiner Gruppe mit Rechten ---
konto_feld() { # datei name feld → genau ein Eintrag
  awk -F: -v n="$2" -v f="$3" '$1 == n { print $f; c++ } END { exit (c == 1 ? 0 : 1) }' "$1"
}
AGENT_UID=""
konten_pruefen() {
  local pw="${KONF[KONTEN_PASSWD]}" gr="${KONF[KONTEN_GROUP]}" a="${KONF[AGENT_KONTO]}" b="${KONF[SICHERUNG_BENUTZER]}"
  local au ag bu vg gname gid mitglieder
  vertraut "$pw" f && vertraut "$gr" f || return 1
  [[ "$a" != "$b" && "$a" != root ]] || return 1
  au="$(konto_feld "$pw" "$a" 3)" && ag="$(konto_feld "$pw" "$a" 4)" && bu="$(konto_feld "$pw" "$b" 3)" || return 1
  [[ "$au" =~ ^[0-9]+$ && "$ag" =~ ^[0-9]+$ && "$bu" =~ ^[0-9]+$ ]] || return 1
  ((au != 0 && au != KONF[DIENST_UID] && au != bu && ag != 0)) || return 1
  [[ "$(awk -F: -v u="$au" '$3 == u' "$pw" | wc -l)" == 1 ]] || return 1
  vg="$(stat -c %g -- "${KONF[VERZ]}")" || return 1
  while IFS=: read -r gname _ gid mitglieder; do
    [[ "$gid" == "$ag" || ",$mitglieder," == *",$a,"* ]] || continue
    case "$gname" in root | sudo | wheel | admin | adm | docker | lxd | disk | shadow | "$b") return 1 ;; esac
    [[ "$gid" != 0 && "$gid" != "$vg" ]] || return 1
  done <"$gr"
  AGENT_UID="$au"
}
[[ "$MODUS" == ausfuehrer ]] || konten_pruefen || unsicher konten

# Eingang (Befund 4): gehört genau dem Agenten, 0700, kein Verweis; Vorfahren vertraut. Gelesen wird nur über
# lib/einlesen.py (O_NOFOLLOW, O_NONBLOCK, ein Link).
eingang_pruefen() {
  [[ -d "$EINGANG" && ! -L "$EINGANG" ]] && vorfahren_vertraut "$EINGANG" || return 1
  [[ "$(stat -c '%u %a' -- "$EINGANG")" == "$AGENT_UID 700" ]]
}
[[ "$MODUS" == ausfuehrer ]] || eingang_pruefen || unsicher eingang

# Betriebsverzeichnis: Der Schalter arbeitet dort als root (Override schreiben, .env lesen, Rückwegsatz, Protokoll).
# Es gehört root (Gruppe: Betriebskonto, 0750). Nur data/ und zustand/ gehören dem Dienst (uid 1000) und müssen
# echte Verzeichnisse sein; .env 0600 oder 0640; einzig betrieb-protokoll.log darf für die Gruppe schreibbar sein
# (Protokoll von abschalten.sh als admin), aber nur als reguläre Datei mit einem Link.
verz_vertraut() {
  local v="${KONF[VERZ]}" e
  vertraut "$v" d && vorfahren_vertraut "$v" || return 1
  for e in data zustand; do [[ -d "$v/$e" && ! -L "$v/$e" ]] || return 1; done
  for e in .env compose.override.yml; do vertraut "$v/$e" f || return 1; done
  [[ "$(stat -c %a -- "$v/.env")" == 600 || "$(stat -c %a -- "$v/.env")" == 640 ]] || return 1
  e="$v/betrieb-protokoll.log"
  if [[ -e "$e" || -L "$e" ]]; then
    [[ -f "$e" && ! -L "$e" && "$(stat -c '%u %h' -- "$e")" == "$EUID 1" && $((8#$(stat -c %a -- "$e") & 8#002)) == 0 ]] || return 1
  fi
  e="$(find "$v" -mindepth 1 -maxdepth 1 ! -name data ! -name zustand ! -name betrieb-protokoll.log \( -type l -o ! -uid "$EUID" -o -perm /022 \) -print -quit 2>/dev/null)" || return 1
  [[ -z "$e" ]]
}
verz_vertraut || unsicher verz
if [[ "$MODUS" == ausfuehrer ]]; then
  vertraut_datei() { zustand_vertraut "$1" f; }
  export HOME="${KONF[HEIM]}"
  # buildx braucht einen beschreibbaren Ort für seinen Zustand; er liegt im Zustand des Tors (0700).
  export DOCKER_CONFIG="$WURZEL/docker-config" BUILDX_CONFIG="$ZUSTAND/buildx" BUILDX_BUILDER=default
  # shellcheck source=tor/lib/ausfuehrer.sh
  source "$WURZEL/lib/ausfuehrer.sh" || unsicher wurzel
  # shellcheck source=tor/lib/website.sh
  source "$WURZEL/lib/website.sh" || unsicher wurzel
else
  # shellcheck source=tor/lib/pruefer-ssh.sh
  source "$WURZEL/lib/pruefer-${KONF[PRUEFER]}.sh" || unsicher pruefer
fi

# --- Zustand, Sperre, Protokoll -----------------------------------------
PROTOKOLL="$ZUSTAND/protokoll.log"
[[ ! -L "$PROTOKOLL" ]] && : >>"$PROTOKOLL" 2>/dev/null || { PROTOKOLL=""; unsicher protokoll; }
[[ "$MODUS" != ausfuehrer ]] || zustand_vertraut "$PROTOKOLL" f || { PROTOKOLL=""; unsicher protokoll; }
mkdir -p -m 700 "$ZUSTAND/logs" "$ZUSTAND/kandidaten" "$ZUSTAND/quellen" "$ZUSTAND/schalter" 2>/dev/null || unsicher zustand
[[ "$MODUS" != ausfuehrer ]] || mkdir -p -m 700 "$ZUSTAND/buildx" 2>/dev/null || unsicher zustand
for _f in logs kandidaten quellen schalter; do
  vertraut "$ZUSTAND/$_f" d || unsicher zustand
  [[ "$MODUS" != ausfuehrer ]] || zustand_vertraut "$ZUSTAND/$_f" d || unsicher zustand
done
[[ "$MODUS" != ausfuehrer ]] || zustand_vertraut "$ZUSTAND/buildx" d || unsicher zustand
unset _f
exec 9>>"$ZUSTAND/.sperre" || unsicher sperre
flock -n 9 || ablehnen sperre
ST="$(date -u +%Y%m%dT%H%M%SZ)"
LAUFLOG="$ZUSTAND/logs/$ST-$AKTION.log"
: >>"$LAUFLOG" || unsicher zustand
ARBEIT="$(mktemp -d "$ZUSTAND/arbeit.XXXXXX")" || unsicher zustand

# Nur fest benannte Dateien; Tor-eigener Zustand wird streng gelesen.
NUMMER_DATEI="$ZUSTAND/letzte-nummer" VERLAUF="$ZUSTAND/verlauf" AKTUELL="$ZUSTAND/kandidat-aktuell"
LAUFEND="$ZUSTAND/laufend" DIENST=centric-dp-web

atomar_schreiben() { # $1 Ziel, stdin Inhalt
  local t
  t="$(mktemp "$1.neu.XXXXXX")" && cat >"$t" && mv -f -- "$t" "$1"
}

# Kopiert EINGANG/<name> nach ARBEIT/<name>, höchstens $2 Bytes (lib/einlesen.py: O_NOFOLLOW, O_NONBLOCK, geprüft
# wird der offene Deskriptor; nur reguläre Dateien mit genau einem Link).
einlesen() {
  [[ "$1" =~ ^[a-z.]+$ ]] || return 1
  "$PYTHON" -I -S "$WURZEL/lib/einlesen.py" "$EINGANG" "$1" "$ARBEIT/$1" "$2" </dev/null >/dev/null 2>&1
}

# Sperrliste des Tors: muss existieren; nur Zeilen „commit <40hex>“, „quelle <64hex>“, „bild sha256:<64hex>“.
SPERREN=()
sperrliste_laden() {
  local f="$WURZEL/sperrliste" z
  code_vertraut "$f" f || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^(commit\ [0-9a-f]{40}|quelle\ [0-9a-f]{64}|bild\ sha256:[0-9a-f]{64})$ ]] || return 1
    SPERREN+=("$z")
  done <"$f"
}
gesperrt() { local e; for e in "${SPERREN[@]+"${SPERREN[@]}"}"; do [[ "$e" == "$1 $2" ]] && return 0; done; return 1; }
sperrliste_laden || unsicher sperrliste

letzte_nummer() {
  local n
  vertraut_datei "$NUMMER_DATEI" || return 1
  n="$(cat -- "$NUMMER_DATEI")" || return 1
  [[ "$n" =~ ^(0|[1-9][0-9]{0,8})$ ]] || return 1
  printf '%s' "$n"
}

# Verlauf: „ausgeliefert <nummer> <commit> <quelle> <bild> <stempel>“ oder „rueckweg 0 …“. Ungültig ⇒ unsicher.
# Ausführer-Modus: keine Nummer (immer 0), „ausgeliefert“ trägt zusätzlich „rueckweg=erlaubt|gesperrt“, und
# „start 0 <revision|Nullen> <Nullen> <bild> <stempel>“ ist der Startvermerk der Installation.
VERLAUF_ZEILEN=()
verlauf_laden() {
  local z
  VERLAUF_ZEILEN=()
  [[ -e "$VERLAUF" ]] || return 0
  vertraut_datei "$VERLAUF" || return 1
  local rumpf='\ [0-9a-f]{40}\ [0-9a-f]{64}\ sha256:[0-9a-f]{64}\ [0-9]{8}T[0-9]{6}Z' muster
  if [[ "$MODUS" == ausfuehrer ]]; then
    muster="^(ausgeliefert\\ 0$rumpf\\ rueckweg=(erlaubt|gesperrt)|(rueckweg|quittiert|start)\\ 0$rumpf)\$"
  else
    muster="^(ausgeliefert\\ [1-9][0-9]{0,8}|rueckweg\ 0|quittiert\ 0)$rumpf\$"
  fi
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ "$z" =~ $muster ]] || return 1
    VERLAUF_ZEILEN+=("$z")
  done <"$VERLAUF"
}

# Kandidat: kandidaten/<64hex> mit vier Zeilen (älteres Tor) oder fünf Zeilen (mit pruefstufe=<n>).
# Prüfstufe = Version der Abnahme: 1 nur anmeldefreie Probe (smoke), 2 mit Laufzeitprüfung des Abbildes (pruefung/abbild.mjs).
# Bei jeder Verschärfung der Abnahme erhöhen. Ein „abgenommen“ aus einer anderen Stufe (auch ohne Angabe: älteres Tor, vor einer
# Neuinstallation) gilt beim Lesen als „gebaut“: Es muss mit dem jetzigen Tor neu abgenommen werden, bevor ausgeliefert werden kann.
# Der Ablauf von ausliefern und rueckweg bleibt dafür unverändert (er verlangt weiter K_STATUS == abgenommen).
PRUEFSTUFE=2
K_COMMIT="" K_QUELLE="" K_BILD="" K_STATUS="" K_STUFE=""
kandidat_lesen() { # $1 64hex
  local f="$ZUSTAND/kandidaten/$1"
  local -a z
  [[ "$1" =~ ^[0-9a-f]{64}$ ]] && vertraut_datei "$f" || return 1
  mapfile -t z <"$f"
  ((${#z[@]} == 4 || ${#z[@]} == 5)) || return 1
  [[ "${z[0]}" =~ ^commit=([0-9a-f]{40})$ ]] && K_COMMIT="${BASH_REMATCH[1]}" || return 1
  [[ "${z[1]}" =~ ^quelle-sha256=([0-9a-f]{64})$ ]] && K_QUELLE="${BASH_REMATCH[1]}" || return 1
  [[ "${z[2]}" == "bild-id=sha256:$1" ]] && K_BILD="sha256:$1" || return 1
  [[ "${z[3]}" =~ ^status=(gebaut|abgenommen)$ ]] && K_STATUS="${BASH_REMATCH[1]}" || return 1
  K_STUFE=1
  if ((${#z[@]} == 5)); then [[ "${z[4]}" =~ ^pruefstufe=([0-9]{1,3})$ ]] && K_STUFE="${BASH_REMATCH[1]}" || return 1; fi
  [[ "$K_STATUS" != abgenommen || "$K_STUFE" == "$PRUEFSTUFE" ]] || K_STATUS=gebaut
}
kandidat_schreiben() { # commit quelle bild status
  printf 'commit=%s\nquelle-sha256=%s\nbild-id=%s\nstatus=%s\npruefstufe=%s\n' "$1" "$2" "$3" "$4" "$PRUEFSTUFE" | atomar_schreiben "$ZUSTAND/kandidaten/${3#sha256:}"
}

# Bild lokal genau mit dieser ID und den Labels des Tors?
bild_passt() { # bild commit quelle
  local x
  x="$("$DOCKER" image inspect -f '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "de.centric.tor.quelle"}}' "$1" 2>>"$LAUFLOG")" || return 1
  [[ "$x" == "$1 $2 $3" ]]
}

zeit_s() { # ISO-Zeit (UTC, Z) → Sekunden; streng, mit Rückprobe (kein 30. Februar)
  local s
  [[ "$1" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || return 1
  local x="${1%Z}"
  s="$(date -u -d "${x/T/ } UTC" +%s 2>/dev/null)" || return 1
  [[ "$(date -u -d "@$s" +%Y-%m-%dT%H:%M:%SZ)" == "$1" ]] || return 1
  printf '%s' "$s"
}

# Sammelfreigabe (genau diese Bytes werden signiert):
#   CENTRIC-SAMMELFREIGABE 1
#   nummer=<1..999999999, ohne führende Null>
#   commit=<40 hex>
#   quelle-sha256=<64 hex>
#   bild-id=sha256:<64 hex>
#   ausgestellt=<JJJJ-MM-TTThh:mm:ssZ>
#   gueltig-bis=<JJJJ-MM-TTThh:mm:ssZ>   (nach ausgestellt, höchstens 72 h danach)
#   pakete=<Kennung>[,<Kennung>…]         (nur Anzeige/Protokoll; [A-Za-z0-9._-], höchstens 50)
M_NUMMER="" M_COMMIT="" M_QUELLE="" M_BILD="" M_AUS="" M_BIS="" M_PAKETE=""
manifest_lesen() {
  local f="$1"
  local -a z
  mapfile -t z <"$f" 2>/dev/null || return 1
  ((${#z[@]} == 8)) || return 1
  [[ "${z[0]}" == "CENTRIC-SAMMELFREIGABE 1" ]] || return 1
  [[ "${z[1]}" =~ ^nummer=([1-9][0-9]{0,8})$ ]] && M_NUMMER="${BASH_REMATCH[1]}" || return 1
  [[ "${z[2]}" =~ ^commit=([0-9a-f]{40})$ ]] && M_COMMIT="${BASH_REMATCH[1]}" || return 1
  [[ "${z[3]}" =~ ^quelle-sha256=([0-9a-f]{64})$ ]] && M_QUELLE="${BASH_REMATCH[1]}" || return 1
  [[ "${z[4]}" =~ ^bild-id=(sha256:[0-9a-f]{64})$ ]] && M_BILD="${BASH_REMATCH[1]}" || return 1
  [[ "${z[5]}" =~ ^ausgestellt=(.+)$ ]] && M_AUS="${BASH_REMATCH[1]}" || return 1
  [[ "${z[6]}" =~ ^gueltig-bis=(.+)$ ]] && M_BIS="${BASH_REMATCH[1]}" || return 1
  [[ "${z[7]}" =~ ^pakete=([A-Za-z0-9._-]{1,32}(,[A-Za-z0-9._-]{1,32}){0,49})$ ]] && M_PAKETE="${BASH_REMATCH[1]}" || return 1
  # Kanonisch: neu geschrieben muss es Byte für Byte gleich sein (kein CR, keine NUL, Zeilenende am Schluss).
  printf 'CENTRIC-SAMMELFREIGABE 1\nnummer=%s\ncommit=%s\nquelle-sha256=%s\nbild-id=%s\nausgestellt=%s\ngueltig-bis=%s\npakete=%s\n' \
    "$M_NUMMER" "$M_COMMIT" "$M_QUELLE" "$M_BILD" "$M_AUS" "$M_BIS" "$M_PAKETE" | cmp -s - "$f"
}

# Frist: ausgestellt höchstens 5 min in der Zukunft, gültig-bis in der Zukunft, Dauer > 0 und ≤ 72 h.
frist_gilt() {
  local jetzt aus bis
  jetzt="$(date -u +%s)" && aus="$(zeit_s "$M_AUS")" && bis="$(zeit_s "$M_BIS")" || return 1
  ((aus <= jetzt + 300 && bis > jetzt && bis > aus && bis - aus <= 72 * 3600))
}

# Vor jedem Schalten: kein unterbrochener Lauf (LAUFEND bleibt nach Abbruch oder unklarem Ende stehen und wird nur
# von Hand nach Prüfung entfernt) und das laufende Bild ist das zuletzt im Verlauf vermerkte. Sonst fail-closed.
stand_abgleichen() {
  local l
  [[ ! -e "$LAUFEND" && ! -L "$LAUFEND" ]] || return 1
  ((${#VERLAUF_ZEILEN[@]} > 0)) || return 0
  l="${VERLAUF_ZEILEN[-1]}"
  read -r _ _ _ _ l _ <<<"$l"
  [[ "$("$DOCKER" inspect -f '{{.Image}}' "$DIENST" 2>>"$LAUFLOG")" == "$l" ]]
}
# Ab hier bis zum Vermerk im Verlauf: keine Unterbrechung durch Signale (sudo leitet TERM/HUP/INT weiter).
# Der Schalter erbt die Ignorierung und läuft zu Ende; ein harter Abbruch (KILL, Strom) hinterlässt LAUFEND.
kritisch_beginnen() { # art nummer commit quelle bild
  trap '' INT TERM HUP QUIT
  trap '' PIPE
  printf 'begonnen %s %s %s %s %s %s\n' "$1" "$2" "$3" "$4" "$5" "$ST" | atomar_schreiben "$LAUFEND"
}

schalter() { # commit quelle bild [rueckweg]
  local heim="$ZUSTAND/schalter"
  # Ausführer-Modus (N6): Heim des Betriebskontos, damit der Kopienschlüssel gefunden und der Rückwegsatz verschlüsselt wird.
  [[ "$MODUS" != ausfuehrer ]] || heim="${KONF[HEIM]}"
  local -a umg=(PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C.UTF-8 HOME="$heim"
    CENTRIC_VERZ="${KONF[VERZ]}" CENTRIC_COMPOSE="$WURZEL/compose.yml" CENTRIC_BILD_ID="$3"
    CENTRIC_QUELLARCHIV="$ZUSTAND/quellen/$2.tar" CENTRIC_SICHERUNG_VERZ="${KONF[SICHERUNG_VERZ]}"
    CENTRIC_SICHERUNG_KONFIG="${KONF[SICHERUNG_KONFIG]}" CENTRIC_FREIGABEN="${KONF[FREIGABEN]}")
  # M-3: Der Schalter (docker compose) benutzt dieselbe Docker-Konfiguration wie das Tor, nie die aus dem Heim.
  [[ "$MODUS" != ausfuehrer ]] || umg+=(DOCKER_CONFIG="$DOCKER_CONFIG" BUILDX_CONFIG="$BUILDX_CONFIG" BUILDX_BUILDER="$BUILDX_BUILDER")
  # ED-7 A: Spiegel für den Inhaltsvergleich und Ergebnisdatei der Rückweg-Automatik (nur gesetzt, wenn der Ausführer sie anlegt).
  [[ "$MODUS" != ausfuehrer ]] || umg+=(CENTRIC_SPIEGEL="$SPIEGEL")
  [[ -z "${RW_ERGEBNIS_DATEI:-}" ]] || umg+=(CENTRIC_RW_ERGEBNIS="$RW_ERGEBNIS_DATEI")
  # Nur wenn root ausführt (geparkter Modus): Sicherung als Betriebskonto.
  [[ "$MODUS" == ausfuehrer ]] || umg+=(CENTRIC_SICHERUNG_BENUTZER="${KONF[SICHERUNG_BENUTZER]}")
  if [[ "${4:-}" == rueckweg ]]; then
    umg+=(CENTRIC_TOR_RUECKWEG=1) # Rückweg: das Bild gibt es schon, ein Quellarchiv ist nicht nötig
  else
    vertraut_datei "$ZUSTAND/quellen/$2.tar" || return 9
  fi
  /usr/bin/env -i "${umg[@]}" "$SCHALTER" "$1" "$2" --ausfuehren </dev/null >>"$LAUFLOG" 2>&1
}

# Bau eines geprüften Kontexts ($ARBEIT/kontext, $ARBEIT/quelle.tar) mit dem Dockerfile DES TORS; endet immer.
bauen() { # commit quelle
  local C="$1" Q="$2" B
  "$DOCKER" build --no-cache -f "$WURZEL/Dockerfile" --iidfile "$ARBEIT/iid" \
    --label "org.opencontainers.image.revision=$C" --label "de.centric.tor.quelle=$Q" \
    --build-arg "VITE_ANWENDUNG_URL=${KONF[ANWENDUNG_URL]}" --build-arg "VITE_KONTAKT_MAIL=${KONF[KONTAKT_MAIL]}" \
    -t "centric-tor-kandidat:${C:0:12}" "$ARBEIT/kontext" </dev/null >>"$LAUFLOG" 2>&1 || antwort 5 GESCHEITERT bau "commit=$C"
  B="$(head -c 100 -- "$ARBEIT/iid" 2>/dev/null)"
  [[ "$B" =~ ^sha256:[0-9a-f]{64}$ ]] || antwort 5 GESCHEITERT bau "commit=$C"
  ! gesperrt bild "$B" || ablehnen gesperrt "bild=$B"
  bild_passt "$B" "$C" "$Q" || antwort 5 GESCHEITERT bild "commit=$C"
  cp -- "$ARBEIT/quelle.tar" "$ZUSTAND/quellen/$Q.tar.neu" && chmod 600 "$ZUSTAND/quellen/$Q.tar.neu" &&
    mv -f -- "$ZUSTAND/quellen/$Q.tar.neu" "$ZUSTAND/quellen/$Q.tar" || unsicher zustand
  kandidat_schreiben "$C" "$Q" "$B" gebaut || unsicher zustand
  [[ "$MODUS" != ausfuehrer ]] || folge_anfuegen "${B#sha256:}" || unsicher zustand
  printf '%s\n' "${B#sha256:}" | atomar_schreiben "$AKTUELL" || unsicher zustand
  antwort 0 OK gebaut "commit=$C" "quelle=$Q" "bild=$B"
}

# ======================================================================
case "$AKTION" in
status)
  [[ "$MODUS" != ausfuehrer ]] || ausfuehrer_status
  n="$(letzte_nummer)" || unsicher nummer
  verlauf_laden || unsicher verlauf
  k=keiner ks=-
  if [[ -e "$AKTUELL" ]]; then
    vertraut_datei "$AKTUELL" && k="$(cat -- "$AKTUELL")" && kandidat_lesen "$k" || unsicher kandidat
    ks="$K_STATUS"
  fi
  a=keiner
  ((${#VERLAUF_ZEILEN[@]} == 0)) || { a="${VERLAUF_ZEILEN[-1]}"; a="${a#* * }"; a="${a%% *}"; }
  u=nein
  [[ ! -e "$LAUFEND" && ! -L "$LAUFEND" ]] || u=ja
  antwort 0 OK status "nummer=$n" "kandidat=$k" "kandidat-status=$ks" "aktiv=$a" "sperren=${#SPERREN[@]}" "unterbrochen=$u"
  ;;

kandidat)
  [[ "$MODUS" != ausfuehrer ]] || ausfuehrer_kandidat "${ARGS[0]}"
  einlesen kandidat.anfrage 256 || ungueltig eingang
  mapfile -t z <"$ARBEIT/kandidat.anfrage"
  ((${#z[@]} == 2)) || ungueltig format
  [[ "${z[0]}" =~ ^commit=([0-9a-f]{40})$ ]] && C="${BASH_REMATCH[1]}" || ungueltig format
  [[ "${z[1]}" =~ ^quelle-sha256=([0-9a-f]{64})$ ]] && Q="${BASH_REMATCH[1]}" || ungueltig format
  printf 'commit=%s\nquelle-sha256=%s\n' "$C" "$Q" | cmp -s - "$ARBEIT/kandidat.anfrage" || ungueltig format
  ! gesperrt commit "$C" || ablehnen gesperrt "commit=$C"
  ! gesperrt quelle "$Q" || ablehnen gesperrt "quelle=$Q"
  einlesen quelle.tar $((512 * 1024 * 1024)) || ungueltig eingang
  [[ "$(sha256sum -- "$ARBEIT/quelle.tar" | cut -d' ' -f1)" == "$Q" ]] || ablehnen pruefsumme "commit=$C"
  # Entpacken ohne Rechte (als root: Benutzer nobody), ohne Eigentümer und Rechte aus dem Archiv.
  mkdir -m 755 "$ARBEIT/kontext" || unsicher zustand
  chmod 711 "$ARBEIT" && chmod 644 "$ARBEIT/quelle.tar" || unsicher zustand
  if ((EUID == 0)); then
    chown 65534:65534 "$ARBEIT/kontext" || unsicher zustand
    entp=(setpriv --reuid=65534 --regid=65534 --clear-groups --no-new-privs)
  else
    entp=()
  fi
  "${entp[@]}" tar --no-same-owner --no-same-permissions -xf "$ARBEIT/quelle.tar" -C "$ARBEIT/kontext" >>"$LAUFLOG" 2>&1 ||
    ablehnen archiv "commit=$C"
  # U5: Abhängigkeiten nur aus der Registry, keine git/http/file-Quellen (als nobody geprüft).
  "${entp[@]}" "$PYTHON" -I -S "$WURZEL/lib/lockfile.py" "$ARBEIT/kontext" </dev/null >>"$LAUFLOG" 2>&1 || ablehnen lockfile "commit=$C"
  chmod 700 "$ARBEIT" || unsicher zustand
  bauen "$C" "$Q"
  ;;

abnahme)
  vertraut_datei "$AKTUELL" || ablehnen kandidat
  k="$(head -c 65 -- "$AKTUELL")"
  kandidat_lesen "$k" || unsicher kandidat
  ! gesperrt commit "$K_COMMIT" && ! gesperrt quelle "$K_QUELLE" && ! gesperrt bild "$K_BILD" || ablehnen gesperrt "bild=$K_BILD"
  bild_passt "$K_BILD" "$K_COMMIT" "$K_QUELLE" || ablehnen bild "bild=$K_BILD"
  NAME=centric-tor-abnahme
  "$DOCKER" rm -f "$NAME" >>"$LAUFLOG" 2>&1
  if [[ "$MODUS" == ausfuehrer ]]; then
    # Ohne root kann das Tor keine Verzeichnisse an die Dienst-uid geben: flüchtige Ablage im Arbeitsspeicher.
    ablage=(--tmpfs "/data:uid=1000,gid=1000,mode=0700,size=256m" --tmpfs "/zustand:uid=1000,gid=1000,mode=0700,size=64m")
  else
    mkdir -m 700 "$ARBEIT/data" "$ARBEIT/zustand" || unsicher zustand
    if ((EUID == 0)); then chown 1000:1000 "$ARBEIT/data" "$ARBEIT/zustand" && chmod 711 "$ARBEIT" || unsicher zustand; fi
    ablage=(-v "$ARBEIT/data:/data" -v "$ARBEIT/zustand:/zustand")
  fi
  # Wegwerfgeheimnisse nur für diesen Container (Pfeffer, Verwalterschlüssel der Laufzeitprüfung); nie in Ausgabe oder Protokoll.
  { printf 'CENTRIC_PFEFFER=%s\n' "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"; printf 'CENTRIC_ADMIN=%s\n' "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
    printf 'CENTRIC_VERTRAUTE_PROXYS=127.0.0.1\n'; } >"$ARBEIT/abnahme.env" || unsicher zustand
  # Die Gesundheitsprüfung des Abbildes (HEALTHCHECK im Dockerfile) läuft hier im Sekundentakt, damit sie abgewartet werden kann.
  "$DOCKER" run -d --name "$NAME" --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
    --user 1000:1000 --tmpfs /tmp --pids-limit 512 --memory 1024m --cpus 1 --env-file "$ARBEIT/abnahme.env" \
    --health-interval 2s --health-timeout 5s --health-start-period 1s --health-retries 3 \
    -e NODE_ENV=production -e PORT=3000 -e CENTRIC_DATEN=/data -e CENTRIC_ABLAGE=dateien -e CENTRIC_ZUSTAND=/zustand \
    "${ablage[@]}" "$K_BILD" </dev/null >>"$LAUFLOG" 2>&1 || antwort 5 GESCHEITERT start "bild=$K_BILD"
  bereit=0
  for _ in $(seq 60); do
    if "$DOCKER" logs "$NAME" 2>&1 | grep -q "CENTRIC läuft auf Port"; then bereit=1; break; fi
    [[ "$("$DOCKER" inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" == true ]] || break
    sleep 2
  done
  ((bereit)) || antwort 5 GESCHEITERT start "bild=$K_BILD"
  # Die Gesundheitsprüfung des Abbildes selbst muss „healthy“ melden (nicht nur der Start der Anwendung).
  gesund=""
  for _ in $(seq 30); do
    gesund="$("$DOCKER" inspect -f '{{.State.Health.Status}}' "$NAME" 2>/dev/null)"
    [[ "$gesund" != healthy && "$gesund" != unhealthy ]] || break
    sleep 2
  done
  [[ "$gesund" == healthy ]] || antwort 5 GESCHEITERT gesundheit "bild=$K_BILD"
  "$DOCKER" exec -i "$NAME" node --input-type=module - <"$WURZEL/pruefung/smoke.mjs" >>"$LAUFLOG" 2>&1 || antwort 5 GESCHEITERT smoke "bild=$K_BILD"
  # Laufzeitprüfung des Abbildes (Importhülle, alle Module, Urlaubskonto, Anmeldung, Schalter, Ablage, Fäden). Ein gebautes,
  # aber funktional defektes Abbild wird hier nicht abgenommen. Die Einzelheiten stehen im Lauflog dieser Abnahme.
  # Als Datei in /tmp des Containers (flüchtig) und nicht über stdin mit --input-type: Fäden und Kindprozesse des Servers erben diese Option, und Node
  # weist sie dort ab; die Schichtprüfung im Faden könnte so nie laufen.
  # Maßgeblich ist die Schlusszeile „ABBILD OK“ und keine Zeile „FEHLER“, nicht der Exit-Code allein: Ein Modul, das beim Import
  # process.exit(0) ruft, beendete das Skript sonst mit 0 ohne den Rest geprüft zu haben.
  abbild_aus="$ARBEIT/abbild.aus"
  # Äußerer Zeitgeber: abbild.mjs begrenzt sich selbst (420 s), aber eine Schleife vor dem ersten Zeitgeber oder ein hängender
  # docker exec dürfte die Abnahme nicht aufhalten. Ohne externes Werkzeug (timeout ist nicht im Vertrauenskreis des Tors):
  # Der Aufruf läuft im Hintergrund, die Frist wird in Fünftelsekunden gezählt. Nach Ablauf wird der Client beendet; den Container
  # entfernt der Aufräumer.
  ABBILD_FRIST=480
  "$DOCKER" exec -i "$NAME" sh -c 'cat >/tmp/abbild.mjs && exec node /tmp/abbild.mjs' <"$WURZEL/pruefung/abbild.mjs" >"$abbild_aus" 2>&1 &
  abbild_pid=$!
  for ((_s = 0; _s < ABBILD_FRIST * 5; _s++)); do   # Takt 0,2 s: eine sofort fertige Prüfung hält die Abnahme nicht eine volle Sekunde auf
    kill -0 "$abbild_pid" 2>/dev/null || break
    sleep 0.2
  done
  if kill -0 "$abbild_pid" 2>/dev/null; then
    kill -KILL "$abbild_pid" 2>/dev/null
    wait "$abbild_pid" 2>/dev/null
    cat -- "$abbild_aus" >>"$LAUFLOG" 2>/dev/null
    antwort 5 GESCHEITERT abbild "bild=$K_BILD frist=${ABBILD_FRIST}s"
  fi
  wait "$abbild_pid"
  abbild_rc=$?
  cat -- "$abbild_aus" >>"$LAUFLOG" 2>/dev/null   # abbild.mjs gibt keine Zugangscodes, Token oder Schlüssel aus (maskiert)
  ((abbild_rc == 0)) && [[ "$(tail -n 1 -- "$abbild_aus")" == "ABBILD OK" ]] && ! grep -q '^FEHLER' -- "$abbild_aus" || antwort 5 GESCHEITERT abbild "bild=$K_BILD"
  # Fehlende Module melden sich zuerst im Protokoll des Servers (ERR_MODULE_NOT_FOUND), auch wenn der Weg selbst abgefangen wird.
  serverlog="$("$DOCKER" logs "$NAME" 2>&1)" || antwort 5 GESCHEITERT protokoll "bild=$K_BILD"
  ! grep -qE 'ERR_MODULE_NOT_FOUND|Cannot find (module|package)' <<<"$serverlog" || antwort 5 GESCHEITERT modulfehler "bild=$K_BILD"
  [[ "$("$DOCKER" inspect -f '{{.State.Running}} {{.RestartCount}}' "$NAME" 2>/dev/null)" == "true 0" ]] || antwort 5 GESCHEITERT lauf "bild=$K_BILD"
  kandidat_schreiben "$K_COMMIT" "$K_QUELLE" "$K_BILD" abgenommen || unsicher zustand
  antwort 0 OK abgenommen "commit=$K_COMMIT" "bild=$K_BILD"
  ;;

ausliefern)
  [[ "$MODUS" != ausfuehrer ]] || ausfuehrer_ausliefern "${ARGS[0]}" "${ARGS[1]}" "${ARGS[2]#rueckweg=}"
  einlesen freigabe.manifest 1024 || ungueltig eingang
  einlesen freigabe.manifest.sig 4096 || ungueltig eingang
  manifest_lesen "$ARBEIT/freigabe.manifest" || ungueltig format
  signatur_pruefen "$ARBEIT/freigabe.manifest" "$ARBEIT/freigabe.manifest.sig" || ablehnen signatur
  # Ab hier sind die Werte vom Betreiber signiert und dürfen ins Protokoll.
  frist_gilt || ablehnen frist "nummer=$M_NUMMER"
  n="$(letzte_nummer)" || unsicher nummer
  ((M_NUMMER > n)) || ablehnen nummer "nummer=$M_NUMMER" "letzte=$n"
  ! gesperrt commit "$M_COMMIT" || ablehnen gesperrt "nummer=$M_NUMMER" "commit=$M_COMMIT"
  ! gesperrt quelle "$M_QUELLE" || ablehnen gesperrt "nummer=$M_NUMMER" "quelle=$M_QUELLE"
  ! gesperrt bild "$M_BILD" || ablehnen gesperrt "nummer=$M_NUMMER" "bild=$M_BILD"
  verlauf_laden || unsicher verlauf
  stand_abgleichen || unsicher stand "nummer=$M_NUMMER"
  for z in "${VERLAUF_ZEILEN[@]+"${VERLAUF_ZEILEN[@]}"}"; do
    [[ "$z" != ausgeliefert\ *\ "$M_COMMIT"\ * && "$z" != *" $M_BILD "* ]] || ablehnen verwendet "nummer=$M_NUMMER"
  done
  kandidat_lesen "${M_BILD#sha256:}" || ablehnen kandidat "nummer=$M_NUMMER"
  [[ "$K_COMMIT" == "$M_COMMIT" && "$K_QUELLE" == "$M_QUELLE" ]] || ablehnen kandidat "nummer=$M_NUMMER"
  [[ "$K_STATUS" == abgenommen ]] || ablehnen abnahme "nummer=$M_NUMMER"
  bild_passt "$M_BILD" "$M_COMMIT" "$M_QUELLE" || ablehnen bild "nummer=$M_NUMMER"
  vertraut_datei "$ZUSTAND/quellen/$M_QUELLE.tar" || ablehnen quelle "nummer=$M_NUMMER"
  kritisch_beginnen ausliefern "$M_NUMMER" "$M_COMMIT" "$M_QUELLE" "$M_BILD" || unsicher laufend
  # Einmalig: die Nummer gilt als verbraucht, bevor irgendetwas umgeschaltet wird (auch bei Fehlschlag).
  printf '%s\n' "$M_NUMMER" | atomar_schreiben "$NUMMER_DATEI" || antwort 8 FEHLER nummer "nummer=$M_NUMMER"
  printf '%s VERBRAUCHT nummer nummer=%s commit=%s bild=%s pakete=%s\n' "$ST" "$M_NUMMER" "$M_COMMIT" "$M_BILD" "$M_PAKETE" >>"$PROTOKOLL"
  schalter "$M_COMMIT" "$M_QUELLE" "$M_BILD"
  rc=$?
  case "$rc" in
    0 | 3)
      printf 'ausgeliefert %s %s %s %s %s\n' "$M_NUMMER" "$M_COMMIT" "$M_QUELLE" "$M_BILD" "$ST" >>"$VERLAUF" || antwort 8 FEHLER verlauf "nummer=$M_NUMMER"
      rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "nummer=$M_NUMMER"
      if ((rc == 3)); then antwort 0 OK ausgeliefert-nacharbeit "nummer=$M_NUMMER" "bild=$M_BILD"; fi
      antwort 0 OK ausgeliefert "nummer=$M_NUMMER" "bild=$M_BILD" ;;
    1 | 4) rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "nummer=$M_NUMMER"
      antwort 5 GESCHEITERT "schalter-$rc" "nummer=$M_NUMMER" ;;
    7) antwort 8 FEHLER dienst-gestoert "nummer=$M_NUMMER" ;; # ED-7 A: kein automatischer Rückweg, LAUFEND bleibt
    *) antwort 8 FEHLER "schalter-$rc" "nummer=$M_NUMMER" ;;
  esac
  ;;

rueckweg)
  verlauf_laden || unsicher verlauf
  [[ "$MODUS" != ausfuehrer ]] || ((${#VERLAUF_ZEILEN[@]} > 0)) || unsicher startvermerk
  stand_abgleichen || unsicher stand
  ((${#VERLAUF_ZEILEN[@]} >= 2)) || ablehnen kein-voriger
  letzte="${VERLAUF_ZEILEN[-1]}"
  # Höchstens ein Rückweg in Folge; nach einer Quittung (Notfall) ist er wieder möglich, nie dauerhaft gesperrt.
  [[ "$letzte" == ausgeliefert\ * || "$letzte" == quittiert\ * ]] || ablehnen schon-zurueck
  # Ziel ist der Stand, der vor dem jetzigen tatsächlich lief: die nächste frühere Zeile mit anderem Bild, gleich
  # ob Auslieferung, Rückweg oder Quittung (A, B, rueckweg→A, C ⇒ A, nie B).
  read -r _ _ _ _ jetzt _ <<<"$letzte"
  # M3: Weg von einem als „gesperrt“ ausgelieferten (oder unbekannten) Stand führt nur der Betreiber.
  [[ "$MODUS" != ausfuehrer ]] || [[ "$(stand_flag "$jetzt")" == erlaubt ]] || ablehnen rueckweg-gesperrt "bild=$jetzt"
  # Ein Bild, das ein Rückweg verlassen hat, ist nie Ziel, solange es nicht danach neu ausgeliefert wurde
  # (A, B, rueckweg→A, quittiert A ⇒ kein Ziel B). Rückwärts gehend sammelt „verlassen“ die von späteren Rückwegen
  # verlassenen Bilder; eine spätere Auslieferung desselben Bilds steht davor und wird zuerst geprüft.
  ziel=""
  declare -A verlassen=()
  for ((i = ${#VERLAUF_ZEILEN[@]} - 2; i >= 0; i--)); do
    read -r art _ c _ b _ <<<"${VERLAUF_ZEILEN[i]}"
    # Der Startvermerk ist auch ohne Revision ein Ziel (einmal, siehe unten).
    if [[ "$art" == start && "$b" != "$jetzt" && -z "${verlassen[$b]+x}" ]]; then
      ziel="${VERLAUF_ZEILEN[i]}"
      break
    fi
    if [[ ! "$c" =~ ^0+$ && "$b" != "$jetzt" && -z "${verlassen[$b]+x}" ]]; then # Fremdbild (Nullen) nie
      ziel="${VERLAUF_ZEILEN[i]}"
      break
    fi
    if [[ "$art" == rueckweg ]] && ((i > 0)); then
      read -r _ _ _ _ v _ <<<"${VERLAUF_ZEILEN[i - 1]}"
      verlassen[$v]=1
    fi
  done
  [[ -n "$ziel" ]] || ablehnen kein-voriger
  read -r _ _ C Q B _ <<<"$ziel"
  ! gesperrt commit "$C" && ! gesperrt quelle "$Q" && ! gesperrt bild "$B" || ablehnen gesperrt "bild=$B"
  if [[ "$MODUS" == ausfuehrer ]] && ist_startbild "$B"; then
    start_noch_frei "$B" || ablehnen start-verbraucht "bild=$B"
    startbild_passt "$B" "$C" || ablehnen bild "bild=$B"
  else
    bild_passt "$B" "$C" "$Q" || ablehnen bild "bild=$B"
  fi
  kritisch_beginnen rueckweg 0 "$C" "$Q" "$B" || unsicher laufend
  schalter "$C" "$Q" "$B" rueckweg
  rc=$?
  case "$rc" in
    0 | 3)
      printf 'rueckweg 0 %s %s %s %s\n' "$C" "$Q" "$B" "$ST" >>"$VERLAUF" || antwort 8 FEHLER verlauf "bild=$B"
      rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "bild=$B"
      antwort 0 OK zurueck "commit=$C" "bild=$B" ;;
    1 | 4) rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "bild=$B"
      antwort 5 GESCHEITERT "schalter-$rc" "bild=$B" ;;
    7) antwort 8 FEHLER dienst-gestoert "bild=$B" ;; # ED-7 A: kein automatischer Rückweg, LAUFEND bleibt
    *) antwort 8 FEHLER "schalter-$rc" "bild=$B" ;;
  esac
  ;;

quittieren)
  # NUR für den Betreiber als root (steht nicht in der sudo-Regel des Agenten). Quittiert einen stehenden
  # LAUFEND-Vermerk oder eine Abweichung des laufenden Bilds vom Verlauf: vermerkt den tatsächlich laufenden Stand
  # als „quittiert“. Danach gelten wieder Abgleich, Auslieferung und Rückweg. Ein Bild ohne Labels des Tors wird mit
  # Nullen vermerkt; der Rückweg führt dann auf den letzten Stand des Tors.
  verlauf_laden || unsicher verlauf
  B="$("$DOCKER" inspect -f '{{.Image}}' "$DIENST" 2>>"$LAUFLOG")"
  [[ "$B" =~ ^sha256:[0-9a-f]{64}$ ]] || ablehnen kein-dienst
  x="$("$DOCKER" image inspect -f '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "de.centric.tor.quelle"}}' "$B" 2>>"$LAUFLOG")"
  torbild=ja
  if [[ "$x" =~ ^sha256:[0-9a-f]{64}\ ([0-9a-f]{40})\ ([0-9a-f]{64})$ && "${x%% *}" == "$B" ]]; then C="${BASH_REMATCH[1]}" Q="${BASH_REMATCH[2]}"
  else C="$(printf '0%.0s' {1..40})" Q="$(printf '0%.0s' {1..64})" torbild=nein; fi
  offen=nein
  [[ ! -e "$LAUFEND" && ! -L "$LAUFEND" ]] || offen=ja
  l=""
  ((${#VERLAUF_ZEILEN[@]} == 0)) || read -r _ _ _ _ l _ <<<"${VERLAUF_ZEILEN[-1]}"
  [[ "$offen" == ja || "$l" != "$B" ]] || ablehnen nichts-zu-quittieren
  trap '' INT TERM HUP QUIT
  printf 'quittiert 0 %s %s %s %s\n' "$C" "$Q" "$B" "$ST" >>"$VERLAUF" || antwort 8 FEHLER verlauf "bild=$B"
  if [[ "$offen" == ja ]]; then
    [[ -f "$LAUFEND" && ! -L "$LAUFEND" ]] && mv -f -- "$LAUFEND" "$ZUSTAND/logs/$ST-laufend-quittiert" || antwort 8 FEHLER laufend "bild=$B"
  fi
  antwort 0 OK quittiert "bild=$B" "torbild=$torbild" "laufend=$offen"
  ;;

neustart)
  ausfuehrer_neustart # nur Ausführer-Modus; der geparkte Modus weist „neustart“ schon beim Aufruf ab
  ;;

website)
  ausfuehrer_website "${ARGS[0]}" # ebenso nur Ausführer-Modus
  ;;
esac
antwort 4 FEHLER unerreichbar
