#!/usr/bin/env bash
# W234: vps-deploy.sh mit echtem Docker — NUR auf einem Wegwerf-Runner (GitHub Actions), nie auf dem VPS
# oder einem Arbeitsrechner. Äußerer Teil: Benutzer uid 1000 (wie admin auf dem VPS) und Ablage unter
# RUNNER_TEMP/w226 anlegen. Innerer Teil: Fälle fahren. Alles synthetisch.
set -uo pipefail

if [[ "${1:-}" != innen ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && -n "${RUNNER_TEMP:-}" ]] || { echo "nur auf einem Wegwerf-Runner" >&2; exit 2; }
  set -e
  B="$RUNNER_TEMP/w226"
  mkdir -p "$B/build/quelle" "$B/app" "$B/heim" "$B/protokolle"
  git archive --format=tar -o "$B/build/quelle.tar" HEAD
  tar -xf "$B/build/quelle.tar" -C "$B/build/quelle"
  getent group 1000 >/dev/null || sudo groupadd -g 1000 centricprobe
  getent passwd 1000 >/dev/null || sudo useradd -u 1000 -g 1000 -M -s /bin/bash centricprobe
  wer="$(getent passwd 1000 | cut -d: -f1)"
  sudo usermod -aG docker "$wer"
  d="$B"
  while [[ "$d" != / ]]; do sudo chmod o+x "$d"; d="$(dirname "$d")"; done
  sudo chown -R 1000:1000 "$B"
  rc=0
  sudo -u "$wer" env -i PATH="$PATH" HOME="$B/heim" B="$B" LANG=C.UTF-8 \
    bash "$B/build/quelle/deploy/autonom/ci/erprobung.sh" innen || rc=$?
  sudo chown -R "$(id -u):$(id -g)" "$B/protokolle"
  [[ ! -f "$B/protokolle/ergebnis.md" ]] || cat "$B/protokolle/ergebnis.md" >>"$GITHUB_STEP_SUMMARY"
  exit "$rc"
fi

# ---------------------------------------------------------------- innen (uid 1000)
umask 077
cd "${B:?}" || exit 2
Q="$B/build/quelle" V="$B/app" P="$B/protokolle" K="$B/heim/.config/centric-sicherung"
PORT=8088
hex() { openssl rand -hex "$1"; }
PFEFFER="$(hex 32)" ADMIN="$(hex 24)" RPW="$(hex 32)" KOPIEN="$(hex 32)"
for g in "$PFEFFER" "$ADMIN" "$RPW" "$KOPIEN"; do echo "::add-mask::$g"; done
ALTC="$(hex 20)"
ALT="centric-dp:${ALTC:0:8}"

mkdir -p "$V/data" "$V/zustand" "$K" "$B/heim/centric-sicherung" "$B/status"
chmod 700 "$V/data" "$V/zustand" "$K" "$B/status"
cp "$Q/deploy/compose.yml" "$Q/deploy/FREIGEGEBENE-IMAGES.md" "$V/"
cp -R "$Q/deploy/sicherung/." "$B/heim/centric-sicherung/"
printf 'services:\n  centric-dp-web:\n    image: %s\n' "$ALT" >"$V/compose.override.yml"
# IMAGE_DIGEST nur, weil compose.yml die Variable auch bei überschriebenem Bild verlangen kann (unten geprüft).
printf 'CENTRIC_PFEFFER=%s\nCENTRIC_ADMIN=%s\nCENTRIC_VERTRAUTE_PROXYS=10.255.255.1\nCENTRIC_BASIS=http://127.0.0.1:%s\nIMAGE_DIGEST=sha256:%s\n' \
  "$PFEFFER" "$ADMIN" "$PORT" "$(printf '0%.0s' {1..64})" >"$V/.env"
printf '%s\n' "$RPW" >"$K/restic-pw"
printf '%s\n' "$KOPIEN" >"$K/kopien.schluessel"
chmod 600 "$V/.env" "$K/restic-pw" "$K/kopien.schluessel"

