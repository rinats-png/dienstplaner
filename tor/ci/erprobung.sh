#!/usr/bin/env bash
# =====================================================================
#  tor/ci/erprobung.sh — das Tor (E-DEPLOY-1a) mit echtem Docker erproben: Installation mit installieren.sh, dann
#  kandidat, abnahme, ausliefern und rueckweg über tor-ssh, wie sie die Workflows aufrufen.
#  NUR auf einem Wegwerf-Runner von GitHub (Workflow tor-docker-erprobung.yml), nie auf dem VPS oder einem
#  Arbeitsrechner: Das Skript legt ein Konto an, schreibt /etc/hosts und die CA-Liste des Systems, installiert nach
#  /opt/centric-tor und ändert die Rechte von /root.
#
#  Alles synthetisch: ein eigenes Git-Repository aus dem ausgecheckten Stand (Ausgangsstand A, Seitenzweig S,
#  Zusammenführung M auf main), zufällige Werte, keine Secrets. github.com und die Anwendungsdomain zeigen über
#  /etc/hosts auf einen lokalen HTTPS-Stellvertreter (stellvertreter.py, Wegwerf-CA): Das Tor holt nur von dort,
#  und die Nachprüfung des Schalters erreicht nur den Container auf dem Runner. Keine Verbindung zur Produktion.
#
#  Bewusste Abweichungen vom Ablauf auf dem Server (die Attrappen-Tests decken diese Teile ab):
#   - kein sshd: Aufrufe direkt über tor-ssh mit SSH_ORIGINAL_COMMAND, als Betriebskonto;
#   - H6 nur als Vermerk im Journal (alte-zugaenge-entziehen prüft den sshd des Runners nicht sinnvoll);
#   - Schlüssel von root lesbar (/root 0711, .ssh 0755, authorized_keys 0644) statt der Bindung M-2b;
#   - /opt wird vorab auf root und ohne Schreibrecht für Gruppe und andere gesetzt, wie auf dem Server: Auf dem Runner
#     ist /opt ab Werk für andere schreibbar, und das Tor weist darunterliegende Verzeichnisse dann zu Recht ab.
#     Vorgabe-ACLs auf /opt und dem Heim des Betriebskontos werden entfernt (sie ersetzen sonst die umask).
#  Rückgabe: 0 alle Fälle belegt · 1 mindestens ein Fall nicht belegt · 2 Vorbereitung gescheitert
# =====================================================================
# „A && B || abbruch“ ist gewollt (abbruch endet immer); Texte in einfachen Anführungszeichen sind Programme für
# bash -c/sh -c; Umleitungen nach sudo schreiben bewusst als Aufrufer (Protokolle gehören dem Runner); Funktionen
# laufen über pruefe/trap.
# shellcheck disable=SC2015,SC2016,SC2024,SC2317,SC2329
set -uo pipefail

[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && -n "${RUNNER_TEMP:-}" &&
  -d "${GITHUB_WORKSPACE:-}" ]] || { echo "nur auf einem Wegwerf-Runner von GitHub" >&2; exit 2; }
TOR=/opt/centric-tor ZUSTAND=/var/lib/centric-tor JOURNAL=/var/lib/centric-tor-rueckbau
V=/opt/apps/centric-dienstplanung WEB=/opt/proxy/sites/centric-website KLON=/root/centric-tor-klon
for p in "$TOR" "$ZUSTAND" "$JOURNAL" "$V" /opt/proxy "$KLON"; do
  [[ ! -e "$p" ]] || { echo "$p besteht schon: kein frischer Runner" >&2; exit 2; }
done

B="$RUNNER_TEMP/tor-erprobung" P="$RUNNER_TEMP/tor-erprobung/protokolle"
QUELLE_URL=https://github.com/rinats-png/dienstplaner.git APP=app.centric-dienstplanung.de
HIER="$(cd "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$P" || exit 2
hex() { openssl rand -hex "$1"; }
vorbereitung() { echo "::error::Vorbereitung gescheitert: $*"; exit 2; }

aufraeumen() {
  sudo pkill -f "$HIER/stellvertreter.py" 2>/dev/null
  [[ ! -f "$B/hosts.vorher" ]] || sudo cp -- "$B/hosts.vorher" /etc/hosts
}
trap aufraeumen EXIT

# ---------------------------------------------------------------- synthetisches Repository
echo "== Synthetisches Repository (A → Seitenzweig S → Zusammenführung M auf main)"
R="$B/arbeit"
mkdir -p "$R" "$B/start-quelle" && git -C "$GITHUB_WORKSPACE" archive --format=tar HEAD | tar -xf - -C "$R" || vorbereitung archiv
g() { git -C "$R" -c user.name=Erprobung -c user.email=erprobung@example.invalid -c commit.gpgsign=false "$@"; }
{ g init -q -b main && g add -A && g commit -q -m "Erprobung: Ausgangsstand"; } || vorbereitung "Commit A"
A="$(g rev-parse HEAD)"
# ED-7 A: Der Seitenzweig trägt die Erklärung zur Datenverträglichkeit gegenüber dem laufenden Stand A (Server unverändert).
{ g checkout -q -b seite && printf 'seite\n' >"$R/erprobung-seite.txt" &&
    python3 -I -S "$R/deploy/rueckweg-daten.py" schreiben --gegen "$A" --datenumstellung keine --vertraeglich ja \
      --nachweis docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md >"$R/deploy/rueckweg-datenstand" &&
    g add erprobung-seite.txt deploy/rueckweg-datenstand && g commit -q -m "Erprobung: Seitenzweig"; } || vorbereitung "Commit S"
