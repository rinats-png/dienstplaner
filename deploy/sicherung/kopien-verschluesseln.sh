#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — lokale Sicherungs- und Rückwegkopien verschlüsseln (S-6)
#
#  Betreiberentscheidung Datensicherung 2026-12-03 (docs/acc45/ENTSCHEIDUNG-SICHERUNG-2026-12-03.md, S-6):
#  lokale Kopien auf dem VPS nur verschlüsselt, mit einem vom Inhalt getrennten Schlüssel.
#
#  Aufruf
#    kopien-verschluesseln.sh schluessel-anlegen [DATEI]
#    kopien-verschluesseln.sh verschluesseln  [--schluessel DATEI] QUELLE ZIEL.tar.gpg
#    kopien-verschluesseln.sh entschluesseln  [--schluessel DATEI] KOPIE.tar.gpg NEUES_VERZEICHNIS
#    kopien-verschluesseln.sh pruefen         [--schluessel DATEI] KOPIE.tar.gpg
#    kopien-verschluesseln.sh vergleichen     [--schluessel DATEI] KOPIE.tar.gpg VERZEICHNIS
#                                         (im Strom: gpg -d | tar --compare -C VERZEICHNIS, kein Klartext auf
#                                         der Platte; Inhalt, Modus, Eigentümer und Eintragsliste gleich, die
#                                         Änderungszeit zählt nicht; Exit 1 bei Abweichung)
#    kopien-verschluesseln.sh schluessel-pruefen [--schluessel DATEI] --ziel ZIELVERZEICHNIS
#                                         (nur prüfen: Modus, Eigentümer, Länge, nicht im Ziel, gpg da — für
#                                         Vorprüfungen wie deploy.sh Schritt 3; ändert nichts)
#    kopien-verschluesseln.sh aufraeumen --verzeichnis V --muster 'data.vor-*.tar.gpg' \
#                                         --behalten N --hoechstalter-tage D
#                                         [--juengste-hoechstens-tage X] [--ausfuehren]
#
#  Schlüssel: Vorgabe ~/.config/centric-sicherung/kopien.schluessel, Modus 600 (oder 400), dem
#  ausführenden Benutzer gehörig, nie innerhalb von Quelle oder Zielverzeichnis. Er geht nur als
#  Datei an gpg (--passphrase-file), nie als Argument. Ohne ihn ist keine Kopie lesbar — eine zweite
#  Ablage AUSSERHALB des VPS ist Pflicht (Betreiber, Passwortverwaltung; docs/BETRIEB-SICHERUNG.md
#  „Schlüssel der lokalen Kopien“), sonst ist er bei Verlust des Servers mit weg. Nie in dieselbe Sicherung.
#
#  Verfahren: tar → gpg --symmetric (AES256, S2K-Modus 3 mit hoher Iterationszahl, Integritätsschutz; gpg
#  weist eine veränderte Datei ab). Kein Zwischenspeichern der Passphrase im Agenten (--no-symkey-cache);
#  eigenes, kurzlebiges GNUPGHOME (0700) — der Schlüsselbund des Benutzers bleibt unberührt.
#  Zwischendateien nur in eigenen 0700-Verzeichnissen, die am Ende (auch bei Fehlern) entfernt werden.
#  Verschlüsselt wird in eine Zwischendatei (.unfertig-…/) neben dem Ziel; erst nach
#  der Gegenprobe (entschlüsseln, Liste vergleichen) bekommt sie ihren Namen. Nie über ein
#  vorhandenes Ziel. Die Quelle bleibt: Klartext-Altkopien entfernt der Betreiber erst nach der
#  Freigabe (S-6, S-10).
#
#  aufraeumen: Vorschau ist die Vorgabe. Nur mit --ausfuehren wird gelöscht; die jüngsten N Kopien
#  des Musters bleiben immer, von den übrigen fällt, was älter als D Tage ist (Änderungszeit).
#  Mit --juengste-hoechstens-tage X (W13 K-2, hartes Höchstalter): Es bleibt nur, was unter den N
#  jüngsten UND höchstens D Tage alt ist; einzige Ausnahme ist die jüngste Kopie, solange sie
#  höchstens X Tage alt ist (X ≥ D, damit nach einer Pause nicht jeder Rückweg fehlt). Älter als X
#  bleibt nichts. Ohne die Angabe gilt das bisherige Verhalten.
#  Das Muster muss auf .tar.gpg enden — Klartext räumt dieses Skript nie.
#
#  Exit-Codes: 0 gut · 1 Fehler · 2 Aufruf · 78 Konfiguration (Schlüssel, Modus, Ort)
# =====================================================================
set -Eeuo pipefail
umask 077