echo "== Vorbereitung: altes Bild, Testdaten, Dienst"
docker version --format 'Docker {{.Server.Version}}'
docker compose version
docker network create proxy >/dev/null || exit 2
docker build -q --label "org.opencontainers.image.revision=$ALTC" --build-arg "VITE_ANWENDUNG_URL=http://127.0.0.1:$PORT" \
  --build-arg VITE_KONTAKT_MAIL=test@example.invalid -t "$ALT" "$Q" >"$P/bau-alt.log" 2>&1 || { tail -30 "$P/bau-alt.log"; exit 2; }
ALTID="$(docker image inspect -f '{{.Id}}' "$ALT")"
docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL --user 1000:1000 --env-file "$V/.env" \
  -v "$V/data:/data" -v "$Q/deploy/sicherung/ci/testdaten.mjs:/ci/testdaten.mjs:ro" --entrypoint node "$ALTID" \
  /ci/testdaten.mjs >"$P/testdaten.log" 2>&1 || { tail -20 "$P/testdaten.log"; exit 2; }
printf 'CENTRIC_PROD_IMAGE=%s\nCENTRIC_DATEN_PFAD=%s\nCENTRIC_ENV_DATEI=%s\nRESTIC_REPOSITORY=%s\nRESTIC_PASSWORD_FILE=%s\nSTATUS_VERZEICHNIS=%s\n' \
  "$ALTID" "$V/data" "$V/.env" "$B/repo" "$K/restic-pw" "$B/status" >"$K/env"
chmod 600 "$K/env"
RESTIC_PASSWORD_FILE="$K/restic-pw" restic -r "$B/repo" init >/dev/null || exit 2
compose() { docker compose --project-directory "$V" -f "$V/compose.yml" -f "$V/compose.override.yml" "$@"; }
compose up -d --pull never centric-dp-web >"$P/start-alt.log" 2>&1 || { cat "$P/start-alt.log"; exit 2; }

# „Öffentlich“: lokaler Weiterreicher auf die jeweils aktuelle Container-Adresse (der Dienst veröffentlicht keinen Port).
cat >"$B/weiter.py" <<'PY'
import http.client, http.server, subprocess, sys
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            ip = subprocess.check_output(["docker", "inspect", "-f", "{{.NetworkSettings.Networks.proxy.IPAddress}}", "centric-dp-web"], text=True).strip()
            c = http.client.HTTPConnection(ip, 3000, timeout=10); c.request("GET", self.path); r = c.getresponse(); body, code = r.read(), r.status
        except Exception:
            body, code = b"", 502
        self.send_response(code); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
python3 -I "$B/weiter.py" "$PORT" &
WEITER=$!
trap 'kill "$WEITER" 2>/dev/null' EXIT

gesund() { docker inspect -f '{{.State.Health.Status}}' centric-dp-web 2>/dev/null; }
for _ in $(seq 1 90); do [[ "$(gesund)" == healthy ]] && break; sleep 2; done
[[ "$(gesund)" == healthy ]] || { echo "alter Dienst nicht healthy"; docker logs centric-dp-web 2>&1 | grep -v '^Funktionen:' | tail -20; exit 2; }

# Quellarchiv eines Bildes, das die Probe (ohne Netz) besteht, im Dienst (mit Netz) aber ungesund ist.
# Rechte wie im Original: COPY übernimmt sie, mit 077 könnte der Benutzer node den Code nicht lesen.
(umask 022 && cp -R "$Q" "$B/kaputt")
cat >>"$B/kaputt/server.mjs" <<'JS'

import { networkInterfaces as w234n } from "node:os";
import w234h from "node:http";
if (Object.values(w234n()).flat().some((i) => !i.internal)) {
  const e = w234h.Server.prototype.emit;
  w234h.Server.prototype.emit = function (n, req, res) {
    if (n === "request" && req.url.startsWith("/gesund")) { res.statusCode = 503; res.end("{}"); return true; }
    return e.apply(this, arguments);
  };
}
JS
# Einträge ohne führendes „./“, wie bei git archive (das Skript liest „Dockerfile“ aus dem Archiv).
find "$B/kaputt" -mindepth 1 -maxdepth 1 -printf '%P\n' | tar -cf "$B/build/kaputt.tar" -C "$B/kaputt" -T -

