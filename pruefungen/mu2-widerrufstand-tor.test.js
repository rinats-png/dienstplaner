/* ==========================================================================
   MU2 — Mutationsprüfung des Autorisierungskerns: Tor des Widerrufstands (server/lib/widerrufstand-tor.mjs)

   Das Tor ist Prozesszustand (Schliessen und Sperren gelten bis zum Neustart). Jede Prüfung bekommt deshalb ein frisches Modul.
   Mutanten T04, T05, T06, T08 (Bericht stabil/mu2.md) überlebten die bisherigen Prüfungen: Schliessen wirkungslos,
   gemeinsames Tor ignoriert, nur der erste gesperrte Raum, Tor schliesst nicht bei zusätzlicher Raumsperre.
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";

let T;
beforeEach(async () => {
  vi.resetModules();
  T = await import("../server/lib/widerrufstand-tor.mjs");
});

describe("MU2: Tor des Widerrufstands", () => {
  it("ohne Schliessen und ohne Sperre ist nichts zu", () => {
    expect(T.widerrufstandTorZu()).toBe(false);
    expect(T.widerrufstandRaeumeZahl()).toBe(0);
    for (const raum of ["a", "", undefined, null, 5]) expect(T.widerrufstandZuFuer(raum), String(raum)).toBe(false);
  });

  it("Schliessen: das gemeinsame Tor ist zu, und für jeden Raum, auch ohne Raumangabe", () => {
    T.widerrufstandTorSchliessen();
    expect(T.widerrufstandTorZu()).toBe(true);
    for (const raum of ["a", "b", "", undefined, null, 5]) expect(T.widerrufstandZuFuer(raum), String(raum)).toBe(true);
    expect(T.widerrufstandRaeumeZahl()).toBe(0);
  });

  it("Raumsperre: genau die genannten Räume sind zu — alle, nicht nur der erste —, das gemeinsame Tor bleibt offen", () => {
    T.widerrufstandRaeumeSperren(["a", "b", "c"]);
    expect(T.widerrufstandRaeumeZahl()).toBe(3);
    expect(T.widerrufstandTorZu()).toBe(false);
    for (const raum of ["a", "b", "c"]) expect(T.widerrufstandZuFuer(raum), raum).toBe(true);
    for (const raum of ["d", "A", "a "]) expect(T.widerrufstandZuFuer(raum), raum).toBe(false);
  });

  it("während ein Raum gesperrt ist, gilt eine fehlende oder unbrauchbare Raumangabe als zu", () => {
    T.widerrufstandRaeumeSperren(["a"]);
    for (const raum of [undefined, null, "", 0, 5, {}, ["a"]]) expect(T.widerrufstandZuFuer(raum), JSON.stringify(raum)).toBe(true);
    expect(T.widerrufstandZuFuer("anderer-raum")).toBe(false);
  });

  it("Schliessen nach einer Raumsperre (und umgekehrt): das gemeinsame Tor ist zu, die Sperren bleiben gezählt", () => {
    T.widerrufstandRaeumeSperren(["a"]);
    T.widerrufstandTorSchliessen();
    expect(T.widerrufstandTorZu()).toBe(true);
    expect(T.widerrufstandRaeumeZahl()).toBe(1);
    expect(T.widerrufstandZuFuer("beliebig")).toBe(true);
  });

  it("eine zweite Sperre derselben Räume zählt nicht doppelt; leere Liste sperrt nichts", () => {
    T.widerrufstandRaeumeSperren([]);
    expect(T.widerrufstandRaeumeZahl()).toBe(0);
    T.widerrufstandRaeumeSperren(["a"]);
    T.widerrufstandRaeumeSperren(["a", "b"]);
    expect(T.widerrufstandRaeumeZahl()).toBe(2);
  });
});
