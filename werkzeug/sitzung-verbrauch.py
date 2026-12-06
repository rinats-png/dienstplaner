#!/usr/bin/env python3
"""Verbrauchszähler für eine Claude-Code-Sitzung (nur Zähler aus dem Protokoll, keine Inhalte, kein Modellaufruf).
Aufruf: werkzeug/sitzung-verbrauch.py <protokoll.jsonl> [--ab 2026-12-06T21:00:00Z] [--bis ...]
Ausgabe: Modellaufrufe, mittlere Kontextgröße, Eingang (neu / Cache geschrieben / Cache gelesen), Ausgabe, Aufrufklassen, reine Textantworten, Dauer.
Gemessene Werte; Klassen sind eine Näherung (Muster auf den Befehlstext). Nachrichten werden nach ID zusammengeführt."""
import json, re, sys, collections

def lauf(pfad, ab=None, bis=None):
    msgs = collections.OrderedDict(); zeiten = []
    for l in open(pfad, encoding="utf8"):
        try: d = json.loads(l)
        except Exception: continue
        t = d.get("timestamp")
        if (ab and t and t < ab) or (bis and t and t > bis): continue
        m = d.get("message") or {}
        if m.get("role") != "assistant": continue
        k = m.get("id") or d.get("uuid"); e = msgs.setdefault(k, {"c": [], "u": None})
        for c in (m.get("content") or []):   # Blöcke einer Nachricht stehen mehrfach im Protokoll: je Werkzeug-ID nur einmal
            if isinstance(c, dict) and not (c.get("type") == "tool_use" and any(x.get("id") == c.get("id") for x in e["c"])): e["c"].append(c)
        if m.get("usage"): e["u"] = m["usage"]
        if t: zeiten.append(t)
    RO = re.compile(r"^\s*(cd [^;&|]+(&&|;)\s*)?(git (status|log|diff|fetch|worktree list|branch|show|rev-parse|ls-remote|for-each-ref)|cat|ls|grep|sed -n|head|tail|wc|find|ps|date|echo|stat|werkzeug/koordinator-stand)")
    def klasse(c):
        n = c["name"]; cmd = (c.get("input") or {}).get("command", "")
        if n == "Bash":
            if re.search(r"volllauf|vitest|pruefung:|eslint|integrieren\.sh", cmd): return "test_lauf_integration"
            if re.search(r"git[^|;]* (merge|push|commit)", cmd): return "git_schreiben"
            if re.search(r"ssh ", cmd): return "ssh_vps"
            if RO.match(cmd): return "lesen"
            return "bash_sonstig"
        if n in ("Read", "Grep", "Glob", "CronList", "ListAgents") or n.startswith("mcp__context-mode__ctx_search") or n.startswith("mcp__serena__"): return "lesen"
        if n == "SendMessage": return "worker_nachricht"
        if n == "Agent": return "agent_start"
        if n in ("Write", "Edit"): return "datei_schreiben"
        return "sonstig_" + n
    K = collections.Counter(); text = 0; S = collections.Counter(); n = 0
    for e in msgs.values():
        n += 1; u = e["u"] or {}
        for a in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"): S[a] += u.get(a, 0) or 0
        tu = [c for c in e["c"] if c.get("type") == "tool_use"]
        if not tu: text += 1
        for c in tu: K[klasse(c)] += 1
    eing = S["input_tokens"] + S["cache_creation_input_tokens"] + S["cache_read_input_tokens"]
    print(f"Modellaufrufe {n} · reine Textantworten {text} ({100*text/max(n,1):.0f} %)")
    print(f"mittlere Kontextgröße je Aufruf {eing//max(n,1):,} Tokens · Eingang gesamt {eing:,} (neu {S['input_tokens']:,}, Cache geschrieben {S['cache_creation_input_tokens']:,}, Cache gelesen {S['cache_read_input_tokens']:,} = {100*S['cache_read_input_tokens']/max(eing,1):.1f} %) · Ausgabe {S['output_tokens']:,}")
    if len(zeiten) > 1: print(f"Zeitraum {min(zeiten)} bis {max(zeiten)}")
    print("Werkzeugaufrufe je Klasse (einzelne Aufrufe, mehrere je Modellaufruf möglich):", dict(K.most_common()))

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    ab = a[a.index("--ab") + 1] if "--ab" in a else None; bis = a[a.index("--bis") + 1] if "--bis" in a else None
    lauf(a[0], ab, bis)
