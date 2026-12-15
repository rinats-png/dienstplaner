#!/usr/bin/env bash
# =====================================================================
#  VPS-Messung: WACHE — schützt die Produktion, solange Messcontainer laufen
#
#  Läuft auf dem VPS neben den Messcontainern (ablauf.sh wache-start), liest nur und stoppt im Ernstfall
#  AUSSCHLIESSLICH die Messcontainer (Namen vm-saat, vm-server, vm-last, vm-werkzeug). Sie liest weder
#  Umgebung noch Logs noch Daten der Produktion; von docker nur `inspect --format` mit festen Feldern.
#
#  Aufruf:  wache.sh --basis /opt/apps/centric-vm-messung [--max-sekunden 10800]
#  Start verweigert (Exit 4): es läuft schon eine Wache (flock auf ergebnisse/wache.lock) oder ein ABBRUCH ist nicht geklärt
#  (ablauf.sh abbruch-quittieren). Selbsttest beim Start, fail-closed: unlesbare oder unplausible Quellen (cgroup der
#  Produktion einschließlich Druckdateien, /proc/stat, /proc/meminfo mit MemAvailable, /proc/pressure/*) sind ein ABBRUCH,
#  im Lauf ebenso. Ende: „beendet“ (TERM durch wache-stop, Zyklen erreicht), „abbruch“ (Befund) oder „tot“ (unerwartet; dann
#  werden die Messcontainer entfernt). Gilt nur, solange der Prozess lebt; ablauf.sh prüft deshalb vor JEDEM docker run
#  und laufend (Status frisch und Prozess wache.sh lebt), sonst beendet es die Messung selbst.
#  Entfernen im Ernstfall: `docker rm -f` (SIGKILL) der Messcontainer mit Etikett, dauert wenige Sekunden nach dem Befund;
#  der Befund selbst braucht je nach Regel 1 bis 3 Takte (3 s), Druck-Mittelwerte (avg10) haben rund 10 s Trägheit: insgesamt 10 bis 30 s.
#  Abbruch (Exit 3, Datei <basis>/ergebnisse/ABBRUCH, Meldung in wache.log), wenn eines gilt:
#    - Produktion nicht mehr „healthy“, Neustart (RestartCount, StartedAt, Container-ID geändert), OOM-Kill
#    - Speicher des Produktionscontainers über WACHE_PROD_MEM_MB (Vorgabe 300 MiB von 512)
#    - CPU des Produktionscontainers über WACHE_PROD_CPU_PROZENT (Vorgabe 60 % eines Kerns), 2 Zyklen in Folge
#    - Host: freie CPU unter WACHE_MIN_IDLE (Vorgabe 40 %), 2 Zyklen in Folge
#    - Host: MemAvailable unter WACHE_MIN_AVAIL_MB (Vorgabe 3584), Swap-Zunahme über WACHE_SWAP_PLUS_MB (Vorgabe 128)
#    - Druck der PRODUKTION (cgroup cpu/memory/io.pressure, some avg10) über WACHE_PROD_PSI_CPU / _MEM / _IO (Vorgaben 10 / 2 / 10), 2 Zyklen in Folge
#    - Druck des HOSTS (/proc/pressure, some avg10) über WACHE_HOST_PSI_CPU / _MEM / _IO (Vorgaben 50 / 10 / 60; hoch, weil die Messlast
#      ihn selbst erzeugt: er schützt nur vor Wirkung auf andere Prozesse), 2 Zyklen in Folge
#    - Platz unter WACHE_MIN_PLATZ_GB (Vorgabe 20) oder Messordner über WACHE_MAX_ORDNER_MB (Vorgabe 4096)
#    - Gesamtdauer über --max-sekunden
#  Umlenkbar nur für die Prüfung: WACHE_PROC, WACHE_CGROUP, VM_DOCKER, WACHE_INTERVALL, WACHE_ZYKLEN.
# =====================================================================
set -u
umask 077
export LC_ALL=C

DOCKER="${VM_DOCKER:-docker}"
PROC="${WACHE_PROC:-/proc}"
CGROUP="${WACHE_CGROUP:-/sys/fs/cgroup/system.slice}"
INTERVALL="${WACHE_INTERVALL:-3}"
ZYKLEN="${WACHE_ZYKLEN:-0}"          # 0 = bis zum Ende
PROD="${WACHE_PROD:-centric-dp-web}"
MESS_NAMEN=(vm-saat vm-server vm-last vm-werkzeug vm-probe)

