#!/usr/bin/env bash
# =====================================================================
#  deploy.sh — ein freigegebenes Bild per Digest ausliefern (WP-31)
#
#  Aufruf (auf dem VPS, als der Benutzer, dem /opt/apps/centric-dienstplanung
#  gehört — admin, uid 1000 —, ohne sudo):
#
#    ./deploy.sh sha256:<64 hex> [--trocken] [--bei-fehler=r0|ruecksprung]
#                                [--ohne-label]
#    ./deploy.sh --ssh      Forced Command: liest SSH_ORIGINAL_COMMAND,
#                           erlaubt ist genau „deploy sha256:<64 hex>
#                           [--trocken] [--bei-fehler=r0|ruecksprung]“
#
#  Ablauf — bricht beim ersten Fehler ab:
#    1. Liste, Sperre, Status (aktiv/vorherig), Endprüfungs-Digest (endpruefung.digest,
#       GATE-DEPLOY-DIGEST, fail-closed) — ohne Docker, ohne Pull; dazu die eingebaute Sperre für
#       Rücksprungziele (ruecksprung.sh --pruefen=vorab)
#    2. docker pull NUR dieses Digests (fehlt es lokal), dann
#       digest-pruefen.sh (Liste, Sperre, Bild-ID, Revision-Label)
#   2c. Rücksprungschutz (K3, 15.12.2026): Vor jeder Handlung am Bestand prüft ruecksprung.sh --pruefen=ausliefern, dass das Ziel
#       den P0-Schutz des Widerrufstands trägt oder dass data/ und zustand/ keine Spur eines neueren Stands zeigen und eindeutig lesbar
#       sind. Sonst Exit 3, nichts verändert. Ein Abbild mit P0-Schutz (jede reguläre Erstinstallation, Wiederherstellung und jeder
#       Folgestand) wird dadurch nie aufgehalten. Gilt auch für --trocken und --bei-fehler=ruecksprung; für den Neustart des
#       bisherigen Stands nach einem Fehler vor dem Wechsel gilt dieselbe Prüfung auf Spuren und Zustand (ohne Namenssperre).
#    3. Vorprüfung: CENTRIC_VERTRAUTE_PROXYS muss in der .env gesetzt sein
#       (Auflage B1, immer — schon in Schritt 1); zusätzlich wird vermerkt,
#       ob das Bild die Liste kennt. Sonst Abbruch vor jedem Wechsel.
#   3b. Platz: im Sicherungsverzeichnis mindestens 2 × Daten frei
#   3c. Härtung (W88, F14e): aufgelöste Compose-Konfiguration gegen haertung-soll.json
#       (haertung-pruefen.sh config) — bei Abweichung Abbruch vor jedem Wechsel
#    4. alten Container anhalten (compose stop), Ablage sichern
#       (werkzeug/ablage-sicherung.mjs im neuen Bild, Daten read-only, kein
#       Netz) und die Sicherung prüfen; ältere Sicherungen über
#       CENTRIC_DEPLOY_BEHALTEN hinaus entfernen (die neue bleibt immer)
#    5. .env kopieren (.env.vor-deploy-<UTC>), NUR IMAGE_DIGEST ändern
#       Scheitert 4 oder 5 (auch unerwartet, ERR-Trap): den bisherigen Stand
#       NUR wieder starten, wenn er digest-pruefen.sh besteht — sonst R0.
#       Exit 1, nichts gewechselt.
#    6. docker compose up -d --pull never <dienst>
#    7. warten auf healthy (CENTRIC_WARTEZEIT, mindestens 90 s — die
#       Prozesssperre übernimmt nach hartem Abbruch erst nach bis zu ~50 s),
#       laufende Bild-ID = Ziel
#    8. anmeldefreier Smoke im Container (deploy-smoke.mjs)
#    9. Log ohne „WARNUNG: Anfrage mit X-Forwarded-For“
#   10. Daten-Manifestabgleich gegen die Sicherung aus 4, ohne Spur und
#       Takt (deploy-abgleich.mjs --start): nach dem Start geänderte Dateien
#       sind eine Warnung, alles andere Abweichende ein Fehler
#   11. Protokoll betrieb-protokoll.log
#
#  Fehler ab Schritt 5: Standard R0 (abschalten.sh). Rücksprung
#  (ruecksprung.sh) nur mit --bei-fehler=ruecksprung, und nur wenn das Ziel
#  „vorherig“ ist, nicht gesperrt und nicht das eben gescheiterte Bild, und
#  das neue Bild noch nichts in die Ablage geschrieben hat; scheitert auch
#  er, R0. Unerwartete Fehler fängt ein ERR-Trap je nach Phase ab.
#
#  Nur eine Auslieferung zugleich: flock auf $CENTRIC_VERZ/.deploy.lock.
#
#  --trocken   prüft 1–3 (ohne Pull; fehlt das Bild lokal, entfallen 2b/3) und
#              die Härtung der aufgelösten Konfiguration (3c, nur lesend, W96)
#              und zeigt den Plan. Ändert nichts: kein Pull, kein Stop, keine
#              .env, kein Protokoll. Einzige Docker-Aufrufe: info, image inspect
#              und die lesende Probe „kennt das Bild die Proxy-Liste?“ (run --network none grep).
#
#  Umgebung (Vorgaben für den VPS):
#    CENTRIC_VERZ, CENTRIC_FREIGABEN, CENTRIC_BILD_REPO, CENTRIC_DIENST,
#    CENTRIC_PROTOKOLL, CENTRIC_ENDPRUEFUNG_DIGEST   wie freigabe-lib.sh
#    CENTRIC_DATEN_PFAD    ($CENTRIC_VERZ/data)
#    CENTRIC_DEPLOY_SICHERUNGEN  ($CENTRIC_VERZ/deploy-sicherungen)
#    CENTRIC_ZUSTAND_PFAD  ($CENTRIC_VERZ/zustand) Schlüsselepoche, nie sichern
#    CENTRIC_WARTEZEIT     (150, mindestens 90)   CENTRIC_TAKT (2)
#    CENTRIC_DEPLOY_BEHALTEN  (5) vollständige Sicherungen, die bleiben
#    CENTRIC_DEPLOY_HOECHSTALTER_TAGE  (leer = aus; W13 D-2) hartes Alter in Tagen: ältere
#                             vollständige Sicherungen fallen, auch unter den BEHALTEN neuesten; die
#                             geschützte erst nach einem erfolgreichen Lauf (M-1); die dieses Laufs bleibt
#    CENTRIC_KOPIEN_SCHLUESSEL  (leer) gesetzt: die vorige .env nur verschlüsselt als
#                          .env.vor-deploy-<UTC>.tar.gpg (S-6, sicherung/kopien-verschluesseln.sh,
#                          Werkzeug abweichend: CENTRIC_KOPIEN_WERKZEUG); leer: Klartext-Kopie wie bisher
#
#  Rückgabe: 0 ausgeliefert (oder Trockenlauf in Ordnung) · 1 fehlgeschlagen,
#  R0 bzw. Rücksprung erfolgt · 2 Aufruf · 3 gesperrt · 4 nicht freigegeben,
#  Konfiguration, Vorprüfung · 5 Bild nicht zu beschaffen · 7 Docker
#  · 8 fehlgeschlagen UND R0 nicht sicher erreicht
# =====================================================================
set -euo pipefail

