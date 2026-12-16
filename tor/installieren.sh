#!/bin/bash
# =====================================================================
#  installieren.sh — Installation des Tors im Ausführer-Modus (E-DEPLOY-1a, AP6). NOCH NICHT AUSGEFÜHRT.
#  Nur in der gemeinsamen Betreibersitzung (Termius), nach Opus-Review (AP8), als root, aus einem frischen,
#  root-eigenen VOLLEN Klon des freigegebenen Commits, mit Sicherung vorher. Reihenfolge:
#  H4 → H4a (nur K1) → H5a → H6 → Rotation k1, k2, k3 → H4a (alle) → schluessel-entsorgen → H5b.
#  Nach H6 nur aus einem NEUEN Klon (D-1): Der Klon von H4 wird nicht weiterverwendet. Rotation, Entsorgen und
#  Entzug prüfen den Klon wie die Installation, mit dem Commit aus dem Journal. Ein manipuliertes Skript prüft sich
#  nicht selbst: Der neue Klon ist Pflicht, die Prüfung ersetzt ihn nicht.
#
#    installieren.sh trocken     --commit <40hex> --konto <betriebskonto> --startbild sha256:<64hex>
#                                --betreiber-schluessel <pub> [--betreiber-schluessel <pub> …]
#                                [--entwicklung <pub> [--entwicklung-rolle k0|k1]]
#    installieren.sh ausfuehren  (dieselben Angaben; nur als root)
#    installieren.sh schluessel-entsorgen                       (H4a erledigt: private Schlüssel vom Server)
#    installieren.sh schluessel-rotieren --rolle k1|k2|k3 [--ausfuehren]
#    installieren.sh alte-zugaenge-entziehen [--ausfuehren --zweite-sitzung-offen --notzugang-geprueft]   (H6)
#    installieren.sh root-anmeldung-binden [--ausfuehren --root-abgewiesen --notzugang-geprueft]          (M-2b, nach H6, Rotation, PermitRootLogin no)
#    installieren.sh rueckbau-trocken | rueckbau
#
#  Was „ausfuehren“ tut (vorher alles geprüft, vor jeder Änderung ins Journal /var/lib/centric-tor-rueckbau):
#   1. Code des Tors aus diesem Klon nach /opt/centric-tor (tor/lib/baum-bauen.sh; root:root, für andere nicht
#      schreibbar), dazu tor.conf, Sperrliste, Liste der Betreiberschlüssel (Fingerabdrücke). Ausgabe: sha256 je
#      Datei, „tor-baum=“ (Vergleich mit .github/workflows/tor-pruefsumme.yml) und „konfig=“ (N-1).
#   2. Zustand /var/lib/centric-tor (Betriebskonto, 0700) mit Startvermerk des laufenden Bilds (--startbild muss
#      genau das laufende Bild sein: der Betreiber bestätigt es so).
#   3. Website-Verzeichnis und releases/ dem Betriebskonto (nur diese zwei Einträge, ohne -R).
#   4. K1, K2, K3 auf dem Server erzeugen (ed25519). Die privaten Schlüssel gehen NIE auf die Ausgabe: je eine
#      base64-Zeile in /root/centric-tor-schluessel/<rolle>.b64 (0600); angezeigt werden Pfad und Fingerabdruck.
#      Diese Schlüssel sind „vorlaeufig“ (H-2): Sie werden nach H6 ersetzt. Vor H6 nur K1
#      eintragen (Probelauf H5a); nach H6 k1, k2 und k3 rotieren. Bis dahin lehnen ausliefern und website ab.
#   5. authorized_keys des Betriebskontos: je Schlüssel eine Zeile command="/opt/centric-tor/tor-ssh <rolle>",restrict
#      (K1/K2/K3, optional der Entwicklungsrechner, Vorgabe k0 = nur status, E2). Jede Zeile mit ssh-keygen geprüft.
#      Rolle und Fingerabdruck jeder Zeile stehen in /opt/centric-tor/tor-schluessel (root); das Tor und der Entzug
#      nehmen nur diese Zeilen an, die Rotation schreibt die Liste mit.
#   6. Selbstprüfung: tor.sh status als Betriebskonto muss OK melden und denselben tor-baum zeigen; sonst Rückbau.
#  Das Betriebsverzeichnis, die .env, Cron und sshd werden NICHT verändert; Abweichungen sind Mängel.
#  Die Schlüssel von root bleiben unberührt: H6 verlangt, dass dort nur Betreiberschlüssel stehen. Ohne Lesezugriff
#  des Betriebskontos meldet status zugang=abweichung und ausliefern lehnt ab (fail-closed). M-2b ohne Lockerung von
#  /root: Der Betreiber sperrt die root-Anmeldung über SSH selbst (PermitRootLogin no); „root-anmeldung-binden“ prüft
#  das als root (sshd -T, Dateien, Startoptionen) und schreibt in tor.conf ZUGANG_DATEIEN ohne root und SSHD_STAND
#  (lib/sshd-stand.sh). Das Tor verlangt dann statt der Schlüssel von root, dass sich an sshd nichts geändert hat.
#
#  Fail-closed: jede Unklarheit ⇒ Mangel ⇒ keine Änderung. Ein Schritt scheitert ⇒ sofort Rückbau.
#  Rückgabe: 0 gut · 2 Aufruf · 3 Prüfung nicht bestanden · 4 Ausführung gescheitert, Rückbau erfolgt
#            · 8 Rückbau unvollständig: von Hand nach dem Journal
# =====================================================================
# „A && B || mangel“ ist gewollt; Texte in einfachen Anführungszeichen sind Programme für sh/awk.
# shellcheck disable=SC2015,SC2016
set -uo pipefail
umask 022
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

# --- Feste Orte und Werte (nie aus Argumenten oder Umgebung) ---------------------------------------------------------
TOR=/opt/centric-tor
ZUSTAND=/var/lib/centric-tor
JOURNAL=/var/lib/centric-tor-rueckbau
ABLAGE=/root/centric-tor-schluessel
VERZ=/opt/apps/centric-dienstplanung
WEB_DIR=/opt/proxy/sites/centric-website
WEB_HOST=centric-dienstplanung.de
QUELLE_URL=https://github.com/rinats-png/dienstplaner.git
ANWENDUNG_URL=https://app.centric-dienstplanung.de
KONTAKT_MAIL=info@centric-dienstplanung.de
DIENST=centric-dp-web
ROOT_UID=0
ROOT_GID=0
DOCKER_GRUPPE=docker
ROOT_SCHLUESSEL=/root/.ssh/authorized_keys
SSHD_ETC=/etc/ssh
ETC=/etc
PLUGIN_VERZ="/usr/local/lib/docker/cli-plugins /usr/local/libexec/docker/cli-plugins /usr/lib/docker/cli-plugins /usr/libexec/docker/cli-plugins"
# --- Ende der festen Orte ---------------------------------------------------------------------------------------------
NULL40=0000000000000000000000000000000000000000
NULL64=0000000000000000000000000000000000000000000000000000000000000000
PFAD_RE='^/[A-Za-z0-9._/-]+$'
TYP_RE='(ssh-ed25519|sk-ssh-ed25519@openssh\.com|ecdsa-sha2-nistp(256|384|521)|sk-ecdsa-sha2-nistp256@openssh\.com|ssh-rsa)'
TOR_PRAEFIX="command=\"$TOR/tor-ssh "
QUELLE="$(cd "$(dirname -- "$0")/.." && pwd -P)" || exit 2
ST="$(date -u +%Y%m%dT%H%M%SZ)"

aufruf() { echo "AUFRUF: $*" >&2; exit 2; }
MAENGEL=0
mangel() { echo "PRUEFUNG NICHT BESTANDEN: $*"; MAENGEL=$((MAENGEL + 1)); }
ok() { echo "geprüft: $*"; }
hinweis() { echo "HINWEIS: $*"; }
# NOTZUGANG: harte Voraussetzung vor jedem Entzug bestehender Administratorzugänge (alter Zugang der Entwicklung in H6,
# root über SSH in M-2b; ebenso der Betreibertoken auf dem Entwicklungsrechner, den die Entwicklung nicht selbst
# widerruft). Nur der Ersatzweg des Tors selbst ist hier belegbar (H5a: erfolgreiche Abnahme im Protokoll, unten
# geprüft); der Rest ist die ausdrückliche Erklärung des Betreibers mit --notzugang-geprueft. Fehlt eine Voraussetzung:
# Abbruch, nichts entziehen. Der Aufruf ohne --ausfuehren gilt nur als Probe und erklärt nichts.
notzugang_liste() {
  cat <<'TEXT'
VORAUSSETZUNG (hart; fehlt eines, nichts entziehen und nichts binden):
  1. Unabhängiger Notzugang, tatsächlich benutzt: Anmeldung als root an der Konsole des Anbieters (nicht nur das
     Passwort bekannt); Termius als Betriebskonto mit Betreiberschlüssel und `sudo -v`; ein dritter Betreiberschlüssel,
     der nicht auf dem Entwicklungsrechner liegt, ist auffindbar.
  2. Ersatzweg der Auslieferung bestanden: Kandidat und Abnahme über das Tor mit K1 (belegt das Tor selbst, siehe unten).
  3. Ersatzwege der Entwicklung bestanden: `status` mit k0 vom Entwicklungsrechner; dort nur noch als eingeschränktes
     Konto angemeldet (Push, Pull Request, Workflow starten gelingen), danach erst der Betreibertoken widerrufen.
Mit --notzugang-geprueft erklärt der Betreiber 1 und 3 als erfüllt.
TEXT
}

