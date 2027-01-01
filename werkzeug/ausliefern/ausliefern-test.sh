#!/usr/bin/env bash
# Attrappentest für die Auslieferungsvorlage (ausliefern.sh.vorlage) über den Generator (erzeugen.sh).
# Lokal: kein Netz, kein echter Docker, kein ssh, kein Server. Alle Bilder, IDs und Revisionen sind Attrappen.
# Echt laufen: Generator, Vorlage, ruecksprung.sh und abschalten.sh aus deploy/. Attrappen: docker (prüft Argumente), curl, die Sicherungsskripte.
# Aufruf: bash werkzeug/ausliefern/ausliefern-test.sh [Teilname[|Teilname…]]   (mit Teilname nur passende Fälle)
set -uo pipefail
HIER="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HIER/../.." && pwd)"
FILTER="${1:-}"

DN="sha256:$(printf 'a%.0s' {1..64})"; RN="$(printf 'e%.0s' {1..40})"; KN="${RN:0:8}"
DV="sha256:$(printf '1%.0s' {1..64})"; RV="$(printf 'd%.0s' {1..40})"; KV="${RV:0:8}"
export AUSL_TEST_DN="$DN" AUSL_TEST_DV="$DV" AUSL_TEST_RN="$RN" AUSL_TEST_RV="$RV" AUSL_TEST_KN="$KN" AUSL_TEST_KV="$KV"
export CENTRIC_NACHBEOBACHTUNG=0
JETZT_OK=$(date -u -d "2026-12-09 12:00" +%s)
BESTANDEN=0; GESCHEITERT=0; GEPRUEFT=0

# Eingebaute Sperrtabelle (eine Quelle): erste Zeile von deploy/ruecksprung.sh; die Werte stehen nicht in diesem Test.
GESPERRT_ID=""; GESPERRT_COMMIT=""
while IFS= read -r z; do
  if [[ "$z" =~ ^[[:space:]]*\$\'(sha256:[0-9a-f]{64})\\t([0-9a-f]{40})\\t ]]; then GESPERRT_ID="${BASH_REMATCH[1]}"; GESPERRT_COMMIT="${BASH_REMATCH[2]}"; break; fi
done <"$REPO/deploy/ruecksprung.sh"
[[ -n "$GESPERRT_ID" ]] || { echo "Sperrtabelle nicht lesbar"; exit 2; }

aufbauen() { # $1 gate: echt (Standard) | attrappe ; $2 optional vor-id-ueberschreibung (gesperrt)
  local gate="${1:-echt}" vor_id="${2:-$DV}" vor_rev="${3:-$RV}"
  T=$(mktemp -d /tmp/ausl-t.XXXXXX)
  mkdir -p "$T"/{bin,app/data/raum1,app/zustand,sich,status,build-neu/deploy/sicherung/hilfen,build-vor/deploy,rel,mock,gen}
  echo "inhalt-a" >"$T/app/data/raum1/a"; echo "inhalt-b" >"$T/app/data/b"; echo "epoche" >"$T/app/zustand/epoche"
  printf 'CENTRIC_PFEFFER=geheim\nIMAGE_DIGEST=sha256:0\n' >"$T/app/.env"
  echo "compose" >"$T/app/compose.yml"
  printf 'services:\n  centric-dp-web:\n    image: centric-dp:%s\n    pull_policy: never\n' "${vor_rev:0:8}" >"$T/app/compose.override.yml"
  chmod 600 "$T/app/.env" "$T/app/compose.override.yml"
  printf 'CENTRIC_PROD_IMAGE=centric-dp@%s\nCENTRIC_DATEN_PFAD=x\n' "$vor_id" >"$T/sich-env"; chmod 600 "$T/sich-env"
  echo '{"art":"wiederherstellungsprobe","zeit":"2026-12-07T12:39:28Z","ergebnis":"ok"}' >"$T/status/probe-status.json"
  touch -d "2026-12-07 12:39" "$T/status/probe-status.json"
  for b in build-neu build-vor; do
    cat >"$T/$b/deploy/haertung-pruefen.sh" <<'EOF'
#!/bin/bash
[[ -n "${FEHL_HAERTUNG:-}" && "$1" == "$FEHL_HAERTUNG" && "${2:-}" != --trocken && "$0" == *build-neu* ]] && exit 1
# Trockenlauf mit unbekanntem Namen in der .env (nur Namen im Bericht, nie Werte): FEHL_HAERTUNG_TROCKEN=neu | vor | neu,vor
b=$(basename "$(dirname "$(dirname "$0")")"); b=${b#build-}
if [[ "${2:-}" == --trocken && ",${FEHL_HAERTUNG_TROCKEN:-}," == *",$b,"* ]]; then echo "  ABWEICHUNG  Umgebung — unerwartete Namen: CENTRIC_UNBEKANNT_$b" >&2; exit 1; fi
echo HAERTUNG OK
EOF
    chmod +x "$T/$b/deploy/haertung-pruefen.sh"
  done
  echo "//" >"$T/build-neu/deploy/deploy-smoke.mjs"; echo "//" >"$T/build-neu/deploy/sicherung/hilfen/bestaende-zaehlen.mjs"
  # Rücksprungschutz des Builds: echt (Kopie aus deploy/) oder Attrappe, die ihre Aufrufe aufzeichnet und den Ausgang je Art aus mock/gate-rc-<art> liest
  if [[ "$gate" == echt ]]; then
    cp "$REPO/deploy/ruecksprung.sh" "$REPO/deploy/freigabe-lib.sh" "$REPO/deploy/digest-pruefen.sh" "$REPO/deploy/FREIGEGEBENE-IMAGES.md" "$T/build-neu/deploy/"
  else
    cat >"$T/build-neu/deploy/ruecksprung.sh" <<'EOF'
#!/bin/bash
M="$AUSL_TEST_WURZEL/mock"
echo "ruecksprung $* | VERZ=${CENTRIC_VERZ:-} FREIGABEN=${CENTRIC_FREIGABEN:-} REPO=${CENTRIC_BILD_REPO:-}" >>"$M/gate-aufrufe"
art="${1#--pruefen=}"; rc=0; [[ -f "$M/gate-rc-$art" ]] && rc=$(cat "$M/gate-rc-$art")
echo "attrappe $art rc=$rc"; exit "$rc"
EOF
    echo "# Freigabeliste (Attrappe)" >"$T/build-neu/deploy/FREIGEGEBENE-IMAGES.md"
  fi
  cp "$REPO/deploy/abschalten.sh" "$REPO/deploy/freigabe-lib.sh" "$T/build-neu/deploy/"
  chmod +x "$T/build-neu/deploy/"*.sh
  echo "$vor_id" >"$T/mock/laufend"; echo true >"$T/mock/running"; : >"$T/mock/aufrufe"; : >"$T/mock/up-images"
  printf 'PATH=/usr/local/bin:/usr/bin\nNODE_ENV=production\n' >"$T/mock/container-env"
  echo "$vor_id" >"$T/mock/vor-id"; echo "$vor_rev" >"$T/mock/vor-rev"
  cat >"$T/bin/docker" <<'EOF'
#!/bin/bash
M="$AUSL_TEST_WURZEL/mock"; echo "docker $*" >>"$M/aufrufe"
DN=$AUSL_TEST_DN; DV=$(cat "$M/vor-id"); KV=$(cut -c1-8 "$M/vor-rev"); KN=$AUSL_TEST_KN
id_von() { case "$1" in
    centric-dp:$KN) echo $DN ;;
    centric-dp@$DN|$DN) echo $DN ;;
    centric-dp:$KV) [[ -e "$M/tag-weg-vor" ]] && return 1; echo $DV ;;
    centric-dp@$DV|$DV) echo $DV ;;
    *) return 1 ;; esac; }
lauf=$(cat "$M/laufend"); run=$(cat "$M/running")
health() { [[ "$run" == true ]] || { echo starting; return; }
  if [[ "$lauf" == "$DN" ]]; then echo "${FEHL_NEU_HEALTH:-healthy}"; else echo "${FEHL_VOR_HEALTH:-healthy}"; fi; }