# shellcheck source=deploy/freigabe-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/freigabe-lib.sh"

WARTEZEIT="${CENTRIC_WARTEZEIT:-150}"
TAKT="${CENTRIC_TAKT:-2}"
DATEN_PFAD="${CENTRIC_DATEN_PFAD:-$CENTRIC_VERZ/data}"
SICHERUNGEN="${CENTRIC_DEPLOY_SICHERUNGEN:-$CENTRIC_VERZ/deploy-sicherungen}"
ZUSTAND_PFAD="${CENTRIC_ZUSTAND_PFAD:-$CENTRIC_VERZ/zustand}"
SMOKE="$FREIGABE_SKRIPT_VERZ/deploy-smoke.mjs"
ABGLEICH="$FREIGABE_SKRIPT_VERZ/deploy-abgleich.mjs"
RUECKSPRUNG="$FREIGABE_SKRIPT_VERZ/ruecksprung.sh"
XFF_WARNUNG="WARNUNG: Anfrage mit X-Forwarded-For"

nutzung() {
  printf 'Aufruf: %s sha256:<64 hex> [--trocken] [--bei-fehler=r0|ruecksprung] [--ohne-label]\n' "$(basename "$0")" >&2
  printf '        %s --ssh   (Forced Command; SSH_ORIGINAL_COMMAND="deploy sha256:<64 hex> [...]")\n' "$(basename "$0")" >&2
}

# --- Aufruf --------------------------------------------------------------
args=("$@")
if [[ "${1:-}" == "--ssh" ]]; then
  (($# == 1)) || { fehler "--ssh nimmt keine weiteren Argumente"; exit 2; }
  befehl="${SSH_ORIGINAL_COMMAND:-}"
  # Nur genau diese Form; keine Shell-Zeichen, keine weiteren Wörter.
  if [[ ! "$befehl" =~ ^deploy\ sha256:[0-9a-f]{64}(\ --trocken)?(\ --bei-fehler=(r0|ruecksprung))?(\ --trocken)?$ ]]; then
    fehler "Forced Command: nicht erlaubter Befehl: '${befehl:0:200}'"
    exit 2
  fi
  read -r -a args <<<"${befehl#deploy }"
fi

digest="" trocken=0 bei_fehler="r0"
pruef_args=()
for arg in "${args[@]}"; do
  case "$arg" in
    --trocken) trocken=1 ;;
    --bei-fehler=r0) bei_fehler="r0" ;;
    --bei-fehler=ruecksprung) bei_fehler="ruecksprung" ;;
    --ohne-label) pruef_args+=(--ohne-label) ;;
    -h | --hilfe) sed -n '2,81p' "$0"; exit 0 ;;
    -*) fehler "unbekannter Schalter: $arg"; nutzung; exit 2 ;;
    *)
      [[ -z "$digest" ]] || { fehler "nur ein Digest erlaubt"; nutzung; exit 2; }
      digest="$arg" ;;
  esac
done
[[ -n "$digest" ]] || { fehler "kein Digest angegeben"; nutzung; exit 2; }
if ! digest_format_ok "$digest"; then
  fehler "'$digest' ist kein Digest (sha256: + 64 Hex). Tags und latest sind nicht zulässig."
  exit 2
fi
if [[ ! "$WARTEZEIT" =~ ^[0-9]+$ ]] || ((WARTEZEIT < 90)); then
  fehler "CENTRIC_WARTEZEIT=$WARTEZEIT — mindestens 90 s (Übernahme der Prozesssperre nach hartem Abbruch bis ~50 s)."
  exit 2
fi
if [[ -n "${IMAGE_DIGEST+x}" ]]; then
  fehler "IMAGE_DIGEST ist in der Shell gesetzt (${IMAGE_DIGEST:-leer}) und ginge der .env vor. Erst 'unset IMAGE_DIGEST'."
  exit 4
fi

ref="$CENTRIC_BILD_REPO@$digest"
envdatei="$CENTRIC_VERZ/.env"

abbruch() { # vor jedem Wechsel: nichts angefasst
  local code="$1"; shift
  fehler "Auslieferung ABGEBROCHEN (nichts verändert): $*"
  ((trocken)) || protokoll "abgebrochen digest=$digest: $*"
  exit "$code"
}

# --- Nur eine Auslieferung zugleich (N1) --------------------------------
# flock auf eine Sperrdatei neben compose.yml. Der Trockenlauf ändert nichts
# und braucht sie nicht. Ohne flock wird nicht ausgeliefert — außer in den
# Prüfungen unter Windows (CENTRIC_OHNE_FLOCK=1).
if ((!trocken)); then
  deploy_sperre_nehmen 4 nein || exit $?
fi

# --- 1. Liste, Sperre, Status, Endprüfungs-Digest -----------------------
freigaben_pruefen || abbruch 4 "Freigabeliste $CENTRIC_FREIGABEN ist fehlerhaft"
if grund="$(gesperrt_grund "$digest")"; then abbruch 3 "Digest ist GESPERRT: $grund"; fi
eintrag="$(eintrag_zu_digest "$digest")" || abbruch 4 "Digest steht nicht in $CENTRIC_FREIGABEN"
IFS=$'\t' read -r _ commit _ _ status _ <<<"$eintrag"
[[ "$status" == "aktiv" || "$status" == "vorherig" ]] ||
  abbruch 4 "Digest hat Status '$status' — ausgeliefert werden nur aktiv oder vorherig"
