#!/usr/bin/env bash
# =====================================================================
#  Gleichlauf-Nachweis (W42) — NUR lokal/CI, nie auf dem VPS.
#
#  Vergleicht sicherung-ausser-haus.sh, widerrufbuch-sicherung.sh und
#  widerrufbuch-probe.sh im Stand ALT_REF (VPS-Stand; wiederherstellung-probe.sh
#  und hilfen/* dort schon auf HEAD) mit HEAD — jeweils mit einer Konfiguration
#  OHNE die neuen Variablen. Echtes restic (lokale Repositories), echtes
#  Werkzeug werkzeug/ablage-sicherung.mjs (docker-Stub startet es mit node
#  dieses Repositorys), synthetische Daten über die echte Anwendungsschicht.
#  Wegwerfwerte, kein Netz außer 127.0.0.1 (Ping-Empfänger).
#
#  Verglichen (normalisiert: Zeiten, Namen, IDs, Größen): Ablauf je Lauf
#  (Exit-Code, entfernte/neue Dateien, Ausgabe), restic- und docker-Aufrufe,
#  Pings, Snapshot-Inhalte (Tags, Pfade, Dateien mit Hash), Dateibestand am
#  Ende, Statusdateien, Logs. Ergebnis: AUSGABE/diff.* und GLEICH/ANDERS je Art.
#  SZENARIO=gpg-reste legt vorab drei centric-sicherung-*.tar.gpg ins LOKAL_ZIEL.
#
#  Erwartet: restic, node (22), python3, curl, flock im PATH.
#  Aufruf: gleichlauf-vps.sh REPO_WURZEL ALT_REF AUSGABE_VERZ (neu oder leer)
# =====================================================================
set -Eeuo pipefail
WURZEL="$(cd "$1" && pwd)"; ALT_REF="$2"; AUS="$3"
command -v restic >/dev/null || { echo "restic fehlt im PATH" >&2; exit 2; }
if [[ -e "$AUS" && -n "$(ls -A "$AUS")" ]]; then echo "AUSGABE_VERZ ist nicht leer: $AUS" >&2; exit 2; fi
mkdir -p "$AUS"; AUS="$(cd "$AUS" && pwd)"
BASIS="$(mktemp -d "${TMPDIR:-/tmp}/gleichlauf-XXXXXX")"
trap 'rm -rf "$BASIS"' EXIT

# --- zwei Skriptstände -----------------------------------------------------------------
mkdir -p "$BASIS/alt" "$BASIS/neu"
git -C "$WURZEL" archive "$ALT_REF" deploy/sicherung | tar -x -C "$BASIS/alt"
git -C "$WURZEL" archive HEAD deploy/sicherung | tar -x -C "$BASIS/neu"
# VPS: wiederherstellung-probe.sh und hilfen/* liegen dort schon auf HEAD
cp "$BASIS/neu/deploy/sicherung/wiederherstellung-probe.sh" "$BASIS/alt/deploy/sicherung/"
cp "$BASIS/neu/deploy/sicherung/hilfen/"* "$BASIS/alt/deploy/sicherung/hilfen/"

# --- Stubs ------------------------------------------------------------------------------
STUB="$BASIS/stub"; mkdir -p "$STUB"
cat >"$STUB/docker" <<'EOF'
#!/usr/bin/env bash
# docker-Stub: `docker run … --entrypoint node <Bild> <Argumente>` mit node dieses Repositorys, Volumes als Pfadersetzung.
set -euo pipefail
echo "docker $*" >>"$STUB_LOG"
[[ "${1:-}" == run ]] || exit 0
shift
von=(); nach=(); envdatei=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -v) spec="${2%:ro}"; von+=("${spec##*:}"); nach+=("${spec%:*}"); shift 2 ;;
    --env-file) envdatei="$2"; shift 2 ;;
    --name|--network|--tmpfs|--cap-drop|--security-opt|--memory|--user|--entrypoint) shift 2 ;;
    --rm|--read-only) shift ;;
    *) break ;;
  esac
