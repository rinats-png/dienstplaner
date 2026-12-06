#!/usr/bin/env bash
# Kontrollierte Integration: Merge -> Prüfungen -> (optional) Push, als EINE überprüfbare Abfolge (Betreiber 06.12.2026, „Code-Mode-Prinzip“).
# Keine Plattform, kein modellgenerierter Code: festes Skript, jede Stufe mit Rückgabecode, Zeitgrenze und vollständigem Protokoll.
#
#   werkzeug/integrieren.sh <zweig> <commit-sha> [--push]
#
# Voraussetzungen (jede verletzte Voraussetzung bricht VOR jeder Änderung ab, Rückgabecode in Klammern):
#   (10) kein zweiter Integrationslauf gleichzeitig (flock auf der gemeinsamen .git);
#   (11) Ausgangsstand: Arbeitsbaum sauber, Zielzweig ausgecheckt, lokal gleich origin (kein Vorsprung, kein Rückstand);
#   (13) Review-Freigabe für den EXAKTEN Commit: Zeile `<sha40> <paketkennung> <review>` in der Freigabendatei (Standard .werkzeuge/integration-freigaben.txt,
#        `review` = `ja` oder `nicht-noetig:<Grund>`); der Zweig origin/<zweig> muss genau auf diesem Commit stehen;
#   (15) kein Eingriff in geschützte Pfade (deploy/, Dockerfile, .github/workflows/) und das E-8-Bündel (Tag e8-buendel-2026-12-05) bleibt unverändert,
#        sonst nur mit CENTRIC_GESCHUETZT_OK=1 (ausdrückliche Betreiberentscheidung).
# Abläufe: Merge --no-ff (Konflikt -> merge --abort, 12) -> Prüfstufen nacheinander (jede mit Zeitgrenze; Fehler -> lokaler Rückbau des eigenen Merge-Commits, 20)
#   -> Arbeitsbaum muss sauber sein und der Remote-Stand unverändert (14) -> Push ohne Force, nur mit --push, nur bei vollständigem Erfolg (21 bei Fehlschlag).
# Ausgabe: Protokoll und Zusammenfassung unter ${CENTRIC_ERGEBNIS}; die Zusammenfassung enthält die Kennung, jeden Rückgabecode und endet mit `INTEGRATION-ENDE rc=<n> <kennung>`.
# Umgebung: CENTRIC_ZIEL (Standard acc45/steuerung-archiv), CENTRIC_ERGEBNIS (Standard .werkzeuge/integration), CENTRIC_FREIGABEN, CENTRIC_STUFEN (nur Tests: eigene Stufen "name::befehl;;name::befehl"),
#   CENTRIC_STUFE_ZEIT (Sekunden je Stufe, Standard 1500), CENTRIC_REMOTE (Standard origin).
# Keine Produktionsauslieferung, kein Eingriff in Branch-Schutz: der Push geht in den Zielzweig, den die Regeln des Remote ohnehin schützen können; scheitert er, wird das berichtet.
set -u
ZWEIG="${1:-}"; SHA="${2:-}"; PUSH=0; [ "${3:-}" = "--push" ] && PUSH=1
[ -n "$ZWEIG" ] && [ -n "$SHA" ] || { echo "Aufruf: werkzeug/integrieren.sh <zweig> <commit-sha> [--push]"; exit 2; }
ROOT=$(git rev-parse --show-toplevel) || exit 2; cd "$ROOT" || exit 2
GITDIR=$(git rev-parse --git-common-dir)
ZIEL="${CENTRIC_ZIEL:-acc45/steuerung-archiv}"; REMOTE="${CENTRIC_REMOTE:-origin}"
ERG="${CENTRIC_ERGEBNIS:-.werkzeuge/integration}"; FREI="${CENTRIC_FREIGABEN:-.werkzeuge/integration-freigaben.txt}"
ZEIT="${CENTRIC_STUFE_ZEIT:-1500}"
mkdir -p "$ERG"
KENNUNG="int-$(date +%Y%m%dT%H%M%S)-${SHA:0:8}"; LOG="$ERG/$KENNUNG.log"; ZUS="$ERG/$KENNUNG.zusammenfassung.txt"
: > "$LOG"; : > "$ZUS"
log() { echo "$*" | tee -a "$LOG" >> "$ZUS"; }
ende() { local rc=$1; shift; log "$*"; echo "INTEGRATION-ENDE rc=$rc $KENNUNG" | tee -a "$LOG" >> "$ZUS"; echo "Zusammenfassung: $ZUS"; exit "$rc"; }

