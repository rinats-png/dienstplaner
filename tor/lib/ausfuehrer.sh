# shellcheck shell=bash
# =====================================================================
#  Ausführer-Modus des Tors (E-DEPLOY-1a). Wird nur von tor.sh eingebunden (source), nachdem Aufruf,
#  Eigentum und Konfiguration geprüft sind. Jede ausfuehrer_*-Funktion endet mit antwort (exit).
# =====================================================================
# shellcheck disable=SC2154,SC2015

# M2: Grenzen gegen das Füllen der Platte. Fest im Code, nicht in der Konfiguration.
MIN_FREI_BYTES=$((5 * 1024 * 1024 * 1024))
MIN_FREI_PROZENT=20
MAX_OFFENE_KANDIDATEN=3
MAX_BAUTEN_JE_TAG=6
MAX_NEUSTARTS_JE_TAG=3
QUELLEN_AUSLIEFERUNGEN=3
LOG_TAGE=30
MAX_QUELLE=$((512 * 1024 * 1024))
NEUSTART_WARTEN=150

SPIEGEL="$ZUSTAND/spiegel.git" FOLGE="$ZUSTAND/folge" BAUTEN="$ZUSTAND/bauten" NEUSTARTS="$ZUSTAND/neustarts" VERBRAUCHT="$ZUSTAND/verbraucht"
NULL40=0000000000000000000000000000000000000000

# git ohne fremde Konfiguration, Haken oder andere Protokolle; nur im eigenen Spiegel.
spiegel_git() {
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C HOME=/nonexistent GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null \
    GIT_TERMINAL_PROMPT=0 GIT_NO_REPLACE_OBJECTS=1 /usr/bin/timeout 600 "${KONF[GIT]}" \
    -c core.hooksPath=/dev/null -c core.attributesFile=/dev/null -c protocol.allow=never \
    -c "protocol.${KONF[QUELLE_URL]%%:*}.allow=always" -c http.followRedirects=false -c transfer.fsckObjects=true \
    -c fetch.recurseSubmodules=false -c gc.auto=0 -c maintenance.auto=false -c tar.umask=0022 \
    --git-dir="$SPIEGEL" "$@" </dev/null
}
spiegel_holen() {
  [[ ! -L "$SPIEGEL" ]] || return 1
  [[ -d "$SPIEGEL" ]] || spiegel_git init --bare -q >>"$LAUFLOG" 2>&1 || return 1
  zustand_vertraut "$SPIEGEL" d || return 1
  spiegel_git fetch -q --no-tags --no-write-fetch-head "${KONF[QUELLE_URL]}" +refs/heads/main:refs/heads/main >>"$LAUFLOG" 2>&1
}

# H-1: nur Stände, die selbst main waren (erste Elternlinie). Ein Zwischen-Commit eines zusammengeführten Zweigs ist
# zwar Vorfahr von main, wurde so aber nie reviewt und geprüft. Nicht ermittelbar = nein.
auf_erster_linie() { # commit (nach spiegel_holen)
  spiegel_git rev-list --first-parent refs/heads/main >"$ARBEIT/linie" 2>>"$LAUFLOG" || return 1
  grep -qx -- "$1" "$ARBEIT/linie"
}