case "$1" in
  info) exit 0 ;;
  ps) if [[ $run == true ]]; then echo "Up 5 minutes (healthy)"; else echo "Exited (0) 1 second ago"; fi ;;
  stop) [[ -n "${FEHL_STOP_NACH_NEU:-}" && -s "$M/up-images" ]] && grep -qx "$DN" "$M/up-images" && exit 1; echo false >"$M/running" ;;
  image) ref="${@: -1}"; i=$(id_von "$ref") || { echo "No such image" >&2; exit 1; }
         if [[ "$*" == *revision* ]]; then
           if [[ $i == "$DN" ]]; then echo "$AUSL_TEST_RN"; elif [[ $i == "$DV" ]]; then cat "$M/vor-rev"; else echo x; fi
         else echo "$i"; fi ;;
  inspect) f="$3"
           if [[ "$f" == *Config.Env* ]]; then cat "$M/container-env"; exit 0; fi
           h=$(health); f=${f//'{{.Image}}'/$lauf}; f=${f//'{{.RestartCount}}'/0}; f=${f//'{{.State.Health.Status}}'/$h}
           f=${f//'{{.State.Running}}'/$run}; s=exited; [[ $run == true ]] && s=running; f=${f//'{{.State.Status}}'/$s}; echo "$f" ;;
  compose) shift; while [[ "$1" == --project-directory || "$1" == -f ]]; do shift 2; done
     case "$1" in
       stop) if [[ -n "${FEHL_STOP:-}" ]]; then exit 1; fi
             if [[ -n "${FEHL_STOP_NACH_NEU:-}" ]] && grep -qx "$DN" "$M/up-images"; then exit 1; fi
             if [[ -n "${FEHL_HAENGEN_STOP:-}" && ! -e "$M/haengt-stop" ]]; then touch "$M/haengt-stop"; touch "$M/haengt"; sleep 30; fi
             echo false >"$M/running" ;;
       config) echo '{}'; exit 0 ;;
       up) z=$(grep '^    image: ' "$AUSL_TEST_WURZEL/app/compose.override.yml" | awk '{print $2}'); i=$(id_von "$z") || exit 1
           if [[ $i == "$DN" && -n "${FEHL_SIGNAL:-}" && ! -e "$M/signal-gesendet" ]]; then touch "$M/signal-gesendet"; kill -"$FEHL_SIGNAL" "$(cat "$AUSL_TEST_WURZEL/rel/.pid")"; sleep 0.3; fi
           if [[ $i == "$DV" && -n "${FEHL_VOR_START:-}" ]]; then exit 1; fi
           if [[ $i == "$DN" && -n "${NEU_SCHREIBT:-}" ]]; then A="$AUSL_TEST_WURZEL/app"; echo "neu-datei" >"$A/data/neu-datei"; echo "inhalt-neu" >"$A/data/raum1/a"; echo "epoche-neu" >"$A/zustand/epoche"; echo "{}" >"$A/zustand/widerrufstand-sperre.json"; fi
           if [[ $i == "$DN" && -n "${FEHL_HAENGEN:-}" ]]; then date -u +%s >"$M/up-zeit"; echo "$i" >>"$M/up-images"; echo "$i" >"$M/laufend"; echo true >"$M/running"; touch "$M/haengt"; sleep 30; fi
           echo "$i" >>"$M/up-images"; echo "$i" >"$M/laufend"; echo true >"$M/running"
           # Ereigniszeit der Logzeilen des neuen Abbilds: `docker logs --since` zeigt sie nur, wenn --since nicht später liegt (SINCE_PRUEFEN=1: danach 1,1 s Pause,
           # damit jede spätere Messung "ab jetzt" sicher nach dieser Zeit liegt; sonst fiele sie in dieselbe Sekunde)
           if [[ $i == "$DN" ]]; then date -u +%s >"$M/up-zeit"; [[ -n "${SINCE_PRUEFEN:-}" ]] && /bin/sleep 1.1; fi
           if [[ $i == "$DN" && -n "${FEHL_NEU_START:-}" ]]; then exit 1; fi ;;
     esac ;;
  exec) cat >/dev/null
        if [[ "$*" == *"gesund?detail=1"* ]]; then # BL-K1-15: Abfrage der Zugangssperre (die Auswertung selbst prüft pruefungen/ausliefern-vorlage.test.js)
          vorher=$(cat "$M/sperr-aufrufe" 2>/dev/null | wc -l); echo "$*" >>"$M/sperr-aufrufe"
          # vorübergehender Fehler: die ersten n Aufrufe scheitern wie ein überlasteter Docker-Daemon (keine Ausgabe, Ausgang 1)
          [[ -n "${VERZOEGERUNG:-}" ]] && /bin/sleep "$VERZOEGERUNG"   # langsame Antwort: eine zu kurze Zeitgrenze (timeout) im Skript würde sie abbrechen
          if [[ -n "${FEHL_SPERRE_ANZAHL:-}" ]] && ((vorher < FEHL_SPERRE_ANZAHL)); then exit 1; fi
          if [[ -n "${FEHL_SPERRE_UNKLAR_ANZAHL:-}" ]] && ((vorher < FEHL_SPERRE_UNKLAR_ANZAHL)); then echo "ZUGANG UNKLAR"; exit 0; fi # Antwort ZUGANG UNKLAR (z. B. Server startet noch)
          if [[ -e "$M/sperre-in-probe" ]]; then echo "ZUGANG GESCHLOSSEN ruecksprung"; exit 0; fi # schließt erst während der Wiederherstellungsprobe (FEHL_SPERRE_PROBE)
          if [[ -n "${FEHL_SPERRE_SPAET:-}" && "$vorher" -ge 1 ]]; then echo "ZUGANG GESCHLOSSEN ruecksprung"; exit 0; fi # schließt erst nach der ersten Messung
          case "${FEHL_SPERRE:-}" in geschlossen) echo "ZUGANG GESCHLOSSEN tor" ;; unklar) echo "ZUGANG UNKLAR" ;; leer) ;; *) echo "ZUGANG OFFEN" ;; esac
        elif [[ "$lauf" == "$DN" && -n "${FEHL_SMOKE:-}" ]]; then echo "SMOKE FEHLGESCHLAGEN (1)"; else echo "SMOKE OK"; fi ;;
  logs) # wie der echte Server: Startzeile auf stdout (console.log), ALARM/FEHLER/WARNUNG/KRITISCH auf stderr (console.error)
        echo "$*" >>"$M/logs-aufrufe"; nr=$(wc -l <"$M/logs-aufrufe")
        [[ -n "${VERZOEGERUNG:-}" ]] && /bin/sleep "$VERZOEGERUNG"
        since=""; vorg=""; for a in "$@"; do [[ "$vorg" == --since ]] && since="$a"; vorg="$a"; done
        uz=$(cat "$M/up-zeit" 2>/dev/null || echo 0)
        if [[ -n "$since" ]] && ! ((since <= uz)); then echo "Server lauscht"; exit 0; fi # --since später als die Ereigniszeit: die Zeilen des neuen Abbilds sind nicht dabei
        if [[ -n "${FEHL_LOGS_DOCKER:-}" ]]; then echo "Error response from daemon: logs nicht lesbar" >&2; exit 1; fi
        if [[ -n "${FEHL_LOGS_ANZAHL:-}" ]] && ((nr <= FEHL_LOGS_ANZAHL)); then echo "Error response from daemon: Zeitgrenze" >&2; exit 1; fi
        echo "Server lauscht"
        [[ "$lauf" == "$DN" && -n "${FEHL_LOG:-}" ]] && echo "KRITISCH: test" >&2
        [[ "$lauf" == "$DN" && -n "${FEHL_LOG_SPERRE:-}" ]] && echo "ALARM Widerrufstand: Rücksprung erkannt oder nicht ausgeschlossen (Quelle test, 0 Einträge fehlen). Kein Zugang außer dem Betreiberzugang (503)" >&2
        [[ "$lauf" == "$DN" && -n "${FEHL_LOG_SPAET:-}" ]] && ((nr >= 3)) && echo "FEHLER Widerrufstand: Rücksprungprüfung beim Start gescheitert (test)." >&2
        [[ "$lauf" == "$DN" && -n "${LOG_WARNUNG:-}" ]] && { echo "WARNUNG Widerrufstand: Rücksprungprüfung gescheitert (test); 1 in Folge." >&2; echo "ALARM Widerrufstand: laufende Rücksprungprüfung seit 3 Durchgängen nicht möglich (test). keine Sperre" >&2; }
        [[ "$lauf" == "$DN" && -n "${FEHL_LOG_BUCH:-}" ]] && echo "WARNUNG Widerrufbuch: test Bis zur Klärung gilt kein Zugangscode und kein benannter Verwalterschlüssel" >&2
        [[ "$lauf" == "$DN" && -n "${FEHL_LOG_KONTOBUCH:-}" ]] && echo "WARNUNG Konto-Widerrufbuch: test Bis zur Klärung gilt kein Konto-Zugang (Anmeldung mit Passwort," >&2
        [[ "$lauf" == "$DN" && -n "${LOG_HINWEIS:-}" ]] && echo "ALARM Widerrufstand (Hinweis, keine Sperre): Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme)" >&2
        true ;;
  run)
       faehig_mock() { # Probe der Löschbuch-Fähigkeiten (FAEHIG_JS) im Abbild: Verhalten je Abbild aus mock/faehig-<vor|neu> (Zeilen NAME=Wert)
         local ref="" modus="" buch="" prev="" a w=neu img t
         for a in "$@"; do
           case "$a" in FAEHIG_MODUS=*) modus="${a#FAEHIG_MODUS=}" ;; FAEHIG_BUCH=*) buch="${a#FAEHIG_BUCH=}" ;; esac
           [[ "$a" == --input-type=module ]] && ref="$prev"; prev="$a"; done
         img=$(id_von "$ref") || exit 125; [[ "$img" == "$DV" ]] && w=vor
         echo "$modus $w $ref" >>"$M/faehig-aufrufe"
         if [[ "$modus" == echt ]]; then
           [[ "$*" == *" -v $AUSL_TEST_WURZEL/app/zustand:/zustand:ro "* ]] || echo "echt ohne ro-Mount des Zustands" >>"$M/run-param-fehler"
           [[ "$*" == *"-v $AUSL_TEST_WURZEL/app/data"* ]] && echo "echt mit data-Mount" >>"$M/run-param-fehler"
         fi
         local FA_ARTEN="konto,loeschlauf,person,planhistorie,raum,rueckmeldung" FA_OHNE="grund,plan,planerRueckgaengig,stamm,standort" FA_BUCH=ja FA_WEG=ja FA_KAPUTT="" FA_ECHT=ja FA_LESEN=ja FA_SCHREIBEN_FEHLER="" FA_OHNEBUCH=""
         [[ -f "$M/faehig-$w" ]] && . "$M/faehig-$w"
         [[ -z "$FA_KAPUTT" ]] || { echo "Error [ERR_MODULE_NOT_FOUND]" >&2; exit 1; }
         t='"schalter_buch":"'$FA_BUCH'","schalter_weg":"'$FA_WEG'","arten":"'$FA_ARTEN'","ohne":"'$FA_OHNE'"'
         case "$modus" in
           schreiben) [[ -z "$FA_SCHREIBEN_FEHLER" ]] || { echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"nein","modus":"schreiben","fehler":"TypeError"}'; exit 1; }
                      echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"ja","modus":"schreiben",'$t',"eintraege":7,"mit_ohne":1}'
                      [[ -n "$FA_OHNEBUCH" ]] || echo 'CENTRIC-BUCH {"arten":"'$FA_ARTEN'","ohne":"'$FA_OHNE'"}' ;;
           lesen) local ba bo x ok=ja
                  ba=$(sed -n 's/.*"arten":"\([^"]*\)".*/\1/p' <<<"$buch"); bo=$(sed -n 's/.*"ohne":"\([^"]*\)".*/\1/p' <<<"$buch")
                  for x in ${ba//,/ }; do [[ ",$FA_ARTEN," == *",$x,"* ]] || ok=nein; done
                  for x in ${bo//,/ }; do [[ ",$FA_OHNE," == *",$x,"* ]] || ok=nein; done
                  [[ "$FA_LESEN" == ja && -n "$buch" ]] || ok=nein
                  if [[ $ok == ja ]]; then echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"ja","modus":"lesen",'$t',"eintraege":7}'; else echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"nein","modus":"lesen","fehler":"Error"}'; exit 1; fi ;;
           echt) if [[ "$FA_ECHT" == ja ]]; then echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"ja","modus":"echt",'$t',"buch":"ja","eintraege":12}'; else echo 'CENTRIC-FAEHIGKEIT 1 {"ok":"nein","modus":"echt","fehler":"LoeschbuchFehler"}'; exit 1; fi ;;
         esac; exit 0
       }
       if [[ "$*" == *"--entrypoint test"* ]]; then # Probelauf des Rücksprungschutzes: nur die Referenz und das Ergebnis aufzeichnen
         ref=""; prev=""; for a in "$@"; do [[ "$prev" == test ]] && ref="$a"; prev="$a"; done
         echo "$ref" >>"$M/probe-aufrufe"
         i=$(id_von "$ref") || exit 125
         grep -qx "$i" "$M/ungeschuetzt" 2>/dev/null && exit 1
         [[ -e "$M/probe-technisch" ]] && exit 126
         exit 0
       fi
       for p in "--network none" "--read-only" "--cap-drop ALL" "--user 1000:1000" "--pull never"; do
         [[ " $* " == *" $p "* ]] || { echo "run ohne $p" >>"$M/run-param-fehler"; exit 1; }; done
       prev=""; for a in "$@"; do if [[ "$prev" == --env-file ]]; then
           ef=$(cat "$a" 2>/dev/null) || { echo "env-file nicht lesbar" >>"$M/run-param-fehler"; exit 1; }
           if grep -qv '^CENTRIC_PFEFFER=' <<<"$ef"; then echo "env-file mit anderen Zeilen" >>"$M/run-param-fehler"; exit 1; fi
         fi; prev="$a"; done
       if [[ "$*" == *"FAEHIG_MODUS="* ]]; then faehig_mock "$@"
       elif [[ "$*" == *"--entrypoint cp"* ]]; then
         q=""; z=""; for a in "$@"; do case "$a" in *:/quelle:ro) q=${a%:/quelle:ro};; *:/ziel) z=${a%:/ziel};; esac; done
         [[ -n "$q" && -n "$z" ]] || exit 1
         /bin/cp -a "$q/.env" "$q/compose.override.yml" "$q/data" "$q/zustand" "$z/" || exit 1
         if [[ -n "${FEHL_KOPIE:-}" && "$z" == *.vor-* ]]; then rm -f "$z"/data/raum1/a; fi
         if [[ -n "${FEHL_SPUR_BEI_KOPIE:-}" && "$z" == *.vor-* ]]; then echo "{}" >"$q/zustand/widerrufstand-sperre.json"; echo "{}" >"$z/zustand/widerrufstand-sperre.json"; fi
       elif [[ "$*" == *bestaende-zaehlen* ]]; then echo '{"bestaende":6,"lesbar":6,"fehler":0,"mandanten":8,"konten":0,"zugaenge":37}'; fi ;;
  *) exit 1 ;;
esac
EOF
  cat >"$T/bin/mv" <<'EOF'
#!/bin/bash
[[ -n "${FEHL_UMBENENNEN:-}" && "$*" == *.verbraucht* ]] && exit 1
exec /bin/mv "$@"
EOF
  cat >"$T/bin/curl" <<'EOF'
#!/bin/bash
printf '200'
EOF
  cat >"$T/bin/sleep" <<'EOF'
#!/bin/bash
echo "$*" >>"$AUSL_TEST_WURZEL/mock/sleep-aufrufe"; exec /bin/sleep "$@"
EOF
  cat >"$T/sich/sicherung-ausser-haus.sh" <<'EOF'
#!/bin/bash
W="$AUSL_TEST_WURZEL"; bild=$(sed -n 's/^CENTRIC_PROD_IMAGE=centric-dp@//p' "$W/sich-env")
snap=$(head -c 32 /dev/urandom | sha256sum | cut -c1-64); echo "$snap" >"$W/mock/snap"
erg=ok; rc=0; zeit=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if [[ -n "${FEHL_SICHERUNG:-}" ]]; then erg=fehler; rc=1; fi
if [[ -n "${FEHL_SICHERUNG_NACHHER:-}" && "$bild" == "$AUSL_TEST_DN" ]]; then erg=fehler; rc=1; fi
[[ -n "${FEHL_SPUR_NACH_SICHERUNG:-}" ]] && echo "{}" >"$W/app/zustand/widerrufstand-sperre.json"
printf '{"art":"sicherung","zeit":"%s","ergebnis":"%s","snapshot_id":"%s","bild":"%s"}\n' "$zeit" "$erg" "$snap" "$bild" >"$W/status/status.json"
echo "sicherung-attrappe $erg"; exit $rc
EOF
  cat >"$T/sich/wiederherstellung-probe.sh" <<'EOF'
