# shellcheck shell=bash
# =====================================================================
#  Aktion „website <sha256>“ (E-DEPLOY-1a, AP4; Rolle k3). Wird nur von tor.sh im Ausführer-Modus eingebunden.
#  Das Archiv kommt über stdin; seine Prüfsumme ist das freigegebene Argument. Nur Inhalt: neue Fassung nach
#  WEB_DIR/releases/<sha256>, Link „aktuell“ atomar umsetzen, Gegenprobe, bei Fehler zurück. Die Site-Datei des
#  Webservers wird nie angefasst, es gibt kein sudo und keinen Reload. Die erste Einrichtung macht der Betreiber.
# =====================================================================
# shellcheck disable=SC2154,SC2015

WEB_MAX_TGZ=$((50 * 1024 * 1024))
WEB_FASSUNGEN=5
WEB_VERSUCHE=6
WEB_PAUSE=5
WEB_ZIEL_RE='^releases/[A-Za-z0-9][A-Za-z0-9._-]*$'

# Abruf direkt gegen diesen Server; -q: keine curlrc aus einem Heim.
web_abruf() { # pfad ausgabedatei → HTTP-Status
  local h="${KONF[WEB_HOST]}"
  /usr/bin/env -i PATH=/usr/bin:/bin LC_ALL=C HOME=/nonexistent "${KONF[CURL]}" -q -sS -m 10 --noproxy '*' \
    --max-filesize 20971520 --resolve "$h:443:127.0.0.1" -o "$2" -w '%{http_code}' "https://$h$1" 2>>"$LAUFLOG" </dev/null
}
# Ausgeliefert wird nachweislich genau diese Fassung: Startseite (200) und Fehlerseite (404) Byte für Byte.
web_gegenprobe() { # fassungsverzeichnis
  local i
  for ((i = 1; i <= WEB_VERSUCHE; i++)); do
    rm -f -- "$ARBEIT/probe" "$ARBEIT/probe404"
    [[ "$(web_abruf / "$ARBEIT/probe")" == 200 ]] && cmp -s -- "$ARBEIT/probe" "$1/index.html" &&
      [[ "$(web_abruf "/tor-probe-$ST" "$ARBEIT/probe404")" == 404 ]] && cmp -s -- "$ARBEIT/probe404" "$1/404.html" &&
      return 0
    ((i == WEB_VERSUCHE)) || sleep "$WEB_PAUSE"
  done
  return 1
}
web_link_setzen() { # ziel relativ zu WEB_DIR
  local w="${KONF[WEB_DIR]}" tmp
  tmp="$w/.aktuell.neu.$ST.$$"
  [[ ! -e "$tmp" && ! -L "$tmp" ]] || return 1
  ln -s -- "$1" "$tmp" && mv -T -- "$tmp" "$w/aktuell" && return 0
  rm -f -- "$tmp"
  return 1
}
# Nur eigene Fassungen (64 Hex) werden je entfernt; die laufende und die vorige bleiben immer.
# Verzeichnis wird auf Eigentümer/Nicht-Verweis geprüft; Sortierung über find (kein ls-Parsing).
web_aufraeumen() { # laufend vorige
  local r="${KONF[WEB_DIR]}/releases" n name
  vertraut "$r" d || return 1
  n=0
  while IFS= read -r name; do
    [[ "$name" =~ ^[0-9a-f]{64}$ && -d "$r/$name" && ! -L "$r/$name" ]] || continue
    [[ "releases/$name" != "$1" && "releases/$name" != "$2" ]] || continue
    n=$((n + 1))
    ((n <= WEB_FASSUNGEN - 2)) || rm -rf -- "${r:?}/$name"
  done < <(find "$r" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %f\n' | LC_ALL=C sort -rn | cut -d' ' -f2-)
}

ausfuehrer_website() { # sha256 (geprüft)
  local S="$1" w="${KONF[WEB_DIR]}" alt neu staging alt_neu=""
  ! gesperrt quelle "$S" || ablehnen gesperrt "website=$S"
  zugang_pruefen || ablehnen zugang "website=$S"
  vertraut "$w" d && vorfahren_vertraut "$w" && vertraut "$w/releases" d || ablehnen web-verzeichnis "website=$S"
  [[ -L "$w/aktuell" ]] || ablehnen web-link "website=$S"
  alt="$(readlink -- "$w/aktuell")" || ablehnen web-link "website=$S"
  [[ "$alt" =~ $WEB_ZIEL_RE && "$alt" != *..* && -d "$w/$alt" && ! -L "$w/$alt" ]] || ablehnen web-link "website=$S"
  vertraut "$w/$alt" d || ablehnen web-link "website=$S"
  platz_ok "$ZUSTAND" && platz_ok "$w" || ablehnen platz "website=$S"
  timeout 300 head -c $((WEB_MAX_TGZ + 1)) >"$ARBEIT/website.tgz" 2>>"$LAUFLOG" || ablehnen eingabe "website=$S"
  (($(stat -c %s -- "$ARBEIT/website.tgz") <= WEB_MAX_TGZ)) || ablehnen eingabe "website=$S"
  [[ "$(sha256sum -- "$ARBEIT/website.tgz" | cut -d' ' -f1)" == "$S" ]] || ablehnen pruefsumme "website=$S"
  neu="releases/$S"
  if [[ "$alt" == "$neu" ]]; then
    web_gegenprobe "$w/$neu" || antwort 5 GESCHEITERT gegenprobe "website=$S"
    antwort 0 OK unveraendert "website=$S"
  fi
  staging="$(mktemp -d "$w/releases/.neu-$S.XXXXXX")" || antwort 5 GESCHEITERT ablage "website=$S"
  if ! "$PYTHON" -I -S "$WURZEL/lib/website-tar.py" "$ARBEIT/website.tgz" "$staging" </dev/null >>"$LAUFLOG" 2>&1; then
    [[ -d "$staging" && ! -L "$staging" ]] && rm -rf -- "$staging"
    ablehnen archiv "website=$S"
  fi
  # Eine liegen gebliebene Fassung gleichen Namens ist nicht die laufende (oben geprüft); sie wird zuerst
  # atomar beiseitegelegt (kein destruktives rm -rf vor dem Wechsel) und bei einem Fehler beim Wechsel zurückgeholt.
  if [[ -e "$w/$neu" || -L "$w/$neu" ]]; then
    [[ -d "$w/$neu" && ! -L "$w/$neu" ]] || { rm -rf -- "$staging"; antwort 5 GESCHEITERT ablage "website=$S"; }
    alt_neu="$w/releases/.ersetzt-$S.$ST.$$"
    [[ ! -e "$alt_neu" && ! -L "$alt_neu" ]] && mv -T -- "$w/$neu" "$alt_neu" || { rm -rf -- "$staging"; antwort 5 GESCHEITERT ablage "website=$S"; }
  fi
  if ! mv -T -- "$staging" "$w/$neu"; then
    [[ -z "$alt_neu" ]] || mv -T -- "$alt_neu" "$w/$neu" 2>>"$LAUFLOG" || true
    [[ -d "$staging" && ! -L "$staging" ]] && rm -rf -- "$staging"
    antwort 5 GESCHEITERT ablage "website=$S"
  fi
  # Ab dem Umsetzen bis zum Ergebnis keine Unterbrechung durch Signale.
  trap '' INT TERM HUP QUIT PIPE
  if ! web_link_setzen "$neu"; then
    if mv -T -- "$w/$neu" "$staging" 2>>"$LAUFLOG"; then
      [[ -z "$alt_neu" ]] || mv -T -- "$alt_neu" "$w/$neu" 2>>"$LAUFLOG" || true
      [[ -d "$staging" && ! -L "$staging" ]] && rm -rf -- "$staging"
    fi
    antwort 5 GESCHEITERT ablage "website=$S"
  fi
  if ! web_gegenprobe "$w/$neu"; then
    web_link_setzen "$alt" || antwort 8 FEHLER website-zurueck "website=$S"
    if [[ -d "$w/$neu" && ! -L "$w/$neu" ]] && mv -T -- "$w/$neu" "$staging" 2>>"$LAUFLOG"; then
      rm -rf -- "$staging"
    fi
    [[ -z "$alt_neu" || ! -d "$alt_neu" || -L "$alt_neu" ]] || rm -rf -- "$alt_neu"
    antwort 5 GESCHEITERT gegenprobe "website=$S"
  fi
  [[ -z "$alt_neu" || ! -d "$alt_neu" || -L "$alt_neu" ]] || rm -rf -- "$alt_neu"
  web_aufraeumen "$neu" "$alt" >>"$LAUFLOG" 2>&1
  antwort 0 OK website "website=$S"
}