# M-1: nie rückwärts. C muss den laufenden Stand enthalten (echter Nachfahre). Ausnahme nur der Startvermerk ohne
# Revision. Läuft sonst ein Stand ohne Commit (quittiertes Fremdbild, Rückweg auf den Start ohne Revision), gilt der
# jüngste bekannte Commit des Verlaufs als Untergrenze. Unbekannter Commit oder nicht ermittelbar = nein.
nachfahre() { # commit (nach spiegel_holen, verlauf_laden mit mindestens einer Zeile)
  local art c i boden=""
  read -r art _ c _ <<<"${VERLAUF_ZEILEN[-1]}"
  [[ "$art" != start || "$c" != "$NULL40" ]] || return 0
  for ((i = ${#VERLAUF_ZEILEN[@]} - 1; i >= 0; i--)); do
    read -r _ _ c _ <<<"${VERLAUF_ZEILEN[i]}"
    [[ "$c" == "$NULL40" ]] || { boden="$c"; break; }
  done
  [[ -n "$boden" && "$boden" != "$1" ]] || return 1
  spiegel_git merge-base --is-ancestor "$boden" "$1" >>"$LAUFLOG" 2>&1
}

platz_ok() { # $1 Pfad: mindestens MIN_FREI_BYTES und MIN_FREI_PROZENT frei; nicht ermittelbar = nein
  local gesamt="" frei=""
  read -r gesamt frei < <(df -P -B1 -- "$1" 2>>"$LAUFLOG" | awk 'NR == 2 { print $2, $4 }')
  [[ "$gesamt" =~ ^[1-9][0-9]*$ && "$frei" =~ ^[0-9]+$ ]] || return 1
  ((frei >= MIN_FREI_BYTES && frei * 100 >= gesamt * MIN_FREI_PROZENT))
}
platz_pruefen() {
  local dockerdaten
  dockerdaten="$("$DOCKER" info -f '{{.DockerRootDir}}' 2>>"$LAUFLOG")" || return 1
  [[ "$dockerdaten" =~ $PFAD_RE ]] || return 1
  platz_ok "$dockerdaten" && platz_ok "$ZUSTAND"
}

# Begonnene Bauten bzw. Neustarts der letzten 24 Stunden (auch gescheiterte). Unlesbare Datei = unsicher.
ZEITEN_JUNG=()
zeiten_laden() { # datei
  local z jetzt
  ZEITEN_JUNG=()
  [[ -e "$1" || -L "$1" ]] || return 0
  vertraut_datei "$1" || return 1
  jetzt="$(date -u +%s)" || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ "$z" =~ ^[1-9][0-9]{0,11}$ ]] || return 1
    ((z <= jetzt - 86400)) || ZEITEN_JUNG+=("$z")
  done <"$1"
}
zeit_vermerken() { printf '%s\n' "${ZEITEN_JUNG[@]+"${ZEITEN_JUNG[@]}"}" "$(date -u +%s)" | grep . | atomar_schreiben "$1"; }

# N-4: Laufprotokolle älter als LOG_TAGE gehen. Nur die eigenen *.log; Vermerke wie „laufend-quittiert“ und das
# Protokoll des Tors bleiben.
logs_aufraeumen() {
  find "$ZUSTAND/logs" -maxdepth 1 -type f -name '[0-9]*T[0-9]*Z-*.log' -mtime +"$LOG_TAGE" -delete >>"$LAUFLOG" 2>&1 || true
}

# Reihenfolge der Kandidaten (älteste zuerst), je Bild einmal.
folge_lesen() {
  local z
  [[ -e "$FOLGE" || -L "$FOLGE" ]] || return 0
  vertraut_datei "$FOLGE" || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ "$z" =~ ^[0-9a-f]{64}$ ]] || return 1
    printf '%s\n' "$z"
  done <"$FOLGE"
}
folge_anfuegen() { # 64hex
  local alt
  alt="$(folge_lesen)" || return 1
  { [[ -z "$alt" ]] || grep -vx -- "$1" <<<"$alt"; printf '%s\n' "$1"; } | atomar_schreiben "$FOLGE"
}

# Jedes Bild, das im Verlauf steht (ausgeliefert, zurück, quittiert, Start), wird nie entfernt.
declare -A IM_VERLAUF=()
im_verlauf_laden() {
  local z b
  IM_VERLAUF=()
  for z in "${VERLAUF_ZEILEN[@]+"${VERLAUF_ZEILEN[@]}"}"; do
    read -r _ _ _ _ b _ <<<"$z"
    IM_VERLAUF["${b#sha256:}"]=1
  done
}