#!/bin/bash
W="$AUSL_TEST_WURZEL"; bild=$(sed -n 's/^CENTRIC_PROD_IMAGE=centric-dp@//p' "$W/sich-env")
zeit=$(date -u +%Y-%m-%dT%H:%M:%SZ); snap=$(cat "$W/mock/snap")
[[ -n "${FEHL_SPERRE_PROBE:-}" && "$bild" == "$AUSL_TEST_DN" ]] && touch "$W/mock/sperre-in-probe" # die Zugangssperre schließt während der Probe nachher
printf '{"art":"wiederherstellungsprobe","zeit":"%s","ergebnis":"ok","snapshot_id":"%s","manifest":10,"gleich":10,"abweichend":0,"fehlend":0,"ueberzaehlig":0,"bestaende_erwartet":6,"bestaende_lesbar":6,"konten":0,"zugaenge":37,"healthy":"ja","bild":"%s"}\n' "$zeit" "$snap" "$bild" >"$W/status/probe-status.json"
echo "probe-attrappe ok"
EOF
  chmod +x "$T"/bin/* "$T"/sich/*.sh
  # Skript über den Generator erzeugen (VOR-Werte aus der Aufbauwahl)
  bash "$HIER/erzeugen.sh" --neu-digest "$DN" --neu-rev "$RN" --vor-digest "$vor_id" --vor-rev "$vor_rev" --ausgabe "$T/gen" >/dev/null || { echo "Generator scheiterte"; exit 2; }
  SKRIPT="$T/gen/ausliefern-$KN.sh"
  ZUSTAND_HASH=$(cd "$T/app" && find zustand -type f -exec sha256sum {} + | sort | sha256sum)
  DATEN_HASH=$(cd "$T/app" && find data -type f -exec sha256sum {} + | sort | sha256sum)
  VORID="$vor_id"; VORREV="$vor_rev"; VORKURZ="${vor_rev:0:8}"
}

marke_schreiben() { printf '2026-12-09T12:00:00Z %s test\n' "$1" >>"$T/app/.neu-gestartet"; } # eine Zeile der gemeinsamen Marke
schalter_setzen() { local n; for n in "$@"; do echo "$n=true" >>"$T/app/.env"; echo "$n=true" >>"$T/mock/container-env"; done; } # Schalter in .env und im laufenden Container (nur Namen im Test)
faehig() { local w="$1"; shift; printf '%s\n' "$@" >>"$T/mock/faehig-$w"; } # Verhalten der Fähigkeitsprobe je Abbild (vor|neu): NAME=Wert
aufruf() { env AUSL_TEST_WURZEL="$T" AUSL_TEST_JETZT="${JETZT:-$JETZT_OK}" "$@" bash "$SKRIPT" "${ARGS[@]}"; }
warten() { local i; for ((i = 0; i < 300; i++)); do grep -q '^ENDE ' "$T/rel/status.txt" 2>/dev/null && return 0; sleep 0.2; done; return 1; }
ende() { sed -n 's/^ENDE \([A-Z_]*\).*/\1/p' "$T/rel/status.txt" 2>/dev/null; }
pruefe() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1"; FEHL=1; fi; }
fall() { # name gate [vor-id vor-rev]
  local name="$1"; shift; FEHL=0; JETZT=""
  if [[ -n "$FILTER" ]]; then # Teilnamen, mehrere durch | getrennt
    local f treffer=0 teile; IFS='|' read -ra teile <<<"$FILTER"
    for f in "${teile[@]}"; do [[ -n "$f" && "$name" == *"$f"* ]] && treffer=1; done
    if ((treffer == 0)); then UEBERSPRUNGEN=1; return 1; fi
  fi
  UEBERSPRUNGEN=0; GEPRUEFT=$((GEPRUEFT + 1)); echo "== $name"
  aufbauen "$@"; ARGS=(ausliefern "$DN")
}
abschluss() {
  echo "   status: $(head -c 300 "$T/rel/status.txt" 2>/dev/null)"
  if [[ $FEHL -eq 0 ]]; then BESTANDEN=$((BESTANDEN + 1)); rm -rf "$T"; else GESCHEITERT=$((GESCHEITERT + 1)); echo "   (Baum bleibt: $T)"; cat "$T"/rel/lauf-*.log 2>/dev/null | tail -25; fi
}
# Hilfen für Erwartungen
vor_unveraendert() {
  pruefe "Bildzeile VOR" 'grep -qx "    image: centric-dp:$VORKURZ" "$T/app/compose.override.yml"'
  pruefe "Sicherungs-env VOR" 'grep -qx "CENTRIC_PROD_IMAGE=centric-dp@$VORID" "$T/sich-env"'
  pruefe "VOR läuft" '[[ "$(cat "$T/mock/laufend")" == "$VORID" && "$(cat "$T/mock/running")" == true ]]'
  pruefe "zustand/ und data/ unverändert" '[[ "$(cd "$T/app" && find zustand -type f -exec sha256sum {} + | sort | sha256sum)" == "$ZUSTAND_HASH" && "$(cd "$T/app" && find data -type f -exec sha256sum {} + | sort | sha256sum)" == "$DATEN_HASH" ]]'
}
nie_gestoppt() { pruefe "Dienst nie angehalten" '! grep -q "compose.* stop" "$T/mock/aufrufe"'; }
nie_gestartet() { pruefe "nie ein Start (kein up)" '! grep -q "compose.* up" "$T/mock/aufrufe"'; }
abbruch_vorher() { pruefe "ENDE ABGEBROCHEN_OHNE_AENDERUNG" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; nie_gestoppt; vor_unveraendert; pruefe "keine Marke" '[[ ! -e "$T/app/.neu-gestartet" ]]'; }
r0_erreicht() { # R0 nach dem Start des neuen Abbilds
  pruefe "ENDE HANDLUNG_NOETIG (R0)" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && grep -q "R0" "$T/rel/status.txt"'
  pruefe "Dienst aus: Container angehalten (exited)" '[[ "$(cat "$T/mock/running")" == false ]] && [[ "$("$T/bin/docker" ps -a)" == Exited* ]]'
  pruefe "abschalten.sh lief (Protokoll R0 erreicht)" 'grep -q "R0 erreicht" "$T/app/betrieb-protokoll.log"'
  pruefe "VOR nie gestartet" '! grep -qx "$VORID" "$T/mock/up-images"'
  pruefe "Bildzeile bleibt NEU, nicht VOR" 'grep -qx "    image: centric-dp:$KN" "$T/app/compose.override.yml"'
  pruefe "CENTRIC_PROD_IMAGE zeigt nicht auf VOR" '! grep -q "^CENTRIC_PROD_IMAGE=centric-dp@$VORID" "$T/sich-env"'
  pruefe "IMAGE_DIGEST in .env auf NEU, Backup 600" 'grep -qx "IMAGE_DIGEST=$DN" "$T/app/.env" && [[ "$(stat -c %a "$T/app/.env")" == 600 ]] && b=$(ls "$T"/app/.env.vor-imagedigest-* 2>/dev/null | head -n 1) && [[ -n "$b" && "$(stat -c %a "$b")" == 600 ]]'
  pruefe "Marke neu-gestartet gesetzt" '[[ -s "$T/app/.neu-gestartet" ]]'
  pruefe "Rückwegsatz als verbraucht umbenannt, nicht mehr als .vor-* vorhanden" 'ls -d "$T"/app/.vor-*.verbraucht >/dev/null 2>&1 && [[ -s $(ls -d "$T"/app/.vor-*.verbraucht)/VERBRAUCHT.txt ]] && ! ls -d "$T"/app/.vor-[0-9]*[0-9]Z >/dev/null 2>&1'
  pruefe "kein Rückkopieren in data/ oder zustand/ durch das Skript" '! grep -q -- "-v $T/app:/ziel" "$T/mock/aufrufe"'
  pruefe "kein Start von VOR: weder per up noch per Bildzeile VOR" '! grep -qx "$VORID" "$T/mock/up-images" && ! grep -q "image: centric-dp:$VORKURZ" "$T/app/compose.override.yml"'
}

# ---------------------------------------------------------------- Fälle
if fall "Erfolg (echte Prüfung, VOR ohne Schutz, saubere Ablage)" echt; then
  aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "Bildzeile NEU, Sicherungs-env NEU, NEU läuft" 'grep -qx "    image: centric-dp:$KN" "$T/app/compose.override.yml" && grep -qx "CENTRIC_PROD_IMAGE=centric-dp@$DN" "$T/sich-env" && [[ "$(cat "$T/mock/laufend")" == "$DN" ]]'
  pruefe "IMAGE_DIGEST in .env atomar auf NEU (Modus 600) mit Backup 600" 'grep -qx "IMAGE_DIGEST=$DN" "$T/app/.env" && [[ "$(grep -c "^IMAGE_DIGEST=" "$T/app/.env")" == 1 && "$(stat -c %a "$T/app/.env")" == 600 ]] && b=$(ls "$T"/app/.env.vor-imagedigest-* 2>/dev/null | head -n 1) && [[ -n "$b" && "$(stat -c %a "$b")" == 600 ]] && grep -qx "IMAGE_DIGEST=sha256:0" "$b" && grep -qx "CENTRIC_PFEFFER=geheim" "$T/app/.env"'
  pruefe "Marke neu-gestartet gesetzt (vor dem ersten up)" '[[ -s "$T/app/.neu-gestartet" ]]'
  pruefe "Rückwegsatz mit Nachweis vorhanden, aber als verbraucht umbenannt (F1)" 'd=$(ls -d "$T"/app/.vor-*.verbraucht); [[ -f $d/NACHWEIS.txt && -f $d/data/raum1/a && -f $d/zustand/epoche && -s $d/VERBRAUCHT.txt ]] && ! ls -d "$T"/app/.vor-[0-9]*[0-9]Z >/dev/null 2>&1'
  pruefe "Probe an der lokalen Bild-ID in der Form centric-dp@<ID> (kein Registry-Name)" '[[ -s "$T/mock/probe-aufrufe" ]] && ! grep -qv "^centric-dp@sha256:" "$T/mock/probe-aufrufe" && grep -qx "centric-dp@$DN" "$T/mock/probe-aufrufe"'
  pruefe "Zugangssperre im Fenster geprüft: Log 0 Treffer und /gesund?detail=1 im Container (Gegenstelle lokal) ZUGANG OFFEN" 'grep -q "Kontrolle Zugangssperre im Log: 0" "$T"/rel/lauf-*.log && grep -q "Kontrolle Zugangssperre /gesund?detail=1: ZUGANG OFFEN" "$T"/rel/lauf-*.log && [[ -s "$T/mock/sperr-aufrufe" ]] && grep -q -- "-i centric-dp-web node -e" "$T/mock/sperr-aufrufe"'
  pruefe "kein Pull, nur up --pull never" '! grep -q " pull " "$T/mock/aufrufe" && grep -q "up -d --pull never" "$T/mock/aufrufe"'
  pruefe "alle docker run abgeschottet" '[[ ! -e "$T/mock/run-param-fehler" ]]'
  pruefe "kein Geheimnis im Protokoll" '! grep -rq geheim "$T/rel"'
  pruefe "VOR nach dem Wechsel nie gestartet" '! grep -qx "$VORID" "$T/mock/up-images"'
  # 1b zurueck nach Erfolg: verweigert, nichts geändert
  : >"$T/mock/aufrufe"; ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "zurueck nach dem Start von NEU verweigert, nichts angefasst" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Kein Rückweg" "$T/rel/status.txt" && ! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe" && [[ "$(cat "$T/mock/laufend")" == "$DN" ]]'
  # 1c erneutes Ausliefern verweigert
  : >"$T/mock/aufrufe"; ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "erneutes Ausliefern verweigert (Marke)" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && ! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe"'
  abschluss
fi

if fall "Gate-Aufrufe der Vorlage (Attrappe prüft Art, Ziel, Umgebung)" attrappe; then
  aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "ausliefern fragt D_NEU: --pruefen=ausliefern" 'grep -q "^ruecksprung --pruefen=ausliefern $DN " "$T/mock/gate-aufrufe"'
  pruefe "Neustart fragt D_VOR: --pruefen=neustart" 'grep -q "^ruecksprung --pruefen=neustart $VORID " "$T/mock/gate-aufrufe"'
  pruefe "Probelauf: --pruefen=schutz D_NEU" 'grep -q "^ruecksprung --pruefen=schutz $DN " "$T/mock/gate-aufrufe"'
  pruefe "Umgebung: Build-Liste, CENTRIC_VERZ=app, lokales Bildnamensrepo" 'grep -q "VERZ=$T/app FREIGABEN=$T/build-neu/deploy/FREIGEGEBENE-IMAGES.md REPO=centric-dp\$" "$T/mock/gate-aufrufe"'
  pruefe "nie eine Registry-Referenz" '! grep -q "ghcr" "$T/mock/gate-aufrufe"'
  abschluss
fi

if fall "vorpruefen ist rein lesend" echt; then
  vorher=$(cd "$T" && find . -path ./mock -prune -o -printf '%p %s %T@\n' | sort | sha256sum)
  ARGS=(vorpruefen); out=$(aufruf env)
  pruefe "VORPRUEFUNG OK" '[[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG OK" ]]'
  pruefe "nichts verändert, nur lesende docker-Aufrufe" '[[ "$(cd "$T" && find . -path ./mock -prune -o -printf "%p %s %T@\n" | sort | sha256sum)" == "$vorher" ]] && ! grep -qE "compose.* (stop|up) " "$T/mock/aufrufe"'
  pruefe "Prüfzeilen des Rücksprungschutzes ausgegeben" 'grep -q "ok      Rücksprungschutz: Probelauf" <<<"$out" && grep -q "ok      Rücksprungschutz: Bild NEU besteht" <<<"$out" && grep -q "ok      Rücksprungschutz: Neustart des bisherigen Stands" <<<"$out"'
  abschluss