done
shift
args=()
for a in "$@"; do
  for i in "${!von[@]}"; do
    c="${von[$i]}"
    if [[ "$a" == "$c" || "$a" == "$c/"* ]]; then a="${nach[$i]}${a#"$c"}"; break; fi
  done
  args+=("$a")
done
pf="$(sed -n 's/^CENTRIC_PFEFFER=//p' "$envdatei")"
cd "$STUB_WURZEL"
rueck=()
for i in "${!von[@]}"; do rueck+=(-e "s#${nach[$i]}#${von[$i]}#g"); done
CENTRIC_PFEFFER="$pf" NODE_OPTIONS="" node "${args[@]}" | sed "${rueck[@]}"
EOF
cat >"$STUB/restic" <<'EOF'
#!/usr/bin/env bash
# restic-Protokoll: Argumente als eine Zeile, dann das echte restic.
printf '%s\n' "$*" >>"$RESTIC_PROTOKOLL"
exec restic "$@"
EOF
chmod 755 "$STUB/docker" "$STUB/restic"

PFEFFER="gleichlauf-pfeffer-nur-probe-$(openssl rand -hex 8)"
RESTIC_PW="gleichlauf-restic-nur-probe-$(openssl rand -hex 8)"

# --- synthetische Daten (einmal, für beide Läufe kopiert) --------------------------------
SAAT="$BASIS/saat"; mkdir -p "$SAAT/daten" "$SAAT/zustand" "$SAAT/merk"
sed "s#\"/app/server/lib/#\"$WURZEL/server/lib/#g" "$WURZEL/deploy/sicherung/ci/testdaten.mjs" >"$BASIS/testdaten.mjs"
CENTRIC_DATEN="$SAAT/daten" CENTRIC_ABLAGE=dateien CENTRIC_PFEFFER="$PFEFFER" node "$BASIS/testdaten.mjs" | tail -n1
CENTRIC_APP="$WURZEL" CI_MERK="$SAAT/merk" CENTRIC_DATEN="$SAAT/daten" CENTRIC_ABLAGE=dateien CENTRIC_ZUSTAND="$SAAT/zustand" \
  CENTRIC_PFEFFER="$PFEFFER" NODE_ENV=production node "$WURZEL/deploy/sicherung/ci/widerrufbuch-testdaten.mjs" anlegen | tail -n1
cp -a "$SAAT/daten" "$SAAT/daten-0"
ls "$SAAT/zustand"
# Datenstufen 1..3 vorab (gleiche Bytes für beide Varianten)
for i in 1 2 3; do
  CENTRIC_DATEN="$SAAT/daten" CENTRIC_ABLAGE=dateien CENTRIC_PFEFFER="$PFEFFER" node "$BASIS/testdaten.mjs" --nachtrag "$i" >/dev/null
  cp -a "$SAAT/daten" "$SAAT/daten-$i"
done
# Widerruf 1 vorab auf Kopien (gleiche Bytes für beide Varianten)
cp -a "$SAAT/daten-3" "$SAAT/daten-w1"; cp -a "$SAAT/zustand" "$SAAT/zustand-w1"; cp -a "$SAAT/merk" "$SAAT/merk-w1"
CENTRIC_APP="$WURZEL" CI_MERK="$SAAT/merk-w1" CENTRIC_DATEN="$SAAT/daten-w1" CENTRIC_ABLAGE=dateien CENTRIC_ZUSTAND="$SAAT/zustand-w1" \
  CENTRIC_PFEFFER="$PFEFFER" NODE_ENV=production node "$WURZEL/deploy/sicherung/ci/widerrufbuch-testdaten.mjs" widerruf 1 | tail -n1