readonly CODE_AUFRUF=2
readonly CODE_KONFIG=78
SCHLUESSEL_VORGABE="$HOME/.config/centric-sicherung/kopien.schluessel"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; }
abbruch() { local code="$1"; shift; log "FEHLER: $*"; exit "$code"; }

AUFRAEUMEN=()
aufraeumen_merken() { AUFRAEUMEN+=("$1"); }
# shellcheck disable=SC2317,SC2329
zum_schluss() {
  local p
  for p in "${AUFRAEUMEN[@]+"${AUFRAEUMEN[@]}"}"; do
    # Ein Agent des kurzlebigen GNUPGHOME (falls gpg doch einen startete) endet mit ihm.
    [[ -d "$p" && "$(basename "$p")" == centric-gpg-* ]] && GNUPGHOME="$p" gpgconf --kill all >/dev/null 2>&1
    rm -rf -- "$p" 2>/dev/null || true
  done
}
trap zum_schluss EXIT

absolut() { (cd "$(dirname "$1")" 2>/dev/null && printf '%s/%s\n' "$(pwd -P)" "$(basename "$1")"); }

schluessel_pruefen() {
  local datei="$1" modus
  [[ -f "$datei" ]] || abbruch "$CODE_KONFIG" "Schlüssel fehlt: $datei (anlegen: $0 schluessel-anlegen)"
  [[ -O "$datei" ]] || abbruch "$CODE_KONFIG" "Schlüssel gehört nicht dem ausführenden Benutzer: $datei"
  modus="$(stat -c '%a' "$datei")"
  case "$modus" in 600 | 400) ;; *) abbruch "$CODE_KONFIG" "Schlüssel hat Modus $modus, verlangt ist 600: $datei" ;; esac
  [[ "$(wc -c <"$datei")" -ge 32 ]] || abbruch "$CODE_KONFIG" "Schlüssel zu kurz: $datei"
}

# Liegt PFAD innerhalb von VERZ (oder ist es)?
innerhalb() {
  local pfad verz
  pfad="$(absolut "$1")"; verz="$(absolut "$2")"
  [[ "$pfad" == "$verz" || "$pfad" == "$verz/"* ]]
}

# Setzt GPG_HEIM (global, NICHT in einer Subshell aufrufen — sonst ginge aufraeumen_merken verloren; W14 L-1).
GPG_HEIM=""
gpg_heim() {
  GPG_HEIM="$(mktemp -d "${TMPDIR:-/tmp}/centric-gpg-XXXXXX")"
  aufraeumen_merken "$GPG_HEIM"
  chmod 700 "$GPG_HEIM"
}

gpg_lauf() {
  local heim="$1" schluessel="$2"; shift 2
  GNUPGHOME="$heim" gpg --batch --quiet --no-tty --no-options --pinentry-mode loopback \
    --no-symkey-cache --passphrase-file "$schluessel" "$@"
}

# --- Unterbefehle ----------------------------------------------------------