fi

# ---- Vorprüfung: Verweigerungen des Gates, jeder Ausgang außer 0
for rc in 1 2 3 4 7 127; do
  if fall "Gate ausliefern verweigert mit Ausgang $rc: nichts geändert" attrappe; then
    echo "$rc" >"$T/mock/gate-rc-ausliefern"; aufruf env >/dev/null; warten
    pruefe "Meldung Vorprüfung" 'grep -q "Vorprüfung nicht bestanden" "$T"/rel/lauf-*.log'; abbruch_vorher; abschluss
  fi
  if fall "Gate neustart(VOR) verweigert mit Ausgang $rc: nichts geändert" attrappe; then
    echo "$rc" >"$T/mock/gate-rc-neustart"; aufruf env >/dev/null; warten
    pruefe "Meldung Vorprüfung" 'grep -q "Vorprüfung nicht bestanden" "$T"/rel/lauf-*.log'; abbruch_vorher; abschluss
  fi
done
if fall "Probelauf schutz verweigert (Ausgang 1): nichts geändert" attrappe; then
  echo 1 >"$T/mock/gate-rc-schutz"; aufruf env >/dev/null; warten; abbruch_vorher; abschluss
fi
if fall "ruecksprung.sh fehlt im Build: Verweigerung, nichts geändert" attrappe; then
  rm -f "$T/build-neu/deploy/ruecksprung.sh"; aufruf env >/dev/null; warten
  pruefe "Meldung" 'grep -q "Vorprüfung nicht bestanden" "$T"/rel/lauf-*.log'; abbruch_vorher; abschluss
fi
if fall "Freigabeliste fehlt im Build: Verweigerung, nichts geändert" attrappe; then
  rm -f "$T/build-neu/deploy/FREIGEGEBENE-IMAGES.md"; aufruf env >/dev/null; warten; abbruch_vorher; abschluss
fi
if fall "abschalten.sh fehlt im Build: Verweigerung, nichts geändert" echt; then
  rm -f "$T/build-neu/deploy/abschalten.sh"; aufruf env >/dev/null; warten; abbruch_vorher; abschluss
fi
if fall "Neues Abbild ohne die Module (echter Probelauf): nichts geändert" echt; then
  echo "$DN" >"$T/mock/ungeschuetzt"; aufruf env >/dev/null; warten
  pruefe "Verweigerung benannt" 'grep -q "Rücksprungschutz" "$T"/rel/lauf-*.log'; abbruch_vorher; abschluss
fi
if fall "Probelauf technisch nicht möglich (echt): unklar gilt als verweigert, nichts geändert" echt; then
  touch "$T/mock/probe-technisch"; aufruf env >/dev/null; warten; abbruch_vorher; abschluss
fi
if fall "Spur des neuen Stands bei ungeschütztem VOR (echt): Vorprüfung verweigert, nichts geändert" echt; then
  echo "{}" >"$T/app/zustand/widerrufstand-sperre.json"; echo "$VORID" >"$T/mock/ungeschuetzt"; ZUSTAND_HASH=$(cd "$T/app" && find zustand -type f -exec sha256sum {} + | sort | sha256sum)
  aufruf env >/dev/null; warten; abbruch_vorher; abschluss
fi

# ---- Sicherung/Kopie vor dem Anhalten, Phase vor
if fall "Sicherung vorher scheitert" echt; then aufruf env FEHL_SICHERUNG=1 >/dev/null; warten; abbruch_vorher; abschluss; fi
if fall "Spur erscheint nach der Sicherung (VOR ungeschützt): Abbruch vor dem Anhalten" echt; then
  echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env FEHL_SPUR_NACH_SICHERUNG=1 >/dev/null; warten
  pruefe "ENDE ABGEBROCHEN_OHNE_AENDERUNG, nie angehalten" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; nie_gestoppt; nie_gestartet
  pruefe "Bildzeile VOR, kein Rückwegsatz" 'grep -qx "    image: centric-dp:$VORKURZ" "$T/app/compose.override.yml" && ! ls -d "$T"/app/.vor-* >/dev/null 2>&1'
  abschluss
fi

# ---- Phase gestoppt: Wiederanlauf von VOR (kein Rücksprung) nur nach der Prüfung
if fall "Kopie unvollständig, saubere Ablage: VOR wird wieder gestartet (Gegenprobe, Neustart ohne Namenssperre)" echt; then
  aufruf env FEHL_KOPIE=1 >/dev/null; warten
  pruefe "ENDE ABGEBROCHEN_OHNE_AENDERUNG, Meldung" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Kopie unvollständig" "$T"/rel/lauf-*.log'
  pruefe "VOR gestartet, NEU nie, keine Marke, Rückwegsatz nicht verbraucht" '[[ "$(cat "$T/mock/up-images")" == "$VORID" ]] && [[ ! -e "$T/app/.neu-gestartet" ]] && ! ls -d "$T"/app/.vor-*.verbraucht >/dev/null 2>&1'
  pruefe "Neustart-Prüfung am Bild VOR vor dem Anhalten und vor dem Start gelaufen" 'grep -q "Wiederanlauf von VOR" "$T/rel/status.txt" || grep -q "Dienst war kurz angehalten" "$T/rel/status.txt"'
  vor_unveraendert; abschluss
fi
if [[ -n "$FILTER" || -n "$GESPERRT_ID" ]]; then
  if fall "Kopie unvollständig, VOR trägt einen gesperrten Namen ohne Spur: Wiederanlauf erlaubt (keine Namenssperre im Neustart)" echt "$GESPERRT_ID" "$GESPERRT_COMMIT"; then
    echo "$VORID" >"$T/mock/ungeschuetzt"
    aufruf env FEHL_KOPIE=1 >/dev/null; warten
    pruefe "VOR gestartet" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG && "$(cat "$T/mock/up-images")" == "$VORID" ]]'; vor_unveraendert; abschluss
  fi
fi
if fall "Spur erscheint beim Kopieren (VOR ungeschützt): kein Start von VOR, Dienst bleibt aus (R0)" echt; then
  echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env FEHL_SPUR_BEI_KOPIE=1 FEHL_KOPIE=1 >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG, Dienst aus" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && [[ "$(cat "$T/mock/running")" == false ]]'
  pruefe "nie ein Start (kein up), Bildzeile bleibt wie sie war (VOR, nie umgestellt)" '! grep -q "compose.* up" "$T/mock/aufrufe" && [[ ! -s "$T/mock/up-images" ]]'
  pruefe "Meldung Rücksprungschutz, R0" 'grep -q "Rücksprungschutz" "$T"/rel/lauf-*.log && grep -q "R0" "$T"/rel/lauf-*.log'
  abschluss
fi
if fall "Wiederanlauf scheitert (VOR startet nicht): Dienst aus, HANDLUNG_NOETIG" echt; then
  aufruf env FEHL_KOPIE=1 FEHL_VOR_START=1 >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG, nichts gestartet" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && [[ ! -s "$T/mock/up-images" ]]'; abschluss
fi

# ---- Phase umgestellt: Härtung NEU scheitert, NEU nie gestartet
if fall "Härtung config NEU scheitert (Phase umgestellt): Wiederanlauf auf VOR nach der Prüfung, Bildzeile zurück" echt; then
  aufruf env FEHL_HAERTUNG=config >/dev/null; warten
  pruefe "ENDE ABGEBROCHEN_OHNE_AENDERUNG, Phase umgestellt" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Abbruch in Phase .umgestellt." "$T"/rel/lauf-*.log'
  pruefe "nur VOR einmal gestartet, NEU nie, keine Marke" '[[ "$(cat "$T/mock/up-images")" == "$VORID" && ! -e "$T/app/.neu-gestartet" ]]'
  vor_unveraendert; abschluss
fi
if fall "Härtung config NEU scheitert und die Prüfung verweigert den Neustart: Bildzeile bleibt NEU (F2), Dienst aus" attrappe; then
  # Die Neustart-Frage besteht in der Vorprüfung und davor, scheitert aber nach dem Anhalten: erste Fragen ok, danach Ausgang 4
  printf '#!/bin/bash\nM="$AUSL_TEST_WURZEL/mock"; echo "ruecksprung $*" >>"$M/gate-aufrufe"\nart="${1#--pruefen=}"; n=$(grep -c "pruefen=$art " "$M/gate-aufrufe")\n[[ "$art" == neustart && $n -ge 3 ]] && exit 4\nexit 0\n' >"$T/build-neu/deploy/ruecksprung.sh"
  aufruf env FEHL_HAERTUNG=config >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG (R0), Dienst aus" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && [[ "$(cat "$T/mock/running")" == false ]]'
  pruefe "VOR nie gestartet, Bildzeile bleibt NEU (kein Zurücksetzen vor der Prüfung)" '[[ ! -s "$T/mock/up-images" ]] && grep -qx "    image: centric-dp:$KN" "$T/app/compose.override.yml"'
  abschluss
fi

# ---- Phase wechsel: jeder Fehler endet in R0, nie in einem Start von VOR
for var in "FEHL_NEU_HEALTH=unhealthy" "FEHL_SMOKE=1" "FEHL_LOG=1" "FEHL_NEU_START=1" "FEHL_SPERRE=geschlossen" "FEHL_SPERRE=unklar" "FEHL_SPERRE=leer" "FEHL_LOG_SPERRE=1"; do
  if fall "Phase wechsel: $var -> R0, kein Start von VOR (VOR ungeschützt, NEU schreibt Sperrspuren)" echt; then
    echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env "$var" NEU_SCHREIBT=1 SINCE_PRUEFEN=1 >/dev/null; warten; r0_erreicht
    pruefe "Daten des neuen Stands nicht zurückgespielt (Datei von NEU noch da)" '[[ -f "$T/app/data/neu-datei" && "$(cat "$T/app/data/raum1/a")" == inhalt-neu ]]'
    abschluss
  fi
done
if fall "Phase wechsel: Zugangssperre geschlossen wird als solche gemeldet (Meldung nennt ZUGANGSSPERRE NICHT OFFEN, kein Abbild-Rückweg)" echt; then
  aufruf env FEHL_SPERRE=geschlossen >/dev/null; warten; r0_erreicht
  pruefe "Meldung nennt die geschlossene Zugangssperre und den Verzicht auf den Abbild-Rückweg" 'grep -q "ZUGANGSSPERRE NICHT OFFEN (ZUGANG GESCHLOSSEN tor)" "$T/rel/status.txt" && grep -q "kein Abbild-Rückweg" "$T/rel/status.txt"'
  abschluss
fi
if fall "Phase wechsel: Log mit dem Erstinbetriebnahme-Hinweis (ALARM Widerrufstand (Hinweis, keine Sperre)) ist KEINE geschlossene Sperre: ERFOLG" echt; then
  aufruf env LOG_HINWEIS=1 >/dev/null; warten
  pruefe "ENDE ERFOLG trotz Hinweiszeile" '[[ "$(ende)" == ERFOLG ]] && grep -q "Kontrolle Zugangssperre im Log: 0" "$T"/rel/lauf-*.log'
  abschluss
fi
if fall "Phase wechsel: Warnzeilen ohne geschlossene Sperre (Rücksprungprüfung gescheitert, laufende Prüfung nicht möglich) werden vermerkt, halten den Dienst nicht an: ERFOLG (BE-E9b)" echt; then
  aufruf env LOG_WARNUNG=1 >/dev/null; warten
  pruefe "ENDE ERFOLG trotz Warnzeilen ohne Sperre" '[[ "$(ende)" == ERFOLG ]] && grep -q "Kontrolle Zugangssperre im Log: 0" "$T"/rel/lauf-*.log'
  pruefe "Warnzeilen im Lauflog vermerkt (2 je Messung), kein Abbruch" 'grep -q "Kontrolle Warnzeilen im Log ohne geschlossene Sperre: 2 — vermerkt, kein Abbruch" "$T"/rel/lauf-*.log && grep -q "Endkontrolle Warnzeilen im Log ohne geschlossene Sperre: 2" "$T"/rel/lauf-*.log'
  pruefe "Warnung im Betriebsprotokoll, Dienst läuft weiter auf NEU" 'grep -q "ausliefern.sh WARNUNG: 2 Warnzeile(n)" "$T/app/betrieb-protokoll.log" && ! grep -q "R0" "$T/rel/status.txt"'
  abschluss
fi
for var in "FEHL_LOG_BUCH=1" "FEHL_LOG_KONTOBUCH=1"; do
  if fall "Phase wechsel: $var — Buch ohne Zugangscode bzw. Konto-Zugang (Bis zur Klärung gilt kein ...) ist eine geschlossene Sperre: R0, nicht als Warnung gezählt" echt; then
    echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env "$var" NEU_SCHREIBT=1 SINCE_PRUEFEN=1 >/dev/null; warten; r0_erreicht
    pruefe "keine Warnzeile gezählt (Zeile des Sperrmusters ist keine Warnung)" '! grep -q "Warnzeilen im Log" "$T"/rel/lauf-*.log'
    abschluss
  fi