log "Kennung $KENNUNG · Zweig $ZWEIG · Commit $SHA · Ziel $ZIEL · Push=$PUSH"
# (10) Sperre gegen parallele Integration
exec 9>"$GITDIR/centric-integration.lock"
flock -n 9 || ende 10 "ABBRUCH: ein anderer Integrationslauf hält die Sperre ($GITDIR/centric-integration.lock)."

# (11) Ausgangsstand
[ "$(git branch --show-current)" = "$ZIEL" ] || ende 11 "ABBRUCH: ausgecheckt ist '$(git branch --show-current)', erwartet '$ZIEL'."
[ -z "$(git status --porcelain)" ] || ende 11 "ABBRUCH: Arbeitsbaum nicht sauber: $(git status --porcelain | head -5 | tr '\n' ';')"
out=$(timeout 60 git -c gc.auto=0 fetch -q "$REMOTE" 2>&1) || ende 11 "ABBRUCH: fetch fehlgeschlagen (rc=$?): $out"
AUSGANG=$(git rev-parse HEAD)
[ "$AUSGANG" = "$(git rev-parse "$REMOTE/$ZIEL")" ] || ende 11 "ABBRUCH: lokaler Stand $(git rev-parse --short HEAD) ungleich $REMOTE/$ZIEL $(git rev-parse --short "$REMOTE/$ZIEL")."
BUENDEL_VORHER=$(git rev-parse -q --verify refs/tags/e8-buendel-2026-12-05 2>/dev/null || echo "-")

# (13) exakter Commit und Review-Freigabe
SPITZE=$(git rev-parse -q --verify "$REMOTE/$ZWEIG" 2>/dev/null) || ende 13 "ABBRUCH: Zweig $REMOTE/$ZWEIG nicht gefunden."
VOLL=$(git rev-parse -q --verify "$SHA^{commit}" 2>/dev/null) || ende 13 "ABBRUCH: Commit $SHA unbekannt."
[ "$VOLL" = "$SPITZE" ] || ende 13 "ABBRUCH: $REMOTE/$ZWEIG steht auf $SPITZE, freigegeben ist aber $VOLL (Zweig hat sich nach der Freigabe geändert)."
[ -f "$FREI" ] || ende 13 "ABBRUCH: Freigabendatei $FREI fehlt."
ZEILE=$(awk -v s="$VOLL" '$1==s' "$FREI" | tail -1)
PAKET=$(echo "$ZEILE" | awk '{print $2}'); REVIEW=$(echo "$ZEILE" | awk '{print $3}')
[ -n "$PAKET" ] && { [ "$REVIEW" = "ja" ] || case "$REVIEW" in nicht-noetig:*) true;; *) false;; esac; } || ende 13 "ABBRUCH: keine gültige Review-Freigabe für $VOLL in $FREI (Zeile: '${ZEILE:-keine}')."
log "Freigabe: Paket $PAKET, Review $REVIEW"

# (15) geschützte Pfade
GEAENDERT=$(git diff --name-only "$AUSGANG"..."$VOLL")
if [ "${CENTRIC_GESCHUETZT_OK:-0}" != 1 ]; then
  GESCH=$(echo "$GEAENDERT" | grep -E '^(deploy/|Dockerfile$|\.github/workflows/)' || true)
  [ -z "$GESCH" ] || ende 15 "ABBRUCH: Zweig ändert geschützte Pfade ohne ausdrückliche Betreiberentscheidung: $(echo "$GESCH" | head -5 | tr '\n' ' ')"
fi
log "Dateien im Zweig gegenüber Ausgangsstand: $(echo "$GEAENDERT" | grep -c .)"

# Merge
if ! git -c user.name=Claude -c user.email=noreply@anthropic.com merge --no-ff -q -m "Merge $ZWEIG ($PAKET, Review: $REVIEW)" "$VOLL" >>"$LOG" 2>&1; then
  K=$(git diff --name-only --diff-filter=U | tr '\n' ' '); git merge --abort >>"$LOG" 2>&1
  ende 12 "ABBRUCH: Merge-Konflikt in: ${K:-(unbekannt)}. Merge zurückgenommen, nichts verändert."
