#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — eigenes restic-Repository der Widerrufbücher anlegen (W63)
#
#  Aufruf:  widerrufbuch-init.sh [KONFIG]
#           KONFIG Vorgabe: ~/.config/centric-sicherung/widerrufbuch.env (Modus 600,
#           dieselbe Datei wie widerrufbuch-sicherung.sh und widerrufbuch-probe.sh)
#
#  Betreiberentscheidung 04.12. 09:00 Nr. 3: eigenes Repository, eigenes Passwort,
#  geprüfte Wiederherstellbarkeit. Dieses Skript legt NUR das Repository an
#  (einmalig, durch den Koordinator, nachdem der Betreiber das Passwort W mit
#  geheimnis-anlegen.sh angelegt hat) — es sichert nichts, löscht nichts und
#  überschreibt nie ein vorhandenes Repository:
#    1. Konfiguration wie der Job (Modus 600, Digest, Passwortdatei 600), kein
#       Platzhalter im Repository, Passwort mindestens 32 Zeichen
#    2. Pflicht getrennt (gemeinsam.sh, eigenes_repository_pruefen): Repository,
#       Passwortdatei und Passwort verschieden von denen der Sicherung der
#       Ablage, Passwort verschieden vom Kopienschlüssel K. Ohne vergleichbare
#       Konfiguration der Ablage kein Anlegen (fail-closed).
#    3. restic cat config: besteht das Repository schon und passt das Passwort
#       → „BESTEHT“, kein init. Sonst restic init (restic selbst verweigert
#       init auf ein vorhandenes Repository); danach muss cat config gelingen.
#    4. restic check auf das (leere) Repository
#  Das Passwort geht nur als Datei an restic (RESTIC_PASSWORD_FILE), nie als
#  Argument; die Repository-Angabe nur als Prüfsumme (wie in den Statusdateien).
#  Kontrollzeilen „KONTROLLE …“ meldet der Koordinator in den Bericht.
#
#  Exit-Codes: 0 angelegt bzw. besteht · 4 restic gescheitert (auch: Passwort
#  passt nicht zum vorhandenen Repository) · 75 anderer Lauf · 78 Konfiguration
# =====================================================================
set -Eeuo pipefail
umask 077

# shellcheck source=SCRIPTDIR/gemeinsam.sh
. "$(dirname "${BASH_SOURCE[0]}")/gemeinsam.sh"
unset RESTIC_REPOSITORY_FILE

readonly CODE_RESTIC=4
readonly PASSWORT_MINDESTLAENGE=32

KONFIG="${1:-$HOME/.config/centric-sicherung/widerrufbuch.env}"
[[ $# -le 1 && "${KONFIG:0:1}" != "-" ]] || abbruch_konfig "Aufruf: widerrufbuch-init.sh [KONFIG]"
konfig_laden "$KONFIG"
konfig_pruefen

# --- 1. kein Platzhalter, Passwort lang genug -------------------------------
[[ "$RESTIC_REPOSITORY" != *"<"* && "$RESTIC_REPOSITORY" != *">"* ]] ||
  abbruch_konfig "RESTIC_REPOSITORY ist noch der Platzhalter der Vorlage — Ziel erst nach Freigabe eintragen (V4)"
LAENGE="$(tr -d '\r\n' <"$RESTIC_PASSWORD_FILE" | wc -c | tr -d ' ')"
((LAENGE >= PASSWORT_MINDESTLAENGE)) ||
  abbruch_konfig "RESTIC_PASSWORD_FILE ist zu kurz ($LAENGE Zeichen, verlangt $PASSWORT_MINDESTLAENGE) — W mit geheimnis-anlegen.sh anlegen"

# --- 2. getrennt von der Ablage (Pflicht) -----------------------------------
eigenes_repository_pruefen "$KONFIG"
[[ "$GETRENNT" == "repo+passwort" ]] ||
  abbruch_konfig "Trennung von der Sicherung der Ablage nicht prüfbar ($GETRENNT) — deren Konfiguration ~/.config/centric-sicherung/env mit RESTIC_REPOSITORY und lesbarer RESTIC_PASSWORD_FILE ist Voraussetzung"

SPERRDATEI="$STATUS_VERZEICHNIS/widerrufbuch.lock"
if ! sperre_nehmen; then exit "$CODE_GESPERRT"; fi
restic_version_pruefen

# --- 3. anlegen oder vorhanden ---------------------------------------------
INIT="BESTEHT"
RC=0
restic_lauf cat config >/dev/null 2>&1 || RC=$?
if [[ $RC -ne 0 ]]; then
  if [[ $RC -eq 11 ]]; then
    log "Das Repository ist gesperrt (restic-Code 11) — keinen init ausführen; laufenden Job oder Sperre prüfen"
    exit "$CODE_RESTIC"
  fi
  if [[ $RC -eq 12 ]]; then
    log "Das Repository besteht, das Passwort W passt nicht dazu — NIE neu anlegen; dem Betreiber melden (Gegenprobe W)"
    exit "$CODE_RESTIC"
  fi
  if [[ $RC -ne 10 ]]; then
    log "restic cat config gescheitert (restic-Code $RC) — keinen init ausführen; Repository und Zugang prüfen"
    exit "$CODE_RESTIC"
  fi
  RC=0
  restic_lauf init >/dev/null || RC=$?
  if [[ $RC -ne 0 ]]; then
    log "restic init gescheitert (restic-Code $RC) — besteht schon ein Repository mit anderem Passwort? Nichts überschrieben"
    exit "$CODE_RESTIC"
  fi
  restic_lauf cat config >/dev/null || { log "Nach init nicht lesbar — Repository prüfen"; exit "$CODE_RESTIC"; }
  INIT="ANGELEGT"
fi
log "restic-Repository der Widerrufbücher: $INIT"

# --- 4. check ---------------------------------------------------------------
restic_lauf check >/dev/null || { log "restic check gescheitert"; exit "$CODE_RESTIC"; }

printf 'KONTROLLE REPO %s\n' "$(repo_kennung)"
printf 'KONTROLLE GETRENNT %s\n' "$GETRENNT"
printf 'KONTROLLE INIT %s\n' "$INIT"
printf 'KONTROLLE CHECK OK\n'
exit 0