done
for var in "FEHL_LOGS_DOCKER=1" "FEHL_SPERRE_SPAET=1" "FEHL_LOG_SPAET=1"; do
  if fall "Phase wechsel/nachher: $var -> R0 (docker logs scheitert dauerhaft: fail-closed; Sperre erst nach der ersten Messung: Endkontrolle vor ERFOLG), kein Start von VOR" echt; then
    echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env "$var" NEU_SCHREIBT=1 SINCE_PRUEFEN=1 >/dev/null; warten; r0_erreicht
    pruefe "Daten des neuen Stands nicht zurückgespielt" '[[ -f "$T/app/data/neu-datei" ]]'
    pruefe "ENDE nennt die geschlossene oder nicht prüfbare Zugangssperre" 'grep -q "ZUGANGSSPERRE NICHT OFFEN" "$T/rel/status.txt"'
    abschluss
  fi
done
if fall "Endkontrolle: Sperre schließt erst nach der ersten Messung -> kein ERFOLG, Meldung nennt die Endkontrolle" echt; then
  aufruf env FEHL_SPERRE_SPAET=1 >/dev/null; warten
  pruefe "Meldung nennt die Endkontrolle" 'grep -q "Endkontrolle vor ERFOLG nicht bestanden" "$T/rel/status.txt"'
  pruefe "kein ERFOLG" '[[ "$(ende)" != ERFOLG ]]'
  abschluss
fi
if fall "Wiederholung: docker exec scheitert zweimal vorübergehend (Ausgang 1), dann offen -> ERFOLG; ein Fehler allein ist keine Sperre" echt; then
  aufruf env FEHL_SPERRE_ANZAHL=2 >/dev/null; warten
  pruefe "ENDE ERFOLG nach Wiederholung" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "die Abfrage wurde wiederholt (mindestens 3 Aufrufe in der ersten Messung plus Endkontrolle)" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -ge 4 ]]'
  abschluss
fi
if fall "Wiederholung: docker exec scheitert dauerhaft -> nach drei Versuchen R0 (fail-closed), nie ERFOLG" echt; then
  aufruf env FEHL_SPERRE_ANZAHL=99 >/dev/null; warten
  pruefe "ENDE nicht ERFOLG, Dienst aus" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && [[ "$(cat "$T/mock/running")" == false ]]'
  pruefe "genau drei Versuche in der ersten Messung" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -eq 3 ]]'
  abschluss
fi
if fall "Wiederholung: docker logs scheitert einmal vorübergehend -> wiederholt, ERFOLG; dauerhaft siehe oben" echt; then
  aufruf env FEHL_LOGS_ANZAHL=1 >/dev/null; warten
  pruefe "ENDE ERFOLG nach Wiederholung von docker logs" '[[ "$(ende)" == ERFOLG ]]'
  abschluss
fi
if fall "Wiederholung: Gemeldete Sperre wird NICHT wiederholt (genau ein Aufruf der Detailabfrage je Messung)" echt; then
  aufruf env FEHL_SPERRE=geschlossen >/dev/null; warten; r0_erreicht
  pruefe "ein einziger Aufruf der Detailabfrage" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -eq 1 ]]'
  abschluss
fi
if fall "Endkontrolle: mindestens SPERR_ABSTAND Sekunden nach der ersten Messung (Wartezeit im Protokoll), danach ERFOLG" echt; then
  aufruf env AUSL_TEST_SPERR_ABSTAND=2 >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "Wartezeit der Endkontrolle protokolliert" 'grep -q "Endkontrolle Zugangssperre: Wartezeit" "$T"/rel/lauf-*.log'
  pruefe "Endkontrolle misst Log und Detail erneut (zwei Messungen)" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -eq 2 ]] && grep -q "Endkontrolle Zugangssperre /gesund?detail=1: ZUGANG OFFEN" "$T"/rel/lauf-*.log'
  abschluss
fi
if fall "Endkontrolle: die Sperre schließt erst WÄHREND der Wiederherstellungsprobe nachher -> R0 (die Endkontrolle liegt nach Sicherung und Probe, unmittelbar vor ERFOLG)" echt; then
  echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env FEHL_SPERRE_PROBE=1 NEU_SCHREIBT=1 >/dev/null; warten; r0_erreicht
  pruefe "ENDE nennt die Endkontrolle vor ERFOLG und die Zugangssperre" 'grep -q "Endkontrolle vor ERFOLG nicht bestanden — ZUGANGSSPERRE NICHT OFFEN" "$T/rel/status.txt"'
  pruefe "die Probe nachher lief vor der Endkontrolle (Marke der Probe gesetzt, danach ZUGANG GESCHLOSSEN in der Endkontrolle)" '[[ -e "$T/mock/sperre-in-probe" ]] && grep -q "Endkontrolle Zugangssperre /gesund?detail=1: ZUGANG GESCHLOSSEN" "$T"/rel/lauf-*.log'
  abschluss
fi
if fall "Wiederholung: Antwort ZUGANG UNKLAR (Server startet noch) wird wiederholt, dann ZUGANG OFFEN -> ERFOLG" echt; then
  aufruf env FEHL_SPERRE_UNKLAR_ANZAHL=2 >/dev/null; warten
  pruefe "ENDE ERFOLG nach Wiederholung bei ZUGANG UNKLAR" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "drei Aufrufe in der ersten Messung plus einer in der Endkontrolle" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -eq 4 ]]'
  abschluss
fi
if fall "Wiederholung: docker logs scheitert zweimal vorübergehend (drei Versuche) -> ERFOLG; dauerhaft: genau drei Versuche je Zählung, dann R0" echt; then
  aufruf env FEHL_LOGS_ANZAHL=2 >/dev/null; warten
  pruefe "ENDE ERFOLG beim dritten Versuch von docker logs" '[[ "$(ende)" == ERFOLG ]]'
  abschluss
fi
if fall "Wiederholung: docker logs scheitert dauerhaft -> je Zählung genau drei Versuche (KRITISCH-Kontrolle und Sperrkontrolle: sechs Aufrufe), R0" echt; then
  aufruf env FEHL_LOGS_DOCKER=1 >/dev/null; warten; r0_erreicht
  pruefe "sechs Aufrufe von docker logs" '[[ $(wc -l <"$T/mock/logs-aufrufe") -eq 6 ]]'
  abschluss
fi
if fall "Pause zwischen den Versuchen der Detailabfrage: zwei Wiederholungen -> genau zwei Pausen" echt; then
  aufruf env FEHL_SPERRE_ANZAHL=2 >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "genau zwei Pausen (sleep 0 in der Attrappe) und sonst keine im Normalablauf" '[[ $(grep -cx 0 "$T/mock/sleep-aufrufe") -eq 2 && $(wc -l <"$T/mock/sleep-aufrufe") -eq 2 ]]'
  abschluss
fi
if fall "Pause zwischen den Versuchen von docker logs: ein vorübergehender Fehler -> genau eine Pause" echt; then
  aufruf env FEHL_LOGS_ANZAHL=1 >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "genau eine Pause" '[[ $(wc -l <"$T/mock/sleep-aufrufe") -eq 1 ]]'
  abschluss
fi
if fall "Zeitgrenzen: langsame Antworten (2 s) von docker exec und docker logs werden nicht durch eine zu kurze Zeitgrenze abgebrochen -> ERFOLG" echt; then
  aufruf env VERZOEGERUNG=2 >/dev/null; warten
  pruefe "ENDE ERFOLG trotz 2 s Antwortzeit" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "keine Wiederholung nötig (je Messung ein Aufruf der Detailabfrage)" '[[ $(wc -l <"$T/mock/sperr-aufrufe") -eq 2 ]]'
  abschluss
fi
if fall "Endkontrolle misst ab dem Wechsel (--since Wechselzeit), nicht ab jetzt: eine Zeile, die erst nach der ersten Messung erscheint, wird gefunden -> R0" echt; then
  echo "$VORID" >"$T/mock/ungeschuetzt"; aufruf env FEHL_LOG_SPAET=1 SINCE_PRUEFEN=1 >/dev/null; warten; r0_erreicht
  pruefe "alle drei Zählungen lesen ab derselben Seit-Zeit (Wechsel)" '[[ $(grep -oE -e "--since [0-9]+" "$T/mock/logs-aufrufe" | sort -u | wc -l) -eq 1 && $(wc -l <"$T/mock/logs-aufrufe") -eq 3 ]]'
  abschluss
fi
if fall "Standardwerte im erzeugten Skript: Mindestabstand der Endkontrolle 15 s, Zeitgrenze 60 s je docker exec/logs" echt; then
  pruefe "SPERR_ABSTAND=15 im Skript (Attrappentest überschreibt nur über AUSL_TEST_SPERR_ABSTAND)" 'grep -q "^SPERR_ABSTAND=15 " "$SKRIPT"'
  pruefe "timeout 60 bei docker logs und docker exec" 'grep -q "timeout 60 docker logs" "$SKRIPT" && grep -q "timeout 60 docker exec -i \"\$DIENST\" node -e" "$SKRIPT"'
  abschluss
fi
if fall "Phase wechsel: NEU ungesund ohne Spur und VOR ohne Namenssperre -> trotzdem R0 (kein R1, auch wenn die Prüfung bestünde)" echt; then
  aufruf env FEHL_NEU_HEALTH=unhealthy >/dev/null; warten; r0_erreicht; abschluss
fi
if fall "Phase wechsel: Signal TERM -> R0" echt; then aufruf env FEHL_SIGNAL=TERM NEU_SCHREIBT=1 >/dev/null; warten; r0_erreicht; pruefe "Signal protokolliert" 'grep -q "Signal TERM" "$T"/rel/lauf-*.log'; abschluss; fi
if fall "Phase wechsel: Signal HUP -> R0" echt; then aufruf env FEHL_SIGNAL=HUP >/dev/null; warten; r0_erreicht; abschluss; fi
if fall "Phase wechsel: R0 scheitert (Anhalten nicht möglich): HANDLUNG_NOETIG mit Hinweis, kein Start von VOR" echt; then
  aufruf env FEHL_NEU_HEALTH=unhealthy FEHL_STOP_NACH_NEU=1 >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG, R0 nicht sicher erreicht" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && grep -q "R0 NICHT sicher erreicht" "$T/rel/status.txt"'
  pruefe "VOR nie gestartet" '! grep -qx "$VORID" "$T/mock/up-images"'
  abschluss
fi
if fall "Phase nachher: Sicherung nachher scheitert -> HANDLUNG_NOETIG, NEU läuft weiter, kein Rückweg" echt; then
  aufruf env FEHL_SICHERUNG_NACHHER=1 >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG, NEU läuft" '[[ "$(ende)" == HANDLUNG_NOETIG && "$(cat "$T/mock/laufend")" == "$DN" && "$(cat "$T/mock/running")" == true ]]'
  pruefe "kein Start von VOR" '! grep -qx "$VORID" "$T/mock/up-images"'; abschluss
fi

# ---- zurueck von Hand
if fall "zurueck: VOR läuft bereits gesund, nie umgestellt: kein Eingriff" echt; then
  ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG, nichts angehalten" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; nie_gestoppt; abschluss
fi
if fall "zurueck: NEU nie gestartet, Bildzeile auf NEU, Dienst aus, Prüfung besteht: VOR wird gestartet" echt; then
  sed -i "s|image: centric-dp:$VORKURZ|image: centric-dp:$KN|" "$T/app/compose.override.yml"; echo false >"$T/mock/running"
  ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "ZURUECKGEROLLT, VOR gestartet" '[[ "$(ende)" == ZURUECKGEROLLT && "$(cat "$T/mock/up-images")" == "$VORID" ]]'
  pruefe "Bildzeile VOR" 'grep -qx "    image: centric-dp:$VORKURZ" "$T/app/compose.override.yml"'; abschluss
fi
if fall "zurueck: Prüfung verweigert (Spur, VOR ungeschützt): nichts verändert, Dienst bleibt wie er ist" echt; then
  sed -i "s|image: centric-dp:$VORKURZ|image: centric-dp:$KN|" "$T/app/compose.override.yml"; echo false >"$T/mock/running"
  echo "{}" >"$T/app/zustand/widerrufstand-sperre.json"; echo "$VORID" >"$T/mock/ungeschuetzt"
  ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG mit Hinweis Rücksprungschutz" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Rücksprungschutz" "$T/rel/status.txt"'
  pruefe "kein up, kein stop; Bildzeile unverändert (NEU)" '! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe" && grep -qx "    image: centric-dp:$KN" "$T/app/compose.override.yml"'; abschluss
