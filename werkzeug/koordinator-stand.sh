#!/usr/bin/env bash
# Lesende Sammelabfrage des Koordinators (Code-Mode-Prinzip): ein Aufruf statt vieler. Verändert nichts außer `git fetch`.
cd "$(git rev-parse --show-toplevel)" || exit 1
git fetch -q 2>&1 | sed 's/^/FETCH-FEHLER: /'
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