S="$(g rev-parse HEAD)"
{ g checkout -q main && g merge -q --no-ff -m "Erprobung: Zusammenführung" seite; } || vorbereitung "Commit M"
M="$(g rev-parse HEAD)"
NACKT="$B/github/rinats-png/dienstplaner.git"
mkdir -p "$(dirname -- "$NACKT")" &&
  git clone -q --bare --no-local "$R" "$NACKT" && git -C "$NACKT" repack -q -a -d && git -C "$NACKT" update-server-info ||
  vorbereitung "nacktes Repository"
g archive --format=tar "$A" | tar -xf - -C "$B/start-quelle" || vorbereitung "Quelle des Startstands"
# Gleiche Bytes wie im Tor (spiegel_git: tar.umask=0022): Die Prüfsumme der Quelle ist vorab bekannt.
Q_M="$(git -C "$NACKT" -c tar.umask=0022 archive --format=tar "$M" | sha256sum | cut -d' ' -f1)"
echo "A=$A S=$S M=$M quelle(M)=$Q_M"

# ---------------------------------------------------------------- Stellvertreter für github.com und die Anwendung
echo "== HTTPS-Stellvertreter für github.com und $APP (Wegwerf-CA, /etc/hosts)"
(
  set -e
  cd "$B"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=CENTRIC Erprobung CA" -keyout ca.key -out ca.crt \
    -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -subj "/CN=github.com" -keyout dienst.key -out dienst.csr 2>/dev/null
  printf 'subjectAltName=DNS:github.com,DNS:%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$APP" >dienst.ext
  openssl x509 -req -in dienst.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 1 -extfile dienst.ext -out dienst.crt 2>/dev/null
  rm -f ca.key
) || vorbereitung zertifikate
sudo install -m 644 "$B/ca.crt" /usr/local/share/ca-certificates/centric-erprobung.crt && sudo update-ca-certificates >/dev/null ||
  vorbereitung "CA-Liste"
cp /etc/hosts "$B/hosts.vorher" && printf '127.0.0.1 github.com %s\n' "$APP" | sudo tee -a /etc/hosts >/dev/null || vorbereitung hosts
for h in github.com "$APP"; do
  [[ "$(getent ahosts "$h" | awk '{ print $1 }' | sort -u)" == 127.0.0.1 ]] || vorbereitung "$h zeigt nicht nur auf 127.0.0.1"
