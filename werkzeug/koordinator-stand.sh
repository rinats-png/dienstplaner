#!/usr/bin/env bash
# Sammelabfrage des Koordinators (Code-Mode-Prinzip): ein Aufruf statt vieler. Liest Arbeitsbaum und Zweige; die einzige Wirkung ist `git fetch`,
# und das ist KEIN reiner Lesezugriff: Es greift aufs Netz (GitHub), schreibt die Remote-Tracking-Zweige und FETCH_HEAD im gemeinsamen .git
# (sichtbar für alle Worktrees und Worker; Arbeitsbäume und lokale Zweige bleiben unberührt) und kann kurz Sperrdateien (packed-refs.lock) halten,
# wodurch ein gleichzeitiger Git-Befehl eines Workers einmal scheitern kann. Deshalb: höchstens ein Fetch je 120 s (sonst übersprungen),
# 60 s Zeitgrenze, keine automatische Speicherbereinigung, Rückgabecode und Fehlertext immer sichtbar. `--ohne-fetch` überspringt ihn.
cd "$(git rev-parse --show-toplevel)" || exit 1
if [ "$1" = "--ohne-fetch" ]; then echo "== Fetch: übersprungen (--ohne-fetch); Stand der Remote-Zweige kann veraltet sein"
else
  alt=$(( $(date +%s) - $(stat -c %Y "$(git rev-parse --git-dir)/FETCH_HEAD" 2>/dev/null || echo 0) ))
  if [ "$alt" -lt 120 ]; then echo "== Fetch: übersprungen (letzter vor ${alt} s)"
  else out=$(timeout 60 git -c gc.auto=0 fetch -q 2>&1); rc=$?
    if [ "$rc" = 0 ]; then echo "== Fetch: ok"; else echo "== FETCH-FEHLER (Rückgabecode $rc): $out"; fi
  fi
fi
echo "== Zweig/Arbeitsbaum"; git status -sb | head -5; echo "ungesicherte Dateien: $(git status --porcelain | wc -l)"
echo "== acc45 lokal/remote"; echo "ahead $(git rev-list --count origin/acc45/steuerung-archiv..HEAD) behind $(git rev-list --count HEAD..origin/acc45/steuerung-archiv)  HEAD $(git log --oneline -1 | cut -c1-90)"
echo "== Arbeitszweige (Vorsprung vor acc45, nicht integriert)"
for b in $(git for-each-ref --format='%(refname:short)' refs/remotes/origin/w2* refs/remotes/origin/n1* refs/remotes/origin/worktree-agent* 2>/dev/null); do
  a=$(git rev-list --count HEAD..$b); [ "$a" != 0 ] && echo "$b +$a $(git log -1 --format='%h %s' $b | cut -c1-70)"; done
echo "== Worktrees mit ungesicherten Änderungen"
git worktree list --porcelain | awk '/^worktree /{print $2}' | while read w; do n=$(git -C "$w" status --porcelain 2>/dev/null | wc -l); [ "$n" != 0 ] && echo "$w: $n"; done
echo "== Prozesse (vitest/node server/playwright, ohne eigene Zeile)"; ps -eo pid,etimes,args | awk '/vitest|node server|playwright/ && !/awk/ {print substr($0,1,110)}' | head -8
echo "== .git/index.lock"; ls .git/index.lock 2>&1 | tail -1
echo "== letzte Volllaufdateien (Endmarke, FAIL-Zeilen)"
for f in $(ls -t ${CENTRIC_ERGEBNISSE:-/tmp/claude-1000/*/*/scratchpad}/volllauf-*.txt 2>/dev/null | head -2); do echo "$(basename $f): $(grep -c 'EXIT-ENDE' $f) Endmarke; $(grep -E 'Tests ' $f | tr -s ' ')"; grep 'FAIL ' $f | head -5; done
echo "== Remote-Stand der Zweige n13"; git log -1 --format='%h %s' origin/n13/actions-entlastung | cut -c1-90