normal() { # Zeitstempel, Namen, IDs, Pfade, Dauern vereinheitlichen
  sed -E -e "s#$1#<T>#g" \
    -e 's/[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z/<ZEIT>/g' \
    -e 's/[0-9]{8}T[0-9]{6}Z/<UTC>/g' \
    -e 's/\b[0-9a-f]{64}\b/<ID64>/g' -e 's/\b[0-9a-f]{8}\b/<ID8>/g' \
    -e 's/(datum=)[0-9-]+/\1<DATUM>/g' \
    -e 's/\.(werkzeug|backup|pfeffer|wb-backup)-[A-Za-z0-9]{6}/.\1-<X>/g' \
    -e 's/centric-sicherung-[0-9]+-[0-9]+/centric-sicherung-<PID>-<N>/g' -e 's/widerrufbuch-probe-[A-Za-z0-9]{6}/widerrufbuch-probe-<X>/g' -e 's/restic-check-cache-[0-9]+/restic-check-cache-<N>/g' -e 's/\(([0-9]+) Bytes neu/(<B> Bytes neu/' \
    -e 's/"dauer_s":[0-9]+/"dauer_s":<D>/g' -e 's/, [0-9]+ s$/, <D> s/' \
    -e 's/ (in|nach) [0-9.]+ ?(ms|s)\b/ \1 <D>/g' \
    -e 's/[0-9]+(\.[0-9]+)? ?(ms|KiB|MiB|B)\b/<GR>/g'
}

inventar() { # alle Dateien unter T außer Repository-Interna und Protokollen, mit Hash
  (cd "$1" && find . -path ./repo -prune -o -path ./wbrepo -prune -o -path ./protokoll -prune -o -type f -print0 |
    LC_ALL=C sort -z | xargs -0 -r sha256sum) | normal "$1"
}

snapshot_inhalt() { # je Snapshot (nach Zeit): Tags, Host, Pfade; Dateiliste mit Hash (Manifest normalisiert)
  local repo="$1" t="$2" id
  RESTIC_REPOSITORY="$repo" RESTIC_PASSWORD_FILE="$t/restic-pw" restic snapshots --json |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const x of JSON.parse(s).sort((a,b)=>a.time<b.time?-1:1))console.log(x.id, JSON.stringify({host:x.hostname,tags:x.tags,paths:x.paths}))})' |
    while read -r id meta; do
      printf 'SNAPSHOT %s\n' "$meta"
      rm -rf "$t/restore"
      RESTIC_REPOSITORY="$repo" RESTIC_PASSWORD_FILE="$t/restic-pw" restic restore "$id" --target "$t/restore" >/dev/null
      (cd "$t/restore" && find . -type f -print0 | LC_ALL=C sort -z | while IFS= read -r -d '' f; do
        case "$f" in
          */MANIFEST.sha256) printf '%s %s\n' "abgeleitet" "$f" ;;
          */MANIFEST.json|*/FERTIG) printf '%s %s\n' "$(normal "$t" <"$f" | sed -E 's/"(erstellt|zeit|ende|beginn|start)":"[^"]*"/"\1":"<Z>"/g; s/"[a-z]*[Mm]s":[0-9]+/"<ms>":0/g' | sha256sum | cut -c1-16)" "$f" ;;
          *) printf '%s %s\n' "$(sha256sum <"$f" | cut -c1-16)" "$f" ;;
        esac
      done)
      rm -rf "$t/restore"
    done | normal "$t"
}

