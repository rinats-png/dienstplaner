#!/usr/bin/env bash
# =====================================================================
#  CENTRIC — Löschvorschau der Rückwegkopien .vor-* (S-6, Betreiberentscheidung 04.12. Nr. 11)
#
#  Aufruf:  rueckweg-loeschvorschau.sh --verzeichnis DIR [--behalten N] [--hoechstalter-tage D]
#                                      [--jetzt JJJJ-MM-TTTHH:MM:SSZ]
#           Vorgaben: --behalten 3, --hoechstalter-tage 14, --jetzt = Uhrzeit des Laufs (UTC)
#
#  NUR LESEN. Es gibt keine Ausführen-Option: gelöscht wird erst nach ausdrücklicher Freigabe, von Hand, nach
#  docs/BETRIEB-SICHERUNG.md 2.10 (verschlüsselte Sätze: kopien-verschluesseln.sh aufraeumen).
#
#  Erkannt (oberste Ebene von DIR, Symlinks werden nicht verfolgt):
#    .vor-<ST>/                     Klartextsatz (früher `cp -a data zustand .env compose.override.yml .vor-<ST>/`)
#    <teil>.vor-<ST>                Klartext-Einzelkopie (z. B. .env.vor-<ST>)
#    <teil>.vor-<ST>.tar.gpg        verschlüsselter Teil (rueckweg-sichern.sh; deploy.sh: .env.vor-deploy-<ST>)
#  ST = JJJJMMTTTHHMMSSZ (UTC), optional mit „deploy-“ davor. Je Stempel ein Rückwegsatz; vollständig ist er
#  mit data, zustand und .env (Klartext oder verschlüsselt). Alles andere `.vor-*` bleibt und wird gemeldet.
#
#  Regel (nachvollziehbar, Alter aus dem Stempel, nicht aus der Änderungszeit):
#    1. Die N jüngsten VOLLSTÄNDIGEN Sätze bleiben immer.
#    2. Jeder andere Satz fällt erst, wenn er älter als D Tage ist; jüngere bleiben.
#    Länger zurückliegende Wiederherstellung kommt aus der Sicherung außer Haus (restic, S-2), nicht aus .vor-*.
#
#  Ausgabe: je Satz eine Zeile (BLEIBT/FÄLLIG, Stempel, Art, Vollständigkeit, Alter, Umfang, Grund, Namen),
#  Summen, verbleibende Wiederherstellung; letzte Zeile JSON.
#
#  Exit-Codes: 0 gut · 2 Aufruf
# =====================================================================
set -Eeuo pipefail
umask 077

VERZ=""
BEHALTEN=3
TAGE=14
JETZT=""
aufruf() { printf 'Aufruf: %s --verzeichnis DIR [--behalten N] [--hoechstalter-tage D] [--jetzt JJJJ-MM-TTTHH:MM:SSZ] — %s\n' "$0" "$*" >&2; exit 2; }
while (($#)); do
  case "$1" in
    --verzeichnis) VERZ="${2:-}"; shift 2 ;;
    --behalten) BEHALTEN="${2:-}"; shift 2 ;;
    --hoechstalter-tage) TAGE="${2:-}"; shift 2 ;;
    --jetzt) JETZT="${2:-}"; shift 2 ;;
    *) aufruf "unbekannt: $1 (gelöscht wird hier nie)" ;;
  esac
