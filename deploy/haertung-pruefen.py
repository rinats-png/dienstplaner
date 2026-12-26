#!/usr/bin/env python3
# =====================================================================
#  CENTRIC — Härtung gegen die Sollliste prüfen (W88, F14e)
#  Entscheidung: docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-1900.md F14e
#
#  Liest JSON von stdin und vergleicht mit deploy/haertung-soll.json:
#    config     Ausgabe von `docker compose … config --format json` (aufgelöst, vor der Umschaltung)
#    container  Ausgabe von `docker inspect <dienst>` (nach dem Start)
#  Geprüft: read_only/ReadonlyRootfs, cap_drop ALL ohne cap_add, nicht privilegiert, Benutzer, security_opt exakt
#  gleich der Sollliste (W96: keine Teilmenge, also auch kein zusätzliches seccomp/apparmor:unconfined),
#  Namensräume network/pid/ipc/userns weder host noch auf einen anderen Container oder Dienst (W96), keine Geräte,
#  tmpfs /tmp, kein veröffentlichter Port, Mounts genau data und zustand (Bind, schreibbar, aus --verz),
#  Umgebung nur mit erwarteten NAMEN. Werte der Umgebung werden nie ausgegeben, nur Namen.
#  Produktionshärtung (11.12.): zusätzlich eine ausdrückliche Verbotsliste (umgebung_verboten: NODE_OPTIONS, VITEST usw.,
#  auch dann, wenn die Namensliste einmal versehentlich erweitert würde) und feste Werte (umgebung_werte: NODE_ENV=production).
#  Auch hier nur Namen in der Ausgabe, nie ein Wert.
#
#  Aufruf (meist über haertung-pruefen.sh):
#    python3 -I haertung-pruefen.py config|container --soll DATEI --verz APP_VERZ [--dienst NAME] < json
#  Exit: 0 Sollstand · 1 Abweichung oder unlesbare Eingabe (fail-closed) · 2 Aufruf
#  Nur Standardbibliothek; schreibt nichts.
# =====================================================================
import json
import sys

MELDUNG_ABBRUCH = "HAERTUNG ABWEICHUNG — keine Umschaltung (F14e). Ursache klären, nichts improvisieren."


def aufruf_fehler(text):
    print(f"FEHLER: {text}", file=sys.stderr)
    print("Aufruf: haertung-pruefen.py config|container --soll DATEI --verz APP_VERZ [--dienst NAME]", file=sys.stderr)
    sys.exit(2)


def argumente(argv):
    if not argv or argv[0] not in ("config", "container"):
        aufruf_fehler("Modus config oder container fehlt")
    modus, rest, werte = argv[0], argv[1:], {"--soll": None, "--verz": None, "--dienst": None}
    i = 0
    while i < len(rest):
        if rest[i] not in werte or i + 1 >= len(rest):
            aufruf_fehler("unbekanntes oder unvollständiges Argument")
        werte[rest[i]] = rest[i + 1]
        i += 2
    if not werte["--soll"] or not werte["--verz"]:
        aufruf_fehler("--soll und --verz sind Pflicht")
    return modus, werte


def name_von(eintrag):
    return str(eintrag).split("=", 1)[0]


class Pruefung:
    def __init__(self):
        self.abweichungen = 0

    def ok(self, merkmal, text=""):
        print(f"  OK          {merkmal}{(' — ' + text) if text else ''}")

    def ab(self, merkmal, text):
        self.abweichungen += 1
        print(f"  ABWEICHUNG  {merkmal} — {text}", file=sys.stderr)

    def gleich(self, merkmal, bedingung, text_ab, text_ok=""):
        (self.ok(merkmal, text_ok) if bedingung else self.ab(merkmal, text_ab))


def soll_mounts(soll, verz):
    basis = verz.rstrip("/")
    return {m["ziel"]: (f"{basis}/{m['quelle']}", bool(m["schreibbar"])) for m in soll["mounts"]}


def namensraum_fremd(wert):
    """W96: host oder ein fremder Container/Dienst (container:…, service:…) teilt den Namensraum — Abweichung."""
    if wert is None or wert == "":
        return False
    if not isinstance(wert, str):
        return True
    w = wert.strip().lower()
    return w == "host" or w.startswith("container:") or w.startswith("service:")