# GATE-DEPLOY-DIGEST: ausgeliefert wird nur der exakt in endpruefung.digest gebundene Digest (fail-closed).
end_rc=0
endpruefung_digest_pruefen "$digest" || end_rc=$?
((end_rc == 0)) || abbruch "$end_rc" "Digest ist nicht durch den Endprüfungs-Digest (${CENTRIC_ENDPRUEFUNG_DIGEST:-<leer>}) gebunden"
[[ -f "$envdatei" ]] || abbruch 4 "$envdatei fehlt"
if grep -Eq '^[[:space:]]*(export[[:space:]]+)?IMAGE_TAG=' "$envdatei"; then
  abbruch 4 "$envdatei enthält noch IMAGE_TAG (Migration: BEREITSTELLUNG.md 3.3)"
fi
[[ -f "$SMOKE" && -f "$ABGLEICH" ]] || abbruch 4 "deploy-smoke.mjs oder deploy-abgleich.mjs fehlt neben deploy.sh"
# K3: die Prüfung vor der Auslieferung steckt in ruecksprung.sh (eine Quelle, kein zweites Exemplar). Fehlt das Skript oder endet der
# Aufruf anders als mit 0, wird nicht ausgeliefert.
[[ -f "$RUECKSPRUNG" ]] || abbruch 4 "ruecksprung.sh fehlt neben deploy.sh (Prüfung vor der Auslieferung)"
"$RUECKSPRUNG" --pruefen=vorab "$digest" || abbruch 3 "Ziel ist als Rücksprungziel gesperrt oder die Prüfung nicht möglich (siehe oben)"
[[ -d "$DATEN_PFAD" ]] || abbruch 4 "Datenverzeichnis $DATEN_PFAD fehlt"
pfeffer="$(env_wert "$envdatei" CENTRIC_PFEFFER)"
# B1 (Review WP-32b): ohne Vertrauensliste nie wechseln — auch wenn das Bild
# sie (noch) nicht kennt. Ein Bild mit WP-32b zählte hinter Caddy sonst alle
# Nutzer unter einer Herkunft; ein älteres Bild ignoriert die Variable.
[[ -n "$(env_wert "$envdatei" CENTRIC_VERTRAUTE_PROXYS)" ]] ||
  abbruch 4 "CENTRIC_VERTRAUTE_PROXYS ist in $envdatei leer. Nur Caddys feste Adresse im Netz proxy eintragen (docs/CADDY-UND-XFF.md, Abschnitt 7) — sonst teilten sich alle Nutzer eine Herkunft und einen Bremszähler."
[[ -n "$pfeffer" ]] || abbruch 4 "CENTRIC_PFEFFER fehlt in $envdatei — Sicherung nicht gegenprüfbar"

# Kritisch-Schwellen für den Platz nach der Sicherung — dieselben wie /gesund
# (server/lib/gesund.mjs), dort dezimal erlaubt, hier ebenso (WP-05b R3).
# Ungültig gesetzt: Abbruch vor jedem Wechsel statt stillem Rückfall.
krit_pz="$(env_wert "$envdatei" CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT)"
krit_mb="$(env_wert "$envdatei" CENTRIC_GESUND_PLATZ_KRITISCH_MB)"
[[ -z "$krit_pz" || "$krit_pz" =~ ^[0-9]+([.][0-9]+)?$ ]] ||
  abbruch 4 "CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT=$krit_pz in $envdatei ist keine Zahl"
[[ -z "$krit_mb" || "$krit_mb" =~ ^[0-9]+([.][0-9]+)?$ ]] ||
  abbruch 4 "CENTRIC_GESUND_PLATZ_KRITISCH_MB=$krit_mb in $envdatei ist keine Zahl"
krit_pz="${krit_pz:-3}"
krit_mb="${krit_mb:-200}"

# --- 2. Docker, Pull nur dieses Digests, digest-pruefen ------------------
docker_erreichbar || abbruch 7 "Docker antwortet nicht (docker info)"
bild_da=1
if [[ -z "$(bild_id "$ref")" ]]; then
  if ((trocken)); then
    bild_da=0
    hinweis "Bild liegt lokal nicht vor — würde geholt: docker pull $ref"
  else
    hinweis "Hole genau dieses Bild: docker pull $ref"
    docker pull "$ref" >/dev/null || abbruch 5 "docker pull $ref scheiterte"
    [[ -n "$(bild_id "$ref")" ]] || abbruch 5 "nach dem Pull liegt $ref nicht vor"
  fi
fi
if ((bild_da)); then
  "$FREIGABE_SKRIPT_VERZ/digest-pruefen.sh" "$digest" "${pruef_args[@]}" ||
    abbruch 3 "digest-pruefen.sh lehnt $digest ab (siehe oben)"
  soll_id="$(bild_id "$ref")"
fi

# --- 2c. Rücksprungschutz des Ziels (K3) ----------------------------------
# Vor dem Anlegen von Verzeichnissen, dem Anhalten, der Sicherung und der .env. Ein Ziel vor dem Rücksprungschutz wird nur bei sauberem,
# eindeutig lesbarem Zustand ausgeliefert; bei Spuren oder Unklarheit Exit 3. Ein Ziel mit P0-Schutz wird nie aufgehalten.
"$RUECKSPRUNG" --pruefen=ausliefern "$digest" ||
  abbruch 3 "Rücksprungschutz: Ziel vor dem Rücksprungschutz bei Spuren oder unklarem Zustand wird nicht ausgeliefert (siehe oben)"

# --- 3. Vorprüfung: kennt das Bild die Vertrauensliste? ------------------
# Die Liste selbst ist nach Schritt 1 Pflicht (B1); hier nur der Vermerk.
kennt_xff="unbekannt"
if ((bild_da)); then
  if docker run --rm --network none --read-only --cap-drop ALL --entrypoint grep "$ref" \
       -q CENTRIC_VERTRAUTE_PROXYS /app/server.mjs >/dev/null 2>&1; then
    kennt_xff="ja"
  else
    kennt_xff="nein"
  fi
