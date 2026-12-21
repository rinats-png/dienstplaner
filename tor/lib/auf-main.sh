#!/bin/bash -p
# =====================================================================
#  auf-main.sh <repository> <commit> <ref> — liegt der Commit auf der ERSTEN Elternlinie von <ref>? (H-1)
#  Für Installation und Website-Workflow; das Tor prüft dieselbe Regel in seinem Spiegel (ausfuehrer.sh).
#  Ein flacher Klon kennt die Linie nicht ganz und führt zur Ablehnung.
#  Rückgabe: 0 ja · 1 nein · 2 Aufruf ungültig oder nicht ermittelbar.
# =====================================================================
set -uo pipefail
export LC_ALL=C GIT_NO_REPLACE_OBJECTS=1
(($# == 3)) || exit 2
[[ "$2" =~ ^[0-9a-f]{40}$ && "$3" =~ ^refs/[A-Za-z0-9._/-]+$ && "$3" != *..* ]] || exit 2
linie="$(git -C "$1" rev-list --first-parent "$3" -- 2>/dev/null)" || exit 2
grep -qx -- "$2" <<<"$linie" || exit 1
