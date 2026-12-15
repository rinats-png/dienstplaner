#!/usr/bin/env bash
# =====================================================================
#  VPS-Messung: WACHE — schützt die Produktion, solange Messcontainer laufen
#
#  Läuft auf dem VPS neben den Messcontainern (ablauf.sh wache-start), liest nur und stoppt im Ernstfall
#  AUSSCHLIESSLICH die Messcontainer (Namen vm-saat, vm-server, vm-last, vm-werkzeug). Sie liest weder
#  Umgebung noch Logs noch Daten der Produktion; von docker nur `inspect --format` mit festen Feldern.
#
#  Aufruf:  wache.sh --basis /opt/apps/centric-vm-messung [--max-sekunden 10800]
#  Abbruch (Exit 3, Datei <basis>/ergebnisse/ABBRUCH, Meldung in wache.log), wenn eines gilt:
#    - Produktion nicht mehr „healthy“, Neustart (RestartCount, StartedAt, Container-ID geändert), OOM-Kill
#    - Speicher des Produktionscontainers über WACHE_PROD_MEM_MB (Vorgabe 300 MiB von 512)
#    - CPU des Produktionscontainers über WACHE_PROD_CPU_PROZENT (Vorgabe 60 % eines Kerns), 2 Zyklen in Folge
#    - Host: freie CPU unter WACHE_MIN_IDLE (Vorgabe 40 %), 2 Zyklen in Folge
#    - Host: MemAvailable unter WACHE_MIN_AVAIL_MB (Vorgabe 3584), Swap-Zunahme über WACHE_SWAP_PLUS_MB (Vorgabe 128)
#    - Druck (PSI some avg10) über WACHE_PSI_CPU / _MEM / _IO (Vorgaben 15 / 2 / 20), 2 Zyklen in Folge
#    - Platz unter WACHE_MIN_PLATZ_GB (Vorgabe 20) oder Messordner über WACHE_MAX_ORDNER_MB (Vorgabe 4096)
#    - Gesamtdauer über --max-sekunden
#  Umlenkbar nur für die Prüfung: WACHE_PROC, WACHE_CGROUP, DOCKER, WACHE_INTERVALL, WACHE_ZYKLEN.
# =====================================================================
set -u
umask 077
export LC_ALL=C

DOCKER="${DOCKER:-docker}"
PROC="${WACHE_PROC:-/proc}"
CGROUP="${WACHE_CGROUP:-/sys/fs/cgroup/system.slice}"
INTERVALL="${WACHE_INTERVALL:-3}"
ZYKLEN="${WACHE_ZYKLEN:-0}"          # 0 = bis zum Ende
PROD="${WACHE_PROD:-centric-dp-web}"
MESS_NAMEN=(vm-saat vm-server vm-last vm-werkzeug)

MIN_IDLE="${WACHE_MIN_IDLE:-40}"
MIN_AVAIL_MB="${WACHE_MIN_AVAIL_MB:-3584}"
SWAP_PLUS_MB="${WACHE_SWAP_PLUS_MB:-128}"
PROD_MEM_MB="${WACHE_PROD_MEM_MB:-300}"
PROD_CPU="${WACHE_PROD_CPU_PROZENT:-60}"
PSI_CPU="${WACHE_PSI_CPU:-15}"; PSI_MEM="${WACHE_PSI_MEM:-2}"; PSI_IO="${WACHE_PSI_IO:-20}"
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
rm -f "$ERG/ABBRUCH"
echo $$ > "$ERG/wache.pid"

zeit() { date -u +%Y-%m-%dT%H:%M:%SZ; }
log() { printf '%s %s\n' "$(zeit)" "$*" >> "$LOG"; }
ganz() { local v="${1%%.*}"; [[ "$v" =~ ^[0-9]+$ ]] && echo "$v" || echo 0; }
# Vergleich von Dezimalzahlen: a > b ?
groesser() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a + 0 > b + 0) }'; }
kleiner() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a + 0 < b + 0) }'; }
mem_kb() { awk -v k="$1:" '$1 == k { print $2 }' "$PROC/meminfo" 2>/dev/null; }
psi() { awk -v z="$1" -v pfad="$PROC/pressure/$1" 'BEGIN { while ((getline l < pfad) > 0) if (l ~ /^some/) { n = split(l, f, " "); for (i = 1; i <= n; i++) if (f[i] ~ /^avg10=/) { sub("avg10=", "", f[i]); print f[i] } } }'; }
cpu_zeile() { awk '/^cpu / { t = 0; for (i = 2; i <= 9; i++) t += $i; print t, $5 + $6; exit }' "$PROC/stat" 2>/dev/null; }

