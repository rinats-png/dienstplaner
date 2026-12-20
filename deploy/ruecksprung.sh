#!/usr/bin/env bash
# =====================================================================
#  ruecksprung.sh — zurück auf das Bild mit Status "vorherig"
#
#  Aufruf:  ./ruecksprung.sh [--trocken] [--ohne-label]
#
#  Ablauf:
#    1. Ziel = der eine Eintrag "vorherig" in FREIGEGEBENE-IMAGES.md.
#       Keiner da, gesperrt oder Prüfung fehlgeschlagen → verweigert, R0.
#    2. digest-pruefen.sh für das Ziel (Liste, Sperre, lokal, Label).
#    2a. Eingebaute Sperre (K3, 15.12.2026): Abbilder vor dem Rücksprungschutz, die unten in RS_GESPERRT stehen, sind
#       als Rücksprungziel gesperrt, unabhängig von Freigabeliste, Spuren und Zustand (auch vor dem ersten Schreibvorgang
#       des neueren Stands, auch im Trockenlauf). Gilt für Bild-ID, Commit und Revisions-Label.
#    2b. Rücksprungsperre (S3, 15.12.2026): Trägt das Ziel den P0-Schutz des Widerrufstands nicht
#       (Abbild ohne widerrufstand*.mjs) und hat der neuere Stand in data/ oder zustand/ Spuren
#       hinterlassen (Sperrdatei, Sperrvermerk, Höchststand, Protokoll, personsperre/personfrei im
#       Kontobuch, Person mit zugangRuht) oder ist der Zustand nicht eindeutig lesbar (auch: Link unter data/, data/ ohne
#       Eintrag, Bindung der Schlüsselepoche in data/ ohne Epoche in zustand/), wird verweigert
#       (Exit 3, nichts geändert): kein Abbild-Rückweg, Datenrückweg auf dem neueren Stand, sonst R0.
#       Gilt für jeden Aufruf von ruecksprung.sh, auch von Hand und im Trockenlauf; es gibt keinen Notausstieg.
#       Dieselbe Prüfung nutzt deploy.sh vor jeder Auslieferung (interner Aufruf, siehe unten): Die Auslieferung prüft vor
#       jeder Handlung, dass ein Ziel vor dem Rücksprungschutz nur bei sauberem, eindeutig lesbarem Zustand ausgeliefert wird.
#    3. Härtung der aufgelösten Konfiguration mit dem Ziel prüfen (haertung-pruefen.sh config,
#       W88 F14e); Abweichung → verweigert, nichts geändert. Dann .env sichern
#       (.env.vor-ruecksprung-<UTC>), IMAGE_DIGEST setzen.
#    4. docker compose up -d --pull never <dienst>   (nie ein Pull)
#    5. warten auf healthy, laufende Bild-ID mit dem Ziel vergleichen,
#       Härtung im Container prüfen (haertung-pruefen.sh container).
#    6. Protokoll: betrieb-protokoll.log
#
#  --trocken   zeigt nur, was geschähe; ändert weder .env noch Container
#              noch Protokoll. Prüft dabei die Härtung der aufgelösten
#              Konfiguration mit dem Ziel (nur lesend, W96); Abweichung → 3.
#  --ohne-label  an digest-pruefen.sh weiterreichen (Bilder ohne Label).
#
#  Es gibt KEINEN Rückfall auf latest, auf einen Tag oder auf ein
#  gesperrtes Bild. Geht der Rücksprung schief, gilt R0 (abschalten.sh).
#  Weicht der gestartete Container von der Härtung ab (Schritt 5), löst das
#  Skript R0 selbst aus — wie deploy.sh (W96): ein ungehärteter Dienst läuft
#  nicht weiter.
#
#  Pfade der Rücksprungsperre (nur lesend): CENTRIC_DATEN_PFAD ($CENTRIC_VERZ/data) und
#  CENTRIC_ZUSTAND_PFAD ($CENTRIC_VERZ/zustand), dieselben Namen wie deploy.sh.
#
#  Interner Aufruf (von deploy.sh, ändert nichts, kein Protokoll):
#    ruecksprung.sh --pruefen=vorab|ausliefern|schutz sha256:<64 hex>
#      vorab      eingebaute Sperre nach Digest und Commit der Freigabeliste (ohne Docker)
#      ausliefern eingebaute Sperre (auch Bild-ID, Label), Rücksprungsperre und P0-Schutz des Ziels (für jedes Ziel, auch ohne Spur); 0 = darf ausgeliefert werden, 3 = verweigert
#      neustart   nur die Rücksprungsperre (Spuren, Zustand), ohne Namenssperre: Neustart des bisherigen Stands vor dem Wechsel
#      schutz     0 nur, wenn das lokal vorhandene Abbild den P0-Schutz trägt und nicht eingebaut gesperrt ist
#
#  Gemeinsame Sperre gegen parallele Auslieferungen: flock auf $CENTRIC_VERZ/.deploy.lock
#  (nicht im Trockenlauf oder bei --pruefen=*; bei Aufruf aus deploy.sh mit aktiver Sperre übernommen).
#
#  Rückgabe: 0 erfolgreich (oder Trockenlauf in Ordnung) · 1 Rücksprung
#  fehlgeschlagen (nach einer Härtungsabweichung: R0 erreicht) · 2 Aufruf ·
#  3 verweigert (auch durch die Rücksprungsperre) · 4 Konfiguration · 8 Härtung
#  weicht ab UND R0 nicht sicher erreicht
# =====================================================================
set -euo pipefail

