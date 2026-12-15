#!/usr/bin/env bash
# =====================================================================
#  VPS-Messung: ABLAUF — startet und beendet ausschließlich Messcontainer (vm-*) mit eigenen Grenzen
#
#  Aufruf auf dem VPS als admin:   ablauf.sh [--trocken] BEFEHL [Name]
#    vorpruefung   nur lesend: Produktion, Host, Bild, Kit, Reste
#    anlegen       Messordner $BASIS (saat/, lauf/, ergebnisse/) anlegen
#    probe         Wegwerfcontainer: Grenzen und Namensraum prüfen (kein Server)
#    wache-start   wache.sh im Hintergrund (nice 19); wache-stop beendet nur diese Wache
#    saat NAME     Datenstand der Messung NAME erzeugen (Container vm-saat, ohne Netz)
#    messen NAME   Stand nach lauf/ kopieren, vm-server starten, Last (vm-last) fahren, Werte sichern, stoppen
#    werkzeug NAME Werkzeuglauf (vm-werkzeug, ohne Netz) auf einem Datenstand
#    aufraeumen    Messcontainer und lauf/ entfernen (Ergebnisse bleiben)
#    rueckbau      alles entfernen: Messcontainer, $BASIS (nach Sicherung der Ergebnisse), Messbild
#    plan          Namen der Messungen
#  Umgebung: CENTRIC_VM_BILD (Pflicht: centric-vm:<hex> oder centric-dp:<hex>), CENTRIC_VM_BILD_SAAT, CENTRIC_VM_BASIS,
#            CENTRIC_VM_BLOCKDEV, CENTRIC_VM_OHNE_ZUSATZ=1 (Messserver ohne die Zusatzschalter des Messplans, z. B. Teilspeicherung)
#  --trocken: gibt jeden Befehl im Wortlaut aus und führt NICHTS aus (auch auf dem Lenovo ohne Docker).
#
#  Grundsätze (geprüft in pruefungen/vps-messung.test.js):
#   - Nur Container mit Namen vm-* und Etikett centric.vm-messung=1 werden gestartet, gestoppt, entfernt.
#   - Kein Mount aus /opt/apps/centric-dienstplanung, kein .env, kein --env-file, kein docker exec, kein Netz
#     außer „none“ und dem Netz des Messservers (loopback), kein veröffentlichter Port.
#   - Auf die Produktion wird nur gelesen: docker inspect --format mit festen Feldern.
#   - Jeder Container: Speicher ohne Swap, CPU-Quote, eigene Kerne (4,5) mit kleinstem Gewicht, Prozess-,
#     Platten- und Protokollgrenze, schreibgeschützt, ohne Fähigkeiten.
# =====================================================================
set -euo pipefail
umask 077
export LC_ALL=C

DOCKER="${DOCKER:-docker}"
BASIS="${CENTRIC_VM_BASIS:-/opt/apps/centric-vm-messung}"
BILD="${CENTRIC_VM_BILD:-}"                       # Bild des Messservers, der Last und der Werkzeuge
BILD_SAAT="${CENTRIC_VM_BILD_SAAT:-$BILD}"        # Bild der Saat (nur nötig, wenn das Messbild die Saat nicht kann)
BLOCKDEV="${CENTRIC_VM_BLOCKDEV:-/dev/vda}"
PROD="centric-dp-web"
KIT="$BASIS/kit"
SK="$KIT/werkzeug/vps-messung"                                   # Pfad im Wortlaut der Befehle (auf dem VPS)
HIER="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLAN="$HIER/messplan.json"                                        # gelesen wird die Datei neben diesem Skript
TROCKEN=0

fehler() { echo "ablauf.sh: $*" >&2; exit 2; }
aufruf() { sed -n '2,/^# =====/p' "$0" | sed -n '3,19p' >&2; exit 2; }

# --- Hilfen ----------------------------------------------------------
# Jeder ausgeführte Befehl läuft über run: im Trockenlauf wird er nur im Wortlaut gezeigt.
run() {
  if [ "$TROCKEN" = 1 ]; then
    printf '$'
    local a
    for a in "$@"; do
      if [ "$a" = '$BEZUG_MS' ]; then printf ' "$BEZUG_MS"'
      elif [[ "$a" =~ ^[A-Za-z0-9_@%+=:,./-]+$ ]]; then printf ' %s' "$a"
      else printf " '%s'" "$a"; fi
    done
    printf '\n'
  else "$@"; fi
}
# Abschnittsüberschrift im Trockenlauf
kopf() { if [ "$TROCKEN" = 1 ]; then printf '# %s\n' "$*"; fi; }
lesen_ok() { [ "$TROCKEN" = 1 ] && return 1; return 0; }

