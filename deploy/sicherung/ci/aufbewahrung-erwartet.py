#!/usr/bin/env python3
"""Unabhängige Nachrechnung der Aufbewahrungsregel — NUR CI.

Liest `restic snapshots --json` (stdin) und gibt die IDs aus, die behalten
werden müssen — nachgebaut nach restics ApplyPolicy: Snapshots neuester
zuerst; je Regel wird ein Snapshot behalten, wenn sein Eimer (Tag,
ISO-Woche, Monat in der Zeitzone des Snapshots) sich vom zuletzt
behaltenen Eimer dieser Regel unterscheidet und die Regel noch Plätze hat.

Standard (`--staffel ist`, Vorgabe ohne Parameter):
  `forget --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --group-by host`
Opt-in (`--staffel variante1`, S-9 Block 6.1 erst nach S-2-Freigabe):
  `forget --keep-daily 14 --keep-within-weekly 18d --group-by host`
  (0 monatliche Kundensnapshots; `--keep-within-weekly` zählt ab dem jüngsten Snapshot).
"""
import argparse
import json
import re
import sys
from datetime import datetime, timedelta, timezone

MUSTER = re.compile(r"(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d+))?(Z|[+-]\d\d:\d\d)")


def zeit(text):
    m = MUSTER.match(text)
    if not m:
        raise SystemExit(f"Zeit nicht lesbar: {text}")
    j, mo, t, h, mi, s, bruch, zone = m.groups()
    if zone == "Z":
        tz = timezone.utc
    else:
        vz = 1 if zone[0] == "+" else -1
        tz = timezone(vz * timedelta(hours=int(zone[1:3]), minutes=int(zone[4:6])))
    mikro = int((bruch or "0")[:6].ljust(6, "0"))
    return datetime(int(j), int(mo), int(t), int(h), int(mi), int(s), mikro, tzinfo=tz)


def berechnen_ist(snaps):
    regeln = [
        ["taeglich", 7, lambda d: d.year * 10000 + d.month * 100 + d.day],
        ["woechentlich", 4, lambda d: d.isocalendar()[0] * 100 + d.isocalendar()[1]],
        ["monatlich", 12, lambda d: d.year * 100 + d.month],
    ]
    letzte = {r[0]: None for r in regeln}
    behalten = []
    for nr, s in enumerate(snaps):
        d = zeit(s["time"])
        # seit restic 0.17: der älteste bleibt, solange eine Regel Plätze frei hat
        aeltester = nr == len(snaps) - 1
        bleibt = False
        for r in regeln:
            name, rest, eimer = r
            if rest == 0:
                continue
            e = eimer(d)
            if e != letzte[name] or aeltester:
                letzte[name] = e
                r[1] -= 1
                bleibt = True
        if bleibt:
            behalten.append(s["id"])
    return behalten


def berechnen_variante1(snaps):
    if not snaps:
        return []
    neuester = zeit(snaps[0]["time"])
    wochen_grenze = neuester - timedelta(days=18)
    taeglich_rest = 14
    letzter_tag = None
    letzte_woche = None
    behalten = []
    for nr, s in enumerate(snaps):
        d = zeit(s["time"])
        aeltester = nr == len(snaps) - 1
        bleibt = False
        if taeglich_rest > 0:
            tag_eimer = d.year * 10000 + d.month * 100 + d.day
            if tag_eimer != letzter_tag or aeltester:
                letzter_tag = tag_eimer
                taeglich_rest -= 1
                bleibt = True
        if d >= wochen_grenze:
            wochen_eimer = d.isocalendar()[0] * 100 + d.isocalendar()[1]
            if wochen_eimer != letzte_woche:
                letzte_woche = wochen_eimer
                bleibt = True
        if bleibt:
            behalten.append(s["id"])
    return behalten


def main():
    parser = argparse.ArgumentParser(description="Unabhängige Nachrechnung der restic-Aufbewahrungsregel (nur CI).")
    parser.add_argument(
        "--staffel",
        choices=("ist", "variante1"),
        default="ist",
        help="Aufbewahrungsregel: ist (Vorgabe 7/4/12) oder variante1 (14 täglich, within-weekly 18d, 0 monatlich).",
    )
    args = parser.parse_args()
    snaps = json.load(sys.stdin)
    snaps.sort(key=lambda s: zeit(s["time"]), reverse=True)
    if args.staffel == "variante1":
        behalten = berechnen_variante1(snaps)
    else:
        behalten = berechnen_ist(snaps)
    print("\n".join(sorted(behalten)))


main()
