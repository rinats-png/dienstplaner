#!/usr/bin/env python3
"""Vorher-Nachher-Messung je Paket aus den lokalen Sitzungsprotokollen. Nur Zähler, keine Inhalte, kein Netz.
Aufruf: werkzeug/paket-messung.py <Projektprotokollordner> [--ab ISO] [--bis ISO]
Paket = erste W-Nummer der Agentenbeschreibung; ohne Nummer „ohne“, Hauptsitzungen „Koordinator“.
Gewichtet = neu + 1,25 × Cache geschrieben + 0,1 × Cache gelesen + 5 × Ausgabe (Vergleichsgröße, kein Preis).
Wiederholung = gleicher lesender Aufruf (Read gleicher Ausschnitt, Grep/Glob, lesender Bash-Befehl) erneut im selben Protokoll;
ob sich dazwischen etwas geändert hat, wird nicht geprüft. Leerlauf = Summe der Eintragsabstände über 5 Minuten."""
import collections, datetime, glob, hashlib, json, os, re, statistics, sys

LESEND = re.compile(r"^\s*(cd [^;&|]+(&&|;)\s*)?(\S*bin/rtk |rtk )?(git (status|log|diff|show|grep)|cat|ls|grep|sed -n|head|tail|wc|find)\b")
def aufruf(name):  # nur an Befehlsposition, damit bloße Erwähnungen nicht zählen
    return re.compile(r"(?:^|[;&|(]|\$\()\s*(?:\S*/)?(?:" + name + r")(?=\s|$)", re.M)
WERKZEUGE = {"graphify": aufruf(r"graphify|graph-neu\.sh"), "rtk": aufruf("rtk"), "repomix": aufruf("repomix"),
             "serena-cli": aufruf("serena|serena-agent"), "ctx7": aufruf("ctx7"), "playwright-cli": aufruf("playwright-cli"),
             "playwright-test": re.compile(r"\bplaywright test\b"), "chrome-devtools": aufruf("chrome-devtools"), "grep": aufruf("grep")}

def zeit(s): return datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()

def main(ordner, ab, bis):
    gesehen_msg, gesehen_tool = set(), set()
    pakete = collections.defaultdict(collections.Counter); nutzung = collections.Counter(); gelesen = collections.defaultdict(set)
    for pfad in sorted(glob.glob(os.path.join(ordner, "**", "*.jsonl"), recursive=True)):
        unter = os.sep + "subagents" + os.sep in pfad
        paket = "Koordinator"
        if unter:
            try: m = re.search(r"\bW\d+", json.load(open(pfad[:-6] + ".meta.json")).get("description", ""), re.I)
            except OSError: m = None
            paket = m.group(0).upper() if m else "ohne"
        z, zeiten, usage, schon = collections.Counter(), [], {}, set()
        for zeile in open(pfad, encoding="utf8", errors="ignore"):
            try: d = json.loads(zeile)
            except ValueError: continue
            t = d.get("timestamp")
            if not t or (ab and t < ab) or (bis and t > bis): continue
            zeiten.append(zeit(t))
            m = d.get("message") or {}
            if m.get("role") != "assistant": continue
            mid = m.get("id") or d.get("uuid")
            if m.get("usage") and mid not in gesehen_msg: usage[mid] = m["usage"]  # letzter Stand je Nachricht zählt
            for c in m.get("content") if isinstance(m.get("content"), list) else []:
                if c.get("type") != "tool_use" or c.get("id") in gesehen_tool: continue
                gesehen_tool.add(c.get("id")); z["werkzeug"] += 1
                n, ein = c.get("name", ""), c.get("input") or {}
                befehl = ein.get("command", "") if n == "Bash" else ""
                for k, muster in WERKZEUGE.items():
                    if befehl and muster.search(befehl): nutzung[k] += 1
                if n.startswith("mcp__serena__"): nutzung["serena-mcp"] += 1
                if n.startswith("mcp__context-mode__"): nutzung["context-mode-mcp"] += 1
                if n in ("Read", "Grep", "Glob") or (befehl and LESEND.match(befehl)):
                    z["lesend"] += 1
                    wert = befehl if befehl else json.dumps(ein, sort_keys=True)
                    h = hashlib.sha1((n + wert).encode()).hexdigest()
                    if h in schon: z["wiederholt"] += 1
                    schon.add(h)
                    if n == "Read": gelesen[re.sub(r"^.*?/dienstplaner/(\.claude/worktrees/[^/]+/)?", "", ein.get("file_path", ""))].add(pfad)
        for mid, u in usage.items():
            gesehen_msg.add(mid); z["modell"] += 1
            neu, cw = u.get("input_tokens") or 0, u.get("cache_creation_input_tokens") or 0
            cr, aus = u.get("cache_read_input_tokens") or 0, u.get("output_tokens") or 0
            z["eingang"] += neu + cw + cr; z["ausgabe"] += aus; z["gewichtet"] += int(neu + 1.25 * cw + 0.1 * cr + 5 * aus)
        if not zeiten: continue
        zeiten.sort()
        z["sekunden"] = int(zeiten[-1] - zeiten[0])
        z["leerlauf"] = int(sum(b - a for a, b in zip(zeiten, zeiten[1:]) if b - a > 300))
        z["protokolle"] = 1
        pakete[paket].update(z)
    spalten = ["protokolle", "modell", "werkzeug", "lesend", "wiederholt", "eingang", "ausgabe", "gewichtet", "sekunden", "leerlauf"]
    print("paket;" + ";".join(spalten))
    for p in sorted(pakete, key=lambda p: (not p[1:].isdigit(), int(p[1:]) if p[1:].isdigit() else 0, p)):
        print(p + ";" + ";".join(str(pakete[p][s]) for s in spalten))
    w = [v for k, v in pakete.items() if k[1:].isdigit()]
    summe = sum(pakete.values(), collections.Counter())
    print("\nSumme:", {s: summe[s] for s in spalten})
    if w: print(f"Median je Paket (n={len(w)}):", {s: int(statistics.median(v[s] for v in w)) for s in spalten})
    print("Werkzeugnutzung (Aufrufe):", {k: nutzung[k] for k in list(WERKZEUGE) + ["serena-mcp", "context-mode-mcp"]})
    print("Dateien, per Read in mindestens 5 Protokollen gelesen:", sum(len(v) >= 5 for v in gelesen.values()))

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a: sys.exit(__doc__)
    main(a[0], a[a.index("--ab") + 1] if "--ab" in a else None, a[a.index("--bis") + 1] if "--bis" in a else None)