MIN_IDLE="${WACHE_MIN_IDLE:-40}"
MIN_AVAIL_MB="${WACHE_MIN_AVAIL_MB:-3584}"
SWAP_PLUS_MB="${WACHE_SWAP_PLUS_MB:-128}"
PROD_MEM_MB="${WACHE_PROD_MEM_MB:-300}"
PROD_CPU="${WACHE_PROD_CPU_PROZENT:-60}"
PPSI_CPU="${WACHE_PROD_PSI_CPU:-10}"; PPSI_MEM="${WACHE_PROD_PSI_MEM:-2}"; PPSI_IO="${WACHE_PROD_PSI_IO:-10}"
HPSI_CPU="${WACHE_HOST_PSI_CPU:-50}"; HPSI_MEM="${WACHE_HOST_PSI_MEM:-10}"; HPSI_IO="${WACHE_HOST_PSI_IO:-60}"
MIN_PLATZ_GB="${WACHE_MIN_PLATZ_GB:-20}"
MAX_ORDNER_MB="${WACHE_MAX_ORDNER_MB:-4096}"

BASIS=""; MAX_SEK=10800
aufruf() { echo "Aufruf: $0 --basis VERZEICHNIS [--max-sekunden N]" >&2; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --basis) shift; [ $# -gt 0 ] || aufruf; BASIS="$1" ;;
    --max-sekunden) shift; [ $# -gt 0 ] || aufruf; MAX_SEK="$1" ;;
    *) aufruf ;;
  esac
  shift
done
[ -n "$BASIS" ] && [ -d "$BASIS" ] || aufruf
[[ "$MAX_SEK" =~ ^[1-9][0-9]{0,5}$ ]] || aufruf
ERG="$BASIS/ergebnisse"; mkdir -p "$ERG"
LOG="$ERG/wache.log"; STATUS="$ERG/wache.status"

zeit() { date -u +%Y-%m-%dT%H:%M:%SZ; }
# Status atomar schreiben (Temp-Datei, dann mv): ablauf.sh liest nie eine halbe oder leere Datei.
status_schreiben() { printf '%s\n' "$1" > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"; }
log() { printf '%s %s\n' "$(zeit)" "$*" >> "$LOG"; }

# --- Doppelstart und ungeklärter Abbruch: verweigern, ohne etwas zu verändern -------------
exec 9> "$ERG/wache.lock"
flock -n 9 || { echo "wache.sh: läuft bereits (ergebnisse/wache.lock gehalten): kein zweiter Start" >&2; exit 4; }
[ ! -e "$ERG/ABBRUCH" ] || { echo "wache.sh: ungeklärter ABBRUCH (ergebnisse/ABBRUCH): erst klären, dann ablauf.sh abbruch-quittieren" >&2; exit 4; }
echo $$ > "$ERG/wache.pid"

# Vergleich von Dezimalzahlen: a > b ?
groesser() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a + 0 > b + 0) }'; }
kleiner() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a + 0 < b + 0) }'; }
zahl() { [[ "${1:-}" =~ ^[0-9]+$ ]]; }
dezimal() { [[ "${1:-}" =~ ^[0-9]+(\.[0-9]+)?$ ]]; }
mem_kb() { awk -v k="$1:" '$1 == k { print $2 }' "$PROC/meminfo" 2>/dev/null; }
# Druck: avg10 der Zeile „some“ aus Datei $1; leer, wenn nicht lesbar
psi_datei() { awk 'BEGIN { z = 0 } /^some/ { n = split($0, f, " "); for (i = 1; i <= n; i++) if (f[i] ~ /^avg10=/) { sub("avg10=", "", f[i]); print f[i]; z = 1 } } END { exit !z }' "$1" 2>/dev/null; }
cpu_zeile() { awk '/^cpu / { if (NF < 9) exit 1; t = 0; for (i = 2; i <= 9; i++) t += $i; print t, $5 + $6; exit } END { }' "$PROC/stat" 2>/dev/null; }