abbruch() {
  local grund="$1"
  log "ABBRUCH: $grund"
  printf '%s %s\n' "$(zeit)" "$grund" > "$ERG/ABBRUCH"
  echo "abbruch $(date +%s)" > "$STATUS"
  # Nur die Messcontainer; die Produktion wird nie angefasst.
  "$DOCKER" stop -t 5 "${MESS_NAMEN[@]}" >> "$LOG" 2>&1
  "$DOCKER" rm -f "${MESS_NAMEN[@]}" >> "$LOG" 2>&1
  exit 3
}
beenden() { log "beendet (Signal)"; echo "beendet $(date +%s)" > "$STATUS"; exit 0; }
trap beenden TERM INT HUP

# --- Ausgangslage der Produktion (nur diese festen Felder) -----------------
prod_info() { "$DOCKER" inspect --format '{{.Id}} {{.State.Health.Status}} {{.RestartCount}} {{.State.OOMKilled}} {{.State.StartedAt}} {{.State.Running}}' "$PROD" 2>/dev/null; }
read -r P_ID P_GESUND P_NEUSTARTS P_OOM P_START P_LAEUFT < <(prod_info) || true
start_abbruch() { log "$1"; printf '%s %s\n' "$(zeit)" "$1" > "$ERG/ABBRUCH"; echo "abbruch $(date +%s)" > "$STATUS"; exit 3; }
[ -n "${P_ID:-}" ] || start_abbruch "Produktionscontainer $PROD nicht lesbar: keine Messung"
{ [ "$P_GESUND" = healthy ] && [ "$P_LAEUFT" = true ] && [ "$P_OOM" = false ]; } || start_abbruch "Produktion beim Start nicht gesund (${P_GESUND}): keine Messung"
P_DIR="$CGROUP/docker-$P_ID.scope"
SWAP0=$(( $(mem_kb SwapTotal) - $(mem_kb SwapFree) ))
log "Wache beginnt: Produktion gesund, Neustarts $P_NEUSTARTS, Swap belegt ${SWAP0} KiB, Abbruchgrenzen: idle>=$MIN_IDLE%, avail>=$MIN_AVAIL_MB MiB, prodMem<=$PROD_MEM_MB MiB, prodCPU<=$PROD_CPU%, PSI cpu/mem/io <= $PSI_CPU/$PSI_MEM/$PSI_IO"