fi
if fall "zurueck: Marke neu-gestartet vorhanden (nach R0): verweigert, auch wenn die Prüfung bestünde" attrappe; then
  aufruf env FEHL_NEU_HEALTH=unhealthy >/dev/null; warten; : >"$T/mock/aufrufe"
  ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "verweigert, nichts angefasst" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Kein Rückweg" "$T/rel/status.txt" && ! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe"'
  pruefe "falscher Digest für zurueck abgewiesen" 'ARGS=(zurueck "$DN"); o=$(aufruf env); [[ "$(tail -1 <<<"$o")" == ABGEBROCHEN_OHNE_AENDERUNG ]]'
  abschluss
fi

# ---- harter Abbruch: Hinweis nennt zurueck nur, wenn die Prüfung bestünde
if fall "Harter Abbruch nach dem Start von NEU: status nennt R0, nie zurueck" echt; then
  aufruf env FEHL_HAENGEN=1 >/dev/null
  for i in $(seq 1 100); do [[ -e "$T/mock/haengt" ]] && break; sleep 0.2; done
  kill -KILL -- -"$(cat "$T/rel/.pid")" 2>/dev/null; sleep 0.5
  ARGS=(status); out=$(aufruf env)
  pruefe "ABGEBROCHEN_HART, Marke genannt, R0 genannt, kein zurueck <Digest VOR>" 'grep -q "^ABGEBROCHEN_HART" <<<"$out" && grep -q "neu-gestartet" <<<"$out" && grep -q "R0" <<<"$out" && ! grep -qE "zurueck $VORID|startet ihn" <<<"$out"'
  abschluss
fi
if fall "Harter Abbruch vor dem Start von NEU (Prüfung besteht): status nennt zurueck" echt; then
  aufruf env FEHL_HAENGEN_STOP=1 >/dev/null
  for i in $(seq 1 100); do [[ -e "$T/mock/haengt" ]] && break; sleep 0.2; done
  kill -KILL -- -"$(cat "$T/rel/.pid")" 2>/dev/null; sleep 0.5
  ARGS=(status); out=$(aufruf env)
  pruefe "nennt zurueck mit dem Digest VOR" 'grep -q "^ABGEBROCHEN_HART" <<<"$out" && grep -q "zurueck $VORID" <<<"$out"'
  # Spur taucht auf, VOR ungeschützt: jetzt darf der Hinweis zurueck nicht mehr nennen
  echo "{}" >"$T/app/zustand/widerrufstand-sperre.json"; echo "$VORID" >"$T/mock/ungeschuetzt"
  out=$(aufruf env)
  pruefe "nennt kein zurueck, nennt R0 und die Verweigerung" '! grep -q "zurueck $VORID" <<<"$out" && grep -q "KEIN zurueck" <<<"$out" && grep -q "R0" <<<"$out"'
  abschluss
fi

# ---- Marke und Prüfungen, die die Vorprüfung nicht ersetzt
if fall "Marke neu-gestartet vorhanden, Zustand sonst unauffällig: ausliefern verweigert, nichts angefasst" echt; then
  marke_schreiben "$DN"; aufruf env >/dev/null; warten
  pruefe "Verweigerung benennt die Marke" 'grep -q "schon einmal gestartet" "$T/rel/status.txt"'
  pruefe "kein Anhalten, kein Start, kein Rückwegsatz" '! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe" && ! ls -d "$T"/app/.vor-* >/dev/null 2>&1'
  pruefe "ENDE ABGEBROCHEN_OHNE_AENDERUNG, VOR unverändert" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; vor_unveraendert; abschluss
fi
if fall "zurueck: ruecksprung.sh fehlt im Build: verweigert, nichts verändert (kein Gate, kein Start)" attrappe; then
  sed -i "s|image: centric-dp:$VORKURZ|image: centric-dp:$KN|" "$T/app/compose.override.yml"; echo false >"$T/mock/running"; rm -f "$T/build-neu/deploy/ruecksprung.sh"
  ARGS=(zurueck "$VORID"); aufruf env >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG, kein stop/up, Bildzeile NEU" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && ! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe" && grep -qx "    image: centric-dp:$KN" "$T/app/compose.override.yml"'; abschluss
fi
if fall "Prüfung des neuen Abbilds scheitert erst beim zweiten Aufruf (vor dem Anhalten): Abbruch ohne Änderung" attrappe; then
  printf '#!/bin/bash\nM="$AUSL_TEST_WURZEL/mock"; echo "ruecksprung $*" >>"$M/gate-aufrufe"\nart="${1#--pruefen=}"; n=$(grep -c "pruefen=$art " "$M/gate-aufrufe")\n[[ "$art" == ausliefern && $n -ge 2 ]] && exit 4\nexit 0\n' >"$T/build-neu/deploy/ruecksprung.sh"
  aufruf env >/dev/null; warten
  pruefe "Meldung Rücksprungschutz vor dem Wechsel" 'grep -q "das neue Abbild besteht die Prüfung vor der Auslieferung nicht" "$T"/rel/lauf-*.log'; abbruch_vorher; abschluss
fi

# ---- gemeinsame Marke und Sperre (alle Aufrufer), Reihenfolge Umbenennen, Marke, Phase wechsel, up
if fall "Marke aus früherer Auslieferung nennt das laufende Abbild: Lieferung läuft, Marke bekommt eine zweite Zeile" echt; then
  marke_schreiben "$VORID"; aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "zwei Zeilen, letzte nennt das neue Abbild" '[[ "$(wc -l <"$T/app/.neu-gestartet")" == 2 && "$(tail -n 1 "$T/app/.neu-gestartet")" == *" $DN vorlage" ]]'; abschluss
fi
if fall "Marke nennt ein neueres Abbild als das laufende: ausliefern verweigert, nichts angefasst" echt; then
  marke_schreiben "sha256:$(printf '2%.0s' {1..64})"; aufruf env >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG, nichts angehalten" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; nie_gestoppt; nie_gestartet; vor_unveraendert; abschluss
fi
if fall "Marke nicht eindeutig lesbar (Müll): ausliefern und zurueck verweigert" echt; then
  echo "kaputt" >"$T/app/.neu-gestartet"; aufruf env >/dev/null; warten
  pruefe "ausliefern abgebrochen, nichts angefasst" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]]'; nie_gestoppt
  ARGS=(zurueck "$VORID"); sed -i "s|image: centric-dp:$VORKURZ|image: centric-dp:$KN|" "$T/app/compose.override.yml"; echo false >"$T/mock/running"; : >"$T/mock/aufrufe"; aufruf env >/dev/null; warten
  pruefe "zurueck verweigert, kein up" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && ! grep -qE "compose.* (stop|up)" "$T/mock/aufrufe"'; abschluss
fi
if fall "Marke nicht schreibbar: das neue Abbild startet nicht, VOR läuft nach der Prüfung wieder" echt; then
  marke_schreiben "$VORID"; chmod 444 "$T/app/.neu-gestartet"; aufruf env >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG, Meldung" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "Marke neu-gestartet nicht schreibbar" "$T"/rel/lauf-*.log'
  pruefe "NEU nie gestartet, nur VOR einmal" '[[ "$(cat "$T/mock/up-images")" == "$VORID" ]]'
  pruefe "Marke unverändert (eine Zeile)" '[[ "$(wc -l <"$T/app/.neu-gestartet")" == 1 ]]'; vor_unveraendert; abschluss
fi
if fall "Umbenennen des Rückwegsatzes scheitert: das neue Abbild startet nicht, keine Marke" echt; then
  aufruf env FEHL_UMBENENNEN=1 >/dev/null; warten
  pruefe "ABGEBROCHEN_OHNE_AENDERUNG, Meldung" '[[ "$(ende)" == ABGEBROCHEN_OHNE_AENDERUNG ]] && grep -q "nicht als verbraucht umbenennbar" "$T"/rel/lauf-*.log'
  pruefe "NEU nie gestartet, keine Marke, Satz nicht umbenannt" '[[ "$(cat "$T/mock/up-images")" == "$VORID" && ! -e "$T/app/.neu-gestartet" ]] && ! ls -d "$T"/app/.vor-*.verbraucht >/dev/null 2>&1'; vor_unveraendert; abschluss
fi
if fall "Doppelstart: ein anderer Aufrufer hält die gemeinsame Sperre im Anwendungsverzeichnis" echt; then
  flock "$T/app/.deploy.lock" sleep 4 & sleep 0.4
  out=$(aufruf env)
  pruefe "zweiter Start abgewiesen, nichts angefasst" 'grep -q "läuft bereits" <<<"$out" && [[ "$(tail -1 <<<"$out")" == ABGEBROCHEN_OHNE_AENDERUNG ]] && [[ ! -s "$T/mock/aufrufe" ]]'
  wait; abschluss
fi
if fall "R0 nennt die Rückwegsätze, die nicht zurückgespielt werden" echt; then
  aufruf env FEHL_NEU_HEALTH=unhealthy >/dev/null; warten
  pruefe "Meldung listet den verbrauchten Satz" 'grep -q "NICHT zurückspielen" "$T"/rel/lauf-*.log && grep "NICHT zurückspielen" "$T"/rel/lauf-*.log | grep -q "\.vor-.*\.verbraucht"'; abschluss
fi

# ---- Aufrufschutz
if fall "Falscher oder fehlender Digest: Abbruch kurz, nichts gestartet" echt; then
  ARGS=(ausliefern "${DN:0:20}"); o1=$(aufruf env); ARGS=(ausliefern); o2=$(aufruf env); ARGS=(ausliefern "$VORID"); o3=$(aufruf env); ARGS=(ausliefern "${DN#sha256:}"); o4=$(aufruf env)
  pruefe "alle abgewiesen" '[[ "$(tail -1 <<<"$o1")" == ABGEBROCHEN_OHNE_AENDERUNG && "$(tail -1 <<<"$o2")" == ABGEBROCHEN_OHNE_AENDERUNG && "$(tail -1 <<<"$o3")" == ABGEBROCHEN_OHNE_AENDERUNG && "$(tail -1 <<<"$o4")" == ABGEBROCHEN_OHNE_AENDERUNG ]]'
  pruefe "nichts gestartet" '[[ ! -e "$T/rel/status.txt" ]] && [[ ! -s "$T/mock/aufrufe" ]]'; abschluss
fi


# ---- Kompatibilitätsnachweis der Löschschalter (Kreuzprobe VOR/NEU) und gesammelte Vorprüfung
if fall "Löschschalter gesetzt, Kompatibilität nachgewiesen: Vorprüfung ok, Lieferung ohne Abschaltung (ERFOLG), .env-Schalter unverändert" echt; then
  schalter_setzen CENTRIC_LOESCHBUCH CENTRIC_LOESCHWEG_KONTROLLIERT
  env_hash=$(sha256sum "$T/app/.env" | awk '{print $1}')
  env_rest_hash=$(grep -v '^IMAGE_DIGEST=' "$T/app/.env" | sha256sum)
  ARGS=(vorpruefen); out=$(aufruf env)
  pruefe "VORPRUEFUNG OK" '[[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG OK" ]]'
  pruefe "beide Schalter: zulässig, Kompatibilität nachgewiesen (nicht: nicht gesetzt)" 'grep -q "Schalter CENTRIC_LOESCHBUCH: GESETZT in:.*zulässig, Kompatibilität VOR/NEU nachgewiesen" <<<"$out" && grep -q "Schalter CENTRIC_LOESCHWEG_KONTROLLIERT: GESETZT in:.*zulässig, Kompatibilität VOR/NEU nachgewiesen" <<<"$out" && ! grep -q "MUSS AUS" <<<"$out"'
  pruefe "Kreuzprobe an beiden Abbildern: schreiben VOR/NEU, lesen VOR/NEU (Buch des anderen), echtes Buch VOR/NEU" 'for z in "schreiben vor" "schreiben neu" "lesen vor" "lesen neu" "echt vor" "echt neu"; do grep -q "^$z " "$T/mock/faehig-aufrufe" || exit 1; done'
  pruefe "Proben nur gegen centric-dp@<Bild-ID> (lokal, kein Registry-Name)" '! grep -qv " centric-dp@sha256:" "$T/mock/faehig-aufrufe"'
  pruefe "Proben abgeschottet (kein Netz, read-only, ohne Rechte, echtes Buch nur lesend gemountet, kein data-Mount)" '[[ ! -e "$T/mock/run-param-fehler" ]]'
  pruefe "Vorprüfung rein lesend (kein stop/up)" '! grep -qE "compose.* (stop|up) " "$T/mock/aufrufe"'
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG ohne vorherige Abschaltung" '[[ "$(ende)" == ERFOLG ]]'
  pruefe ".env außer IMAGE_DIGEST unverändert, Backup entspricht Ursprung (600), beide Schalter weiter gesetzt" '[[ "$(grep -v "^IMAGE_DIGEST=" "$T/app/.env" | sha256sum)" == "$env_rest_hash" ]] && grep -qx "IMAGE_DIGEST=$DN" "$T/app/.env" && [[ "$(stat -c %a "$T/app/.env")" == 600 ]] && b=$(ls "$T"/app/.env.vor-imagedigest-* 2>/dev/null | head -n 1) && [[ -n "$b" && "$(stat -c %a "$b")" == 600 && "$(sha256sum "$b" | awk "{print \$1}")" == "$env_hash" ]] && grep -qx "CENTRIC_LOESCHBUCH=true" "$T/app/.env" && grep -qx "CENTRIC_LOESCHWEG_KONTROLLIERT=true" "$T/app/.env"'
  pruefe "Nachweis steht im Protokoll, kein Geheimnis" 'grep -q "Kompatibilitätsnachweis VOR/NEU (Löschbuch): vollständig" "$T"/rel/lauf-*.log && ! grep -rq geheim "$T/rel"'
  pruefe "Sicherung, Probe, Marke, Rückwegsatz wie sonst" 'grep -q "Sicherung: rc=0" "$T"/rel/lauf-*.log && grep -q "Probe: rc=0" "$T"/rel/lauf-*.log && [[ -s "$T/app/.neu-gestartet" ]] && ls -d "$T"/app/.vor-*.verbraucht >/dev/null 2>&1'
  abschluss
