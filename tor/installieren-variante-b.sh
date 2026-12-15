#!/bin/bash
# =====================================================================
#  installieren-variante-b.sh — GEPARKT (E8). Früher tor/installieren.sh; die Installation des Ausführer-Modus ist
#  tor/installieren.sh. „ausfuehren“ und „rueckbau“ verweigert dieses Skript fest (Rückgabe 2); die Trockenläufe bleiben für
#  die Tests.
#  ENTWURF der Installation des Freigabetors (E-DEPLOY-1 Scheibe 3). NICHT ausgeführt.
#  NICHT AUSFÜHREN: Dieser Entwurf richtet die geparkte Variante B ein (sudo-Regel, root-eigenes Betriebsverzeichnis),
#  nicht den Ausführer-Modus aus E-DEPLOY-1a. Der Umbau steht aus (docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md).
#  Nur in der gemeinsamen Betreibersitzung, nach Opus-Review, als root, mit Sicherung vorher.
#
#    installieren.sh trocken          --agent A --betreiber B --verz V --schluessel PUB [--schluessel PUB2]
#    installieren.sh ausfuehren       (gleiche Angaben; nur als root)
#    installieren.sh rueckbau-trocken
#    installieren.sh rueckbau         (nur als root; stellt alles aus dem Journal wieder her)
#
#  „trocken“ ist die Vorgabe jedes Ablaufs: nur lesen, alle Prüfungen, vollständiger Plan, keine Änderung.
#  „ausfuehren“ schreibt vor JEDER Änderung Eigentümer, Rechte und Inhalt des Betroffenen ins Journal
#  (/var/lib/centric-tor-rueckbau); scheitert ein Schritt oder die Selbstprüfung, folgt sofort der Rückbau.
#
#  Prüfungen (fail-closed, auch im Trockenlauf):
#   - Agentenkonto existiert, uid nicht 0, nicht 1000 (Dienst), nicht die des Betreibers; in keiner der Gruppen
#     root, sudo, wheel, admin, adm, docker, lxd, disk, shadow und nicht in der Gruppe des Betreibers.
#   - Betreiberkonto existiert, uid nicht 0. Signierschlüssel: 1 oder 2, nur sk-ssh-ed25519 (Hardware).
#   - Betriebsverzeichnis mit data/, zustand/ (echte Verzeichnisse), .env, compose.override.yml.
#   - Werkzeuge: docker, python3, ssh-keygen, setpriv, runuser, flock, visudo, crontab.
#  Rückgabe: 0 gut · 2 Aufruf · 3 Prüfung nicht bestanden · 4 Ausführung gescheitert, Rückbau erfolgt
#            · 8 Rückbau unvollständig: von Hand nach dem Journal
# =====================================================================
# shellcheck disable=SC2015,SC2016
set -uo pipefail
umask 022
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin

QUELLE="$(cd "$(dirname -- "$0")/.." && pwd -P)"
TOR=/opt/centric-tor ZUSTAND=/var/lib/centric-tor EINGANG=/var/lib/centric-tor-eingang
JOURNAL=/var/lib/centric-tor-rueckbau SUDOERS=/etc/sudoers.d/centric-tor
DIENST_UID=1000
VERBOTEN_GRUPPEN="root sudo wheel admin adm docker lxd disk shadow"

MODUS="${1:-}"
shift || true
AGENT="" BETREIBER="" VERZ="" SCHLUESSEL=()
while (($#)); do
  case "$1" in
    --agent) AGENT="${2:-}"; shift 2 ;;
    --betreiber) BETREIBER="${2:-}"; shift 2 ;;
    --verz) VERZ="${2:-}"; shift 2 ;;
    --schluessel) SCHLUESSEL+=("${2:-}"); shift 2 ;;
    *) echo "unbekannte Angabe: $1" >&2; exit 2 ;;
  esac
done
case "$MODUS" in trocken | ausfuehren | rueckbau-trocken | rueckbau) ;; *) echo "Aufruf: $0 trocken|ausfuehren|rueckbau-trocken|rueckbau …" >&2; exit 2 ;; esac
# N-5: Auch kein Rückbau. Diese Variante teilt Journal und Zielorte mit tor/installieren.sh und räumte dessen
# Installation halb ab (die Zugänge des Tors blieben stehen).
if [[ "$MODUS" == ausfuehren || "$MODUS" == rueckbau ]]; then
  echo "Variante B ist geparkt (E8): $MODUS wird nicht ausgeführt; Rückbau des Tors: tor/installieren.sh rueckbau" >&2
  exit 2
fi

