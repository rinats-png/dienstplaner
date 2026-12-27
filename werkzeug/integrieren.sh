#!/usr/bin/env bash
# Kontrollierte Integration: Merge -> Prüfungen -> (optional) Push, als EINE überprüfbare Abfolge (Betreiber 06.12.2026, „Code-Mode-Prinzip“).
# Keine Plattform, kein modellgenerierter Code: festes Skript, jede Stufe mit Rückgabecode, Zeitgrenze und vollständigem Protokoll.
#
#   werkzeug/integrieren.sh <zweig> <commit-sha> [--push]
#
# W231: Gemergt und geprüft wird in einem eigenen, dauerhaften Integrations-Worktree (abgekoppelter HEAD auf <remote>/<Ziel>, Standard <Hauptcheckout>-integration
# neben dem Hauptcheckout). Der aufrufende Checkout wird weder verändert noch geprüft: dort kann während des Laufs weiter committet und gepusht werden.
# Seine unveröffentlichten Commits sind NICHT Teil der Integration; nach dem Lauf dort `git pull --rebase`.
#
# Reichweite: Diese Regeln schützen gegen Versehen (falscher Checkout, veraltetes Skript, vergessene Testvariable, Abbruch mitten im Lauf). Sie sind KEIN Schutz
# gegen einen Menschen oder Agenten mit Schreibrecht: wer die Freigabendatei, PATH/HOME, die gemeinsame .git oder das Remote ändern kann, kann sie umgehen.
# Erstumstellung (W231): Das Skript läuft nur, wenn es mit <remote>/<Ziel>:werkzeug/integrieren.sh übereinstimmt. Die Integration von W231 selbst und jeder
#   späteren Änderung an diesem Skript macht deshalb die bisher veröffentlichte Fassung (aus einem Checkout auf dem Zielstand); danach dort `git pull --rebase`.
#   Es gibt bewusst keinen Schalter, der den Vergleich abstellt.
#
# Voraussetzungen (jede verletzte Voraussetzung bricht VOR jeder Änderung ab, Rückgabecode in Klammern):
#   (10) kein zweiter Integrationslauf gleichzeitig (flock auf der gemeinsamen .git);
#   (2)  mit --push keine Variable, die Prüfungen, Freigaben, Ziel oder Ablage ersetzt (siehe unten);
#   (11) dieses Skript ist die veröffentlichte Fassung, Git-Autor und Committer sind explizit konfiguriert;
#   (11) Integrations-Worktree: nicht vorhanden (wird angelegt) oder von diesem Skript angelegt (Marke), abgekoppelter HEAD, sauber, node_modules kein Link;
#   (13) Review-Freigabe für den EXAKTEN Commit: Zeile `<sha40> <paketkennung> <review>` in der Freigabendatei (Standard .werkzeuge/integration-freigaben.txt,
#        `review` = `ja` oder `nicht-noetig:<Grund>`); der Zweig origin/<zweig> muss genau auf diesem Commit stehen;
#   (15) kein Eingriff in geschützte Pfade (deploy/, Dockerfile, .github/workflows/, tor/, pruefungen/edeploy1-*) und das E-8-Bündel (Tag e8-buendel-2026-12-05) bleibt unverändert,
#        sonst nur mit CENTRIC_GESCHUETZT_OK=1 (ausdrückliche Betreiberentscheidung).
# Ablauf: Merge --no-ff (Konflikt -> merge --abort, 12) -> bei geändertem package-lock.json/Node `npm ci` im Worktree -> Prüfstufen nacheinander
#   (jede mit Zeitgrenze; Fehler -> Rückbau auf den Ausgangsstand, 20) -> Arbeitsbaum muss sauber sein (14) -> Push ohne Force, nur mit --push (21 bei Fehlschlag).
# Zielzweig während des Laufs vorgerückt (nie ein ungeprüfter Mischstand):
#   - nur Änderungen unter docs/ und reines Vorspulen: Merge wird auf dem neuen Stand neu erzeugt, danach Doku-Nachprüfung (Inventur, Kennzahlen und alle
#     Testdateien, die docs oder das Dateiverzeichnis lesen); höchstens CENTRIC_NACHSETZEN_MAX-mal (Standard 3);
#   - jede andere Änderung, umgeschriebener Verlauf, Konflikt oder zu häufiges Vorrücken: Abbruch 14, nichts gepusht; Lauf neu starten.
# Signale: TERM/INT/HUP beenden die Prozessgruppe der laufenden Stufe, nehmen den Merge zurück und geben die Sperre frei (130). Nach SIGKILL gibt es das nicht;
#   die Sperre bleibt dann, solange Stufenprozesse leben. Prozesse, die eine eigene Sitzung starten, werden nicht erfasst. Ein beim Anlegen abgebrochener
#   Integrations-Worktree wird beim nächsten Lauf entfernt und neu angelegt.
# Freigaben und Ergebnisse liegen immer im HAUPTcheckout (.werkzeuge/), gleich aus welchem Checkout aufgerufen wird.
# Ausgabe: Protokoll und Zusammenfassung unter ${CENTRIC_ERGEBNIS}; die Zusammenfassung enthält die Kennung, jeden Rückgabecode
#   und endet mit `INTEGRATION-ENDE rc=<n> <kennung>`.
# Umgebung: CENTRIC_STUFE_ZEIT (Sekunden je Stufe, Standard 1500), CENTRIC_NACHSETZEN_MAX, CENTRIC_GESCHUETZT_OK.
#   Nur OHNE --push erlaubt (Probeläufe): CENTRIC_STUFEN / CENTRIC_NACHSTUFEN (eigene Stufen "name::befehl;;name::befehl"), CENTRIC_INSTALL (Ersatz für npm ci),
#   CENTRIC_FREIGABEN, CENTRIC_ERGEBNIS, CENTRIC_ZIEL (Standard integration/lokal), CENTRIC_REMOTE (Standard origin), CENTRIC_INTEGRATION_WT.
# Tempo (ci/integration-tempo): Stufe vitest-schnell (feste Liste billiger Konsistenz-/Drift-Prüfdateien) läuft vor dem Volllauf und macht den Volllauf nicht entbehrlich; vitest und
#   vitest-doku laufen mit --maxWorkers=6 (vorher 3). Rückfall: wird eine Stufe mit 6 Workern rot und der Verdacht ist Last/Zeitfrist, zurück auf --maxWorkers=3 (Wert in STUFEN und
#   NACHSTUFEN); ein roter Lauf wird nie unverändert wiederholt, bis er grün wird.
# Dieser Prüfablauf schreibt nur in ein lokales Bare-Repository. Für GitHub gelten Pull Requests und Branch-Schutz.
{ # alles in einem Block: bash liest ihn vollständig, ein `git pull` im aufrufenden Checkout kann den laufenden Lauf nicht verändern
set -u
ZWEIG="${1:-}"; SHA="${2:-}"; PUSH=0; [ "${3:-}" = "--push" ] && PUSH=1
[ -n "$ZWEIG" ] && [ -n "$SHA" ] || { echo "Aufruf: werkzeug/integrieren.sh <zweig> <commit-sha> [--push]"; exit 2; }
if [ "$PUSH" = 1 ]; then
  for v in CENTRIC_STUFEN CENTRIC_NACHSTUFEN CENTRIC_INSTALL CENTRIC_FREIGABEN CENTRIC_ERGEBNIS CENTRIC_ZIEL CENTRIC_REMOTE CENTRIC_INTEGRATION_WT; do
    [ -z "${!v+x}" ] || { echo "ABBRUCH: $v ist zusammen mit --push nicht erlaubt (nur Probeläufe ohne Push). Nichts verändert."; exit 2; }
  done
fi
SELBST=$(realpath "$0") || exit 2
ROOT=$(git rev-parse --show-toplevel) || exit 2; cd "$ROOT" || exit 2
GITDIR=$(realpath "$(git rev-parse --git-common-dir)")
HAUPT=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
ZIEL="${CENTRIC_ZIEL:-integration/lokal}"; REMOTE="${CENTRIC_REMOTE:-origin}"
if [ "$PUSH" = 1 ]; then
  zielpfad=$(git remote get-url --push --all "$REMOTE") || exit 2
  if [[ "$zielpfad" != /* || "$zielpfad" == *$'\n'* ]] || [ ! -d "$zielpfad" ] ||
     [ "$(git --git-dir="$zielpfad" rev-parse --is-bare-repository 2>/dev/null)" != true ]; then
    echo "ABBRUCH: Push nur in ein lokales Bare-Repository."; exit 2
  fi
fi
ERG=$(realpath -m "${CENTRIC_ERGEBNIS:-$HAUPT/.werkzeuge/integration}"); FREI=$(realpath -m "${CENTRIC_FREIGABEN:-$HAUPT/.werkzeuge/integration-freigaben.txt}")
WT=$(realpath -m "${CENTRIC_INTEGRATION_WT:-${HAUPT}-integration}")
ZEIT="${CENTRIC_STUFE_ZEIT:-1500}"; NACHMAX="${CENTRIC_NACHSETZEN_MAX:-3}"
mkdir -p "$ERG"
KENNUNG="int-$(date +%Y%m%dT%H%M%S)-${SHA:0:8}"; LOG="$ERG/$KENNUNG.log"; ZUS="$ERG/$KENNUNG.zusammenfassung.txt"
: > "$LOG"; : > "$ZUS"
log() { echo "$*" | tee -a "$LOG" >> "$ZUS"; }
ende() { local rc=$1; shift; log "$*"; echo "INTEGRATION-ENDE rc=$rc $KENNUNG" | tee -a "$LOG" >> "$ZUS"; echo "Zusammenfassung: $ZUS"; exit "$rc"; }
# im Hintergrund mit `wait`, damit ein Signal sofort wirkt; `timeout` führt eine eigene Prozessgruppe (Gruppen-ID = seine PID)
STUFE_PID=""; MERGE=""; BASIS=""; PHASE=""
in_node() { local rc; timeout "$ZEIT" bash -c "source ~/.nvm/nvm.sh >/dev/null 2>&1; nvm use 22 >/dev/null 2>&1; $1" & STUFE_PID=$!; wait "$STUFE_PID"; rc=$?; STUFE_PID=""; return "$rc"; }
abgebrochen() {
  trap '' TERM INT HUP
  if [ -n "$STUFE_PID" ]; then
    kill -TERM -- "-$STUFE_PID" "$STUFE_PID" 2>/dev/null
    local i; for i in $(seq 50); do kill -0 -- "-$STUFE_PID" 2>/dev/null || break; sleep 0.1; done
    kill -KILL -- "-$STUFE_PID" 2>/dev/null; log "Prozessgruppe der laufenden Stufe beendet."
  fi
  [ -z "$MERGE" ] || [ "$PHASE" = push ] || zurueck
  [ "$PHASE" != push ] || log "Signal während des Push: am Remote prüfen, ob $MERGE angekommen ist."
  flock -u 9
  ende 130 "ABBRUCH durch Signal $1."
}
# Der Koordinator holt und pusht währenddessen selbst: kurzzeitig gesperrte Refs sind kein Grund, einen langen Lauf zu verwerfen
holen() { local i out; for i in 1 2 3; do out=$(timeout 60 git -c gc.auto=0 fetch -q "$REMOTE" 2>&1) && return 0; [ "$i" = 3 ] || sleep 5; done; echo "$out"; return 1; }
dateien() { git -c core.quotepath=off diff --no-renames --name-only "$@"; }

log "Kennung $KENNUNG · Zweig $ZWEIG · Commit $SHA · Ziel $ZIEL · Push=$PUSH · Integrations-Worktree $WT"
# (10) Sperre gegen parallele Integration
exec 9>"$GITDIR/centric-integration.lock"
flock -n 9 || ende 10 "ABBRUCH: ein anderer Integrationslauf hält die Sperre ($GITDIR/centric-integration.lock)."
for s in TERM INT HUP; do trap "abgebrochen $s" "$s"; done

# (11) Ausgangsstand und Integrations-Worktree
out=$(holen) || ende 11 "ABBRUCH: fetch fehlgeschlagen: $out"
AUSGANG=$(git rev-parse -q --verify "$REMOTE/$ZIEL") || ende 11 "ABBRUCH: $REMOTE/$ZIEL nicht gefunden."
[ "$(git hash-object --no-filters "$SELBST")" = "$(git rev-parse -q --verify "$AUSGANG:werkzeug/integrieren.sh")" ] \
  || ende 11 "ABBRUCH: $SELBST weicht von $REMOTE/$ZIEL:werkzeug/integrieren.sh ab. Checkout auf den Zielstand bringen und von dort aufrufen (Erstumstellung: siehe Skriptkopf)."
BUENDEL_VORHER=$(git rev-parse -q --verify refs/tags/e8-buendel-2026-12-05 2>/dev/null || echo "-")
[ "$WT" != "$(realpath "$ROOT")" ] && [ "$WT" != "$(realpath -m "$HAUPT")" ] || ende 11 "ABBRUCH: Integrations-Worktree $WT ist der aufrufende Checkout bzw. der Hauptcheckout."
# Anlage-Vermerk: steht von vor `worktree add` bis nach dem Setzen der Marke. Passt er und fehlt die Marke, wurde die Anlage abgebrochen.
ANLAGE="$GITDIR/centric-integrationsworktree.anlage"; HEILEN=0
if [ "$(cat "$ANLAGE" 2>/dev/null)" = "$WT" ] && [ ! -f "$(git -C "$WT" rev-parse --absolute-git-dir 2>/dev/null)/centric-integrationsworktree" ] \
  && ! git -C "$WT" symbolic-ref -q HEAD >/dev/null 2>&1; then HEILEN=1; fi
if [ "$HEILEN" = 0 ] && [ -e "$WT" ]; then
  [ "$(git -C "$WT" rev-parse --show-toplevel 2>/dev/null)" = "$WT" ] && [ "$(cd "$WT" && realpath "$(git rev-parse --git-common-dir)")" = "$GITDIR" ] \
    && [ -f "$(git -C "$WT" rev-parse --absolute-git-dir)/centric-integrationsworktree" ] || ende 11 "ABBRUCH: $WT existiert, ist aber kein von diesem Skript angelegter Integrations-Worktree. Nichts verändert."
  ! git -C "$WT" symbolic-ref -q HEAD >/dev/null || ende 11 "ABBRUCH: im Integrations-Worktree ist ein Zweig ausgecheckt (erwartet: abgekoppelter HEAD)."
  SCHMUTZ=$(git -C "$WT" status --porcelain) || ende 11 "ABBRUCH: Status des Integrations-Worktrees nicht lesbar."
  [ -z "$SCHMUTZ" ] && ! git -C "$WT" rev-parse -q --verify MERGE_HEAD >/dev/null || ende 11 "ABBRUCH: Integrations-Worktree nicht sauber: $(echo "$SCHMUTZ" | head -5 | tr '\n' ';') Nach Prüfung entfernen: git worktree remove --force $WT"
  [ ! -L "$WT/node_modules" ] || ende 11 "ABBRUCH: $WT/node_modules ist ein Link (release-pruefung scheitert daran). Link entfernen."
fi
VORAUS=$(git rev-list --count "$AUSGANG..refs/heads/$ZIEL" 2>/dev/null || echo 0)
[ "$VORAUS" = 0 ] || log "Hinweis: $VORAUS lokale(r) Commit(s) auf $ZIEL sind nicht veröffentlicht und nicht Teil dieser Integration."

# Keine automatisch aus dem System geschätzte oder vom Skript erfundene Commit-Identität.
for IDENT in GIT_AUTHOR_IDENT GIT_COMMITTER_IDENT; do
  git -c user.useConfigOnly=true var "$IDENT" >/dev/null 2>&1 || ende 11 "ABBRUCH: Git-Identität fehlt ($IDENT)."
done

# (13) exakter Commit und Review-Freigabe
SPITZE=$(git rev-parse -q --verify "$REMOTE/$ZWEIG" 2>/dev/null) || ende 13 "ABBRUCH: Zweig $REMOTE/$ZWEIG nicht gefunden."
VOLL=$(git rev-parse -q --verify "$SHA^{commit}" 2>/dev/null) || ende 13 "ABBRUCH: Commit $SHA unbekannt."
[ "$VOLL" = "$SPITZE" ] || ende 13 "ABBRUCH: $REMOTE/$ZWEIG steht auf $SPITZE, freigegeben ist aber $VOLL (Zweig hat sich nach der Freigabe geändert)."
[ -f "$FREI" ] || ende 13 "ABBRUCH: Freigabendatei $FREI fehlt."
ZEILE=$(awk -v s="$VOLL" '$1==s' "$FREI" | tail -1)
PAKET=$(echo "$ZEILE" | awk '{print $2}'); REVIEW=$(echo "$ZEILE" | awk '{print $3}')
[ -n "$PAKET" ] && { [ "$REVIEW" = "ja" ] || case "$REVIEW" in nicht-noetig:*) true;; *) false;; esac; } || ende 13 "ABBRUCH: keine gültige Review-Freigabe für $VOLL in $FREI (Zeile: '${ZEILE:-keine}')."
log "Freigabe: Paket $PAKET, Review $REVIEW"

# (15) geschützte Pfade (--no-renames: auch das Verschieben aus einem geschützten Pfad heraus zählt)
GEAENDERT=$(dateien "$AUSGANG"..."$VOLL")
if [ "${CENTRIC_GESCHUETZT_OK:-0}" != 1 ]; then
  GESCH=$(echo "$GEAENDERT" | grep -E '^(deploy/|Dockerfile$|\.github/workflows/|tor/|pruefungen/edeploy1-)' || true)
  [ -z "$GESCH" ] || ende 15 "ABBRUCH: Zweig ändert geschützte Pfade ohne ausdrückliche Betreiberentscheidung: $(echo "$GESCH" | head -5 | tr '\n' ' ')"
fi
log "Dateien im Zweig gegenüber Ausgangsstand: $(echo "$GEAENDERT" | grep -c .)"

# Integrations-Worktree auf den Ausgangsstand setzen; ab hier läuft alles dort
if [ "$HEILEN" = 1 ] && [ -e "$WT" ]; then
  # nur ein hier registrierter Worktree wird entfernt, sonst höchstens ein leeres Verzeichnis
  if git worktree list --porcelain | grep -qxF "worktree $WT"; then git worktree remove -f -f "$WT" >>"$LOG" 2>&1; else rmdir "$WT" 2>/dev/null; fi
  [ ! -e "$WT" ] || ende 11 "ABBRUCH: abgebrochene Anlage unter $WT nicht gefahrlos entfernbar. Verzeichnis prüfen."
  log "Abgebrochene Anlage des Integrations-Worktrees entfernt."
fi
if [ ! -e "$WT" ]; then
  F=(-f); [ "$HEILEN" = 0 ] || F=(-f -f)
  echo "$WT" > "$ANLAGE"
  git worktree add -q "${F[@]}" --detach "$WT" "$AUSGANG" >>"$LOG" 2>&1 || ende 11 "ABBRUCH: Integrations-Worktree $WT konnte nicht angelegt werden."
  : > "$(git -C "$WT" rev-parse --absolute-git-dir)/centric-integrationsworktree"
fi
rm -f "$ANLAGE"
cd "$WT" || ende 11 "ABBRUCH: $WT nicht betretbar."
git checkout -q --detach "$AUSGANG" >>"$LOG" 2>&1 || ende 11 "ABBRUCH: Integrations-Worktree konnte nicht auf $AUSGANG gesetzt werden."

BASIS=$AUSGANG
mergen() { git -c user.useConfigOnly=true merge --no-ff -q -m "Merge $ZWEIG ($PAKET, Review: $REVIEW)" "$VOLL" >>"$LOG" 2>&1; }
if ! mergen; then
  K=$(git diff --name-only --diff-filter=U | tr '\n' ' '); git merge --abort >>"$LOG" 2>&1
  ende 12 "ABBRUCH: Merge-Konflikt in: ${K:-(unbekannt)}. Merge zurückgenommen, nichts verändert."
fi
MERGE=$(git rev-parse HEAD); log "Merge-Commit $MERGE"
zurueck() { # nur den eigenen, unveröffentlichten Merge-Commit im Integrations-Worktree zurücknehmen
  if [ "$(git rev-parse HEAD)" = "$MERGE" ] && ! git symbolic-ref -q HEAD >/dev/null; then git reset -q --hard "$BASIS" && log "Rückbau: Integrations-Worktree wieder auf $BASIS (Merge-Commit $MERGE verworfen)"; else log "WARNUNG: Rückbau nicht ausgeführt (HEAD des Integrations-Worktrees hat sich geändert)"; fi; }

# Abhängigkeiten: echtes node_modules im Worktree, passend zum gemergten package-lock.json und zur Node-Fassung
if [ -f package-lock.json ]; then
  SOLL="$(sha256sum package-lock.json | cut -d' ' -f1) $(in_node 'node -v')"; MARKE=node_modules/.centric-lockstand
  if [ "$(cat "$MARKE" 2>/dev/null)" != "$SOLL" ]; then
    rm -f "$MARKE"
    in_node "${CENTRIC_INSTALL:-npm ci --no-audit --no-fund --prefer-offline}" >>"$LOG" 2>&1; rc=$?
    log "Abhängigkeiten installiert rc=$rc"
    [ "$rc" = 0 ] || { zurueck; ende 20 "ABBRUCH: Installation der Abhängigkeiten fehlgeschlagen (rc=$rc). Kein Push."; }
    [ -d node_modules ] && echo "$SOLL" > "$MARKE"
  fi
fi

# Prüfstufen
stufen_aus() { printf '%s\n' "$1" | sed 's/;;/\n/g'; }
if [ -n "${CENTRIC_STUFEN:-}" ]; then mapfile -t STUFEN < <(stufen_aus "$CENTRIC_STUFEN"); else
STUFEN=(
 "inventur-konsole::node werkzeug/inventur-konsole-bauen.mjs --pruefen"
 "v4-inventar::node werkzeug/v4-inventar.mjs --streng"
 "typen::npm run -s pruefung:typen"
 "lint::npx eslint server src e2e werkzeug --quiet"
 "kennzahlen::node werkzeug/kennzahlen.mjs pruefen"
 "vitest-schnell::npx vitest run --maxWorkers=6 --exclude '.claude/**' --exclude '.werkzeuge/**' pruefungen/prozess-wachen.test.js pruefungen/ci-abdeckung.test.js pruefungen/sammelpruefung.test.js pruefungen/wcag-wp40.test.js pruefungen/verdrahtung.test.js pruefungen/doku.test.js pruefungen/varc-ausgangsstand.test.js pruefungen/arbeitssitzung.test.js pruefungen/intelligence-planer-auftrag.test.js pruefungen/release-pruefung.test.js pruefungen/drift-"
 "vitest::npx vitest run --maxWorkers=6 --exclude '.claude/**' --exclude '.werkzeuge/**'"
); fi
if [ -n "${CENTRIC_NACHSTUFEN:-}" ]; then mapfile -t NACHSTUFEN < <(stufen_aus "$CENTRIC_NACHSTUFEN"); else
NACHSTUFEN=(
 "inventur-konsole::node werkzeug/inventur-konsole-bauen.mjs --pruefen"
 "v4-inventar::node werkzeug/v4-inventar.mjs --streng"
 "kennzahlen::node werkzeug/kennzahlen.mjs pruefen"
 "vitest-doku::f=\$(grep -lE 'docs|ls-files|git grep' pruefungen/*.test.js) && npx vitest run --maxWorkers=6 --exclude '.claude/**' --exclude '.werkzeuge/**' \$f"
); fi

pruefen() { # Stufen ausführen, danach: sauberer Baum und unveränderter HEAD
  local s name befehl rc ab
  for s in "$@"; do
    name="${s%%::*}"; befehl="${s#*::}"
    echo "### Stufe $name: $befehl" >> "$LOG"
    in_node "$befehl" >> "$LOG" 2>&1; rc=$?
    log "Stufe $name rc=$rc"
    if [ "$rc" != 0 ]; then
      log "FEHLERZEILEN (vollständiges Protokoll: $LOG):"; grep -E "FAIL |error TS|Error:|✗|AssertionError" "$LOG" | sort -u | head -20 | tee -a "$ZUS"
      [ "$rc" = 124 ] && log "Zeitgrenze von ${ZEIT}s überschritten."
      zurueck; ende 20 "ABBRUCH: Stufe $name fehlgeschlagen (rc=$rc). Kein Push."
    fi
    # Stufe "typen" liefert bei Fehlern Text statt Rückgabecode: Zählen
    if [ "$name" = typen ] && grep -q "error TS" "$LOG"; then log "Stufe typen: TypeScript-Fehler im Protokoll"; zurueck; ende 20 "ABBRUCH: Typfehler. Kein Push."; fi
  done
  [ -z "$(git status --porcelain)" ] || { log "Unerwartete Änderungen im Arbeitsbaum: $(git status --porcelain | head -5 | tr '\n' ';')"; zurueck; ende 14 "ABBRUCH: Prüfstufen haben den Arbeitsbaum verändert. Kein Push."; }
  [ "$(git rev-parse HEAD)" = "$MERGE" ] || ende 14 "ABBRUCH: HEAD hat sich während der Prüfung geändert. Kein Push, kein Rückbau."
}
pruefen "${STUFEN[@]}"

# Veröffentlichen: nur ein Merge, dessen Basis der aktuelle Remote-Stand ist
NACH=0
while true; do
  out=$(holen) || { zurueck; ende 14 "ABBRUCH: fetch vor Push fehlgeschlagen: $out"; }
  NEU=$(git rev-parse "$REMOTE/$ZIEL")
  if [ "$NEU" != "$BASIS" ]; then
    log "Remote $ZIEL hat sich während der Prüfung geändert ($BASIS -> $NEU)"
    git merge-base --is-ancestor "$BASIS" "$NEU" || { zurueck; ende 14 "ABBRUCH: Verlauf des Zielzweigs wurde umgeschrieben. Kein Push; neu beginnen."; }
    FREMD=$(dateien "$BASIS" "$NEU" | grep -v '^docs/' || true)
    [ -z "$FREMD" ] || { zurueck; ende 14 "ABBRUCH: parallele Änderung am Zielzweig außerhalb von docs/: $(echo "$FREMD" | head -5 | tr '\n' ' '). Kein Push; neu beginnen."; }
    NACH=$((NACH + 1))
    [ "$NACH" -le "$NACHMAX" ] || { zurueck; ende 14 "ABBRUCH: parallele Änderung, Zielzweig mehr als ${NACHMAX}-mal vorgerückt. Kein Push; neu beginnen."; }
    git checkout -q --detach "$NEU" >>"$LOG" 2>&1 || ende 14 "ABBRUCH: Integrations-Worktree konnte nicht auf $NEU gesetzt werden. Kein Push."
    BASIS=$NEU
    if ! mergen; then git merge --abort >>"$LOG" 2>&1; ende 14 "ABBRUCH: parallele Änderung unter docs/ steht im Konflikt mit dem Zweig. Kein Push; neu beginnen."; fi
    MERGE=$(git rev-parse HEAD); log "Nur docs/ geändert: neu aufgesetzt, Merge-Commit $MERGE; Doku-Nachprüfung"
    pruefen "${NACHSTUFEN[@]}"
    continue
  fi
  [ "$BUENDEL_VORHER" = "$(git rev-parse -q --verify refs/tags/e8-buendel-2026-12-05 2>/dev/null || echo "-")" ] || { zurueck; ende 15 "ABBRUCH: E-8-Bündel-Tag hat sich verändert."; }
  [ "$PUSH" = 1 ] || ende 0 "ERFOLG (ohne Push): alle Stufen grün, Merge $MERGE im Integrations-Worktree. Push mit --push wiederholen."
  PHASE=push
  out=$(GIT_ALLOW_PROTOCOL=file timeout 120 git push -q "$zielpfad" "$MERGE:refs/heads/$ZIEL" 2>&1); rc=$?
  [ "$rc" = 0 ] && ende 0 "ERFOLG: alle Stufen grün, gepusht nach $REMOTE/$ZIEL ($MERGE). Im eigenen Checkout: git pull --rebase."
  # abgelehnt, weil der Zielzweig gerade eben vorgerückt ist: oben erneut entscheiden; sonst Fehler
  PHASE=""
  holen >/dev/null && [ "$(git rev-parse "$REMOTE/$ZIEL")" != "$BASIS" ] && continue
  ende 21 "FEHLER beim Push (rc=$rc, kein Force): $out. Merge $MERGE bleibt im Integrations-Worktree; Prüfungen waren grün."
done
exit 1
}