# Messcontainer entfernen: nur die vorhandenen mit Etikett centric.vm-messung=1, mit einem docker rm -f (SIGKILL).
entfernen() {
  local l n e zeilen="" fehler=""; local ziele=()
  for _ in 1 2; do
    fehler=$("$DOCKER" inspect --type container --format '{{.Name}} {{index .Config.Labels "centric.vm-messung"}}' "${MESS_NAMEN[@]}" 2>&1 >"$ERG/.inspect.tmp" | grep -v 'No such container' || true)
    zeilen=$(cat "$ERG/.inspect.tmp" 2>/dev/null || true)
    [ -z "$fehler" ] && break
    sleep 1
  done
  rm -f "$ERG/.inspect.tmp"
  [ -z "$fehler" ] || log "docker inspect fehlgeschlagen (Messcontainer können nicht geprüft werden, nichts entfernt): $fehler"
  while read -r n e; do
    [ -n "$n" ] || continue
    n="${n#/}"
    case " ${MESS_NAMEN[*]} " in *" $n "*) ;; *) continue ;; esac
    if [ "${e:-}" = 1 ]; then ziele+=("$n"); else log "Etikett centric.vm-messung=1 fehlt an Container $n: bleibt"; fi
  done <<<"$zeilen"
  l="${#ziele[@]}"
  if [ "$l" -gt 0 ]; then "$DOCKER" rm -f "${ziele[@]}" >> "$LOG" 2>&1; fi
}
REGULAER=0
abbruch() {
  local grund="$1"
  log "ABBRUCH: $grund"
  printf '%s %s\n' "$(zeit)" "$grund" > "$ERG/ABBRUCH"
  status_schreiben "abbruch $(date +%s)"
  REGULAER=1
  entfernen   # Nur die Messcontainer; die Produktion wird nie angefasst.
  exit 3
}
start_abbruch() { log "$1"; printf '%s %s\n' "$(zeit)" "$1" > "$ERG/ABBRUCH"; status_schreiben "abbruch $(date +%s)"; REGULAER=1; exit 3; }
beenden() { log "beendet (Signal)"; status_schreiben "beendet $(date +%s)"; REGULAER=1; exit 0; }
# Unerwartetes Ende (Fehler, Signal ohne Vorgabe, set -u): Status „tot“ und Messcontainer entfernen. kill -9 lässt sich nicht
# abfangen; dafür prüft ablauf.sh den Prozess und die Frische des Status.
ende() {
  local rc=$?
  trap - EXIT
  if [ "$REGULAER" != 1 ]; then
    log "Wache endete unerwartet (Code $rc): Messcontainer werden entfernt"
    status_schreiben "tot $(date +%s)"
    entfernen
  fi
  exit "$rc"
}
trap ende EXIT
trap beenden TERM INT HUP
trap 'exit 99' QUIT ABRT USR1 USR2 PIPE

# --- Ausgangslage der Produktion (nur diese festen Felder) -----------------
prod_info() { "$DOCKER" inspect --format '{{.Id}} {{.State.Health.Status}} {{.RestartCount}} {{.State.OOMKilled}} {{.State.StartedAt}} {{.State.Running}}' "$PROD" 2>/dev/null; }
read -r P_ID P_GESUND P_NEUSTARTS P_OOM P_START P_LAEUFT < <(prod_info) || true
[ -n "${P_ID:-}" ] || start_abbruch "Produktionscontainer $PROD nicht lesbar: keine Messung"
{ [ "$P_GESUND" = healthy ] && [ "$P_LAEUFT" = true ] && [ "$P_OOM" = false ]; } || start_abbruch "Produktion beim Start nicht gesund (${P_GESUND}): keine Messung"
P_DIR="$CGROUP/docker-$P_ID.scope"