fi

nachweis_fehlt() { # $1 Name $2 Abbild (vor|neu) $3 Teil des Grundes im Bericht $4.. Zeilen der Probe; erwartet: kein Nachweis mit genau diesem Grund, Abbruch ohne Änderung, beide Schalter genannt
  local name="$1" w="$2" grund="$3"; shift 3
  if fall "kein Nachweis ($name): Löschschalter bleiben Bedingung, Abbruch ohne Änderung, Bericht nennt die Schalter und den Grund" echt; then
    schalter_setzen CENTRIC_LOESCHBUCH CENTRIC_LOESCHWEG_KONTROLLIERT; faehig "$w" "$@"
    ARGS=(vorpruefen); out=$(aufruf env); rc=$?
    pruefe "VORPRUEFUNG FEHLER, Ausgang 1" '[[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG FEHLER" && $rc -eq 1 ]]'
    pruefe "Nachweis nicht erbracht, mit dem Grund dieser Stufe" 'grep -q "Kompatibilitätsnachweis VOR/NEU (Löschbuch): NICHT erbracht — .*$grund" <<<"$out"'
    pruefe "beide Schalter: MUSS AUS mit Grund" 'grep -q "Schalter CENTRIC_LOESCHBUCH: GESETZT in:.*MUSS AUS: Kompatibilität VOR/NEU nicht nachgewiesen" <<<"$out" && grep -q "Schalter CENTRIC_LOESCHWEG_KONTROLLIERT: GESETZT in:.*MUSS AUS: Kompatibilität VOR/NEU nicht nachgewiesen" <<<"$out"'
    pruefe "Zusammenfassung nennt die auszuschaltenden Schalter" 'grep -q "Vor dem Wechsel auszuschalten: CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_PLAN_NACHTRAG CENTRIC_LOESCHBUCH\|Vor dem Wechsel auszuschalten: CENTRIC_LOESCHWEG_KONTROLLIERT CENTRIC_LOESCHBUCH" <<<"$out" && grep -q "^[0-9:]* *Nicht erfüllte Voraussetzungen (1):" <<<"$out"'
    ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
    pruefe "ausliefern: Vorprüfung nicht bestanden" 'grep -q "Vorprüfung nicht bestanden" "$T"/rel/lauf-*.log'
    abbruch_vorher
    abschluss
  fi
}
nachweis_fehlt "VOR kennt die Sperrmenge planerRueckgaengig nicht" vor "Abbild VOR kann das Löschbuch von NEU nicht lesen" 'FA_OHNE="grund,plan,stamm,standort"'
nachweis_fehlt "VOR kennt die Art raum nicht (liest das Buch von NEU als beschädigt)" vor "Abbild VOR kann das Löschbuch von NEU nicht lesen" 'FA_ARTEN="konto,loeschlauf,person,planhistorie,rueckmeldung"'
nachweis_fehlt "VOR liest das Probebuch von NEU nicht" vor "Abbild VOR kann das Löschbuch von NEU nicht lesen" 'FA_LESEN=nein'
nachweis_fehlt "NEU liest das Probebuch von VOR nicht" neu "Abbild NEU kann das Löschbuch von VOR nicht lesen" 'FA_LESEN=nein'
nachweis_fehlt "NEU kennt eine Art mehr als VOR (VOR liest sie nicht)" neu "Abbild VOR kann das Löschbuch von NEU nicht lesen" 'FA_ARTEN="konto,loeschlauf,person,planhistorie,raum,rueckmeldung,zusatz"'
nachweis_fehlt "Probe im Abbild VOR scheitert technisch (Abbild ohne die Fähigkeiten, keine Ausgabe)" vor "Probe im Abbild VOR liefert keine auswertbare Antwort" 'FA_KAPUTT=1'
nachweis_fehlt "Probe im Abbild NEU scheitert technisch" neu "Probe im Abbild NEU liefert keine auswertbare Antwort" 'FA_KAPUTT=1'
nachweis_fehlt "VOR kann das echte Löschbuch der Ablage nicht lesen" vor "Abbild VOR liest das echte Löschbuch der Ablage nicht" 'FA_ECHT=nein'
nachweis_fehlt "NEU kann das echte Löschbuch der Ablage nicht lesen" neu "Abbild NEU liest das echte Löschbuch der Ablage nicht" 'FA_ECHT=nein'
nachweis_fehlt "VOR kennt beide Schalter nicht" vor "kennt keinen der beiden Löschschalter" 'FA_BUCH=nein' 'FA_WEG=nein'
nachweis_fehlt "Probe im Abbild VOR meldet einen Fehler beim Schreiben des Probebuchs" vor "Abbild VOR schreibt kein gültiges Probebuch" 'FA_SCHREIBEN_FEHLER=1'
nachweis_fehlt "Probe im Abbild NEU meldet einen Fehler beim Schreiben des Probebuchs" neu "Abbild NEU schreibt kein gültiges Probebuch" 'FA_SCHREIBEN_FEHLER=1'
nachweis_fehlt "Abbild VOR liefert kein Probebuch (Buchzeile fehlt)" vor "Abbild VOR schreibt kein gültiges Probebuch" 'FA_OHNEBUCH=1'
nachweis_fehlt "Abbild NEU liefert kein Probebuch (Buchzeile fehlt)" neu "Abbild NEU schreibt kein gültiges Probebuch" 'FA_OHNEBUCH=1'

if fall "Nachweis nur für einen Schalter: VOR kennt CENTRIC_LOESCHWEG_KONTROLLIERT nicht: nur dieser muss aus, der andere ist zulässig" echt; then
  schalter_setzen CENTRIC_LOESCHBUCH CENTRIC_LOESCHWEG_KONTROLLIERT; faehig vor 'FA_WEG=nein'
  ARGS=(vorpruefen); out=$(aufruf env)
  pruefe "CENTRIC_LOESCHBUCH zulässig" 'grep -q "Schalter CENTRIC_LOESCHBUCH: GESETZT in:.*zulässig, Kompatibilität VOR/NEU nachgewiesen" <<<"$out"'
  pruefe "CENTRIC_LOESCHWEG_KONTROLLIERT muss aus, Grund: ein Abbild kennt den Schalter nicht" 'grep -q "Schalter CENTRIC_LOESCHWEG_KONTROLLIERT: GESETZT in:.*MUSS AUS: Kompatibilität VOR/NEU nicht nachgewiesen: das Abbild VOR oder NEU kennt diesen Schalter nicht" <<<"$out"'
  pruefe "VORPRUEFUNG FEHLER" '[[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG FEHLER" ]]'
  abschluss
fi

if fall "Plan-Nachtrag bleibt Bedingung auch bei vollständigem Nachweis (kein Nachweisverfahren für ihn); Bericht nennt ihn neben den zulässigen Löschschaltern" echt; then
  schalter_setzen CENTRIC_LOESCHBUCH CENTRIC_PLAN_NACHTRAG
  ARGS=(vorpruefen); out=$(aufruf env)
  pruefe "Löschbuch zulässig" 'grep -q "Schalter CENTRIC_LOESCHBUCH: GESETZT in:.*zulässig, Kompatibilität VOR/NEU nachgewiesen" <<<"$out"'
  pruefe "Plan-Nachtrag: MUSS AUS (kein Nachweis für diesen Schalter)" 'grep -q "Schalter CENTRIC_PLAN_NACHTRAG: GESETZT in:.*MUSS AUS: für diesen Schalter gibt es keinen Nachweis" <<<"$out"'
  pruefe "Zusammenfassung: nur CENTRIC_PLAN_NACHTRAG auszuschalten" 'grep -q "Vor dem Wechsel auszuschalten: CENTRIC_PLAN_NACHTRAG (" <<<"$out" && [[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG FEHLER" ]]'
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  abbruch_vorher
  abschluss
fi

if fall "Nur Plan-Nachtrag gesetzt: keine Probe an den Abbildern (der Nachweis läuft nur bei gesetztem Löschschalter)" echt; then
  schalter_setzen CENTRIC_PLAN_NACHTRAG
  ARGS=(vorpruefen); out=$(aufruf env)
  pruefe "MUSS AUS ohne Probe" 'grep -q "Schalter CENTRIC_PLAN_NACHTRAG: GESETZT in:.*MUSS AUS" <<<"$out" && [[ ! -e "$T/mock/faehig-aufrufe" ]] && ! grep -q "Kompatibilitätsnachweis VOR/NEU" <<<"$out"'
  abschluss
fi

if fall "Gesammelte Vorprüfung: mehrere Mängel auf einmal (Härtung NEU und VOR mit unbekanntem Namen, kein Nachweis, Plan-Nachtrag, Rücksprungschutz): EIN Bericht, rein lesend, kein Abbruch beim ersten" attrappe; then
  schalter_setzen CENTRIC_LOESCHBUCH CENTRIC_PLAN_NACHTRAG; faehig vor 'FA_KAPUTT=1'; echo 1 >"$T/mock/gate-rc-ausliefern"
  vorher=$(cd "$T" && find . -path ./mock -prune -o -printf '%p %s %T@\n' | sort | sha256sum)
  ARGS=(vorpruefen); out=$(aufruf env FEHL_HAERTUNG_TROCKEN=neu,vor); rc=$?
  pruefe "VORPRUEFUNG FEHLER, Ausgang 1" '[[ "$(tail -1 <<<"$out")" == "VORPRUEFUNG FEHLER" && $rc -eq 1 ]]'
  pruefe "Härtung NEU und VOR: je FEHLER mit den Namen der Abweichung (Namen, keine Werte)" 'grep -q "FEHLER  Härtung config (trocken, NEU-Prüfer" <<<"$out" && grep -q "FEHLER  Härtung config (trocken, VOR-Prüfer" <<<"$out" && grep -q "ABWEICHUNG  Umgebung — unerwartete Namen: CENTRIC_UNBEKANNT_neu" <<<"$out" && grep -q "ABWEICHUNG  Umgebung — unerwartete Namen: CENTRIC_UNBEKANNT_vor" <<<"$out"'
  pruefe "Rücksprungschutz-Verweigerung und Nachweis und Schalter im selben Bericht" 'grep -q "FEHLER  Rücksprungschutz: Bild NEU besteht die Prüfung vor der Auslieferung" <<<"$out" && grep -q "Kompatibilitätsnachweis VOR/NEU (Löschbuch): NICHT erbracht" <<<"$out" && grep -q "Schalter CENTRIC_LOESCHBUCH: GESETZT in:.*MUSS AUS" <<<"$out" && grep -q "Schalter CENTRIC_PLAN_NACHTRAG: GESETZT in:.*MUSS AUS" <<<"$out"'
  pruefe "alle Prüfungen nach dem ersten Fehler liefen weiter (Platz, Sicherung/Probe, Sperre, Sicherungskonfiguration, Marke)" 'grep -q "ok      Platz:" <<<"$out" && grep -q "ok      Keine laufende Sicherung/Probe (24/7-Freigabe § 3)" <<<"$out" && grep -q "ok      kein laufender Auslieferungslauf" <<<"$out" && grep -q "ok      Sicherungskonfiguration CENTRIC_PROD_IMAGE" <<<"$out" && grep -q "ok      Marke neu-gestartet" <<<"$out"'
  pruefe "Liste aller nicht erfüllten Voraussetzungen (4) und der auszuschaltenden Schalter" 'grep -q "Nicht erfüllte Voraussetzungen (4):" <<<"$out" && grep -q "  1\. " <<<"$out" && grep -q "  4\. " <<<"$out" && grep -q "Vor dem Wechsel auszuschalten: CENTRIC_PLAN_NACHTRAG CENTRIC_LOESCHBUCH" <<<"$out" && grep -q "Vorprüfung: 4 Fehler" <<<"$out"'
  pruefe "nichts verändert (rein lesend), kein stop/up" '[[ "$(cd "$T" && find . -path ./mock -prune -o -printf "%p %s %T@\n" | sort | sha256sum)" == "$vorher" ]] && ! grep -qE "compose.* (stop|up) " "$T/mock/aufrufe"'
  abschluss