# H2: vps-deploy.sh baut nicht mehr. Die Erprobung baut wie das Tor selbst und übergibt die Bild-ID.
declare -A BILDER=()
baue() { # $1 Commit, $2 Archiv → BILD (je Commit einmal)
  local k="$Q"
  [[ "$2" != */kaputt.tar ]] || k="$B/kaputt"
  if [[ -z "${BILDER[$1]+x}" ]]; then
    docker build -q --label "org.opencontainers.image.revision=$1" --build-arg "VITE_ANWENDUNG_URL=http://127.0.0.1:$PORT" \
      --build-arg VITE_KONTAKT_MAIL=test@example.invalid -t "centric-erprobung:${1:0:12}" "$k" >"$P/bau-${1:0:8}.log" 2>&1 ||
      { tail -30 "$P/bau-${1:0:8}.log"; exit 2; }
    BILDER[$1]="$(docker image inspect -f '{{.Id}}' "centric-erprobung:${1:0:12}")"
  fi
  BILD="${BILDER[$1]}"
}
export CENTRIC_VERZ="$V" CENTRIC_OEFFENTLICH="http://127.0.0.1:$PORT" CENTRIC_SICHERUNG_VERZ="$B/heim/centric-sicherung" \
  CENTRIC_SICHERUNG_KONFIG="$K/env" CENTRIC_PROBE_RUHE=5
SKRIPT="$Q/deploy/autonom/vps-deploy.sh"