# shellcheck source=deploy/freigabe-lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/freigabe-lib.sh"

WARTEZEIT="${CENTRIC_WARTEZEIT:-120}"
TAKT="${CENTRIC_TAKT:-2}"

trocken=0
pruef_args=()
pruefart=""        # interner Aufruf von deploy.sh: vorab | ausliefern | schutz
pruef_digest=""
for arg in "$@"; do
  case "$arg" in
    --trocken) trocken=1 ;;
    --ohne-label) pruef_args+=(--ohne-label) ;;
    --pruefen=vorab | --pruefen=ausliefern | --pruefen=neustart | --pruefen=schutz) pruefart="${arg#--pruefen=}" ;;
    sha256:*) pruef_digest="$arg" ;;
    -h | --hilfe) sed -n '2,55p' "$0"; exit 0 ;;
    *) fehler "unbekannter Aufruf: $arg"; exit 2 ;;
  esac
done

# Docker Compose bevorzugt Variablen aus der Shell vor der .env. Ein dort
# gesetztes IMAGE_DIGEST würde den Rücksprung still überstimmen.
if [[ -n "${IMAGE_DIGEST+x}" ]]; then
  fehler "IMAGE_DIGEST ist in der Shell gesetzt (${IMAGE_DIGEST:-leer}) und ginge der .env vor."
  fehler "Erst 'unset IMAGE_DIGEST', dann erneut aufrufen."
  exit 4
fi

# Im internen Aufruf (--pruefen=...) ändert das Skript nichts und schreibt kein Protokoll; deploy.sh protokolliert selbst.
if [[ -n "$pruefart" ]]; then
  digest_format_ok "$pruef_digest" || { fehler "--pruefen=$pruefart verlangt genau einen Digest sha256:<64 hex>"; exit 2; }
  trocken=1
elif [[ -n "$pruef_digest" ]]; then
  fehler "unbekannter Aufruf: $pruef_digest"; exit 2
fi
AKTION="Rücksprung"
[[ -z "$pruefart" ]] || AKTION="Auslieferung"

# REL-2: Dieselbe Auslieferungssperre wie deploy.sh (außer Trockenlauf/--pruefen).
if ((!trocken)); then
  deploy_sperre_nehmen 4 ja || exit $?
fi

verweigern() {
  fehler "$AKTION VERWEIGERT: $*"
  fehler "$R0_HINWEIS"
  ((trocken)) || protokoll "verweigert: $*"
  exit 3
}

