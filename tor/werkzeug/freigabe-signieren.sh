#!/bin/bash
# =====================================================================
#  freigabe-signieren.sh — Signierverfahren der Sammelfreigabe (E-DEPLOY-1). Läuft beim Betreiber auf dem
#  Signiergerät, NIE auf dem Entwicklungsrechner und nie im Tor.
#
#    freigabe-signieren.sh <git-repo> <freigabe.manifest> <privater-schlüssel> <geschützter-zweig>
#
#  Verpflichtend vor dem Signieren (fail-closed, sonst keine Signatur):
#   1. Manifest hat genau das kanonische Format des Tors.
#   2. Der Commit liegt im eigenen Klon des Betreibers vor und ist Vorfahr (oder Spitze) des angegebenen
#      geschützten Zweigs, wie ihn der Klon von origin kennt (refs/remotes/origin/<zweig>; vorher git fetch).
#      Geschützt sind nur main und integration/release-v4 (Ruleset: PR-Pflicht, Pflicht-Checks).
#   3. Die Prüfsumme wird SELBST nachgerechnet: git archive --format=tar <commit> | sha256sum,
#      und muss gleich quelle-sha256 im Manifest sein. Das Quellarchiv des Agenten muss genau so entstehen.
#  Dann wird das Manifest angezeigt und mit ssh-keygen -Y sign im Namensraum des Tors signiert
#  (bei ed25519-sk verlangt der Schlüssel eine Berührung). Ergebnis: <freigabe.manifest>.sig
#  Rückgabe: 0 signiert · 2 Aufruf/Format · 3 Prüfsumme oder Commit passt nicht · 4 Signieren scheitert
# =====================================================================
# shellcheck disable=SC2015
set -uo pipefail
export LC_ALL=C

(($# == 4)) || { echo "Aufruf: $0 <git-repo> <freigabe.manifest> <privater-schlüssel> <geschützter-zweig>" >&2; exit 2; }
REPO="$1" M="$2" K="$3" ZWEIG="$4"
case "$ZWEIG" in main | integration/release-v4) ;; *) echo "ABGELEHNT: $ZWEIG ist kein geschützter Zweig" >&2; exit 2 ;; esac
[[ -f "$M" && ! -L "$M" && -f "$K" ]] || { echo "ABGELEHNT: Manifest oder Schlüssel fehlt" >&2; exit 2; }
(($(stat -c %s -- "$M") <= 1024)) || { echo "ABGELEHNT: Manifest zu groß" >&2; exit 2; }

mapfile -t z <"$M"
((${#z[@]} == 8)) && [[ "${z[0]}" == "CENTRIC-SAMMELFREIGABE 1" && "${z[1]}" =~ ^nummer=[1-9][0-9]{0,8}$ &&
  "${z[2]}" =~ ^commit=([0-9a-f]{40})$ ]] || { echo "ABGELEHNT: Format" >&2; exit 2; }
COMMIT="${BASH_REMATCH[1]}"
[[ "${z[3]}" =~ ^quelle-sha256=([0-9a-f]{64})$ ]] || { echo "ABGELEHNT: Format" >&2; exit 2; }
QUELLE="${BASH_REMATCH[1]}"
[[ "${z[4]}" =~ ^bild-id=sha256:[0-9a-f]{64}$ && "${z[5]}" =~ ^ausgestellt=[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ &&
  "${z[6]}" =~ ^gueltig-bis=[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ &&
  "${z[7]}" =~ ^pakete=[A-Za-z0-9._-]{1,32}(,[A-Za-z0-9._-]{1,32}){0,49}$ ]] || { echo "ABGELEHNT: Format" >&2; exit 2; }
printf '%s\n' "${z[@]}" | cmp -s - "$M" || { echo "ABGELEHNT: nicht kanonisch" >&2; exit 2; }

[[ "$(git -C "$REPO" rev-parse --verify --quiet "$COMMIT^{commit}" 2>/dev/null)" == "$COMMIT" ]] ||
  { echo "ABGELEHNT: Commit $COMMIT fehlt im eigenen Klon" >&2; exit 3; }
ZREF="refs/remotes/origin/$ZWEIG"
git -C "$REPO" rev-parse --verify --quiet "$ZREF^{commit}" >/dev/null 2>&1 ||
  { echo "ABGELEHNT: $ZREF fehlt im eigenen Klon (git fetch origin)" >&2; exit 3; }
git -C "$REPO" merge-base --is-ancestor "$COMMIT" "$ZREF" 2>/dev/null ||
  { echo "ABGELEHNT: $COMMIT ist nicht auf $ZWEIG (kein Vorfahr von $ZREF)" >&2; exit 3; }
IST="$(git -C "$REPO" archive --format=tar "$COMMIT" | sha256sum | cut -c1-64)" || { echo "ABGELEHNT: git archive scheitert" >&2; exit 3; }
[[ "$IST" =~ ^[0-9a-f]{64}$ && "$IST" == "$QUELLE" ]] ||
  { echo "ABGELEHNT: Quellarchiv weicht ab (nachgerechnet $IST, Manifest $QUELLE)" >&2; exit 3; }

echo "Commit liegt auf $ZWEIG; Prüfsumme selbst nachgerechnet und gleich. Signiert wird genau:"
cat -- "$M"
rm -f -- "$M.sig"
ssh-keygen -q -Y sign -f "$K" -n centric-tor-freigabe "$M" || { echo "ABGELEHNT: Signieren scheitert" >&2; exit 4; }
echo "signiert: $M.sig"