def namensraeume_pruefen(p, werte):
    for merkmal, wert in werte:
        p.gleich(merkmal, not namensraum_fremd(wert), f"ist {wert!r}: host oder fremder Container/Dienst",
                 "eigener" if not wert else str(wert))


def cgroup_host(wert):
    """W104: der cgroup-Namensraum des Hosts ist eine Abweichung (leer oder private ist der Sollstand)."""
    if wert is None or wert == "":
        return False
    return not isinstance(wert, str) or wert.strip().lower() == "host"


def geraeteanforderungen(s):
    """W104: Geräteanforderungen in Compose (gpus, deploy.resources.reservations.devices) — nur gezählt, keine Werte."""
    deploy = s.get("deploy") if isinstance(s.get("deploy"), dict) else {}
    res = deploy.get("resources") if isinstance(deploy.get("resources"), dict) else {}
    reserv = res.get("reservations") if isinstance(res.get("reservations"), dict) else {}
    n = len(reserv.get("devices") or [])
    return n + (1 if s.get("gpus") else 0)


def verboten_nach(name, muster):
    """Verbotsliste: genauer Name oder Präfix mit abschließendem * (ohne Beachtung der Groß-/Kleinschreibung)."""
    n = str(name).upper()
    return any(n.startswith(m[:-1].upper()) if m.endswith("*") else n == m.upper() for m in muster)


def eintrag_von(eintrag):
    """(Name, Wert oder None) aus NAME=WERT; der Wert dient nur dem Vergleich und wird nie ausgegeben."""
    name, trenn, wert = str(eintrag).partition("=")
    return name, (wert if trenn else None)


def umgebung_pruefen(p, eintraege, soll, container):
    """eintraege: Liste (Name, Wert oder None). Ausgegeben werden ausschließlich Namen."""
    namen = [n for n, _ in eintraege]
    erlaubt = set(soll["umgebung"])
    fremd = sorted(n for n in set(namen) if n not in erlaubt)
    if fremd:
        p.ab("Umgebung", "unerwartete Namen: " + ", ".join(fremd))
    else:
        p.ok("Umgebung", f"{len(set(namen))} Namen, alle erwartet")
    # Produktionshärtung: Test- und Debug-Haken (NODE_OPTIONS, VITEST …) ausdrücklich verboten, unabhängig von der Namensliste.
    verbot = sorted(n for n in set(namen) if verboten_nach(n, soll.get("umgebung_verboten", [])))
    p.gleich("Umgebung verboten", not verbot, "Test-/Debug-Haken gesetzt: " + ", ".join(verbot), "keine Test-/Debug-Haken")
    # Feste Werte (NODE_ENV=production): gesetzt und abweichend ist eine Abweichung; im Container (Bildvorgabe) muss der Name da sein.
    for name, soll_wert in sorted(soll.get("umgebung_werte", {}).items()):
        werte = [w for n, w in eintraege if n == name]
        if not werte:
            if container:
                p.ab("Umgebung Wert", f"{name} fehlt im Container (Bildvorgabe fehlt)")
            continue
        p.gleich("Umgebung Wert", all(w == soll_wert for w in werte), f"{name} hat nicht den Sollwert (Wert wird nicht ausgegeben)",
                 f"{name} wie erwartet")