done
sudo python3 -I "$HIER/stellvertreter.py" "$B/github" "$B/dienst.crt" "$B/dienst.key" 443 >"$P/stellvertreter.log" 2>&1 &
for _ in $(seq 30); do
  [[ "$(curl -s -m 5 "https://github.com/rinats-png/dienstplaner.git/HEAD")" == "ref: refs/heads/main" ]] && break
  sleep 1
done
[[ "$(curl -s -m 5 "https://github.com/rinats-png/dienstplaner.git/HEAD")" == "ref: refs/heads/main" ]] || vorbereitung stellvertreter

# ---------------------------------------------------------------- Betriebskonto, Verzeichnisse, Startstand
echo "== Betriebskonto (uid 1000 wie admin), Betriebs- und Website-Verzeichnis, Sicherung"
if ! KONTO="$(getent passwd 1000 | cut -d: -f1)" || [[ -z "$KONTO" ]]; then
  getent group 1000 >/dev/null || sudo groupadd -g 1000 betrieb || vorbereitung groupadd
  sudo useradd -u 1000 -g 1000 -m -d /home/betrieb -s /bin/bash betrieb || vorbereitung useradd
  KONTO=betrieb
fi
KGID="$(id -g "$KONTO")" HEIM="$(getent passwd "$KONTO" | cut -d: -f6)"
sudo install -d -o 1000 -g "$KGID" -m 750 "$HEIM" && sudo chmod go-w "$HEIM" && sudo usermod -aG docker "$KONTO" || vorbereitung konto
als() { sudo -u "$KONTO" -H "$@"; }
ablegen() { # quelle ziel modus: Datei dem Betriebskonto
  sudo install -o 1000 -g "$KGID" -m "$3" -- "$1" "$2"
}
PFEFFER="$(hex 32)" ADMIN="$(hex 24)" RPW="$(hex 32)" KOPIEN="$(hex 32)"
for w in "$PFEFFER" "$ADMIN" "$RPW" "$KOPIEN"; do echo "::add-mask::$w"; done
ssh-keygen -q -t ed25519 -N '' -C erprobung-betreiber -f "$B/betreiber" || vorbereitung schluessel
ALT="centric-dp:${A:0:8}"
(
  set -e
  umask 077
  mkdir -p "$B/vorlage"
  cd "$B/vorlage"
  printf 'CENTRIC_PFEFFER=%s\nCENTRIC_ADMIN=%s\nCENTRIC_VERTRAUTE_PROXYS=10.255.255.1\nCENTRIC_BASIS=https://%s\nIMAGE_DIGEST=sha256:%s\n' \
    "$PFEFFER" "$ADMIN" "$APP" "$(printf '0%.0s' {1..64})" >umgebung
  printf 'services:\n  centric-dp-web:\n    image: %s\n' "$ALT" >override
  printf '%s\n' "$RPW" >restic-pw
  printf '%s\n' "$KOPIEN" >kopien
  cp "$B/betreiber.pub" ak
)
echo "  /opt vorher: $(stat -c '%U:%G %a' /opt)"
sudo chown root:root /opt && sudo chmod go-w /opt || vorbereitung "/opt"
# Vorgabe-ACLs (falls das Runner-Abbild sie setzt) ersetzen die umask neu angelegter Dateien; auf dem Server gibt es
# keine. Sichtbar machen und entfernen, damit Rechte wie auf dem Server entstehen.
if command -v getfacl >/dev/null && command -v setfacl >/dev/null; then
  sudo getfacl -ps /opt "$HEIM" 2>/dev/null | grep -E '^(# file|default:)' | head -20 | sed 's/^/  ACL vorher: /'
  sudo setfacl -bk /opt && sudo setfacl -R -bk "$HEIM" || vorbereitung "ACL"
else
  echo "  ACL: getfacl/setfacl fehlen"
fi
{
  sudo install -d -m 755 /opt/apps /opt/proxy /opt/proxy/sites "$WEB" "$WEB/releases" "$WEB/releases/r0" &&
    printf '<!doctype html><title>Erprobung</title>\n' | sudo tee "$WEB/releases/r0/index.html" >/dev/null &&
    sudo ln -s releases/r0 "$WEB/aktuell" &&
    sudo install -d -o 1000 -g "$KGID" -m 750 "$V" && sudo install -d -o 1000 -g "$KGID" -m 700 "$V/data" "$V/zustand" &&
    ablegen "$B/vorlage/umgebung" "$V/.env" 600 && ablegen "$B/vorlage/override" "$V/compose.override.yml" 644 &&
    ablegen "$B/start-quelle/deploy/compose.yml" "$V/compose.yml" 644 &&
    ablegen "$B/start-quelle/deploy/FREIGEGEBENE-IMAGES.md" "$V/FREIGEGEBENE-IMAGES.md" 644 &&
    sudo install -d -o 1000 -g "$KGID" -m 700 "$HEIM/.ssh" "$HEIM/.config" "$HEIM/.config/centric-sicherung" \
      "$HEIM/sicherung-status" "$HEIM/sicherung-repo" &&
    ablegen "$B/vorlage/ak" "$HEIM/.ssh/authorized_keys" 600 &&
    ablegen "$B/vorlage/restic-pw" "$HEIM/.config/centric-sicherung/restic-pw" 600 &&
    ablegen "$B/vorlage/kopien" "$HEIM/.config/centric-sicherung/kopien.schluessel" 600
} || vorbereitung verzeichnisse
rm -rf -- "$B/vorlage"

echo "== Startstand: Bild aus A (Release-Dockerfile, Revision A), Testdaten, Dienst"
docker network create proxy >/dev/null || vorbereitung "Netz proxy"
docker build -q --label "org.opencontainers.image.revision=$A" --build-arg "VITE_ANWENDUNG_URL=https://$APP" \
  --build-arg VITE_KONTAKT_MAIL=test@example.invalid -t "$ALT" "$B/start-quelle" >"$P/bau-start.log" 2>&1 ||
  { tail -30 "$P/bau-start.log"; vorbereitung "Bau des Startbilds"; }
ALTID="$(docker image inspect -f '{{.Id}}' "$ALT")"
als docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL --user 1000:1000 --env-file "$V/.env" \
  -v "$V/data:/data" -v "$B/start-quelle/deploy/sicherung/ci/testdaten.mjs:/ci/testdaten.mjs:ro" --entrypoint node "$ALTID" \
  /ci/testdaten.mjs >"$P/testdaten.log" 2>&1 || { tail -20 "$P/testdaten.log"; vorbereitung testdaten; }
printf 'CENTRIC_PROD_IMAGE=%s\nCENTRIC_DATEN_PFAD=%s\nCENTRIC_ENV_DATEI=%s\nRESTIC_REPOSITORY=%s\nRESTIC_PASSWORD_FILE=%s\nSTATUS_VERZEICHNIS=%s\n' \
  "$ALTID" "$V/data" "$V/.env" "$HEIM/sicherung-repo" "$HEIM/.config/centric-sicherung/restic-pw" "$HEIM/sicherung-status" |
  als sh -c 'umask 077 && cat >"$1"' _ "$HEIM/.config/centric-sicherung/env" || vorbereitung sicherungskonfig
[[ "$(sudo stat -c %a "$HEIM/.config/centric-sicherung/env")" == 600 ]] ||
  vorbereitung "Sicherungskonfig nicht 600 ($(sudo stat -c %a "$HEIM/.config/centric-sicherung/env"))"
als env RESTIC_PASSWORD_FILE="$HEIM/.config/centric-sicherung/restic-pw" restic -r "$HEIM/sicherung-repo" init >/dev/null ||
  vorbereitung "restic init"
als docker compose --project-directory "$V" -f "$V/compose.yml" -f "$V/compose.override.yml" up -d --pull never centric-dp-web \
  >"$P/start.log" 2>&1 || { cat "$P/start.log"; vorbereitung "Start des Dienstes"; }
gesund() { docker inspect -f '{{.State.Health.Status}}' centric-dp-web 2>/dev/null; }
for _ in $(seq 90); do [[ "$(gesund)" == healthy ]] && break; sleep 2; done
[[ "$(gesund)" == healthy ]] || vorbereitung "Startstand nicht healthy"
oeffentlich() { curl -s -m 10 "https://$APP/gesund"; }
[[ "$(oeffentlich)" == '{"status":"ok"}' ]] || vorbereitung "Startstand über $APP nicht erreichbar"

# ---------------------------------------------------------------- Fälle
printf '| Fall | Ergebnis | Antwort des Tors | Hinweis |\n|---|---|---|---|\n' >"$P/ergebnis.md"
GESAMT=0 FEHLER=() AUS="" RC=""
pruefe() { local was="$1"; shift; "$@" >/dev/null 2>&1 || { FEHLER+=("$was"); echo "  FEHLT: $was"; }; }
fall_ende() { # name
  local e=belegt
  ((${#FEHLER[@]} == 0)) || { e="NICHT belegt"; GESAMT=1; }
  echo "ERGEBNIS $1: $e — $AUS (Rückgabe $RC) ${FEHLER[*]-}"
  printf '| %s | %s | `%s` (%s) | %s |\n' "$1" "$e" "$AUS" "$RC" "${FEHLER[*]-}" >>"$P/ergebnis.md"
  FEHLER=()
}
# Aufruf wie über SSH: Rolle aus dem Zwangsbefehl, Befehl aus SSH_ORIGINAL_COMMAND, als Betriebskonto.
tor() { # rolle befehl…
  AUS="$(sudo -u "$KONTO" /usr/bin/env -i SSH_ORIGINAL_COMMAND="${*:2}" "$TOR/tor-ssh" "$1" 2>&1 | head -c 2048)"
  RC=$? # pipefail: Rückgabe von tor-ssh
  printf '%s %s -> %s (Rückgabe %s)\n' "$(date -u +%H:%M:%S)" "$*" "$AUS" "$RC" >>"$P/tor-aufrufe.txt"
}
inst() { # modus angaben… → Ausgabe in $P/installieren-<modus>.txt
  local d="$P/installieren-$1${ROLLE_TXT:-}.txt"
  sudo "$KLON/tor/installieren.sh" "$@" >"$d" 2>&1
  RC=$?
  AUS="$(grep -E '^(Installiert|TROCKENLAUF|ABBRUCH|GESCHEITERT|Private Schlüssel|k[123] neu)' "$d" | head -1)"
}
laeuft() { [[ "$(docker inspect -f '{{.Image}}' centric-dp-web 2>/dev/null)" == "$1" ]]; }
abbild() { # [wurzel]: Prüfsummen der Fachdaten (Namen relativ zu data/)
  sudo bash -c 'cd "$1" && find data -type f -path "data/centric/*" -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum' _ "${1:-$V}"
}
gleich() { # referenz name: bei Abweichung nur die Dateinamen ins Protokoll
  abbild >"$B/nachher.txt" && [[ -s "$1" ]] && cmp -s "$1" "$B/nachher.txt" && return
  diff "$1" "$B/nachher.txt" | awk '/^[<>]/ { print $1, $3 }' >"$P/daten-abweichung-$2.txt"
  return 1
}
daten_gleich() { gleich "$B/vorher.txt" "$1"; }
# Der Dienst läuft während des Wechsels weiter und darf schreiben (Löschlauf 60 s nach dem Start); maßgeblich für
# den Wechsel selbst ist der Stand beim Anhalten, den vps-deploy.sh als Rückwegsatz .vor-<ST> kopiert und prüft.
satz_gleich() { # name
  local s
  s="$(sudo bash -c 'ls -1d "$1"/.vor-* 2>/dev/null | tail -1' _ "$V")" && [[ -n "$s" ]] || return 1
  abbild "$s" >"$B/satz.txt" && gleich "$B/satz.txt" "$1"
}
status_hat() { # wert: Status OK und enthält „wert“ (AUS und RC des Falls bleiben)
  local a="$AUS" r="$RC" s
  tor k1 status
  s="$AUS" AUS="$a" RC="$r"
  [[ "$s" == "TOR status OK "* && " $s " == *" $1 "* ]]
}

echo "== Fall installation (root, frischer voller Klon über den Stellvertreter)"
sudo bash -c 'umask 022 && git clone -q "$1" "$2" && git -C "$2" checkout -q --detach "$3"' _ "$QUELLE_URL" "$KLON" "$A" ||
  vorbereitung "Klon für die Installation"
STD=(--commit "$A" --konto "$KONTO" --startbild "$ALTID" --betreiber-schluessel "$B/betreiber.pub")
inst trocken "${STD[@]}"
pruefe "Trockenlauf 0" test "$RC" = 0
pruefe "Trockenlauf ohne Mangel" bash -c '! grep -q "PRUEFUNG NICHT BESTANDEN" "$1"' _ "$P/installieren-trocken.txt"
inst ausfuehren "${STD[@]}"
pruefe "Installation 0" test "$RC" = 0
pruefe "Installiert" grep -q '^Installiert\.' "$P/installieren-ausfuehren.txt"
pruefe "kein privater Schlüssel in der Ausgabe" bash -c '! grep -qE "PRIVATE KEY|LS0tLS1CRUdJTi" "$1"' _ "$P/installieren-ausfuehren.txt"
fall_ende installation
[[ "$RC" == 0 ]] || { cat "$P/installieren-trocken.txt" "$P/installieren-ausfuehren.txt" | grep -vE '^INVENTUR ' | tail -60; exit 1; }

echo "== Fall status-nach-installation"
tor k1 status
pruefe "Status OK" status_hat "aktiv=$A"
pruefe "zugang=abweichung (Schlüssel vorläufig)" status_hat "zugang=abweichung"
fall_ende status-nach-installation

echo "== Fall rolle-k1-ohne-ausliefern"
tor k1 ausliefern "$M" "sha256:$(printf '0%.0s' {1..64})" rueckweg=erlaubt
pruefe "Rückgabe 2" test "$RC" = 2
pruefe "UNGUELTIG" test "$AUS" = "TOR - UNGUELTIG aufruf"
fall_ende rolle-k1-ohne-ausliefern

echo "== Fall kandidat-seitenzweig (nicht auf der ersten Elternlinie von main)"
tor k1 kandidat "$S"
pruefe "Rückgabe 3" test "$RC" = 3
pruefe "nicht-auf-main" grep -q "^TOR kandidat ABGELEHNT nicht-auf-main " <<<"$AUS"
fall_ende kandidat-seitenzweig

echo "== Fall kandidat (Bau mit dem Dockerfile des Tors)"
tor k1 kandidat "$M"
NEU="$(grep -oE 'bild=sha256:[0-9a-f]{64}' <<<"$AUS" | cut -d= -f2)"
pruefe "Rückgabe 0" test "$RC" = 0
pruefe "gebaut" grep -q "^TOR kandidat OK gebaut commit=$M quelle=$Q_M bild=sha256:" <<<"$AUS"
pruefe "Labels" test "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "de.centric.tor.quelle"}}' "$NEU" 2>/dev/null)" = "$M $Q_M"
pruefe "Dienst unberührt" laeuft "$ALTID"
fall_ende kandidat

echo "== Fall abnahme (isoliert, ohne Netz, smoke)"
tor k1 abnahme
pruefe "Rückgabe 0" test "$RC" = 0
pruefe "abgenommen" test "$AUS" = "TOR abnahme OK abgenommen commit=$M bild=$NEU"
pruefe "kein Abnahme-Container übrig" test -z "$(docker ps -aq --filter name=centric-tor-abnahme)"
pruefe "Dienst unberührt" laeuft "$ALTID"
fall_ende abnahme

echo "== Fall ausliefern-vor-h6 (vorläufige Schlüssel: fail-closed)"
tor k2 ausliefern "$M" "$NEU" rueckweg=erlaubt
pruefe "Rückgabe 3" test "$RC" = 3
pruefe "zugang" test "$AUS" = "TOR ausliefern ABGELEHNT zugang bild=$NEU"
pruefe "Dienst unberührt" laeuft "$ALTID"
fall_ende ausliefern-vor-h6

echo "== Fall h6-und-rotation (H6 als Vermerk, Rotation mit installieren.sh, Schlüssel von root lesbar)"
sudo bash -c 'umask 077 && date -u +%Y%m%dT%H%M%SZ >"$1/h6"' _ "$JOURNAL"
for r in k1 k2 k3; do
  ROLLE_TXT="-$r" inst schluessel-rotieren --rolle "$r" --ausfuehren
  pruefe "Rotation $r" test "$RC" = 0
done
sudo bash -c 'chmod 711 /root && install -d -m 755 /root/.ssh && rm -f /root/.ssh/authorized_keys2 &&
  install -m 644 "$1" /root/.ssh/authorized_keys' _ "$B/betreiber.pub"
inst schluessel-entsorgen
pruefe "Entsorgen" grep -q "^Private Schlüssel vom Server entfernt" "$P/installieren-schluessel-entsorgen.txt"
pruefe "zugang=ok" status_hat "zugang=ok"
fall_ende h6-und-rotation

echo "== Fall ausliefern (K2, Schalter vps-deploy.sh)"
abbild >"$B/vorher.txt"
tor k2 ausliefern "$M" "$NEU" rueckweg=erlaubt
pruefe "Rückgabe 0" test "$RC" = 0
pruefe "ausgeliefert" test "$AUS" = "TOR ausliefern OK ausgeliefert commit=$M bild=$NEU rueckweg=erlaubt"
pruefe "neues Bild läuft" laeuft "$NEU"
pruefe "healthy" test "$(gesund)" = healthy
pruefe "über $APP erreichbar" test "$(oeffentlich)" = '{"status":"ok"}'
pruefe "override=neu" sudo grep -qx "    image: centric-dp:${M:0:8}" "$V/compose.override.yml"
pruefe "Sicherungskonfig=neu" sudo grep -qx "CENTRIC_PROD_IMAGE=$NEU" "$HEIM/.config/centric-sicherung/env"
pruefe "Fachdaten unverändert" daten_gleich ausliefern
pruefe "Fachdaten wie im Rückwegsatz" satz_gleich ausliefern
pruefe "Status aktiv=M" status_hat "aktiv=$M"
# ED-7 A: Erklärung gegenüber A, Server und Abhängigkeiten gleich (Inhaltsvergleich im Spiegel): Automatik ja, Rückweg erlaubt.
pruefe "Protokoll: Automatik ja (Inhalt gleich)" sudo grep -qF -- "rueckweg-automatik=ja (datenumstellung=keine)" "$V/betrieb-protokoll.log"
fall_ende ausliefern

echo "== Fall ausliefern-zweimal (einmalig)"
tor k2 ausliefern "$M" "$NEU" rueckweg=erlaubt
pruefe "Rückgabe 3" test "$RC" = 3
pruefe "verwendet" test "$AUS" = "TOR ausliefern ABGELEHNT verwendet bild=$NEU"
pruefe "neues Bild läuft weiter" laeuft "$NEU"
fall_ende ausliefern-zweimal

echo "== Fall rueckweg (K1, auf den Startstand)"
tor k1 rueckweg
pruefe "Rückgabe 0" test "$RC" = 0
pruefe "zurück" test "$AUS" = "TOR rueckweg OK zurueck commit=$A bild=$ALTID"
pruefe "Startbild läuft" laeuft "$ALTID"
pruefe "healthy" test "$(gesund)" = healthy
pruefe "über $APP erreichbar" test "$(oeffentlich)" = '{"status":"ok"}'
pruefe "Sicherungskonfig=alt" sudo grep -qx "CENTRIC_PROD_IMAGE=$ALTID" "$HEIM/.config/centric-sicherung/env"
pruefe "Fachdaten wie im Rückwegsatz" satz_gleich rueckweg
gleich "$B/vorher.txt" seit-ausliefern ||
  echo "  Hinweis: Fachdaten seit vor dem Ausliefern vom laufenden Dienst geändert ($(wc -l <"$P/daten-abweichung-seit-ausliefern.txt") Zeilen, nur Namen im Protokoll)"
pruefe "Status aktiv=A" status_hat "aktiv=$A"
fall_ende rueckweg

echo "== Fall rueckweg-zweimal"
tor k1 rueckweg
pruefe "Rückgabe 3" test "$RC" = 3
pruefe "schon-zurueck" grep -q "^TOR rueckweg ABGELEHNT schon-zurueck" <<<"$AUS"
pruefe "Startbild läuft weiter" laeuft "$ALTID"
fall_ende rueckweg-zweimal

echo "== Fall ausliefern-nach-rueckweg (verbrauchte Freigabe)"
tor k2 ausliefern "$M" "$NEU" rueckweg=erlaubt
pruefe "Rückgabe 3" test "$RC" = 3
pruefe "verwendet" grep -q "^TOR ausliefern ABGELEHNT verwendet " <<<"$AUS"
pruefe "Startbild läuft weiter" laeuft "$ALTID"
fall_ende ausliefern-nach-rueckweg

# ---------------------------------------------------------------- ED-7 A: Datenverträglichkeit und R0 nach dem Start
# Zwei weitere Commits auf main: Das neue Bild verweigert den Start, sobald es ein Netz außerhalb von lo sieht. Abnahme
# und Proben des Schalters laufen ohne Netz und bestehen; der Dienst im Netz „proxy“ scheitert erst nach dem Wechsel.
# Seit 7b8717f16 endet JEDER Fehlschlag nach dem Start des neuen Bildes in R0 (Dienst angehalten, Rückgabe 7 im Schalter,
# Rückgabe 8 „dienst-gestoert“ im Tor, Rückwegsatz als .verbraucht markiert, Betreiber entscheidet). Die Erklärung steuert
# nur noch rueckweg-automatik=ja|nein im Protokoll bzw. den Vermerk rueckweg=erlaubt|gesperrt im Tor.
#   M2 ändert den Server und erklärt „datenumstellung=ja, vertraeglich=ja“ ⇒ rueckweg-automatik=ja, aber trotzdem R0.
#   M3 ändert den Server ebenso, erklärt aber „keine Datenumstellung“ ⇒ der Schalter vergleicht im Spiegel, meldet
#      rueckweg-automatik=nein (inhalt-abweichend) und endet ebenfalls in R0.
echo "== Vorbereitung ED-7: M2 (Erklärung: Umstellung ja, verträglich) und M3 (Erklärung: keine Umstellung, aber Server geändert)"
{
  g checkout -q main &&
    { printf '%s\n' 'import { networkInterfaces as erprobungNetz } from "node:os";' \
      'if (Object.values(erprobungNetz()).flat().some((a) => a && !a.internal)) { console.error("Erprobung: Netz vorhanden"); process.exit(3); }'
      cat "$R/server.mjs"; } >"$R/server.mjs.neu" && mv -- "$R/server.mjs.neu" "$R/server.mjs" &&
    python3 -I -S "$R/deploy/rueckweg-daten.py" schreiben --gegen "$A" --datenumstellung ja --vertraeglich ja \
      --nachweis docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md >"$R/deploy/rueckweg-datenstand" &&
    g add -A && g commit -q -m "Erprobung: Netzprüfung und Erklärung" && M2="$(g rev-parse HEAD)" &&
    python3 -I -S "$R/deploy/rueckweg-daten.py" schreiben --gegen "$A" --datenumstellung keine --vertraeglich ja \
      --nachweis docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md >"$R/deploy/rueckweg-datenstand" &&
    g add -A && g commit -q -m "Erprobung: Erklärung ohne Umstellung" && M3="$(g rev-parse HEAD)" &&
    git -C "$NACKT" fetch -q "$R" +main:main && git -C "$NACKT" repack -q -a -d && git -C "$NACKT" update-server-info
} || vorbereitung "Commits M2/M3"
echo "M2=$M2 M3=$M3"

bild_von() { grep -oE 'bild=sha256:[0-9a-f]{64}' <<<"$1" | cut -d= -f2; }
protokoll_hat() { sudo grep -qF -- "$1" "$V/betrieb-protokoll.log"; }

echo "== Fall ed7-kandidat-m2 (Server geändert, Umstellung erklärt)"
tor k1 kandidat "$M2"
NEU2="$(bild_von "$AUS")"
pruefe "Rückgabe 0" test "$RC" = 0
pruefe "gebaut" grep -q "^TOR kandidat OK gebaut commit=$M2 " <<<"$AUS"
tor k1 abnahme
pruefe "Abnahme besteht (ohne Netz)" test "$AUS" = "TOR abnahme OK abgenommen commit=$M2 bild=$NEU2"
pruefe "Dienst unberührt" laeuft "$ALTID"
fall_ende ed7-kandidat-m2

echo "== Fall ed7-mit-erklaerung (Fehlschlag nach dem Wechsel ⇒ R0, kein automatischer Rückweg)"
tor k2 ausliefern "$M2" "$NEU2" rueckweg=erlaubt
pruefe "Rückgabe 8" test "$RC" = 8
pruefe "dienst-gestoert" test "$AUS" = "TOR ausliefern FEHLER dienst-gestoert bild=$NEU2"
pruefe "Dienst angehalten (R0)" test "$(sudo docker inspect -f '{{.State.Running}}' centric-dp-web)" = false
pruefe "override=neu" sudo grep -qx "    image: centric-dp:${M2:0:8}" "$V/compose.override.yml"
pruefe "Sicherungskonfig=neu" sudo grep -qx "CENTRIC_PROD_IMAGE=$NEU2" "$HEIM/.config/centric-sicherung/env"
pruefe "Protokoll: Automatik ja" protokoll_hat "rueckweg-automatik=ja (datenumstellung=ja)"
pruefe "Protokoll: R0 nach Start" protokoll_hat "R0 (kein rueckweg nach dem start des neuen bildes)"
pruefe "Fachdaten wie im Rückwegsatz" satz_gleich ed7-mit-erklaerung
pruefe "nicht als ausgeliefert vermerkt" bash -c '! sudo grep -q -- " $1 " "$2"' _ "$M2" "$ZUSTAND/verlauf"
pruefe "Status: unterbrochen=ja" status_hat "unterbrochen=ja"
fall_ende ed7-mit-erklaerung

# Für den nächsten synthetischen Fall (M3) den Ausgangszustand auf dem Wegwerf-Runner zurücksetzen; data/ und zustand/ bleiben.
sudo bash -c 'rm -f -- "$1/laufend" "$2/.neu-gestartet" && printf "services:\n  centric-dp-web:\n    image: centric-dp:%s\n" "${3:0:8}" >"$2/compose.override.yml" &&
  sed -i -E "s|^CENTRIC_PROD_IMAGE=.*|CENTRIC_PROD_IMAGE=$4|" "$5/.config/centric-sicherung/env" &&
  docker compose --project-directory "$2" -f /opt/centric-tor/compose.yml -f "$2/compose.override.yml" up -d --pull never --force-recreate centric-dp-web >/dev/null' _ "$ZUSTAND" "$V" "$A" "$ALTID" "$HEIM" || vorbereitung "Reset nach ed7-mit-erklaerung"
for _ in $(seq 1 90); do [[ "$(gesund)" == healthy ]] && break; sleep 2; done
[[ "$(gesund)" == healthy ]] || vorbereitung "Reset nach ed7-mit-erklaerung nicht healthy"

echo "== Fall ed7-kandidat-m3 (Server geändert, aber keine Datenumstellung erklärt)"
tor k1 kandidat "$M3"
NEU3="$(bild_von "$AUS")"
pruefe "Rückgabe 0" test "$RC" = 0
tor k1 abnahme
pruefe "Abnahme besteht (ohne Netz)" test "$AUS" = "TOR abnahme OK abgenommen commit=$M3 bild=$NEU3"
pruefe "Dienst unberührt" laeuft "$ALTID"
fall_ende ed7-kandidat-m3

echo "== Fall ed7-ohne-erklaerung (Inhalt weicht von der Erklärung ab; Fehlschlag nach dem Wechsel ⇒ R0, Dienst angehalten, Betreiber entscheidet)"
SATZ_VORHER="$(sudo bash -c 'shopt -s nullglob; a=("$1"/.vor-*); printf "%s\n" "${#a[@]}"' _ "$V")"
VERBRAUCHT_VORHER="$(sudo bash -c 'shopt -s nullglob; a=("$1"/.vor-*.verbraucht); printf "%s\n" "${#a[@]}"' _ "$V")"
PROTOKOLL_VORHER="$(sudo bash -c 'if [[ -f "$1" ]]; then wc -l <"$1"; else echo 0; fi' _ "$V/betrieb-protokoll.log")"
protokoll_neu_hat() { sudo bash -c '[[ -f "$1" ]] && tail -n +"$(($2 + 1))" "$1" | grep -qF -- "$3"' _ "$V/betrieb-protokoll.log" "$PROTOKOLL_VORHER" "$1"; }
tor k2 ausliefern "$M3" "$NEU3" rueckweg=erlaubt
pruefe "Rückgabe 8" test "$RC" = 8
pruefe "dienst-gestoert" test "$AUS" = "TOR ausliefern FEHLER dienst-gestoert bild=$NEU3"
pruefe "Dienst angehalten (R0)" test "$(sudo docker inspect -f '{{.State.Running}}' centric-dp-web)" = false
pruefe "override=neu" sudo grep -qx "    image: centric-dp:${M3:0:8}" "$V/compose.override.yml"
pruefe "Sicherungskonfig=neu" sudo grep -qx "CENTRIC_PROD_IMAGE=$NEU3" "$HEIM/.config/centric-sicherung/env"
pruefe "Protokoll gewachsen" test "$(sudo bash -c 'if [[ -f "$1" ]]; then wc -l <"$1"; else echo 0; fi' _ "$V/betrieb-protokoll.log")" -gt "$PROTOKOLL_VORHER"
pruefe "Protokoll: Automatik nein" protokoll_neu_hat "rueckweg-automatik=nein (inhalt-abweichend)"
pruefe "Protokoll: R0 nach Start" protokoll_neu_hat "R0 (kein rueckweg nach dem start des neuen bildes)"
pruefe "neuer Rückwegsatz verbraucht" test "$(sudo bash -c 'shopt -s nullglob; a=("$1"/.vor-*.verbraucht); printf "%s\n" "${#a[@]}"' _ "$V")" -gt "$VERBRAUCHT_VORHER"
pruefe "neuer Rückwegsatz liegt vollständig bereit" test "$(sudo bash -c 'shopt -s nullglob; a=("$1"/.vor-*); printf "%s\n" "${#a[@]}"' _ "$V")" -gt "$SATZ_VORHER"
pruefe "Fachdaten wie im Rückwegsatz (nichts zurückgespielt, nichts gelöscht)" satz_gleich ed7-ohne-erklaerung
sleep 20
pruefe "auch nach 20 s kein Rückweg" test "$(sudo docker inspect -f '{{.State.Running}}' centric-dp-web)" = false
pruefe "Status: unterbrochen=ja" status_hat "unterbrochen=ja"
fall_ende ed7-ohne-erklaerung

echo "== Fall ed7-nach-stoerung (das Tor schaltet nichts mehr, bis der Betreiber quittiert)"
tor k2 ausliefern "$M3" "$NEU3" rueckweg=erlaubt
pruefe "abgewiesen" test "$RC" != 0
tor k1 rueckweg
pruefe "Rückweg abgewiesen" test "$RC" != 0
pruefe "Dienst bleibt angehalten (R0)" test "$(sudo docker inspect -f '{{.State.Running}}' centric-dp-web)" = false
pruefe "override=neu" sudo grep -qx "    image: centric-dp:${M3:0:8}" "$V/compose.override.yml"
fall_ende ed7-nach-stoerung

# ---------------------------------------------------------------- Protokolle
# Rechte (Namen und Modi, keine Inhalte) für die Fehlersuche
sudo ls -la "$V" "$HEIM/.config/centric-sicherung" >"$P/rechte.txt" 2>&1
sudo bash -c 'cp -- "$1"/protokoll.log "$1"/verlauf "$3"/ 2>/dev/null; mkdir -p "$3/tor-logs" "$3/schalter";
  cp -- "$1"/logs/*.log "$3/tor-logs/" 2>/dev/null; cp -- "$2"/deploy-protokoll-*.txt "$2"/betrieb-protokoll.log "$3/schalter/" 2>/dev/null;
  cp -- "$4"/deploy-logs/*.log "$3/schalter/" 2>/dev/null; chown -R "$5" "$3"' _ "$ZUSTAND" "$V" "$P" "$HEIM" "$(id -u):$(id -g)"
grep -vE '^(github\.com|app\.centric-dienstplanung\.de|-) ' "$P/stellvertreter.log" | grep -q . &&
  { echo "::error::Anfrage an einen anderen Host am Stellvertreter"; GESAMT=1; }
for w in "$PFEFFER" "$ADMIN" "$RPW" "$KOPIEN" "PRIVATE KEY" "LS0tLS1CRUdJTi"; do
  if grep -rqF -- "$w" "$P"; then
    echo "::error::Geheimniswert in den Protokollen — nichts hochladen"
    rm -rf -- "${P:?}"/*
    exit 1
  fi
done
echo "ERGEBNIS keine-werte-in-protokollen: belegt"
cat "$P/ergebnis.md"
[[ -z "${GITHUB_STEP_SUMMARY:-}" ]] || { echo "## Tor: Docker-Erprobung"; cat "$P/ergebnis.md"; } >>"$GITHUB_STEP_SUMMARY"
exit "$GESAMT"