fi
MERGE=$(git rev-parse HEAD); log "Merge-Commit $MERGE"
zurueck() { # nur den eigenen, unveröffentlichten Merge-Commit zurücknehmen
  if [ "$(git rev-parse HEAD)" = "$MERGE" ] && [ "$(git rev-parse "$REMOTE/$ZIEL")" = "$AUSGANG" ]; then git reset -q --hard "$AUSGANG" && log "Rückbau: lokaler Stand wieder $AUSGANG (Merge-Commit $MERGE bleibt im Reflog)"; else log "WARNUNG: Rückbau nicht ausgeführt (HEAD oder Remote haben sich geändert)"; fi; }

# Prüfstufen
if [ -n "${CENTRIC_STUFEN:-}" ]; then mapfile -t STUFEN < <(printf '%s\n' "$CENTRIC_STUFEN" | sed 's/;;/\n/g'); else
STUFEN=(
 "inventur-konsole::node werkzeug/inventur-konsole-bauen.mjs --pruefen"
 "v4-inventar::node werkzeug/v4-inventar.mjs --streng"
 "typen::npm run -s pruefung:typen"
 "lint::npx eslint server src e2e werkzeug --quiet"
 "kennzahlen::node werkzeug/kennzahlen.mjs pruefen"
 "vitest::npx vitest run --maxWorkers=3 --exclude '.claude/**' --exclude '.werkzeuge/**'"
); fi
for s in "${STUFEN[@]}"; do
  name="${s%%::*}"; befehl="${s#*::}"
  echo "### Stufe $name: $befehl" >> "$LOG"
  timeout "$ZEIT" bash -c "source ~/.nvm/nvm.sh >/dev/null 2>&1; nvm use 22 >/dev/null 2>&1; $befehl" >> "$LOG" 2>&1; rc=$?
  log "Stufe $name rc=$rc"
  if [ "$rc" != 0 ]; then
    log "FEHLERZEILEN (vollständiges Protokoll: $LOG):"; grep -E "FAIL |error TS|Error:|✗|AssertionError" "$LOG" | sort -u | head -20 | tee -a "$ZUS"
    [ "$rc" = 124 ] && log "Zeitgrenze von ${ZEIT}s überschritten."
    zurueck; ende 20 "ABBRUCH: Stufe $name fehlgeschlagen (rc=$rc). Kein Push."
  fi
  # Stufe "typen" liefert bei Fehlern Text statt Rückgabecode: Zählen
  if [ "$name" = typen ] && grep -q "error TS" "$LOG"; then log "Stufe typen: TypeScript-Fehler im Protokoll"; zurueck; ende 20 "ABBRUCH: Typfehler. Kein Push."; fi
done

# Nachprüfung: unerwartete Änderungen, Remote-Stand, E-8-Bündel
[ -z "$(git status --porcelain)" ] || { log "Unerwartete Änderungen im Arbeitsbaum: $(git status --porcelain | head -5 | tr '\n' ';')"; zurueck; ende 14 "ABBRUCH: Prüfstufen haben den Arbeitsbaum verändert. Kein Push."; }
[ "$(git rev-parse HEAD)" = "$MERGE" ] || ende 14 "ABBRUCH: HEAD hat sich während der Prüfung geändert. Kein Push, kein Rückbau."
out=$(timeout 60 git -c gc.auto=0 fetch -q "$REMOTE" 2>&1) || { zurueck; ende 14 "ABBRUCH: fetch vor Push fehlgeschlagen: $out"; }
[ "$(git rev-parse "$REMOTE/$ZIEL")" = "$AUSGANG" ] || { log "Remote $ZIEL hat sich während der Prüfung geändert ($AUSGANG -> $(git rev-parse "$REMOTE/$ZIEL"))"; zurueck; ende 14 "ABBRUCH: parallele Änderung am Zielzweig. Kein Push; neu beginnen."; }
[ "$BUENDEL_VORHER" = "$(git rev-parse -q --verify refs/tags/e8-buendel-2026-12-05 2>/dev/null || echo "-")" ] || { zurueck; ende 15 "ABBRUCH: E-8-Bündel-Tag hat sich verändert."; }

if [ "$PUSH" = 1 ]; then
  out=$(timeout 120 git push -q "$REMOTE" "HEAD:$ZIEL" 2>&1); rc=$?
  [ "$rc" = 0 ] || ende 21 "FEHLER beim Push (rc=$rc, kein Force): $out. Lokaler Merge bleibt ($MERGE); Prüfungen waren grün."
  ende 0 "ERFOLG: alle Stufen grün, gepusht nach $REMOTE/$ZIEL ($MERGE)."
fi
ende 0 "ERFOLG (ohne Push): alle Stufen grün, lokaler Merge $MERGE. Push mit --push wiederholen."
