/* ==========================================================================
   Variante C, C6: N-14-Orakel als Gegenprobe (docs/acc45/VARIANTE-C-PLAN.md §6 Nr. 2)
   W218 (mit den Nebenspuren W228) läuft unverändert gegen dieselbe Basis, hier mit CENTRIC_TEILPUT_INKREMENTELL=true. Die Orakeldatei wird nur
   geladen (nicht umgebaut); der Schalter wird nach dem Laden gesetzt, weil sie CENTRIC_-Variablen beim Laden entfernen darf.
   Gezählt wird, was der C-Weg tut, damit die Gegenprobe nicht leer läuft. Eine Abweichung ist ein Befund.
   ========================================================================== */
import { afterAll, expect, vi } from "vitest";

const zaehler = vi.hoisted(() => ({ versucht: 0, geschrieben: 0 }));
vi.mock("../server/lib/teilweg-auswahl.mjs", async (orig) => {
  const o = await orig();
  return { ...o,
    c2Rueckfall: (rumpf) => { zaehler.versucht += 1; return o.c2Rueckfall(rumpf); },
    teilwegTeile: async (...a) => { const t = await o.teilwegTeile(...a); if (t) zaehler.geschrieben += 1; return t; } };
});

import "./w218-orakel-schreibwege.test.js";

process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
afterAll(() => {
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  expect(zaehler.geschrieben).toBeGreaterThan(0);
});