def config_pruefen(p, daten, soll, verz, dienst):
    if not isinstance(daten, dict) or not isinstance(daten.get("services"), dict):
        p.ab("Eingabe", "keine Compose-Konfiguration (services fehlt)")
        return
    s = daten["services"].get(dienst)
    if not isinstance(s, dict):
        p.ab("Dienst", f"{dienst} fehlt in der aufgelösten Konfiguration")
        return
    p.gleich("read_only", s.get("read_only") is True, f"ist {s.get('read_only')!r}, soll true")
    p.gleich("cap_drop", sorted(s.get("cap_drop") or []) == sorted(soll["cap_drop"]), f"ist {s.get('cap_drop')!r}, soll {soll['cap_drop']}")
    p.gleich("cap_add", not s.get("cap_add"), f"gesetzt: {s.get('cap_add')!r}", "leer")
    p.gleich("privileged", s.get("privileged") in (None, False), f"ist {s.get('privileged')!r}, soll false", "aus")
    p.gleich("user", s.get("user") == soll["user"], f"ist {s.get('user')!r}, soll {soll['user']}", soll["user"])
    so = s.get("security_opt") or []
    p.gleich("security_opt", isinstance(so, list) and sorted(so) == sorted(soll["security_opt"]),
             f"ist {so!r}, soll exakt {soll['security_opt']} (no-new-privileges, nichts zusätzlich)", ", ".join(soll["security_opt"]))
    namensraeume_pruefen(p, [("network_mode", s.get("network_mode")), ("pid", s.get("pid")), ("ipc", s.get("ipc")),
                             ("userns_mode", s.get("userns_mode"))])
    p.gleich("devices", not s.get("devices"), "Geräte durchgereicht: " + ", ".join(map(str, s.get("devices") or [])), "keine")
    p.gleich("cgroup", not cgroup_host(s.get("cgroup")), f"ist {s.get('cgroup')!r}: cgroup-Namensraum des Hosts", s.get("cgroup") or "eigener")
    p.gleich("device_cgroup_rules", not s.get("device_cgroup_rules"), f"{len(s.get('device_cgroup_rules') or [])} Regel(n) gesetzt", "keine")
    n = geraeteanforderungen(s)
    p.gleich("Geräteanforderungen", n == 0, f"{n} gesetzt (gpus/deploy.resources.reservations.devices)", "keine")
    p.gleich("tmpfs", sorted(s.get("tmpfs") or []) == sorted(soll["tmpfs"]), f"ist {s.get('tmpfs')!r}, soll {soll['tmpfs']}")
    p.gleich("ports", not s.get("ports"), "Port veröffentlicht", "keiner veröffentlicht")
    erwartet = soll_mounts(soll, verz)
    ist, fehler = {}, []
    for v in s.get("volumes") or []:
        if not isinstance(v, dict):
            fehler.append(f"Kurzform {name_von(v)!r} nicht aufgelöst")
            continue
        ziel = v.get("target")
        if ziel in ist:
            fehler.append(f"{ziel} doppelt")
        ist[ziel] = (v.get("type"), v.get("source"), not v.get("read_only", False))
    for ziel, (typ, quelle, schreibbar) in ist.items():
        if ziel not in erwartet:
            fehler.append(f"unerwartet {ziel} (Quelle {quelle})")
            continue
        q, rw = erwartet[ziel]
        if typ != "bind" or quelle != q or schreibbar != rw:
            fehler.append(f"{ziel}: {typ} {quelle} {'rw' if schreibbar else 'ro'}, soll bind {q} {'rw' if rw else 'ro'}")
    fehler += [f"fehlt {z}" for z in erwartet if z not in ist]
    p.gleich("Mounts", not fehler, "; ".join(fehler), " und ".join(sorted(erwartet)))
    env = s.get("environment") or {}
    eintraege = [(k, None if v is None else str(v)) for k, v in env.items()] if isinstance(env, dict) else [eintrag_von(x) for x in env]
    umgebung_pruefen(p, eintraege, soll, False)