T0=$(date +%s)
prev_cpu=$(cpu_zeile); prev_prod=$(awk '$1 == "usage_usec" { print $2 }' "$P_DIR/cpu.stat" 2>/dev/null); prev_t=$(date +%s.%N)
verstoss_idle=0; verstoss_cpu=0; verstoss_psi=0
zyklus=0; letzte_pruefung=0; letzte_platte=0
echo "ok $(date +%s)" > "$STATUS"
while :; do
  zyklus=$((zyklus + 1))
  [ "$ZYKLEN" -eq 0 ] || [ "$zyklus" -le "$ZYKLEN" ] || { log "Zyklen erreicht (Prüfung)"; echo "beendet $(date +%s)" > "$STATUS"; exit 0; }
  sleep "$INTERVALL" &
  wait $! 2>/dev/null
  jetzt=$(date +%s); jetzt_t=$(date +%s.%N)
  [ $((jetzt - T0)) -le "$MAX_SEK" ] || abbruch "Gesamtdauer ${MAX_SEK} s erreicht"

  # Host: freie CPU
  cur_cpu=$(cpu_zeile)
  idle=100
  if [ -n "$cur_cpu" ] && [ -n "$prev_cpu" ]; then
    idle=$(awk -v a="$prev_cpu" -v b="$cur_cpu" 'BEGIN { split(a, x, " "); split(b, y, " "); dt = y[1] - x[1]; di = y[2] - x[2]; printf "%d", (dt > 0 ? 100 * di / dt : 100) }')
  fi
  prev_cpu="$cur_cpu"
  if [ "$idle" -lt "$MIN_IDLE" ]; then verstoss_idle=$((verstoss_idle + 1)); else verstoss_idle=0; fi
  [ "$verstoss_idle" -lt 2 ] || abbruch "freie CPU des Hosts ${idle} % unter ${MIN_IDLE} %"

  # Host: Speicher, Swap
  avail_mb=$(( $(mem_kb MemAvailable) / 1024 ))
  [ "$avail_mb" -ge "$MIN_AVAIL_MB" ] || abbruch "MemAvailable ${avail_mb} MiB unter ${MIN_AVAIL_MB} MiB"
  swap_plus=$(( ( $(mem_kb SwapTotal) - $(mem_kb SwapFree) - SWAP0 ) / 1024 ))
  [ "$swap_plus" -le "$SWAP_PLUS_MB" ] || abbruch "Swap +${swap_plus} MiB über +${SWAP_PLUS_MB} MiB"

  # Host: Druck
  pc=$(psi cpu); pm=$(psi memory); pi=$(psi io)
  if { [ -n "$pc" ] && groesser "$pc" "$PSI_CPU"; } || { [ -n "$pm" ] && groesser "$pm" "$PSI_MEM"; } || { [ -n "$pi" ] && groesser "$pi" "$PSI_IO"; }; then
    verstoss_psi=$((verstoss_psi + 1)); else verstoss_psi=0; fi
  [ "$verstoss_psi" -lt 2 ] || abbruch "Druck (PSI some avg10) cpu=${pc:-?} mem=${pm:-?} io=${pi:-?} über den Grenzen"

  # Produktion: Speicher, CPU, OOM
  pm_b=$(cat "$P_DIR/memory.current" 2>/dev/null || echo 0)
  pm_mb=$((pm_b / 1048576))
  [ "$pm_mb" -le "$PROD_MEM_MB" ] || abbruch "Produktionscontainer ${pm_mb} MiB über ${PROD_MEM_MB} MiB"
  oom=$(awk '$1 == "oom_kill" { print $2 }' "$P_DIR/memory.events" 2>/dev/null)
  [ "${oom:-0}" -eq 0 ] || abbruch "OOM-Kill im Produktionscontainer"
  cur_prod=$(awk '$1 == "usage_usec" { print $2 }' "$P_DIR/cpu.stat" 2>/dev/null)
  prod_cpu=0
  if [ -n "$cur_prod" ] && [ -n "$prev_prod" ]; then
    prod_cpu=$(awk -v a="$prev_prod" -v b="$cur_prod" -v t0="$prev_t" -v t1="$jetzt_t" 'BEGIN { d = t1 - t0; printf "%d", (d > 0 ? 100 * ((b - a) / 1e6) / d : 0) }')
  fi
  prev_prod="$cur_prod"; prev_t="$jetzt_t"
  if [ "$prod_cpu" -gt "$PROD_CPU" ]; then verstoss_cpu=$((verstoss_cpu + 1)); else verstoss_cpu=0; fi
  [ "$verstoss_cpu" -lt 2 ] || abbruch "Produktionscontainer CPU ${prod_cpu} % über ${PROD_CPU} %"

  # Produktion: Gesundheit und Neustart (alle 15 s)
  if [ $((jetzt - letzte_pruefung)) -ge 15 ] || [ "$ZYKLEN" -ne 0 ]; then
    letzte_pruefung=$jetzt
    read -r i g n o s l < <(prod_info) || true
    [ "${i:-}" = "$P_ID" ] || abbruch "Produktionscontainer ersetzt oder nicht lesbar"
    [ "$g" = healthy ] && [ "$l" = true ] || abbruch "Produktion nicht gesund (${g:-?})"
    [ "$n" = "$P_NEUSTARTS" ] && [ "$s" = "$P_START" ] && [ "$o" = false ] || abbruch "Produktion neu gestartet oder OOM"
  fi

  # Platz und Messordner (alle 30 s)
  if [ $((jetzt - letzte_platte)) -ge 30 ] || [ "$ZYKLEN" -ne 0 ]; then
    letzte_platte=$jetzt
    frei_gb=$(( $(df -Pk "$BASIS" | awk 'NR == 2 { print $4 }') / 1048576 ))
    [ "$frei_gb" -ge "$MIN_PLATZ_GB" ] || abbruch "freier Platz ${frei_gb} GiB unter ${MIN_PLATZ_GB} GiB"
    ordner_mb=$(( $(du -sk "$BASIS" 2>/dev/null | awk '{ print $1 }') / 1024 ))
    [ "$ordner_mb" -le "$MAX_ORDNER_MB" ] || abbruch "Messordner ${ordner_mb} MiB über ${MAX_ORDNER_MB} MiB"
  fi

  echo "ok $jetzt" > "$STATUS"
  printf '%s idle=%s%% avail=%sMiB swap+=%sMiB psi=%s/%s/%s prod=%sMiB/%s%%\n' "$(zeit)" "$idle" "$avail_mb" "$swap_plus" "${pc:-?}" "${pm:-?}" "${pi:-?}" "$pm_mb" "$prod_cpu" >> "$LOG"
done