# --- Quellen lesen: jede unlesbare oder unplausible Quelle ist ein Abbruch (fail-closed) ----------
# Ergebnis in Variablen; $1 = „start“ oder „lauf“ (Abbruchart)
quelle_fehler() { if [ "$1" = start ]; then start_abbruch "$2"; else abbruch "$2"; fi; }
lies_quellen() {
  local m="$1" t a sw sf
  # Host: Speicher
  t=$(mem_kb MemTotal); a=$(mem_kb MemAvailable); sw=$(mem_kb SwapTotal); sf=$(mem_kb SwapFree)
  zahl "$a" || quelle_fehler "$m" "MemAvailable in $PROC/meminfo nicht lesbar"
  zahl "$t" && zahl "$sw" && zahl "$sf" || quelle_fehler "$m" "$PROC/meminfo nicht lesbar oder unplausibel (MemTotal/SwapTotal/SwapFree)"
  { [ "$a" -gt 0 ] && [ "$a" -le "$t" ] && [ "$sf" -le "$sw" ]; } || quelle_fehler "$m" "$PROC/meminfo unplausibel (MemAvailable ${a}, MemTotal ${t})"
  AVAIL_MB=$((a / 1024)); SWAP_BELEGT=$((sw - sf))
  # Host: CPU
  CUR_CPU=$(cpu_zeile)
  [[ "$CUR_CPU" =~ ^[0-9]+\ [0-9]+$ ]] || quelle_fehler "$m" "$PROC/stat nicht lesbar"
  # Druck Host und Produktion
  local n v
  HP=(); PP=()
  for n in cpu memory io; do
    v=$(psi_datei "$PROC/pressure/$n") || v=""
    dezimal "$v" || quelle_fehler "$m" "$PROC/pressure/$n nicht lesbar"
    awk -v v="$v" 'BEGIN { exit !(v + 0 <= 100) }' || quelle_fehler "$m" "$PROC/pressure/$n unplausibel ($v)"
    HP+=("$v")
    v=$(psi_datei "$P_DIR/$n.pressure") || v=""
    dezimal "$v" || quelle_fehler "$m" "cgroup-Datei $n.pressure der Produktion nicht lesbar"
    awk -v v="$v" 'BEGIN { exit !(v + 0 <= 100) }' || quelle_fehler "$m" "cgroup $n.pressure der Produktion unplausibel ($v)"
    PP+=("$v")
  done
  # Produktion: Speicher, OOM, CPU-Zeit
  v=$(cat "$P_DIR/memory.current" 2>/dev/null) || v=""
  zahl "$v" || quelle_fehler "$m" "cgroup-Datei memory.current der Produktion nicht lesbar"
  PROD_MB=$((v / 1048576))
  v=$(awk '$1 == "oom_kill" { print $2; f = 1 } END { exit !f }' "$P_DIR/memory.events" 2>/dev/null) || v=""
  zahl "$v" || quelle_fehler "$m" "cgroup-Datei memory.events der Produktion nicht lesbar"
  PROD_OOM="$v"
  v=$(awk '$1 == "usage_usec" { print $2; f = 1 } END { exit !f }' "$P_DIR/cpu.stat" 2>/dev/null) || v=""
  zahl "$v" || quelle_fehler "$m" "cgroup-Datei cpu.stat der Produktion nicht lesbar"
  PROD_USEC="$v"
}
lies_quellen start
SWAP0="$SWAP_BELEGT"
log "Wache beginnt: Produktion gesund, Neustarts $P_NEUSTARTS, Swap belegt ${SWAP0} KiB, Abbruchgrenzen: idle>=$MIN_IDLE%, avail>=$MIN_AVAIL_MB MiB, Swap+<=$SWAP_PLUS_MB MiB, prodMem<=$PROD_MEM_MB MiB, prodCPU<=$PROD_CPU%, PSI Produktion cpu/mem/io <= $PPSI_CPU/$PPSI_MEM/$PPSI_IO, PSI Host cpu/mem/io <= $HPSI_CPU/$HPSI_MEM/$HPSI_IO, Platz>=$MIN_PLATZ_GB GiB, Ordner<=$MAX_ORDNER_MB MiB, Dauer<=$MAX_SEK s"