fi

if fall "Härtung nur im Trockenlauf des bisherigen Stands mit unbekanntem Namen: die Lieferung beginnt nicht (keine Konfigurationsänderung vorher)" echt; then
  ARGS=(ausliefern "$DN"); aufruf env FEHL_HAERTUNG_TROCKEN=vor >/dev/null; warten
  pruefe "Vorprüfung nennt den Namen, kein Eingriff" 'grep -q "ABWEICHUNG  Umgebung — unerwartete Namen: CENTRIC_UNBEKANNT_vor" "$T"/rel/lauf-*.log'
  abbruch_vorher
  abschluss
fi

if fall "24/7-Freigabe (§ 3): keine pauschale Uhrzeitsperre, aber echte Sperre bei aktivem Lock oder laufendem Sicherungsprozess" echt; then
  JETZT=$(date -u -d "2026-12-03 02:35" +%s)
  ARGS=(vorpruefen); out=$(aufruf env); rc=$?
  pruefe "02:35 UTC ohne laufende Sicherung/Lock: VORPRUEFUNG OK" '[[ $rc -eq 0 ]] && grep -q "ok      Keine laufende Sicherung/Probe (24/7-Freigabe § 3)" <<<"$out"'
  JETZT=$(date -u -d "2026-12-03 04:10" +%s)
  ARGS=(vorpruefen); out=$(aufruf env); rc=$?
  pruefe "03. 04:10 UTC ohne laufende Sicherung/Lock: VORPRUEFUNG OK" '[[ $rc -eq 0 ]] && grep -q "ok      Keine laufende Sicherung/Probe (24/7-Freigabe § 3)" <<<"$out"'
  for lf in lauf.lock sicherung.lock widerrufbuch.lock; do
    lp="$T/status/$lf"; : >"$lp"
    ( exec 7>>"$lp" && flock -x 7 && exec /bin/sleep 30 ) &
    lpid=$!
    for _ in $(seq 1 50); do flock -n "$lp" true 2>/dev/null || break; /bin/sleep 0.05; done
    ARGS=(vorpruefen); out=$(aufruf env); rc=$?
    kill "$lpid" 2>/dev/null || true; wait "$lpid" 2>/dev/null || true
    pruefe "aktiver Lock $lf blockiert vorpruefen fail-closed" '[[ $rc -eq 1 ]] && grep -q "FEHLER  Laufende Sicherung/Probe oder aktiver Lock.*Lock $lf" <<<"$out"'
  done
  cat >"$T/mock/sicherung-ausser-haus.sh" <<'EOF'
#!/bin/bash
cpid=""
trap '[ -n "$cpid" ] && kill "$cpid" 2>/dev/null; exit 0' TERM
/bin/sleep 30 &
cpid=$!
wait "$cpid"
EOF
  chmod +x "$T/mock/sicherung-ausser-haus.sh"
  bash "$T/mock/sicherung-ausser-haus.sh" &
  ppid_test=$!
  for _ in $(seq 1 20); do grep -qs 'sicherung-ausser-haus\.sh' "/proc/$ppid_test/cmdline" && break; /bin/sleep 0.05; done
  ARGS=(vorpruefen); out=$(aufruf env); rc=$?
  kill "$ppid_test" 2>/dev/null || true; wait "$ppid_test" 2>/dev/null || true
  pruefe "laufender Prozess sicherung-ausser-haus.sh blockiert vorpruefen fail-closed" '[[ $rc -eq 1 ]] && grep -q "FEHLER  Laufende Sicherung/Probe oder aktiver Lock.*Prozess sicherung-ausser-haus.sh" <<<"$out"'
  abschluss
fi

# ---- IMAGE_DIGEST in .env: kein Schlüssel = Hinweis + no-op, doppelt = fail-closed
if fall "IMAGE_DIGEST fehlt in .env: kein neues Feld, kein Backup, Hinweis (ERFOLG)" echt; then
  printf 'CENTRIC_PFEFFER=geheim\n' >"$T/app/.env"; chmod 600 "$T/app/.env"
  env_hash=$(sha256sum "$T/app/.env" | awk '{print $1}')
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe ".env unverändert, kein Backup, kein IMAGE_DIGEST ergänzt, Hinweis im Protokoll, kein Geheimnis" '[[ "$(sha256sum "$T/app/.env" | awk "{print \$1}")" == "$env_hash" ]] && ! grep -q "IMAGE_DIGEST=" "$T/app/.env" && ! ls "$T"/app/.env.vor-imagedigest-* >/dev/null 2>&1 && grep -q "Hinweis: IMAGE_DIGEST fehlt in .env" "$T"/rel/lauf-*.log && ! grep -rq geheim "$T/rel"'
  abschluss
fi

if fall "IMAGE_DIGEST auskommentiert in .env: Hinweis ohne Änderung, kein Backup, kein Geheimnis (ERFOLG)" echt; then
  printf 'CENTRIC_PFEFFER=geheim\n# IMAGE_DIGEST=sha256:0\n' >"$T/app/.env"; chmod 600 "$T/app/.env"
  env_hash=$(sha256sum "$T/app/.env" | awk '{print $1}')
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe ".env unverändert, kein Backup, Hinweis auskommentiert im Protokoll, kein Geheimnis" '[[ "$(sha256sum "$T/app/.env" | awk "{print \$1}")" == "$env_hash" ]] && grep -qx "# IMAGE_DIGEST=sha256:0" "$T/app/.env" && ! ls "$T"/app/.env.vor-imagedigest-* >/dev/null 2>&1 && grep -q "Hinweis: IMAGE_DIGEST ist in .env auskommentiert" "$T"/rel/lauf-*.log && ! grep -rq geheim "$T/rel"'
  abschluss
fi

if fall "IMAGE_DIGEST doppelt in .env: fail-closed in phase nachher, .env unverändert, kein Geheimnis" echt; then
  printf 'CENTRIC_PFEFFER=geheim\nIMAGE_DIGEST=sha256:0\nIMAGE_DIGEST=sha256:1\n' >"$T/app/.env"; chmod 600 "$T/app/.env"
  env_hash=$(sha256sum "$T/app/.env" | awk '{print $1}')
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG (IMAGE_DIGEST nicht umstellbar)" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && grep -q "IMAGE_DIGEST in .env nicht auf NEU umstellbar" "$T/rel/status.txt"'
  pruefe ".env unverändert, kein Backup, kein Geheimnis im Protokoll" '[[ "$(sha256sum "$T/app/.env" | awk "{print \$1}")" == "$env_hash" ]] && ! ls "$T"/app/.env.vor-imagedigest-* >/dev/null 2>&1 && ! grep -rq geheim "$T/rel"'
  abschluss
fi

# ---- widerrufbuch.env neben SICH_ENV: atomar auf NEU mit Backup 600, doppelt/Symlink = fail-closed ohne Split-Brain
if fall "widerrufbuch.env vorhanden: CENTRIC_PROD_IMAGE auf NEU nachgezogen, Backup 600, kein Geheimnis" echt; then
  printf 'RESTIC_PASSWORD_FILE=/geheim/pw\nCENTRIC_PROD_IMAGE=centric-dp@%s\n' "$DV" >"$T/widerrufbuch.env"; chmod 600 "$T/widerrufbuch.env"
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE ERFOLG" '[[ "$(ende)" == ERFOLG ]]'
  pruefe "widerrufbuch.env = NEU (600), Backup (600), kein Geheimnis im Protokoll" '[[ "$(stat -c %a "$T/widerrufbuch.env")" == 600 ]] && grep -Fqx "CENTRIC_PROD_IMAGE=centric-dp@$DN" "$T/widerrufbuch.env" && [[ "$(grep -c "^CENTRIC_PROD_IMAGE=" "$T/widerrufbuch.env")" == 1 ]] && ls "$T"/widerrufbuch.env.vor-prodimage-* >/dev/null 2>&1 && [[ "$(stat -c %a "$T"/widerrufbuch.env.vor-prodimage-*)" == 600 ]] && ! grep -rq geheim "$T/rel"'
  abschluss
fi

if fall "widerrufbuch.env doppelt: fail-closed in phase nachher, BEIDE Dateien unverändert, kein Backup" echt; then
  printf 'CENTRIC_PROD_IMAGE=centric-dp@%s\nCENTRIC_PROD_IMAGE=centric-dp@%s\n' "$DV" "$DV" >"$T/widerrufbuch.env"; chmod 600 "$T/widerrufbuch.env"
  wb_hash=$(sha256sum "$T/widerrufbuch.env" | awk '{print $1}')
  sich_hash=$(sha256sum "$T/sich-env" | awk '{print $1}')
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && grep -q "CENTRIC_PROD_IMAGE nicht auf NEU umstellbar" "$T/rel/status.txt"'
  pruefe "widerrufbuch.env UND sich-env unverändert, kein Backup" '[[ "$(sha256sum "$T/widerrufbuch.env" | awk "{print \$1}")" == "$wb_hash" ]] && [[ "$(sha256sum "$T/sich-env" | awk "{print \$1}")" == "$sich_hash" ]] && ! ls "$T"/widerrufbuch.env.vor-prodimage-* >/dev/null 2>&1'
  abschluss
fi

if fall "widerrufbuch.env als Symlink: fail-closed in phase nachher, Ziel UND sich-env unverändert" echt; then
  printf 'CENTRIC_PROD_IMAGE=centric-dp@%s\n' "$DV" >"$T/wb-ziel"; chmod 600 "$T/wb-ziel"
  ln -s "$T/wb-ziel" "$T/widerrufbuch.env"
  sich_hash=$(sha256sum "$T/sich-env" | awk '{print $1}')
  ARGS=(ausliefern "$DN"); aufruf env >/dev/null; warten
  pruefe "ENDE HANDLUNG_NOETIG, Symlink-Ziel UND sich-env unverändert" '[[ "$(ende)" == HANDLUNG_NOETIG ]] && grep -Fqx "CENTRIC_PROD_IMAGE=centric-dp@$DV" "$T/wb-ziel" && [[ "$(sha256sum "$T/sich-env" | awk "{print \$1}")" == "$sich_hash" ]] && ! ls "$T"/widerrufbuch.env.vor-prodimage-* >/dev/null 2>&1'
  abschluss
fi

# ---- Generator
if fall "Generator: abgelehnte und fehlerhafte Aufrufe" echt; then
  E="$T/gen2"; mkdir "$E"
  g() { bash "$HIER/erzeugen.sh" "$@" --ausgabe "$E" >/dev/null 2>&1; }
  pruefe "neues Abbild aus der Sperrtabelle (Bild-ID) abgelehnt, Ausgang 3" '! g --neu-digest "$GESPERRT_ID" --neu-rev "$RN" --vor-digest "$DV" --vor-rev "$RV"; bash "$HIER/erzeugen.sh" --neu-digest "$GESPERRT_ID" --neu-rev "$RN" --vor-digest "$DV" --vor-rev "$RV" --ausgabe "$E" >/dev/null 2>&1; [[ $? -eq 3 ]]'
  pruefe "neues Abbild aus der Sperrtabelle (Commit) abgelehnt" '! g --neu-digest "$DN" --neu-rev "$GESPERRT_COMMIT" --vor-digest "$DV" --vor-rev "$RV"'
  pruefe "NEU gleich VOR abgelehnt" '! g --neu-digest "$DN" --neu-rev "$RN" --vor-digest "$DN" --vor-rev "$RV"'
  pruefe "Platzhalter/Format abgelehnt" '! g --neu-digest sha256:abc --neu-rev "$RN" --vor-digest "$DV" --vor-rev "$RV" && ! g --neu-digest "$DN" --neu-rev xyz --vor-digest "$DV" --vor-rev "$RV"'
  pruefe "nichts geschrieben" '[[ -z "$(ls -A "$E")" ]]'
  pruefe "gültiger Aufruf: Skript Modus 700, Prüfsumme, kein Platzhalter" 'g --neu-digest "$DN" --neu-rev "$RN" --vor-digest "$DV" --vor-rev "$RV" && [[ "$(stat -c %a "$E/ausliefern-$KN.sh")" == 700 ]] && ! grep -q "@[A-Z_]*@" "$E/ausliefern-$KN.sh" && (cd "$E" && sha256sum -c "ausliefern-$KN.sh.sha256" >/dev/null)'
  pruefe "zweiter Aufruf überschreibt nichts" '! g --neu-digest "$DN" --neu-rev "$RN" --vor-digest "$DV" --vor-rev "$RV"'
  abschluss
fi

echo
echo "Fälle: $GEPRUEFT, bestanden: $BESTANDEN, gescheitert: $GESCHEITERT"
[[ $GESCHEITERT -eq 0 && $GEPRUEFT -gt 0 ]] && echo "ALLE FAELLE BESTANDEN ($BESTANDEN)" && exit 0
exit 1