fi

bisher="$(env_wert "$envdatei" IMAGE_DIGEST)"
stempel="$(date -u +%Y%m%dT%H%M%SZ)"
KOPIEN_SCHLUESSEL="${CENTRIC_KOPIEN_SCHLUESSEL:-}"
KOPIEN_WERKZEUG="${CENTRIC_KOPIEN_WERKZEUG:-$FREIGABE_SKRIPT_VERZ/sicherung/kopien-verschluesseln.sh}"
if [[ -n "$KOPIEN_SCHLUESSEL" ]]; then
  env_kopie="$envdatei.vor-deploy-$stempel.tar.gpg"
  [[ -f "$KOPIEN_WERKZEUG" ]] || abbruch 4 "CENTRIC_KOPIEN_SCHLUESSEL gesetzt, aber Werkzeug fehlt: $KOPIEN_WERKZEUG"
  # Vor dem Stop (W14 L-2): Modus, Eigentümer, Länge, nicht im App-Verzeichnis, gpg vorhanden.
  bash "$KOPIEN_WERKZEUG" schluessel-pruefen --schluessel "$KOPIEN_SCHLUESSEL" --ziel "$CENTRIC_VERZ" ||
    abbruch 4 "CENTRIC_KOPIEN_SCHLUESSEL unbrauchbar (Modus 600, eigener Besitz, außerhalb $CENTRIC_VERZ, gpg) — nichts angefasst"
else
  env_kopie="$envdatei.vor-deploy-$stempel"
fi
BEHALTEN="${CENTRIC_DEPLOY_BEHALTEN:-5}"
if [[ ! "$BEHALTEN" =~ ^[0-9]+$ ]] || ((BEHALTEN < 1)); then
  abbruch 2 "CENTRIC_DEPLOY_BEHALTEN=$BEHALTEN — mindestens 1"
fi
HOECHSTALTER="${CENTRIC_DEPLOY_HOECHSTALTER_TAGE:-}"
if [[ -n "$HOECHSTALTER" && ! "$HOECHSTALTER" =~ ^[1-9][0-9]{0,2}$ ]]; then
  abbruch 2 "CENTRIC_DEPLOY_HOECHSTALTER_TAGE=$HOECHSTALTER — leer oder 1 bis 999"
fi

# Darf der bisherige Stand wieder gestartet werden (H1)? Nur, wenn er
# freigegeben, nicht gesperrt und aktiv/vorherig ist und die Prüfung vor der Auslieferung
# (Rücksprungschutz) besteht — dieselbe Prüfung wie für jedes Ziel. Sonst gilt im Fehlerfall vor dem Wechsel R0.
bisher_startbar() {
  [[ -n "$bisher" ]] && digest_format_ok "$bisher" &&
    "$FREIGABE_SKRIPT_VERZ/digest-pruefen.sh" "$bisher" "${pruef_args[@]}" >/dev/null 2>&1 &&
    "$RUECKSPRUNG" --pruefen=neustart "$bisher" >/dev/null 2>&1
}

# --- 3b. Platz für die Sicherung (N4) ----------------------------------
# Vor dem Anhalten: Die Sicherung braucht etwa so viel Platz wie die Daten;
# verlangt wird das Doppelte, damit danach noch etwas übrig ist.
daten_bytes="$(du -sb "$DATEN_PFAD" 2>/dev/null | cut -f1)" || daten_bytes=""
mkdir -p "$SICHERUNGEN" 2>/dev/null || abbruch 4 "Sicherungsverzeichnis $SICHERUNGEN lässt sich nicht anlegen"
# Zustandsverzeichnis der Sicherungsschlüssel (compose: ./zustand:/zustand), dem Benutzer
# des Containers (uid 1000). Ohne es gelten keine Sicherungsschlüssel, und seit WR-2 antworten Aktivieren
# eines zweiten Faktors, Neuerzeugen der Wiederherstellungscodes und Anmelden mit Wiederherstellungscode
# mit 503 (fail-closed); Anmelden mit dem Code aus der App und der übrige Dienst laufen weiter.
if ((trocken)); then
  [[ -d "$ZUSTAND_PFAD" ]] || echo "Trockenlauf: Zustandsverzeichnis $ZUSTAND_PFAD fehlt und würde angelegt." >&2
elif [[ ! -d "$ZUSTAND_PFAD" ]]; then
  mkdir -p "$ZUSTAND_PFAD" 2>/dev/null || abbruch 4 "Zustandsverzeichnis $ZUSTAND_PFAD lässt sich nicht anlegen"
  chmod 700 "$ZUSTAND_PFAD" 2>/dev/null || echo "WARNUNG: Rechte von $ZUSTAND_PFAD nicht auf 700 gesetzt." >&2
  if [[ "$(id -u)" -eq 0 ]]; then
    chown 1000:1000 "$ZUSTAND_PFAD" || abbruch 4 "Zustandsverzeichnis $ZUSTAND_PFAD lässt sich nicht uid 1000 übergeben"
  fi
fi
if [[ -d "$ZUSTAND_PFAD" && "$(id -u)" -eq 0 && "$(stat -c %u "$ZUSTAND_PFAD" 2>/dev/null)" != "1000" ]]; then
  echo "WARNUNG: Zustandsverzeichnis $ZUSTAND_PFAD gehört nicht uid 1000 — der Dienst kann es nicht schreiben, Sicherungsschlüssel gelten nicht (chown 1000:1000)." >&2
elif [[ -d "$ZUSTAND_PFAD" && ! -w "$ZUSTAND_PFAD" ]]; then
  echo "WARNUNG: Zustandsverzeichnis $ZUSTAND_PFAD nicht schreibbar — Sicherungsschlüssel gelten nicht (uid 1000 braucht Schreibrecht)." >&2
fi
frei_bytes="$(df -P -B1 "$SICHERUNGEN" 2>/dev/null | awk 'NR == 2 { print $4 }')" || frei_bytes=""
if [[ ! "$daten_bytes" =~ ^[0-9]+$ || ! "$frei_bytes" =~ ^[0-9]+$ ]]; then
  abbruch 4 "Platzbedarf nicht ermittelbar (du/df)"