printf '| Fall | Ergebnis | Exit | Hinweis |\n|---|---|---|---|\n' >"$P/ergebnis.md"
GESAMT=0 FEHLER=() CODE=0 AUS=""
pruefe() { local was="$1"; shift; "$@" >/dev/null 2>&1 || { FEHLER+=("$was"); echo "  FEHLT: $was"; }; }
fall_ende() { # $1 Name
  local e=belegt
  ((${#FEHLER[@]} == 0)) || { e="NICHT belegt"; GESAMT=1; }
  echo "ERGEBNIS $1: $e (Exit $CODE) ${FEHLER[*]-}"
  printf '| %s | %s | %s | %s |\n' "$1" "$e" "$CODE" "${FEHLER[*]-}" >>"$P/ergebnis.md"
  grep -E '^[0-9:]{8} ' "$AUS" | sed 's/^/  > /'
  if ((${#FEHLER[@]})); then
    echo "--- Ausgabe:"; cat "$AUS"
    echo "--- Laufprotokoll (Ende):"; latest_log="$(find "$B/heim/deploy-logs" -maxdepth 1 -type f -name '*.log' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2-)"; [[ -z "$latest_log" ]] || tail -n 40 "$latest_log" 2>/dev/null
  fi
  FEHLER=()
}
# Fachdaten und Schlüsselepoche: Prüfsummen je Datei. Ausgenommen: Prozess-/Sperrdateien und die zwei Laufvermerke,
# die der Server selbst bei jedem Start schreibt (aufraeumen:letzter, datenschutzlauf:letzter).
abbild() { (cd "$V" && find data zustand -type f ! -name '.prozess*' ! -path 'zustand/schreibhalt/*' ! -name 'aufraeumen%3Aletzter.json' ! -name 'datenschutzlauf%3Aletzter.json' -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum); }
# data/: Fachbestand (centric) muss gleich bleiben; zustand/: keine vorhandene Datei geändert oder entfernt.
daten_unveraendert() { # $1 Abbild vorher
  abbild >"$B/nachher.txt"
  echo "  data/zustand: $(diff "$1" "$B/nachher.txt" | grep -c '^[<>]') abweichende Zeilen, centric: $(grep -c ' data/centric/' "$1") Dateien"
  diff "$1" "$B/nachher.txt" | grep '^[<>]' | awk '{ print "    " $1 " " $3 }' | head -20
  grep -q ' data/centric/' "$1" &&
    diff <(grep ' data/centric/' "$1") <(grep ' data/centric/' "$B/nachher.txt") >/dev/null &&
    [[ -z "$(comm -23 <(grep ' zustand/' "$1" | LC_ALL=C sort) <(grep ' zustand/' "$B/nachher.txt" | LC_ALL=C sort))" ]]
}
daten_pruefen() { daten_unveraendert "$B/vorher.txt" || { FEHLER+=("data/zustand"); echo "  FEHLT: data/zustand"; }; }
kennung() { docker inspect -f '{{.Id}} {{.State.StartedAt}} {{.Image}}' centric-dp-web; }
saetze() { find "$V" -maxdepth 1 -type d -name '.vor-*' | wc -l; }
alter_stand() {
  pruefe "override=alt" grep -qx "    image: $ALT" "$V/compose.override.yml"
  pruefe "altes Bild läuft" test "$(docker inspect -f '{{.Image}}' centric-dp-web)" = "$ALTID"
  pruefe "healthy" test "$(gesund)" = healthy
  pruefe "öffentlich ok" test "$(curl -s -m 10 "http://127.0.0.1:$PORT/gesund")" = '{"status":"ok"}'
  pruefe "Sicherungskonfig=alt" grep -qx "CENTRIC_PROD_IMAGE=$ALTID" "$K/env"
  pruefe "keine Probecontainer" test -z "$(docker ps -aq --filter name=centric-probe)"
  pruefe "keine Arbeitsreste" test -z "$(find "$B/heim" -maxdepth 1 -name 'deploy-arbeit*')"
}
starte() { # $1 Fall, $2 Commit, $3 Archiv, $4 Schalter
  AUS="$P/fall-$1.txt"
  echo "== Fall $1"
  baue "$2" "$3"
  CENTRIC_BILD_ID="$BILD" CENTRIC_QUELLARCHIV="$3" bash "$SKRIPT" "$2" "$(sha256sum "$3" | cut -d' ' -f1)" "$4" >"$AUS" 2>&1
  CODE=$?
}
mit_signal() { # $1 Fall, $2 Commit, $3 Marke in der Ausgabe
  local pid i
  AUS="$P/fall-$1.txt"
  echo "== Fall $1"
  : >"$AUS"
  baue "$2" "$B/build/quelle.tar"
  CENTRIC_BILD_ID="$BILD" CENTRIC_QUELLARCHIV="$B/build/quelle.tar" bash "$SKRIPT" "$2" "$(sha256sum "$B/build/quelle.tar" | cut -d' ' -f1)" --ausfuehren >"$AUS" 2>&1 &
  pid=$!
  for ((i = 0; i < 12000; i++)); do
    grep -q "$3" "$AUS" && break
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.05
  done
  if grep -q "$3" "$AUS" && kill -TERM "$pid" 2>/dev/null; then
    echo "  SIGTERM nach \"$3\" gesendet"
  else
    FEHLER+=("Signal nicht gesendet")
  fi
  wait "$pid"
  CODE=$?
}

echo "== Feststellung: compose.yml ohne IMAGE_DIGEST trotz Override"
grep -v '^IMAGE_DIGEST=' "$V/.env" >"$B/env.ohne"
if docker compose --project-directory "$V" --env-file "$B/env.ohne" -f "$V/compose.yml" -f "$V/compose.override.yml" config -q >"$P/ohne-digest.log" 2>&1; then
  echo "FESTSTELLUNG ohne IMAGE_DIGEST: config läuft"
else
  echo "FESTSTELLUNG ohne IMAGE_DIGEST: config scheitert"
fi

vorher="$(kennung)"
starte trockenlauf "$(hex 20)" "$B/build/quelle.tar" --trocken
pruefe "Exit 0" test "$CODE" = 0
pruefe "Container unberührt" test "$(kennung)" = "$vorher"
pruefe "kein Rückwegsatz" test "$(saetze)" = 0
fall_ende trockenlauf

cp "$V/FREIGEGEBENE-IMAGES.md" "$B/liste.orig"
for art in commit rueckwegbild; do
  C="$(hex 20)"
  if [[ "$art" == commit ]]; then
    # shellcheck disable=SC2016
    printf '| `sha256:%s` | `%s` | 2026-01-01 | x.md | gesperrt | Erprobung |\n' "$(hex 32)" "$C" >>"$V/FREIGEGEBENE-IMAGES.md"
    meldung="Commit ist gesperrt"
  else
    # shellcheck disable=SC2016
    printf '| `%s` | `%s` | 2026-01-01 | x.md | gesperrt | Erprobung |\n' "$ALTID" "$(hex 20)" >>"$V/FREIGEGEBENE-IMAGES.md"
    meldung="Rückwegbild"
  fi
  vorher="$(kennung)"; abbild >"$B/vorher.txt"
  starte "gesperrt-$art" "$C" "$B/build/quelle.tar" --ausfuehren
  pruefe "Exit 4" test "$CODE" = 4
  pruefe "Meldung" grep -q "$meldung" "$AUS"
  pruefe "Container unberührt" test "$(kennung)" = "$vorher"
  pruefe "nicht benannt" test -z "$(docker images -q "centric-dp:${C:0:8}")"
  pruefe "kein Rückwegsatz" test "$(saetze)" = 0
  daten_pruefen
  alter_stand
  fall_ende "gesperrt-$art"
  cp "$B/liste.orig" "$V/FREIGEGEBENE-IMAGES.md"
done

abbild >"$B/vorher.txt"
mit_signal sigterm-angehalten "$(hex 20)" "5 Dienst anhalten"
pruefe "Exit 4" test "$CODE" = 4
pruefe "Anlass Signal" grep -q "unerwartetes Ende (Code 143)" "$AUS"
pruefe "alter Stand wieder gestartet" grep -q "alter Stand läuft wieder" "$AUS"
# shellcheck disable=SC2016
pruefe "nie gewechselt" bash -c '! grep -q "6 Wechsel" "$1"' _ "$AUS"
daten_pruefen
alter_stand
fall_ende sigterm-angehalten

r0_stand() { # $1 erwarteter Commit (Bildzeile und Sicherungskonfig bleiben auf dem neuen Stand, Dienst ist aus)
  local neu_id
  neu_id="$(docker image inspect -f '{{.Id}}' "centric-dp:${1:0:8}" 2>/dev/null)"
  pruefe "override=neu" grep -qx "    image: centric-dp:${1:0:8}" "$V/compose.override.yml"
  pruefe "Dienst angehalten (R0)" test "$(docker inspect -f '{{.State.Running}}' centric-dp-web)" = false
  pruefe "Sicherungskonfig=neu" grep -qx "CENTRIC_PROD_IMAGE=$neu_id" "$K/env"
  # shellcheck disable=SC2016
  pruefe "Rückwegsatz verbraucht" bash -c 'compgen -G "$1/.vor-*.verbraucht" >/dev/null' _ "$V"
  pruefe "keine Probecontainer" test -z "$(docker ps -aq --filter name=centric-probe)"
  pruefe "keine Arbeitsreste" test -z "$(find "$B/heim" -maxdepth 1 -name 'deploy-arbeit*')"
}
alt_zurueck_fuer_naechsten_fall() {
  # Nur für die nächsten synthetischen Erprobungsfälle auf dem Wegwerf-Runner; data/ und zustand/ bleiben unangetastet.
  printf 'services:\n  centric-dp-web:\n    image: %s\n' "$ALT" >"$V/compose.override.yml"
  sed -i -E "s|^CENTRIC_PROD_IMAGE=.*|CENTRIC_PROD_IMAGE=$ALTID|" "$K/env"
  rm -f -- "$V/.neu-gestartet"
  compose up -d --pull never --force-recreate centric-dp-web >>"$P/reset.log" 2>&1 || exit 2
  for _ in $(seq 1 90); do [[ "$(gesund)" == healthy ]] && break; sleep 2; done
  [[ "$(gesund)" == healthy ]] || { echo "Reset nach R0 nicht healthy" >&2; exit 2; }
}

C_SIG="$(hex 20)"
abbild >"$B/vorher.txt"
mit_signal sigterm-gewechselt "$C_SIG" "6 Wechsel auf"
pruefe "Exit 7" test "$CODE" = 7
pruefe "Anlass Signal" grep -q "unerwartetes Ende (Code 143)" "$AUS"
pruefe "R0 erreicht" grep -q "R0 erreicht" "$AUS"
daten_pruefen
r0_stand "$C_SIG"
fall_ende sigterm-gewechselt
alt_zurueck_fuer_naechsten_fall

C="$(hex 20)"
abbild >"$B/vorher.txt"
starte ungesund "$C" "$B/build/kaputt.tar" --ausfuehren
pruefe "Exit 7" test "$CODE" = 7
pruefe "Proben bestanden" grep -q "3 Proben bestanden" "$AUS"
pruefe "Anlass nicht healthy" grep -q "FEHLGESCHLAGEN: nicht healthy" "$AUS"
pruefe "R0 erreicht" grep -q "R0 erreicht" "$AUS"
daten_pruefen
r0_stand "$C"
fall_ende ungesund-r0
alt_zurueck_fuer_naechsten_fall

vorher="$(kennung)"; abbild >"$B/vorher.txt"; n="$(saetze)"
starte zweiter-lauf "$C" "$B/build/kaputt.tar" --ausfuehren
pruefe "Exit 4" test "$CODE" = 4
pruefe "Meldung" grep -q "schon einmal umgeschaltet" "$AUS"
pruefe "Container unberührt" test "$(kennung)" = "$vorher"
pruefe "kein neuer Rückwegsatz" test "$(saetze)" = "$n"
daten_pruefen
alter_stand
fall_ende zweiter-lauf

C="$(hex 20)"
abbild >"$B/vorher.txt"
starte erfolg "$C" "$B/build/quelle.tar" --ausfuehren
NEUID="$(docker image inspect -f '{{.Id}}' "centric-dp:${C:0:8}" 2>/dev/null)"
pruefe "Exit 0" test "$CODE" = 0
pruefe "override=neu" grep -qx "    image: centric-dp:${C:0:8}" "$V/compose.override.yml"
pruefe "neues Bild läuft" test "$(docker inspect -f '{{.Image}}' centric-dp-web)" = "$NEUID"
pruefe "healthy" test "$(gesund)" = healthy
pruefe "Sicherungskonfig=neu" grep -qx "CENTRIC_PROD_IMAGE=$NEUID" "$K/env"
pruefe "Rückwegsatz verschlüsselt und geprüft" grep -q "verschlüsselt und gegen den Klartext geprüft" "$AUS"
pruefe "Sicherung danach" grep -q "8 Sicherung und Probe nach dem Wechsel bestanden" "$AUS"
daten_pruefen
fall_ende erfolg

# Protokolle einsammeln; kein synthetisches Geheimnis darf darin stehen.
cp "$V"/deploy-protokoll-*.txt "$V/betrieb-protokoll.log" "$P/" 2>/dev/null
cp "$B/heim/deploy-logs/"*.log "$P/" 2>/dev/null
for g in "$PFEFFER" "$ADMIN" "$RPW" "$KOPIEN"; do
  if grep -rqF -- "$g" "$P"; then
    echo "::error::Geheimniswert in den Protokollen — nichts hochladen"
    rm -rf -- "${P:?}"/*
    exit 1
  fi
done
echo "ERGEBNIS keine-werte-in-protokollen: belegt"
cat "$P/ergebnis.md"
exit "$GESAMT"