MAENGEL=0
mangel() { echo "PRUEFUNG NICHT BESTANDEN: $*"; MAENGEL=$((MAENGEL + 1)); }
ok() { echo "geprüft: $*"; }

# --- Prüfungen ----------------------------------------------------------------
konten_pruefen() {
  local au bu g bg
  [[ "$AGENT" =~ ^[a-z_][a-z0-9_-]{0,31}$ && "$BETREIBER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || { mangel "Kontonamen ungültig"; return; }
  [[ "$AGENT" != "$BETREIBER" && "$AGENT" != root ]] || { mangel "Agent ist root oder Betreiber"; return; }
  au="$(getent passwd "$AGENT" | cut -d: -f3)" bu="$(getent passwd "$BETREIBER" | cut -d: -f3)"
  [[ "$au" =~ ^[0-9]+$ ]] || { mangel "Agentenkonto $AGENT fehlt"; return; }
  [[ "$bu" =~ ^[0-9]+$ && "$bu" != 0 ]] || { mangel "Betreiberkonto $BETREIBER fehlt oder ist root"; return; }
  ((au != 0 && au != DIENST_UID && au != bu)) || { mangel "Agent hat uid $au (verboten: 0, $DIENST_UID, Betreiber $bu)"; return; }
  bg="$(id -gn "$BETREIBER")"
  for g in $(id -Gn "$AGENT"); do
    if [[ " $VERBOTEN_GRUPPEN $bg $BETREIBER " == *" $g "* ]]; then mangel "Agent ist in Gruppe $g"; fi
  done
  ok "Konten (Agent $AGENT uid $au, Betreiber $BETREIBER uid $bu)"
}
schluessel_pruefen() {
  local k n=0
  ((${#SCHLUESSEL[@]} >= 1 && ${#SCHLUESSEL[@]} <= 2)) || { mangel "1 oder 2 Signierschlüssel angeben"; return; }
  for k in "${SCHLUESSEL[@]}"; do
    [[ -f "$k" ]] && [[ "$(wc -l <"$k")" == 1 ]] && grep -qE '^sk-ssh-ed25519@openssh\.com [A-Za-z0-9+/]+={0,2}( |$)' "$k" &&
      ssh-keygen -l -f "$k" >/dev/null 2>&1 || { mangel "Schlüssel $k ist kein einzelner sk-ssh-ed25519-Schlüssel"; continue; }
    n=$((n + 1))
  done
  ok "$n Signierschlüssel (Hardware)"
}
verz_pruefen() {
  local e
  [[ "$VERZ" == /* && -d "$VERZ" && ! -L "$VERZ" ]] || { mangel "Betriebsverzeichnis $VERZ fehlt"; return; }
  for e in data zustand; do [[ -d "$VERZ/$e" && ! -L "$VERZ/$e" ]] || mangel "$VERZ/$e ist kein echtes Verzeichnis"; done
  for e in .env compose.override.yml; do [[ -f "$VERZ/$e" && ! -L "$VERZ/$e" ]] || mangel "$VERZ/$e fehlt oder ist ein Verweis"; done
  ok "Betriebsverzeichnis $VERZ"
}
werkzeuge_pruefen() {
  local w
  for w in docker python3 ssh-keygen setpriv runuser flock visudo crontab getent; do command -v "$w" >/dev/null || mangel "$w fehlt"; done
  ok "Werkzeuge"
}

# --- Plan / Ausführung ------------------------------------------------------------
# schritt <Beschreibung> <Befehl…>: im Trockenlauf nur Ausgabe; sonst Ausführung, bei Fehler Rückbau.
schritt() {
  local was="$1"
  shift
  if [[ "$MODUS" == trocken || "$MODUS" == rueckbau-trocken ]]; then printf 'PLAN: %s\n' "$was"; return 0; fi
  printf 'SCHRITT: %s\n' "$was"
  "$@" || { echo "GESCHEITERT: $was"; [[ "$MODUS" == ausfuehren ]] && { rueckbau_jetzt; exit 4; }; return 1; }
}
# Journal: Eigentümer, Gruppe, Modus jedes Pfads vor der Änderung; Inhalte geänderter Dateien als Kopie.
merke() { local p; for p in "$@"; do [[ -e "$p" ]] && stat -c '%u:%g:%a:%n' -- "$p" >>"$JOURNAL/rechte"; done; true; }
kopie() { [[ ! -e "$1" ]] || cp -a -- "$1" "$JOURNAL/inhalt/$(printf '%s' "$1" | tr '/' '%')"; }

datei_inst() { install -o root -g root -m "$1" -- "$2" "$3"; } # modus quelle ziel
tor_dateien() {
  local f
  install -d -o root -g root -m 755 "$TOR" "$TOR/lib" "$TOR/pruefung" "$TOR/werkzeug" "$TOR/schalter" \
    "$TOR/schalter/autonom" "$TOR/schalter/sicherung" "$TOR/sicherung" || return 1
  datei_inst 755 "$QUELLE/tor/tor.sh" "$TOR/tor.sh" &&
    for f in lib/pruefer-ssh.sh lib/einlesen.py lib/lockfile.py Dockerfile Dockerfile.dockerignore compose.yml pruefung/smoke.mjs pruefung/abbild.mjs; do
      datei_inst 644 "$QUELLE/tor/$f" "$TOR/$f" || return 1
    done &&
    datei_inst 755 "$QUELLE/tor/werkzeug/freigabe-signieren.sh" "$TOR/werkzeug/freigabe-signieren.sh" &&
    datei_inst 755 "$QUELLE/deploy/autonom/vps-deploy.sh" "$TOR/schalter/autonom/vps-deploy.sh" &&
    datei_inst 644 "$QUELLE/deploy/autonom/bestand-lesen.mjs" "$TOR/schalter/autonom/bestand-lesen.mjs" &&
    for f in freigabe-lib.sh haertung-pruefen.sh abschalten.sh rueckweg-sichern.sh; do
      datei_inst 755 "$QUELLE/deploy/$f" "$TOR/schalter/$f" || return 1
    done &&
    for f in haertung-pruefen.py haertung-soll.json deploy-smoke.mjs; do datei_inst 644 "$QUELLE/deploy/$f" "$TOR/schalter/$f" || return 1; done &&
    datei_inst 755 "$QUELLE/deploy/sicherung/rueckweg-loeschvorschau.sh" "$TOR/schalter/sicherung/rueckweg-loeschvorschau.sh" &&
    cp -r --no-preserve=ownership -- "$QUELLE/deploy/sicherung/." "$TOR/sicherung/" && chown -R root:root "$TOR/sicherung" &&
    chmod -R go-w "$TOR/sicherung"
}
tor_konfig() {
  local k
  {
    printf 'DOCKER=%s\nSSH_KEYGEN=%s\nSCHALTER=%s\n' "$(command -v docker)" "$(command -v ssh-keygen)" "$TOR/schalter/autonom/vps-deploy.sh"
    printf 'EINGANG=%s\nZUSTAND=%s\nVERZ=%s\n' "$EINGANG" "$ZUSTAND" "$VERZ"
    printf 'SICHERUNG_VERZ=%s\nSICHERUNG_KONFIG=%s\nFREIGABEN=%s\n' "$TOR/sicherung" "$(sicherungskonfig)" "$VERZ/FREIGEGEBENE-IMAGES.md"
    printf 'ANWENDUNG_URL=https://app.centric-dienstplanung.de\nKONTAKT_MAIL=info@centric-dienstplanung.de\n'
    printf 'PRUEFER=ssh\nSCHLUESSELART=sk-ssh-ed25519@openssh.com\n'
    printf 'AGENT_KONTO=%s\nSICHERUNG_BENUTZER=%s\nDIENST_UID=%s\nKONTEN_PASSWD=/etc/passwd\nKONTEN_GROUP=/etc/group\n' "$AGENT" "$BETREIBER" "$DIENST_UID"
  } >"$TOR/tor.conf" && chmod 644 "$TOR/tor.conf" || return 1
  : >"$TOR/erlaubte-signierer"
  for k in "${SCHLUESSEL[@]}"; do
    printf 'centric-betreiber namespaces="centric-tor-freigabe" %s\n' "$(cut -d' ' -f1,2 "$k")" >>"$TOR/erlaubte-signierer" || return 1
  done
  printf '# Sperrliste des Tors\n' >"$TOR/sperrliste" && : >"$TOR/schluessel-sperre" &&
    chmod 644 "$TOR/erlaubte-signierer" "$TOR/sperrliste" "$TOR/schluessel-sperre"
}
sicherungskonfig() { printf '%s/.config/centric-sicherung/env' "$(getent passwd "$BETREIBER" | cut -d: -f6)"; }
zustand_anlegen() {
  install -d -o root -g root -m 700 "$ZUSTAND" && printf '0\n' >"$ZUSTAND/letzte-nummer" && chmod 600 "$ZUSTAND/letzte-nummer" &&
    install -d -o "$AGENT" -g "$(id -gn "$AGENT")" -m 700 "$EINGANG"
}
verz_umstellen() {
  local e
  merke "$VERZ" "$VERZ"/* "$VERZ"/.[!.]*
  kopie "$VERZ/compose.yml"
  [[ -e "$VERZ/betrieb-protokoll.log" ]] || printf 'neu\n' >"$JOURNAL/protokoll-neu"
  chown root:"$BETREIBER" "$VERZ" && chmod 750 "$VERZ" || return 1
  for e in "$VERZ"/* "$VERZ"/.[!.]*; do
    [[ -e "$e" ]] || continue
    case "${e##*/}" in data | zustand) continue ;; esac
    [[ ! -L "$e" ]] || { echo "Verweis im Betriebsverzeichnis: $e" >&2; return 1; }
    chown root:"$BETREIBER" "$e" && chmod go-w "$e" || return 1
  done
  chmod 640 "$VERZ/.env" && touch "$VERZ/betrieb-protokoll.log" && chown root:"$BETREIBER" "$VERZ/betrieb-protokoll.log" &&
    chmod 660 "$VERZ/betrieb-protokoll.log" &&
    install -o root -g "$BETREIBER" -m 644 "$QUELLE/tor/compose.yml" "$VERZ/compose.yml"
}
# Sicherung bleibt beim Betreiber (Cron, eine Konfiguration). Pfeffer aus der jetzt root-eigenen .env in eine eigene
# 600-Datei des Betreibers (gemeinsam.sh verlangt Eigentum und 600); Rückwegkopien räumt nicht mehr der Cron auf.
# Im Heim des Betreibers handelt root nie selbst (Verweise!): lesen, sichern, schreiben, löschen nur als Betreiber.
als_betreiber() { runuser -u "$BETREIBER" -- env -i HOME=/ PATH=/usr/bin:/bin LC_ALL=C "$@"; }
sicherung_umstellen() {
  local heim k
  heim="$(getent passwd "$BETREIBER" | cut -d: -f6)" k="$(sicherungskonfig)"
  als_betreiber cat -- "$k" >"$JOURNAL/betreiber-konfig" || return 1
  crontab -u "$BETREIBER" -l >"$JOURNAL/crontab" 2>/dev/null || : >"$JOURNAL/crontab"
  grep -E '^[[:space:]]*(export[[:space:]]+)?CENTRIC_PFEFFER=' "$VERZ/.env" | tail -n 1 |
    als_betreiber sh -c 'umask 077; set -C; cat >"$1"' _ "$heim/.config/centric-sicherung/pfeffer.env" || return 1
  printf 'neu\n' >"$JOURNAL/pfeffer-neu"
  als_betreiber sed -i -E -e "s|^CENTRIC_ENV_DATEI=.*|CENTRIC_ENV_DATEI=$heim/.config/centric-sicherung/pfeffer.env|" \
    -e 's|^(RUECKWEG_(VERZ\|HOECHSTALTER_TAGE\|BEHALTEN)=)|# E-DEPLOY-1: \1|' "$k" || return 1
  sed -e "s|$heim/centric-sicherung/|$TOR/sicherung/|g" "$JOURNAL/crontab" | crontab -u "$BETREIBER" -
}
sudo_regel() {
  local t
  t="$(mktemp)" && sed "s/centric-agent/$AGENT/g" "$QUELLE/tor/sudoers.beispiel" | grep -v '^#' >"$t" &&
    visudo -cqf "$t" && install -o root -g root -m 440 "$t" "$SUDOERS"
  local rc=$?
  rm -f -- "$t"
  return "$rc"
}
selbstpruefung() { "$TOR/tor.sh" status | grep -q '^TOR status OK '; }

rueckbau_jetzt() {
  local u g m p fehler=0
  echo "RÜCKBAU nach Journal $JOURNAL"
  rm -f -- "$SUDOERS" || fehler=1
  if [[ -f "$JOURNAL/crontab" ]]; then crontab -u "$BETREIBER" "$JOURNAL/crontab" || fehler=1; fi
  for p in "$JOURNAL"/inhalt/*; do
    [[ -e "$p" ]] || continue
    cp -a -- "$p" "$(basename -- "$p" | tr '%' '/')" || fehler=1
  done
  if [[ -f "$JOURNAL/betreiber-konfig" ]]; then
    als_betreiber sh -c 'cat >"$1"' _ "$(sicherungskonfig)" <"$JOURNAL/betreiber-konfig" || fehler=1
  fi
  if [[ -f "$JOURNAL/pfeffer-neu" ]]; then
    als_betreiber rm -f -- "$(getent passwd "$BETREIBER" | cut -d: -f6)/.config/centric-sicherung/pfeffer.env" || fehler=1
  fi
  if [[ -f "$JOURNAL/protokoll-neu" ]]; then rm -f -- "$VERZ/betrieb-protokoll.log"; fi
  if [[ -f "$JOURNAL/rechte" ]]; then
    while IFS=: read -r u g m p; do chown "$u:$g" -- "$p" && chmod "$m" -- "$p" || fehler=1; done < <(tac "$JOURNAL/rechte")
  fi
  rm -rf -- "$EINGANG" "$TOR" || fehler=1
  # Zustand (Verlauf, Quellarchive, Protokoll) wird nie gelöscht, nur beiseitegelegt.
  if [[ -d "$ZUSTAND" ]]; then mv -- "$ZUSTAND" "$ZUSTAND.rueckbau-$(date -u +%Y%m%dT%H%M%SZ)" || fehler=1; fi
  ((fehler == 0)) && echo "Rückbau vollständig" || { echo "RÜCKBAU UNVOLLSTÄNDIG — von Hand nach $JOURNAL"; exit 8; }
}
journal_lesen() { # für den Rückbau: Betreiber und VERZ aus dem Journal, nicht aus Argumenten
  [[ -f "$JOURNAL/angaben" ]] || { mangel "kein Journal unter $JOURNAL"; return; }
  BETREIBER="$(sed -n 's/^betreiber=//p' "$JOURNAL/angaben")" VERZ="$(sed -n 's/^verz=//p' "$JOURNAL/angaben")"
  ok "Journal $JOURNAL (Betreiber $BETREIBER, Verzeichnis $VERZ)"
}

# ======================================================================
case "$MODUS" in
trocken | ausfuehren)
  konten_pruefen; schluessel_pruefen; verz_pruefen; werkzeuge_pruefen
  [[ ! -e "$TOR" && ! -e "$JOURNAL" ]] || mangel "$TOR oder $JOURNAL besteht schon (erst Rückbau)"
  ((MAENGEL == 0)) || { echo "ABBRUCH: $MAENGEL Prüfung(en) nicht bestanden — nichts verändert"; exit 3; }
  if [[ "$MODUS" == ausfuehren ]]; then
    install -d -o root -g root -m 700 "$JOURNAL" "$JOURNAL/inhalt" || exit 4
    printf 'betreiber=%s\nverz=%s\nagent=%s\n' "$BETREIBER" "$VERZ" "$AGENT" >"$JOURNAL/angaben"
  fi
  schritt "Tor-Dateien und Schalter nach $TOR (root:root, nicht schreibbar für andere)" tor_dateien
  schritt "tor.conf, erlaubte-signierer (${#SCHLUESSEL[@]} Schlüssel), leere Sperrliste und Schlüsselsperre" tor_konfig
  schritt "Zustand $ZUSTAND (root 0700, Nummer 0) und Eingang $EINGANG ($AGENT 0700)" zustand_anlegen
  schritt "Betriebsverzeichnis $VERZ: root:$BETREIBER 0750, Einträge ohne Schreibrecht für andere, .env 0640, betrieb-protokoll.log 0660, compose.yml des Tors; data/ und zustand/ unverändert" verz_umstellen
  schritt "Sicherung bleibt Cron von $BETREIBER: Pfeffer-Datei 0600, CENTRIC_ENV_DATEI darauf, RUECKWEG_* aus, Cron auf $TOR/sicherung" sicherung_umstellen
  schritt "sudo-Regel $SUDOERS (geprüft mit visudo; quittieren steht nicht darin)" sudo_regel
  schritt "Selbstprüfung: $TOR/tor.sh status muss OK melden, sonst Rückbau" selbstpruefung
  [[ "$MODUS" == trocken ]] && echo "TROCKENLAUF — nichts verändert." || echo "Installiert. Journal: $JOURNAL"
  ;;
rueckbau-trocken | rueckbau)
  journal_lesen
  ((MAENGEL == 0)) || { echo "ABBRUCH: kein Rückbau möglich"; exit 3; }
  if [[ "$MODUS" == rueckbau-trocken ]]; then
    printf 'PLAN: %s\n' "sudo-Regel entfernen" "crontab des Betreibers aus dem Journal" "geänderte Dateien aus dem Journal" \
      "Pfeffer-Datei entfernen (falls neu)" "Eigentümer und Rechte aus dem Journal (umgekehrte Reihenfolge)" \
      "$EINGANG und $TOR entfernen" "$ZUSTAND beiseitelegen (nie löschen)"
    echo "TROCKENLAUF — nichts verändert."
  else
    rueckbau_jetzt
  fi
  ;;
esac