umgebung() { # Variante → T
  local v="$1"
  local t="$BASIS/lauf-$v"
  mkdir -m 700 "$t"
  cp -a "$SAAT/daten-0" "$t/daten"; cp -a "$SAAT/zustand" "$t/zustand"; cp -a "$SAAT/merk" "$t/merk"
  mkdir -m 700 "$t/status" "$t/protokoll" "$t/cfg"
  # Vorgefundenes wie auf dem VPS: zwei alte lokale Kopien (30 Tage), Rückwegdateien im Anwendungsverzeichnis
  mkdir -p "$t/status/lokal" "$t/app"; chmod 700 "$t/status/lokal"
  for n in 20261001T023000Z 20261002T023000Z; do
    mkdir -p "$t/status/lokal/centric-sicherung-$n/centric"; echo '{"alt":1}' >"$t/status/lokal/centric-sicherung-$n/centric/x.json"
    : >"$t/status/lokal/centric-sicherung-$n/FERTIG"; touch -d '30 days ago' "$t/status/lokal/centric-sicherung-$n"
  done
  for n in data.vor-20261001T000000Z.tar.gpg zustand.vor-20261001T000000Z.tar.gpg .env.vor-20261001T000000Z data.vor-20261001T000000Z; do
    echo alt >"$t/app/$n"; touch -d '40 days ago' "$t/app/$n"
  done
  if [[ "${SZENARIO:-}" == gpg-reste ]]; then  # Randfall: verschlüsselte Kopien liegen schon im LOKAL_ZIEL
    for n in 20261001T023000Z 20261002T023000Z 20261003T023000Z; do echo alt >"$t/status/lokal/centric-sicherung-$n.tar.gpg"; done
  fi
  printf 'CENTRIC_PFEFFER="%s"\nCENTRIC_ADMIN=nur-probe\n' "$PFEFFER" >"$t/prod.env"
  printf '%s\n' "$RESTIC_PW" >"$t/restic-pw"; printf 'falsch-%s\n' "$RESTIC_PW" >"$t/restic-pw-falsch"
  chmod 600 "$t/prod.env" "$t/restic-pw" "$t/restic-pw-falsch"
  RESTIC_REPOSITORY="$t/repo" RESTIC_PASSWORD_FILE="$t/restic-pw" restic init >/dev/null
  RESTIC_REPOSITORY="$t/wbrepo" RESTIC_PASSWORD_FILE="$t/restic-pw" restic init >/dev/null
  # Konfiguration wie auf dem VPS: nur Schlüssel aus fd9dea35, KEINE neue Variable
  cat >"$t/cfg/env" <<EOF
CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:$(printf 'c%.0s' {1..64})
CENTRIC_DATEN_PFAD=$t/daten
CENTRIC_ENV_DATEI=$t/prod.env
RESTIC_REPOSITORY=$t/repo
RESTIC_PASSWORD_FILE=$t/restic-pw
RESTIC_BIN=$STUB/restic
DOCKER_BIN=$STUB/docker
ALARM_PING_URL=http://127.0.0.1:$PORT/ping/haupt
PROBE_PING_URL=http://127.0.0.1:$PORT/ping/probe
LOKAL_BEHALTEN=2
STATUS_VERZEICHNIS=$t/status
EOF
  sed "s#^RESTIC_PASSWORD_FILE=.*#RESTIC_PASSWORD_FILE=$t/restic-pw-falsch#" "$t/cfg/env" >"$t/cfg/env.falsch"
  cat >"$t/cfg/widerrufbuch.env" <<EOF
CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:$(printf 'c%.0s' {1..64})
CENTRIC_DATEN_PFAD=$t/daten
CENTRIC_ZUSTAND_PFAD=$t/zustand
CENTRIC_ENV_DATEI=$t/prod.env
RESTIC_REPOSITORY=$t/wbrepo
RESTIC_PASSWORD_FILE=$t/restic-pw
RESTIC_BIN=$STUB/restic
DOCKER_BIN=$STUB/docker
ALARM_PING_URL=http://127.0.0.1:$PORT/ping/wb
STATUS_VERZEICHNIS=$t/status
EOF
  chmod 600 "$t/cfg/"*
  echo "$t"
}