# --- Eingebaute Sperre: Abbilder vor dem Rücksprungschutz als Rücksprungziel -------------------------------
# Gilt ohne Freigabeliste und ohne jede Spur (auch vor dem ersten Schreibvorgang des neueren Stands). Je Eintrag:
#   Bild-ID <Tab> Commit <Tab> Grund. Nur Daten. Diese Tabelle ist die einzige Quelle: deploy.sh fragt über --pruefen.
RS_GESPERRT=(
  $'sha256:5ca21efd5cdc6d8de2dff1f9050823196c359590a53d06703818f67efbacdd1b\t006029bdf15e0d3a8973c8fc7c6c1c7fce4d3825\tRücksprungziel gesperrt (Rücksprungschutz)'
  $'sha256:1b51901acbd7b4194cdd889269d6c2f5668feb00482594d368ba352297b69e9a\tad83292074b69056bc1ae2661433106a249c5b4a\tRücksprungziel gesperrt (Rücksprungschutz)'
)
RS_GRUND=""
# $1 Digest/Bild-ID (sha256:...) oder Commit/Label (7 bis 40 Hex); 0 und RS_GRUND, wenn eingebaut gesperrt.
rs_eingebaut() {
  local wert="$1" e id commit grund
  [[ -n "$wert" ]] || return 1
  for e in "${RS_GESPERRT[@]}"; do
    IFS=$'\t' read -r id commit grund <<<"$e"
    if [[ "$wert" =~ ^sha256:[0-9a-f]{8,64}$ ]]; then
      if [[ "$wert" == "$id"* ]]; then RS_GRUND="$grund"; return 0; fi
    elif [[ "$wert" =~ ^[0-9a-f]{7,40}$ ]]; then
      if [[ "$wert" == "$commit"* || "$commit" == "$wert"* ]]; then RS_GRUND="$grund"; return 0; fi
    fi
  done
  return 1
}
# Digest und Commit des Listeneintrags (ohne Docker).
rs_eingebaut_digest() {
  local eintrag lc
  if rs_eingebaut "$ziel"; then return 0; fi
  if eintrag="$(eintrag_zu_digest "$ziel")"; then
    IFS=$'\t' read -r _ lc _ <<<"$eintrag"
    if rs_eingebaut "$lc"; then return 0; fi
  fi
  return 1
}
# Bild-ID und Revisions-Label des lokal vorhandenen Abbilds.
rs_eingebaut_abbild() {
  local label
  if rs_eingebaut "$soll_id"; then return 0; fi
  [[ -n "$soll_id" ]] || return 1
  label="$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$ref" 2>/dev/null || true)"
  [[ "$label" != "<no value>" ]] || label=""
  if rs_eingebaut "$label"; then return 0; fi
  return 1
}

# 1. Ziel bestimmen
if [[ -n "$pruefart" ]]; then
  # Interner Aufruf von deploy.sh: das Ziel ist der Digest, den deploy.sh ausliefern oder starten will.
  ziel="$pruef_digest"
  ref="$CENTRIC_BILD_REPO@$ziel"
  soll_id=""
  freigaben_pruefen || verweigern "Freigabeliste $CENTRIC_FREIGABEN ist fehlerhaft"
  # Der Neustart des bisherigen Stands vor dem Wechsel ist kein Rücksprung: Er unterliegt nur der Prüfung auf Spuren und Zustand,
  # nicht der Namenssperre (nichts Neues hat je geschrieben, solange keine Spur vorliegt).
  if [[ "$pruefart" != neustart ]] && rs_eingebaut_digest; then verweigern "Ziel $ziel ist gesperrt: $RS_GRUND"; fi
  [[ "$pruefart" != vorab ]] || exit 0
  docker_erreichbar || verweigern "Docker antwortet nicht — der Rücksprungschutz des Ziels ist nicht prüfbar"
  soll_id="$(bild_id "$ref")"
  if [[ "$pruefart" != neustart ]] && rs_eingebaut_abbild; then verweigern "Ziel $ziel ist gesperrt: $RS_GRUND"; fi