basis_pruefen() {
  [[ "$BASIS" =~ ^/(opt/apps|tmp|home/[a-z0-9]+)/[A-Za-z0-9._/-]*centric-vm[A-Za-z0-9._-]*$ ]] || fehler "BASIS ungeeignet: $BASIS (muss centric-vm… heißen)"
  [[ "$BASIS" != *centric-dienstplanung* && "$BASIS" != *..* ]] || fehler "BASIS ungeeignet: $BASIS"
}
bild_pruefen() {
  local b
  for b in "$BILD" "$BILD_SAAT"; do
    [[ "$b" =~ ^(centric-vm|centric-dp):[0-9a-f]{7,40}$ ]] || fehler "CENTRIC_VM_BILD fehlt oder ungültig (centric-vm:<hex> oder centric-dp:<hex>)"
  done
}
name_pruefen() { [[ "${1:-}" =~ ^[a-z][a-z0-9-]{2,60}$ ]] || fehler "Messungsname ungültig: ${1:-}"; jq -e --arg n "$1" '.messungen[] | select(.name == $n)' "$PLAN" >/dev/null || fehler "Messung unbekannt: $1"; }
feld() { jq -r --arg n "$1" ".messungen[] | select(.name == \$n) | $2" "$PLAN"; }

# Grenzen aller Messcontainer (gleich für Saat, Server, Last, Werkzeug; nur Speicher und CPU-Quote unterscheiden sich)
grenzen() { # $1 Speicher, $2 CPU-Quote
  # shellcheck disable=SC2054
  GR=(--pull never --user 1000:1000 --read-only --cap-drop ALL --security-opt no-new-privileges:true
      --pids-limit 256 --memory "$1" --memory-swap "$1" --cpus "$2" --cpuset-cpus "4,5" --cpu-shares 2
      --device-read-bps "$BLOCKDEV:60mb" --device-write-bps "$BLOCKDEV:30mb"
      --log-driver json-file --log-opt max-size=2m --log-opt max-file=2
      --label centric.vm-messung=1 --restart no --stop-timeout 20
      --tmpfs /tmp:rw,noexec,nosuid,size=64m)
}
# Umgebung des Messservers: ausgedachte Werte, nie die der Produktion (gemeinsam.mjs: SERVER_UMGEBUNG)
SERVER_ENV=(-e NODE_ENV=production -e PORT=3000 -e CENTRIC_DATEN=/data -e CENTRIC_ZUSTAND=/zustand
  -e CENTRIC_ABLAGE=dateien -e CENTRIC_PFEFFER=pfeffer-nur-zum-pruefen-vps-messung-0123456789
  -e CENTRIC_ADMIN=mess-admin-vps-0123456789012345678901 -e CENTRIC_LAUSCHADRESSE=127.0.0.1 -e CENTRIC_VERTRAUTE_PROXYS=127.0.0.1
  -e CENTRIC_AUFRAEUMEN=aus -e CENTRIC_ZUSTELL_TAKT=aus -e CENTRIC_UEBERWACHUNG=aus)
zusatz_env() { # Zusatzumgebung der Messung aus dem Plan; nur CENTRIC_*-Schalter mit einfachen Werten
  ZUSATZ=()
  [ "${CENTRIC_VM_OHNE_ZUSATZ:-0}" != 1 ] || return 0     # Variante: Messserver nur mit der Grundumgebung (alle Zusatzschalter aus)
  if lesen_ok || [ -f "$PLAN" ]; then
    local z
    while IFS= read -r z; do
      [ -n "$z" ] || continue
      [[ "$z" =~ ^CENTRIC_[A-Z0-9_]+=[A-Za-z0-9_.:-]+$ ]] || fehler "Umgebung im Plan ungültig: $z"
      [[ "$z" =~ (PASSWORT|PASSWORD|TOKEN|SECRET|GEHEIM|SCHLUESSEL|KEY|PFEFFER|ADMIN|CODE) ]] && fehler "Umgebung im Plan ungültig (Geheimnisname): ${z%%=*}"
      ZUSATZ+=(-e "$z")
    done < <(feld "$1" '(.server // {}) | to_entries[] | "\(.key)=\(.value)"')
  fi
}
saat_args() { # Argumente für saat.mjs aus dem Plan
  SAAT=(--personen "$(feld "$1" '.saat.personen')" --monate "$(feld "$1" '.saat.monate')" --abschluss "$(feld "$1" '.saat.abschluss // "keiner"')" --buch "$(feld "$1" '.saat.buch // 0')")
}
mess_cgroup() { local id; id=$("$DOCKER" inspect --format '{{.Id}}' "$1" 2>/dev/null) && echo "/sys/fs/cgroup/system.slice/docker-$id.scope"; }