lauf() { # v t name skript konfig
  local v="$1" t="$2" name="$3" skript="$4" konfig="$5" rc=0 vorher nachher
  vorher="$(inventar "$t")"
  STUB_LOG="$t/protokoll/docker.log" STUB_WURZEL="$WURZEL" RESTIC_PROTOKOLL="$t/protokoll/restic.log" \
    bash "$BASIS/$v/deploy/sicherung/$skript" "$konfig" >"$t/protokoll/$name.aus" 2>&1 || rc=$?
  nachher="$(inventar "$t")"
  {
    echo "== $name: Exit $rc"
    echo "-- entfernt:"; comm -23 <(printf '%s\n' "$vorher" | awk '{print $2}' | sort) <(printf '%s\n' "$nachher" | awk '{print $2}' | sort)
    echo "-- neu:"; comm -13 <(printf '%s\n' "$vorher" | awk '{print $2}' | sort) <(printf '%s\n' "$nachher" | awk '{print $2}' | sort)
    echo "-- Ausgabe:"; normal "$t" <"$t/protokoll/$name.aus"
  } >>"$AUS/$v.ablauf"
}

variante() {
  local v="$1" t
  PORT="$2"
  PINGS="$BASIS/pings-$v.log"; : >"$PINGS"
  python3 "$WURZEL/deploy/sicherung/ci/ping-empfaenger.py" "$PORT" "$PINGS" & local emp=$!
  for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/bereit" && break; sleep 0.2; done
  : >"$PINGS"
  t="$(umgebung "$v")"
  for i in 1 2 3; do
    lauf "$v" "$t" "sicherung-$i" sicherung-ausser-haus.sh "$t/cfg/env"
    rm -rf "$t/daten"; cp -a "$SAAT/daten-$i" "$t/daten"
    sleep 1.1   # neue Sekunde → neuer Kopiename
  done
  lauf "$v" "$t" "sicherung-falsches-pw" sicherung-ausser-haus.sh "$t/cfg/env.falsch"
  lauf "$v" "$t" "widerrufbuch-1" widerrufbuch-sicherung.sh "$t/cfg/widerrufbuch.env"
  rm -rf "$t/daten" "$t/zustand"; cp -a "$SAAT/daten-w1" "$t/daten"; cp -a "$SAAT/zustand-w1" "$t/zustand"
  lauf "$v" "$t" "widerrufbuch-2" widerrufbuch-sicherung.sh "$t/cfg/widerrufbuch.env"
  lauf "$v" "$t" "widerrufbuch-probe" widerrufbuch-probe.sh "$t/cfg/widerrufbuch.env"
  kill "$emp" 2>/dev/null || true
  normal "$t" <"$t/protokoll/restic.log" >"$AUS/$v.restic-aufrufe"
  normal "$t" <"$t/protokoll/docker.log" | sed -E 's/--memory [^ ]+//' >"$AUS/$v.docker-aufrufe"
  sed -E 's#/ping/[a-z]+#&#' "$PINGS" | normal "$t" >"$AUS/$v.pings"
  snapshot_inhalt "$t/repo" "$t" >"$AUS/$v.snapshots-ablage"
  snapshot_inhalt "$t/wbrepo" "$t" >"$AUS/$v.snapshots-widerrufbuch"
  inventar "$t" >"$AUS/$v.inventar-ende"
  for f in "$t/status/"*.json; do printf '%s: ' "$(basename "$f")"; normal "$t" <"$f"; echo; done >"$AUS/$v.status"
  (cd "$t/status/log" && for f in *; do echo "## $(normal "$t" <<<"$f")"; normal "$t" <"$f"; done) >"$AUS/$v.logs"
}

variante alt 18871
variante neu 18872
cd "$AUS"
for f in ablauf restic-aufrufe docker-aufrufe pings snapshots-ablage snapshots-widerrufbuch inventar-ende status logs; do
  if diff -u "alt.$f" "neu.$f" >"diff.$f"; then echo "GLEICH  $f"; rm -f "diff.$f"; else echo "ANDERS  $f ($(grep -c '^[-+][^-+]' "diff.$f") Zeilen)"; fi
done