else
  if ! freigaben_pruefen; then
    verweigern "Freigabeliste $CENTRIC_FREIGABEN ist fehlerhaft"
  fi
  mapfile -t vorherige < <(digests_mit_status vorherig)
  if ((${#vorherige[@]} == 0)); then
    verweigern "kein Eintrag mit Status vorherig in $CENTRIC_FREIGABEN — es gibt kein freigegebenes Rücksprungziel"
  fi
  ziel="${vorherige[0]}"
  if grund="$(gesperrt_grund "$ziel")"; then
    verweigern "Ziel $ziel ist gesperrt: $grund"
  fi
  if rs_eingebaut_digest; then
    verweigern "Ziel $ziel ist gesperrt: $RS_GRUND"
  fi

  # 2. Ziel vollständig prüfen
  if ! "$FREIGABE_SKRIPT_VERZ/digest-pruefen.sh" "$ziel" "${pruef_args[@]}"; then
    verweigern "digest-pruefen.sh lehnt $ziel ab (siehe oben)"
  fi
  ref="$CENTRIC_BILD_REPO@$ziel"
  soll_id="$(bild_id "$ref")"
  if rs_eingebaut_abbild; then
    verweigern "Ziel $ziel ist gesperrt: $RS_GRUND"
  fi
fi

# --- Rücksprungsperre (S3, Betreiberentscheidung 15.12.2026, Punkt 4 Option B) -------------------------
# Ein Abbild ohne den P0-Schutz des Widerrufstands (kein widerrufstand.mjs im Abbild) kennt weder Sperre noch
# Höchststand noch die Ruhe von Zugängen (zugangRuht): Auf ihm wären Zugänge offen, die der neuere Stand nur
# per Sperre geschlossen hielt. Hat der neuere Stand etwas hinterlassen, was nur er kennt, oder ist nicht
# eindeutig festzustellen, ob er es getan hat, gibt es keinen Abbild-Rückweg (fail-closed): Datenrückweg auf dem
# neueren Stand (RESTORE-ANLEITUNG.md), bei nicht behebbarem Defekt R0.
# Gelesen wird nur (find, grep, test); geschrieben wird nichts. In die Meldung und ins Protokoll kommen nur feste
# Wörter, nie Dateinamen aus data/ und nie Inhalte. Einen Notausstieg gibt es absichtlich nicht: Eine Umgebungs-
# variable, die die Sperre aufhöbe, wäre derselbe Massenwiderruf-Ersatz, den die Entscheidung ausschließt.
DATEN_PFAD="${CENTRIC_DATEN_PFAD:-$CENTRIC_VERZ/data}"
ZUSTAND_PFAD="${CENTRIC_ZUSTAND_PFAD:-$CENTRIC_VERZ/zustand}"
R0_RUECKWEG="kein Abbild-Rückweg; Datenrückweg auf dem Kandidaten nach Anleitung, bei nicht behebbarem Defekt Dienst aus (R0)"
sp_spuren=()   # Spuren des neueren Stands (feste Wörter)
sp_unklar=()   # Gründe, aus denen der Zustand nicht eindeutig ist (feste Wörter)

# Ein Pfad, der mit "-" beginnt, würde von find/grep als Option gelesen.
sp_pfad() { if [[ "$1" == -* ]]; then printf './%s' "$1"; else printf '%s' "$1"; fi; }

# Dateien im Zustandsverzeichnis, die nur der Stand mit P0-Schutz anlegt (auch Zwischendateien .tmp).
sp_zustand_dateien() {
  local z="$1" liste f
  if ! liste="$(find -H "$z" -maxdepth 1 \( -name 'widerrufstand-*' -o -name 'widerrufprotokoll-*' \) 2>/dev/null)"; then
    sp_unklar+=("Zustandsverzeichnis nicht durchsuchbar")
  fi
  while IFS= read -r f; do
    [[ -n "$f" ]] || continue
    case "${f##*/}" in
      widerrufstand-sperre-referenz*) sp_spuren+=("Sperr-Referenzbücher") ;;
      widerrufstand-sperre.json*) sp_spuren+=("Sperrdatei") ;;
      widerrufstand-hoechststand.json*) sp_spuren+=("Höchststand-Spiegel") ;;
      widerrufstand-protokoll.jsonl*) sp_spuren+=("Widerrufprotokoll") ;;
      widerrufprotokoll-*) sp_spuren+=("isoliertes Widerrufprotokoll") ;;
      *) sp_spuren+=("Widerrufstand-Datei") ;;
    esac
  done <<<"${liste:-}"
}

# personsperre/personfrei (S1) im Konto- und im Zugangsbuch.
sp_buecher() {
  local z="$1" b st
  for b in konto-widerrufe.json zugang-widerrufe.json; do
    [[ -e "$z/$b" || -L "$z/$b" ]] || continue
    if [[ ! -f "$z/$b" || ! -r "$z/$b" ]]; then sp_unklar+=("Widerrufbuch nicht lesbar"); continue; fi
    st=0
    grep -qsF -e '"personsperre"' -e '"personfrei"' "$z/$b" 2>/dev/null || st=$?
    case "$st" in
      0) sp_spuren+=("personsperre/personfrei im Widerrufbuch") ;;
      1) ;;
      *) sp_unklar+=("Widerrufbuch nicht lesbar") ;;
    esac
  done
}

# Die Schlüsselepoche gibt es in beiden Ständen; ist sie aber vorhanden und nicht als gültig lesbar, ist der Zustand
# nicht eindeutig.
sp_epoche() {
  local f="$1/schluessel-epoche.json"
  [[ -e "$f" || -L "$f" ]] || return 0
  if [[ -f "$f" && -r "$f" ]] \
    && grep -Eqs '"epoche"[[:space:]]*:[[:space:]]*"[0-9a-f]{32}"' "$f" \
    && grep -Eqs '"bindung"[[:space:]]*:[[:space:]]*"[0-9a-f]{32}"' "$f"; then
    return 0
  fi
  sp_unklar+=("Schlüsselepoche nicht lesbar oder beschädigt")
}