T0=$(date +%s)
prev_cpu="$CUR_CPU"; prev_prod="$PROD_USEC"; prev_t=$(date +%s.%N)
verstoss_idle=0; verstoss_cpu=0; verstoss_ppsi=0; verstoss_hpsi=0
zyklus=0; letzte_pruefung=0; letzte_platte=0
status_schreiben "ok $(date +%s)"
while :; do
  zyklus=$((zyklus + 1))
  [ "$ZYKLEN" -eq 0 ] || [ "$zyklus" -le "$ZYKLEN" ] || { log "Zyklen erreicht (Prüfung)"; status_schreiben "beendet $(date +%s)"; REGULAER=1; exit 0; }
  sleep "$INTERVALL" 9>&- &
  wait $! 2>/dev/null
  jetzt=$(date +%s); jetzt_t=$(date +%s.%N)
  [ $((jetzt - T0)) -le "$MAX_SEK" ] || abbruch "Gesamtdauer ${MAX_SEK} s erreicht"
  lies_quellen lauf

  # Host: freie CPU
  idle=$(awk -v a="$prev_cpu" -v b="$CUR_CPU" 'BEGIN { split(a, x, " "); split(b, y, " "); dt = y[1] - x[1]; di = y[2] - x[2]; printf "%d", (dt > 0 ? 100 * di / dt : 100) }')
  prev_cpu="$CUR_CPU"
  if [ "$idle" -lt "$MIN_IDLE" ]; then verstoss_idle=$((verstoss_idle + 1)); else verstoss_idle=0; fi
  [ "$verstoss_idle" -lt 2 ] || abbruch "freie CPU des Hosts ${idle} % unter ${MIN_IDLE} %"

  # Host: Speicher, Swap
  [ "$AVAIL_MB" -ge "$MIN_AVAIL_MB" ] || abbruch "MemAvailable ${AVAIL_MB} MiB unter ${MIN_AVAIL_MB} MiB"
  swap_plus=$(( (SWAP_BELEGT - SWAP0) / 1024 ))
  [ "$swap_plus" -le "$SWAP_PLUS_MB" ] || abbruch "Swap +${swap_plus} MiB über +${SWAP_PLUS_MB} MiB"

  # Druck: Produktion (streng) und Host (hohe Grenzen)
  if groesser "${PP[0]}" "$PPSI_CPU" || groesser "${PP[1]}" "$PPSI_MEM" || groesser "${PP[2]}" "$PPSI_IO"; then verstoss_ppsi=$((verstoss_ppsi + 1)); else verstoss_ppsi=0; fi
  [ "$verstoss_ppsi" -lt 2 ] || abbruch "Druck Produktion (PSI some avg10) cpu=${PP[0]} mem=${PP[1]} io=${PP[2]} über den Grenzen"
  if groesser "${HP[0]}" "$HPSI_CPU" || groesser "${HP[1]}" "$HPSI_MEM" || groesser "${HP[2]}" "$HPSI_IO"; then verstoss_hpsi=$((verstoss_hpsi + 1)); else verstoss_hpsi=0; fi
  [ "$verstoss_hpsi" -lt 2 ] || abbruch "Druck Host (PSI some avg10) cpu=${HP[0]} mem=${HP[1]} io=${HP[2]} über den Grenzen"

  # Produktion: Speicher, CPU, OOM
  [ "$PROD_MB" -le "$PROD_MEM_MB" ] || abbruch "Produktionscontainer ${PROD_MB} MiB über ${PROD_MEM_MB} MiB"
  [ "$PROD_OOM" -eq 0 ] || abbruch "OOM-Kill im Produktionscontainer"
  prod_cpu=$(awk -v a="$prev_prod" -v b="$PROD_USEC" -v t0="$prev_t" -v t1="$jetzt_t" 'BEGIN { d = t1 - t0; printf "%d", (d > 0 ? 100 * ((b - a) / 1e6) / d : 0) }')
  prev_prod="$PROD_USEC"; prev_t="$jetzt_t"
  if [ "$prod_cpu" -gt "$PROD_CPU" ]; then verstoss_cpu=$((verstoss_cpu + 1)); else verstoss_cpu=0; fi
  [ "$verstoss_cpu" -lt 2 ] || abbruch "Produktionscontainer CPU ${prod_cpu} % über ${PROD_CPU} %"

  # Produktion: Gesundheit und Neustart (alle 15 s)
  if [ $((jetzt - letzte_pruefung)) -ge 15 ] || [ "$ZYKLEN" -ne 0 ]; then
    letzte_pruefung=$jetzt
    read -r i g n o s l < <(prod_info) || true
    [ "${i:-}" = "$P_ID" ] || abbruch "Produktionscontainer ersetzt oder nicht lesbar"
    { [ "${g:-}" = healthy ] && [ "${l:-}" = true ]; } || abbruch "Produktion nicht gesund (${g:-?}, läuft: ${l:-?})"
    { [ "${n:-}" = "$P_NEUSTARTS" ] && [ "${s:-}" = "$P_START" ] && [ "${o:-}" = false ]; } || abbruch "Produktion neu gestartet oder OOM"
  fi

  # Platz und Messordner (alle 30 s)
  if [ $((jetzt - letzte_platte)) -ge 30 ] || [ "$ZYKLEN" -ne 0 ]; then
    letzte_platte=$jetzt
    f=$(df -Pk "$BASIS" 2>/dev/null | awk 'NR == 2 { print $4 }'); zahl "$f" || abbruch "freier Platz nicht lesbar (df)"
    frei_gb=$((f / 1048576))
    [ "$frei_gb" -ge "$MIN_PLATZ_GB" ] || abbruch "freier Platz ${frei_gb} GiB unter ${MIN_PLATZ_GB} GiB"
    o=$(du -sk "$BASIS" 2>/dev/null | awk '{ print $1 }'); zahl "$o" || abbruch "Messordner nicht lesbar (du)"
    ordner_mb=$((o / 1024))
    [ "$ordner_mb" -le "$MAX_ORDNER_MB" ] || abbruch "Messordner ${ordner_mb} MiB über ${MAX_ORDNER_MB} MiB"
  fi

  status_schreiben "ok $jetzt"
  printf '%s idle=%s%% avail=%sMiB swap+=%sMiB psiHost=%s/%s/%s psiProd=%s/%s/%s prod=%sMiB/%s%%\n' "$(zeit)" "$idle" "$AVAIL_MB" "$swap_plus" "${HP[0]}" "${HP[1]}" "${HP[2]}" "${PP[0]}" "${PP[1]}" "${PP[2]}" "$PROD_MB" "$prod_cpu" >> "$LOG"
done