schluessel_anlegen() {
  local datei="${1:-$SCHLUESSEL_VORGABE}"
  [[ -e "$datei" ]] && abbruch 1 "Schlüssel existiert schon, wird nie überschrieben: $datei"
  mkdir -p "$(dirname "$datei")"
  chmod 700 "$(dirname "$datei")"
  ( set -o noclobber; head -c 48 /dev/urandom | base64 | tr -d '\n' >"$datei" )
  chmod 600 "$datei"
  log "Schlüssel angelegt: $datei (Modus 600). Getrennt vom Inhalt sichern (Passwortverwaltung), nie in dieselbe Sicherung."
}

optionen_schluessel() {
  SCHLUESSEL="$SCHLUESSEL_VORGABE"
  ARGS=()
  while (($#)); do
    case "$1" in
      --schluessel) [[ $# -ge 2 ]] || abbruch "$CODE_AUFRUF" "--schluessel ohne Datei"; SCHLUESSEL="$2"; shift 2 ;;
      *) ARGS+=("$1"); shift ;;
    esac
  done
}

verschluesseln() {
  optionen_schluessel "$@"
  [[ ${#ARGS[@]} -eq 2 ]] || abbruch "$CODE_AUFRUF" "verschluesseln [--schluessel DATEI] QUELLE ZIEL.tar.gpg"
  local quelle="${ARGS[0]}" ziel="${ARGS[1]}" zielverz heim zwischen liste_vorher liste_nachher
  [[ -e "$quelle" ]] || abbruch 1 "Quelle fehlt: $quelle"
  [[ "$ziel" == *.tar.gpg ]] || abbruch "$CODE_AUFRUF" "Ziel muss auf .tar.gpg enden: $ziel"
  [[ -e "$ziel" ]] && abbruch 1 "Ziel existiert schon, wird nie überschrieben: $ziel"
  zielverz="$(dirname "$ziel")"
  [[ -d "$zielverz" ]] || abbruch 1 "Zielverzeichnis fehlt: $zielverz"
  schluessel_pruefen "$SCHLUESSEL"
  if [[ -d "$quelle" ]] && innerhalb "$SCHLUESSEL" "$quelle"; then
    abbruch "$CODE_KONFIG" "Der Schlüssel liegt in der Quelle — getrennt halten: $SCHLUESSEL"
  fi
  if innerhalb "$SCHLUESSEL" "$zielverz"; then
    abbruch "$CODE_KONFIG" "Der Schlüssel liegt im Zielverzeichnis — getrennt halten: $SCHLUESSEL"
  fi

  gpg_heim; heim="$GPG_HEIM"
  # Zwischendatei nur in einem eigenen 0700-Verzeichnis neben dem Ziel (gleiches Dateisystem, mv atomar), danach entfernt.
  local zwverz
  zwverz="$(mktemp -d "$zielverz/.unfertig-XXXXXX")"
  aufraeumen_merken "$zwverz"
  chmod 700 "$zwverz"
  zwischen="$zwverz/kopie.tar.gpg"
  tar -C "$(dirname "$quelle")" -cf - -- "$(basename "$quelle")" |
    gpg_lauf "$heim" "$SCHLUESSEL" --symmetric --cipher-algo AES256 --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712 \
      --compress-algo none --force-mdc --yes --output "$zwischen"
  chmod 600 "$zwischen"
  # Gegenprobe: entschlüsseln und Liste vergleichen, bevor die Kopie gilt.
  liste_vorher="$(tar -C "$(dirname "$quelle")" -cf - -- "$(basename "$quelle")" | tar -tf - | LC_ALL=C sort)"
  liste_nachher="$(gpg_lauf "$heim" "$SCHLUESSEL" --decrypt "$zwischen" | tar -tf - | LC_ALL=C sort)" ||
    abbruch 1 "Gegenprobe gescheitert — keine Kopie angelegt"
  [[ "$liste_vorher" == "$liste_nachher" ]] || abbruch 1 "Gegenprobe: Inhalt weicht ab — keine Kopie angelegt"
  [[ -e "$ziel" ]] && abbruch 1 "Ziel ist inzwischen entstanden, nichts überschrieben: $ziel"
  mv -nT -- "$zwischen" "$ziel"
  [[ -e "$zwischen" ]] && abbruch 1 "Ziel ist inzwischen entstanden, nichts überschrieben: $ziel"
  [[ -f "$ziel" && ! -L "$ziel" ]] || abbruch 1 "Ziel ist keine gewöhnliche Datei: $ziel"
  log "verschlüsselt: $ziel ($(printf '%s\n' "$liste_nachher" | wc -l) Einträge, Gegenprobe bestanden)"
}

entschluesseln() {
  optionen_schluessel "$@"
  [[ ${#ARGS[@]} -eq 2 ]] || abbruch "$CODE_AUFRUF" "entschluesseln [--schluessel DATEI] KOPIE.tar.gpg NEUES_VERZEICHNIS"
  local kopie="${ARGS[0]}" ziel="${ARGS[1]}" heim zwischen
  [[ -f "$kopie" ]] || abbruch 1 "Kopie fehlt: $kopie"
  [[ -e "$ziel" ]] && abbruch 1 "Ziel existiert schon — entschlüsselt wird nur in ein neues Verzeichnis: $ziel"
  schluessel_pruefen "$SCHLUESSEL"
  gpg_heim; heim="$GPG_HEIM"
  # Erst vollständig entschlüsseln und prüfen (gpg weist Manipulation ab), dann entpacken — nie Teilinhalte.
  local zwverz
  # Der entschlüsselte Klartext liegt neben dem Ziel (Sicherungsvolumen, W14 I-2), nicht in TMPDIR; 0700, danach entfernt.
  zwverz="$(mktemp -d "$(dirname "$ziel")/.unfertig-XXXXXX")"
  aufraeumen_merken "$zwverz"
  chmod 700 "$zwverz"
  zwischen="$zwverz/kopie.tar"
  gpg_lauf "$heim" "$SCHLUESSEL" --decrypt --output "$zwischen" --yes "$kopie" ||
    abbruch 1 "Entschlüsseln gescheitert (falscher Schlüssel oder veränderte Datei) — nichts entpackt"
  tar -tf "$zwischen" >/dev/null || abbruch 1 "Inhalt ist kein lesbares Archiv — nichts entpackt"
  mkdir -m 700 -- "$ziel"
  tar -C "$ziel" --no-same-owner -xf "$zwischen"
  log "entschlüsselt nach $ziel"
}

schluessel_pruefen_befehl() {
  optionen_schluessel "$@"
  [[ ${#ARGS[@]} -eq 2 && "${ARGS[0]}" == --ziel ]] || abbruch "$CODE_AUFRUF" "schluessel-pruefen [--schluessel DATEI] --ziel ZIELVERZEICHNIS"
  local zielverz="${ARGS[1]}"
  [[ -d "$zielverz" ]] || abbruch 1 "Zielverzeichnis fehlt: $zielverz"
  schluessel_pruefen "$SCHLUESSEL"
  if innerhalb "$SCHLUESSEL" "$zielverz"; then
    abbruch "$CODE_KONFIG" "Der Schlüssel liegt im Zielverzeichnis — getrennt halten: $SCHLUESSEL"
  fi
  command -v gpg >/dev/null || abbruch "$CODE_KONFIG" "gpg nicht gefunden"
  log "Schlüssel brauchbar: $SCHLUESSEL (Ziel $zielverz)"
}

pruefen() {
  optionen_schluessel "$@"
  [[ ${#ARGS[@]} -eq 1 ]] || abbruch "$CODE_AUFRUF" "pruefen [--schluessel DATEI] KOPIE.tar.gpg"
  local kopie="${ARGS[0]}" heim n
  [[ -f "$kopie" ]] || abbruch 1 "Kopie fehlt: $kopie"
  schluessel_pruefen "$SCHLUESSEL"
  gpg_heim; heim="$GPG_HEIM"
  n="$(gpg_lauf "$heim" "$SCHLUESSEL" --decrypt "$kopie" | tar -tf - | wc -l)" ||
    abbruch 1 "Prüfung gescheitert: $kopie"
  [[ "$n" -gt 0 ]] || abbruch 1 "Prüfung: leeres Archiv: $kopie"
  log "geprüft: $kopie ($n Einträge lesbar)"
}

vergleichen() {
  optionen_schluessel "$@"
  [[ ${#ARGS[@]} -eq 2 ]] || abbruch "$CODE_AUFRUF" "vergleichen [--schluessel DATEI] KOPIE.tar.gpg VERZEICHNIS"
  local kopie="${ARGS[0]}" verz="${ARGS[1]}" heim liste_kopie liste_ort aus rc=0 rest
  [[ -f "$kopie" ]] || abbruch 1 "Kopie fehlt: $kopie"
  [[ -d "$verz" ]] || abbruch "$CODE_AUFRUF" "Verzeichnis fehlt: $verz"
  schluessel_pruefen "$SCHLUESSEL"
  gpg_heim; heim="$GPG_HEIM"
  # 1. Eintragsliste der Kopie (gpg weist eine veränderte Datei ab — pipefail macht daraus einen Fehler).
  liste_kopie="$(gpg_lauf "$heim" "$SCHLUESSEL" --decrypt "$kopie" | tar -tf - | LC_ALL=C sort)" ||
    abbruch 1 "Entschlüsseln gescheitert (falscher Schlüssel oder veränderte Datei): $kopie"
  [[ -n "$liste_kopie" ]] || abbruch 1 "leeres Archiv: $kopie"
  # 2. Dieselbe Liste aus dem Verzeichnis (tar --compare übersieht zusätzliche Dateien auf der Platte).
  local -a oben=()
  mapfile -t oben < <(printf '%s\n' "$liste_kopie" | cut -d/ -f1 | LC_ALL=C sort -u)
  for t in "${oben[@]}"; do [[ -e "$verz/$t" || -L "$verz/$t" ]] || { log "vergleichen: $t fehlt in $verz"; return 1; }; done
  liste_ort="$(tar -C "$verz" -cf - -- "${oben[@]}" | tar -tf - | LC_ALL=C sort)"
  if [[ "$liste_kopie" != "$liste_ort" ]]; then log "vergleichen: Eintragsliste weicht ab ($kopie)"; return 1; fi
  # 3. Inhalt, Modus, Eigentümer im Strom.
  aus="$(gpg_lauf "$heim" "$SCHLUESSEL" --decrypt "$kopie" | tar --compare --numeric-owner -C "$verz" -f - 2>&1)" || rc=$?
  rest="$(printf '%s\n' "$aus" | grep -v -e ': Mod time differs$' -e '^$' || true)"
  if ((rc > 1)) || { ((rc == 1)) && [[ -z "$aus" ]]; }; then abbruch 1 "Vergleich gescheitert (Code $rc): $kopie"; fi
  if [[ -n "$rest" ]]; then
    log "vergleichen: $(printf '%s\n' "$rest" | wc -l) Abweichung(en) ($(printf '%s\n' "$rest" | sed -n 's/.*: \([A-Za-z ]*differ[s]*\)$/\1/p' | LC_ALL=C sort -u | paste -sd, -))"
    return 1
  fi
  log "verglichen: $kopie gleich in Inhalt, Modus und Eigentümer ($(printf '%s\n' "$liste_kopie" | wc -l) Einträge)"
}

aufraeumen() {
  local verz="" muster="" behalten="" tage="" juengste="" ausfuehren=0
  while (($#)); do
    case "$1" in
      --verzeichnis) verz="${2:-}"; shift 2 ;;
      --muster) muster="${2:-}"; shift 2 ;;
      --behalten) behalten="${2:-}"; shift 2 ;;
      --hoechstalter-tage) tage="${2:-}"; shift 2 ;;
      --juengste-hoechstens-tage) juengste="${2:-}"; [[ -n "$juengste" ]] || juengste="leer"; shift 2 ;;
      --ausfuehren) ausfuehren=1; shift ;;
      *) abbruch "$CODE_AUFRUF" "unbekannte Angabe: $1" ;;
    esac
  done
  [[ -d "$verz" ]] || abbruch "$CODE_AUFRUF" "--verzeichnis fehlt oder ist kein Verzeichnis"
  [[ "$muster" == *.tar.gpg && "$muster" != */* ]] || abbruch "$CODE_KONFIG" "--muster muss auf .tar.gpg enden (Klartext räumt dieses Skript nie): $muster"
  if ! [[ "$behalten" =~ ^[1-9][0-9]*$ ]]; then abbruch "$CODE_KONFIG" "--behalten mindestens 1"; fi
  if ! [[ "$tage" =~ ^[1-9][0-9]{0,2}$ ]]; then abbruch "$CODE_KONFIG" "--hoechstalter-tage 1 bis 999"; fi
  if [[ -n "$juengste" ]] && ! [[ "$juengste" =~ ^[1-9][0-9]{0,2}$ && "$juengste" -ge "$tage" ]]; then
    abbruch "$CODE_KONFIG" "--juengste-hoechstens-tage muss eine Zahl von $tage bis 999 sein"
  fi
  local grenze grenze_juengste=0 jetzt zeile name zeit i=0 weg=()
  jetzt="$(date +%s)"; grenze=$((jetzt - tage * 86400))
  [[ -n "$juengste" ]] && grenze_juengste=$((jetzt - juengste * 86400))
  # Neueste zuerst (Änderungszeit).
  # NUL-getrennt (W14 L-3); Namen mit Zeilenumbruch: Abbruch, nichts entfernt.
  local -a eintraege=()
  while IFS= read -r -d '' zeile; do
    [[ "$zeile" == *$'\n'* ]] && abbruch 1 "Name mit Zeilenumbruch in $verz — nichts entfernt"
    eintraege+=("$zeile")
  done < <(find "$verz" -mindepth 1 -maxdepth 1 -type f -name "$muster" -printf '%T@ %f\0' | LC_ALL=C sort -z -rn)
  for zeile in "${eintraege[@]+"${eintraege[@]}"}"; do
    zeit="${zeile%% *}"; name="${zeile#* }"
    i=$((i + 1))
    if [[ -n "$juengste" ]]; then
      # Hart: bleibt nur unter den N jüngsten und höchstens D Tage alt — oder als jüngste höchstens X Tage alt.
      if ((i == 1 && ${zeit%.*} >= grenze_juengste)); then continue; fi
      if ((i <= behalten && ${zeit%.*} >= grenze)); then continue; fi
      weg+=("$name"); continue
    fi
    if ((i <= behalten)); then continue; fi
    if ((${zeit%.*} < grenze)); then weg+=("$name"); fi
  done
  if ((${#weg[@]} == 0)); then log "aufraeumen: nichts fällig ($verz, $muster, behalten $behalten, höchstens $tage Tage)"; return 0; fi
  for name in "${weg[@]}"; do
    if ((ausfuehren)); then rm -f -- "${verz:?}/$name"; log "entfernt: $name"
    else log "Vorschau, würde entfernen: $name"; fi
  done
  ((ausfuehren)) || log "Vorschau: ${#weg[@]} Kopie(n) fällig — erst nach Freigabe mit --ausfuehren"
}

befehl="${1:-}"; shift || true
case "$befehl" in
  schluessel-anlegen) schluessel_anlegen "$@" ;;
  verschluesseln) verschluesseln "$@" ;;
  entschluesseln) entschluesseln "$@" ;;
  pruefen) pruefen "$@" ;;
  vergleichen) vergleichen "$@" ;;
  schluessel-pruefen) schluessel_pruefen_befehl "$@" ;;
  aufraeumen) aufraeumen "$@" ;;
  *) abbruch "$CODE_AUFRUF" "Aufruf: $0 schluessel-anlegen|verschluesseln|entschluesseln|pruefen|aufraeumen …" ;;
esac