fi
if ((frei_bytes < 2 * daten_bytes)); then
  abbruch 4 "zu wenig Platz in $SICHERUNGEN: frei $frei_bytes Bytes, gebraucht mindestens $((2 * daten_bytes)) (2 × Daten)"
fi

if ((trocken)); then
  # W96: auch der Trockenlauf prüft die aufgelöste Compose-Konfiguration mit dem Ziel (nur lesend, ohne Protokoll).
  IMAGE_DIGEST="$digest" "$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" config --trocken ||
    abbruch 4 "Trockenlauf: Härtung der aufgelösten Compose-Konfiguration weicht ab (F14e) — keine Umschaltung"
  hinweis "TROCKENLAUF — es wird nichts verändert."
  hinweis "  Ziel:         $digest (Status $status, Commit $commit)"
  hinweis "  Bild lokal:   $([[ $bild_da == 1 ]] && echo "ja, geprüft" || echo "nein — würde gezogen und dann geprüft")"
  hinweis "  XFF-Liste:    gesetzt; Bild kennt sie: $kennt_xff"
  hinweis "  Rücksprungschutz: Prüfung vor der Auslieferung bestanden (eingebaute Sperre, Spuren, Zustand)"
  hinweis "  Bisher:       ${bisher:-<leer>} — bei Sicherungsfehler $(bisher_startbar && echo "wieder starten" || echo "R0 (nicht startbar)")"
  hinweis "  Platz:        Daten $daten_bytes Bytes, frei $frei_bytes Bytes"
  hinweis "  Härtung:      haertung-pruefen.sh config vor dem Stop, container nach healthy (F14e; Dateien: $(compose_dateien | tr '\n' ' '))"
  hinweis "  Ablauf:       compose stop $CENTRIC_DIENST → Sicherung nach $SICHERUNGEN → prüfen"
  hinweis "  .env:         IMAGE_DIGEST=${bisher:-<leer>} → $digest (Kopie $(basename "$env_kopie"))"
  hinweis "  Start:        docker compose up -d --pull never $CENTRIC_DIENST"
  hinweis "  Danach:       healthy (höchstens ${WARTEZEIT}s), Smoke, Log, Manifestabgleich"
  hinweis "  Bei Fehler:   $([[ $bei_fehler == ruecksprung ]] && echo "Rücksprung auf vorherig (nur wenn das neue Bild noch nichts geschrieben hat), sonst R0" || echo "R0 (abschalten.sh)")"
  exit 0
fi

protokoll "start digest=$digest von=${bisher:-leer} bei-fehler=$bei_fehler"

# Phase steuert, was ein unerwarteter Fehler auslöst (M1): vor dem Anhalten
# Abbruch, zwischen Anhalten und Wechsel Wiederanlauf (oder R0), nach dem
# Wechsel fehlschlag (R0 bzw. Rücksprung).
phase="vor"
name=""
marke=""

r0() { # Dienst anhalten; Exit 1, oder 8 wenn auch das nicht sicher gelingt
  if "$FREIGABE_SKRIPT_VERZ/abschalten.sh"; then
    protokoll "$1, R0 erreicht"
    exit 1
  fi
  protokoll "$1, R0 NICHT sicher erreicht"
  exit 8
}

alt_wieder_starten() {
  trap - ERR
  fehler "Vor dem Wechsel gescheitert: $* — nichts gewechselt."
  protokoll "abgebrochen vor wechsel digest=$digest: $*"
  if ! bisher_startbar; then
    fehler "Der bisherige Stand (${bisher:-<leer>}) ist nicht startbar (gesperrt, nicht freigegeben oder fehlt) — R0 statt Neustart."
    r0 "abgebrochen vor wechsel, bisher nicht startbar"
  fi
  if compose up -d --pull never "$CENTRIC_DIENST"; then
    hinweis "Der bisherige Stand ${bisher} läuft wieder."
    exit 1
  fi
  fehler "Alter Stand startet nicht — R0."
  r0 "abgebrochen vor wechsel, alter Stand startet nicht"
}