# --- Aufruf: jede Angabe höchstens einmal (außer --betreiber-schluessel), jeder Wert geprüft ---------------------------
MODUS="${1:-}"
shift || true
COMMIT="" KONTO="" STARTBILD="" ENTW="" ENTW_ROLLE="" ROLLE="" AUSFUEHREN=0 ZWEITE=0 ROOT_ABGEWIESEN=0 NOTZUGANG=0
BETREIBER_PUB=()
declare -A GESEHEN=()
while (($#)); do
  o="$1"
  [[ -z "${GESEHEN[$o]+x}" || "$o" == --betreiber-schluessel ]] || aufruf "doppelt: $o"
  GESEHEN[$o]=1
  case "$o" in
    --ausfuehren) AUSFUEHREN=1; shift; continue ;;
    --zweite-sitzung-offen) ZWEITE=1; shift; continue ;;
    --root-abgewiesen) ROOT_ABGEWIESEN=1; shift; continue ;;
    --notzugang-geprueft) NOTZUGANG=1; shift; continue ;;
    --commit | --konto | --startbild | --entwicklung | --entwicklung-rolle | --rolle | --betreiber-schluessel)
      (($# >= 2)) || aufruf "Wert fehlt: $o" ;;
    *) aufruf "unbekannte Angabe: $o" ;;
  esac
  v="$2"
  shift 2
  case "$o" in
    --commit) [[ "$v" =~ ^[0-9a-f]{40}$ ]] || aufruf "--commit: 40 Hex-Zeichen"; COMMIT="$v" ;;
    --konto) [[ "$v" =~ ^[a-z_][a-z0-9_-]{0,31}$ && "$v" != root ]] || aufruf "--konto ungültig"; KONTO="$v" ;;
    --startbild) [[ "$v" =~ ^sha256:[0-9a-f]{64}$ ]] || aufruf "--startbild: sha256:<64 Hex>"; STARTBILD="$v" ;;
    --entwicklung) ENTW="$v" ;;
    --entwicklung-rolle) [[ "$v" == k0 || "$v" == k1 ]] || aufruf "--entwicklung-rolle: k0 oder k1"; ENTW_ROLLE="$v" ;;
    --rolle) [[ "$v" =~ ^k[123]$ ]] || aufruf "--rolle: k1, k2 oder k3"; ROLLE="$v" ;;
    --betreiber-schluessel) BETREIBER_PUB+=("$v") ;;
  esac
done
erlaubt() { # zulässige Angaben des Modus
  local a
  for a in "${!GESEHEN[@]}"; do [[ " $* " == *" $a "* ]] || aufruf "$a gehört nicht zu $MODUS"; done
}
case "$MODUS" in
  trocken | ausfuehren)
    erlaubt --commit --konto --startbild --betreiber-schluessel --entwicklung --entwicklung-rolle
    [[ -n "$COMMIT" && -n "$KONTO" && -n "$STARTBILD" ]] || aufruf "--commit, --konto und --startbild sind Pflicht"
    ((${#BETREIBER_PUB[@]} >= 1 && ${#BETREIBER_PUB[@]} <= 3)) || aufruf "1 bis 3 --betreiber-schluessel"
    [[ -z "$ENTW_ROLLE" || -n "$ENTW" ]] || aufruf "--entwicklung-rolle nur mit --entwicklung"
    ENTW_ROLLE="${ENTW_ROLLE:-k0}" ;;
  schluessel-rotieren) erlaubt --rolle --ausfuehren; [[ -n "$ROLLE" ]] || aufruf "--rolle ist Pflicht" ;;
  alte-zugaenge-entziehen)
    erlaubt --ausfuehren --zweite-sitzung-offen --notzugang-geprueft
    ((AUSFUEHREN == ZWEITE)) || aufruf "--ausfuehren nur zusammen mit --zweite-sitzung-offen (Termius, zweite Sitzung als Rückweg)"
    ((AUSFUEHREN == NOTZUGANG)) || aufruf "--ausfuehren nur zusammen mit --notzugang-geprueft (harte Voraussetzung vor dem Entzug, siehe NOTZUGANG)" ;;
  root-anmeldung-binden)
    erlaubt --ausfuehren --root-abgewiesen --notzugang-geprueft
    ((AUSFUEHREN == ROOT_ABGEWIESEN)) ||
      aufruf "--ausfuehren nur zusammen mit --root-abgewiesen (eine neue Anmeldung als root mit dem Betreiberschlüssel wurde abgewiesen)"
    ((AUSFUEHREN == NOTZUGANG)) || aufruf "--ausfuehren nur zusammen mit --notzugang-geprueft (harte Voraussetzung vor dem Entzug, siehe NOTZUGANG)" ;;
  schluessel-entsorgen | rueckbau-trocken | rueckbau) erlaubt ;;
  *) aufruf "Modus: trocken|ausfuehren|schluessel-entsorgen|schluessel-rotieren|alte-zugaenge-entziehen|root-anmeldung-binden|rueckbau-trocken|rueckbau" ;;
esac
AENDERT=0
case "$MODUS" in ausfuehren | rueckbau | schluessel-entsorgen) AENDERT=1 ;; schluessel-rotieren | alte-zugaenge-entziehen | root-anmeldung-binden) AENDERT=$AUSFUEHREN ;; esac
((AENDERT == 0 || EUID == ROOT_UID)) || aufruf "nur als root"