# Ablage-Schlüssel (Dateiname = kodierter Schlüssel, ablage.mjs) irgendwo unter data/: $1 Namensmuster, $2 Art.
sp_ablage_schluessel() {
  local d="$1" muster="$2" art="$3" treffer st=0
  treffer="$(find -H "$d" \( -type f -o -type l \) -name "$muster" -print -quit 2>/dev/null)" || st=$?
  if [[ -n "$treffer" ]]; then sp_spuren+=("$art"); fi
  if ((st != 0)); then sp_unklar+=("Ablage nicht durchsuchbar"); fi
}

# Personen mit zugangRuht (S1) irgendwo in data/. Nur die Anzahl der Dateien wird gemeldet.
sp_ruhende_zugaenge() {
  local d="$1" treffer n st=0
  treffer="$(grep -rlsF -e 'zugangRuht' -- "$d" 2>/dev/null)" || st=$?
  if [[ -n "$treffer" ]]; then
    n="$(printf '%s\n' "$treffer" | wc -l)"
    sp_spuren+=("zugangRuht (Zugang ruht) in ${n//[[:space:]]/} Datei(en) der Ablage")
  fi
  if ((st >= 2)); then sp_unklar+=("Ablage nicht lesbar"); fi
}

# Symbolische Links unterhalb von data/ (der Pfad selbst darf ein Link sein, find -H löst ihn auf). grep -r folgt Links nicht: Eine
# Personendatei hinter einem Link bliebe bei zugangRuht unentdeckt. Ein Link wird nicht verfolgt (er könnte aus data/ hinaus-,
# ins Leere oder im Kreis führen, und der Container sähe sein Ziel anders), sondern gilt als unklar (fail-closed). Der Server
# legt in der Ablage keine Links an; ein alter Rücksprung ohne Links ist davon nicht berührt.
sp_ablage_links() {
  local d="$1" treffer st=0
  treffer="$(find -H "$d" -type l -print -quit 2>/dev/null)" || st=$?
  if [[ -n "$treffer" ]]; then sp_unklar+=("symbolischer Link in der Ablage"); fi
  if ((st != 0)); then sp_unklar+=("Ablage nicht auf Links durchsuchbar"); fi
}

# Ein Datenverzeichnis ohne jeden Eintrag zeigt keinen Stand, den die Suche prüfen könnte (falsch gesetzter Pfad, frischer Host):
# unklar. Ein betriebener Stand hat Ablagedateien; der Kandidat ohne frühere Daten hat nichts, worauf ein Abbild-Rückweg führte.
sp_ablage_leer() {
  local d="$1" treffer st=0
  treffer="$(find -H "$d" -mindepth 1 -print -quit 2>/dev/null)" || st=$?
  if ((st != 0)); then sp_unklar+=("Ablage nicht auf Inhalt durchsuchbar")
  elif [[ -z "$treffer" ]]; then sp_unklar+=("Datenverzeichnis leer"); fi
}

# Die Schlüsselepoche entsteht erst mit dem ersten Sicherungsschlüssel; ein betriebener Stand ohne Schlüssel hat sie nicht und
# ist unbedenklich. Hat aber die Ablage schon die Bindung dazu (centric-sitzungen/skbindung, nur zusammen mit der Epoche angelegt),
# muss sie im Zustandsverzeichnis stehen: fehlt sie, ist das Zustandsverzeichnis nicht das, zu dem die Ablage gehört (falscher Pfad,
# nicht eingehängt, ersetzt), und die Widerrufbücher darin sind nicht belastbar: unklar.
sp_bindung() {
  local b="$1/centric-sitzungen/skbindung.json" e="$2/schluessel-epoche.json"
  if [[ -e "$b" || -L "$b" ]] && [[ ! -e "$e" && ! -L "$e" ]]; then
    sp_unklar+=("Schlüsselepoche fehlt trotz Bindung in der Ablage")
  fi
}