# --- Befehle -----------------------------------------------------------
vorpruefung() {
  kopf "Vorprüfung: nur lesend"
  run nproc
  run free -m
  run uptime
  run df -h "$(dirname "$BASIS")"
  run "$DOCKER" ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
  run "$DOCKER" inspect --format '{{.Name}} {{.State.Health.Status}} {{.RestartCount}} {{.State.OOMKilled}} {{.State.StartedAt}} Memory={{.HostConfig.Memory}} MemorySwap={{.HostConfig.MemorySwap}} NanoCpus={{.HostConfig.NanoCpus}}' "$PROD"
  run "$DOCKER" stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.PIDs}}'
  run "$DOCKER" image inspect --format '{{.Id}} {{.Created}}' "$BILD"
  [ "$BILD_SAAT" = "$BILD" ] || run "$DOCKER" image inspect --format '{{.Id}} {{.Created}}' "$BILD_SAAT"
  run test -b "$BLOCKDEV"
  run "$DOCKER" ps -a --filter label=centric.vm-messung=1 --format '{{.Names}} {{.Status}}'
  if lesen_ok; then
    [ -z "$("$DOCKER" ps -a -q --filter label=centric.vm-messung=1)" ] || fehler "Reste einer früheren Messung vorhanden (aufraeumen)"
  fi
  run bash -c 'cd "$1" && sha256sum -c SHA256SUMS' _ "$KIT"
}
anlegen() {
  kopf "Messordner anlegen (nur unterhalb von $BASIS)"
  run install -d -m 700 "$BASIS" "$BASIS/saat" "$BASIS/lauf" "$BASIS/ergebnisse"
}
probe() {
  kopf "Probecontainer: gleiche Grenzen, kein Server, kein Mount; prüft Grenzen, Namensraum und timeout im Bild"
  grenzen 128m 0.5
  run "$DOCKER" run --rm --name vm-probe "${GR[@]}" --network none "$BILD" sh -c 'id -u; node -v; timeout -s TERM 5 sleep 1; echo timeout-ok; cat /proc/self/cgroup >/dev/null; echo ok'
}
wache_start() {
  kopf "Wache starten (liest nur; stoppt im Ernstfall nur vm-*)"
  run bash -c 'setsid nohup nice -n 19 bash "$1/wache.sh" --basis "$2" --max-sekunden 10800 >/dev/null 2>&1 &' _ "$SK" "$BASIS"
  if lesen_ok; then sleep 5; grep -q '^ok ' "$BASIS/ergebnisse/wache.status" || fehler "Wache läuft nicht (ergebnisse/wache.log)"; fi
}
wache_stop() {
  kopf "Wache beenden (nur der eigene Prozess)"
  if [ "$TROCKEN" = 1 ]; then printf '$ kill -TERM "$(cat %s/ergebnisse/wache.pid)"   # nach Prüfung von /proc/<pid>/cmdline auf wache.sh\n' "$BASIS"; return; fi
  local pid; pid=$(cat "$BASIS/ergebnisse/wache.pid" 2>/dev/null || true)
  [[ "$pid" =~ ^[0-9]+$ ]] && tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q 'wache.sh' && kill -TERM "$pid" || echo "keine Wache"
}
wache_pruefen() {
  [ "$TROCKEN" = 1 ] && return 0
  local zeile; zeile=$(cat "$BASIS/ergebnisse/wache.status" 2>/dev/null || true)
  [[ "$zeile" =~ ^ok\ ([0-9]+)$ ]] || fehler "Wache läuft nicht: keine Messung"
  [ $(( $(date +%s) - BASH_REMATCH[1] )) -le 15 ] || fehler "Wache ist abgelaufen: keine Messung"
  [ ! -e "$BASIS/ergebnisse/ABBRUCH" ] || fehler "Wache hat abgebrochen (ergebnisse/ABBRUCH): erst klären"
}
saat() {
  name_pruefen "$1"; saat_args "$1"
  kopf "Saat $1: synthetischer Datenstand (Container vm-saat, ohne Netz, 1,5 GiB)"
  grenzen 1536m 1
  run rm -rf "${BASIS:?}/saat/$1"
  run "$DOCKER" run --rm --name vm-saat "${GR[@]}" --network none -e NODE_OPTIONS=--max-old-space-size=1024 \
    -v "$KIT:/mess:ro" -v "$BASIS/saat:/messdaten" "$BILD_SAAT" \
    timeout -s TERM 900 node /mess/werkzeug/vps-messung/saat.mjs --out "/messdaten/$1" --code /app "${SAAT[@]}"
}
lastlauf() { # $1 Name, $2 Zeitgrenze, danach Argumente von lauf.mjs
  local n="$1" zg="$2"; shift 2
  grenzen 256m 0.5
  run "$DOCKER" run --rm --name vm-last "${GR[@]}" --network container:vm-server \
    -v "$KIT:/mess:ro" -v "$BASIS/lauf:/messdaten:ro" -v "$BASIS/ergebnisse:/ergebnisse" "$BILD" \
    timeout -s TERM $((zg + 30)) node /mess/werkzeug/vps-messung/lauf.mjs --ziel 127.0.0.1:3000 --daten /messdaten --ausgabe "/ergebnisse/$n.jsonl" --zeitgrenze "$zg" "$@"
}
messen() {
  local n="$1"; name_pruefen "$n"; [ "$(feld "$n" '.werkzeug // false')" = false ] || fehler "$n ist eine Werkzeugmessung (werkzeug $n)"
  local zg; zg=$(feld "$n" '.zeitgrenze'); [[ "$zg" =~ ^[0-9]+$ ]] || fehler "Zeitgrenze im Plan ungültig"
  wache_pruefen
  zusatz_env "$n"
  [ "$TROCKEN" = 1 ] || [ -d "$BASIS/saat/$n" ] || fehler "Saat fehlt: ablauf.sh saat $n"
  kopf "Messung $n: frischer Stand aus der Saat (niedrige Priorität)"
  run rm -rf "${BASIS:?}/lauf"
  run nice -n 19 ionice -c 3 cp -a "$BASIS/saat/$n" "$BASIS/lauf"
  grenzen 512m 1.5
  kopf "Messserver starten (gleiche Speichergrenze wie die Produktion: 512 MiB, ohne Swap)"
  local bezug='$BEZUG_MS'
  if [ "$TROCKEN" = 1 ]; then echo '$ BEZUG_MS=$(date +%s%3N)'; else bezug=$(date +%s%3N); fi
  run "$DOCKER" run -d --name vm-server "${GR[@]}" --network none "${SERVER_ENV[@]}" "${ZUSATZ[@]}" \
    -v "$BASIS/lauf/data:/data" -v "$BASIS/lauf/zustand:/zustand" "$BILD" \
    timeout -s TERM $((zg + 120)) node server.mjs
  kopf "Last fahren (Container vm-last im Netz des Messservers; nur loopback)"
  local rc=0 teil
  local erste; mapfile -t erste < <(feld "$n" '.last[]')
  lastlauf "$n" "$zg" --bezug-ms "$bezug" "${erste[@]}" || rc=$?
  if [ "$(feld "$n" '.dann // [] | length')" -gt 0 ] || [ "$TROCKEN" = 1 ]; then
    while IFS= read -r teil; do
      [ -n "$teil" ] || continue
      local a; mapfile -t a < <(jq -r '.[]' <<<"$teil")
      lastlauf "$n" "$zg" "${a[@]}" || rc=$?
    done < <(feld "$n" '(.dann // [])[] | tojson')
  fi
  kopf "Werte des Messservers sichern, dann stoppen und entfernen"
  if [ "$TROCKEN" = 1 ]; then
    printf '$ CG=/sys/fs/cgroup/system.slice/docker-$(%s inspect --format %s vm-server).scope\n' "$DOCKER" "'{{.Id}}'"
    printf '$ cat $CG/memory.peak $CG/memory.events $CG/cpu.stat >> %s/ergebnisse/%s.host.txt\n' "$BASIS" "$n"
  else
    local cg; cg=$(mess_cgroup vm-server || true)
    { echo "== $n $(date -u +%FT%TZ)"; for f in memory.peak memory.events cpu.stat; do echo "-- $f"; cat "$cg/$f" 2>&1 || true; done; } >> "$BASIS/ergebnisse/$n.host.txt"
  fi
  if [ "$TROCKEN" = 1 ]; then printf '$ %s logs --tail 80 vm-server >> %s/ergebnisse/%s.serverlog.txt\n' "$DOCKER" "$BASIS" "$n"
  else "$DOCKER" logs --tail 80 vm-server >> "$BASIS/ergebnisse/$n.serverlog.txt" 2>&1 || true; fi
  run "$DOCKER" inspect --format 'OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}} Status={{.State.Status}}' vm-server
  run "$DOCKER" stop -t 20 vm-server
  run "$DOCKER" rm vm-server
  run rm -rf "${BASIS:?}/lauf"
  [ "$rc" = 0 ] || echo "ablauf.sh: Last endete mit Code $rc (Abbruch oder Befund: ergebnisse/$n.jsonl)" >&2
  return "$rc"
}
werkzeug() {
  local n="$1"; name_pruefen "$n"; [ "$(feld "$n" '.werkzeug // false')" = true ] || fehler "$n ist keine Werkzeugmessung"
  wache_pruefen
  [ "$TROCKEN" = 1 ] || [ -d "$BASIS/saat/$n" ] || fehler "Saat fehlt: ablauf.sh saat $n"
  kopf "Werkzeuglauf $n (Container vm-werkzeug, ohne Netz)"
  run rm -rf "${BASIS:?}/lauf"
  run nice -n 19 ionice -c 3 cp -a "$BASIS/saat/$n" "$BASIS/lauf"
  run install -d -m 700 "$BASIS/lauf/sicherungen"
  grenzen 512m 1
  run "$DOCKER" run --rm --name vm-werkzeug "${GR[@]}" --network none \
    -v "$KIT:/mess:ro" -v "$BASIS/lauf/data:/data" -v "$BASIS/lauf/sicherungen:/sicherungen" -v "$BASIS/ergebnisse:/ergebnisse" "$BILD" \
    timeout -s TERM 600 node /mess/werkzeug/vps-messung/werkzeuge.mjs --code /app --daten /data --ziel /sicherungen --ausgabe "/ergebnisse/$n.jsonl"
  run rm -rf "${BASIS:?}/lauf"
}
aufraeumen() {
  kopf "Aufräumen: nur Messcontainer und lauf/ (Ergebnisse und Saat bleiben)"
  run "$DOCKER" rm -f vm-saat vm-server vm-last vm-werkzeug vm-probe || true   # fehlende Container sind kein Fehler
  run rm -rf "${BASIS:?}/lauf"
}
rueckbau() {
  kopf "Rückbau: Messcontainer, Messordner (Ergebnisse vorher auf den Lenovo holen), Messbild"
  run "$DOCKER" rm -f vm-saat vm-server vm-last vm-werkzeug vm-probe || true   # fehlende Container sind kein Fehler
  run rm -rf "${BASIS:?}"
  # Nur das eigens übertragene Messbild; ein Produktionsbild (centric-dp:…) wird nie entfernt.
  if [[ "$BILD" == centric-vm:* ]]; then run "$DOCKER" image rm "$BILD"; else echo "# Bild $BILD bleibt (kein centric-vm-Messbild)"; fi
}

# --- Aufruf ---------------------------------------------------------------
[ "${1:-}" != --trocken ] || { TROCKEN=1; shift; }
befehl="${1:-}"; [ $# -eq 0 ] || shift
basis_pruefen
case "$befehl" in
  plan) jq -r '.messungen[] | "\(.name)\t\(.gruppe)\t\(.zeitgrenze)"' "$PLAN" ;;
  vorpruefung) bild_pruefen; vorpruefung ;;
  anlegen) anlegen ;;
  probe) bild_pruefen; probe ;;
  wache-start) wache_start ;;
  wache-stop) wache_stop ;;
  saat) bild_pruefen; saat "${1:-}" ;;
  messen) bild_pruefen; messen "${1:-}" ;;
  werkzeug) bild_pruefen; werkzeug "${1:-}" ;;
  aufraeumen) aufraeumen ;;
  rueckbau) bild_pruefen; rueckbau ;;
  *) aufruf ;;
esac