# --- Hilfen ---------------------------------------------------------------------------------------------------------
# Im Heim des Betriebskontos handelt root nie selbst (Verweise!): lesen und schreiben nur als dieses Konto.
als_konto() { runuser -u "$KONTO" -- /usr/bin/env -i HOME=/nonexistent PATH=/usr/bin:/bin LC_ALL=C "$@"; }
root_eigen() { # pfad d|f|x [uid]: gehört root (oder uid), kein Verweis, für Gruppe und andere nicht schreibbar
  local a
  [[ "$1" == /* && ! -L "$1" ]] || return 1
  case "$2" in d) [[ -d "$1" ]] ;; f) [[ -f "$1" ]] ;; x) [[ -f "$1" && -x "$1" ]] ;; esac || return 1
  a="$(stat -c '%u %a' -- "$1" 2>/dev/null)" || return 1
  [[ "${a%% *}" == "$ROOT_UID" || "${a%% *}" == "${3:-$ROOT_UID}" ]] && (((8#${a##* } & 8#022) == 0))
}
vorfahren_ok() { # pfad [uid]: jedes Elternverzeichnis gehört root (oder uid), kein Verweis, nicht schreibbar (außer Sticky)
  local d="$1" u="${2:-$ROOT_UID}" a m
  [[ "$d" == /* ]] || return 1
  while [[ "$d" != / ]]; do
    d="$(dirname -- "$d")"
    [[ -d "$d" && ! -L "$d" ]] || return 1
    a="$(stat -c '%u %a' -- "$d" 2>/dev/null)" || return 1
    [[ "${a%% *}" == 0 || "${a%% *}" == "$ROOT_UID" || "${a%% *}" == "$u" ]] || return 1
    m=$((8#${a##* }))
    (((m & 8#022) == 0 || (m & 8#1000) != 0)) || return 1
  done
}
qgit() { # git im Klon ohne fremde Konfiguration und ohne Haken
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C HOME=/nonexistent GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GIT_NO_REPLACE_OBJECTS=1 git -c core.hooksPath=/dev/null -c core.fsmonitor=false -c "safe.directory=$QUELLE" -C "$QUELLE" "$@"
}
fingerabdruck() { # "typ blob" → SHA256:… (leer, wenn ungültig)
  local t
  t="$(mktemp)" || return 1
  printf '%s\n' "$1" >"$t"
  ssh-keygen -l -E sha256 -f "$t" 2>/dev/null | awk 'NR == 1 { print $2 }'
  rm -f -- "$t"
}
pub_lesen() { # datei → "typ blob" (genau ein öffentlicher Schlüssel, eine Zeile, ohne Optionen)
  local z
  [[ -f "$1" && ! -L "$1" && "$(wc -l <"$1")" -le 1 ]] || return 1
  z="$(head -c 4096 -- "$1")"
  [[ "$z" =~ ^$TYP_RE\ ([A-Za-z0-9+/]+={0,2})(\ [^[:cntrl:]]*)?$ ]] || return 1
  z="${BASH_REMATCH[1]} ${BASH_REMATCH[3]}"
  [[ -n "$(fingerabdruck "$z")" ]] || return 1
  printf '%s' "$z"
}
journal_lesen() { # Konto und Heim für Rückbau, Rotation und Entzug aus dem Journal, nie aus Argumenten
  [[ -d "$JOURNAL" && ! -L "$JOURNAL" && -f "$JOURNAL/angaben" ]] || { mangel "kein Journal unter $JOURNAL (nicht installiert)"; return; }
  KONTO="$(sed -n 's/^konto=//p' "$JOURNAL/angaben")" HEIM="$(sed -n 's/^heim=//p' "$JOURNAL/angaben")"
  [[ "$KONTO" =~ ^[a-z_][a-z0-9_-]{0,31}$ && "$HEIM" =~ $PFAD_RE ]] || { mangel "Journal unlesbar"; return; }
  AK="$HEIM/.ssh/authorized_keys"
  ok "Journal $JOURNAL (Konto $KONTO)"
}
quelle_aus_journal() { # D-1: auch nach H4 läuft nur der installierte Commit, aus einem geprüften Klon
  COMMIT="$(sed -n 's/^commit=//p' "$JOURNAL/angaben" 2>/dev/null)"
  [[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || { mangel "Journal nennt keinen Commit"; return; }
  quelle_pruefen
}
tor_status() { # als Betriebskonto; Ausgabe: die Zeile des Tors
  als_konto "$TOR/tor.sh" status 2>/dev/null | head -c 1024
}

# --- Prüfungen der Installation ---------------------------------------------------------------------------------------
quelle_pruefen() {
  local x s rc=0
  root_eigen "$QUELLE" d && vorfahren_ok "$QUELLE" || mangel "Klon $QUELLE: gehört nicht root, ist für andere schreibbar oder liegt unsicher"
  x="$(find "$QUELLE" -xdev ! -type l \( ! -uid "$ROOT_UID" -o -perm /022 \) -print -quit 2>/dev/null)"
  [[ -z "$x" ]] || mangel "im Klon gehört etwas nicht root oder ist für andere schreibbar: ${x#"$QUELLE"/}"
  [[ "$(qgit rev-parse --is-shallow-repository 2>/dev/null)" == false ]] || mangel "kein voller Klon (flach oder kein git)"
  [[ "$(qgit remote get-url origin 2>/dev/null)" == "$QUELLE_URL" ]] || mangel "origin des Klons ist nicht $QUELLE_URL"
  [[ "$(qgit rev-parse --verify -q HEAD 2>/dev/null)" == "$COMMIT" ]] || mangel "HEAD des Klons ist nicht $COMMIT"
  s="$(qgit status --porcelain --untracked-files=all --ignored 2>/dev/null)" || s="fehler"
  [[ -z "$s" ]] || mangel "Klon nicht sauber (Änderungen, unversionierte oder ignorierte Dateien)"
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C HOME=/nonexistent GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    /bin/bash "$QUELLE/tor/lib/auf-main.sh" "$QUELLE" "$COMMIT" refs/remotes/origin/main || rc=$?
  ((rc == 0)) || mangel "Commit $COMMIT liegt nicht auf der ersten Elternlinie von origin/main (H-1)"
  ok "Quelle $QUELLE"
}
KONTO_UID="" KONTO_GID="" HEIM="" AK=""
konto_pruefen() {
  local e
  e="$(getent passwd "$KONTO")" || { mangel "Konto $KONTO fehlt"; return; }
  IFS=: read -r _ _ KONTO_UID KONTO_GID _ HEIM _ <<<"$e"
  [[ "$KONTO_UID" =~ ^[0-9]+$ && "$KONTO_UID" != 0 && "$KONTO_GID" =~ ^[0-9]+$ ]] || { mangel "Konto $KONTO ist root oder ungültig"; return; }
  [[ " $(id -nG "$KONTO" 2>/dev/null) " == *" $DOCKER_GRUPPE "* ]] || mangel "Konto $KONTO ist nicht in der Gruppe $DOCKER_GRUPPE"
  [[ "$HEIM" =~ $PFAD_RE && "$HEIM" != *..* && -d "$HEIM" && ! -L "$HEIM" ]] || { mangel "Heim $HEIM fehlt oder ist ungeeignet"; return; }
  [[ "$(stat -c %u -- "$HEIM")" == "$KONTO_UID" ]] && (((8#$(stat -c %a -- "$HEIM") & 8#022) == 0)) && vorfahren_ok "$HEIM" ||
    mangel "Heim $HEIM gehört nicht $KONTO oder ist für andere schreibbar"
  AK="$HEIM/.ssh/authorized_keys"
  als_konto test -f "$AK" -a ! -h "$AK" || mangel "$AK fehlt (der Betreiber meldet sich damit an)"
  als_konto test -f "$HEIM/.config/centric-sicherung/env" || mangel "Sicherungskonfiguration $HEIM/.config/centric-sicherung/env fehlt"
  als_konto test -f "$HEIM/.config/centric-sicherung/kopien.schluessel" ||
    hinweis "kopien.schluessel fehlt: der Rückwegsatz wird nicht verschlüsselt (N6)"
  ok "Konto $KONTO (uid $KONTO_UID, Heim $HEIM)"
}
verz_pruefen() {
  local v="$VERZ" e x
  [[ -d "$v" && ! -L "$v" ]] || { mangel "Betriebsverzeichnis $v fehlt"; return; }
  [[ "$(stat -c %u -- "$v")" == "$KONTO_UID" ]] && (((8#$(stat -c %a -- "$v") & 8#022) == 0)) && vorfahren_ok "$v" "$KONTO_UID" ||
    mangel "$v gehört nicht $KONTO oder ist für andere schreibbar"
  for e in data zustand; do [[ -d "$v/$e" && ! -L "$v/$e" ]] || mangel "$v/$e ist kein echtes Verzeichnis"; done
  for e in .env compose.yml compose.override.yml FREIGEGEBENE-IMAGES.md; do
    [[ -f "$v/$e" && ! -L "$v/$e" ]] || mangel "$v/$e fehlt oder ist ein Verweis"
  done
  [[ ! -f "$v/.env" ]] || [[ "$(stat -c %a -- "$v/.env")" =~ ^6[04]0$ ]] || mangel "$v/.env: Rechte nicht 600 oder 640"
  x="$(find "$v" -mindepth 1 -maxdepth 1 ! -name data ! -name zustand ! -name betrieb-protokoll.log \
    \( -type l -o ! -uid "$KONTO_UID" -o -perm /022 \) -print -quit 2>/dev/null)"
  [[ -z "$x" ]] || mangel "im Betriebsverzeichnis gehört $x nicht $KONTO, ist schreibbar für andere oder ein Verweis (von Hand richten)"
  ok "Betriebsverzeichnis $v"
}
werkzeuge_pruefen() {
  local w p
  for w in docker git curl python3 ssh-keygen flock sha256sum tar runuser getent base64 find install awk; do
    command -v "$w" >/dev/null 2>&1 || mangel "$w fehlt"
  done
  for w in docker git curl ssh-keygen python3; do
    # Systemwerkzeuge gehören uid 0 (ROOT_UID ist im Betrieb dasselbe).
    p="$(realpath -e -- "$(command -v "$w" 2>/dev/null)" 2>/dev/null)" && root_eigen "$p" x 0 && vorfahren_ok "$p" 0 ||
      mangel "$w gehört nicht root oder liegt unsicher"
  done
  for w in $PLUGIN_VERZ; do
    [[ -e "$w" || -L "$w" ]] || continue
    root_eigen "$w" d 0 && vorfahren_ok "$w" 0 || { mangel "Docker-Plugins $w unsicher (M-3)"; continue; }
    for p in "$w"/* "$w"/.[!.]*; do
      [[ -e "$p" || -L "$p" ]] || continue
      p="$(realpath -e -- "$p" 2>/dev/null)" && root_eigen "$p" x 0 && vorfahren_ok "$p" 0 || mangel "Docker-Plugin in $w unsicher (M-3)"
    done
  done
  ok "Werkzeuge und Docker-Plugins"
}
START_REV=""
start_pruefen() {
  local b r
  b="$(docker inspect -f '{{.Image}}' "$DIENST" 2>/dev/null)" || b=""
  [[ "$b" =~ ^sha256:[0-9a-f]{64}$ ]] || { mangel "laufendes Bild von $DIENST nicht ermittelbar"; return; }
  [[ "$b" == "$STARTBILD" ]] || { mangel "--startbild ist nicht das laufende Bild von $DIENST (laufend: $b)"; return; }
  r="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$STARTBILD" 2>/dev/null)" || r=""
  [[ "$r" =~ ^[0-9a-f]{40}$ ]] && START_REV="$r" || START_REV="$NULL40"
  ok "Startbild $STARTBILD (Revision $START_REV)"
}
web_pruefen() {
  local z
  [[ -d "$WEB_DIR" && ! -L "$WEB_DIR" && -d "$WEB_DIR/releases" && ! -L "$WEB_DIR/releases" ]] ||
    { mangel "$WEB_DIR mit releases/ fehlt (erste Einrichtung: deploy/website/website-ausliefern.sh)"; return; }
  vorfahren_ok "$WEB_DIR" "$KONTO_UID" || mangel "Elternverzeichnisse von $WEB_DIR unsicher"
  z="$(readlink -- "$WEB_DIR/aktuell" 2>/dev/null)" && [[ -L "$WEB_DIR/aktuell" && "$z" =~ ^releases/[A-Za-z0-9][A-Za-z0-9._-]*$ &&
    "$z" != *..* && -d "$WEB_DIR/$z" && ! -L "$WEB_DIR/$z" ]] || mangel "$WEB_DIR/aktuell zeigt nicht auf releases/<name>"
  ok "Website-Verzeichnis $WEB_DIR"
}
declare -A BLOECKE=()
BETREIBER_FP=() ENTW_ZEILE="" ENTW_SCHLUESSEL=""
schluessel_pruefen() {
  local f k fp vorhanden
  for f in "${BETREIBER_PUB[@]}"; do
    k="$(pub_lesen "$f")" || { mangel "$f ist kein einzelner öffentlicher Schlüssel"; continue; }
    [[ -z "${BLOECKE[${k#* }]+x}" ]] || { mangel "Schlüssel $f doppelt"; continue; }
    BLOECKE[${k#* }]=1
    fp="$(fingerabdruck "$k")"
    BETREIBER_FP+=("$fp")
    echo "Betreiberschlüssel: $fp"
  done
  if [[ -n "$ENTW" ]]; then
    k="$(pub_lesen "$ENTW")" || { mangel "--entwicklung ist kein einzelner öffentlicher Schlüssel"; return; }
    [[ -z "${BLOECKE[${k#* }]+x}" ]] || { mangel "Entwicklungsschlüssel ist zugleich Betreiberschlüssel"; return; }
    BLOECKE[${k#* }]=1
    ENTW_SCHLUESSEL="$k"
    ENTW_ZEILE="$TOR_PRAEFIX$ENTW_ROLLE\",restrict $k centric-entwicklung"
    echo "Entwicklungsschlüssel ($ENTW_ROLLE): $(fingerabdruck "$k")"
    [[ "$ENTW_ROLLE" == k0 ]] || hinweis "Entwicklungsrechner mit k1 (kandidat, abnahme, rueckweg, neustart): Entscheidung E2"
  fi
  [[ -n "$AK" ]] || return
  vorhanden="$(als_konto cat -- "$AK" 2>/dev/null)" || { mangel "$AK nicht lesbar"; return; }
  ! grep -qF -- "$TOR_PRAEFIX" <<<"$vorhanden" || mangel "$AK enthält schon Zugänge des Tors (erst Rückbau)"
  if [[ -n "$ENTW_SCHLUESSEL" ]] && grep -qF -- "$ENTW_SCHLUESSEL" <<<"$vorhanden"; then
    mangel "der Entwicklungsschlüssel steht schon ohne Zwangsbefehl des Tors in $AK (sshd nähme die erste Zeile)"
  fi
  for fp in "${BETREIBER_FP[@]}"; do
    vorhanden_fp "$fp" "$vorhanden" || hinweis "Betreiberschlüssel $fp steht noch nicht in $AK (vor H6 eintragen)"
  done
}
vorhanden_fp() { # fingerabdruck inhalt: steht ein Schlüssel ohne Optionen mit diesem Fingerabdruck darin?
  local z
  while IFS= read -r z; do
    [[ "$z" =~ ^$TYP_RE\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ ]] || continue
    [[ "$(fingerabdruck "${BASH_REMATCH[1]} ${BASH_REMATCH[3]}")" == "$1" ]] && return 0
  done <<<"$2"
  return 1
}
root_zugang_pruefen() {
  als_konto test -r "$ROOT_SCHLUESSEL" ||
    hinweis "$KONTO kann $ROOT_SCHLUESSEL nicht lesen: status meldet zugang=abweichung, ausliefern lehnt ab, bis root-anmeldung-binden (M-2b) gelaufen ist"
}
inventur() {
  local rc=0
  echo "--- Inventur (nur lesend; nicht ins Repository) ---"
  /usr/bin/env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C /bin/bash "$1" || rc=$?
  echo "--- Ende der Inventur ---"
  ((rc == 0)) || mangel "Inventur unvollständig (Rückgabe $rc): nachsehen, nicht übergehen"
}

# --- Schritte ---------------------------------------------------------------------------------------------------------
schritt() { # beschreibung befehl…: trocken nur Plan; sonst ausführen, bei Fehler Rückbau
  local was="$1"
  shift
  if ((AENDERT == 0)); then printf 'PLAN: %s\n' "$was"; return 0; fi
  printf 'SCHRITT: %s\n' "$was"
  "$@" && return 0
  echo "GESCHEITERT: $was"
  if [[ "$MODUS" == ausfuehren ]]; then rueckbau_jetzt; exit 4; fi
  exit 4
}
merke() { local p; for p in "$@"; do stat -c '%u:%g:%a:%n' -- "$p" >>"$JOURNAL/rechte" || return 1; done; }

# Gibt die Sperrliste des Tors aus (Format von tor.sh: nur commit <40hex>, quelle <64hex>, bild sha256:<64hex>). $1 ruecksprung.sh, $2 Freigabeliste.
sperrliste_schreiben() {
  local tabelle="$1" liste="$2" z id commit st
  [[ -f "$tabelle" && ! -L "$tabelle" && -f "$liste" && ! -L "$liste" ]] || return 1
  printf '# Sperrliste des Tors\n'
  {
    while IFS= read -r z; do
      if [[ "$z" =~ ^[[:space:]]*\$\'(sha256:[0-9a-f]{64})\\t([0-9a-f]{40})\\t ]]; then printf 'bild %s\ncommit %s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"; fi
    done <"$tabelle"
    while IFS='|' read -r _ id commit _ _ st _; do
      id="${id//[[:space:]\`]/}"; commit="${commit//[[:space:]\`]/}"; st="${st//[[:space:]]/}"
      [[ "$st" == gesperrt ]] || continue
      [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]] && printf 'bild %s\n' "$id"
      [[ "$commit" =~ ^[0-9a-f]{40}$ ]] && printf 'commit %s\n' "$commit"
    done <"$liste"
  } | LC_ALL=C sort -u
  # Mindestens die eingebaute Tabelle muss gelesen worden sein: sonst ist die Liste unbrauchbar
  grep -qE '^[[:space:]]*\$.sha256:[0-9a-f]{64}' "$tabelle" || return 1
}

tor_anlegen() {
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-bauen.sh" "$QUELLE" "$TOR" || return 1
  chown -R -h "$ROOT_UID:$ROOT_GID" "$TOR" || return 1
  {
    printf 'MODUS=ausfuehrer\nDOCKER=%s\nGIT=%s\nSSH_KEYGEN=%s\nCURL=%s\n' "$(realpath -e "$(command -v docker)")" \
      "$(realpath -e "$(command -v git)")" "$(realpath -e "$(command -v ssh-keygen)")" "$(realpath -e "$(command -v curl)")"
    printf 'SCHALTER=%s\nZUSTAND=%s\nVERZ=%s\nSICHERUNG_VERZ=%s\n' "$TOR/schalter/autonom/vps-deploy.sh" "$ZUSTAND" "$VERZ" "$TOR/sicherung"
    printf 'SICHERUNG_KONFIG=%s\nFREIGABEN=%s\n' "$HEIM/.config/centric-sicherung/env" "$VERZ/FREIGEGEBENE-IMAGES.md"
    printf 'ANWENDUNG_URL=%s\nKONTAKT_MAIL=%s\nQUELLE_URL=%s\nHEIM=%s\n' "$ANWENDUNG_URL" "$KONTAKT_MAIL" "$QUELLE_URL" "$HEIM"
    printf 'WEB_DIR=%s\nWEB_HOST=%s\nZUGANG_DATEIEN=%s\n' "$WEB_DIR" "$WEB_HOST" "$AK:$ROOT_SCHLUESSEL"
  } >"$TOR/tor.conf" || return 1
  # Die Sperrliste trägt von Anfang an alle Abbilder, die nie wieder Ziel einer Handlung des Tors sein dürfen: die eingebaute Sperrtabelle von
  # ruecksprung.sh und die Zeilen mit Status gesperrt der Freigabeliste (je Abbild Bild-ID und Commit, nur volle Kennungen). Sie prüft das Ziel
  # einer Handlung, nie das laufende Abbild. Fehlt eine der Quellen oder ist sie nicht lesbar, bricht die Installation ab.
  sperrliste_schreiben "$QUELLE/deploy/ruecksprung.sh" "$QUELLE/deploy/FREIGEGEBENE-IMAGES.md" >"$TOR/sperrliste" || return 1
  { printf '# Fingerabdrücke der Betreiberschlüssel (Anmeldung ohne Zwangsbefehl)\n'; printf '%s\n' "${BETREIBER_FP[@]}"; } >"$TOR/betreiber-schluessel" || return 1
  chown "$ROOT_UID:$ROOT_GID" "$TOR/tor.conf" "$TOR/sperrliste" "$TOR/betreiber-schluessel" &&
    chmod 644 "$TOR/tor.conf" "$TOR/sperrliste" "$TOR/betreiber-schluessel"
}
pruefsummen_zeigen() { # verzeichnis
  echo "--- Prüfsummen je Datei (Vergleich: tor-pruefsumme.yml) ---"
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-hash.sh" --liste "$1" || return 1
  BAUM="$(/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-hash.sh" "$1")" && [[ "$BAUM" =~ ^[0-9a-f]{64}$ ]] || return 1
  echo "tor-baum=$BAUM"
  if [[ -f "$1/tor.conf" ]]; then
    echo "konfig=$(/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-hash.sh" --konfig "$1")"
  fi
}
zustand_anlegen() {
  local t
  install -d -o "$KONTO_UID" -g "$KONTO_GID" -m 700 "$ZUSTAND" || return 1
  t="$(mktemp)" || return 1
  printf 'start 0 %s %s %s %s\n' "$START_REV" "$NULL64" "$STARTBILD" "$ST" >"$t" &&
    install -o "$KONTO_UID" -g "$KONTO_GID" -m 600 "$t" "$ZUSTAND/verlauf"
  local rc=$?
  rm -f -- "$t"
  return "$rc"
}
web_umstellen() {
  merke "$WEB_DIR" "$WEB_DIR/releases" || return 1
  chown -h "$KONTO_UID:$KONTO_GID" "$WEB_DIR" "$WEB_DIR/releases" && chmod 755 "$WEB_DIR" "$WEB_DIR/releases"
}
ZEILEN=() TORZEILEN=()
torliste_schreiben() { # zeilen „<rolle> SHA256:<fp> [zusatz]“: atomar, root, für andere nur lesbar
  local t="$TOR/.tor-schluessel.neu"
  { printf '# Zugänge über tor-ssh: Rolle und Fingerabdruck\n'; printf '%s\n' "$@"; } >"$t" &&
    chown "$ROOT_UID:$ROOT_GID" "$t" && chmod 644 "$t" && mv -f -- "$t" "$TOR/tor-schluessel" && return 0
  rm -f -- "$t"
  return 1
}
schluessel_erzeugen() { # Ablage root 0700; private Schlüssel nur als Datei, nie auf der Ausgabe
  local r fp
  install -d -o "$ROOT_UID" -g "$ROOT_GID" -m 700 "$ABLAGE" || return 1
  for r in k1 k2 k3; do
    [[ ! -e "$ABLAGE/$r" && ! -e "$ABLAGE/$r.b64" ]] || return 1
    ssh-keygen -q -t ed25519 -N '' -C "centric-tor-$r" -f "$ABLAGE/$r" </dev/null >/dev/null 2>&1 || return 1
    (umask 077 && base64 -w0 <"$ABLAGE/$r" >"$ABLAGE/$r.b64") && rm -f -- "$ABLAGE/$r" || return 1
    ZEILEN+=("$TOR_PRAEFIX$r\",restrict $(cut -d' ' -f1,2 "$ABLAGE/$r.pub") centric-tor-$r")
    fp="$(ssh-keygen -l -E sha256 -f "$ABLAGE/$r.pub" | awk '{ print $2 }')"
    TORZEILEN+=("$r $fp vorlaeufig")
    echo "$r: $fp privat (base64, eine Zeile): $ABLAGE/$r.b64"
  done
  if [[ -n "$ENTW_ZEILE" ]]; then
    ZEILEN+=("$ENTW_ZEILE")
    TORZEILEN+=("$ENTW_ROLLE $(fingerabdruck "$ENTW_SCHLUESSEL") entwicklung")
  fi
  torliste_schreiben "${TORZEILEN[@]}"
}
zeile_pruefen() { # authorized_keys-Zeile mit Zwangsbefehl: Form und Schlüssel gültig
  local t z="$1"
  [[ "$z" =~ ^command=\"$TOR/tor-ssh\ k[0-3]\",restrict\ $TYP_RE\ [A-Za-z0-9+/]+={0,2}\ [a-z0-9-]+$ ]] || return 1
  t="$(mktemp)" && printf '%s\n' "$z" >"$t" && ssh-keygen -l -f "$t" >/dev/null 2>&1
  local rc=$?
  rm -f -- "$t"
  return "$rc"
}
zugaenge_eintragen() {
  local z ende n
  for z in "${ZEILEN[@]}"; do zeile_pruefen "$z" || return 1; done
  als_konto cat -- "$AK" >"$JOURNAL/authorized_keys.vorher" || return 1
  printf 'neu\n' >"$JOURNAL/zugaenge"
  ende="$(als_konto tail -c 1 -- "$AK" | od -An -c | tr -d ' ')"
  { [[ -z "$ende" || "$ende" == '\n' ]] || printf '\n'; printf '%s\n' "${ZEILEN[@]}"; } | als_konto sh -c 'cat >>"$1"' _ "$AK" || return 1
  n="$(als_konto grep -cF -- "$TOR_PRAEFIX" "$AK")"
  [[ "$n" == "${#ZEILEN[@]}" ]]
}
BAUM=""
selbstpruefung() {
  local s
  s="$(tor_status)"
  echo "$s"
  [[ "$s" =~ ^TOR\ status\ OK\  && "$s" == *" tor-baum=$BAUM "* ]]
}
konfig_zeigen() { # nach dem Anlegen der Schlüsselliste: dieser Wert gilt
  echo "konfig=$(/usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-hash.sh" --konfig "$TOR")"
  sed 's/^/tor-schluessel: /' "$TOR/tor-schluessel"
}

# --- Rückbau ----------------------------------------------------------------------------------------------------------
zugaenge_entfernen() { # nur Zeilen mit dem Zwangsbefehl dieses Tors, als Betriebskonto, atomar
  als_konto sh -c 'f="$1"; p="$2"; t="$(mktemp "$f.neu.XXXXXX")" || exit 1
    grep -vF -- "$p" "$f" >"$t"; [ $? -le 1 ] && chmod 600 "$t" && mv -f -- "$t" "$f" || { rm -f -- "$t"; exit 1; }' _ "$AK" "$TOR_PRAEFIX"
}
rueckbau_jetzt() {
  local u g m p fehler=0
  echo "RÜCKBAU nach Journal $JOURNAL"
  if [[ -f "$JOURNAL/zugaenge" ]]; then zugaenge_entfernen || fehler=1; fi
  if [[ -f "$JOURNAL/rechte" ]]; then
    while IFS=: read -r u g m p; do chown -h "$u:$g" -- "$p" && chmod "$m" -- "$p" || fehler=1; done < <(tac "$JOURNAL/rechte")
  fi
  rm -rf -- "$TOR" "$ABLAGE" || fehler=1
  # Zustand (Verlauf, Protokoll) wird nie gelöscht, nur beiseitegelegt.
  if [[ -d "$ZUSTAND" ]]; then mv -- "$ZUSTAND" "$ZUSTAND.rueckbau-$ST" || fehler=1; fi
  if ((fehler == 0)); then
    mv -- "$JOURNAL" "$JOURNAL.erledigt-$ST" && echo "Rückbau vollständig (Journal: $JOURNAL.erledigt-$ST)" && return 0
  fi
  echo "RÜCKBAU UNVOLLSTÄNDIG — von Hand nach $JOURNAL"
  exit 8
}

# --- Zugänge beurteilen (H6) ------------------------------------------------------------------------------------------
declare -A BETREIBER_LISTE=()
betreiber_liste_laden() {
  local z
  root_eigen "$TOR/betreiber-schluessel" f || return 1
  while IFS= read -r z; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] || return 1
    BETREIBER_LISTE[$z]=1
  done <"$TOR/betreiber-schluessel"
  ((${#BETREIBER_LISTE[@]} > 0))
}
declare -A TOR_ROLLE=() TOR_HAUPT=()
tor_liste_laden() { # wie zugang_pruefen im Tor: fp → rolle (TOR_ROLLE), je k1/k2/k3 genau ein Zugang (TOR_HAUPT)
  local z r fp art entw=0 nullen=0
  TOR_ROLLE=() TOR_HAUPT=() TORZEILEN=()
  root_eigen "$TOR/tor-schluessel" f || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^(k[0-3])\ (SHA256:[A-Za-z0-9+/]{43})(\ entwicklung|\ vorlaeufig)?$ ]] || return 1
    r="${BASH_REMATCH[1]}" fp="${BASH_REMATCH[2]}" art="${BASH_REMATCH[3]# }"
    [[ -z "${TOR_ROLLE[$fp]+x}" ]] || return 1
    TOR_ROLLE[$fp]="$r"
    TORZEILEN+=("$z")
    [[ "$r" != k0 ]] || ((++nullen == 1)) || return 1
    if [[ "$art" == entwicklung ]]; then
      [[ "$r" == k0 || "$r" == k1 ]] && ((++entw == 1)) || return 1
    else
      [[ -z "${TOR_HAUPT[$r]+x}" ]] || return 1
      TOR_HAUPT[$r]="$fp"
    fi
  done <"$TOR/tor-schluessel"
  [[ -n "${TOR_HAUPT[k1]+x}" && -n "${TOR_HAUPT[k2]+x}" && -n "${TOR_HAUPT[k3]+x}" ]]
}
BEHALTEN=() ENTFERNEN=0 BETREIBER_DA=0
declare -A ROLLEN_DA=()
zugaenge_beurteilen() { # inhalt [tor]; füllt BEHALTEN, zählt ENTFERNEN; Ausgabe nur Fingerabdrücke
  # „tor“: nur in dieser Datei dürfen Zeilen mit tor-ssh stehen (authorized_keys des Betriebskontos).
  local z fp rolle tor="${2:-}"
  local -A gesehen=()
  BEHALTEN=() ENTFERNEN=0 BETREIBER_DA=0 ROLLEN_DA=()
  while IFS= read -r z || [[ -n "$z" ]]; do
    if [[ "$z" =~ ^[[:space:]]*(#.*)?$ ]]; then BEHALTEN+=("$z"); continue; fi
    if [[ "$z" =~ ^command=\"$TOR/tor-ssh\ (k[0-3])\",restrict\ $TYP_RE\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ ]]; then
      rolle="${BASH_REMATCH[1]}"
      fp="$(fingerabdruck "${BASH_REMATCH[2]} ${BASH_REMATCH[4]}")"
      if [[ "$tor" == tor && -n "$fp" && "${TOR_ROLLE[$fp]-}" == "$rolle" && -z "${gesehen[$fp]+x}" ]]; then
        gesehen[$fp]=1
        BEHALTEN+=("$z")
        [[ "${TOR_HAUPT[$rolle]-}" != "$fp" ]] || ROLLEN_DA[$rolle]=1
        echo "BEHALTEN tor-ssh $rolle $fp"
        continue
      fi
      echo "ENTFERNEN tor-ssh $rolle ${fp:-ungueltig}"
      ENTFERNEN=$((ENTFERNEN + 1))
      continue
    fi
    if [[ "$z" =~ ^$TYP_RE\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ ]]; then
      fp="$(fingerabdruck "${BASH_REMATCH[1]} ${BASH_REMATCH[3]}")"
      if [[ -n "$fp" && -n "${BETREIBER_LISTE[$fp]+x}" ]]; then
        BEHALTEN+=("$z")
        BETREIBER_DA=1
        echo "BEHALTEN betreiber $fp"
        continue
      fi
      echo "ENTFERNEN ${fp:-ungueltig}"
    else
      echo "ENTFERNEN zeile-mit-optionen-oder-unbekannt"
    fi
    ENTFERNEN=$((ENTFERNEN + 1))
  done <<<"$1"
}

# N-4: Der Entzug kennt nur authorized_keys und authorized_keys2. Jeder andere Weg, den sshd für das Konto öffnet,
# ist ein Mangel. Gefragt wird die wirksame Konfiguration; fehlt eine Angabe oder die Antwort, gilt das als Abweichung.
sshd_pruefen() { # konto
  local cfg k w ist
  cfg="$(sshd -T -C "user=$1,host=localhost,addr=127.0.0.1" 2>/dev/null)" && [[ -n "$cfg" ]] ||
    { mangel "wirksame sshd-Konfiguration für $1 nicht ermittelbar (sshd -T, als root)"; return; }
  ist="$(sed -n 's/^authorizedkeysfile //p' <<<"$cfg")"
  [[ "$ist" == ".ssh/authorized_keys .ssh/authorized_keys2" || "$ist" == ".ssh/authorized_keys" ]] ||
    mangel "sshd ($1): AuthorizedKeysFile weicht von der Vorgabe ab"
  for w in "authorizedkeyscommand none" "trustedusercakeys none" "authorizedprincipalsfile none" \
    "authorizedprincipalscommand none" "passwordauthentication no" "kbdinteractiveauthentication no"; do
    k="${w% *}"
    [[ "$(grep -E "^$k " <<<"$cfg")" == "$w" ]] || mangel "sshd ($1): $k ist nicht ${w#* } (anderer Zugangsweg)"
  done
  # AP7: Die Umgebung der Sitzung erreicht die Anmelde-Shell, BEVOR tor-ssh sie mit env -i leert. Annahme des Plans
  # (Abschnitt 4): keine Umgebung aus Nutzerdateien, keine vom Server gesetzte, vom Client nur die übliche Vorgabe der
  # Distribution. Alles andere (etwa AcceptEnv * mit BASH_ENV oder LD_PRELOAD) wäre ein Weg an der Grammatik vorbei.
  for w in "permituserenvironment no" "permittunnel no"; do
    k="${w% *}"
    [[ "$(grep -E "^$k " <<<"$cfg")" == "$w" ]] || mangel "sshd ($1): $k ist nicht ${w#* } (Umgebung oder Tunnel an tor-ssh vorbei)"
  done
  ! grep -qE '^setenv ' <<<"$cfg" || mangel "sshd ($1): SetEnv gesetzt (Umgebung an tor-ssh vorbei)"
  while read -r k w; do
    [[ "$k" == acceptenv ]] || continue
    case "$w" in LANG | "LC_*" | COLORTERM | NO_COLOR) ;; *) mangel "sshd ($1): AcceptEnv $w geht über LANG, LC_*, COLORTERM, NO_COLOR hinaus" ;; esac
  done <<<"$cfg"
}

# N-4: „sshd -T“ beurteilt nur eine gedachte Verbindung. Ein Match-Block (etwa nach Adresse) oder eine eingebundene
# Datei an anderem Ort bliebe unsichtbar: Beides ist ein Mangel. Einzige Ausnahme ist die übliche Zeile der
# Distribution, genau „Include /etc/ssh/sshd_config.d/*.conf“ in sshd_config selbst; dieses Verzeichnis wird mitgelesen.
sshd_dateien_pruefen() {
  local haupt="$SSHD_ETC/sshd_config" dir="$SSHD_ETC/sshd_config.d" f z n wort wert ist_haupt
  local -a dateien=("$haupt")
  if [[ -e "$dir" || -L "$dir" ]]; then
    root_eigen "$dir" d && vorfahren_ok "$dir" && [[ -r "$dir" && -x "$dir" ]] || { mangel "sshd: $dir ist unsicher oder nicht lesbar"; return; }
    for f in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do [[ ! -e "$f" && ! -L "$f" ]] || dateien+=("$f"); done
  fi
  for f in "${dateien[@]}"; do
    root_eigen "$f" f && vorfahren_ok "$f" && [[ -r "$f" ]] || { mangel "sshd: $f fehlt, ist unsicher oder nicht lesbar"; continue; }
    [[ "$(tr -d '\0' <"$f" | wc -c)" == "$(wc -c <"$f")" ]] || { mangel "sshd: $f enthält Nullzeichen"; continue; }
    n=0 ist_haupt=0
    [[ "$f" != "$haupt" ]] || ist_haupt=1
    while IFS= read -r z || [[ -n "$z" ]]; do
      n=$((n + 1))
      [[ "$z" =~ ^[[:space:]]*(#.*)?$ ]] && continue
      # Nur schlichte Schlüsselwörter sind beurteilbar (sshd nähme auch Anführungszeichen an).
      [[ "$z" =~ ^[[:space:]]*([A-Za-z0-9]+)(([[:space:]]|=).*)?$ ]] || { mangel "sshd: $f Zeile $n ist nicht beurteilbar"; continue; }
      wort="${BASH_REMATCH[1],,}" wert="${BASH_REMATCH[2]}"
      case "$wort" in
        match) mangel "sshd: Match in $f Zeile $n (wirkt je Verbindung, nicht prüfbar)" ;;
        include)
          [[ "$wert" =~ ^[[:space:]]+([^[:space:]]+)[[:space:]]*$ && "$ist_haupt" == 1 && "${BASH_REMATCH[1]}" == "$dir/*.conf" ]] ||
            mangel "sshd: fremdes Include in $f Zeile $n" ;;
      esac
    done <"$f"
  done
}

# M-2b: Die Anmeldung als root (jede uid 0) über SSH ist gesperrt. Mit „no“ gilt das für jedes Verfahren; anders als
# prohibit-password auch für Schlüssel. Ohne Match (sshd_dateien_pruefen) gilt der Wert für jede Verbindung.
root_sperre_pruefen() {
  local cfg
  cfg="$(sshd -T -C "user=root,host=localhost,addr=127.0.0.1" 2>/dev/null)" && [[ -n "$cfg" ]] ||
    { mangel "wirksame sshd-Konfiguration für root nicht ermittelbar (sshd -T, als root)"; return; }
  [[ "$(grep -E '^permitrootlogin ' <<<"$cfg")" == "permitrootlogin no" ]] ||
    mangel "sshd: PermitRootLogin ist nicht no (Anmeldung als root bleibt möglich)"
}
# Startoptionen (sshd -o …) überstimmen die Dateien, und sshd -T sieht sie nicht. Geprüft wird nur: /etc/default/ssh
# setzt SSHD_OPTS= leer (als Umgebungsdatei mit Vorrang vor Environment=), keine eigenen Units oder Drop-ins von ssh
# unter /etc/systemd/system (einzig der übliche Alias sshd.service der Distribution), keine übergreifenden Drop-ins
# dort (service.d, socket.d, system.control). Das ist nicht die wirksame Unit: Was systemd tatsächlich verwendet
# (Unit-Dateien, Startzeile, Umgebungsdateien), liest der Betreiber mit systemctl show (Anleitung, Prüfliste).
dienst_pruefen() {
  local f z s leer=0
  f="$ETC/default/ssh"
  if root_eigen "$f" f && vorfahren_ok "$f" && [[ -r "$f" ]]; then
    while IFS= read -r z || [[ -n "$z" ]]; do
      if [[ "$z" =~ ^SSHD_OPTS=(\"\"|\'\')?$ ]]; then leer=1
      elif [[ ! "$z" =~ ^[[:space:]]*(#.*)?$ ]]; then mangel "sshd: Startoption in $f ($z)"
      fi
    done <"$f"
    ((leer == 1)) || mangel "sshd: in $f fehlt die Zeile SSHD_OPTS= (sonst gilt Environment= aus einer Unit)"
  else
    mangel "sshd: $f fehlt, ist unsicher oder nicht lesbar (Pflicht: eine Datei mit der Zeile SSHD_OPTS=)"
  fi
  for f in "$ETC/systemd/system/service.d" "$ETC/systemd/system/socket.d" "$ETC/systemd/system.control"; do
    [[ ! -e "$f" && ! -L "$f" ]] || [[ -d "$f" && ! -L "$f" && -r "$f" && -x "$f" && -z "$(find "$f" -mindepth 1 -print -quit 2>/dev/null)" ]] ||
      mangel "sshd: übergreifendes Drop-in unter $f (Startoptionen nicht beurteilt)"
  done
  for s in ssh.service sshd.service ssh@.service ssh.socket; do
    f="$ETC/systemd/system/$s"
    if [[ "$s" == sshd.service && -L "$f" ]]; then
      case "$(readlink -- "$f")" in /lib/systemd/system/ssh.service | /usr/lib/systemd/system/ssh.service) ;;
        *) mangel "sshd: $f verweist nicht auf die Unit der Distribution" ;; esac
    elif [[ -e "$f" || -L "$f" ]]; then
      mangel "sshd: eigene Unit $f (Startoptionen nicht beurteilt)"
    fi
    f="$f.d"
    [[ ! -e "$f" && ! -L "$f" ]] || [[ -d "$f" && ! -L "$f" && -z "$(find "$f" -mindepth 1 -print -quit 2>/dev/null)" ]] ||
      mangel "sshd: Drop-in unter $f (Startoptionen nicht beurteilt)"
  done
}
# Nach M-2b ist authorized_keys des Betriebskontos der einzige SSH-Weg: Gebunden wird erst, wenn H6 vermerkt ist und
# k1, k2, k3 danach rotiert wurden (kein Eintrag mehr „vorlaeufig“).
reihenfolge_pruefen() {
  local z
  root_eigen "$JOURNAL/h6" f || mangel "H6 ist nicht vermerkt (erst alte-zugaenge-entziehen, dann die Rotation, dann M-2b)"
  tor_liste_laden || { mangel "$TOR/tor-schluessel fehlt oder ist ungültig"; return; }
  for z in "${TORZEILEN[@]}"; do
    [[ "$z" != *" vorlaeufig" ]] || mangel "${z%% *} ist noch vorläufig: nach H6 k1, k2 und k3 rotieren, dann M-2b"
  done
}
sshd_stand() { # als Betriebskonto, genau wie das Tor; Ausgabe: 64 Hex
  local v
  v="$(als_konto /bin/bash -p "$TOR/lib/sshd-stand.sh" 2>/dev/null)" && [[ "$v" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf '%s' "$v"
}

# ======================================================================================================================
case "$MODUS" in
trocken | ausfuehren)
  quelle_pruefen
  konto_pruefen
  if [[ -n "$KONTO_UID" ]]; then verz_pruefen; web_pruefen; schluessel_pruefen; root_zugang_pruefen; fi
  werkzeuge_pruefen
  start_pruefen
  for p in "$TOR" "$ZUSTAND" "$JOURNAL" "$ABLAGE"; do [[ ! -e "$p" && ! -L "$p" ]] || mangel "$p besteht schon (erst Rückbau)"; done
  inventur "$QUELLE/tor/lib/inventur.sh"
  # Prüfsummen schon im Trockenlauf: derselbe Baum in einem Wegwerfverzeichnis.
  w="$(mktemp -d)" && /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C /bin/bash "$QUELLE/tor/lib/baum-bauen.sh" "$QUELLE" "$w/baum" &&
    pruefsummen_zeigen "$w/baum" || mangel "Baum des Tors nicht baubar"
  [[ -z "${w:-}" ]] || rm -rf -- "$w"
  ((MAENGEL == 0)) || { echo "ABBRUCH: $MAENGEL Prüfung(en) nicht bestanden — nichts verändert"; exit 3; }
  if [[ "$MODUS" == ausfuehren ]]; then
    install -d -o "$ROOT_UID" -g "$ROOT_GID" -m 700 "$JOURNAL" || exit 4
    printf 'konto=%s\nheim=%s\ncommit=%s\nstartbild=%s\nzeit=%s\n' "$KONTO" "$HEIM" "$COMMIT" "$STARTBILD" "$ST" >"$JOURNAL/angaben" || exit 4
  fi
  schritt "Code des Tors nach $TOR (root, nicht schreibbar für andere), tor.conf, Sperrliste, ${#BETREIBER_FP[@]} Betreiberschlüssel" tor_anlegen
  schritt "Prüfsummen des installierten Baums und der Konfiguration ausgeben" pruefsummen_zeigen "$TOR"
  schritt "Zustand $ZUSTAND ($KONTO, 0700) mit Startvermerk $STARTBILD" zustand_anlegen
  schritt "$WEB_DIR und releases/ an $KONTO (755, nur diese zwei)" web_umstellen
  schritt "K1, K2, K3 erzeugen; private Schlüssel nur in $ABLAGE (0700), nie auf der Ausgabe" schluessel_erzeugen
  schritt "authorized_keys von $KONTO: Zugänge über tor-ssh mit restrict (K1, K2, K3${ENTW:+, Entwicklung $ENTW_ROLLE})" zugaenge_eintragen
  schritt "Selbstprüfung: tor.sh status als $KONTO meldet OK mit diesem tor-baum" selbstpruefung
  if ((AENDERT == 0)); then echo "TROCKENLAUF — nichts verändert."; exit 0; fi
  konfig_zeigen
  echo "Maßgeblich ist die selbst getippte Gegenprobe (docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md), jetzt und nach H6."
  echo "Installiert. Journal: $JOURNAL"
  echo "Weiter (H4a, NUR K1): den Inhalt von $ABLAGE/k1.b64 nur über Termius ins Secret TOR_K1 (Umgebung kandidat)"
  echo "  kopieren, nie über den Entwicklungsrechner. TOR_K2 und TOR_K3 noch NICHT eintragen: alle Schlüssel sind vorläufig."
  echo "  Dann H5a, H6 (alte-zugaenge-entziehen), danach schluessel-rotieren für k1, k2, k3, H4a für alle drei,"
  echo "  schluessel-entsorgen und erst dann H5b."
  ;;

schluessel-entsorgen)
  [[ -d "$ABLAGE" && ! -L "$ABLAGE" ]] || { echo "keine Ablage unter $ABLAGE — nichts zu tun"; exit 0; }
  journal_lesen
  ((MAENGEL > 0)) || quelle_aus_journal
  ((MAENGEL == 0)) || { echo "ABBRUCH — nichts verändert"; exit 3; }
  for f in "$ABLAGE"/*.b64; do [[ -f "$f" ]] && { shred -u -- "$f" 2>/dev/null || rm -f -- "$f"; }; done
  rm -rf -- "$ABLAGE" || exit 4
  echo "Private Schlüssel vom Server entfernt."
  ;;

schluessel-rotieren)
  journal_lesen
  ((MAENGEL > 0)) || quelle_aus_journal
  # Ein Klon, der nicht besteht, führt nichts weiter aus.
  ((MAENGEL == 0)) || { echo "ABBRUCH — nichts verändert"; exit 3; }
  root_eigen "$TOR/tor.sh" x || mangel "Tor nicht installiert"
  # Nach H6 ist die Datei eines vorläufigen Schlüssels wertlos und darf ersetzt werden; sonst erst entsorgen.
  if [[ -e "$ABLAGE/$ROLLE.b64" ]] &&
    ! { [[ -f "$JOURNAL/h6" ]] && grep -qE "^$ROLLE SHA256:[A-Za-z0-9+/]{43} vorlaeufig$" "$TOR/tor-schluessel" 2>/dev/null; }; then
    mangel "$ABLAGE/$ROLLE.b64 besteht noch (erst schluessel-entsorgen)"
  fi
  if ((MAENGEL == 0)); then tor_liste_laden || mangel "$TOR/tor-schluessel fehlt oder ist ungültig"; fi
  ALT=""
  if ((MAENGEL == 0)); then
    # Genau die eine Zeile der Rolle mit dem verzeichneten Schlüssel; der Entwicklungsrechner zählt nicht mit.
    n=0
    while IFS= read -r z; do
      [[ "$z" =~ ^command=\"$TOR/tor-ssh\ (k[0-3])\",restrict\ $TYP_RE\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ && "${BASH_REMATCH[1]}" == "$ROLLE" ]] || continue
      fp="$(fingerabdruck "${BASH_REMATCH[2]} ${BASH_REMATCH[4]}")"
      [[ "${TOR_ROLLE[$fp]-}" == "$ROLLE" && "${TOR_HAUPT[$ROLLE]}" != "$fp" ]] && continue
      n=$((n + 1))
      [[ "${TOR_HAUPT[$ROLLE]}" != "$fp" ]] || ALT="$z"
    done < <(als_konto cat -- "$AK" 2>/dev/null)
    [[ "$n" == 1 && -n "$ALT" ]] || mangel "in $AK steht nicht genau ein Zugang für $ROLLE"
  fi
  ((MAENGEL == 0)) || { echo "ABBRUCH — nichts verändert"; exit 3; }
  if ((AUSFUEHREN == 0)); then
    printf 'PLAN: %s\n' "neuen Schlüssel für $ROLLE in $ABLAGE erzeugen (privat nur als Datei)" \
      "die Zeile für $ROLLE in $AK ersetzen (alte Datei ins Journal)" "Selbstprüfung tor.sh status"
    echo "TROCKENLAUF — nichts verändert. Danach: Umgebungs-Secret ersetzen; bis dahin scheitert $ROLLE (fail-closed)."
    exit 0
  fi
  install -d -o "$ROOT_UID" -g "$ROOT_GID" -m 700 "$ABLAGE" || exit 4
  rm -f -- "$ABLAGE/$ROLLE" "$ABLAGE/$ROLLE.pub" "$ABLAGE/$ROLLE.b64"
  ssh-keygen -q -t ed25519 -N '' -C "centric-tor-$ROLLE" -f "$ABLAGE/$ROLLE" </dev/null >/dev/null 2>&1 &&
    (umask 077 && base64 -w0 <"$ABLAGE/$ROLLE" >"$ABLAGE/$ROLLE.b64") && rm -f -- "$ABLAGE/$ROLLE" || exit 4
  neu="$TOR_PRAEFIX$ROLLE\",restrict $(cut -d' ' -f1,2 "$ABLAGE/$ROLLE.pub") centric-tor-$ROLLE"
  zeile_pruefen "$neu" || exit 4
  als_konto cat -- "$AK" >"$JOURNAL/rotation-$ST-$ROLLE-authorized_keys" || exit 4
  als_konto sh -c 'f="$1"; t="$(mktemp "$f.neu.XXXXXX")" || exit 1
    ALT="$2" NEU="$3" awk '"'"'$0 == ENVIRON["ALT"] { print ENVIRON["NEU"]; c++; next } { print } END { exit (c == 1 ? 0 : 3) }'"'"' "$f" >"$t" &&
      chmod 600 "$t" && mv -f -- "$t" "$f" || { rm -f -- "$t"; exit 1; }' _ "$AK" "$ALT" "$neu" || exit 4
  fp="$(ssh-keygen -l -E sha256 -f "$ABLAGE/$ROLLE.pub" | awk '{ print $2 }')"
  liste=()
  for z in "${TORZEILEN[@]}"; do [[ "$z" == "$ROLLE ${TOR_HAUPT[$ROLLE]}"* ]] || liste+=("$z"); done
  if [[ -f "$JOURNAL/h6" ]]; then
    liste+=("$ROLLE $fp")
  else
    liste+=("$ROLLE $fp vorlaeufig")
    hinweis "vor H6 rotiert: der neue Schlüssel bleibt vorläufig und muss nach H6 erneut rotiert werden"
  fi
  if ! torliste_schreiben "${liste[@]}"; then
    als_konto sh -c 'cat >"$1"' _ "$AK" <"$JOURNAL/rotation-$ST-$ROLLE-authorized_keys"
    exit 4
  fi
  echo "$ROLLE neu: $(ssh-keygen -l -E sha256 -f "$ABLAGE/$ROLLE.pub" | awk '{ print $2 }') privat (base64, eine Zeile): $ABLAGE/$ROLLE.b64"
  tor_status
  sed 's/^/tor-schluessel: /' "$TOR/tor-schluessel"
  echo "Weiter: Umgebungs-Secret über Termius ersetzen, dann schluessel-entsorgen."
  ;;

alte-zugaenge-entziehen)
  journal_lesen
  ((MAENGEL > 0)) || quelle_aus_journal
  ((MAENGEL == 0)) || { echo "ABBRUCH — nichts verändert"; exit 3; }
  root_eigen "$TOR/tor.sh" x || mangel "Tor nicht installiert"
  betreiber_liste_laden || mangel "Liste der Betreiberschlüssel fehlt, ist leer oder ungültig"
  tor_liste_laden || mangel "$TOR/tor-schluessel fehlt oder ist ungültig"
  s="$(tor_status)"
  [[ "$s" =~ ^TOR\ status\ OK\  ]] || mangel "tor.sh status meldet nicht OK"
  # Ersatz bestanden (H5a): seit der Installation hat das Tor mindestens einmal erfolgreich abgenommen.
  als_konto grep -q ' abnahme OK abgenommen ' "$ZUSTAND/protokoll.log" 2>/dev/null ||
    mangel "noch keine erfolgreiche Abnahme über das Tor (H5a zuerst)"
  notzugang_liste
  declare -A GEPRUEFT=() # Prüfsumme je beurteilter Datei: nur genau dieser Stand darf umgeschrieben werden (N-3)
  for f in "$AK" "${AK}2"; do
    als_konto test -e "$f" || { [[ "$f" == "$AK" ]] && mangel "$AK fehlt"; continue; }
    inhalt="$(als_konto cat -- "$f")" || { mangel "$f nicht lesbar"; continue; }
    GEPRUEFT[$f]="$(printf '%s' "$inhalt" | sha256sum | cut -d' ' -f1)"
    echo "--- $f ---"
    zugaenge_beurteilen "$inhalt" "$([[ "$f" != "$AK" ]] || echo tor)"
    if [[ "$f" == "$AK" ]]; then
      ((BETREIBER_DA == 1)) || mangel "in $AK bliebe kein Betreiberschlüssel: der Betreiber sperrte sich aus"
      for r in k1 k2 k3; do [[ -n "${ROLLEN_DA[$r]+x}" ]] || mangel "in $AK fehlt der Zugang $r"; done
    fi
  done
  # Bei root ändert der Entzug nichts; jede Zeile, die kein Betreiberschlüssel ohne Optionen ist, ist ein Mangel.
  for f in "$ROOT_SCHLUESSEL" "${ROOT_SCHLUESSEL}2"; do
    [[ -e "$f" || -L "$f" ]] || continue
    [[ -f "$f" && ! -L "$f" && -r "$f" ]] && inhalt="$(cat -- "$f")" || { mangel "$f nicht beurteilbar (Verweis, keine Datei oder nicht lesbar)"; continue; }
    echo "--- $f (wird nie verändert) ---"
    zugaenge_beurteilen "$inhalt"
    ((ENTFERNEN == 0)) ||
      mangel "$ENTFERNEN fremde Zeile(n) in $f: bei offener zweiter Sitzung von Hand entfernen (Betreiberschlüssel behalten)"
  done
  sshd_pruefen "$KONTO"
  sshd_pruefen root
  sshd_dateien_pruefen
  [[ ! -f "$TOR/lib/inventur.sh" ]] || inventur "$TOR/lib/inventur.sh"
  ((MAENGEL == 0)) || { echo "ABBRUCH: $MAENGEL Prüfung(en) nicht bestanden — nichts verändert"; exit 3; }
  if ((AUSFUEHREN == 0)); then echo "TROCKENLAUF — nichts verändert."; exit 0; fi
  # Bis hierher kann der alte Zugang die Dateien noch ändern: Weicht eine vom beurteilten Stand ab, wird NICHTS
  # geschrieben (sonst könnte der Betreiberschlüssel entfallen).
  unveraendert() {
    local jetzt
    if ! als_konto test -e "$1"; then [[ -z "${GEPRUEFT[$1]+x}" ]]; return; fi
    jetzt="$(als_konto cat -- "$1")" || return 1
    [[ "${GEPRUEFT[$1]-}" == "$(printf '%s' "$jetzt" | sha256sum | cut -d' ' -f1)" ]]
  }
  for f in "$AK" "${AK}2"; do
    unveraendert "$f" || { echo "ABBRUCH: $f wurde seit der Prüfung verändert — nichts geschrieben, erneut prüfen"; exit 4; }
  done
  for f in "$AK" "${AK}2"; do
    als_konto test -e "$f" || continue
    inhalt="$(als_konto cat -- "$f")" || exit 4
    [[ "${GEPRUEFT[$f]-}" == "$(printf '%s' "$inhalt" | sha256sum | cut -d' ' -f1)" ]] ||
      { echo "ABBRUCH: $f wurde während des Entzugs verändert — diese Datei bleibt"; exit 4; }
    zugaenge_beurteilen "$inhalt" "$([[ "$f" != "$AK" ]] || echo tor)" >/dev/null
    ((ENTFERNEN > 0)) || continue
    printf '%s\n' "$inhalt" >"$JOURNAL/entzug-$ST-$(basename -- "$f")" || exit 4
    printf '%s\n' "${BEHALTEN[@]}" | als_konto sh -c 'f="$1"; t="$(mktemp "$f.neu.XXXXXX")" || exit 1
      cat >"$t" && chmod 600 "$t" && mv -f -- "$t" "$f" || { rm -f -- "$t"; exit 1; }' _ "$f" || exit 4
    echo "ENTZOGEN: $ENTFERNEN Zeile(n) in $f (vorher im Journal)"
  done
  printf '%s\n' "$ST" >"$JOURNAL/h6" || exit 4
  tor_status
  echo "ZUERST einen FRISCHEN Klon des installierten Commits anlegen (D-1); alles Weitere nur aus diesem Klon."
  echo "Danach: schluessel-rotieren --rolle k1, k2 und k3 (je --ausfuehren): die Schlüssel von H4 sind nur vorläufig (H-2)."
  echo "Die selbst getippte Gegenprobe zu tor-baum jetzt wiederholen (M-1)."
  echo "Jetzt in der ZWEITEN Sitzung eine neue Anmeldung mit dem Betreiberschlüssel prüfen, erst dann die erste schließen."
  ;;

root-anmeldung-binden)
  journal_lesen
  ((MAENGEL > 0)) || quelle_aus_journal
  ((MAENGEL == 0)) || { echo "ABBRUCH — nichts verändert"; exit 3; }
  root_eigen "$TOR/tor.sh" x && root_eigen "$TOR/tor.conf" f && root_eigen "$TOR/lib/sshd-stand.sh" f || mangel "Tor nicht (vollständig) installiert"
  reihenfolge_pruefen
  notzugang_liste
  # F-2: nur ein Hinweis; die Bindung hängt nicht davon ab, ob die Ablage schon geleert ist.
  if [[ -e "$ABLAGE" || -L "$ABLAGE" ]]; then
    hinweis "$ABLAGE besteht noch: private Schlüssel liegen noch auf dem Server; nach dem Eintragen der Secrets schluessel-entsorgen ausführen"
  fi
  STAND_VORHER="$(sshd_stand)" || mangel "$KONTO kann die Orte der sshd-Konfiguration nicht erfassen (lib/sshd-stand.sh)"
  sshd_pruefen "$KONTO"
  sshd_pruefen root
  sshd_dateien_pruefen
  root_sperre_pruefen
  dienst_pruefen
  # Was geprüft wurde, wird festgehalten: Ändert sich während der Prüfung etwas, gilt nichts davon.
  [[ "$(sshd_stand)" == "${STAND_VORHER:-}" ]] || mangel "die sshd-Konfiguration hat sich während der Prüfung verändert"
  ((MAENGEL == 0)) || { echo "ABBRUCH: $MAENGEL Prüfung(en) nicht bestanden — nichts verändert"; exit 3; }
  if ((AUSFUEHREN == 0)); then
    printf 'PLAN: %s\n' "tor.conf ins Journal" "ZUGANG_DATEIEN=$AK (ohne root), SSHD_STAND=$STAND_VORHER" "Selbstprüfung tor.sh status"
    echo "TROCKENLAUF — nichts verändert. Vor --ausfuehren in einer NEUEN Sitzung als root (ssh root@<server>) mit dem Betreiberschlüssel"
    echo "  versuchen: Sie muss abgewiesen werden (Beleg, dass der laufende sshd die Sperre anwendet), und"
    echo "  journalctl -u ssh --since <Zeit des Neuladens> muss ROOT LOGIN REFUSED zeigen (Positivkontrolle vorher: Anleitung)."
    echo "  Die Anmeldung als root an der Konsole des Anbieters muss einmal tatsächlich gelungen sein."
    exit 0
  fi
  cp -p -- "$TOR/tor.conf" "$JOURNAL/tor.conf.vor-bindung-$ST" || exit 4
  neu="$(mktemp "$TOR/.tor.conf.XXXXXX")" || exit 4
  { grep -vE '^(ZUGANG_DATEIEN|SSHD_STAND)=' "$TOR/tor.conf"; printf 'ZUGANG_DATEIEN=%s\nSSHD_STAND=%s\n' "$AK" "$STAND_VORHER"; } >"$neu" &&
    chown "$ROOT_UID:$ROOT_GID" "$neu" && chmod 644 "$neu" && mv -f -- "$neu" "$TOR/tor.conf" || { rm -f -- "$neu"; exit 4; }
  s="$(tor_status)"
  echo "$s"
  if [[ ! "$s" =~ ^TOR\ status\ OK\  ]]; then
    cp -p -- "$JOURNAL/tor.conf.vor-bindung-$ST" "$TOR/tor.conf"
    echo "GESCHEITERT: tor.sh status meldet nicht OK — tor.conf zurückgesetzt"
    exit 4
  fi
  konfig_zeigen
  echo "--- festgehaltener sshd-Stand (zum Nachvollziehen; ändert sich etwas daran, lehnt das Tor ab) ---"
  als_konto /bin/bash -p "$TOR/lib/sshd-stand.sh" --liste
  echo "Gebunden. Jede Änderung an sshd (auch ein Paket-Update, das sshd_config ersetzt) ergibt zugang=abweichung:"
  echo "  dann prüfen und diesen Schritt erneut ausführen. Rücknahme: tor.conf aus $JOURNAL/tor.conf.vor-bindung-$ST."
  ;;

rueckbau-trocken | rueckbau)
  journal_lesen
  ((MAENGEL == 0)) || { echo "ABBRUCH: kein Rückbau möglich"; exit 3; }
  if [[ "$MODUS" == rueckbau-trocken ]]; then
    printf 'PLAN: %s\n' "Zugänge über tor-ssh aus $AK entfernen (andere Zeilen bleiben)" \
      "Eigentümer und Rechte von $WEB_DIR und releases/ aus dem Journal" "$TOR und $ABLAGE entfernen" \
      "$ZUSTAND beiseitelegen (nie löschen)" "Journal als erledigt umbenennen"
    echo "TROCKENLAUF — nichts verändert."
  else
    rueckbau_jetzt
  fi
  ;;
esac