# Trägt das Ziel den P0-Schutz? Zuerst ein Probelauf ohne Netz, ohne Volume, schreibgeschützt, ohne Rechte; er prüft nur, ob die beiden
# Module im Abbild liegen (WORKDIR /app, COPY server ./server): Ausgang 0 = ja, 1 = nein (Datei fehlt). Jeder andere Ausgang heißt, dass der
# Probelauf technisch nicht möglich war (kein test im Abbild, Start verweigert, Docker-Fehler); dann ein Rückfall ohne Ausführung im Abbild
# (docker create und cp der beiden Dateien, der Behälter wird nicht gestartet und danach entfernt). Scheitert auch das: unklar.
# SP_PROBE hält "ja", "nein" oder "unklar" (nicht feststellbar); der Rückgabewert ist 0 nur bei "ja". Beides ungleich "ja" verweigert.
SP_PROBE=""
SP_DATEIEN=(widerrufstand.mjs widerrufstand-tor.mjs)
sp_ziel_traegt_p0() {
  local rc=0 cid="" f fehlt=0
  SP_PROBE="unklar"
  docker run --rm --pull never --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
    --entrypoint test "$ref" -f "/app/server/lib/${SP_DATEIEN[0]}" -a -f "/app/server/lib/${SP_DATEIEN[1]}" >/dev/null 2>&1 || rc=$?
  case "$rc" in
    0) SP_PROBE="ja"; return 0 ;;
    1) SP_PROBE="nein"; return 1 ;;
  esac
  cid="$(docker create --pull never --network none "$ref" 2>/dev/null)" || return 1
  [[ "$cid" =~ ^[0-9a-zA-Z]{8,64}$ ]] || return 1
  for f in "${SP_DATEIEN[@]}"; do
    docker cp "$cid:/app/server/lib/$f" - >/dev/null 2>&1 || fehlt=1
  done
  docker rm -f "$cid" >/dev/null 2>&1 || true
  if ((fehlt)); then SP_PROBE="nein"; return 1; fi
  SP_PROBE="ja"
  return 0
}

sp_verweigern() { # $1 Meldung, $2 Protokolltext (feste Wörter)
  fehler "$AKTION VERWEIGERT (Rücksprungsperre): $1"
  if [[ "$SP_PROBE" == unklar ]]; then
    fehler "Ob das Ziel $ziel den P0-Schutz des Widerrufstands trägt, ist nicht feststellbar (Probelauf und Rückfall scheiterten): gilt als nicht geschützt."
  else
    fehler "Das Ziel $ziel trägt den P0-Schutz des Widerrufstands nicht."
  fi
  if [[ -n "$pruefart" ]]; then
    [[ -n "$soll_id" ]] || fehler "Das Abbild liegt lokal nicht vor: bewusst per Digest holen (docker pull) und die Prüfung wiederholen."
    fehler "Ausgeliefert wird ein Abbild mit P0-Schutz; sonst bleibt der Dienst aus (R0)."
  else
    fehler "$R0_RUECKWEG"
  fi
  fehler "$R0_HINWEIS"
  ((trocken)) || protokoll "verweigert: rücksprungsperre: $2"
  exit 3
}