def container_pruefen(p, daten, soll, verz, dienst):
    if not isinstance(daten, list) or len(daten) != 1 or not isinstance(daten[0], dict):
        p.ab("Eingabe", "docker inspect muss genau einen Container liefern")
        return
    c = daten[0]
    hc, cfg = c.get("HostConfig") or {}, c.get("Config") or {}
    name = str(c.get("Name", "")).lstrip("/")
    p.gleich("Name", name == dienst, f"ist {name!r}, soll {dienst}", dienst)
    p.gleich("State", (c.get("State") or {}).get("Running") is True, "Container läuft nicht", "läuft")
    p.gleich("ReadonlyRootfs", hc.get("ReadonlyRootfs") is True, f"ist {hc.get('ReadonlyRootfs')!r}, soll true")
    p.gleich("CapDrop", sorted(hc.get("CapDrop") or []) == sorted(soll["cap_drop"]), f"ist {hc.get('CapDrop')!r}, soll {soll['cap_drop']}")
    p.gleich("CapAdd", not hc.get("CapAdd"), f"gesetzt: {hc.get('CapAdd')!r}", "leer")
    p.gleich("Privileged", hc.get("Privileged") is False, f"ist {hc.get('Privileged')!r}", "false")
    p.gleich("User", cfg.get("User") == soll["user"], f"ist {cfg.get('User')!r}, soll {soll['user']}", soll["user"])
    so = hc.get("SecurityOpt") or []
    p.gleich("SecurityOpt", isinstance(so, list) and sorted(so) == sorted(soll["security_opt"]),
             f"ist {so!r}, soll exakt {soll['security_opt']}", ", ".join(soll["security_opt"]))
    namensraeume_pruefen(p, [("NetworkMode", hc.get("NetworkMode")), ("PidMode", hc.get("PidMode")), ("IpcMode", hc.get("IpcMode")),
                             ("UsernsMode", hc.get("UsernsMode"))])
    geraete = hc.get("Devices") or []
    p.gleich("Devices", not geraete, "Geräte durchgereicht: " + ", ".join(str(d.get("PathOnHost") if isinstance(d, dict) else d) for d in geraete), "keine")
    p.gleich("CgroupnsMode", not cgroup_host(hc.get("CgroupnsMode")), f"ist {hc.get('CgroupnsMode')!r}: cgroup-Namensraum des Hosts",
             hc.get("CgroupnsMode") or "eigener")
    p.gleich("DeviceCgroupRules", not hc.get("DeviceCgroupRules"), f"{len(hc.get('DeviceCgroupRules') or [])} Regel(n) gesetzt", "keine")
    p.gleich("DeviceRequests", not hc.get("DeviceRequests"), f"{len(hc.get('DeviceRequests') or [])} Anforderung(en) gesetzt", "keine")
    tm = sorted((hc.get("Tmpfs") or {}).keys())
    p.gleich("Tmpfs", tm == sorted(soll["tmpfs"]), f"ist {tm!r}, soll {soll['tmpfs']}")
    pb = {k: v for k, v in (hc.get("PortBindings") or {}).items() if v}
    p.gleich("PortBindings", not pb, "Port veröffentlicht: " + ", ".join(sorted(pb)), "keiner")
    erwartet = soll_mounts(soll, verz)
    ist, fehler = {}, []
    for m in c.get("Mounts") or []:
        ziel = m.get("Destination")
        if ziel in ist:
            fehler.append(f"{ziel} doppelt")
        ist[ziel] = (m.get("Type"), m.get("Source"), m.get("RW") is True)
    for ziel, (typ, quelle, schreibbar) in ist.items():
        if ziel not in erwartet:
            fehler.append(f"unerwartet {ziel} (Quelle {quelle})")
            continue
        q, rw = erwartet[ziel]
        if typ != "bind" or quelle != q or schreibbar != rw:
            fehler.append(f"{ziel}: {typ} {quelle} {'rw' if schreibbar else 'ro'}, soll bind {q} {'rw' if rw else 'ro'}")
    fehler += [f"fehlt {z}" for z in erwartet if z not in ist]
    p.gleich("Mounts", not fehler, "; ".join(fehler), " und ".join(sorted(erwartet)))
    umgebung_pruefen(p, [eintrag_von(x) for x in (cfg.get("Env") or [])], soll, True)


def main(argv):
    modus, w = argumente(argv)
    try:
        with open(w["--soll"], encoding="utf-8") as f:
            soll = json.load(f)
    except (OSError, ValueError):
        aufruf_fehler("Sollliste nicht lesbar")
    dienst = w["--dienst"] or soll.get("dienst", "centric-dp-web")
    p = Pruefung()
    print(f"Härtung ({modus}) gegen {w['--soll']}:")
    try:
        daten = json.loads(sys.stdin.read())
    except ValueError:
        p.ab("Eingabe", "kein lesbares JSON")
        daten = None
    if daten is not None:
        (config_pruefen if modus == "config" else container_pruefen)(p, daten, soll, w["--verz"], dienst)
    if p.abweichungen:
        print(f"{MELDUNG_ABBRUCH} ({p.abweichungen} Abweichung(en))", file=sys.stderr)
        return 1
    print("HAERTUNG OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