# Hat das neue Bild schon in die Ablage oder ins Zustandsverzeichnis geschrieben? (M2, M22-SPLIT-D23-DEPLOYSH)
# Spur, Takt, Punktdateien (.prozess) sowie die Host-Projektion sicherung-status/ und der Schreib-Halt-Kanal
# schreibhalt/ zählen nicht. widerrufstand-hoechststand.json allein bleibt an ruecksprung.sh (S3-Rücksprungsperre)
# delegiert; jede andere Datei in zustand/ (Bücher, Löschbuch, Anker, Epoche, Sperre, Protokoll …) und jeder
# Lesefehler verweigern den Rücksprung (fail-closed → R0).
neu_geschrieben() {
  local d_such z_such aus rc=0
  [[ -n "$marke" && -f "$marke" ]] || return 0
  d_such="${DATEN_PFAD%/}"
  [[ -n "$d_such" ]] || d_such="/"
  [[ "$d_such" == -* ]] && d_such="./$d_such"
  [[ -d "$d_such" ]] || return 0
  aus="$(find -H "$d_such" -type f -newer "$marke" ! -name '.*' ! -path '*/.gesund/*' \
      ! -path '*/centric-spur/*' ! -path '*/centric-takt/*' -print -quit 2>/dev/null)" || rc=$?
  ((rc == 0)) || return 0
  [[ -z "$aus" ]] || return 0
  z_such="${ZUSTAND_PFAD%/}"
  [[ -n "$z_such" ]] || z_such="/"
  [[ "$z_such" == -* ]] && z_such="./$z_such"
  [[ -d "$z_such" ]] || return 0
  aus="$(find -H "$z_such" -type f -newer "$marke" ! -name '.*' \
      ! -path "$z_such/sicherung-status/*" ! -path "$z_such/schreibhalt/*" \
      ! -path "$z_such/widerrufstand-hoechststand.json" -print -quit 2>/dev/null)" || rc=$?
  ((rc == 0)) || return 0
  [[ -n "$aus" ]]
}

fehlschlag() {
  trap - ERR
  fehler "Auslieferung FEHLGESCHLAGEN: $*"
  fehler "Sicherung vor dem Wechsel: $SICHERUNGEN/${name:-?} · vorige .env: $env_kopie"
  protokoll "fehlgeschlagen digest=$digest: $*"
  if [[ "$bei_fehler" == "ruecksprung" ]]; then
    local ziel
    ziel="$(digests_mit_status vorherig | head -n1)"
    if neu_geschrieben; then
      fehler "Das neue Bild hat bereits Daten geschrieben (data/ oder zustand/) — ein Rücksprung könnte sie verlieren oder falsch lesen. R0."
      protokoll "ruecksprung verweigert: neues Bild hat geschrieben"
    elif [[ -n "$ziel" && "$ziel" != "$digest" ]] && ! gesperrt_grund "$ziel" >/dev/null; then
      hinweis "Rücksprung auf vorherig $ziel (--bei-fehler=ruecksprung)"
      if "$FREIGABE_SKRIPT_VERZ/ruecksprung.sh" "${pruef_args[@]}"; then
        protokoll "fehlgeschlagen, ruecksprung erfolgreich nach=$ziel"
        exit 1
      fi
      fehler "Rücksprung gescheitert — R0."
    else
      fehler "Kein zulässiges Rücksprungziel (vorherig fehlt, gesperrt oder = $digest) — R0."
    fi
  fi
  r0 "fehlgeschlagen"
}

unerwartet() {
  local zeile="$1"
  # set -E vererbt den Trap auch in Subshells ($(…), <(…)). Dort darf er
  # nichts auslösen — nur die Subshell beenden; den Fehler sieht dann die
  # Hauptshell (A2).
  [[ "$BASHPID" == "$$" ]] || exit 1
  case "$phase" in
    vor) abbruch 4 "unerwarteter Fehler in Zeile $zeile" ;;
    angehalten) alt_wieder_starten "unerwarteter Fehler in Zeile $zeile" ;;
    *) fehlschlag "unerwarteter Fehler in Zeile $zeile" ;;
  esac
}
set -E
trap 'unerwartet $LINENO' ERR

# --- 3c. Härtung der aufgelösten Konfiguration (W88, F14e) ------------
# Dieselbe Dateiliste wie das folgende `up` (compose() in freigabe-lib.sh), mit dem neuen Bild.
IMAGE_DIGEST="$digest" "$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" config ||
  abbruch 4 "Härtung der aufgelösten Compose-Konfiguration weicht ab (F14e) — keine Umschaltung"

# --- 4. anhalten, sichern, prüfen ---------------------------------------
compose stop "$CENTRIC_DIENST" || alt_wieder_starten "compose stop scheiterte"
phase="angehalten"
chmod 700 "$SICHERUNGEN" 2>/dev/null || true
ausgabe="$(CENTRIC_PFEFFER="$pfeffer" docker run --rm --network none --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" \
  -e CENTRIC_PFEFFER -v "$DATEN_PFAD:/data:ro" -v "$SICHERUNGEN:/sicherungen" \
  --entrypoint node "$ref" werkzeug/ablage-sicherung.mjs sichern --quelle /data --ziel /sicherungen)" ||
  alt_wieder_starten "ablage-sicherung sichern"
printf '%s\n' "$ausgabe"
name="$(printf '%s\n' "$ausgabe" | sed -n 's|^Sicherung vollständig: /sicherungen/\(centric-sicherung-[0-9TZ]*\)$|\1|p')"
[[ -n "$name" && -f "$SICHERUNGEN/$name/FERTIG" ]] || alt_wieder_starten "Ausgabe nicht erkannt oder FERTIG fehlt"
CENTRIC_PFEFFER="$pfeffer" docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" -e CENTRIC_PFEFFER \
  -v "$SICHERUNGEN:/sicherungen:ro" --entrypoint node "$ref" \
  werkzeug/ablage-sicherung.mjs pruefen --sicherung "/sicherungen/$name" ||
  alt_wieder_starten "ablage-sicherung pruefen"
protokoll "gesichert digest=$digest sicherung=$name"

# Aufbewahrung (N4): die jüngsten BEHALTEN vollständigen Sicherungen bleiben,
# die eben geprüfte immer; ältere vollständige werden entfernt.
# Robust (A2): Scheitert die Auflistung, wird übersprungen — nie gelöscht.
# Gelöscht wird nur, was als Name genau dem Muster entspricht, direkt unter
# $SICHERUNGEN liegt und ein FERTIG trägt.
#
# Geschützt (WP-31b): Es bleiben die jüngsten BEHALTEN vollständigen
# Sicherungen, die Sicherung dieses Laufs und die Sicherung der letzten
# ERFOLGREICHEN Auslieferung (Marke $SICHERUNGEN/.letzte-erfolgreiche,
# geschrieben am Ende eines erfolgreichen Laufs) — alles andere darf fallen,
# auch Sicherungen gescheiterter Versuche (Review B-1). Sonst bestünden nach
# einigen gescheiterten Versuchen alle behaltenen Sicherungen aus Kopien
# desselben Stands, und der Stand vor der letzten erfolgreichen Auslieferung
# wäre weg. Zeigt die Marke auf nichts Vollständiges oder in die Zukunft,
# wird gewarnt und nichts entfernt (Review B-2).
geschuetzt=""
if [[ -f "$SICHERUNGEN/.letzte-erfolgreiche" ]]; then
  geschuetzt="$(head -n1 "$SICHERUNGEN/.letzte-erfolgreiche" 2>/dev/null || true)"
  if [[ ! "$geschuetzt" =~ ^centric-sicherung-[0-9]{8}T[0-9]{6}Z$ ]]; then
    warnung "Marke .letzte-erfolgreiche unlesbar — Aufbewahrung übersprungen, nichts entfernt."
    geschuetzt="UNGUELTIG"
  elif [[ ! -f "$SICHERUNGEN/$geschuetzt/FERTIG" ]]; then
    warnung "Marke .letzte-erfolgreiche zeigt auf keine vollständige Sicherung ($geschuetzt) — Aufbewahrung übersprungen, nichts entfernt."
    geschuetzt="UNGUELTIG"
  elif [[ "$geschuetzt" > "centric-sicherung-$(date -u +%Y%m%dT%H%M%SZ)" ]]; then
    warnung "Marke .letzte-erfolgreiche liegt in der Zukunft ($geschuetzt) — Aufbewahrung übersprungen, nichts entfernt."
    geschuetzt="UNGUELTIG"
  fi
fi
vollstaendig=()
if [[ "$geschuetzt" == "UNGUELTIG" ]]; then
  protokoll "aufbewahrung uebersprungen: marke ungueltig"
elif liste="$(find "$SICHERUNGEN" -mindepth 1 -maxdepth 1 -type d -name 'centric-sicherung-*' -print)"; then
  while IFS= read -r eintrag_pfad; do
    [[ -n "$eintrag_pfad" ]] || continue
    kurz="$(basename -- "$eintrag_pfad")"
    [[ "$kurz" =~ ^centric-sicherung-[0-9]{8}T[0-9]{6}Z$ ]] || continue
    [[ -f "$SICHERUNGEN/$kurz/FERTIG" ]] || continue
    vollstaendig+=("$kurz")
  done <<<"$liste"
  if ((${#vollstaendig[@]} > BEHALTEN)); then
    mapfile -t vollstaendig < <(printf '%s\n' "${vollstaendig[@]}" | LC_ALL=C sort)
    for kurz in "${vollstaendig[@]:0:${#vollstaendig[@]}-BEHALTEN}"; do
      [[ "$kurz" == "$name" ]] && continue
      [[ "$kurz" == "$geschuetzt" ]] && continue
      rm -rf -- "${SICHERUNGEN:?}/$kurz" && protokoll "sicherung entfernt $kurz (behalten $BEHALTEN, geschützt ${geschuetzt:-keine})"
    done
  fi
  # W13 D-2: hartes Alter (Änderungszeit) — auch unter den BEHALTEN neuesten; die dieses Laufs bleibt.
  # W13 M-1: die geschützte nie hier (der Lauf ist noch nicht erfolgreich; scheitert er, ist sie der Rückweg des
  # laufenden Images — auch nach einem Vorwärtssprung der Uhr). Sie fällt erst in Schritt 11 nach der neuen Marke.
  if [[ -n "$HOECHSTALTER" ]]; then
    for kurz in "${vollstaendig[@]}"; do
      [[ "$kurz" == "$name" || "$kurz" == "$geschuetzt" || ! -d "$SICHERUNGEN/$kurz" ]] && continue
      if [[ -n "$(find "$SICHERUNGEN/$kurz" -maxdepth 0 -mmin +$((HOECHSTALTER * 1440)) -print)" ]]; then
        rm -rf -- "${SICHERUNGEN:?}/$kurz" && protokoll "sicherung entfernt $kurz (älter als $HOECHSTALTER Tage)"
      fi
    done
  fi
else
  warnung "Aufbewahrung übersprungen: Liste der Sicherungen nicht lesbar."
  protokoll "aufbewahrung uebersprungen: find scheiterte"
fi

# Platz nach der Sicherung (Review WP-05 N1, WP-05b R3): erst nach der
# Aufbewahrung — alte Sicherungen sind dann schon entfernt, die neue bleibt.
# Darunter wird nicht gewechselt; der bisherige Stand läuft weiter (oder R0,
# wenn er nicht startbar ist), wie bei einem Sicherungsfehler.
platz="$(df -P -B1 "$DATEN_PFAD" 2>/dev/null | awk 'NR == 2 { print $2, $4 }')" || platz=""
read -r platz_gesamt platz_frei <<<"$platz"
if [[ ! "${platz_gesamt:-}" =~ ^[0-9]+$ || ! "${platz_frei:-}" =~ ^[0-9]+$ ]] || ((platz_gesamt == 0)); then
  alt_wieder_starten "freier Platz nach der Sicherung nicht ermittelbar"
fi
if awk -v f="$platz_frei" -v g="$platz_gesamt" -v p="$krit_pz" -v m="$krit_mb" \
     'BEGIN { exit !(f * 100 < p * g || f < m * 1048576) }'; then
  alt_wieder_starten "nach der Sicherung kritisch wenig Platz unter $DATEN_PFAD ($platz_frei Bytes frei, Schwelle $krit_pz % / $krit_mb MB)"
fi

# --- 5. .env: nur IMAGE_DIGEST ------------------------------------------
if [[ -n "$KOPIEN_SCHLUESSEL" ]]; then
  # S-6: verschlüsselt, mit Gegenprobe; zurück: kopien-verschluesseln.sh entschluesseln <kopie> <neues-verz>
  bash "$KOPIEN_WERKZEUG" verschluesseln --schluessel "$KOPIEN_SCHLUESSEL" "$envdatei" "$env_kopie" ||
    alt_wieder_starten ".env-Kopie (verschlüsselt) scheiterte"
else
  cp -p "$envdatei" "$env_kopie" || alt_wieder_starten ".env-Kopie scheiterte"
fi
neu="$(mktemp "$CENTRIC_VERZ/.env.neu.XXXXXX")" || alt_wieder_starten "mktemp scheiterte"
trap 'rm -f "$neu"' EXIT
chmod 600 "$neu" || alt_wieder_starten "chmod scheiterte"
awk -v z="$digest" '
  /^[[:space:]]*(export[[:space:]]+)?IMAGE_DIGEST=/ {
    if (!gesetzt) { print "IMAGE_DIGEST=" z; gesetzt = 1 }
    next
  }
  { print }
  END { if (!gesetzt) print "IMAGE_DIGEST=" z }
' "$envdatei" >"$neu" || alt_wieder_starten ".env neu schreiben scheiterte"
chmod --reference="$envdatei" "$neu" 2>/dev/null || chmod 600 "$neu" || true
mv -f "$neu" "$envdatei" || alt_wieder_starten ".env ersetzen scheiterte (.env unverändert)"
phase="gewechselt"
protokoll "env digest=$digest kopie=$(basename "$env_kopie")"

# --- 6. starten ---------------------------------------------------------
# Marke für „hat das neue Bild geschrieben?“ und den Abgleich (M2).
marke="$SICHERUNGEN/$name/.start-marke"
touch "$marke"
start_ms="$(date +%s%3N)"
start_utc="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
IMAGE_DIGEST="$digest" compose up -d --pull never "$CENTRIC_DIENST" ||
  fehlschlag "docker compose up -d --pull never $CENTRIC_DIENST"

# --- 7. healthy ---------------------------------------------------------
start=$SECONDS
while :; do
  zustand="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}ohne-healthcheck{{end}}' "$CENTRIC_DIENST" 2>/dev/null || true)"
  case "$zustand" in
    healthy) break ;;
    unhealthy | ohne-healthcheck | "") fehlschlag "Container $CENTRIC_DIENST ist '${zustand:-nicht vorhanden}'" ;;
  esac
  ((SECONDS - start < WARTEZEIT)) || fehlschlag "nach ${WARTEZEIT}s nicht healthy (zuletzt '$zustand')"
  sleep "$TAKT"
done
lauf_id="$(docker inspect --format '{{.Image}}' "$CENTRIC_DIENST" 2>/dev/null || true)"
[[ -n "$soll_id" && "$lauf_id" == "$soll_id" ]] ||
  fehlschlag "laufendes Bild $lauf_id ist nicht $ref ($soll_id)"
# Härtung im gestarteten Container nachweisen (W88, F14e): dieselbe Sollliste.
"$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" container ||
  fehlschlag "Härtung des gestarteten Containers weicht ab (F14e)"

# --- 8. Smoke -----------------------------------------------------------
docker exec -i "$CENTRIC_DIENST" node --input-type=module - <"$SMOKE" ||
  fehlschlag "Smoke im Container fehlgeschlagen (siehe oben)"

# --- 9. Log -------------------------------------------------------------
# Erst vollständig in eine Datei, dann suchen (M3): `docker logs | grep -q`
# bricht unter pipefail bei großen Logs mit SIGPIPE ab und übersähe Treffer.
logdatei="$(mktemp)"
docker logs --since "$start_utc" "$CENTRIC_DIENST" >"$logdatei" 2>&1 ||
  { rm -f "$logdatei"; fehlschlag "docker logs scheiterte"; }
if grep -q -- "$XFF_WARNUNG" "$logdatei"; then
  rm -f "$logdatei"
  fehlschlag "Log meldet X-Forwarded-For ohne Vertrauensliste — alle Nutzer teilten sich eine Herkunft"
fi
rm -f "$logdatei"

# --- 10. Manifestabgleich ----------------------------------------------
# Verglichen wird gegen den Stand VOR dem Start (M2). Was nach dem Start
# geändert wurde — Caddy leitet schon vor „healthy“ weiter, der Löschlauf
# läuft eine Minute nach dem Start —, ist kein Fehler, sondern eine Warnung.
abgleich_aus="$(docker run --rm --network none --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges:true --user "$(id -u):$(id -g)" \
  -v "$DATEN_PFAD:/data:ro" -v "$SICHERUNGEN/$name:/sicherung:ro" \
  -v "$ABGLEICH:/deploy-abgleich.mjs:ro" --entrypoint node "$ref" \
  /deploy-abgleich.mjs /sicherung /data --start "$start_ms")" ||
  { printf '%s\n' "$abgleich_aus"; fehlschlag "Daten weichen von der Sicherung vor dem Wechsel ab"; }
printf '%s\n' "$abgleich_aus"
if [[ "$abgleich_aus" =~ \"nachStart\":([1-9][0-9]*) ]]; then
  warnung "${BASH_REMATCH[1]} Dateien wurden nach dem Start geändert (Nutzer oder Löschlauf) — nicht abgeglichen."
  protokoll "abgleich warnung: ${BASH_REMATCH[1]} nach dem Start geändert"
fi

# --- 11. Protokoll ------------------------------------------------------
trap - ERR
protokoll "erfolgreich digest=$digest bild-id=$lauf_id sicherung=$name"
# Marke der geschützten Sicherung (WP-31b): der Stand vor DIESER erfolgreichen
# Auslieferung. Atomar ersetzen; scheitert es, bleibt die alte Marke.
marke_tmp=""
if marke_tmp="$(mktemp "$SICHERUNGEN/.letzte-erfolgreiche.neu.XXXXXX")" &&
   printf '%s\n' "$name" >"$marke_tmp" &&
   chmod 600 "$marke_tmp" &&
   mv -f -- "$marke_tmp" "$SICHERUNGEN/.letzte-erfolgreiche"; then
  marke_tmp=""
  protokoll "geschuetzt sicherung=$name"
  # W13 M-1: erst jetzt — nach dem Erfolg und der neuen Marke — fällt die bisher geschützte nach Alter.
  if [[ -n "$HOECHSTALTER" && -n "$geschuetzt" && "$geschuetzt" != "UNGUELTIG" && "$geschuetzt" != "$name" &&
        -d "$SICHERUNGEN/$geschuetzt" && -n "$(find "$SICHERUNGEN/$geschuetzt" -maxdepth 0 -mmin +$((HOECHSTALTER * 1440)) -print)" ]]; then
    rm -rf -- "${SICHERUNGEN:?}/$geschuetzt" && protokoll "sicherung entfernt $geschuetzt (älter als $HOECHSTALTER Tage, vorige geschützte)"
  fi
else
  [[ -n "$marke_tmp" ]] && rm -f -- "$marke_tmp"
  warnung "Marke der geschützten Sicherung nicht geschrieben — die vorige bleibt geschützt."
fi
hinweis "Ausgeliefert: $CENTRIC_DIENST läuft healthy auf $digest (Commit $commit)."
# Ein Abbild vor dem Rücksprungschutz (oder ohne feststellbaren Schutz) wird nie als vorherig empfohlen.
if [[ -z "$bisher" ]]; then
  hinweis "FREIGEGEBENE-IMAGES.md: $digest → aktiv (kein bisheriger Stand)."
elif digest_format_ok "$bisher" && "$RUECKSPRUNG" --pruefen=schutz "$bisher" >/dev/null 2>&1; then
  hinweis "FREIGEGEBENE-IMAGES.md: $digest → aktiv, bisher $bisher → vorherig (falls nicht schon so)."
else
  hinweis "FREIGEGEBENE-IMAGES.md: $digest → aktiv; bisher $bisher trägt den Rücksprungschutz nicht oder ist nicht feststellbar: auf gesperrt setzen (mit Grund), nie vorherig."
fi