sp_pruefen() {
  local art="$1" d z art_sp sp_liste="" un_liste="" n_sp=0 n_un=0 name="Rücksprungsperre"
  [[ "$art" == ruecksprung ]] || name="Auslieferungsprüfung (Rücksprungschutz)"
  d="$(sp_pfad "$DATEN_PFAD")"
  z="$(sp_pfad "$ZUSTAND_PFAD")"
  if [[ -d "$d" && -r "$d" && -x "$d" ]]; then
    sp_ablage_schluessel "$d" 'widerrufbuch%3Ahoechststand.json*' "Höchststand in der Ablage"
    sp_ablage_schluessel "$d" 'widerrufstand%3Asperre.json*' "Sperrvermerk in der Ablage"
    sp_ruhende_zugaenge "$d"
    sp_ablage_links "$d"
    sp_ablage_leer "$d"
  else
    sp_unklar+=("Datenverzeichnis nicht lesbar")
  fi
  if [[ -d "$z" && -r "$z" && -x "$z" ]]; then
    sp_zustand_dateien "$z"
    sp_buecher "$z"
    sp_epoche "$z"
  else
    sp_unklar+=("Zustandsverzeichnis nicht lesbar")
  fi
  if [[ -d "$d" && -r "$d" && -x "$d" && -d "$z" && -r "$z" && -x "$z" ]]; then sp_bindung "$d" "$z"; fi

  if ((${#sp_spuren[@]} == 0 && ${#sp_unklar[@]} == 0)); then
    # Die Auslieferung verlangt den P0-Schutz für jedes Ziel, auch ohne Spur und bei eindeutigem Zustand (ZM-E2 B);
    # nur neustart (ZM-E5) und der Rücksprung selbst bleiben ausgenommen.
    if [[ "$art" == ausliefern ]]; then
      sp_ziel_traegt_p0 || sp_verweigern "Auslieferung verlangt den P0-Schutz für jedes Ziel, auch ohne Spur des neueren Stands" "ohne spur: p0-schutz fehlt am ziel"
      hinweis "$name: keine Spur des neueren Stands, Zustand eindeutig lesbar, das Ziel trägt den P0-Schutz."
      return 0
    fi
    hinweis "$name: keine Spur des neueren Stands in data/ und zustand/, Zustand eindeutig lesbar."
    return 0
  fi
  if ((${#sp_spuren[@]} > 0)); then
    while IFS= read -r art_sp; do sp_liste="${sp_liste:+$sp_liste; }$art_sp"; n_sp=$((n_sp + 1)); done < <(printf '%s\n' "${sp_spuren[@]}" | sort -u)
  fi
  if ((${#sp_unklar[@]} > 0)); then
    while IFS= read -r art_sp; do un_liste="${un_liste:+$un_liste; }$art_sp"; n_un=$((n_un + 1)); done < <(printf '%s\n' "${sp_unklar[@]}" | sort -u)
  fi
  if sp_ziel_traegt_p0; then
    hinweis "$name: Spuren/Unklarheit (${sp_liste:-keine}${un_liste:+; unklar: $un_liste}), aber das Ziel trägt den P0-Schutz — die Sperre greift nicht, das Ziel prüft den Widerrufstand selbst."
    return 0
  fi
  local meldung="" protokolltext=""
  if ((n_sp > 0)); then meldung="Spuren des neueren Stands: $sp_liste"; protokolltext="spuren: $sp_liste"; fi
  if ((n_un > 0)); then
    meldung="${meldung:+$meldung — }Zustand nicht eindeutig lesbar: $un_liste"
    protokolltext="${protokolltext:+$protokolltext; }unklar: $un_liste"
  fi
  sp_verweigern "$meldung" "$protokolltext"
}
case "$pruefart" in
  schutz) [[ -n "$soll_id" ]] && sp_ziel_traegt_p0 && exit 0; exit 3 ;;
  ausliefern | neustart) sp_pruefen "$pruefart"; exit 0 ;;
esac
sp_pruefen ruecksprung

# 3. .env
envdatei="$CENTRIC_VERZ/.env"
if [[ ! -f "$envdatei" ]]; then
  fehler "$envdatei fehlt"; exit 4
fi
if grep -Eq '^[[:space:]]*(export[[:space:]]+)?IMAGE_TAG=' "$envdatei"; then
  fehler "$envdatei enthält noch IMAGE_TAG — wird nicht mehr unterstützt."
  fehler "Erst die Migration auf IMAGE_DIGEST durchführen (BEREITSTELLUNG.md, Schritt 3.3)."
  exit 4
fi
bisher="$(env_wert "$envdatei" IMAGE_DIGEST)"
stempel="$(date -u +%Y%m%dT%H%M%SZ)"
sicherung="$envdatei.vor-ruecksprung-$stempel"

if ((trocken)); then
  # W96: auch der Trockenlauf prüft die aufgelöste Konfiguration mit dem Ziel (nur lesend, ohne Protokoll).
  if ! IMAGE_DIGEST="$ziel" "$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" config --trocken; then
    fehler "Trockenlauf: Rücksprung würde verweigert — Härtung der aufgelösten Konfiguration weicht ab (F14e)."
    exit 3
  fi
  hinweis "TROCKENLAUF — es wird nichts verändert."
  hinweis "  Ziel:        $ziel (Status vorherig, geprüft)"
  hinweis "  .env:        IMAGE_DIGEST=${bisher:-<leer>}  →  IMAGE_DIGEST=$ziel"
  hinweis "  Sicherung:   $sicherung"
  hinweis "  Befehl:      docker compose up -d --pull never $CENTRIC_DIENST"
  hinweis "  Danach:      warten auf healthy (höchstens ${WARTEZEIT}s), Bild-ID = $soll_id"
  exit 0
fi

if [[ "$bisher" == "$ziel" ]]; then
  warnung "IMAGE_DIGEST steht bereits auf $ziel — Container wird trotzdem abgeglichen."
fi

if ! IMAGE_DIGEST="$ziel" "$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" config; then
  fehler "Rücksprung verweigert: Härtung der aufgelösten Konfiguration weicht ab (F14e). Nichts geändert."
  fehler "$R0_HINWEIS"
  protokoll "verweigert: haertung config nach=$ziel"
  exit 3
fi

cp -p "$envdatei" "$sicherung"
neu="$(mktemp "$CENTRIC_VERZ/.env.neu.XXXXXX")"
trap 'rm -f "$neu"' EXIT
chmod 600 "$neu"
# Alle Zuweisungen (auch "export IMAGE_DIGEST=", auch mehrfache) durch genau
# eine ersetzen, an der Stelle der ersten; fehlt sie, anhängen.
awk -v z="$ziel" '
  /^[[:space:]]*(export[[:space:]]+)?IMAGE_DIGEST=/ {
    if (!gesetzt) { print "IMAGE_DIGEST=" z; gesetzt = 1 }
    next
  }
  { print }
  END { if (!gesetzt) print "IMAGE_DIGEST=" z }
' "$envdatei" >"$neu"
# Rechte und (soweit ohne Root möglich) Eigentümer der bisherigen .env übernehmen.
chmod --reference="$envdatei" "$neu" 2>/dev/null || chmod 600 "$neu"
chown --reference="$envdatei" "$neu" 2>/dev/null || true
mv -f "$neu" "$envdatei"
protokoll "start von=${bisher:-leer} nach=$ziel sicherung=$(basename "$sicherung")"
hinweis ".env: IMAGE_DIGEST=$ziel (vorher ${bisher:-leer}, Kopie $(basename "$sicherung"))"

fehlschlag() {
  fehler "Rücksprung FEHLGESCHLAGEN: $*"
  fehler "$R0_HINWEIS"
  fehler "Vorige .env liegt in $sicherung."
  protokoll "fehlgeschlagen: $*"
  exit 1
}

# 4. starten (kein Pull). IMAGE_DIGEST ausdrücklich setzen: eine Variable
# aus der Shell ginge sonst der .env vor (oben bereits ausgeschlossen).
if ! IMAGE_DIGEST="$ziel" compose up -d --pull never "$CENTRIC_DIENST"; then
  fehlschlag "docker compose up -d --pull never $CENTRIC_DIENST"
fi

# 5. auf healthy warten
zustand=""
start=$SECONDS
while :; do
  zustand="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}ohne-healthcheck{{end}}' "$CENTRIC_DIENST" 2>/dev/null || true)"
  case "$zustand" in
    healthy) break ;;
    unhealthy | ohne-healthcheck | "") fehlschlag "Container $CENTRIC_DIENST ist '${zustand:-nicht vorhanden}'" ;;
  esac
  if ((SECONDS - start >= WARTEZEIT)); then
    fehlschlag "nach ${WARTEZEIT}s nicht healthy (zuletzt '$zustand')"
  fi
  sleep "$TAKT"
done

lauf_id="$(docker inspect --format '{{.Image}}' "$CENTRIC_DIENST" 2>/dev/null || true)"
if [[ -z "$soll_id" || "$lauf_id" != "$soll_id" ]]; then
  fehlschlag "laufendes Bild $lauf_id ist nicht das Ziel $ref ($soll_id)"
fi
# W96: Weicht der gestartete Container ab, selbst R0 auslösen (wie deploy.sh) — ein ungehärteter Dienst läuft nicht weiter.
if ! "$FREIGABE_SKRIPT_VERZ/haertung-pruefen.sh" container; then
  grund="Härtung des gestarteten Containers weicht ab (F14e)"
  fehler "Rücksprung FEHLGESCHLAGEN: $grund — R0 wird ausgelöst (abschalten.sh)."
  fehler "Vorige .env liegt in $sicherung."
  if CENTRIC_DEPLOY_SPERRE_GEHALTEN=1 "$FREIGABE_SKRIPT_VERZ/abschalten.sh"; then
    protokoll "fehlgeschlagen: $grund, R0 erreicht"
    exit 1
  fi
  protokoll "fehlgeschlagen: $grund, R0 NICHT sicher erreicht"
  fehler "$R0_HINWEIS"
  exit 8
fi

protokoll "erfolgreich nach=$ziel bild-id=$lauf_id"
hinweis "Rücksprung erfolgreich: $CENTRIC_DIENST läuft healthy auf $ziel"
hinweis "Jetzt FREIGEGEBENE-IMAGES.md anpassen: $ziel → aktiv; das verlassene Bild → gesperrt (mit Grund)."