done
[[ -n "$VERZ" && -d "$VERZ" ]] || aufruf "--verzeichnis fehlt oder ist kein Verzeichnis"
[[ "$BEHALTEN" =~ ^[1-9][0-9]?$ ]] || aufruf "--behalten 1 bis 99"
[[ "$TAGE" =~ ^[1-9][0-9]{0,2}$ ]] || aufruf "--hoechstalter-tage 1 bis 999"
if [[ -n "$JETZT" ]]; then
  [[ "$JETZT" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || aufruf "--jetzt im Format JJJJ-MM-TTTHH:MM:SSZ"
  JETZT_S="$(date -u -d "${JETZT/T/ }" +%s 2>/dev/null)" || aufruf "--jetzt ungültig"
else
  JETZT_S="$(date -u +%s)"
fi

readonly ST_RE='((deploy-)?([0-9]{8}T[0-9]{6}Z))'
declare -A KLAR=() GPG=() TEILE=() BYTES=() NAMEN=() ZEIT=() ANZEIGE=()
NICHT=()

stempel_sekunden() { # 20261203T090000Z → Sekunden
  local s="$1"
  date -u -d "${s:0:4}-${s:4:2}-${s:6:2} ${s:9:2}:${s:11:2}:${s:13:2}" +%s 2>/dev/null
}
groesse() { du -sbP -- "$1" 2>/dev/null | cut -f1; }

merken() { # schluessel anzeige art teil name
  local k="$1" sek b
  if [[ -z "${ZEIT[$k]:-}" ]]; then
    sek="$(stempel_sekunden "$2")" || { NICHT+=("$5"); return 0; }
    ZEIT[$k]="$sek"; ANZEIGE[$k]="$2"; TEILE[$k]=" "; BYTES[$k]=0; NAMEN[$k]=""
  fi
  if [[ "$3" == klartext ]]; then KLAR[$k]=1; else GPG[$k]=1; fi
  TEILE[$k]+="$4 "
  b="$(groesse "$VERZ/$5")"
  BYTES[$k]=$((BYTES[$k] + ${b:-0}))
  NAMEN[$k]+="${NAMEN[$k]:+ }$5"
}

while IFS= read -r -d '' pfad; do
  name="${pfad##*/}"
  if [[ "$name" == *$'\n'* ]]; then NICHT+=("(Name mit Zeilenumbruch)"); continue; fi
  if [[ -d "$pfad" && ! -L "$pfad" && "$name" =~ ^\.vor-${ST_RE}$ ]]; then
    teile=""
    for t in data zustand .env compose.override.yml; do [[ -e "$pfad/$t" ]] && teile+="$t "; done
    merken "${BASH_REMATCH[1]}" "${BASH_REMATCH[3]}" klartext "$teile" "$name"
  elif [[ ! -L "$pfad" && "$name" =~ ^(.+)\.vor-${ST_RE}\.tar\.gpg$ ]]; then
    merken "${BASH_REMATCH[2]}" "${BASH_REMATCH[4]}" verschluesselt "${BASH_REMATCH[1]}" "$name"
  elif [[ ! -L "$pfad" && "$name" =~ ^(.+)\.vor-${ST_RE}$ ]]; then
    merken "${BASH_REMATCH[2]}" "${BASH_REMATCH[4]}" klartext "${BASH_REMATCH[1]}" "$name"
  else
    NICHT+=("$name")
  fi
done < <(find "$VERZ" -mindepth 1 -maxdepth 1 -name '*.vor-*' -print0)

vollstaendig() { [[ "${TEILE[$1]}" == *" data "* && "${TEILE[$1]}" == *" zustand "* && "${TEILE[$1]}" == *" .env "* ]]; }

# Jüngste zuerst (Stempelzeit, bei Gleichstand nach Schlüssel).
mapfile -t REIHE < <(for k in "${!ZEIT[@]}"; do printf '%s %s\n' "${ZEIT[$k]}" "$k"; done | LC_ALL=C sort -k1,1nr -k2,2r | cut -d' ' -f2)

grenze=$((JETZT_S - TAGE * 86400))
n_voll=0 geschuetzt=0 faellig=0 faellig_b=0 gesamt_b=0 bleiben=0 bleiben_voll=0
juengster="" aeltester="" faellig_liste=""
printf 'Löschvorschau Rückwegkopien in %s — Regel: die %d jüngsten vollständigen Sätze bleiben, andere fallen ab %d Tagen\n' \
  "$VERZ" "$BEHALTEN" "$TAGE"
for k in "${REIHE[@]+"${REIHE[@]}"}"; do
  alter=$(((JETZT_S - ZEIT[$k]) / 86400))
  if [[ -n "${KLAR[$k]:-}" && -n "${GPG[$k]:-}" ]]; then art="gemischt"
  elif [[ -n "${KLAR[$k]:-}" ]]; then art="klartext"
  else art="verschluesselt"; fi
  voll="teilweise"
  if vollstaendig "$k"; then voll="vollstaendig"; n_voll=$((n_voll + 1)); fi
  gesamt_b=$((gesamt_b + BYTES[$k]))
  if [[ "$voll" == vollstaendig ]] && ((geschuetzt < BEHALTEN)); then
    geschuetzt=$((geschuetzt + 1)); urteil="BLEIBT"; grund="eine der $BEHALTEN jüngsten"
  elif ((ZEIT[$k] >= grenze)); then
    urteil="BLEIBT"; grund="jünger als $TAGE Tage"
  else
    urteil="FÄLLIG"; grund="älter als $TAGE Tage, nicht unter den $BEHALTEN jüngsten"
  fi
  if [[ "$urteil" == BLEIBT ]]; then
    bleiben=$((bleiben + 1))
    if [[ "$voll" == vollstaendig ]]; then
      bleiben_voll=$((bleiben_voll + 1))
      [[ -n "$juengster" ]] || juengster="${ANZEIGE[$k]}"
      aeltester="${ANZEIGE[$k]}"
    fi
  else
    faellig=$((faellig + 1)); faellig_b=$((faellig_b + BYTES[$k]))
    faellig_liste+="${faellig_liste:+,}\"${ANZEIGE[$k]}\""
  fi
  printf '%-7s %s  %-14s %-12s %4d Tage  %12d B  (%s)  %s\n' \
    "$urteil" "${ANZEIGE[$k]}" "$art" "$voll" "$alter" "${BYTES[$k]}" "$grund" "${NAMEN[$k]}"
done
for n in "${NICHT[@]+"${NICHT[@]}"}"; do printf 'NICHT ERKANNT  %s  (bleibt; von Hand ansehen)\n' "$n"; done

printf 'Summe: %d Sätze (%d vollständig), %d B; fällig %d Sätze, %d B; bleiben %d\n' \
  "${#REIHE[@]}" "$n_voll" "$gesamt_b" "$faellig" "$faellig_b" "$bleiben"
if ((bleiben_voll > 0)); then
  printf 'Verbleibende Wiederherstellung: %d vollständige Rückwegsätze, %s bis %s\n' "$bleiben_voll" "$aeltester" "$juengster"
else
  printf 'Verbleibende Wiederherstellung: KEIN vollständiger Rückwegsatz — nur die Sicherung außer Haus\n'
fi
printf 'Länger zurückliegende Wiederherstellung: Sicherung außer Haus (restic-loeschvorschau.sh, S-2).\n'
printf 'Nichts gelöscht. Bereinigung erst nach ausdrücklicher Freigabe (Nr. 11).\n'
printf '{"art":"rueckweg-loeschvorschau","geloescht":0,"behalten":%d,"hoechstalter_tage":%d,"saetze":%d,"vollstaendig":%d,"faellig":%d,"faellig_bytes":%d,"faellig_stempel":[%s],"bytes_gesamt":%d,"bleiben":%d,"bleiben_vollstaendig":%d,"juengster_verbleibender":"%s","aeltester_verbleibender":"%s","nicht_erkannt":%d}\n' \
  "$BEHALTEN" "$TAGE" "${#REIHE[@]}" "$n_voll" "$faellig" "$faellig_b" "$faellig_liste" "$gesamt_b" "$bleiben" "$bleiben_voll" \
  "$juengster" "$aeltester" "${#NICHT[@]}"