kandidat_entfernen() { # 64hex; bleibt stehen, solange ein Container das Bild nutzt oder rmi scheitert
  local nutzer
  nutzer="$("$DOCKER" ps -a -q --filter "ancestor=sha256:$1" 2>>"$LAUFLOG")" || return 0
  [[ -z "$nutzer" ]] || return 0
  if "$DOCKER" image inspect -f '{{.Id}}' "sha256:$1" >/dev/null 2>>"$LAUFLOG"; then
    "$DOCKER" rmi "sha256:$1" >>"$LAUFLOG" 2>&1 || return 0
  fi
  rm -f -- "$ZUSTAND/kandidaten/$1"
  [[ ! -f "$AKTUELL" || "$(head -c 65 -- "$AKTUELL")" != "$1" ]] || rm -f -- "$AKTUELL"
}

# Vor einem Bau: höchstens MAX_OFFENE_KANDIDATEN-1 nicht ausgelieferte Kandidaten bleiben (die jüngsten).
kandidaten_aufraeumen() {
  local f id folge
  local -a offene=()
  local -A gesehen=()
  im_verlauf_laden
  folge="$(folge_lesen)" || return 1
  # Einträge ohne Platz in der Folge gelten als die ältesten.
  for f in "$ZUSTAND/kandidaten"/*; do
    id="${f##*/}"
    [[ "$id" =~ ^[0-9a-f]{64}$ && -z "${IM_VERLAUF[$id]+x}" ]] || continue
    grep -qx -- "$id" <<<"$folge" || { offene+=("$id"); gesehen[$id]=1; }
  done
  while IFS= read -r id; do
    [[ -n "$id" && -f "$ZUSTAND/kandidaten/$id" && -z "${IM_VERLAUF[$id]+x}" && -z "${gesehen[$id]+x}" ]] || continue
    offene+=("$id")
    gesehen[$id]=1
  done <<<"$folge"
  local i zuviel=$((${#offene[@]} - (MAX_OFFENE_KANDIDATEN - 1)))
  for ((i = 0; i < zuviel; i++)); do kandidat_entfernen "${offene[i]}"; done
}

# Quellarchive bleiben nur für offene Kandidaten und die letzten QUELLEN_AUSLIEFERUNGEN Auslieferungen.
quellen_aufraeumen() {
  local f id i z q n=0
  local -A behalten=()
  im_verlauf_laden
  for ((i = ${#VERLAUF_ZEILEN[@]} - 1; i >= 0 && n < QUELLEN_AUSLIEFERUNGEN; i--)); do
    z="${VERLAUF_ZEILEN[i]}"
    [[ "$z" == ausgeliefert\ * ]] || continue
    read -r _ _ _ q _ <<<"$z"
    behalten[$q]=1
    n=$((n + 1))
  done
  for f in "$ZUSTAND/kandidaten"/*; do
    id="${f##*/}"
    [[ "$id" =~ ^[0-9a-f]{64}$ && -z "${IM_VERLAUF[$id]+x}" ]] || continue
    kandidat_lesen "$id" || return 1
    behalten[$K_QUELLE]=1
  done
  for f in "$ZUSTAND/quellen"/*; do
    [[ -f "$f" ]] || continue
    q="${f##*/}"
    q="${q%.tar}"
    [[ "$q" =~ ^[0-9a-f]{64}$ && -n "${behalten[$q]+x}" ]] || rm -f -- "$f"
  done
}

# H1: Jede Zeile der überwachten authorized_keys-Dateien ist entweder ein Zugang genau über tor-ssh mit restrict,
# dessen Rolle UND Fingerabdruck in der root-eigenen Liste tor-schluessel stehen, oder ein Schlüssel ohne Optionen, dessen Fingerabdruck in der Betreiberliste des Tors steht.
SCHLUESSELTYP='(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)'
zugang_fp() { # typ blob → SHA256:… (leer, wenn ungültig)
  printf '%s %s\n' "$1" "$2" >"$ARBEIT/zugang.pub" || return 1
  "$SSH_KEYGEN" -l -E sha256 -f "$ARBEIT/zugang.pub" 2>>"$LAUFLOG" | awk 'NR == 1 { print $2 }'
}
# H-2: „vorlaeufig“ = vor dem Entzug der alten Zugänge (H6) erzeugt, also nur vorläufig. Solange ein solcher Eintrag
# steht, gilt der Zugang als abweichend (ausliefern und website lehnen ab), bis „schluessel-rotieren“ ihn ersetzt hat.
# tor-schluessel: je Zeile „<rolle> SHA256:<fp> [entwicklung|vorlaeufig]“. Je k1, k2, k3 genau ein Zugang der Umgebung, k0 höchstens
# eine Zeile, höchstens ein Entwicklungsrechner und nur mit k0 oder k1. Füllt TOR_ROLLE (fp → rolle) und TOR_HAUPT.
declare -A TOR_ROLLE=() TOR_HAUPT=()
tor_liste_laden() {
  local liste="$WURZEL/tor-schluessel" z r fp art entw=0 nullen=0
  TOR_ROLLE=() TOR_HAUPT=() TOR_VORLAEUFIG=0
  code_vertraut "$liste" f || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^(k[0-3])\ (SHA256:[A-Za-z0-9+/]{43})(\ entwicklung|\ vorlaeufig)?$ ]] || return 1
    r="${BASH_REMATCH[1]}" fp="${BASH_REMATCH[2]}" art="${BASH_REMATCH[3]# }"
    [[ -z "${TOR_ROLLE[$fp]+x}" ]] || return 1
    TOR_ROLLE[$fp]="$r"
    [[ "$art" != vorlaeufig ]] || TOR_VORLAEUFIG=1
    [[ "$r" != k0 ]] || ((++nullen == 1)) || return 1
    if [[ "$art" == entwicklung ]]; then
      [[ "$r" == k0 || "$r" == k1 ]] && ((++entw == 1)) || return 1
    else
      [[ -z "${TOR_HAUPT[$r]+x}" ]] || return 1
      TOR_HAUPT[$r]="$fp"
    fi
  done <"$liste"
  [[ -n "${TOR_HAUPT[k1]+x}" && -n "${TOR_HAUPT[k2]+x}" && -n "${TOR_HAUPT[k3]+x}" ]]
}
zugang_pruefen() {
  local liste="$WURZEL/betreiber-schluessel" z f g v rest fp rolle
  local praefix="command=\"$WURZEL/tor-ssh "
  local -a dateien
  local -A betreiber=() gesehen=()
  code_vertraut "$liste" f || return 1
  while IFS= read -r z || [[ -n "$z" ]]; do
    [[ -z "$z" || "$z" == \#* ]] && continue
    [[ "$z" =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] || return 1
    betreiber[$z]=1
  done <"$liste"
  tor_liste_laden || return 1
  ((TOR_VORLAEUFIG == 0)) || return 1
  # M-2b: Mit Bindung (SSHD_STAND) liest das Tor die Schlüssel von root nicht. Es verlangt stattdessen, dass die Orte
  # der sshd-Konfiguration seit der Prüfung durch root (PermitRootLogin no) unverändert sind (lib/sshd-stand.sh).
  if [[ -n "${KONF[SSHD_STAND]+x}" ]]; then
    v="$(/usr/bin/env -i /bin/bash -p "$WURZEL/lib/sshd-stand.sh" 2>>"$LAUFLOG")" && [[ "$v" =~ ^[0-9a-f]{64}$ && "$v" == "${KONF[SSHD_STAND]}" ]] || return 1
  fi
  IFS=: read -r -a dateien <<<"${KONF[ZUGANG_DATEIEN]}"
  # M-2a: Neben jeder Datei liest OpenSSH in der Vorgabe auch „…2“ (authorized_keys2): Sie wird mitgeprüft.
  for g in "${dateien[@]}"; do dateien+=("${g}2"); done
  for f in "${dateien[@]}"; do
    # Nur die Zweitdatei darf fehlen, und nur, wenn das Fehlen sicher feststellbar ist: Verzeichnis lesbar,
    # durchsuchbar und für andere nicht schreibbar.
    if [[ "$f" == *2 && ! -e "$f" && ! -L "$f" && " ${KONF[ZUGANG_DATEIEN]//:/ } " != *" $f "* ]]; then
      v="$(dirname -- "$f")"
      [[ -d "$v" && ! -L "$v" && -r "$v" && -x "$v" ]] && (((8#$(stat -c %a -- "$v") & 8#022) == 0)) || return 1
      continue
    fi
    # Fehlt eine Datei oder ist sie nicht lesbar, ist der Zugang nicht beurteilbar.
    [[ -f "$f" && ! -L "$f" && -r "$f" ]] || return 1
    (($(stat -c %s -- "$f") <= 65536)) || return 1
    [[ "$(tr -d '\0' <"$f" | wc -c)" == "$(wc -c <"$f")" ]] || return 1
    while IFS= read -r z || [[ -n "$z" ]]; do
      [[ "$z" =~ ^[[:space:]]*(#.*)?$ ]] && continue
      if [[ "$z" == "$praefix"* ]]; then
        rest="${z#"$praefix"}"
        [[ "$rest" =~ ^(k[0123])\",restrict\ $SCHLUESSELTYP\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ ]] || return 1
        rolle="${BASH_REMATCH[1]}"
        fp="$(zugang_fp "${BASH_REMATCH[2]}" "${BASH_REMATCH[4]}")" || return 1
        # Nur genau dieser Schlüssel in genau dieser Rolle, und nur einmal über alle Dateien.
        [[ -n "$fp" && "${TOR_ROLLE[$fp]-}" == "$rolle" && -z "${gesehen[$fp]+x}" ]] || return 1
        gesehen[$fp]=1
        continue
      fi
      [[ "$z" =~ ^$SCHLUESSELTYP\ ([A-Za-z0-9+/]+={0,2})(\ .*)?$ ]] || return 1
      fp="$(zugang_fp "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}")" || return 1
      [[ -n "$fp" && -n "${betreiber[$fp]+x}" ]] || return 1
    done <"$f"
  done
  # Je Rolle der Umgebungen genau ein Zugang: keiner fehlt.
  for rolle in k1 k2 k3; do [[ -n "${gesehen[${TOR_HAUPT[$rolle]}]+x}" ]] || return 1; done
}

# M3: Rückweg-Vermerk des Stands, der jetzt läuft. Ohne eigene Auslieferungszeile gilt er als gesperrt.
stand_flag() { # bild
  local z art b flag erg=gesperrt
  for z in "${VERLAUF_ZEILEN[@]+"${VERLAUF_ZEILEN[@]}"}"; do
    read -r art _ _ _ b _ flag <<<"$z"
    [[ "$art" == ausgeliefert && "$b" == "$1" ]] && erg="${flag#rueckweg=}"
  done
  printf '%s' "$erg"
}

# Startvermerk (Installation): der Stand vor dem Tor, ohne Labels des Tors, als Rückwegziel genau einmal.
ist_startbild() {
  local z art b
  for z in "${VERLAUF_ZEILEN[@]+"${VERLAUF_ZEILEN[@]}"}"; do
    read -r art _ _ _ b _ <<<"$z"
    [[ "$art" == start && "$b" == "$1" ]] && return 0
  done
  return 1
}
start_noch_frei() {
  local z art b
  for z in "${VERLAUF_ZEILEN[@]}"; do
    read -r art _ _ _ b _ <<<"$z"
    [[ "$art" == rueckweg && "$b" == "$1" ]] && return 1
  done
  return 0
}
startbild_passt() { # bild commit (Nullen = Bild ohne Revision)
  local x
  x="$("$DOCKER" image inspect -f '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>>"$LAUFLOG")" || return 1
  [[ "${x%% *}" == "$1" ]] || return 1
  [[ "$2" == "$NULL40" || "$x" == "$1 $2" ]]
}

ausfuehrer_status() {
  local k=keiner ks=- a=keiner u=nein zg=ok rw=- b baum konfig
  verlauf_laden || unsicher verlauf
  if [[ -e "$AKTUELL" ]]; then
    vertraut_datei "$AKTUELL" && k="$(cat -- "$AKTUELL")" && kandidat_lesen "$k" || unsicher kandidat
    ks="$K_STATUS"
  fi
  if ((${#VERLAUF_ZEILEN[@]} > 0)); then
    read -r _ _ a _ b _ <<<"${VERLAUF_ZEILEN[-1]}"
    rw="$(stand_flag "$b")"
  fi
  [[ ! -e "$LAUFEND" && ! -L "$LAUFEND" ]] || u=ja
  zugang_pruefen || zg=abweichung
  baum="$(/usr/bin/env -i /bin/bash -p "$WURZEL/lib/baum-hash.sh" "$WURZEL" 2>>"$LAUFLOG")" && [[ "$baum" =~ ^[0-9a-f]{64}$ ]] || unsicher tor-baum
  konfig="$(/usr/bin/env -i /bin/bash -p "$WURZEL/lib/baum-hash.sh" --konfig "$WURZEL" 2>>"$LAUFLOG")" && [[ "$konfig" =~ ^[0-9a-f]{64}$ ]] || unsicher tor-konfig
  antwort 0 OK status "kandidat=$k" "kandidat-status=$ks" "aktiv=$a" "rueckweg=$rw" "sperren=${#SPERREN[@]}" \
    "unterbrochen=$u" "zugang=$zg" "tor-baum=$baum" "konfig=$konfig"
}

ausfuehrer_kandidat() { # commit (geprüft)
  local C="$1" Q
  ! gesperrt commit "$C" || ablehnen gesperrt "commit=$C"
  verlauf_laden || unsicher verlauf
  zeiten_laden "$BAUTEN" || unsicher bauten
  ((${#ZEITEN_JUNG[@]} < MAX_BAUTEN_JE_TAG)) || ablehnen rate "commit=$C"
  # Erst aufräumen, dann Platz messen: sonst könnte eine volle Platte nie wieder frei werden.
  kandidaten_aufraeumen || unsicher kandidat
  quellen_aufraeumen || unsicher kandidat
  logs_aufraeumen
  platz_pruefen || ablehnen platz "commit=$C"
  spiegel_holen || ablehnen quelle-holen "commit=$C"
  spiegel_git cat-file -e "$C^{commit}" >>"$LAUFLOG" 2>&1 || ablehnen nicht-auf-main "commit=$C"
  auf_erster_linie "$C" || ablehnen nicht-auf-main "commit=$C"
  spiegel_git archive --format=tar "$C" >"$ARBEIT/quelle.tar" 2>>"$LAUFLOG" || ablehnen archiv "commit=$C"
  (($(stat -c %s -- "$ARBEIT/quelle.tar") <= MAX_QUELLE)) || ablehnen archiv "commit=$C"
  Q="$(sha256sum -- "$ARBEIT/quelle.tar" | cut -d' ' -f1)"
  [[ "$Q" =~ ^[0-9a-f]{64}$ ]] || ablehnen archiv "commit=$C"
  ! gesperrt quelle "$Q" || ablehnen gesperrt "quelle=$Q"
  # H3: kein anderer Benutzer. ARBEIT ist 0700; umask 022, weil COPY die Rechte ins Bild übernimmt (der Dienst
  # läuft dort als node und muss den Code lesen können).
  (umask 022 && mkdir "$ARBEIT/kontext" &&
    tar --no-same-owner --no-same-permissions --no-overwrite-dir -xf "$ARBEIT/quelle.tar" -C "$ARBEIT/kontext") >>"$LAUFLOG" 2>&1 ||
    ablehnen archiv "commit=$C"
  "$PYTHON" -I -S "$WURZEL/lib/lockfile.py" "$ARBEIT/kontext" </dev/null >>"$LAUFLOG" 2>&1 || ablehnen lockfile "commit=$C"
  zeit_vermerken "$BAUTEN" || unsicher bauten
  bauen "$C" "$Q"
}

ausfuehrer_ausliefern() { # commit bild erlaubt|gesperrt (alle geprüft)
  local C="$1" B="$2" F="$3" Q z rc
  ! gesperrt commit "$C" || ablehnen gesperrt "commit=$C"
  ! gesperrt bild "$B" || ablehnen gesperrt "bild=$B"
  zugang_pruefen || ablehnen zugang "bild=$B"
  verlauf_laden || unsicher verlauf
  ((${#VERLAUF_ZEILEN[@]} > 0)) || unsicher startvermerk
  stand_abgleichen || unsicher stand "bild=$B"
  # Einmalig: nie ein schon ausgelieferter Commit oder ein Bild aus dem Verlauf, auch nicht bei erneutem Lauf.
  for z in "${VERLAUF_ZEILEN[@]}"; do
    [[ "$z" != ausgeliefert\ *\ "$C"\ * && "$z" != *" $B "* ]] || ablehnen verwendet "bild=$B"
  done
  if [[ -e "$VERBRAUCHT" || -L "$VERBRAUCHT" ]]; then
    vertraut_datei "$VERBRAUCHT" || unsicher verbraucht
    rc=0
    grep -qx -- "$B" "$VERBRAUCHT" || rc=$?
    ((rc == 1)) || ablehnen verwendet "bild=$B"
  fi
  kandidat_lesen "${B#sha256:}" || ablehnen kandidat "bild=$B"
  [[ "$K_COMMIT" == "$C" ]] || ablehnen kandidat "bild=$B"
  [[ "$K_STATUS" == abgenommen ]] || ablehnen abnahme "bild=$B"
  Q="$K_QUELLE"
  ! gesperrt quelle "$Q" || ablehnen gesperrt "quelle=$Q"
  bild_passt "$B" "$C" "$Q" || ablehnen bild "bild=$B"
  vertraut_datei "$ZUSTAND/quellen/$Q.tar" && [[ "$(sha256sum -- "$ZUSTAND/quellen/$Q.tar" | cut -d' ' -f1)" == "$Q" ]] ||
    ablehnen quelle "bild=$B"
  # Frisch geholt: Der Commit muss auch jetzt noch auf der Linie von main liegen (H-1) und nach vorn führen (M-1).
  # Zurück geht es nur mit „rueckweg“ und dessen Sperren.
  spiegel_holen || ablehnen quelle-holen "bild=$B"
  auf_erster_linie "$C" || ablehnen nicht-auf-main "bild=$B"
  nachfahre "$C" || ablehnen kein-nachfahre "bild=$B"
  kritisch_beginnen ausliefern 0 "$C" "$Q" "$B" || unsicher laufend
  # Die Freigabe gilt als verbraucht, bevor irgendetwas umgeschaltet wird (auch bei Fehlschlag).
  printf '%s\n' "$B" >>"$VERBRAUCHT" || antwort 8 FEHLER verbraucht "bild=$B"
  printf '%s VERBRAUCHT freigabe commit=%s bild=%s rueckweg=%s\n' "$ST" "$C" "$B" "$F" >>"$PROTOKOLL"
  # ED-7 A: Der Rückweg-Vermerk „erlaubt“ gilt nur, wenn der Schalter die Datenverträglichkeit des Rückwegs selbst
  # festgestellt hat (Ergebnisdatei „ja“, nach dem mechanischen Inhaltsvergleich im Spiegel). Sonst wird „gesperrt“
  # vermerkt: Weg von diesem Stand führt dann nur der Betreiber.
  RW_ERGEBNIS_DATEI="$ARBEIT/rw-ergebnis"
  rm -f -- "$RW_ERGEBNIS_DATEI"
  schalter "$C" "$Q" "$B"
  rc=$?
  if [[ "$F" == erlaubt ]]; then
    z=""
    [[ -f "$RW_ERGEBNIS_DATEI" && ! -L "$RW_ERGEBNIS_DATEI" ]] && z="$(head -c 8 -- "$RW_ERGEBNIS_DATEI" 2>/dev/null)"
    [[ "$z" == ja ]] || F=gesperrt
  fi
  case "$rc" in
    0 | 3)
      printf 'ausgeliefert 0 %s %s %s %s rueckweg=%s\n' "$C" "$Q" "$B" "$ST" "$F" >>"$VERLAUF" || antwort 8 FEHLER verlauf "bild=$B"
      rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "bild=$B"
      verlauf_laden && quellen_aufraeumen >>"$LAUFLOG" 2>&1
      if ((rc == 3)); then antwort 0 OK ausgeliefert-nacharbeit "commit=$C" "bild=$B" "rueckweg=$F"; fi
      antwort 0 OK ausgeliefert "commit=$C" "bild=$B" "rueckweg=$F" ;;
    1 | 4) rm -f -- "$LAUFEND" || antwort 8 FEHLER laufend "bild=$B"
      antwort 5 GESCHEITERT "schalter-$rc" "bild=$B" ;;
    7) antwort 8 FEHLER dienst-gestoert "bild=$B" ;; # ED-7 A: kein automatischer Rückweg, LAUFEND bleibt
    *) antwort 8 FEHLER "schalter-$rc" "bild=$B" ;;
  esac
}

# Neustart des laufenden Containers: gleiches Bild, gleiche Parameter, keine neue Konfiguration.
ausfuehrer_neustart() {
  local C B start z
  verlauf_laden || unsicher verlauf
  ((${#VERLAUF_ZEILEN[@]} > 0)) || unsicher startvermerk
  stand_abgleichen || unsicher stand
  read -r _ _ C _ B _ <<<"${VERLAUF_ZEILEN[-1]}"
  ! gesperrt commit "$C" && ! gesperrt bild "$B" || ablehnen gesperrt "bild=$B"
  # N-2: jede Unterbrechung der Produktion ist begrenzt und vor dem Neustart vermerkt.
  zeiten_laden "$NEUSTARTS" || unsicher neustarts
  ((${#ZEITEN_JUNG[@]} < MAX_NEUSTARTS_JE_TAG)) || ablehnen rate "bild=$B"
  zeit_vermerken "$NEUSTARTS" || unsicher neustarts
  printf '%s VERMERK neustart bild=%s\n' "$ST" "$B" >>"$PROTOKOLL" || unsicher protokoll
  "$DOCKER" restart -t 30 "$DIENST" </dev/null >>"$LAUFLOG" 2>&1 || antwort 8 FEHLER neustart "bild=$B"
  start=$SECONDS
  while :; do
    z="$("$DOCKER" inspect -f '{{.State.Health.Status}}' "$DIENST" 2>>"$LAUFLOG")"
    [[ "$z" == healthy ]] && break
    [[ "$z" == starting ]] && ((SECONDS - start < NEUSTART_WARTEN)) || antwort 8 FEHLER neustart "bild=$B"
    sleep 2
  done
  [[ "$("$DOCKER" inspect -f '{{.Image}}' "$DIENST" 2>>"$LAUFLOG")" == "$B" ]] || antwort 8 FEHLER neustart "bild=$B"
  antwort 0 OK neugestartet "bild=$B"
}
